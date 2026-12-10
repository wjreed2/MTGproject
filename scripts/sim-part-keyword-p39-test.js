#!/usr/bin/env node
'use strict';
// P39: the keywords soulshift (702.46), exploit (702.110), renown (702.112) and fading (702.32), read once by
// engine2/sim/read/keyword.js into def.rdKw (param, n) and run from those fields (cards.js keywordTriggers, Game#_entered).
// Real cards at a small table; no DB. CardIRs: scripts/fixtures/parts/keyword-p39-cards.json; table:
// scripts/fixtures/parts/keyword-p39.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const K = require('../engine2/sim/read/keyword');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/keyword-p39-cards.json').cards;
const table = require('./fixtures/parts/keyword-p39.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const deckOf = names => ({ name: 'T', commander: 'Llanowar Elves', cards: [...new Set(['Llanowar Elves', ...names])].map(n => Object.assign({}, row(n), { qty: 1, commander: n === 'Llanowar Elves' }))
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) });

/** A person's-seat prompt stub: answers by the prompt's `what`, records what was asked. */
function stubD(answer, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q.what); const a = answer(q); return a == null ? !!q.dflt : !!a; },
    askNumber: q => { asked.push(q.what); return q.dflt; },
    ask: (q, map) => { asked.push(q.what); return map(q.default); },
    choose: q => { asked.push(q.what); const a = answer(q); if (a == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(a).includes(c.def ? c.def.name : c)); },
    chooseTargetPlayer: () => ({ self: true }),
    chooseStack: () => null,
    priority: () => null,
  };
}
function pod(mine, theirs, o) {
  const asked = [];
  const seats = [mine, theirs].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1),
    pilot: i === 0 && o && o.human ? makeHumanPilot(stubD(o.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  const [g, op] = t.games;
  if (o && o.human) g.isHuman = true;
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); ob.sick = false; h.flush(); return ob; };
  return { t, g, op, put, asked };
}
const resolveAll = t => { for (let i = 0; i < 3; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
// gaps of these keywords (other parts' gaps on the same card, Tangle Wire's tap, are theirs)
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])].filter(x => /keyword|soulshift|exploit|renown|fading\b|keyword: fade|return_from_gy/i.test(x));
const ctr = (o, k) => ((o && o.counters) || {})[k] || 0;
const pt = o => { const c = (o.home || o.g).chars(o); return [c.power, c.toughness]; };
function attackWith(t, ag, a, blocker) {
  const dg = t.games.find(x => x !== ag), p = ag.opps.find(q => q.game === dg);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map(blocker ? [[a, [blocker]]] : []);
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[a, p]]); return [a]; };
  ag.pilot.chooseDefender = (h, x) => h.attackPlan && h.attackPlan.get(x);
  a.sick = false; a.tapped = false;
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); resolveAll(t);
  ag.phase = 'main2';
}

console.log('the reader: the number and the instances, plain wordings only');
for (const [k, rows] of Object.entries({ soulshift: table.soulshift, renown: table.renown, fading: table.fading, exploit: table.exploit })) {
  for (const name of [...new Set(rows.map(r => r.card))]) {
    const d = sim.loadDeck(deckOf([name])).unique.find(x => x.name === name), v = d.rdKw && d.rdKw[k], r = rows.find(x => x.card === name);
    const want = name === 'Forked-Branch Garami' ? 2 : 1;
    check(`${name}: ${k}${r.n != null ? ' ' + r.n : ''} read (${want} instance${want > 1 ? 's' : ''})`, v && !v.unread && v.param === (r.n != null ? r.n : null) && v.n === want, v);
  }
}
{ const d = { keywords: new Map([['soulshift', 'X']]), text: 'Soulshift X, where X is the number of Spirits you control.' }; K.parse(d);
  check('a soulshift with no plain number is unread', !!d.rdKw.soulshift.unread, d.rdKw); }
{ const d = { keywords: new Map([['renown', '1']]), text: 'Attacking creatures you control have first strike and renown 1.' }; K.parse(d);
  check('a keyword only named in a sentence (Aragorn\'s grant) is unread as a printed keyword', !!d.rdKw.renown.unread, d.rdKw); }

