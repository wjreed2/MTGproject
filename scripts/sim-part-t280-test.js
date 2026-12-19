#!/usr/bin/env node
'use strict';
// T280: the person's seat (engine2/live/legal.js + human.js), three seats:
//   1. storage mana abilities ("Remove any number of / X storage counters: Add …"): offered as an action, the amount asked, the mana added;
//   2. strive: after paying for N targets the target ask is exactly N (601.2c);
//   3. chooseOwnTargets over a list that holds other players' permanents: the offered default leans to the opponents' when the effect hurts.
// Cards: real fixture rows; made-up test cards only as filler (no DB).
const fs = require('fs');
const path = require('path');
const { playDirect } = require('../engine2/live/driver');
const { emptyModel, applyOp } = require('../engine2/live/protocol');

let passed = 0, failed = 0;
const pending = [];
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ok ${label}`); }
  else { failed++; console.log(`  FAIL ${label}${detail !== undefined ? ` (${JSON.stringify(detail).slice(0, 600)})` : ''}`); }
}
const FIX = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');
const ALL = new Map();
for (const slug of ['krenko-goblins', 'sythis-enchantress', 'talrand-spellslinger']) for (const c of JSON.parse(fs.readFileSync(path.join(FIX, slug + '.json'), 'utf8')).cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const f of ['add_mana-cards', 'activated-cards', 't277-cards', 't263-cards']) for (const c of require('./fixtures/parts/' + f + '.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
const real = (name, qty) => { const c = ALL.get(name); if (!c) throw new Error('no fixture row: ' + name); return Object.assign({}, c, { qty: qty || 1, commander: false }); };
function made(s) {
  const card = s.types.map(t => t[0].toUpperCase() + t.slice(1));
  const tl = (s.super || []).concat(card).join(' ') + (s.sub ? ' — ' + s.sub.join(' ') : '');
  const text = s.text != null ? s.text : (s.abilities || []).map(a => a.text).join('\n');
  return { name: s.name, qty: s.qty || 1, commander: !!s.commander,
    row: { name: s.name, type_line: tl, oracle_text: text, mana_cost: s.cost || '', cmc: 0, power: s.pt ? String(s.pt[0]) : null, toughness: s.pt ? String(s.pt[1]) : null, loyalty: null,
      keywords_json: (s.keywords || []).map(k => k.name), layout: 'normal', produced_mana_json: null, color_identity_json: s.colors || [] },
    ir: { layout: 'normal', roles: [], provides: [], faces: [{ face_name: s.name, types: { super: s.super || [], card, sub: s.sub || [] }, mana_cost: s.cost || null, mana_value: 0, colors: s.colors || [],
      pt: s.pt ? { power: String(s.pt[0]), toughness: String(s.pt[1]) } : null, loyalty: null, costs: { additional: [], alternative: [] }, keywords: s.keywords || [], abilities: s.abilities || [], restrictions: [] }] } };
}
const CARDS = {
  cmd: made({ name: 'Test Commander', types: ['creature'], super: ['Legendary'], cost: '{9}', pt: [1, 1], commander: true }),
  bear: made({ name: 'Test Bear', types: ['creature'], cost: '{1}{G}', pt: [2, 2] }),
  red: made({ name: 'Test Red', types: ['creature'], cost: '{R}', pt: [1, 1], colors: ['R'] }),
  green: made({ name: 'Test Green', types: ['creature'], cost: '{G}', pt: [1, 1], colors: ['G'] }),
};
function deckOf(cards, land, n) {
  const list = [CARDS.cmd].concat(cards.map(c => (typeof c === 'string' ? (CARDS[c] ? Object.assign({}, CARDS[c]) : real(c)) : c)));
  list.push(real(land, n || 60));
  return { name: 'test', commander: 'Test Commander', cards: list };
}
function stager(spec) {
  return (T, D) => {
    const last = T.games[T.games.length - 1], setup = last.setup;
    last.setup = function () {
      setup.call(this);
      for (const g of T.games) {
        const s = spec[g.seat]; if (!s) continue;
        const take = (name, zone) => { const o = g.you.library.find(x => x.def.name === name) || g.you.hand.find(x => x.def.name === name); if (!o) throw new Error('stage: no ' + name + ' for seat ' + g.seat); g._remove(o); o.zone = zone; g.you[zone].push(o); if (zone === 'battlefield') { o.sick = false; o.tapped = false; } return o; };
        for (const o of g.you.hand.slice()) { g._remove(o); o.zone = 'library'; g.you.library.push(o); }
        for (const n of s.battlefield || []) take(n, 'battlefield');
        for (const n of s.hand || []) take(n, 'hand');
        for (const n of s.graveyard || []) take(n, 'graveyard');
        for (const [n, cs] of Object.entries(s.counters || {})) { const o = g.you.battlefield.find(x => x.def.name === n); o.counters = Object.assign({}, o.counters, cs); }
        if (s.energy != null) g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: s.energy });
        if (s.life != null) g.you.life = s.life;
        g.dirty();
      }
      if (spec.after) spec.after(T, D);
    };
  };
}
function scripted(o) {
  const model = emptyModel();
  const A = { ops: [], prompts: [], model, attach(s) { A.send = s; },
    emit(op) { applyOp(model, op); A.ops.push(op); },
    ask(p) { A.prompts.push(p); const a = o.ask ? o.ask(p, A) : null; return a === undefined ? null : a; },
    next(ctx) { const e = o.turn ? o.turn(ctx, A) : null; return e || { type: ctx.kind === 'turn' ? 'pass' : 'done' }; } };
  return A;
}
function scenario(human, ai, spec, person, cfg) {
  let T = null, D = null;
  const st = stager(spec);
  const A = scripted(person);
  const res = playDirect(Object.assign({ human, opponents: [].concat(ai), seed: 11, humanSeat: 0, maxTurns: 6, onTable: (t, d) => { T = t; D = d; A.T = t; st(t, d); } }, cfg || {}), A);
  return { res, A, T, D };
}

const playerAsk = p => p.kind === 'choose' && (p.options || []).length && p.options.every(o => o.kind === 'player');
const once = (fn) => (ctx, A) => { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.done) return null; A.done = true; return fn(ctx, A); };

const opp = () => deckOf(['bear'], 'Forest');
console.log('1a. Mage-Ring Network "{T}, Remove any number of storage counters from this land: Add {C} for each storage counter removed this way"');
for (const want of [2, 3]) {
  const nums = [], acts = [];
  let pool = null;
  const { T } = scenario(deckOf(['Mage-Ring Network'], 'Swamp'), [opp(), opp()],
    { 0: { battlefield: ['Mage-Ring Network', 'Swamp'], counters: { 'Mage-Ring Network': { storage: 3 } } }, 1: {}, 2: {} },
    { turn: (ctx, A) => {
        if (A.done && pool == null) pool = A.T.games[0].you.pool.slice();
        return once(c => { acts.push(...(c.actions || c.legal || []).filter(a => a.card && a.card.name === 'Mage-Ring Network').map(a => a.label)); return { type: 'activate', card: { name: 'Mage-Ring Network' }, text: 'Remove' }; })(ctx, A); },
      ask(p) { if (p.what === 'counters_removed') { nums.push({ min: p.min, max: p.max }); return { value: want }; } return null; } }, { maxTurns: 1 });
  const m = T.games[0].you.battlefield.find(o => o.def.name === 'Mage-Ring Network');
  check('the storage ability is offered as an action', acts.some(l => /Remove any number of storage counters/.test(l)), acts);
  check(`asked how many (0..3), answers ${want}`, nums.length === 1 && nums[0].min === 0 && nums[0].max === 3, nums);
  check(`${want} {C} added, ${3 - want} storage counter${3 - want === 1 ? '' : 's'} left, the land tapped`, !!pool && pool.length === want && pool.every(u => String(u).replace(/[^WUBRGC]/g, '') === 'C') && (m.counters.storage || 0) === 3 - want && m.tapped, { pool, c: m.counters, t: m.tapped });
}

console.log('1b. Saltcrusted Steppe "{1}, Remove X storage counters from this land: Add X mana in any combination of {G} and/or {W}"');
{
  const nums = [];
  let pool = null;
  const { T } = scenario(deckOf(['Saltcrusted Steppe'], 'Swamp'), [opp(), opp()],
    { 0: { battlefield: ['Saltcrusted Steppe', 'Swamp'], counters: { 'Saltcrusted Steppe': { storage: 3 } } }, 1: {}, 2: {} },
    { turn: (ctx, A) => { if (A.done && pool == null) pool = A.T.games[0].you.pool.slice(); return once(() => ({ type: 'activate', card: { name: 'Saltcrusted Steppe' }, text: 'Remove' }))(ctx, A); },
      ask(p) { if (p.kind === 'x' || p.what === 'counters_removed') { nums.push({ min: p.min, max: p.max }); return { value: 2 }; } return null; } }, { maxTurns: 1 });
  const m = T.games[0].you.battlefield.find(o => o.def.name === 'Saltcrusted Steppe');
  check('asked X (1..3), answers 2', nums.length === 1 && nums[0].min === 1 && nums[0].max === 3, nums);
  check('two {G}/{W} mana added, one storage counter left', !!pool && pool.length === 2 && pool.every(u => /G/.test(String(u)) && /W/.test(String(u))) && m.counters.storage === 1, { pool, c: m.counters });
}

console.log('2. Strive (Solidarity of Heroes, three creatures on the table): after paying for 2 targets the person must choose exactly 2');
for (const pickOne of [false, true]) {
  const asks = [];
  const { T } = scenario(deckOf(['Solidarity of Heroes', 'Goblin King'], 'Forest'), [deckOf(['Goblin King'], 'Forest'), deckOf(['Goblin King'], 'Forest')],
    { 0: { battlefield: ['Goblin King', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'], hand: ['Solidarity of Heroes'], counters: { 'Goblin King': { '+1/+1': 1 } } },
      1: { battlefield: ['Goblin King'], counters: { 'Goblin King': { '+1/+1': 2 } } }, 2: { battlefield: ['Goblin King'], counters: { 'Goblin King': { '+1/+1': 3 } } } },
    { turn: once(() => ({ type: 'cast', card: { name: 'Solidarity of Heroes' } })),
      ask(p) {
        if (p.what === 'strive') return { value: 1 };
        if (p.kind === 'choose' && (p.options || []).some(o => o.name === 'Goblin King')) {
          asks.push({ text: p.text, min: p.min, max: p.max, n: p.options.length });
          const ks = p.options.filter(o => o.name === 'Goblin King').map(o => o.key);
          return { choose: pickOne ? ks.slice(0, 1) : ks.slice(0, 2) };
        }
        return null; } }, { maxTurns: 1 });
  const k = s => (T.games[s].you.battlefield.find(o => o.def.name === 'Goblin King').counters || {})['+1/+1'] || 0;
  const doubled = [k(0) === 2, k(1) === 4, k(2) === 6].filter(Boolean).length;
  check(`${pickOne ? '(answers one) ' : ''}asked once: three Goblin Kings offered, exactly 2 (min 2, max 2), "Choose 2 creatures"`, asks.length === 1 && asks[0].n === 3 && asks[0].min === 2 && asks[0].max === 2 && /hoose 2 creatures/.test(asks[0].text), asks);
  check(pickOne ? 'one pick is not accepted: the default two are doubled' : 'the two chosen are doubled, the third is not', doubled === 2, [k(0), k(1), k(2)]);
}

console.log('3. chooseOwnTargets over a mixed list (your creature and an opponent\'s): the offered default follows the effect');
{
  const seen = [];
  scenario(deckOf(['Goblin King', 'Hourglass of the Lost'], 'Forest'), [deckOf(['Goblin King'], 'Forest'), opp()],
    { 0: { battlefield: ['Goblin King', 'Hourglass of the Lost'] }, 1: { battlefield: ['Goblin King'] }, 2: {} },
    { turn: once((ctx, A) => {
        const g = A.T.games[0], mine = g.you.battlefield.find(o => o.def.name === 'Goblin King'), theirs = A.T.games[1].you.battlefield.find(o => o.def.name === 'Goblin King');
        const src = g.you.battlefield.find(o => o.def.name === 'Hourglass of the Lost');
        for (const [label, info] of [['-1/-1 counters (harm)', { op: 'put_counter', harm: true }], ['+1/+1 counters', { op: 'put_counter', harm: false }], ['destroy', { op: 'destroy' }], ['exile', { op: 'exile' }]]) {
          A.cur = label; const got = g.pilot.chooseOwnTargets(g, [mine, theirs], 1, Object.assign({ src }, info));
          seen.push({ label, got: got.map(o => (g.isForeign(o) ? 'theirs' : 'mine')) });
        }
        return null; }),
      ask(p, A) { if (p.kind === 'choose' && p.what === 'targets') { const d = (p.default && p.default.choose) || []; const o = p.options.find(x => x.key === d[0]); seen.push({ label: A.cur, dflt: o ? (o.seat === 0 ? 'mine' : 'theirs') : null }); return p.default; } return null; } }, { maxTurns: 1 });
  const d = l => (seen.find(s => s.label === l && 'dflt' in s) || {}).dflt;
  check('harmful counters: the default is the opponent\'s creature', d('-1/-1 counters (harm)') === 'theirs', seen);
  check('+1/+1 counters: the default is your own creature', d('+1/+1 counters') === 'mine', seen);
  check('destroy / exile: the default is the opponent\'s creature', d('destroy') === 'theirs' && d('exile') === 'theirs', seen);
}

Promise.all(pending).then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
