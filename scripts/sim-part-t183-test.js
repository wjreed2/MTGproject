#!/usr/bin/env node
'use strict';
// T183: unverified top-2500 cards with a mechanism of their own (continuing T180), at three seats (me, op, op2) and the
// person's seat where a choice is asked:
//   Opal Palace: "If you spend this mana to cast your commander, it enters with a number of additional +1/+1 counters on it
//     equal to the number of times it's been cast from the command zone this game" (read/add_mana.js grant 'cmd_counters'; the
//     unit's grant reaches Game#cast, which counts the command-zone casts with this one)
//   Urabrask // The Great Work: III "Until end of turn, you may cast instant and sorcery spells from any graveyard. If a spell
//     cast this way would be put into a graveyard, exile it instead." (read/play_from_zone.js gy_one_turn anyGy + exileAfter;
//     Game#castFromOptions lists every graveyard; Game#cast borrows another player's card as it is cast; live/legal.js passes
//     the permission's exileAfter to the person's cast)
//   Demonic Counsel: delirium "instead search your library for any card, put it into your hand, then shuffle" (read/ability_word.js:
//     a search's own "then shuffle" is not a second step the data lost)
//   Ugin, the Ineffable: +1 "Exile the top card of your library face down and look at it. Create a 2/2 colorless Spirit creature
//     token. When that token leaves the battlefield, put the exiled card into your hand." (read/reveal.js: the look is the
//     exile's; read/trigger_leave.js delayed 'token'; effects.js links the trigger to each token made, Game#_emit 'ltb' queues it)
// Rows: scripts/fixtures/parts/t183-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t183-cards.json').cards;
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

const pool = (h, n) => { h.you.pool.length = 0; for (let i = 0; i < n; i++) h.you.pool.push('WUBRG'); };
const spreeAs = (h, picks) => { h.pilot.chooseSpree = (gg, obj, e) => { const cs = gg.spreeCosts(obj.def, e), cost = { generic: 0, pips: [] }; for (const i of picks) { cost.generic += cs[i].generic; cost.pips.push(...cs[i].pips); } return { picks: picks.slice(), cost }; }; };

const EF = require('../engine2/sim/effects');
const LG = require('../engine2/live/legal');
const clearLands = g => { for (const x of g) for (const o of x.bf.slice()) if (o.def.isLand) x.move(o, 'graveyard'); };

for (const n of ['Opal Palace', 'Urabrask // The Great Work', 'Demonic Counsel', 'Ugin, the Ineffable']) check(`${n}: every wording read`, !partsOf(n).length, partsOf(n));

