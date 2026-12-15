#!/usr/bin/env node
'use strict';
// Part test T291 (14 Dec, T270 coverage triage beyond the top 10,000: statically verified cards with a part that "ran with no
// effect" or was "never activatable"), rows played on the three-seat table of scripts/sim-seat-harness.js. Real cards; card rows
// + IR in scripts/fixtures/parts/t291-cards.json.
//   untap steps   read/restriction.js rd.steps: "doesn't untap during its controller's next two untap steps" is two untap steps
//                 (Game#untapStep counts o.frozen down); before: read as a lock while the spell stays, so it untapped at once
//   its ctl lki   effects.js controllerSeat: "Its controller" of a creature the spell just destroyed is its last controller
//                 (608.2h); filter.js quantity: "that creature's power" is the targeted creature as it last existed; before:
//                 Grisly Spectacle milled nobody (the caster's seat, 0 cards)
//   don't control read/branch.js: "If you don't control a Human" is a control check (before: read as "if you don't [do it]",
//                 so Dire Tactics never cost life)
//   or Vehicle    filter.js: "target creature or Vehicle you control" (types creature + sub Vehicle) is creature OR Vehicle;
//                 before: only creature Vehicles, so Tales of Master Seshiro's chapters had no target
//   ltb link      read/exile.js link + effects.js bounce 'exiled': "When this creature leaves the battlefield, return the exiled
//                 card to its owner's hand" is the card its enters ability exiled (607.2a); before: nothing came back
//   gy tap cost   read/activated.js zone + Game#graveyardActivatable: "Tap three untapped Clerics you control: Return this card
//                 from your graveyard to your hand" works from the graveyard and taps the Clerics; before: a battlefield ability
//   aegis gap     read/exile.js detector: "exile it with an aegis counter on it" with no counter effect after it is unread
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t291-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const libs = H => ['me', 'op', 'op2'].map(s => H.G(s).you.library.length);

