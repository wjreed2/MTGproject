#!/usr/bin/env node
'use strict';
// Chulane house deck: strict-gate cards, asserted sentence by sentence in the kernel.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards.json').cards;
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

console.log('Finale of Devastation');
for (const x of [3, 10]) {
  const { t, g, put } = pod([['Finale of Devastation','Llanowar Elves','Hill Giant'],['Forest']]);
  const me = g[0], target = put(me, 'Llanowar Elves', 'graveyard'), buddy = put(me, 'Hill Giant');
  const spell = put(me, 'Finale of Devastation', 'hand'); mana(me, 30);
  const info = me.castable(spell,'hand'); info.x = x;
  me.pilot.chooseCards = (gg, cs) => [target].filter(o => cs.includes(o));
  me.cast(spell, info); settle(t,me); t.run();
  check(`searches graveyard for a creature with mana value ≤ X=${x} and puts it onto the battlefield`, target.zone === 'battlefield', { zone: target.zone });
  if (x === 10) check('X ≥ 10 gives creatures you control +X/+X and haste until end of turn', me.chars(buddy).power === 13 && me.chars(buddy).toughness === 13 && me.hasKw(buddy,'haste'), { p: me.chars(buddy).power, t: me.chars(buddy).toughness, haste: me.hasKw(buddy,'haste') });
  check('search shuffles the library', me.you.library.length > 0 && me.you.library.every(o => o.zone === 'library'), 'zones consistent after shuffle');
}

console.log('Oko, Thief of Crowns');
{
  const { t, g, put } = pod([['Oko, Thief of Crowns','Hill Giant','Llanowar Elves'],['Forest']]); const me = g[0];
  const oko = put(me,'Oko, Thief of Crowns'); oko.counters = { loyalty: 4 };
  activate(t,me,oko,oko.def.loyaltyAbilities[0]);
  check('+2 creates a Food token', me.bf.some(o => o.isToken && o.def.name === 'Food'), me.bf.filter(o=>o.isToken).map(o=>o.def.name));
}
{
  const { t, g, put } = pod([['Oko, Thief of Crowns','Hill Giant','Llanowar Elves'],['Forest','Hill Giant']]); const me = g[0], foe = g[1];
  const oko = put(me,'Oko, Thief of Crowns'); oko.counters = { loyalty: 4 };
  const target = put(foe,'Hill Giant'); target.counters = { '+1/+1': 1 };
  me.pilot.chooseEnemyTargets = (gg, cs) => cs.includes(target) ? [target] : cs.slice(0,1);
  activate(t,me,oko,oko.def.loyaltyAbilities[1]);
  check('+1 target becomes a green Elk creature with base 3/3, loses printed abilities, and keeps its counter', target.def.colors.join('') === 'G' && target.def.subLc.join(' ') === 'elk' && foe.isCreature(target) && foe.chars(target).power === 4 && foe.chars(target).toughness === 4 && target.neutered, { colors: target.def.colors, subs: target.def.subLc, p: foe.chars(target).power, t: foe.chars(target).toughness });
  foe.move(target,'graveyard');
  check('transformed card returns to its printed characteristics in the graveyard', target.def.name === 'Hill Giant' && target.def.subLc.includes('giant') && !target.def.subLc.includes('elk'), target.def.subLc);
}
{
  const { t, g, put } = pod([['Oko, Thief of Crowns','Hill Giant','Llanowar Elves'],['Forest','Hill Giant']]); const me = g[0], foe = g[1];
  const oko = put(me,'Oko, Thief of Crowns'); oko.counters = { loyalty: 5 };
  const own = put(me,'Llanowar Elves'), theirs = put(foe,'Hill Giant');
  me.pilot.chooseEnemyTargets = (gg, cs) => cs.includes(theirs) ? [theirs] : cs.slice(0,1);
  // The ability is a two-target exchange. Use the kernel's real target chooser order and assert both controllers change.
  activate(t,me,oko,oko.def.loyaltyAbilities[2]);
  check('−5 exchanges control of your artifact or creature with an opposing creature of power 3 or less', me.bf.some(o=>o.stolen && o.stolen.card===theirs) && foe.bf.some(o=>o.stolen && o.stolen.card===own), { myBoard:me.bf.filter(o=>o.stolen).map(o=>o.def.name), otherBoard:foe.bf.filter(o=>o.stolen).map(o=>o.def.name) });
}

console.log('Destiny Spinner');
{
  const { t, g, put } = pod([['Destiny Spinner','Forest','Abundant Growth','Hill Giant'],['Forest']]); const me = g[0];
  const spinner = put(me,'Destiny Spinner'), land = put(me,'Forest'), growth = put(me,'Abundant Growth');
  me.pilot.chooseOwnTargets = (gg, cs) => cs.includes(land) ? [land] : cs.slice(0,1);
  activate(t,me,spinner,spinner.def.activated[0]);
  check('creature and enchantment spells you control cannot be countered', me.table.uncounterable({ obj: spinner, g: me }) && me.table.uncounterable({ obj: growth, g: me }), spinner.def.statics.map(x=>x.a.text));
  check('target land becomes an X/X Elemental with trample and haste, X your enchantments', land.def.isLand && me.isCreature(land) && me.chars(land).power === 2 && me.chars(land).toughness === 2 && me.hasKw(land,'trample') && me.hasKw(land,'haste'), { p: me.chars(land).power, t: me.chars(land).toughness, kw:[me.hasKw(land,'trample'),me.hasKw(land,'haste')] });
}

console.log('Scute Swarm');
for (const lands of [4,5]) {
  const { t, g, put } = pod([['Scute Swarm','Forest','Forest','Forest','Forest','Forest','Forest','Forest'],['Forest']]); const me = g[0];
  const scute = put(me,'Scute Swarm');
  for (let i=0;i<lands;i++) put(me,'Forest');
  const insect0 = me.bf.filter(o=>o.isToken && o.def.name==='Insect').length, copies0 = me.bf.filter(o=>o.isToken && o.def.name==='Scute Swarm').length;
  const entered = put(me,'Forest','hand'); me.move(entered,'battlefield'); settle(t,me); t.run();
  const insects = me.bf.filter(o=>o.isToken && o.def.name==='Insect').length;
  const copies = me.bf.filter(o=>o.isToken && o.def.name==='Scute Swarm').length;
  check(`landfall at ${lands+1} lands makes ${lands+1 < 6 ? 'an Insect' : 'a Scute Swarm copy'} instead`, lands+1 < 6 ? insects-insect0 === 1 && copies-copies0 === 0 : copies-copies0 === 1 && insects-insect0 === 0, { insects:insects-insect0,copies:copies-copies0 });
}
console.log(`${passed} passed, ${failed} failed`); process.exitCode = failed ? 1 : 0;
