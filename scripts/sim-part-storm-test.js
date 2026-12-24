#!/usr/bin/env node
'use strict';
// Storm on instants and sorceries (702.40a): "When you cast this spell, copy it for each spell cast before it this turn.
// You may choose new targets for the copies." A trigger as the spell is cast; each copy is its own spell on the stack, with
// its own target, and is countered by itself. Every player's spells count. Real cards at a small table; no DB.
// Rows + CardIRs: scripts/fixtures/parts/storm.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/storm.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat([Object.assign({}, row('Mountain'), { qty: 40 })]) });
function pod(mine, theirs, seats3) {
  const lists = [mine, theirs || []].concat(seats3 ? [[]] : []);
  const seats = lists.map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  const [g, op, third] = t.games;
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); return ob; };
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  /** Put the spell on the stack (with its storm trigger) without letting anything resolve. */
  const start = (h, name) => { h.you.pool.length = 0; for (let i = 0; i < 8; i++) h.you.pool.push('WUBRG'); const o = putIn(h, name, 'hand'); const info = h.castable(o, 'hand'); if (!info) throw new Error('not castable: ' + name); h.cast(o, info); h.you.pool.length = 0; return o; };
  const cast = (h, name) => { const o = start(h, name); settle(); return o; };
  return { t, g, op, third, putIn, settle, cast, start };
}
const logOf = g => g.log.map(l => l.text || String(l));
const copiesOn = (t, name) => t.stack.filter(it => it.kind === 'spell' && it.copy && it.obj.def.name === name).length;

console.log('Grapeshot: 1 damage to any target, storm');
{
  const { t, g, op, cast } = pod(['Grapeshot', 'Opt', 'Shock'], []);
  const l0 = op.you.life;
  cast(g, 'Grapeshot');
  check('the first spell of the turn: no copies, 1 damage', l0 - op.you.life === 1 && !logOf(g).some(l => /\(storm\)/.test(l)), l0 - op.you.life);
}
{
  const { t, g, op, cast } = pod(['Grapeshot', 'Opt', 'Shock'], []);
  cast(g, 'Opt'); cast(g, 'Shock');
  const l0 = op.you.life;
  // priority is passed before each thing resolves: the stack as it stood each time
  const snaps = [];
  op.pilot.respond = (v, st) => { snaps.push(st.stack.map(x => (x.kind === 'spell' ? (x.copy ? 'copy ' : '') + x.obj.def.name : 'trigger'))); return null; };
  cast(g, 'Grapeshot');
  check('two spells cast before it: the storm trigger goes on the stack above Grapeshot', snaps[0] && snaps[0].join(',') === 'Grapeshot,trigger', snaps[0]);
  check('…it resolves into two copies, each its own spell on the stack above the original', snaps[1] && snaps[1].join(',') === 'Grapeshot,copy Grapeshot,copy Grapeshot', snaps[1]);
  check('…which resolve one at a time, the original last', snaps[2] && snaps[2].join(',') === 'Grapeshot,copy Grapeshot' && snaps[3].join(',') === 'Grapeshot', snaps.slice(0, 4));
  check('three Grapeshots resolve: 3 damage in all', l0 - op.you.life === 3, l0 - op.you.life);
  check('the log says it is copied twice by storm', logOf(g).some(l => /copy Grapeshot ×2 \(storm\)/.test(l)), logOf(g).filter(l => /storm|copy/i.test(l)));
  check('the copies are not cast: your spells this turn stay at three', g.you.spellsThisTurn === 3, g.you.spellsThisTurn);
}

console.log('every player\'s spells count');
{
  const { t, g, op, cast } = pod(['Tendrils of Agony', 'Opt'], ['Opt', 'Shock']);
  cast(op, 'Opt'); cast(g, 'Opt');
  const l0 = op.you.life, m0 = g.you.life;
  cast(g, 'Tendrils of Agony');
  check('Tendrils of Agony after one spell of yours and one of an opponent\'s: three times, 6 lost and 6 gained', l0 - op.you.life === 6 && g.you.life - m0 === 6, [l0 - op.you.life, g.you.life - m0]);
}

