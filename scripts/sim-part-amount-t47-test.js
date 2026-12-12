#!/usr/bin/env node
'use strict';
// Part test T47: amounts read by engine2/sim/read/amount.js and counted by filter.js quantity from the fields.
// Group 1 (ppFamily): a count of the player the effect is about ("for each creature they control", "the number of cards in
// their hand [minus N]", "N minus the number of cards in their hand", "creature card in their graveyard", "nonbasic lands that
// creature's controller controls"). Table scripts/fixtures/parts/amount-t47.json (cards t47-cards.json), runner sim-part-p26-run.js.
const { runTable } = require('./sim-part-p26-run');
const AMT = require('../engine2/sim/read/amount');
const table = require('./fixtures/parts/amount-t47.json');
const extra = {
  tokPT: (c, st) => { const out = []; let ok = true; for (const [seat, w] of Object.entries(st.tokPT)) { const [nm, pt] = w.split(' '); const g = c.G(seat); const ts = g.bf.filter(o => o.isToken && o.def.name === nm); if (!ts.length) ok = false; for (const o of ts) { const ch = g.chars(o); const s = ch.power + '/' + ch.toughness; out.push(s); if (s !== pt) ok = false; } } return { ok, det: out }; },
  pool: (c, st) => { const out = []; let ok = true; for (const [seat, n] of Object.entries(st.pool)) { const v = c.G(seat).you.pool.length; out.push(v); if (v !== n) ok = false; } return { ok, det: out }; },
  dmg: (c, st) => { const out = []; let ok = true; for (const [k, w] of Object.entries(st.dmg)) { const { o } = c.bfRef(k); const v = o ? o.damage || 0 : 'gone'; out.push(v); if (v !== w) ok = false; } return { ok, det: out }; },
};
let failed = runTable(table, extra);
let p = 0, f = 0;
const ck = (label, ok, det) => { if (ok) { p++; console.log('  ✓ ' + label); } else { f++; console.log('  ✗ ' + label + (det !== undefined ? ' — ' + JSON.stringify(det) : '')); } };
console.log('\nthe reading');
const F = (w, want) => { const r = AMT.read({ kind: 'variable', formula: w }); ck(`"${w}" -> ${JSON.stringify(want)}`, !!r && !r.unread && Object.entries(want).every(([k, v]) => r[k] === v), r); };
const U = w => { const r = AMT.read({ kind: 'variable', formula: w }); ck(`"${w}" stays unread`, !!r && !!r.unread, r); };
F('1 life for each creature they control', { count: 'pp', zone: 'battlefield', who: 'player' });
F('2 life for each black and/or red creature they control', { count: 'pp', mult: 2 });
F('the number of cards in their hand minus 4', { count: 'pp', zone: 'hand', plus: -4 });
F('3 minus the number of cards in their hand', { count: 'pp', zone: 'hand', mult: -1, plus: 3 });
F('1 life for each creature card in their graveyard', { count: 'pp', zone: 'graveyard', cardType: 'creature' });
F("the number of nonbasic lands that creature's controller controls", { count: 'pp', who: 'thatCtl' });
U('1 life for each frobnicated creature they control');   // a word no filter reads: still a gap
U('for each sorcerous card in their graveyard');
console.log(`\n${p} reading checks passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
