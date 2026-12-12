#!/usr/bin/env node
'use strict';
// Part test P46: mill (701.17), scry (701.22), surveil (701.25) and their triggers. Table scripts/fixtures/parts/mill.json,
// runner scripts/sim-part-p26-run.js; the readings are engine2/sim/read/mill.js, read/scry.js (+ read/surveil.js), e.rd.
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/mill.json');
const names = cs => cs.map(o => o.def.name);
const extra = {
  bottom: (c, st) => { const L = c.G(st.seat || 'me').you.library; const got = names(L.slice(L.length - st.bottom.length)); const ok = st.ordered ? JSON.stringify(got) === JSON.stringify(st.bottom) : got.slice().sort().join() === st.bottom.slice().sort().join(); return { ok, det: got }; },
  topIs: (c, st) => { const L = c.G(st.seat || 'me').you.library; const got = names(L.slice(0, st.topIs.length)); return { ok: JSON.stringify(got) === JSON.stringify(st.topIs), det: got }; },
  oneBack: c => { const g = c.G('me'); const n = g.bf.filter(o => ['Hill Giant', 'Llanowar Elves'].includes(o.def.name)).length; return { ok: n === 1, det: n }; },
  oneToken: c => { const g = c.G('me'); const n = g.bf.filter(o => o.isToken).length; return { ok: n === 1, det: g.bf.filter(o => o.isToken).map(o => o.def.name) }; },
};
process.exit(runTable(table, extra) ? 1 : 0);
