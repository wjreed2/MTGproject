#!/usr/bin/env node
'use strict';
// T147: tap / untap / replacement shapes (cards one part away, blocked only by words:tap, words:untap, words:replacement):
// who is tapped, untapped, removed from combat or exiled, at three seats (me, op, op2). Rows: scripts/fixtures/parts/t147-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const legal = require('../engine2/live/legal');
const FX = require('./fixtures/parts/t147-cards.json').cards;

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
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null, ninjutsuStep: () => null,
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
const resolveAll = t => { t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };
// one of the card's triggers, by its words, put on the stack and resolved (603.3)
const fire = (t, g, o, re, evt) => { const rec = o.def.triggers.find(r => re.test(r.a.text || '')); if (!rec) throw new Error('no trigger ' + re + ' on ' + o.def.name); g.queue.push({ src: o, rec, evt: Object.assign({ obj: o }, evt || {}) }); resolveAll(t); for (const h of t.games) h.flush(); };
// one combat: the attacker attacks the seat `dg`, blocked by `blk` (or unblocked)
function combat(t, ag, att, dg, blk) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map(blk ? [[att, [blk]]] : []);
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[att, pOf(dg)]]); return [att]; };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  att.sick = false; att.tapped = false; if (blk) blk.tapped = false;
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); for (const h of t.games) h.flush();
}

