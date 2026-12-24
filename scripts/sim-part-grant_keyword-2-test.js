#!/usr/bin/env node
'use strict';
// Part table test, grant_keyword continued: the grants the first pass left unread (engine2/sim/read/grant_keyword.js).
// Real cards at a small table; no DB. Rows + CardIRs: scripts/fixtures/parts/grant_keyword-2.json.
//   1. flash as a permission to cast: the card's own, a permanent's, for this turn, for the next spell (Game#flashOk)
//   2. protection and "hexproof from" qualities judged against the protected permanent; a player's hexproof / shroud

const sim = require('../engine2/sim');
const { Table, protectedFrom } = require('../engine2/sim/table');
const E = require('../engine2/sim/effects');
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

// ───────────────────────────── 2. protection / hexproof-from qualities ─────────────────────────────
const prot = (o, from) => protectedFrom(o.home, o, from);
const act = (p, o, aim, k) => { const g = o.home; g.you.pool.length = 0; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1)); g.pilot.chooseOwnTargets = (gg, c) => one(c); g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c); g.pilot.chooseCreatures = (gg, c) => one(c);
  const rec = o.def.activated[k || 0]; const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); p.settle(); } g.you.pool.length = 0; return !!info; };

console.log('protection from a kind of spell, a kind of creature, or whoever controls the source');
{
  const p = pod(['Devoted Caretaker', 'Hill Giant'], ['Lightning Bolt', 'Divination', 'Craw Wurm']);
  const dc = p.put('Devoted Caretaker'), giant = p.put('Hill Giant'); const bolt = p.putOp('Lightning Bolt', 'hand'), div = p.putOp('Divination', 'hand'), wurm = p.putOp('Craw Wurm');
  const ok = act(p, dc, giant);
  check('Devoted Caretaker: protection from instant spells and from sorcery spells (an instant, a sorcery), not from a creature', ok && prot(giant, bolt) && prot(giant, div) && !prot(giant, wurm), { ok, bolt: prot(giant, bolt), div: prot(giant, div), wurm: prot(giant, wurm) });
}
{
  const p = pod(['Spare from Evil', 'Hill Giant'], ['Craw Wurm', 'Elite Vanguard', 'Lightning Bolt']);
  const giant = p.put('Hill Giant'); const wurm = p.putOp('Craw Wurm'), human = p.putOp('Elite Vanguard'), bolt = p.putOp('Lightning Bolt', 'hand');
  p.cast('Spare from Evil');
  check('Spare from Evil: protection from non-Human creatures (a Wurm), not from a Human creature, not from an instant', prot(giant, wurm) && !prot(giant, human) && !prot(giant, bolt), { wurm: prot(giant, wurm), human: prot(giant, human), bolt: prot(giant, bolt) });
}
{
  const p = pod(['Harbinger of Spring', 'Kami of Ancient Law'], ['Craw Wurm']);
  const h = p.put('Harbinger of Spring'), kami = p.put('Kami of Ancient Law'); const wurm = p.putOp('Craw Wurm');
  check('Harbinger of Spring (its own line): protection from non-Spirit creatures: a Wurm, not a Spirit', prot(h, wurm) && !prot(h, kami));
}
{
  const p = pod(['Crypsis', 'Hill Giant', 'Craw Wurm'], ['Craw Wurm', 'Lightning Bolt']);
  const giant = p.put('Hill Giant'), mine = p.put('Craw Wurm'); const wurm = p.putOp('Craw Wurm'), bolt = p.putOp('Lightning Bolt', 'hand');
  p.cast('Crypsis', giant);
  check('Crypsis: protection from creatures your opponents control: their Wurm, not your own Wurm, not their instant', prot(giant, wurm) && !prot(giant, mine) && !prot(giant, bolt), { wurm: prot(giant, wurm), mine: prot(giant, mine), bolt: prot(giant, bolt) });
}
for (const name of ['Courageous Resolve', 'Cliffside Rescuer']) {
  const p = pod([name, 'Hill Giant', 'Lightning Bolt'], ['Craw Wurm', 'Lightning Bolt']);
  const giant = p.put('Hill Giant'), myBolt = p.put('Lightning Bolt', 'hand'); const wurm = p.putOp('Craw Wurm'), bolt = p.putOp('Lightning Bolt', 'hand');
  if (name === 'Courageous Resolve') p.cast(name, giant); else act(p, p.put(name), giant);
  check(`${name}: protection from each of your opponents: their creature and their instant, not your own instant`, prot(giant, wurm) && prot(giant, bolt) && !prot(giant, myBolt), { wurm: prot(giant, wurm), bolt: prot(giant, bolt), mine: prot(giant, myBolt) });
}

