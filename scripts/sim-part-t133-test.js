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

// ── Shape 4: replicate granted to spells, the replicate cost the spell's mana cost (spell_kw; Game#replicateSpec) ──
console.log('Djinn Illuminatus ("Each instant and sorcery spell you cast has replicate. The replicate cost is equal to its mana cost")');
{
  const { t, g, put, lands } = pod([['Djinn Illuminatus', 'Divination', 'Hill Giant'], ['Divination', 'Djinn Illuminatus'], ['Divination']]);
  const [me, op, op2] = g;
  put(me, 'Djinn Illuminatus'); lands(me, 'Island', 6);
  const dv = put(me, 'Divination', 'hand'), hg = put(me, 'Hill Giant', 'hand');
  check('my Divination has a replicate cost {2}{U}; my Hill Giant (a creature spell) none', !!me.replicateSpec(dv) && me.replicateSpec(dv).mana.generic === 2 && !me.replicateSpec(hg), me.replicateSpec(dv));
  const odv = put(op, 'Divination', 'hand'), o2dv = put(op2, 'Divination', 'hand');
  check('op\'s and op2\'s Divinations: no replicate (the Djinn is mine)', !op.replicateSpec(odv) && !op2.replicateSpec(o2dv));
  const info = me.castable(dv, 'hand');
  check('cast with six Islands: replicate paid once', info && info.replicate === 1, info && info.replicate);
  const h0 = me.you.hand.length;
  me.cast(dv, info); resolveAll(t); me.flush();
  check('Divination and one copy: four cards drawn, all six Islands tapped', me.you.hand.length === h0 - 1 + 4 && me.bf.filter(o => o.def.isLand && o.tapped).length === 6, [me.you.hand.length, h0]);
  put(op, 'Djinn Illuminatus'); lands(op, 'Island', 6); t.active = op;
  check('op\'s own Djinn: op\'s Divination has replicate, op2\'s still none', !!op.replicateSpec(odv) && !op2.replicateSpec(o2dv));
  check('no gap on the Djinn', !gaps(me, 'Djinn Illuminatus').length, gaps(me, 'Djinn Illuminatus'));
}
console.log('Ian Chesterton ("Science Teacher — Each Saga spell you cast has replicate. The replicate cost is equal to its mana cost")');
{
  const { t, g, put, lands } = pod([['Ian Chesterton', 'History of Benalia', 'Divination'], ['History of Benalia'], []]);
  const [me, op] = g;
  put(me, 'Ian Chesterton'); lands(me, 'Plains', 6);
  const hb = put(me, 'History of Benalia', 'hand'), dv = put(me, 'Divination', 'hand');
  check('my History of Benalia (a Saga) has replicate {1}{W}{W}; my Divination none', !!me.replicateSpec(hb) && !me.replicateSpec(dv));
  check('op\'s History of Benalia: none', !op.replicateSpec(put(op, 'History of Benalia', 'hand')));
  const info = me.castable(hb, 'hand');
  check('replicate paid once', info && info.replicate === 1, info && info.replicate);
  me.cast(hb, info); resolveAll(t); me.flush();
  const knights = me.bf.filter(o => o.isToken && /Knight/.test(o.def.name));
  const sagas = me.bf.filter(o => o.def.name === 'History of Benalia');
  check('the Saga and a token copy of it: two Sagas, chapter I twice (two Knight tokens)', sagas.length === 2 && sagas.some(o => o.isToken) && knights.length === 2, [sagas.length, knights.length]);
  check('no gap on Ian', !gaps(me, 'Ian Chesterton').length, gaps(me, 'Ian Chesterton'));
}

