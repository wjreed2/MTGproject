#!/usr/bin/env node
'use strict';
// T277: the person's seat, the rest of T275's sweep (engine2/live/human.js + driver.js):
//   1. "Remove X / any number of counters" as a cost: the person chooses how many;
//   2. "target opponent" and "another target opponent" in one ability: each asked, the second differs;
//   3. energy keep and "copy any number of target spells" at the seat;
//   4. "any number of target creatures": every creature offered, 0..n.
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
for (const f of ['add_mana-cards', 'activated-cards', 't277-cards']) for (const c of require('./fixtures/parts/' + f + '.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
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

console.log('1. "{T}, Remove X time counters from this artifact" (Hourglass of the Lost): the person chooses X as it is activated');
for (const want of [2, 3]) {
  const nums = [];
  const { T } = scenario(deckOf(['Hourglass of the Lost', 'Goblin Piledriver', 'Goblin King'], 'Forest'), [deckOf(['bear'], 'Forest')],
    { 0: { battlefield: ['Hourglass of the Lost'], graveyard: ['Goblin Piledriver', 'Goblin King'], counters: { 'Hourglass of the Lost': { time: 3 } } }, 1: {} },
    { turn: once(() => ({ type: 'activate', card: { name: 'Hourglass of the Lost' }, text: 'Remove' })),
      ask(p) { if (p.kind === 'x' || p.kind === 'number') { nums.push({ min: p.min, max: p.max }); return { value: want }; } if (p.kind === 'yesno') return { yes: true }; return null; } }, { maxTurns: 1 });
  const g = T.games[0], on = n => g.you.battlefield.some(o => o.def.name === n);
  check(`asked how many (1..3), answers ${want}`, nums.length === 1 && nums[0].min === 1 && nums[0].max === 3, nums);
  check(`X=${want}: ${want === 2 ? 'Goblin Piledriver' : 'Goblin King'} returns, the other stays`, want === 2 ? on('Goblin Piledriver') && !on('Goblin King') : on('Goblin King') && !on('Goblin Piledriver'), g.you.battlefield.map(o => o.def.name));
}

console.log('2. "Each mode must target a different player" (Vindictive Lich): the person is asked for each mode\'s opponent, and one an earlier mode targets is not offered again');
{
  const asks = [], other = [];
  const opp = () => deckOf(['bear'], 'Forest');
  const { T, A } = scenario(deckOf(['Vindictive Lich'], 'Forest'), [opp(), opp(), opp()],
    { 0: { battlefield: ['Vindictive Lich'] }, 1: { battlefield: ['Test Bear'] }, 2: { battlefield: ['Test Bear'] }, 3: { battlefield: ['Test Bear'] } },
    { turn: once((ctx, A) => { const g = A.T.games[0], o = g.you.battlefield.find(x => x.def.name === 'Vindictive Lich'); g.destroy ? g.destroy(o) : g.move(o, 'graveyard'); g.flush && g.flush(); return null; }),
      ask(p) {
        if (playerAsk(p)) { asks.push(p.options.map(o => o.key)); return { choose: [asks.length === 1 ? 'player:1' : 'player:3'] }; }
        if (p.kind === 'modes' && p.max >= 3) return { modes: [0, 1, 2] };
        other.push([p.kind, p.what, p.text, p.min, p.max, (p.options || []).length]);
        return null; } }, { maxTurns: 1 });
  const bears = s => T.games[s].you.battlefield.filter(o => o.def.name === 'Test Bear').length;
  check('asked for the first two modes (the third has one player left)', asks.length === 2 && asks[0].length === 3, asks);
  check('the second ask does not offer the first mode\'s player', asks[1] && asks[1].length === 2 && !asks[1].includes('player:1'), asks);
  check('mode 1: seat 1 (the first answer) sacrifices its creature; the others keep theirs', bears(1) === 0 && bears(2) === 1 && bears(3) === 1, [bears(1), bears(2), bears(3)]);
  const five = A.ops.filter(o => o.type === 'life' && o.delta === -5).map(o => o.seat);
  check('mode 3: seat 2 (the one left) loses 5 life, no one else does', five.length === 1 && five[0] === 2, five);
}

console.log('3a. "exchange control …, then sacrifice that creature unless you pay an amount of {E} equal to its mana value" (Volatile Stormdrake): the person says whether to pay');
for (const pay of [true, false]) {
  const asked = [];
  const { T } = scenario(deckOf(['Volatile Stormdrake'], 'Island'), [deckOf(['Goblin King'], 'Forest')],
    { 0: {}, 1: { battlefield: ['Goblin King'] } },
    { turn: once((ctx, A) => { const g = A.T.games[0], o = g.you.library.find(x => x.def.name === 'Volatile Stormdrake'); g.move(o, 'battlefield'); g.flush && g.flush(); return null; }),
      ask(p) {
        if (p.what === 'pay_energy') { asked.push(p.text); return { yes: pay }; }
        if (p.kind === 'choose' && (p.options || []).some(o => o.name === 'Goblin King')) return { choose: [p.options.find(o => o.name === 'Goblin King').key] };
        return null; } }, { maxTurns: 1 });
  const g = T.games[0], king = g.you.battlefield.some(o => o.def.name === 'Goblin King'), e = (g.you.pcounters || {}).energy || 0;
  check(`asked once whether to pay 3 energy (answers ${pay ? 'yes' : 'no'})`, asked.length === 1 && /Pay 3 energy/.test(asked[0]), asked);
  check(pay ? 'paid: Goblin King stays, 1 energy left' : 'not paid: Goblin King is sacrificed, 4 energy kept', pay ? king && e === 1 : !king && e === 4, { king, e });
}

console.log('3b. "Copy any number of target instant and/or sorcery spells" (Display of Power): the person picks which spells');
{
  let asked = null, step = 0;
  const { A } = scenario(deckOf(['Opt', 'Brainstorm', 'Display of Power', real('Mountain', 10)], 'Island'), [deckOf(['bear'], 'Forest')],
    { 0: { battlefield: ['Island', 'Island', 'Mountain', 'Mountain', 'Mountain'], hand: ['Opt', 'Brainstorm', 'Display of Power'] }, 1: {} },
    { turn: (ctx, A) => { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || step) return null; step = 1; return { type: 'cast', card: { name: 'Opt' } }; },
      ask(p) {
        if (p.kind === 'priority' && (p.stack || []).length) {
          const top = p.stack[0] && (p.stack[0].name || (p.stack[0].card && p.stack[0].card.name) || p.stack[0].label || '');
          if (step === 1 && /Opt/.test(JSON.stringify(p.stack[0]))) { step = 2; return { cast: { card: { name: 'Brainstorm' } } }; }
          if (step === 2 && /Brainstorm/.test(JSON.stringify(p.stack[0]))) { step = 3; return { cast: { card: { name: 'Display of Power' } } }; }
          void top; return null;
        }
        if (p.kind === 'choose' && /copy which spells/i.test(p.text || '')) { asked = p; const o = p.options.find(x => x.name === 'Opt'); return { choose: o ? [o.key] : [] }; }
        return null; } }, { maxTurns: 1 });
  const names = asked ? asked.options.map(o => o.name).sort() : null;
  const copied = A.ops.filter(o => /cop(y|ies)/i.test(o.text || '') && !/Display of Power/.test((o.card && o.card.name) || '')).map(o => o.text);
  if (process.env.DBG) console.log(step, JSON.stringify(copied).slice(0, 1500));
  check('asked which spells, Opt and Brainstorm offered, any number (0..2)', !!asked && JSON.stringify(names) === '["Brainstorm","Opt"]' && asked.min === 0 && asked.max === 2, asked && { names, min: asked.min, max: asked.max });
  check('only Opt is copied', copied.some(t => /Opt/.test(t)) && !copied.some(t => /Brainstorm/.test(t)), copied);
}

console.log('4. "Choose any number of target creatures. Double the number of +1/+1 counters on each of them." (Solidarity of Heroes): every creature offered, any number');
{
  const asks = [], strive = [];
  const { T } = scenario(deckOf(['Solidarity of Heroes', 'Goblin King'], 'Forest'), [deckOf(['Goblin King'], 'Forest')],
    { 0: { battlefield: ['Goblin King', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'], hand: ['Solidarity of Heroes'], counters: { 'Goblin King': { '+1/+1': 1 } } },
      1: { battlefield: ['Goblin King'], counters: { 'Goblin King': { '+1/+1': 2 } } } },
    { turn: once(() => ({ type: 'cast', card: { name: 'Solidarity of Heroes' } })),
      ask(p) {
        if (p.what === 'strive') { strive.push({ min: p.min, max: p.max }); return { value: 1 }; }   // one target beyond the first (strive {1}{G})
        if (p.kind === 'choose' && (p.options || []).some(o => o.name === 'Goblin King')) { asks.push({ text: p.text, min: p.min, max: p.max, opts: p.options.map(o => o.name + '@' + o.seat) }); return { choose: p.options.filter(o => o.name === 'Goblin King').map(o => o.key) }; }
        return null; } }, { maxTurns: 1 });
  const k = s => (T.games[s].you.battlefield.find(o => o.def.name === 'Goblin King').counters || {})['+1/+1'] || 0;
  if (process.env.DBG) console.log(JSON.stringify(asks));
  check('asked how many targets beyond the first (strive: 0..1, two creatures on the table)', strive.length === 1 && strive[0].min === 0 && strive[0].max === 1, strive);
  check('asked once for its targets: both Goblin Kings offered (yours and the opponent\'s), up to the 2 paid for', asks.length === 1 && asks[0].opts.length === 2 && asks[0].max === 2, asks);
  check('the ask does not call an opponent\'s creature one of your permanents', asks.length === 1 && !/of your permanents/i.test(asks[0].text) && /creatures/.test(asks[0].text), asks);
  check('both chosen: each has its +1/+1 counters doubled (1 -> 2, 2 -> 4)', k(0) === 2 && k(1) === 4, [k(0), k(1)]);
}

Promise.all(pending).then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
