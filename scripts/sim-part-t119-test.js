#!/usr/bin/env node
'use strict';
// Part test T119: silent-fault audit of MANA on verified cards, three seats (me, op, op2; scripts/sim-seat-harness.js).
// Fixed here: a filter land's "{W/U}, {T}: Add {W}{W}, {W}{U}, or {U}{U}" offered only its first mode (game.js sources()
// modeAlts); a Treasure's mana ability was used under Collector Ouphe (605.1a: cantActivateWhy now checked for every
// source); {S} was paid with any mana (107.4h: mana.js planOnce takes a unit from a snow source; floating mana is accepted
// because its source is not kept); Bolt Bend ("target spell or ability with a single target") was castable with only
// multi-target or untargeted spells on the stack (legal.js noTargetReason, 115.7a / 601.2c).
// Also locked as right: mana doubling / extra mana (Mana Reflection, Nyxbloom Ancient, Mirari's Wake, Heartbeat of Spring,
// Mana Flare, Zhur-Taa Druid), who gets the extra mana, restricted sources (Ancient Ziggurat, Cavern of Souls), check
// lands, fast lands, horizon and pain lands, Phyrexian mana, Treasure / Food / Clue / Blood, mana emptying.
// Card rows + IR: scripts/fixtures/parts/t119-cards.json (no DB).
const { mk } = require('./sim-seat-harness');
const L = require('../engine2/live/legal');
const E = require('../engine2/sim/effects');
const cards = require('./fixtures/parts/t119-cards.json').cards;
console.info = () => {};
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
let passed = 0, failed = 0;
const check = (label, cond, detail) => { if (cond) { passed++; console.log('  ✓ ' + label); } else { failed++; console.log('  ✗ ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };
const fresh = () => mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
const cast = (H, s, n, o) => { const r = H.cast(s + ':' + n, Object.assign({ pool: [] }, o || {})); return r ? r.zone : 'nocast'; };
const units = (H, a, n) => JSON.stringify((H.G(a).sources().find(s => s.obj.def.name === n) || {}).units);
const life = H => S.map(s => H.G(s).you.life).join(',');
const lifeAfter = (a, f) => S.map(s => s === a ? 40 : 40 - f).join(',');

for (const a of S) {
  const d = NX[a];
  console.log('seat ' + a);
  let H = fresh(); H.put(a + ':Mystic Gate'); H.put(a + ':Plains'); H.put(a + ':Mountain'); H.put(d + ':Grizzly Bears');
  check('Mystic Gate filters Plains into {U}{U}: Electrolyze castable', cast(H, a, 'Electrolyze', { aim: d + ':Grizzly Bears' }) === 'graveyard');
  H = fresh(); H.put(a + ':Mystic Gate'); H.put(a + ':Plains');
  { const s = H.G(a).sources().find(x => x.obj.def.name === 'Mystic Gate'); check('Mystic Gate offers WW, WU and UU', JSON.stringify((s.alts || []).map(x => x.units.join(''))) === '["WW","WU","UU"]', (s.alts || []).map(x => x.units)); }
  H = fresh(); H.put(a + ':Forest', 'hand'); cast(H, a, 'Big Score', { pool: 'RCCC' }); H.put(d + ':Collector Ouphe');
  check('Treasure is no mana under Collector Ouphe', cast(H, a, 'Lightning Bolt', { aim: 'player:' + d }) === 'nocast' && life(H) === '40,40,40');
  H = fresh(); H.put(a + ':Forest', 'hand'); cast(H, a, 'Big Score', { pool: 'RCCC' });
  check('a Treasure pays Lightning Bolt', cast(H, a, 'Lightning Bolt', { aim: 'player:' + d }) === 'graveyard' && H.bf(a).filter(x => x === 'Treasure').length === 1);
  H = fresh(); H.put(a + ':Forest');
  check('{S} (Icehide Golem) is not paid by a Forest', cast(H, a, 'Icehide Golem') === 'nocast');
  H = fresh(); H.put(a + ':Snow-Covered Forest');
  check('{S} is paid by a Snow-Covered Forest', cast(H, a, 'Icehide Golem') === 'battlefield');
  H = fresh(); H.put(a + ':Mana Reflection'); H.put(a + ':Nyxbloom Ancient'); H.put(a + ':Mountain');
  check('Nyxbloom + Mana Reflection: a Mountain makes six', units(H, a, 'Mountain') === '["R","R","R","R","R","R"]');
  H = fresh(); H.put(a + ':Heartbeat of Spring'); H.put(a + ':Mana Reflection'); H.put(a + ':Mountain');
  check('Heartbeat + Mana Reflection: three (the trigger is not doubled)', units(H, a, 'Mountain') === '["R","R","R"]');
  H = fresh(); H.put(a + ':Heartbeat of Spring'); H.put(d + ':Forest');
  check("Heartbeat: an opponent's Forest gives that opponent two", cast(H, d, 'Grizzly Bears') === 'battlefield');
  H = fresh(); H.put(d + ':Mana Reflection'); H.put(a + ':Forest');
  check("an opponent's Mana Reflection does not double mine", cast(H, a, 'Grizzly Bears') === 'nocast');
  H = fresh(); H.put(a + ':Zhur-Taa Druid'); H.put(a + ':Forest');
  check('Zhur-Taa Druid: 1 damage to each opponent when tapped', cast(H, a, 'Grizzly Bears') === 'battlefield' && life(H) === lifeAfter(a, 1), life(H));
  H = fresh(); H.put(a + ':Ancient Ziggurat');
  check('Ancient Ziggurat: no mana for an instant', cast(H, a, 'Lightning Bolt', { aim: 'player:' + d }) === 'nocast');
  H = fresh(); H.put(a + ':Ancient Ziggurat');
  check('Ancient Ziggurat pays a creature spell', cast(H, a, 'Llanowar Elves') === 'battlefield');
  H = fresh(); H.put(a + ':Cavern of Souls');
  check('Cavern of Souls: only {C} for an instant', cast(H, a, 'Lightning Bolt', { aim: 'player:' + d }) === 'nocast');
  H = fresh(); H.put(a + ':Island'); check('Glacial Fortress untapped with an Island', H.put(a + ':Glacial Fortress').tapped === false);
  H = fresh(); H.put(a + ':Forest'); check('Glacial Fortress tapped without', H.put(a + ':Glacial Fortress').tapped === true);
  H = fresh(); H.put(a + ':Forest'); H.put(a + ':Island'); H.put(a + ':Swamp'); check('Spirebluff Canal tapped with three other lands', H.put(a + ':Spirebluff Canal').tapped === true);
  H = fresh(); H.put(a + ':Sunbaked Canyon');
  check('Sunbaked Canyon: 1 life for {R}', cast(H, a, 'Lightning Bolt', { aim: 'player:' + d }) === 'graveyard' && H.G(a).you.life === 39);
  H = fresh(); H.put(d + ':Grizzly Bears'); H.put(a + ':Swamp');
  check('Dismember with one Swamp: 4 life', cast(H, a, 'Dismember', { aim: d + ':Grizzly Bears' }) === 'graveyard' && H.G(a).you.life === 36 && !H.bf(d).includes('Grizzly Bears'));
  H = fresh(); H.put(a + ':Smothering Tithe'); H.G(d).draw(1); H.settle();
  check('Smothering Tithe: an opponent draws, I get a Treasure', H.bf(a).includes('Treasure') && !H.bf(d).includes('Treasure'));
  H = fresh(); { const g = H.G(a); g.you.pool.push('R'); H.turn(a, {}); check('mana empties between steps', g.you.pool.length === 0 && life(H) === '40,40,40'); }
}
// Bolt Bend: "change the target of target spell or ability with a single target" (115.7a): the person's seat responds
const bend = (H, d, spell, o) => { let out = null; H.resp.me = (g, v) => { if (v.top && out == null) out = { n: E.targetCount(H.t.stack[H.t.stack.length - 1]), why: L.noTargetReason(H.G('me'), H.def('Bolt Bend'), null) }; return null; }; H.cast(d + ':' + spell, o); return out || {}; };
for (const d of ['op', 'op2']) {
  let H = fresh(); H.put('me:Grizzly Bears');
  let r = bend(H, d, 'Lightning Bolt', { pool: 'R', aim: 'me:Grizzly Bears' }); check(d + ' Bolt at one target: Bolt Bend castable', r.n === 1 && !r.why, r);
  H = fresh(); H.put('me:Grizzly Bears'); H.put('me:Llanowar Elves'); H.G(d).pilot.chooseDamageTargets = (g, c, spec) => spec.cands.filter(x => x.obj).slice(0, 2);
  r = bend(H, d, 'Electrolyze', { pool: 'URC' }); check(d + ' Electrolyze at two targets: Bolt Bend not castable', r.n === 2 && /single target/.test(r.why || ''), r);
  H = fresh(); r = bend(H, d, 'Grizzly Bears', { pool: 'GC' }); check(d + ' an untargeted spell: Bolt Bend not castable', r.n === 0 && /single target/.test(r.why || ''), r);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
