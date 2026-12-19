#!/usr/bin/env node
'use strict';
// The AI cashes in a permanent that sacrifices itself for tokens when it makes two or more (pilot.js abilityOptions
// tokenSac): Crowded Crypt ("{4}{B}{B}, {T}, Sacrifice this artifact: Create a 2/2 black Zombie creature token with decayed
// for each corpse counter on this artifact"). Not with no counters (an older note: it activated with 0), not with one.
// Real cards at a small table; no DB.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-wz.json').cards.concat(require('./fixtures/playtest-cards.json').cards);

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = n => fx.find(x => x.name === n);
const deck = () => sim.loadDeck({ name: 'T', commander: 'Grizzly Bears', cards: [Object.assign({}, row('Grizzly Bears'), { qty: 1 }), Object.assign({}, row('Crowded Crypt'), { qty: 1 }), Object.assign({}, row('Swamp'), { qty: 40 })] });
function run(corpse, lands) {
  const t = new Table([0, 1].map(i => ({ deck: deck(), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const g = t.games[0]; t.active = g;
  const cc = g.you.library.find(o => o.def.name === 'Crowded Crypt'); g.move(cc, 'battlefield');
  for (let i = 0; i < lands; i++) g.move(g.you.library.find(o => o.def.name === 'Swamp'), 'battlefield');
  if (corpse) cc.counters = { corpse };
  g.flush(); g.pilot.mainPhase(g); for (const x of t.games) x.flush();
  return { cc, tokens: g.bf.filter(o => o.isToken) };
}
{ const r = run(0, 8); check('no corpse counters: it stays (nothing to make)', r.cc.zone === 'battlefield' && !r.tokens.length); }
{ const r = run(1, 8); check('one counter: not worth the card', r.cc.zone === 'battlefield' && !r.tokens.length); }
{ const r = run(3, 8); check('three counters and the mana: cashed in for three 2/2 Zombies with decayed', r.cc.zone === 'graveyard' && r.tokens.length === 3 && r.tokens.every(o => o.def.name === 'Zombie'), [r.cc.zone, r.tokens.map(o => o.def.name)]); }
{ const r = run(3, 5); check('three counters but only five lands ({4}{B}{B} and its own tap): it waits', r.cc.zone === 'battlefield' && !r.tokens.length, r.cc.zone); }

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
