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
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const untapAll = g => { for (const o of g.bf) o.tapped = false; g.dirty(); };
const logSince = (g, n) => g.log.slice(n).map(l => l.text).join(' | ');
/** The next turn of `g` at the table (a later turn for plot): a new turn mark, main phase 1, lands untapped. */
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
