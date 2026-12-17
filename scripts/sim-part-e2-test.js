#!/usr/bin/env node
'use strict';
// Part test e2 (16-17 Dec): top-20k cards whose one unread wording the e2 session reads, played on the three-seat table of
// scripts/sim-seat-harness.js. Card rows + IR in scripts/fixtures/parts/e2-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/e2-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

console.log('Vision, Spectral Synthezoid: once during each of your turns, a noncreature or Robot spell from your hand free');
row('Vision', () => {
  const H = mk({ me: ['Vision, Spectral Synthezoid', 'Hullcarver', 'Hill Giant', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Vision, Spectral Synthezoid');
  const g = H.G('me');
  for (const n of ['Hullcarver', 'Hill Giant', 'Divination']) H.put('me:' + n, 'hand');
  g.you.pool.length = 0;
  const free = () => g.castFromOptions().filter(c => c.info && c.info.mode === 'free').map(c => c.obj.def.name).sort();
  check('Robot and noncreature offered free; Hill Giant (a non-Robot creature) not', JSON.stringify(free()) === JSON.stringify(['Divination', 'Hullcarver']), free());
  const o = g.castFromOptions().find(c => c.info && c.info.mode === 'free' && c.obj.def.name === 'Hullcarver');
  if (o) { if (o.mark) o.mark(); g.cast(o.obj, o.info); H.settle(); }
  check('Hullcarver cast with no mana', H.bf('me').some(n => /^Hullcarver/.test(n)), H.bf('me'));
  check('once each turn: nothing more free this turn', !free().length, free());
  H.t.active = H.G('op'); g.phase = 'opp';
  check("not on another player's turn", !free().length, free());
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Quicksilver, Brash Blur: in the opening hand, begin the game with him on the battlefield');
row('Quicksilver', () => {
  const H = mk({ me: ['Quicksilver, Brash Blur'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const q = H.put('me:Quicksilver, Brash Blur', 'hand');
  check('read as an opening-hand line', !!(q.def.rdReps && q.def.rdReps.openingHand), q.def.rdReps);
  g.openingHandActions(true);
  check('on the battlefield before the first turn', q.zone === 'battlefield' && g.bf.includes(q), [q.zone, H.log(/Quicksilver/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Me, the Immortal: cast this card from your graveyard by discarding two cards in addition to its other costs; counters remain');
row('Me, the Immortal', () => {
  const H = mk({ me: ['Me, the Immortal', 'Gray Ogre', 'Hill Giant', 'Divination'], op: ['Murder'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const me = H.put('me:Me, the Immortal');
  me.counters = Object.assign({}, me.counters, { '+1/+1': 1 });
  H.cast('op:Murder', { aim: 'me:Me, the Immortal' });
  check('Murder: Me in the graveyard, its +1/+1 counter kept', me.zone === 'graveyard' && me.counters && me.counters['+1/+1'] === 1, [me.zone, me.counters]);
  check('not castable from the graveyard with fewer than two cards in hand', (() => { const was = H.t.active; H.t.active = g; g.you.pool.push(...'BBBRRRGGGWWW'.split('')); const r = g.castable(me, 'gyextra'); g.you.pool.length = 0; H.t.active = was; return !r; })());
  for (const n of ['Gray Ogre', 'Hill Giant']) H.put('me:' + n, 'hand');
  const ob = H.cast('me:Me, the Immortal', { mode: 'gyextra', from: 'graveyard' });
  check('cast from the graveyard: on the battlefield', !!ob && me.zone === 'battlefield', [me.zone, H.log(/Me, the Immortal|discard/i, 6)]);
  check('two cards discarded for it', H.z('me', 'hand').length === 0 && ['Gray Ogre', 'Hill Giant'].every(n => H.z('me', 'graveyard').includes(n)), [H.z('me', 'hand'), H.z('me', 'graveyard')]);
  check('its +1/+1 counter came back with it', H.ctr('me:Me, the Immortal') === 1, H.ctr('me:Me, the Immortal'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Federation Resupply: beam me up {3}{W} from the graveyard (return a creature you control), search for an Aura; then exiled');
row('Federation Resupply', () => {
  const H = mk({ me: ['Federation Resupply', 'Gray Ogre', 'Pacifism'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const fr = H.put('me:Federation Resupply', 'graveyard');
  const was = H.t.active; H.t.active = g; g.you.pool.push(...'WWWWWW'.split(''));
  check('not castable this way with no creature to return', !g.castable(fr, 'beam me up'));
  g.you.pool.length = 0; H.t.active = was;
  H.put('me:Gray Ogre');
  const ob = H.cast('me:Federation Resupply', { mode: 'beam me up', from: 'graveyard', pool: ['W', 'W', 'W', 'W'] });
  check('cast from the graveyard for {3}{W}', !!ob, H.log(/Federation|beam/i, 6));
  check('Gray Ogre returned to its owner\'s hand', H.z('me', 'hand').includes('Gray Ogre') && !H.bf('me').some(n => /^Gray Ogre/.test(n)), [H.z('me', 'hand'), H.bf('me')]);
  check('Pacifism (an Aura) found and put into the hand', H.z('me', 'hand').includes('Pacifism'), H.z('me', 'hand'));
  check('Federation Resupply exiled afterwards', fr.zone === 'exile', fr.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
