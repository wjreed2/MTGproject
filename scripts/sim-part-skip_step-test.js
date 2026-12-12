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
  // T68 "end the turn" (723): "playturn:<seat>" plays that player's whole turn; in its first main phase the row's st.during
  // actions happen first: { cast: "<seat>:<card>", hold: true (stays on the stack) } / { activate: "<seat>:<card>" }.
  // The events the active player's turn emitted are kept for "event:<seat>:<name>" / "noevent:<seat>:<name>".
  if (kind === 'playturn') return (c, st) => {
    since = new Map(c.t.games.map(h => [h, (h.log || []).length]));
    const A = c.G(seat), P = A.pilot, orig = P.mainPhase, emit0 = A.emit; let done = false;
    A.evs = []; A.emit = function (ev) { A.evs.push(ev); return emit0.apply(this, arguments); };
    P.mainPhase = function (g) {
      if (g === A && !done) { done = true; for (const act of st.during || []) doAct(c, act); }
      return orig.apply(this, arguments);
    };
    try { c.t.seatTurn(A); } finally { P.mainPhase = orig; A.emit = emit0; c.t.running = false; }
  };
  if (kind === 'event' || kind === 'noevent') return c => { const evs = c.G(seat).evs || []; const hit = evs.includes(w); return { ok: kind === 'event' ? hit : !hit, det: [...new Set(evs)].join(',') }; };
  if (kind === 'out') return c => ({ ok: !!c.G(seat).eliminated === (w !== 'no'), det: !!c.G(seat).eliminated });
  if (kind === 'power') return c => { const o = c.refOf(seat + ':' + rest[0]); const p = o && (o.home || c.G(seat)).chars(o).power; return { ok: p === +rest[1], det: p }; };
  if (kind === 'hand') return c => ({ ok: c.G(seat).you.hand.length === +w, det: c.G(seat).you.hand.length });
  if (kind === 'skips') return c => { const [step, n] = rest; const got = ((c.G(seat).skipNext || {})[step]) || 0; return { ok: got === +n, det: got }; };
  if (kind === 'said') return c => { const l = lines(c); return { ok: l.some(x => x.includes(w)), det: l.slice(0, 12) }; };
  if (kind === 'notsaid') return c => { const l = lines(c); return { ok: !l.some(x => x.includes(w)), det: l.filter(x => x.includes(w)) }; };
  return undefined;
} });
function doAct(c, act) {
  const ref = act.cast || act.activate, i0 = ref.indexOf(':'), g = c.G(ref.slice(0, i0)), name = ref.slice(i0 + 1);
  if (act.aims || act.aim) c.aimPilot(g, act);
  if (act.cast) {
    const o = g.you.hand.find(x => x.def.name === name) || c.put(ref, 'hand');
    for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG');
    const info = g.castable(o, 'hand'); if (!info) throw new Error(ref + ' cannot be cast');
    c.t.running = !!act.hold; g.cast(o, info); g.you.pool.length = 0;
  } else {
    const o = g.bf.find(x => x.def.name === name); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
    const rec = o.def.activated[act.k || 0], info = g.activatable(o, rec); if (!info) throw new Error(ref + ' cannot be activated');
    c.t.running = !!act.hold; g.activate(o, rec, info); g.you.pool.length = 0;
  }
}
process.exit(runTable(table, extra) ? 1 : 0);
