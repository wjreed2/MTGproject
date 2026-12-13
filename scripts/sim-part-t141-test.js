#!/usr/bin/env node
'use strict';
// Part test T141: words:play_from_zone shapes, three seats (me, op, op2; scripts/sim-seat-harness.js).
// (1) "If a spell or ability an opponent controls causes you to discard this card, put it onto the battlefield instead" filed as
// a replacement's play_from_zone (Obstinate Baloth, Loxodon Smiter, Dodecapod): Game#discard does it from the card's own line.
// (2) "If an opponent controls a <land> and you control a <land>, you may cast this spell without paying its mana cost" filed as
// a static play_from_zone beside the card's free_condition alternative (the Legates): Game#castable 'free_condition'.
// (3) "Put all <kind> [and <kind>] cards revealed this way into your hand" after "Reveal the top N cards of your library"
// (Beast Hunt, Lair Delve): the revealed cards of those kinds go to the hand, the rest where the next sentence says.
// Card rows + IR: scripts/fixtures/parts/t141-cards.json (no DB).
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t141-cards.json').cards;
console.info = () => {};
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
let passed = 0, failed = 0;
const check = (label, cond, detail) => { if (cond) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log('  ✗ ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };
const fresh = () => mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
const inZone = (H, s, n, z) => H.G(s).you[z].some(x => x.def.name === n);
const onBf = (H, s, n) => H.G(s).bf.find(x => x.def.name === n);
const putHand = (H, s, n) => H.find(s + ':' + n, ['hand']) || H.put(s + ':' + n, 'hand');
const top = (H, s, names) => { const g = H.G(s); for (const n of names.slice().reverse()) { const o = H.find(s + ':' + n, ['library', 'hand', 'graveyard']); if (!o) throw new Error('no ' + n); const z = g.you[o.zone]; z.splice(z.indexOf(o), 1); o.zone = 'library'; g.you.library.unshift(o); } };

for (const a of S) {
  const d = NX[a], o2 = NX[d];
  console.log('seat ' + a);
  // (1) discard by an opponent's spell
  for (const [n, pt] of [['Obstinate Baloth', '4/4'], ['Loxodon Smiter', '4/4'], ['Dodecapod', '5/5']]) {
    let H = fresh();
    const g = H.G(a); g.you.hand.splice(0).forEach(x => g.move(x, 'library'));
    putHand(H, a, n); putHand(H, a, 'Hill Giant');
    H.cast(d + ':Mind Rot', { aim: 'player:' + a }); H.settle();
    const ob = onBf(H, a, n);
    check(n + ': ' + d + "'s Mind Rot makes " + a + ' discard it: it enters ' + a + "'s battlefield (" + pt + '), not the graveyard', !!ob && !inZone(H, a, n, 'graveyard') && H.pt(a + ':' + n) === pt && inZone(H, a, 'Hill Giant', 'graveyard'), [H.bf(a), H.pt(a + ':' + n)]);
    check(n + ': not on ' + d + "'s or " + o2 + "'s battlefield", !onBf(H, d, n) && !onBf(H, o2, n));
    H = fresh();
    { const g2 = H.G(a); g2.you.hand.splice(0).forEach(x => g2.move(x, 'library')); putHand(H, a, n); putHand(H, a, 'Hill Giant'); }
    H.cast(a + ':Mind Rot', { aim: 'player:' + a }); H.settle();
    check(n + ': ' + a + "'s own Mind Rot on themself: into the graveyard (only an opponent's)", inZone(H, a, n, 'graveyard') && !onBf(H, a, n));
  }
  // (2) the Legates
  for (const [n, oppL, myL] of [['Deepwood Legate', 'Forest', 'Swamp'], ['Kyren Legate', 'Plains', 'Mountain'], ['Rushwood Legate', 'Island', 'Forest']]) {
    let H = fresh(); H.t.active = H.G(a); H.G(a).you.pool.length = 0;
    const o = putHand(H, a, n);
    check(n + ': with no ' + oppL + ' at ' + d + ' it is not free for ' + a, !H.G(a).castable(o, 'free_condition'));
    H.put(a + ':' + myL); H.put(d + ':' + oppL);
    const info = H.G(a).castable(o, 'free_condition');
    check(n + ': ' + d + ' controls a ' + oppL + ' and ' + a + ' a ' + myL + ': cast for nothing, it resolves onto ' + a + "'s battlefield", !!info && (H.G(a).cast(o, info), H.settle(), !!onBf(H, a, n)) && H.G(a).you.pool.length === 0);
    H = fresh(); H.t.active = H.G(a); H.put(a + ':' + oppL); H.put(d + ':' + myL);
    check(n + ': the lands the other way round (' + a + ' has the ' + oppL + ') give no free cast', !H.G(a).castable(putHand(H, a, n), 'free_condition'));
    H = fresh(); H.t.active = H.G(d); H.put(d + ':' + myL); H.put(a + ':' + oppL);
    check(n + ': for ' + d + ' (its own ' + myL + ', ' + a + "'s " + oppL + ') it is free too; ' + o2 + ' has neither and it is not', !!H.G(d).castable(putHand(H, d, n), 'free_condition') && (H.t.active = H.G(o2), !H.G(o2).castable(putHand(H, o2, n), 'free_condition')));
  }
  // (3) Beast Hunt / Lair Delve
  { const H = fresh(); top(H, a, ['Hill Giant', 'Lightning Bolt', 'Loxodon Smiter']);
    const hb = H.G(a).you.hand.length;
    H.cast(a + ':Beast Hunt'); H.settle();
    check('Beast Hunt: Hill Giant and Loxodon Smiter (creatures) into ' + a + "'s hand, Lightning Bolt into the graveyard", inZone(H, a, 'Hill Giant', 'hand') && inZone(H, a, 'Loxodon Smiter', 'hand') && inZone(H, a, 'Lightning Bolt', 'graveyard') && H.G(a).you.hand.length === hb + 2, [H.G(a).you.hand.map(x => x.def.name), H.G(a).you.graveyard.map(x => x.def.name)]);
    check('Beast Hunt: ' + d + "'s and " + o2 + "'s hands and graveyards untouched", H.G(d).you.graveyard.length === 0 && H.G(o2).you.graveyard.length === 0); }
  { const H = fresh(); putHand(H, a, 'Lair Delve'); top(H, a, ['Forest', 'Lightning Bolt']);
    const lib = H.G(a).you.library.length;
    H.cast(a + ':Lair Delve'); H.settle();
    const g = H.G(a);
    check('Lair Delve: Forest (land) into ' + a + "'s hand, Lightning Bolt to the bottom of the library", g.you.hand.some(x => x.def.name === 'Forest') && g.you.library[g.you.library.length - 1].def.name === 'Lightning Bolt' && g.you.library.length === lib - 1, [g.you.library.slice(-2).map(x => x.def.name)]);
    check('Lair Delve: ' + d + ' and ' + o2 + ' lose no cards to the graveyard', H.G(d).you.graveyard.length === 0 && H.G(o2).you.graveyard.length === 0); }
  { const H = fresh(); top(H, a, ['Hill Giant', 'Forest', 'Swamp']);
    H.cast(a + ':Lair Delve'); H.settle();
    check('Lair Delve: a creature and a land both go to the hand (either kind)', inZone(H, a, 'Hill Giant', 'hand') && H.G(a).you.hand.filter(x => x.def.name === 'Forest').length >= 1); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
