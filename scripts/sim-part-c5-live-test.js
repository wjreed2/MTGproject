#!/usr/bin/env node
'use strict';
// Part test c5 live (20 Dec, triplet c5c34c): offering (702.48) at a live table (engine2/live/driver.js playDirect): the
// person's cast mode and sacrifice choice, the AI seats' offering casts. The scaffolding is scripts/sim-part-t326-live-test.js's.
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
const ALL = new Map();
for (const f of ['c5-cards']) for (const c of require('./fixtures/parts/' + f + '.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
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

const at = (T, seat, name) => { for (const z of ['battlefield', 'graveyard', 'exile', 'hand', 'library', 'command']) if (T.games[seat].you[z].some(o => o.def.name === name)) return z; return null; };
const opp = () => deckOf(['bear'], 'Forest');
const L = require('../engine2/live/legal');

console.log('Offering for the person: a cast mode of its own, any time an instant could be cast; the sacrificed permanent picked; the cost less its mana cost, color included');
{
  // Patron of the Kitsune {4}{W}{W}, Fox offering; Eight-and-a-Half-Tails {W}{W} (a Fox): {4} left to pay
  let legal = null; const asks = [];
  const { T } = scenario(deckOf(['Patron of the Kitsune', 'Eight-and-a-Half-Tails', 'Gray Ogre'], 'Plains'), [opp(), opp()],
    { 0: { battlefield: ['Eight-and-a-Half-Tails', 'Gray Ogre', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains'], hand: ['Patron of the Kitsune'] }, 1: {}, 2: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; legal = ctx.legal || ctx.actions; return { type: 'cast', card: { name: 'Patron of the Kitsune' }, mode: 'offering' }; } return null; },
      ask(p) { asks.push(p); return null; } }, { maxTurns: 1 });
  const g = T.games[0], pl = g.bf.filter(o => o.def.name === 'Plains');
  check('offering is a cast mode of its own', (legal || []).some(x => x.card && x.card.name === 'Patron of the Kitsune' && x.mode === 'offering' && /offering/.test(x.label)), (legal || []).filter(x => x.card && x.card.name === 'Patron of the Kitsune').map(x => x.label + '|' + x.mode));
  check('only a Fox is offered: the one Fox is sacrificed without asking, Gray Ogre stays', at(T, 0, 'Eight-and-a-Half-Tails') === 'graveyard' && at(T, 0, 'Gray Ogre') === 'battlefield' && !asks.some(p => p.purpose === 'offering'), [at(T, 0, 'Eight-and-a-Half-Tails'), at(T, 0, 'Gray Ogre')]);
  check('Patron of the Kitsune on the battlefield for {4}: four Plains tapped, one untapped', at(T, 0, 'Patron of the Kitsune') === 'battlefield' && pl.filter(o => !o.tapped).length === 1, [at(T, 0, 'Patron of the Kitsune'), pl.filter(o => !o.tapped).length]);
}
{
  // two Moonfolk-less creatures: no offering mode, and the reason says why
  let legal = null;
  const { T } = scenario(deckOf(['Patron of the Moon', 'Gray Ogre'], 'Island'), [opp(), opp()],
    { 0: { battlefield: ['Gray Ogre', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'], hand: ['Patron of the Moon'] }, 1: {}, 2: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; legal = ctx.legal || ctx.actions; } return null; } }, { maxTurns: 1 });
  const g = T.games[0], pm = g.you.hand.find(o => o.def.name === 'Patron of the Moon') || g.you.library.find(o => o.def.name === 'Patron of the Moon');
  check('no Moonfolk: no offering mode', !(legal || []).some(x => x.card && x.card.name === 'Patron of the Moon' && x.mode === 'offering'), (legal || []).filter(x => x.card && x.card.name === 'Patron of the Moon').map(x => x.mode));
  check('…and the reason names the Moonfolk', /offering needs a moonfolk/.test(String(L.whyNotCast(g, pm, 'offering'))), L.whyNotCast(g, pm, 'offering'));
}
{
  // two Snakes: the person picks which; cast at instant speed on an opponent's turn
  const asks = [];
  const { T } = scenario(deckOf(['Patron of the Orochi', 'Sakura-Tribe Elder', 'Sakura-Tribe Elder'], 'Forest'), [opp(), opp()],
    { 0: { battlefield: ['Sakura-Tribe Elder', 'Sakura-Tribe Elder', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'], hand: ['Patron of the Orochi'] }, 1: {}, 2: {} },
    { ask(p, A) { asks.push(p); if (p.kind === 'priority' && p.active !== 0 && p.active != null && !A.r) { A.r = 1; return { type: 'cast', card: { name: 'Patron of the Orochi' }, mode: 'offering' }; }
        if (p.what === 'sacrifice' && p.purpose === 'offering') return { choose: [p.options[1].key] }; return null; } }, { maxTurns: 2 });
  const g = T.games[0], q = asks.find(p => p.purpose === 'offering');
  check("cast on an opponent's turn (offering: any time it could cast an instant)", at(T, 0, 'Patron of the Orochi') === 'battlefield', at(T, 0, 'Patron of the Orochi'));
  check('asked which Snake to sacrifice (both offered); one sacrificed', !!q && q.options.length === 2 && g.you.graveyard.filter(o => o.def.name === 'Sakura-Tribe Elder').length === 1, [q && q.options.map(o => o.name), g.you.graveyard.map(o => o.def.name)]);
}

console.log('Offering for the AI: an AI seat casts by offering when it cannot pay the whole cost; ablation "expert-offering": it does not');
{
  const run = skill => scenario(deckOf([], 'Island'), [deckOf(['Patron of the Nezumi', 'Pack Rat'], 'Swamp'), opp()],
    { 0: {}, 1: { battlefield: ['Pack Rat', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp'], hand: ['Patron of the Nezumi'] }, 2: {} }, {}, { maxTurns: 1, skill });
  const e1 = run(undefined), e0 = run('expert-offering');
  check('the Rat is sacrificed, the Patron enters ({4}{B} paid), and the table is told', at(e1.T, 1, 'Patron of the Nezumi') === 'battlefield' && at(e1.T, 1, 'Pack Rat') === 'graveyard' && e1.A.ops.some(op => /offering: sacrifice Pack Rat/.test(op.text || '')), { p: at(e1.T, 1, 'Patron of the Nezumi'), r: at(e1.T, 1, 'Pack Rat') });
  check('…ablation: it does not', at(e0.T, 1, 'Patron of the Nezumi') !== 'battlefield' && at(e0.T, 1, 'Pack Rat') === 'battlefield', { p: at(e0.T, 1, 'Patron of the Nezumi'), r: at(e0.T, 1, 'Pack Rat') });
}
{
  // Artifact offering (Blast-Furnace Hellkite {7}{R}{R}): Sol Ring {1}: {6}{R}{R}; a colored reduction the cost lacks comes off the generic part
  const { T } = scenario(deckOf(['Blast-Furnace Hellkite', 'Sol Ring', 'Mind Stone'], 'Mountain'), [opp(), opp()],
    { 0: { battlefield: ['Sol Ring', 'Mind Stone', 'Mountain'], hand: ['Blast-Furnace Hellkite'] }, 1: {}, 2: {} }, {}, { maxTurns: 0 });
  const g = T.games[0], bh = g.you.hand.find(o => o.def.name === 'Blast-Furnace Hellkite') || g.you.library.find(o => o.def.name === 'Blast-Furnace Hellkite');
  const sr = g.bf.find(o => o.def.name === 'Sol Ring');
  if (bh && bh.zone !== 'hand') g.move(bh, 'hand');
  const cands = L.offerCands(g, bh).map(o => o.def.name).sort();
  check('artifacts offered: Mind Stone and Sol Ring (not the Mountain)', JSON.stringify(cands) === JSON.stringify(['Mind Stone', 'Sol Ring']), cands);
  for (let i = 0; i < 8; i++) g.you.pool.push(i < 2 ? 'R' : 'C');
  const info = L.quietly(g, () => L.altInfo(g, bh, 'offering', sr));
  check('sacrificing Sol Ring ({1}): {6}{R}{R}', !!info && info.cost.generic === 6 && info.cost.pips.join('') === 'RR', info && info.cost);
  g.you.pool.length = 0;
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
