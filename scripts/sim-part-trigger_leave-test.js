#!/usr/bin/env node
'use strict';
// Part table test: trigger:dies, trigger:ltb, trigger:put_into_graveyard, trigger:sacrifice (P27; reader
// engine2/sim/read/trigger_leave.js, under the names read/trigger_<event>.js). WHEN a leaving trigger fires, on real cards at a
// two-seat table: "when this dies", "whenever another creature dies", "a creature you control", an opponent's, by type, token or
// nontoken, "one or more" once per batch, "dies or is put into exile", leaves the battlefield for any zone, "put into a graveyard
// from anywhere" and from the battlefield for noncreatures, sacrifice triggers, last known information (power, counters, types,
// controller; 603.10a), creatures dying together each seeing the others, a token dying, a commander that goes to the command
// zone still having died, a creature exiled instead, "if it had no counters / a +1/+1 counter" (603.4 on the last known
// counters), "return it" finding the card only while it is the same object (400.7), doubling (Teysa Karlov), the order of the
// person's simultaneous triggers. What the triggers then do belongs to other parts; here we count them (and check the few
// outcomes the timing decides).
// Rows: scripts/fixtures/parts/trigger_leave.json. No DB; CardIRs: scripts/fixtures/parts/trigger_leave-cards.json.
// Card-lock proof (engine2/fixtures/card-lock-proven.json): Turntimber Sower and Myth Unbound are played by name in the rows.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TL = require('../engine2/sim/read/trigger_leave');
const fx = require('./fixtures/parts/trigger_leave-cards.json').cards;
const T = require('./fixtures/parts/trigger_leave.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name) || fx.find(x => x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin', 'Llanowar Elves'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 3 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [], order = [];
const LEAVE = new Set(['dies', 'ltb', 'put_into_graveyard', 'sacrifice']);
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger) seen.push({ src: q.src, rec: q.rec }); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); return rt0.call(this, q, ctx); };
const count = (src, which, any) => seen.filter(s => s.src === src && (any || LEAVE.has(s.rec.a.trigger.event)) && (!which || String(s.rec.a.text || '').includes(which))).length;

