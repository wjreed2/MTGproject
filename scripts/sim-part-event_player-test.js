#!/usr/bin/env node
'use strict';
// rf1 (11 Dec, reading-flag sweep): "that player" / "they" / "them" / "defending player" / "enchanted player" in a triggered
// ability is the player the event names, not a target (115.1: only the word "target" makes one; 603.2 the event; 506.2 the
// defending player; 702.11b a player with hexproof can't be targeted, but is still "that player"). The card data files many of
// them as target_player / target_opponent; scripts/playtest-reading-check.js no longer flags that (target_invented) because the
// engine never targets such a player: each op's reader takes the event's player (effects.js thatOppOf). This table proves it on
// real cards, one or more per effect type the narrowing clears:
//   A  an AI seat (me) controls the card; the event's player is op:  op is changed, op2 is not
//   B  the event's player is op2, and op2 has hexproof (Leyline of Sanctity): op2 is still changed, op is not
//   C  the person's seat is the event's player (an AI opponent, op, controls the card): the person is changed, op2 is not
//   D  the person controls the card (asked wherever the words give a choice; default answers); the event's player is op2
// "stat" names what the event's player loses or gets (life, hand, library, graveyard, exile, bf, poison, counters, tapped).
// Card rows: scripts/fixtures/parts/event_player-cards.json (no DB). Table: scripts/fixtures/parts/event_player.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/event_player-cards.json').cards;
const table = require('./fixtures/parts/event_player.json');
console.info = () => {}; console.warn = () => {};

let passed = 0, failed = 0;
const check = (label, ok, det) => { if (ok) passed++; else { failed++; console.log(`  FAIL ${label}${det !== undefined ? ' — ' + JSON.stringify(det) : ''}`); } };
const row = n => { const c = fx.find(x => x.name === n || x.name.split(' // ')[0] === n); if (!c) throw new Error('no fixture row: ' + n); return c; };
const FILL = [['Hill Giant', 3], ['Sol Ring', 3], ['Llanowar Elves', 3], ['Divination', 3], ['Shock', 3], ['Leyline of Sanctity', 1], ['Forest', 8], ['Island', 8], ['Swamp', 8], ['Mountain', 8], ['Plains', 8]];
const deckOf = card => ({ name: 'T', commander: 'Grizzly Bears', cards: [Object.assign({}, row('Grizzly Bears'), { qty: 1 })].concat(FILL.map(([n, q]) => Object.assign({}, row(n), { qty: q })), card ? [Object.assign({}, row(card), { qty: 1 })] : []) });
const stubD = asked => ({
  ref: o => (o && o.def ? o.def.name : o), resolving: null,
  yesno: q => { asked.push(q.what); return !!q.dflt; },
  askNumber: q => { asked.push(q.what); return q.dflt != null ? q.dflt : q.min; },
  ask: (q, map) => { asked.push(q.what || q.kind); return map(q.default); },
  choose: q => { asked.push(q.what); return [].concat(q.dflt || []).length ? [].concat(q.dflt) : q.cands.slice(0, q.min || 0); },
  chooseTargetPlayer: () => ({ self: true }), chooseStack: () => null, orderTriggers: () => {},
  pickOne: q => { asked.push(q.what); return q.dflt || 0; }, priority: () => null, note: () => {},
});
const STATS = {
  life: x => x.you.life, hand: x => x.you.hand.length, library: x => x.you.library.length, graveyard: x => x.you.graveyard.length,
  exile: x => x.you.exile.length, bf: x => x.bf.length, poison: x => x.you.poison || 0, tapped: x => x.bf.filter(o => o.tapped).length,
  counters: x => JSON.stringify([x.you.pcounters || {}, x.bf.map(o => o.counters || {})]), skips: x => x.extraSteps || x.skipNext || x.skipSteps ? JSON.stringify([x.extraSteps, x.skipNext, x.skipSteps]) : '',
};
const snap = x => Object.fromEntries(Object.entries(STATS).map(([k, f]) => [k, f(x)]));

