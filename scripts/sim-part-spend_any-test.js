#!/usr/bin/env node
'use strict';
// Part test T1 (11 Dec): "You may spend mana as though it were mana of any color" / "You can spend mana of any type" (609.4b),
// whichever op the data files it under (grant_ability: Chromatic Orrery, Agatha's Soul Cauldron; restriction: Mycosynth
// Lattice, Vizier of the Menagerie, Case File Auditor; cost_reduction: Oath of Nissa). read/spend_any.js reads the sentence
// once; Game#spendAnyFor applies it to spell costs (Game#spellCost) and activation costs (Game#activatable): each coloured
// symbol may be paid with any mana; {C} still needs colorless mana unless "any type". WHO: "You" binds the permanent's
// controller only, "Players" every seat.
// Table: scripts/fixtures/parts/spend_any.json; cards: scripts/fixtures/parts/spend_any-cards.json (no DB).
// A row: { v, card, me: [permanents], op: [permanents], lands: { me: [n, 'Island'], op: [n, 'Island'] },
//          checks: [{ seat, cast | act, ok, why? }] }
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const SA = require('../engine2/sim/read/spend_any');
const L = require('../engine2/live/legal');
const fx = require('./fixtures/parts/spend_any-cards.json').cards;
const table = require('./fixtures/parts/spend_any.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 1 })) });
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;

function runRow(r) {
  const tag = `[${r.v}] ${r.card}: `;
  const names = { me: [r.card].concat(r.me || [], (r.checks || []).filter(c => c.seat === 'me').map(c => c.cast || c.act)), op: (r.op || []).concat((r.checks || []).filter(c => c.seat === 'op').map(c => c.cast || c.act)) };
  const seats = ['me', 'op'].map(s => ({ deck: sim.loadDeck(deckOf(names[s].filter(Boolean))), name: s, pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(3), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  const G = s => t.games[s === 'me' ? 0 : 1];
  const put = (g, name) => { const o = ['library', 'hand', 'graveyard'].map(z => g.you[z].find(x => same(x, name))).find(Boolean); if (!o) throw new Error('not in deck: ' + name); g.move(o, 'battlefield'); g.flush(); o.sick = false; o.tapped = false; return o; };
  // the reading: one read rule on the card, no unread
  const d = seats[0].deck.unique.find(x => same({ def: x }, r.card));
  const sps = []; for (const rec of d.statics || []) for (const e of rec.a.effects || []) { const sp = SA.read(e.text || rec.a.text); if (sp) sps.push(sp); }
  check(`${tag}read (${JSON.stringify(sps.map(x => x.scope || x.unread))})`, sps.length > 0 && sps.every(x => !x.unread));
  if (r.with !== false) put(G('me'), r.card);
  for (const n of r.me || []) put(G('me'), n);
  for (const n of r.op || []) put(G('op'), n);
  for (const [s, [n, land]] of Object.entries(r.lands || {})) for (let i = 0; i < n; i++) put(G(s), land);
  for (const x of t.games) x.dirty();
  for (const c of r.checks || []) {
    const g = G(c.seat); t.active = g;
    if (c.cast) {
      const o = ['library', 'hand'].map(z => g.you[z].find(x => same(x, c.cast))).find(Boolean); if (o.zone !== 'hand') { g.move(o, 'hand'); g.flush(); }
      const info = g.castable(o, 'hand'), why = L.whyNotCast(g, o, 'hand');
      check(`${tag}${c.seat} ${c.ok ? 'can' : "can't"} cast ${c.cast}${c.note ? ' (' + c.note + ')' : ''}`, !!info === c.ok, why);
      if (c.ok && c.pay) { g.cast(o, info); g.flush(); t.settle(); check(`${tag}${c.seat}'s ${c.cast} is paid and resolves`, o.zone === (c.to || 'battlefield'), o.zone); }
    } else if (c.act) {
      const o = g.bf.find(x => same(x, c.act)) || put(g, c.act);
      const rec = (o.def.activated || [])[c.ab || 0];
      const info = g.activatable(o, rec), why = L.whyNotAbility(g, o, rec);
      check(`${tag}${c.seat} ${c.ok ? 'can' : "can't"} activate ${c.act}'s "${String(rec && rec.a.text).slice(0, 40)}"${c.note ? ' (' + c.note + ')' : ''}`, !!info === c.ok, why);
    }
  }
}
for (const r of table.rows) { try { runRow(r); } catch (e) { check(`[${r.v}] ${r.card}: ran`, false, e.stack.split('\n').slice(0, 3).join(' | ')); } }
console.log(`\npart spend_any: ${table.rows.length} rows, ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