console.log('soulshift N: when it dies, you may return target Spirit card with mana value N or less from your graveyard to your hand');
for (const r of table.soulshift) {
  const human = r.human ? (q => (r.human.decline ? (q.cands ? [] : false) : (q.cands ? [r.human.pick] : true))) : null;
  const { t, g, put, asked } = pod([r.card, ...r.gy], ['Hill Giant'], { human });
  for (const n of r.gy) put(g, n, 'graveyard');
  // two instances: the AI aims each trigger at a different card when it can (the order of the row's "back" list)
  if (!r.human && (r.back || []).length > 1) { let k = 0; const want = r.back; g.pilot.chooseCards = (gg, c, n) => { const w = c.filter(x => x.def && x.def.name === want[k % want.length]); k++; return (w.length ? w : c).slice(0, n || 1); }; }
  const o = put(g, r.card);
  const stack0 = [];
  const push0 = t.push.bind(t); t.push = it => { stack0.push(it.label || (it.src && it.src.def.name)); return push0(it); };
  g.destroy(o); resolveAll(t);
  const tag = `${r.card} (${r.why})`;
  check(`${tag}: it died`, g.you.graveyard.includes(o) || g.you.command.includes(o), o.zone);
  for (const n of r.back || []) check(`${tag}: ${n} returned to the hand`, g.you.hand.some(x => x.def.name === n), g.you.hand.map(x => x.def.name));
  for (const n of r.stays || []) check(`${tag}: ${n} stays in the graveyard`, g.you.graveyard.some(x => x.def.name === n), g.you.graveyard.map(x => x.def.name));
  if (r.none) check(`${tag}: no trigger on the stack`, stack0.length === 0, stack0);
  if (r.human) check(`${tag}: the person was asked`, asked.length > 0, asked);
  check(`${tag}: no gap recorded`, skipsOf(g, r.card).length === 0, skipsOf(g, r.card));
}

console.log('exploit: when it enters, you may sacrifice a creature; "when ~ exploits a creature" only if one was');
for (const r of table.exploit) {
  const human = r.human ? (q => (q.what === 'exploit' ? (r.sac ? [r.sac] : []) : null)) : null;
  const { t, g, put, asked } = pod([r.card, 'Hill Giant'], ['Hill Giant'], { human });
  const giant = put(g, 'Hill Giant');
  if (!r.human) g.pilot.chooseExploit = (gg, src, c) => (r.sac === 'self' ? src : r.sac ? c.find(x => x.def.name === r.sac) : null);
  if (r.card === 'Fell Stinger') g.pilot.chooseTargetPlayer = () => ({ self: true });
  const o = g.you.library.find(x => x.def.name === r.card);
  const hand0 = g.you.hand.length, lib0 = g.you.library.length - 1, life0 = g.you.life, tok0 = g.bf.filter(x => x.isToken).length;
  g.move(o, 'battlefield'); o.sick = false; t.settle();
  if (r.gone) g.move(o, 'hand');                     // it leaves while its exploit trigger waits on the stack
  const handAfterPut = hand0 + (r.gone ? 1 : 0);
  resolveAll(t);
  if (process.env.LOG) console.log(t.log.slice(-25).map(x => x.text).join('\n'));
  const tag = `${r.card} (${r.why})`;
  if (r.sac === 'Hill Giant') check(`${tag}: Hill Giant sacrificed`, giant.zone !== 'battlefield', giant.zone);
  if (r.sac === 'self') check(`${tag}: it sacrificed itself`, o.zone !== 'battlefield', o.zone);
  if (r.sac === null) check(`${tag}: nothing sacrificed`, giant.zone === 'battlefield' && o.zone === 'battlefield', [giant.zone, o.zone]);
  const f = r.follow;
  if (f.hand != null) check(`${tag}: ${f.hand} card(s) put into the hand`, g.you.hand.length - handAfterPut === f.hand, g.you.hand.length - handAfterPut);
  if (f.draw != null) check(`${tag}: drew ${f.draw}`, lib0 - g.you.library.length === f.draw, lib0 - g.you.library.length);
  if (f.life != null) check(`${tag}: life ${f.life}`, g.you.life - life0 === f.life, g.you.life - life0);
  if (f.tokens != null) check(`${tag}: ${f.tokens} tokens`, g.bf.filter(x => x.isToken).length - tok0 === f.tokens, g.bf.filter(x => x.isToken).map(x => x.def.name));
  if (r.human) check(`${tag}: the person was asked to exploit`, asked.includes('exploit'), asked);
  check(`${tag}: no gap recorded`, skipsOf(g, r.card).length === 0, skipsOf(g, r.card));
}