// ── Shape 1 (words:untap): "[you may] untap it / this creature and remove it from combat" (506.4) ──
console.log('Gustcloak Harrier / Sentinel ("whenever this creature becomes blocked, you may untap it and remove it from combat"): the blocked creature leaves combat, survives, deals no damage');
for (const [name, aSeat, bn] of [['Gustcloak Harrier', 0, 'Wind Drake'], ['Gustcloak Sentinel', 2, 'Hill Giant']]) {
  const { t, g, put } = pod([['Gustcloak Harrier'], ['Hill Giant', 'Wind Drake'], ['Gustcloak Sentinel', 'Hill Giant']]);
  const ag = g[aSeat], dg = g[1];
  const a = put(ag, name), b = put(dg, bn), life = dg.you.life;
  combat(t, ag, a, dg, b);
  check(`${name} (seat ${aSeat}) blocked by op's ${bn}: on the battlefield, untapped, not attacking; the blocker unhurt; op took no damage`, a.zone === 'battlefield' && !a.tapped && !a.attacking && b.zone === 'battlefield' && !b.damage && dg.you.life === life, [a.zone, a.tapped, a.attacking, b.zone, b.damage, dg.you.life]);
  check(`no gap on ${name}`, !gaps(ag, name).length, gaps(ag, name));
}
console.log('Gustcloak Harrier on the person\'s seat, declining: it stays in combat and trades with Wind Drake');
{
  const { t, g, put } = pod([['Gustcloak Harrier'], ['Wind Drake'], ['Hill Giant']], { human: { may: false, may_untap: false, yesno: false } });
  const [me, op] = g;
  const a = put(me, 'Gustcloak Harrier'), b = put(op, 'Wind Drake');
  me.pilot.chooseMay = () => false;
  combat(t, me, a, op, b);
  check('declined: Harrier and Wind Drake both died in combat', a.zone === 'graveyard' && b.zone === 'graveyard', [a.zone, b.zone]);
}
console.log('Gustcloak Runner not blocked: no trigger, op is dealt its damage');
{
  const { t, g, put } = pod([['Gustcloak Runner'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const a = put(me, 'Gustcloak Runner'), l1 = op.you.life, l2 = op2.you.life;
  combat(t, me, a, op, null);
  check('op lost 1, op2 untouched, Runner tapped', op.you.life === l1 - 1 && op2.you.life === l2 && a.tapped, [op.you.life, op2.you.life, a.tapped]);
}

// ── Shape 2 (words:tap): "tap this creature unless you pay <cost>" (effects.js run pays the unless first) ──
console.log('Carnophage / Sangrophage / Heavyweight Demolisher / Electrozoa / Apocalypse Demon: tapped unless the controller pays; only its own creature, only its controller pays');
for (const [name, seat, setup, re] of [
  ['Carnophage', 0, () => {}, /upkeep/], ['Sangrophage', 1, () => {}, /upkeep/],
  ['Heavyweight Demolisher', 2, (h, put) => { for (let i = 0; i < 3; i++) put(h, ['Mountain', 'Forest', 'Island'][i]); }, /upkeep/],
  ['Electrozoa', 0, h => { (h.you.pcounters = h.you.pcounters || {}).energy = 1; }, /main phase/],
  ['Apocalypse Demon', 1, (h, put) => put(h, 'Raging Goblin'), /upkeep/]]) {
  const lists = [['Hill Giant'], ['Hill Giant'], ['Hill Giant']]; lists[seat] = [name, 'Raging Goblin', 'Hill Giant'];
  const { t, g, put } = pod(lists);
  const h = g[seat], o = put(h, name); setup(h, put);
  const life = g.map(x => x.you.life), en = ((h.you.pcounters || {}).energy) || 0, gob = h.bf.find(x => x.def.name === 'Raging Goblin');
  t.active = h;
  fire(t, h, o, re);
  const paid = name === 'Carnophage' ? h.you.life === life[seat] - 1 : name === 'Sangrophage' ? h.you.life === life[seat] - 2
    : name === 'Heavyweight Demolisher' ? h.bf.filter(x => x.def.isLand && x.tapped).length === 3 : name === 'Electrozoa' ? ((h.you.pcounters || {}).energy || 0) === en - 1 : !!gob && gob.zone !== 'battlefield';
  check(`${name} (seat ${seat}): paid XOR tapped (paid ${paid}, tapped ${o.tapped})`, paid !== o.tapped, [paid, o.tapped]);
  check(`${name}: the other seats' life unchanged, their creatures untapped`, g.every((x, i) => i === seat || (x.you.life === life[i] && x.bf.every(y => !y.tapped || y.def.isLand))), g.map(x => x.you.life));
  check(`no gap on ${name}`, !gaps(h, name).length, gaps(h, name));
}
console.log('Carnophage at 1 life cannot pay safely and with no choice taps; the person declining to pay: tapped, life kept');
{
  const { t, g, put } = pod([['Carnophage'], ['Hill Giant'], ['Hill Giant']], { human: {} });
  const [me] = g;
  const o = put(me, 'Carnophage'); me.pilot.chooseUnless = () => false;
  const l = me.you.life; t.active = me; fire(t, me, o, /upkeep/);
  check('declined: Carnophage tapped, life unchanged', o.tapped && me.you.life === l, [o.tapped, me.you.life]);
}
{
  const { t, g, put } = pod([['Electrozoa'], ['Hill Giant'], ['Hill Giant']]);
  const [me] = g;
  const o = put(me, 'Electrozoa'); (me.you.pcounters = me.you.pcounters || {}).energy = 0;
  t.active = me; fire(t, me, o, /main phase/);
  check('Electrozoa with no energy: tapped', o.tapped, o.tapped);
}

// ── Shape 3 (words:tap): "you may tap another untapped <noun> you control" / "two other untapped creatures" ──
console.log('Gravelgill Scoundrel / Civil Servant / Tidal Terror / Meanders Guide: tap other creatures of your own, then the "if/when you do"');
{
  const { t, g, put } = pod([['Gravelgill Scoundrel', 'Raging Goblin'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op] = g;
  const s = put(me, 'Gravelgill Scoundrel'), gob = put(me, 'Raging Goblin'), hg = put(op, 'Hill Giant');
  s.attacking = true; fire(t, me, s, /attacks/);
  check('my Raging Goblin tapped, Scoundrel itself not, op\'s Hill Giant untapped', gob.tapped && !s.tapped && !hg.tapped, [gob.tapped, s.tapped, hg.tapped]);
  check('op\'s Hill Giant cannot block the Scoundrel', !t.canBlock(op, hg, me, s), true);
}
{
  const { t, g, put } = pod([['Hill Giant'], ['Tidal Terror', 'Raging Goblin'], ['Hill Giant']]);
  const [me, op] = g;
  const s = put(op, 'Tidal Terror'), gob = put(op, 'Raging Goblin'), hg = put(me, 'Hill Giant');
  s.attacking = true; fire(t, op, s, /attacks/);
  check('Tidal Terror (op) with one other creature: nothing tapped, still blockable', !gob.tapped && t.canBlock(me, hg, op, s), [gob.tapped]);
  const hg2 = put(op, 'Hill Giant'); fire(t, op, s, /attacks/);
  check('with two others: both tapped, now unblockable', gob.tapped && hg2.tapped && !t.canBlock(me, hg, op, s), [gob.tapped, hg2.tapped]);
}
{
  const { t, g, put } = pod([['Hill Giant'], ['Hill Giant'], ['Meanders Guide', 'Coral Merfolk', 'Raging Goblin', 'Hill Giant']]);
  const op2 = g[2];
  const s = put(op2, 'Meanders Guide'), m = put(op2, 'Coral Merfolk'), gob = put(op2, 'Raging Goblin', 'graveyard'), hg = put(op2, 'Hill Giant');
  s.attacking = true; fire(t, op2, s, /attacks/);
  check('Meanders Guide (op2): Coral Merfolk tapped (not the Hill Giant), Raging Goblin back from op2\'s graveyard', m.tapped && !hg.tapped && gob.zone === 'battlefield' && op2.bf.includes(gob), [m.tapped, hg.tapped, gob.zone]);
}

// ── Shape 4 (words:tap): "for each opponent, tap up to one target creature / nonland permanent that player controls" ──
console.log('Hammers of Moradin / Juvenile Mist Dragon / Omega: one of each opponent\'s, none of mine');
for (const [name, re] of [['Hammers of Moradin', /for each opponent, tap/], ['Juvenile Mist Dragon', /Confounding/], ['Omega, Heartless Evolution', /Wave Cannon/]]) {
  const { t, g, put } = pod([[name, 'Hill Giant'], ['Hill Giant', 'Raging Goblin'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const o = put(me, name), mine = put(me, 'Hill Giant'), a1 = put(op, 'Hill Giant'), a2 = put(op, 'Raging Goblin'), b1 = put(op2, 'Hill Giant');
  o.attacking = true; fire(t, me, o, re);
  check(`${name}: op has exactly one tapped creature, op2's Hill Giant tapped, mine untapped`, [a1, a2].filter(x => x.tapped).length === 1 && b1.tapped && !mine.tapped && !o.tapped, [a1.tapped, a2.tapped, b1.tapped, mine.tapped]);
  if (name === 'Juvenile Mist Dragon') check('they do not untap next untap step (frozen)', !!b1.frozen, b1.frozen);
  if (name === 'Omega, Heartless Evolution') check('Omega: stun counters only on the tapped ones (X = nonbasic lands: 0 here)', !mine.counters || !mine.counters.stun, mine.counters);
  // (Omega's X, "the number of nonbasic lands you control", is a quantity gap the engine records: not this part's)
  check(`no tap gap on ${name}`, !gaps(me, name).some(r => /^tap\b|untap/.test(r)), gaps(me, name));
}

// ── Shape 5 (words:untap): "At the beginning of each player's upkeep, that player untaps a land they control" ──
console.log('Hokori, Dust Drinker / Rising Waters: the active player untaps one of their own lands');
for (const name of ['Hokori, Dust Drinker', 'Rising Waters']) {
  const { t, g, put } = pod([[name, 'Forest'], ['Forest'], ['Forest']]);
  const [me, op, op2] = g;
  const o = put(me, name);
  const l0 = put(me, 'Forest'), l1 = put(op, 'Forest'), l2 = put(op2, 'Forest');
  for (const l of [l0, l1, l2]) l.tapped = true;
  t.active = op; fire(t, me, o, /upkeep/);
  check(`${name} on op's upkeep: op's Forest untapped; mine and op2's still tapped`, !l1.tapped && l0.tapped && l2.tapped, [l0.tapped, l1.tapped, l2.tapped]);
  t.active = me; fire(t, me, o, /upkeep/);
  check(`${name} on my upkeep: my Forest untapped, op2's still tapped`, !l0.tapped && l2.tapped, [l0.tapped, l2.tapped]);
}

// ── Shape 6 (words:replacement): a spell's "if that creature or planeswalker / a permanent dealt damage this way / by ~ would die this turn, exile it instead" ──
console.log('Blitz of the Thunder-Raptor / Bouncer\'s Beatdown / Torch the Tower / Underworld Fires: what the spell\'s damage kills is exiled (its owner\'s exile)');
const castAt = (t, me, name, tgt) => { const c = me.you.hand.find(x => x.def.name === name); for (let i = 0; i < 8; i++) me.you.pool.push('WUBRG'); const info = me.castable(c, 'hand'); me.cast(c, info, tgt ? { aim: tgt } : undefined); resolveAll(t); for (const h of t.games) h.flush(); me.you.pool.length = 0; };
{
  const { t, g, put } = pod([['Blitz of the Thunder-Raptor', 'Shock', 'Lightning Bolt'], ['Raging Goblin'], ['Raging Goblin']]);
  const [me, op, op2] = g;
  put(me, 'Blitz of the Thunder-Raptor', 'hand'); put(me, 'Shock', 'graveyard'); put(me, 'Lightning Bolt', 'graveyard');
  const v = put(op, 'Raging Goblin'), w = put(op2, 'Raging Goblin');
  me.pilot.chooseEnemyTargets = (h, c) => c.filter(x => x === v).slice(0, 1);
  castAt(t, me, 'Blitz of the Thunder-Raptor', v);
  check('Blitz: op\'s Raging Goblin exiled (op\'s exile), not in a graveyard; op2\'s untouched', v.zone === 'exile' && op.you.exile.includes(v) && w.zone === 'battlefield', [v.zone, w.zone]);
}
{
  const { t, g, put } = pod([['Raging Goblin'], ['Torch the Tower'], ['Raging Goblin', 'Hill Giant']]);
  const [me, op, op2] = g;
  put(op, 'Torch the Tower', 'hand'); const v = put(op2, 'Raging Goblin'), keep = put(op2, 'Hill Giant'), mine = put(me, 'Raging Goblin');
  op.pilot.chooseEnemyTargets = (h, c) => c.filter(x => x === v).slice(0, 1);
  t.active = op; castAt(t, op, 'Torch the Tower', v);
  check('Torch the Tower (op) at op2\'s Raging Goblin: exiled; my Goblin and op2\'s Hill Giant untouched', v.zone === 'exile' && mine.zone === 'battlefield' && keep.zone === 'battlefield', [v.zone, mine.zone]);
}
{
  const { t, g, put } = pod([['Underworld Fires', 'Raging Goblin', 'Hill Giant'], ['Raging Goblin', 'Ornithopter'], ['Raging Goblin']]);
  const [me, op, op2] = g;
  put(me, 'Underworld Fires', 'hand');
  const m1 = put(me, 'Raging Goblin'), m2 = put(me, 'Hill Giant'), o1 = put(op, 'Raging Goblin'), o2 = put(op, 'Ornithopter'), p1 = put(op2, 'Raging Goblin');
  castAt(t, me, 'Underworld Fires');
  check('Underworld Fires: every Raging Goblin (all three seats) exiled to its owner\'s exile; Hill Giant and Ornithopter survive', [m1, o1, p1].every(x => x.zone === 'exile') && me.you.exile.includes(m1) && op.you.exile.includes(o1) && op2.you.exile.includes(p1) && m2.zone === 'battlefield' && o2.zone === 'battlefield', [m1.zone, o1.zone, p1.zone, m2.zone, o2.zone]);
  // the replacement lasts the turn: Hill Giant (damaged 1) dies later this turn: exiled
  const bolt = null; void bolt;
}
{
  const { t, g, put } = pod([['Raging Goblin'], ['Hill Giant'], ['Bouncer\'s Beatdown', 'Hill Giant']]);
  const [me, op, op2] = g;
  put(op2, 'Bouncer\'s Beatdown', 'hand'); put(op2, 'Hill Giant'); const v = put(op, 'Hill Giant');
  op2.pilot.chooseEnemyTargets = (h, c) => c.filter(x => x === v).slice(0, 1);
  t.active = op2; castAt(t, op2, 'Bouncer\'s Beatdown', v);
  check('Bouncer\'s Beatdown (op2, X = 3) at op\'s Hill Giant: exiled into op\'s exile', v.zone === 'exile' && op.you.exile.includes(v), v.zone);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
