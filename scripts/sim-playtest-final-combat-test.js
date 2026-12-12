#!/usr/bin/env node
'use strict';
// The combat that ends the game: combat damage is dealt all at once (510.2), so every unblocked attacker deals its damage
// even when the first ones were already enough, and lifelink counts all of it. Found in a game Will played (9 Dec): the
// life line read "31 -> 0" with 36 dealt and the last attackers never dealt theirs. Real cards at a small table; no DB.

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

console.log('the last opponent goes below 0');
{
  const r = fight(['Craw Wurm x3', 'Memnite'], [], 10);
  check('10 life, 6 + 6 + 6 + 1 unblocked: every attacker deals its damage, life is -9', r.life === -9 && r.dead, r);
}
{
  const r = fight(['Craw Wurm x2'], [], 20);
  check('not lethal: unchanged (20 - 12 = 8, still in the game)', r.life === 8 && !r.dead, r);
}
{
  const r = fight(['Craw Wurm x2'], [], 12);
  check('exactly lethal: 0, out of the game', r.life === 0 && r.dead, r);
}

console.log('a lifelink attacker in the middle of the line');
{
  const r = fight(['Craw Wurm x2', 'Deep-Cavern Bat', 'Hill Giant'], [], 10);
  check('10 life, 6 + 6 + 1 (lifelink) + 3: the attackers after the lifelinker still deal theirs, life is -6', r.life === -6 && r.dead, r);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
