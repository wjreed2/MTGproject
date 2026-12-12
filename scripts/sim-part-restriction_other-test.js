#!/usr/bin/env node
'use strict';
// Part test P54: restriction:other, the card-level restrictions the data files with no kind (def.restrictions entries of kind
// 'other'). read/restriction.js otherCard reads each entry into a form: a restatement read by another part ('by': an additional
// or alternative cost line, read/cost.js; "Enchant …", the enchant keyword; "Activate only …", read/activated.js; a keyword line
// or its reminder; the words of one of the card's own effects; an opening-hand replacement), a deck-building rule ('deck': no
// part in a game), "You have no maximum hand size" (Game#noMaxHand), a table lock (Table#locksOn) or an attack / block rule
// (rd.blk / att / mblk, Table#cardRules). This test checks each form on real cards, and that the game obeys the rule where it
// decides: the AI (castable / activatable / canBlock / declareBlocks) and the person's seat (legal.js whyNotCast /
// whyNotAbility, Table#cantBlockWhy / blockSetWhy: refused with the card's own words).
// Table: scripts/fixtures/parts/restriction_other.json; cards: scripts/fixtures/parts/restriction_other-cards.json (no DB).
// A row: { v, card, form, unread?, how: 'read' | 'cast' | 'activate' | 'hand' | 'pair' | 'set' | 'gain', … }.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RS = require('../engine2/sim/read/restriction');
const L = require('../engine2/live/legal');
const fx = require('./fixtures/parts/restriction_other-cards.json').cards;
const table = require('./fixtures/parts/restriction_other.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 4 })) });
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => same({ def: x }, name));

