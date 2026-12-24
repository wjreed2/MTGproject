#!/usr/bin/env node
'use strict';
// T275: choices the rules give the person that the engine made for them (the person's seat, engine2/live/human.js + driver.js):
//   1. imprint ("exile a card from your hand", Chrome Mox): the card was the engine's pick;
//   2. an opponent the person chose as one item resolved was reused by another ability run on the spot inside it.
// Cards: Chrome Mox (scripts/fixtures/parts/exile-cards.json, a real row) and made-up test cards (no DB).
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
for (const c of require('./fixtures/parts/exile-cards.json').cards) if (c.name === 'Chrome Mox') ALL.set(c.name, c);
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

console.log("1. imprint: the person chooses which card of their hand Chrome Mox exiles");
for (const want of ['Test Red', 'Test Green']) {
  const asked = [];
  const { T, A } = scenario(deckOf(['Chrome Mox', 'red', 'green'], 'Forest'), [deckOf(['bear'], 'Forest')],
    { 0: { hand: ['Chrome Mox', 'Test Red', 'Test Green'] }, 1: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.done) return null; A.done = true;
        const g = A.T.games[0], m = g.you.hand.find(o => o.def.name === 'Chrome Mox');
        g.move(m, 'battlefield'); g.flush();
        return null; },
      ask(p) {
        if (p.kind === 'yesno') return { yes: true };
        if (p.kind === 'choose' && (p.options || []).some(o => o.name === 'Test Red') && (p.options || []).some(o => o.name === 'Test Green')) {
          asked.push(p); const o = p.options.find(x => x.name === want); return { choose: [o.key] };
        }
        return null; } }, { maxTurns: 1 });
  const g = T.games[0], other = want === 'Test Red' ? 'Test Green' : 'Test Red';
  check(`asked once, offering both coloured cards (picks ${want})`, asked.length === 1 && asked[0].options.length === 2, asked.map(p => p.options.map(o => o.name)));
  check(`${want} exiled, ${other} still in hand`, g.you.exile.some(o => o.def.name === want) && g.you.hand.some(o => o.def.name === other), { exile: g.you.exile.map(o => o.def.name), hand: g.you.hand.map(o => o.def.name) });
  void A;
}

console.log('2. an opponent chosen while an item resolves is that ability\'s; another ability run on the spot inside it asks again');
{
  const asked = [];
  const { T, D } = scenario(deckOf(['bear'], 'Forest'), [deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest')],
    { 0: { battlefield: ['Test Bear'] }, 1: {}, 2: {}, 3: {} },
    { ask(p) { if (playerAsk(p)) { asked.push(p.options.map(o => o.key)); return { choose: [asked.length === 1 ? 'player:2' : 'player:3'] }; } return null; } }, { maxTurns: 1 });
  const g = T.games[0], src = g.bf.find(o => o.def.name === 'Test Bear'), rider = { def: { name: 'Rider' } };
  D.S = D.S || {}; const was = D.resolving, rcWas = T.runCtx;
  try {
    D.resolving = { kind: 'trigger', g, src };
    T.runCtx = { src };
    const a = D.chooseOpponent(g), a2 = D.chooseOpponent(g);
    T.runCtx = { src: rider };
    const b = D.chooseOpponent(g), b2 = D.chooseOpponent(g);
    T.runCtx = { src };
    const a3 = D.chooseOpponent(g);
    check('the item\'s own effects: asked once, the same answer each time', a && a.game.seat === 2 && a2 === a && a3 === a, [a && a.game.seat, a2 && a2.game.seat, a3 && a3.game.seat]);
    check('the ability run on the spot (another source): asked on its own, its own answer kept for itself', b && b.game.seat === 3 && b2 === b, [b && b.game.seat, b2 && b2.game.seat]);
    check('asked exactly twice', asked.length === 2, asked);
  } finally { D.resolving = was; T.runCtx = rcWas; }
}

Promise.all(pending).then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
