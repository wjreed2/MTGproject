#!/usr/bin/env node
'use strict';
// T133: grant_ability shapes (cards one part away, blocked only by words:grant_ability): who receives the ability and
// who controls it, at three seats (me, op, op2), and the granted ability firing. Rows: scripts/fixtures/parts/t133-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const legal = require('../engine2/live/legal');
const FX = require('./fixtures/parts/t133-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : null; return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => (typeof x === 'function' ? x(c) : x === c))); },
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null,
  };
}
function pod(lists, opts) {
  opts = opts || {};
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: i === 0 && opts.human ? makeHumanPilot(stubD(opts.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const lands = (g, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
  return { t, g: t.games, put, lands, asked };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const P = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) { a.sick = false; a.tapped = false; }
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush();
}
module.exports = { pod, check, gaps, P };

const putTop = (g, name) => { const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
const resolveAll = t => { t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };


// ── Shape 1: "the next <kind> spell you cast this turn has <keyword>" on an ability that resolves (filed grant_ability) ──
console.log('Sloppity Bilepiper ("{2}, {T}, Sacrifice a creature: The next creature spell you cast this turn has cascade"): only its controller, only a creature spell, used up once');
{
  const { t, g, put, lands } = pod([['Sloppity Bilepiper', 'Hill Giant', 'Raging Goblin', 'Shock', 'Opt'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const sb = put(me, 'Sloppity Bilepiper'); put(me, 'Raging Goblin'); lands(me, 'Mountain', 7); lands(me, 'Island', 1);
  const rec = sb.def.activated.find(r => /cascade/.test(r.a.text));
  me.activate(sb, rec, me.activatable(sb, rec)); resolveAll(t); me.flush();
  check('Raging Goblin sacrificed, one spellNext cascade entry on my seat only', me.you.graveyard.some(o => o.def.name === 'Raging Goblin') && (me.spellNext || []).filter(x => x.kw === 'cascade').length === 1 && !(op.spellNext || []).length && !(op2.spellNext || []).length, me.spellNext);
  // op casts a creature spell: no cascade for op (the grant is mine)
  const oh = put(op, 'Hill Giant', 'hand'); lands(op, 'Mountain', 4);
  const olib = op.you.library.length; t.active = op; const oi = op.castable(oh, 'hand'); if (!oi) console.log('DBG', op.phase, op.bf.map(o => o.def.name + (o.tapped ? '*' : '')), op.you.hand.map(o => o.def.name)); op.cast(oh, oi); resolveAll(t); op.flush();
  check('op\'s Hill Giant resolves with no cascade (op exiled nothing)', oh.zone === 'battlefield' && op.you.exile.length === 0 && op.you.library.length === olib, [oh.zone, op.you.exile.length]);
  t.active = me;
  // a noncreature spell first does not use it up
  const opt = put(me, 'Opt', 'hand'); const ex0 = me.you.exile.length; me.cast(opt, me.castable(opt, 'hand')); resolveAll(t); me.flush();
  check('my Opt (not a creature spell) does not cascade and leaves the grant', me.you.exile.length === ex0 && (me.spellNext || []).length === 1, me.spellNext);
  putTop(me, 'Shock'); const hg = put(me, 'Hill Giant', 'hand');
  me.cast(hg, me.castable(hg, 'hand')); resolveAll(t); me.flush();
  const shock = me.you.graveyard.find(o => o.def.name === 'Shock');
  check('my Hill Giant cascades into Shock (cast free, now in my graveyard); grant used up', hg.zone === 'battlefield' && !!shock && !(me.spellNext || []).length, [hg.zone, !!shock, me.spellNext]);
  check('no gap on Sloppity', !gaps(me, 'Sloppity Bilepiper').length, gaps(me, 'Sloppity Bilepiper'));
}
console.log('Crackling Spellslinger ("When this creature enters, if you cast it, the next instant or sorcery spell you cast this turn has storm")');
{
  const { t, g, put, lands } = pod([['Crackling Spellslinger', 'Lightning Bolt', 'Opt', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  lands(me, 'Mountain', 6); lands(me, 'Island', 6);
  const opt = put(me, 'Opt', 'hand'); me.cast(opt, me.castable(opt, 'hand')); resolveAll(t); me.flush();
  const cs = put(me, 'Crackling Spellslinger', 'hand'); me.cast(cs, me.castable(cs, 'hand')); resolveAll(t); me.flush();
  check('cast Spellslinger: my seat holds a "next instant or sorcery" storm grant; op and op2 none', (me.spellNext || []).filter(x => x.kw === 'storm').length === 1 && !(op.spellNext || []).length && !(op2.spellNext || []).length, me.spellNext);
  const lb = put(me, 'Lightning Bolt', 'hand'); const life = [op.you.life, op2.you.life];
  me.pilot.chooseDamageTargets = undefined;
  me.cast(lb, me.castable(lb, 'hand')); resolveAll(t); me.flush();
  // storm count = 2 (Opt, Spellslinger): the Bolt plus two copies; no creatures out, so every Bolt hits an opponent
  const dealt = (life[0] - op.you.life) + (life[1] - op2.you.life);
  check('Lightning Bolt with storm: two copies (three Bolts, 9 damage in all to the opponents); grant used up', dealt === 9 && !(me.spellNext || []).length, { dealt, life: [op.you.life, op2.you.life] });
  check('my own life untouched (no Bolt aimed at me)', me.you.life === 40, me.you.life);
  check('no gap on Spellslinger', !gaps(me, 'Crackling Spellslinger').length, gaps(me, 'Crackling Spellslinger'));
}
console.log('Smoldering Stagecoach ("Whenever this Vehicle attacks, the next instant spell and the next sorcery spell you cast this turn each have cascade")');
{
  const { t, g, put, lands } = pod([['Smoldering Stagecoach', 'Divination', 'Shock', 'Opt', 'Lightning Bolt'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const st = put(me, 'Smoldering Stagecoach'); lands(me, 'Island', 6); lands(me, 'Mountain', 2);
  st.crewedKey = me.turnKey; me.dirty && me.dirty();   // crewed this turn (Game#crew sets crewedKey: a creature until end of turn)
  attackWith(t, me, [[st, op]]);
  check('it attacked: two spellNext cascade entries on my seat (instant, sorcery); none for op / op2', (me.spellNext || []).filter(x => x.kw === 'cascade').map(x => x.spell.type).sort().join(',') === 'instant,sorcery' && !(op.spellNext || []).length && !(op2.spellNext || []).length, me.spellNext);
  t.active = me; me.phase = 'main2';
  const orn = putTop(me, 'Ornithopter'); const lb = put(me, 'Lightning Bolt', 'hand');
  me.cast(lb, me.castable(lb, 'hand')); resolveAll(t); me.flush();
  check('my Lightning Bolt (instant, mana value 1) cascades into Ornithopter (cast free, on my battlefield) and uses up only the instant entry', orn.zone === 'battlefield' && (me.spellNext || []).map(x => x.spell.type).join(',') === 'sorcery', me.spellNext);
  putTop(me, 'Shock'); const dv = put(me, 'Divination', 'hand');
  me.cast(dv, me.castable(dv, 'hand')); resolveAll(t); me.flush();
  check('my Divination (sorcery) cascades into Shock; no entries left', me.you.graveyard.some(o => o.def.name === 'Shock') && !(me.spellNext || []).length, me.spellNext);
  check('no gap on Stagecoach', !gaps(me, 'Smoldering Stagecoach').length, gaps(me, 'Smoldering Stagecoach'));
}
console.log('Flockchaser Phantom ("Whenever this creature attacks, the next spell you cast this turn has convoke")');
{
  const { t, g, put, lands } = pod([['Flockchaser Phantom', 'Craw Wurm', 'Llanowar Elves', 'Raging Goblin', 'Hill Giant'], ['Craw Wurm', 'Llanowar Elves'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const fp = put(me, 'Flockchaser Phantom'); const el = put(me, 'Llanowar Elves'), rg = put(me, 'Raging Goblin'), hg = put(me, 'Hill Giant'); lands(me, 'Forest', 2);
  attackWith(t, me, [[fp, op]]);
  check('it attacked: one spellNext convoke entry on my seat; none for op / op2', (me.spellNext || []).filter(x => x.kw === 'convoke').length === 1 && !(op.spellNext || []).length && !(op2.spellNext || []).length, me.spellNext);
  t.active = me; me.phase = 'main2';
  const cw = put(me, 'Craw Wurm', 'hand');
  const info = me.castable(cw, 'hand');
  check('Craw Wurm ({4}{G}{G}) castable with two Forests plus convoke from my untapped creatures', !!info);
  if (info) { me.cast(cw, info); resolveAll(t); me.flush(); }
  check('Craw Wurm resolved; creatures of mine tapped for it; grant used up', cw.zone === 'battlefield' && [el, rg, hg].filter(o => o.tapped).length >= 3 && !(me.spellNext || []).length, [cw.zone, [el, rg, hg].map(o => o.tapped), me.spellNext]);
  // op has no grant: op's Craw Wurm with two Forests and an Elf is not castable
  lands(op, 'Forest', 2); put(op, 'Llanowar Elves'); const ocw = put(op, 'Craw Wurm', 'hand'); t.active = op;
  check('op\'s Craw Wurm (two Forests, one Elf, no grant) is not castable', !op.castable(ocw, 'hand'));
  check('no gap on Phantom', !gaps(me, 'Flockchaser Phantom').length, gaps(me, 'Flockchaser Phantom'));
}

// ── Shape 2: unearth granted to graveyard cards of a kind the filter names (any permanent card: 702.84a) ──
console.log('Mishra, Tamer of Mak Fawa ("Each artifact card in your graveyard has unearth {1}{B}{R}"): its controller\'s artifact cards only');
{
  const { t, g, put, lands } = pod([['Mishra, Tamer of Mak Fawa', 'Mind Stone', 'Hill Giant'], ['Mind Stone'], ['Mishra, Tamer of Mak Fawa', 'Mind Stone']]);
  const [me, op, op2] = g;
  put(me, 'Mishra, Tamer of Mak Fawa'); lands(me, 'Swamp', 2); lands(me, 'Mountain', 2);
  const ms = put(me, 'Mind Stone', 'graveyard'), hg = put(me, 'Hill Giant', 'graveyard');
  const oms = put(op, 'Mind Stone', 'graveyard'); lands(op, 'Swamp', 2); lands(op, 'Mountain', 2);
  const opts = me.graveyardKeywordOptions();
  check('my Mind Stone (a noncreature artifact) offers unearth {1}{B}{R}; my Hill Giant (not an artifact) none', opts.some(o => o.obj === ms && o.kind === 'unearth') && !opts.some(o => o.obj === hg), opts.map(o => o.obj.def.name + ':' + o.kind));
  check('op\'s Mind Stone: no unearth (Mishra is mine)', !op.graveyardKeywordOptions().some(o => o.obj === oms));
  const o2ms = put(op2, 'Mind Stone', 'graveyard'); lands(op2, 'Swamp', 3);
  check('op2 without Mishra in play: none; with op2\'s own Mishra out: op2\'s Mind Stone gets it, op\'s still none', !op2.graveyardKeywordOptions().length && (put(op2, 'Mishra, Tamer of Mak Fawa'), lands(op2, 'Mountain', 1), op2.graveyardKeywordOptions().some(o => o.obj === o2ms)) && !op.graveyardKeywordOptions().length);
  me.useGraveyardKeyword(opts.find(o => o.obj === ms)); resolveAll(t); me.flush();
  check('unearth resolves: my Mind Stone on my battlefield, unearthed, three lands tapped', ms.zone === 'battlefield' && me.bf.includes(ms) && ms.unearthed && me.bf.filter(o => o.def.isLand && o.tapped).length === 3, [ms.zone, ms.unearthed]);
  me.move(ms, 'graveyard');
  check('if it would leave the battlefield it is exiled instead', ms.zone === 'exile', ms.zone);
  check('no gap on Mishra', !gaps(me, 'Mishra, Tamer of Mak Fawa').length, gaps(me, 'Mishra, Tamer of Mak Fawa'));
}
console.log('Solemn Doomguide ("Each creature card in your graveyard that\'s a Cleric, Rogue, Warrior, and/or Wizard has unearth {1}{B}")');
{
  const { t, g, put, lands } = pod([['Solemn Doomguide', 'Fiend Hunter', 'Merfolk Looter', 'Hill Giant'], ['Merfolk Looter'], []]);
  const [me, op] = g;
  put(me, 'Solemn Doomguide'); lands(me, 'Swamp', 4);
  const fh = put(me, 'Fiend Hunter', 'graveyard'), ml = put(me, 'Merfolk Looter', 'graveyard'), hg = put(me, 'Hill Giant', 'graveyard');
  const oml = put(op, 'Merfolk Looter', 'graveyard'); lands(op, 'Swamp', 2);
  const opts = me.graveyardKeywordOptions();
  check('Fiend Hunter (Cleric) and Merfolk Looter (Rogue) offer unearth {1}{B}; Hill Giant (Giant) none', opts.some(o => o.obj === fh) && opts.some(o => o.obj === ml) && !opts.some(o => o.obj === hg) && opts.every(o => o.cost.generic === 1), opts.map(o => o.obj.def.name));
  check('op\'s Merfolk Looter: none (the Doomguide is mine)', !op.graveyardKeywordOptions().length);
  me.useGraveyardKeyword(opts.find(o => o.obj === ml)); resolveAll(t); me.flush();
  check('my Merfolk Looter returns with haste (unearthed)', ml.zone === 'battlefield' && ml.unearthed && me.hasKw(ml, 'haste'), [ml.zone, ml.unearthed]);
  check('no gap on the Doomguide', !gaps(me, 'Solemn Doomguide').length, gaps(me, 'Solemn Doomguide'));
}

// ── Shape 3: a granted ward filed as grant_ability (cards.js wardRecords): the lock reads the refiled record ──
console.log('Mishra, Tamer of Mak Fawa (\'Permanents you control have "Ward—Sacrifice a permanent."\'): my Murder at op\'s creatures');
{
  const { t, g, put, lands } = pod([['Murder', 'Merfolk Looter'], ['Mishra, Tamer of Mak Fawa', 'Merfolk Looter'], ['Merfolk Looter']]);
  const [me, op, op2] = g;
  const mt = put(op, 'Mishra, Tamer of Mak Fawa'); const oml = put(op, 'Merfolk Looter'); const o2ml = put(op2, 'Merfolk Looter'); const ml = put(me, 'Merfolk Looter');
  check('op\'s Merfolk Looter and Mishra have ward (op\'s Mishra); op2\'s Looter and mine do not', op.hasKw(oml, 'ward') && op.hasKw(mt, 'ward') && !op2.hasKw(o2ml, 'ward') && !me.hasKw(ml, 'ward'));
  op2.move(o2ml, 'graveyard');   // op\'s creatures are the only ones I would aim at
  lands(me, 'Swamp', 3); me.pilot.payWard = () => null;   // I refuse to sacrifice
  const mu = put(me, 'Murder', 'hand'); const l0 = me.log.length;
  me.cast(mu, me.castable(mu, 'hand')); resolveAll(t); me.flush();
  check('I do not sacrifice: my Murder is countered by ward, op\'s Mishra and Looter live, my Looter too', oml.zone === 'battlefield' && mt.zone === 'battlefield' && ml.zone === 'battlefield' && mu.zone === 'graveyard' && me.log.slice(l0).some(x => /ward/.test(x.text)), me.log.slice(l0).map(x => x.text));
  check('no gap on Mishra', !gaps(op, 'Mishra, Tamer of Mak Fawa').length, gaps(op, 'Mishra, Tamer of Mak Fawa'));
}
console.log('Minthara, Merciless Soul ("Minthara has ward {X}, where X is the number of experience counters you have")');
{
  const { t, g, put, lands } = pod([['Murder'], ['Minthara, Merciless Soul'], []]);
  const [me, op] = g;
  const mi = put(op, 'Minthara, Merciless Soul'); op.you.pcounters = Object.assign({}, op.you.pcounters, { experience: 2 }); me.you.pcounters = Object.assign({}, me.you.pcounters, { experience: 5 }); op.dirty();
  check('op\'s Minthara has ward (op\'s 2 experience counters) and is 4/2 (+1/+0 per experience counter of op\'s)', op.hasKw(mi, 'ward') && P(op, mi) === '4/2', P(op, mi));
  lands(me, 'Swamp', 5);
  const mu = put(me, 'Murder', 'hand'); const l0 = me.log.length;
  me.cast(mu, me.castable(mu, 'hand')); resolveAll(t); me.flush();
  check('I pay ward {2} (X = op\'s 2 experience counters, not my 5: all five Swamps tapped) and Murder destroys Minthara', mi.zone === 'graveyard' && me.bf.filter(o => o.def.isLand && o.tapped).length === 5, [mi.zone, me.bf.filter(o => o.def.isLand && o.tapped).length, me.log.slice(l0).map(x => x.text)]);
  check('no gap on Minthara', !gaps(op, 'Minthara, Merciless Soul').length, gaps(op, 'Minthara, Merciless Soul'));
}

if (require.main === module) {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
