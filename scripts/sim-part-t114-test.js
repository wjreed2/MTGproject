#!/usr/bin/env node
'use strict';
// T114: (1) bestow hosts are any creature the Aura spell can target, whoever controls it (702.103b, 303.4a): the person, the
// AI and live/legal.js; (2) keywords granted to cards / spells (bloodthirst, cycling, flash, miracle): who benefits.
// Real rows and CardIRs from scripts/fixtures/parts/t114-cards.json; three seats (me, op, op2).
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const legal = require('../engine2/live/legal');
const FX = require('./fixtures/parts/t114-cards.json').cards;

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
module.exports = { pod, check, gaps, P, attackWith };

// ── Task 1: bestow onto any player's creature ────────────────────────────────────────────────────────────────────────
console.log('Boon Satyr bestowed by me with only an opponent\'s creature on the battlefield: castable, enchants op\'s Hill Giant');
{
  const { g, put, lands } = pod([['Boon Satyr'], ['Hill Giant'], ['Wind Drake']]);
  const [me, op, op2] = g;
  const hg = put(op, 'Hill Giant'), wd = put(op2, 'Wind Drake'); lands(me, 'Forest', 5);
  const bs = put(me, 'Boon Satyr', 'hand');
  const hosts = me.bestowHosts(Object.assign(Object.create(bs), { def: bs.def.bestowDef }));
  check('hosts offered: op\'s Hill Giant and op2\'s Wind Drake (no creature of mine)', hosts.includes(hg) && hosts.includes(wd) && hosts.length === 2, hosts.map(o => o.def.name));
  me.pilot.chooseAuraHost = () => hg;
  const info = me.castable(bs, 'bestow');
  check('castable for its bestow cost {3}{G}{G}', !!info);
  me.cast(bs, info); me.flush();
  check('the Satyr is mine, bestowed, attached to op\'s Hill Giant', me.bf.includes(bs) && bs.def.bestowed && bs.attachedTo === hg, [bs.zone, bs.def.bestowed, bs.attachedTo && bs.attachedTo.def.name]);
  check('op\'s Hill Giant is 7/5 (+4/+2); op2\'s Wind Drake stays 2/2', P(op, hg) === '7/5' && P(op2, wd) === '2/2', [P(op, hg), P(op2, wd)]);
  check('op still controls the Hill Giant', op.bf.includes(hg));
  op.destroy ? op.destroy(hg) : op.move(hg, 'graveyard'); me.flush(); me.sba && me.sba();
  check('op\'s Hill Giant gone: the Satyr is a 4/2 creature of mine again, not bestowed (702.103f)', bs.zone === 'battlefield' && me.bf.includes(bs) && !bs.def.bestowed && P(me, bs) === '4/2', [bs.zone, bs.def.bestowed, P(me, bs)]);
}
console.log('Hexproof / shroud: an opponent\'s hexproof creature is not a bestow host; my own is');
{
  const { g, put } = pod([['Boon Satyr', 'Troll Ascetic'], ['Troll Ascetic', 'Hill Giant'], ['Silhana Ledgewalker']]);
  const [me, op, op2] = g;
  const mine = put(me, 'Troll Ascetic'), theirs = put(op, 'Troll Ascetic'), hg = put(op, 'Hill Giant'), sil = put(op2, 'Silhana Ledgewalker');
  const bs = put(me, 'Boon Satyr', 'hand');
  const hosts = me.bestowHosts(Object.assign(Object.create(bs), { def: bs.def.bestowDef }));
  check('my Troll Ascetic and op\'s Hill Giant offered; op\'s Troll Ascetic and op2\'s Silhana (hexproof) not', hosts.includes(mine) && hosts.includes(hg) && !hosts.includes(theirs) && !hosts.includes(sil), hosts.map(o => o.def.name + '@' + ((o.home || me) === me ? 'me' : (o.home === op ? 'op' : 'op2'))));
}
console.log('AI Boon Satyr: on its own creature even when an opponent has a bigger one');
{
  const { g, put, lands } = pod([['Boon Satyr', 'Raging Goblin'], ['Serra Angel'], []]);
  const [me, op] = g;
  const gb = put(me, 'Raging Goblin'); const sa = put(op, 'Serra Angel'); lands(me, 'Forest', 5);
  const bs = put(me, 'Boon Satyr', 'hand');
  const info = me.castable(bs, 'bestow'); me.cast(bs, info); me.flush();
  check('the Satyr enchants the AI\'s own Raging Goblin, not op\'s Serra Angel', bs.attachedTo === gb && gb && bs.attachedTo !== sa, bs.attachedTo && bs.attachedTo.def.name);
}
console.log('AI with only opponents\' creatures: does not plan Boon Satyr for its bestow cost (a creature for its mana cost instead)');
{
  const { g, put, lands } = pod([['Boon Satyr'], ['Serra Angel'], []]);
  const [me, op] = g;
  put(op, 'Serra Angel'); lands(me, 'Forest', 5);
  const bs = put(me, 'Boon Satyr', 'hand');
  check('castable reports the bestow cost (a legal play)', !!me.castable(bs, 'bestow'));
  me.pilot.mainPhase(me); me.flush();
  check('the AI\'s main phase casts it as a 4/2 creature, never onto op\'s Serra Angel', bs.zone === 'battlefield' && !bs.attachedTo && !bs.def.bestowed, [bs.zone, bs.attachedTo && bs.attachedTo.def.name]);
}
console.log('AI Hypnotic Siren ("You control enchanted creature"): bestowed onto an opponent\'s creature, which it then controls');
{
  const { g, put, lands } = pod([['Hypnotic Siren', 'Raging Goblin'], ['Serra Angel'], ['Wind Drake']]);
  const [me, op, op2] = g;
  put(me, 'Raging Goblin'); const sa = put(op, 'Serra Angel'); put(op2, 'Wind Drake'); lands(me, 'Island', 7);
  const hs = put(me, 'Hypnotic Siren', 'hand');
  const info = me.castable(hs, 'bestow'); me.cast(hs, info); me.flush(); me.controlEnds && me.controlEnds(); me.flush();
  const host = hs.attachedTo, real = host && (host.stolen ? host.stolen.card : host);
  check('enchants op\'s Serra Angel (the biggest opponent creature), not the AI\'s own Raging Goblin', real === sa || host === sa || (host && host.def.name === 'Serra Angel'), host && host.def.name);
  check('the AI now controls the Serra Angel; op and op2 do not', me.bf.some(o => o.def.name === 'Serra Angel') && !op.bf.some(o => o.def.name === 'Serra Angel'), [me.bf.map(o => o.def.name), op.bf.map(o => o.def.name)]);
}
console.log('Person (human.js): bestow asks over every targetable creature of every seat, and the pick is kept');
{
  const { g, put, lands, asked } = pod([['Boon Satyr', 'Raging Goblin'], ['Hill Giant'], ['Wind Drake']], { human: { aura_host: c => c.def.name === 'Wind Drake' } });
  const [me, op, op2] = g;
  const rg = put(me, 'Raging Goblin'), hg = put(op, 'Hill Giant'), wd = put(op2, 'Wind Drake'); lands(me, 'Forest', 5);
  const bs = put(me, 'Boon Satyr', 'hand');
  const acts = legal.legalActions(me);
  check('live/legal.js offers "Cast Boon Satyr" for bestow', acts.some(a => a.type === 'cast' && a.mode === 'bestow' && a.card.name === 'Boon Satyr'), acts.filter(a => a.type === 'cast').map(a => a.label));
  const info = me.castable(bs, 'bestow'); me.cast(bs, info); me.flush();
  const q = asked.find(x => x.what === 'aura_host');
  check('the question lists my Raging Goblin, op\'s Hill Giant and op2\'s Wind Drake', q && [rg, hg, wd].every(o => q.cands.includes(o)), q && q.cands.map(o => o.def.name));
  check('the Satyr enchants op2\'s Wind Drake: 6/4; op\'s Hill Giant and my Raging Goblin unchanged', bs.attachedTo === wd && P(op2, wd) === '6/4' && P(op, hg) === '3/3' && P(me, rg) === '1/1', [bs.attachedTo && bs.attachedTo.def.name, P(op2, wd)]);
}
console.log('Leafcrown Dryad on an opponent\'s creature: that creature (not mine) gets +2/+2 and reach');
{
  const { g, put, lands } = pod([['Leafcrown Dryad', 'Raging Goblin'], ['Hill Giant'], []]);
  const [me, op] = g;
  const rg = put(me, 'Raging Goblin'), hg = put(op, 'Hill Giant'); lands(me, 'Forest', 4);
  const ld = put(me, 'Leafcrown Dryad', 'hand');
  me.pilot.chooseAuraHost = () => hg;
  me.cast(ld, me.castable(ld, 'bestow')); me.flush();
  check('op\'s Hill Giant 5/5 with reach; my Raging Goblin 1/1 without', P(op, hg) === '5/5' && op.hasKw(hg, 'reach') && P(me, rg) === '1/1' && !me.hasKw(rg, 'reach'), [P(op, hg), op.hasKw(hg, 'reach'), P(me, rg)]);
}
console.log('The target gains hexproof before the bestow Aura resolves: it resolves as a creature (702.103e)');
{
  const { g, put, lands } = pod([['Boon Satyr'], ['Hill Giant'], []]);
  const [me, op] = g;
  const hg = put(op, 'Hill Giant'); lands(me, 'Forest', 5);
  const bs = put(me, 'Boon Satyr', 'hand');
  me.pilot.chooseAuraHost = () => hg;
  const info = me.castable(bs, 'bestow');
  const orig = me._auraLegal.bind(me);
  me._auraLegal = (obj, pick, ctx) => { if (pick.host === hg) op.addMod(hg, { kw: 'hexproof', until: 'eot' }); return orig(obj, pick, ctx); };
  me.cast(bs, info); me.flush();
  check('the Satyr is a 4/2 creature of mine, not attached', bs.zone === 'battlefield' && !bs.attachedTo && !bs.def.bestowed, [bs.zone, bs.attachedTo && bs.attachedTo.def.name, bs.def.bestowed]);
}

