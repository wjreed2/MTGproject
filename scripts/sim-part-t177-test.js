#!/usr/bin/env node
'use strict';
// T177: unverified top-2500 cards with a mechanism of their own (continuing T176), at three seats (me, op, op2) and the
// person's seat where a choice is asked:
//   Tibalt's Trickery: "Counter target spell. Choose 1, 2, or 3 at random. Its controller mills that many cards, then exiles
//     cards from the top of their library until they exile a nonland card with a different name than that spell. They may
//     cast that card without paying its mana cost. Then they put the exiled cards on the bottom of their library in a random
//     order." (filter.js quantity0 "choose 1, 2, or 3 at random"; read/reveal.js form 'exile_until', the cast and the bottom
//     claimed; effects.js exileUntilTheirs: the countered spell's controller casts, the person is asked 'may_cast')
//   Aminatou's Augury: "Exile the top eight cards of your library. You may put a land card from among them onto the
//     battlefield. Until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled
//     cards without paying its mana cost." (read/play_from_zone.js 'among' rd.one; read/repeat_for_each.js form 'type_slots';
//     Game#cast spends one type per spell: a card of two types (an artifact creature) uses up ONE of them, its caster's
//     choice, pilot.chooseSlotType, the person is asked 'slot_type')
//   Yuriko, the Tiger's Shadow: commander ninjutsu {U}{B} from the command zone or the hand (read/play_from_zone.js 'by'
//     ninjutsu reads "or the command zone"; Game#ninjutsuOptions offers the commander; no commander tax: 903.8 counts casts)
//     and "Whenever a Ninja you control deals combat damage to a player, reveal the top card of your library and put that card
//     into your hand. Each opponent loses life equal to that card's mana value."
//   One with the Multiverse / Zaffai and the Tempests: "Once during each of your turns, you may cast a spell from your hand or
//     the top of your library [an instant or sorcery spell from your hand] without paying its mana cost." (read/play_from_zone.js
//     onceFree: cast_from zone 'hand_top' / 'hand', once, free; the data's two modes for One with the Multiverse read by
//     read/modal.js as that permission; Game#castFromOptions; the person gets it from live/legal.js as a 'free' cast)
// Rows: scripts/fixtures/parts/t177-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t177-cards.json').cards;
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


for (const n of ["Tibalt's Trickery", "Aminatou's Augury", "Yuriko, the Tiger's Shadow", 'One with the Multiverse', 'Zaffai and the Tempests']) check(`${n}: every wording read`, !partsOf(n).length, partsOf(n));

