#!/usr/bin/env node
'use strict';
// Part test T50 (T46's runner, own table t50.json; 12 Dec: words:choose / words:reveal / words:search_library shapes): expect: colors { "seat:Card": "WU" } (its colours now, in WUBRG order), subs { "seat:Card": [types] } (has each of these subtypes now, F.hasSub), noSubs { "seat:Card": [types] }, count { "seat:Name@zone": n } (copies of that name in that zone). (T46's header:) Part test T46 (T31's runner, own table t46.json; 12 Dec: words:condition static shapes, read/branch.js T46): do: { ctrsNow: { "seat:Card": { kind: n } } } (that permanent's counters set now), { mill: { seat: n } } (that seat's top n library cards put into its graveyard now). (T31's header:) Part test T31 (T27's runner, own table t31.json; 12 Dec: words:condition wordings, T27 continued); do: { aiPay: { seat: bool } } (an AI seat's answer to every tax), { pool: { seat: [units] } } (that seat's mana pool now). T27's header: Part test T27 (T23 runner; 11-12 Dec). Was: Part test T23 (the parts T23 finished for the top-5000 push, 11-12 Dec): T21's runner, plus
//   do: { active: "seat" } (whose turn it is from now on, no turn played), { kwsNow: { "seat:Card": [kws] } } (checked at once:
//       has all of them), { noKwsNow: { "seat:Card": [kws] } } (has none of them now), { cast, from: zone, mode } (cast from that zone),
//       { setLevel: { "seat:Class": n } } (the Class's level, as its level-up abilities leave it)
//       { energy: { seat: n } } (that player gets n energy, through Game#givePlayerCounter), { tryActivate: "seat:Card", k, pool, can: bool }
//       (activated now: checks whether it could be), { cast, noMana: true } (paid from the seat's own sources, no free pool)
//       { turn, main2Act: { card, k, x, pool } } (activated in main 2 of that turn), { untapNow: ["seat:Card"] }, { respondWith: { seat, card, aim } } (that seat casts the card in answer to the next spell)
// Table: scripts/fixtures/parts/t31.json; card rows + IR: scripts/fixtures/parts/t31-cards.json.
// (T21's header:) Part test T21 (the parts T21 finished for the top-5000 push, 11-12 Dec; the runner is T20's, plus
//   do: { loyalty: "seat:Walker", k: <index among its loyalty abilities>, x: <X for a person's "−X"> } (activated on that seat),
//       { aiLoyaltyX: { seat: n } } (an AI seat's X)
//       { attacking: [["seat:Creature", "defending seat"]] } (marked attacking that player, no combat), { loseLife: { seat: n } }, { tapNow: ["seat:Card"] }
//   expect: bfCount { "seat:Name": n } (objects of that name on the battlefield), libSize { seat: n }, noKws { "seat:Card": [...] } (keywords it must not have), loyalty { "seat:Walker": n }, damage { "seat:Card": n })
// (T20's header:) Part test T20 (the parts T20 finished for the top-5000 push, 11-12 Dec): rows played on the three-seat table of
// scripts/sim-seat-harness.js, with the step runner of scripts/sim-part-reflexive-test.js (RF3) plus:
//   do: { top: { seat: [cards, first on top] } }  { aiMay: { seat: true|false } } (an AI seat's answer to every "you may")
//       { turn, main1Put: [["seat:Card", zone]] } (moved in main 1 of that turn: "put there from their library this turn")
//   expect: ctrs { "seat:Card": { kind: n } } (several counter kinds), tapped { "seat:Card": bool }, hand { seat: n }
// Table: scripts/fixtures/parts/t31.json; card rows + IR: scripts/fixtures/parts/t31-cards.json.
// (RF3's own header:) reflexive triggers (603.12) and who chooses (115, 601.2c, 109.4), played on a three-seat table.
//   reflexive  "When you do" as the condition of an effect (not a branch), "you may pay {N}. When you do" as the condition,
//              and "<action>. When you do, …" with no condition in the data (read/branch.js reflexSplit): the action is
//              done (or paid) as the ability resolves, THEN the reflexive trigger goes on the stack and its target is chosen.
//              Not done / not paid: nothing more happens.
//   who        (scripts/fixtures/parts/who-chooses.json) "target … that player controls" offers only that player's objects;
//              "target player exiles a card from their graveyard": that player chooses.
// Table: scripts/fixtures/parts/reflexive.json (or argv[2]); card rows + IR: scripts/fixtures/parts/reflexive-cards.json.
// A row: { card, variation, ai, decks: { me, op, op2 }, put: ["seat:Card" | ["seat:Card", zone]], ans: { what: answer },
//   aim: "seat:Card" | "player:seat", do: [step], expect }
//   steps: { cast: "seat:Card", aim }  { turn: "seat", attack: [[a, d]], crew: "seat:Vehicle" (crewed in main 1) }
//          (turn: main1Cast "seat:Card" + main1Aim: cast in main 1 of that turn, an "until end of turn" spell; the turn's aim is set again after)  { gainLife: { seat: n } }  { activate: "seat:Card", k, pool: [mana] }
//   expect: zone { "seat:Card": zone }, life { seat: n }, ctr { "seat:Card": n } (ctrKind), pt { "seat:Card": "p/t" } and
//   kws { "seat:Card": [...] } (seen in the main phase after combat of a turn step), asked [ordered question prefixes],
//   notAsked [prefixes], skips 0, log [regex sources that must appear], noLog [regex sources that must not]
const path = require('path');
const { mk } = require('./sim-seat-harness');
const tablePath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, 'fixtures/parts/t50.json');
const table = require(tablePath);
const cards = require(path.join(__dirname, 'fixtures/parts/t50-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const ZONES = ['battlefield', 'hand', 'library', 'graveyard', 'exile', 'command'];

function zoneOf(H, s) {
  const [seat, name] = s.split(':'), g = H.G(seat);
  const is = o => o.def.name === name || o.def.name.split(' // ')[0] === name;
  for (const h of H.t.games) if (h.bf.some(o => is(o) && (o.owner === g || (o.stolen && o.stolen.from === g) || (!o.owner && !o.stolen && h === g)))) return h === g ? 'battlefield' : 'battlefield:' + ['me', 'op', 'op2'][H.t.games.indexOf(h)];
  for (const z of ZONES.slice(1)) if (g.you[z].some(is)) return z;
  return 'gone';
}

for (const r of table.rows) {
  const label = `${r.card} — ${r.variation}${r.ai ? ' (AI seat)' : ' (person)'}`;
  let H;
  try {
    H = mk(r.decks, { ai: !!r.ai, cards, seed: r.seed });
    for (const p of r.put || []) { const [s, z, on] = [].concat(p); H.put(s, z, on ? { attachTo: H.ref(on).o } : undefined); }
    for (const s of r.tap || []) { const o = H.ref(s).o; if (o) { o.tapped = true; H.ref(s).g.dirty(); } }   // tapped before the steps   // [card, zone, attached to]
    Object.assign(H.ans, r.ans || {});
    if (r.aim) H.aim(H.G('me'), r.aim);
    const seen = {};
    for (const st of r.do || []) {
      if (st.cast) {   // hold: left on the stack (t.running) for the next cast to answer; that cast then resolves everything
        if (st.hold) H.t.running = true;
        H.cast(st.cast, { aim: st.aim || r.aim, hold: !!st.hold || !!H.t.running, keepTurn: !!st.keepTurn, x: st.x, mode: st.mode || st.from, from: st.from, noMana: !!st.noMana, pool: st.pool, modes: st.modes });   // (T27: pool: the mana it is cast with; modes: the modes chosen)
        if (!st.hold && H.t.running) { H.t.running = false; H.settle(); }
      }
      else if (st.loyalty) { const R = H.ref(st.loyalty); const rec = R.o.def.loyaltyAbilities[st.k || 0]; if (st.x != null) H.ans.loyalty_x = st.x; if (st.aim || r.aim) H.aim(R.g, st.aim || r.aim); const ok = R.g.loyaltyOptions(R.o).includes(rec); if (!ok) throw new Error('not offered: ' + rec.a.text); R.g.activateLoyalty(R.o, rec); H.settle(); }
      else if (st.energy) { for (const [seat, n] of Object.entries(st.energy)) H.G(seat).givePlayerCounter('energy', n); H.settle(); }
      else if (st.tryActivate) { const ok = H.activate(st.tryActivate, st.k || 0, { aim: st.aim || r.aim, pool: st.pool }); check(`${label}: ${st.tryActivate} ${st.can ? 'can' : 'cannot'} be activated`, !!ok === !!st.can, ok); }
      else if (st.untapNow) { for (const c of st.untapNow) { const R = H.ref(c); if (R.o) { R.o.tapped = false; R.g.dirty(); } } }
      else if (st.respondWith) { H.respondWith(st.respondWith.seat, st.respondWith.card, { aim: st.respondWith.aim }); }
      else if (st.active) { H.t.active = H.G(st.active); for (const x of H.t.games) x.dirty(); }
      else if (st.kwsNow) { for (const [c, ks] of Object.entries(st.kwsNow)) { const has = H.kws(c); check(`${label}: ${c} has ${ks} now`, ks.every(k => (has || []).includes(k)), has); } }
      else if (st.noKwsNow) { for (const [c, ks] of Object.entries(st.noKwsNow)) { const has = H.kws(c); check(`${label}: ${c} has none of ${ks} now`, !ks.some(k => (has || []).includes(k)), has); } }
      else if (st.setLevel) { for (const [c, n] of Object.entries(st.setLevel)) { const R = H.ref(c); R.o.level = n; R.g.dirty(); } H.settle(); }
      else if (st.aiLoyaltyX) { for (const [seat, v] of Object.entries(st.aiLoyaltyX)) H.G(seat).pilot.chooseLoyaltyX = () => v; }
      else if (st.activate) H.activate(st.activate, st.k || 0, { aim: st.aim || r.aim, pool: st.pool });
      else if (st.top) { for (const [seat, ns] of Object.entries(st.top)) for (const n of ns.slice().reverse()) { const g = H.G(seat), o = H.find(seat + ':' + n); if (!o) throw new Error('not in deck: ' + n); g.move(o, 'library'); const L = g.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); } }
      else if (st.bottom) { for (const [seat, ns] of Object.entries(st.bottom)) for (const n of ns) { const g = H.G(seat), o = H.find(seat + ':' + n); if (!o) throw new Error('not in deck: ' + n); g.move(o, 'library'); const L = g.you.library; L.splice(L.indexOf(o), 1); L.push(o); } }
      else if (st.aiType) { for (const [seat, v] of Object.entries(st.aiType)) H.G(seat).pilot.chooseCreatureType = () => v; }   // an AI seat's creature type
      else if (st.aiPay) { for (const [seat, v] of Object.entries(st.aiPay)) H.G(seat).pilot.payUnless = () => v; }   // T31: an AI seat's answer to every tax it may pay
      else if (st.pool) { for (const [seat, u] of Object.entries(st.pool)) { H.G(seat).you.pool = u.slice(); H.G(seat).dirty(); } }   // T31: that seat's unspent mana now
      else if (st.noActivated) { const R = H.ref(st.noActivated); const n = (R.o.def.activated || []).filter(r => R.g.activatable(R.o, r)).length + (R.o.def.activated || []).length; check(`${label}: ${st.noActivated} has no activated ability on the battlefield`, n === 0, (R.o.def.activated || []).map(r => r.a.text)); }   // T31
      else if (st.aiMay) { for (const [seat, v] of Object.entries(st.aiMay)) H.G(seat).pilot.chooseMay = () => v; }
      else if (st.attacking) { for (const [a, d] of st.attacking) { const R = H.ref(a); R.o.attacking = true; R.g.attackPlan = R.g.attackPlan || new Map(); R.g.attackPlan.set(R.o, R.g.opps.find(p => p.game === H.G(d))); R.g.dirty(); } }
      else if (st.ctrsNow) { for (const [c, m] of Object.entries(st.ctrsNow)) { const R = H.ref(c); R.o.counters = Object.assign({}, R.o.counters || {}, m); R.g.dirty(); } H.settle(); }   // T46
      else if (st.mill) { for (const [s, n] of Object.entries(st.mill)) { const g = H.G(s); for (let i = 0; i < n && g.you.library.length; i++) g.move(g.you.library[0], 'graveyard'); g.dirty(); } H.settle(); }   // T46
      else if (st.poison) { for (const [s, n] of Object.entries(st.poison)) H.G(s).you.poison = n; }   // T27: that player has n poison counters
      else if (st.loseLife) { for (const [s, n] of Object.entries(st.loseLife)) H.G(s).loseLife(n); H.settle(); }
      else if (st.tapNow) { for (const c of st.tapNow) { const o = H.ref(c).o; o.tapped = true; H.ref(c).g.dirty(); } }
      else if (st.gainLife) { for (const [s, n] of Object.entries(st.gainLife)) H.G(s).gainLife(n); H.settle(); }
      else if (st.turn) {
        if (st.aim || r.aim) H.aim(H.G(st.turn), st.aim || r.aim);
        H.turn(st.turn, { attack: st.attack, main1: st.main1Put ? () => { for (const p of st.main1Put) { const [c, z] = [].concat(p); H.put(c, z); } } : st.crew ? () => { const v = H.ref(st.crew).o; v.crewedKey = H.G(st.crew.split(':')[0]).turnKey; H.G(st.crew.split(':')[0]).dirty(); } : st.main1Cast ? () => { H.cast(st.main1Cast, { aim: st.main1Aim }); if (st.aim || r.aim) H.aim(H.G(st.turn), st.aim || r.aim); } : undefined, main2: () => { if (st.main2Act) { const m = st.main2Act; H.activate(m.card, m.k || 0, { x: m.x, pool: m.pool, keepTurn: true }); } for (const s of Object.keys((r.expect || {}).kws || {})) seen[s] = H.kws(s); } });
      }
    }
    const x = r.expect || {};
    for (const k of Object.keys(x.kws || {})) if (!(k in seen)) seen[k] = H.kws(k);   // no turn step: as it stands now
    for (const [s, z] of Object.entries(x.zone || {})) check(`${label}: ${s} in ${z}`, zoneOf(H, s) === z, zoneOf(H, s));
    for (const [s, n] of Object.entries(x.life || {})) check(`${label}: ${s} life ${n}`, H.G(s).you.life === n, H.G(s).you.life);
    for (const [s, n] of Object.entries(x.ctr || {})) check(`${label}: ${s} ${x.ctrKind || '+1/+1'} counters ${n}`, H.ctr(s, x.ctrKind) === n, H.ctr(s, x.ctrKind));
    for (const [s, v] of Object.entries(x.pt || {})) check(`${label}: ${s} is ${v}`, H.pt(s) === v, H.pt(s));
    for (const [s, ks] of Object.entries(x.kws || {})) check(`${label}: ${s} has ${ks}`, ks.every(k => (seen[s] || []).includes(k)), seen[s]);
    if (x.asked) { let i = 0; for (const q of H.asked) if (i < x.asked.length && q.startsWith(x.asked[i])) i++; check(`${label}: asked in order ${x.asked.join(' > ')}`, i === x.asked.length, H.asked); }
    for (const [q, n] of Object.entries(x.askedCount || {})) check(`${label}: asked ${q} ${n} time(s)`, H.asked.filter(a => a.startsWith(q)).length === n, H.asked);
    for (const q of x.notAsked || []) check(`${label}: not asked ${q}`, !H.asked.some(a => a.startsWith(q)), H.asked);
    for (const [s, m] of Object.entries(x.ctrs || {})) for (const [k, n] of Object.entries(m)) check(`${label}: ${s} ${k} counters ${n}`, H.ctr(s, k) === n, H.ctr(s, k));
    for (const [s, v] of Object.entries(x.tapped || {})) { const o = H.ref(s).o; check(`${label}: ${s} ${v ? 'tapped' : 'untapped'}`, !!o && !!o.tapped === v, o && !!o.tapped); }
    // inZones: of the five named top cards of the row, how many are now in each zone (graveyard counts the spell itself)
    for (const [seat, m] of Object.entries(x.inZones || {})) for (const [z, n] of Object.entries(m)) check(`${label}: ${seat} has ${n} in ${z}`, H.G(seat).you[z].length === n, H.G(seat).you[z].map(o => o.def.name));
    // canPlay { "seat:Card@by": bool }: may `by` play that card from exile now (Game#exilePlayable; another player's card: the stand-in)
    for (const [k, v] of Object.entries(x.canPlay || {})) { const [s, by] = k.split('@'), [seat, n] = s.split(':'), g = H.G(by || seat); if (g.syncExiledWith) g.syncExiledWith();
      const o = g.you.exile.find(c => c.def.name === n || (c.stolen && c.stolen.card && c.stolen.card.def.name === n)); const can = !!o && g.exilePlayable(o) && (!v || !!o.anyMana || !x.anyMana);
      check(`${label}: ${k} ${v ? 'may' : 'may not'} be played from exile`, can === v, { found: !!o, any: o && o.anyMana }); }
    for (const [s, w] of Object.entries(x.attachedTo || {})) { const o = H.ref(s).o, h = w && H.ref(w).o; check(`${label}: ${s} attached to ${w}`, !!o && o.attachedTo === h, o && o.attachedTo && o.attachedTo.def.name); }
    for (const s of x.notInLibrary || []) { const [seat, n] = s.split(':'); check(`${label}: ${s} left the library`, !H.G(seat).you.library.some(o => o.def.name === n), zoneOf(H, s)); }
    for (const [s, ks] of Object.entries(x.noKws || {})) { const has = seen[s] || H.kws(s); check(`${label}: ${s} has none of ${ks}`, !ks.some(k => (has || []).includes(k)), has); }
    for (const [s, n] of Object.entries(x.bfCount || {})) { const [seat, nm] = s.split(':'), k = H.G(seat).bf.filter(o => o.def.name === nm).length; check(`${label}: ${n} ${nm} on ${seat}'s battlefield`, k === n, k); }
    for (const [s, n] of Object.entries(x.libSize || {})) check(`${label}: ${s} has ${n} cards in library`, H.G(s).you.library.length === n, H.G(s).you.library.length);
    for (const [s, n] of Object.entries(x.loyalty || {})) { const o = H.ref(s).o; check(`${label}: ${s} loyalty ${n}`, !!o && ((o.counters || {}).loyalty || 0) === n, o && o.counters); }
    for (const [s, n] of Object.entries(x.damage || {})) { const o = H.ref(s).o; check(`${label}: ${s} has ${n} damage`, !!o && (o.damage || 0) === n, o && o.damage); }
    for (const [s, n] of Object.entries(x.hand || {})) check(`${label}: ${s} has ${n} cards in hand`, H.G(s).you.hand.length === n, H.G(s).you.hand.map(o => o.def.name));
    for (const [s, v] of Object.entries(x.colors || {})) { const R = H.ref(s), cs = R.o ? ['W', 'U', 'B', 'R', 'G'].filter(c => (R.g.chars(R.o).colors || R.o.def.colors || []).includes(c)).join('') : null; check(`${label}: ${s} is ${v || 'colourless'}`, cs === v, cs); }   // T50
    { const F = require('../engine2/sim/filter'); for (const [k, neg] of [['subs', false], ['noSubs', true]]) for (const [s, ts] of Object.entries(x[k] || {})) { const R = H.ref(s), has = ts.map(t => !!R.o && F.hasSub(R.g, R.o, t)); check(`${label}: ${s} ${neg ? 'is none of' : 'is'} ${ts}`, has.every(h => h !== neg), has); } }   // T50
    for (const [k, n] of Object.entries(x.count || {})) { const [sz, z] = k.split('@'), [seat, nm] = sz.split(':'), g = H.G(seat), m = (z === 'battlefield' ? g.bf : g.you[z]).filter(o => o.def.name === nm).length; check(`${label}: ${n} ${nm} in ${seat}'s ${z}`, m === n, m); }   // T50: count { "seat:Name@zone": n }
    if (x.skips != null) check(`${label}: ${x.skips} gaps`, H.skips().length === x.skips, H.skips());
    for (const re of x.log || []) check(`${label}: log /${re}/`, H.log(new RegExp(re), 400).length > 0);
    for (const re of x.noLog || []) check(`${label}: no log /${re}/`, H.log(new RegExp(re), 400).length === 0, H.log(new RegExp(re), 5));
    if (process.env.DUMP && new RegExp(process.env.DUMP).test(label)) console.log(H.log(/./, 80).join('\n'), H.skips());
  } catch (e) { check(`${label}: ran`, false, e.stack.split('\n').slice(0, 3).join(' ')); }
}
console.log(`\n${path.basename(tablePath)}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
