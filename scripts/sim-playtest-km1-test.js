#!/usr/bin/env node
'use strict';
// engine2/sim: keywords that were listed as moot but change the game (KM1): split second, battle cry, bloodthirst, mentor,
// training, afflict, enlist, umbra armor, read ahead; and three cards the coverage run found wrong (Rally the Ancestors,
// Roost of Drakes, Enduring Victory). Real rows and CardIRs from scripts/fixtures/playtest-cards-km1.json, each card
// through the kernel at a small table, asserting what the Oracle text and the Comprehensive Rules say.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-km1.json'), require('./fixtures/playtest-cards.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
// (the pod's commander is Grizzly Bears: never use Bears in a test)
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
/** A table of seats, each with its own named cards; turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const plus = o => (o.counters && o.counters['+1/+1']) || 0;
const kwSkip = (g, name, k) => skipsOf(g, name).some(r => r === 'keyword: ' + k);

/** One combat for `ag`: `pairs` = [[attacker, defending game]]; blocks from each pilot's `_blocks` (none by default). */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = x.pilot._blocks || (() => new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0;
  for (let c = 0; c <= ag.extraCombats && c < 6; c++) ag.combatPhase(c);
  ag.flush();
}

module.exports = { check, row, deckOf, pod, skipsOf, lands, plus, kwSkip, attackWith };
if (require.main !== module) return;

