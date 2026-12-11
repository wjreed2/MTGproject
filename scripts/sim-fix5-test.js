#!/usr/bin/env node
'use strict';
// FIX5 (DET5's faults fixed at the root): target candidate lists pass the target's own filter (D16), counted / compound
// sacrifice costs (D17), 'that card's mana value' after a discard (D15), 'if that creature would die this turn, exile it
// instead'. Table scripts/fixtures/parts/fix5.json, runner scripts/sim-part-p26-run.js, card rows fixtures/parts/fix5-cards.json.
// Extra steps / checks:
//   run "offer:<seat>"                  record every list of permanents the seat's pilot is offered from now on
//   "offered:<seat>:<Card>:yes|no"      that permanent was (or was never) in a list offered to the seat
//   "canact:<seat>:<Card>:yes|no[:gy]"  its first activated ability (graveyard ability with :gy) can be activated now
//   run "gyact:<seat>:<Card>"           activate its first graveyard ability (mana given)
//   "askedN:<what>:<n>"                 the person was asked that question n times
const { runTable } = require('./sim-part-p26-run');
const P = require('path');
const table = require(P.resolve(__dirname, 'fixtures/parts/fix5.json'));
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, a, b, c, d] = String(k).split(':');
  if (kind === 'offer') return x => { const g = x.G(a), pl = g.pilot; x.t._offered = x.t._offered || [];
    for (const key of Object.keys(pl).concat(Object.getOwnPropertyNames(Object.getPrototypeOf(pl) || {}))) { const f = pl[key]; if (!/^choose/.test(key) || typeof f !== 'function' || f._fx5) continue;
      const w = function (...args) { for (const arr of args) if (Array.isArray(arr) && arr.some(o => o && o.def && o.zone === 'battlefield')) x.t._offered.push(arr.slice()); return f.apply(this, args); }; w._fx5 = true; pl[key] = w; } };
  if (kind === 'offered') return x => { const o = x.bfRef(a + ':' + b).o; if (!o) return { ok: false, det: 'not on the battlefield' }; const seen = (x.t._offered || []).some(l => l.includes(o));
    return { ok: c === 'yes' ? seen : !seen, det: (x.t._offered || []).map(l => l.map(q => q.def.name).join(',')).join(' / ') || 'nothing offered' }; };
  if (kind === 'canact') return x => { const f = x.find(a + ':' + b), g = x.G(a); if (!f) return { ok: false, det: 'not found' };
    for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG');
    let info = null; try { info = d === 'gy' ? g.graveyardActivatable(f.o, f.o.def.gyAbilities ? f.o.def.gyAbilities[0] : null) : g.activatable(f.o, f.o.def.activated[0]); } finally { g.you.pool.length = 0; }
    return { ok: c === 'yes' ? !!info : !info, det: !!info }; };
  if (kind === 'gyact') return x => { const f = x.find(a + ':' + b), g = x.G(a); for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG');
    const rec = f.o.def.gyAbilities[0], info = g.graveyardActivatable(f.o, rec); if (!info) { g.you.pool.length = 0; throw new Error('not activatable from the graveyard'); }
    g.activateFromGraveyard(f.o, rec, info); g.you.pool.length = 0; x.settle(); };
  if (kind === 'gyn') return x => { const ns = b.split(','), g = x.G(a), n = g.you.graveyard.filter(o => ns.includes(o.def.name)).length; return { ok: n === +c, det: n }; };
  if (kind === 'askedN') return x => { const n = x.asked.filter(w => w === a).length; return { ok: n === +b, det: x.asked.join(',') }; };
  return undefined;
} });
process.exit(runTable(table, extra) ? 1 : 0);
