#!/usr/bin/env node
'use strict';
// The AI as defender (pilot.js chooseBlocks): when the blocks it likes best (eat a small attacker for free) would leave
// it dead, it gives them up and blocks to stay alive. Found in a game Will played (9 Dec): Wilhelt at 31 blocked a
// 1-power creature and took lethal from the rest. Real cards at a small table; no DB.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-ig.json').cards.concat(require('./fixtures/playtest-cards.json').cards, require('./fixtures/playtest-cards-jy.json').cards, require('./fixtures/playtest-cards-h1.json').cards);

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat([Object.assign({}, row('Forest'), { qty: 30 })]) });
/** Seat 0 attacks seat 1 (the AI under test) with `att`; seat 1 has `def` untapped and `life`. Returns what happened. */
function fight(att, def, life) {
  const seats = [att, def].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 4; x.turnSeq = 4; x.turnKey = 'y4'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const [ag, dg] = t.games;
  const put = (g, n) => { const m = / x(\d+)$/.exec(n), name = m ? n.slice(0, m.index) : n, out = []; for (let i = 0; i < (m ? +m[1] : 1); i++) { const ob = g.you.library.find(x => x.def.name === name); g.move(ob, 'battlefield'); ob.sick = false; out.push(ob); } return out; };
  const as = [].concat(...att.map(n => put(ag, n))), ds = [].concat(...def.map(n => put(dg, n)));
  dg.you.life = life; for (const p of ag.opps) if (p.game === dg) p.life = life;
  for (const x of t.games) x.flush();
  let blocks = null; const cb = dg.pilot.chooseBlocks.bind(dg.pilot);
  dg.pilot.chooseBlocks = (g, attackers, info) => { blocks = cb(g, attackers, info); return blocks; };
  const opp = ag.opps.find(p => p.game === dg);
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(as.map(a => [a, opp])); return as; };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush(); t.settle(); ag.flush();
  const blockedNames = blocks ? [...blocks.keys()].map(a => a.def.name) : [];
  return { blockedNames, life: dg.you.life, dead: !!dg.eliminated || dg.you.life <= 0 };
}

console.log('one blocker, a big attacker and a small one');
{
  const r = fight(['Craw Wurm', 'Memnite'], ['Hill Giant'], 20);
  check('at 20 life: Hill Giant eats the Memnite for free (the value block)', r.blockedNames.join() === 'Memnite' && r.life === 14, r);
}
{
  const r = fight(['Craw Wurm', 'Memnite'], ['Hill Giant'], 6);
  check('at 6 life the Craw Wurm alone is lethal: it blocks the Wurm and lives at 5', r.blockedNames.join() === 'Craw Wurm' && r.life === 5 && !r.dead, r);
}
{
  const r = fight(['Craw Wurm x2', 'Memnite'], ['Hill Giant'], 12);
  check('at 12 facing 6 + 6 + 1: eating the Memnite leaves 12 (dead); blocking a Wurm leaves 7, it lives at 5', r.blockedNames.join() === 'Craw Wurm' && r.life === 5 && !r.dead, r);
}
{
  const r = fight(['Craw Wurm x2', 'Memnite'], ['Hill Giant'], 7);
  check('at 7 facing 13 with one blocker: dead whatever it does, so it keeps the block that at least kills something', r.blockedNames.join() === 'Memnite' && r.dead, r);
}
console.log('two blockers');
{
  const r = fight(['Craw Wurm x2', 'Memnite'], ['Hill Giant', 'Memnite'], 6);
  check('at 6 facing 13 with two blockers: one on the Memnite and one chump still leaves 6 (dead); both Wurms are blocked, it takes 1', r.blockedNames.sort().join() === 'Craw Wurm,Craw Wurm' && r.life === 5 && !r.dead, r);
}
{
  const r = fight(['Craw Wurm x2', 'Memnite'], ['Hill Giant', 'Memnite'], 7);
  check('at 7 the usual blocks already keep it alive (Memnite eaten, one Wurm chumped): unchanged', r.blockedNames.sort().join() === 'Craw Wurm,Memnite' && r.life === 1 && !r.dead, r);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
