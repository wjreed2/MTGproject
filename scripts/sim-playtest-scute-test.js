#!/usr/bin/env node
'use strict';
// Scute Swarm with no cap on its copies (Will, 10 Dec): each land past the sixth doubles the swarm, past 64, and the AI
// takes the win with it: it swings when the swarm is lethal through the blockers. Real cards at a small table; no DB.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/create_token.json').cards.concat(require('./fixtures/playtest-cards.json').cards);

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = n => { const r = fx.find(x => x.name === n); if (!r) throw new Error('no fixture row: ' + n); return r; };
const deck = extra => sim.loadDeck({ name: 'T', commander: 'Grizzly Bears', cards: [Object.assign({}, row('Grizzly Bears'), { qty: 1 }), Object.assign({}, row('Scute Swarm'), { qty: 1 }), Object.assign({}, row('Hill Giant'), { qty: 4 }), Object.assign({}, row('Forest'), { qty: 60 })].concat(extra || []) });
function table(n) {
  const t = new Table(Array.from({ length: n }, (_, i) => ({ deck: deck(), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 9; x.turnSeq = 9; x.turnKey = 'y9'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  t.active = t.games[0];
  return t;
}
const lib = (g, n) => g.you.library.find(o => o.def.name === n);
const scutes = g => g.bf.filter(o => o.def.name === 'Scute Swarm');

// 1. Doubling past the old cap of 64.
{
  const t = table(2), g = t.games[0];
  for (let i = 0; i < 5; i++) g.move(lib(g, 'Forest'), 'battlefield');
  g.move(lib(g, 'Scute Swarm'), 'battlefield'); g.flush();
  const counts = [];
  for (let i = 0; i < 8; i++) { g.move(lib(g, 'Forest'), 'battlefield'); for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); counts.push(scutes(g).length); }
  check('each land from the sixth doubles the swarm: 2, 4, ... 256', counts.join() === '2,4,8,16,32,64,128,256', counts);
  check('…no cap recorded', ![...(g.skips.get('Scute Swarm') || [])].length, [...(g.skips.get('Scute Swarm') || [])]);
}

// 2. The AI swings with the swarm when it is lethal through blockers, and holds it when it is not.
function board(n, oppLife, giants, seats) {
  const t = table(seats || 2), g = t.games[0];
  const sw = lib(g, 'Scute Swarm'); g.move(sw, 'battlefield'); sw.sick = false;
  for (let i = 1; i < n; i++) { const o = g.createToken(sw.def); o.sick = false; }
  for (const o of t.games.slice(1)) { o.you.life = oppLife; for (let i = 0; i < giants; i++) { const h = lib(o, 'Hill Giant'); o.move(h, 'battlefield'); } }
  for (const x of t.games) x.flush();
  for (const o of g.bf) o.sick = false; t.active = g; g.phase = 'combat';
  return { t, g, att: g.pilot.chooseAttackers(g) };
}
{
  const { g, att } = board(64, 40, 4);
  check('64 Scutes into 40 life and four Hill Giants: every Scute attacks', att.filter(o => o.def.name === 'Scute Swarm').length === 64, att.length);
}
{
  const { g, att } = board(200, 20, 4, 4);
  const at = new Set(att.map(a => g.attackPlan && g.attackPlan.get(a)));
  check('200 Scutes against three opponents at 20 with four Hill Giants each: all attack, at every opponent', att.length === 200 && at.size === 3, { n: att.length, at: at.size });
}
{
  const { att } = board(4, 40, 4);
  check('4 Scutes into four Hill Giants and 40 life: they stay home (they would only die)', att.filter(o => o.def.name === 'Scute Swarm').length === 0, att.length);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
