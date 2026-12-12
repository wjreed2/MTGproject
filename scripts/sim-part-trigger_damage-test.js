#!/usr/bin/env node
'use strict';
// Part table test: trigger:deal_combat_damage, trigger:deals_damage, trigger:dealt_damage (P30; reader
// engine2/sim/read/trigger_damage.js, decided over damage batches by engine2/sim/damage-events.js). WHEN a damage trigger
// fires, on real cards in real combats (Game#combatPhase, Table#duel) and real spells at a two- or four-seat table: "this
// deals combat damage to a player / an opponent / a creature / a player or planeswalker", "deals damage" of any kind, "one or
// more creatures you control deal combat damage to a player" (once per player per damage step), "a <type> you control",
// "is dealt damage" with "that much", "a source deals damage to you", "you're dealt combat damage", a creature dealt damage
// that survives or dies this turn, first strike / double strike (two damage events), trample (blocker and player), prevented
// and 0 damage, the amount and the damaged player handed to the effect, noncombat damage from a creature (fight, bite),
// infect and lifelink, the order of the person's simultaneous triggers. What the triggers then do belongs to other parts.
// Rows: scripts/fixtures/parts/trigger_damage.json. No DB; CardIRs: scripts/fixtures/parts/trigger_damage-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TD = require('../engine2/sim/read/trigger_damage');
const fx = require('./fixtures/parts/trigger_damage-cards.json').cards;
const T = require('./fixtures/parts/trigger_damage.json');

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
const DMG = TD.EVENTS;
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger) seen.push({ src: q.src, rec: q.rec, evt: q.evt || {}, g: this }); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); return rt0.call(this, q, ctx); };
const hits = (src, which, ev) => seen.filter(s => s.src === src && (ev ? s.rec.a.trigger.event === ev : DMG.has(s.rec.a.trigger.event)) && (!which || String(s.rec.a.text || '').includes(which)));
const SEATS = ['me', 'op', 'op2', 'op3'];
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;

