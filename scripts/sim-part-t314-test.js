#!/usr/bin/env node
'use strict';
// Part test T314 (14 Dec, words:attach in real users' decks): rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows + IR in scripts/fixtures/parts/t314-cards.json.
//   all on bf     "attach all Equipment on the battlefield to it" (read/attach.js any_to all + wAny): every seat's Equipment
//                 moves onto the creature, control does not change (701.3; Vulshok Battlemaster)
//   self to yours "attach this Aura to a creature you control" (made_to_yours wearer 'self'): the Aura itself, onto a creature
//                 of its controller's chosen as it resolves; "If you do" follows (Breath of Fury)
//   that to made  "… create a … token and attach that Equipment to it" (host wearer 'picked'): the Equipment the spell
//                 targeted and took, onto the token it made (Grip of Phyresis)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t314-cards.json')).cards;
const RAT = require('../engine2/sim/read/attach');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const atOf = d => { const out = []; const walk = (es, a) => { for (const e of es || []) { if (!e) continue; if (e.op === 'attach') out.push(RAT.of(e, { rec: { a }, src: { def: d } })); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a); } }; for (const a of d.abilities || []) walk(a.effects, a); return out; };
const on = (H, s) => { const o = H.ref(s).o; return o && o.attachedTo ? o.attachedTo.def.name + '@' + ['me', 'op', 'op2'].find(x => H.G(x) === (o.attachedTo.home || H.G(x)) && H.G(x).bf.includes(o.attachedTo)) : null; };

console.log('the readers');
row('readers', () => {
  const H = mk({ me: ['Vulshok Battlemaster', 'Breath of Fury', 'Grip of Phyresis'] }, { ai: true, cards });
  const forms = { 'Vulshok Battlemaster': 'any_to', 'Breath of Fury': 'made_to_yours', 'Grip of Phyresis': 'host' };
  for (const n of Object.keys(forms)) { const rs = atOf(H.def(n)); check(`${n}: attach read as ${forms[n]}`, rs.length && rs.every(r => !r.unread) && rs.some(r => r.form === forms[n]), rs); }
});

console.log('Vulshok Battlemaster: all Equipment on the battlefield');
for (const seat of ['me', 'op']) row('Battlemaster on ' + seat, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['Vulshok Battlemaster', 'Bonesplitter', 'Hill Giant'], [other]: ['Short Sword', 'Hill Giant'], op2: ['Bonesplitter'] }, { ai: seat !== 'me', cards });
  H.put(seat + ':Hill Giant'); const b = H.put(seat + ':Bonesplitter'); b.attachedTo = H.ref(seat + ':Hill Giant').o;
  H.put(other + ':Hill Giant'); const s = H.put(other + ':Short Sword'); s.attachedTo = H.ref(other + ':Hill Giant').o;
  H.put('op2:Bonesplitter');
  for (const x of ['me', 'op', 'op2']) H.G(x).dirty();
  H.cast(seat + ':Vulshok Battlemaster');
  check('Battlemaster 2/2 + Bonesplitter x2 + Short Sword = 7/3', H.pt(seat + ':Vulshok Battlemaster') === '7/3', H.pt(seat + ':Vulshok Battlemaster'));
  check('WHO: the other Hill Giants lost their Equipment', H.pt(seat + ':Hill Giant') === '3/3' && H.pt(other + ':Hill Giant') === '3/3', [H.pt(seat + ':Hill Giant'), H.pt(other + ':Hill Giant')]);
  check('WHO: control unchanged (Short Sword still ' + other + "'s, op2's Bonesplitter op2's)", H.bf(other).includes('Short Sword') && H.bf('op2').includes('Bonesplitter') && !H.bf(seat).includes('Short Sword'), [H.bf(seat), H.bf(other), H.bf('op2')]);
  check('every Equipment on it', ['Short Sword', 'Bonesplitter'].every(n => H.ref(other === 'op' && n === 'Short Sword' ? 'op:' + n : (n === 'Short Sword' ? other : seat) + ':' + n).o.attachedTo === H.ref(seat + ':Vulshok Battlemaster').o) && H.ref('op2:Bonesplitter').o.attachedTo === H.ref(seat + ':Vulshok Battlemaster').o);
  check('no gap', !H.skips().length, H.skips());
});

