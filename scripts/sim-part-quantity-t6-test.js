#!/usr/bin/env node
'use strict';
// Part test T6 (words:quantity, top-5000 blockers): amounts the lock's D9 check (scripts/playtest-card-lock.js qtyGaps) found
// unread on most-played cards, now read, each asserted on real cards:
//   its counters / this creature's counters (122.8): every kind the creature had, last known (read/put_counter.js those_counters)
// Table scripts/fixtures/parts/quantity-t6.json (cards t6-cards.json), runner scripts/sim-part-p26-run.js. After the table:
// the lock gives none of the table's cards words:quantity.
const { runTable } = require('./sim-part-p26-run');
const table = require('./fixtures/parts/quantity-t6.json');
const cards = require('./fixtures/parts/t6-cards.json').cards;
const extra = {
  redPool: (c, st) => { const n = c.G('me').you.pool.filter(u => u === 'R').length; return { ok: n === st.want, det: c.G('me').you.pool }; },
  dmg: (c, st) => { const out = []; let ok = true; for (const [k, w] of Object.entries(st.dmg)) { const { o } = c.bfRef(k); const v = o ? o.damage || 0 : 'gone'; out.push(v); if (v !== w) ok = false; } return { ok, det: out }; },
  // the "any target" the seat's pilot picks from here on (a test pilot's chooseAnyTarget, effects.js dmgAims): the first of these refs still on the battlefield
  dmgAims: (c, st) => { const g = c.G(st.seat || 'me'); g.pilot.chooseAnyTarget = () => { const o = st.dmgAims.map(k => c.bfRef(k).o).find(x => x && x.zone === 'battlefield'); return o ? { obj: o } : null; }; },
  // one real combat of seat 'me' (Game#combatPhase: the attack triggers, granted ones too): st.plan attacker ref -> defending seat; no blocks
  combat: (c, st) => {
    const A = c.G('me'), atk = Object.entries(st.plan).map(([k, seat]) => [c.bfRef(k).o, c.G(seat)]), kept = [];
    for (const s of c.t.games) if (s !== A) { const q = s.pilot, np = Object.create(q); np.chooseBlocks = () => new Map(); s.pilot = np; kept.push([s, q]); }
    const p0 = A.pilot, pilot = Object.create(p0);
    pilot.chooseAttackers = G => { G.attackPlan = new Map(atk.map(([o, D]) => [o, G.opps.find(p => p.game === D)])); G.walkerPlan = new Map(); return atk.map(x => x[0]).filter(o => o.zone === 'battlefield'); };
    pilot.crew = null; pilot.ninjutsu = null; pilot.combatFlips = null;
    A.pilot = pilot; c.t.active = A;
    try { A.dirty(); A.combatPhase(0); c.settle(); } finally { A.pilot = p0; for (const [s, q] of kept) s.pilot = q; for (const s of c.t.games) { for (const o of s.bf) { o.attacking = false; o.blocking = null; } s.dirty(); } }
  },
  tappedRef: (c, st) => { const out = Object.entries(st.tappedRef).map(([k, w]) => { const { o } = c.bfRef(k); return [k, o ? !!o.tapped : 'gone', w]; }); return { ok: out.every(([, v, w]) => v === w), det: out.map(x => x[0] + '=' + x[1]) }; },
  payLife: (c, st) => { c.G(st.seat).pilot.chooseLifeToPay = () => st.n; },
  // each seat named draws that many cards (Game#draw: drawnThisTurn; the table set-up leaves each seat 1 drawn: a turn with
  // no draw before these); then the Treasures a seat has
  drawN: (c, st) => { for (const h of c.t.games) h.you.drawnThisTurn = 0; for (const [s, n] of Object.entries(st.drawN)) c.G(s).draw(n); c.settle(); },
  // the seat's next die rolls come up these numbers (its rng gives each in turn, for st.sides-sided dice)
  dice: (c, st) => { const g = c.G(st.seat || 'me'), q = st.dice.slice(), r0 = g.rng; g.rng = () => (q.length ? (q.shift() - 0.5) / st.sides : r0.call(g)); },
  // the colours a land could tap for (Game#landProduces), sorted
  produces: (c, st) => { const { g, o } = c.bfRef(st.card); const v = o ? (o.home || g).landProduces(o).sort().join('') : 'gone'; return { ok: v === st.want, det: v }; },
  // the P/T of each token named st.tok the seat has
  tokPT: (c, st) => { const g = c.G(st.seat || 'me'); const v = g.bf.filter(o => o.isToken && o.def.name === st.tok).map(o => g.chars(o).power + '/' + g.chars(o).toughness).join(','); return { ok: v === st.want, det: v }; },
  gotSome: (c, st) => { const { o } = c.bfRef(st.card); const n = o && o.counters ? o.counters[st.kind] || 0 : 0; return { ok: n >= 1, det: n }; },
  // the creatures that convoked the spell last cast (Game#cast obj.convokedWith), counted as it is in the graveyard
  convoked: (c, st) => { const g = c.G('me'), sp = g.you.graveyard[g.you.graveyard.length - 1], n = c.t.games.flatMap(h => h.bf).filter(o => o.tapped && (o.home || g) === g && g.isCreature(o)).length; return { ok: n === st.n, det: [n, sp && sp.def.name] }; },
  // how many tokens named st.tok the seat has (st.tapped: and how many of them are tapped)
  tokCount: (c, st) => { const L = c.G(st.seat || 'me').bf.filter(o => o.isToken && o.def.name === st.tok), v = L.length + (st.tapped != null ? '/' + L.filter(o => o.tapped).length : ''); const w = st.n + (st.tapped != null ? '/' + st.tapped : ''); return { ok: v === w, det: v }; },
  // the seat in its second main phase (the AI convokes with creatures that no longer attack this turn, Game#castable)
  mainTwo: (c, st) => { c.G(st.seat || 'me').phase = 'main2'; },
  // the counters on cards in exile (any seat's exile), by name: st.exCounters name -> { kind: n }
  exCounters: (c, st) => { const out = []; let ok = true; for (const [n, w] of Object.entries(st.exCounters)) { const o = c.t.games.flatMap(h => h.you.exile).find(x => x.def.name === n); const v = o ? JSON.stringify(o.counters || {}) : 'not in exile'; out.push(n + ' ' + v); if (v !== JSON.stringify(w)) ok = false; } return { ok, det: out }; },
  // a card of the seat's leaves exile (put onto the battlefield, as if played from there)
  playFromExile: (c, st) => { const g = c.G(st.seat || 'me'), o = g.you.exile.find(x => x.def.name === st.playFromExile); if (!o) throw new Error('not in exile: ' + st.playFromExile); g.move(o, 'battlefield'); c.settle(); },
  treasures: (c, st) => { const n = c.G(st.seat || 'me').bf.filter(o => o.isToken && o.def.name === 'Treasure').length; return { ok: n === st.n, det: n }; },
  bless: (c, st) => { c.G(st.seat).you.blessing = true; },
  gain: (c, st) => { c.G(st.seat).gainLife(st.n); },
  oldTokens: (c, st) => { const g = c.G(st.seat); for (const o of g.bf) if (o.isToken) o.enteredTurn = g.turn - 1; },
  tappedAttacking: (c, st) => { const n = c.G('me').bf.filter(o => o.isToken && o.def.name === st.tok && o.tapped && o.attacking).length; return { ok: n === st.n, det: n }; },
  // attackers declared (Game#attackPlan: attacker -> the defending player's record), no combat damage
  attackAt: (c, st) => { const g = c.G('me'); g.attackPlan = new Map(); g.combat = { attackers: [], index: 1 }; for (const [k, seat] of Object.entries(st.plan)) { const { o } = c.bfRef(k); o.attacking = true; o.tapped = true; g.combat.attackers.push(o); g.attackPlan.set(o, g.opps.find(p => p.game === c.G(seat))); } },
  level: (c, st) => { const { o } = c.bfRef(st.card); o.level = st.level; },
  emptyHands: (c, st) => { for (const s of st.seats) { const g = c.G(s); for (const o of g.you.hand.slice()) g.move(o, 'library'); } },
  horror: (c, st) => { const f = c.G('me').bf.find(o => o.isToken && /Horror/.test(o.def.name)); const ch = f && c.G('me').chars(f); const v = ch ? ch.power + '/' + ch.toughness : 'no Horror'; return { ok: v === st.want, det: v }; },
  // activate a mana ability with no mana cost and count the mana it added
  actPool: (c, st) => { const { g, o } = c.bfRef(st.card); const rec = o.def.activated[st.k || 0]; const before = g.you.pool.length; const info = g.activatable(o, rec); if (!info) throw new Error('not activatable');
    g.activate(o, rec, info); c.settle(); const got = g.you.pool.length - before; if (got !== st.want) throw new Error('added ' + got + ' mana, want ' + st.want + ' (' + g.you.pool.join(',') + ')'); console.log('  ✓ ' + st.card + ' added ' + got + ' mana'); },
  cost: (c, st) => { const g = c.G(st.cost.card.split(':')[0]); const o = c.put(st.cost.card, 'hand'); const k = g.spellCost(o, 'hand'); return { ok: !!k && k.generic === st.cost.generic, det: k && k.generic }; },
  fractal: c => { const f = c.G('me').bf.find(o => o.isToken && /Fractal/.test(o.def.name)); const ch = f && c.G('me').chars(f); return { ok: !!ch && ch.power === 2 && ch.toughness === 2, det: ch ? ch.power + '/' + ch.toughness : 'no Fractal' }; },
};
let failed = runTable(table, extra);
let p = 0, f = 0;
const ck = (label, ok, det) => { if (ok) { p++; console.log('  ✓ ' + label); } else { f++; console.log('  ✗ ' + label + (det !== undefined ? ' — ' + JSON.stringify(det) : '')); } };
console.log('\nthe lock (no words:quantity / words:repeat_for_each on the table cards)');
{ const sim = require('../engine2/sim'), L = require('./playtest-card-lock.js');
  for (const name of [...new Set(table.rows.map(r => r.card))]) {
    const row = cards.find(c => c.name === name);
    const deck = sim.loadDeck({ name: 't', commander: name, cards: [Object.assign({}, row, { qty: 1 })] });
    const def = (deck.unique || []).find(d => d.name === name);
    const gaps = def ? L.useGaps(def).filter(x => x.part === 'words:quantity').concat([...L.partsOf(def)].filter(x => x === 'words:quantity' || x === 'words:repeat_for_each')) : ['no def'];
    ck(name + ': no words:quantity / words:repeat_for_each', !gaps.length, gaps);
  } }
console.log(`\n${p} lock checks passed, ${f} failed`);
process.exit(failed || f ? 1 : 0);
