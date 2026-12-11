#!/usr/bin/env node
'use strict';
// Part table test, grant_keyword third pass (P1b, 11 Dec): wordings the first two passes left unread.
// Real cards at a three-seat table; no DB. Rows + CardIRs: scripts/fixtures/parts/grant_keyword-3.json.
//   1. a tiered card's mode names are not keywords (Thunder / Fire / Ice / Restoration Magic: 702.183)
//   2. "Creature cards you own that aren't on the battlefield have flash" (Teferi, Mage of Zhalfir): a cast permission, yours only
//   3. a granted keyword with "X, where X is ..." (Ulamog's annihilator X = its +1/+1 counters; Fumiko's bushido X = attackers)
//   4. "The next spell you cast this turn has convoke" (Wand of the Worldsoul): used up by the next spell

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RK = require('../engine2/sim/read/keyword');
const fx = require('./fixtures/parts/grant_keyword-3.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Island', 'Plains', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(BASICS.map(n => Object.assign({}, row(n), { qty: 8 }))) });
function pod(...lists) {
  const seats = lists.map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); h.flush(); ob.sick = false; ob.tapped = false; return ob; };
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  return { t, g: t.games, put: putIn, settle };
}
const skipsOf = (g, n) => [...(g.skips.get(n) || [])];
const gapless = (g, n) => check('no grant_keyword gap for ' + n, !skipsOf(g, n).some(r => /grant_keyword|not read/.test(r)), skipsOf(g, n));
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) a.sick = false;
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); if (t.run) t.run(); ag.flush();
  ag.phase = 'main2';
}

console.log('1. tiered: the mode names the data files as keywords are not keywords (the modes play them)');
for (const [name, names] of [['Thunder Magic', ['thunder', 'thundara', 'thundaga']], ['Fire Magic', ['fire', 'fira', 'firaga']], ['Ice Magic', ['blizzard', 'blizzara', 'blizzaga']], ['Restoration Magic', ['cure', 'cura', 'curaga']]]) {
  const p = pod([name]); const o = p.put(p.g[0], name, 'hand');
  check(`${name}: keywords are only "tiered" (no ${names.join(' / ')})`, o.def.keywords.has('tiered') && names.every(n => !o.def.keywords.has(n)), [...o.def.keywords.keys()]);
  check(`${name}: the reader names its three tiers`, [...RK.tierNames(o.def, row(name).row.oracle_text)].join(',') === names.join(','));
  const audit = (() => { p.g[0].audit(o); return skipsOf(p.g[0], name).filter(r => /keyword/i.test(r)); })();
  check(`${name}: no unknown-keyword gap`, !audit.length, audit);
}
{
  const p = pod(['Hill Giant']); const o = p.put(p.g[0], 'Hill Giant', 'hand');
  check('a card without tiered keeps its keywords as they are (dropTierNames leaves it)', RK.dropTierNames(o.def, 'x') === o.def);
}

console.log('2. Teferi, Mage of Zhalfir: creature cards you own have flash (you only; creatures only)');
{
  const p = pod(['Teferi, Mage of Zhalfir', 'Hill Giant', 'Divination'], ['Hill Giant'], ['Craw Wurm']);
  const [me, op, op2] = p.g;
  const hg = p.put(me, 'Hill Giant', 'hand'), dv = p.put(me, 'Divination', 'hand'), ohg = p.put(op, 'Hill Giant', 'hand'), ocw = p.put(op2, 'Craw Wurm', 'hand');
  check('without Teferi: Hill Giant may not be cast as though it had flash', !me.flashOk(hg.def, hg));
  const tf = p.put(me, 'Teferi, Mage of Zhalfir');
  const rd = tf.def.statics.flatMap(r => r.a.effects).find(e => e.op === 'grant_keyword').rd;
  check('read: cast_flash, creature, cards you own; nothing unread', rd.form === 'cast_flash' && rd.spellType === 'creature' && rd.youOwn && !rd.unread, rd);
  check('with Teferi: your Hill Giant in hand has flash', me.flashOk(hg.def, hg));
  check('your Divination (a sorcery) does not', !me.flashOk(dv.def, dv));
  check('WHO: seat 2\'s Hill Giant does not (Teferi is not theirs)', !op.flashOk(ohg.def, ohg));
  check('WHO: seat 3\'s Craw Wurm does not', !op2.flashOk(ocw.def, ocw));
  me.phase = 'end';
  const info = me.castable(hg, 'hand');
  p.t.active = op; me.you.pool.length = 0; for (let i = 0; i < 4; i++) me.you.pool.push('R');
  const info2 = me.castable(hg, 'hand');
  check('on seat 2\'s turn, with mana, your Hill Giant is castable', !!info2, { info: !!info, info2: !!info2 });
  me.you.pool.length = 0;
  me.move(tf, 'graveyard'); me.flush();
  check('Teferi gone: the permission ends', !me.flashOk(hg.def, hg));
}

