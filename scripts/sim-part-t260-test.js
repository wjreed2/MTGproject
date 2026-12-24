#!/usr/bin/env node
'use strict';
// T260: an effect meant for the chosen / target object that fell back to the source. T254's change_type / set_pt "it" after a
// choose-target step (Glamer Gifter, Captain Rex Nebula, Eidolon of Astral Winds), and the keyword grants, quoted grants and
// pumps beside a targeted step with no object of their own (effects.js priorAim / pointsBack; read/grant_keyword.js "They
// gain" after created tokens). Real rows and CardIRs from scripts/fixtures/parts/t260-cards.json; three seats.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/t260-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 6 }))) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob && zone === 'hand') { const h = g.you.hand.find(x => x.def.name === name); if (h) return h; } if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const settle = () => { for (let i = 0; i < 3; i++) { for (const g of t.games) g.flush(); t.settle(); } };
  return { t, g: t.games, put, settle };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const pt = o => { const c = (o.home || o._g).chars(o); return c.power + '/' + c.toughness; };
const kw = (o, k) => (o.home || o._g).hasKw(o, k);
const tag = (g, o) => { o._g = g; return o; };
const combat = (t, me) => { me.phase = 'combat'; me.combatPhase(0); for (const g of t.games) g.flush(); t.settle(); me.flush(); };
const untouched = g => g.bf.every(o => o.def.isLand || (!(o.mods || []).length && !(o.gained || []).length));

