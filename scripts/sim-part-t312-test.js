#!/usr/bin/env node
'use strict';
// Part test T312 (14 Dec, words:cost_reduction in real users' decks): rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows in scripts/fixtures/parts/t312-cards.json.
//   opps count    "This spell costs {2} less to cast if your opponents control three or more creatures" (Lashwhip Predator):
//                 read/branch.js opps_count, every opponent's creatures together; the caster's own never count
//   hurt aim      "This spell costs {3} less to cast if it targets a creature that was dealt damage this turn" (Bitter Downfall):
//                 read/cost.js aimOf hurt (o.hurtKey this turn), Game#spellCost targetIf: the cut only while such a creature is there
//   restated alt  a Trap's "you may pay {G} rather than pay this spell's mana cost" also filed as a cost_reduction (Cobra Trap): the
//                 alternative line owns it (scope 'by' cost), the printed cost is not cut a second time
//   boast cut     "Boast abilities you activate cost {1} less to activate for each Dragon you control" (Dragonkin Berserker): Game#abilityCut
//                 per count; boast / exhaust cuts were read and never taken off the cost (Game#activatable)
//   restated kw   "Convoke" filed as a cost_reduction (Shatter the Source): the keyword pays it (scope 'by' keyword:convoke)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t312-cards.json')).cards;
const RC = require('../engine2/sim/read/cost');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const crOf = d => { const out = []; for (const a of d.abilities || []) for (const e of a.effects || []) if (e && e.op === 'cost_reduction') out.push(RC.read(e, a, d)); return out; };
const gen = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s, ['hand']) || H.put(s, 'hand'); const c = g.spellCost(o, 'hand'); return c && c.generic; };

console.log('the readers');
row('readers', () => {
  const H = mk({ me: ['Lashwhip Predator', 'Bitter Downfall', 'Cobra Trap', 'Shatter the Source'] }, { ai: true, cards });
  const want = { 'Lashwhip Predator': r => r.scope === 'self' && r.cond && r.cond.rd && r.cond.rd.k === 'opps_count', 'Bitter Downfall': r => r.scope === 'self' && r.targetIf && r.targetIf.aim && r.targetIf.aim.hurt, 'Cobra Trap': r => r.scope === 'by' && r.by === 'cost', 'Shatter the Source': r => r.scope === 'by' && r.by === 'keyword:convoke' };
  for (const n of Object.keys(want)) { const rs = crOf(H.def(n)); check(`${n}: read`, rs.length === 1 && !rs[0].unread && want[n](rs[0]), rs); }
});

console.log('Lashwhip Predator: your opponents together control three or more creatures');
for (const seat of ['me', 'op']) row(`Lashwhip on seat ${seat}`, () => {
  const others = ['me', 'op', 'op2'].filter(s => s !== seat);
  const H = mk({ [seat]: ['Lashwhip Predator', 'Grizzly Bears', 'Hill Giant', 'Llanowar Elves'], [others[0]]: ['Grizzly Bears', 'Hill Giant'], [others[1]]: ['Grizzly Bears'] }, { ai: true, cards });
  const full = gen(H, seat + ':Lashwhip Predator');
  for (const n of ['Grizzly Bears', 'Hill Giant', 'Llanowar Elves']) H.put(seat + ':' + n);
  check("WHO: the caster's own three creatures do not cut", gen(H, seat + ':Lashwhip Predator') === full, { full, now: gen(H, seat + ':Lashwhip Predator') });
  H.put(others[0] + ':Grizzly Bears'); H.put(others[1] + ':Grizzly Bears');
  check('two opponent creatures: no cut', gen(H, seat + ':Lashwhip Predator') === full);
  H.put(others[0] + ':Hill Giant');
  check('three across two opponents: {2} less', gen(H, seat + ':Lashwhip Predator') === full - 2, { full, now: gen(H, seat + ':Lashwhip Predator') });
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bitter Downfall: {3} less while it can target a creature dealt damage this turn');
row('Bitter Downfall', () => {
  const H = mk({ me: ['Bitter Downfall', 'Shock'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('op:Grizzly Bears'); H.put('op:Hill Giant');
  const full = gen(H, 'me:Bitter Downfall');
  check('no creature dealt damage: printed cost', full === 3, full);
  H.cast('me:Shock', { aim: 'op:Hill Giant' });
  check('Hill Giant was dealt 2 and lives', H.bf('op').includes('Hill Giant'), H.bf('op'));
  check('a damaged creature: {3} less', gen(H, 'me:Bitter Downfall') === 0, gen(H, 'me:Bitter Downfall'));
  const lifeOp = H.G('op').you.life;
  H.G('me').you.pool.push('B'); H.cast('me:Bitter Downfall', { aim: 'op:Hill Giant', noMana: true });
  check('cast for {B}: Hill Giant destroyed, Grizzly Bears stays', !H.bf('op').includes('Hill Giant') && H.bf('op').includes('Grizzly Bears'), H.bf('op'));
  check("WHO: its controller (op) loses 2 life", H.G('op').you.life === lifeOp - 2, H.G('op').you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('restated costs are not cut twice');
row('Cobra Trap / Shatter the Source', () => {
  const H = mk({ me: ['Cobra Trap', 'Shatter the Source'] }, { ai: true, cards });
  check('Cobra Trap: printed {4} generic when no condition', gen(H, 'me:Cobra Trap') === 4, gen(H, 'me:Cobra Trap'));
  check('Shatter the Source: printed {5} generic', gen(H, 'me:Shatter the Source') === 5, gen(H, 'me:Shatter the Source'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Dragonkin Berserker: boast costs {1} less for each Dragon you control");
for (const seat of ['me', 'op']) row(`Dragonkin on seat ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['Dragonkin Berserker', 'Shivan Dragon x2'], [other]: ['Shivan Dragon'], op2: [] }, { ai: true, cards });
  const b = H.put(seat + ':Dragonkin Berserker'), g = H.G(seat), rec = b.def.activated[0];
  b.attackedKey = g.turnKey; b.sick = false; H.t.active = g; g.phase = 'main2';
  const cost = () => { g.you.pool.length = 0; for (const m of 'RRRRRRRR') g.you.pool.push(m); const x = g.activatable(b, rec); g.you.pool.length = 0; return x ? x.cost.generic : null; };
  check('no Dragon: {4}{R}', cost() === 4, cost());
  H.put(other + ':Shivan Dragon');
  check("WHO: another player's Dragon does not cut", cost() === 4, cost());
  H.put(seat + ':Shivan Dragon');
  check('one Dragon: {3}{R}', cost() === 3, cost());
  H.put(seat + ':Shivan Dragon');
  check('two Dragons: {2}{R}', cost() === 2, cost());
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
