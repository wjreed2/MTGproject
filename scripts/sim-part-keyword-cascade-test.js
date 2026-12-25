#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:cascade (P41): the printed keyword (702.85a: exile from the top until a nonland card with lesser
// mana value, cast it free, the rest on the bottom; each instance its own: Maelstrom Wanderer) and cascade GRANTED to spells
// (read/grant_keyword.js forms spell_kw / spell_next / spell_turn; Game#spellKwCount, Game#spellGrantsNow): by subtype, by
// mana value, commander spells, instants and sorceries from hand, the first spell each turn, the next (noncreature) spell
// this turn, and every grant adding an instance. Real cards at a small table; no DB.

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
const LANDS = ['Forest', 'Mountain', 'Island'];
function deck(names, commander) {
  const cards = [...new Set([commander || 'Ornithopter', ...names])].map(n => Object.assign({}, row(n), { qty: 1 }));
  for (const l of LANDS) cards.push(Object.assign({}, row(l), { qty: 12 }));
  return sim.loadDeck({ name: 'T', commander: commander || 'Ornithopter', cards });
}
/** A two-seat table, seat 0 with `names` and 12 lands in play; `top` = its library's top cards in order. */
function pod(names, top, commander) {
  const t = new Table([0, 1].map(i => ({ deck: deck(i ? [] : names.concat(top || []), i ? null : commander), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const g = t.games[0]; t.active = g;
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
const inGy = (g, n) => g.you.graveyard.some(o => o.def.name === n);

console.log('printed cascade');
{
  const { t, g } = pod(['Bloodbraid Elf'], ['Lightning Bolt']);
  const n = cast(t, g, 'Bloodbraid Elf');
  check('Bloodbraid Elf: one cascade; Lightning Bolt (mana value 1 < 4) is cast free and resolves', n === 1 && inGy(g, 'Lightning Bolt'), { n, gy: g.you.graveyard.map(o => o.def.name) });
}
{
  const { t, g } = pod(['Maelstrom Wanderer'], ['Lightning Bolt', 'Shock']);
  const n = cast(t, g, 'Maelstrom Wanderer');
  check('Maelstrom Wanderer ("Cascade, cascade"): two instances, two free spells', n === 2 && inGy(g, 'Lightning Bolt') && inGy(g, 'Shock'), { n, gy: g.you.graveyard.map(o => o.def.name) });
}
{
  const { t, g } = pod(['Bloodbraid Elf'], ['Craterhoof Behemoth', 'Opt']);
  cast(t, g, 'Bloodbraid Elf');
  check('…a card with mana value not less (Craterhoof Behemoth) is passed over and goes to the bottom; the cheaper Opt is cast', inGy(g, 'Opt') && g.you.library.some(o => o.def.name === 'Craterhoof Behemoth') && g.you.library[0].def.name !== 'Craterhoof Behemoth', { top: g.you.library.slice(0, 2).map(o => o.def.name) });
}

console.log('cascade granted by a static');
{
  const { t, g } = pod(['The First Sliver', 'Muscle Sliver', 'Hill Giant'], ['Lightning Bolt', 'Shock']);
  put(g, 'The First Sliver');
  check('The First Sliver: a Sliver spell has cascade (Muscle Sliver: one)', cast(t, g, 'Muscle Sliver') === 1 && inGy(g, 'Lightning Bolt'));
  check('…a non-Sliver spell does not (Hill Giant)', cast(t, g, 'Hill Giant') === 0);
}
{
  const { t, g } = pod(['Imoti, Celebrant of Bounty', 'Craterhoof Behemoth', 'Hill Giant'], ['Lightning Bolt']);
  put(g, 'Imoti, Celebrant of Bounty');
  check('Imoti: a spell with mana value 6 or greater has cascade (Craterhoof Behemoth)', cast(t, g, 'Craterhoof Behemoth') === 1 && inGy(g, 'Lightning Bolt'));
  check('…mana value 4 does not (Hill Giant)', cast(t, g, 'Hill Giant') === 0);
}
{
  const { t, g } = pod(['Flamekin Herald', 'Hill Giant'], ['Lightning Bolt'], 'Craterhoof Behemoth');
  put(g, 'Flamekin Herald');
  check('Flamekin Herald: a non-commander spell has no cascade (Hill Giant)', cast(t, g, 'Hill Giant') === 0);
  check('…the commander cast from the command zone has cascade (Craterhoof Behemoth)', cast(t, g, 'Craterhoof Behemoth', 'command') === 1 && inGy(g, 'Lightning Bolt'));
}
{
  const { t, g } = pod(['Quandrix, the Proof', 'Divination', 'Hill Giant'], ['Opt']);
  put(g, 'Quandrix, the Proof');
  check('Quandrix, the Proof: an instant or sorcery from hand has cascade (Divination)', cast(t, g, 'Divination') === 1 && inGy(g, 'Opt'));
  check('…a creature spell does not (Hill Giant)', cast(t, g, 'Hill Giant') === 0);
}
{
  const { t, g } = pod(['Maelstrom Nexus', 'Hill Giant', 'Divination'], ['Lightning Bolt', 'Opt']);
  put(g, 'Maelstrom Nexus'); g.you.spellsThisTurn = 0; g.you.castLog = [];
  check('Maelstrom Nexus: the first spell this turn has cascade (Hill Giant)', cast(t, g, 'Hill Giant') === 1 && inGy(g, 'Lightning Bolt'));
  check('…the next does not (Divination)', cast(t, g, 'Divination') === 0);
}
{
  const { t, g } = pod(['Maelstrom Nexus', 'The First Sliver', 'Muscle Sliver'], ['Lightning Bolt', 'Shock']);
  put(g, 'Maelstrom Nexus'); put(g, 'The First Sliver'); g.you.spellsThisTurn = 0; g.you.castLog = [];
  check('two grants are two instances (702.85c): Maelstrom Nexus + The First Sliver, the first spell is a Sliver: cascade twice', cast(t, g, 'Muscle Sliver') === 2 && inGy(g, 'Lightning Bolt') && inGy(g, 'Shock'));
}

{   // filed as grant_ability with the keyword named: refiled as the keyword grant it is (read/grant_ability.js refiledSpellKw)
  const { t, g } = pod(['Wildsear, Scouring Maw', 'Fires of Yavimaya', 'Hill Giant'], ['Lightning Bolt']);
  put(g, 'Wildsear, Scouring Maw');
  check('Wildsear: an enchantment spell from hand has cascade (Fires of Yavimaya)', cast(t, g, 'Fires of Yavimaya') === 1 && inGy(g, 'Lightning Bolt'));
  check('…a creature spell does not (Hill Giant)', cast(t, g, 'Hill Giant') === 0);
}
{
  const { t, g } = pod(['Zhulodok, Void Gorger', "Ulamog's Crusher", 'Craterhoof Behemoth'], ['Lightning Bolt', 'Shock']);
  put(g, 'Zhulodok, Void Gorger');
  check('Zhulodok: a colorless spell with mana value 7 or greater from hand has "Cascade, cascade" (Ulamog\'s Crusher: two)', cast(t, g, "Ulamog's Crusher") === 2 && inGy(g, 'Lightning Bolt') && inGy(g, 'Shock'));
  check('…a green one with mana value 8 does not (Craterhoof Behemoth)', cast(t, g, 'Craterhoof Behemoth') === 0);
}

console.log('cascade granted by an ability, for the next spell');
{
  const { t, g } = pod(['Dark Apostle', 'Hill Giant', 'Divination', 'Opt'], ['Lightning Bolt', 'Shock']);
  const da = put(g, 'Dark Apostle');
  const rec = da.def.activated[0];
  check('Dark Apostle: its ability is read as "the next noncreature spell this turn"', rec && rec.a.effects.some(e => e.op === 'grant_keyword' && RD_GK.read(e, rec.a, da.def).form === 'spell_next'), rec && rec.a.effects.map(e => RD_GK.read(e, rec.a, da.def)));
  const info = g.activatable(da, rec);
  if (info) { g.activate(da, rec, info); for (const x of t.games) x.flush(); t.settle(); t.run(); }
  check('…activated: a creature spell after it gets no cascade (Hill Giant)', !!info && cast(t, g, 'Hill Giant') === 0, !!info);
  check('…the next noncreature spell does (Divination)', cast(t, g, 'Divination') === 1 && inGy(g, 'Lightning Bolt'));
  check('…and only that one (Opt after it: none)', cast(t, g, 'Opt') === 0);
}

console.log('the reader');
{
  const r = n => { const d = sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: [Object.assign({}, row('Ornithopter'), { qty: 1 }), Object.assign({}, row(n), { qty: 1 })] }).unique.find(x => x.name === n); const out = []; for (const k of ['statics', 'triggers', 'activated']) for (const rec of d[k] || []) for (const e of rec.a.effects || []) if (e.op === 'grant_keyword') out.push(RD_GK.read(e, rec.a, d)); return out; };
  const y = r('Yidris, Maelstrom Wielder');
  check('Yidris: "as you cast spells from your hand this turn, they gain cascade" is read for this turn, from hand', y.some(x => x.form === 'spell_turn' && x.spell.from === 'hand'), y);
  const w = r('Wild-Magic Sorcerer');
  check('Wild-Magic Sorcerer: the first spell cast from exile each turn', w.some(x => x.form === 'spell_kw' && x.spell.first && x.spell.from === 'exile'), w);
  const rr = r('Rain of Riches');
  // T180: read now (spell_kw treasureFirst: the first spell each turn paid with a Treasure's mana); played on three seats in scripts/sim-part-t180-test.js
  check('Rain of Riches (mana from a Treasure spent): read as cascade for the first Treasure-paid spell each turn, nothing unread', rr.some(x => x.kw === 'cascade' && x.form === 'spell_kw' && x.spell && x.spell.treasureFirst && !x.unread) && !rr.some(x => x.unread), rr);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
