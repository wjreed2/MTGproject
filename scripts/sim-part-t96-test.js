#!/usr/bin/env node
'use strict';
// T96: play-only gaps of verified top-5000 cards (a gap recorded on the card's own seat as the card pass plays it), made
// real. Table scripts/fixtures/parts/t96.json (cards: t96-cards.json), runner scripts/sim-part-p26-run.js; three seats.
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/t96.json');
const costOf = (c, seat, name) => { const g = c.G(seat), o = g.you.hand.find(x => x.def.name === name); if (!o) return null; for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); const info = g.castable(o, 'hand'); g.you.pool.length = 0; return info ? info.cost.generic : null; };
const why = (c, k) => { const { g, o } = c.bfRef(k); return o ? (o.home || g).cantAttackWhy(o) : 'gone'; };
const extra = {
  // Warden of Evos Isle: creature spells WITH FLYING cost {1} less
  drakeCosts1: c => { const n = costOf(c, 'me', 'Wind Drake'); return { ok: n === 1, det: n }; },          // {2}{U}
  merfolkCosts1: c => { const n = costOf(c, 'me', 'Coral Merfolk'); return { ok: n === 1, det: n }; },     // {1}{U}: no flying, not reduced
  opDrakeCosts2: c => { const n = costOf(c, 'op', 'Wind Drake'); return { ok: n === 2, det: n }; },        // another player's: not reduced
  // Stormtide Leviathan: creatures without flying or islandwalk can't attack (every seat's)
  giantCantAttack: c => { const w = why(c, 'op:Hill Giant'); return { ok: !!w && w !== 'gone', det: w }; },
  angelMayAttack: c => { const w = why(c, 'op:Serra Angel'); return { ok: !w, det: w }; },
  leviathanMayAttack: c => { const w = why(c, 'me:Stormtide Leviathan'); return { ok: !w, det: w }; },
  mountainIsIsland: c => { const { g, o } = c.bfRef('op2:Mountain'); const ok = !!o && ((o.home || g).chars(o).subtypes || o.def.subtypes || []).map(x => String(x).toLowerCase()).includes('island'); return { ok, det: o && (o.home || g).chars(o).subtypes }; },
  // Bothersome Quasit: the goaded creature an opponent controls can't block; one not goaded can
  giantGoaded: c => { const { o } = c.bfRef('op:Hill Giant'); return { ok: !!o && !!o.goad && o.goad.by === c.G('me'), det: o && o.goad && o.goad.by && o.goad.by.name }; },
  goadedCantBlock: c => { const a = c.bfRef('me:Bothersome Quasit').o, b = c.bfRef('op:Hill Giant').o; const ok = !!a && !!b && !c.t.canBlock(c.G('op'), b, c.G('me'), a); return { ok, det: ok }; },
  notGoadedBlocks: c => { const a = c.bfRef('me:Bothersome Quasit').o, b = c.bfRef('op2:Serra Angel').o; const ok = !!a && !!b && c.t.canBlock(c.G('op2'), b, c.G('me'), a); return { ok, det: ok }; },
};
process.exit(runTable(table, extra) ? 1 : 0);
