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

console.log('\nexalted (702.83): one trigger per instance when a creature attacks alone, none with two attackers');
for (const card of ['Akrasan Squire', 'Noble Hierarch', 'Dawnray Archer']) for (const two of [false, true]) {
  // "Exalted (Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.)"
  const { t, g, put } = pod([[card, 'Hill Giant', 'Llanowar Elves'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0]; put(me, card); const hg = put(me, 'Hill Giant'); const el = put(me, 'Llanowar Elves');
  const l = g[1].you.life; attackWith(t, me, two ? [[hg, g[1]], [el, g[2]]] : [[hg, g[1]]]);
  check(`${card}: ${two ? 'two attackers: no exalted, Giant deals 3' : 'Giant attacks alone: +1/+1, deals 4'}`, l - g[1].you.life === (two ? 3 : 4), l - g[1].you.life);
}
{
  // Sublime Archangel: exalted, and "Other creatures you control have exalted." + Cathedral of War (exalted land): Archangel, Cathedral, Giant, Elves = 4 instances
  const { t, g, put } = pod([['Sublime Archangel', 'Cathedral of War', 'Hill Giant', 'Llanowar Elves'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Sublime Archangel'); put(me, 'Cathedral of War'); const hg = put(me, 'Hill Giant'); put(me, 'Llanowar Elves');
  const l = g[1].you.life; attackWith(t, me, [[hg, g[1]]]);
  check('Sublime Archangel + Cathedral of War: four instances of exalted, the lone Giant deals 3 + 4 = 7', l - g[1].you.life === 7, l - g[1].you.life);
}
{
  // Rafiq of the Many: exalted + "Whenever a creature you control attacks alone, it gains double strike until end of turn."
  const { t, g, put } = pod([['Rafiq of the Many', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Rafiq of the Many'); const hg = put(me, 'Hill Giant');
  const l = g[1].you.life; attackWith(t, me, [[hg, g[1]]]);
  check('Rafiq: the lone Giant gets +1/+1 and double strike: 4 + 4 = 8', l - g[1].you.life === 8, l - g[1].you.life);
}
{
  // Finest Hour: exalted; "Whenever a creature you control attacks alone, if it's the first combat phase of the turn, untap
  // that creature. After this phase, there is an additional combat phase."
  const { t, g, put } = pod([['Finest Hour', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Finest Hour'); const hg = put(me, 'Hill Giant'); const l = g[1].you.life;
  const pOf = h => me.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  me.pilot.chooseAttackers = h => { h.attackPlan = new Map([[hg, pOf(g[1])]]); return hg.tapped ? [] : [hg]; };
  me.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = me; me.extraCombats = 0;
  for (let c = 0; c <= me.extraCombats && c < 6; c++) me.combatPhase(c);
  me.flush();
  check('Finest Hour: first combat untaps the Giant (4 damage), it attacks alone again in the extra combat (+1/+1 more: 5) = 9', l - g[1].you.life === 9 && me.extraCombats === 1, { dl: l - g[1].you.life, extra: me.extraCombats });
}

console.log('\n"attacks and isn\'t blocked" (the unblocked event)');
{
  // Murk Dwellers: "Whenever this creature attacks and isn't blocked, it gets +2/+0 until end of combat."
  const { t, g, put } = pod([['Murk Dwellers'], ['Hill Giant']]);
  const me = g[0]; const md = put(me, 'Murk Dwellers'); const l = g[1].you.life;
  attackWith(t, me, [[md, g[1]]]);
  check('Murk Dwellers unblocked: 2 + 2 = 4 damage', l - g[1].you.life === 4, l - g[1].you.life);
}
{
  const { t, g, put } = pod([['Murk Dwellers'], ['Hill Giant']]);
  const me = g[0]; const md = put(me, 'Murk Dwellers'); const hg = put(g[1], 'Hill Giant');
  g[1].pilot._blocks = () => new Map([[md, [hg]]]);
  attackWith(t, me, [[md, g[1]]]);
  check('Murk Dwellers blocked by Hill Giant: no +2/+0, the Giant takes 2 and lives', hg.zone === 'battlefield' && (hg.damage || 0) === 2, { z: hg.zone, d: hg.damage });
}
{
  // Guiltfeeder: "Whenever this creature attacks and isn't blocked, defending player loses 1 life for each card in their graveyard."
  const { t, g, put } = pod([['Guiltfeeder'], ['Hill Giant x3']]);
  const me = g[0], op = g[1]; const gf = put(me, 'Guiltfeeder'); put(op, 'Hill Giant', 'graveyard'); put(op, 'Hill Giant', 'graveyard'); put(op, 'Hill Giant', 'graveyard');
  const l = op.you.life; attackWith(t, me, [[gf, op]]);
  check('Guiltfeeder unblocked: defending player loses 3 (graveyard) + 0 combat (0/4)', l - op.you.life === 3, l - op.you.life);
}

console.log('\nsimultaneous deaths look back (603.10a); a creature that left and came back is a new object');
{
  // Soul Collector: "Whenever a creature dealt damage by Soul Collector this turn dies, return that card to the battlefield under your control."
  const { t, g, put } = pod([['Soul Collector', 'Murder'], ['Hill Giant']], { pilot: aimFirst });
  const me = g[0], op = g[1]; const sc = put(me, 'Soul Collector'); const v = put(op, 'Hill Giant'); lands(me, put, 'Swamp', 3);
  me.damageCreature(v, 1, sc); castFrom(me, put, 'Murder'); t.settle(); me.flush();
  check('Soul Collector: the Giant it damaged dies: returns under my control', me.bf.some(o => o.def.name === 'Hill Giant'), skipsOf(me, 'Soul Collector'));
}
{
  // Craw Wurm (6/4) attacks; Soul Collector (3/4, +1/+1 counter: 4/5) blocks: both die at once; the Wurm still returns
  // (a leaves-the-battlefield trigger looks back: Soul Collector was on the battlefield when the Wurm died).
  const { t, g, put } = pod([['Soul Collector'], ['Craw Wurm']]);
  const me = g[0], op = g[1]; const sc = put(me, 'Soul Collector'); const cw = put(op, 'Craw Wurm'); sc.counters = { '+1/+1': 1 };
  me.pilot._blocks = () => new Map([[cw, [sc]]]);
  attackWith(t, op, [[cw, me]]); t.settle(); me.flush();
  check('Soul Collector trades with Craw Wurm: both die together, the Wurm returns under my control', sc.zone === 'graveyard' && me.bf.some(o => o.def.name === 'Craw Wurm'), { sc: sc.zone, cw: cw.zone });
}
{
  // Wight: "Whenever a creature dealt damage by this creature this turn dies, create a tapped 2/2 black Zombie creature token and exile that card."
  const { t, g, put } = pod([['Wight', 'Murder'], ['Hill Giant']], { pilot: aimFirst });
  const me = g[0], op = g[1]; const c = put(me, 'Wight'); const v = put(op, 'Hill Giant'); lands(me, put, 'Swamp', 3);
  me.damageCreature(v, 1, c); castFrom(me, put, 'Murder'); t.settle(); me.flush();
  const z = me.bf.filter(o => o.isToken && /zombie/i.test(o.def.name));
  check('Wight: a tapped Zombie token, and the Giant card exiled', z.length === 1 && z[0].tapped && v.zone === 'exile', { z: z.map(o => o.tapped), v: v.zone });
}
{
  // Abattoir Ghoul: "Whenever a creature dealt damage by Abattoir Ghoul this turn dies, you gain life equal to that creature's toughness."
  const { t, g, put } = pod([['Abattoir Ghoul', 'Murder'], ['Craw Wurm']], { pilot: aimFirst });
  const me = g[0], op = g[1]; const c = put(me, 'Abattoir Ghoul'); const v = put(op, 'Craw Wurm'); lands(me, put, 'Swamp', 3);
  me.damageCreature(v, 1, c); const l0 = me.you.life; castFrom(me, put, 'Murder'); t.settle(); me.flush();
  check("Abattoir Ghoul: gain 4 (Craw Wurm's toughness)", me.you.life - l0 === 4, me.you.life - l0);
}
for (const card of ['Vampiric Dragon', 'Sengir Vampire']) {
  // "Whenever a creature dealt damage by this creature this turn dies, put a +1/+1 counter on this creature."
  const { t, g, put } = pod([[card, 'Murder'], ['Llanowar Elves']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 3); const vd = put(me, card); const el = put(op, 'Llanowar Elves');
  me.damageCreature(el, 0.5, vd); castFrom(me, put, 'Murder'); t.settle(); me.flush();
  check(`${card}: a creature it damaged this turn dies: +1/+1 counter`, plus(vd) === 1, { c: plus(vd), sk: skipsOf(me, card) });
}
{
  const { t, g, put } = pod([['Sengir Vampire', 'Murder', 'Cloudshift'], ['Hill Giant']], { pilot: aimFirst });
  const me = g[0], op = g[1]; const sv = put(me, 'Sengir Vampire'); const v = put(op, 'Hill Giant'); lands(me, put, 'Swamp', 3); lands(me, put, 'Plains', 1);
  me.damageCreature(v, 1, sv); castFrom(me, put, 'Cloudshift', { want: sv }); castFrom(me, put, 'Murder'); t.settle(); me.flush();
  check('Sengir Vampire blinked after dealing damage: it is a new object, the Giant dying gives no counter (400.7)', sv.bfEntries === 2 && v.zone === 'graveyard' && plus(sv) === 0, { e: sv.bfEntries, v: v.zone, c: plus(sv) });
}

console.log('\n"put there from the battlefield this turn"');
{
  // Brought Back: "Choose up to two target permanent cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield tapped."
  const { t, g, put } = pod([['Brought Back', 'Hill Giant', 'Llanowar Elves'], []]);
  const me = g[0]; lands(me, put, 'Plains', 3); const a = put(me, 'Hill Giant'), b = put(me, 'Llanowar Elves');
  me.destroy(a); me.destroy(b); me.flush(); castFrom(me, put, 'Brought Back');
  check('Brought Back: both return, tapped', a.zone === 'battlefield' && b.zone === 'battlefield' && a.tapped && b.tapped, [a.zone, a.tapped, b.zone, b.tapped]);
}
{
  // Othelm: "{2}, {T}: Choose target creature card in your graveyard that was put there from the battlefield this turn. Return it to the battlefield tapped."
  const { g, put } = pod([['Othelm, Sigardian Outcast', 'Hill Giant'], []]);
  const me = g[0]; lands(me, put, 'Plains', 2); const ot = put(me, 'Othelm, Sigardian Outcast'); const a = put(me, 'Hill Giant'); me.destroy(a); me.flush();
  const rec = ot.def.activated[0]; const info = me.activatable(ot, rec); if (info) { me.activate(ot, rec, info); me.flush(); }
  check('Othelm: the Giant returns tapped', a.zone === 'battlefield' && a.tapped, [a.zone, a.tapped, !!info]);
}
{
  // Thrilling Encore: "Put onto the battlefield under your control all creature cards in all graveyards that were put there from the battlefield this turn."
  const { g, put } = pod([['Thrilling Encore', 'Hill Giant x2'], ['Craw Wurm']]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 5); const a = put(me, 'Hill Giant'); const w = put(op, 'Craw Wurm'); const b = put(me, 'Hill Giant', 'graveyard');
  me.destroy(a); op.destroy(w); me.flush(); op.flush(); castFrom(me, put, 'Thrilling Encore');
  check("Thrilling Encore: my Giant and the opponent's Wurm come under my control; the Giant never on the battlefield stays", a.zone === 'battlefield' && me.bf.some(o => o.def.name === 'Craw Wurm') && b.zone === 'graveyard', { a: a.zone, w: w.zone, b: b.zone });
}
{
  // Grim Return: "Choose target creature card in a graveyard that was put there from the battlefield this turn. Put that card onto the battlefield under your control."
  const { g, put } = pod([['Grim Return'], ['Craw Wurm']]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 3); const w = put(op, 'Craw Wurm'); op.destroy(w); op.flush();
  castFrom(me, put, 'Grim Return');
  check("Grim Return: the opponent's Wurm that died this turn comes under my control", me.bf.some(o => o.def.name === 'Craw Wurm'), w.zone);
}
{
  // Gerrard: "When Gerrard dies, exile it and return to the battlefield all artifact and creature cards in your graveyard that were put there from the battlefield this turn."
  const { t, g, put } = pod([['Gerrard, Weatherlight Hero', 'Hill Giant', 'Ornithopter'], []]);
  const me = g[0]; const ge = put(me, 'Gerrard, Weatherlight Hero'), a = put(me, 'Hill Giant'), o = put(me, 'Ornithopter');
  me.destroy(a); me.destroy(o); me.flush(); me.destroy(ge); me.flush(); t.settle(); me.flush();
  check('Gerrard dies: Gerrard exiled; the Giant and Ornithopter return', ge.zone === 'exile' && a.zone === 'battlefield' && o.zone === 'battlefield', [ge.zone, a.zone, o.zone]);
}

console.log('\nkicked spells');
for (const k of [false, true]) {
  // Risen Riptide: "Whenever you cast a kicked spell, this creature has base power and toughness 5/5 until end of turn."
  const { g, put } = pod([['Risen Riptide', 'Burst Lightning'], ['Craw Wurm']]);
  const me = g[0]; lands(me, put, 'Mountain', k ? 5 : 1); const c = put(me, 'Risen Riptide');
  const bl = put(me, 'Burst Lightning', 'hand'); const info = me.castable(bl, 'hand'); me.cast(bl, info); me.flush();
  const ch = me.chars(c);
  check(`Risen Riptide: ${k ? 'kicked Burst Lightning: base 5/5' : 'unkicked: printed 2/5... unchanged'}`, !!bl.kicked === k && (k ? ch.power === 5 && ch.toughness === 5 : ch.power !== 5), [ch.power, ch.toughness, bl.kicked]);
}
{
  // Rumbling Aftershocks: "... deal damage to any target equal to the number of times that spell was kicked."
  const { g, put } = pod([['Rumbling Aftershocks', 'Burst Lightning'], ['Craw Wurm']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 5); put(me, 'Rumbling Aftershocks'); me.pilot.mayDo = () => true;
  const l = op.you.life; const bl = put(me, 'Burst Lightning', 'hand'); const info = me.castable(bl, 'hand'); me.cast(bl, info); me.flush(); op.flush();
  check('Rumbling Aftershocks: Burst Lightning kicked once at the opponent: 4, and 1 from the Aftershocks = 5', bl.kicked === 1 && l - op.you.life === 5, { k: bl.kicked, l: l - op.you.life });
}
{
  // Sunbringer's Touch: "Bolster X, where X is the number of cards in your hand. Each creature you control with a +1/+1 counter on it gains trample until end of turn."
  const { g, put } = pod([["Sunbringer's Touch", 'Hill Giant', 'Llanowar Elves', 'Murder', 'Shock'], []]);
  const me = g[0]; lands(me, put, 'Forest', 6); const hg = put(me, 'Hill Giant'), el = put(me, 'Llanowar Elves'); put(me, 'Murder', 'hand'); put(me, 'Shock', 'hand');
  castFrom(me, put, "Sunbringer's Touch"); const h = me.you.hand.length;
  check(`Sunbringer's Touch: X = cards in hand (${h}) counters on the Elves (least toughness), they gain trample, the Giant doesn't`, h === 2 && plus(el) === h && me.hasKw(el, 'trample') && !me.hasKw(hg, 'trample'), { c: plus(el), h });
}

console.log('\nother wrong cards');
{
  // Old Way Phyrexian: "Creatures you control with toxic lose toxic and gain infect."
  const { g, put } = pod([['Old Way Phyrexian', 'Flensing Raptor', 'Hill Giant'], []]);
  const me = g[0]; put(me, 'Old Way Phyrexian'); const fr = put(me, 'Flensing Raptor'); const hg = put(me, 'Hill Giant');
  const k = me.chars(fr).keywords;
  check('Old Way Phyrexian: the Raptor (toxic) loses toxic and gains infect; the Giant gains nothing', k.has('infect') && !k.has('toxic') && !me.chars(hg).keywords.has('infect'), [...k]);
}
{
  // Faceless Devourer: "When this creature enters, exile another target creature with shadow. When this creature leaves the battlefield, return the exiled card ..."
  const { t, g, put } = pod([['Faceless Devourer'], ['Soltari Foot Soldier', 'Hill Giant']]);
  const me = g[0], op = g[1]; const sfs = put(op, 'Soltari Foot Soldier'), hg = put(op, 'Hill Giant'); const fd = put(me, 'Faceless Devourer');
  const ok1 = sfs.zone === 'exile' && hg.zone === 'battlefield'; me.destroy(fd); me.flush(); t.settle(); op.flush();
  check('Faceless Devourer: exiles the shadow creature (not the Giant); it returns to its owner when the Devourer leaves', ok1 && sfs.zone === 'battlefield' && op.bf.includes(sfs), [ok1, sfs.zone]);
}
{
  // Lyna: "{3}: Put a shadow counter on another target creature." + "Whenever a creature you control with shadow deals combat damage to a player, draw a card."
  const { t, g, put } = pod([['Lyna, Veil of Vengeance', 'Hill Giant'], []]);
  const me = g[0]; const ly = put(me, 'Lyna, Veil of Vengeance'); const hg = put(me, 'Hill Giant'); lands(me, put, 'Plains', 3);
  const rec = ly.def.activated[0]; const info = me.activatable(ly, rec); if (info) { me.activate(ly, rec, info); me.flush(); }
  const h0 = me.you.hand.length; attackWith(t, me, [[hg, g[1]]]);
  check('Lyna: the Giant with a shadow counter has shadow; it deals combat damage to a player: draw a card', me.hasKw(hg, 'shadow') && me.you.hand.length - h0 === 1, { sh: me.hasKw(hg, 'shadow'), d: me.you.hand.length - h0 });
}
{
  // Twist Allegiance: "You and target opponent each gain control of all creatures the other controls until end of turn. Untap those creatures. Those creatures gain haste until end of turn."
  const { g, put } = pod([['Twist Allegiance', 'Hill Giant'], ['Craw Wurm']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 7); const mine = put(me, 'Hill Giant'); mine.tapped = true; const th = put(op, 'Craw Wurm'); th.tapped = true;
  castFrom(me, put, 'Twist Allegiance');
  const w = me.bf.find(o => o.def.name === 'Craw Wurm'), h = op.bf.find(o => o.def.name === 'Hill Giant');
  check('Twist Allegiance: I control the Wurm and the opponent my Giant, both untapped with haste', !!w && !!h && !w.tapped && !h.tapped && me.hasKw(w, 'haste') && op.hasKw(h, 'haste'), { w: !!w, h: !!h });
  me.runAt(me.endStep || []); me.flush(); op.flush();
  check('Twist Allegiance: at end of turn each creature goes back', op.bf.some(o => o.def.name === 'Craw Wurm') && me.bf.some(o => o.def.name === 'Hill Giant'), { me: me.bf.map(o => o.def.name), op: op.bf.map(o => o.def.name) });
}

console.log('\nflagged, not played wrong: events the kernel never emits, flanking, block requirements');
{
  const { g, put } = pod([['Jareth, Leonine Titan', 'Metropolis Reformer', 'Cavalry Master', 'Madame Vastra', 'Hill Giant'], []]);
  const me = g[0]; for (const n of ['Jareth, Leonine Titan', 'Metropolis Reformer', 'Cavalry Master', 'Madame Vastra', 'Hill Giant']) put(me, n);
  // EV2: the block event is real now (engine2/sim/block-events.js); Jareth is verified there (sim-playtest-ev2-test.js).
  check('Jareth ("Whenever Jareth blocks"): the block event happens in play (EV2): not flagged', !skipsOf(me, 'Jareth, Leonine Titan').some(r => /never happens in play/.test(r)), skipsOf(me, 'Jareth, Leonine Titan'));
  // (EV1: "is dealt damage" is a real event now) Metropolis Reformer: "Whenever this creature is dealt damage, you gain that much life."
  { const mr = me.bf.find(o => o.def.name === 'Metropolis Reformer'), l0 = me.you.life; me.damageCreature(mr, 2, null); me.flush();
    check('Metropolis Reformer ("is dealt damage"): not flagged; dealt 2, its controller gains 2', !skipsOf(me, 'Metropolis Reformer').length && me.you.life === l0 + 2, { sk: skipsOf(me, 'Metropolis Reformer'), d: me.you.life - l0 }); }
  // EV2: flanking is modelled; Cavalry Master ("other creatures you control with flanking have flanking") is not yet verified.
  // K1: flanking is a verified part now (scripts/sim-part-keyword-k1-test.js): the EV2 'not yet verified' gap is gone
  check('Cavalry Master: no EV2 gap for flanking (K1)', !skipsOf(me, 'Cavalry Master').some(r => /not yet verified/.test(r)), skipsOf(me, 'Cavalry Master'));
  // P54: her "must be blocked if able" is read (read/restriction.js otherCard -> rd.mblk lure; Table#lures), no longer a gap.
  check('Madame Vastra: "must be blocked if able" is read, not flagged', !skipsOf(me, 'Madame Vastra').some(r => /block requirement/.test(r)), skipsOf(me, 'Madame Vastra'));
  check('Hill Giant: nothing flagged', !skipsOf(me, 'Hill Giant').length, skipsOf(me, 'Hill Giant'));
}
{
  // Battlegrace Angel: "Exalted. Whenever a creature you control attacks alone, it gains lifelink until end of turn." — "it" is the attacker.
  const { t, g, put } = pod([['Battlegrace Angel', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Battlegrace Angel'); const hg = put(me, 'Hill Giant'); const l = me.you.life;
  attackWith(t, me, [[hg, g[1]]]);
  check('Battlegrace Angel: the lone Giant (4/4 with exalted) gains lifelink: I gain 4', me.you.life - l === 4, me.you.life - l);
}

console.log('\nJarl of the Forsaken, Verazol');
for (const hit of [true, false]) {
  // Jarl of the Forsaken: "When Jarl enters, destroy target creature or planeswalker an opponent controls that was dealt damage this turn."
  const { t, g, put } = pod([['Jarl of the Forsaken', 'Shock'], ['Rowan, Fearless Sparkmage']], { pilot: aimFirst });
  const me = g[0], op = g[1]; const rw = put(op, 'Rowan, Fearless Sparkmage'); rw.counters = { loyalty: 5 }; lands(me, put, 'Swamp', 4); lands(me, put, 'Mountain', 1);
  if (hit) me.damagePermanent(rw, 1, null);
  castFrom(me, put, 'Jarl of the Forsaken'); t.settle(); me.flush();
  check(`Jarl of the Forsaken: ${hit ? 'Rowan was dealt damage this turn: destroyed' : 'Rowan undamaged: stays'}`, (rw.zone === 'graveyard') === hit, { z: rw.zone, sk: skipsOf(me, 'Jarl of the Forsaken') });
}
{
  // Verazol: "Whenever you cast a kicked spell, you may remove two +1/+1 counters from Verazol. If you do, copy that spell."
  const { g, put } = pod([['Verazol, the Split Current', 'Burst Lightning'], ['Craw Wurm']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 5); const c = put(me, 'Verazol, the Split Current', 'battlefield', { withCounters: { '+1/+1': 4 } }); me.pilot.mayDo = () => true;
  const l = op.you.life; const bl = put(me, 'Burst Lightning', 'hand'); const info = me.castable(bl, 'hand'); me.cast(bl, info); me.flush(); op.flush();
  check('Verazol: kicked Burst Lightning: two counters removed, the copy deals 4 more (8 to the opponent)', plus(c) === 2 && l - op.you.life === 8, { c: plus(c), l: l - op.you.life });
}

console.log('\nside-freed cards');
{
  // Rot Wolf: infect; "Whenever a creature dealt damage by Rot Wolf this turn dies, you may draw a card."
  const { t, g, put } = pod([['Rot Wolf', 'Murder'], ['Llanowar Elves']], { pilot: aimFirst });
  const me = g[0], op = g[1]; const rw = put(me, 'Rot Wolf'); const el = put(op, 'Llanowar Elves'); lands(me, put, 'Swamp', 3); me.pilot.mayDo = () => true;
  const h = me.you.hand.length; me.damageCreature(el, 1, rw); t.settle(); me.flush();
  check('Rot Wolf: its infect damage is a -1/-1 counter, the 1/1 Elves die, and I draw a card', el.zone === 'graveyard' && me.you.hand.length - h === 1, { z: el.zone, d: me.you.hand.length - h, sk: skipsOf(me, 'Rot Wolf') });
}
{
  // Baron Sengir: "... put a +2/+2 counter on Baron Sengir."
  const { t, g, put } = pod([['Baron Sengir', 'Murder'], ['Hill Giant']], { pilot: aimFirst });
  const me = g[0], op = g[1]; const bs = put(me, 'Baron Sengir'); const v = put(op, 'Hill Giant'); lands(me, put, 'Swamp', 3);
  me.damageCreature(v, 1, bs); castFrom(me, put, 'Murder'); t.settle(); me.flush();
  check('Baron Sengir: a creature it damaged this turn dies: +2/+2 counter (5/5 → 7/7)', me.chars(bs).power === 7 && me.chars(bs).toughness === 7, [me.chars(bs).power, me.chars(bs).toughness]);
}
for (const swamp of [true, false]) {
  // Bog Wraith: "Swampwalk (This creature can't be blocked as long as defending player controls a Swamp.)"
  const { t, g, put } = pod([['Bog Wraith'], ['Hill Giant']]);
  const me = g[0], op = g[1]; const bw = put(me, 'Bog Wraith'); const hg = put(op, 'Hill Giant'); if (swamp) put(op, 'Swamp');
  op.pilot._blocks = (h, atts) => new Map([[bw, [hg]]]);
  const l = op.you.life; attackWith(t, me, [[bw, op]]);
  check(`Bog Wraith: ${swamp ? 'the defender has a Swamp: the block is not allowed, 3 damage' : 'no Swamp: blocked by the Giant'}`, swamp ? l - op.you.life === 3 : l === op.you.life, l - op.you.life);
}
{
  // Silverwing Squadron: P/T = creatures you control; "Whenever this creature attacks, create ... 2/2 Knight tokens ... equal to the number of opponents you have."
  const { t, g, put } = pod([['Silverwing Squadron'], [], []]);
  const me = g[0]; const ss = put(me, 'Silverwing Squadron');
  attackWith(t, me, [[ss, g[1]]]);
  const k = me.bf.filter(o => o.isToken && /Knight/.test(o.def.name));
  check('Silverwing Squadron attacks with two opponents: two 2/2 Knights; it is then 3/3', k.length === 2 && me.chars(ss).power === 3, { k: k.length, p: me.chars(ss).power });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
