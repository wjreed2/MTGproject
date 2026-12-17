#!/usr/bin/env node
'use strict';
// P39b: the keywords level up (702.87, 711) and sunburst (702.44), read once by engine2/sim/read/keyword.js into
// def.rdKw['level up'] (cost, striations, P/T boxes, keyword lines) and def.rdKw.sunburst (instances, Modular—Sunburst),
// and run from those fields: k7e.js (the level up ability, the striations gated by Game#active, the P/T box a layer-7b
// static of layers.js), cards.js keywordTriggers + Game#_entered (sunburst's counters, read/keyword.js coloursSpent).
// Real cards at a small table; no DB. CardIRs: scripts/fixtures/parts/keyword-p39b-cards.json; table:
// scripts/fixtures/parts/keyword-p39b.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const K = require('../engine2/sim/read/keyword');
const LAY = require('../engine2/sim/layers');
const fx = require('./fixtures/parts/keyword-p39b-cards.json').cards;
const table = require('./fixtures/parts/keyword-p39b.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Wastes'];
const deckOf = names => ({ name: 'T', commander: 'Llanowar Elves', cards: [...new Set(['Llanowar Elves', ...names])].map(n => Object.assign({}, row(n), { qty: 1, commander: n === 'Llanowar Elves' }))
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) });
function pod(mine, theirs) {
  const seats = [mine, theirs].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  const [g, op] = t.games;
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); ob.sick = false; h.flush(); return ob; };
  return { t, g, op, put };
}
const ctr = (o, k) => ((o && o.counters) || {})[k] || 0;
const pt = (h, o) => { const c = h.chars(o); return c.power + '/' + c.toughness; };
const setLv = (h, o, n) => { o.counters = Object.assign({}, o.counters || {}, { level: n }); h.dirty(); };
const lvRec = o => o.def.activated.find(r => r.levelUpKw);
const actsOf = (h, o) => o.def.activated.concat(o.def.manaAbilities || []).filter(r => !r.levelUpKw && h.active(o, r)).map(r => r.a.text);
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])].filter(x => /keyword|level up|sunburst/i.test(x));
/** Cast `name` from the hand paying with exactly these lands (put untapped first). */
function castWith(name, lands, extra) {
  const P = pod([name, ...(extra || [])], []);
  const { g, put } = P;
  for (const l of lands) put(g, l);
  for (const e of extra || []) put(g, e);
  const o = put(g, name, 'hand');
  const info = g.castable(o, 'hand');
  if (info) { g.cast(o, info); g.flush(); }
  return Object.assign(P, { o, info });
}

// ── the reader ───────────────────────────────────────────────────────────────
console.log('the reader: level up\'s cost and striations, sunburst\'s instances, plain wordings only');
for (const r of table.levelBands) {
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card), v = d.rdKw && d.rdKw['level up'];
  check(`${r.card}: level up ${r.cost} read, two striations`, v && !v.unread && v.cost === r.cost && v.tiers.length === 2 && v.tiers[1].hi === Infinity, v);
}
{ const d = sim.loadDeck(deckOf([table.levelTail.card])).unique.find(x => x.name === table.levelTail.card);
  if (table.levelTail.read) check(`${table.levelTail.card}: protection in a striation is read (${table.levelTail.why})`, !!(d.rdKw['level up'] && !d.rdKw['level up'].unread) && !K.unreadOf(d).some(([k]) => k === 'level up'), d.rdKw['level up']);
  else check(`${table.levelTail.card}: protection in a striation is unread (a tail: ${table.levelTail.why})`, !!(d.rdKw['level up'] && d.rdKw['level up'].unread) && K.unreadOf(d).some(([k]) => k === 'level up'), d.rdKw['level up']); }
{ const d = { keywords: new Map([['level up', '{1}']]), text: 'Level up {1}\nLEVEL 1-3\n2/2\nLEVEL 2+\n3/3' }; K.parse(d);
  check('striations that overlap are unread, not guessed', !!d.rdKw['level up'].unread, d.rdKw); }
for (const n of ['Etched Oracle', 'Pentad Prism', 'Arcbound Wanderer']) {
  const d = sim.loadDeck(deckOf([n])).unique.find(x => x.name === n), v = d.rdKw && d.rdKw.sunburst;
  check(`${n}: sunburst read (one instance${n === 'Arcbound Wanderer' ? ', Modular—Sunburst' : ''})`, v && !v.unread && v.n === 1 && v.modular === (n === 'Arcbound Wanderer') && d.sunburst === 1, v);
}
{ const d = { keywords: new Map([['sunburst', null]]), text: 'Artifact creature spells you cast have sunburst.' }; K.parse(d);
  check('a sunburst only named in a sentence is unread as a printed keyword', !!d.rdKw.sunburst.unread, d.rdKw); }

