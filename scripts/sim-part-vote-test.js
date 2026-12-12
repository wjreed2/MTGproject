#!/usr/bin/env node
'use strict';
// Part test T69: voting (701.38; read/vote.js, effects.js voteAt). Three seats: each player votes in turn order starting with
// the ability's controller; "while voting, you may vote an additional time" (701.38d); the tally read by "for each <opt> vote"
// (read/amount.js 'votes'), "if <opt> gets more votes [or the vote is tied]" (read/branch.js 'votes') and "each permanent with
// the most votes or tied for most votes" (filter.js); the person's seat is asked; a vote the reader does not know is a gap.
// Also T69's other single-card features: Vizkopa Guildmage's "whenever you gain life this turn, each opponent loses that much
// life" (read/drain.js form 'lose' under a turn_when delayed trigger) and Scroll Rack (read/draw.js top, read/tuck.js 'exiled').
// Table: scripts/fixtures/parts/vote.json; cards: scripts/fixtures/parts/vote-cards.json (no DB).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const RV = require('../engine2/sim/read/vote');
const fx = require('./fixtures/parts/vote-cards.json').cards;
const table = require('./fixtures/parts/vote.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 1, commander: n === 'Grizzly Bears' })) });
function stubD(answers, asked) {
  const pick = q => { const k = Object.keys(answers).find(a => String(q.text || '').includes(a) || q.what === a); return k != null ? answers[k] : null; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q); const v = pick(q); return v == null ? !!q.dflt : !!v; },
    askNumber: q => { asked.push(q); return q.dflt; },
    pickOne: q => { asked.push(q); const v = pick(q); if (v == null) return q.dflt || 0; const i = q.options.findIndex(o => String(o).toLowerCase() === String(v).toLowerCase()); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { asked.push(q); return map(q.default); },
    choose: q => { asked.push(q); const v = pick(q); const c = v != null && q.cands ? q.cands.find(o => o && o.def && o.def.name === v) : null; return c ? [c] : [].concat(q.dflt || []); },
    chooseStack: () => null, priority: () => null,
  };
}
function scene(r) {
  const asked = [];
  const seats = [r.me || [], r.op || [], r.op2 || []].map((names, i) => ({ deck: sim.loadDeck(deckOf([].concat(i === 0 && r.card ? [r.card] : [], names, (r.board || {})[['me', 'op', 'op2'][i]] || [], i === 0 ? r.hand || [] : []))), name: ['me', 'op', 'op2'][i],
    pilot: i === 0 && r.person ? makeHumanPilot(stubD(r.answers || {}, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0]; t.step = 'main1';
  return { t, gs: t.games, asked };
}
const find = (G, name) => ['library', 'hand', 'graveyard', 'exile'].map(z => (G.you[z] || []).find(x => x.def.name === name)).find(Boolean);
const put = (G, name) => { const o = find(G, name); if (!o) throw new Error('not in deck: ' + name); G.move(o, 'battlefield'); G.flush(); o.sick = false; o.tapped = false; G.dirty(); return o; };
const lands = (G, n) => { for (let i = 0; i < n; i++) { const o = G.you.library.find(x => x.def.name === BASICS[i % 5]); if (!o) break; G.move(o, 'battlefield'); G.flush(); o.tapped = false; o.sick = false; } };
const count = (G, name) => G.bf.filter(o => o.def.name === name).length;
const seatOf = { me: 0, op: 1, op2: 2 };

function runRow(r) {
  const tag = `[${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  if (r.how === 'read') {
    const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card);
    const V = RV.of(r.text || d.text.split('\n').find(l => /votes for/.test(l)));
    check(`${tag}reads ${JSON.stringify(r.want)}`, Object.keys(r.want).every(k => JSON.stringify(V && V[k]) === JSON.stringify(r.want[k])) || (r.want.unread === true && V && !!V.unread), V);
    return;
  }
  const S = scene(r), { t, gs, asked } = S, g = gs[0];
  const notes = [];
  for (const G of gs) { const n0 = G.note.bind(G); G.note = s => { notes.push(String(s)); return n0(s); }; }
  for (const [k, names] of Object.entries(r.board || {})) for (const n of names) put(gs[seatOf[k]], n);
  const before = gs.map(G => ({ life: G.you.life, hand: G.you.hand.length, extra: G.you.extraTurns || 0 }));
  if (r.how === 'cast') {
    lands(g, 10);
    const o = find(g, r.card); if (o.zone !== 'hand') { g.move(o, 'hand'); g.flush(); }
    before[0].hand = g.you.hand.length - 1;
    const info = g.castable(o, 'hand');
    check(`${tag}castable`, !!info);
    if (!info) return;
    g.cast(o, info); if (t.settle) t.settle();
  } else if (r.how === 'enters') { put(g, r.card); if (t.settle) t.settle(); }
  else if (r.how === 'activate') {   // the card's ability number r.idx, then each life gain in r.gains (the seat gains it)
    lands(g, 10); for (const n of r.hand || []) { const c = find(g, n); g.move(c, 'hand'); g.flush(); }
    const o = put(g, r.card); const rec = o.def.activated[r.idx];
    const info = g.activatable(o, rec); check(`${tag}activatable`, !!info); if (!info) return;
    g.activate(o, rec, info); if (t.settle) t.settle();
    for (const n of r.gains || []) { g.gainLife(n); g.flush(); }
  }
  const votes = notes.filter(s => / votes for /.test(s)).map(s => s.trim());
  if (r.votes) check(`${tag}votes ${JSON.stringify(r.votes)}`, JSON.stringify(votes) === JSON.stringify(r.votes), votes);
  for (const [k, w] of Object.entries(r.want || {})) {
    const G = gs[seatOf[k]], b = before[seatOf[k]];
    if (w.life != null) check(`${tag}${k} life ${w.life}`, G.you.life - b.life === w.life, G.you.life - b.life);
    if (w.hand != null) check(`${tag}${k} hand ${w.hand >= 0 ? '+' : ''}${w.hand}`, G.you.hand.length - b.hand === w.hand, G.you.hand.length - b.hand);
    if (w.extra != null) check(`${tag}${k} extra turns ${w.extra}`, (G.you.extraTurns || 0) - b.extra === w.extra, G.you.extraTurns);
    if (w.top) { const got = G.you.library.slice(0, w.top.length).map(o => o.def.name).sort(); check(`${tag}${k}'s library top ${w.top.length}: ${w.top.join(', ')}`, JSON.stringify(got) === JSON.stringify(w.top.slice().sort()), got); }
    if (w.exile != null) check(`${tag}${k} exile ${w.exile}`, G.you.exile.length === w.exile, G.you.exile.length);
    if (w.handHas) check(`${tag}${k}'s hand holds none of ${w.handHas.not.join(', ')}`, !G.you.hand.some(o => w.handHas.not.includes(o.def.name)), G.you.hand.map(o => o.def.name));
    for (const [n, c] of Object.entries(w.bf || {})) check(`${tag}${k} has ${c} ${n}`, count(G, n) === c, count(G, n));
    for (const [n, c] of Object.entries(w.counters || {})) { const o = G.bf.find(x => x.def.name === n); check(`${tag}${k}'s ${n} has ${c} +1/+1 counters`, !!o && ((o.counters || {})['+1/+1'] || 0) === c, o && o.counters); }
  }
  const skips = [...g.skips.entries()].map(([n, s]) => n + ': ' + [...s].join('; '));
  if (r.skip) check(`${tag}records a gap "${r.skip}"`, skips.some(s => s.includes(r.skip)), skips);
  else check(`${tag}no gap`, !skips.length, skips);
  if (r.asked) for (const a of r.asked) check(`${tag}the person is asked "${a}"`, asked.some(q => String(q.text || '').includes(a)), asked.map(q => q.text));
}

console.log('T69 vote part test');
for (const r of table.rows) { try { runRow(r); } catch (e) { failed++; console.log(`  ✗ [${r.v}] ${r.card}: threw ${e.stack.split('\n').slice(0, 3).join(' | ')}`); } }
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