// ── Tibalt's Trickery ──
console.log("Tibalt's Trickery: the countered spell's controller mills 1-3 at random, exiles to a nonland card of another name, may cast it free; the rest to the bottom");
const trick = (t, me, put, item) => { const o = put(me, "Tibalt's Trickery", 'hand'); t.stack.push(item); me.you.pool.length = 0; for (let i = 0; i < 4; i++) me.you.pool.push('WUBRG'); const was = t.active; t.active = me; const info = me.castable(o, 'hand'); if (info) me.cast(o, info, { aim: item }); me.you.pool.length = 0; t.active = was; return info; };
const stackOf = (t, h, put, name) => { const sp = put(h, name, 'hand'); h.move(sp, 'stack'); const item = { kind: 'spell', g: h, obj: sp, label: name, ctx: {}, resolve: () => { h.move(sp, sp.def.isPermanent ? 'battlefield' : 'graveyard'); } }; return { sp, item }; };   // (pushed by trick, after every put: a put flushes)
const seen = new Set();
for (const seat of [0, 1, 2]) for (const rs of [1, 2, 3]) {
  // op's Divination countered; op's library: five lands, then Hill Giant: k lands milled, the other 5-k exiled with Hill
  // Giant, which op casts (the AI does); those lands go to the bottom of op's library
  const { g, t, settle, put, top } = pod([["Tibalt's Trickery"], ["Tibalt's Trickery"], ["Tibalt's Trickery"]], { active: (seat + 1) % 3 });
  for (const x of t.games) x.rng = sim.mulberry32(rs * 7 + seat);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const { sp, item } = stackOf(t, op, put, 'Divination');
  const giant = top(op, 'Hill Giant'); const lands = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].map(n => top(op, n));
  const myTop = me.you.library[0], o2Top = op2.you.library[0], o2n = op2.you.library.length, myGy = me.you.graveyard.length;
  const info = trick(t, me, put, item); settle();
  const milled = lands.filter(o => o.zone === 'graveyard'), bottom = op.you.library.slice(-(5 - milled.length));
  seen.add(milled.length);
  check(`seat ${seat} rng ${rs}: Tibalt's Trickery cast at op's Divination; Divination countered into op's graveyard`, !!info && sp.zone === 'graveyard' && op.you.graveyard.includes(sp), [!!info, sp.zone]);
  check(`seat ${seat} rng ${rs}: op milled 1, 2 or 3 of its top cards (the first ones), the other lands exiled and put on op's library bottom`, milled.length >= 1 && milled.length <= 3 && lands.slice(-milled.length).every(o => milled.includes(o)) && lands.filter(o => !milled.includes(o)).every(o => o.zone === 'library' && bottom.includes(o)), { milled: milled.map(o => o.def.name), zones: lands.map(o => o.zone) });
  check(`seat ${seat} rng ${rs}: Hill Giant cast free by op (op's battlefield, op controls it); me and op2 untouched`, giant.zone === 'battlefield' && op.bf.includes(giant) && !me.bf.includes(giant) && me.you.library[0] === myTop && op2.you.library[0] === o2Top && op2.you.library.length === o2n && me.you.graveyard.length === myGy + 1 && !op2.you.graveyard.length, { giant: giant.zone, mine: me.bf.includes(giant) });
  check(`seat ${seat} rng ${rs}: no gap`, !gaps(me, "Tibalt's Trickery").length && !gaps(op, "Tibalt's Trickery").length, gaps(me, "Tibalt's Trickery"));
}
check("Tibalt's Trickery: the random count is not fixed (more than one of 1, 2, 3 seen over nine games)", seen.size >= 2, [...seen]);
{ // a different name: op's Hill Giant countered; the second Hill Giant on op's library is passed over, Craw Wurm is the card
  const { g, t, settle, put, top } = pod([["Tibalt's Trickery"], ['Hill Giant', 'Hill Giant'], []], { active: 1 });
  const me = g[0], op = g[1];
  const { sp, item } = stackOf(t, op, put, 'Hill Giant');
  const wurm = top(op, 'Craw Wurm'), g2 = top(op, 'Hill Giant'); const lands = ['Swamp', 'Mountain', 'Forest'].map(n => top(op, n));
  trick(t, me, put, item); settle();
  check("same name passed over: the second Hill Giant is exiled and goes to op's library bottom, Craw Wurm is cast by op", sp.zone === 'graveyard' && g2.zone === 'library' && op.you.library.slice(-4).includes(g2) && wurm.zone === 'battlefield' && op.bf.includes(wurm), { sp: sp.zone, g2: g2.zone, wurm: wurm.zone });
  check('…no gap', !gaps(me, "Tibalt's Trickery").length, gaps(me, "Tibalt's Trickery"));
}
{ // online 24 Dec: the countered spell is a copy (Kalamax's copy of Hunting Pack): its name is still the one passed over
  const { g, t, settle, put, top } = pod([["Tibalt's Trickery"], ['Hill Giant', 'Hill Giant'], []], { active: 1 });
  const me = g[0], op = g[1];
  const { item } = stackOf(t, op, put, 'Hill Giant'); item.copy = true;
  const wurm = top(op, 'Craw Wurm'), g2 = top(op, 'Hill Giant'); ['Swamp', 'Mountain', 'Forest'].map(n => top(op, n));
  trick(t, me, put, item); settle();
  check("a copy countered: the Hill Giant on op's library is passed over, Craw Wurm is cast by op", g2.zone === 'library' && wurm.zone === 'battlefield' && op.bf.includes(wurm), { g2: g2.zone, wurm: wurm.zone });
  check('…no gap', !gaps(me, "Tibalt's Trickery").length, gaps(me, "Tibalt's Trickery"));
}
for (const yes of [true, false]) { // the person's spell is countered: the person is asked whether to cast the card found
  const { g, t, settle, put, top, asked } = pod([['Divination'], ["Tibalt's Trickery"], []], { active: 0, human: { may_cast: yes } });
  const me = g[0], op = g[1];
  const { sp, item } = stackOf(t, me, put, 'Divination');
  const giant = top(me, 'Hill Giant'); ['Swamp', 'Mountain', 'Forest', 'Island'].forEach(n => top(me, n));
  trick(t, op, put, item); settle();
  const q = asked.find(x => x.what === 'may_cast');
  check(`person's seat answers ${yes ? 'yes' : 'no'}: asked "Cast Hill Giant without paying its mana cost?"; Hill Giant ${yes ? 'on my battlefield' : 'on the bottom of my library'}; op does not get it`, !!q && /Hill Giant/.test(q.text) && sp.zone === 'graveyard' && (yes ? giant.zone === 'battlefield' && me.bf.includes(giant) : giant.zone === 'library' && me.you.library.slice(-4).includes(giant)) && !op.bf.includes(giant), { asked: asked.map(x => x.what), giant: giant.zone });
}

