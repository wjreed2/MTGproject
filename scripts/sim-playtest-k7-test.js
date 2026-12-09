#!/usr/bin/env node
'use strict';
// engine2/sim: plot (702.170), monstrosity (701.37), riot (702.136), ravenous (702.156) … — K7. Real rows and CardIRs
// from scripts/fixtures/playtest-cards-k7.json; each card's sentences through the kernel at a small table.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-k7.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || (o && o.pilot && !Array.isArray(o.pilot) ? o.pilot : {})) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const F_sub = (g, o, s) => require('../engine2/sim/filter').hasSub(g, o, s);
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const untapAll = g => { for (const o of g.bf) o.tapped = false; g.dirty(); };
const logSince = (g, n) => g.log.slice(n).map(l => l.text).join(' | ');
/** The next turn of `g` at the table (a later turn for plot): a new turn mark, main phase 1, lands untapped. */
/** One combat for `ag`: `pairs` = [[attacker, defending game]], nobody blocks. */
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
const t0 = g => g.table;
function nextTurn(t, g) { t.round++; g.turnSeq++; g.turnKey = 'y' + g.turnSeq; t.active = g; g.phase = 'main1'; untapAll(g); }

console.log('module: K7');

console.log('Plot (702.170): Visage Bandit — plotted from hand as a sorcery, cast free on a later turn as a copy');
{
  const { t, g, put } = pod([['Visage Bandit', 'Hill Giant'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 3);
  const giant = put(me, 'Hill Giant');
  const vb = put(me, 'Visage Bandit', 'hand');
  check('no audit gap for the plot keyword', !skipsOf(me, 'Visage Bandit').length, skipsOf(me, 'Visage Bandit'));
  // timing: only on your own turn, in a main phase, with the stack empty (702.170a)
  t.active = op; check('not on an opponent\'s turn', !me.castable(vb, 'plot_exile')); t.active = me;
  me.phase = 'combat'; check('not outside a main phase', !me.castable(vb, 'plot_exile')); me.phase = 'main1';
  t.stack.push({ kind: 'ability', g: op, src: op.bf[0] || vb, label: 'x', effs: [], ctx: {}, resolve() {} });
  check('not with something on the stack', !me.castable(vb, 'plot_exile')); t.stack.length = 0;
  const info = me.castable(vb, 'plot_exile');
  check('plot cost {2}{U}', info && info.cost.generic === 2 && info.cost.pips.join('') === 'U', info && info.cost);
  const spells0 = me.you.spellsThisTurn, n0 = me.log.length;
  me.cast(vb, info);
  check('exiled face up and plotted; three lands paid', vb.zone === 'exile' && !!vb.plotted && me.bf.filter(o => o.def.isLand && o.tapped).length === 3, { z: vb.zone, p: vb.plotted, log: logSince(me, n0) });
  check('plotting is not casting (no spell cast this turn)', me.you.spellsThisTurn === spells0);
  check('not castable the turn it became plotted', !me.castable(vb, 'plot'));
  nextTurn(t, me);
  check('the same main phase, other player\'s turn: not castable (only as a sorcery)', (() => { t.active = op; const r = me.castable(vb, 'plot'); t.active = me; return !r; })());
  t.stack.push({ kind: 'ability', g: op, src: vb, label: 'x', effs: [], ctx: {}, resolve() {} });
  check('a later turn but a non-empty stack: not castable', !me.castable(vb, 'plot')); t.stack.length = 0;
  const ci = me.castable(vb, 'plot');
  check('a later turn, main phase: castable without paying its mana cost', ci && ci.cost.generic + ci.cost.pips.length === 0 && ci.plotCast, ci && ci.cost);
  me.pilot.chooseCreatures = (gg, c) => c.filter(o => o === giant);
  me.cast(vb, ci); me.flush();
  check('enters as a copy of Hill Giant, a Shapeshifter Rogue in addition (3/3)', vb.zone === 'battlefield' && vb.def.name === 'Hill Giant' && me.chars(vb).power === 3 && vb.def.subLc.includes('shapeshifter') && vb.def.subLc.includes('rogue') && vb.def.subLc.includes('giant'), { n: vb.def.name, s: vb.def.subLc });
  check('no mana spent: every land untapped', me.bf.filter(o => o.def.isLand && o.tapped).length === 0);
  check('a cast from exile (cast_spell from exile)', vb.castFrom === 'exile' && me.you.spellsThisTurn === 1, { f: vb.castFrom });
  check('it is no longer plotted', !vb.plotted);
}
{
  // A plotted card that leaves exile stops being plotted; plotting needs the mana.
  const { g, put } = pod([['Djinn of Fool\'s Fall'], []]);
  const me = g[0];
  const dj = put(me, "Djinn of Fool's Fall", 'hand');
  lands(me, put, 'Island', 3);
  check('Djinn: {3}{U} not payable with three lands', !me.castable(dj, 'plot_exile'));
  put(me, 'Island');
  const info = me.castable(dj, 'plot_exile');
  me.cast(dj, info);
  check('Djinn plotted with four lands', dj.zone === 'exile' && !!dj.plotted);
  me.move(dj, 'hand'); me.move(dj, 'exile');
  check('back in exile by another way: not plotted any more', !dj.plotted && !me.castable(dj, 'plot'));
}

console.log('Plot: "When this card becomes plotted" (Aloe Alchemist, Longhorn Sharpshooter)');
{
  const { t, g, put } = pod([['Aloe Alchemist', 'Llanowar Elves'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Forest', 2);
  const elves = put(me, 'Llanowar Elves');
  const aloe = put(me, 'Aloe Alchemist', 'hand');
  me.pilot.chooseOwnTargets = (gg, c) => c.filter(o => o === elves);
  me.pilot.choosePumpTarget = (gg, c) => c.filter(o => o === elves);
  me.cast(aloe, me.castable(aloe, 'plot_exile')); me.flush();
  const ch = me.chars(elves);
  check('Aloe Alchemist plotted: target creature gets +3/+2 and gains trample until end of turn (Llanowar Elves 4/3 trample)', ch.power === 4 && ch.toughness === 3 && ch.keywords.has('trample'), { p: ch.power, t: ch.toughness, k: [...ch.keywords] });
  check('the trigger\'s source stays in exile, plotted', aloe.zone === 'exile' && !!aloe.plotted);
  t.endTurn ? t.endTurn() : null;
  nextTurn(t, me);
  for (const o of me.bf) if (o.mods) o.mods = o.mods.filter(m => !m.eot); me.dirty();
  const ci = me.castable(aloe, 'plot');
  me.cast(aloe, ci); me.flush();
  check('cast later for free: Aloe Alchemist on the battlefield, no new trigger (it was cast, not plotted)', aloe.zone === 'battlefield' && me.bf.filter(o => o.def.isLand && o.tapped).length === 0);
}
{
  const { g, put } = pod([['Longhorn Sharpshooter'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 4);
  const elf = put(op, 'Llanowar Elves');
  const ls = put(me, 'Longhorn Sharpshooter', 'hand');
  me.pilot.chooseAnyTarget = () => ({ obj: elf });     // the person's way of aiming: at the Elves
  const info = me.castable(ls, 'plot_exile');
  check('Longhorn Sharpshooter plot cost {3}{R}', info && info.cost.generic === 3 && info.cost.pips.join('') === 'R');
  me.cast(ls, info); me.flush();
  check('becomes plotted: it deals 2 damage to any target (the opponent\'s Llanowar Elves dies)', elf.zone === 'graveyard', elf.zone);
}
{
  const { g, put } = pod([['Longhorn Sharpshooter'], []]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 4);
  const ls = put(me, 'Longhorn Sharpshooter', 'hand');
  const life0 = op.you.life;
  me.cast(ls, me.castable(ls, 'plot_exile')); me.flush();
  check('no creature to aim at: 2 damage to an opponent', op.you.life === life0 - 2, op.you.life - life0);
}

console.log('Monstrosity (701.37): Fleecemane Lion, Hydra Broodmaster, Keepsake Gorgon, Alpha Deathclaw, Polis Crusher');
const monstroRec = o => o.def.activated.find(r => /monstrosity/i.test(r.a.text || ''));
{
  const { g, put } = pod([['Fleecemane Lion'], ['Lightning Bolt']]);
  const me = g[0];
  const lion = put(me, 'Fleecemane Lion');
  lands(me, put, 'Forest', 3); lands(me, put, 'Plains', 2);
  check('no audit gap', !skipsOf(me, 'Fleecemane Lion').length, skipsOf(me, 'Fleecemane Lion'));
  check('not monstrous yet: no hexproof, no indestructible', !me.hasKw(lion, 'hexproof') && !me.hasKw(lion, 'indestructible'));
  const rec = monstroRec(lion), info = me.activatable(lion, rec);
  check('{3}{G}{W}: Monstrosity 1 is activatable', !!info && info.cost.generic === 3);
  me.activate(lion, rec, info); me.flush();
  check('one +1/+1 counter (4/4), monstrous: hexproof and indestructible', lion.monstrous && (lion.counters || {})['+1/+1'] === 1 && me.chars(lion).power === 4 && me.hasKw(lion, 'hexproof') && me.hasKw(lion, 'indestructible'), { c: lion.counters, p: me.chars(lion).power });
  untapAll(me);
  const n0 = me.log.length;
  me.activate(lion, rec, me.activatable(lion, rec)); me.flush();
  check('activated again: already monstrous, no counter (701.37a)', (lion.counters || {})['+1/+1'] === 1 && /already monstrous/.test(logSince(me, n0)), { c: lion.counters });
  me.move(lion, 'hand'); me.move(lion, 'battlefield'); lion.sick = false;
  check('it left and came back: a new object, not monstrous, no hexproof', !lion.monstrous && !me.hasKw(lion, 'hexproof'));
  untapAll(me);
  me.activate(lion, rec, me.activatable(lion, rec)); me.flush();
  check('…so monstrosity works again', lion.monstrous && (lion.counters || {})['+1/+1'] === 1);
}
{
  const { g, put } = pod([['Hydra Broodmaster'], []]);
  const me = g[0];
  const hb = put(me, 'Hydra Broodmaster');
  lands(me, put, 'Forest', 5);
  const rec = monstroRec(hb), info = me.activatable(hb, rec);
  check('Hydra Broodmaster {X}{X}{G} with five lands: X = 2', info && info.x === 2, info && info.x);
  me.activate(hb, rec, info); me.flush();
  const hydras = me.bf.filter(o => o.isToken && o.def.name === 'Hydra');
  check('X +1/+1 counters (two), monstrous; when it becomes monstrous: X (two) X/X (2/2) Hydra tokens', hb.monstrous && (hb.counters || {})['+1/+1'] === 2 && hydras.length === 2 && hydras.every(o => me.chars(o).power === 2 && me.chars(o).toughness === 2), { c: hb.counters, h: hydras.map(o => me.chars(o).power) });
  check('no gap recorded', !skipsOf(me, 'Hydra Broodmaster').length, skipsOf(me, 'Hydra Broodmaster'));
}
{
  const { g, put } = pod([['Keepsake Gorgon'], ['Hill Giant', 'Llanowar Elves']]);
  const me = g[0], op = g[1];
  const kg = put(me, 'Keepsake Gorgon');
  lands(me, put, 'Swamp', 7);
  const giant = put(op, 'Hill Giant');
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).filter(o => o === giant).slice(0, n);
  me.activate(kg, monstroRec(kg), me.activatable(kg, monstroRec(kg))); me.flush();
  check('Keepsake Gorgon becomes monstrous: destroys target non-Gorgon creature an opponent controls (Hill Giant)', kg.monstrous && giant.zone === 'graveyard', giant.zone);
}
{
  const { g, put } = pod([['Alpha Deathclaw'], ['Hill Giant', 'Llanowar Elves']]);
  const me = g[0], op = g[1];
  const giant = put(op, 'Hill Giant'), elf = put(op, 'Llanowar Elves');
  lands(me, put, 'Swamp', 4); lands(me, put, 'Forest', 3);
  const ad = put(me, 'Alpha Deathclaw', 'hand');
  let k = 0; me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).filter(o => o === (k++ === 0 ? giant : elf)).slice(0, n);
  me.cast(ad, me.castable(ad, 'hand')); me.flush();
  check('Alpha Deathclaw enters: destroy target permanent (Hill Giant)', giant.zone === 'graveyard' && elf.zone === 'battlefield', [giant.zone, elf.zone]);
  nextTurn(t0(me), me); lands(me, put, 'Swamp', 2);
  ad.sick = false;
  const info = me.activatable(ad, monstroRec(ad));
  me.activate(ad, monstroRec(ad), info); me.flush();
  check('…becomes monstrous (4 counters): the same trigger again (Llanowar Elves)', ad.monstrous && (ad.counters || {})['+1/+1'] === 4 && elf.zone === 'graveyard', [elf.zone, ad.counters]);
}
{
  const { g, put } = pod([['Polis Crusher'], ['Serra Angel']]);
  const me = g[0];
  const pc = put(me, 'Polis Crusher');
  const rec = pc.def.triggers.find(r => /deals combat damage to a player/i.test(r.a.text || ''));
  const F = require('../engine2/sim/filter');
  check('Polis Crusher: "if this creature is monstrous" false before, true after', F.condition(me, rec.a.trigger.condition, { src: pc }) === false && (pc.monstrous = true) && F.condition(me, rec.a.trigger.condition, { src: pc }) === true);
}
{
  const { g, put } = pod([['Hythonia the Cruel', 'Llanowar Elves', 'Keepsake Gorgon'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const hy = put(me, 'Hythonia the Cruel'), elf = put(me, 'Llanowar Elves'), kg = put(me, 'Keepsake Gorgon'), giant = put(op, 'Hill Giant');
  lands(me, put, 'Swamp', 8);
  me.activate(hy, monstroRec(hy), me.activatable(hy, monstroRec(hy))); me.flush();
  check('Hythonia becomes monstrous: all non-Gorgon creatures destroyed (Elves, Hill Giant); the Gorgons stay', hy.zone === 'battlefield' && kg.zone === 'battlefield' && elf.zone === 'graveyard' && giant.zone === 'graveyard' && (hy.counters || {})['+1/+1'] === 3, [hy.zone, kg.zone, elf.zone, giant.zone]);
}
for (const mon of [false, true]) {
  const { t, g, put } = pod([['Polis Crusher'], ['Glorious Anthem']]);
  const me = g[0], op = g[1];
  const pc = put(me, 'Polis Crusher'), ga = put(op, 'Glorious Anthem');
  lands(me, put, 'Forest', 4); lands(me, put, 'Mountain', 2);
  if (mon) me.activate(pc, monstroRec(pc), me.activatable(pc, monstroRec(pc))), me.flush();
  const life0 = op.you.life;
  attackWith(t, me, [[pc, op]]);
  check(`Polis Crusher ${mon ? 'monstrous (7/7)' : 'not monstrous (4/4)'} deals combat damage: ${mon ? 'destroys target enchantment that player controls' : 'no trigger'}`, op.you.life === life0 - (mon ? 7 : 4) && (ga.zone === 'graveyard') === mon, [op.you.life - life0, ga.zone]);
}

console.log('Riot (702.136): Zhur-Taa Goblin, Gruul Spellbreaker, Arcbound Slasher, Rhythm of the Wild');
{
  const { g, put } = pod([['Zhur-Taa Goblin', 'Gruul Spellbreaker'], []]);
  const me = g[0];
  lands(me, put, 'Mountain', 2); lands(me, put, 'Forest', 3);
  const picks = [];
  me.pilot.chooseRiot = (gg, o) => { picks.push(o.def.name); return o.def.name === 'Zhur-Taa Goblin' ? 'counter' : 'haste'; };
  const zg = put(me, 'Zhur-Taa Goblin', 'hand');
  me.cast(zg, me.castable(zg, 'hand')); me.flush();
  check('Zhur-Taa Goblin: the controller chooses once; +1/+1 counter chosen: a 3/3 without haste', picks.length === 1 && (zg.counters || {})['+1/+1'] === 1 && me.chars(zg).power === 3 && !me.hasKw(zg, 'haste'), { picks, c: zg.counters });
  const gs = put(me, 'Gruul Spellbreaker', 'hand');
  me.cast(gs, me.castable(gs, 'hand')); me.flush();
  check('Gruul Spellbreaker: haste chosen: no counter, it has haste (and keeps it after the turn)', !(gs.counters || {})['+1/+1'] && me.hasKw(gs, 'haste'), gs.counters);
  for (const o of me.bf) if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot');
  check('…haste from riot does not end at end of turn', me.hasKw(gs, 'haste'));
  me.move(gs, 'hand'); me.move(gs, 'battlefield', {});
  check('…a new object: haste is gone unless chosen again (here: chosen again)', picks.length === 3);
}
{
  const { g, put } = pod([['Arcbound Slasher', 'Rhythm of the Wild', 'Zhur-Taa Goblin'], []]);
  const me = g[0];
  me.pilot.chooseRiot = () => 'counter';
  const as = put(me, 'Arcbound Slasher');
  check('Arcbound Slasher: modular 4 plus riot\'s additional counter: five +1/+1 counters', (as.counters || {})['+1/+1'] === 5, as.counters);
  put(me, 'Rhythm of the Wild');
  let n = 0; me.pilot.chooseRiot = () => { n++; return n === 1 ? 'counter' : 'haste'; };
  const zg = put(me, 'Zhur-Taa Goblin');
  check('Rhythm of the Wild gives Zhur-Taa Goblin a second riot: two choices (a counter and haste)', n === 2 && (zg.counters || {})['+1/+1'] === 1 && me.hasKw(zg, 'haste'), { n, c: zg.counters });
}
{
  const { g, put } = pod([['Zhur-Taa Goblin'], []]);
  const me = g[0], t = me.table;
  const zg = put(me, 'Zhur-Taa Goblin', 'hand');
  const P = require('../engine2/sim').makePilot({ interaction: 'fire' });
  me.phase = 'main1'; t.active = me;
  check('AI: before combat on its own turn: haste', P.chooseRiot(me, zg) === 'haste');
  me.phase = 'main2';
  check('AI: after combat: the counter', P.chooseRiot(me, zg) === 'counter');
  t.active = g[1]; me.phase = 'main1';
  check('AI: on another player\'s turn (flash): the counter', P.chooseRiot(me, zg) === 'counter');
}

console.log('Ravenous (702.156): Zoanthrope, Termagant Swarm, Exocrine');
{
  const { g, put } = pod([['Zoanthrope'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 3); lands(me, put, 'Mountain', 4);
  const giant = put(op, 'Hill Giant');
  const z = put(me, 'Zoanthrope', 'hand');
  me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] });
  const info = me.castable(z, 'hand');
  check('Zoanthrope {X}{U}{R} with seven lands: X = 5', info && info.x === 5, info && info.x);
  const h0 = me.you.hand.length, life0 = op.you.life;
  me.cast(z, info); me.flush();
  check('enters with X = 5 +1/+1 counters (a 0/0 with five: 5/5); X is 5 or more: draw a card', (z.counters || {})['+1/+1'] === 5 && me.chars(z).power === 5 && me.you.hand.length === h0 - 1 + 1, { c: z.counters, h: me.you.hand.length - h0 });
  check('Warp Blast: X (5) damage to any target (the opponent)', op.you.life === life0 - 5, op.you.life - life0);
  check('no gap recorded', !skipsOf(me, 'Zoanthrope').length, skipsOf(me, 'Zoanthrope'));
}
{
  const { g, put } = pod([['Termagant Swarm'], []]);
  const me = g[0];
  lands(me, put, 'Forest', 5);
  const ts = put(me, 'Termagant Swarm', 'hand');
  const info = me.castable(ts, 'hand');
  const h0 = me.you.hand.length;
  me.cast(ts, info); me.flush();
  check('Termagant Swarm X = 4: four counters, no card (X under 5)', info.x === 4 && (ts.counters || {})['+1/+1'] === 4 && me.you.hand.length === h0 - 1, { x: info.x, c: ts.counters });
  me.destroy ? me.destroy(ts) : me.move(ts, 'graveyard'); me.flush();
  check('Death Frenzy: dies as a 4/4: four 1/1 Tyranid tokens', me.bf.filter(o => o.isToken && /Tyranid/.test(o.def.name)).length === 4, me.bf.map(o => o.def.name));
  const ts2 = me.you.graveyard.find(o => o.def.name === 'Termagant Swarm');
  me.move(ts2, 'battlefield');
  check('put onto the battlefield without being cast: X = 0, no counters', !(ts2.counters || {})['+1/+1'], ts2.counters);
}

console.log('Bargain (702.166)');
const treasure = g => g.createToken(sim.cards.tokenDef({ name: 'Treasure', types: 'Artifact — Treasure' }));
/** Cast `name` from hand (the AI bargains when a Treasure is there); returns the card. */
function castIt(me, put, name, o) { const c = put(me, name, 'hand'); const info = me.castable(c, 'hand'); if (o && o.check) o.check(info); me.cast(c, info, o && o.aim ? { aim: o.aim } : undefined); me.flush(); return c; }
for (const bg of [false, true]) {
  const { g, put } = pod([['Candy Grapple', 'Stonesplitter Bolt', 'Archon\'s Glory', 'Llanowar Elves'], ['Craw Wurm x2']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 2); lands(me, put, 'Mountain', 2); lands(me, put, 'Plains', 1);
  const w1 = put(op, 'Craw Wurm'), w2 = put(op, 'Craw Wurm'), elf = put(me, 'Llanowar Elves');
  const tr = bg ? treasure(me) : null;
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).filter(o => o === w1).slice(0, n);
  let seen = null;
  castIt(me, put, 'Candy Grapple', { check: i => { seen = i && i.bargain; } });
  check(`Candy Grapple ${bg ? 'bargained (the Treasure sacrificed): -5/-5 instead (the 6/4 Craw Wurm dies)' : 'not bargained: -3/-3 (Craw Wurm 3/1)'}`, seen === bg && (bg ? w1.zone === 'graveyard' && tr.zone !== 'battlefield' : me.chars(w1).power === 3 && me.chars(w1).toughness === 1), [seen, w1.zone, bg ? null : me.chars(w1)]);
  if (bg) treasure(me);
  me.pilot.chooseOwnTargets = (gg, c) => c.filter(o => o === elf);
  me.pilot.choosePumpTarget = (gg, c) => c.filter(o => o === elf);
  castIt(me, put, "Archon's Glory");
  const ch = me.chars(elf);
  check(`Archon's Glory: +2/+2 ${bg ? 'and (bargained) flying and lifelink' : 'only'}`, ch.power === 3 && ch.toughness === 3 && ch.keywords.has('flying') === bg && ch.keywords.has('lifelink') === bg, { p: ch.power, k: [...ch.keywords] });
  if (bg) treasure(me);
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).filter(o => o === w2).slice(0, n);
  let xi = null; const sb = castIt(me, put, 'Stonesplitter Bolt', { check: i => { xi = i; } });
  const dmg = xi ? (bg ? 2 : 1) * xi.x : -1;
  check(`Stonesplitter Bolt X=${xi && xi.x}${bg ? ' bargained: twice X' : ': X'} damage (${dmg}) to the other Craw Wurm (toughness 4)`, xi && !!sb.bargained === bg && (dmg >= 4 ? w2.zone === 'graveyard' : w2.zone === 'battlefield' && w2.damage === dmg), [xi && xi.x, sb.bargained, w2.zone, w2.damage]);
}
{
  const { g, put } = pod([['High Fae Negotiator', 'Ice Out', "Johann's Stopgap"], ['Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 5);
  treasure(me);
  const life0 = me.you.life, olife = op.you.life;
  const hf = castIt(me, put, 'High Fae Negotiator');
  check('High Fae Negotiator bargained: each opponent loses 3, you gain 3; the Treasure is gone', hf.bargained && op.you.life === olife - 3 && me.you.life === life0 + 3 && !me.bf.some(o => o.def.name === 'Treasure'), [op.you.life - olife, me.you.life - life0]);
  me.move(hf, 'hand'); me.move(hf, 'battlefield');
  check('…put onto the battlefield again (not cast): not bargained, no trigger', !hf.bargained && op.you.life === olife - 3);
  untapAll(me); lands(me, put, 'Island', 3);
  const giant = put(op, 'Hill Giant');
  const js = put(me, "Johann's Stopgap", 'hand');
  check("Johann's Stopgap: {3}{U}, no token to bargain: 4 mana", me.castable(js, 'hand').cost.generic === 3);
  treasure(me);
  const ji = me.castable(js, 'hand');
  check('…with a Treasure the AI bargains it and it costs {2} less ({1}{U})', ji.bargain && ji.cost.generic === 1 && ji.cost.pips.join('') === 'U', ji && ji.cost);
}
{
  const { g, put } = pod([["Agatha's Champion", "Kellan's Lightblades"], ['Hill Giant', 'Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Forest', 5);
  const giant = put(op, 'Hill Giant');
  treasure(me);
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).filter(o => o === giant).slice(0, n);
  const ac = castIt(me, put, "Agatha's Champion");
  check("Agatha's Champion bargained: fights the Hill Giant (it dies; the 5/5 Champion takes 3)", giant.zone === 'graveyard' && ac.damage === 3, [giant.zone, ac.damage]);
}

{
  // Troublemaker Ouphe, Tenacious Tomeseeker, Realm-Scorcher Hellkite, Hamlet Glutton, Ice Out, Diminisher Witch (bargained)
  const { t, g, put } = pod([['Troublemaker Ouphe', 'Tenacious Tomeseeker', 'Realm-Scorcher Hellkite', 'Hamlet Glutton', 'Ice Out', 'Diminisher Witch', 'Shock'], ['Glorious Anthem', 'Hill Giant', 'Lightning Bolt']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Forest', 4); lands(me, put, 'Island', 4); lands(me, put, 'Mountain', 3);
  const ga = put(op, 'Glorious Anthem'), giant = put(op, 'Hill Giant');
  treasure(me);
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).slice(0, n);
  castIt(me, put, 'Troublemaker Ouphe');
  check('Troublemaker Ouphe bargained: exiles target artifact or enchantment an opponent controls (Glorious Anthem)', ga.zone === 'exile', ga.zone);
  untapAll(me); put(me, 'Shock', 'graveyard'); treasure(me);
  castIt(me, put, 'Tenacious Tomeseeker');
  check('Tenacious Tomeseeker bargained: target instant or sorcery card from your graveyard returns to hand (Shock)', me.you.hand.some(o => o.def.name === 'Shock'), me.you.hand.map(o => o.def.name));
  untapAll(me); treasure(me);
  const n0 = me.log.length;
  castIt(me, put, 'Realm-Scorcher Hellkite');
  check('Realm-Scorcher Hellkite bargained: adds four mana', me.you.pool.length === 4, [me.you.pool, logSince(me, n0).slice(0, 300)]);
  me.you.pool = []; untapAll(me);
  const hg = put(me, 'Hamlet Glutton', 'hand');
  check('Hamlet Glutton without a token: {5}{G}{G}', me.castable(hg, 'hand').cost.generic === 5);
  treasure(me);
  const hi = me.castable(hg, 'hand'), life0 = me.you.life;
  check('…bargained: {2} less ({3}{G}{G})', hi.bargain && hi.cost.generic === 3, hi.cost);
  me.cast(hg, hi); me.flush();
  check('…enters: you gain 3 life', me.you.life === life0 + 3);
  untapAll(me); treasure(me);
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).filter(o => o === giant).slice(0, n);
  castIt(me, put, 'Diminisher Witch');
  // W1 (roles.js): the Cursed Role is attached to the target — the Hill Giant has base power and toughness 1/1.
  { const role = me.bf.find(o => o.def.role === 'cursed');
    check('Diminisher Witch bargained: a Cursed Role attached to the Hill Giant (1/1); not flagged', !!role && role.attachedTo === giant && op.chars(giant).power === 1 && op.chars(giant).toughness === 1 && !skipsOf(me, 'Diminisher Witch').some(w => /Role/.test(w)), [role && role.attachedTo && role.attachedTo.def.name, op.chars(giant), skipsOf(me, 'Diminisher Witch')]); }
}
{
  // Ice Out: {1}{U}{U}, bargained {U}{U}: counter target spell.
  const { t, g, put } = pod([['Ice Out'], ['Lightning Bolt']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 2);
  const io = put(me, 'Ice Out', 'hand');
  check('Ice Out with two lands and no token: not castable ({1}{U}{U})', !me.castable(io, 'hand'));
  treasure(me);
  const lb = op.you.library.find(o => o.def.name === 'Lightning Bolt') || op.you.hand.find(o => o.def.name === 'Lightning Bolt');
  op.move(lb, 'stack'); const item = { kind: 'spell', g: op, obj: lb, label: 'Lightning Bolt', ctx: {}, resolve() { if (lb.zone === 'stack') op.move(lb, 'graveyard'); } }; t.stack.push(item);
  const ii = me.castable(io, 'hand');
  check('…with a Treasure: bargained for {U}{U}', ii && ii.bargain && ii.cost.generic === 0 && ii.cost.pips.length === 2, ii && ii.cost);
  me.cast(io, ii, { aim: item }); me.flush();
  check('…Lightning Bolt is countered', lb.zone === 'graveyard' && !t.stack.includes(item));
}

for (const bg of [false, true]) {
  // Brave the Wilds: bargained, a land you control becomes a 3/3 Elemental creature with haste (still a land); either way a basic land to hand.
  // Rowan's Grim Search: bargained, look at four, up to two back on top, the rest to the graveyard; either way draw two and lose 2 life.
  const { g, put } = pod([['Brave the Wilds', "Rowan's Grim Search"], ['Llanowar Elves']]);
  const me = g[0]; lands(me, put, 'Forest', 1); lands(me, put, 'Swamp', 3);
  me.pilot.wantsOptional = (h, c, k) => k === 'bargain' ? bg : false;
  if (bg) treasure(me);
  const fo = me.bf.find(o => o.def.name === 'Forest'), h0 = me.you.hand.length, l0 = me.you.library.length;
  me.pilot.chooseAnyTarget = () => ({ obj: fo });
  castIt(me, put, 'Brave the Wilds', { aim: fo });
  const ch = me.chars(fo), basic = me.you.hand.length === h0 + 1 && me.you.hand.some(o => o.def.types.has('land'));
  check(`Brave the Wilds ${bg ? 'bargained: the Forest is a 3/3 Elemental creature land with haste' : 'not bargained: no land animated'}; a basic land card to hand`,
    basic && (bg ? me.isCreature(fo) && ch.power === 3 && ch.toughness === 3 && fo.def.types.has('land') && me.hasKw(fo, 'haste') && F_sub(me, fo, 'elemental') : !me.isCreature(fo)), [basic, me.isCreature(fo), ch.power, ch.toughness]);
  untapAll(me);
  if (bg) treasure(me);
  const life0 = me.you.life, gy0 = me.you.graveyard.length, h1 = me.you.hand.length, top = me.you.library.slice(0, 4);
  castIt(me, put, "Rowan's Grim Search");
  const milled = me.you.graveyard.length - gy0 - 1;   // the spell itself goes to the graveyard too
  check(`Rowan's Grim Search ${bg ? 'bargained: of the top four, two or more go to the graveyard' : 'not bargained: nothing milled'}; draws two, loses 2 life`,
    me.you.life === life0 - 2 && me.you.hand.length === h1 + 2 && (bg ? milled >= 2 && milled <= 4 && top.filter(o => o.zone === 'graveyard').length === milled : milled === 0), [me.you.life, life0, milled, me.you.hand.length - h1]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
