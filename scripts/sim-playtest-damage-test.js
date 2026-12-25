#!/usr/bin/env node
'use strict';
// engine2/sim: damage to creatures and players by keyword (no DB; wired into `npm test`).
// Infect and wither damage to a creature is -1/-1 counters (CR 120.3d, 702.80, 702.90), infect damage to a player is
// poison counters (120.3b), +1/+1 and -1/-1 counters annihilate (704.5q), and modular (702.43). Real rows and CardIRs
// from scripts/fixtures/playtest-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.cards.find(x => x.name === name); if (!c) throw new Error('not in playtest-cards.json: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const cnt = (o, k) => (o.counters && o.counters[k]) || 0;
const pt = (g, o) => { const c = g.chars(o); return c.power + '/' + c.toughness; };
const settle = t => { t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle(); } };
const oppOf = (g, h) => g.opps.find(p => p.game === h);

console.log('Infect in combat: -1/-1 counters on a creature, never marked damage');
{
  const { t, g, put } = pod([['Glistener Elf'], ['Hill Giant']]);
  const elf = put(g[0], 'Glistener Elf'), giant = put(g[1], 'Hill Giant');
  t.duel(g[0], elf, { dg: g[1], blockers: [giant] }, true); settle(t);
  check('Glistener Elf blocked by Hill Giant: one -1/-1 counter on the Giant, no damage marked, it is 2/2', cnt(giant, '-1/-1') === 1 && giant.damage === 0 && pt(g[1], giant) === '2/2', { c: giant.counters, d: giant.damage, pt: pt(g[1], giant) });
  check('…the Elf takes 3 and dies', elf.zone === 'graveyard', elf.zone);
  check('…Glistener Elf has no skips', !skipsOf(g[0], 'Glistener Elf').length, skipsOf(g[0], 'Glistener Elf'));
}
{
  // Trample assigns lethal damage against the blocker's toughness; the rest is poison.
  const { t, g, put } = pod([['Glistener Elf'], ['Hill Giant']]);
  const elf = put(g[0], 'Glistener Elf'), giant = put(g[1], 'Hill Giant');
  g[0].addMod(elf, { p: 4, t: 4, kw: 'trample', until: 'eot' });
  const opp = oppOf(g[0], g[1]), life = g[1].you.life;
  const through = t.fight(g[0], elf, { dg: g[1], blockers: [giant] });
  if (through > 0) g[0].damageOpp(opp, through, { combat: true, damage: true, src: elf });
  settle(t);
  check('a 5/5 infect trampler blocked by a 3/3: three -1/-1 counters kill it, two poison counters through, no life lost', through === 2 && giant.zone === 'graveyard' && g[1].you.poison === 2 && g[1].you.life === life, { through, z: giant.zone, poison: g[1].you.poison, life: g[1].you.life });
}
{
  // Deathtouch and infect: one counter is lethal damage; the creature is destroyed though it is 2/2 after.
  const { t, g, put } = pod([['Glistener Elf'], ['Hill Giant']]);
  const elf = put(g[0], 'Glistener Elf'), giant = put(g[1], 'Hill Giant');
  g[0].addMod(elf, { kw: 'deathtouch', until: 'eot' });
  t.duel(g[0], elf, { dg: g[1], blockers: [giant] }, true); settle(t);
  check('infect with deathtouch: the Giant gets a -1/-1 counter and is destroyed', giant.zone === 'graveyard' && elf.zone === 'graveyard', { giant: giant.zone, elf: elf.zone });
}
{
  // To a player: poison counters, not life; lifelink still gains; prevention prevents the poison.
  const { g, put } = pod([['Plague Stinger'], ['Gisela, Blade of Goldnight']]);
  const ps = put(g[0], 'Plague Stinger'), opp = oppOf(g[0], g[1]);
  g[0].addMod(ps, { kw: 'lifelink', until: 'eot' });
  const life0 = g[0].you.life, life1 = g[1].you.life;
  const dealt = g[0].damageOpp(opp, 1, { combat: true, damage: true, src: ps });
  check('Plague Stinger with lifelink hits a player: 1 poison counter, no life lost, its controller gains 1', dealt === 1 && g[1].you.poison === 1 && g[1].you.life === life1 && g[0].you.life === life0 + 1, { dealt, poison: g[1].you.poison, life: [g[0].you.life - life0, g[1].you.life - life1] });
  put(g[1], 'Gisela, Blade of Goldnight');
  g[0].addMod(ps, { p: 3, until: 'eot' });
  const d2 = g[0].damageOpp(opp, 4, { combat: true, damage: true, src: ps });
  check('…4 infect damage to a player with Gisela (prevent half, rounded up): 2 poison counters, 2 life gained', d2 === 2 && g[1].you.poison === 3 && g[0].you.life === life0 + 3, { d2, poison: g[1].you.poison, gain: g[0].you.life - life0 });
}

