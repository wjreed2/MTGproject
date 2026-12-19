#!/usr/bin/env node
'use strict';
// Part test P36: targets are chosen as a spell or ability is put on the stack (601.2c, 602.2b, 603.3d) and checked again
// as it resolves (608.2b). Real cards (scripts/fixtures/parts/targets-cards.json, row + IR from the local DB); each row
// holds a spell or ability on the stack, looks at what it targets before anyone gets priority, changes the table, then
// lets it resolve. The announce step is effects.announce / chosen() (engine2/sim/effects.js).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const E = require('../engine2/sim/effects');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/targets-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(names)].map(n => Object.assign({}, row(n), { qty: 1 })).concat(BASICS.map(b => ({ name: b, qty: 12, row: { name: b, type_line: 'Basic Land — ' + b, oracle_text: '', mana_cost: '', cmc: 0, colors: [], color_identity: [] }, ir: null }))) });
const nm = o => (o && o.def ? o.def.name.split(' // ')[0] : String(o));

// A pod: seats me / op (/ op2), each with its own cards. humanAsk: the person's seat answers prompts with it.
function pod(decks, opts) {
  opts = opts || {};
  const asked = [];
  const seats = decks.map((names, i) => {
    const pilot = opts.human === i ? makeHumanPilot(humanD(opts.answer || (() => null), asked)) : sim.makePilot({ interaction: 'fire' });
    return { deck: sim.loadDeck(deckOf(names.length ? names : ['Llanowar Elves'])), name: ['me', 'op', 'op2'][i], pilot };
  });
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  if (opts.human != null) t.games[opts.human].isHuman = true;
  const find = (g, name) => ['library', 'hand', 'graveyard', 'exile', 'command'].map(z => g.you[z].find(o => nm(o) === name)).find(Boolean);
  const put = (g, name, zone) => { const o = find(g, name); if (!o) throw new Error('not in deck: ' + name); g.move(o, zone || 'battlefield'); o.sick = false; for (const x of t.games) x.queue.length = 0; return o; };
  const lands = (g, n) => { for (let i = 0; i < n; i++) for (const b of BASICS) { const o = g.you.library.find(x => x.def.name === b); if (o) { g.move(o, 'battlefield'); o.sick = false; } } for (const x of t.games) x.queue.length = 0; };
  return { t, me: t.games[0], op: t.games[1], op2: t.games[2], put, lands, asked };
}
function humanD(answer, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o), opt: o => o, priority: () => null, chooseStack: q => (q && q.cands ? q.cands[0] : null),
    yesno: q => { asked.push(q); const v = answer(q); return v == null ? !!q.dflt : !!v; },
    askNumber: q => q.dflt,
    ask: (q, map) => { asked.push(q); const v = answer(q); return map(v == null ? q.default : v); },
    choose: q => { asked.push(q); const v = answer(q); if (v == null) return [].concat(q.dflt || []).length ? [].concat(q.dflt) : q.cands.slice(0, q.min || 1); return [].concat(v).map(x => q.cands.find(c => nm(c) === x || c === x)).filter(Boolean); },
    chooseTargetPlayer: () => ({ self: true }),
  };
}
// Cast `name` from `g`'s hand and hold it on the stack (nothing resolves): the stack item.
function castHold(P, g, name, castOpts) {
  const o = P.put(g, name, 'hand');
  const info = g.castable(o, 'hand');
  if (!info) throw new Error('not castable: ' + name);
  P.t.running = true;
  g.cast(o, info, castOpts || {});
  return P.t.stack.find(it => it.obj === o);
}
const resolveAll = P => { P.t.running = false; P.t.run(); for (let i = 0; i < 4; i++) { for (const x of P.t.games) x.flush(); P.t.settle(); P.t.run(); } };
const targetsOf = it => { const r = E.itemTargets(it); return r.objs.map(nm).concat(r.players.map(p => 'player:' + p.name)); };
const stackAim = it => (it.ctx.aim || [...(it.ctx.picked || new Map()).values()].flat().find(x => x && x.kind) || null);
const inZone = (g, name, z) => (z === 'battlefield' ? g.bf : g.you[z]).some(o => nm(o) === name);

// the AI aims at creatures (it would rather hit a player with Lightning Bolt)
function creaturesFirst(g) { const P = g.pilot; P.chooseAnyTarget = (gg) => { const o = gg.foreignBf().find(x => gg.isCreature(x)); return o ? { obj: o } : null; }; P.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).filter(x => x && x.def).slice(0, n || 1); }
function section(s) { console.log('\n' + s); }

