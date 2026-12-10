#!/usr/bin/env node
'use strict';
// Part test P44: card-level restrictions, restriction:<kind> (def.restrictions, the rules the data files on the card itself rather
// than as an effect). Kinds: enters_tapped, cant_be_countered, cast_timing. Table: scripts/fixtures/parts/card_restriction.json, one row per real card and
// set-up; card rows + IR: scripts/fixtures/parts/card_restriction-cards.json (no DB). The reading is engine2/sim/read/restriction.js
// cardRead (r.rd per entry) and entersTappedForm (def.rdr.entersTapped); Game#move / Game#_entersTapped read the fields only.
//
// A row: { v: variation, card, form (what the reader must make of it), seats (2 or 4), me / hand / opp: [names] (my battlefield,
// my hand, every opponent's battlefield), life / oppLife, active ('me' | 'op'), turn, out (opponents eliminated first), person
// (the person's seat answers "pay N life?" with this), how ('play' | 'move' | 'scout' (Sakura-Tribe Scout puts it from the
// hand) | 'farseek' (Farseek puts it tapped)), owner ('op': the card enters under seat 1), tapped (the outcome), paid (life),
// asked (the person was asked), mana (with no other mana, a one-mana green spell is castable from it now) }.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RS = require('../engine2/sim/read/restriction');
const L = require('../engine2/live/legal');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/card_restriction-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/card_restriction.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 2 })) });
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => x.name === name || x.name.split(' // ')[0] === name);

// A scripted person: answers "pay N life so it enters untapped?" with r.person and records the question.
function stubD(answer, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q.what); return q.what === 'pay_life_untapped' ? !!answer : !!q.dflt; },
    askNumber: q => q.dflt || q.min, pickOne: q => q.dflt || 0, ask: (q, map) => map(q.default), choose: q => [].concat(q.dflt || []),
    chooseStack: () => null, priority: () => null,
  };
}

