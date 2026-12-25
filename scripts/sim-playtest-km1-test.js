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

console.log('bloodthirst (702.54): enters with N +1/+1 counters if an opponent was dealt damage this turn');
const castFrom = (g, put, name, opts) => { const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info, opts); g.flush(); } return { o, info }; };
{
  const { t, g, put } = pod([['Scab-Clan Mauler', 'Gristleback'], []]);
  const me = g[0]; lands(me, put, 'Mountain', 2); lands(me, put, 'Forest', 3);
  check('Scab-Clan Mauler: no keyword record', !kwSkip(me, 'Scab-Clan Mauler', 'bloodthirst'), skipsOf(me, 'Scab-Clan Mauler'));
  me.damageYou(2, null);
  const { o } = castFrom(me, put, 'Scab-Clan Mauler');
  check('no opponent was dealt damage (only I was): Scab-Clan Mauler enters as a 1/1', o.zone === 'battlefield' && plus(o) === 0, plus(o));
}
{
  const { t, g, put } = pod([['Scab-Clan Mauler', 'Shock'], []]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 3); lands(me, put, 'Forest', 1);
  castFrom(me, put, 'Shock');
  check('Shock hit the opponent', op.you.life === 38, op.you.life);
  const { o } = castFrom(me, put, 'Scab-Clan Mauler');
  check('…then Scab-Clan Mauler (bloodthirst 2) enters with two +1/+1 counters (3/3)', plus(o) === 2 && me.chars(o).power === 3, plus(o));
}
{
  const { t, g, put } = pod([['Gristleback'], ['Hill Giant']]);
  const me = g[0], op = g[1]; lands(me, put, 'Forest', 3); const hg = put(op, 'Hill Giant');
  me.damageCreature(hg, 2, null);
  const { o } = castFrom(me, put, 'Gristleback');
  check("damage only to an opponent's creature: Gristleback enters without a counter", plus(o) === 0, plus(o));
}
{
  const { t, g, put } = pod([['Duskhunter Bat', 'Raging Goblin'], []]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 2); const rg = put(me, 'Raging Goblin');
  attackWith(t, me, [[rg, op]]);
  me.phase = 'main2';
  const { o } = castFrom(me, put, 'Duskhunter Bat');
  check('combat damage to an opponent: Duskhunter Bat cast after combat enters with a +1/+1 counter', op.you.life === 39 && plus(o) === 1, [op.you.life, plus(o)]);
}

{
  // Bloodthirst X (702.54c): X = the damage dealt to your opponents this turn (two opponents: 2 + 3).
  const { t, g, put } = pod([['Petrified Wood-Kin'], [], []]);
  const me = g[0]; lands(me, put, 'Forest', 7);
  me.damageOpp(me.opps[0], 2, { damage: true, src: null }); me.damageOpp(me.opps[1], 3, { damage: true, src: null });
  const { o } = castFrom(me, put, 'Petrified Wood-Kin');
  check('Petrified Wood-Kin (bloodthirst X): 5 damage to opponents this turn, enters with five +1/+1 counters', !kwSkip(me, 'Petrified Wood-Kin', 'bloodthirst') && plus(o) === 5, [plus(o), skipsOf(me, 'Petrified Wood-Kin')]);
}
{
  const { t, g, put } = pod([['Bloodlord of Vaasgoth'], []]);
  const me = g[0]; put(me, 'Bloodlord of Vaasgoth');
  // T114: read and played (a Vampire spell cast after an opponent was dealt damage enters with 3 counters: scripts/sim-part-t114-test.js)
  const bl = me.bf.find(o => o.def.name === 'Bloodlord of Vaasgoth'), gk = bl.def.triggers.flatMap(r => (r.a.effects || []).map(e => [e, r.a])).find(([e]) => e.op === 'grant_keyword');
  check('Bloodlord of Vaasgoth ("it gains bloodthirst 3" on a spell): read as spell_gains bloodthirst 3, no gap', !skipsOf(me, 'Bloodlord of Vaasgoth').some(r => /bloodthirst/.test(r)) && gk && require('../engine2/sim/read/grant_keyword').read(gk[0], gk[1], bl.def).form === 'spell_gains' && gk[0].rd.n === 3, [skipsOf(me, 'Bloodlord of Vaasgoth'), gk && gk[0].rd]);
}