console.log('protection from colours worked out from the table');
{
  const p = pod(['Earnest Fellowship', 'Hill Giant'], ['Lightning Bolt', 'Craw Wurm']);
  p.put('Earnest Fellowship'); const giant = p.put('Hill Giant'); const bolt = p.putOp('Lightning Bolt', 'hand'), wurm = p.putOp('Craw Wurm');
  check('Earnest Fellowship: each creature has protection from its colours: the red Giant from a red instant, not from a green creature; the green Wurm from green, not red', prot(giant, bolt) && !prot(giant, wurm) && prot(wurm, wurm) && !prot(wurm, bolt));
}
for (const name of ['Empty-Shrine Kannushi', 'Pledge of Loyalty']) {
  const p = pod([name, 'Elite Vanguard', 'Runeclaw Bear'], ['Lightning Bolt', 'Craw Wurm', 'Elite Vanguard']);
  const o = name === 'Pledge of Loyalty' ? p.put('Elite Vanguard') : p.put(name);
  if (name === 'Pledge of Loyalty') { const a = p.put(name); a.attachedTo = o; p.g.dirty(); p.g.flush(); }
  const bolt = p.putOp('Lightning Bolt', 'hand'), wurm = p.putOp('Craw Wurm'), white = p.putOp('Elite Vanguard');
  const before = [prot(o, white), prot(o, wurm), prot(o, bolt)];
  p.put('Runeclaw Bear');
  check(`${name}: protection from the colours of permanents you control: white only at first, green too once you control a green permanent, never red`, before.join() === 'true,false,false' && prot(o, wurm) && !prot(o, bolt), { before, wurm: prot(o, wurm), bolt: prot(o, bolt) });
}
{
  const p = pod(['Rebbec, Architect of Ascension', 'Sol Ring', 'Mind Stone'], ['Opt', 'Runeclaw Bear', 'Divination']);
  p.put('Rebbec, Architect of Ascension'); const ring = p.put('Sol Ring'); const opt = p.putOp('Opt', 'hand'), bear = p.putOp('Runeclaw Bear'), div = p.putOp('Divination', 'hand');
  const before = [prot(ring, opt), prot(ring, bear)];
  p.put('Mind Stone');
  check('Rebbec: artifacts you control have protection from each mana value among artifacts you control: 1 with Sol Ring (not 2); 2 as well once Mind Stone is out; never 3 (Rebbec is no artifact)', before.join() === 'true,false' && prot(ring, bear) && !prot(ring, div), { before, two: prot(ring, bear), three: prot(ring, div) });
}
{
  const p = pod(['Riders of Gavony', 'Elite Vanguard'], ['Hill Giant', 'Craw Wurm']);
  p.g.pilot.chooseCreatureType = () => 'Giant';
  const riders = p.put('Riders of Gavony', 'hand'); p.cast('Riders of Gavony');
  const human = p.put('Elite Vanguard'); const giant = p.putOp('Hill Giant'), wurm = p.putOp('Craw Wurm');
  check('Riders of Gavony (Giant chosen): Human creatures you control have protection from Giants, not from Wurms', riders.chosenType === 'Giant' && prot(human, giant) && !prot(human, wurm) && prot(riders, giant), { chosen: riders.chosenType, giant: prot(human, giant), wurm: prot(human, wurm) });
}
{
  const p = pod(['Éowyn, Fearless Knight'], ['Craw Wurm', 'Lightning Bolt']);
  const wurm = p.putOp('Craw Wurm'), bolt = p.putOp('Lightning Bolt', 'hand');
  p.g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; return l.includes(wurm) ? [wurm] : l.slice(0, 1); };
  const eo = p.put('Éowyn, Fearless Knight', 'hand'); p.cast('Éowyn, Fearless Knight', wurm);
  check('Éowyn, Fearless Knight exiles a green creature: legendary creatures you control gain protection from green (that creature\'s colours), not red', wurm.zone === 'exile' && prot(eo, wurm) && !prot(eo, bolt), { wurm: wurm.zone, green: prot(eo, wurm), red: prot(eo, bolt) });
}
{
  const p = pod(['Wishmonger'], ['Hill Giant', 'Lightning Bolt', 'Craw Wurm']);
  const w = p.put('Wishmonger'); const giant = p.putOp('Hill Giant'), bolt = p.putOp('Lightning Bolt', 'hand'), wurm = p.putOp('Craw Wurm');
  let asked = null; p.op.pilot.chooseColor = () => { asked = 'op'; return 'G'; }; p.g.pilot.chooseColor = () => { asked = 'me'; return 'R'; };
  act(p, w, giant);
  const got = [w, giant].find(o => (o.mods || []).some(m => m.prot));
  const who = got && got.home === p.op ? 'op' : 'me', col = who === 'op' ? wurm : bolt, other = who === 'op' ? bolt : wurm;
  check('Wishmonger: the targeted creature\'s controller chooses the colour, and the creature has protection from that colour only', !!got && asked === who && prot(got, col) && !prot(got, other), { target: got && got.def.name, asked, who });
}

