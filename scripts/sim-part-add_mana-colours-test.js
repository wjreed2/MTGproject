#!/usr/bin/env node
'use strict';
// Part table test: add_mana, the COLOURS slice (engine2/sim/read/add_mana.js). Real cards, played at a small table in a
// mono-green deck (commander Grizzly Bears), asserting what each one's words say about which colours its mana can be:
//   any colour        → pays an off-identity cost (Birds of Paradise, City of Brass, a Treasure …)
//   commander identity→ does not (Command Tower, Arcane Signet …)
//   any ONE colour    → all its mana is one colour (Gilded Lotus, Lotus Field, Coveted Jewel …)
// No DB; rows + CardIRs: scripts/fixtures/parts/add_mana-colours.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RM = require('../engine2/sim/read/add_mana');
const fx = require('./fixtures/parts/add_mana-colours.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat([Object.assign({}, row('Forest'), { qty: 30 })]) });
function pod(names, pilot) {
  const seats = [names, []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), i === 0 ? pilot || {} : {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); g.flush(); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], put: (n, z) => put(t.games[0], n, z) };
}
const settle = (t) => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const unitsOf = (g, o) => g.sources().filter(s => s.obj === o).map(s => s.units.join(','));
// (a counterspell needs a spell to aim at to be cast at all, 601.2c: a stand-in spell sits on the stack while its cost is checked)
const can = (g, o) => { const T = g.table, aim = T && { kind: 'spell', g, obj: { def: o.def, zone: 'stack' }, ctx: {} }; if (aim) T.stack.push(aim); try { return !!g.castable(o, 'hand'); } finally { if (aim) T.stack.splice(T.stack.indexOf(aim), 1); } };
const SPELLS = ['Opt', 'Lightning Bolt', 'Counterspell', 'Esper Charm', 'Cancel'];

console.log('reader: the kind of colours, from the words');
{
  const kinds = {};
  for (const c of fx) { const d = sim.loadDeck({ name: 'x', commander: c.name, cards: [c] }); void d; }
  const kindsOf = name => { const out = []; for (const f of row(name).ir.faces || []) for (const a of f.abilities || []) { const walk = l => { for (const e of l || []) { if (e && e.op === 'add_mana') out.push(RM.colours(e.mana, e.text || a.text) + (/\bany one colou?r\b/.test(String(e.mana + ' ' + (e.text || a.text)).toLowerCase()) ? '+one' : '')); for (const k of ['sub', 'then', 'else']) if (e && Array.isArray(e[k])) walk(e[k]); } }; walk(a.effects); } return [...new Set(out)].join(' '); };
  const want = {
    'Birds of Paradise': 'any', 'City of Brass': 'any', 'Mana Confluence': 'any', 'Lotus Petal': 'any', 'Lotus Cobra': 'any', 'Chromatic Sphere': 'any', 'Deathrite Shaman': 'any',
    'Fertile Ground': 'any', 'Cryptolith Rite': 'any', 'Enduring Vitality': 'any', 'Chromatic Lantern': 'any', 'Manamorphose': 'any',
    'Command Tower': 'identity', 'Arcane Signet': 'identity', "Commander's Sphere": 'identity', 'Path of Ancestry': 'identity',
    'Gilded Lotus': 'any+one', 'Lotus Field': 'any+one', 'Coveted Jewel': 'any+one', "Lion's Eye Diamond": 'any+one', 'New Horizons': 'any+one', 'Sanctum of Fruitful Harvest': 'any+one', 'Carpet of Flowers': 'any+one',
    'Exotic Orchard': 'could_produce', 'Forest': 'fixed', 'Llanowar Elves': 'fixed', 'Dark Ritual': 'fixed',
  };
  for (const n of Object.keys(want)) { kinds[n] = kindsOf(n); check(`${n}: ${want[n]}`, kinds[n] === want[n], kinds[n]); }
}

console.log('any colour: pays an off-identity cost in a mono-green deck');
for (const name of ['Birds of Paradise', 'City of Brass', 'Mana Confluence', 'Lotus Petal', 'Coalition Relic']) {
  const { g, put } = pod([name, ...SPELLS]);
  const src = put(name);
  const bolt = put('Lightning Bolt', 'hand'), opt = put('Opt', 'hand'), cs = put('Counterspell', 'hand');
  check(`${name} makes any of the five colours`, unitsOf(g, src).includes('WUBRG'), unitsOf(g, src));
  check(`${name} alone pays Lightning Bolt ({R}) and Opt ({U})`, can(g, bolt) && can(g, opt));
  check(`${name} alone does not pay Counterspell ({U}{U})`, !can(g, cs));
}

