#!/usr/bin/env node
'use strict';
// Part test P35f: amounts counted from what the step before did, by its own record:
//   'cards revealed this way' (effects.js reveal records ctx.revealedWay: from the hand, the top of a library, until …)
//   'cards exiled this way'   (an OPS.exile wrapper records ctx.exiledWay: every card that exile put into an exile zone)
// and "N for each card exiled this way" (the per-card number). A replacement's "revealed / exiled this way" stays unread (the
// reveal is another replacement with no shared record: Arsenal Thresher). Detectors in read/exile.js: "up to one card of
// each card type" and "defending player's graveyard" read as your own were gaps (T326: both are read now: the defending
// player's graveyard, and gy_each_type).
// Table scripts/fixtures/parts/amount-p35f.json (cards p35f-cards.json), runner scripts/sim-part-p26-run.js.
const { runTable } = require('./sim-part-p26-run');
const AMT = require('../engine2/sim/read/amount');
const RDX = require('../engine2/sim/read/exile');
const table = require('./fixtures/parts/amount-p35f.json');
const cards = require('./fixtures/parts/p35f-cards.json').cards;
const extra = {
  tokCount: (c, st) => { for (const [seat, n] of Object.entries(st.tokCount)) { const got = c.G(seat).bf.filter(o => o.isToken).length; if (got !== n) throw new Error(seat + ' has ' + got + ' tokens, want ' + n); } },
  anyAim: (c, st) => { for (const [seat, k] of Object.entries(st.anyAim)) { const { o } = c.bfRef(k); c.G(seat).pilot.chooseAnyTarget = () => ({ obj: o }); } },
  pt: (c, st) => { const out = []; let ok = true; for (const [k, w] of Object.entries(st.pt)) { const { g, o } = c.bfRef(k); const ch = o && (o.home || g).chars(o); const v = ch ? ch.power + '/' + ch.toughness : 'gone'; out.push(v); if (v !== w) ok = false; } return { ok, det: out }; },
  dmg: (c, st) => { const out = []; let ok = true; for (const [k, w] of Object.entries(st.dmg)) { const { o } = c.bfRef(k); const v = o ? o.damage || 0 : 'gone'; out.push(v); if (v !== w) ok = false; } return { ok, det: out }; },
};
let failed = runTable(table, extra);
let p = 0, f = 0;
const ck = (label, ok, det) => { if (ok) { p++; console.log('  ✓ ' + label); } else { f++; console.log('  ✗ ' + label + (det !== undefined ? ' — ' + JSON.stringify(det) : '')); } };
console.log('\nthe reading');
const F = (w, want) => { const r = AMT.read({ kind: 'variable', formula: w }); ck(`"${w}" -> ${JSON.stringify(want)}`, !!r && !r.unread && Object.entries(want).every(([k, v]) => r[k] === v), r); };
F('2 life for each card revealed this way', { count: 'step', step: 'revealed', mult: 2 });
F('For each nonland card revealed this way', { count: 'step', step: 'revealed' });
F('the number of cards revealed this way', { count: 'step', step: 'revealed' });
F('for each card exiled this way', { count: 'step', step: 'exiled' });
F('3 for each card exiled this way', { count: 'step', step: 'exiled', mult: 3 });
F('For each creature card exiled this way', { count: 'step', step: 'exiled' });
// a replacement's 'revealed this way' is read now (c5c34c Arsenal Thresher: played in sim-part-c5-test.js)
{ const sim = require('../engine2/sim');
  const row = cards.find(c => c.row.name === 'Arsenal Thresher');
  const deck = sim.loadDeck({ name: 't', commander: 'Arsenal Thresher', cards: [Object.assign({}, row, { qty: 1 })] });
  const def = (deck.unique || []).find(d => d.name === 'Arsenal Thresher');
  if (def && def.castOptions) try { def.castOptions(); } catch (_) { /* reading only */ }
  const L = require('./playtest-card-lock.js'), parts = def ? [...L.partsOf(def)] : [];
  ck("Arsenal Thresher: the replacement's 'for each card revealed this way' is read (no words:put_counter)", !!def && !parts.includes('words:put_counter'), parts); }
// detectors in read/exile.js
const X = (name, k, want) => { const c = cards.find(x => x.row.name === name); const a = c.ir.faces[0].abilities[k]; const r = RDX.read(a.effects[0], a, { name, text: c.row.oracle_text }); ck(`${name}: exile ${want ? 'is unread' : 'reads'} (${r.form})`, want ? !!r.unread : !r.unread, r); };
X('Grime Gorger', 0, false);   // T326: "up to one card of each card type" is read now (gy_each_type; played in sim-part-t326-test.js)
X('Rysorian Badger', 0, false);   // T326: "defending player's graveyard" is read now (whose 'defending'; played in sim-part-t326-test.js)
{ const c = cards.find(x => x.row.name === 'Midnight Ritual'), a = c.ir.faces[0].abilities[0]; const r = RDX.read(a.effects[0], a, { name: c.row.name, text: c.row.oracle_text }); ck('Midnight Ritual: "exile X target creature cards" is X targets (nX)', r.form === 'gy_target' && r.nX === true, r); }
console.log(`\n${p} reading checks passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
