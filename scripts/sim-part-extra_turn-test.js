#!/usr/bin/env node
'use strict';
// Part test P26c: extra_turn (500.7, 500.8). Table scripts/fixtures/parts/extra_turn.json, runner scripts/sim-part-p26-run.js;
// the reading is engine2/sim/read/extra_turn.js (e.rd). Checks named in the table:
//   "extras:<seat>:<n>"     the player has n extra turns to take
//   "seq:<seat,seat,...>"  the turns taken in the last "turn" step, in order (extra ones included)
//   "upkeeps:<seat>:<n>"    upkeep steps (upkeep events) the player had since the last "mark"
// Steps: "run": "runEff:<seat>:<Card>" runs its first trigger's effects; "run": "turn:<seat>" plays that player's turn and the extra turns after it (Table#seatTurn); "run": "mark".
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/extra_turn.json');
let seq = [], ups = new Map(), drs = new Map();
const hook = c => { for (const h of c.t.games) if (!h._p26hook) { h._p26hook = true; const y = h.yourTurn.bind(h); h.yourTurn = x => { seq.push(c.SEATS[c.t.games.indexOf(h)]); return y(x); }; const em = h.emit.bind(h); h.emit = (ev, o) => { if (ev === 'upkeep') ups.set(h, (ups.get(h) || 0) + 1); if (ev === 'draw_step' && c.t.active === h) drs.set(h, (drs.get(h) || 0) + 1); return em(ev, o); }; } };
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, seat, n] = String(k).split(':');
  if (kind === 'mark') return c => { hook(c); ups = new Map(); drs = new Map(); };
  // T15: "draws:<seat>:<n>" draw steps since the last mark; "enchantP:<seat>:<Card>:<player seat>" the Aura enchants that player
  if (kind === 'draws') return c => { const got = drs.get(c.G(seat)) || 0; return { ok: got === +n, det: got }; };
  if (kind === 'enchantP') return c => { const [, , card, who] = String(k).split(':'); const { o } = c.bfRef(seat + ':' + card); o.enchantsPlayer = c.G(who); };
  if (kind === 'turn') return c => { hook(c); seq = []; c.t.seatTurn(c.G(seat)); };
  // the card's first triggered ability's effects, run as it resolves (its trigger condition is another part's)
  if (kind === 'runEff') return c => { const { g, o } = c.bfRef(seat + ':' + n); require('../engine2/sim/effects').run(g, o.def.triggers[0].a.effects, { src: o, trigger: true, rec: o.def.triggers[0], abilityText: o.def.triggers[0].a.text }); };
  if (kind === 'extras') return c => { const got = c.G(seat).you.extraTurns; return { ok: got === +n, det: got }; };
  if (kind === 'seq') return () => ({ ok: seq.join(',') === seat, det: seq.join(',') });
  if (/^life\d+$/.test(kind)) return c => { const got = c.G(seat).you.life; return { ok: got === +kind.slice(4), det: got }; };
  if (kind === 'upkeeps') return c => { const got = ups.get(c.G(seat)) || 0; return { ok: got === +n, det: got }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
