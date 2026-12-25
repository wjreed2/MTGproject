#!/usr/bin/env node
'use strict';
// Part test P35: amounts (engine2/sim/read/amount.js, the shared reader every part's number goes through; filter.js
// quantity computes from its fields). Table scripts/fixtures/parts/amount.json (cards p35-cards.json), runner
// scripts/sim-part-p26-run.js. Each row is a real card; the same words give the same number in damage, draw, life, token,
// counter and pump effects ("the sacrificed creature's power", "the greatest power among creatures you control").
const { runTable } = require('./sim-part-p26-run');
const sim = require('../engine2/sim');
const AMT = require('../engine2/sim/read/amount');
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/amount.json');
const pt = (c, k, p, t) => { const { g, o } = c.bfRef(k); const ch = o && (o.home || g).chars(o); return { ok: !!ch && ch.power === p && ch.toughness === t, det: ch ? ch.power + '/' + ch.toughness : 'gone' }; };
const extra = {
  // "discard up to N": the AI discards every card it may (so the step can do less than it said)
  discardAll(c) { c.G('me').pilot.chooseDiscardUpTo = (h, n) => h.you.hand.slice(0, n); },
  elves44: c => pt(c, 'me:Llanowar Elves', 4, 4),
  wurm64: c => pt(c, 'me:Craw Wurm', 6, 4),
  wurm31: c => pt(c, 'op:Craw Wurm', 3, 1),
  crawler2: c => pt(c, 'me:Psychosis Crawler', 2, 2),
  crawler3: c => pt(c, 'me:Psychosis Crawler', 3, 3),
  fae2: c => pt(c, 'me:Faeburrow Elder', 2, 2),
  fae3: c => pt(c, 'me:Faeburrow Elder', 3, 3),
  giant44: c => pt(c, 'me:Hill Giant', 4, 4),
  giant55: c => pt(c, 'me:Hill Giant', 5, 5),
  giant53: c => pt(c, 'me:Hill Giant', 5, 3),
  jarad44: c => pt(c, 'me:Jarad, Golgari Lich Lord', 4, 4),
};
let failed = runTable(table, extra);

// The reading: every amount of every table card is read (n.rda, no unread), and what the reader says about the words.
let p = 0, f = 0;
const ck = (label, ok, det) => { if (ok) { p++; console.log('  ✓ ' + label); } else { f++; console.log('  ✗ ' + label + (det !== undefined ? ' — ' + JSON.stringify(det) : '')); } };
const fx = require('./fixtures/parts/p35-cards.json').cards;
console.log('\nthe reading');
for (const name of [...new Set(table.rows.map(r => r.card))]) {
  const row = fx.find(x => x.name === name); if (!row) { ck(name + ': fixture row', false); continue; }
  const d = sim.loadDeck({ name: 'T', commander: 'Grizzly Bears', cards: [Object.assign({}, row, { qty: 1 })].concat(fx.filter(x => x.name === 'Grizzly Bears').map(x => Object.assign({}, x, { qty: 1 }))) }).unique.find(x => x.name === name);
  const un = [];
  const walk = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; for (const k of ['n', 'times']) if (e[k] && typeof e[k].kind === 'string') { const r = AMT.read(e[k]); if (!r || r.unread) un.push((r && r.unread) || k); } for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); } };
  for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements', 'manaAbilities']) for (const r of (d && d[k]) || []) walk(r.a.effects);
  ck(name + ': every amount read', !!d && !un.length, un);
}
const fields = (w, kind) => AMT.read(Object.assign({ kind: kind || 'variable', formula: w }));
const F = (label, w, want, kind) => { const r = fields(w, kind); ck(`"${w}" -> ${JSON.stringify(want)}`, !!r && !r.unread && Object.entries(want).every(([k, v]) => r[k] === v), r); };
F('x', 'X', { what: 'x' }, 'x');
F('twice', 'twice X', { mult: 2, base: 'x' });
F('half', 'half X, rounded down', { mult: 0.5, round: 'down', base: 'x' });
F('plus', 'that many plus one', { what: 'carry', plus: 1 });
F('minus', 'the number of cards in your hand minus 4', { what: 'count', count: 'cards', zone: 'hand', whose: 'you', plus: -4 });
F('triple', 'triple that damage', { what: 'carry', mult: 3 });
F('its power', 'equal to its power', { what: 'stat', stat: 'power', of: 'it', lki: true });
F('sacrificed', "the sacrificed creature's power", { what: 'stat', stat: 'power', of: 'sacrificed', lki: true });
F('mv', "that card's mana value", { what: 'stat', stat: 'mv', of: 'that' });
F('among', 'the greatest power among creatures you control', { what: 'among', agg: 'greatest', stat: 'power' });
F('players', 'for each opponent you have', { what: 'count', count: 'players' });
F('colours', 'for each color among permanents you control', { what: 'count', count: 'colours' });
F('counters', 'for each burden counter on The One Ring', { what: 'count', count: 'counters' });
F('removed', 'for each +1/+1 counter removed this way', { what: 'carry', step: 'counters_removed' });
ck('an unread amount is marked (a word nothing counts)', !!fields('the number of glimmering widgets on it').unread);
ck('a spell\'s amount is locked as it resolves; a permanent\'s static keeps updating', AMT.lockOf('resolve') === 'resolve' && AMT.lockOf('static') === 'continuous');
// 107.1b: a result below 0 is 0
{ const Fq = require('../engine2/sim/filter'); const g = { you: { hand: [1, 2], life: 40 }, bf: [], opps: [], table: null };
  ck('107.1b: "the number of cards in your hand minus 4" with two cards is 0', Fq.quantity(g, { kind: 'variable', formula: 'the number of cards in your hand minus 4' }, {}) === 0);
  ck('"that many minus one" after a step that did 0 is 0', Fq.quantity(g, { kind: 'variable', formula: 'that many cards minus one' }, { amount: 0 }) === 0);
  ck('"that many plus one" after a step that did 2 is 3', Fq.quantity(g, { kind: 'variable', formula: 'that many plus one' }, { amount: 2 }) === 3);
  ck('"half X, rounded up" with X 5 is 3', Fq.quantity(g, { kind: 'variable', formula: 'half X, rounded up' }, { x: 5 }) === 3); }
console.log(`\nreading: ${p} passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
