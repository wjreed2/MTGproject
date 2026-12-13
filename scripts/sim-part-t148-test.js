#!/usr/bin/env node
'use strict';
// T148: block-trigger heads whose effect says "deal" / "dealt" (block-events.js readSpec cuts the head at its first comma) and
// the words:destroy / trigger pool shapes, played at three seats (me, op, op2). Rows: scripts/fixtures/parts/t148-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/t148-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Hill Giant', 'Craw Wurm', ...names])].map(n => Object.assign({}, row(n), { qty: 2 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => (x.def.name === name || x.def.name.split(' // ')[0] === name) && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const lands = (g, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
  return { t, g: t.games, put, lands };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const dmg = o => o.damage || 0;
// ag attacks: pairs [[attacker, defenderGame]]; blocks: Map(attacker -> [blockers]) declared by each defending seat
function combat(t, ag, pairs, blocks) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = h => { const m = new Map(); for (const [a, bs] of blocks || []) { const mine = bs.filter(b => b.home === h || h.bf.includes(b)); if (mine.length) m.set(a, mine); } return m; };
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) { a.sick = false; a.tapped = false; }
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush();
  if (process.env.DBG) for (const x of t.games) for (const l of x.log) console.log('    ' + x.name + ' ' + l.text);
}
module.exports = { pod, check, combat };
const life = g => g.map(x => x.you.life);