console.log('Breath of Fury: this Aura onto a creature you control');
row('Breath of Fury', () => {
  const H = mk({ me: ['Breath of Fury', 'Hill Giant x2', 'Grizzly Bears'], op: ['Hill Giant'], op2: [] }, { cards });
  const g1 = H.put('me:Hill Giant'), g2 = H.put('me:Hill Giant'); H.put('op:Hill Giant');
  H.cast('me:Breath of Fury', { aim: g1 });
  check('on the first Hill Giant', H.ref('me:Breath of Fury').o.attachedTo === g1);
  g2.tapped = true; H.G('me').dirty();
  H.turn('me', { attack: [['me:Hill Giant#1', 'op']] });
  const bf = H.ref('me:Breath of Fury').o;
  check('the enchanted creature sacrificed', H.z('me', 'graveyard').includes('Hill Giant') && g1.zone !== 'battlefield', H.z('me', 'graveyard'));
  check('WHO: the Aura moved onto the other Hill Giant of its controller', !!bf && bf.attachedTo === g2, bf && bf.attachedTo && bf.attachedTo.def.name);
  check('WHO: not onto the opponent\'s creature', !H.G('op').bf.some(o => bf && bf.attachedTo === o));
  check('the person was asked which creature', H.asked.some(x => /^attach\b|creature you control/i.test(x) && /Hill Giant/.test(x)), H.asked);
  check('if you do: an additional combat phase', H.log(/additional combat/).length > 0, H.log(/combat/));
  check('op took 3 damage', H.G('op').you.life === 37, H.life());
  check('no gap', !H.skips().length, H.skips());
});
row('Breath of Fury, no other creature', () => {
  const H = mk({ me: ['Breath of Fury', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { cards });
  const g1 = H.put('me:Hill Giant'); H.put('op:Hill Giant');
  H.cast('me:Breath of Fury', { aim: g1 });
  H.turn('me', { attack: [['me:Hill Giant#1', 'op']] });
  check('nowhere to go: the Aura goes to the graveyard (704.5m)', H.z('me', 'graveyard').includes('Breath of Fury'), [H.z('me', 'graveyard'), H.bf('me')]);
  check('WHO: not onto the opponent\'s creature', !H.bf('op').includes('Breath of Fury'));
  check('if you do: no additional combat', !H.log(/additional combat/).length, H.log(/combat/));
});

console.log('Grip of Phyresis: that Equipment onto the Germ');
for (const seat of ['me', 'op']) row('Grip on ' + seat, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['Grip of Phyresis'], [other]: ['Short Sword', 'Hill Giant'], op2: ['Bonesplitter'] }, { ai: seat !== 'me', cards });
  H.put(other + ':Hill Giant'); const s = H.put(other + ':Short Sword'); s.attachedTo = H.ref(other + ':Hill Giant').o; H.put('op2:Bonesplitter');
  H.G(other).dirty();
  H.cast(seat + ':Grip of Phyresis', { aim: other + ':Short Sword' });
  check('WHO: the caster controls Short Sword and the Germ', H.bf(seat).includes('Short Sword') && H.bf(seat).includes('Phyrexian Germ') && !H.bf(other).includes('Short Sword'), [H.bf(seat), H.bf(other)]);
  check('the Germ wears it: 1/1', H.pt(seat + ':Phyrexian Germ') === '1/1', H.pt(seat + ':Phyrexian Germ'));
  check("the old host lost it", H.pt(other + ':Hill Giant') === '3/3', H.pt(other + ':Hill Giant'));
  check("WHO: op2's Bonesplitter untouched", H.bf('op2').includes('Bonesplitter') && !H.ref('op2:Bonesplitter').o.attachedTo);
  check('no gap', !H.skips().length, H.skips());
});
row('Grip of Phyresis, 0-toughness Equipment', () => {
  const H = mk({ me: ['Grip of Phyresis'], op: ['Bonesplitter'], op2: [] }, { cards });
  H.put('op:Bonesplitter');
  H.cast('me:Grip of Phyresis', { aim: 'op:Bonesplitter' });
  check('Bonesplitter taken, the 2/0 Germ dies', H.bf('me').includes('Bonesplitter') && !H.bf('me').includes('Phyrexian Germ'), H.bf('me'));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
