#!/usr/bin/env node
'use strict';
// Meren house deck: strict-gate cards, asserted sentence by sentence in the kernel.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-mr.json').cards;
let passed = 0, failed = 0;
const check = (s, ok, detail) => { if (ok) { passed++; console.log('  ✓ ' + s); } else { failed++; console.log('  ✗ ' + s + (detail === undefined ? '' : ' — ' + JSON.stringify(detail))); } };
const row = n => { const x = fx.find(c => c.name === n); if (!x) throw new Error('missing fixture: ' + n); return x; };
function pod(names) {
  const mk = ns => ({ name: 'scenario', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...ns])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest','Island','Plains','Swamp','Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
  const seats = names.map((ns, i) => ({ name: 'P' + i, deck: sim.loadDeck(mk(ns)), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(41), trace: true });
  for (const g of t.games) { g.turn = 1; g.turnSeq = 1; g.turnKey = 'y1'; g.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, n, z = 'battlefield') => { const o = ['library','hand','graveyard','command'].map(k => g.you[k].find(x => x.def.name === n)).find(Boolean); if (!o) throw new Error('not in zone: ' + n); g.move(o,z); o.sick = false; g.flush(); return o; };
  return { t, g: t.games, put };
}
const mana = (g, n = 20) => { g.you.pool = g.you.pool.concat(new Array(n).fill('WUBRGC')); };
const settle = (t, g) => { g.flush(); t.settle(); g.flush(); };
function activate(t, g, o, rec) { mana(g); if (rec.loyalty != null) { if (!g.loyaltyOptions(o).includes(rec)) throw new Error('not a loyalty option: ' + rec.a.text); g.activateLoyalty(o,rec); } else { const info = g.activatable(o, rec); if (!info) throw new Error('not activatable: ' + rec.a.text); g.activate(o, rec, info); } settle(t,g); t.run(); g.flush(); }

const names = (zone) => zone.map(o => o.def.name).sort();

console.log('Living Death');
{
  const { t, g, put } = pod([['Living Death','Hill Giant','Llanowar Elves','Sol Ring'],['Gravecrawler','Ornithopter','Elvish Mystic']]); const me = g[0], foe = g[1];
  const gyMine = put(me,'Hill Giant','graveyard'), bfMine = put(me,'Llanowar Elves'), ring = put(me,'Sol Ring');
  const gyFoe = put(foe,'Gravecrawler','graveyard'), bfFoe = put(foe,'Ornithopter'), bfFoe2 = put(foe,'Elvish Mystic');
  const spell = put(me,'Living Death','hand'); mana(me);
  me.cast(spell, me.castable(spell,'hand')); settle(t,me); t.run();
  check('each player\'s graveyard creature cards return to the battlefield under their own control', gyMine.zone==='battlefield' && me.bf.includes(gyMine) && gyFoe.zone==='battlefield' && foe.bf.includes(gyFoe), {a:gyMine.zone,b:gyFoe.zone});
  check('each player sacrificed all creatures they controlled (they stay in the graveyard)', bfMine.zone==='graveyard' && bfFoe.zone==='graveyard' && bfFoe2.zone==='graveyard', [bfMine.zone,bfFoe.zone,bfFoe2.zone]);
  check('noncreature permanents stay', ring.zone==='battlefield');
  check('Living Death itself goes to the graveyard', spell.zone==='graveyard');
}

console.log('Deathrite Shaman');
{
  const { t, g, put } = pod([['Deathrite Shaman','Lightning Bolt','Hill Giant'],['Island','Divination','Gravecrawler']]); const me = g[0], foe = g[1];
  const ds = put(me,'Deathrite Shaman'); const [land, instant, creature] = [0,1,2].map(i => ds.def.activated[i]);
  mana(me);
  check('with no card of the kind in any graveyard the ability cannot be activated (602.2b)', !me.activatable(ds, instant) && !me.activatable(ds, land));
  const isl = foe.you.library.find(o => o.def.name === 'Island'); foe.move(isl, 'graveyard');
  const div = put(foe,'Divination','graveyard'), crawler = put(foe,'Gravecrawler','graveyard'), giant = put(me,'Hill Giant','graveyard');
  me.you.pool = []; const p0 = me.you.pool.length;
  activate(t, me, ds, land);
  check('{T}: exiles target land card from a graveyard (an opponent\'s)', isl.zone === 'exile', isl.zone);
  check('… and adds one mana of any color', me.you.pool.length === p0 + 21, me.you.pool.length);
  ds.tapped = false; const f0 = foe.you.life, m0 = me.you.life;
  activate(t, me, ds, instant);
  check('{B},{T}: exiles target instant or sorcery card from a graveyard', div.zone === 'exile', div.zone);
  check('… and each opponent loses 2 life', foe.you.life === f0 - 2 && me.you.life === m0, [foe.you.life, me.you.life]);
  ds.tapped = false;
  activate(t, me, ds, creature);
  check('{G},{T}: exiles target creature card from a graveyard (the opponent\'s, not the own Hill Giant)', crawler.zone === 'exile' && giant.zone === 'graveyard', [crawler.zone, giant.zone]);
  check('… and you gain 2 life', me.you.life === m0 + 2, me.you.life);
}
{
  // the target can be in your own graveyard; it is chosen on the stack and the ability does nothing if it is gone (608.2b)
  const { t, g, put } = pod([['Deathrite Shaman','Lightning Bolt'],['Island']]); const me = g[0], foe = g[1];
  const ds = put(me,'Deathrite Shaman'); const bolt = put(me,'Lightning Bolt','graveyard'); mana(me);
  const r = ds.def.activated[1];
  check('own graveyard card is a legal target', !!me.activatable(ds, r));
  const run0 = t.run; t.run = () => {};
  me.activate(ds, r, me.activatable(ds, r)); me.flush();
  const it = t.stack[t.stack.length - 1];
  check('target chosen as the ability goes on the stack', it && [...it.ctx.picked.values()].flat().includes(bolt));
  me.move(bolt, 'exile'); me.move(bolt, 'graveyard');
  t.run = run0; const f0 = foe.you.life; t.run();
  check('target left and came back (a new object): the ability does nothing, no life loss', foe.you.life === f0 && bolt.zone === 'graveyard', [foe.you.life, bolt.zone]);
}

console.log('Plaguecrafter');
{
  const { t, g, put } = pod([['Plaguecrafter','Hill Giant','Lightning Bolt'],['Gravecrawler','Divination'],['Sol Ring','Cancel'],['Island','Reanimate']]); const [me, a, b, c] = g;
  const giant = put(me,'Hill Giant'), crawler = put(a,'Gravecrawler'), ring = put(b,'Sol Ring');
  const div = put(a,'Divination','hand'), cancel = put(b,'Cancel','hand'), bolt = put(me,'Lightning Bolt','hand');
  // seat 3 has nothing to sacrifice and an empty hand
  const pc = put(me,'Plaguecrafter','hand'); mana(me);
  me.cast(pc, me.castable(pc,'hand')); settle(t,me); t.run();
  check('each player sacrifices a creature or planeswalker of their choice', crawler.zone === 'graveyard' && (giant.zone === 'graveyard' || pc.zone === 'graveyard'), [crawler.zone, giant.zone, pc.zone]);
  check('a player who could sacrifice does not discard', div.zone === 'hand' && bolt.zone === 'hand', [div.zone, bolt.zone]);
  check('each player who can\'t discards a card', cancel.zone === 'graveyard' && ring.zone === 'battlefield', [cancel.zone, ring.zone]);
  check('a player who can\'t and has no cards in hand: nothing happens', c.you.hand.length === 0 && !c.eliminated);
}
{
  const { t, g, put } = pod([['Plaguecrafter','Lightning Bolt'],['Island','Divination']]); const [me, a] = g;
  const div = put(a,'Divination','hand'), bolt = put(me,'Lightning Bolt','hand');
  const pc = put(me,'Plaguecrafter','hand'); mana(me);
  me.cast(pc, me.castable(pc,'hand')); settle(t,me); t.run();
  check('with no other creature the controller sacrifices Plaguecrafter itself (so does not discard)', pc.zone === 'graveyard' && bolt.zone === 'hand', [pc.zone, bolt.zone]);
  check('the opponent with no creature discards', div.zone === 'graveyard', div.zone);
}

console.log('Braids, Arisen Nightmare');
const fireEnd = (t, g, obj) => { const rec = obj.def.triggers.find(r => r.a.trigger && r.a.trigger.event === 'end_step'); g.queue.push({ src: obj, rec, evt: { controller: 'you' } }); settle(t, g); t.run(); g.flush(); };
{
  const { t, g, put } = pod([['Braids, Arisen Nightmare','Llanowar Elves','Hill Giant'],['Elvish Mystic','Sol Ring'],['Sol Ring','Gravecrawler']]); const [me, a, b] = g;
  const braids = put(me,'Braids, Arisen Nightmare'), elf = put(me,'Llanowar Elves'), giant = put(me,'Hill Giant');
  const mystic = put(a,'Elvish Mystic'), ringA = put(a,'Sol Ring'), ringB = put(b,'Sol Ring');
  check('the end-step trigger is "at the beginning of your end step"', braids.def.triggers.some(r => r.a.trigger.event === 'end_step' && r.a.trigger.controller_scope === 'you'));
  me.pilot.chooseMaySacrifice = (gg, cs) => (cs.includes(elf) ? elf : null);
  a.pilot.chooseMaySacrifice = (gg, cs) => { check('opponent A is offered only permanents sharing a card type (creature): Elvish Mystic, not Sol Ring', cs.includes(mystic) && !cs.includes(ringA)); return mystic; };
  b.pilot.chooseMaySacrifice = () => { throw new Error('B has no creature: no choice'); };
  const hand0 = me.you.hand.length, la = a.you.life, lb = b.you.life;
  fireEnd(t, me, braids);
  check('you may sacrifice: the chosen Llanowar Elves is sacrificed', elf.zone === 'graveyard', elf.zone);
  check('an opponent who sacrifices a permanent sharing a type loses no life', mystic.zone === 'graveyard' && a.you.life === la, [mystic.zone, a.you.life]);
  check('an opponent who doesn\'t (here: can\'t) loses 2 life', b.you.life === lb - 2 && ringB.zone === 'battlefield', b.you.life);
  check('… and you draw one card for each such opponent (one)', me.you.hand.length === hand0 + 1, me.you.hand.length - hand0);
}
{
  const { t, g, put } = pod([['Braids, Arisen Nightmare','Sol Ring'],['Sol Ring','Elvish Mystic'],['Llanowar Elves']]); const [me, a, b] = g;
  const braids = put(me,'Braids, Arisen Nightmare'), ring = put(me,'Sol Ring'); const ringA = put(a,'Sol Ring'), elfB = put(b,'Llanowar Elves');
  me.pilot.chooseMaySacrifice = (gg, cs) => ring;
  a.pilot.chooseMaySacrifice = () => null; b.pilot.chooseMaySacrifice = () => null;
  const hand0 = me.you.hand.length, la = a.you.life, lb = b.you.life;
  fireEnd(t, me, braids);
  check('an artifact sacrificed: opponents who decline both lose 2 life and you draw two', ring.zone === 'graveyard' && ringA.zone === 'battlefield' && a.you.life === la - 2 && b.you.life === lb - 2 && me.you.hand.length === hand0 + 2, [a.you.life, b.you.life, me.you.hand.length - hand0]);
}
{
  const { t, g, put } = pod([['Braids, Arisen Nightmare','Llanowar Elves'],['Elvish Mystic']]); const [me, a] = g;
  const braids = put(me,'Braids, Arisen Nightmare'), elf = put(me,'Llanowar Elves'), m = put(a,'Elvish Mystic');
  me.pilot.chooseMaySacrifice = () => null;
  const hand0 = me.you.hand.length, la = a.you.life;
  fireEnd(t, me, braids);
  check('you may decline: nothing is sacrificed, nobody loses life, no draw', elf.zone === 'battlefield' && m.zone === 'battlefield' && a.you.life === la && me.you.hand.length === hand0);
}

console.log('Journey to Eternity // Atzal, Cave of Eternity');
{
  const { t, g, put } = pod([['Journey to Eternity','Hill Giant','Llanowar Elves'],['Hill Giant']]); const [me, a] = g;
  const giant = put(me,'Hill Giant'), theirs = put(a,'Hill Giant'); const j = put(me,'Journey to Eternity','hand'); mana(me);
  { const hosts = me.enchantHosts(j); check('Enchant creature you control: an opponent\'s creature is not a legal host', hosts.includes(giant) && !hosts.includes(theirs), hosts.map(o => o.def.name)); }
  me.cast(j, me.castable(j,'hand')); settle(t,me); t.run();
  check('it enchants your creature', j.zone === 'battlefield' && j.attachedTo === giant);
  me.destroy(giant); settle(t,me); t.run(); me.flush();
  check('when enchanted creature dies, it returns to the battlefield under your control', giant.zone === 'battlefield' && me.bf.includes(giant), giant.zone);
  check('then this card returns to the battlefield transformed (Atzal, Cave of Eternity, a land)', j.zone === 'battlefield' && j.def.name === 'Atzal, Cave of Eternity' && j.def.isLand && !j.attachedTo, [j.zone, j.def.name]);
  const elf = put(me,'Llanowar Elves','graveyard');
  { const src = me.sources().find(x => x.obj === j); check('Atzal: {T}: Add one mana of any color (one unit, any of the five colours: "any color" is not limited to the identity)', !!src && src.units.length === 1 && src.units[0] === 'WUBRG', src && src.units); }
  const ret = j.def.activated.find(r => /Return target creature card/.test(r.a.text));
  check('Atzal\'s return ability is an activated ability costing {3}{B}{G} and {T}', ret && ret.a.cost.mana === '{3}{B}{G}' && ret.a.cost.tap, ret && ret.a.cost);
  activate(t, me, j, ret);
  check('{3}{B}{G}, {T}: return target creature card from your graveyard to the battlefield', elf.zone === 'battlefield' && j.tapped, [elf.zone, j.tapped]);
}

console.log('Twilight Diviner');
{
  const { t, g, put } = pod([['Twilight Diviner','Hill Giant','Llanowar Elves','Reanimate','Living Death','Elvish Mystic','Ornithopter'],['Island']]); const [me] = g;
  const lib0 = me.you.library.length;
  const td = put(me,'Twilight Diviner','hand'); mana(me);
  const seen = []; me.pilot.keepOnTop = (gg, o) => { seen.push(o); return seen.length === 2; };
  me.cast(td, me.castable(td,'hand')); settle(t,me); t.run();
  check('when it enters, surveil 2: the top two cards are looked at; one put into the graveyard, one kept on top', seen.length === 2 && seen[0].zone === 'graveyard' && seen[1].zone === 'library' && me.you.library[0] === seen[1], seen.map(o => o.zone));
  const elf = put(me,'Llanowar Elves','hand'); mana(me);
  me.cast(elf, me.castable(elf,'hand')); settle(t,me); t.run();
  check('a creature entering from the hand: no token', !me.bf.some(o => o.isToken));
  const giant = put(me,'Hill Giant','graveyard'); const re = put(me,'Reanimate','hand'); mana(me);
  me.cast(re, me.castable(re,'hand')); settle(t,me); t.run();
  const toks = () => me.bf.filter(o => o.isToken);
  check('another creature entering from a graveyard: a token copy of it', toks().length === 1 && toks()[0].def.name === 'Hill Giant', toks().map(o => o.def.name));
  const myst = put(me,'Elvish Mystic','graveyard'); const re2 = me.you.graveyard.find(o => o.def.name === 'Reanimate');
  // a second return the same turn: this ability triggers only once each turn
  me.move(myst, 'battlefield'); settle(t,me); t.run();
  check('this ability triggers only once each turn', toks().length === 1, toks().map(o => o.def.name));
}
{
  const { t, g, put } = pod([['Twilight Diviner','Hill Giant','Ornithopter','Living Death'],['Island']]); const [me] = g;
  const td = put(me,'Twilight Diviner'); put(me,'Hill Giant','graveyard'); put(me,'Ornithopter','graveyard');
  const ld = put(me,'Living Death','hand'); mana(me);
  me.cast(ld, me.castable(ld,'hand')); settle(t,me); t.run();
  const toks = me.bf.filter(o => o.isToken);
  // Living Death sacrifices the Diviner too: it is gone when the others enter, so nothing triggers
  check('Living Death: the Diviner is sacrificed with the rest, so it sees nothing enter', td.zone === 'graveyard' && toks.length === 0, { td: td.zone, toks: toks.map(o => o.def.name) });
}
{
  const { t, g, put } = pod([['Twilight Diviner','Hill Giant','Ornithopter','Living Death'],['Island']]); const [me] = g;
  const td = put(me,'Twilight Diviner'); const a = put(me,'Hill Giant','graveyard'), b = put(me,'Ornithopter','graveyard');
  me.move(a, 'battlefield'); me.move(b, 'battlefield'); settle(t,me); t.run();
  const toks = me.bf.filter(o => o.isToken);
  check('one or more creatures enter from a graveyard together: one token, a copy of one of them', toks.length === 1 && ['Hill Giant','Ornithopter'].includes(toks[0].def.name), toks.map(o => o.def.name));
}
{
  // "…or were CAST from a graveyard": a creature spell cast from the graveyard enters from the stack, not the graveyard
  const { t, g, put } = pod([['Twilight Diviner','Hill Giant','Ornithopter'],['Island']]); const [me] = g;
  put(me,'Twilight Diviner'); const hg = put(me,'Hill Giant','graveyard'); mana(me);
  const info = me.castable(hg,'free');
  if (info) { me.cast(hg, info); settle(t,me); t.run(); }
  const toks = me.bf.filter(o => o.isToken);
  check('a creature CAST from the graveyard (it enters from the stack): one token, a copy of it', !!info && hg.zone === 'battlefield' && hg.castFrom === 'graveyard' && toks.length === 1 && toks[0].def.name === 'Hill Giant', { info: !!info, z: hg.zone, from: hg.castFrom, toks: toks.map(o => o.def.name) });
}
{
  const { t, g, put } = pod([['Twilight Diviner','Hill Giant','Ornithopter'],['Island']]); const [me] = g;
  put(me,'Twilight Diviner'); const hg = put(me,'Hill Giant','hand'); mana(me);
  me.cast(hg, me.castable(hg,'hand')); settle(t,me); t.run();
  check('…cast from the hand: no token', hg.zone === 'battlefield' && !me.bf.some(o => o.isToken), me.bf.filter(o => o.isToken).map(o => o.def.name));
}

console.log('Meren of Clan Nel Toth');
const merenEnd = (t, g, m) => { const rec = m.def.triggers.find(r => r.a.trigger.event === 'end_step'); g.queue.push({ src: m, rec, evt: { controller: 'you' } }); settle(t, g); t.run(); g.flush(); };
{
  const { t, g, put } = pod([['Meren of Clan Nel Toth','Hill Giant','Llanowar Elves','Elvish Mystic'],['Gravecrawler']]); const [me, a] = g;
  const m = put(me,'Meren of Clan Nel Toth'), elf = put(me,'Llanowar Elves'), theirs = put(a,'Gravecrawler');
  me.destroy(elf); settle(t,me); t.run();
  check('whenever another creature you control dies, you get an experience counter', (me.you.pcounters || {}).experience === 1, me.you.pcounters);
  a.destroy(theirs); settle(t,me); t.run();
  check('an opponent\'s creature dying gives none', (me.you.pcounters || {}).experience === 1, me.you.pcounters);
  const giant = put(me,'Hill Giant','graveyard');
  let offered = null; me.isHuman = true; me.pilot.chooseCards = (gg, cs) => { offered = cs.slice(); return cs.includes(giant) ? [giant] : cs.slice(0, 1); };
  merenEnd(t, me, m);
  check('the person is offered every creature card in their graveyard (Hill Giant and Llanowar Elves), not only ones that would return', !!offered && offered.includes(giant) && offered.includes(elf), offered && offered.map(o => o.def.name));
  check('end step: target creature card with mana value greater than your experience counters (Hill Giant, 4 > 1) goes to your hand', giant.zone === 'hand', giant.zone);
  me.isHuman = false; me.pilot.chooseCards = (gg, cs) => { offered = cs.slice(); return cs.slice(0, 1); };
  merenEnd(t, me, m);
  check('the AI prefers a card that would return to the battlefield', offered.length === 1 && offered[0] === elf, offered.map(o => o.def.name));
  check('mana value less than or equal to your experience counters (Llanowar Elves, 1 ≤ 1): returned to the battlefield', elf.zone === 'battlefield', elf.zone);
}
{
  // the card is a target, chosen as the trigger goes on the stack; gone by resolution (a new object): nothing happens
  const { t, g, put } = pod([['Meren of Clan Nel Toth','Hill Giant','Llanowar Elves'],['Island']]); const [me] = g;
  const m = put(me,'Meren of Clan Nel Toth'), giant = put(me,'Hill Giant','graveyard'), elf = put(me,'Llanowar Elves','graveyard');
  me.you.pcounters = { experience: 0 };
  me.pilot.chooseCards = (gg, cs) => cs.includes(giant) ? [giant] : cs.slice(0, 1);
  const rec = m.def.triggers.find(r => r.a.trigger.event === 'end_step');
  me.queue.push({ src: m, rec, evt: { controller: 'you' } }); t.collect();
  const it = t.stack[t.stack.length - 1];
  check('target chosen as the trigger goes on the stack (Hill Giant)', !!it && [...(it.ctx.picked || new Map()).values()].flat().includes(giant), it && it.label);
  me.move(giant, 'exile'); me.move(giant, 'graveyard');
  t.run(); me.flush();
  check('the target left the graveyard and came back: neither half happens (not to hand, Llanowar Elves untouched)', giant.zone === 'graveyard' && elf.zone === 'graveyard', [giant.zone, elf.zone]);
}

console.log('Scry and surveil: the order of the cards (701.22a, 701.25a)');
{
  const E = require('../engine2/sim/effects');
  const OPS = E.OPS || E;
  const { t, g, put } = pod([['Hill Giant','Llanowar Elves','Ornithopter','Sol Ring','Elvish Mystic'],['Island']]); const [me] = g;
  const lib = me.you.library; const names = ['Hill Giant','Llanowar Elves','Ornithopter','Sol Ring','Elvish Mystic'];
  const want = names.map(n => lib.find(o => o.def.name === n)); for (const o of want) lib.splice(lib.indexOf(o), 1); lib.unshift(...want);
  const [giant, elf, orn, ring] = want;
  let seen = null;
  me.pilot.chooseScry = (gg, cards, away) => { seen = cards.slice(); return { top: [ring, giant], away: [orn, elf] }; };
  OPS.scry(me, { op: 'scry', n: { kind: 'fixed', value: 4 }, target: { who: 'you' } }, { src: null });
  check('scry 4: the top four are looked at', seen && seen.length === 4 && seen.every(o => want.slice(0, 4).includes(o)));
  check('the kept cards go back on top in the chosen order (Sol Ring, then Hill Giant), then the next card of the library', lib[0] === ring && lib[1] === giant && lib[2] === want[4], lib.slice(0, 3).map(o => o.def.name));
  check('the others go to the bottom in the chosen order (Ornithopter first, so Llanowar Elves is the bottom card)', lib[lib.length - 1] === elf && lib[lib.length - 2] === orn, lib.slice(-2).map(o => o.def.name));
  me.pilot.chooseScry = (gg, cards, away) => ({ top: [cards[1]], away: [cards[0]] });
  const a = lib[0], b = lib[1];
  OPS.surveil(me, { op: 'surveil', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }, { src: null });
  check('surveil 2: one into the graveyard, the other back on top', a.zone === 'graveyard' && lib[0] === b, [a.zone, lib[0].def.name]);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);   // (a failed check used to print and exit 0)
