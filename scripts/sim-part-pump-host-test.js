#!/usr/bin/env node
'use strict';
// An Equipment's or Aura's "Equipped / Enchanted creature gets …" whose effect the data gives no target (read/pump.js
// `host`): the bonus is the host's. Before 10 Dec such a static fell back to its source: Lion Sash pumped itself, and the
// creature it equipped got nothing (14 catalogue cards). Real cards at a small table; no DB.
// Rows + CardIRs: scripts/fixtures/parts/gaps10.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/gaps10.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const deck = () => sim.loadDeck({ name: 'T', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: /^(Forest|Plains|Island)$/.test(c.name) ? 8 : c.name === 'Balduvian Bears' ? 3 : 1 })) });
function pod() {
  const t = new Table([0, 1].map(i => ({ deck: deck(), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; }
  const [g, op] = t.games;
  const put = (h, n) => { const o = h.you.library.find(x => x.def.name === n) || h.you.hand.find(x => x.def.name === n); if (!o) throw new Error('not in deck: ' + n); h.move(o, 'battlefield'); o.sick = false; return o; };
  return { t, g, op, put };
}
const pt = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
const skips = g => [...((g.skips || new Map()).entries())].map(([k, v]) => k + ': ' + [...v].join('; '));

console.log('reader');
{
  const PUMP = require('../engine2/sim/read/pump');
  const d = deck();
  for (const [n, want] of [['Lion Sash', 'equipped creature'], ['Stormbeacon Blade', 'equipped creature'], ['Fae Flight', 'enchanted creature'], ['Galadhrim Bow', 'equipped creature']]) {
    const c = d.unique.find(x => x.name === n), rec = c.statics.find(r => (r.a.effects || []).some(e => e.op === 'pump')), e = rec.a.effects.find(x => x.op === 'pump');
    check(`${n}: the bonus is the ${want}'s`, PUMP.of(e, rec.a.text).host === want, PUMP.of(e, rec.a.text).host);
  }
}

console.log('Lion Sash ("Equipped creature gets +1/+1 for each +1/+1 counter on this Equipment"; reconfigure: a 1/1 creature unattached)');
{
  const { g, put } = pod();
  const ls = put(g, 'Lion Sash'), b = put(g, 'Balduvian Bears');
  ls.counters = { '+1/+1': 2 }; g.dirty();
  check('unattached, two +1/+1 counters: the Sash is 3/3 (its counters only, not the bonus too)', pt(g, ls) === '3/3', pt(g, ls));
  check('…and the Bears get nothing', pt(g, b) === '2/2', pt(g, b));
  ls.attachedTo = b; g.dirty();
  check('attached to the Bears: they are 4/4', pt(g, b) === '4/4', pt(g, b));
  ls.counters = { '+1/+1': 3 }; g.dirty();
  check('a third counter: 5/5', pt(g, b) === '5/5', pt(g, b));
  ls.attachedTo = null; g.dirty();
  check('unattached again: the Bears are back to 2/2', pt(g, b) === '2/2', pt(g, b));
  check('nothing flagged', !skips(g).length, skips(g));
}

console.log('fixed bonuses on an Equipment and an Aura');
{
  const { g, put } = pod();
  const sb = put(g, 'Stormbeacon Blade'), b = put(g, 'Balduvian Bears'), b2 = put(g, 'Balduvian Bears');
  check('Stormbeacon Blade unattached: no creature gets +3/+0', pt(g, b) === '2/2' && pt(g, b2) === '2/2');
  sb.attachedTo = b; g.dirty();
  check('equipped: that creature is 5/2, the other unchanged', pt(g, b) === '5/2' && pt(g, b2) === '2/2', [pt(g, b), pt(g, b2)]);
}
{
  const { g, op, put } = pod();
  const ff = put(g, 'Fae Flight'), ob = put(op, 'Balduvian Bears'); ff.attachedTo = ob; g.dirty(); op.dirty();
  check('Fae Flight on an opponent\'s creature: it is 3/2 with flying', pt(op, ob) === '3/2' && op.hasKw(ob, 'flying'), [pt(op, ob), op.hasKw(ob, 'flying')]);
}
{
  const { g, put } = pod();
  const gb = put(g, 'Galadhrim Bow'), b = put(g, 'Balduvian Bears'); gb.attachedTo = b; g.dirty();
  check('Galadhrim Bow: equipped creature 3/4 with reach', pt(g, b) === '3/4' && g.hasKw(b, 'reach'), [pt(g, b), g.hasKw(b, 'reach')]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
