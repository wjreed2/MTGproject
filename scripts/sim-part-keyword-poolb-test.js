#!/usr/bin/env node
'use strict';
// POOLB part test: keyword:hexproof from (rows in sim-part-keyword-p38b-test.js) and the ability words grandeur, fathomless
// descent, paradox (read/ability_word.js: the words under each are read by their own readers). Rows on real cards:
// scripts/fixtures/parts/keyword_poolb.json (cards keyword-poolb-cards.json), run by scripts/sim-part-p26-run.js.
const path = require('path');
const sim = require('../engine2/sim');
const AW = require('../engine2/sim/read/ability_word');
const fx = require('./fixtures/parts/keyword-poolb-cards.json').cards;
const table = require(process.argv[2] ? path.resolve(process.argv[2]) : './fixtures/parts/keyword_poolb.json');
let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const extra = {
  pt(c, st) {
    const out = []; let ok = true;
    for (const [k, v] of Object.entries(st.pt)) {
      const o = c.refOf(k); if (!o) { ok = false; out.push(k + ' missing'); continue; }
      const ch = (o.home || c.split(k).g).chars(o); const m = /^=(\d+)\/(\d+)$/.exec(v);
      if (ch.power !== +m[1] || ch.toughness !== +m[2]) { ok = false; out.push(`${k} ${ch.power}/${ch.toughness} want ${v}`); }
    }
    return { ok, det: out.join('; ') };
  },
  canAct(c, st) {
    const out = []; let ok = true;
    for (const [k, want] of Object.entries(st.canAct)) {
      const o = c.refOf(k), g = o && (o.home || c.split(k).g);
      for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
      const rec = o.def.activated[st.k || 0]; const got = !!g.activatable(o, rec); g.you.pool.length = 0;
      if (got !== want) { ok = false; out.push(k + ' ' + got); }
    }
    return { ok, det: out.join('; ') };
  },
  // can this seat cast a Lightning Bolt from its hand now (its own turn, mana enough)?
  canCast(c, st) {
    const out = []; let ok = true;
    for (const [seat, want] of Object.entries(st.canCast)) {
      const g = c.G(seat); const was = c.t.active;   // ('this turn' is keyed by the active player: not changed)
      const b = g.you.hand.concat(g.you.library).find(o => o.def.name === 'Lightning Bolt');
      if (!b) { ok = false; out.push(seat + ' has no Lightning Bolt'); continue; }
      if (b.zone !== 'hand') { g.you.library.splice(g.you.library.indexOf(b), 1); g.you.hand.push(b); b.zone = 'hand'; }
      for (let i = 0; i < 4; i++) g.you.pool.push('WUBRG');
      const got = !!g.castable(b, 'hand'); g.you.pool.length = 0; c.t.active = was;
      if (got !== want) { ok = false; out.push(seat + ' ' + got); }
    }
    return { ok, det: out.join('; ') };
  },
  tokpt(c, st) { const out = []; let ok = true; for (const [seat, v] of Object.entries(st.tokpt)) { const g = c.G(seat); const tk = g.bf.filter(o => o.isToken); const m = /^=(\d+)\/(\d+)$/.exec(v); const bad = tk.filter(o => { const ch = g.chars(o); return ch.power !== +m[1] || ch.toughness !== +m[2]; }); if (!tk.length || bad.length) { ok = false; out.push(seat + ' ' + tk.map(o => g.chars(o).power + '/' + g.chars(o).toughness).join(',')); } } return { ok, det: out.join('; ') }; },
  // prowl (702.76): a creature of these types dealt combat damage to a player this turn (what Game's combat damage records)
  prowlBy(c, st) { const g = c.G(st.seat); g.prowlKey = g.turnKey; g.prowlSubs = new Set(st.subs); },
  nextTurn(c, st) { const g = c.G(st.seat); g.turnKey = g.turnKey + 'n'; },
  prowlable(c, st) {
    const out = []; let ok = true;
    for (const [k, want] of Object.entries(st.prowlable)) {
      const [seat, name] = k.split(':'), g = c.G(seat); let o = g.you.hand.find(x => x.def.name === name); if (!o) o = c.put(k, 'hand');
      for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
      const got = !!g.castable(o, 'prowl'); g.you.pool.length = 0;
      if (got !== want) { ok = false; out.push(k + ' ' + got); }
    }
    return { ok, det: out.join('; ') };
  },
  // endure: exactly one of N +1/+1 counters on the card or one N/N white Spirit token
  endured(c, st) { const o = c.refOf(st.endured.card), g = c.G(st.endured.card.split(':')[0]); const k = (o && o.counters && o.counters['+1/+1']) || 0; const sp = g.bf.filter(x => x.isToken && /spirit/i.test(x.def.name)); const n = st.endured.n; const ok = (k === n && !sp.length) || (k === 0 && sp.length === 1 && g.chars(sp[0]).power === n && g.chars(sp[0]).toughness === n); return { ok, det: { counters: k, spirits: sp.map(x => g.chars(x).power + '/' + g.chars(x).toughness) } }; },
  // the AI seat picks the Spirit option (the token mode) of a choice
  spirit(c, st) { const g = c.G(st.seat); g.pilot.chooseModes = (gg, e) => { const i = e.modes.options.findIndex(l => [].concat(l).some(x => x && x.op === 'create_token')); return [i]; }; },
  // the card is this seat's commander, in the command zone (eminence)
  asCommander(c, st) { const [seat, name] = st.card.split(':'), g = c.G(seat); const o = ['library', 'hand', 'graveyard', 'command'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!o) throw new Error('not in deck: ' + st.card); if (o.zone !== 'command') { g.you[o.zone].splice(g.you[o.zone].indexOf(o), 1); g.you.command.push(o); o.zone = 'command'; } o.isCommander = true; g.commander = o; g.dirty(); },
  begin(c, st) { const g = c.G(st.seat || 'me'); c.aimPilot(g, st); c.t.active = g; g.emit('begin_combat'); c.settle(); },
  combat(c, st) { const g = c.G(st.seat || 'me'); c.t.active = g; g.pilot.chooseAttackers = (gg) => gg.bf.filter(o => gg.isCreature(o) && !o.sick); g.combatPhase(); c.settle(); },
  castWith(c, st) { const x = st.castWith, [seat, name] = x.card.split(':'), g = c.G(seat); let o = g.you.hand.find(y => y.def.name === name); if (!o) o = c.put(x.card, 'hand'); c.t.active = g; g.you.pool.length = 0; g.you.pool.push(...x.pool); const got = !!g.castable(o, 'hand'); g.you.pool.length = 0; return { ok: got === x.want, det: got }; },
  carried(c, st) { const o = c.refOf(st.carried); const h = o && o.attachedTo; return { ok: !!(h && h.isToken && /hero/i.test(h.def.name)), det: h ? h.def.name : 'unattached' }; },
  // cast a flashback card from its owner's graveyard (castFrom 'graveyard')
  flashback(c, st) {
    const { g } = c.split(st.card); c.aimPilot(g, st);
    const o = c.put(st.card, 'graveyard'); c.t.active = g;
    if (st.aim && !/^player:/.test(st.aim)) { const x = c.refOf(st.aim); g.pilot.chooseAnyTarget = () => ({ obj: x }); }   // the AI seat does not take aim for 'any target'
    for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
    const info = g.castable(o, 'flashback'); if (!info) throw new Error('not castable by flashback: ' + st.card);
    g.cast(o, info); g.you.pool.length = 0; c.settle();
  },
};
console.log('reader: the words under each POOLB ability word are read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const used = new Set(table.rows.filter(r => !r.tail).map(r => r.card)), tails = new Set(table.rows.filter(r => r.tail).map(r => r.card)); const un = [];
  for (const d of deck.unique) if (used.has(d.name)) for (const [w, u] of AW.unreadOf(d)) un.push(d.name + ' ' + w + ': ' + u);
  for (const d of deck.unique) if (tails.has(d.name)) { require('../engine2/sim/read/keyword').parse(d); const kwU = Object.entries(d.rdKw || {}).filter(([, v]) => v && v.unread); check(`${d.name}: its ability word / keyword is unread (a tail)`, AW.unreadOf(d).length + kwU.length > 0, kwU); }
  check(`${used.size} table cards, no ability word unread`, !un.length, un);
  const def = (text, w) => ({ name: 'A', text, keywords: new Map([[w, null]]), triggers: [], abilities: [] });
  check('fathomless descent: another count is unread', !!AW.unreadLines(def('Fathomless descent — Draw a card for each land card in your graveyard.', 'fathomless descent'), 'fathomless descent'));
  check('grandeur: no activated ability is unread', !!AW.unreadLines(def('Grandeur — Discard another card named A: Draw a card.', 'grandeur'), 'grandeur'));
  check('paradox: no trigger record is unread', !!AW.unreadLines(def('Paradox — Whenever you cast a spell from anywhere other than your hand, draw a card.', 'paradox'), 'paradox'));
}
console.log("doctor's companion (702.124m): two commanders if the other is the Doctor (legendary, creature types exactly Time Lord Doctor)");
{
  const { Table } = require('../engine2/sim/table');
  const row = n => fx.find(c => c.name === n);
  for (const [a, b, ok] of [['Donna Noble', 'The Thirteenth Doctor', true], ['The Tenth Doctor', 'Jamie McCrimmon', true], ['Yasmin Khan', 'The Thirteenth Doctor', true],
    ['Leela, Sevateem Warrior', 'Davros, Dalek Creator', false], ['Romana II', 'Sarah Jane Smith', false], ['The Thirteenth Doctor', 'The Tenth Doctor', false]]) {
    const deck = sim.loadDeck({ name: 'T', commander: a, commander2: b, cards: [a, b, 'Hill Giant'].map(n => Object.assign({}, row(n), { qty: 1, commander: n !== 'Hill Giant' })) });
    const t = new Table([{ deck, name: 'P1', pilot: sim.makePilot({}) }, { deck: sim.loadDeck({ name: 'U', commander: 'Hill Giant', cards: [Object.assign({}, row('Hill Giant'), { qty: 1 })] }), name: 'P2', pilot: sim.makePilot({}) }], { rng: sim.mulberry32(5) });
    const cz = t.games[0].you.command.map(o => o.def.name);
    if (ok) check(`${a} + ${b}: both in the command zone, identity the union`, cz.includes(a) && cz.includes(b) && !!deck.commander2 && [...(deck.commander.colors || []), ...(deck.commander2.colors || [])].every(c => deck.identity.includes(c)), { cz, id: deck.identity });
    else check(`${a} + ${b}: no pair, one commander`, !deck.commander2 && cz.length === 1, cz);
  }
  for (const n of ['Donna Noble', 'Jamie McCrimmon', 'Leela, Sevateem Warrior', 'Romana II', 'Sarah Jane Smith', 'Yasmin Khan', "Graham O'Brien"]) {
    const d = sim.loadDeck({ name: 'x', commander: 'Hill Giant', cards: [Object.assign({}, row(n), { qty: 1 })] }).unique[0];
    check(`${n}: doctor's companion read`, !!(require('../engine2/sim/read/keyword').kw(d, "doctor's companion")), d.rdKw);
  }
}
const { runTable } = require('./sim-part-p26-run');
const f = runTable(table, extra);
console.log(`\nreaders: ${passed} passed, ${failed} failed`);
process.exit(f || failed ? 1 : 0);
