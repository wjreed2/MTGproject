#!/usr/bin/env node
'use strict';
// Part test P44b: the card-level blocking restrictions restriction:cant_block and restriction:cant_be_blocked (def.restrictions
// entries the data files on the card itself). The reading is engine2/sim/read/restriction.js blkCard / attCard (r.rd.blk /
// r.rd.att, fields only); Table#cardBlockWhy (each blocker / attacker pair), Table#blockSetWhy (one attacker's blockers) and
// Table#blockAllWhy (the whole declaration) decide from those fields, for the AI's declaration (Table#declareBlocks) and the
// person's (driver declareBlocks, which shows Table#cantBlockWhy / blockSetWhy / blockAllWhy as the refusal).
// Table: scripts/fixtures/parts/card_block.json; card rows + IR: scripts/fixtures/parts/card_block-cards.json (no DB).
//
// A row: { v, card, k, form (what the reader must make of the card's entry of kind k), how: 'read' | 'pair' | 'set',
//   me: [names] (the defending seat's battlefield), op: [names] (the attacking seat's), hand: N (cards in the defender's hand),
//   opHand: N, tap: [names] (tapped first), attach: [aura, host] (an Aura on a creature, wherever it is), gone: name (leaves the
//   battlefield before the check), gy: N (cards in the attacker's graveyard), cast: 'noncreature' | 'historic' (the attacker cast one this turn),
//   pair: [attacker, blocker] + ok (may that blocker block that attacker), why (words the refusal must hold),
//   set: [[attacker, [blockers]] …] + ok (is the whole declaration legal), aiOut: [names] (the AI, forced to propose the set,
//   ends up blocking without these) }.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RS = require('../engine2/sim/read/restriction');
const fx = require('./fixtures/parts/card_block-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/card_block.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const nm = n => String(n).replace(/ x\d+$/, '');
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names.map(nm), ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 4 })) });
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => x.name === name || x.name.split(' // ')[0] === name);
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;