function pod(lists, pilots) {
  const seats = lists.map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: SEATS[i], pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (pilots && pilots[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  const put = (G, name, zone) => {
    const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => same(x, base(name)))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    G.move(ob, zone || 'battlefield'); ob.sick = false; ob.tapped = false; G.dirty(); return ob;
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

console.log('reader: every damage trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (DMG.has(r.a.trigger.event) && !r.keyword) { const rd = TD.read(r, dd); if (rd.unread) un.push(d.name + ': ' + rd.unread); }
  check('no fixture card has an unread damage trigger', !un.length, un);
}
console.log('reader: wordings');
{
  const R = (text, ev, cond) => TD.read({ a: { text, trigger: { event: ev || 'deal_combat_damage', condition: cond ? { text: cond } : undefined } } }, { name: 'Test Card' });
  const side = x => x ? Object.keys(x).filter(k => k !== 'test' && x[k]).sort().join('+') || 'filter' : null;
  const cases = [
    ['Whenever this creature deals combat damage to a player, draw a card.', { form: 'source', combat: true, from: 'self', to: 'player' }],
    ['Whenever Test Card deals combat damage to a player, draw a card.', { from: 'self', to: 'player' }],
    ['Whenever this creature deals combat damage to an opponent, draw a card.', { to: 'player' }],
    ['Whenever this creature deals combat damage to a creature, destroy that creature.', { to: 'filter' }],
    ['Whenever this creature deals combat damage to a player or planeswalker, draw a card.', { from: 'self' }],
    ['Whenever this creature deals damage, you gain that much life.', { combat: null, from: 'self', to: null }],
    ['Whenever this creature deals damage to an opponent, draw a card.', { combat: null, to: 'player' }],
    ['Whenever a source you control deals noncombat damage to an opponent, draw a card.', { combat: false, to: 'player' }],
    ['Whenever one or more creatures you control deal combat damage to a player, draw a card.', { from: 'plural', to: 'player' }],
    ['Whenever a Ninja you control deals combat damage to a player, draw a card.', { from: 'filter', to: 'player' }],
    ['Whenever equipped creature deals combat damage to a player, draw a card.', { from: 'attached', to: 'player' }],
    ['Whenever this creature is dealt damage, it deals that much damage to any target.', { form: 'recipient', to: 'self' }],
    ['Whenever a source deals damage to you, draw a card.', { form: 'source', to: 'player' }],
    ['Whenever you\'re dealt combat damage, draw a card.', { form: 'recipient', combat: true, to: 'player' }],
    ['Whenever combat damage is dealt to you, draw a card.', { form: 'recipient', combat: true, to: 'player' }],
    ['Whenever this creature is dealt damage for the first time each turn, draw a card.', { firstTime: true }],
    ['Whenever this creature deals 3 or more damage to an opponent, draw a card.', { min: 3 }],
    ['Whenever an opponent is dealt 2 or more damage by a single source, draw a card.', { min: 2, bySource: true }],
    ['Whenever this creature enters or deals combat damage to a player, draw a card.', { from: 'self', pair: true }],
    ['Whenever your commander deals combat damage to a player, draw a card.', { from: 'filter', to: 'player' }],
    ['When Test Card enters and whenever a creature you control deals combat damage to a player, draw a card.', { from: 'filter', to: 'player', pair: true }],
  ];
  for (const [text, want] of cases) {
    const rd = R(text);
    const got = { form: rd.form, combat: rd.combat, from: side(rd.from), to: side(rd.to), firstTime: rd.firstTime, min: rd.min, bySource: rd.bySource, pair: !!rd.pair };
    if (rd.from && rd.from.plural) got.from = 'plural';
    const ok = !rd.unread && Object.keys(want).every(k => JSON.stringify(got[k]) === JSON.stringify(want[k]));
    check(`"${text.slice(0, 90)}" -> ${JSON.stringify(want)}`, ok, rd.unread ? rd : got);
  }
  check('renown is its keyword\'s', R('Renown 1').kw === 'renown');
  { // T23 read it (Cartographer's Hawk; played in scripts/fixtures/parts/t23.json): combat damage from this creature to a player, only one with more lands than you
    const rd = R('Whenever this creature deals combat damage to a player who controls more lands than you, draw a card.');
    check('"Whenever this creature deals combat damage to a player who controls more lands than you" is read: combat, from this creature, to a player (the lands test is the player filter)', !rd.unread && rd.combat === true && !!(rd.from && rd.from.self) && !!(rd.to && rd.to.player), rd); }
  check('"is dealt excess damage" is read, on the excess (120.4a)', R('Whenever a creature an opponent controls is dealt excess damage, draw a card.', 'dealt_damage').excess === true);
  check('a real condition ("if you have no cards in hand") is the condition part\'s, not read here', !R('Whenever this creature deals combat damage to a player, if you have no cards in hand, draw a card.', null, 'if you have no cards in hand').condRead);
  check('a condition that restates the head ("deals combat damage to a player") is read here', !!R('Whenever this creature deals combat damage to a player, draw a card.', null, 'deals combat damage to a player').condRead);
}

console.log('table: which damage sets off which triggers');
for (const r of T.rows) {
  const n = r.seats || 2;
  const lists = SEATS.slice(0, n).map(s => (r[s] || []).concat(s === (r.src || 'me') ? [r.card] : []).concat(s === 'op' ? ['Liliana of the Veil'] : []).concat(r.cast && s === (r.caster || 'me') ? [r.cast] : []).concat(r.fog && s === r.fog ? ['Fog'] : []));
  const ctx = pod(lists);
  const { t, G } = ctx;
  const seat = w => G[SEATS.indexOf(w)];
  const objs = SEATS.slice(0, n).map(() => ({}));
  let err = null, src = null, got = [], extra = {};
  try {
    SEATS.slice(0, n).forEach((s, i) => { for (const nm of r[s] || []) objs[i][nm] = ctx.put(G[i], nm); });
    const si = SEATS.indexOf(r.src || 'me');
    src = objs[si][r.card] || G[si].bf.find(o => same(o, r.card)) || ctx.put(G[si], r.card);
    if ((r.atk || []).some(x => x[2])) for (const x of r.atk) if (x[2]) { const D = seat(x[1]); if (!D.bf.some(o => o.def.isPlaneswalker)) ctx.put(D, 'Liliana of the Veil'); }
    for (const x of G) for (const c of x.you.library.filter(o => !o.def.types.has('land') && !(r.cast && same(o, r.cast)) && !same(o, 'Fog')).slice(0, 3)) x.move(c, 'hand');   // something to discard
    for (const w of [r.fog, r.cast ? r.caster || 'me' : null].filter(Boolean)) for (const l of ['Mountain', 'Mountain', 'Forest', 'Forest']) ctx.put(seat(w), l);   // mana for the spell
    settle(t);
    const find = (nm, i) => { const b = nm.replace(/^[a-z0-9]+:/, ''); if (i != null && objs[i][b]) return objs[i][b]; for (let j = 0; j < n; j++) if (objs[j][b]) return objs[j][b]; if (b === r.card) return src; throw new Error('no ' + nm); };
    for (const [a, h] of r.attach || []) { const ao = find(a), host = find(h); ao.attachedTo = host; (ao.home || G[0]).dirty(); }
    if (r.curse) src.enchantsPlayer = seat(r.curse);
    for (const [w, v] of Object.entries(r.life || {})) seat(w).you.life = v;
    for (const [nm, k] of Object.entries(r.counters || {})) { const o = find(nm); o.home.addCounter(o, '+1/+1', k); }
    if (r.powerZero) for (const nm of r.powerZero) { const o = find(nm); o.counters = Object.assign({}, o.counters, { '-1/-1': 9 }); }
    const hand0 = G.map(x => x.you.hand.length), life0 = G.map(x => x.you.life), poison0 = G.map(x => x.you.poison || 0);
    seen = [];
    t.active = seat(r.by || 'me');   // the turn the combat happens in (a fog lasts this turn only)
    if (r.fog) { const C = seat(r.fog); const f = ctx.put(C, 'Fog', 'hand'); C.cast(f, C.castable(f, 'hand')); settle(t); }
    if (r.cast) {   // a spell of seat 'caster' (default me), aimed by the AI pilot at the only legal targets of the row
      const C = seat(r.caster || 'me'); const sp = C.you.hand.find(o => same(o, r.cast)) || ctx.put(C, r.cast, 'hand');
      const p0 = C.pilot, pl = Object.create(p0);
      if (r.aim) { const want = r.aim.map(x => SEATS.includes(x) ? seat(x) : find(x)); pl.chooseTarget = function (g, cands) { const c = cands.find(x => want.includes(x) || want.includes(x && x.game)); return c !== undefined ? c : p0.chooseTarget.apply(this, arguments); };
        pl.chooseDamageTargets = (g, ctx2, spec) => (spec.cands || []).filter(c => (c.obj && want.includes(c.obj)) || (c.opp && want.includes(c.opp.game || c.opp)) || (c.self && want.includes(C))).slice(0, spec.n || 1); }
      C.pilot = pl; try { const info = C.castable(sp, 'hand'); if (!info) throw new Error('not castable: ' + r.cast); C.cast(sp, info); settle(t); } finally { C.pilot = p0; }
    }
    if (r.atk) {
      const A = seat(r.by || 'me'), ai = SEATS.indexOf(r.by || 'me');
      const atk = r.atk.map(([nm, w, pw]) => [find(nm, ai), seat(w), pw ? seat(w).bf.find(o => o.def.isPlaneswalker) : null]);
      const blocks = (r.blocks || []).map(([b, a]) => [find(b), find(a, ai)]);
      combat(t, A, atk, blocks, 0);
    }
    got = hits(src, r.which, r.ev);
    extra = { hand: G.map((x, i) => x.you.hand.length - hand0[i]), life: G.map((x, i) => x.you.life - life0[i]), poison: G.map((x, i) => (x.you.poison || 0) - poison0[i]) };
  } catch (e) { err = e.stack.split('\n').slice(0, 3).join(' | '); }
  const sk = [...t.games].flatMap(x => [...((x.skips && x.skips.get(r.card)) || [])]).filter(s => /damage trigger not read|trigger condition/.test(s));
  let ok = !err && got.length === r.want && !sk.length;
  const why = { n: got.length, err, skips: sk };
  // "that much" / "that many" and "that player": the trigger carries the amount and the damaged player
  if (ok && r.amounts) { const a = got.map(s => s.evt.amount); why.amounts = a; ok = JSON.stringify(a) === JSON.stringify(r.amounts); }
  if (ok && r.victims) { const v = got.map(s => { const p = s.evt.victim || (s.evt.opp && s.evt.opp.game); return p ? SEATS[G.indexOf(p)] : null; }); why.victims = v; ok = JSON.stringify(v) === JSON.stringify(r.victims); }
  if (ok && r.stays) for (const nm of r.stays) { const o = G.flatMap(x => x.bf).find(x => same(x, nm)); why['stays:' + nm] = !!o; if (!o) ok = false; }
  if (ok && r.gone) { const left = r.gone[1].filter(nm => G.some(x => x.bf.some(o => same(o, nm)))).length; why.gone = r.gone[1].length - left; if (why.gone !== r.gone[0]) ok = false; }
  if (ok && r.expect) for (const [k, v] of Object.entries(r.expect)) { const [what, w] = k.split(':'); const x = extra[what] && extra[what][SEATS.indexOf(w)]; why[k] = x; if (x !== v) ok = false; }
  if (process.env.ROW && r.v.includes(process.env.ROW)) { for (const x of G) console.log((x.log || []).slice(-40).map(l => l.text).join('\n')); console.log(got.map(s => [s.rec.a.text, s.evt.amount])); }
  check(`${r.card} — ${r.v} → ${r.want}`, ok, why);
}

console.log('table: the order of the person\'s simultaneous damage triggers (their seat orders them: pilot.orderTriggers, human.js twin)');
{
  const run = rev => {
    const pilots = [rev ? { orderTriggers: (G, q) => { q.reverse(); } } : { orderTriggers: () => {} }];
    const c = pod([['Ohran Frostfang', 'Bident of Thassa', 'Hill Giant'], []], pilots); const { t, G } = c;
    c.put(G[0], 'Ohran Frostfang'); c.put(G[0], 'Bident of Thassa'); const hg = c.put(G[0], 'Hill Giant'); settle(t);
    order = []; seen = []; combat(t, G[0], [[hg, G[1]]], [], 0);
    return order.filter(n => n === 'Ohran Frostfang' || n === 'Bident of Thassa');
  };
  const a = run(false), b = run(true);
  check('two "a creature you control deals combat damage to a player" triggers of one player both resolve', a.length === 2 && b.length === 2, { a, b });
  check('the player\'s chosen order is the order they resolve in (reversed choice, reversed resolution)', a.join() === b.slice().reverse().join(), { a, b });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
