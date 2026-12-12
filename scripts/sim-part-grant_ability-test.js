#!/usr/bin/env node
"use strict";
// Part test P24: grant_ability — an ability GIVEN to a permanent, a card or a player (granted keywords are P1's).
// Table: scripts/fixtures/parts/grant_ability.json, one row per real card: a set-up and the exact outcome the Oracle text
// and the Comprehensive Rules give (113.6 abilities of objects, 113.8 a granted ability's controller, 611 / 613 continuous
// effects and timestamps, 602 activating, 603 triggers, 114 emblems). Card rows + IR: scripts/fixtures/parts/
// grant_ability-cards.json (no DB). The reading is engine2/sim/read/grant_ability.js (e.rd); every row also checks that no
// grant of its card is left unread (a row marked "tail": true checks the opposite: the wording is parked and the reader
// says so).
//
// A row: { card, variation, decks: { me: [...], op: [...] }, seats (2), human: "me", steps: [...] }. "seat:Card" names a
// permanent ("me:Hill Giant", "#2" the second of that name). Steps, in order:
//   put      "me:Card" (zone: "battlefield" default | "hand" | "graveyard" | "library" with top: true (its top card); attach: "op:Host"; tapped; sick; counters)
//   cast     "me:Card" (aim: ["op:Card"] the targets its controller picks; hold: leave it on the stack; x)
//   resolve  true — let the stack resolve (after hold)
//   act      { on: "me:Card", text: "words of the ability", granted: true (an ability it was given) | false (printed),
//              aim, pool: N mana floating, can: false (it must NOT be activatable), hold }
//   has      { "me:Card": { yes: ["words"...], no: ["words"...] } } the activated abilities that permanent has been given
//   mana     { "me:Card": "G" | "any" | "" } what tapping that permanent for mana can make now ("" = nothing)
//   offered  { "me:Card": "words" } / notOffered: the person's seat is (not) offered that ability (engine2/live/legal.js)
//   attack   ["me:Card"...] at: "op" — a whole combat, unblocked;  block: { "op:Blocker": "me:Attacker" } to block
//   kill     "me:Card" (destroy) | leave: "me:Card" to: "hand" | "graveyard" | "exile" | move: { card, attach }
//   gain     { me: 3 } life gained;  upkeep / endStep: "me";  turn: "op" (the next turn begins, that seat's)
//   mark     ["me:life", "me:hand", "me:library", "me:graveyard"] then  count { "me:life": -1, "me:hand": +1,
//            "me:bf:Treasure": 2 (permanents of that name), "me:Card.power" / ".toughness" / ".tapped" /
//            ".counters.+1/+1", ".prepared" (1/0), "me:Card.kw.flying" (1/0), "me:emblems": 1 }  (marked keys are differences)
//   where    { "me:Card": "battlefield" | "graveyard" | "hand" | "exile" | "library" }
//   stack    [{ by: "op", src: "op:Card", text: "words" }] what is on the stack now, top first (use after hold)
//   loyalty  { on: "me:Walker", text: "words", aim } a loyalty ability;  freeze: true — what triggers next stays on the stack
//   ready    "me:Token" — untapped and no longer summoning sick
//   draw "me" — that seat draws a card (dredge replaces it);  castable { "me:Card": "!retrace" } — NOT castable that way;
//   castable with keepActive: true — whoever's turn it is stays ("during your turn");
//   tap ["me:Card"] tapped by hand;  untapStep "me" — that seat's untap step;  counter { "me:Card": { "+1/+1": 2 } } counters put on a permanent
//   permit   "me:Card" — the card (put in exile first) may be cast from exile this turn (then cast with mode: "exile")
//   flash    { "me:Card": true | false } the card in hand may (not) be cast as though it had flash (person's seat: offered)
//   life     { "me": 20 } set that seat's life total (harness);  count "me:Card.damage": damage marked on it now
//   commander "me" that seat's commander enters from the command zone (counts name it by its card name)
//   gyPlay   { "me:Card": true | false | "exileAfter" } that graveyard card may (not) be played now (Game#gyLands / Game#castFromOptions)
//   nomax    { "me": true } that seat has no maximum hand size now (Game#noMaxHand)
//   skips    { "me": "Card" } no gap was recorded for that card;  castable { "me:Card": "flashback" | false }
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const GA = require('../engine2/sim/read/grant_ability');
const L = require('../engine2/live/legal');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/grant_ability-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/grant_ability.json');