// ── Aminatou's Augury ──
console.log("Aminatou's Augury: exile eight, a land onto the battlefield, one free spell of each card type this turn");
const AUG = ['Ornithopter', 'Sol Ring', 'Hill Giant', 'Lightning Bolt', 'Divination', 'Forest', 'Island', 'Craw Wurm'];
const augury = (seat, human) => {
  const P = pod([0, 1, 2].map(() => ["Aminatou's Augury", 'Ornithopter', 'Sol Ring']), Object.assign({ active: seat }, human ? { human } : {}));
  const { g, put, top, settle } = P, me = g[seat];
  const cards = {}; for (const n of AUG.slice().reverse()) cards[n] = top(me, n);
  const o = put(me, "Aminatou's Augury", 'hand'); me.you.pool.length = 0; for (let i = 0; i < 8; i++) me.you.pool.push('WUBRG');
  const info = me.castable(o, 'hand'); if (info) me.cast(o, info); me.you.pool.length = 0; settle();
  return Object.assign(P, { me, cards, cast: n => { const c = cards[n]; const i2 = c.zone === 'exile' && me.exilePlayable(c) && me.castable(c, 'exile'); if (!i2) return false; me.cast(c, i2); settle(); return true; }, can: n => cards[n].zone === 'exile' && me.exilePlayable(cards[n]) && !!me.castable(cards[n], 'exile') });   // (castable does not check the exile permission: Game#exilePlayable)
};
for (const seat of [0, 1, 2]) {
  const { g, me, cards, cast, can } = augury(seat);
  const op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const lands = ['Forest', 'Island'].filter(n => cards[n].zone === 'battlefield');
  check(`seat ${seat} (me): my top eight exiled; one land (not both) put onto my battlefield, the other land stays exiled`, AUG.every(n => cards[n].zone === 'exile' || (lands.includes(n))) && lands.length === 1 && me.bf.includes(cards[lands[0]]), AUG.map(n => n + ':' + cards[n].zone));
  check(`seat ${seat} (op, op2): their libraries and exiles untouched`, !op.you.exile.length && !op2.you.exile.length && op.you.library.length === op2.you.library.length);
  check(`seat ${seat}: every nonland exiled card castable free now`, ['Ornithopter', 'Sol Ring', 'Hill Giant', 'Lightning Bolt', 'Divination', 'Craw Wurm'].every(can));
  const p0 = me.you.pool.length;
  check(`seat ${seat}: Hill Giant cast free (the creature spell): on my battlefield, no mana spent`, cast('Hill Giant') && cards['Hill Giant'].zone === 'battlefield' && me.bf.includes(cards['Hill Giant']) && me.you.pool.length === p0);
  check(`seat ${seat}: Craw Wurm (a second creature) can no longer be cast; Sol Ring, Ornithopter, Bolt, Divination still can`, !can('Craw Wurm') && can('Sol Ring') && can('Ornithopter') && can('Lightning Bolt') && can('Divination'), ['Craw Wurm', 'Sol Ring', 'Ornithopter', 'Lightning Bolt', 'Divination'].map(n => n + ':' + cards[n].zone + ':' + can(n)));
  check(`seat ${seat}: Ornithopter (artifact creature) cast as the artifact spell; then Sol Ring (artifact) can no longer be cast`, cast('Ornithopter') && cards['Ornithopter'].zone === 'battlefield' && !can('Sol Ring') && can('Divination'));
  check(`seat ${seat}: Divination cast free (the sorcery); the permission lasts this turn only`, cast('Divination') && cards['Divination'].zone === 'graveyard' && cards['Lightning Bolt'].playableUntil === me.turnSeq);
  check(`seat ${seat}: no gap`, !gaps(me, "Aminatou's Augury").length, gaps(me, "Aminatou's Augury"));
}
{ // an artifact creature first: the AI uses up the type that keeps the most other cards castable
  const { me, cast, can } = augury(1);
  check('AI: Ornithopter first is cast as the artifact spell (Sol Ring is the only other artifact; two creatures remain): Sol Ring out, Hill Giant still castable', cast('Ornithopter') && !can('Sol Ring') && can('Hill Giant') && can('Craw Wurm'));
}
for (const ans of ['Creature', 'Artifact']) { // the person chooses which type the artifact creature uses up
  const { me, cast, can, asked } = augury(0, { slot_type: ans });
  const ok = cast('Ornithopter'), q = asked.find(x => x.what === 'slot_type');
  check(`person's seat: casting Ornithopter asks "cast it as your spell of which card type?" (Artifact / Creature); answer ${ans}: ${ans === 'Creature' ? 'Sol Ring still castable, Hill Giant and Craw Wurm not' : 'Hill Giant still castable, Sol Ring not'}`, ok && !!q && q.options.includes('Artifact') && q.options.includes('Creature') && (ans === 'Creature' ? can('Sol Ring') && !can('Hill Giant') && !can('Craw Wurm') : can('Hill Giant') && !can('Sol Ring')), { asked: asked.map(x => x.what), sol: can('Sol Ring'), giant: can('Hill Giant') });
}

