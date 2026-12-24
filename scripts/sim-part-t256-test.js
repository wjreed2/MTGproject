#!/usr/bin/env node
'use strict';
// T256: trigger:exiled card batches (read/trigger_exiled.js), rows at three seats (me, op, op2):
//  1. "Whenever one or more cards are put into exile from your hand or a spell or ability you control exiles one or more
//     permanents from the battlefield, put that many +1/+1 counters" (Hero of Bretagard; Ranar the Ever-Watchful's Spirit):
//     rd.alt, evt.by (Game#emitExiled: the seat whose spell or ability is resolving); a token exiled from the battlefield is
//     heard too; the data's two records of the one head trigger once (rd.dup); "that many" is the batch's count (batchCount).
//  2. "Whenever one or more cards an opponent owns are put into exile" (The Heron Moon): whose 'opp', once per batch.
// Rows: scripts/fixtures/parts/t256-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const L = require('./playtest-card-lock.js');
const FX = require('./fixtures/parts/t256-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const BASE = ['Grizzly Bears', 'Wind Drake', 'Hill Giant', 'Swords to Plowshares', 'Raise the Alarm'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set([...BASE, ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Plains', 'Island', 'Forest'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function pod(names) {
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (g, name) => ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean);
  const put = (g, name) => { const ob = find(g, name); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const hand = (g, name) => { const ob = g.you.library.find(x => x.def.name === name); g.move(ob, 'hand'); return ob; };
  const settle = () => { for (let i = 0; i < 4; i++) { t.settle(); for (const x of t.games) x.flush(); } };
  return { t, g: t.games, put, hand, settle };
}
const plus = o => (o.counters && o.counters['+1/+1']) || 0;
const castOn = (P, g, name, target) => {   // cast a spell at the target (the only creature the pilot may pick), resolved
  const s = P.hand(g, name); for (let i = 0; i < 3; i++) P.put(g, 'Plains');
  const info = g.castable(s, 'hand'); if (!info) return false;
  g.cast(s, info); P.settle(); return true;
};

for (const card of ['Hero of Bretagard', 'Ranar the Ever-Watchful', 'The Heron Moon']) {
  const d = sim.loadDeck(deckOf([card])).unique.find(x => x.name === card);
  check(`${card}: no words:trigger:exiled gap`, !L.partsOf(d).has('words:trigger:exiled'), [...L.partsOf(d)]);
}

for (const seat of [0, 1, 2]) {
  const other = (seat + 1) % 3, third = (seat + 2) % 3;
  console.log(`Hero of Bretagard at seat ${seat}`);
  // two cards from its controller's hand exiled together: one trigger, two counters
  { const P = pod(['Hero of Bretagard']); const g = P.g[seat]; const hero = P.put(g, 'Hero of Bretagard');
    const a = P.hand(g, 'Wind Drake'), b = P.hand(g, 'Hill Giant'); g.move(a, 'exile'); g.move(b, 'exile'); P.settle();
    check(`seat ${seat}: two cards from your hand exiled at once: two counters (once, that many)`, plus(hero) === 2, plus(hero));
    const c = P.hand(P.g[other], 'Wind Drake'); P.g[other].move(c, 'exile'); P.settle();
    check(`seat ${seat}: a card from an opponent's hand: nothing`, plus(hero) === 2, plus(hero));
    const e = P.g[seat].you.library.find(x => x.def.name === 'Forest'); g.move(e, 'exile'); P.settle();
    check(`seat ${seat}: a card from your library: nothing`, plus(hero) === 2, plus(hero)); }
  // your spell exiles an opponent's creature: one counter
  { const P = pod(['Hero of Bretagard']); const g = P.g[seat]; const hero = P.put(g, 'Hero of Bretagard');
    const v = P.put(P.g[other], 'Hill Giant');
    check(`seat ${seat}: Swords to Plowshares was cast`, castOn(P, g, 'Swords to Plowshares', v));
    check(`seat ${seat}: your spell exiled an opponent's creature: one counter`, v.zone === 'exile' && plus(hero) === 1, [v.zone, plus(hero)]); }
  // an opponent's spell exiles your creature: nothing
  { const P = pod(['Hero of Bretagard']); const g = P.g[seat]; const hero = P.put(g, 'Hero of Bretagard');
    const mine = P.put(g, 'Hill Giant'); const og = P.g[other];
    const s = P.hand(og, 'Swords to Plowshares'); for (let i = 0; i < 3; i++) P.put(og, 'Plains');
    const info = og.castable(s, 'hand'); if (info) og.cast(s, info); P.settle();
    const gone = mine.zone === 'exile' || hero.zone === 'exile';
    check(`seat ${seat}: an opponent's spell exiled your creature: no counter`, gone && (hero.zone === 'exile' || plus(hero) === 0), [mine.zone, hero.zone, plus(hero)]); }
  // your spell exiles a token from the battlefield: heard (Game#move's token path)
  { const P = pod(['Hero of Bretagard']); const g = P.g[seat]; const hero = P.put(g, 'Hero of Bretagard');
    const tg = P.g[third]; const ra = P.hand(tg, 'Raise the Alarm'); for (let i = 0; i < 2; i++) P.put(tg, 'Plains');
    const ri = tg.castable(ra, 'hand'); if (ri) tg.cast(ra, ri); P.settle();
    const toks = tg.bf.filter(o => o.isToken);
    check(`seat ${seat}: two Soldier tokens at seat ${third}`, toks.length === 2, toks.length);
    castOn(P, g, 'Swords to Plowshares');
    check(`seat ${seat}: your spell exiled a token: one counter`, tg.bf.filter(o => o.isToken).length === 1 && plus(hero) === 1, [tg.bf.filter(o => o.isToken).length, plus(hero)]); }

  console.log(`Ranar the Ever-Watchful at seat ${seat}`);
  { const P = pod(['Ranar the Ever-Watchful']); const g = P.g[seat]; P.put(g, 'Ranar the Ever-Watchful');
    const spirits = () => g.bf.filter(o => o.isToken).length;
    const v = P.put(P.g[other], 'Hill Giant'); castOn(P, g, 'Swords to Plowshares');
    check(`seat ${seat}: your spell exiled a creature: one Spirit (one trigger for the two records)`, v.zone === 'exile' && spirits() === 1, [v.zone, spirits()]);
    const a = P.hand(g, 'Wind Drake'); g.move(a, 'exile'); P.settle();
    check(`seat ${seat}: a card from your hand exiled: a second Spirit`, spirits() === 2, spirits());
    const c = P.hand(P.g[third], 'Wind Drake'); P.g[third].move(c, 'exile'); P.settle();
    check(`seat ${seat}: a card from an opponent's hand: nothing`, spirits() === 2, spirits()); }

  console.log(`The Heron Moon at seat ${seat}`);
  { const P = pod(['The Heron Moon']); const g = P.g[seat]; const moon = P.put(g, 'The Heron Moon');
    const rel = () => (moon.counters && moon.counters.release) || 0;
    const og = P.g[other], tg = P.g[third];
    og.move(og.you.library[0], 'exile'); tg.move(tg.you.library[0], 'exile'); P.settle();
    check(`seat ${seat}: two opponents' cards exiled at once: one release counter`, rel() === 1, rel());
    g.move(g.you.library[0], 'exile'); P.settle();
    check(`seat ${seat}: your own card exiled: nothing`, rel() === 1, rel());
    og.move(og.you.library[0], 'exile'); P.settle();
    check(`seat ${seat}: another opponent's card later: a second counter`, rel() === 2, rel()); }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