console.log('Wither: -1/-1 counters, which lower power for the regular damage step after first strike');
{
  const { t, g, put } = pod([['Boggart Ram-Gang'], ['Serra Angel']]);
  const rg = put(g[0], 'Boggart Ram-Gang'), angel = put(g[1], 'Serra Angel');
  t.duel(g[0], rg, { dg: g[1], blockers: [angel] }, true); settle(t);
  check('Boggart Ram-Gang (3/3 wither) blocked by Serra Angel: three -1/-1 counters, no damage, the Angel lives as 1/1', cnt(angel, '-1/-1') === 3 && angel.damage === 0 && angel.zone === 'battlefield' && pt(g[1], angel) === '1/1', { c: angel.counters, d: angel.damage, pt: pt(g[1], angel) });
  check('…the Ram-Gang takes 4 and dies', rg.zone === 'graveyard', rg.zone);
  check('…no skips', !skipsOf(g[0], 'Boggart Ram-Gang').length, skipsOf(g[0], 'Boggart Ram-Gang'));
}
{
  const { t, g, put } = pod([['Boggart Ram-Gang'], ['Serra Angel']]);
  const rg = put(g[0], 'Boggart Ram-Gang'), angel = put(g[1], 'Serra Angel');
  g[0].addMod(rg, { kw: 'first strike', until: 'eot' });
  t.duel(g[0], rg, { dg: g[1], blockers: [angel] }, true); settle(t);
  check('with first strike: the Angel is 1/1 before it deals damage, so the Ram-Gang takes 1 and lives', rg.zone === 'battlefield' && rg.damage === 1 && pt(g[1], angel) === '1/1', { z: rg.zone, d: rg.damage, angel: pt(g[1], angel) });
}
{
  // Noncombat: a fight. Each deals damage by its own keywords.
  const { g, put } = pod([['Boggart Ram-Gang', 'Prey Upon', 'Forest'], ['Hill Giant']]);
  put(g[0], 'Forest'); const rg = put(g[0], 'Boggart Ram-Gang'), giant = put(g[1], 'Hill Giant');
  const pu = put(g[0], 'Prey Upon', 'hand');
  g[0].cast(pu, g[0].castable(pu, 'hand')); g[0].flush();
  check('Prey Upon: Boggart Ram-Gang fights Hill Giant — three -1/-1 counters kill the Giant, the Giant\'s 3 marked damage kills the Ram-Gang', giant.zone === 'graveyard' && rg.zone === 'graveyard', { giant: giant.zone, rg: rg.zone, gc: giant.lastCounters });
  check('…the Giant died of counters, not damage', giant.lastCounters && giant.lastCounters['-1/-1'] === 3, giant.lastCounters);
}
{
  // Noncombat damage from a spell with wither (Puncture Blast) through the one damage-to-creature function.
  const { g, put } = pod([['Puncture Blast'], ['Serra Angel']]);
  const pb = put(g[0], 'Puncture Blast', 'hand'), angel = put(g[1], 'Serra Angel');
  const dealt = g[0].damageCreature(angel, 3, pb);
  check('Puncture Blast (wither) deals 3 to Serra Angel: three -1/-1 counters, 1/1, no damage marked', dealt === 3 && cnt(angel, '-1/-1') === 3 && angel.damage === 0 && pt(g[1], angel) === '1/1', { dealt, c: angel.counters, d: angel.damage });
}

console.log('+1/+1 and -1/-1 counters annihilate (704.5q)');
{
  const { g, put } = pod([['Hill Giant'], []]);
  const giant = put(g[0], 'Hill Giant');
  g[0].addCounter(giant, '+1/+1', 2); g[0].addCounter(giant, '-1/-1', 1); g[0].sba();
  check('two +1/+1 and one -1/-1: one +1/+1 left, 4/4', cnt(giant, '+1/+1') === 1 && cnt(giant, '-1/-1') === 0 && pt(g[0], giant) === '4/4', { c: giant.counters, pt: pt(g[0], giant) });
}
{
  const { t, g, put } = pod([['Boggart Ram-Gang'], ['Arcbound Stinger']]);
  const st = put(g[1], 'Arcbound Stinger'), rg = put(g[0], 'Boggart Ram-Gang');
  g[1].addCounter(st, '+1/+1', 3);
  t.duel(g[0], rg, { dg: g[1], blockers: [st] }, true); settle(t);
  check('wither on a creature with +1/+1 counters: 4 +1/+1, 3 -1/-1 → 1 +1/+1, none -1/-1', cnt(st, '+1/+1') === 1 && cnt(st, '-1/-1') === 0 && st.zone === 'battlefield', { c: st.counters, z: st.zone });
}

console.log('Modular');
{
  const { g, put } = pod([['Arcbound Worker', 'Arcbound Stinger', 'Hardened Scales'], ['Ornithopter']]);
  const w = put(g[0], 'Arcbound Worker');
  check('Arcbound Worker enters with one +1/+1 counter: 1/1', cnt(w, '+1/+1') === 1 && pt(g[0], w) === '1/1', { c: w.counters });
  put(g[0], 'Hardened Scales');
  const st = put(g[0], 'Arcbound Stinger');
  check('…with Hardened Scales, Arcbound Stinger enters with two', cnt(st, '+1/+1') === 2, st.counters);
  put(g[1], 'Ornithopter');
  g[0].addCounter(w, '+1/+1', 1);   // 1 + 1 (Scales) = 3
  const had = cnt(w, '+1/+1');
  g[0].destroy(w); g[0].flush();
  check(`the Worker dies with ${had} counters: its trigger targets the Stinger (its own), which gets ${had} + 1 (Hardened Scales)`, cnt(st, '+1/+1') === 2 + had + 1, { st: st.counters, had });
  check('…no skips for the Arcbound cards', !skipsOf(g[0], 'Arcbound Worker').length && !skipsOf(g[0], 'Arcbound Stinger').length, [...g[0].skips.keys()]);
}
{
  const { g, put } = pod([['Arcbound Worker'], ['Ornithopter']]);
  const w = put(g[0], 'Arcbound Worker'), orn = put(g[1], 'Ornithopter');
  g[0].destroy(w); g[0].flush();
  check('only an opponent\'s artifact creature to target: the AI does not put its counters there', cnt(orn, '+1/+1') === 0, orn.counters);
}
{
  const { t, g, put } = pod([['Arcbound Worker'], []]);
  const w = put(g[0], 'Arcbound Worker');
  g[0].destroy(w); t.collect();
  check('no artifact creature anywhere: the trigger is not put on the stack (603.3d)', !t.stack.length, t.stack.map(x => x.label));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