console.log('any colour, cast for real: the mana is spent and the spell resolves');
{
  const { t, g, put } = pod(['Birds of Paradise', 'Opt']);
  const birds = put('Birds of Paradise'); const opt = put('Opt', 'hand');
  const hand0 = g.you.hand.length; const info = g.castable(opt, 'hand');
  if (info) { g.cast(opt, info); settle(t); }
  check('Opt ({U}) is cast off Birds of Paradise: Birds is tapped, Opt is in the graveyard, a card is drawn', !!info && birds.tapped && g.you.graveyard.includes(opt) && g.you.hand.length === hand0, { tapped: birds.tapped, hand0, hand: g.you.hand.length });
}

console.log("commander's colour identity: stays inside the identity (green)");
for (const name of ['Command Tower', 'Arcane Signet', "Commander's Sphere", 'Path of Ancestry']) {
  const { g, put } = pod([name, ...SPELLS, 'Llanowar Elves']);
  const src = put(name);
  const bolt = put('Lightning Bolt', 'hand'), opt = put('Opt', 'hand'), elf = put('Llanowar Elves', 'hand');
  check(`${name} makes green only`, unitsOf(g, src).join() === 'G', unitsOf(g, src));
  check(`${name} alone does not pay Lightning Bolt or Opt, and pays Llanowar Elves ({G})`, !can(g, bolt) && !can(g, opt) && can(g, elf));
}

console.log('a Treasure is any colour, whoever made it');
for (const name of ['Prosperous Innkeeper', 'Strike It Rich', 'Big Score']) {
  const { t, g, put } = pod([name, ...SPELLS]);
  g.you.pool.push('WUBRG', 'WUBRG', 'WUBRG', 'WUBRG');                          // the mana to cast the Treasure maker itself
  put('Cancel', 'hand');                                                        // Big Score's discard
  const o = put(name, 'hand'); const info = g.castable(o, 'hand');
  if (info) { g.cast(o, info); settle(t); }
  g.you.pool.length = 0;
  const tr = g.bf.filter(x => x.isToken && x.def.name === 'Treasure');
  const bolt = put('Lightning Bolt', 'hand'), opt = put('Opt', 'hand');
  check(`${name} makes a Treasure, and the Treasure pays Lightning Bolt ({R}) and Opt ({U})`, tr.length >= 1 && unitsOf(g, tr[0]).includes('WUBRG') && can(g, bolt) && can(g, opt), { treasures: tr.length, units: tr[0] && unitsOf(g, tr[0]) });
}

console.log('granted "{T}: Add one mana of any color": any colour too');
for (const [name, host] of [['Cryptolith Rite', 'Grizzly Bears'], ['Enduring Vitality', 'Grizzly Bears'], ['Chromatic Lantern', 'Forest']]) {
  const { g, put } = pod([name, ...SPELLS]);
  put(name); const h = put(host);
  const bolt = put('Lightning Bolt', 'hand'), opt = put('Opt', 'hand');
  check(`${name}: ${host} taps for any colour and pays Lightning Bolt and Opt`, unitsOf(g, h).some(u => u.includes('WUBRG')) && can(g, bolt) && can(g, opt), unitsOf(g, h));
}

console.log('a trigger that adds one mana of any colour (Lotus Cobra): the mana in the pool is any colour');
{
  const { t, g, put } = pod(['Lotus Cobra', ...SPELLS]);
  put('Lotus Cobra'); put('Forest'); settle(t);
  const bolt = put('Lightning Bolt', 'hand');
  check('Lotus Cobra: a land enters, one mana of any colour is in the pool and pays Lightning Bolt', g.you.pool.includes('WUBRG') && can(g, bolt), g.you.pool);
}

console.log('any ONE colour: three mana, all one colour');
for (const name of ['Gilded Lotus', 'Lotus Field', 'Coveted Jewel']) {
  const { g, put } = pod([name, ...SPELLS]);
  if (name === 'Lotus Field') { put('Forest'); put('Forest'); }                   // its own two lands to sacrifice
  const src = put(name);
  for (const o of g.bf.slice()) if (o !== src && o.def.isLand) g.move(o, 'graveyard'); g.flush();
  const cs = put('Counterspell', 'hand'), cancel = put('Cancel', 'hand'), esper = put('Esper Charm', 'hand'), bolt = put('Lightning Bolt', 'hand');
  const s = g.sources().find(x => x.obj === src);
  check(`${name} taps for three mana of one colour, any of the five`, !!s && s.units.length === 3 && !!s.linked && s.linked.colours === 'WUBRG' && s.units.every(u => u.length === 1 && u === s.units[0]), s && { units: s.units, linked: !!s.linked });
  check(`${name} alone pays Counterspell ({U}{U}), Cancel ({1}{U}{U}) and Lightning Bolt ({R})`, can(g, cs) && can(g, cancel) && can(g, bolt));
  check(`${name} alone does not pay Esper Charm ({W}{U}{B}): three different colours`, !can(g, esper));
}

