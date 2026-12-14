#!/usr/bin/env node
'use strict';
// Part table test: trigger:becomes_tapped, the "you tap" variation (T250; reader engine2/sim/read/trigger_tap.js rd.tapper):
// "Whenever you tap an untapped creature an opponent controls" (Icewrought Sentry, Hylda of the Icy Crown, Solitary
// Sanctuary) and "Whenever you tap one or more untapped creatures your opponents control ... only once each turn" (Sharae of
// Numbing Depths). The tap comes from a real spell or ability (effects.js tapUntap hands the event its tapper) at a
// three-seat table: it fires for the seat whose ability tapped, not for the other seats with the same card; an opponent
// tapping its own creature, or a tap of a creature already tapped (701.26a), sets off nothing.
// No DB; CardIRs: scripts/fixtures/parts/trigger_tapper-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const TT = require('../engine2/sim/read/trigger_tap');
const fx = require('./fixtures/parts/trigger_tapper-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Hill Giant', 'Command Tower', ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: 2 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
const ALL = ['Icewrought Sentry', 'Hylda of the Icy Crown', 'Solitary Sanctuary', 'Sharae of Numbing Depths'];
function pod() {
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deckOf(ALL)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(11), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command'].map(z => G.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, a: t.games[0], b: t.games[1], c: t.games[2], take, put };
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } for (const x of t.games) x.flush(); };
const pt = (G, o) => { const c = G.chars(o); return c.power + '/' + c.toughness; };
const enter = (P, G, name) => { const ob = P.take(G, name); G.move(ob, 'battlefield'); settle(P.t); return ob; };

console.log('reader');
{
  const deck = sim.loadDeck(deckOf(ALL));
  for (const d of deck.unique) for (const r of d.triggers || []) if (TT.EVENTS.has(r.a.trigger.event) && !r.keyword) {
    const rd = TT.read(r, d);
    check(`${d.name}: read, tapper you, an opponent's creature${/one or more/.test(r.a.text) ? ', once per batch' : ''}`, !rd.unread && rd.tapper === 'you' && rd.perm && rd.perm.whose === 'opp' && rd.perm.types.includes('creature') && !!rd.some === /one or more/.test(r.a.text), rd);
  }
  const u = TT.readHead('Whenever you tap an untapped creature you control, draw a card.', { name: 'X' }, 'becomes_tapped');
  check('"you tap an untapped creature you control" stays unread (a cost tap carries no tapper)', !!u.unread, u);
}

console.log('Icewrought Sentry: Solitary Sanctuary (seat 1) taps seat 2\'s Hill Giant; seat 1\'s Sentry gets +2/+1, seat 3\'s does not');
{
  const P = pod();
  const s1 = P.put(P.a, 'Icewrought Sentry'), s3 = P.put(P.c, 'Icewrought Sentry'), hg = P.put(P.b, 'Hill Giant');
  settle(P.t);
  const before1 = pt(P.a, s1), before3 = pt(P.c, s3);
  enter(P, P.a, 'Solitary Sanctuary');
  check('Hill Giant tapped, with a stun counter', hg.tapped && (hg.counters || {}).stun === 1, { tapped: hg.tapped, c: hg.counters });
  // Sanctuary's own trigger (the same tap) puts a +1/+1 counter on a creature of seat 1: the Sentry is the only one
  check('seat 1 Sentry 2/3 -> 4/4 (+2/+1), plus the Sanctuary\'s +1/+1 counter: 5/5', before1 === '2/3' && ((s1.counters || {})['+1/+1'] || 0) === 1 && pt(P.a, s1) === '5/5', [before1, pt(P.a, s1), s1.counters]);
  check('seat 3 Sentry unchanged', pt(P.c, s3) === before3, [before3, pt(P.c, s3)]);
}

console.log('no tapper: seat 2 taps its own creature (attack declaration path), and a creature already tapped');
{
  const P = pod();
  const s1 = P.put(P.a, 'Icewrought Sentry'), hg = P.put(P.b, 'Hill Giant');
  settle(P.t);
  hg.tapped = true; P.b.tappedNow([hg], { declared: true }); settle(P.t);
  check('seat 2 tapping its own creature: Sentry unchanged', pt(P.a, s1) === '2/3', pt(P.a, s1));
  enter(P, P.a, 'Solitary Sanctuary');
  check('Sanctuary aimed at an already tapped creature: no tap, Sentry unchanged (701.26a)', pt(P.a, s1) === '2/3', pt(P.a, s1));
}

console.log('Sharae: seat 1 draws once for the first tap and not for a second tap the same turn; seat 3\'s Sharae draws nothing');
{
  const P = pod();
  P.put(P.b, 'Hill Giant'); P.put(P.b, 'Grizzly Bears'); P.put(P.c, 'Sharae of Numbing Depths');
  settle(P.t);
  const h1 = P.a.you.hand.length, h3 = P.c.you.hand.length;
  enter(P, P.a, 'Sharae of Numbing Depths');
  check('seat 1 drew 1', P.a.you.hand.length === h1 + 1, P.a.you.hand.length - h1);
  check('seat 3 drew 0', P.c.you.hand.length === h3, P.c.you.hand.length - h3);
  enter(P, P.a, 'Solitary Sanctuary');
  check('a second tap this turn: no second draw (only once each turn)', P.a.you.hand.length === h1 + 1, P.a.you.hand.length - h1);
}

console.log('Hylda: Solitary Sanctuary taps seat 3\'s creature; seat 1 pays {1} and one mode happens');
{
  const P = pod();
  const hy = P.put(P.a, 'Hylda of the Icy Crown'); const lands = ['Island', 'Island', 'Plains'].map(n => P.put(P.a, n)); const gb = P.put(P.a, 'Grizzly Bears'); P.put(P.c, 'Hill Giant');
  const P2h = P.b.you.hand.length;
  settle(P.t);
  const bf0 = P.a.bf.length, h0 = P.a.you.hand.length;
  enter(P, P.a, 'Solitary Sanctuary');
  const paid = lands.filter(l => l.tapped).length;
  // (the Sanctuary itself enters, and its own trigger puts one +1/+1 counter on one creature: "each creature" means both)
  const token = P.a.bf.length > bf0 + 1, counters = [hy, gb].every(o => ((o.counters || {})['+1/+1'] || 0) > 0), drew = P.a.you.hand.length > h0;
  check('a land tapped to pay {1}', paid === 1, paid);
  check('one mode happened (token / +1/+1 counters / scry and draw)', [token, counters, drew].filter(Boolean).length === 1, { token, counters, drew });
  check('seat 2 unaffected', P.b.you.hand.length === P2h);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
