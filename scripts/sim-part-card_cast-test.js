#!/usr/bin/env node
'use strict';
// Part test P44c: card-level restrictions read by engine2/sim/read/restriction.js cardRead (r.rd per def.restrictions entry), kinds
// verified here: cast_only_if, cant_untap, players_cant, max_one_spell (more kinds append their rows to the same table). Table: scripts/fixtures/parts/card_cast.json; card
// rows + IR: scripts/fixtures/parts/card_cast-cards.json (no DB). The engine decides from the fields only (Game#castOnlyIfWhy,
// Game#castable, legal.whyNotCast).
//
// A row: { v: variation, k: kind, card, form (what the reader must make of it), how ('read' | 'cast' | 'timing'), me / opp: [names]
// (my battlefield, every opponent's battlefield), set: { spells (spells I cast this turn before it), died (creatures died this
// turn), oppLost (an opponent lost this much life this turn), selfLost (the caster did), turn }, who ('op': the card is in seat 1's hand, the rule binds its
// caster), ok (it may be cast now), cast (also cast it with mana in the pool and see it resolve), at (timing rows: the moment) }.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RS = require('../engine2/sim/read/restriction');
const L = require('../engine2/live/legal');
const fx = require('./fixtures/parts/card_cast-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/card_cast.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const same = (a, n) => a === n || a.split(' // ')[0] === n;
const row = name => { const c = fx.find(x => same(x.name, name)); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 2 })) });
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => same(x.name, name));

