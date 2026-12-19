#!/usr/bin/env node
'use strict';
// Part test P35d: amount skeletons read into engine2/sim/read/amount.js and counted by filter.js quantity from the fields:
// energy symbols ("you get {E}{E}": one energy counter per symbol, 107.14) and the counts the turn keeps (count 'turn'):
// life lost this turn (yours, theirs = the player the effect is about, all players, your opponents), spells cast this turn
// (noncreature, other), cards drawn this turn, creatures / Zubera that died this turn (under your control or anyone's).
// Table scripts/fixtures/parts/amount-p35d.json (cards p35d-cards.json), runner scripts/sim-part-p26-run.js.
const { runTable } = require('./sim-part-p26-run');
const AMT = require('../engine2/sim/read/amount');
const table = require('./fixtures/parts/amount-p35d.json');
const dmg = n => c => { const { o } = c.bfRef('op:Craw Wurm'); return { ok: !!o && o.damage === n, det: o ? o.damage : 'gone' }; };
const extra = {
  dmg2: dmg(2), dmg3: dmg(3),
  lose: (c, st) => { for (const [seat, n] of Object.entries(st.lose)) c.G(seat).loseLife(n); },   // the real life-loss path (Game#loseLife: markLoss)
  elves3: c => { const { g, o } = c.bfRef('me:Llanowar Elves'); const p = o && (o.home || g).chars(o).power; return { ok: p === 3, det: p }; },
};
let failed = runTable(table, extra);
let p = 0, f = 0;
const ck = (label, ok, det) => { if (ok) { p++; console.log('  ✓ ' + label); } else { f++; console.log('  ✗ ' + label + (det !== undefined ? ' — ' + JSON.stringify(det) : '')); } };
console.log('\nthe reading');
const F = (w, want) => { const r = AMT.read({ kind: 'variable', formula: w }); ck(`"${w}" -> ${JSON.stringify(want)}`, !!r && !r.unread && Object.entries(want).every(([k, v]) => r[k] === v), r); };
F('{E}{E}{E}', { what: 'fixed', value: 3, energy: true });
F('the life they lost this turn', { count: 'turn', tally: 'lost', whose: 'player' });
F('the total amount of life your opponents lost this turn', { count: 'turn', tally: 'lost', whose: 'opps' });
F('for each 1 life your opponents have lost this turn', { count: 'turn', tally: 'lost', whose: 'opps' });
F('the total life lost by all players this turn', { count: 'turn', tally: 'lost', whose: 'each' });
F("the number of noncreature spells they've cast this turn", { count: 'turn', tally: 'spells', kind: 'noncreature' });
F("2 plus the number of other spells you've cast this turn", { count: 'turn', tally: 'spells', other: true, plus: 2 });
F("the number of cards that player has drawn this turn", { count: 'turn', tally: 'drawn', whose: 'player' });
F('the number of creatures that died under your control this turn', { count: 'turn', tally: 'died', whose: 'you' });
F('2 life for each Zubera that died this turn', { count: 'turn', tally: 'died', sub: 'zubera', mult: 2 });
F('for each of your opponents who lost life this turn', { count: 'turn', tally: 'oppsLost' });
// (T47: the older reading dropped the 'one plus' (a silent wrong number); now the wrapper takes it, over the older count: its
// value is checked in scripts/sim-part-amount-t47-test.js)
{ const r = AMT.read({ kind: 'variable', formula: 'one plus the number of other creatures you control' }); ck('"one plus the number of other creatures you control": plus 1 over the older count (no this-turn wrapper)', r.plus === 1 && r.base === 'the number of other creatures you control' && !r.unread, r); }
console.log(`\n${p} reading checks passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