function scene(r) {
  const asked = [], n = r.seats || 2;
  const names = ['me', 'op', 'op2', 'op3'].slice(0, n);
  const mine = [r.card, ...(r.me || []), ...(r.hand || []), ...(r.extra || []), 'Llanowar Elves', 'Sakura-Tribe Scout', 'Farseek'];
  const seats = names.map((nm, i) => ({ deck: sim.loadDeck(deckOf(i === 0 ? mine : [r.card, ...(r.opp || []), ...(r.extra || [])])), name: nm,
    pilot: i === 0 && r.person != null ? makeHumanPilot(stubD(r.person, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = r.turn || 5; x.turnSeq = x.turn; x.turnKey = 'y' + x.turn; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.round = r.turn || 5;
  const [g] = t.games;
  t.active = r.active === 'op' ? t.games[1] : g;
  const put = (h, name, zone) => {
    const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    h.move(ob, zone || 'battlefield'); h.flush(); if ((zone || 'battlefield') === 'battlefield') { ob.sick = false; ob.tapped = false; } return ob;
  };
  for (const nm of r.me || []) put(g, nm);
  for (const nm of r.hand || []) put(g, nm, 'hand');
  for (const h of t.games.slice(1)) for (const nm of r.opp || []) put(h, nm);
  if (r.life != null) g.you.life = r.life;
  if (r.oppLife != null) for (const h of t.games.slice(1)) h.you.life = r.oppLife;
  for (let i = 0; i < (r.out || 0); i++) t.eliminate(t.games[n - 1 - i], 'test');
  for (const h of t.games) h.dirty();
  return { t, g, asked, put };
}

function runRow(r) {
  const tag = `[${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  // The reading: what cardRead / entersTappedForm make of the card's words.
  const d = defOf(r.card);
  if (r.form) {
    const rs = (d.restrictions || []).filter(x => x.kind === (r.k || 'enters_tapped')).map(x => RS.cardRead(x, d));
    const forms = (r.k || 'enters_tapped') === 'enters_tapped' ? (RS.rdr(d).entersTapped || []).map(f => f.kind) : [];
    const got = rs.length ? rs.map(x => x.form) : forms;
    check(`${tag}read as ${r.form}`, got.includes(r.form) || forms.includes(r.form), { got, forms });
    check(`${tag}no entry unread`, rs.every(x => !x.unread), rs.filter(x => x.unread).map(x => x.unread));
  }
  if (r.how === 'read') return;
  if (r.how === 'counter') return counterRow(tag, r);
  if (r.how === 'timing') return timingRow(tag, r);
  const S = scene(r); const { t, g, asked } = S;
  const owner = r.owner === 'op' ? t.games[1] : g;
  const o = ['library', 'hand'].map(z => owner.you[z].find(x => x.def.name === r.card || x.def.name.split(' // ')[0] === r.card)).find(Boolean);
  const l0 = owner.you.life;
  if (r.how === 'scout') {
    // Sakura-Tribe Scout: "{T}: You may put a land card from your hand onto the battlefield." (an effect puts it, untapped)
    if (o.zone !== 'hand') { owner.move(o, 'hand'); owner.flush(); }
    const scout = S.put(g, 'Sakura-Tribe Scout');
    g.pilot.chooseCards = (h, cands) => cands.filter(c => c === o); g.pilot.chooseMay = () => true; g.pilot.chooseLand = () => o;
    const rec = scout.def.activated[0] || null;
    const info = rec && g.activatable(scout, rec);
    if (!info) { check(`${tag}Sakura-Tribe Scout can be activated`, false); return; }
    g.activate(scout, rec, info); g.flush(); t.run && t.run(); t.settle();
  } else if (r.how === 'farseek') {
    // Farseek: "Search your library for a Plains, Island, Swamp, or Mountain card and put it onto the battlefield tapped."
    const fs = owner.you.library.find(x => x.def.name === 'Farseek'); owner.move(fs, 'hand'); owner.flush();
    owner.pilot.chooseSearch = (h, cands) => cands.filter(c => c === o);
    owner.you.pool.push('G', 'G'); owner.dirty();
    const info = owner.castable(fs, 'hand');
    if (!info) { check(`${tag}Farseek castable`, false); return; }
    owner.cast(fs, info); owner.flush(); t.run && t.run(); t.settle(); owner.you.pool.length = 0;
  } else if (r.how === 'move') { owner.move(o, 'battlefield'); owner.flush(); }
  else { if (o.zone !== 'hand') { owner.move(o, 'hand'); owner.flush(); } owner.playLand(o); }
  t.settle();
  check(`${tag}${r.how === 'farseek' ? 'put by Farseek' : r.how === 'scout' ? 'put by Sakura-Tribe Scout' : r.how === 'move' ? 'enters' : 'played'}: ${r.tapped ? 'tapped' : 'untapped'}${r.why ? ' (' + r.why + ')' : ''}`, o.zone === 'battlefield' && !!o.tapped === r.tapped, { zone: o.zone, tapped: o.tapped });
  if (r.paid != null) check(`${tag}${r.paid} life paid`, l0 - owner.you.life === r.paid, l0 - owner.you.life);
  if (r.asked != null) check(`${tag}the person ${r.asked ? 'is' : 'is not'} asked to pay life`, asked.includes('pay_life_untapped') === r.asked, asked);
  if (r.mana != null) {
    // Nothing else makes mana: a one-mana green spell is castable from this land now only if it entered untapped (a tapped
    // land makes no mana the turn it enters; 302.6 / it untaps in its controller's untap step).
    for (const x of owner.bf) if (x !== o && x.def.isLand) x.tapped = true;
    owner.you.pool.length = 0; owner.dirty();
    const elves = owner.you.library.find(x => x.def.name === 'Llanowar Elves') || owner.you.hand.find(x => x.def.name === 'Llanowar Elves');
    if (elves.zone !== 'hand') { owner.move(elves, 'hand'); owner.flush(); }
    t.active = owner; owner.phase = 'main1';
    check(`${tag}${r.mana ? 'its mana pays for Llanowar Elves now' : 'it makes no mana this turn: Llanowar Elves is not castable from it'}`, !!owner.castable(elves, 'hand') === r.mana);
  }
}

// cant_be_countered: the spell (r.spell, default the card) is put on the stack by r.caster; the other seat's counter does nothing
// to it (Table#counter, with the plain note "<name> can't be countered"), and the AI never picks it to counter
// (pilot.chooseStackSpell leaves it out). r.countered: the outcome; r.me / r.opp: permanents in play first.
function counterRow(tag, r) {
  const spell = r.spell || r.card;
  const S = scene(Object.assign({}, r, { me: [], opp: [], card: r.card, hand: [] }));
  const { t, g } = S, op = t.games[1];
  const extra = [].concat(r.me || []).map(n => [g, n]).concat([].concat(r.opp || []).map(n => [op, n]));
  for (const [h, n] of extra) S.put(h, n);
  const cg = r.caster === 'op' ? op : g, other = cg === g ? op : g;
  const o = ['library', 'hand'].map(z => cg.you[z].find(x => x.def.name === spell || x.def.name.split(' // ')[0] === spell)).find(Boolean);
  if (!o) throw new Error('set-up: no ' + spell + ' for ' + cg.name);
  cg.move(o, 'stack'); const item = { kind: 'spell', g: cg, obj: o, label: spell, ctx: {}, resolve() {} };
  t.stack.push(item);
  const aiPick = other.pilot.chooseStackSpell(other, [item]);
  check(`${tag}the AI ${r.countered ? 'would' : 'never'} pick ${spell} to counter`, !!aiPick === r.countered, aiPick && aiPick.label);
  const n0 = (other.log || []).length;
  const did = t.counter(item, other);
  check(`${tag}${spell}${r.caster === 'op' ? " (the opponent's)" : ''} ${r.countered ? 'is countered' : "can't be countered"}`, did === r.countered, did);
  if (!r.countered) check(`${tag}the note says so plainly`, (other.log || []).slice(n0).some(l => /can't be countered/.test(l.text || l)), (other.log || []).slice(n0).map(l => l.text || l));
}

// cast_timing: the table is put in the moment r.at says ({ active: 'me' | 'op', phase, step, blocked, attacked: 'me' | 'other',
// turn }); the card in my hand may be cast then iff r.ok. Refused: Game#castTimingWhy gives the plain reason, the person's seat
// is told it (legal.whyNotCast) and Game#castable is null, so the AI never casts it. Allowed: no timing reason (and, for a card
// with no target, castable with mana in the pool).
function timingRow(tag, r) {
  const S = scene(Object.assign({}, r, { seats: 3, me: [], opp: [], extra: ['Hill Giant'] }));
  const { t, g } = S, a = r.at, ag = a.active === 'op' ? t.games[1] : g;
  const o = g.you.library.find(x => x.def.name === r.card || x.def.name.split(' // ')[0] === r.card); g.move(o, 'hand'); g.flush();
  for (const x of t.games) { x.turn = a.turn || 5; x.phase = x === ag ? a.phase : 'opp'; }
  t.active = ag; t.step = a.step || a.phase;
  ag.combatsBegun = a.phase === 'main2' || a.phase === 'end' || a.phase === 'combat' ? 1 : 0;
  ag.combat = null;
  if (a.phase === 'combat') {
    const att = S.put(ag, 'Hill Giant'); att.attacking = true;
    att.defending = { game: a.attacked === 'me' ? g : t.games.find(x => x !== ag && x !== g) };
    ag.combat = { attackers: a.step && a.step !== 'combat' ? [att] : [], index: 0 };
    if (a.step && a.step !== 'combat') ag.combat.declared = [att];
    if (a.blocked) ag.combat.blocked = new Set();
  }
  const rec = (o.def.restrictions || []).find(x => x.kind === 'cast_timing');
  const why = g.castTimingWhy(rec, o.def.name);
  const when = JSON.stringify(a);
  if (r.ok) {
    check(`${tag}may be cast ${r.why || when}`, !why, why);
    if (r.free) { g.you.pool.push(...'WWUUBBRRGGCCCCCC'); g.dirty(); check(`${tag}castable then (mana in the pool)`, !!g.castable(o, 'hand'), L.whyNotCast(g, o, 'hand')); g.you.pool.length = 0; }
  } else {
    check(`${tag}refused ${r.why || when}: "${why}"`, !!why && /can be cast only|can't be cast during/.test(why), why);
    g.you.pool.push(...'WWUUBBRRGGCCCCCC'); g.dirty();
    check(`${tag}the person is told so`, L.whyNotCast(g, o, 'hand') === why, L.whyNotCast(g, o, 'hand'));
    check(`${tag}not castable, so the AI never casts it`, !g.castable(o, 'hand'));
    g.you.pool.length = 0;
  }
}

for (const r of table.rows) {
  try { runRow(r); } catch (e) { check(`[${r.v}] ${r.card}: ran`, false, e.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
