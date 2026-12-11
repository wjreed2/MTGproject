#!/usr/bin/env node
'use strict';
// Part test: rule:legendary_spell (205.4e). A legendary instant or sorcery can be cast only while its caster controls a
// legendary creature or a legendary planeswalker. Game#castable checks it (supertypes + types, def.isLegendary); nothing
// reads card text. Table: scripts/fixtures/parts/legendary_spell.json; cards + IR: scripts/fixtures/parts/legendary_spell-cards.json.
//
// A row: { v: variation, card, me: [my battlefield], opp: [every opponent's battlefield], castable (the outcome) }.
// Every row has plenty of mana of each colour in the pool, so only the rule decides.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/legendary_spell-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/legendary_spell.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 2 })) });

function runRow(r) {
  const tag = `[${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  const seats = ['me', 'op'].map((nm, i) => ({ name: nm, deck: sim.loadDeck(deckOf(i === 0 ? [r.card, ...(r.me || [])] : (r.opp || []))), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.round = 5;
  const [g, op] = t.games; t.active = g;
  const put = (h, name, zone) => {
    const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    h.move(ob, zone); h.flush(); if (zone === 'battlefield') { ob.sick = false; ob.tapped = false; } return ob;
  };
  for (const nm of r.me || []) put(g, nm, 'battlefield');
  for (const nm of r.opp || []) put(op, nm, 'battlefield');
  const o = put(g, r.card, 'hand');
  for (let i = 0; i < 12; i++) g.you.pool.push('W', 'U', 'B', 'R', 'G', 'C');
  for (const h of t.games) h.dirty();
  check(`${tag}def is a legendary ${[...o.def.types].join('/')}`, o.def.isLegendary === !r.notLegendary);
  const info = g.castable(o, 'hand');
  check(`${tag}${r.castable ? 'castable' : 'not castable'}`, !!info === !!r.castable, { castable: !!info });
}

for (const r of table.rows) { if (process.env.ROW && r.card !== process.env.ROW) continue; runRow(r); }
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