// ── Shape 5: conspire granted to spells (spell_kw; Game#hasConspire) ──
console.log('Raiding Schemes ("Each noncreature spell you cast has conspire"): my Lightning Bolt, two red creatures tapped, copied');
{
  const { t, g, put, lands } = pod([['Raiding Schemes', 'Lightning Bolt', 'Raging Goblin', 'Hill Giant'], ['Lightning Bolt', 'Raging Goblin', 'Hill Giant'], []]);
  const [me, op, op2] = g;
  put(me, 'Raiding Schemes'); const rg = put(me, 'Raging Goblin'), hg = put(me, 'Hill Giant'); lands(me, 'Mountain', 1);
  const lb = put(me, 'Lightning Bolt', 'hand');
  check('my Lightning Bolt has conspire; my Hill Giant in hand would not (creature spell)', me.hasConspire(lb) && (me.move(hg, 'hand'), !me.hasConspire(hg)));
  me.move(hg, 'battlefield'); hg.sick = false;
  const life = [op.you.life, op2.you.life];
  me.cast(lb, me.castable(lb, 'hand')); resolveAll(t); me.flush();
  check('Raging Goblin and Hill Giant tapped for conspire; Bolt and its copy: 6 damage to the opponents', rg.tapped && hg.tapped && (life[0] - op.you.life) + (life[1] - op2.you.life) === 6 && me.you.life === 40, [rg.tapped, hg.tapped, op.you.life, op2.you.life]);
  const olb = put(op, 'Lightning Bolt', 'hand'); put(op, 'Raging Goblin'); put(op, 'Hill Giant');
  check('op\'s Lightning Bolt: no conspire (Raiding Schemes is mine)', !op.hasConspire(olb));
  check('no gap on Raiding Schemes', !gaps(me, 'Raiding Schemes').length, gaps(me, 'Raiding Schemes'));
}
console.log('Wort, the Raidmother ("Each red or green instant or sorcery spell you cast has conspire")');
{
  const { t, g, put, lands } = pod([['Wort, the Raidmother', 'Lightning Bolt', 'Divination', 'Raging Goblin'], ['Lightning Bolt'], []]);
  const [me, op] = g;
  put(me, 'Wort, the Raidmother');
  const lb = put(me, 'Lightning Bolt', 'hand'), dv = put(me, 'Divination', 'hand'), olb = put(op, 'Lightning Bolt', 'hand');
  check('my Lightning Bolt (red instant) has conspire; my Divination (blue sorcery) none; op\'s Bolt none', me.hasConspire(lb) && !me.hasConspire(dv) && !op.hasConspire(olb));
  check('no gap on Wort', !gaps(me, 'Wort, the Raidmother').length, gaps(me, 'Wort, the Raidmother'));
}
console.log('Rassilon, the War President ("Each noncreature spell you cast from exile has conspire")');
{
  const { t, g, put } = pod([['Rassilon, the War President', 'Lightning Bolt', 'Opt'], [], []]);
  const [me] = g;
  put(me, 'Rassilon, the War President');
  const lb = put(me, 'Lightning Bolt', 'hand'), opt = put(me, 'Opt', 'exile');
  check('Opt in exile has conspire; Lightning Bolt in hand none', me.hasConspire(opt) && !me.hasConspire(lb));
}

