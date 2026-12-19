#!/usr/bin/env node
'use strict';
// Part test (restriction, form remove_combat): "Remove target attacking [or blocking] creature [you control] from combat"
// (Reconnaissance, Labyrinth of Skophos, Hollowhenge Spirit), "remove enchanted creature from combat" (Stunning Strike,
// Observed Stasis), "remove this creature from combat" (Mijae Djinn). 506.4: a creature removed from combat stops being an
// attacking or blocking creature and deals and is dealt no combat damage; a creature it blocked stays blocked (509.1h).
// The reading is read/restriction.js onResolution (rd.form 'remove_combat', rd.rc); OPS.restriction does it (effects.js
// removeFromCombat). Each row plays a real combat at a three-seat table: seat "me" attacks, the blocks are declared, then at
// the step the row names (attackers | blockers) a seat activates the ability or casts the spell; the outcome is asserted.
// Table: scripts/fixtures/parts/restriction_combat.json; cards: scripts/fixtures/parts/restriction_combat-cards.json (no DB).
// A row: { card, v, decks: { me, op, op2 }, bf: { me: [names], op: [...] }, attack: [["me:Card", "op"]], blocks: { "op:Blocker":
//   "me:Attacker" }, at: "attackers" | "blockers", act: { seat, on: "Card", text, aim: "seat:Card" } | cast: { seat, card, aim },
//   human: seat (the person, answers from r.answers), attach: { "me:Aura": "op:Host" } (put attached), expect: { life: { op: -3 },
//   tapped: { "me:Card": 1 }, where: { "op:Card": "graveyard" }, asked: [whats] }, unread: true (the reader must leave it) }

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RS = require('../engine2/sim/read/restriction');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/restriction_combat-cards.json').cards;
const table = require('./fixtures/parts/restriction_combat.json');

let passed = 0, failed = 0;
const quiet = !process.env.V;
function check(label, cond, detail) {
  if (cond) { passed++; if (!quiet) console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) });
const SEATS = ['me', 'op', 'op2'];
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;

function stubD(answers, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q.what); return q.what in answers ? !!answers[q.what] : !!q.dflt; },
    askNumber: q => { asked.push(q.what); return q.dflt; },
    ask: (q, map) => { asked.push(q.what); return map(q.default); },
    choose: q => { asked.push(q.what); const v = answers[q.what]; if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? (c.home ? SEATS[c.home.seatIdx] + ':' : '') + c.def.name : c) || (c.def && x === c.def.name))); },
    chooseStack: () => null, pickOne: q => { asked.push(q.what); return +q.dflt; }, priority: () => null, ninjutsuStep: () => null,
  };
}