console.log('afflict (702.130): whenever it becomes blocked, the defending player loses N life');
{
  const { t, g, put } = pod([['Khenra Eternal'], ['Hill Giant']]);
  const me = g[0], op = g[1]; const ke = put(me, 'Khenra Eternal'); const hg = put(op, 'Hill Giant');
  check('Khenra Eternal: no keyword record', !kwSkip(me, 'Khenra Eternal', 'afflict'), skipsOf(me, 'Khenra Eternal'));
  op.pilot._blocks = (dg, atts) => new Map([[atts[0], [hg]]]);
  attackWith(t, me, [[ke, op]]);
  check('Khenra Eternal blocked by Hill Giant: the defending player loses 1 life', op.you.life === 39, op.you.life);
}
{
  const { t, g, put } = pod([['Khenra Eternal'], []]);
  const me = g[0], op = g[1]; const ke = put(me, 'Khenra Eternal');
  attackWith(t, me, [[ke, op]]);
  check('Khenra Eternal unblocked: only its 2 combat damage', op.you.life === 38, op.you.life);
}
{
  const { t, g, put } = pod([['Eternal of Harsh Truths', 'Spellweaver Eternal'], ['Hill Giant', 'Craw Wurm'], []]);
  const me = g[0], op = g[1], op2 = g[2]; const eh = put(me, 'Eternal of Harsh Truths'), sw = put(me, 'Spellweaver Eternal'); const hg = put(op, 'Hill Giant'), cw = put(op, 'Craw Wurm');
  op.pilot._blocks = (dg, atts) => new Map(atts.map(a => [a, [a === eh ? hg : cw]]));
  const hand0 = me.you.hand.length;
  attackWith(t, me, [[eh, op], [sw, op]]);
  check('Eternal of Harsh Truths and Spellweaver Eternal both blocked: the defending player loses 2 + 2; the other opponent nothing', op.you.life === 36 && op2.you.life === 40, [op.you.life, op2.you.life]);
  check('…Eternal of Harsh Truths was blocked, so it draws nothing', me.you.hand.length === hand0, me.you.hand.length - hand0);
}

console.log('enlist (702.154): as it attacks, tap a non-attacking creature (haste or not new this turn); +X/+0, X its power');
{
  const { t, g, put } = pod([['Coalition Warbrute', 'Hill Giant', 'Craw Wurm', 'Raging Goblin'], []]);
  const me = g[0], op = g[1]; const cw = put(me, 'Coalition Warbrute'), hg = put(me, 'Hill Giant');
  const wurm = put(me, 'Craw Wurm'); wurm.sick = true; const rg = put(me, 'Raging Goblin'); rg.sick = true;
  let offered = null;
  me.pilot.chooseEnlist = (gg, a, c) => { offered = c.map(o => o.def.name).sort().join(','); return c.find(o => o === hg); };
  check('Coalition Warbrute: no keyword record', !kwSkip(me, 'Coalition Warbrute', 'enlist'), skipsOf(me, 'Coalition Warbrute'));
  attackWith(t, me, [[cw, op]]);
  check('offered Hill Giant and Raging Goblin (haste), not the Craw Wurm (new this turn) or the attacker', offered === 'Hill Giant,Raging Goblin', offered);
  check('Coalition Warbrute enlists Hill Giant: the Giant is tapped, the Warbrute hits for 3 + 3', hg.tapped && op.you.life === 34 && me.chars(cw).power === 6, [hg.tapped, op.you.life]);
}
{
  const { t, g, put } = pod([['Argivian Cavalier', 'Balduvian Berserker', 'Hill Giant'], []]);
  const me = g[0], op = g[1]; const ac = put(me, 'Argivian Cavalier'), bb = put(me, 'Balduvian Berserker'), hg = put(me, 'Hill Giant');
  for (const o of me.bf.filter(o => o.isToken)) o.sick = false;
  const seen = [];
  me.pilot.chooseEnlist = (gg, a, c) => { seen.push(a.def.name + ':' + c.map(o => o.def.name).sort().join(',')); return c.find(o => o === hg) || null; };
  attackWith(t, me, [[ac, op], [bb, op]]);
  check('two attackers with enlist: Hill Giant is enlisted once only (the second is not offered it)', seen.length === 2 && !seen[1].includes('Hill Giant'), seen);
  check('…declining: no pump for the second (2 + 3 + 1 = 6 damage)', op.you.life === 34, op.you.life);
}
{
  const { t, g, put } = pod([['Coalition Warbrute', 'Hill Giant'], []]);
  const me = g[0], op = g[1]; const cw = put(me, 'Coalition Warbrute'), hg = put(me, 'Hill Giant');
  me.pilot.chooseEnlist = () => null;
  attackWith(t, me, [[cw, op]]);
  check('enlist declined: nothing tapped, 3 damage', !hg.tapped && op.you.life === 37, [hg.tapped, op.you.life]);
}