// ── Shape 6: casualty N granted to the first spell of a kind each turn (spell_kw firstKind; Game#casualtyOf) ──
console.log('Anhelo, the Painter ("The first instant or sorcery spell you cast each turn has casualty 2")');
{
  const { t, g, put, lands } = pod([['Anhelo, the Painter', 'Divination', 'Opt', 'Hill Giant', 'Mind Stone'], ['Divination', 'Hill Giant'], []]);
  const [me, op] = g;
  put(me, 'Anhelo, the Painter'); const hg = put(me, 'Hill Giant'); lands(me, 'Island', 6);
  const ms = put(me, 'Mind Stone', 'hand'), dv = put(me, 'Divination', 'hand'), opt = put(me, 'Opt', 'hand');
  check('before any spell: my Divination has casualty 2, my Mind Stone (an artifact spell) none', (me.casualtyOf(dv) || {}).n === 2 && !me.casualtyOf(ms));
  me.cast(ms, me.castable(ms, 'hand')); resolveAll(t); me.flush();
  check('after an artifact spell, Divination is still the first instant or sorcery: casualty 2', (me.casualtyOf(dv) || {}).n === 2);
  check('the casualty candidates are my creatures with power 2 or more (Hill Giant; not Anhelo, power 1)', (() => { const c = me.casualtyCands(dv); return c.includes(hg) && c.every(o => me.chars(o).power >= 2); })(), me.casualtyCands(dv).map(o => o.def.name));
  me.pilot.chooseCasualty = (h, o, cands) => cands.find(x => x === hg) || null;   // I choose to pay it
  const h0 = me.you.hand.length;
  me.cast(dv, me.castable(dv, 'hand')); resolveAll(t); me.flush();
  check('Hill Giant sacrificed; Divination and its copy: four cards drawn', hg.zone === 'graveyard' && me.you.hand.length === h0 - 1 + 4, [hg.zone, me.you.hand.length - h0]);
  check('the second instant or sorcery this turn (Opt): no casualty', !me.casualtyOf(opt));
  const odv = put(op, 'Divination', 'hand'); put(op, 'Hill Giant');
  check('op\'s Divination: no casualty (Anhelo is mine)', !op.casualtyOf(odv));
  check('no gap on Anhelo', !gaps(me, 'Anhelo, the Painter').length, gaps(me, 'Anhelo, the Painter'));
}
console.log('Ashad, the Lone Cyberman ("The first nonlegendary artifact spell you cast each turn has casualty 2")');
{
  const { t, g, put } = pod([['Ashad, the Lone Cyberman', 'Mind Stone', 'Divination', 'Ornithopter'], [], []]);
  const [me] = g;
  put(me, 'Ashad, the Lone Cyberman');
  const ms = put(me, 'Mind Stone', 'hand'), dv = put(me, 'Divination', 'hand');
  check('my Mind Stone (nonlegendary artifact) has casualty 2; my Divination none', (me.casualtyOf(ms) || {}).n === 2 && !me.casualtyOf(dv));
  const orn = put(me, 'Ornithopter', 'hand'); me.cast(orn, me.castable(orn, 'hand')); resolveAll(t); me.flush();
  check('after Ornithopter (an artifact spell) this turn, Mind Stone has none', !me.casualtyOf(ms));
}

console.log('The Fifteenth Doctor ("The first nonartifact spell you cast each turn has improvise")');
{
  const { t, g, put, lands } = pod([['The Fifteenth Doctor', 'Hill Giant', 'Ornithopter', 'Bonesplitter', 'Opt'], ['Hill Giant', 'Ornithopter', 'Bonesplitter'], []]);
  const [me, op] = g;
  put(me, 'The Fifteenth Doctor'); const orn = put(me, 'Ornithopter'), bs = put(me, 'Bonesplitter'); lands(me, 'Mountain', 2);
  const hg = put(me, 'Hill Giant', 'hand');
  me.phase = 'main2';   // (the AI keeps an untapped creature artifact for combat in main 1)
  const info = me.castable(hg, 'hand');
  check('Hill Giant ({3}{R}) castable with two Mountains and two artifacts to improvise', !!info);
  me.cast(hg, info); resolveAll(t); me.flush();
  check('Hill Giant resolved; Ornithopter and Bonesplitter tapped for improvise', hg.zone === 'battlefield' && orn.tapped && bs.tapped, [hg.zone, orn.tapped, bs.tapped]);
  lands(op, 'Mountain', 2); put(op, 'Ornithopter'); put(op, 'Bonesplitter'); const ohg = put(op, 'Hill Giant', 'hand'); t.active = op; op.phase = 'main2';
  check('op (same board, no Doctor): Hill Giant not castable', !op.castable(ohg, 'hand'));
  t.active = me; orn.tapped = false; bs.tapped = false; me.dirty(); lands(me, 'Island', 1);
  const opt = put(me, 'Opt', 'hand'); me.cast(opt, me.castable(opt, 'hand')); resolveAll(t); me.flush();
  check('my second nonartifact spell (Opt) did not improvise: the artifacts stay untapped', !orn.tapped && !bs.tapped);
  check('no gap on the Doctor', !gaps(me, 'The Fifteenth Doctor').length, gaps(me, 'The Fifteenth Doctor'));
}