// ── level up: the ability ─────────────────────────────────────────────────────
console.log('level up (702.87a): "[Cost]: Put a level counter on this permanent. Activate only as a sorcery."');
for (const name of table.levelActivate) {
  const { t, g, op, put } = pod([name], ['Llanowar Elves']);
  for (let i = 0; i < 6; i++) put(g, ['Plains', 'Island', 'Forest'][i % 3]);
  for (let i = 0; i < 2; i++) put(g, name === 'Student of Warfare' ? 'Plains' : 'Island');
  const o = put(g, name), rec = lvRec(o);
  const info = rec && g.activatable(o, rec);
  check(`${name}: one level up ability, activatable in its controller's main phase`, !!info, rec && rec.a.cost);
  if (!info) continue;
  const seen = [], push0 = t.push.bind(t);
  t.push = x => { seen.push({ kind: x.kind, src: x.src === o, lv: ctr(o, 'level') }); return push0(x); };
  g.activate(o, rec, info); g.flush(); t.run && t.run(); g.flush();
  t.push = push0;
  check(`${name}: it uses the stack (an ability item, no counter until it resolves)`, seen.length === 1 && seen[0].kind === 'ability' && seen[0].src && seen[0].lv === 0, seen);
  t.stack.push({ kind: 'ability', g: op, src: op.bf[0] || o, label: 'something', effs: [], ctx: {}, resolve: () => {} });
  check(`${name}: with something on the stack it cannot be activated (sorcery timing, 307.1)`, !g.activatable(o, rec));
  t.stack.pop();
  check(`${name}: resolved, one level counter`, ctr(o, 'level') === 1, ctr(o, 'level'));
  g.phase = 'combat';
  check(`${name}: not in combat`, !g.activatable(o, rec)); g.phase = 'main1';
  t.active = op;
  check(`${name}: not on an opponent's turn`, !g.activatable(o, rec)); t.active = g;
  check(`${name}: no level up gap recorded`, !skipsOf(g, name).length, skipsOf(g, name));
}

// ── level up: the striations ───────────────────────────────────────────────────
console.log('level symbols (711.2): base P/T and abilities by the band its level counters fall in');
for (const r of table.levelBands) {
  const { g, put } = pod([r.card], []);
  const o = put(g, r.card);
  for (const [n, want, has, hasnt] of r.bands) {
    setLv(g, o, n);
    const k = g.chars(o).keywords;
    check(`${r.card} at level ${n}: ${want}${has.length ? ', ' + has.join(', ') : ''}${hasnt.length ? '; not ' + hasnt.join(', ') : ''}`, pt(g, o) === want && has.every(x => k.has(x)) && hasnt.every(x => !k.has(x)), { pt: pt(g, o), kws: [...k] });
  }
  for (const [n, on] of r.act || []) {
    setLv(g, o, n);
    check(`${r.card} at level ${n}: its striation's ability ${on ? 'is' : 'is not'} had`, (actsOf(g, o).length > 0) === on, actsOf(g, o));
  }
  g.move(o, 'hand');
  check(`${r.card} in the hand (711.6): its printed P/T, no level counters`, !ctr(o, 'level') && pt(g, o) === row(r.card).row.power + '/' + row(r.card).row.toughness, pt(g, o));
}
// Coralhelm Commander LEVEL 4+: "Other Merfolk creatures you control get +1/+1." only at 4+; Kabira-like statics are gated too
{
  const { g, put } = pod(['Coralhelm Commander', 'Echo Mage'], []);
  const o = put(g, 'Coralhelm Commander');
  const d = sim.loadDeck(deckOf(['Coralhelm Commander'])).unique[0];
  void d;
  setLv(g, o, 3); const st3 = g.chars(o).power;
  setLv(g, o, 4);
  check('Coralhelm Commander level 3 -> 4: 3/3 -> 4/4 (the P/T box moves with the band)', st3 === 3 && pt(g, o) === '4/4', pt(g, o));
}

