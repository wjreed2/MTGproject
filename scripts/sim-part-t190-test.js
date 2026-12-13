#!/usr/bin/env node
'use strict';
// T190: unverified top-2500 cards left by T183, at three seats (me, op, op2) and the person's seat where a choice is asked:
//   Druid Class: level 3 "target land you control becomes a creature with haste and "This creature's power and toughness are
//     each equal to the number of lands you control." It's still a land." (read/change_type.js: a quote that ends its sentence
//     ends the outer one; a triggered head's own words ("becomes level 3") are not the change's; the quoted characteristic-
//     defining P/T is the shape's size, the grant_ability effect beside it is part of the shape (form 'in_shape'))
//   Alexios, Deimos of Kosmos: "Alexios attacks each combat if able, can't be sacrificed, and can't attack its owner." filed once
//     per kind with the whole sentence (read/restriction.js selfListRead: each entry reads its own clause when every clause has
//     its kind); "that player gains control of Alexios, untaps it, and puts a +1/+1 counter on it" (read/untap.js: the untap of
//     the permanent itself beside the gain_control)
//   Aven Interrupter: "When this creature enters, exile target spell. It becomes plotted." (read/exile.js form 'spell' rd.plot,
//     effects.js -> Game#plot; read/keyword.js plotByExile: the plot keyword with no cost of its own is this); the plot was
//     silently dropped before (the spell was exiled for good)
//   Lim-Dûl's Vault: "As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order,
//     then look at the top five cards of your library. Then shuffle and put the last cards you looked at this way on top in any
//     order." (read/repeat_for_each.js 'pay_look', read/tuck.js 'looked_last': the tuck was misread as 'permanent' before)
// Rows: scripts/fixtures/parts/t190-cards.json.
//   Alexios, Deimos of Kosmos: "Alexios attacks each combat if able, can't be sacrificed, and can't attack its owner." filed once
//     per kind with the whole sentence (read/restriction.js selfListRead: each entry reads its own clause when every clause has
//     its kind); "that player gains control of Alexios, untaps it, and puts a +1/+1 counter on it" (read/untap.js: the untap of
//     the permanent itself beside the gain_control)
//   Aven Interrupter: "When this creature enters, exile target spell. It becomes plotted." (read/exile.js form 'spell' rd.plot,
//     effects.js -> Game#plot; read/keyword.js plotByExile: the plot keyword with no cost of its own is this); the plot was
//     silently dropped before (the spell was exiled for good)
//   Lim-Dûl's Vault: "As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order,
//     then look at the top five cards of your library. Then shuffle and put the last cards you looked at this way on top in any
//     order." (read/repeat_for_each.js 'pay_look', read/tuck.js 'looked_last': the tuck was misread as 'permanent' before)
// Rows: scripts/fixtures/parts/t190-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t190-cards.json').cards;
const L = require('./playtest-card-lock.js');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Hill Giant', 'Lightning Bolt', 'Divination', 'Craw Wurm', ...names])].map(n => Object.assign({}, row(n), { qty: Math.max(1, names.filter(x => x === n).length) }))
  .concat(BASICS.map(n => Object.assign({}, row(n), { qty: 8 }))) });
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : null; return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => (typeof x === 'function' ? x(c) : x === c))); },
    chooseTargetPlayer: (g, ctx, e) => { const v = pick({ what: 'target_player', text: String((e && e.text) || '') }, null); return typeof v === 'function' ? v(g) : null; },
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null,
  };
}
// lists: one card list per seat; opts.human: answers for the person's seat (seat 0); opts.active: the active seat
function pod(lists, opts) {
  opts = opts || {};
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: i === 0 && opts.human ? makeHumanPilot(stubD(opts.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[opts.active || 0];
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => h.you[z].find(x => x.def.name === name && x.zone !== (zone || 'battlefield'))).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); h.flush(); ob.sick = false; ob.tapped = false; return ob; };
  const top = (h, name) => { const ob = h.you.library.find(x => x.def.name === name) || put(h, name, 'library'); const i = h.you.library.indexOf(ob); h.you.library.splice(i, 1); h.you.library.unshift(ob); return ob; };
  return { t, g: t.games, settle, put, top, asked };
}
const gaps = (h, n) => [...(h.skips.get(n) || [])];
const partsOf = n => { const d = sim.loadDeck(deckOf([n])).unique.find(x => x.name === n); return [...L.partsOf(d)].filter(p => /^words:/.test(p)); };
function activate(t, g, o, re, aim) {
  const want = [].concat(aim || []);
  const one = (c, n) => { const w = want.filter(y => c.includes(y)); return w.length ? w.slice(0, n || w.length) : c.slice(0, 1); };
  g.pilot.chooseOwnTargets = g.pilot.chooseOwnTargets && g.pilot.isHuman ? g.pilot.chooseOwnTargets : (gg, c, n) => one(c, n);
  const rec = o.def.activated.find(r => re.test(r.a.text || ''));
  t.active = g;
  const info = rec && g.activatable(o, rec);
  if (info) g.activate(o, rec, info);
  return info;
}