console.log('Glamer Gifter (T254): "choose up to one other target creature. Until end of turn, that creature has base power and toughness 4/4"');
{
  const { g, put, settle } = pod([['Glamer Gifter'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const orn = tag(me, put(me, 'Ornithopter'));
  const hg1 = tag(g[1], put(g[1], 'Hill Giant')), hg2 = tag(g[2], put(g[2], 'Hill Giant'));
  const gg = tag(me, put(me, 'Glamer Gifter')); settle();
  check('Ornithopter (the only other creature of its controller) is 4/4; no gap', pt(orn) === '4/4' && !gaps(me, 'Glamer Gifter').length, [pt(orn), gaps(me, 'Glamer Gifter')]);
  check('Glamer Gifter itself keeps its printed 1/2', pt(gg) === '1/2', pt(gg));
  check("the other seats' Hill Giants stay 3/3", pt(hg1) === '3/3' && pt(hg2) === '3/3', [pt(hg1), pt(hg2)]);
}
console.log('Eidolon of Astral Winds (T254): "choose target creature you control. Until end of turn, that creature has base power and toughness 4/4 and gains flying"');
{
  const { g, put, settle } = pod([['Eidolon of Astral Winds'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const gb = tag(me, put(me, 'Grizzly Bears'));
  const hg1 = tag(g[1], put(g[1], 'Hill Giant')), hg2 = tag(g[2], put(g[2], 'Hill Giant'));
  const ei = tag(me, put(me, 'Eidolon of Astral Winds')); settle();
  const aim = [gb, ei].find(o => pt(o) === '4/4');
  check('one creature of its controller is 4/4 with flying; no gap', !!aim && kw(aim, 'flying') && !gaps(me, 'Eidolon of Astral Winds').length, [pt(gb), pt(ei), gaps(me, 'Eidolon of Astral Winds')]);
  check('when the Bears are the target, the Eidolon gains nothing (no flying, still 2/4)', aim !== gb || (!kw(ei, 'flying') && pt(ei) === '2/4'), [pt(ei), kw(ei, 'flying')]);
  check("the other seats' Hill Giants: 3/3, no flying", [hg1, hg2].every(o => pt(o) === '3/3' && !kw(o, 'flying')));
}
console.log('Captain Rex Nebula (T254 + T260): the target becomes a Vehicle artifact with base P/T = its mana value, gains crew 2 and Crash Land; Rex gains nothing');
{
  const { t, g, put } = pod([['Captain Rex Nebula'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const gb = tag(me, put(me, 'Grizzly Bears'));
  const rex = tag(me, put(me, 'Captain Rex Nebula'));
  const hg1 = tag(g[1], put(g[1], 'Hill Giant')), hg2 = tag(g[2], put(g[2], 'Hill Giant'));
  combat(t, me);
  const aim = [gb, rex].find(o => me.chars(o).types && [...me.chars(o).types].includes('artifact') && (me.chars(o).subtypes ? [...me.chars(o).subtypes] : []).some(s => /vehicle/i.test(s)) || kw(o, 'crew'));
  check('a creature of its controller gained crew; no gap', !!aim && !gaps(me, 'Captain Rex Nebula').length, gaps(me, 'Captain Rex Nebula'));
  check('the Bears (when chosen): crew 2 and the Crash Land trigger; Rex has no crew', aim !== gb || (kw(gb, 'crew') && (gb.gained || []).some(x => x.event === 'deals_damage') && !kw(rex, 'crew')), [kw(gb, 'crew'), (gb.gained || []).map(x => x.event), kw(rex, 'crew')]);
  check('the Bears (when chosen) are no longer a creature (a Vehicle artifact until crewed)', aim !== gb || !me.isCreature(gb));
  check("the other seats: nothing gained", [hg1, hg2].every(o => !kw(o, 'crew') && !(o.gained || []).length));
}
console.log('Combat Professor (T260): "target creature you control gets +1/+0 and gains vigilance" with Grizzly Bears: the Bears gain vigilance, not the Professor');
{
  const { t, g, put } = pod([['Combat Professor'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const gb = tag(me, put(me, 'Grizzly Bears')); const cp = tag(me, put(me, 'Combat Professor'));
  const hg1 = tag(g[1], put(g[1], 'Hill Giant'));
  combat(t, me);
  const aim = [gb, cp].find(o => (o === gb && pt(o) === '3/2') || (o === cp && pt(o) === '3/3'));
  check('the creature with +1/+0 is the one with vigilance; no gap', !!aim && kw(aim, 'vigilance') && !gaps(me, 'Combat Professor').length, [pt(gb), pt(cp), kw(gb, 'vigilance'), kw(cp, 'vigilance')]);
  check('the other one has no vigilance', [gb, cp].filter(o => o !== aim).every(o => !kw(o, 'vigilance')));
  check("the opponent's Hill Giant: 3/3, no vigilance", pt(hg1) === '3/3' && !kw(hg1, 'vigilance'));
}
console.log("Gerrard's Command (T260): \"Untap target creature. It gets +3/+3\": the untapped creature gets it (before: nothing)");
{
  const { g, put, settle } = pod([["Gerrard's Command", 'Forest x2', 'Plains x2'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const gb = tag(me, put(me, 'Grizzly Bears')); gb.tapped = true;
  put(me, 'Forest'); put(me, 'Plains');
  const hg1 = tag(g[1], put(g[1], 'Hill Giant')), hg2 = tag(g[2], put(g[2], 'Hill Giant'));
  const gc = put(me, "Gerrard's Command", 'hand'); const info = me.castable(gc, 'hand');
  if (info) { me.cast(gc, info); settle(); }
  check('cast; the Bears are untapped and 5/5; no gap', !!info && !gb.tapped && pt(gb) === '5/5' && !gaps(me, "Gerrard's Command").length, [!!info, gb.tapped, pt(gb)]);
  check("the opponents' Hill Giants stay 3/3", pt(hg1) === '3/3' && pt(hg2) === '3/3');
}
console.log('Join Forces (T260): "Untap up to two target creatures. They each get +2/+2": both of them');
{
  const { g, put, settle } = pod([['Join Forces', 'Forest x2', 'Plains x1'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const gb = tag(me, put(me, 'Grizzly Bears')), orn = tag(me, put(me, 'Ornithopter')); gb.tapped = true; orn.tapped = true;
  put(me, 'Forest'); put(me, 'Forest'); put(me, 'Plains');
  const hg1 = tag(g[1], put(g[1], 'Hill Giant'));
  const jf = put(me, 'Join Forces', 'hand'); const info = me.castable(jf, 'hand');
  if (info) { me.cast(jf, info); settle(); }
  check('cast; the Bears 4/4 and the Ornithopter 2/4, both untapped', !!info && pt(gb) === '4/4' && pt(orn) === '2/4' && !gb.tapped && !orn.tapped, [!!info, pt(gb), pt(orn)]);
  check("the opponent's Hill Giant stays 3/3", pt(hg1) === '3/3');
}
console.log('Maeve, Insidious Singer (T260): "Goad target creature. Whenever that creature attacks …": the goaded creature carries the trigger, not Maeve');
{
  const { g, put, settle } = pod([['Maeve, Insidious Singer', 'Island x3'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const mv = tag(me, put(me, 'Maeve, Insidious Singer')); put(me, 'Island'); put(me, 'Island'); put(me, 'Island');
  const hg1 = tag(g[1], put(g[1], 'Hill Giant')), hg2 = tag(g[2], put(g[2], 'Hill Giant'));
  const rec = mv.def.activated[0]; const info = me.activatable(mv, rec);
  if (info) { me.activate(mv, rec, info); settle(); }
  const hosts = [hg1, hg2].filter(o => (o.gained || []).some(x => x.event === 'attack'));
  check('activated; one opposing Hill Giant carries the attack trigger; no gap', !!info && hosts.length === 1 && !gaps(me, 'Maeve, Insidious Singer').length, [!!info, hosts.length, gaps(me, 'Maeve, Insidious Singer')]);
  check('Maeve herself carries no trigger', !(mv.gained || []).length, (mv.gained || []).map(x => x.event));
}
console.log('Rionya, Fire Dancer (T260): "create X tokens that are copies of another target creature you control … They gain haste": the tokens, not Rionya');
{
  const { t, g, put } = pod([['Rionya, Fire Dancer'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const gb = tag(me, put(me, 'Grizzly Bears')); const ri = tag(me, put(me, 'Rionya, Fire Dancer'));
  const n0 = g[1].bf.length + g[2].bf.length;
  combat(t, me);
  const toks = me.bf.filter(o => o.isToken && o.def.name === 'Grizzly Bears').map(o => tag(me, o));
  check('one token copy of the Bears, with haste; no gap', toks.length === 1 && toks.every(o => kw(o, 'haste')) && !gaps(me, 'Rionya, Fire Dancer').length, [toks.length, toks.map(o => kw(o, 'haste')), gaps(me, 'Rionya, Fire Dancer')]);
  check('Rionya and the original Bears have no haste', !kw(ri, 'haste') && !kw(gb, 'haste'));
  check('the other seats: nothing made', g[1].bf.length + g[2].bf.length === n0 && untouched(g[1]) && untouched(g[2]));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