console.log('each copy has its own target');
{
  const { t, g, op, third, cast } = pod(['Brain Freeze', 'Opt'], [], true);
  cast(g, 'Opt');
  const a0 = op.you.library.length, b0 = third.you.library.length;
  let n = 0;
  g.pilot.chooseTargetPlayer = h => { const who = n++ % 2 ? third : op; return { opp: h.opps.find(p => p.game === who) }; };
  cast(g, 'Brain Freeze');
  const a = a0 - op.you.library.length, b = b0 - third.you.library.length;
  check('Brain Freeze and one copy mill six cards in all', a + b === 6, [a, b]);
  check('…three from each of two different players when the copy is aimed at another', a === 3 && b === 3, [a, b]);
}

console.log('a copy is countered by itself');
{
  const { t, g, op, cast, putIn } = pod(['Grapeshot', 'Opt', 'Shock'], ['Counterspell']);
  cast(g, 'Opt'); cast(g, 'Shock');
  const l0 = op.you.life;
  const cs = putIn(op, 'Counterspell', 'hand');
  let hit = null;
  op.pilot.respond = (v, st) => {
    if (hit || !st.top || st.top.kind !== 'spell' || !st.top.copy) return null;
    v.you.pool.length = 0; for (let i = 0; i < 4; i++) v.you.pool.push('WUBRG');
    const info = v.castable(cs, 'hand');
    if (!info) return null;
    hit = st.top;
    return { obj: cs, info, aim: st.top };
  };
  cast(g, 'Grapeshot');
  check('an opponent answers the top copy of Grapeshot with Counterspell', !!hit && hit.copy === true && cs.zone === 'graveyard', [!!hit, cs.zone]);
  check('…only that copy is countered: the other copy and the original resolve (2 damage)', l0 - op.you.life === 2, l0 - op.you.life);
}

console.log('a storm counterspell');
{
  const { t, g, op, cast, start, putIn } = pod(['Flusterstorm', 'Opt'], ['Shock']);
  cast(g, 'Opt');
  const m0 = g.you.life;
  const fl = putIn(g, 'Flusterstorm', 'hand');
  let done = false;
  g.pilot.respond = (v, st) => {
    if (done || !st.top || st.top.kind !== 'spell' || st.top.obj.def.name !== 'Shock') return null;
    v.you.pool.length = 0; for (let i = 0; i < 4; i++) v.you.pool.push('WUBRG');
    const info = v.castable(fl, 'hand');
    if (!info) return null;
    done = true;
    return { obj: fl, info, aim: st.top };
  };
  // exactly the one mana Shock costs: nothing is left to pay Flusterstorm's {1}
  const sh = putIn(op, 'Shock', 'hand');
  op.you.pool.length = 0; op.you.pool.push('WUBRG');
  op.cast(sh, op.castable(sh, 'hand'));
  for (const x of t.games) x.flush();
  check('Flusterstorm answers Shock after two spells this turn (Opt, Shock): it is copied twice', done && logOf(g).some(l => /copy Flusterstorm ×2 \(storm\)/.test(l)), logOf(g).filter(l => /storm/i.test(l)));
  check('…Shock\'s controller has no mana to pay {1}: Shock is countered and deals no damage', sh.zone === 'graveyard' && g.you.life === m0 && t.games.every(x => x.bf.every(o => !(o.damage > 0))), [sh.zone, g.you.life - m0]);
}

console.log('Weather the Storm: gain 3 life, storm');
{
  const { g, cast } = pod(['Weather the Storm', 'Opt', 'Shock'], []);
  cast(g, 'Opt'); cast(g, 'Shock');
  const m0 = g.you.life;
  cast(g, 'Weather the Storm');
  check('after two spells: 9 life', g.you.life - m0 === 9, g.you.life - m0);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
