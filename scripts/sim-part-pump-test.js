#!/usr/bin/env node
'use strict';
// Part test P2: pump ("<who> gets +N/+N <until …>"). Table: scripts/fixtures/parts/pump.json, one row per real card: a set-up
// and the exact outcome the Oracle text and the Comprehensive Rules give. Card rows + IR: scripts/fixtures/parts/pump-cards.json
// (no DB). The reading is engine2/sim/read/pump.js (e.rd); this test also checks each row's reading has nothing unread.
//
// Steps: put (seat:Card, zone, counters, attach), cast (aim, x, mode), activate (k, aim, x), fire (k: the k-th trigger, evt obj),
// cleanup (the cleanup step), turn (that seat's turn begins: "until your next turn" ends), expect ({ "seat:Card": "P/T" | "dead" }),
// cands ({ who: the seat whose prompt, has: [...], lacks: [...] }: what the last target choice offered).
// Refs: "me:Hill Giant" (seat me / op / op2), "#2" for the second of that name.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const PUMP = require('../engine2/sim/read/pump');
const fx = require('./fixtures/parts/pump-cards.json').cards;
// another table with the same steps (node scripts/sim-part-pump-test.js scripts/fixtures/parts/lock-witness.json)
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/pump.json');
const PUMP_TABLE = !process.argv[2] || /(^|\/)pump\.json$/.test(process.argv[2]);

let passed = 0, failed = 0;
let flagged = null, flaggedHit = 0;
function check(label, cond, detail) {
  if (!cond && flagged) { flaggedHit++; console.log(`  ! FLAGGED ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''} (${flagged})`); return; }
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(BASICS.filter(b => !names.some(n => n.startsWith(b))).map(n => Object.assign({}, row(n), { qty: 12 }))) });
const SEATS = ['me', 'op', 'op2'];

