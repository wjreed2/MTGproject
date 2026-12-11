#!/usr/bin/env node
'use strict';
// Part test T4: keyword:paradigm (702.192a). "If this is the first time a spell you control with this spell's name has resolved
// this game, at the beginning of each of your precombat main phases for the rest of the game, create a copy of this object in
// exile. You may cast the copy without paying its mana cost" and "Exile this spell." Game#cast exiles it and records the name;
// Game#yourTurn queues the delayed trigger each precombat main phase; Game#castParadigm CASTS the copy (targets chosen as it is
// cast, "you may"). Rows: scripts/fixtures/parts/keyword_paradigm.json (runner scripts/sim-part-p26-run.js).
const path = require('path');
const fx = require('./fixtures/parts/keyword_paradigm-cards.json').cards;
const sim = require('../engine2/sim');
const table = require(process.argv[2] ? path.resolve(process.argv[2]) : './fixtures/parts/keyword_paradigm.json');
const defOf = name => { const c = fx.find(x => x.name === name); return sim.loadDeck({ name: 'T', commander: c.name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === name); };
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, a, b, c] = String(k).split(':');
  // run "turn:<seat>": the seat's whole turn (no attacks, no other spells: the pilot's main phase does nothing)
  if (kind === 'turn') return x => { const g = x.G(a); x.t.active = g; g.pilot.chooseAttackers = () => []; g.pilot.mainPhase = () => {}; g.yourTurn(false); x.settle(); x.t.active = x.G('me'); };
  // run "decline:<seat>": the seat's pilot does not cast a paradigm copy
  if (kind === 'decline') return x => { x.G(a).pilot.mayCast = () => false; };
  if (kind === 'life') return x => { const n = x.G(a).you.life; return { ok: n === +b, det: n }; };
  if (kind === 'exiled') return x => { const n = x.G(a).you.exile.filter(o => o.def.name === b).length; return { ok: n === +c, det: n }; };
  if (kind === 'ctr') return x => { const o = x.bfRef(a + ':' + b).o; const n = o ? (o.counters || {})['+1/+1'] || 0 : -1; return { ok: n === +c, det: n }; };
  if (kind === 'read') return () => { const d = defOf(a); const r = require('../engine2/sim/read/keyword').kw(d, 'paradigm'); const ps = [...require('./playtest-card-lock').partsOf(d)]; return { ok: !!r && !r.unread && ps.includes('keyword:paradigm') && !ps.some(p => /^words:/.test(p)), det: { r, ps } }; };
  return undefined;
} });
const { runTable } = require('./sim-part-p26-run');
process.exit(runTable(table, extra) ? 1 : 0);
