#!/usr/bin/env node
'use strict';
// Part table test, grant_keyword continued: the grants the first pass left unread (engine2/sim/read/grant_keyword.js).
// Real cards at a small table; no DB. Rows + CardIRs: scripts/fixtures/parts/grant_keyword-2.json.
//   1. flash as a permission to cast: the card's own, a permanent's, for this turn, for the next spell (Game#flashOk)

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/grant_keyword-2.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Island', 'Plains', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(BASICS.map(n => Object.assign({}, row(n), { qty: 8 }))) });
function pod(mine, theirs) {
  const seats = [mine, theirs || []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const g = t.games[0], op = t.games[1];
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => h.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); h.flush(); ob.sick = false; ob.tapped = false; return ob; };
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  const castBy = (h, name, aim) => { h.you.pool.length = 0; for (let i = 0; i < 10; i++) h.you.pool.push('WUBRG'); const o = h.you.hand.find(x => x.def.name === name) || putIn(h, name, 'hand');
    const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1)); h.pilot.chooseOwnTargets = (gg, c) => one(c); h.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c); h.pilot.chooseCreatures = (gg, c) => one(c); h.pilot.chooseAuraHost = () => aim || null;
    const info = h.castable(o, 'hand'); if (info) { h.cast(o, info); settle(); } h.you.pool.length = 0; return { o, info }; };
  return { t, g, op, put: (n, z) => putIn(g, n, z), putOp: (n, z) => putIn(op, n, z), settle, cast: (n, aim) => castBy(g, n, aim), castBy };
}
/** Not a time a sorcery could be cast: your own end step. */
const late = p => { p.g.phase = 'end'; };
const fl = (g, o) => g.flashOk(o.def, o);

console.log('flash for this turn (an instant\'s own words, a trigger)');
{
  const p = pod(['Borne Upon a Wind', 'Divination', 'Hill Giant']);
  const div = p.put('Divination', 'hand'), giant = p.put('Hill Giant', 'hand');
  const before = fl(p.g, div);
  p.cast('Borne Upon a Wind');
  check('Borne Upon a Wind: "You may cast spells this turn as though they had flash": a sorcery and a creature may be, and could not before', !before && fl(p.g, div) && fl(p.g, giant));
  p.g.turnKey = 'y2'; p.t.turnId = () => 'next';
  check('…and not on a later turn', !fl(p.g, div));
}
{
  const p = pod(['Cherished Hatchling', 'Raptor Hatchling', 'Hill Giant']);
  const h = p.put('Cherished Hatchling'), dino = p.put('Raptor Hatchling', 'hand'), giant = p.put('Hill Giant', 'hand');
  p.g.pilot.chooseMay = () => true;
  p.g.move(h, 'graveyard'); p.settle();
  check('Cherished Hatchling dies: Dinosaur spells may be cast this turn as though they had flash, other creature spells may not', fl(p.g, dino) && !fl(p.g, giant), { dino: fl(p.g, dino), giant: fl(p.g, giant) });
}

console.log('the next spell of a kind (used up by the spell that needs it)');
for (const [name, yes, no] of [['Quicken', 'Divination', 'Hill Giant'], ["Scout's Warning", 'Hill Giant', 'Divination'], ['Savage Summoning', 'Hill Giant', 'Divination']]) {
  const p = pod([name, 'Divination', 'Hill Giant', 'Craw Wurm']);
  const y = p.put(yes, 'hand'), n = p.put(no, 'hand');
  p.cast(name);
  check(`${name}: the next ${yes === 'Divination' ? 'sorcery' : 'creature'} spell may be cast as though it had flash; ${no} may not`, fl(p.g, y) && !fl(p.g, n), { y: fl(p.g, y), n: fl(p.g, n) });
  late(p); p.cast(yes); const gone = y.zone !== 'hand';
  const again = name === 'Quicken' ? p.put('Divination', 'hand') : p.put('Craw Wurm', 'hand');
  check(`…and once ${yes} is cast with it (in your end step), the permission is used`, gone && !fl(p.g, again), { gone, again: fl(p.g, again) });
}

console.log('the card\'s own "You may cast this spell as though it had flash" and its cleanup-step sacrifice');
{
  const p = pod(['Parapet']);
  const par = p.put('Parapet', 'hand');
  check('Parapet may be cast as though it had flash', fl(p.g, par));
  late(p); p.cast('Parapet');
  check('cast in your end step it enters…', par.zone === 'battlefield');
  p.t.cleanup();
  check('…and is sacrificed at the next cleanup step', par.zone === 'graveyard', par.zone);
}
{
  const p = pod(['Parapet']);
  const par = p.put('Parapet', 'hand'); p.cast('Parapet'); p.t.cleanup();
  check('Parapet cast in your own main phase with an empty stack stays', par.zone === 'battlefield', par.zone);
}
{
  const p = pod(['Necromancy', 'Hill Giant']);
  const giant = p.put('Hill Giant', 'graveyard'); const nec = p.put('Necromancy', 'hand');
  late(p); p.cast('Necromancy', giant);
  const back = giant.zone === 'battlefield';
  p.t.cleanup(); p.settle();
  check('Necromancy cast in your end step returns the creature, then is sacrificed at cleanup (and the creature with it)', back && nec.zone === 'graveyard' && giant.zone === 'graveyard', { back, nec: nec.zone, giant: giant.zone });
}
{
  const p = pod(['Soar', 'Hill Giant']);
  const giant = p.put('Hill Giant'); const soar = p.put('Soar', 'hand');
  late(p); p.cast('Soar', giant);
  const on = soar.zone === 'battlefield' && soar.attachedTo === giant;
  p.t.cleanup(); p.settle();
  check('Soar (an Aura) cast in your end step is attached, then sacrificed at cleanup; the creature stays', on && soar.zone === 'graveyard' && giant.zone === 'battlefield', { on, soar: soar.zone });
}