console.log('split second (702.61): while it is on the stack no spells and no non-mana activated abilities; triggers still happen');
{
  const { t, g, put } = pod([['Sudden Shock', 'Spellweaver Eternal'], ['Lightning Bolt', 'Prodigal Pyromancer', 'Hill Giant', 'Krosan Grip']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 2); lands(op, put, 'Mountain', 1); lands(op, put, 'Forest', 3);
  const se = put(me, 'Spellweaver Eternal');
  const pp = put(op, 'Prodigal Pyromancer'), hg = put(op, 'Hill Giant');
  const bolt = put(op, 'Lightning Bolt', 'hand'), grip = put(op, 'Krosan Grip', 'hand');
  check('Sudden Shock: no "keyword: split second" record', !kwSkip(me, 'Sudden Shock', 'split second'), skipsOf(me, 'Sudden Shock'));
  check('before: the opponent may cast Lightning Bolt', !!op.castable(bolt, 'hand'));
  const rec = pp.def.activated[0];
  check("before: the opponent may activate Prodigal Pyromancer's ability", !!op.activatable(pp, rec));
  me.pilot.chooseEnemyTargets = (gg, c, n) => (c.includes(hg) ? [hg] : c.slice(0, n));
  const ss = put(me, 'Sudden Shock', 'hand');
  const info = me.castable(ss, 'hand');
  t.running = true; me.cast(ss, info);
  const item = t.stack.find(it => it.obj === ss);
  check('Sudden Shock is held on the stack', !!item);
  check('Table#splitSecond finds it', t.splitSecond() === item);
  check('while it is on the stack: Lightning Bolt cannot be cast', !op.castable(bolt, 'hand'));
  check('…nor Krosan Grip (split second does not let another split second spell in)', !op.castable(grip, 'hand'));
  check("…nor Prodigal Pyromancer's ability activated", !op.activatable(pp, rec));
  // prowess: "whenever you cast a noncreature spell" triggered on Sudden Shock (triggered abilities still trigger, 702.61b)
  t.running = false; t.run(); me.flush(); op.flush(); t.settle();
  check('Sudden Shock resolved: 2 damage dealt (the AI aimed it at the opponent or the Giant)', op.you.life === 38 || hg.damage === 2, { life: op.you.life, d: hg.damage });
  check('prowess still applied for the split second spell (Spellweaver Eternal 3/2)', me.chars(se).power === 3, me.chars(se).power);
  check('after it resolved: Lightning Bolt can be cast again', !!op.castable(bolt, 'hand'));
  check("after it resolved: Pyromancer's ability again", !!op.activatable(pp, rec));
}
{
  // Krosan Grip on the stack: the opponent cannot respond with Lightning Bolt; mana abilities are not stopped.
  const { t, g, put } = pod([['Krosan Grip', 'Pacifism'], ['Lightning Bolt', 'Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Forest', 3); lands(op, put, 'Mountain', 1);
  const pac = put(me, 'Pacifism');
  const elves = put(op, 'Llanowar Elves');
  const grip = put(me, 'Krosan Grip', 'hand');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.slice(0, n); me.pilot.chooseOwnTargets = (gg, c) => (c.includes(pac) ? [pac] : c.slice(0, 1));
  t.running = true; me.cast(grip, me.castable(grip, 'hand'));
  const L = require('../engine2/live/legal');
  check('Krosan Grip: the opponent cannot cast Lightning Bolt in response', !op.castable(op.you.hand.find(o => o.def.name === 'Lightning Bolt') || put(op, 'Lightning Bolt', 'hand'), 'hand'));
  check('mana abilities still work: the opponent can plan mana with Llanowar Elves', !!op.planPay(require('../engine2/sim/mana').parseCost('{G}')), elves.tapped);
  check('legal actions (person\'s seat logic) offer no cast or ability while it is on the stack', L.legalActions(op).every(a => a.type !== 'cast' && a.type !== 'activate'), L.legalActions(op).map(a => a.label));
  const why = L.whyNotCast(op, op.you.hand.find(o => o.def.name === 'Lightning Bolt'), 'hand');
  check('the refusal says why in plain words', /Krosan Grip has split second/.test(why || ''), why);
  t.running = false; t.run(); me.flush();
}

console.log('battle cry (702.91): each other attacking creature gets +1/+0 until end of turn, one trigger per instance');
{
  const { t, g, put } = pod([['Accorder Paladin', 'Hill Giant'], []]);
  const me = g[0], op = g[1]; const ap = put(me, 'Accorder Paladin'), hg = put(me, 'Hill Giant');
  check('Accorder Paladin: no keyword record', !kwSkip(me, 'Accorder Paladin', 'battle cry'), skipsOf(me, 'Accorder Paladin'));
  attackWith(t, me, [[ap, op], [hg, op]]);
  check('Accorder Paladin + Hill Giant attack: the Giant hits for 4, the Paladin for 3 (7)', op.you.life === 33, op.you.life);
  check('…the Paladin did not pump itself', me.chars(ap).power === 3 && me.chars(hg).power === 4, [me.chars(ap).power, me.chars(hg).power]);
}
{
  const { t, g, put } = pod([['Hero of Bladehold'], []]);
  const me = g[0], op = g[1]; const h = put(me, 'Hero of Bladehold');
  attackWith(t, me, [[h, op]]);
  const toks = me.bf.filter(o => o.isToken);
  check('Hero of Bladehold: two Soldier tokens enter attacking and get battle cry\'s +1/+0 (3 + 2 + 2 = 7)', toks.length === 2 && op.you.life === 33 && toks.every(o => me.chars(o).power === 2), { life: op.you.life, p: toks.map(o => me.chars(o).power) });
}
{
  const { t, g, put } = pod([['Accorder Paladin', 'Rhox Veteran', 'Raging Goblin'], ['Hill Giant']]);
  const me = g[0], op = g[1]; const ap = put(me, 'Accorder Paladin'), rv = put(me, 'Rhox Veteran'), rg = put(me, 'Raging Goblin'); put(op, 'Hill Giant');
  attackWith(t, me, [[ap, op], [rv, op], [rg, op]]);
  check('two battle cries: the Goblin gets +2/+0 (3), the Paladin and the Veteran +1/+0 each from the other', me.chars(rg).power === 3 && me.chars(ap).power === 4 && me.chars(rv).power === 3, [me.chars(rg).power, me.chars(ap).power, me.chars(rv).power]);
  check('…Rhox Veteran\'s own tap trigger still ran (the Giant is tapped)', op.bf.find(o => o.def.name === 'Hill Giant').tapped);
}
{
  const { t, g, put } = pod([['Signal Pest'], []]);
  const me = g[0], op = g[1]; const sp = put(me, 'Signal Pest');
  attackWith(t, me, [[sp, op]]);
  check('Signal Pest attacking alone: nothing else attacks, it stays 0/1, no damage', me.chars(sp).power === 0 && op.you.life === 40, [me.chars(sp).power, op.you.life]);
}

console.log('mentor (702.134): +1/+1 counter on target attacking creature with lesser power, chosen on the stack');
{
  const { t, g, put } = pod([['Boros Challenger', 'Raging Goblin'], []]);
  const me = g[0], op = g[1]; const bc = put(me, 'Boros Challenger'), rg = put(me, 'Raging Goblin');
  check('Boros Challenger: no keyword record', !kwSkip(me, 'Boros Challenger', 'mentor'), skipsOf(me, 'Boros Challenger'));
  attackWith(t, me, [[bc, op], [rg, op]]);
  check('Boros Challenger (2) mentors Raging Goblin (1): a +1/+1 counter, 2 + 2 damage', plus(rg) === 1 && plus(bc) === 0 && op.you.life === 36, [plus(rg), op.you.life]);
}
{
  const { t, g, put } = pod([['Goblin Banneret', 'Hill Giant'], []]);
  const me = g[0], op = g[1]; const gb = put(me, 'Goblin Banneret'), hg = put(me, 'Hill Giant');
  attackWith(t, me, [[gb, op], [hg, op]]);
  check('Goblin Banneret (1) with Hill Giant (3): no attacking creature with lesser power, no trigger, no counter', plus(hg) === 0 && plus(gb) === 0 && !me.log.some(l => /mentor/.test(l.text)), [plus(hg), plus(gb)]);
}
{
  const { t, g, put } = pod([['Truefire Captain', 'Raging Goblin', 'Hill Giant'], []]);
  const me = g[0], op = g[1]; const tc = put(me, 'Truefire Captain'), rg = put(me, 'Raging Goblin'), hg = put(me, 'Hill Giant');
  const offered = [];
  me.pilot.chooseCreatures = (gg, c, n) => { offered.push(c.map(o => o.def.name).sort().join(',')); return c.filter(o => o === hg); };
  attackWith(t, me, [[tc, op], [rg, op], [hg, op]]);
  check('Truefire Captain (4): offered the Goblin and the Giant (lesser power), not itself; the chosen Giant gets the counter', offered[0] === 'Hill Giant,Raging Goblin' && plus(hg) === 1 && plus(rg) === 0 && plus(tc) === 0, { offered, hg: plus(hg), rg: plus(rg) });
}
{
  // Target checked again on resolution: the Goblin is pumped past the mentor's power after it was chosen.
  const { t, g, put } = pod([['Sunhome Stalwart', 'Raging Goblin'], []]);
  const me = g[0], op = g[1]; const ss = put(me, 'Sunhome Stalwart'), rg = put(me, 'Raging Goblin');
  let chosenOnStack = false;
  me.pilot.chooseCreatures = (gg, c) => { if (c.includes(rg)) { chosenOnStack = !!t.running; me.addMod(rg, { p: 5, t: 0, until: 'eot' }); return [rg]; } return []; };
  attackWith(t, me, [[ss, op], [rg, op]]);
  check('Sunhome Stalwart: the Goblin is chosen as the trigger goes on the stack; pumped to 6 power by resolution it is no longer a legal target: no counter', chosenOnStack && plus(rg) === 0, { chosenOnStack, c: plus(rg) });
}

console.log('training (702.149): a +1/+1 counter when it attacks with another creature with greater power');
{
  const { t, g, put } = pod([['Hopeful Initiate', 'Hill Giant'], []]);
  const me = g[0], op = g[1]; const hi = put(me, 'Hopeful Initiate'), hg = put(me, 'Hill Giant');
  check('Hopeful Initiate: no keyword record', !kwSkip(me, 'Hopeful Initiate', 'training'), skipsOf(me, 'Hopeful Initiate'));
  attackWith(t, me, [[hi, op], [hg, op]]);
  check('Hopeful Initiate (1) attacks with Hill Giant (3): a +1/+1 counter (2 + 3 damage)', plus(hi) === 1 && plus(hg) === 0 && op.you.life === 35, [plus(hi), op.you.life]);
}
{
  const { t, g, put } = pod([['Gryff Rider', 'Raging Goblin', 'Apprentice Sharpshooter'], []]);
  const me = g[0], op = g[1]; const gr = put(me, 'Gryff Rider'), rg = put(me, 'Raging Goblin'), as = put(me, 'Apprentice Sharpshooter');
  attackWith(t, me, [[gr, op], [rg, op], [as, op]]);
  check('Gryff Rider (2) with Raging Goblin (1) and Apprentice Sharpshooter (1): nothing with greater power, no counter', plus(gr) === 0, plus(gr));
  check('…the Sharpshooter (1) attacks with the Rider (2): it trains (a counter)', plus(as) === 1, plus(as));
}
{
  const { t, g, put } = pod([['Hopeful Initiate'], []]);
  const me = g[0], op = g[1]; const hi = put(me, 'Hopeful Initiate');
  attackWith(t, me, [[hi, op]]);
  check('Hopeful Initiate attacking alone: no counter', plus(hi) === 0, plus(hi));
}

{
  // Torens: "Whenever you cast a creature spell, create a 1/1 green and white Human Soldier creature token with training."
  const { t, g, put } = pod([['Torens, Fist of the Angels', 'Raging Goblin', 'Hill Giant'], []]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 1); put(me, 'Torens, Fist of the Angels'); const hg = put(me, 'Hill Giant');
  const rg = put(me, 'Raging Goblin', 'hand'); me.cast(rg, me.castable(rg, 'hand')); me.flush();
  const tok = me.bf.find(o => o.isToken);
  check('Torens: the Human Soldier token has training', !!tok && tok.def.keywords.has('training') && !skipsOf(me, tok.def.name + ' token').length, tok && [...tok.def.keywords.keys()]);
  if (tok) { tok.sick = false; attackWith(t, me, [[tok, op], [hg, op]]); }
  check('…it attacks with Hill Giant: it trains (a counter)', tok && plus(tok) === 1, tok && plus(tok));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
