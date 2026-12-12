#!/usr/bin/env node
'use strict';
// Part test T45 (12 Dec: top-5000 tails): rows played on the three-seat table of scripts/sim-seat-harness.js (person's seat
// `me`, or every seat an AI with ai: true). Real cards; card rows + IR in scripts/fixtures/parts/t45-cards.json. Each block
// names the part and the reader that reads it.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t45-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const obj = (H, s) => H.ref(s).o;

// ── Sphere of Safety: "{X} for each of those creatures, where X is the number of enchantments you control" ─────────────
console.log('attack tax X: read/restriction.js attack_tax xCount (Table#attackTax / taxX, counted on the Sphere\'s side)');
row('Sphere of Safety: two enchantments make the tax {2} per attacker; the AI pays it from two Forests', () => {
  const H = mk({ me: [], op: ['Hill Giant', 'Forest', 'Forest'], op2: ['Sphere of Safety', 'Glorious Anthem'] }, { ai: true, cards });
  H.put('op2:Sphere of Safety'); H.put('op2:Glorious Anthem'); H.put('op:Hill Giant');
  const fs = [H.put('op:Forest'), H.put('op:Forest')];
  check('Sphere of Safety: X = 2 (two enchantments the Sphere\'s controller controls)', H.t.attackTax(H.G('op'), H.G('op2')) === 2, H.t.attackTax(H.G('op'), H.G('op2')));
  const l2 = H.G('op2').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  check('Sphere of Safety: both Forests were tapped to pay', fs.every(f => f.tapped), fs.map(f => f.tapped));
  check('Sphere of Safety: the attack went through: the Sphere\'s controller lost 3', H.G('op2').you.life === l2 - 3, H.life());
  check('Sphere of Safety: no gaps', H.skips().length === 0, H.skips());
});
row('Sphere of Safety: one Forest cannot pay {2}: the creature stays home', () => {
  const H = mk({ me: [], op: ['Hill Giant', 'Forest'], op2: ['Sphere of Safety', 'Glorious Anthem'] }, { ai: true, cards });
  H.put('op2:Sphere of Safety'); H.put('op2:Glorious Anthem'); H.put('op:Hill Giant'); H.put('op:Forest');
  const l2 = H.G('op2').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  check('Sphere of Safety: no damage to the Sphere\'s controller', H.G('op2').you.life === l2, H.life());
});
row('Sphere of Safety: WHO: attacking the third seat costs nothing; the Sphere\'s owner\'s own creatures are not taxed', () => {
  const H = mk({ me: [], op: ['Hill Giant'], op2: ['Sphere of Safety', 'Llanowar Elves'] }, { ai: true, cards });
  H.put('op2:Sphere of Safety'); H.put('op:Hill Giant'); H.put('op2:Llanowar Elves');
  check('Sphere of Safety: tax on the person\'s seat is 0', H.t.attackTax(H.G('op'), H.G('me')) === 0, H.t.attackTax(H.G('op'), H.G('me')));
  check('Sphere of Safety: its controller attacking pays nothing', H.t.attackTax(H.G('op2'), H.G('op')) === 0, H.t.attackTax(H.G('op2'), H.G('op')));
  check('Sphere of Safety: one enchantment, tax 1 against its controller', H.t.attackTax(H.G('op'), H.G('op2')) === 1);
  const l0 = H.G('me').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('Sphere of Safety: the person\'s seat lost 3 (attack to another player untaxed)', H.G('me').you.life === l0 - 3, H.life());
});

// ── Thran Portal: "Mana abilities of this land cost an additional 1 life to activate" ───────────────────────────────────
console.log('self mana-ability life: read/cost.js cost_increase scope self_mana (Game#sources manaLifeOf)');
row('Thran Portal: tapped for its chosen type\'s mana, its controller pays 1 life', () => {
  const H = mk({ me: [], op: ['Thran Portal', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const p = H.put('op:Thran Portal'); p.tapped = false; H.G('op').dirty();
  const l = H.G('op').you.life;
  H.cast('op:Llanowar Elves', { noMana: true });
  check('Thran Portal: Llanowar Elves was cast with the Portal\'s mana', !!obj(H, 'op:Llanowar Elves') && p.tapped, H.bf('op'));
  check('Thran Portal: exactly 1 life paid', H.G('op').you.life === l - 1, H.life());
  check('Thran Portal: no gaps', H.skips().length === 0, H.skips());
});
row('Thran Portal: WHO: another player\'s Forest costs no life, and the Portal\'s controller loses none from it', () => {
  const H = mk({ me: [], op: ['Thran Portal'], op2: ['Forest', 'Llanowar Elves'] }, { ai: true, cards });
  const p = H.put('op:Thran Portal'); p.tapped = false; H.put('op2:Forest');
  const l1 = H.G('op').you.life, l2 = H.G('op2').you.life;
  H.cast('op2:Llanowar Elves', { noMana: true });
  check('Thran Portal: the other seat cast Elves from its Forest for free', !!obj(H, 'op2:Llanowar Elves') && H.G('op2').you.life === l2, H.life());
  check('Thran Portal: its controller lost nothing', H.G('op').you.life === l1, H.life());
});
row('Thran Portal: a seat without the life to spare (13 or less) does not use it (119.4 gate kept as for other life mana)', () => {
  const H = mk({ me: [], op: ['Thran Portal', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const p = H.put('op:Thran Portal'); p.tapped = false; H.G('op').you.life = 13; H.G('op').dirty();
  const r = H.cast('op:Llanowar Elves', { noMana: true });
  check('Thran Portal: not offered at 13 life', r === null && H.G('op').you.life === 13, [r && r.zone, H.life()]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
