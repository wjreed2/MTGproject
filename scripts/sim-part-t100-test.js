#!/usr/bin/env node
'use strict';
// T100: play-only gaps of verified cards made real (Grand Master of Flowers, Aggravate): three seats, exact per-seat outcomes.
// Real rows and CardIRs from scripts/fixtures/parts/t100-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/parts/t100-cards.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const named = (g, n) => g.bf.filter(o => o.def.name === n);
const tokens = (g, n) => g.bf.filter(o => o.isToken && o.def.name === n);
const ctr = o => (o.counters && o.counters['+1/+1']) || 0;
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
}
const castFromHand = (g, name, setup) => { const o = g.you.hand.find(x => x.def.name === name) || g.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') g.move(o, 'hand'); if (setup) setup(o); const info = g.castable(o, 'hand'); if (!info) return { o, info }; g.cast(o, info); g.flush(); return { o, info }; };

console.log('module: T100');

console.log('Grand Master of Flowers: "as long as … seven or more loyalty counters on him" and "+1: target creature without first strike, double strike, or vigilance"');
{
  const { t, g, put } = pod([['Grand Master of Flowers', 'Monk of the Open Hand'], ['Hill Giant', 'Fencing Ace', 'Serra Angel', 'Elvish Archers'], ['Hill Giant']]);
  const me = g[0];
  const gm = put(me, 'Grand Master of Flowers');
  check('3 loyalty: not a creature, no flying, no indestructible; no gap of its own', !me.isCreature(gm) && !me.hasKw(gm, 'flying') && !me.hasKw(gm, 'indestructible') && !skipsOf(me, 'Grand Master of Flowers').length, skipsOf(me, 'Grand Master of Flowers'));
  const hg = put(g[1], 'Hill Giant'), fa = put(g[1], 'Fencing Ace'), sa = put(g[1], 'Serra Angel'), ea = put(g[1], 'Elvish Archers'), h2 = put(g[2], 'Hill Giant');
  let cands = null;
  me.pilot.chooseEnemyTargets = (gg, c, n, w, legal) => { const L = legal ? legal() : c; cands = L.map(o => o.def.name).sort(); return L.filter(o => o === hg).slice(0, n); };
  const op = me.loyaltyOptions(gm).find(o => /can't attack or block/.test(o.a.text || '') || (o.a.effects || []).some(e => e.op === 'restriction'));
  me.activateLoyalty(gm, op); me.flush(); t.settle(); me.flush();
  check('+1: the legal targets are the creatures WITHOUT first strike, double strike or vigilance (both Hill Giants; not Fencing Ace, Serra Angel, Elvish Archers)', JSON.stringify(cands) === JSON.stringify(['Hill Giant', 'Hill Giant']), cands);
  check('…the chosen Hill Giant can\'t attack (and can\'t block); the other seat\'s Hill Giant can; loyalty 4; no filter gap', !!g[1].cantAttackWhy(hg) && g[1].hasKw(hg, 'cant_block') && !g[2].cantAttackWhy(h2) && gm.counters.loyalty === 4 && !skipsOf(me, 'Grand Master of Flowers').length, [g[1].cantAttackWhy(hg), g[2].cantAttackWhy(h2), gm.counters.loyalty, skipsOf(me, 'Grand Master of Flowers')]);
  gm.counters.loyalty = 7; me.dirty();
  check('7 loyalty: a 7/7 creature with flying and indestructible', me.isCreature(gm) && me.chars(gm).power === 7 && me.chars(gm).toughness === 7 && me.hasKw(gm, 'flying') && me.hasKw(gm, 'indestructible'), [me.isCreature(gm), me.chars(gm).power]);
  gm.counters.loyalty = 6; me.dirty();
  check('…6 loyalty again: no longer a creature, no indestructible', !me.isCreature(gm) && !me.hasKw(gm, 'indestructible'), [me.isCreature(gm)]);
}

console.log('Aggravate: 1 damage to each creature target player controls; each creature dealt damage this way attacks this turn if able');
{
  const { t, g, put } = pod([['Aggravate', 'Hill Giant'], ['Hill Giant', 'Llanowar Elves'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Mountain', 5);
  const hg = put(g[1], 'Hill Giant'), el = put(g[1], 'Llanowar Elves'), mine = put(me, 'Hill Giant'), h2 = put(g[2], 'Hill Giant');
  me.pilot.chooseTargetPlayers = (gg, legal, min, max) => legal.filter(p => p.game === g[1]).slice(0, max);
  const ag = me.you.library.find(o => o.def.name === 'Aggravate'); me.move(ag, 'hand'); me.cast(ag, me.castable(ag, 'hand')); me.flush(); t.settle(); me.flush();
  check('the targeted seat\'s creatures take 1 each (Hill Giant 1 damage, Llanowar Elves dies); the other seats\' do not', hg.damage === 1 && el.zone === 'graveyard' && !h2.damage && !mine.damage, [hg.damage, el.zone, h2.damage, mine.damage]);
  check('…the damaged Hill Giant must attack this turn; the other seat\'s and your own do not; no filter gap', g[1].hasKw(hg, 'must_attack') && !g[2].hasKw(h2, 'must_attack') && !me.hasKw(mine, 'must_attack') && !skipsOf(me, 'Aggravate').length, [g[1].hasKw(hg, 'must_attack'), g[2].hasKw(h2, 'must_attack'), skipsOf(me, 'Aggravate')]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
