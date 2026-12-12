#!/usr/bin/env node
'use strict';
// Part test P26b: fight (701.14). Table scripts/fixtures/parts/fight.json, runner scripts/sim-part-p26-run.js; the reading
// is engine2/sim/read/fight.js (e.rd). Also rows for "deals damage equal to its power" (one-sided: the damage part).
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/fight.json');
const dmg = (c, k, n) => { const { o } = c.bfRef(k); return { ok: !!o && (o.damage || 0) === n, det: o ? o.damage : 'gone' }; };
const extra = {
  wurmDmg3: c => dmg(c, 'me:Craw Wurm', 3),
  wurmNoDmg: c => dmg(c, 'me:Craw Wurm', 0),
  giantNoDmg: c => dmg(c, 'me:Hill Giant', 0),
  giantDmg1: c => dmg(c, 'op:Hill Giant', 1),
  giantDmg2: c => dmg(c, 'op:Hill Giant', 2),
  giant2Dmg2: c => dmg(c, 'op2:Hill Giant', 2),
  opWurmNoDmg: c => dmg(c, 'op:Craw Wurm', 0),
  wurmPow7: c => { const { o, g } = c.bfRef('me:Craw Wurm'); const p = o && (o.home || g).chars(o).power; return { ok: p === 7, det: p }; },
  wurmPow6: c => { const { o, g } = c.bfRef('me:Craw Wurm'); const p = o && (o.home || g).chars(o).power; return { ok: p === 6, det: p }; },
  yetiDmg3: c => dmg(c, 'me:Karplusan Yeti', 3),
};
process.exit(runTable(table, extra) ? 1 : 0);