console.log('Telekinesis: the target stays tapped through its controller\'s next two untap steps');
row('Telekinesis', () => {
  const H = mk({ me: ['Telekinesis'], op: ['Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'), gb = H.put('op2:Grizzly Bears'); gb.tapped = true; H.G('op2').dirty();
  H.cast('me:Telekinesis', { aim: 'op:Hill Giant' });
  check('the target is tapped', hg.tapped === true);
  H.turn('op', {});
  check('still tapped after its controller\'s first untap step', hg.tapped === true, H.bf('op'));
  H.turn('op2', {});
  check('WHO: the other opponent\'s creature untaps as usual', gb.tapped === false, H.bf('op2'));
  H.turn('op', {});
  check('still tapped after the second untap step', hg.tapped === true, H.bf('op'));
  H.turn('op', {});
  check('untaps in the third untap step', hg.tapped === false, H.bf('op'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Grisly Spectacle: the destroyed creature\'s controller mills its power');
row('Grisly Spectacle', () => {
  const H = mk({ me: ['Grisly Spectacle'], op: ['Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.put('op2:Grizzly Bears'); H.put('me:Grisly Spectacle', 'hand');
  const l0 = libs(H);
  H.cast('me:Grisly Spectacle', { aim: 'op:Hill Giant' });
  const l1 = libs(H);
  check('the Hill Giant is destroyed', H.z('op', 'graveyard').includes('Hill Giant'), H.z('op', 'graveyard'));
  check('WHO: its controller mills 3 (its power)', l1[1] === l0[1] - 3, [l0, l1]);
  check('WHO: the caster mills nothing', l1[0] === l0[0], [l0, l1]);
  check('WHO: the other opponent mills nothing', l1[2] === l0[2], [l0, l1]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Grisly Spectacle on your own creature', () => {
  const H = mk({ me: ['Grisly Spectacle', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Grizzly Bears'); H.put('me:Grisly Spectacle', 'hand');
  const l0 = libs(H);
  H.cast('me:Grisly Spectacle', { aim: 'me:Grizzly Bears' });
  const l1 = libs(H);
  check('the caster, its controller, mills 2', l1[0] === l0[0] - 2 && l1[1] === l0[1] && l1[2] === l0[2], [l0, l1]);
});
console.log('Vanish into Memory: "that creature\'s power" is the exiled creature\'s');
row('Vanish into Memory', () => {
  const H = mk({ me: ['Vanish into Memory'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.put('me:Vanish into Memory', 'hand');
  const h0 = H.G('me').you.hand.length, o0 = H.G('op').you.hand.length;
  H.cast('me:Vanish into Memory', { aim: 'op:Hill Giant' });
  check('you draw 3', H.G('me').you.hand.length === h0 - 1 + 3, [h0, H.G('me').you.hand.length]);
  check('WHO: the opponent draws nothing', H.G('op').you.hand.length === o0);
});

console.log('Dire Tactics: "If you don\'t control a Human" is a control check');
row('Dire Tactics without a Human', () => {
  const H = mk({ me: ['Dire Tactics'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant');
  H.cast('me:Dire Tactics', { aim: 'op:Hill Giant' });
  check('the creature is exiled', H.z('op', 'exile').includes('Hill Giant'), H.z('op', 'exile'));
  check('WHO: you lose 3 (its toughness); the opponents lose nothing', H.life() === 'me=37 op=40 op2=40', H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Dire Tactics with a Human', () => {
  const H = mk({ me: ['Dire Tactics', 'Elite Vanguard'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.put('me:Elite Vanguard');
  H.cast('me:Dire Tactics', { aim: 'op:Hill Giant' });
  check('exiled, and nobody loses life', H.z('op', 'exile').includes('Hill Giant') && H.life() === 'me=40 op=40 op2=40', H.life());
});

console.log('Tales of Master Seshiro: "target creature or Vehicle you control" takes a creature that is not a Vehicle');
row('Tales of Master Seshiro', () => {
  const H = mk({ me: ["Tales of Master Seshiro // Seshiro's Living Legacy", 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'), gb = H.put('op:Grizzly Bears');
  H.cast('me:Tales of Master Seshiro', { aim: 'me:Hill Giant' });
  check('chapter I: a +1/+1 counter on your creature', H.ctr('me:Hill Giant') === 1, hg.counters);
  check('it gains vigilance', H.kws('me:Hill Giant').includes('vigilance'), H.kws('me:Hill Giant'));
  check('WHO: the opponent\'s creature gets nothing', !(gb.counters && gb.counters['+1/+1']), gb.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mesmeric Fiend: its leaves ability returns the card its enters ability exiled (607.2a)');
row('Mesmeric Fiend', () => {
  const H = mk({ me: ['Mesmeric Fiend'], op: ['Divination', 'Shock'], op2: ['Opt'] }, { ai: true, cards });
  H.put('op:Divination', 'hand'); H.put('op:Shock', 'hand'); H.put('op2:Opt', 'hand');
  const mf = H.put('me:Mesmeric Fiend');
  const ex = H.z('op', 'exile').concat(H.z('op2', 'exile'));
  check('the enters ability exiles one nonland card of an opponent', ex.length === 1, ex);
  H.G('me').move(mf, 'graveyard'); H.settle();
  check('the card is back in its owner\'s hand', H.z('op', 'exile').length + H.z('op2', 'exile').length === 0 && H.z('op', 'hand').length + H.z('op2', 'hand').length === 3, [H.z('op', 'hand'), H.z('op2', 'hand')]);
  check('WHO: nothing goes to your hand', H.z('me', 'hand').length === 0, H.z('me', 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gangrenous Goliath: tap three Clerics, from the graveyard');
row('Gangrenous Goliath', () => {
  const H = mk({ me: ['Gangrenous Goliath', 'Cleric of the Forward Order', 'Ondu Cleric', 'Kabira Evangel'], op: [], op2: [] }, { ai: true, cards });
  const cl = ['Cleric of the Forward Order', 'Ondu Cleric', 'Kabira Evangel'].map(n => H.put('me:' + n));
  const gg = H.put('me:Gangrenous Goliath', 'graveyard'), g = H.G('me');
  check('reader: no battlefield ability left', !(gg.def.activated || []).length && (gg.def.gyAbilities || []).length === 1, [(gg.def.activated || []).length, (gg.def.gyAbilities || []).length]);
  const rec = gg.def.gyAbilities[0];
  const info = g.graveyardActivatable(gg, rec);
  check('activatable from the graveyard with three untapped Clerics', !!info);
  if (info) { g.activateFromGraveyard(gg, rec, info); H.settle(); }
  check('it returns to your hand', gg.zone === 'hand', gg.zone);
  check('the three Clerics are tapped (the cost)', cl.every(o => o.tapped), H.bf('me'));
  check('not again: no untapped Clerics left', (g.move(gg, 'graveyard'), !g.graveyardActivatable(gg, rec)));
});
row('Gangrenous Goliath with two Clerics', () => {
  const H = mk({ me: ['Gangrenous Goliath', 'Ondu Cleric', 'Kabira Evangel'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Ondu Cleric'); H.put('me:Kabira Evangel');
  const gg = H.put('me:Gangrenous Goliath', 'graveyard');
  check('two Clerics cannot pay', !H.G('me').graveyardActivatable(gg, gg.def.gyAbilities[0]));
});

console.log('Livio: "Its controller may exile it with an aegis counter on it": the target\'s controller chooses, the exile op would force it (T323: rd.ctlMay)');
row('Livio', () => {
  const H = mk({ me: ['Livio, Oathsworn Sentinel', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const RE = require('../engine2/sim/read/exile');
  const d = H.def('Livio, Oathsworn Sentinel'), a = d.abilities.find(x => (x.effects || []).some(e => e.op === 'exile')), e = a.effects.find(x => x.op === 'exile');
  const rd = RE.read(e, a, d);
  // (T323: read now: rd.ctlMay, the target's controller chooses; played in scripts/sim-part-t323-test.js)
  check('read as the controller\'s choice (rd.ctlMay), with the aegis counter', rd && !rd.unread && rd.ctlMay === true && rd.withCtr === 'aegis', rd);
  H.put('me:Livio, Oathsworn Sentinel'); H.put('me:Hill Giant');
  H.activate('me:Livio, Oathsworn Sentinel', 0, { pool: ['W', 'W'], aim: 'me:Hill Giant' });
  const hg = H.G('me').you.exile.find(o => o.def.name === 'Hill Giant');
  check('its own creature: exiled with an aegis counter, no gap', !!hg && (hg.counters || {}).aegis === 1 && H.skips().length === 0, [H.z('me', 'exile'), H.skips()]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
