#!/usr/bin/env node
'use strict';
// engine2/sim: the S1 audit fixes (F1). Cards an earlier filter batch let through the deck check that played wrong,
// the mechanisms under them (last-known keywords, "those creatures", defending player, damage history) and engine-wide
// gaps (exalted, "attacks and isn't blocked", simultaneous deaths, a target that left and came back). Real rows and
// CardIRs from scripts/fixtures (playtest-cards-f1.json first), each card's ability through the kernel at a small
// table, asserting what the Oracle text says.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const FX = [require('./fixtures/playtest-cards-f1.json'), require('./fixtures/playtest-cards-c.json'), require('./fixtures/playtest-cards.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
/** A table of seats, each with its own named cards; turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const castFrom = (g, put, name, opts) => { const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info, opts); g.flush(); } return { o, info }; };
const plus = o => (o.counters && o.counters['+1/+1']) || 0;
const aimFirst = { chooseEnemyTargets: (g, c, n, why, legal) => (legal ? legal() : c).slice(0, n) };
/** One combat for `ag`: `pairs` = [[attacker, defending game]]; blocks from each pilot's `_blocks` (none by default). */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = x.pilot._blocks || (() => new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0;
  for (let c = 0; c <= ag.extraCombats && c < 6; c++) ag.combatPhase(c);
  ag.flush();
}