// ── Shape 7: a loyalty ability an Aura gives the planeswalker it is on (grant_loyalty; Game#loyaltyAbilitiesOf) ──
console.log('Elspeth\'s Talent (\'Enchanted planeswalker has "[+1]: Create three 1/1 white Soldier creature tokens."\')');
{
  const { t, g, put } = pod([['Elspeth\'s Talent', 'Garruk Wildspeaker'], ['Garruk Wildspeaker', 'Elspeth\'s Talent'], ['Garruk Wildspeaker']]);
  const [me, op, op2] = g;
  const pw = put(me, 'Garruk Wildspeaker'); pw.counters = { loyalty: 3 };
  const opw = put(op, 'Garruk Wildspeaker'); opw.counters = { loyalty: 3 };
  const o2pw = put(op2, 'Garruk Wildspeaker'); o2pw.counters = { loyalty: 3 };
  const tal = put(me, 'Elspeth\'s Talent'); tal.attachedTo = pw; me.dirty();
  const recs = me.loyaltyOptions(pw), gr = recs.find(r => r.granted);
  check('my Garruk (enchanted) has the granted +1 beside its own; op\'s and op2\'s Garruks do not', !!gr && gr.loyalty === 1 && recs.length === me.loyaltyOptions(pw).length && !op.loyaltyOptions(opw).some(r => r.granted) && !op2.loyaltyOptions(o2pw).some(r => r.granted), recs.map(r => r.loyalty));
  const n0 = me.bf.filter(o => o.isToken).length;
  me.activateLoyalty(pw, gr); resolveAll(t); me.flush();
  const sol = me.bf.filter(o => o.isToken && /Soldier/.test(o.def.name));
  check('activated: Garruk 4 loyalty, three Soldier tokens under MY control', pw.counters.loyalty === 4 && sol.length === 3 && me.bf.filter(o => o.isToken).length === n0 + 3 && !op.bf.some(o => o.isToken), [pw.counters.loyalty, sol.length]);
  check('once a turn: no loyalty ability left this turn', !me.loyaltyOptions(pw).length);
  // op's Talent on MY planeswalker: still mine to activate (113.6), not op's
  const { g: g2 } = pod([['Garruk Wildspeaker'], ['Elspeth\'s Talent'], []]);
  const [me2, op2b] = g2; const put2 = (h, n) => { const o = h.you.library.concat(h.you.hand).find(x => x.def.name === n); h.move(o, 'battlefield'); o.sick = false; return o; }; const pw2 = put2(me2, 'Garruk Wildspeaker'); pw2.counters = { loyalty: 3 }; const ot = put2(op2b, 'Elspeth\'s Talent'); ot.attachedTo = pw2; op2b.dirty(); me2.dirty();
  check('op\'s Talent on my Garruk: I have the granted ability', me2.loyaltyOptions(pw2).some(r => r.granted));
  check('no gap on the Talent', !gaps(me, 'Elspeth\'s Talent').length, gaps(me, 'Elspeth\'s Talent'));
}
console.log('Liliana\'s Talent (\'Enchanted planeswalker has "[−8]: Put all creature cards from all graveyards onto the battlefield under your control."\')');
{
  const { t, g, put } = pod([['Liliana\'s Talent', 'Liliana of the Veil', 'Hill Giant'], ['Hill Giant'], ['Wind Drake']]);
  const [me, op, op2] = g;
  const pw = put(me, 'Liliana of the Veil'); pw.counters = { loyalty: 7 };
  const tal = put(me, 'Liliana\'s Talent'); tal.attachedTo = pw; me.dirty();
  check('7 loyalty: the granted −8 is not offered', !me.loyaltyOptions(pw).some(r => r.granted));
  pw.counters.loyalty = 9;
  const hg = put(me, 'Hill Giant', 'graveyard'), ohg = put(op, 'Hill Giant', 'graveyard'), wd = put(op2, 'Wind Drake', 'graveyard');
  const gr = me.loyaltyOptions(pw).find(r => r.granted);
  me.activateLoyalty(pw, gr); resolveAll(t); me.flush();
  check('−8: every creature card from every graveyard onto MY battlefield (mine, op\'s Hill Giant, op2\'s Wind Drake); none left in their graveyards; Liliana at 1', me.bf.filter(o => o.def.name === 'Hill Giant').length === 2 && me.bf.some(o => o.def.name === 'Wind Drake') && !op.you.graveyard.includes(ohg) && !op2.you.graveyard.includes(wd) && !op.bf.some(o => o.def.name === 'Hill Giant') && pw.counters.loyalty === 1, [hg.zone, ohg.zone, wd.zone, pw.counters.loyalty]);
}
console.log('Rowan\'s Talent (\'Enchanted planeswalker has "[+1]: Up to one target creature gets +2/+0 and gains first strike and trample until end of turn."\')');
{
  const { t, g, put } = pod([['Rowan\'s Talent', 'Garruk Wildspeaker', 'Hill Giant'], [], []]);
  const [me] = g;
  const pw = put(me, 'Garruk Wildspeaker'); pw.counters = { loyalty: 3 }; const hg = put(me, 'Hill Giant');
  const tal = put(me, 'Rowan\'s Talent'); tal.attachedTo = pw; me.dirty();
  const gr = me.loyaltyOptions(pw).find(r => r.granted);
  me.activateLoyalty(pw, gr); resolveAll(t); me.flush();
  // (T321: the Talent's own "Whenever you activate a loyalty ability of enchanted planeswalker, copy that ability" now finds the
  // ability on the stack (602.2i): the +1 resolves twice, the copy keeping its target, so +4/+0 in all)
  check('+1 and its copy (the Talent\'s trigger): my Hill Giant 7/3 with first strike and trample; Garruk at 4 and has neither', P(me, hg) === '7/3' && /copy Garruk/.test(t.log.map(l => l.text).join('\n')) && me.hasKw(hg, 'first strike') && me.hasKw(hg, 'trample') && !me.hasKw(pw, 'trample') && pw.counters.loyalty === 4, [P(me, hg), pw.counters.loyalty]);
}

