#!/usr/bin/env node
"use strict";
// T80: durations and timing across real turns. Table: scripts/fixtures/parts/durations.json; card rows + IR:
// scripts/fixtures/parts/durations-cards.json (no DB). Each row plays a real card on a three-seat table (the person's seat is
// "me") and takes REAL turns (Table#seatTurn: untap, upkeep, draw, main, combat, end, cleanup), checking that an effect is still
// on when its words say it is and gone when they say it ends ("until end of combat", "your next end step", "until the end of
// your next turn", "play one of those cards"), on the right player's turn, and WHO it applies to (three seats).
//
// Steps:
//   put       "me:Card" onto the battlefield (untapped, not sick);  tap "op:Card" taps it;  move { "op:Card": "graveyard" }
//   cast      { card: "me:Card", aim: "op:Card" | "player:op", modes: [i], keepTurn: true (cast in the current turn) }
//   activate  { card: "me:Card", k: 0, aim, loyalty: true, pool: ["C"] }
//   turn      { seat, main1: [steps], attack: [["me:Card", "op"]], main2: [steps] } one whole real turn of that seat
//   playLand  { seat, name } that seat plays a land card from exile (its permission)
//   expect    { pt: { "op:Card": "1/2" }, kw: { "op:Card": { kw: bool } } (Game#hasKw), chars: { "op:Card": { kw: bool } } (its keywords), tapped: { "op:Card": bool }, bf: { "me": ["Card", ...] },
//               notBf: { "me": "Card" }, playable: { "me": n } (exiled cards the seat may play now), castable: { "op:Card": bool },
//               life: { "op": n }, exile: { "me": n } }
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/durations-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/durations.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const SEATS = ['me', 'op', 'op2'];
const _info = console.info, _warn = console.warn;