console.log('3. "<keyword> X, where X is …" granted by a static of the card itself');
{
  const p = pod(['Ulamog, the Defiler'], ['Llanowar Elves', 'Hill Giant', 'Craw Wurm', 'Raging Goblin'], ['Divination']);
  const [me, op, op2] = p.g;
  const u = p.put(me, 'Ulamog, the Defiler');
  const rd = u.def.statics.flatMap(r => r.a.effects).find(e => e.op === 'grant_keyword').rd;
  check('Ulamog read: annihilator, X = its +1/+1 counters', rd.kw === 'annihilator' && rd.nX === 'counters' && !rd.unread, rd);
  for (const n of ['Llanowar Elves', 'Hill Giant', 'Craw Wurm', 'Raging Goblin']) p.put(op, n);
  for (let i = 0; i < 5; i++) p.put(op, BASICS[i]);
  u.counters = { '+1/+1': 3 }; me.dirty && me.dirty();
  check('with three counters: annihilator 3 now', JSON.stringify(me.kwParams(u, 'annihilator')) === '[3]', me.kwParams(u, 'annihilator'));
  op.pilot.chooseSacrifice = (h, c, n) => c.slice(0, n);
  const b0 = op.bf.length, b2 = op2.bf.length;
  attackWith(p.t, me, [[u, op]]);
  check('Ulamog attacks seat 2: seat 2 sacrifices three permanents', op.bf.length === b0 - 3, [b0, op.bf.length]);
  check('WHO: seat 3 (not attacked) sacrifices nothing', op2.bf.length === b2, [b2, op2.bf.length]);
  u.counters = { '+1/+1': 5 };
  check('with five counters: annihilator 5', JSON.stringify(me.kwParams(u, 'annihilator')) === '[5]', me.kwParams(u, 'annihilator'));
  gapless(me, 'Ulamog, the Defiler');
}
{
  const p = pod(['Fumiko the Lowblood'], ['Llanowar Elves', 'Hill Giant', 'Raging Goblin']);
  const [me, op] = p.g;
  const f = p.put(me, 'Fumiko the Lowblood');
  const rd = f.def.statics.flatMap(r => r.a.effects).find(e => e.op === 'grant_keyword' && e.rd.kw === 'bushido').rd;
  check('Fumiko read: bushido, X = attacking creatures', rd.nX === 'attacking' && !rd.unread, rd);
  const at = ['Llanowar Elves', 'Hill Giant', 'Raging Goblin'].map(n => p.put(op, n));
  p.t.active = op; op.combat = { attackers: at }; for (const a of at) a.attacking = true;
  check('three attackers: bushido 3', JSON.stringify(me.kwParams(f, 'bushido')) === '[3]', me.kwParams(f, 'bushido'));
  at[2].attacking = false; op.combat.attackers = at.slice(0, 2);
  check('two attackers: bushido 2', JSON.stringify(me.kwParams(f, 'bushido')) === '[2]', me.kwParams(f, 'bushido'));
  op.combat = null; for (const a of at) a.attacking = false; p.t.active = me;
  check('no combat: bushido 0', JSON.stringify(me.kwParams(f, 'bushido')) === '[0]', me.kwParams(f, 'bushido'));
  gapless(me, 'Fumiko the Lowblood');
}

console.log('4. Wand of the Worldsoul: the next spell you cast this turn has convoke');
{
  const p = pod(['Wand of the Worldsoul', 'Hill Giant', 'Craw Wurm', 'Llanowar Elves', 'Raging Goblin', 'Grizzly Bears'], ['Hill Giant']);
  const [me, op] = p.g;
  const w = p.put(me, 'Wand of the Worldsoul');
  for (const n of ['Craw Wurm', 'Raging Goblin', 'Mountain']) p.put(me, n);
  const m2 = me.you.library.find(x => x.def.name === 'Mountain'); me.move(m2, 'battlefield'); me.flush();
  for (const x of me.bf) { x.tapped = false; x.sick = false; } me.dirty();
  const hg = p.put(me, 'Hill Giant', 'hand');
  const before = me.castable(hg, 'hand');
  check('before: Hill Giant ({3}{R}) is not castable with two Mountains and the Wand (three mana; creatures cannot pay)', !before);
  const k = w.def.activated.findIndex(r => /convoke/i.test(r.a.text || ''));
  const rec = w.def.activated[k];
  const rd = rec.a.effects.find(e => e.op === 'grant_keyword').rd;
  check('read: spell_next convoke', rd.form === 'spell_next' && rd.kw === 'convoke', rd);
  const info = me.activatable(w, rec); if (info) { me.activate(w, rec, info); p.settle(); }
  check('activated: the next spell has convoke (Game#spellNext)', (me.spellNext || []).some(x => x.kw === 'convoke'));
  for (const x of me.bf) if (x.def.isLand) x.tapped = false; me.phase = 'main2'; me.dirty();   // (the AI keeps would-be attackers in main 1)
  const after = me.castable(hg, 'hand');
  check('Hill Giant is castable with two Mountains and two creatures tapped for it (convoke)', !!after && (after.convoke || []).length === 2, after && (after.convoke || []).map(o => o.def.name));
  check('WHO: seat 2 gets no convoke from it', !op.spellGrantsNow(p.put(op, 'Hill Giant', 'hand'), 'convoke', 'hand', true));
  if (after) { me.cast(hg, after); p.settle(); }
  check('cast: Hill Giant on the battlefield', hg.zone === 'battlefield', hg.zone);
  check('the grant is used up by that spell', !(me.spellNext || []).some(x => x.kw === 'convoke'));
  gapless(me, 'Wand of the Worldsoul');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
