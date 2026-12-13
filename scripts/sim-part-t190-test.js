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
//   Emrakul, the World Anew: "protection from spells and from permanents that were cast this turn" (read/keyword.js protKnown,
//     table.js protHits: a spell on the stack; a permanent that entered from the stack this turn)
//   Mount Doom: "{5}{B}{R}, {T}, Sacrifice Mount Doom and a legendary artifact: Choose up to two creatures, then destroy the rest.
//     Activate only as a sorcery." (read/activated.js: the sacrifice of itself and another permanent filed in the words;
//     read/destroy.js 'rest' with ", then destroy the rest")
//   Abundance: "If you would draw a card, you may instead choose land or nonland and reveal cards from the top of your library until
//     you reveal a card of the chosen kind. Put that card into your hand and put all other cards revealed this way on the bottom of
//     your library in any order." (read/replacement.js kind 'draw_kind'; Game#draw asks pilot.chooseDrawKind: person 'draw_kind')
//   Eladamri, Korvecdal: "{G}, {T}, Tap two untapped creatures you control: Reveal a card from your hand or the top card of your
//     library. If you reveal a creature card this way, put it onto the battlefield. Activate only during your turn." (read/modal.js
//     'reveal_hand_or_top' claims the two reveal modes and the branch; pilot/person chooseRevealHandTop)
//   Drana and Linvala: "Drana and Linvala has all activated abilities of all creatures your opponents control. You may spend mana as
//     though it were mana of any color to activate those abilities." (read/grant_ability.js inheritOf whose 'opp', Game#inheritFrom;
//     read/spend_any.js scope 'inherited': only the inherited abilities, on that permanent)
//   Hazel's Brewmaster: "Foods you control have all activated abilities of all creature cards exiled with this creature." (read/
//     grant_ability.js inheritOf holders.sub; Game#inheritSources; read/keyword.js: the food keyword's sentence is that grant)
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
//   Emrakul, the World Anew: "protection from spells and from permanents that were cast this turn" (read/keyword.js protKnown,
//     table.js protHits: a spell on the stack; a permanent that entered from the stack this turn)
//   Mount Doom: "{5}{B}{R}, {T}, Sacrifice Mount Doom and a legendary artifact: Choose up to two creatures, then destroy the rest.
//     Activate only as a sorcery." (read/activated.js: the sacrifice of itself and another permanent filed in the words;
//     read/destroy.js 'rest' with ", then destroy the rest")
//   Abundance: "If you would draw a card, you may instead choose land or nonland and reveal cards from the top of your library until
//     you reveal a card of the chosen kind. Put that card into your hand and put all other cards revealed this way on the bottom of
//     your library in any order." (read/replacement.js kind 'draw_kind'; Game#draw asks pilot.chooseDrawKind: person 'draw_kind')
//   Eladamri, Korvecdal: "{G}, {T}, Tap two untapped creatures you control: Reveal a card from your hand or the top card of your
//     library. If you reveal a creature card this way, put it onto the battlefield. Activate only during your turn." (read/modal.js
//     'reveal_hand_or_top' claims the two reveal modes and the branch; pilot/person chooseRevealHandTop)
//   Drana and Linvala: "Drana and Linvala has all activated abilities of all creatures your opponents control. You may spend mana as
//     though it were mana of any color to activate those abilities." (read/grant_ability.js inheritOf whose 'opp', Game#inheritFrom;
//     read/spend_any.js scope 'inherited': only the inherited abilities, on that permanent)
//   Hazel's Brewmaster: "Foods you control have all activated abilities of all creature cards exiled with this creature." (read/
//     grant_ability.js inheritOf holders.sub; Game#inheritSources; read/keyword.js: the food keyword's sentence is that grant)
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