// Bestowed on another player's creature: what it gives counts from its own controller (the Aura's), and its triggers know who.
function bestowOnto(n, hostSeat) {
  const r = pod([[n, 'Raging Goblin'], ['Hill Giant', 'Lightning Bolt'], ['Wind Drake']]);
  const [me, op, op2] = r.g; const rg = r.put(me, 'Raging Goblin'); const hg = r.put(op, 'Hill Giant'); const wd = r.put(op2, 'Wind Drake');
  for (const l of ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain']) r.lands(me, l, 3);
  const c = r.put(me, n, 'hand'); const host = { me: rg, op: hg, op2: wd }[hostSeat]; me.pilot.chooseAuraHost = () => host;
  me.cast(c, me.castable(c, 'bestow')); me.flush();
  return Object.assign(r, { me, op, op2, rg, hg, wd, c });
}
console.log('Eidolon of Countless Battles ("This creature and enchanted creature each get +1/+1 for each creature you control and +1/+1 for each Aura you control")');
{
  const a = bestowOnto('Eidolon of Countless Battles', 'me');
  check('on my Raging Goblin: 3/3 (1 creature + 1 Aura of mine)', P(a.me, a.rg) === '3/3', P(a.me, a.rg));
  const b = bestowOnto('Eidolon of Countless Battles', 'op');
  check('on op\'s Hill Giant: 5/5 (counts MY creature and MY Aura, not op\'s); op2\'s Wind Drake 2/2', P(b.op, b.hg) === '5/5' && P(b.op2, b.wd) === '2/2', [P(b.op, b.hg), P(b.op2, b.wd)]);
}
console.log('Spiteful Returned bestowed on op\'s Hill Giant: op attacks op2, "defending player loses 2 life" is op2');
{
  const a = bestowOnto('Spiteful Returned', 'op');
  attackWith(a.t, a.op, [[a.hg, a.op2]]);
  check('op2 loses 4 combat + 2; op (the attacker) and me lose nothing', a.op2.you.life === 34 && a.op.you.life === 40 && a.me.you.life === 40, a.g.map(x => x.you.life));
  const b = bestowOnto('Spiteful Returned', 'me');
  attackWith(b.t, b.me, [[b.rg, b.op]]);
  check('on my Raging Goblin attacking op: op loses 2 combat + 2; op2 nothing', b.op.you.life === 36 && b.op2.you.life === 40 && b.me.you.life === 40, b.g.map(x => x.you.life));
}
console.log('Thassa\'s Emissary bestowed on op\'s Hill Giant: op\'s creature hits op2, the Aura\'s controller (me) draws');
{
  const a = bestowOnto("Thassa's Emissary", 'op');
  const h0 = a.g.map(x => x.you.hand.length);
  attackWith(a.t, a.op, [[a.hg, a.op2]]);
  check('me draws one; op and op2 draw nothing; op2 takes 6', a.me.you.hand.length === h0[0] + 1 && a.op.you.hand.length === h0[1] && a.op2.you.hand.length === h0[2] && a.op2.you.life === 34, [a.g.map(x => x.you.hand.length), h0, a.op2.you.life]);
}
console.log('Crystalline Nautilus bestowed on op\'s Hill Giant: op2 targets it, op sacrifices it; the Nautilus stays as my creature');
{
  const a = bestowOnto('Crystalline Nautilus', 'op');
  check('op\'s Hill Giant 7/7', P(a.op, a.hg) === '7/7', P(a.op, a.hg));
  const lb = a.put(a.op2, 'Lightning Bolt', 'hand'); a.lands(a.op2, 'Mountain', 1); a.op2.pilot.chooseAnyTarget = () => ({ obj: a.hg });
  a.op2.cast(lb, a.op2.castable(lb, 'hand'), { aim: { obj: a.hg } }); a.op2.flush(); a.t.settle();
  check('Hill Giant in op\'s graveyard (sacrificed: 3 damage would not kill a 7/7); the Nautilus my 4/4 creature', a.hg.zone === 'graveyard' && a.op.you.graveyard.includes(a.hg) && a.c.zone === 'battlefield' && a.me.bf.includes(a.c) && !a.c.def.bestowed && P(a.me, a.c) === '4/4', [a.hg.zone, a.c.zone, P(a.me, a.c)]);
}
console.log('Everflame Eidolon bestowed on op\'s Hill Giant: "{R}: … If it\'s an Aura, enchanted creature gets +1/+0" pumps op\'s creature');
{
  const a = bestowOnto('Everflame Eidolon', 'op');
  const rec = a.c.def.activated[0], info = a.me.activatable(a.c, rec); a.me.activate(a.c, rec, info); a.me.flush();
  check('Hill Giant 5/4 (+1/+1 static, +1/+0); my Raging Goblin 1/1', P(a.op, a.hg) === '5/4' && P(a.me, a.rg) === '1/1', [P(a.op, a.hg), P(a.me, a.rg)]);
}

if (require.main === module) {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
