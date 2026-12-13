#!/usr/bin/env node
'use strict';
// T170: cards whose parts are all verified, held only by a reading-check flag: the granted "Whenever this creature deals
// damage to a player/an opponent, that player ..." and the villainous choice, at three seats (me, op, op2). Rows: scripts/fixtures/parts/t170-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const legal = require('../engine2/live/legal');
const FX = require('./fixtures/parts/t170-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : null; return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => (typeof x === 'function' ? x(c) : x === c))); },
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null,
  };
}
function pod(lists, opts) {
  opts = opts || {};
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: i === 0 && opts.human ? makeHumanPilot(stubD(opts.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const lands = (g, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
  return { t, g: t.games, put, lands, asked };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const P = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) { a.sick = false; a.tapped = false; }
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush();
}

const putTop = (g, name) => { const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };

const resolveAll = t => { t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };

// ── Shape 1: an Aura / an effect grants 'Whenever this creature deals [combat] damage to a player / an opponent, that
//    player ...': "that player" is the player dealt the damage (the granted trigger's event), never a target ──
console.log('Helm of the Ghastlord (black: \'Whenever this creature deals damage to an opponent, that player discards a card.\')');
for (const seat of [0, 1]) {
  const all = ['Helm of the Ghastlord', 'Walking Corpse', 'Grizzly Bears', 'Hill Giant', 'Wind Drake'];
  const { t, g, put } = pod([all, all, all]);
  const me = g[seat], o1 = g[(seat + 1) % 3], o2 = g[(seat + 2) % 3];
  const wc = put(me, 'Walking Corpse'); const helm = put(me, 'Helm of the Ghastlord'); helm.attachedTo = wc; me.dirty();
  for (const x of g) { put(x, 'Grizzly Bears', 'hand'); put(x, 'Hill Giant', 'hand'); }
  const H0 = g.map(x => x.you.hand.length);
  check(`seat ${seat}: Walking Corpse (black) gets +1/+1 from the Helm`, P(me, wc) === '3/3', P(me, wc));
  attackWith(t, me, [[wc, o2]]); resolveAll(t); for (const x of g) x.flush();
  const dh = g.map((x, i) => H0[i] - x.you.hand.length);
  check(`seat ${seat}: the attacked opponent (op2) discarded one card; the other opponent and I discarded none`, dh[(seat + 2) % 3] === 1 && dh[(seat + 1) % 3] === 0 && dh[seat] === 0, dh);
  check(`seat ${seat}: no gap`, !gaps(me, 'Helm of the Ghastlord').length, gaps(me, 'Helm of the Ghastlord'));
}
console.log('Helm of the Ghastlord (blue: \'Whenever this creature deals damage to an opponent, draw a card.\'): the Aura\'s controller draws');
{
  const all = ['Helm of the Ghastlord', 'Wind Drake', 'Grizzly Bears'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  const wd = put(me, 'Wind Drake'); const helm = put(me, 'Helm of the Ghastlord'); helm.attachedTo = wd; me.dirty();
  const H0 = g.map(x => x.you.hand.length);
  attackWith(t, me, [[wd, op]]); resolveAll(t); for (const x of g) x.flush();
  const dh = g.map((x, i) => x.you.hand.length - H0[i]);
  check('Wind Drake (blue) 3/3 hits op: I drew one, the opponents drew none', P(me, wd) === '3/3' && dh[0] === 1 && dh[1] === 0 && dh[2] === 0, [P(me, wd), dh]);
}
console.log('Vraska, Scheming Gorgon (−10: \'creatures you control gain deathtouch and "Whenever this creature deals damage to an opponent, that player loses the game."\')');
{
  const all = ['Vraska, Scheming Gorgon', 'Grizzly Bears', 'Hill Giant'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  const pw = put(me, 'Vraska, Scheming Gorgon'); pw.counters = { loyalty: 10 };
  const gb = put(me, 'Grizzly Bears');
  const rec = me.loyaltyOptions(pw).find(r => r.loyalty === -10);
  check('the −10 is offered at 10 loyalty', !!rec, me.loyaltyOptions(pw).map(r => r.loyalty));
  me.activateLoyalty(pw, rec); resolveAll(t); me.flush();
  attackWith(t, me, [[gb, op2]]); resolveAll(t); for (const x of g) { x.flush(); }
  t.settle && t.settle();
  const lost = g.map(x => !!(x.eliminated || x.you.dead || x.dead));
  check('Grizzly Bears hits op2: op2 loses the game; op and I do not', lost[2] && !lost[1] && !lost[0], lost);
  check('no gap', !gaps(me, 'Vraska, Scheming Gorgon').length, gaps(me, 'Vraska, Scheming Gorgon'));
}

console.log('Driven // Despair (Despair, aftermath: \'Until end of turn, creatures you control gain menace and "Whenever this creature deals combat damage to a player, that player discards a card."\')');
for (const victim of [1, 2]) {
  const all = ['Driven // Despair', 'Grizzly Bears', 'Hill Giant'];
  const { t, g, put, lands } = pod([all, all, all]);
  const [me] = g;
  const o = put(me, 'Driven // Despair', 'graveyard'); lands(me, 'Swamp', 2);
  const gb = put(me, 'Grizzly Bears'); for (const x of g) put(x, 'Hill Giant', 'hand');
  const info = me.castable(o, 'back');
  check(`Despair is castable from my graveyard (aftermath) with {1}{B}`, !!info);
  me.cast(o, Object.assign({ mode: 'back' }, info)); resolveAll(t); for (const x of g) x.flush();
  const H0 = g.map(x => x.you.hand.length);
  attackWith(t, me, [[gb, g[victim]]]); resolveAll(t); for (const x of g) x.flush();
  const dh = g.map((x, i) => H0[i] - x.you.hand.length);
  check(`Grizzly Bears hits seat ${victim}: that player discards one; the other opponent and I none; Despair exiled`, dh[victim] === 1 && dh[3 - victim] === 0 && dh[0] === 0 && o.zone === 'exile', [dh, o.zone]);
  check('no gap', !gaps(me, 'Driven // Despair').length, gaps(me, 'Driven // Despair'));
}

// ── Shape 2: "each opponent faces a villainous choice — <that opponent / that player ...>, or ..." (701.56): that player is
//    the one facing it, each opponent in turn, never a target ──
console.log('Missy ("At the beginning of your end step, each opponent faces a villainous choice — Each artifact creature you control deals 1 damage to that opponent, or you draw a card and chaos ensues")');
{
  const all = ['Missy', 'Ornithopter', 'Grizzly Bears', "Smuggler's Copter"];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  put(me, 'Missy'); put(me, 'Ornithopter'); put(me, "Smuggler's Copter"); put(op, 'Ornithopter');
  for (const x of g) x.pilot.chooseModes = () => [0];
  const L0 = g.map(x => x.you.life), H0 = me.you.hand.length;
  t.active = me; me.phase = 'end'; me.emit('end_step', {}); me.flush(); resolveAll(t); for (const x of g) x.flush();
  const d = g.map((x, i) => L0[i] - x.you.life);
  const notes = t.log.map(x => x.text).filter(x => /chooses: /.test(x));
  check('both opponents face it (two choices), each takes the damage: my one artifact creature (Ornithopter; not Missy, not the uncrewed Smuggler\'s Copter, not op\'s Ornithopter) deals 1 to op and 1 to op2; I lose nothing, draw nothing', notes.length === 2 && d[0] === 0 && d[1] === 1 && d[2] === 1 && me.you.hand.length === H0, [notes, d, me.you.hand.length - H0]);
  check('no gap', !gaps(me, 'Missy').length, gaps(me, 'Missy'));
}
console.log('Dr. Eggman ("At the beginning of your end step, draw a card. Then each opponent faces a villainous choice — That player discards a card, or you may put a Construct, Robot, or Vehicle card from your hand onto the battlefield")');
{
  const all = ['Dr. Eggman', 'Grizzly Bears', 'Hill Giant', "Smuggler's Copter"];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  put(me, 'Dr. Eggman'); for (const x of g) { put(x, 'Grizzly Bears', 'hand'); put(x, 'Hill Giant', 'hand'); }
  op.pilot.chooseModes = () => [0]; op2.pilot.chooseModes = () => [0];
  const H0 = g.map(x => x.you.hand.length);
  t.active = me; me.phase = 'end'; me.emit('end_step', {}); me.flush(); resolveAll(t); for (const x of g) x.flush();
  const dh = g.map((x, i) => x.you.hand.length - H0[i]);
  check('both choose the discard: op and op2 each discard one; I drew one and discarded none', dh[0] === 1 && dh[1] === -1 && dh[2] === -1, dh);
  check('no gap', !gaps(me, 'Dr. Eggman').length, gaps(me, 'Dr. Eggman'));
}
{
  const all = ['Dr. Eggman', 'Grizzly Bears', 'Hill Giant', "Smuggler's Copter"];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  put(me, 'Dr. Eggman'); put(me, "Smuggler's Copter", 'hand'); for (const x of g) put(x, 'Grizzly Bears', 'hand');
  op.pilot.chooseModes = () => [1]; op2.pilot.chooseModes = () => [0];
  const H0 = g.map(x => x.you.hand.length);
  t.active = me; me.phase = 'end'; me.emit('end_step', {}); me.flush(); resolveAll(t); for (const x of g) x.flush();
  const dh = g.map((x, i) => x.you.hand.length - H0[i]);
  check('op lets me put a Vehicle: Smuggler\'s Copter onto MY battlefield; op2 discards one; op keeps its hand', me.bf.some(o => o.def.name === "Smuggler's Copter") && dh[1] === 0 && dh[2] === -1, [me.bf.map(o => o.def.name), dh]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
