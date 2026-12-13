#!/usr/bin/env node
'use strict';
// T205: two untappers must not untap each other forever. Will saw the AI with two Kiora's Followers ("{T}: Untap another
// target permanent.") stall a live game: each Follower's tap ability looked like a reason to untap the other. An untap-only
// tap ability is no reason to untap its creature; the intended case (Thousand-Year Elixir untapping Krenko, Mob Boss so
// Krenko makes goblins twice) must keep working. Rows: scripts/fixtures/parts/t205-cards.json. The AI seat is seat 0.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/t205-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ok ${label}`); }
  else { failed++; console.log(`  FAIL ${label}${detail !== undefined ? ` (${JSON.stringify(detail)})` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = (names, qty) => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Hill Giant', ...names])].map(n => Object.assign({}, row(n), { qty: (qty && qty[n]) || 1 })).concat(['Forest', 'Island', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(names, qty) {
  const seats = [deckOf(names, qty), deckOf([])].map((d, i) => ({ deck: sim.loadDeck(d), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; }
  t.active = t.games[0];
  const g = t.games[0];
  const put = name => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== 'battlefield')).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; g.flush(); return ob; };
  return { t, g, put };
}
// Count activations of one card's abilities while the AI plays its main phase; a cap stops a runaway loop.
function play(g) {
  const n = {}; let total = 0;
  const orig = g.activate ? g.activate.bind(g) : null;
  if (orig) g.activate = function (obj, ...rest) { const k = obj && obj.def ? obj.def.name : '?'; n[k] = (n[k] || 0) + 1; if (++total > 60) throw new Error('runaway: ' + total + ' activations ' + JSON.stringify(n)); return orig(obj, ...rest); };
  let err = null;
  try { g.pilot.mainPhase(g); g.flush(); } catch (e) { err = e.message; }
  return { n, err };
}

console.log("two Kiora's Followers, one tapped: no endless untap loop");
{
  const { g, put } = pod(["Kiora's Follower"], { "Kiora's Follower": 2 });
  for (let i = 0; i < 4; i++) put('Forest');
  put("Kiora's Follower"); const b = put("Kiora's Follower");
  b.tapped = true;
  const r = play(g);
  check('the main phase ends (no runaway)', !r.err, r.err);
  check('no Follower untaps the other only so it can untap back', !(r.n["Kiora's Follower"] > 1), r.n);
}
console.log("Kiora's Follower + a tapped Llanowar Elves: the main phase still ends");
{
  const { g, put } = pod(["Kiora's Follower", 'Llanowar Elves']);
  put("Kiora's Follower"); const e = put('Llanowar Elves');
  e.tapped = true;
  const r = play(g);
  check('the main phase ends (no runaway)', !r.err, r.err);
}
console.log('Thousand-Year Elixir + Krenko, Mob Boss: Krenko is untapped and used again');
{
  const { g, put } = pod(['Thousand-Year Elixir', 'Krenko, Mob Boss']);
  for (let i = 0; i < 6; i++) put('Mountain');
  put('Thousand-Year Elixir'); put('Krenko, Mob Boss');
  const r = play(g);
  const goblins = g.bf.filter(o => /Goblin/.test((o.def.subtypes || []).join(' ') + ' ' + (o.def.typeLine || o.def.type_line || ''))).filter(o => o.def.name !== 'Krenko, Mob Boss').length;
  check('the main phase ends', !r.err, r.err);
  check('Krenko activated twice and the Elixir once', r.n['Krenko, Mob Boss'] >= 2 && r.n['Thousand-Year Elixir'] >= 1, r.n);
  check('goblins were made', goblins > 0, goblins);
}
console.log(`sim-part-t205: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