// ── Emrakul, the World Anew ──
console.log('Emrakul, the World Anew: protection from spells and from permanents cast this turn (targets, damage, blocks: the same protectedFrom)');
for (const seat of [0, 1, 2]) {
  const { t, g, settle, put } = pod([0, 1, 2].map(() => ['Emrakul, the World Anew', 'Hill Giant', 'Lightning Bolt']), { active: (seat + 1) % 3 });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat}`;
  const TB = require('../engine2/sim/table');
  const em = put(me, 'Emrakul, the World Anew');
  const old = put(op2, 'Hill Giant');                       // on the battlefield from before (put, not cast)
  for (let i = 0; i < 5; i++) put(op, 'Mountain');
  const hg = put(op, 'Hill Giant', 'hand'), bolt = put(op, 'Lightning Bolt', 'hand');
  op.cast(hg, op.castable(hg, 'hand')); settle();
  check(`${tg}: op's Hill Giant was cast this turn and is on the battlefield`, hg.zone === 'battlefield' && hg.wasCast);
  check(`${tg}: damage from the cast-this-turn Hill Giant is prevented, from op2's is not`, TB.protectedFrom(me, em, hg) && !TB.protectedFrom(me, em, old));
  op.move(bolt, 'stack');
  check(`${tg}: a spell (Lightning Bolt on the stack) can't target or damage it; the same card in hand is no spell`, TB.protectedFrom(me, em, bolt));
  op.move(bolt, 'hand');
  check(`${tg}: the card in hand is not a spell`, !TB.protectedFrom(me, em, bolt));
  check(`${tg}: Emrakul's own controller's creatures are not protected (op's Giant blocking my other creature is fine)`, !TB.protectedFrom(me, put(me, 'Hill Giant'), hg));
  t.active = op2; for (const x of g) { x.turn = 2; x.turnSeq = 2; x.turnKey = 'y2'; }
  check(`${tg}: on the next turn the Hill Giant was not cast "this turn": its damage is no longer prevented`, !TB.protectedFrom(me, em, hg), [hg.enteredTid, t.turnId()]);
  check(`${tg}: no gap`, !gaps(me, 'Emrakul, the World Anew').length, gaps(me, 'Emrakul, the World Anew'));
}
check('Emrakul, the World Anew: words parts all read', !partsOf('Emrakul, the World Anew').length, partsOf('Emrakul, the World Anew'));

