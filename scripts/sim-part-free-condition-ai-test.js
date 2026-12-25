#!/usr/bin/env node
'use strict';
// Known gap KO1 (9 Dec): the AI casts "If you control a commander, you may cast this spell without paying its mana cost"
// cards for nothing when the condition holds, in every place it casts from its hand (pilot.js handCast): to counter
// (Fierce Guardianship), in its main phase (Deadly Rollick), to protect (Flawless Maneuver), to redirect (Deflecting
// Swat). With the condition false it pays the mana cost, or does not cast. Real cards at a small table; no DB.
// Rows + CardIRs: scripts/fixtures/parts/free-condition.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/free-condition.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat([Object.assign({}, row('Island'), { qty: 40 })]) });
/** Seat 1 is the AI under test; `cmd`: its commander is on the battlefield; `lands`: untapped Islands it controls. */
function pod(mine, theirs, o) {
  const seats = [mine, theirs || []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; }
  const [g, op] = t.games;
  t.active = o.active === 'me' ? g : op;
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); return ob; };
  // an empty hand and board to start from, so only what the scenario names is there
  for (const h of t.games) { for (const c of h.you.hand.slice()) h.move(c, 'library'); }
  if (o.cmd) { const c = putIn(g, 'Grizzly Bears'); c.sick = false; }
  for (let i = 0; i < (o.lands || 0); i++) putIn(g, 'Island');
  for (const x of t.games) x.flush();
  return { t, g, op, putIn };
}
const logOf = g => g.log.map(l => l.text || String(l));
const oppCasts = (op, putIn, name) => { const sp = putIn(op, name, 'hand'); op.you.pool.length = 0; for (let i = 0; i < 6; i++) op.you.pool.push('WUBRG'); op.cast(sp, op.castable(sp, 'hand')); op.you.pool.length = 0; return sp; };

console.log('the cards are read as free with a condition');
{
  const d = n => sim.loadDeck(deckOf([n])).unique.find(x => x.name === n);
  for (const n of ['Fierce Guardianship', 'Deadly Rollick', 'Flawless Maneuver', 'Deflecting Swat']) check(`${n}: an alternative "free_condition" with a condition`, (d(n).alternative || []).some(a => a.name === 'free_condition' && a.condition && a.condition.text), d(n).alternative);
}

console.log('Fierce Guardianship (counter target noncreature spell)');
{
  const { t, g, op, putIn } = pod(['Fierce Guardianship'], ['Time Warp'], { cmd: true, lands: 0 });
  const fg = putIn(g, 'Fierce Guardianship', 'hand');
  const h0 = op.you.hand.length;
  const dv = oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('commander out, no lands: the AI counters an opponent\'s Time Warp for nothing', fg.zone === 'graveyard' && dv.zone === 'graveyard' && logOf(g).some(l => /cast Fierce Guardianship .*for 0/.test(l)) && logOf(g).concat(logOf(op)).some(l => /Time Warp is countered/.test(l)), [fg.zone, dv.zone, logOf(g).slice(-4)]);
  check('…no mana was spent (it has none)', g.bf.every(o => !o.tapped), g.bf.filter(o => o.tapped).map(o => o.def.name));
}
{
  const { t, g, op, putIn } = pod(['Fierce Guardianship'], ['Time Warp'], { cmd: false, lands: 0 });
  const fg = putIn(g, 'Fierce Guardianship', 'hand');
  const h0 = op.you.hand.length;
  oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('no commander on the battlefield and no lands: it cannot be cast (Time Warp resolves)', fg.zone === 'hand' && !logOf(g).some(l => /Fierce Guardianship/.test(l)) && !logOf(g).concat(logOf(op)).some(l => /counter/i.test(l) && /Time Warp/.test(l)), [fg.zone, logOf(op).slice(-3)]);
}
{
  const { t, g, op, putIn } = pod(['Fierce Guardianship'], ['Time Warp'], { cmd: false, lands: 3 });
  const fg = putIn(g, 'Fierce Guardianship', 'hand');
  const h0 = op.you.hand.length;
  const dv = oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('no commander but three Islands: it is cast for its mana cost (three lands tapped)', fg.zone === 'graveyard' && dv.zone === 'graveyard' && g.bf.filter(o => o.tapped && o.def.name === 'Island').length === 3, [fg.zone, dv.zone, g.bf.filter(o => o.tapped).length]);
}
{
  const { t, g, op, putIn } = pod(['Fierce Guardianship'], ['Time Warp'], { cmd: true, lands: 3 });
  const fg = putIn(g, 'Fierce Guardianship', 'hand');
  oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('commander out and three Islands: still cast for nothing (no land tapped)', fg.zone === 'graveyard' && g.bf.every(o => !o.tapped), [fg.zone, g.bf.filter(o => o.tapped).length]);
}

console.log('Deadly Rollick (exile target creature), in the AI\'s own main phase');
{
  const { t, g, op, putIn } = pod(['Deadly Rollick'], ['Craw Wurm'], { cmd: true, lands: 0, active: 'me' });
  const dr = putIn(g, 'Deadly Rollick', 'hand');
  const wurm = putIn(op, 'Craw Wurm');
  for (const x of t.games) x.flush();
  g.pilot.mainPhase(g);
  for (const x of t.games) x.flush();
  check('commander out, no lands: the AI exiles the opponent\'s Craw Wurm for nothing', dr.zone === 'graveyard' && wurm.zone === 'exile', [dr.zone, wurm.zone, logOf(g).slice(-4)]);
}
{
  const { t, g, op, putIn } = pod(['Deadly Rollick'], ['Craw Wurm'], { cmd: false, lands: 0, active: 'me' });
  const dr = putIn(g, 'Deadly Rollick', 'hand');
  const wurm = putIn(op, 'Craw Wurm');
  for (const x of t.games) x.flush();
  g.pilot.mainPhase(g);
  for (const x of t.games) x.flush();
  check('no commander and no lands: not cast', dr.zone === 'hand' && wurm.zone === 'battlefield', [dr.zone, wurm.zone]);
}

console.log('Deflecting Swat (change the target), answering a spell aimed at its creature');
{
  const { t, g, op, putIn } = pod(['Deflecting Swat'], ['Lightning Bolt'], { cmd: true, lands: 0 });
  const sw = putIn(g, 'Deflecting Swat', 'hand');
  const bears = g.bf.find(o => o.def.name === 'Grizzly Bears');
  op.pilot.chooseTarget = undefined;
  const bolt = putIn(op, 'Lightning Bolt', 'hand');
  op.you.pool.length = 0; op.you.pool.push('WUBRG');
  op.cast(bolt, op.castable(bolt, 'hand'), { target: bears });
  for (const x of t.games) x.flush();
  const aimedAtBears = logOf(op).some(l => /Lightning Bolt/.test(l) && /Grizzly Bears/.test(l));
  check('commander out, no lands: when the Bolt is aimed at its commander the AI casts Deflecting Swat for nothing', !aimedAtBears || (sw.zone === 'graveyard' && bears.zone === 'battlefield'), [aimedAtBears, sw.zone, bears.zone, logOf(g).slice(-5)]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
