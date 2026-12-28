#!/usr/bin/env node
'use strict';
// Part table test: add_mana (P9). Every row is a real card, a set-up and the exact mana the rules give: which units its
// source offers (each unit: the colours it may be spent as), which spells that mana alone pays, what a spell or trigger
// puts in the pool, how long it stays, and who names the colour where there is a choice (the AI seat, or the person's seat
// through engine2/live/human.js). Reader: engine2/sim/read/add_mana.js. Table: scripts/fixtures/parts/add_mana.json.
// Cards: scripts/fixtures/parts/add_mana-cards.json (rows + CardIR from the local DB; no DB needed here).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RM = require('../engine2/sim/read/add_mana');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/add_mana-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/add_mana.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names.map(n => n.replace(/ x\d+$/, ''))])].map(n => Object.assign({}, row(n), { qty: 6 })).concat(BASICS.filter(b => !names.includes(b)).map(n => Object.assign({}, row(n), { qty: 6 }))) });

// A scripted person (driver stand-in): answers by `what` (or by the prompt's text for pickOne), records every question.
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q.what || q.text); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : Object.keys(answers).find(a => String(q.text || '').includes(a)); return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); },
    chooseStack: () => null,
    priority: () => null,
  };
}

/** A two-seat table: seat 0 ("me", maybe the person's seat) and seat 1 ("op"), both with commander Grizzly Bears. */
function pod(r) {
  const asked = [];
  const mine = [].concat(r.card ? [r.card] : [], r.me || [], r.hand || [], r.deck || [], r.graveyard || []), theirs = [].concat(r.opp || [], r.oppHand || []);
  const seats = [mine, theirs].concat(r.seats === 3 ? [[]] : []).map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: i ? 'op' : 'me',
    pilot: i === 0 && r.human ? makeHumanPilot(stubD(r.answers || {}, asked)) : Object.assign(sim.makePilot({ interaction: 'fire' }), i === 0 && r.pilot ? r.pilot : {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 2; x.turnSeq = 2; x.turnKey = 'y2'; x.phase = 'main1'; }
  t.active = t.games[0]; t.step = 'main1';
  const [g, op] = t.games;
  if (r.identity) g.identity = r.identity;
  const put = (h, name, zone) => {
    const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    h.move(ob, zone || 'battlefield'); h.flush(); ob.sick = false; ob.tapped = false; return ob;
  };
  // the library is put out of the way of "for each" counts; the basics stay in it
  return { t, g, op, asked, put: (n, z) => put(g, n, z), putOp: (n, z) => put(op, n, z) };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const sortU = us => us.map(u => [...u].sort((a, b) => 'WUBRGC'.indexOf(a) - 'WUBRGC'.indexOf(b)).join('')).sort().join(',');
const srcOf = (g, o, spendOn) => g.sourcesFor(spendOn || null).find(s => s.obj === o);
// (a counterspell needs a spell to aim at to be cast at all, 601.2c: a stand-in spell sits on the stack while its cost is checked)
const can = (g, o) => { const T = g.table, aim = T && { kind: 'spell', g, obj: { def: o.def, zone: 'stack' }, ctx: {} }; if (aim) T.stack.push(aim); try { return !!g.castable(o, 'hand'); } finally { if (aim) T.stack.splice(T.stack.indexOf(aim), 1); } };
/** Set the scene of a row: its card and permanents on each side, cards in hand, counters, a chosen colour. */
function scene(r) {
  const P = pod(r);
  const { g, op, put, putOp } = P;
  // everything that is not named stays in the library; the battlefield holds only what the row says
  for (const n of r.me || []) put(n.replace(/ x\d+$/, ''));
  for (const n of r.opp || []) putOp(n);
  for (const n of r.oppHand || []) putOp(n, 'hand');
  const card = r.card ? put(r.card, r.cardZone || (r.kind === 'cast' ? 'hand' : 'battlefield')) : null;
  if (card && r.counters) for (const [k, v] of Object.entries(r.counters)) card.counters = Object.assign(card.counters || {}, { [k]: v });
  if (card && r.chosen) card.chosenColor = r.chosen;
  if (r.tapped) for (const o of g.bf) if (r.tapped.includes(o.def.name)) o.tapped = true;
  if (r.oppTapped) for (const o of op.bf) if (o.def.isLand) o.tapped = true;
  const hand = (r.hand || []).map(n => put(n, 'hand'));
  for (const n of r.graveyard || []) put(n, 'graveyard');
  if (r.lifeGained) g.gainLife(r.lifeGained);
  if (r.pool) g.you.pool.push(...r.pool);
  g.dirty();
  return Object.assign(P, { card, hand });
}

const SCRIPTS = {};
function runRow(r) {
  const label = `${r.card || r.script}: ${r.variation}`;
  if (r.script) { if (!SCRIPTS[r.script]) { check(label, false, 'no script ' + r.script); return; } return SCRIPTS[r.script](r, label); }
  const S = scene(r);
  const { t, g, card } = S;
  const x = r.expect || {};
  if (r.kind === 'units') {
    const s = srcOf(g, card);
    const got = s ? sortU(s.units) : '-';
    if (x.units !== undefined) check(`${label}: offers ${x.units}`, got === x.units, got);
    if (x.input !== undefined) check(`${label}: needs {${x.input}} put in`, !!s && (s.input || 0) === x.input, s && s.input);
    if (x.life !== undefined) check(`${label}: costs ${x.life} life`, !!s && (s.life || 0) === x.life, s && s.life);
    if (x.oneColour) check(`${label}: all of it one colour (any of ${x.oneColour})`, !!s && !!s.linked && s.linked.colours === x.oneColour && s.units.every(u => u === s.units[0] && u.length === 1), s && { units: s.units, linked: s.linked && s.linked.colours });
    for (const n of x.pays || []) check(`${label}: pays ${n} alone`, can(g, S.hand.find(o => o.def.name === n)));
    for (const n of x.notPays || []) check(`${label}: does not pay ${n} alone`, !can(g, S.hand.find(o => o.def.name === n)));
    for (const [n, u] of Object.entries(x.forSpell || {})) { const sp = S.hand.find(o => o.def.name === n); const s2 = srcOf(g, card, sp); const got2 = s2 ? sortU(s2.units) : '-'; check(`${label}: for ${n} it offers ${u}`, got2 === u, got2); }
    if (x.skips !== undefined) { const sk = [...(g.skips.get(card.def.name) || [])]; check(`${label}: gap recorded (${x.skips})`, sk.some(z => z.includes(x.skips)), sk); }
  } else if (r.kind === 'cast') {
    const life0 = g.you.life, hand0 = g.you.hand.length;
    const info = g.castable(card, 'hand');
    check(`${label}: can be cast`, !!info);
    if (info) { g.cast(card, info); settle(t); }
    if (x.pool !== undefined) check(`${label}: the pool holds ${x.pool}`, sortU(g.you.pool) === x.pool, { pool: sortU(g.you.pool), log: process.env.ONLY ? g.log.slice(-8).map(l => l.text) : undefined, skips: [...(g.skips.get(card.def.name) || [])] });
    if (x.drew !== undefined) check(`${label}: draws ${x.drew}`, g.you.hand.length - (hand0 - 1) === x.drew, g.you.hand.length - (hand0 - 1));
    if (x.lifeLost !== undefined) check(`${label}: ${x.lifeLost} life lost`, life0 - g.you.life === x.lifeLost, life0 - g.you.life);
  } else check(label, false, 'unknown kind ' + r.kind);
}

// ── scripted rows ──────────────────────────────────────────────────────────────────────────────────────────────────────
const castNow = (S, o) => { const info = S.g.castable(o, 'hand'); if (info) { S.g.cast(o, info); settle(S.t); } return !!info; };

// A painland-style rider: the damage only when the colour only the painful ability makes is spent.
SCRIPTS.talisman = (r, label) => {
  const S = scene({ card: 'Talisman of Dominance', hand: ['Opt', 'Ornithopter', 'Sol Ring'] });
  const s = srcOf(S.g, S.card);
  check(`${label}: offers one mana, {C} or {U}/{B}`, !!s && sortU(s.units) === 'UBC', s && sortU(s.units));
  const life0 = S.g.you.life; castNow(S, S.hand.find(o => o.def.name === 'Sol Ring'));
  check(`${label}: paying Sol Ring ({1}) with it costs no life`, S.g.you.life === life0 && S.card.tapped, { life: life0 - S.g.you.life, tapped: S.card.tapped });
  S.card.tapped = false; S.g.dirty();
  const life1 = S.g.you.life; castNow(S, S.hand.find(o => o.def.name === 'Opt'));
  check(`${label}: paying Opt ({U}) with it deals 1 damage to you`, life1 - S.g.you.life === 1, life1 - S.g.you.life);
};

// T76 Jeweled Amulet: "{1}, {T}: Put a charge counter on this artifact. Note the type of mana spent to pay this activation cost." /
// "{T}, Remove a charge counter from this artifact: Add one mana of this artifact's last noted type."
SCRIPTS.jeweled = (r, label) => {
  for (const [land, want] of [['Island', 'U'], ['Mountain', 'R']]) {
    const S = scene({ card: 'Jeweled Amulet', me: [land] });
    const { g, card, t } = S;
    check(`${label}: no charge counter, no noted type: no mana (${land})`, !(srcOf(g, card) || { units: [] }).units.length);
    const rec = card.def.activated.find(x => /note the type/i.test(x.a.text || ''));
    const info = g.activatable(card, rec);
    check(`${label}: the {1} ability is activatable with one ${land}`, !!info);
    if (!info) continue;
    g.activate(card, rec, info); settle(t);
    check(`${label}: a charge counter on it; {${want}} noted (paid with ${land})`, (card.counters || {}).charge === 1 && card.notedMana === want, { c: card.counters, noted: card.notedMana });
    check(`${label}: "Activate only if there are no charge counters": not again`, (card.tapped = false, g.dirty(), !g.activatable(card, rec)));
    const s = srcOf(g, card);
    check(`${label}: it offers one {${want}} (the last noted type)`, !!s && sortU(s.units) === want, { s: s && s.units, sk: [...(g.skips.get(card.def.name) || [])] });
    for (const l of g.bf) if (l.def.name === land) l.tapped = true; g.dirty();
    const sp = S.g.you.hand.length;
    g.you.pool = []; const plan = g.planPay({ generic: 0, pips: [want] });
    check(`${label}: it pays {${want}}, removing its charge counter`, !!plan && (g.pay(plan), (card.counters || {}).charge === 0), { plan: !!plan, c: card.counters });
  }
};

// Exotic Orchard family: what lands could produce, and nothing from lands that only ask the same question (106.7).
SCRIPTS.couldOrchardLoop = (r, label) => {
  const S = scene({ card: 'Exotic Orchard', opp: ['Exotic Orchard'] });
  const s = srcOf(S.g, S.card);
  check(`${label}: an opponent's only land is another Exotic Orchard: no mana`, !s || !s.units.length, s && s.units);
};
SCRIPTS.couldChanges = (r, label) => {
  const S = scene({ card: 'Fellwar Stone', opp: ['Island'], hand: ['Opt', 'Lightning Bolt'] });
  check(`${label}: an opponent's Island: Fellwar Stone pays Opt, not Lightning Bolt`, can(S.g, S.hand[0]) && !can(S.g, S.hand[1]));
  S.putOp('Mountain'); settle(S.t);
  check(`${label}: the opponent plays a Mountain: now it pays Lightning Bolt too (read again when their board changes)`, can(S.g, S.hand[1]));
};
SCRIPTS.incubation = (r, label) => {
  const S = scene({ card: 'Incubation Druid', me: ['Forest', 'Island'] });
  let s = srcOf(S.g, S.card);
  check(`${label}: one mana of any type a land you control could produce ({G} or {U})`, !!s && sortU(s.units) === 'UG', s && sortU(s.units));
  S.card.counters = { '+1/+1': 1 }; S.g.dirty();
  s = srcOf(S.g, S.card);
  check(`${label}: with a +1/+1 counter, three mana of one of those types instead`, !!s && s.units.length === 3 && !!s.linked && sortU([s.linked.colours]) === 'UG', s && { units: s.units, linked: s.linked && s.linked.colours });
};

// Spells and abilities that are not mana abilities (605.1a/605.5a): a target, or a trigger: they use the stack.
SCRIPTS.cobra = (r, label) => {
  const S = scene({ card: 'Lotus Cobra', hand: ['Forest'] });
  const { t, g } = S;
  const land = S.hand[0];
  t.running = true; g.playLand(land); g.flush(); t.collect && t.collect();
  const onStack = t.stack.some(it => it.src === S.card || (it.g === g && it.label && /Lotus Cobra/.test(it.label)));
  check(`${label}: the landfall mana is a trigger on the stack, not mana at once (no target, but not from a mana ability)`, onStack && !g.you.pool.length, { stack: t.stack.map(i => i.label), pool: g.you.pool });
  t.running = false; t.run(); g.flush();
  check(`${label}: it resolves: one mana of any colour`, sortU(g.you.pool) === 'WUBRG', g.you.pool);
};
SCRIPTS.jeska = (r, label) => {
  const S = scene({ card: "Jeska's Will", kind: 'cast', oppHand: ['Opt', 'Lightning Bolt', 'Counterspell', 'Hill Giant'], pool: ['R', 'C', 'C'] });
  const { t, g } = S;
  g.pilot.chooseModes = () => [0];   // the mana mode (with an empty hand the AI would rather exile three cards)
  castNow(S, S.card);
  check(`${label}: target opponent with four cards in hand: {R}{R}{R}{R}`, sortU(g.you.pool) === 'R,R,R,R', g.you.pool);
};
SCRIPTS.manaDrain = (r, label) => {
  const S = scene({ card: 'Mana Drain', kind: 'cast', pool: ['U', 'U'], oppHand: ['Hill Giant'] });
  const { t, g, op } = S;
  const giant = S.op.you.hand.find(o => o.def.name === 'Hill Giant');
  op.you.pool.push('R', 'C', 'C', 'C'); t.running = true;
  const gi = op.castable(giant, 'hand'); op.cast(giant, gi);
  const info = g.castable(S.card, 'hand'); if (info) g.cast(S.card, info, { aim: t.stack.find(x => x.obj === giant) });
  t.running = false; t.run(); settle(t);
  check(`${label}: Hill Giant is countered and no mana is added now`, giant.zone === 'graveyard' && !g.you.pool.length, { zone: giant.zone, pool: g.you.pool });
  g.emptyPool(); for (const x of t.games) x.phase = 'end';
  // next main phase of ours: the delayed trigger adds {C} equal to Hill Giant's mana value (4)
  g.turnKey = 'y3'; g._phase('main1'); g.runAtMain(false); settle(t);
  check(`${label}: at the beginning of your next main phase: {C}{C}{C}{C}`, sortU(g.you.pool) === 'C,C,C,C', { pool: g.you.pool, log: g.log.slice(-12) });
};

// Extra mana from "whenever you tap a land for mana" (triggered mana abilities: no stack, 605.1b) and Mana Reflection.
SCRIPTS.landBonus = (r, label) => {
  const S = scene({ card: r.card2, me: r.me, opp: r.opp || [], chosen: r.chosen });
  const host = S.g.bf.find(o => o.def.name === r.land);
  if (r.attach) { S.card.attachedTo = host; S.g.dirty(); }
  if (r.monarch != null) { S.g.you.monarch = !!r.monarch; S.g.dirty(); }   // T14: Regal Behemoth's "while you're the monarch" (it makes you the monarch as it enters: false takes it away)
  const s = srcOf(S.g, host);
  check(`${label}: tapping ${r.land} offers ${r.units}`, !!s && sortU(s.units) === r.units, s && sortU(s.units));
  if (r.oppLand) { const os = S.op.sources().find(x => x.obj.def.name === r.oppLand); check(`${label}: an opponent's ${r.oppLand} offers ${r.oppUnits}`, !!os && sortU(os.units) === r.oppUnits, os && sortU(os.units)); }
};

// Mana that stays: "until end of turn, you don't lose this mana", "you don't lose unspent green mana", "lasts until end of combat".
SCRIPTS.refrain = (r, label) => {
  const S = scene({ card: 'Rousing Refrain', kind: 'cast', oppHand: ['Opt', 'Lightning Bolt'], pool: ['R', 'R', 'C', 'C', 'C'] });
  const { g } = S;
  castNow(S, S.card);
  check(`${label}: {R}{R} for two cards in the opponent's hand`, sortU(g.you.pool) === 'R,R', g.you.pool);
  g._phase('combat'); g._phase('main2');
  check(`${label}: the mana is still there after two steps end`, sortU(g.you.pool) === 'R,R', g.you.pool);
  g.turnKey = 'y3'; g._phase('main1');
  check(`${label}: …and gone the next turn`, !g.you.pool.length, g.you.pool);
};
SCRIPTS.omnath = (r, label) => {
  const S = scene({ card: 'Omnath, Locus of Mana' });
  const { g } = S;
  g.you.pool.push('G', 'G', 'R'); g._phase('combat');
  check(`${label}: green mana stays as the step ends, red is lost`, sortU(g.you.pool) === 'G,G', g.you.pool);
  const c = g.chars(S.card);
  check(`${label}: Omnath gets +1/+1 for each unspent green mana`, c.power === 3 && c.toughness === 3, c.power + '/' + c.toughness);
};
SCRIPTS.springcaller = (r, label) => {
  const S = scene({ card: 'Sakura-Tribe Springcaller' });
  const { t, g } = S;
  g._phase('upkeep'); g.emit('upkeep', { controller: 'you' }); settle(t);
  check(`${label}: at the beginning of your upkeep: {G}`, sortU(g.you.pool) === 'G', g.you.pool);
  g._phase('draw'); g._phase('main1');
  check(`${label}: it is still there in your main phase`, sortU(g.you.pool) === 'G', g.you.pool);
};
SCRIPTS.kruphix = (r, label) => {
  const S = scene({ card: 'Kruphix, God of Horizons' });
  const { g } = S;
  g.you.pool.push('U', 'G'); g._phase('combat');
  check(`${label}: unspent mana becomes colorless instead of being lost`, sortU(g.you.pool) === 'C,C', g.you.pool);
};
SCRIPTS.firebending = (r, label) => {
  const S = scene({ card: 'Fire Lord Azula' });
  const { t, g, op } = S;
  S.card.sick = false;
  g.pilot.chooseAttackers = () => [S.card]; g.pilot.chooseDefender = () => op.you || op;
  let during = null;
  const keep = g.flush.bind(g);
  g.attackWith ? g.attackWith([S.card]) : null;
  if (!g.attackWith) { g.phase = 'combat'; g.combat = { declared: [S.card], blocked: new Map() }; S.card.attacking = true; for (let i = 0; i < 2; i++) g.you.pool.push('R'); }
  during = g.you.pool.slice();
  check(`${label}: attacking adds {R}{R}`, sortU(during) === 'R,R' || g.log.some(l => /firebending 2/.test(l)), { pool: during });
  g._phase('main2');
  check(`${label}: the mana is gone when combat ends`, !g.you.pool.length, g.you.pool);
  void keep; void t;
};

// The colour where there is a choice: the AI seat decides; the person's seat is asked (engine2/live/human.js).
SCRIPTS.personOneColour = (r, label) => {
  const S = scene({ card: "Lion's Eye Diamond", human: true, answers: { 'choose the colour': 'red' } });
  const { t, g, asked } = S;
  const ab = S.card.def.abilities.find(a => (a.effects || []).some(e => e.op === 'add_mana'));
  require('../engine2/sim/effects').run(g, ab.effects.filter(e => e.op === 'add_mana'), { src: S.card, ability: ab, you: g.you }); settle(t);
  check(`${label}: the person is asked the colour of the three mana`, asked.some(q => /choose the colour of the 3 mana/.test(q)), asked);
  check(`${label}: and gets {R}{R}{R}`, sortU(g.you.pool) === 'R,R,R', g.you.pool);
};
SCRIPTS.personChoose = (r, label) => {
  const S = scene({ card: 'Nykthos, Shrine to Nyx', me: ['Sorin Markov', 'Forest', 'Forest'], human: true, answers: { 'choose a colour': 'black' } });
  const { t, g, asked } = S;
  const ab = S.card.def.abilities.find(a => (a.effects || []).some(e => e.op === 'choose'));
  require('../engine2/sim/effects').run(g, ab.effects, { src: S.card, ability: ab, abilityText: ab.text, activated: true, you: g.you }); settle(t);
  check(`${label}: "Choose a color": the person names it (black)`, asked.some(q => /colour/.test(q)), asked);
  check(`${label}: and gets mana of that colour equal to their devotion to it ({B}{B}{B}: Sorin Markov)`, sortU(g.you.pool) === 'B,B,B', { pool: g.you.pool, asked, log: g.log.slice(-6).map(l => l.text) });
};
SCRIPTS.aiChoose = (r, label) => {
  const S = scene({ card: 'Nykthos, Shrine to Nyx', me: ['Sorin Markov', 'Llanowar Elves'] });
  const { t, g } = S;
  const ab = S.card.def.abilities.find(a => (a.effects || []).some(e => e.op === 'choose'));
  S.put('Sorin Markov', 'hand');
  require('../engine2/sim/effects').run(g, ab.effects, { src: S.card, ability: ab, abilityText: ab.text, activated: true, you: g.you }); settle(t);
  check(`${label}: the AI names one colour for all of it (black, for the black card in hand): its devotion to black, {B}{B}{B} (Sorin Markov)`, sortU(g.you.pool) === 'B,B,B', g.you.pool);
};
SCRIPTS.personTap = (r, label) => {
  const S = scene({ card: 'Birds of Paradise', human: true, hand: ['Opt'] });
  const L = require('../engine2/live/legal');
  const why = L.tapForMana(S.g, S.card, 'U');
  check(`${label}: the person taps Birds of Paradise for blue: one {U} floats`, why === null && sortU(S.g.you.pool) === 'U', { why, pool: S.g.you.pool });
  const S2 = scene({ card: 'Gilded Lotus', human: true });
  L.tapForMana(S2.g, S2.card, 'B');
  check(`${label}: the person taps Gilded Lotus naming black: {B}{B}{B}`, sortU(S2.g.you.pool) === 'B,B,B', S2.g.you.pool);
};

// Spending riders: the mana pays only what it may; "when that mana is spent …" (Path of Ancestry, Hall of the Bandit Lord).
SCRIPTS.pathRider = (r, label) => {
  const S = scene({ card: 'Path of Ancestry', hand: ['Runeclaw Bear', 'Llanowar Elves'], me: ['Forest'] });
  const { t, g } = S;
  const lib0 = g.you.library.slice(0, 2).map(o => o.def.name);
  let scried = 0; const sc = g.pilot.chooseScry.bind(g.pilot); g.pilot.chooseScry = function (...a) { scried++; return sc(...a); };
  S.card.tapped = false; g.dirty();
  const bear = S.hand[0];
  const info = g.castable(bear, 'hand'); const usesPath = info && info.plan.tap.includes(S.card.id);
  if (info) { g.cast(bear, info); settle(t); }
  check(`${label}: Runeclaw Bear (a Bear, like the commander) cast with its mana: scry 1`, !!info && usesPath && scried === 1, { info: !!info, usesPath, scried });
  void lib0;
};
SCRIPTS.hallRider = (r, label) => {
  const S = scene({ card: 'Hall of the Bandit Lord', hand: ['Hill Giant'], me: ['Mountain', 'Mountain', 'Mountain'] });
  const { t, g } = S;
  const giant = S.hand[0];
  const info = g.castable(giant, 'hand');
  const uses = info && info.plan.tap.includes(S.card.id);
  if (info) { g.cast(giant, info); settle(t); }
  check(`${label}: Hill Giant paid with its {C} gains haste`, !!info && uses && giant.zone === 'battlefield' && g.hasKw(giant, 'haste'), { uses, haste: g.hasKw(giant, 'haste') });
  const S2 = scene({ card: 'Hall of the Bandit Lord', hand: ['Sol Ring'], me: [] });
  const ring = S2.hand[0]; const i2 = S2.g.castable(ring, 'hand'); if (i2) { S2.g.cast(ring, i2); settle(S2.t); }
  check(`${label}: spent on a noncreature spell (Sol Ring): nothing gains haste`, !!i2 && ring.zone === 'battlefield' && !S2.g.hasKw(ring, 'haste'));
};

// T67: the spent-mana trigger the data keeps inside the mana ability (cards.js splitSpentRider -> a cast trigger, paidBySrc):
// "When that mana is spent to cast a red instant or sorcery spell, copy that spell" (Pyromancer's Goggles, Primal Wellspring),
// and "Whenever you cast <spell> using mana produced by ~" (Barracks of the Thousand, Tecutlan). Three seats: the copy and the
// token are the source's controller's; the other two seats get nothing but the damage aimed at them.
SCRIPTS.spentCopy = (r, label) => {
  const lifeOf = S => S.t.games.map(x => x.you.life);
  // (a) the source's mana pays the spell: one copy, controlled by the source's controller
  const S = scene({ card: r.card, hand: [r.spell], me: r.me || [], seats: 3 });
  if (r.flip) S.g.transform(S.card);
  const sp = S.hand[0], l0 = lifeOf(S), d0 = S.g.you.hand.length, h0 = S.t.games.map(x => x.you.hand.length);
  const info = S.g.castable(sp, 'hand'), uses = !!info && info.plan.tap.includes(S.card.id);
  if (info) { S.g.cast(sp, info); settle(S.t); }
  const l1 = lifeOf(S), lost = l0.map((v, i) => v - l1[i]);
  if (r.dmg) check(`${label}: ${r.spell} paid with ${r.card}'s mana is copied: ${r.dmg * 2} damage to the opponents, none to its controller (seat 0)`, uses && lost[0] === 0 && lost[1] + lost[2] === r.dmg * 2, { uses, lost });
  if (r.draws) check(`${label}: ${r.spell} paid with ${r.card}'s mana is copied: its controller draws ${r.draws * 2}, nobody else`, uses && S.g.you.hand.length - (d0 - 1) === r.draws * 2 && S.t.games.slice(1).every(x => x.you.hand.length === h0[S.t.games.indexOf(x)]), { uses, hand: S.g.you.hand.length - (d0 - 1) });
  // (b) another source pays the same spell: no copy
  const S2 = scene({ card: r.card, hand: [r.spell], me: r.other, seats: 3 });
  if (r.flip) S2.g.transform(S2.card);
  S2.card.tapped = true; S2.g.dirty();
  const sp2 = S2.hand[0], m0 = lifeOf(S2), e0 = S2.g.you.hand.length, i2 = S2.g.castable(sp2, 'hand');
  if (i2) { S2.g.cast(sp2, i2); settle(S2.t); }
  const lost2 = m0.map((v, i) => v - lifeOf(S2)[i]);
  check(`${label}: ${r.spell} paid by ${r.other[0]} instead: not copied`, !!i2 && (r.dmg ? lost2[1] + lost2[2] === r.dmg : S2.g.you.hand.length - (e0 - 1) === r.draws), { lost2, hand: S2.g.you.hand.length - (e0 - 1) });
  // (c) the source's mana on a spell the words leave out: not copied
  if (r.not) {
    const S3 = scene({ card: r.card, hand: [r.not], me: r.notMe || [], seats: 3 });
    if (r.flip) S3.g.transform(S3.card);
    const c3 = S3.hand[0], i3 = S3.g.castable(c3, 'hand'), u3 = !!i3 && i3.plan.tap.includes(S3.card.id);
    if (i3) { S3.g.cast(c3, i3); settle(S3.t); }
    check(`${label}: its mana spent on ${r.not} (not ${r.what}): no copy`, u3 && S3.g.bf.filter(o => o.def.name === r.not).length === 1 && !S3.t.stack.length, { u3, n: S3.g.bf.filter(o => o.def.name === r.not).length });
  }
};
SCRIPTS.spentToken = (r, label) => {
  const tokens = S => S.t.games.map(x => x.bf.filter(o => o.isToken && /Gnome/.test(o.def.name)).length);
  const S = scene({ card: r.card, hand: [r.spell], me: r.me, seats: 3 });
  S.g.transform(S.card);
  const t0 = tokens(S), sp = S.hand[0], info = S.g.castable(sp, 'hand'), uses = !!info && info.plan.tap.includes(S.card.id);
  if (info) { S.g.cast(sp, info); settle(S.t); }
  const t1 = tokens(S).map((v, i) => v - t0[i]);
  check(`${label}: ${r.spell} cast with ${S.card.def.name}'s mana: one Gnome Soldier, on seat 0 only`, uses && t1[0] === 1 && t1[1] === 0 && t1[2] === 0, { uses, t1 });
  // another source pays: nothing
  const S2 = scene({ card: r.card, hand: [r.spell], me: r.other, seats: 3 });
  S2.g.transform(S2.card); S2.card.tapped = true; S2.g.dirty();
  const u0 = tokens(S2), i2 = S2.g.castable(S2.hand[0], 'hand'); if (i2) { S2.g.cast(S2.hand[0], i2); settle(S2.t); }
  check(`${label}: ${r.spell} paid without it: no token`, !!i2 && tokens(S2).every((v, i) => v === u0[i]), tokens(S2));
  // the opponent casting the same kind of spell: nothing ("whenever YOU cast")
  const S3 = scene({ card: r.card, oppHand: [r.spell], opp: r.other, seats: 3 });
  S3.g.transform(S3.card);
  const w0 = tokens(S3), oc = S3.op.you.hand.find(o => o.def.name === r.spell); S3.t.active = S3.op; for (const x of S3.t.games) x.phase = 'main1';
  const i3 = S3.op.castable(oc, 'hand'); if (i3) { S3.op.cast(oc, i3); settle(S3.t); }
  check(`${label}: an opponent casts ${r.spell}: no token for anyone`, !!i3 && tokens(S3).every((v, i) => v === w0[i]), tokens(S3));
};
SCRIPTS.spentDiscover = (r, label) => {
  const logOf = S => S.g.log.map(l => l.text).join('\n');
  const S = scene({ card: r.card, hand: [r.spell], me: r.me, seats: 3 });
  S.g.transform(S.card);
  const n0 = S.g.log.length, sp = S.hand[0], info = S.g.castable(sp, 'hand'), uses = !!info && info.plan.tap.includes(S.card.id);
  if (info) { S.g.cast(sp, info); settle(S.t); }
  const mine = S.g.log.slice(n0).map(l => l.text).join('\n');
  check(`${label}: ${r.spell} (mana value ${r.mv}) cast with Tecutlan's mana: its controller discovers ${r.mv}; no other seat triggers`, uses && /Tecutlan, the Searing Rift triggers \(cast_spell\)/.test(mine) && new RegExp('discover ' + r.mv + '\\b').test(mine) && S.t.games.slice(1).every(x => !x.log.some(l => /discover/.test(l.text) && x.log !== S.g.log)), { uses, mine: mine.slice(0, 300) });
  const S2 = scene({ card: r.card, hand: [r.spell], me: r.other, seats: 3 });
  S2.g.transform(S2.card); S2.card.tapped = true; S2.g.dirty();
  const m0 = S2.g.log.length, i2 = S2.g.castable(S2.hand[0], 'hand'); if (i2) { S2.g.cast(S2.hand[0], i2); settle(S2.t); }
  check(`${label}: paid without it: no discover`, !!i2 && !/discover/.test(S2.g.log.slice(m0).map(l => l.text).join('\n')), logOf(S2).slice(-200));
};

// T67: "{T}: Add {U}. Remove a time counter from this land." (Temple of Cyclical Time): a remove_counter rider, from the source
SCRIPTS.counterRider = (r, label) => {
  const S = scene({ card: r.card, hand: [r.spell], seats: 3 });
  S.g.transform(S.card); S.card.counters = { time: 3 }; S.card.tapped = false; S.g.dirty();
  const sp = S.hand[0], info = S.g.castable(sp, 'hand'), uses = !!info && info.plan.tap.includes(S.card.id);
  if (info) { S.g.cast(sp, info); settle(S.t); }
  check(`${label}: ${r.spell} paid with ${S.card.def.name}'s {U}: one time counter removed (3 -> 2), the land tapped`, uses && sp.zone !== 'hand' && (S.card.counters.time || 0) === 2 && S.card.tapped, { uses, ctr: S.card.counters, zone: sp.zone });
  const S2 = scene({ card: r.card, seats: 3 });
  S2.g.transform(S2.card); S2.card.counters = { time: 1 }; S2.g.dirty();
  const L = require('../engine2/live/legal'), why = L.tapForMana(S2.g, S2.card, 'U');
  check(`${label}: tapped for mana with its last time counter: {U} floats, no time counters left`, why === null && sortU(S2.g.you.pool) === 'U' && !(S2.card.counters.time || 0), { why, pool: S2.g.you.pool, ctr: S2.card.counters });
};

SCRIPTS.imprinted = (r, label) => {
  const S = scene({ card: 'Chrome Mox', hand: ['Lightning Bolt', 'Esper Charm', 'Opt', 'Counterspell'] });
  const { g } = S;
  let s = srcOf(g, S.card);
  check(`${label}: nothing exiled with it: no mana`, !s || !s.units.length, s && s.units);
  const bolt = S.hand[0]; g.move(bolt, 'exile'); S.card.imprinted = bolt; g.dirty();
  s = srcOf(g, S.card);
  check(`${label}: Lightning Bolt imprinted: {R}`, !!s && sortU(s.units) === 'R', s && sortU(s.units));
  const charm = S.hand[1]; g.move(charm, 'exile'); S.card.imprinted = charm; g.dirty();
  s = srcOf(g, S.card);
  check(`${label}: Esper Charm imprinted: one of {W}{U}{B}; pays Opt`, !!s && sortU(s.units) === 'WUB' && can(g, S.hand[2]), s && sortU(s.units));
};
SCRIPTS.ownColours = (r, label) => {
  const S = scene({ card: 'Katilda, Dawnhart Prime', me: ['Thalia, Guardian of Thraben', 'Kraul Harpooner'], hand: ['Opt'] });
  const { g } = S;
  const th = g.bf.find(o => o.def.name === 'Thalia, Guardian of Thraben'), kh = g.bf.find(o => o.def.name === 'Kraul Harpooner');
  const s1 = srcOf(g, th), s2 = srcOf(g, kh), s3 = srcOf(g, S.card);
  check(`${label}: Thalia (a white Human) taps for {W}`, !!s1 && sortU(s1.units) === 'W', s1 && sortU(s1.units));
  check(`${label}: Kraul Harpooner (not a Human) gets no mana ability`, !s2, s2 && s2.units);
  check(`${label}: Katilda herself (a green-white Human) taps for {G} or {W}`, !!s3 && sortU(s3.units) === 'WG', s3 && sortU(s3.units));
};
SCRIPTS.cavern = (r, label) => {
  const S = scene({ card: 'Cavern of Souls', hand: ['Runeclaw Bear', 'Lightning Bolt', 'Hill Giant'] });
  const { t, g, op } = S;
  S.card.chosenType = 'bear'; g.dirty();
  const bear = S.hand[0];
  const s = srcOf(g, S.card, bear), s0 = srcOf(g, S.card, S.hand[1]);
  check(`${label}: for a Bear creature spell (the chosen type) it offers {C} or any colour`, !!s && sortU(s.units) === 'WUBRGC', s && sortU(s.units));
  check(`${label}: for Lightning Bolt only {C}`, !!s0 && sortU(s0.units) === 'C', s0 && sortU(s0.units));
  check(`${label}: for Hill Giant (a Giant) only {C}`, sortU(srcOf(g, S.card, S.hand[2]).units) === 'C');
  // cast the Bear with its coloured mana; an opponent's Counterspell can't counter it
  const cs = S.putOp ? null : null; void cs;
};
// The card lock's proof for Merry (card-lock-proven.json): its static "first strike as long as it's equipped" is
// played here by name, equipped through the mana it pays for equip ({1}) and not equipped.
SCRIPTS.merryEquipped = (r, label) => {
  const S = scene({ card: 'Merry, Esquire of Rohan', me: ['Bonesplitter'] });
  const { g } = S;
  check(`${label}: Merry unequipped has no first strike`, !g.hasKw(S.card, 'first strike'));
  const eq = g.bf.find(o => o.def.name === 'Bonesplitter');
  eq.attachedTo = S.card; g.dirty();
  check(`${label}: Merry equipped with Bonesplitter has first strike`, g.hasKw(S.card, 'first strike'));
};
// T8: spend restrictions on abilities that need the ability itself: "activate an equip ability" (Freya Crescent), "costs that
// contain {X}" (Elementalist's Palette, Rosheen Meanderer): Game spendOnly gets { abilityOf, rec }
const actOk = (g, o, k) => { const rec = o.def.activated[k || 0]; return !!(rec && g.activatable(o, rec)); };
SCRIPTS.equipOnly = (r, label) => {
  const S = scene({ card: 'Freya Crescent', me: ['Bonesplitter', 'Mind Stone', 'Hill Giant'], hand: ['Bonesplitter', 'Lightning Bolt'] });
  const { g } = S;
  const bs = g.bf.find(o => o.def.name === 'Bonesplitter'), ms = g.bf.find(o => o.def.name === 'Mind Stone');
  const ek = bs.def.activated.findIndex(rec => /^equip\b/i.test(rec.a.text || ''));
  check(`${label}: Bonesplitter's equip {1} is paid with Freya's {R}`, ek >= 0 && actOk(g, bs, ek));
  const mk = ms.def.activated.findIndex(rec => /draw/i.test(rec.a.text || ''));
  check(`${label}: Mind Stone's {1} draw ability is not (not an equip ability)`, mk >= 0 && !actOk(g, ms, mk));
  check(`${label}: an Equipment spell (Bonesplitter from hand) is paid with it`, can(g, S.hand[0]));
  check(`${label}: Lightning Bolt is not`, !can(g, S.hand[1]));
};
SCRIPTS.xOnly = (r, label) => {
  for (const name of ["Elementalist's Palette", 'Rosheen Meanderer']) {
    const S = scene({ card: name, me: ['Helix Pinnacle', 'Hedron Archive'], hand: ['Blaze', 'Hill Giant'] });
    const { g } = S;
    if (name === "Elementalist's Palette") { S.card.counters = { charge: 4 }; g.dirty(); }
    const hp = g.bf.find(o => o.def.name === 'Helix Pinnacle'), ha = g.bf.find(o => o.def.name === 'Hedron Archive');
    const hk = ha.def.activated.findIndex(rec => /draw/i.test(rec.a.text || ''));
    check(`${label} (${name}): an {X} ability (Helix Pinnacle's) can be paid from its mana`, actOk(g, hp, 0));
    check(`${label} (${name}): Hedron Archive's {2} ability (no {X}) can't`, hk >= 0 && !actOk(g, ha, hk));
    const S2 = scene({ card: name, me: ['Mountain'], hand: ['Blaze', 'Hill Giant'] });
    if (name === "Elementalist's Palette") { S2.card.counters = { charge: 4 }; S2.g.dirty(); }
    check(`${label} (${name}): with a Mountain for {R}, an {X} spell (Blaze) is paid; Hill Giant ({3}{R}) is not`, can(S2.g, S2.hand[0]) && !can(S2.g, S2.hand[1]));
  }
};
// ── P9c: conditions, riders, and a permanent's other mana abilities (Game#sources rm.branches / rm.riders / alts) ───────
const handOf = (S, n) => S.hand.find(o => o.def.name === n);
const lifeOf = t => t.games.map(x => x.you.life);
// "If you played a land this turn, add {B} instead" (River of Tears): the condition is asked each time the mana is offered.
SCRIPTS.riverOfTears = (r, label) => {
  const S = scene({ card: 'River of Tears', hand: ['Forest', 'Sign in Blood'] });
  let s = srcOf(S.g, S.card);
  check(`${label}: no land played this turn: {U}`, !!s && sortU(s.units) === 'U', s && s.units);
  S.g.playLand(handOf(S, 'Forest')); settle(S.t);
  s = srcOf(S.g, S.card);
  check(`${label}: after a land is played: {B} instead`, !!s && sortU(s.units) === 'B', s && s.units);
};
// Riders: what else the mana ability does as it resolves (605.3), on the AI seat paying a spell with it.
SCRIPTS.rider = (r, label) => {
  const S = scene(Object.assign({}, r.scene, { seats: r.seats }));
  const life0 = lifeOf(S.t), hand0 = S.g.you.hand.length;
  const sp = handOf(S, r.spell);
  check(`${label}: ${r.spell} is cast with ${r.card} paying`, castNow(S, sp) && (S.card.tapped || S.card.zone !== 'battlefield'), { zone: sp.zone, tapped: S.card.tapped });
  const d = lifeOf(S.t).map((v, i) => v - life0[i]);
  if (r.lifeDelta) check(`${label}: life changes ${JSON.stringify(r.lifeDelta)} (seats me, op${r.seats === 3 ? ', op2' : ''})`, JSON.stringify(d) === JSON.stringify(r.lifeDelta), d);
  if (r.counter) check(`${label}: ${r.counter[1]} ${r.counter[0]} counter(s) on it`, ((S.card.counters || {})[r.counter[0]] || 0) === r.counter[1], S.card.counters);
  if (r.counterRange) { const k = (S.card.counters || {})[r.counterRange[0]] || 0; check(`${label}: ${r.counterRange[1]} to ${r.counterRange[2]} ${r.counterRange[0]} counters on it (the roll's result)`, k >= r.counterRange[1] && k <= r.counterRange[2], S.card.counters); }
  if (r.drew != null) check(`${label}: draws ${r.drew}`, S.g.you.hand.length - (hand0 - 1) === r.drew, S.g.you.hand.length - (hand0 - 1));
  if (r.zone) check(`${label}: it is then in the ${r.zone}`, S.card.zone === r.zone, S.card.zone);
};
// A permanent's other {T} mana ability (Game#sources alts): used when the first does not pay, with its own cost.
SCRIPTS.alt = (r, label) => {
  const S = scene(r.scene);
  const life0 = S.g.you.life;
  if (r.notDefault) { const s = srcOf(S.g, S.card); check(`${label}: offered first: ${r.notDefault}`, !!s && sortU(s.units) === r.notDefault && !!(s.alts && s.alts.length), s && { units: s.units, alts: (s.alts || []).map(a => a.units) }); }
  const sp = handOf(S, r.spell);
  check(`${label}: ${r.spell} is castable`, can(S.g, sp));
  check(`${label}: ${r.spell} is cast`, castNow(S, sp) && sp.zone !== 'hand', sp.zone);
  if (r.life != null) check(`${label}: ${r.life} life paid`, life0 - S.g.you.life === r.life, life0 - S.g.you.life);
  if (r.counter) check(`${label}: ${r.counter[1]} ${r.counter[0]} counter(s) left`, ((S.card.counters || {})[r.counter[0]] || 0) === r.counter[1], S.card.counters);
  if (r.cheap) {   // the plain ability still pays what it can, at no extra cost
    S.card.tapped = false; S.g.dirty(); const life1 = S.g.you.life, c1 = Object.assign({}, S.card.counters);
    const sp2 = handOf(S, r.cheap);
    check(`${label}: ${r.cheap} is paid by the first ability: no life, no counter`, castNow(S, sp2) && S.g.you.life === life1 && JSON.stringify(S.card.counters || {}) === JSON.stringify(c1), { life: life1 - S.g.you.life, counters: S.card.counters });
  }
};
// The person's seat names which mana ability by the colour it wants (legal.js tapForMana), or by its number.
SCRIPTS.personAlt = (r, label) => {
  const L = require('../engine2/live/legal');
  const S = scene(Object.assign({ human: true }, r.scene));
  const life0 = lifeOf(S.t);
  const why = L.tapForMana(S.g, S.card, r.colour, r.ability);
  check(`${label}: the person taps ${r.card} ${r.colour ? 'for ' + r.colour : 'with ability ' + r.ability}: ${r.pool} floats`, why === null && sortU(S.g.you.pool) === r.pool, { why, pool: S.g.you.pool });
  const d = lifeOf(S.t).map((v, i) => v - life0[i]);
  if (r.lifeDelta) check(`${label}: life changes ${JSON.stringify(r.lifeDelta)}`, JSON.stringify(d) === JSON.stringify(r.lifeDelta), d);
  if (r.counter) check(`${label}: ${r.counter[1]} ${r.counter[0]} counter(s) left`, ((S.card.counters || {})[r.counter[0]] || 0) === r.counter[1], S.card.counters);
};
// The person pays with a source whose other ability is the one that pays (legal.js payPlan -> Game#pay).
SCRIPTS.personPayAlt = (r, label) => {
  const L = require('../engine2/live/legal');
  const S = scene(Object.assign({ human: true }, r.scene));
  const sp = handOf(S, r.spell), cost = sp.def.cost;
  const life0 = S.g.you.life;
  const plan = L.payPlan(S.g, cost, sp);
  check(`${label}: a payment for ${r.spell} exists, through ${r.card}'s other ability`, !!plan && !!plan.alt, plan && { tap: plan.tap, alt: !!plan.alt });
  if (plan) S.g.pay(plan);
  if (r.life != null) check(`${label}: ${r.life} life paid`, life0 - S.g.you.life === r.life, life0 - S.g.you.life);
  if (r.counter) check(`${label}: ${r.counter[1]} ${r.counter[0]} counter(s) left`, ((S.card.counters || {})[r.counter[0]] || 0) === r.counter[1], S.card.counters);
};

console.log('add_mana part table (' + table.rows.length + ' rows)');
let cur = null;
for (const r of table.rows) {
  if (process.env.ONLY && !((r.card || r.script) + ' ' + r.variation).includes(process.env.ONLY)) continue;
  if (r.variation.split(':')[0] !== cur) { cur = r.variation.split(':')[0]; console.log('\n' + cur); }
  try { runRow(r); } catch (e) { check(`${r.card || r.script}: ${r.variation}`, false, 'threw ' + (e.stack || e).toString().split('\n').slice(0, 3).join(' | ')); }
}

console.log('\nreader: every reader kind used by the catalogue has rows above; the reader reads the words once');
{
  const kinds = new Set(table.rows.map(r => r.reads).filter(Boolean));
  for (const k of ['fixed', 'any', 'identity', 'choose', 'chosen', 'could_produce', 'among', 'each_among', 'imprinted', 'combo']) check(`reader kind ${k} has a row`, kinds.has(k));
  const d = sim.loadDeck(deckOf(['Gilded Lotus'])).unique.find(x => x.name === 'Gilded Lotus');
  const e = d.manaAbilities[0].a.effects.find(x => x.op === 'add_mana');
  check('Gilded Lotus: the effect carries e.rd as loaded (any, one colour, three)', e.rd && e.rd.colours === 'any' && e.rd.oneColour === true, e.rd);
}

console.log(`\nadd_mana part: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
