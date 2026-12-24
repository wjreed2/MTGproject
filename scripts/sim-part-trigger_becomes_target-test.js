#!/usr/bin/env node
'use strict';
// Part table test: trigger:becomes_target (P31b; reader engine2/sim/read/trigger_becomes_target.js): WHEN a "becomes the
// target of" trigger fires, on real cards at a two-seat table: what is aimed at (itself, the enchanted creature, a permanent of
// a kind and controller, a player), by what (a spell, an ability, an activated ability, an Aura spell, an instant or sorcery
// spell, a cast spell for heroic, not a copy), whose (yours, an opponent's), the first time each turn, once for one spell
// aimed at several, only once each turn. Each aim goes through Game#becameTargets, the one place the event starts (spells,
// abilities, triggers and copies all call it as they are put on the stack); one row casts a real spell end to end. What the
// triggers then do belongs to other parts; here we count how many times each trigger goes on the stack.
// Rows: scripts/fixtures/parts/trigger_becomes_target.json. No DB; CardIRs: scripts/fixtures/parts/trigger_becomes_target-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TB = require('../engine2/sim/read/trigger_becomes_target');
const fx = require('./fixtures/parts/trigger_becomes_target-cards.json').cards;
const T = require('./fixtures/parts/trigger_becomes_target.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name) || fx.find(x => x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Goldspan Dragon', 'Giant Growth', 'Pacifism'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [], order = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && q.rec.a.trigger.event === 'becomes_target' && !q.rec.keyword) seen.push(q.src); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); return rt0.call(this, q, ctx); };
const count = src => seen.filter(s => s === src).length;

