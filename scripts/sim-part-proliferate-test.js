#!/usr/bin/env node
'use strict';
// Part test P26b: proliferate (701.34). Table scripts/fixtures/parts/proliferate.json, runner scripts/sim-part-p26-run.js;
// the reading is engine2/sim/read/proliferate.js (e.rd); the choice is pilot.chooseProliferate (human.js asks the person).
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/proliferate.json');
let ajani0 = null;
const extra = {
  poison(c, st) { c.G(st.seat).you.poison = st.n; },
  ajaniUp(c) { const { o } = c.bfRef('me:Ajani Goldmane'); const n = o && o.counters && o.counters.loyalty; return { ok: n === 5, det: n }; },
  op4poison(c) { const n = c.G('op').you.poison; return { ok: n === 4, det: n }; },
};
process.exit(runTable(table, extra) ? 1 : 0);