console.log('the card\'s own flash under a condition');
for (const [name, helper, where, what] of [['Colossal Rattlewurm', 'Desert', 'battlefield', 'you control a Desert'], ['Supernatural Rescue', 'Kami of Ancient Law', 'battlefield', 'you control a Spirit'], ['Dragon Grip', 'Craw Wurm', 'battlefield', 'you control a creature with power 4 or greater'],
  ['Hungering Yeti', 'Runeclaw Bear', 'battlefield', 'you control a green or blue permanent'], ['Mutual Destruction', 'The Unagi of Kyoshi Island', 'battlefield', 'you control a permanent with flash'], ["Bard's Company", 'Kami of Ancient Law', 'battlefield', null]]) {
  const p = pod([name, helper, 'Opt', 'Lightning Bolt']);
  const o = p.put(name, 'hand');
  const before = fl(p.g, o);
  if (what) { p.put(helper, where); check(`${name}: no flash alone; flash once ${what}`, !before && fl(p.g, o), { before, after: fl(p.g, o), skips: [...((p.g.skips && p.g.skips.get(name)) || [])] }); }
  else { p.put(helper, where); check(`${name}: "if you control a Human": no flash with a Spirit that is not a Human`, !before && !fl(p.g, o)); }
}
{
  const p = pod(['Swift Reckoning', 'Opt', 'Lightning Bolt']);
  const o = p.put('Swift Reckoning', 'hand'); p.put('Opt', 'graveyard');
  const one = fl(p.g, o); p.put('Lightning Bolt', 'graveyard');
  check('Swift Reckoning (spell mastery): no flash with one instant in the graveyard; flash with two', !one && fl(p.g, o));
}

console.log('a permanent\'s permission');
{
  const p = pod(['Teferi, Mage of Zhalfir', 'Hill Giant', 'Divination']);
  const giant = p.put('Hill Giant', 'hand'), div = p.put('Divination', 'hand');
  const before = fl(p.g, giant); p.put('Teferi, Mage of Zhalfir');
  check('Teferi, Mage of Zhalfir: creature cards you own have flash; a sorcery does not', !before && fl(p.g, giant) && !fl(p.g, div));
}
{
  const p = pod(['Tidal Barracuda', 'Divination'], ['Divination']);
  const mine = p.put('Divination', 'hand'), theirs = p.putOp('Divination', 'hand');
  const before = fl(p.op, theirs); p.put('Tidal Barracuda');
  check('Tidal Barracuda: any player may cast spells as though they had flash (its controller and an opponent)', !before && fl(p.g, mine) && fl(p.op, theirs));
}
{
  const p = pod(['The Blue Spirit', 'Hill Giant', 'Craw Wurm', 'Divination']);
  p.put('The Blue Spirit'); const giant = p.put('Hill Giant', 'hand'), wurm = p.put('Craw Wurm', 'hand'), div = p.put('Divination', 'hand');
  const first = fl(p.g, giant) && !fl(p.g, div);
  p.cast('Hill Giant');
  check('The Blue Spirit: the first creature spell each turn may be cast as though it had flash (not a sorcery); the second creature spell may not', first && giant.zone === 'battlefield' && !fl(p.g, wurm), { first, wurm: fl(p.g, wurm) });
}
{
  const p = pod(['Rootwater Shaman', 'Soar', 'Glorious Anthem', 'Hill Giant']);
  const soar = p.put('Soar', 'hand'), anthem = p.put('Glorious Anthem', 'hand');
  p.put('Rootwater Shaman');
  check('Rootwater Shaman: Aura spells with enchant creature may be cast as though they had flash; an enchantment that is not an Aura may not', fl(p.g, soar) && !fl(p.g, anthem));
}
{
  const o = sim.loadDeck(deckOf(['The Unagi of Kyoshi Island'])).unique.find(d => d && /Unagi/.test(d.name));
  const e = o.statics.flatMap(r => r.a.effects || []).find(x => x.op === 'grant_keyword' && /flash/i.test(x.keyword || ''));
  check('The Unagi of Kyoshi Island: its own "Flash" line is the keyword on the card, not a grant to read', o.keywords.has('flash') && (!e || (e.rd && e.rd.form === 'read_elsewhere')), e && e.rd);
}

console.log(`\ngrant_keyword (continued): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