// 1. Chosen on announcement, shown before anyone has priority -------------------------------------------------------
section('chosen as it is put on the stack');
for (const [card, victim] of [['Swords to Plowshares', 'Llanowar Elves'], ['Path to Exile', 'Llanowar Elves'], ['Lightning Bolt', 'Llanowar Elves'], ['Repulse', 'Llanowar Elves']]) {
  const P = pod([[card], ['Llanowar Elves']]); P.lands(P.me, 2); creaturesFirst(P.me);
  const v = P.put(P.op, victim);
  const it = castHold(P, P.me, card);
  check(`${card}: on the stack targeting ${victim} before priority`, it && targetsOf(it).includes(victim), it && targetsOf(it));
  resolveAll(P);
  check(`${card}: resolved on it`, !P.op.bf.includes(v) || card === 'Lightning Bolt' ? !P.op.bf.includes(v) : false);
}

// 2. All targets illegal: the spell does not resolve (608.2b); part illegal: that part does nothing ----------------
section('illegal on resolution');
for (const [card, how] of [['Repulse', 'left'], ['Swords to Plowshares', 'hexproof'], ['Lightning Bolt', 'protection'], ['Path to Exile', 'control']]) {
  const P = pod([[card, 'Llanowar Elves'], ['Llanowar Elves', 'Gods Willing', 'Heroic Intervention']]); P.lands(P.me, 1); P.lands(P.op, 1);
  const v = P.put(P.op, 'Llanowar Elves');
  const hand0 = P.me.you.hand.length;
  creaturesFirst(P.me); const it = castHold(P, P.me, card);
  check(`${card}: targets the Elves`, targetsOf(it).includes('Llanowar Elves'), targetsOf(it));
  if (how === 'left') P.op.move(v, 'graveyard');
  if (how === 'hexproof') castHold(P, P.op, 'Heroic Intervention');
  if (how === 'protection') { P.op.pilot.chooseColor = () => 'R'; castHold(P, P.op, 'Gods Willing'); }   // (the AI names a colour from its own deck, not the threat's: a pilot question, not this part's)
  const lifeOp = P.op.you.life;
  resolveAll(P);
  if (how === 'left') check(`${card}: target gone: the spell does not resolve (no card drawn)`, P.me.you.hand.length === hand0, [hand0, P.me.you.hand.length]);
  if (how === 'hexproof') check(`${card}: target gained hexproof: not exiled, no life gained`, P.op.bf.includes(v) && P.op.you.life === lifeOp, P.op.you.life);
  if (process.env.DBG) for (const x of P.t.games) console.log(x.name, x.log.map(l => l.text).join('\n'));
  if (how === 'protection') check(`${card}: target gained protection from red: no damage`, P.op.bf.includes(v) && !v.damage, v.damage);
}

// 3. Targets on the stack, in a graveyard, and players --------------------------------------------------------------
section('targets in other zones and players');
for (const card of ['Counterspell', 'Negate', 'Swan Song']) {
  const P = pod([['Lightning Bolt', 'Swords to Plowshares'], [card, 'Llanowar Elves']]); P.lands(P.me, 1); P.lands(P.op, 2);
  if (card !== 'Counterspell') P.put(P.op, 'Llanowar Elves');   // (T323: a creature for Swords to target, 601.2c)
  const bolt = castHold(P, P.me, card === 'Counterspell' ? 'Lightning Bolt' : 'Swords to Plowshares');
  const it = castHold(P, P.op, card, { aim: bolt });
  check(`${card}: targets the spell on the stack as it is cast`, it && stackAim(it) === bolt, it && targetsOf(it));
  resolveAll(P);
  check(`${card}: the spell is countered`, inZone(P.me, nm(bolt.obj), 'graveyard'));
}
for (const card of ['Regrowth', 'Raise Dead']) {
  const P = pod([[card, 'Llanowar Elves', 'Kappa Cannoneer'], []]); P.lands(P.me, 2);
  P.put(P.me, 'Llanowar Elves', 'graveyard');
  const it = castHold(P, P.me, card);
  check(`${card}: targets the graveyard card as it is cast`, targetsOf(it).includes('Llanowar Elves'), targetsOf(it));
  P.me.move(P.me.you.graveyard.find(o => nm(o) === 'Llanowar Elves'), 'exile');
  resolveAll(P);
  check(`${card}: the card left the graveyard: nothing returns`, !P.me.you.hand.some(o => nm(o) === 'Llanowar Elves'));
}
for (const card of ['Thoughtseize', 'Mind Rot', 'Sign in Blood']) {
  const P = pod([[card], ['Llanowar Elves']]); P.lands(P.me, 2);
  const it = castHold(P, P.me, card);
  check(`${card}: the player is chosen as it is cast`, targetsOf(it).some(x => /^player:/.test(x)), targetsOf(it));
  resolveAll(P);
}

