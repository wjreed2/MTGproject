#!/usr/bin/env node
'use strict';
// Part test T230 (rank <= 10000: grant / copy wordings of shard T230), each a general rule:
//  - read/grant_keyword.js: "enter as a copy of …, except it has changeling" is the copy's exception (effects.js exceptDef makes
//    the copy every creature type, 702.73a); "You may cast A spells and B spells as though they had flash": the list is the
//    subject (rd.ownQual, Game#flashOk spellTypes).
//  - read/keyword.js: an activated "Regenerate this creature" filed as grant_keyword is read before the grant reader runs.
//  - read/grant_ability.js: a bare "It connives." after a grant in the same ability is the draw part's connive.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t230-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// -- Omni-Changeling: "You may have this creature enter as a copy of any creature on the battlefield, except it has changeling." --
row('Omni-Changeling: enters as a copy of d\'s Shivan Dragon and is every creature type', (H, a, d, e, L) => {
  H.put(d + ':Shivan Dragon');
  const oc = H.put(a + ':Omni-Changeling');
  check(L + ': it is a copy of the Dragon', oc.def.name === 'Shivan Dragon' && H.pt(a + ':Shivan Dragon') === '5/5', [oc.def.name]);
  check(L + ': it has changeling (Goblin, Elf, Dragon)', !!oc.def.changeling && ['goblin', 'elf', 'dragon'].every(t => (oc.def.subLc || []).includes(t)), oc.def.subLc && oc.def.subLc.length);
  const sd = H.G(d).bf.find(o => o.def.name === 'Shivan Dragon');
  check(L + ': d\'s original Dragon is no changeling', !sd.def.changeling && !(sd.def.subLc || []).includes('goblin'));
  check(L + ': e has nothing', H.G(e).bf.length === 0);
  noGap(H, L);
});

// -- Dimir House Guard: "Sacrifice a creature: Regenerate this creature." --
row('Dimir House Guard: sacrificing a creature gives it a regeneration shield that saves it from lethal damage this turn', (H, a, d, e, L) => {
  const g = H.put(a + ':Dimir House Guard'); H.put(a + ':Llanowar Elves');
  check(L + ': no shield before', !H.G(a).regenShield(g));
  const r = H.activate(a + ':Dimir House Guard', 0, { keepTurn: true });   // (in me's turn: an instant-speed activation, the shield lasts this turn)
  check(L + ': activated', r === true, r);
  check(L + ': the Elves were sacrificed', H.z(a, 'graveyard').includes('Llanowar Elves'), H.z(a, 'graveyard'));
  check(L + ': shield up', H.G(a).regenShield(g));
  g.damage = 9; H.settle();
  check(L + ': regenerated, still on the battlefield and tapped', H.G(a).bf.includes(g) && g.tapped, H.bf(a));
  check(L + ': d and e untouched', H.G(d).bf.length === 0 && H.G(e).bf.length === 0);
  noGap(H, L);
});

// -- Doctor Doom: "At the beginning of combat on your turn, target Villain you control gains menace until end of turn. It connives." --
row('Doctor Doom: at a\'s beginning of combat, Doom gains menace and connives (draws one, discards one)', (H, a, d, e, L) => {
  H.put(a + ':Doctor Doom, King of Latveria');
  H.put(a + ':Hill Giant', 'hand');
  H.turn(a, {}); const seen = H.log(/connives/);
  check(L + ': Doom connived', seen.some(x => /Doctor Doom/.test(x)), seen);
  check(L + ': a discarded a card', H.z(a, 'graveyard').length === 1, H.z(a, 'graveyard'));
  const dm = H.G(a).bf.find(o => /Doctor Doom/.test(o.def.name));
  const nonland = H.G(a).you.graveyard.some(o => !o.def.isLand);
  check(L + ': +1/+1 counter only when a nonland was discarded', (dm.counters && dm.counters['+1/+1'] || 0) === (nonland ? 1 : 0), [dm.counters, H.z(a, 'graveyard')]);
  check(L + ': no other seat connived', !H.log(/connives/).some(x => !/Doctor Doom/.test(x)));
  noGap(H, L);
});

// -- Whirlwing Stormbrood: "You may cast sorcery spells and Dragon spells as though they had flash." --
row('Whirlwing Stormbrood: a may cast a sorcery or a Dragon at instant speed, not a Giant; d may not', (H, a, d, e, L) => {
  H.put(a + ':Whirlwing Stormbrood // Dynamic Soar');
  const A = H.G(a), D = H.G(d);
  check(L + ': sorcery', A.flashOk(H.def('Rampant Growth')) === true);
  check(L + ': Dragon', A.flashOk(H.def('Shivan Dragon')) === true);
  check(L + ': not a non-Dragon creature', !A.flashOk(H.def('Hill Giant')));
  check(L + ': d gets nothing', !D.flashOk(H.def('Rampant Growth')) && !D.flashOk(H.def('Shivan Dragon')));
  noGap(H, L);
});

console.log(`sim-part-t230: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
