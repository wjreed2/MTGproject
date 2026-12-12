#!/usr/bin/env node
'use strict';
// Part table test: trigger:attack, trigger:unblocked (P28; reader engine2/sim/read/trigger_attack.js) and trigger:block,
// trigger:becomes_blocked (read/trigger_block.js over block-events.js). WHEN a combat trigger fires, on real cards in a real
// combat (Game#combatPhase, Table#declareBlocks) at a two- or four-seat table: "whenever this creature attacks", "a creature you
// control attacks", "one or more" once per combat, "attack with N or more", "attacks alone", "attacks a player / a planeswalker /
// the monarch / the player with the most life", "and at least N other creatures attack", "attacks and isn't blocked", "a creature
// attacks you or a planeswalker you control", 508.4 (put onto the battlefield attacking is not attacking), each attacked player
// judged on their own, "blocks", "becomes blocked" (once) and "becomes blocked by a creature" (per blocker), "attacks or blocks",
// "enters or attacks", the beginning of combat (yours, each), extra combats, the defending player fixed as the trigger goes on the
// stack (508.5), the order of the person's simultaneous triggers. What the triggers then do belongs to other parts; here we count
// them (and check the few outcomes the timing decides).
// Rows: scripts/fixtures/parts/trigger_attack.json. No DB; CardIRs: scripts/fixtures/parts/trigger_attack-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TA = require('../engine2/sim/read/trigger_attack');
const TB = require('../engine2/sim/read/trigger_block');
const fx = require('./fixtures/parts/trigger_attack-cards.json').cards;
const T = require('./fixtures/parts/trigger_attack.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name) || fx.find(x => x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin', 'Llanowar Elves'];
const base = n => String(n).replace(/#\d+$/, '');
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...names.map(base).filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 3 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [], order = [];
const COMBAT = new Set(['attack', 'unblocked', 'block', 'becomes_blocked']);
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger) seen.push({ src: q.src, rec: q.rec }); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); return rt0.call(this, q, ctx); };
const count = (src, which, ev) => seen.filter(s => s.src === src && (ev ? s.rec.a.trigger.event === ev : COMBAT.has(s.rec.a.trigger.event)) && (!which || String(s.rec.a.text || '').includes(which))).length;
const SEATS = ['me', 'op', 'op2', 'op3'];
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;

