#!/usr/bin/env node
'use strict';
// engine2/sim: cards a Playtest vs AI deck check blocked, made to work (no DB; wired into `npm test`).
// Real rows and CardIRs live in scripts/fixtures/playtest-cards.json (snapshot form). Each block runs the card's
// real ability through the kernel, at a two- or four-seat table where opponents matter, and asserts what the card says.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.cards.find(x => x.name === name); if (!c) throw new Error('not in playtest-cards.json: ' + name); return c; };
/** A deck of the named cards (one each, plus filler Forests) for one seat. */
const deckOf = (names, commander) => ({ name: 'T', commander: commander || 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });

/** A table of `n` seats, each with its own named cards; nothing shuffled or drawn, turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
/** Fire `obj`'s k-th triggered ability now, with `evt`, and let everything resolve. */
function fire(g, obj, k, evt) {
  const rec = obj.def.triggers[k || 0];
  const q = { src: obj, rec, evt: Object.assign({ obj, controller: 'you' }, evt || {}) };
  const ctx = g._triggerCtx(q);
  if (ctx) g._resolveTrigger(q, ctx);
  g.flush();
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];

console.log('Ancient Gold Dragon — tokens equal to the d20 roll');
{
  const { g, put } = pod([['Ancient Gold Dragon'], []]);
  const dr = put(g[0], 'Ancient Gold Dragon');
  const before = g[0].bf.filter(o => o.isToken).length;
  fire(g[0], dr, 0, { event: 'deal_combat_damage', amount: 7 });
  const made = g[0].bf.filter(o => o.isToken && o.def.name === 'Faerie Dragon').length - before;
  const roll = (g[0].log || []).map(l => l.text || String(l)).reverse().find(l => /rolled \d+ \(d20\)/.test(l));
  const rolled = roll ? +/rolled (\d+)/.exec(roll)[1] : null;
  check('a d20 is rolled and that many 1/1 flying Faerie Dragons are made', rolled != null && made === rolled && made >= 1 && made <= 20, { rolled, made });
  check('…and nothing is skipped', !skipsOf(g[0], 'Ancient Gold Dragon').length, skipsOf(g[0], 'Ancient Gold Dragon'));
}

console.log('Broodguard Elite — its counters go to another creature as it leaves');
{
  const { g, put } = pod([['Broodguard Elite'], []]);
  const bear = put(g[0], 'Grizzly Bears');
  const be = put(g[0], 'Broodguard Elite', 'battlefield', { withCounters: { '+1/+1': 4 } });
  check('it is on the battlefield with its four counters', be.zone === 'battlefield' && be.counters['+1/+1'] === 4, [be.zone, be.counters]);
  g[0].move(be, 'graveyard'); g[0].flush();
  check('it dies with four +1/+1 counters: the other creature gets the four', (bear.counters || {})['+1/+1'] === 4, bear.counters);
  check('…and nothing is skipped', !skipsOf(g[0], 'Broodguard Elite').length, skipsOf(g[0], 'Broodguard Elite'));
}

console.log('Curious Colossus — an opponent\'s creatures lose all abilities and are 1/1');
{
  const { g, put } = pod([['Curious Colossus'], ['Elvish Archdruid', 'Hill Giant', 'Llanowar Elves']]);
  const arch = put(g[1], 'Elvish Archdruid'), giant = put(g[1], 'Hill Giant'), elf = put(g[1], 'Llanowar Elves');
  check('before: the Archdruid pumps the other Elf (2/2) and taps for mana', g[1].chars(elf).power === 2 && g[1].sources().some(x => x.obj === arch), g[1].chars(elf));
  const cc = put(g[0], 'Curious Colossus');
  check('Curious Colossus enters: the Hill Giant is 1/1 now', g[1].chars(giant).power === 1 && g[1].chars(giant).toughness === 1, g[1].chars(giant));
  check('…the Archdruid lost its lord ability: the Elf is 1/1, not 2/2', g[1].chars(elf).power === 1, g[1].chars(elf));
  check('…and its mana ability', !g[1].sources().some(x => x.obj === arch), g[1].sources().filter(x => x.obj === arch).map(x => x.units));
  check('…the Colossus\'s own creatures are untouched', g[0].chars(cc).power === 7, g[0].chars(cc));
  check('…nothing is skipped', !skipsOf(g[0], 'Curious Colossus').length, skipsOf(g[0], 'Curious Colossus'));
  g[1].move(giant, 'hand'); g[1].flush(); g[1].move(giant, 'battlefield'); g[1].flush();
  check('a creature that leaves and comes back is a new object: 3/3 again', g[1].chars(giant).power === 3, g[1].chars(giant));
}

console.log('Kindred Judgment — choose a creature type, destroy all creatures that aren\'t of it');
{
  const { g, put } = pod([['Kindred Judgment', 'Llanowar Elves', 'Elvish Archdruid'], ['Hill Giant', 'Llanowar Elves']], { pilot: { chooseCreatureType: () => 'elf' } });
  const e0 = put(g[0], 'Llanowar Elves'), bear = put(g[0], 'Grizzly Bears');
  const giant = put(g[1], 'Hill Giant'), e1 = put(g[1], 'Llanowar Elves');
  for (let i = 0; i < 6; i++) put(g[0], 'Plains');
  const kj = ['library', 'hand'].map(z => g[0].you[z].find(x => x.def.name === 'Kindred Judgment')).find(Boolean);
  g[0].move(kj, 'hand');
  const info = g[0].castable(kj, 'hand');
  check('castable with six Plains', !!info);
  g[0].cast(kj, info); g[0].flush();
  check('the caster chose Elf: every Elf survives, on both sides', e0.zone === 'battlefield' && e1.zone === 'battlefield', [e0.zone, e1.zone]);
  check('…every other creature is destroyed, on both sides (the commander goes home)', bear.zone !== 'battlefield' && giant.zone === 'graveyard', [bear.zone, giant.zone]);
  check('…nothing is skipped', !skipsOf(g[0], 'Kindred Judgment').length, skipsOf(g[0], 'Kindred Judgment'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
