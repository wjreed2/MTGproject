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
  anyAim: (c, st) => { for (const [seat, k] of Object.entries(st.anyAim)) { const { o } = c.bfRef(k); c.G(seat).pilot.chooseAnyTarget = () => ({ obj: o }); } },
  costGen: (c, st) => { const { g, o } = (() => { const [seat, nm] = st.costGen.card.split(':'); const g = c.G(seat); let o = g.you.hand.find(x => x.def.name === nm); if (!o) o = c.put(st.costGen.card, 'hand'); return { g, o }; })(); const cost = g.spellCost(o, 'hand'); const got = cost && cost.generic; return { ok: got === st.costGen.generic, det: cost }; },
  poison: (c, st) => { const out = []; let ok = true; for (const [seat, n] of Object.entries(st.poison)) { const v = c.G(seat).you.poison || 0; out.push(v); if (v !== n) ok = false; } return { ok, det: out }; },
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
F('the number of counters on Savanti Romero', { count: 'counters', of: 'self' });
F('equal to his power', { what: 'stat', of: 'self', stat: 'power' });
F('two plus the number of cards named Goblin Gathering in your graveyard', { count: 'named', plus: 2 });
F('4 life for each card named Life Burst in each graveyard', { count: 'named', whose: 'each', mult: 4 });
F('a +1/+1 counter', { what: 'fixed', value: 1 });
F('two poison counters', { what: 'fixed', value: 2 });
F('each different power among creatures you control', { count: 'distinct', key: 'power' });
F('for each basic land type among lands they control', { count: 'distinct', key: 'basic', who: 'player' });
F('the number of colors that spell is', { what: 'colours', of: 'castSpell' });
F('2 for each creature you control with flying', { count: 'pp', who: 'you', mult: 2 });
F('greatest toughness among other creatures you control', { what: 'among', agg: 'greatest' });
U('the mana value among creatures you control');   // no 'different': no count of distinct values
U('an additional +1/+1 counter');   // a replacement's own words (Arlinn)
U('1 life for each frobnicated creature they control');   // a word no filter reads: still a gap
U('for each sorcerous card in their graveyard');
console.log(`\n${p} reading checks passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
