#!/usr/bin/env node
'use strict';
// Part test T292 (14 Dec): grants that must follow their object, and one-shot restrictions with no duration (611.2a). Rows on
// the three-seat table of scripts/sim-seat-harness.js; real cards, rows + IR in scripts/fixtures/parts/t292-cards.json.
//   spell grant    effects.js grantHosts' cast path + spellHold: "it gains …" said of the spell a cast trigger is about (Rivaz of
//                  the Claw) waits on the spell and is the permanent's as it enters from that stay on the stack (Game#_entered
//                  obj.spellGain; Game#move drops it when the spell goes anywhere else). The granted dies trigger's "exile it"
//                  is read as the trigger's own words (this card, from the graveyard).
//   returned       read/grant_ability.js formOf hostIs: "the returned creature" (Carnage, Crimson Chaos) is the permanent the
//                  effect before it returned (was a filter skip); static_now asks it as "it".
//   restriction    read/restriction.js rd.lasting: a one-shot "can't block" / "can't be blocked" with no duration lasts
//                  indefinitely; "that combat" is a duration (Noctis) and backup's abilities stay until end of turn. Surge
//                  Engine's "loses defender" (no duration) stays.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t292-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const SEATS = ['me', 'op', 'op2'];
const others = s => SEATS.filter(x => x !== s);
const seatDecks = (s, mine, theirs) => Object.fromEntries(SEATS.map(x => [x, x === s ? mine : theirs]));

console.log('Rivaz of the Claw: the Dragon cast from the graveyard is exiled when it dies');
for (const s of SEATS) row(`Rivaz on seat ${s}`, () => {
  const H = mk(seatDecks(s, ['Rivaz of the Claw', 'Shivan Dragon'], ['Hill Giant']), { ai: true, cards });
  H.put(s + ':Rivaz of the Claw'); H.put(s + ':Shivan Dragon', 'graveyard');
  check(`${s}: Shivan Dragon cast from the graveyard`, !!H.cast(s + ':Shivan Dragon', { from: 'graveyard' }));
  check(`${s}: Shivan Dragon on the battlefield`, H.bf(s).includes('Shivan Dragon'), H.bf(s));
  check(`${s}: the grant is noted`, H.log(/Shivan Dragon gains "When this creature dies, exile it/).length > 0, H.log(/Shivan/));
  for (const o of others(s)) H.turn(o);
  const g = H.G(s), d = g.bf.find(x => x.def.name === 'Shivan Dragon');
  g.move(d, 'graveyard', { cause: 'destroy' }); H.settle();
  check(`${s}: after two other turns it dies and is exiled`, H.z(s, 'exile').includes('Shivan Dragon') && !H.z(s, 'graveyard').includes('Shivan Dragon'), [H.z(s, 'graveyard'), H.z(s, 'exile')]);
  check(`${s}: no skips`, !H.skips().some(x => /Rivaz|Shivan/.test(x)), H.skips());
});

console.log('not this spell: a Dragon cast from the hand is not exiled; a grant on a spell that never enters is dropped');
for (const s of SEATS) row(`Rivaz hand cast on seat ${s}`, () => {
  const H = mk(seatDecks(s, ['Rivaz of the Claw', 'Shivan Dragon'], ['Hill Giant']), { ai: true, cards });
  H.put(s + ':Rivaz of the Claw');
  check(`${s}: Shivan Dragon cast from the hand`, !!H.cast(s + ':Shivan Dragon'));
  const g = H.G(s), d = g.bf.find(x => x.def.name === 'Shivan Dragon');
  check(`${s}: no grant`, !(d && d.gained && d.gained.length) && !d.spellGain, d && d.gained);
  g.move(d, 'graveyard', { cause: 'destroy' }); H.settle();
  check(`${s}: it stays in the graveyard`, H.z(s, 'graveyard').includes('Shivan Dragon'), H.z(s, 'graveyard'));
  // a spell that leaves the stack for anywhere but the battlefield loses what was held for it
  const fake = { def: d.def, zone: 'stack', spellGain: [() => { throw new Error('ran'); }] };
  d.spellGain = fake.spellGain; d.zone = 'graveyard';
  g.move(d, 'battlefield', {});
  check(`${s}: held grant not run when it enters from elsewhere`, !d.spellGain && g.bf.includes(d));
});

console.log('Carnage, Crimson Chaos: the returned creature attacks each combat and is sacrificed after it hits');
for (const s of SEATS) row(`Carnage on seat ${s}`, () => {
  const H = mk(seatDecks(s, ['Carnage, Crimson Chaos', 'Grizzly Bears'], ['Hill Giant']), { ai: true, cards });
  H.put(s + ':Grizzly Bears', 'graveyard');
  check(`${s}: Carnage cast`, !!H.cast(s + ':Carnage, Crimson Chaos'));
  check(`${s}: Grizzly Bears returned`, H.bf(s).includes('Grizzly Bears'), H.bf(s));
  check(`${s}: no "filter: the returned creature" skip`, !H.skips().some(x => /the returned creature/.test(x)), H.skips());
  const b = H.G(s).bf.find(x => x.def.name === 'Grizzly Bears');
  check(`${s}: must attack`, H.kws(s + ':Grizzly Bears').some(k => /must_attack/.test(k)) || (b.mods || []).some(m => /must_attack/.test(m.kw || '')), [H.kws(s + ':Grizzly Bears'), (b.mods || []).map(m => m.kw)]);
  check(`${s}: has the combat damage trigger`, (b.gained || []).some(k => k.event === 'deal_combat_damage' && k.until == null), b.gained);
  for (const o of others(s)) H.turn(o);
  check(`${s}: after two other turns still must attack, still has the trigger`, (b.mods || []).some(m => /must_attack/.test(m.kw || '')) && (b.gained || []).some(k => k.event === 'deal_combat_damage'), (b.mods || []).map(m => [m.kw, m.until]));
});

console.log('Surge Engine: "loses defender" with no duration stays (activated; its quoted "can\'t be blocked" is still a skip)');
for (const s of SEATS) row(`Surge Engine on seat ${s}`, () => {
  const H = mk(seatDecks(s, ['Surge Engine', 'Island'], ['Hill Giant']), { ai: true, cards });
  H.put(s + ':Surge Engine');
  const P = { pool: Array(10).fill('U') };
  check(`${s}: activated`, H.activate(s + ':Surge Engine', 0, P) === true, H.skips());
  const k0 = H.kws(s + ':Surge Engine');
  check(`${s}: no defender`, !k0.includes('defender'), k0);
  for (const o of others(s)) H.turn(o);
  H.turn(s);
  const k1 = H.kws(s + ':Surge Engine');
  check(`${s}: after three turns still no defender`, !k1.includes('defender'), k1);
});

console.log('the reader');
row('lasting words', () => {
  const GK = require('../engine2/sim/read/grant_keyword');
  check('"that combat" is a duration', !GK.lasting({}, { kind: 'activated', text: 'Exile Noctis. Return it to the battlefield. It can\'t be blocked that combat.' }));
  const RS = require('../engine2/sim/read/restriction');
  const e = { op: 'restriction', restriction_kind: 'cant_be_blocked', target: { who: 'you', object: { or_self: true } }, text: "can't be blocked by creatures with power 2 or less" };
  const rd = RS.read(e, { kind: 'triggered', text: 'Backup 1', effects: [e] }, null, 'triggered');
  check('backup: not lasting', rd && !rd.lasting, rd);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