let passed = 0, failed = 0;
const quiet = !process.env.V;
function check(label, cond, detail) {
  if (cond) { passed++; if (!quiet) console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(BASICS.filter(b => !names.some(n => n.replace(/ x\d+$/, '') === b)).map(b => Object.assign({}, row(b), { qty: 8 }))) });
const SEATS = ['me', 'op', 'op2'];
const lcq = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'");

// A scripted person (driver stand-in): answers by `what`, records every question.
function stubD(answers, asked) {
  let stub = null;
  const pick = (q, dflt) => { asked.push(q.what); return Object.prototype.hasOwnProperty.call(answers, q.what) ? answers[q.what] : dflt; };
  return (stub = {
    ref2pick: null,
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); },
    chooseTargetPlayer: (g, ctx, e) => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
    chooseStack: () => null,
    pickOne: q => { const v = pick(q.what ? q : Object.assign({ what: 'pick_one' }, q), q.dflt); return +v; },
    chooseAnyTarget: (g, ctx, w) => { const v = pick({ what: 'any_target' }, null); return v == null ? null : stub.ref2pick(g, v); },
    chooseDamageTargets: (g, ctx, spec) => { const v = pick({ what: 'damage_targets' }, []); return [].concat(v).map(x => stub.ref2pick(g, x)).filter(Boolean); },
    priority: () => null,
  });
}