console.log('any ONE colour as it resolves: the seat names the colour, once, for all of it');
{
  const asked = [];
  const { t, g, put } = pod(["Lion's Eye Diamond", 'Counterspell', 'Esper Charm'], { chooseManaColour: (gg, obj, opts, n) => { asked.push([obj && obj.def.name, opts, n]); return 'U'; } });
  const led = put("Lion's Eye Diamond");
  const E = require('../engine2/sim/effects');
  const ab = led.def.abilities.find(a => (a.effects || []).some(e => e.op === 'add_mana'));
  const e = ab.effects.find(x => x.op === 'add_mana');
  E.run(g, [e], { src: led, ability: ab, you: g.you }); settle(t);
  check("Lion's Eye Diamond: the seat is asked once for the colour of 3 mana among the five", asked.length === 1 && asked[0][1] === 'WUBRG' && asked[0][2] === 3, asked);
  check('the pool holds three blue mana, not three wildcards', g.you.pool.join() === 'U,U,U', g.you.pool);
}
{
  // the AI's own choice: the colour its hand asks for most
  const { t, g, put } = pod(["Lion's Eye Diamond", 'Counterspell', 'Lightning Bolt']);
  const led = put("Lion's Eye Diamond"); put('Counterspell', 'hand');
  const c = g.pilot.chooseManaColour(g, led, 'WUBRG', 3);
  check('the AI names blue with Counterspell in hand', c === 'U', c);
  for (const o of g.you.hand.slice()) g.move(o, 'graveyard'); g.flush(); void t;
  check('with nothing in hand it names a colour of its own identity (green)', g.pilot.chooseManaColour(g, led, 'WUBRG', 3) === 'G');
}

console.log('two cards whose lines stopped coming up in the sparring games once any-colour mana changed how those games go');
{
  const { t, g, put } = pod(['Gwenna, Eyes of Gaea', 'Craw Wurm', 'Hill Giant']);
  const gw = put('Gwenna, Eyes of Gaea'); for (let i = 0; i < 6; i++) put('Forest');
  const s = g.sources().find(x => x.obj === gw);
  check('Gwenna, Eyes of Gaea: two mana in any combination of colours (not one colour), for creature spells', !!s && s.limited && s.limited[0].pick.units.join() === 'WUBRG,WUBRG' && !s.limited[0].pick.linked, s && s.limited && s.limited[0].pick.units);
  const giant = put('Hill Giant', 'hand'); let info = g.castable(giant, 'hand'); if (info) { g.cast(giant, info); settle(t); }
  check('Gwenna: her mana pays the red of Hill Giant ({3}{R}, a creature spell) in a green deck; power 3 gives no counter and no untap', !!info && giant.zone === 'battlefield' && gw.tapped && !((gw.counters || {})['+1/+1']), { cast: !!info, tapped: gw.tapped });
  gw.tapped = true;
  const wurm = put('Craw Wurm', 'hand'); g.you.pool.push('G', 'G', 'G', 'G', 'G', 'G'); info = g.castable(wurm, 'hand'); if (info) { g.cast(wurm, info); settle(t); }
  check('Gwenna: casting a creature spell with power 5 or greater (Craw Wurm, 6) puts a +1/+1 counter on her and untaps her', (gw.counters || {})['+1/+1'] === 1 && !gw.tapped, { c: gw.counters, tapped: gw.tapped });
}
{
  const { t, g, put } = pod(['Valley Floodcaller', 'Opt', 'Hill Giant', 'Birds of Paradise']);
  const vf = put('Valley Floodcaller'), birds = put('Birds of Paradise'), giant = put('Hill Giant'); put('Forest');
  const pt = o => { const c = g.chars(o); return c.power + '/' + c.toughness; };
  const before = [pt(vf), pt(birds), pt(giant)]; vf.tapped = true; birds.tapped = true;
  g.you.pool.push('U'); const opt = put('Opt', 'hand'); const info = g.castable(opt, 'hand'); if (info) { g.cast(opt, info); settle(t); }
  check('Valley Floodcaller: casting a noncreature spell gives Birds, Frogs, Otters and Rats you control +1/+1 (itself, Birds of Paradise), not Hill Giant', before.join() === '2/2,0/1,3/3' && pt(vf) === '3/3' && pt(birds) === '1/2' && pt(giant) === '3/3', { before, after: [pt(vf), pt(birds), pt(giant)] });
  check('Valley Floodcaller: …and untaps them', !vf.tapped && !birds.tapped, { vf: vf.tapped, birds: birds.tapped });
}

console.log(`\nadd_mana colours: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
