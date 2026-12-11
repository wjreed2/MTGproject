#!/usr/bin/env node
'use strict';
// Part test P25: gain_control (613.1b, 701.12 exchanges, 302.6, 800.4a, 903.9a). Table scripts/fixtures/parts/gain_control.json
// (cards scripts/fixtures/parts/p25-cards.json), runner scripts/sim-part-p26-run.js; the reading is
// engine2/sim/read/gain_control.js (e.rd). Checks named in the table:
//   "ctl:<seat>:<Card>:<seat2>"     the permanent <seat> owns is on the battlefield under <seat2>'s control
//   "sick:<seat>:<Card>:<0|1>"      it is (1) / is not (0) summoning sick for its controller (haste counts as not sick)
//   "tapped:<seat>:<Card>:<0|1>"    it is tapped / untapped
//   "on:<seat>:<Wearer>:<seat>:<Host>" and "ctl" of the wearer: Auras and Equipment stay, under their own controller
// Steps "run": "out:<seat>", "steal:…", "actHold:…" (below) that player leaves the game (800.4a); "aimedBy:<seat>:<Source>:<objSeat>:<Obj>:<casterSeat>"
// fires the source's first trigger as if <casterSeat>'s spell had targeted the object.
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/gain_control.json');
const extra = new Proxy({}, { get: (_, k) => {
  const p = String(k).split(':'), kind = p[0];
  const findOwned = (c, seat, name) => { const own = c.G(seat); for (const h of c.t.games) for (const o of h.bf) { const real = o.stolen ? o.stolen.card : o; if ((o.def.name === name || (real.def && real.def.name === name)) && ((o.stolen ? o.stolen.from : (o.owner || h)) === own || (!o.stolen && h === own))) return o; } return null; };
  if (kind === 'ctl') return c => { const o = findOwned(c, p[1], p[2]); const want = c.G(p[3]); return { ok: !!o && (o.home || want) === want && o.zone === 'battlefield', det: o ? (o.home ? o.home.name : '?') : 'not on the battlefield' }; };
  if (kind === 'sick') return c => { const o = findOwned(c, p[1], p[2]); if (!o) return { ok: false, det: 'gone' }; const h = o.home; const sick = !!o.sick && !h.hasKw(o, 'haste'); return { ok: sick === (p[3] === '1'), det: { sick: o.sick, haste: h.hasKw(o, 'haste') } }; };
  if (kind === 'tapped') return c => { const o = findOwned(c, p[1], p[2]); return { ok: !!o && !!o.tapped === (p[3] === '1'), det: o ? o.tapped : 'gone' }; };
  if (kind === 'on') return c => { const w = findOwned(c, p[1], p[2]), h = findOwned(c, p[3], p[4]); return { ok: !!w && !!h && w.attachedTo === h, det: w ? (w.attachedTo ? w.attachedTo.def.name : 'nothing') : 'gone' }; };
  if (kind === 'out') return c => { c.t.eliminate(c.G(p[1]), 'test: leaves the game'); };
  // P25b: "steal:<seat>:<Card>:<toSeat>" <toSeat> takes control of it (the source changes controller); "actHold:<seat>:<Card>:<k>:<objSeat>:<Obj>"
  // activates its k-th ability aimed at the object and leaves it on the stack (a { "resolve": true } step resolves it)
  if (kind === 'steal') return c => { const o = findOwned(c, p[1], p[2]); c.G(p[3]).takeControl(o, {}); };
  if (kind === 'actHold') return c => { const o = findOwned(c, p[1], p[2]), g = o.home, aim = findOwned(c, p[4], p[5]); g.pilot.chooseEnemyTargets = (gg, cs) => cs.filter(x => x === aim); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const rec = o.def.activated[+p[3]]; const info = g.activatable(o, rec); c.t.running = true; g.activate(o, rec, info); g.you.pool.length = 0; };
  // P25c: "dmg:<seat>:<Source>:<seat2>:<Creature>:<n>" the source deals n damage to the creature (a real damage event), then the stack resolves
  if (kind === 'dmg') return c => { const src = findOwned(c, p[1], p[2]), o = findOwned(c, p[3], p[4]); (src.home || c.G(p[1])).damageCreature(o, +p[5], src); c.t.settle(); c.t.resolveAll ? c.t.resolveAll() : null; };
  if (kind === 'aimedBy') return c => { const src = findOwned(c, p[1], p[2]), obj = findOwned(c, p[3], p[4]); const g = src.home; g.queue.push({ src, rec: src.def.triggers[0], evt: { obj, controller: 'you', caster: c.G(p[5]) } }); };
  return undefined;
} });
process.exitCode = runTable(table, extra) ? 1 : 0;
