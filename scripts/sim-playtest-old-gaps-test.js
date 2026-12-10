#!/usr/bin/env node
'use strict';
// Four cards an older note listed as not working (QUEUE.md, WZ), on real cards at a small table; no DB.
// Fixed 10 Dec: Nether Spirit (its upkeep trigger works from the graveyard: the graveyard-return reader says the card
// brings itself back; its condition is read in read/branch.js) and Treasure Hunt ("put all cards revealed this way into
// your hand": read/draw.js `rest`). Already right, kept here so they stay right: Door of Destinies, eternalize.
// Rows + CardIRs: scripts/fixtures/parts/gaps9.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/gaps9.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const deck = () => sim.loadDeck({ name: 'T', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: /^(Forest|Plains|Swamp|Island)$/.test(c.name) ? 8 : c.name === 'Balduvian Bears' ? 3 : 1 })) });
function pod() {
  const t = new Table([0, 1].map(i => ({ deck: deck(), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  t.active = t.games[0]; const g = t.games[0];
  const put = (n, z) => { const o = ['library', 'hand', 'command', 'graveyard'].map(q => g.you[q].find(x => x.def.name === n)).find(Boolean); if (!o) throw new Error('not in deck: ' + n); g.move(o, z || 'battlefield'); if (o.zone === 'battlefield') o.sick = false; return o; };
  const all = () => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
  const mana = n => { g.you.pool.length = 0; for (let i = 0; i < n; i++) g.you.pool.push('WUBRG'); };
  return { t, g, put, all, mana };
}
const pt = (g, o) => { const c = g.chars(o); return c.power + '/' + c.toughness; };
const skips = g => [...((g.skips || new Map()).entries())].map(([k, v]) => k + ': ' + [...v].join('; '));
const upkeep = (t, g, all) => { t.active = g; g.phase = 'upkeep'; g.emit('upkeep'); all(); };

console.log('Nether Spirit');
{
  const { t, g, put, all } = pod();
  const ns = put('Nether Spirit', 'graveyard');
  upkeep(t, g, all);
  check('the only creature card in your graveyard at your upkeep: it returns to the battlefield', ns.zone === 'battlefield', [ns.zone, skips(g)]);
  check('nothing flagged', !skips(g).length, skips(g));
}
{
  const { t, g, put, all } = pod();
  const ns = put('Nether Spirit', 'graveyard'); put('Memnite', 'graveyard');
  upkeep(t, g, all);
  check('another creature card in the graveyard: it stays', ns.zone === 'graveyard', ns.zone);
}
{
  const { t, g, put, all } = pod();
  const ns = put('Nether Spirit', 'graveyard'); put('Divination', 'graveyard');
  upkeep(t, g, all);
  check('a noncreature card beside it does not count: it returns', ns.zone === 'battlefield', ns.zone);
}
{
  const { t, g, put, all } = pod();
  const ns = put('Nether Spirit');
  upkeep(t, g, all);
  check('on the battlefield the trigger does nothing (it works only from the graveyard)', ns.zone === 'battlefield' && !g.log.some(l => /Nether Spirit triggers/.test(l.text || '')), g.log.slice(-2).map(l => l.text));
}
{
  const { t, g, put, all } = pod();
  const ns = put('Nether Spirit', 'graveyard');
  t.active = t.games[1]; t.games[1].phase = 'upkeep'; t.games[1].emit('upkeep'); all();
  check('an opponent\'s upkeep: it stays ("your upkeep")', ns.zone === 'graveyard', ns.zone);
}

console.log('Treasure Hunt');
{
  const { g, put, all, mana } = pod();
  const th = put('Treasure Hunt', 'hand'), lib = g.you.library;
  const top = [lib.find(o => o.def.name === 'Forest'), lib.find(o => o.def.name === 'Plains'), lib.find(o => o.def.name === 'Memnite')];
  for (const o of top.slice().reverse()) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  const n0 = lib.length;
  mana(2); g.cast(th, g.castable(th, 'hand')); all();
  check('two lands then a nonland on top: all three go to the hand', top.every(o => o.zone === 'hand') && g.you.hand.length === 3 && lib.length === n0 - 3, [top.map(o => o.zone), g.you.hand.length]);
  check('nothing flagged', !skips(g).length, skips(g));
}
{
  const { g, put, all, mana } = pod();
  const th = put('Treasure Hunt', 'hand'), lib = g.you.library;
  const m = lib.find(o => o.def.name === 'Memnite'); lib.splice(lib.indexOf(m), 1); lib.unshift(m);
  mana(2); g.cast(th, g.castable(th, 'hand')); all();
  check('a nonland on top: just that card', m.zone === 'hand' && g.you.hand.length === 1, [m.zone, g.you.hand.length]);
}

console.log('already right: Door of Destinies, eternalize');
{
  const { g, put, all, mana } = pod();
  const b = put('Balduvian Bears'), door = put('Door of Destinies', 'hand');
  mana(4); g.cast(door, g.castable(door, 'hand')); all();
  const b2 = put('Balduvian Bears', 'hand'); mana(2); g.cast(b2, g.castable(b2, 'hand')); all();
  check('Door of Destinies: a spell of the chosen type puts a charge counter on it, and creatures of that type get +1/+1 for each', (door.counters || {}).charge === 1 && pt(g, b) === '3/3', [door.counters, pt(g, b)]);
}
for (const n of ['Timeless Dragon', 'Fanatic of Rhonas', 'Proven Combatant']) {
  const { g, put, all, mana } = pod();
  const c = put(n, 'graveyard'); mana(8);
  const o = g.graveyardKeywordOptions().find(x => x.obj === c);
  if (o) { g.useGraveyardKeyword(o); all(); }
  const tk = g.bf.find(x => x.isToken);
  check(`${n} eternalized: a 4/4 black Zombie token copy with no mana cost, the card exiled`, !!tk && pt(g, tk) === '4/4' && tk.def.colors.join() === 'B' && tk.def.subtypes.includes('Zombie') && tk.def.mv === 0 && c.zone === 'exile', tk && [pt(g, tk), tk.def.colors, tk.def.subtypes]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
