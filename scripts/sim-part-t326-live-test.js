#!/usr/bin/env node
'use strict';
// Part test T326 (15 Dec), the person's seat through the live driver (engine2/live/driver.js playDirect): the questions
// T326's cards ask as they are cast. The scaffolding is scripts/sim-part-t280-test.js's.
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
for (const slug of ['krenko-goblins']) for (const c of JSON.parse(fs.readFileSync(path.join(FIX, slug + '.json'), 'utf8')).cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const f of ['t326-cards']) for (const c of require('./fixtures/parts/' + f + '.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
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

const opp = () => deckOf(['bear'], 'Forest');
const castOnce = name => (ctx, A) => { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.done) return null; A.done = true; return { type: 'cast', card: { name } }; };

console.log("Zinnia, Valley's Voice: creature spells you cast gain offspring {2} as you cast them (the person is asked)");
for (const yes of [true, false]) {
  const asks = [];
  const { T } = scenario(deckOf(["Zinnia, Valley's Voice", 'Gray Ogre'], 'Mountain'), [opp(), opp()],
    { 0: { battlefield: ["Zinnia, Valley's Voice", 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Gray Ogre'] }, 1: {}, 2: {} },
    { turn: castOnce('Gray Ogre'), ask(p) { asks.push(p); if (p.what === 'offspring') return { yes }; return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.what === 'offspring'), g0 = T.games[0], og = g0.bf.filter(o => o.def.name === 'Gray Ogre'), tok = og.find(o => o.isToken);
  check(`asked whether to pay offspring {2} (yes/no)`, !!q && q.kind === 'yesno' && /\{2\}/.test(q.text || ''), q && [q.kind, q.text]);
  if (yes) check('pays: Gray Ogre and a 1/1 token copy, five Mountains tapped', og.length === 2 && !!tok && g0.chars(tok).power === 1 && g0.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 5, [og.length, g0.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length]);
  else check('declines: one Gray Ogre, three Mountains tapped', og.length === 1 && g0.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 3, [og.length, g0.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length]);
}
{
  const asks = [];
  scenario(deckOf(['Gray Ogre'], 'Mountain'), [opp(), opp()],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Gray Ogre'] }, 1: {}, 2: {} },
    { turn: castOnce('Gray Ogre'), ask(p) { asks.push(p); return null; } }, { maxTurns: 1 });
  check('without Zinnia: no offspring question', !asks.some(p => p.what === 'offspring'), asks.map(p => p.what));
}

console.log("Jump-start (702.133a) for the person: offered from the graveyard, a card discarded, the spell exiled after (Chemister's Insight)");
{
  const asks = [], acts = [];
  const { T } = scenario(deckOf(["Chemister's Insight", 'Gray Ogre'], 'Island'), [opp(), opp()],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island'], graveyard: ["Chemister's Insight"], hand: ['Gray Ogre'] }, 1: {}, 2: {} },
    { turn: (ctx, A) => { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.done) return null; A.done = true;
        acts.push(...(ctx.actions || ctx.legal || []).filter(a => a.card && a.card.name === "Chemister's Insight").map(a => a.label + '|' + a.mode));
        return { type: 'cast', card: { name: "Chemister's Insight" }, mode: 'jumpstart' }; },
      ask(p) { asks.push(p); if (p.what === 'discard') return { cards: ['Gray Ogre'] }; return null; } }, { maxTurns: 1 });
  const g0 = T.games[0];
  check('jump-start is offered as an action', acts.some(l => /jump-start/.test(l)), acts);
  check('cast: Gray Ogre discarded, Insight exiled, two cards drawn', g0.you.graveyard.some(o => o.def.name === 'Gray Ogre') && g0.you.exile.some(o => o.def.name === "Chemister's Insight") && g0.you.hand.length >= 2,
    { gy: g0.you.graveyard.map(o => o.def.name), ex: g0.you.exile.map(o => o.def.name), hand: g0.you.hand.length, asks: asks.map(p => p.what) });
}

console.log("Cautery Sliver for the person: \"prevent the next 1 damage that would be dealt to target player, planeswalker, or Sliver creature\" offers players, planeswalkers and Slivers only");
{
  const asks = [];
  scenario(deckOf(['Cautery Sliver', 'Muscle Sliver', 'Gray Ogre'], 'Mountain'), [opp(), opp()],
    { 0: { battlefield: ['Cautery Sliver', 'Muscle Sliver', 'Gray Ogre', 'Mountain', 'Mountain'] }, 1: {}, 2: {} },
    { turn: (ctx, A) => { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.done) return null; A.done = true; return { type: 'activate', card: { name: 'Cautery Sliver' }, text: 'Prevent' }; },
      ask(p) { asks.push(p); return null; } }, { maxTurns: 1 });
  const q = asks.find(p => /target/.test(p.what || '') || (p.options || []).some(x => /^player:/.test(x.key || '')));
  const names = q ? (q.options || q.cands || []).map(x => x.name || x.key) : [];
  check('asked for the target', !!q, asks.map(p => p.what));
  check('Muscle Sliver offered; Gray Ogre not', names.includes('Muscle Sliver') && !names.includes('Gray Ogre'), names);
}

console.log("Ashnod's Altar for the person (live 24 Dec): \"Sacrifice a creature: Add {C}{C}.\" is offered, asks which creature, and the mana pays for a spell");
{
  const asks = [], acts = [];
  const { T } = scenario(deckOf(["Ashnod's Altar", 'bear', 'red', 'Gray Ogre'], 'Mountain'), [opp(), opp()],
    { 0: { battlefield: ["Ashnod's Altar", 'Test Bear', 'Test Red', 'Mountain'], hand: ['Gray Ogre'] }, 1: {}, 2: {} },
    { turn: (ctx, A) => { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.sac) { A.sac = true; const act = (ctx.actions || ctx.legal || []).find(a => a.card && a.card.name === "Ashnod's Altar"); if (act) acts.push(act.label + '|' + act.cost); return act ? { type: 'activate', id: act.id } : null; }
        if (!A.cast) { A.cast = true; return { type: 'cast', card: { name: 'Gray Ogre' } }; }
        return null; },
      ask(p) { asks.push(p); if (p.what === 'sacrifice') { const o = (p.options || []).find(x => x.name === 'Test Bear'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const g0 = T.games[0];
  check('offered as an action', acts.length === 1 && /Sacrifice a creature/.test(acts[0]), acts);
  check('asked which creature to sacrifice', asks.some(p => p.what === 'sacrifice'), asks.map(p => p.kind + ':' + p.what));
  check('Test Bear sacrificed (Test Red kept); Gray Ogre cast with {C}{C} and the Mountain', g0.you.graveyard.some(o => o.def.name === 'Test Bear') && g0.bf.some(o => o.def.name === 'Test Red') && g0.bf.some(o => o.def.name === 'Gray Ogre'),
    { gy: g0.you.graveyard.map(o => o.def.name), bf: g0.bf.map(o => o.def.name) });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
