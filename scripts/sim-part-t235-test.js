#!/usr/bin/env node
'use strict';
// T235: mana abilities that make less than they cost (lossy filters: "{2}, {T}: Add one mana of any color"), with no {T}
// ("{2}: Add …") or with {Q} ("{2}, {Q}: Add …"): Game#sources offers them as filters, used only when nothing else pays.
// Real rows and CardIRs from scripts/fixtures/parts/t235-cards.json; three seats; each row pays a real spell's cost.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/t235-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 6 }))) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob && zone === 'hand') { const h = g.you.hand.find(x => x.def.name === name); if (h) return h; } if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const cast = (g, o) => { const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return !!info; };
const others = [['Hill Giant'], ['Hill Giant']];


const bf = (g, n) => g.bf.filter(o => o.def.name === n);
const untouched = (g, n0) => g.bf.length === n0 && g.bf.every(o => !o.tapped);
console.log('Energy Refractor: "{2}: Add one mana of any color." no {T}: two Islands pay for {R}');
{
  const { g, put } = pod([['Energy Refractor', 'Island x2'], ['Energy Refractor', 'Mountain'], ['Hill Giant']]);
  const me = g[0];
  const er = put(me, 'Energy Refractor'); put(me, 'Island'); put(me, 'Island');
  // an opponent's Refractor and Mountain are not mine to spend
  put(g[1], 'Energy Refractor'); put(g[1], 'Mountain');
  const b1 = g[1].bf.length, b2 = g[2].bf.length, l1 = g[1].you.life, l2 = g[2].you.life;
  const rg = put(me, 'Raging Goblin', 'hand');
  const ok = cast(me, rg);
  check('Raging Goblin ({R}) cast from two Islands through my Refractor: both Islands tapped, the Refractor untapped; no gap', ok && rg.zone === 'battlefield' && bf(me, 'Island').every(o => o.tapped) && !er.tapped && !gaps(me, 'Energy Refractor').length, [ok, rg.zone, bf(me, 'Island').map(o => o.tapped), er.tapped, gaps(me, 'Energy Refractor')]);
  check('the other seats: nothing of theirs tapped or spent, life unchanged', untouched(g[1], b1) && untouched(g[2], b2) && g[1].you.life === l1 && g[2].you.life === l2);
  const lb = put(me, 'Lightning Bolt', 'hand');
  check('no untapped land left: Lightning Bolt ({R}) not castable (the Refractor has no mana of its own)', !me.castable(lb, 'hand'));
}
console.log('Energy Refractor: a Mountain pays {R} first; the filter is used only when nothing else pays');
{
  const { g, put } = pod([['Energy Refractor', 'Island x2', 'Mountain'], ...others]);
  const me = g[0];
  put(me, 'Energy Refractor'); put(me, 'Island'); put(me, 'Island'); const mt = put(me, 'Mountain');
  const rg = put(me, 'Raging Goblin', 'hand');
  const ok = cast(me, rg);
  check('Raging Goblin ({R}): the Mountain tapped, both Islands untapped', ok && mt.tapped && bf(me, 'Island').every(o => !o.tapped), [ok, mt.tapped, bf(me, 'Island').map(o => o.tapped)]);
}
console.log('Celestial Prism: "{2}, {T}: Add one mana of any color." makes 1 for 2');
{
  const { g, put } = pod([['Celestial Prism', 'Island x3'], ...others]);
  const me = g[0];
  const cp = put(me, 'Celestial Prism'); const i1 = put(me, 'Island');
  const lb = put(me, 'Lightning Bolt', 'hand');
  check('one Island: Lightning Bolt ({R}) not castable (the Prism needs {2})', !me.castable(lb, 'hand'));
  put(me, 'Island');
  const b1 = g[1].bf.length, b2 = g[2].bf.length;
  const ok = cast(me, lb);
  check('two Islands: Lightning Bolt cast, the Prism and both Islands tapped; no gap', ok && lb.zone !== 'hand' && cp.tapped && bf(me, 'Island').every(o => o.tapped) && !gaps(me, 'Celestial Prism').length, [ok, lb.zone, cp.tapped, gaps(me, 'Celestial Prism')]);
  check('the other seats untouched', untouched(g[1], b1) && untouched(g[2], b2));
}
console.log('Koskun Keep: "{2}, {T}: Add {B} or {G}." beside "{T}: Add {C}"');
{
  const { g, put } = pod([['Koskun Keep', 'Island x3'], ...others]);
  const me = g[0];
  const kk = put(me, 'Koskun Keep'); put(me, 'Island'); put(me, 'Island'); put(me, 'Island');
  const gb = put(me, 'Grizzly Bears', 'hand');
  const ok = cast(me, gb);
  check('Grizzly Bears ({1}{G}) cast: the Keep makes {G} for {2}; the Keep and all three Islands tapped', ok && gb.zone === 'battlefield' && kk.tapped && bf(me, 'Island').every(o => o.tapped), [ok, gb.zone, kk.tapped, bf(me, 'Island').map(o => o.tapped)]);
}
console.log('Pili-Pala: "{2}, {Q}: Add one mana of any color." ({Q}: untap it as the cost)');
{
  const { g, put } = pod([['Pili-Pala', 'Island x2'], ['Pili-Pala'], ['Hill Giant']]);
  const me = g[0];
  const pp = put(me, 'Pili-Pala'); put(me, 'Island'); put(me, 'Island');
  const opp = put(g[1], 'Pili-Pala'); opp.tapped = true; g[1].dirty();
  const lb = put(me, 'Lightning Bolt', 'hand');
  check('Pili-Pala untapped: {Q} can not be paid, Lightning Bolt ({R}) not castable', !me.castable(lb, 'hand'));
  pp.tapped = true; pp.sick = true; me.dirty();
  check('tapped but summoning sick: still not castable (302.6)', !me.castable(lb, 'hand'));
  pp.sick = false; me.dirty();
  const ok = cast(me, lb);
  check('tapped, not sick: Lightning Bolt cast, both Islands tapped, Pili-Pala untapped; no gap', ok && lb.zone !== 'hand' && bf(me, 'Island').every(o => o.tapped) && !pp.tapped && !gaps(me, 'Pili-Pala').length, [ok, lb.zone, pp.tapped, gaps(me, 'Pili-Pala')]);
  check("the opponent's tapped Pili-Pala stays tapped", opp.tapped);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
