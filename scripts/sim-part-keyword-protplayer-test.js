#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:protection from the chosen player (P41, 702.16j): True-Name Nemesis — "as this creature enters,
// choose a player; this creature has protection from the chosen player": that player's spells and abilities can't target
// it, their creatures can't block it, damage from their sources is prevented. Real cards at a three-seat table.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RD_GK = require('../engine2/sim/read/grant_keyword');
const fx = require('./fixtures/parts/p41-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = n => { const r = fx.find(x => x.name === n); if (!r) throw new Error('no fixture row: ' + n); return r; };
const LANDS = ['Forest', 'Mountain', 'Island', 'Swamp', 'Plains'];
function deck(names, commander) {
  const cards = [...new Set([commander || 'Ornithopter', ...names])].map(n => Object.assign({}, row(n), { qty: 1 }));
  for (const l of LANDS) cards.push(Object.assign({}, row(l), { qty: 12 }));
  return sim.loadDeck({ name: 'T', commander: commander || 'Ornithopter', cards });
}
/** A two-seat table, seat 0 with `names` and 12 lands in play; `top` = its library's top cards in order. */
function pod(names, top, commander, oppNames) {
  const t = new Table([0, 1, 2].map(i => ({ deck: deck(i ? oppNames || [] : names.concat(top || []), i ? null : commander), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const g = t.games[0]; t.active = g;
  if (process.env.DBG) for (const x of t.games) { const n0 = x.note.bind(x); x.note = s => { console.log('      [' + x.name + '] ' + s); return n0(s); }; }
  for (const l of LANDS) for (let i = 0; i < 4; i++) g.move(g.you.library.find(o => o.def.name === l), 'battlefield');
  // library: `top` in order, then lands only (a cascade with no hit among `top` finds nothing)
  const lib = g.you.library, want = (top || []).map(n => lib.find(o => o.def.name === n));
  const rest = lib.filter(o => !want.includes(o) && o.def.isLand);
  const others = lib.filter(o => !want.includes(o) && !o.def.isLand);
  lib.length = 0; lib.push(...want, ...rest, ...others.filter(o => !names.includes(o.def.name)));
  for (const o of others.filter(o => names.includes(o.def.name))) lib.push(o);
  g.cascades = 0; const c0 = g.cascade.bind(g); g.cascade = function (o) { this.cascades++; return c0(o); };
  g.flush();
  return { t, g };
}
const put = (g, n) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'battlefield'); o.sick = false; g.flush(); return o; };
function cast(t, g, n, zone) {
  const o = (zone === 'command' ? g.you.command : g.you.library).find(x => x.def.name === n);
  if (zone !== 'command') g.move(o, 'hand');
  for (const l of g.bf) if (l.def.isLand) l.tapped = false;
  g.dirty();
  const info = g.castable(o, zone === 'command' ? 'command' : 'hand');
  if (!info) { check('cast ' + n, false, 'not castable'); return 0; }
  const before = g.cascades; g.cast(o, info);
  for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush();
  return g.cascades - before;
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const E = require('../engine2/sim/effects');
{
  const { t, g } = pod(['True-Name Nemesis'], [], null, ['Lightning Bolt', 'Grizzly Bears']);
  const p2 = t.games[1], p3 = t.games[2];
  g.pilot.chooseDamagedPlayer = (gg, seats) => seats.find(p => p.game === p2);
  const tn = put(g, 'True-Name Nemesis');
  check('True-Name Nemesis enters: P2 is the chosen player', tn.chosenPlayer && tn.chosenPlayer.game === p2, tn.chosenPlayer && tn.chosenPlayer.game && tn.chosenPlayer.game.name);
  const b2 = p2.you.library.find(x => x.def.name === 'Lightning Bolt'); p2.move(b2, 'hand');
  const b3 = p3.you.library.find(x => x.def.name === 'Lightning Bolt'); p3.move(b3, 'hand');
  check('…P2\'s Lightning Bolt can\'t target it', !E.legalTarget(p2, tn, { src: b2 }));
  check('…P3\'s can', !!E.legalTarget(p3, tn, { src: b3 }));
  const gb2 = put(p2, 'Grizzly Bears'), gb3 = put(p3, 'Grizzly Bears');
  check('…P2\'s creature can\'t block it', !t.canBlock(p2, gb2, g, tn));
  check('…P3\'s creature can', !!t.canBlock(p3, gb3, g, tn));
}
{
  // two more qualities judged by table.protHits against the source
  const TB = require('../engine2/sim/table');
  const { t, g } = pod(['Llanowar Elves', 'Elvish Archdruid', 'Bonesplitter', 'Grizzly Bears']);
  const le = put(g, 'Llanowar Elves'), ea = put(g, 'Elvish Archdruid'), bs = put(g, 'Bonesplitter');
  const hit = (w, o) => TB.protHits(g, w, o, TB.colourNow(o), null);
  check('"from creatures with two or more creature types": Elvish Archdruid (Elf Druid) yes', hit('creatures with two or more creature types', ea));
  check('…Llanowar Elves (Elf Druid) yes too; Grizzly Bears (Bear) no', hit('creatures with two or more creature types', le) && !hit('creatures with two or more creature types', put(g, 'Grizzly Bears')));
  check('"from noncreature permanents": an Equipment yes, a creature no', hit('noncreature permanents', bs) && !hit('noncreature permanents', le));
  check('both qualities are read (not left unread)', !!RD_GK.read({ op: 'grant_keyword', keyword: 'protection', keyword_param: 'from noncreature permanents' }, {}, null).prot && !!RD_GK.read({ op: 'grant_keyword', keyword: 'protection', keyword_param: 'from creatures with two or more creature types' }, {}, null).prot);
}
{
  const a = RD_GK.read({ op: 'grant_keyword', keyword: 'protection from white', target: { who: 'you', object: { text: 'enchanted creature' } } }, { kind: 'static', text: 'Enchanted creature gets +2/+1 and has protection from white.' }, null);
  check('Strength of Lunacy (the data names it "protection from white"): read as protection, from white', a.form === 'protection' && a.prot === 'from white' && !a.unread, a);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