function pod(n0, n1, pilots) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (pilots && pilots[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
  const take = (G, name) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name, zone) => { const ob = take(G, name); G.move(ob, zone || 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const newTurn = t => { t.round = (t.round || 1) + 1; for (const x of t.games) { x.turn++; x.turnSeq++; x.turnKey = 'y' + x.turnSeq; } };

console.log('reader: every becomes-target trigger of the fixture cards is read (the crime card is a tail: unread)');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (r.a.trigger.event === 'becomes_target' && !r.keyword) { const rd = TB.read(r, dd); if (rd.unread) un.push(d.name); }
  check('none unread (P31e: the crime heads, Patrolling Peacemaker too, are commits_crime triggers now)', un.length === 0, un);
}
console.log('reader: wordings');
{
  const R = (text, cond) => TB.read({ a: { text, trigger: { event: 'becomes_target', condition: cond ? { text: cond } : null } } }, { name: 'Test Card, the Tester' });
  const cases = [
    ['Whenever this creature becomes the target of a spell or ability, draw a card.', { self: true, by: 'any', what: 'spell_or_ability' }],
    ['When Test Card becomes the target of a spell, sacrifice it.', { self: true, what: 'spell' }],
    ['Whenever this creature becomes the target of a spell or ability an opponent controls, draw.', { self: true, by: 'opp' }],
    ['Whenever this creature becomes the target of a spell or ability you control for the first time each turn, draw.', { self: true, by: 'you', first: true }],
    ['Heroic — Whenever you cast a spell that targets this creature, draw.', { self: true, cast: true, by: 'you', what: 'spell' }],
    ['When enchanted creature becomes the target of a spell or ability, destroy this Aura.', { enchanted: true }],
    ['Whenever this creature attacks, blocks, or becomes the target of a spell, draw.', { self: true, what: 'spell' }],
    ['Whenever you or a permanent you control becomes the target of a spell or ability an opponent controls, draw.', { player: 'you', by: 'opp' }],
    ['Whenever you and/or at least one permanent you control becomes the target of a spell or ability an opponent controls, draw.', { player: 'you', some: true }],
    ['Whenever a Dragon you control becomes the target of a spell or ability an opponent controls, draw.', { perm: { types: [], subs: ['dragon'], whose: 'you' } }],
    ['Whenever a creature an opponent controls becomes the target of a spell or ability you control, draw.', { by: 'you', perm: { types: ['creature'], subs: [], whose: 'opp' } }],
    ['Whenever a Wolf or Werewolf you control becomes the target of an instant or sorcery spell, draw.', { what: 'instant_sorcery', perm: { types: [], subs: ['wolf', 'werewolf'], whose: 'you' } }],
    ['Whenever one or more creatures you control become the target of an activated ability, draw.', { what: 'activated', some: true }],
    ['Whenever Test Card or another Spirit you control becomes the target of a spell, it phases out.', { perm: { types: [], subs: ['spirit'], whose: 'you', orSelf: true, other: true } }],
    // T326 (Surrak, Elusive Hunter): the creature spell on the stack too (playing rows in sim-part-t326)
    ['Whenever a creature you control or a creature spell you control becomes the target of a spell or ability an opponent controls, draw.', { by: 'opp', what: 'spell_or_ability', perm: { types: ['creature'], subs: [], whose: 'you', orSpell: 'creature' } }],
    // c5c34c (Mirror-Shield Hoplite): a backup ability is the backup keyword's trigger (k7c.js backupRec idx 'backup'; playing rows in sim-part-c5)
    ['Whenever a creature you control becomes the target of a backup ability, draw.', { what: 'backup' }],
  ];
  for (const [text, want] of cases) { const rd = R(text); const ok = !rd.unread && Object.keys(want).every(k => JSON.stringify(rd[k]) === JSON.stringify(want[k])); check(`"${text.slice(0, 80)}" -> ${JSON.stringify(want)}`, ok, rd); }
  for (const t of ['Whenever you commit a crime, draw a card.'])
    check(`"${t.slice(0, 80)}" -> unread (tail)`, !!R(t).unread);
}

// One aim: caster seat aims a spell (Giant Growth), an Aura spell (Pacifism), a copy, or an activated / triggered ability at targets.
function aim(t, G, kind, targets) {
  let spell = null; const ctx = { src: null };
  if (kind === 'spell' || kind === 'aura' || kind === 'copy') {
    const name = kind === 'aura' ? 'Pacifism' : 'Giant Growth';
    spell = G.you.library.find(x => x.def.name === name) || G.you.hand.find(x => x.def.name === name);
    if (kind === 'copy') { spell = G.newObj(spell.def, 'gone'); spell.isCopy = true; }
  } else if (kind === 'triggered') ctx.trigger = true;
  const perms = targets.filter(x => !x.player), players = targets.filter(x => x.player);
  if (players.length) ctx.tpPick = new Map(players.map((p, i) => [{ i }, p.player === G ? { self: true } : { opp: G.opps.find(q => q.game === p.player) }]));
  G.becameTargets(perms, spell, ctx);
}

console.log('table: what is aimed at, by what, whose; the first time each turn; once for one spell; only once each turn');
for (const r of T.rows) {
  const { t, g, o, put } = pod([r.card], []);
  const src = put(g, r.card);
  const objs = {};
  const need = new Set(r.acts.flatMap(a => (a[2] ? [a[2]] : [])).concat(r.host ? [r.host] : []));
  for (const k of need) { const m = /^(mine|theirs|two):(.+)$/.exec(k); if (m && !objs[(m[1] === 'two' ? 'mine' : m[1]) + ':' + m[2]]) { const G = m[1] === 'theirs' ? o : g; objs[(m[1] === 'two' ? 'mine' : m[1]) + ':' + m[2]] = put(G, m[2]); } }
  if (r.counters) for (const [n, k] of Object.entries(r.counters)) { const x = objs['mine:' + n]; x.counters = Object.assign({}, x.counters || {}, { '+1/+1': k }); }
  if (r.host) { src.attachedTo = objs[r.host]; }
  g.dirty(); o.dirty(); settle(t);
  seen = [];
  for (const a of r.acts) {
    if (a[0] === 'newturn') { newTurn(t); continue; }
    const G = a[0] === 'me' ? g : o, tg = a[2];
    const targets = tg === 'self' ? [src] : tg === 'me' ? [{ player: g }] : tg === 'opp' ? [{ player: o }] : /^two:/.test(tg) ? [src, objs['mine:' + tg.slice(4)]] : [objs[tg]];
    aim(t, G, a[1], targets);
    settle(t);
  }
  const sk = [...t.games].flatMap(x => [...((x.skips && x.skips.get(r.card)) || [])]);
  check(`${r.card} — ${r.v}: ${r.acts.map(a => a.join(' ')).join(', ')} → ${r.want}`, count(src) === r.want, { n: count(src), skips: sk });
}

console.log('table: a real spell cast end to end (Game#cast announces the target, the trigger goes on the stack first)');
{
  const { t, g, take, put } = pod(['Heartfire Hero'], []);
  const src = put(g, 'Heartfire Hero'); g.dirty(); settle(t);
  const gg = take(g, 'Giant Growth'); g.move(gg, 'hand'); g.pool = { G: 1 }; g.you.manaPool = { G: 1 };
  for (const b of BASICS) { const l = g.you.library.find(x => x.def.name === b); if (l) g.move(l, 'battlefield'); }
  g.dirty(); settle(t); seen = [];
  const info = g.castable(gg, 'hand');
  check('Giant Growth is castable', !!info);
  if (info) { g.cast(gg, info); settle(t); }
  check('Heartfire Hero\'s trigger went on the stack once (first time this turn, your spell)', count(src) === 1, count(src));
  check('Giant Growth resolved on it (+3/+3 until end of turn)', g.chars(src).power >= 4, g.chars(src));
}

console.log('table: the order of the person\'s simultaneous triggers (their seat orders them: pilot.orderTriggers, human.js twin)');
{
  const run = rev => {
    const pilots = [rev ? { orderTriggers: (G, q) => { q.reverse(); } } : { orderTriggers: () => {} }];
    const { t, g, o, put } = pod(['Thunderbreak Regent', 'Unsettled Mariner'], [], pilots);
    const a = put(g, 'Thunderbreak Regent'); put(g, 'Unsettled Mariner'); g.dirty(); settle(t);
    order = []; aim(t, o, 'spell', [a]); settle(t);
    return order.filter(n => n === 'Thunderbreak Regent' || n === 'Unsettled Mariner');
  };
  const a = run(false), b = run(true);
  check('two triggers of one player from one aim both resolve', a.length === 2 && b.length === 2, { a, b });
  check('the player\'s chosen order is the order they resolve in (reversed choice, reversed resolution)', a.join() === b.slice().reverse().join(), { a, b });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