// ── Opal Palace ──
console.log('Opal Palace: its coloured mana spent on your commander -> +1/+1 counters = command-zone casts (this one included)');
for (const seat of [0, 1, 2]) for (const [lands, prior, want, tag] of [
  [['Opal Palace', 'Island', 'Island'], 0, 1, 'first cast, paid with Opal\'s coloured mana'],
  [['Opal Palace', 'Island', 'Island', 'Island', 'Island'], 1, 2, 'second cast (tax {2}), Opal\'s coloured mana'],
  [['Opal Palace', 'Forest'], 0, 0, 'Opal\'s {C} ability pays the generic, Forest the {G}'],
  [['Forest', 'Forest'], 0, 0, 'no Opal mana']]) {
  const { g, settle, put } = pod([0, 1, 2].map(() => lands.concat(['Llanowar Elves'])), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  clearLands(g);
  for (const l of lands) put(me, l);
  me.you.commanderCasts = prior; const cmd = me.you.command[0]; cmd.cmdCasts = prior;
  const info = me.castable(cmd, 'command'); if (info) me.cast(cmd, info); settle();
  const b = me.bf.find(o => o.def.name === 'Grizzly Bears');
  const tg = `seat ${seat} ${tag}`;
  check(`${tg}: the commander is cast and resolves`, !!info && !!b && me.you.commanderCasts === prior + 1, [!!info, !!b, me.you.commanderCasts]);
  check(`${tg}: it enters with ${want} +1/+1 counter(s)`, !!b && ((b.counters || {})['+1/+1'] || 0) === want, b && b.counters);
  check(`${tg}: the other seats' commanders stay in the command zone, uncast`, [op, op2].every(x => x.you.command.length === 1 && !x.you.commanderCasts));
  check(`${tg}: no gap`, !gaps(me, 'Opal Palace').length, gaps(me, 'Opal Palace'));
}
{ // a non-commander creature paid with Opal's coloured mana gets nothing
  const { g, settle, put } = pod([0, 1, 2].map(() => ['Opal Palace', 'Island', 'Llanowar Elves']));
  const me = g[0]; clearLands(g); put(me, 'Opal Palace'); put(me, 'Island'); me.you.commanderCasts = 2;
  const el = put(me, 'Llanowar Elves', 'hand'); const info = me.castable(el, 'hand'); if (info) me.cast(el, info); settle();
  const b = me.bf.find(o => o.def.name === 'Llanowar Elves');
  check('Opal Palace: Llanowar Elves (not the commander) paid with its coloured mana enters with no counter', !!b && !b.counters, b && b.counters);
}

// ── Urabrask // The Great Work ──
console.log('The Great Work III: cast instants and sorceries from ANY graveyard until end of turn, each exiled instead of going to a graveyard');
for (const seat of [0, 1, 2]) {
  const { g, settle, put } = pod([0, 1, 2].map(() => ['Urabrask // The Great Work', 'Lightning Bolt', 'Divination', 'Craw Wurm']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const u = put(me, 'Urabrask // The Great Work');
  const bolt = put(op, 'Lightning Bolt', 'graveyard'), div = put(op2, 'Divination', 'graveyard'), mine = put(me, 'Divination', 'graveyard'), wurm = put(op, 'Craw Wurm', 'graveyard');
  for (let i = 0; i < 6; i++) put(me, ['Mountain', 'Island'][i % 2]);
  const before = me.castFromOptions().filter(c => c.obj.home !== me);
  const back = u.def.backDef.abilities[2];
  EF.run(me, back.effects, { src: u, abilityText: back.text }); settle();
  const opts = me.castFromOptions();
  const tg = `seat ${seat}`;
  check(`${tg}: before chapter III nothing in another graveyard is castable`, !before.length, before.map(c => c.obj.def.name));
  check(`${tg}: offered: op's Lightning Bolt, op2's Divination and my own Divination, each to be exiled after; not op's Craw Wurm (a creature)`,
    opts.length === 3 && [bolt, div, mine].every(o => opts.some(c => c.obj === o && c.info.exileAfter)) && !opts.some(c => c.obj === wurm), opts.map(c => c.obj.def.name + '@' + c.obj.home.name));
  check(`${tg}: no other seat gets the permission`, [op, op2].every(x => !x.castFromOptions().some(c => c.obj.zone === 'graveyard' && (c.obj === bolt || c.obj === div))));
  const hand0 = me.you.hand.length, life0 = g.map(x => x.you.life);
  for (const c of opts) { if (c.mark) c.mark(); me.cast(c.obj, c.info); settle(); }
  check(`${tg}: each spell ends in its OWNER's exile, not a graveyard (op's Bolt -> op's exile, op2's Divination -> op2's exile, mine -> mine)`,
    bolt.zone === 'exile' && op.you.exile.includes(bolt) && div.zone === 'exile' && op2.you.exile.includes(div) && mine.zone === 'exile' && me.you.exile.includes(mine) && g.every(x => !x.you.graveyard.some(o => [bolt, div, mine].includes(o))),
    [bolt, div, mine].map(o => o.zone + '@' + g.filter(x => x.you.exile.includes(o) || x.you.graveyard.includes(o)).map(x => x.name)));
  check(`${tg}: no stand-in left in my exile`, !me.you.exile.some(o => o.stolen));
  check(`${tg}: I drew 4 (two Divinations)`, me.you.hand.length === hand0 + 4, me.you.hand.length - hand0);
  check(`${tg}: 3 (Bolt) + 3 (Urabrask's 1 per instant/sorcery cast) damage went to opponents, none to me`, me.you.life === life0[seat] && (life0[(seat + 1) % 3] - op.you.life) + (life0[(seat + 2) % 3] - op2.you.life) === 6, g.map(x => x.you.life));
  check(`${tg}: the Saga returned front face up; no gap`, !!me.bf.find(o => /^Urabrask/.test(o.def.name)) && ![...me.skips.values()].some(v => v.size), [...me.skips.entries()]);
}
{ // the person's seat is offered another player's graveyard card, with the exile-after rider
  const { g, settle, put } = pod([0, 1, 2].map(() => ['Urabrask // The Great Work', 'Lightning Bolt', 'Divination']), { human: {} });
  const me = g[0], op = g[1];
  const u = put(me, 'Urabrask // The Great Work'); const bolt = put(op, 'Lightning Bolt', 'graveyard');
  put(me, 'Mountain');
  const back = u.def.backDef.abilities[2];
  EF.run(me, back.effects, { src: u, abilityText: back.text }); settle();
  const cc = LG.castCandidates(me).filter(m => m.obj === bolt);
  check('person seat: op\'s Lightning Bolt is offered from op\'s graveyard with exileAfter', cc.length === 1 && cc[0].exileAfter === true, cc.map(m => [m.mode, m.exileAfter]));
  const info = me.castable(bolt, 'hand'); if (info) { info.exileAfter = cc.length && cc[0].exileAfter; me.cast(bolt, info); } settle();
  check('person seat: cast, Bolt ends in op\'s exile', bolt.zone === 'exile' && op.you.exile.includes(bolt), bolt.zone);
}

// ── Demonic Counsel ──
console.log('Demonic Counsel: a Demon card; with four card types in MY graveyard, instead any card (one search, not two)');
for (const seat of [0, 1, 2]) for (const [mineGy, oppGy, demon, want, tag] of [
  [[], ['Lightning Bolt', 'Divination', 'Craw Wurm', 'Forest'], true, 'Lord of the Pit', 'op has four types, I have none: a Demon'],
  [['Lightning Bolt', 'Divination', 'Craw Wurm', 'Forest'], [], true, 'Forest', 'delirium: any card (the AI takes a land), not the Demon as well'],
  [['Lightning Bolt', 'Divination', 'Craw Wurm', 'Forest'], [], false, 'Forest', 'delirium, no Demon in the library: still a card'],
  [['Lightning Bolt', 'Divination', 'Craw Wurm'], [], true, 'Lord of the Pit', 'three types only: a Demon']]) {
  const { g, settle, put } = pod([0, 1, 2].map(() => ['Demonic Counsel', 'Lord of the Pit', 'Lightning Bolt', 'Divination', 'Craw Wurm', 'Ornithopter']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3];
  for (const n of mineGy) put(me, n, 'graveyard'); for (const n of oppGy) put(op, n, 'graveyard');
  if (!demon) me.move(me.you.library.find(o => o.def.name === 'Lord of the Pit'), 'exile');
  for (let i = 0; i < 3; i++) put(me, 'Swamp');
  const c = put(me, 'Demonic Counsel', 'hand'); const hand0 = me.you.hand.length - 1, lib0 = me.you.library.length, oh = g.map(x => x.you.hand.length);
  me.cast(c, me.castable(c, 'hand')); settle();
  const got = me.you.hand.slice(hand0).map(o => o.def.name), tg = `seat ${seat} ${tag}`;
  check(`${tg}: exactly one card found (${want})`, got.length === 1 && got[0] === want && me.you.library.length === lib0 - 1, [got, me.you.library.length - lib0]);
  check(`${tg}: no other seat's hand changes; no gap`, g.every((x, i) => x === me || x.you.hand.length === oh[i]) && !gaps(me, 'Demonic Counsel').length, gaps(me, 'Demonic Counsel'));
}
for (const dl of [true, false]) { // the person searches: with delirium every card is offered, without only the Demon
  const pickName = dl ? 'Ornithopter' : 'Lord of the Pit';
  const { g, settle, put, asked } = pod([0, 1, 2].map(() => ['Demonic Counsel', 'Lord of the Pit', 'Lightning Bolt', 'Divination', 'Craw Wurm', 'Ornithopter']), { human: { search: o => o.def && o.def.name === pickName } });
  const me = g[0]; if (dl) for (const n of ['Lightning Bolt', 'Divination', 'Craw Wurm', 'Forest']) put(me, n, 'graveyard');
  for (let i = 0; i < 3; i++) put(me, 'Swamp'); const c = put(me, 'Demonic Counsel', 'hand');
  me.cast(c, me.castable(c, 'hand')); settle();
  const q = asked.filter(x => x.what === 'search');
  check(`person seat, ${dl ? 'delirium' : 'no delirium'}: one search, offered ${dl ? 'the whole library' : 'only Lord of the Pit'}; takes ${pickName}`,
    q.length === 1 && (dl ? q[0].cands.length > 1 && q[0].cands.some(o => o.def.name === 'Ornithopter') : q[0].cands.length === 1 && q[0].cands[0].def.name === 'Lord of the Pit') && me.you.hand.length === 1 && me.you.hand[0].def.name === pickName, [q.map(x => x.cands.length), me.you.hand.map(o => o.def.name)]);
}

// ── Ugin, the Ineffable ──
console.log('Ugin +1: the top card exiled face down; a 2/2 Spirit; when THAT token leaves, the exiled card goes to my hand');
for (const seat of [0, 1, 2]) for (const how of ['destroyed', 'bounced', 'stolen then destroyed']) {
  const { g, settle, put } = pod([0, 1, 2].map(() => ['Ugin, the Ineffable', 'Lightning Bolt', 'Craw Wurm']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const u = put(me, 'Ugin, the Ineffable');
  const act = () => { u.used = {}; const rec = me.loyaltyOptions(u).find(r => r.loyalty === 1); me.activateLoyalty(u, rec); settle(); };
  const c1 = me.you.library[0]; act();
  const s1 = me.bf.filter(o => o.isToken && /Spirit/.test(o.def.name));
  const c2 = me.you.library[0]; act();
  const s2 = me.bf.filter(o => o.isToken && /Spirit/.test(o.def.name) && !s1.includes(o));
  const tg = `seat ${seat} (${how})`;
  check(`${tg}: two activations: two cards exiled face down, two 2/2 colourless Spirits, loyalty 6`, c1.zone === 'exile' && c2.zone === 'exile' && c1.exiledFaceDown && c2.exiledFaceDown && s1.length === 1 && s2.length === 1 && me.chars(s1[0]).power === 2 && me.chars(s1[0]).toughness === 2 && !(s1[0].def.colors || []).length && u.counters.loyalty === 6, [c1.zone, c2.zone, s1.length, s2.length, u.counters]);
  const hand0 = me.you.hand.length, oh = [op, op2].map(x => x.you.hand.length);
  let tok = s1[0];
  if (how === 'stolen then destroyed') { op.takeControl(tok, {}); settle(); tok = op.bf.find(o => o.isToken && /Spirit/.test(o.def.name)) || tok; }
  const home = tok.home && tok.zone === 'battlefield' && (op.bf.includes(tok) ? op : me);
  if (how === 'bounced') home.move(tok, 'hand'); else home.destroy ? home.destroy(tok) : home.move(tok, 'graveyard');
  settle();
  check(`${tg}: the first Spirit leaves: ITS card (the first) goes to my hand, the second stays exiled`, me.you.hand.includes(c1) && c2.zone === 'exile' && me.you.hand.length === hand0 + 1, [c1.zone, c2.zone, me.you.hand.length - hand0]);
  check(`${tg}: no other seat gets a card`, [op, op2].every((x, i) => x.you.hand.length === oh[i] && !x.you.hand.includes(c1)), [op, op2].map(x => x.you.hand.length));
  me.move(s2[0], 'graveyard'); settle();
  check(`${tg}: the second Spirit leaves: the second card to my hand`, me.you.hand.includes(c2), c2.zone);
  check(`${tg}: no gap`, !gaps(me, 'Ugin, the Ineffable').length, gaps(me, 'Ugin, the Ineffable'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
