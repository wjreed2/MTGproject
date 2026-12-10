#!/usr/bin/env node
'use strict';
// Part test P26: remove_counter. Table scripts/fixtures/parts/remove_counter.json, runner scripts/sim-part-p26-run.js;
// the reading is engine2/sim/read/remove_counter.js (e.rd).
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/remove_counter.json');
const extra = {
  // activate the k-th ability of a permanent and hold it on the stack (a later step answers it; then "resolve")
  holdActivate(c, st) {
    const { g, o } = c.bfRef(st.card); c.aimPilot(g, st);
    for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
    const rec = o.def.activated[st.k || 0], info = g.activatable(o, rec, st.x);
    c.t.running = true; g.activate(o, rec, info); g.you.pool.length = 0;
  },
};
process.exit(runTable(table, extra) ? 1 : 0);
