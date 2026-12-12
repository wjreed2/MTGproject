#!/usr/bin/env node
'use strict';
// Part test P37: optional effects, one field (engine2/sim/read/optional.js: e.rdMay / e.rd.may). Table
// scripts/fixtures/parts/optional.json, runner scripts/sim-part-p26-run.js, cards scripts/fixtures/parts/p37-cards.json.
// Extra steps:
//   { run: 'holdFire', card: 'me:Card', k }   put the card's k-th trigger on the stack and stop there (no resolution)
//   { expect: { label: 'field' }, card, want: {who, gates, ...} }   one effect of the card carries the field with these values
//   { expect: { label: 'stack' }, n }          the stack holds n items
//   { run: 'aiOnly', seat }                    that seat's pilot keeps the AI's own chooseOptional (no test overrides)
const { runTable } = require('./sim-part-p26-run');
const sim = require('../engine2/sim');
const OPT = require('../engine2/sim/read/optional');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/optional.json');
const fx = require('./fixtures/parts/p37-cards.json').cards;
const extra = {
  holdFire(c, st) {
    if (!c.bfRef(st.card).o) c.put(st.card, 'battlefield', { quiet: true });   // (put quietly: the row puts its trigger on the stack itself)
    const { g, o } = c.bfRef(st.card); c.aimPilot(g, st);
    const rec = o.def.triggers[st.k || 0];
    c.t.running = true;
    g.queue.push({ src: o, rec, evt: { obj: o, controller: 'you' } });
    c.t.collect();   // onto the stack, targets announced; nothing resolves
  },
  clearQueue(c) { for (const x of c.t.games) x.queue.length = 0; },   // (the card's own enters trigger: the row puts it on the stack itself)
  field(c, st) {
    const row = fx.find(x => x.name === st.card || x.name.split(' // ')[0] === st.card);
    const d = sim.loadDeck({ name: 'x', commander: row.name, cards: [Object.assign({}, row, { qty: 1 })] }).unique.find(x => x.name === row.name);
    const all = [];
    const walk = (es, a) => { for (const e of es || []) { if (!e) continue; const m = OPT.of(e, a, d); if (m) all.push(m); walk(e.sub, a); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a); } };
    for (const a of d.abilities || []) walk(a.effects, a);
    const hit = all.find(m => Object.entries(st.want).every(([k, v]) => m[k] === v));
    return { ok: !!hit, det: all.map(m => m.who + '/' + m.gates + (m.upTo != null ? ' upTo ' + m.upTo : '') + (m.any ? ' any' : '')).join('; ') };
  },
  // T81: what the choice changed (or did not)
  //   { expect: { label: 'state' }, card: 'seat:Card', power, toughness, tapped, creature, attachedTo, kw: { name, has } }   (fields not named are not checked)
  //   { expect: { label: 'pool' }, seat, n }   the seat's mana pool holds n mana
//   { expect: { label: 'moved' }, from, to }  one counter went from `from` (four before) onto `to`
  state(c, st) {
    const o = c.refOf(st.card); if (!o) return { ok: false, det: 'gone' };
    const h = o.home || c.G(st.card.split(':')[0]), ch = h.chars(o);
    const got = { power: ch.power, toughness: ch.toughness, tapped: !!o.tapped, creature: !!h.isCreature(o), attachedTo: o.attachedTo ? o.attachedTo.def.name : null };
    if (st.kw) got.kw = !!h.hasKw(o, st.kw.name);
    const want = Object.assign({}, st); for (const k of ['expect', 'card']) delete want[k];
    const ok = Object.entries(want).every(([k, v]) => k === 'kw' ? got.kw === v.has : got[k] === v);
    return { ok, det: got };
  },
  moved(c, st) { const a = c.refOf(st.from), b = c.refOf(st.to); const n = o => Object.values((o && o.counters) || {}).reduce((x, y) => x + y, 0); return { ok: n(a) === 3 && n(b) === 1, det: [a && a.counters, b && b.counters] }; },   // (Agent's Toolkit enters with four)
  pool(c, st) { const g = c.G(st.seat); return { ok: g.you.pool.length === st.n, det: g.you.pool.join(',') }; },
  stack(c, st) { return { ok: c.t.stack.length === st.n, det: c.t.stack.length }; },
};
process.exit(runTable(Object.assign({ cards: './fixtures/parts/p37-cards.json' }, table), extra) ? 1 : 0);