// 4. A trigger with no legal target is removed from the stack (603.3d) -----------------------------------------------
section('trigger with no legal target');
for (const card of ['Ravenous Chupacabra', 'Eternal Witness', 'Flametongue Kavu']) {
  const P = pod([[card], []]); P.lands(P.me, 2);
  const o = P.put(P.me, card, 'hand'); const n0 = P.t.stack.length;
  P.t.running = true; P.me.move(o, 'battlefield'); P.me.flush(); P.t.collect && P.t.collect();
  const trig = P.t.stack.filter(it => it.kind === 'ability' && it.src === o);
  const self = card === 'Flametongue Kavu';   // its "target creature" may be itself
  check(`${card}: ${self ? 'its only legal target is itself' : 'no legal target: the trigger is not put on the stack'}`, self ? trig.length === 1 && E.itemTargets(trig[0]).objs.includes(o) : trig.length === 0, trig.map(x => targetsOf(x)));
  resolveAll(P);
}

// 5. "up to N" and zero targets; one object once per "target" word, twice for two ------------------------------------
section('up to N, one object per word');
for (const [card, own] of [['Force of Vigor', false], ['Displace', true]]) {
  const P = pod([[card, 'Llanowar Elves'], ['Llanowar Elves']]); P.lands(P.me, 4);
  const it = castHold(P, P.me, card);
  check(`${card}: zero targets is allowed: cast with none to choose`, !!it, it && targetsOf(it));
  resolveAll(P);
}
{
  const P = pod([['Agony Warp'], ['Kappa Cannoneer']]); P.lands(P.me, 2); creaturesFirst(P.me);
  const k = P.put(P.op, 'Kappa Cannoneer');
  const it = castHold(P, P.me, 'Agony Warp');
  check('Agony Warp: two "target" words may name the same creature', E.itemTargets(it).objs.filter(x => x === k).length === 2, targetsOf(it));
  resolveAll(P);
}
{
  const P = pod([['Electrolyze'], ['Llanowar Elves']]); P.lands(P.me, 3); creaturesFirst(P.me);
  P.put(P.op, 'Llanowar Elves');
  const it = castHold(P, P.me, 'Electrolyze');
  const ts = [...it.ctx.picked.values()].flat();
  check('Electrolyze: one "target" word never names one object twice', new Set(ts).size === ts.length, targetsOf(it));
  resolveAll(P);
}

// 6. Ward and "becomes the target" trigger as it is targeted --------------------------------------------------------
section('ward / becomes the target at announcement');
for (const card of ['Kappa Cannoneer', 'Goldspan Dragon', 'Adrix and Nev, Twincasters']) {
  const P = pod([['Swords to Plowshares'], [card]]); P.lands(P.me, 1); creaturesFirst(P.me);
  const v = P.put(P.op, card);
  const it = castHold(P, P.me, 'Swords to Plowshares');
  for (const x of P.t.games) x.flush(); P.t.collect && P.t.collect();
  const trig = P.t.stack.filter(x => x.kind === 'ability' && x.src === v);
  check(`${card}: its trigger is on the stack above the spell before the spell resolves`, trig.length >= 1 && P.t.stack.indexOf(trig[0]) > P.t.stack.indexOf(it), P.t.stack.map(x => x.label || (x.obj && x.obj.def.name)));
  resolveAll(P);
}

// 7. The person's seat is offered every legal target of any controller ---------------------------------------------
section('the person is offered every legal target');
for (const card of ['Swords to Plowshares', 'Path to Exile', 'Repulse']) {
  const P = pod([[card, 'Llanowar Elves'], ['Kappa Cannoneer', 'Llanowar Elves']], { human: 0, answer: q => (q.cands ? 'Llanowar Elves' : null) });
  P.lands(P.me, 2); P.put(P.me, 'Llanowar Elves'); P.put(P.op, 'Llanowar Elves'); P.put(P.op, 'Kappa Cannoneer');
  castHold(P, P.me, card);
  const q = P.asked.find(x => x.cands && x.cands.some(c => c && c.def));
  const names = q ? q.cands.filter(c => c && c.def).map(c => (c.home === P.me ? 'me:' : 'op:') + nm(c)) : [];
  check(`${card}: offered both seats' creatures`, names.includes('me:Llanowar Elves') && names.includes('op:Llanowar Elves'), names);
  resolveAll(P);
}

