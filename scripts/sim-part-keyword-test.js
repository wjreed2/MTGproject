#!/usr/bin/env node
'use strict';
// P38: the keywords printed on a card (part keyword:<name>), read once by engine2/sim/read/keyword.js into def.rdKw, and
// what each does in the game. Real cards at a small table; no DB. Rows + CardIRs: scripts/fixtures/parts/keyword-cards.json.
// Table: scripts/fixtures/parts/keyword.json (each row: a keyword, a real card, its blockers and the outcome the rules give).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const K = require('../engine2/sim/read/keyword');
const fx = require('./fixtures/parts/keyword-cards.json').cards;
const table = require('./fixtures/parts/keyword.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat([Object.assign({}, row('Mountain'), { qty: 40 })]) });
function pod(mine, theirs) {
  const seats = [mine, theirs].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  const [g, op] = t.games;
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); ob.sick = false; h.flush(); return ob; };
  return { t, g, op, putIn };
}

console.log('the reader: printed flying / reach, and the wordings it leaves unread');
for (const r of table.reader) {
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card);
  const v = d.rdKw && d.rdKw[r.keyword];
  // (T326: Goddric, Cloaked Reveler's flying is named only in its "as long as" change: given by it, not printed)
  check(`${r.card}: ${r.keyword} ${r.unread ? 'is unread' : r.notPrinted ? 'is not printed (a change gives it)' : 'is read plainly'}`, v && (!!v.unread === !!r.unread) && (!!v.notPrinted === !!r.notPrinted), v);
}
{ const d = { keywords: new Map([['flying', null]]), text: '{TK}{TK}{TK} — Flying' }; K.parse(d);
  check('a sticker-cost keyword (Ancestral Hot Dog Minotaur shape) is unread', !!d.rdKw.flying.unread, d.rdKw); }
{ const d = { keywords: new Map([['reach', null]]), text: 'When this creature enters, search your library for a creature card with deathtouch, hexproof, reach, or trample and reveal it.' }; K.parse(d);
  check('a keyword only named in a sentence (Mwonvuli Beast Tracker) is unread', !!d.rdKw.reach.unread, d.rdKw); }

console.log('blocking: a creature with flying can be blocked only by creatures with flying or reach (702.9b, 702.17b)');
for (const r of table.blocks) {
  const { t, g, op, putIn } = pod([r.attacker], [r.blocker]);
  const a = putIn(g, r.attacker), b = putIn(op, r.blocker);
  const can = t.canBlock(op, b, g, a);
  check(`${r.blocker} ${r.legal ? 'can' : "can't"} block ${r.attacker}`, can === r.legal, can);
  // The AI defender: an illegal block it chooses is refused at declaration (509.1b).
  op.pilot.chooseBlocks = () => new Map([[a, [b]]]);
  const out = t.declareBlocks(g, new Map([[a, g.opps.find(p => p.game === op)]]));
  check(`…the AI seat's block is ${r.legal ? 'kept' : 'refused'}`, !!out.get(a) === r.legal, [...out.keys()].map(x => x.def.name));
  // The person's seat: the driver refuses with Table#cantBlockWhy's plain reason.
  const why = t.cantBlockWhy(op, b, g, a);
  check(`…the person's seat ${r.legal ? 'is offered the block' : 'is told why: ' + r.why}`, r.legal ? why === '' : why === r.why, why);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
