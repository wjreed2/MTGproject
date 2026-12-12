#!/usr/bin/env node
'use strict';
// T104: play-only gaps of verified cards: mana abilities with no {T} or a cost other than {T} (Game#sources), made real.
// Real rows and CardIRs from scripts/fixtures/parts/t104-cards.json; three seats; each row pays a real spell's cost.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/t104-cards.json').cards;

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
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const cast = (g, o) => { const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return !!info; };
const others = [['Hill Giant'], ['Hill Giant']];

console.log('Boreal Druid: "{T}: Add {C}." (the data lost the {T}): taps for {C}, once');
{
  const { g, put } = pod([['Boreal Druid'], ...others]);
  const me = g[0];
  const bd = put(me, 'Boreal Druid'); const orn = put(me, 'Ornithopter', 'hand');
  const ok = cast(me, orn);
  check('Ornithopter ({0}) cast: nothing tapped', ok && !bd.tapped, [ok, bd.tapped]);
  const gb = put(me, 'Grizzly Bears', 'hand');
  check('Grizzly Bears ({1}{G}) with only the Druid: not castable (one {C})', !me.castable(gb, 'hand'));
  const rg = put(me, 'Raging Goblin', 'hand');
  check('Raging Goblin ({R}): not castable from {C}', !me.castable(rg, 'hand'));
  me.move(rg, 'library');
  const wd = put(me, 'Wind Drake', 'hand'); put(me, 'Island'); put(me, 'Island');
  const ok2 = cast(me, wd);
  check('Wind Drake ({2}{U}) with two Islands + the Druid: cast, the Druid tapped; no gap', ok2 && bd.tapped && !gaps(me, 'Boreal Druid').length, [ok2, bd.tapped, gaps(me, 'Boreal Druid')]);
}
console.log('Treasonous Ogre: "Pay 3 life: Add {R}." no {T}: life paid as the mana is used, the Ogre stays untapped');
{
  const { g, put } = pod([['Treasonous Ogre', 'Raging Goblin', 'Lightning Bolt'], ...others]);
  const me = g[0];
  const og = put(me, 'Treasonous Ogre'); og.sick = true;
  const rg = put(me, 'Raging Goblin', 'hand'); const l0 = me.you.life, o1 = g[1].you.life, o2 = g[2].you.life;
  const ok = cast(me, rg);
  check('Raging Goblin ({R}) paid with the summoning-sick Ogre: 3 life paid by its controller only, the Ogre untapped; no gap', ok && me.you.life === l0 - 3 && !og.tapped && g[1].you.life === o1 && g[2].you.life === o2 && !gaps(me, 'Treasonous Ogre').length, [ok, l0 - me.you.life, og.tapped, gaps(me, 'Treasonous Ogre')]);
  me.you.life = 14;
  const lb = put(me, 'Lightning Bolt', 'hand');
  check('at 14 life the AI does not pay 3 life for mana (keeps a margin): Lightning Bolt not castable', !me.castable(lb, 'hand'));
}
console.log('Skirge Familiar: "Discard a card: Add {B}." a card from hand is discarded as the mana is used');
{
  const { g, put } = pod([['Skirge Familiar', 'Grizzly Bears', 'Hill Giant', 'Raging Goblin'], ...others]);
  const me = g[0];
  const sf = put(me, 'Skirge Familiar');
  for (const o of me.you.hand.slice()) me.move(o, 'library');
  const gb = put(me, 'Grizzly Bears', 'hand'); put(me, 'Swamp');
  check('only the spell in hand: the Familiar has no card to discard, Grizzly Bears ({1}{G}) not castable', !me.castable(gb, 'hand'));
  me.move(gb, 'library');
  const hg = put(me, 'Hill Giant', 'hand'), rg = put(me, 'Raging Goblin', 'hand');
  me.move(me.bf.find(o => o.def.name === 'Swamp'), 'library'); put(me, 'Mountain');
  // Raging Goblin ({R}) from the Mountain; then cast Hill Giant? needs 4. Pay a {1} spell with the Familiar: Ornithopter has none.
  const ok = cast(me, rg);
  check('Raging Goblin ({R}) uses the Mountain, not a discard', ok && hg.zone === 'hand' && me.you.graveyard.length === 0, [ok, hg.zone]);
  const bears = put(me, 'Grizzly Bears', 'hand');
  for (const o of me.bf) o.tapped = false;
  put(me, 'Forest');
  const ok2 = cast(me, bears);
  check('Grizzly Bears ({1}{G}): Forest + {B} from the Familiar, Hill Giant discarded; no gap', ok2 && hg.zone === 'graveyard' && !sf.tapped && !gaps(me, 'Skirge Familiar').length, [ok2, hg.zone, gaps(me, 'Skirge Familiar')]);
}
console.log('Three Tree Mascot: "{1}: Add one mana of any color. Activate only once each turn." no {T}; once a turn');
{
  const { g, put } = pod([['Three Tree Mascot', 'Raging Goblin', 'Lightning Bolt', 'Wind Drake'], ...others]);
  const me = g[0];
  const tm = put(me, 'Three Tree Mascot'); tm.sick = true; put(me, 'Island');
  const rg = put(me, 'Raging Goblin', 'hand');
  const ok = cast(me, rg);
  check('Raging Goblin ({R}) from an Island through the summoning-sick Mascot: cast, Mascot untapped; no gap', ok && !tm.tapped && !gaps(me, 'Three Tree Mascot').length, [ok, tm.tapped, gaps(me, 'Three Tree Mascot')]);
  for (const o of me.bf) o.tapped = false;
  const lb = put(me, 'Lightning Bolt', 'hand'); me.dirty();
  check('…the same turn, a second time: Lightning Bolt ({R}) not castable (once each turn)', !me.castable(lb, 'hand'));
  me.turnKey = 'y2'; me.dirty();
  check('…next turn: castable again', !!me.castable(lb, 'hand'));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
