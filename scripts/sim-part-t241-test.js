#!/usr/bin/env node
'use strict';
// T241: mana-ability riders: "If that mana is spent on a (multicolored) creature spell, that creature enters with an additional
// +1/+1 counter" (Guildmages' Forum, Biophagus) and "This land deals 1 damage to you" filed as lose_life (Cabal Pit).
// Real rows and CardIRs from scripts/fixtures/parts/t241-cards.json; three seats; each row pays a real spell's cost.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/t241-cards.json').cards;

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
  return { t, g: t.games, put };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const cast = (g, o) => { const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return !!info; };
const others = [['Hill Giant'], ['Hill Giant']];


const bf = (g, n) => g.bf.filter(o => o.def.name === n);
const untouched = (g, n0) => g.bf.length === n0 && g.bf.every(o => !o.tapped);
const pp = o => (o.counters && o.counters['+1/+1']) || 0;

console.log("Guildmages' Forum: its {1}, {T} colour pays Watchwolf ({G}{W}, multicolored): it enters with a +1/+1 counter");
{
  const { g, put } = pod([["Guildmages' Forum", 'Watchwolf', 'Forest x2'], ["Guildmages' Forum", 'Watchwolf'], ['Hill Giant']]);
  const me = g[0];
  const gf = put(me, "Guildmages' Forum"); put(me, 'Forest'); put(me, 'Forest');
  put(g[1], "Guildmages' Forum");
  const b1 = g[1].bf.length, b2 = g[2].bf.length;
  const ww = put(me, 'Watchwolf', 'hand');
  const ok = cast(me, ww);
  check('Watchwolf cast: both Forests and the Forum tapped; it has one +1/+1 counter; no gap', ok && ww.zone === 'battlefield' && gf.tapped && bf(me, 'Forest').every(o => o.tapped) && pp(ww) === 1 && !gaps(me, "Guildmages' Forum").length, [ok, ww.zone, gf.tapped, pp(ww), gaps(me, "Guildmages' Forum")]);
  check('the other seats: nothing of theirs tapped, no counters', untouched(g[1], b1) && untouched(g[2], b2));
}
console.log("Guildmages' Forum: its colour spent on Grizzly Bears (mono-green): no counter; its {C} on Watchwolf: no counter");
{
  const { g, put } = pod([["Guildmages' Forum", 'Watchwolf', 'Island x2', 'Forest', 'Plains'], ...others]);
  const me = g[0];
  const gf = put(me, "Guildmages' Forum"); put(me, 'Island'); put(me, 'Island');
  const gb = put(me, 'Grizzly Bears', 'hand');
  const ok = cast(me, gb);
  check('Grizzly Bears ({1}{G}) cast through the Forum: no counter', ok && gb.zone === 'battlefield' && gf.tapped && pp(gb) === 0, [ok, gb.zone, gf.tapped, pp(gb)]);
  // a new turn's lands: the Forum's {C} pays the generic of nothing here, so Watchwolf from Forest + Plains takes no counter
  for (const o of me.bf) o.tapped = false; me.dirty();
  put(me, 'Forest'); put(me, 'Plains');
  for (const o of bf(me, 'Island')) o.tapped = true; gf.tapped = true; me.dirty();
  const ww = put(me, 'Watchwolf', 'hand');
  const ok2 = cast(me, ww);
  check('Watchwolf paid by Forest and Plains (no Forum mana): no counter', ok2 && ww.zone === 'battlefield' && pp(ww) === 0, [ok2, ww.zone, pp(ww)]);
}
console.log('Biophagus: "{T}: Add one mana of any color. If this mana is spent to cast a creature spell, that creature enters with an additional +1/+1 counter"');
{
  const { g, put } = pod([['Biophagus', 'Island'], ['Biophagus'], ['Hill Giant']]);
  const me = g[0];
  const bp = put(me, 'Biophagus'); put(me, 'Island');
  const ob = put(g[1], 'Biophagus');
  const gb = put(me, 'Grizzly Bears', 'hand');
  const ok = cast(me, gb);
  check('Grizzly Bears paid with Biophagus\' G and an Island: one +1/+1 counter; no gap', ok && gb.zone === 'battlefield' && bp.tapped && pp(gb) === 1 && !gaps(me, 'Biophagus').length, [ok, gb.zone, bp.tapped, pp(gb), gaps(me, 'Biophagus')]);
  check("the opponent's Biophagus untapped; no counter on anything of theirs", !ob.tapped && g[1].bf.every(o => !pp(o)) && g[2].bf.every(o => !pp(o)));
}
console.log('Biophagus with Doubling Season: the extra counter is part of the one counter event it enters with (122.6, 614.1c): doubled to 2');
{
  const { g, put } = pod([['Biophagus', 'Island', 'Doubling Season'], ...others]);
  const me = g[0];
  put(me, 'Biophagus'); put(me, 'Island'); put(me, 'Doubling Season');
  const gb = put(me, 'Grizzly Bears', 'hand');
  const ok = cast(me, gb);
  check('Grizzly Bears enters with two +1/+1 counters', ok && gb.zone === 'battlefield' && pp(gb) === 2, [ok, gb.zone, pp(gb)]);
}
console.log('Biophagus: its mana spent on Lightning Bolt (not a creature spell): nothing to put a counter on');
{
  const { g, put } = pod([['Biophagus'], ...others]);
  const me = g[0];
  const bp = put(me, 'Biophagus');
  const lb = put(me, 'Lightning Bolt', 'hand');
  const ok = cast(me, lb);
  check('Lightning Bolt cast with Biophagus\' R; no counter anywhere; no gap', ok && lb.zone !== 'hand' && bp.tapped && me.bf.every(o => !pp(o)) && !gaps(me, 'Biophagus').length, [ok, lb.zone, bp.tapped, gaps(me, 'Biophagus')]);
}
console.log('Cabal Pit: "{T}: Add {B}. This land deals 1 damage to you." (filed as lose_life): 1 damage to its controller, as a painland');
{
  const { g, put } = pod([['Cabal Pit', 'Forest'], ['Cabal Pit'], ['Hill Giant']]);
  const me = g[0];
  const cp = put(me, 'Cabal Pit'); put(me, 'Forest');
  put(g[1], 'Cabal Pit');
  const l0 = me.you.life, l1 = g[1].you.life, l2 = g[2].you.life;
  const gb = put(me, 'Grizzly Bears', 'hand');
  const ok = cast(me, gb);
  check('Grizzly Bears cast from Cabal Pit and a Forest: I take 1 (life -1); no gap', ok && gb.zone === 'battlefield' && cp.tapped && me.you.life === l0 - 1 && !gaps(me, 'Cabal Pit').length, [ok, gb.zone, cp.tapped, l0, me.you.life, gaps(me, 'Cabal Pit')]);
  check('the other seats lose nothing', g[1].you.life === l1 && g[2].you.life === l2);
}
console.log('Cabal Pit: with two Forests to pay Grizzly Bears, the Pit stays untapped (no pain)');
{
  const { g, put } = pod([['Cabal Pit', 'Forest x2'], ...others]);
  const me = g[0];
  const cp = put(me, 'Cabal Pit'); put(me, 'Forest'); put(me, 'Forest');
  const l0 = me.you.life;
  const gb = put(me, 'Grizzly Bears', 'hand');
  const ok = cast(me, gb);
  check('two Forests pay; Cabal Pit untapped; life unchanged', ok && !cp.tapped && me.you.life === l0, [ok, cp.tapped, me.you.life, l0]);
}
console.log('Brotherhood Headquarters: "Spend this mana only to cast an Assassin spell or a spell that has freerunning, or to activate an ability of an Assassin source."');
{
  const { g, put } = pod([['Brotherhood Headquarters', 'Eagle Vision', 'Mountain x4'], ['Brotherhood Headquarters', 'Eagle Vision'], ['Hill Giant']]);
  const me = g[0];
  const hq = put(me, 'Brotherhood Headquarters');
  const lb = put(me, 'Lightning Bolt', 'hand');
  check('only the Headquarters: Lightning Bolt ({R}, not an Assassin, no freerunning) not castable', !me.castable(lb, 'hand'));
  for (let i = 0; i < 4; i++) put(me, 'Mountain');
  put(g[1], 'Brotherhood Headquarters');
  const ev = put(me, 'Eagle Vision', 'hand');
  const ok = cast(me, ev);
  check('Eagle Vision ({4}{U}, freerunning) cast: its {U} from the Headquarters, the four Mountains for {4}; no gap', ok && ev.zone !== 'hand' && hq.tapped && bf(me, 'Mountain').every(o => o.tapped) && !gaps(me, 'Brotherhood Headquarters').length, [ok, ev.zone, hq.tapped, gaps(me, 'Brotherhood Headquarters')]);
  check("the opponent's Headquarters untapped", g[1].bf.every(o => !o.tapped));
}
console.log('Brotherhood Headquarters: an Assassin creature spell (Achilles Davenport, {2}{U}{B}) takes its mana');
{
  const { g, put } = pod([['Brotherhood Headquarters', 'Achilles Davenport', 'Island', 'Mountain x2'], ...others]);
  const me = g[0];
  const hq = put(me, 'Brotherhood Headquarters'); put(me, 'Island'); put(me, 'Mountain'); put(me, 'Mountain');
  const ad = put(me, 'Achilles Davenport', 'hand');
  const ok = cast(me, ad);
  check('Achilles Davenport cast: {B} from the Headquarters', ok && ad.zone === 'battlefield' && hq.tapped, [ok, ad.zone, hq.tapped]);
}
console.log("Titans' Nest: \"Exile a card from your graveyard: Add {C}. Spend this mana only to cast a spell that's one or more colors without {X} in its mana cost.\"");
{
  const { g, put } = pod([["Titans' Nest", 'Sol Ring', 'Forest', 'Hill Giant'], ["Titans' Nest", 'Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  put(me, "Titans' Nest"); put(me, 'Forest');
  const hg = put(me, 'Hill Giant', 'graveyard');
  const og = put(g[1], 'Hill Giant', 'graveyard'); put(g[1], "Titans' Nest");
  const sr = put(me, 'Sol Ring', 'hand');
  me.bf.find(o => o.def.name === 'Forest').tapped = true; me.dirty();
  check('Sol Ring ({1}, colourless) can not be paid with the Nest', !me.castable(sr, 'hand'));
  me.bf.find(o => o.def.name === 'Forest').tapped = false; me.dirty();
  const gb = put(me, 'Grizzly Bears', 'hand');
  const ok = cast(me, gb);
  check('Grizzly Bears ({1}{G}) cast: the Forest for {G}, the Nest exiles Hill Giant from my graveyard for {1}; no gap', ok && gb.zone === 'battlefield' && hg.zone === 'exile' && !gaps(me, "Titans' Nest").length, [ok, gb.zone, hg.zone, gaps(me, "Titans' Nest")]);
  check("the opponent's graveyard untouched", og.zone === 'graveyard');
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