// ── level up through the layers ───────────────────────────────────────────────
console.log('the P/T box is a layer-7b static (613.4b): counters and pumps on top, a later "base P/T" effect over it, lost with its abilities');
for (const name of table.levelLayers) {
  const { g, put } = pod([name], []);
  const o = put(g, name);
  const r = K.kw(o.def, 'level up') || K.kw(LAY.own(o), 'level up'), top = r.tiers[1];
  setLv(g, o, top.lo);
  const want = top.pt.p + '/' + top.pt.t;
  check(`${name} at level ${top.lo}: ${want}`, pt(g, o) === want, pt(g, o));
  g.addCounter(o, '+1/+1', 1);
  check(`${name}: a +1/+1 counter applies on top of the box (layer 7c after 7b): ${top.pt.p + 1}/${top.pt.t + 1}`, pt(g, o) === (top.pt.p + 1) + '/' + (top.pt.t + 1), pt(g, o));
  g.addCounter(o, '+1/+1', -1);
  LAY.add(g, o, { pt: { p: 0, t: 1 } }, 'eot', null);
  check(`${name}: a later "has base power and toughness 0/1" wins by timestamp (613.7)`, pt(g, o) === '0/1', pt(g, o));
  o.fx = null; LAY.sync(g); g.dirty();
  check(`${name}: that effect gone, the box again: ${want}`, pt(g, o) === want, pt(g, o));
  LAY.add(g, o, { loseAbilities: true }, 'eot', null); LAY.sync(g); g.dirty();
  const printed = row(name).row.power + '/' + row(name).row.toughness;
  check(`${name}: losing all abilities loses the striations too: printed ${printed}`, pt(g, o) === printed, pt(g, o));
  o.fx = null; LAY.sync(g); g.dirty();
}

// ── level counters added, doubled, removed ────────────────────────────────────
console.log('level counters doubled (Doubling Season) or removed (Vampire Hexmage) move it between bands');
for (const name of table.levelCounters) {
  const { t, g, put } = pod([name, 'Doubling Season', 'Vampire Hexmage'], []);
  for (let i = 0; i < 4; i++) put(g, name === 'Kargan Dragonlord' ? 'Mountain' : 'Plains');
  put(g, 'Doubling Season');
  const o = put(g, name), rec = lvRec(o), r = K.kw(o.def, 'level up'), lo = r.tiers[0].lo, top = r.tiers[1];
  setLv(g, o, Math.max(0, lo - 1));
  g.activate(o, rec, g.activatable(o, rec)); g.flush(); t.run && t.run(); g.flush();
  check(`${name}: level up with Doubling Season puts two level counters (${lo - 1} -> ${lo + 1}), into LEVEL ${lo}`, ctr(o, 'level') === Math.max(0, lo - 1) + 2 && pt(g, o) === r.tiers[0].pt.p + '/' + r.tiers[0].pt.t, { lv: ctr(o, 'level'), pt: pt(g, o) });
  setLv(g, o, top.lo);
  check(`${name} at level ${top.lo}: ${top.pt.p}/${top.pt.t}`, pt(g, o) === top.pt.p + '/' + top.pt.t, pt(g, o));
  g.addCounter(o, 'level', -1);
  check(`${name}: one level counter removed: back in LEVEL ${r.tiers[0].lo} (${r.tiers[0].pt.p}/${r.tiers[0].pt.t})`, pt(g, o) === r.tiers[0].pt.p + '/' + r.tiers[0].pt.t, pt(g, o));
  const hex = put(g, 'Vampire Hexmage'), hr = hex.def.activated.find(x => /remove all counters/i.test(x.a.text || ''));
  g.pilot.chooseCounterRemoval = (h, cands) => cands.find(c => c === o) || cands[0];
  const hi = hr && g.activatable(hex, hr);
  if (hi) { g.activate(hex, hr, hi); g.flush(); t.run && t.run(); g.flush(); }
  const printed = row(name).row.power + '/' + row(name).row.toughness;
  check(`${name}: Vampire Hexmage removes all counters: no level counters, printed ${printed} (711.5)`, !!hi && ctr(o, 'level') === 0 && pt(g, o) === printed, { hi: !!hi, lv: ctr(o, 'level'), pt: pt(g, o) });
}