function runRow(r) {
  const tag = `${r.card} [${r.v}]: `;
  const asked = [];
  const decks = SEATS.map(s => ((r.decks && r.decks[s]) || []).concat(s === 'me' ? [r.card] : []));
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: SEATS[i], pilot: r.human === SEATS[i] ? makeHumanPilot(stubD(r.answers || {}, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(3), trace: true });
  t.games.forEach((x, i) => { x.seatIdx = i; x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; x.you.drawnThisTurn = 1; });
  const G = s => t.games[SEATS.indexOf(s)];
  if (r.human) G(r.human).isHuman = true;
  const split = s => { const i = s.indexOf(':'); return [s.slice(0, i), s.slice(i + 1)]; };
  const ref = s => { const [seat, name] = split(s), g = G(seat); for (const z of ['battlefield', 'hand', 'graveyard', 'exile', 'library', 'command']) { const list = z === 'battlefield' ? g.bf : g.you[z]; const o = list.find(x => same(x, name)); if (o) return { g, o, zone: z }; } return { g, o: null, zone: null }; };
  const put = (seat, name, attachTo) => { const g = G(seat); const o = ['library', 'hand', 'command'].map(z => g.you[z].find(x => same(x, name))).find(Boolean); if (!o) throw new Error('not in deck: ' + seat + ':' + name); g.move(o, 'battlefield', attachTo ? { attachTo } : undefined); o.sick = false; o.tapped = false; g.flush(); return o; };
  for (const [seat, names] of Object.entries(r.bf || {})) for (const n of names) put(seat, n);
  for (const [k, host] of Object.entries(r.attach || {})) { const [seat, name] = split(k); put(seat, name, ref(host).o); }
  for (const x of t.games) x.dirty();
  t.settle && t.settle();
  const marks = {}; for (const s of SEATS) marks[s] = G(s).you.life;
  const me = G('me'); t.active = me;
  const aimAt = (g, aim) => {
    if (!aim) return;
    const o = ref(aim).o, P = g.pilot;
    const one = c => (c.includes(o) ? [o] : []);
    P.chooseEnemyTargets = (gg, c) => one(c); P.chooseOwnTargets = (gg, c) => one(c); P.chooseCreatures = (gg, c) => one(c);
  };
  // the action, once, at the row's step
  let done = false;
  const actor = r.act ? G(r.act.seat) : r.cast ? G(r.cast.seat) : null;
  if (actor) {
    const resp0 = actor.pilot.respond;
    actor.pilot.respond = (v, ctx) => {
      if (!done && ctx.step === r.at && !ctx.stack.length) {
        done = true;
        if (!v.isHuman) aimAt(v, (r.act || r.cast).aim);
        if (r.act) {
          const o = v.bf.find(x => same(x, r.act.on)); if (!o) { check(`${tag}${r.act.on} on the battlefield`, false); return null; }
          const rec = (o.def.activated || []).find(x => String(x.a.text || '').toLowerCase().includes(r.act.text.toLowerCase()));
          for (let i = 0; i < 8; i++) v.you.pool.push('WUBRG');
          const info = rec && v.activatable(o, rec);
          check(`${tag}${r.act.on}: "${r.act.text}" can be activated in the ${r.at} step`, !!info);
          return info ? { obj: o, rec, info } : null;
        }
        const o = ref(r.cast.seat + ':' + r.cast.card).o; if (o.zone !== 'hand') { v.move(o, 'hand'); }
        for (let i = 0; i < 8; i++) v.you.pool.push('WUBRG');
        const info = v.castable(o, 'hand');
        check(`${tag}${r.cast.card} can be cast in the ${r.at} step`, !!info);
        return info ? { obj: o, info } : null;
      }
      return resp0 ? resp0.call(v.pilot, v, ctx) : null;
    };
  }
  // the combat
  const pairs = (r.attack || []).map(([a, d]) => [ref(a).o, G(d)]);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  const bl = new Map();
  for (const [b, a] of Object.entries(r.blocks || {})) { const B = ref(b), A = ref(a).o; if (!bl.has(B.g)) bl.set(B.g, new Map()); const m = bl.get(B.g); m.set(A, (m.get(A) || []).concat(B.o)); }
  for (const [g, m] of bl) g.pilot.chooseBlocks = () => m;
  if (r.human && bl.has(G(r.human))) { const m = bl.get(G(r.human)); G(r.human).pilot.chooseBlocks = () => m; }
  let once = true;
  me.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, h.opps.find(p => p.game === d)])); return pairs.map(x => x[0]); };
  me.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  me.extraCombats = 0; me.phase = 'combat';
  me.combatPhase(0);
  for (let i = 0; i < 3; i++) { for (const x of t.games) x.flush(); t.settle(); }
  check(`${tag}the action was taken`, !actor || done);
  const ex = r.expect || {};
  for (const [s, d] of Object.entries(ex.life || {})) check(`${tag}${s} life changed by ${d}`, G(s).you.life - marks[s] === d, G(s).you.life - marks[s]);
  for (const [k, w] of Object.entries(ex.tapped || {})) { const o = ref(k).o; check(`${tag}${k} ${w ? 'tapped' : 'untapped'}`, !!o && !!o.tapped === !!w, o && o.tapped); }
  for (const [k, w] of Object.entries(ex.where || {})) check(`${tag}${k} is in ${w}`, ref(k).zone === w, ref(k).zone);
  for (const [k, w] of Object.entries(ex.damage || {})) { const o = ref(k).o; check(`${tag}${k} has ${w} damage marked`, !!o && (o.damage || 0) === w, o && o.damage); }
  for (const w of ex.asked || []) check(`${tag}the person was asked "${w}"`, asked.includes(w), asked);
  // the reading
  const d = seats[0].deck.unique.find(x => same({ def: x }, r.card));
  const un = [];
  const walk = (es, a) => { for (const e of es || []) { if (!e) continue; if (e.op === 'restriction') { const rd = RS.of(e, a, 'spell'); if (rd && /from combat/i.test(e.text || '') && (rd.unread || rd.form !== 'remove_combat')) un.push(e.text); } walk(e.sub, a); } };
  for (const k of ['triggers', 'activated', 'statics']) for (const rec of (d && d[k]) || []) walk(rec.a.effects, rec.a);
  check(`${tag}"remove … from combat" read (form remove_combat)`, r.unread ? un.length > 0 : un.length === 0, un);
  if (process.env.ASKED) console.log('      asked: ' + JSON.stringify(asked));
  if (process.env.LOG && r.card.includes(process.env.LOG)) for (const l of t.log || []) console.log('      ' + (l.text || l));
}

const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;
const cards = new Set(), vars = new Map();
for (const r of table.rows) {
  if (only && !only.test(r.card + ' ' + r.v)) continue;
  cards.add(r.card); vars.set(r.v, (vars.get(r.v) || new Set()).add(r.card));
  if (!quiet) console.log(`\n${r.card} — ${r.v}`);
  try { runRow(r); } catch (e) { check(`${r.card} [${r.v}] ran`, false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
}
if (process.env.VARS) for (const [v, s] of vars) console.log(String(s.size).padStart(3), v, ' [' + [...s].join('; ') + ']');
console.log(`\npart restriction (remove from combat): ${table.rows.length} rows on ${cards.size} cards, ${vars.size} variations: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