// ── Shape 8: a keyword trigger granted to permanents filed as grant_ability (Game#kwTrigRecs) ──
console.log('Hunter Sliver ("All Sliver creatures have provoke"): every Sliver, any controller\'s; the provoked creature untaps and blocks');
{
  const { t, g, put } = pod([['Hunter Sliver', 'Hill Giant'], ['Hill Giant', 'Hunter Sliver'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const hs = put(me, 'Hunter Sliver'), mhg = put(me, 'Hill Giant'), ohs = put(op, 'Hunter Sliver');
  check('my Hunter Sliver and op\'s (a Sliver) have provoke; my Hill Giant does not', me.hasKw(hs, 'provoke') && op.hasKw(ohs, 'provoke') && !me.hasKw(mhg, 'provoke'));
  op.move(ohs, 'graveyard');
  const ohg = put(op, 'Hill Giant'); ohg.tapped = true; op.dirty(); const o2hg = put(op2, 'Hill Giant');
  let blocked = null;
  attackWith(t, me, [[hs, op]]);
  check('provoke resolved on op\'s tapped Hill Giant: untapped and it blocked my Sliver (Sliver dead); op2\'s Hill Giant untouched', !ohg.tapped && hs.zone === 'graveyard' && o2hg.zone === 'battlefield', [ohg.tapped, hs.zone]);
  check('no gap on Hunter Sliver', !gaps(me, 'Hunter Sliver').length, gaps(me, 'Hunter Sliver'));
}

if (require.main === module) {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
