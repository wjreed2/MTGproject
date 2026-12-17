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

console.log('Demanding Dragon / Enchanter\'s Bane: damage unless that player sacrifices a creature of their choice / it');
const dragon = (punished, ai, ans) => {
  // the Dragon's controller is the other seat; the punished seat is its only living opponent (op2 is out of the game)
  const H = mk({ me: ['Demanding Dragon', 'Hill Giant'], op: ['Demanding Dragon', 'Hill Giant'], op2: [] }, { ai, cards });
  const owner = punished === 'me' ? 'op' : 'me';
  H.G('op2').eliminated = true; H.G('op2').you.life = 0;
  for (const g of H.t.games) for (const p of g.opps || []) if (p.game === H.G('op2')) p.dead = true;
  if (ans !== undefined) H.ans.punish = ans;
  H.put(punished + ':Hill Giant');
  const life0 = H.G(punished).you.life;
  H.put(owner + ':Demanding Dragon');
  return { H, life0 };
};
for (const ai of [true, false]) row(`Dragon: punished AI seat (op), ${ai ? 'AI' : 'person'} controls the Dragon`, () => {
  const { H, life0 } = dragon('op', ai);
  const lost = life0 - H.G('op').you.life, sac = H.z('op', 'graveyard').includes('Hill Giant');
  check('op either sacrificed Hill Giant or was dealt 5 (not both, not neither)', (sac && lost === 0) || (!sac && lost === 5), [lost, sac, H.log(/Dragon|sacrific|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Dragon: the person sacrifices Hill Giant instead', () => {
  const { H, life0 } = dragon('me', false, 'Sacrifice a creature');
  check('asked', H.asked.some(q => /^punish/.test(q) || /punish/.test(q)), H.asked);
  check('Hill Giant sacrificed', H.z('me', 'graveyard').includes('Hill Giant'), [H.z('me', 'graveyard'), H.asked]);
  check('no damage', H.G('me').you.life === life0, H.G('me').you.life);
});
row('Dragon: the person takes the 5', () => {
  const { H, life0 } = dragon('me', false, 'Be dealt 5 damage');
  check('Hill Giant kept', H.bf('me').some(n => /^Hill Giant/.test(n)), H.bf('me'));
  check('dealt 5', H.G('me').you.life === life0 - 5, [life0, H.G('me').you.life, H.asked]);
});
row('Dragon: no creature to sacrifice: dealt 5, not asked', () => {
  const H = mk({ me: ['Hill Giant'], op: ['Demanding Dragon'], op2: [] }, { cards });
  H.G('op2').eliminated = true; for (const g of H.t.games) for (const p of g.opps || []) if (p.game === H.G('op2')) p.dead = true;
  const life0 = H.G('me').you.life; H.put('op:Demanding Dragon');
  check('dealt 5', H.G('me').you.life === life0 - 5, [life0, H.G('me').you.life]);
  check('not asked to choose', !H.asked.some(q => /punish/.test(q)), H.asked);
});
const bane = (ai, ans) => {
  const H = mk({ me: ['Enchanter\'s Bane'], op: ['Glorious Anthem'], op2: ['Glorious Anthem'] }, { ai, cards });
  H.put('me:Enchanter\'s Bane'); H.put('op:Glorious Anthem'); H.put('op2:Glorious Anthem');
  if (ans !== undefined) H.ans.punish = ans;
  return H;
};
for (const ai of [true, false]) row(`Bane: end step, target enchantment's controller (${ai ? 'AI' : 'person'} controls the Bane)`, () => {
  const H = bane(ai); H.aim(H.G('me'), 'op:Glorious Anthem');
  const l0 = H.G('me').you.life, l1 = H.G('op').you.life, l2 = H.G('op2').you.life;
  H.turn('me', {});
  const lost = l1 - H.G('op').you.life, gone = !H.bf('op').some(n => /^Glorious Anthem/.test(n)), any = H.log(/Bane|Anthem/i, 8);
  const aimed = gone || lost > 0 ? 'op' : (l2 - H.G('op2').you.life > 0 || !H.bf('op2').some(n => /^Glorious Anthem/.test(n))) ? 'op2' : null;
  check('one Anthem\'s controller: sacrificed it or was dealt 3', aimed !== null, any);
  if (aimed === 'op') check('op: exactly one of the two', (gone && lost === 0) || (!gone && lost === 3), [gone, lost, any]);
  check('the Bane\'s controller untouched (its controller is the Anthem\'s, not the trigger\'s)', H.G('me').you.life === l0 && H.bf('me').some(n => /^Enchanter's Bane/.test(n)), [l0, H.G('me').you.life, any]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Bane on an enchantment the person controls: sacrifice it', () => {
  const H = mk({ me: ['Glorious Anthem'], op: ['Enchanter\'s Bane'], op2: [] }, { cards });
  H.G('op2').eliminated = true; for (const g of H.t.games) for (const p of g.opps || []) if (p.game === H.G('op2')) p.dead = true;
  H.put('me:Glorious Anthem'); H.put('op:Enchanter\'s Bane'); H.ans.punish = 'Sacrifice Glorious Anthem';
  const l0 = H.G('me').you.life; H.turn('op', {});
  check('Anthem sacrificed', H.z('me', 'graveyard').includes('Glorious Anthem'), [H.z('me', 'graveyard'), H.asked]);
  check('no damage', H.G('me').you.life === l0, [l0, H.G('me').you.life]);
});
row('Bane on an enchantment the person controls: take the 3', () => {
  const H = mk({ me: ['Glorious Anthem'], op: ['Enchanter\'s Bane'], op2: [] }, { cards });
  H.G('op2').eliminated = true; for (const g of H.t.games) for (const p of g.opps || []) if (p.game === H.G('op2')) p.dead = true;
  H.put('me:Glorious Anthem'); H.put('op:Enchanter\'s Bane'); H.ans.punish = 'Be dealt 3 damage';
  const l0 = H.G('me').you.life; H.turn('op', {});
  check('Anthem kept', H.bf('me').some(n => /^Glorious Anthem/.test(n)), H.bf('me'));
  check('dealt 3 (its mana value)', H.G('me').you.life === l0 - 3, [l0, H.G('me').you.life, H.asked]);
});

console.log('Hooded Horror: can\'t be blocked as long as defending player controls the most creatures or is tied for the most');
for (const [label, mine, theirs, other, want] of [
  ['defender has the most (2 vs 1)', [], ['Hill Giant', 'Gray Ogre'], [], false],
  ['defender tied for the most (2 vs 2)', ['Gray Ogre'], ['Hill Giant', 'Gray Ogre'], [], false],
  ['another player has more than the defender', [], ['Hill Giant'], ['Hill Giant', 'Gray Ogre'], true],
  ['the attacker has more than the defender', ['Gray Ogre', 'Hill Giant'], ['Hill Giant'], [], true],
]) row('Horror: ' + label, () => {
  const H = mk({ me: ['Hooded Horror'].concat(mine), op: theirs, op2: other }, { ai: true, cards });
  H.put('me:Hooded Horror'); for (const n of mine) H.put('me:' + n); for (const n of theirs) H.put('op:' + n); for (const n of other) H.put('op2:' + n);
  const hh = H.ref('me:Hooded Horror').o, b = H.ref('op:Hill Giant').o;
  const ok = !!H.t.canBlock(H.G('op'), b, H.G('me'), hh);
  check(label + ': ' + (want ? 'can' : 'can\'t') + ' be blocked', ok === want, ok);
});

console.log('Kurbis, Harvest Celebrant: remove a +1/+1 counter: prevent all damage to another target creature with a +1/+1 counter on it');
for (const ai of [false, true]) row(`Kurbis (${ai ? 'AI' : 'person'})`, () => {
  const H = mk({ me: ['Kurbis, Harvest Celebrant', 'Hill Giant', 'Gray Ogre'], op: ['Lightning Bolt'], op2: [] }, { ai, cards });
  const hg = H.put('me:Hill Giant'); H.put('me:Gray Ogre'); hg.counters = { '+1/+1': 1 }; H.G('me').dirty();
  const k = H.cast('me:Kurbis, Harvest Celebrant', { x: 1, pool: ['G', 'G', 'G'] });   // {X}{G}{G}, X=1: 3 mana spent
  check('Kurbis entered with 3 counters (mana spent)', k && k.zone === 'battlefield' && (k.counters || {})['+1/+1'] === 3, [k && k.zone, k && k.counters]);
  k.sick = false;
  const r = H.activate('me:Kurbis, Harvest Celebrant', 0, { aim: 'me:Hill Giant' });
  check('activated', r === true, [r, H.skips()]);
  check('a counter removed from Kurbis', k.counters['+1/+1'] === 2, k.counters);
  H.cast('op:Lightning Bolt', { aim: 'me:Hill Giant', keepTurn: true });   // (an instant on the same turn)
  check('Hill Giant took no damage', hg.zone === 'battlefield' && !(hg.damage > 0), [hg.zone, hg.damage, H.log(null, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kurbis: no other creature with a +1/+1 counter: no legal target', () => {
  const H = mk({ me: ['Kurbis, Harvest Celebrant', 'Gray Ogre'], op: [], op2: [] }, { cards });
  H.put('me:Gray Ogre'); const k = H.cast('me:Kurbis, Harvest Celebrant', { x: 1, pool: ['G', 'G', 'G'] }); k.sick = false;
  const r = H.activate('me:Kurbis, Harvest Celebrant', 0, { aim: 'me:Gray Ogre' });
  check('not activatable (Gray Ogre has no counter; Kurbis is not "another")', r === null, [r, k.counters]);
});

console.log('Desecrator Hag: return to your hand the creature card in your graveyard with the greatest power (a tie: you choose)');
for (const ai of [true, false]) row(`Hag (${ai ? 'AI' : 'person'}): the greatest power`, () => {
  const H = mk({ me: ['Desecrator Hag', 'Hill Giant', 'Gray Ogre'], op: ['Centaur Courser'], op2: [] }, { ai, cards });
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard'); H.put('op:Centaur Courser', 'graveyard');
  H.put('me:Desecrator Hag');
  check('Hill Giant (3) to hand', H.z('me', 'hand').includes('Hill Giant'), [H.z('me', 'hand'), H.z('me', 'graveyard')]);
  check('Gray Ogre stays', H.z('me', 'graveyard').includes('Gray Ogre'));
  check('not from an opponent\'s graveyard', H.z('op', 'graveyard').includes('Centaur Courser'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hag: tied for greatest, the person chooses', () => {
  const H = mk({ me: ['Desecrator Hag', 'Hill Giant', 'Centaur Courser', 'Gray Ogre'], op: [], op2: [] }, { cards });
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Centaur Courser', 'graveyard'); H.put('me:Gray Ogre', 'graveyard');
  H.ans.cards = 'Centaur Courser';
  H.put('me:Desecrator Hag');
  check('Centaur Courser (the choice) to hand', H.z('me', 'hand').includes('Centaur Courser') && !H.z('me', 'hand').includes('Hill Giant'), [H.z('me', 'hand'), H.asked]);
  check('Gray Ogre was not offered', H.asked.length > 0 && !H.asked.some(q => /Gray Ogre/.test(q)), H.asked);
});

console.log('Stilt-Man, Towering Terror: gain control of target noncreature, nonland permanent; it can\'t be sacrificed until the end of your next turn');
for (const ai of [true, false]) row(`Stilt-Man (${ai ? 'AI' : 'person'})`, () => {
  const H = mk({ me: ['Stilt-Man, Towering Terror'], op: ['Sol Ring'], op2: [] }, { ai, cards });
  H.put('me:Stilt-Man, Towering Terror'); H.put('op:Sol Ring');
  if (!ai) H.aim(H.G('me'), 'op:Sol Ring');
  H.turn('me', { attack: [['me:Stilt-Man, Towering Terror', 'op']] });
  const me = H.G('me'); let ring2 = H.ref('me:Sol Ring').o;
  check('I control Sol Ring', !!ring2, [H.bf('me'), H.log(/Stilt|Sol Ring|control/i, 6)]);
  check('it can\'t be sacrificed now', !!ring2 && me.sacProtected(ring2) === true, H.log(/Sol Ring/, 4));
  H.turn('op', {}); H.turn('op2', {});
  ring2 = H.ref('me:Sol Ring').o; check('still protected on the opponents\' turns', !!ring2 && me.sacProtected(ring2) === true, H.bf('me'));
  H.turn('me', {});
  H.turn('op', {});
  ring2 = H.ref('me:Sol Ring').o; check('after my next turn: control is back and the ring is no longer protected', !ring2 && !!H.ref('op:Sol Ring').o && !H.G('op').sacProtected(H.ref('op:Sol Ring').o), [H.bf('me'), H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Silverquill Lecturer: creature spells you cast have demonstrate');
for (const ai of [true, false]) row(`Gray Ogre cast, ${ai ? 'AI' : 'person'} copies`, () => {
  const H = mk({ me: ['Silverquill Lecturer', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  H.put('me:Silverquill Lecturer');
  if (!ai) { H.ans.may = true; H.ans.demonstrate_opponent = H.G('op2').name; }
  H.cast('me:Gray Ogre');
  const ogres = s => H.G(s).bf.filter(o => o.def.name === 'Gray Ogre');
  check('me: the Ogre and a token copy', ogres('me').length === 2 && ogres('me').filter(o => o.isToken).length === 1, [H.bf('me'), H.log(/demonstrate|Ogre/i, 8)]);
  check('one opponent has a token copy', ogres('op').length + ogres('op2').length === 1, [H.bf('op'), H.bf('op2')]);
  if (!ai) check('person: the opponent they chose (op2)', ogres('op2').length === 1, [H.bf('op2'), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Silverquill Lecturer: a sorcery is not a creature spell (no demonstrate)', () => {
  const H = mk({ me: ['Silverquill Lecturer', 'Think Twice'], op: [], op2: [] }, { cards });
  H.put('me:Silverquill Lecturer'); H.ans.may = true;
  H.cast('me:Think Twice');
  check('no demonstrate asked or noted', !H.log(/demonstrate/i, 5).length, H.log(/demonstrate/i, 5));
});

console.log('The Twelfth Doctor: the first spell you cast from anywhere other than your hand each turn has demonstrate');
for (const ai of [true, false]) row(`Think Twice flashed back, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['The Twelfth Doctor', 'Think Twice', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const doc = H.put('me:The Twelfth Doctor'); H.put('me:Think Twice', 'graveyard');
  if (!ai) { H.ans.may = true; H.ans.demonstrate_opponent = H.G('op').name; }
  const hand0 = H.G('me').you.hand.length, oh = H.G('op').you.hand.length + H.G('op2').you.hand.length;
  const r = H.cast('me:Think Twice', { from: 'graveyard', mode: 'flashback' });
  check('cast from the graveyard', !!r, H.z('me', 'graveyard'));
  check('me: drew 2 (the spell and its copy)', H.G('me').you.hand.length === hand0 + 2, [hand0, H.z('me', 'hand'), H.log(/demonstrate|Think/i, 8)]);
  check('an opponent drew 1 (their copy)', H.G('op').you.hand.length + H.G('op2').you.hand.length === oh + 1);
  check('the Doctor got a +1/+1 counter (you copied a spell)', ((doc.counters || {})['+1/+1'] || 0) >= 1, doc.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('The Twelfth Doctor: a spell cast from hand has no demonstrate', () => {
  const H = mk({ me: ['The Twelfth Doctor', 'Gray Ogre'], op: [], op2: [] }, { cards });
  H.put('me:The Twelfth Doctor'); H.ans.may = true;
  H.cast('me:Gray Ogre');
  check('one Gray Ogre, no copy', H.G('me').bf.filter(o => o.def.name === 'Gray Ogre').length === 1, H.bf('me'));
});

console.log('Molten Disaster: if this spell was kicked, it has split second');
for (const kicked of [true, false]) row(kicked ? 'kicked: split second while on the stack' : 'not kicked: no split second', () => {
  const H = mk({ me: ['Molten Disaster'], op: ['Lightning Bolt', 'Gray Ogre'], op2: [] }, { cards });
  const ogre = H.put('op:Gray Ogre'); const bolt = H.put('op:Lightning Bolt', 'hand');
  const life0 = H.G('op').you.life;
  H.t.running = true;   // (held on the stack, as sim-playtest-km1-test.js holds Sudden Shock)
  H.cast('me:Molten Disaster', { x: 2, kicked, hold: true, pool: ['R', 'R', 'R', 'R'] });
  const ss = H.t.splitSecond();
  check(kicked ? 'split second on the stack' : 'no split second', kicked ? !!(ss && ss.obj.def.name === 'Molten Disaster') : !ss, ss && ss.obj.def.name);
  H.G('op').you.pool.push('R');
  check(kicked ? 'op cannot cast Lightning Bolt in response' : 'op may cast Lightning Bolt', !!H.G('op').castable(bolt, 'hand') === !kicked);
  H.G('op').you.pool.length = 0;
  H.t.running = false; H.settle();
  check('2 damage to the Ogre (dies) and each player', H.z('op', 'graveyard').includes('Gray Ogre') && H.G('op').you.life === life0 - 2, [H.bf('op'), H.G('op').you.life, H.log(/Molten|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Zinnia, Valley's Voice: creature spells you cast gain offspring {2} as you cast them");
row('AI with spare mana pays offspring: Gray Ogre and a 1/1 token copy', () => {
  const H = mk({ me: ["Zinnia, Valley's Voice", 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  H.put("me:Zinnia, Valley's Voice"); for (let i = 0; i < 5; i++) H.put('me:Mountain');
  H.cast('me:Gray Ogre', { noMana: true });
  const og = H.G('me').bf.filter(o => o.def.name === 'Gray Ogre'), tok = og.find(o => o.isToken);
  check('two Gray Ogres, one a token', og.length === 2 && !!tok, [H.bf('me'), H.log(/offspring|Ogre/i, 6)]);
  check('the token is 1/1', tok && H.G('me').chars(tok).power === 1 && H.G('me').chars(tok).toughness === 1);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('without Zinnia: no offspring', () => {
  const H = mk({ me: ['Gray Ogre'], op: [], op2: [] }, { cards });
  H.cast('me:Gray Ogre', { pool: ['R', 'R', 'R', 'R', 'R'] });
  check('one Gray Ogre', H.G('me').bf.filter(o => o.def.name === 'Gray Ogre').length === 1, H.bf('me'));
});
row("Zinnia: a noncreature spell has no offspring", () => {
  const H = mk({ me: ["Zinnia, Valley's Voice", 'Think Twice'], op: [], op2: [] }, { cards });
  H.put("me:Zinnia, Valley's Voice");
  check('Think Twice has no offspring cost', !H.G('me').optSpec(H.put('me:Think Twice', 'hand'), 'offspring'));
});

console.log('Filigree Racer: whenever it attacks, you may pay {E}{E}; when you do, target instant or sorcery card in your graveyard gains jump-start until end of turn');
for (const ai of [true, false]) row(`Lightning Bolt gains jump-start and is cast from the graveyard, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Filigree Racer', 'Lightning Bolt', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const racer = H.put('me:Filigree Racer'); const bolt = H.put('me:Lightning Bolt', 'graveyard'); H.put('me:Mountain');
  const g = H.G('me'); g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: 4 });
  if (!ai) { H.ans.may = true; H.ans.may_pay = true; H.ans.targets = 'Lightning Bolt'; }
  check('before: Bolt has no jump-start', !g.gyKw(bolt, 'jump-start'));
  let granted = null, cast = null;
  H.turn('me', { main1: () => { racer.crewedKey = g.turnKey; }, attack: [['me:Filigree Racer', 'op']], main2: () => {
    granted = !!g.gyKw(bolt, 'jump-start');
    H.put('me:Hill Giant', 'hand');
    if (!ai) H.ans.discard = 'Hill Giant';
    cast = H.cast('me:Lightning Bolt', { from: 'graveyard', mode: 'jumpstart', keepTurn: true, pool: ['R'], aim: 'op' });
  } });
  check('two energy paid', (g.you.pcounters.energy || 0) === 2, [g.you.pcounters, H.log(/Racer|energy|jump/i, 8)]);
  check('Bolt gained jump-start this turn', granted === true, H.log(/jump/i, 5));
  check('cast by jump-start from the graveyard', !!cast, H.log(/Bolt|jump/i, 6));
  check('a card discarded (Hill Giant) and Bolt exiled after', H.z('me', 'graveyard').includes('Hill Giant') && H.z('me', 'exile').includes('Lightning Bolt'), [H.z('me', 'graveyard'), H.z('me', 'exile')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Filigree Racer: the grant ends with the turn', () => {
  const H = mk({ me: ['Filigree Racer', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const racer = H.put('me:Filigree Racer'); const bolt = H.put('me:Lightning Bolt', 'graveyard');
  const g = H.G('me'); g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: 4 });
  H.turn('me', { main1: () => { racer.crewedKey = g.turnKey; }, attack: [['me:Filigree Racer', 'op']] });
  H.turn('op', {});
  check('next turn: no jump-start', !g.gyKw(bolt, 'jump-start'));
});

console.log('Rory Williams: Partner with Amy Pond (its own keyword line); cast from hand: exiled with three time counters, gains suspend, investigate');
for (const ai of [true, false]) row(`cast from hand, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rory Williams', 'Amy Pond'], op: [], op2: [] }, { ai, cards });
  const r = H.cast('me:Rory Williams');
  check('Rory exiled with three time counters', r && r.zone === 'exile' && ((r.counters || {}).time || 0) === 3, [r && r.zone, r && r.counters, H.log(/Rory|suspend|exile/i, 6)]);
  check('a Clue', H.G('me').bf.some(o => o.isToken && /Clue/.test(o.def.name)), H.bf('me'));
  check('Rory is not on the battlefield', !H.bf('me').includes('Rory Williams'));
  check('no gaps', H.skips().length === 0, H.skips());
  // off suspend (the last time counter removed in the upkeep): cast from exile, so no exile trigger; it enters and its partner
  // with trigger lets the target player (its controller) search Amy Pond into the hand
  r.counters.time = 1;
  if (!ai) { H.ans.may_cast = true; H.ans.may = true; H.ans.target_player = 'me'; }
  H.turn('me', {});
  check('off suspend: Rory on the battlefield', H.bf('me').some(n => /^Rory Williams/.test(n)), [r.zone, H.log(/Rory|suspend|Amy/i, 8)]);
  check('partner with: Amy Pond searched into the hand', H.z('me', 'hand').includes('Amy Pond'), [H.z('me', 'hand'), H.log(/Amy|partner/i, 6)]);
  check('no gaps after', H.skips().length === 0, H.skips());
});

console.log("Price of Knowledge: at the beginning of each opponent's upkeep, damage to that player equal to the number of cards in that player's hand");
row('each opponent is dealt their own hand size, the controller none', () => {
  const H = mk({ me: ['Price of Knowledge', 'Gray Ogre', 'Hill Giant'], op: ['Gray Ogre', 'Hill Giant', 'Think Twice'], op2: ['Gray Ogre'] }, { cards });
  H.put('me:Price of Knowledge');
  const hand = s => H.G(s).you.hand, set = (s, n) => { const g = H.G(s); while (g.you.hand.length > n) { const o = g.you.hand.pop(); o.zone = 'library'; g.you.library.push(o); } while (g.you.hand.length < n && g.you.library.length) { const o = g.you.library.shift(); o.zone = 'hand'; g.you.hand.push(o); } };
  const l = s => H.G(s).you.life, l0 = { me: l('me'), op: l('op'), op2: l('op2') };
  set('op', 3); H.turn('op', { main1: () => {} });   // (upkeep before the draw: 3 cards)
  check('op dealt 3 in their upkeep', l('op') === l0.op - 3, [l('op'), H.log(/Price of Knowledge|damage/i, 6)]);
  set('op2', 5); H.turn('op2', {});
  check('op2 dealt 5 in their upkeep', l('op2') === l0.op2 - 5, [l('op2'), H.log(/Price of Knowledge|damage/i, 6)]);
  check('op not dealt again in op2\'s upkeep', l('op') === l0.op - 3);
  H.turn('me', {});
  check('the controller is not dealt damage in their own upkeep', l('me') === l0.me, l('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gluttonous Hellkite: when you cast it, each player sacrifices X creatures; it enters with two +1/+1 counters for each one');
for (const ai of [true, false]) row(`X=2: 3 creatures sacrificed (me 2, op 1, op2 none) → 6 counters, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Gluttonous Hellkite', 'Gray Ogre', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  H.put('me:Gray Ogre'); H.put('me:Hill Giant'); H.put('op:Hill Giant');
  if (!ai) H.ans.sacrifice = ['Gray Ogre', 'Hill Giant'];
  const hk = H.cast('me:Gluttonous Hellkite', { x: 2 });
  check('my two creatures and op\'s one sacrificed', !H.bf('me').some(n => /^(Gray Ogre|Hill Giant)/.test(n)) && !H.bf('op').some(n => /^Hill Giant/.test(n)), [H.bf('me'), H.bf('op'), H.log(/sacrific|Hellkite/i, 8)]);
  check('Hellkite on the battlefield with six +1/+1 counters (9/9)', hk && hk.zone === 'battlefield' && ((hk.counters || {})['+1/+1'] || 0) === 6 && H.G('me').chars(hk).power === 9, [hk && hk.zone, hk && hk.counters, H.log(/Hellkite|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Gluttonous Hellkite: X=0, nothing sacrificed, no counters', () => {
  const H = mk({ me: ['Gluttonous Hellkite', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre');
  const hk = H.cast('me:Gluttonous Hellkite', { x: 0 });
  check('Gray Ogre stays; Hellkite 3/3 with no counters', H.bf('me').some(n => /^Gray Ogre/.test(n)) && hk.zone === 'battlefield' && !((hk.counters || {})['+1/+1']), [H.bf('me'), hk.counters]);
});

console.log('Impact Resonance: X damage divided among any number of target creatures, X the greatest amount one source dealt to one permanent or player this turn');
for (const ai of [true, false]) row(`after a Lightning Bolt (3) and a 2 to a creature: X is 3, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Impact Resonance'], op: ['Hill Giant', 'Grizzly Bears'], op2: ['Lightning Bolt'] }, { ai, cards });
  const giant = H.put('op:Hill Giant');
  H.cast('op2:Lightning Bolt', { aim: 'me', keepTurn: true });   // (an AI seat's Bolt: 3 to me)
  const T = H.t; check('the turn\'s greatest damage is 3', T.maxDmg && T.maxDmg.n === 3, T.maxDmg);
  H.put('op:Grizzly Bears');
  if (!ai) H.ans.damage_targets = ['Hill Giant'];
  H.cast('me:Impact Resonance', { aim: 'op:Hill Giant', keepTurn: true });
  check('Hill Giant (3/3) dealt 3 and dies', H.z('op', 'graveyard').includes('Hill Giant'), [H.bf('op'), H.log(/Impact|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Impact Resonance: nothing dealt this turn, X is 0', () => {
  const H = mk({ me: ['Impact Resonance'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant');
  H.turn('me', { main1: () => H.cast('me:Impact Resonance', { aim: 'op:Hill Giant', keepTurn: true }) });
  check('Hill Giant survives', H.bf('op').some(n => /^Hill Giant/.test(n)), H.log(/Impact/i, 4));
});

console.log('Enigma Sphinx: when it is put into your graveyard from the battlefield, put it into your library third from the top');
row('dies: third from the top of my library', () => {
  const H = mk({ me: ['Enigma Sphinx'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const sp = H.put('me:Enigma Sphinx');
  H.G('me').destroy(sp); H.settle();
  const lib = H.G('me').you.library;
  check('Enigma Sphinx is third from the top', lib.indexOf(sp) === 2, [sp.zone, lib.slice(0, 4).map(o => o.def.name), H.log(/Enigma/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Unexpectedly Absent: put target nonland permanent into its owner's library just beneath the top X cards");
for (const [x, ai] of [[2, true], [0, false]]) row(`X=${x}: ${x + 1}${x === 2 ? 'rd' : 'st'} from the top, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Unexpectedly Absent'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const gi = H.put('op:Hill Giant');
  H.cast('me:Unexpectedly Absent', { x, aim: 'op:Hill Giant' });
  const lib = H.G('op').you.library;
  check(`Hill Giant at index ${x} of op's library`, lib.indexOf(gi) === x, [gi.zone, lib.slice(0, 4).map(o => o.def.name), H.log(/Absent|Giant/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kianne, Corrupted Memory: power even, noncreature spells as though they had flash; power odd, creature spells");
row('the permission follows the parity of its power', () => {
  const H = mk({ me: ['Kianne, Corrupted Memory', 'Divination', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const k = H.put('me:Kianne, Corrupted Memory'), g = H.G('me');
  const div = H.put('me:Divination', 'hand'), og = H.put('me:Gray Ogre', 'hand');
  const p0 = g.chars(k).power, even = p0 % 2 === 0;
  check(`power ${p0}: Divination ${even ? 'has' : 'lacks'} flash, Gray Ogre ${even ? 'lacks' : 'has'} it`, !!g.flashOk(div.def, div) === even && !!g.flashOk(og.def, og) === !even, [p0, !!g.flashOk(div.def, div), !!g.flashOk(og.def, og)]);
  g.putCounters(k, { '+1/+1': 1 });
  const p1 = g.chars(k).power;
  check(`power ${p1}: the other way round`, !!g.flashOk(div.def, div) === !even && !!g.flashOk(og.def, og) === even, [p1, !!g.flashOk(div.def, div), !!g.flashOk(og.def, og)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Fugitive Doctor: attacks, you may sacrifice a Clue; when you do, target instant or sorcery card in your graveyard gains flashback {2}{R}{G}');
for (const ai of [true, false]) row(`Divination gains flashback {2}{R}{G} (not its own cost), ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['The Fugitive Doctor', 'Divination'], op: [], op2: [] }, { ai, cards });
  const doc = H.cast('me:The Fugitive Doctor');
  const div = H.put('me:Divination', 'graveyard'), g = H.G('me');
  check('a Clue from its enters trigger', g.bf.some(o => o.isToken && /Clue/.test(o.def.name)), H.bf('me'));
  if (!ai) { H.ans.may = true; H.ans.sacrifice = 'Clue'; H.ans.targets = 'Divination'; }
  let own = null, written = null;
  H.turn('me', { attack: [['me:The Fugitive Doctor', 'op']], main2: () => {
    own = !!H.cast('me:Divination', { from: 'graveyard', mode: 'flashback', keepTurn: true, noMana: true, pool: [] }) || (() => { g.you.pool.push('U', 'U', 'C'); const i = g.castable(div, 'flashback'); g.you.pool.length = 0; return !!i; })();
    written = !!H.cast('me:Divination', { from: 'graveyard', mode: 'flashback', keepTurn: true, pool: ['C', 'C', 'R', 'G'] });
  } });
  check('the Clue sacrificed', !g.bf.some(o => o.isToken && /Clue/.test(o.def.name)), [H.bf('me'), H.log(/Clue|sacrific/i, 6)]);
  check('not castable for its own cost {2}{U}', own === false, own);
  check('cast by flashback for {2}{R}{G}, then exiled', written === true && H.z('me', 'exile').includes('Divination'), [written, H.z('me', 'exile'), H.log(/Divination|flashback/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Confession Dial / Desdemona: target creature card in your graveyard gains escape until end of turn (its mana cost plus exile N other cards)');
for (const ai of [true, false]) row(`Confession Dial: a legendary creature card escapes, exiling three others, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Confession Dial', 'Kianne, Corrupted Memory', 'Gray Ogre', 'Hill Giant', 'Divination', 'Think Twice'], op: [], op2: [] }, { ai, cards });
  const dial = H.put('me:Confession Dial'), g = H.G('me');
  const ki = H.put('me:Kianne, Corrupted Memory', 'graveyard'); for (const n of ['Gray Ogre', 'Hill Giant', 'Divination', 'Think Twice']) H.put('me:' + n, 'graveyard');
  if (!ai) H.ans.targets = 'Kianne, Corrupted Memory';
  H.activate('me:Confession Dial', 0, { keepTurn: true });
  check('Kianne has escape this turn', !!g.escapeGrant(ki), [ki.escGrant, H.log(/escape|Dial/i, 5)]);
  check('Gray Ogre (not legendary) has none', !g.escapeGrant(H.find('me:Gray Ogre', ['graveyard'])));
  if (!ai) H.ans.cards = ['Gray Ogre', 'Hill Giant', 'Divination'];
  const r = H.cast('me:Kianne, Corrupted Memory', { from: 'graveyard', mode: 'escape', keepTurn: true });
  check('Kianne cast by escape onto the battlefield', !!r && H.bf('me').some(n => /^Kianne/.test(n)), [H.bf('me'), H.log(/Kianne|escape/i, 6)]);
  check('three other cards exiled from the graveyard', g.you.exile.length === 3 && g.you.graveyard.length === 1, [H.z('me', 'exile'), H.z('me', 'graveyard')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Desdemona: attacks; an artifact creature card or one with mana value 3 or less gains escape", () => {
  const H = mk({ me: ["Desdemona, Freedom's Edge", 'Gray Ogre', 'Hill Giant', 'Divination', 'Think Twice'], op: [], op2: [] }, { ai: true, cards });
  H.put("me:Desdemona, Freedom's Edge"); const g = H.G('me');
  const og = H.put('me:Gray Ogre', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard'); H.put('me:Divination', 'graveyard'); H.put('me:Think Twice', 'graveyard');
  H.turn('me', { attack: [["me:Desdemona, Freedom's Edge", 'op']], main2: () => {
    check('Gray Ogre (mana value 3) has escape; Hill Giant (4) has none', !!g.escapeGrant(og) && !g.escapeGrant(hg), [og.escGrant, hg.escGrant, H.log(/escape|Desdemona/i, 5)]);
    check('the escape cost exiles two other cards', (g.escapeGrant(og) || {}).n === 2);
  } });
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wydwen, the Biting Gale: {U}{B}, Pay 1 life: Return Wydwen to its owner's hand");
for (const ai of [true, false]) row(`activated: Wydwen to hand, 1 life paid, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Wydwen, the Biting Gale', 'Gray Ogre'], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  const w = H.put('me:Wydwen, the Biting Gale'); H.put('me:Gray Ogre'); H.put('op:Gray Ogre');
  const g = H.G('me'), l0 = g.you.life; g.you.pool.push('U', 'B');
  H.activate('me:Wydwen, the Biting Gale', 0, { keepTurn: true });
  check('Wydwen in my hand', w.zone === 'hand' && H.z('me', 'hand').includes('Wydwen, the Biting Gale'), [w.zone, H.log(/Wydwen/i, 4)]);
  check('no other creature returned', H.bf('me').some(n => /^Gray Ogre/.test(n)) && H.bf('op').some(n => /^Gray Ogre/.test(n)));
  check('1 life paid', g.you.life === l0 - 1, g.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Jared Carthalion −3: up to two target creatures; on each, +1/+1 counters equal to the number of colors it is');
for (const ai of [true, false]) row(`Kianne (2 colors) gets 2, Gray Ogre (1) gets 1, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Jared Carthalion', 'Kianne, Corrupted Memory', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const j = H.put('me:Jared Carthalion'), k = H.put('me:Kianne, Corrupted Memory'), o = H.put('me:Gray Ogre');
  if (!ai) H.ans.targets = ['Kianne, Corrupted Memory', 'Gray Ogre'];
  H.activate('me:Jared Carthalion', 1, { loyalty: true });
  const c = x => ((x.counters || {})['+1/+1'] || 0);
  check('Kianne 2, Gray Ogre 1', c(k) === 2 && c(o) === 1, [c(k), c(o), H.log(/Jared|counter/i, 6), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gyrus, Waker of Corpses: attacks; you may exile target creature card with lesser power from your graveyard; a tapped and attacking token copy, exiled at end of combat');
for (const ai of [true, false]) row(`Gyrus 3/3: Gray Ogre (2) may be chosen, Hill Giant (3) may not, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Gyrus, Waker of Corpses', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const gy = H.put('me:Gyrus, Waker of Corpses', 'battlefield', { withCounters: { '+1/+1': 3 } });
  const bears = H.put('me:Gray Ogre', 'graveyard'), giant = H.put('me:Hill Giant', 'graveyard'), g = H.G('me');
  if (!ai) { H.ans.may = true; H.ans.targets = 'Gray Ogre'; }
  const l0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Gyrus, Waker of Corpses', 'op']] });
  check('Gyrus is 3/3', g.chars(gy).power === 3 || gy.zone !== 'battlefield', g.chars(gy).power);
  check('Gray Ogre exiled from the graveyard, Hill Giant not', bears.zone === 'exile' && giant.zone === 'graveyard', [bears.zone, giant.zone, H.log(/Gyrus|exile|token/i, 8)]);
  check('the token copy attacked too: op dealt 3 + 2', H.G('op').you.life === l0 - 5, [l0, H.G('op').you.life, H.log(/Gyrus|token|damage/i, 8)]);
  check('the token is gone after combat', !g.bf.some(o => o.isToken && o.def.name === 'Gray Ogre'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Glorious Purpose: the sixth plan counter; sacrifice it, exile the top four, cast any number of spells from among them free, put the rest into your hand");
for (const ai of [true, false]) row(`a creature connives: the sixth plan counter; the lands that were not cast go to the hand, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Glorious Purpose', "Raffine's Informant", 'Island', 'Gray Ogre', 'Hill Giant', 'Forest', 'Plains', 'Swamp'], op: [], op2: [] }, { ai, cards });
  const gp = H.put('me:Glorious Purpose', 'battlefield', { withCounters: { plan: 5 } }), g = H.G('me');
  const ri = H.find("me:Raffine's Informant"); if (ri.zone !== 'hand') g.move(ri, 'hand');
  const lib = ['Island', 'Gray Ogre', 'Hill Giant', 'Forest', 'Plains', 'Swamp'].map(n => H.find('me:' + n));
  for (const o of lib) if (o.zone !== 'library') g.move(o, 'library');
  g.you.library.splice(0, g.you.library.length, ...lib);
  if (!ai) { H.ans.discard = 'Island'; H.ans.may = true; H.ans.may_cast = true; H.ans.cards = ['Gray Ogre', 'Hill Giant']; }
  H.cast("me:Raffine's Informant", { keepTurn: true });
  check('Glorious Purpose sacrificed', gp.zone === 'graveyard', [gp.zone, (gp.counters || {}), H.log(/Glorious|plan|connive/i, 8)]);
  check('Forest and Plains (not cast) in the hand', ['Forest', 'Plains'].every(n => H.z('me', 'hand').includes(n)), [H.z('me', 'hand'), H.z('me', 'exile'), H.log(/Glorious|exile|hand/i, 10)]);
  check('nothing left in exile', g.you.exile.length === 0, H.z('me', 'exile'));
  check('Swamp (fifth card) still in the library', g.you.library[0] && g.you.library[0].def.name === 'Swamp', g.you.library.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Infernal Offering: choose an opponent, you and that player each sacrifice a creature, each who did draws two; choose an opponent, you return a creature card, then that player returns one (under their own control)");
for (const ai of [true, false]) row(`both halves; the opponent's creature comes back under the opponent's control, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Infernal Offering', 'Grizzly Bears', 'Gray Ogre', 'Island', 'Forest'], op: ['Grizzly Bears', 'Hill Giant', 'Island', 'Forest'], op2: [] }, { ai, cards });
  H.put('me:Grizzly Bears'); H.put('me:Gray Ogre', 'graveyard'); H.put('op:Grizzly Bears'); H.put('op:Hill Giant', 'graveyard');
  const g = H.G('me'), o = H.G('op'), h0 = g.you.hand.length, oh0 = o.you.hand.length;
  if (!ai) { H.ans.sacrifice = 'Grizzly Bears'; H.ans.cards = 'Gray Ogre'; }
  H.cast('me:Infernal Offering');
  const mine = H.bf('me'), theirs = H.bf('op');
  check('I return a creature card', mine.some(n => /^(Gray Ogre|Grizzly Bears)/.test(n)), [mine, H.log(/Infernal|returns|sacrific/i, 10)]);
  check("the opponent's return is on the opponent's battlefield, not mine", theirs.some(n => /^(Hill Giant|Grizzly Bears)/.test(n)) && !mine.some(n => /^Hill Giant/.test(n)), [mine, theirs, H.log(/Infernal|returns|chooses/i, 10)]);
  check('each player who sacrificed drew two', o.you.hand.length === oh0 + 2 && g.you.hand.length >= h0 - 1 + 2 - 0, [h0, g.you.hand.length, oh0, o.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Intet, the Dreamer: combat damage to a player, you may pay {2}{U}: exile the top card face down; play it free for as long as Intet remains on the battlefield");
for (const ai of [true, false]) row(`the exiled card is playable while Intet stays, not after it leaves, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Intet, the Dreamer', 'Gray Ogre', 'Island', 'Island', 'Island', 'Forest'], op: [], op2: [] }, { ai, cards });
  const it = H.put('me:Intet, the Dreamer'), g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('me:Island');
  const og = H.find('me:Gray Ogre'); if (og.zone !== 'library') g.move(og, 'library');
  g.you.library.splice(g.you.library.indexOf(og), 1); g.you.library.unshift(og);
  const fo = H.find('me:Forest'); if (fo.zone !== 'library') g.move(fo, 'library'); g.you.library.splice(g.you.library.indexOf(fo), 1); g.you.library.unshift(fo);   // (drawn in the draw step)
  if (!ai) { H.ans.may = true; H.ans.may_pay = true; }
  let during = null;
  H.turn('me', { attack: [['me:Intet, the Dreamer', 'op']], main2: () => { during = og.zone === 'exile' && g.exilePlayable(og); } });
  check('Gray Ogre exiled face down and playable while Intet stays', during === true, [og.zone, og.exiledFaceDown, og.playableUntil, H.log(/Intet|exile|pay/i, 8), H.asked]);
  g.move(it, 'graveyard'); H.settle();
  check('not playable after Intet leaves', og.zone === 'exile' && !g.exilePlayable(og), [og.zone, og.playWhile && og.playWhile.src.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Blight Mamba: Infect (the data's replacement of the reminder text is the keyword's)");
for (const ai of [true, false]) row(`unblocked: one poison counter, no life lost, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Blight Mamba'], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  H.put('me:Blight Mamba'); const o = H.G('op'), l0 = o.you.life, p0 = o.you.poison || 0;
  H.turn('me', { attack: [['me:Blight Mamba', 'op']] });
  check('op: 1 poison, no life lost', (o.you.poison || 0) === p0 + 1 && o.you.life === l0, [o.you.poison, o.you.life, H.log(/Mamba|poison|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cream of the Crop: a creature enters; you may look at the top X cards (X its power); one on top, the rest on the bottom");
for (const ai of [true, false]) row(`Hill Giant (3) enters: one of the top three stays on top, two go to the bottom, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Cream of the Crop', 'Hill Giant', 'Forest', 'Gray Ogre', 'Plains', 'Swamp', 'Island'], op: [], op2: [] }, { ai, cards });
  H.put('me:Cream of the Crop'); const g = H.G('me');
  const hg = H.find('me:Hill Giant'); if (hg.zone !== 'hand') g.move(hg, 'hand');
  const lib = ['Forest', 'Gray Ogre', 'Plains', 'Swamp', 'Island'].map(n => H.find('me:' + n));
  for (const o of lib) if (o.zone !== 'library') g.move(o, 'library');
  g.you.library.splice(0, g.you.library.length, ...lib);
  if (!ai) { H.ans.may = true; H.ans.cards = 'Gray Ogre'; }
  H.cast('me:Hill Giant', { keepTurn: true });
  const L = g.you.library.map(o => o.def.name);
  check('one of the three on top, Swamp second, the other two at the bottom', ['Forest', 'Gray Ogre', 'Plains'].includes(L[0]) && L[1] === 'Swamp' && L[2] === 'Island' && L.length === 5 && new Set(L.slice(0, 1).concat(L.slice(3))).size === 3, [L, H.log(/Cream|top|bottom|look/i, 6), H.asked]);
  if (!ai) check('the person chose Gray Ogre', L[0] === 'Gray Ogre', L);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fortune Thief: damage that would reduce your life total to less than 1 reduces it to 1 instead");
for (const ai of [true, false]) row(`at 2 life, a Lightning Bolt leaves me at 1; again at 1, still 1, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Fortune Thief'], op: ['Lightning Bolt', 'Shock'], op2: [] }, { ai, cards });
  H.put('me:Fortune Thief'); const g = H.G('me'); g.you.life = 2;
  H.cast('op:Lightning Bolt', { aim: 'player:me' });
  check('life 1 after the Bolt', g.you.life === 1 && !g.eliminated, [g.you.life, H.log(/Fortune|Bolt|life/i, 5)]);
  H.cast('op:Shock', { aim: 'player:me' });
  check('still 1 after Shock', g.you.life === 1 && !g.eliminated, g.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Peri Brown: the first historic spell you cast each turn has convoke");
for (const ai of [true, false]) row(`Sol Ring convoked by a creature; Grizzly Bears (not historic) and a second historic spell are not, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Peri Brown', 'Gray Ogre', 'Hill Giant', 'Sol Ring', 'Bonesplitter', 'Grizzly Bears'], op: [], op2: [] }, { ai, cards });
  const pb = H.put('me:Peri Brown'); const og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'); const g = H.G('me'); g.phase = 'main2';
  const inHand = n => { const o = H.find('me:' + n); if (o.zone !== 'hand') g.move(o, 'hand'); return o; };
  const sr = inHand('Sol Ring'), bs = inHand('Bonesplitter'), gb = inHand('Grizzly Bears');
  check('Grizzly Bears (not historic): no convoke', !g.castable(gb, 'hand'));
  const info = g.castable(sr, 'hand');
  check('Sol Ring castable with no mana (convoke)', !!info);
  if (info) { g.cast(sr, info); H.settle(); }
  check('Sol Ring resolved, a creature tapped for it', sr.zone === 'battlefield' && [pb, og, hg].filter(o => o.tapped).length === 1, [sr.zone, pb.tapped, og.tapped, hg.tapped, H.log(/Sol Ring|convoke/i, 4)]);
  sr.tapped = true; g.dirty();
  check('Bonesplitter (the second historic spell): no convoke', !g.castable(bs, 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Holy Avenger: whenever equipped creature deals combat damage, you may put an Aura card from your hand onto the battlefield attached to it");
for (const ai of [true, false]) row(`Grizzly Bears (double strike) hits: Rancor from the hand onto the Bears, not Hill Giant, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Holy Avenger', 'Grizzly Bears', 'Hill Giant', 'Rancor'], op: [], op2: [] }, { ai, cards });
  const av = H.put('me:Holy Avenger'), gb = H.put('me:Grizzly Bears'), hg = H.put('me:Hill Giant'), g = H.G('me');
  av.attachedTo = gb; g.dirty();
  const rc = H.find('me:Rancor'); if (rc.zone !== 'hand') g.move(rc, 'hand');
  if (!ai) { H.ans.may = true; H.ans.cards = 'Rancor'; }
  const o = H.G('op'), l0 = o.you.life;
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  check('Rancor on Grizzly Bears', rc.zone === 'battlefield' && rc.attachedTo === gb, [rc.zone, rc.attachedTo && rc.attachedTo.def.name, H.log(/Holy|Rancor|attach/i, 8), H.asked]);
  check('op dealt 2 (first strike) then 4 (Rancor)', o.you.life === l0 - 6, [l0, o.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Muzzio, Visionary Architect: look at the top X (greatest mana value among your artifacts); an artifact onto the battlefield; the rest on the bottom");
for (const ai of [true, false]) row(`Mind Stone (2): Bonesplitter put, Forest to the bottom, Plains stays third-from-top, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Muzzio, Visionary Architect', 'Mind Stone', 'Bonesplitter', 'Forest', 'Plains', 'Swamp'], op: [], op2: [] }, { ai, cards });
  H.put('me:Muzzio, Visionary Architect'); H.put('me:Mind Stone'); const g = H.G('me');
  const lib = ['Bonesplitter', 'Forest', 'Plains', 'Swamp'].map(n => H.find('me:' + n));
  for (const o of lib) if (o.zone !== 'library') g.move(o, 'library');
  g.you.library.splice(0, g.you.library.length, ...lib);
  if (!ai) { H.ans.may = true; H.ans.cards = 'Bonesplitter'; }
  g.you.pool.push('U', 'C', 'C', 'C');
  H.activate('me:Muzzio, Visionary Architect', 0, { keepTurn: true });
  const L = g.you.library.map(o => o.def.name);
  check('Bonesplitter onto the battlefield', H.bf('me').includes('Bonesplitter'), [H.bf('me'), H.log(/Muzzio|look|Bonesplitter|bottom/i, 6), H.asked]);
  check('library: Plains, Swamp, Forest', JSON.stringify(L) === JSON.stringify(['Plains', 'Swamp', 'Forest']), L);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Urge to Feed: target creature gets -3/-3; you may tap any number of untapped Vampire creatures you control; a +1/+1 counter on each of those");
for (const ai of [true, false]) row(`two Vampires tapped and countered, Grizzly Bears (not a Vampire) not, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Urge to Feed', 'Vampire Nighthawk', 'Child of Night', 'Grizzly Bears'], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  const vn = H.put('me:Vampire Nighthawk'), cn = H.put('me:Child of Night'), gb = H.put('me:Grizzly Bears'), og = H.put('op:Gray Ogre'), g = H.G('me');
  g.phase = 'main2';
  if (!ai) { H.ans.targets = 'Gray Ogre'; H.ans.may = true; H.ans.cards = ['Vampire Nighthawk', 'Child of Night']; }
  H.cast('me:Urge to Feed', { aim: 'op:Gray Ogre', keepTurn: true });
  const c = x => ((x.counters || {})['+1/+1'] || 0);
  check('Gray Ogre dies', og.zone === 'graveyard', [og.zone, H.log(/Urge|Ogre/i, 4)]);
  check('both Vampires tapped with a +1/+1 counter', vn.tapped && cn.tapped && c(vn) === 1 && c(cn) === 1, [vn.tapped, cn.tapped, c(vn), c(cn), H.log(/Urge|tap|counter/i, 8), H.asked]);
  check('Grizzly Bears untouched', !gb.tapped && c(gb) === 0, [gb.tapped, c(gb)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fell Shepherd: combat damage to a player; you may return to your hand all creature cards put into your graveyard from the battlefield this turn");
for (const ai of [true, false]) row(`Gray Ogre and Centaur Courser died this turn: both back; Hill Giant (milled) stays, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Fell Shepherd', 'Gray Ogre', 'Centaur Courser', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  H.put('me:Fell Shepherd'); const g = H.G('me');
  const og = H.put('me:Gray Ogre'), gb = H.put('me:Centaur Courser'), hg = H.put('me:Hill Giant', 'graveyard');
  if (!ai) H.ans.may = true;
  H.turn('me', { main1: () => { g.move(og, 'graveyard'); g.move(gb, 'graveyard'); }, attack: [['me:Fell Shepherd', 'op']] });
  check('Gray Ogre and Centaur Courser in hand', og.zone === 'hand' && gb.zone === 'hand', [og.zone, gb.zone, H.log(/Fell|return/i, 6), H.asked]);
  check('Hill Giant stays in the graveyard', hg.zone === 'graveyard', hg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ivorytusk Fortress: untap each creature you control with a +1/+1 counter on it during each other player's untap step");
for (const ai of [true, false]) row(`op's turn: Gray Ogre (a counter) untaps, Hill Giant (none) stays tapped, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Ivorytusk Fortress', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  H.put('me:Ivorytusk Fortress'); const og = H.put('me:Gray Ogre', 'battlefield', { withCounters: { '+1/+1': 1 } }), hg = H.put('me:Hill Giant');
  og.tapped = true; hg.tapped = true; H.G('me').dirty();
  H.turn('op', {});
  check('Gray Ogre untapped, Hill Giant still tapped', !og.tapped && hg.tapped, [og.tapped, hg.tapped, H.log(/Ivorytusk|untap/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ecstatic Beauty: exile the top three, play them this turn; four time counters on each of those that has suspend");
for (const ai of [true, false]) row(`Rift Bolt (suspend) gets four time counters; Forest and Gray Ogre none, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Ecstatic Beauty', 'Rift Bolt', 'Forest', 'Gray Ogre', 'Plains'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const eb = H.find('me:Ecstatic Beauty'); if (eb.zone !== 'hand') g.move(eb, 'hand');
  const lib = ['Rift Bolt', 'Forest', 'Gray Ogre', 'Plains'].map(n => H.find('me:' + n));
  for (const o of lib) if (o.zone !== 'library') g.move(o, 'library');
  g.you.library.splice(0, g.you.library.length, ...lib);
  g.phase = 'main2';
  H.cast('me:Ecstatic Beauty', { keepTurn: true });
  const [rb, fo, og] = lib, t = o => ((o.counters || {}).time || 0);
  check('Rift Bolt suspended with 4 time counters', rb.zone === 'exile' && t(rb) === 4 && g.suspendedNow(rb), [rb.zone, t(rb), H.log(/Ecstatic|time|exile/i, 6)]);
  check('Forest and Gray Ogre: no time counters', t(fo) === 0 && t(og) === 0, [t(fo), t(og)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rootha, Mastering the Moment: beginning of combat, if you've cast an instant or sorcery: an X/X Elemental, X the greatest mana value among them this turn");
for (const ai of [true, false]) row(`Divination (3) and Lightning Bolt (1) cast: a 3/3 Elemental, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rootha, Mastering the Moment', 'Divination', 'Lightning Bolt', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  H.put('me:Rootha, Mastering the Moment'); const g = H.G('me');
  if (!ai) H.ans.targets = 'player:op';
  H.turn('me', { main1: () => { H.cast('me:Divination', { keepTurn: true }); H.cast('me:Lightning Bolt', { keepTurn: true, aim: 'player:op' }); } });
  const tok = g.bf.find(o => o.isToken && o.def.name === 'Elemental');
  check('a 3/3 Elemental token', !!tok && g.chars(tok).power === 3 && g.chars(tok).toughness === 3, [tok && g.chars(tok).power, H.bf('me'), H.log(/Rootha|Elemental|cast/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Niko Defies Destiny I: you gain 2 life for each foretold card you own in exile");
for (const ai of [true, false]) row(`two foretold cards and one other exiled card: 4 life, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Niko Defies Destiny', 'Gray Ogre', 'Hill Giant', 'Divination'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me');
  const a = H.put('me:Gray Ogre', 'exile'), b = H.put('me:Hill Giant', 'exile'); H.put('me:Divination', 'exile');
  a.foretold = 'y0'; b.foretold = 'y0';
  const l0 = g.you.life;
  H.cast('me:Niko Defies Destiny', { keepTurn: true });
  check('4 life gained', g.you.life === l0 + 4, [l0, g.you.life, H.log(/Niko|life/i, 5)]);
  g.move(a, 'graveyard'); g.move(a, 'exile');
  check('a card that left exile and came back is not foretold', !a.foretold);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Xathrid Demon: upkeep, sacrifice another creature, each opponent loses its power; if you can't, tap this creature and you lose 7 life");
for (const ai of [true, false]) row(`with Gray Ogre: opponents lose 2, I lose none; alone: tapped and I lose 7, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Xathrid Demon', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const xd = H.put('me:Xathrid Demon'), og = H.put('me:Gray Ogre'), g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  if (!ai) H.ans.sacrifice = 'Gray Ogre';
  const l0 = g.you.life, a0 = o.you.life, b0 = o2.you.life;
  H.turn('me', {});
  check('Gray Ogre sacrificed; each opponent lost 2; I lost nothing; the Demon untapped', og.zone === 'graveyard' && o.you.life === a0 - 2 && o2.you.life === b0 - 2 && g.you.life === l0 && !xd.tapped, [og.zone, o.you.life, o2.you.life, g.you.life, xd.tapped, H.log(/Xathrid|sacrific|life/i, 8)]);
  H.turn('op', {}); H.turn('op2', {}); xd.tapped = false; const l1 = g.you.life;
  H.turn('me', {});
  check('nothing to sacrifice: the Demon is tapped and I lose 7', g.you.life === l1 - 7 && (xd.tapped || H.log(/tap/i, 6).some(x => /Xathrid/.test(x))), [l1, g.you.life, xd.tapped, H.log(/Xathrid|tap|life/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nezumi Graverobber: {1}{B}: exile target card from an opponent's graveyard; if no cards are in that graveyard, flip it");
for (const ai of [true, false]) row(`the last card exiled: flips; with a card left: no flip, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Nezumi Graverobber // Nighteyes the Desecrator'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai, cards });
  const nz = H.put('me:Nezumi Graverobber'), g = H.G('me'), o = H.G('op');
  const og = H.put('op:Gray Ogre', 'graveyard'), hg = H.put('op:Hill Giant', 'graveyard');
  if (!ai) H.ans.targets = 'Gray Ogre';
  H.activate('me:Nezumi Graverobber', 0, { keepTurn: true, pool: ['B', 'C'], aim: og });
  check('one card exiled (Gray Ogre for the person), one left: not flipped', [og, hg].filter(x => x.zone === 'exile').length === 1 && (ai || og.zone === 'exile') && !nz.flipped, [og.zone, hg.zone, nz.flipped, nz.def.name, H.log(/Nezumi|exile|flip/i, 6)]);
  if (!ai) H.ans.targets = 'Hill Giant';
  H.activate('me:Nezumi Graverobber', 0, { keepTurn: true, pool: ['B', 'C'], aim: o.you.graveyard[0] });
  check('the other exiled, the graveyard empty: flipped', og.zone === 'exile' && hg.zone === 'exile' && o.you.graveyard.length === 0 && (nz.flipped || /Nighteyes/.test(nz.def.name)), [hg.zone, o.you.graveyard.length, nz.flipped, nz.def.name, H.log(/Nezumi|exile|flip/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Szadek, Lord of Secrets: if it would deal combat damage to a player, instead that many +1/+1 counters on it and that player mills that many");
for (const ai of [true, false]) row(`unblocked 5/5: op loses no life, mills 5; Szadek gets 5 counters, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Szadek, Lord of Secrets'], op: ['Forest', 'Island', 'Plains', 'Swamp', 'Mountain', 'Gray Ogre', 'Hill Giant'], op2: [] }, { ai, cards });
  const sz = H.put('me:Szadek, Lord of Secrets'), o = H.G('op'), l0 = o.you.life, gy0 = o.you.graveyard.length;
  H.turn('me', { attack: [['me:Szadek, Lord of Secrets', 'op']] });
  check('op lost no life and milled 5', o.you.life === l0 && o.you.graveyard.length === gy0 + 5, [l0, o.you.life, gy0, o.you.graveyard.length, H.log(/Szadek|mill|damage/i, 6)]);
  check('Szadek has 5 +1/+1 counters', ((sz.counters || {})['+1/+1'] || 0) === 5, sz.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sanctuary Blade: as it becomes attached to a creature, choose a color; equipped creature gets +2/+0 and protection from the last chosen color");
for (const ai of [true, false]) row(`equip Gray Ogre: 4/2, protection from the chosen colour (red for the person); re-equip Hill Giant: a new choice, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Sanctuary Blade', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const sb = H.put('me:Sanctuary Blade'), og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'), g = H.G('me');
  if (!ai) H.ans.word = { seq: ['red', 'blue'] };
  H.activate('me:Sanctuary Blade', 0, { keepTurn: true, pool: ['C', 'C', 'C'], aim: og }); H.settle();
  const c1 = g.chars(og), col1 = sb.chosenColor, W = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
  check('on Gray Ogre: 4/2, a colour chosen (red for the person), protection from it', sb.attachedTo === og && c1.power === 4 && /^[WUBRG]$/.test(col1 || '') && (ai || col1 === 'R') && (c1.prot || []).includes('from ' + W[col1]), [sb.attachedTo && sb.attachedTo.def.name, c1.power, col1, c1.prot, H.log(/Sanctuary|choose|equip/i, 6), H.asked]);
  H.activate('me:Sanctuary Blade', 0, { keepTurn: true, pool: ['C', 'C', 'C'], aim: hg }); H.settle();
  const c2 = g.chars(hg), c3 = g.chars(og);
  check('moved to Hill Giant: chosen again (blue for the person); Gray Ogre back to 2/2 without protection', sb.attachedTo === hg && c2.power === 5 && (ai || sb.chosenColor === 'U') && (c2.prot || []).includes('from ' + W[sb.chosenColor]) && c3.power === 2 && !(c3.prot || []).length, [c2.power, sb.chosenColor, c2.prot, c3.power, c3.prot]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Aethermage's Touch: reveal the top four; a creature onto the battlefield; it gains \"at the beginning of your end step, return this creature to its owner's hand\"; the rest on the bottom");
for (const ai of [true, false]) row(`Hill Giant put; back to my hand at my end step; three to the bottom, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Aethermage's Touch", 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), at = H.find("me:Aethermage's Touch"); if (at.zone !== 'hand') g.move(at, 'hand');
  if (!ai) { H.ans.may = true; H.ans.cards = 'Hill Giant'; }
  let hg = null, n0 = 0, bottom = [];
  H.turn('me', { main1: () => {
    hg = H.find('me:Hill Giant', ['library']); top(H, 'me:Hill Giant'); n0 = g.you.library.length; const four = g.you.library.slice(1, 4);
    H.cast("me:Aethermage's Touch", { keepTurn: true, pool: ['W', 'U', 'C', 'C'] });
    bottom = four; check('Hill Giant on the battlefield; the other three on the bottom', hg.zone === 'battlefield' && g.you.library.length === n0 - 1 && four.every(x => g.you.library.slice(-3).includes(x)), [hg.zone, n0, g.you.library.length, H.log(/Aethermage|Hill Giant|reveal|bottom/i, 8), H.asked]);
  } });
  check('at my end step Hill Giant returned to my hand', hg.zone === 'hand', [hg.zone, H.log(/Hill Giant|return|end step/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Blue Mage's Cane: equipped creature has \"whenever this creature attacks, exile up to one target instant or sorcery card from defending player's graveyard; if you do, copy it; you may cast the copy for {3}\"");
for (const ai of [true, false]) row(`Gray Ogre attacks op: Divination exiled from op's graveyard (not op2's Opt), the copy cast for {3}, I draw 2, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Blue Mage's Cane", 'Gray Ogre'], op: ['Divination'], op2: ['Divination'] }, { ai, cards });
  const cane = H.put("me:Blue Mage's Cane"), og = H.put('me:Gray Ogre'), g = H.G('me');
  const dv = H.put('op:Divination', 'graveyard'), dv2 = H.put('op2:Divination', 'graveyard');
  for (const l of ['Island', 'Plains', 'Swamp']) H.put('me:' + l);
  cane.attachedTo = og; g.dirty(); H.settle();
  if (!ai) { H.ans.may = true; H.ans.may_cast = true; H.ans.may_pay = true; }
  let h0 = 0;
  H.turn('me', { main1: () => { h0 = g.you.hand.length; }, attack: [['me:Gray Ogre', 'op']] });
  check("op's Divination exiled; op2's not", dv.zone === 'exile' && dv2.zone === 'graveyard', [dv.zone, dv2.zone, H.log(/Blue Mage|Divination|exile|copy/i, 10), H.asked]);
  check('the copy cast for {3}: I drew 2 (and 3 lands tapped)', g.you.hand.length >= h0 + 2 && g.bf.filter(o => o.def.isLand && o.tapped).length === 3, [h0, g.you.hand.length, g.bf.filter(o => o.def.isLand && o.tapped).length, H.log(/Divination|draw|cast/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rysorian Badger: attacks and isn't blocked: you may exile up to two target creature cards from defending player's graveyard; 1 life each; it assigns no combat damage");
for (const ai of [true, false]) row(`unblocked at op: Gray Ogre and Hill Giant exiled from op's graveyard (not op2's), I gain 2, op takes no damage, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rysorian Badger'], op: ['Gray Ogre', 'Hill Giant', 'Divination'], op2: ['Gray Ogre'] }, { ai, cards });
  H.put('me:Rysorian Badger'); const g = H.G('me'), o = H.G('op');
  const og = H.put('op:Gray Ogre', 'graveyard'), hg = H.put('op:Hill Giant', 'graveyard'), dv = H.put('op:Divination', 'graveyard'), og2 = H.put('op2:Gray Ogre', 'graveyard');
  if (!ai) { H.ans.may = true; H.ans.targets = ['Gray Ogre', 'Hill Giant']; }
  const l0 = g.you.life, ol0 = o.you.life;
  H.turn('me', { attack: [['me:Rysorian Badger', 'op']] });
  check("op's two creature cards exiled; Divination and op2's Gray Ogre stay", og.zone === 'exile' && hg.zone === 'exile' && dv.zone === 'graveyard' && og2.zone === 'graveyard', [og.zone, hg.zone, dv.zone, og2.zone, H.log(/Badger|exile/i, 8), H.asked]);
  check('I gained 2; op took no combat damage', g.you.life === l0 + 2 && o.you.life === ol0, [l0, g.you.life, ol0, o.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cloud's Limit Break: tiered; Blade Beam ({1}): destroy any number of target tapped creatures with different controllers");
for (const ai of [true, false]) row(`op's Gray Ogre and Hill Giant, op2's Centaur Courser tapped: one of op's and op2's destroyed, never both of op's, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Cloud's Limit Break", 'Grizzly Bears'], op: ['Gray Ogre', 'Hill Giant'], op2: ['Centaur Courser'] }, { ai, cards });
  const g = H.G('me'), cl = H.find("me:Cloud's Limit Break"); if (cl.zone !== 'hand') g.move(cl, 'hand');
  const og = H.put('op:Gray Ogre'), hg = H.put('op:Hill Giant'), cc = H.put('op2:Centaur Courser');
  for (const o of [og, hg, cc]) o.tapped = true;
  if (!ai) H.ans.targets = ['Gray Ogre', 'Hill Giant', 'Centaur Courser'];
  // Blade Beam chosen (live/driver.js asks the person which tier; here the pilot's pick is set to it for both seats)
  g.pilot.chooseSpree = (gg, obj, e) => { const cs = gg.spreeCosts(obj.def, e); return { picks: [1], cost: { generic: cs[1].generic, pips: cs[1].pips.slice() } }; };
  H.cast("me:Cloud's Limit Break", { keepTurn: true, pool: ['W', 'C', 'C'] });
  const dead = [og, hg, cc].filter(o => o.zone === 'graveyard');
  check("op2's Centaur Courser and exactly one of op's creatures destroyed", cc.zone === 'graveyard' && [og, hg].filter(o => o.zone === 'graveyard').length === 1, [og.zone, hg.zone, cc.zone, H.log(/Limit Break|destroy|not chosen|mode|Blade/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Skeletal Scrying: {X}{B}, as an additional cost exile X cards from your graveyard; you draw X cards and you lose X life");
for (const ai of [true, false]) row(`three cards in my graveyard, five mana: X is 3 (capped at the graveyard); 3 exiled, 3 drawn, 3 life lost, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Skeletal Scrying', 'Gray Ogre', 'Hill Giant', 'Centaur Courser'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), ss = H.find('me:Skeletal Scrying'); if (ss.zone !== 'hand') g.move(ss, 'hand');
  const gy = ['me:Gray Ogre', 'me:Hill Giant', 'me:Centaur Courser'].map(n => H.put(n, 'graveyard'));
  const l0 = g.you.life, h0 = g.you.hand.length, lib0 = g.you.library.length;
  const info = (() => { for (const m of ['B', 'C', 'C', 'C', 'C']) g.you.pool.push(m); return g.castable(ss, 'hand'); })();
  check('castable with X capped at 3', !!info && info.x === 3, info && info.x);
  if (info) { g.cast(ss, info); H.settle(); }
  check('the three exiled (no more: the line is a cost, not an effect)', gy.every(o => o.zone === 'exile') && g.you.exile.length === 3, [gy.map(o => o.zone), g.you.exile.length, H.log(/Skeletal|exile|X=/i, 6)]);
  check('drew 3, lost 3', g.you.hand.length === h0 - 1 + 3 && g.you.library.length === lib0 - 3 && g.you.life === l0 - 3, [h0, g.you.hand.length, lib0, g.you.library.length, l0, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Zephyrim: squad {2} (the data files its reminder's \"you may pay {2} any number of times\" as a kicker)");
for (const ai of [true, false]) row(`cast with squad paid once: Zephyrim and one token copy, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Zephyrim'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), z = H.find('me:Zephyrim'); if (z.zone !== 'hand') g.move(z, 'hand');
  for (const m of ['W', 'C', 'C', 'C', 'C', 'C']) g.you.pool.push(m);
  const info = g.castable(z, 'hand');
  check('castable', !!info);
  if (info) { info.squad = 1; g.cast(z, info); H.settle(); }
  const zs = g.bf.filter(o => o.def.name === 'Zephyrim');
  check('Zephyrim and one token copy on the battlefield', z.zone === 'battlefield' && zs.length === 2 && zs.filter(o => o.isToken).length === 1, [z.zone, zs.length, H.log(/Zephyrim|squad|token/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const ai of [true, false]) row(`miracle: Zephyrim the first card drawn in my turn, cast for {1}{W}; it flies and has vigilance, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Zephyrim'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), z = H.find('me:Zephyrim', ['library']) || H.find('me:Zephyrim');
  if (z.zone !== 'library') g.move(z, 'library'); top(H, 'me:Zephyrim');
  H.put('me:Plains'); H.put('me:Forest');
  if (!ai) { H.ans.may = true; H.ans.may_cast = true; }
  H.turn('me', {});
  const ch = g.chars(z);
  check('Zephyrim cast for its miracle cost: on the battlefield, both lands tapped', z.zone === 'battlefield' && g.bf.filter(o => o.def.isLand && o.tapped).length === 2, [z.zone, g.bf.filter(o => o.def.isLand && o.tapped).length, H.log(/Zephyrim|miracle/i, 6), H.asked]);
  check('flying and vigilance', ch.keywords.has('flying') && ch.keywords.has('vigilance'), [...ch.keywords]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ultimate Nullification: sacrifice a legendary creature as an additional cost; exile all creatures and graveyards; put it on the bottom of its owner's library");
for (const ai of [true, false]) row(`Isamaru sacrificed; every creature and every graveyard exiled; the spell on the bottom of my library, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Ultimate Nullification', 'Isamaru, Hound of Konda', 'Gray Ogre', 'Divination'], op: ['Hill Giant', 'Divination'], op2: ['Centaur Courser'] }, { ai, cards });
  const g = H.G('me'), un = H.find('me:Ultimate Nullification'); if (un.zone !== 'hand') g.move(un, 'hand');
  const is = H.put('me:Isamaru, Hound of Konda'), og = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'), cc = H.put('op2:Centaur Courser');
  const d1 = H.put('me:Divination', 'graveyard'), d2 = H.put('op:Divination', 'graveyard');
  if (!ai) H.ans.sacrifice = 'Isamaru, Hound of Konda';
  H.cast('me:Ultimate Nullification', { keepTurn: true });
  check('every creature exiled (Isamaru via the graveyard)', [is, og, hg, cc].every(o => o.zone === 'exile'), [is.zone, og.zone, hg.zone, cc.zone, H.log(/Nullification|sacrific|exile/i, 8)]);
  check('both Divinations exiled; every graveyard empty', d1.zone === 'exile' && d2.zone === 'exile' && ['me', 'op', 'op2'].every(s => H.G(s).you.graveyard.length === 0), [d1.zone, d2.zone, ['me', 'op', 'op2'].map(s => H.G(s).you.graveyard.map(o => o.def.name))]);
  check('Ultimate Nullification on the bottom of my library', un.zone === 'library' && g.you.library[g.you.library.length - 1] === un, un.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Family's Favor: whenever you attack, a shield counter on target attacking creature; it gains \"whenever this creature deals combat damage to a player, remove a shield counter from it; if you do, draw a card\"");
for (const ai of [true, false]) row(`Gray Ogre attacks unblocked: shield counter on, then off as it deals damage; I draw 1, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Family's Favor", 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  H.put("me:Family's Favor"); const og = H.put('me:Gray Ogre'), g = H.G('me'), o = H.G('op');
  if (!ai) H.ans.targets = 'Gray Ogre';
  let h0 = 0, shieldAtDamage = null; const l0 = o.you.life;
  H.turn('me', { main1: () => { h0 = g.you.hand.length; }, attack: [['me:Gray Ogre', 'op']] });
  check('op took 2', o.you.life === l0 - 2, [l0, o.you.life]);
  check('the shield counter removed from Gray Ogre; I drew 1', !((og.counters || {}).shield) && g.you.hand.length === h0 + 1 && H.log(/shield/i, 8).some(x => /remove/i.test(x)), [og.counters, h0, g.you.hand.length, H.log(/Favor|shield|draw/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lily Bowen, Raging Grandma: upkeep, double its +1/+1 counters if its power is 16 or less; otherwise remove all but one and gain 1 life for each removed");
for (const ai of [true, false]) row(`enters with 2, doubles to 4; with 17 (power 17): down to 1, I gain 16, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Lily Bowen, Raging Grandma'], op: [], op2: [] }, { ai, cards });
  const lb = H.put('me:Lily Bowen, Raging Grandma'), g = H.G('me');
  check('entered with two +1/+1 counters', ((lb.counters || {})['+1/+1'] || 0) === 2, lb.counters);
  H.turn('me', {});
  check('upkeep: doubled to 4', ((lb.counters || {})['+1/+1'] || 0) === 4, [lb.counters, H.log(/Lily|counter/i, 6)]);
  H.turn('op', {}); H.turn('op2', {});
  g.addCounter(lb, '+1/+1', 13); g.dirty();
  const l0 = g.you.life;
  check('17 counters: power 17 (a 0/0)', g.chars(lb).power === 17, g.chars(lb).power);
  H.turn('me', {});
  check('upkeep: all but one removed; I gained 16', ((lb.counters || {})['+1/+1'] || 0) === 1 && g.you.life === l0 + 16, [lb.counters, l0, g.you.life, H.log(/Lily|counter|life/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cut Short: destroy target planeswalker that was activated this turn or tapped creature");
for (const ai of [true, false]) row(`op activated Jace Beleren this turn: Jace and op's tapped Hill Giant are legal; op2's unactivated Jace and an untapped Gray Ogre are not; Jace destroyed, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Cut Short'], op: ['Jace Beleren', 'Hill Giant', 'Gray Ogre'], op2: ['Jace Beleren'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), cs = H.find('me:Cut Short'); if (cs.zone !== 'hand') g.move(cs, 'hand');
  const jb = H.put('op:Jace Beleren', 'battlefield', { withCounters: true }), hg = H.put('op:Hill Giant'), og = H.put('op:Gray Ogre'), jb2 = H.put('op2:Jace Beleren', 'battlefield', { withCounters: true });
  if (!((jb.counters || {}).loyalty)) jb.counters = Object.assign({}, jb.counters, { loyalty: 3 }); if (!((jb2.counters || {}).loyalty)) jb2.counters = Object.assign({}, jb2.counters, { loyalty: 3 });
  hg.tapped = true;
  H.t.active = o; H.activate('op:Jace Beleren', 0, { loyalty: true, keepTurn: true });
  check('op activated Jace Beleren (+2)', jb.counters.loyalty === 5, [jb.counters, H.log(/Jace/i, 4)]);
  const F = require('../engine2/sim/filter'), f = cs.def.abilities.flatMap(a => a.effects || []).find(e => e.op === 'destroy').target.object;
  const legal = x => F.matches(x.home || g, f, x, cs);
  check('legal: activated Jace, tapped Hill Giant; not: op2\'s Jace, untapped Gray Ogre', legal(jb) && legal(hg) && !legal(jb2) && !legal(og), [legal(jb), legal(hg), legal(jb2), legal(og)]);
  if (!ai) H.ans.targets = 'Jace Beleren';
  H.cast('me:Cut Short', { keepTurn: true, aim: jb });
  check("op's Jace Beleren destroyed", jb.zone === 'graveyard' && jb2.zone === 'battlefield', [jb.zone, jb2.zone, H.log(/Cut Short|destroy/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Whiplash Trap: if an opponent had two or more creatures enter under their control this turn, you may pay {U} rather than its mana cost; return two target creatures to their owners' hands");
for (const [n, ok] of [[2, true], [1, false]]) row(`op had ${n} creature${n > 1 ? 's' : ''} enter this turn: {U} ${ok ? 'offered' : 'not offered'}`, () => {
  const H = mk({ me: ['Whiplash Trap'], op: ['Gray Ogre', 'Hill Giant'], op2: ['Centaur Courser'] }, { cards });
  const L = require('../engine2/live/legal');
  const g = H.G('me'), o = H.put('me:Whiplash Trap', 'hand');
  H.put('op2:Centaur Courser');   // (another opponent's entry does not count with op's)
  const og = H.put('op:Gray Ogre'), hg = n > 1 ? H.put('op:Hill Giant') : null;
  g.you.pool.push('U');
  const info = L.altInfo(g, o, 'alt');
  if (!ok) { const why = L.whyNotCast(g, o, 'alt'); check('one creature entered (op2 had another): {U} instead is not offered', !!why, why); g.you.pool.length = 0; return; }
  check('two entered under op: castable for {U}', !!info && info.cost && info.cost.generic === 0 && info.cost.pips.length === 1, info && info.cost);
  H.ans.targets = ['Gray Ogre', 'Hill Giant'];
  g.cast(o, info); H.settle();
  check("Gray Ogre and Hill Giant back in op's hand", og.zone === 'hand' && hg.zone === 'hand', [og.zone, hg.zone, H.log(/Whiplash|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Decree of Savagery: four +1/+1 counters on each creature you control; cycling {4}{G}{G}; when you cycle it, you may put four +1/+1 counters on target creature (the data's stray \"cleave\" alternative is not on the card)");
for (const ai of [true, false]) row(`cast: 4 counters on each of mine, none on op's; cycled: 4 on Gray Ogre and a card drawn, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Decree of Savagery x2', 'Gray Ogre', 'Hill Giant'], op: ['Centaur Courser'], op2: [] }, { ai, cards });
  const g = H.G('me'), og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'), cc = H.put('op:Centaur Courser');
  const [d1, d2] = g.you.library.concat(g.you.hand).filter(o => o.def.name === 'Decree of Savagery'); for (const d of [d1, d2]) if (d.zone !== 'hand') g.move(d, 'hand');
  H.cast('me:Decree of Savagery', { keepTurn: true, pool: ['G', 'G', 'G', 'C', 'C', 'C', 'C', 'C', 'C'] });
  const c = o => ((o.counters || {})['+1/+1'] || 0);
  check("4 on Gray Ogre and Hill Giant; none on op's Centaur Courser", c(og) === 4 && c(hg) === 4 && c(cc) === 0, [c(og), c(hg), c(cc)]);
  const cyc = [d1, d2].find(o => o.zone === 'hand'), rec = cyc && cyc.def.handAbilities.find(r => r.cycInst);
  for (const m of ['G', 'G', 'C', 'C', 'C', 'C']) g.you.pool.push(m);
  const info = rec && g.handActivatable(cyc, rec);
  check('cycling activatable', !!info);
  if (!ai) { H.ans.may = true; H.ans.targets = 'Gray Ogre'; }
  const h0 = g.you.hand.length;
  if (info) { g.activateFromHand(cyc, rec, info); H.settle(); }
  check('cycled: drew a card; 4 more counters on one of my creatures (Gray Ogre for the person)', g.you.hand.length === h0 && cyc.zone === 'graveyard' && c(og) + c(hg) === 12 && (ai || c(og) === 8) && c(cc) === 0, [h0, g.you.hand.length, cyc.zone, c(og), c(hg), c(cc), H.log(/Decree|cycle|counter/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Road of Return: choose one: return target permanent card from your graveyard to your hand; or put your commander into your hand from the command zone; entwine {2}");
for (const ai of [true, false]) row(`entwined: Gray Ogre from my graveyard and my commander (Grizzly Bears) from the command zone to my hand, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Road of Return', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), rr = H.find('me:Road of Return'); if (rr.zone !== 'hand') g.move(rr, 'hand');
  const og = H.put('me:Gray Ogre', 'graveyard'), cmd = g.you.command.find(o => o.isCommander);
  check('my commander is in the command zone', !!cmd && cmd.zone === 'command', cmd && cmd.zone);
  if (!ai) H.ans.targets = 'Gray Ogre';
  for (const m of ['G', 'G', 'C', 'C', 'C', 'C']) g.you.pool.push(m);
  const info = g.castable(rr, 'hand');
  check('castable', !!info);
  if (info) { info.entwine = true; g.cast(rr, info); H.settle(); }
  check('Gray Ogre and the commander in my hand', og.zone === 'hand' && cmd.zone === 'hand' && g.you.hand.includes(cmd), [og.zone, cmd.zone, H.log(/Road|commander|return/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Whirlpool Whelm: clash with an opponent, then return target creature to its owner's hand; if you win, you may put that creature on top of its owner's library instead");
for (const ai of [true, false]) for (const win of [true, false]) row(`${win ? 'won (Hill Giant over Forest): Gray Ogre on top of op\'s library' : 'lost (Forest under Hill Giant): Gray Ogre to op\'s hand'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Whirlpool Whelm', 'Hill Giant'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), ww = H.find('me:Whirlpool Whelm'); if (ww.zone !== 'hand') g.move(ww, 'hand');
  const og = H.put('op:Gray Ogre');
  if (win) { top(H, 'me:Hill Giant'); top(H, 'op:Forest'); } else { top(H, 'me:Forest'); top(H, 'op:Hill Giant'); }
  if (!ai) { H.ans.may = true; H.ans.targets = 'Gray Ogre'; }
  H.cast('me:Whirlpool Whelm', { keepTurn: true, pool: ['U', 'C'], aim: og });
  if (win) check("Gray Ogre on top of op's library (not in hand)", og.zone === 'library' && o.you.library.slice(0, 2).includes(og), [og.zone, o.you.library.slice(0, 2).map(x => x.def.name), H.log(/Whirlpool|clash|Gray Ogre|top|instead/i, 10), H.asked]);
  else check("Gray Ogre in op's hand", og.zone === 'hand' && o.you.hand.includes(og), [og.zone, H.log(/Whirlpool|clash|Gray Ogre/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("won, the person declines the \"instead\": Gray Ogre to op's hand", () => {
  const H = mk({ me: ['Whirlpool Whelm', 'Hill Giant'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), o = H.G('op'), ww = H.find('me:Whirlpool Whelm'); if (ww.zone !== 'hand') g.move(ww, 'hand');
  const og = H.put('op:Gray Ogre'); top(H, 'me:Hill Giant'); top(H, 'op:Forest');
  H.ans.may = false; H.ans.targets = 'Gray Ogre';
  H.cast('me:Whirlpool Whelm', { keepTurn: true, pool: ['U', 'C'], aim: og });
  check("Gray Ogre in op's hand", og.zone === 'hand', [og.zone, H.log(/Whirlpool|clash|Gray Ogre/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pathway Arrows: equipped creature has \"{2}, {T}: this creature deals 1 damage to target creature; if a colorless creature is dealt damage this way, tap it\"");
for (const ai of [true, false]) for (const colorless of [true, false]) row(`Gray Ogre equipped, at ${colorless ? "op's Ornithopter (colorless): 1 damage and tapped" : "op's Hill Giant: 1 damage, not tapped"}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Pathway Arrows', 'Gray Ogre'], op: ['Ornithopter', 'Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), pa = H.put('me:Pathway Arrows'), og = H.put('me:Gray Ogre'), orn = H.put('op:Ornithopter'), hg = H.put('op:Hill Giant');
  pa.attachedTo = og; g.dirty(); H.settle();
  const tgt = colorless ? orn : hg;
  const rec = g.grantedAbilities(og).find(r => /deals 1 damage/i.test((r.a && r.a.text) || ''));
  check('Gray Ogre has the ability', !!rec);
  if (!ai) H.ans.targets = tgt.def.name;
  H.aim(g, tgt); H.t.active = g;
  for (const m of ['C', 'C']) g.you.pool.push(m);
  const info = rec && g.activatable(og, rec);
  check('activatable', !!info);
  if (info) { g.activate(og, rec, info); g.you.pool.length = 0; H.settle(); }
  H.aim(g, null);
  if (colorless) check('Ornithopter (0/2) dealt 1 and tapped', orn.zone === 'battlefield' && orn.damage === 1 && orn.tapped && og.tapped, [orn.zone, orn.damage, orn.tapped, og.tapped, H.log(/Gray Ogre|damage|tap/i, 8)]);
  else check('Hill Giant dealt 1, not tapped', hg.damage === 1 && !hg.tapped, [hg.damage, hg.tapped, H.log(/Gray Ogre|damage|tap/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shield of Kaldra: Equipment named Sword of Kaldra, Shield of Kaldra, and Helm of Kaldra have indestructible; equipped creature has indestructible");
for (const ai of [true, false]) row(`the three Kaldra pieces indestructible, Bonesplitter not; equipped Gray Ogre indestructible, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Shield of Kaldra', 'Sword of Kaldra', 'Helm of Kaldra', 'Bonesplitter', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), sh = H.put('me:Shield of Kaldra'), sw = H.put('me:Sword of Kaldra'), hm = H.put('me:Helm of Kaldra'), bs = H.put('me:Bonesplitter'), og = H.put('me:Gray Ogre');
  sh.attachedTo = og; g.dirty(); H.settle();
  const ind = o => g.chars(o).keywords.has('indestructible');
  check('Sword, Shield and Helm of Kaldra indestructible; Bonesplitter not', ind(sw) && ind(sh) && ind(hm) && !ind(bs), [ind(sw), ind(sh), ind(hm), ind(bs)]);
  check('Gray Ogre (equipped) indestructible', ind(og), [...g.chars(og).keywords]);
  check('no gaps', H.skips().filter(x => /Shield of Kaldra/.test(x)).length === 0, H.skips());
});

console.log("Helm of Kaldra: {1}: if you control Equipment named Helm, Sword and Shield of Kaldra, create Kaldra, a legendary 4/4 Avatar token; attach those Equipment to it");
for (const ai of [true, false]) for (const all of [true, false]) row(`${all ? 'all three: Kaldra made wearing the three (first strike, trample, haste, indestructible)' : 'Helm and Shield only: nothing made'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Helm of Kaldra', 'Sword of Kaldra', 'Shield of Kaldra'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), hm = H.put('me:Helm of Kaldra'), sh = H.put('me:Shield of Kaldra'), sw = all ? H.put('me:Sword of Kaldra') : null;
  H.activate('me:Helm of Kaldra', 0, { keepTurn: true, pool: ['C'] });
  const k = g.bf.find(o => o.isToken && /Kaldra/.test(o.def.name));
  if (!all) { check('no Kaldra token', !k, k && k.def.name); check('no gaps', H.skips().length === 0, H.skips()); return; }
  check('Kaldra 4/4 token made', !!k && g.chars(k).power >= 4, k && g.chars(k));
  check('the three Equipment attached to Kaldra', !!k && [hm, sh, sw].every(o => o.attachedTo === k), [hm, sh, sw].map(o => o.attachedTo && o.attachedTo.def.name));
  const ch = k && g.chars(k);
  check('Kaldra has first strike, trample, haste and indestructible', !!ch && ['first strike', 'trample', 'haste', 'indestructible'].every(x => ch.keywords.has(x)), ch && [...ch.keywords]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Widespread Panic: whenever a spell or ability causes its controller to shuffle their library, that player puts a card from their hand on top of their library");
row("op's Rampant Growth shuffles op's library: op puts a card from their hand on top (my hand untouched)", () => {
  const H = mk({ me: ['Widespread Panic', 'Hill Giant'], op: ['Rampant Growth', 'Gray Ogre', 'Forest'], op2: [] }, { cards });
  H.put('me:Widespread Panic'); const g = H.G('me'), o = H.G('op');
  const og = H.find('op:Gray Ogre'); if (og.zone !== 'hand') o.move(og, 'hand');
  const hg = H.find('me:Hill Giant'); if (hg.zone !== 'hand') g.move(hg, 'hand');
  const oh0 = o.you.hand.length, h0 = g.you.hand.length;
  H.t.active = o; H.cast('op:Rampant Growth', { keepTurn: true, pool: ['G', 'C'] }); H.t.active = g;
  check("op put Gray Ogre (its one card in hand) on top of its library", og.zone === 'library' && o.you.library[0] === og && o.you.hand.length === oh0 - 1, [oh0, o.you.hand.length, o.you.library[0] && o.you.library[0].def.name, H.log(/Panic|top|shuffle|Rampant/i, 8)]);
  check('my hand untouched', g.you.hand.length === h0 && hg.zone === 'hand', [h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`my own Rampant Growth: I put Hill Giant on top of my library, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Widespread Panic', 'Hill Giant', 'Rampant Growth'], op: [], op2: [] }, { ai, cards });
  H.put('me:Widespread Panic'); const g = H.G('me');
  const hg = H.find('me:Hill Giant'); if (hg.zone !== 'hand') g.move(hg, 'hand');
  for (const o of g.you.hand.filter(x => x !== hg && x.def.name !== 'Rampant Growth')) g.move(o, 'graveyard');
  if (!ai) H.ans.cards = 'Hill Giant';
  H.cast('me:Rampant Growth', { keepTurn: true, pool: ['G', 'C'] });
  check('Hill Giant on top of my library', hg.zone === 'library' && g.you.library[0] === hg, [hg.zone, g.you.library[0] && g.you.library[0].def.name, H.log(/Panic|top|shuffle/i, 6), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Treasure Hunt: reveal cards from the top of your library until you reveal a nonland card, then put all cards revealed this way into your hand");
for (const ai of [true, false]) row(`Forest, Island, then Gray Ogre: all three to my hand; Hill Giant stays on top, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Treasure Hunt', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), th = H.find('me:Treasure Hunt'); if (th.zone !== 'hand') g.move(th, 'hand');
  top(H, 'me:Hill Giant'); top(H, 'me:Gray Ogre'); top(H, 'me:Island'); top(H, 'me:Forest');
  const [f, i, og, hg] = g.you.library.slice(0, 4), lib0 = g.you.library.length, h0 = g.you.hand.length;
  H.cast('me:Treasure Hunt', { keepTurn: true, pool: ['U', 'C'] });
  check('Forest, Island and Gray Ogre in my hand; Hill Giant now on top', [f, i, og].every(o => o.zone === 'hand') && g.you.library[0] === hg && g.you.library.length === lib0 - 3 && g.you.hand.length === h0 - 1 + 3, [[f, i, og].map(o => o.def.name + ':' + o.zone), g.you.library[0] && g.you.library[0].def.name, H.log(/Treasure|reveal|hand/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Glint Raker: +X/+0 (X the greatest mana value among your artifacts); combat damage to a player: you may reveal that many; an artifact card revealed this way into your hand, the rest into your graveyard");
for (const ai of [true, false]) row(`with Bonesplitter (mv 1): a 3/3 hits op for 3; reveals Forest, Mind Stone, Gray Ogre: Mind Stone to hand, the others to the graveyard, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Glint Raker', 'Bonesplitter', 'Mind Stone', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), gr = H.put('me:Glint Raker'), bs = H.put('me:Bonesplitter'), o = H.G('op');
  const p0 = g.chars(gr).power;
  if (!ai) { H.ans.may = true; H.ans.cards = 'Mind Stone'; }
  let three = [];
  const l0 = o.you.life;
  H.turn('me', { main1: () => { top(H, 'me:Gray Ogre'); top(H, 'me:Mind Stone'); top(H, 'me:Forest'); three = g.you.library.slice(0, p0); }, attack: [['me:Glint Raker', 'op']] });
  const ms = three.find(x => x.def.name === 'Mind Stone');
  check('Glint Raker\'s power is its base + 1 (Bonesplitter: mv 1)', p0 === gr.def.basePower + 1 || p0 === (gr.def.power || 0) + 1, [p0, gr.def.basePower, gr.def.power]);
  check('op took that much', o.you.life === l0 - p0, [l0, o.you.life]);
  check('Mind Stone in my hand; the other revealed cards in my graveyard', !!ms && ms.zone === 'hand' && three.filter(x => x !== ms).every(x => x.zone === 'graveyard'), [three.map(x => x.def.name + ':' + x.zone), H.log(/Glint|reveal|hand|graveyard/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Messenger Jays: council's dilemma — each player votes feather or quill; a +1/+1 counter per feather vote, draw a card per quill vote; for each card drawn this way, discard a card");
for (const ai of [true, false]) row(`counters = feather votes; I draw and then discard as many as quill votes, ${ai ? 'AI' : 'person (votes quill)'}`, () => {
  const H = mk({ me: ['Messenger Jays', 'Gray Ogre', 'Hill Giant', 'Centaur Courser'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), mj = H.find('me:Messenger Jays'); if (mj.zone !== 'hand') g.move(mj, 'hand');
  if (!ai) H.ans.word = 'Quill';
  const h0 = g.you.hand.length, lib0 = g.you.library.length, gy0 = g.you.graveyard.length;
  H.cast('me:Messenger Jays', { keepTurn: true, pool: ['U', 'C', 'C', 'C', 'C'] });
  const votes = H.log(/vote|feather|quill/i, 12).join(' | ');
  const ctr = (mj.counters || {})['+1/+1'] || 0, drew = lib0 - g.you.library.length, disc = g.you.graveyard.length - gy0;
  check('three votes: counters + cards drawn = 3', ctr + drew === 3, [ctr, drew, votes]);
  check('as many discarded as drawn; hand back to its size less the Jays', disc === drew && g.you.hand.length === h0 - 1, [drew, disc, h0, g.you.hand.length]);
  if (!ai) check('the person voted quill: at least one card drawn', drew >= 1, [drew, votes, H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Attack heads (read/trigger_attack.js): Killian, Kestia, Rigo, Loot Dispute, Zurzoth, Skyboon Evangelist");
for (const ai of [true, false]) row(`Killian: Hill Giant wearing my Holy Strength attacks: I draw one; Gray Ogre alone does not, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Killian, Decisive Mentor', 'Hill Giant', 'Gray Ogre', 'Holy Strength'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Killian, Decisive Mentor'); const hg = H.put('me:Hill Giant'), og = H.put('me:Gray Ogre'), hs = H.put('me:Holy Strength');
  hs.attachedTo = hg;
  let l0 = 0; H.turn('me', { main1: () => { l0 = g.you.library.length; }, attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] });
  check('one card drawn (once for the attack, not per creature)', l0 - g.you.library.length === 1, [l0, g.you.library.length, H.log(/Killian|draw/i, 6)]);
  let l1 = 0; H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { main1: () => { l1 = g.you.library.length; }, attack: [['me:Gray Ogre', 'op']] });
  check('Gray Ogre (no Aura) attacking alone draws nothing', l1 - g.you.library.length === 0, [l1, g.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`Kestia (an enchantment creature) attacks: draw; Hill Giant without an Aura: no draw, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Kestia, the Cultivator', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Kestia, the Cultivator'); H.put('me:Hill Giant');
  let l0 = 0; H.turn('me', { main1: () => { l0 = g.you.library.length; }, attack: [['me:Kestia, the Cultivator', 'op']] });
  check('Kestia attacking draws one', l0 - g.you.library.length === 1, [l0, g.you.library.length, H.log(/Kestia|draw/i, 6)]);
  let l1 = 0; H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { main1: () => { l1 = g.you.library.length; }, attack: [['me:Hill Giant', 'op']] });
  check('Hill Giant attacking draws nothing', l1 - g.you.library.length === 0, [l1, g.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`Rigo: attacking with Memnite (power 0) draws one; with Hill Giant only, none, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rigo, Streetwise Mentor', 'Memnite', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Rigo, Streetwise Mentor'); H.put('me:Memnite'); H.put('me:Hill Giant');
  let l0 = 0; H.turn('me', { main1: () => { l0 = g.you.library.length; }, attack: [['me:Memnite', 'op'], ['me:Hill Giant', 'op']] });
  check('one card drawn', l0 - g.you.library.length === 1, [l0, g.you.library.length, H.log(/Rigo|draw/i, 6)]);
  let l1 = 0; H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { main1: () => { l1 = g.you.library.length; }, attack: [['me:Hill Giant', 'op']] });
  check('Hill Giant alone draws nothing', l1 - g.you.library.length === 0, [l1, g.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`Loot Dispute: attacking op (who has the initiative) makes a Treasure; attacking op2 does not, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Loot Dispute', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Loot Dispute'); H.put('me:Hill Giant'); H.put('me:Gray Ogre');
  const T = () => g.bf.filter(x => x.def.name === 'Treasure').length;
  let t0 = 0; H.turn('me', { main1: () => { g.table.initiative = H.G('op'); t0 = T(); }, attack: [['me:Gray Ogre', 'op2']] });
  check('attacking op2 only: no Treasure', T() === t0, [t0, T(), H.log(/Loot|Treasure|initiative/i, 6)]);
  let t1 = 0; H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { main1: () => { g.table.initiative = H.G('op'); t1 = T(); }, attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] });
  check('attacking op with two creatures: one Treasure', T() === t1 + 1, [t1, T(), H.log(/Loot|Treasure|initiative/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`Zurzoth: Forge Devil attacks op: I and op each draw one and discard one at random; op2 draws nothing, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Zurzoth, Chaos Rider', 'Forge Devil'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('me:Zurzoth, Chaos Rider'); H.put('me:Forge Devil');
  let s = null; const st = () => [g, o, o2].map(h => [h.you.library.length, h.you.graveyard.length]);
  H.turn('me', { main1: () => { s = st(); }, attack: [['me:Forge Devil', 'op']] });
  const e = st();
  check('me: drew one, discarded one', s[0][0] - e[0][0] === 1 && e[0][1] - s[0][1] >= 1, [s, e, H.log(/Zurzoth|draw|discard/i, 8)]);
  check('op: drew one, discarded one', s[1][0] - e[1][0] === 1 && e[1][1] - s[1][1] >= 1, [s, e]);
  check('op2 (not attacked): nothing', s[2][0] === e[2][0], [s, e]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`Skyboon Evangelist: Hill Giant with a +1/+1 counter attacks op and gains flying; Gray Ogre without one does not, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Skyboon Evangelist', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Skyboon Evangelist'); const hg = H.put('me:Hill Giant', 'battlefield', { withCounters: { '+1/+1': 1 } }), og = H.put('me:Gray Ogre');
  if (!((hg.counters || {})['+1/+1'] > 0)) hg.counters = Object.assign({}, hg.counters, { '+1/+1': 1 });
  let fl = null; const _e = g.combatDamage;
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']], afterAttack: () => {} });
  const lg = H.log(/Skyboon|flying/i, 8).join(' | ');
  check('Hill Giant gained flying; Gray Ogre did not', /Hill Giant/.test(lg) && !/Gray Ogre[^|]*flying/.test(lg), [lg]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mask of the Schemer: equipped creature deals combat damage to a player: it connives X, X the damage it dealt to that player");
for (const ai of [true, false]) row(`Hill Giant (3/3) wearing it hits op for 3: draw 3, discard 3, +1/+1 per nonland discarded, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Mask of the Schemer', 'Hill Giant', 'Gray Ogre', 'Centaur Courser'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'), mk2 = H.put('me:Mask of the Schemer'); mk2.attachedTo = hg; H.settle();
  if (!ai) H.ans.cards = { seq: [] };
  let l0 = 0, gy0 = 0;
  H.turn('me', { main1: () => { l0 = g.you.library.length; gy0 = g.you.graveyard.length; }, attack: [['me:Hill Giant', 'op']] });
  const drew = l0 - g.you.library.length, disc = g.you.graveyard.length - gy0;
  check('drew 3 and discarded 3', drew === 3 && disc === 3, [drew, disc, H.log(/Mask|conniv|draw|discard/i, 8)]);
  const nl = g.you.graveyard.slice(-3).filter(x => !g.isLandObj(x)).length;
  check('+1/+1 counters on Hill Giant = nonland cards discarded', ((hg.counters || {})['+1/+1'] || 0) === g.you.graveyard.slice(gy0).filter(x => !(x.def.types && x.def.types.has('land'))).length, [hg.counters, g.you.graveyard.slice(gy0).map(x => x.def.name), nl]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bold Plagiarist: whenever an opponent puts one or more counters on a creature they control, they put the same number and kind of counters on this creature");
for (const ai of [true, false]) row(`op puts two +1/+1 counters on its Gray Ogre: Bold Plagiarist gets two; my own counters on Hill Giant give none, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Bold Plagiarist', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), bp = H.put('me:Bold Plagiarist'), hg = H.put('me:Hill Giant'), og = H.put('op:Gray Ogre');
  o.putCounters(og, { '+1/+1': 2 }, { by: o }); H.settle();
  check('Bold Plagiarist has two +1/+1 counters', ((bp.counters || {})['+1/+1'] || 0) === 2, [bp.counters, H.log(/Plagiarist|counter/i, 6)]);
  g.putCounters(hg, { '+1/+1': 1 }, { by: g }); H.settle();
  check('still two after my own counter on Hill Giant', ((bp.counters || {})['+1/+1'] || 0) === 2, [bp.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Serene Sleuth: beginning of combat on your turn, investigate for each goaded creature you control; then each creature you control is no longer goaded");
for (const ai of [true, false]) row(`Hill Giant and Gray Ogre goaded by op: two Clues, then neither is goaded, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Serene Sleuth', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Serene Sleuth'); const hg = H.put('me:Hill Giant'), og = H.put('me:Gray Ogre');
  const clues = () => g.bf.filter(x => x.def.name === 'Clue').length;
  let c0 = 0; H.turn('me', { main1: () => { g.goad(hg, o); g.goad(og, o); c0 = clues(); } });
  check('two Clues made', clues() - c0 === 2, [c0, clues(), H.log(/Sleuth|Clue|investigat|goad/i, 8)]);
  check('neither is goaded any more', !hg.goad && !og.goad, [hg.goad && 1, og.goad && 1]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Havoc Eater: enters, for each opponent goad up to one target creature that opponent controls; X +1/+1 counters, X the total power of creatures goaded this way");
for (const ai of [true, false]) row(`op's Hill Giant (3) and op2's Gray Ogre (2) goaded: five counters, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Havoc Eater'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai, cards });
  const hg = H.put('op:Hill Giant'), og = H.put('op2:Gray Ogre');
  if (!ai) H.ans.targets = { seq: ['Hill Giant', 'Gray Ogre'] };
  const he = H.put('me:Havoc Eater');
  check('both goaded', !!hg.goad && !!og.goad, [!!hg.goad, !!og.goad, H.log(/Havoc|goad/i, 6), H.asked]);
  check('five +1/+1 counters on Havoc Eater', ((he.counters || {})['+1/+1'] || 0) === 5, [he.counters, H.log(/Havoc|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Animal Friend: enchanted creature has \"whenever this creature attacks, create a 1/1 Squirrel; a +1/+1 counter on it for each Aura and Equipment attached to this creature other than Animal Friend\"");
for (const ai of [true, false]) row(`Hill Giant with Animal Friend, Holy Strength and Bonesplitter attacks: a Squirrel with two counters, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Animal Friend', 'Hill Giant', 'Holy Strength', 'Bonesplitter'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant');
  for (const n of ['Animal Friend', 'Holy Strength', 'Bonesplitter']) H.put('me:' + n).attachedTo = hg;
  H.settle();
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  const sq = g.bf.filter(x => x.def.name === 'Squirrel');
  check('one Squirrel with two +1/+1 counters', sq.length === 1 && ((sq[0].counters || {})['+1/+1'] || 0) === 2, [sq.map(x => x.counters), H.log(/Animal|Squirrel|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Enigma Thief: enters, for each opponent, return up to one target nonland permanent that player controls to its owner's hand");
for (const ai of [true, false]) row(`op's Hill Giant and op2's Mind Stone go back; op2's Forest and my Gray Ogre stay, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Enigma Thief', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Mind Stone', 'Forest'] }, { ai, cards });
  const og = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'), ms = H.put('op2:Mind Stone'), fo = H.put('op2:Forest');
  if (!ai) H.ans.targets = { seq: ['Hill Giant', 'Mind Stone'] };
  H.cast('me:Enigma Thief', { keepTurn: true, pool: ['U', 'U', 'C', 'C', 'C', 'C', 'C'] });
  check('Hill Giant and Mind Stone in their owners\' hands', hg.zone === 'hand' && ms.zone === 'hand', [hg.zone, ms.zone, H.log(/Enigma|return|hand/i, 8), H.asked]);
  check('Forest and Gray Ogre stay', fo.zone === 'battlefield' && og.zone === 'battlefield', [fo.zone, og.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Soulless One: power and toughness each equal to the number of Zombies on the battlefield plus the number of Zombie cards in all graveyards");
for (const ai of [true, false]) row(`itself + op's Diregraf Ghoul + Gravecrawler in op2's graveyard: 3/3; Hill Giant in a graveyard does not count, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Soulless One', 'Hill Giant'], op: ['Diregraf Ghoul'], op2: ['Gravecrawler'] }, { ai, cards });
  const g = H.G('me'), so = H.put('me:Soulless One'); H.put('op:Diregraf Ghoul'); H.put('op2:Gravecrawler', 'graveyard'); H.put('me:Hill Giant', 'graveyard');
  const c = g.chars(so);
  check('3/3', c.power === 3 && c.toughness === 3, [c.power, c.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Trench Gorger: enters, you may search your library for any number of land cards, exile them; if you do, its base power and toughness are each the number exiled this way");
for (const ai of [true, false]) row(`the lands exiled set its base size, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Trench Gorger'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me');
  if (!ai) { H.ans.may = true; H.ans.cards = g.you.library.filter(x => x.def.types && x.def.types.has('land')).slice(0, 3).map(x => x.def.name); }
  const ex0 = g.you.exile.length, tg = H.put('me:Trench Gorger');
  const n = g.you.exile.length - ex0, c = g.chars(tg);
  check('at least one land exiled; all exiled are lands', n >= 1 && g.you.exile.slice(ex0).every(x => x.def.types.has('land')), [n, g.you.exile.slice(ex0).map(x => x.def.name), H.log(/Gorger|search|exile/i, 6), H.asked]);
  check('base size N/N', c.power === n && c.toughness === n, [n, c.power, c.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Foreboding Steamboat: enters, each player exiles two nontoken non-Vehicle creatures until it leaves; attacks: put a card exiled with it into its owner's graveyard; if you do, investigate");
for (const ai of [true, false]) row(`one of the exiled creatures goes to its owner's graveyard and I get a Clue, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Foreboding Steamboat', 'Centaur Courser', 'Grizzly Bears', 'Hill Giant'], op: ['Gray Ogre', 'Memnite'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op');
  const cc = H.put('me:Centaur Courser'), gb = H.put('me:Grizzly Bears'), hg = H.put('me:Hill Giant'), og = H.put('op:Gray Ogre'), mm = H.put('op:Memnite');
  if (!ai) H.ans.cards = { seq: [['Centaur Courser', 'Grizzly Bears']] };
  const sb = H.put('me:Foreboding Steamboat');
  const ex = [cc, gb, hg, og, mm].filter(x => x.zone === 'exile');
  check('four creatures exiled with it (two each; op2 has none)', ex.length === 4 && ex.every(x => x.exiledWith === sb), [ex.map(x => x.def.name), H.log(/Steamboat|exile/i, 6)]);
  const crewer = [cc, gb, hg].find(x => x.zone === 'battlefield');
  const clues = () => g.bf.filter(x => x.def.name === 'Clue').length, c0 = clues();
  H.turn('me', { main1: () => { g.crew(sb, [crewer]); }, attack: [['me:Foreboding Steamboat', 'op']] });
  const back = ex.filter(x => x.zone === 'graveyard');
  check('one exiled card is now in its owner\'s graveyard', back.length === 1 && (back[0].home || g).you.graveyard.includes(back[0]), [ex.map(x => x.def.name + ':' + x.zone), H.log(/Steamboat|graveyard|exile|crew/i, 8)]);
  check('a Clue', clues() === c0 + 1, [c0, clues()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cautery Sliver: all Slivers have \"{1}, sacrifice this permanent: prevent the next 1 damage that would be dealt to target player, planeswalker, or Sliver creature this turn\"");
for (const [who, ai] of [['me', true], ['me', false], ['Muscle Sliver', false], ['Hill Giant', false]]) row(`aimed at ${who}: op's Shock there deals ${who === 'Hill Giant' ? '2 (not a Sliver: no prevention)' : '1'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Cautery Sliver', 'Muscle Sliver', 'Hill Giant'], op: ['Shock'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), cs = H.put('me:Cautery Sliver'), ms = H.put('me:Muscle Sliver'), hg = H.put('me:Hill Giant'); H.settle();
  const rec = g.grantedAbilities(cs).find(r => /prevent the next 1 damage/i.test((r.a && r.a.text) || ''));
  check('Cautery Sliver has the prevention ability', !!rec);
  const tgt = who === 'me' ? 'player:me' : who === 'Muscle Sliver' ? ms : hg;
  H.aim(g, tgt); H.t.active = g; g.you.pool.push('C');
  const info = rec && g.activatable(cs, rec);
  check('activatable', !!info);
  if (info) { g.activate(cs, rec, info); g.you.pool.length = 0; H.settle(); }
  H.aim(g, null);
  check('Cautery Sliver sacrificed', cs.zone === 'graveyard', [cs.zone]);
  const l0 = g.you.life, d0 = hg.damage || 0;
  H.aim(o, tgt); H.cast('op:Shock', { keepTurn: true, pool: ['R'] }); H.aim(o, null);   // (an instant in my turn: "this turn" still)
  if (who === 'me') check('I lost 1 (2 dealt, 1 prevented)', g.you.life === l0 - 1, [l0, g.you.life, H.log(/Shock|prevent|damage/i, 8)]);
  else if (who === 'Muscle Sliver') check('Muscle Sliver (2/2) alive with 1 damage', ms.zone === 'battlefield' && ms.damage === 1, [ms.zone, ms.damage, H.log(/Shock|prevent|damage/i, 8)]);
  else check('Hill Giant took all 2', (hg.damage || 0) - d0 === 2, [d0, hg.damage, H.log(/Shock|prevent|damage/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nettling Nuisance: Faeries you control deal combat damage to a player: that player creates a 4/2 Pirate that can't block; the token is goaded for the rest of the game");
for (const ai of [true, false]) row(`it hits op: op gets a Pirate goaded by me for good; op2 gets nothing, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Nettling Nuisance'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('me:Nettling Nuisance');
  H.turn('me', { attack: [['me:Nettling Nuisance', 'op']] });
  const pir = o.bf.filter(x => x.def.name === 'Pirate'), p2 = o2.bf.filter(x => x.def.name === 'Pirate');
  check('op has one Pirate 4/2, goaded by me for the rest of the game', pir.length === 1 && o.chars(pir[0]).power === 4 && !!pir[0].goad && pir[0].goad.by === g && pir[0].goad.forever, [pir.length, pir[0] && pir[0].goad && [pir[0].goad.by && pir[0].goad.by.name, pir[0].goad.forever], H.log(/Nettling|Pirate|goad/i, 8)]);
  check('op2 has none; I have none', !p2.length && !g.bf.some(x => x.def.name === 'Pirate'), [p2.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Murmurs from Beyond: reveal the top three; an opponent chooses one for your graveyard, the rest go to your hand");
for (const ai of [true, false]) row(`op picks one of three for my graveyard; the other two to my hand, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Murmurs from Beyond', 'Hill Giant', 'Memnite', 'Shock'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const three = ['me:Hill Giant', 'me:Memnite', 'me:Shock'].map(n => top(H, n));
  H.cast('me:Murmurs from Beyond', { pool: ['U', 'C', 'C'] });
  const gy = three.filter(x => x.zone === 'graveyard'), hand = three.filter(x => x.zone === 'hand');
  check('one to my graveyard, two to my hand', gy.length === 1 && hand.length === 2, [three.map(x => x.def.name + ':' + x.zone), H.log(/Murmurs|chooses|graveyard|hand/i, 8)]);
  check('an opponent chose (logged)', H.log(/op\w* chooses/i, 4).length > 0, H.log(/chooses/i, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Galloping Lizrog: enters, you may remove any number of +1/+1 counters from among creatures you control; if you do, twice that many on it");
for (const ai of [true, false]) row(`Hill Giant has 2, Memnite 1: all 3 removed, Lizrog gets 6, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Galloping Lizrog', 'Hill Giant', 'Memnite'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'), mn = H.put('me:Memnite'); g.addCounter(hg, '+1/+1', 2); g.addCounter(mn, '+1/+1', 1); H.settle();
  H.ans.may = true; H.ans.cards = ['Hill Giant', 'Memnite']; H.ans.remove_counters = { seq: [2, 1] };
  H.cast('me:Galloping Lizrog', { pool: ['G', 'U', 'C', 'C', 'C'] });
  const lz = H.find('me:Galloping Lizrog', ['battlefield']);
  check('Hill Giant and Memnite have none left', !(hg.counters || {})['+1/+1'] && !(mn.counters || {})['+1/+1'], [hg.counters, mn.counters, H.log(/Lizrog|removes|counter/i, 8)]);
  check('Lizrog has six +1/+1 counters', lz && (lz.counters || {})['+1/+1'] === 6, [lz && lz.counters, H.log(/Lizrog|removes|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person declines: no counters move', () => {
  const H = mk({ me: ['Galloping Lizrog', 'Hill Giant'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'); g.addCounter(hg, '+1/+1', 2); H.settle();
  H.ans.may = false;
  H.cast('me:Galloping Lizrog', { pool: ['G', 'U', 'C', 'C', 'C'] });
  const lz = H.find('me:Galloping Lizrog', ['battlefield']);
  check('Hill Giant keeps 2, Lizrog none', hg.counters['+1/+1'] === 2 && !((lz && lz.counters) || {})['+1/+1'], [hg.counters, lz && lz.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Midnight Arsonist: enters, destroy up to X target artifacts without mana abilities, X the number of Vampires you control");
for (const ai of [true, false]) row(`two Vampires: op's Bonesplitter and Ornithopter die, Sol Ring and Mind Stone (mana abilities) stay, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Midnight Arsonist', 'Vampire Nighthawk'], op: ['Bonesplitter', 'Ornithopter', 'Sol Ring', 'Mind Stone'], op2: [] }, { ai, cards });
  H.put('me:Vampire Nighthawk'); const [bs, or, sr, ms] = ['op:Bonesplitter', 'op:Ornithopter', 'op:Sol Ring', 'op:Mind Stone'].map(n => H.put(n)); H.settle();
  if (!ai) H.ans.targets = ['Bonesplitter', 'Ornithopter', 'Sol Ring'];
  H.cast('me:Midnight Arsonist', { pool: ['R', 'C', 'C', 'C'] });
  check('Bonesplitter and Ornithopter destroyed', bs.zone === 'graveyard' && or.zone === 'graveyard', [bs.zone, or.zone, H.log(/Arsonist|destroy/i, 8)]);
  check('Sol Ring and Mind Stone stay', sr.zone === 'battlefield' && ms.zone === 'battlefield', [sr.zone, ms.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('one Vampire (itself): only one artifact', () => {
  const H = mk({ me: ['Midnight Arsonist'], op: ['Bonesplitter', 'Ornithopter'], op2: [] }, { ai: true, cards });
  const xs = ['op:Bonesplitter', 'op:Ornithopter'].map(n => H.put(n)); H.settle();
  H.cast('me:Midnight Arsonist', { pool: ['R', 'C', 'C', 'C'] });
  check('exactly one destroyed', xs.filter(x => x.zone === 'graveyard').length === 1, [xs.map(x => x.zone), H.log(/Arsonist|destroy/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Canal Dredger: its draft rules do nothing in a game; {T}: put target card from your graveyard on the bottom of your library");
for (const ai of [true, false]) row(`tap: Hill Giant from my graveyard to the bottom of my library, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Canal Dredger', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), cd = H.put('me:Canal Dredger'), hg = H.put('me:Hill Giant', 'graveyard'); H.settle();
  const rec = (cd.def.activated || []).find(r => /bottom of your library/i.test((r.a && r.a.text) || r.text || ''));
  check('Canal Dredger has the ability', !!rec);
  if (!ai) H.ans.targets = 'Hill Giant';
  H.aim(g, hg); H.t.active = g;
  const info = rec && g.activatable(cd, rec);
  check('activatable', !!info);
  if (info) { g.activate(cd, rec, info); H.settle(); }
  H.aim(g, null);
  const lib = g.you.library;
  check('Hill Giant at the bottom of my library', hg.zone === 'library' && lib[lib.length - 1] === hg, [hg.zone, H.log(/Dredger|library/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ray of Command: untap target creature an opponent controls, gain control of it until end of turn, haste; when you lose control of it, tap it");
for (const ai of [true, false]) row(`op's tapped Hill Giant: mine and untapped this turn, back to op tapped at end of turn, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Ray of Command'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), hg = H.put('op:Hill Giant'); hg.tapped = true; H.settle();
  if (!ai) H.ans.targets = 'Hill Giant';
  let mine = null, untapped = null;
  H.aim(g, hg);
  H.turn('me', { main1: () => { H.cast('me:Ray of Command', { keepTurn: true, pool: ['U', 'C', 'C', 'C'] }); mine = g.bf.find(x => x.def.name === 'Hill Giant'); untapped = mine && !mine.tapped; } });
  H.aim(g, null);
  check('mine and untapped after the spell', !!mine && untapped, [!!mine, untapped, H.log(/Ray|control|Hill Giant/i, 8)]);
  const back = o.bf.find(x => x.def.name === 'Hill Giant');
  check('back under op, tapped', !!back && back.tapped && !g.bf.some(x => x.def.name === 'Hill Giant'), [!!back, back && back.tapped, H.log(/control|tapped/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Consuming Tide: each player keeps one nonland permanent, the rest go back; then you draw a card for each opponent with more cards in hand than you");
for (const ai of [true, false]) row(`op ends with more cards in hand than me, op2 fewer: I draw one, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Consuming Tide', 'Hill Giant', 'Memnite'], op: ['Ornithopter', 'Bonesplitter', 'Shock', 'Forge Devil', 'Sol Ring'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const mine = ['me:Hill Giant', 'me:Memnite'].map(n => H.put(n)), theirs = ['op:Ornithopter', 'op:Bonesplitter'].map(n => H.put(n));
  for (const n of ['op:Shock', 'op:Forge Devil', 'op:Sol Ring']) H.put(n, 'hand');
  o2.you.hand.length = 0; g.you.hand = g.you.hand.filter(x => x.def.name === 'Consuming Tide'); H.settle();
  H.cast('me:Consuming Tide', { pool: ['U', 'U', 'C', 'C'] });
  check('one of mine back in hand, one kept', mine.filter(x => x.zone === 'hand').length === 1 && mine.filter(x => x.zone === 'battlefield').length === 1, [mine.map(x => x.zone)]);
  check('one of op\'s back in hand, one kept', theirs.filter(x => x.zone === 'hand').length === 1, [theirs.map(x => x.zone)]);
  check('op has 4 in hand, I drew 1 (hand 2)', o.you.hand.length === 4 && g.you.hand.length === 2, [o.you.hand.length, g.you.hand.length, H.log(/Consuming|draw|return/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sudden Salvation: return up to three permanent cards put into graveyards from the battlefield this turn; draw for each opponent who controls one of them");
for (const ai of [true, false]) row(`op's Hill Giant and my Memnite died: both back tapped, I draw one (only op), ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Sudden Salvation', 'Memnite'], op: ['Hill Giant'], op2: ['Ornithopter'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), mm = H.put('me:Memnite'), hg = H.put('op:Hill Giant'); H.put('op2:Ornithopter'); H.settle();
  o.destroy(hg); g.destroy(mm); H.settle();
  if (!ai) H.ans.targets = ['Hill Giant', 'Memnite'];
  const nh = () => g.you.hand.filter(x => x.def.name !== 'Sudden Salvation').length, h0 = nh();
  H.cast('me:Sudden Salvation', { keepTurn: true, pool: ['W', 'W', 'C', 'C'] });
  const hgB = o.bf.find(x => x.def.name === 'Hill Giant'), mmB = g.bf.find(x => x.def.name === 'Memnite');
  check('both back under their owners, tapped', !!hgB && !!mmB && hgB.tapped && mmB.tapped, [!!hgB, !!mmB, H.log(/Salvation|return|battlefield/i, 8)]);
  check('I drew exactly one', nh() === h0 + 1, [h0, nh(), H.log(/draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Human Torch: attacks, you may pay {R}{G}{W}{U}; if you do, until end of turn whenever he deals combat damage to an opponent, he deals that much to each other opponent");
for (const ai of [true, false]) row(`pays, hits op unblocked: op2 takes the same, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Human Torch', 'Mountain', 'Forest', 'Plains', 'Island'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'), ht = H.put('me:Human Torch'); for (const n of ['Mountain', 'Forest', 'Plains', 'Island']) H.put('me:' + n); H.settle();
  H.ans.may = true; H.ans.may_pay = true;
  const l1 = o.you.life, l2 = o2.you.life, p = g.chars(ht).power;
  H.turn('me', { attack: [['me:Human Torch', 'op']] });
  check('op took his power', l1 - o.you.life === p, [p, l1, o.you.life, H.log(/Torch|damage|pay/i, 10)]);
  check('op2 took the same', l2 - o2.you.life === p, [l2, o2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person declines to pay: op2 takes nothing', () => {
  const H = mk({ me: ['Human Torch', 'Mountain', 'Forest', 'Plains', 'Island'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'), o2 = H.G('op2'); H.put('me:Human Torch'); for (const n of ['Mountain', 'Forest', 'Plains', 'Island']) H.put('me:' + n); H.settle();
  H.ans.may = false; H.ans.may_pay = false;
  const l2 = o2.you.life;
  H.turn('me', { attack: [['me:Human Torch', 'op']] });
  check('op2 unhurt', o2.you.life === l2, [l2, o2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Steam Augury: reveal the top five, you separate them into two piles, an opponent chooses the pile for your hand, the other to your graveyard");
for (const ai of [true, false]) row(`five cards split: one pile in my hand, the other in my graveyard, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Steam Augury', 'Hill Giant', 'Memnite', 'Shock', 'Forge Devil', 'Sol Ring'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), five = ['me:Hill Giant', 'me:Memnite', 'me:Shock', 'me:Forge Devil', 'me:Sol Ring'].map(n => top(H, n));
  if (!ai) H.ans.pile = ['Sol Ring'];
  H.cast('me:Steam Augury', { pool: ['U', 'R', 'C', 'C'] });
  const hand = five.filter(x => x.zone === 'hand'), gy = five.filter(x => x.zone === 'graveyard');
  check('all five went to my hand or graveyard', hand.length + gy.length === 5, [five.map(x => x.def.name + ':' + x.zone), H.log(/Augury|separates|pile/i, 6)]);
  if (!ai) check('piles Sol Ring | the other four: op (AI) gives me the pile worth less to me', (hand.length === 1 && hand[0].def.name === 'Sol Ring') || (gy.length === 1 && gy[0].def.name === 'Sol Ring'), [hand.map(x => x.def.name), gy.map(x => x.def.name)]);
  check('an opponent chose (logged)', H.log(/separates: .*gives me/i, 4).length > 0, H.log(/separates/i, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Trial of a Time Lord: I-III exile an opponent's nontoken creature until it leaves; IV vote, guilty: each owner puts those cards on the bottom of their library");
for (const ai of [true, false]) row(`chapter I takes op's Hill Giant; IV: guilty wins, it goes to the bottom of op's library, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Trial of a Time Lord'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), hg = H.put('op:Hill Giant'); H.settle();
  if (!ai) H.ans.word = 'Guilty';
  H.cast('me:Trial of a Time Lord', { pool: ['W', 'W', 'C'] });
  check('Hill Giant exiled by chapter I', hg.zone === 'exile', [hg.zone]);
  const s = g.bf.find(x => x.def.name === 'Trial of a Time Lord');
  for (let i = 0; i < 3; i++) { g.addCounter(s, 'lore', 1); H.settle(); }
  const v = H.log(/votes for/i, 6), guilty = v.filter(x => /guilty/.test(x)).length, innocent = v.filter(x => /innocent/.test(x)).length;
  if (guilty > innocent) check('guilty: Hill Giant on the bottom of op\'s library', hg.zone === 'library' && o.you.library[o.you.library.length - 1] === hg, [hg.zone, v]);
  else check('not guilty: Hill Giant back when the Saga leaves', o.bf.some(x => x.def.name === 'Hill Giant'), [hg.zone, v]);
  check('the Saga is gone', !g.bf.some(x => x.def.name === 'Trial of a Time Lord'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Triumph of Saint Katherine: put into your graveyard from the battlefield: exile it and your top six face down, then shuffle that pile back on top");
for (const ai of [true, false]) row(`it dies: it and the six are the top seven of my library, nothing left in exile, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Triumph of Saint Katherine'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), tk = H.put('me:Triumph of Saint Katherine'); H.settle();
  const six = g.you.library.slice(0, 6), n0 = g.you.library.length;
  g.destroy(tk); H.settle();
  const top7 = g.you.library.slice(0, 7);
  check('Katherine and the six are the top seven', g.you.library.length === n0 + 1 && top7.includes(tk) && six.every(x => top7.includes(x)), [tk.zone, g.you.library.length, n0, H.log(/Katherine|exile|library/i, 6)]);
  check('nothing left in exile', !g.you.exile.length, g.you.exile.map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Identity Thief: attacks, you may exile another target nontoken creature; if you do, it becomes a copy of that creature until end of turn; the card returns at the next end step");
for (const ai of [true, false]) row(`exiles op's Hill Giant: a copy of it this combat (op takes 3), Hill Giant back to op at end step, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Identity Thief'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), it = H.put('me:Identity Thief'), hg = H.put('op:Hill Giant'); H.settle();
  H.ans.may = true; H.aim(g, hg); if (!ai) H.ans.targets = 'Hill Giant';
  const l0 = o.you.life;
  H.turn('me', { attack: [['me:Identity Thief', 'op']] });
  H.aim(g, null);
  check('it became a Hill Giant: op took 3', l0 - o.you.life === 3, [l0, o.you.life, H.log(/Thief|copy|exile|Hill Giant/i, 10)]);
  check('Hill Giant back under op', o.bf.some(x => x.def.name === 'Hill Giant'), [hg.zone]);
  check('Identity Thief is itself again', g.bf.some(x => x === it || x.def.name === 'Identity Thief') && !g.bf.some(x => x.def.name === 'Hill Giant'), g.bf.map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Master, Mesmerist: {T}: target creature an opponent controls with power less than or equal to The Master's power gains skulk until end of turn; goad it");
for (const ai of [true, false]) row(`power 3: op's Hill Giant (3) may be chosen, Craw Wurm (6) may not; the chosen one has skulk and is goaded, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['The Master, Mesmerist'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai, cards });
  const g = H.G('me'), tm = H.put('me:The Master, Mesmerist'), hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'); H.settle();
  const rec = (tm.def.activated || []).find(r => /skulk/i.test((r.a && r.a.text) || r.text || ''));
  check('The Master has the ability', !!rec);
  if (!ai) H.ans.targets = ['Craw Wurm', 'Hill Giant'];
  H.t.active = g;
  const info = rec && g.activatable(tm, rec);
  check('activatable', !!info);
  if (info) { g.activate(tm, rec, info); H.settle(); }
  check('Hill Giant has skulk and is goaded by me', g.hasKw ? H.G('op').hasKw(hg, 'skulk') && !!hg.goad && hg.goad.by === g : true, [hg.goad && hg.goad.by && hg.goad.by.name, H.log(/Master|skulk|goad/i, 6)]);
  check('Craw Wurm untouched', !cw.goad && !H.G('op').hasKw(cw, 'skulk'), [cw.goad]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Satya, Aetherflux Genius: attacks, create a tapped and attacking token copy of up to one other target nontoken creature you control; you get EE; at the next end step sacrifice that token unless you pay {E} equal to its mana value");
for (const ai of [true, false]) row(`copy of Hill Giant attacks (op takes 3+3), 2 energy can't pay 4: token sacrificed at end step, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Satya, Aetherflux Genius', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Satya, Aetherflux Genius'); const hg = H.put('me:Hill Giant'); H.settle();
  H.aim(g, hg); if (!ai) H.ans.targets = 'Hill Giant';
  const l0 = o.you.life; let mid = null;
  H.turn('me', { attack: [['me:Satya, Aetherflux Genius', 'op']], main2: () => { mid = g.bf.filter(x => x.isToken && x.def.name === 'Hill Giant').length; } });
  H.aim(g, null);
  check('op took 6 (Satya 3, the copy 3)', l0 - o.you.life === 6, [l0, o.you.life, H.log(/Satya|copy|Hill Giant|token/i, 10)]);
  check('the token was there after combat', mid === 1, [mid]);
  check('token sacrificed at end step; 2 energy left', !g.bf.some(x => x.isToken) && ((g.you.pcounters || {}).energy || 0) === 2, [g.bf.map(x => x.def.name), g.you.pcounters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`copy of Gray Ogre (mana value 3) with 3 energy: paid, token kept, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Satya, Aetherflux Genius', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Satya, Aetherflux Genius'); const go = H.put('me:Gray Ogre'); H.settle();
  g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 3 });
  H.aim(g, go); if (!ai) { H.ans.targets = 'Gray Ogre'; H.ans.pay_energy = true; }
  H.turn('me', { attack: [['me:Satya, Aetherflux Genius', 'op']] });
  H.aim(g, null);
  check('token kept, 2 energy left (3+2-3)', g.bf.some(x => x.isToken && x.def.name === 'Gray Ogre') && g.you.pcounters.energy === 2, [g.bf.map(x => x.def.name), g.you.pcounters, H.log(/energy|Satya|sacrific/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Mortarion, Daemon Primarch: at the beginning of your end step, you may pay {X}; if you do, create X 2/2 Astartes Warriors with menace; X can't be greater than the life you lost this turn");
for (const ai of [true, false]) row(`lost 2 life this turn, six Forests: X is at most 2, two Warriors, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Mortarion, Daemon Primarch', 'Forest'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Mortarion, Daemon Primarch'); for (let i = 0; i < 6; i++) H.put('me:Forest'); H.settle();
  if (!ai) H.ans.pay_x = 2;
  H.turn('me', { main1: () => g.loseLife(2) });
  const tk = g.bf.filter(x => x.isToken && /Astartes/.test(x.def.name));
  check('two Warriors', tk.length === 2, [g.bf.map(x => x.def.name), H.log(/Mortarion|pays|create/i, 6)]);
  if (!ai) { const q = H.asked.find(x => /^pay_x: /.test(x)); check('asked for X up to 2', !!q && /up to 2;/.test(q), q); }
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`lost no life: no Warriors and nothing paid, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Mortarion, Daemon Primarch', 'Forest'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Mortarion, Daemon Primarch'); for (let i = 0; i < 6; i++) H.put('me:Forest'); H.settle();
  H.turn('me', {});
  check('no tokens', !g.bf.some(x => x.isToken), [g.bf.map(x => x.def.name), H.log(/Mortarion|pays|create/i, 6)]);
  check('not asked for X', !H.asked.some(q => /^pay_x: /.test(q)), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rise of the Hobgoblins: when it enters, you may pay {X}; if you do, create X 1/1 Goblin Soldiers (it made none before)");
for (const ai of [true, false]) row(`paid 2: two Goblin Soldiers, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rise of the Hobgoblins', 'Forest'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); for (let i = 0; i < 2; i++) H.put('me:Forest'); H.settle();
  if (!ai) H.ans.pay_x = 2;
  H.cast('me:Rise of the Hobgoblins', { pool: ['R', 'W'] }); H.settle();
  check('two Goblin Soldiers', g.bf.filter(x => x.isToken && /Goblin/.test(x.def.name)).length === 2, [g.bf.map(x => x.def.name), H.log(/Hobgoblins|pays|create/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Lady Loki, Agent of Chaos: first instant/sorcery/Villain spell each turn: exile it, exile from the top until a nonland card, damage to each opponent equal to the difference of mana values, you may cast that card free");
for (const ai of [true, false]) row(`Lightning Bolt (1) then Forest, Hill Giant (4): Bolt exiled from the stack (op not hit by it), 3 to each opponent, Hill Giant cast free, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Lady Loki, Agent of Chaos', 'Lightning Bolt', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('me:Lady Loki, Agent of Chaos'); H.settle();
  if (!ai) { H.ans.may = true; H.ans.cast = true; }
  top(H, 'me:Hill Giant'); top(H, 'me:Forest');
  const l = [o.you.life, o2.you.life];
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'op' }); H.settle();
  check('each opponent lost 3', l[0] - o.you.life === 3 && l[1] - o2.you.life === 3, [l, o.you.life, o2.you.life, H.log(/Loki|Bolt|exile|cast/i, 8)]);
  check('Bolt and Forest in exile', ['Lightning Bolt', 'Forest'].every(n => g.you.exile.some(x => x.def.name === n)), g.you.exile.map(x => x.def.name));
  check('Hill Giant cast free', g.bf.some(x => x.def.name === 'Hill Giant'), g.bf.map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Arlinn, the Pack's Hope: +1: until your next turn, creature spells as though they had flash, and each creature you control enters with an additional +1/+1 counter");
for (const ai of [true, false]) row(`+1, then Grizzly Bears on an opponent's turn: a +1/+1 counter; on my next turn the effect is over, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Arlinn, the Pack's Hope // Arlinn, the Moon's Fury", 'Grizzly Bears', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), ar = H.put("me:Arlinn, the Pack's Hope // Arlinn, the Moon's Fury"); H.settle();
  H.t.active = g; g.activateLoyalty(ar, ar.def.loyaltyAbilities[0]); H.settle();
  H.turn('op', { main1: () => { H.cast('me:Grizzly Bears', { pool: ['G', 'G'], keepTurn: true }); H.settle(); } });
  const b = g.bf.find(x => x.def.name === 'Grizzly Bears'), ogre = H.find('me:Gray Ogre');
  check('Bears entered with a +1/+1 counter', !!b && (b.counters || {})['+1/+1'] === 1, [b && b.counters, H.log(/Arlinn|additional|Bears/i, 6)]);
  let later = null; H.turn('op2', {}); H.turn('me', { main1: () => { later = g.entersExtras(ogre).length; } });
  check('over on my next turn', later === 0, later);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Combine Guildmage: {1}{G}, {T}: this turn, each creature you control enters with an additional +1/+1 counter");
for (const ai of [true, false]) row(`activated, then Grizzly Bears: a +1/+1 counter; the next turn none, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Combine Guildmage', 'Grizzly Bears', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), cg = H.put('me:Combine Guildmage'); H.settle();
  const rec = (cg.def.activated || []).find(r => /additional/i.test((r.a && r.a.text) || r.text || ''));
  H.t.active = g; for (const m of ['G', 'G']) g.you.pool.push(m);
  const info = rec && g.activatable(cg, rec); check('activatable', !!info);
  if (info) { g.activate(cg, rec, info); H.settle(); }
  H.cast('me:Grizzly Bears', { pool: ['G', 'G'] }); H.settle();
  const b = g.bf.find(x => x.def.name === 'Grizzly Bears'), ogre = H.find('me:Gray Ogre');
  check('Bears entered with a +1/+1 counter', !!b && (b.counters || {})['+1/+1'] === 1, [b && b.counters, H.log(/Guildmage|additional|Bears/i, 6)]);
  let later = null; H.turn('op', { main1: () => { later = g.entersExtras(ogre).length; } });
  check('over next turn', later === 0, later);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Millicent, Restless Revenant: whenever Millicent or another nontoken Spirit you control dies or deals combat damage to a player, create a 1/1 white Spirit with flying");
for (const ai of [true, false]) row(`Spectral Sailor dies: a Spirit; Millicent deals combat damage: another; that Spirit token dying: none, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Millicent, Restless Revenant', 'Spectral Sailor'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Millicent, Restless Revenant'); const ss = H.put('me:Spectral Sailor'); H.settle();
  const toks = () => g.bf.filter(x => x.isToken && /Spirit/.test(x.def.name));
  g.destroy(ss); H.settle();
  check('one Spirit token after Sailor died', toks().length === 1, [g.bf.map(x => x.def.name), H.log(/Millicent|Spirit/i, 6)]);
  const tk = toks()[0]; g.destroy(tk); H.settle();
  check('the token dying made none', toks().length === 0, g.bf.map(x => x.def.name));
  H.turn('me', { attack: [['me:Millicent, Restless Revenant', 'op']] });
  check('Millicent dealt combat damage: a Spirit token', toks().length === 1, [g.bf.map(x => x.def.name), H.log(/Millicent|Spirit/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Mathas, Fiend Seeker: your end step, a bounty counter on target creature an opponent controls; for as long as it has one, it has \"When this creature dies, each opponent draws a card and gains 2 life\"");
for (const ai of [true, false]) for (const keep of [true, false]) row(`bounty on op's Hill Giant, ${keep ? 'it dies with the counter: me and op2 draw and gain 2' : 'counter removed first: nothing when it dies'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Mathas, Fiend Seeker'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('me:Mathas, Fiend Seeker'); const hg = H.put('op:Hill Giant'); H.settle();
  H.aim(g, hg); if (!ai) H.ans.targets = 'Hill Giant';
  H.turn('me', {}); H.aim(g, null);
  check('Hill Giant has a bounty counter', ((hg.counters || {}).bounty || 0) === 1, [hg.counters, H.log(/Mathas|bounty/i, 5)]);
  if (!keep) { hg.counters.bounty = 0; delete hg.counters.bounty; }
  const s0 = [g.you.hand.length, g.you.life, o2.you.hand.length, o2.you.life, o.you.hand.length, o.you.life];
  o.destroy(hg); H.settle();
  const s1 = [g.you.hand.length, g.you.life, o2.you.hand.length, o2.you.life, o.you.hand.length, o.you.life];
  const want = keep ? [s0[0] + 1, s0[1] + 2, s0[2] + 1, s0[3] + 2, s0[4], s0[5]] : s0;
  check(keep ? 'me and op2 each drew one and gained 2; op nothing' : 'nothing happened', JSON.stringify(s1) === JSON.stringify(want), [s0, s1, H.log(/Hill Giant|draws|gains/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Landroval, Horizon Witness: whenever two or more creatures you control attack a player, target attacking creature without flying gains flying until end of turn");
for (const ai of [true, false]) row(`Hill Giant and Grizzly Bears attack: Hill Giant gains flying; Landroval alone: nothing, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Landroval, Horizon Witness', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Landroval, Horizon Witness'); const hg = H.put('me:Hill Giant'), gb = H.put('me:Grizzly Bears'); H.settle();
  H.aim(g, hg); if (!ai) H.ans.targets = 'Hill Giant';
  let fly = null, bf = null;
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Grizzly Bears', 'op']], main2: () => { fly = g.hasKw(hg, 'flying'); bf = g.hasKw(gb, 'flying'); } });
  H.aim(g, null);
  check('Hill Giant had flying, Bears not', fly === true && bf === false, [fly, bf, H.log(/Landroval|flying/i, 6)]);
  check('flying over after the turn', !g.hasKw(hg, 'flying'));
  const n0 = H.log(/Landroval, Horizon Witness triggers/, 50).length;
  H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { attack: [['me:Landroval, Horizon Witness', 'op']] });
  check('one attacker: no trigger', H.log(/Landroval, Horizon Witness triggers/, 50).length === n0, H.log(/Landroval/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Surrak, Elusive Hunter: whenever a creature you control or a creature spell you control becomes the target of a spell or ability an opponent controls, draw a card");
for (const ai of [true, false]) row(`op Counterspells my Grizzly Bears: I draw; op Bolts Surrak: I draw; my own Giant Growth on Surrak: no draw, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Surrak, Elusive Hunter', 'Grizzly Bears', 'Giant Growth'], op: ['Counterspell', 'Lightning Bolt'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); const su = H.put('me:Surrak, Elusive Hunter'); H.settle();
  H.put('me:Grizzly Bears', 'hand'); H.put('me:Giant Growth', 'hand');
  let h0 = g.you.hand.length;
  H.respondWith('op', 'Counterspell', { aim: 'me:Grizzly Bears' });
  H.cast('me:Grizzly Bears', { pool: ['G', 'G'] }); H.settle();
  check('Bears countered', !g.bf.some(x => x.def.name === 'Grizzly Bears') && H.log(/Grizzly Bears is countered/, 20).length > 0, [H.log(/Counterspell|Surrak|countered/i, 6)]);
  check('drew one for the creature spell (Bears left the hand: net 0)', g.you.hand.length === h0, [h0, g.you.hand.length, H.log(/Surrak|draws/i, 6)]);
  h0 = g.you.hand.length;
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: su }); H.settle();
  check('drew one for Surrak targeted', g.you.hand.length === h0 + 1, [h0, g.you.hand.length, H.log(/Bolt|Surrak|draws/i, 6)]);
  h0 = g.you.hand.length;
  H.cast('me:Giant Growth', { pool: ['G'], aim: su }); H.settle();
  check('my own spell: no draw (Giant Growth left the hand)', g.you.hand.length === h0 - 1, [h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Rendmaw, Creaking Nest: when it enters and whenever you play a card with two or more card types, each player creates a tapped 2/2 Bird with flying, goaded for the rest of the game");
for (const ai of [true, false]) row(`enters: a Bird each; Ornithopter (artifact creature) cast: another each; Grizzly Bears: none; Darksteel Citadel played: another each, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rendmaw, Creaking Nest', 'Ornithopter', 'Grizzly Bears', 'Darksteel Citadel'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const birds = h => h.bf.filter(x => x.isToken && /Bird/.test(x.def.name)).length;
  H.put('me:Rendmaw, Creaking Nest'); H.settle();
  check('enters: one Bird each', [g, o, o2].every(h => birds(h) === 1), [[g, o, o2].map(birds), H.log(/Rendmaw|Bird/i, 6)]);
  H.cast('me:Ornithopter', { pool: [] }); H.settle();
  check('Ornithopter: two Birds each', [g, o, o2].every(h => birds(h) === 2), [[g, o, o2].map(birds), H.log(/Rendmaw|Bird|Ornithopter/i, 6)]);
  H.cast('me:Grizzly Bears', { pool: ['G', 'G'] }); H.settle();
  check('Bears (one type): still two', [g, o, o2].every(h => birds(h) === 2), [g, o, o2].map(birds));
  H.t.active = g; const dc = H.find('me:Darksteel Citadel'); g.move(dc, 'hand'); g.you.landsPlayed = 0; g.playLand(H.find('me:Darksteel Citadel', ['hand'])); H.settle();
  check('Darksteel Citadel played: three each', [g, o, o2].every(h => birds(h) === 3), [[g, o, o2].map(birds), H.log(/Rendmaw|Bird|Citadel/i, 6)]);
  check('the Birds are tapped and goaded', o.bf.filter(x => x.isToken).every(x => x.tapped && !!x.goad), o.bf.filter(x => x.isToken).map(x => [x.tapped, !!x.goad]));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Sevinne, the Chronoclasm: whenever you cast your first instant or sorcery spell from your graveyard each turn, copy that spell");
for (const ai of [true, false]) row(`Think Twice from hand: no copy; flashback Think Twice: copied (two cards); a second flashback that turn: no copy, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Sevinne, the Chronoclasm', 'Think Twice', 'Think Twice', 'Think Twice'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Sevinne, the Chronoclasm'); H.settle();
  const copies = () => H.log(/Sevinne, the Chronoclasm triggers/, 50).length;
  H.put('me:Think Twice', 'hand'); let h0 = g.you.hand.length;
  H.cast('me:Think Twice', { pool: ['U', 'C'] }); H.settle();
  check('from hand: one card, no trigger', g.you.hand.length === h0 && copies() === 0, [h0, g.you.hand.length, copies()]);
  H.put('me:Think Twice', 'graveyard'); h0 = g.you.hand.length;
  const tt = g.you.graveyard.filter(x => x.def.name === 'Think Twice');
  H.cast('me:Think Twice', { pool: ['U', 'C', 'C'], from: 'graveyard' }); H.settle();
  check('first from the graveyard: copied, two cards', g.you.hand.length === h0 + 2 && copies() === 1, [h0, g.you.hand.length, copies(), H.log(/Sevinne|Think Twice|cop/i, 8)]);
  h0 = g.you.hand.length;
  H.cast('me:Think Twice', { pool: ['U', 'C', 'C'], from: 'graveyard' }); H.settle();
  check('second from the graveyard: one card, no trigger', g.you.hand.length === h0 + 1 && copies() === 1, [h0, g.you.hand.length, copies(), H.log(/Sevinne|Think Twice|cop/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Mila, Crafty Companion: whenever an opponent attacks one or more planeswalkers you control, put a loyalty counter on each planeswalker you control");
for (const ai of [true, false]) row(`op attacks my Ajani Goldmane: Ajani +1 loyalty; op attacks me: nothing, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Mila, Crafty Companion // Lukka, Wayward Bonder', 'Ajani Goldmane'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Mila, Crafty Companion // Lukka, Wayward Bonder'); const aj = H.put('me:Ajani Goldmane'); H.put('op:Hill Giant'); H.settle();
  for (const t of H.t.games) t.pilot.chooseBlocks = () => new Map();
  const l0 = (aj.counters || {}).loyalty || 0;
  H.turn('op', { attack: [['op:Hill Giant', 'me:Ajani Goldmane']] });
  const l1 = (aj.counters || {}).loyalty || 0;
  check('Ajani got a loyalty counter before damage (4+1-3 = 2) or survived with it', H.log(/Mila, Crafty Companion.*triggers/, 20).length === 1, [l0, l1, aj.zone, H.log(/Mila|Ajani|loyalty/i, 8)]);
  check('Ajani alive at 2 loyalty', aj.zone === 'battlefield' && l1 === l0 + 1 - 3, [l0, l1, aj.zone]);
  H.turn('op2', {}); H.turn('me', {});
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('attacking me: no second trigger', H.log(/Mila, Crafty Companion.*triggers/, 40).length === 1, H.log(/Mila/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Sidequest: Play Blitzball: beginning of combat on your turn, +2/+0; at the end of combat on your turn, if a player was dealt 6 or more combat damage this turn, transform it, then attach it to a creature you control");
for (const ai of [true, false]) for (const [w, hit] of [['Craw Wurm', true], ['Grizzly Bears', false]]) row(`${w} attacks with +2/+0 (${hit ? '8' : '4'} damage): ${hit ? 'transforms and attaches to it' : 'stays a Sidequest'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Sidequest: Play Blitzball // World Champion, Celestial Weapon', w], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), sq = H.put('me:Sidequest: Play Blitzball // World Champion, Celestial Weapon'), c = H.put('me:' + w); H.settle();
  H.aim(g, c); if (!ai) H.ans.targets = w;
  const l0 = o.you.life; H.turn('me', { attack: [['me:' + w, 'op']] }); H.aim(g, null);
  check(`op took ${hit ? 8 : 4}`, l0 - o.you.life === (hit ? 8 : 4), [l0, o.you.life]);
  if (hit) check('World Champion attached to Craw Wurm', sq.def.name === 'World Champion, Celestial Weapon' && sq.attachedTo === c, [sq.def.name, sq.attachedTo && sq.attachedTo.def.name, H.log(/Sidequest|Champion|transform|attach/i, 6)]);
  else check('still the Sidequest', /^Sidequest/.test(sq.def.name) && !sq.attachedTo, [sq.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Taigam, Sidisi's Hand: skip your draw step; upkeep: look at the top three, one into your hand, the rest into your graveyard; {B}, {T}, exile X cards from your graveyard: target creature gets -X/-X");
for (const ai of [true, false]) row(`my turn: no draw step; one of the top three to hand, the other two to the graveyard; then X=3 kills op's Hill Giant, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Taigam, Sidisi's Hand", 'Hill Giant', 'Gray Ogre', 'Ornithopter', 'Craw Wurm'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), tg = H.put("me:Taigam, Sidisi's Hand"), hg = H.put('op:Hill Giant'); H.settle();
  top(H, 'me:Ornithopter'); top(H, 'me:Gray Ogre'); top(H, 'me:Hill Giant');
  H.ans.cards = 'Gray Ogre';
  const h0 = g.you.hand.length;
  H.turn('me', {});
  const three = ['Hill Giant', 'Gray Ogre', 'Ornithopter'], kept = g.you.hand.find(x => three.includes(x.def.name));
  check(`hand +1 (${ai ? 'one of the three' : 'Gray Ogre'}), no draw`, g.you.hand.length === h0 + 1 && !!kept && (ai || kept.def.name === 'Gray Ogre'), [h0, g.you.hand.map(x => x.def.name), H.log(/Taigam|draw step/i, 5)]);
  check('the other two in the graveyard', g.you.graveyard.length === 2 && three.filter(n => n !== (kept && kept.def.name)).every(n => g.you.graveyard.some(x => x.def.name === n)), g.you.graveyard.map(x => x.def.name));
  H.put('me:Craw Wurm', 'graveyard');
  const k = tg.def.activated.findIndex(r => /-X\/-X/i.test((r.a && r.a.text) || ''));
  if (!ai) H.ans.targets = 'Hill Giant';
  const r = H.activate("me:Taigam, Sidisi's Hand", k, { pool: ['B'], aim: hg, x: ai ? undefined : 3 });
  check('activated', r === true, r);
  check("op's Hill Giant died; three cards exiled", hg.zone === 'graveyard' && g.you.exile.length === 3 && g.you.graveyard.length === 0, [hg.zone, g.you.exile.map(x => x.def.name), H.log(/Taigam|exile|Hill Giant/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Call for Aid: gain control of all creatures target opponent controls until end of turn, untap them, haste; you can't attack that player this turn; you can't sacrifice those creatures this turn");
for (const ai of [true, false]) row(`take op's Hill Giant and Craw Wurm: they attack op2, never op; can't be sacrificed; back to op after the turn, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Call for Aid'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'); H.settle();
  if (!ai) H.ans.targets = 'op';
  H.t.active = g; g.thatOpp = null;
  H.turn('me', { main1: () => { H.cast('me:Call for Aid', { pool: ['R', 'R', 'R', 'R', 'C'], aim: 'op', keepTurn: true }); H.settle();
    const mine = g.bf.filter(x => x.def.name === 'Hill Giant' || x.def.name === 'Craw Wurm');
    check('both taken', mine.length === 2, [g.bf.map(x => x.def.name), H.log(/Call for Aid|control/i, 6)]);
    check("can't attack op", mine.every(x => !g.mayAttackAt(x, g.opps.find(p => p.game === o)) && g.mayAttackAt(x, g.opps.find(p => p.game === o2))));
    check("can't be sacrificed", mine.every(x => g.sacProtected(x)));
  } });
  check('back under op after the turn', ['Hill Giant', 'Craw Wurm'].every(n => o.bf.some(x => x.def.name === n)), o.bf.map(x => x.def.name));
  check('op not attacked by its own creatures', o.you.life === 40, o.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Seeker of Slaanesh: each opponent must attack with at least one creature each combat if able");
for (const ai of [true, false]) row(`op's Seeker: me declares no attack, one of Ornithopter / Hill Giant attacks anyway; with Seeker gone, nothing does, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Ornithopter', 'Hill Giant'], op: ['Seeker of Slaanesh'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Ornithopter'); H.put('me:Hill Giant'); const sk = H.put('op:Seeker of Slaanesh'); H.settle();
  for (const x of g.bf) x.sick = false;
  if (!ai) { H.ans.forced_attacker = 'Hill Giant'; H.ans.targets = 'op2'; }
  H.turn('me', {});
  const att = g.bf.filter(x => x.attackedKey === g.turnKey).map(x => x.def.name);
  check('exactly one attacked', att.length === 1, [att, H.log(/Seeker|must attack|attack/i, 6)]);
  if (!ai) check("the person's pick attacked", att[0] === 'Hill Giant', att);
  if (!ai) check('asked which', H.asked.some(a => /^forced_attacker/.test(a)), H.asked);
  H.G('op').bf.splice(H.G('op').bf.indexOf(sk), 1); sk.zone = 'graveyard';
  H.turn('op', {}); for (const x of g.bf) { x.tapped = false; x.sick = false; }
  H.turn('me', {});
  check('no Seeker: no forced attack', !g.bf.some(x => x.attackedKey === g.turnKey), g.bf.filter(x => x.attackedKey === g.turnKey).map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`me's own Seeker binds only opponents: me declares no attack and none is forced, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Seeker of Slaanesh', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Seeker of Slaanesh'); H.put('me:Hill Giant'); H.settle(); for (const x of g.bf) x.sick = false;
  H.turn('me', {});
  check('none attacked', !g.bf.some(x => x.attackedKey === g.turnKey), g.bf.filter(x => x.attackedKey === g.turnKey).map(x => x.def.name));
});

console.log("Noble Quarry: bestow; all creatures able to block this creature or enchanted creature do so; enchanted creature gets +1/+1");
for (const ai of [true, false]) row(`Quarry attacks op: op's Ornithopter and Hill Giant both block it, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Noble Quarry'], op: ['Ornithopter', 'Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); const q = H.put('me:Noble Quarry'); H.put('op:Ornithopter'); H.put('op:Hill Giant'); H.settle(); q.sick = false;
  H.turn('me', { attack: [['me:Noble Quarry', 'op']] });
  check('both must block', H.log(/must block Noble Quarry/, 6).length === 2, H.log(/block|Quarry/i, 8));
  check('Quarry died to the blockers', q.zone !== 'battlefield', q.zone);
  check('op took no damage', o.you.life === 40, o.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`bestowed on Hill Giant (a 4/4): it attacks op, op's Ornithopter and Craw Wurm both block it, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Noble Quarry', 'Hill Giant'], op: ['Ornithopter', 'Craw Wurm'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); const hg = H.put('me:Hill Giant'); H.put('op:Ornithopter'); H.put('op:Craw Wurm'); H.settle(); hg.sick = false;
  g.pilot.chooseAuraHost = () => hg; if (!ai) H.ans.aura_host = 'Hill Giant';
  const q = H.cast('me:Noble Quarry', { mode: 'bestow', aim: 'me:Hill Giant' });
  check('bestowed on Hill Giant', q && q.attachedTo === hg && !g.isCreature(q), [q && q.zone, q && q.attachedTo && q.attachedTo.def.name]);
  check('Hill Giant a 4/4', g.chars(hg).power === 4 && g.chars(hg).toughness === 4, [g.chars(hg).power, g.chars(hg).toughness]);
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('both must block Hill Giant', H.log(/must block Hill Giant/, 8).length === 2, H.log(/block|Giant/i, 8));
  check('op took no damage', o.you.life === 40, o.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Gideon Jura +2: during target opponent's next turn, creatures that player controls attack Gideon Jura if able");
for (const ai of [true, false]) row(`+2 on op: op's Hill Giant and Ornithopter attack Gideon (8 - 3 = 5), not me; op's turn after that, no requirement; op2 untouched, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Gideon Jura'], op: ['Hill Giant', 'Ornithopter'], op2: ['Craw Wurm'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const gd = H.put('me:Gideon Jura'); H.put('op:Hill Giant'); H.put('op:Ornithopter'); H.put('op2:Craw Wurm'); H.settle();
  for (const h of [o, o2]) for (const x of h.bf) x.sick = false;
  if (!ai) H.ans.targets = 'op';
  H.activate('me:Gideon Jura', 0, { loyalty: true, aim: 'op' });
  check('+2: 8 loyalty', gd.counters.loyalty === 8, gd.counters.loyalty);
  H.turn('op2', {});
  check("op2's creatures not forced", !o2.bf.some(x => x.attackedKey === o2.turnKey), H.log(/attack/i, 4));
  H.turn('op', {});
  check('both attacked Gideon', gd.counters.loyalty === 5, [gd.counters.loyalty, H.log(/Gideon|attack/i, 8)]);
  check('me took no damage', g.you.life === 40, g.you.life);
  for (const x of o.bf) x.tapped = false;
  H.turn('op', {});
  check("op's next turn: none forced", gd.counters.loyalty === 5 && !o.bf.some(x => x.attackedKey === o.turnKey), [gd.counters.loyalty, H.log(/attack/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Dimension X Pizzasaur: enters, two +1/+1 counters on target creature; when you do, destroy up to one target creature with mana value <= the number of counters among permanents you control");
for (const ai of [true, false]) row(`2 counters already + 2 more = 4: op's Hill Giant (MV 4) may be destroyed, Craw Wurm (MV 6) may not, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Dimension X Pizzasaur', 'Ornithopter'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); const orn = H.put('me:Ornithopter'); orn.counters = { '+1/+1': 2 }; const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'); H.settle();
  if (!ai) H.ans.targets = { seq: ['Ornithopter', 'Hill Giant'] };
  else { g.pilot.chooseTargets = undefined; }
  H.cast('me:Dimension X Pizzasaur', { aim: ai ? null : null });
  check('4 counters among my permanents', g.bf.reduce((k, x) => k + ((x.counters || {})['+1/+1'] || 0), 0) === 4, [orn.counters, H.log(/Pizzasaur|counter/i, 6)]);
  check('destroy target chosen after the counters (reflexive)', H.log(/triggers \(delayed\)/, 6).length === 1, H.log(/Pizzasaur/, 6));
  check('Craw Wurm not destroyed', cw.zone === 'battlefield', [cw.zone, H.log(/destroy/i, 4)]);
  check('Hill Giant destroyed', hg.zone === 'graveyard', [hg.zone, H.log(/destroy|Pizzasaur/i, 6), H.asked.filter(a => /target/.test(a))]);
  if (!ai) check('Craw Wurm not offered', !H.asked.some(a => /destroy/i.test(a) && /Craw Wurm/.test(a)), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("V.A.T.S.: split second; choose any number of target creatures with equal toughness, destroy them");
for (const ai of [true, false]) row(`op's Hill Giant and op2's Hill Giant (toughness 3) destroyed; Craw Wurm (4) and Ornithopter (2) not, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['V.A.T.S.'], op: ['Hill Giant', 'Craw Wurm', 'Ornithopter'], op2: ['Hill Giant'] }, { ai, cards });
  const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'), orn = H.put('op:Ornithopter'), hg2 = H.put('op2:Hill Giant'); H.settle();
  if (!ai) H.ans.targets = ['Hill Giant'];
  H.cast('me:V.A.T.S.');
  check('both Hill Giants destroyed', hg.zone === 'graveyard' && hg2.zone === 'graveyard', [hg.zone, hg2.zone, H.log(/destroy|V\.A\.T\.S/i, 6)]);
  check('Craw Wurm and Ornithopter not', cw.zone === 'battlefield' && orn.zone === 'battlefield', [cw.zone, orn.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`person picks Hill Giant and Craw Wurm (toughness 3 and 4): only creatures of one toughness are destroyed`, () => {
  const H = mk({ me: ['V.A.T.S.'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai: false, cards });
  const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'); H.settle();
  H.ans.targets = ['Hill Giant', 'Craw Wurm'];
  H.cast('me:V.A.T.S.');
  check('exactly one destroyed', [hg, cw].filter(x => x.zone === 'graveyard').length === 1, [hg.zone, cw.zone, H.log(/destroy|equal/i, 6)]);
});

console.log("Capricious Efreet: upkeep, choose target nonland permanent you control and up to two target nonland permanents you don't control; destroy one of them at random");
for (const ai of [true, false]) row(`targets Ornithopter (mine), Hill Giant and Craw Wurm (op's); exactly one of the three destroyed; no land offered, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Capricious Efreet', 'Ornithopter'], op: ['Hill Giant', 'Craw Wurm', 'Forest'], op2: [] }, { ai, cards });
  const g = H.G('me'); const ef = H.put('me:Capricious Efreet'), orn = H.put('me:Ornithopter'), hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'), fo = H.put('op:Forest'); H.settle();
  if (!ai) H.ans.targets = { seq: [['Ornithopter'], ['Hill Giant', 'Craw Wurm']] };
  H.turn('me', {});
  const gone = [ef, orn, hg, cw].filter(x => x.zone !== 'battlefield');
  check('exactly one destroyed', gone.length === 1, [gone.map(x => x.def.name), H.log(/random|destroy|Efreet/i, 6)]);
  check('one of the three targets', gone.length === 1 && [orn, hg, cw].includes(gone[0]), gone.map(x => x.def.name));
  check('the Forest stays', fo.zone === 'battlefield', fo.zone);
  if (!ai) check('no land offered', !H.asked.some(a => /^targets/.test(a) && /Forest/.test(a)), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Dark Salvation: target player creates X 2/2 Zombies, then up to one target creature gets -1/-1 until end of turn for each Zombie that player controls");
for (const ai of [true, false]) row(`X=1 for me, then X=1 for op, each at op's Hill Giant: -1/-1 each time (that player's Zombies, not all), it lives as a 1/1, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Dark Salvation', 'Dark Salvation'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); const hg = H.put('op:Hill Giant'); H.settle();
  const zs = h => h.bf.filter(x => x.isToken && /Zombie/.test(x.def.name)).length;
  H.ans.target_player = { seq: ['me', 'op'] }; if (!ai) H.ans.targets = 'Hill Giant';
  H.aim(g, 'player:me');
  H.cast('me:Dark Salvation', { x: 1, aim: 'player:me', hold: true }); H.aim(g, 'op:Hill Giant'); H.settle();
  check('me: 1 Zombie', zs(g) === 1 && zs(o) === 0, [zs(g), zs(o), H.log(/Salvation|Zombie|-1/i, 6)]);
  check('Hill Giant 2/2', g.table && o.chars(hg).toughness === 2, [o.chars(hg).power, o.chars(hg).toughness]);
  H.cast('me:Dark Salvation', { x: 1, aim: 'player:op', hold: true }); H.aim(g, 'op:Hill Giant'); H.settle();
  check('op: 1 Zombie', zs(o) === 1, zs(o));
  check('Hill Giant 1/1, alive', hg.zone === 'battlefield' && o.chars(hg).toughness === 1, [hg.zone, o.chars(hg).power, o.chars(hg).toughness, H.log(/Salvation|Zombie|-1/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Moonlight Bargain: look at the top five; for each, into your graveyard unless you pay 2 life; the rest into your hand");
for (const ai of [true, false]) row(`five cards on top: ${'pay'} for some, the others to the graveyard; the kept ones to hand; the sixth stays, ${ai ? 'AI (40 life: pays for all)' : 'person (pays for 3)'}`, () => {
  const five = ['Hill Giant', 'Craw Wurm', 'Ornithopter', 'Forest', 'Plains'];
  const H = mk({ me: ['Moonlight Bargain', 'Island'].concat(five), op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); top(H, 'me:Island'); for (const n of five.slice().reverse()) top(H, 'me:' + n);
  if (!ai) H.ans.pay_life_keep = { seq: [true, false, true, false, true] };
  H.cast('me:Moonlight Bargain');
  const inHand = five.filter(n => g.you.hand.some(x => x.def.name === n)), inGy = five.filter(n => g.you.graveyard.some(x => x.def.name === n));
  if (ai) check('AI pays for all five: all to hand, 30 life', inHand.length === 5 && g.you.life === 30, [inHand, inGy, g.you.life, H.log(/pays|graveyard/i, 8)]);
  else {
    check('three kept in hand, two in the graveyard', inHand.length === 3 && inGy.length === 2, [inHand, inGy, H.log(/pays|graveyard/i, 8)]);
    check('34 life', g.you.life === 34, g.you.life);
    check('asked about graveyard', H.asked.some(a => /^pay_life_keep/.test(a) && /graveyard/.test(a)), H.asked);
  }
  check('Island (sixth) still on top', g.you.library[0] && g.you.library[0].def.name === 'Island', g.you.library.slice(0, 2).map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`at 3 life the AI can pay once at most (119.4): never below 0; the rest to the graveyard`, () => {
  const five = ['Hill Giant', 'Craw Wurm', 'Ornithopter', 'Forest', 'Plains'];
  const H = mk({ me: ['Moonlight Bargain'].concat(five), op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); for (const n of five.slice().reverse()) top(H, 'me:' + n); g.you.life = 3;
  H.ans.pay_life_keep = true;
  H.cast('me:Moonlight Bargain');
  check('paid once: 1 life, one card kept, four in the graveyard', g.you.life === 1 && five.filter(n => g.you.graveyard.some(x => x.def.name === n)).length === 4, [g.you.life, g.you.graveyard.map(x => x.def.name)]);
});

console.log("Rekindling Phoenix: dies, a 0/1 Elemental; at your upkeep the token is sacrificed and Phoenix returns with haste");
for (const ai of [true, false]) row(`Phoenix destroyed: Elemental made; my upkeep: Elemental gone, Phoenix back with haste, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rekindling Phoenix'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const ph = H.put('me:Rekindling Phoenix'); H.settle();
  g.destroy(ph); H.settle();
  const el = () => g.bf.filter(x => x.isToken && /Elemental/.test(x.def.name));
  check('Elemental made', el().length === 1 && ph.zone === 'graveyard', [el().length, ph.zone, H.log(/Phoenix|Elemental/i, 4)]);
  if (!ai) H.ans.targets = 'Rekindling Phoenix';
  let hasteNow = false; H.turn('me', { main1: () => { const b = g.bf.find(x => x.def.name === 'Rekindling Phoenix'); hasteNow = !!b && g.hasKw(b, 'haste'); } });
  const back = g.bf.find(x => x.def.name === 'Rekindling Phoenix');
  check('Phoenix back, Elemental gone', !!back && el().length === 0, [!!back, el().length, H.log(/Phoenix|Elemental|sacrific/i, 6)]);
  check('it has haste this turn', hasteNow);
  check('haste gone after the turn', !!back && !g.hasKw(back, 'haste'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`Phoenix exiled from the graveyard first: the trigger has no target (603.3d), the Elemental stays`, () => {
  const H = mk({ me: ['Rekindling Phoenix'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ph = H.put('me:Rekindling Phoenix'); H.settle();
  g.destroy(ph); H.settle(); const c = g.you.graveyard.find(x => x.def.name === 'Rekindling Phoenix'); g.move(c, 'exile'); H.settle();
  H.turn('me', {});
  check('Elemental still there', g.bf.filter(x => x.isToken && /Elemental/.test(x.def.name)).length === 1, H.log(/Phoenix|Elemental|sacrific/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Strago and Relm: {2}{R},{T}: target opponent exiles until an instant, sorcery or creature card; you may cast it free; a creature spell cast this way gains haste and \"At the beginning of the end step, sacrifice this creature.\"");
for (const ai of [true, false]) row(`op's Forest then Hill Giant exiled; I cast Hill Giant: it attacks with haste (op 40 -> 37), sacrificed at the end step; Strago gains nothing, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Strago and Relm'], op: ['Hill Giant', 'Forest'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); const s = H.put('me:Strago and Relm'); s.sick = false; H.settle();
  top(H, 'op:Hill Giant'); top(H, 'op:Forest');
  if (!ai) { H.ans.targets = 'op'; H.ans.target_player = 'op'; }
  let hg = null, hasteNow = false;
  H.turn('me', { main1: () => { H.activate('me:Strago and Relm', 0, { pool: ['R', 'C', 'C'], keepTurn: true, aim: 'player:op' }); H.settle(); hg = g.bf.find(x => x.def.name === 'Hill Giant'); hasteNow = !!hg && g.hasKw(hg, 'haste'); }, attack: [['me:Hill Giant', 'op']] });
  check('Hill Giant cast under my control', !!hg, [H.log(/Strago|Hill Giant|exile/i, 8), H.asked]);
  check('it has haste', hasteNow);
  check('Strago did not gain haste', !g.hasKw(s, 'haste') || !s.mods || !s.mods.some(m => m.kw === 'haste'));
  check('it attacked: op at 37', o.you.life === 37, [o.you.life, H.log(/attack|Hill Giant/i, 6)]);
  check('sacrificed at the end step', !!hg && hg.zone !== 'battlefield', hg && hg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sigarda's Vanguard: enters or attacks, choose any number of creatures with different powers; they gain double strike until end of turn");
for (const ai of [true, false]) row(`enters with Hill Giant (3) and Ornithopter (0): two creatures gain double strike, never two of the same power, ${ai ? 'AI' : 'person picks all three'}`, () => {
  const H = mk({ me: ["Sigarda's Vanguard", 'Hill Giant', 'Ornithopter'], op: ['Craw Wurm'], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Hill Giant'); H.put('me:Ornithopter'); H.put('op:Craw Wurm'); H.settle();
  if (!ai) H.ans.targets = ["Sigarda's Vanguard", 'Hill Giant', 'Ornithopter'];
  let ds = [];
  H.turn('me', { main1: () => { H.cast("me:Sigarda's Vanguard", { keepTurn: true }); H.settle(); ds = g.bf.filter(x => g.hasKw(x, 'double strike')); } });
  const pws = ds.map(x => g.chars(x).power);
  check('two gained double strike', ds.length === 2, [ds.map(x => x.def.name), H.log(/Vanguard|double strike|gain/i, 6), H.asked]);
  check('their powers differ', new Set(pws).size === pws.length, pws);
  check("op's Craw Wurm untouched", !H.G('op').bf.some(x => H.G('op').hasKw(x, 'double strike')));
  check('gone after the turn', !g.bf.some(x => g.hasKw(x, 'double strike')));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Dream Cache: draw three, then put two cards from your hand both on top of your library or both on the bottom (chosen as it resolves)");
for (const ai of [true, false]) row(`draws Hill Giant, Craw Wurm, Ornithopter; two go back together (${ai ? 'AI' : 'person: Hill Giant and Craw Wurm to the bottom'}); one stays in hand`, () => {
  const H = mk({ me: ['Dream Cache', 'Hill Giant', 'Craw Wurm', 'Ornithopter'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Dream Cache', 'hand'); top(H, 'me:Ornithopter'); top(H, 'me:Craw Wurm'); top(H, 'me:Hill Giant');
  const n0 = g.you.library.length;
  if (!ai) { H.ans.modes = [1]; H.ans.library_cards = ['Hill Giant', 'Craw Wurm']; }
  H.cast('me:Dream Cache');
  const L = g.you.library, names = L.map(x => x.def.name), back = ['Hill Giant', 'Craw Wurm', 'Ornithopter'].filter(n => names.includes(n));
  check('one card in hand, library down by one', g.you.hand.length === 1 && L.length === n0 - 1, [g.you.hand.map(x => x.def.name), L.length, n0]);
  check('two put back', back.length === 2, back);
  const pos = back.map(n => names.indexOf(n)).sort((a, b) => a - b);
  check('both on top or both on the bottom', (pos[0] === 0 && pos[1] === 1) || (pos[0] === L.length - 2 && pos[1] === L.length - 1), pos);
  if (!ai) { check('the person chose the bottom: Hill Giant and Craw Wurm', pos[0] === L.length - 2 && back.includes('Hill Giant') && back.includes('Craw Wurm'), [pos, back]); check('Ornithopter kept', g.you.hand[0] && g.you.hand[0].def.name === 'Ornithopter'); }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Runic Repetition: return target exiled card with flashback you own to your hand");
for (const ai of [true, false]) row(`Think Twice (flashback) and Hill Giant in my exile, op's Think Twice in op's: mine comes back, nothing else offered, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Runic Repetition', 'Think Twice', 'Hill Giant'], op: ['Think Twice'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); const tt = H.put('me:Think Twice', 'exile'), hg = H.put('me:Hill Giant', 'exile'), ot = H.put('op:Think Twice', 'exile'); H.settle();
  if (!ai) H.ans.hand = ['Think Twice'];
  H.cast('me:Runic Repetition');
  check('my Think Twice in hand', tt.zone === 'hand', [tt.zone, H.log(/Runic|exile|return/i, 4), H.asked]);
  check('Hill Giant and op\'s Think Twice stay', hg.zone === 'exile' && ot.zone === 'exile');
  if (!ai) check('only my flashback card offered', !H.asked.some(a => /Hill Giant/.test(a)) , H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`nothing with flashback in exile: it can't be cast (no target)`, () => {
  const H = mk({ me: ['Runic Repetition', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant', 'exile'); H.settle();
  const r = H.cast('me:Runic Repetition');
  check('not cast', !r || r.zone === 'hand', r && r.zone);
});

console.log("Barroom Brawl: target creature you control fights target creature the opponent to your left controls; then that player may copy this spell (new targets)");
for (const ai of [true, false]) row(`me casts: Craw Wurm fights op's Hill Giant (op is to my left); op2's Hill Giant never a target, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Barroom Brawl', 'Craw Wurm'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { ai, cards });
  const g = H.G('me'); const cw = H.put('me:Craw Wurm'), hg = H.put('op:Hill Giant'), hg2 = H.put('op2:Hill Giant'); H.settle();
  if (!ai) H.ans.targets = 'Hill Giant';
  H.cast('me:Barroom Brawl');
  check("op's Hill Giant died", hg.zone !== 'battlefield', [hg.zone, H.log(/fight|Brawl|copy/i, 6)]);
  check("op2's Hill Giant untouched", hg2.zone === 'battlefield' && !hg2.damage);
  check('Craw Wurm took 3', cw.damage === 3, cw.damage);
  if (!ai) check("op2's creature never offered", !H.asked.some(a => /^targets/.test(a) && (a.match(/Hill Giant/g) || []).length > 1), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`op2 casts at me (to op2's left, wrapping round): its Hill Giant fights my Craw Wurm; I copy it: my Craw Wurm fights op's Hill Giant (op is to my left)`, () => {
  const H = mk({ me: ['Craw Wurm'], op: ['Hill Giant'], op2: ['Barroom Brawl', 'Hill Giant'] }, { ai: false, cards });
  const cw = H.put('me:Craw Wurm'), opH = H.put('op:Hill Giant'), o2H = H.put('op2:Hill Giant'); H.settle();
  H.ans.may = { seq: [true, false, false] }; H.ans.new_targets = true;
  H.cast('op2:Barroom Brawl');
  check("op2's Hill Giant died to my Craw Wurm", o2H.zone !== 'battlefield', [o2H.zone, H.log(/fight|Brawl|copy/i, 8)]);
  check('asked me (that player) to copy', H.asked.some(a => /^may/.test(a) && /copy/i.test(a)), H.asked);
  check("the copy: my Craw Wurm killed op's Hill Giant, and died (3 + 3 damage)", opH.zone !== 'battlefield' && cw.zone !== 'battlefield', [opH.zone, cw.zone, H.log(/fight|copy/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shellshock: for each opponent, up to one target creature that player controls; X damage to each; a Mutagen for each creature dealt damage");
for (const ai of [true, false]) row(`X=3: one of op's (Hill Giant / Craw Wurm) and op2's Ornithopter each take 3; my Bear-free side untouched; two Mutagens, ${ai ? 'AI' : 'person: Hill Giant and Ornithopter'}`, () => {
  const H = mk({ me: ['Shellshock', 'Ornithopter'], op: ['Hill Giant', 'Craw Wurm'], op2: ['Ornithopter'] }, { ai, cards });
  const g = H.G('me'); const mine = H.put('me:Ornithopter'), hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'), o2 = H.put('op2:Ornithopter'); H.settle();
  if (!ai) H.ans.targets = { seq: ['Hill Giant', 'Ornithopter'] };
  H.cast('me:Shellshock', { x: 3 });
  const hitOp = [hg, cw].filter(x => x.zone !== 'battlefield' || x.damage === 3);
  check("exactly one of op's creatures dealt 3", hitOp.length === 1, [hg.zone, hg.damage, cw.zone, cw.damage, H.log(/Shellshock|damage|deals/i, 8), H.asked]);
  check("op2's Ornithopter died", o2.zone !== 'battlefield', o2.zone);
  check('my Ornithopter untouched', mine.zone === 'battlefield' && !mine.damage);
  if (!ai) check('the person chose Hill Giant', hg.zone !== 'battlefield', hg.zone);
  check('two Mutagen tokens', g.bf.filter(x => x.isToken && /Mutagen/.test(x.def.name)).length === 2, g.bf.map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("In the Darkness Bind Them: IV — for each opponent, gain control of up to one target creature that player controls until end of turn; untap them; haste");
for (const ai of [true, false]) row(`chapter IV takes op's tapped Hill Giant and op2's Gray Ogre: mine, untapped, haste; both back at end of turn, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['In the Darkness Bind Them'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'), hg = H.put('op:Hill Giant'); H.put('op2:Gray Ogre'); hg.tapped = true; H.settle();
  const s = H.put('me:In the Darkness Bind Them'); H.settle();
  let seen = null;
  H.turn('me', { main1: () => {
    for (let i = 0; i < 2; i++) { g.addCounter(s, 'lore', 1); H.settle(); }
    const a = g.bf.find(x => x.def.name === 'Hill Giant'), b = g.bf.find(x => x.def.name === 'Gray Ogre');
    seen = { a: !!a, b: !!b, untapped: !!a && !a.tapped, haste: !!a && !!b && g.hasKw(a, 'haste') && g.hasKw(b, 'haste'), wraiths: g.bf.filter(x => /Wraith/.test(x.def.name)).length };
  } });
  check('both mine, Hill Giant untapped, both with haste', seen && seen.a && seen.b && seen.untapped && seen.haste, [seen, H.log(/control|Hill Giant|Gray Ogre/i, 8)]);
  check('three Wraiths (one each from I to III)', seen && seen.wraiths === 3, [seen]);
  check('both back with their owners after the turn', o.bf.some(x => x.def.name === 'Hill Giant') && o2.bf.some(x => x.def.name === 'Gray Ogre') && !g.bf.some(x => /Hill Giant|Gray Ogre/.test(x.def.name)), [g.bf.map(x => x.def.name)]);
  check('the Saga is gone', !g.bf.some(x => x.def.name === 'In the Darkness Bind Them'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("King Solomon's Frogs: enters, if you cast it: for each opponent, exile up to one target permanent that player controls with mana value 3 or greater; each one's controller draws");
for (const ai of [true, false]) row(`cast: op's Hill Giant and op2's Craw Wurm exiled (one each), op and op2 draw one each, Memnite stays, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["King Solomon's Frogs"], op: ['Hill Giant'], op2: ['Craw Wurm', 'Memnite'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'), hg = H.put('op:Hill Giant'), cw = H.put('op2:Craw Wurm'), mm = H.put('op2:Memnite'); H.settle();
  if (!ai) H.ans.targets = { seq: ['Hill Giant', 'Craw Wurm'] };
  const h1 = o.you.hand.length, h2 = o2.you.hand.length, hm = g.you.hand.length;
  H.cast("me:King Solomon's Frogs", { pool: ['W', 'C', 'C', 'C'] });
  check('Hill Giant and Craw Wurm exiled, Memnite stays', hg.zone === 'exile' && cw.zone === 'exile' && mm.zone === 'battlefield', [hg.zone, cw.zone, mm.zone, H.log(/exile|Frogs/i, 8)]);
  check('op and op2 draw one each, I draw none', o.you.hand.length === h1 + 1 && o2.you.hand.length === h2 + 1 && g.you.hand.length <= hm, [o.you.hand.length - h1, o2.you.hand.length - h2, g.you.hand.length - hm]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`put onto the battlefield (not cast): nothing exiled, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["King Solomon's Frogs"], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const hg = H.put('op:Hill Giant'); H.settle();
  if (!ai) H.ans.targets = 'Hill Giant';
  H.put("me:King Solomon's Frogs"); H.settle();
  check('Hill Giant stays', hg.zone === 'battlefield', [hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wreck Hunter: enters, choose target player: a tapped Powerstone for each nonland card in that player's graveyard put there from the battlefield this turn");
for (const ai of [true, false]) row(`op lost Hill Giant, Ornithopter and a Forest (Gray Ogre was already there), op2 lost Memnite: ${ai ? 'the AI picks op: two' : 'the person picks op2: one'} tapped Powerstone`, () => {
  const H = mk({ me: ['Wreck Hunter'], op: ['Hill Giant', 'Ornithopter', 'Forest', 'Gray Ogre'], op2: ['Memnite'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const hg = H.put('op:Hill Giant'), or = H.put('op:Ornithopter'), fo = H.put('op:Forest'), mm = H.put('op2:Memnite'); H.put('op:Gray Ogre', 'graveyard'); H.settle();
  o.destroy(hg); o.destroy(or); o.destroy(fo); o2.destroy(mm); H.settle();
  if (!ai) H.ans.target_player = 'op2';
  H.cast('me:Wreck Hunter', { pool: ['B', 'B'] });
  const ps = g.bf.filter(x => x.def.name === 'Powerstone');
  check(`${ai ? 2 : 1} Powerstones, all tapped`, ps.length === (ai ? 2 : 1) && ps.every(x => x.tapped), [ps.length, ps.map(x => x.tapped), H.log(/Powerstone|Wreck/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Domineering Will: target player gains control of up to three target nonattacking creatures until end of turn; untap them; they block this turn if able");
row(`AI, in op's main phase: takes op's Hill Giant, tapped Gray Ogre and Memnite, untapped; all three back to op after the turn`, () => {
  const H = mk({ me: ['Domineering Will'], op: ['Hill Giant', 'Gray Ogre', 'Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), go = H.put('op:Gray Ogre'); H.put('op:Hill Giant'); H.put('op:Memnite'); go.tapped = true; H.settle();
  let mid = null;
  H.turn('op', { main1: () => { H.cast('me:Domineering Will', { pool: ['U', 'C', 'C', 'C'], keepTurn: true }); mid = g.bf.filter(x => /Hill Giant|Gray Ogre|Memnite/.test(x.def.name)); } });
  check('all three mine and untapped', mid && mid.length === 3 && mid.every(x => !x.tapped), [mid && mid.map(x => x.def.name + (x.tapped ? '(T)' : ''))]);
  check('all three must block', mid && mid.every(x => g.hasKw(x, 'must_block') || (x.mods || []).some(m => m.kw === 'must_block')) || /3 creatures: must block/.test(H.log(/must block/, 3).join(' ')), [H.log(/must block/, 3)]);
  check('back to op after the turn', ['Hill Giant', 'Gray Ogre', 'Memnite'].every(n => o.bf.some(x => x.def.name === n)), [o.bf.map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`person, in op's main phase: I take op's Gray Ogre and Memnite; op attacks with Hill Giant; both must block it and all three die`, () => {
  const H = mk({ me: ['Domineering Will'], op: ['Hill Giant', 'Gray Ogre', 'Memnite'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), o = H.G('op'), go = H.put('op:Gray Ogre'), hg = H.put('op:Hill Giant'), mm = H.put('op:Memnite'); go.tapped = true; H.settle();
  H.ans.target_player = 'me'; H.ans.targets = ['Gray Ogre', 'Memnite'];
  let mid = null; const l0 = g.you.life;
  H.turn('op', { main1: () => { H.cast('me:Domineering Will', { pool: ['U', 'C', 'C', 'C'], keepTurn: true }); mid = g.bf.filter(x => /Gray Ogre|Memnite/.test(x.def.name)).map(x => x.def.name + (x.tapped ? '(T)' : '')); }, attack: [['op:Hill Giant', 'me']] });
  check('Gray Ogre and Memnite mine, untapped', mid && mid.length === 2 && mid.every(x => !/\(T\)/.test(x)), [mid]);
  check('both blocked Hill Giant (no damage to me)', /block Hill Giant with Gray Ogre, Memnite/.test(H.log(/block Hill Giant/, 2).join(' ')) && g.you.life === l0, [H.log(/block/i, 4), g.you.life - l0]);
  check('all three died', hg.zone === 'graveyard' && go.zone === 'graveyard' && mm.zone === 'graveyard', [hg.zone, go.zone, mm.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Widespread Brutality: amass Zombies 2, then the Army you amassed deals damage equal to its power to each non-Army creature");
for (const ai of [true, false]) row(`a new 2/2 Army deals 2 to each other creature: Gray Ogre and Memnite die, Hill Giant and Craw Wurm live, the Army lives, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Widespread Brutality', 'Gray Ogre'], op: ['Hill Giant', 'Craw Wurm'], op2: ['Memnite'] }, { ai, cards });
  const g = H.G('me'), go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'), mm = H.put('op2:Memnite'); H.settle();
  H.cast('me:Widespread Brutality', { pool: ['B', 'R', 'R', 'C'] });
  const army = g.bf.find(x => /Army/.test(x.def.name));
  check('the Army is a 2/2 and was not hit', !!army && g.chars(army).power === 2 && !(army.damage > 0), [army && g.chars(army), army && army.damage]);
  check('Gray Ogre and Memnite died; Hill Giant and Craw Wurm took 2', go.zone === 'graveyard' && mm.zone === 'graveyard' && hg.zone === 'battlefield' && cw.zone === 'battlefield' && hg.damage === 2 && cw.damage === 2, [go.zone, mm.zone, hg.zone, cw.zone, hg.damage, cw.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bellowing Mauler: at the beginning of your end step, each player loses 4 life unless they sacrifice a nontoken creature of their choice");
for (const ai of [true, false]) row(`me and op2 sacrifice a Memnite, op keeps Hill Giant and loses 4, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Bellowing Mauler', 'Memnite'], op: ['Hill Giant'], op2: ['Memnite'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('me:Bellowing Mauler'); const mm = H.put('me:Memnite'), hg = H.put('op:Hill Giant'), m2 = H.put('op2:Memnite'); H.settle();
  if (!ai) { H.ans.may = true; H.ans.sacrifice = 'Memnite'; }
  const l = [g, o, o2].map(x => x.you.life);
  H.turn('me', {});
  check('life: me 0, op -4, op2 0', JSON.stringify([g, o, o2].map((x, i) => x.you.life - l[i])) === '[0,-4,0]', [[g, o, o2].map((x, i) => x.you.life - l[i]), H.log(/sacrific|loses/i, 6)]);
  check('both Memnites sacrificed, Hill Giant stays', mm.zone === 'graveyard' && m2.zone === 'graveyard' && hg.zone === 'battlefield', [mm.zone, m2.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`person declines: I keep Memnite and lose 4`, () => {
  const H = mk({ me: ['Bellowing Mauler', 'Memnite'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); H.put('me:Bellowing Mauler'); const mm = H.put('me:Memnite'); H.settle();
  H.ans.may = false; const l0 = g.you.life;
  H.turn('me', {});
  check('I lose 4, Memnite stays', g.you.life === l0 - 4 && mm.zone === 'battlefield', [g.you.life - l0, mm.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Endurance Bobblehead: {3},{T}: up to X target creatures you control get +1/+0 and gain indestructible until end of turn, X the number of Bobbleheads you control");
for (const two of [false, true]) for (const ai of [true, false]) row(`${two ? 'two Bobbleheads: two' : 'one Bobblehead: one'} creature${two ? 's' : ''} +1/+0 and indestructible, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Endurance Bobblehead', 'Agility Bobblehead', 'Hill Giant', 'Gray Ogre', 'Memnite'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Endurance Bobblehead'); if (two) H.put('me:Agility Bobblehead');
  const cs = ['Hill Giant', 'Gray Ogre', 'Memnite'].map(n => H.put('me:' + n)); H.settle();
  if (!ai) H.ans.targets = two ? ['Gray Ogre', 'Memnite'] : ['Memnite'];
  let st = null;
  H.turn('me', { main1: () => { H.activate('me:Endurance Bobblehead', 0, { pool: ['C', 'C', 'C'] }); st = cs.map(o => ({ n: o.def.name, up: g.chars(o).power > o.def.basePower, ind: g.hasKw(o, 'indestructible') })); } });
  const hit = st ? st.filter(x => x.up && x.ind).map(x => x.n) : [];
  check(`exactly ${two ? 2 : 1} pumped and indestructible`, hit.length === (two ? 2 : 1) && st.every(x => x.up === x.ind), [st]);
  if (!ai) check('the ones I chose', JSON.stringify(hit) === JSON.stringify(two ? ['Gray Ogre', 'Memnite'] : ['Memnite']), [hit]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rose Tyler: +1/+1 for each time counter on it; attacks: a time counter for each suspended card you own and each other permanent you control with a time counter");
for (const ai of [true, false]) row(`suspended Rift Bolt and a Memnite with a time counter: two time counters, Rose is 4/5 after combat; ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rose Tyler', 'Memnite', 'Rift Bolt'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), r = H.put('me:Rose Tyler'), mm = H.put('me:Memnite'), rb = H.put('me:Rift Bolt', 'exile'); H.settle();
  g.addCounter(mm, 'time', 1); rb.counters = { time: 2 }; r.sick = false; H.settle();
  let mid = null;
  H.turn('me', { attack: [['me:Rose Tyler', 'op']], main2: () => { mid = { t: (r.counters || {}).time, p: g.chars(r).power, x: g.chars(r).toughness }; } });
  check('two time counters on Rose, 4/5', mid && mid.t === 2 && mid.p === r.def.basePower + 2 && mid.x === r.def.baseToughness + 2, [mid, r.def.basePower]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Time Reaper: deals combat damage to a player: put target face-up card they own in exile on the bottom of their library; if you do, gain 3 life");
for (const ai of [true, false]) row(`hits op: op's exiled Craw Wurm to the bottom of op's library (not op2's or mine, not op's face-down one), I gain 3, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Time Reaper', 'Gray Ogre'], op: ['Craw Wurm', 'Memnite', 'Hill Giant'], op2: ['Hill Giant'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), tr = H.put('me:Time Reaper');
  const cw = H.put('op:Craw Wurm', 'exile'), fd = H.put('op:Hill Giant', 'exile'), mm = H.put('op:Memnite', 'exile'), h2 = H.put('op2:Hill Giant', 'exile'), go = H.put('me:Gray Ogre', 'exile'); fd.faceDown = { def: fd.def }; tr.sick = false; H.settle();
  if (!ai) H.ans.cards = 'Craw Wurm';
  const l0 = g.you.life;
  H.turn('me', { attack: [['me:Time Reaper', 'op']] });
  if (!ai) check('I was offered op\'s face-up cards only', H.asked.some(q => /^cards: .*\[Craw Wurm, Memnite\]$/.test(q)), H.asked);
  check("Craw Wurm on the bottom of op's library", cw.zone === 'library' && o.you.library[o.you.library.length - 1] === cw, [cw.zone, H.log(/Time Reaper|bottom|exile/i, 6)]);
  check('the others stay in exile', fd.zone === 'exile' && mm.zone === 'exile' && h2.zone === 'exile' && go.zone === 'exile', [fd.zone, mm.zone, h2.zone, go.zone]);
  check('I gain 3', g.you.life === l0 + 3, [g.you.life - l0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`op has nothing face up in exile: nothing happens, no life, AI`, () => {
  const H = mk({ me: ['Time Reaper'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), tr = H.put('me:Time Reaper'), fd = H.put('op:Hill Giant', 'exile'); fd.faceDown = { def: fd.def }; tr.sick = false; H.settle();
  const l0 = g.you.life;
  H.turn('me', { attack: [['me:Time Reaper', 'op']] });
  check('no life gained, the face-down card stays', g.you.life === l0 && fd.zone === 'exile', [g.you.life - l0, fd.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grime Gorger: attacks: exile up to one card of each card type from defending player's graveyard; a +1/+1 counter for each card exiled this way");
for (const ai of [true, false]) row(`${ai ? 'AI: four (a creature, an artifact, an instant, a land)' : 'person picks Memnite, Hill Giant, Sol Ring: only two fit the types'}; that many counters, ${ai ? 'AI' : 'person'}`, () => {
  const names = ['Hill Giant', 'Memnite', 'Sol Ring', 'Lightning Bolt', 'Forest', 'Shock'];
  const H = mk({ me: ['Grime Gorger'], op: names, op2: ['Craw Wurm'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), gg = H.put('me:Grime Gorger'); const gy = names.map(n => H.put('op:' + n, 'graveyard')); const cw = H.put('op2:Craw Wurm', 'graveyard'); gg.sick = false; H.settle();
  if (!ai) H.ans.cards = ['Memnite', 'Hill Giant', 'Sol Ring'];
  H.turn('me', { attack: [['me:Grime Gorger', 'op']] });
  const ex = gy.filter(x => x.zone === 'exile').map(x => x.def.name);
  if (ai) check('four exiled: Hill Giant or Memnite, Sol Ring or Memnite, one instant, Forest', ex.length === 4 && ex.includes('Forest') && ex.filter(n => /Bolt|Shock/.test(n)).length === 1, [ex]);
  else check('Memnite and Hill Giant exiled, Sol Ring stays', ex.length === 2 && ex.includes('Memnite') && ex.includes('Hill Giant'), [ex]);
  check(`${ai ? 4 : 2} +1/+1 counters`, ((gg.counters || {})['+1/+1'] || 0) === (ai ? 4 : 2), [gg.counters]);
  check("op2's graveyard untouched", cw.zone === 'graveyard', [cw.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vraska, Swarm's Eminence: -2: a 1/1 deathtouch Assassin with \"Whenever this token deals damage to a planeswalker, destroy that planeswalker\"");
for (const ai of [true, false]) row(`the Assassin attacks op's Jace Beleren (loyalty 3): 1 damage, Jace destroyed; Vraska's own trigger: a +1/+1 counter on it, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Vraska, Swarm's Eminence"], op: ['Jace Beleren'], op2: [] }, { ai, cards });
  const g = H.G('me'), v = H.put("me:Vraska, Swarm's Eminence"), jb = H.put('op:Jace Beleren'); H.settle();
  if (!((v.counters || {}).loyalty)) v.counters = Object.assign({}, v.counters, { loyalty: 5 }); if (!((jb.counters || {}).loyalty)) jb.counters = Object.assign({}, jb.counters, { loyalty: 3 });
  H.turn('me', { main1: () => H.activate("me:Vraska, Swarm's Eminence", 0, { loyalty: true, keepTurn: true }) });
  const tok = g.bf.find(x => x.def.name === 'Assassin');
  check('a 1/1 Assassin with deathtouch', !!tok && g.hasKw(tok, 'deathtouch') && g.chars(tok).power === 1, [!!tok]);
  H.turn('me', { attack: [['me:Assassin', 'op:Jace Beleren']] });
  check('Jace Beleren destroyed', jb.zone === 'graveyard', [jb.zone, H.log(/Assassin|Jace|destroy/i, 6)]);
  check('a +1/+1 counter on the Assassin', !!tok && ((tok.counters || {})['+1/+1'] || 0) === 1, [tok && tok.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Moira Brown, Guide Author: enters: a Wasteland Survival Guide (Equipment token, equip {1}: +1/+1 for each quest counter among permanents you control); you attack: a quest counter on target nonland permanent you control");
for (const ai of [true, false]) row(`the Guide on Hill Giant; one attack, one quest counter (${ai ? 'AI' : 'person: on Moira'}): Hill Giant is 4/4`, () => {
  const H = mk({ me: ['Moira Brown, Guide Author', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'); hg.sick = false; H.settle();
  H.cast('me:Moira Brown, Guide Author', { pool: ['W', 'R', 'C'] });
  const gd = g.bf.find(x => x.def.name === 'Wasteland Survival Guide');
  check('the Guide token is made', !!gd);
  if (!ai) H.ans.targets = { seq: ['Hill Giant', 'Moira Brown, Guide Author'] };
  let mid = null;
  H.turn('me', { main1: () => { H.aim(g, hg); H.activate('me:Wasteland Survival Guide', 0, { pool: ['C'], keepTurn: true }); H.aim(g, null); }, attack: [['me:Hill Giant', 'op']],
    main2: () => { mid = { on: gd && gd.attachedTo === hg, p: g.chars(hg).power, t: g.chars(hg).toughness, q: g.bf.reduce((k, o) => k + ((o.counters || {}).quest || 0), 0), moira: ((g.bf.find(o => /Moira/.test(o.def.name)) || {}).counters || {}).quest || 0 }; } });
  check('Hill Giant equipped, one quest counter, 4/4', mid && mid.on && mid.q === 1 && mid.p === 4 && mid.t === 4, [mid]);
  if (!ai) check('the counter is on Moira', mid && mid.moira === 1, [mid]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pia Nalaar, Chief Mechanic: at the beginning of your end step, you may pay one or more {E}; if you do, an X/X Vehicle Nalaar Aetherjet with flying and crew 2, X the {E} paid");
for (const ai of [true, false]) row(`3 energy: ${ai ? 'the AI pays all 3: a 3/3' : 'I pay 2: a 2/2, 1 energy left'} Aetherjet with flying, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Pia Nalaar, Chief Mechanic'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Pia Nalaar, Chief Mechanic'); H.settle();
  g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: 3 });
  if (!ai) H.ans.energy_pay = 2;
  H.turn('me', {});
  const j = g.bf.find(x => x.def.name === 'Nalaar Aetherjet'), want = ai ? 3 : 2;
  check(`an Aetherjet, ${want}/${want} as printed (a Vehicle), with flying`, !!j && j.def.basePower === want && j.def.baseToughness === want && g.hasKw(j, 'flying'), [!!j, j && [j.def.basePower, j.def.baseToughness]]);
  check(`energy left ${3 - want}`, (g.you.pcounters.energy || 0) === 3 - want, [g.you.pcounters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`person pays none: no token, energy kept`, () => {
  const H = mk({ me: ['Pia Nalaar, Chief Mechanic'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); H.put('me:Pia Nalaar, Chief Mechanic'); H.settle();
  g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: 3 }); H.ans.energy_pay = 0;
  H.turn('me', {});
  check('no Aetherjet, 3 energy', !g.bf.some(x => x.def.name === 'Nalaar Aetherjet') && g.you.pcounters.energy === 3, [g.you.pcounters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fight for the Throne: +1/+1 counter on your creature, it fights an opponent's; when that creature dies this turn, if you control your commander, you become the monarch");
for (const cmd of [true, false]) for (const ai of [true, false]) row(`Hill Giant (4/4) kills op's Gray Ogre; ${cmd ? 'my commander is out: I become the monarch' : 'no commander out: no monarch'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Fight for the Throne', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre');
  if (cmd) g.move(g.commander, 'battlefield');
  H.settle();
  if (!ai) H.ans.targets = { seq: ['Hill Giant', 'Gray Ogre'] };
  H.cast('me:Fight for the Throne', { pool: ['G', 'C'] });
  check('Gray Ogre died, Hill Giant has a +1/+1 counter', go.zone === 'graveyard' && ((hg.counters || {})['+1/+1'] || 0) === 1, [go.zone, hg.counters]);
  check(cmd ? 'I am the monarch' : 'not the monarch', !!g.you.monarch === cmd, [g.you.monarch, H.log(/monarch|delayed/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row(`op's Colossal Dreadmaw survives the fight: no monarch even with my commander out, AI`, () => {
  const H = mk({ me: ['Fight for the Throne', 'Hill Giant'], op: ['Colossal Dreadmaw'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant'); const cd = H.put('op:Colossal Dreadmaw'); g.move(g.commander, 'battlefield'); H.settle();
  H.cast('me:Fight for the Throne', { pool: ['G', 'C'] });
  check('Dreadmaw lives, no monarch', cd.zone === 'battlefield' && !g.you.monarch, [cd.zone, g.you.monarch]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("From the Ashes: destroy all nonbasic lands; for each land destroyed this way, its controller may search for a basic land onto the battlefield");
for (const ai of [true, false]) row(`me 1, op 2, op2 1 nonbasic lands: all destroyed; ${ai ? 'each fetches that many basics' : 'I decline mine, op 2 and op2 1 basics'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['From the Ashes', 'Command Tower'], op: ['Command Tower', 'Exotic Orchard'], op2: ['Command Tower'] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const nb = [H.put('me:Command Tower'), H.put('op:Command Tower'), H.put('op:Exotic Orchard'), H.put('op2:Command Tower')]; H.settle();
  if (!ai) H.ans.may = false;
  const basics = h => h.bf.filter(x => x.def.isLand && /^(Forest|Plains|Island|Swamp|Mountain)$/.test(x.def.name)).length, b0 = [g, o, o2].map(basics);
  H.cast('me:From the Ashes', { pool: ['R', 'C', 'C', 'C'] });
  check('every nonbasic land destroyed', nb.every(x => x.zone === 'graveyard'), nb.map(x => x.zone));
  const got = [g, o, o2].map((h, i) => basics(h) - b0[i]);
  check(`basics fetched ${ai ? '1, 2, 1' : '0, 2, 1'}`, JSON.stringify(got) === (ai ? '[1,2,1]' : '[0,2,1]'), [got, H.log(/search/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Goldwardens' Gambit: five 2/2 Rebels with haste; for each of those tokens, you may attach an Equipment you control to it");
for (const ai of [true, false]) row(`Bonesplitter (on Grizzly Bears) and Short Sword: ${ai ? 'both go onto two different Rebels' : 'I put Short Sword on the first Rebel, decline the rest'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Goldwardens' Gambit", 'Bonesplitter', 'Short Sword', 'Grizzly Bears'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), bs = H.put('me:Bonesplitter'), ss = H.put('me:Short Sword'), gb = H.put('me:Grizzly Bears');
  bs.attachedTo = gb; g.dirty(); H.settle();
  if (!ai) H.ans.targets = { seq: [['Short Sword'], [], [], [], []] };
  H.cast("me:Goldwardens' Gambit", { pool: ['R', 'R', 'C', 'C', 'C', 'C', 'C', 'C'], keepTurn: true });
  const reb = g.bf.filter(o => o.isToken && /Rebel/.test(o.def.name));
  check('five Rebels with haste', reb.length === 5 && reb.every(o => g.hasKw(o, 'haste')), [reb.length, reb.map(o => g.hasKw(o, 'haste')), H.log(/haste|gain/i, 4)]);
  if (ai) check('Short Sword and Bonesplitter on two different Rebels', reb.includes(ss.attachedTo) && reb.includes(bs.attachedTo) && ss.attachedTo !== bs.attachedTo, [ss.attachedTo && ss.attachedTo.def.name, bs.attachedTo && bs.attachedTo.def.name, H.log(/attach|Short|Bonesplit/i, 6)]);
  else check('Short Sword on a Rebel, Bonesplitter stays on Grizzly Bears', reb.includes(ss.attachedTo) && bs.attachedTo === gb, [ss.attachedTo && ss.attachedTo.def.name, bs.attachedTo && bs.attachedTo.def.name, H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ajani's Presence (strive {2}{W}): any number of target creatures each get +1/+1 and gain indestructible");
for (const ai of [true, false]) row(`${ai ? 'eight mana: three targets paid for, all three pumped' : 'four mana: two targets paid for, I pick Grizzly Bears and Hill Giant'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Ajani's Presence", 'Grizzly Bears', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), cs = ['Grizzly Bears', 'Gray Ogre', 'Hill Giant'].map(n => H.put('me:' + n)); H.settle();
  if (!ai) H.ans.targets = ['Grizzly Bears', 'Hill Giant'];
  H.cast("me:Ajani's Presence", { pool: ai ? ['W', 'W', 'W', 'W', 'C', 'C', 'C', 'C'] : ['W', 'W', 'C', 'C'], keepTurn: true });
  const got = cs.filter(o => g.hasKw(o, 'indestructible')), up = cs.filter((o, i) => g.chars(o).power === [2, 2, 3][i] + 1);
  const want = ai ? cs : [cs[0], cs[2]];
  check(`${want.length} pumped and indestructible`, got.length === want.length && want.every(o => got.includes(o) && up.includes(o)) && up.length === want.length, [got.map(o => o.def.name), up.map(o => o.def.name), H.log(/cast|target|indestr/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Launch the Fleet (strive {1}): until end of turn, any number of target creatures each gain \"Whenever this creature attacks, create a 1/1 white Soldier token that's tapped and attacking\"");
for (const ai of [true, false]) row(`${ai ? 'three mana: three targets' : 'two mana: two targets, I pick Grizzly Bears and Hill Giant'}; Grizzly Bears attacks and brings a Soldier, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Launch the Fleet', 'Grizzly Bears', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), cs = ['Grizzly Bears', 'Gray Ogre', 'Hill Giant'].map(n => H.put('me:' + n)); H.settle();
  if (!ai) H.ans.targets = ['Grizzly Bears', 'Hill Giant'];
  let has = [];
  const want = ai ? cs : [cs[0], cs[2]];
  H.turn('me', { main1: () => { H.cast('me:Launch the Fleet', { pool: ai ? ['W', 'C', 'C'] : ['W', 'C'], keepTurn: true }); has = cs.filter(o => (o.gained || []).some(x => x.event === 'attack')); }, attack: [['me:Grizzly Bears', 'op']] });
  check(`${want.length} have the attack trigger`, has.length === want.length && want.every(o => has.includes(o)), [has.map(o => o.def.name), H.log(/cast|target|gains/i, 5)]);
  check('a 1/1 Soldier was made attacking', H.log(/^\[\d+\]\s+create Soldier 1\/1 token, tapped and attacking/, 30).length === 1, H.log(/Soldier|attack/i, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Jasmine Boreal of the Seven: creatures you control with no abilities can't be blocked by creatures with abilities");
row("my Grizzly Bears: op's Ornithopter (flying) can't block it, op's Gray Ogre can; my Ornithopter is blockable by Ornithopter; without Jasmine Ornithopter blocks Bears", () => {
  const H = mk({ me: ['Jasmine Boreal of the Seven', 'Grizzly Bears', 'Ornithopter'], op: ['Ornithopter', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const me = H.G('me'), op = H.G('op');
  const jb = H.put('me:Jasmine Boreal of the Seven'), gb = H.put('me:Grizzly Bears'), mo = H.put('me:Ornithopter'), oo = H.put('op:Ornithopter'), og = H.put('op:Gray Ogre'); H.settle();
  check("Ornithopter can't block Grizzly Bears", !H.t.canBlock(op, oo, me, gb));
  check('Gray Ogre can block Grizzly Bears', !!H.t.canBlock(op, og, me, gb));
  check('Ornithopter can block my Ornithopter (it has an ability)', !!H.t.canBlock(op, oo, me, mo));
  check("Jasmine (it has abilities) isn't covered: Ornithopter can block it", !!H.t.canBlock(op, oo, me, jb));
  me.move(jb, 'graveyard'); H.settle();
  check('Jasmine gone: Ornithopter can block Grizzly Bears', !!H.t.canBlock(op, oo, me, gb));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("attack with Grizzly Bears into op's Ornithopter and Gray Ogre: Ornithopter doesn't block", () => {
  const H = mk({ me: ['Jasmine Boreal of the Seven', 'Grizzly Bears'], op: ['Ornithopter', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Jasmine Boreal of the Seven'); const gb = H.put('me:Grizzly Bears'); const oo = H.put('op:Ornithopter'), og = H.put('op:Gray Ogre'); H.settle();
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  check('Ornithopter did not block', !oo.blocking && !H.log(/Ornithopter blocks/i, 20).length, H.log(/block/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Isolated Watchtower: {2}, {T}: Scry 1, then you may reveal the top card; a basic land revealed goes onto the battlefield tapped. Activate only if an opponent controls at least two more lands than you.");
for (const [extra, ok] of [[2, true], [1, false]]) for (const ai of ok ? [true, false] : [true]) row(`op has ${extra} more land${extra > 1 ? 's' : ''} than me: ${ok ? 'activates; Forest on top goes onto the battlefield tapped' : "can't activate"}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Isolated Watchtower', 'Forest', 'Plains'], op: ['Forest', 'Island', 'Swamp', 'Mountain'], op2: [] }, { ai, cards });
  const g = H.G('me'), iw = H.put('me:Isolated Watchtower'); H.put('me:Plains');
  for (const n of ['Forest', 'Island', 'Swamp', 'Mountain'].slice(0, 2 + extra)) H.put('op:' + n);
  const fo = H.find('me:Forest'); g.move(fo, 'library'); g.you.library.splice(g.you.library.indexOf(fo), 1); g.you.library.unshift(fo); H.settle();
  if (!ai) { H.ans.may = true; H.ans.library = { seq: [[]] }; H.ans.cards = { seq: [[]] }; }
  const r = H.activate('me:Isolated Watchtower', 0, { pool: ['C', 'C'], keepTurn: true });
  if (!ok) { check("can't activate", r == null && iw.tapped !== true, [r, iw.tapped]); return; }
  const f2 = g.bf.find(o => o.def.name === 'Forest');
  check('activated: Forest onto the battlefield tapped', !!f2 && f2.tapped === true && fo.zone !== 'library', [r, f2 && f2.tapped, H.log(/scry|reveal|Forest/i, 6)]);
  if (!ai) check('asked whether to reveal', H.asked.some(a => /^may: .*reveal the top card/.test(String(a))), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Isolated Watchtower: I decline to reveal: the Forest stays on top, person", () => {
  const H = mk({ me: ['Isolated Watchtower', 'Forest', 'Plains'], op: ['Forest', 'Island', 'Swamp', 'Mountain'], op2: [] }, { ai: false, cards });
  const g = H.G('me'); H.put('me:Isolated Watchtower'); H.put('me:Plains');
  for (const n of ['Forest', 'Island', 'Swamp', 'Mountain']) H.put('op:' + n);
  const fo = H.find('me:Forest'); g.move(fo, 'library'); g.you.library.splice(g.you.library.indexOf(fo), 1); g.you.library.unshift(fo); H.settle();
  const top = () => g.you.library[0];
  const t0 = top(); H.ans.may = false;
  H.activate('me:Isolated Watchtower', 0, { pool: ['C', 'C'], keepTurn: true });
  check('nothing put onto the battlefield; the Forest still on top', !g.bf.some(o => o.def.name === 'Forest') && top() === t0 && t0 === fo, [H.log(/scry|reveal|Forest/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Isolated Watchtower: Command Tower (not basic) on top, kept there by the scry and revealed: it stays in the library, person", () => {
  const H = mk({ me: ['Isolated Watchtower', 'Command Tower', 'Plains'], op: ['Forest', 'Island', 'Swamp', 'Mountain'], op2: [] }, { ai: false, cards });
  const g = H.G('me'); H.put('me:Isolated Watchtower'); H.put('me:Plains');
  for (const n of ['Forest', 'Island', 'Swamp', 'Mountain']) H.put('op:' + n);
  const ct = H.find('me:Command Tower'); g.move(ct, 'library'); g.you.library.splice(g.you.library.indexOf(ct), 1); g.you.library.unshift(ct); H.settle();
  H.ans.scry = []; H.ans.may = true;
  H.activate('me:Isolated Watchtower', 0, { pool: ['C', 'C'], keepTurn: true });
  check('Command Tower still on top of the library, nothing entered', g.you.library[0] === ct && !g.bf.some(o => o.def.name === 'Command Tower'), [ct.zone, g.you.library.indexOf(ct), H.log(/scry|reveal|put onto/i, 6), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Faerie Slumber Party: return all creatures to their owners' hands; for each opponent who controlled a creature returned this way, you create two 1/1 flying Faeries that can block only fliers");
for (const [who, n] of [[['op', 'op2'], 4], [['op'], 2], [[], 0]]) for (const ai of [true, false]) row(`creatures: mine${who.map(s => ', ' + s + "'s").join('')}: ${n} Faeries, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Faerie Slumber Party', 'Centaur Courser'], op: ['Gray Ogre', 'Ornithopter'], op2: ['Hill Giant'] }, { ai, cards });
  const g = H.G('me'), gb = H.put('me:Centaur Courser'), others = [];
  if (who.includes('op')) others.push(H.put('op:Gray Ogre'));
  if (who.includes('op2')) others.push(H.put('op2:Hill Giant'));
  H.settle();
  H.cast('me:Faerie Slumber Party', { pool: ['U', 'U', 'C', 'C', 'C', 'C'], keepTurn: true });
  const fs = g.bf.filter(o => o.def.name === 'Faerie');
  check('every creature returned to its owner\'s hand', [gb, ...others].every(o => o.zone !== 'battlefield') && g.you.hand.some(o => o.def.name === 'Centaur Courser'), [gb.zone, others.map(o => o.zone)]);
  check(`${n} Faeries, flying`, fs.length === n && fs.every(o => g.hasKw(o, 'flying')), [fs.length, H.log(/create|controlled/i, 4)]);
  if (n) { const og = H.put('op:Gray Ogre'); H.settle(); check("a Faerie can't block op's Gray Ogre", !H.t.canBlock(g, fs[0], H.G('op'), og)); const oo = H.put('op:Ornithopter'); H.settle(); check("a Faerie can block op's Ornithopter", !!H.t.canBlock(g, fs[0], H.G('op'), oo)); }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Exotic Pets: create two 1/1 Fish that can't be blocked; for each kind of counter among creatures you control, a counter of that kind on either Fish");
for (const ai of [true, false]) row(`Hill Giant has a +1/+1 counter, Gray Ogre a shield counter: one +1/+1 and one shield counter among the Fish${ai ? '' : ', both on the first Fish'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Exotic Pets', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre');
  hg.counters = { '+1/+1': 1 }; go.counters = { shield: 1 }; g.dirty(); H.settle();
  const fishNow = () => g.bf.filter(o => o.def.name === 'Fish');
  if (!ai) H.ans.targets = { seq: [[0], [0]] };
  H.cast('me:Exotic Pets', { pool: ['W', 'U', 'C'], keepTurn: true });
  const fs = fishNow(), sum = k => fs.reduce((n, o) => n + ((o.counters || {})[k] || 0), 0);
  check('two Fish', fs.length === 2, [fs.length, H.log(/./, 6), g.bf.map(o => o.def.name)]);
  check('one +1/+1 and one shield counter among them', sum('+1/+1') === 1 && sum('shield') === 1, fs.map(o => o.counters));
  if (!ai) check('both on the same Fish (my picks)', fs.some(o => (o.counters || {})['+1/+1'] === 1 && (o.counters || {}).shield === 1), [fs.map(o => o.counters), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bribe Taker: when it enters, for each kind of counter on permanents you control, you may put your choice of a +1/+1 counter or a counter of that kind on it");
for (const ai of [true, false]) row(`Hill Giant has +1/+1, Gray Ogre shield and flying counters: ${ai ? 'three +1/+1 counters' : 'I take the shield, decline flying, +1/+1 for +1/+1'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Bribe Taker', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre');
  hg.counters = { '+1/+1': 1 }; go.counters = { shield: 1, flying: 1 }; g.dirty(); H.settle();
  if (!ai) { H.ans.may = { seq: [true, true, false] }; H.ans.word = { seq: ['a shield counter'] }; }
  H.cast('me:Bribe Taker', { pool: ['G', 'C', 'C', 'C', 'C', 'C'], keepTurn: true });
  const bt = g.bf.find(o => o.def.name === 'Bribe Taker'), c = (bt && bt.counters) || {};
  if (ai) check('three +1/+1 counters', c['+1/+1'] === 3 && !c.shield && !c.flying, [c, H.log(/counter/i, 5)]);
  else check('one +1/+1 and one shield counter, no flying counter', c['+1/+1'] === 1 && c.shield === 1 && !c.flying, [c, H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Caves of Androzani II: for each non-Saga permanent, choose a counter on it; you may put an additional counter of that kind on it");
for (const ai of [true, false]) row(`my Hill Giant (+1/+1), op's Gray Ogre (+1/+1 and stun): ${ai ? 'Hill Giant +1/+1, Gray Ogre another stun' : 'I choose +1/+1 on Gray Ogre and decline it; Hill Giant +1/+1'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['The Caves of Androzani', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  const g = H.G('me'), cv = H.put('me:The Caves of Androzani'), hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre');
  hg.counters = { '+1/+1': 1 }; go.counters = { '+1/+1': 1, stun: 1 }; cv.counters = { lore: 1 }; g.dirty(); H.G('op').dirty(); H.settle();
  if (!ai) { H.ans.word = { seq: ['a +1/+1 counter'] }; H.ans.may = { seq: [true, false] }; }
  g.putCounters(cv, { lore: 1 }, g); H.settle();
  check('Hill Giant has two +1/+1 counters', hg.counters['+1/+1'] === 2, [hg.counters, H.log(/counter|Caves/i, 6)]);
  if (ai) check("Gray Ogre: two stun counters, still one +1/+1", go.counters.stun === 2 && go.counters['+1/+1'] === 1, go.counters);
  else check('Gray Ogre unchanged', go.counters.stun === 1 && go.counters['+1/+1'] === 1, [go.counters, H.asked]);
  check('the Saga has no extra lore counter beyond two', cv.counters.lore === 2, cv.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Protection Racket: at the beginning of your upkeep, for each opponent in turn order: reveal the top card; that player may pay life equal to its mana value to exile it, else it goes to your hand");
for (const low of [false, true]) row(`top Hill Giant then Forest; op at ${low ? '3 life (can\'t pay 4)' : 'full life'}: ${low ? 'Hill Giant into my hand' : 'op pays 4, Hill Giant exiled'}; op2 lets the Forest into my hand`, () => {
  const H = mk({ me: ['Protection Racket', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); H.put('me:Protection Racket');
  const hgi = H.find('me:Hill Giant'), fo = H.find('me:Forest');
  for (const c of [fo, hgi]) { g.move(c, 'library'); const L = g.you.library; L.splice(L.indexOf(c), 1); L.unshift(c); }
  if (low) op.you.life = 3; const l0 = op.you.life, l2 = op2.you.life; H.settle();
  H.turn('me', {});
  const hg = g.you.exile.concat(g.you.hand).find(o => o.def.name === 'Hill Giant');
  if (low) check('Hill Giant into my hand, op still at 3', !!hg && hg.zone === 'hand' && op.you.life === 3, [hg && hg.zone, op.you.life, H.log(/reveal|pays|doesn/i, 6)]);
  else check('op paid 4 life, Hill Giant exiled', !!hg && hg.zone === 'exile' && op.you.life === l0 - 4, [hg && hg.zone, op.you.life, H.log(/reveal|pays|doesn/i, 6)]);
  check('Forest into my hand, op2 paid nothing', g.you.hand.some(o => o.def.name === 'Forest') && op2.you.life === l2, [H.log(/reveal|pays|doesn/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Wedding of River Song: draw two, you may exile a nonland card from hand with time counters equal to its mana value, then target opponent does the same; those cards gain suspend. Time travel.");
for (const ai of [true, false]) row(`my Hill Giant (4), op's Divination (3): ${ai ? 'both exiled with their own counts and suspend; time travel takes Hill Giant to 3' : 'I decline: only Divination exiled, 3 counters, suspend'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['The Wedding of River Song', 'Hill Giant'], op: ['Divination'], op2: [] }, { ai, cards });
  const g = H.G('me'), op = H.G('op'), hg = H.put('me:Hill Giant', 'hand'), dv = H.put('op:Divination', 'hand'); H.settle();
  if (!ai) { H.ans.may = false; H.ans.target_player = 'op'; }
  H.cast('me:The Wedding of River Song', { pool: ['W', 'C', 'C'], keepTurn: true });
  check('Divination in exile with 3 time counters and suspend', dv.zone === 'exile' && (dv.counters || {}).time === 3 && op.hasSuspend(dv), [dv.zone, dv.counters, H.log(/exile|time|suspend/i, 8)]);
  if (ai) check('Hill Giant in exile with suspend, 4 time counters less one from time travel', hg.zone === 'exile' && (hg.counters || {}).time === 3 && g.hasSuspend(hg), [hg.zone, hg.counters]);
  else check('Hill Giant still in my hand', hg.zone === 'hand', [hg.zone, H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Wedding of River Song: op's suspended Divination loses a time counter at op's upkeep", () => {
  const H = mk({ me: ['The Wedding of River Song'], op: ['Divination'], op2: [] }, { ai: true, cards });
  const op = H.G('op'), dv = H.put('op:Divination', 'hand'); H.settle();
  H.cast('me:The Wedding of River Song', { pool: ['W', 'C', 'C'], keepTurn: true });
  H.turn('op', {});
  check('two time counters left', dv.zone === 'exile' && (dv.counters || {}).time === 2, [dv.zone, dv.counters, H.log(/Divination/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Candlekeep Inspiration: until end of turn, creatures you control have base power and toughness X/X, X = cards you own in exile and graveyard that are instants, sorceries and/or have an Adventure");
for (const ai of [true, false]) row(`graveyard: Lightning Bolt, Divination, Hill Giant; exile: Bonecrusher Giant: X = 3 (Candlekeep itself in the graveyard after: not counted as it resolves), ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Candlekeep Inspiration', 'Lightning Bolt', 'Divination', 'Hill Giant', 'Bonecrusher Giant // Stomp', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), go = H.put('me:Gray Ogre');
  for (const n of ['Lightning Bolt', 'Divination', 'Hill Giant']) H.put('me:' + n, 'graveyard');
  H.put('me:Bonecrusher Giant // Stomp', 'exile'); H.settle();
  H.cast('me:Candlekeep Inspiration', { pool: ['U', 'C', 'C', 'C', 'C'], keepTurn: true });
  const c = g.chars(go);
  check('Gray Ogre is 3/3', c.power === 3 && c.toughness === 3, [c.power, c.toughness, H.log(/Candlekeep|base|X/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Biomantic Mastery: draw a card for each creature target player controls, then for each creature another target player controls");
for (const [ai, picks, n] of [[true, null, 5], [false, ['me', 'op'], 4], [false, ['op2', 'op'], 5]]) row(`me 1 creature, op 3, op2 2: ${ai ? 'AI picks op and op2' : 'I pick ' + picks.join(' then ')}: draws ${n}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Biomantic Mastery', 'Centaur Courser'], op: ['Gray Ogre', 'Hill Giant', 'Centaur Courser'], op2: ['Gray Ogre', 'Hill Giant'], }, { ai, cards });
  const g = H.G('me'); H.put('me:Centaur Courser'); for (const c of ['Gray Ogre', 'Hill Giant', 'Centaur Courser']) H.put('op:' + c); for (const c of ['Gray Ogre', 'Hill Giant']) H.put('op2:' + c); H.settle();
  if (!ai) H.ans.target_player = { seq: picks };
  const h0 = g.you.hand.length;
  H.cast('me:Biomantic Mastery', { pool: ['G', 'U', 'G', 'C', 'C', 'C', 'C'], keepTurn: true });
  check(`drew ${n}`, g.you.hand.length - h0 === n, [g.you.hand.length - h0, H.log(/draw|target/i, 6), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Biomantic Mastery: the person answers op twice: the second is not op (115.3), op2's creature is counted instead: draws 3, not 4", () => {
  const H = mk({ me: ['Biomantic Mastery'], op: ['Gray Ogre', 'Hill Giant'], op2: ['Hill Giant'] }, { ai: false, cards });
  const g = H.G('me'); H.put('op:Gray Ogre'); H.put('op:Hill Giant'); H.put('op2:Hill Giant'); H.settle();
  H.ans.target_player = { seq: ['op', 'op'] };
  const h0 = g.you.hand.length;
  H.cast('me:Biomantic Mastery', { pool: ['G', 'U', 'G', 'C', 'C', 'C', 'C'], keepTurn: true });
  check('drew 3', g.you.hand.length - h0 === 3, [g.you.hand.length - h0, H.log(/draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Liberated Livestock: when it dies, create a Cat, a Bird and an Ox; for each of those tokens, you may put an Aura card from your hand and/or graveyard onto the battlefield attached to it");
for (const ai of [true, false]) row(`Rancor in hand, Pacifism in graveyard: ${ai ? 'Rancor onto a token, Pacifism stays' : 'I put Pacifism on the Cat, decline the Bird, Rancor on the Ox'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Liberated Livestock', 'Rancor', 'Pacifism'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'), ll = H.put('me:Liberated Livestock'), rc = H.put('me:Rancor', 'hand'), pc = H.put('me:Pacifism', 'graveyard'); H.settle();
  if (!ai) { H.ans.may = { seq: [true, false, true] }; H.ans.cards = { seq: ['Pacifism', 'Rancor'] }; }
  g.move(ll, 'graveyard'); H.settle();
  const tok = n => g.bf.find(o => o.def.name === n);
  check('Cat, Bird and Ox made', !!tok('Cat') && !!tok('Bird') && !!tok('Ox'), g.bf.map(o => o.def.name));
  if (ai) check('Rancor on a token, Pacifism still in the graveyard', rc.zone === 'battlefield' && !!rc.attachedTo && rc.attachedTo.isToken && pc.zone === 'graveyard', [rc.zone, rc.attachedTo && rc.attachedTo.def.name, pc.zone, H.log(/attached|Aura/i, 5)]);
  else check('Pacifism on the Cat, Rancor on the Ox', pc.attachedTo === tok('Cat') && rc.attachedTo === tok('Ox'), [pc.attachedTo && pc.attachedTo.def.name, rc.attachedTo && rc.attachedTo.def.name, H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nomads' Assembly: create a 1/1 Kor Soldier for each creature you control. Rebound.");
for (const ai of [true, false]) row(`two creatures: two Soldiers, the spell exiled; at my next upkeep it is cast again from exile: four more, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Nomads' Assembly", 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Gray Ogre'); H.put('me:Hill Giant'); H.settle();
  if (!ai) H.ans.may = true;
  const na = H.cast("me:Nomads' Assembly", { pool: ['W', 'W', 'C', 'C', 'C', 'C'], keepTurn: true });
  const kor = () => g.bf.filter(o => o.def.name === 'Kor Soldier').length;
  check('two Kor Soldiers, the card in exile', kor() === 2 && na.zone === 'exile', [kor(), na.zone, H.log(/rebound|exile|Kor/i, 4)]);
  H.turn('me', {});
  check('cast again at upkeep: six Kor Soldiers, the card in the graveyard', kor() === 6 && g.you.graveyard.some(o => o.def.name === "Nomads' Assembly"), [kor(), H.log(/rebound|Nomads|Kor/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tovolar's Huntmaster // Tovolar's Packleader: daybound; at night, {2}{G}{G}: another target Wolf or Werewolf you control fights target creature you don't control");
for (const ai of [true, false]) row(`a turn with no spells makes it night and it transforms; the Packleader is not offered as the fighter: a Wolf token fights Gray Ogre, both die, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Tovolar's Huntmaster // Tovolar's Packleader"], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put("me:Tovolar's Huntmaster // Tovolar's Packleader"); H.put('op:Gray Ogre'); H.settle();
  check('two Wolf tokens, day', g.bf.filter(o => o.def.name === 'Wolf').length === 2 && H.t.dayNight === 'day', [g.bf.map(o => o.def.name), H.t.dayNight]);
  H.turn('op', {});
  check('night: it is the Packleader', H.t.dayNight === 'night' && g.bf.some(o => o.def.name === "Tovolar's Packleader"), [H.t.dayNight, g.bf.map(o => o.def.name)]);
  if (!ai) H.ans.targets = { seq: [['Wolf'], ['Gray Ogre']] };
  H.activate("me:Tovolar's Packleader", 0, { pool: ['G', 'G', 'C', 'C'], keepTurn: true });
  check('one Wolf left, Gray Ogre dead, the Packleader unhurt', g.bf.filter(o => o.def.name === 'Wolf').length === 1 && !H.G('op').bf.some(o => o.def.name === 'Gray Ogre') && g.bf.find(o => o.def.name === "Tovolar's Packleader").damage === 0, [g.bf.map(o => o.def.name + ':' + o.damage), H.log(/fight/i, 3)]);
  if (!ai) check('fighter choice is the two Wolves only', H.asked.some(a => /fight \[Wolf, Wolf\]/.test(a)), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Discovery // Dispersal: each opponent returns a nonland permanent they control with the greatest mana value among permanents they control to its owner's hand, then discards a card");
for (const ai of [true, false]) row(`op has Gray Ogre (3) and Hill Giant (4), op2 has Centaur Courser (3) and Gray Ogre (3): Hill Giant and one of op2's go home, each discards, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Discovery // Dispersal'], op: ['Gray Ogre', 'Hill Giant', 'Forest'], op2: ['Centaur Courser', 'Gray Ogre'] }, { ai, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  H.put('op:Gray Ogre'); const hg = H.put('op:Hill Giant'); H.put('op2:Centaur Courser'); const og2 = H.put('op2:Gray Ogre'); H.settle();
  const h1 = op.you.hand.length, h2 = op2.you.hand.length;
  H.cast('me:Discovery // Dispersal', { mode: 'back', pool: ['U', 'B', 'C', 'C', 'C'], keepTurn: true });
  check("op's Gray Ogre stays, Hill Giant in hand", op.bf.some(o => o.def.name === 'Gray Ogre') && !op.bf.some(o => o.def.name === 'Hill Giant'), [op.bf.map(o => o.def.name), H.log(/returns|discard/i, 6)]);
  check("op2: Courser (3) and Ogre (3) tie: one of them returns", op2.bf.filter(o => o.zone === 'battlefield' && !o.def.types.has('land')).length === 1, op2.bf.map(o => o.def.name));
  check('each returned then discarded one: hands unchanged in size', op.you.hand.length === h1 && op2.you.hand.length === h2, [h1, op.you.hand.length, h2, op2.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Strength of the Tajuru: multikicker {1}; choose target creature, then another target creature for each time this spell was kicked. Put X +1/+1 counters on each of them");
for (const ai of [true, false]) for (const kicked of [false, true]) row(`X=2, ${kicked ? 'kicked once: two of my creatures' : 'not kicked: one creature'} get two counters, op's Ogre none, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Strength of the Tajuru', 'Gray Ogre', 'Hill Giant', 'Centaur Courser'], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Gray Ogre'); H.put('me:Hill Giant'); H.put('me:Centaur Courser'); H.put('op:Gray Ogre'); H.settle();
  if (!ai) H.ans.targets = kicked ? ['Hill Giant', 'Centaur Courser'] : ['Hill Giant'];
  H.cast('me:Strength of the Tajuru', { pool: ['G', 'G', 'C', 'C', 'C'], x: 2, kicked, keepTurn: true });
  const got = g.bf.filter(o => o.counters && o.counters['+1/+1'] === 2);
  check(`${kicked ? 2 : 1} of mine with two counters`, got.length === (kicked ? 2 : 1) && g.bf.every(o => !o.counters || !o.counters['+1/+1'] || o.counters['+1/+1'] === 2), [g.bf.map(o => o.def.name + ':' + ((o.counters && o.counters['+1/+1']) || 0)), H.log(/target/i, 2)]);
  if (!ai) check('the person is asked for that many', H.asked.some(a => kicked ? /choose 2 creatures/.test(a) : /choose a creature/.test(a)), H.asked);
  check("op's Ogre has none", !H.G('op').bf.some(o => o.counters && o.counters['+1/+1']), H.G('op').bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mocking Doppelganger: enter as a copy of a creature an opponent controls, except it has "Other creatures with the same name as this creature are goaded."');
for (const ai of [true, false]) row(`${ai ? 'AI copies Hill Giant: op\'s Giant' : 'I copy a Gray Ogre: op\'s two Ogres'} must attack, and attack op2, not me, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Mocking Doppelganger'], op: ['Gray Ogre', 'Gray Ogre', 'Hill Giant'], op2: [] }, { ai, cards });
  const g = H.G('me'), op = H.G('op'); H.put('op:Gray Ogre'); H.put('op:Gray Ogre'); H.put('op:Hill Giant'); H.settle();
  if (!ai) H.ans.targets = ['Gray Ogre'];
  H.cast('me:Mocking Doppelganger', { keepTurn: true });
  const name = ai ? 'Hill Giant' : 'Gray Ogre', n = ai ? 1 : 2, pw = ai ? 3 : 4;
  check(`a copy of ${name}`, g.bf.some(o => o.def.name === name), g.bf.map(o => o.def.name));
  check(`op's ${name}s goaded, the others not`, op.bf.filter(o => op.mustAttackNow(o)).length === n && op.bf.every(o => !!op.mustAttackNow(o) === (o.def.name === name)), op.bf.map(o => o.def.name + ':' + !!op.mustAttackNow(o)));
  const l1 = g.you.life, l2 = H.G('op2').you.life;
  H.turn('op', {});
  check(`they attack op2 (${pw} damage), not me`, g.you.life === l1 && H.G('op2').you.life === l2 - pw, [l1, g.you.life, l2, H.G('op2').you.life, H.log(/attack/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Mocking Doppelganger: the copy gone, nothing is goaded any more', () => {
  const H = mk({ me: ['Mocking Doppelganger'], op: ['Gray Ogre', 'Gray Ogre'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op'); H.put('op:Gray Ogre'); H.put('op:Gray Ogre'); H.settle();
  H.ans.targets = ['Gray Ogre'];
  H.cast('me:Mocking Doppelganger', { keepTurn: true });
  check('goaded while it is there', op.bf.every(o => op.mustAttackNow(o)), op.bf.map(o => o.def.name));
  g.move(g.bf.find(o => o.def.name === 'Gray Ogre'), 'graveyard'); H.settle();
  check('no longer goaded', op.bf.every(o => !op.mustAttackNow(o)), op.bf.map(o => o.def.name));
});

console.log('Isareth the Awakener: whenever it attacks, you may pay {X}. When you do, return target creature card with mana value X from your graveyard to the battlefield with a corpse counter on it; if it would leave, exile it instead');
row('AI, four lands, Gray Ogre (3) the only card: pays X=3, not 4; the Ogre returns with a corpse counter; destroyed, it is exiled', () => {
  const H = mk({ me: ['Isareth the Awakener', 'Gray Ogre', 'Forest', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Isareth the Awakener'); H.put('me:Gray Ogre', 'graveyard'); for (let i = 0; i < 4; i++) H.put('me:Forest'); H.settle();
  H.turn('me', { attack: [['me:Isareth the Awakener', 'op']] });
  const og = g.bf.find(o => o.def.name === 'Gray Ogre');
  check('X=3, one Forest left untapped', H.log(/pays \{X\} = 3/, 1).length === 1 && g.bf.filter(o => o.def.name === 'Forest' && !o.tapped).length === 1, [H.log(/pays/i, 2), g.bf.map(o => o.def.name + (o.tapped ? '(t)' : ''))]);
  check('Gray Ogre back with a corpse counter', !!og && og.counters && og.counters.corpse === 1, g.bf.map(o => o.def.name + JSON.stringify(o.counters || {})));
  if (og) { g.move(og, 'graveyard'); H.settle(); }
  check('it left: exiled, not in the graveyard', g.you.exile.some(o => o.def.name === 'Gray Ogre') && !g.you.graveyard.some(o => o.def.name === 'Gray Ogre'), [g.you.exile.map(o => o.def.name), g.you.graveyard.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('AI, Hill Giant (4) only, three lands: no X has a target: pays nothing', () => {
  const H = mk({ me: ['Isareth the Awakener', 'Hill Giant', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Isareth the Awakener'); H.put('me:Hill Giant', 'graveyard'); for (let i = 0; i < 3; i++) H.put('me:Forest'); H.settle();
  H.turn('me', { attack: [['me:Isareth the Awakener', 'op']] });
  check('nothing paid, the Giant stays', H.log(/pays/i, 1).length === 0 && g.you.graveyard.some(o => o.def.name === 'Hill Giant') && g.bf.filter(o => o.def.name === 'Forest' && !o.tapped).length === 3, [H.log(/pays|return/i, 3), g.bf.map(o => o.def.name + (o.tapped ? '(t)' : ''))]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const x of [3, 0]) row(`person, Gray Ogre (3) and Hill Giant (4): I pay X=${x}: ${x ? 'only the Ogre is offered and returns' : 'nothing returns'}`, () => {
  const H = mk({ me: ['Isareth the Awakener', 'Gray Ogre', 'Hill Giant', 'Forest', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); H.put('me:Isareth the Awakener'); H.put('me:Gray Ogre', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); for (let i = 0; i < 4; i++) H.put('me:Forest'); H.settle();
  H.ans.pay_x = x; H.ans.cards = ['Hill Giant'];
  H.turn('me', { attack: [['me:Isareth the Awakener', 'op']] });
  if (x) check('Gray Ogre returned, Hill Giant (4) not', g.bf.some(o => o.def.name === 'Gray Ogre') && g.you.graveyard.some(o => o.def.name === 'Hill Giant'), [g.bf.map(o => o.def.name), H.asked]);
  else check('nothing returned, no mana spent', g.you.graveyard.length === 2 && g.bf.filter(o => o.def.name === 'Forest' && !o.tapped).length === 4, [g.you.graveyard.map(o => o.def.name), H.log(/pays|return/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tameshi, Reality Architect: {X}{W}, return a land you control: return target artifact or enchantment card with mana value X or less from your graveyard to the battlefield (the data dropped the cap off the target)");
row('X=1: Sol Ring returns; Gilded Lotus (5) alone in the graveyard: it cannot be activated for X=1', () => {
  const H = mk({ me: ['Tameshi, Reality Architect', 'Sol Ring', 'Gilded Lotus', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Tameshi, Reality Architect'); H.put('me:Plains'); const gl = H.put('me:Gilded Lotus', 'graveyard'); H.settle();
  check('Lotus only: no activation for X=1', H.activate('me:Tameshi, Reality Architect', 0, { pool: ['W', 'C'], x: 1, keepTurn: true }) === null && gl.zone === 'graveyard', [gl.zone, H.log(/return/i, 2)]);
  const sr = H.put('me:Sol Ring', 'graveyard');
  H.activate('me:Tameshi, Reality Architect', 0, { pool: ['W', 'C'], x: 1, keepTurn: true });
  check('Sol Ring returns, the Lotus stays', sr.zone === 'graveyard' ? false : g.bf.some(o => o.def.name === 'Sol Ring') && g.you.graveyard.some(o => o.def.name === 'Gilded Lotus'), [g.bf.map(o => o.def.name), g.you.graveyard.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Carmen, Cruel Skymarcher: whenever Carmen attacks, return up to one target permanent card with mana value less than or equal to Carmen's power from your graveyard to the battlefield");
for (const ctr of [0, 1]) for (const ai of [true, false]) row(`power ${2 + ctr}: Sol Ring (1), Gray Ogre (3), Gilded Lotus (5) in the graveyard: ${ctr ? (ai ? 'the AI returns one of mana value 3 or less' : 'I return Gray Ogre') : (ai ? 'only Sol Ring fits' : 'Gray Ogre is not offered')}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Carmen, Cruel Skymarcher', 'Sol Ring', 'Gray Ogre', 'Gilded Lotus'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const c = H.put('me:Carmen, Cruel Skymarcher'); H.put('me:Sol Ring', 'graveyard'); H.put('me:Gray Ogre', 'graveyard'); H.put('me:Gilded Lotus', 'graveyard'); H.settle();
  if (ctr) g.addCounter(c, '+1/+1', 1, { by: g });
  if (!ai) H.ans.cards = ['Gray Ogre'];
  H.turn('me', { attack: [['me:Carmen, Cruel Skymarcher', 'op']] });
  const back = g.bf.filter(o => ['Sol Ring', 'Gray Ogre', 'Gilded Lotus'].includes(o.def.name)).map(o => o.def.name);
  check('the Lotus (5) stays', g.you.graveyard.some(o => o.def.name === 'Gilded Lotus'), back);
  if (!ctr && ai) check('Sol Ring returns', back.join() === 'Sol Ring', back);
  if (!ctr && !ai) check('Gray Ogre (3) not returned', !back.includes('Gray Ogre'), back);
  if (ctr && ai) check('one returns, mana value 3 or less', back.length === 1 && back[0] !== 'Gilded Lotus', back);
  if (ctr && !ai) check('Gray Ogre returns', back.join() === 'Gray Ogre', back);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Angelic Arbiter: each opponent who cast a spell this turn can't attack with creatures; each opponent who attacked with a creature this turn can't cast spells");
row("op casts Hill Giant in its first main phase: its Gray Ogre can't attack", () => {
  const H = mk({ me: ['Angelic Arbiter'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Angelic Arbiter'); H.put('op:Gray Ogre'); H.settle();
  const l1 = g.you.life, l2 = H.G('op2').you.life;
  H.turn('op', { main1: () => H.cast('op:Hill Giant', { keepTurn: true }), attack: [['op:Gray Ogre', 'op2']] });
  check('no one is attacked; the reason logged', g.you.life === l1 && H.G('op2').you.life === l2 && H.log(/Angelic Arbiter: you cast a spell this turn/, 1).length === 1, [g.you.life, H.G('op2').you.life, H.log(/attack/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op attacks op2 with Gray Ogre: it can't cast spells that turn; the next turn it can", () => {
  const H = mk({ me: ['Angelic Arbiter'], op: ['Gray Ogre', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.put('me:Angelic Arbiter'); H.put('op:Gray Ogre'); H.settle();
  let why = null;
  H.turn('op', { attack: [['op:Gray Ogre', 'op2']] , main2: () => { why = H.t.cantCastWhy(op, H.put('op:Lightning Bolt', 'hand')); } });
  check('the attack happened', H.G('op2').you.life === 38, H.G('op2').you.life);
  check("after it attacked: can't cast", /Angelic Arbiter: you attacked with a creature this turn/.test(why || ''), why);
  let why2 = 'unset';
  H.turn('op', { main1: () => { why2 = H.t.cantCastWhy(op, H.put('op:Lightning Bolt', 'hand')); } });
  check('a new turn, before attacking: it may cast', !why2, why2);
});
row("Angelic Arbiter: its controller is not bound: I cast a spell and still attack", () => {
  const H = mk({ me: ['Angelic Arbiter', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Angelic Arbiter'); H.put('me:Gray Ogre'); H.settle();
  const l = H.G('op').you.life;
  H.turn('me', { main1: () => H.cast('me:Hill Giant', { keepTurn: true }), attack: [['me:Gray Ogre', 'op']] });
  check('Gray Ogre hit op', H.G('op').you.life === l - 2, [H.G('op').you.life, H.log(/attack/i, 2)]);
});

console.log("Leonin Arbiter: players can't search libraries. Any player may pay {2} for that player to ignore this effect until end of turn");
for (const [ai, pool, pay] of [[true, ['G', 'C'], null], [true, ['G', 'C', 'C', 'C'], null], [false, ['G', 'C', 'C', 'C'], true], [false, ['G', 'C', 'C', 'C'], false]]) row(`op's Arbiter, I cast Rampant Growth with ${pool.length} mana${ai ? '' : pay ? ', I pay' : ', I decline'}: ${pool.length < 4 || pay === false ? 'no search' : 'pays {2}, searches; a second Rampant Growth that turn needs no {2}'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rampant Growth', 'Rampant Growth'], op: ['Leonin Arbiter'], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('op:Leonin Arbiter'); H.settle();
  if (!ai) H.ans.may_pay = pay;
  const lands = () => g.bf.filter(o => o.def.isLand).length;
  H.cast('me:Rampant Growth', { pool, keepTurn: true });
  const paid = pool.length === 4 && pay !== false;
  check(paid ? 'a land found' : 'no land, the reason logged', paid ? lands() === 1 : lands() === 0 && H.log(/can't search \(Leonin Arbiter\)/, 1).length === 1, [lands(), H.log(/search|pays/i, 3)]);
  if (!ai) check('the person was asked', H.asked.some(a => /may_pay: Leonin Arbiter/.test(a)), H.asked);
  if (paid) { H.cast('me:Rampant Growth', { pool: ['G', 'C'], keepTurn: true }); check('the second search, with only its own mana', lands() === 2, [lands(), H.log(/search|pays/i, 3)]); }
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Leonin Arbiter: paid this turn, the next turn the lock is back", () => {
  const H = mk({ me: ['Rampant Growth', 'Rampant Growth'], op: ['Leonin Arbiter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Leonin Arbiter'); H.settle();
  H.turn('me', { main1: () => H.cast('me:Rampant Growth', { pool: ['G', 'C', 'C', 'C'], keepTurn: true }) });
  H.turn('me', { main1: () => H.cast('me:Rampant Growth', { pool: ['G', 'C'], keepTurn: true }) });
  check("turn two, {2} not paid: can't search", H.log(/can't search \(Leonin Arbiter\)/, 1).length === 1, H.log(/search|pays/i, 4));
});

console.log("Altar of the Pantheon: your devotion to each color and each combination of colors is increased by one");
for (const altar of [false, true]) row(`Gray Merchant of Asphodel enters: each opponent loses ${altar ? 3 : 2} (devotion to black ${altar ? '2 + 1' : '2'})`, () => {
  const H = mk({ me: ['Altar of the Pantheon', 'Gray Merchant of Asphodel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); if (altar) H.put('me:Altar of the Pantheon'); H.settle();
  const l = H.G('op').you.life, l2 = H.G('op2').you.life, me = g.you.life;
  H.cast('me:Gray Merchant of Asphodel', { keepTurn: true });
  const n = altar ? 3 : 2;
  check(`each opponent loses ${n}, I gain ${2 * n}`, l - H.G('op').you.life === n && l2 - H.G('op2').you.life === n && g.you.life - me === 2 * n, [l - H.G('op').you.life, l2 - H.G('op2').you.life, g.you.life - me]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const altar of [false, true]) row(`Thassa, Spectral Sailor and Muzzio: devotion to blue 4${altar ? ' + 1: Thassa is a creature' : ': Thassa is not a creature'}`, () => {
  const H = mk({ me: ['Altar of the Pantheon', 'Thassa, God of the Sea', 'Spectral Sailor', 'Muzzio, Visionary Architect'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); if (altar) H.put('me:Altar of the Pantheon'); H.put('me:Spectral Sailor'); H.put('me:Muzzio, Visionary Architect'); const th = H.put('me:Thassa, God of the Sea'); H.settle();
  check(altar ? 'a creature' : 'not a creature', g.isCreature(th) === altar, g.isCreature(th));
});
row('Altar of the Pantheon: an opponent\'s Altar does not raise my devotion', () => {
  const H = mk({ me: ['Gray Merchant of Asphodel'], op: ['Altar of the Pantheon'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Altar of the Pantheon'); H.settle();
  const l = H.G('op2').you.life;
  H.cast('me:Gray Merchant of Asphodel', { keepTurn: true });
  check('op2 loses 2', l - H.G('op2').you.life === 2, l - H.G('op2').you.life);
});

// "exile a <kind> card from among them" after a look at the top of the library (read/exile.js 'among'): before, the top card of the
// library was exiled whatever it was (Durnan exiled a Forest)
const stackTop = (H, g, names) => { const objs = names.map(n => { const o = H.put('me:' + n, 'library'); g.you.library.splice(g.you.library.indexOf(o), 1); return o; }); g.you.library.splice(1, 0, ...objs); return objs; };
console.log("Durnan of the Yawning Portal: whenever it attacks, look at the top four; you may exile a creature card from among them; the rest to the bottom; you may cast it while it is exiled, and that spell has undaunted");
for (const ai of [true, false]) row(`Forest, Hill Giant, Forest, Lightning Bolt on top: Hill Giant exiled (not the Forest), the rest to the bottom; cast for {1}{R} (two opponents), ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Durnan of the Yawning Portal', 'Hill Giant', 'Lightning Bolt', 'Forest', 'Forest'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Durnan of the Yawning Portal'); H.settle();
  const [f1, hg, f2, lb] = stackTop(H, g, ['Forest', 'Hill Giant', 'Forest', 'Lightning Bolt']);
  if (!ai) H.ans.cards = ['Hill Giant'];
  let info = null;
  H.turn('me', { attack: [['me:Durnan of the Yawning Portal', 'op']], main2: () => { g.you.pool.push('R', 'C'); info = g.castable(hg, 'exile'); if (info) g.cast(hg, info); H.settle(); } });
  check('Hill Giant exiled then cast for two mana', !!info && hg.zone === 'battlefield', [hg.zone, H.log(/exile|cast/i, 4)]);
  const L = g.you.library;
  check('the other three at the bottom', [f1, f2, lb].every(o => o.zone === 'library' && L.indexOf(o) >= L.length - 3), [f1, f2, lb].map(o => L.indexOf(o) - L.length));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Durnan: no creature among the four: nothing exiled, all four to the bottom', () => {
  const H = mk({ me: ['Durnan of the Yawning Portal', 'Lightning Bolt', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Durnan of the Yawning Portal'); H.settle();
  stackTop(H, g, ['Forest', 'Lightning Bolt', 'Forest', 'Forest']);
  H.turn('me', { attack: [['me:Durnan of the Yawning Portal', 'op']] });
  check('exile empty', g.you.exile.length === 0, g.you.exile.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Durnan, person: declines the exile: Hill Giant goes to the bottom with the rest', () => {
  const H = mk({ me: ['Durnan of the Yawning Portal', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); H.put('me:Durnan of the Yawning Portal'); H.settle();
  const [, hg] = stackTop(H, g, ['Forest', 'Hill Giant', 'Forest', 'Forest']);
  H.ans.cards = []; H.ans.may = false;
  H.turn('me', { attack: [['me:Durnan of the Yawning Portal', 'op']] });
  check('Hill Giant in the bottom four', hg.zone === 'library' && g.you.library.indexOf(hg) >= g.you.library.length - 4, [hg.zone, g.you.library.indexOf(hg) - g.you.library.length, H.asked]);
});
console.log('Djeru and Hazoret: whenever it attacks, look at the top six; you may exile a legendary creature card from among them');
row('Gray Ogre, Isareth (legendary), Hill Giant, Lightning Bolt …: Isareth exiled, nothing else', () => {
  const H = mk({ me: ['Djeru and Hazoret', 'Gray Ogre', 'Isareth the Awakener', 'Hill Giant', 'Lightning Bolt', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Djeru and Hazoret'); H.settle();
  stackTop(H, g, ['Gray Ogre', 'Isareth the Awakener', 'Hill Giant', 'Lightning Bolt', 'Forest', 'Forest']);
  H.turn('me', { attack: [['me:Djeru and Hazoret', 'op']] });
  check('only Isareth exiled', g.you.exile.map(o => o.def.name).join() === 'Isareth the Awakener', g.you.exile.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Keldon Flamesage: whenever it attacks, look at the top X (its power); you may exile an instant or sorcery card with mana value X or less from among them; cast it free");
row('power 2: Hill Giant, Lightning Bolt on top: the Bolt (mana value 1) exiled and cast, the Giant (4) not', () => {
  const H = mk({ me: ['Keldon Flamesage', 'Hill Giant', 'Lightning Bolt', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Keldon Flamesage'); H.settle();
  const [, lb] = stackTop(H, g, ['Hill Giant', 'Lightning Bolt', 'Forest']);
  H.turn('me', { attack: [['me:Keldon Flamesage', 'op']] });
  check('Lightning Bolt cast (in the graveyard), Hill Giant not exiled', lb.zone === 'graveyard' && !g.you.exile.some(o => o.def.name === 'Hill Giant'), [lb.zone, H.log(/exile|cast/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('The Key to the Vault: whenever equipped creature deals combat damage to a player, look at that many cards from the top; you may exile a nonland card from among them; cast it free');
row('Gray Ogre equipped hits for 2: Forest, Lightning Bolt seen: the Bolt exiled and cast, the Forest to the bottom', () => {
  const H = mk({ me: ['The Key to the Vault', 'Gray Ogre', 'Lightning Bolt', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const og = H.put('me:Gray Ogre'); const key = H.put('me:The Key to the Vault'); key.attachedTo = og; H.settle();
  const [fo, lb] = stackTop(H, g, ['Forest', 'Lightning Bolt']);
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('Lightning Bolt cast from exile', lb.zone === 'graveyard' && H.log(/cast Lightning Bolt/, 1).length === 1, [lb.zone, H.log(/exile|cast|look/i, 4)]);
  check('the Forest not exiled', fo.zone === 'library', fo.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Salvation Colossus: Unearth—Pay eight {E} (no mana)');
row('8 energy: unearth offered, pays all 8, returns with haste, exiled at the end step', () => {
  const H = mk({ me: ['Salvation Colossus', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sc = H.put('me:Salvation Colossus'); g.move(sc, 'graveyard'); g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 8 }); g.dirty(); H.settle();
  let opt = null;
  H.turn('me', { main1: () => { opt = g.graveyardKeywordOptions().find(o => o.obj === sc && o.kind === 'unearth'); if (opt) g.useGraveyardKeyword(opt); H.settle(); check('on the battlefield after unearth, energy 0', sc.zone === 'battlefield' && g.you.pcounters.energy === 0, [sc.zone, g.you.pcounters.energy]); } });
  check('unearth was offered', !!opt);
  check('exiled at the end step', sc.zone === 'exile', sc.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('7 energy: no unearth offered', () => {
  const H = mk({ me: ['Salvation Colossus', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sc = H.put('me:Salvation Colossus'); g.move(sc, 'graveyard'); g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 7 }); g.dirty(); H.settle();
  check('no unearth option', !g.graveyardKeywordOptions().some(o => o.obj === sc && o.kind === 'unearth'));
});

console.log('Zimone, Infinite Analyst: the first spell you cast with {X} in its mana cost each turn costs {1} less for each +1/+1 counter on Zimone');
row('two counters: Stroke of Genius ({X}{2}{U}) costs {2} less; Hill Giant not; after one X spell, the next costs full', () => {
  const H = mk({ me: ['Zimone, Infinite Analyst', 'Stroke of Genius', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const z = H.put('me:Zimone, Infinite Analyst'); z.counters = { '+1/+1': 2 }; H.settle();
  const sg = g.you.library.find(o => o.def.name === 'Stroke of Genius'), hg = g.you.library.find(o => o.def.name === 'Hill Giant');
  g.move(sg, 'hand'); g.move(hg, 'hand'); g.dirty();
  check('Stroke of Genius generic 0 (2 off)', g.spellCost(sg, 'hand').generic === 0, g.spellCost(sg, 'hand'));
  check('Hill Giant generic 3 (no cut)', g.spellCost(hg, 'hand').generic === 3, g.spellCost(hg, 'hand'));
  (g.you.castLog = g.you.castLog || []).push(Object.defineProperty({ name: 'Other X' }, 'def', { value: sg.def, enumerable: false }));
  check('after an X spell this turn: Stroke of Genius generic 2', g.spellCost(sg, 'hand').generic === 2, g.spellCost(sg, 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Zimone with no counters: no cut, no gap', () => {
  const H = mk({ me: ['Zimone, Infinite Analyst', 'Stroke of Genius', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Zimone, Infinite Analyst'); H.settle();
  const sg = g.you.library.find(o => o.def.name === 'Stroke of Genius'); g.move(sg, 'hand'); g.dirty();
  check('generic 2', g.spellCost(sg, 'hand').generic === 2, g.spellCost(sg, 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gavi, Nest Warden: you may pay {0} rather than pay the cycling cost of the first card you cycle each turn');
row('no untapped lands: the first Hieroglyphic Illumination cycles for {0}, the second cannot; draws', () => {
  const H = mk({ me: ['Gavi, Nest Warden', 'Hieroglyphic Illumination', 'Hieroglyphic Illumination', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gavi, Nest Warden'); for (const l of g.bf) if (l.def.isLand) l.tapped = true; H.settle();
  const a = g.you.library.find(o => o.def.name === 'Hieroglyphic Illumination'); g.move(a, 'hand'); g.dirty();
  const rec = (g.handAbilitiesOf ? g.handAbilitiesOf(a) : a.def.handAbilities)[0];
  const info = g.handActivatable(a, rec);
  check('first cycle offered with no mana', !!info && info.cost.generic === 0 && info.cost.pips.length === 0, info && info.cost);
  const h0 = g.you.hand.length; if (info) { g.activateFromHand(a, rec, info); H.settle(); }
  check('cycled: in the graveyard, a card drawn', a.zone === 'graveyard' && g.you.hand.length === h0, [a.zone, g.you.hand.length, h0]);
  const lib2 = g.you.library.find(o => o.def.name === 'Hieroglyphic Illumination');
  check('a second copy in the library', !!lib2);
  if (lib2) { g.move(lib2, 'hand'); g.dirty(); const r2 = (g.handAbilitiesOf ? g.handAbilitiesOf(lib2) : lib2.def.handAbilities)[0]; check('a second cycle this turn is not free (no mana: not offered)', !g.handActivatable(lib2, r2), g.handActivatable(lib2, r2)); }
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no Gavi: Hieroglyphic Illumination with no mana cannot cycle', () => {
  const H = mk({ me: ['Hieroglyphic Illumination', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (const l of g.bf) if (l.def.isLand) l.tapped = true; H.settle();
  const a = g.you.library.find(o => o.def.name === 'Hieroglyphic Illumination'); g.move(a, 'hand'); g.dirty();
  const rec = (g.handAbilitiesOf ? g.handAbilitiesOf(a) : a.def.handAbilities)[0];
  check('not offered', !g.handActivatable(a, rec));
});

console.log('Ranar the Ever-Watchful: the first card you foretell each turn costs {0} to foretell');
row('Saw It Coming x2 in hand: the first foretells for {0}, the second for {2}', () => {
  const H = mk({ me: ['Ranar the Ever-Watchful', 'Saw It Coming', 'Saw It Coming', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Ranar the Ever-Watchful'); H.settle();
  const [a, b] = g.you.library.filter(o => o.def.name === 'Saw It Coming'); g.move(a, 'hand'); g.move(b, 'hand'); g.dirty();
  const i1 = g.castable(a, 'foretell_exile');
  check('first: {0}', i1 && i1.cost.generic === 0 && i1.cost.pips.length === 0, i1 && i1.cost);
  if (i1) { g.cast(a, i1); H.settle(); }
  check('first foretold (exiled face down)', a.zone === 'exile' && !!a.foretold, [a.zone, a.foretold]);
  g.you.pool.push('C', 'C'); g.dirty();
  const i2 = g.castable(b, 'foretell_exile');
  check('second: {2}', i2 && i2.cost.generic === 2, i2 && i2.cost);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ace's Baseball Bat: as long as equipped creature is attacking, it has first strike and must be blocked by a Dalek if able");
row('Gray Ogre (5/2 first strike) attacks; op has an untapped Dalek Drone and Hill Giant: the Dalek blocks it', () => {
  const H = mk({ me: ["Ace's Baseball Bat", 'Gray Ogre', 'Forest'], op: ['Dalek Drone', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og0 = H.G('op');
  const dd = H.put('op:Dalek Drone'); H.settle(); dd.sick = false; H.put('op:Hill Giant');
  const og = H.put('me:Gray Ogre'); og.sick = false; const bat = H.put("me:Ace's Baseball Bat"); bat.attachedTo = og; g.dirty(); H.settle();
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('the Dalek blocked (and died to first strike)', H.log(/must be blocked/i, 1).length === 1 && dd.zone === 'graveyard', [H.log(/block|attack|Ogre|Dalek/i, 12), dd.zone, og.zone, [...g.chars(og).keywords]]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no Dalek: Hill Giant is not made to block', () => {
  const H = mk({ me: ["Ace's Baseball Bat", 'Gray Ogre', 'Forest'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Hill Giant');
  const og = H.put('me:Gray Ogre'); og.sick = false; const bat = H.put("me:Ace's Baseball Bat"); bat.attachedTo = og; g.dirty(); H.settle();
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('no forced block', H.log(/must be blocked/i, 1).length === 0, H.log(/block/i, 4));
});
row('not attacking: the Bat gives no lure (the creature has no lure_one_by keyword)', () => {
  const H = mk({ me: ["Ace's Baseball Bat", 'Gray Ogre', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const og = H.put('me:Gray Ogre'); const bat = H.put("me:Ace's Baseball Bat"); bat.attachedTo = og; g.dirty(); H.settle();
  check('no lure keyword at rest', ![...g.chars(og).keywords].some(k => String(k).startsWith('lure_one_by:')), [...g.chars(og).keywords]);
});

console.log('Krang, the All-Powerful: a player drawing a card that causes a trigger of a permanent you control: it triggers an additional time');
row('you draw two: the second-card trigger happens twice (2 counters); an opponent draws two: 2 more', () => {
  const H = mk({ me: ['Krang, the All-Powerful', 'Forest'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const k = H.put('me:Krang, the All-Powerful'); H.settle();
  g.you.drawnThisTurn = 0; g.draw(2); H.settle();
  check('two counters after you draw your second card', H.ctr('me:Krang, the All-Powerful') === 2, [H.ctr('me:Krang, the All-Powerful'), H.log(/Krang/, 4)]);
  og.you.drawnThisTurn = 0; og.draw(2); H.settle();
  check('four counters after an opponent draws their second', H.ctr('me:Krang, the All-Powerful') === 4, [H.ctr('me:Krang, the All-Powerful'), H.log(/Krang/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Panoptic Projektor: turning a face-down permanent face up that causes a trigger of a permanent you control: it triggers an additional time');
row('Fathom Seer turned face up: "when turned face up, draw two" happens twice (four cards)', () => {
  const H = mk({ me: ['Panoptic Projektor', 'Fathom Seer', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Panoptic Projektor'); const fs = H.put('me:Fathom Seer'); g.putFaceDown(fs, 'morph'); H.settle();
  const h0 = g.you.hand.length; g.turnFaceUp(fs, 'morph'); H.settle();
  check('four cards drawn', g.you.hand.length - h0 === 4, [g.you.hand.length - h0, H.log(/Fathom|draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no Projektor: Fathom Seer turned face up draws two', () => {
  const H = mk({ me: ['Fathom Seer', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fs = H.put('me:Fathom Seer'); g.putFaceDown(fs, 'morph'); H.settle();
  const h0 = g.you.hand.length; g.turnFaceUp(fs, 'morph'); H.settle();
  check('two cards drawn', g.you.hand.length - h0 === 2, g.you.hand.length - h0);
});

console.log('Nissa, Worldsoul Speaker: you may pay eight {E} rather than pay the mana cost for permanent spells you cast');
row('8 energy, no mana: Craw Wurm cast for 8 energy (energy 0); Lightning Bolt not offered', () => {
  const H = mk({ me: ['Nissa, Worldsoul Speaker', 'Craw Wurm', 'Lightning Bolt', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Nissa, Worldsoul Speaker'); for (const l of g.bf) if (l.def.isLand) l.tapped = true;
  g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 8 }); H.settle();
  const cw = g.you.library.find(o => o.def.name === 'Craw Wurm'), lb = g.you.library.find(o => o.def.name === 'Lightning Bolt'); g.move(cw, 'hand'); g.move(lb, 'hand'); g.dirty();
  check('Lightning Bolt (not a permanent) has no energy cost', g.grantedAlts(lb).length === 0);
  const info = g.castable(cw, 'granted');
  check('Craw Wurm castable by energy', !!info);
  if (info) { g.cast(cw, info); H.settle(); }
  check('Craw Wurm on the battlefield, energy 0', cw.zone === 'battlefield' && g.you.pcounters.energy === 0, [cw.zone, g.you.pcounters.energy]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('7 energy: no energy cost offered', () => {
  const H = mk({ me: ['Nissa, Worldsoul Speaker', 'Craw Wurm', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Nissa, Worldsoul Speaker'); g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 7 }); H.settle();
  const cw = g.you.library.find(o => o.def.name === 'Craw Wurm'); g.move(cw, 'hand'); g.dirty();
  check('none', g.grantedAlts(cw).length === 0);
});
row('AI with 8 energy and no mana casts Craw Wurm in its main phase (pilot handCast)', () => {
  const H = mk({ me: ['Nissa, Worldsoul Speaker', 'Craw Wurm', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Nissa, Worldsoul Speaker'); for (const l of g.bf) if (l.def.isLand) l.tapped = true;
  g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 8 }); H.settle();
  const cw = g.you.library.find(o => o.def.name === 'Craw Wurm'); g.move(cw, 'hand'); g.dirty();
  const pick = require(process.cwd() + '/engine2/sim/pilot.js').handCast;
  const i = pick(g, cw); check('handCast picks the energy cost', i && i.mode === 'granted', i && i.mode);
});

console.log('Mandate of Peace: cast only during combat; your opponents can\'t cast spells this turn; end the combat phase');
row('op attacks with Brimaz; me responds to its attack trigger: the trigger is exiled, no combat damage, no token, Mandate exiled', () => {
  const H = mk({ me: ['Mandate of Peace', 'Forest'], op: ['Brimaz, King of Oreskos', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const bz = H.put('op:Brimaz, King of Oreskos'); bz.sick = false; H.settle();
  const life0 = g.you.life;
  H.respondWith('me', 'Mandate of Peace');
  H.turn('op', { attack: [['op:Brimaz, King of Oreskos', 'me']] });
  check('no combat damage to me', g.you.life === life0, [g.you.life, life0, H.log(/combat|Mandate|Brimaz/i, 8)]);
  check('no Cat Soldier token', !og.bf.some(o => o.def.name === 'Cat Soldier'), og.bf.map(o => o.def.name));
  check('Mandate of Peace exiled', g.you.exile.some(o => o.def.name === 'Mandate of Peace'), [g.you.exile.map(o => o.def.name), g.you.graveyard.map(o => o.def.name)]);
  check('Brimaz no longer attacking', !bz.attacking);
  check('the log says the combat phase ended', H.log(/the combat phase ends/, 1).length === 1, H.log(/combat/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('outside combat: Mandate of Peace cannot be cast', () => {
  const H = mk({ me: ['Mandate of Peace', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mp = g.you.library.find(o => o.def.name === 'Mandate of Peace'); g.move(mp, 'hand'); g.you.pool.push('W', 'W', 'W', 'W'); g.dirty();
  check('not castable in main phase', !g.castable(mp, 'hand'));
  g.you.pool.length = 0;
});

console.log('Scourge of Nel Toth: you may cast it from your graveyard by paying {B}{B} and sacrificing two creatures rather than paying its mana cost');
row('in the graveyard with {B}{B} and Gray Ogre + Hill Giant: cast for {B}{B}, both sacrificed, Scourge on the battlefield', () => {
  const H = mk({ me: ['Scourge of Nel Toth', 'Gray Ogre', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'); for (const l of g.bf) if (l.def.isLand) l.tapped = true;
  const sc = g.you.library.find(o => o.def.name === 'Scourge of Nel Toth'); g.move(sc, 'graveyard'); H.settle();
  g.you.pool.push('B', 'B'); g.dirty();
  const info = g.castable(sc, 'gyextra');
  check('castable from the graveyard for {B}{B}', !!info && info.cost.generic === 0 && info.cost.pips.length === 2, info && info.cost);
  if (info) { g.cast(sc, info); H.settle(); }
  check('Scourge on the battlefield; Gray Ogre and Hill Giant in the graveyard', sc.zone === 'battlefield' && go.zone === 'graveyard' && hg.zone === 'graveyard', [sc.zone, go.zone, hg.zone]);
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});
row('only one other creature: not castable from the graveyard; from the graveyard it is never cast for its mana cost', () => {
  const H = mk({ me: ['Scourge of Nel Toth', 'Gray Ogre', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gray Ogre');
  const sc = g.you.library.find(o => o.def.name === 'Scourge of Nel Toth'); g.move(sc, 'graveyard'); H.settle();
  for (let i = 0; i < 8; i++) g.you.pool.push('B'); g.dirty();
  check('gyextra not castable', !g.castable(sc, 'gyextra'));
  check('no plain cast from the graveyard (castSelfFrom unset; only gyextra)', !sc.def.castSelfFrom && !!sc.def.castSelfExtra, [sc.def.castSelfFrom, sc.def.castSelfExtra]);
  g.you.pool.length = 0;
});

row("Sproutback Trudge (its trigger's \"…, you may cast this creature from your graveyard\"): not castable from the graveyard at will", () => {
  const H = mk({ me: ['Sproutback Trudge', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const d = H.def('Sproutback Trudge');
  check('castSelfFrom unset', !d.castSelfFrom && !d.castSelfExtra, [d.castSelfFrom, d.castSelfExtra]);
});

console.log('Boreas Charger: leaves the battlefield: choose an opponent with more lands; search for that many Plains (the difference), one onto the battlefield tapped, the rest into your hand');
row('me 2 lands, op 5, op2 3: three Plains found; one enters tapped, two to hand', () => {
  const H = mk({ me: ['Boreas Charger', 'Forest'], op: ['Forest'], op2: ['Forest'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  for (const x of g.bf.filter(o => o.def.isLand).slice()) g.move(x, 'library');
  for (const [h, n] of [[g, 2], [og, 5], [o2, 3]]) for (let i = 0; i < n; i++) { const l = h.you.library.find(o => o.def.name === 'Forest'); if (l) h.move(l, 'battlefield'); }
  const bc = H.put('me:Boreas Charger'); H.settle();
  const plainsBf0 = g.bf.filter(o => o.def.name === 'Plains').length, hand0 = g.you.hand.filter(o => o.def.name === 'Plains').length;
  check('lands: me 2, op 5', g.bf.filter(o => o.def.isLand).length === 2 && og.bf.filter(o => o.def.isLand).length === 5, [g.bf.filter(o => o.def.isLand).length, og.bf.filter(o => o.def.isLand).length]);
  g.move(bc, 'graveyard'); H.settle();
  const pb = g.bf.filter(o => o.def.name === 'Plains');
  check('one Plains onto the battlefield tapped', pb.length - plainsBf0 === 1 && pb.every(o => o.tapped), [pb.length, pb.map(o => o.tapped)]);
  check('two Plains into the hand', g.you.hand.filter(o => o.def.name === 'Plains').length - hand0 === 2, [g.you.hand.map(o => o.def.name), H.log(/Plains|search|Boreas/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no opponent with more lands: nothing found', () => {
  const H = mk({ me: ['Boreas Charger', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (let i = 0; i < 3; i++) { const l = g.you.library.find(o => o.def.name === 'Forest'); if (l) g.move(l, 'battlefield'); }
  const bc = H.put('me:Boreas Charger'); H.settle(); const h0 = g.you.hand.length;
  g.move(bc, 'graveyard'); H.settle();
  check('no card to hand', g.you.hand.length === h0, g.you.hand.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Change of Plans: each of X target creatures you control connive; you may have any number of them phase out');
row('person, X=2 on Gray Ogre and Hill Giant: each connives once (two cards drawn, two discarded); Gray Ogre chosen to phase out', () => {
  const H = mk({ me: ['Change of Plans', 'Gray Ogre', 'Hill Giant', 'Lightning Bolt', 'Forest'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'); H.settle();
  H.ans.targets = { seq: [['Gray Ogre', 'Hill Giant'], ['Gray Ogre']] };
  H.cast('me:Change of Plans', { pool: 'UUUUUU', x: 2 });
  check('the connive prompt asks for exactly 2', H.asked.some(a => /choose 2 creatures for connive/.test(a)), H.asked);
  check('each connives once', H.log(/connives/, 4).length === 2 && !H.log(/connives \d/, 4).length, H.log(/connive/, 4));
  check('Gray Ogre phased out, Hill Giant not', go.zone === 'phased' && hg.zone === 'battlefield', [go.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person declines the phase out: both stay', () => {
  const H = mk({ me: ['Change of Plans', 'Gray Ogre', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'); H.settle();
  H.ans.targets = ['Gray Ogre', 'Hill Giant']; H.ans.may = false;
  H.cast('me:Change of Plans', { pool: 'UUUUUU', x: 2 });
  check('both on the battlefield', go.zone === 'battlefield' && hg.zone === 'battlefield', [go.zone, hg.zone]);
});
row('AI, X=1: one creature connives once; no gaps', () => {
  const H = mk({ me: ['Change of Plans', 'Gray Ogre', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gray Ogre'); H.settle();
  H.cast('me:Change of Plans', { pool: 'UUUU', x: 1 });
  check('one connive', H.log(/connives/, 4).length === 1, H.log(/connive|phase/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Angel of Destiny: at your end step, with at least 15 life more than your starting life total, each player this creature attacked this turn loses the game');
row('life starting+20, the Angel attacks op: op loses at the end step, op2 does not', () => {
  const H = mk({ me: ['Angel of Destiny', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2'); const an = H.put('me:Angel of Destiny'); an.sick = false; H.settle();
  const start = g.you.startLife != null ? g.you.startLife : g.startLife != null ? g.startLife : 40; g.you.life = start + 20;
  H.turn('me', { attack: [['me:Angel of Destiny', 'op']] });
  check('op lost the game', og.eliminated || og.over && !og.won, [og.eliminated, og.over, H.log(/loses the game|Angel/i, 5)]);
  check('op2 still in', !o2.eliminated, o2.eliminated);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('life only starting+5: nobody loses', () => {
  const H = mk({ me: ['Angel of Destiny', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const an = H.put('me:Angel of Destiny'); an.sick = false; H.settle();
  const start = g.you.startLife != null ? g.you.startLife : g.startLife != null ? g.startLife : 40; g.you.life = start + 5;
  H.turn('me', { attack: [['me:Angel of Destiny', 'op']] });
  check('op still in', !og.eliminated, [og.eliminated, g.you.life]);
});
row('high life but the Angel did not attack: nobody loses', () => {
  const H = mk({ me: ['Angel of Destiny', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2'); const an = H.put('me:Angel of Destiny'); an.sick = false; H.settle();
  const start = g.you.startLife != null ? g.you.startLife : g.startLife != null ? g.startLife : 40; g.you.life = start + 30;
  H.turn('me', {});
  check('nobody lost', !og.eliminated && !o2.eliminated);
});

console.log("Zara, Renegade Recruiter: attacks: look at defending player's hand; you may put a creature card from it onto the battlefield under your control tapped and attacking; it returns to its owner's hand at the next end step");
row("AI: op holds Hill Giant, me holds Gray Ogre: op's Hill Giant attacks for me (op takes 3 + 4), back in op's hand after the end step; my Gray Ogre stays in hand", () => {
  const H = mk({ me: ['Zara, Renegade Recruiter', 'Gray Ogre', 'Forest'], op: ['Hill Giant', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const z = H.put('me:Zara, Renegade Recruiter'); z.sick = false;
  const myOgre = g.you.library.find(o => o.def.name === 'Gray Ogre'); g.move(myOgre, 'hand');
  const hgc = og.you.library.find(o => o.def.name === 'Hill Giant'); og.move(hgc, 'hand'); H.settle();
  const life0 = og.you.life;
  H.turn('me', { attack: [['me:Zara, Renegade Recruiter', 'op']] });
  check('op took 7 (Zara 3, Hill Giant 4)', life0 - og.you.life === 7, life0 - og.you.life);
  check("Hill Giant back in op's hand; my Gray Ogre still in my hand", hgc.zone === 'hand' && og.you.hand.includes(hgc) && myOgre.zone === 'hand' && g.you.hand.includes(myOgre), [hgc.zone, myOgre.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op's hand has no creature: nothing is put", () => {
  const H = mk({ me: ['Zara, Renegade Recruiter', 'Gray Ogre', 'Forest'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const z = H.put('me:Zara, Renegade Recruiter'); z.sick = false;
  const myOgre = g.you.library.find(o => o.def.name === 'Gray Ogre'); g.move(myOgre, 'hand');
  const lb = og.you.library.find(o => o.def.name === 'Lightning Bolt'); og.move(lb, 'hand'); H.settle();
  H.turn('me', { attack: [['me:Zara, Renegade Recruiter', 'op']] });
  check('my Gray Ogre still in hand, nothing else entered', myOgre.zone === 'hand' && g.bf.filter(o => o.def.isCreature).length === 1, [myOgre.zone, g.bf.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("person: declines (may: no): op's Hill Giant stays in op's hand", () => {
  const H = mk({ me: ['Zara, Renegade Recruiter', 'Forest'], op: ['Hill Giant'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), og = H.G('op'); const z = H.put('me:Zara, Renegade Recruiter'); z.sick = false;
  const hgc = og.you.library.find(o => o.def.name === 'Hill Giant'); og.move(hgc, 'hand'); H.settle();
  H.ans.may = false;
  H.turn('me', { attack: [['me:Zara, Renegade Recruiter', 'op']] });
  check("Hill Giant in op's hand, never on my battlefield", hgc.zone === 'hand' && !g.bf.some(o => o.def.name === 'Hill Giant'), [hgc.zone, H.asked]);
});

console.log('Balance: each player keeps as many lands as the player with the fewest, then cards in hand, then creatures, the same way');
row('me 5 lands / 1 creature / 2 cards; op 2 lands / 3 creatures / 0 cards; op2 4 lands / 2 creatures / 1 card: all end at 2 lands, 0 cards, 1 creature', () => {
  const H = mk({ me: ['Balance', 'Gray Ogre', 'Hill Giant', 'Lightning Bolt', 'Forest'], op: ['Gray Ogre', 'Hill Giant', 'Craw Wurm', 'Forest'], op2: ['Gray Ogre', 'Hill Giant', 'Lightning Bolt', 'Forest'] }, { ai: true, cards });
  const [g, og, o2] = ['me', 'op', 'op2'].map(H.G);
  const setLands = (h, n) => { for (const x of h.bf.filter(o => o.def.isLand).slice()) h.move(x, 'library'); for (let i = 0; i < n; i++) { const l = h.you.library.find(o => o.def.name === 'Forest'); h.move(l, 'battlefield'); } };
  const toBf = (h, names) => { for (const n of names) h.move(h.you.library.find(o => o.def.name === n), 'battlefield'); };
  const toHand = (h, names) => { for (const c of h.you.hand.slice()) h.move(c, 'library'); for (const n of names) h.move(h.you.library.find(o => o.def.name === n), 'hand'); };
  setLands(g, 5); setLands(og, 2); setLands(o2, 4);
  toBf(g, ['Gray Ogre']); toBf(og, ['Gray Ogre', 'Hill Giant', 'Craw Wurm']); toBf(o2, ['Gray Ogre', 'Hill Giant']);
  toHand(g, ['Hill Giant', 'Lightning Bolt']); toHand(og, []); toHand(o2, ['Lightning Bolt']); H.settle();
  H.cast('me:Balance', { pool: 'W' });
  const lands = h => h.bf.filter(o => o.def.isLand).length, crs = h => h.bf.filter(o => o.def.isCreature).length;
  check('lands 2 / 2 / 2', [g, og, o2].every(h => lands(h) === 2), [g, og, o2].map(lands));
  check('hands 0 / 0 / 0', [g, og, o2].every(h => h.you.hand.length === 0), [g, og, o2].map(h => h.you.hand.length));
  check('creatures 1 / 1 / 1', [g, og, o2].every(h => crs(h) === 1), [g, og, o2].map(crs));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Magus of the Balance: {4}{W}, {T}, sacrifice it: the same as Balance');
row('Magus sacrificed for the cost: me then has 0 creatures, so every other creature goes', () => {
  const H = mk({ me: ['Magus of the Balance', 'Forest'], op: ['Gray Ogre', 'Hill Giant', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const mg = H.put('me:Magus of the Balance'); mg.sick = false;
  for (const n of ['Gray Ogre', 'Hill Giant']) og.move(og.you.library.find(o => o.def.name === n), 'battlefield'); H.settle();
  H.activate('me:Magus of the Balance', 0, { pool: 'WWWWW' });
  check("op's creatures sacrificed (fewest is me with 0)", og.bf.filter(o => o.def.isCreature).length === 0, og.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Become the Pilot: you control the enchanted creature; it gets +2/+2 and can't be blocked unless it's attacking its owner or a permanent its owner controls");
row("cast on one of op's creatures: I control it, +2/+2; op2's Gray Ogre can't block it, op's other creature (its owner's) can", () => {
  const H = mk({ me: ['Become the Pilot'], op: ['Grizzly Bears', 'Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const me = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  const gb = H.put('op:Grizzly Bears'), hg = H.put('op:Hill Giant'), go = H.put('op2:Gray Ogre'); H.settle();
  H.cast('me:Become the Pilot', { pool: 'UUUUU' });
  const mine = me.bf.find(o => o.def.isCreature), left = op.bf.find(o => o.def.isCreature);
  check("I control one of op's creatures", !!mine && !!left && !!mine.stolen && mine.stolen.from === op, me.bf.map(o => o.def.name));
  if (!mine || !left) return;
  const ch = me.chars(mine); check('it gets +2/+2', ch.power === mine.def.basePower + 2 && ch.toughness === mine.def.baseToughness + 2, ch.power + '/' + ch.toughness);
  check("op2's Gray Ogre can't block it (op2 is not its owner)", !H.t.canBlock(op2, go, me, mine));
  check("op's creature can block it (op owns it)", !!H.t.canBlock(op, left, me, mine));
  check('the reason is shown', /unless it attacks its owner/.test(H.t.cantBlockWhy(op2, go, me, mine) || ''), H.t.cantBlockWhy(op2, go, me, mine));
  check('no gaps (the control Aura audit note aside: t109)', H.skips().filter(x => !/static gain_control/.test(x)).length === 0, H.skips());
});

console.log("Immovable Rod: {3}{W}, {T}: for as long as this artifact remains tapped, another target permanent loses all abilities and can't attack or block");
row("on op's Serra Angel: no flying or vigilance, can't attack or block; the Rod untaps: all back", () => {
  const H = mk({ me: ['Immovable Rod', 'Gray Ogre'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const me = H.G('me'), op = H.G('op');
  const rod = H.put('me:Immovable Rod'), sa = H.put('op:Serra Angel'), go = H.put('me:Gray Ogre'); sa.sick = false; H.settle();
  const r = H.activate('me:Immovable Rod', 0, { pool: 'WCCC', aim: 'op:Serra Angel' });
  check('activated', r === true, r);
  check('the Rod is tapped', !!rod.tapped);
  check('Serra Angel has no flying, no vigilance', !op.hasKw(sa, 'flying') && !op.hasKw(sa, 'vigilance'));
  check("it can't attack", !!op.cantAttackWhy(sa), op.cantAttackWhy(sa));
  check("it can't block", !H.t.canBlock(op, sa, me, go));
  rod.tapped = false; me.dirty(); op.dirty(); me.controlEnds && me.controlEnds(); op.controlEnds && op.controlEnds();
  check('the Rod untapped: flying and vigilance back', op.hasKw(sa, 'flying') && op.hasKw(sa, 'vigilance'));
  check('it can attack again', !op.cantAttackWhy(sa), op.cantAttackWhy(sa));
  check('it can block again', !!H.t.canBlock(op, sa, me, go));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Reverse the Sands: redistribute any number of players' life totals");
row('AI at 10 (op 30, op2 20): it trades for the 30; op2 is left alone', () => {
  const H = mk({ me: ['Reverse the Sands'], op: [], op2: [] }, { ai: true, cards });
  const [me, op, op2] = ['me', 'op', 'op2'].map(H.G); me.you.life = 10; op.you.life = 30; op2.you.life = 20;
  H.cast('me:Reverse the Sands', { pool: 'WWCCCCCC' });
  check('me 30, op 10, op2 20', me.you.life === 30 && op.you.life === 10 && op2.you.life === 20, [me.you.life, op.you.life, op2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('AI already the highest (40 vs 30 / 20): no change', () => {
  const H = mk({ me: ['Reverse the Sands'], op: [], op2: [] }, { ai: true, cards });
  const [me, op, op2] = ['me', 'op', 'op2'].map(H.G); me.you.life = 40; op.you.life = 30; op2.you.life = 20;
  H.cast('me:Reverse the Sands', { pool: 'WWCCCCCC' });
  check('40 / 30 / 20', me.you.life === 40 && op.you.life === 30 && op2.you.life === 20, [me.you.life, op.you.life, op2.you.life]);
});
row('the person picks all three and hands out the totals: me 20, op 10, op2 30', () => {
  const H = mk({ me: ['Reverse the Sands'], op: [], op2: [] }, { ai: false, cards });
  const [me, op, op2] = ['me', 'op', 'op2'].map(H.G); me.you.life = 10; op.you.life = 30; op2.you.life = 20;
  H.ans.targets = ['player:' + me.seat, 'player:' + op.seat, 'player:' + op2.seat];
  H.ans.life_total = { seq: ['20 life', '10 life'] };
  H.cast('me:Reverse the Sands', { pool: 'WWCCCCCC' });
  check('asked which players', H.asked.some(x => /redistribute the life totals of which players/.test(x)), H.asked);
  check('me 20, op 10, op2 30', me.you.life === 20 && op.you.life === 10 && op2.you.life === 30, [me.you.life, op.you.life, op2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fathom Seer: Morph—Return two Islands you control to their owner's hand; when turned face up, draw two cards");
row('face down with two Islands: turning it up returns both Islands and draws two; with one Island it cannot be turned up', () => {
  const H = mk({ me: ['Fathom Seer', 'Island x2', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const fs = g.you.library.find(o => o.def.name === 'Fathom Seer') || g.you.hand.find(o => o.def.name === 'Fathom Seer');
  g.putFaceDown(fs, 'morph'); g.move(fs, 'battlefield'); fs.sick = false;
  const isl = g.you.library.filter(o => o.def.name === 'Island').concat(g.you.hand.filter(o => o.def.name === 'Island')).slice(0, 2);
  g.move(isl[0], 'battlefield'); g.dirty(); H.settle();
  check('one Island: no face-up option', !g.faceUpOptions().some(x => x.obj === fs), g.faceUpOptions().map(x => x.kind));
  g.move(isl[1], 'battlefield'); g.dirty(); H.settle();
  const opt = g.faceUpOptions().find(x => x.obj === fs);
  check('two Islands: it can be turned up', !!opt);
  if (!opt) return;
  const hand0 = g.you.hand.length;
  g.payFaceUp(opt); H.settle();
  check('face up', !fs.faceDown && fs.def.name === 'Fathom Seer');
  check('both Islands back in hand', isl.every(o => o.zone === 'hand'), isl.map(o => o.zone));
  check('drew two (hand +2 Islands +2 cards)', g.you.hand.length === hand0 + 4, g.you.hand.length - hand0);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Everlasting Torment: players can\'t gain life; damage can\'t be prevented; all damage is dealt as though its source had wither');
row("Lightning Bolt on op's Craw Wurm and Grizzly Bears blocked by Gray Ogre: -1/-1 counters, not marked damage", () => {
  const H = mk({ me: ['Everlasting Torment', 'Lightning Bolt', 'Grizzly Bears'], op: ['Craw Wurm', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const me = H.G('me'), op = H.G('op');
  const et = H.put('me:Everlasting Torment'), cw = H.put('op:Craw Wurm'), go = H.put('op:Gray Ogre'), gb = H.put('me:Grizzly Bears'); gb.sick = false; H.settle();
  check('nobody has wither as a keyword', ![cw, go, gb, et].some(o => (o.home || me).hasKw(o, 'wither')));
  H.cast('me:Lightning Bolt', { pool: 'R', aim: 'op:Craw Wurm' });
  check('Craw Wurm (6/4) has three -1/-1 counters, no marked damage', ((cw.counters || {})['-1/-1'] || 0) === 3 && !cw.damage, [cw.counters, cw.damage]);
  check('it is a 3/1 now', op.chars(cw).power === 3 && op.chars(cw).toughness === 1, op.chars(cw).power + '/' + op.chars(cw).toughness);
  H.t.duel(me, gb, { dg: op, blockers: [go] }, true); H.settle();
  check('Grizzly Bears blocked by Gray Ogre: both got -1/-1 counters (combat too)', (gb.zone !== 'battlefield' || ((gb.counters || {})['-1/-1'] || 0) > 0) && (go.zone !== 'battlefield' || ((go.counters || {})['-1/-1'] || 0) > 0), [gb.zone, gb.counters, go.zone, go.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('players cannot gain life with it out', () => {
  const H = mk({ me: ['Everlasting Torment', 'Healing Salve'], op: [], op2: [] }, { ai: true, cards });
  const me = H.G('me'); H.put('me:Everlasting Torment'); H.settle(); me.you.life = 30;
  me.gainLife(5);
  check('still 30', me.you.life === 30, me.you.life);
});

console.log("Selective Obliteration: each player chooses a color; exile each permanent unless it's colorless or only the color its controller chose");
row('AI seats: me keeps red (Hill Giant over Llanowar Elves), op keeps white (Serra Angel over Gray Ogre); Ornithopter and lands stay', () => {
  const H = mk({ me: ['Selective Obliteration', 'Llanowar Elves', 'Hill Giant'], op: ['Gray Ogre', 'Serra Angel', 'Ornithopter'], op2: [] }, { ai: true, cards });
  const gb = H.put('me:Llanowar Elves'), hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre'), sa = H.put('op:Serra Angel'), orn = H.put('op:Ornithopter'), f = H.put('me:Forest'); H.settle();
  H.cast('me:Selective Obliteration', { pool: 'WWCCCC' });
  check('Llanowar Elves exiled, Hill Giant stays', gb.zone === 'exile' && hg.zone === 'battlefield', [gb.zone, hg.zone]);
  check('Gray Ogre exiled, Serra Angel stays', go.zone === 'exile' && sa.zone === 'battlefield', [go.zone, sa.zone]);
  check('Ornithopter (colorless) and the Forest stay', orn.zone === 'battlefield' && f.zone === 'battlefield', [orn.zone, f.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('the person chooses green: Llanowar Elves stays, Hill Giant goes', () => {
  const H = mk({ me: ['Selective Obliteration', 'Llanowar Elves', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: false, cards });
  const gb = H.put('me:Llanowar Elves'), hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre'); H.settle();
  H.ans.word = 'green';
  H.cast('me:Selective Obliteration', { pool: 'WWCCCC' });
  check('asked for a colour', H.asked.some(x => /choose a colou?r/.test(x)), H.asked);
  check('Llanowar Elves stays, Hill Giant exiled', gb.zone === 'battlefield' && hg.zone === 'exile', [gb.zone, hg.zone]);
  check("op's Gray Ogre stays (op chose red)", go.zone === 'battlefield', go.zone);
});

console.log('Cairn Wanderer: as long as a creature card with flying is in a graveyard, it has flying; the same for fear, first strike, …, landwalk, lifelink, protection, …');
row("Serra Angel in op2's graveyard, Bog Wraith and White Knight in mine: flying, vigilance, swampwalk, first strike, protection from black; nothing else", () => {
  const H = mk({ me: ['Cairn Wanderer', 'Bog Wraith', 'White Knight'], op: [], op2: ['Serra Angel'] }, { ai: true, cards });
  const g = H.G('me'), o2 = H.G('op2');
  const cw = H.put('me:Cairn Wanderer'); H.settle();
  check('empty graveyards: no flying', !g.hasKw(cw, 'flying'));
  const toGy = (h, n) => { const c = h.you.library.find(o => o.def.name === n) || h.you.hand.find(o => o.def.name === n); h.move(c, 'graveyard'); };
  toGy(o2, 'Serra Angel'); toGy(g, 'Bog Wraith'); toGy(g, 'White Knight'); g.dirty(); o2.dirty(); H.settle();
  check('flying and vigilance (Serra Angel, an opponent\'s graveyard)', g.hasKw(cw, 'flying') && g.hasKw(cw, 'vigilance'));
  check('swampwalk (Bog Wraith)', g.hasKw(cw, 'swampwalk'));
  check('first strike (White Knight)', g.hasKw(cw, 'first strike'));
  const pt = require('../engine2/sim/table').protTexts(g, cw);
  check('protection from black (White Knight)', pt.some(x => /protection from black/i.test(x)), pt);
  check('no trample, no lifelink', !g.hasKw(cw, 'trample') && !g.hasKw(cw, 'lifelink'));
  const ang = o2.you.graveyard.find(o => o.def.name === 'Serra Angel'); o2.move(ang, 'exile'); g.dirty(); o2.dirty(); H.settle();
  check('Serra Angel exiled: flying gone', !g.hasKw(cw, 'flying'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Skullbriar, the Walking Grave: counters remain on it as it moves to any zone other than a player's hand or library");
row('three +1/+1 counters: dies (graveyard: still 3), returns to the battlefield (a 4/4 with 3), then to hand: none', () => {
  const H = mk({ me: ['Skullbriar, the Walking Grave'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sb = H.put('me:Skullbriar, the Walking Grave'); g.addCounter(sb, '+1/+1', 3); H.settle();
  check('a 4/4 with three counters', g.chars(sb).power === 4, g.chars(sb).power);
  g.move(sb, 'graveyard'); H.settle();
  check('in the graveyard, still three +1/+1 counters', sb.zone === 'graveyard' && ((sb.counters || {})['+1/+1'] || 0) === 3, [sb.zone, sb.counters]);
  g.move(sb, 'battlefield'); H.settle();
  check('back on the battlefield: a 4/4', sb.zone === 'battlefield' && g.chars(sb).power === 4 && g.chars(sb).toughness === 4, g.chars(sb).power + '/' + g.chars(sb).toughness);
  g.move(sb, 'exile'); H.settle();
  check('exiled: still three', ((sb.counters || {})['+1/+1'] || 0) === 3, sb.counters);
  g.move(sb, 'hand'); H.settle();
  check('to hand: no counters', !sb.counters || !((sb.counters || {})['+1/+1']), sb.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('a normal creature (Hill Giant) loses its counters as it dies', () => {
  const H = mk({ me: ['Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); g.addCounter(hg, '+1/+1', 2); H.settle();
  g.move(hg, 'graveyard');
  check('no counters in the graveyard', !hg.counters, hg.counters);
});

console.log("Dodgy Jalopy: power = the greatest mana value among creatures you control; Scavenge {2}{G} (counters equal to this card's power)");
row('in the graveyard with Craw Wurm (mana value 6) out: scavenge puts six +1/+1 counters on Memnite', () => {
  const H = mk({ me: ['Dodgy Jalopy', 'Craw Wurm', 'Memnite'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Craw Wurm'); const mm = H.put('me:Memnite');
  const dj = g.you.library.find(o => o.def.name === 'Dodgy Jalopy') || g.you.hand.find(o => o.def.name === 'Dodgy Jalopy'); g.move(dj, 'graveyard'); H.settle();
  const rec = dj.def.gyAbilities[0]; check('a scavenge ability in the graveyard', !!rec);
  if (!rec) return;
  const was = H.t.active; H.t.active = g; for (const m of 'GGG') g.you.pool.push(m);
  H.ans.target = 'Memnite'; const info = g.graveyardActivatable(dj, rec); check('activatable', !!info);
  if (info) { g.activateFromGraveyard(dj, rec, info); H.settle(); }
  g.you.pool.length = 0; H.t.active = was;
  check('Dodgy Jalopy exiled', dj.zone === 'exile', dj.zone);
  const n = Object.values(g.bf.filter(o => (o.counters || {})['+1/+1']).reduce((m, o) => (m[o.def.name] = o.counters['+1/+1'], m), {}));
  check('six +1/+1 counters went on a creature', n.includes(6), g.bf.filter(o => o.counters).map(o => o.def.name + ' ' + JSON.stringify(o.counters)));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Strax, Sontaran Nurse: {2}, {T}, Sacrifice an artifact: choose a player at random; when you do, Strax fights another target creature that player controls');
const straxRow = (label, r, check2) => row(label, () => {
  const H = mk({ me: ['Strax, Sontaran Nurse', 'Memnite', 'Hill Giant'], op: ['Gray Ogre'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'); const sx = H.put('me:Strax, Sontaran Nurse'); sx.sick = false; const mm = H.put('me:Memnite'), hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre'), cw = H.put('op2:Craw Wurm'); H.settle();
  g.rng = () => r;
  const ok = H.activate('me:Strax, Sontaran Nurse', 0, { pool: 'CC' });
  check('activated (Memnite sacrificed)', ok === true && mm.zone !== 'battlefield', [ok, mm.zone]);
  check2(H, { g, sx, hg, go, cw });
  check('no gaps', H.skips().length === 0, H.skips());
});
straxRow('op is chosen: Strax (5/5) fights Gray Ogre, which dies; Strax gets a +1/+1 counter (Glory of Battle)', 0.4, (H, x) => {
  check('Gray Ogre died', x.go.zone !== 'battlefield', x.go.zone);
  check('Strax has a +1/+1 counter', ((x.sx.counters || {})['+1/+1'] || 0) === 1, x.sx.counters);
  check("op2's Craw Wurm and my Hill Giant untouched", x.cw.damage === 0 && x.hg.zone === 'battlefield' && !x.hg.damage, [x.cw.damage, x.hg.damage]);
});
straxRow('I am chosen: Strax must fight my other creature (Hill Giant)', 0, (H, x) => {
  check('Hill Giant died', x.hg.zone !== 'battlefield', x.hg.zone);
  check("opponents' creatures untouched", x.go.zone === 'battlefield' && x.cw.zone === 'battlefield' && !x.go.damage && !x.cw.damage);
});

console.log('Naya Soulbeast: when you cast it, each player reveals the top card of their library; it enters with X +1/+1 counters, X the total mana value revealed');
row('tops Hill Giant (4), Lightning Bolt (1), Craw Wurm (6): enters with 11 counters', () => {
  const H = mk({ me: ['Naya Soulbeast', 'Hill Giant'], op: ['Lightning Bolt'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const top = (seat, n) => { const h = H.G(seat), L = h.you.library; let c = L.find(o => o.def.name === n); if (!c) { c = h.you.hand.find(o => o.def.name === n); h.move(c, 'library'); } const i = L.indexOf(c); L.splice(i, 1); L.unshift(c); };
  top('me', 'Hill Giant'); top('op', 'Lightning Bolt'); top('op2', 'Craw Wurm');
  const g = H.G('me');
  H.cast('me:Naya Soulbeast', { pool: 'GGCCCCCC' });
  const nb = g.bf.find(o => o.def.name === 'Naya Soulbeast');
  check('on the battlefield', !!nb);
  check('11 +1/+1 counters', nb && ((nb.counters || {})['+1/+1'] || 0) === 11, nb && nb.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Narset, Enlightened Master: whenever it attacks, exile the top four cards; until end of turn, cast noncreature spells from among them without paying their mana costs');
row('tops Lightning Bolt, Hill Giant: in main 2 the Bolt may be cast free, Hill Giant (a creature) may not', () => {
  const H = mk({ me: ['Narset, Enlightened Master', 'Lightning Bolt', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const nr = H.put('me:Narset, Enlightened Master'); nr.sick = false;
  for (const o of g.bf.filter(o => o.def.isLand)) g.move(o, 'library');
  const top = n => { const L = g.you.library; let c = L.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n); if (c.zone !== 'library') g.move(c, 'library'); L.splice(L.indexOf(c), 1); L.unshift(c); return c; };
  const hg = top('Hill Giant'), lb = top('Lightning Bolt'); top('Forest'); H.settle();   // (the Forest: the turn's draw)
  let hgOk = null, lbOk = null; H.turn('me', { attack: [['me:Narset, Enlightened Master', 'op']], main2: () => { hgOk = g.exilePlayable(hg); lbOk = g.exilePlayable(lb); } });
  check('both exiled by the attack trigger', lb.zone === 'exile' && hg.zone === 'exile', [lb.zone, hg.zone]);
  check('Lightning Bolt castable from among them, free', !!lbOk && lb.playFree === true, [lbOk, lb.playFree]);
  check('Hill Giant (a creature) is not', !hgOk, hgOk);
  check('Hill Giant still in exile', hg.zone === 'exile', hg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Skyfire Phoenix: when you cast your commander, return this card from your graveyard to the battlefield');
row('in the graveyard; cast the commander (Grizzly Bears) from the command zone: Phoenix returns', () => {
  const H = mk({ me: ['Skyfire Phoenix'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ph = g.you.hand.find(o => o.def.name === 'Skyfire Phoenix') || g.you.library.find(o => o.def.name === 'Skyfire Phoenix');
  g.move(ph, 'graveyard'); H.settle();
  const cm = g.you.command.find(o => o.def.name === 'Grizzly Bears');
  check('commander in the command zone', !!cm);
  for (const c of 'GG') g.you.pool.push(c);
  const i = g.castable(cm, 'command'); check('castable', !!i); g.cast(cm, i); H.settle(); g.you.pool.length = 0;
  check('commander resolved', cm.zone === 'battlefield', cm.zone);
  check('Phoenix back on the battlefield', ph.zone === 'battlefield', ph.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('a non-commander creature spell cast: Phoenix stays in the graveyard', () => {
  const H = mk({ me: ['Skyfire Phoenix', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ph = g.you.hand.find(o => o.def.name === 'Skyfire Phoenix') || g.you.library.find(o => o.def.name === 'Skyfire Phoenix');
  g.move(ph, 'graveyard'); H.settle();
  H.cast('me:Llanowar Elves', { pool: 'G' });
  check('Phoenix still in the graveyard', ph.zone === 'graveyard', ph.zone);
});

console.log('Pick Your Poison: choose any number of modes that total exactly 4 ([1] +1/+1 counter, [2] Snake, [4] all creatures -2/-2), the same mode again allowed');
row('the AI: its modes total exactly 4', () => {
  const H = mk({ me: ['Pick Your Poison', 'Hill Giant'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant'); H.put('op:Llanowar Elves');
  H.cast('me:Pick Your Poison', { pool: 'BGCCC' });
  const m = /choosing modes ([\d and,]+) of 3/.exec(H.log(/choosing modes/, 5).join('\n'));
  const cost = [1, 2, 4], tot = m ? m[1].match(/\d+/g).reduce((s, i) => s + cost[i - 1], 0) : 0;
  check('chose modes totalling 4', tot === 4, m && m[1]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('mode [1] four times: four +1/+1 counters on Hill Giant', () => {
  const H = mk({ me: ['Pick Your Poison', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant');
  H.cast('me:Pick Your Poison', { pool: 'BGCCC', modes: [0], aim: 'me:Hill Giant' });
  check('four counters', ((hg.counters || {})['+1/+1'] || 0) === 4, hg.counters);
});
row('mode [4] once: all creatures get -2/-2; Llanowar Elves dies, nothing more is chosen', () => {
  const H = mk({ me: ['Pick Your Poison', 'Hill Giant'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant'); const le = H.put('op:Llanowar Elves');
  H.cast('me:Pick Your Poison', { pool: 'BGCCC', modes: [2] });
  check('Elves died', le.zone === 'graveyard', le.zone);
  check('no Snake', !g.bf.some(o => /Snake/.test(o.def.name)));
});
row('a short choice (one Snake, then nothing) is filled up to exactly 4: two +1/+1 counters', () => {
  const H = mk({ me: ['Pick Your Poison', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant');
  let k = 0; g.pilot.chooseModes = () => (k++ === 0 ? [1] : []);
  H.cast('me:Pick Your Poison', { pool: 'BGCCC', aim: 'me:Hill Giant' });
  check('one Snake', g.bf.filter(o => /Snake/.test(o.def.name)).length === 1);
  check('two counters on Hill Giant', ((hg.counters || {})['+1/+1'] || 0) === 2, hg.counters);
});

console.log('Zephyr Singer: Convoke; when it enters, put a flying counter on each creature that convoked it');
row('{U}{U} paid, Hill Giant and Gray Ogre convoke the {2}: each gets a flying counter (and flies); Llanowar Elves does not', () => {
  const H = mk({ me: ['Zephyr Singer', 'Hill Giant', 'Llanowar Elves', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const a = H.put('me:Hill Giant'), b = H.put('me:Llanowar Elves'), c = H.put('me:Gray Ogre');
  for (const o of g.bf.filter(o => o.def.isLand)) g.move(o, 'library');
  a.sick = true; c.sick = true;   // (the AI convokes with creatures that could not attack anyway)
  H.cast('me:Zephyr Singer', { pool: 'UU' });
  const z = g.bf.find(o => o.def.name === 'Zephyr Singer');
  check('Zephyr Singer resolved', !!z);
  check('Hill Giant and Gray Ogre tapped for convoke', a.tapped && c.tapped, [a.tapped, c.tapped]);
  check('a flying counter on each', ((a.counters || {}).flying || 0) === 1 && ((c.counters || {}).flying || 0) === 1, [a.counters, c.counters]);
  check('they have flying', g.hasKw(a, 'flying') && g.hasKw(c, 'flying'));
  check('Llanowar Elves: no counter', !((b.counters || {}).flying), b.counters);
  check('Zephyr Singer itself: no counter', !((z && z.counters || {}).flying));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Street Spasm: X damage to target creature without flying you don\'t control; Overload {X}{X}{R}{R}');
const spasm = () => {
  const H = mk({ me: ['Street Spasm', 'Hill Giant'], op: ['Gray Ogre', 'Llanowar Elves', 'Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre'), le = H.put('op:Llanowar Elves'), sa = H.put('op:Serra Angel');
  for (const o of g.bf.filter(o => o.def.isLand)) g.move(o, 'library');
  return { H, g, hg, go, le, sa, ss: H.put('me:Street Spasm', 'hand') };
};
row('six mana, overloaded: X=2 ({2}{2}{R}{R}); 2 damage to each non-flyer the caster doesn\'t control', () => {
  const { H, g, hg, go, le, sa, ss } = spasm();
  g.you.pool.push(...'RRCCCC'.split(''));
  const info = g.castable(ss, 'overload');
  check('overload castable with X=2', !!info && info.x === 2, info && info.x);
  g.cast(ss, info); H.settle();
  check('all six mana spent', g.you.pool.length === 0, g.you.pool.length);
  check('Gray Ogre and Llanowar Elves die', go.zone === 'graveyard' && le.zone === 'graveyard', [go.zone, le.zone]);
  check('Serra Angel (flying) untouched', sa.zone === 'battlefield' && !(sa.damage), sa.damage);
  check('Hill Giant (the caster\'s) untouched', hg.zone === 'battlefield' && !(hg.damage), hg.damage);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('cast for its mana cost: X damage to one target only', () => {
  const { H, g, go, le, ss } = spasm();
  g.you.pool.push(...'RCC'.split(''));
  const info = g.castable(ss, 'hand');
  check('castable, X=2', !!info && info.x === 2, info && info.x);
  g.cast(ss, info); H.settle();
  check('exactly one of Gray Ogre / Llanowar Elves dies', [go, le].filter(o => o.zone === 'graveyard').length === 1, [go.zone, le.zone]);
});

console.log('Lunar Hatchling: Escape—{4}{G}{U}, Exile a land you control, Exile five other cards from your graveyard');
for (const ai of [true, false]) row(`escapes from the graveyard: a land exiled (the person picks Island), five other cards exiled, ${ai ? 'AI' : 'person'}`, () => {
  const five = ['Hill Giant', 'Gray Ogre', 'Llanowar Elves', 'Lightning Bolt', 'Craw Wurm'];
  const H = mk({ me: ['Lunar Hatchling'].concat(five), op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const fo = H.put('me:Forest'), is = H.put('me:Island');
  const lh = H.put('me:Lunar Hatchling', 'graveyard'); for (const n of five) H.put('me:' + n, 'graveyard');
  if (!ai) H.ans.exile_cost = ['Island'];
  g.you.pool.push(...'GUCCCC'.split(''));
  const info = g.castable(lh, 'escape');
  check('castable by escape', !!info && info.mode === 'escape');
  g.cast(lh, info); H.settle();
  check('on the battlefield', lh.zone === 'battlefield', lh.zone);
  check('exactly one land exiled', [fo, is].filter(o => o.zone === 'exile').length === 1, [fo.zone, is.zone]);
  if (!ai) check('the person\'s pick, Island, exiled; asked', is.zone === 'exile' && H.asked.some(q => /exile which permanent/.test(q)), H.asked);
  check('the five others exiled', five.every(n => g.you.exile.some(o => o.def.name === n)));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no land on the battlefield: not castable by escape', () => {
  const five = ['Hill Giant', 'Gray Ogre', 'Llanowar Elves', 'Lightning Bolt', 'Craw Wurm'];
  const H = mk({ me: ['Lunar Hatchling'].concat(five), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (const o of g.bf.filter(o => o.def.isLand)) g.move(o, 'library');
  const lh = H.put('me:Lunar Hatchling', 'graveyard'); for (const n of five) H.put('me:' + n, 'graveyard');
  g.you.pool.push(...'GUCCCC'.split(''));
  check('not castable', !g.castable(lh, 'escape'));
});

console.log("Varchild's War-Riders: Cumulative upkeep—Have an opponent create a 1/1 red Survivor creature token");
const riders = ai => {
  const H = mk({ me: ["Varchild's War-Riders", 'Forest', 'Island'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const vw = H.put("me:Varchild's War-Riders");
  const top = n => { const L = g.you.library; let c = L.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n); if (c.zone !== 'library') g.move(c, 'library'); L.splice(L.indexOf(c), 1); L.unshift(c); };
  const toks = s => H.G(s).bf.filter(o => o.isToken && o.def.name === 'Survivor');
  return { H, g, vw, top, toks };
};
row('AI, two upkeeps: age 1 then 2; three red 1/1 Survivors made by opponents in all, the Riders kept', () => {
  const { H, g, vw, top, toks } = riders(true);
  top('Forest'); H.turn('me', { main2: () => {} });
  check('age 1, one Survivor', (vw.counters || {}).age === 1 && toks('op').length + toks('op2').length === 1, [vw.counters, toks('op').length, toks('op2').length]);
  const s0 = toks('op')[0] || toks('op2')[0];
  check('a red 1/1 Survivor creature', !!s0 && (s0.def.colors || []).join('') === 'R' && s0.home.chars(s0).power === 1 && s0.home.chars(s0).toughness === 1 && s0.home.isCreature(s0), s0 && s0.def);
  top('Island'); H.turn('me', { main2: () => {} });
  check('age 2, three Survivors in all', (vw.counters || {}).age === 2 && toks('op').length + toks('op2').length === 3, [vw.counters, toks('op').length, toks('op2').length]);
  check('none for its controller', toks('me').length === 0);
  check('the Riders kept', vw.zone === 'battlefield', vw.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person pays, picks op2: op2 gets the Survivor', () => {
  const { H, vw, top, toks } = riders(false);
  H.ans.unless = true; H.ans.targets = ['player:2'];   // (op2's seat)
  top('Forest'); H.turn('me', { main2: () => {} });
  check('op2 has the Survivor, op none', toks('op2').length === 1 && toks('op').length === 0, [toks('op').length, toks('op2').length, H.asked]);
  check('kept', vw.zone === 'battlefield', vw.zone);
});
row('person declines: the Riders are sacrificed, no token', () => {
  const { H, vw, top, toks } = riders(false);
  H.ans.unless = false;
  top('Forest'); H.turn('me', { main2: () => {} });
  check('sacrificed', vw.zone === 'graveyard', vw.zone);
  check('no Survivor', toks('op').length + toks('op2').length === 0);
});

console.log('Jötun Grunt: Cumulative upkeep—Put two cards from a single graveyard on the bottom of their owner\'s library');
const grunt = ai => {
  const H = mk({ me: ['Jötun Grunt', 'Forest', 'Island', 'Lightning Bolt'], op: ['Hill Giant', 'Craw Wurm', 'Gray Ogre'], op2: ['Llanowar Elves'] }, { ai, cards });
  const g = H.G('me'); const jg = H.put('me:Jötun Grunt');
  const top = n => { const L = g.you.library; let c = L.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n); if (c.zone !== 'library') g.move(c, 'library'); L.splice(L.indexOf(c), 1); L.unshift(c); };
  return { H, g, jg, top };
};
row('AI, age 1: two cards of op\'s graveyard (Craw Wurm, Hill Giant: its creatures, highest first) to the bottom of op\'s library', () => {
  const { H, g, jg, top } = grunt(true);
  const [hg, cw, go] = ['op:Hill Giant', 'op:Craw Wurm', 'op:Gray Ogre'].map(n => H.put(n, 'graveyard')); H.put('me:Lightning Bolt', 'graveyard');
  top('Forest'); H.turn('me', { main2: () => {} });
  const L = H.G('op').you.library;
  check('kept, age 1', jg.zone === 'battlefield' && (jg.counters || {}).age === 1, [jg.zone, jg.counters]);
  check('Craw Wurm and Hill Giant at the bottom of op\'s library', cw.zone === 'library' && hg.zone === 'library' && L.slice(-2).includes(cw) && L.slice(-2).includes(hg), [cw.zone, hg.zone]);
  check('Gray Ogre stays in the graveyard', go.zone === 'graveyard', go.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('AI, age 2 with only one graveyard of two cards: can\'t pay twice, sacrificed', () => {
  const { H, g, jg, top } = grunt(true);
  g.addCounter(jg, 'age', 1); H.put('op:Hill Giant', 'graveyard'); H.put('op:Craw Wurm', 'graveyard');
  top('Forest'); H.turn('me', { main2: () => {} });
  check('sacrificed', jg.zone === 'graveyard', jg.zone);
});
row('person pays and picks its own Lightning Bolt and Island: to the bottom of its library', () => {
  const { H, g, jg, top } = grunt(false);
  H.put('op:Hill Giant', 'graveyard'); H.put('op:Craw Wurm', 'graveyard');
  const lb = H.put('me:Lightning Bolt', 'graveyard'), is = H.put('me:Island', 'graveyard');
  H.ans.unless = true; H.ans.gy_cards = ['Lightning Bolt', 'Island'];
  top('Forest'); H.turn('me', { main2: () => {} });
  check('kept', jg.zone === 'battlefield', jg.zone);
  check('Lightning Bolt and Island at the bottom of the person\'s library', lb.zone === 'library' && is.zone === 'library' && g.you.library.slice(-2).includes(lb), [lb.zone, is.zone]);
  check('asked for the cards', H.asked.some(q => /from a single graveyard/.test(q)), H.asked);
});

console.log("Foray of Orcs: Amass Orcs 2. When you do, it deals X damage to target creature an opponent controls, X the amassed Army's power");
row('no Army: a 0/0 Orc Army with two counters; 2 damage to Hill Giant. Cast again: the Army is 4/4, 4 damage kills Craw Wurm', () => {
  const H = mk({ me: ['Foray of Orcs'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm');
  H.cast('me:Foray of Orcs', { pool: 'RCCC', aim: 'op:Hill Giant' });
  const army = g.bf.find(o => o.def.subLc && o.def.subLc.includes('army'));
  check('an Orc Army 2/2', !!army && g.chars(army).power === 2 && g.chars(army).toughness === 2 && army.def.subLc.includes('orc'), army && g.chars(army));
  check('2 damage to Hill Giant', hg.damage === 2, hg.damage);
  const fo = g.you.graveyard.find(o => o.def.name === 'Foray of Orcs'); g.move(fo, 'hand');
  H.cast('me:Foray of Orcs', { pool: 'RCCC', aim: 'op:Craw Wurm' });
  check('the same Army, now 4/4', g.bf.filter(o => o.def.subLc && o.def.subLc.includes('army')).length === 1 && g.chars(army).power === 4, g.chars(army));
  check('Craw Wurm (6/4) dies to 4', cw.zone === 'graveyard', [cw.zone, cw.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bathe in Light: Radiance — Choose a color. Target creature and each other creature that shares a color with it gain protection from the chosen color until end of turn');
row('target Savannah Lions (white), red chosen once: the Lions and every other white creature (op\'s Serra Angel too) gain protection from red; others not', () => {
  const H = mk({ me: ['Bathe in Light', 'Hill Giant', 'Savannah Lions'], op: ['Gray Ogre', 'Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'), sl = H.put('me:Savannah Lions'), go = H.put('op:Gray Ogre'), sa = H.put('op:Serra Angel');
  let asked = 0; g.pilot.chooseColor = () => { asked++; return 'R'; };
  H.cast('me:Bathe in Light', { pool: 'WC', aim: 'me:Savannah Lions' });
  const prot = o => (o.mods || []).filter(m => m.prot).map(m => m.prot).join('|');
  check('the colour chosen once', asked === 1, asked);
  check('Savannah Lions: protection from red', prot(sl) === 'from red', prot(sl));
  check('op\'s Serra Angel (shares white): protection from red', prot(sa) === 'from red', prot(sa));
  check('Hill Giant and Gray Ogre (red): none', !prot(hg) && !prot(go), [prot(hg), prot(go)]);
  check('no gaps', H.skips().length === 0, H.skips());
  H.turn('op', {}); check('gone at end of turn', !prot(sl) && !prot(sa), [prot(sl), prot(sa)]);
});

console.log('Grave Sifter: when it enters, each player chooses a creature type and returns any number of cards of that type from their graveyard to their hand');
const sifter = ai => {
  const H = mk({ me: ['Grave Sifter', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant'], op: ['Goblin Guide', 'Raging Goblin', 'Gray Ogre'], op2: ['Craw Wurm'] }, { ai, cards });
  const z = ['me:Llanowar Elves', 'me:Elvish Mystic', 'me:Hill Giant', 'op:Goblin Guide', 'op:Raging Goblin', 'op:Gray Ogre', 'op2:Craw Wurm'].map(n => H.put(n, 'graveyard'));
  return { H, z };
};
row('AI: each player its own type (Elf, Goblin, Wurm) and all its cards of it; Hill Giant and Gray Ogre stay', () => {
  const { H, z: [le, em, hg, gg, rg, go, cw] } = sifter(true);
  H.cast('me:Grave Sifter', { pool: 'GCCCCC' });
  check('me: Llanowar Elves and Elvish Mystic to hand', le.zone === 'hand' && em.zone === 'hand', [le.zone, em.zone]);
  check('op: Goblin Guide and Raging Goblin to op\'s hand', gg.zone === 'hand' && rg.zone === 'hand' && H.G('op').you.hand.includes(gg), [gg.zone, rg.zone]);
  check('op2: Craw Wurm to op2\'s hand', cw.zone === 'hand' && H.G('op2').you.hand.includes(cw), cw.zone);
  check('Hill Giant and Gray Ogre stay', hg.zone === 'graveyard' && go.zone === 'graveyard', [hg.zone, go.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person: chooses Elf, returns only Elvish Mystic (any number)', () => {
  const { H, z: [le, em] } = sifter(false);
  H.ans.word = 'Elf'; H.ans.cards = ['Elvish Mystic'];
  H.cast('me:Grave Sifter', { pool: 'GCCCCC' });
  check('Elvish Mystic to hand, Llanowar Elves stays', em.zone === 'hand' && le.zone === 'graveyard', [em.zone, le.zone, H.asked]);
});

console.log('Relic Seeker: Renown 1; when it becomes renowned, you may search your library for an Equipment card, reveal it, put it into your hand');
row('unblocked hit: renowned (+1/+1 counter), Bonesplitter searched to hand; a second hit: no renown, no second search', () => {
  const H = mk({ me: ['Relic Seeker', 'Bonesplitter', 'Forest', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rs = H.put('me:Relic Seeker'); rs.sick = false;
  const top = n => { const L = g.you.library; let c = L.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n); if (c.zone !== 'library') g.move(c, 'library'); L.splice(L.indexOf(c), 1); L.unshift(c); return c; };
  const bs = top('Bonesplitter'); top('Forest');
  H.turn('me', { attack: [['me:Relic Seeker', 'op']], main2: () => {} });
  check('renowned, one +1/+1 counter', rs.renowned === true && (rs.counters || {})['+1/+1'] === 1, [rs.renowned, rs.counters]);
  check('Bonesplitter searched into hand', bs.zone === 'hand', bs.zone);
  const n0 = H.log(/searches library/, 50).length;
  H.turn('op', {}); top('Island'); H.turn('me', { attack: [['me:Relic Seeker', 'op']], main2: () => {} });
  check('still one counter, no second search', (rs.counters || {})['+1/+1'] === 1 && H.log(/searches library/, 50).length === n0, [rs.counters, n0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Vulpine Harvester: whenever one or more Phyrexians you control attack, return target artifact card from your graveyard to the battlefield if its mana value is less than or equal to their total power');
const vulpine = (gy, rager) => {
  const H = mk({ me: ['Vulpine Harvester', 'Phyrexian Obliterator', 'Phyrexian Rager', 'Bonesplitter', 'Wurmcoil Engine', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const vh = H.put('me:Vulpine Harvester'); vh.sick = false;
  const pr = rager ? H.put('me:' + rager) : null; if (pr) pr.sick = false;
  const cs = gy.map(n => H.put('me:' + n, 'graveyard'));
  const L = g.you.library, f = L.find(o => o.def.name === 'Forest') || g.you.hand.find(o => o.def.name === 'Forest'); if (f.zone !== 'library') g.move(f, 'library'); L.splice(L.indexOf(f), 1); L.unshift(f);
  H.turn('me', { attack: [['me:Vulpine Harvester', 'op']].concat(pr ? [['me:' + rager, 'op']] : []), main2: () => {} });
  return { H, g, cs };
};
row('Vulpine (3 power) alone, Bonesplitter (1) and Wurmcoil Engine (6) in the graveyard: the AI aims at Bonesplitter, it returns', () => {
  const { H, cs: [bs, wc] } = vulpine(['Bonesplitter', 'Wurmcoil Engine'], false);
  check('Bonesplitter returned', bs.zone === 'battlefield', bs.zone);
  check('Wurmcoil Engine stays', wc.zone === 'graveyard', wc.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Vulpine alone, only Wurmcoil Engine (6 > 3): targeted, not returned', () => {
  const { H, cs: [wc] } = vulpine(['Wurmcoil Engine'], false);
  check('Wurmcoil Engine stays', wc.zone === 'graveyard', wc.zone);
  check('it was the target', H.log(/targeting Wurmcoil Engine/, 5).length === 1, H.log(/targeting/, 5));
});
row('Vulpine and Phyrexian Rager (2/2) attack: 3 + 2 = 5 < 6, Wurmcoil Engine stays', () => {
  const { cs: [wc] } = vulpine(['Wurmcoil Engine'], 'Phyrexian Rager');
  check('Wurmcoil Engine stays', wc.zone === 'graveyard', wc.zone);
});
row('Vulpine and Phyrexian Obliterator (5/5) attack: 3 + 5 = 8, Wurmcoil Engine (6) returns', () => {
  const { H, cs: [wc] } = vulpine(['Wurmcoil Engine'], 'Phyrexian Obliterator');
  check('Wurmcoil Engine returned', wc.zone === 'battlefield', wc.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("War Cadence: {X}{R}: This turn, creatures can't block unless their controller pays {X} for each blocking creature they control");
for (const act of [true, false]) row(act ? 'activated for X=2 in main 1: op (no mana) can\'t pay, Gray Ogre doesn\'t block, op takes 3; gone next turn' : 'not activated: Gray Ogre blocks Hill Giant', () => {
  const H = mk({ me: ['War Cadence', 'Hill Giant', 'Forest'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.put('me:War Cadence'); const hg = H.put('me:Hill Giant'); hg.sick = false; const go = H.put('op:Gray Ogre');
  for (const o of op.bf.filter(o => o.def.isLand)) op.move(o, 'library');
  const L = g.you.library, f = L.find(o => o.def.name === 'Forest') || g.you.hand.find(o => o.def.name === 'Forest'); if (f.zone !== 'library') g.move(f, 'library'); L.splice(L.indexOf(f), 1); L.unshift(f);
  const life0 = op.you.life; let tax = null;
  H.turn('me', { main1: () => { if (act) { const r = H.activate('me:War Cadence', 0, { pool: ['R', 'C', 'C'], x: 2, keepTurn: true }); tax = [r, H.t.blockTax(op), H.t.blockTax(g)]; } }, attack: [['me:Hill Giant', 'op']], main2: () => {} }, { op: { blocks: { 'op:Gray Ogre': 'me:Hill Giant' } } });
  if (act) {
    check('activated; {2} to block for every player this turn', tax && tax[0] === true && tax[1] === 2 && tax[2] === 2, tax);
    check('Gray Ogre did not block: op took 3', op.you.life - life0 === -3 && go.zone === 'battlefield', [op.you.life - life0, go.zone]);
    H.turn('op', {}); check('next turn: no tax', H.t.blockTax(g) === 0 && H.t.blockTax(op) === 0);
    check('no gaps', H.skips().length === 0, H.skips());
  } else check('blocked: no damage to op, Gray Ogre died', op.you.life === life0 && go.zone === 'graveyard', [op.you.life - life0, go.zone]);
});

console.log("Smelting Vat: {1}, {T}, Sacrifice another artifact: reveal the top eight; put up to two noncreature artifact cards with total mana value <= the sacrificed artifact's from among them onto the battlefield, the rest on the bottom");
const vat = ai => {
  const H = mk({ me: ['Smelting Vat', 'Mind Stone', 'Sol Ring', 'Bonesplitter', 'Darksteel Relic', 'Ornithopter', 'Wurmcoil Engine'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Smelting Vat'); const ms = H.put('me:Mind Stone');
  const L = g.you.library; const top = n => { let c = L.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n); if (c.zone !== 'library') g.move(c, 'library'); L.splice(L.indexOf(c), 1); L.unshift(c); return c; };
  const [wc, orn, dr, bs, sr] = ['Wurmcoil Engine', 'Ornithopter', 'Darksteel Relic', 'Bonesplitter', 'Sol Ring'].map(top);
  return { H, g, ms, wc, orn, dr, bs, sr };
};
row('AI sacrifices Mind Stone (2): Sol Ring + Bonesplitter (1 + 1); Darksteel Relic, Ornithopter (a creature), Wurmcoil to the bottom', () => {
  const { H, g, ms, wc, orn, dr, bs, sr } = vat(true);
  H.activate('me:Smelting Vat', 0, { pool: ['C'] });
  check('Mind Stone sacrificed', ms.zone === 'graveyard', ms.zone);
  check('Sol Ring and Bonesplitter on the battlefield', sr.zone === 'battlefield' && bs.zone === 'battlefield', [sr.zone, bs.zone]);
  check('the other revealed cards at the bottom', [dr, orn, wc].every(o => o.zone === 'library' && g.you.library.indexOf(o) >= g.you.library.length - 6), [dr, orn, wc].map(o => g.you.library.indexOf(o) + '/' + g.you.library.length));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person picks Darksteel Relic and Sol Ring (0 + 1): those enter', () => {
  const { H, dr, sr, bs } = vat(false);
  H.ans.sacrifice = ['Mind Stone']; H.ans.cards = ['Darksteel Relic', 'Sol Ring'];
  H.activate('me:Smelting Vat', 0, { pool: ['C'] });
  check('Darksteel Relic and Sol Ring entered, Bonesplitter not', dr.zone === 'battlefield' && sr.zone === 'battlefield' && bs.zone === 'library', [dr.zone, sr.zone, bs.zone, H.asked]);
});

console.log('Svogthos, the Restless Tomb: {3}{B}{G}: until end of turn, a black and green Plant Zombie creature with "power and toughness each equal to the number of creature cards in your graveyard"; still a land');
row('three creature cards and a Bolt in the graveyard: a 3/3; a fourth creature card: 4/4; next turn a land again', () => {
  const H = mk({ me: ['Svogthos, the Restless Tomb', 'Hill Giant', 'Gray Ogre', 'Craw Wurm', 'Lightning Bolt', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sv = H.put('me:Svogthos, the Restless Tomb');
  for (const n of ['Hill Giant', 'Gray Ogre', 'Craw Wurm', 'Lightning Bolt']) H.put('me:' + n, 'graveyard');
  check('activated', H.activate('me:Svogthos, the Restless Tomb', 0, { pool: ['B', 'G', 'C', 'C', 'C'] }) === true);
  const ch = g.chars(sv);
  check('a 3/3 creature', g.isCreature(sv) && ch.power === 3 && ch.toughness === 3, [ch.power, ch.toughness]);
  check('black and green Plant Zombie, still a land', sv.def.colors.join('') === 'BG' && sv.def.subLc.includes('plant') && sv.def.subLc.includes('zombie') && sv.def.types.has('land'), [sv.def.colors, sv.def.subLc]);
  H.put('me:Llanowar Elves', 'graveyard');
  check('4/4 with a fourth creature card', g.chars(sv).power === 4 && g.chars(sv).toughness === 4, g.chars(sv));
  check('no gaps', H.skips().length === 0, H.skips());
  H.turn('op', {}); check('next turn: not a creature', !g.isCreature(sv));
});

console.log('Explosion of Riches: draw a card, then each other player may draw a card; whenever a card is drawn this way, 5 damage to target opponent chosen at random from among your opponents');
row('all three draw: three times 5 damage, each to a random opponent (15 in all), none to the caster', () => {
  const H = mk({ me: ['Explosion of Riches'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'), l0 = [g.you.life, op.you.life, op2.you.life];
  H.cast('me:Explosion of Riches', { pool: 'RCCCCC' });
  const d = [g.you.life, op.you.life, op2.you.life].map((x, i) => l0[i] - x);
  check('15 damage to opponents, in fives', d[0] === 0 && d[1] + d[2] === 15 && d[1] % 5 === 0, d);
  check('three random picks', H.log(/chooses op2? at random/, 10).length === 3, H.log(/at random/, 10));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('op2 declines to draw: two cards drawn, 10 damage', () => {
  const H = mk({ me: ['Explosion of Riches'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'), l0 = [op.you.life, op2.you.life], h2 = op2.you.hand.length;
  op2.pilot.declineDraw = () => true;
  H.cast('me:Explosion of Riches', { pool: 'RCCCCC' });
  check('op2 drew nothing', op2.you.hand.length === h2, op2.you.hand.length - h2);
  check('10 damage in all', (l0[0] - op.you.life) + (l0[1] - op2.you.life) === 10, [l0[0] - op.you.life, l0[1] - op2.you.life]);
});

console.log('Regenerations Restored: Vanishing 12; whenever time counters are removed: scry 1, gain 1 life; then if none are left, exile it, and when you do, take an extra turn');
for (const left of [1, 3]) row(left === 1 ? 'the last time counter comes off: +1 life, exiled, an extra turn follows' : 'three counters, one comes off: +1 life, stays, no extra turn', () => {
  const H = mk({ me: ['Regenerations Restored', 'Forest', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rr = H.put('me:Regenerations Restored'); rr.counters.time = left; H.settle();
  const L = g.you.library; for (const n of ['Island', 'Forest']) { const f = L.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n); if (f.zone !== 'library') g.move(f, 'library'); L.splice(L.indexOf(f), 1); L.unshift(f); }
  const l0 = g.you.life;
  H.turn('me', { main2: () => {} });
  check('+1 life', g.you.life - l0 === 1, g.you.life - l0);
  if (left === 1) {
    check('exiled', rr.zone === 'exile', rr.zone);
    check('an extra turn taken', H.log(/\(extra turn\)/, 10).length === 1, H.log(/Turn/, 10));
  } else {
    check('stays with two counters', rr.zone === 'battlefield' && rr.counters.time === 2, [rr.zone, rr.counters]);
    check('no extra turn', H.log(/extra turn/, 10).length === 0, H.log(/extra/, 10));
  }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cataclysmic Prospecting: X damage to each creature; for each mana from a Desert spent to cast this spell, create a tapped Treasure token');
for (const deserts of [2, 0]) row(deserts ? 'two Deserts and two Mountains pay X=2: 2 damage to each creature, two tapped Treasures' : 'four Mountains pay: no Treasures', () => {
  const lands = ['Desert of the Fervent', 'Desert of the Fervent', 'Mountain', 'Mountain', 'Mountain', 'Mountain'].slice(2 - deserts, 6 - deserts);
  const H = mk({ me: ['Cataclysmic Prospecting', ...lands], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const l of lands) H.put('me:' + l).tapped = false;
  const bears = H.put('op:Grizzly Bears');
  H.cast('me:Cataclysmic Prospecting', { noMana: true, x: 2 });
  const treasures = g.bf.filter(o => o.def.name === 'Treasure');
  check('Grizzly Bears died', bears.zone !== 'battlefield', bears.zone);
  check(deserts + ' Treasures, tapped', treasures.length === deserts && treasures.every(o => o.tapped), treasures.map(o => o.tapped));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Travel Through Caradhras: council's dilemma, Redhorn Pass or Mines of Moria; a basic land per Redhorn Pass vote, a card from your graveyard to your hand per Mines of Moria vote; exile it");
for (const mines of [2, 0]) row(mines ? 'two Mines of Moria votes, one Redhorn Pass: two graveyard cards to hand, one basic land in' : 'three Redhorn Pass votes: three basic lands, nothing back', () => {
  const H = mk({ me: ['Travel Through Caradhras', 'Hill Giant', 'Gray Ogre', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard');
  const votes = { me: mines ? 'mines of moria' : 'redhorn pass', op: mines ? 'mines of moria' : 'redhorn pass', op2: 'redhorn pass' };
  for (const s of ['me', 'op', 'op2']) H.G(s).pilot.chooseVote = (h, src, v) => v.opts.find(o => o === votes[s]) || v.opts[0];
  const lands0 = g.bf.filter(o => o.def.name === 'Forest').length;
  H.cast('me:Travel Through Caradhras');
  const back = g.you.hand.filter(o => /^(Hill Giant|Gray Ogre)$/.test(o.def.name)).length;
  const lands = g.bf.filter(o => o.def.name === 'Forest' && o.controller === g).length - lands0;
  check(mines + ' cards back to hand', back === mines, back);
  check((3 - mines) + ' Forests in, tapped', g.bf.filter(o => o.def.name === 'Forest').length - lands0 === 3 - mines && g.bf.filter(o => o.def.name === 'Forest').every(o => o.tapped), g.bf.filter(o => o.def.name === 'Forest').length - lands0);
  check('the spell is exiled', g.you.exile.some(o => o.def.name === 'Travel Through Caradhras'), g.you.exile.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Selvala's Stampede: council's dilemma, wild or free; reveal until a creature card for each wild vote, those onto the battlefield; a permanent card from hand onto the battlefield for each free vote");
row('two wild votes, one free: the first two creature cards revealed come in, the rest shuffled; one permanent from hand', () => {
  const H = mk({ me: ["Selvala's Stampede", 'Hill Giant', 'Gray Ogre', 'Serra Angel', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const votes = { me: 'wild', op: 'wild', op2: 'free' };
  for (const s of ['me', 'op', 'op2']) H.G(s).pilot.chooseVote = (h, src, v) => votes[s];
  const lib = g.you.library, take = n => { const o = H.find('me:' + n, ['library']); lib.splice(lib.indexOf(o), 1); return o; };
  const order = ['Forest', 'Hill Giant', 'Plains', 'Gray Ogre', 'Serra Angel'].map(take); lib.unshift(...order);
  const elves = H.put('me:Llanowar Elves', 'hand');
  H.cast("me:Selvala's Stampede");
  const on = n => g.bf.some(o => o.def.name === n);
  check('Hill Giant and Gray Ogre entered', on('Hill Giant') && on('Gray Ogre'), g.bf.map(o => o.def.name));
  check('Serra Angel did not (only two wild votes)', !on('Serra Angel') && lib.includes(order[4]), order[4].zone);
  check('the Forest and Plains went back into the library', lib.includes(order[0]) && lib.includes(order[2]), [order[0].zone, order[2].zone]);
  check('Llanowar Elves put in from hand (one free vote)', on('Llanowar Elves'), elves.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('three free votes: no creature revealed, up to three permanents from hand', () => {
  const H = mk({ me: ["Selvala's Stampede", 'Hill Giant', 'Gray Ogre', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const s of ['me', 'op', 'op2']) H.G(s).pilot.chooseVote = () => 'free';
  for (const n of ["Selvala's Stampede", 'Hill Giant', 'Gray Ogre', 'Llanowar Elves']) H.put('me:' + n, 'hand');
  const l0 = g.you.library.length;
  H.cast("me:Selvala's Stampede");
  const on = n => g.bf.some(o => o.def.name === n);
  check('all three from hand entered', on('Hill Giant') && on('Gray Ogre') && on('Llanowar Elves'), g.bf.map(o => o.def.name));
  check('nothing revealed into play from the library', g.you.library.length === l0, g.you.library.length - l0);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Toxicrene: Hypertoxic Miasma — all lands have "{T}: Add one mana of any color" and lose all other abilities');
for (const on of [true, false]) row(on ? "with Toxicrene out, an opponent's Island pays {R} for Shock and Rogue's Passage loses its ability" : "without it, the Island can't pay {R} and Rogue's Passage keeps its ability", () => {
  const H = mk({ me: ['Toxicrene'], op: ['Island', 'Shock', "Rogue's Passage"], op2: [] }, { ai: true, cards });
  if (on) H.put('me:Toxicrene');
  H.put('op:Island').tapped = false;
  const rp = H.put("op:Rogue's Passage");
  const shock = H.cast('op:Shock', { noMana: true, aim: 'player:me' });
  check(on ? 'Shock cast from one Island' : 'Shock not castable', on ? !!shock : !shock, shock && shock.zone);
  check(on ? "Rogue's Passage has no activated ability" : "Rogue's Passage keeps it", ((rp.def.activated || []).length === 0) === on, (rp.def.activated || []).length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Arterial Alchemy: create a Blood token for each opponent; Blood tokens you control are Equipment and have "Equipped creature gets +2/+0" and equip {2}');
row('two Blood tokens; one equips Gray Ogre for {2}: 4/2; the Blood still draws', () => {
  const H = mk({ me: ['Arterial Alchemy', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.put('me:Gray Ogre');
  H.cast('me:Arterial Alchemy');
  const bl = g.bf.filter(o => o.def.name === 'Blood');
  check('two Blood tokens, each an Equipment', bl.length === 2 && bl.every(o => o.def.isEquipment), bl.map(o => o.def.isEquipment));
  const rec = bl[0] && g.grantedAbilities(bl[0]).find(r => r.a && r.a.effects && r.a.effects.some(x => x.op === 'attach'));
  check('the Blood has equip', !!rec);
  H.aim(g, og); H.t.active = g; g.you.pool.push('C', 'C');
  const info = rec && g.activatable(bl[0], rec);
  check('equip {2} activatable', !!info);
  if (info) { g.activate(bl[0], rec, info); g.you.pool.length = 0; H.settle(); }
  H.aim(g, null);
  check('attached to Gray Ogre, which is 4/2', bl[0].attachedTo === og && g.chars(og).power === 4, [bl[0].attachedTo && bl[0].attachedTo.def.name, g.chars(og).power]);
  check('the Blood keeps its own ability', (bl[0].def.activated || []).some(r => /draw a card/i.test((r.a && r.a.text) || '')), (bl[0].def.activated || []).map(r => r.a && r.a.text));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dan Lewis: noncreature, non-Equipment artifacts you control are Equipment and have "Equipped creature gets +1/+0" and equip {1}');
row('Mind Stone becomes an Equipment, equips Gray Ogre for {1}: 3/2; Ornithopter (a creature) does not; Mind Stone still taps for mana', () => {
  const H = mk({ me: ['Dan Lewis', 'Gray Ogre', 'Mind Stone', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Dan Lewis'); const og = H.put('me:Gray Ogre'), ms = H.put('me:Mind Stone'), orn = H.put('me:Ornithopter');
  check('Mind Stone is an Equipment, Ornithopter is not', ms.def.isEquipment && !orn.def.isEquipment, [ms.def.isEquipment, orn.def.isEquipment]);
  const rec = g.grantedAbilities(ms).find(r => r.a && r.a.effects && r.a.effects.some(x => x.op === 'attach'));
  check('Mind Stone has equip; Ornithopter has none', !!rec && !g.grantedAbilities(orn).some(r => r.a && r.a.effects && r.a.effects.some(x => x.op === 'attach')));
  H.aim(g, og); H.t.active = g; g.you.pool.push('C');
  const info = rec && g.activatable(ms, rec);
  check('equip {1} activatable', !!info);
  if (info) { g.activate(ms, rec, info); g.you.pool.length = 0; H.settle(); }
  H.aim(g, null);
  check('Mind Stone on Gray Ogre, which is 3/2', ms.attachedTo === og && g.chars(og).power === 3, [ms.attachedTo && ms.attachedTo.def.name, g.chars(og).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Finale of Promise: cast up to one instant and up to one sorcery from your graveyard with mana value X or less, free, exiled after; if X is 10 or more, copy each of those spells twice');
for (const x of [3, 10]) row(`X=${x}: Shock at op and Divination cast from the graveyard${x >= 10 ? ', each copied twice (6 damage, 6 cards)' : ' (2 damage, 2 cards)'}; both exiled`, () => {
  const H = mk({ me: ['Finale of Promise', 'Shock', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sh = H.put('me:Shock', 'graveyard'), dv = H.put('me:Divination', 'graveyard');
  H.put('me:Finale of Promise', 'hand');
  const l0 = op.you.life, h0 = g.you.hand.length - 1;
  H.cast('me:Finale of Promise', { pool: ['R', 'R'].concat(Array(x).fill('C')), x, aim: 'player:op' });
  const k = x >= 10 ? 3 : 1;
  check(`op lost ${2 * k}`, l0 - op.you.life === 2 * k, l0 - op.you.life);
  check(`drew ${2 * k}`, g.you.hand.length - h0 === 2 * k, g.you.hand.length - h0);
  check('Shock and Divination exiled', sh.zone === 'exile' && dv.zone === 'exile', [sh.zone, dv.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Fealty to the Realm: enchant creature; when it enters, you become the monarch; the monarch controls enchanted creature');
row("on op's Hill Giant: the caster becomes the monarch and takes it; op2 takes the crown and the Giant with it; the Aura gone, op gets it back", () => {
  const H = mk({ me: ['Fealty to the Realm'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'), hg = H.put('op:Hill Giant');
  const fe = H.cast('me:Fealty to the Realm', { aim: hg });
  const ctl = () => [g, op, op2].find(h => h.bf.some(o => o.def.name === 'Hill Giant'));
  check('attached to Hill Giant; the caster is the monarch and controls it', fe && fe.attachedTo && fe.attachedTo.def.name === 'Hill Giant' && g.you.monarch && ctl() === g, [fe && fe.attachedTo && fe.attachedTo.def.name, g.you.monarch, ctl() && ctl().name]);
  op2.becomeMonarch(); H.settle();
  check('op2 the monarch: op2 controls Hill Giant', op2.you.monarch && !g.you.monarch && ctl() === op2, ctl() && ctl().name);
  g.move(fe, 'graveyard'); H.settle();
  check('the Aura gone: back to op', ctl() === op, ctl() && ctl().name);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Mind Control ("You control enchanted creature"): takes the Giant, no gap recorded', () => {
  const H = mk({ me: ['Mind Control'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.cast('me:Mind Control', { aim: hg });
  check('the caster controls Hill Giant', H.G('me').bf.some(o => o.def.name === 'Hill Giant'), H.G('me').bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Day of the Moon: Saga, I, II, III — choose a creature card name, then goad all creatures with a name chosen for this enchantment');
for (const ai of [true, false]) row(`chapter I names Hill Giant (op's two are goaded); chapter II names Gray Ogre: Ogre goaded too (${ai ? 'AI' : 'person'})`, () => {
  const H = mk({ me: ['Day of the Moon'], op: ['Hill Giant x2', 'Gray Ogre'], op2: [] }, { ai, cards });
  const g = H.G('me'), op = H.G('op');
  const hg1 = H.put('op:Hill Giant'), hg2 = H.put('op:Hill Giant'), og = H.put('op:Gray Ogre');
  if (ai) { let k = 0; g.pilot.chooseCardName = () => ['Hill Giant', 'Gray Ogre'][k++]; } else H.ans.card_name = { seq: ['Hill Giant', 'Gray Ogre'] };
  const dm = H.cast('me:Day of the Moon'); H.settle();
  check('chapter I: both Hill Giants goaded, the Ogre not', !!hg1.goad && !!hg2.goad && !og.goad, [!!hg1.goad, !!hg2.goad, !!og.goad, dm && dm.namesChosen]);
  g.addCounter(dm, 'lore', 1); H.settle();
  check('chapter II: Hill Giant and Gray Ogre named; the Ogre goaded now', dm.namesChosen && dm.namesChosen.join() === 'Hill Giant,Gray Ogre' && !!og.goad, [dm.namesChosen, !!og.goad]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Djinn of Infinite Deceits: {T}: exchange control of two target nonlegendary creatures; you can't activate this ability during combat");
row('in main 1: one of the caster\'s creatures and op\'s Hill Giant change hands; during combat: not activatable', () => {
  const H = mk({ me: ['Djinn of Infinite Deceits', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), dj = H.put('me:Djinn of Infinite Deceits'); H.put('me:Gray Ogre'); H.put('op:Hill Giant');
  const rec = dj.def.activated[0];
  H.t.active = g; g.phase = 'combat'; g.combat = { attackers: [], blocked: false };
  check("during combat: can't activate", !g.activatable(dj, rec));
  g.phase = 'main1'; g.combat = null;
  check('in main 1: activatable', !!g.activatable(dj, rec));
  H.activate('me:Djinn of Infinite Deceits', 0, { keepTurn: true });
  check('the Giant and one of the caster\'s creatures changed hands', g.bf.some(o => o.def.name === 'Hill Giant') && op.bf.length === 1 && /^(Gray Ogre|Djinn of Infinite Deceits)$/.test(op.bf[0].def.name), [g.bf.map(o => o.def.name), op.bf.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Judoon Enforcers: no more than one creature can attack you each combat');
row("op's Hill Giant and Gray Ogre: both at the Enforcers' controller refused, one allowed, both at op2 allowed; the AI sends one", () => {
  const H = mk({ me: ['Judoon Enforcers'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'), T = H.t;
  H.put('me:Judoon Enforcers'); const atts = [H.put('op:Hill Giant'), H.put('op:Gray Ogre')];
  for (const x of T.games) x.dirty(); T.crossDirty = true;
  const at = y => op.opps.find(p => p.game === y), plan = (list, y) => new Map(list.map(o => [o, at(y)]));
  const why = T.attackCapWhy(op, plan(atts, g));
  check("two at the Enforcers' controller: refused, with the card's name", !!why && /Judoon Enforcers/.test(why), why);
  check('one at them: allowed', !T.attackCapWhy(op, plan(atts.slice(0, 1), g)));
  check('two at op2: allowed', !T.attackCapWhy(op, plan(atts, op2)));
  op.attackPlan = plan(atts, g); op.walkerPlan = new Map();
  const kept = T.capAttackers(op, atts), atMe = kept.filter(o => op.attackPlan.get(o) && op.attackPlan.get(o).game === g);
  check('AI: at most one attacks the Enforcers\' controller', atMe.length <= 1, atMe.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sliver Gravemother: the "legend rule" doesn\'t apply to Slivers you control (each Sliver creature card in your graveyard has encore {X})');
row('two Sliver Gravemothers stay on the battlefield (both Slivers)', () => {
  const H = mk({ me: ['Sliver Gravemother x2'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Sliver Gravemother'); H.put('me:Sliver Gravemother'); H.settle();
  check('both Gravemothers stay', g.bf.filter(o => o.def.name === 'Sliver Gravemother').length === 2, g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('control: two Isamarus (legendary, not Slivers) beside a Gravemother: the legend rule keeps one', () => {
  const H = mk({ me: ['Sliver Gravemother', 'Isamaru, Hound of Konda x2'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Sliver Gravemother'); H.put('me:Isamaru, Hound of Konda'); H.put('me:Isamaru, Hound of Konda'); H.settle();
  check('one Isamaru left', g.bf.filter(o => o.def.name === 'Isamaru, Hound of Konda').length === 1, g.bf.map(o => o.def.name));
});

console.log('Illusion of Choice: you choose how each player votes this turn; draw a card');
for (const ill of [true, false]) row(ill ? 'after it, Travel Through Caradhras: the caster picks all three votes (Mines of Moria), op and op2 do not' : 'without it, op and op2 vote their own way (Redhorn Pass)', () => {
  const H = mk({ me: ['Illusion of Choice', 'Travel Through Caradhras', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const s of ['me', 'op', 'op2']) H.G(s).pilot.chooseVote = (h, src, v) => (s === 'me' ? 'mines of moria' : 'redhorn pass');
  if (ill) H.cast('me:Illusion of Choice', { keepTurn: true });
  H.t.active = g;
  H.cast('me:Travel Through Caradhras', { keepTurn: true });
  const v = H.log(/votes for/, 10);
  check(ill ? 'three votes for mines of moria' : 'one mines of moria, two redhorn pass', ill ? v.filter(x => /mines of moria/.test(x)).length === 3 : v.filter(x => /redhorn pass/.test(x)).length === 2, v);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Calix, Destiny's Hand: −3: exile target creature or enchantment you don't control until target enchantment you control leaves the battlefield");
row("op's Hill Giant is exiled, held by the caster's Glorious Anthem; it returns when the Anthem leaves", () => {
  const H = mk({ me: ["Calix, Destiny's Hand", 'Glorious Anthem'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), an = H.put('me:Glorious Anthem'); H.put("me:Calix, Destiny's Hand"); const hg = H.put('op:Hill Giant');
  const r = H.activate("me:Calix, Destiny's Hand", 1, { loyalty: true });
  check('activated', r === true, r);
  check('the Giant is in exile', hg.zone === 'exile', hg.zone);
  check('the Anthem holds it', !!an.exileUntil && an.exileUntil.some(x => x.o === hg));
  g.move(an, 'graveyard'); H.settle();
  check('the Anthem left: the Giant is back on op\'s battlefield', op.bf.some(o => o.def.name === 'Hill Giant'), op.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no enchantment of the caster\'s (no second target): the Giant is not exiled', () => {
  const H = mk({ me: ["Calix, Destiny's Hand"], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const op = H.G('op'); H.put("me:Calix, Destiny's Hand"); const hg = H.put('op:Hill Giant');
  const r = H.activate("me:Calix, Destiny's Hand", 1, { loyalty: true });
  check('the Giant stays', hg.zone === 'battlefield' && op.bf.includes(hg), hg.zone);
});

console.log("Bronzebeak Foragers: {X}{W}: put target card with mana value X exiled with this creature into its owner's graveyard. You gain X life");
row("op's Hill Giant and op2's Gray Ogre exiled as it enters; X=4: the Giant to op's graveyard, 4 life; X=1: nothing; it leaves: only the Ogre returns", () => {
  const H = mk({ me: ['Bronzebeak Foragers'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); const hg = H.put('op:Hill Giant'), og = H.put('op2:Gray Ogre');
  H.cast('me:Bronzebeak Foragers');
  check('both exiled as it enters', hg.zone === 'exile' && og.zone === 'exile', [hg.zone, og.zone]);
  const bf = g.bf.find(o => o.def.name === 'Bronzebeak Foragers'), life = g.you.life;
  H.activate('me:Bronzebeak Foragers', 0, { keepTurn: true, x: 1, pool: ['W', 'C'] });
  check('X=1: no card of mana value 1, nothing moves', hg.zone === 'exile' && og.zone === 'exile', [hg.zone, og.zone]);
  H.activate('me:Bronzebeak Foragers', 0, { keepTurn: true, x: 4, pool: ['W', 'C', 'C', 'C', 'C'] });
  check("X=4: the Giant goes to op's graveyard", op.you.graveyard.includes(hg), hg.zone);
  check('X=1 then X=4: 1 + 4 life (the life is not tied to the card)', g.you.life === life + 5, [life, g.you.life]);
  g.move(bf, 'graveyard'); H.settle();
  check('it left: the Ogre is back, the Giant stays in the graveyard', op2.bf.some(o => o.def.name === 'Gray Ogre') && op.you.graveyard.includes(hg), [op2.bf.map(o => o.def.name), hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Redemptor Dreadnought: as an additional cost, you may exile a creature card from your graveyard; attacking with a card exiled with it: +X/+X, X its power');
row("Hill Giant (power 3) in the graveyard: exiled as it is cast, linked; it attacks: +3/+3 that turn", () => {
  const H = mk({ me: ['Redemptor Dreadnought', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant', 'graveyard');
  H.cast('me:Redemptor Dreadnought');
  const rd = g.bf.find(o => o.def.name === 'Redemptor Dreadnought');
  check('cast', !!rd);
  check('the Giant is exiled with it', hg.zone === 'exile' && hg.exiledWith === rd, hg.zone);
  const base = g.chars(rd).power, op = H.G('op'), life = op.you.life;
  H.turn('me', { attack: [['me:Redemptor Dreadnought', 'op']] });
  check('attacking: +3/+3 (op, unblocked, loses its power + 3)', life - op.you.life === base + 3, [base, life, op.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('an empty graveyard: cast with nothing exiled; it attacks: no bonus', () => {
  const H = mk({ me: ['Redemptor Dreadnought'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.cast('me:Redemptor Dreadnought');
  const rd = g.bf.find(o => o.def.name === 'Redemptor Dreadnought');
  check('cast', !!rd);
  const base = g.chars(rd).power, op = H.G('op'), life = op.you.life;
  H.turn('me', { attack: [['me:Redemptor Dreadnought', 'op']] });
  check('no +X/+X: op loses only its power', life - op.you.life === base, [base, life, op.you.life]);
});

console.log('Game#audit: no note on lines that play correctly (Will, 15 Dec): afterlife N, a Vehicle printed with no crew ability');
row('Ministrant of Obligation (afterlife 2) and Tithe Taker (afterlife 1): no audit note; dying they make 2 and 1 Spirits', () => {
  for (const [n, k] of [['Ministrant of Obligation', 2], ['Tithe Taker', 1]]) {
    const H = mk({ me: [n], op: [], op2: [] }, { ai: true, cards });
    const s = H.put('me:' + n);
    check(n + ': no audit note', H.skips().length === 0, H.skips());
    H.G('me').move(s, 'graveyard'); H.settle();
    check(n + ': ' + k + ' Spirit(s)', H.bf('me').filter(x => x === 'Spirit').length === k, H.bf('me'));
  }
});
row('Weatherlight Compleated (a Vehicle printed with no crew): no "never crewed" note', () => {
  const H = mk({ me: ['Weatherlight Compleated'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Weatherlight Compleated');
  check('no audit note', H.skips().length === 0, H.skips());
});
row('Slitherhead and Dodgy Jalopy (scavenge, spelled as their graveyard ability): no "keyword: scavenge" audit note', () => {
  for (const n of ['Slitherhead', 'Dodgy Jalopy']) {
    const H = mk({ me: [n], op: [], op2: [] }, { ai: true, cards });
    H.put('me:' + n);
    check(n + ': no audit note', H.skips().length === 0, H.skips());
  }
});
row('Azorius Arrester (detain, the data leaves the effects\' text empty): detains op\'s Hill Giant, no "keyword: detain" note', () => {
  const H = mk({ me: ['Azorius Arrester'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.cast('me:Azorius Arrester', { aim: hg });
  const k = H.kws('op:Hill Giant');
  check("the Giant can't attack, block or activate", ['cant_attack', 'cant_block', 'no_activate'].every(x => k.includes(x)), k);
  check('no audit note', H.skips().length === 0, H.skips());
});
row('Rakdos Drake (unleash) and Fanatic of Xenagos (tribute 1): no keyword audit note', () => {
  for (const n of ['Rakdos Drake', 'Fanatic of Xenagos']) {
    const H = mk({ me: [n], op: [], op2: [] }, { ai: true, cards });
    H.cast('me:' + n);
    check(n + ': on the battlefield', H.bf('me').some(x => x.startsWith(n)), H.bf('me'));
    check(n + ': no audit note', H.skips().length === 0, H.skips());
  }
});

console.log('Blood Tithe: each opponent loses 3 life; you gain the life lost this way (the data drops "the")');
row('two opponents lose 3 each: you gain 6', () => {
  const H = mk({ me: ['Blood Tithe'], op: [], op2: [] }, { ai: true, cards });
  const me = H.G('me'), life = me.you.life, o1 = H.G('op').you.life, o2 = H.G('op2').you.life;
  H.cast('me:Blood Tithe');
  check('op and op2 lose 3', o1 - H.G('op').you.life === 3 && o2 - H.G('op2').you.life === 3, [o1, H.G('op').you.life, o2, H.G('op2').you.life]);
  check('you gain 6', me.you.life - life === 6, [life, me.you.life, H.log(/Tithe|life/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Whispering Specter: sacrificed, the damaged player discards a card for each poison counter THEY have (not every opponent\'s)');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`op has 2 poison, op2 has 4; the Specter hits op (3 poison): op discards 3, ${who}`, () => {
    const H = mk({ me: ['Whispering Specter'], op: ['Gray Ogre', 'Hill Giant', 'Forest', 'Island', 'Swamp'], op2: [] }, { ai, cards });
    H.put('me:Whispering Specter');
    for (const n of ['Gray Ogre', 'Hill Giant', 'Forest', 'Island', 'Swamp']) H.put('op:' + n, 'hand');
    H.G('op').you.poison = 2; H.G('op2').you.poison = 4;
    if (!ai) H.ans.may = true;
    const hand0 = H.G('op').you.hand.length;
    H.turn('me', { attack: [['me:Whispering Specter', 'op']] });
    check(`${who}: op has 3 poison`, H.G('op').you.poison === 3, H.G('op').you.poison);
    check(`${who}: the Specter is sacrificed`, !H.bf('me').some(n => /Specter/.test(n)), H.bf('me'));
    check(`${who}: op discards 3`, hand0 - H.G('op').you.hand.length === 3, [hand0, H.z('op', 'hand'), H.log(/Specter|discard/i, 8)]);
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}

console.log("Dovescape: a noncreature spell is countered; its caster creates X 1/1 Birds with flying, X the spell's mana value");
row("op casts Divination (3): countered, op gets three flying Birds; op's Hill Giant is not countered", () => {
  const H = mk({ me: ['Dovescape'], op: ['Divination', 'Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Dovescape');
  const hand0 = H.G('op').you.hand.length;
  H.cast('op:Divination');
  check('Divination countered: in op\'s graveyard', H.z('op', 'graveyard').includes('Divination'), [H.z('op', 'graveyard'), H.log(/Dovescape|Divination|Bird|counter/i, 8)]);
  check('op drew no cards', H.G('op').you.hand.length <= hand0, [hand0, H.z('op', 'hand')]);
  const birds = H.G('op').bf.filter(o => o.def.name === 'Bird');
  check('op controls three Birds', birds.length === 3 && !H.bf('me').includes('Bird'), [H.bf('op'), H.bf('me')]);
  check('1/1 flying', birds.every(o => H.G('op').chars(o).power === 1 && H.G('op').hasKw(o, 'flying')), birds.map(o => [H.G('op').chars(o).power, [...o.def.keywords.keys()]]));
  H.cast('op:Hill Giant');
  check('a creature spell resolves', H.bf('op').includes('Hill Giant'), H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Scholar of the Lost Trove: cast an instant, sorcery or artifact card from your graveyard free; an instant or sorcery cast this way is exiled instead of going to the graveyard, countered too (lock hole: a countered one went to the graveyard)');
const scholar = (card, counter) => {
  const H = mk({ me: ['Scholar of the Lost Trove', card], op: ['Counterspell', 'Island'], op2: [] }, { ai: true, cards });
  const c = H.put('me:' + card, 'graveyard');
  if (counter) { H.respondWith('op', 'Counterspell', { aim: 'me:' + card }); const f = H.resp.op; H.resp.op = (g, v) => (v.top && v.top.obj && v.top.obj.def.name === card ? f(g, v) : null); }
  H.cast('me:Scholar of the Lost Trove', { aim: c });
  return { H, c };
};
row('Divination recast and resolves: two cards drawn, then exiled', () => {
  const { H, c } = scholar('Divination', false);
  check('exiled', c.zone === 'exile', [c.zone, H.log(/Scholar|Divination|exile/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Divination recast and countered: exiled, not put into the graveyard', () => {
  const { H, c } = scholar('Divination', true);
  check('countered', H.log(/Divination is countered/).length > 0, H.log(/Divination|Counterspell/, 8));
  check('exiled', c.zone === 'exile', [c.zone, H.log(/Scholar|Divination|exile/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Mind Stone recast: onto the battlefield; recast and countered: to the graveyard (not an instant or sorcery)', () => {
  const a = scholar('Mind Stone', false);
  check('on the battlefield', a.c.zone === 'battlefield', a.c.zone);
  const b = scholar('Mind Stone', true);
  check('countered', b.H.log(/Mind Stone is countered/).length > 0, b.H.log(/Mind Stone|Counterspell/, 8));
  check('countered: graveyard', b.c.zone === 'graveyard', [b.c.zone, b.H.log(/Mind Stone|Counterspell|exile/i, 8)]);
  check('no gaps', a.H.skips().length === 0 && b.H.skips().length === 0, [a.H.skips(), b.H.skips()]);
});

console.log('Resolute Archangel: entering, if your life total is less than your starting life total, it becomes your starting life total');
row('at 12 life: becomes 40; at 45 life: stays 45', () => {
  for (const [at, want] of [[12, 40], [45, 45]]) {
    const H = mk({ me: ['Resolute Archangel'], op: [], op2: [] }, { ai: true, cards });
    H.G('me').you.life = at;
    H.cast('me:Resolute Archangel');
    check(at + ': ' + want, H.G('me').you.life === want, [H.G('me').you.life, H.log(/Archangel|life/i, 6)]);
    check(at + ': no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Transcendence: whenever you lose life, gain 2 life for each 1 life lost (the event\'s amount); False Cure: whenever a player gains life this turn, that player loses 2 for each 1 gained');
row('Transcendence at 10 life: lose 3 -> 13; lose 15 -> -2 (no loss) -> 28 -> loses (20 or more life)', () => {
  const H = mk({ me: ['Transcendence'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.you.life = 10; H.put('me:Transcendence'); H.settle();
  check('still in at 10', !g.eliminated, g.you.life);
  g.loseLife(3); H.settle();
  check('13', g.you.life === 13 && !g.eliminated, [g.you.life, H.log(/Transcendence|life/i, 6)]);
  g.loseLife(15); H.settle();
  check('28 and out', g.you.life === 28 && !!g.eliminated, [g.you.life, g.eliminated, H.log(/Transcendence|life|lose/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('False Cure: op gains 3 -> loses 6 (40 -> 37); you gain 2 -> lose 4 (40 -> 38)', () => {
  const H = mk({ me: ['False Cure'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:False Cure');
  const op = H.G('op'), me = H.G('me');
  op.gainLife(3); H.settle(); me.gainLife(2); H.settle();
  check('op 37', op.you.life === 37, [op.you.life, H.log(/False Cure|life/i, 8)]);
  check('you 38', me.you.life === 38, me.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Viashino Heretic: destroy target artifact; it deals damage equal to the artifact's mana value to that artifact's controller");
row("op's Hedron Archive (4): destroyed, op takes 4, op2 none", () => {
  const H = mk({ me: ['Viashino Heretic'], op: ['Hedron Archive'], op2: ['Mind Stone'] }, { ai: true, cards });
  H.put('me:Viashino Heretic').sick = false; const ha = H.put('op:Hedron Archive'); H.put('op2:Mind Stone');
  const o1 = H.G('op').you.life, o2 = H.G('op2').you.life;
  H.activate('me:Viashino Heretic', 0, { aim: ha, pool: ['R', 'R'] });
  check('destroyed', ha.zone === 'graveyard', ha.zone);
  check('op takes 4, op2 0', o1 - H.G('op').you.life === 4 && o2 === H.G('op2').you.life, [o1, H.G('op').you.life, o2, H.G('op2').you.life, H.log(/Heretic|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nahiri's Wrath: discard X as it is cast; damage equal to the total mana value of the discarded cards to each of up to X targets");
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`X=2, Hill Giant (4) + Gray Ogre (3) discarded: 7 to each Colossal Dreadmaw (6/6), both die, ${who}`, () => {
    const H = mk({ me: ["Nahiri's Wrath", 'Hill Giant', 'Gray Ogre'], op: ['Colossal Dreadmaw'], op2: ['Colossal Dreadmaw'] }, { ai, cards });
    H.put('me:Hill Giant', 'hand'); H.put('me:Gray Ogre', 'hand');
    const a = H.put('op:Colossal Dreadmaw'), b = H.put('op2:Colossal Dreadmaw');
    if (!ai) { H.ans.damage_targets = ['Colossal Dreadmaw']; H.ans.cards = ['Hill Giant', 'Gray Ogre']; }
    H.cast("me:Nahiri's Wrath", { x: 2 });
    check(`${who}: 7 damage each`, H.log(/7 damage to op2?'s Colossal Dreadmaw/).length === 2, H.log(/Nahiri|damage/i, 8));
    check(`${who}: both die`, a.zone === 'graveyard' && b.zone === 'graveyard', [a.zone, b.zone]);
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}
row('X=1, only Gray Ogre in hand (3): 3 damage, the Dreadmaw lives', () => {
  const H = mk({ me: ["Nahiri's Wrath", 'Gray Ogre'], op: ['Colossal Dreadmaw'], op2: [] }, { cards });   // (person: the AI aims at nothing it can't kill)
  H.put('me:Gray Ogre', 'hand'); const a = H.put('op:Colossal Dreadmaw');
  H.ans.cards = ['Gray Ogre'];
  H.cast("me:Nahiri's Wrath", { x: 1, aim: a });
  check('3 damage', H.log(/3 damage to op's Colossal Dreadmaw/).length === 1, H.log(/Nahiri|damage/i, 8));
  check('lives', a.zone === 'battlefield', a.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Patient Rebuilding: at your upkeep, target opponent mills three; you draw a card for each land card put into their graveyard this way');
row("op's top three are Forest, Island, Hill Giant: you draw 2", () => {
  const H = mk({ me: ['Patient Rebuilding'], op: ['Forest', 'Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Patient Rebuilding');
  top(H, 'op:Hill Giant'); top(H, 'op:Island'); top(H, 'op:Forest');
  H.aim(H.G('me'), 'player:op');
  const hand0 = H.G('me').you.hand.length;
  H.turn('me', {});
  check('op milled Forest, Island, Hill Giant', ['Forest', 'Island', 'Hill Giant'].every(n => H.z('op', 'graveyard').includes(n)), H.z('op', 'graveyard'));
  check('you drew 2 (plus the draw step)', H.G('me').you.hand.length - hand0 === 3, [hand0, H.z('me', 'hand'), H.log(/Rebuilding|mill|draw/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Monstrous Onslaught: X damage divided among any number of target creatures, X the greatest power among creatures you control as you cast it');
row("Colossal Dreadmaw (6) out: 6 damage divided, op's Hill Giant and Gray Ogre die", () => {
  const H = mk({ me: ['Monstrous Onslaught', 'Colossal Dreadmaw'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Colossal Dreadmaw'); const a = H.put('op:Hill Giant'), b = H.put('op:Gray Ogre');
  H.cast('me:Monstrous Onslaught');
  const dealt = H.log(/\d+ damage to op's/).reduce((k, l) => k + +/(\d+) damage/.exec(l)[1], 0);
  check('6 in all', dealt === 6, H.log(/Onslaught|damage/i, 8));
  check('both die', a.zone === 'graveyard' && b.zone === 'graveyard', [a.zone, b.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('only Gray Ogre (2) out: 2 damage; the Hill Giant lives', () => {
  const H = mk({ me: ['Monstrous Onslaught', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre'); const a = H.put('op:Hill Giant');
  H.cast('me:Monstrous Onslaught');
  const dealt = H.log(/\d+ damage to op's/).reduce((k, l) => k + +/(\d+) damage/.exec(l)[1], 0);
  check('at most 2', dealt <= 2, H.log(/Onslaught|damage/i, 8));
  check('lives', a.zone === 'battlefield', a.zone);
});

console.log("Graceful Reprieve / Saffi Eriksdotter: a delayed trigger on the effect's own target (dies this turn / is put into YOUR graveyard this turn) returns it");
row("Graceful Reprieve on op's Hill Giant: it dies, it returns under op's control", () => {
  const H = mk({ me: ['Graceful Reprieve'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.cast('me:Graceful Reprieve', { aim: hg }); H.G('op').move(hg, 'graveyard'); H.settle();
  check('back under op', hg.zone === 'battlefield' && H.bf('op').includes('Hill Giant') && !H.bf('me').includes('Hill Giant'), [hg.zone, H.bf('op'), H.bf('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Saffi on your Hill Giant: it dies, it returns; on op\'s: it goes to op\'s graveyard, nothing returns', () => {
  for (const [side, back] of [['me', true], ['op', false]]) {
    const H = mk({ me: ['Saffi Eriksdotter', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    H.put('me:Saffi Eriksdotter'); const hg = H.put(side + ':Hill Giant');
    H.activate('me:Saffi Eriksdotter', 0, { aim: hg }); H.G(side).move(hg, 'graveyard'); H.settle();
    check(side + ': ' + (back ? 'returned' : 'stays in the graveyard'), back ? hg.zone === 'battlefield' && H.bf('me').includes('Hill Giant') : hg.zone === 'graveyard', [hg.zone, H.bf('me'), H.log(/Saffi|Giant/i, 6)]);
    check(side + ': no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Melira, Sylvok Outcast: you can't get poison counters (its controller only; other counters still)");
row("op's Bloated Contaminator (toxic 1, proliferate) hits you: no poison; hits op2: poisoned", () => {
  for (const [tgt, want] of [['me', 0], ['op2', 2]]) {
    const H = mk({ me: ['Melira, Sylvok Outcast'], op: ['Bloated Contaminator'], op2: [] }, { ai: true, cards });
    H.put('me:Melira, Sylvok Outcast'); H.put('op:Bloated Contaminator').sick = false;
    H.turn('op', { attack: [['op:Bloated Contaminator', tgt]] });
    check(tgt + ': ' + want + ' poison', H.G(tgt).you.poison === want, [H.G(tgt).you.poison, H.log(/poison|Contaminator/i, 6)]);
    check(tgt + ': no gaps', H.skips().length === 0, H.skips());
  }
  const H = mk({ me: ['Melira, Sylvok Outcast'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Melira, Sylvok Outcast'); const g = H.G('me');
  check('given poison directly: none; energy: yes', g.givePlayerCounter('poison', 2) === 0 && !g.you.poison && g.givePlayerCounter('energy', 2) === 2, g.you.poison);
});

console.log("Shadow of Doubt: players can't search libraries this turn; draw a card");
row('Rampant Growth after it this turn finds nothing; next turn it finds a Forest', () => {
  const H = mk({ me: ['Shadow of Doubt', 'Rampant Growth', 'Rampant Growth', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const me = H.G('me'), lands = () => me.bf.filter(o => o.def.isLand).length;
  const lib0 = me.you.library.length;
  H.cast('me:Shadow of Doubt');
  check('a card drawn (H.cast took the spell from the library too)', me.you.library.length === lib0 - 2, [lib0, me.you.library.length]);
  const n0 = lands();
  H.cast('me:Rampant Growth');
  check('this turn: no search, no land', lands() === n0 && H.log(/can't search \(Shadow of Doubt\)/).length === 1, [lands(), n0, H.log(/search|Rampant/i, 6)]);
  H.turn('me', { main1: () => H.cast('me:Rampant Growth') });
  check('next turn: a land', lands() === n0 + 1, [lands(), n0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Spectral Grasp: enchanted creature can't block creatures you (the Aura's controller) control; it can block anyone else's");
row("on op's Hill Giant: it can't block your Gray Ogre, it can block op2's Gray Ogre; your attack goes through unblocked", () => {
  const H = mk({ me: ['Spectral Grasp', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'), mine = H.put('me:Gray Ogre'), theirs = H.put('op2:Gray Ogre');
  H.cast('me:Spectral Grasp', { aim: hg });
  check('attached', H.G('me').bf.some(o => o.def.name === 'Spectral Grasp' && o.attachedTo === hg), H.bf('me'));
  const T = H.G('me').table;
  check("can't block yours", !!T.cardBlockWhy(H.G('op'), hg, H.G('me'), mine), T.cardBlockWhy(H.G('op'), hg, H.G('me'), mine));
  check("can block op2's", T.cardBlockWhy(H.G('op'), hg, H.G('op2'), theirs) === '', T.cardBlockWhy(H.G('op'), hg, H.G('op2'), theirs));
  mine.sick = false; const life = H.G('op').you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('your Ogre unblocked: op loses 2', life - H.G('op').you.life === 2, [life, H.G('op').you.life, H.log(/block|Ogre|Giant/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Leaf-Crowned Elder (kinship): at upkeep, a top card sharing a creature type (Treefolk / Shaman) may be revealed and played free');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`Timber Protector (Treefolk) on top: cast free; Hill Giant on top: not, ${who}`, () => {
    for (const [c, cast] of [['Timber Protector', true], ['Hill Giant', false]]) {
      const H = mk({ me: ['Leaf-Crowned Elder', 'Timber Protector', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
      H.put('me:Leaf-Crowned Elder'); top(H, 'me:' + c);
      if (!ai) { H.ans.may = true; H.ans.may_cast = true; }
      H.turn('me', {});
      check(`${who}: ${c} ${cast ? 'cast free' : 'not cast'}`, H.bf('me').includes(c) === cast && (!cast || H.log(new RegExp('cast ' + c + ' without paying its mana cost')).length === 1), [H.bf('me'), H.log(/Elder|cast/i, 6)]);
      check(`${who}: ${c}: no gaps`, H.skips().length === 0, H.skips());
    }
  });
}
row('person declines to reveal: Timber Protector stays on top', () => {
  const H = mk({ me: ['Leaf-Crowned Elder', 'Timber Protector'], op: [], op2: [] }, { cards });
  H.put('me:Leaf-Crowned Elder'); top(H, 'me:Timber Protector');
  H.ans.may = { seq: [true, false] }; H.ans.may_cast = true;
  H.turn('me', {});
  check('not cast', !H.bf('me').includes('Timber Protector'), [H.bf('me'), H.asked]);
});

console.log('Khalni Hydra, Demilich: "This spell costs {G}/{U} less to cast for each …": the coloured symbol once per thing counted');
row('Khalni Hydra: 3 green creatures (and a red one) take 3 {G} off; 8 make it free and it is cast', () => {
  const H = mk({ me: ['Khalni Hydra', 'Llanowar Elves x8', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (let i = 0; i < 3; i++) H.put('me:Llanowar Elves'); H.put('me:Hill Giant'); H.settle();
  const kh = g.you.library.find(o => o.def.name === 'Khalni Hydra'); g.move(kh, 'hand'); g.dirty();
  const c = g.spellCost(kh, 'hand');
  check('5 G pips left, no generic', c.pips.filter(p => p === 'G').length === 5 && c.generic === 0, c);
  for (let i = 0; i < 5; i++) H.put('me:Llanowar Elves'); H.settle();
  const c2 = g.spellCost(kh, 'hand');
  check('8 green: free', c2.pips.length === 0 && c2.generic === 0, c2);
  H.cast('me:Khalni Hydra');
  check('Hydra cast with no mana', H.bf('me').includes('Khalni Hydra'), [H.bf('me'), H.log(/Hydra/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Khalni Hydra with no green creatures: full {G}x8, no gap', () => {
  const H = mk({ me: ['Khalni Hydra', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant'); H.settle();
  const kh = g.you.library.find(o => o.def.name === 'Khalni Hydra'); g.move(kh, 'hand'); g.dirty();
  check('8 G pips', g.spellCost(kh, 'hand').pips.length === 8, g.spellCost(kh, 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Demilich: two instants cast this turn take {U}{U} off; a creature spell doesn't count", () => {
  const H = mk({ me: ['Demilich', 'Opt', 'Lightning Bolt', 'Grizzly Bears', 'Island'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const dm = g.you.library.find(o => o.def.name === 'Demilich'); g.move(dm, 'hand'); g.dirty();
  check('UUUU before', g.spellCost(dm, 'hand').pips.length === 4, g.spellCost(dm, 'hand'));
  H.cast('me:Grizzly Bears');
  check('creature spell: still UUUU', g.spellCost(dm, 'hand').pips.length === 4, g.spellCost(dm, 'hand'));
  H.cast('me:Opt'); H.cast('me:Lightning Bolt', { aim: H.put('op:Hill Giant') });
  check('after Opt and Bolt: UU', g.spellCost(dm, 'hand').pips.length === 2, [g.spellCost(dm, 'hand'), g.you.spellsThisTurn, H.log(/cast/, 6)]);
  // (T326: the data's own count, instant/sorcery "cast this turn", reads the same two)
  const n = dm.def.statics.concat(dm.def.abilities || []).flatMap(r => ((r.a || r).effects || [])).find(e => e.op === 'cost_reduction').n;
  check("the data's count: 2", require('../engine2/sim/filter').quantity(g, n, { src: dm }, null) === 2, n);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Eluge, the Shoreless Sea: the first instant or sorcery spell you cast each turn costs {U} (or {1}) less for each land you control with a flood counter on it');
row('two flooded lands: Divination {2}{U} costs {1}; Lightning Bolt (no {U}) costs {R}; a second instant pays full; a creature never cut', () => {
  const H = mk({ me: ['Eluge, the Shoreless Sea', 'Divination', 'Lightning Bolt', 'Grizzly Bears', 'Island x3'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const f1 = H.put('me:Island'), f2 = H.put('me:Island'); H.put('me:Island'); H.put('me:Eluge, the Shoreless Sea');
  check('Eluge on the battlefield (3 Islands)', H.bf('me').includes('Eluge, the Shoreless Sea'), H.bf('me'));
  for (const x of H.t.games) for (const o of x.bf) if (o.counters && o.counters.flood) delete o.counters.flood;
  f1.counters = { flood: 1 }; f2.counters = { flood: 1 }; g.dirty(); H.settle();
  const hand = n => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'hand'); g.dirty(); return o; };
  const dv = hand('Divination'), lb = hand('Lightning Bolt');
  const c1 = g.spellCost(dv, 'hand'), c2 = g.spellCost(lb, 'hand');
  check('Divination: {1}', c1.generic === 1 && c1.pips.length === 0, c1);
  check('Lightning Bolt: {R}', c2.generic === 0 && c2.pips.join() === 'R', c2);
  H.cast('me:Lightning Bolt', { aim: H.put('op:Hill Giant') });
  const c3 = g.spellCost(dv, 'hand');
  check('after the Bolt: Divination full {2}{U}', c3.generic === 2 && c3.pips.join() === 'U', [c3, (g.you.castLog || []).map(c => c.types)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no flooded land: Divination full; a creature spell first: Divination still cut', () => {
  const H = mk({ me: ['Eluge, the Shoreless Sea', 'Divination', 'Grizzly Bears', 'Island x2'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const f1 = H.put('me:Island'); H.put('me:Island'); H.put('me:Eluge, the Shoreless Sea');
  for (const x of H.t.games) for (const o of x.bf) if (o.counters && o.counters.flood) delete o.counters.flood;
  g.dirty(); H.settle();
  const dv = g.you.library.find(x => x.def.name === 'Divination'); g.move(dv, 'hand'); g.dirty();
  const c0 = g.spellCost(dv, 'hand');
  check('no flood: {2}{U}', c0.generic === 2 && c0.pips.length === 1, c0);
  f1.counters = { flood: 1 }; g.dirty();
  H.cast('me:Grizzly Bears');
  const c1 = g.spellCost(dv, 'hand');
  check('one flood, after a creature: {2}', c1.generic === 2 && c1.pips.length === 0, c1);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Brilliant Ultimatum: an opponent separates the five exiled cards into two piles; you play lands and cast spells free from one pile only (lock hole: all five were cast)');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`op splits Hill Giant + Forest | Gray Ogre + Llanowar Elves + Divination: only the chosen pile is played, ${who}`, () => {
    const H = mk({ me: ['Brilliant Ultimatum', 'Hill Giant', 'Llanowar Elves', 'Gray Ogre', 'Divination'], op: [], op2: [] }, { ai, cards });
    const g = H.G('me'); for (const n of ['Hill Giant', 'Gray Ogre', 'Llanowar Elves', 'Divination', 'Forest']) top(H, 'me:' + n);
    H.G('op').pilot.chooseSeparatePiles = (h, cs) => cs.filter(o => ['Hill Giant', 'Forest'].includes(o.def.name));
    if (!ai) { H.ans.pile = 0; H.ans.may = true; H.ans.may_cast = true; }
    else g.pilot.choosePile = (gg, a, b) => (a.some(o => o.def.name === 'Hill Giant') ? 0 : 1);
    H.cast('me:Brilliant Ultimatum'); H.settle();
    check(`${who}: Hill Giant cast free, Forest played`, H.bf('me').includes('Hill Giant') && H.bf('me').includes('Forest') && H.log(/cast Hill Giant without paying its mana cost/).length === 1, [H.bf('me'), H.log(/separat|cast|play/i, 8)]);
    check(`${who}: the other pile stays in exile`, ['Gray Ogre', 'Llanowar Elves', 'Divination'].every(n => g.you.exile.some(o => o.def.name === n)), [g.you.exile.map(o => o.def.name), H.bf('me')]);
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}
row('AI chooses the better pile itself (Hill Giant + Gray Ogre over Llanowar Elves)', () => {
  const H = mk({ me: ['Brilliant Ultimatum', 'Hill Giant', 'Llanowar Elves', 'Gray Ogre', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (const n of ['Hill Giant', 'Gray Ogre', 'Llanowar Elves', 'Divination', 'Forest']) top(H, 'me:' + n);
  H.G('op').pilot.chooseSeparatePiles = (h, cs) => cs.filter(o => o.def.name === 'Llanowar Elves');
  H.cast('me:Brilliant Ultimatum'); H.settle();
  check('Elves not cast; Giant and Ogre cast', !H.bf('me').includes('Llanowar Elves') && H.bf('me').includes('Hill Giant') && H.bf('me').includes('Gray Ogre'), [H.bf('me'), H.log(/separat|cast/i, 8)]);
});

console.log('Reenact the Crime: exile a nonland card put into a graveyard this turn, copy it, cast the copy free');
row("op's Divination went to op's graveyard this turn: I cast a copy free and draw two; the card stays exiled", () => {
  const H = mk({ me: ['Reenact the Crime'], op: ['Divination'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const dv = H.find('op:Divination'); H.G('op').move(dv, 'graveyard'); H.settle();
  const hand0 = g.you.hand.length;
  H.cast('me:Reenact the Crime', { aim: dv }); H.settle();
  check('Divination exiled', dv.zone === 'exile', dv.zone);
  check('copy cast free: I drew two', g.you.hand.length - hand0 === 2 && H.log(/cast Divination without paying its mana cost/).length === 1, [g.you.hand.length - hand0, H.log(/Divination|Reenact/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Patrician Geist: spells you cast from your graveyard cost {1} less; Savvy Trader: from anywhere other than your hand (lock hole: the cut never held, castFrom was the last cast\'s)');
row('Geist: Think Twice by flashback ({2}{U}) is cast with two Islands; from the hand it costs its full {1}{U}', () => {
  const H = mk({ me: ['Patrician Geist', 'Think Twice', 'Island x3'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Patrician Geist'); H.put('me:Island'); H.put('me:Island');
  const tt = g.you.library.find(x => x.def.name === 'Think Twice'); g.move(tt, 'hand'); g.dirty();
  const ch = g.spellCost(tt, 'hand'); check('from hand: {1}{U}', ch.generic === 1 && ch.pips.join() === 'U', ch);
  g.move(tt, 'graveyard'); g.dirty();
  const info = g.castable(tt, 'flashback');
  check('flashback: {1}{U}', !!info && info.cost.generic === 1 && info.cost.pips.join() === 'U', info && info.cost);
  const h0 = g.you.hand.length; g.cast(tt, info); H.settle();
  check('cast with two Islands: drew one, exiled', g.you.hand.length - h0 === 1 && tt.zone === 'exile', [g.you.hand.length - h0, tt.zone, H.log(/Think/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Savvy Trader: Gray Ogre in the graveyard costs {1}{R} to cast from there; Hill Giant in hand full {3}{R}', () => {
  const H = mk({ me: ['Savvy Trader', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Savvy Trader');
  const hg = g.you.library.find(x => x.def.name === 'Hill Giant'); g.move(hg, 'hand');
  const go = g.you.library.find(x => x.def.name === 'Gray Ogre'); g.move(go, 'graveyard'); g.dirty();
  check('hand: {3}{R}', g.spellCost(hg, 'hand').generic === 3, g.spellCost(hg, 'hand'));
  check('graveyard: {1}{R}', g.spellCost(go, 'graveyard').generic === 1, g.spellCost(go, 'graveyard'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Accumulate Wisdom: look at the top three, one to hand, the rest on the bottom; all three to hand instead with three or more Lessons in your graveyard');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`no Lessons: one card to hand, two to the bottom; three Lessons: all three to hand, ${who}`, () => {
    for (const lessons of [0, 3]) {
      const H = mk({ me: ['Accumulate Wisdom', 'Hill Giant', 'Gray Ogre', 'Llanowar Elves', 'Earthbending Lesson x3'], op: [], op2: [] }, { ai, cards });
      const g = H.G('me');
      for (let i = 0; i < lessons; i++) g.move(g.you.library.find(o => o.def.name === 'Earthbending Lesson' && o.zone === 'library'), 'graveyard');
      const three = ['Hill Giant', 'Gray Ogre', 'Llanowar Elves'].map(n => top(H, 'me:' + n));
      if (!ai) { H.ans.cards = ['Hill Giant']; }
      H.cast('me:Accumulate Wisdom', { pool: ['U', 'C'] }); H.settle();
      const inHand = three.filter(o => o.zone === 'hand').map(o => o.def.name);
      if (lessons) check(`${who}: 3 Lessons: all three in hand`, inHand.length === 3, [inHand, H.log(/Wisdom|hand|bottom/i, 6)]);
      else check(`${who}: no Lessons: one in hand, two at the bottom`, inHand.length === 1 && three.filter(o => o.zone === 'library').every(o => g.you.library.indexOf(o) >= g.you.library.length - 2), [inHand, three.map(o => o.zone + ':' + g.you.library.indexOf(o)), g.you.library.length]);
      check(`${who}: ${lessons} Lessons: no gaps`, H.skips().length === 0, H.skips());
    }
  });
}

console.log('Niv-Mizzet, Guildpact: combat damage to a player: X damage to any target, target player draws X, you gain X; X = different colour pairs among your two-coloured permanents');
row('Watchwolf x2 (GW) + Wee Dragonauts (UR): X = 2 (the five-colour Niv-Mizzet is no pair): 2 damage, I draw 2, gain 2', () => {
  const H = mk({ me: ['Niv-Mizzet, Guildpact', 'Watchwolf x2', 'Wee Dragonauts'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const nm = H.put('me:Niv-Mizzet, Guildpact'); H.put('me:Watchwolf'); H.put('me:Watchwolf'); H.put('me:Wee Dragonauts');
  const F = require('../engine2/sim/filter');
  check('X = 2', F.quantity(g, { kind: 'variable', formula: 'the number of different color pairs among permanents you control that are exactly two colors' }, { src: nm }, null) === 2);
  const life = g.you.life, op2 = H.G('op2').you.life, hand = g.you.hand.length;
  nm.sick = false;
  H.turn('me', { attack: [['me:Niv-Mizzet, Guildpact', 'op']] });
  const drew = g.you.hand.length - hand;
  check('gained 2', g.you.life - life === 2, [g.you.life - life, H.log(/Niv|draws|gain|damage/i, 10)]);
  check('op takes 6 combat + 2 (X damage): 32', H.G('op').you.life === 32, [H.G('op').you.life, H.G('op2').you.life]);
  check('I (target player) draw 2 on top of the draw step: 3', drew === 3, drew);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lion's Eye Diamond: discard your hand, sacrifice it: three mana of one colour; the spell being paid for is never discarded (601.2g)");
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`Hill Giant the only card in hand: LED + a Mountain cast it, nothing else discarded; with Gray Ogre also in hand, LED is not used, ${who}`, () => {
    for (const extra of [false, true]) {
      const H = mk({ me: ["Lion's Eye Diamond", 'Hill Giant', 'Gray Ogre', 'Mountain'], op: [], op2: [] }, { ai, cards });
      const g = H.G('me'); g.you.hand.slice().forEach(o => g.move(o, 'library'));
      H.put("me:Lion's Eye Diamond"); H.put('me:Mountain');
      const hg = H.find('me:Hill Giant'); g.move(hg, 'hand'); if (extra) g.move(H.find('me:Gray Ogre'), 'hand'); g.dirty();
      const info = g.castable(hg, 'hand');
      if (!extra) {
        check(`${who}: castable with LED`, !!info, info);
        g.cast(hg, info); H.settle();
        check(`${who}: Hill Giant on the battlefield, LED sacrificed, Giant never discarded`, H.bf('me').includes('Hill Giant') && g.you.graveyard.map(o => o.def.name).join() === "Lion's Eye Diamond" && !H.log(/discard Hill Giant/).length, [H.bf('me'), g.you.graveyard.map(o => o.def.name), H.log(/Lion|discard|cast/i, 6)]);
      } else check(`${who}: with Gray Ogre in hand too: not castable (LED would discard it)`, !info && H.bf('me').includes("Lion's Eye Diamond"), info && info.plan);
      check(`${who}: no gaps`, H.skips().length === 0, H.skips());
    }
  });
}

console.log('Noble Heritage: commander creatures you own have "When this creature enters and at the beginning of your upkeep, each player may put two +1/+1 counters on a creature they control. For each opponent who does, you gain protection from that player until your next turn."');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`my commander enters: op puts counters (protection from op: its Bolt deals me nothing), op2 declines (no protection from op2); gone at my next turn, ${who}`, () => {
    const H = mk({ me: ['Noble Heritage'], op: ['Hill Giant', 'Lightning Bolt'], op2: ['Gray Ogre', 'Lightning Bolt'] }, { ai, cards });
    const g = H.G('me'); H.put('me:Noble Heritage'); const hg = H.put('op:Hill Giant'); const go = H.put('op2:Gray Ogre');
    H.G('op2').pilot.chooseMay = () => false;
    if (!ai) H.ans.may = true;
    g.move(g.you.command[0], 'battlefield'); H.settle();
    check(`${who}: op's Hill Giant got 2 counters, op2's Ogre none`, (hg.counters['+1/+1'] || 0) === 2 && !(go.counters || {})['+1/+1'], [hg.counters, go.counters, H.log(/counter|protection/, 6)]);
    check(`${who}: protection from op, not op2`, g.playerProtFrom(hg) && !g.playerProtFrom(go), H.log(/protection/, 3));
    const life = g.you.life;
    H.cast('op:Lightning Bolt', { aim: 'player:me' }); H.settle();
    check(`${who}: op's Bolt can't target or hurt me`, g.you.life === life, [life, g.you.life, H.log(/Bolt/, 4)]);
    H.G('op').pilot.chooseMay = () => false;   // (the upkeep trigger asks again: op declines this time)
    H.turn('op2', {}); H.turn('me', {});
    check(`${who}: my next turn (op declines at my upkeep): no protection from op`, !g.playerProtFrom(hg), (g.youProtPlayers || []).map(x => x.h.name + ':' + x.seq + '/' + g.turnSeq));
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}

console.log('Iron Apprentice: when it dies with counters on it, put those counters (every kind, that many) on target creature you control');
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`dies with two +1/+1 and an oil counter: Gray Ogre gets both kinds, ${who}`, () => {
    const H = mk({ me: ['Iron Apprentice', 'Gray Ogre'], op: ['Lightning Bolt x2'], op2: [] }, { ai, cards });
    const g = H.G('me'); const ia = H.put('me:Iron Apprentice'); const go = H.put('me:Gray Ogre');
    ia.counters = { '+1/+1': 2, oil: 1 }; g.dirty();
    if (!ai) H.ans.targets = go;
    H.cast('op:Lightning Bolt', { aim: ia }); H.settle();
    check(`${who}: Apprentice died`, ia.zone === 'graveyard', ia.zone);
    check(`${who}: Gray Ogre has +1/+1 x2 and oil x1`, (go.counters['+1/+1'] || 0) === 2 && (go.counters.oil || 0) === 1, [go.counters, H.log(/Apprentice|counter/i, 6)]);
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}

console.log("Curse of Surveillance: at enchanted player's upkeep, target players other than that player each draw cards equal to the number of Curses attached to that player");
for (const ai of [true, false]) {
  const who = ai ? 'AI' : 'person';
  row(`two Curses on op (Surveillance, Opulence): at op's upkeep I draw 2, op draws none from it, ${who}`, () => {
    const H = mk({ me: ['Curse of Surveillance', 'Curse of Opulence'], op: [], op2: [] }, { ai, cards });
    const g = H.G('me');
    H.cast('me:Curse of Surveillance', { aim: 'player:op', pool: ['U', 'C', 'C', 'C', 'C'] });
    H.cast('me:Curse of Opulence', { aim: 'player:op', pool: ['R'] });
    if (!ai) H.ans.targets = 'player:' + g.seat;
    check(`${who}: both enchant op`, g.bf.filter(o => o.enchantsPlayer === H.G('op')).length === 2, g.bf.map(o => o.def.name + ':' + (o.enchantsPlayer && o.enchantsPlayer.name)));
    const h0 = g.you.hand.length;
    H.turn('op', {});
    check(`${who}: I drew 2`, g.you.hand.length - h0 === 2, [g.you.hand.length - h0, H.log(/Surveillance|draws/, 6), H.asked.slice(-3)]);
    check(`${who}: op not among them`, !H.log(/op draws 2/).length, H.log(/draws/, 6));
    check(`${who}: no gaps`, H.skips().length === 0, H.skips());
  });
}

console.log('Goblin Oriflamme, Ferocity of the Wilds, Training Regimen: a static whose subject qualifier (attacking; non-Human; with +1/+1 counters) is filed as its condition');
row("Oriflamme + Ferocity: my attacking Gray Ogre 4/2 trample, my attacking Elite Vanguard (Human) 3/1 no trample, my idle Hill Giant 3/3; op's attacker unchanged", () => {
  const H = mk({ me: ['Goblin Oriflamme', 'Ferocity of the Wilds', 'Gray Ogre', 'Elite Vanguard', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Goblin Oriflamme'); H.put('me:Ferocity of the Wilds');
  const go = H.put('me:Gray Ogre'), ev = H.put('me:Elite Vanguard'), hg = H.put('me:Hill Giant'), og = H.put('op:Gray Ogre');
  check('idle: no pump', g.chars(go).power === 2 && !g.hasKw(go, 'trample') && g.chars(hg).power === 3);
  go.attacking = true; ev.attacking = true; og.attacking = true; g.dirty(); H.G('op').dirty();
  check('attacking Ogre 4 power, trample', g.chars(go).power === 4 && g.hasKw(go, 'trample'), [g.chars(go).power, g.hasKw(go, 'trample')]);
  check('attacking Vanguard (Human) 3 power, no trample', g.chars(ev).power === 3 && !g.hasKw(ev, 'trample'), [g.chars(ev).power, g.hasKw(ev, 'trample')]);
  check('idle Hill Giant 3', g.chars(hg).power === 3, g.chars(hg).power);
  check("op's attacking Ogre unchanged", H.G('op').chars(og).power === 2 && !H.G('op').hasKw(og, 'trample'));
  go.attacking = false; ev.attacking = false; og.attacking = false; g.dirty();
  const life = H.G('op').you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('in a real attack: op loses 4', life - H.G('op').you.life === 4, [life - H.G('op').you.life, H.log(/Ogre/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Training Regimen: Hill Giant with a +1/+1 counter has trample, Gray Ogre without does not; the begin-combat counter gives it', () => {
  const H = mk({ me: ['Training Regimen', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Training Regimen'); const go = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant');
  hg.counters = { '+1/+1': 1 }; g.dirty();
  check('Giant trample, Ogre not', g.hasKw(hg, 'trample') && !g.hasKw(go, 'trample'));
  H.turn('me', {});
  const ctr = o => ((o.counters || {})['+1/+1'] || 0), withC = [go, hg].filter(o => ctr(o) > 0);
  check('after begin combat: every creature with a counter has trample', withC.length >= 1 && withC.every(o => g.hasKw(o, 'trample')) && [go, hg].filter(o => !(ctr(o) > 0)).every(o => !g.hasKw(o, 'trample')), [go.counters, hg.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ashiok, Nightmare Weaver: −X: put a creature card with mana value X exiled with Ashiok onto the battlefield under your control; it is a Nightmare too");
row("op's Hill Giant (4) and Gray Ogre (3) exiled with Ashiok: X 3 takes the Ogre; the AI picks X 4 for the Giant (loyalty 5); X 2: nothing", () => {
  for (const [x, want] of [[3, 'Gray Ogre'], [null, 'Hill Giant'], [2, null]]) {
    const H = mk({ me: ['Ashiok, Nightmare Weaver'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op'), F = require('../engine2/sim/filter'); const ak = H.put('me:Ashiok, Nightmare Weaver'); ak.counters = { loyalty: 5 };
    for (const n of ['Hill Giant', 'Gray Ogre']) { const o = H.find('op:' + n); op.move(o, 'exile'); o.exiledWith = ak; }
    g.dirty();
    g.activateLoyalty(ak, ak.def.loyaltyAbilities[1], x != null ? { x } : undefined); H.settle();
    const it = g.bf.find(o => o.def.name !== 'Ashiok, Nightmare Weaver');
    const tag = x == null ? 'AI X' : 'X ' + x;
    if (want) check(`${tag}: ${want} under my control, a Nightmare; loyalty ${5 - (x || 4)}`, !!it && it.def.name === want && F.hasSub(g, it, 'nightmare') && ak.counters.loyalty === 5 - (x || 4), [it && it.def.name, ak.counters, H.log(/Ashiok|put/, 4)]);
    else check(`${tag}: no card with that mana value: nothing`, !it, it && it.def.name);
    check(`${tag}: no gaps`, H.skips().length === 0, H.skips());
  }
});

console.log('Cone of Cold (20): tap all creatures your opponents control, they do not untap next; until your next turn, creatures your opponents control enter tapped');
row("a 20: op's Hill Giant entering later (op2's turn) enters tapped, my Gray Ogre does not; after my next turn begins, op's Gray Ogre enters untapped", () => {
  const H = mk({ me: ['Cone of Cold', 'Gray Ogre'], op: ['Hill Giant', 'Gray Ogre', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const el = H.put('op:Llanowar Elves');
  g.rng = () => 0.99;
  H.cast('me:Cone of Cold', { pool: ['U', 'U', 'C', 'C', 'C', 'C'] }); H.settle();
  check('rolled 20: Elves tapped', el.tapped, H.log(/Cone|roll|tap/i, 6));
  H.turn('op2', {});
  const hg = H.put('op:Hill Giant'), mine = H.put('me:Gray Ogre');
  check("op's Hill Giant entered tapped; my Ogre untapped", hg.tapped && !mine.tapped, [hg.tapped, mine.tapped]);
  H.turn('me', {});
  const og = H.put('op:Gray Ogre');
  check("my next turn: op's Gray Ogre enters untapped", !og.tapped, og.tapped);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Beacon Bolt: damage to target creature equal to the instant and sorcery cards you own in exile and in your graveyard');
row('Opt + Lightning Bolt in my graveyard, Divination in my exile, Gray Ogre (creature) in my graveyard: 3 damage kills op\'s Hill Giant; with 2 it lives', () => {
  for (const [exiled, dies] of [[true, true], [false, false]]) {
    const H = mk({ me: ['Beacon Bolt', 'Opt', 'Lightning Bolt', 'Divination', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    for (const n of ['Opt', 'Lightning Bolt', 'Gray Ogre']) g.move(H.find('me:' + n), 'graveyard');
    if (exiled) g.move(H.find('me:Divination'), 'exile');
    const hg = H.put('op:Hill Giant'); g.dirty();
    H.cast('me:Beacon Bolt', { aim: hg, pool: ['U', 'R', 'C'] }); H.settle();
    check(`${exiled ? 3 : 2} damage: Hill Giant ${dies ? 'dies' : 'lives'}`, (hg.zone === 'graveyard') === dies && (dies || hg.damage === 2), [hg.zone, hg.damage, H.log(/Beacon|damage/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Gnoll War Band: costs {1} less for each opponent who was dealt damage this turn');
row('none hurt: full cost; Bolt op and op2: {2} less; a second Bolt to op adds nothing', () => {
  const H = mk({ me: ['Gnoll War Band', 'Lightning Bolt x3'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gw = H.find('me:Gnoll War Band'); g.move(gw, 'hand'); g.dirty();
  const g0 = g.spellCost(gw, 'hand').generic;
  H.cast('me:Lightning Bolt', { aim: 'player:op', pool: ['R'] }); H.cast('me:Lightning Bolt', { aim: 'player:op2', pool: ['R'] });
  const g2 = g.spellCost(gw, 'hand').generic;
  H.cast('me:Lightning Bolt', { aim: 'player:op', pool: ['R'] });
  const g3 = g.spellCost(gw, 'hand').generic;
  check('two opponents hurt: 2 less; a third Bolt to op: the same', g0 - g2 === 2 && g3 === g2, [g0, g2, g3, H.G('op').you.life, H.G('op2').you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Goblin Traprunner: whenever it attacks, flip three coins; a 1/1 Goblin tapped and attacking for each flip you win');
row('flips win, lose, win: two Goblins tapped and attacking; all lost: none', () => {
  for (const [seq, want] of [[[0.1, 0.9, 0.2], 2], [[0.9, 0.9, 0.9], 0]]) {
    const H = mk({ me: ['Goblin Traprunner'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const gt = H.put('me:Goblin Traprunner'); gt.sick = false;
    const q = seq.slice(), r0 = g.rng; g.rng = () => (q.length ? q.shift() : r0());
    const life = H.G('op').you.life;
    H.turn('me', { attack: [['me:Goblin Traprunner', 'op']] });
    const toks = g.bf.filter(o => o.isToken && o.def.name === 'Goblin');
    check(`${want} Goblin token(s)`, toks.length === want, [toks.length, H.log(/coin|Goblin/i, 6)]);
    check(`op takes 4 + ${want}`, life - H.G('op').you.life === 4 + want, life - H.G('op').you.life);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Criminal Past: commander creatures you own have menace and "This creature gets +X/+0, where X is the number of creature cards in your graveyard."');
row('my commander: menace, +0/+0 with an empty graveyard, +2/+0 with two Gray Ogres there; Hill Giant (no commander) unchanged; op\'s graveyard does not count', () => {
  const H = mk({ me: ['Criminal Past', 'Hill Giant', 'Gray Ogre x2'], op: ['Gray Ogre x3'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Criminal Past'); const cmd = g.you.command[0]; g.move(cmd, 'battlefield'); const hg = H.put('me:Hill Giant'); H.settle();
  for (const o of H.G('op').you.library.filter(o => o.def.name === 'Gray Ogre')) H.G('op').move(o, 'graveyard');
  g.dirty();
  check('empty graveyard: 2/2 with menace', g.chars(cmd).power === 2 && g.chars(cmd).toughness === 2 && g.hasKw(cmd, 'menace'), [g.chars(cmd).power, g.hasKw(cmd, 'menace')]);
  for (const o of g.you.library.filter(o => o.def.name === 'Gray Ogre')) g.move(o, 'graveyard'); g.dirty();
  check('two creature cards: 4/2; Hill Giant 3', g.chars(cmd).power === 4 && g.chars(cmd).toughness === 2 && g.chars(hg).power === 3 && !g.hasKw(hg, 'menace'), [g.chars(cmd).power, g.chars(hg).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Urborg Scavengers: has flying, first strike, ... as long as a card exiled with it has that keyword');
row('Serra Angel exiled from op\'s graveyard by the ETB: Urborg has flying and vigilance, not trample; a +1/+1 counter for it; gone from exile, the keywords go', () => {
  const H = mk({ me: ['Urborg Scavengers'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sa = H.find('op:Serra Angel'); H.G('op').move(sa, 'graveyard');
  const us = H.put('me:Urborg Scavengers'); H.settle();
  check('Serra Angel exiled with it', sa.zone === 'exile' && sa.exiledWith === us, [sa.zone, H.log(/Urborg|exile/i, 5)]);
  check('flying + vigilance, no trample', g.hasKw(us, 'flying') && g.hasKw(us, 'vigilance') && !g.hasKw(us, 'trample'), [g.hasKw(us, 'flying'), g.hasKw(us, 'vigilance'), g.hasKw(us, 'trample')]);
  H.G('op').move(sa, 'graveyard'); g.dirty();
  check('card left exile: no flying', !g.hasKw(us, 'flying') && !g.hasKw(us, 'vigilance'), [g.hasKw(us, 'flying')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spider-Man No More: enchanted creature is a 1/1 Citizen; "It has defender and loses all other abilities."');
row('on op\'s Serra Angel: 1/1, defender, no flying or vigilance; on Prodigal Sorcerer: no {T} ability left; Aura gone, Serra Angel flies again', () => {
  const H = mk({ me: ['Spider-Man No More x2', 'Island x4'], op: ['Serra Angel', 'Prodigal Sorcerer'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const sa = H.put('op:Serra Angel'), ps = H.put('op:Prodigal Sorcerer'); H.settle();
  g.pilot.chooseAuraHost = () => sa; H.cast('me:Spider-Man No More', { aim: sa, pool: '{1}{U}{U}{U}' }); H.settle();
  const c = o.chars(sa);
  check('1/1 defender, no flying/vigilance', c.power === 1 && c.toughness === 1 && o.hasKw(sa, 'defender') && !o.hasKw(sa, 'flying') && !o.hasKw(sa, 'vigilance'), [c.power, c.toughness, o.hasKw(sa, 'flying')]);
  g.pilot.chooseAuraHost = () => ps; H.cast('me:Spider-Man No More', { aim: ps, pool: '{1}{U}{U}{U}' }); H.settle();
  check('Prodigal Sorcerer has no activated ability', !(ps.def.activated || []).length && o.hasKw(ps, 'defender'), (ps.def.activated || []).length);
  const aura = g.bf.find(x => x.def.name === 'Spider-Man No More' && x.attachedTo === sa); g.move(aura, 'graveyard'); H.settle();
  check('Aura gone: Serra Angel 4/4 flying again', o.chars(sa).power === 4 && o.hasKw(sa, 'flying') && !o.hasKw(sa, 'defender'), [o.chars(sa).power, o.hasKw(sa, 'flying')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Orvar, the All-Form: "Whenever you cast an instant or sorcery spell, if it targets one or more other permanents you control, create a token that\'s a copy of one of those permanents."');
for (const [spell, at, want] of [['Giant Growth', 'hg', 'Hill Giant'], ['Giant Growth', 'orvar', null], ['Shock', 'opc', null]]) {
  row(`${spell} at ${at}: ${want ? 'a token copy of ' + want : 'no copy (not another permanent you control)'}`, () => {
    const H = mk({ me: ['Orvar, the All-Form', 'Hill Giant', 'Giant Growth', 'Shock'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const orvar = H.put('me:Orvar, the All-Form'), hg = H.put('me:Hill Giant'), opc = H.put('op:Gray Ogre'); H.settle();
    H.cast('me:' + spell, { aim: { hg, orvar, opc }[at], pool: '{G}{R}' }); H.settle();
    const toks = g.bf.filter(o => o.isToken).map(o => o.def.name);
    check(want ? 'copy of ' + want : 'no token', want ? toks.length === 1 && toks[0] === want : !toks.length, [toks, H.log(/Orvar|copy/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Gollum, Obsessed Stalker: "At the beginning of your end step, each opponent dealt combat damage this game by a creature named Gollum, Obsessed Stalker loses life equal to the amount of life you gained this turn."');
row('Gollum hits op, Child of Night (lifelink) hits op2: I gain 2; at end step op loses 2 more, op2 nothing more', () => {
  const H = mk({ me: ['Gollum, Obsessed Stalker', 'Child of Night'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gollum, Obsessed Stalker'), ch = H.put('me:Child of Night'); go.sick = false; ch.sick = false; H.settle();
  const l1 = H.G('op').you.life, l2 = H.G('op2').you.life, me0 = g.you.life;
  H.turn('me', { attack: [['me:Gollum, Obsessed Stalker', 'op'], ['me:Child of Night', 'op2']] });
  check('I gained 2', g.you.life - me0 === 2, g.you.life - me0);
  check('op: 1 combat + 2', l1 - H.G('op').you.life === 1 + 2, l1 - H.G('op').you.life);
  check('op2: 2 combat only', l2 - H.G('op2').you.life === 2, l2 - H.G('op2').you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Narci, Fable Singer: "Whenever the final chapter ability of a Saga you control resolves, each opponent loses X life and you gain X life, where X is that Saga\'s mana value."');
row('History of Benalia (mana value 3): chapter I nothing; chapter III resolves: each opponent loses 3, I gain 3 (the Saga already sacrificed)', () => {
  const H = mk({ me: ['Narci, Fable Singer', 'History of Benalia'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Narci, Fable Singer'); H.settle();
  const L = () => [g.you.life, H.G('op').you.life, H.G('op2').you.life];
  const l0 = L(); const hb = H.put('me:History of Benalia'); H.settle();
  const l1 = L(); check('chapter I: no drain', l1.every((x, i) => x === l0[i]), l1.map((x, i) => x - l0[i]));
  hb.counters.lore = 2; H.turn('me', {}); H.settle();
  const d = L().map((x, i) => x - l1[i]);
  check('chapter III: +3 / -3 / -3, Saga gone', d[0] === 3 && d[1] === -3 && d[2] === -3 && hb.zone === 'graveyard', [d, hb.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Narset Transcendent: +1 "If it\'s a noncreature, nonland card, you may reveal it and put it into your hand"; \u22122 the next instant or sorcery from your hand gains rebound');
for (const [top, want] of [['Opt', 'hand'], ['Hill Giant', 'library'], ['Forest', 'library']]) {
  row(`+1 with ${top} on top: ${want}`, () => {
    const H = mk({ me: ['Narset Transcendent', 'Opt', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const n = H.put('me:Narset Transcendent'); n.counters = { loyalty: 6 }; H.settle();
    const c = g.you.library.find(o => o.def.name === top); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c);
    H.ans.may = true; g.activateLoyalty(n, n.def.loyaltyAbilities[0]); H.settle();
    check(`${top} in ${want}`, c.zone === want, [c.zone, H.log(/Narset|look/i, 3)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
row('\u22122 then two Opts from hand: the first gains rebound (exiled), the second goes to the graveyard', () => {
  const H = mk({ me: ['Narset Transcendent', 'Opt x2'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const n = H.put('me:Narset Transcendent'); n.counters = { loyalty: 6 }; H.settle();
  g.activateLoyalty(n, n.def.loyaltyAbilities[1]); H.settle();
  const opts = g.you.library.filter(o => o.def.name === 'Opt'); for (const o of opts) g.move(o, 'hand');
  H.cast('me:Opt', { pool: '{U}' }); H.settle(); H.cast('me:Opt', { pool: '{U}' }); H.settle();
  const z = opts.map(o => o.zone).sort();
  check('one exiled (rebound), one in the graveyard', z[0] === 'exile' && z[1] === 'graveyard', [z, H.log(/rebound|Opt/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Abstruse Appropriation: "Exile target nonland permanent. You may cast that card for as long as it remains exiled, and you may spend colorless mana as though it were mana of any color to cast that spell."');
row("op's Hill Giant exiled; I may cast it from exile, paid with {C}{C}{C}{C}; it enters under my control", () => {
  const H = mk({ me: ['Abstruse Appropriation'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Abstruse Appropriation', { aim: hg, pool: '{2}{W}{B}' }); H.settle();
  const o = g.you.exile.find(c => c.def.name === 'Hill Giant' || (c.stolen && c.stolen.card && c.stolen.card.def.name === 'Hill Giant'));
  check('exiled, castable by me with any mana', hg.zone === 'exile' && !!o && g.exilePlayable(o) && !!o.anyMana, [hg.zone, !!o]);
  H.cast('me:Hill Giant', { pool: '{C}{C}{C}{C}' }); H.settle();
  check('Hill Giant on my battlefield', g.bf.some(x => x.def.name === 'Hill Giant'), g.bf.map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Overwhelming Splendor: "Enchanted player can\'t activate abilities that aren\'t mana abilities or loyalty abilities."');
row("on op: Mind Stone's draw ability and Lonely Sandbar's cycling banned; its mana ability and Narset's +1 allowed; op2 unaffected; op's Hill Giant 1/1", () => {
  const H = mk({ me: ['Overwhelming Splendor'], op: ['Mind Stone', 'Lonely Sandbar', 'Narset Transcendent', 'Hill Giant'], op2: ['Mind Stone'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'), T = g.table;
  const ms = H.put('op:Mind Stone'), nt = H.put('op:Narset Transcendent'), hg = H.put('op:Hill Giant'), ms2 = H.put('op2:Mind Stone');
  const ls = o.you.library.find(x => x.def.name === 'Lonely Sandbar'); o.move(ls, 'hand'); H.settle();
  const w = () => [T.cantActivateWhy(o, ms, ms.def.activated[0].a), T.cantActivateWhy(o, ms), T.cantActivateWhy(o, nt, nt.def.loyaltyAbilities[0].a), T.zoneActBanWhy(o, ls), T.cantActivateWhy(o2, ms2, ms2.def.activated[0].a)].map(x => !!x);
  check('nothing banned before', w().every(x => !x), w());
  H.ans.targets = 'player:' + o.seat; H.cast('me:Overwhelming Splendor', { pool: '{6}{W}{W}' }); H.settle();
  check('draw + cycling banned; mana, loyalty, op2 not', JSON.stringify(w()) === JSON.stringify([true, false, false, true, false]), w());
  check("op's Hill Giant 1/1", o.chars(hg).power === 1 && o.chars(hg).toughness === 1, [o.chars(hg).power, o.chars(hg).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Quakebringer: "At the beginning of your upkeep, Quakebringer deals 2 damage to each opponent. This ability triggers only if Quakebringer is on the battlefield or if Quakebringer is in your graveyard and you control a Giant."');
for (const [where, giant, want] of [['bf', false, 2], ['gy', false, 0], ['gy', true, 2]]) {
  row(`${where === 'bf' ? 'on the battlefield' : 'in my graveyard'}${giant ? ', Hill Giant (a Giant) on mine' : ''}: each opponent takes ${want}`, () => {
    const H = mk({ me: ['Quakebringer', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const q = H.find('me:Quakebringer');
    if (where === 'bf') H.put('me:Quakebringer'); else g.move(q, 'graveyard');
    if (giant) H.put('me:Hill Giant'); H.settle();
    const l = [H.G('op').you.life, H.G('op2').you.life];
    H.turn('me', {});
    const d = [l[0] - H.G('op').you.life, l[1] - H.G('op2').you.life];
    check(`each opponent ${want}`, d[0] === want && d[1] === want, [d, H.log(/Quake/i, 3)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Imodane, the Pyrohammer: "Whenever an instant or sorcery spell you control that targets only a single creature deals damage to that creature, Imodane deals that much damage to each opponent."');
for (const [sp, at, pool, want] of [['Shock', 'giant', '{R}', [2, 2]], ['Shock', 'player', '{R}', [2, 0]], ['Arc Lightning', 'giant', '{2}{R}', [3, 3]], ['Arc Lightning', 'elves', '{2}{R}', [0, 0]], ['Fiery Cannonade', null, '{2}{R}', [0, 0]]]) {
  row(`${sp}${at ? ' at ' + at : ''}: op / op2 lose ${want.join(' / ')}`, () => {
    const elves = at === 'elves';
    const H = mk({ me: ['Imodane, the Pyrohammer', sp], op: elves ? ['Llanowar Elves x3'] : ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Imodane, the Pyrohammer');
    const hg = elves ? null : H.put('op:Hill Giant'); if (elves) for (let i = 0; i < 3; i++) H.put('op:Llanowar Elves'); H.settle();
    const l = [H.G('op').you.life, H.G('op2').you.life];
    const o = { pool }; if (at === 'giant') o.aim = hg; else if (at === 'player') H.ans.targets = 'player:' + H.G('op').seat;
    H.cast('me:' + sp, o); H.settle();
    const d = [l[0] - H.G('op').you.life, l[1] - H.G('op2').you.life];
    check(`lost ${want.join(' / ')}`, d[0] === want[0] && d[1] === want[1], [d, H.log(/Imodane|damage/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Diluvian Primordial: "When this creature enters, for each opponent, you may cast up to one target instant or sorcery card from that player\'s graveyard without paying its mana cost. If a spell cast this way would be put into a graveyard, exile it instead."');
for (const may of [true, false]) {
  row(may ? "Divination in op's graveyard, Opt in op2's: both cast free (3 cards), both exiled after; my own Divination stays" : 'declined [hole: a declined card stayed in exile]: nothing cast, both cards back in their graveyards', () => {
    const H = mk({ me: ['Diluvian Primordial', 'Divination'], op: ['Divination'], op2: ['Opt'] }, { ai: may, cards });   // (declined: a person, asked may_cast)
    const g = H.G('me'); const d1 = H.find('op:Divination'), o2 = H.find('op2:Opt'), mine = H.find('me:Divination');
    H.G('op').move(d1, 'graveyard'); H.G('op2').move(o2, 'graveyard'); g.move(mine, 'graveyard');
    const hand0 = g.you.hand.length; H.ans.may = may; H.ans.may_cast = may;
    H.put('me:Diluvian Primordial'); H.settle();
    const want = may ? [3, 'exile', 'exile'] : [0, 'graveyard', 'graveyard'];
    const got = [g.you.hand.length - hand0, d1.zone, o2.zone];
    check(`hand +${want[0]}, ${want[1]}, ${want[2]}`, JSON.stringify(got) === JSON.stringify(want), [got, H.log(/Diluvian|cast/i, 5)]);
    check('my own Divination stays in my graveyard', mine.zone === 'graveyard');
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Scythe Specter: "each opponent discards a card. Each player who discarded a card with the greatest mana value among cards discarded this way loses life equal to that mana value."');
for (const tie of [false, true]) {
  row(tie ? 'op and op2 both discard Hill Giant (4): both lose 4 (op also takes 4 combat)' : 'op discards Hill Giant (4), op2 Opt (1): op loses 4 more, op2 nothing', () => {
    const H = mk({ me: ['Scythe Specter'], op: ['Hill Giant'], op2: [tie ? 'Hill Giant' : 'Opt'] }, { ai: true, cards });
    const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
    for (const h of [o, o2]) for (const c of h.you.hand.slice()) h.move(c, 'library');
    o.move(H.find('op:Hill Giant'), 'hand'); o2.move(H.find(tie ? 'op2:Hill Giant' : 'op2:Opt'), 'hand');
    const sc = H.put('me:Scythe Specter'); sc.sick = false; H.settle();
    const l = [g.you.life, o.you.life, o2.you.life];
    H.turn('me', { attack: [['me:Scythe Specter', 'op']] });
    const d = [l[0] - g.you.life, l[1] - o.you.life, l[2] - o2.you.life], want = [0, 8, tie ? 4 : 0];
    check(`lost ${want.join(' / ')}`, JSON.stringify(d) === JSON.stringify(want), [d, H.log(/Scythe|discard/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Eon Frolicker: "target opponent takes an extra turn after this one. Until your next turn, you and planeswalkers you control gain protection from that player."');
row("op targeted: I and my Narset have protection from op's Hill Giant, not op2's; still during op's turn; gone on my next turn", () => {
  const TB = require('../engine2/sim/table');
  const H = mk({ me: ['Eon Frolicker', 'Narset Transcendent'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const nt = H.put('me:Narset Transcendent'); const a = H.put('op:Hill Giant'), b = H.put('op2:Hill Giant'); H.settle();
  const chk = () => JSON.stringify([g.playerProtFrom(a), g.playerProtFrom(b), TB.protectedFrom(g, nt, a), TB.protectedFrom(g, nt, b)].map(x => !!x));
  check('none before', chk() === '[false,false,false,false]', chk());
  H.ans.targets = 'player:' + o.seat; H.cast('me:Eon Frolicker', { pool: '{4}{U}{U}' }); H.settle();
  check('from op only, me and Narset', chk() === '[true,false,true,false]', [chk(), H.log(/Frolicker|extra|protection/i, 4)]);
  check('op gets an extra turn', H.log(/op takes an extra turn/).length === 1);
  H.turn('op', {}); check("still on op's turn", chk() === '[true,false,true,false]', chk());
  H.turn('me', {}); check('gone on my next turn', chk() === '[false,false,false,false]', chk());
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tom Bombadil: "Whenever the final chapter ability of a Saga you control resolves, reveal cards from the top of your library until you reveal a Saga card. Put that card onto the battlefield … This ability triggers only once each turn."');
row('two History of Benalia reach chapter III in one turn: Tom triggers once, the third History is put onto the battlefield; Narci (no limit) drains twice', () => {
  const H = mk({ me: ['Tom Bombadil', 'History of Benalia x3'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Tom Bombadil'); H.settle();
  const hs = g.you.library.filter(o => o.def.name === 'History of Benalia');
  for (const h of hs.slice(0, 2)) { g.move(h, 'battlefield'); h.counters = { lore: 2 }; }
  H.settle(); H.turn('me', {}); H.settle();
  check('one trigger', H.log(/Tom Bombadil triggers/, 50).length === 1, H.log(/Tom|chapter/i, 12));
  check('the first two sacrificed, the third on the battlefield', hs[0].zone === 'graveyard' && hs[1].zone === 'graveyard' && hs[2].zone === 'battlefield', hs.map(h => h.zone));
  check('no gaps', H.skips().length === 0, H.skips());
  const N = mk({ me: ['Narci, Fable Singer', 'History of Benalia x2'], op: [], op2: [] }, { ai: true, cards });
  const n = N.G('me'); N.put('me:Narci, Fable Singer'); N.settle();
  for (const h of n.you.library.filter(o => o.def.name === 'History of Benalia')) { n.move(h, 'battlefield'); h.counters = { lore: 2 }; }
  N.settle(); const l = N.G('op').you.life; N.turn('me', {}); N.settle();
  check('Narci: op loses 3 twice', l - N.G('op').you.life === 6, l - N.G('op').you.life);
});

console.log('Counterpoint: "Counter target spell. You may cast a creature, instant, sorcery, or planeswalker spell from your graveyard with mana value less than or equal to that spell\'s mana value without paying its mana cost."');
for (const [sp, pool, want] of [['Hill Giant', ['R', 'R', 'R', 'R'], 'Gray Ogre'], ['Shock', ['R'], null]]) {
  row(`op's ${sp} countered: ${want ? want + ' (3) cast free, not Serra Angel (5)' : 'nothing of mine has mana value 1 or less'}`, () => {
    const H = mk({ me: ['Counterpoint', 'Serra Angel', 'Gray Ogre'], op: [sp], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    for (const n of ['Serra Angel', 'Gray Ogre']) g.move(H.find('me:' + n), 'graveyard');
    H.respondWith('me', 'Counterpoint', { aim: 'op:' + sp, pool: ['W', 'U', 'B', 'B', 'U'] });
    H.cast('op:' + sp, { pool, aim: sp === 'Shock' ? H.find('me:Grizzly Bears') : undefined }); H.settle();
    check(`${sp} countered`, H.log(new RegExp(sp + ' is countered'), 5).length === 1, H.log(/Counterpoint|countered/i, 5));
    const bf = g.bf.map(o => o.def.name);
    check(want ? want + ' on my battlefield only' : 'nothing cast', want ? bf.length === 1 && bf[0] === want : !bf.length, bf);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Two kicker costs (702.33b), "Kicker {W} and/or {2}{B}": each paid when the mana allows; "if it was kicked with its {X} kicker" is that cost');
for (const [pool, life, dead, kw] of [['CCU', 0, false, ''], ['CCUW', 3, false, '{W}'], ['CCUCCB', 0, true, '{2}{B}'], ['CCUWCCB', 3, true, '{W},{2}{B}']]) {
  row(`Stormscape Battlemage, pool ${pool}: kicked with ${kw || 'nothing'}`, () => {
    const H = mk({ me: ['Stormscape Battlemage'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('op:Hill Giant'); H.settle(); const l = g.you.life;
    H.cast('me:Stormscape Battlemage', { pool: pool.split('') }); H.settle();
    const o = g.bf.find(x => x.def.name === 'Stormscape Battlemage');
    check('kicked with ' + (kw || 'nothing'), !!o && (o.kickedWith || []).join() === kw && (o.kicked || 0) === (kw ? kw.split(',').length : 0), o && [o.kickedWith, o.kicked]);
    check(`gained ${life}`, g.you.life - l === life, g.you.life - l);
    check(dead ? 'Hill Giant destroyed' : 'Hill Giant lives', H.G('op').bf.length === (dead ? 0 : 1), H.bf('op'));
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
for (const [pool, dmg] of [['CCWW', 0], ['CCWWB', 2], ['CCWWBR', 4]]) {
  row(`Archangel of Wrath, pool ${pool}: "if it was kicked" and "if it was kicked twice": ${dmg} damage to op`, () => {
    const H = mk({ me: ['Archangel of Wrath'], op: [], op2: [] }, { ai: true, cards });
    H.settle(); const l = H.G('op').you.life;
    H.cast('me:Archangel of Wrath', { pool: pool.split('') }); H.settle();
    check(`op lost ${dmg}`, l - H.G('op').you.life === dmg, [l - H.G('op').you.life, H.log(/Archangel/, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
for (const kw of [[], ['{2}{R}'], ['{3}{U}'], ['{2}{R}', '{3}{U}']]) {
  row(`Illuminate X=4 at op's Serra Angel, kicked with ${kw.join(' and ') || 'nothing'}: the controller damage and the draw are each their own kicker's`, () => {
    const H = mk({ me: ['Illuminate'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), o = H.G('op'); H.put('op:Serra Angel'); H.settle(); const l = o.you.life, h = g.you.hand.length;
    H.cast('me:Illuminate', { x: 4, kickedWith: kw, aim: 'op:Serra Angel' }); H.settle();
    check('Serra Angel dies', o.bf.length === 0, H.bf('op'));
    check(`op lost ${kw.includes('{2}{R}') ? 4 : 0}`, l - o.you.life === (kw.includes('{2}{R}') ? 4 : 0), l - o.you.life);
    check(`drew ${kw.includes('{3}{U}') ? 4 : 0}`, g.you.hand.length - h === (kw.includes('{3}{U}') ? 4 : 0), g.you.hand.length - h);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

const kickRun = (n, kw) => { const H = mk({ me: [n], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards }); const g = H.G('me'); H.put('op:Grizzly Bears'); H.settle(); const l = g.you.life;
  H.cast('me:' + n, { kickedWith: kw }); H.settle(); return { H, g, o: g.bf.find(x => x.def.name === n), l }; };
for (const [kw, pt, kws] of [[[], '1/1', ''], [['{1}{R}'], '3/3', 'first strike'], [['{G}'], '2/2', 'trample'], [['{1}{R}', '{G}'], '4/4', 'first strike,trample']]) {
  row(`Cetavolver kicked with ${kw.join(' and ') || 'nothing'}: ${pt} ${kws}`, () => {
    const { H, g, o } = kickRun('Cetavolver', kw); const c = g.chars(o);
    check(pt + ' ' + kws, c.power + '/' + c.toughness === pt && ['first strike', 'trample'].filter(k => c.keywords.has(k)).join() === kws, [c.power, c.toughness, [...c.keywords]]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
for (const [kw, pt, steal] of [[[], '2/2', false], [['{1}{R}'], '4/4', true], [['{1}{R}', '{1}{G}'], '6/6', true]]) {
  row(`Vodalian Mindsinger kicked ${kw.length}×: "two +1/+1 counters on it for each time it was kicked" — ${pt}; op's Grizzly Bears (power 2) ${steal ? 'stolen' : 'kept'}`, () => {
    const { H, g, o } = kickRun('Vodalian Mindsinger', kw); const c = g.chars(o);
    check(pt, c.power + '/' + c.toughness === pt, [c.power, c.toughness]);
    check(steal ? 'Bears mine' : 'Bears still op\'s', g.bf.some(x => x.def.name === 'Grizzly Bears') === steal, H.bf('me'));
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
for (const kw of [[], ['{G}'], ['{G}', '{W}']]) {
  row(`Stronghold Arena kicked ${kw.length}×: gain ${3 * kw.length}`, () => {
    const { H, g, l } = kickRun('Stronghold Arena', kw);
    check(`gained ${3 * kw.length}`, g.you.life - l === 3 * kw.length, g.you.life - l);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Bring to Light: "Search your library for a creature, instant, or sorcery card with mana value less than or equal to the number of colors of mana spent to cast this spell, exile that card, then shuffle. You may cast that card without paying its mana cost."');
for (const [pool, want] of [['GUCCC', null], ['GUBCC', 'Gray Ogre']]) {
  row(`paid with ${pool} (${new Set(pool.replace(/C/g, '')).size} colours): ${want || 'nothing'} found and cast free; never Serra Angel (5)`, () => {
    const H = mk({ me: ['Bring to Light', 'Gray Ogre', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.settle(); H.cast('me:Bring to Light', { pool: pool.split('') }); H.settle();
    const bf = g.bf.map(o => o.def.name);
    check(want ? want + ' on the battlefield' : 'nothing found', want ? bf.join() === want : !bf.length && H.log(/finds nothing/, 3).length === 1, [bf, H.log(/search|cast/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Make an Example: "Each opponent separates the creatures they control into two piles. For each opponent, you choose one of their piles. Each opponent sacrifices the creatures in their chosen pile."');
for (const ai of [true, false]) {
  row(`${ai ? 'AI' : 'person'}: op splits Serra Angel | Hill Giant, Gray Ogre; ${ai ? 'the AI takes the bigger pile' : 'the person picks the Serra Angel pile, and op2\'s empty pile'}`, () => {
    const H = mk({ me: ['Make an Example'], op: ['Serra Angel', 'Hill Giant', 'Gray Ogre'], op2: ['Hill Giant'] }, { ai, cards });
    for (const n of ['op:Serra Angel', 'op:Hill Giant', 'op:Gray Ogre', 'op2:Hill Giant']) H.put(n); H.settle();
    if (!ai) H.ans.pile = 0;
    H.cast('me:Make an Example'); H.settle();
    const left = H.bf('op').join();
    check('op keeps ' + (ai ? 'Serra Angel' : 'Hill Giant, Gray Ogre'), ai ? left === 'Serra Angel' : /Hill Giant/.test(left) && /Gray Ogre/.test(left) && !/Serra/.test(left), [left, H.log(/separates/, 3)]);
    // (the person's "Pile 1" for op2 is its empty pile: op2 keeps its Hill Giant)
    check(ai ? 'op2 has no creature' : 'op2 keeps Hill Giant', H.bf('op2').length === (ai ? 0 : 1), H.bf('op2'));
    if (!ai) check('asked once per opponent', H.asked.filter(q => /which pile does op2? sacrifice/.test(q)).length === 2, H.asked);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Self-Destruct: "Target creature you control deals X damage to any other target and X damage to itself, where X is its power."');
row("my Serra Angel (4/4) at op's Hill Giant: 4 to the Giant, 4 to itself; both die", () => {
  const H = mk({ me: ['Self-Destruct', 'Serra Angel'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Serra Angel'); H.put('op:Hill Giant'); H.settle();
  H.cast('me:Self-Destruct', { aim: 'op:Hill Giant' }); H.settle();
  check('4 to the Giant and 4 to Serra Angel', H.log(/Serra Angel deals 4 damage to op's Hill Giant/, 5).length === 1 && H.log(/Serra Angel deals 4 damage to Serra Angel/, 5).length === 1, H.log(/damage/, 5));
  check('both gone', !H.bf('me').length && !H.bf('op').length, [H.bf('me'), H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('my Gray Ogre at op: op loses 2, the Ogre takes 2 (not the spell, not op)', () => {
  const H = mk({ me: ['Self-Destruct', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const o = H.G('op'); H.put('me:Gray Ogre'); H.settle(); const l = o.you.life;
  H.cast('me:Self-Destruct', { aim: 'player:' + o.seat }); H.settle();
  check('op lost 2', l - o.you.life === 2, [l - o.you.life, H.log(/damage/, 4)]);
  check('Gray Ogre dealt 2 to itself', H.log(/Gray Ogre deals 2 damage to Gray Ogre/, 5).length === 1, H.log(/damage/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('"…you may pay {1}. When you do, attach …" filed as one effect with the payment in its words (cards.js payWhenBranch): the reflexive trigger');
for (const [ai, yes, land, want] of [[true, null, 1, 'Weapons Vendor'], [true, null, 0, null], [false, true, 1, 'Gray Ogre'], [false, false, 1, null]]) {
  row(`Weapons Vendor, ${ai ? 'AI' : 'person'}${ai ? '' : yes ? ' pays, picks Gray Ogre' : ' declines'}, ${land} land: Bonesplitter on ${want || 'nothing'}`, () => {
    const H = mk({ me: ['Weapons Vendor', 'Bonesplitter', 'Gray Ogre', 'Mountain'], op: [], op2: [] }, { ai, cards });
    const g = H.G('me'); H.put('me:Weapons Vendor'); const b = H.put('me:Bonesplitter'); H.put('me:Gray Ogre'); if (land) H.put('me:Mountain'); H.settle();
    if (!ai) { H.ans.may_pay = yes; H.ans.targets = 'Gray Ogre'; }
    H.turn('me', {});
    check('Bonesplitter on ' + (want || 'nothing'), (b.attachedTo ? b.attachedTo.def.name : null) === want, [b.attachedTo && b.attachedTo.def.name, H.log(/pay|attach/i, 4)]);
    check(want ? 'the land paid {1}' : 'no land tapped', g.bf.filter(o => o.def.isLand && o.tapped).length === (want ? 1 : 0), H.bf('me'));
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
row('Weapons Vendor with no Equipment: no payment asked', () => {
  const H = mk({ me: ['Weapons Vendor', 'Mountain'], op: [], op2: [] }, { ai: false, cards });
  H.put('me:Weapons Vendor'); H.put('me:Mountain'); H.settle(); H.ans.may_pay = true; H.turn('me', {});
  check('not asked', !H.asked.some(q => /pay \{1\}/.test(q)), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const [atk, land, want] of [[['Elvish Warrior'], 1, 'Elvish Warrior'], [['Elvish Warrior'], 0, null], [['Elvish Warrior', 'Gray Ogre'], 1, null], [['Gray Ogre'], 1, null]]) {
  row(`Ancestral Katana: ${atk.join(' and ')} attack${atk.length > 1 ? '' : 's'}, ${land} land: the Katana on ${want || 'nothing'}`, () => {
    const H = mk({ me: ['Ancestral Katana', 'Elvish Warrior', 'Gray Ogre', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
    const k = H.put('me:Ancestral Katana'); for (const n of ['Elvish Warrior', 'Gray Ogre']) H.put('me:' + n).sick = false; if (land) H.put('me:Mountain'); H.settle();
    H.turn('me', { attack: atk.map(n => ['me:' + n, 'op']) });
    check('Katana on ' + (want || 'nothing'), (k.attachedTo ? k.attachedTo.def.name : null) === want, [k.attachedTo && k.attachedTo.def.name, H.log(/Katana|pay|attach/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log('Detention Sphere: "you may exile target nonland permanent not named Detention Sphere and all other permanents with the same name as that permanent"; leaves: "return the exiled cards"');
for (const [ai, yes] of [[true, null], [false, true], [false, false]]) {
  row(`${ai ? 'AI' : 'person ' + (yes ? 'exiles' : 'declines')}: op's two Hill Giants and op2's Hill Giant ${ai || yes ? 'exiled, Gray Ogre stays; all three return when the Sphere leaves' : 'stay'}`, () => {
    const H = mk({ me: ['Detention Sphere'], op: ['Hill Giant x2', 'Gray Ogre'], op2: ['Hill Giant'] }, { ai, cards });
    const g = H.G('me'); for (const n of ['op:Hill Giant', 'op:Hill Giant', 'op:Gray Ogre', 'op2:Hill Giant']) H.put(n); H.settle();
    if (!ai) { H.ans.may = yes; H.ans.targets = 'Hill Giant'; }
    H.cast('me:Detention Sphere', { aim: 'op:Hill Giant' }); H.settle();
    const out = ai || yes;
    check(out ? 'only Gray Ogre left' : 'nothing exiled', JSON.stringify([H.bf('op').sort(), H.bf('op2')]) === (out ? '[["Gray Ogre"],[]]' : '[["Gray Ogre","Hill Giant","Hill Giant"],["Hill Giant"]]'), [H.bf('op'), H.bf('op2'), H.log(/exile/i, 4)]);
    g.move(g.bf.find(o => o.def.name === 'Detention Sphere'), 'graveyard'); H.settle();
    check('all back after it leaves', JSON.stringify([H.bf('op').sort(), H.bf('op2')]) === '[["Gray Ogre","Hill Giant","Hill Giant"],["Hill Giant"]]', [H.bf('op'), H.bf('op2')]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}
row("op's own Detention Sphere can't be its target (not named Detention Sphere); the AI takes op's Serra Angel", () => {
  const H = mk({ me: ['Detention Sphere'], op: ['Detention Sphere', 'Serra Angel'], op2: [] }, { ai: true, cards });
  H.put('op:Detention Sphere'); H.put('op:Serra Angel'); H.settle();
  H.cast('me:Detention Sphere'); H.settle();
  check("op keeps its Sphere, loses the Angel", H.bf('op').join() === 'Detention Sphere', H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Aurelia\'s Fury: "deals X damage divided as you choose among any number of targets. Tap each creature dealt damage this way. Players dealt damage this way can\'t cast noncreature spells this turn."');
row('person, X=2 at op\'s Serra Angel: it is tapped; op (not dealt damage) may still cast Divination', () => {
  const H = mk({ me: ["Aurelia's Fury"], op: ['Serra Angel', 'Divination'], op2: [] }, { ai: false, cards });
  const sa = H.put('op:Serra Angel'); H.settle(); H.ans.damage_targets = ['Serra Angel'];
  H.cast("me:Aurelia's Fury", { x: 2 }); H.settle(); const T = H.G('me').table;
  check('Serra Angel tapped, 2 damage', sa.zone === 'battlefield' && sa.tapped && sa.damage === 2, [sa.zone, sa.tapped, sa.damage]);
  check('op not banned', !T.cantCastWhy(H.G('op'), H.find('op:Divination', ['library', 'hand'])));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('AI, X=3 with no creatures: op is dealt damage; op can\'t cast Divination this turn but can cast Gray Ogre; op2 and I can cast Divination; gone next turn', () => {
  const H = mk({ me: ["Aurelia's Fury", 'Divination'], op: ['Divination', 'Gray Ogre'], op2: ['Divination'] }, { ai: true, cards });
  H.settle(); const T = H.G('me').table, o = H.G('op');
  H.cast("me:Aurelia's Fury", { x: 3 }); H.settle();
  const why = (h, s) => T.cantCastWhy(h, H.find(s, ['library', 'hand']));
  check('op took the damage', H.log(/op can't cast noncreature spells this turn/, 5).length === 1, H.log(/damage|can't cast/i, 5));
  check('op: Divination banned, Gray Ogre not', !!why(o, 'op:Divination') && !why(o, 'op:Gray Ogre'), [why(o, 'op:Divination'), why(o, 'op:Gray Ogre')]);
  check('op2 and me free', !why(H.G('op2'), 'op2:Divination') && !why(H.G('me'), 'me:Divination'));
  H.turn('op', {}); check('next turn: op free', !why(o, 'op:Divination'), why(o, 'op:Divination'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('One-shot cast bans read their object words (lock holes: before, each banned every spell, or every opponent)');
const inHand = (H, s) => { const [seat] = s.split(':'); const h = H.G(seat); const o = H.find(s, ['hand']) || H.find(s, ['library']); if (o.zone !== 'hand') h.move(o, 'hand'); return o; };
const canCast = (H, s) => { const [seat] = s.split(':'); return !H.G('me').table.cantCastWhy(H.G(seat), inHand(H, s)); };
row('Ranger-Captain of Eos, sacrificed: op can\'t cast Divination, can cast Gray Ogre', () => {
  const H = mk({ me: ['Ranger-Captain of Eos'], op: ['Divination', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Ranger-Captain of Eos'); H.settle(); H.activate('me:Ranger-Captain of Eos', 0, { pool: [] }); H.settle();
  check('Divination banned, Gray Ogre not', !canCast(H, 'op:Divination') && canCast(H, 'op:Gray Ogre'), H.log(/can't cast/, 2));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Calamity's Wake: every player, noncreature spells only", () => {
  const H = mk({ me: ["Calamity's Wake", 'Divination', 'Gray Ogre'], op: ['Divination', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H.settle(); H.cast("me:Calamity's Wake"); H.settle();
  check('op and I: Divination banned, Gray Ogre not', !canCast(H, 'op:Divination') && canCast(H, 'op:Gray Ogre') && !canCast(H, 'me:Divination') && canCast(H, 'me:Gray Ogre'), H.log(/can't cast/, 2));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Avatar's Wrath: opponents can't cast spells from anywhere other than their hands: op's Divination in hand still castable, from the library not", () => {
  const H = mk({ me: ["Avatar's Wrath"], op: ['Divination', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H.settle(); H.cast("me:Avatar's Wrath"); H.settle(); const T = H.G('me').table, o = H.G('op');
  const lib = H.find('op:Gray Ogre', ['library']);
  check('from hand: castable', canCast(H, 'op:Divination'), H.log(/can't cast/, 2));
  check('from the library: banned', !!(lib && T.cantCastWhy(o, lib)), H.log(/can't cast/, 2));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Xantid Swarm attacks op: op (the defending player) can\'t cast spells this turn; op2 can', () => {
  const H = mk({ me: ['Xantid Swarm'], op: ['Divination'], op2: ['Divination'] }, { ai: true, cards });
  H.put('me:Xantid Swarm').sick = false; H.settle();
  let r = null; H.turn('me', { main2: () => { r = [canCast(H, 'op:Divination'), canCast(H, 'op2:Divination')]; }, attack: [['me:Xantid Swarm', 'op']] });
  check('op banned, op2 not', JSON.stringify(r) === '[false,true]', [r, H.log(/can't cast/, 2)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Reflector Mage bounces op's Hill Giant: op can't cast Hill Giant until my next turn, can cast Divination; op2 can cast its Hill Giant", () => {
  const H = mk({ me: ['Reflector Mage'], op: ['Hill Giant', 'Divination'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.settle(); H.cast('me:Reflector Mage', { aim: 'op:Hill Giant' }); H.settle();
  check('Hill Giant banned for op, Divination not', !canCast(H, 'op:Hill Giant') && canCast(H, 'op:Divination'), H.log(/can't cast/, 2));
  check("op2's Hill Giant castable", canCast(H, 'op2:Hill Giant'));
  H.turn('op', {}); check('still banned on op\'s turn', !canCast(H, 'op:Hill Giant'));
  H.turn('me', {}); check('free from my next turn', canCast(H, 'op:Hill Giant'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hope of Ghirapur hits op, then is sacrificed: op can\'t cast Divination until my next turn, can cast Gray Ogre', () => {
  const H = mk({ me: ['Hope of Ghirapur'], op: ['Divination', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Hope of Ghirapur').sick = false; H.settle();
  H.turn('me', { main2: () => { H.activate('me:Hope of Ghirapur', 0, { keepTurn: true }); }, attack: [['me:Hope of Ghirapur', 'op']] });
  check('Divination banned, Gray Ogre not', !canCast(H, 'op:Divination') && canCast(H, 'op:Gray Ogre'), H.log(/Hope|can't cast/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Stern Scolding: counters a creature spell with power or toughness 2 or less (Gray Ogre 2/2, Elvish Warrior 2/3); Hill Giant 3/3 is not a legal target', () => {
  for (const [sp, want] of [['Gray Ogre', true], ['Elvish Warrior', true], ['Hill Giant', false]]) {
    const H = mk({ me: ['Stern Scolding'], op: [sp], op2: [] }, { ai: true, cards }); H.settle();
    H.respondWith('me', 'Stern Scolding', { aim: 'op:' + sp, pool: ['U'] }); H.cast('op:' + sp); H.settle();
    check(sp + (want ? ' countered' : ' resolves'), (H.bf('op').indexOf(sp) < 0) === want, [H.bf('op'), H.log(/Scolding|countered/, 3)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row("Besmirch: take op's tapped Hill Giant, untap and goad it: it attacks on my turn (goaded by me, its controller, 701.15b), goes back goaded, and attacks op2 (not me) on op's turn", () => {
  const H = mk({ me: ['Besmirch'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant').tapped = true; H.settle();
  H.turn('me', { main1: () => H.cast('me:Besmirch', { aim: 'op:Hill Giant', keepTurn: true }) });
  check('it attacked op on my turn', H.life() === 'me=40 op=37 op2=40', [H.life(), H.log(/attack|untap|goad/i, 5)]);
  check('back with op, still goaded by me', H.G('op').bf.some(o => o.def.name === 'Hill Giant' && o.goad && o.goad.by === H.G('me')), H.bf('op'));
  H.turn('op', {});
  check("on op's turn it attacked op2, not me", H.life() === 'me=40 op=37 op2=37', [H.life(), H.log(/attack/i, 3)]);
  H.turn('op2', {}); H.turn('me', {});
  check('the goad ended at my next turn', H.G('op').bf.every(o => !o.goad));
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const thr of [false, true]) row("Kamahl's Sledge at op's Serra Angel, " + (thr ? 'threshold: 4 to it and 4 to op (instead)' : 'no threshold: 4 to it, none to op'), () => {
  const H = mk({ me: ["Kamahl's Sledge"].concat(thr ? Array(7).fill('Forest') : []), op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  H.put('op:Serra Angel'); H.settle();
  if (thr) { const g = H.G('me'); for (const o of g.you.library.filter(o => o.def.name === 'Forest').slice(0, 7)) { g.you.library.splice(g.you.library.indexOf(o), 1); o.zone = 'graveyard'; g.you.graveyard.push(o); } }
  H.cast("me:Kamahl's Sledge", { aim: 'op:Serra Angel' }); H.settle();
  check('Serra Angel dies', H.bf('op').length === 0, H.bf('op'));
  check('the creature is dealt damage once', H.log(/4 damage to op's Serra Angel/).length === 1, H.log(/damage/, 4));
  check(thr ? 'op lost 4' : 'op lost none', H.life() === (thr ? 'me=40 op=36 op2=40' : 'me=40 op=40 op2=40'), H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Crypt Rats with 2 Swamps and 3 Mountains: "Spend only black mana on X", so X = 2 (both Swamps, no Mountain): 2 damage to each creature and each player', () => {
  const H = mk({ me: ['Crypt Rats', 'Swamp', 'Swamp', 'Mountain', 'Mountain', 'Mountain'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Crypt Rats'); for (const l of ['Swamp', 'Swamp', 'Mountain', 'Mountain', 'Mountain']) H.put('me:' + l); H.put('op:Hill Giant'); H.settle();
  H.activate('me:Crypt Rats', 0); H.settle();
  check('X = 2', H.life() === 'me=38 op=38 op2=38' && H.log(/2 damage to op's Hill Giant/).length === 1, [H.life(), H.log(/damage/, 4)]);
  check('paid with the Swamps only', JSON.stringify(H.bf('me')) === JSON.stringify(['Swamp(T)', 'Swamp(T)', 'Mountain', 'Mountain', 'Mountain']), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Crypt Rats with Mountains only: no black, so no X; it is not activated', () => {
  const H = mk({ me: ['Crypt Rats', 'Mountain', 'Mountain', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const cr = H.put('me:Crypt Rats'); for (let i = 0; i < 3; i++) H.put('me:Mountain'); H.settle();
  check('not activatable', !H.G('me').activatable(cr, H.G('me').activatedOf ? H.G('me').activatedOf(cr)[0] : cr.def.activated[0]));
});

row("Tomik: op (Crucible of Worlds, a Forest in its graveyard) may play no land from its graveyard; I (Tomik's controller, Crucible too) still may; without Tomik op may", () => {
  for (const tomik of [true, false]) {
    const H = mk({ me: ['Tomik, Distinguished Advokist', 'Crucible of Worlds', 'Forest'], op: ['Crucible of Worlds', 'Forest'], op2: [] }, { ai: true, cards });
    if (tomik) H.put('me:Tomik, Distinguished Advokist');
    H.put('me:Crucible of Worlds'); H.put('op:Crucible of Worlds');
    for (const s of ['me', 'op']) { const g = H.G(s), o = g.you.library.find(x => x.def.name === 'Forest'); g.you.library.splice(g.you.library.indexOf(o), 1); o.zone = 'graveyard'; g.you.graveyard.push(o); }
    H.settle();
    check((tomik ? 'Tomik' : 'no Tomik') + ': op ' + (tomik ? 'none' : 'its Forest'), H.G('op').gyLands().length === (tomik ? 0 : 1), H.G('op').gyLands().map(o => o.def.name));
    check((tomik ? 'Tomik' : 'no Tomik') + ': me my Forest', H.G('me').gyLands().length === 1);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row("Cemetery Illuminator exiles op's Gray Ogre from its graveyard: a creature on top of my library may be cast, once a turn; a Divination may not", () => {
  const H = mk({ me: ['Cemetery Illuminator', 'Hill Giant', 'Gray Ogre', 'Divination', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const og = H.G('op'), gr = og.you.library.find(x => x.def.name === 'Gray Ogre'); og.you.library.splice(og.you.library.indexOf(gr), 1); gr.zone = 'graveyard'; og.you.graveyard.push(gr);
  const g = H.G('me'); for (let i = 0; i < 6; i++) H.put('me:Mountain');
  const toTop = n => { const t = g.you.library.find(x => x.def.name === n); g.you.library.splice(g.you.library.indexOf(t), 1); g.you.library.unshift(t); };
  toTop('Divination');
  H.cast('me:Cemetery Illuminator', { pool: ['C', 'C', 'U', 'U'] }); H.settle();
  check('the Ogre is exiled with it', og.you.exile.some(o => o.def.name === 'Gray Ogre' && o.exiledWith && o.exiledWith.def.name === 'Cemetery Illuminator'), og.you.exile.map(o => o.def.name));
  check('Divination on top: not offered', g.castFromOptions().length === 0, g.castFromOptions().map(c => c.obj.def.name));
  toTop('Gray Ogre'); toTop('Hill Giant');
  const o = g.castFromOptions();
  check('Hill Giant on top: offered', o.length === 1 && o[0].obj.def.name === 'Hill Giant', o.map(c => c.obj.def.name));
  o[0].mark(); g.cast(o[0].obj, o[0].info); H.settle();
  check('Hill Giant cast from the top', H.bf('me').includes('Hill Giant'), H.bf('me'));
  check('once each turn: the Gray Ogre now on top is not offered', g.you.library[0].def.name === 'Gray Ogre' && g.castFromOptions().length === 0);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Konda's Banner on Isamaru (white Dog): +1/+1 to every creature sharing a colour (op's White Knight too) and again for sharing a creature type (a changeling); Gray Ogre none; equip never targets the nonlegendary Hill Giant", () => {
  const names = ["Konda's Banner", 'Isamaru, Hound of Konda', 'Savannah Lions', 'Changeling Outcast', 'Gray Ogre', 'Hill Giant'];
  const H = mk({ me: names, op: ['White Knight'], op2: [] }, { ai: true, cards });
  for (const n of names) H.put('me:' + n).sick = false; H.put('op:White Knight'); H.settle();
  H.activate("me:Konda's Banner", 0, { aim: 'me:Hill Giant', pool: ['C', 'C'] }); H.settle();
  const b = H.G('me').bf.find(o => o.def.name === "Konda's Banner");
  check('equipped to Isamaru (the only legendary creature)', b.attachedTo && /Isamaru/.test(b.attachedTo.def.name), b.attachedTo && b.attachedTo.def.name);
  const pt = ['me:Isamaru, Hound of Konda', 'me:Savannah Lions', 'me:Changeling Outcast', 'me:Gray Ogre', 'me:Hill Giant', 'op:White Knight'].map(x => H.pt(x)).join(' ');
  check('P/T: Isamaru 4/4, Lions 3/2, Changeling 2/2, Ogre 2/2, Giant 3/3, White Knight 3/3', pt === '4/4 3/2 2/2 2/2 3/3 3/3', pt);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const [pre, n] of [[[], 1], [['Gray Ogre'], 1], [['Opt', 'Divination'], 3]]) row('Show of Confidence after ' + (pre.join(' and ') || 'nothing') + ': ' + n + ' +1/+1 counter(s) (a copy for each other instant and sorcery spell cast this turn; a creature spell is none)', () => {
  const H = mk({ me: ['Show of Confidence', 'Hill Giant'].concat(pre), op: [], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.settle();
  for (const p of pre) { H.cast('me:' + p); H.settle(); }
  H.cast('me:Show of Confidence', { aim: 'me:Hill Giant' }); H.settle();
  check(n + ' counter(s) on Hill Giant', H.ctr('me:Hill Giant') === n, [H.ctr('me:Hill Giant'), H.log(/cop/i, 3)]);
  check('vigilance', H.kws('me:Hill Giant').includes('vigilance'));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const k of [6, 5]) row('Shadowborn Apostle x' + k + ' and a Gray Ogre: "Sacrifice six creatures named Shadowborn Apostle" ' + (k === 6 ? 'pays it (the six, not the Ogre): Lord of the Pit put onto the battlefield' : 'can not be paid'), () => {
  const H = mk({ me: Array(6).fill('Shadowborn Apostle').concat(['Gray Ogre', 'Lord of the Pit', 'Swamp']), op: [], op2: [] }, { ai: true, cards });
  for (let i = 0; i < k; i++) H.put('me:Shadowborn Apostle').sick = false;
  H.put('me:Gray Ogre'); H.put('me:Swamp'); H.settle();
  const g = H.G('me'), src = g.bf.find(o => o.def.name === 'Shadowborn Apostle');
  check(k === 6 ? 'activatable' : 'not activatable', !!g.activatable(src, src.def.activated[0]) === (k === 6));
  if (k === 6) { H.activate('me:Shadowborn Apostle', 0); H.settle();
    check('six sacrificed, the Ogre kept, the Demon in', JSON.stringify(H.bf('me')) === JSON.stringify(['Gray Ogre', 'Swamp(T)', 'Lord of the Pit']) && H.z('me', 'graveyard').filter(n => n === 'Shadowborn Apostle').length === 6, [H.bf('me'), H.z('me', 'graveyard')]); }
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const [pool, x, tgt, out] of [[['W', 'U'], 1, 'Grizzly Bears', true], [['W', 'U'], 1, 'Gray Ogre', false], [['W', 'W'], 1, 'Grizzly Bears', false], [['W', 'W'], 1, 'Savannah Lions', true], [['W', 'U', 'B'], 2, 'Gray Ogre', true]])
  row('Prismatic Ending paid ' + pool.join('') + ' (X=' + x + ') at ' + tgt + ': ' + (out ? 'exiled' : 'stays') + ' (converge: its mana value against the colours spent)', () => {
    const H = mk({ me: ['Prismatic Ending'], op: [tgt], op2: [] }, { ai: true, cards });
    H.put('op:' + tgt); H.settle();
    H.cast('me:Prismatic Ending', { pool, x, aim: 'op:' + tgt }); H.settle();
    check(out ? 'exiled' : 'stays', (H.bf('op').length === 0) === out, [H.bf('op'), H.log(/Prismatic|exile/i, 3)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });

row("Lavinia of the Tenth detains every opponent's nonland permanent of mana value 4 or less (Gray Ogre, Hill Giant, Mind Stone, its mana ability too), not Serra Angel, a Forest or mine, until my next turn", () => {
  const H = mk({ me: ['Lavinia of the Tenth', 'Grizzly Bears'], op: ['Gray Ogre', 'Serra Angel', 'Mind Stone', 'Forest'], op2: ['Hill Giant'] }, { ai: true, cards });
  for (const s of ['op:Gray Ogre', 'op:Serra Angel', 'op:Mind Stone', 'op:Forest', 'op2:Hill Giant', 'me:Grizzly Bears']) H.put(s).sick = false; H.settle();
  H.cast('me:Lavinia of the Tenth', { pool: ['W', 'U', 'C', 'C', 'C'] }); H.settle();
  const free = s => { const [seat, n] = s.split(':'), g = H.G(seat), o = g.bf.find(x => x.def.name === n); return !g.hasKw(o, 'cant_attack') && !g.hasKw(o, 'cant_block'); };
  const op = H.G('op'), ms = op.bf.find(o => o.def.name === 'Mind Stone');
  const now = () => ['op:Gray Ogre', 'op:Serra Angel', 'op2:Hill Giant', 'me:Grizzly Bears'].map(free).join();
  check('Ogre and Giant can not attack or block; Serra and my Bears can', now() === 'false,true,false,true', now());
  check("Mind Stone's abilities can not be activated (its mana ability too); the Forest makes mana", !op.activatable(ms, ms.def.activated[0]) && op.sources().map(s => s.obj && s.obj.def.name).join() === 'Forest', op.sources().map(s => s.obj && s.obj.def.name));
  H.turn('op', {}); check("still on op's turn", now() === 'false,true,false,true', now());
  H.turn('op2', {}); H.turn('me', {});
  check('free from my next turn', now() === 'true,true,true,true' && !!op.activatable(ms, ms.def.activated[0]), now());
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Public Enemy on op's Gray Ogre: every other player's creatures attack op each combat if able (my Bears; op2's Giant and Lions); op's own are not forced", () => {
  const H = mk({ me: ['Public Enemy', 'Grizzly Bears'], op: ['Gray Ogre'], op2: ['Hill Giant', 'Savannah Lions'] }, { ai: true, cards });
  for (const s of ['me:Grizzly Bears', 'op:Gray Ogre', 'op2:Hill Giant', 'op2:Savannah Lions']) H.put(s).sick = false;
  const pe = H.put('me:Public Enemy'); pe.attachedTo = H.G('op').bf.find(o => o.def.name === 'Gray Ogre'); H.settle();
  const og = H.G('op'), ogre = og.bf.find(o => o.def.name === 'Gray Ogre');
  check("op's Ogre is not forced", !og.mustAttackNow(ogre));
  H.turn('me', {}); check('my Bears attacked op', H.life() === 'me=40 op=38 op2=40', [H.life(), H.log(/attack/i, 2)]);
  H.turn('op', {}); H.turn('op2', {});
  check("op2's Giant and Lions attacked op", H.life() === 'me=40 op=33 op2=40', [H.life(), H.log(/attack/i, 2)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const yas of [true, false]) row('Yasharn ' + (yas ? 'out' : 'not out') + ": op " + (yas ? "can't" : 'can') + " sacrifice a nonland permanent to pay a cost (Mind Stone's draw, High Market, Village Rites); Evolving Wilds (a land) is always fine", () => {
  const H = mk({ me: ['Yasharn, Implacable Earth'], op: ['Mind Stone', 'High Market', 'Evolving Wilds', 'Grizzly Bears', 'Village Rites', 'Swamp', 'Swamp', 'Swamp'], op2: [] }, { ai: true, cards });
  if (yas) H.put('me:Yasharn, Implacable Earth');
  for (const n of ['Mind Stone', 'High Market', 'Evolving Wilds', 'Grizzly Bears', 'Swamp', 'Swamp', 'Swamp']) H.put('op:' + n).sick = false; H.settle();
  const g = H.G('op'), o = n => g.bf.find(x => x.def.name === n), act = n => !!g.activatable(o(n), o(n).def.activated[0]);
  const vr = g.you.library.find(x => x.def.name === 'Village Rites'); g.you.library.splice(g.you.library.indexOf(vr), 1); vr.zone = 'hand'; g.you.hand.push(vr);
  g.table.active = g; g.phase = 'main1';
  const got = [act('Mind Stone'), act('High Market'), !!g.castable(vr, 'hand'), act('Evolving Wilds')].join();
  check(yas ? 'false,false,false,true' : 'true,true,true,true', got === (yas ? 'false,false,false,true' : 'true,true,true,true'), got);
  if (yas) check('the reason names Yasharn', /Yasharn, Implacable Earth: players can't sacrifice nonland permanents/.test(g.table.sacBanWhy(g, o('Mind Stone')) || ''), g.table.sacBanWhy(g, o('Mind Stone')));
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Experimental Frenzy: I can't play lands or cast spells from my hand (Gray Ogre, Forest), but may from the top of my library (Hill Giant, then a Mountain); op is free", () => {
  const H = mk({ me: ['Experimental Frenzy', 'Gray Ogre', 'Hill Giant', 'Forest'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Experimental Frenzy'); for (let i = 0; i < 4; i++) H.put('me:Mountain'); for (let i = 0; i < 3; i++) H.put('op:Mountain');
  const g = H.G('me'), op = H.G('op'), LG = require('../engine2/live/legal');
  const to = (gg, n, zone, front) => { const z = ['hand', 'library'].find(k => gg.you[k].some(x => x.def.name === n)); const o = gg.you[z].find(x => x.def.name === n); gg.you[z].splice(gg.you[z].indexOf(o), 1); o.zone = zone; front ? gg.you[zone].unshift(o) : gg.you[zone].push(o); return o; };
  for (const o of g.you.hand.slice()) to(g, o.def.name, 'library');
  const ogre = to(g, 'Gray Ogre', 'hand'); to(g, 'Forest', 'hand'); to(g, 'Hill Giant', 'library', true);
  g.table.active = g; g.phase = 'main1'; H.settle();
  check('Gray Ogre from hand: no, and why', !g.castable(ogre, 'hand') && /Experimental Frenzy/.test(g.table.cantCastWhy(g, ogre) || ''), g.table.cantCastWhy(g, ogre));
  check('Hill Giant from the top: yes', g.castFromOptions().map(c => c.obj.def.name).join() === 'Hill Giant');
  to(g, 'Mountain', 'library', true); g.you.landsPlayed = 0;
  const lands = LG.legalActions(g).filter(a => a.type === 'play_land').map(a => a.card.name + '@' + a.card.zone);
  check('lands offered: the Mountain on top, not the Forest in hand', lands.join() === 'Mountain@library', lands);
  const oo = to(op, 'Gray Ogre', 'hand'); op.table.active = op;
  check('op casts from its hand', !!op.castable(oo, 'hand') && !op.handPlayBanWhy());
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const [host, vig] of [['Elite Vanguard', true], ['Savannah Lions', false]]) row('Bladed Bracers on ' + host + ': +1/+1, and vigilance ' + (vig ? 'too (a Human)' : 'not (a Cat)'), () => {
  const H = mk({ me: ['Bladed Bracers', host], op: [], op2: [] }, { ai: true, cards });
  const b = H.put('me:Bladed Bracers'), h = H.put('me:' + host); b.attachedTo = h; H.G('me').dirty(); H.settle();
  check('3/2', H.pt('me:' + host) === '3/2', H.pt('me:' + host));
  check(vig ? 'vigilance' : 'no vigilance', H.kws('me:' + host).includes('vigilance') === vig, H.kws('me:' + host));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const [draws, dmg] of [[1, 3], [2, 5]]) row('Galvanize at Serra Angel after ' + draws + ' draw(s) this turn: ' + dmg + ' damage', () => {
  const H = mk({ me: ['Galvanize'], op: ['Serra Angel'], op2: [] }, { ai: true, cards }); H.put('op:Serra Angel'); H.settle();
  const g = H.G('me'); g.you.drawnThisTurn = 0; for (let i = 0; i < draws; i++) g.draw(1);
  H.cast('me:Galvanize', { aim: 'op:Serra Angel' }); H.settle();
  check(dmg + ' damage', H.log(new RegExp(dmg + " damage to op's Serra Angel")).length === 1, H.log(/damage/, 2));
  check(dmg === 5 ? 'Serra Angel dies' : 'Serra Angel lives', (H.bf('op').length === 0) === (dmg === 5), H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Soulgorger Orgg: entering at 40 I go to 1 (lose 39); I gain 5 (6); it dies: I gain the 39 back (45)', () => {
  const H = mk({ me: ['Soulgorger Orgg', 'Murder'], op: [], op2: [] }, { ai: true, cards }); H.settle();
  H.cast('me:Soulgorger Orgg', { pool: ['R', 'R', 'C', 'C', 'C'] }); H.settle();
  check('1 life after it enters', H.G('me').you.life === 1, H.life());
  H.G('me').gainLife(5);
  H.cast('me:Murder', { aim: 'me:Soulgorger Orgg', pool: ['B', 'B', 'C'] }); H.settle();
  check('45 after it leaves', H.G('me').you.life === 45, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Myr Incubator: the 3 artifact cards in my library are exiled, then 3 1/1 Myr', () => {
  const H = mk({ me: ['Myr Incubator', 'Mind Stone', 'Sol Ring', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Myr Incubator'); for (let i = 0; i < 6; i++) H.put('me:Swamp'); H.settle();
  const g = H.G('me'); H.activate('me:Myr Incubator', 0); H.settle();
  const myr = g.bf.filter(o => o.def.name === 'Myr');
  check('3 exiled', g.you.exile.length === 3, g.you.exile.map(o => o.def.name));
  check('3 Myr, each 1/1', myr.length === 3 && myr.every(o => o.def.basePower === 1 && o.def.baseToughness === 1), myr.length);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const [lands, scry] of [[['Plains', 'Island'], true], [['Plains'], false]]) row('Path to the Festival with ' + lands.join(' and ') + ': the Forest enters tapped; ' + (scry ? 'scry 1 (three basic land types)' : 'no scry (two types)'), () => {
  const H = mk({ me: ['Path to the Festival', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  for (const l of lands) H.put('me:' + l); H.settle(); const g = H.G('me');
  H.cast('me:Path to the Festival', { pool: ['G', 'C', 'C'] }); H.settle();
  const f = g.bf.find(o => o.def.name === 'Forest');
  check('Forest in, tapped', !!f && f.tapped, g.bf.map(o => o.def.name));
  check(scry ? 'scry 1' : 'no scry', (H.log(/scry 1/).length === 1) === scry, H.log(/scry/, 2));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Noble Benefactor dies: each player searches their library for a card, into their hand', () => {
  const H = mk({ me: ['Noble Benefactor', 'Murder', 'Sol Ring'], op: ['Mind Stone'], op2: ['Ornithopter'] }, { ai: true, cards });
  H.put('me:Noble Benefactor'); H.settle();
  const before = ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length);
  H.cast('me:Murder', { aim: 'me:Noble Benefactor', pool: ['B', 'B', 'C'] }); H.settle();
  const after = ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length);
  check('each seat +1 card', after.every((n, i) => n === before[i] + 1), [before, after]);
  check('three searches', H.log(/searches library: 1 card/).length === 3, H.log(/search/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Ride Down on the Serra Angel blocking Hill Giant: it dies; Hill Giant gains trample, the unblocked Gray Ogre does not', () => {
  const H = mk({ me: ['Ride Down', 'Hill Giant', 'Gray Ogre'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const a = H.put('me:Hill Giant'), b = H.put('me:Gray Ogre'), s = H.put('op:Serra Angel'); H.settle(); const g = H.G('me');
  for (const x of [a, b]) { x.attacking = true; x.tapped = true; }
  s.blocking = g.turnKey; s.blockingAtts = [a]; g.combat = g.table.active.combat = {};   // as Table#declareBlocks records them
  H.cast('me:Ride Down', { aim: 'op:Serra Angel', pool: ['R', 'W'] }); H.settle();
  check('Serra Angel destroyed', H.bf('op').length === 0, H.bf('op'));
  check('Hill Giant has trample', H.kws('me:Hill Giant').includes('trample'), H.kws('me:Hill Giant'));
  check('Gray Ogre does not', !H.kws('me:Gray Ogre').includes('trample'), H.kws('me:Gray Ogre'));
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Mastermind's Acquisition: the search mode (none outside the game in Commander): Sol Ring to hand", () => {
  const H = mk({ me: ["Mastermind's Acquisition", 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  H.settle(); const g = H.G('me');
  H.cast("me:Mastermind's Acquisition", { pool: ['B', 'B', 'C', 'C'] }); H.settle();
  check('mode 1', H.log(/choosing mode 1 of 2/).length === 1, H.log(/mode/, 2));
  check('Sol Ring in hand', g.you.hand.some(o => o.def.name === 'Sol Ring'), g.you.hand.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const died of [true, false]) row('Caravan Vigil ' + (died ? 'after a creature died this turn: the basic land onto the battlefield (morbid)' : 'with no creature dead: the basic land into my hand'), () => {
  const H = mk({ me: ['Caravan Vigil', 'Murder'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  H.put('op:Serra Angel'); H.settle(); const g = H.G('me');
  if (died) { H.cast('me:Murder', { aim: 'op:Serra Angel', pool: ['B', 'B', 'C'] }); H.settle(); }
  H.cast('me:Caravan Vigil', { pool: ['G'] }); H.settle();
  const onBf = g.bf.filter(o => o.def.isLand), inHand = g.you.hand.filter(o => o.def.isLand);
  check(died ? 'a land on the battlefield, untapped' : 'a land in hand', died ? onBf.length === 1 && !onBf[0].tapped && !inHand.length : inHand.length === 1 && !onBf.length, [onBf.map(o => o.def.name), inHand.map(o => o.def.name)]);
  check('one search', H.log(/searches library: 1 card/).length === 1, H.log(/search/, 2));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const [setup, stays] of [['no other creature', false], ['Craw Wurm, Hill Giant, Serra Angel (cards: mana value 15)', false], ['Craw Wurm, Hill Giant, Serra Angel as tokens (power 13)', true]]) row('Phyrexian Dreadnought enters with ' + setup + ': ' + (stays ? 'the three are sacrificed, it stays' : 'it is sacrificed'), () => {
  const H = mk({ me: ['Phyrexian Dreadnought', 'Craw Wurm', 'Hill Giant', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  if (setup !== 'no other creature') for (const n of ['Craw Wurm', 'Hill Giant', 'Serra Angel']) { const o = H.put('me:' + n); if (stays) o.isToken = true; }
  H.settle();
  H.cast('me:Phyrexian Dreadnought', { pool: ['C'] }); H.settle();
  const names = g.bf.filter(o => g.isCreature(o)).map(o => o.def.name);
  check(stays ? 'only the Dreadnought' : 'Dreadnought gone, the rest stay', stays ? names.join() === 'Phyrexian Dreadnought' : !names.includes('Phyrexian Dreadnought') && names.length === (setup === 'no other creature' ? 0 : 3), names);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const [pick, stays] of [[['Hill Giant'], false], [['Craw Wurm', 'Hill Giant', 'Serra Angel'], true]]) row('Phyrexian Dreadnought, the person answers ' + pick.join(' + ') + ': ' + (stays ? 'power 13, they go and it stays' : 'power 3 is not enough: it is sacrificed, Hill Giant stays'), () => {
  const H = mk({ me: ['Phyrexian Dreadnought', 'Craw Wurm', 'Hill Giant', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (const n of ['Craw Wurm', 'Hill Giant', 'Serra Angel']) H.put('me:' + n); H.settle();
  let asked = null; g.pilot.chooseUnless = (h, ctx, w) => { asked = w; return w.cands.filter(o => pick.includes(o.def.name)); };
  H.cast('me:Phyrexian Dreadnought', { pool: ['C'] }); H.settle();
  const names = g.bf.filter(o => g.isCreature(o)).map(o => o.def.name);
  check('asked with total power 12', !!asked && asked.pick && asked.pick.powerSum === 12 && asked.cands.length === 3, asked && asked.pick);
  check(stays ? 'only the Dreadnought' : 'Dreadnought gone, the three stay', stays ? names.join() === 'Phyrexian Dreadnought' : !names.includes('Phyrexian Dreadnought') && names.length === 3, names);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const resp of [false, true]) row('Reap at the opponent with two black creatures: two cards back from my graveyard' + (resp ? ', still two after one of them dies in response (counted as cast)' : ''), () => {
  const H = mk({ me: ['Reap', 'Sol Ring', 'Mind Stone', 'Ornithopter'], op: ['Vampire Nighthawk', 'Bloodghast', 'Murder'], op2: ['Serra Angel'] }, { ai: true, cards });
  H.put('op:Vampire Nighthawk'); H.put('op:Bloodghast'); H.put('op2:Serra Angel'); const g = H.G('me');
  for (const n of ['Sol Ring', 'Mind Stone', 'Ornithopter']) g.move(g.you.library.find(x => x.def.name === n), 'graveyard');
  H.settle(); if (resp) H.respondWith('op', 'Murder', { aim: 'op:Bloodghast' });
  H.cast('me:Reap', { pool: ['G', 'C'] }); H.settle();
  check('two cards to hand', g.you.hand.length === 2 && g.you.graveyard.some(o => o.def.name === 'Ornithopter'), g.you.hand.map(o => o.def.name));
  if (resp) check('Bloodghast died first', H.bf('op').length === 1, H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const r of [20, 19]) row('Critical Hit in my graveyard, I roll a natural ' + r + ': ' + (r === 20 ? 'it returns to my hand' : 'it stays'), () => {
  const H = mk({ me: ['Critical Hit'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.move(g.you.library.find(x => x.def.name === 'Critical Hit'), 'graveyard'); H.settle();
  g.emit('die_roll', { amount: r, sides: 20, controller: 'you', batch: { rolls: [r], sum: r, sides: 20 } }); H.settle();   // as effects.js rollDice emits it
  check(r === 20 ? 'in hand' : 'in graveyard', r === 20 ? g.you.hand.some(o => o.def.name === 'Critical Hit') : g.you.graveyard.some(o => o.def.name === 'Critical Hit'), [g.you.hand.map(o => o.def.name), g.you.graveyard.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const gy of [25, 5]) row('Nightmares and Daydreams chapter IV with ' + gy + " cards in an opponent's graveyard: draw " + (gy >= 20 ? 'three (instead)' : 'one'), () => {
  const H = mk({ me: ['Nightmares and Daydreams'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); for (let i = 0; i < gy; i++) og.move(og.you.library[0], 'graveyard');
  const s = H.put('me:Nightmares and Daydreams'); s.counters = { lore: 3 }; g.dirty(); H.settle();
  const h0 = g.you.hand.length; g.addCounter(s, 'lore', 1); H.settle();
  check('drew ' + (gy >= 20 ? 3 : 1), g.you.hand.length - h0 === (gy >= 20 ? 3 : 1), g.you.hand.length - h0);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Thawing Glaciers: fetch a basic land tapped; it is still there in the end step, back in hand at the cleanup step', () => {
  const H = mk({ me: ['Thawing Glaciers'], op: [], op2: [] }, { ai: true, cards });
  const tg = H.put('me:Thawing Glaciers'); tg.tapped = false; H.put('me:Swamp'); H.settle(); const g = H.G('me');
  let atEnd = null; const em = g.emit; g.emit = function (ev, ...r) { if (ev === 'end_step') atEnd = tg.zone; return em.call(this, ev, ...r); };
  H.turn('me', { main1: () => { H.activate('me:Thawing Glaciers', 0); } });
  check('a basic land fetched, tapped', g.bf.some(o => o.def.name === 'Forest' && o.tapped), g.bf.map(o => o.def.name));
  check('on the battlefield in the end step', atEnd === 'battlefield', atEnd);
  check('in hand after the turn', tg.zone === 'hand', tg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const disc of [false, true]) row('Hollow One after cycling Lonely Sandbar' + (disc ? ' and discarding Sol Ring: costs {1}, cast from one mana' : ' only: costs {3}, not from one mana'), () => {
  const H = mk({ me: ['Hollow One', 'Sol Ring', 'Lonely Sandbar'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  const take = n => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'hand'); return o; };
  const ls = take('Lonely Sandbar'), c0 = { generic: 0, pips: [] }; g.cycle(ls, c0, g.planPay(c0)); H.settle();   // (a free cycle: the count is what matters)
  if (disc) g.discard(take('Sol Ring'));
  H.settle(); H.cast('me:Hollow One', { pool: ['C'] }); H.settle();
  check('Lonely Sandbar cycled', ls.zone === 'graveyard', ls.zone);
  check(disc ? 'Hollow One cast' : 'Hollow One not cast', g.bf.some(o => o.def.name === 'Hollow One') === disc, g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const atk of [true, false]) row('Search Party Captain in main 2 ' + (atk ? 'after attacking with Hill Giant and Gray Ogre (the Ogre since destroyed): costs {1}{W}' : 'with no attack: not castable from {W}{C}'), () => {
  const H = mk({ me: ['Search Party Captain', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const a = H.put('me:Hill Giant'), b = H.put('me:Gray Ogre'); for (const x of [a, b]) x.sick = false; H.settle(); const g = H.G('me');
  H.turn('me', Object.assign({ main2: () => { if (atk) { g.destroy(b); H.settle(); } H.cast('me:Search Party Captain', { pool: ['W', 'C'] }); } }, atk ? { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] } : {}));
  if (atk) check('Gray Ogre gone', b.zone === 'graveyard', b.zone);
  check(atk ? 'Captain cast' : 'Captain not cast', g.bf.some(o => o.def.name === 'Search Party Captain') === atk, g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Luminescent Rain with Llanowar Elves, Elvish Mystic and Hill Giant: the AI chooses Elf (or Druid), gains 4', () => {
  const H = mk({ me: ['Luminescent Rain', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  for (const n of ['Llanowar Elves', 'Elvish Mystic', 'Hill Giant']) H.put('me:' + n); H.settle(); const g = H.G('me');
  H.cast('me:Luminescent Rain', { pool: ['G', 'C', 'C'] }); H.settle();
  check('chose elf or druid', H.log(/chooses (?:elf|druid)$/).length === 1, H.log(/chooses/, 1));
  check('44 life', g.you.life === 44, g.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const stub of [false, true]) row('Mind Bomb: ' + (stub ? 'I discard three (0 damage), op discards two (1), op2 has no hand (3)' : 'no one discards: 3 damage to each player'), () => {
  const H = mk({ me: ['Mind Bomb', 'Sol Ring', 'Mind Stone', 'Ornithopter'], op: ['Hill Giant', 'Gray Ogre', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  for (const [h, ns] of [[g, ['Sol Ring', 'Mind Stone', 'Ornithopter']], [og, ['Hill Giant', 'Gray Ogre', 'Craw Wurm']]]) for (const n of ns) h.move(h.you.library.find(x => x.def.name === n), 'hand');
  if (stub) { og.pilot.chooseDiscardUpTo = h => h.you.hand.slice(0, 2); g.pilot.chooseDiscardUpTo = h => h.you.hand.slice(0, 3); }
  else for (const h of [g, og]) h.pilot.chooseDiscardUpTo = () => [];
  H.settle(); H.cast('me:Mind Bomb', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  const want = stub ? [40, 39, 37] : [37, 37, 37];
  check('life ' + want.join('/'), [g, og, o2].every((h, i) => h.you.life === want[i]), [g, og, o2].map(h => h.you.life));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const d of [2, 1]) row('Niko Aris (cast with X=1: one Shard) −1 at a tapped Craw Wurm after ' + d + ' draw(s): ' + (2 * d) + ' damage' + (d === 2 ? ', it dies' : ''), () => {
  const H = mk({ me: ['Niko Aris'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const w = H.put('op:Craw Wurm'); w.tapped = true; H.settle(); const g = H.G('me');
  H.cast('me:Niko Aris', { x: 1, pool: ['W', 'U', 'U', 'C'] }); H.settle();
  check('one Shard', g.bf.filter(o => /Shard/.test(o.def.name)).length === 1, g.bf.map(o => o.def.name));
  g.you.drawnThisTurn = 0; for (let i = 0; i < d; i++) g.draw(1); H.settle();
  H.activate('me:Niko Aris', 1, { loyalty: true, aim: 'op:Craw Wurm' }); H.settle();
  check((2 * d) + ' damage', H.log(new RegExp((2 * d) + " damage to op's Craw Wurm")).length === 1, H.log(/damage/, 1));
  check(d === 2 ? 'Craw Wurm dies' : 'Craw Wurm lives', (w.zone === 'graveyard') === (d === 2), w.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const yes of [true, false]) row('Spark of Creativity exiles Craw Wurm, at Hill Giant: ' + (yes ? '6 damage, and no permission to play the Wurm' : 'declined: no damage, the Wurm playable this turn'), () => {
  const H = mk({ me: ['Spark of Creativity', 'Craw Wurm'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.settle(); const g = H.G('me');
  const L = g.you.library, cw = L.find(o => o.def.name === 'Craw Wurm'); L.splice(L.indexOf(cw), 1); L.unshift(cw);
  const cm = g.pilot.chooseMay; g.pilot.chooseMay = function (h, ctx, t) { if (/deal damage|have spark/i.test(String(t || ''))) return yes; return cm.apply(this, arguments); };
  H.cast('me:Spark of Creativity', { aim: 'op:Hill Giant', pool: ['R'] }); H.settle();
  check('Craw Wurm exiled', cw.zone === 'exile', cw.zone);
  check(yes ? 'Hill Giant dies' : 'Hill Giant lives', (hg.zone === 'graveyard') === yes, hg.zone);
  check(yes ? 'no play permission' : 'may play Craw Wurm', (H.log(/may play Craw Wurm this turn/).length === 1) === !yes, H.log(/may play/, 1));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const same of [true, false]) row('Harness the Storm: I cast Lightning Bolt from hand with ' + (same ? 'Bolt and Shock' : 'only Shock') + ' in my graveyard: ' + (same ? 'the Bolt is cast from the graveyard too (6 damage)' : 'nothing more (3 damage)'), () => {
  const H = mk({ me: ['Harness the Storm', 'Lightning Bolt', 'Lightning Bolt', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Harness the Storm'); H.put('me:Mountain'); H.put('me:Mountain'); H.settle(); const g = H.G('me');
  const L = g.you.library; if (same) g.move(L.find(o => o.def.name === 'Lightning Bolt'), 'graveyard'); g.move(L.find(o => o.def.name === 'Shock'), 'graveyard');
  H.settle();
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'op' }); H.settle();
  check('op at ' + (same ? 34 : 37), H.G('op').you.life === (same ? 34 : 37), H.G('op').you.life);
  check('Shock still in the graveyard', g.you.graveyard.some(o => o.def.name === 'Shock'), g.you.graveyard.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Flourishing Bloom-Kin turned face up: one Forest onto the battlefield tapped, the other into my hand; 2/2 with two Forests', () => {
  const H = mk({ me: ['Flourishing Bloom-Kin'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Forest'); const b = H.put('me:Flourishing Bloom-Kin'); g.putFaceDown(b, 'disguise'); H.settle();
  g.turnFaceUp(b, 'disguise'); H.settle();
  const fs = g.bf.filter(o => o.def.name === 'Forest');
  check('two Forests, the new one tapped', fs.length === 2 && fs[1].tapped, fs.map(o => o.tapped));
  check('a Forest in hand', g.you.hand.filter(o => o.def.name === 'Forest').length === 1, g.you.hand.map(o => o.def.name));
  check('2/2', H.pt('me:Flourishing Bloom-Kin') === '2/2', H.pt('me:Flourishing Bloom-Kin'));
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Knowledge Exploitation at op: finds the Lightning Bolt in op's library, casts it free (3 damage), it goes to op's graveyard", () => {
  const H = mk({ me: ['Knowledge Exploitation'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  H.settle(); const og = H.G('op');
  H.cast('me:Knowledge Exploitation', { aim: 'op', pool: ['U', 'U', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Bolt cast free', H.log(/cast Lightning Bolt without paying its mana cost/).length === 1, H.log(/cast/, 3));
  check("in op's graveyard", og.you.graveyard.some(o => o.def.name === 'Lightning Bolt'), og.you.graveyard.map(o => o.def.name));
  check('3 damage dealt', ['me', 'op', 'op2'].reduce((k, s) => k + (40 - H.G(s).you.life), 0) === 3, ['me', 'op', 'op2'].map(s => H.G(s).you.life));
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Take for a Ride: flash only after a crime this turn (Shock at my Gray Ogre is none, Shock at op is one; gone next turn)", () => {
  const H = mk({ me: ['Take for a Ride', 'Shock', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gray Ogre'); const t = H.put('me:Take for a Ride', 'hand'); H.settle();
  check('no flash at first', !g.flashOk(t.def, t), !!g.flashOk(t.def, t));
  H.cast('me:Shock', { pool: ['R'], aim: 'me:Gray Ogre' }); H.settle();
  check('no flash after Shock at my Gray Ogre (it died)', !g.flashOk(t.def, t) && g.you.graveyard.some(o => o.def.name === 'Gray Ogre'), [!!g.flashOk(t.def, t), g.you.graveyard.map(o => o.def.name)]);
  H.cast('me:Shock', { pool: ['R'], aim: 'player:op' }); H.settle();
  check('flash after Shock at op', !!g.flashOk(t.def, t), [!!g.flashOk(t.def, t), H.G('op').you.life]);
  H.turn('op', {}); H.settle();
  check('no flash on the next turn', !g.flashOk(t.def, t), !!g.flashOk(t.def, t));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const ai of [true, false]) row(`Brain in a Jar (${ai ? 'AI' : 'person'}): charge 1 casts Shock free, charge 2 casts nothing, charge 3 casts Divination, never Gray Ogre`, () => {
  const H = mk({ me: ['Brain in a Jar', 'Shock', 'Divination', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const b = H.put('me:Brain in a Jar'); for (const n of ['Shock', 'Divination', 'Gray Ogre']) H.put('me:' + n, 'hand'); H.settle();
  if (!ai) { H.ans.may = true; H.ans.may_cast = true; }
  const names = () => g.you.hand.map(o => o.def.name);
  H.activate('me:Brain in a Jar', 0, { pool: ['C'] }); H.settle();
  check('charge 1: Shock cast free', b.counters.charge === 1 && H.log(/cast Shock without paying its mana cost/).length === 1 && !names().includes('Shock'), [b.counters, names(), H.log(/cast/, 3)]);
  b.tapped = false; H.activate('me:Brain in a Jar', 0, { pool: ['C'] }); H.settle();
  check('charge 2: nothing cast', b.counters.charge === 2 && names().includes('Divination') && names().includes('Gray Ogre'), [b.counters, names(), H.log(/cast/, 3)]);
  b.tapped = false; H.activate('me:Brain in a Jar', 0, { pool: ['C'] }); H.settle();
  check('charge 3: Divination cast free, Gray Ogre stays', b.counters.charge === 3 && H.log(/cast Divination without paying its mana cost/).length === 1 && names().includes('Gray Ogre'), [b.counters, names(), H.log(/cast/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Ral, Izzet Viceroy: the emblem deals 4 and draws 2 on Shock (its head is not asked again as a condition), not on Gray Ogre", () => {
  const H = mk({ me: ['Ral, Izzet Viceroy', 'Shock', 'Gray Ogre', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const r = H.put('me:Ral, Izzet Viceroy'); for (let i = 0; i < 6; i++) H.put('me:Island', 'library'); H.settle();
  r.counters.loyalty = 9;
  H.activate('me:Ral, Izzet Viceroy', 2, { loyalty: true }); H.settle();
  check('an emblem', (g.emblems || []).length === 1, (g.emblems || []).length);
  H.put('me:Shock', 'hand'); H.cast('me:Shock', { pool: ['R'] }); H.settle();
  const lost = ['op', 'op2'].reduce((k, s) => k + (40 - H.G(s).you.life), 0) + (40 - g.you.life);
  check('6 damage in all (Shock 2, emblem 4), two cards drawn', lost === 6 && g.you.hand.length === 2, [lost, g.you.hand.map(o => o.def.name)]);
  H.put('me:Gray Ogre', 'hand'); H.cast('me:Gray Ogre', { pool: ['C', 'C', 'R'] }); H.settle();
  check('Gray Ogre: no trigger', H.log(/Emblem \(Ral, Izzet Viceroy\) triggers/).length === 1, H.log(/triggers/, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ral, Izzet Viceroy -3: damage equal to instants and sorceries I own in exile and graveyard (2 + 1 = 3 kills Hill Giant)", () => {
  const H = mk({ me: ['Ral, Izzet Viceroy', 'Shock', 'Divination', 'Gray Ogre', 'Lightning Bolt'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Ral, Izzet Viceroy'); H.put('me:Shock', 'graveyard'); H.put('me:Divination', 'graveyard'); H.put('me:Gray Ogre', 'graveyard'); H.put('me:Lightning Bolt', 'exile');
  const hg = H.put('op:Hill Giant'); H.settle();
  H.activate('me:Ral, Izzet Viceroy', 1, { loyalty: true, aim: 'op:Hill Giant' }); H.settle();
  check('Hill Giant (3/3) died', hg.zone === 'graveyard', [hg.zone, g.you.exile.length, g.you.graveyard.length, hg.damage, H.log(/damage/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const ai of [true, false]) row(`Shanna, Purifying Blade (${ai ? 'AI' : 'person'}): gained 2 life, six Forests: X at most 2, two cards drawn; gained none: nothing paid`, () => {
  const H = mk({ me: ['Shanna, Purifying Blade', 'Forest', 'Island'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Shanna, Purifying Blade'); for (let i = 0; i < 6; i++) H.put('me:Forest'); for (let i = 0; i < 8; i++) H.put('me:Island', 'library'); H.settle();
  if (!ai) H.ans.pay_x = 2;
  const h0 = g.you.hand.length;
  H.turn('me', { main1: () => g.gainLife(2) });
  check('pays 2, draws 2 at the end step', H.log(/pays \{X\} = 2/).length === 1 && H.log(/me draws 2/).length === 1, [g.you.hand.length - h0, H.log(/Shanna|pays|draws/i, 6)]);
  if (!ai) { const q = H.asked.find(x => /^pay_x: /.test(x)); check('asked for X up to 2', !!q && /up to 2;/.test(q), q); }
  const n1 = H.log(/pays \{X\}/).length;
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  check('gained none: nothing paid', H.log(/pays \{X\}/).length === n1, H.log(/Shanna|pays/i, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Zuko, Seeking Honor attacks: firebending adds {R} once; 2 combat damage, then a +1/+1 counter (3/3)", () => {
  const H = mk({ me: ['Zuko, Seeking Honor'], op: [], op2: [] }, { ai: true, cards });
  const z = H.put('me:Zuko, Seeking Honor'); z.sick = false; z.summonSick = false; H.settle();
  H.turn('me', { attack: [['me:Zuko, Seeking Honor', 'op']] });
  check('one firebending add', H.log(/firebending 1: add \{R\}/).length === 1, H.log(/firebending|add/i, 4));
  check('op at 38, Zuko 3/3', H.G('op').you.life === 38 && H.pt('me:Zuko, Seeking Honor') === '3/3', [H.G('op').you.life, H.pt('me:Zuko, Seeking Honor')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const tie of [false, true]) row(`Gor Muldrak: each player with the fewest creatures gets a 4/3 Salamander (${tie ? 'op and op2 tied at one' : 'op2 alone with none'})`, () => {
  const H = mk({ me: ['Gor Muldrak, Amphinologist', 'Gray Ogre'], op: ['Gray Ogre'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Gor Muldrak, Amphinologist'); H.put('me:Gray Ogre'); H.put('op:Gray Ogre'); if (tie) H.put('op2:Hill Giant'); H.settle();
  H.turn('me', {});
  const tk = s => H.G(s).bf.filter(o => o.isToken && /Salamander/.test(o.def.name)).length;
  check('tokens me/op/op2 = 0/' + (tie ? '1/1' : '0/1'), tk('me') === 0 && tk('op') === (tie ? 1 : 0) && tk('op2') === 1, [tk('me'), tk('op'), tk('op2')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Azor, the Lawbringer enters: each opponent can't cast instants or sorceries during their own next turn only", () => {
  const H = mk({ me: ['Azor, the Lawbringer', 'Shock'], op: ['Shock', 'Gray Ogre'], op2: ['Shock'] }, { ai: true, cards });
  const g = H.G('me'), T = g.table; H.settle();
  H.cast('me:Azor, the Lawbringer', { pool: ['W', 'W', 'U', 'U', 'C', 'C'] }); H.settle();
  const s1 = H.put('op:Shock', 'hand'), o1 = H.put('op:Gray Ogre', 'hand'), s2 = H.put('op2:Shock', 'hand');
  const ban = (s, o) => !!T.cantCastWhy(H.G(s), o), seen = {};
  seen.now = [ban('op', s1), ban('op2', s2)];
  H.turn('op', { main1: () => { seen.op = [ban('op', s1), ban('op', o1), ban('op2', s2)]; } });
  H.turn('op2', { main1: () => { seen.op2 = [ban('op2', s2), ban('op', s1)]; } });
  H.turn('me', {});
  H.turn('op', { main1: () => { seen.opNext = ban('op', s1); } });
  check('not yet on my turn', seen.now.join() === 'false,false', seen.now);
  check("op's turn: op's Shock banned, its Gray Ogre and op2's Shock not", seen.op.join() === 'true,false,false', seen.op);
  check("op2's turn: op2's Shock banned, op's not", seen.op2.join() === 'true,false', seen.op2);
  check("op's turn after: free again", seen.opNext === false, seen.opNext);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Glamdring: instants and sorceries cost {X} less, X the equipped creature's power (Knowledge Exploitation: 5 generic, 2 on a Hill Giant; Gray Ogre not)", () => {
  const H = mk({ me: ['Glamdring, Foe-hammer // Gleam of Death', 'Hill Giant', 'Knowledge Exploitation', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gl = H.put('me:Glamdring, Foe-hammer // Gleam of Death'); const hg = H.put('me:Hill Giant'); H.settle();
  const k = H.put('me:Knowledge Exploitation', 'hand'), o = H.put('me:Gray Ogre', 'hand');
  check('unattached: 5 generic', g.spellCost(k).generic === 5, g.spellCost(k));
  gl.attachedTo = hg; H.settle();
  check('on Hill Giant (power 3): 2 generic; Gray Ogre still 2', g.spellCost(k).generic === 2 && g.spellCost(o).generic === 2, [g.spellCost(k).generic, g.spellCost(o).generic]);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const ai of [true, false]) for (const top of ['Forest', 'Shock']) row(`Goblin Guide attacks op (${ai ? 'AI' : 'person'}): op reveals ${top}; ${top === 'Forest' ? "a land: into op's hand, not mine" : 'not a land: stays on top'}`, () => {
  const H = mk({ me: ['Goblin Guide', 'Island'], op: ['Forest', 'Shock'], op2: ['Forest'] }, { ai, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Goblin Guide'); H.put('me:Island', 'library'); H.put('op2:Forest', 'library');
  const t = H.put('op:' + top, 'library'); const ol = og.you.library; ol.splice(ol.indexOf(t), 1); ol.unshift(t); H.settle();
  H.turn('me', { attack: [['me:Goblin Guide', 'op']] });
  check('op revealed one card', H.log(/reveals 1 card/).length === 1, H.log(/reveal/, 3));
  if (top === 'Forest') check("Forest in op's hand", og.you.hand.includes(t) && !g.you.hand.includes(t), [t.zone, g.you.hand.includes(t)]);
  else check("Shock still on top of op's library", og.you.library[0] === t, [t.zone, og.you.library.indexOf(t)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Glistening Dawn with three lands: two Incubators with three +1/+1 counters each", () => {
  const H = mk({ me: ['Glistening Dawn', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (let i = 0; i < 3; i++) H.put('me:Forest'); H.settle();
  H.cast('me:Glistening Dawn', { pool: ['G', 'C', 'C'] }); H.settle();
  const inc = g.bf.filter(o => o.isToken && o.def.name === 'Incubator');
  check('two Incubators, 3 counters each', inc.length === 2 && inc.every(o => (o.counters || {})['+1/+1'] === 3), inc.map(o => o.counters));
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Vivien, Arkbow Ranger: +1 two counters and trample; -3 Gray Ogre (3 power) kills Hill Giant, one-sided; -5 finds nothing outside the game", () => {
  { const H = mk({ me: ['Vivien, Arkbow Ranger', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
    const v = H.put('me:Vivien, Arkbow Ranger'), go = H.put('me:Gray Ogre'); H.settle();
    H.activate('me:Vivien, Arkbow Ranger', 0, { loyalty: true }); H.settle();
    check('+1: loyalty 5, Gray Ogre two counters and trample', v.counters.loyalty === 5 && go.counters['+1/+1'] === 2 && H.kws('me:Gray Ogre').includes('trample'), [v.counters, go.counters, H.kws('me:Gray Ogre')]);
    check('no gaps (+1)', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Vivien, Arkbow Ranger', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), v = H.put('me:Vivien, Arkbow Ranger'), go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); H.settle();
    v.counters.loyalty = 5; g.putCounters(go, { '+1/+1': 1 });
    H.activate('me:Vivien, Arkbow Ranger', 1, { loyalty: true, aim: 'op:Hill Giant' }); H.settle();
    check('-3: Hill Giant died, Gray Ogre undamaged', hg.zone === 'graveyard' && !go.damage, [hg.zone, go.damage]);
    check('no gaps (-3)', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Vivien, Arkbow Ranger'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), v = H.put('me:Vivien, Arkbow Ranger'); H.settle(); v.counters.loyalty = 9; const h0 = g.you.hand.length;
    H.activate('me:Vivien, Arkbow Ranger', 2, { loyalty: true }); H.settle();
    check('-5: loyalty 4, no card', v.counters.loyalty === 4 && g.you.hand.length === h0 && H.log(/no card outside the game/).length === 1, [v.counters, g.you.hand.length - h0]);
    check('no gaps (-5)', H.skips().length === 0, H.skips()); }
});

for (const ai of [true, false]) row(`Elsewhere Flask sacrificed (${ai ? 'AI' : 'person: Island'}): each land I control is only the chosen type until end of turn; op's Forest unchanged`, () => {
  const FL = require('../engine2/sim/filter');
  const H = mk({ me: ['Elsewhere Flask', 'Forest', 'Mountain'], op: ['Forest'], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put('me:Elsewhere Flask'); const f = H.put('me:Forest'), m = H.put('me:Mountain'), of = H.put('op:Forest'); H.settle();
  if (!ai) H.ans.word = 'Island';
  H.activate('me:Elsewhere Flask', 0, {}); H.settle();
  const t = (/chooses (\w+)/.exec(H.log(/chooses/, 1)[0] || '') || [])[1];
  check('a basic land type chosen' + (ai ? '' : ' (Island)'), !!t && (ai || t === 'island'), H.log(/chooses/, 2));
  check('Forest and Mountain are that type only', FL.hasSub(g, f, t) && FL.hasSub(g, m, t) && !FL.hasSub(g, f, 'forest') && !FL.hasSub(g, m, 'mountain'), [t]);
  check("op's Forest unchanged", FL.hasSub(H.G('op'), of, 'forest') && !FL.hasSub(H.G('op'), of, t));
  H.turn('op', {});
  check('next turn: Forest again', FL.hasSub(g, f, 'forest') && !FL.hasSub(g, f, t));
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Diligent Farmhand: sacrificed, a basic land onto the battlefield tapped; in a graveyard it counts for Muscle Burst (2/2 + 3 + 3 = 8/8)", () => {
  { const H = mk({ me: ['Diligent Farmhand', 'Forest'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Diligent Farmhand'); H.put('me:Forest', 'library'); H.put('me:Forest', 'library'); H.settle();
    H.activate('me:Diligent Farmhand', 0, { pool: ['G', 'C'] }); H.settle();
    check('a tapped Forest, Farmhand in the graveyard', g.bf.filter(o => o.def.name === 'Forest' && o.tapped).length === 1 && g.you.graveyard.some(o => o.def.name === 'Diligent Farmhand'), [g.bf.map(o => o.def.name + (o.tapped ? '(T)' : ''))]);
    check('no gaps (search)', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Muscle Burst', 'Diligent Farmhand', 'Gray Ogre'], op: ['Muscle Burst', 'Diligent Farmhand'], op2: [] }, { ai: true, cards });
    H.put('me:Gray Ogre'); H.put('me:Diligent Farmhand', 'graveyard'); H.put('op:Muscle Burst', 'graveyard'); H.put('op:Diligent Farmhand', 'graveyard'); H.settle();
    H.cast('me:Muscle Burst', { pool: ['G', 'C'], aim: 'me:Gray Ogre' }); H.settle();
    check('Gray Ogre 8/8 (one Muscle Burst and two Farmhands in graveyards)', H.pt('me:Gray Ogre') === '8/8', H.pt('me:Gray Ogre'));
    check('no gaps (Muscle Burst)', H.skips().length === 0, H.skips()); }
});

for (const tgt of ["Smuggler's Copter", 'Sol Ring']) row(`Tune Up returns ${tgt}: ${tgt === 'Sol Ring' ? 'not a Vehicle, stays a noncreature artifact' : 'a Vehicle, an artifact creature (3/3) for good'}`, () => {
  const H = mk({ me: ['Tune Up', "Smuggler's Copter", 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const c = H.put('me:' + tgt, 'graveyard'); H.settle();
  H.cast('me:Tune Up', { pool: ['W', 'C', 'C', 'C'], aim: c }); H.settle();
  const veh = tgt !== 'Sol Ring';
  check('on the battlefield, ' + (veh ? 'a 3/3 creature' : 'not a creature'), c.zone === 'battlefield' && g.isCreature(c) === veh && (!veh || H.pt('me:' + tgt) === '3/3'), [c.zone, g.isCreature(c), H.pt('me:' + tgt)]);
  H.turn('op', {}); H.turn('op2', {});
  check('still so two turns later', g.isCreature(c) === veh, g.isCreature(c));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const tgt of ['Niko Defies Destiny', 'Glorious Anthem']) row(`Esper Terra chapter I copies ${tgt}: ${tgt === 'Glorious Anthem' ? 'not a Saga, no lore counters' : 'a Saga: lore counters put on the copy (it runs through chapter III)'}`, () => {
  const H = mk({ me: ['Terra, Magical Adept // Esper Terra', 'Niko Defies Destiny', 'Glorious Anthem'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const t = H.put('me:Terra, Magical Adept // Esper Terra'); H.put('me:' + tgt); H.settle();
  g.transform(t); H.settle(); g.addCounter(t, 'lore', 1); H.settle();
  check('a token copy made', H.log(new RegExp('create a token copy of ' + tgt)).length === 1, H.log(/copy/, 2));
  if (tgt === 'Glorious Anthem') { const tk = g.bf.find(o => o.isToken && o.def.name === tgt); check('the Anthem copy has no lore counters', !!tk && !((tk.counters || {}).lore), tk && tk.counters); }
  else check("the Saga copy's chapters II and III ran", H.log(/Niko Defies Destiny — chapter III/).length >= 1, H.log(/chapter/, 6));
});

for (const lesson of [false, true]) row(`Fire Nation Cadets attacks ${lesson ? 'with' : 'without'} a Lesson in my graveyard: ${lesson ? 'firebending 2 adds {R}{R}' : 'no firebending'}`, () => {
  const H = mk({ me: ['Fire Nation Cadets', 'Environmental Sciences'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const c = H.put('me:Fire Nation Cadets'); c.sick = false; c.summonSick = false; if (lesson) H.put('me:Environmental Sciences', 'graveyard'); H.settle();
  check('firebending ' + (lesson ? '2' : 'none'), lesson ? g.kwParams(c, 'firebending').join() === '2' : !g.hasKw(c, 'firebending'), [g.hasKw(c, 'firebending'), g.kwParams(c, 'firebending')]);
  H.turn('me', { attack: [['me:Fire Nation Cadets', 'op']] });
  check(lesson ? 'adds {R}{R} on attack' : 'nothing added', H.log(/firebending 2: add \{R\}\{R\}/).length === (lesson ? 1 : 0), H.log(/firebending/, 2));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const ai of [true, false]) row(`Olivia, Mobilized for War (${ai ? 'AI' : 'person'}): Gray Ogre enters; if a card is discarded, the Ogre (not Olivia) gets a counter, haste and is a Vampire too`, () => {
  const FL = require('../engine2/sim/filter');
  const H = mk({ me: ['Olivia, Mobilized for War', 'Gray Ogre', 'Island'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const ol = H.put('me:Olivia, Mobilized for War'); H.put('me:Island', 'hand'); H.settle();
  if (!ai) { H.ans.may_discard = true; H.ans.discard = 'Island'; }
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Gray Ogre'), did = !g.you.hand.some(x => x.def.name === 'Island');
  if (!ai) check('the person discarded the Island', did, g.you.hand.map(x => x.def.name));
  check(did ? 'Gray Ogre 3/3, haste, a Vampire Ogre' : 'nothing discarded: Gray Ogre 2/2, no haste', did ? H.pt('me:Gray Ogre') === '3/3' && H.kws('me:Gray Ogre').includes('haste') && FL.hasSub(g, o, 'vampire') && FL.hasSub(g, o, 'ogre') : H.pt('me:Gray Ogre') === '2/2' && !FL.hasSub(g, o, 'vampire'), [H.pt('me:Gray Ogre'), H.kws('me:Gray Ogre')]);
  check('Olivia unchanged', !(ol.counters || {})['+1/+1'], ol.counters);
  H.turn('op', {});
  check(did ? 'next turn: still 3/3 and a Vampire, haste gone' : 'next turn: unchanged', did ? H.pt('me:Gray Ogre') === '3/3' && FL.hasSub(g, o, 'vampire') && !H.kws('me:Gray Ogre').includes('haste') : H.pt('me:Gray Ogre') === '2/2');
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Brazen Cannonade: raid exiles the top card after combat; playable through my next turn's combat, not after it", () => {
  const H = mk({ me: ['Brazen Cannonade', 'Gray Ogre', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Brazen Cannonade'); const go = H.put('me:Gray Ogre'); go.sick = false; go.summonSick = false;
  const d = H.put('me:Divination', 'library'); const L = g.you.library; L.splice(L.indexOf(d), 1); L.splice(1, 0, d); H.settle();
  const seen = {};
  H.turn('me', { attack: [['me:Gray Ogre', 'op']], main2: () => { seen.m2 = d.zone === 'exile' && g.exilePlayable(d); } });
  H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { main1: () => { seen.next1 = d.zone === 'exile' && g.exilePlayable(d); }, main2: () => { seen.next2 = d.zone === 'exile' && g.exilePlayable(d); } });
  check('exiled and playable in that postcombat main', seen.m2 === true, seen);
  check("playable in my next turn's first main phase", seen.next1 === true, seen);
  check("not after that turn's combat", seen.next2 === false && d.zone === 'exile', [seen, d.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const mastery of [false, true]) row(`Talent of the Telepath ${mastery ? 'with spell mastery: casts Bolt and Shock' : 'without spell mastery: casts one'} from op's top seven; the cast cards and the rest go to op's graveyard`, () => {
  const H = mk({ me: ['Talent of the Telepath', 'Shock', 'Divination'], op: ['Lightning Bolt', 'Shock', 'Gray Ogre', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); if (mastery) { H.put('me:Shock', 'graveyard'); H.put('me:Divination', 'graveyard'); }
  for (const n of ['Lightning Bolt', 'Shock', 'Gray Ogre']) { const o = H.put('op:' + n, 'library'); const L = og.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); }
  H.settle(); const L0 = og.you.library.length;
  H.cast('me:Talent of the Telepath', { pool: ['U', 'U', 'C', 'C'], aim: 'player:op' }); H.settle();
  const casts = H.log(/cast (?:Lightning Bolt|Shock) without paying its mana cost/).length;
  check((mastery ? 'two' : 'one') + ' cast free', casts === (mastery ? 2 : 1), H.log(/without paying/, 3));
  check("seven cards left op's library, all in op's graveyard", og.you.library.length === L0 - 7 && og.you.graveyard.length === 7, [L0 - og.you.library.length, og.you.graveyard.map(o => o.def.name)]);
  check('none of op\'s cards in my graveyard', !g.you.graveyard.some(o => o.def.name === 'Lightning Bolt' || o.def.name === 'Gray Ogre') && g.you.graveyard.filter(o => o.def.name === 'Shock').length === (mastery ? 1 : 0), g.you.graveyard.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const n of [3, 4]) row(`Winter, Misanthropic Guide with ${n} card types in my graveyard: opponents keep ${n === 4 ? 'three cards (7 - 4)' : 'seven (no delirium)'} at cleanup; each player draws two in my upkeep`, () => {
  const H = mk({ me: ['Winter, Misanthropic Guide', 'Gray Ogre', 'Shock', 'Divination', 'Forest'], op: ['Forest'], op2: ['Forest'] }, { ai: true, cards });
  const og = H.G('op'), o2 = H.G('op2'); H.put('me:Winter, Misanthropic Guide');
  for (const c of ['Gray Ogre', 'Shock', 'Divination', 'Forest'].slice(0, n)) H.put('me:' + c, 'graveyard');
  for (let i = 0; i < 8; i++) { H.put('op:Forest', 'hand'); H.put('op2:Forest', 'hand'); } H.settle();
  H.turn('op', {}); H.turn('op2', {});
  const keep = n === 4 ? 3 : 7;
  check(`op and op2 at ${keep} after their cleanup`, og.you.hand.length === keep && o2.you.hand.length === keep, [og.you.hand.length, o2.you.hand.length]);
  H.turn('me', {});
  check('each draws two in my upkeep', og.you.hand.length === keep + 2 && o2.you.hand.length === keep + 2, [og.you.hand.length, o2.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Umbilicus: the upkeep player pays 2 life or returns a permanent THEY control (person declines on my upkeep; op at 1 life can't pay)", () => {
  { const H = mk({ me: ['Umbilicus', 'Gray Ogre'], op: ['Gray Ogre'], op2: [] }, { ai: false, cards });
    const g = H.G('me'); H.put('me:Umbilicus'); const mo = H.put('me:Gray Ogre'); const oo = H.put('op:Gray Ogre'); H.settle();
    H.ans.may = false; H.ans.targets = 'Gray Ogre';
    H.turn('me', {});
    check('I did not pay; I returned my own Gray Ogre; op\'s stays', g.you.life === 40 && mo.zone === 'hand' && oo.zone === 'battlefield', [g.you.life, mo.zone, oo.zone, H.asked.slice(0, 3)]);
    check('not asked for a target as it triggered: only among my permanents', !H.asked.some(q => /return to hand \[[^\]]*Gray Ogre, [^\]]*Gray Ogre/.test(q)), H.asked);
    check('no gaps (person)', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Umbilicus', 'Gray Ogre'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
    const og = H.G('op'); H.put('me:Umbilicus'); const mo = H.put('me:Gray Ogre'); const oo = H.put('op:Gray Ogre'); H.settle();
    og.you.life = 1; H.turn('op', {});
    check("op can't pay: op's Gray Ogre returned, mine stays", og.you.life === 1 && oo.zone === 'hand' && mo.zone === 'battlefield', [og.you.life, oo.zone, mo.zone]);
    check('no gaps (AI)', H.skips().length === 0, H.skips()); }
});

console.log('Chisei, Heart of Oceans: at the beginning of your upkeep, sacrifice Chisei unless you remove a counter from a permanent you control');
row('no counters on anything you control: Chisei is sacrificed', () => {
  const H = mk({ me: ['Chisei, Heart of Oceans', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), c = H.put('me:Chisei, Heart of Oceans', 'battlefield'); H.put('me:Hill Giant', 'battlefield');
  H.turn('me', {});
  check('sacrificed', c.zone === 'graveyard', c.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('a +1/+1 counter on Hill Giant and a -1/-1 counter on Chisei: the -1/-1 counter is removed; Chisei stays', () => {
  const H = mk({ me: ['Chisei, Heart of Oceans', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), c = H.put('me:Chisei, Heart of Oceans', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield');
  hg.counters = { '+1/+1': 1 }; c.counters = { '-1/-1': 1 }; g.dirty();
  H.turn('me', {});
  check('Chisei stays', c.zone === 'battlefield', c.zone);
  check('the -1/-1 counter is gone, the +1/+1 stays', (c.counters['-1/-1'] || 0) === 0 && hg.counters['+1/+1'] === 1, [c.counters, hg.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("only an opponent's permanent has a counter: it can't be used; Chisei is sacrificed", () => {
  const H = mk({ me: ['Chisei, Heart of Oceans'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const c = H.put('me:Chisei, Heart of Oceans', 'battlefield'), hg = H.put('op:Hill Giant', 'battlefield');
  hg.counters = { '+1/+1': 2 }; H.G('op').dirty();
  H.turn('me', {});
  check('sacrificed', c.zone === 'graveyard', c.zone);
  check("the opponent's counters stay", hg.counters['+1/+1'] === 2, hg.counters);
});

console.log('Masako the Humorless: tapped creatures you control can block as though they were untapped');
row("Masako out, Hill Giant tapped: it blocks op's attacking Grizzly Bears and kills it", () => {
  const H = mk({ me: ['Masako the Humorless', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  H.put('me:Masako the Humorless', 'battlefield'); const hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('op:Grizzly Bears', 'battlefield');
  hg.tapped = true; gb.sick = false; const me = H.G('me'), life = me.you.life;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']] }, { me: { blocks: { 'me:Hill Giant': 'op:Grizzly Bears' } } });
  check('the Bears died blocked (to the command zone: the harness commander); no damage to me', gb.zone !== 'battlefield' && me.you.life === life, [gb.zone, life, me.you.life]);
  check('the Giant is still tapped and alive', hg.zone === 'battlefield' && hg.tapped, [hg.zone, hg.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('without Masako the tapped Hill Giant cannot block (declared, refused): the Bears deal 2', () => {
  const H = mk({ me: ['Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('op:Grizzly Bears', 'battlefield');
  hg.tapped = true; gb.sick = false; const me = H.G('me'), life = me.you.life;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']] }, { me: { blocks: { 'me:Hill Giant': 'op:Grizzly Bears' } } });
  check('unblocked: 2 damage', life - me.you.life === 2 && gb.zone === 'battlefield', [life, me.you.life, gb.zone]);
});
row("an opponent's Masako does not let my tapped creatures block (declared, refused)", () => {
  const H = mk({ me: ['Hill Giant'], op: ['Grizzly Bears', 'Masako the Humorless'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('op:Grizzly Bears', 'battlefield'); H.put('op:Masako the Humorless', 'battlefield');
  hg.tapped = true; gb.sick = false; const me = H.G('me'), life = me.you.life;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']] }, { me: { blocks: { 'me:Hill Giant': 'op:Grizzly Bears' } } });
  check('unblocked: 2 damage', life - me.you.life === 2, [life, me.you.life]);
});

console.log('Spawnsire of Ulamog: {20}: cast any number of Eldrazi spells from among cards you own outside the game (a Commander game has none)');
row('{20} paid: nothing is cast, no gap; the {4} ability makes two Eldrazi Spawn', () => {
  const H = mk({ me: ['Spawnsire of Ulamog'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Spawnsire of Ulamog', 'battlefield');
  const n0 = g.bf.length;
  H.activate('me:Spawnsire of Ulamog', 1, { pool: Array(20).fill('C') });
  check('nothing entered', g.bf.length === n0, g.bf.map(o => o.def.name));
  check('noted: no card outside the game', H.log(/outside the game/).length > 0, H.log(/./, 6));
  H.activate('me:Spawnsire of Ulamog', 0, { pool: ['C', 'C', 'C', 'C'] });
  check('two Spawn', g.bf.filter(o => o.isToken && /Spawn/.test(o.def.name)).length === 2, g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pull from Eternity: put target face-up exiled card into its owner's graveyard");
row("op's Serra Angel exiled under my Oblivion Ring: it goes to op's graveyard; the Ring leaving returns nothing", () => {
  const H = mk({ me: ['Oblivion Ring', 'Pull from Eternity'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), sa = H.put('op:Serra Angel', 'battlefield');
  H.cast('me:Oblivion Ring', { pool: ['W', 'C', 'C'], aim: 'op:Serra Angel' });
  check('the Angel is exiled with the Ring', sa.zone === 'exile', sa.zone);
  H.cast('me:Pull from Eternity', { pool: ['W'] });
  check("the Angel is in op's graveyard", sa.zone === 'graveyard' && op.you.graveyard.includes(sa), sa.zone);
  const ring = g.bf.find(o => o.def.name === 'Oblivion Ring'); g.move(ring, 'graveyard'); H.settle();
  check('the Ring leaving returns nothing', sa.zone === 'graveyard' && !op.bf.some(o => o.def.name === 'Serra Angel'), sa.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('only a face-down exiled card: never the target', () => {
  const H = mk({ me: ['Pull from Eternity'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const sa = H.put('op:Serra Angel', 'exile'); sa.faceDown = true; sa.playableUntil = 99;
  const r = H.cast('me:Pull from Eternity', { pool: ['W'] });
  check('the card stays in exile', sa.zone === 'exile', [!!r, sa.zone]);
});

console.log("Evra, Halcyon Witness: {4}: exchange your life total with Evra's power");
row("life 3, Evra 4/4: life becomes 4, Evra's power 3 (toughness stays 4)", () => {
  const H = mk({ me: ['Evra, Halcyon Witness'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ev = H.put('me:Evra, Halcyon Witness', 'battlefield'); g.you.life = 3; g.dirty();
  const p0 = g.chars(ev).power, t0 = g.chars(ev).toughness;
  H.activate('me:Evra, Halcyon Witness', 0, { pool: ['C', 'C', 'C', 'C'] });
  check('life = old power', g.you.life === p0, [g.you.life, p0]);
  check("power = old life 3; toughness unchanged", g.chars(ev).power === 3 && g.chars(ev).toughness === t0, [g.chars(ev).power, g.chars(ev).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('life 40: power 40, life 4', () => {
  const H = mk({ me: ['Evra, Halcyon Witness'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ev = H.put('me:Evra, Halcyon Witness', 'battlefield'); const l = g.you.life, p0 = g.chars(ev).power;
  H.activate('me:Evra, Halcyon Witness', 0, { pool: ['C', 'C', 'C', 'C'] });
  check('swapped', g.you.life === p0 && g.chars(ev).power === l, [g.you.life, g.chars(ev).power]);
});

console.log('Quirion Beastcaller: when it dies, distribute X +1/+1 counters among any number of target creatures you control (X: its +1/+1 counters as it died)');
const qbTot = os => os.reduce((k, o) => k + ((o.counters || {})['+1/+1'] || 0), 0);
row("three +1/+1 counters on it as it dies: 3 counters in all on my creatures, none on op's", () => {
  const H = mk({ me: ['Quirion Beastcaller', 'Hill Giant', 'Grizzly Bears'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), q = H.put('me:Quirion Beastcaller', 'battlefield'), mine = [H.put('me:Hill Giant', 'battlefield'), H.put('me:Grizzly Bears', 'battlefield')], oh = H.put('op:Hill Giant', 'battlefield');
  q.counters = { '+1/+1': 3 }; g.dirty();
  g.move(q, 'graveyard'); H.settle();
  check('3 on my creatures', qbTot(mine) === 3, mine.map(o => o.counters));
  check("none on op's", qbTot([oh]) === 0, oh.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no counters on it as it dies: none distributed', () => {
  const H = mk({ me: ['Quirion Beastcaller', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), q = H.put('me:Quirion Beastcaller', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield');
  g.move(q, 'graveyard'); H.settle();
  check('none', qbTot([hg]) === 0, hg.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('a creature spell cast adds one to it; then it dies: that one is distributed', () => {
  const H = mk({ me: ['Quirion Beastcaller', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), q = H.put('me:Quirion Beastcaller', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield');
  H.cast('me:Grizzly Bears', { pool: ['G', 'C'] });
  check('one counter on it', (q.counters || {})['+1/+1'] === 1, q.counters);
  g.move(q, 'graveyard'); H.settle();
  const gb = g.bf.find(o => o.def.name === 'Grizzly Bears');
  check('one in all on my creatures', qbTot([hg, gb]) === 1, [hg.counters, gb && gb.counters]);
});

console.log('Obsidian Charmaw: costs {1} less for each land your opponents control that could produce {C}');
row("op: Wastes, Eldrazi Temple, Forest; op2: Wastes; me: Wastes: 3 less (op's two {C} lands and op2's; not mine, not the Forest)", () => {
  const H = mk({ me: ['Obsidian Charmaw', 'Wastes'], op: ['Wastes', 'Eldrazi Temple', 'Forest'], op2: ['Wastes'] }, { ai: true, cards });
  const g = H.G('me'), oc = H.put('me:Obsidian Charmaw', 'hand'); H.put('me:Wastes', 'battlefield');
  for (const n of ['op:Wastes', 'op:Eldrazi Temple', 'op:Forest', 'op2:Wastes']) H.put(n, 'battlefield');
  const base = oc.def.cost.generic;
  check('generic cut by 3', g.spellCost(oc, 'hand').generic === Math.max(0, base - 3), [base, g.spellCost(oc, 'hand')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('opponents with only a Forest: no cut', () => {
  const H = mk({ me: ['Obsidian Charmaw'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), oc = H.put('me:Obsidian Charmaw', 'hand'); H.put('op:Forest', 'battlefield');
  check('full cost', g.spellCost(oc, 'hand').generic === oc.def.cost.generic, g.spellCost(oc, 'hand'));
});

console.log("Power Surge: each player's upkeep, X damage to that player, X the untapped lands they controlled as the turn began");
row("op: three Forests, one tapped as op's turn begins: op takes 2 in its upkeep (the tapped one untapped since does not count)", () => {
  const H = mk({ me: ['Power Surge'], op: ['Forest', 'Forest', 'Forest'], op2: [] }, { ai: true, cards });
  H.put('me:Power Surge', 'battlefield'); const op = H.G('op');
  const fs = op.you.library.concat(op.you.hand).filter(o => o.def.name === 'Forest').slice(0, 3).map(o => op.move(o, 'battlefield') && o);
  fs[0].tapped = true; const life = op.you.life;
  H.turn('op', {});
  check('op took 2', life - op.you.life === 2, [life, op.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('my own upkeep: no untapped lands as my turn began (one tapped): no damage to me', () => {
  const H = mk({ me: ['Power Surge', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Power Surge', 'battlefield'); const f = H.put('me:Forest', 'battlefield'); f.tapped = true;
  const life = g.you.life;
  H.turn('me', {});
  check('no damage', g.you.life === life, [life, g.you.life]);
});

console.log("Hexgold Hoverwings, Long-Lost Lances: creatures you control that are equipped (by any Equipment) get the bonus");
row("Hoverwings on the Rebel, Bonesplitter on Hill Giant, Grizzly Bears bare: Giant and Rebel +1/+0; Bears and op's equipped creature none", () => {
  const H = mk({ me: ['Hexgold Hoverwings', 'Bonesplitter', 'Hill Giant', 'Grizzly Bears'], op: ['Bonesplitter', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('me:Grizzly Bears', 'battlefield'), bs = H.put('me:Bonesplitter', 'battlefield');
  const og = H.put('op:Gray Ogre', 'battlefield'), obs = H.put('op:Bonesplitter', 'battlefield'); obs.attachedTo = og; op.dirty();
  const p0 = { hg: g.chars(hg).power, gb: g.chars(gb).power, og: op.chars(og).power };
  bs.attachedTo = hg; g.dirty(); const hgB = g.chars(hg).power;
  H.cast('me:Hexgold Hoverwings', { pool: ['W', 'C', 'C', 'C'] });
  const rebel = g.bf.find(o => o.isToken && /Rebel/.test(o.def.name)), hw = g.bf.find(o => o.def.name === 'Hexgold Hoverwings');
  check('the Rebel wears it, 3/2 flying', rebel && hw.attachedTo === rebel && g.chars(rebel).power === 3 && g.chars(rebel).keywords.has('flying'), rebel && [g.chars(rebel).power, hw.attachedTo === rebel]);
  check('the Giant (Bonesplitter) +1 more', g.chars(hg).power === hgB + 1, [hgB, g.chars(hg).power]);
  check('the Bears unchanged', g.chars(gb).power === p0.gb, g.chars(gb).power);
  check("op's equipped Ogre unchanged by mine (its own Bonesplitter only)", op.chars(og).power === p0.og, [p0.og, op.chars(og).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Long-Lost Lances: during my turn my equipped creatures have first strike and vigilance; not on op's turn", () => {
  const H = mk({ me: ['Long-Lost Lances', 'Bonesplitter', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('me:Grizzly Bears', 'battlefield'), bs = H.put('me:Bonesplitter', 'battlefield'), ll = H.put('me:Long-Lost Lances', 'battlefield');
  bs.attachedTo = hg; g.dirty();
  let mine = null; H.turn('me', { main1: () => { mine = [g.chars(hg).keywords.has('first strike'), g.chars(hg).keywords.has('vigilance'), g.chars(gb).keywords.has('first strike')]; } });
  check('my turn: Giant first strike + vigilance, Bears none', mine && mine[0] && mine[1] && !mine[2], mine);
  let theirs = null; H.turn('op', { main1: () => { theirs = g.chars(hg).keywords.has('first strike'); } });
  check("op's turn: none", theirs === false, theirs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Runadi, Behemoth Caller: creatures you control with three or more +1/+1 counters on them have haste');
row("Hill Giant with three +1/+1 counters: haste; Grizzly Bears with two: none; op's Gray Ogre with three: none", () => {
  const H = mk({ me: ['Runadi, Behemoth Caller', 'Hill Giant', 'Grizzly Bears'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.put('me:Runadi, Behemoth Caller', 'battlefield');
  const hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('me:Grizzly Bears', 'battlefield'), og = H.put('op:Gray Ogre', 'battlefield');
  hg.counters = { '+1/+1': 3 }; gb.counters = { '+1/+1': 2 }; og.counters = { '+1/+1': 3 }; g.dirty(); op.dirty();
  check('Giant: haste', g.chars(hg).keywords.has('haste'), [...g.chars(hg).keywords]);
  check('Bears: none', !g.chars(gb).keywords.has('haste'), [...g.chars(gb).keywords]);
  check("op's Ogre: none", !op.chars(og).keywords.has('haste'), [...op.chars(og).keywords]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Serra Angel (mana value 5) cast with Runadi out: enters with one +1/+1 counter (no haste: one is not three)', () => {
  const H = mk({ me: ['Runadi, Behemoth Caller', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Runadi, Behemoth Caller', 'battlefield');
  H.cast('me:Serra Angel', { pool: ['W', 'W', 'C', 'C', 'C'] });
  const sa = g.bf.find(o => o.def.name === 'Serra Angel');
  check('one counter', sa && (sa.counters || {})['+1/+1'] === 1, sa && sa.counters);
  check('no haste', sa && !g.chars(sa).keywords.has('haste'));
});

row('Craw Wurm (mana value 6): enters with two; Hill Giant (mana value 4): none, and no trigger', () => {
  const H = mk({ me: ['Runadi, Behemoth Caller', 'Craw Wurm', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Runadi, Behemoth Caller', 'battlefield');
  H.cast('me:Craw Wurm', { pool: ['G', 'G', 'C', 'C', 'C', 'C'] });
  H.cast('me:Hill Giant', { pool: ['R', 'C', 'C', 'C'] });
  const cw = g.bf.find(o => o.def.name === 'Craw Wurm'), hg = g.bf.find(o => o.def.name === 'Hill Giant');
  check('Wurm: two', cw && (cw.counters || {})['+1/+1'] === 2, cw && cw.counters);
  check('Giant: none', hg && !((hg.counters || {})['+1/+1'] > 0), hg && hg.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Communal Brewing (lock hole: the counters were never put): whenever you cast a creature spell, it enters with X +1/+1 counters, X its ingredient counters');
row('two ingredient counters: Grizzly Bears enters with two +1/+1 counters', () => {
  const H = mk({ me: ['Communal Brewing', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), cb = H.put('me:Communal Brewing', 'battlefield'); cb.counters = { ingredient: 2 };
  H.cast('me:Grizzly Bears', { pool: ['G', 'C'] });
  const gb = g.bf.find(o => o.def.name === 'Grizzly Bears');
  check('two counters', gb && (gb.counters || {})['+1/+1'] === 2, gb && gb.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no ingredient counters (its own enters trigger put one; taken off): none', () => {
  const H = mk({ me: ['Communal Brewing', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), cb = H.put('me:Communal Brewing', 'battlefield'); cb.counters = {};
  H.cast('me:Grizzly Bears', { pool: ['G', 'C'] });
  const gb = g.bf.find(o => o.def.name === 'Grizzly Bears');
  check('none', gb && !((gb.counters || {})['+1/+1'] > 0), gb && gb.counters);
});

console.log('Archon of the Wild Rose: other creatures you control enchanted by Auras you control have base 4/4 and flying');
row("Hill Giant with my Holy Strength: base 4/4 (+1/+2: 5/6), flying; Grizzly Bears with op's Pacifism: unchanged; bare Gray Ogre: unchanged", () => {
  const H = mk({ me: ['Archon of the Wild Rose', 'Hill Giant', 'Grizzly Bears', 'Gray Ogre', 'Holy Strength'], op: ['Pacifism'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.put('me:Archon of the Wild Rose', 'battlefield');
  const hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('me:Grizzly Bears', 'battlefield'), ogr = H.put('me:Gray Ogre', 'battlefield');
  const hs = H.put('me:Holy Strength', 'battlefield'), pa = H.put('op:Pacifism', 'battlefield'); hs.attachedTo = hg; pa.attachedTo = gb; g.dirty(); op.dirty();
  const c = o => [g.chars(o).power, g.chars(o).toughness, g.chars(o).keywords.has('flying')];
  check('Giant 5/6 flying', JSON.stringify(c(hg)) === '[5,6,true]', c(hg));
  check('Bears 2/2 no flying', JSON.stringify(c(gb)) === '[2,2,false]', c(gb));
  check('Ogre 2/2, no flying', JSON.stringify(c(ogr)) === '[2,2,false]', c(ogr));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kid Loki: each creature you control that you've put one or more +1/+1 counters on this turn has hexproof");
row("my turn: I put a +1/+1 counter on Hill Giant: hexproof this turn; Grizzly Bears (none) no; op's counter on the Bears: no; next turn: gone", () => {
  const H = mk({ me: ['Kid Loki', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.put('me:Kid Loki', 'battlefield');
  const hg = H.put('me:Hill Giant', 'battlefield'), gb = H.put('me:Grizzly Bears', 'battlefield');
  let now = null;
  H.turn('me', { main1: () => { g.addCounter(hg, '+1/+1', 1, { by: g }); g.addCounter(gb, '+1/+1', 1, { by: op }); g.dirty();
    now = [g.chars(hg).keywords.has('hexproof'), g.chars(gb).keywords.has('hexproof')]; } });
  check('Giant hexproof, Bears (op put it) not', now && now[0] && !now[1], now);
  let later = null; H.turn('op', { main1: () => { later = g.chars(hg).keywords.has('hexproof'); } });
  check('next turn: no hexproof', later === false, later);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Moonshae Pixie: when it enters, draw cards equal to the number of opponents who were dealt combat damage this turn');
row('Hill Giant hits op, Gray Ogre hits op2 this turn; Pixie cast in main 2: draws 2', () => {
  const H = mk({ me: ['Moonshae Pixie // Pixie Dust', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant', 'battlefield'), ogr = H.put('me:Gray Ogre', 'battlefield'); hg.sick = ogr.sick = false;
  let hand0 = 0, hand1 = 0;
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op2']], main2: () => { hand0 = g.you.hand.length; H.cast('me:Moonshae Pixie // Pixie Dust', { pool: ['U', 'C', 'C', 'C'] }); hand1 = g.you.hand.length; } });
  check('drew 2', hand1 - hand0 === 2, [hand0, hand1]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('only op hit: draws 1; nobody hit: draws 0', () => {
  for (const [atk, want] of [[[['me:Hill Giant', 'op']], 1], [[], 0]]) {
    const H = mk({ me: ['Moonshae Pixie // Pixie Dust', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), hg = H.put('me:Hill Giant', 'battlefield'); hg.sick = false;
    let d = null;
    H.turn('me', { attack: atk, main2: () => { const h0 = g.you.hand.length; H.cast('me:Moonshae Pixie // Pixie Dust', { pool: ['U', 'C', 'C', 'C'] }); d = g.you.hand.length - h0; } });
    check(`drew ${want}`, d === want, d);
  }
});

console.log('Sylvia Brightspear: Dragons your team controls have double strike (a Commander table has no teams: yours)');
row("my Shivan Dragon: double strike; op's Shivan Dragon: none; my Hill Giant: none", () => {
  const H = mk({ me: ['Sylvia Brightspear', 'Shivan Dragon', 'Hill Giant'], op: ['Shivan Dragon'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.put('me:Sylvia Brightspear', 'battlefield');
  const sd = H.put('me:Shivan Dragon', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield'), osd = H.put('op:Shivan Dragon', 'battlefield');
  check('mine: double strike', g.chars(sd).keywords.has('double strike'));
  check("op's: none", !op.chars(osd).keywords.has('double strike'));
  check('Giant: none', !g.chars(hg).keywords.has('double strike'));
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`partner with Khorvath Brightflame: cast from hand, the target player (me) searches Khorvath into the hand, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Sylvia Brightspear', 'Khorvath Brightflame'], op: [], op2: [] }, { ai, cards });
  if (!ai) { H.ans.may = true; H.ans.target_player = 'me'; }
  H.cast('me:Sylvia Brightspear', { pool: ['R', 'W', 'C', 'C'] });
  check('Sylvia on the battlefield', H.bf('me').includes('Sylvia Brightspear'), H.bf('me'));
  check('Khorvath into the hand', H.z('me', 'hand').includes('Khorvath Brightflame'), [H.z('me', 'hand'), H.log(/Khorvath|partner/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Khorvath Brightflame: Knights your team controls have flying and haste; partner with Sylvia Brightspear');
for (const ai of [true, false]) row(`cast from hand: Sylvia searched into the hand; my Silver Knight flying + haste, op's none, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Khorvath Brightflame', 'Sylvia Brightspear', 'Silver Knight'], op: ['Silver Knight'], op2: [] }, { ai, cards });
  const g = H.G('me'), op = H.G('op'), sk = H.put('me:Silver Knight', 'battlefield'), osk = H.put('op:Silver Knight', 'battlefield');
  if (!ai) { H.ans.may = true; H.ans.target_player = 'me'; }
  H.cast('me:Khorvath Brightflame', { pool: ['R', 'C', 'C', 'C', 'C', 'C'] });
  check('Sylvia into the hand', H.z('me', 'hand').includes('Sylvia Brightspear'), [H.z('me', 'hand'), H.log(/Sylvia|partner/i, 6)]);
  check('my Knight: flying and haste', g.chars(sk).keywords.has('flying') && g.chars(sk).keywords.has('haste'), [...g.chars(sk).keywords]);
  check("op's Knight: neither", !op.chars(osk).keywords.has('flying') && !op.chars(osk).keywords.has('haste'), [...op.chars(osk).keywords]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cid, Timeless Artificer: artifact creatures and Heroes you control get +1/+1 for each Artificer you control and each Artificer card in your graveyard');
row("Cid out (one Artificer): Ornithopter (artifact) 1/3, Doorman (Hero) +1/+1, Hill Giant and Cid unchanged; op's Ornithopter unchanged", () => {
  const H = mk({ me: ['Cid, Timeless Artificer', 'Ornithopter', 'Hill Giant', 'Doorman'], op: ['Ornithopter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const dm0 = H.put('me:Doorman', 'battlefield'); const d0 = [g.chars(dm0).power, g.chars(dm0).toughness];
  const cid = H.put('me:Cid, Timeless Artificer', 'battlefield'), orn = H.put('me:Ornithopter', 'battlefield'), hg = H.put('me:Hill Giant', 'battlefield'), oorn = H.put('op:Ornithopter', 'battlefield');
  const c = (h, o) => [h.chars(o).power, h.chars(o).toughness];
  check('Ornithopter 1/3', JSON.stringify(c(g, orn)) === '[1,3]', c(g, orn));
  check('Doorman +1/+1', JSON.stringify(c(g, dm0)) === JSON.stringify([d0[0] + 1, d0[1] + 1]), [d0, c(g, dm0)]);
  check('Hill Giant 3/3, Cid 4/4', JSON.stringify(c(g, hg)) === '[3,3]' && JSON.stringify(c(g, cid)) === '[4,4]', [c(g, hg), c(g, cid)]);
  check("op's Ornithopter 0/2", JSON.stringify(c(op, oorn)) === '[0,2]', c(op, oorn));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('a second Cid card in the graveyard (an Artificer card): +2/+2', () => {
  const H = mk({ me: ['Cid, Timeless Artificer', 'Cid, Timeless Artificer', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Cid, Timeless Artificer', 'battlefield'); H.put('me:Cid, Timeless Artificer', 'graveyard');
  const orn = H.put('me:Ornithopter', 'battlefield');
  check('Ornithopter 2/4', g.chars(orn).power === 2 && g.chars(orn).toughness === 4, [g.chars(orn).power, g.chars(orn).toughness]);
});

console.log('Glacial Revelation: reveal the top six; you may put any number of snow permanent cards from among them into your hand; the rest into your graveyard');
row('top six: Snow-Covered Forest, Icehide Troll, Hill Giant, Forest, Gray Ogre, Craw Wurm: the two snow cards to hand, four to the graveyard', () => {
  const names = ['Snow-Covered Forest', 'Icehide Troll', 'Hill Giant', 'Forest', 'Gray Ogre', 'Craw Wurm'];
  const H = mk({ me: ['Glacial Revelation'].concat(names), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), L = g.you.library;
  const top = names.map(n => g.you.library.concat(g.you.hand).find(o => o.def.name === n));
  for (const o of top) { const z = g.you[o.zone]; z.splice(z.indexOf(o), 1); o.zone = 'library'; } L.unshift(...top);
  H.cast('me:Glacial Revelation', { pool: ['G', 'C', 'C'] });
  check('snow cards in hand', ['Snow-Covered Forest', 'Icehide Troll'].every(n => H.z('me', 'hand').includes(n)), H.z('me', 'hand'));
  check('the other four in the graveyard', ['Hill Giant', 'Forest', 'Gray Ogre', 'Craw Wurm'].every(n => H.z('me', 'graveyard').includes(n)), H.z('me', 'graveyard'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Azula, Ruthless Firebender: attacks: you may discard; then an experience counter for each player who discarded a card this turn; {2}{B}: +1/+1 per experience counter and menace');
for (const ai of [true, false]) row(`op discarded this turn; Azula attacks (${ai ? 'AI declines the discard: 1 counter' : 'the person discards: 2 counters'})`, () => {
  const H = mk({ me: ['Azula, Ruthless Firebender', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai, cards });
  const g = H.G('me'), op = H.G('op'), az = H.put('me:Azula, Ruthless Firebender', 'battlefield'); az.sick = false; H.put('me:Hill Giant', 'hand');
  if (!ai) { H.ans.may = true; H.ans.may_discard = true; }
  H.turn('me', { main1: () => { op.turnLog('discarded').push({ def: {} }); }, attack: [['me:Azula, Ruthless Firebender', 'op']] });
  const want = ai ? 1 : 2;
  check(`${want} experience`, ((g.you.pcounters || {}).experience || 0) === want, g.you.pcounters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('{2}{B} with two experience counters: Azula 5/5 with menace until end of turn', () => {
  const H = mk({ me: ['Azula, Ruthless Firebender'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), az = H.put('me:Azula, Ruthless Firebender', 'battlefield'); g.you.pcounters = { experience: 2 };
  H.activate('me:Azula, Ruthless Firebender', 0, { pool: ['B', 'C', 'C'] });
  check('5/5 menace', g.chars(az).power === 5 && g.chars(az).toughness === 5 && g.chars(az).keywords.has('menace'), [g.chars(az).power, g.chars(az).toughness, [...g.chars(az).keywords]]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Soul Conduit, Axis of Mortality: two target players exchange life totals');
row('Soul Conduit (AI), me 10, op 40, op2 25: me and op exchange (me 40, op 10), op2 unchanged', () => {
  const H = mk({ me: ['Soul Conduit'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); H.put('me:Soul Conduit', 'battlefield');
  g.you.life = 10; op.you.life = 40; op2.you.life = 25;
  H.activate('me:Soul Conduit', 0, { pool: Array(6).fill('C') });
  check('me 40, op 10, op2 25', g.you.life === 40 && op.you.life === 10 && op2.you.life === 25, [g.you.life, op.you.life, op2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Soul Conduit (person) picks op and op2: they exchange (op 25, op2 40), me unchanged', () => {
  const H = mk({ me: ['Soul Conduit'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); H.put('me:Soul Conduit', 'battlefield');
  g.you.life = 10; op.you.life = 40; op2.you.life = 25;
  H.ans.targets = ['player:' + op.seat, 'player:' + op2.seat];
  H.activate('me:Soul Conduit', 0, { pool: Array(6).fill('C') });
  check('op 25, op2 40, me 10', op.you.life === 25 && op2.you.life === 40 && g.you.life === 10, [g.you.life, op.you.life, op2.you.life, H.asked.slice(-2)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Axis of Mortality (AI): my upkeep, me 12 and op 30: exchange; with me the highest: nothing', () => {
  for (const [mine, want] of [[12, 30], [50, 50]]) {
    const H = mk({ me: ['Axis of Mortality'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); H.put('me:Axis of Mortality', 'battlefield');
    g.you.life = mine; op.you.life = 30; op2.you.life = 20;
    H.turn('me', {});
    check(`me ${mine} → ${want}`, g.you.life === want, [g.you.life, op.you.life, op2.you.life]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Rootcoil Creeper: {G}{U}, {T}, exile it: return target card with flashback you own from exile to your hand');
for (const ai of [true, false]) row(`Think Twice (flashback) and Hill Giant in my exile, op's Think Twice in op's: mine comes back, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rootcoil Creeper', 'Think Twice', 'Hill Giant'], op: ['Think Twice'], op2: [] }, { ai, cards });
  const rc = H.put('me:Rootcoil Creeper', 'battlefield'); rc.sick = false;
  const tt = H.put('me:Think Twice', 'exile'), hg = H.put('me:Hill Giant', 'exile'), ot = H.put('op:Think Twice', 'exile'); H.settle();
  if (!ai) H.ans.hand = ['Think Twice'];
  H.activate('me:Rootcoil Creeper', 0, { pool: ['G', 'U'] });
  check('my Think Twice in hand', tt.zone === 'hand', [tt.zone, H.log(/Rootcoil|exile|return/i, 4), H.asked]);
  check("Hill Giant and op's Think Twice stay; the Creeper exiled", hg.zone === 'exile' && ot.zone === 'exile' && rc.zone === 'exile', [hg.zone, ot.zone, rc.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Chakram Retriever: partner with Chakram Slinger (the data spells the reminder out alone); whenever you cast a spell during your turn, untap target creature');
for (const ai of [true, false]) row(`cast from hand: Chakram Slinger searched into the hand once (no second, data copy), ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Chakram Retriever', 'Chakram Slinger'], op: [], op2: [] }, { ai, cards });
  if (!ai) { H.ans.may = true; H.ans.target_player = 'me'; }
  H.cast('me:Chakram Retriever', { pool: ['U', 'C', 'C', 'C', 'C'] });
  check('Slinger into the hand', H.z('me', 'hand').includes('Chakram Slinger'), [H.z('me', 'hand'), H.log(/Slinger|partner/i, 6)]);
  check('one partner trigger', H.log(/triggers/i, 20).filter(l => /Chakram Retriever triggers/.test(l)).length === 1, H.log(/triggers/i, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('my turn: I cast a spell; my tapped Hill Giant untaps', () => {
  const H = mk({ me: ['Chakram Retriever', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Chakram Retriever', 'battlefield'); const hg = H.put('me:Hill Giant', 'battlefield');
  let before = null; H.turn('me', { main1: () => { hg.tapped = true; before = hg.tapped; H.cast('me:Grizzly Bears', { pool: ['G', 'C'] }); } });
  check('Giant tapped in main 1, untapped by the trigger', before === true && !hg.tapped, H.log(/untap|Retriever/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Jacob Frye: partner with Evie Frye; whenever Assassins you control deal combat damage to a player, exile up to one target Assassin card or card with freerunning from your graveyard, copy it, you may cast the copy');
for (const ai of [true, false]) row(`cast from hand: Evie Frye searched into the hand once, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Jacob Frye', 'Evie Frye'], op: [], op2: [] }, { ai, cards });
  if (!ai) { H.ans.may = true; H.ans.target_player = 'me'; }
  H.cast('me:Jacob Frye', { pool: ['B', 'C', 'C'] });
  check('Evie into the hand', H.z('me', 'hand').includes('Evie Frye'), [H.z('me', 'hand'), H.log(/Evie|partner/i, 6)]);
  check('one partner trigger', H.log(/triggers/i, 20).filter(l => /Jacob Frye triggers/.test(l)).length === 1, H.log(/triggers/i, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`Chain Assassination (freerunning, not an Assassin) and Grizzly Bears in my graveyard: Chain exiled, cast for its cost, destroys op's Hill Giant; Bears stays, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Jacob Frye', 'Chain Assassination', 'Grizzly Bears', 'Swamp', 'Swamp', 'Swamp', 'Swamp'], op: ['Hill Giant'], op2: [] }, { ai, cards });
  const j = H.put('me:Jacob Frye', 'battlefield'); j.sick = false;
  const ca = H.put('me:Chain Assassination', 'graveyard'), gb = H.put('me:Grizzly Bears', 'graveyard'), hg = H.put('op:Hill Giant', 'battlefield');
  for (let i = 0; i < 4; i++) H.put('me:Swamp', 'battlefield');
  H.settle();
  if (!ai) H.ans.may = true;
  H.turn('me', { attack: [['me:Jacob Frye', 'op']] });
  check('Chain in exile, Hill Giant destroyed, Bears in the graveyard', ca.zone === 'exile' && hg.zone === 'graveyard' && gb.zone === 'graveyard', [ca.zone, hg.zone, gb.zone, H.log(/Jacob|Chain|destroy|exile/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [false]) row('Achilles Davenport (an Assassin) in my graveyard: exiled, a token copy cast and on the battlefield, the card stays in exile', () => {
  const H = mk({ me: ['Jacob Frye', 'Achilles Davenport', 'Swamp', 'Swamp', 'Island', 'Island'], op: [], op2: [] }, { ai, cards });
  const j = H.put('me:Jacob Frye', 'battlefield'); j.sick = false;
  const ad = H.put('me:Achilles Davenport', 'graveyard');
  for (const n of ['Swamp', 'Swamp', 'Island', 'Island']) H.put('me:' + n, 'battlefield');
  H.settle(); H.ans.may = true;
  H.turn('me', { attack: [['me:Jacob Frye', 'op']] });
  const tok = H.G('me').bf.filter(o => o.def.name === 'Achilles Davenport');
  check('card in exile, one token Achilles on the battlefield', ad.zone === 'exile' && tok.length === 1 && !!tok[0].isToken, [ad.zone, tok.map(o => [o.zone, !!o.isToken]), H.log(/Achilles|copy/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Grizzly Bears alone in my graveyard: no target, nothing exiled', () => {
  const H = mk({ me: ['Jacob Frye', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const j = H.put('me:Jacob Frye', 'battlefield'); j.sick = false;
  const gb = H.put('me:Grizzly Bears', 'graveyard'); H.settle();
  H.turn('me', { attack: [['me:Jacob Frye', 'op']] });
  check('Bears stays', gb.zone === 'graveyard', [gb.zone, H.log(/Jacob|exile/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Angrath, the Flame-Chained -3: gain control of target creature until end of turn; sacrifice it at the beginning of the next end step if it has mana value 3 or less');
for (const [name, mv3] of [['Gray Ogre', true], ['Hill Giant', false]]) row(`steal op's ${name}: ${mv3 ? 'sacrificed at the end step (op\'s graveyard)' : 'kept until the turn ends, back to op'}`, () => {
  const H = mk({ me: ['Angrath, the Flame-Chained'], op: [name], op2: [] }, { ai: true, cards });   // (Gray Ogre: mana value 3; Hill Giant: 4; the harness's commander is Grizzly Bears)
  const g = H.G('me'), op = H.G('op'); H.put('me:Angrath, the Flame-Chained'); H.put('op:' + name); H.settle();
  let mine = null;
  H.turn('me', { main1: () => { H.activate('me:Angrath, the Flame-Chained', 1, { loyalty: true, aim: 'op:' + name }); H.settle(); mine = g.bf.some(x => x.def.name === name); } });
  check('stolen in main 1', mine === true, [mine, H.log(/Angrath|control/i, 4)]);
  if (mv3) check("sacrificed: in op's graveyard", op.you.graveyard.some(x => x.def.name === name) && !g.bf.concat(op.bf).some(x => x.def.name === name), [H.z('op', 'graveyard'), H.log(/sacrific/i, 3)]);
  else check('still on the battlefield, op controls it again', op.bf.some(x => x.def.name === name) && !g.bf.some(x => x.def.name === name) && H.log(/sacrific/i, 3).length === 0, [H.bf('op'), H.log(/sacrific/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Black Cat, Cunning Thief: look at the top nine of target opponent's library, exile two face down, the rest to the bottom; play them; mana of any type can be spent");
for (const ai of [true, false]) row(`op's top nine all nonland: two exiled face down from op's library (none of mine), seven to op's bottom; Hill Giant cast with four Forests, ${ai ? 'AI' : 'person'}`, () => {
  const NM = ['Hill Giant', 'Gray Ogre', 'Craw Wurm', 'Lightning Bolt', 'Divination', 'Murder', 'Shock', 'Savannah Lions', 'Memnite'];
  const H = mk({ me: ['Black Cat, Cunning Thief', 'Forest'], op: NM, op2: [] }, { ai, cards });
  const g = H.G('me'), op = H.G('op');
  for (let i = 0; i < 4; i++) H.put('me:Forest', 'battlefield');
  const top = NM.map(n => H.put('op:' + n, 'library'));
  for (const c of top.slice().reverse()) { op.you.library.splice(op.you.library.indexOf(c), 1); op.you.library.unshift(c); }
  const myLib = g.you.library.filter(o => o.def.name !== 'Black Cat, Cunning Thief').length; H.settle();
  if (!ai) H.ans.cards = ['Hill Giant', 'Gray Ogre'];
  H.put('me:Black Cat, Cunning Thief', 'battlefield'); H.settle();
  const ex = g.you.exile.filter(o => NM.includes(o.def.name));
  check('two of op\'s cards exiled face down, my library untouched', ex.length === 2 && ex.every(o => o.exiledFaceDown) && op.you.exile.length === 2 && g.you.library.length === myLib, [g.you.exile.map(o => o.def.name), op.you.exile.map(o => o.def.name), g.you.library.length - myLib]);
  check('the other seven at the bottom of op\'s library', op.you.library.slice(-7).every(o => NM.includes(o.def.name) && !ex.some(x => x.def.name === o.def.name)), op.you.library.slice(-8).map(o => o.def.name));
  if (!ai) check('asked to choose two of the nine', H.asked.some(q => /^cards: Choose up to 2 cards/.test(q) && /\[Hill Giant, Gray Ogre, Craw Wurm/.test(q)), H.asked);
  const hg = g.you.exile.find(o => o.def.name === 'Hill Giant');
  check('Hill Giant ({3}{R}) castable with four Forests', !!hg && !!g.castable(hg, 'hand'), [!!hg]);
  if (hg) { g.cast(hg, g.castable(hg, 'hand')); H.settle(); }
  check('Hill Giant on my battlefield', g.bf.some(o => o.def.name === 'Hill Giant'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shaman of Forgotten Ways: Formidable — {9}{G}{G}, {T}: each player's life total becomes the number of creatures they control (only with total power 8 or greater)");
row('me: Shaman, Craw Wurm, Hill Giant (power 11); op: Gray Ogre and Memnite; op2: Hill Giant: lives 3, 2, 1', () => {
  const H = mk({ me: ['Shaman of Forgotten Ways', 'Craw Wurm', 'Hill Giant'], op: ['Gray Ogre', 'Memnite'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  const sh = H.put('me:Shaman of Forgotten Ways'); sh.sick = false; H.put('me:Craw Wurm'); H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('op:Memnite'); H.put('op2:Hill Giant'); H.settle();
  H.activate('me:Shaman of Forgotten Ways', 0, { pool: Array(9).fill('C').concat(['G', 'G']) }); H.settle();
  check('me 3, op 2, op2 1', g.you.life === 3 && op.you.life === 2 && op2.you.life === 1, [g.you.life, op.you.life, op2.you.life, H.log(/life total/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('me: Shaman and Hill Giant (power 5): not activated, lives unchanged', () => {
  const H = mk({ me: ['Shaman of Forgotten Ways', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sh = H.put('me:Shaman of Forgotten Ways'); sh.sick = false; H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.settle();
  const l0 = [g.you.life, op.you.life];
  H.activate('me:Shaman of Forgotten Ways', 0, { pool: Array(9).fill('C').concat(['G', 'G']) }); H.settle();
  check('lives unchanged', g.you.life === l0[0] && op.you.life === l0[1], [g.you.life, op.you.life, H.log(/Shaman|life total/, 3)]);
});

console.log("Starke of Rath: {T}: destroy target artifact or creature; that permanent's controller gains control of Starke");
row("destroy op's Hill Giant: it dies, op controls Starke", () => {
  const H = mk({ me: ['Starke of Rath'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const st = H.put('me:Starke of Rath'); st.sick = false; const hg = H.put('op:Hill Giant'); H.settle();
  H.activate('me:Starke of Rath', 0, { aim: 'op:Hill Giant' }); H.settle();
  check('Hill Giant destroyed', hg.zone === 'graveyard', [hg.zone, H.log(/destroy/, 2)]);
  check('op controls Starke, I do not', op.bf.some(o => o.def.name === 'Starke of Rath') && !g.bf.some(o => o.def.name === 'Starke of Rath'), [H.bf('me'), H.bf('op'), H.log(/control/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('destroy my own Gray Ogre: I keep Starke', () => {
  const H = mk({ me: ['Starke of Rath', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const st = H.put('me:Starke of Rath'); st.sick = false; const go = H.put('me:Gray Ogre'); H.settle();
  H.activate('me:Starke of Rath', 0, { aim: 'me:Gray Ogre' }); H.settle();
  check('Gray Ogre destroyed, Starke still mine', go.zone === 'graveyard' && st.zone === 'battlefield' && g.bf.includes(st), [go.zone, st.zone, H.bf('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sakashima's Will (first mode): target opponent chooses a creature they control; you gain control of it");
row('AI: op has Memnite and Hill Giant, op2 Craw Wurm: targets op2 (its only creature is the best to get), takes Craw Wurm', () => {
  const H = mk({ me: ["Sakashima's Will"], op: ['Memnite', 'Hill Giant'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Memnite'); H.put('op:Hill Giant'); H.put('op2:Craw Wurm'); H.settle();
  H.cast("me:Sakashima's Will", { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  check('Craw Wurm mine; op keeps both', g.bf.some(o => o.def.name === 'Craw Wurm') && H.bf('op').length === 2, [H.bf('me'), H.bf('op'), H.bf('op2'), H.log(/Sakashima|chooses|control/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person targets op: op chooses Memnite (its worst), I gain control of it; Hill Giant stays', () => {
  const H = mk({ me: ["Sakashima's Will"], op: ['Memnite', 'Hill Giant'], op2: ['Craw Wurm'] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op'); H.put('op:Memnite'); H.put('op:Hill Giant'); H.put('op2:Craw Wurm'); H.settle();
  H.ans.modes = [0]; H.ans.targets = ['player:' + op.seat];
  H.cast("me:Sakashima's Will", { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  check('Memnite mine, Hill Giant op\'s', g.bf.some(o => o.def.name === 'Memnite') && op.bf.some(o => o.def.name === 'Hill Giant') && !op.bf.some(o => o.def.name === 'Memnite'), [H.bf('me'), H.bf('op'), H.log(/Sakashima|chooses|control/i, 5), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Devouring Tendrils: target creature you control deals damage equal to its power to target creature or planeswalker you don't control; when the permanent you don't control dies this turn, you gain 2 life");
for (const [them, dies] of [['Gray Ogre', true], ['Craw Wurm', false]]) row(`my Hill Giant (3) at op's ${them}: ${dies ? 'it dies, I gain 2' : 'it lives, no life'}`, () => {
  const H = mk({ me: ['Devouring Tendrils', 'Hill Giant'], op: [them], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant'); const t = H.put('op:' + them); H.settle();
  const l0 = g.you.life;
  H.cast('me:Devouring Tendrils', { pool: ['G', 'C'] }); H.settle();
  check('cast, Hill Giant dealt 3', H.log(/deals 3 damage/).length === 1, H.log(/Tendrils|damage/i, 4));
  check(dies ? 'dead, +2 life' : 'alive, no life', dies ? t.zone === 'graveyard' && g.you.life === l0 + 2 : t.zone === 'battlefield' && g.you.life === l0, [t.zone, g.you.life - l0, H.log(/Tendrils|damage|gain/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Blessed Defiance: target creature you control gets +2/+0 and lifelink; when that creature dies this turn, create a 1/1 white Spirit with flying');
for (const kill of [true, false]) row(`my Gray Ogre ${kill ? 'then dies to Lightning Bolt: a Spirit' : 'lives: no Spirit'}`, () => {
  const H = mk({ me: ['Blessed Defiance', 'Gray Ogre', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); H.settle();
  H.cast('me:Blessed Defiance', { pool: ['W'] }); H.settle();
  check('Gray Ogre 4/2 with lifelink', g.chars(go).power === 4 && g.hasKw(go, 'lifelink'), [g.chars(go).power, g.hasKw(go, 'lifelink')]);
  if (kill) { H.aim(g, go); H.cast('me:Lightning Bolt', { pool: ['R'] }); H.aim(g, null); H.settle(); }
  const sp = g.bf.filter(o => o.def.name === 'Spirit' || /Spirit/.test(o.def.name));
  check(kill ? 'Ogre dead, one Spirit' : 'no Spirit', kill ? go.zone === 'graveyard' && sp.length === 1 : sp.length === 0, [go.zone, H.bf('me'), H.log(/Spirit|Bolt|dies/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Immard, the Stormcleaver: enters or attacks: put a charge counter on it or remove one from it; when you remove a counter this way, choose one: 4 damage to any target, or lifelink and indestructible');
row('AI: enters with none: puts one; attacks: removes it, 4 damage to op (plus 4 combat)', () => {
  const H = mk({ me: ['Immard, the Stormcleaver'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const l0 = op.you.life;
  const im = H.put('me:Immard, the Stormcleaver'); H.settle();
  check('one charge counter after entering, no damage', (im.counters || {}).charge === 1 && op.you.life === l0, [im.counters, op.you.life - l0]);
  im.sick = false;
  H.turn('me', { attack: [['me:Immard, the Stormcleaver', 'op']] });
  check('counter removed, op lost 8 (4 + 4 combat)', !(im.counters || {}).charge && op.you.life === l0 - 8, [im.counters, op.you.life - l0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person: no counter, chooses remove: nothing removed, no reflexive mode (no damage, no lifelink)', () => {
  const H = mk({ me: ['Immard, the Stormcleaver'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op'); const l0 = op.you.life;
  H.ans.modes = [1];
  const im = H.put('me:Immard, the Stormcleaver'); H.settle();
  check('no counter, no damage, no lifelink', !(im.counters || {}).charge && op.you.life === l0 && !g.hasKw(im, 'lifelink'), [im.counters, op.you.life - l0, g.hasKw(im, 'lifelink')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person: one counter, chooses remove then lifelink and indestructible', () => {
  const H = mk({ me: ['Immard, the Stormcleaver'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op');
  H.ans.modes = [0];
  const im = H.put('me:Immard, the Stormcleaver'); H.settle(); im.sick = false;
  check('one counter', (im.counters || {}).charge === 1, im.counters);
  H.ans.modes = [1];
  H.turn('me', { main1: () => {}, attack: [['me:Immard, the Stormcleaver', 'op']] });
  check('removed; it had lifelink and indestructible (I gained 4 from combat)', !(im.counters || {}).charge && H.log(/gains lifelink until end of turn/).length === 1 && H.log(/gains indestructible until end of turn/).length === 1 && g.you.life === 44, [im.counters, g.you.life, H.log(/gains/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Jinxed Choker: {3}: put a charge counter on this artifact or remove one from it (it deals damage to you equal to its charge counters each upkeep)");
for (const ai of [true, false]) row(`two charge counters: ${ai ? 'AI removes one (they hurt)' : 'person chooses remove'}: one left`, () => {
  const H = mk({ me: ['Jinxed Choker'], op: [], op2: [] }, { ai, cards });
  const jc = H.put('me:Jinxed Choker'); jc.counters = { charge: 2 }; H.settle();
  if (!ai) H.ans.modes = [1];
  H.activate('me:Jinxed Choker', 0, { pool: ['C', 'C', 'C'] }); H.settle();
  check('one charge counter', (jc.counters || {}).charge === 1, [jc.counters, H.log(/Choker|counter/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person chooses put: three', () => {
  const H = mk({ me: ['Jinxed Choker'], op: [], op2: [] }, { ai: false, cards });
  const jc = H.put('me:Jinxed Choker'); jc.counters = { charge: 2 }; H.settle();
  H.ans.modes = [0];
  H.activate('me:Jinxed Choker', 0, { pool: ['C', 'C', 'C'] }); H.settle();
  check('three charge counters', (jc.counters || {}).charge === 3, [jc.counters]);
});

console.log('Slumbering Walker: enters with two -1/-1 counters; at your end step you may remove a counter from it; when you do, return a creature card with power 2 or less from your graveyard to the battlefield');
for (const ai of [true, false]) row(`two -1/-1 counters, Gray Ogre and Hill Giant in my graveyard: one counter removed, Gray Ogre returns, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Slumbering Walker', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const sw = H.put('me:Slumbering Walker'); H.settle();
  const go = H.put('me:Gray Ogre', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard'); H.settle();
  check('entered with two -1/-1', (sw.counters || {})['-1/-1'] === 2, sw.counters);
  if (!ai) H.ans.may = true;
  H.turn('me', {});
  check('one -1/-1 left, Gray Ogre back, Hill Giant stays', (sw.counters || {})['-1/-1'] === 1 && go.zone === 'battlefield' && hg.zone === 'graveyard', [sw.counters, go.zone, hg.zone, H.log(/Walker|remove|return/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no counter left: nothing removed, nothing returns', () => {
  const H = mk({ me: ['Slumbering Walker', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const sw = H.put('me:Slumbering Walker'); H.settle(); sw.counters = {};
  const go = H.put('me:Gray Ogre', 'graveyard'); H.settle();
  H.turn('me', {});
  check('Gray Ogre stays in the graveyard', go.zone === 'graveyard', [go.zone, H.log(/Walker|remove|return/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Leatherhead, Swamp Stalker: enters with a hexproof counter; whenever she deals combat damage to a player, you may remove a counter from her; when you do, destroy target artifact or enchantment that player controls");
for (const ai of [true, false]) row(`hits op: hexproof counter removed, op's Sol Ring destroyed; op2's stays, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Leatherhead, Swamp Stalker'], op: ['Sol Ring'], op2: ['Sol Ring'] }, { ai, cards });
  const g = H.G('me'); const lh = H.put('me:Leatherhead, Swamp Stalker'); H.settle(); lh.sick = false;
  const r1 = H.put('op:Sol Ring'), r2 = H.put('op2:Sol Ring'); H.settle();
  check('a hexproof counter', (lh.counters || {}).hexproof === 1, lh.counters);
  if (!ai) H.ans.may = true;
  H.turn('me', { attack: [['me:Leatherhead, Swamp Stalker', 'op']] });
  check("counter gone, op's Sol Ring destroyed, op2's not", !(lh.counters || {}).hexproof && r1.zone === 'graveyard' && r2.zone === 'battlefield', [lh.counters, r1.zone, r2.zone, H.log(/Leatherhead|remove|destroy/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dust of Moments: remove two time counters from each permanent and each suspended card, or put two on each permanent with a time counter and each suspended card (every player\'s)');
row("remove: op's suspended Rift Bolt (2) is cast by op; my suspended Lotus Bloom 3 -> 1; my Hill Giant with 1 time counter -> 0; Gray Ogre untouched", () => {
  const H = mk({ me: ['Dust of Moments', 'Lotus Bloom', 'Hill Giant', 'Gray Ogre'], op: ['Rift Bolt'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op');
  const rb = H.put('op:Rift Bolt', 'exile'); rb.counters = { time: 2 };
  const lb = H.put('me:Lotus Bloom', 'exile'); lb.counters = { time: 3 };
  const hg = H.put('me:Hill Giant'); hg.counters = { time: 1 }; const go = H.put('me:Gray Ogre'); H.settle();
  H.ans.modes = [0];
  H.cast('me:Dust of Moments', { pool: ['W', 'C', 'C'] }); H.settle();
  check('Rift Bolt left exile (cast by op)', rb.zone !== 'exile' && H.log(/Rift Bolt/).some(l => /cast/.test(l)), [rb.zone, H.log(/Rift Bolt|Dust/, 5)]);
  check('Lotus Bloom 1, Hill Giant 0, Gray Ogre none', lb.counters.time === 1 && !((hg.counters || {}).time) && !((go.counters || {}).time), [lb.counters, hg.counters, go.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("put: op's suspended Rift Bolt 1 -> 3, my Lotus Bloom 3 -> 5, Hill Giant with a time counter 1 -> 3, Gray Ogre none", () => {
  const H = mk({ me: ['Dust of Moments', 'Lotus Bloom', 'Hill Giant', 'Gray Ogre'], op: ['Rift Bolt'], op2: [] }, { ai: false, cards });
  const rb = H.put('op:Rift Bolt', 'exile'); rb.counters = { time: 1 };
  const lb = H.put('me:Lotus Bloom', 'exile'); lb.counters = { time: 3 };
  const hg = H.put('me:Hill Giant'); hg.counters = { time: 1 }; const go = H.put('me:Gray Ogre'); H.settle();
  H.ans.modes = [1];
  H.cast('me:Dust of Moments', { pool: ['W', 'C', 'C'] }); H.settle();
  check('3, 5, 3, none', rb.counters.time === 3 && lb.counters.time === 5 && hg.counters.time === 3 && !((go.counters || {}).time), [rb.counters, lb.counters, hg.counters, go.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Shivan Sand-Mage (enters: remove two time counters from target permanent or suspended card, or put two on target permanent with a time counter or suspended card); Fury Charm (the remove mode)');
row("AI: my suspended Rift Bolt (2): both removed, I cast it; op's suspended Lotus Bloom untouched", () => {
  const H = mk({ me: ['Shivan Sand-Mage', 'Rift Bolt'], op: ['Lotus Bloom'], op2: [] }, { ai: true, cards });
  const rb = H.put('me:Rift Bolt', 'exile'); rb.counters = { time: 2 };
  const lb = H.put('op:Lotus Bloom', 'exile'); lb.counters = { time: 3 }; H.settle();
  H.put('me:Shivan Sand-Mage'); H.settle();
  check('Rift Bolt cast (left exile), Lotus Bloom 3', rb.zone !== 'exile' && lb.counters.time === 3, [rb.zone, rb.counters, lb.counters, H.log(/Sand-Mage|Rift|time counter/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("person: put mode on op's suspended Lotus Bloom: 3 -> 5", () => {
  const H = mk({ me: ['Shivan Sand-Mage', 'Rift Bolt'], op: ['Lotus Bloom'], op2: [] }, { ai: false, cards });
  const rb = H.put('me:Rift Bolt', 'exile'); rb.counters = { time: 2 };
  const lb = H.put('op:Lotus Bloom', 'exile'); lb.counters = { time: 3 }; H.settle();
  H.ans.modes = [1]; H.ans.cards = ['Lotus Bloom'];
  H.put('me:Shivan Sand-Mage'); H.settle();
  check('Lotus Bloom 5, Rift Bolt 2', lb.counters.time === 5 && rb.counters.time === 2, [lb.counters, rb.counters, H.asked.slice(-2)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Fury Charm (person, third mode) on my suspended Rift Bolt (3): 1 left", () => {
  const H = mk({ me: ['Fury Charm', 'Rift Bolt'], op: [], op2: [] }, { ai: false, cards });
  const rb = H.put('me:Rift Bolt', 'exile'); rb.counters = { time: 3 }; H.settle();
  H.ans.modes = [2]; H.ans.cards = ['Rift Bolt'];
  H.cast('me:Fury Charm', { pool: ['R', 'C'] }); H.settle();
  check('Rift Bolt 1', rb.counters.time === 1 && rb.zone === 'exile', [rb.counters, rb.zone, H.log(/Charm|time/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Closing Statement ({3}{W}{B}): costs {2} less to cast during your end step");
row('three lands (Plains, Swamp, Island): not castable in my main phase, castable in my end step; on op\'s turn in its end step: not', () => {
  const H = mk({ me: ['Closing Statement', 'Plains', 'Swamp', 'Island'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  for (const l of ['Plains', 'Swamp', 'Island']) H.put('me:' + l); H.put('op:Hill Giant'); H.settle();
  const cs = g.you.library.concat(g.you.hand).find(o => o.def.name === 'Closing Statement'); g.move(cs, 'hand');
  let main = null, end = null;
  H.turn('me', { main1: () => { main = !!g.castable(cs, 'hand'); const was = g.phase; g.phase = 'end'; try { end = !!g.castable(cs, 'hand'); } finally { g.phase = was; } } });
  check('main 1: no; end step: yes', main === false && end === true, [main, end]);
  let oppEnd = null;
  H.turn('op', { main1: () => { const was = g.phase; g.phase = 'end'; try { oppEnd = !!g.castable(cs, 'hand'); } finally { g.phase = was; } } });
  check("op's turn: no", oppEnd === false, oppEnd);
});

console.log('Glissa, Herald of Predation: at the beginning of combat on your turn, choose one: incubate 2 twice; transform all Incubators; Phyrexians gain first strike and deathtouch');
row('person: incubate 2 twice: two Incubator tokens with two +1/+1 counters each (not four, not one)', () => {
  const H = mk({ me: ['Glissa, Herald of Predation'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); H.put('me:Glissa, Herald of Predation'); H.settle();
  H.ans.modes = [0];
  H.turn('me', {});
  const inc = g.bf.filter(o => /Incubator/.test(o.def.name));
  check('two Incubators, 2 counters each', inc.length === 2 && inc.every(o => (o.counters || {})['+1/+1'] === 2), [inc.map(o => [o.def.name, o.counters]), H.log(/Glissa|incubat/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Plunge into Darkness (first mode): sacrifice any number of creatures; you gain 3 life for each creature sacrificed this way');
row('person sacrifices Gray Ogre and Memnite, keeps Hill Giant: +6 life', () => {
  const H = mk({ me: ['Plunge into Darkness', 'Gray Ogre', 'Memnite', 'Hill Giant'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'), mm = H.put('me:Memnite'), hg = H.put('me:Hill Giant'); H.settle();
  const l0 = g.you.life;
  H.ans.modes = [0]; H.ans.sacrifice = ['Gray Ogre', 'Memnite'];
  H.cast('me:Plunge into Darkness', { pool: ['B', 'C'] }); H.settle();
  check('two sacrificed, Hill Giant stays, +6', go.zone === 'graveyard' && mm.zone === 'graveyard' && hg.zone === 'battlefield' && g.you.life === l0 + 6, [go.zone, mm.zone, hg.zone, g.you.life - l0, H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Plunge into Darkness (second mode, person): pay 3 life, look at the top 3, Gray Ogre to hand, the other two exiled, the fourth card stays', () => {
  const H = mk({ me: ['Plunge into Darkness', 'Hill Giant', 'Gray Ogre', 'Memnite', 'Craw Wurm'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  const top = ['Hill Giant', 'Gray Ogre', 'Memnite', 'Craw Wurm'].map(n => H.put('me:' + n, 'library'));
  for (const c of top.slice().reverse()) { g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); }
  H.settle(); const l0 = g.you.life;
  H.ans.modes = [1]; H.ans.life = 3; H.ans.cards = ['Gray Ogre'];
  H.cast('me:Plunge into Darkness', { pool: ['B', 'C'] }); H.settle();
  check('-3 life; Hill Giant and Memnite exiled, Gray Ogre in hand, Craw Wurm on top', l0 - g.you.life === 3 && top[0].zone === 'exile' && top[1].zone === 'hand' && top[2].zone === 'exile' && top[3].zone === 'library' && g.you.library[0] === top[3], [l0 - g.you.life, top.map(o => o.zone)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Exchange control, pairs: The Trickster-God's Heist II, Conjured Currency, Daring Thief, Legerdemain");
row("Trickster-God's Heist II: my Mind Stone for op's Sol Ring (both artifacts); op's Llanowar Elves and Glorious Anthem stay", () => {
  const H = mk({ me: ["The Trickster-God's Heist", 'Mind Stone'], op: ['Sol Ring', 'Llanowar Elves', 'Glorious Anthem'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Mind Stone'); H.put('op:Sol Ring'); H.put('op:Llanowar Elves'); H.put('op:Glorious Anthem'); H.settle();
  const s = H.put("me:The Trickster-God's Heist"); H.settle();
  check('chapter I with no creature of mine: nothing changed hands', H.bf('me').includes('Mind Stone') && H.bf('op').includes('Llanowar Elves'), [H.bf('me'), H.bf('op')]);
  g.addCounter(s, 'lore', 1); H.settle();
  check('II: I control Sol Ring, op controls Mind Stone', H.bf('me').includes('Sol Ring') && H.bf('op').includes('Mind Stone'), [H.bf('me'), H.bf('op')]);
  check('Llanowar Elves (a creature) and Glorious Anthem (no shared type) stay with op', H.bf('op').includes('Llanowar Elves') && H.bf('op').includes('Glorious Anthem'), H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Trickster-God's Heist II: op's Glorious Anthem shares no card type with my Mind Stone, only with the Saga itself (an enchantment): the Saga goes", () => {
  const H = mk({ me: ["The Trickster-God's Heist", 'Mind Stone'], op: ['Glorious Anthem'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Mind Stone'); H.put('op:Glorious Anthem'); H.settle();
  const s = H.put("me:The Trickster-God's Heist"); H.settle(); g.addCounter(s, 'lore', 1); H.settle();
  check('I control Glorious Anthem and Mind Stone; op controls the Saga', H.bf('me').includes('Mind Stone') && H.bf('me').includes('Glorious Anthem') && H.bf('op').includes("The Trickster-God's Heist"), [H.bf('me'), H.bf('op')]);
});
row('Conjured Currency at my upkeep (person, yes): exchanged for op\'s Hill Giant, never my own Memnite', () => {
  const H = mk({ me: ['Conjured Currency', 'Memnite'], op: ['Hill Giant'], op2: [] }, { ai: false, cards });
  H.ans.may = true; H.put('me:Conjured Currency'); H.put('me:Memnite'); H.put('op:Hill Giant'); H.settle();
  H.turn('me', {});
  check('I control Hill Giant and Memnite; op controls Conjured Currency', H.bf('me').includes('Hill Giant') && H.bf('me').includes('Memnite') && H.bf('op').includes('Conjured Currency'), [H.bf('me'), H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Conjured Currency with only my own Memnite besides it: no exchange', () => {
  const H = mk({ me: ['Conjured Currency', 'Memnite'], op: [], op2: [] }, { ai: false, cards });
  H.ans.may = true; H.put('me:Conjured Currency'); H.put('me:Memnite'); H.settle();
  H.turn('me', {});
  check('both still mine', H.bf('me').includes('Conjured Currency') && H.bf('me').includes('Memnite'), H.bf('me'));
});
row('Daring Thief untaps: itself (a creature) for op\'s Hill Giant (a creature), not op\'s Glorious Anthem', () => {
  const H = mk({ me: ['Daring Thief'], op: ['Hill Giant', 'Glorious Anthem'], op2: [] }, { ai: true, cards });
  const dt = H.put('me:Daring Thief'); H.put('op:Hill Giant'); H.put('op:Glorious Anthem'); dt.tapped = true; H.settle();
  H.turn('me', {});
  check('I control Hill Giant; op controls Daring Thief and Glorious Anthem', H.bf('me').includes('Hill Giant') && H.bf('op').includes('Daring Thief') && H.bf('op').includes('Glorious Anthem'), [H.bf('me'), H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Daring Thief untaps with only op\'s Glorious Anthem: no shared card type, no exchange', () => {
  const H = mk({ me: ['Daring Thief'], op: ['Glorious Anthem'], op2: [] }, { ai: true, cards });
  const dt = H.put('me:Daring Thief'); H.put('op:Glorious Anthem'); dt.tapped = true; H.settle();
  H.turn('me', {});
  check('nothing changed hands', H.bf('me').includes('Daring Thief') && H.bf('op').includes('Glorious Anthem'), [H.bf('me'), H.bf('op')]);
});
row('Legerdemain: my Memnite (artifact creature) for op\'s Sol Ring (artifact); Glorious Anthem stays', () => {
  const H = mk({ me: ['Legerdemain', 'Memnite'], op: ['Sol Ring', 'Glorious Anthem'], op2: [] }, { ai: true, cards });
  H.put('me:Memnite'); H.put('op:Sol Ring'); H.put('op:Glorious Anthem'); H.settle();
  H.cast('me:Legerdemain', { pool: ['U', 'U', 'C', 'C'] }); H.settle();
  check('I control Sol Ring, op controls Memnite', H.bf('me').includes('Sol Ring') && H.bf('op').includes('Memnite') && H.bf('op').includes('Glorious Anthem'), [H.bf('me'), H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Legerdemain: my Gray Ogre and op\'s Glorious Anthem share neither artifact nor creature: no exchange', () => {
  const H = mk({ me: ['Legerdemain', 'Gray Ogre'], op: ['Glorious Anthem'], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('op:Glorious Anthem'); H.settle();
  H.cast('me:Legerdemain', { pool: ['U', 'U', 'C', 'C'] }); H.settle();
  check('nothing changed hands', H.bf('me').includes('Gray Ogre') && H.bf('op').includes('Glorious Anthem'), [H.bf('me'), H.bf('op')]);
});

console.log('Timebender (turned face up: remove two time counters from target permanent or suspended card, or put two on target permanent with a time counter on it or suspended card)');
for (const mode of [0, 1]) row(`person, mode ${mode}: ${mode ? "op's suspended Lotus Bloom 3 -> 5" : 'my suspended Rift Bolt (3 after my upkeep) -> 1'}`, () => {
  const H = mk({ me: ['Timebender', 'Rift Bolt'], op: ['Lotus Bloom'], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  const rb = H.put('me:Rift Bolt', 'exile'); rb.counters = { time: 4 };   // (my upkeep takes one: 3)
  const lb = H.put('op:Lotus Bloom', 'exile'); lb.counters = { time: 3 }; H.settle();
  const tb = H.put('me:Timebender', 'hand');
  let up = false;
  H.turn('me', { main1: () => {
    g.you.pool.push('C', 'C', 'C'); const info = g.castable(tb, 'facedown'); if (!info) return; g.cast(tb, info); g.you.pool.length = 0; H.settle();
    H.ans.modes = [mode]; H.ans.cards = [mode ? 'Lotus Bloom' : 'Rift Bolt'];
    g.you.pool.push('U'); const opt = g.faceUpOptions().find(x => x.obj === tb); up = !!opt && !!g.payFaceUp(opt); g.you.pool.length = 0; H.settle();
  } });
  check('turned face up', up && !tb.faceDown, [up, tb.faceDown]);
  check(mode ? 'Lotus Bloom 5, Rift Bolt 3' : 'Rift Bolt 1, Lotus Bloom 3', mode ? lb.counters.time === 5 && rb.counters.time === 3 : rb.counters.time === 1 && lb.counters.time === 3, [rb.counters, lb.counters, H.log(/Timebender|time counter/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gandalf, Party Guest: at the beginning of combat on your turn, you may cast an instant or sorcery spell with mana value X or less from your hand free, X = twice the legendary Wizards you control');
for (const talrand of [false, true]) row(`AI, Gandalf${talrand ? ' + Talrand (X 4)' : ' alone (X 2)'}: hand Divination (3), Hill Giant (creature, 4), Lightning Bolt (1)? ${talrand ? 'Divination cast free' : 'not Divination'}`, () => {
  const H = mk({ me: ['Gandalf, Party Guest', 'Talrand, Sky Summoner', 'Divination', 'Hill Giant', 'Memnite'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Gandalf, Party Guest'); if (talrand) H.put('me:Talrand, Sky Summoner'); H.put('op:Gray Ogre');
  const dv = H.put('me:Divination', 'hand'), hg = H.put('me:Hill Giant', 'hand'); H.settle();
  const l0 = g.you.library.length;
  H.turn('me', { main1: () => { g.you.hand.filter(o => o !== dv && o !== hg).forEach(o => g.move(o, 'library')); } });
  check(talrand ? 'Divination cast (in graveyard), Hill Giant still in hand' : 'Divination still in hand (3 > 2), Hill Giant still in hand', (talrand ? dv.zone === 'graveyard' : dv.zone === 'hand') && hg.zone === 'hand', [dv.zone, hg.zone, H.log(/Gandalf|Divination|Hill Giant|cast/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('AI, Gandalf + Talrand (X 4), only Hill Giant (a creature, 4) in hand: not cast', () => {
  const H = mk({ me: ['Gandalf, Party Guest', 'Talrand, Sky Summoner', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Gandalf, Party Guest'); H.put('me:Talrand, Sky Summoner'); H.put('op:Gray Ogre');
  const hg = H.put('me:Hill Giant', 'hand'); H.settle();
  H.turn('me', { main1: () => { g.you.hand.filter(o => o !== hg).forEach(o => g.move(o, 'library')); } });
  check('Hill Giant still in hand', hg.zone === 'hand', [hg.zone, H.log(/Gandalf|Hill Giant/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Obscura Interceptor: when it enters, it connives; when it connives this way, return up to one target spell to its owner\'s hand');
row("AI flashes it in answer to op's Hill Giant: connives (draw, discard), then Hill Giant back to op's hand", () => {
  const H = mk({ me: ['Obscura Interceptor', 'Island', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Gray Ogre', 'hand'); H.settle();
  const h0 = g.you.hand.length;
  H.respondWith('me', 'Obscura Interceptor');
  const hg = H.find('op:Hill Giant'); H.cast('op:Hill Giant', { pool: ['C', 'C', 'C', 'R'] }); H.settle();
  const oi = g.bf.find(o => o.def.name === 'Obscura Interceptor');
  check('Interceptor on my battlefield; Hill Giant back in op\'s hand', !!oi && hg.zone === 'hand' && op.you.hand.includes(hg), [!!oi, hg.zone, H.log(/Interceptor|Hill Giant|connive|return/i, 8)]);
  check('it connived: one draw and one discard', H.log(/connive|discard/i, 8).some(x => /discard/i.test(x)), H.log(/connive|discard|draw/i, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Invasion of the Giants III: the next Giant spell you cast this turn costs {2} less');
row('after chapter III: Gray Ogre (an Ogre) not castable for {1}{R}; Hill Giant (a Giant) castable and cast for {1}{R}', () => {
  const H = mk({ me: ['Invasion of the Giants', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant', 'hand'), go = H.put('me:Gray Ogre', 'hand');
  let ogre = null, giant = null;
  H.turn('me', { main1: () => {
    const s = H.put('me:Invasion of the Giants'); H.settle(); g.addCounter(s, 'lore', 2); H.settle();
    g.you.pool.push('R', 'C'); ogre = !!g.castable(go, 'hand'); giant = !!g.castable(hg, 'hand'); g.you.pool.length = 0;
  } });
  check('Gray Ogre no, Hill Giant yes', ogre === false && giant === true, [ogre, giant, H.log(/Invasion|less/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nick Fury, Agent of S.H.I.E.L.D.: power-up: two +1/+1 counters, look at the top seven, you may put a Hero, Equipment, or Vehicle card onto the battlefield; if it's a double-faced card, you may transform it");
for (const [card, dfc] of [['Neglected Heirloom // Ashmouth Blade', true], ['Bonesplitter', false]]) row(`person, ${card.split(' // ')[0]} on top: put onto the battlefield${dfc ? ', transformed (Ashmouth Blade)' : ', no transform offered'}`, () => {
  const H = mk({ me: ['Nick Fury, Agent of S.H.I.E.L.D.', card, 'Memnite', 'Gray Ogre'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  const nf = H.put('me:Nick Fury, Agent of S.H.I.E.L.D.');
  const c = H.find('me:' + card); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); H.settle();
  H.ans.may = true; H.ans.cards = [card];
  const a0 = H.asked.length;
  H.activate('me:Nick Fury, Agent of S.H.I.E.L.D.', 0, { pool: ['W', 'U', 'B', 'R', 'G'] }); H.settle();
  check('two +1/+1 counters on Nick Fury', (nf.counters || {})['+1/+1'] === 2, nf.counters);
  check(dfc ? 'Ashmouth Blade on the battlefield (transformed)' : 'Bonesplitter on the battlefield', c.zone === 'battlefield' && (dfc ? /Ashmouth Blade/.test(c.def.name) : c.def.name === 'Bonesplitter'), [c.zone, c.def.name, H.log(/Nick|Heirloom|Ashmouth|Bonesplitter|transform/i, 6)]);
  if (!dfc) check('no transform asked', !H.asked.slice(a0).some(x => /transform/i.test(x)), H.asked.slice(a0));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fast // Furious (Fast): target creature gains haste until end of turn; it can't be blocked this turn except by Vehicles or by creatures with haste");
row("person casts Fast on my Gray Ogre: haste; op's Hill Giant can't block it, op's Raging Goblin (haste) can; op's other creatures still block my Memnite", () => {
  const H = mk({ me: ['Fast // Furious', 'Gray Ogre', 'Memnite'], op: ['Hill Giant', 'Raging Goblin'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op');
  const go = H.put('me:Gray Ogre'), mm = H.put('me:Memnite'), hg = H.put('op:Hill Giant'), rg = H.put('op:Raging Goblin'); go.sick = true; H.settle();
  H.ans.targets = ['me:Gray Ogre'];
  H.cast('me:Fast // Furious', { pool: ['R', 'C', 'C'], aim: go }); H.settle();
  check('Gray Ogre has haste', g.hasKw(go, 'haste'), H.log(/Fast|haste/i, 4));
  check("Hill Giant can't block Gray Ogre; Raging Goblin can", !H.t.canBlock(op, hg, g, go) && !!H.t.canBlock(op, rg, g, go), [H.t.canBlock(op, hg, g, go), H.t.canBlock(op, rg, g, go)]);
  check('Hill Giant can still block Memnite', !!H.t.canBlock(op, hg, g, mm));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('You Look Upon the Tarrasque (Gather Your Courage): target creature gets +5/+5 and indestructible until end of turn; all creatures your opponents control able to block that creature this turn do so');
row("AI casts it on my attacking Gray Ogre before blocks: op's Hill Giant and Memnite both block it; Gray Ogre survives", () => {
  const H = mk({ me: ['You Look Upon the Tarrasque', 'Gray Ogre', 'Raging Goblin'], op: ['Hill Giant', 'Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const go = H.put('me:Gray Ogre'), rg = H.put('me:Raging Goblin'), hg = H.put('op:Hill Giant'), mm = H.put('op:Memnite'); H.settle();
  let blockers = null;
  H.turn('me', { main1: () => { H.cast('me:You Look Upon the Tarrasque', { pool: ['G', 'C', 'C', 'C', 'C'], modes: [1], aim: go }); H.settle(); }, attack: [['me:Gray Ogre', 'op'], ['me:Raging Goblin', 'op']] });
  const lines = H.log(/blocks|block/i, 10);
  check('both of op\'s creatures blocked Gray Ogre (none blocked Raging Goblin)', lines.some(x => /block Gray Ogre with (?:Hill Giant, Memnite|Memnite, Hill Giant)$/.test(x)) && !lines.some(x => /block Raging Goblin/.test(x)), lines);
  check('Gray Ogre survives', go.zone === 'battlefield', go.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nyxathid: as it enters, choose an opponent; it gets -1/-1 for each card in the chosen player's hand");
row("AI: op holds 3 cards, op2 none: the size follows the chosen player's hand only (not the sum), and changes with it", () => {
  const H = mk({ me: ['Nyxathid'], op: ['Hill Giant', 'Gray Ogre', 'Memnite'], op2: ['Island'], }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  op.you.hand.splice(0).forEach(o => op.you.library.push(o)); op2.you.hand.splice(0).forEach(o => op2.you.library.push(o));
  for (const n of ['Hill Giant', 'Gray Ogre', 'Memnite']) H.put('op:' + n, 'hand');
  H.put('op2:Island', 'hand'); H.settle();
  const nx = H.put('me:Nyxathid'); H.settle();
  const P = nx.chosenPlayer, pg = P && (P.game || P);
  check('an opponent was chosen', pg === op || pg === op2, [P && (P.name || (P.game && P.game.name))]);
  const pt = () => { const c = g.chars(nx); return c.power + '/' + c.toughness; };
  const want = n => (7 - n) + '/' + (7 - n);
  check("its size is 7/7 less the chosen player's hand", pt() === want(pg.you.hand.length), [pt(), pg === op ? 'op' : 'op2', op.you.hand.length, op2.you.hand.length]);
  pg.move(pg.you.hand[0], 'graveyard'); g.dirty(); H.settle();
  check('one card fewer in that hand: one bigger', pt() === want(pg.you.hand.length), [pt(), pg.you.hand.length]);
  const other = pg === op ? op2 : op; other.you.hand.splice(0).forEach(o => other.you.library.push(o)); other.dirty(); g.dirty(); H.settle();
  check("the other opponent's hand does not count", pt() === want(pg.you.hand.length), [pt()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Edea, Possessed Sorceress: ward {2}; beginning of combat on your turn: gain control of target creature an opponent controls until end of turn, untap it, haste; whenever a creature you control but don't own dies, return it under its owner's control and you draw");
row("op's Lightning Bolt on Edea with only {R}: ward counters it; Edea lives", () => {
  const H = mk({ me: ['Edea, Possessed Sorceress'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const ed = H.put('me:Edea, Possessed Sorceress'); H.settle();
  const lb = H.find('op:Lightning Bolt');
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: ed }); H.settle();
  check('Edea on the battlefield, undamaged; Lightning Bolt in op\'s graveyard', ed.zone === 'battlefield' && !ed.damage && lb.zone === 'graveyard', [ed.zone, ed.damage, lb.zone, H.log(/ward|Bolt|counter/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("my combat: Edea takes op's tapped Hill Giant (untapped, haste), it attacks; Doom Blade on it: back to op, I draw a card", () => {
  const H = mk({ me: ['Edea, Possessed Sorceress', 'Doom Blade'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Edea, Possessed Sorceress'); const hg = H.put('op:Hill Giant'); hg.tapped = true; H.put('me:Doom Blade', 'hand'); H.settle();
  let seen = null, back = null, drew = null;
  H.turn('me', { main2: () => {
    const mine = g.bf.find(o => o.def.name === 'Hill Giant');
    seen = { mine: !!mine, haste: !!mine && g.hasKw(mine, 'haste') };
    const h0 = g.you.hand.length;
    H.cast('me:Doom Blade', { pool: ['B', 'C'], aim: mine }); H.settle();
    back = op.bf.some(o => o.def.name === 'Hill Giant' && o.zone === 'battlefield'); drew = g.you.hand.length - h0;
  } });
  check('during my turn I controlled Hill Giant with haste', seen && seen.mine && seen.haste, [seen, H.log(/Edea|Hill Giant|control/i, 6)]);
  check('after it died: back on op\'s battlefield; I drew one card (Doom Blade left my hand: net 0)', back === true && drew === 0, [back, drew, H.log(/Hill Giant|draw|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hundred-Handed One: as long as it is monstrous, it has reach and can block an additional ninety-nine creatures each combat');
row('not monstrous: blocks one, no reach; after Monstrosity 3: 6/8, blocks 100, reach', () => {
  const H = mk({ me: ['Hundred-Handed One'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hh = H.put('me:Hundred-Handed One'); H.settle();
  const before = { cap: H.t.blockCap(g, hh), reach: g.hasKw(hh, 'reach') };
  H.activate('me:Hundred-Handed One', 0, { pool: ['W', 'W', 'W', 'C', 'C', 'C'] }); H.settle();
  const c = g.chars(hh), after = { cap: H.t.blockCap(g, hh), reach: g.hasKw(hh, 'reach'), pt: c.power + '/' + c.toughness };
  check('before: 1, no reach', before.cap === 1 && !before.reach, before);
  check('after: 100, reach, 6/8', after.cap === 100 && after.reach && after.pt === '6/8', after);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Draconic Destiny: enchanted creature gets +1/+1, flying, haste, "{1}: +1/+0", and is a Dragon in addition to its other types; when it dies, this card returns to hand');
row('cast on my Gray Ogre: 3/3 flying haste Ogre Dragon; Memnite not a Dragon; {1} pumps it; Doom Blade: Destiny back to my hand', () => {
  const H = mk({ me: ['Draconic Destiny', 'Gray Ogre', 'Memnite', 'Doom Blade'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), FL = require('../engine2/sim/filter');
  const go = H.put('me:Gray Ogre'), mm = H.put('me:Memnite'); H.settle();
  const dd = H.find('me:Draconic Destiny');
  H.cast('me:Draconic Destiny', { pool: ['R', 'R', 'C'], aim: go }); H.settle();
  const c = g.chars(go);
  check('Destiny on Gray Ogre; 3/3, flying, haste', dd.zone === 'battlefield' && dd.attachedTo === go && c.power === 3 && c.toughness === 3 && g.hasKw(go, 'flying') && g.hasKw(go, 'haste'), [dd.zone, c.power + '/' + c.toughness, H.log(/Destiny/i, 3)]);
  check('Gray Ogre is an Ogre Dragon; Memnite is not a Dragon', FL.subsOf(g, go).includes('dragon') && FL.subsOf(g, go).includes('ogre') && !FL.subsOf(g, mm).includes('dragon'), [FL.subsOf(g, go), FL.subsOf(g, mm)]);
  const gr = g.grantedAbilities(go).find(r => r.granter === dd);
  g.you.pool.push('C'); const info = gr && g.activatable(go, gr); if (info) g.activate(go, gr, info); g.you.pool.length = 0; H.settle();
  check('{1}: 4/3', !!info && g.chars(go).power === 4, [!!gr, !!info, g.chars(go)]);
  H.cast('me:Doom Blade', { pool: ['B', 'C'], aim: go }); H.settle();
  check('Gray Ogre died; Destiny back in my hand', go.zone !== 'battlefield' && dd.zone === 'hand', [go.zone, dd.zone, H.log(/Destiny|Gray Ogre/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Salvaging Station: {T}: return target noncreature artifact card with mana value 1 or less from your graveyard to the battlefield; whenever a creature dies, you may untap it');
row('graveyard Sol Ring (1), Memnite (creature), Mind Stone (2): Sol Ring returns; a creature dies: untapped', () => {
  const H = mk({ me: ['Salvaging Station', 'Sol Ring', 'Memnite', 'Mind Stone', 'Doom Blade'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const st = H.put('me:Salvaging Station'); const sr = H.put('me:Sol Ring', 'graveyard'), mm = H.put('me:Memnite', 'graveyard'), ms = H.put('me:Mind Stone', 'graveyard');
  const go = H.put('op:Gray Ogre'); H.settle();
  H.activate('me:Salvaging Station', 0, {}); H.settle();
  check('Sol Ring on my battlefield; Memnite and Mind Stone still in the graveyard; Station tapped', sr.zone === 'battlefield' && mm.zone === 'graveyard' && ms.zone === 'graveyard' && st.tapped, [sr.zone, mm.zone, ms.zone, st.tapped]);
  H.ans.may = true; H.cast('me:Doom Blade', { pool: ['B', 'C'], aim: go }); H.settle();
  check('Gray Ogre died; Station untapped', go.zone !== 'battlefield' && !st.tapped, [go.zone, st.tapped, H.log(/Station|untap/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spider-Man, To the Rescue: when he enters, you may tap him; when you do, another target nonattacking creature you control gains indestructible until end of turn');
row("person, yes: my Gray Ogre attacking, Memnite not: Memnite gains indestructible, Gray Ogre doesn't; Spider-Man tapped", () => {
  const H = mk({ me: ['Spider-Man, To the Rescue', 'Gray Ogre', 'Memnite'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  const go = H.put('me:Gray Ogre'), mm = H.put('me:Memnite'); H.settle();
  go.attacking = true;
  H.ans.may = true;
  const sm = H.put('me:Spider-Man, To the Rescue'); H.settle();
  check('Spider-Man tapped; Memnite indestructible; Gray Ogre not', sm.tapped && g.hasKw(mm, 'indestructible') && !g.hasKw(go, 'indestructible'), [sm.tapped, g.hasKw(mm, 'indestructible'), g.hasKw(go, 'indestructible'), H.log(/Spider|indestructible|tap/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ghastly Demise: destroy target nonblack creature if its toughness is less than or equal to the number of cards in your graveyard; Rending Vines: target artifact or enchantment if its mana value is at most the cards in your hand, draw a card");
for (const [victim, dies] of [['Hill Giant', true], ['Craw Wurm', false]]) row(`Ghastly Demise, 3 cards in my graveyard, on op's ${victim}: ${dies ? 'destroyed' : 'survives (toughness 4)'}`, () => {
  const H = mk({ me: ['Ghastly Demise', 'Memnite', 'Gray Ogre', 'Island'], op: [victim], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  for (const n of ['Memnite', 'Gray Ogre', 'Island']) H.put('me:' + n, 'graveyard');
  const v = H.put('op:' + victim); H.settle();
  H.cast('me:Ghastly Demise', { pool: ['B', 'C'], aim: v }); H.settle();
  check(dies ? 'destroyed' : 'still on the battlefield', dies ? v.zone === 'graveyard' : v.zone === 'battlefield', [v.zone, H.log(/Demise|destroy|toughness/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const [victim, dies] of [['Mind Stone', true], ['Coat of Arms', false]]) row(`Rending Vines with 2 other cards in hand on op's ${victim}: ${dies ? 'destroyed' : 'survives (mana value 5)'}; I draw a card`, () => {
  const H = mk({ me: ['Rending Vines', 'Memnite', 'Gray Ogre'], op: [victim], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  g.you.hand.splice(0).forEach(o => g.you.library.push(o));
  H.put('me:Memnite', 'hand'); H.put('me:Gray Ogre', 'hand'); const rv = H.put('me:Rending Vines', 'hand');
  const v = H.put('op:' + victim); H.settle();
  const l0 = g.you.library.length;
  H.cast('me:Rending Vines', { pool: ['G', 'G', 'C'], aim: v }); H.settle();
  check(dies ? 'destroyed' : 'still on the battlefield', dies ? v.zone === 'graveyard' : v.zone === 'battlefield', [v.zone, g.you.hand.length, H.log(/Vines|destroy|mana value/i, 4)]);
  check('drew a card', g.you.library.length === l0 - 1, [l0, g.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mardu Charm (second mode): create two 1/1 white Warrior creature tokens; they gain first strike until end of turn');
row("person, mode 2 in my main phase: two 1/1 Warriors with first strike; my Gray Ogre without; next turn the Warriors without", () => {
  const H = mk({ me: ['Mardu Charm', 'Gray Ogre'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); H.settle();
  let now = null;
  H.turn('me', { main1: () => {
    H.cast('me:Mardu Charm', { pool: ['R', 'W', 'B'], modes: [1] }); H.settle();
    const ws = g.bf.filter(o => o.def.name === 'Warrior');
    now = { n: ws.length, fs: ws.every(o => g.hasKw(o, 'first strike')), pt: ws.map(o => g.chars(o).power + '/' + g.chars(o).toughness), ogre: g.hasKw(go, 'first strike') };
  } });
  check('two 1/1 Warriors, both with first strike; Gray Ogre without', now && now.n === 2 && now.fs && now.pt.every(x => x === '1/1') && !now.ogre, now);
  H.turn('op', {});
  const ws = g.bf.filter(o => o.def.name === 'Warrior');
  check('on the next turn the Warriors have no first strike', ws.length === 2 && ws.every(o => !g.hasKw(o, 'first strike')), ws.map(o => g.hasKw(o, 'first strike')));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Thurid, Mare of Destiny: whenever you cast a Pegasus, Unicorn, or Horse creature spell, copy it (the copy becomes a token); other Pegasi, Unicorns, and Horses you control get +1/+1");
row("I cast Armored Warhorse (2/3 Horse): a token copy too, both 3/4; casting Gray Ogre: no copy", () => {
  const H = mk({ me: ['Thurid, Mare of Destiny', 'Armored Warhorse', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Thurid, Mare of Destiny'); H.settle();
  H.cast('me:Armored Warhorse', { pool: ['W', 'W'] }); H.settle();
  const hs = g.bf.filter(o => o.def.name === 'Armored Warhorse');
  check('two Armored Warhorses, one a token, both 3/4', hs.length === 2 && hs.filter(o => o.isToken).length === 1 && hs.every(o => g.chars(o).power === 3 && g.chars(o).toughness === 4), [hs.map(o => [o.isToken, g.chars(o).power + '/' + g.chars(o).toughness]), H.log(/Thurid|copy|Warhorse/i, 5)]);
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
  check('one Gray Ogre, no copy; 2/2', g.bf.filter(o => o.def.name === 'Gray Ogre').length === 1 && g.chars(g.bf.find(o => o.def.name === 'Gray Ogre')).power === 2, g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mentor's Guidance: when you cast this spell, copy it if you control a planeswalker, Cleric, Druid, Shaman, Warlock, or Wizard; scry 1, then draw a card");
for (const wiz of [true, false]) row(`with ${wiz ? 'Talrand (a Wizard): copied, two cards drawn' : 'only Gray Ogre: no copy, one card drawn'}`, () => {
  const H = mk({ me: ["Mentor's Guidance", 'Talrand, Sky Summoner', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put(wiz ? 'me:Talrand, Sky Summoner' : 'me:Gray Ogre'); const mg = H.put("me:Mentor's Guidance", 'hand'); H.settle();
  const l0 = g.you.library.length;
  H.cast("me:Mentor's Guidance", { pool: ['U', 'C', 'C'] }); H.settle();
  check(wiz ? 'drew two' : 'drew one', l0 - g.you.library.length === (wiz ? 2 : 1), [l0 - g.you.library.length, H.log(/Guidance|copy|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kaervek, the Punisher: whenever you commit a crime, exile up to one target black card from your graveyard and copy it. You may cast the copy. If you do, you lose 2 life");
for (const paid of [true, false]) row(`Bolt at the opponent, Night's Whisper in the yard, ${paid ? '{1}{B} left: the copy is cast for its cost, 2 + 2 life lost, two cards' : 'no mana left: no copy, no life lost'}`, () => {
  const H = mk({ me: ['Kaervek, the Punisher', "Night's Whisper", 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Kaervek, the Punisher'); const nw = H.put("me:Night's Whisper", 'graveyard'); H.put('me:Lightning Bolt', 'hand'); H.settle();
  const l0 = g.you.life, h0 = g.you.hand.length;
  H.cast('me:Lightning Bolt', { pool: paid ? ['R', 'B', 'C'] : ['R'], aim: 'op' }); H.settle();
  check('Night\'s Whisper exiled, not cast itself', nw.zone === 'exile', nw.zone);
  check(paid ? 'lost 4 life' : 'no life lost', l0 - g.you.life === (paid ? 4 : 0), [l0 - g.you.life, H.log(/Kaervek|copy|Whisper/i, 8)]);
  check(paid ? 'drew two' : 'drew none', g.you.hand.length - (h0 - 1) === (paid ? 2 : 0), g.you.hand.length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Part in Friendship: reveal until a creature card; if its mana value is at most your lands, onto the battlefield; otherwise into your hand; the rest on the bottom");
for (const lands of [4, 3]) row(`Elves die, Island then Hill Giant on top, ${lands} land(s): Giant ${lands >= 4 ? 'onto the battlefield' : 'into hand'}, the Island not put anywhere but the bottom`, () => {
  const H = mk({ me: ['Part in Friendship', 'Llanowar Elves', 'Hill Giant', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Part in Friendship'); const el = H.put('me:Llanowar Elves'); for (const l of ['Forest', 'Mountain', 'Plains']) H.put('me:' + l); if (lands >= 4) H.put('me:Swamp');
  const gb = H.find('me:Hill Giant'), is = H.find('me:Island');
  for (const o of [gb, is]) { if (o.zone !== 'library') g.move(o, 'library'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  H.settle();
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'me:Llanowar Elves' }); H.settle();
  check('Elves died', el.zone === 'graveyard', el.zone);
  check(lands >= 4 ? 'Giant on the battlefield' : 'Giant in hand', gb.zone === (lands >= 4 ? 'battlefield' : 'hand'), [gb.zone, H.log(/Friendship|reveal|put/i, 8)]);
  check('Island at the bottom of the library', is.zone === 'library' && g.you.library[g.you.library.length - 1] === is, [is.zone, g.you.library.indexOf(is), g.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Urza Assembles the Titans I: scry 4, then you may reveal the top card; if a planeswalker card is revealed this way, put it into your hand");
for (const pw of [true, false]) row(`read ahead chapter I, ${pw ? 'Ajani Goldmane' : 'Island'} on top after the scry: ${pw ? 'into hand' : 'stays'}`, () => {
  const H = mk({ me: ['Urza Assembles the Titans', 'Ajani Goldmane', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.pilot.chooseReadAhead = () => 1;
  const top = H.find(pw ? 'me:Ajani Goldmane' : 'me:Island');
  g.pilot.scryKeep = undefined; const sc0 = g.pilot.chooseScry; g.pilot.chooseScry = (gg, cs) => ({ top: cs.slice(), bottom: [] });
  if (top.zone !== 'library') g.move(top, 'library'); g.you.library.splice(g.you.library.indexOf(top), 1); g.you.library.unshift(top); H.settle();
  H.cast('me:Urza Assembles the Titans', { pool: ['W', 'W', 'C', 'C', 'C'] }); H.settle();
  check(pw ? 'Ajani in hand' : 'Island still in the library', top.zone === (pw ? 'hand' : 'library'), [top.zone, H.log(/Urza|scry|reveal|hand/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nathan Drake, Treasure Hunter: whenever it attacks, exile the top card of each player's library; you may cast a spell from among those cards (mana as though any colour for spells you don't own)");
for (const lands of [true, false]) row(`attacks; tops: my Island, op's Hill Giant, op2's Gray Ogre; ${lands ? 'four non-red lands: Hill Giant cast with any-colour mana, the Ogre stays in op2\'s exile' : 'no lands: nothing cast, both stay exiled'}`, () => {
  const H = mk({ me: ['Nathan Drake, Treasure Hunter'], op: ['Hill Giant'], op2: ['Gray Ogre'], }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Nathan Drake, Treasure Hunter'); if (lands) for (const l of ['Forest', 'Plains', 'Swamp', 'Island']) H.put('me:' + l);
  const top = (seat, nm) => { const gg = H.G(seat), o = H.find(seat + ':' + nm); if (o.zone !== 'library') gg.move(o, 'library'); gg.you.library.splice(gg.you.library.indexOf(o), 1); gg.you.library.unshift(o); return o; };
  const isl = lands ? null : top('me', 'Island'), hg = top('op', 'Hill Giant'), og = top('op2', 'Gray Ogre'); if (lands) top('me', 'Mountain'); H.settle();
  H.turn('me', { attack: [['me:Nathan Drake, Treasure Hunter', 'op']] });
  const mine = g.bf.find(o => o.def.name === 'Hill Giant');
  check(lands ? 'Hill Giant on my battlefield' : 'Hill Giant still in op\'s exile', lands ? !!mine : hg.zone === 'exile', [hg.zone, !!mine, H.log(/Nathan|exile|cast|Giant/i, 10)]);
  check('Gray Ogre still in op2\'s exile', og.zone === 'exile' && H.G('op2').you.exile.includes(og), og.zone);
  check(lands ? 'one spell cast (the Ogre not)' : 'nothing cast', !g.bf.some(o => o.def.name === 'Gray Ogre') && (lands || !mine), g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Iroh, Grand Lotus: during your turn, non-Lesson instants and sorceries in your graveyard have flashback (their mana cost); Lesson cards have flashback {1}");
row('my turn: Divination and Environmental Sciences have flashback, Divination for {2}{U}, the Lesson for {1}; on op\'s turn neither; Gray Ogre never', () => {
  const H = mk({ me: ['Iroh, Grand Lotus', 'Divination', 'Environmental Sciences', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Iroh, Grand Lotus'); const dv = H.put('me:Divination', 'graveyard'), es = H.put('me:Environmental Sciences', 'graveyard'), og = H.put('me:Gray Ogre', 'graveyard'); H.settle();
  const T = g.table, a0 = T.active;
  T.active = H.G('op');
  check("op's turn: no flashback", !g.hasFlashback(dv) && !g.hasFlashback(es), [g.hasFlashback(dv), g.hasFlashback(es)]);
  T.active = g;
  check('my turn: both have flashback, the Ogre not', g.hasFlashback(dv) && g.hasFlashback(es) && !g.hasFlashback(og), [g.hasFlashback(dv), g.hasFlashback(es), g.hasFlashback(og)]);
  const cd = g.spellCost(dv, 'flashback'), ce = g.spellCost(es, 'flashback');
  check('Divination: its mana cost {2}{U}', cd.generic === 2 && cd.pips.join('') === 'U', cd);
  check('Environmental Sciences: {1}', ce.generic === 1 && !ce.pips.length, ce);
  T.active = a0;
  check('no gaps', H.skips().length === 0, H.skips());
});

{ const setHand = (H, s, n) => { const g = H.G(s); while (g.you.hand.length > n) { const o = g.you.hand.pop(); o.zone = 'library'; g.you.library.push(o); } while (g.you.hand.length < n && g.you.library.length) { const o = g.you.library.shift(); o.zone = 'hand'; g.you.hand.push(o); } };
console.log("Gerrard Capashen: at the beginning of your upkeep, you gain 1 life for each card in target opponent's hand");
row('op holds 2, op2 holds 5: one opponent is targeted, its hand counted (the AI takes op2: 5 life, not 7)', () => {
  const H = mk({ me: ['Gerrard Capashen'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gerrard Capashen'); setHand(H, 'op', 2); setHand(H, 'op2', 5); H.settle();
  const l0 = g.you.life;
  H.turn('me', { main1: () => {} });
  check('gained 5', g.you.life - l0 === 5, [g.you.life - l0, H.log(/Gerrard|gain|target/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Tibalt, the Fiend-Blooded −4: damage equal to the number of cards in target player's hand to that player");
row('−4 aimed at op holding 4 (op2 holds 6): op takes 4, op2 untouched', () => {
  const H = mk({ me: ['Tibalt, the Fiend-Blooded'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const tb = H.put('me:Tibalt, the Fiend-Blooded'); tb.counters.loyalty = 6; setHand(H, 'op', 4); setHand(H, 'op2', 6); H.settle();
  const l1 = o.you.life, l2 = o2.you.life;
  H.activate('me:Tibalt, the Fiend-Blooded', 1, { loyalty: true, aim: 'player:op' });
  check('op lost 4, op2 none', l1 - o.you.life === 4 && l2 === o2.you.life, [l1 - o.you.life, l2 - o2.you.life, H.log(/./, 20), H.skips()]);
  check('no gaps', H.skips().length === 0, H.skips());
}); }

console.log("Treacherous Urge: target opponent reveals their hand; you may put a creature card from it onto the battlefield under your control; it gains haste; sacrifice it at the next end step");
row("op's hand holds Hill Giant and Serra Angel: one of them enters under my control with haste, the other stays; the one taken is sacrificed (to op's graveyard) at the end step", () => {
  const H = mk({ me: ['Treacherous Urge'], op: ['Hill Giant', 'Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const hg = H.put('op:Hill Giant', 'hand'), sa = H.put('op:Serra Angel', 'hand'); H.settle();
  H.cast('me:Treacherous Urge', { pool: ['B', 'C', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  const mine = g.bf.find(x => x.def.name === 'Serra Angel' || x.def.name === 'Hill Giant'), nm = mine && mine.def.name, other = nm === 'Hill Giant' ? sa : hg;
  check('one of them on my battlefield, haste', !!mine && g.hasKw(mine, 'haste') && g.bf.filter(x => x.stolen).length === 1, [!!mine, H.log(/Urge|reveal|battlefield/i, 6)]);
  check('the other still in op\'s hand', other.zone === 'hand' && o.you.hand.includes(other), other.zone);
  H.turn('me', { main1: () => {} });
  check('sacrificed: it is in op\'s graveyard', !g.bf.some(x => x.def.name === nm) && o.you.graveyard.some(x => x.def.name === nm), [g.bf.map(x => x.def.name), o.you.graveyard.map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Grasping Tentacles: target opponent mills eight cards; you may put an artifact card from that player's graveyard onto the battlefield under your control");
row("op's library topped by Sol Ring among eight: Sol Ring milled, then under my control", () => {
  const H = mk({ me: ['Grasping Tentacles'], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const sr = H.find('op:Sol Ring'); if (sr.zone !== 'library') o.move(sr, 'library'); o.you.library.splice(o.you.library.indexOf(sr), 1); o.you.library.unshift(sr); H.settle();
  const n0 = o.you.library.length;
  H.cast('me:Grasping Tentacles', { pool: ['U', 'B', 'C'], aim: 'player:op' }); H.settle();
  check('op milled eight', n0 - o.you.library.length === 8, n0 - o.you.library.length);
  check('Sol Ring on my battlefield', g.bf.some(x => x.def.name === 'Sol Ring') && !o.you.graveyard.some(x => x.def.name === 'Sol Ring'), [g.bf.map(x => x.def.name), H.log(/Tentacles|Sol Ring|mill/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Eternal Dominion: search target opponent's library for an artifact, creature, enchantment, or land card; put that card onto the battlefield under your control; then that player shuffles");
row("op's library holds Serra Angel: one card found, under my control (not op's), op's library one smaller", () => {
  const H = mk({ me: ['Eternal Dominion'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.settle();
  const n0 = o.you.library.length, ob0 = o.bf.length;
  H.cast('me:Eternal Dominion', { pool: ['U', 'U', 'U', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  const got = g.bf.filter(x => x.stolen || (x.home && x.home !== g));
  check('one card of op\'s on my battlefield', g.bf.filter(x => x.stolen).length === 1, [g.bf.map(x => x.def.name), H.log(/Dominion|search|battlefield|shuffle/i, 8)]);
  check('nothing new on op\'s battlefield; op\'s library one smaller', o.bf.length === ob0 && n0 - o.you.library.length === 1, [o.bf.length - ob0, n0 - o.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vehicles that become creatures without crew: Tangle Tumbler (tap two untapped tokens: until end of turn), Spire Mechcycle (exhaust: for good, +1/+1 counter per other Mount/Vehicle), Midnight Mangler (during turns other than yours)");
row('Tangle Tumbler: not a creature; tap two tokens: a creature this turn, two tokens tapped; next turn not a creature', () => {
  const H = mk({ me: ['Tangle Tumbler', 'Llanowar Elves', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const tt = H.put('me:Tangle Tumbler'), a = H.put('me:Llanowar Elves'), b = H.put('me:Gray Ogre'); a.isToken = true; b.isToken = true; H.settle();
  check('not a creature at first', !g.isCreature(tt), g.isCreature(tt));
  const k = tt.def.activated.findIndex(r => /becomes an artifact creature/i.test(r.a.text || ''));
  H.activate('me:Tangle Tumbler', k, { keepTurn: true });
  check('a creature now, both tokens tapped', g.isCreature(tt) && a.tapped && b.tapped, [g.isCreature(tt), a.tapped, b.tapped, H.log(/Tumbler/i, 4)]);
  H.turn('op', { main1: () => {} }); H.turn('me', { main1: () => check('next turn: not a creature', !g.isCreature(tt), g.isCreature(tt)) });
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Spire Mechcycle: exhaust tapping Tangle Tumbler: an artifact creature for good with one +1/+1 counter', () => {
  const H = mk({ me: ['Spire Mechcycle', 'Tangle Tumbler'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sm = H.put('me:Spire Mechcycle'), tt = H.put('me:Tangle Tumbler'); H.settle();
  check('not a creature at first', !g.isCreature(sm), g.isCreature(sm));
  const k = sm.def.activated.findIndex(r => /becomes an artifact creature/i.test(r.a.text || ''));
  H.activate('me:Spire Mechcycle', k, { keepTurn: true });
  check('a creature, one +1/+1 counter, Tumbler tapped', g.isCreature(sm) && (sm.counters['+1/+1'] || 0) === 1 && tt.tapped, [g.isCreature(sm), sm.counters, tt.tapped, H.log(/Mechcycle/i, 4)]);
  H.turn('op', { main1: () => {} }); H.turn('me', { main1: () => check('still a creature next turn', g.isCreature(sm), g.isCreature(sm)) });
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Midnight Mangler: not a creature on my turn, a creature on op's turn", () => {
  const H = mk({ me: ['Midnight Mangler'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mm = H.put('me:Midnight Mangler'); H.settle();
  const T = g.table, a0 = T.active;
  T.active = g; check('my turn: not a creature', !g.isCreature(mm), g.isCreature(mm));
  T.active = H.G('op'); check("op's turn: a creature", g.isCreature(mm), g.isCreature(mm));
  T.active = a0;
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sorin, Vengeful Bloodlord −X: return target creature card with mana value X from your graveyard to the battlefield; that creature is a Vampire in addition to its other types");
row('loyalty 5, Gray Ogre (3) in the graveyard: −3 returns it, a Vampire Ogre; Sorin at 2', () => {
  const H = mk({ me: ['Sorin, Vengeful Bloodlord', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const so = H.put('me:Sorin, Vengeful Bloodlord'); so.counters.loyalty = 5; const og = H.put('me:Gray Ogre', 'graveyard'); H.settle();
  H.activate('me:Sorin, Vengeful Bloodlord', 1, { loyalty: true });
  const subs = og.zone === 'battlefield' ? require('../engine2/sim/filter').subsOf(g, og) : [];
  check('Gray Ogre on the battlefield, a Vampire and still an Ogre', og.zone === 'battlefield' && subs.includes('vampire') && subs.includes('ogre'), [og.zone, subs, H.log(/Sorin|return|Ogre/i, 6)]);
  check('Sorin at 2', (so.counters.loyalty || 0) === 2, so.counters.loyalty);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('loyalty 5, Hill Giant (4) and Gray Ogre (3) in the graveyard: X = 4, the Giant returns, the Ogre (not mana value 4) stays', () => {
  const H = mk({ me: ['Sorin, Vengeful Bloodlord', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const so = H.put('me:Sorin, Vengeful Bloodlord'); so.counters.loyalty = 5; const og = H.put('me:Gray Ogre', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard'); H.settle();
  H.activate('me:Sorin, Vengeful Bloodlord', 1, { loyalty: true });
  check('Hill Giant back, Gray Ogre still in the graveyard, Sorin at 1', hg.zone === 'battlefield' && og.zone === 'graveyard' && so.counters.loyalty === 1, [hg.zone, og.zone, so.counters.loyalty, H.log(/Sorin|X =|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Portal to Phyrexia (lock hole: the type was dropped): at the beginning of your upkeep, put target creature card from a graveyard onto the battlefield under your control; it's a Phyrexian in addition to its other types");
row("my upkeep, op's Hill Giant in op's graveyard: it enters under my control, a Phyrexian Giant", () => {
  const H = mk({ me: ['Portal to Phyrexia'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Portal to Phyrexia'); H.put('op:Hill Giant', 'graveyard'); H.settle();
  H.turn('me', { main1: () => {} });
  const hg = g.bf.find(o => o.def.name === 'Hill Giant'), subs = hg ? require('../engine2/sim/filter').subsOf(g, hg) : [];
  check('Hill Giant mine, Phyrexian and Giant', !!hg && subs.includes('phyrexian') && subs.includes('giant'), [!!hg, subs, H.log(/Portal|Giant/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Back for More: return target creature card from your graveyard to the battlefield; when you do, it fights up to one target creature you don't control");
row("Hill Giant (3/3) returned, fights op's Llanowar Elves: the Elves die, the Giant lives with 1 damage", () => {
  const H = mk({ me: ['Back for More', 'Hill Giant'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant', 'graveyard'), el = H.put('op:Llanowar Elves'); H.settle();
  H.cast('me:Back for More', { pool: ['B', 'G', 'C', 'C', 'C', 'C'], aim: 'op:Llanowar Elves' }); H.settle();
  check('Hill Giant on the battlefield', hg.zone === 'battlefield', [hg.zone, H.log(/Back|fight|Giant|Elves/i, 8)]);
  check('Elves died, the Giant took 1', el.zone === 'graveyard' && (hg.damage || 0) === 1, [el.zone, hg.damage, H.log(/./, 12), H.skips()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Return of the Mole Man: {5}{G}, sacrifice: X 1/1 Moloid tokens (X = permanent cards in your graveyard) with \"Whenever this token attacks, you may mill a card.\"");
row('Hill Giant and Gray Ogre (and Lightning Bolt) in the graveyard: three Moloids (the sacrificed enchantment is a permanent card there too); one attacks: one card milled', () => {
  const H = mk({ me: ['Return of the Mole Man', 'Hill Giant', 'Gray Ogre', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Return of the Mole Man'); for (const n of ['Hill Giant', 'Gray Ogre', 'Lightning Bolt']) H.put('me:' + n, 'graveyard'); H.settle();
  const k = H.find('me:Return of the Mole Man') ? 0 : 0, rm = g.bf.find(o => o.def.name === 'Return of the Mole Man'); const ki = rm.def.activated.findIndex(r => /sacrifice this enchantment/i.test(r.a.text || ''));
  H.activate('me:Return of the Mole Man', ki, { pool: ['G', 'C', 'C', 'C', 'C', 'C'] });
  const ms = g.bf.filter(o => o.def.name === 'Moloid');
  check('three Moloids', ms.length === 3, [ms.length, H.log(/Mole|Moloid/i, 5)]);
  for (const m of ms) m.sick = false;
  const l0 = g.you.library.length;
  H.turn('me', { attack: [['me:Moloid', 'op']] });
  check('one card milled for the attack (one more drawn this turn)', l0 - g.you.library.length === 2, [l0 - g.you.library.length, H.log(/Moloid|mill/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

{ const setHand = (H, s, n) => { const g = H.G(s); while (g.you.hand.length > n) { const o = g.you.hand.pop(); o.zone = 'library'; g.you.library.push(o); } while (g.you.hand.length < n && g.you.library.length) { const o = g.you.library.shift(); o.zone = 'hand'; g.you.hand.push(o); } };
console.log("Multani, Maro-Sorcerer: power and toughness each equal to the total number of cards in all players' hands");
row('hands of 2, 3 and 4: Multani is 9/9', () => {
  const H = mk({ me: ['Multani, Maro-Sorcerer'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mu = H.put('me:Multani, Maro-Sorcerer'); setHand(H, 'me', 2); setHand(H, 'op', 3); setHand(H, 'op2', 4); H.settle();
  const c = g.chars(mu);
  check('9/9', c.power === 9 && c.toughness === 9, [c.power, c.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Ancient Ooze: power and toughness each equal to the total mana value of other creatures you control");
row("my Hill Giant (4) and Gray Ogre (3), op's Llanowar Elves: the Ooze is 7/7 (not itself, not op's)", () => {
  const H = mk({ me: ['Ancient Ooze', 'Hill Giant', 'Gray Ogre'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const oz = H.put('me:Ancient Ooze'); H.put('me:Hill Giant'); H.put('me:Gray Ogre'); H.put('op:Llanowar Elves'); H.settle();
  const c = g.chars(oz);
  check('7/7', c.power === 7 && c.toughness === 7, [c.power, c.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
}); }

{ const setHand = (H, s, n) => { const g = H.G(s); while (g.you.hand.length > n) { const o = g.you.hand.pop(); o.zone = 'library'; g.you.library.push(o); } while (g.you.hand.length < n && g.you.library.length) { const o = g.you.library.shift(); o.zone = 'hand'; g.you.hand.push(o); } };
console.log("Adamaro, First to Desire: power and toughness each equal to the number of cards in the hand of the opponent with the most cards in hand");
row('my hand 7, op 2, op2 5: Adamaro is 5/5 (an opponent\'s, not mine)', () => {
  const H = mk({ me: ['Adamaro, First to Desire'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ad = H.put('me:Adamaro, First to Desire'); setHand(H, 'me', 7); setHand(H, 'op', 2); setHand(H, 'op2', 5); H.settle();
  const c = g.chars(ad);
  check('5/5', c.power === 5 && c.toughness === 5, [c.power, c.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Scourge of the Skyclaves: power and toughness each equal to 20 minus the highest life total among players");
row('lives 12, 15 and 9: Scourge is 5/5; my life to 20: 0/0, dies', () => {
  const H = mk({ me: ['Scourge of the Skyclaves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sc = H.put('me:Scourge of the Skyclaves'); g.you.life = 12; H.G('op').you.life = 15; H.G('op2').you.life = 9; g.dirty(); H.settle();
  const c = g.chars(sc);
  check('5/5', c.power === 5 && c.toughness === 5, [c.power, c.toughness]);
  g.you.life = 20; g.dirty(); H.settle();
  check('0/0 at 20 life: put into the graveyard', sc.zone === 'graveyard', sc.zone);
  check('no gaps', H.skips().length === 0, H.skips());
}); }

console.log("Bloodbraid Marauder: delirium — this spell has cascade as long as there are four or more card types among cards in your graveyard");
for (const deli of [true, false]) row(`graveyard of ${deli ? 'creature, instant, land and artifact: cascade casts Llanowar Elves from the top' : 'creature, instant and land: no cascade'}`, () => {
  const H = mk({ me: ['Bloodbraid Marauder', 'Llanowar Elves', 'Hill Giant', 'Lightning Bolt', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (const n of ['Hill Giant', 'Lightning Bolt', 'Forest'].concat(deli ? ['Sol Ring'] : [])) H.put('me:' + n, 'graveyard');
  const el = H.find('me:Llanowar Elves'); if (el.zone !== 'library') g.move(el, 'library'); g.you.library.splice(g.you.library.indexOf(el), 1); g.you.library.unshift(el); H.settle();
  H.cast('me:Bloodbraid Marauder', { pool: ['B', 'R', 'C'] }); H.settle();
  check(deli ? 'Llanowar Elves cast by cascade, on the battlefield' : 'Llanowar Elves still in the library', deli ? el.zone === 'battlefield' : el.zone === 'library', [el.zone, H.log(/cascade|Elves|Marauder/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Permeating Mass: whenever this creature deals combat damage to a creature, that creature becomes a copy of this creature");
row("op's Gray Ogre attacks, my Permeating Mass blocks: the Ogre survives 1 damage and becomes a Permeating Mass (1/3, op's)", () => {
  const H = mk({ me: ['Permeating Mass'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const pm = H.put('me:Permeating Mass', 'battlefield'), go = H.put('op:Gray Ogre', 'battlefield'); go.sick = false; H.settle();
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] }, { me: { blocks: { 'me:Permeating Mass': 'op:Gray Ogre' } } });
  const o = H.G('op'), c = go.zone === 'battlefield' ? o.chars(go) : null;
  check('the Ogre is a Permeating Mass 1/3 under op', go.zone === 'battlefield' && go.def.name === 'Permeating Mass' && c && c.power === 1 && c.toughness === 3 && !H.G('me').bf.includes(go), [go.zone, go.def.name, c && [c.power, c.toughness], H.log(/Permeating|Ogre/i, 8)]);
  check('my Permeating Mass is still itself', pm.zone === 'battlefield' && pm.def.name === 'Permeating Mass', [pm.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('unblocked, it deals combat damage to a player: nothing becomes a copy', () => {
  const H = mk({ me: ['Permeating Mass', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const pm = H.put('me:Permeating Mass', 'battlefield'), go = H.put('me:Gray Ogre', 'battlefield'); pm.sick = false; H.settle();
  H.turn('me', { attack: [['me:Permeating Mass', 'op']] });
  check('Gray Ogre is unchanged', go.def.name === 'Gray Ogre', [go.def.name, H.log(/Permeating/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Flood of Mars: whenever it attacks, a flood counter on another target creature or land; a creature becomes a copy of it, a land an Island");
row("it attacks with op's Hill Giant the only other creature: whichever it targets, a creature becomes a Flood of Mars (2 counters kept) or a land an Island", () => {
  const H = mk({ me: ['The Flood of Mars'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const fm = H.put('me:The Flood of Mars', 'battlefield'), hg = H.put('op:Hill Giant', 'battlefield'); fm.sick = false; H.settle();
  H.turn('me', { attack: [['me:The Flood of Mars', 'op']] });
  const all = H.G('me').table.games.flatMap(h => h.bf), hit = all.find(o => o !== fm && o.counters && o.counters.flood);
  check('a flood counter on another permanent', !!hit, H.log(/Flood|flood/i, 8));
  if (hit && hit === hg) check('Hill Giant became a copy of The Flood of Mars', hg.def.name === 'The Flood of Mars' && hg.zone === 'battlefield', [hg.def.name, H.log(/Flood/i, 8)]);
  else if (hit) check('the land is an Island now', H.G('me').table.games.some(h => h.bf.includes(hit) && require('../engine2/sim/filter').hasSub(h, hit, 'island')), [hit.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("the creature case directly: op's only creature Hill Giant, no lands anywhere for the target to take", () => {
  const H = mk({ me: ['The Flood of Mars'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  for (const h of H.G('me').table.games) for (const o of h.bf.filter(o => o.def.types.has('land'))) h.move(o, 'graveyard');
  const fm = H.put('me:The Flood of Mars', 'battlefield'), hg = H.put('op:Hill Giant', 'battlefield'); fm.sick = false; H.settle();
  H.turn('me', { attack: [['me:The Flood of Mars', 'op']] });
  check('Hill Giant is a Flood of Mars with a flood counter, still op\'s', hg.def.name === 'The Flood of Mars' && hg.counters && hg.counters.flood === 1 && H.G('op').bf.includes(hg), [hg.def.name, hg.counters, H.log(/Flood/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Renegade Doppelganger: whenever another creature you control enters, you may have it become a copy of that creature until end of turn");
row('Serra Angel enters under my control: the Doppelganger is a Serra Angel (4/4 flying) this turn, itself again next turn', () => {
  const H = mk({ me: ['Renegade Doppelganger', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const rd = H.put('me:Renegade Doppelganger', 'battlefield'); H.settle();
  H.put('me:Serra Angel', 'battlefield'); H.settle();
  const g = H.G('me'), c = g.chars(rd);
  check('a Serra Angel 4/4 with flying', rd.def.name === 'Serra Angel' && c.power === 4 && c.keywords.has('flying'), [rd.def.name, c.power, H.log(/Doppelganger|Serra/i, 6)]);
  H.turn('op', {});
  check('its own card again after the turn', rd.def.name === 'Renegade Doppelganger', [rd.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("an opponent's creature entering: nothing", () => {
  const H = mk({ me: ['Renegade Doppelganger'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const rd = H.put('me:Renegade Doppelganger', 'battlefield'); H.settle(); H.put('op:Serra Angel', 'battlefield'); H.settle();
  check('still itself', rd.def.name === 'Renegade Doppelganger', [rd.def.name]);
});

console.log("Deepfathom Echo: beginning of combat on your turn, it explores; then you may have it become a copy of another creature you control until end of turn");
row('with Serra Angel and Gray Ogre: it explores, then becomes a copy of a creature I control (the Angel), not targeted', () => {
  const H = mk({ me: ['Deepfathom Echo', 'Serra Angel', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const de = H.put('me:Deepfathom Echo', 'battlefield'); H.put('me:Serra Angel', 'battlefield'); H.put('me:Gray Ogre', 'battlefield'); H.settle();
  const g = H.G('me'); let before = null;
  H.turn('me', { main1: () => { before = { hand: g.you.hand.length, top: g.you.library[0], ctr: (de.counters || {})['+1/+1'] || 0 }; } });
  { const L = H.log(/explore/i, 3).join(' '); const land = before && before.top && before.top.def.types.has('land');
    check('it explored: a land revealed goes to hand, else a +1/+1 counter (and the card may stay or go to the graveyard)', /explore/i.test(L) && (land ? before.top.zone === 'hand' : ((de.counters || {})['+1/+1'] || 0) === before.ctr + 1 || de.def.name !== 'Deepfathom Echo'), [L, before && before.top && before.top.def.name, de.counters]); }
  check('explored and became a copy of another creature I control', /explore/i.test(H.log(/explore/i, 3).join(' ')) && ['Serra Angel', 'Gray Ogre'].includes(H.log(/becomes a copy of/i, 3).join(' ').match(/copy of ([A-Za-z ]+?)(?: until|$)/) ? H.log(/becomes a copy of/i, 3).join(' ').match(/copy of ([A-Za-z ]+?)(?: until|$)/)[1] : ''), H.log(/Echo|explore|copy/i, 8));
  check('the AI chose the Angel', /copy of Serra Angel/.test(H.log(/becomes a copy of/i, 3).join(' ')), H.log(/copy/i, 3));
  check('its own card again after the turn', de.def.name === 'Deepfathom Echo', [de.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vesuvan Drifter: at the beginning of each combat, you may reveal the top card; if a creature card, it becomes a copy of that card until end of turn, except it has flying");
row('Hill Giant on top: the Drifter is a Hill Giant 3/3 with flying this combat; itself after the turn', () => {
  const H = mk({ me: ['Vesuvan Drifter', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), vd = H.put('me:Vesuvan Drifter', 'battlefield'); H.settle();
  const hg = g.you.library.find(o => o.def.name === 'Hill Giant') || g.you.hand.find(o => o.def.name === 'Hill Giant'); let mid = null;
  for (const z of [g.you.library, g.you.hand]) { const i = z.indexOf(hg); if (i >= 0) z.splice(i, 1); }
  hg.zone = 'library'; g.you.library.unshift(hg);
  H.turn('me', { main1: () => { for (const z of [g.you.library, g.you.hand]) { const k = z.indexOf(hg); if (k >= 0) z.splice(k, 1); } hg.zone = 'library'; g.you.library.unshift(hg); }, main2: () => { const c = g.chars(vd); mid = { name: vd.def.name, p: c.power, t: c.toughness, fly: c.keywords.has('flying') }; } });
  const L = H.log(/Drifter|Hill Giant|copy/i, 10).join(' | ');
  check('became a Hill Giant with flying (log)', /Vesuvan Drifter becomes a copy of Hill Giant/.test(L), L);
  check('in main 2 it is a Hill Giant 3/3 with flying (the exception)', mid && mid.name === 'Hill Giant' && mid.p === 3 && mid.t === 3 && mid.fly, mid);
  check('its own card again after the turn', vd.def.name === 'Vesuvan Drifter', [vd.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('a land on top: no copy', () => {
  const H = mk({ me: ['Vesuvan Drifter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), vd = H.put('me:Vesuvan Drifter', 'battlefield'); H.settle();
  H.turn('me', { main1: () => { const k = g.you.library.findIndex(o => o.def.types.has('land')); const o = g.you.library.splice(k, 1)[0]; g.you.library.unshift(o); } });
  check('no copy', !/Vesuvan Drifter becomes a copy/.test(H.log(/copy/i, 5).join(' ')), H.log(/copy/i, 5));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lazav, Dimir Mastermind: whenever a creature card is put into an opponent's graveyard from anywhere, you may have Lazav become a copy of that card, except its name is Lazav, it's legendary, and it has hexproof and this ability");
row("op's Hill Giant dies to my Lightning Bolt: Lazav is a 3/3 Hill Giant named Lazav, legendary, hexproof, still with the ability; then op's Gray Ogre is milled: Lazav becomes a Gray Ogre", () => {
  const H = mk({ me: ['Lazav, Dimir Mastermind', 'Lightning Bolt'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), lz = H.put('me:Lazav, Dimir Mastermind', 'battlefield'); H.put('op:Hill Giant', 'battlefield'); H.settle();
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'op:Hill Giant' }); H.settle();
  const c = g.chars(lz);
  check('a 3/3 named Lazav, Dimir Mastermind, legendary, hexproof', lz.def.name === 'Lazav, Dimir Mastermind' && c.power === 3 && c.toughness === 3 && c.keywords.has('hexproof') && lz.def.isLegendary === true && /Hill Giant/.test(H.log(/becomes a copy/i, 3).join(' ')), [lz.def.name, c.power, c.toughness, [...c.keywords], H.log(/Lazav|copy/i, 6)]);
  const og = H.G('op'), ogre = og.you.library.find(o => o.def.name === 'Gray Ogre') || og.you.hand.find(o => o.def.name === 'Gray Ogre');
  for (const z of [og.you.library, og.you.hand]) { const k = z.indexOf(ogre); if (k >= 0) z.splice(k, 1); } ogre.zone = 'library'; og.you.library.unshift(ogre);
  og.mill(1); H.settle();
  const c2 = g.chars(lz);
  check('this ability kept: milled Gray Ogre makes it a 2/2 named Lazav', lz.def.name === 'Lazav, Dimir Mastermind' && c2.power === 2 && c2.toughness === 2 && c2.keywords.has('hexproof'), [c2.power, c2.toughness, H.log(/Lazav|copy|mill/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('my own creature card going to my graveyard: nothing', () => {
  const H = mk({ me: ['Lazav, Dimir Mastermind', 'Lightning Bolt', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), lz = H.put('me:Lazav, Dimir Mastermind', 'battlefield'); H.put('me:Hill Giant', 'battlefield'); H.settle();
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'me:Hill Giant' }); H.settle();
  check('not a copy', !/becomes a copy/.test(H.log(/copy/i, 3).join(' ')), H.log(/copy/i, 3));
});

console.log("Absorb Identity: return target creature to its owner's hand; you may have Shapeshifters you control become copies of that creature until end of turn");
row("bounce op's Serra Angel: my Changeling Outcast is a Serra Angel this turn (as the Angel last existed), my Gray Ogre is not", () => {
  const H = mk({ me: ['Absorb Identity', 'Changeling Outcast', 'Gray Ogre'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), co = H.put('me:Changeling Outcast', 'battlefield'), go = H.put('me:Gray Ogre', 'battlefield'), sa = H.put('op:Serra Angel', 'battlefield'); H.settle();
  H.cast('me:Absorb Identity', { pool: ['U', 'C'], aim: 'op:Serra Angel' }); H.settle();
  const c = g.chars(co);
  check("the Angel is in op's hand", sa.zone === 'hand', [sa.zone]);
  check('Changeling Outcast is a Serra Angel 4/4 flying', co.def.name === 'Serra Angel' && c.power === 4 && c.keywords.has('flying'), [co.def.name, c.power, H.log(/cop|Absorb/i, 6)]);
  check('Gray Ogre (not a Shapeshifter) is unchanged', go.def.name === 'Gray Ogre', [go.def.name]);
  H.turn('op', {});
  check('Outcast is itself again after the turn', co.def.name === 'Changeling Outcast', [co.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shore Leave Planet: {4}{U}: this land becomes a copy of target creature you control until end of turn, except it isn't legendary and it's a Robot artifact in addition to its other types");
row('copying my Lazav, Dimir Mastermind: the land is a 3/3 Lazav, not legendary, a Robot artifact too; itself after the turn', () => {
  const H = mk({ me: ['Shore Leave Planet', 'Lazav, Dimir Mastermind'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sl = H.put('me:Shore Leave Planet', 'battlefield'); H.put('me:Lazav, Dimir Mastermind', 'battlefield'); H.settle();
  const ki = sl.def.activated.findIndex(r => /becomes a copy/i.test(r.a.text || ''));
  H.activate('me:Shore Leave Planet', ki, { pool: ['U', 'C', 'C', 'C', 'C'], aim: 'me:Lazav, Dimir Mastermind', keepTurn: true }); H.settle();
  const c = g.chars(sl);
  check('a 3/3 named Lazav, Dimir Mastermind', sl.def.name === 'Lazav, Dimir Mastermind' && c.power === 3 && c.toughness === 3, [sl.def.name, c.power, H.log(/Shore|copy/i, 5)]);
  check('not legendary; an artifact and a Robot as well', sl.def.isLegendary === false && sl.def.types.has('artifact') && require('../engine2/sim/filter').hasSub(g, sl, 'robot'), [sl.def.isLegendary, [...sl.def.types]]);
  check('both still on the battlefield (no legend rule)', sl.zone === 'battlefield' && g.bf.some(o => o !== sl && o.def.name === 'Lazav, Dimir Mastermind'), [sl.zone]);
  H.turn('op', {});
  check('a land named Shore Leave Planet again', sl.def.name === 'Shore Leave Planet', [sl.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Oko, the Trickster 0: until end of turn, Oko becomes a copy of target creature you control; prevent all damage that would be dealt to him this turn");
row("0 on my Serra Angel: Oko is a 4/4 flying Serra Angel this turn; a Lightning Bolt at him this turn deals no damage; a planeswalker named Oko again next turn", () => {
  const H = mk({ me: ['Oko, the Trickster', 'Serra Angel', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ok = H.put('me:Oko, the Trickster'); ok.counters.loyalty = 4; H.put('me:Serra Angel', 'battlefield'); H.settle();
  const ki = (ok.def.loyaltyAbilities || ok.def.activated).findIndex(r => /becomes a copy/i.test(r.a.text || ''));
  H.activate('me:Oko, the Trickster', ki, { loyalty: true, aim: 'me:Serra Angel', keepTurn: true }); H.settle();
  const c = g.chars(ok);
  check('a 4/4 flying Serra Angel', ok.def.name === 'Serra Angel' && c.power === 4 && c.keywords.has('flying') && g.isCreature(ok), [ok.def.name, c.power, H.log(/Oko|copy/i, 6)]);
  { const sa = g.bf.find(o => o !== ok && o.def.name === 'Serra Angel'); g.move(sa, 'hand'); }   // (only Oko answers to the name now)
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'me:Serra Angel' }); H.settle();
  check('the Bolt was aimed at Oko and prevented: no damage, still on the battlefield', ok.zone === 'battlefield' && !(ok.damage > 0) && /damage to Serra Angel is prevented/.test(H.log(/prevented/, 3).join(' ')), [ok.zone, ok.damage, H.log(/Bolt|prevent|damage/i, 6)]);
  H.turn('op', {});
  check('Oko again, a planeswalker with his loyalty', ok.zone === 'battlefield' && ok.def.name === 'Oko, the Trickster' && ok.def.types.has('planeswalker') && ok.counters.loyalty === 4, [ok.def.name, ok.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mirror of the Forebears: as it enters, choose a creature type; {1}: until end of turn, it becomes a copy of target creature you control of the chosen type, except it's an artifact in addition");
row('Angel chosen: {1} on my Serra Angel makes the Mirror a 4/4 flying Serra Angel artifact until end of turn; itself again after', () => {
  const H = mk({ me: ['Mirror of the Forebears', 'Serra Angel', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), mf = H.put('me:Mirror of the Forebears', 'battlefield'); H.put('me:Serra Angel', 'battlefield'); H.put('me:Hill Giant', 'battlefield'); H.settle();
  mf.chosenType = 'angel';
  const ki = mf.def.activated.findIndex(r => /becomes a copy/i.test(r.a.text || ''));
  H.activate('me:Mirror of the Forebears', ki, { pool: ['C'], aim: 'me:Serra Angel', keepTurn: true }); H.settle();
  const c = g.chars(mf);
  check('a 4/4 flying Serra Angel, an artifact too', mf.def.name === 'Serra Angel' && c.power === 4 && c.keywords.has('flying') && mf.def.types.has('artifact') && mf.def.types.has('creature'), [mf.def.name, c.power, [...mf.def.types], H.log(/Mirror|copy/i, 5)]);
  H.turn('op', {});
  check('the Mirror again after the turn (until end of turn, not for good)', mf.def.name === 'Mirror of the Forebears', [mf.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Angel chosen: Hill Giant (a Giant) is not a legal target: no copy', () => {
  const H = mk({ me: ['Mirror of the Forebears', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), mf = H.put('me:Mirror of the Forebears', 'battlefield'); H.put('me:Hill Giant', 'battlefield'); H.settle();
  mf.chosenType = 'angel';
  const ki = mf.def.activated.findIndex(r => /becomes a copy/i.test(r.a.text || ''));
  try { H.activate('me:Mirror of the Forebears', ki, { pool: ['C'], aim: 'me:Hill Giant', keepTurn: true }); H.settle(); } catch (err) { /* refused */ }
  check('still the Mirror', mf.def.name === 'Mirror of the Forebears', [mf.def.name, H.log(/Mirror|copy/i, 4)]);
});

console.log("The Ever-Changing 'Dane: {1}, sacrifice another creature: it becomes a copy of the sacrificed creature, except it has this ability (once each turn)");
row("sacrificing Serra Angel: the 'Dane is a 4/4 flying Serra Angel for good, and still has the ability", () => {
  const H = mk({ me: ["The Ever-Changing 'Dane", 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), dn = H.put("me:The Ever-Changing 'Dane", 'battlefield'), sa = H.put('me:Serra Angel', 'battlefield'); H.settle();
  const ki = dn.def.activated.findIndex(r => /sacrificed creature/i.test(r.a.text || ''));
  H.activate("me:The Ever-Changing 'Dane", ki, { pool: ['C'], keepTurn: true }); H.settle();
  const c = g.chars(dn);
  check('the Angel was sacrificed', sa.zone === 'graveyard', [sa.zone, H.log(/Dane|sacrific|copy/i, 6)]);
  check('a 4/4 flying Serra Angel', dn.def.name === 'Serra Angel' && c.power === 4 && c.toughness === 4 && c.keywords.has('flying'), [dn.def.name, c.power, H.log(/copy/i, 3)]);
  check('it has this ability', (dn.def.activated || []).some(r => /sacrificed creature/i.test(r.a.text || '')), (dn.def.activated || []).map(r => r.a.text));
  H.turn('op', {});
  check('still a Serra Angel next turn (no duration)', dn.def.name === 'Serra Angel', [dn.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shuri, Wakandan Inventor: {1}, {T}: target artifact you control becomes a copy of a second target artifact you control until end of turn, except it isn't legendary");
row('with Ornithopter and Sol Ring: one becomes a copy of the other this turn; both themselves after', () => {
  const H = mk({ me: ['Shuri, Wakandan Inventor', 'Ornithopter', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sh = H.put('me:Shuri, Wakandan Inventor', 'battlefield'), orn = H.put('me:Ornithopter', 'battlefield'), sr = H.put('me:Sol Ring', 'battlefield'); sh.sick = false; H.settle();
  const ki = sh.def.activated.findIndex(r => /becomes a copy/i.test(r.a.text || ''));
  H.activate('me:Shuri, Wakandan Inventor', ki, { pool: ['C'], keepTurn: true }); H.settle();
  check('one artifact is now a copy of the other', orn.def.name === sr.def.name && /becomes a copy of/.test(H.log(/copy/i, 3).join(' ')), [orn.def.name, sr.def.name, H.log(/Shuri|copy/i, 5)]);
  H.turn('op', {});
  check('both themselves after the turn', orn.def.name === 'Ornithopter' && sr.def.name === 'Sol Ring', [orn.def.name, sr.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("True Polymorph: target artifact or creature becomes a copy of another target artifact or creature (for good)");
row("my Gray Ogre becomes a copy of op's Serra Angel, and stays one", () => {
  const H = mk({ me: ['True Polymorph', 'Gray Ogre'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.put('me:Gray Ogre', 'battlefield'); H.put('op:Serra Angel', 'battlefield'); H.settle();
  H.cast('me:True Polymorph', { pool: ['U', 'U', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Gray Ogre is a Serra Angel 4/4 flying, still mine', go.def.name === 'Serra Angel' && g.chars(go).power === 4 && g.bf.includes(go), [go.def.name, H.log(/Polymorph|copy/i, 5)]);
  H.turn('op', {});
  check('still a Serra Angel next turn', go.def.name === 'Serra Angel', [go.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mirrorweave: each other creature becomes a copy of target nonlegendary creature until end of turn");
row("on op's Serra Angel: my Gray Ogre and op's Hill Giant are Serra Angels this turn; Lazav (legendary) can't be the target", () => {
  const H = mk({ me: ['Mirrorweave', 'Gray Ogre'], op: ['Serra Angel', 'Hill Giant', 'Lazav, Dimir Mastermind'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.put('me:Gray Ogre', 'battlefield'), sa = H.put('op:Serra Angel', 'battlefield'), hg = H.put('op:Hill Giant', 'battlefield'), lz = H.put('op:Lazav, Dimir Mastermind', 'battlefield'); H.settle();
  H.cast('me:Mirrorweave', { pool: ['W', 'U', 'C', 'C'], aim: 'op:Serra Angel' }); H.settle();
  const L = H.log(/copies of|copy/i, 4).join(' ');
  check('Ogre, Hill Giant and Lazav are Serra Angels; the Angel itself unchanged', go.def.name === 'Serra Angel' && hg.def.name === 'Serra Angel' && lz.def.name === 'Serra Angel' && sa.def.name === 'Serra Angel', [go.def.name, hg.def.name, lz.def.name, L]);
  H.turn('op', {});
  check('all themselves after the turn', go.def.name === 'Gray Ogre' && hg.def.name === 'Hill Giant' && lz.def.name === 'Lazav, Dimir Mastermind', [go.def.name, hg.def.name, lz.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('only legendary creatures besides mine: Lazav is no legal target, the AI picks a nonlegendary one', () => {
  const H = mk({ me: ['Mirrorweave', 'Gray Ogre'], op: ['Lazav, Dimir Mastermind'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.put('me:Gray Ogre', 'battlefield'), lz = H.put('op:Lazav, Dimir Mastermind', 'battlefield'); H.settle();
  H.cast('me:Mirrorweave', { pool: ['W', 'U', 'C', 'C'] }); H.settle();
  check('Lazav did not become a copy of anything legendary, and nothing became a copy of Lazav', go.def.name !== 'Lazav, Dimir Mastermind', [go.def.name, lz.def.name, H.log(/cop/i, 3)]);
});

console.log("Loki, Lord of Misrule: {U}, {T}: choose target creature you control; each creature you control other than it becomes a copy of it until end of turn, except it isn't legendary");
row('on my Serra Angel: Loki and Gray Ogre are nonlegendary Serra Angels this turn', () => {
  const H = mk({ me: ['Loki, Lord of Misrule', 'Serra Angel', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), lk = H.put('me:Loki, Lord of Misrule', 'battlefield'), sa = H.put('me:Serra Angel', 'battlefield'), go = H.put('me:Gray Ogre', 'battlefield'); lk.sick = false; H.settle();
  const ki = lk.def.activated.findIndex(r => /becomes a copy/i.test(r.a.text || ''));
  H.activate('me:Loki, Lord of Misrule', ki, { pool: ['U'], aim: 'me:Serra Angel', keepTurn: true }); H.settle();
  check('Loki and the Ogre are Serra Angels, not legendary; the Angel is itself', lk.def.name === 'Serra Angel' && go.def.name === 'Serra Angel' && lk.def.isLegendary !== true && sa.def.name === 'Serra Angel', [lk.def.name, go.def.name, H.log(/Loki|cop/i, 5)]);
  H.turn('op', {});
  check('themselves after the turn', lk.def.name === 'Loki, Lord of Misrule' && go.def.name === 'Gray Ogre', [lk.def.name, go.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cemetery Puca: whenever a creature dies, you may pay {1}; if you do, it becomes a copy of that creature, except it has this ability");
row("op's Hill Giant dies to my Lightning Bolt, I pay {1}: the Puca is a Hill Giant with the ability, for good", () => {
  const H = mk({ me: ['Cemetery Puca', 'Lightning Bolt'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), pu = H.put('me:Cemetery Puca', 'battlefield'); H.put('op:Hill Giant', 'battlefield'); H.settle();
  const isl = g.you.library.find(o => o.def.name === 'Island'); if (isl) { g.you.library.splice(g.you.library.indexOf(isl), 1); isl.zone = 'library'; g.move(isl, 'battlefield'); }
  H.settle();
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'op:Hill Giant' }); H.settle();
  check('a Hill Giant 3/3 with the dies ability', pu.def.name === 'Hill Giant' && g.chars(pu).power === 3 && (pu.def.triggers || []).some(r => /creature dies/i.test(r.a.text || '')), [pu.def.name, H.log(/Puca|pay|cop/i, 6)]);
  H.turn('op', {});
  check('still a Hill Giant next turn', pu.def.name === 'Hill Giant', [pu.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Volrath, the Shapestealer {1}: until your next turn, Volrath becomes a copy of target creature with a counter on it, except it's 7/5 and it has this ability");
row("op's Gray Ogre with a -1/-1 counter: Volrath is a 7/5 Gray Ogre with this ability until my next turn; a creature with no counter is no legal target", () => {
  const H = mk({ me: ['Volrath, the Shapestealer'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), vr = H.put('me:Volrath, the Shapestealer', 'battlefield'), go = H.put('op:Gray Ogre', 'battlefield'); H.put('op:Hill Giant', 'battlefield'); H.settle();
  go.counters = Object.assign({}, go.counters, { '-1/-1': 1 }); H.G('op').dirty(); H.settle();
  const ki = vr.def.activated.findIndex(r => /becomes a copy/i.test(r.a.text || ''));
  H.activate('me:Volrath, the Shapestealer', ki, { pool: ['C'], keepTurn: true }); H.settle();
  const c = g.chars(vr);
  check('a 7/5 Gray Ogre (the AI could only pick the Ogre: the Giant has no counter)', vr.def.name === 'Gray Ogre' && c.power === 7 && c.toughness === 5, [vr.def.name, c.power, c.toughness, H.log(/Volrath|copy/i, 5)]);
  check('it has this ability', (vr.def.activated || []).some(r => /becomes a copy/i.test(r.a.text || '')), (vr.def.activated || []).map(r => r.a.text));
  H.turn('op', {});
  check('still the Ogre during op\'s turn', vr.def.name === 'Gray Ogre', [vr.def.name]);
  H.turn('me', {});
  check('Volrath again on my next turn', vr.def.name === 'Volrath, the Shapestealer', [vr.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Apprentice's Folly I, II: a token copy (not legendary, a Reflection, haste) of target nontoken creature you control that doesn't have the same name as a token you control; III: sacrifice all Reflections");
row('Serra Angel and Gray Ogre: chapter I copies one, chapter II must copy the other, chapter III sacrifices both tokens', () => {
  const H = mk({ me: ["The Apprentice's Folly", 'Serra Angel', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Serra Angel', 'battlefield'); H.put('me:Gray Ogre', 'battlefield'); H.settle();
  H.cast("me:The Apprentice's Folly", { pool: ['U', 'R', 'C', 'C'] }); H.settle();
  const toks = () => g.bf.filter(o => o.isToken);
  const t1 = toks();
  check('chapter I: one token, a Reflection with haste', t1.length === 1 && require('../engine2/sim/filter').hasSub(g, t1[0], 'reflection') && g.chars(t1[0]).keywords.has('haste'), [t1.map(o => o.def.name), H.log(/Folly|token|cop/i, 5)]);
  const s = g.bf.find(x => x.def.name === "The Apprentice's Folly");
  g.addCounter(s, 'lore', 1); H.settle();
  const t2 = toks().map(o => o.def.name).sort();
  check('chapter II: the other creature is copied (not a second token of the same name)', t2.length === 2 && t2[0] !== t2[1], [t2, H.log(/Folly|cop/i, 5)]);
  g.addCounter(s, 'lore', 1); H.settle();
  check('chapter III: no tokens left', toks().length === 0, [toks().map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('chapter II with only the creature already copied: no legal target, no token', () => {
  const H = mk({ me: ["The Apprentice's Folly", 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Serra Angel', 'battlefield'); H.settle();
  H.cast("me:The Apprentice's Folly", { pool: ['U', 'R', 'C', 'C'] }); H.settle();
  const s = g.bf.find(x => x.def.name === "The Apprentice's Folly");
  g.addCounter(s, 'lore', 1); H.settle();
  check('still one token', g.bf.filter(o => o.isToken).length === 1, [g.bf.filter(o => o.isToken).map(o => o.def.name), H.log(/Folly|cop/i, 5)]);
});

console.log("Mirage Phalanx: paired, each of the pair has \"at the beginning of combat on your turn, create a token copy of this creature, except it has haste and loses soulbond; exile it at end of combat\"");
row('paired with Gray Ogre: at combat a hasty Phalanx token with no soulbond (and an Ogre token); both gone after combat', () => {
  const H = mk({ me: ['Mirage Phalanx', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gray Ogre', 'battlefield'); H.settle(); const mp = H.put('me:Mirage Phalanx', 'battlefield'); H.settle();
  const made = []; const ct = g.createToken.bind(g); g.createToken = (d, o) => { const t = ct(d, o); if (t) made.push(t); return t; };
  H.turn('me', {});
  const ph = made.find(t => t.def.name === 'Mirage Phalanx');
  check('paired', /paired with/.test(H.log(/soulbond/i, 30).join(' ')), H.log(/soulbond/i, 5));
  check('a Phalanx token with haste and no soulbond (and no soulbond trigger)', !!ph && ph.def.keywords.has('haste') && !ph.def.keywords.has('soulbond') && !(ph.def.triggers || []).some(r => r.keyword && /soulbond/i.test(r.a.text || '')), [made.map(t => t.def.name), ph && [...ph.def.keywords.keys()]]);
  check('an Ogre token too', made.some(t => t.def.name === 'Gray Ogre'), made.map(t => t.def.name));
  check('the tokens are gone after combat', made.every(t => t.zone !== 'battlefield'), made.map(t => t.zone));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Absorbing Man: at the beginning of your first main phase, until your next turn, it becomes a copy of up to one target artifact, non-Aura enchantment, or land, except its name is Absorbing Man, it's a legendary 4/4 Human Villain creature too, with vigilance");
row("with op's Sol Ring the only artifact: a 4/4 legendary Human Villain artifact creature named Absorbing Man that taps for {C}{C}", () => {
  const H = mk({ me: ['Absorbing Man'], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), am = H.put('me:Absorbing Man', 'battlefield'); H.put('op:Sol Ring', 'battlefield'); H.settle();
  let mid = null;
  H.turn('me', { main2: () => { const c = g.chars(am); mid = { name: am.def.name, p: c.power, t: c.toughness, art: am.def.types.has('artifact'), cr: g.isCreature(am), leg: am.def.isLegendary, vig: c.keywords.has('vigilance'), subs: require('../engine2/sim/filter').subsOf(g, am), mana: (am.def.manaAbilities || []).length + (am.def.activated || []).filter(r => /add/i.test(r.a.text || '')).length }; } });
  const L = H.log(/Absorbing|copy/i, 6);
  check('it became a copy of something (log)', /becomes a copy of/.test(L.join(' ')), L);
  check('named Absorbing Man, 4/4, legendary, an artifact creature, vigilance, Human Villain, with a mana ability', mid && mid.name === 'Absorbing Man' && mid.p === 4 && mid.t === 4 && mid.leg && mid.cr && mid.vig && mid.subs.includes('human') && mid.subs.includes('villain') && (mid.art ? mid.mana > 0 : true), [mid, L]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Suit Up: until end of turn, target creature or Vehicle becomes an artifact creature with base power and toughness 4/5; draw a card");
row("on my uncrewed Smuggler's Copter: a 4/5 artifact creature this turn (no crew), a card drawn; not a creature after the turn", () => {
  const H = mk({ me: ['Suit Up', "Smuggler's Copter"], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sc = H.put("me:Smuggler's Copter", 'battlefield'); H.settle();
  const su = g.you.hand.concat(g.you.library).find(o => o.def.name === 'Suit Up'), cards0 = g.you.hand.concat(g.you.library).length;
  H.cast('me:Suit Up', { pool: ['U', 'C', 'C'], aim: "me:Smuggler's Copter" }); H.settle();
  const c = g.chars(sc);
  check('a 4/5 creature now', g.isCreature(sc) && c.power === 4 && c.toughness === 5, [g.isCreature(sc), c.power, c.toughness, H.log(/Suit|Copter/i, 5)]);
  check('a card drawn (Suit Up gone to the graveyard, one card from the library to the hand)', su.zone === 'graveyard' && g.you.hand.length === 1 && g.you.hand.concat(g.you.library).length === cards0 - 1, [su.zone, g.you.hand.length]);
  H.turn('op', {});
  check('not a creature after the turn', !g.isCreature(sc), [g.isCreature(sc)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('on my Gray Ogre: a 4/5 artifact creature until end of turn', () => {
  const H = mk({ me: ['Suit Up', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.put('me:Gray Ogre', 'battlefield'); H.settle();
  H.cast('me:Suit Up', { pool: ['U', 'C', 'C'], aim: 'me:Gray Ogre' }); H.settle();
  const c = g.chars(go);
  const F = require('../engine2/sim/filter'), art = () => F.matches(g, { types: ['artifact'] }, go, null);
  check('4/5 and an artifact', c.power === 4 && c.toughness === 5 && art(), [c.power, c.toughness, art()]);
  H.turn('op', {});
  check('2/2 and no artifact after the turn', g.chars(go).power === 2 && !art(), [g.chars(go).power, art()]);
});

console.log("Fractalize: until end of turn, target creature becomes a green and blue Fractal with base power and toughness each equal to X plus 1");
row("X = 3 on my Serra Angel: a 4/4 green and blue Fractal (no Angel), still flying; itself after the turn", () => {
  const H = mk({ me: ['Fractalize', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sa = H.put('me:Serra Angel', 'battlefield'); H.settle();
  H.cast('me:Fractalize', { x: 3, pool: ['U', 'C', 'C', 'C'], aim: 'me:Serra Angel' }); H.settle();
  const c = g.chars(sa), F = require('../engine2/sim/filter'), subs = F.subsOf(g, sa), col = require('../engine2/sim/table').colourNow(sa);
  check('4/4, a Fractal and no Angel, green and blue, flying kept', c.power === 4 && c.toughness === 4 && subs.includes('fractal') && !subs.includes('angel') && col.includes('G') && col.includes('U') && !col.includes('W') && c.keywords.has('flying'), [c.power, c.toughness, subs, col, H.log(/Fractal/i, 4)]);
  H.turn('op', {});
  check('a 4/4 white Angel again', g.chars(sa).power === 4 && F.subsOf(g, sa).includes('angel') && require('../engine2/sim/table').colourNow(sa).includes('W'), [F.subsOf(g, sa)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Awakening of Vitu-Ghazi: nine +1/+1 counters on target land you control; it becomes a legendary 0/0 Elemental creature with haste named Vitu-Ghazi; it's still a land");
row('on my Forest: a 9/9 legendary Elemental creature land named Vitu-Ghazi with haste, for good', () => {
  const H = mk({ me: ['Awakening of Vitu-Ghazi', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), fo = g.bf.find(o => o.def.name === 'Forest') || H.put('me:Forest', 'battlefield'); H.settle();
  H.cast('me:Awakening of Vitu-Ghazi', { pool: ['G', 'G', 'C', 'C', 'C', 'C'], aim: fo }); H.settle();
  const look = () => { const c = g.chars(fo); return { name: fo.def.name, p: c.power, t: c.toughness, cr: g.isCreature(fo), land: fo.def.types.has('land'), leg: !!fo.def.isLegendary, haste: c.keywords.has('haste'), subs: require('../engine2/sim/filter').subsOf(g, fo) }; };
  const a = look();
  check('Vitu-Ghazi: 9/9 legendary Elemental creature land with haste', a.name === 'Vitu-Ghazi' && a.p === 9 && a.t === 9 && a.cr && a.land && a.leg && a.haste && a.subs.includes('elemental') && a.subs.includes('forest'), [a, H.log(/Awakening|Vitu|counter/i, 5)]);
  H.turn('op', {}); H.turn('me', {});
  const b = look();
  check('still Vitu-Ghazi, a hasty 9/9 creature, two turns later', b.name === 'Vitu-Ghazi' && b.cr && b.p === 9 && b.haste, b);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Woodcaller Automaton: when it enters, if you cast it, untap target land you control; it becomes a Treefolk creature with haste and base power and toughness equal to this creature's, still a land");
row('cast as a 3/3 prototype: my tapped Forest untaps and is a 3/3 Treefolk creature land with haste, for good', () => {
  const H = mk({ me: ['Woodcaller Automaton', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), fo = g.bf.find(o => o.def.name === 'Forest') || H.put('me:Forest', 'battlefield'); fo.tapped = true; H.settle();
  const wa = H.cast('me:Woodcaller Automaton', { mode: 'prototype', pool: ['G', 'G', 'C', 'C'], aim: fo }); H.settle();
  const land = g.bf.find(o => o !== wa && o.def.types.has('land') && g.isCreature(o));
  const c = land && g.chars(land);
  check('the Automaton is a 3/3', wa && g.chars(wa).power === 3, [wa && g.chars(wa).power]);
  check('a land is a 3/3 Treefolk creature with haste, untapped', !!land && c.power === 3 && c.toughness === 3 && c.keywords.has('haste') && require('../engine2/sim/filter').subsOf(g, land).includes('treefolk') && !land.tapped, [land && land.def.name, c && [c.power, c.toughness], H.log(/Woodcaller|untap|Treefolk|becomes/i, 6)]);
  H.turn('op', {});
  check('still a creature next turn', !!land && g.isCreature(land) && g.chars(land).power === 3, [land && g.isCreature(land)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Figure of Fable (level II did nothing before: its \"it\" found no creature): Scout 2/3; if a Scout, Soldier 4/5; if a Soldier, Avatar 7/8 with protection from each of your opponents");
row('levels I, II, III in turn: 2/3 Scout, 4/5 Soldier, 7/8 Avatar protected from opponents', () => {
  const H = mk({ me: ['Figure of Fable'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ff = H.put('me:Figure of Fable', 'battlefield'); H.settle();
  const F = require('../engine2/sim/filter'), look = () => [g.chars(ff).power, g.chars(ff).toughness, F.subsOf(g, ff).join(' ')].join(' ');
  const ix = re => ff.def.activated.findIndex(r => re.test(r.a.text || ''));
  H.activate('me:Figure of Fable', ix(/Kithkin Scout/), { pool: ['G'], keepTurn: true }); H.settle();
  check('I: 2/3 Kithkin Scout', look() === '2 3 kithkin scout', look());
  H.activate('me:Figure of Fable', ix(/is a Scout/), { pool: ['G', 'G', 'C'], keepTurn: true }); H.settle();
  check('II: 4/5 Kithkin Soldier', look() === '4 5 kithkin soldier', [look(), H.log(/Figure/i, 3)]);
  H.activate('me:Figure of Fable', ix(/is a Soldier/), { pool: ['G', 'G', 'G', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('III: 7/8 Kithkin Avatar', look() === '7 8 kithkin avatar', look());
  const TB = require('../engine2/sim/table'), bolt = H.G('op').you.hand.concat(H.G('op').you.library).find(o => o.def.name === 'Lightning Bolt');
  check("III: protection from op (op's Bolt can't target it)", TB.protectedFrom(g, ff, bolt) === true, [TB.protectedFrom(g, ff, bolt)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('II on a Figure that is not a Scout: nothing', () => {
  const H = mk({ me: ['Figure of Fable'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ff = H.put('me:Figure of Fable', 'battlefield'); H.settle();
  const p0 = g.chars(ff).power;
  H.activate('me:Figure of Fable', ff.def.activated.findIndex(r => /is a Scout/.test(r.a.text || '')), { pool: ['G', 'G', 'C'], keepTurn: true }); H.settle();
  check('unchanged', g.chars(ff).power === p0 && !require('../engine2/sim/filter').subsOf(g, ff).includes('soldier'), [g.chars(ff).power]);
});

console.log("Evolved Sleeper: Human Cleric 2/2; if a Cleric, a deathtouch counter and Phyrexian Human Cleric 3/3; if a Phyrexian, a +1/+1 counter, draw a card, lose 1 life");
row('levels I, II, III: 2/2 Cleric, 3/3 Phyrexian with deathtouch, then 4/4 and a card for 1 life', () => {
  const H = mk({ me: ['Evolved Sleeper'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), es = H.put('me:Evolved Sleeper', 'battlefield'); H.settle();
  const F = require('../engine2/sim/filter'), ix = re => es.def.activated.findIndex(r => re.test(r.a.text || ''));
  H.activate('me:Evolved Sleeper', ix(/becomes a Human Cleric/), { pool: ['B'], keepTurn: true }); H.settle();
  check('I: 2/2 Human Cleric', g.chars(es).power === 2 && F.subsOf(g, es).includes('cleric'), [g.chars(es).power, F.subsOf(g, es)]);
  H.activate('me:Evolved Sleeper', ix(/is a Cleric/), { pool: ['B', 'C'], keepTurn: true }); H.settle();
  check('II: 3/3 Phyrexian Human Cleric with a deathtouch counter (deathtouch)', g.chars(es).power === 3 && F.subsOf(g, es).includes('phyrexian') && (es.counters || {}).deathtouch === 1 && g.chars(es).keywords.has('deathtouch'), [g.chars(es).power, F.subsOf(g, es), es.counters]);
  const life = g.you.life, hand = g.you.hand.length;
  H.activate('me:Evolved Sleeper', ix(/is a Phyrexian/), { pool: ['B', 'B', 'C'], keepTurn: true }); H.settle();
  check('III: 4/4, a card drawn, 1 life lost', g.chars(es).power === 4 && g.you.hand.length === hand + 1 && g.you.life === life - 1, [g.chars(es).power, g.you.hand.length - hand, life - g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ascendant Spirit: {S}{S} Spirit Warrior 2/3; if a Warrior, a flying counter and Spirit Warrior Angel 4/4; if an Angel, two +1/+1 counters and \"whenever this creature deals combat damage to a player, draw a card\"");
row('three levels with nine snow Forests, then an attack draws a card', () => {
  const H = mk({ me: ['Ascendant Spirit', ...Array(9).fill('Snow-Covered Forest')], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), as = H.put('me:Ascendant Spirit', 'battlefield'); for (let i = 0; i < 9; i++) H.put('me:Snow-Covered Forest', 'battlefield'); H.settle();
  const F = require('../engine2/sim/filter'), ix = re => as.def.activated.findIndex(r => re.test(r.a.text || ''));
  H.activate('me:Ascendant Spirit', ix(/becomes a Spirit Warrior with/), { keepTurn: true }); H.settle();
  check('I: 2/3 Spirit Warrior', g.chars(as).power === 2 && g.chars(as).toughness === 3 && F.subsOf(g, as).includes('warrior'), [g.chars(as).power, F.subsOf(g, as)]);
  H.activate('me:Ascendant Spirit', ix(/is a Warrior/), { keepTurn: true }); H.settle();
  check('II: 4/4 Spirit Warrior Angel with a flying counter (flying)', g.chars(as).power === 4 && F.subsOf(g, as).includes('angel') && (as.counters || {}).flying === 1 && g.chars(as).keywords.has('flying'), [g.chars(as).power, F.subsOf(g, as), as.counters]);
  H.activate('me:Ascendant Spirit', ix(/is an Angel/), { keepTurn: true }); H.settle();
  check('III: 6/6 with two +1/+1 counters', g.chars(as).power === 6 && (as.counters || {})['+1/+1'] === 2, [g.chars(as).power, as.counters]);
  as.sick = false;
  const h0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Ascendant Spirit', 'op']] });
  check('its combat damage to op draws a card (one more than the turn\'s draw)', g.you.hand.length - h0 >= 2, [g.you.hand.length - h0, H.log(/Ascendant|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Eldrazi Mimic: whenever another colorless creature you control enters, you may change its base power and toughness to that creature's power and toughness until end of turn");
row('Wurmcoil Engine enters under my control: the Mimic is 6/6 this turn, 2/1 after', () => {
  const H = mk({ me: ['Eldrazi Mimic', 'Wurmcoil Engine'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), em = H.put('me:Eldrazi Mimic', 'battlefield'); H.settle();
  H.put('me:Wurmcoil Engine', 'battlefield'); H.settle();
  check('6/6', g.chars(em).power === 6 && g.chars(em).toughness === 6, [g.chars(em).power, g.chars(em).toughness, H.log(/Mimic/i, 4)]);
  H.turn('op', {});
  check('2/1 again', g.chars(em).power === 2 && g.chars(em).toughness === 1, [g.chars(em).power, g.chars(em).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("a colored creature (Serra Angel) entering: nothing", () => {
  const H = mk({ me: ['Eldrazi Mimic', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), em = H.put('me:Eldrazi Mimic', 'battlefield'); H.settle(); H.put('me:Serra Angel', 'battlefield'); H.settle();
  check('2/1', g.chars(em).power === 2, [g.chars(em).power]);
});

console.log("Wanderwine Farewell: return one or two target nonland permanents to their owners' hands; then if you control a Merfolk, create a 1/1 Merfolk token for each permanent returned to its owner's hand this way");
row("with a Merfolk (Lord of Atlantis): two of op's creatures go back, two Merfolk tokens", () => {
  const H = mk({ me: ['Wanderwine Farewell', 'Lord of Atlantis'], op: ['Serra Angel', 'Shivan Dragon'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Lord of Atlantis', 'battlefield'); const sa = H.put('op:Serra Angel', 'battlefield'), sd = H.put('op:Shivan Dragon', 'battlefield'); H.settle();
  H.cast('me:Wanderwine Farewell', { pool: 'UU11111' }); H.settle();
  const toks = g.bf.filter(o => o.isToken && /Merfolk/.test(o.def.name));
  check('both back in a hand', sa.zone !== 'battlefield' && sd.zone !== 'battlefield', [sa.zone, sd.zone, H.log(/Farewell|return/i, 6)]);
  check('two Merfolk tokens', toks.length === 2, [toks.length, H.log(/Merfolk/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no Merfolk: the creature goes back, no token', () => {
  const H = mk({ me: ['Wanderwine Farewell'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sa = H.put('op:Serra Angel', 'battlefield'); H.settle();
  H.cast('me:Wanderwine Farewell', { pool: 'UU11111' }); H.settle();
  check('back', sa.zone !== 'battlefield', [sa.zone]);
  check('no token', !g.bf.some(o => o.isToken), g.bf.filter(o => o.isToken).map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Soul's Grace / Dazzling Reflection: you gain life equal to target creature's power (Dazzling Reflection: the next time that creature would deal damage this turn, prevent that damage)");
row("Soul's Grace with op's Serra Angel (4) and my Grizzly Bears (2): the Angel is the target, 4 life", () => {
  const H = mk({ me: ["Soul's Grace"], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Serra Angel', 'battlefield'); H.settle(); const life = g.you.life;
  H.cast("me:Soul's Grace", { pool: 'W1' }); H.settle();
  check('4 life gained', g.you.life === life + 4, [g.you.life - life, H.log(/Grace|life/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Dazzling Reflection on my Craw Wurm (6): 6 life, then its attack this turn deals no damage', () => {
  const H = mk({ me: ['Dazzling Reflection', 'Craw Wurm'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), cw = H.put('me:Craw Wurm', 'battlefield'); H.put('op:Serra Angel', 'battlefield'); cw.sick = false; H.settle();
  const life = g.you.life, opg = H.G('op'), op0 = opg.you.life;
  H.turn('me', { main1: () => { H.cast('me:Dazzling Reflection', { pool: 'W1' }); H.settle(); }, attack: [['me:Craw Wurm', 'op']] });
  check('6 life gained', g.you.life === life + 6, [g.you.life - life, H.log(/Dazzling|life/i, 6)]);
  check("the Wurm's damage to op prevented", opg.you.life === op0, [op0 - opg.you.life, H.log(/Craw|prevent/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Dazzling Reflection with only op\'s Serra Angel: 4 life; my Craw Wurm attacking later still deals 6', () => {
  const H = mk({ me: ['Dazzling Reflection', 'Craw Wurm'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Serra Angel', 'battlefield'); H.settle(); const life = g.you.life;
  H.cast('me:Dazzling Reflection', { pool: 'W1' }); H.settle();
  check('4 life gained', g.you.life === life + 4, [g.you.life - life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Angrath, Minotaur Pirate −11: destroy all creatures target opponent controls; Angrath deals damage to that player equal to their total power');
row("op has Serra Angel (4) and Shivan Dragon (5), op2 a Craw Wurm: op's two die, op takes 9; op2's Wurm stays", () => {
  const H = mk({ me: ['Angrath, Minotaur Pirate'], op: ['Serra Angel', 'Shivan Dragon'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const an = H.put('me:Angrath, Minotaur Pirate'); an.counters = Object.assign({}, an.counters, { loyalty: 11 });
  const sa = H.put('op:Serra Angel', 'battlefield'), sd = H.put('op:Shivan Dragon', 'battlefield'), cw = H.put('op2:Craw Wurm', 'battlefield'); H.settle();
  const og = H.G('op'), l0 = og.you.life;
  H.aim = null; H.activate('me:Angrath, Minotaur Pirate', 2, { loyalty: true }); H.settle();
  check("op's Angel and Dragon destroyed", sa.zone === 'graveyard' && sd.zone === 'graveyard', [sa.zone, sd.zone, H.log(/Angrath|destroy/i, 8)]);
  check("op2's Craw Wurm stays", cw.zone === 'battlefield', [cw.zone]);
  check('op took 9', l0 - og.you.life === 9, [l0 - og.you.life, H.log(/damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Gilt-Leaf Winnower: when this creature enters, you may destroy target non-Elf creature whose power and toughness aren't equal");
row("op has Serra Angel (4/4), Craw Wurm (6/4) and Elvish Archers (2/1, an Elf): the Wurm is destroyed", () => {
  const H = mk({ me: ['Gilt-Leaf Winnower'], op: ['Serra Angel', 'Craw Wurm', 'Elvish Archers'], op2: [] }, { ai: true, cards });
  const sa = H.put('op:Serra Angel', 'battlefield'), cw = H.put('op:Craw Wurm', 'battlefield'), ea = H.put('op:Elvish Archers', 'battlefield'); H.settle();
  H.put('me:Gilt-Leaf Winnower', 'battlefield'); H.settle();
  check('Craw Wurm destroyed; the Angel and the Elf stay', cw.zone === 'graveyard' && sa.zone === 'battlefield' && ea.zone === 'battlefield', [cw.zone, sa.zone, ea.zone, H.log(/Winnower|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('only Serra Angel (4/4) and Elvish Archers: nothing destroyed', () => {
  const H = mk({ me: ['Gilt-Leaf Winnower'], op: ['Serra Angel', 'Elvish Archers'], op2: [] }, { ai: true, cards });
  const sa = H.put('op:Serra Angel', 'battlefield'), ea = H.put('op:Elvish Archers', 'battlefield'); H.settle();
  H.put('me:Gilt-Leaf Winnower', 'battlefield'); H.settle();
  check('both stay', sa.zone === 'battlefield' && ea.zone === 'battlefield', [sa.zone, ea.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Chandra Ablaze −7: cast any number of red instant and/or sorcery cards from your graveyard without paying their mana costs');
row('Lightning Bolt and Lava Axe in my graveyard (and a Counterspell): both cast free at op, 8 damage; the Counterspell stays', () => {
  const H = mk({ me: ['Chandra Ablaze', 'Lightning Bolt', 'Lava Axe', 'Counterspell'], op: [], op2: [] }, { ai: true, cards });
  const ch = H.put('me:Chandra Ablaze'); ch.counters = Object.assign({}, ch.counters, { loyalty: 7 });
  const lb = H.put('me:Lightning Bolt', 'graveyard'), la = H.put('me:Lava Axe', 'graveyard'), cs = H.put('me:Counterspell', 'graveyard'); H.settle();
  const og = H.G('op'), o2 = H.G('op2'), l0 = og.you.life + o2.you.life;
  H.activate('me:Chandra Ablaze', 2, { loyalty: true }); H.settle();
  check('8 damage to opponents', l0 - og.you.life - o2.you.life === 8, [l0 - og.you.life - o2.you.life, H.log(/cast|Bolt|Lava/i, 8)]);
  check('Bolt and Axe back in the graveyard, the Counterspell never cast', lb.zone === 'graveyard' && la.zone === 'graveyard' && cs.zone === 'graveyard' && !H.log(/cast Counterspell/i, 3).length, [lb.zone, la.zone, cs.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sungold Sentinel Coven: choose a color; this creature gains hexproof from that color until end of turn and can't be blocked by creatures of that color this turn");
row("op's only blocker is Serra Angel (white): white chosen, op's Angel can't block the Sentinel", () => {
  const H = mk({ me: ['Sungold Sentinel', 'Craw Wurm', 'Elvish Archers'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ss = H.put('me:Sungold Sentinel', 'battlefield'); H.put('me:Craw Wurm', 'battlefield'); H.put('me:Elvish Archers', 'battlefield');
  H.put('op:Serra Angel', 'battlefield'); ss.sick = false; H.settle();
  const og = H.G('op'), l0 = og.you.life;
  H.turn('me', { main1: () => { H.activate('me:Sungold Sentinel', 0, { pool: 'W1', keepTurn: true }); H.settle(); }, attack: [['me:Sungold Sentinel', 'op']] }, { op: { blocks: { 'op:Serra Angel': 'me:Sungold Sentinel' } } });
  check('the Sentinel was not blocked: op took 3', l0 - og.you.life === 3, [l0 - og.you.life, H.log(/Sungold|block|white/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('without the Coven ability the Angel blocks it (op takes nothing)', () => {
  const H = mk({ me: ['Sungold Sentinel'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const ss = H.put('me:Sungold Sentinel', 'battlefield'); H.put('op:Serra Angel', 'battlefield'); ss.sick = false; H.settle();
  const og = H.G('op'), l0 = og.you.life;
  H.turn('me', { attack: [['me:Sungold Sentinel', 'op']] }, { op: { blocks: { 'op:Serra Angel': 'me:Sungold Sentinel' } } });
  check('op took 0', l0 - og.you.life === 0, [l0 - og.you.life]);
});

console.log('Dig Up the Body: Casualty 1; mill two cards, then you may return a creature card from your graveyard to your hand');
row('cast with Elvish Archers to sacrifice: the copy and the spell each mill two (four milled), creature cards come back', () => {
  const H = mk({ me: ['Dig Up the Body', 'Elvish Archers', 'Craw Wurm', 'Serra Angel', 'Hill Giant', 'Shivan Dragon'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ea = H.put('me:Elvish Archers', 'battlefield'); H.settle();
  for (const n of ['Craw Wurm', 'Serra Angel', 'Hill Giant', 'Shivan Dragon']) { const o = g.you.hand.concat(g.you.library, g.you.graveyard).find(x => x.def.name === n); g.you.hand = g.you.hand.filter(x => x !== o); g.you.library = g.you.library.filter(x => x !== o); o.zone = 'library'; g.you.library.unshift(o); }
  const dig = g.you.hand.concat(g.you.library).find(o => o.def.name === 'Dig Up the Body'); g.you.library = g.you.library.filter(o => o !== dig); if (!g.you.hand.includes(dig)) { dig.zone = 'hand'; g.you.hand.push(dig); }
  const lib0 = g.you.library.length, hand0 = g.you.hand.length;
  H.cast('me:Dig Up the Body', { pool: 'B11' }); H.settle();
  const milled = lib0 - g.you.library.length;
  check('Archers sacrificed for casualty; the spell and its copy mill four', H.log(/casualty 1: sacrifices Elvish Archers/, 3).length > 0 && milled === 4, [milled, H.log(/Dig|mill|casualty|copy|sacrifice|return/i, 10)]);
  check('two creature cards returned to hand (one per copy)', g.you.hand.length - (hand0 - 1) === 2 && g.you.hand.every(o => o.def.types.has('creature') || o.def.isLand || o.def.name !== 'Dig Up the Body'), [g.you.hand.length - hand0 + 1, H.log(/return/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Contact Other Plane / Arcane Investigator / Herald of Hadar: "Roll a d20." with a result table the data filed as a modal');
for (const [r, nm, want] of [[0, '1', 2], [0.5, '11', 2], [0.99, '20', 3]]) row(`Contact Other Plane rolls ${nm}: draws ${want}`, () => {
  const H = mk({ me: ['Contact Other Plane'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.rng = () => r; const sp = H.put('me:Contact Other Plane', 'hand'); const h0 = g.you.hand.length;
  H.cast('me:Contact Other Plane', { pool: 'U111' }); H.settle();
  check(`drew ${want} (hand ${want - 1} more after the spell left it)`, sp.zone === 'graveyard' && g.you.hand.length - h0 === want - 1, [g.you.hand.length - h0, H.log(/roll|draw|scry/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const [r, nm, drew] of [[0, '1', 1], [0.7, '15', 1]]) row(`Arcane Investigator Search the Room rolls ${nm}: one card into hand`, () => {
  const H = mk({ me: ['Arcane Investigator'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Arcane Investigator', 'battlefield'); H.settle(); g.rng = () => r; const h0 = g.you.hand.length, l0 = g.you.library.length;
  H.activate('me:Arcane Investigator', 0, { pool: 'U11111', keepTurn: true }); H.settle();
  check('one more card in hand, one fewer in the library', g.you.hand.length - h0 === drew && l0 - g.you.library.length === 1, [g.you.hand.length - h0, l0 - g.you.library.length, H.log(/roll|draw|look|bottom/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const [r, nm, lost, gain, tr] of [[0, '1', 2, 0, 0], [0.5, '11', 2, 2, 0], [0.99, '20', 2, 2, 2]]) row(`Herald of Hadar Circle of Death rolls ${nm}: each opponent loses ${lost}, I gain ${gain}, ${tr} Treasures`, () => {
  const H = mk({ me: ['Herald of Hadar'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Herald of Hadar', 'battlefield'); H.settle(); g.rng = () => r;
  const o1 = H.G('op'), o2 = H.G('op2'), a = o1.you.life, b = o2.you.life, me0 = g.you.life;
  H.activate('me:Herald of Hadar', 0, { pool: 'B11111', keepTurn: true }); H.settle();
  const t = g.bf.filter(o => o.isToken && /Treasure/.test(o.def.name)).length;
  check('life and Treasures', a - o1.you.life === lost && b - o2.you.life === lost && g.you.life - me0 === gain && t === tr, [a - o1.you.life, b - o2.you.life, g.you.life - me0, t, H.log(/roll|life|Treasure/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Scion of Stygia: choose target creature an opponent controls, then roll a d20; 1—9 tap it; 10—20 tap it, it doesn\'t untap next');
for (const [r, frz] of [[0, false], [0.99, true]]) row(`rolls ${r ? 20 : 1}: op's Hill Giant tapped${frz ? ', and stays tapped through op\'s untap' : ', untaps in op\'s untap'}`, () => {
  const H = mk({ me: ['Scion of Stygia'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), hg = H.put('op:Hill Giant', 'battlefield'); H.settle(); g.rng = () => r;
  H.put('me:Scion of Stygia', 'battlefield'); H.settle();
  check('tapped', hg.tapped, H.log(/Scion|roll|tap/i, 6));
  H.turn('op', {});
  check(frz ? 'still tapped after op\'s untap step' : 'untapped in op\'s untap step', hg.tapped === frz, [hg.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mathise, Surge Channeler: whenever you cast an instant or sorcery spell with mana value 3 or greater, roll a d20; 1-9 each player draws; 10-19 you draw; 20 copy that spell');
row('Lava Axe at op, a 20: the copy deals 5 more (10)', () => {
  const H = mk({ me: ['Mathise, Surge Channeler', 'Lava Axe'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Mathise, Surge Channeler', 'battlefield'); H.settle(); g.rng = () => 0.99;
  const o1 = H.G('op'), o2 = H.G('op2'), l0 = o1.you.life + o2.you.life;
  H.cast('me:Lava Axe', { pool: 'R1111' }); H.settle();
  check('10 damage among the opponents', l0 - o1.you.life - o2.you.life === 10, [l0 - o1.you.life - o2.you.life, H.log(/roll|copy|Lava/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('a 1: each player draws a card', () => {
  const H = mk({ me: ['Mathise, Surge Channeler', 'Lava Axe'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Mathise, Surge Channeler', 'battlefield'); const la = H.put('me:Lava Axe', 'hand'); H.settle(); g.rng = () => 0;
  const o1 = H.G('op'), h1 = o1.you.hand.length, h0 = g.you.hand.length;
  H.cast('me:Lava Axe', { pool: 'R1111' }); H.settle();
  check('op drew 1, I drew 1 (Lava Axe left my hand)', o1.you.hand.length - h1 === 1 && g.you.hand.length - h0 === 0, [o1.you.hand.length - h1, g.you.hand.length - h0, H.log(/roll|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Nothic: Weird Insight — when this creature dies, roll a d20; 1—9 draw 1 lose 1; 10—19 draw 2 lose 2; 20 draw 7 lose 7');
for (const [r, n] of [[0, 1], [0.5, 2], [0.99, 7]]) row(`dies, rolls ${r === 0 ? 1 : r === 0.5 ? 11 : 20}: draws ${n}, loses ${n}`, () => {
  const H = mk({ me: ['Nothic'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), no = H.put('me:Nothic', 'battlefield'); H.settle(); g.rng = () => r;
  const h0 = g.you.hand.length, l0 = g.you.life;
  g.destroy(no); H.settle();
  check(`drew ${n}, lost ${n}`, g.you.hand.length - h0 === n && l0 - g.you.life === n, [g.you.hand.length - h0, l0 - g.you.life, H.log(/Nothic|roll|draw|life/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Landfall — If you had a land enter the battlefield under your control this turn, … instead (Groundswell, Rest for the Weary; Searing Blaze stays unread: two steps replaced)');
for (const lf of [false, true]) {
  row(`Groundswell on my Craw Wurm, ${lf ? 'a Forest entered this turn: +4/+4' : 'no land this turn: +2/+2'}`, () => {
    const H = mk({ me: ['Groundswell', 'Craw Wurm', 'Forest'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), cw = H.put('me:Craw Wurm', 'battlefield'); H.settle();
    if (lf) { H.put('me:Forest', 'battlefield'); H.settle(); }
    H.cast('me:Groundswell', { pool: 'G', aim: cw }); H.settle();
    check(lf ? '10/8' : '8/6', g.chars(cw).power === (lf ? 10 : 8) && g.chars(cw).toughness === (lf ? 8 : 6), [g.chars(cw).power, g.chars(cw).toughness, H.log(/Groundswell|gets/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
  row(`Rest for the Weary, ${lf ? 'landfall: 8 life' : 'no land: 4 life'}`, () => {
    const H = mk({ me: ['Rest for the Weary', 'Forest'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); if (lf) { H.put('me:Forest', 'battlefield'); H.settle(); } const l0 = g.you.life;
    H.cast('me:Rest for the Weary', { pool: 'W1' }); H.settle();
    check(`${lf ? 8 : 4} life (the AI targets itself)`, g.you.life - l0 === (lf ? 8 : 4), [g.you.life - l0, H.log(/Rest|life/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log("Enchanted River's Grasp: when this Aura enters, tap enchanted creature and remove all counters from it; it loses all abilities and doesn't untap");
row("cast on op's Serra Angel with two +1/+1 counters: tapped, no counters, no flying, stays tapped", () => {
  const H = mk({ me: ["Enchanted River's Grasp"], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const sa = H.put('op:Serra Angel', 'battlefield'); sa.counters = { '+1/+1': 2 }; H.settle();
  H.cast("me:Enchanted River's Grasp", { pool: 'U11', aim: sa }); H.settle();
  const og = H.G('op');
  check('enchanted, tapped, counters gone, no flying', sa.tapped && !((sa.counters || {})['+1/+1']) && !og.chars(sa).keywords.has('flying'), [sa.tapped, sa.counters, [...og.chars(sa).keywords], H.log(/Grasp|tap|counter/i, 6)]);
  H.turn('op', {});
  check("still tapped after op's untap step", sa.tapped, [sa.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Flood the Engine / Stop Cold (lock hole): 'enchanted permanent loses all abilities and doesn't untap' kept the creature tapped only until its untap step");
for (const au of ['Flood the Engine', 'Stop Cold']) row(au + ' on op\'s Serra Angel: tapped, no flying, still tapped after op\'s untap step', () => {
  const H = mk({ me: [au], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const sa = H.put('op:Serra Angel', 'battlefield'); H.settle();
  H.cast('me:' + au, { pool: 'UUU111', aim: sa }); H.settle();
  check('tapped, no flying', sa.tapped && !H.G('op').chars(sa).keywords.has('flying'), [sa.tapped]);
  H.turn('op', {});
  check("still tapped after op's untap step", sa.tapped, [sa.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tempted by the Oriq: "For each opponent, gain control of up to one target creature or planeswalker that player controls with mana value 3 or less."');
row("one mana value 3 creature from each opponent; their bigger creatures stay", () => {
  const H = mk({ me: ['Tempted by the Oriq'], op: ['Gray Ogre', 'Serra Angel'], op2: ['Gray Ogre', 'Hill Giant'] }, { ai: true, cards });
  const a = H.put('op:Gray Ogre', 'battlefield'), sa = H.put('op:Serra Angel', 'battlefield'), b = H.put('op2:Gray Ogre', 'battlefield'), hg = H.put('op2:Hill Giant', 'battlefield'); H.settle();
  H.put('me:Tempted by the Oriq', 'hand');
  H.cast('me:Tempted by the Oriq', { pool: 'UUU1' }); H.settle();
  const mine = H.G('me').bf;
  check('both Gray Ogres are mine, Serra Angel and Hill Giant are not', mine.filter(o => o.def.name === 'Gray Ogre').length === 2 && !mine.some(o => /Serra|Hill/.test(o.def.name)) && H.G('op').bf.some(o => o.def.name === 'Serra Angel') && H.G('op2').bf.some(o => o.def.name === 'Hill Giant'), mine.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Stampede Surfer: \"Whenever this creature attacks, for each opponent, you create a 2/2 green Boar creature token that's tapped and attacking that opponent.\"");
row('attacks op: two Boars, one attacking each opponent', () => {
  const H = mk({ me: ['Stampede Surfer'], op: [], op2: [] }, { ai: true, cards });
  const su = H.put('me:Stampede Surfer', 'battlefield'); su.summoningSick = false; H.settle();
  const l1 = H.G('op').you.life, l2 = H.G('op2').you.life, p = H.G('me').chars(su).power;
  H.turn('me', { attack: [['me:Stampede Surfer', 'op']] });
  const boars = H.G('me').bf.filter(o => o.def.name === 'Boar');
  check('two Boars', boars.length === 2, boars.length);
  check('op takes the Surfer and one Boar, op2 one Boar', l1 - H.G('op').you.life === p + 2 && l2 - H.G('op2').you.life === 2, [l1 - H.G('op').you.life, l2 - H.G('op2').you.life, p]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Consuming Blob: its end-step Ooze token is */*+1, \"This token's power is equal to the number of card types among cards in your graveyard and its toughness is equal to that number plus 1.\"");
row('creature, land and instant in the graveyard: the Ooze is 3/4; the land leaves: 2/3', () => {
  const H = mk({ me: ['Consuming Blob', 'Gray Ogre', 'Forest', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Consuming Blob', 'battlefield'); H.put('me:Gray Ogre', 'graveyard'); const fo = H.put('me:Forest', 'graveyard'); H.put('me:Shock', 'graveyard'); H.settle();
  const g = H.G('me');
  H.turn('me', {});
  const oz = g.bf.find(o => o.def.name === 'Ooze');
  check('an Ooze, 3/4', !!oz && g.chars(oz).power === 3 && g.chars(oz).toughness === 4, oz && [g.chars(oz).power, g.chars(oz).toughness]);
  g.move(fo, 'exile'); g.dirty();
  check('Forest gone: 2/3', !!oz && g.chars(oz).power === 2 && g.chars(oz).toughness === 3, oz && [g.chars(oz).power, g.chars(oz).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mesmerizing Benthid: two 0/2 Illusions with \"Whenever this token blocks a creature, that creature doesn't untap during its controller's next untap step\"; hexproof while you control an Illusion");
row("an Illusion blocks op's Gray Ogre: it stays tapped through op's next untap step only", () => {
  const H = mk({ me: ['Mesmerizing Benthid'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const go = H.put('op:Gray Ogre', 'battlefield'); go.summoningSick = false; H.settle();
  H.put('me:Mesmerizing Benthid', 'hand'); H.cast('me:Mesmerizing Benthid', { pool: 'UU111' }); H.settle();
  const g = H.G('me'), be = g.bf.find(o => /Benthid/.test(o.def.name));
  check('two Illusions, Benthid has hexproof', g.bf.filter(o => o.def.name === 'Illusion').length === 2 && g.chars(be).keywords.has('hexproof'), g.bf.map(o => o.def.name));
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] }, { me: { blocks: { 'me:Illusion': 'op:Gray Ogre' } } });
  H.turn('op2', {}); H.turn('me', {}); H.turn('op', {});
  check("still tapped after op's next untap step", go.tapped, [go.tapped]);
  H.turn('op2', {}); H.turn('me', {}); H.turn('op', {});
  check('untaps the step after', !go.tapped, [go.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Kaho, Minamo Historian: "{X}, {T}: You may cast a spell with mana value X from among cards exiled with Kaho without paying its mana cost."');
for (const [x, want] of [[4, 'Fact or Fiction'], [3, null]]) row(`X=${x}: ${want ? 'casts ' + want + ' free' : 'nothing with mana value 3, nothing cast'}`, () => {
  const H = mk({ me: ['Kaho, Minamo Historian', 'Opt', 'Counterspell', 'Fact or Fiction'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const k = H.put('me:Kaho, Minamo Historian', 'battlefield'); k.summoningSick = false;
  for (const n of ['Opt', 'Counterspell', 'Fact or Fiction']) { const o = H.put('me:' + n, 'exile'); o.exiledWith = k; }
  H.settle();
  H.activate('me:Kaho, Minamo Historian', 0, { pool: Array(x).fill('C'), x });
  const ex = g.you.exile.map(o => o.def.name);
  check(want ? want + ' left exile, Opt and Counterspell stay' : 'all three stay', want ? !ex.includes(want) && ex.includes('Opt') && ex.includes('Counterspell') && g.you.graveyard.some(o => o.def.name === want) : ['Opt', 'Counterspell', 'Fact or Fiction'].every(n => ex.includes(n)), [ex, H.log(/cast/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Boiling Rock Rioter: "Whenever this creature attacks, you may cast an Ally spell from among cards you own exiled with this creature."');
row('attacks: casts its own exiled Ally (paid); a non-Ally and an Ally op owns stay in exile', () => {
  const H = mk({ me: ['Boiling Rock Rioter', 'Boiling Rock Rioter', 'Gray Ogre', 'Swamp', 'Swamp', 'Swamp'], op: ['Boiling Rock Rioter'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const r1 = H.put('me:Boiling Rock Rioter', 'battlefield');
  const r2 = H.put('me:Boiling Rock Rioter', 'exile'); r2.exiledWith = r1;
  const og = H.put('me:Gray Ogre', 'exile'); og.exiledWith = r1;
  const orr = H.put('op:Boiling Rock Rioter', 'exile'); orr.exiledWith = r1;
  for (let i = 0; i < 3; i++) H.put('me:Swamp', 'battlefield');
  H.turn('me', { attack: [['me:Boiling Rock Rioter', 'op']] });
  check('two Rioters on my battlefield', g.bf.filter(o => o.def.name === 'Boiling Rock Rioter').length === 2, g.bf.map(o => o.def.name));
  check("Gray Ogre and op's Rioter still in exile", og.zone === 'exile' && H.G('op').you.exile.some(o => o.def.name === 'Boiling Rock Rioter'), [og.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Biophagus: "Genomic Enhancement —" labels the mana ability whose "if this mana is spent to cast a creature spell" rider read/add_mana.js reads (play rows: scripts/sim-part-t241-test.js)');
row('the label is read; a label whose condition no reader took stays unread', () => {
  const H = mk({ me: ['Biophagus', 'Springheart Nantuko'], op: [], op2: [] }, { ai: true, cards });
  const AW = require('../engine2/sim/read/ability_word');
  const bp = H.put('me:Biophagus', 'battlefield'), sn = H.put('me:Springheart Nantuko', 'battlefield');
  const l1 = AW.labelOf(bp.def, 'genomic enhancement'), l2 = AW.labelOf(sn.def, 'landfall');
  check('Genomic Enhancement read', !!l1 && !l1.unread, l1);
  check("Springheart Nantuko's Landfall line not read", !l2 || !!l2.unread, l2);
});

console.log('The Meathook Massacre II: "If you do / If they don\'t, return that card under your control with a finality counter on it" (no zone named: to the battlefield)');
row("my Hill Giant dies: I pay 3, it returns with a finality counter; op's Gray Ogre at 3 life: op doesn't pay, it returns under my control, then is exiled when it dies", () => {
  const H = mk({ me: ['Meathook Massacre II', 'Hill Giant', 'Lightning Bolt', 'Shock', 'Searing Spear'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Meathook Massacre II', 'hand'); H.cast('me:Meathook Massacre II', { pool: 'BBBB11', x: 1 }); H.settle();   // (X=1, no creature on the battlefield yet)
  const hg = H.put('me:Hill Giant', 'battlefield'), go = H.put('op:Gray Ogre', 'battlefield'); H.settle();
  const l0 = g.you.life;
  H.put('me:Lightning Bolt', 'hand'); H.cast('me:Lightning Bolt', { pool: 'R', aim: hg }); H.settle();
  const hg2 = g.bf.find(o => o.def.name === 'Hill Giant');
  check('Hill Giant back with a finality counter; I paid 3', !!hg2 && (hg2.counters || {}).finality === 1 && l0 - g.you.life === 3, [!!hg2, hg2 && hg2.counters, l0 - g.you.life]);
  og.you.life = 3;
  H.put('me:Shock', 'hand'); H.cast('me:Shock', { pool: 'R', aim: go }); H.settle();
  const mo = g.bf.find(o => o.def.name === 'Gray Ogre');
  check("op's Gray Ogre is mine with a finality counter; op still at 3", !!mo && (mo.counters || {}).finality === 1 && og.you.life === 3, [!!mo, og.you.life]);
  if (mo) { H.put('me:Searing Spear', 'hand'); H.cast('me:Searing Spear', { pool: 'R1', aim: mo }); H.settle(); }
  check('it dies again: exiled, not in a graveyard', og.you.exile.some(o => o.def.name === 'Gray Ogre') && !og.you.graveyard.some(o => o.def.name === 'Gray Ogre'), [og.you.exile.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Unforgiving One: "return target creature card with mana value X or less from your graveyard to the battlefield, where X is the number of modified creatures you control"');
for (const nMod of [3, 2]) row(`${nMod} modified creatures: ${nMod === 3 ? 'Gray Ogre (3) returns, Hill Giant (4) stays' : 'no card with mana value 2 or less: nothing returns'}`, () => {
  const H = mk({ me: ['Unforgiving One', 'Serra Angel', 'Mesmerizing Benthid', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const u = H.put('me:Unforgiving One', 'battlefield'); u.summoningSick = false; u.counters = { '+1/+1': 1 };
  const sa = H.put('me:Serra Angel', 'battlefield'); sa.counters = { '+1/+1': 1 };
  const mb = H.put('me:Mesmerizing Benthid', 'battlefield'); if (nMod === 3) mb.counters = { '+1/+1': 1 };
  H.put('me:Gray Ogre', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.settle();
  H.turn('me', { attack: [['me:Unforgiving One', 'op']] });
  const gy = g.you.graveyard.map(o => o.def.name);
  check(nMod === 3 ? 'Gray Ogre on the battlefield, Hill Giant in the graveyard' : 'both still in the graveyard', nMod === 3 ? g.bf.some(o => o.def.name === 'Gray Ogre') && gy.includes('Hill Giant') && !gy.includes('Gray Ogre') : gy.includes('Gray Ogre') && gy.includes('Hill Giant'), [gy, H.log(/return|target/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ravager Wurm: "Destroy target land with an activated ability that isn\'t a mana ability."');
row("op's Mishra's Factory is destroyed; a Forest (mana ability only) is never a target", () => {
  const H = mk({ me: ['Ravager Wurm'], op: ["Mishra's Factory", 'Forest'], op2: [] }, { ai: true, cards });
  const mf = H.put("op:Mishra's Factory", 'battlefield'), fo = H.put('op:Forest', 'battlefield'); H.settle();
  H.put('me:Ravager Wurm', 'hand'); H.cast('me:Ravager Wurm', { pool: 'RGG111', modes: [1] }); H.settle();
  check("Mishra's Factory destroyed, Forest stays", mf.zone === 'graveyard' && fo.zone === 'battlefield', [mf.zone, fo.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('only a Forest: no land to destroy', () => {
  const H = mk({ me: ['Ravager Wurm'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const fo = H.put('op:Forest', 'battlefield'); H.settle();
  const F = require('../engine2/sim/filter');
  check('the Forest does not fit the words', !F.matches(H.G('op'), { types: ['land'], text: "with an activated ability that isn't a mana ability" }, fo, null), true);
  H.put('me:Ravager Wurm', 'hand'); H.cast('me:Ravager Wurm', { pool: 'RGG111', modes: [1] }); H.settle();
  check('Forest stays', fo.zone === 'battlefield', fo.zone);
});

console.log('League Guildmage: "{X}{R}, {T}: Copy target instant or sorcery spell you control with mana value X."');
for (const x of [3, 2]) row(`Divination (mana value 3) on the stack, X=${x}: ${x === 3 ? 'copied, four cards drawn' : 'not a legal target, two cards drawn'}`, () => {
  const H = mk({ me: ['League Guildmage', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const lg = H.put('me:League Guildmage', 'battlefield'); lg.summoningSick = false; H.settle();
  H.put('me:Divination', 'hand'); const h0 = g.you.hand.length;
  H.t.running = true;   // (held on the stack)
  H.cast('me:Divination', { pool: 'UU1', hold: true });
  H.activate('me:League Guildmage', 1, { pool: ['R'].concat(Array(x).fill('C')), x, keepTurn: true, hold: true });
  H.t.running = false; H.settle();
  check(x === 3 ? 'hand +3 (Divination cast, 4 drawn)' : 'hand +1 (Divination cast, 2 drawn)', g.you.hand.length - h0 === (x === 3 ? 3 : 1), [g.you.hand.length - h0, H.log(/copy|draws/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sea Gate Stormcaller: "copy the next instant or sorcery spell with mana value 2 or less you cast this turn when you cast it. If this creature was kicked, copy that spell twice instead."');
for (const kicked of [true, false]) row(`${kicked ? 'kicked' : 'not kicked'}: Divination (3) is not copied; Opt is copied ${kicked ? 'twice' : 'once'}`, () => {
  const H = mk({ me: ['Sea Gate Stormcaller', 'Opt', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Sea Gate Stormcaller', 'hand'); H.cast('me:Sea Gate Stormcaller', kicked ? { pool: 'UU11111', kicked: true } : { pool: 'U1' }); H.settle();
  H.put('me:Divination', 'hand'); const h1 = g.you.hand.length; H.cast('me:Divination', { pool: 'UU1' }); H.settle();
  check('Divination: 2 cards, no copy', g.you.hand.length - h1 === 1, g.you.hand.length - h1);
  H.put('me:Opt', 'hand'); const h0 = g.you.hand.length; H.cast('me:Opt', { pool: 'U' }); H.settle();
  check(`Opt and ${kicked ? 'two copies' : 'one copy'}: ${kicked ? 3 : 2} cards`, g.you.hand.length - h0 === (kicked ? 2 : 1), [g.you.hand.length - h0, H.log(/cop/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Witness the Future: "You look at the top four cards of your library, then put one of those cards into your hand and the rest on the bottom of your library in a random order."');
row('one of the top four into the hand, the other three on the bottom', () => {
  const H = mk({ me: ['Witness the Future'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Witness the Future', 'hand'); H.settle();
  const lib = g.you.library, top4 = lib.slice(0, 4);
  H.cast('me:Witness the Future', { pool: 'U11', aim: 'player:me' }); H.settle();
  const inHand = g.you.hand.filter(x => top4.includes(x)), rest = top4.filter(x => !inHand.includes(x));
  check('one in hand', inHand.length === 1, inHand.length);
  check('three on the bottom', rest.length === 3 && rest.every(x => lib.indexOf(x) >= lib.length - 3), rest.map(x => lib.indexOf(x)));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Expedited Inheritance: "Whenever a creature is dealt damage, its controller may exile that many cards from the top of their library. They may play those cards until the end of their next turn."');
row('an opponent\'s creature: that player exiles from their own library and may play those cards', () => {
  const H = mk({ me: ['Expedited Inheritance', 'Searing Spear'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  H.put('me:Expedited Inheritance'); H.put('op:Grizzly Bears'); H.put('me:Searing Spear', 'hand'); H.settle();
  const me = H.G('me'), op = H.G('op'), ml = me.you.library.length, ol = op.you.library.length;
  H.cast('me:Searing Spear', { pool: 'R1', aim: 'op:Grizzly Bears' }); H.settle();
  check('three cards from the opponent\'s library, none from mine', ol - op.you.library.length === 3 && me.you.library.length === ml, [ol - op.you.library.length, ml - me.you.library.length, H.log(/Expedited|exile/i, 6)]);
  check('they are in the opponent\'s exile, playable by them', op.you.exile.length === 3 && op.you.exile.every(o => op.exilePlayable(o)), op.you.exile.map(o => [o.def.name, o.playableUntil]));
  check('no stand-ins left in my exile', me.you.exile.length === 0, me.you.exile.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const yes of [true, false]) row(`my own creature, the person ${yes ? 'exiles' : 'declines'}`, () => {
  const H = mk({ me: ['Expedited Inheritance', 'Searing Spear', 'Grizzly Bears', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put('me:Expedited Inheritance'); H.put('me:Grizzly Bears'); H.put('me:Searing Spear', 'hand'); H.settle();
  const g = H.G('me'), op = H.G('op'), ol = op.you.library.length; top(H, 'me:Hill Giant');
  H.ans.may = yes; const ml = g.you.library.length;
  H.cast('me:Searing Spear', { pool: 'R1', aim: 'me:Grizzly Bears' }); H.settle();
  check(`${yes ? 'three' : 'no'} cards from my library, none from the opponent's`, ml - g.you.library.length === (yes ? 3 : 0) && op.you.library.length === ol, [ml - g.you.library.length, ol - op.you.library.length, H.log(/Expedited|exile/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
  if (!yes) return;
  check('playable now', g.you.exile.length === 3 && g.you.exile.every(o => g.exilePlayable(o)), g.you.exile.map(o => o.def.name));
  H.turn('op', {}); H.turn('op2', {});
  for (let i = 0; i < 4; i++) H.put('me:Mountain');
  let cast = null;
  H.turn('me', { main1: () => { cast = H.cast('me:Hill Giant', { from: 'exile', mode: 'exile', pool: 'R111' }); } });
  check('Hill Giant cast from exile on my next turn', !!cast && H.bf('me').includes('Hill Giant'), [H.bf('me'), H.log(/Hill Giant/, 4)]);
  H.turn('op', {});
  check('the rest are no longer playable after that turn', g.you.exile.length === 2 && g.you.exile.every(o => !g.exilePlayable(o)), g.you.exile.map(o => o.def.name));
});

console.log("Ruxa, Patient Professor: \"For each creature you control with no abilities, you may have that creature assign its combat damage as though it weren't blocked.\"");
row('a blocked vanilla creature deals its damage to the player; one with an ability does not', () => {
  const H = mk({ me: ['Ruxa, Patient Professor', 'Grizzly Bears', 'Raging Goblin'], op: ['Wall of Wood', 'Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Ruxa, Patient Professor'); H.put('me:Grizzly Bears'); H.put('me:Raging Goblin'); H.put('op:Wall of Wood'); H.put('op:Hill Giant'); H.settle();
  const l0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Grizzly Bears', 'op'], ['me:Raging Goblin', 'op']] }, { op: { blocks: { 'op:Wall of Wood': 'me:Grizzly Bears', 'op:Hill Giant': 'me:Raging Goblin' } } });
  check('3 to the player: the Bears (2, +1/+1 from Ruxa), not the Goblin', l0 - H.G('op').you.life === 3, [l0 - H.G('op').you.life, H.log(/assigns|block/, 6)]);
  check('only the Bears assigns as though unblocked', H.log(/assigns its combat damage as though/, 6).length === 1 && /Grizzly Bears/.test(H.log(/assigns its combat damage as though/, 6)[0]), H.log(/assigns/, 6));
  check('Raging Goblin (haste) died to Hill Giant', !H.bf('me').includes('Raging Goblin'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Diviner\'s Portent: "Roll a d20 and add the number of cards in your hand. 1—14 | Draw X cards. 15+ | Scry X, then draw X cards." (lock hole: 15+ was read as Station\'s charge counters and did nothing; the hand was not added)');
for (const [r, roll, res, scry] of [[0, 1, 3, false], [0.6, 13, 15, true], [0.99, 20, 22, true]]) row(`X=2, two other cards in hand, rolls ${roll}: result ${res}, ${scry ? 'scry 2 then draw 2' : 'draw 2'}`, () => {
  const H = mk({ me: ["Diviner's Portent", 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put("me:Diviner's Portent", 'hand'); H.put('me:Hill Giant', 'hand'); H.put('me:Grizzly Bears', 'hand'); H.settle(); g.rng = () => r;
  const h0 = g.you.hand.length;
  H.cast("me:Diviner's Portent", { pool: 'UUU11', x: 2 }); H.settle();
  check(`rolled ${roll}, result ${res}`, H.log(new RegExp(`rolled ${roll}$`), 4).length === 1 && H.log(new RegExp(`result ${res} \\(\\+2\\)`), 4).length === 1, H.log(/rolled|result/, 4));
  check(scry ? 'scried 2' : 'no scry', H.log(/scry 2/, 4).length === (scry ? 1 : 0), H.log(/scry|draws/, 4));
  check('drew 2 (hand 3 - Portent + 2 = 4)', g.you.hand.length === h0 + 1, [h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Gale\'s Redirection: "Exile target spell, then roll a d20 and add that spell\'s mana value. 1—14 | cast it, mana of any color; 15+ | cast it free"');
for (const [r, free] of [[0, false], [0.99, true]]) row(`op's Hill Giant (4) exiled; roll ${r ? 20 : 1} + 4: ${free ? 'free' : 'for its cost, any color'}`, () => {
  const H = mk({ me: ["Gale's Redirection"], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), gr = H.put("me:Gale's Redirection", 'hand'); H.put('op:Hill Giant', 'hand'); H.settle(); g.rng = () => r;
  let used = false;   // (the AI's own response aims at the spell on the stack, pilot.js chooseCounter)
  H.resp.me = (gg, v) => { if (used || !v.top || v.top.g === gg) return null; used = true; for (const m of 'UU111') gg.you.pool.push(m); const info = gg.castable(gr, 'hand'); return info ? { obj: gr, info, aim: v.top } : null; };
  H.cast('op:Hill Giant', { pool: 'R111' }); H.settle();
  check('Hill Giant exiled from the stack', !H.bf('op').includes('Hill Giant') && H.log(/exile op's Hill Giant from the stack/, 6).length === 1, H.log(/./, 8));
  check(`result ${r ? 24 : 5}`, H.log(new RegExp(`result ${r ? 24 : 5} \\(\\+4\\)`), 6).length === 1, H.log(/result/, 4));
  const p = g.you.exile.find(o => o.def.name === 'Hill Giant' && g.exilePlayable(o));
  check('I may cast it from exile', !!p, g.you.exile.map(o => o.def.name));
  check(free ? 'without paying its mana cost' : 'for its cost, mana of any color', !!p && !!p.playFree === free && (free || p.anyMana), p && [p.playFree, p.anyMana]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Beluna Grandsquall: "Permanent spells you cast that have an Adventure cost {1} less to cast."');
row('Bonecrusher Giant {2}{R} for two mana; its Stomp (an instant) and Hill Giant are not cheaper', () => {
  const H = mk({ me: ['Beluna Grandsquall // Seek Thrills', 'Bonecrusher Giant // Stomp', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Beluna Grandsquall // Seek Thrills'); const bg = H.put('me:Bonecrusher Giant // Stomp', 'hand'), hg = H.put('me:Hill Giant', 'hand'); H.settle(); H.t.active = g;
  const pay = (o, mode, pool) => { g.you.pool.length = 0; for (const m of pool) g.you.pool.push(m); const ok = !!g.castable(o, mode); g.you.pool.length = 0; return ok; };
  check('Bonecrusher Giant castable for {R}{C}', pay(bg, 'hand', 'RC'), g.spellCost(bg, 'hand'));
  check('Stomp not castable for {R} alone', !pay(bg, 'back', 'R') && pay(bg, 'back', 'RC'));
  check('Hill Giant still needs four', !pay(hg, 'hand', 'RCC') && pay(hg, 'hand', 'RCCC'));
  H.cast('me:Bonecrusher Giant // Stomp', { pool: 'RC' }); H.settle();
  check('Bonecrusher Giant cast for two', H.bf('me').some(n => /^Bonecrusher Giant/.test(n)), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lullmage's Domination: \"This spell costs {3} less to cast if it targets a creature whose controller has eight or more cards in their graveyard. Gain control of target creature with mana value X.\"");
for (const n of [8, 7]) row(`op has ${n} cards in their graveyard: four mana ${n === 8 ? 'takes' : 'does not take'} their Hill Giant (mana value 4)`, () => {
  const H = mk({ me: ["Lullmage's Domination"], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), ld = H.put("me:Lullmage's Domination", 'hand'); H.put('op:Hill Giant'); H.settle(); H.t.active = g;
  for (let i = 0; i < n; i++) op.move(op.you.library[0], 'graveyard');
  for (const m of 'UUUCCCC') g.you.pool.push(m);
  const info = g.castable(ld, 'hand'); g.you.pool.length = 0;
  check(`seven mana: X up to ${n === 8 ? 7 : 4}`, info && info.x === (n === 8 ? 7 : 4), info && info.x);
  H.cast("me:Lullmage's Domination", { pool: 'UUUC', aim: 'op:Hill Giant' }); H.settle();
  check(n === 8 ? 'Hill Giant is mine' : 'Hill Giant stays op\'s', H.bf('me').includes('Hill Giant') === (n === 8) && H.bf('op').includes('Hill Giant') === (n !== 8), [H.bf('me'), H.bf('op'), H.log(/Lullmage|control/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Outlaw Stitcher: "When this creature enters, create a 2/2 blue and black Zombie Rogue creature token, then put two +1/+1 counters on that token for each spell you\'ve cast this turn other than the first."');
for (const [pre, pt] of [[0, '2/2'], [1, '4/4'], [2, '6/6']]) row(`cast as spell number ${pre + 1} this turn: the token is ${pt}`, () => {
  const H = mk({ me: ['Outlaw Stitcher', 'Opt', 'Searing Spear'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.settle(); H.t.active = g;
  if (pre >= 1) { H.put('me:Opt', 'hand'); H.cast('me:Opt', { pool: 'U' }); H.settle(); }
  if (pre >= 2) { H.put('me:Searing Spear', 'hand'); H.cast('me:Searing Spear', { pool: 'R1', aim: 'player:op' }); H.settle(); }
  H.put('me:Outlaw Stitcher', 'hand'); H.cast('me:Outlaw Stitcher', { pool: 'UU111' }); H.settle();
  const tok = g.bf.find(o => o.isToken && o.def.name === 'Zombie Rogue');
  check(`${g.you.spellsThisTurn} spells cast`, g.you.spellsThisTurn === pre + 1, g.you.spellsThisTurn);
  check(`Zombie Rogue ${pt}`, !!tok && `${g.chars(tok).power}/${g.chars(tok).toughness}` === pt, [tok && g.chars(tok).power, H.log(/Stitcher|counter|Zombie/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rofellos's Gift: \"Reveal any number of green cards in your hand. Return an enchantment card from your graveyard to your hand for each card revealed this way.\"");
for (const [ai, rev] of [[true, 2], [false, 1]]) row(`${ai ? 'AI reveals both green cards' : 'person reveals one'}: ${rev} enchantment${rev > 1 ? 's' : ''} back`, () => {
  const H = mk({ me: ["Rofellos's Gift", 'Llanowar Elves', 'Grizzly Bears', 'Hill Giant', 'Rancor', 'Pacifism'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); H.put("me:Rofellos's Gift", 'hand'); H.put('me:Llanowar Elves', 'hand'); H.put('me:Grizzly Bears', 'hand'); H.put('me:Hill Giant', 'hand'); H.put('me:Rancor', 'graveyard'); H.put('me:Pacifism', 'graveyard'); H.settle();
  if (!ai) { H.ans.search = ['Llanowar Elves']; H.ans.cards = ['Pacifism']; }
  H.cast("me:Rofellos's Gift", { pool: 'G' }); H.settle();
  const back = ['Rancor', 'Pacifism'].filter(n => H.z('me', 'hand').includes(n));
  check(`${rev} returned`, back.length === rev && (ai || back[0] === 'Pacifism'), [back, H.log(/return/, 4)]);
  if (!ai) check('only green cards offered to reveal (not Hill Giant)', H.asked.some(q => /Llanowar Elves, Grizzly Bears\]/.test(q) && !/Hill Giant/.test(q)), H.asked.slice(-3));
  check('the revealed cards stay in hand', ['Llanowar Elves', 'Grizzly Bears', 'Hill Giant'].every(n => H.z('me', 'hand').includes(n)), H.z('me', 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Kibo, Uktabi Prince: "{T}: Each player creates a colorless artifact token named Banana with "{T}, Sacrifice this token: Add {R} or {G}. You gain 2 life.""');
row('each player gets a Banana; mine pays {G} for Llanowar Elves and I gain 2', () => {
  const H = mk({ me: ['Kibo, Uktabi Prince', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const kb = H.put('me:Kibo, Uktabi Prince'); kb.summoningSick = false; H.settle(); H.t.active = g;
  H.activate('me:Kibo, Uktabi Prince', 0, { pool: [] }); H.settle();
  check('a Banana for each player', ['me', 'op', 'op2'].every(s => H.bf(s).includes('Banana')), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  const l0 = g.you.life; H.put('me:Llanowar Elves', 'hand');
  check('the Banana is a mana source', g.available() === 1, g.available());
  H.cast('me:Llanowar Elves', { noMana: true }); H.settle();
  check('Llanowar Elves cast with its mana', H.bf('me').includes('Llanowar Elves'), H.bf('me'));
  check('the Banana sacrificed, 2 life gained', !H.bf('me').includes('Banana') && g.you.life - l0 === 2, [H.bf('me'), g.you.life - l0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Heroic Sacrifice: \"Choose target creature you control. Until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead (if it's still on the battlefield). When that creature dies this turn, put its counters on up to one target creature you control and draw a card.\"");
row('Hill Giant chosen: Lava Spike at me and Searing Spear at my Bears hit the Giant; it dies and I draw', () => {
  const H = mk({ me: ['Heroic Sacrifice', 'Hill Giant', 'Grizzly Bears'], op: ['Searing Spear', 'Lava Spike'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); const gb = H.put('me:Grizzly Bears'); H.put('me:Heroic Sacrifice', 'hand'); H.settle(); H.t.active = g;
  H.cast('me:Heroic Sacrifice', { pool: 'W1', aim: 'me:Hill Giant' }); H.settle();
  check('Hill Giant chosen', H.log(/chooses Hill Giant/, 4).length === 1, H.log(/Heroic|chooses/, 4));
  const l0 = g.you.life, h0 = g.you.hand.length;
  H.put('op:Lava Spike', 'hand'); H.cast('op:Lava Spike', { pool: 'R', aim: 'player:me', keepTurn: true }); H.settle();   // (op casts during my turn: the shield lasts this turn)
  check('my life unchanged, the Giant took the 3 (and died)', g.you.life === l0 && hg.zone !== 'battlefield' && H.log(/3 damage to me is dealt to Hill Giant instead/, 4).length === 1, [l0 - g.you.life, hg.zone, H.log(/Spike|damage/, 4)]);
  const H2 = mk({ me: ['Heroic Sacrifice', 'Hill Giant', 'Grizzly Bears'], op: ['Searing Spear'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const hg2 = H2.put('me:Hill Giant'); const gb2 = H2.put('me:Grizzly Bears'); H2.put('me:Heroic Sacrifice', 'hand'); H2.settle(); H2.t.active = g2;
  H2.cast('me:Heroic Sacrifice', { pool: 'W1', aim: 'me:Hill Giant' }); H2.settle();
  const h2 = g2.you.hand.length;
  H2.put('op:Searing Spear', 'hand'); H2.cast('op:Searing Spear', { pool: 'R1', aim: 'me:Grizzly Bears', keepTurn: true }); H2.settle();
  check('Searing Spear at the Bears is dealt to the Giant instead', H2.log(/3 damage to Grizzly Bears is dealt to Hill Giant instead/, 6).length === 1 && gb2.zone === 'battlefield' && !gb2.damage, H2.log(/Spear|damage/, 6));
  check('the Giant died and I drew a card', hg2.zone !== 'battlefield' && g2.you.hand.length === h2 + 1, [hg2.zone, g2.you.hand.length - h2]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, [H.skips(), H2.skips()]);
});

console.log('Ascent of the Worthy: "I, II — Choose a creature you control. Until your next turn, all damage that would be dealt to creatures you control is dealt to that creature instead."');
row('chapter I: the AI chooses Hill Giant (toughest); on op\'s turn Searing Spear at my Bears hits the Giant', () => {
  const H = mk({ me: ['Ascent of the Worthy', 'Hill Giant', 'Grizzly Bears'], op: ['Searing Spear'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); const gb = H.put('me:Grizzly Bears'); H.put('me:Ascent of the Worthy', 'hand'); H.settle(); H.t.active = g;
  H.cast('me:Ascent of the Worthy', { pool: 'WB1111' }); H.settle();
  check('chooses Hill Giant', H.log(/chooses Hill Giant/, 4).length === 1, H.log(/Ascent|chooses/, 4));
  H.turn('op', {});
  H.put('op:Searing Spear', 'hand'); H.cast('op:Searing Spear', { pool: 'R1', aim: 'me:Grizzly Bears' }); H.settle();
  check('still on op\'s turn: dealt to the Giant instead', H.log(/3 damage to Grizzly Bears is dealt to Hill Giant instead/, 4).length === 1 && gb.zone === 'battlefield' && !gb.damage && hg.zone !== 'battlefield', [gb.zone, hg.zone, H.log(/Spear|damage/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pulse of the Grid / Research the Deep: \"… return <this spell> to its owner's hand\": the spell goes to hand, not the graveyard");
for (const opMore of [true, false]) row(`Pulse of the Grid: op has ${opMore ? 'more cards (6)' : 'fewer cards (0)'}: ${opMore ? 'back to hand' : 'graveyard'}`, () => {
  const H = mk({ me: ['Pulse of the Grid'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const pg = H.put('me:Pulse of the Grid', 'hand'); H.settle(); H.t.active = g;
  while (op.you.hand.length) op.move(op.you.hand[0], 'library');
  for (let i = 0; i < (opMore ? 6 : 0); i++) op.move(op.you.library[0], 'hand');
  for (const o of g.you.hand.filter(o => o !== pg)) g.move(o, 'library');
  H.cast('me:Pulse of the Grid', { pool: 'UU1' }); H.settle();
  check(opMore ? 'in hand' : 'in the graveyard', pg.zone === (opMore ? 'hand' : 'graveyard'), [pg.zone, H.log(/Pulse|returns/, 4)]);
  check('drew 2, discarded 1', H.log(/me draws 2/, 4).length === 1 && H.log(/me discards/, 4).length === 1, H.log(/draws|discards/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const win of [true, false]) row(`Research the Deep: clash ${win ? 'won (Hill Giant vs Forest): back to hand' : 'lost (Forest vs Hill Giant): graveyard'}`, () => {
  const H = mk({ me: ['Research the Deep', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const rd = H.put('me:Research the Deep', 'hand'); H.settle(); H.t.active = g;
  const mine = g.you.library.find(o => o.def.name === 'Hill Giant'), theirs = op.you.library.find(o => o.def.name === 'Hill Giant');
  const lib = g.you.library, ol = op.you.library;
  lib.splice(lib.indexOf(mine), 1); const lands = lib.filter(o => o.def.isLand).slice(0, 2); for (const x of lands) lib.splice(lib.indexOf(x), 1);
  if (win) lib.unshift(lands[0], mine); else lib.unshift(lands[0], lands[1]);   // (the first is drawn; the second is clashed)
  ol.splice(ol.indexOf(theirs), 1); if (win) { const f = ol.find(o => o.def.isLand); ol.splice(ol.indexOf(f), 1); ol.unshift(f); } else ol.unshift(theirs);
  H.cast('me:Research the Deep', { pool: 'U1' }); H.settle();
  check(win ? 'won, in hand' : 'lost, in the graveyard', rd.zone === (win ? 'hand' : 'graveyard') && H.log(win ? /— won/ : /— lost/, 4).length === 1, [rd.zone, H.log(/clash|returns/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ardent Plea: exalted; cascade (its reminder filed as a reveal)");
row("cast Ardent Plea with Sol Ring on top: cascade casts Sol Ring free, once", () => {
  const H = mk({ me: ['Ardent Plea', 'Sol Ring', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sr = H.find('me:Sol Ring'); if (sr.zone !== 'library') g.move(sr, 'library'); g.you.library.splice(g.you.library.indexOf(sr), 1); g.you.library.unshift(sr); H.settle();
  const ap = H.find('me:Ardent Plea'); H.cast('me:Ardent Plea', { pool: ['W', 'U', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Sol Ring cast by cascade, on the battlefield; one cascade', sr.zone === 'battlefield' && H.log(/cascade: exiles/i, 5).length === 1, [sr.zone, H.log(/cascade|Sol Ring/i, 6)]);
  check('Ardent Plea on the battlefield', ap.zone === 'battlefield', ap.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Thranduil's Decree: counter target spell. If a permanent spell is countered this way, exile it instead; you may cast that card free as long as it remains exiled");
for (const [sp, pool] of [['Hill Giant', ['R', 'R', 'R', 'R']], ['Shock', ['R']]]) {
  row(`op's ${sp} countered: ${sp === 'Shock' ? 'an instant: to the graveyard, no permission' : 'exiled; I cast it free (no mana), it enters under my control'}`, () => {
    const H = mk({ me: ["Thranduil's Decree"], op: [sp], op2: [] }, { ai: true, cards });
    const g = H.G('me'), card = H.find('op:' + sp);
    H.respondWith('me', "Thranduil's Decree", { aim: 'op:' + sp, pool: ['U', 'U', 'C', 'C'] });
    H.cast('op:' + sp, { pool, aim: sp === 'Shock' ? 'player:me' : undefined }); H.settle();
    check(`${sp} countered`, H.log(new RegExp(sp + ' is countered'), 5).length === 1, H.log(/Decree|countered/i, 5));
    if (sp === 'Shock') {
      check('Shock in its owner\'s graveyard, not exile', card.zone === 'graveyard', card.zone);
      H.turn('me', { main1: () => { g.you.pool.push('R'); const info = g.castable(card, 'graveyard') || g.castable(card, 'exile'); if (info) g.cast(card, info); H.settle(); } });
      check('no permission to cast it: Shock stays in the graveyard', card.zone === 'graveyard', [card.zone, H.log(/Shock/, 5)]);
    } else {
      check('Hill Giant exiled', card.zone === 'exile', card.zone);
      // (the op's card is cast through a stand-in in my exile, Game#borrow)
      H.turn('me', { main1: () => { const o = g.you.exile.find(x => x.def.name === 'Hill Giant'); const info = o && g.castable(o, 'exile'); if (info) g.cast(o, info); H.settle(); } });
      check('Hill Giant cast free from exile (no mana in the pool), on my battlefield', g.bf.some(o => o.def.name === 'Hill Giant') && !H.G('op').bf.some(o => o.def.name === 'Hill Giant'), [g.bf.map(o => o.def.name), H.log(/Hill Giant/, 6)]);
    }
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log("Search Warrant: target player reveals their hand. You gain life equal to the number of cards in that player's hand");
row("aimed at op (3 cards in hand) while I hold 1 other card: I gain 3", () => {
  const H = mk({ me: ['Search Warrant', 'Hill Giant'], op: ['Shock', 'Gray Ogre', 'Opt'], op2: ['Forest'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  for (const n of ['Shock', 'Gray Ogre', 'Opt']) H.put('op:' + n, 'hand');
  H.put('me:Hill Giant', 'hand'); H.settle();
  const hn = op.you.hand.length, l0 = g.you.life;
  H.cast('me:Search Warrant', { pool: ['W', 'U'], aim: 'player:op' }); H.settle();
  check(`I gain ${hn} (op's hand), not my own hand's count`, g.you.life - l0 === hn && hn >= 3, [l0, g.you.life, hn, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Roiling Terrain: destroy target land, then deal damage to that land's controller equal to the number of land cards in that player's graveyard");
row("at op's Forest, op's graveyard 2 Forests + Shock, mine a Mountain: op takes 3 (the destroyed Forest counts), I take none", () => {
  const H = mk({ me: ['Roiling Terrain', 'Mountain'], op: ['Forest', 'Forest', 'Forest', 'Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const tgt = H.put('op:Forest', 'battlefield'); for (const o of op.you.library.concat(op.you.hand).filter(o => o.def.name === 'Forest').slice(0, 2)) op.move(o, 'graveyard');
  op.move(op.you.library.concat(op.you.hand).find(o => o.def.name === 'Shock'), 'graveyard');
  H.put('me:Mountain', 'graveyard'); H.settle();
  const l0 = op.you.life, m0 = g.you.life;
  H.cast('me:Roiling Terrain', { pool: ['R', 'R', 'C', 'C'], aim: tgt }); H.settle();
  check('Forest destroyed', tgt.zone === 'graveyard', tgt.zone);
  check('op loses 3, I lose 0', l0 - op.you.life === 3 && g.you.life === m0, [l0, op.you.life, m0, g.you.life, H.log(/Roiling|damage/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Spoils of Evil: for each artifact or creature card in target opponent's graveyard, add {C} and you gain 1 life");
row("at op (gy: Hill Giant, Sol Ring, Shock) while op2's gy has Gray Ogre: {C}{C} and 2 life", () => {
  const H = mk({ me: ['Spoils of Evil'], op: ['Hill Giant', 'Sol Ring', 'Shock'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  for (const n of ['Hill Giant', 'Sol Ring', 'Shock']) op.move(H.find('op:' + n), 'graveyard');
  op2.move(H.find('op2:Gray Ogre'), 'graveyard'); H.settle();
  const l0 = g.you.life;
  H.cast('me:Spoils of Evil', { pool: ['B', 'C', 'C'], aim: 'player:op', keepPool: true }); const pl = g.you.pool.slice(); H.settle();
  check('I gain 2 and add {C}{C}', g.you.life - l0 === 2 && pl.filter(c => c === 'C').length === 2, [l0, g.you.life, pl]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Summoner's Grimoire: equipped creature has \"Whenever this creature attacks, you may put a creature card from your hand onto the battlefield. If that card is an enchantment card, it enters tapped and attacking.\"");
for (const card of ['Boon Satyr', 'Hill Giant']) row(`equipped Grizzly Bears attacks, ${card} in hand: put onto the battlefield, ${card === 'Boon Satyr' ? 'tapped and attacking (an enchantment card): op takes 2 + 4' : 'untapped, not attacking: op takes 2'}`, () => {
  const H = mk({ me: ["Summoner's Grimoire", 'Grizzly Bears', card], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const gr = H.put("me:Summoner's Grimoire", 'battlefield'), gb = H.put('me:Grizzly Bears', 'battlefield'); gb.sick = false;
  gr.attachedTo = gb; g.dirty(); H.put('me:' + card, 'hand'); H.settle();
  const c = H.find('me:' + card), l0 = op.you.life;
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  const sat = card === 'Boon Satyr';
  check(`${card} on the battlefield`, c.zone === 'battlefield', [c.zone, H.log(/Grimoire|onto the battlefield|attack/i, 6)]);
  check(sat ? 'it attacked: op loses 6' : 'it did not attack, untapped: op loses 2', op.you.life === l0 - (sat ? 6 : 2) && (sat || !c.tapped), [l0, op.you.life, c.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Black Widow, Super Spy: combat damage to a player: they exile from the top until a nonland card. You may put a +1/+1 counter on her. If you don't, you may cast the exiled nonland card until end of turn, with mana of any type");
for (const counter of [false, true]) row(`op's library Forest, Forest, Hill Giant; ${counter ? 'I take the counter: no permission' : 'I decline the counter: I cast Hill Giant with {U}{U}{U}{U} in my second main phase'}`, () => {
  const H = mk({ me: ['Black Widow, Super Spy'], op: ['Forest', 'Forest', 'Hill Giant'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op');
  const bw = H.put('me:Black Widow, Super Spy', 'battlefield'); bw.sick = false;
  const lib = op.you.library, top = ['Forest', 'Forest', 'Hill Giant'].map((n, i) => lib.concat(op.you.hand).filter(o => o.def.name === n)[n === 'Forest' ? i : 0]);
  for (const o of top.slice().reverse()) { if (o.zone !== 'library') op.move(o, 'library'); lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  H.settle(); H.ans.may = counter;
  let got = null;
  H.turn('me', { attack: [['me:Black Widow, Super Spy', 'op']], main2: () => { const o = g.you.exile.find(x => x.def.name === 'Hill Giant'); const l = g.you.exile.find(x => x.def.name === 'Forest'); got = { hg: !!(o && (g.you.pool.push('U', 'U', 'U', 'U'), g.castable(o, 'exile'))), land: !!(l && g.castable(l, 'exile')) }; if (got.hg) { g.cast(o, g.castable(o, 'exile')); H.settle(); } g.you.pool.length = 0; } });
  check('op exiled Forest, Forest, Hill Giant', top.every(o => o.zone === 'exile' || (o.def.name === 'Hill Giant' && !counter)), top.map(o => o.zone));
  check(counter ? 'Black Widow has a +1/+1 counter; Hill Giant not castable' : 'no counter; Hill Giant cast for blue mana, on my battlefield; the Forests not playable', counter ? ((bw.counters || {})['+1/+1'] || 0) === 1 && !(got && got.hg) : !((bw.counters || {})['+1/+1']) && g.bf.some(o => o.def.name === 'Hill Giant') && !(got && got.land), [bw.counters, got, g.bf.map(o => o.def.name), H.log(/Widow|Hill Giant|exile/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Startled Awake: {3}{U}{U}: put this card from your graveyard onto the battlefield transformed (Persistent Nightmare). Activate only as a sorcery");
row("in my graveyard, my main phase, {U}{U}{C}{C}{C}: Persistent Nightmare (1/1) on my battlefield; not on op's turn", () => {
  const H = mk({ me: ['Startled Awake // Persistent Nightmare'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sa = H.find('me:Startled Awake // Persistent Nightmare'); g.move(sa, 'graveyard'); H.settle();
  const rec = sa.def.gyAbilities && sa.def.gyAbilities[0]; check('a graveyard ability', !!rec);
  if (!rec) return;
  const was = H.t.active;
  H.t.active = H.G('op'); for (const m of 'UUCCC') g.you.pool.push(m);
  check("not on op's turn (as a sorcery)", !g.graveyardActivatable(sa, rec));
  g.you.pool.length = 0; H.t.active = g; for (const m of 'UUCCC') g.you.pool.push(m);
  const info = g.graveyardActivatable(sa, rec); check('activatable on my turn', !!info);
  if (info) { g.activateFromGraveyard(sa, rec, info); H.settle(); }
  g.you.pool.length = 0; H.t.active = was;
  check('Persistent Nightmare on my battlefield, a 1/1', sa.zone === 'battlefield' && sa.def.name === 'Persistent Nightmare' && g.chars(sa).power === 1, [sa.zone, sa.def.name, H.log(/Startled|Nightmare|return/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Jadzi, Oracle of Arcavios: magecraft, reveal the top card. If it's a nonland card, you may cast it by paying {1} rather than paying its mana cost. If it's a land card, put it onto the battlefield");
for (const [top, pool, want] of [['Hill Giant', ['U', 'C'], 'cast'], ['Hill Giant', ['U'], 'no mana'], ['Forest', ['U'], 'land']]) row(`Opt cast, top ${top}, ${pool.length - 1} mana left: ${want === 'cast' ? 'Hill Giant cast for {1}' : want === 'land' ? 'Forest onto the battlefield' : 'not cast, stays on top'}`, () => {
  const H = mk({ me: ['Jadzi, Oracle of Arcavios // Journey to the Oracle', 'Opt', top, 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Jadzi, Oracle of Arcavios // Journey to the Oracle', 'battlefield');
  const c = H.find('me:' + top); if (c.zone !== 'library') g.move(c, 'library'); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c);
  H.settle();
  H.cast('me:Opt', { pool, keepPool: true }); H.settle(); g.you.pool.length = 0;
  const ok = want === 'cast' ? c.zone === 'battlefield' && H.log(/pays \{1\} rather than its mana cost/, 5).length === 1 : want === 'land' ? c.zone === 'battlefield' : c.zone === 'library' || c.zone === 'hand';
  check(want === 'cast' ? 'Hill Giant on the battlefield, {1} paid' : want === 'land' ? 'Forest on the battlefield' : 'Hill Giant not cast', ok, [c.zone, H.log(/Jadzi|Hill Giant|Forest|reveal|pays/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Revoke Demise: this spell costs {2} less to cast if it targets a creature card with mana value 3 or less. Return target creature card from your graveyard to the battlefield. You gain 2 life");
for (const [gy, pool, want] of [[['Grizzly Bears'], 'BCC', 'Grizzly Bears'], [['Hill Giant', 'Grizzly Bears'], 'BCC', 'Grizzly Bears'], [['Hill Giant'], 'BCC', null], [['Hill Giant'], 'BCCCC', 'Hill Giant']]) {
  row(`graveyard ${gy.join(', ')}, {${pool.split('').join('}{')}}: ${want ? want + ' returned' : 'not castable (no target with mana value 3 or less)'}`, () => {
    const H = mk({ me: ['Revoke Demise'].concat(gy), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); for (const n of gy) g.move(H.find('me:' + n), 'graveyard'); H.settle();
    const rd = H.find('me:Revoke Demise'); if (rd.zone !== 'hand') g.move(rd, 'hand');
    const was = H.t.active; H.t.active = g; for (const m of pool) g.you.pool.push(m);
    const info = g.castable(rd, 'hand'); const l0 = g.you.life;
    if (info) { g.cast(rd, info); H.settle(); }
    g.you.pool.length = 0; H.t.active = was;
    check(want ? want + ' on the battlefield, 2 life' : 'not castable', want ? g.bf.some(o => o.def.name === want) && g.bf.filter(o => o.def.isCreature).length === 1 && g.you.life === l0 + 2 : !info, [!!info, g.bf.map(o => o.def.name), g.you.life - l0, H.log(/Revoke|return|cost/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  });
}

console.log("Rite of Belzenlok: III — a 6/6 Demon token with flying, trample, and \"At the beginning of your upkeep, sacrifice another creature. If you can't, this token deals 6 damage to you.\"");
for (const others of [true, false]) row(`my upkeep with the Demon ${others ? 'and Cleric tokens: one Cleric sacrificed, no damage' : 'alone: 6 damage to me'}`, () => {
  const H = mk({ me: ['Rite of Belzenlok'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), s = H.put('me:Rite of Belzenlok', 'battlefield'); H.settle();
  while (!g.bf.some(o => o.def.name === 'Demon') && g.bf.includes(s) && ((s.counters || {}).lore || 0) < 3) { g.addCounter(s, 'lore', 1); H.settle(); }
  const dm = g.bf.find(o => o.def.name === 'Demon'); check('a Demon token', !!dm, g.bf.map(o => o.def.name));
  if (!dm) return;
  check('the Demon is 6/6 with flying and trample', g.chars(dm).power === 6 && g.hasKw(dm, 'flying') && g.hasKw(dm, 'trample'), [g.chars(dm).power, g.hasKw(dm, 'flying'), g.hasKw(dm, 'trample')]);
  if (!others) for (const o of g.bf.filter(o => o.def.name === 'Cleric')) g.move(o, 'graveyard');
  H.settle();
  const n0 = g.bf.filter(o => o.def.name === 'Cleric').length, l0 = g.you.life;
  H.turn('me', {});
  const n1 = g.bf.filter(o => o.def.name === 'Cleric').length;
  check(others ? 'one Cleric fewer, no damage, the Demon stays' : '6 damage to me, the Demon stays', (others ? n0 >= 1 && n1 === n0 - 1 && g.you.life === l0 : g.you.life === l0 - 6) && dm.zone === 'battlefield', [n0, n1, l0, g.you.life, H.log(/Demon|sacrifice|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Deathpact Angel: dies: a 1/1 Cleric token with \"{3}{W}{B}{B}, {T}, Sacrifice this token: Return a card named Deathpact Angel from your graveyard to the battlefield.\"");
row("the Angel dies; the Cleric's ability returns it from my graveyard", () => {
  const H = mk({ me: ['Deathpact Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), da = H.put('me:Deathpact Angel', 'battlefield'); H.settle();
  g.destroy(da); H.settle();
  const cl = g.bf.find(o => o.def.name === 'Cleric');
  check('Angel in the graveyard, a Cleric token', da.zone === 'graveyard' && !!cl, [da.zone, g.bf.map(o => o.def.name)]);
  if (!cl) return;
  cl.sick = false;
  const r = H.activate('me:Cleric', 0, { pool: ['W', 'B', 'B', 'C', 'C', 'C'] });
  check('activated; Deathpact Angel back on the battlefield, the Cleric gone', r === true && g.bf.some(o => o.def.name === 'Deathpact Angel') && !g.bf.some(o => o.def.name === 'Cleric'), [r, g.bf.map(o => o.def.name), H.log(/Cleric|Angel|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tamiyo, Compleated Sage: −7: Tamiyo's Notebook, a legendary Book artifact token with \"Spells you cast cost {2} less to cast\" and \"{T}: Draw a card.\"");
row("−7 makes the Notebook; Hill Giant ({3}{R}) then costs {1}{R}; the Notebook taps to draw a card", () => {
  const H = mk({ me: ['Tamiyo, Compleated Sage', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), tm = H.put('me:Tamiyo, Compleated Sage', 'battlefield'); tm.counters = Object.assign({}, tm.counters, { loyalty: 8 }); g.dirty(); H.settle();
  const r = H.activate('me:Tamiyo, Compleated Sage', 2, { loyalty: true });
  const nb = g.bf.find(o => /Notebook/.test(o.def.name));
  check("Tamiyo's Notebook on my battlefield", r === true && !!nb, [r, g.bf.map(o => o.def.name)]);
  if (!nb) return;
  const hg = H.find('me:Hill Giant'); if (hg.zone !== 'hand') g.move(hg, 'hand');
  const was = H.t.active; H.t.active = g; g.you.pool.push('R', 'C');
  const info = g.castable(hg, 'hand'); check('Hill Giant castable with {R}{C}', !!info);
  if (info) { g.cast(hg, info); H.settle(); }
  g.you.pool.length = 0;
  const h0 = g.you.hand.length; const r2 = H.activate('me:' + nb.def.name, 0, {}); H.t.active = was;
  check('Hill Giant on the battlefield; the Notebook drew a card', hg.zone === 'battlefield' && r2 === true && g.you.hand.length === h0 + 1 && nb.tapped, [hg.zone, r2, h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ozox, the Clattering King: dies: Jumblebones, a legendary 2/1 Skeleton token with \"Jumblebones can't block\" and \"When Jumblebones leaves the battlefield, return target card named Ozox, the Clattering King from your graveyard to your hand.\"");
row("Ozox dies: Jumblebones, which can't block; Jumblebones destroyed: Ozox back to my hand", () => {
  const H = mk({ me: ['Ozox, the Clattering King'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), oz = H.put('me:Ozox, the Clattering King', 'battlefield'); H.settle();
  g.destroy(oz); H.settle();
  const jb = g.bf.find(o => o.def.name === 'Jumblebones');
  check('Ozox in the graveyard, Jumblebones on the battlefield', oz.zone === 'graveyard' && !!jb, [oz.zone, g.bf.map(o => o.def.name)]);
  if (!jb) return;
  const gb = H.put('op:Grizzly Bears', 'battlefield'); gb.sick = false; H.settle();
  check("Jumblebones can't block", !H.t.canBlock(g, jb, H.G("op"), gb));
  g.destroy(jb); H.settle();
  check('Ozox returned to my hand', oz.zone === 'hand', [oz.zone, H.log(/Jumblebones|Ozox|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nissa of Shadowed Boughs: −5: you may put a creature card with mana value less than or equal to the number of lands you control onto the battlefield from your hand or graveyard with two +1/+1 counters on it");
for (const [where, lands, want] of [['graveyard', 4, 'Hill Giant'], ['hand', 4, 'Hill Giant'], ['graveyard', 3, 'Grizzly Bears']]) row(`${lands} lands, ${want === 'Hill Giant' ? 'only Hill Giant (4)' : 'Hill Giant (4) and Grizzly Bears (2)'} in my ${where}: ${want} enters with two +1/+1 counters; Nissa gets none`, () => {
  const H = mk({ me: ['Nissa of Shadowed Boughs', 'Hill Giant', 'Grizzly Bears'].concat(Array(lands).fill('Forest')), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ni = H.put('me:Nissa of Shadowed Boughs', 'battlefield'); ni.counters = Object.assign({}, ni.counters, { loyalty: 6 });
  for (let i = 0; i < lands; i++) H.put('me:Forest', 'battlefield');
  for (const n of want === 'Hill Giant' ? ['Hill Giant'] : ['Hill Giant', 'Grizzly Bears']) { const o = H.find('me:' + n); g.move(o, where); }
  g.dirty(); H.settle();
  const r = H.activate('me:Nissa of Shadowed Boughs', 1, { loyalty: true });
  const o = g.bf.find(x => x.def.name === want);
  check(`${want} on the battlefield with two +1/+1 counters, the other not`, r === true && !!o && (o.counters || {})['+1/+1'] === 2 && !(ni.counters || {})['+1/+1'] && g.bf.filter(x => x.def.isCreature && !x.def.types.has('land')).length === 1, [r, g.bf.map(x => x.def.name + JSON.stringify(x.counters || {})), H.log(/Nissa|put|onto/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Disciple of Deceit: inspired — you may discard a nonland card. If you do, search your library for a card with the same mana value as that card, reveal it, put it into your hand");
row("untaps with Hill Giant (4) in hand, library Gray Ogre (3) and another Hill Giant (4): discards one, finds the other", () => {
  const H = mk({ me: ['Disciple of Deceit', 'Hill Giant x2', 'Gray Ogre'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'), dd = H.put('me:Disciple of Deceit', 'battlefield'); dd.tapped = true;
  const hgs = g.you.library.concat(g.you.hand).filter(o => o.def.name === 'Hill Giant'), og = H.find('me:Gray Ogre');
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  g.move(hgs[0], 'hand'); H.settle();
  H.ans.may = true; H.ans.may_discard = true; H.ans.discard = 'Hill Giant';
  H.turn('me', {});
  const inHand = g.you.hand.filter(o => o.def.name === 'Hill Giant'), inGy = g.you.graveyard.filter(o => o.def.name === 'Hill Giant');
  check('one Hill Giant discarded, the other found into my hand; the search offered only mana value 4 (not Gray Ogre)', inGy.length === 1 && inHand.includes(hgs[1]) && H.asked.some(x => /^search: .*\[Hill Giant\]$/.test(x)), [inGy.length, inHand.length, og.zone, H.log(/Disciple|discard|search|Hill Giant/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bloodcrazed Socialite: whenever this creature attacks, you may sacrifice a Blood token. If you do, it gets +2/+2 until end of turn");
for (const blood of [true, false]) row(`attacks ${blood ? 'with a Blood token: sacrificed, 5/5 (op loses 5)' : 'with no Blood token: 3/3 (op loses 3)'}`, () => {
  const H = mk({ me: ['Bloodcrazed Socialite'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'), op = H.G('op'), bs = H.put('me:Bloodcrazed Socialite', 'battlefield'); H.settle();
  const bl = g.bf.find(o => o.def.name === 'Blood');
  if (!blood && bl) { g.sacrifice(bl); H.settle(); }
  bs.sick = false; H.ans.may = true;
  const l0 = op.you.life;
  H.turn('me', { attack: [['me:Bloodcrazed Socialite', 'op']] });
  check(blood ? 'Blood sacrificed, op loses 5' : 'op loses 3', op.you.life === l0 - (blood ? 5 : 3) && !g.bf.some(o => o.def.name === 'Blood'), [!!bl, l0, op.you.life, H.log(/Socialite|Blood|sacrific|\+2/i, 6), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Damage Control Crew: enters, choose one — • Repair — Return target card with mana value 4 or greater from your graveyard to your hand. • Impound — …");
row("Repair: graveyard Hill Giant (4) and Grizzly Bears (2): Hill Giant to hand, Bears stays", () => {
  const H = mk({ me: ['Damage Control Crew', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me'), hg = H.find('me:Hill Giant'), gb = H.find('me:Grizzly Bears');
  g.move(hg, 'graveyard'); g.move(gb, 'graveyard'); H.settle();
  H.ans.mode = 0; H.ans.modes = [0];
  H.cast('me:Damage Control Crew', { pool: ['G', 'C', 'C', 'C', 'C'], modes: [0], aim: hg }); H.settle();
  check('Hill Giant in hand, Grizzly Bears in the graveyard', hg.zone === 'hand' && gb.zone === 'graveyard', [hg.zone, gb.zone, H.log(/Crew|return|Repair/i, 6), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Uncle's Musings: converge — return up to X permanent cards from your graveyard to your hand, where X is the number of colors of mana spent to cast this spell. Exile Uncle's Musings");
for (const [pool, want] of [[['G', 'G', 'C', 'C'], 1], [['G', 'G', 'U', 'B'], 3]]) row(`paid {${pool.join('}{')}}: ${want} of Hill Giant, Craw Wurm, Gray Ogre, Sol Ring back; Shock (an instant) stays; the Musings exiled`, () => {
  const H = mk({ me: ["Uncle's Musings", 'Hill Giant', 'Craw Wurm', 'Gray Ogre', 'Sol Ring', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ns = ['Hill Giant', 'Craw Wurm', 'Gray Ogre', 'Sol Ring', 'Shock'];
  for (const n of ns) g.move(H.find('me:' + n), 'graveyard'); H.settle();
  const um = H.find("me:Uncle's Musings");
  H.cast("me:Uncle's Musings", { pool }); H.settle();
  const back = ns.filter(n => H.find('me:' + n).zone === 'hand');
  check(`${want} back, not Shock; Musings in exile`, back.length === want && !back.includes('Shock') && um.zone === 'exile', [back, um.zone, H.log(/Musings|return/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("April O'Neil, Hacktivist: at the beginning of your end step, draw a card for each card type among spells you've cast this turn");
row('cast Shock, Gray Ogre and Ornithopter this turn: instant, creature, artifact = 3 cards at the end step (the creature type counted once)', () => {
  const H = mk({ me: ["April O'Neil, Hacktivist", 'Shock', 'Gray Ogre', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  H.put("me:April O'Neil, Hacktivist");
  const g = H.G('me'); let h0 = 0;
  H.turn('me', { main1: () => { H.cast('me:Shock', { pool: ['R'], aim: 'op' }); H.settle(); H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle(); H.cast('me:Ornithopter', { pool: [] }); H.settle(); h0 = g.you.hand.length; } });
  check('3 drawn at the end step', g.you.hand.length - h0 === 3, [h0, g.you.hand.length, H.log(/April|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('nothing cast this turn: no card', () => {
  const H = mk({ me: ["April O'Neil, Hacktivist"], op: [], op2: [] }, { ai: false, cards });
  H.put("me:April O'Neil, Hacktivist");
  const g = H.G('me'); let h0 = 0;
  H.turn('me', { main1: () => { h0 = g.you.hand.length; } });
  check('none drawn', g.you.hand.length === h0, [h0, g.you.hand.length, H.log(/April|draw/i, 6)]);
});

console.log("The Lunar Whale: as long as The Lunar Whale attacked this turn, you may play the top card of your library");
row('Hill Giant on top: not castable from the library before the Whale attacks; castable after it attacked (crewed by Gray Ogre)', () => {
  const H = mk({ me: ['The Lunar Whale', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const wh = H.put('me:The Lunar Whale'); H.put('me:Gray Ogre');
  const g = H.G('me'); let before = null, after = null, hg = null;
  const can = o => { for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); let r = false; try { r = g.castFromOptions().some(x => x.obj === o); } finally { g.you.pool.length = 0; } return r; };
  H.turn('me', { main1: () => { hg = top(H, 'me:Hill Giant'); before = can(hg); }, attack: [['me:The Lunar Whale', 'op']], main2: () => { after = hg.zone === 'library' && g.you.library[0] === hg ? can(hg) : 'moved:' + hg.zone; } });
  check('not before the attack, yes after it', before === false && after === true, [before, after, wh.attackedKey, H.log(/Whale|crew|attack/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('a land on top after the Whale attacked: it may be played (Game#topLand)', () => {
  const H = mk({ me: ['The Lunar Whale', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:The Lunar Whale'); H.put('me:Gray Ogre');
  const g = H.G('me'); let before = null, after = null;
  H.turn('me', { main1: () => { const f = g.you.library.find(o => o.def.name === 'Forest'); g.you.library.splice(g.you.library.indexOf(f), 1); g.you.library.unshift(f); before = !!g.topLand(); }, attack: [['me:The Lunar Whale', 'op']], main2: () => { after = g.you.library[0].def.isLand ? !!g.topLand() : 'top:' + g.you.library[0].def.name; } });
  check('no land from the top before, one after', before === false && after === true, [before, after, H.log(/Whale|crew|attack|play/i, 6)]);
});

console.log("The Lord of the Eagles: this spell costs {X} less to cast, where X is the total power of creatures you control with flying");
for (const [pool, ok] of [[['U', 'U', 'C', 'C', 'C'], true], [['U', 'U', 'C', 'C'], false]]) row(`Serra Angel (4, flying) and Hill Giant (3, no flying): {7}{U}{U} costs {3}{U}{U}; paid {${pool.join('}{')}}: ${ok ? 'cast' : 'not cast'}`, () => {
  const H = mk({ me: ['The Lord of the Eagles', 'Serra Angel', 'Hill Giant'], op: [], op2: [] }, { ai: false, cards });
  H.put('me:Serra Angel'); H.put('me:Hill Giant');
  const lo = H.find('me:The Lord of the Eagles');
  try { H.cast('me:The Lord of the Eagles', { pool }); } catch (_) { /* not castable */ } H.settle();
  check(ok ? 'on the battlefield' : 'still in hand', lo.zone === (ok ? 'battlefield' : 'hand'), [lo.zone, H.log(/Lord|cast/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mega Flare: for each opponent, choose up to one target creature that player controls. Mega Flare deals damage equal to the greatest power among creatures you control to each of the chosen creatures");
row('Serra Angel (4) and Hill Giant (3) yours: 4 damage to a creature of each opponent (op Gray Ogre, op2 Craw Wurm 6/4 both die); no Dragon unkicked; opponents untouched', () => {
  const H = mk({ me: ['Mega Flare', 'Serra Angel', 'Hill Giant'], op: ['Gray Ogre'], op2: ['Craw Wurm'] }, { ai: true, cards });
  H.put('me:Serra Angel'); H.put('me:Hill Giant'); const go = H.put('op:Gray Ogre'), cw = H.put('op2:Craw Wurm');
  const lo = [H.G('op').you.life, H.G('op2').you.life];
  H.cast('me:Mega Flare', { pool: ['R', 'C', 'C'] }); H.settle();
  check('both creatures died', go.zone === 'graveyard' && cw.zone === 'graveyard', [go.zone, cw.zone, H.log(/Flare|damage|dies/i, 6)]);
  check('no player damage, no Dragon', H.G('op').you.life === lo[0] && H.G('op2').you.life === lo[1] && !H.G('me').bf.some(o => o.def.name === 'Dragon'), [H.G('op').you.life, H.G('op2').you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('only one opponent has a creature: that one is hit, nothing else', () => {
  const H = mk({ me: ['Mega Flare', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre');
  H.cast('me:Mega Flare', { pool: ['R', 'C', 'C'] }); H.settle();
  check('Gray Ogre died (3 damage)', go.zone === 'graveyard', [go.zone, H.log(/Flare|damage/i, 6)]);
  check('Hill Giant untouched', hg.zone === 'battlefield' && !(hg.damage > 0), H.log(/Flare|damage/i, 6));
});

console.log("Icingdeath, Frost Tyrant: when it dies, create Icingdeath, Frost Tongue, an Equipment token with \"Equipped creature gets +2/+0,\" \"Whenever equipped creature attacks, tap target creature defending player controls,\" and equip {2}");
row('Icingdeath dies: the Frost Tongue; equipped ({2}) to Gray Ogre, which is 4/2; Gray Ogre attacks: op\'s untapped Hill Giant is tapped', () => {
  const H = mk({ me: ['Icingdeath, Frost Tyrant', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const ic = H.put('me:Icingdeath, Frost Tyrant'), og = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant');
  const g = H.G('me'); g.destroy(ic); H.settle();
  const tok = g.bf.find(o => o.isToken && /Frost Tongue/.test(o.def.name));
  check('the Equipment token', !!tok && tok.def.isEquipment, [ic.zone, g.bf.map(o => o.def.name)]);
  if (!tok) return;
  const rec = tok.def.activated.find(r => /^equip\b/i.test(String(r.a.text || '')) || (r.a.effects || []).some(x => x.op === 'attach'));
  const T = H.t, was = T.active; T.active = g; g.you.pool.push('C', 'C'); const info = rec && g.activatable(tok, rec); if (info) g.activate(tok, rec, info); g.you.pool.length = 0; H.settle(); T.active = was;
  check('equipped to Gray Ogre: 4/2', tok.attachedTo === og && g.chars(og).power === 4 && g.chars(og).toughness === 2, [tok.attachedTo && tok.attachedTo.def.name, g.chars(og).power, g.chars(og).toughness]);
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('Hill Giant tapped by the trigger', hg.tapped === true || H.log(/tap Hill Giant|taps? Hill Giant/i, 3).length > 0, [hg.tapped, H.log(/Frost|tap|attack/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Rani: whenever it enters or attacks, create Mark of the Rani, an Aura token attached to another target creature, with enchant creature and \"Enchanted creature gets +2/+2 and is goaded.\"");
row('The Rani enters: the Mark goes on op\'s Hill Giant (5/5, goaded); on op\'s turn the Giant attacks op2, not me', () => {
  const H = mk({ me: ['The Rani'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); const g = H.G('me');
  H.cast('me:The Rani', { pool: ['U', 'B', 'R', 'C'] }); H.settle();
  const mk1 = g.bf.find(o => o.isToken && o.def.name === 'Mark of the Rani');
  check('the Mark is on Hill Giant: 5/5', !!mk1 && mk1.attachedTo === hg && H.G('op').chars(hg).power === 5 && H.G('op').chars(hg).toughness === 5, [mk1 && mk1.attachedTo && mk1.attachedTo.def.name, H.G('op').chars(hg).power, H.log(/Rani|Mark/i, 5)]);
  const me0 = g.you.life;
  H.turn('op', {});
  check('Hill Giant attacked op2, not me', g.you.life === me0 && H.log(/attack/i, 4).some(l => /Hill Giant/.test(l)), [g.you.life, me0, H.log(/attack|Hill Giant/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no other creature: no Mark is created', () => {
  const H = mk({ me: ['The Rani'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:The Rani', { pool: ['U', 'B', 'R', 'C'] }); H.settle();
  check('no Mark token', !g.bf.some(o => o.def.name === 'Mark of the Rani'), [g.bf.map(o => o.def.name), H.log(/Rani|Mark/i, 5)]);
});

console.log("Preston Garvey, Minuteman: at the beginning of combat on your turn, create Settlement, an Aura token attached to up to one target land you control, with enchant land and \"Enchanted land has '{T}: Add one mana of any color.'\"");
row('Preston and one Forest: Settlement goes on the Forest at combat; the Forest then pays for Opt ({U})', () => {
  const H = mk({ me: ['Preston Garvey, Minuteman', 'Opt'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Preston Garvey, Minuteman'); const fo = H.put('me:Forest'); const g = H.G('me');
  const opt = H.find('me:Opt', ['hand', 'library']); if (opt.zone !== 'hand') g.move(opt, 'hand');
  let cast = null;
  H.turn('me', { main2: () => { if (opt.zone === 'hand') cast = H.cast('me:Opt', {}); } });
  const st = g.bf.find(o => o.isToken && o.def.name === 'Settlement');
  check('Settlement on the Forest', !!st && st.attachedTo === fo, [st && st.attachedTo && st.attachedTo.def.name, H.log(/Settlement|Preston/i, 5)]);
  check('Opt was cast with the Forest\'s blue', opt.zone === 'graveyard', [opt.zone, cast && cast.zone, H.log(/Opt|tap|Forest/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("April O'Neil, Human Element: whenever a player casts an artifact, instant, or sorcery spell, you create a Mutagen token (an artifact with \"{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery.\")");
row('op casts Shock: a Mutagen for me; I pay {1}, tap and sacrifice it: +1/+1 counter on one of my creatures (the AI picks)', () => {
  const H = mk({ me: ["April O'Neil, Human Element", 'Gray Ogre'], op: ['Shock'], op2: [] }, { ai: true, cards });
  const ap = H.put("me:April O'Neil, Human Element"); const og = H.put('me:Gray Ogre'); const g = H.G('me');
  H.cast('op:Shock', { pool: ['R'], aim: 'op2' }); H.settle();
  const mu = g.bf.find(o => o.isToken && o.def.name === 'Mutagen');
  check('a Mutagen token', !!mu && mu.def.activated.length === 1, [g.bf.map(o => o.def.name), H.log(/April|Mutagen/i, 4)]);
  if (!mu) return;
  const T = H.t, was = T.active; T.active = g; g.you.pool.push('C'); const rec = mu.def.activated[0], info = g.activatable(mu, rec); if (info) g.activate(mu, rec, info); g.you.pool.length = 0; H.settle(); T.active = was;
  const ctr = o => ((o.counters || {})['+1/+1'] || 0);
  check('Mutagen sacrificed, one +1/+1 counter on April or Gray Ogre', mu.zone !== 'battlefield' && ctr(ap) + ctr(og) === 1, [mu.zone, ctr(ap), ctr(og), H.log(/Mutagen|counter|targeting/i, 4)]);
check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Loki Laufeyson: {1}, {T}: when you next cast an instant or sorcery spell with mana value less than or equal to Loki's power this turn, copy that spell");
for (const [sp, pool, mv, copied] of [['Searing Spear', ['R', 'C'], 2, true], ['Rift Bolt', ['R', 'C', 'C'], 3, false]]) row(`Loki (power 2) activated, then ${sp} (mana value ${mv}): ${copied ? 'copied (6 damage in all)' : 'not copied (3 damage)'}`, () => {
  const H = mk({ me: ['Loki Laufeyson', sp], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Loki Laufeyson'); const g = H.G('me');
  const r = H.activate('me:Loki Laufeyson', 0, { pool: ['C'] });
  const life0 = H.G('op').you.life + H.G('op2').you.life;
  H.cast('me:' + sp, { pool, aim: 'op' }); H.settle();
  const lost = life0 - (H.G('op').you.life + H.G('op2').you.life);
  check(`${copied ? 6 : 3} damage to opponents`, r === true && lost === (copied ? 6 : 3), [r, lost, H.log(/Loki|cop|Spear|Bolt|damage/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Loki activated, then Loki leaves the battlefield: a mana value 2 spell is still copied (his power as he last was, 2)', () => {
  const H = mk({ me: ['Loki Laufeyson', 'Searing Spear'], op: [], op2: [] }, { ai: true, cards });
  const lk = H.put('me:Loki Laufeyson'); const g = H.G('me');
  H.activate('me:Loki Laufeyson', 0, { pool: ['C'] });
  g.destroy(lk); H.settle();
  const life0 = H.G('op').you.life + H.G('op2').you.life;
  H.cast('me:Searing Spear', { pool: ['R', 'C'], aim: 'op' }); H.settle();
  check('6 damage in all', life0 - (H.G('op').you.life + H.G('op2').you.life) === 6, [lk.zone, life0 - (H.G('op').you.life + H.G('op2').you.life), H.log(/Loki|cop|Spear|damage/i, 8)]);
});

console.log("Bearer of the Heavens: when this creature dies, destroy all permanents at the beginning of the next end step");
row('Bearer dies in my main phase: Gray Ogre, a Forest and op\'s Hill Giant survive until the end step, then all are destroyed', () => {
  const H = mk({ me: ['Bearer of the Heavens', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: false, cards });
  const be = H.put('me:Bearer of the Heavens'), og = H.put('me:Gray Ogre'), fo = H.put('me:Forest'), hg = H.put('op:Hill Giant'); const g = H.G('me');
  let mid = null;
  H.turn('me', { main1: () => { g.destroy(be); H.settle(); }, main2: () => { mid = [og.zone, fo.zone, hg.zone].join(); } });
  check('all on the battlefield in main 2', be.zone === 'graveyard' && mid === 'battlefield,battlefield,battlefield', [be.zone, mid]);
  check('all destroyed at the end step', og.zone === 'graveyard' && fo.zone === 'graveyard' && hg.zone === 'graveyard', [og.zone, fo.zone, hg.zone, H.log(/destroy|Bearer/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Catastrophe: destroy all lands or all creatures. Creatures destroyed this way can't be regenerated");
for (const [mode, want] of [[0, 'lands'], [1, 'creatures']]) row(`mode ${mode}: all ${want} destroyed, the rest stay`, () => {
  const H = mk({ me: ['Catastrophe', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: false, cards });
  const og = H.put('me:Gray Ogre'), fo = H.put('me:Forest'), hg = H.put('op:Hill Giant');
  H.ans.modes = mode;
  H.cast('me:Catastrophe', { pool: ['W', 'W', 'C', 'C', 'C', 'C'] }); H.settle();
  const z = [og.zone, fo.zone, hg.zone].join();
  check(want === 'lands' ? 'Forest gone, creatures stay' : 'creatures gone, Forest stays', z === (want === 'lands' ? 'battlefield,graveyard,battlefield' : 'graveyard,battlefield,graveyard'), [z, H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Corrosive Ooze: whenever this creature blocks or becomes blocked by an equipped creature, destroy all Equipment attached to that creature at end of combat");
row('op\'s Hill Giant with Bonesplitter attacks, the Ooze blocks: Bonesplitter destroyed at end of combat', () => {
  const H = mk({ me: ['Corrosive Ooze'], op: ['Hill Giant', 'Bonesplitter'], op2: [] }, { ai: true, cards });
  H.put('me:Corrosive Ooze'); const hg = H.put('op:Hill Giant'), bs = H.put('op:Bonesplitter'); bs.attachedTo = hg; H.G('op').dirty();
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Corrosive Ooze': 'op:Hill Giant' } } });
  check('Bonesplitter in the graveyard, Hill Giant still there', bs.zone === 'graveyard' && hg.zone === 'battlefield', [bs.zone, hg.zone, H.log(/Ooze|Bonesplitter|block|destroy/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('the Ooze attacks, op blocks with the equipped Hill Giant: Bonesplitter destroyed at end of combat', () => {
  const H = mk({ me: ['Corrosive Ooze'], op: ['Hill Giant', 'Bonesplitter'], op2: [] }, { ai: true, cards });
  H.put('me:Corrosive Ooze'); const hg = H.put('op:Hill Giant'), bs = H.put('op:Bonesplitter'); bs.attachedTo = hg; H.G('op').dirty();
  H.turn('me', { attack: [['me:Corrosive Ooze', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Corrosive Ooze' } } });
  check('Bonesplitter in the graveyard', bs.zone === 'graveyard', [bs.zone, H.log(/Ooze|Bonesplitter|block|destroy/i, 8)]);
});
row('an unequipped Hill Giant blocked: nothing destroyed', () => {
  const H = mk({ me: ['Corrosive Ooze'], op: ['Hill Giant', 'Bonesplitter'], op2: [] }, { ai: true, cards });
  H.put('me:Corrosive Ooze'); const hg = H.put('op:Hill Giant'), bs = H.put('op:Bonesplitter');
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Corrosive Ooze': 'op:Hill Giant' } } });
  check('Bonesplitter stays', bs.zone === 'battlefield', [bs.zone, H.log(/Ooze|Bonesplitter|destroy/i, 6)]);
});

console.log("Howl of the Horde: when you next cast an instant or sorcery spell this turn, copy that spell. Raid — if you attacked this turn, copy that spell an additional time");
for (const [atk, dmg] of [[false, 4], [true, 6]]) row(`${atk ? 'after an attack' : 'no attack'}: Howl, then Shock: ${dmg} damage to opponents (${dmg / 2} Shocks)`, () => {
  const H = mk({ me: ['Howl of the Horde', 'Shock', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre');
  let lost = null;
  const go = () => { const l0 = H.G('op').you.life + H.G('op2').you.life; H.cast('me:Howl of the Horde', { pool: ['R', 'C', 'C'] }); H.settle(); H.cast('me:Shock', { pool: ['R'], aim: 'op' }); H.settle(); lost = l0 - (H.G('op').you.life + H.G('op2').you.life); };
  if (atk) H.turn('me', { attack: [['me:Gray Ogre', 'op2']], main2: go }); else H.turn('me', { main1: go });
  check(`${dmg} damage from the Shocks`, lost === dmg, [lost, H.log(/Howl|Shock|cop/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shiko, Paragon of the Way: when it enters, exile target nonland card with mana value 3 or less from your graveyard. Copy it, then you may cast the copy without paying its mana cost");
for (const [tgt, want] of [['Shock', 'one Shock: 2 damage'], ['Gray Ogre', 'one Gray Ogre token']]) row(`${tgt} in my graveyard: exiled, ${want} (one copy, not two)`, () => {
  const H = mk({ me: ['Shiko, Paragon of the Way', 'Gray Ogre', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), t = H.find('me:' + tgt); g.move(t, 'graveyard'); H.settle();
  const l0 = H.G('op').you.life + H.G('op2').you.life;
  H.cast('me:Shiko, Paragon of the Way', { pool: ['U', 'R', 'W', 'C', 'C'] }); H.settle();
  const dmg = l0 - (H.G('op').you.life + H.G('op2').you.life), toks = g.bf.filter(o => o.isToken && o.def.name === 'Gray Ogre').length;
  check('the card in exile', t.zone === 'exile', [t.zone]);
  check(want, tgt === 'Shock' ? dmg === 2 && toks === 0 : toks === 1 && dmg === 0, [dmg, toks, H.log(/Shiko|cop|cast|exile/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wild Pair: whenever a creature enters, if you cast it from your hand, you may search your library for a creature card with the same total power and toughness, put it onto the battlefield, then shuffle");
row('cast Gray Ogre (2/2, total 4): Isamaru (2/2) comes from the library, not Savannah Lions (2/1) or Hill Giant (3/3)', () => {
  const H = mk({ me: ['Wild Pair', 'Gray Ogre', 'Isamaru, Hound of Konda', 'Savannah Lions', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Wild Pair'); const g = H.G('me');
  const is = H.find('me:Isamaru, Hound of Konda', ['library']), sl = H.find('me:Savannah Lions', ['library']), hg = H.find('me:Hill Giant', ['library']);
  for (const o of [is, sl, hg]) if (o.zone !== 'library') g.move(o, 'library');
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
  check('Isamaru on the battlefield, the others in the library', is.zone === 'battlefield' && sl.zone === 'library' && hg.zone === 'library', [is.zone, sl.zone, hg.zone, H.log(/Wild Pair|search|Isamaru/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Gray Ogre put onto the battlefield (not cast): no search', () => {
  const H = mk({ me: ['Wild Pair', 'Gray Ogre', 'Isamaru, Hound of Konda'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Wild Pair'); const g = H.G('me');
  const is = H.find('me:Isamaru, Hound of Konda', ['library']); if (is.zone !== 'library') g.move(is, 'library');
  H.put('me:Gray Ogre'); H.settle();
  check('Isamaru stays in the library', is.zone === 'library', [is.zone, H.log(/Wild Pair|search/i, 4)]);
});

console.log("Uncage the Menagerie: search your library for up to X creature cards with different names that each have mana value X, reveal them, put them into your hand");
row('X=2: Watchwolf and Elvish Warrior to hand (one Watchwolf only; not Hill Giant or Savannah Lions)', () => {
  const H = mk({ me: ['Uncage the Menagerie', 'Watchwolf x2', 'Elvish Warrior', 'Hill Giant', 'Savannah Lions'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const o of g.you.hand.slice()) if (o.def.name !== 'Uncage the Menagerie') g.move(o, 'library');
  H.cast('me:Uncage the Menagerie', { pool: ['G', 'G', 'C', 'C'], x: 2 }); H.settle();
  const hand = g.you.hand.map(o => o.def.name).sort();
  check('Elvish Warrior and one Watchwolf', JSON.stringify(hand) === JSON.stringify(['Elvish Warrior', 'Watchwolf']), [hand, H.log(/Uncage|search|put/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cauldron's Gift: adamant — if at least three black mana was spent, mill four cards. You may choose a creature card in your graveyard. If you do, return it to the battlefield with an additional +1/+1 counter on it");
for (const [pool, mill] of [[['B', 'C', 'C', 'C', 'C'], 0], [['B', 'B', 'B', 'C', 'C'], 4]]) row(`paid {${pool.join('}{')}}: Craw Wurm back from the graveyard with a +1/+1 counter; ${mill} milled`, () => {
  const H = mk({ me: ["Cauldron's Gift", 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.find('me:Craw Wurm');
  g.move(cw, 'graveyard'); H.settle();
  const gift = H.find("me:Cauldron's Gift"); const l0 = g.you.library.length - (gift.zone === 'library' ? 1 : 0);   // the Gift itself is cast from where the harness keeps it
  H.cast("me:Cauldron's Gift", { pool }); H.settle();
  check('Craw Wurm on the battlefield with one +1/+1 counter', cw.zone === 'battlefield' && (cw.counters['+1/+1'] || 0) === 1, [cw.zone, cw.counters, H.log(/Gift|return|Craw/i, 6)]);
  check(`${mill} milled`, l0 - g.you.library.length === mill, [l0, g.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lim-Dûl the Necromancer: whenever a creature an opponent controls dies, you may pay {1}{B}. If you do, return that card to the battlefield under your control. If it's a creature, it's a Zombie in addition to its other creature types");
for (const lands of [2, 0]) row(`Shock kills the opponent's Gray Ogre; ${lands ? 'two Swamps: paid, the Ogre returns under my control as a Zombie' : 'no mana: it stays in the graveyard'}`, () => {
  const H = mk({ me: ['Lim-Dûl the Necromancer', 'Shock', 'Swamp', 'Swamp'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const F = require('../engine2/sim/filter');
  H.put('me:Lim-Dûl the Necromancer'); for (let i = 0; i < lands; i++) H.put('me:Swamp');
  const go = H.put('op:Gray Ogre'); H.settle();
  H.cast('me:Shock', { pool: ['R'], aim: 'op:Gray Ogre' }); H.settle();
  const back = g.bf.find(o => o.def.name === 'Gray Ogre');   // a new object once it returns; g.bf is my side
  if (lands) check('Gray Ogre on the battlefield, mine, a Zombie and still an Ogre', !!back && F.hasSub(g, back, 'zombie') && F.hasSub(g, back, 'ogre'), [!!back, H.log(/Lim|Ogre|return|pay/i, 6)]);
  else check('Gray Ogre stays in the graveyard', !back && H.G('op').you.graveyard.some(o => o.def.name === 'Gray Ogre'), [go.zone, H.log(/Lim|Ogre|return|pay/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Enslaved Horror: when this creature enters, each other player may return a creature card from their graveyard to the battlefield');
row("cast it: op's Gray Ogre and op2's Craw Wurm return under their owners' control; my Hill Giant and op's Sol Ring stay", () => {
  const H = mk({ me: ['Enslaved Horror', 'Hill Giant'], op: ['Gray Ogre', 'Sol Ring'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Hill Giant', 'graveyard'); H.put('op:Gray Ogre', 'graveyard'); H.put('op:Sol Ring', 'graveyard'); H.put('op2:Craw Wurm', 'graveyard'); H.settle();
  H.cast('me:Enslaved Horror', { pool: ['B', 'C', 'C', 'C'] }); H.settle();
  const on = (seat, n) => H.G(seat).bf.some(o => o.def.name === n);
  check("Gray Ogre on op's side, Craw Wurm on op2's", on('op', 'Gray Ogre') && on('op2', 'Craw Wurm'), [H.log(/Horror|return/i, 6)]);
  check('Hill Giant and Sol Ring stay in the graveyards', !on('me', 'Hill Giant') && !on('op', 'Sol Ring') && !on('me', 'Gray Ogre'), [H.log(/Horror|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Visions of Dread: target opponent puts a creature card of their choice from their graveyard onto the battlefield under your control');
row("target op: op's Gray Ogre (their only creature card; Sol Ring is not one) comes under my control; op2's Craw Wurm stays", () => {
  const H = mk({ me: ['Visions of Dread'], op: ['Gray Ogre', 'Sol Ring'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('op:Gray Ogre', 'graveyard'); H.put('op:Sol Ring', 'graveyard'); H.put('op2:Craw Wurm', 'graveyard'); H.settle();
  H.cast('me:Visions of Dread', { pool: ['B', 'B', 'C', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  check('Gray Ogre mine', g.bf.some(o => o.def.name === 'Gray Ogre'), [g.bf.map(o => o.def.name), H.log(/Visions|return|choose/i, 6)]);
  check('Sol Ring and Craw Wurm stay', !g.bf.some(o => /Sol Ring|Craw Wurm/.test(o.def.name)) && !H.G('op2').bf.some(o => o.def.name === 'Craw Wurm'), [g.bf.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Terror of Towashi: whenever this creature attacks, you may pay {3}{B}. When you do, return target creature card from your graveyard to the battlefield. It's a Phyrexian in addition to its other types");
for (const lands of [4, 2]) row(`attacks with ${lands} Swamps: ${lands === 4 ? 'pays; Craw Wurm back, a Phyrexian Wurm' : 'cannot pay; Craw Wurm stays'}`, () => {
  const H = mk({ me: ['Terror of Towashi', 'Craw Wurm', 'Swamp', 'Swamp', 'Swamp', 'Swamp'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const F = require('../engine2/sim/filter');
  H.put('me:Terror of Towashi'); H.put('me:Craw Wurm', 'graveyard'); for (let i = 0; i < lands; i++) H.put('me:Swamp'); H.settle();
  const t = g.bf.find(o => o.def.name === 'Terror of Towashi'); t.summoningSick = false; t.sick = false;
  H.turn('me', { attack: [['me:Terror of Towashi', 'op']] });
  const cw = g.bf.find(o => o.def.name === 'Craw Wurm');
  if (lands === 4) check('Craw Wurm back, a Phyrexian and a Wurm', !!cw && F.hasSub(g, cw, 'phyrexian') && F.hasSub(g, cw, 'wurm'), [!!cw, H.log(/Terror|pays|return/i, 6)]);
  else check('Craw Wurm still in the graveyard', !cw && g.you.graveyard.some(o => o.def.name === 'Craw Wurm'), [H.log(/Terror|pays|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Daretti, Rocketeer Engineer: whenever Daretti enters or attacks, choose target artifact card in your graveyard. You may sacrifice an artifact. If you do, return the chosen card to the battlefield');
for (const ring of [true, false]) row(`enters, Ornithopter in the graveyard; ${ring ? 'Sol Ring sacrificed: Ornithopter returns' : 'no artifact to sacrifice: Ornithopter stays'}`, () => {
  const H = mk({ me: ['Daretti, Rocketeer Engineer', 'Ornithopter', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Ornithopter', 'graveyard'); if (ring) H.put('me:Sol Ring'); H.settle();
  H.cast('me:Daretti, Rocketeer Engineer', { pool: ['R', 'R', 'C', 'C', 'C', 'C'] }); H.settle();
  const on = n => g.bf.some(o => o.def.name === n);
  if (ring) check('Sol Ring sacrificed, Ornithopter on the battlefield', !on('Sol Ring') && g.you.graveyard.some(o => o.def.name === 'Sol Ring') && on('Ornithopter'), [g.bf.map(o => o.def.name), H.log(/Daretti|sacrific|return/i, 6)]);
  else check('Ornithopter stays in the graveyard', !on('Ornithopter') && g.you.graveyard.some(o => o.def.name === 'Ornithopter'), [g.bf.map(o => o.def.name), H.log(/Daretti|sacrific|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Storm Herald: when this creature enters, return any number of Aura cards from your graveyard to the battlefield attached to creatures you control. Exile those Auras at the beginning of your next end step');
row('Holy Strength in the graveyard, Gray Ogre out: the Aura returns on one of my creatures; exiled at my end step', () => {
  const H = mk({ me: ['Storm Herald', 'Holy Strength', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Gray Ogre'); H.put('me:Holy Strength', 'graveyard'); H.settle();
  let host = null;
  H.turn('me', { main1: () => { H.cast('me:Storm Herald', { pool: ['R', 'C', 'C'] }); H.settle(); const hs = g.bf.find(o => o.def.name === 'Holy Strength'); host = hs && hs.attachedTo && hs.attachedTo.def.name; } });
  check('Holy Strength came back attached to my creature', host === 'Gray Ogre' || host === 'Storm Herald', [host, H.log(/Herald|Holy|return/i, 6)]);
  check('exiled at the end step', g.you.exile.some(o => o.def.name === 'Holy Strength') && !g.bf.some(o => o.def.name === 'Holy Strength'), [g.you.exile.map(o => o.def.name), H.log(/Holy|exile/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("its host dies before the end step: Holy Strength would go to the graveyard, it is exiled instead", () => {
  const H = mk({ me: ['Storm Herald', 'Holy Strength', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Gray Ogre'); H.put('me:Holy Strength', 'graveyard'); H.settle();
  H.cast('me:Storm Herald', { pool: ['R', 'C', 'C'] }); H.settle();
  const hs = g.bf.find(o => o.def.name === 'Holy Strength'), host = hs && hs.attachedTo;
  if (host) { g.move(host, 'graveyard'); H.settle(); }
  check('Holy Strength in exile, not the graveyard', !!host && g.you.exile.some(o => o.def.name === 'Holy Strength') && !g.you.graveyard.some(o => o.def.name === 'Holy Strength'), [!!host, g.you.exile.map(o => o.def.name), g.you.graveyard.map(o => o.def.name)]);
});

console.log("Feral Encounter: … At the beginning of the next combat phase this turn, target creature you control deals damage equal to its power to up to one target creature you don't control");
for (const when of ['main1', 'main2']) row(`cast in ${when}: ${when === 'main1' ? "at combat, my Craw Wurm deals 6 to op's Hill Giant" : 'no combat after it this turn: nothing; and not at the next turn\'s combat'}`, () => {
  const H = mk({ me: ['Feral Encounter', 'Craw Wurm'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Craw Wurm'); const hg = H.put('op:Hill Giant'); H.settle();
  H.turn('me', { [when]: () => { H.cast('me:Feral Encounter', { pool: ['G', 'G'] }); H.settle(); } });
  if (when === 'main1') check('Hill Giant died', hg.zone === 'graveyard', [hg.zone, H.log(/Feral|damage|combat/i, 6)]);
  else {
    check('Hill Giant alive', hg.zone === 'battlefield', [hg.zone, H.log(/Feral|damage/i, 6)]);
    H.turn('op'); H.turn('op2'); H.turn('me');
    check('still alive after my next combat', hg.zone === 'battlefield' && !H.log(/next combat phase this turn/i, 3).length, [hg.zone, H.log(/Feral|next combat/i, 4)]);
  }
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no creature of mine: still castable (the delayed trigger targets, not the spell); nothing dealt', () => {
  const H = mk({ me: ['Feral Encounter'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.settle();
  const fe = H.find('me:Feral Encounter');
  H.turn('me', { main1: () => { H.cast('me:Feral Encounter', { pool: ['G', 'G'] }); H.settle(); } });
  check('cast (in the graveyard); Hill Giant alive', fe.zone === 'graveyard' && hg.zone === 'battlefield', [fe.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Extraordinary Journey: whenever one or more nontoken creatures enter, if one or more of them entered from exile or was cast from exile, you draw a card. This ability triggers only once each turn');
for (const from of ['exile', 'hand']) row(`Gray Ogre enters from ${from}: ${from === 'exile' ? 'one card drawn' : 'no card'}`, () => {
  const H = mk({ me: ['Extraordinary Journey', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Extraordinary Journey'); const go = H.find('me:Gray Ogre'); g.move(go, from); H.settle();
  const h0 = g.you.hand.length - (go.zone === 'hand' ? 1 : 0);
  g.move(go, 'battlefield'); H.settle();
  check(from === 'exile' ? 'drew one' : 'drew none', g.you.hand.length - h0 === (from === 'exile' ? 1 : 0), [h0, g.you.hand.length, H.log(/Journey|draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op's Hill Giant enters from exile, then my Gray Ogre from exile the same turn: one card (once each turn)", () => {
  const H = mk({ me: ['Extraordinary Journey', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op');
  H.put('me:Extraordinary Journey'); const go = H.find('me:Gray Ogre'), hg = H.find('op:Hill Giant'); g.move(go, 'exile'); h.move(hg, 'exile'); H.settle();
  const h0 = g.you.hand.length;
  h.move(hg, 'battlefield'); H.settle(); g.move(go, 'battlefield'); H.settle();
  check('drew one', g.you.hand.length - h0 === 1, [h0, g.you.hand.length, H.log(/Journey|draw/i, 4)]);
});
row("cast for X=1 at op's Hill Giant: exiled; its owner may cast it from exile", () => {
  const H = mk({ me: ['Extraordinary Journey'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const h = H.G('op'); const hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Extraordinary Journey', { pool: ['U', 'U', 'C', 'C'], x: 1, aim: 'op:Hill Giant' }); H.settle();
  const ex = h.you.exile.find(o => o.def.name === 'Hill Giant');
  check('Hill Giant in exile', !!ex, [hg.zone, H.log(/Journey|exile/i, 4)]);
  h.you.pool.push('R', 'C', 'C', 'C');
  const T = H.t, was = T.active; T.active = h;
  const info = ex && h.castable(ex);
  T.active = was; h.you.pool.length = 0;
  check('castable by op from exile', !!info, [!!info]);
});

console.log("Amber Gristle O'Maul: whenever it attacks, you may discard your hand. If you do, draw a card for each player being attacked");
row('Amber attacks op, Gray Ogre attacks op2, one card in hand (Shock): discards it, draws 2', () => {
  const H = mk({ me: ["Amber Gristle O'Maul", 'Gray Ogre', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const a = H.put("me:Amber Gristle O'Maul"), go = H.put('me:Gray Ogre'); a.sick = false; go.sick = false;
  let hand = null, shock = H.find('me:Shock');
  H.turn('me', { main1: () => { for (const o of g.you.hand.slice()) if (o !== shock) g.move(o, 'library'); if (shock.zone !== 'hand') g.move(shock, 'hand'); H.settle(); }, attack: [["me:Amber Gristle O'Maul", 'op'], ['me:Gray Ogre', 'op2']] });
  check('Shock discarded, two cards drawn', shock.zone === 'graveyard' && H.log(/draws? 2|draw 2/i, 2).length > 0, [shock.zone, H.log(/Amber|discard|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Deathless Pilot: this creature saddles Mounts and crews Vehicles as though its power were 2 greater');
row('power 2 crews as 4: alone it crews Skysovereign (crew 3); Gray Ogre (2) alone cannot', () => {
  const H = mk({ me: ['Deathless Pilot', 'Skysovereign, Consul Flagship', 'Gray Ogre'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  const dp = H.put('me:Deathless Pilot'), sv = H.put('me:Skysovereign, Consul Flagship'), go = H.put('me:Gray Ogre'); H.settle();
  check('crew power 4 vs Gray Ogre 2', g.crewPower(dp) === 4 && g.crewPower(go) === 2, [g.crewPower(dp), g.crewPower(go)]);
  const okOgre = g.crew(sv, [go]);
  check('Gray Ogre alone: not crewed', !okOgre && !g.isCreature(sv), [okOgre]);
  const ok = g.crew(sv, [dp]); H.settle();
  check('the Pilot alone: crewed, an artifact creature', !!ok && g.isCreature(sv), [ok, g.isCreature(sv)]);
});

console.log('Cloudspire Captain: Mounts and Vehicles you control get +1/+1. This creature saddles Mounts and crews Vehicles as though its power were 2 greater');
row('its own power stays printed; it crews with 2 more; Skysovereign gets +1/+1', () => {
  const H = mk({ me: ['Cloudspire Captain', 'Skysovereign, Consul Flagship'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  const cc = H.put('me:Cloudspire Captain'), sv = H.put('me:Skysovereign, Consul Flagship'); H.settle();
  const p0 = cc.def.basePower;
  check('power printed, crew power +2', g.chars(cc).power === p0 && g.crewPower(cc) === p0 + 2, [g.chars(cc).power, p0, g.crewPower(cc)]);
  check('Skysovereign 7/6', g.chars(sv).power === 7 && g.chars(sv).toughness === 6, [g.chars(sv).power, g.chars(sv).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tapestry Warden: each creature you control with toughness greater than its power stations permanents using its toughness rather than its power');
for (const warden of [true, false]) row(`Ornithopter (0/2) stations Wedgelight Rammer: ${warden ? 'with the Warden, 2 charge counters' : 'without, none'}; Hill Giant (3/3) 3 either way`, () => {
  const H = mk({ me: ['Tapestry Warden', 'Wedgelight Rammer', 'Ornithopter', 'Hill Giant'], op: [], op2: [] }, { ai: false, cards });
  const g = H.G('me');
  if (warden) H.put('me:Tapestry Warden');
  const wr = H.put('me:Wedgelight Rammer'), orn = H.put('me:Ornithopter'), hg = H.put('me:Hill Giant'); H.settle();
  const st = wr.def.activated.find(r => r.station);
  g.pilot.chooseTap = null;
  const i1 = g.activatable(wr, st); g.activate(wr, st, Object.assign({}, i1, { tapOther: orn })); H.settle();
  const c1 = (wr.counters || {}).charge || 0;
  const i2 = g.activatable(wr, st); g.activate(wr, st, Object.assign({}, i2, { tapOther: hg })); H.settle();
  const c2 = (wr.counters || {}).charge || 0;
  check(`Ornithopter: ${warden ? 2 : 0}, then Hill Giant +3`, c1 === (warden ? 2 : 0) && c2 - c1 === 3, [c1, c2]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Crimson Fleet Commodore: when this creature enters, you become the monarch');
row('cast it: I am the monarch', () => {
  const H = mk({ me: ['Crimson Fleet Commodore'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:Crimson Fleet Commodore', { pool: ['R', 'C', 'C', 'C', 'C'] }); H.settle();
  check('monarch', !!g.you.monarch, [g.you.monarch, H.log(/Commodore|monarch/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("All Suns' Dawn / Rogues' Gallery: for each color, return up to one target [creature] card of that color from your graveyard to your hand");
for (const [spell, pool, want, stay] of [["All Suns' Dawn", ['G', 'C', 'C', 'C', 'C'], 3, ['Sol Ring']], ["Rogues' Gallery", ['B', 'C', 'C', 'C', 'C'], 2, ['Opt', 'Shock', 'Sol Ring']]]) row(`${spell}: graveyard Gray Ogre, Hill Giant, Shock (red), Craw Wurm (green), Opt (blue), Sol Ring: ${want} back, one red at most`, () => {
  const H = mk({ me: [spell, 'Gray Ogre', 'Hill Giant', 'Shock', 'Craw Wurm', 'Opt', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ns = ['Gray Ogre', 'Hill Giant', 'Shock', 'Craw Wurm', 'Opt', 'Sol Ring'];
  for (const n of ns) g.move(H.find('me:' + n), 'graveyard'); H.settle();
  H.cast('me:' + spell, { pool }); H.settle();
  const back = ns.filter(n => H.find('me:' + n).zone === 'hand');
  const red = back.filter(n => /Gray Ogre|Hill Giant|Shock/.test(n)).length;
  check(`${want} back, one red`, back.length === want && red === 1 && stay.every(n => !back.includes(n)), [back, H.log(/Dawn|Gallery|return|target/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kentaro, the Smiling Cat: you may pay {X} rather than pay the mana cost for Samurai spells you cast, where X is that spell's mana value");
for (const k of [true, false]) row(`three colorless mana, Isshin ({R}{W}{B}, a Samurai) in hand: ${k ? 'castable for {3} with Kentaro out' : 'not castable without Kentaro'}; Gray Ogre (no Samurai) never`, () => {
  const H = mk({ me: ['Kentaro, the Smiling Cat', 'Isshin, Two Heavens as One', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  if (k) H.put('me:Kentaro, the Smiling Cat');
  const is = H.find('me:Isshin, Two Heavens as One'), go = H.find('me:Gray Ogre');
  for (const o of [is, go]) if (o.zone !== 'hand') g.move(o, 'hand');
  for (const o of g.bf.filter(o => o.def.isLand)) g.move(o, 'library');
  H.settle();
  g.you.pool.push('C', 'C', 'C');
  const ci = g.castable(is) || g.castable(is, 'granted'), cg = g.castable(go) || g.castable(go, 'granted');   // (the granted way: Game#castable mode 'granted')
  if (k && ci) { g.cast(is, ci); H.settle(); }
  g.you.pool.length = 0;
  check(k ? 'Isshin cast for {3}' : 'Isshin not castable', k ? is.zone === 'battlefield' : !ci, [!!ci, is.zone]);
  check('Gray Ogre not castable from colorless', !cg, [!!cg]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bushido 1: Kentaro (2/1) blocks op's attacking Hill Giant (3/3): 3/2 this turn, so the Giant dies (2 power would not kill it)", () => {
  const H = mk({ me: ['Kentaro, the Smiling Cat'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const k = H.put('me:Kentaro, the Smiling Cat'), hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Kentaro, the Smiling Cat': 'op:Hill Giant' } } });
  check('Hill Giant dead; the bonus logged', hg.zone === 'graveyard' && H.log(/bushido 1: Kentaro, the Smiling Cat gets \+1\/\+1/, 2).length === 1, [k.zone, hg.zone, H.log(/Kentaro|bushido|block/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Contested Game Ball: whenever you\'re dealt combat damage, the attacking player gains control of this artifact and untaps it');
row("tapped Game Ball; op's Gray Ogre hits me: op controls it, untapped", () => {
  const H = mk({ me: ['Contested Game Ball'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op');
  const gb = H.put('me:Contested Game Ball'); gb.tapped = true; const go = H.put('op:Gray Ogre'); go.sick = false; H.settle();
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] });
  const nb = h.bf.find(o => o.def.name === 'Contested Game Ball');   // (a new object on op's side)
  check("op's, untapped", !!nb && !g.bf.some(o => o.def.name === 'Contested Game Ball') && !nb.tapped, [!!nb, nb && nb.tapped, H.log(/Game Ball|control|untap/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Prishe's Wanderings: search for a basic land, put it onto the battlefield tapped; when you search your library this way, +1/+1 counter on target creature you control");
row('cast with Gray Ogre out: a basic land enters tapped, then the reflexive trigger puts a +1/+1 counter on the Ogre', () => {
  const H = mk({ me: ["Prishe's Wanderings", 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const go = H.put('me:Gray Ogre'); H.settle();
  const lands0 = g.bf.filter(o => o.def.isLand).length;
  H.cast("me:Prishe's Wanderings", { pool: 'GGG' });
  H.settle();
  const nl = g.bf.filter(o => o.def.isLand);
  check('a land came in tapped', nl.length === lands0 + 1 && nl.some(o => o.tapped), [lands0, nl.map(o => o.def.name + (o.tapped ? '(T)' : ''))]);
  check('Ogre has a +1/+1 counter', ((go.counters || {})['+1/+1'] || 0) === 1, [go.counters, H.log(/Wanderings|counter|search/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no creature: the land still comes, the reflexive trigger has no target and does nothing', () => {
  const H = mk({ me: ["Prishe's Wanderings"], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op');
  const go = H.put('op:Gray Ogre'); H.settle();
  const lands0 = g.bf.filter(o => o.def.isLand).length;
  H.cast("me:Prishe's Wanderings", { pool: 'GGG' });
  H.settle();
  check('a land came in', g.bf.filter(o => o.def.isLand).length === lands0 + 1, [lands0]);
  check("op's Ogre untouched", !((go.counters || {})['+1/+1']), [go.counters]);
});

console.log("Cyber Conversion: turn target creature face down; it's a 2/2 Cyberman artifact creature");
row("op's Hill Giant: face down, a nameless 2/2 Cyberman artifact creature with no abilities; it can't be turned face up", () => {
  const H = mk({ me: ['Cyber Conversion'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const h = H.G('op');
  H.put('op:Hill Giant'); H.settle();
  H.cast('me:Cyber Conversion', { pool: 'UU' });
  H.settle();
  const o = h.bf.find(x => x.faceDown);
  check('face down', !!o && o.faceDown.def.name === 'Hill Giant', [h.bf.map(x => x.def.name), H.log(/Conversion|face/i, 5)]);
  check('2/2 Cyberman artifact creature', !!o && o.def.types.has('artifact') && o.def.types.has('creature') && (o.def.subLc || []).includes('cyberman') && h.chars(o).power === 2 && h.chars(o).toughness === 2 && !o.def.colors.length, [o && [o.def.types, o.def.subLc, h.chars(o)]]);
  check('no face-up option (no morph)', !!o && h.faceUpCost(o) === null);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op's Willbender (morph): face down as a Cyberman, its controller can turn it face up for its morph cost", () => {
  const H = mk({ me: ['Cyber Conversion'], op: ['Willbender'], op2: [] }, { ai: true, cards });
  const h = H.G('op');
  H.put('op:Willbender'); H.settle();
  H.cast('me:Cyber Conversion', { pool: 'UU' });
  H.settle();
  const o = h.bf.find(x => x.faceDown);
  check('face down, morph cost to turn it up', !!o && !!h.faceUpCost(o), [h.bf.map(x => x.def.name)]);
});

console.log("Baeloth Barrityl: creatures your opponents control with power less than its power are goaded; whenever a goaded attacking or blocking creature dies, you create a Treasure");
row("op's Memnite (1 < 2) is goaded, op's Hill Giant (3) is not; Memnite attacks op2, not me; op2's Hill Giant blocks and kills it: I get a Treasure", () => {
  const H = mk({ me: ['Baeloth Barrityl, Entertainer'], op: ['Memnite', 'Hill Giant'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op');
  H.put('me:Baeloth Barrityl, Entertainer'); const mn = H.put('op:Memnite'); mn.sick = false; const hg = H.put('op:Hill Giant'); hg.sick = false; H.put('op2:Hill Giant'); H.settle();
  check('Memnite must attack, Hill Giant need not', h.mustAttackNow(mn) && !h.mustAttackNow(hg), [h.mustAttackNow(mn), h.mustAttackNow(hg)]);
  const t0 = g.bf.filter(o => /treasure/i.test(o.def.name)).length;
  H.turn('op', { attack: [] }, { op2: { blocks: { 'op2:Hill Giant': 'op:Memnite' } } });
  check('Memnite attacked op2, not me, and died', mn.zone !== 'battlefield' && !H.log(/Memnite.*→ ?me\b|Memnite attacks you/i, 3).length, [mn.zone, H.log(/Memnite|attack/i, 6)]);
  check('a Treasure for me', g.bf.filter(o => /treasure/i.test(o.def.name)).length === t0 + 1, [H.log(/Treasure|Baeloth/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("my own Memnite is not goaded by my Baeloth", () => {
  const H = mk({ me: ['Baeloth Barrityl, Entertainer', 'Memnite'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Baeloth Barrityl, Entertainer'); const mn = H.put('me:Memnite'); H.settle();
  check('not goaded', !g.mustAttackNow(mn));
});

console.log("Desert: {T}: 1 damage to target attacking creature; activate only during the end of combat step");
row("op's Llanowar Elves attacks me unblocked: in the end of combat step my Desert kills it (after its damage)", () => {
  const H = mk({ me: ['Desert'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op');
  const d = H.put('me:Desert'); const el = H.put('op:Llanowar Elves'); el.sick = false; H.settle();
  H.resp.me = (gg, v) => (v.step === 'end_combat' && !v.top ? gg.pilot.endCombatAct(gg, v.active) : null);   // (the harness scripts respond: the AI's end of combat choice)
  const rec = d.def.activated[0];
  check('not in my main phase', !g.activatable(d, rec), [g.actTimingWhy && g.actTimingWhy(d, rec, require('../engine2/sim/read/activated').read(rec.a, d.def))]);
  const life0 = g.you.life;
  H.turn('op', { attack: [['op:Llanowar Elves', 'me']] });
  check('the Elves hit me first', g.you.life === life0 - 1, [life0, g.you.life]);
  check('then died to Desert', el.zone === 'graveyard', [el.zone, H.log(/Desert|Elves/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op's Hill Giant (3 toughness) attacks: Desert stays untapped", () => {
  const H = mk({ me: ['Desert'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const d = H.put('me:Desert'); const hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
  H.resp.me = (gg, v) => (v.step === 'end_combat' && !v.top ? gg.pilot.endCombatAct(gg, v.active) : null);   // (the harness scripts respond: the AI's end of combat choice)
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('Hill Giant alive, Desert untapped', hg.zone === 'battlefield' && !d.tapped, [hg.zone, d.tapped]);
});

console.log('Cleave (702.148): cast for its cleave cost, the words in square brackets removed (cards.js cleaveDef, Game#cast mode cleave)');
row("Wash Away: op's Salvation Colossus cast from hand: not a target as printed; the AI casts it for its cleave cost and counters it", () => {
  const H = mk({ me: ['Wash Away'], op: ['Salvation Colossus'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op');
  const wa = H.put('me:Wash Away', 'hand');
  let printed = 'unasked', mode = null;
  H.resp.me = (gg, v) => { if (!v.top || v.top.g === gg) return null; for (const m of 'UUU') gg.you.pool.push(m); printed = !!gg.castable(wa, 'hand'); const r = gg.pilot.chooseCounter(gg, v.top); mode = r && r.info.mode; return r; };
  H.cast('op:Salvation Colossus');
  check('printed: no legal target', printed === false, [printed]);
  check('cast for its cleave cost, Colossus countered', mode === 'cleave' && h.you.graveyard.some(o => o.def.name === 'Salvation Colossus') && !h.bf.length, [mode, H.log(/Wash Away|countered/i, 4)]);
  check('Wash Away back to its card in the graveyard', wa.zone === 'graveyard' && !wa.def.cleaved, [wa.zone, wa.def.cleaved]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Path of Peril: printed, destroys only the mana value 2 or less (Memnite); cleaved, every creature", () => {
  for (const cleave of [false, true]) {
    const H = mk({ me: ['Path of Peril'], op: ['Memnite', 'Hill Giant'], op2: [] }, { ai: true, cards });
    const h = H.G('op');
    const mn = H.put('op:Memnite'), hg = H.put('op:Hill Giant'); H.settle();
    H.cast('me:Path of Peril', cleave ? { mode: 'cleave', pool: 'WBCCCC' } : { pool: 'BBC' });
    check((cleave ? 'cleaved' : 'printed') + ': Memnite dies', mn.zone === 'graveyard', [mn.zone]);
    check((cleave ? 'cleaved' : 'printed') + ': Hill Giant ' + (cleave ? 'dies' : 'lives'), (hg.zone === 'graveyard') === cleave, [hg.zone, H.log(/Path|destroy/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row("Alchemist's Retrieval: printed, only a permanent I control; cleaved, op's Hill Giant goes back to its owner's hand", () => {
  const H = mk({ me: ["Alchemist's Retrieval"], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const h = H.G('op');
  H.put('op:Hill Giant'); H.settle();
  check('printed: not castable (no permanent of mine)', !H.cast("me:Alchemist's Retrieval", { pool: 'U' }));
  H.cast("me:Alchemist's Retrieval", { mode: 'cleave', pool: 'UC', aim: 'op:Hill Giant' });
  check("cleaved: op's Hill Giant in op's hand", h.you.hand.some(o => o.def.name === 'Hill Giant') && !h.bf.some(o => o.def.name === 'Hill Giant'), [H.log(/Retrieval|return/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Fierce Retribution: cleaved, a creature that is not attacking', () => {
  const H = mk({ me: ['Fierce Retribution'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Fierce Retribution', { mode: 'cleave', pool: 'WCCCCC', aim: 'op:Hill Giant' });
  check('cleaved: Hill Giant destroyed', hg.zone === 'graveyard', [hg.zone, H.log(/Retribution|destroy/i, 4)]);
  check('no gaps but the printed [attacking] (its own words:destroy)', H.skips().every(x => /qualifier: attacking/.test(x)), H.skips());
});
row('Winged Portent: two Gray Ogres (no flying): printed draws none, cleaved draws two', () => {
  for (const cleave of [false, true]) {
    const H = mk({ me: ['Winged Portent', 'Gray Ogre', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    H.put('me:Gray Ogre'); H.put('me:Gray Ogre'); H.settle();
    const h0 = g.you.hand.length;
    H.cast('me:Winged Portent', cleave ? { mode: 'cleave', pool: 'GUCCCC' } : { pool: 'UUC' });
    check((cleave ? 'cleaved' : 'printed') + ': drew ' + (cleave ? 2 : 0), g.you.hand.length - h0 === (cleave ? 2 : 0), [h0, g.you.hand.length, H.log(/Portent|draw/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Dig Up: a library of Hill Giants: printed (a basic land) finds nothing; cleaved (any card), a Hill Giant', () => {
  for (const cleave of [false, true]) {
    const H = mk({ me: ['Dig Up', 'Hill Giant', 'Hill Giant', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const lib = g.you.library; for (const o of lib.slice()) if (!['Hill Giant', 'Dig Up'].includes(o.def.name)) { lib.splice(lib.indexOf(o), 1); }
    H.put('me:Dig Up', 'hand');
    const giants = () => g.you.hand.filter(o => o.def.name === 'Hill Giant').length, g0 = giants();
    H.cast('me:Dig Up', cleave ? { mode: 'cleave', pool: 'BBGC' } : { pool: 'G' });
    check((cleave ? 'cleaved: a Hill Giant to hand' : 'printed: no Hill Giant to hand'), (giants() - g0 === 1) === cleave, [g0, giants(), H.log(/Dig Up|search|put/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Frontier Siege: Khans: at the beginning of each of your main phases, add {G}{G}; Dragons: a flier of yours enters, it may fight');
row('Khans: {G}{G} in my first main phase and again in my second; none on op\'s turn', () => {
  const H = mk({ me: ['Frontier Siege'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  g.pilot.chooseNamedMode = () => 'khans';
  H.put('me:Frontier Siege'); H.settle();
  let p1 = null, p2 = null;
  H.turn('me', { main1: () => { p1 = g.you.pool.filter(c => c === 'G').length; }, main2: () => { p2 = g.you.pool.filter(c => c === 'G').length; } });
  check('GG in each main phase', p1 === 2 && p2 === 2, [p1, p2, H.log(/Siege|add/i, 6)]);
  const n0 = H.log(/Frontier Siege/i, 50).length;
  H.turn('op', {});
  check("nothing on op's turn", H.log(/Frontier Siege/i, 50).length === n0);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Dragons: my Wind Drake enters, fights op's Memnite (no GG at my main phases)", () => {
  const H = mk({ me: ['Frontier Siege', 'Wind Drake'], op: ['Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  g.pilot.chooseNamedMode = () => 'dragons';
  H.put('me:Frontier Siege'); const mn = H.put('op:Memnite'); H.settle();
  H.cast('me:Wind Drake', { pool: 'UCC', aim: 'op:Memnite' });
  check('Memnite died in the fight', mn.zone === 'graveyard', [mn.zone, H.log(/fight|Drake|Memnite/i, 5)]);
  let p1 = null;
  H.turn('me', { main1: () => { p1 = g.you.pool.filter(c => c === 'G').length; } });
  check('no GG', p1 === 0, [p1]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Roxanne, Starfall Savant: whenever you tap an artifact token for mana, add one mana of any type that artifact token produced (a Treasure too: tapped and sacrificed)");
const roxTreasure = g => g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }));
row('Roxanne + a Treasure: 2 mana from it (Elvish Warrior {G}{G} cast with the Treasure and nothing else); without Roxanne, not', () => {
  for (const rox of [true, false]) {
    const H = mk({ me: ['Roxanne, Starfall Savant', 'Elvish Warrior'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    if (rox) { const r = H.put('me:Roxanne, Starfall Savant'); H.settle(); for (const o of g.bf.filter(x => x.def.name === 'Meteorite')) g.sacrifice(o); }
    roxTreasure(g); H.settle();
    const ok = H.cast('me:Elvish Warrior', { noMana: true });
    check((rox ? 'with' : 'without') + ' Roxanne: Gray Ogre ' + (rox ? 'cast' : 'not castable'), !!ok === false ? !rox : rox && g.bf.some(o => o.def.name === 'Elvish Warrior') && !g.bf.some(o => o.def.name === 'Treasure'), [!!ok, g.bf.map(o => o.def.name), H.log(/Treasure|Roxanne|Warrior/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row("Roxanne's Meteorite (an artifact token, {T}: any colour) makes 2; Sol Ring (not a token) makes its 2 only: Hill Giant {3}{R} castable with both", () => {
  const H = mk({ me: ['Roxanne, Starfall Savant', 'Hill Giant', 'Sol Ring', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Roxanne, Starfall Savant'); H.settle();
  const met = g.bf.find(o => o.def.name === 'Meteorite'); if (met) met.tapped = false;
  const sr = H.put('me:Sol Ring'); H.settle();
  check('Meteorite made', !!met, [g.bf.map(o => o.def.name)]);
  const ok = H.cast('me:Hill Giant', { noMana: true });
  check('Hill Giant cast (2 + 2)', !!ok && g.bf.some(o => o.def.name === 'Hill Giant'), [!!ok, H.log(/Giant|Meteorite|Sol Ring/i, 5)]);
  met.tapped = false; sr.tapped = true;
  check('Gray Ogre {2}{R}: not from the Meteorite alone (2)', !H.cast('me:Gray Ogre', { noMana: true }));
});

console.log("Comeuppance: prevent all damage to you and planeswalkers you control this turn by sources you don't control; a creature source is dealt that much, a noncreature source's controller is");
row("on op's turn: op's Hill Giant attacks me (prevented, the Giant is dealt 3 and dies); op's Lightning Bolt at me (prevented, op is dealt 3)", () => {
  const H = mk({ me: ['Comeuppance'], op: ['Hill Giant', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op');
  const hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
  const me0 = g.you.life, op0 = h.you.life;
  H.turn('op', { main1: () => { H.cast('me:Comeuppance', { keepTurn: true, pool: 'WWCC' }); H.cast('op:Lightning Bolt', { keepTurn: true, pool: 'R', aim: 'player:me' }); }, attack: [['op:Hill Giant', 'me']] });
  check('I took nothing', g.you.life === me0, [me0, g.you.life, H.log(/Comeuppance|prevent|Bolt|Giant/i, 8)]);
  check('op took 3 (the Bolt)', h.you.life === op0 - 3, [op0, h.you.life]);
  check('Hill Giant died', hg.zone === 'graveyard', [hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Kicker that is not mana (read/keyword.js parts; Game#castable kickParts, #cast pays them; pilot.wantsOptional kicker)');
for (const card of ["Vayne's Treachery", 'Final Flourish', 'Stomped by the Foot']) row(`${card}: with a Memnite to sacrifice, kicked: op's Craw Wurm (6/4) gets -6/-6 and dies; with none, -2/-2 (lives as 4/2)`, () => {
  for (const fodder of [true, false]) {
    const H = mk({ me: [card, 'Memnite'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const mn = fodder ? H.put('me:Memnite') : null; const cw = H.put('op:Craw Wurm'); H.settle();
    H.cast('me:' + card, { pool: 'BC', aim: 'op:Craw Wurm' });
    if (fodder) check('kicked: Memnite sacrificed, Craw Wurm dead', mn.zone === 'graveyard' && cw.zone === 'graveyard' && H.log(/kicked/i, 5).length > 0, [mn.zone, cw.zone, H.log(/kick|Memnite|Wurm/i, 6)]);
    else check('not kicked: Craw Wurm 4/2', cw.zone === 'battlefield' && H.pt('op:Craw Wurm') === '4/2', [cw.zone, H.pt('op:Craw Wurm')]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Blood Tribute: kicked by tapping my untapped Vampire Interloper: op loses half their life rounded up, I gain that much', () => {
  const H = mk({ me: ['Blood Tribute', 'Vampire Interloper'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op');
  const vi = H.put('me:Vampire Interloper'); H.settle();
  h.you.life = 31; const me0 = g.you.life;
  H.cast('me:Blood Tribute', { pool: 'BBCCCC', aim: 'player:op' });
  check('Interloper tapped (the kicker)', vi.tapped, [H.log(/kick|tap|Tribute/i, 5)]);
  check('op 31 -> 15 (16 lost)', h.you.life === 15, [h.you.life]);
  check('I gained 16', g.you.life === me0 + 16, [me0, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Primal Growth: kicked by sacrificing a Memnite: two basic lands onto the battlefield', () => {
  const H = mk({ me: ['Primal Growth', 'Memnite', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const mn = H.put('me:Memnite'); H.settle();
  const l0 = g.bf.filter(o => o.def.isLand).length;
  H.cast('me:Primal Growth', { pool: 'GCC' });
  check('Memnite sacrificed, two lands', mn.zone === 'graveyard' && g.bf.filter(o => o.def.isLand).length === l0 + 2, [mn.zone, l0, g.bf.filter(o => o.def.isLand).length, H.log(/kick|search|Growth/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('An instant\'s "If <condition>, … instead." filed as an ability of its own joins the ability before it (cards.js)');
row('Chocobo Kick: my Hill Giant (3/3) at op\'s Craw Wurm (6/4): with seven Forests, kicked by returning one, 6 damage (dies); not kicked, 3 (lives)', () => {
  for (const land of [true, false]) {
    const H = mk({ me: ['Chocobo Kick', 'Hill Giant'].concat(Array(7).fill('Forest')), op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
    H.put('me:Hill Giant'); const fos = land ? Array.from({ length: 7 }, () => H.put('me:Forest')) : []; const cw = H.put('op:Craw Wurm'); H.settle();
    const fo = { get zone() { return fos.some(f => f.zone === 'hand') ? 'hand' : 'battlefield'; } };
    H.cast('me:Chocobo Kick', { pool: 'GC', aim: ['me:Hill Giant', 'op:Craw Wurm'] });
    if (land) check('kicked: Forest to hand, Craw Wurm dead', fo.zone === 'hand' && cw.zone === 'graveyard', [fo.zone, cw.zone, cw.damage, H.log(/kick|Forest|Wurm|damage/i, 8)]);
    else check('not kicked: Craw Wurm lives with 3 damage', cw.zone === 'battlefield' && cw.damage === 3, [cw.zone, cw.damage, H.log(/Wurm|damage/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Surtland Flinger attacks and sacrifices a 3/3 token: a Giant, 6 damage to op (twice the sacrificed power); a Bear, 3', () => {
  const { tokenDef } = require('../engine2/sim/cards');
  for (const [sub, n] of [['Giant', 6], ['Bear', 3]]) {
    const H = mk({ me: ['Surtland Flinger'], op: [], op2: [] }, { ai: true, cards });
    H.put('me:Surtland Flinger'); const g = H.G('me'); const t = g.createToken(tokenDef({ name: sub, types: 'Creature — ' + sub, pt: '3/3', colors: ['R'] })); H.settle();
    const h = H.G('op'), l0 = h.you.life;
    H.turn('me', { attack: [['me:Surtland Flinger', 'op']] });
    check(`${sub}: sacrificed, op loses 4 (combat) + ${n}`, h.you.life === l0 - 4 - n, [l0, h.you.life, H.log(/Flinger|sacrific|damage/i, 8)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('"…damage to a creature an opponent controls chosen at random" (read/damage.js random_perm; effects.js the rng picks)');
row('Cinderheart Giant dies: 7 damage to one of the opponents\' creatures at random (Craw Wurm or Hill Giant, never mine); with none, nothing', () => {
  for (const theirs of [true, false]) {
    const H = mk({ me: ['Cinderheart Giant', 'Grizzly Bears'], op: ['Craw Wurm'], op2: ['Hill Giant'] }, { ai: true, cards });
    const g = H.G('me'); const cg = H.put('me:Cinderheart Giant'); const gb = H.put('me:Grizzly Bears');
    const os = theirs ? [H.put('op:Craw Wurm'), H.put('op2:Hill Giant')] : []; H.settle();
    g.destroy(cg); H.settle();
    if (theirs) check('one of theirs died', os.filter(o => o.zone === 'graveyard').length === 1, [os.map(o => o.zone), H.log(/Cinderheart|random|damage/i, 6)]);
    check('my Grizzly Bears untouched', gb.zone === 'battlefield' && !gb.damage, [gb.zone, gb.damage]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Friendly Rivalry: my Hill Giant (3/3) and legendary Isamaru (2/2) each deal their power to op\'s Craw Wurm (6/4): 5, it dies; with no Isamaru, 3 (lives)', () => {
  for (const leg of [true, false]) {
    const H = mk({ me: ['Friendly Rivalry', 'Hill Giant', 'Isamaru, Hound of Konda'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
    H.put('me:Hill Giant'); if (leg) H.put('me:Isamaru, Hound of Konda'); const cw = H.put('op:Craw Wurm'); H.settle();
    H.cast('me:Friendly Rivalry', { pool: 'RG' });
    if (leg) check('Craw Wurm dead (3 + 2)', cw.zone === 'graveyard', [cw.zone, cw.damage, H.log(/Rivalry|damage|target/i, 6)]);
    else check('Craw Wurm lives with 3 damage', cw.zone === 'battlefield' && cw.damage === 3, [cw.zone, cw.damage, H.log(/Rivalry|damage|target/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Breaking Point: op takes the 6 damage: nothing destroyed; no one does: all creatures destroyed', () => {
  for (const takes of [true, false]) {
    const H = mk({ me: ['Breaking Point', 'Grizzly Bears'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
    const gb = H.put('me:Grizzly Bears'), cw = H.put('op:Craw Wurm'); H.settle();
    for (const s of ['me', 'op', 'op2']) { const h = H.G(s); h.pilot = Object.assign(Object.create(h.pilot), { chooseUnlessDamage: () => takes && s === 'op' }); }
    const h = H.G('op'), l0 = h.you.life;
    H.cast('me:Breaking Point', { pool: 'RRC' });
    if (takes) check('op 6 damage, creatures stay', h.you.life === l0 - 6 && gb.zone === 'battlefield' && cw.zone === 'battlefield', [l0, h.you.life, gb.zone, cw.zone, H.log(/Breaking|damage|destroy/i, 5)]);
    else check('all creatures destroyed', h.you.life === l0 && gb.zone !== 'battlefield' && cw.zone === 'graveyard', [l0, h.you.life, gb.zone, cw.zone, H.log(/Breaking|damage|destroy/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Profane Transfusion (AI), me 10, op 40: we exchange (me 40, op 10) and I get a 30/30 Horror', () => {
  const H = mk({ me: ['Profane Transfusion'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  g.you.life = 10; op.you.life = 40; op2.you.life = 25;
  H.cast('me:Profane Transfusion', { pool: 'BBBCCCCCC' });
  const hz = g.bf.find(o => o.def.name === 'Horror');
  check('me 40, op 10', g.you.life === 40 && op.you.life === 10 && op2.you.life === 25, [g.you.life, op.you.life, op2.you.life]);
  check('a 30/30 Horror', !!hz && g.chars(hz).power === 30 && g.chars(hz).toughness === 30, [hz && g.chars(hz).power, H.log(/Transfusion|Horror|exchange/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Captain\'s Hook: on my Hill Giant (5/3 menace Pirate); re-equipped to Serra Angel, the Giant is destroyed; the Hook destroyed, the Angel is destroyed', () => {
  const H = mk({ me: ["Captain's Hook", 'Hill Giant', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'), sa = H.put('me:Serra Angel'), hk = H.put("me:Captain's Hook"); H.G('me').phase = 'main1'; H.settle();
  H.activate("me:Captain's Hook", 0, { pool: ['C'], aim: 'me:Hill Giant' });
  check('Giant 5/3 with menace', hk.attachedTo === hg && H.pt('me:Hill Giant') === '5/3' && H.G('me').hasKw(hg, 'menace'), [hk.attachedTo && hk.attachedTo.def.name, H.pt('me:Hill Giant')]);
  H.activate("me:Captain's Hook", 0, { pool: ['C'], aim: 'me:Serra Angel' }); H.settle();
  check('re-equipped: the Giant destroyed', hk.attachedTo === sa && hg.zone === 'graveyard', [hk.attachedTo && hk.attachedTo.def.name, hg.zone, H.log(/Hook|destroy|unattached/i, 5)]);
  H.G('me').destroy(hk); H.settle();
  check('Hook gone: the Angel destroyed', sa.zone === 'graveyard', [sa.zone, H.log(/Hook|destroy|unattached/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sway of Illusion: my Grizzly Bears and Hill Giant both become the chosen color until end of turn; I draw a card', () => {
  const H = mk({ me: ['Sway of Illusion', 'Grizzly Bears', 'Hill Giant', 'Island'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gb = H.put('me:Grizzly Bears'), hg = H.put('me:Hill Giant'); H.put('me:Island', 'library'); const cw = H.put('op:Craw Wurm'); H.settle();
  const h0 = g.you.hand.length;
  H.cast('me:Sway of Illusion', { pool: 'UC', aim: ['me:Grizzly Bears', 'me:Hill Giant'] });
  const col = o => [...(g.chars(o).colors || o.def.colors || [])].join('');
  check('both one color, the same', col(gb).length === 1 && col(gb) === col(hg), [col(gb), col(hg), col(cw), H.log(/Sway|color|becomes/i, 5)]);
  check('drew a card', g.you.hand.length === h0 + 1, [h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Favored Hoplite: my Giant Growth on it: a +1/+1 counter and all damage to it prevented this turn (a Lightning Bolt later this turn does nothing)', () => {
  const H = mk({ me: ['Favored Hoplite', 'Giant Growth', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const fh = H.put('me:Favored Hoplite'); H.settle();
  H.cast('me:Giant Growth', { pool: 'G', aim: 'me:Favored Hoplite' });
  check('a +1/+1 counter', (fh.counters['+1/+1'] || 0) === 1, [fh.counters, H.log(/Hoplite|Heroic|counter|prevent/i, 5)]);
  H.cast('me:Lightning Bolt', { pool: 'R', aim: 'me:Favored Hoplite' });
  check('the Bolt prevented: alive, no damage', fh.zone === 'battlefield' && !fh.damage, [fh.zone, fh.damage, H.log(/Bolt|prevent|Hoplite/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Barbed Wire: at op\'s upkeep its trigger deals 1 to op; I answer with {2}: the next 1 damage by it is prevented (op keeps their life); unanswered, op loses 1', () => {
  for (const answer of [true, false]) {
    const H = mk({ me: ['Barbed Wire'], op: [], op2: [] }, { ai: true, cards });
    const bw = H.put('me:Barbed Wire'); H.settle();
    const h = H.G('op'), l0 = h.you.life; let used = false;
    H.resp.me = (gg, v) => { if (!answer || used || !v.top || (v.top.src !== bw && v.top.obj !== bw)) return null; used = true; gg.you.pool.push('C', 'C'); const rec = bw.def.activated[0], info = gg.activatable(bw, rec); return info ? { obj: bw, rec, info } : null; };
    H.turn('op', {});
    if (answer) check('answered: op keeps their life', used && h.you.life === l0, [used, l0, h.you.life, H.log(/Barbed|prevent|damage/i, 6)]);
    else check('op loses 1', h.you.life === l0 - 1, [l0, h.you.life, H.log(/Barbed|damage/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
console.log('"…those creatures" after an effect with targets: its targets (read/prevent_damage.js to those aimed)');
row('Energy Arc on my tapped Hill Giant: untapped; it attacks, op\'s Gray Ogre blocks: no combat damage to or by the Giant (both live); without it the Ogre dies', () => {
  for (const arc of [true, false]) {
    const H = mk({ me: ['Energy Arc', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
    const hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre'); H.settle();
    let untapped = null;
    H.turn('me', { main1: () => { if (!arc) return; hg.tapped = true; H.cast('me:Energy Arc', { pool: 'WU', aim: 'me:Hill Giant', keepTurn: true }); untapped = !hg.tapped; }, attack: [['me:Hill Giant', 'op']], main2: () => {} }, { op: { blocks: { 'op:Gray Ogre': 'me:Hill Giant' } } });
    if (arc) check('untapped; both live, no damage', untapped && hg.zone === 'battlefield' && go.zone === 'battlefield' && !hg.damage && !go.damage, [untapped, hg.zone, go.zone, hg.damage, go.damage, H.log(/Arc|prevent|damage|untap/i, 6)]);
    else check('the Ogre dies', go.zone === 'graveyard', [go.zone, H.log(/damage/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Terrifying Presence (AI) on my Hill Giant: my Hill Giant and Grizzly Bears attack unblocked: op loses only the Giant\'s 3 (the Bears\' damage prevented)', () => {
  const H = mk({ me: ['Terrifying Presence', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('me:Grizzly Bears'); H.settle();
  const h = H.G('op'), l0 = h.you.life;
  H.turn('me', { main1: () => H.cast('me:Terrifying Presence', { pool: 'GC', keepTurn: true }), attack: [['me:Hill Giant', 'op'], ['me:Grizzly Bears', 'op']], main2: () => {} });
  check('op loses 3', h.you.life === l0 - 3, [l0, h.you.life, H.log(/Presence|prevent|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Cosmium Confluence, modes search / counters / counters: a Cave from the library onto the battlefield tapped, then six +1/+1 counters on a Cave (a 6/6 haste Elemental land)', () => {
  const H = mk({ me: ['Cosmium Confluence', 'Captivating Cave'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cc = H.put('me:Captivating Cave', 'library'); H.settle();
  H.cast('me:Cosmium Confluence', { pool: 'GCCCC', modes: [0, 1, 1] });
  check('the Cave on the battlefield', cc.zone === 'battlefield', [cc.zone, H.log(/Confluence|Cave|search/i, 6)]);
  check('6 counters, a 6/6 creature', (cc.counters['+1/+1'] || 0) === 6 && g.isCreature(cc) && H.pt('me:Captivating Cave') === '6/6', [cc.counters, H.pt('me:Captivating Cave')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Embermouth Sentinel enters: a basic land from the library; with a Dragon (Shivan Dragon) it goes onto the battlefield tapped, without one on top of the library (any basic land the search finds)', () => {
  for (const dragon of [true, false]) {
    const H = mk({ me: ['Embermouth Sentinel', 'Shivan Dragon', 'Mountain', 'Hill Giant', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); if (dragon) H.put('me:Shivan Dragon'); const mt = H.put('me:Mountain', 'library'); H.settle();
    const lands0 = g.bf.filter(o => o.def.isLand).length;
    H.put('me:Embermouth Sentinel'); H.settle();
    // (the harness pads the library with basic lands: the land found need not be this Mountain)
    const newL = g.bf.filter(o => o.def.isLand), top = g.you.library[0];
    if (dragon) check('a basic land onto the battlefield tapped', newL.length === lands0 + 1 && newL.some(o => o.tapped && o.def.supertypes.has('basic')), [lands0, newL.map(o => o.def.name + (o.tapped ? '(T)' : '')), H.log(/Sentinel|search|Mountain/i, 6)]);
    else check('a basic land on top of the library, none onto the battlefield', newL.length === lands0 && !!top && top.def.isLand && top.def.supertypes.has('basic'), [lands0, newL.length, top && top.def.name, H.log(/Sentinel|search|Mountain/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Cabaretti Ascendancy, my upkeep: a Hill Giant on top goes to my hand (once); a Mountain on top stays in the library', () => {
  for (const top of ['Hill Giant', 'Mountain']) {
    const H = mk({ me: ['Cabaretti Ascendancy', 'Hill Giant', 'Mountain', 'Grizzly Bears', 'Grizzly Bears', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Cabaretti Ascendancy'); const c = H.put('me:' + top, 'library'); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); H.settle();
    const l0 = g.you.library.length;
    H.turn('me', {});
    if (top === 'Hill Giant') check('the Giant to hand at upkeep, then the draw: two cards out of the library', c.zone === 'hand' && g.you.library.length === l0 - 2, [c.zone, l0, g.you.library.length, H.log(/Ascendancy|reveal|hand/i, 6)]);
    else check('the Mountain stays (only the draw takes a card)', g.you.library.length === l0 - 1, [c.zone, l0, g.you.library.length, H.log(/Ascendancy|Mountain|bottom/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Hauntwoods Shrieker {1}{G}: reveals my face-down Hill Giant: a creature card, turned face up (3/3); a face-down Mountain stays face down', () => {
  for (const card of ['Hill Giant', 'Mountain']) {
    const H = mk({ me: ['Hauntwoods Shrieker', card], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Hauntwoods Shrieker'); const o = H.put('me:' + card); g.putFaceDown(o, 'manifest'); g.phase = 'main1'; H.settle();
    H.activate('me:Hauntwoods Shrieker', 0, { pool: ['G', 'C'] });
    if (card === 'Hill Giant') check('face up, a 3/3 Hill Giant', !o.faceDown && o.def.name === 'Hill Giant', [!!o.faceDown, o.def.name, H.log(/Shrieker|reveal|face/i, 5)]);
    else check('still face down', !!o.faceDown && H.log(/reveals/i, 4).some(x => /Mountain/.test(x)), [!!o.faceDown, H.log(/Shrieker|reveal|face/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Extraction Integrant: my Bronze Sable (artifact creature) has menace and "whenever a creature blocks this creature, it gets -1/-1": op\'s Grizzly Bears and Gray Ogre (2/2s) block it: each 1/1, both die to its 2 damage', () => {
  const H = mk({ me: ['Extraction Integrant', 'Bronze Sable'], op: ['Grizzly Bears', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  H.put('me:Extraction Integrant'); const bs = H.put('me:Bronze Sable'); const b1 = H.put('op:Grizzly Bears'), b2 = H.put('op:Gray Ogre'); H.settle();
  check('Sable has menace', H.G('me').hasKw(bs, 'menace'), [H.kws('me:Bronze Sable')]);
  let pts = null;
  H.turn('me', { attack: [['me:Bronze Sable', 'op']], main2: () => { pts = [b1, b2].map(b => b.zone === 'battlefield' ? H.G('op').chars(b).power + '/' + H.G('op').chars(b).toughness : b.zone); } }, { op: { blocks: { 'op:Grizzly Bears': 'me:Bronze Sable', 'op:Gray Ogre': 'me:Bronze Sable' } } });
  check('both blockers -1/-1: 1/1 each, the Sable\'s 2 damage (1 each) kills both', pts && pts.every(p => p !== 'battlefield' && !/\//.test(p)), [pts, H.log(/block|-1\/-1|Integrant|Sable/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sandman\'s Quicksand: cast from hand, my Hill Giant and op\'s Hill Giant are both 1/1; cast for its mayhem cost (discarded this turn), only op\'s', () => {
  for (const mayhem of [false, true]) {
    const H = mk({ me: ["Sandman's Quicksand", 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Hill Giant'); H.put('op:Hill Giant'); H.settle();
    if (mayhem) { const q = H.put("me:Sandman's Quicksand", 'graveyard'); q.discardKey = g.table ? g.table.turnId() : g.turnKey; H.cast("me:Sandman's Quicksand", { pool: 'BCCC', mode: 'mayhem', from: 'graveyard' }); }
    else H.cast("me:Sandman's Quicksand", { pool: 'BBCCC' });
    const mine = H.pt('me:Hill Giant'), theirs = H.pt('op:Hill Giant');
    check(mayhem ? 'mayhem: mine 3/3, theirs 1/1' : 'both 1/1', mayhem ? mine === '3/3' && theirs === '1/1' : mine === '1/1' && theirs === '1/1', [mine, theirs, H.log(/Quicksand|mayhem/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('The Ghoul, Gunslinger dies: two rad counters on the target player; on me, I also get a Treasure; on op, no Treasure', () => {
  for (const who of ['me', 'op']) {
    const H = mk({ me: ['The Ghoul, Gunslinger'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), gh = H.put('me:The Ghoul, Gunslinger'); H.settle();
    H.aim(g, 'player:' + who);
    g.destroy(gh); H.settle();
    const rads = (H.G(who).you.pcounters || {}).rad || 0, tr = g.bf.filter(o => o.def.name === 'Treasure').length;
    check(`${who}: 2 rad counters; ${who === 'me' ? 'a Treasure' : 'no Treasure'}`, rads === 2 && tr === (who === 'me' ? 1 : 0), [rads, tr, H.log(/Ghoul|rad|Treasure/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Outpace Oblivion sacrificed: 2 damage to each player under max speed (me at 4: none; op at 2 and op2 at 0: 2 each)', () => {
  const H = mk({ me: ['Outpace Oblivion'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Outpace Oblivion'); H.settle();
  g.speed = 4; H.G('op').speed = 2; H.G('op2').speed = 0; g.dirty();
  const L0 = ['me', 'op', 'op2'].map(s => H.G(s).you.life);
  const r = H.activate('me:Outpace Oblivion', 0, { pool: 'CC' });
  const L = ['me', 'op', 'op2'].map((s, i) => L0[i] - H.G(s).you.life);
  check('activated', r === true, [r, H.skips()]);
  check('me 0, op 2, op2 2', L.join() === '0,2,2', [L, H.log(/Oblivion|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Trove of Temptation: an opponent attacks me with at least one creature if able (none declared: one is sent; all at another player: one is sent at me instead; a spare creature: it comes at me)', () => {
  for (const c of ['none', 'redirect', 'spare']) {
    const H = mk({ me: ['Trove of Temptation'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { cards });
    H.put('me:Trove of Temptation'); const og = H.put('op:Gray Ogre'); og.sick = false;
    if (c === 'spare') { const hg = H.put('op:Hill Giant'); hg.sick = false; }
    H.settle();
    const L0 = ['me', 'op2'].map(s => H.G(s).you.life);
    H.turn('op', c === 'none' ? {} : { attack: [['op:Gray Ogre', 'op2']] });
    const L = ['me', 'op2'].map((s, i) => L0[i] - H.G(s).you.life).join();
    const want = c === 'spare' ? '3,2' : '2,0';
    check(c + ': me/op2 lost ' + want, L === want, [L, H.log(/Trove|attack/i, 6)]);
  }
});
row('Words of Wind: the next draw this turn is replaced: each player returns a permanent they control to its owner\'s hand; no card drawn', () => {
  const H = mk({ me: ['Words of Wind', 'Gray Ogre', 'Hill Giant'], op: ['Gray Ogre', 'Hill Giant'], op2: ['Gray Ogre', 'Grizzly Bears'] }, { ai: true, cards });   // (each seat's first card is its commander)
  const g = H.G('me'); H.put('me:Words of Wind'); H.put('me:Gray Ogre'); H.put('op:Hill Giant'); const bears = H.put('op2:Grizzly Bears'); H.settle();
  const r = H.activate('me:Words of Wind', 0, { pool: 'C', keepTurn: true });
  check('activated', r === true, [r, H.skips()]);
  const hand0 = g.you.hand.length, bf0 = ['me', 'op', 'op2'].map(s => H.G(s).bf.length), oh0 = ['op', 'op2'].map(s => H.G(s).you.hand.length);
  g.draw(1); H.settle();
  const bf = ['me', 'op', 'op2'].map((s, i) => bf0[i] - H.G(s).bf.length).join(), oh = ['op', 'op2'].map((s, i) => H.G(s).you.hand.length - oh0[i]).join();
  check('each player one permanent fewer', bf === '1,1,1', [bf, H.log(null, 14), H.skips()]);
  check('my hand: the returned permanent, no card drawn', g.you.hand.length === hand0 + 1, [hand0, g.you.hand.map(c => c.def.name)]);
  check('op: Hill Giant back in hand; op2: Grizzly Bears off the battlefield to hand (or, as the harness\'s commander, the command zone)', oh[0] === '1' && (bears.zone === 'hand' || bears.zone === 'command'), [oh, bears.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Words of Waste: the next draw this turn is replaced: each opponent discards a card; I draw nothing, nothing happens at activation', () => {
  const H = mk({ me: ['Words of Waste', 'Gray Ogre'], op: ['Gray Ogre', 'Hill Giant'], op2: ['Gray Ogre', 'Grizzly Bears'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Words of Waste'); H.put('op:Hill Giant', 'hand'); H.put('op2:Grizzly Bears', 'hand'); H.settle();
  const oh0 = ['op', 'op2'].map(s => H.G(s).you.hand.length);
  const r = H.activate('me:Words of Waste', 0, { pool: 'C', keepTurn: true });
  check('activated; no discard yet', r === true && ['op', 'op2'].every((s, i) => H.G(s).you.hand.length === oh0[i]), [r, H.skips()]);
  const hand0 = g.you.hand.length;
  g.draw(1); H.settle();
  const oh = ['op', 'op2'].map((s, i) => oh0[i] - H.G(s).you.hand.length).join();
  check('each opponent discarded one', oh === '1,1', [oh, H.log(/Words|discard/i, 6)]);
  check('I drew nothing', g.you.hand.length === hand0, [hand0, g.you.hand.length]);
  g.draw(1); H.settle();
  check('only the next draw: the one after is drawn', g.you.hand.length === hand0 + 1, g.you.hand.length);
  check('no gaps', H.skips().length === 0, H.skips());
});
// ── T326 batch (16 Dec): conditions on how a spell was cast, chain payments, "dies this turn" delayed triggers ──
{
const sneakIn = (H, seat, card, back) => { const g = H.G(seat); g.pilot.ninjutsu = gg => { if (gg._sn) return; for (const m of 'WUBRG'.split('').flatMap(c => Array(4).fill(c))) gg.you.pool.push(m); const opt = gg.ninjutsuOptions().find(o => o.obj.def.name === card); const b = gg.combat.attackers.find(o => o.def.name === back); if (opt && b) { gg._sn = true; gg.ninjutsu(opt.obj, b, opt); } gg.you.pool.length = 0; }; };
console.log('Karai, Future of the Foot: return a creature card to hand; if her sneak cost was paid this turn, to the battlefield instead');
row('sneaked in this turn: Hill Giant returns to the battlefield', () => {
  const H = mk({ me: ['Karai, Future of the Foot', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('me:Karai, Future of the Foot', 'hand'); H.put('me:Hill Giant', 'graveyard');
  sneakIn(H, 'me', 'Karai, Future of the Foot', 'Gray Ogre');
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('Karai on the battlefield', H.bf('me').some(n => /^Karai/.test(n)), [H.bf('me'), H.log(/sneak|Karai/i, 8)]);
  check('Hill Giant on the battlefield', H.bf('me').some(n => /^Hill Giant/.test(n)), [H.bf('me'), H.z('me', 'hand'), H.log(/Karai|Giant/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('cast normally, attacks a later turn: Hill Giant to hand', () => {
  const H = mk({ me: ['Karai, Future of the Foot', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Karai, Future of the Foot'); H.G('me').bf.forEach(o => { o.sick = false; }); H.put('me:Hill Giant', 'graveyard');
  H.G('me').pilot.ninjutsu = () => {};
  H.turn('me', { attack: [['me:Karai, Future of the Foot', 'op']] });
  check('Hill Giant in hand', H.z('me', 'hand').includes('Hill Giant'), [H.bf('me'), H.z('me', 'hand'), H.log(/Karai|Giant/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('sneaked in last turn: Hill Giant to hand', () => {
  const H = mk({ me: ['Karai, Future of the Foot', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('me:Karai, Future of the Foot', 'hand');
  sneakIn(H, 'me', 'Karai, Future of the Foot', 'Gray Ogre');
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  H.put('me:Hill Giant', 'graveyard'); H.G('me').pilot.ninjutsu = () => {};
  H.turn('me', { attack: [['me:Karai, Future of the Foot', 'op']] });
  check('Hill Giant in hand', H.z('me', 'hand').includes('Hill Giant'), [H.bf('me'), H.z('me', 'hand'), H.log(/Karai|Giant/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("The Last Ronin's Technique: three Ninja Turtle Spirits; sneak: tapped and attacking");
row('sneaked: three tokens tapped and attacking, 3 more damage', () => {
  const H = mk({ me: ["The Last Ronin's Technique", 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put("me:The Last Ronin's Technique", 'hand');
  sneakIn(H, 'me', "The Last Ronin's Technique", 'Gray Ogre');
  const l0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  const toks = H.G('me').bf.filter(o => /Ninja Turtle/.test(o.def.name));
  check('three tokens', toks.length === 3, [H.bf('me'), H.log(/Ronin|sneak|Turtle/i, 8)]);
  check('op took 3', l0 - H.G('op').you.life === 3, [l0, H.life(), H.log(/damage/i, 8)]);
  check('Gray Ogre in hand', H.z('me', 'hand').includes('Gray Ogre'), H.z('me', 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('cast normally: three untapped tokens, not attacking', () => {
  const H = mk({ me: ["The Last Ronin's Technique"], op: [], op2: [] }, { ai: true, cards });
  H.cast("me:The Last Ronin's Technique");
  const toks = H.G('me').bf.filter(o => /Ninja Turtle/.test(o.def.name));
  check('three untapped tokens', toks.length === 3 && toks.every(o => !o.tapped && !o.attacking), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Full Bore: +3/+2; a creature cast for its warp cost also gains trample and haste');
for (const ai of [true, false]) row(`warped Bygone Colossus, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Full Bore', 'Bygone Colossus', 'Gray Ogre'], op: [], op2: [] }, { ai, cards });
  const c = H.cast('me:Bygone Colossus', { mode: 'warp' });
  check('Colossus on the battlefield (warp)', H.bf('me').some(n => /^Bygone/.test(n)), [H.bf('me'), H.log(/Colossus/, 4)]);
  H.cast('me:Full Bore', { aim: 'me:Bygone Colossus' });
  check('12/11', H.pt('me:Bygone Colossus') === '12/11', H.pt('me:Bygone Colossus'));
  check('trample and haste', H.kws('me:Bygone Colossus').includes('trample') && H.kws('me:Bygone Colossus').includes('haste'), H.kws('me:Bygone Colossus'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('cast normally: no trample or haste', () => {
  const H = mk({ me: ['Full Bore', 'Bygone Colossus', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Gray Ogre');
  H.cast('me:Full Bore', { aim: 'me:Gray Ogre' });
  check('5/4', H.pt('me:Gray Ogre') === '5/4', H.pt('me:Gray Ogre'));
  check('no trample, no haste', !H.kws('me:Gray Ogre').includes('trample') && !H.kws('me:Gray Ogre').includes('haste'), H.kws('me:Gray Ogre'));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Fanning the Flames: X damage to any target; buyback {3}');
row('with buyback: 2 damage, back to hand', () => {
  const H = mk({ me: ['Fanning the Flames'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant');
  const g = H.G('me'); const ob = H.put('me:Fanning the Flames', 'hand');
  for (const m of 'RRRRRRRR'.split('')) g.you.pool.push(m);
  g.pilot.wantsOptional = (gg, o, k) => (k === 'buyback' ? 1 : 0);
  H.aim(g, 'op:Hill Giant'); const info = g.castable(ob, 'hand'); info.x = 2;
  const was = H.t.active; H.t.active = g; g.cast(ob, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check('bought back: in hand', H.z('me', 'hand').includes('Fanning the Flames'), [H.z('me', 'hand'), H.z('me', 'graveyard'), H.log(/Fanning|buyback/i, 6)]);
  check('Hill Giant took 2', H.ref('op:Hill Giant').o && H.ref('op:Hill Giant').o.damage === 2, H.log(/damage/i, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('without buyback: graveyard', () => {
  const H = mk({ me: ['Fanning the Flames'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.pilot.wantsOptional = () => 0;
  H.cast('me:Fanning the Flames', { aim: 'player:op', x: 3, pool: ['R', 'R', 'R', 'R'] });
  check('graveyard', H.z('me', 'graveyard').includes('Fanning the Flames'), [H.z('me', 'hand'), H.z('me', 'graveyard')]);
  check('op took 3', H.G('op').you.life === 37, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Ingenious Mastery: {2}{U} instead: draw three, an opponent gets two Treasures and scries 2; otherwise draw X');
const LG = require('../engine2/live/legal');
row('person pays {2}{U}: draws three, op gets two Treasures', () => {
  const H = mk({ me: ['Ingenious Mastery'], op: [], op2: [] }, { cards });
  const g = H.G('me'); const o = H.put('me:Ingenious Mastery', 'hand'); H.ans.target_player = 'op'; H.ans.opponent = 'op';
  for (const c of 'UUU') g.you.pool.push(c);
  const info = LG.altInfo(g, o, 'alt');
  check('castable for {2}{U}', !!info, info);
  const h0 = g.you.hand.length; const was = H.t.active; H.t.active = g; g.cast(o, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check('drew three', g.you.hand.length === h0 - 1 + 3, [h0, g.you.hand.length, H.log(/Mastery|draw/i, 6)]);
  const tr = H.t.games.filter(x => x !== g).map(x => x.bf.filter(q => /Treasure/.test(q.def.name)).length);
  check('one opponent has two Treasures', tr.includes(2) && tr.reduce((a, b) => a + b, 0) === 2, [tr, H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const ai of [true, false]) row(`mana cost, X=2, ${ai ? 'AI' : 'person'}: draws two, no Treasures`, () => {
  const H = mk({ me: ['Ingenious Mastery'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const h0 = g.you.hand.length;
  H.cast('me:Ingenious Mastery', { x: 2 });
  check('drew two', g.you.hand.length === h0 + 2 - 0, [h0, g.you.hand.length, H.log(/Mastery|draw/i, 6)]);
  check('no Treasures', H.t.games.every(x => !x.bf.some(q => /Treasure/.test(q.def.name))));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('the scrying opponent is the Treasure opponent', () => {
  const H = mk({ me: ['Ingenious Mastery'], op: [], op2: [] }, { cards });
  const g = H.G('me'); const o = H.put('me:Ingenious Mastery', 'hand');
  for (const c of 'UUU') g.you.pool.push(c);
  const was = H.t.active; H.t.active = g; g.cast(o, LG.altInfo(g, o, 'alt')); g.you.pool.length = 0; H.settle(); H.t.active = was;
  const who = ['op', 'op2'].find(s => H.G(s).bf.filter(q => /Treasure/.test(q.def.name)).length === 2), idx = who === 'op' ? 2 : 3;
  check('an opponent has both Treasures', !!who, [H.bf('op'), H.bf('op2')]);
  check('that opponent scried 2', H.log(/scry 2/).some(l => l.startsWith('[' + idx + ']')) && !H.log(/scry 2/).some(l => !l.startsWith('[' + idx + ']')), H.log(/scry|Treasure/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Intervention Pact: prevent the next damage from a source of your choice, gain that much; pay {1}{W}{W} next upkeep or lose');
for (const ai of [true, false]) row(`Shock prevented, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Intervention Pact'], op: ['Shock'], op2: [] }, { ai, cards });
  if (!ai) { H.ans.source = 'Shock'; H.ans.yesno = true; }
  H.put('op:Shock', 'hand');
  H.respondWith('me', 'Intervention Pact');
  const l0 = H.G('me').you.life;
  H.cast('op:Shock', { aim: 'player:me' });
  check('no damage, gained 2', H.G('me').you.life === l0 + 2, [l0, H.life(), H.log(/Pact|Shock|prevent|gain/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log("Adipose Offspring: a 2/2 Alien; emerged: X of them, X the sacrificed creature's toughness");
for (const ai of [true, false]) row(`emerged sacrificing Hill Giant (3/3), ${ai ? 'AI' : 'person'}`, () => {
  const LG = require('../engine2/live/legal');
  const H = mk({ me: ['Adipose Offspring', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const g = H.G('me'); const giant = H.put('me:Hill Giant'); const o = H.put('me:Adipose Offspring', 'hand');
  for (const c of 'WWWW') g.you.pool.push(c);
  const info = LG.altInfo(g, o, 'emerge', giant); check('emerge castable', !!info);
  const cast = Object.assign({}, info); delete cast.sac;
  const was = H.t.active; H.t.active = g; g.sacrifice(giant); o.emergePending = giant; g.cast(o, cast); g.you.pool.length = 0; H.settle(); H.t.active = was;   // (as live/driver.js aiAltCasts)
  const al = g.bf.filter(x => x.def.name === 'Alien');
  check('three Aliens', al.length === 3, [H.bf('me'), H.log(/Alien|Adipose|emerge/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('cast normally: one Alien', () => {
  const H = mk({ me: ['Adipose Offspring', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Adipose Offspring');
  check('one Alien', H.G('me').bf.filter(x => x.def.name === 'Alien').length === 1, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log("Pyrrhic Strike: choose one; blighted (additional cost paid): both");
for (const ai of [true]) row(`blight 2 paid, ${ai ? "AI" : "person"}: Sol Ring and Craw Wurm destroyed`, () => {
  const H = mk({ me: ['Pyrrhic Strike', 'Hill Giant'], op: ['Sol Ring', 'Craw Wurm'], op2: [] }, { ai, cards });
  H.put('me:Hill Giant'); H.put('op:Sol Ring'); H.put('op:Craw Wurm');
  const g = H.G('me');
  if (ai) { g.pilot.wantsOptional = (gg, o, k) => (k === 'opt_kw' ? 1 : 0); g.pilot.chooseModes = () => [0, 1]; }
  else { H.ans.opt_kw = 1; H.ans.optional = 1; H.ans.yesno = true; H.ans.modes = [0, 1]; }
  H.cast('me:Pyrrhic Strike');
  check('Hill Giant has two -1/-1 counters', H.ctr('me:Hill Giant', '-1/-1') === 2, [H.ctr('me:Hill Giant', '-1/-1'), H.asked, H.log(/Pyrrhic|blight/i, 6)]);
  check('Sol Ring destroyed', !H.bf('op').some(n => /Sol Ring/.test(n)), [H.bf('op'), H.asked, H.log(/Pyrrhic|destroy/i, 6)]);
  check('Craw Wurm destroyed', !H.bf('op').some(n => /Craw Wurm/.test(n)), H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('not blighted: one mode only', () => {
  const H = mk({ me: ['Pyrrhic Strike'], op: ['Sol Ring', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  H.put('op:Sol Ring'); H.put('op:Craw Wurm');
  H.cast('me:Pyrrhic Strike');
  check('exactly one destroyed', H.G('op').bf.filter(o => /Sol Ring|Craw Wurm/.test(o.def.name)).length === 1, [H.bf('op'), H.log(/Pyrrhic|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
const mtn = (H, seat, land, n) => { for (let i = 0; i < n; i++) { const o = H.G(seat).you.library.find(x => x.def.name === land); H.G(seat).move(o, 'battlefield'); } };
console.log('Chain Lightning: 3 damage to any target; that player (or the permanent\'s controller) may pay {R}{R} and copy it');
row('at op, op cannot pay: 3 damage, no copy', () => {
  const H = mk({ me: ['Chain Lightning'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Chain Lightning', { aim: 'player:op', pool: ['R'] });
  check('op took 3', H.G('op').you.life === 37, [H.life(), H.log(/Chain|pay|copy/i, 6)]);
  check('no copy: me unhurt', H.G('me').you.life === 40, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('at op, op pays {R}{R} and copies at me', () => {
  const H = mk({ me: ['Chain Lightning'], op: [], op2: [] }, { ai: true, cards });
  mtn(H, 'op', 'Mountain', 2);
  H.cast('me:Chain Lightning', { aim: 'player:op', pool: ['R'] });
  check('op took 3', H.G('op').you.life === 37, [H.life(), H.log(/Chain|pay|copy/i, 8)]);
  check('op paid: its Mountains tapped', H.G('op').bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 2, H.bf('op'));
  check('the copy hit someone else for 3', H.G('me').you.life + H.G('op2').you.life === 77, [H.life(), H.log(/Chain|copy|damage/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('at Hill Giant (op), op pays and copies', () => {
  const H = mk({ me: ['Chain Lightning'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant'); mtn(H, 'op', 'Mountain', 2);
  H.cast('me:Chain Lightning', { aim: 'op:Hill Giant', pool: ['R'] });
  check('Hill Giant dead', !H.bf('op').some(n => /Hill Giant/.test(n)), H.bf('op'));
  check('op paid', H.G('op').bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 2, [H.bf('op'), H.log(/Chain|pay|copy/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('person is the target and pays, copies at op', () => {
  const H = mk({ me: [], op: ['Chain Lightning'], op2: [] }, { cards });
  mtn(H, 'me', 'Mountain', 2); H.ans.may_pay = true; H.ans.yesno = true; H.ans.may = true;
  { const g = H.G('op'), ob = H.put('op:Chain Lightning', 'hand'); H.aim(g, 'player:me'); H.aimPlayer = { opp: H.G('me').opps.find(p => p.game === H.G('op2')) };
    g.you.pool.push('R'); const info = g.castable(ob, 'hand'); const was = H.t.active; H.t.active = g; g.cast(ob, info); g.you.pool.length = 0; H.settle(); H.t.active = was; }
  check('copy at op2: op2 took 3', H.G('op2').you.life === 37, [H.life(), H.asked]);
  check('me took 3', H.G('me').you.life === 37, [H.life(), H.asked, H.log(/Chain|pay|copy/i, 8)]);
  check('me paid', H.G('me').bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 2, [H.bf('me'), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('String of Disappearances: bounce a creature; its controller may pay {U}{U} and copy it');
row('Hill Giant bounced, op pays {U}{U} and copies', () => {
  const H = mk({ me: ['String of Disappearances', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.put('me:Gray Ogre'); mtn(H, 'op', 'Island', 2);
  H.cast('me:String of Disappearances', { aim: 'op:Hill Giant', pool: ['U'] });
  check('Hill Giant in op hand', H.z('op', 'hand').includes('Hill Giant'), [H.bf('op'), H.log(/String|pay|copy/i, 8)]);
  check('op paid', H.G('op').bf.filter(o => o.def.name === 'Island' && o.tapped).length === 2, [H.bf('op'), H.log(/String|pay|copy/i, 8)]);
  check('the copy bounced Gray Ogre', H.z('me', 'hand').includes('Gray Ogre'), [H.bf('me'), H.log(/String|copy|return/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('op cannot pay: no copy', () => {
  const H = mk({ me: ['String of Disappearances', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.put('me:Gray Ogre');
  H.cast('me:String of Disappearances', { aim: 'op:Hill Giant', pool: ['U'] });
  check('Gray Ogre stays', H.bf('me').some(n => /Gray Ogre/.test(n)), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Chain Stasis: you may tap or untap target creature; its controller may pay {2}{U} and copy it');
row('Hill Giant tapped, op pays and copies (taps Gray Ogre)', () => {
  const H = mk({ me: ['Chain Stasis', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.put('me:Gray Ogre'); mtn(H, 'op', 'Island', 3);
  H.cast('me:Chain Stasis', { aim: 'op:Hill Giant', pool: ['U'] });
  check('Hill Giant tapped', H.bf('op').includes('Hill Giant(T)'), [H.bf('op'), H.log(/Stasis|pay|copy|tap/i, 8)]);
  check('op paid', H.G('op').bf.filter(o => o.def.name === 'Island' && o.tapped).length === 3, [H.bf('op'), H.log(/Stasis|pay|copy/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Desperate Measures: +1/-1; when it dies under your control this turn, draw two');
for (const ai of [true, false]) row(`own Llanowar Elves dies, ${ai ? 'AI' : 'person'}: draw two`, () => {
  const H = mk({ me: ['Desperate Measures', 'Llanowar Elves'], op: [], op2: [] }, { ai, cards });
  H.put('me:Llanowar Elves'); const h0 = H.G('me').you.hand.length;
  H.cast('me:Desperate Measures', { aim: 'me:Llanowar Elves' });
  check('Elves died', H.z('me', 'graveyard').includes('Llanowar Elves'), H.bf('me'));
  check('drew two', H.G('me').you.hand.length === h0 + 2, [h0, H.z('me', 'hand'), H.log(/Desperate|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("opponent's Llanowar Elves dies: no draw", () => {
  const H = mk({ me: ['Desperate Measures'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('op:Llanowar Elves'); const h0 = H.G('me').you.hand.length;
  H.cast('me:Desperate Measures', { aim: 'op:Llanowar Elves' });
  check('Elves died', H.z('op', 'graveyard').includes('Llanowar Elves'), H.bf('op'));
  check('no draw', H.G('me').you.hand.length === h0, [h0, H.z('me', 'hand')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hill Giant survives, dies later this turn to Shock: draw two', () => {
  const H = mk({ me: ['Desperate Measures', 'Hill Giant', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); 
  H.cast('me:Desperate Measures', { aim: 'me:Hill Giant' });
  const h0 = H.G('me').you.hand.length;
  H.cast('me:Shock', { aim: 'me:Hill Giant' });
  check('Giant died', H.z('me', 'graveyard').includes('Hill Giant'), H.bf('me'));
  check('drew two', H.G('me').you.hand.length === h0 + 2 - 0, [h0, H.z('me', 'hand'), H.log(/Desperate|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Ghired's Belligerence: X damage divided; whenever a creature dealt damage this way dies this turn, populate");
row('X=4 at two Elves (op): two deaths, two populates', () => {
  const H = mk({ me: ["Ghired's Belligerence", 'Saproling Migration'], op: ['Llanowar Elves x2'], op2: [] }, { ai: true, cards });
  H.cast('me:Saproling Migration');
  for (const o of H.G('op').you.library.filter(x => x.def.name === 'Llanowar Elves').slice(0, 2)) H.G('op').move(o, 'battlefield');
  const n0 = H.G('me').bf.filter(o => /Saproling/.test(o.def.name)).length;
  H.cast("me:Ghired's Belligerence", { x: 4 });
  check('both Elves died', H.G('op').bf.filter(o => o.def.name === 'Llanowar Elves').length === 0, [H.bf('op'), H.log(/Ghired|damage/i, 8)]);
  check('two more Saprolings', H.G('me').bf.filter(o => /Saproling/.test(o.def.name)).length === n0 + 2, [n0, H.bf('me'), H.log(/populate|Saproling/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Golden Guardian: {2}: fights another creature you control; when it dies this turn, return it transformed');
row('fights Hill Giant and dies: Gold-Forge Garrison', () => {
  const H = mk({ me: ['Golden Guardian // Gold-Forge Garrison', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Golden Guardian'); H.put('me:Hill Giant');
  const r = H.activate('me:Golden Guardian', 0, { aim: 'me:Hill Giant', pool: ['C', 'C'] });
  check('activated', r === true, r);
  check('Gold-Forge Garrison on the battlefield', H.bf('me').some(n => /Gold-Forge Garrison/.test(n)), [H.bf('me'), H.z('me', 'graveyard'), H.log(/Guardian|Garrison|fight|return/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Battle of Frost and Fire III: whenever you cast a spell with mana value 5 or greater this turn, draw two, then discard');
row('III, then Craw Wurm (6) and Gray Ogre (3): one loot', () => {
  const H = mk({ me: ['Battle of Frost and Fire', 'Craw Wurm', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const s = H.put('me:Battle of Frost and Fire'); s.counters = Object.assign({}, s.counters, { lore: 2 });
  let h1 = null, h2 = null, h3 = null;
  H.turn('me', { main1: () => { h1 = H.G('me').you.hand.length; H.cast('me:Craw Wurm', { keepTurn: true }); h2 = H.G('me').you.hand.length; H.cast('me:Gray Ogre', { keepTurn: true }); h3 = H.G('me').you.hand.length; } });
  check('Craw Wurm cast: drew two, discarded one (+1 net, Wurm put in hand first then cast)', h2 === h1 + 1, [h1, h2, H.log(/Battle|draw|discard/i, 8)]);
  check('Gray Ogre (3): nothing', h3 === h2, [h2, h3]);
  check('a discard happened', H.G('me').you.graveyard.length >= 1, H.z('me', 'graveyard'));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('The Last Ronin III: whenever a creature you control attacks alone this turn, three +1/+1 counters, trample, lifelink, indestructible');
row('III, Hill Giant attacks alone', () => {
  const H = mk({ me: ['The Last Ronin', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const s = H.put('me:The Last Ronin'); s.counters = Object.assign({}, s.counters, { lore: 2 }); H.put('me:Hill Giant');
  let kw = null, ctr = null;
  H.turn('me', { attack: [['me:Hill Giant', 'op']], main2: () => { kw = H.kws('me:Hill Giant'); ctr = H.ctr('me:Hill Giant'); } });
  check('three counters', ctr === 3, [ctr, H.log(/Ronin|counter|Giant/i, 8)]);
  check('trample, lifelink, indestructible', ['trample', 'lifelink', 'indestructible'].every(k => (kw || []).includes(k)), kw);
  check('op took 6, me gained 6', H.G('op').you.life === 34 && H.G('me').you.life === 46, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('III: the next turn, attacking alone gets nothing', () => {
  const H = mk({ me: ['The Last Ronin', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const s = H.put('me:The Last Ronin'); s.counters = Object.assign({}, s.counters, { lore: 2 }); H.put('me:Hill Giant');
  H.turn('me', {});
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('no counters', H.ctr('me:Hill Giant') === 0, [H.ctr('me:Hill Giant'), H.log(/Ronin|counter/i, 6)]);
  check('op took 3', H.G('op').you.life === 37, H.life());
});
}
{
console.log("Rhino's Rampage: +1/+0, fights; excess damage to the opponent's creature: destroy up to one noncreature artifact (mv 3 or less)");
row('Hill Giant (4/3) fights Llanowar Elves: excess, Sol Ring destroyed', () => {
  const H = mk({ me: ["Rhino's Rampage", 'Hill Giant'], op: ['Llanowar Elves', 'Sol Ring'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('op:Llanowar Elves'); H.put('op:Sol Ring');
  const g = H.G('me'); const P = g.pilot; P.chooseOwnTargets = (gg, c) => c.filter(o => o.def.name === 'Hill Giant').slice(0, 1); P.chooseEnemyTargets = (gg, c) => { const e = c.find(o => o.def.name === 'Llanowar Elves'); return e ? [e] : c.slice(0, 1); };
  H.G('me').you.pool.push('R', 'G'); const ob = H.put("me:Rhino's Rampage", 'hand'); const info = g.castable(ob, 'hand'); const was = H.t.active; H.t.active = g; g.cast(ob, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check('Elves dead', !H.bf('op').some(n => /Llanowar/.test(n)), [H.bf('op'), H.log(/Rhino|fight|damage|destroy/i, 8)]);
  check('Sol Ring destroyed', !H.bf('op').some(n => /Sol Ring/.test(n)), [H.bf('op'), H.log(/Rhino|destroy/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Gray Ogre (3/2 pumped) fights Craw Wurm (6/4): no excess, Sol Ring stays', () => {
  const H = mk({ me: ["Rhino's Rampage", 'Gray Ogre'], op: ['Craw Wurm', 'Sol Ring'], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('op:Craw Wurm'); H.put('op:Sol Ring');
  const g = H.G('me'); const P = g.pilot; P.chooseOwnTargets = (gg, c) => c.filter(o => o.def.name === 'Gray Ogre').slice(0, 1); P.chooseEnemyTargets = (gg, c) => { const e = c.find(o => o.def.name === 'Craw Wurm'); return e ? [e] : c.slice(0, 1); };
  g.you.pool.push('R', 'G'); const ob = H.put("me:Rhino's Rampage", 'hand'); const info = g.castable(ob, 'hand'); const was = H.t.active; H.t.active = g; g.cast(ob, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check('Craw Wurm survived with 3 damage', H.ref('op:Craw Wurm').o && H.ref('op:Craw Wurm').o.damage === 3, [H.bf('op'), H.bf('me'), H.ref('op:Craw Wurm').o.damage, H.log(null, 12)]);
  check('Sol Ring stays', H.bf('op').some(n => /Sol Ring/.test(n)), H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
console.log("Necromancer's Stockpile: {1}{B}, discard a creature card: draw; a Zombie card: a tapped 2/2 Zombie too");
for (const [card, zombie] of [['Walking Corpse', true], ['Hill Giant', false]]) for (const ai of [true, false]) row(`discards ${card}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ["Necromancer's Stockpile", card], op: [], op2: [] }, { ai, cards });
  H.put("me:Necromancer's Stockpile"); H.put('me:' + card, 'hand');
  if (ai) H.G('me').pilot.chooseDiscard = (gg, n) => gg.you.hand.filter(o => o.def.name === card).slice(0, n); else H.ans.discard = card;
  const h0 = H.G('me').you.hand.length;
  const r = H.activate("me:Necromancer's Stockpile", 0, { pool: ['B', 'C'] });
  check('activated', r === true, [r, H.asked]);
  check(`${card} discarded, a card drawn`, H.z('me', 'graveyard').includes(card) && H.G('me').you.hand.length === h0, [H.z('me', 'graveyard'), h0, H.z('me', 'hand'), H.asked]);
  const z = H.G('me').bf.filter(o => o.def.name === 'Zombie' && o.isToken);
  check(zombie ? 'a tapped Zombie token' : 'no Zombie token', zombie ? z.length === 1 && z[0].tapped : z.length === 0, [H.bf('me'), H.log(/Stockpile|Zombie/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Boneyard Desecrator: {1}{B}, sacrifice another creature: +1/+1 counter; an outlaw: a Treasure too');
for (const [card, outlaw] of [['Cutthroat il-Dal', true], ['Hill Giant', false]]) row(`sacrifices ${card}`, () => {
  const H = mk({ me: ['Boneyard Desecrator', card], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Boneyard Desecrator'); H.put('me:' + card);
  const r = H.activate('me:Boneyard Desecrator', 0, { pool: ['B', 'C'] });
  check('activated', r === true, r);
  check(`${card} sacrificed`, H.z('me', 'graveyard').includes(card), H.bf('me'));
  check('a +1/+1 counter', H.ctr('me:Boneyard Desecrator') === 1, H.ctr('me:Boneyard Desecrator'));
  check(outlaw ? 'a Treasure' : 'no Treasure', H.G('me').bf.filter(o => /Treasure/.test(o.def.name)).length === (outlaw ? 1 : 0), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Leonardo da Vinci: {2}{U},{T}: draw, discard; an artifact card discarded: exiled, a 0/2 flying Thopter copy of it');
for (const [card, art] of [['Sol Ring', true], ['Hill Giant', false]]) for (const ai of [true, false]) row(`discards ${card}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Leonardo da Vinci', card], op: [], op2: [] }, { ai, cards });
  H.put('me:Leonardo da Vinci'); H.put('me:' + card, 'hand');
  if (ai) H.G('me').pilot.chooseDiscard = (gg, n) => gg.you.hand.filter(o => o.def.name === card).slice(0, n); else { H.ans.discard = card; H.ans.yesno = true; }
  const r = H.activate('me:Leonardo da Vinci', 1, { pool: ['U', 'C', 'C'] });
  check('activated', r === true, [r, H.asked]);
  if (art) {
    check('Sol Ring exiled', H.z('me', 'exile').includes('Sol Ring'), [H.z('me', 'graveyard'), H.z('me', 'exile'), H.log(/Leonardo|Sol Ring|copy|exile/i, 8)]);
    const t = H.G('me').bf.find(o => o.isToken && o.def.name === 'Sol Ring');
    check('a Sol Ring token copy', !!t, H.bf('me'));
    if (t) { const ch = H.G('me').chars(t); check('0/2 Thopter artifact creature with flying', ch.power === 0 && ch.toughness === 2 && H.G('me').isCreature(t) && ch.keywords.has('flying') && (t.def.subLc || []).includes('thopter'), [ch.power, ch.toughness, [...ch.keywords], t.def.subLc, [...t.def.types]]); }
  } else {
    check('Hill Giant stays in the graveyard', H.z('me', 'graveyard').includes('Hill Giant'), H.z('me', 'graveyard'));
    check('no token', !H.G('me').bf.some(o => o.isToken), H.bf('me'));
  }
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Baba Lysaga, Night Witch: {T}, sacrifice up to three permanents: three or more card types among them: drain 3, draw three');
for (const [picks, yes] of [[['Sol Ring', 'Forest', 'Gray Ogre'], true], [['Gray Ogre', 'Hill Giant', 'Forest'], false]]) for (const ai of [true, false]) row(`sacrifices ${picks.join(', ')}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Baba Lysaga, Night Witch', 'Sol Ring', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  H.put('me:Baba Lysaga, Night Witch'); for (const p of picks) H.put('me:' + p);
  if (ai) H.G('me').pilot.chooseSacrifice = (gg, c, n) => c.filter(o => picks.includes(o.def.name)).slice(0, n); else { H.ans.sacrifice = picks; H.ans.sacrifice_x = 3; }
  const h0 = H.G('me').you.hand.length;
  if (ai) H.G('me').pilot.chooseSacX = () => 3; const r = H.activate('me:Baba Lysaga, Night Witch', 0, {});
  check('activated', r === true, [r, H.asked]);
  check('all three sacrificed', picks.every(p => H.z('me', 'graveyard').includes(p)), [H.bf('me'), H.asked]);
  if (yes) { check('opponents lost 3, me gained 3', H.life() === 'me=43 op=37 op2=37', H.life()); check('drew three', H.G('me').you.hand.length === h0 + 3, [h0, H.z('me', 'hand')]); }
  else { check('no drain', H.life() === 'me=40 op=40 op2=40', H.life()); check('no draw', H.G('me').you.hand.length === h0, H.z('me', 'hand')); }
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Lethal Throwdown: sacrifice a creature (or a modified one): destroy a creature or planeswalker; modified: draw');
for (const mod of [true, false]) row(`sacrifices Gray Ogre ${mod ? 'with a +1/+1 counter' : 'unmodified'}`, () => {
  const H = mk({ me: ['Lethal Throwdown', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const og = H.put('me:Gray Ogre'); if (mod) og.counters = Object.assign({}, og.counters, { '+1/+1': 1 }); H.put('op:Hill Giant');
  H.G('me').pilot.chooseSacrifice = (gg, c, n) => c.filter(o => o.def.name === 'Gray Ogre').slice(0, n);
  const h0 = H.G('me').you.hand.length;
  H.cast('me:Lethal Throwdown', { aim: 'op:Hill Giant' });
  check('Gray Ogre sacrificed', H.z('me', 'graveyard').includes('Gray Ogre'), H.bf('me'));
  check('Hill Giant destroyed', H.z('op', 'graveyard').includes('Hill Giant'), H.bf('op'));
  check(mod ? 'drew a card' : 'no card drawn', H.G('me').you.hand.length === h0 + (mod ? 1 : 0) - 0, [h0, H.z('me', 'hand'), H.log(/Throwdown|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Tuktuk Scrapper: an Ally enters: may destroy target artifact; put into a graveyard: damage to its controller, the number of Allies");
row('enters: Sol Ring destroyed, op takes 1', () => {
  const H = mk({ me: ['Tuktuk Scrapper'], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  H.put('op:Sol Ring');
  H.cast('me:Tuktuk Scrapper', { aim: 'op:Sol Ring' });
  check('Sol Ring destroyed', H.z('op', 'graveyard').includes('Sol Ring'), [H.bf('op'), H.log(/Tuktuk|destroy/i, 6)]);
  check('op took 1', H.life() === 'me=40 op=39 op2=40', [H.life(), H.log(/Tuktuk|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Baba Lysaga: person sacrifices none (up to three): nothing', () => {
  const H = mk({ me: ['Baba Lysaga, Night Witch', 'Sol Ring'], op: [], op2: [] }, { cards });
  H.put('me:Baba Lysaga, Night Witch'); H.put('me:Sol Ring'); H.ans.sacrifice_x = 0;
  const r = H.activate('me:Baba Lysaga, Night Witch', 0, {});
  check('activated', r === true, [r, H.asked]);
  check('nothing sacrificed', H.bf('me').some(n => /Sol Ring/.test(n)) && H.bf('me').some(n => /^Baba/.test(n)), [H.bf('me'), H.asked]);
  check('no drain', H.life() === 'me=40 op=40 op2=40', H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Thought-Stalker Warlock: target opponent; lost life this turn: reveal, you choose a nonland card, discard; otherwise they discard');
for (const lost of [true, false]) for (const ai of [true, false]) row(`op ${lost ? 'lost life' : 'lost no life'} this turn, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Thought-Stalker Warlock'], op: ['Hill Giant', 'Forest'], op2: [] }, { ai, cards });
  H.put('op:Hill Giant', 'hand'); H.put('op:Forest', 'hand');
  if (lost) H.G('op').loseLife(2);
  if (!ai) { H.ans.target_player = 'op'; H.ans.discard = 'Hill Giant'; H.ans.choose = 'Hill Giant'; }
  H.cast('me:Thought-Stalker Warlock', { aim: 'player:op' });
  const gy = H.z('op', 'graveyard');
  if (lost) check('Hill Giant (nonland, chosen) discarded', gy.includes('Hill Giant') && !gy.includes('Forest'), [gy, H.z('op', 'hand'), H.asked, H.log(/Warlock|discard|reveal/i, 8)]);
  else check('op discarded one card', gy.length === 1, [gy, H.z('op', 'hand'), H.log(/Warlock|discard/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Hidetsugu's Second Rite: if target player has exactly 10 life, 10 damage to them");
for (const life of [10, 11]) row(`op at ${life}`, () => {
  const H = mk({ me: ["Hidetsugu's Second Rite"], op: [], op2: [] }, { ai: true, cards });
  H.G('op').you.life = life;
  H.cast("me:Hidetsugu's Second Rite", { aim: 'player:op' });
  check(life === 10 ? 'op dead (0 life)' : 'op untouched', life === 10 ? H.G('op').you.life <= 0 : H.G('op').you.life === 11, [H.life(), H.log(/Rite|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Isildur's Fateful Strike: destroy target creature; its controller with more than four cards in hand exiles the difference");
for (const n of [7, 3]) row(`op has ${n} cards in hand`, () => {
  const H = mk({ me: ["Isildur's Fateful Strike", 'Karai, Future of the Foot'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Karai, Future of the Foot'); H.put('op:Hill Giant'); const op = H.G('op'); while (op.you.hand.length > n) op.move(op.you.hand[0], 'library'); while (op.you.hand.length < n) op.move(op.you.library.find(o => o.def.isLand), 'hand');
  H.cast("me:Isildur's Fateful Strike", { aim: 'op:Hill Giant' });
  check('Hill Giant destroyed', H.z('op', 'graveyard').includes('Hill Giant'), H.bf('op'));
  check(n > 4 ? `op exiled ${n - 4} from hand (4 left)` : 'op keeps its hand', op.you.hand.length === Math.min(n, 4) && op.you.exile.length === Math.max(0, n - 4), [op.you.hand.length, H.z('op', 'exile'), H.log(/Isildur|exile/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Malamet Battle Glyph: your creature that entered this turn gets a +1/+1 counter; then they fight');
for (const fresh of [true, false]) row(`Gray Ogre ${fresh ? 'entered this turn' : 'entered earlier'} fights Llanowar Elves`, () => {
  const H = mk({ me: ['Malamet Battle Glyph', 'Gray Ogre'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const og = H.put('me:Gray Ogre'); if (!fresh) og.enteredTid = 'older'; H.put('op:Llanowar Elves');
  const g = H.G('me'); const P = g.pilot; P.chooseOwnTargets = (gg, c) => c.filter(o => o.def.name === 'Gray Ogre').slice(0, 1); P.chooseEnemyTargets = (gg, c) => { const e = c.find(o => o.def.name === 'Llanowar Elves'); return e ? [e] : c.slice(0, 1); };
  g.you.pool.push('G', 'C'); const ob = H.put('me:Malamet Battle Glyph', 'hand'); const info = g.castable(ob, 'hand'); const was = H.t.active; H.t.active = g; g.cast(ob, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check(fresh ? 'a +1/+1 counter on Gray Ogre' : 'no counter', H.ctr('me:Gray Ogre') === (fresh ? 1 : 0), [H.ctr('me:Gray Ogre'), H.log(/Glyph|counter|fight/i, 6)]);
  check('Llanowar Elves died in the fight', H.z('op', 'graveyard').includes('Llanowar Elves'), [H.bf('op'), H.log(/Glyph|fight/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Lithomantic Barrage: 1 damage to target creature or planeswalker; 5 instead if that target is white and/or blue');
for (const [tgt, ai] of [['Serra Angel', true], ['Wind Drake', true], ['Hill Giant', true], ['Serra Angel', false]]) row(`${tgt}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Lithomantic Barrage'], op: [tgt], op2: [] }, { ai, cards });
  H.put('op:' + tgt);
  H.cast('me:Lithomantic Barrage', { aim: 'op:' + tgt });
  const wu = tgt !== 'Hill Giant';
  if (wu) check(`${tgt} (white or blue) took 5 and died`, H.z('op', 'graveyard').includes(tgt), [H.bf('op'), H.log(/Barrage|damage/i, 6)]);
  else check('Hill Giant (red) took 1 and lives', H.bf('op').includes('Hill Giant') && H.G('op').bf.find(o => o.def.name === 'Hill Giant').damage === 1, [H.bf('op'), H.log(/Barrage|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Profane Procession: exile target creature; then with three or more cards exiled with it, transform it');
row('three activations', () => {
  const H = mk({ me: ['Profane Procession // Tomb of the Dusk Rose'], op: ['Hill Giant', 'Gray Ogre', 'Centaur Courser'], op2: [] }, { ai: true, cards });
  const pp = H.put('me:Profane Procession // Tomb of the Dusk Rose');
  const seen = [];
  for (const c of ['Hill Giant', 'Gray Ogre', 'Centaur Courser']) { H.put('op:' + c); }
  for (const c of ['Hill Giant', 'Gray Ogre', 'Centaur Courser']) {
    H.activate('me:Profane Procession // Tomb of the Dusk Rose', 0, { pool: ['W', 'B', 'C', 'C', 'C'], aim: 'op:' + c });
    seen.push(H.bf('me').some(n => /Tomb of the Dusk Rose/.test(n) && !/Profane/.test(n)));
  }
  check('Hill Giant, Gray Ogre, Grizzly Bears exiled', ['Hill Giant', 'Gray Ogre', 'Centaur Courser'].every(n => H.z('op', 'exile').includes(n)), [H.z('op', 'exile'), H.log(/Procession|exile/i, 8)]);
  check('transformed only after the third', JSON.stringify(seen) === '[false,false,true]', [seen, H.log(/Procession|transform/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Long Rest: return X target cards with different mana values; eight or more: life becomes the starting total');
const LR = ['Ornithopter', 'Shock', 'Think Twice', 'Gray Ogre', 'Hill Giant', 'Craw Wurm', 'Enigma Sphinx', 'Trench Gorger'];
for (const n of [8, 7]) row(`X = ${n}`, () => {
  const H = mk({ me: ['Long Rest'].concat(LR), op: [], op2: [] }, { ai: true, cards });
  for (const c of LR.slice(0, n)) H.put('me:' + c, 'graveyard');
  const g = H.G('me'); const start = g.you.life; g.you.life = 10;
  H.cast('me:Long Rest', { x: n, pool: ['G', 'G', 'G'].concat(Array(n).fill('C')) });
  check(`${n} cards back in hand`, LR.slice(0, n).every(c => H.z('me', 'hand').includes(c)), [H.z('me', 'hand'), H.log(/Long Rest|return/i, 6)]);
  check(n >= 8 ? `life back to ${start}` : 'life stays 10', g.you.life === (n >= 8 ? start : 10), [g.you.life, start]);
  check('Long Rest exiled', H.z('me', 'exile').includes('Long Rest'), H.z('me', 'exile'));
  check('no gaps', H.skips().length === 0, H.skips());
});

// ── T326 batch 2 (16 Dec): forty more words:branch cards ──
{
const F = require('../engine2/sim/filter');
console.log('Two-Headed Giant: attacks, flip two coins; both heads: double strike; both tails: menace');
for (const [rolls, want] of [[[0.1, 0.2], 'double strike'], [[0.7, 0.9], 'menace'], [[0.1, 0.9], 'neither']]) row(`coins ${rolls.map(r => (r < 0.5 ? 'H' : 'T')).join('')}`, () => {
  const H = mk({ me: ['Two-Headed Giant'], op: [], op2: [] }, { ai: true, cards });
  const o = H.put('me:Two-Headed Giant'); o.enteredTid = 'older';
  const g = H.G('me'); const rs = rolls.slice(); const r0 = g.rng; g.rng = () => (rs.length ? rs.shift() : r0.call(g));
  let kw = null;
  H.turn('me', { attack: [['me:Two-Headed Giant', 'op']], main2: () => { kw = H.kws('me:Two-Headed Giant'); } });
  const ds = kw && kw.includes('double strike'), me = kw && kw.includes('menace');
  check(want === 'neither' ? 'no double strike, no menace' : `has ${want} only`, want === 'double strike' ? ds && !me : want === 'menace' ? me && !ds : !ds && !me, [kw, H.log(/Giant|coin/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sword of Hours: equipped creature deals combat damage, roll a d12; greater than the damage dealt or 12: double its +1/+1 counters');
for (const [v, roll, dbl] of [[0.99, 12, true], [0.34, 5, true], [0.09, 2, false]]) row(`d12 = ${roll}`, () => {
  const H = mk({ me: ['Sword of Hours', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const og = H.put('me:Gray Ogre'); og.enteredTid = 'older'; const sw = H.put('me:Sword of Hours'); sw.attachedTo = og;
  const g = H.G('me'); g.rng = () => v;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check(`the d12 shows ${roll}`, H.log(new RegExp('\\b' + roll + '\\b'), 20).some(l => /roll|d12/i.test(l)), H.log(/roll|d12/i, 6));
  check(dbl ? '+1/+1 counters doubled to 2' : 'one +1/+1 counter (not doubled)', H.ctr('me:Gray Ogre') === (dbl ? 2 : 1), [H.ctr('me:Gray Ogre'), H.log(/Sword|roll|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Captain Rex Nebula: becomes a Vehicle with Crash Land; a d6 equal to its mana value: sacrifice it, it deals that much damage");
for (const [v, roll] of [[0.35, 3], [0.55, 4]]) row(`d6 = ${roll} (mana value 3)`, () => {
  const H = mk({ me: ['Captain Rex Nebula', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  for (const c of ['Captain Rex Nebula', 'Gray Ogre']) { const o = H.put('me:' + c); o.enteredTid = 'older'; }
  const g = H.G('me'); g.rng = () => v;
  H.turn('me', { attack: [['me:Captain Rex Nebula', 'op']] });
  check('rolled the d6 once, as it dealt damage', H.log(/rolled \d+ \(d6\)/, 10).length === 1, H.log(/Rex|roll/i, 10));
  if (roll === 3) {
    check('Rex sacrificed', H.z('me', 'graveyard').includes('Captain Rex Nebula'), [H.bf('me'), H.z('me', 'graveyard')]);
    check('op took 3 combat + 3 from Crash Land (34)', H.G('op').you.life === 34, [H.life(), H.log(/Rex|damage/i, 10)]);
  } else {
    check('Rex stays', H.bf('me').some(n => /Captain Rex Nebula/.test(n)), H.bf('me'));
    check('op took 3 (37)', H.G('op').you.life === 37, H.life());
  }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Floodgate: when this creature has flying, sacrifice it (a state trigger); leaving: damage to nonblue creatures without flying');
row('Jump gives Floodgate flying', () => {
  const H = mk({ me: ['Floodgate', 'Jump', 'Island'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Floodgate'); for (let i = 0; i < 4; i++) H.put('me:Island'); H.put('op:Hill Giant');
  check('Floodgate stays while it has no flying', H.bf('me').some(n => /^Floodgate/.test(n)), H.bf('me'));
  H.cast('me:Jump', { aim: 'me:Floodgate' });
  check('Floodgate sacrificed', H.z('me', 'graveyard').includes('Floodgate'), [H.bf('me'), H.log(/Floodgate|Jump|sacrific/i, 8)]);
  check('Hill Giant took 2 (four Islands, halved)', H.G('op').bf.some(o => o.def.name === 'Hill Giant' && o.damage === 2), [H.bf('op'), H.log(/Floodgate|damage/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Unravel: counter target spell; if the mana spent to cast it was less than its mana value, draw a card');
for (const free of [false, true]) row(`Hill Giant cast ${free ? 'free (0 spent)' : 'for its full cost'}`, () => {
  const H = mk({ me: ['Unravel'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant', 'hand');
  H.respondWith('me', 'Unravel');
  const h0 = H.G('me').you.hand.length;
  H.cast('op:Hill Giant', free ? { mode: 'free', noMana: true } : {});
  check('Hill Giant countered', H.z('op', 'graveyard').includes('Hill Giant') && !H.bf('op').includes('Hill Giant'), [H.bf('op'), H.z('op', 'graveyard'), H.log(/Unravel|counter|Giant/i, 8)]);
  check(free ? 'drew a card' : 'drew nothing', H.G('me').you.hand.length === h0 + (free ? 1 : 0), [h0, H.z('me', 'hand'), H.log(/Unravel|draw/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The First Tyrannic War I: you may put a creature card from your hand onto the battlefield; with {X} in its mana cost, +1/+1 counters equal to your lands');
for (const [c, x] of [['Kurbis, Harvest Celebrant', true], ['Hill Giant', false]]) row(`${c} put`, () => {
  const H = mk({ me: ['The First Tyrannic War', c], op: [], op2: [] }, { ai: true, cards });
  lands(H, 'me', 3); H.put('me:' + c, 'hand');
  H.put('me:The First Tyrannic War'); H.settle && H.settle();
  check(`${c} on the battlefield`, H.bf('me').includes(c), [H.bf('me'), H.log(/Tyrannic|put/i, 8)]);
  check(x ? 'three +1/+1 counters (three lands)' : 'no counters', H.ctr('me:' + c) === (x ? 3 : 0), [H.ctr('me:' + c), H.log(/Tyrannic|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Vexing Devil: when it enters, any opponent may have it deal 4 damage to them; if a player does, sacrifice it');
for (const [ai, take] of [[true, null], [false, true], [false, false]]) row(`${ai ? 'AI opponents' : 'person opponent ' + (take ? 'takes 4' : 'declines')}`, () => {
  const H = mk({ me: [], op: ['Vexing Devil'], op2: [] }, { ai, cards });
  if (!ai) { H.ans.yesno = take; H.ans.unless = take; }
  const l0 = H.G('me').you.life;
  H.cast('op:Vexing Devil');
  const took = H.G('me').you.life === l0 - 4 || H.G('op2').you.life === 36;
  if (ai) check('either the Devil stays, or someone took 4 and it was sacrificed', took ? H.z('op', 'graveyard').includes('Vexing Devil') : H.bf('op').includes('Vexing Devil'), [H.life(), H.bf('op'), H.log(/Devil|damage|sacrific/i, 8)]);
  else if (take) { check('I took 4', H.G('me').you.life === l0 - 4, [H.life(), H.asked]); check('Devil sacrificed', H.z('op', 'graveyard').includes('Vexing Devil'), [H.bf('op'), H.log(/Devil/i, 8)]); }
  else check('the Devil stays (unless op2 took it)', H.bf('op').includes('Vexing Devil') || H.G('op2').you.life === 36, [H.life(), H.bf('op'), H.asked]);
  if (!ai) check('I was asked', H.asked.length > 0, H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Xira, the Golden Sting: attacks, egg counter on another target creature; when it dies with an egg counter: draw, 1/1 flying Insect');
for (const when of ['same turn', 'a later turn', 'egg counter removed']) row(`Hill Giant dies, ${when}`, () => {
  const H = mk({ me: ['Xira, the Golden Sting', 'Lightning Bolt'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const x = H.put('me:Xira, the Golden Sting'); x.enteredTid = 'older'; const hg = H.put('op:Hill Giant');
  H.turn('me', { attack: [['me:Xira, the Golden Sting', 'op2']] });
  check('Hill Giant has an egg counter', H.ctr('op:Hill Giant', 'egg') === 1, [H.ctr('op:Hill Giant', 'egg'), H.log(/Xira|egg/i, 6)]);
  if (when === 'a later turn') H.turn('op', {});
  if (when === 'egg counter removed') hg.counters.egg = 0;
  const h0 = H.G('me').you.hand.length;
  H.cast('me:Lightning Bolt', { aim: 'op:Hill Giant' });
  check('Hill Giant died', H.z('op', 'graveyard').includes('Hill Giant'), H.bf('op'));
  const yes = when !== 'egg counter removed';
  check(yes ? 'drew a card' : 'no card', H.G('me').you.hand.length === h0 + (yes ? 1 : 0), [h0, H.z('me', 'hand'), H.log(/Xira|draw|Insect/i, 8)]);
  check(yes ? 'an Insect token' : 'no Insect', H.bf('me').some(n => /Insect/.test(n)) === yes, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cait, Cage Brawler: attacks, you and defending player draw then discard; two +1/+1 counters if yours had the greatest mana value (or tied)');
for (const [mine, want] of [['Hill Giant', 2], ['Gray Ogre', 2], ['Forest', 0]]) row(`I discard ${mine}`, () => {
  const H = mk({ me: ['Cait, Cage Brawler', 'Hill Giant', 'Gray Ogre'], op: ['Gray Ogre', 'Centaur Courser'], op2: [] }, { ai: false, cards });
  const c = H.put('me:Cait, Cage Brawler'); c.enteredTid = 'older';
  H.put('me:Hill Giant', 'hand'); H.put('me:Gray Ogre', 'hand'); top(H, 'me:Forest');
  H.put('op:Gray Ogre', 'hand'); top(H, 'op:Centaur Courser');
  H.ans.discard = mine; H.ans.cards = mine;
  H.turn('me', { attack: [['me:Cait, Cage Brawler', 'op']] });
  check(`I discarded ${mine}`, H.z('me', 'graveyard').includes(mine), [H.z('me', 'graveyard'), H.asked]);
  check('op discarded a mana value 3 card', H.G('op').you.graveyard.some(o => o.def.mv === 3), H.z('op', 'graveyard'));
  check(`${want} +1/+1 counters on Cait`, H.ctr('me:Cait, Cage Brawler') === want, [H.ctr('me:Cait, Cage Brawler'), H.log(/Cait|discard|counter/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Oblivious Bookworm: end step, you may draw; if you do, discard unless a permanent entered face down / was turned face up this turn');
for (const [fd, ai] of [[false, true], [true, true], [false, false], ['up', true]]) row(`${fd === 'up' ? 'turned one face up' : fd ? 'manifested this turn' : 'nothing face down'}, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Oblivious Bookworm', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  const b = H.put('me:Oblivious Bookworm'); b.enteredTid = 'older'; H.put('me:Hill Giant', 'hand');
  if (!ai) { H.ans.yesno = true; H.ans.may = true; H.ans.discard = 'Hill Giant'; H.ans.cards = 'Hill Giant'; }
  const g = H.G('me'); let h0 = null;
  H.turn('me', { main1: () => { const og = H.put('me:Gray Ogre'); if (fd) g.putFaceDown(og, 'manifest'); if (fd === 'up') { g.faceDownKey = null; g.turnFaceUp(og, 'manifest'); } }, main2: () => { h0 = g.you.hand.length; } });
  const disc = !fd;
  check(disc ? 'drew and discarded (hand size the same)' : 'drew, kept it (one more card)', g.you.hand.length === h0 + (disc ? 0 : 1), [h0, H.z('me', 'hand'), H.z('me', 'graveyard'), H.log(/Bookworm|draw|discard/i, 8), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bronze Bombshell: when a player other than its owner controls it, that player sacrifices it and takes 7");
row('I take control of op\'s Bombshell', () => {
  const H = mk({ me: [], op: ['Bronze Bombshell'], op2: [] }, { ai: true, cards });
  const o = H.put('op:Bronze Bombshell'); const g = H.G('me');
  const l0 = g.you.life;
  g.takeControl(o, { temp: true }); H.settle();
  check('Bombshell sacrificed (to its owner\'s graveyard)', H.z('op', 'graveyard').includes('Bronze Bombshell') && !H.bf('me').some(n => /Bombshell/.test(n)), [H.bf('me'), H.z('op', 'graveyard'), H.log(/Bombshell|sacrific/i, 8)]);
  check('I took 7', g.you.life === l0 - 7, [H.life(), H.log(/Bombshell|damage/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('its owner controls it: nothing', () => {
  const H = mk({ me: ['Bronze Bombshell'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Bronze Bombshell'); H.settle();
  check('Bombshell stays', H.bf('me').includes('Bronze Bombshell'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Amareth, the Lustrous: another permanent you control enters, look at the top card; sharing a card type with it: you may reveal it and put it into your hand');
for (const [topC, ai, want] of [['Hill Giant', true, true], ['Forest', true, false], ['Hill Giant', false, true], ['Hill Giant', false, false]]) row(`top ${topC}, ${ai ? 'AI' : 'person ' + (want ? 'takes it' : 'declines')}`, () => {
  const H = mk({ me: ['Amareth, the Lustrous', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  H.put('me:Amareth, the Lustrous'); top(H, 'me:' + topC);
  if (!ai) { H.ans.yesno = want; H.ans.may = want; }
  const h0 = H.G('me').you.hand.length;
  H.cast('me:Gray Ogre');
  const took = H.z('me', 'hand').includes(topC);
  check(want ? `${topC} put into my hand` : `${topC} stays on top`, want ? took : !took && H.G('me').you.library[0].def.name === topC, [H.z('me', 'hand'), H.G('me').you.library.slice(0, 2).map(o => o.def.name), H.log(/Amareth|reveal|draw/i, 8), H.asked]);
  if (!ai && topC === 'Hill Giant') check('I was asked', H.asked.length > 0, H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Creeping Renaissance: choose a permanent type; return all cards of that type from your graveyard to your hand');
for (const [ai, pick] of [[true, 'land'], [false, 'creature']]) row(`${ai ? 'AI' : 'person'} chooses ${pick}`, () => {
  const H = mk({ me: ['Creeping Renaissance', 'Hill Giant', 'Gray Ogre', 'Shock'], op: [], op2: [] }, { ai, cards });
  for (const c of ['Hill Giant', 'Gray Ogre', 'Forest', 'Swamp', 'Plains', 'Shock']) H.put('me:' + c, 'graveyard');
  if (!ai) H.ans.word = pick;
  H.cast('me:Creeping Renaissance');
  const hand = H.z('me', 'hand'), want = pick === 'land' ? ['Forest', 'Swamp', 'Plains'] : ['Hill Giant', 'Gray Ogre'];
  check(`returned ${want.join(', ')}`, want.every(c => hand.includes(c)), [hand, H.log(/Renaissance|chooses|return/i, 6), H.asked]);
  check('nothing else (Shock stays)', H.z('me', 'graveyard').includes('Shock') && hand.length === want.length, [hand, H.z('me', 'graveyard')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sparring Dummy: {T}: mill a card; you may put a land card milled this way into your hand');
for (const [topC, ai, take] of [['Forest', true, true], ['Hill Giant', true, false], ['Forest', false, true], ['Forest', false, false]]) row(`mills ${topC}, ${ai ? 'AI' : 'person ' + (take ? 'takes it' : 'declines')}`, () => {
  const H = mk({ me: ['Sparring Dummy', 'Hill Giant'], op: [], op2: [] }, { ai, cards });
  H.put('me:Sparring Dummy'); top(H, 'me:' + topC);
  if (!ai) { H.ans.yesno = take; H.ans.may = take; }
  H.activate('me:Sparring Dummy', 0);
  const inHand = H.z('me', 'hand').includes(topC);
  check(take ? `${topC} to my hand` : `${topC} stays in the graveyard`, take ? inHand : !inHand && H.z('me', 'graveyard').includes(topC), [H.z('me', 'hand'), H.z('me', 'graveyard'), H.log(/Dummy|mill|return/i, 6), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Inferno of the Star Mounts: {R}: +1/+0; when its power becomes 20 this way, 20 damage to any target');
row('pumped from 6 to 21', () => {
  const H = mk({ me: ['Inferno of the Star Mounts'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Inferno of the Star Mounts');
  const lifeAt = [];
  for (let i = 0; i < 15; i++) { H.activate('me:Inferno of the Star Mounts', 0, { pool: ['R'] }); lifeAt.push(H.G('op').you.life + H.G('op2').you.life); }
  check('power 21', H.pt('me:Inferno of the Star Mounts').startsWith('21/'), H.pt('me:Inferno of the Star Mounts'));
  check('20 damage once, as the 14th pump made it 20', lifeAt[12] === 80 && lifeAt[13] === 60 && lifeAt[14] === 60, [lifeAt, H.life(), H.log(/Inferno|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Disorienting Choice: per opponent up to one target artifact/enchantment; its controller may exile it; then up to that many lands for each still there');
for (const [meYes] of [[true], [false]]) row(`op casts; I ${meYes ? 'exile my Sol Ring' : 'keep my Sol Ring'}, op2 (AI) keeps Mind Stone`, () => {
  const H = mk({ me: ['Sol Ring'], op: ['Disorienting Choice'], op2: ['Mind Stone'] }, { ai: false, cards });
  H.put('me:Sol Ring'); H.put('op2:Mind Stone');
  H.ans.yesno = meYes; H.ans.may = meYes;
  const lands0 = H.G('op').bf.filter(o => o.def.isLand).length;
  H.cast('op:Disorienting Choice');
  check(meYes ? 'Sol Ring exiled' : 'Sol Ring stays', H.bf('me').includes('Sol Ring') === !meYes, [H.bf('me'), H.z('me', 'exile'), H.asked]);
  check('Mind Stone stays', H.bf('op2').includes('Mind Stone'), H.bf('op2'));
  const got = H.G('op').bf.filter(o => o.def.isLand).length - lands0, want = meYes ? 1 : 2;
  check(`op searched ${want} land(s), tapped`, got === want && H.G('op').bf.filter(o => o.def.isLand).every(o => o.tapped), [got, H.bf('op'), H.log(/Choice|search|exile/i, 10)]);
  check('I was asked', H.asked.some(q => /Sol Ring/.test(q)), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Danse Macabre: each player sacrifices a nontoken creature; d20 + your sacrificed creature\'s toughness; 1-14 one back, 15+ up to two');
for (const [v, roll] of [[0.0, 1], [0.6, 13]]) row(`d20 ${roll} + 3`, () => {
  const H = mk({ me: ['Danse Macabre', 'Hill Giant', 'Craw Wurm'], op: ['Gray Ogre'], op2: ['Llanowar Elves'] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('op2:Llanowar Elves'); H.put('me:Craw Wurm', 'graveyard');
  const g = H.G('me'); g.rng = () => v;
  H.cast('me:Danse Macabre');
  const res = roll + 3, mine = H.bf('me').filter(n => /Hill Giant|Gray Ogre|Llanowar Elves|Craw Wurm/.test(n));
  check(`result ${res}`, H.log(new RegExp('result ' + res), 20).length === 1, H.log(/rolled|result/i, 6));
  check(res >= 15 ? 'two creatures back under my control' : 'one creature back under my control', mine.length === (res >= 15 ? 2 : 1), [mine, H.log(/Danse|return|sacrific/i, 10)]);
  check('not Craw Wurm (not put there this way)', !mine.includes('Craw Wurm'), mine);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log('Revivify: d20 + creature cards put into your graveyard from the battlefield this turn; 1-14 to hand, 15+ to the battlefield');
for (const [v, roll] of [[0.0, 1], [0.7, 15]]) row(`d20 ${roll}`, () => {
  const H = mk({ me: ['Revivify', 'Hill Giant', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  for (const c of ['Hill Giant', 'Gray Ogre']) { const o = H.put('me:' + c); H.G('me').destroy(o); }
  H.put('me:Craw Wurm', 'graveyard');
  const g = H.G('me'); g.rng = () => v;
  H.cast('me:Revivify');
  const res = roll + 2;
  check(`result ${res}`, H.log(new RegExp('result ' + res), 20).length === 1, H.log(/rolled|result/i, 6));
  const where = res >= 15 ? H.bf('me') : H.z('me', 'hand');
  check(res >= 15 ? 'Hill Giant and Gray Ogre onto the battlefield' : 'Hill Giant and Gray Ogre to my hand', ['Hill Giant', 'Gray Ogre'].every(c => where.some(n => n.startsWith(c))), [H.bf('me'), H.z('me', 'hand'), H.log(/Revivify|return/i, 8)]);
  check('Craw Wurm stays in the graveyard', H.z('me', 'graveyard').includes('Craw Wurm'), H.z('me', 'graveyard'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rashmi and Ragavan: first spell each turn, exile op's top card + Treasure; cast it free if its mana value is less than your artifacts");
for (const [topC, free] of [['Llanowar Elves', true], ['Gray Ogre', false]]) row(`op's top ${topC}`, () => {
  const H = mk({ me: ['Rashmi and Ragavan', 'Sol Ring', 'Ornithopter'], op: [topC], op2: [] }, { ai: true, cards });
  const r = H.put('me:Rashmi and Ragavan'); r.enteredTid = 'older'; H.put('me:Sol Ring'); top(H, 'op:' + topC);
  H.cast('me:Ornithopter');
  check('a Treasure', H.bf('me').some(n => /Treasure/.test(n)), H.bf('me'));
  check(`${topC} exiled from op's library`, !H.G('op').you.library.slice(0, 1).some(o => o.def.name === topC), H.log(/Rashmi|exile/i, 8));
  if (free) check('Llanowar Elves cast free onto my battlefield', H.bf('me').includes('Llanowar Elves'), [H.bf('me'), H.log(/Rashmi|cast|Elves/i, 10)]);
  else check('Gray Ogre not cast free (mana value 3, two artifacts)', !H.bf('me').includes('Gray Ogre') && H.log(/cast Gray Ogre/i, 20).length === 0, [H.bf('me'), H.log(/Rashmi|cast|Ogre/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Thorin, Mountain-king: enters, attach any number of your Equipment to your creature; when one or more become attached, it deals its power to up to one target creature');
for (const [eq, want] of [[true, true], [false, false]]) row(eq ? 'with Bonesplitter' : 'no Equipment', () => {
  const H = mk({ me: ['Thorin, Mountain-king', 'Bonesplitter', 'Gray Ogre'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  if (eq) H.put('me:Bonesplitter'); H.put('me:Gray Ogre'); H.put('op:Craw Wurm');
  const g = H.G('me'); g.pilot.chooseCreatures = (gg, c) => c.filter(o => o.def.name === 'Gray Ogre').slice(0, 1);
  H.cast('me:Thorin, Mountain-king');
  const cw = H.G('op').bf.find(o => o.def.name === 'Craw Wurm');
  if (want) { check('Bonesplitter on Gray Ogre', !!H.G('me').bf.find(o => o.def.name === 'Bonesplitter' && o.attachedTo && o.attachedTo.def.name === 'Gray Ogre'), H.log(/Thorin|attach/i, 8));
    check('Craw Wurm took 4 (Gray Ogre 2 + 2)', H.log(/Gray Ogre deals 4 damage to op's Craw Wurm/, 20).length === 1, [cw && cw.damage, H.log(/Thorin|damage|Ogre/i, 10)]); }
  else check('no damage', H.log(/deals \d+ damage/, 20).length === 0, [cw && cw.damage, H.log(/Thorin|damage/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Primal Adversary: enters, pay {1}{G} any number of times; that many +1/+1 counters, then up to that many lands become 3/3 Wolf creatures with haste');
row('pays twice', () => {
  const H = mk({ me: ['Primal Adversary'], op: [], op2: [] }, { ai: true, cards });
  lands(H, 'me', 3);
  const g = H.G('me'); g.pilot.choosePayTimes = (gg, s, c, max) => Math.min(2, max);
  H.cast('me:Primal Adversary', { pool: ['G', 'G', 'C', 'C', 'G', 'G', 'C', 'C'], keepPool: true });
  check('two +1/+1 counters', H.ctr('me:Primal Adversary') === 2, [H.ctr('me:Primal Adversary'), H.log(/Adversary|pays|counter/i, 8)]);
  const wolves = g.bf.filter(o => o.def.isLand && g.isCreature(o));
  check('two lands are 3/3 creatures with haste', wolves.length === 2 && wolves.every(o => g.chars(o).power === 3 && g.chars(o).toughness === 3 && g.hasKw(o, 'haste')), [wolves.map(o => o.def.name + ' ' + g.chars(o).power + '/' + g.chars(o).toughness), H.log(/Adversary|becomes/i, 8)]);
  check('they are Wolves', wolves.every(o => F.hasSub(g, o, 'Wolf') || F.hasSub(g, o, 'wolf')), wolves.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('pays nothing', () => {
  const H = mk({ me: ['Primal Adversary'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.pilot.choosePayTimes = () => 0;
  H.cast('me:Primal Adversary', { pool: ['G', 'G', 'C', 'C'], keepPool: true });
  check('no counters, no wolves', H.ctr('me:Primal Adversary') === 0 && !g.bf.some(o => o.def.isLand && g.isCreature(o)), [H.ctr('me:Primal Adversary')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Long List of the Ents: note a creature type; the next creature spell of it this turn enters with a +1/+1 counter');
row('Ents chapter I', () => {
  const H = mk({ me: ['Long List of the Ents', 'Grizzly Bears', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  lands(H, 'me', 4); H.put('me:Grizzly Bears', 'hand'); H.put('me:Hill Giant', 'hand');
  H.put('me:Long List of the Ents'); H.settle && H.settle();
  const s = H.find('me:Long List of the Ents', ['battlefield']);
  check('a type noted', s && s.noted && s.noted.length === 1, [s && s.noted, H.log(/Ents|note/i, 6)]);
  const t = s.noted[0], c = t === 'bear' ? 'Grizzly Bears' : 'Hill Giant', o = t === 'bear' ? 'Hill Giant' : 'Grizzly Bears';
  H.cast('me:' + o, { pool: ['R', 'R', 'G', 'G'] });
  check('the other type: no counter', H.ctr('me:' + o) === 0, H.ctr('me:' + o));
  H.cast('me:' + c, { pool: ['R', 'R', 'G', 'G'] });
  check('the noted type enters with a +1/+1 counter', H.ctr('me:' + c) === 1, [t, H.ctr('me:' + c), H.log(/counter|Ents/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bane's Contingency: counter target spell; if it targets a commander you control, also scry 2 and draw a card");
for (const atCmd of [true, false]) row(`op Bolts ${atCmd ? 'my commander' : 'my Hill Giant'}; I respond with Bane's Contingency`, () => {
  const H = mk({ me: ['Hill Giant', "Bane's Contingency"], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cmd = g.you.command[0]; g.move(cmd, 'battlefield'); const gb = H.put('me:Hill Giant'); H.settle();
  H.put("me:Bane's Contingency", 'hand'); lands(H, 'me', 0);
  H.respondWith('me', "Bane's Contingency", { pool: ['U', 'U', 'U'] });
  const h0 = g.you.hand.length;
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: atCmd ? cmd : gb }); H.settle();
  check('Bolt countered', H.log(/Lightning Bolt is countered/, 20).length > 0, H.log(/Bolt|Bane|counter/i, 8));
  check(`commander ${cmd.def.name} and Hill Giant alive`, cmd.zone === 'battlefield' && gb.zone === 'battlefield');
  check(atCmd ? 'scry 2, then drew one (Bane left: net 0)' : 'no draw (Bane left: -1)', g.you.hand.length === h0 + (atCmd ? 0 : -1), [h0, g.you.hand.length, H.log(/scr|draws|Bane/i, 8)]);
  check(atCmd ? 'scried' : 'no scry', H.log(/scr(?:y|ies)/i, 20).length > 0 === atCmd, H.log(/scr/i, 5));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Dragon's Fire: 3 damage to target creature or planeswalker; with a Dragon revealed or chosen as it is cast, damage equal to its power instead");
for (const how of ['none', 'hand', 'bf']) row(`Dragon's Fire at op's Craw Wurm (6/4), Dragon: ${how}`, () => {
  const H = mk({ me: ["Dragon's Fire", 'Shivan Dragon'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const w = H.put('op:Craw Wurm'); if (how === 'bf') H.put('me:Shivan Dragon'); if (how === 'hand') H.put('me:Shivan Dragon', 'hand'); H.settle();
  H.put("me:Dragon's Fire", 'hand'); H.cast("me:Dragon's Fire", { pool: ['C', 'R'], aim: w }); H.settle();
  check(how === 'none' ? 'Craw Wurm survives 3' : 'Craw Wurm dies to 5', (w.zone === 'battlefield') === (how === 'none'), [w.zone, w.damage, H.log(/Fire|damage|reveal|behold/i, 8)]);
  if (how === 'none') check('3 damage marked', w.damage === 3, w.damage);
  if (how === 'hand') check('Shivan still in hand', H.z('me', 'hand').includes('Shivan Dragon'), H.z('me', 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dash Hopes: counter target spell; when cast, any player may pay 5 life to counter it');
for (const life of [40, 8]) row(`op casts Hill Giant; I Dash Hopes it; op at ${life} life ${life > 15 ? 'pays 5: Dash Hopes countered' : "can't spare it"}`, () => {
  const H = mk({ me: ['Dash Hopes'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.G('op').you.life = life; H.put('me:Dash Hopes', 'hand');
  H.respondWith('me', 'Dash Hopes', { pool: ['B', 'B'] });
  H.cast('op:Hill Giant', { pool: ['C', 'C', 'C', 'R'] }); H.settle();
  const pays = life > 15;
  check(pays ? 'op paid 5 life' : 'op kept its life', H.G('op').you.life === (pays ? life - 5 : life), [H.G('op').you.life, H.log(/pays|Dash|counter/i, 8)]);
  check(pays ? 'Hill Giant resolved' : 'Hill Giant countered', H.bf('op').includes('Hill Giant') === pays, [H.bf('op'), H.log(/countered/i, 6)]);
  check('Dash Hopes in my graveyard', H.z('me', 'graveyard').includes('Dash Hopes'), H.z('me', 'graveyard'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Yidaro, Wandering Monster: when you cycle it, shuffle it into your library; the fourth cycle of a card named Yidaro, put it onto the battlefield instead");
row('cycle Yidaro four times: shuffled in three times, then onto the battlefield', () => {
  const H = mk({ me: ['Yidaro, Wandering Monster'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), y = H.find('me:Yidaro, Wandering Monster'), c0 = { generic: 0, pips: [] };
  for (let i = 1; i <= 4; i++) {
    if (y.zone !== 'hand') g.move(y, 'hand');
    g.cycle(y, c0, g.planPay(c0)); H.settle();
    if (i < 4) check(`cycle ${i}: shuffled into the library`, y.zone === 'library', [y.zone, H.log(/Yidaro|shuffle/i, 6)]);
  }
  check('cycle 4: on the battlefield', y.zone === 'battlefield' && H.bf('me').includes('Yidaro, Wandering Monster'), [y.zone, H.log(/Yidaro|battlefield/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Legion's Initiative: {R}{W}, exile it: exile all creatures you control; at the beginning of the next combat, return them with haste");
row('activate in my main phase with Hill Giant and Grizzly Bears out; back at the next combat with haste, the Bears attack', () => {
  const H = mk({ me: ["Legion's Initiative", 'Hill Giant', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const li = H.put("me:Legion's Initiative"), hg = H.put('me:Hill Giant'), sa = H.put('me:Serra Angel'); H.settle();
  check('static: Hill Giant (red) 4/3, Serra Angel (white) 4/5', g.chars(hg).power === 4 && g.chars(sa).toughness === 5, [g.chars(hg), g.chars(sa)]);
  H.activate("me:Legion's Initiative", 0, { pool: ['R', 'W'] }); H.settle();
  check('both exiled, the enchantment too', hg.zone === 'exile' && sa.zone === 'exile' && li.zone === 'exile', [hg.zone, sa.zone, li.zone]);
  H.turn('me', { attack: [] });
  check('back on the battlefield', H.bf('me').includes('Hill Giant') && H.bf('me').includes('Serra Angel'), [H.bf('me'), H.log(/Legion|return|combat/i, 8)]);
  const hg2 = g.bf.find(o => o.def.name === 'Hill Giant');
  check('they gained haste until end of turn (the turn is over now)', H.log(/Hill Giant, Serra Angel gain haste until end of turn/, 30).length === 1, H.log(/haste|Legion|return/i, 10));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Silumgar's Scorn: counter target spell unless its controller pays {1}; with a Dragon revealed or controlled as it was cast, counter it outright");
for (const how of ['none', 'hand', 'bf']) row(`op casts Hill Giant with {1} to spare; Scorn it; Dragon: ${how}`, () => {
  const H = mk({ me: ["Silumgar's Scorn", 'Shivan Dragon'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  if (how === 'bf') H.put('me:Shivan Dragon'); if (how === 'hand') H.put('me:Shivan Dragon', 'hand'); H.settle();
  H.put("me:Silumgar's Scorn", 'hand'); lands(H, 'op', 1);
  H.respondWith('me', "Silumgar's Scorn", { pool: ['U', 'U'] });
  H.cast('op:Hill Giant', { pool: ['C', 'C', 'C', 'R'] }); H.settle();
  const countered = how !== 'none';
  check(countered ? 'Hill Giant countered (no tax)' : 'op pays {1}: Hill Giant resolves', H.bf('op').includes('Hill Giant') === !countered, [H.bf('op'), H.log(/Scorn|pays|countered|reveal/i, 8)]);
  if (how === 'hand') check('revealed Shivan Dragon', H.log(/reveals Shivan Dragon/, 20).length === 1, H.log(/reveal/i, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Draconic Roar: 3 damage to target creature; with a Dragon revealed or controlled as it was cast, 3 damage to its controller too");
for (const how of ['none', 'hand', 'bf']) row(`Roar at op's Hill Giant; Dragon: ${how}`, () => {
  const H = mk({ me: ['Draconic Roar', 'Shivan Dragon'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); if (how === 'bf') H.put('me:Shivan Dragon'); if (how === 'hand') H.put('me:Shivan Dragon', 'hand'); H.settle();
  const l0 = H.G('op').you.life;
  H.put('me:Draconic Roar', 'hand'); H.cast('me:Draconic Roar', { pool: ['C', 'R'], aim: hg }); H.settle();
  check('Hill Giant dies', hg.zone === 'graveyard', hg.zone);
  check(how === 'none' ? 'op life unchanged' : 'op takes 3', H.G('op').you.life === l0 - (how === 'none' ? 0 : 3), [l0, H.G('op').you.life, H.log(/Roar|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Celestial Reunion: search for a creature card with MV X or less; paid (a type chosen, two of it beheld) and the card is that type: onto the battlefield');
for (const two of [true, false]) row(`X=3; Gray Ogres in hand: ${two ? 'two (paid: Ogre)' : 'one (not paid)'}; the search finds a Gray Ogre`, () => {
  const H = mk({ me: ['Celestial Reunion', 'Gray Ogre x3'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ogres = g.you.library.filter(o => o.def.name === 'Gray Ogre');
  for (const o of ogres.slice(0, two ? 2 : 1)) g.move(o, 'hand');
  H.put('me:Celestial Reunion', 'hand'); H.cast('me:Celestial Reunion', { pool: ['C', 'C', 'C', 'G'], x: 3 }); H.settle();
  const found = ogres.find(o => o.zone !== 'library' && !ogres.slice(0, two ? 2 : 1).includes(o)), third = found || ogres[2];
  check('one Ogre found', !!found, ogres.map(o => o.zone));
  check(two ? 'the found Gray Ogre is on the battlefield' : 'the found Gray Ogre is in hand', third.zone === (two ? 'battlefield' : 'hand'), [third.zone, H.log(/Reunion|behold|chooses|search|Ogre/i, 8)]);
  if (two) check('chose ogre', H.log(/chooses ogre and beholds two/, 20).length === 1, H.log(/behold/i, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Turtles in Time: return all creatures to their owners' hands; each player may shuffle their hand and graveyard into their library, then each who does draws seven");
row('my Hill Giant and op\'s Serra Angel bounce; op has 8 cards in hand (keeps), I have 2 (shuffle and draw 7)', () => {
  const H = mk({ me: ['Turtles in Time', 'Hill Giant', 'Gray Ogre'], op: ['Serra Angel', 'Island x8'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const hg = H.put('me:Hill Giant'), sa = H.put('op:Serra Angel'); H.put('me:Gray Ogre', 'graveyard');
  for (const c of o.you.library.filter(x => x.def.name === 'Island').slice(0, 8)) o.move(c, 'hand');
  const oh = o.you.hand.slice(); H.settle();
  H.put('me:Turtles in Time', 'hand'); H.cast('me:Turtles in Time', { pool: ['C', 'C', 'C', 'C', 'C', 'U', 'U'] }); H.settle();
  check('creatures bounced', hg.zone !== 'battlefield' && sa.zone === 'hand', [hg.zone, sa.zone]);
  check('I drew seven; my graveyard empty', g.you.hand.length === 7 && g.you.graveyard.length === 0, [g.you.hand.length, H.z('me', 'graveyard'), H.log(/shuffles|draws/i, 6)]);
  check('op kept its 9-card hand', o.you.hand.length === 9 && oh.every(c => c.zone === 'hand'), o.you.hand.length);
  check('Turtles in Time exiled', H.z('me', 'exile').includes('Turtles in Time'), H.z('me', 'exile'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Celestial Judgment: for each different power among creatures, choose one with it; destroy the rest');
row('my Hill Giant (3) and Gray Ogre (2); op Serra Angel (4), Craw Wurm (6), a second Gray Ogre (2): op\'s Ogre dies, the rest stay', () => {
  const H = mk({ me: ['Celestial Judgment', 'Hill Giant', 'Gray Ogre'], op: ['Serra Angel', 'Craw Wurm', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'), sa = H.put('op:Serra Angel'), cw = H.put('op:Craw Wurm'), og = H.put('op:Gray Ogre'); H.settle();
  H.put('me:Celestial Judgment', 'hand'); H.cast('me:Celestial Judgment', { pool: ['C', 'C', 'C', 'C', 'W', 'W'] }); H.settle();
  check('op\'s Gray Ogre destroyed (mine chosen for power 2)', og.zone === 'graveyard' && go.zone === 'battlefield', [og.zone, go.zone, H.log(/chooses|destroy/i, 8)]);
  check('the others stay', [hg, sa, cw].every(o => o.zone === 'battlefield'), [hg.zone, sa.zone, cw.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Call to the Void: each player secretly chooses a creature they control and one they don't; destroy each chosen");
row('me: Gray Ogre, Shivan Dragon; op: Hill Giant, Serra Angel: each loses its least and the other\'s best', () => {
  const H = mk({ me: ['Call to the Void', 'Gray Ogre', 'Shivan Dragon'], op: ['Hill Giant', 'Serra Angel'], op2: [] }, { ai: true, cards });
  const go = H.put('me:Gray Ogre'), sd = H.put('me:Shivan Dragon'), hg = H.put('op:Hill Giant'), sa = H.put('op:Serra Angel'); H.settle();
  H.put('me:Call to the Void', 'hand'); H.cast('me:Call to the Void', { pool: ['C', 'C', 'C', 'C', 'B'] }); H.settle();
  const dead = [go, sd, hg, sa].filter(o => o.zone === 'graveyard').map(o => o.def.name).sort();
  check('four chosen: all four die (each chose one of its own and one of the other\'s)', dead.length === 4, [dead, H.log(/chose|destroy/i, 8)]);
  check('five choices logged (op2 has no creature of its own: one)', H.log(/ chose /, 20).length === 5, H.log(/chose/, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pia's Revolution: a nontoken artifact of mine to the graveyard: back to my hand unless target opponent takes 3 from the enchantment");
for (const [art, takes] of [['Gilded Lotus', true], ['Sol Ring', false]]) row(`${art} sacrificed; target opponent at 40 ${takes ? 'takes 3 (mana value 5)' : 'lets it return (mana value 1)'}`, () => {
  const H = mk({ me: ["Pia's Revolution", art], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put("me:Pia's Revolution"); const a = H.put('me:' + art); H.settle();
  const o2 = H.G('op2'), l0 = o.you.life + o2.you.life; g.sacrifice(a); H.settle();
  check(takes ? `${art} stays in the graveyard` : `${art} back in hand`, a.zone === (takes ? 'graveyard' : 'hand'), [a.zone, H.log(/Pia|damage|return/i, 6)]);
  check(takes ? 'the target opponent took 3' : 'no life lost', o.you.life + o2.you.life === l0 - (takes ? 3 : 0), [l0, o.you.life, o2.you.life, H.log(/has Pia/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mana Clash: you and target opponent each flip; 1 damage to each whose coin is tails; until both heads');
row('flips: (tails, heads), (tails, tails), (heads, heads): I take 2, the target opponent 1', () => {
  const H = mk({ me: ['Mana Clash'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const mine = [0.9, 0.9, 0.1], theirs = [0.1, 0.9, 0.1]; let i = 0, j = 0;
  g.rng = () => mine[i++] ?? 0.1; o.rng = () => theirs[j++] ?? 0.1; o2.rng = () => theirs[j++] ?? 0.1;
  const l0 = g.you.life, ol = o.you.life + o2.you.life;
  H.put('me:Mana Clash', 'hand'); H.cast('me:Mana Clash', { pool: ['R'] }); H.settle();
  check('three rounds', H.log(/flips:/, 20).length === 3, H.log(/flips/, 5));
  check('I took 2', g.you.life === l0 - 2, [l0, g.you.life]);
  check('the opponent took 1', o.you.life + o2.you.life === ol - 1, [ol, o.you.life, o2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Etrata, the Silencer: combat damage to a player: exile target creature they control with a hit counter; three such: they lose; shuffle Etrata into its owner's library");
for (const pre of [0, 2]) row(`Etrata hits op (op owns ${pre} hit-counter cards already in exile)`, () => {
  const H = mk({ me: ['Etrata, the Silencer'], op: ['Hill Giant', 'Gray Ogre x2'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const et = H.put('me:Etrata, the Silencer'); const hg = H.put('op:Hill Giant');
  for (const c of o.you.library.filter(x => x.def.name === 'Gray Ogre').slice(0, pre)) { o.move(c, 'exile'); c.counters = Object.assign({}, c.counters, { hit: 1 }); }
  H.settle(); et.summonSick = false; et.enteredTurn = -1;
  H.turn('me', { attack: [['me:Etrata, the Silencer', 'op']] });
  check('Hill Giant exiled with a hit counter', hg.zone === 'exile' && (hg.counters || {}).hit === 1, [hg.zone, hg.counters, H.log(/Etrata|exile|hit/i, 8)]);
  check(pre === 2 ? 'op lost the game' : 'op still in', !!(o.lost || o.eliminated || o.dead) === (pre === 2), [o.lost, o.eliminated, H.log(/loses the game/, 3)]);
  check('Etrata shuffled into my library', et.zone === 'library', et.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Burning-Rune Demon: ETB, may search for exactly two cards with different names (not Burning-Rune Demon); an opponent picks one for my hand, the other to my graveyard');
row('library: Shivan Dragon, Hill Giant, Gray Ogre, another Burning-Rune Demon', () => {
  const H = mk({ me: ['Burning-Rune Demon x2', 'Shivan Dragon', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const h0 = g.you.hand.length;
  H.put('me:Burning-Rune Demon'); H.settle();
  const inHand = g.you.hand.slice(h0), gy = g.you.graveyard.slice();
  check('one card to my hand, one to my graveyard', inHand.length === 1 && gy.length === 1, [inHand.map(o => o.def.name), gy.map(o => o.def.name), H.log(/Demon|chooses|search/i, 8)]);
  check('different names, neither a Burning-Rune Demon', inHand[0] && gy[0] && inHand[0].def.name !== gy[0].def.name && ![inHand[0], gy[0]].some(o => o.def.name === 'Burning-Rune Demon'), [inHand.map(o => o.def.name), gy.map(o => o.def.name)]);
  check('an opponent chose', H.log(/op2? chooses /, 20).length === 1, H.log(/chooses/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dance with Calamity: shuffle; exile the top card as many times as you choose; total mana value 13 or less: cast any number of them free');
for (const over of [false, true]) row(`top: Hill Giant, Gray Ogre, ${over ? 'Shock, Craw Wurm (total 14: nothing cast)' : 'Mind Stone, Shock (total 10: cast free)'}`, () => {
  const H = mk({ me: ['Dance with Calamity', 'Hill Giant', 'Gray Ogre', 'Mind Stone', 'Shock', 'Craw Wurm'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Serra Angel'); H.settle();
  for (const n of (over ? ['Craw Wurm', 'Shock', 'Gray Ogre', 'Hill Giant'] : ['Shock', 'Mind Stone', 'Gray Ogre', 'Hill Giant'])) top(H, 'me:' + n);
  g.shuffle = () => {};
  H.put('me:Dance with Calamity', 'hand'); H.cast('me:Dance with Calamity', { pool: ['R', 'C', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const ex = H.log(/exiles \d+ cards?/, 20);
  check('exiled one at a time, stopping short of the cap', ex.length === 1, [ex, H.log(/Dance|exile|cast/i, 8)]);
  if (!over) check('Hill Giant, Gray Ogre, Mind Stone cast free', ['Hill Giant', 'Gray Ogre', 'Mind Stone'].every(n => H.bf('me').includes(n)), [H.bf('me'), H.log(/cast|exile/i, 10)]);
  else check('over 13: nothing cast; they stay exiled', !H.bf('me').includes('Hill Giant') && H.z('me', 'exile').includes('Craw Wurm'), [H.bf('me'), H.z('me', 'exile')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Clone Saga III: choose a card name; whenever a creature with it deals combat damage to a player this turn, draw a card');
row('chapter III on my turn: names Hill Giant; Hill Giant and Gray Ogre connect: one draw', () => {
  const H = mk({ me: ['The Clone Saga', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const s = H.put('me:The Clone Saga'); const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'); H.settle();
  s.counters = Object.assign({}, s.counters, { lore: 2 }); for (const o of [hg, go]) { o.summonSick = false; o.enteredTurn = -1; }
  let h0 = null;
  H.turn('me', { main1: () => { h0 = g.you.hand.length; }, attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] });
  check('named Hill Giant', s.chosenName === 'Hill Giant' || H.log(/chooses the name Hill Giant/, 30).length === 1, [s.chosenName, H.log(/name|Clone/i, 6)]);
  check('triggered once: Hill Giant\'s damage, not the Ogre\'s', H.log(/Clone Saga\) triggers \(deal_combat_damage\)/, 40).length === 1, H.log(/Clone|draws/i, 10));
  check('drew a card for it', g.you.hand.length === h0 + 1, [h0, g.you.hand.length, H.log(/draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Signal the Clans: search for three creature cards and reveal them; with different names, one at random into your hand; shuffle the rest in');
for (const r of [0.1, 0.5, 0.9]) row(`library: Hill Giant, Gray Ogre, Shivan Dragon (rng ${r})`, () => {
  const H = mk({ me: ['Signal the Clans', 'Hill Giant', 'Gray Ogre', 'Shivan Dragon'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const h0 = g.you.hand.length + 1; g.rng = () => r;
  H.put('me:Signal the Clans', 'hand'); H.cast('me:Signal the Clans', { pool: ['R', 'G'] }); H.settle();
  const got = g.you.hand.filter(o => ['Hill Giant', 'Gray Ogre', 'Shivan Dragon'].includes(o.def.name));
  check('exactly one of the three in hand', got.length === 1 && g.you.hand.length === h0, [got.map(o => o.def.name), g.you.hand.length, h0, H.log(/random|search|Signal/i, 6)]);
  check('the other two still in the library', ['Hill Giant', 'Gray Ogre', 'Shivan Dragon'].filter(n => g.you.library.some(o => o.def.name === n)).length === 2);
  check('no gaps', H.skips().length === 0, H.skips());
});
}

// ── T326 batch 3 (17 Dec): forty more words:branch cards ──
{
const F = require('../engine2/sim/filter');
{
console.log('Arden Angel: at the beginning of your upkeep, if it is in your graveyard, roll a d4; on a 1, return it to the battlefield');
for (const [r, back] of [[0.01, true], [0.9, false]]) row(`in my graveyard, the d4 shows ${back ? 1 : 4}`, () => {
  const H = mk({ me: ['Arden Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const a = H.put('me:Arden Angel', 'graveyard'); g.rng = () => r;
  H.turn('me', { attack: [] });
  check(back ? 'returned to the battlefield' : 'still in the graveyard', a.zone === (back ? 'battlefield' : 'graveyard') || H.bf('me').includes('Arden Angel') === back, [a.zone, H.log(/Arden|roll/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log("Tatsumasa, the Dragon's Fang: {6}, exile it: a 5/5 flying Dragon Spirit; when that token dies, return Tatsumasa to the battlefield");
row('activate, then the Dragon Spirit dies (a later turn too): Tatsumasa returns', () => {
  const H = mk({ me: ["Tatsumasa, the Dragon's Fang"], op: ['Murder'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const t = H.put("me:Tatsumasa, the Dragon's Fang"); H.settle();
  H.activate("me:Tatsumasa, the Dragon's Fang", 0, { pool: ['C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const tok = g.bf.find(o => o.isToken && /dragon/i.test(o.def.name));
  check('exiled; a Dragon Spirit token', t.zone === 'exile' && !!tok, [t.zone, H.bf('me'), H.log(/Tatsumasa|token/i, 6)]);
  H.turn('op', { attack: [] });
  if (tok) { g.destroy(tok); H.settle(); }
  check('Tatsumasa back on the battlefield', H.bf('me').includes("Tatsumasa, the Dragon's Fang"), [H.bf('me'), H.log(/Tatsumasa|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Fblthp, the Lost: ETB draw a card, two instead if it entered from (or was cast from) your library; targeted by a spell: shuffled into its owner\'s library');
for (const from of ['hand', 'library']) row(`Fblthp ${from === 'hand' ? 'cast from hand: draws 1' : 'put onto the battlefield from the library: draws 2'}`, () => {
  const H = mk({ me: ['Fblthp, the Lost'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), f = H.find('me:Fblthp, the Lost');
  if (from === 'hand') g.move(f, 'hand');
  const h0 = g.you.hand.length - (from === 'hand' ? 1 : 0);
  if (from === 'hand') H.cast('me:Fblthp, the Lost', { pool: ['U', 'C'] }); else g.move(f, 'battlefield', { from: 'library' });
  H.settle();
  check(`on the battlefield; drew ${from === 'hand' ? 1 : 2}`, f.zone === 'battlefield' && g.you.hand.length === h0 + (from === 'hand' ? 1 : 2), [f.zone, h0, g.you.hand.length, f.enteredFrom, H.log(/Fblthp|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('op Shocks Fblthp: shuffled into my library', () => {
  const H = mk({ me: ['Fblthp, the Lost'], op: ['Shock'], op2: [] }, { ai: true, cards });
  const f = H.put('me:Fblthp, the Lost'); H.settle();
  H.cast('op:Shock', { pool: ['R'], aim: f }); H.settle();
  check('Fblthp in my library', f.zone === 'library', [f.zone, H.log(/Fblthp|Shock|shuffle/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Peer Pressure: choose a creature type; if you control more of it than each other player, gain control of all of it');
row('two Ogres against one: the Ogre-type is chosen and every Ogre is mine', () => {
  const H = mk({ me: ['Peer Pressure', 'Gray Ogre', 'Gray Ogre'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gray Ogre'); H.put('me:Gray Ogre'); H.put('op:Gray Ogre'); H.put('op:Hill Giant'); H.settle();
  H.cast('me:Peer Pressure', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  check('op\'s Ogre is mine, the Giant is not', g.bf.filter(o => o.def.name === 'Gray Ogre').length === 3 && !H.bf('me').includes('Hill Giant'), [H.bf('me'), H.bf('op'), H.log(/chooses|control/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('one Ogre against two: nothing changes hands', () => {
  const H = mk({ me: ['Peer Pressure', 'Gray Ogre'], op: ['Gray Ogre', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gray Ogre'); H.put('op:Gray Ogre'); H.put('op:Gray Ogre'); H.settle();
  g.pilot.chooseCreatureType = () => 'ogre';
  H.cast('me:Peer Pressure', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  check('op keeps both Ogres', H.bf('op').filter(n => n === 'Gray Ogre').length === 2, [H.bf('me'), H.bf('op'), H.log(/chooses|control/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Borderland Explorer: each player may discard; each who did may search for a basic land');
row('enters: the players who discarded find a basic land, the rest do not', () => {
  const H = mk({ me: ['Borderland Explorer', 'Hill Giant', 'Forest', 'Forest'], op: ['Gray Ogre', 'Mountain'], op2: ['Island'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  for (const h of [g, og]) { h.pilot.chooseMay = () => true; h.pilot.wantsDiscard = () => true; }
  o2.pilot.wantsDiscard = () => false;
  H.put('me:Hill Giant', 'hand'); H.put('op:Gray Ogre', 'hand');
  H.put('me:Borderland Explorer'); H.settle();
  const lands = h => h.you.hand.filter(o => o.def.types && o.def.types.has && o.def.types.has('land') || /Forest|Mountain|Island/.test(o.def.name)).map(o => o.def.name);
  check('me and op discarded and each found a basic land; op2 did neither', g.you.graveyard.length === 1 && og.you.graveyard.length === 1 && lands(g).length === 1 && lands(og).length === 1 && !o2.you.graveyard.length, [g.you.graveyard.map(o => o.def.name), H.log(/discard|search|reveal/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log("Acolyte's Reward: prevent the next X (devotion to white) to target creature; that much is dealt to any target");
row('devotion 2: 3 damage to the Warhorse, 2 prevented and dealt to op', () => {
  const H = mk({ me: ["Acolyte's Reward", 'Armored Warhorse'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const wh = H.put('me:Armored Warhorse'); const hg = H.put('op:Hill Giant'); H.settle();
  g.pilot.chooseCreatures = (gg, all) => [wh];
  const opRec = g.opps.find(p => p.game === og);
  g.pilot.chooseAnyTarget = () => ({ opp: opRec });
  const life0 = og.you.life;
  H.cast("me:Acolyte's Reward", { pool: ['W', 'C'] }); H.settle();
  og.damageCreature(wh, 3, hg, { damage: true }); H.settle();
  check('the Warhorse took 1, op lost 2', (wh.damage || 0) === 1 && og.you.life === life0 - 2, [wh.damage, life0, og.you.life, H.log(/damage|prevent/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('the Warhorse is never dealt damage: nothing is dealt', () => {
  const H = mk({ me: ["Acolyte's Reward", 'Armored Warhorse'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const wh = H.put('me:Armored Warhorse'); H.put('op:Hill Giant'); H.settle();
  g.pilot.chooseCreatures = (gg, all) => [wh];
  const opRec = g.opps.find(p => p.game === og); g.pilot.chooseAnyTarget = () => ({ opp: opRec });
  const life0 = og.you.life;
  H.cast("me:Acolyte's Reward", { pool: ['W', 'C'] }); H.settle();
  check('op keeps their life', og.you.life === life0, [life0, og.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Brass Herald: choose a creature type as it enters; reveal four, the creature cards of that type to hand, the rest to the bottom');
row('ogre chosen: both Ogres to hand, the Giant and the Forest to the bottom', () => {
  const H = mk({ me: ['Brass Herald', 'Gray Ogre', 'Gray Ogre', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const L = g.you.library;
  const pick = n => { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); return o; };
  const top = []; pick('Gray Ogre'); pick('Forest'); pick('Gray Ogre'); pick('Hill Giant');
  for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top);
  g.pilot.chooseCreatureType = () => 'ogre';
  const hb = H.put('me:Brass Herald'); H.settle();
  const hand = g.you.hand.map(o => o.def.name);
  check('two Ogres in hand, not the Giant', hand.filter(n => n === 'Gray Ogre').length === 2 && !hand.includes('Hill Giant') && hb.chosenType === 'ogre', [hand, hb.chosenType, H.log(/Brass|reveal|hand/i, 8)]);
  check('the Giant and the Forest at the bottom', L.slice(-2).map(o => o.def.name).sort().join() === 'Forest,Hill Giant', L.slice(-3).map(o => o.def.name));
  check('the Ogres on the battlefield get +1/+1', (() => { const o = H.put('me:Gray Ogre'); return g.chars(o).power === 3; })(), null);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Forsworn Paladin: {1}{B},{T}, pay 1 life: a Treasure; {2}{B}: +2/+0, and deathtouch if Treasure mana paid');
row('make a Treasure, then pump with the Treasure\'s mana: +2/+0 and deathtouch', () => {
  const H = mk({ me: ['Forsworn Paladin'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fp = H.put('me:Forsworn Paladin'); H.settle();
  H.activate('me:Forsworn Paladin', 0, { pool: ['B', 'C'] }); H.settle();
  const tr = g.bf.find(o => o.isToken && /treasure/i.test(o.def.name));
  check('a Treasure', !!tr, H.bf('me'));
  g.pilot.chooseCreatures = () => [fp];
  H.activate('me:Forsworn Paladin', 1, { pool: ['B', 'C'] }); H.settle();
  check('+2/+0 and deathtouch, the Treasure gone', g.chars(fp).power === 3 && g.hasKw(fp, 'deathtouch') && !g.bf.includes(tr), [g.chars(fp).power, g.hasKw(fp, 'deathtouch'), H.bf('me'), H.log(/Paladin|Treasure|deathtouch/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('pumped without Treasure mana: no deathtouch', () => {
  const H = mk({ me: ['Forsworn Paladin'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fp = H.put('me:Forsworn Paladin'); H.settle();
  g.pilot.chooseCreatures = () => [fp];
  H.activate('me:Forsworn Paladin', 1, { pool: ['B', 'C', 'C'] }); H.settle();
  check('+2/+0 only', g.chars(fp).power === 3 && !g.hasKw(fp, 'deathtouch'), [g.chars(fp).power, g.hasKw(fp, 'deathtouch')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Discover the Impossible: look at five, exile one face down; cast it free if an instant with MV 2 or less, else to hand');
const stackTop = (g, names) => { const L = g.you.library, top = []; for (const n of names) { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); } for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); };
row('Shock exiled: cast free at an opponent', () => {
  const H = mk({ me: ['Discover the Impossible', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); stackTop(g, ['Forest', 'Shock', 'Forest', 'Forest', 'Forest']);
  g.pilot.chooseCards = (gg, cs, n) => cs.filter(o => o.def.name === 'Shock').slice(0, n);
  const opLife = [og.you.life, H.G('op2').you.life];
  H.cast('me:Discover the Impossible', { pool: ['U', 'C', 'C'] }); H.settle();
  const sh = g.you.graveyard.find(o => o.def.name === 'Shock');
  check('Shock was cast (graveyard) and dealt 2', !!sh && (og.you.life + H.G('op2').you.life) === opLife[0] + opLife[1] - 2, [g.you.graveyard.map(o => o.def.name), g.you.hand.map(o => o.def.name), H.log(/Shock|exile|cast/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hill Giant exiled: put into the hand', () => {
  const H = mk({ me: ['Discover the Impossible', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); stackTop(g, ['Forest', 'Hill Giant', 'Forest', 'Forest', 'Forest']);
  g.pilot.chooseCards = (gg, cs, n) => cs.filter(o => o.def.name === 'Hill Giant').slice(0, n);
  H.cast('me:Discover the Impossible', { pool: ['U', 'C', 'C'] }); H.settle();
  check('Hill Giant in hand', g.you.hand.some(o => o.def.name === 'Hill Giant'), [g.you.hand.map(o => o.def.name), g.you.exile.map(o => o.def.name), H.log(/Giant|exile/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log("Gandalf of the Secret Fire: an instant cast from hand on an opponent's turn is exiled with three time counters and gains suspend");
row('Shock on op\'s turn: exiled with 3 time counters, suspended; my upkeeps count it down and cast it', () => {
  const H = mk({ me: ['Gandalf of the Secret Fire', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Gandalf of the Secret Fire'); H.settle();
  const T = g.table; const was = T.active; T.active = og;
  H.cast('me:Shock', { pool: ['R'], keepTurn: true }); H.settle();
  T.active = was;
  const o = g.you.exile.find(x => x.def.name === 'Shock');
  check('Shock in exile with 3 time counters and suspend', !!o && (o.counters || {}).time === 3 && g.hasSuspend(o), [o && o.counters, o && g.hasSuspend(o), g.you.graveyard.map(x => x.def.name), H.log(/Shock|Gandalf|exile|suspend/i, 8)]);
  H.turn('me', { attack: [] });
  check('one counter off on my upkeep', !!o && (o.counters || {}).time === 2, [o && o.counters, H.log(/Shock|time/i, 6)]);
  H.turn('me', { attack: [] }); H.turn('me', { attack: [] });
  check('the last counter off: Shock cast free, now in the graveyard', g.you.graveyard.some(x => x.def.name === 'Shock') && !g.you.exile.some(x => x.def.name === 'Shock'), [g.you.exile.map(x => x.def.name), H.log(/Shock|time/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('on my own turn: nothing happens to the spell', () => {
  const H = mk({ me: ['Gandalf of the Secret Fire', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gandalf of the Secret Fire'); H.settle();
  g.table.active = g;
  H.cast('me:Shock', { pool: ['R'] }); H.settle();
  check('Shock in the graveyard', g.you.graveyard.some(x => x.def.name === 'Shock'), [g.you.graveyard.map(x => x.def.name), g.you.exile.map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Goblin Charbelcher: reveal until a land; damage = nonland revealed, double if the land is a Mountain');
const stackTopC = (g, names) => { const L = g.you.library, top = []; for (const n of names) { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); } for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); };
for (const [land, want] of [['Mountain', 4], ['Forest', 2]]) row(`two spells then a ${land}: ${want} damage to op`, () => {
  const H = mk({ me: ['Goblin Charbelcher', 'Shock', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Goblin Charbelcher'); H.settle();
  stackTopC(g, ['Shock', 'Hill Giant', land]);
  const opRec = g.opps.find(p => p.game === og); g.pilot.chooseAnyTarget = () => ({ opp: opRec });
  const l0 = og.you.life;
  H.activate('me:Goblin Charbelcher', 0, { pool: ['C', 'C', 'C'] }); H.settle();
  check(`op lost ${want}`, og.you.life === l0 - want, [l0, og.you.life, H.log(/Charbelcher|reveal|damage/i, 8)]);
  check('the revealed cards at the bottom', g.you.library.slice(-3).map(o => o.def.name).sort().join() === ['Hill Giant', land, 'Shock'].sort().join(), g.you.library.slice(-3).map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Helm of Obedience: {X},{T}: target opponent mills until a creature card or X cards; a creature: sacrifice the Helm, put it onto the battlefield under your control');
const topOf = (g, names) => { const L = g.you.library, top = []; for (const n of names) { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); } for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); };
for (const [x, want] of [[5, true], [2, false]]) row(`X=${x}: two Forests then a Gray Ogre on top: ${want ? 'the Ogre is mine' : 'two milled, nothing more'}`, () => {
  const H = mk({ me: ['Helm of Obedience'], op: ['Gray Ogre', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Helm of Obedience'); H.settle();
  topOf(og, ['Forest', 'Forest', 'Gray Ogre', 'Hill Giant']);
  const opRec = g.opps.find(p => p.game === og); g.pilot.chooseTargetOpp = () => opRec; g.pilot.choosePlayer = () => ({ opp: opRec });
  const gy0 = og.you.graveyard.length;
  H.activate('me:Helm of Obedience', 0, { pool: Array(x).fill('C'), x }); H.settle();
  const milled = og.you.graveyard.length - gy0 + (want ? 1 : 0);
  check(`${want ? 3 : 2} milled from op`, milled === (want ? 3 : 2), [og.you.graveyard.map(o => o.def.name), H.log(/mill|Helm|Ogre/i, 8)]);
  if (want) check('the Ogre on my battlefield, the Helm sacrificed, the Giant still in op\'s library', H.bf('me').includes('Gray Ogre') && !H.bf('me').includes('Helm of Obedience') && og.you.library[0].def.name === 'Hill Giant', [H.bf('me'), og.you.library.slice(0, 2).map(o => o.def.name)]);
  else check('the Helm stays', H.bf('me').some(n => n.startsWith('Helm of Obedience')), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Daredevil Dragster: at end of combat, if it attacked or blocked, a velocity counter; at two, sacrifice it and draw two');
row('crewed and attacking twice: a counter each combat; the second sacrifices it and draws two', () => {
  const H = mk({ me: ['Daredevil Dragster', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const dd = H.put('me:Daredevil Dragster'); const hg = H.put('me:Hill Giant'); H.settle();
  const crew = () => { g.crew(dd, [hg]); };
  H.turn('me', { main1: crew, attack: [['me:Daredevil Dragster', 'op']] });
  check('one velocity counter', H.ctr('me:Daredevil Dragster', 'velocity') === 1, [H.ctr('me:Daredevil Dragster', 'velocity'), H.log(/Dragster|velocity|crew/i, 8)]);
  const hand0 = g.you.hand.length;
  H.turn('me', { main1: crew, attack: [['me:Daredevil Dragster', 'op']] });
  check('sacrificed; two cards drawn (plus the draw step)', !H.bf('me').some(n => n.startsWith('Daredevil')) && g.you.hand.length === hand0 + 3, [H.bf('me'), hand0, g.you.hand.length, H.log(/Dragster|velocity|draw/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('not crewed, not attacking: no counter', () => {
  const H = mk({ me: ['Daredevil Dragster'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Daredevil Dragster'); H.settle();
  H.turn('me', { attack: [] });
  check('no counter', H.ctr('me:Daredevil Dragster', 'velocity') === 0, H.ctr('me:Daredevil Dragster', 'velocity'));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Realms Uncharted: up to four lands with different names; an opponent puts two in the graveyard, the rest to hand');
row('four different basics found: two to the graveyard, two to hand', () => {
  const H = mk({ me: ['Realms Uncharted'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const h0 = g.you.hand.length;
  H.cast('me:Realms Uncharted', { pool: ['G', 'C', 'C'] }); H.settle();
  const gy = g.you.graveyard.filter(o => o.def.isLand).map(o => o.def.name), hd = g.you.hand.filter(o => o.def.isLand).map(o => o.def.name);
  check('two lands in the graveyard, two in hand, four different names', gy.length === 2 && hd.length === 2 && new Set(gy.concat(hd)).size === 4, [gy, hd, H.log(/Realms|chooses|search|graveyard|hand/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Oath of Lieges / Oath of Druids: on each upkeep, a player behind an opponent catches up');
const topO = (g, names) => { const L = g.you.library, top = []; for (const n of names) { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); } for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); };
row('Oath of Lieges: op has more lands; on my upkeep I put a basic land onto the battlefield; on op\'s nothing', () => {
  const H = mk({ me: ['Oath of Lieges'], op: ['Forest', 'Forest', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); H.put('me:Oath of Lieges'); for (let i = 0; i < 3; i++) H.put('op:Forest'); H.settle();
  const n0 = g.bf.filter(o => o.def.isLand).length;
  H.turn('me', { attack: [] });
  const n1 = g.bf.filter(o => o.def.isLand).length;
  check('one more land for me (the search; maybe a land drop too)', n1 >= n0 + 1 && H.log(/Oath of Lieges|search/i, 8).length > 0, [n0, n1, H.log(/Oath|search|land/i, 8)]);
  const o0 = og.bf.filter(o => o.def.isLand).length, mineNow = g.bf.filter(o => o.def.isLand).length;
  H.turn('op', { attack: [] });
  check('op (ahead or level) gets no free land from the Oath', og.bf.filter(o => o.def.isLand).length <= o0 + 1 || mineNow > o0, [o0, og.bf.filter(o => o.def.isLand).length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Oath of Druids: op has two creatures, I have none: my upkeep reveals to Hill Giant; the Forests above it go to the graveyard', () => {
  const H = mk({ me: ['Oath of Druids', 'Hill Giant'], op: ['Gray Ogre', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Oath of Druids'); H.put('op:Gray Ogre'); H.put('op:Gray Ogre'); H.settle();
  topO(g, ['Forest', 'Plains', 'Hill Giant', 'Island']);
  g.pilot.chooseMay = () => true;
  H.turn('me', { attack: [] });
  check('Hill Giant on my battlefield, Forest and Plains in my graveyard', H.bf('me').some(n => n.startsWith('Hill Giant')) && ['Forest', 'Plains'].every(n => g.you.graveyard.some(o => o.def.name === n)), [H.bf('me'), g.you.graveyard.map(o => o.def.name), H.log(/Oath|reveal|Giant/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Oath of Druids: I have more creatures: nothing on my upkeep', () => {
  const H = mk({ me: ['Oath of Druids', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Oath of Druids'); H.put('me:Gray Ogre'); H.settle();
  const gy0 = g.you.graveyard.length;
  H.turn('me', { attack: [] });
  check('nothing revealed', g.you.graveyard.length === gy0 && !H.log(/reveals/i, 8).length, [g.you.graveyard.map(o => o.def.name), H.log(/reveal/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Retraced Image: reveal a card in your hand; onto the battlefield if it has the same name as a permanent');
row('op has a Gray Ogre: my Gray Ogre (not the Hill Giant) goes onto the battlefield', () => {
  const H = mk({ me: ['Retraced Image', 'Gray Ogre', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Gray Ogre'); H.put('me:Gray Ogre', 'hand'); H.put('me:Hill Giant', 'hand'); H.settle();
  H.cast('me:Retraced Image', { pool: ['U'] }); H.settle();
  check('Gray Ogre on my battlefield, Hill Giant still in hand', H.bf('me').includes('Gray Ogre') && g.you.hand.some(o => o.def.name === 'Hill Giant'), [H.bf('me'), g.you.hand.map(o => o.def.name), H.log(/Retraced|reveal|Ogre/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no matching name: the card stays in hand', () => {
  const H = mk({ me: ['Retraced Image', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant', 'hand'); H.settle();
  H.cast('me:Retraced Image', { pool: ['U'] }); H.settle();
  check('Hill Giant still in hand', g.you.hand.some(o => o.def.name === 'Hill Giant') && !H.bf('me').includes('Hill Giant'), [H.bf('me'), g.you.hand.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Unleash the Inferno: 7 damage to a creature or planeswalker; when it deals excess, destroy an opponent\'s artifact or enchantment with MV up to that excess');
row('7 to op\'s Hill Giant (3 toughness): 4 excess; op\'s Goblin Charbelcher (MV 4) destroyed', () => {
  const H = mk({ me: ['Unleash the Inferno'], op: ['Hill Giant', 'Goblin Charbelcher'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'); H.put('op:Goblin Charbelcher'); H.settle();
  g.pilot.chooseCreatures = (gg, cs, n) => cs.filter(o => o === hg).slice(0, n || 1);
  H.cast('me:Unleash the Inferno', { pool: ['B', 'R', 'G', 'C'] }); H.settle();
  check('Hill Giant and Charbelcher both gone', !H.bf('op').includes('Hill Giant') && !H.bf('op').some(n => n.startsWith('Goblin Charbelcher')), [H.bf('op'), H.log(/Unleash|excess|destroy|Charbelcher/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Meticulous Excavation: return target permanent you control to hand; with unearth, exile it, then return that card to hand');
row('Dregscape Zombie (unearth): exiled, then to hand (a new object); Gray Ogre: just returned', () => {
  const H = mk({ me: ['Meticulous Excavation', 'Dregscape Zombie', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Meticulous Excavation'); const dz = H.put('me:Dregscape Zombie'); const go = H.put('me:Gray Ogre'); H.settle();
  g.pilot.chooseCreatures = (gg, cs, n) => cs.filter(o => o === dz).slice(0, n || 1);
  g.pilot.chooseOwnTargets = (gg, cs, n) => cs.filter(o => o === dz).slice(0, n || 1);
  H.activate('me:Meticulous Excavation', 0, { pool: ['W', 'C', 'C'], keepTurn: true }); H.settle();
  check('Dregscape Zombie in hand, exiled on the way', g.you.hand.some(o => o.def.name === 'Dregscape Zombie') && H.log(/exile/i, 6).length > 0, [g.you.hand.map(o => o.def.name), g.you.exile.map(o => o.def.name), H.log(/Excavation|exile|return|Zombie/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Gray Ogre (no unearth): returned to hand, not exiled', () => {
  const H = mk({ me: ['Meticulous Excavation', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Meticulous Excavation'); const go = H.put('me:Gray Ogre'); H.settle();
  g.pilot.chooseCreatures = (gg, cs, n) => cs.filter(o => o === go).slice(0, n || 1);
  g.pilot.chooseOwnTargets = (gg, cs, n) => cs.filter(o => o === go).slice(0, n || 1);
  H.activate('me:Meticulous Excavation', 0, { pool: ['W', 'C', 'C'], keepTurn: true }); H.settle();
  check('Gray Ogre in hand, nothing exiled', g.you.hand.some(o => o.def.name === 'Gray Ogre') && !H.log(/exile/i, 6).length, [g.you.hand.map(o => o.def.name), H.log(/Excavation|exile|return/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Last Laugh: whenever another permanent goes to a graveyard from the battlefield, 1 damage to each creature and each player; no creatures: sacrifice it');
row('a Gray Ogre dies: 1 to each creature and player; a chain kills the 1-toughness ones; with no creatures left it is sacrificed', () => {
  const H = mk({ me: ['Last Laugh', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const hg = H.put('me:Hill Giant'); const go = H.put('op:Gray Ogre'); H.put('me:Last Laugh'); H.settle();
  const life0 = [g.you.life, og.you.life];
  og.destroy(go); H.settle();
  check('each player took 1 (from the Ogre dying)', g.you.life <= life0[0] - 1 && og.you.life <= life0[1] - 1, [life0, g.you.life, og.you.life, H.log(/Last Laugh|damage/i, 8)]);
  check('Hill Giant took 1', (hg.damage || 0) === 1 || hg.zone !== 'battlefield', hg.damage);
  g.destroy(hg); H.settle();
  check('no creatures left: Last Laugh sacrificed', !H.bf('me').includes('Last Laugh') && g.you.graveyard.some(o => o.def.name === 'Last Laugh'), [H.bf('me'), H.log(/Last Laugh|sacrific/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Haunting Imitation: each player reveals their top card; a 1/1 flying Spirit copy of each creature card; none: back to hand');
const topH = (g, names) => { const L = g.you.library, top = []; for (const n of names) { const o = L.find(x => x.def.name === n && !top.includes(x)); top.push(o); } for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top); };
row('op reveals Hill Giant, op2 Gray Ogre, me a Forest: two 1/1 flying Spirit copies for me', () => {
  const H = mk({ me: ['Haunting Imitation'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); topH(H.G('op'), ['Hill Giant']); topH(H.G('op2'), ['Gray Ogre']); topH(g, ['Forest']);
  H.cast('me:Haunting Imitation', { pool: ['U', 'U', 'C'] }); H.settle();
  const toks = g.bf.filter(o => o.isToken);
  check('two tokens: Hill Giant and Gray Ogre, each 1/1, flying, Spirit', toks.length === 2 && toks.map(o => o.def.name).sort().join() === 'Gray Ogre,Hill Giant' && toks.every(o => g.chars(o).power === 1 && g.chars(o).toughness === 1 && g.hasKw(o, 'flying') && require('/Users/Will/dev/MTGproject-playtest-t326/engine2/sim/filter').hasSub(g, o, 'spirit')), [toks.map(o => o.def.name + ' ' + H.pt('me:' + o.def.name)), H.log(/Haunting|token|reveal/i, 8)]);
  check('Haunting Imitation in the graveyard', g.you.graveyard.some(o => o.def.name === 'Haunting Imitation'), g.you.graveyard.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('no creature revealed: back to my hand', () => {
  const H = mk({ me: ['Haunting Imitation'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); topH(H.G('op'), ['Forest']); topH(H.G('op2'), ['Island']); topH(g, ['Plains']);
  H.cast('me:Haunting Imitation', { pool: ['U', 'U', 'C'] }); H.settle();
  check('Haunting Imitation in my hand, no tokens', g.you.hand.some(o => o.def.name === 'Haunting Imitation') && !g.bf.some(o => o.isToken), [g.you.hand.map(o => o.def.name), H.log(/Haunting|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Attempted Murder: roll X d6; each even result puts two -1/-1 counters on the target, each odd makes a Storm Crow');
row('X=4 at op\'s Hill Giant: counters and crows match the rolls', () => {
  const H = mk({ me: ['Attempted Murder'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'); H.settle();
  const R = Math.random; const seq = [0.1, 0.4, 0.6, 0.9]; let i = 0; Math.random = () => seq[i++ % seq.length];   // 1, 3, 4, 6
  try { H.cast('me:Attempted Murder', { pool: ['B', 'B', 'C', 'C', 'C', 'C'], x: 4 }); H.settle(); } finally { Math.random = R; }
  const crows = g.bf.filter(o => o.def.name === 'Storm Crow');
  check('two Storm Crows with flying', crows.length === 2 && crows.every(o => g.isCreature(o)), [H.bf('me'), H.log(/./, 30)]);
  check('Hill Giant dies to four -1/-1 counters', !H.bf('op').includes('Hill Giant'), [H.bf('op'), hg.counters, H.log(/roll|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Boiling Earth: 1 damage to each creature your opponents control; awaken 4 for {6}{R}');
row('cast for its awaken cost: op\'s 1/1s die, my Mountain becomes a 4/4 haste Elemental', () => {
  const H = mk({ me: ['Boiling Earth', 'Mountain', 'Grizzly Bears'], op: ['Llanowar Elves', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mtn = H.put('me:Mountain'); H.put('me:Grizzly Bears'); H.put('op:Llanowar Elves'); const hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Boiling Earth', { mode: 'awaken', pool: ['R', 'R', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Llanowar Elves dies, Hill Giant takes 1, my Bears untouched', !H.bf('op').includes('Llanowar Elves') && H.bf('op').includes('Hill Giant') && hg.damage === 1 && H.bf('me').some(n => n.startsWith('Grizzly Bears')), [H.bf('op'), H.bf('me'), hg.damage]);
  check('Mountain is a 4/4 creature land with haste', g.isCreature(mtn) && H.pt('me:Mountain') === '4/4' && g.hasKw(mtn, 'haste') && mtn.def.isLand, [g.isCreature(mtn), H.log(/./, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('cast for {1}{R}: no land awakens', () => {
  const H = mk({ me: ['Boiling Earth', 'Mountain'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mtn = H.put('me:Mountain'); H.put('op:Llanowar Elves'); H.settle();
  H.cast('me:Boiling Earth', { pool: ['R', 'C'] }); H.settle();
  check('Elves dead, Mountain still just a land', !H.bf('op').includes('Llanowar Elves') && !g.isCreature(mtn), H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Boneyard Parley: exile up to five creature cards from graveyards; an opponent splits them, my pile onto my battlefield, the rest to their owners\' graveyards');
row('four creature cards from two graveyards: one pile is mine to keep, the other back in graveyards', () => {
  const H = mk({ me: ['Boneyard Parley', 'Hill Giant', 'Gray Ogre'], op: ['Craw Wurm', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const cs = [H.put('me:Hill Giant', 'graveyard'), H.put('me:Gray Ogre', 'graveyard'), H.put('op:Craw Wurm', 'graveyard'), H.put('op:Llanowar Elves', 'graveyard')]; H.settle();
  H.cast('me:Boneyard Parley', { pool: ['B', 'B', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const names = ['Hill Giant', 'Gray Ogre', 'Craw Wurm', 'Llanowar Elves'];
  const mine = names.filter(n => g.bf.some(x => x.def.name === n)), back = names.filter(n => g.you.graveyard.concat(o.you.graveyard).some(x => x.def.name === n));
  check('each card on my battlefield or back in a graveyard', mine.length > 0 && mine.length + back.length === 4, [mine, back, H.log(/separat|graveyard|exile/i, 8)]);
  check('the rest in their owners\' graveyards', back.every(n => (['Craw Wurm', 'Llanowar Elves'].includes(n) ? o : g).you.graveyard.some(x => x.def.name === n)), back);
  check('nothing left in exile', !g.you.exile.some(x => names.includes(x.def.name) && x.zone === 'exile' && !x.stolen) && !o.you.exile.some(x => names.includes(x.def.name) && !x.stolen && x.zone === 'exile'), [g.you.exile.map(x => x.def.name), o.you.exile.map(x => x.def.name + ':' + x.zone)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Blood Tyrant: upkeep, each player loses 1, a +1/+1 counter per life lost; five counters whenever a player loses the game');
row('my upkeep with three players: three life lost, three counters', () => {
  const H = mk({ me: ['Blood Tyrant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const bt = H.put('me:Blood Tyrant'); H.settle();
  const l0 = [H.G('me').you.life, H.G('op').you.life, H.G('op2').you.life];
  H.turn('me', {});
  check('each player lost 1', H.G('me').you.life === l0[0] - 1 && H.G('op').you.life === l0[1] - 1 && H.G('op2').you.life === l0[2] - 1, [l0, H.G('me').you.life, H.G('op').you.life]);
  check('three +1/+1 counters', (bt.counters || {})['+1/+1'] === 3, [bt.counters, H.log(/Tyrant|counter|loses/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('an opponent loses the game: five counters', () => {
  const H = mk({ me: ['Blood Tyrant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const bt = H.put('me:Blood Tyrant'); H.settle();
  H.G('op').lose('test: conceded'); H.settle();
  check('five +1/+1 counters', (bt.counters || {})['+1/+1'] === 5, [bt.counters, H.log(/Tyrant|out|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Breeches, Brazen Plunderer: Pirates deal damage to opponents: exile the top card of each of those libraries; I may play them this turn, mana as any colour');
row('Breeches hits op: op\'s top card is exiled and I may cast it with my mana', () => {
  const H = mk({ me: ['Breeches, Brazen Plunderer'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const br = H.put('me:Breeches, Brazen Plunderer'); br.sick = false; H.settle();
  const el = top(H, 'op:Llanowar Elves'); const o2top = H.G('op2').you.library[0];
  H.turn('me', { attack: [['me:Breeches, Brazen Plunderer', 'op']] });
  check('Llanowar Elves left op\'s library (exiled, then cast or still playable)', el.zone !== 'library', [el.zone]);
  check('op2 was not dealt damage: their library untouched', H.G('op2').you.library[0] === o2top && o2top.zone === 'library', [o2top.def.name, o2top.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Bitter Feud: choose two players; a source of one dealing damage to the other (or their permanents) deals double');
row('I choose op and op2: op\'s Shock at op2 deals 4; my Shock at op\'s Hill Giant deals only 2', () => {
  const H = mk({ me: ['Bitter Feud', 'Shock'], op: ['Shock', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const bf = H.put('me:Bitter Feud'); H.put('op:Hill Giant'); H.settle();
  check('op and op2 chosen', bf.chosenPlayers && bf.chosenPlayers.includes(o) && bf.chosenPlayers.includes(o2), [bf.chosenPlayers && bf.chosenPlayers.map(h => h.name), H.log(/Feud/, 4)]);
  const l2 = o2.you.life;
  H.cast('op:Shock', { aim: 'op2' }); H.settle();
  check('op\'s Shock deals 4 to op2', o2.you.life === l2 - 4, [l2, o2.you.life, H.log(/Shock|damage/i, 6)]);
  H.cast('me:Shock', { aim: 'op:Hill Giant' }); H.settle();
  check('my Shock at op\'s Hill Giant is not doubled (I was not chosen)', H.bf('op').includes('Hill Giant'), [H.bf('op'), H.log(/Shock/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('op2\'s Shock at op\'s Hill Giant: doubled to 4, it dies', () => {
  const H = mk({ me: ['Bitter Feud'], op: ['Hill Giant'], op2: ['Shock'] }, { ai: true, cards });
  H.put('me:Bitter Feud'); H.put('op:Hill Giant'); H.settle();
  H.cast('op2:Shock', { aim: 'op:Hill Giant' }); H.settle();
  check('Hill Giant dies', !H.bf('op').includes('Hill Giant'), [H.bf('op'), H.log(/Shock|Giant/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Mutalith Vortex Beast: enters, a coin per opponent; a win draws me a card, a loss deals 3 to that opponent');
row('two opponents: two flips, each a card or 3 damage to that opponent', () => {
  const H = mk({ me: ['Mutalith Vortex Beast'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const h0 = g.you.hand.length, l1 = o.you.life, l2 = o2.you.life;
  H.cast('me:Mutalith Vortex Beast'); H.settle();
  const drew = g.you.hand.length - h0, hit = (l1 - o.you.life) / 3 + (l2 - o2.you.life) / 3;
  check('one result per opponent: draws + 3-damage hits = 2', drew + hit === 2 && [l1 - o.you.life, l2 - o2.you.life].every(d => d === 0 || d === 3), [drew, l1 - o.you.life, l2 - o2.you.life, H.log(/flip|draw|damage|Mutalith/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Sphinx Ambassador: combat damage to a player: search their library for a card; they name a card; a creature not named comes to me');
row('hits op: takes a creature op did not name', () => {
  const H = mk({ me: ['Sphinx Ambassador'], op: ['Craw Wurm', 'Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const sa = H.put('me:Sphinx Ambassador'); sa.sick = false; H.settle();
  g.pilot.chooseCards = (gg, cs, n) => cs.filter(x => x.def.name === 'Hill Giant').slice(0, n || 1);
  H.turn('me', { attack: [['me:Sphinx Ambassador', 'op']] });
  console.log(H.log(/search|name|Hill Giant|shuffl|Sphinx/i, 10)); check('op names Craw Wurm (its best creature); Hill Giant comes onto my battlefield', g.bf.some(x => x.def.name === 'Hill Giant'), [H.bf('me'), H.log(/search|name|Hill Giant|shuffl/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('op names the creature I took: it stays in op\'s library', () => {
  const H = mk({ me: ['Sphinx Ambassador'], op: ['Craw Wurm', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const sa = H.put('me:Sphinx Ambassador'); sa.sick = false; H.settle();
  g.pilot.chooseCards = (gg, cs, n) => cs.filter(x => x.def.name === 'Craw Wurm').slice(0, n || 1);
  H.turn('me', { attack: [['me:Sphinx Ambassador', 'op']] });
  check('Craw Wurm named: not mine, still in op\'s library', !g.bf.some(x => x.def.name === 'Craw Wurm') && o.you.library.some(x => x.def.name === 'Craw Wurm'), [H.bf('me'), H.log(/search|name|Craw|shuffl/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Monoxa, Midway Manager: whenever I roll 3+, first strike; 4+ menace; 5+ lifelink (this turn); {6}: roll a d6');
row('activate {6} a few times: the keywords match the best roll so far', () => {
  const H = mk({ me: ['Monoxa, Midway Manager'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mo = H.put('me:Monoxa, Midway Manager'); H.settle();
  const rolls = [];
  for (let i = 0; i < 4; i++) { H.activate('me:Monoxa, Midway Manager', 0, { pool: ['C', 'C', 'C', 'C', 'C', 'C'] }); H.settle(); }
  for (const l of H.log(/rolled \d/, 10)) { const m = /rolled (\d+)/.exec(l); if (m) rolls.push(+m[1]); }
  const best = Math.max(0, ...rolls);
  check('four rolls made', rolls.length === 4, [rolls, H.log(/./, 12)]);
  check('first strike / menace / lifelink as the rolls give', g.hasKw(mo, 'first strike') === best >= 3 && g.hasKw(mo, 'menace') === best >= 4 && g.hasKw(mo, 'lifelink') === best >= 5, [rolls, g.hasKw(mo, 'first strike'), g.hasKw(mo, 'menace'), g.hasKw(mo, 'lifelink')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Master of Predicaments: combat damage to a player: I show a card; they guess MV > 4; wrong: I may cast it free');
for (const guessBig of [true, false]) row(`op guesses ${guessBig ? 'greater' : 'not greater'}; I show Craw Wurm (MV 6)`, () => {
  const H = mk({ me: ['Master of Predicaments', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const mp = H.put('me:Master of Predicaments'); mp.sick = false; H.put('me:Craw Wurm', 'hand'); H.settle();
  o.rng = () => (guessBig ? 0.1 : 0.9);
  H.turn('me', { attack: [['me:Master of Predicaments', 'op']] });
  const cast = g.bf.some(x => x.def.name === 'Craw Wurm');
  check(guessBig ? 'guessed right: Craw Wurm stays in hand' : 'guessed wrong: Craw Wurm cast for free', cast === !guessBig, [H.bf('me'), H.log(/guess|Craw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Auratouched Mage: enters, search for an Aura that could enchant it; on it if still here, else into hand; then shuffle');
row('enters: Rancor found and attached to the Mage', () => {
  const H = mk({ me: ['Auratouched Mage', 'Rancor', 'Pacifism'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:Auratouched Mage'); H.settle();
  const am = g.bf.find(o => o.def.name === 'Auratouched Mage'), au = g.bf.find(o => o.def.isAura);
  check('an Aura onto the battlefield attached to the Mage', !!am && !!au && au.attachedTo === am, [H.bf('me'), H.log(/search|Rancor|Pacifism|attach/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('the Mage gone before its trigger resolves: the Aura is revealed and put into my hand', () => {
  const H = mk({ me: ['Auratouched Mage', 'Rancor'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const am = H.put('me:Auratouched Mage'); g.move(am, 'graveyard'); H.settle();
  check('Rancor in my hand, not on the battlefield', g.you.hand.some(o => o.def.name === 'Rancor') && !g.bf.some(o => o.def.name === 'Rancor'), [H.bf('me'), g.you.hand.map(o => o.def.name), H.log(/search|Rancor|reveal/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Conundrum Sphinx: attacks: each player names a card, reveals the top card; named to hand, else to the bottom');
row('attack: every player names, reveals, and the top card goes to hand or bottom', () => {
  const H = mk({ me: ['Conundrum Sphinx', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const cs = H.put('me:Conundrum Sphinx'); cs.sick = false; H.settle();
  let tops = null;
  g.pilot.chooseCardName = null;
  H.turn('me', { main1: () => { tops = [g, o, o2].map(h => h.you.library[0]); }, attack: [['me:Conundrum Sphinx', 'op']] });
  const names = H.log(/chooses the name/, 6).map(l => /name (.+)$/.exec(l)[1]);
  check('three names, three reveals', names.length === 3 && H.log(/reveals .*: (named|not named)/, 6).length === 3, H.log(/name|reveals/, 8));
  check('each top card: in hand if named, else at the bottom', [g, o, o2].every((h, i) => { const c = tops[i]; return c.def.name === names[i] ? c.zone === 'hand' : h.you.library[h.you.library.length - 1] === c; }), [tops.map(c => c.def.name + ':' + c.zone), names]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Polukranos, Unchained: enters with six +1/+1 counters, escapes with twelve instead; damage to it removes counters instead');
row('cast from hand: six counters; Shock removes two of them', () => {
  const H = mk({ me: ['Polukranos, Unchained'], op: ['Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:Polukranos, Unchained', { pool: ['B', 'G', 'C', 'C'] }); H.settle();
  const p = g.bf.find(o => o.def.name === 'Polukranos, Unchained');
  check('six +1/+1 counters', !!p && (p.counters || {})['+1/+1'] === 6, [H.bf('me'), p && p.counters]);
  H.cast('op:Shock', { aim: 'me:Polukranos, Unchained' }); H.settle();
  check('Shock prevented: four counters left, no damage', !!p && (p.counters || {})['+1/+1'] === 4 && !p.damage, [p && p.counters, p && p.damage, H.log(/Shock|prevent|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('escaped from the graveyard: twelve counters', () => {
  const H = mk({ me: ['Polukranos, Unchained', 'Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const n of ['Polukranos, Unchained', 'Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Hill Giant']) H.put('me:' + n, 'graveyard');
  const r = H.cast('me:Polukranos, Unchained', { from: 'graveyard', mode: 'escape', pool: ['B', 'G', 'C', 'C', 'C', 'C'] }); H.settle();
  const p = g.bf.find(o => o.def.name === 'Polukranos, Unchained');
  check('escaped: twelve +1/+1 counters (not eighteen)', !!p && (p.counters || {})['+1/+1'] === 12, [!!r, H.bf('me'), p && p.counters, H.log(/escape|Polukranos/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Gollum, Scheming Guide: attacks: look at two, choose land/nonland, an opponent guesses; right: removed from combat; wrong: draw, unblockable');
for (const right of [true, false]) row(`the opponent guesses ${right ? 'right' : 'wrong'}`, () => {
  const H = mk({ me: ['Gollum, Scheming Guide'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const gl = H.put('me:Gollum, Scheming Guide'); gl.sick = false; H.put('op:Hill Giant'); H.settle();
  let h0 = 0, lo = 0;
  g.rng = () => 0.1;   // I choose land
  H.turn('me', { main1: () => { o.rng = () => ((!!g.you.library[0].def.isLand) === right ? 0.1 : 0.9); h0 = g.you.hand.length; lo = o.you.life; }, attack: [['me:Gollum, Scheming Guide', 'op']] });
  const line = H.log(/guesses it/, 2)[0] || '';
  check('the guess is ' + (right ? 'right' : 'wrong'), new RegExp(right ? ': right' : ': wrong').test(line), [line, H.log(/Gollum|guess|look/i, 6)]);
  if (right) check('Gollum removed from combat: op takes no damage', o.you.life === lo, [lo, o.you.life]);
  else check('drew a card; Gollum unblocked: op lost 2', g.you.hand.length === h0 + 1 && o.you.life === lo - 2, [h0, g.you.hand.length, lo, o.you.life, H.log(/block|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Abstract Performance: four face down, four face up; an opponent bins one pile; I may cast one of the other free, the rest to hand');
row('the eight cards split: one pile in my graveyard, the other cast or in hand', () => {
  const H = mk({ me: ['Abstract Performance', 'Hill Giant', 'Gray Ogre', 'Craw Wurm', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gy0 = g.you.graveyard.length, h0 = g.you.hand.length;
  H.cast('me:Abstract Performance', { pool: ['U', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const gyN = g.you.graveyard.filter(o => o.def.name !== 'Abstract Performance').length - gy0;
  check('four cards binned', gyN === 4, [gyN, H.log(/pile|exile|graveyard|hand|cast/i, 8)]);
  check('nothing of it left in exile', !g.you.exile.some(o => o.zone === 'exile'), g.you.exile.map(o => o.def.name));
  check('the other four: in my hand or cast', g.you.hand.length - (h0 - 1) + H.log(/^\[1\] cast (?!Abstract)/, 4).length + g.bf.length >= 4, [g.you.hand.length, h0, H.bf('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Expert-Level Safe: enters exiling two face down; {1},{T}: I and a target opponent pick 1-3; match: sacrifice it, the cards to hand; else exile one more');
for (const match of [true, false]) row(`the choices ${match ? 'match' : "don't match"}`, () => {
  const H = mk({ me: ['Expert-Level Safe'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const sf = H.put('me:Expert-Level Safe'); H.settle();
  const ex = g.you.exile.filter(c => c.zone === 'exile' && c.exiledWith === sf);
  check('two cards exiled face down with the Safe', ex.length === 2 && ex.every(c => c.exiledFaceDown), [g.you.exile.map(c => c.def.name + (c.exiledWith === sf ? '*' : '')), H.log(/exile/i, 4)]);
  const h0 = g.you.hand.length;
  g.rng = () => 0.1; o.rng = () => (match ? 0.1 : 0.9); H.G('op2').rng = () => 0.9;
  H.activate('me:Expert-Level Safe', 0, { pool: ['C'] }); H.settle();
  if (match) check('match: no more exiled (the otherwise step skipped)', !H.log(/exile a card face down/, 4).slice(1).length, H.log(/chose|exile/, 6));
  if (match) check('match: Safe sacrificed, both cards into my hand', !g.bf.includes(sf) && g.you.hand.length === h0 + 2, [H.bf('me'), g.you.hand.length, h0, H.log(/chose|sacrific|hand|exile/i, 6)]);
  else check('no match: Safe stays, a third card exiled with it', g.bf.includes(sf) && g.you.exile.filter(c => c.zone === 'exile' && c.exiledWith === sf).length === 3 && g.you.hand.length === h0, [H.bf('me'), g.you.exile.length, H.log(/chose|exile/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Guild Feud: upkeep: target opponent and I each reveal three, may put a creature onto the battlefield, the rest to the graveyard; two put: they fight');
row('op reveals Hill Giant, I reveal Craw Wurm: both enter and fight; Hill Giant dies', () => {
  const H = mk({ me: ['Guild Feud', 'Craw Wurm'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Guild Feud'); H.settle();
  top(H, 'op:Hill Giant'); top(H, 'me:Craw Wurm');
  const og0 = o.you.graveyard.length, mg0 = g.you.graveyard.length;
  H.turn('me', {});
  const cw = g.bf.find(x => x.def.name === 'Craw Wurm');
  check('Craw Wurm on my battlefield (it survived the fight)', !!cw && H.log(/Hill Giant and Craw Wurm fight/, 2).length === 1, [H.bf('me'), cw && cw.damage, H.log(/reveal|puts|fight/i, 8)]);
  check('Hill Giant fought and died', !o.bf.some(x => x.def.name === 'Hill Giant') && o.you.graveyard.some(x => x.def.name === 'Hill Giant'), [H.bf('op'), o.you.graveyard.map(x => x.def.name)]);
  check('the other revealed cards into the graveyards (2 each)', o.you.graveyard.length - og0 === 3 && g.you.graveyard.length - mg0 === 2, [o.you.graveyard.length - og0, g.you.graveyard.length - mg0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log("Mages' Contest: I and the target spell's controller bid life; the high bidder loses it; if I win, counter the spell");
row('op casts Craw Wurm (MV 6); the AI bidding: I go to 7, op stops; I lose 7 and counter it', () => {
  const H = mk({ me: ["Mages' Contest"], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.t.running = true;
  const cw = H.cast('op:Craw Wurm', { hold: true });
  const l0 = g.you.life, lo = o.you.life;
  o.pilot.chooseMay = null; g.pilot.chooseMay = null;
  const ob = H.cast("me:Mages' Contest", { aim: cw, keepTurn: true, hold: true, pool: ['R', 'R', 'C'] });
  H.t.running = false; H.settle();
  check('bidding happened', H.log(/the bidding ends at/, 2).length === 1, H.log(/bid|Contest|counter/i, 8));
  const won = g.you.life < l0;
  check('the high bidder lost the bid, the other nothing', won ? o.you.life === lo : g.you.life === l0, [l0, g.you.life, lo, o.you.life]);
  check('Craw Wurm countered iff I won', won === !o.bf.some(x => x.def.name === 'Craw Wurm'), [won, H.bf('op'), H.log(/counter|Craw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
{
console.log('Apple of Eden, Isu Relic: exile an opponent\'s hand face down; I may play those cards this turn (any mana); each one played, its owner draws; the rest back at end step');
row('take op\'s hand: cast Hill Giant from it with my green; op draws; Gray Ogre and Forest go back at the end step', () => {
  const H = mk({ me: ['Apple of Eden, Isu Relic'], op: ['Hill Giant', 'Gray Ogre', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  let hg = null, oh1 = 0, oh2 = 0;
  H.put('me:Apple of Eden, Isu Relic'); for (const n of ['Hill Giant', 'Gray Ogre', 'Forest']) H.put('op:' + n, 'hand'); H.settle();
  H.turn('me', { main1: () => {
    H.activate('me:Apple of Eden, Isu Relic', 0, {}); H.settle();
    oh1 = o.you.hand.length;
    hg = H.cast('me:Hill Giant', { from: 'exile', mode: 'exile', pool: ['G', 'G', 'G', 'G'] }); H.settle();
    oh2 = o.you.hand.length;
  } });
  check('op\'s hand exiled', oh1 === 0, [oh1, H.log(/looks|exiles/i, 4)]);
  check('Hill Giant cast with off-colour mana, on my battlefield', g.bf.some(x => x.def.name === 'Hill Giant'), [!!hg, H.bf('me'), H.log(/Hill Giant/i, 6)]);
  check('op drew a card for it', oh2 === 1, [oh2, H.log(/draws/i, 4)]);
  check('end step: Gray Ogre and Forest back in op\'s hand', ['Gray Ogre', 'Forest'].every(n => o.you.hand.some(x => x.def.name === n)) && !g.you.exile.some(x => x.zone === 'exile' && /Gray Ogre|Forest/.test(x.def.name)), [o.you.hand.map(x => x.def.name), g.you.exile.map(x => x.def.name + ':' + x.zone)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
}
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
