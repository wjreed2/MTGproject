#!/usr/bin/env node
'use strict';
// Part test P26c: goad (701.15). Table scripts/fixtures/parts/goad.json, runner scripts/sim-part-p26-run.js; the reading is
// engine2/sim/read/goad.js (e.rd). Checks are named in the table:
//   "goaded:<seat:Card>:<goading seat>[:forever]"  it is goaded by that player (for the rest of the game)
//   "free:<seat:Card>"                              it is not goaded and need not attack
//   "must:<seat:Card>"                              it must attack this combat if able
//   "attacks:<seat:Card>:<seat>"                    its controller's forced attack sends it at that player
// Step "run": "turn:<seat>" begins that player's turn at the table (goad "until your next turn" ends, 701.15a).
const { runTable } = require('./sim-part-p26-run');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/goad.json');
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, seat, name, a, b] = String(k).split(':'), ref = seat + ':' + name;
  if (kind === 'holdFire') return c => { const { g, o } = c.bfRef(ref); c.t.running = true; g.queue.push({ src: o, rec: o.def.triggers[0], evt: { obj: o, controller: 'you' } }); for (const x of c.t.games) x.flush(); c.t.settle(); };
  if (kind === 'goadedTok') return c => { const g = c.G(seat), tk = g.bf.filter(o => o.isToken && g.isCreature(o)); return { ok: tk.length > 0 && tk.every(o => o.goad && o.goad.forever && o.goad.by === c.G('me')), det: tk.map(o => o.def.name + ':' + !!o.goad) }; };
  if (kind === 'turn') return c => { c.t._beginTurn(c.G(seat)); };
  if (kind === 'goaded') return c => { const { o } = c.bfRef(ref); const by = c.G(a); return { ok: !!o && !!o.goad && o.goad.by === by && (b !== 'forever' || o.goad.forever), det: o ? o.goad && { by: o.goad.by.name, forever: o.goad.forever } : 'gone' }; };
  if (kind === 'free') return c => { const { o } = c.bfRef(ref); return { ok: !!o && !o.goad && !(o.home || c.G(seat)).mustAttackNow(o), det: o ? !!o.goad : 'gone' }; };
  if (kind === 'must') return c => { const { o } = c.bfRef(ref); return { ok: !!o && (o.home || c.G(seat)).mustAttackNow(o), det: o ? 'no' : 'gone' }; };
  if (kind === 'attacks') return c => { const { o } = c.bfRef(ref); if (!o) return { ok: false, det: 'gone' }; const h = o.home || c.G(seat); h.attackPlan = null; const out = h.forceGoaded([]); const p = h.attackPlan && h.attackPlan.get(o); return { ok: out.includes(o) && !!p && p.game === c.G(a), det: p ? p.game.name : 'not attacking' }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
