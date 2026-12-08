#!/usr/bin/env node
'use strict';
// engine2/sim: damage as trigger events (task EV1, engine2/sim/damage-events.js). "Whenever ~ deals damage", "is dealt
// damage", "a source you control deals damage", combat and noncombat, one event per damage event as the rules batch it
// (Boros Reckoner / Spirit Link / Phyrexian Obliterator rulings), "that much", prevented damage dealing nothing.
// Real rows and CardIRs from scripts/fixtures (playtest-cards-ev1.json first).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-ev1.json'), require('./fixtures/playtest-cards-f1.json'), require('./fixtures/playtest-cards-c.json'), require('./fixtures/playtest-cards.json')];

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

const aimAt = (g, want) => { g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; const w = l.filter(x => x === want || (x && x.game === want)); return (w.length ? w : l).slice(0, n); }; g.pilot.chooseOwnTargets = (gg, c, n) => { const w = (c || []).filter(x => x === want); return (w.length ? w : c).slice(0, n || 1); };
  g.pilot.chooseAnyTarget = (gg) => (want && want.you ? (want === gg ? { self: true } : { opp: gg.opps.find(p => p.game === want) }) : { obj: want }); };
const resolves = (o, rec) => Object.entries(o.used || {}).filter(([k]) => k.startsWith('r' + rec.idx + ':')).reduce((n, [, v]) => n + v, 0);
const trig = (o, ev) => o.def.triggers.find(r => r.a.trigger && r.a.trigger.event === ev);
const handN = g => g.you.hand.length;

