#!/usr/bin/env node
'use strict';
// Part test P35b: amounts DET3's D9 flagged (words:quantity), read into engine2/sim/read/amount.js so filter.js quantity
// counts them from fields: "N times X", "half X" (its rounding in another sentence), "half X damage, rounded up", "N life
// for each <noun> destroyed this way" (what the step really destroyed), "for each creature in your party" (700.8: one each
// of Cleric, Rogue, Warrior, Wizard among YOUR creatures), and damage "equal to their power" (each dealing creature its own).
// Table scripts/fixtures/parts/amount-p35b.json (cards p35b-cards.json), runner scripts/sim-part-p26-run.js.
const { runTable } = require('./sim-part-p26-run');
const AMT = require('../engine2/sim/read/amount');
const table = require('./fixtures/parts/amount-p35b.json');
const extra = {
  dmg1: c => { const { o } = c.bfRef('op:Craw Wurm'); return { ok: !!o && o.damage === 1, det: o ? o.damage : 'gone' }; },
  noCast: (c, st) => { const g = c.G('me'); const o = g.you.library.concat(g.you.hand).find(x => x.def.name === st.card); if (o.zone !== 'hand') g.move(o, 'hand'); g.you.pool.length = 0; g.you.pool.push(...st.pool); const ok = !g.castable(o, 'hand'); g.you.pool.length = 0; return { ok, det: 'castable' }; },
};
let failed = runTable(table, extra);
let p = 0, f = 0;
const ck = (label, ok, det) => { if (ok) { p++; console.log('  ✓ ' + label); } else { f++; console.log('  ✗ ' + label + (det !== undefined ? ' — ' + JSON.stringify(det) : '')); } };
console.log('\nthe reading');
const F = (w, want, n) => { const r = AMT.read(n || { kind: 'variable', formula: w }); ck(`"${w}" -> ${JSON.stringify(want)}`, !!r && !r.unread && Object.entries(want).every(([k, v]) => r[k] === v), r); };
F('five times X', { mult: 5, base: 'x' });
F('two times X', { mult: 2, base: 'x' });
F('half X damage, rounded up', { mult: 0.5, round: 'up', base: 'x' });
F('2 life for each creature destroyed this way', { what: 'count', count: 'step', step: 'removed', mult: 2 });
F('{1} less to cast for each creature in your party', { what: 'count', count: 'party' });
F('the number of creatures in your party', { what: 'count', count: 'party' });
F('creature in your party (a count)', { what: 'count', count: 'party' }, { kind: 'count', of: { types: ['creature'], controller: 'you', text: 'creature in your party' } });
ck('"half X" with no rounding written anywhere is unread (107.1a)', !!AMT.read({ kind: 'variable', formula: 'half X' }).unread);
console.log(`\n${p} reading checks passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
