#!/usr/bin/env node
'use strict';
// Part test T219 (rank <= 10000 shard after T217: reanimate, destroy, exile, bounce, control, sacrifice, search, reveal), each a general rule:
//  - read/reveal.js: "<that player / defending player> reveals cards from the top of their library until they reveal a <kind>
//    card" whose next sentences say what becomes of the revealed cards (that card onto the battlefield under your control, or
//    a +1/+0 per card revealed this way, then "That player puts the (rest of the) revealed cards into their graveyard"):
//    the enchanted player (Curse of Unbinding) or the defending player (Trepanation Blade); who is asserted on three seats.
//  - read/reveal.js + effects.js shareType 'removed': "Put target permanent you own on the bottom of your library. Reveal cards from
//    the top of your library until you reveal a card that shares a card type with that permanent." (Reality Scramble): the
//    tucked permanent's card types, as it last existed; the card found onto the battlefield, the rest on the bottom.
//  - filter.js + read/sacrifice_forced.js: "sacrifice any number of creatures each with base power or toughness 1 or less"
//    (Angelic Aberration): printed power OR toughness (the data's power comparison dropped); "that many" tokens.
//  - read/discard.js + read/draw.js e.rdTpOf: "Any number of target opponents each discard their hands, then draw seven cards"
//    (Wheel and Deal): the players chosen as it is cast discard their hands and draw seven (not one new target); you draw one.
//  - read/discard.js: "you may discard one or more land cards. When you do, return up to that many …" (Loamcrafter Faun): any
//    number of land cards (the person is asked; none: no reflexive trigger), "that many" the number discarded.
//  - read/search_library.js toWhose 'target': "put it onto the battlefield tapped under target player's control" (Yavimaya Dryad).
//  - read/reanimate.js 'ownerUpkeep': "return it to the battlefield tapped under its owner's control at the beginning of their next
//    upkeep" (Phytotitan): the owner's next upkeep, not the next upkeep of whoever comes first.
//  - read/discard.js nX: "Choose target player. They may discard up to X cards. Then they draw a card for each card discarded this
//    way." (Mishra's Command).
//  - read/search_library.js link + read/bounce.js 'exiled_with' linkMay: a search-to-exile linked to "the exiled card" (Hoarding
//    Dragon, 607.2a).
//  - read/trigger_mill.js colour: "Whenever a black card is put into an opponent's graveyard from anywhere" (Compost).
// Three seats (me, op, op2). Person rows: `me` casts with scripted answers.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t219-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'];
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
function person(label, fn) {
  try { const H = mk({ me: ALL.concat(BASICS.slice(0, 5)), op: ALL.concat(BASICS.slice(0, 5)), op2: ALL.concat(BASICS.slice(0, 5)) }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
// put these cards (by name, from anywhere but the battlefield) on top of the seat's library, first named on top
const top = (H, seat, names) => { const L = H.G(seat).you.library; for (const n of names.slice().reverse()) { const o = H.find(seat + ':' + n); const g = H.G(seat); for (const z of ['library', 'hand', 'graveyard', 'exile']) { const i = g.you[z].indexOf(o); if (i >= 0) g.you[z].splice(i, 1); } o.zone = 'library'; L.unshift(o); } };

// ---- reveal until, the revealed cards left to the sentences after ----
person('Curse of Unbinding on op: at op\'s upkeep op reveals until a creature; that creature onto MY battlefield, the rest into op\'s graveyard', (H, L) => {
  H.cast('me:Curse of Unbinding', { aim: 'player:op' });
  check(L + ': curse attached to op', !!H.G('me').bf.find(o => o.def.name === 'Curse of Unbinding'), H.bf('me'));
  top(H, 'op', ['Island', 'Forest', 'Hill Giant', 'Memnite']); top(H, 'me', ['Savannah Lions']); top(H, 'op2', ['Hill Giant']);
  H.turn('op', {});
  check(L + ': Hill Giant on my battlefield', H.G('me').bf.some(o => o.def.name === 'Hill Giant'), H.bf('me'));
  check(L + ': not on op\'s', !H.G('op').bf.some(o => o.def.name === 'Hill Giant'), H.bf('op'));
  check(L + ': Island and Forest into op\'s graveyard', ['Island', 'Forest'].every(n => H.z('op', 'graveyard').includes(n)), H.z('op', 'graveyard'));
  check(L + ': Memnite not revealed away (op drew it), nothing of op2 or mine moved', H.z('op', 'hand').includes('Memnite') && !H.z('op', 'graveyard').includes('Memnite') && !H.z('op2', 'graveyard').length && !H.z('me', 'graveyard').length, [H.z('op2', 'graveyard'), H.z('me', 'graveyard')]);
  noGap(H, L);
});
person('Trepanation Blade: my creature attacks op2: op2 reveals until a land, +1/+0 per card, those cards into op2\'s graveyard', (H, L) => {
  const lions = H.put('me:Savannah Lions'); H.put('me:Trepanation Blade', 'battlefield', { attachTo: lions });
  top(H, 'op2', ['Hill Giant', 'Memnite', 'Forest', 'Island']); top(H, 'op', ['Hill Giant']);
  H.turn('me', { attack: [['me:Savannah Lions', 'op2']] });
  check(L + ': Hill Giant, Memnite, Forest into op2\'s graveyard', ['Hill Giant', 'Memnite', 'Forest'].every(n => H.z('op2', 'graveyard').includes(n)), H.z('op2', 'graveyard'));
  check(L + ': Island still op2\'s top card', H.z('op2', 'library')[0] === 'Island', H.z('op2', 'library').slice(0, 2));
  check(L + ': op untouched', !H.z('op', 'graveyard').length && H.z('op', 'library')[0] === 'Hill Giant', H.z('op', 'graveyard'));
  check(L + ': op2 took 5 combat damage (2 + 3 cards revealed), op none', H.G('op2').you.life === 35 && H.G('op').you.life === 40, H.life());
  noGap(H, L);
});

person('Reality Scramble on my Hill Giant: reveal until a creature (shares a type), it enters, the rest under it', (H, L) => {
  H.put('me:Hill Giant'); top(H, 'me', ['Island', 'Sol Ring', 'Memnite', 'Forest']);
  H.cast('me:Reality Scramble', { aim: 'me:Hill Giant' });
  check(L + ': Memnite (artifact creature) entered', H.bf('me').includes('Memnite'), H.bf('me'));
  check(L + ': Sol Ring (artifact, no creature) not', !H.bf('me').includes('Sol Ring'), H.bf('me'));
  const lib = H.z('me', 'library');
  check(L + ': Hill Giant, then Island and Sol Ring, at the bottom', lib.slice(-3).includes('Island') && lib.slice(-3).includes('Sol Ring') && lib[lib.length - 3] === 'Hill Giant', lib.slice(-4));
  check(L + ': Forest stays on top', lib[0] === 'Forest', lib.slice(0, 2));
  noGap(H, L);
});
person('Reality Scramble on my Sol Ring: the first artifact (Memnite, an artifact creature) after a land and a creature', (H, L) => {
  H.put('me:Sol Ring'); top(H, 'me', ['Island', 'Hill Giant', 'Memnite', 'Forest']);
  H.cast('me:Reality Scramble', { aim: 'me:Sol Ring' });
  check(L + ': Memnite entered, Hill Giant did not', H.bf('me').includes('Memnite') && !H.bf('me').includes('Hill Giant'), H.bf('me'));
  noGap(H, L);
});
person('Angelic Aberration: sacrifice any number of base power or toughness 1 or less; that many 4/4 Angels', (H, L) => {
  H.put('me:Memnite'); H.put('me:Savannah Lions'); H.put('me:Hill Giant'); H.put('op:Llanowar Elves');
  H.ans.sacrifice = ['Memnite', 'Savannah Lions'];
  H.cast('me:Angelic Aberration');
  const q = H.asked.find(x => /^sacrifice: Angelic Aberration/.test(x)) || '';
  check(L + ': offered Memnite (1/1) and Savannah Lions (2/1), not Hill Giant (3/3) nor op\'s Elves', /Memnite/.test(q) && /Savannah Lions/.test(q) && !/Hill Giant|Llanowar/.test(q), q);
  check(L + ': both sacrificed', ['Memnite', 'Savannah Lions'].every(n => H.z('me', 'graveyard').includes(n)), H.z('me', 'graveyard'));
  check(L + ': two Eldrazi Angels', H.bf('me').filter(n => n === 'Eldrazi Angel').length === 2, H.bf('me'));
  check(L + ': op\'s Elves stay', H.bf('op').includes('Llanowar Elves'), H.bf('op'));
  noGap(H, L);
});
person('Angelic Aberration: a 1/1 pumped to 3/3 still has base 1 (any number: one chosen)', (H, L) => {
  H.put('me:Memnite'); H.put('me:Hill Giant');
  const m = H.ref('me:Memnite').o; H.G('me').addMod(m, { p: 2, t: 2, until: 'eot', by: H.G('me') });
  H.ans.sacrifice = ['Memnite'];
  H.cast('me:Angelic Aberration');
  check(L + ': Memnite sacrificed, one Angel', H.z('me', 'graveyard').includes('Memnite') && H.bf('me').filter(n => n === 'Eldrazi Angel').length === 1, [H.z('me', 'graveyard'), H.bf('me')]);
  noGap(H, L);
});

const toZone = (H, seat, zone, names) => { const g = H.G(seat); for (const n of names) { const o = H.find(seat + ':' + n); for (const z of ['library', 'hand', 'graveyard', 'exile']) { const i = g.you[z].indexOf(o); if (i >= 0) g.you[z].splice(i, 1); } o.zone = zone; g.you[zone].push(o); } };
person('Wheel and Deal: I target op only: op discards its hand and draws seven, op2 keeps its hand, I draw one', (H, L) => {
  for (const s of S) H.G(s).you.hand.splice(0);
  toZone(H, 'op', 'hand', ['Memnite', 'Sol Ring']); toZone(H, 'op2', 'hand', ['Memnite']); toZone(H, 'me', 'hand', ['Wheel and Deal']);
  H.ans.targets = ['player:' + H.G('op').seat];
  H.cast('me:Wheel and Deal');
  check(L + ': asked once for the players', H.asked.filter(x => /choose\/targets: Wheel and Deal/.test(x)).length === 1, H.asked);
  check(L + ': op discarded Memnite and Sol Ring', ['Memnite', 'Sol Ring'].every(n => H.z('op', 'graveyard').includes(n)), H.z('op', 'graveyard'));
  check(L + ': op drew seven', H.z('op', 'hand').length === 7, H.z('op', 'hand'));
  check(L + ': op2 untouched', H.z('op2', 'hand').join() === 'Memnite' && !H.z('op2', 'graveyard').length, [H.z('op2', 'hand'), H.z('op2', 'graveyard')]);
  check(L + ': I drew one', H.z('me', 'hand').length === 1, H.z('me', 'hand'));
  noGap(H, L);
});
person('Wheel and Deal: both opponents targeted: each discards and draws seven', (H, L) => {
  for (const s of S) H.G(s).you.hand.splice(0);
  toZone(H, 'op', 'hand', ['Memnite', 'Sol Ring']); toZone(H, 'op2', 'hand', ['Memnite']); toZone(H, 'me', 'hand', ['Wheel and Deal']);
  H.ans.targets = ['player:' + H.G('op').seat, 'player:' + H.G('op2').seat];
  H.cast('me:Wheel and Deal');
  check(L + ': op and op2 seven cards each, their old cards in the graveyard', H.z('op', 'hand').length === 7 && H.z('op2', 'hand').length === 7 && H.z('op2', 'graveyard').includes('Memnite') && H.z('op', 'graveyard').length === 2, [H.z('op', 'graveyard'), H.z('op2', 'graveyard')]);
  noGap(H, L);
});
person('Loamcrafter Faun: discard two lands, return up to two nonland permanent cards', (H, L) => {
  toZone(H, 'me', 'hand', ['Loamcrafter Faun', 'Island', 'Forest', 'Memnite']); toZone(H, 'me', 'graveyard', ['Sol Ring', 'Hill Giant', 'Savannah Lions', 'Mountain']);
  H.ans.discard = ['Island', 'Forest']; H.ans.cards = ['Sol Ring', 'Hill Giant'];
  H.cast('me:Loamcrafter Faun');
  const q = H.asked.find(x => /^discard: Loamcrafter Faun/.test(x)) || '';
  check(L + ': only land cards offered to discard', /Island/.test(q) && /Forest/.test(q) && !/Memnite/.test(q), q);
  const r = H.asked.find(x => /^cards: Loamcrafter Faun/.test(x)) || '';
  check(L + ': up to 2, nonland permanents only', /up to 2/.test(r) && !/Mountain/.test(r), r);
  check(L + ': Sol Ring and Hill Giant back in hand', ['Sol Ring', 'Hill Giant'].every(n => H.z('me', 'hand').includes(n)) && H.z('me', 'graveyard').includes('Savannah Lions'), [H.z('me', 'hand'), H.z('me', 'graveyard')]);
  noGap(H, L);
});
person('Loamcrafter Faun: discard none: nothing returns', (H, L) => {
  toZone(H, 'me', 'hand', ['Loamcrafter Faun', 'Island']); toZone(H, 'me', 'graveyard', ['Sol Ring']);
  H.ans.discard = [];
  H.cast('me:Loamcrafter Faun');
  check(L + ': Island kept, Sol Ring stays', H.z('me', 'hand').includes('Island') && H.z('me', 'graveyard').includes('Sol Ring'), [H.z('me', 'hand'), H.z('me', 'graveyard')]);
  noGap(H, L);
});

function ai(label, fn) {
  for (const a of S) {
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
ai('Angelic Aberration (AI): never a creature with base power and toughness above 1; one Angel per creature sacrificed', (H, a, L) => {
  H.put(a + ':Memnite'); H.put(a + ':Hill Giant');
  H.cast(a + ':Angelic Aberration');
  const sac = H.z(a, 'graveyard').filter(n => n === 'Memnite' || n === 'Hill Giant');
  check(L + ': Hill Giant kept', H.bf(a).includes('Hill Giant'), H.bf(a));
  check(L + ': Angels = creatures sacrificed', H.bf(a).filter(n => n === 'Eldrazi Angel').length === sac.length, [sac, H.bf(a)]);
  noGap(H, L);
});

person('Yavimaya Dryad: I target op2: the Forest enters tapped under op2\'s control, nobody else\'s', (H, L) => {
  H.ans.target_player = 'op2';
  H.cast('me:Yavimaya Dryad');
  check(L + ': op2 controls a tapped Forest', H.bf('op2').includes('Forest(T)'), H.bf('op2'));
  check(L + ': not me, not op', !H.bf('me').some(n => /^Forest/.test(n)) && !H.bf('op').some(n => /^Forest/.test(n)), [H.bf('me'), H.bf('op')]);
});
person('Phytotitan dies on my turn: not back at op\'s upkeep, back tapped at my next upkeep', (H, L) => {
  H.put('me:Phytotitan'); H.G('me').move(H.ref('me:Phytotitan').o, 'graveyard'); H.settle();
  H.turn('op', {});
  check(L + ': still in my graveyard after op\'s turn', H.z('me', 'graveyard').includes('Phytotitan'), H.z('me', 'graveyard'));
  H.turn('me', {});
  check(L + ': back on my battlefield, tapped at upkeep (untap step passed)', H.bf('me').includes('Phytotitan(T)'), H.bf('me'));
  noGap(H, L);
});
person('Mishra\'s Command X=2, modes discard/draw (target me) + 2 damage to op\'s Hill Giant', (H, L) => {
  H.G('me').you.hand.splice(0); toZone(H, 'me', 'hand', ["Mishra's Command", 'Sol Ring', 'Island', 'Memnite']); H.put('op:Hill Giant');
  H.ans.target_player = 'me'; H.ans.discard = ['Sol Ring', 'Island'];
  H.cast("me:Mishra's Command", { modes: [0, 1], x: 2, aim: 'op:Hill Giant' });
  check(L + ': asked up to 2', H.asked.some(x => /discard up to 2 cards/.test(x)), H.asked);
  check(L + ': discarded two, drew two', H.z('me', 'graveyard').includes('Sol Ring') && H.z('me', 'graveyard').includes('Island') && H.z('me', 'hand').length === 3, [H.z('me', 'hand'), H.z('me', 'graveyard')]);
  check(L + ': Hill Giant took 2', H.ref('op:Hill Giant').o && H.ref('op:Hill Giant').o.damage === 2, H.bf('op'));
  check(L + ': op and op2 hands untouched', !H.z('op', 'graveyard').length && !H.z('op2', 'graveyard').length);
  noGap(H, L);
});
person('Hoarding Dragon: the artifact it exiled goes to my hand when it dies', (H, L) => {
  H.ans.search = ['Darksteel Ingot'];
  H.cast('me:Hoarding Dragon');
  check(L + ': Darksteel Ingot exiled', H.z('me', 'exile').includes('Darksteel Ingot'), H.z('me', 'exile'));
  H.G('me').move(H.ref('me:Hoarding Dragon').o, 'graveyard'); H.settle();
  check(L + ': Ingot in my hand', H.z('me', 'hand').includes('Darksteel Ingot') && !H.z('me', 'exile').includes('Darksteel Ingot'), H.z('me', 'hand'));
  noGap(H, L);
});
person('Hoarding Dragon: decline: the card stays exiled', (H, L) => {
  H.ans.search = ['Darksteel Ingot']; H.cast('me:Hoarding Dragon');
  H.ans.may = false;
  H.G('me').move(H.ref('me:Hoarding Dragon').o, 'graveyard'); H.settle();
  check(L + ': Ingot still exiled', H.z('me', 'exile').includes('Darksteel Ingot'), H.z('me', 'exile'));
});
person('Compost: a black card into an opponent\'s graveyard: I may draw; a colorless one does not; my own black card does not', (H, L) => {
  H.put('me:Compost'); H.put('me:Memnite'); H.put('op:Memnite');
  const h0 = H.z('me', 'hand').length;
  H.cast('op:Doom Blade', { aim: 'me:Memnite' });
  check(L + ': op\'s Doom Blade: I drew one', H.z('me', 'hand').length === h0 + 1, H.z('me', 'hand').length - h0);
  const h1 = H.z('me', 'hand').length, a1 = H.asked.length;
  H.cast('me:Doom Blade', { aim: 'op:Memnite' });
  check(L + ': my own Doom Blade and op\'s colorless Memnite: no draw', H.z('me', 'hand').length === h1 && !H.asked.slice(a1).some(x => /may_draw/.test(x)), H.asked.slice(a1));
  noGap(H, L);
});

console.log(`sim-part-t219: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
