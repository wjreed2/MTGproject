#!/usr/bin/env node
'use strict';
// Part test P35e: (1) 704.3: no state-based actions while a spell or ability resolves (Table#run holds them: Game#sba / Table#settle
// wait for the resolution to finish). "Create a 0/0 Fractal creature token and put X +1/+1 counters on it" (read/put_counter.js
// anaphor 'made': the tokens the create_token before it made) lives; with X = 0 it dies at the check after.
// (2) amount skeletons read into engine2/sim/read/amount.js and counted by filter.js quantity from the fields.
// Table scripts/fixtures/parts/amount-p35e.json (cards p35e-cards.json), runner scripts/sim-part-p26-run.js.
const { runTable } = require('./sim-part-p26-run');
const AMT = require('../engine2/sim/read/amount');
const table = require('./fixtures/parts/amount-p35e.json');
const extra = {
  disc: (c, st) => { for (const [seat, n] of Object.entries(st.disc)) { const g = c.G(seat); for (const o of g.you.hand.slice(0, n)) g.discard(o); } },
  tapit: (c, st) => { const { o } = c.bfRef(st.tapit); o.tapped = true; },
  pt: (c, st) => { const out = []; let ok = true; for (const [k, w] of Object.entries(st.pt)) { const { g, o } = c.bfRef(k); const ch = o && (o.home || g).chars(o); const v = ch ? ch.power + '/' + ch.toughness : 'gone'; out.push(v); if (v !== w) ok = false; } return { ok, det: out }; },
  dmg: (c, st) => { const out = []; let ok = true; for (const [k, w] of Object.entries(st.dmg)) { const { o } = c.bfRef(k); const v = o ? o.damage || 0 : 'gone'; out.push(v); if (v !== w) ok = false; } return { ok, det: out }; },
  draw: (c, st) => { for (const [seat, n] of Object.entries(st.draw)) c.G(seat).draw(n); },
  // tokPT { seat: "Name P/T" }: at least one token of that name on the seat's battlefield, every one with that P/T
  tokPT: (c, st) => { const out = []; let ok = true; for (const [seat, w] of Object.entries(st.tokPT)) { const [nm, pt] = w.split(' '); const g = c.G(seat); const ts = g.bf.filter(o => o.isToken && o.def.name === nm); if (!ts.length) ok = false; for (const o of ts) { const ch = g.chars(o); const s = ch.power + '/' + ch.toughness; out.push(s); if (s !== pt) ok = false; } } return { ok, det: out }; },
};
let failed = runTable(table, extra);
let p = 0, f = 0;
const ck = (label, ok, det) => { if (ok) { p++; console.log('  ✓ ' + label); } else { f++; console.log('  ✗ ' + label + (det !== undefined ? ' — ' + JSON.stringify(det) : '')); } };
console.log('\nthe reading');
const F = (w, want) => { const r = AMT.read({ kind: 'variable', formula: w }); ck(`"${w}" -> ${JSON.stringify(want)}`, !!r && !r.unread && Object.entries(want).every(([k, v]) => r[k] === v), r); };
F('for each creature tapped this way', { count: 'step', step: 'tapped' });
F('4 life for each creature tapped this way', { count: 'step', step: 'tapped', mult: 4 });
F('for each nonland card discarded this way', { count: 'step', step: 'discarded' });
ck('"the number of cards revealed this way" stays unread (no reveal record from the hand)', !!AMT.read({ kind: 'variable', formula: 'the number of cards revealed this way' }).unread);
F("the discarded card's mana value", { what: 'stat', of: 'discarded', stat: 'mv' });
F("1 plus the sacrificed creature's mana value", { what: 'stat', of: 'sacrificed', plus: 1 });
F("the number of cards you've discarded this turn", { count: 'turn', tally: 'discarded', whose: 'you' });
F('the number of cards target opponent discarded this turn', { count: 'turn', tally: 'discarded', whose: 'player' });
F('twice the number of age counters on this enchantment minus 2', { count: 'counters', kind: 'age', mult: 2, plus: -2 });
console.log(`\n${p} reading checks passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