// ── Shape 1: "Whenever this creature becomes blocked by a creature, it deals N damage to that creature" (per blocker) ──
for (const [card, n] of [['Acolyte of the Inferno', 2], ['Kolaghan Aspirant', 1], ['Somberwald Vigilante', 1]]) {
  console.log(card + ' (per blocker, that creature): op attacks op2, op2 blocks with two creatures');
  const { t, g, put } = pod([['Hill Giant'], [card], ['Craw Wurm']]);
  const [me, op, op2] = g;
  const a = put(op, card); const b1 = put(op2, 'Craw Wurm'), b2 = put(op2, 'Hill Giant'); const mine = put(me, 'Hill Giant');
  combat(t, op, [[a, op2]], [[a, [b1, b2]]]);
  const fx = o => o.zone !== 'battlefield' || dmg(o) >= n;
  check(`each blocker took its ${n} (Craw Wurm ${dmg(b1)}, Hill Giant ${dmg(b2)} or dead), my creature none, no player hit`, fx(b1) && fx(b2) && dmg(mine) === 0 && life(g).join() === '40,40,40', [dmg(b1), dmg(b2), b2.zone, life(g)]);
  check('no gap', !gaps(op, card).length, gaps(op, card));
}
// ── Shape 2: "Whenever this creature becomes blocked, it deals N damage to each creature blocking it" ──
for (const [card, n, extra] of [['Battle-Scarred Goblin', 1], ["Trailblazer's Torch", 2, 'Raging Goblin']]) {
  console.log(card + ' (each creature blocking it): me attacks op2, op2 blocks with two, op\'s creature untouched');
  const { t, g, put, lands } = pod([[card, 'Raging Goblin'], ['Craw Wurm'], ['Craw Wurm']]);
  const [me, op, op2] = g;
  let a = put(me, card);
  if (extra) { const eq = a; a = put(me, extra); eq.attachedTo = a; me.flush(); }
  const b1 = put(op2, 'Craw Wurm'), b2 = put(op2, 'Hill Giant'), bystander = put(op, 'Craw Wurm');
  combat(t, me, [[a, op2]], [[a, [b1, b2]]]);
  check(`both blockers dealt ${n} by the trigger (Craw Wurm ${dmg(b1)}), op's Craw Wurm 0`, dmg(b1) >= n && (b2.zone !== 'battlefield' || dmg(b2) >= n) && dmg(bystander) === 0, [dmg(b1), dmg(b2), dmg(bystander)]);
}
// ── Shape 3: "it deals 1 damage to the player or planeswalker it's attacking" / "to defending player" ──
for (const card of ['Rakdos Roustabout', "Tormentor's Helm"]) {
  console.log(card + ': op attacks op2 (blocked): op2 loses 1, me none');
  const { t, g, put } = pod([['Hill Giant'], [card, 'Raging Goblin'], ['Craw Wurm']]);
  const [me, op, op2] = g;
  let a = put(op, card);
  if (card === "Tormentor's Helm") { const eq = a; a = put(op, 'Raging Goblin'); eq.attachedTo = a; op.flush(); }
  const b = put(op2, 'Craw Wurm');
  combat(t, op, [[a, op2]], [[a, [b]]]);
  check('op2 at 39, me and op at 40', life(g).join() === '40,40,39', life(g));
}
// ── Shape 4: "Whenever a creature blocks, this enchantment deals 1 damage to that creature's controller" ──
for (const card of ['Battle Strain', 'Heat of Battle']) {
  console.log(card + ' (on me): op attacks op2, op2 blocks: op2 (the blocker\'s controller) loses 1');
  const { t, g, put } = pod([[card], ['Hill Giant'], ['Craw Wurm']]);
  const [me, op, op2] = g;
  put(me, card); const a = put(op, 'Hill Giant'); const b = put(op2, 'Craw Wurm');
  combat(t, op, [[a, op2]], [[a, [b]]]);
  check('op2 at 39, me and op at 40', life(g).join() === '40,40,39', life(g));
}
// ── Shape 5: "Whenever this creature blocks a creature, this creature deals damage to that creature's controller equal to its power" ──
console.log('Meglonoth (op2 blocks op\'s attacker): op loses 6');
{
  const { t, g, put } = pod([['Hill Giant'], ['Hill Giant'], ['Meglonoth']]);
  const [me, op, op2] = g;
  const a = put(op, 'Hill Giant'); const b = put(op2, 'Meglonoth');
  combat(t, op, [[a, op2]], [[a, [b]]]);
  check('op at 34, me 40, op2 40', life(g).join() === '40,34,40', life(g));
}
console.log('Assembled Alphas blocked by op2\'s Hill Giant (me attacks): 3 to that creature and 3 to op2');
{
  const { t, g, put } = pod([['Assembled Alphas'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const a = put(me, 'Assembled Alphas'); const b = put(op2, 'Hill Giant');
  combat(t, me, [[a, op2]], [[a, [b]]]);
  check('Hill Giant dead, op2 at 37, op 40, me 40', b.zone !== 'battlefield' && life(g).join() === '40,40,37', [b.zone, life(g)]);
}
// ── Shape 6: prevention on block ──
console.log('Leery Fogbeast blocked: no combat damage at all that turn');
{
  const { t, g, put } = pod([['Leery Fogbeast'], ['Craw Wurm'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const a = put(me, 'Leery Fogbeast'), a2 = put(me, 'Hill Giant'); const b = put(op, 'Craw Wurm');
  combat(t, me, [[a, op], [a2, op2]], [[a, [b]]]);
  check('Fogbeast and Craw Wurm undamaged; op2 not hit by the unblocked Hill Giant', dmg(a) === 0 && dmg(b) === 0 && life(g).join() === '40,40,40', [dmg(a), dmg(b), life(g)]);
}
console.log('Ignoble Soldier blocked: it deals no combat damage; it still takes damage');
{
  const { t, g, put } = pod([['Ignoble Soldier'], ['Raging Goblin'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const a = put(me, 'Ignoble Soldier'); const b = put(op, 'Raging Goblin');
  combat(t, me, [[a, op]], [[a, [b]]]);
  check('Raging Goblin alive and undamaged, Soldier took 1', b.zone === 'battlefield' && dmg(b) === 0 && (dmg(a) === 1 || a.zone !== 'battlefield'), [b.zone, dmg(b), dmg(a)]);
}
console.log('Elite Javelineer blocks: 1 damage to target attacking creature (op attacks op2)');
{
  const { t, g, put } = pod([['Hill Giant'], ['Raging Goblin'], ['Elite Javelineer']]);
  const [me, op, op2] = g;
  const a1 = put(op, 'Raging Goblin'), a2 = put(op, 'Hill Giant'); const b = put(op2, 'Elite Javelineer'); const mine = put(me, 'Hill Giant');
  combat(t, op, [[a1, op2], [a2, op2]], [[a2, [b]]]);
  check('an attacking creature of op took the 1 (Raging Goblin died or Hill Giant hurt), mine untouched', (a1.zone !== 'battlefield' || dmg(a2) >= 1) && dmg(mine) === 0, [a1.zone, dmg(a2)]);
}
console.log('Laccolith Whelp blocked: may deal its power to target creature, then no combat damage');
{
  const { t, g, put } = pod([['Laccolith Whelp'], ['Hill Giant'], ['Raging Goblin']]);
  const [me, op, op2] = g;
  const a = put(me, 'Laccolith Whelp'); const b = put(op, 'Hill Giant'); const o2 = put(op2, 'Raging Goblin');
  combat(t, me, [[a, op]], [[a, [b]]]);
  check('no gap; trace shows the trigger', !gaps(me, 'Laccolith Whelp').length, gaps(me, 'Laccolith Whelp'));
}
console.log('Powerstone Minefield (op2\'s): op attacks: the attacker takes 2');
{
  const { t, g, put } = pod([['Hill Giant'], ['Hill Giant'], ['Powerstone Minefield']]);
  const [me, op, op2] = g;
  put(op2, 'Powerstone Minefield'); const a = put(op, 'Hill Giant');
  combat(t, op, [[a, me]], []);
  check('Hill Giant took 2; me hit for 3', dmg(a) === 2 && life(g).join() === '37,40,40', [dmg(a), life(g)]);
}

console.log('Assembled Alphas (op2\'s) blocks op\'s Hill Giant: 3 to the attacker and 3 to op (its controller)');
{
  const { t, g, put } = pod([['Hill Giant'], ['Hill Giant'], ['Assembled Alphas']]);
  const [me, op, op2] = g;
  const a = put(op, 'Hill Giant'); const b = put(op2, 'Assembled Alphas');
  combat(t, op, [[a, op2]], [[a, [b]]]);
  check('Hill Giant dead, op at 37, me 40, op2 40', a.zone !== 'battlefield' && life(g).join() === '40,37,40', [a.zone, life(g)]);
}
console.log('Simian Sling equipped creature (op) blocked by op2: op2 (the defending player) loses 1');
{
  const { t, g, put } = pod([['Hill Giant'], ['Simian Sling', 'Raging Goblin'], ['Craw Wurm']]);
  const [me, op, op2] = g;
  const eq = put(op, 'Simian Sling'); const a = put(op, 'Raging Goblin'); eq.attachedTo = a; op.flush(); const b = put(op2, 'Craw Wurm');
  combat(t, op, [[a, op2]], [[a, [b]]]);
  check('op2 at 39, me and op at 40', life(g).join() === '40,40,39', life(g));
}
console.log('Goblin Swine-Rider blocked: 2 damage to each attacking creature and each blocking creature (not to idle ones)');
{
  const { t, g, put } = pod([['Goblin Swine-Rider', 'Hill Giant'], ['Craw Wurm'], ['Craw Wurm']]);
  const [me, op, op2] = g;
  const a = put(me, 'Goblin Swine-Rider'), a2 = put(me, 'Hill Giant'); const b = put(op, 'Craw Wurm'); const idle = put(op2, 'Craw Wurm');
  combat(t, me, [[a, op], [a2, op2]], [[a, [b]]]);
  check('my attacking Hill Giant took 2, op2\'s idle Craw Wurm 0, op2 hit for 3 by the Hill Giant', dmg(a2) === 2 && dmg(idle) === 0 && life(g).join() === '40,40,37', [dmg(a2), dmg(idle), life(g)]);
}
console.log('Close Quarters (op\'s): op\'s creature becomes blocked by op2: 1 damage to any target (an opponent of op)');
{
  const { t, g, put } = pod([['Hill Giant'], ['Close Quarters', 'Hill Giant'], ['Craw Wurm']]);
  const [me, op, op2] = g;
  put(op, 'Close Quarters'); const a = put(op, 'Hill Giant'); const b = put(op2, 'Craw Wurm');
  combat(t, op, [[a, op2]], [[a, [b]]]);
  const hit = 120 - life(g).reduce((x, y) => x + y, 0);
  check('op not hit; one damage went to me, op2 or a creature of theirs', op.you.life === 40 && (hit === 1 || dmg(b) >= 1 || b.zone !== 'battlefield' || me.bf.some(o => dmg(o) === 1)), life(g));
  check('no gap', !gaps(op, 'Close Quarters').length, gaps(op, 'Close Quarters'));
}
console.log('Time Elemental attacks (me): at end of combat it is sacrificed and deals 5 damage to me');
{
  const { t, g, put } = pod([['Time Elemental'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const a = put(me, 'Time Elemental');
  combat(t, me, [[a, op]], []);
  check('Time Elemental gone, me at 35, op at 40 (Time Elemental 0 power), op2 40', a.zone !== 'battlefield' && life(g).join() === '35,40,40', [a.zone, life(g)]);
}
console.log('Goblin Snowman blocks: no combat damage to or by it');
{
  const { t, g, put } = pod([['Hill Giant'], ['Craw Wurm'], ['Goblin Snowman']]);
  const [me, op, op2] = g;
  const a = put(op, 'Craw Wurm'); const b = put(op2, 'Goblin Snowman');
  combat(t, op, [[a, op2]], [[a, [b]]]);
  check('Snowman alive and undamaged, Craw Wurm undamaged', b.zone === 'battlefield' && dmg(b) === 0 && dmg(a) === 0, [b.zone, dmg(b), dmg(a)]);
}

// ── words:destroy: the data's note on the trigger's object ("that creature (the blocker)", "it (the entering permanent)") ──
console.log('Evil Eye of Urborg (op\'s) blocked by op2\'s Craw Wurm: the blocker is destroyed; the bystanders are not');
{
  const { t, g, put } = pod([['Hill Giant'], ['Evil Eye of Urborg'], ['Craw Wurm']]);
  const [me, op, op2] = g;
  const a = put(op, 'Evil Eye of Urborg'); const b = put(op2, 'Craw Wurm'); const idle = put(op2, 'Hill Giant'); const mine = put(me, 'Craw Wurm');
  combat(t, op, [[a, op2]], [[a, [b]]]);
  check('op2\'s Craw Wurm destroyed by the trigger (before damage: Evil Eye alive), op2\'s Hill Giant and my Craw Wurm alive', b.zone !== 'battlefield' && a.zone === 'battlefield' && idle.zone === 'battlefield' && mine.zone === 'battlefield', [b.zone, a.zone, idle.zone]);
  check('no gap', !gaps(op, 'Evil Eye of Urborg').length, gaps(op, 'Evil Eye of Urborg'));
}
console.log('Phyrexian Reaper (me) blocked by a green and a non-green creature: only the green one is destroyed');
{
  const { t, g, put } = pod([['Phyrexian Reaper'], ['Llanowar Elves', 'Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const a = put(me, 'Phyrexian Reaper'); const elf = put(op, 'Llanowar Elves'), hg = put(op, 'Hill Giant');
  combat(t, me, [[a, op]], [[a, [elf, hg]]]);
  check('Llanowar Elves in the graveyard; the trace names the destroy of Llanowar Elves only', elf.zone === 'graveyard' && me.log.some(l => /destroy Llanowar Elves/.test(l.text)) && !me.log.some(l => /destroy Hill Giant/.test(l.text)), me.log.map(l => l.text).filter(x => /destroy/.test(x)));
}
console.log('Dread (me): op\'s creature deals combat damage to me: that creature is destroyed; op2\'s attacker into op is not');
{
  const { t, g, put } = pod([['Dread'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  put(me, 'Dread'); const a = put(op, 'Hill Giant');
  combat(t, op, [[a, me]], []);
  check('me at 37; op\'s Hill Giant destroyed', me.you.life === 37 && a.zone === 'graveyard', [me.you.life, a.zone]);
  const b = put(op2, 'Hill Giant');
  combat(t, op2, [[b, op]], []);
  check('op2\'s Hill Giant hit op (37) and stays', op.you.life === 37 && b.zone === 'battlefield', [op.you.life, b.zone]);
}
console.log('Suleiman\'s Legacy (op): a Djinn entering under op2 is destroyed; a Hill Giant is not');
{
  const { t, g, put } = pod([['Hill Giant'], ["Suleiman's Legacy"], ['Mahamoti Djinn']]);
  const [me, op, op2] = g;
  put(op, "Suleiman's Legacy");
  const dj = put(op2, 'Mahamoti Djinn'); const hg = put(me, 'Hill Giant'); t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } op.flush();
  check('Mahamoti Djinn in op2\'s graveyard, my Hill Giant on the battlefield', dj.zone === 'graveyard' && hg.zone === 'battlefield', [dj.zone, hg.zone]);
}

// ── words:trigger:cast_spell: "Whenever you cast a creature spell that has an Adventure" ──
const resolveAll = t => { t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };
for (const [card, how] of [['Edgewall Innkeeper', 'draw'], ['Garenbrig Squire', 'pump'], ['Wandermare', 'counter']]) {
  console.log(card + ' (me): my Bonecrusher Giant (creature half) triggers it; my Hill Giant and op\'s Bonecrusher do not');
  const { t, g, put, lands } = pod([[card, 'Bonecrusher Giant // Stomp', 'Hill Giant'], ['Bonecrusher Giant // Stomp'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const src = put(me, card); lands(me, 'Mountain', 8);
  const state = () => how === 'draw' ? me.you.hand.length : how === 'pump' ? me.chars(src).power : ((src.counters || {})['+1/+1'] || 0);
  const s0 = state();
  const hg = put(me, 'Hill Giant', 'hand'); const s1 = how === 'draw' ? state() : s0; me.cast(hg, me.castable(hg, 'hand')); resolveAll(t); me.flush();
  check('Hill Giant: no trigger', state() === s1 - (how === 'draw' ? 1 : 0), [state(), s1]);
  lands(op, 'Mountain', 4); t.active = op; const ob = put(op, 'Bonecrusher Giant // Stomp', 'hand'); const s2 = state();
  const oi = op.castable(ob, 'hand'); if (oi) { op.cast(ob, oi); resolveAll(t); op.flush(); }
  check('op\'s Bonecrusher Giant: no trigger for me', state() === s2, [state(), s2, !!oi]);
  t.active = me; const bg = put(me, 'Bonecrusher Giant // Stomp', 'hand'); const s3 = state() - (how === 'draw' ? 1 : 0);
  const bi = me.castable(bg, 'hand'); me.cast(bg, bi); resolveAll(t); me.flush();
  check('my Bonecrusher Giant creature spell: one trigger (' + how + ')', bg.zone === 'battlefield' && state() === s3 + 1, [bg.zone, state(), s3]);
  check('no gap', !gaps(me, card).length, gaps(me, card));
}

// ── words:trigger:state_trigger (603.8): "When you control no snow lands / a Dwarf / a creature with toughness 2 or less" ──
const settle = (t, g) => { for (let i = 0; i < 4; i++) { for (const x of g) { x.flush(); x.stateTriggers && x.stateTriggers(); } resolveAll(t); } };
console.log('Ronom Serpent (op): stays with op\'s Snow-Covered Island; another seat\'s snow land does not count; sacrificed when op has none');
{
  const { t, g, put } = pod([['Snow-Covered Island'], ['Ronom Serpent', 'Snow-Covered Island'], ['Snow-Covered Island']]);
  const [me, op, op2] = g;
  const isl = put(op, 'Snow-Covered Island'); const rs = put(op, 'Ronom Serpent'); put(me, 'Snow-Covered Island'); put(op2, 'Snow-Covered Island'); settle(t, g);
  check('Ronom Serpent stays while op controls a snow land', rs.zone === 'battlefield', rs.zone);
  op.move(isl, 'graveyard'); settle(t, g);
  check('op\'s snow land gone (me and op2 still have one): Ronom Serpent sacrificed', rs.zone === 'graveyard', rs.zone);
}
console.log('Goblins of the Flarg (op2): sacrificed when op2 controls a Dwarf, not when op does');
{
  const { t, g, put } = pod([['Hill Giant'], ['Dwarven Blastminer'], ['Goblins of the Flarg', 'Dwarven Blastminer']]);
  const [me, op, op2] = g;
  const gf = put(op2, 'Goblins of the Flarg'); put(op, 'Dwarven Blastminer'); settle(t, g);
  check('op\'s Dwarf: Goblins of the Flarg stays', gf.zone === 'battlefield', gf.zone);
  put(op2, 'Dwarven Blastminer'); settle(t, g);
  check('op2\'s own Dwarf: sacrificed', gf.zone === 'graveyard', gf.zone);
}
console.log('Endangered Armodon (me): sacrificed when I control a creature with toughness 2 or less; op\'s does not count');
{
  const { t, g, put } = pod([['Endangered Armodon', 'Raging Goblin'], ['Raging Goblin'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const ea = put(me, 'Endangered Armodon'); put(op, 'Raging Goblin'); put(me, 'Hill Giant'); settle(t, g);
  check('op\'s 1/1 and my 3/3: Armodon stays', ea.zone === 'battlefield', ea.zone);
  put(me, 'Raging Goblin'); settle(t, g);
  check('my 1/1: Armodon sacrificed', ea.zone === 'graveyard', ea.zone);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