console.log('hexproof from a quality (702.11d)');
const hexed = (p, x, src) => E.hexFromBlocks(p.op, x, src);
{
  const p = pod(['General Ferrous Rokiric', 'Nevinyrral, Urborg Tyrant', 'Knight of Malice'], ['Lightning Bolt', 'Sol Ring', 'Hill Giant', 'Elite Vanguard', 'Opt']);
  const gen = p.put('General Ferrous Rokiric'), nev = p.put('Nevinyrral, Urborg Tyrant'), kn = p.put('Knight of Malice');
  const bolt = p.putOp('Lightning Bolt', 'hand'), ring = p.putOp('Sol Ring'), giant = p.putOp('Hill Giant'), white = p.putOp('Elite Vanguard');
  check('General Ferrous Rokiric: hexproof from monocolored (a red instant), not from a colourless artifact', hexed(p, gen, bolt) && !hexed(p, gen, ring));
  check('Nevinyrral: hexproof from artifacts, creatures, and enchantments (an artifact, a creature), not from an instant', hexed(p, nev, ring) && hexed(p, nev, giant) && !hexed(p, nev, bolt));
  check('Knight of Malice: hexproof from white, not from red', hexed(p, kn, white) && !hexed(p, kn, bolt));
}
{
  const p = pod(['Tam, Mindful First-Year', 'Hill Giant'], ['Lightning Bolt', 'Craw Wurm']);
  const tam = p.put('Tam, Mindful First-Year'), giant = p.put('Hill Giant'); const bolt = p.putOp('Lightning Bolt', 'hand'), wurm = p.putOp('Craw Wurm');
  check('Tam: each OTHER creature you control has hexproof from each of its colours: the red Giant from red, not green; Tam herself is not covered', hexed(p, giant, bolt) && !hexed(p, giant, wurm) && !hexed(p, tam, wurm), { red: hexed(p, giant, bolt), green: hexed(p, giant, wurm), tam: hexed(p, tam, wurm) });
}
{
  const p = pod(['Veil of Summer', 'Hill Giant'], ['Opt', 'Lightning Bolt']);
  const giant = p.put('Hill Giant'); const opt = p.putOp('Opt', 'hand'), bolt = p.putOp('Lightning Bolt', 'hand');
  p.cast('Veil of Summer');
  check('Veil of Summer: you and permanents you control have hexproof from blue and from black: a blue spell can target neither, a red one can', hexed(p, giant, opt) && !hexed(p, giant, bolt) && p.g.playerHexFrom(opt) && !p.g.playerHexFrom(bolt), { perm: hexed(p, giant, opt), you: p.g.playerHexFrom(opt) });
}

console.log('a player\'s hexproof and shroud');
{
  const p = pod(['Blossoming Calm'], []);
  const before = p.g.playerHexproof(); p.cast('Blossoming Calm');
  const now = p.g.playerHexproof(); p.t.cleanup(); const afterCleanup = p.g.playerHexproof();
  check('Blossoming Calm: you have hexproof, and still after this turn\'s cleanup ("until your next turn")', !before && now && afterCleanup, { before, now, afterCleanup });
  check('…and gained 2 life', p.g.you.life === 42, p.g.you.life);
}
{
  const p = pod(['Gilded Light'], []);
  const before = p.g.playerShroud(); p.cast('Gilded Light');
  check('Gilded Light: you have shroud until end of turn (your own spells can\'t target you either)', !before && p.g.playerShroud());
}

console.log(`\ngrant_keyword (continued): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
