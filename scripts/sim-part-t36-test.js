#!/usr/bin/env node
'use strict';
// Part test T36 (12 Dec: top-5000 cards): rows played on the three-seat table of scripts/sim-seat-harness.js (person's seat
// `me`, or every seat an AI with ai: true). Real cards; card rows + IR in scripts/fixtures/parts/t36-cards.json. Each block
// names the part and the reader that reads it.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t36-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const obj = (H, s) => H.ref(s).o;

// ── Rikku: "that creature can't be blocked by creatures your opponents control" = unblockable (509.1a) ─────────────────
console.log('can\'t be blocked by creatures your opponents control: read/restriction.js cant_be_blocked -> unblockable');
row('Rikku: a counter put on your creature makes it unblockable this turn (WHO: the opponent cannot block it)', () => {
  const H = mk({ me: ['Rikku, Resourceful Guardian', 'Hill Giant'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('me:Rikku, Resourceful Guardian'); const hg = H.put('me:Hill Giant'); H.put('op:Llanowar Elves');
  const life0 = H.G('op').you.life;
  H.turn('me', { main1: () => { H.G('me').addCounter(hg, '+1/+1', 1); H.settle(); }, attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Llanowar Elves': 'me:Hill Giant' } } });
  check('Rikku: Hill Giant (4/4 with the counter) was not blocked: the opponent lost 4', H.G('op').you.life === life0 - 4, H.life());
  check('Rikku: Llanowar Elves still alive (no block happened)', !!obj(H, 'op:Llanowar Elves'), H.bf('op'));
  check('Rikku: no gaps', H.skips().length === 0, H.skips());
});
row('Rikku: without a counter the creature can be blocked (the rule is only for this turn\'s countered creature)', () => {
  const H = mk({ me: ['Rikku, Resourceful Guardian', 'Hill Giant'], op: ['Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('me:Rikku, Resourceful Guardian'); H.put('me:Hill Giant'); H.put('op:Llanowar Elves');
  const life0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Llanowar Elves': 'me:Hill Giant' } } });
  check('Rikku (no counter): Hill Giant blocked, the opponent lost nothing', H.G('op').you.life === life0, H.life());
  check('Rikku (no counter): Llanowar Elves died blocking', !obj(H, 'op:Llanowar Elves'), H.bf('op'));
});

// ── "… enter tapped this turn" as a rule for the rest of the turn (614.1c; later arrivals too) ─────────────────────────
console.log('enter tapped this turn: read/restriction.js onResolution form et_turn (Table#etTurnRules, Game#move)');
row('Due Respect: every player\'s permanents enter tapped for the rest of the turn, not the next (WHO: all seats)', () => {
  const H = mk({ me: ['Due Respect', 'Hill Giant', 'Forest'], op: ['Llanowar Elves', 'Plains'], op2: ['Sol Ring'] }, { cards });
  H.cast('me:Due Respect');
  const a = H.put('me:Hill Giant'), b = H.put('me:Forest'), c = H.put('op:Llanowar Elves'), d = H.put('op:Plains'), e = H.put('op2:Sol Ring');
  check('Due Respect: your creature and land enter tapped', a.tapped && b.tapped, H.bf('me'));
  check('Due Respect: an opponent\'s creature and land enter tapped', c.tapped && d.tapped, H.bf('op'));
  check('Due Respect: the other opponent\'s artifact enters tapped', e.tapped, H.bf('op2'));
  check('Due Respect: you drew a card', H.z('me', 'graveyard').includes('Due Respect'), H.z('me', 'graveyard'));
  check('Due Respect: no gaps', H.skips().length === 0, H.skips());
});
row('Due Respect: the rule ends with the turn: next turn a permanent enters untapped', () => {
  const H = mk({ me: ['Due Respect', 'Forest'], op: ['Plains'], op2: [] }, { cards });
  H.cast('me:Due Respect');
  H.turn('op', {});
  const p = H.put('op:Plains');
  check('Due Respect: the next turn the Plains enters untapped', !p.tapped, H.bf('op'));
});
row('Nahiri\'s Lithoforming: only YOUR lands enter tapped this turn (WHO: not opponents\' lands, not your creatures)', () => {
  const H = mk({ me: ["Nahiri's Lithoforming", 'Forest', 'Plains', 'Island', 'Llanowar Elves'], op: ['Forest'], op2: [] }, { cards });
  H.put('me:Plains'); const hand0 = H.G('me').you.hand.length, lp0 = H.G('me').you.landPlays;
  H.cast("me:Nahiri's Lithoforming", { x: 1 });
  check("Nahiri's Lithoforming: X=1: one additional land play this turn (not a land put onto the battlefield)", H.G('me').you.landPlays === lp0 + 1 && !H.bf('me').some(x => /Forest|Island/.test(x)), [lp0, H.G('me').you.landPlays, H.bf('me')]);
  check("Nahiri's Lithoforming: X=1: the Plains was sacrificed", H.z('me', 'graveyard').includes('Plains'), H.z('me', 'graveyard'));
  check("Nahiri's Lithoforming: X=1: one card drawn for the land sacrificed", H.G('me').you.hand.length === hand0 + 1, [hand0, H.z('me', 'hand')]);
  const f = H.put('me:Forest'), el = H.put('me:Llanowar Elves'), of = H.put('op:Forest');
  check("Nahiri's Lithoforming: your Forest enters tapped", f.tapped, H.bf('me'));
  check("Nahiri's Lithoforming: your creature enters untapped", !el.tapped, H.bf('me'));
  check("Nahiri's Lithoforming: an opponent's land enters untapped", !of.tapped, H.bf('op'));
  check("Nahiri's Lithoforming: no gaps", H.skips().length === 0, H.skips());
});

// ── Norn's Annex: "{W/P} for each of those creatures": a Phyrexian attack tax (107.4f: {W} or 2 life) ───────────────────
console.log('Phyrexian attack tax: read/restriction.js attack_tax phy (Table#attackTaxCost, Game#phyChoice)');
row('Norn\'s Annex: an AI attacker with no white mana pays 2 life to attack the Annex\'s controller', () => {
  const H = mk({ me: [], op: ['Hill Giant'], op2: ["Norn's Annex"] }, { ai: true, cards });
  H.put("op2:Norn's Annex"); H.put('op:Hill Giant');
  const l1 = H.G('op').you.life, l2 = H.G('op2').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  check("Norn's Annex: the attacker's controller paid 2 life", H.G('op').you.life === l1 - 2, H.life());
  check("Norn's Annex: the attack went through: the Annex's controller lost 3", H.G('op2').you.life === l2 - 3, H.life());
  check("Norn's Annex: no gaps", H.skips().length === 0, H.skips());
});
row('Norn\'s Annex: an attack on a player without the Annex is free (WHO: only the Annex\'s controller is protected)', () => {
  const H = mk({ me: [], op: ['Hill Giant'], op2: ["Norn's Annex"] }, { ai: true, cards });
  H.put("op2:Norn's Annex"); H.put('op:Hill Giant');
  const l1 = H.G('op').you.life, l0 = H.G('me').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check("Norn's Annex: attacking someone else costs nothing", H.G('op').you.life === l1, H.life());
  check("Norn's Annex: that player lost 3", H.G('me').you.life === l0 - 3, H.life());
});
row('Norn\'s Annex: with a Plains the tax is {W} or 2 life, and exactly one of them is paid', () => {
  const H = mk({ me: [], op: ['Hill Giant', 'Plains'], op2: ["Norn's Annex"] }, { ai: true, cards });
  H.put("op2:Norn's Annex"); H.put('op:Hill Giant'); const pl = H.put('op:Plains');
  const l1 = H.G('op').you.life, l2 = H.G('op2').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  const paidLife = H.G('op').you.life === l1 - 2, paidW = H.log(/pay \{W\} for Hill Giant/).length > 0;
  check("Norn's Annex: paid {W} or 2 life, not both", paidLife !== paidW, [H.life(), H.log(/pay .* for Hill Giant/)]);
  check("Norn's Annex: the attack went through", H.G('op2').you.life === l2 - 3, H.life());
  void pl;
});
row('Norn\'s Annex: the person attacking pays 2 life when they have no white mana', () => {
  const H = mk({ me: ['Hill Giant'], op: ["Norn's Annex"], op2: [] }, { cards });
  H.put("op:Norn's Annex"); H.put('me:Hill Giant');
  const l0 = H.G('me').you.life, l1 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check("Norn's Annex (person): paid 2 life", H.G('me').you.life === l0 - 2, H.life());
  check("Norn's Annex (person): the attack went through", H.G('op').you.life === l1 - 3, H.life());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