// ── sunburst ──────────────────────────────────────────────────────────────────
console.log('sunburst (702.44a): a +1/+1 counter (a creature) for each colour of mana spent to cast it');
for (const r of table.sunburstCreature) {
  const { g, o, info } = castWith(r.card, r.lands);
  check(`${r.card} cast with ${r.lands.join(', ')}: on the battlefield with ${r.want} +1/+1 counter${r.want === 1 ? '' : 's'}, no charge counters`, !!info && o.zone === 'battlefield' && ctr(o, '+1/+1') === r.want && !ctr(o, 'charge'), { cast: !!info, zone: o.zone, c: o.counters, spent: o.spentAs });
  check(`${r.card}: no sunburst gap`, !skipsOf(g, r.card).length, skipsOf(g, r.card));
}
console.log('… otherwise that many charge counters');
for (const r of table.sunburstCharge) {
  const { g, o, info } = castWith(r.card, r.lands);
  check(`${r.card} cast with ${r.lands.join(', ')}: ${r.want} charge counter${r.want === 1 ? '' : 's'}`, !!info && o.zone === 'battlefield' && ctr(o, 'charge') === r.want && !ctr(o, '+1/+1'), { cast: !!info, zone: o.zone, c: o.counters, spent: o.spentAs });
  check(`${r.card}: no sunburst gap`, !skipsOf(g, r.card).length, skipsOf(g, r.card));
}
console.log('0 when no mana was spent (cast for free) or it was not cast (702.44b)');
for (const name of table.sunburstFree) {
  { const { g, put } = pod([name], []);
    const o = put(g, name, 'hand'); const info = g.castable(o, 'free');
    if (info) { o.castFree = true; g.cast(o, info); g.flush(); }
    const cr = row(name).row.type_line.includes('Creature');
    check(`${name} cast without paying its mana cost: no counters${cr ? ' (a 0/0: put into the graveyard, 704.5f)' : ''}`, !!info && o.zone === (cr ? 'graveyard' : 'battlefield') && !ctr(o, '+1/+1') && !ctr(o, 'charge'), { cast: !!info, zone: o.zone, c: o.counters }); }
  { const { g, put } = pod([name], []);
    const o = put(g, name);
    const cr = row(name).row.type_line.includes('Creature');
    check(`${name} put onto the battlefield (not cast): no counters${cr ? ' (dies as a 0/0)' : ''}`, !ctr(o, '+1/+1') && !ctr(o, 'charge') && o.zone === (cr ? 'graveyard' : 'battlefield'), { zone: o.zone, c: o.counters }); }
}
{ // a creature that left and came back is a new object (400.7): what was spent on the old one does not count
  const { g, o } = castWith('Suntouched Myr', ['Plains', 'Island', 'Swamp']);
  const before = ctr(o, '+1/+1');
  g.move(o, 'hand'); g.move(o, 'battlefield'); g.flush();
  check('Suntouched Myr cast for W, U, B (3 counters), bounced and put back: 0 counters', before === 3 && !ctr(o, '+1/+1'), { before, after: o.counters });
}
{ const { o } = castWith('Etched Oracle', ['Plains', 'Island', 'Swamp', 'Mountain'], ['Doubling Season']);
  check('Etched Oracle (4 colours) with Doubling Season: it enters with 8 +1/+1 counters (one counter event, 614.1c)', ctr(o, '+1/+1') === 8, o.counters); }
{ const { o } = castWith('Pentad Prism', ['Island', 'Mountain'], ['Hardened Scales']);
  check('Pentad Prism (not a creature) with Hardened Scales: 2 charge counters, no +1/+1 counters', ctr(o, 'charge') === 2 && !ctr(o, '+1/+1'), o.counters); }
{ // Modular—Sunburst (702.43b): it dies and its +1/+1 counters go to an artifact creature
  const { t, g, o, put } = castWith('Arcbound Wanderer', ['Wastes', 'Wastes', 'Wastes', 'Island', 'Swamp', 'Swamp'], ['Ornithopter']);
  const myr = g.bf.find(x => x.def.name === 'Ornithopter');
  void put;
  check('Arcbound Wanderer cast with U, B and colourless: 2 +1/+1 counters', ctr(o, '+1/+1') === 2, o.counters);
  g.move(o, 'graveyard'); g.flush(); t.settle(); t.run && t.run(); g.flush();
  check('Arcbound Wanderer (2 counters) dies: Modular puts 2 +1/+1 counters on the artifact creature (Ornithopter)', ctr(myr, '+1/+1') === 2, { myr: myr.counters });
}

// ── "for each color of mana spent" read the same way (converge) ───────────────
console.log('"for each color of mana spent to cast it" (converge) counts the same colours');
for (const r of table.converge) {
  const { g, o, info } = castWith(r.card, r.lands);
  if (r.card === 'Painful Truths') check(`${r.card} cast with ${r.lands.join(', ')}: X = ${r.want} (draws ${r.want}, loses ${r.want} life)`, !!info && g.you.life === 40 - r.want && g.you.hand.length === r.want, { life: g.you.life, hand: g.you.hand.length, spent: o.spentAs });
  else check(`${r.card} cast with ${r.lands.join(', ')}: ${r.want} +1/+1 counters`, !!info && ctr(o, '+1/+1') === r.want, { c: o.counters, spent: o.spentAs });
  check(`${r.card}: read/keyword.js coloursSpent agrees (${r.want})`, K.coloursSpent(Object.assign({}, o, { wasCast: true })) === r.want, o.spentAs);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