// ── Mount Doom ──
console.log('Mount Doom: sacrifice it and a legendary artifact (Mox Amber; Sol Ring is not legendary): keep up to two creatures, destroy every other');
const doomSetup = (g, put, me, op, op2) => {
  for (let i = 0; i < 4; i++) put(me, 'Swamp'); for (let i = 0; i < 3; i++) put(me, 'Mountain');
  const md = put(me, 'Mount Doom'), sr = put(me, 'Sol Ring');
  const mine = [put(me, 'Hill Giant'), put(me, 'Grizzly Bears')], theirs = [put(op, 'Craw Wurm'), put(op2, 'Raging Goblin'), put(op2, 'Hill Giant')];
  return { md, sr, mine, theirs };
};
for (const seat of [0, 1, 2]) {
  const { t, g, settle, put } = pod([0, 1, 2].map(() => ['Mount Doom', 'Mox Amber', 'Sol Ring', 'Hill Giant', 'Craw Wurm', 'Raging Goblin']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat}`;
  const { md, sr, mine, theirs } = doomSetup(g, put, me, op, op2);
  const rec = md.def.activated.find(r => /destroy the rest/i.test(r.a.text || ''));
  check(`${tg}: with only Sol Ring (not legendary) it can't be activated`, !me.activatable(md, rec));
  const mox = put(me, 'Mox Amber');
  for (const o of me.bf) o.tapped = false;
  t.active = op; check(`${tg}: not on another player's turn (sorcery speed)`, !me.activatable(md, rec)); t.active = me;
  const info = me.activatable(md, rec);
  check(`${tg}: in my main phase with Mox Amber: activatable`, !!info);
  if (info) { me.activate(md, rec, info); settle(); }
  const alive = [...mine, ...theirs].filter(o => o.zone === 'battlefield');
  check(`${tg}: Mount Doom and Mox Amber sacrificed, Sol Ring kept`, md.zone === 'graveyard' && mox.zone === 'graveyard' && sr.zone === 'battlefield', [md.zone, mox.zone, sr.zone]);
  check(`${tg}: exactly two creatures kept (the AI keeps its own two), every other creature destroyed, at every seat`, alive.length === 2 && mine.every(o => alive.includes(o)) && theirs.every(o => o.zone === 'graveyard'), alive.map(o => o.def.name));
  check(`${tg}: no gap`, !gaps(me, 'Mount Doom').length, gaps(me, 'Mount Doom'));
}
{
  console.log("Mount Doom, person seat: I keep op's Craw Wurm and my Grizzly Bears");
  const human = {};
  const { g, settle, put, asked } = pod([0, 1, 2].map(() => ['Mount Doom', 'Mox Amber', 'Sol Ring', 'Hill Giant', 'Craw Wurm', 'Raging Goblin']), { human });
  const [me, op, op2] = g;
  const { md, mine, theirs } = doomSetup(g, put, me, op, op2); put(me, 'Mox Amber');
  human.keep = [theirs[0], mine[1]];
  const rec = md.def.activated.find(r => /destroy the rest/i.test(r.a.text || ''));
  const info = me.activatable(md, rec); if (info) { me.activate(md, rec, info); settle(); }
  const q = asked.find(x => x.what === 'keep');
  check('person seat: asked to keep up to two among all five creatures; Craw Wurm and Grizzly Bears live, the other three die', !!q && q.cands.length === 5 && q.max === 2 && q.min === 0 && theirs[0].zone === 'battlefield' && mine[1].zone === 'battlefield' && [mine[0], theirs[1], theirs[2]].every(o => o.zone === 'graveyard'), [q && q.cands.length, [...mine, ...theirs].map(o => o.zone)]);
}
check('Mount Doom: words parts all read', !partsOf('Mount Doom').length, partsOf('Mount Doom'));

// ── Abundance ──
console.log('Abundance: my draw becomes "reveal until a nonland" (the AI, with lands enough); the lands revealed go to the bottom; the opponents draw normally');
const stackLib = (h, names) => { const out = []; for (const n of names.slice().reverse()) { const o = h.you.library.find(x => x.def.name === n && !out.includes(x)); h.you.library.splice(h.you.library.indexOf(o), 1); h.you.library.unshift(o); out.unshift(o); } return out; };
for (const seat of [0, 1, 2]) {
  const { g, settle, put } = pod([0, 1, 2].map(() => ['Abundance', 'Hill Giant']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat}`;
  put(me, 'Abundance'); for (let i = 0; i < 5; i++) put(me, 'Swamp');
  const [f1, f2, hg] = stackLib(me, ['Forest', 'Forest', 'Hill Giant']);
  const n0 = me.you.library.length;
  me.draw(1); settle();
  check(`${tg}: Hill Giant to my hand (not the top Forest); the two Forests on the bottom; library one smaller`, me.you.hand.includes(hg) && !me.you.hand.includes(f1) && me.you.library.slice(-2).every(o => o === f1 || o === f2) && me.you.library.length === n0 - 1, [me.you.hand.map(o => o.def.name), me.you.library.slice(-2).map(o => o.def.name)]);
  const [ot] = stackLib(op, ['Forest']); op.draw(1); settle();
  check(`${tg}: op (no Abundance) draws its top Forest normally`, op.you.hand.includes(ot));
  check(`${tg}: no gap`, !gaps(me, 'Abundance').length, gaps(me, 'Abundance'));
}
for (const pickW of ['Land', 'Nonland', 'Draw the card']) {
  console.log(`Abundance, person seat: ${pickW}`);
  const { g, put, asked } = pod([['Abundance', 'Hill Giant'], ['Abundance'], ['Abundance']], { human: { draw_kind: pickW } });
  const me = g[0];
  put(me, 'Abundance');
  const [hg, f1] = stackLib(me, ['Hill Giant', 'Forest']);
  me.draw(1);
  const want = pickW === 'Land' ? f1 : hg;
  check(`person seat, ${pickW}: asked once; ${want.def.name} in hand${pickW === 'Land' ? ', Hill Giant to the bottom' : ', Forest still on top'}`, asked.filter(q => q.what === 'draw_kind').length === 1 && me.you.hand.length === 1 && me.you.hand[0] === want && (pickW === 'Land' ? me.you.library[me.you.library.length - 1] === hg : me.you.library[0] === f1), [me.you.hand.map(o => o.def.name)]);
}
check('Abundance: words parts all read', !partsOf('Abundance').length, partsOf('Abundance'));

// ── Eladamri, Korvecdal ──
console.log('Eladamri: reveal a creature from hand or the top card; a creature goes onto the battlefield; only during my turn');
for (const seat of [0, 1, 2]) for (const how of ['hand Craw Wurm', 'top Hill Giant', 'top Forest']) {
  const { t, g, settle, put } = pod([0, 1, 2].map(() => ['Eladamri, Korvecdal', 'Hill Giant', 'Craw Wurm', 'Raging Goblin']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat} (${how})`;
  const el = put(me, 'Eladamri, Korvecdal'); put(me, 'Forest'); const helpers = [put(me, 'Grizzly Bears'), put(me, 'Raging Goblin')];
  for (const o of me.bf) { o.tapped = false; o.sick = false; }
  const cw = how === 'hand Craw Wurm' ? put(me, 'Craw Wurm', 'hand') : null;
  const [tp] = stackLib(me, [how === 'top Forest' ? 'Forest' : 'Hill Giant']);
  const rec = el.def.activated.find(r => /reveal a card/i.test(r.a.text || ''));
  t.active = op; check(`${tg}: not on op's turn`, !me.activatable(el, rec)); t.active = me;
  const info = me.activatable(el, rec);
  check(`${tg}: activatable on my turn`, !!info);
  const opBf = [op, op2].map(x => x.bf.length);
  if (info) { me.activate(el, rec, info); settle(); }
  const want = how === 'hand Craw Wurm' ? cw : how === 'top Hill Giant' ? tp : null;
  check(`${tg}: ${want ? want.def.name + ' onto my battlefield' : 'the Forest revealed, stays on top'}; Eladamri and both helpers tapped`, (want ? want.zone === 'battlefield' && me.bf.includes(want) : tp.zone === 'library' && me.you.library[0] === tp) && el.tapped && helpers.every(o => o.tapped), [tp.zone, cw && cw.zone]);
  check(`${tg}: the opponents' battlefields unchanged`, [op, op2].every((x, i) => x.bf.length === opBf[i]));
  check(`${tg}: no gap`, !gaps(me, 'Eladamri, Korvecdal').length, gaps(me, 'Eladamri, Korvecdal'));
}
for (const pickHand of [true, false]) {
  console.log(`Eladamri, person seat: ${pickHand ? 'I reveal Hill Giant from my hand (not Craw Wurm)' : 'I reveal the top card (a Raging Goblin)'}`);
  const human = {};
  const { g, settle, put, asked } = pod([['Eladamri, Korvecdal', 'Hill Giant', 'Hill Giant', 'Craw Wurm', 'Raging Goblin'], ['Eladamri, Korvecdal'], ['Eladamri, Korvecdal']], { human });
  const me = g[0];
  const el = put(me, 'Eladamri, Korvecdal'); put(me, 'Forest'); put(me, 'Grizzly Bears'); put(me, 'Hill Giant');
  for (const o of me.bf) { o.tapped = false; o.sick = false; }
  const hg = me.you.library.find(o => o.def.name === 'Hill Giant'); me.move(hg, 'hand'); const cw = put(me, 'Craw Wurm', 'hand');
  const [rg] = stackLib(me, ['Raging Goblin']);
  human.reveal_hand_top = pickHand ? [hg] : [];
  const rec = el.def.activated.find(r => /reveal a card/i.test(r.a.text || ''));
  const info = me.activatable(el, rec); if (info) { me.activate(el, rec, info); settle(); }
  const q = asked.find(x => x.what === 'reveal_hand_top');
  check(`person seat: asked among my hand; ${pickHand ? 'Hill Giant onto the battlefield, Craw Wurm still in hand' : 'the top Raging Goblin onto the battlefield, both hand cards kept'}`, !!q && q.cands.includes(cw) && (pickHand ? hg.zone === 'battlefield' && cw.zone === 'hand' && rg.zone === 'library' : rg.zone === 'battlefield' && hg.zone === 'hand' && cw.zone === 'hand'), [!!q, hg.zone, cw.zone, rg.zone]);
}
check('Eladamri, Korvecdal: words parts all read', !partsOf('Eladamri, Korvecdal').length, partsOf('Eladamri, Korvecdal'));

// ── Drana and Linvala ──
console.log("Drana and Linvala: has every opponent's creatures' activated abilities (any colour of mana pays them); theirs can't be activated; not my own creatures'");
for (const seat of [0, 1, 2]) {
  const { t, g, settle, put } = pod([0, 1, 2].map(() => ['Drana and Linvala', 'Prodigal Sorcerer', 'Shivan Dragon']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat}`;
  const dl = put(me, 'Drana and Linvala'); for (let i = 0; i < 3; i++) put(me, 'Plains');
  const mySorc = put(me, 'Prodigal Sorcerer'); const sd = put(op, 'Shivan Dragon'); for (let i = 0; i < 2; i++) put(op, 'Mountain'); const ps = put(op2, 'Prodigal Sorcerer');
  for (const h of g) for (const o of h.bf) { o.tapped = false; o.sick = false; }
  const recs = me.grantedAbilities(dl), from = recs.map(r => r.from);
  check(`${tg}: Drana and Linvala has Shivan Dragon's and op2's Prodigal Sorcerer's abilities (each once: not my own Sorcerer's)`, from.filter(x => x === 'Shivan Dragon').length === 1 && from.filter(x => x === 'Prodigal Sorcerer').length === 1, from);
  const pump = recs.find(r => r.from === 'Shivan Dragon'), info = pump && me.activatable(dl, pump);
  check(`${tg}: the {R} pump is payable with Plains (any colour for those abilities)`, !!info);
  const p0 = me.chars(dl).power;
  if (info) { me.activate(dl, pump, info); settle(); }
  check(`${tg}: Drana and Linvala gets +1/+0 (not the Dragon)`, me.chars(dl).power === p0 + 1 && op.chars(sd).power === 5, [me.chars(dl).power - p0, op.chars(sd).power]);
  const own = mySorc.def.activated.find(r => /damage/i.test(r.a.text || '')), mine = me.activatable(mySorc, own);
  check(`${tg}: my own Prodigal Sorcerer still works`, !!mine);
  const theirs = sd.def.activated[0]; t.active = op;
  check(`${tg}: op can't activate Shivan Dragon's own ability`, !op.activatable(sd, theirs)); t.active = me;
  check(`${tg}: no gap`, !gaps(me, 'Drana and Linvala').length, gaps(me, 'Drana and Linvala'));
}
check('Drana and Linvala: words parts all read', !partsOf('Drana and Linvala').length, partsOf('Drana and Linvala'));

// ── Hazel's Brewmaster ──
console.log("Hazel's Brewmaster: enters, exiles op's Prodigal Sorcerer from op's graveyard, makes a Food; my Foods can ping, op's Food can't");
for (const seat of [0, 1, 2]) {
  const { g, settle, put } = pod([0, 1, 2].map(() => ["Hazel's Brewmaster", 'Prodigal Sorcerer']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3], tg = `seat ${seat}`;
  const ps = put(op, 'Prodigal Sorcerer', 'graveyard');
  const hz = put(me, "Hazel's Brewmaster"); settle();
  const foods = me.bf.filter(o => o.isToken && /Food/.test(o.def.name));
  check(`${tg}: op's Prodigal Sorcerer exiled with the Brewmaster; one Food made`, ps.zone === 'exile' && ps.exiledWith === hz && foods.length === 1, [ps.zone, foods.length]);
  const f = foods[0], ping = f && me.grantedAbilities(f).find(r => r.from === 'Prodigal Sorcerer');
  check(`${tg}: my Food has the Sorcerer's ping; the Brewmaster itself does not`, !!ping && !me.grantedAbilities(hz).some(r => r.from === 'Prodigal Sorcerer'));
  const opFood = op.bf.find(o => o.isToken && /Food/.test(o.def.name));
  check(`${tg}: no Food of op's has it`, !opFood || !op.grantedAbilities(opFood).some(r => r.from === 'Prodigal Sorcerer'));
  const info = ping && me.activatable(f, ping);
  const lives = [op, op2].map(x => x.you.life);
  if (info) { me.activate(f, ping, info); settle(); }
  check(`${tg}: the Food taps and deals 1 damage (an opponent loses 1)`, !!info && f.tapped && [op, op2].reduce((k, x, i) => k + (lives[i] - x.you.life), 0) === 1, [!!info, f && f.tapped, [op, op2].map((x, i) => lives[i] - x.you.life)]);
  check(`${tg}: no gap`, !gaps(me, "Hazel's Brewmaster").length, gaps(me, "Hazel's Brewmaster"));
}
check("Hazel's Brewmaster: words parts all read", !partsOf("Hazel's Brewmaster").length, partsOf("Hazel's Brewmaster"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