function scene(r) {
  const n = r.seats || 3, names = ['me', 'op', 'op2', 'op3'].slice(0, n);
  const seats = names.map((nm, i) => ({ deck: sim.loadDeck(deckOf([r.card, ...(i === 0 ? r.me || [] : r.opp || []), ...(r.extra || []), 'Hill Giant'])), name: nm, pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  const turn = (r.set && r.set.turn) || 5;
  for (const x of t.games) { x.turn = turn; x.turnSeq = turn; x.turnKey = 'y' + turn; x.phase = 'opp'; x.you.drawnThisTurn = 1; }
  t.round = turn;
  const [g] = t.games;
  t.active = g; g.phase = 'main1'; t.step = 'main1';
  const put = (h, name, zone) => {
    const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => same(x.def.name, name))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    h.move(ob, zone || 'battlefield'); h.flush(); if ((zone || 'battlefield') === 'battlefield') { ob.sick = false; ob.tapped = false; } return ob;
  };
  for (const nm of r.me || []) put(g, nm);
  for (const h of t.games.slice(1)) for (const nm of r.opp || []) put(h, nm);
  for (const h of t.games) h.dirty();
  return { t, g, put };
}

function readRow(tag, r) {
  const d = defOf(r.card);
  const rs = (d.restrictions || []).filter(x => x.kind === r.k).map(x => RS.cardRead(x, d));
  check(`${tag}read as ${r.form}`, rs.some(x => x.form === r.form), rs.map(x => x.form || x.unread));
  check(`${tag}no entry unread`, rs.length && rs.every(x => !x.unread), rs.filter(x => x.unread).map(x => x.unread));
}

function castRow(tag, r) {
  const S = scene(r), { t, g } = S;
  const cg = r.who === 'op' ? t.games[1] : g;
  if (r.who === 'op') { t.active = cg; g.phase = 'opp'; cg.phase = 'main1'; }
  const s = r.set || {};
  if (s.spells) cg.you.spellsThisTurn = s.spells;
  if (s.died) cg.diedThisTurn = s.died;
  if (s.selfLost) cg.markLoss(s.selfLost);
  if (s.oppLost) { const o = t.games.find(x => x !== cg); o.markLoss(s.oppLost); }
  const o = S.put(cg, r.card, 'hand');
  const rec = (o.def.restrictions || []).find(x => x.kind === r.k);
  const why = cg.castOnlyIfWhy(rec, o);
  const pool = () => { cg.you.pool.push(...'WWWUUUBBBRRRGGGCCCCCCCC'); cg.dirty(); };
  if (r.ok) {
    check(`${tag}may be cast now`, !why, why);
    pool();
    const info = cg.castable(o, 'hand');
    check(`${tag}castable (mana in the pool)`, !!info, L.whyNotCast(cg, o, 'hand'));
    if (r.cast && info) {
      cg.cast(o, info);
      check(`${tag}cast and resolved`, o.zone === (o.def.isPermanent ? 'battlefield' : 'graveyard'), o.zone);
    }
  } else {
    check(`${tag}refused: "${why}"`, !!why && /not now|needs a legal choice|can be cast only|can't be cast during/.test(why), why);
    pool();
    const said = L.whyNotCast(cg, o, 'hand');
    check(`${tag}the person is told so`, said === why, said);
    check(`${tag}not castable, so the AI never casts it`, !cg.castable(o, 'hand'));
  }
}

// timing rows: the moment r.at = { phase, step, attacked: 'me' | 'other' } on an opponent's turn (as P44's cast_timing table).
function timingRow(tag, r) {
  const S = scene(r), { t, g } = S, a = r.at, ag = t.games[1];
  const o = S.put(g, r.card, 'hand');
  for (const x of t.games) x.phase = x === ag ? a.phase : 'opp';
  t.active = ag; t.step = a.step || a.phase; ag.combatsBegun = a.phase === 'combat' ? 1 : 0; ag.combat = null;
  if (a.phase === 'combat') {
    const att = S.put(ag, 'Hill Giant'); att.attacking = true;
    att.defending = { game: a.attacked === 'me' ? g : t.games[2] };
    ag.combat = { attackers: [att], index: 0, declared: [att] };
  }
  const rec = (o.def.restrictions || []).find(x => x.kind === r.k);
  const why = g.castOnlyIfWhy(rec, o);
  g.you.pool.push(...'WWWUUUBBBRRRGGGCCCCCCCC'); g.dirty();
  if (r.ok) { check(`${tag}may be cast ${JSON.stringify(a)}`, !why, why); check(`${tag}castable then`, !!g.castable(o, 'hand'), L.whyNotCast(g, o, 'hand')); }
  else {
    check(`${tag}refused ${JSON.stringify(a)}: "${why}"`, !!why, why);
    check(`${tag}the person is told so`, L.whyNotCast(g, o, 'hand') === why, L.whyNotCast(g, o, 'hand'));
    check(`${tag}not castable, so the AI never casts it`, !g.castable(o, 'hand'));
  }
}

// cant_untap rows: r.card enters under r.owner ('me' default | 'op'); r.me / r.opp other permanents; r.attach: [aura, host, host's
// side] attaches an Aura to a creature; r.counter: { kind, n } on the card; r.gone: the card leaves before the step; r.noTokens: tokens its entering made are removed. Everything
// is tapped, then r.step's ('me' | 'op') untap step runs: r.held (names on the stepping side that stay tapped), r.free (that untap).
function untapRow(tag, r) {
  const S = scene(Object.assign({}, r, { me: [], opp: [], extra: [...(r.me || []), ...(r.opp || [])] })), { t, g } = S, op = t.games[1];
  const side = w => (w === 'op' ? op : g);
  const src = S.put(side(r.owner), r.card);
  for (const nm of r.me || []) S.put(g, nm);
  for (const nm of r.opp || []) S.put(op, nm);
  if (r.attach) { const host = side(r.attach[1]).bf.find(o => same(o.def.name, r.attach[0])); src.attachedTo = host; }
  if (r.counter) { src.counters = src.counters || {}; src.counters[r.counter.kind] = r.counter.n; }
  if (r.noTokens) for (const h of t.games) for (const o of h.bf.filter(x => x.isToken)) h.move(o, 'graveyard');   // Alirios's own Reflection
  if (r.gone) side(r.owner).move(src, 'graveyard');
  for (const h of t.games) { for (const o of h.bf) o.tapped = true; h.dirty(); }
  const sg = side(r.step || 'me'); sg.untapStep();
  const find = nm => sg.bf.find(o => same(o.def.name, nm));
  for (const nm of r.held || []) check(`${tag}${nm} stays tapped`, find(nm) && find(nm).tapped, find(nm) && 'untapped');
  for (const nm of r.free || []) check(`${tag}${nm} untaps`, find(nm) && !find(nm).tapped);
}

// lock rows (players_cant / max_one_spell): r.card on r.owner's battlefield ('me' | 'op'); r.actor ('me' | 'op') tries r.act:
// 'draw' (draws a card: r.ok = it draws), 'gain' (gains 3 life), 'cast' (casts Opt with mana in the pool on r.turnOf's turn
// ('me' | 'op'), after r.casts spells this turn). Refused casts: the plain reason (Table#cantCastWhy) goes to the person
// (legal.whyNotCast) and Game#castable is null, so the AI never casts it.
function lockRow(tag, r) {
  const S = scene(Object.assign({}, r, { me: [], opp: [], extra: ['Opt', 'Think Twice'].concat(r.spell ? [r.spell] : []) })), { t, g } = S, op = t.games[1];
  const side = w => (w === 'op' ? op : w === 'op2' ? t.games[2] : g);
  const a = side(r.actor);
  // T73 r.from: the zone the spell is cast from ('graveyard': Think Twice by flashback; 'command': the commander)
  // T93 r.from 'exile' (Opt in exile: the lock's refusal is asked; nothing gives it a permission), r.spell (cast it from the hand
  // instead of Opt), r.lands (that many Forests on the actor's battlefield), r.combat (the turn's player is in combat), r.x (the
  // most X Game#castable leaves the spell)
  const mode = r.from === 'graveyard' ? 'flashback' : r.from === 'command' ? 'command' : r.from === 'exile' ? 'exile' : 'hand';
  const o = r.act !== 'cast' ? null : r.from === 'command' ? a.you.command.find(x => x.isCommander) : r.from === 'graveyard' ? S.put(a, 'Think Twice', 'graveyard') : r.from === 'exile' ? S.put(a, 'Opt', 'exile') : S.put(a, r.spell || 'Opt', 'hand');
  for (let i = 0; i < (r.lands || 0); i++) S.put(a, 'Forest');      // first: Colfenor's Plans exiles the top of the library
  const src = S.put(side(r.owner), r.card);
  if (r.equipped) src.attachedTo = S.put(side(r.owner), 'Hill Giant');   // T73: an Equipment attached to its controller's creature
  for (const h of t.games) h.dirty();
  if (r.act === 'draw') { const n = a.you.hand.length; a.draw(1); check(`${tag}${r.ok ? 'draws' : 'draws nothing'}`, (a.you.hand.length - n) === (r.ok ? 1 : 0), a.you.hand.length - n); return; }
  if (r.act === 'gain') { const l = a.you.life; a.gainLife(3); check(`${tag}${r.ok ? 'gains 3 life' : 'gains no life'}`, (a.you.life - l) === (r.ok ? 3 : 0), a.you.life - l); return; }
  const tg = side(r.turnOf || r.actor);
  for (const x of t.games) x.phase = x === tg ? 'main1' : 'opp';
  t.active = tg; t.step = 'main1';
  if (r.combat) { tg.phase = 'combat'; tg.combat = { attackers: [], index: 1 }; t.step = 'combat'; }
  if (r.casts) { const k = t.turnId(); a.turnCastLog = { key: k, list: Array.from({ length: r.casts }, () => o.def) }; }
  a.you.pool.push(...'WWWUUUBBBRRRGGGCCCC'); a.dirty();
  const why = t.cantCastWhy(a, o), nm = o.def.name + (r.from ? ' from ' + r.from : '');
  if (r.ok) { check(`${tag}may cast ${nm}`, !why, why); const info = a.castable(o, mode); check(`${tag}castable`, !!info, L.whyNotCast(a, o, mode)); if (r.x != null) check(`${tag}X at most ${r.x}`, info && info.x === r.x, info && info.x); }
  else {
    check(`${tag}refused: "${why}"`, !!why, why);
    check(`${tag}the person is told so`, String(L.whyNotCast(a, o, mode) || '').includes(why), L.whyNotCast(a, o, mode));
    check(`${tag}not castable, so the AI never casts it`, !a.castable(o, mode));
  }
}

// proof rows (card-lock-proven.json: Aclazotz, Deepest Betrayal): r.card on my battlefield dies (destroyed); r.back: it returns as its back face.
function diesRow(tag, r) {
  const S = scene(Object.assign({}, r, { me: [], opp: [] })), { t, g } = S;
  const o = S.put(g, r.card);
  g.destroy ? g.destroy(o) : g.move(o, 'graveyard'); g.flush(); t.settle && t.settle(); while (t.stack && t.stack.length) t.resolveTop ? t.resolveTop() : t.stack.pop();
  const back = g.bf.find(x => x.def.name === r.back);
  check(`${tag}dies and returns as ${r.back}`, !!back && back.tapped, g.bf.map(x => x.def.name));
}

function runRow(r) {
  const tag = `[${r.k} ${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  if (r.form) readRow(tag, r);
  if (r.how === 'cast') return castRow(tag, r);
  if (r.how === 'timing') return timingRow(tag, r);
  if (r.how === 'untap') return untapRow(tag, r);
  if (r.how === 'lock') return lockRow(tag, r);
  if (r.how === 'dies') return diesRow(tag, r);
}

for (const r of table.rows) {
  try { runRow(r); } catch (e) { check(`[${r.k} ${r.v}] ${r.card}: ran`, false, e.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