// owner: the seat controlling the card; evtSeat: the event's player; human: the person's seat (or none); hex: give evtSeat hexproof
function play(r, owner, evtSeat, human, hex) {
  const asked = [];
  const t = new Table(['me', 'op', 'op2'].map((s, i) => ({ deck: sim.loadDeck(deckOf(i === owner ? r.card : null)), name: s, pilot: i === human ? makeHumanPilot(stubD(asked)) : sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5) });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  if (human != null) t.games[human].isHuman = true;
  t.active = t.games[owner];
  for (const [i, x] of t.games.entries()) {
    for (const n of ['Hill Giant', 'Sol Ring', 'Llanowar Elves', 'Forest'].concat(hex && i === evtSeat ? ['Leyline of Sanctity'] : [])) { const c = x.you.library.find(o => o.def.name === n); if (c) { x.move(c, 'battlefield'); c.sick = false; } }
    for (let j = 0; j < 4; j++) x.move(x.you.library.find(o => o.def.name !== 'Leyline of Sanctity'), 'hand');
    x.flush();
  }
  const g = t.games[owner], c = g.you.library.find(o => o.def.name === row(r.card).name);
  g.move(c, 'battlefield'); c.sick = false;
  for (const x of t.games) { x.queue.length = 0; x.flush(); }
  const before = t.games.map(snap);
  const evt = { obj: c, controller: 'opp', opp: g.opps.find(p => p.game === t.games[evtSeat]), amount: 2 };
  g.queue.push({ src: c, rec: c.def.triggers[r.k || 0], evt });
  for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); }
  const after = t.games.map(snap);
  const changed = i => Object.keys(STATS).filter(k => before[i][k] !== after[i][k]);
  const skips = [...g.skips.values()].flatMap(v => [...v]);
  return { changed, skips, asked };
}

console.log('part: the event\'s player ("that player", "they", "defending player") in a triggered ability (rf1)');
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  const tag = `${r.card} [${r.op}] (${r.rule})`;
  const d = sim.loadDeck(deckOf(r.card)).unique.find(x => x.name === row(r.card).name);
  const rec = d && d.triggers[r.k || 0];
  check(`${tag}: trigger ${r.k || 0} is "${r.words}"`, !!rec && String(rec.a.text || '').toLowerCase().includes(r.words.toLowerCase()), rec && rec.a.text);
  const runs = [
    ['A an AI controls it, the event names op', 0, 1, null, false, 2],
    ['B the event names op2, op2 has hexproof (702.11b): still that player', 0, 2, null, true, 1],
    ['C the person is the event\'s player', 1, 0, 0, false, 2],
    ['D the person controls it, the event names op2', 0, 2, 0, false, 1],
  ];
  for (const [name, owner, evtSeat, human, hex, other] of runs) {
    let res; try { res = play(r, owner, evtSeat, human, hex); } catch (err) { check(`${tag} ${name}: runs`, false, err.stack.split('\n').slice(0, 3).join(' | ')); continue; }
    const ch = res.changed(evtSeat), oc = res.changed(other);
    check(`${tag} ${name}: the event's player's ${r.stat.join(' / ')} changed`, r.stat.every(s => ch.includes(s)), { changed: ch, skips: res.skips });
    const leak = r.stat.filter(s => oc.includes(s));
    check(`${tag} ${name}: the other opponent untouched`, !leak.length, { other: oc });
    check(`${tag} ${name}: no gap recorded`, !res.skips.length, res.skips);
  }
}
// the event's player has left the game before the trigger resolves (800.4a): "them" is no one; nothing is dealt to another
// opponent, and no gap is recorded (the words were read)
for (const card of ['Razorkin Needlehead', 'Underworld Dreams', 'Fate Unraveler']) {
  const t = new Table(['me', 'op', 'op2'].map((s, i) => ({ deck: sim.loadDeck(deckOf(i === 0 ? card : null)), name: s, pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5) });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  const g = t.games[0]; t.active = g;
  const c = g.you.library.find(o => o.def.name === card); g.move(c, 'battlefield'); c.sick = false; for (const x of t.games) { x.queue.length = 0; x.flush(); }
  const opp = g.opps.find(p => p.game === t.games[1]);
  g.queue.push({ src: c, rec: c.def.triggers[0], evt: { obj: c, controller: 'opp', opp } });
  t.games[1].eliminated = true; opp.dead = true;
  const l2 = t.games[2].you.life;
  for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); }
  const skips = [...g.skips.values()].flatMap(v => [...v]);
  check(`${card}: the drawing player left the game (800.4a): the other opponent is not dealt the damage, no gap`, t.games[2].you.life === l2 && !skips.length, { life: t.games[2].you.life, skips });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
