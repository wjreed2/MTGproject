#!/usr/bin/env node
'use strict';
// Part test T4: keyword:triple (701.11). The card data names 'triple' on every card whose text triples something; read/keyword.js
// SPECIAL.triple reads it as read when every ability naming tripling is read by its effect's own part (a damage replacement
// 'damage_mod' with mult 3, pump rd.double k 2: +2X). Rows: scripts/fixtures/parts/keyword_triple.json (shared runner
// scripts/sim-part-p26-run.js); card rows scripts/fixtures/parts/keyword_triple-cards.json.
const path = require('path');
const sim = require('../engine2/sim');
const fx = require('./fixtures/parts/keyword_triple-cards.json').cards;
const table = require(process.argv[2] ? path.resolve(process.argv[2]) : './fixtures/parts/keyword_triple.json');
const defOf = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return sim.loadDeck({ name: 'T', commander: c.name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === name); };
const extra = new Proxy({}, { get: (_, k) => {
  const [kind, a, b, c, d] = String(k).split(':');
  if (kind === 'kw') return () => { const df = defOf(a); const r = require('../engine2/sim/read/keyword').kw(df, b); const un = !r || !!r.unread; return { ok: c === 'unread' ? un : !un, det: r }; };
  if (kind === 'part') return () => { const p = require('./playtest-card-lock').partsOf(defOf(a)); return { ok: c === 'not' ? !p.has('words:keyword:' + b) && p.has('keyword:' + b) : p.has('words:keyword:' + b), det: [...p] }; };
  if (kind === 'life') return x => { const n = x.G(a).you.life; return { ok: n === +b, det: n }; };
  if (kind === 'pt') return x => { const { g, o } = x.bfRef(a + ':' + b); if (!o) return { ok: false, det: 'not on the battlefield' }; const ch = (o.home || g).chars(o); return { ok: ch.power === +c && ch.toughness === +d, det: ch.power + '/' + ch.toughness }; };
  // run "spree:<seat>:<i>": the seat's pilot picks tiered / spree mode i (pilot.chooseSpree)
  if (kind === 'spree') return x => { x.G(a).pilot.chooseSpree = (g, obj, e) => ({ picks: [+b], cost: g.spreeCosts(obj.def, e)[+b] }); };
  // run "any:<seat>:<target seat>:<Card>": the seat's pilot aims "any target" at that permanent
  if (kind === 'any') return x => { const o = x.bfRef(b + ':' + c).o; x.G(a).pilot.chooseAnyTarget = () => ({ obj: o }); };
  // run "combat:<seat>[:<blocker seat>:<Blocker>]": the seat attacks with every untapped non-sick creature
  if (kind === 'combat') return x => { const g = x.G(a); x.t.active = g; g.pilot.chooseAttackers = gg => gg.bf.filter(o => gg.isCreature(o) && !o.sick && !o.tapped && !(gg.hasKw && gg.hasKw(o, 'defender')));
    for (const h of x.t.games) if (h !== g) h.pilot.chooseBlocks = (hh, atts) => { const m = new Map(); if (b && hh === x.G(b)) { const bl = hh.bf.find(o => o.def.name === c); if (bl && atts[0]) m.set(atts[0], [bl]); } return m; };
    g.combatPhase(); x.settle(); };
  return undefined;
} });
const { runTable } = require('./sim-part-p26-run');
process.exit(runTable(table, extra) ? 1 : 0);
