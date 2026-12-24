#!/usr/bin/env node
'use strict';
// engine2/sim (C1): engine faults the card pass found once its tables were built from each card's own text (no DB; `npm test`).
// The same pattern as sim-playtest-cards-test.js: real rows and CardIRs from scripts/fixtures/playtest-cards.json, each
// card's real ability through the kernel at a small table, asserting what the card says.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.cards.find(x => x.name === name); if (!c) throw new Error('not in playtest-cards.json: ' + name); return c; };
/** A deck of the named cards (one each, "Name x2" for two, plus filler basics) for one seat. */
const deckOf = (names, commander) => ({ name: 'T', commander: commander || 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });

/** A table of `n` seats, each with its own named cards; nothing shuffled or drawn, turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
/** Fire `obj`'s k-th triggered ability now, with `evt`, and let everything resolve. */
function fire(g, obj, k, evt) {
  const rec = obj.def.triggers[k || 0];
  const q = { src: obj, rec, evt: Object.assign({ obj, controller: 'you' }, evt || {}) };
  const ctx = g._triggerCtx(q);
  if (ctx) g._resolveTrigger(q, ctx);
  g.flush();
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const castFrom = (g, put, name) => { const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return { o, info }; };

console.log('Swords to Plowshares — "Exile target creature. Its controller gains life equal to its power."');
{
  const { g, put } = pod([['Swords to Plowshares', 'Plains'], ['Hill Giant']]);
  const me = g[0], op = g[1]; put(me, 'Plains');
  const hg = put(op, 'Hill Giant'); op.addCounter(hg, '+1/+1', 1);
  const l0 = op.you.life, m0 = me.you.life;
  castFrom(me, put, 'Swords to Plowshares');
  check('the Giant is exiled', hg.zone === 'exile', hg.zone);
  check('its controller gains 4 (its last power, counter included); the caster gains nothing', op.you.life - l0 === 4 && me.you.life === m0, { op: op.you.life - l0, me: me.you.life - m0 });
}
{
  const { g, put } = pod([['Swords to Plowshares', 'Isamaru, Hound of Konda', 'Plains'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Plains'); const is = put(me, 'Isamaru, Hound of Konda'); put(g[1], 'Hill Giant');
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).filter(o => o === is).slice(0, 1);
  const m0 = me.you.life; castFrom(me, put, 'Swords to Plowshares');
  check('on your own creature: you gain its power (2)', is.zone === 'exile' && me.you.life - m0 === 2, { z: is.zone, d: me.you.life - m0 });
}

console.log('Umezawa\'s Jitte — "Remove a charge counter from Umezawa\'s Jitte: Choose one — Equipped creature gets +2/+2 …"');
{
  const { g, put } = pod([["Umezawa's Jitte", 'Hill Giant'], ['Llanowar Elves']]);
  const me = g[0]; const hg = put(me, 'Hill Giant'); const j = put(me, "Umezawa's Jitte"); j.attachedTo = hg; me.dirty();
  const rec = j.def.activated.find(r => /charge counter/i.test(r.a.text || ''));
  check('no charge counter: not activatable', !me.activatable(j, rec));
  j.counters = { charge: 2 }; me.dirty();
  me.pilot.chooseModes = () => [0];
  const info = me.activatable(j, rec);
  check('with charge counters: activatable', !!info);
  if (info) { me.activate(j, rec, info); me.flush(); }
  check('one counter removed, the equipped Giant is 5/5', j.counters.charge === 1 && me.chars(hg).power === 5 && me.chars(hg).toughness === 5, { c: j.counters, p: me.chars(hg).power });
  // the third mode: "You gain 2 life."
  const l0 = me.you.life;
  me.pilot.chooseModes = () => [2];
  const info2 = me.activatable(j, rec);
  if (info2) { me.activate(j, rec, info2); me.flush(); }
  check('the last counter removed for "You gain 2 life": 2 life gained', j.counters.charge === 0 && me.you.life === l0 + 2, { c: j.counters, life: me.you.life - l0 });
}

console.log('Glen Elendra Guardian — "{1}{U}, Remove a counter from this creature: Counter target noncreature spell."');
{
  const { t, g, put } = pod([['Glen Elendra Guardian'], ['Opt', 'Island']]);
  const me = g[0], op = g[1]; const ge = put(me, 'Glen Elendra Guardian'); ge.counters = null; me.dirty();
  put(op, 'Island'); const opt = put(op, 'Opt', 'hand');
  t.running = true; op.cast(opt, op.castable(opt, 'hand')); t.running = false;   // Opt held on the stack
  const rec = ge.def.activated.find(r => /remove a counter/i.test(r.a.text || ''));
  me.you.pool = ['U', 'U', 'U'];
  check('Opt on the stack, no counter on it: not activatable', t.stack.length === 1 && !me.activatable(ge, rec), t.stack.length);
  ge.counters = { '-1/-1': 1 }; me.dirty();
  const info = me.activatable(ge, rec);
  check('a -1/-1 counter on it: "a counter" is any kind, activatable', !!info);
  if (info) { me.activate(ge, rec, info); me.flush(); t.run(); }
  check('…the counter is removed and Opt is countered', !(ge.counters && ge.counters['-1/-1']) && opt.zone === 'graveyard' && !op.log.some(l => /scry/i.test(l.text || '')), { c: ge.counters, z: opt.zone });
}

console.log('Goldvein Hydra — "When this creature dies, create a number of tapped Treasure tokens equal to its power."');
{
  const { t, g, put } = pod([['Goldvein Hydra'], []]);
  const me = g[0]; const c = put(me, 'Goldvein Hydra', 'hand'); const info = me.castable(c, 'free'); info.x = 3; me.cast(c, info); me.flush();
  me.destroy(c); me.flush(); t.settle(); me.flush();
  const tr = me.bf.filter(o => /Treasure/.test(o.def.name));
  check('three Treasures, all tapped', tr.length === 3 && tr.every(o => o.tapped), tr.map(o => o.tapped));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