const F_SUB = (h, o, s) => require('../engine2/sim/filter').hasSub(h, o, s);
// ── Druid Class ──
console.log('Druid Class: level 3 makes a land I control a haste creature whose P/T is the number of lands I control; still a land');
for (const seat of [0, 1, 2]) {
  const { t, g, settle, put } = pod([0, 1, 2].map(() => ['Druid Class']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  for (let i = 0; i < 6; i++) put(me, 'Forest'); for (let i = 0; i < 2; i++) { put(op, 'Island'); put(op2, 'Swamp'); }
  const dc = put(me, 'Druid Class');
  const a2 = activate(t, me, dc, /level 2/i); settle();
  for (const o of me.bf) o.tapped = false;
  const a3 = activate(t, me, dc, /level 3/i); settle();
  const made = me.bf.filter(o => o.def.name === 'Forest' && me.isCreature(o)), aim = made[0];
  const tg = `seat ${seat}`, ch = me.chars(aim);
  check(`${tg}: levels 2 and 3 activated; the Class is level 3`, !!a2 && !!a3 && dc.level === 3, [!!a2, !!a3, dc.level]);
  check(`${tg}: one Forest (the AI's target) is a 6/6 haste creature and still a Forest land`, made.length === 1 && ch.power === 6 && ch.toughness === 6 && me.hasKw(aim, 'haste') && aim.def.isLand && F_SUB(me, aim, 'forest'), [made.length, ch.power, ch.toughness, aim && aim.def.typeLine]);
  check(`${tg}: my other Forests and the opponents' lands are not creatures`, me.bf.filter(o => o.def.name === 'Forest' && o !== aim).every(o => !me.isCreature(o)) && [op, op2].every(x => x.bf.every(o => !x.isCreature(o))));
  put(me, 'Forest'); settle();
  check(`${tg}: a seventh land: it is 7/7 (counted as it applies)`, me.chars(aim).power === 7 && me.chars(aim).toughness === 7, [me.chars(aim).power]);
  put(op, 'Island'); settle();
  check(`${tg}: an opponent's land does not count`, me.chars(aim).power === 7);
  check(`${tg}: no gap`, !gaps(me, 'Druid Class').length, gaps(me, 'Druid Class'));
}
{
  console.log('Druid Class, person seat: I choose which land becomes the creature');
  const human = { };
  const { t, g, settle, put, asked } = pod([['Druid Class'], ['Druid Class'], ['Druid Class']], { human });
  const me = g[0];
  for (let i = 0; i < 5; i++) put(me, 'Forest');
  const dc = put(me, 'Druid Class');
  const want = me.bf.filter(o => o.def.name === 'Forest')[3];
  human.target = [want]; human.targets = [want];
  activate(t, me, dc, /level 2/i); settle();
  for (const o of me.bf) o.tapped = false;
  activate(t, me, dc, /level 3/i); settle();
  check('person seat: asked for the target; the chosen Forest is a 5/5 creature, the rest are not', asked.length >= 1 && me.isCreature(want) && me.chars(want).power === 5 && me.bf.filter(o => o.def.name === 'Forest' && o !== want).every(o => !me.isCreature(o)), [asked.map(q => q.what), me.isCreature(want)]);
  check('Druid Class: words parts all read', !partsOf('Druid Class').length, partsOf('Druid Class'));
}

// ── Alexios, Deimos of Kosmos ──
console.log("Alexios: each player's upkeep that player takes it, untaps it, +1/+1 counter, haste; must attack, never its owner; can't be sacrificed");
for (const seat of [0, 1, 2]) {
  const { g, settle, put } = pod([0, 1, 2].map(() => ['Alexios, Deimos of Kosmos']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat}`;
  const ax = put(me, 'Alexios, Deimos of Kosmos'); ax.tapped = true;
  const find = () => { for (const h of g) { const o = h.bf.find(x => x.def.name === 'Alexios, Deimos of Kosmos'); if (o) return { h, o }; } return {}; };
  op.emit('upkeep'); settle();
  let f = find();
  check(`${tg}: op's upkeep: op controls it, untapped, one +1/+1 counter, haste`, f.h === op && !f.o.tapped && (f.o.counters || {})['+1/+1'] === 1 && op.hasKw(f.o, 'haste'), [f.h && f.h.seat, f.o && f.o.tapped, f.o && f.o.counters]);
  const opp = (h, y) => h.opps.find(p => p.game === y);
  check(`${tg}: under op it must attack, may attack op2, never me (its owner)`, op.mustAttackNow(f.o) && op.mayAttackAt(f.o, opp(op, op2)) && !op.mayAttackAt(f.o, opp(op, me)));
  check(`${tg}: op can't sacrifice it (Game#sacProtected)`, op.sacProtected(f.o) === true);
  f.o.tapped = true; op2.emit('upkeep'); settle(); f = find();
  check(`${tg}: op2's upkeep: op2 controls it, untapped, two counters; may attack op, not me`, f.h === op2 && !f.o.tapped && (f.o.counters || {})['+1/+1'] === 2 && op2.mayAttackAt(f.o, opp(op2, op)) && !op2.mayAttackAt(f.o, opp(op2, me)), [f.h && f.h.seat, f.o && f.o.counters]);
  me.emit('upkeep'); settle(); f = find();
  check(`${tg}: my upkeep: back to me with three counters; I may attack both opponents`, f.h === me && (f.o.counters || {})['+1/+1'] === 3 && me.mayAttackAt(f.o, opp(me, op)) && me.mayAttackAt(f.o, opp(me, op2)) && me.mustAttackNow(f.o), [f.h && f.h.seat, f.o && f.o.counters]);
  check(`${tg}: I can't sacrifice it either`, me.sacProtected(f.o) === true);
  check(`${tg}: no gap`, g.every(h => !gaps(h, 'Alexios, Deimos of Kosmos').length), g.map(h => gaps(h, 'Alexios, Deimos of Kosmos')));
}
check('Alexios: words parts all read', !partsOf('Alexios, Deimos of Kosmos').length, partsOf('Alexios, Deimos of Kosmos'));

// ── Aven Interrupter ──
console.log("Aven Interrupter: enters, exiles op's spell; it becomes plotted: op casts it free as a sorcery on a later turn, paying Aven's {2} exile tax");
for (const seat of [0, 1, 2]) for (const lands of [2, 1]) {
  const { t, g, settle, put } = pod([0, 1, 2].map(() => ['Aven Interrupter', 'Divination']), { active: (seat + 1) % 3 });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat}, op has ${lands} Island(s)`;
  for (let i = 0; i < 3; i++) put(op, 'Island'); for (let i = 0; i < 4; i++) put(me, 'Plains');
  const av = put(me, 'Aven Interrupter', 'hand'), dv = put(op, 'Divination', 'hand');
  // op's Divination on the stack (staged after every put: a put flushes), then I flash in Aven Interrupter above it
  op.move(dv, 'stack'); t.stack.push({ kind: 'spell', g: op, obj: dv, label: 'Divination', ctx: {}, resolve: () => { op.move(dv, 'graveyard'); op.draw(2); } });
  const ac = me.castable(av, 'hand');
  check(`${tg}: Divination on the stack; Aven Interrupter castable at flash speed`, dv.zone === 'stack' && !!ac);
  if (ac) me.cast(av, ac); settle();
  check(`${tg}: Divination exiled (op's exile), plotted, not resolved`, dv.zone === 'exile' && op.you.exile.includes(dv) && !!dv.plotted && op.you.hand.length === 0, [dv.zone, !!dv.plotted, op.you.hand.length]);
  check(`${tg}: op can't cast it the same turn`, !op.castable(dv, 'plot'));
  // op's next turn, main phase; op keeps only `lands` untapped Islands
  for (const x of g) { x.turn = 2; x.turnSeq = 2; x.turnKey = 'y2'; x.phase = 'main1'; } if (t.table) t.table.turnN = (t.table.turnN || 0) + 1;
  t.active = op; t.turnN = (t.turnN || 0) + 1;
  op.bf.filter(o => o.def.name === 'Island').forEach((o, i) => { o.tapped = i >= lands; });
  const c = op.castable(dv, 'plot');
  if (lands === 2) {
    check(`${tg}: next turn: castable from exile for {2} (the tax), not its {2}{U}`, !!c, c && c.cost);
    if (c) { op.cast(dv, c); settle(); }
    check(`${tg}: it resolved: op drew two, both Islands tapped`, dv.zone === 'graveyard' && op.you.hand.length === 2 && op.bf.filter(o => o.def.name === 'Island').slice(0, 2).every(o => o.tapped), [dv.zone, op.you.hand.length]);
  } else check(`${tg}: with one Island the {2} tax can't be paid`, !c);
  check(`${tg}: me and op2 can't cast op's plotted card`, !me.castable(dv, 'plot') && !op2.castable(dv, 'plot'));
  check(`${tg}: no gap`, !gaps(me, 'Aven Interrupter').length, gaps(me, 'Aven Interrupter'));
}
check('Aven Interrupter: words parts all read', !partsOf('Aven Interrupter').length, partsOf('Aven Interrupter'));

// ── Lim-Dûl's Vault ──
console.log("Lim-Dûl's Vault: five lands seen, pay 1 life, next five (a castable Hill Giant): keep them; shuffle, those five on top");
const vaultSetup = (g, put, top, me) => {
  for (let i = 0; i < 3; i++) put(me, 'Swamp'); put(me, 'Island');
  const second = ['Hill Giant', 'Divination', 'Raging Goblin', 'Craw Wurm', 'Lightning Bolt'].map(n => top(me, n)).reverse();   // (top() puts each on top: the five end in this order, under the lands)
  const first = []; for (let i = 0; i < 5; i++) { const f = me.you.library.find(o => o.def.name === 'Forest' && !first.includes(o)); me.you.library.splice(me.you.library.indexOf(f), 1); me.you.library.unshift(f); first.push(f); }
  return { first, second };
};
for (const seat of [0, 1, 2]) {
  const { g, settle, put, top } = pod([0, 1, 2].map(() => ["Lim-Dûl's Vault"]), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat}`;
  const v = put(me, "Lim-Dûl's Vault", 'hand');
  const { first, second } = vaultSetup(g, put, top, me);
  const life0 = me.you.life, ol = [op, op2].map(x => [x.you.life, x.you.library.slice(0, 5)]), n0 = me.you.library.length;
  me.cast(v, me.castable(v, 'hand')); settle();
  const top5 = me.you.library.slice(0, 5);
  check(`${tg}: paid 1 life once (the first five were all lands, the second has a castable Hill Giant)`, me.you.life === life0 - 1, me.you.life - life0);
  check(`${tg}: the second five are on top; no Forest of the first five among them; library size kept`, second.every(o => top5.includes(o)) && !first.some(o => top5.includes(o)) && me.you.library.length === n0, top5.map(o => o.def.name));
  check(`${tg}: the opponents' life and libraries untouched`, [op, op2].every((x, i) => x.you.life === ol[i][0] && x.you.library.slice(0, 5).every((o, j) => o === ol[i][1][j])));
  check(`${tg}: no gap`, !gaps(me, "Lim-Dûl's Vault").length, gaps(me, "Lim-Dûl's Vault"));
}
for (const yes of [0, 2]) {
  console.log(`Lim-Dûl's Vault, person seat: I pay ${yes} time(s)`);
  let k = 0; const human = { get may() { return k++ < yes; } };
  const { g, settle, put, top, asked } = pod([["Lim-Dûl's Vault"], ["Lim-Dûl's Vault"], ["Lim-Dûl's Vault"]], { human });
  const me = g[0];
  const v = put(me, "Lim-Dûl's Vault", 'hand');
  const { first, second } = vaultSetup(g, put, top, me);
  const life0 = me.you.life;
  me.cast(v, me.castable(v, 'hand')); settle();
  const top5 = me.you.library.slice(0, 5), mays = asked.filter(q => q.what === 'may').length;
  const kept = yes === 0 ? first : null;
  check(`person seat, ${yes} time(s): asked ${yes + 1} time(s), paid ${yes} life; ${yes === 0 ? 'the first five Forests stay on top' : 'the third five on top (neither the Forests nor the second five)'}`,
    mays === yes + 1 && me.you.life === life0 - yes && (kept ? kept.every(o => top5.includes(o)) : !first.some(o => top5.includes(o)) && !second.some(o => top5.includes(o))), [mays, life0 - me.you.life, top5.map(o => o.def.name)]);
}
check("Lim-Dûl's Vault: words parts all read", !partsOf("Lim-Dûl's Vault").length, partsOf("Lim-Dûl's Vault"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
