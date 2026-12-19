#!/usr/bin/env node
'use strict';
// K1 (11 Dec): the keywords bushido (702.45), flanking (702.25), persist (702.79), undying (702.93), modular (702.43),
// evolve (702.100) and bloodthirst (702.54), read once by engine2/sim/read/keyword.js into def.rdKw (param, n, sunburst,
// notPrinted) and run from those fields (Game#kwParams, Game#dispatchBlocks, Game#move, cards.js keywordTriggers,
// effects.js OPS.modular). EVERY catalogue card with each keyword is a row (each part is on fewer than 40 cards), the
// first three of each on the person's seat as well; who-rows at a three-seat table. No DB. CardIRs:
// scripts/fixtures/parts/keyword-k1-cards.json; table: scripts/fixtures/parts/keyword-k1.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const K = require('../engine2/sim/read/keyword');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/keyword-k1-cards.json').cards;
const table = require('./fixtures/parts/keyword-k1.json');

let passed = 0, failed = 0;
const quiet = !process.env.VERBOSE;
function check(label, cond, detail) {
  if (cond) { passed++; if (!quiet) console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const HELP = ['Hill Giant', 'Craw Wurm', 'Memnite', 'Benalish Cavalry', 'Shadow Rider'];
const deckOf = names => ({ name: 'T', commander: 'Ornithopter', cards: [...new Set(['Ornithopter', ...names])].map(n => Object.assign({}, row(n), { qty: 1, commander: n === 'Ornithopter' }))
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 4 }))) });

function stubD(answer, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q.what); const a = answer(q); return a == null ? !!q.dflt : !!a; },
    askNumber: q => { asked.push(q.what); return q.dflt; },
    ask: (q, map) => { asked.push(q.what); return map(q.default); },
    choose: q => { asked.push(q.what); const a = answer(q); if (a == null) return [].concat(q.dflt || []); return q.cands.filter(c => (typeof a === 'function' ? a(c) : [].concat(a).includes(c.def ? c.def.name : c))); },
    chooseTargetPlayer: () => ({ self: true }),
    chooseStack: () => null,
    pickOne: q => q.dflt || 0,
    chooseAnyTarget: () => null,
    priority: () => null,
  };
}
/** Three seats: seat 0 has `card` (and the helpers), seats 1 and 2 the helpers. `human`: seat 0 is the person's. */
function pod(card, human) {
  const asked = [];
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deckOf(i ? HELP : [card, ...HELP])), name: 'P' + (i + 1),
    pilot: i === 0 && human ? makeHumanPilot(stubD(human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  if (human) t.games[0].isHuman = true;
  const notes = [];
  for (const x of t.games) { const n0 = x.note.bind(x); x.note = s => { notes.push(s); return n0(s); }; }
  return { t, g: t.games[0], s1: t.games[1], s2: t.games[2], asked, notes };
}
function put(h, name, zone) {
  const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name || x.def.frontName === name || (x.def.name || '').startsWith(name + ' //'))).find(Boolean);
  if (!ob) throw new Error('not in deck: ' + name);
  h.move(ob, zone || 'battlefield'); ob.sick = false; h.flush(); return ob;
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) { x.flush(); x.sba(); } t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const ctr = (o, k) => ((o && o.counters) || {})[k] || 0;
const pt = o => { const c = o.home.chars(o); return [c.power, c.toughness]; };
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const plus = (a, n) => [a[0] + n, a[1] + n];
const kwSkips = (h, n) => { const r = Object.keys(rules).flatMap(k => table[k]).find(x => x.card === n); return [...((h.skips && h.skips.get(n)) || [])].filter(x => /keyword: (bushido|flanking|persist|undying|modular|evolve|bloodthirst)/i.test(x) && !(r && r.gap && x.includes(r.gap))); };
const onBf = (h, name) => h.bf.find(o => o.def.name === name);
const rules = table.rules;
const runs = rows => rows.flatMap((r, i) => [Object.assign({ human: false }, r)].concat(i < 3 ? [Object.assign({ human: true }, r)] : []));
const tag = (k, r) => `${k} ${rules[k]} ${r.card}${r.human ? ' (person)' : ''}`;