console.log('"is dealt damage": noncombat (a spell) and combat; prevented damage sets off nothing');
{
  // Body of Knowledge: "Whenever this creature is dealt damage, draw that many cards."
  const { t, g, put } = pod([['Body of Knowledge', 'Island x5'], ['Lightning Bolt']]);
  const me = g[0], op = g[1];
  for (let i = 0; i < 5; i++) put(me, 'Island', 'hand');
  const body = put(me, 'Body of Knowledge');
  lands(op, put, 'Mountain', 1); aimAt(op, body);
  const h0 = handN(me);
  castFrom(op, put, 'Lightning Bolt'); t.settle(); me.flush();
  check('Body of Knowledge: Lightning Bolt deals 3 to it: its controller draws 3', handN(me) === h0 + 3 && body.zone === 'battlefield', { h0, h: handN(me), z: body.zone, sk: skipsOf(me, 'Body of Knowledge') });
}
{
  const { t, g, put } = pod([['Body of Knowledge', 'Crystal Barricade', 'Island x5'], ['Lightning Bolt']]);
  const me = g[0], op = g[1];
  for (let i = 0; i < 5; i++) put(me, 'Island', 'hand');
  const body = put(me, 'Body of Knowledge'); put(me, 'Crystal Barricade');
  lands(op, put, 'Mountain', 1); aimAt(op, body);
  const h0 = handN(me);
  castFrom(op, put, 'Lightning Bolt'); t.settle(); me.flush();
  check('Body of Knowledge: the Bolt is prevented (Crystal Barricade): no damage, no draw', handN(me) === h0 && (body.damage || 0) === 0, { h0, h: handN(me) });
}
{
  // Sonic the Hedgehog: "Whenever a creature you control with flash or haste is dealt damage, create a tapped Treasure token."
  const { t, g, put } = pod([['Sonic the Hedgehog', 'Raging Goblin', 'Hill Giant'], ['Shock x2']]);
  const me = g[0], op = g[1];
  put(me, 'Sonic the Hedgehog'); const rg = put(me, 'Raging Goblin'), hg = put(me, 'Hill Giant');
  lands(op, put, 'Mountain', 2);
  const treasures = () => me.bf.filter(o => o.isToken && /treasure/i.test(o.def.name));
  aimAt(op, hg); castFrom(op, put, 'Shock'); t.settle(); me.flush();
  check('Sonic: Shock on Hill Giant (no flash or haste): no Treasure', treasures().length === 0, treasures().length);
  aimAt(op, rg); castFrom(op, put, 'Shock'); t.settle(); me.flush();
  check('Sonic: Shock on Raging Goblin (haste): one tapped Treasure', treasures().length === 1 && treasures()[0].tapped, treasures().map(o => o.tapped));
}
{
  // Cryoshatter: "When enchanted creature becomes tapped or is dealt damage, destroy it." on an opponent's Hill Giant.
  const { t, g, put } = pod([['Cryoshatter', 'Shock'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const hg = put(op, 'Hill Giant');
  const cs = put(me, 'Cryoshatter', 'battlefield', { attachTo: hg });
  check('Cryoshatter: Hill Giant gets -5/-0', op.chars(hg).power === -2, op.chars(hg).power);
  lands(me, put, 'Mountain', 1); aimAt(me, hg);
  castFrom(me, put, 'Shock'); t.settle(); me.flush(); t.settle();
  check('Cryoshatter: Shock deals 2 to the 3-toughness Giant: it is destroyed by the trigger', hg.zone === 'graveyard' && cs.zone === 'graveyard', { hg: hg.zone, cs: cs.zone });
}
{
  // Boros Reckoner blocked by two creatures: dealt damage by both at once, one trigger, "that much" = 4 (the ruling).
  const { t, g, put } = pod([['Boros Reckoner'], ['Hill Giant', 'Raging Goblin']]);
  const me = g[0], op = g[1];
  const br = put(me, 'Boros Reckoner'); const hg = put(op, 'Hill Giant'), rg = put(op, 'Raging Goblin');
  op.pilot._blocks = (dg, atts) => new Map([[br, [hg, rg]]]);
  aimAt(me, op);
  const l0 = op.you.life;
  attackWith(t, me, [[br, op]]);
  check('Boros Reckoner: double-blocked, dealt 3 + 1 at once: one trigger, 4 damage to the opponent', resolves(br, trig(br, 'dealt_damage')) === 1 && op.you.life === l0 - 4, { n: resolves(br, trig(br, 'dealt_damage')), life: l0 - op.you.life });
}

{
  // Cryoshatter cast for real on an opponent's creature: attached (not "pacified"), -5/-0 reaches across, and its
  // "becomes tapped" half fires when that creature attacks.
  const { t, g, put } = pod([['Cryoshatter'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const hg = put(op, 'Hill Giant'); lands(me, put, 'Island', 2);
  me.pilot.chooseAuraHost = () => hg;
  const { o: cs } = castFrom(me, put, 'Cryoshatter'); t.settle();
  check('Cryoshatter cast on the opponent\'s Hill Giant: attached, the Giant is -2/3', cs.attachedTo === hg && op.chars(hg).power === -2 && !hg.pacified, { a: cs.attachedTo && cs.attachedTo.def.name, p: op.chars(hg).power });
  attackWith(t, op, [[hg, me]]); t.settle(); op.flush(); me.flush(); t.settle();
  check('Cryoshatter: the Giant attacks (becomes tapped): destroyed, the Aura goes too', hg.zone === 'graveyard' && cs.zone === 'graveyard', { hg: hg.zone, cs: cs.zone });
}

console.log('"a creature you control is dealt damage" (She-Hulk), "do this only once each turn"');
{
  // The Sensational She-Hulk: "Whenever a creature you control is dealt damage, you may have The Sensational She-Hulk deal
  // that much damage to any target. Do this only once each turn."
  const { t, g, put } = pod([['Jennifer Walters // The Sensational She-Hulk', 'Hill Giant'], ['Shock x2', 'Raging Goblin']]);
  const me = g[0], op = g[1];
  const jw = put(me, 'Jennifer Walters // The Sensational She-Hulk'); me.transform(jw);
  const hg = put(me, 'Hill Giant'); const rg = put(op, 'Raging Goblin');
  check('She-Hulk: the back face is up', /she-hulk/i.test(jw.def.name), jw.def.name);
  lands(op, put, 'Mountain', 2); aimAt(op, hg); aimAt(me, op);
  t.active = op;                 // "Your opponents can't cast spells during your turn": the opponent's turn
  const l0 = op.you.life;
  castFrom(op, put, 'Shock'); t.settle(); me.flush(); t.settle();
  check('She-Hulk: Shock deals 2 to Hill Giant: She-Hulk deals 2 to the opponent', op.you.life === l0 - 2, l0 - op.you.life);
  castFrom(op, put, 'Shock'); t.settle(); me.flush(); t.settle();
  check('She-Hulk: a second Shock the same turn: not again (only once each turn)', op.you.life === l0 - 2 && hg.zone === 'graveyard', { lost: l0 - op.you.life, hg: hg.zone });
}

console.log('"one or more opponents are dealt noncombat damage" (Master of Barbs), "an opponent is dealt noncombat damage" (Chandra\'s Spitfire)');
{
  const { t, g, put } = pod([['Master of Barbs', "Chandra's Spitfire", 'Sizzle', 'Hill Giant'], [], []]);
  const me = g[0], o1 = g[1], o2 = g[2];
  const mb = put(me, 'Master of Barbs'), cs = put(me, "Chandra's Spitfire"), hg = put(me, 'Hill Giant');
  const p0 = me.chars(hg).power, s0 = me.chars(cs).power;
  lands(me, put, 'Mountain', 3);
  castFrom(me, put, 'Sizzle'); t.settle(); me.flush();
  check('Sizzle hits both opponents: 3 damage each', o1.you.life === 37 && o2.you.life === 37, [o1.you.life, o2.you.life]);
  check('Master of Barbs: one or more opponents dealt noncombat damage: one trigger, creatures +1/+0', me.chars(hg).power === p0 + 1, me.chars(hg).power - p0);
  check("Chandra's Spitfire: each opponent dealt noncombat damage: two triggers, +6/+0 (and +1 from Master of Barbs)", me.chars(cs).power === s0 + 7, me.chars(cs).power - s0);
}
{
  const { t, g, put } = pod([['Master of Barbs', "Chandra's Spitfire", 'Hill Giant'], []]);
  const me = g[0], op = g[1];
  const mb = put(me, 'Master of Barbs'), cs = put(me, "Chandra's Spitfire"), hg = put(me, 'Hill Giant');
  const p0 = me.chars(mb).power, s0 = me.chars(cs).power;
  attackWith(t, me, [[hg, op]]);
  check('Combat damage to an opponent: Master of Barbs and Chandra\'s Spitfire do not trigger (noncombat only)', op.you.life === 37 && me.chars(mb).power === p0 && me.chars(cs).power === s0, { life: op.you.life, mb: me.chars(mb).power - p0, cs: me.chars(cs).power - s0 });
}

console.log('"deals damage to a player": noncombat too (Niv-Mizzet, Dracogenius); a creature is not a player');
{
  const { t, g, put } = pod([['Niv-Mizzet, Dracogenius'], ['Raging Goblin']]);
  const me = g[0], op = g[1];
  const nm = put(me, 'Niv-Mizzet, Dracogenius'); const rg = put(op, 'Raging Goblin');
  lands(me, put, 'Island', 2); lands(me, put, 'Mountain', 2);
  const rec = nm.def.activated[0];
  const h0 = handN(me);
  aimAt(me, rg); me.activate(nm, rec, me.activatable(nm, rec)); t.settle(); me.flush();
  check('Niv-Mizzet: 1 damage to a creature: no card', rg.zone === 'graveyard' && handN(me) === h0, { rg: rg.zone, d: handN(me) - h0 });
  aimAt(me, op); me.activate(nm, rec, me.activatable(nm, rec)); t.settle(); me.flush();
  check('Niv-Mizzet: 1 damage to the opponent (an ability, not combat): may draw a card', op.you.life === 39 && handN(me) === h0 + 1, { life: op.you.life, d: handN(me) - h0 });
}

console.log('"enchanted creature deals damage" (Spirit Link): once for damage dealt to two blockers at once, that much');
{
  const { t, g, put } = pod([['Spirit Link', 'Hill Giant'], ['Raging Goblin x2']]);
  const me = g[0], op = g[1];
  const hg = put(me, 'Hill Giant'); const sl = put(me, 'Spirit Link', 'battlefield', { attachTo: hg });
  const [b1, b2] = op.you.library.filter(o => o.def.name === 'Raging Goblin').slice(0, 2).map(o => (op.move(o, 'battlefield'), o.sick = false, o));
  op.pilot._blocks = () => new Map([[hg, [b1, b2]]]);
  me.you.life = 30; const l0 = me.you.life;
  attackWith(t, me, [[hg, op]]);
  check('Spirit Link: Hill Giant deals 3 to two blockers at once: one trigger, 3 life', resolves(sl, trig(sl, 'deals_damage')) === 1 && me.you.life === l0 + 3 && b1.zone === 'graveyard' && b2.zone === 'graveyard', { n: resolves(sl, trig(sl, 'deals_damage')), gain: me.you.life - l0 });
}

console.log('"a source deals damage to this creature" (Phyrexian Obliterator): once per source; "that source\'s controller"');
{
  const { t, g, put } = pod([['Phyrexian Obliterator'], ['Raging Goblin x2', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const po = put(me, 'Phyrexian Obliterator');
  const [b1, b2] = op.you.library.filter(o => o.def.name === 'Raging Goblin').slice(0, 2).map(o => (op.move(o, 'battlefield'), o.sick = false, o));
  put(op, 'Hill Giant'); lands(op, put, 'Forest', 3);
  const others = () => op.bf.filter(o => o !== b1 && o !== b2).length;
  const k0 = others();
  op.pilot._blocks = () => new Map([[po, [b1, b2]]]);
  attackWith(t, me, [[po, op]]); t.settle(); me.flush(); op.flush(); t.settle();
  check('Phyrexian Obliterator blocked by two 1/1s: two triggers (one per source), the opponent sacrifices 1 + 1 more permanents', resolves(po, trig(po, 'dealt_damage')) === 2 && others() === k0 - 2, { n: resolves(po, trig(po, 'dealt_damage')), sac: k0 - others() });
}


console.log('"by a single source", "a source you control … to an opponent", "for the first time each turn"');
{
  // Pain Magnification: "Whenever an opponent is dealt 3 or more damage by a single source, that player discards a card."
  // Niv-Mizzet, Visionary: "Whenever a source you control deals noncombat damage to an opponent, you draw that many cards."
  const { t, g, put } = pod([['Pain Magnification', 'Niv-Mizzet, Visionary', 'Sizzle', 'Shock'], ['Hill Giant x3'], ['Hill Giant x3']]);
  const me = g[0], o1 = g[1], o2 = g[2];
  put(me, 'Pain Magnification'); put(me, 'Niv-Mizzet, Visionary');
  for (const o of [o1, o2]) for (let i = 0; i < 3; i++) put(o, 'Hill Giant', 'hand');
  lands(me, put, 'Mountain', 4); const sz = put(me, 'Sizzle', 'hand');
  const h0 = handN(me);
  aimAt(me, o1); castFrom(me, put, 'Shock'); t.settle(); me.flush(); t.settle();
  check('Shock (2) at an opponent: no discard (fewer than 3); Niv-Mizzet draws 2', o1.you.hand.length === 3 && handN(me) === h0 + 2, { o1: o1.you.hand.length, d: handN(me) - h0 });
  me.cast(sz, me.castable(sz, 'hand')); me.flush(); t.settle(); me.flush(); o1.flush(); o2.flush(); t.settle();
  check('Sizzle (3 to each opponent): each of them discards a card; Niv-Mizzet draws 3 for each (6)', o1.you.hand.length === 2 && o2.you.hand.length === 2 && handN(me) === h0 - 1 + 2 + 6, { o1: o1.you.hand.length, o2: o2.you.hand.length, d: handN(me) - h0 });
}
{
  // Hercules: "Whenever Hercules is dealt damage for the first time each turn, put that many +1/+1 counters on him."
  const { t, g, put } = pod([['Hercules, Olympian Hero'], ['Shock x2']]);
  const me = g[0], op = g[1];
  const hc = put(me, 'Hercules, Olympian Hero'); lands(op, put, 'Mountain', 2); aimAt(op, hc);
  castFrom(op, put, 'Shock'); t.settle(); me.flush();
  castFrom(op, put, 'Shock'); t.settle(); me.flush();
  check('Hercules: two Shocks in a turn: 2 counters from the first only', plus(hc) === 2 && hc.zone === 'battlefield', { c: plus(hc), z: hc.zone });
}
{
  // Death Pits of Rath: "Whenever a creature is dealt damage, destroy it." Pyroclasm-like damage to each creature: all of them.
  const { t, g, put } = pod([['Death Pits of Rath', 'Shock'], ['Phyrexian Obliterator']]);
  const me = g[0], op = g[1];
  put(me, 'Death Pits of Rath'); const po = put(op, 'Phyrexian Obliterator');
  lands(me, put, 'Mountain', 1); aimAt(me, po);
  castFrom(me, put, 'Shock'); t.settle(); me.flush(); op.flush(); t.settle(); me.flush(); op.flush(); t.settle();
  check('Death Pits of Rath: Shock deals 2 to a 5/5 (Phyrexian Obliterator): destroyed', po.zone === 'graveyard', { po: po.zone });
}


console.log('"whenever you tap … for mana" that adds no mana: an ordinary trigger on the stack (605.1b)');
{
  // Forbidden Orchard: "Whenever you tap this land for mana, target opponent creates a 1/1 colorless Spirit creature token."
  const { t, g, put } = pod([['Forbidden Orchard', 'Llanowar Elves'], [], []]);
  const me = g[0], o1 = g[1], o2 = g[2];
  put(me, 'Forbidden Orchard');
  const spirits = h => h.bf.filter(o => o.isToken && /spirit/i.test(o.def.name)).length;
  castFrom(me, put, 'Llanowar Elves'); t.settle(); me.flush(); t.settle();
  check('Forbidden Orchard tapped to pay for Llanowar Elves: one opponent gets one 1/1 Spirit, nobody else', spirits(o1) + spirits(o2) === 1 && spirits(me) === 0, [spirits(me), spirits(o1), spirits(o2)]);
}
{
  // Manabarbs: "Whenever a player taps a land for mana, this enchantment deals 1 damage to that player." (not a target)
  // Price of Glory: "Whenever a player taps a land for mana, if it's not that player's turn, destroy that land."
  const { t, g, put } = pod([['Manabarbs', 'Price of Glory'], ['Shock x2']]);
  const me = g[0], op = g[1];
  put(me, 'Manabarbs'); put(me, 'Price of Glory');
  const m1 = put(op, 'Mountain'); aimAt(op, op.opps.find(p => p.game === me) && me);
  const l0 = op.you.life, m0 = me.you.life;
  t.active = op; castFrom(op, put, 'Shock'); t.settle(); me.flush(); op.flush(); t.settle();
  check("Manabarbs: the opponent taps a Mountain on their turn: 1 damage to them (not to me); Price of Glory: it's their turn, the land stays", op.you.life === l0 - 1 && me.you.life === m0 - 2 && m1.zone === 'battlefield', { op: l0 - op.you.life, me: m0 - me.you.life, m1: m1.zone });
  m1.tapped = false;
  t.active = me; castFrom(op, put, 'Shock'); t.settle(); me.flush(); op.flush(); t.settle();
  check("…the same on my turn: 1 more damage to them, and Price of Glory destroys the Mountain", op.you.life === l0 - 2 && m1.zone === 'graveyard', { op: l0 - op.you.life, m1: m1.zone });
}
{
  // Zhur-Taa Druid: "Whenever you tap this creature for mana, it deals 1 damage to each opponent." Savage Firecat: "Whenever
  // you tap a land for mana, remove a +1/+1 counter from this creature."
  const { t, g, put } = pod([['Zhur-Taa Druid', 'Savage Firecat'], [], []]);
  const me = g[0];
  put(me, 'Zhur-Taa Druid'); const sf = put(me, 'Savage Firecat'); sf.counters = { '+1/+1': 3 }; me.dirty();
  const zd = me.bf.find(o => o.def.name === 'Zhur-Taa Druid'); const mt = put(me, 'Mountain');
  const gs = put(me, 'Grizzly Bears', 'hand'); const info = me.castable(gs, 'hand');
  if (info) { me.cast(gs, info); me.flush(); t.settle(); me.flush(); t.settle(); }
  check('…casting a {1}{G} spell with the Druid and a Mountain: 1 damage to each opponent; Firecat loses one counter (the Mountain)', !!info && zd.tapped && g[2].you.life === 39 && (sf.counters['+1/+1'] || 0) === 2, { info: !!info, zt: zd.tapped, l2: g[2].you.life, c: sf.counters });
}


console.log('"becomes untapped": the untap step, an untap effect; every seat hears it');
{
  // Mesmeric Orb: "Whenever a permanent becomes untapped, that permanent's controller mills a card."
  const { t, g, put } = pod([['Mesmeric Orb', 'Pheres-Band Tromper'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  put(me, 'Mesmeric Orb'); const pt = put(me, 'Pheres-Band Tromper'); const hg = put(op, 'Hill Giant');
  const lm = [put(me, 'Forest'), put(me, 'Forest')]; const lo = put(op, 'Island');
  for (const o of [pt, hg, lo].concat(lm)) o.tapped = true; me.dirty(); op.dirty();
  const g0 = me.you.graveyard.length, og0 = op.you.graveyard.length;
  t.active = me; me.yourTurn(); me.flush(); t.settle(); me.flush(); op.flush();
  check('Mesmeric Orb: my untap step untaps three of mine: I mill three; the opponent\'s tapped permanents stay tapped, they mill none', me.you.graveyard.length - g0 === 3 && op.you.graveyard.length === og0 && hg.tapped, { me: me.you.graveyard.length - g0, op: op.you.graveyard.length - og0 });
  check('Pheres-Band Tromper (inspired): it untapped: a +1/+1 counter', plus(pt) === 1, plus(pt));
  t.active = op; op.yourTurn(); op.flush(); t.settle(); me.flush(); op.flush();
  check("Mesmeric Orb: the opponent's untap step untaps two of theirs: they mill two (my Orb's trigger, their cards)", op.you.graveyard.length - og0 === 2 && me.you.graveyard.length - g0 === 3, { op: op.you.graveyard.length - og0, me: me.you.graveyard.length - g0 });
}
{
  // Wake Thrasher: "Whenever a permanent you control becomes untapped, this creature gets +1/+1 until end of turn." An untap
  // effect (Intruder Alarm's "untap all creatures"? — here a plain untap op) counts; an opponent's permanent does not.
  const { t, g, put } = pod([['Wake Thrasher', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const wt = put(me, 'Wake Thrasher'), mine = put(me, 'Hill Giant'), theirs = put(op, 'Hill Giant');
  mine.tapped = true; theirs.tapped = true;
  const p0 = me.chars(wt).power;
  const E = require('../engine2/sim/effects');
  E.run(me, [{ op: 'untap', target: { who: 'any', object: { types: ['creature'], all: true } }, text: 'Untap all creatures.' }], { src: wt, spell: true }); me.flush(); t.settle(); me.flush();
  check('Wake Thrasher: "untap all creatures" untaps my Giant and theirs: +1/+1 once (only mine counts)', !mine.tapped && !theirs.tapped && me.chars(wt).power === p0 + 1, { m: mine.tapped, th: theirs.tapped, d: me.chars(wt).power - p0 });
}


console.log('join forces (Minds Aglow): each player may pay any amount of mana, starting with the caster');
{
  const { t, g, put } = pod([['Minds Aglow'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0], o1 = g[1], o2 = g[2];
  lands(me, put, 'Island', 5); lands(o1, put, 'Forest', 2); lands(o2, put, 'Forest', 3);
  o1.pilot.chooseJoinForces = (h, src, max) => max;            // the first opponent joins in with both its lands
  const h = [me, o1, o2].map(handN);
  const { info } = castFrom(me, put, 'Minds Aglow'); t.settle(); me.flush();
  const d = [me, o1, o2].map((x, i) => handN(x) - h[i]);
  check('Minds Aglow: I pay my other 4, the first opponent pays 2, the second none: every player draws 6', !!info && d[0] === 6 - 0 && d[1] === 6 && d[2] === 6 && o1.bf.filter(o => o.def.isLand && o.tapped).length === 2 && !skipsOf(me, 'Minds Aglow').length, { d, sk: skipsOf(me, 'Minds Aglow') });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