// ── Yuriko, the Tiger's Shadow ──
console.log("Yuriko: commander ninjutsu from the command zone (or hand); a Ninja's combat damage reveals the top card into hand and each opponent loses its mana value");
const ninjaCombat = (t, g, h, ninjaName, opts) => {
  const was = t.active; t.active = h; h.phase = 'main1';
  h.pilot.chooseAttackers = gg => gg.bf.filter(o => gg.isCreature(o) && !o.sick && !o.tapped);
  for (const x of t.games) if (x !== h) x.pilot.chooseBlocks = () => new Map();
  let used = null;
  h.pilot.ninjutsu = gg => {
    if (!ninjaName || used) return;
    for (let i = 0; i < 2; i++) gg.you.pool.push('WUBRG');
    const opt = gg.ninjutsuOptions().find(o => o.obj.def.name === ninjaName);
    const back = gg.combat.attackers.find(o => o.zone === 'battlefield' && o.def.name !== ninjaName);
    used = !!(opt && back); if (used) gg.ninjutsu(opt.obj, back, opt);
    gg.you.pool.length = 0;
  };
  h.combatPhase(); for (const x of t.games) x.flush(); t.settle(); for (const x of t.games) x.flush(); t.active = was;
  return used;
};
for (const seat of [0, 1, 2]) for (const from of ['command', 'hand']) {
  const { g, t, put, top } = pod([0, 1, 2].map(() => ["Yuriko, the Tiger's Shadow", 'Raging Goblin']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const yu = put(me, "Yuriko, the Tiger's Shadow", from); if (from === 'command') { me.commander = yu; yu.isCommander = true; }
  const gob = put(me, 'Raging Goblin');
  const wurm = top(me, 'Craw Wurm');
  const l = [me, op, op2].map(x => x.you.life), tax0 = me.you.commanderCasts;
  const used = ninjaCombat(t, g, me, "Yuriko, the Tiger's Shadow");
  const hit = [op, op2].find(x => x.you.life < l[[me, op, op2].indexOf(x)] - 6) || null;
  check(`seat ${seat} from ${from}: ninjutsu offered and used; Raging Goblin back in my hand; Yuriko on my battlefield tapped and attacking`, used && gob.zone === 'hand' && yu.zone === 'battlefield' && me.bf.includes(yu) && yu.tapped, { used, gob: gob.zone, yu: yu.zone });
  check(`seat ${seat} from ${from}: Yuriko's combat damage: Craw Wurm (mana value 6) revealed and put into my hand`, wurm.zone === 'hand' && me.you.hand.includes(wurm), wurm.zone);
  const opL = op.you.life - l[1], op2L = op2.you.life - l[2];
  check(`seat ${seat} from ${from}: each opponent loses 6 (the defending one also took Yuriko's 1 combat damage); my life unchanged`, me.you.life === l[0] && [opL, op2L].sort((a, b) => a - b).join() === '-7,-6', { me: me.you.life - l[0], op: opL, op2: op2L });
  check(`seat ${seat} from ${from}: no commander tax added (ninjutsu is not a cast)`, me.you.commanderCasts === tax0, me.you.commanderCasts);
  check(`seat ${seat} from ${from}: no gap`, !gaps(me, "Yuriko, the Tiger's Shadow").length, gaps(me, "Yuriko, the Tiger's Shadow"));
}
{ // another Ninja (Ninja of the Deep Hours, by its own ninjutsu) also triggers Yuriko; a land on top: mana value 0, nobody loses life to it
  const { g, t, put, top } = pod([["Yuriko, the Tiger's Shadow", 'Ninja of the Deep Hours', 'Raging Goblin'], [], []], { active: 0 });
  const me = g[0], op = g[1], op2 = g[2];
  put(me, "Yuriko, the Tiger's Shadow"); put(me, 'Raging Goblin'); const nj = put(me, 'Ninja of the Deep Hours', 'hand');
  for (const o of me.bf) { o.sick = false; } const yu = me.bf.find(o => o.def.name === "Yuriko, the Tiger's Shadow"); yu.tapped = true;   // (Yuriko stays home)
  const isls = me.you.library.filter(o => o.def.name === 'Island').slice(0, 2); for (const o of isls) { me.you.library.splice(me.you.library.indexOf(o), 1); me.you.library.unshift(o); }   // two Islands on top: the Ninja's draw and Yuriko's reveal both meet one
  const l = [op.you.life, op2.you.life];
  ninjaCombat(t, g, me, 'Ninja of the Deep Hours');
  check('Ninja of the Deep Hours deals combat damage: Yuriko reveals an Island into my hand (and the Ninja draws the other); mana value 0: the opponents lose only the combat damage', nj.zone === 'battlefield' && isls.every(o => o.zone === 'hand') && op.you.life + op2.you.life === l[0] + l[1] - 2, { nj: nj.zone, isl: isls.map(o => o.zone), op: op.you.life - l[0], op2: op2.you.life - l[1] });
}

// ── One with the Multiverse / Zaffai and the Tempests ──
console.log('Once during each of your turns, a free spell from the hand (or the top of the library)');
const freeOpts = h => h.castFromOptions().filter(c => c.info && c.info.mode === 'free');
for (const seat of [0, 1, 2]) for (const card of ['One with the Multiverse', 'Zaffai and the Tempests']) {
  const { g, t, put, top, settle } = pod([0, 1, 2].map(() => [card, 'Divination']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3];
  put(me, card); const wurm = put(me, 'Craw Wurm', 'hand'), div = put(me, 'Divination', 'hand'), giant = top(me, 'Hill Giant');
  me.you.pool.length = 0;
  const o = freeOpts(me), names = o.map(c => c.obj.def.name).sort();
  const want = card === 'Zaffai and the Tempests' ? ['Divination'] : ['Craw Wurm', 'Divination', 'Hill Giant'];
  check(`seat ${seat} ${card}: on my turn, free casts offered: ${want.join(', ')}`, JSON.stringify(names) === JSON.stringify(want), names);
  const pick = o.find(c => c.obj === (card === 'Zaffai and the Tempests' ? div : giant));
  if (pick) { if (pick.mark) pick.mark(); me.cast(pick.obj, pick.info); settle(); }
  const done = card === 'Zaffai and the Tempests' ? div.zone === 'graveyard' : giant.zone === 'battlefield' && me.bf.includes(giant);
  check(`seat ${seat} ${card}: ${card === 'Zaffai and the Tempests' ? 'Divination' : 'Hill Giant (top of library)'} cast with no mana; then no other free cast this turn (once, whichever zone)`, !!pick && done && !freeOpts(me).length, { done, left: freeOpts(me).map(c => c.obj.def.name) });
  me.phase = 'opp'; t.active = op;
  check(`seat ${seat} ${card}: not on another player's turn; op is offered nothing`, !freeOpts(me).length && !freeOpts(op).length);
  check(`seat ${seat} ${card}: no gap`, !gaps(me, card).length, gaps(me, card));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