console.log('the reader: every catalogue card of each keyword read with its number; the wordings it leaves unread');
for (const k of Object.keys(rules)) for (const r of table[k]) {
  const d0 = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card || x.frontName === r.card || x.name.startsWith(r.card)), d = r.back ? d0.backDef : d0;
  if (d && !d.rdKw) K.parse(d);
  const v = d && d.rdKw && d.rdKw[k];
  const want = r.sunburst ? 0 : (r.n === undefined ? null : r.n);
  check(`${k}: ${r.card} read (${want == null ? 'plain' : want}${r.sunburst ? ', sunburst' : ''})`, v && !v.unread && !v.notPrinted && v.n === 1 && v.param === want && (!r.sunburst || v.sunburst), v);
}
for (const n of table.parked) {
  const d = { name: n, keywords: new Map([[/Burrito/.test(n) ? 'bushido' : /Brushwagg/.test(n) ? 'persist' : 'undying', null]]), text: /Burrito/.test(n) ? '{TK}{TK} — Bushido 2' : /Brushwagg/.test(n) ? '{TK}{TK}{TK} — Persist' : '{TK}{TK}{TK} — Undying' };
  check(`parked: ${n}'s sticker line is unread`, K.unreadOf(d).length === 1, K.unreadOf(d));
}
{ const d = sim.loadDeck(deckOf(['Shadow of the Goblin'])).unique.find(x => x.name === 'Shadow of the Goblin');
  check('Shadow of the Goblin: "Undying Vengeance —" is an ability word, not undying (notPrinted, no undying in play)', d.rdKw.undying && d.rdKw.undying.notPrinted && !K.unreadOf(d).length, d.rdKw.undying); }

console.log('bushido N (702.45a): whenever this creature blocks or becomes blocked, it gets +N/+N until end of turn');
for (const r of runs(table.bushido)) {
  { // it blocks: seat 1's Craw Wurm attacks seat 0
    const { t, g, s1, s2 } = pod(r.card, r.human ? () => null : null);
    const o = put(g, r.card), w = put(s1, 'Craw Wurm'), far = put(s2, 'Hill Giant'), p0 = pt(o);
    s1.combat = { attackers: [w], blocked: new Set([w]) }; w.attacking = true; o.blocking = true;
    s1.dispatchBlocks({ ag: s1, pairs: [{ att: w, b: o, dg: g }] }); settle(t);
    check(`${tag('bushido', r)}: it blocks and gets +${r.n}/+${r.n}`, same(pt(o), plus(p0, r.n)), [p0, pt(o)]);
    check(`${tag('bushido', r)}: the attacker and the third seat's creature are unchanged`, same(pt(w), [6, 4]) && same(pt(far), [3, 3]), [pt(w), pt(far)]);
    check(`${tag('bushido', r)}: no gap`, !kwSkips(g, r.card).length, kwSkips(g, r.card));
  }
  { // it becomes blocked: it attacks seat 2, seat 2's Hill Giant blocks
    const { t, g, s2 } = pod(r.card, r.human ? () => null : null);
    const o = put(g, r.card), b = put(s2, 'Hill Giant'), p0 = pt(o);
    g.combat = { attackers: [o], blocked: new Set([o]) }; o.attacking = true; b.blocking = true;
    g.dispatchBlocks({ ag: g, pairs: [{ att: o, b, dg: s2 }] }); settle(t);
    check(`${tag('bushido', r)}: it becomes blocked and gets +${r.n}/+${r.n}`, same(pt(o), plus(p0, r.n)) && same(pt(b), [3, 3]), [p0, pt(o), pt(b)]);
  }
}

console.log('flanking (702.25a): whenever a creature without flanking blocks this creature, the blocker gets -1/-1 until end of turn');
for (const r of runs(table.flanking)) {
  const fl = r.card === 'Benalish Cavalry' ? 'Shadow Rider' : 'Benalish Cavalry';
  { const { t, g, s1, s2 } = pod(r.card, r.human ? () => null : null);
    const o = put(g, r.card), b = put(s1, 'Hill Giant'), far = put(s2, 'Hill Giant'), mine = put(g, 'Hill Giant'), p0 = pt(o);
    g.combat = { attackers: [o], blocked: new Set([o]) }; o.attacking = true; b.blocking = true;
    g.dispatchBlocks({ ag: g, pairs: [{ att: o, b, dg: s1 }] }); settle(t);
    check(`${tag('flanking', r)}: seat 1's blocking Hill Giant gets -1/-1`, same(pt(b), [2, 2]), pt(b));
    check(`${tag('flanking', r)}: seat 2's and seat 0's Hill Giants and the flanker are unchanged`, same(pt(far), [3, 3]) && same(pt(mine), [3, 3]) && same(pt(o), p0), [pt(far), pt(mine), pt(o), p0]);
    check(`${tag('flanking', r)}: no gap`, !kwSkips(g, r.card).length, kwSkips(g, r.card)); }
  { const { t, g, s1 } = pod(r.card, r.human ? () => null : null);
    const o = put(g, r.card), b = put(s1, fl), p0 = pt(b);
    g.combat = { attackers: [o], blocked: new Set([o]) }; o.attacking = true; b.blocking = true;
    g.dispatchBlocks({ ag: g, pairs: [{ att: o, b, dg: s1 }] }); settle(t);
    check(`${tag('flanking', r)}: a blocker with flanking (${fl}) is unchanged`, same(pt(b), p0), [p0, pt(b)]); }
}