function scene(r) {
  const mine = (r.me || []).concat(r.card, Object.keys(r.spells || {})), theirs = (r.op || []).concat(r.card);
  const seats = [0, 1, 2, 3].slice(0, r.seats || 2).map(i => ({ deck: sim.loadDeck(deckOf(i === 0 ? mine : theirs)), name: 's' + i, pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  const [g, h] = t.games;
  t.active = r.theirTurn ? h : g;
  const put = (G, name) => {
    const ob = ['library', 'hand', 'graveyard'].map(z => G.you[z].find(x => same(x, name))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    G.move(ob, 'battlefield'); G.flush(); ob.sick = false; ob.tapped = false; return ob;
  };
  const objs = { me: {}, op: {} };
  for (const n of r.me || []) objs.me[n] = put(g, n);
  for (const n of r.op || []) objs.op[n] = put(h, n);
  const find = n => objs.op[n] || objs.me[n];
  for (const G of t.games) G.dirty();
  return { t, g, h, find, put };
}
const inHand = (G, name) => { const o = ['library', 'hand'].map(z => G.you[z].find(x => same(x, name))).find(Boolean); if (o.zone !== 'hand') { G.move(o, 'hand'); G.flush(); } return o; };
const lands = (G, n, land) => { for (let i = 0; i < n; i++) { const o = G.you.library.find(x => x.def.name === land); G.move(o, 'battlefield'); G.flush(); o.tapped = false; o.sick = false; } };

function runRow(r) {
  const tag = `[${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  const d = defOf(r.card);
  const rs = (d.restrictions || []).filter(x => x.kind === 'other').map(x => RS.cardRead(x, d));
  if (r.form) check(`${tag}read as ${r.form}`, rs.some(x => (x.form + (x.by ? ':' + x.by : '')) === r.form), rs.map(x => x.form + (x.by ? ':' + x.by : '')));
  check(`${tag}${r.unread ? 'left unread (a tail)' : 'no entry unread'}`, r.unread ? rs.some(x => x.unread) : rs.every(x => !x.unread), rs.map(x => x.unread));
  if (!r.how || r.how === 'read') return;
  const S = scene(r), { t, g, h, find } = S;
  if (r.how === 'cast') {
    // An additional cost restated as a restriction: with nothing to pay it the spell can't be cast (AI and person).
    // "X can't be 0" (form x_min): on the person's seat (r.person, X may be 0) the spell needs mana for X = 1; a row with
    // r.x checks the X the person is offered (legal.js: { min, max }).
    lands(g, r.lands || 3, r.land || 'Swamp');
    if (r.person) g.xMin = 0;   // the person's seat may choose X = 0 (human.js), unless the card says "X can't be 0"
    const o = inHand(g, r.card);
    const info = g.castable(o, 'hand'), why = L.whyNotCast(g, o, 'hand');
    check(`${tag}${r.ok ? 'can' : "can't"} be cast ${r.when || ''}`, !!info === r.ok, why);
    if (r.xMin != null) { const act = L.legalActions(g).find(a => a.type === 'cast' && a.card && a.card.name === o.def.name); check(`${tag}the person is offered X from ${r.xMin}`, !!act && !!act.x && act.x.min === r.xMin, act && act.x); }
    if (!r.ok) check(`${tag}the person is told why${r.why ? ': "' + r.why + '"' : ''}`, !!why && (!r.why || String(why).toLowerCase().includes(r.why.toLowerCase())), why);
    return;
  }
  if (r.how === 'activate') {
    const o = r.who === 'op' ? find(r.card) || S.put(h, r.card) : find(r.card) || S.put(g, r.card);
    const G = o.home, rec = (o.def.activated || [])[r.ab || 0];
    lands(G, r.lands || 0, r.land || 'Swamp');
    if (r.untapped) for (const x of G.bf) x.tapped = false;
    const info = G.activatable(o, rec), why = L.whyNotAbility(G, o, rec);
    check(`${tag}${r.ok ? 'can' : "can't"} be activated ${r.when || ''}`, !!info === r.ok, why);
    if (!r.ok) check(`${tag}the person is told why${r.why ? ': "' + r.why + '"' : ''}`, !!why && (!r.why || String(why).toLowerCase().includes(r.why.toLowerCase())), why);
    return;
  }
  if (r.how === 'opening') {
    // "If this card is in your opening hand, you may begin the game with it on the battlefield" filed as a restriction:
    // read/replacement.js reads it into def.rdReps.openingHand, so Game#openingHandActions puts it onto the battlefield.
    const o = inHand(g, r.card);
    if (r.decline) g.pilot.beginWithWanted = () => false;
    g.openingHandActions(true);
    check(`${tag}${r.decline ? 'stays in hand when the player declines' : 'begins the game on the battlefield'}`, o.zone === (r.decline ? 'hand' : 'battlefield'), o.zone);
    return;
  }
  if (r.how === 'hand') {
    while (g.you.hand.length < 10) { g.move(g.you.library.find(x => !same(x, r.card)), 'hand'); g.flush(); }
    if (r.with) S.put(g, r.card);   // after the hand is full: Body of Knowledge is 0/0 with no cards in hand
    const out = g.cleanupHand();
    check(`${tag}cleanup with 10 cards discards ${r.discards}${r.with ? ' (on the battlefield)' : ' (not out)'}`, out.length === r.discards, out.length);
    return;
  }
  if (r.how === 'gain') {
    for (const n of r.lock || []) S.put(r.lockOp ? h : g, n);
    for (const G of t.games) G.dirty();
    const seat = t.games[r.seat || 0], l0 = seat.you.life;
    seat.gainLife(3);
    check(`${tag}seat ${r.seat || 0} ${r.gains ? 'gains' : 'gains no'} life`, (seat.you.life - l0 === 3) === !!r.gains, seat.you.life - l0);
    return;
  }
  if (r.how === 'lure') {
    // "must be blocked if able" (509.1c): the AI, choosing no blocks, still blocks it with a creature able to.
    t.active = h; h.phase = 'combat';
    const a = find(r.card), b = find(r.blocker), opp = h.opps.find(p => p.game === g);
    g.pilot.chooseBlocks = () => new Map();
    const out = t.declareBlocks(h, new Map([[a, opp]]));
    const bl = (out.get(a) && out.get(a).blockers) || [];
    check(`${tag}${r.blocker} ${r.ok ? 'blocks it though the AI chose no blocks' : 'need not block'}`, bl.includes(b) === r.ok, bl.map(x => x.def.name));
    return;
  }
  if (r.how === 'spend') {
    // the mana's spend rider (read/add_mana.js rdSpendText): only the card's own mana pays; r.spells { name: castable }
    for (const [name, want] of Object.entries(r.spells)) { const o = inHand(g, name); const got = !!g.castable(o, 'hand'); check(`${tag}${name} ${want ? 'can' : "can't"} be cast with its mana`, got === want, got); }
    return;
  }
  if (r.how === 'nocopy') {
    // "This spell / ability can't be copied" (form no_copy): a copy effect makes no copy of it (effects.js copyStackSpell /
    // copyStackAbility); a spell or ability without the rule (r.control) is copied as before. The copier is the other seat (h).
    const E = require('../engine2/sim/effects');
    const item = name => {
      const o = inHand(g, name);
      if (o.def.isCreature && (o.def.activated || []).length) {   // an ability: the creature's first activated ability, on the stack
        S.put(g, name); const rec = o.def.activated[0];
        const it = { kind: 'ability', g, src: o, label: name, effs: rec.a.effects, ctx: { rec, src: o, picked: new Map() } }; t.stack.push(it); return it;
      }
      g.move(o, 'stack'); const it = { kind: 'spell', g, obj: o, label: name, ctx: { picked: new Map() }, effs: [] }; t.stack.push(it); return it;
    };
    for (const [name, want] of [[r.card, false], [r.control, true]]) {
      const it = item(name), n0 = t.stack.length;
      const got = it.kind === 'spell' ? E.copyStackSpell(h, it, 1, 'test') : E.copyStackAbility(h, it, 1, 'may');
      check(`${tag}${name} ${want ? 'is copied (no such rule)' : "can't be copied: no copy is made"}`, !!got === want && (t.stack.length - n0) === (want ? 1 : 0), { got, n: t.stack.length - n0 });
      t.stack.length = 0;
    }
    return;
  }
  if (r.how === 'tax') {
    // an attack tax (Table#attackTax): {N} per creature the active player's opponent (h) attacks the card's controller (g) with
    const got = t.attackTax(h, g), own = t.attackTax(g, h);
    check(`${tag}attacking its controller costs {${r.tax}} per creature`, got === r.tax, got);
    check(`${tag}its controller's own attacks are not taxed`, own === 0, own);
    return;
  }
  if (r.how === 'cantwin') {
    // "your opponents can't win the game" (Table#cantWin) and "you can't lose the game" (Table#cantLose)
    check(`${tag}an opponent can't win the game`, t.cantWin(h) === true, t.cantWin(h));
    check(`${tag}its controller can't lose the game`, !!t.cantLose(g, 'life total 0'), !!t.cantLose(g, 'life total 0'));
    check(`${tag}its controller can still win`, t.cantWin(g) === false, t.cantWin(g));
    return;
  }
  if (r.how === 'pair' || r.how === 'set') {
    // The attacker belongs to the active player (h), the blockers to the defender (g).
    t.active = h; h.phase = 'combat';
    if (r.how === 'pair') {
      const a = find(r.pair[0]), b = find(r.pair[1]);
      const ok = t.canBlock(g, b, h, a), why = t.cantBlockWhy(g, b, h, a);
      check(`${tag}${r.pair[1]} ${r.ok ? 'may' : "can't"} block ${r.pair[0]}`, ok === r.ok, { ok, why });
      if (!r.ok) {
        check(`${tag}the person is told why`, !!why && (!r.why || why.toLowerCase().includes(r.why.toLowerCase())), why);
        const opp = h.opps.find(p => p.game === g);
        g.pilot.chooseBlocks = () => new Map([[a, [b]]]);
        const out = t.declareBlocks(h, new Map([[a, opp]]));
        check(`${tag}the AI's declaration with it is refused`, !(out.get(a) && out.get(a).blockers.includes(b)));
      }
      return;
    }
    const plan = r.set.map(([an, bs]) => [find(an), bs.map(find)]);
    let why = '';
    for (const [a, bs] of plan) why = why || bs.map(b => t.cardBlockWhy(g, b, h, a)).find(Boolean) || t.blockSetWhy(h, a, bs);
    why = why || t.blockAllWhy(g, h, [...new Set([].concat(...plan.map(p => p[1])))]);
    check(`${tag}${r.set.map(([an, bs]) => bs.join(' + ') + ' block ' + an).join(', ')}: ${r.ok ? 'legal' : 'refused'}`, !why === r.ok, why);
    if (!r.ok) {
      check(`${tag}the person is told why`, !!why && (!r.why || why.toLowerCase().includes(r.why.toLowerCase())), why);
      const opp = h.opps.find(p => p.game === g);
      g.pilot.chooseBlocks = () => new Map(plan.map(([a, bs]) => [a, bs.slice()]));
      const out = t.declareBlocks(h, new Map(plan.map(([a]) => [a, opp])));
      const n = [...out.values()].reduce((k, x) => k + x.blockers.length, 0);
      check(`${tag}the AI's declaration is cut to a legal one`, n < [].concat(...plan.map(p => p[1])).length, n);
    }
  }
}

for (const r of table.rows) {
  try { runRow(r); } catch (e) { check(`[${r.v}] ${r.card}: ran`, false, e.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