console.log('renown N: the first combat damage to a player puts N +1/+1 counters on it and it becomes renowned; never again while renowned');
for (const r of table.renown) {
  const { t, g, op, put } = pod([r.card], ['Hill Giant']);
  const o = put(g, r.card);
  const lib0 = g.you.library.length;
  check(`${r.card}: not renowned as it enters`, !o.renowned && pt(o).join('/') === r.base.join('/'), pt(o));
  if (r.gains) check(`${r.card}: no ${r.gains} while not renowned`, !g.hasKw(o, r.gains));
  // blocked: combat damage to a creature, not a player: nothing
  const hg = put(op, 'Hill Giant');
  if (r.card === 'Relic Seeker') { o.tapped = false; attackWith(t, g, o, hg); check(`${r.card}: blocked, no damage to a player: no renown`, !o.renowned && ctr(o, '+1/+1') === 0, [o.renowned, ctr(o, '+1/+1'), o.zone]); }
  op.move(hg, 'exile'); op.flush();
  if (o.zone !== 'battlefield') continue;
  const life0 = op.you.life;
  attackWith(t, g, o);
  check(`${r.card}: dealt combat damage to the player`, op.you.life < life0, op.you.life - life0);
  check(`${r.card}: renown ${r.n}: ${r.n} +1/+1 counter(s), renowned`, o.renowned === true && ctr(o, '+1/+1') === r.n, [o.renowned, ctr(o, '+1/+1')]);
  check(`${r.card}: ${r.base[0] + r.n}/${r.base[1] + r.n}`, pt(o).join('/') === `${r.base[0] + r.n}/${r.base[1] + r.n}`, pt(o));
  if (r.draws) check(`${r.card}: becomes renowned: drew ${r.draws}`, lib0 - g.you.library.length === r.draws, lib0 - g.you.library.length);
  if (r.gains) check(`${r.card}: renowned: it has ${r.gains}`, g.hasKw(o, r.gains));
  t.round = (t.round || 1) + 1; g.turnKey = 'y2';
  attackWith(t, g, o);
  check(`${r.card}: the next combat damage: no more counters (it is renowned)`, ctr(o, '+1/+1') === r.n, ctr(o, '+1/+1'));
  // a new object (400.7): bounce and play it again: not renowned, renown works again
  g.move(o, 'hand'); g.flush(); const o2 = put(g, r.card);
  check(`${r.card}: back as a new object: not renowned, no counters`, !o2.renowned && ctr(o2, '+1/+1') === 0, [o2.renowned, ctr(o2, '+1/+1')]);
  attackWith(t, g, o2);
  check(`${r.card}: the new object becomes renowned on its first hit`, o2.renowned === true && ctr(o2, '+1/+1') === r.n, [o2.renowned, ctr(o2, '+1/+1')]);
  check(`${r.card}: no gap recorded`, skipsOf(g, r.card).length === 0, skipsOf(g, r.card));
}
{ // Scab-Clan Berserker: "if this creature is renowned" reads the designation
  const { t, g, op, put } = pod(['Scab-Clan Berserker'], ['Hill Giant']);
  const o = put(g, 'Scab-Clan Berserker');
  const D = require('../engine2/sim/filter');
  const cond = o.def.triggers.find(r => r.a.trigger.event === 'cast_spell').a.trigger.condition;
  check('Scab-Clan Berserker: "if this creature is renowned" is false before', D.condition(g, cond, { src: o }) === false);
  attackWith(t, g, o);
  check('Scab-Clan Berserker: … and true once renowned', D.condition(g, cond, { src: o }) === true, o.renowned);
  void op;
}

console.log('fading N: enters with N fade counters; each upkeep removes one; sacrificed when it can\'t');
for (const r of table.fading) {
  const { t, g, put } = pod([r.card], ['Hill Giant']);
  const o = put(g, r.card);
  check(`${r.card}: enters with ${r.n} fade counters`, ctr(o, 'fade') === r.n, o.counters);
  const upkeep = () => { t.active = g; g.emit('upkeep'); resolveAll(t); };
  for (let i = r.n - 1; i >= 0; i--) { upkeep(); if (o.zone !== 'battlefield') break; }
  check(`${r.card}: after ${r.n} upkeeps, 0 fade counters and still on the battlefield`, o.zone === 'battlefield' && ctr(o, 'fade') === 0, [o.zone, o.counters]);
  upkeep();
  check(`${r.card}: the next upkeep it can't remove one: sacrificed`, o.zone === 'graveyard', o.zone);
  check(`${r.card}: no gap recorded`, skipsOf(g, r.card).length === 0, skipsOf(g, r.card));
}
{ // counters removed another way (Parallax Wave's own ability) count the same
  const { t, g, op, put } = pod(['Parallax Wave'], ['Hill Giant']);
  const o = put(g, 'Parallax Wave'); const hg = put(op, 'Hill Giant');
  g.pilot.chooseEnemyTargets = (gg, c) => c.filter(x => x === hg);
  const rec = o.def.activated.find(x => /fade counter/i.test(x.a.text || '')); const info = g.activatable(o, rec);
  if (info) { g.activate(o, rec, info); resolveAll(t); }
  check('Parallax Wave: removing a fade counter as a cost exiles the creature and leaves 4', !!info && ctr(o, 'fade') === 4 && hg.zone !== 'battlefield', [ctr(o, 'fade'), hg.zone]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