function comeback(k, r) {
  const ck = k === 'persist' ? '-1/-1' : '+1/+1';
  { const { t, g, notes } = pod(r.card, r.human ? () => null : null);
    for (const w of [].concat(r.with || [])) put(g, w);   // (a creature its own enters ability needs: Demonlord of Ashmouth sacrifices one)
    const o = put(g, r.card), p0 = pt(o);
    g.destroy(o); settle(t);
    const back = r.returnsTo === 'opponent' ? t.games.slice(1).map(h => onBf(h, r.card)).find(Boolean) : onBf(g, r.card), died = p0[1] + (k === 'persist' ? -1 : 1) <= 0;
    check(`${tag(k, r)}: it dies with no ${ck} counter and returns with one`, notes.some(s => new RegExp(r.card.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' returns \\(' + k + '\\)').test(s)) && (died ? !back : back && ctr(back, ck) === 1), [!!back, back && back.counters, notes.filter(s => /returns/.test(s))]);
    if (back) {
      back.home.destroy(back); settle(t);
      check(`${tag(k, r)}: with its ${ck} counter it dies and stays in the graveyard`, !t.games.some(h => onBf(h, r.card)) && g.you.graveyard.some(x => x.def.name === r.card), g.bf.map(x => x.def.name));
    }
    check(`${tag(k, r)}: no gap`, !kwSkips(g, r.card).length, kwSkips(g, r.card)); }
}
console.log("persist (702.79a): when it dies, if it had no -1/-1 counters on it, return it under its owner's control with a -1/-1 counter");
for (const r of runs(table.persist)) comeback('persist', r);
console.log("undying (702.93a): when it dies, if it had no +1/+1 counters on it, return it under its owner's control with a +1/+1 counter");
for (const r of runs(table.undying)) comeback('undying', r);
for (const [k, r] of [['persist', table.persist[0]], ['undying', table.undying[0]], ['persist', table.persist[6]]]) {
  // who: seat 1 controls seat 0's card when it dies; it returns under its OWNER's control (seat 0), seat 2 gets nothing
  const { t, g, s1, s2 } = pod(r.card);
  const o = put(g, r.card); const st = s1.takeControl(o, {}); settle(t);
  check(`${k} ${rules[k]} who: ${r.card} stolen by seat 1`, st && s1.bf.some(x => x.def.name === r.card), s1.bf.map(x => x.def.name));
  s1.destroy(s1.bf.find(x => x.def.name === r.card)); settle(t);
  const back = onBf(g, r.card);
  check(`${k} ${rules[k]} who: ${r.card} returns under its owner's control (seat 0), not seat 1's or seat 2's`, back && !onBf(s1, r.card) && !onBf(s2, r.card) && ctr(back, k === 'persist' ? '-1/-1' : '+1/+1') === 1, [g.bf.map(x => x.def.name), s1.bf.map(x => x.def.name)]);
}

for (const [k, r] of [['persist', table.persist[0]], ['persist', table.persist[1]], ['undying', table.undying[0]]]) {
  // 603.3 / 702.79a: the trigger uses the stack; if the card leaves the graveyard before it resolves (exiled in response),
  // nothing returns (400.7: the card is a new object)
  const { t, g } = pod(r.card);
  const o = put(g, r.card); g.destroy(o);
  const c = g.you.graveyard.find(x => x.def.name === r.card);
  check(`${k} ${rules[k]} stack: ${r.card}'s trigger waits (the card is in the graveyard before the stack resolves)`, !!c && !onBf(g, r.card) && g.queue.length > 0, [!!c, g.queue.length]);
  g.move(c, 'exile'); settle(t);
  check(`${k} ${rules[k]} stack: exiled in response, ${r.card} does not return`, !onBf(g, r.card) && g.you.exile.includes(c), g.bf.map(x => x.def.name));
}

