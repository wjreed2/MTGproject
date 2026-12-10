#!/usr/bin/env node
'use strict';
// Part test P26c: skip_step (500.11, 614.10). Table scripts/fixtures/parts/skip_step.json, runner scripts/sim-part-p26-run.js;
// the reading is engine2/sim/read/skip_step.js (e.rd, def.skipStatic). Checks named in the table:
//   "skips:<seat>:<step>:<n>"   the player has n of that step still to skip
//   "said:<seat>:<words>"        the player's log says it (since the last "mark")
//   "notsaid:<seat>:<words>"
// Steps: "run": "extra:<seat>" gives the player an extra turn after the next turn played; "run": "turn:<seat>" plays that player's whole turn at the table (Table#seatTurn); "run": "mark" notes where the logs are.
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/skip_step.json');
let since = new Map();
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, seat, ...rest] = String(k).split(':'), w = rest.join(':');
  const lines = c => (c.G(seat).log || []).slice(since.get(c.G(seat)) || 0).map(l => l.text || String(l));
  if (kind === 'mark') return c => { since = new Map(c.t.games.map(h => [h, (h.log || []).length])); };
  if (kind === 'turn') return c => { since = new Map(c.t.games.map(h => [h, (h.log || []).length])); c.t.seatTurn(c.G(seat)); };
  if (kind === 'extra') return c => { const h = c.G(seat); h.you.extraTurns = (h.you.extraTurns || 0) + 1; (c.t.extraOrder = c.t.extraOrder || []).push(h); };
  if (kind === 'skips') return c => { const [step, n] = rest; const got = ((c.G(seat).skipNext || {})[step]) || 0; return { ok: got === +n, det: got }; };
  if (kind === 'said') return c => { const l = lines(c); return { ok: l.some(x => x.includes(w)), det: l.slice(0, 12) }; };
  if (kind === 'notsaid') return c => { const l = lines(c); return { ok: !l.some(x => x.includes(w)), det: l.filter(x => x.includes(w)) }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