console.log('umbra armor (702.89): if the enchanted creature would be destroyed, remove its damage and destroy the Aura instead');
{
  const { t, g, put } = pod([['Hill Giant', 'Boar Umbra'], ['Murder']]);
  const me = g[0], op = g[1]; const hg = put(me, 'Hill Giant'); const bu = put(me, 'Boar Umbra', 'battlefield', { attachTo: hg });
  check('Boar Umbra: no keyword record; the Giant is 6/6', !kwSkip(me, 'Boar Umbra', 'umbra armor') && me.chars(hg).power === 6, [skipsOf(me, 'Boar Umbra'), me.chars(hg).power]);
  hg.damage = 2; lands(op, put, 'Swamp', 3); t.active = op; op.phase = 'main1';
  op.pilot.chooseEnemyTargets = (gg, c, n) => (c.includes(hg) ? [hg] : c.slice(0, n));
  castFrom(op, put, 'Murder'); t.settle();
  check('destroyed (Murder\'s destroy): the Giant stays, its damage is removed, Boar Umbra is in the graveyard', hg.zone === 'battlefield' && hg.damage === 0 && bu.zone === 'graveyard', [hg.zone, hg.damage, bu.zone]);
}
{
  const { t, g, put } = pod([['Raging Goblin', 'Hyena Umbra'], ['Shock']]);
  const me = g[0], op = g[1]; const rg = put(me, 'Raging Goblin'); const hu = put(me, 'Hyena Umbra', 'battlefield', { attachTo: rg });
  me.damageCreature(rg, 2, null); me.sba(); t.settle();
  check('lethal damage (704.5g destroys it): Raging Goblin survives with no damage; Hyena Umbra is destroyed', rg.zone === 'battlefield' && rg.damage === 0 && hu.zone === 'graveyard', [rg.zone, rg.damage, hu.zone]);
}
{
  const { t, g, put } = pod([['Hill Giant', 'Spider Umbra', 'Raging Goblin'], ['Wrath of God']]);
  const me = g[0], op = g[1]; lands(op, put, 'Plains', 4); const hg = put(me, 'Hill Giant'), rg = put(me, 'Raging Goblin'); const su = put(me, 'Spider Umbra', 'battlefield', { attachTo: hg });
  t.active = op; op.phase = 'main1';
  castFrom(op, put, 'Wrath of God'); t.settle();
  check("Wrath of God (can't be regenerated): umbra armor is not regeneration, the Giant survives; the Goblin dies; Spider Umbra is destroyed", hg.zone === 'battlefield' && rg.zone === 'graveyard' && su.zone === 'graveyard', [hg.zone, rg.zone, su.zone]);
}
{
  const { t, g, put } = pod([['Hill Giant', 'Boar Umbra', 'Hyena Umbra'], []]);
  const me = g[0]; const hg = put(me, 'Hill Giant'); const bu = put(me, 'Boar Umbra', 'battlefield', { attachTo: hg }), hu = put(me, 'Hyena Umbra', 'battlefield', { attachTo: hg });
  let asked = null; me.pilot.chooseUmbra = (gg, o, auras) => { asked = auras.map(a => a.def.name).sort().join(','); return auras.find(a => a === hu); };
  me.destroy(hg); t.settle();
  check('two umbras: the controller chooses which (Hyena Umbra) is destroyed; Boar Umbra stays', asked === 'Boar Umbra,Hyena Umbra' && hu.zone === 'graveyard' && bu.zone === 'battlefield' && hg.zone === 'battlefield', [asked, hu.zone, bu.zone]);
}