console.log('modular N (702.43a): it enters with N +1/+1 counters; when it dies, you may put its +1/+1 counters on target artifact creature');
for (const r of runs(table.modular.filter(x => !x.back))) {
  const { t, g, s1, s2, asked } = pod(r.card, r.human ? (q => (q.cands ? (c => c.def && c.def.name === 'Memnite' && c.home === t.games[2]) : true)) : null);
  const m0 = put(g, 'Memnite'), m1 = put(s1, 'Memnite'), m2 = put(s2, 'Memnite');   // before it (Arcbound Crusher grows when another artifact enters)
  const o = put(g, r.card);
  check(`${tag('modular', r)}: enters with ${r.sunburst ? 'no (nothing spent: sunburst)' : r.n} +1/+1 counter(s)`, ctr(o, '+1/+1') === (r.sunburst ? 0 : r.n + (r.riot || 0)), o.counters);
  if (r.sunburst) { g.addCounter(o, '+1/+1', 2); }
  const n = ctr(o, '+1/+1');
  g.destroy(o); settle(t);
  if (r.human) {
    check(`${tag('modular', r)}: the person chooses seat 2's Memnite: it gets the ${n} counter(s), the others none`, ctr(m2, '+1/+1') === n && !ctr(m0, '+1/+1') && !ctr(m1, '+1/+1'), [ctr(m0, '+1/+1'), ctr(m1, '+1/+1'), ctr(m2, '+1/+1'), asked]);
    check(`${tag('modular', r)}: the person was asked for the target`, asked.length > 0, asked);
  } else {
    check(`${tag('modular', r)}: the AI puts its ${n} counter(s) on its own Memnite, no other seat's`, ctr(m0, '+1/+1') === n + (r.own || 0) && !ctr(m1, '+1/+1') && !ctr(m2, '+1/+1'), [ctr(m0, '+1/+1'), ctr(m1, '+1/+1'), ctr(m2, '+1/+1')]);
  }
  check(`${tag('modular', r)}: no gap`, !kwSkips(g, r.card).length, kwSkips(g, r.card));
}

console.log('evolve (702.100a): whenever a creature you control enters, if it has greater power or toughness, put a +1/+1 counter on this');
for (const r of runs(table.evolve)) {
  const { t, g, s1 } = pod(r.card, r.human ? () => null : null);
  const o = put(g, r.card); settle(t);
  const c0 = ctr(o, '+1/+1');
  put(s1, 'Craw Wurm'); settle(t);
  check(`${tag('evolve', r)}: another seat's Craw Wurm entering does not evolve it`, ctr(o, '+1/+1') === c0, o.counters);
  const p0 = pt(o), mem = put(g, 'Memnite'); settle(t);
  const want = (1 > p0[0] || 1 > p0[1]) ? 1 : 0;
  check(`${tag('evolve', r)}: Memnite (1/1) entering against ${p0.join('/')}: ${want ? 'evolves' : 'does not'}`, ctr(o, '+1/+1') === c0 + want, [p0, o.counters, pt(mem)]);
  const p1 = pt(o); put(g, 'Craw Wurm'); settle(t);
  const want2 = (6 > p1[0] || 4 > p1[1]) ? 1 : 0;
  check(`${tag('evolve', r)}: its controller's Craw Wurm (6/4) entering against ${p1.join('/')}: ${want2 ? 'evolves' : 'does not'}`, ctr(o, '+1/+1') === c0 + want + want2, [p1, o.counters]);
  check(`${tag('evolve', r)}: no gap`, !kwSkips(g, r.card).length, kwSkips(g, r.card));
}

console.log("bloodthirst N / X (702.54a, c): if an opponent was dealt damage this turn, it enters with N +1/+1 counters (X: the damage dealt to your opponents this turn)");
for (const r of runs(table.bloodthirst)) {
  { const { g } = pod(r.card, r.human ? () => null : null);
    g.damageOpp(g, 3, { damage: true });   // damage to its own controller is not an opponent's
    const o = put(g, r.card);
    check(`${tag('bloodthirst', r)}: no opponent dealt damage: no counters`, !ctr(o, '+1/+1'), o.counters);
    check(`${tag('bloodthirst', r)}: no gap`, !kwSkips(g, r.card).length, kwSkips(g, r.card)); }
  { const { g, s2 } = pod(r.card, r.human ? () => null : null);
    const p2 = g.opps.find(p => p.game === s2), p1 = g.opps.find(p => p.game !== s2);
    g.damageOpp(p2, 2, { damage: true }); g.damageOpp(p1, 1, { damage: true });
    const o = put(g, r.card), want = r.n === 'X' ? 3 : r.n;
    check(`${tag('bloodthirst', r)}: seat 2 dealt 2 and seat 1 dealt 1 this turn: it enters with ${want}`, ctr(o, '+1/+1') === want && s2.you.life === 38, [o.counters, s2.you.life]); }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