function pod(n0, n1, pilots) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (pilots && pilots[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
  const take = (G, name) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name, opts) => {
    const ob = take(G, name); opts = opts || {};
    if (opts.token) ob.isToken = true;
    G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false;
    if (opts.plus1) { ob.counters = Object.assign({}, ob.counters || {}, { '+1/+1': 1 }); }
    if (opts.zombie || opts.sub) ob.addedSubs = [{ sub: opts.sub || 'zombie', entry: ob.bfEntries || 0 }];   // "becomes a <type> in addition to its other types" (effects.js change_type)
    G.dirty(); return ob;
  };
  return { t, g: t.games[0], o: t.games[1], take, put, find };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const onBf = (G, name) => G.bf.find(x => x.def.name === name || x.def.name.split(' // ')[0] === name);

console.log('reader: every leaving trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (LEAVE.has(r.a.trigger.event)) { const rd = TL.read(r, dd); if (rd.unread) un.push(d.name + ': ' + rd.unread); }
  check('no fixture card has an unread leaving trigger', !un.length, un);
}
console.log('reader: wordings');
{
  const R = (text, ev) => TL.read({ a: { text, trigger: { event: ev || 'dies', condition: null } } }, { name: 'Test Card' });
  const cases = [
    ['When this creature dies, draw a card.', { self: true, hear: ['dies'] }],
    ['When Test Card dies, draw a card.', { self: true, hear: ['dies'] }],
    ['Whenever another creature dies, draw a card.', { other: true, whose: 'any', hear: ['dies'] }],
    ['Whenever a creature you control dies, draw a card.', { whose: 'you' }],
    ['Whenever a creature an opponent controls dies, draw a card.', { whose: 'opp' }],
    ['Whenever another Zombie you control dies, draw a card.', { other: true, whose: 'you', alts: [{ noun: 'zombie', all: [] }] }],
    ['Whenever a nontoken creature you control dies, draw a card.', { adj: { token: false } }],
    ['Whenever a creature token dies, draw a card.', { adj: { token: true } }],
    ['Whenever one or more other creatures die, draw a card.', { n: 'some', other: true }],
    ['Whenever two or more nontoken creatures you control die, draw a card.', { n: 2, whose: 'you' }],
    ['When Test Card dies or is put into exile from the battlefield, draw a card.', { self: true, orExile: true }],
    ['When this creature leaves the battlefield, draw a card.', { self: true, hear: ['ltb'] }],
    ['When this creature enters or leaves the battlefield, draw a card.', { self: true, pair: 'etb', hear: ['ltb'] }],
    ['When this artifact is put into a graveyard from the battlefield, draw a card.', { self: true, hear: ['dies'], from: 'battlefield' }],
    ['When Test Card is put into a graveyard from anywhere, draw a card.', { self: true, from: 'anywhere', hear: ['to_graveyard', 'dies'] }],
    ['Whenever a creature is put into an opponent\'s graveyard from the battlefield, draw a card.', { owner: 'opp', hear: ['dies'] }],
    ['Whenever a creature you control with a +1/+1 counter on it dies, draw a card.', { adj: { counter: '+1/+1' } }],
    ['Whenever a creature you control with toughness 4 or greater dies, draw a card.', { adj: { toughness: { op: '>=', n: 4 } } }],
    ['Whenever a creature you control without flying dies, draw a card.', { adj: { notKws: ['flying'] } }],
    ['Whenever a creature dealt damage by this creature this turn dies, draw a card.', { adj: { dealtBy: 'self' } }],
    ['Whenever an attacking creature you control dies, draw a card.', { adj: { attacking: true } }],
    ['When enchanted creature dies, draw a card.', { attached: 'enchanted' }],
    ['Whenever equipped creature dies, draw a card.', { attached: 'equipped' }],
    ['When this creature dies during combat, draw a card.', { self: true, during: 'combat' }],
    ['Whenever one or more creatures you control leave the battlefield without dying, draw a card.', { n: 'some', withoutDying: true, hear: ['ltb'] }],
    ['Whenever you sacrifice a Clue, draw a card.', { who: 'you', hear: ['sacrifice'], alts: [{ noun: 'clue', all: [] }] }],
    ['Whenever a player sacrifices a permanent, draw a card.', { who: 'any' }],
    ['Whenever an opponent sacrifices a creature, draw a card.', { who: 'opp' }],
    ['Whenever you sacrifice another permanent, draw a card.', { who: 'you', other: true }],
    ['When you sacrifice this Aura, draw a card.', { self: true, who: 'you' }],
  ];
  for (const [text, want] of cases) { const ev = /sacrific/.test(text) ? 'sacrifice' : /leave/.test(text) ? 'ltb' : /from anywhere/.test(text) ? 'put_into_graveyard' : 'dies'; const rd = R(text, ev); const ok = !rd.unread && Object.keys(want).every(k => JSON.stringify(k === 'adj' ? Object.fromEntries(Object.keys(want.adj).map(j => [j, rd.adj[j]])) : rd[k]) === JSON.stringify(want[k])); check(`"${text.slice(0, 90)}" -> ${JSON.stringify(want)}`, ok, rd); }
  check('"when the creature it haunts dies" -> unread (keyword:haunt tail)', !!R('When the creature this card haunts dies, draw a card.').unread);
  check('"Soulshift 2" -> its keyword\'s', R('Soulshift 2').kw === 'soulshift');
  check('Teysa Karlov: "a creature dying causes … an additional time" read as a dying trigger_extra', !!TL.dyingExtraOf('If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.'));
}

function act(ctx, a) {
  const { t, g, o, put, find } = ctx;
  const G = a[0] === 'me' ? g : o;
  const named = s => { const [seat, n] = s.split(':'); const H = seat === 'me' ? g : o; return onBf(H, n) || onBf(H === g ? o : g, n); };
  switch (a[1]) {
    case 'put': put(G, a[2], a[3]); break;
    case 'attach': { const w = named('me:' + a[2]), h = named('me:' + a[3]); if (!w || !h) throw new Error('attach: not on the battlefield: ' + a[2] + ' / ' + a[3]); w.attachedTo = h; for (const x of t.games) x.dirty(); break; }   // an Equipment / Aura already on it
    case 'die': { const x = onBf(G, a[2]); if (!x) throw new Error('not on the battlefield: ' + a[2]); G.destroy(x); break; }
    case 'sweep': { for (const s of a[2]) { const x = named(s); if (x) x.damage = 99; } for (const x of t.games) x.dirty(); t.settle(); break; }   // one state-based check for every player (704.3)
    case 'bounce': { const x = onBf(G, a[2]); G.move(x, 'hand'); break; }
    case 'exile': { const x = onBf(G, a[2]); if (x) G.move(x, 'exile'); break; }
    case 'sac': { const x = onBf(G, a[2]); if (!x) throw new Error('not on the battlefield: ' + a[2]); G.sacrifice(x); break; }
    case 'discard': { const x = find(G, a[2], ['hand']); G.discard(x); break; }
    case 'mill': { const x = find(G, a[2], ['library']); G.move(x, 'graveyard'); break; }
    case 'steal': { const x = named(a[2]); G.takeControl(x, {}); break; }
    case 'land': { const x = find(G, a[2], ['library', 'hand']); G.move(x, 'battlefield'); break; }
    case 'sacclue': { const x = G.bf.find(y => (y.def.subLc || []).includes('clue')); if (!x) throw new Error('no Clue'); G.sacrifice(x); break; }
    default: throw new Error('act ' + a[1]);
  }
  settle(t);
}

console.log('table: which leaving events set off which triggers');
for (const r of T.rows) {
  const names = [r.card].concat(r.src ? [r.src] : []).concat((r.setup || []).concat(r.acts).filter(a => a[0] === 'me' && typeof a[2] === 'string' && !/:/.test(a[2])).map(a => a[2]));
  const oppNames = (r.setup || []).concat(r.acts).filter(a => a[0] === 'opp' && typeof a[2] === 'string').map(a => a[2]);
  const ctx = pod(names, oppNames);
  const { t, g, take } = ctx;
  let src;
  const name = r.src || r.card;
  if (r.zone === 'hand') { src = take(g, name); g.move(src, 'hand'); }
  else if (r.zone === 'library') src = take(g, name);
  else src = ctx.put(g, name);
  settle(t);
  for (const a of r.setup || []) act(ctx, a);
  seen = [];
  let err = null;
  try { for (const a of r.acts) act(ctx, a); if (r.settle) settle(t); } catch (e) { err = e.message; }   // settle: let the triggers resolve (a delayed trigger an enters trigger makes)
  const sk = [...t.games].flatMap(x => [...((x.skips && x.skips.get(name)) || [])]);
  const n = count(src, r.which, r.any);
  check(`${name}${r.src ? ' (with ' + r.card + ')' : ''} — ${r.v} → ${r.want}`, !err && n === r.want, { n, err, skips: sk });
}

console.log('table: "if it had a +1/+1 counter / no counters on it" reads the last known counters (603.4, 603.10a)');
{
  const tok = g => g.bf.filter(x => x.isToken).length;
  { const c = pod(["Basri's Lieutenant"], []); const { t, g } = c; const bl = c.put(g, "Basri's Lieutenant"); c.put(g, 'Hill Giant', { plus1: true }); c.put(g, 'Llanowar Elves'); settle(t); seen = [];
    const k0 = tok(g); act(c, ['me', 'die', 'Llanowar Elves']);
    check("Basri's Lieutenant: a creature with no +1/+1 counter dies → no trigger, no Knight", count(bl) === 0 && tok(g) === k0, { n: count(bl), tokens: tok(g) - k0 });
    act(c, ['me', 'die', 'Hill Giant']);
    check("Basri's Lieutenant: a creature with a +1/+1 counter dies → it triggers and makes a 2/2 Knight", count(bl) === 1 && tok(g) === k0 + 1, { n: count(bl), tokens: tok(g) - k0 }); }
  { const c = pod(['Grakmaw, Skyclave Ravager'], []); const { t, g } = c; const gk = c.put(g, 'Grakmaw, Skyclave Ravager'); c.put(g, 'Hill Giant', { plus1: true }); c.put(g, 'Llanowar Elves'); settle(t); seen = [];
    act(c, ['me', 'die', 'Llanowar Elves']); const n1 = count(gk, 'another'); act(c, ['me', 'die', 'Hill Giant']); const n2 = count(gk, 'another');
    check('Grakmaw: another creature dies without a +1/+1 counter → no trigger; with one → one', n1 === 0 && n2 === 1, { n1, n2 }); }
  { const c = pod(['Unstoppable Slasher'], []); const { t, g } = c; const us = c.put(g, 'Unstoppable Slasher'); settle(t); seen = [];
    act(c, ['me', 'die', 'Unstoppable Slasher']);
    check('Unstoppable Slasher: dies with no counters → it triggers and returns tapped with two stun counters', count(us) === 1 && us.zone === 'battlefield' && us.tapped && (us.counters || {}).stun === 2, { n: count(us), zone: us.zone, c: us.counters });
    seen = []; act(c, ['me', 'die', 'Unstoppable Slasher']);
    check('Unstoppable Slasher: dies again with its stun counters → no trigger, it stays in the graveyard', count(us) === 0 && us.zone === 'graveyard', { n: count(us), zone: us.zone }); }
}

console.log('table: "return it / that card" finds the card only while it is the same object (400.7)');
{
  const withHook = (fn, body) => { const rt = Game.prototype._resolveTrigger; Game.prototype._resolveTrigger = function (q, ctx) { fn(q, this); return rt.call(this, q, ctx); }; try { body(); } finally { Game.prototype._resolveTrigger = rt; } };
  { const c = pod(['Gift of Immortality'], []); const { t, g } = c; const hg = c.put(g, 'Hill Giant'); const gift = c.take(g, 'Gift of Immortality'); g.move(gift, 'battlefield', { attachTo: hg }); settle(t); seen = [];
    act(c, ['me', 'die', 'Hill Giant']);
    check('Gift of Immortality: the enchanted creature dies → it triggers and returns it', count(gift) === 1 && hg.zone === 'battlefield', { n: count(gift), zone: hg.zone }); }
  { const c = pod(['Gift of Immortality'], []); const { t, g } = c; const hg = c.put(g, 'Hill Giant'); const gift = c.take(g, 'Gift of Immortality'); g.move(gift, 'battlefield', { attachTo: hg }); settle(t); seen = [];
    withHook((q, G) => { if (q.src === gift && hg.zone === 'graveyard') { G.move(hg, 'exile'); } }, () => act(c, ['me', 'die', 'Hill Giant']));
    check('Gift of Immortality: the card was exiled from the graveyard before it resolves → nothing returns', count(gift) === 1 && hg.zone === 'exile', { n: count(gift), zone: hg.zone }); }
  { const c = pod(['Luminous Broodmoth'], []); const { t, g } = c; const lb = c.put(g, 'Luminous Broodmoth'); const hg = c.put(g, 'Hill Giant'); settle(t); seen = [];
    act(c, ['me', 'die', 'Hill Giant']);
    check('Luminous Broodmoth: a creature without flying dies → it returns with a flying counter', count(lb) === 1 && hg.zone === 'battlefield' && (hg.counters || {}).flying === 1, { n: count(lb), zone: hg.zone, c: hg.counters }); }
  { const c = pod(['Luminous Broodmoth'], []); const { t, g } = c; const lb = c.put(g, 'Luminous Broodmoth'); const hg = c.put(g, 'Hill Giant'); settle(t); seen = [];
    withHook((q, G) => { if (q.src === lb && hg.zone === 'graveyard') { G.move(hg, 'hand'); G.move(hg, 'graveyard'); } }, () => act(c, ['me', 'die', 'Hill Giant']));
    check('Luminous Broodmoth: the card left the graveyard and came back (a new object) → it does not return', count(lb) === 1 && hg.zone === 'graveyard', { n: count(lb), zone: hg.zone }); }
  { const c = pod(['Unstoppable Slasher'], []); const { t, g } = c; const us = c.put(g, 'Unstoppable Slasher'); settle(t); seen = [];
    withHook((q, G) => { if (q.src === us && us.zone === 'graveyard') { G.move(us, 'exile'); } }, () => act(c, ['me', 'die', 'Unstoppable Slasher']));
    check('Unstoppable Slasher: exiled from the graveyard before it resolves → it stays in exile', count(us) === 1 && us.zone === 'exile', { n: count(us), zone: us.zone }); }
}

console.log('table: the order of the person\'s simultaneous triggers (their seat orders them: pilot.orderTriggers, human.js twin)');
{
  const run = rev => {
    const pilots = [rev ? { orderTriggers: (G, q) => { q.reverse(); } } : { orderTriggers: () => {} }];
    const c = pod(['Zulaport Cutthroat', 'Blood Artist'], [], pilots); const { t, g } = c;
    c.put(g, 'Zulaport Cutthroat'); c.put(g, 'Blood Artist'); c.put(g, 'Hill Giant'); settle(t);
    order = []; act(c, ['me', 'die', 'Hill Giant']);
    return order.filter(n => n === 'Zulaport Cutthroat' || n === 'Blood Artist');
  };
  const a = run(false), b = run(true);
  check('two dies triggers of one player both resolve', a.length === 2 && b.length === 2, { a, b });
  check('the player\'s chosen order is the order they resolve in (reversed choice, reversed resolution)', a.join() === b.slice().reverse().join(), { a, b });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
