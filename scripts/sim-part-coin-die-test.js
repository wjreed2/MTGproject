#!/usr/bin/env node
'use strict';
// Part test P26c: flip_coin (705) and roll_die (706). Tables scripts/fixtures/parts/flip_coin.json and roll_die.json,
// runner scripts/sim-part-p26-run.js; the readings are engine2/sim/read/flip_coin.js and read/roll_die.js (e.rd).
// Steps: "run": "rng:<seat>:<r1,r2,…>" makes that player's next random numbers these (a coin is won when r < 1/2, or < 3/4
// with Krark's Thumb; a die shows 1 + floor(r × sides)), then the seeded generator again.
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/flip_coin.json');
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, seat, list] = String(k).split(':');
  if (kind === 'rng') return c => { const g = c.G(seat), q = list.split(',').map(Number), r0 = g.rng; g.rng = () => (q.length ? q.shift() : r0()); };
  if (kind === 'giantTapped') return c => { const { o } = c.bfRef('op:Hill Giant'); return { ok: !!o && o.tapped, det: o && o.tapped }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