console.log('read ahead (702.155): choose a chapter as it enters; only that chapter (none below) triggers');
{
  const { t, g, put } = pod([['The Elder Dragon War', 'Hill Giant'], ['Raging Goblin']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 4); const hg = put(me, 'Hill Giant'); const rg = put(op, 'Raging Goblin');
  check('The Elder Dragon War: no keyword record', !kwSkip(me, 'The Elder Dragon War', 'read ahead'), skipsOf(me, 'The Elder Dragon War'));
  me.pilot.chooseReadAhead = (gg, s, last) => { me._lastOffered = last; return 3; };
  const { o } = castFrom(me, put, 'The Elder Dragon War'); t.settle();
  const dragon = me.bf.find(x => x.isToken);
  check('chapter III chosen (of III): only chapter III triggers (a 4/4 Dragon), chapter I did not deal damage; with its last chapter resolved the Saga is sacrificed at once (714.4)', me._lastOffered === 3 && o.zone === 'graveyard' && me.log.some(l => /The Elder Dragon War — chapter III/.test(l.text || '')) && !me.log.some(l => /The Elder Dragon War — chapter I$/.test(l.text || '')) && dragon && rg.zone === 'battlefield' && hg.damage === 0 && op.you.life === 40, { zone: o.zone, d: !!dragon, rg: rg.zone, life: op.you.life });
}
{
  const { t, g, put } = pod([['The Elder Dragon War'], ['Raging Goblin']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 4); const rg = put(op, 'Raging Goblin');
  const { o } = castFrom(me, put, 'The Elder Dragon War'); t.settle();
  check('the AI starts at chapter I: 2 damage to each creature and each opponent', (o.counters || {}).lore === 1 && rg.zone === 'graveyard' && op.you.life === 38, { lore: o.counters, rg: rg.zone, life: op.you.life });
}
{
  const { t, g, put } = pod([['The Cruelty of Gix'], []]);
  const me = g[0]; lands(me, put, 'Swamp', 5);
  me.pilot.chooseReadAhead = () => 2;
  const life0 = me.you.life;
  const { o } = castFrom(me, put, 'The Cruelty of Gix'); t.settle();
  check('The Cruelty of Gix at chapter II: search (a card to hand) and lose 3 life; chapter I did not happen', (o.counters || {}).lore === 2 && me.you.life === life0 - 3, { lore: o.counters, life: me.you.life });
}

console.log('three cards the coverage run found wrong');
{
  // Rally the Ancestors cast on an opponent's turn: "Exile those creatures at the beginning of your next upkeep" waits for
  // the caster's own upkeep (not the next player's); "Exile Rally the Ancestors."
  const { t, g, put } = pod([['Rally the Ancestors', 'Raging Goblin', 'Hill Giant', 'Craw Wurm'], [], []]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 6);
  const rg = put(me, 'Raging Goblin', 'graveyard'), hg = put(me, 'Hill Giant', 'graveyard'), cw = put(me, 'Craw Wurm', 'graveyard');
  t.active = op;
  const ra = put(me, 'Rally the Ancestors', 'hand'); const info = me.castable(ra, 'hand');
  me.cast(ra, info); me.flush();
  check('Rally the Ancestors (X=4): the Goblin and the Giant return, not the Craw Wurm (mana value 6); Rally is exiled', rg.zone === 'battlefield' && hg.zone === 'battlefield' && cw.zone === 'graveyard' && ra.zone === 'exile', [info && info.x, rg.zone, hg.zone, cw.zone, ra.zone]);
  check("…the exile waits for the caster's own upkeep (not the table's next upkeep)", (me.atUpkeep || []).length === 1 && t.nextUpkeep.length === 0, [(me.atUpkeep || []).length, t.nextUpkeep.length]);
  me.runAt(me.atUpkeep); me.flush();
  check('…at that upkeep they are exiled', rg.zone === 'exile' && hg.zone === 'exile', [rg.zone, hg.zone]);
}
{
  // Roost of Drakes: "When this enchantment enters, if it was kicked, create a 2/2 blue Drake creature token with flying."
  const { t, g, put } = pod([['Roost of Drakes'], []]);
  const me = g[0]; lands(me, put, 'Island', 4);
  const ro = put(me, 'Roost of Drakes', 'hand'); const info = me.castable(ro, 'hand');
  me.cast(ro, info); me.flush();
  check('Roost of Drakes kicked ({U} + {2}{U}): a 2/2 flying Drake, no "if it was kicked" record', info.kicks === 1 && me.bf.filter(o => o.isToken && /Drake/.test(o.def.name)).length === 1 && !skipsOf(me, 'Roost of Drakes').length, [info.kicks, me.bf.filter(o => o.isToken).length, skipsOf(me, 'Roost of Drakes')]);
}
{
  const { t, g, put } = pod([['Roost of Drakes'], []]);
  const me = g[0]; lands(me, put, 'Island', 1);
  const ro = put(me, 'Roost of Drakes', 'hand'); const info = me.castable(ro, 'hand');
  me.cast(ro, info); me.flush();
  check('Roost of Drakes not kicked: no Drake', !info.kicks && ro.zone === 'battlefield' && !me.bf.some(o => o.isToken), [info.kicks, me.bf.filter(o => o.isToken).length]);
}
{
  // Enduring Victory: "Destroy target attacking or blocking creature. Bolster 1."
  const { t, g, put } = pod([['Enduring Victory', 'Raging Goblin', 'Hill Giant'], ['Craw Wurm', 'Serra Angel']]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 5); const rg = put(me, 'Raging Goblin'), hg = put(me, 'Hill Giant');
  const cw = put(op, 'Craw Wurm'), sa = put(op, 'Serra Angel');
  const ev = put(me, 'Enduring Victory', 'hand');
  const L = require('../engine2/live/legal');
  check("Enduring Victory: no legal target while nothing attacks or blocks (the person's seat is told so)", !!L.noTargetReason(me, ev.def, ev), L.noTargetReason(me, ev.def, ev));
  cw.attacking = true; t.active = op; op.combat = { attackers: [cw], declared: [cw] };
  me.pilot.chooseEnemyTargets = (gg, c, n) => { me._ev = c.map(o => o.def.name).sort().join(','); return c.slice(0, n); };
  const info = me.castable(ev, 'hand');
  if (info) { me.cast(ev, info); me.flush(); }
  check('the attacking Craw Wurm is the only legal target (not the Serra Angel at home); it is destroyed', me._ev === 'Craw Wurm' && cw.zone === 'graveyard' && sa.zone === 'battlefield', [me._ev, cw.zone]);
  check('…bolster 1: a +1/+1 counter on my creature with the least toughness (Raging Goblin)', plus(rg) === 1 && plus(hg) === 0, [plus(rg), plus(hg)]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