function scene(r) {
  const mine = [...(r.me || []), ...(r.extraMe || [])], theirs = [...(r.op || []), ...(r.extraOp || [])];
  const seats = [{ deck: sim.loadDeck(deckOf(mine.concat(r.card))), name: 'me', pilot: sim.makePilot({ interaction: 'fire' }) },
    { deck: sim.loadDeck(deckOf(theirs.concat(r.card))), name: 'op', pilot: sim.makePilot({ interaction: 'fire' }) }];
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  const [g, h] = t.games;
  t.active = h; h.phase = 'combat';
  const put = (G, name) => {
    const ob = ['library', 'hand', 'graveyard'].map(z => G.you[z].find(x => same(x, name))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    G.move(ob, 'battlefield'); G.flush(); ob.sick = false; ob.tapped = false; return ob;
  };
  const objs = { me: {}, op: {} };
  for (const n of r.me || []) objs.me[n] = put(g, nm(n));
  for (const n of r.op || []) objs.op[n] = put(h, nm(n));
  const find = n => objs.op[n] || objs.me[n] || [g, h].map(G => G.bf.find(o => same(o, n))).find(Boolean);
  // Hands / graveyards: library cards moved there (any card will do).
  const fill = (G, zone, n) => { while (G.you[zone].length > n) { G.move(G.you[zone][0], 'library'); } while (G.you[zone].length < n) { const c = G.you.library.find(x => !x.def.isLand) || G.you.library[0]; G.move(c, zone); } G.flush(); };
  if (r.hand != null) fill(g, 'hand', r.hand);
  if (r.opHand != null) fill(h, 'hand', r.opHand);
  if (r.gy != null) fill(h, 'graveyard', r.gy);
  for (const n of r.tap || []) { const o = find(n); if (o) o.tapped = true; }
  if (r.attach) { const aura = find(r.attach[0]), host = find(r.attach[1]); aura.attachedTo = host; if (host.home !== aura.home) aura.pacifies = host; }
  if (r.cast) { const turn = t.turnId ? t.turnId() : undefined; h.you.castLog = (h.you.castLog || []).concat({ name: 'X', turn, types: r.cast === 'historic' ? ['artifact'] : ['instant'], noncreature: true, historic: r.cast === 'historic', mv: 1 }); h.you.spellsThisTurn = (h.you.spellsThisTurn || 0) + 1; }
  if (r.gone) { const o = find(r.gone); o.home.move(o, 'graveyard'); o.home.flush(); }
  for (const G of t.games) G.dirty();
  return { t, g, h, find };
}

function runRow(r) {
  const tag = `[${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  const d = defOf(r.card);
  if (r.form) {
    const rs = (d.restrictions || []).filter(x => x.kind === r.k).map(x => RS.cardRead(x, d));
    check(`${tag}read as ${r.form}`, rs.some(x => x.form === r.form), rs.map(x => x.form));
    check(`${tag}${r.unread ? 'left unread (a tail)' : 'no entry unread'}`, r.unread ? rs.some(x => x.unread) : rs.every(x => !x.unread), rs.map(x => x.unread));
  }
  if (r.how === 'read' || !r.how) return;
  const { t, g, h, find } = scene(r);
  if (r.how === 'pair') {
    const a = find(r.pair[0]), b = find(r.pair[1]);
    if (!a || !b) throw new Error('set-up: ' + r.pair);
    const ok = t.canBlock(g, b, h, a), why = t.cantBlockWhy(g, b, h, a);
    check(`${tag}${r.pair[1]} ${r.ok ? 'may' : "can't"} block ${r.pair[0]}${r.when ? ' ' + r.when : ''}`, ok === r.ok, { ok, why });
    if (!r.ok) {
      check(`${tag}the person is told why: "${why.trim()}"`, !!why && (!r.why || why.toLowerCase().includes(r.why.toLowerCase())), why);
      // The AI: its own choice never holds the pair, and a declaration that proposes it is cut (Table#declareBlocks).
      const opp = h.opps.find(p => p.game === g);
      const mine = g.pilot.chooseBlocks(g, [a], { attacker: h, table: t, cmdDmg: new Map([[a, null]]) });
      check(`${tag}the AI never blocks ${r.pair[0]} with ${r.pair[1]}`, !((mine.get(a) || []).includes(b)), [...mine].map(([x, y]) => x.def.name + '<' + y.map(z => z.def.name)));
      g.pilot.chooseBlocks = () => new Map([[a, [b]]]);
      const out = t.declareBlocks(h, new Map([[a, opp]]));
      check(`${tag}a declaration with it is refused`, !(out.get(a) && out.get(a).blockers.includes(b)));
    }
    return;
  }
  if (r.how === 'set') {
    const plan = r.set.map(([an, bs]) => [find(an), bs.map(find)]);
    let why = '';
    for (const [a, bs] of plan) { why = why || bs.map(b => t.cardBlockWhy(g, b, h, a)).find(Boolean) || t.blockSetWhy(h, a, bs); }
    why = why || t.blockAllWhy(g, h, [...new Set([].concat(...plan.map(p => p[1])))]);
    check(`${tag}${r.set.map(([an, bs]) => bs.join(' + ') + ' block ' + an).join(', ')}: ${r.ok ? 'legal' : 'refused'}`, !why === r.ok, why);
    if (!r.ok) check(`${tag}the person is told why: "${why}"`, !!why && (!r.why || why.toLowerCase().includes(r.why.toLowerCase())), why);
    if (r.aiOut) {
      const opp = h.opps.find(p => p.game === g);
      g.pilot.chooseBlocks = () => new Map(plan.map(([a, bs]) => [a, bs.slice()]));
      const out = t.declareBlocks(h, new Map(plan.map(([a]) => [a, opp])));
      const blocking = [].concat(...[...out.values()].map(x => x.blockers.map(b => b.def.name.split(' // ')[0])));
      check(`${tag}the AI's declaration ends without ${r.aiOut.join(', ') || 'nothing'}${r.aiIn ? ' and keeps ' + r.aiIn.join(', ') : ''}`, r.aiOut.every(n => !blocking.includes(n)) && (r.aiIn || []).every(n => blocking.includes(n)), blocking);
    }
  }
}

for (const r of table.rows) {
  try { runRow(r); } catch (e) { check(`[${r.v}] ${r.card}: ran`, false, e.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
