#!/usr/bin/env node
'use strict';
// T258: "They each deal damage equal to their power to target creature" after an effect that targeted one or two of your
// creatures (Terrific Team-Up, Coordinated Clobbering, Tandem Takedown): each of those creatures deals its own damage (its
// own power, it is the source: 120.1); the spell deals none.
// Real rows and CardIRs from scripts/fixtures/parts/t258-cards.json; three seats; each row pays a real spell's cost.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/t258-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 6 }))) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob && zone === 'hand') { const h = g.you.hand.find(x => x.def.name === name); if (h) return h; } if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const cast = (g, o) => { const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return !!info; };
const others = [['Hill Giant'], ['Hill Giant']];



const Game = require('../engine2/sim/game').Game || require('../engine2/sim/game');
const log = [];
{ const P = (Game.prototype || Object.getPrototypeOf(sim)); const orig = P.damageCreature; P.damageCreature = function (o, n, s, info) { log.push([s && s.def && s.def.name, n, o.def.name]); return orig.call(this, o, n, s, info); }; }
const lands = (g, put, n) => { for (let i = 0; i < n; i++) put(g, 'Mountain'); };
const pick = (me, list) => { me.pilot.chooseCreatures = (g, cs, n) => list.filter(o => cs.includes(o)).slice(0, n); };
const dealt = () => log.map(x => x.join(':')).sort();

const one = (g, n) => g.filter(x => x[0] === n);
console.log('Terrific Team-Up: the creature(s) it pumps each deal their own power (pumped) to the opposing creature; the spell deals none');
{
  const { g, put } = pod([['Terrific Team-Up', 'Forest x6'], ['Serra Angel'], ['Hill Giant']]);
  const me = g[0]; for (let i = 0; i < 4; i++) put(me, 'Forest');
  const hg = put(me, 'Hill Giant'), gb = put(me, 'Grizzly Bears');
  const sa = put(g[1], 'Serra Angel'), o2 = put(g[2], 'Hill Giant');
  const pw0 = new Map([hg, gb].map(o => [o, me.chars(o).power]));
  log.length = 0;
  const ok = cast(me, put(me, 'Terrific Team-Up', 'hand'));
  const pumped = [hg, gb].filter(o => me.chars(o).power > pw0.get(o));
  check('cast; one damage event per pumped creature, each its own pumped power, all to Serra Angel; none from the spell; no damage gap',
    ok && pumped.length >= 1 && log.length === pumped.length && pumped.every(o => log.some(x => x[0] === o.def.name && x[1] === pw0.get(o) + 1 && x[2] === 'Serra Angel')) && !one(log, 'Terrific Team-Up').length && !gaps(me, 'Terrific Team-Up').some(x => /damage|source/.test(x)), [ok, pumped.map(o => o.def.name), log, gaps(me, 'Terrific Team-Up')]);
  check('my creatures and the third seat untouched', !hg.damage && !gb.damage && !o2.damage, [hg.damage, gb.damage, o2.damage]);
}
console.log('Coordinated Clobbering: the tapped creature(s) each deal their power to the opponent\'s creature');
{
  const { g, put } = pod([['Coordinated Clobbering', 'Raging Goblin', 'Forest x4'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Forest'); put(me, 'Forest');
  const gb = put(me, 'Grizzly Bears'), rg = put(me, 'Raging Goblin');
  const tg = put(g[1], 'Hill Giant'), other = put(g[2], 'Hill Giant');
  log.length = 0;
  const ok = cast(me, put(me, 'Coordinated Clobbering', 'hand'));
  const tapped = [gb, rg].filter(o => o.tapped);
  check('one damage event per tapped creature, each its own power, to P2\'s Hill Giant; the third seat untouched; no gap',
    ok && tapped.length >= 1 && log.length === tapped.length && tapped.every(o => log.some(x => x[0] === o.def.name && x[1] === me.chars(o).power && x[2] === 'Hill Giant')) && !other.damage && !gaps(me, 'Coordinated Clobbering').length, [ok, tapped.map(o => o.def.name), log, gaps(me, 'Coordinated Clobbering')]);
}
console.log('Tandem Takedown: up to two of mine get +1/+0; each deals its own power to one other target');
{
  const { g, put } = pod([['Tandem Takedown', 'Forest x4'], ['Serra Angel'], ['Hill Giant']]);
  const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Forest');
  const gb = put(me, 'Grizzly Bears'), hg = put(me, 'Hill Giant');
  const sa = put(g[1], 'Serra Angel'), other = put(g[2], 'Hill Giant');
  log.length = 0;
  const ok = cast(me, put(me, 'Tandem Takedown', 'hand'));
  const names = log.map(x => x[0] + ':' + x[1]).sort().join(',');
  check('two damage events, Grizzly Bears 3 and Hill Giant 4, the same recipient (not one of them); none from the spell',
    ok && names === 'Grizzly Bears:3,Hill Giant:4' && log[0][2] === log[1][2] && sa.zone !== 'battlefield' && !gaps(me, 'Tandem Takedown').length, [ok, log, sa.zone, gaps(me, 'Tandem Takedown')]);
  check('the third seat untouched', !other.damage);
}
console.log('Tandem Takedown with one creature of mine: only it deals damage (3)');
{
  const { g, put } = pod([['Tandem Takedown', 'Forest x4'], ['Walking Corpse'], ['Hill Giant']]);
  const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Forest');
  const gb = put(me, 'Grizzly Bears');
  const wc = put(g[1], 'Walking Corpse');
  log.length = 0;
  const ok = cast(me, put(me, 'Tandem Takedown', 'hand'));
  check('one damage event, Grizzly Bears 3 to Walking Corpse', ok && log.length === 1 && log[0].join(':') === 'Grizzly Bears:3:Walking Corpse' && wc.zone !== 'battlefield', [ok, log]);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