// 8. Copies keep or change targets ------------------------------------------------------------------------------------
section('copies');
for (const card of ['Twincast', 'Reverberate', 'Fork']) {
  const P = pod([['Lightning Bolt'], [card, 'Llanowar Elves']]); P.lands(P.me, 1); P.lands(P.op, 2); creaturesFirst(P.me);
  const e1 = P.put(P.op, 'Llanowar Elves');
  const bolt = castHold(P, P.me, 'Lightning Bolt');
  const it = castHold(P, P.op, card, { aim: bolt });
  check(`${card}: targets the spell on the stack`, it && stackAim(it) === bolt, it && targetsOf(it));
  resolveAll(P);
  check(`${card}: resolved (a copy was made)`, P.t.games.some(x => (x.log || []).some(l => /copy Lightning Bolt/.test(l.text))));
}

// 9. roll_die: Delina's "choose target creature you control" is chosen as its trigger goes on the stack --------------------
section('roll_die target');
{
  const P = pod([['Delina, Wild Mage', 'Llanowar Elves'], []]);
  const d = P.put(P.me, 'Delina, Wild Mage'); const el = P.put(P.me, 'Llanowar Elves');
  const q = d.def.triggers[0], a = q.a || q; const ctx = { src: d, rec: q, trigger: true, abilityText: a.text || '' };
  E.announce(P.me, a.effects, ctx);
  const picks = [...ctx.picked.values()].flat();
  check('Delina: the creature is chosen as the attack trigger goes on the stack', picks.includes(el), picks.map(nm));
  P.me.move(el, 'graveyard');
  check('Delina: it left: the ability does nothing on resolution (608.2b)', E.fizzles(P.me, ctx) === true);
}

// 10. regenerate (P36 step 2): "Regenerate target creature" is chosen as the ability is activated -------------------
section('regenerate');
{
  const P = pod([['Death Ward', 'Llanowar Elves'], []]); P.lands(P.me, 1); const el = P.put(P.me, 'Llanowar Elves');
  const it = castHold(P, P.me, 'Death Ward');
  check('Death Ward: the creature is the target as it is cast', targetsOf(it).includes('Llanowar Elves'), targetsOf(it));
  resolveAll(P); check('Death Ward: it has a regeneration shield', !!el.regen);
}
for (const card of ['Asceticism', 'Ezuri, Renegade Leader']) {
  const P = pod([[card, 'Llanowar Elves'], []]);
  const src = P.put(P.me, card); const el = P.put(P.me, 'Llanowar Elves');
  const rec = src.def.activated.find(r => (r.a.effects || []).some(e => e.op === 'regenerate')); const a = rec.a;
  const ctx = { src, rec, ability: a, abilityText: a.text || '' };
  E.announce(P.me, a.effects, ctx);
  const picks = [...ctx.picked.values()].flat();
  const self = false;
  check(`${card}: ${self ? 'no target (itself)' : 'the creature is chosen as the ability is activated'}`, self ? picks.length === 0 : picks.length === 1, picks.map(nm));
  if (!self) { P.me.move(picks[0], 'graveyard'); check(`${card}: the target left: the ability does nothing (608.2b)`, E.fizzles(P.me, ctx) === true); }
}

// 11. "Target creature's controller sacrifices it" (P36 step 3): chosen on cast, illegal on resolution: nothing is sacrificed
section('sacrifice_forced');
{
  const P = pod([['Reweave'], ['Llanowar Elves']]); P.lands(P.me, 4); P.put(P.op, 'Llanowar Elves');
  const it = castHold(P, P.me, 'Reweave');
  check('Reweave: a permanent is the target as it is cast (before priority)', targetsOf(it).length === 1, targetsOf(it));
  resolveAll(P);
}
for (const card of ['Mercy Killing']) {
  const P = pod([[card], ['Llanowar Elves', 'Heroic Intervention']]); P.lands(P.me, 4); P.lands(P.op, 1); creaturesFirst(P.me);
  const v = P.put(P.op, 'Llanowar Elves');
  const it = castHold(P, P.me, card);
  check(`${card}: the Elves are the target as it is cast`, targetsOf(it).includes('Llanowar Elves'), targetsOf(it));
  castHold(P, P.op, 'Heroic Intervention');
  resolveAll(P);
  check(`${card}: the target gained hexproof: nothing is sacrificed`, P.op.bf.includes(v));
}
{
  const P = pod([['Mercy Killing'], ['Llanowar Elves']]); P.lands(P.me, 4); creaturesFirst(P.me);
  const v = P.put(P.op, 'Llanowar Elves');
  castHold(P, P.me, 'Mercy Killing'); resolveAll(P);
  check('Mercy Killing: still legal: its controller sacrifices it', !P.op.bf.includes(v));
}
module.exports = { pod, castHold, resolveAll, targetsOf, check };
if (require.main === module) {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