function runRow(r) {
  const decks = SEATS.slice(0, r.seats || 2).map(s => (r.decks && r.decks[s]) || []);
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: SEATS[i], pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const G = s => t.games[SEATS.indexOf(s)];
  if (r.human) G(r.human).isHuman = true;
  const ref = (s, any) => {
    const [seat, rest] = s.split(':'); const m = /#(\d+)$/.exec(rest), name = m ? rest.slice(0, m.index) : rest, k = m ? +m[1] - 1 : 0, g = G(seat);
    const zones = any ? ['battlefield', 'hand', 'library', 'graveyard', 'exile', 'command'] : ['battlefield'];
    const all = []; for (const z of zones) for (const o of g.you[z] || g[z] || []) if (o.def.name === name || o.def.name.split(' // ')[0] === name) all.push(o);
    if (any) for (const o of g.bf) if ((o.def.name === name) && !all.includes(o)) all.unshift(o);
    return { g, o: all[k] || null };
  };
  const bfRef = s => { const [seat, rest] = s.split(':'), g = G(seat); const m = /#(\d+)$/.exec(rest), name = m ? rest.slice(0, m.index) : rest; return { g, o: g.bf.filter(o => o.def.name === name || o.def.name.split(' // ')[0] === name)[m ? +m[1] - 1 : 0] || null }; };
  const put = (s, zone, mo) => {
    const [seat, name] = s.split(':'), g = G(seat);
    const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + s);
    g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob;
  };
  let seen = {}; const marks = {};
  const aimPilot = (g, aim) => {
    const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1));
    g.pilot.chooseOwnTargets = (gg, c) => { seen.c = c.slice(); return one(c); };
    g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; seen.c = l.slice(); return one(l); };
    g.pilot.chooseCreatures = (gg, c) => { seen.c = c.slice(); return one(c); };
    g.pilot.chooseAuraHost = () => aim || null;
  };
  const settle = () => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } };
  for (const st of r.steps) {
    if (st.put) {
      const ob = put(st.put, st.zone, st.attach ? { attachTo: bfRef(st.attach).o } : undefined);
      if (st.counters) for (const [k, v] of Object.entries(st.counters)) (ob.home || G(st.put.split(':')[0])).addCounter(ob, k, v);
      if (st.attach && ob.zone === 'battlefield') { ob.attachedTo = bfRef(st.attach).o; G(st.put.split(':')[0]).dirty(); }
      if (st.chosenType) ob.chosenType = st.chosenType;
      settle();
    } else if (st.cast) {
      const [seat, name] = st.cast.split(':'), g = G(seat); seen = {};
      aimPilot(g, st.aim ? bfRef(st.aim).o : null);
      const o = put(st.cast, 'hand'); const was = t.active; t.active = g;
      const info = g.castable(o, st.mode || 'hand');
      if (!info) { check(`${r.card}: ${name} can be cast`, false); continue; }
      if (st.x != null) info.x = st.x;
      if (st.modes) g.pilot.chooseModes = () => st.modes.slice();
      if (st.color) g.pilot.chooseColor = () => st.color;
      g.cast(o, info); settle(); t.active = was;
    } else if (st.activate) {
      const { g, o } = bfRef(st.activate); seen = {};
      aimPilot(g, st.aim ? bfRef(st.aim).o : null);
      if (st.color) g.pilot.chooseColor = () => st.color;
      const rec = (st.loyalty ? o.def.loyaltyAbilities : o.def.activated)[st.k || 0];
      for (let i = 0; i < (st.times || 1); i++) {
        if (st.loyalty) { const was = t.active; t.active = g; g.activateLoyalty(o, rec); settle(); t.active = was; continue; }
        const info = g.activatable(o, rec, st.x);
        if (!info) { check(`${r.card}: ability ${st.k || 0} can be activated`, false); break; }
        if (st.x != null) info.x = st.x;
        g.activate(o, rec, info); settle();
      }
    } else if (st.fire) {
      const { g, o } = bfRef(st.fire); seen = {};
      aimPilot(g, st.aim ? bfRef(st.aim).o : null);
      const rec = o.def.triggers[st.k || 0];
      const evt = Object.assign({ obj: st.evtObj ? bfRef(st.evtObj).o : o, controller: 'you' }, st.opp ? { opp: g.opps.find(p => p.game === G(st.opp)) } : {});
      g.queue.push({ src: o, rec, evt }); settle();
    } else if (st.keywords) {
      // { keywords: { "me:Isamaru, Hound of Konda": ["fear"] }, lacks: true }: has (or lacks) each keyword
      for (const [k, kws] of Object.entries(st.keywords)) { const { g, o } = bfRef(k); const ks = o ? g.chars(o).keywords : new Set(); for (const kw of kws) check(`${r.card} [${r.variation}]: ${st.why || ''} ${k} ${st.lacks ? 'lacks' : 'has'} ${kw}`, ks.has(kw) === !st.lacks, [...ks]); }
    } else if (st.draw) {
      G(st.draw).draw(st.n || 1); settle();
    } else if (st.endStep) {
      // { endStep: "me" }: that seat's end step begins (its "at the beginning of each end step" triggers)
      const g = G(st.endStep); t.active = g; g._phase('end'); g.emit('end_step'); g.flush(); settle();
    } else if (st.kill) {
      const { g, o } = bfRef(st.kill); g.destroy(o); settle();
    } else if (st.pays) {
      // { pays: { op: false } }: whether that seat pays an "unless that player pays" cost
      for (const [seat, yes] of Object.entries(st.pays)) G(seat).pilot.payUnless = () => yes;
    } else if (st.count) {
      // { count: { "me:hand": 7, "me:Treasure": 1 } }: cards in a zone, or permanents of that name on the battlefield
      for (const [k, want] of Object.entries(st.count)) { const [seat, what] = k.split(':'), g = G(seat); const got = ['hand', 'library', 'graveyard', 'exile'].includes(what) ? g.you[what].length : g.bf.filter(o => o.def.name === what).length; const w = typeof want === 'string' ? (marks[k] || 0) + +want : want; check(`${r.card} [${r.variation}]: ${st.why || ''} ${k} = ${want}`, got === w, got); }
    } else if (st.mark) {
      // { mark: "me:hand" }: remember a zone's size; later { count: { "me:hand": "+1" } } compares with it
      const [seat, what] = st.mark.split(':'); marks[st.mark] = G(seat).you[what].length;
    } else if (st.addCounter) {
      const { g, o } = bfRef(st.addCounter); g.addCounter(o, st.kind, st.n); settle();
    } else if (st.combat) {
      // { combat: "me:Hill Giant", as: "attacking" | "blocking" | null }: the creature's combat state, for statics that read it
      const { g, o } = bfRef(st.combat); o.attacking = st.as === 'attacking' ? (o.attacking || true) : null; o.blocking = st.as === 'blocking' ? t.active.turnKey : null; if (st.as && !t.active.combat) t.active.combat = { attackers: [], blocked: new Map() }; for (const x of t.games) x.dirty(); if (t.epoch != null) t.epoch++;
      // T40: { at: "<seat>" }: the attacker attacks that player (attackPlan), for "attacking one of your opponents"
      if (st.at && st.as === 'attacking') { const { g, o } = bfRef(st.combat); const p = g.opps.find(q => q.game === G(st.at)); if (p) { g.attackPlan = g.attackPlan || new Map(); g.attackPlan.set(o, p); } }
    } else if (st.top) {
      const [seat, name] = st.top.split(':'), g = G(seat), c = g.you.library.find(x => x.def.name === name);
      if (!c) throw new Error('not in library: ' + st.top);
      g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c);
    } else if (st.crew) {
      const { g, o } = bfRef(st.crew), crewers = st.with.map(x => bfRef(x).o);
      const ok = g.crew(o, crewers);
      check(`${r.card} [${r.variation}]: ${st.with.join(', ')} can${st.can ? '' : 'not'} crew ${st.crew}`, !!ok === !!st.can, { crewed: !!ok, power: crewers.map(c => g.crewPower(c)) });
    } else if (st.colors) {
      for (const [k, want] of Object.entries(st.colors)) { const { o } = bfRef(k); const got = o ? (o.def.colors || []).join('') : 'gone'; check(`${r.card} [${r.variation}]: ${st.why || ''} ${k} is coloured ${want || 'colorless'}`, got === want, got); }
    } else if (st.cleanup) { t.cleanup(); settle(); }
    else if (st.turn) { G(st.turn).endNextTurnMods(); settle(); }
    else if (st.expect) {
      for (const [k, want] of Object.entries(st.expect)) {
        const { g, o } = bfRef(k);
        if (want === 'dead') { check(`${r.card} [${r.variation}]: ${st.why || ''} ${k} is gone from the battlefield`, !o, o && o.home.chars(o)); continue; }
        if (!o) { check(`${r.card} [${r.variation}]: ${st.why || ''} ${k} is ${want}`, false, 'not on the battlefield'); continue; }
        if (want === 'tapped' || want === 'untapped') { check(`${r.card} [${r.variation}]: ${st.why || ''} ${k} is ${want}`, !!o.tapped === (want === 'tapped'), !!o.tapped); continue; }   // lock witness: Ringing Strike Mastery
        const c = o.home.chars(o), got = c.power + '/' + c.toughness;
        check(`${r.card} [${r.variation}]: ${st.why || ''} ${k} is ${want}`, got === want, got);
      }
    } else if (st.cands) {
      const names = (seen.c || []).map(o => (o.home === G('me') ? 'me:' : o.home === G('op') ? 'op:' : 'op2:') + o.def.name);
      for (const h of st.cands.has || []) check(`${r.card} [${r.variation}]: the target choice offers ${h}`, names.includes(h), names);
      for (const h of st.cands.lacks || []) check(`${r.card} [${r.variation}]: the target choice does not offer ${h}`, !names.includes(h), names);
    }
  }
  // the reading: no pump effect of the card left unread
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card || x.name.split(' // ')[0] === r.card);
  const un = []; const walk = es => { for (const e of es || []) { if (e.op === 'pump') { const rd = PUMP.of(e, ''); if (rd.unread) un.push(rd.unread); } walk(e.sub); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o)); } };
  if (d) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities']) for (const rec of d[k] || []) walk(rec.a.effects);
  if (PUMP_TABLE) check(`${r.card}: every pump of the card is read`, d && !un.length, un);
}

console.log(PUMP_TABLE ? 'part: pump (P2)' : 'table: ' + process.argv[2]);
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  flagged = r.flagged || null; flaggedHit = 0;
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 3).join(' | ')); }
  if (r.flagged) { const f0 = flagged; flagged = null; check(`${r.card}: the flagged fault still shows (else remove the flag)`, flaggedHit > 0); flagged = f0; }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
