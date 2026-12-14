#!/usr/bin/env node
'use strict';
// Part test T287 (14 Dec, T284 coverage triage continued: statically verified cards whose activated ability was "never
// activatable" or whose trigger condition was "never true"), rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows + IR in scripts/fixtures/parts/t287-cards.json.
//   equip defined   read/keyword.js definedQuality: "Equip worthy {1} (A creature is worthy if it's a legendary non-Villain that's
//                   red and/or white.)" — a qualifier word that is not a creature type is the quality the card's reminder
//                   defines (before: 'worthy' was a subtype no creature has, the equip was never activatable); filter.js reads
//                   the attach target's word the same way
//   gained many     game.js _triggerCtx: "if you gained life this turn, distribute up to that many …" — "that many" is the life
//                   gained this turn (before: no amount, the counters were a gap)
//   class level     read/branch.js: "<if …>; Class level N" (the data's other order) is the Class level AND the condition
//                   (before: "; class level 3" was read into the control clause and the condition never held)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t287-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const MJ = 'Mjölnir, Hammer of Thor';

console.log('Mjölnir: Equip worthy goes on a legendary red/white non-Villain only');
row('Mjolnir', () => {
  const H = mk({ me: [MJ, 'Isamaru, Hound of Konda', 'Raging Goblin'], op: ['Thalia, Guardian of Thraben'], op2: [] }, { ai: true, cards });
  H.put('me:Mountain'); H.put('me:Raging Goblin'); const m = H.put('me:' + MJ); H.put('op:Thalia, Guardian of Thraben');
  const g = H.G('me'), rec = m.def.activated.find(r => /^equip/i.test(r.a.text));
  check('not activatable with only a nonlegendary red creature', !g.activatable(m, rec), null);
  H.put('me:Isamaru, Hound of Konda');
  check('activatable with a legendary white creature', !!g.activatable(m, rec), null);
  check('activated', H.activate('me:' + MJ, m.def.activated.indexOf(rec), { aim: 'me:Isamaru, Hound of Konda' }) === true, null);
  check('attached to Isamaru', m.attachedTo && m.attachedTo.def.name === 'Isamaru, Hound of Konda', m.attachedTo && m.attachedTo.def.name);
  check('WHO: the opponent\'s legendary white creature is not equipped', !(m.attachedTo && m.attachedTo.def.name === 'Thalia, Guardian of Thraben'), null);
  check('WHO: the other opponent is untouched', H.bf('op2').length === 0, H.bf('op2'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Lathiel: up to that many counters = life gained this turn');
row('Lathiel', () => {
  const H = mk({ me: ['Lathiel, the Bounteous Dawn', 'Soul Warden', 'Hill Giant', 'Ornithopter'], op: ['Ornithopter'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Lathiel, the Bounteous Dawn'); H.put('me:Soul Warden'); H.put('me:Hill Giant'); H.put('op2:Hill Giant');
  const l0 = H.G('me').you.life;
  H.turn('me', { main1: () => { H.put('op:Ornithopter'); H.put('me:Ornithopter'); } });
  const gained = H.G('me').you.life - l0;
  check('gained 2 this turn', gained === 2, gained);
  const mine = ['me:Hill Giant', 'me:Soul Warden', 'me:Ornithopter'].reduce((k, s) => k + H.ctr(s), 0);
  check('2 counters among other creatures', mine === 2, mine);
  check('Lathiel itself gets none', H.ctr('me:Lathiel, the Bounteous Dawn') === 0, H.ctr('me:Lathiel, the Bounteous Dawn'));
  check('WHO: opponents\' creatures get none (AI distributes to its own)', H.ctr('op:Ornithopter') === 0 && H.ctr('op2:Hill Giant') === 0, null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hunter\'s Talent level 3: end step draw only at level 3 with power 4+');
for (const lvl of [1, 3]) row('Hunter\'s Talent L' + lvl, () => {
  const H = mk({ me: ["Hunter's Talent", 'Craw Wurm'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const t = H.put("me:Hunter's Talent"); t.level = lvl; H.put('me:Craw Wurm'); H.put('op:Craw Wurm');
  const n = H.G('me').you.hand.length, o = H.G('op').you.hand.length, o2 = H.G('op2').you.hand.length;
  H.turn('me', {});
  const drew = H.G('me').you.hand.length - n;
  check('level ' + lvl + ': draws ' + (lvl === 3 ? 2 : 1) + ' (draw step' + (lvl === 3 ? ' + end step)' : ' only)'), drew === (lvl === 3 ? 2 : 1), drew);
  check('WHO: opponents draw nothing', H.G('op').you.hand.length === o && H.G('op2').you.hand.length === o2, null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
