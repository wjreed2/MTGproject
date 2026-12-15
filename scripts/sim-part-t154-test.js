#!/usr/bin/env node
'use strict';
// T154: a mana ability that makes LESS than it costs, on a {T} ("{2}, {T}: Add one mana of any color": Celestial Prism, Castle
// Sengir): Game#sources offers it as an alternative (a colour change), used only when nothing else pays. At three seats (me,
// op, op2): the seat paying taps the filter and the two lands that feed it; the other seats' permanents are untouched.
// Rows: scripts/fixtures/parts/t154-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { parseCost } = require('../engine2/sim/mana');
const FX = require('./fixtures/parts/t154-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function pod(names) {
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, 'battlefield'); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}

// [card, the land feeding it (makes none of the colour), the cost paid]
const ROWS = [
  ['Celestial Prism', 'Forest', '{R}'],
  ['Castle Sengir', 'Forest', '{U}'],
  ['School of the Unseen', 'Forest', '{W}'],
  ['Aysen Abbey', 'Mountain', '{U}'],
  ['Koskun Keep', 'Island', '{B}'],
  ['Henge of Ramos', 'Island', '{G}'],
  ['Wizards\' School', 'Forest', '{B}'],
  ['An-Havva Township', 'Island', '{R}'],
];
for (const [card, land, cost] of ROWS) {
  console.log(`${card}: {2},{T} filter pays ${cost} from two ${land}s`);
  for (const seat of [0, 1, 2]) {
    const P = pod([card]); const g = P.g[seat];
    const src = P.put(g, card), ls = [P.put(g, land), P.put(g, land)];
    const others = P.g.filter(x => x !== g).map(x => [P.put(x, card), P.put(x, land), P.put(x, land)]).flat();
    const plan = g.planPay(parseCost(cost), null);
    check(`seat ${seat}: a payment is found`, !!plan);
    if (!plan) continue;
    g.pay(plan);
    check(`seat ${seat}: ${card} tapped`, src.tapped === true);
    check(`seat ${seat}: both ${land}s tapped (its {2})`, ls.every(o => o.tapped));
    check(`seat ${seat}: nothing tapped at the other seats`, others.every(o => !o.tapped));
    // one land alone cannot feed it (a filter never makes more mana)
    const Q = pod([card]); const h = Q.g[seat]; Q.put(h, card); Q.put(h, land);
    check(`seat ${seat}: one ${land} + ${card} cannot pay ${cost}`, !h.planPay(parseCost(cost), null));
  }
}
// the filter is never used where plain mana pays: three Forests pay {G}{G} without tapping it
{ const P = pod(['Celestial Prism']); const g = P.g[1]; const pr = P.put(g, 'Celestial Prism'); for (let i = 0; i < 3; i++) P.put(g, 'Forest');
  const plan = g.planPay(parseCost('{G}{G}'), null); g.pay(plan); check('op: {G}{G} paid by Forests, the Prism stays untapped', !pr.tapped); }
// an untapped-repeatable one ("{2}: Add one mana of any color", no {T}: Energy Refractor): T317, since origin plays a
// repeatable filter: it pays {R} from the two Forests that feed it, every Forest tapped, with no gap (it never makes more)
{ const P = pod(['Energy Refractor']); const g = P.g[2]; P.put(g, 'Energy Refractor'); const fs = [P.put(g, 'Forest'), P.put(g, 'Forest')];
  const plan = g.planPay(parseCost('{R}'), null);
  check('op2: Energy Refractor ({2}, no {T}) pays {R} from two Forests', !!plan);
  if (plan) g.pay(plan);
  check('op2: ... both Forests tapped for it', fs.every(o => o.tapped), fs.map(o => o.tapped));
  check('op2: ... and records no gap', ![...(g.skips.get('Energy Refractor') || [])].length, [...(g.skips.get('Energy Refractor') || [])]);
  const Q = pod(['Energy Refractor']); const h = Q.g[2]; Q.put(h, 'Energy Refractor'); Q.put(h, 'Forest');
  check('op2: one Forest + Energy Refractor cannot pay {R}', !h.planPay(parseCost('{R}'), null)); }

// "…deals 2 damage to target creature and 2 damage to target player or planeswalker" (Cunning Strike, Lunge): the second damage
// aims a player (or planeswalker). Three seats: the caster's opponents lose 2 life between them, an opposing creature is hit,
// the caster loses nothing.
const resolveAll = t => { t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };
for (const card of ['Cunning Strike', 'Lunge']) for (const seat of [0, 1, 2]) {
  const P = pod([card]); const g = P.g[seat];
  for (const l of ['Island', 'Island', 'Mountain', 'Mountain', 'Mountain']) P.put(g, l);
  const opps = P.g.filter(x => x !== g), gob = opps.map(x => P.put(x, 'Raging Goblin'));
  const life0 = P.g.map(x => x.you.life);
  const c = ['library', 'hand'].map(z => g.you[z].find(x => x.def.name === card)).find(Boolean); g.move(c, 'hand');
  const opt = g.castable(c, 'hand'); check(`${card} seat ${seat}: castable`, !!opt); if (!opt) continue;
  g.cast(c, opt); resolveAll(P.t); for (const x of P.g) x.flush();
  const lost = P.g.map((x, i) => life0[i] - x.you.life);
  check(`${card} seat ${seat}: the caster loses no life`, lost[seat] === 0, lost);
  check(`${card} seat ${seat}: its opponents lose 2 life in all`, lost.reduce((a, b) => a + b, 0) === 2, lost);
  check(`${card} seat ${seat}: an opposing Raging Goblin died`, gob.some(o => o.zone === 'graveyard'));
  check(`${card} seat ${seat}: no gap recorded`, ![...(g.skips.get(card) || [])].length, [...(g.skips.get(card) || [])]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