function runRow(r) {
  const decks = SEATS.slice(0, r.seats || 2).map((s, i) => ((r.decks && r.decks[s]) || []).concat(i === 0 ? [r.card] : []));
  const asked = [];
  const D = stubD(r.answers || {}, asked);
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: SEATS[i], pilot: r.human === SEATS[i] ? makeHumanPilot(D) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }   // the turn's first draw is behind us
  t.active = t.games[0];
  const G = s => { const g = t.games[SEATS.indexOf(s)]; if (!g) throw new Error('no seat ' + s); return g; };
  if (r.human) G(r.human).isHuman = true;
  const nameIs = (o, name) => { const nm = (o.def || o).name, fr = (o.frontDef || o.def || o).name; return nm === name || nm.split(' // ')[0] === name || fr === name || fr.split(' // ')[0] === name; };
  const split = s => { const i0 = s.indexOf(':'); return [s.slice(0, i0), s.slice(i0 + 1)]; };
  const bfRef = s => { const [seat, rest] = split(s), g = G(seat); const m = /#(\d+)$/.exec(rest), name = m ? rest.slice(0, m.index) : rest; const all = t.games.flatMap(h => h.bf.filter(o => (o.home || h) === g || h === g && !o.home)).filter((o, i, a) => a.indexOf(o) === i).filter(o => nameIs(o, name)); return { g, o: all[m ? +m[1] - 1 : 0] || null }; };
  const anyRef = s => { const [seat, name] = split(s), g = G(seat); for (const z of ['battlefield', 'graveyard', 'hand', 'exile', 'library', 'command']) { const list = z === 'battlefield' ? g.bf : g.you[z] || []; const o = list.find(x => nameIs(x, name)); if (o) return { g, o, zone: z }; } return { g, o: null, zone: null }; };
  D.ref2pick = (g, v) => { if (/^player:/.test(v)) { const q = playerOf(g, v.slice(7)); return q.self ? { self: true } : q.opp ? { opp: q.opp } : null; } const o = bfRef(v).o; return o ? { obj: o } : null; };
  const put = (s, zone, mo, before) => {
    const [seat, name] = split(s), g = G(seat);
    const m = /#(\d+)$/.exec(name), nm = m ? name.slice(0, m.index) : name;
    const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => g.you[z].find(x => nameIs(x, nm))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + s);
    g.move(ob, zone || 'battlefield', mo); ob.sick = false; if (before) before(ob); g.flush(); return ob;
  };
  const playerOf = (g, seat) => (seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(p => p.game === G(seat)) });
  const settle = () => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (!t.running && t.run) t.run(); } };
  const marks = {};
  const aimPilot = (g, st) => {
    const aims = [].concat(st.aim || []);
    if (!aims.length || g.isHuman) return;
    const objs = aims.filter(a => !/^player:/.test(a)).map(a => anyRef(a).o);
    const pls = aims.filter(a => /^player:/.test(a)).map(a => playerOf(g, a.slice(7)));
    const P = g.pilot;
    const one = c => { const m = objs.filter(x => c.includes(x)); return m.length ? m : c.slice(0, 1); };
    P.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c).slice(0, n || 1);
    P.chooseOwnTargets = (gg, c, n) => one(c).slice(0, n || 1);
    P.chooseCreatures = (gg, c, n) => one(c).slice(0, n || 1);
    P.chooseFlashbackGrant = (gg, c) => one(c)[0];
    if (objs[0]) P.chooseAuraHost = () => objs[0];
    P.chooseGraveyardTargets = (gg, c, n) => one(c).slice(0, n || 1);
    if (pls.length) { P.chooseTargetPlayer = () => pls[0]; g.targetOpp = () => pls[0].opp || g.opps[0]; }
    P.chooseAnyTarget = () => (pls.length ? pls[0] : objs[0] ? { obj: objs[0] } : null);
    P.chooseDamageTargets = (gg, ctx, spec) => aims.map(x => { if (/^player:/.test(x)) { const q = playerOf(g, x.slice(7)); return spec.cands.find(y => !y.obj && ((q.self && y.self) || (q.opp && y.opp === q.opp))); } const o = anyRef(x).o; return spec.cands.find(y => y.obj === o); }).filter(Boolean);
  };
  // The abilities a permanent has: printed ones and the ones it was given (Game#grantedAbilities).
  const abilityOf = (g, o, st) => {
    const recs = st.granted === false ? o.def.activated : st.granted ? (o.home || g).grantedAbilities(o) : o.def.activated.concat((o.home || g).grantedAbilities(o));
    return recs.find(x => lcq(x.a && x.a.text).includes(lcq(st.text))) || null;
  };
  const valOf = key => {
    const [seat, what] = split(key), g = G(seat);
    if (what === 'life') return g.you.life;
    if (what === 'emblems') return (g.emblems || []).length;
    if (what === 'noMaxHand') return g.you.noMaxHand ? 1 : 0;
    if (what === 'pool') return g.you.pool.length;
    if (what === 'landPlays') return g.landPlays();
    if (['hand', 'library', 'graveyard', 'exile'].includes(what)) return g.you[what].length;
    if (/^bf:/.test(what)) return g.bf.filter(o => nameIs(o, what.slice(3)) && (o.home || g) === g).length;
    const m = /^(.*?)\.(power|toughness|tapped|attacking|damage|prepared|counters\.(.+)|kw\.(.+))$/.exec(what);
    if (m) {
      const { o } = bfRef(seat + ':' + m[1]); if (!o) return null;
      const h = o.home || g;
      if (m[2] === 'power' || m[2] === 'toughness') return h.chars(o)[m[2]];
      if (m[2] === 'tapped') return o.tapped ? 1 : 0;
      if (m[2] === 'attacking') return o.attacking ? 1 : 0;
      if (m[2] === 'prepared') return o.prepared ? 1 : 0;   // T52 (722.3a)
      if (m[2] === 'damage') return o.damage || 0;   // T24 (damage marked now)
      if (m[3]) return (o.counters || {})[m[3]] || 0;
      if (m[4]) return h.hasKw(o, m[4]) ? 1 : 0;
    }
    throw new Error('count key not understood: ' + key);
  };
  const nextTurn = seat => {
    t.cleanup();
    for (const x of t.games) { x.turnSeq = (x.turnSeq || 1) + 1; x.turn = (x.turn || 1) + 1; x.turnKey = 'y' + x.turnSeq; x.you.drawnThisTurn = 0; x.phase = 'main1'; x.dirty(); }
    t.round = (t.round || 0) + 1; t.active = G(seat); if (t.epoch != null) t.epoch++;
  };
  const attackWith = (ag, pairs, blocks) => {
    const pOf = h => ag.opps.find(p => p.game === h);
    for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
    if (blocks) for (const [b, a] of Object.entries(blocks)) { const B = bfRef(b), A = bfRef(a); B.g.pilot.chooseBlocks = () => new Map([[A.o, [B.o]]]); }
    let once = true;
    const P = ag.pilot, ca = P.chooseAttackers, cd = P.chooseDefender;
    P.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
    P.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
    t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
    ag.combatPhase(0);
    settle();
    ag.phase = 'main2'; P.chooseAttackers = ca; P.chooseDefender = cd;
  };
  for (const st of r.steps) {
    const tag = `${r.card} [${r.variation}]: ${st.why ? st.why + ' — ' : ''}`;
    try {
    if (st.put) {
      const [seat] = split(st.put);
      if (st.aim) aimPilot(G(seat), st);
      if (st.zone === 'library' && st.top) { const g = G(seat), nm = split(st.put)[1], lib = g.you.library, i = lib.findIndex(x => nameIs(x, nm)); if (i < 0) throw new Error('not in library: ' + st.put); lib.unshift(lib.splice(i, 1)[0]); for (const x of t.games) x.dirty(); continue; }
      const ob = put(st.put, st.zone, st.attach ? { attachTo: bfRef(st.attach).o } : undefined, o => { if (st.counters) for (const [k, v] of Object.entries(st.counters)) (o.home || G(seat)).addCounter(o, k, v); });
      if (st.tapped) ob.tapped = true;
      if (st.sick) ob.sick = true;
      for (const x of t.games) x.dirty();
      settle();
    } else if (st.cast) {
      const [seat] = split(st.cast), g = G(seat);
      aimPilot(g, st);
      const o = anyRef(st.cast).zone === (st.mode === 'flashback' || st.mode === 'retrace' ? 'graveyard' : st.mode === 'exile' ? 'exile' : 'hand') ? anyRef(st.cast).o : put(st.cast, 'hand');
      const was = t.active; if (!st.notActive) t.active = g;
      if (!st.free) { for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); g.you.pool.push('C', 'C'); }
      const info = g.castable(o, st.mode || 'hand');
      if (!info) { check(`${tag}${st.cast} can be cast`, false); g.you.pool.length = 0; t.active = was; continue; }
      if (st.x != null) info.x = st.x;
      if (st.hold) t.running = true;
      g.cast(o, info); g.you.pool.length = 0;
      settle(); if (!st.keepActive && !st.hold) t.active = was;
    } else if (st.resolve) { t.running = false; t.run(); settle();
    } else if (st.act) {
      const a = st.act, { g, o } = bfRef(a.on);
      if (!o) { check(`${tag}${a.on} is on the battlefield`, false); continue; }
      const h = o.home || g;
      aimPilot(h, a);
      const rec = abilityOf(g, o, a);
      if (a.can === false) {
        const info = rec ? (() => { for (let i = 0; i < (a.pool || 0); i++) h.you.pool.push('WUBRG'); const was = t.active; if (a.turnOf) t.active = G(a.turnOf); const x = h.activatable(o, rec); h.you.pool.length = 0; t.active = was; return x; })() : null;
        check(`${tag}"${a.text}" of ${a.on} can't be activated`, !info, rec ? 'activatable' : undefined);
        continue;
      }
      if (!rec) { check(`${tag}${a.on} has "${a.text}"`, false, (o.def.activated.concat(h.grantedAbilities(o))).map(x => String(x.a.text).slice(0, 50))); continue; }
      for (let i = 0; i < (a.pool || 0); i++) h.you.pool.push('WUBRG');
      const was = t.active; if (a.turnOf) t.active = G(a.turnOf);
      const info = h.activatable(o, rec, a.x);
      if (!info) { check(`${tag}"${a.text}" of ${a.on} can be activated`, false); h.you.pool.length = 0; t.active = was; continue; }
      if (a.x != null) info.x = a.x;
      if (a.hold) t.running = true;
      h.activate(o, rec, info); h.you.pool.length = 0; settle(); t.active = was;
    } else if (st.handact) {   // an ability activated from the hand (Masked Bandits): { on, text, pool, aim }
      const a = st.handact, { g, o } = anyRef(a.on);
      const rec = o && o.zone === 'hand' ? (o.def.handAbilities || []).find(x => lcq(x.a && x.a.text).includes(lcq(a.text))) : null;
      if (!rec) { check(`${tag}${a.on} has "${a.text}" in hand`, false); continue; }
      aimPilot(g, a);
      for (let i = 0; i < (a.pool || 0); i++) g.you.pool.push('WUBRG');
      const was = t.active; t.active = g;
      const info = g.handActivatable(o, rec);
      if (!info) { check(`${tag}"${a.text}" of ${a.on} can be activated from the hand`, false); g.you.pool.length = 0; t.active = was; continue; }
      g.activateFromHand(o, rec, info); g.you.pool.length = 0; settle(); t.active = was;
    } else if (st.gyact) {   // an ability activated from the graveyard (Llanowar Greenwidow): { on, text, pool }
      const a = st.gyact, { g, o } = anyRef(a.on);
      const rec = o && o.zone === 'graveyard' ? (o.def.gyAbilities || []).find(x => lcq(x.a && x.a.text).includes(lcq(a.text))) : null;
      if (!rec) { check(`${tag}${a.on} has "${a.text}" in the graveyard`, false); continue; }
      for (let i = 0; i < (a.pool || 0); i++) g.you.pool.push('WUBRG');
      const was = t.active; t.active = g;
      const info = g.graveyardActivatable(o, rec);
      if (!info) { check(`${tag}"${a.text}" of ${a.on} can be activated from the graveyard`, false); g.you.pool.length = 0; t.active = was; continue; }
      g.activateFromGraveyard(o, rec, info); g.you.pool.length = 0; settle(); t.active = was;
    } else if (st.loyalty) {
      const a = st.loyalty, { g, o } = bfRef(a.on);
      if (!o) { check(`${tag}${a.on} is on the battlefield`, false); continue; }
      const h = o.home || g; aimPilot(h, a);
      o.counters.loyalty = a.counters || 12; o.used = {};
      const was = t.active; t.active = h;
      const rec = h.loyaltyOptions(o).find(x => lcq(x.a.text).includes(lcq(a.text)));
      if (!rec) { check(`${tag}${a.on} can use "${a.text}"`, false, h.loyaltyOptions(o).map(x => String(x.a.text).slice(0, 40))); t.active = was; continue; }
      h.activateLoyalty(o, rec); settle(); t.active = was;
    } else if (st.tap) { for (const k of [].concat(st.tap)) { const { g, o } = bfRef(k); if (o) { o.tapped = true; (o.home || g).dirty(); } }
    } else if (st.nomax) { for (const [seat, want] of Object.entries(st.nomax)) { const g = G(seat); check(`${tag}${seat} ${want ? 'has no' : 'has a'} maximum hand size`, g.noMaxHand() === want, g.noMaxHand()); }   // T18 (402.2)
    } else if (st.draw) { const g = G(st.draw); g.draw(1); settle();
    } else if (st.untapStep) { const g = G(st.untapStep); t.active = g; g.untapStep(); settle();
    } else if (st.counter) { for (const [k, cs] of Object.entries(st.counter)) { const { g, o } = bfRef(k); if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; } for (const [kind, n] of Object.entries(cs)) (o.home || g).addCounter(o, kind, n); } settle();
    } else if (st.permit) {   // "me:Card" in exile may be played this turn (the permission a "you may cast it" effect gives)
      const { g, o, zone } = anyRef(st.permit); if (!o || zone !== 'exile') { check(`${tag}${st.permit} is in exile`, false, zone); continue; } o.playableUntil = g.turnSeq;
    } else if (st.freeze) { t.running = true;
    } else if (st.ready) { for (const k of [].concat(st.ready)) { const { g, o } = bfRef(k); if (o) { o.sick = false; o.tapped = false; (o.home || g).dirty(); } }
    } else if (st.has) {
      for (const [k, w] of Object.entries(st.has)) {
        const { g, o } = bfRef(k); if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; }
        const got = (o.home || g).grantedAbilities(o).map(x => lcq(x.a && x.a.text));
        for (const y of w.yes || []) check(`${tag}${k} has "${y}"`, got.some(x => x.includes(lcq(y))), got);
        for (const n of w.no || []) check(`${tag}${k} does not have "${n}"`, !got.some(x => x.includes(lcq(n))), got);
        if (w.n != null) check(`${tag}${k} has ${w.n} granted abilit${w.n === 1 ? 'y' : 'ies'}`, got.length === w.n, got);
      }
    } else if (st.mana) {
      for (const [k, want] of Object.entries(st.mana)) {
        const { g, o } = bfRef(k); if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; }
        const h = o.home || g; h.dirty();
        const src = h.sources().filter(s => s.obj === o);
        const units = [...new Set(src.flatMap(s => (s.options ? s.options.flatMap(op => op.units || []) : s.units || [])))].join('|');
        const two = src.some(s2 => (s2.options ? s2.options.some(op => (op.units || []).length === 2) : (s2.units || []).length === 2));
        const ok = want === '' ? !src.length : want === 'any2' ? two : want === 'any' ? !two && ( /WUBRG/.test(units) || ['W', 'U', 'B', 'R', 'G'].every(c => units.includes(c))) : want.split('').every(c => units.includes(c)) && src.length > 0;
        check(`${tag}${k} taps for ${want === '' ? 'nothing' : want}`, ok, units || '(no mana ability)');
      }
    } else if (st.offered || st.notOffered) {
      const spec = st.offered || st.notOffered, want = !!st.offered;
      for (const [k, words] of Object.entries(spec)) {
        const { g, o } = bfRef(k); if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; }
        const h = o.home || g, was = t.active; if (st.turnOf) t.active = G(st.turnOf);
        for (let i = 0; i < (st.pool || 0); i++) h.you.pool.push('WUBRG');
        const acts = L.legalActions(h, st.instantOnly ? { instantOnly: true } : {}).filter(a => a.type === 'activate' && a.card && a.card.name === o.def.name);
        h.you.pool.length = 0; t.active = was;
        const hit = acts.some(a => lcq(a.label).includes(lcq(words)));
        check(`${tag}the person is ${want ? '' : 'not '}offered "${words}" on ${k}`, hit === want, acts.map(a => a.label));
      }
    } else if (st.attack) {
      const ag = G(split(st.attack[0])[0]), dg = G(st.at || 'op');
      if (st.aim) aimPilot(ag, st);
      attackWith(ag, st.attack.map(k => [bfRef(k).o, dg]), st.block);
    } else if (st.kill) { const { g, o } = bfRef(st.kill); if (!o) { check(`${tag}${st.kill} is on the battlefield`, false); continue; } (o.home || g).destroy(o); settle();
    } else if (st.leave) { const { g, o } = bfRef(st.leave); if (!o) { check(`${tag}${st.leave} is on the battlefield`, false); continue; } (o.home || g).move(o, st.to || 'graveyard'); settle();
    } else if (st.move) { const { o } = bfRef(st.move.card), host = bfRef(st.move.attach).o; o.attachedTo = host; if (o.lastHost) o.lastHost = null; for (const x of t.games) x.dirty(); if (t.epoch != null) t.epoch++; settle();
    } else if (st.life) { for (const [seat, n] of Object.entries(st.life)) { G(seat).you.life = n; G(seat).dirty(); }   // T24: a life total set by the harness
    } else if (st.gain) { for (const [seat, n] of Object.entries(st.gain)) { G(seat).gainLife(n); } settle();
    } else if (st.upkeep) { const g = G(st.upkeep); t.active = g; if (t.nextUpkeep && t.nextUpkeep.length) g.runAt(t.nextUpkeep); if (g.atUpkeep && g.atUpkeep.length) g.runAt(g.atUpkeep); g.emit('upkeep'); settle();
    } else if (st.endStep) { const g = G(st.endStep); t.active = g; g._phase && g._phase('end'); g.emit('end_step'); settle(); g.runAt(g.endStep); settle();
    } else if (st.gainedMana) {   // { ref: [texts it has gained as mana abilities, now] } (Game#manaRecs, granted ones only)
      for (const [k, want] of Object.entries(st.gainedMana)) {
        const { g, o } = bfRef(k); if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; }
        const got = (o.home || g).manaRecs(o).filter(x => x.granted).map(x => lcq(x.a && x.a.text));
        if (process.env.DBG) console.log('      gainedMana', k, JSON.stringify((o.gainedMana || []).map(x => ({ u: x.until && (x.until.seq != null ? { seq: x.until.seq, now: x.until.by.turnSeq } : x.until), e: x.entry, b: o.bfEntries }))));
        check(`${tag}${k} has gained ${want.length ? want.map(w => '"' + w + '"').join(', ') : 'no mana ability'}`, got.length === want.length && want.every(w => got.some(x => x.includes(lcq(w)))), got);
      }
    } else if (st.spend) {   // { seat, mana: "{B}{B}" }: the seat's payment planner pays it from its sources (Game#planPay / pay)
      const g = G(st.spend.seat), cost = require('../engine2/sim/mana').parseCost(st.spend.mana);
      g.dirty(); const plan = g.planPay(cost);
      check(`${tag}${st.spend.seat} can pay ${st.spend.mana}`, !!plan === (st.spend.can !== false));
      if (plan) { g.pay(plan); g.you.pool.length = 0; settle(); }
    } else if (st.beginCombat) {   // the beginning of combat on that seat's turn; a modal trigger takes st.modes (indices)
      const g = G(st.beginCombat); t.active = g; g.phase = 'combat';
      if (st.modes) g.pilot.chooseModes = () => st.modes.slice();
      if (st.aim) aimPilot(g, st);
      g.emit('begin_combat'); settle(); g.phase = 'main1';
    } else if (st.turn) { nextTurn(st.turn); settle();
    } else if (st.mark) { for (const k of [].concat(st.mark)) marks[k] = valOf(k);
    } else if (st.count) {
      for (const [k, want] of Object.entries(st.count)) { const v = valOf(k), got = k in marks ? v - marks[k] : v; check(`${tag}${k} ${k in marks ? 'changed by' : 'is'} ${want}`, got === want, got); }
    } else if (st.where) {
      for (const [k, want] of Object.entries(st.where)) { const z = anyRef(k).zone; check(`${tag}${k} is in ${want}`, z === want, z); }
    } else if (st.stack) {
      // on the stack, or triggered and waiting to be put there (each player's own triggers wait in that player's queue)
      const got = t.stack.slice().reverse().map(it => ({ by: SEATS[t.games.indexOf(it.g)], src: (it.src || it.obj) && (it.src || it.obj).def.name, text: String(it.label || (it.trigger && it.trigger.rec && it.trigger.rec.a.text) || '') }))
        .concat(t.games.flatMap((g, i) => g.queue.map(q => ({ by: SEATS[i], src: q.src && q.src.def.name, text: String((q.rec && q.rec.a && q.rec.a.text) || '') }))));
      check(`${tag}${st.stack.length} on the stack`, got.length === st.stack.length, got);
      st.stack.forEach((w, i) => { const it = got[i]; if (!it) return;
        if (w.by) check(`${tag}stack ${i + 1} is controlled by ${w.by}`, it.by === w.by, it);
        if (w.src) check(`${tag}stack ${i + 1} is an ability of ${w.src}`, it.src === split(w.src)[1], it);
        if (w.text) check(`${tag}stack ${i + 1} says "${w.text}"`, lcq(it.text).includes(lcq(w.text)), it); });
    } else if (st.skips) {
      for (const [seat, name] of Object.entries(st.skips)) { const all = t.games.flatMap(g => [...((g.skips && g.skips.get(name)) || [])]); check(`${tag}no gap recorded for ${name}`, all.length === 0, all); }
    } else if (st.castable) {
      for (const [k, mode0] of Object.entries(st.castable)) { const not = /^!/.test(mode0 || ''), mode = not ? mode0.slice(1) : mode0; const { g, o } = anyRef(k); for (let i = 0; i < 10; i++) g.you.pool.push('WUBRG'); const was = t.active; if (!st.keepActive) t.active = g; const info = o && (mode ? g.castable(o, mode) : (g.castable(o, 'flashback') || null)); g.you.pool.length = 0; t.active = was; check(`${tag}${k} ${not ? "can't be cast with " + mode : mode ? 'can be cast with ' + mode : "can't be cast from there"}`, mode && !not ? !!info : !info, !!info); }
    } else if (st.commander) {   // T24: "me" — that seat's commander (the command-zone object) enters the battlefield
      const g = G(st.commander); if (!g.commander) throw new Error('no commander'); g.move(g.commander, 'battlefield'); g.commander.sick = false; settle();
    } else if (st.gyPlay) {   // T24: { "me:Card": true | false | "exileAfter" } that graveyard card may (not) be played now: a land (Game#gyLands), a spell (Game#castFromOptions)
      for (const [k, want] of Object.entries(st.gyPlay)) { const { g, o, zone } = anyRef(k); if (!o || zone !== 'graveyard') { check(`${tag}${k} is in the graveyard`, false, zone); continue; }
        for (let i = 0; i < 10; i++) g.you.pool.push('WUBRG'); const was = t.active; t.active = g; g.phase = 'main1';
        const opt = o.def.isLand ? null : g.castFromOptions().find(x => x.obj === o), ok = o.def.isLand ? [...g.gyLands()].includes(o) : !!opt; g.you.pool.length = 0; t.active = was;
        check(`${tag}${k} ${want ? 'may' : 'may not'} be played from the graveyard now`, ok === !!want, ok);
        if (want === 'exileAfter') check(`${tag}${k} cast this way is exiled instead of going to the graveyard`, !!(opt && opt.info.exileAfter)); }
    } else if (st.flash) {
      // may the card in hand be cast as though it had flash (Game#flashOk); on the person's seat, is it offered at instant speed
      for (const [k, want] of Object.entries(st.flash)) {
        const { g, o, zone } = anyRef(k); if (!o || zone !== 'hand') { check(`${tag}${k} is in hand`, false, zone); continue; }
        check(`${tag}${k} ${want ? 'may' : 'may not'} be cast as though it had flash`, !!g.flashOk(o.def, o) === !!want);
        if (g.isHuman) { for (let i = 0; i < 10; i++) g.you.pool.push('WUBRG'); const acts = L.legalActions(g, { instantOnly: true }).filter(a => a.type === 'cast' && a.card && a.card.name === o.def.name); g.you.pool.length = 0;
          check(`${tag}the person is ${want ? '' : 'not '}offered ${k} at instant speed`, !!acts.length === !!want, acts.map(a => a.label)); }
      }
    } else if (st.asked) { for (const w of [].concat(st.asked)) check(`${tag}the person was asked "${w}"`, asked.includes(w), asked);
    } else throw new Error('step not understood: ' + JSON.stringify(st));
    } catch (e) { check(`${tag}step ${JSON.stringify(st).slice(0, 80)} ran`, false, String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
  }
  // The reading: nothing of this card's grants is left unread (a tail row: the reader says it is).
  const d = seats[0].deck.unique.find(x => x && (x.name === r.card || (x.frontName || x.name).split(' // ')[0] === r.card || x.name.split(' // ')[0] === r.card));
  const un = [];
  const walk = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'grant_ability' && e.rd && e.rd.unread) un.push(e.rd.unread); walk(e.sub); walk([].concat(e.then || [])); walk([].concat(e.else || [])); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o)); } };
  for (const dd of [d].concat(d && d.backDef ? [d.backDef] : [])) for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities']) for (const rec of (dd && dd[k]) || []) walk(rec.a.effects);
  if (r.tail) check(`${r.card} [${r.variation}]: the reader marks the wording unread (parked)`, un.length > 0);
  else check(`${r.card} [${r.variation}]: no grant of the card is left unread`, un.length === 0, un);
  if (process.env.ASKED) console.log('      asked: ' + JSON.stringify(asked));
  if (process.env.SKIPS) for (const g of t.games) for (const [k, v] of g.skips || []) console.log('      skip ' + g.name + ' ' + k + ': ' + [...v].join(' | '));
  if (process.env.LOG && (process.env.LOG === '1' || r.card.includes(process.env.LOG))) for (const l of t.log || []) console.log('      ' + (l.text || l));
}

const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;
const cards = new Set(), vars = new Map();
for (const r of table.rows) {
  if (only && !only.test(r.card + ' ' + r.variation)) continue;
  cards.add(r.card); vars.set(r.variation, (vars.get(r.variation) || new Set()).add(r.card));
  if (!quiet) console.log(`\n${r.card} — ${r.variation}`);
  try { runRow(r); } catch (e) { check(`${r.card} [${r.variation}] ran`, false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
}
if (process.env.VARS) for (const [v, s] of vars) console.log(String(s.size).padStart(3), v, ' [' + [...s].join('; ') + ']');
console.log(`\npart grant_ability: ${table.rows.length} rows on ${cards.size} cards, ${vars.size} variations: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