console.log('"with <keyword>": last-known for a creature that left the battlefield; each "with" its own keyword');
{
  // Soulcatcher: "Whenever a creature with flying dies, put a +1/+1 counter on Soulcatcher." Jump gave the Giant flying.
  const { t, g, put } = pod([['Soulcatcher', 'Hill Giant', 'Jump', 'Murder'], []]);
  const me = g[0]; lands(me, put, 'Island', 1); lands(me, put, 'Swamp', 3);
  const sc = put(me, 'Soulcatcher'), hg = put(me, 'Hill Giant');
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1); me.pilot.chooseCreatures = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1);
  castFrom(me, put, 'Jump');
  check('Jump: the Giant has flying', me.hasKw(hg, 'flying'));
  me.destroy(hg); me.flush(); t.settle(); me.flush();
  check('Soulcatcher: the Giant had flying when it died: +1/+1 counter', hg.zone === 'graveyard' && plus(sc) === 1, { z: hg.zone, c: plus(sc) });
}
{
  const { t, g, put } = pod([['Soulcatcher', 'Hill Giant'], []]);
  const me = g[0]; const sc = put(me, 'Soulcatcher'), hg = put(me, 'Hill Giant');
  me.destroy(hg); me.flush(); t.settle(); me.flush();
  check('Soulcatcher: a Giant without flying dies: no counter', plus(sc) === 0, plus(sc));
}
{
  // Dauthi Ghoul: "Whenever a creature with shadow dies, put a +1/+1 counter on Dauthi Ghoul."
  const { t, g, put } = pod([['Dauthi Ghoul'], ['Soltari Foot Soldier']]);
  const me = g[0], op = g[1]; const dg = put(me, 'Dauthi Ghoul'); const sfs = put(op, 'Soltari Foot Soldier');
  op.destroy(sfs); op.flush(); me.flush(); t.settle(); me.flush();
  check("Dauthi Ghoul: an opponent's creature with shadow dies: +1/+1 counter", plus(dg) === 1, plus(dg));
}
{
  // Jackdaw Savior: "Whenever Jackdaw Savior or another creature you control with flying dies, return another target
  // creature card with lesser mana value from your graveyard to the battlefield."
  const { t, g, put } = pod([['Jackdaw Savior', 'Hill Giant', 'Llanowar Elves', 'Jump'], []]);
  const me = g[0]; lands(me, put, 'Island', 1); put(me, 'Jackdaw Savior'); const hg = put(me, 'Hill Giant'); const el = put(me, 'Llanowar Elves', 'graveyard');
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1); me.pilot.chooseCreatures = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1);
  castFrom(me, put, 'Jump');
  me.destroy(hg); me.flush(); t.settle(); me.flush();
  check('Jackdaw Savior: the Giant (flying from Jump) dies: Llanowar Elves (lesser mana value) returns', el.zone === 'battlefield', { el: el.zone, sk: skipsOf(me, 'Jackdaw Savior') });
}
{
  // Trophy Hunter: "Whenever a creature with flying dealt damage by Trophy Hunter this turn dies, put a +1/+1 counter on Trophy Hunter."
  const { t, g, put } = pod([['Trophy Hunter', 'Murder'], ['Storm Crow']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Forest', 2); lands(me, put, 'Swamp', 3);
  const th = put(me, 'Trophy Hunter'); const sc = put(op, 'Storm Crow');
  const rec = th.def.activated[0], info = me.activatable(th, rec); if (info) { me.activate(th, rec, info); me.flush(); }
  check('Trophy Hunter pings the Crow', sc.damage === 1, sc.damage);
  castFrom(me, put, 'Murder'); t.settle(); me.flush();
  check('…the Crow dies: +1/+1 counter on Trophy Hunter', sc.zone === 'graveyard' && plus(th) === 1, { z: sc.zone, c: plus(th) });
}
{
  const { g, put } = pod([['Storm Crow', 'Hill Giant'], []]);
  const me = g[0]; const sc = put(me, 'Storm Crow');
  check('"with flying and with shadow": a creature with flying only does not match', F.matches(me, { types: ['creature'], text: 'with flying and with shadow' }, sc, null) === false);
  check('"with flying and with shadow": … "with flying" alone matches', F.matches(me, { types: ['creature'], text: 'with flying' }, sc, null) === true);
  check('"with defender or with flying"-style reads each keyword: "with reach" does not match the Crow', F.matches(me, { types: ['creature'], text: 'with reach' }, sc, null) === false);
}
{
  // A card in a graveyard is a new object: its own characteristics, not the flying it was granted while it was on the battlefield.
  const { g, put } = pod([['Hill Giant', 'Jump'], []]);
  const me = g[0]; lands(me, put, 'Island', 1); const hg = put(me, 'Hill Giant');
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1);
  castFrom(me, put, 'Jump'); me.destroy(hg); me.flush();
  check('a Giant card in the graveyard (flying from Jump earlier) is not a "creature card with flying"', F.matches(me, { types: ['creature'], text: 'with flying' }, hg, null) === false);
}


console.log('"Those creatures": the targets still legal on resolution; not cleared by "They gain haste"');
{
  // Frost Breath: "Tap up to two target creatures. Those creatures don't untap during their controller's next untap step."
  // One target gains hexproof in response (Ranger's Guile): it is not tapped, and not "those creatures" either.
  const { t, g, put } = pod([['Frost Breath'], ['Hill Giant x2', "Ranger's Guile"]], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Island', 3); lands(op, put, 'Forest', 1);
  const hg = [put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  const fb = put(me, 'Frost Breath', 'hand'); t.running = true; me.cast(fb, me.castable(fb, 'hand'));
  const rg = put(op, "Ranger's Guile", 'hand'); op.pilot.chooseOwnTargets = (gg, c) => [hg[0]]; op.pilot.chooseCreatures = (gg, c) => [hg[0]];
  const i2 = op.castable(rg, 'hand'); if (i2) op.cast(rg, i2, { want: hg[0] });
  t.running = false; t.run(); me.flush(); op.flush();
  check('Frost Breath: the hexproof Giant is neither tapped nor frozen; the other is both', !hg[0].tapped && !hg[0].frozen && hg[1].tapped && !!hg[1].frozen, hg.map(o => [o.tapped, !!o.frozen]));
}
{
  // Random Encounter: "…mill four cards. Put each creature card milled this way onto the battlefield. They gain haste. At the
  // beginning of the next end step, return those creatures to their owner's hand."
  const { t, g, put } = pod([['Random Encounter', 'Hill Giant x2', 'Craw Wurm'], []]);
  const me = g[0]; lands(me, put, 'Mountain', 6); const pre = put(me, 'Craw Wurm');
  const giants = me.you.library.filter(o => o.def.name === 'Hill Giant'); const filler = me.you.library.filter(o => o.def.name === 'Island').slice(0, 2);
  const re = put(me, 'Random Encounter', 'hand');
  me.you.library = giants.concat(filler);
  { const info = me.castable(re, 'hand'); if (info) { me.cast(re, info); me.flush(); } }
  check('Random Encounter: both milled Giants enter with haste', giants.every(o => o.zone === 'battlefield' && me.hasKw(o, 'haste')), giants.map(o => [o.zone, me.hasKw(o, 'haste')]));
  check('…and are still there before the end step', giants.every(o => o.zone === 'battlefield'));
  me.runAt(me.endStep); me.flush(); t.settle(); me.flush();
  check('…at the next end step they return to hand; the Wurm that was there before stays', giants.every(o => o.zone === 'hand') && pre.zone === 'battlefield', { g: giants.map(o => o.zone), pre: pre.zone });
}
{
  // Icy Blast with X = 0 taps nothing.
  const { g, put } = pod([['Icy Blast'], ['Hill Giant']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 2); const hg = put(op, 'Hill Giant');
  me.pilot.chooseX = () => 0;
  const o = put(me, 'Icy Blast', 'hand'); const info = me.castable(o, 'hand'); if (info) { info.x = 0; me.cast(o, info); me.flush(); }
  check('Icy Blast X = 0: nothing is tapped', !!info && !hg.tapped, { cast: !!info, tapped: hg.tapped });
}

console.log('400.7: a target that left the battlefield and came back is a new object');
{
  // Wrap in Flames: "deals 1 damage to each of up to three target creatures. Those creatures can't block this turn." One
  // target is blinked in response (Cloudshift): it is not damaged, and it can block.
  const { t, g, put } = pod([['Wrap in Flames'], ['Hill Giant x3', 'Cloudshift']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 4); lands(op, put, 'Plains', 1);
  const hg = [put(op, 'Hill Giant'), put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  const w = put(me, 'Wrap in Flames', 'hand'); t.running = true; me.cast(w, me.castable(w, 'hand'));
  const cs = put(op, 'Cloudshift', 'hand'); op.pilot.chooseOwnTargets = (gg, c) => [hg[0]]; op.pilot.chooseCreatures = (gg, c) => [hg[0]];
  const i2 = op.castable(cs, 'hand'); if (i2) op.cast(cs, i2, { want: hg[0] });
  t.running = false; t.run(); me.flush(); op.flush();
  const cantBlock = o => o.home.chars(o).keywords.has('cant_block');
  check('Wrap in Flames: the blinked Giant takes no damage and can block; the other two are hit and cannot', hg[0].bfEntries > 1 && !hg[0].damage && !cantBlock(hg[0]) && hg.slice(1).every(o => o.damage === 1 && cantBlock(o)), hg.map(o => [o.bfEntries, o.damage, cantBlock(o)]));
}

console.log('"Defending player": fixed as the ability goes on the stack; the attacked player of the creature it refers to (508.5a)');
{
  // Strategic Intervention (an enchantment, not attacking): "Whenever a creature you control attacks alone, it gets +1/+1
  // until end of turn. Tap up to one target creature defending player controls."
  const { t, g, put } = pod([['Strategic Intervention', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']], { pilot: aimFirst });
  const me = g[0]; put(me, 'Strategic Intervention'); const hg = put(me, 'Hill Giant'); const a = put(g[1], 'Hill Giant'), b = put(g[2], 'Hill Giant');
  let pw = null; const dmg0 = g[2].you.life;
  attackWith(t, me, [[hg, g[2]]]);
  check('Strategic Intervention: the Giant attacking P3 alone: P3\'s Giant is tapped, P2\'s is not', b.tapped && !a.tapped, { a: a.tapped, b: b.tapped, sk: skipsOf(me, 'Strategic Intervention') });
  check('…and the lone attacker had +1/+1 (4 damage)', dmg0 - g[2].you.life === 4, dmg0 - g[2].you.life);
}
{
  // Necrite: "Whenever this creature attacks and isn't blocked, you may sacrifice it. If you do, destroy target creature
  // defending player controls. It can't be regenerated." The defending player is still the one it attacked once it is gone.
  const { t, g, put } = pod([['Necrite'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0], ne = put(me, 'Necrite'); const a = put(g[1], 'Hill Giant'), b = put(g[2], 'Hill Giant');
  attackWith(t, me, [[ne, g[2]]]);
  check("Necrite attacks P3, unblocked: it is sacrificed and P3's Giant destroyed (P2's stays)", ne.zone === 'graveyard' && b.zone === 'graveyard' && a.zone === 'battlefield', { ne: ne.zone, a: a.zone, b: b.zone, sk: skipsOf(me, 'Necrite') });
}
{
  // …and a regeneration shield does not save it.
  const { t, g, put } = pod([['Necrite'], ['Hill Giant']]);
  const me = g[0], ne = put(me, 'Necrite'); const b = put(g[1], 'Hill Giant');
  b.regen = { key: t.turnId(), n: 1 };
  attackWith(t, me, [[ne, g[1]]]);
  check("Necrite: \"It can't be regenerated\": the shielded Giant is destroyed", b.zone === 'graveyard', b.zone);
}
{
  const { t, g, put } = pod([['Necrite'], ['Hill Giant']]);
  const me = g[0], ne = put(me, 'Necrite'); const b = put(g[1], 'Hill Giant');
  g[1].pilot._blocks = (h, atts) => new Map([[ne, [b]]]);
  attackWith(t, me, [[ne, g[1]]]);
  check('Necrite blocked: no trigger (nothing sacrificed by it, the Giant not destroyed by it)', !me.log.some(l => /Necrite triggers/.test(l.text || '')), me.log.map(l => l.text).slice(-6));
}
{
  // Floral Spuzzem: "…you may destroy target artifact defending player controls. If you do, this creature assigns no combat damage this turn."
  const { t, g, put } = pod([['Floral Spuzzem'], ['Ornithopter'], ['Ornithopter']]);
  const me = g[0], fs = put(me, 'Floral Spuzzem'); const a = put(g[1], 'Ornithopter'), b = put(g[2], 'Ornithopter');
  const l1 = g[1].you.life; attackWith(t, me, [[fs, g[1]]]);
  check("Floral Spuzzem attacks P2 unblocked: P2's Ornithopter destroyed, P3's not, and no combat damage", a.zone === 'graveyard' && b.zone === 'battlefield' && g[1].you.life === l1, { a: a.zone, b: b.zone, dl: l1 - g[1].you.life });
}
{
  // Kukemssa Pirates: "…you may gain control of target artifact defending player controls. If you do, this creature assigns no combat damage this turn."
  const { t, g, put } = pod([['Kukemssa Pirates'], ['Ornithopter']]);
  const me = g[0], kp = put(me, 'Kukemssa Pirates'); const a = put(g[1], 'Ornithopter');
  const l1 = g[1].you.life; attackWith(t, me, [[kp, g[1]]]);
  check("Kukemssa Pirates unblocked: gains control of the Ornithopter and deals no combat damage", me.bf.some(o => o.def.name === 'Ornithopter') && g[1].you.life === l1, { mine: me.bf.some(o => o.def.name === 'Ornithopter'), dl: l1 - g[1].you.life, sk: skipsOf(me, 'Kukemssa Pirates') });
}

console.log('Damage to a planeswalker: recorded as damage this turn; lifelink counts it');
{
  // Vraska's Finisher: "When this creature enters, destroy target creature or planeswalker an opponent controls that was dealt damage this turn."
  const { g, put } = pod([["Vraska's Finisher", 'Shock'], ['Rowan, Fearless Sparkmage']], { pilot: { chooseEnemyTargets: (gg, c, n, why, legal) => { const l = legal ? legal() : c; const pw = l.filter(o => o.def && /Rowan/.test(o.def.name)); return (pw.length ? pw : l).slice(0, n); }, chooseAnyTarget: (gg, ctx, o) => { const rw = g[1].bf.find(x => /Rowan/.test(x.def.name)); return rw ? { obj: rw } : null; } } });
  const me = g[0], op = g[1]; const rw = put(op, 'Rowan, Fearless Sparkmage'); rw.counters = { loyalty: 5 }; lands(me, put, 'Mountain', 1); lands(me, put, 'Swamp', 3);
  castFrom(me, put, 'Shock');
  check('Shock: Rowan loses 2 loyalty and was dealt damage this turn', rw.counters.loyalty === 3 && !!rw.hurtKey, { loy: rw.counters.loyalty, hk: rw.hurtKey });
  castFrom(me, put, "Vraska's Finisher");
  check("Vraska's Finisher destroys the planeswalker that was dealt damage", rw.zone === 'graveyard', rw.zone);
}
{
  // Sanguinary Priest (lifelink): "Whenever another creature you control dies, this creature deals 1 damage to any target." At a planeswalker.
  const { t, g, put } = pod([['Sanguinary Priest', 'Hill Giant'], ['Rowan, Fearless Sparkmage']]);
  const me = g[0], op = g[1]; const rw = put(op, 'Rowan, Fearless Sparkmage'); rw.counters = { loyalty: 5 };
  me.pilot.chooseAnyTarget = () => ({ obj: rw });
  put(me, 'Sanguinary Priest'); const hg = put(me, 'Hill Giant'); const l0 = me.you.life;
  me.destroy(hg); me.flush(); t.settle(); me.flush();
  check('Sanguinary Priest: 1 damage to Rowan, and its controller gains 1 life (lifelink)', rw.counters.loyalty === 4 && me.you.life - l0 === 1, { loy: rw.counters.loyalty, gained: me.you.life - l0 });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
