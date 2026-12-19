#!/usr/bin/env node
'use strict';
// P32: the costs of spells. A card's own cost lines (def.additional, def.alternative) and the effects that change what a
// spell costs (cost_reduction, cost_increase), read once by engine2/sim/read/cost.js. Two halves, both driven by the
// table in scripts/fixtures/parts/cost.json (real cards, rows + CardIRs):
//   reads: each row names a card and what the reader must make of its cost line or cost effect;
//   plays: each row is a scenario at a two-seat table, played by the engine (Game#castable / #cast / #spellCost, the
//          person's seat through live/legal.js, the AI through pilot.js), with the outcome the rules give.
// An activated ability's own cost is P11's (scripts/sim-part-activated-test.js).

const path = require('path');
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RC = require('../engine2/sim/read/cost');
const L = require('../engine2/live/legal');
const FX = require(path.resolve(/\.json$/.test(process.argv[2] || '') ? process.argv[2] : path.join(__dirname, 'fixtures/parts/cost.json')));
const fx = FX.cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const LANDS = ['Island', 'Swamp', 'Forest', 'Plains', 'Mountain', 'Wastes'];
const deckOf = (names, cmd) => ({ name: 'T', commander: cmd || 'Grizzly Bears', cards: [...new Set([cmd || 'Grizzly Bears', ...names])].filter(n => !LANDS.includes(n)).map(n => Object.assign({}, row(n), { qty: 1 })).concat(LANDS.map(n => Object.assign({}, row(n), { qty: 12 }))) });
const defOf = name => { const d = sim.loadDeck(deckOf([name])); return d.unique.find(x => x.name === name || x.frontName === name || String(x.name).split(' // ')[0] === name); };

/** A two-seat table, seat 0 the one under test, its main phase, an empty hand. */
function pod(mine, theirs, o) {
  o = o || {};
  const seats = [mine, theirs || []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l, i === 0 ? o.cmd : null)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; }
  const [g, op] = t.games;
  t.active = o.active === 'op' ? op : g;
  const putIn = (h, name, zone, opts) => {
    const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name || String(x.def.name).split(' // ')[0] === name)).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    h.move(ob, zone || 'battlefield'); if ((zone || 'battlefield') === 'battlefield') ob.sick = false; return ob;
  };
  for (const h of t.games) { for (const c of h.you.hand.slice()) h.move(c, 'library'); }
  const lands = (h, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(putIn(h, name)); h.flush(); h.dirty(); return out; };
  for (const x of t.games) x.flush();
  return { t, g, op, putIn, lands };
}
const logOf = g => g.log.map(l => l.text || String(l));
const costStr = c => (c ? `${c.generic}${(c.pips || []).join('')}${c.life ? ' +' + c.life + 'life' : ''}` : 'null');

// ── reads ────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('reads: what read/cost.js makes of each cost line and cost effect');
for (const r of FX.reads || []) {
  const d = defOf(r.card);
  if (!d) { check(`${r.card}: in the fixture`, false); continue; }
  let rd = null;
  if (r.line === 'additional') rd = (d.additional || []).map(ac => RC.additional(ac, d)).find(x => !r.want.pay || x.pay === r.want.pay || x.kind === r.want.kind) || RC.additional((d.additional || [])[0], d);
  else if (r.line === 'alternative') rd = (d.alternative || []).map(a => RC.alternative(a, d)).find(x => x.kind === r.want.kind) || RC.alternative((d.alternative || [])[0], d);
  else {
    const effs = []; const walk = (es, a) => { for (const e of es || []) { if (!e) continue; if (e.op === r.line) effs.push([e, a]); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a); } };
    for (const a of d.abilities || []) walk(a.effects, a);
    const all = effs.map(([e, a]) => RC.read(e, a, d));
    rd = all.find(x => Object.keys(r.want).every(k => k === 'unread' ? !!x.unread === r.want.unread : JSON.stringify(x[k]) === JSON.stringify(r.want[k]))) || all[0];
  }
  const ok = rd && Object.keys(r.want).every(k => k === 'unread' ? !!rd.unread === r.want.unread : JSON.stringify(rd[k]) === JSON.stringify(r.want[k]));
  check(`${r.variation}: ${r.card} (${r.line})`, ok, rd);
}

module.exports = { pod, check, logOf, costStr, defOf };
if (require.main === module) {
  require('./sim-part-cost-plays')({ pod, check, logOf, costStr, defOf, L, RC });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
