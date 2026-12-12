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

console.log("Thassa's Oracle: X is your devotion to blue, counted as the trigger resolves (no X paid)");
for (const libN of [2, 3]) {
  const { t, g, put } = pod([["Thassa's Oracle"], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0]; while (me.you.library.length > libN + 1) me.you.library.splice(me.you.library.findIndex(o => o.def.name !== "Thassa's Oracle"), 1);
  const th = me.you.library.find(o => o.def.name === "Thassa's Oracle"); me.move(th, 'battlefield'); me.flush(); t.settle(); me.flush();
  if (libN === 2) check('devotion to blue 2, two cards left in the library: you win the game (both opponents out); no gap', t.over && t.winner === me && g[1].over && g[2].over && !skipsOf(me, "Thassa's Oracle").length, [t.over, t.winner && t.winner.name, skipsOf(me, "Thassa's Oracle")]);
  else check('devotion 2, three cards left: no win, the game goes on; no gap', !t.over && !me.over && me.you.library.length === 3 && !skipsOf(me, "Thassa's Oracle").length, [t.over, me.you.library.length, skipsOf(me, "Thassa's Oracle")]);
}

console.log('Thought Monitor: affinity for artifacts (the data restates it as a static: the keyword\'s count, no gap)');
{
  const { t, g, put } = pod([['Thought Monitor', 'Ornithopter', 'Sol Ring'], ['Ornithopter'], ['Hill Giant']]);
  const me = g[0];
  const gen = name => { const o = me.you.hand.find(x => x.def.name === name) || me.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') me.move(o, 'hand'); for (let i = 0; i < 12; i++) me.you.pool.push('WUBRG'); const inf = me.castable(o, 'hand'); me.you.pool.length = 0; return inf ? inf.cost.generic : null; };
  check('no artifact: {6}{U} (6 generic)', gen('Thought Monitor') === 6, gen('Thought Monitor'));
  put(me, 'Ornithopter'); put(me, 'Sol Ring'); put(g[1], 'Ornithopter');
  check('two artifacts you control (an opponent\'s Ornithopter does not count): 4 generic', gen('Thought Monitor') === 4, gen('Thought Monitor'));
  lands(me, put, 'Island', 3);
  const h0 = me.you.hand.length; const { o, info } = castFromHand(me, 'Thought Monitor'); t.settle(); me.flush();
  check('…cast for {2}{U} with Sol Ring: flying, enters and draws two; no gap', !!info && o.zone === 'battlefield' && me.hasKw(o, 'flying') && me.you.hand.length === h0 - 1 + 2 && !skipsOf(me, 'Thought Monitor').length, [!!info, o.zone, me.you.hand.length - h0, skipsOf(me, 'Thought Monitor')]);
}

console.log("Imp's Mischief: change the target of target spell with a single target; you lose life equal to THAT spell's mana value");
{
  const { t, g, put } = pod([["Imp's Mischief", 'Hill Giant'], ['Lightning Bolt', 'Craw Wurm'], ['Hill Giant']]);
  const me = g[0], op = g[1]; const giant = put(me, 'Hill Giant'), wurm = put(op, 'Craw Wurm'), h2 = put(g[2], 'Hill Giant'); lands(me, put, 'Swamp', 3); lands(op, put, 'Mountain', 2);
  t.active = op; op.pilot.chooseAnyTarget = () => ({ obj: giant });
  const b = put(op, 'Lightning Bolt', 'hand'); t.running = true; op.cast(b, op.castable(b, 'hand')); op.flush(); const it = t.stack.find(x => x.obj === b);
  const l0 = me.you.life, lo = op.you.life, l2 = g[2].you.life;
  const o = put(me, "Imp's Mischief", 'hand'); me.cast(o, me.castable(o, 'hand'), { aim: it }); me.flush(); t.running = false; t.run(); for (const x of t.games) x.flush();
  check('the opponent\'s Lightning Bolt (mana value 1) leaves your Hill Giant: you lose 1 life (not the opponent, not the third seat); no gap', !giant.damage && me.you.life === l0 - 1 && op.you.life <= lo && g[2].you.life <= l2 && !skipsOf(me, "Imp's Mischief").length, [giant.damage, l0 - me.you.life, skipsOf(me, "Imp's Mischief")]);
  check('…the Bolt went elsewhere (3 damage dealt to another creature or player)', (wurm.damage || 0) === 3 || (h2.damage || 0) === 3 || op.you.life === lo - 3 || g[2].you.life === l2 - 3, [wurm.damage, h2.damage, lo - op.you.life, l2 - g[2].you.life]);
}

console.log('Hangarback Walker: "This creature enters with X +1/+1 counters on it" (a static the data filed): put as it enters, no gap');
{
  const { t, g, put } = pod([['Hangarback Walker'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Plains', 4);
  const o = me.you.library.find(x => x.def.name === 'Hangarback Walker'); me.move(o, 'hand');
  const inf = me.castable(o, 'hand'); me.cast(o, inf); me.flush(); t.settle(); me.flush();
  check('cast for {X}{X} with four lands: X = 2, it enters with two +1/+1 counters (2/2); no gap', inf && inf.x === 2 && o.zone === 'battlefield' && ctr(o) === 2 && me.chars(o).power === 2 && !skipsOf(me, 'Hangarback Walker').length, [inf && inf.x, ctr(o), skipsOf(me, 'Hangarback Walker')]);
  me.move(o, 'graveyard'); me.flush(); t.settle(); me.flush();
  const th = tokens(me, 'Thopter');
  check('…it dies: a 1/1 flying Thopter for each +1/+1 counter on it (two), none for the other seats', th.length === 2 && th.every(x => me.hasKw(x, 'flying') && me.chars(x).power === 1) && !g[1].bf.some(x => x.isToken), th.length);
}

console.log('Woe Strider: "This creature escapes with two +1/+1 counters on it" (702.138c): only when it escaped');
{
  const { t, g, put } = pod([['Woe Strider', 'Hill Giant', 'Ornithopter', 'Llanowar Elves', 'Raging Goblin'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0]; const o = put(me, 'Woe Strider');
  check('put onto the battlefield (not escaped): no counters, a Goat token; no gap', !ctr(o) && tokens(me, 'Goat').length === 1 && !skipsOf(me, 'Woe Strider').length, [ctr(o), skipsOf(me, 'Woe Strider')]);
  me.move(o, 'graveyard'); for (const n of ['Hill Giant', 'Ornithopter', 'Llanowar Elves', 'Raging Goblin']) put(me, n, 'graveyard');
  lands(me, put, 'Swamp', 5);
  const inf = me.castable(o, 'escape'); if (inf) { me.cast(o, inf); me.flush(); t.settle(); me.flush(); }
  check('cast with escape ({3}{B}{B}, exile four other cards): enters with two +1/+1 counters (5/4), the graveyard emptied; no gap', !!inf && o.zone === 'battlefield' && ctr(o) === 2 && me.chars(o).power === 5 && me.you.graveyard.length === 0 && !skipsOf(me, 'Woe Strider').length, [!!inf, o.zone, ctr(o), me.you.graveyard.length, skipsOf(me, 'Woe Strider')]);
}

console.log('Excalibur, Sword of Eden / Metalwork Colossus: "costs {X} less, where X is the total mana value of historic permanents / noncreature artifacts you control"');
{
  const { t, g, put } = pod([['Excalibur, Sword of Eden', 'Metalwork Colossus', 'Sol Ring', 'Grand Master of Flowers', 'Hill Giant'], ['Sol Ring'], ['Hill Giant']]);
  const me = g[0];
  const gen = name => { const o = me.you.hand.find(x => x.def.name === name) || me.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') me.move(o, 'hand'); for (let i = 0; i < 14; i++) me.you.pool.push('WUBRG'); const inf = me.castable(o, 'hand'); me.you.pool.length = 0; return inf ? inf.cost.generic : null; };
  check('nothing on the battlefield: {12} and {11}', gen('Excalibur, Sword of Eden') === 12 && gen('Metalwork Colossus') === 11, [gen('Excalibur, Sword of Eden'), gen('Metalwork Colossus')]);
  put(me, 'Sol Ring'); put(me, 'Grand Master of Flowers'); put(me, 'Hill Giant'); put(g[1], 'Sol Ring');
  check('your Sol Ring (1) and Grand Master of Flowers (legendary, 4), not Hill Giant or the opponent\'s Sol Ring: Excalibur costs 12-5 = 7', gen('Excalibur, Sword of Eden') === 7, gen('Excalibur, Sword of Eden'));
  check('…Metalwork Colossus counts only noncreature artifacts you control (Sol Ring): 11-1 = 10; no gap', gen('Metalwork Colossus') === 10 && !skipsOf(me, 'Metalwork Colossus').length && !skipsOf(me, 'Excalibur, Sword of Eden').length, [gen('Metalwork Colossus'), skipsOf(me, 'Metalwork Colossus')]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