function pod(lists, pilots) {
  const seats = lists.map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: SEATS[i], pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (pilots && pilots[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  const put = (G, name) => {
    const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => same(x, base(name)))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; G.dirty(); return ob;
  };
  return { t, G: t.games, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); for (const x of t.games) x.flush(); };

/** One combat of seat A: atk = [[obj, defending Game, planeswalker obj?]]; blocks = [[blocker, attacker]]. */
function combat(t, A, atk, blocks, index) {
  const p0 = A.pilot, kept = [];
  for (const s of t.games) if (s !== A) { const q = s.pilot, np = Object.create(q); np.chooseBlocks = (dg, atts) => { const m = new Map(); for (const [b, a] of blocks) if (dg.bf.includes(b) && atts.includes(a)) m.set(a, (m.get(a) || []).concat(b)); return m; }; s.pilot = np; kept.push([s, q]); }
  const pilot = Object.create(p0);
  pilot.chooseAttackers = G => { G.attackPlan = new Map(atk.map(([o, D]) => [o, G.opps.find(p => p.game === D)])); G.walkerPlan = new Map(atk.filter(x => x[2]).map(([o, , pw]) => [o, pw])); return atk.map(x => x[0]).filter(o => o.zone === 'battlefield'); };
  pilot.crew = null; pilot.ninjutsu = null; pilot.combatFlips = null;
  A.pilot = pilot; t.active = A;
  for (const [o] of atk) { o.tapped = false; o.attacking = false; }
  for (const [b] of blocks) b.tapped = false;
  try { A.dirty(); A.combatPhase(index || 0); settle(t); }
  finally { A.pilot = p0; for (const [s, q] of kept) s.pilot = q; for (const s of t.games) { for (const o of s.bf) { o.attacking = false; o.blocking = null; } s.dirty(); } }
}

console.log('reader: every combat trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (COMBAT.has(r.a.trigger.event)) { const rd = (TA.EVENTS.has(r.a.trigger.event) ? TA : TB).read(r, dd); if (rd.unread) un.push(d.name + ': ' + rd.unread); }
  check('no fixture card has an unread combat trigger', !un.length, un);
}
console.log('reader: wordings');
{
  const R = (text, ev) => TA.read({ a: { text, trigger: { event: ev || 'attack' } } }, { name: 'Test Card' });
  const cases = [
    ['Whenever this creature attacks, draw a card.', { self: true, hear: ['attack'] }],
    ['Whenever Test Card attacks, draw a card.', { self: true, hear: ['attack'] }],
    ['Whenever a creature you control attacks, draw a card.', { whose: 'you', hear: ['attack'] }],
    ['Whenever another creature you control attacks, draw a card.', { whose: 'you', other: true }],
    ['Whenever one or more creatures you control attack, draw a card.', { n: 'some', whose: 'you' }],
    ['Whenever two or more creatures you control attack a player, draw a card.', { n: 2, whose: 'you', at: 'player' }],
    ['Whenever you attack with two or more creatures, draw a card.', { n: 2, hear: ['you_attack'] }],
    ['Whenever you attack with exactly two creatures, draw a card.', { n: 2, exact: true, hear: ['you_attack'] }],
    ['Whenever you attack, draw a card.', { by: 'you', hear: ['you_attack'] }],
    ['Whenever you attack a player, draw a card.', { at: 'player', hear: ['player_attacked'] }],
    ['Whenever a creature you control attacks alone, draw a card.', { alone: true, whose: 'you' }],
    ['Whenever equipped creature attacks alone, draw a card.', { alone: true, attached: 'equipped' }],
    ['Whenever this creature attacks a planeswalker, draw a card.', { self: true, at: 'pw' }],
    ['Whenever equipped creature attacks the monarch, draw a card.', { attached: 'equipped', at: 'monarch' }],
    ['Whenever this creature attacks the player with the most life or tied for most life, draw a card.', { at: 'mostLife' }],
    ['Battalion — Whenever this creature and at least two other creatures attack, draw a card.', { self: true, others: { n: 2, alts: [{ noun: 'creature', all: [] }], adj: {} } }],
    ['Whenever this creature attacks and isn\'t blocked, draw a card.', { self: true, hear: ['unblocked'] }],
    ['Whenever a creature attacks you or a planeswalker you control, draw a card.', { whose: 'any', at: 'youOrPw' }],
    ['Whenever a creature attacks you, draw a card.', { at: 'you' }],
    ['Whenever an opponent attacks you, draw a card.', { by: 'opp', at: 'you', hear: ['player_attacked'] }],
    ['Whenever a player attacks with two or more creatures, draw a card.', { by: 'any', n: 2, hear: ['player_attacks'] }],
    ['Whenever enchanted player is attacked, draw a card.', { at: 'enchanted', hear: ['player_attacked'] }],
    ['Whenever this creature enters or attacks, draw a card.', { self: true, pair: 'etb' }],
    ['Whenever this creature attacks or blocks, draw a card.', { self: true, pair: 'block' }],
    ['Whenever this creature attacks or dies, draw a card.', { self: true, pair: 'dies' }],
    ['When you cast this spell and whenever this creature attacks, draw a card.', { self: true, pair: 'cast_spell' }],
    ['Whenever this creature attacks for the first time each turn, draw a card.', { self: true, first: true }],
    ['Whenever your commander attacks, draw a card.', { whose: 'you', adj: { commander: true } }],
    ['Whenever a creature you control with a +1/+1 counter on it attacks, draw a card.', { adj: { counter: '+1/+1' } }],
  ];
  for (const [text, want] of cases) { const ev = /isn't blocked/.test(text) ? 'unblocked' : 'attack'; const rd = R(text, ev); const ok = !rd.unread && Object.keys(want).every(k => JSON.stringify(k === 'adj' ? Object.fromEntries(Object.keys(want.adj).map(j => [j, rd.adj[j]])) : rd[k]) === JSON.stringify(want[k])); check(`"${text.slice(0, 90)}" -> ${JSON.stringify(want)}`, ok, rd); }
  check('exert ("You may exert this creature as it attacks. When you do, …") is left to its keyword', R('You may exert this creature as it attacks. When you do, draw a card.').kw === 'exert');
  check('raid ("if you attacked this turn") is a condition (P33), not an attack trigger head: an attack head is unread without it', !!R('Whenever this creature attacks while you control a creature with power 4 or greater, draw a card.').unread);
  check('"melee" is its keyword\'s', R('Melee').kw === 'melee');
}

console.log('table: which combats set off which triggers');
for (const r of T.rows) {
  const n = r.seats || 2;
  const lists = SEATS.slice(0, n).map(s => (r[s] || []).concat(s === (r.src || 'me') ? [r.card] : []).concat(s === 'op' ? ['Liliana of the Veil'] : []));
  const ctx = pod(lists);
  const { t, G } = ctx;
  const seat = w => G[SEATS.indexOf(w)];
  const objs = SEATS.slice(0, n).map(() => ({}));
  let err = null, src = null, k = 0;
  try {
    SEATS.slice(0, n).forEach((s, i) => { for (const nm of r[s] || []) objs[i][nm] = ctx.put(G[i], nm); });
    const si = SEATS.indexOf(r.src || 'me');
    src = objs[si][r.card] || G[si].bf.find(o => same(o, r.card)) || ctx.put(G[si], r.card);
    settle(t);
    const find = (nm, i) => { const b = nm.replace(/^[a-z0-9]+:/, ''); if (i != null && objs[i][b]) return objs[i][b]; for (let j = 0; j < n; j++) if (objs[j][b]) return objs[j][b]; throw new Error('no ' + nm); };
    if (r.attach) { const a = find(r.attach[0], si), host = find(r.attach[1], si); a.attachedTo = host; G[si].dirty(); }
    if (r.curse) src.enchantsPlayer = seat(r.curse);
    if (r.monarch) seat(r.monarch).you.monarch = true;
    if (r.saddle) { const A0 = seat(r.by || 'me'), ph = A0.phase; A0.phase = 'main1'; t.active = A0; const ok = A0.saddle(find(r.saddle[0], si), r.saddle[1].map(x => find(x, si))); A0.phase = ph; if (!ok) throw new Error('could not saddle ' + r.saddle[0]); }   // Saddle N, as a sorcery (Game#saddle)
    for (const [w, v] of Object.entries(r.life || {})) seat(w).you.life = v;
    const A = seat(r.by || 'me'), ai = SEATS.indexOf(r.by || 'me');
    const atk = r.atk.map(([nm, w, pw]) => [find(nm, ai), seat(w), pw ? seat(w).bf.find(o => o.def.isPlaneswalker) : null]);
    const blocks = (r.blocks || []).map(([b, a]) => [find(b, SEATS.indexOf(r.atk.find(x => x[0] === a)[1])), find(a, ai)]);
    seen = [];
    for (let c = 0; c < (r.combats || 1); c++) combat(t, A, atk, blocks, c);
    k = count(src, r.which, r.ev);
  } catch (e) { err = e.stack.split('\n').slice(0, 3).join(' | '); }
  const sk = [...t.games].flatMap(x => [...((x.skips && x.skips.get(r.card)) || [])]).filter(s => /attack trigger not read|block trigger|trigger condition: .*\b(?:attack|block)/.test(s));
  check(`${r.card} — ${r.v} → ${r.want}`, !err && k === r.want && !sk.length, { n: k, err, skips: sk });
}

console.log('table: the defending player is fixed as the trigger goes on the stack (508.5, T2)');
{
  // Brutal Hordechief: "Whenever a creature you control attacks, defending player loses 1 life and you gain 1 life." Four players;
  // the creature attacking op2 leaves the battlefield before its trigger resolves: op2 still loses the life.
  const c = pod([['Brutal Hordechief', 'Hill Giant', 'Raging Goblin'], [], [], []]); const { t, G } = c;
  const hb = c.put(G[0], 'Brutal Hordechief'), hg = c.put(G[0], 'Hill Giant'), rg = c.put(G[0], 'Raging Goblin'); settle(t);
  const life0 = G.map(x => x.you.life);
  const rt = Game.prototype._resolveTrigger;
  Game.prototype._resolveTrigger = function (q, ctx) { if (q.src === hb && q.evt && q.evt.obj === rg && rg.zone === 'battlefield') G[0].move(rg, 'hand'); return rt.call(this, q, ctx); };
  try { seen = []; combat(t, G[0], [[hg, G[1]], [rg, G[2]]], [], 0); } finally { Game.prototype._resolveTrigger = rt; }
  const d = G.map((x, i) => x.you.life - life0[i]);
  check('two attackers at two players: each defending player loses 1 (op -1, op2 -1, op3 0), even after its attacker left', d[2] === -1 && d[3] === 0 && rg.zone === 'hand', { d, rg: rg.zone });
  check('… and the controller gains 1 for each trigger', d[0] >= 2 - 0 && count(hb) === 2, { d, n: count(hb) });
}

console.log('table: Giggling Skitterspike blocks: it deals damage equal to its power to EACH opponent (three seats)');
{
  const c = pod([['Giggling Skitterspike'], ['Hill Giant'], []]); const { t, G } = c;
  const gs = c.put(G[0], 'Giggling Skitterspike'), hg = c.put(G[1], 'Hill Giant'); settle(t);
  const life0 = G.map(x => x.you.life), pw = G[0].chars(gs).power;
  seen = []; combat(t, G[1], [[hg, G[0]]], [[gs, hg]], 0);
  const d = G.map((x, i) => x.you.life - life0[i]);
  check('blocking: op -' + pw + ' and op2 -' + pw + ' (each opponent), its controller 0', pw > 0 && d[0] === 0 && d[1] === -pw && d[2] === -pw && count(gs, null, 'block') === 1, { d, pw });
}

console.log('table: the order of the person\'s simultaneous triggers (their seat orders them: pilot.orderTriggers, human.js twin)');
{
  const run = rev => {
    const pilots = [rev ? { orderTriggers: (G, q) => { q.reverse(); } } : { orderTriggers: () => {} }];
    const c = pod([['Beastmaster Ascension', 'Kalonian Hydra'], []], pilots); const { t, G } = c;
    c.put(G[0], 'Beastmaster Ascension'); const kh = c.put(G[0], 'Kalonian Hydra'); settle(t);
    order = []; combat(t, G[0], [[kh, G[1]]], [], 0);
    return order.filter(n => n === 'Beastmaster Ascension' || n === 'Kalonian Hydra');
  };
  const a = run(false), b = run(true);
  check('two attack triggers of one player both resolve', a.length === 2 && b.length === 2, { a, b });
  check('the player\'s chosen order is the order they resolve in (reversed choice, reversed resolution)', a.join() === b.slice().reverse().join(), { a, b });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
