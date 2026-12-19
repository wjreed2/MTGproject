#!/usr/bin/env node
'use strict';
// Known gap (10 Dec): the AI pays a cost that is not mana in place of a spell's mana cost when it cannot pay the mana
// (pilot.js pitchCast, paid in Game#cast): Force of Will (1 life and a blue card), Force of Negation (a blue card, not
// on its own turn), Snuff Out (4 life, with a Swamp), Daze (return an Island). Read by the reader the person's seat
// uses (live/legal.js substOf). Real cards at a small table; no DB. Rows + CardIRs: scripts/fixtures/parts/pitch.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/pitch.json').cards;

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


const countered = (g, op, n) => logOf(g).concat(logOf(op)).some(l => new RegExp(n + ' is countered').test(l));

console.log('Force of Will');
{
  const { t, g, op, putIn } = pod(['Force of Will', 'Brainstorm'], ['Time Warp'], { lands: 0 });
  const fw = putIn(g, 'Force of Will', 'hand'), bs = putIn(g, 'Brainstorm', 'hand'), l0 = g.you.life;
  const tw = oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('no lands, a blue card in hand: the AI counters Time Warp', fw.zone === 'graveyard' && tw.zone === 'graveyard' && countered(g, op, 'Time Warp'), [fw.zone, tw.zone, logOf(g).slice(-4)]);
  check('…paying 1 life and exiling the blue card from its hand', g.you.life === l0 - 1 && bs.zone === 'exile', [l0 - g.you.life, bs.zone]);
}
{
  const { t, g, op, putIn } = pod(['Force of Will', 'Hill Giant'], ['Time Warp'], { lands: 0 });
  const fw = putIn(g, 'Force of Will', 'hand'), hg = putIn(g, 'Hill Giant', 'hand'), l0 = g.you.life;
  oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('no other blue card in hand: it cannot be cast (nothing paid)', fw.zone === 'hand' && hg.zone === 'hand' && g.you.life === l0 && !countered(g, op, 'Time Warp'), [fw.zone, hg.zone]);
}
{
  const { t, g, op, putIn } = pod(['Force of Will', 'Brainstorm'], ['Time Warp'], { lands: 5 });
  const fw = putIn(g, 'Force of Will', 'hand'), bs = putIn(g, 'Brainstorm', 'hand'), l0 = g.you.life;
  oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('five Islands: it pays the mana and keeps the card and the life', fw.zone === 'graveyard' && bs.zone === 'hand' && g.you.life === l0 && g.bf.filter(o => o.tapped).length === 5, [fw.zone, bs.zone, l0 - g.you.life, g.bf.filter(o => o.tapped).length]);
}
{
  const { t, g, op, putIn } = pod(['Force of Will', 'Brainstorm'], ['Time Warp'], { lands: 0 });
  const fw = putIn(g, 'Force of Will', 'hand'), bs = putIn(g, 'Brainstorm', 'hand');
  g.you.life = 5; for (const x of t.games) for (const p of x.opps || []) if (p.game === g) p.life = 5;
  oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('at 5 life it does not pay life for it', fw.zone === 'hand' && bs.zone === 'hand' && g.you.life === 5, [fw.zone, g.you.life]);
}

console.log('Force of Negation ("If it\'s not your turn")');
{
  const { t, g, op, putIn } = pod(['Force of Negation', 'Brainstorm'], ['Time Warp'], { lands: 0 });
  const fn = putIn(g, 'Force of Negation', 'hand'), bs = putIn(g, 'Brainstorm', 'hand'), l0 = g.you.life;
  const tw = oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('on an opponent\'s turn: the blue card is exiled, Time Warp is countered, no life paid', fn.zone !== 'hand' && bs.zone === 'exile' && countered(g, op, 'Time Warp') && g.you.life === l0, [fn.zone, bs.zone, l0 - g.you.life]);
  check('…and the countered spell is exiled, not put into the graveyard', tw.zone === 'exile', tw.zone);
}
{
  const { t, g, op, putIn } = pod(['Force of Negation', 'Brainstorm'], ['Time Warp'], { lands: 0, active: 'me' });
  const fn = putIn(g, 'Force of Negation', 'hand'), bs = putIn(g, 'Brainstorm', 'hand');
  oppCasts(op, putIn, 'Time Warp');
  for (const x of t.games) x.flush();
  check('on its own turn the alternative is not available: nothing is cast', fn.zone === 'hand' && bs.zone === 'hand', [fn.zone, bs.zone]);
}

console.log('Snuff Out ("If you control a Swamp, you may pay 4 life"), in the AI\'s own main phase');
{
  const { t, g, op, putIn } = pod(['Snuff Out', 'Swamp'], ['Hill Giant'], { lands: 0, active: 'me' });
  const so = putIn(g, 'Snuff Out', 'hand'), sw = putIn(g, 'Swamp'); sw.tapped = true;
  const hg = putIn(op, 'Hill Giant'), l0 = g.you.life;
  for (const x of t.games) x.flush();
  g.pilot.mainPhase(g);
  for (const x of t.games) x.flush();
  check('a tapped Swamp, no mana: it pays 4 life and destroys the opponent\'s Hill Giant', so.zone === 'graveyard' && hg.zone === 'graveyard' && g.you.life === l0 - 4, [so.zone, hg.zone, l0 - g.you.life, logOf(g).slice(-4)]);
}
{
  const { t, g, op, putIn } = pod(['Snuff Out'], ['Hill Giant'], { lands: 0, active: 'me' });
  const so = putIn(g, 'Snuff Out', 'hand'), hg = putIn(op, 'Hill Giant'), l0 = g.you.life;
  for (const x of t.games) x.flush();
  g.pilot.mainPhase(g);
  for (const x of t.games) x.flush();
  check('no Swamp: the condition fails, nothing is cast', so.zone === 'hand' && hg.zone === 'battlefield' && g.you.life === l0, [so.zone, hg.zone]);
}

console.log('Daze ("return an Island you control to its owner\'s hand")');
{
  const { t, g, op, putIn } = pod(['Daze'], ['Time Warp'], { lands: 1 });
  const dz = putIn(g, 'Daze', 'hand'), isl = g.bf.find(o => o.def.name === 'Island'); isl.tapped = true;
  // exactly the five mana Time Warp costs: nothing left to pay Daze's {1}
  const tw = putIn(op, 'Time Warp', 'hand'); op.you.pool.length = 0; for (let i = 0; i < 5; i++) op.you.pool.push('WUBRG'); op.cast(tw, op.castable(tw, 'hand'));
  for (const x of t.games) x.flush();
  check('one tapped Island: it is returned to hand and Daze is cast', dz.zone === 'graveyard' && isl.zone === 'hand', [dz.zone, isl.zone, logOf(g).slice(-4)]);
  check('the opponent, with no mana left, cannot pay {1}: Time Warp is countered', tw.zone === 'graveyard' && !op.you.extraTurns, logOf(g).concat(logOf(op)).filter(l => /Time Warp|Daze|counter/i.test(l)));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