function mk(decks) {
  const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: Object.entries(['Grizzly Bears', 'Forest', 'Mountain'].concat(names).reduce((m, n) => { m[n] = (m[n] || 0) + 1; return m; }, {})).map(([n, q]) => Object.assign({}, row(n), { qty: /^(Forest|Mountain)$/.test(n) ? 12 : q })) });
  const H = { asked: [], aimObj: null, aimPlayer: null, scripts: {} };
  const D = {
    ref: o => (o && o.def ? o.def.name : o), resolving: null, note: () => {}, S: null,
    yesno: q => !!q.dflt, askNumber: q => q.dflt, ask: (q, map) => map(q.default), opt: o => ({ name: o && o.def ? o.def.name : String(o) }),
    pickOne: spec => spec.dflt,
    choose: q => (H.aimObj && q.cands.includes(H.aimObj) ? [H.aimObj] : [].concat(q.dflt || [])),
    chooseTargetPlayer: (g) => H.aimPlayer || { opp: g.opps[0] },
    chooseAnyTarget: () => (H.aimObj ? { obj: H.aimObj } : H.aimPlayer || null),
    chooseDamageTargets: () => null, chooseStack: list => list[list.length - 1] || null, priority: () => null,
    mainPhase: g => { const sc = H.scripts.me; const f = sc && (g.phase === 'main1' ? sc.main1 : sc.main2); if (f) f(); },
    declareAttackers: g => { const sc = H.scripts.me; if (!sc || !sc.attack || sc._atk) return []; sc._atk = true; const pairs = sc.attack.map(([a, d]) => [ref(a).o, g.opps.find(p => p.game === G(d))]); g.attackPlan = new Map(pairs); return pairs.map(x => x[0]); },
    declareBlocks: () => new Map(), orderTriggers: () => {}, ninjutsuStep: () => {},
  };
  const seats = SEATS.map((s, i) => ({ deck: sim.loadDeck(deckOf(decks[s] || [])), name: s, pilot: i === 0 ? makeHumanPilot(D) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  t.games[0].isHuman = true;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0]; t.round = 1;
  const G = s => t.games[SEATS.indexOf(s)];
  const seatOf = g => SEATS[t.games.indexOf(g)];
  for (const g of t.games.slice(1)) {
    const P = g.pilot;
    P.mainPhase = gg => { const s = H.scripts[seatOf(gg)]; const f = s && (gg.phase === 'main1' ? s.main1 : s.main2); if (f) f(); };
    P.chooseAttackers = gg => { const s = H.scripts[seatOf(gg)]; if (!s || !s.attack || s._atk) return []; s._atk = true; const pairs = s.attack.map(([a, d]) => [ref(a).o, gg.opps.find(p => p.game === G(d))]); gg.attackPlan = new Map(pairs); return pairs.map(x => x[0]); };
    P.chooseDefender = (gg, a) => gg.attackPlan && gg.attackPlan.get(a);
    P.chooseBlocks = () => new Map(); P.respond = () => null;
  }
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name; };
  const ref = s => { const [seat, name] = s.split(':'), g = G(seat); return { g, o: g.bf.find(o => nameIs(o, name)) || null }; };
  const settle = () => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); } };
  const find = (s, zones) => { const [seat, name] = s.split(':'), g = G(seat); return (zones || ['library', 'hand', 'command', 'graveyard', 'exile']).map(z => g.you[z].find(x => nameIs(x, name))).find(Boolean); };
  const put = s => { const g = G(s.split(':')[0]); const ob = find(s); if (!ob) throw new Error('not in deck: ' + s); g.move(ob, 'battlefield'); ob.sick = false; settle(); return ob; };
  const aim = (g, a) => {
    H.aimObj = null; H.aimPlayer = null; if (!a) return;
    const playerOf = seat => (G(seat) === g ? { self: true } : { opp: g.opps.find(p => p.game === G(seat)) });
    if (/^player:/.test(a)) H.aimPlayer = playerOf(a.slice(7)); else H.aimObj = ref(a).o || find(a);
    if (g === t.games[0]) return;
    const P = g.pilot;
    if (H.aimPlayer) { const p = H.aimPlayer; P.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; return; }
    const o = H.aimObj, one = c => (o && c.includes(o) ? [o] : c.slice(0, 1));
    P.chooseOwnTargets = (gg, c) => one(c); P.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c); P.chooseCreatures = (gg, c, n) => (o && c.includes(o) ? [o] : c.slice(0, n || 1));
  };
  const POOL = 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C', 'C', 'C']);
  const step = s => {
    if (s.put) return put(s.put);
    if (s.tap) { ref(s.tap).o.tapped = true; return; }
    if (s.move) { for (const [k, z] of Object.entries(s.move)) { const g = G(k.split(':')[0]); g.move(find(k) || ref(k).o, z); } settle(); return; }
    if (s.cast) {
      const c = s.cast, g = G(c.card.split(':')[0]); aim(g, c.aim); if (c.modes) g.pilot.chooseModes = () => c.modes.slice();
      const ob = find(c.card, ['hand']) || (g.move(find(c.card), 'hand'), find(c.card, ['hand']));
      const was = t.active; if (!c.keepTurn) t.active = g;
      g.you.pool.push(...POOL); const info = g.castable(ob, 'hand');
      check(`${c.card} can be cast`, !!info);
      if (info) g.cast(ob, info);
      g.you.pool.length = 0; settle(); t.active = was; return;
    }
    if (s.activate) {
      const c = s.activate, { g, o } = ref(c.card); aim(g, c.aim); const was = t.active; if (!c.keepTurn) t.active = g;
      let ok;
      if (c.loyalty) ok = g.activateLoyalty(o, o.def.loyaltyAbilities[c.k || 0]) !== false;
      else { g.you.pool.push(...(c.pool || [])); const rec = o.def.activated[c.k || 0]; const info = g.activatable(o, rec); ok = !!info; if (info) g.activate(o, rec, info); g.you.pool.length = 0; }
      check(`${c.card} activates`, ok); settle(); t.active = was; return;
    }
    if (s.turn) {
      const tn = s.turn, sc = { attack: tn.attack };
      if (tn.main1) sc.main1 = () => tn.main1.forEach(step);
      if (tn.main2) sc.main2 = () => tn.main2.forEach(step);
      H.scripts = { [tn.seat]: sc }; t.round++; t.seatTurn(G(tn.seat)); settle(); H.scripts = {}; return;
    }
    if (s.playLand) {
      const g = G(s.playLand.seat), o = g.you.exile.find(x => nameIs(x, s.playLand.name) && g.exilePlayable(x));
      check(`${s.playLand.seat} may play ${s.playLand.name} from exile`, !!o); if (o) { const was = t.active; t.active = g; g.playLand(o); settle(); t.active = was; } return;
    }
    if (s.expect) {
      const x = s.expect, at = s.label ? ` (${s.label})` : '';
      for (const [k, v] of Object.entries(x.pt || {})) { const { g, o } = ref(k); const c = o && (o.home || g).chars(o); check(`${k} is ${v}${at}`, !!c && c.power + '/' + c.toughness === v, c ? c.power + '/' + c.toughness : 'gone'); }
      for (const [k, kws] of Object.entries(x.kw || {})) for (const [kw, want] of Object.entries(kws)) { const { g, o } = ref(k); const has = !!o && (o.home || g).hasKw(o, kw); check(`${k} ${want ? 'has' : 'has no'} ${kw}${at}`, has === want); }
      for (const [k, kws] of Object.entries(x.chars || {})) for (const [kw, want] of Object.entries(kws)) { const { g, o } = ref(k); const has = !!o && [...(o.home || g).chars(o).keywords].includes(kw); check(`${k} ${want ? 'has' : 'has no'} ${kw} (characteristics)${at}`, has === want); }
      for (const [k, v] of Object.entries(x.tapped || {})) { const { o } = ref(k); check(`${k} ${v ? 'tapped' : 'untapped'}${at}`, !!o && !!o.tapped === v); }
      for (const [seat, names] of Object.entries(x.bf || {})) for (const n of [].concat(names)) check(`${seat} controls ${n}${at}`, G(seat).bf.some(o => nameIs(o, n)), G(seat).bf.map(o => o.def.name));
      for (const [seat, names] of Object.entries(x.notBf || {})) for (const n of [].concat(names)) check(`${seat} does not control ${n}${at}`, !G(seat).bf.some(o => nameIs(o, n)), G(seat).bf.map(o => o.def.name));
      for (const [seat, n] of Object.entries(x.playable || {})) { const k = G(seat).you.exile.filter(o => G(seat).exilePlayable(o)).length; check(`${seat} may play ${n} exiled card(s)${at}`, k === n, k); }
      for (const [seat, n] of Object.entries(x.exile || {})) check(`${seat} has ${n} card(s) in exile${at}`, G(seat).you.exile.length === n, G(seat).you.exile.length);
      for (const [seat, n] of Object.entries(x.life || {})) check(`${seat} at ${n} life${at}`, G(seat).you.life === n, G(seat).you.life);
      for (const [k, v] of Object.entries(x.castable || {})) {
        const g = G(k.split(':')[0]); const ob = find(k, ['hand']) || (g.move(find(k), 'hand'), find(k, ['hand']));
        const was = t.active, ph = g.phase; t.active = g; g.phase = 'main1'; g.you.pool.push(...POOL); const r = !!g.castable(ob, 'hand'); g.you.pool.length = 0; t.active = was; g.phase = ph;
        check(`${k} ${v ? 'can' : "can't"} be cast${at}`, r === v);
      }
      return;
    }
    throw new Error('unknown step ' + JSON.stringify(s));
  };
  return { step, t };
}

console.info = () => {}; console.warn = () => {};
for (const r of table.rows) {
  console.log(`${r.card} — ${r.variation}`);
  const H = mk(r.decks || { me: [r.card] });
  try { for (const s of r.steps) H.step(s); } catch (e) { check('row runs', false, e.stack.split('\n').slice(0, 3).join(' | ')); }
}
console.info = _info; console.warn = _warn;
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
