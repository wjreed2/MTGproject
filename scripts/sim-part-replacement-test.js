#!/usr/bin/env node
"use strict";
// Part test P22: replacement effects, damage prevention and regeneration. Table: scripts/fixtures/parts/replacement.json,
// one row per real card: a set-up and the exact outcome the Oracle text and the Comprehensive Rules give (614, 615, 616,
// 701.19). Card rows + IR: scripts/fixtures/parts/replacement-cards.json (no DB). The readings are
// engine2/sim/read/replacement.js (a.rdRep), prevent_damage.js (e.rd, def.rdPrev) and regenerate.js (e.rd); every row also
// checks that no replacement ability, prevention or regeneration of its card is left unread (a row marked "tail" checks the
// opposite: the wording is parked and the reader says so).
//
// Steps are those of sim-part-damage-test.js, plus:
//   dmg        { from: "op:Card", to: "me:Card" | "player:me", n, combat } damage dealt as an effect or in combat would
//   destroy    "me:Card" (noRegen: true "it can't be regenerated");  gy: "me:Card" the card would go to its owner's graveyard
//   draw       "me:2" that seat draws;  fight { att: "op:Card", blockers: ["me:Card"] } one combat damage step
//   where      { "me:Card": "exile" | "library" | "hand" | "graveyard" | "battlefield" };  libPos { "me:Card": "top" | "bottom" }
//   pilot      { seat: { replacement: index (616.1), source: "op:Card" (a source of your choice) } }
//   turn       { turn: seat, only: true } only that seat's turn count moves ("until your next turn")
//   count      also "me:Card.kw.<keyword>" (1/0), "me:Card.tapped", "me:Card.attacking" (1/0), "me:Card.counters.<kind>"
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RR = require('../engine2/sim/read/replacement');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/replacement-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/replacement.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(BASICS.filter(b => !names.some(n => n.startsWith(b))).map(n => Object.assign({}, row(n), { qty: 12 }))) });
const SEATS = ['me', 'op', 'op2'];

// A scripted person (driver stand-in): answers by `what`, records every question.
function stubD(answers, asked) {
  let stub = null;
  const pick = (q, dflt) => { const w = q.what || q.kind; asked.push(w); return Object.prototype.hasOwnProperty.call(answers, w) ? answers[w] : dflt; };   // (T55: a modes menu has kind, no what)
  return (stub = {
    ref2pick: null,
    ref: o => (o && o.def ? o.def.name : o),
    opt: o => ({ name: o && o.def ? o.def.name : String(o) }),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : q.kind === 'modes' ? { modes: [].concat(v) } : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); },
    chooseTargetPlayer: (g, ctx, e) => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
    chooseStack: () => null,
    pickOne: q => { const v = pick(q.what ? q : Object.assign({ what: 'pick_one' }, q), q.dflt); return +v; },
    // the damage prompts (engine2/live/driver.js chooseAnyTarget / chooseDamageTargets), answered by ref: "player:op", "op:Card"
    chooseAnyTarget: (g, ctx, w) => { const v = pick({ what: 'any_target' }, null); return v == null ? null : stub.ref2pick(g, v); },
    chooseDamageTargets: (g, ctx, spec) => { const v = pick({ what: 'damage_targets' }, []); return [].concat(v).map(x => stub.ref2pick(g, x)).filter(p => p && spec.cands.some(c => (c.obj && c.obj === p.obj) || (c.self && p.self) || (c.opp && c.opp === p.opp))).map(p => spec.cands.find(c => (c.obj && c.obj === p.obj) || (c.self && p.self) || (c.opp && c.opp === p.opp))); },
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
  const G = s => t.games[SEATS.indexOf(s)];
  if (r.human) G(r.human).isHuman = true;
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name; };
  D.ref2pick = (g, v) => { if (/^player:/.test(v)) { const q = playerOf(g, v.slice(7)); return q.self ? { self: true } : q.opp ? { opp: q.opp } : null; } const o = bfRef(v).o; return o ? { obj: o } : null; };
  const bfRef = s => { const i0 = s.indexOf(':'), seat = s.slice(0, i0), rest = s.slice(i0 + 1), g = G(seat); const m = /#(\d+)$/.exec(rest), name = m ? rest.slice(0, m.index) : rest; return { g, o: g.bf.filter(o => nameIs(o, name))[m ? +m[1] - 1 : 0] || null }; };
  const put = (s, zone, mo, before) => {
    const i0 = s.indexOf(':'), seat = s.slice(0, i0), name = s.slice(i0 + 1), g = G(seat);
    const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => g.you[z].find(x => nameIs(x, name))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + s);
    g.move(ob, zone || 'battlefield', mo); ob.sick = false; if (before) before(ob); g.flush(); return ob;
  };
  const playerOf = (g, seat) => (seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(p => p.game === G(seat)) });
  const settle = () => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } };
  const drawsSeen = new Map(t.games.map(g => [g, 0]));
  for (const g of t.games) { const e0 = g.emit.bind(g); g.emit = (ev, evt) => { if (ev === 'draw' && !(evt && evt.controller === 'opp')) drawsSeen.set(g, drawsSeen.get(g) + 1); return e0(ev, evt); }; }
  const marks = {}; let heldStack = false;
  const aimPilot = (g, st) => {
    const aims = [].concat(st.aim || []);
    const objs = aims.filter(a => !/^player:/.test(a)).map(a => bfRef(a).o);
    const pls = aims.filter(a => /^player:/.test(a)).map(a => playerOf(g, a.slice(7)));
    const P = g.pilot;
    if (!aims.length || g.isHuman) return;   // the person answers (r.answers)
    const one = c => { const m = c.filter(x => objs.includes(x)); return m.length ? m : c.slice(0, 1); };
    P.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c).slice(0, n || 1);
    const bitten = [];
    P.chooseOwnTargets = (gg, c, n) => { const r = one(c).slice(0, n || 1); bitten.push(...r); return r; };
    P.chooseCreatures = (gg, c, n, why) => { const r = one(c).slice(0, n || 1); if (why === 'bite') bitten.push(...r); return r; };
    if (pls.length) { P.chooseTargetPlayer = () => pls[0]; g.targetOpp = () => pls[0].opp || g.opps[0]; }
    const pick = c => aims.map(x => { if (/^player:/.test(x)) { const q = playerOf(g, x.slice(7)); return c.find(y => !y.obj && ((q.self && y.self) || (q.opp && y.opp === q.opp))); } const o = bfRef(x).o; return c.find(y => y.obj === o); }).filter(Boolean);
    P.chooseDamageTargets = (gg, ctx, spec) => pick(spec.cands.filter(c => !c.obj || !(bitten.includes(c.obj) || [].concat(spec.src || []).includes(c.obj))));
    P.chooseAnyTarget = undefined;
    if (aims.length === 1) P.chooseAnyTarget = (gg, ctx, w) => (pls.length ? pls[0] : { obj: objs[0] });
    if (st.split) P.chooseDistribution = (gg, tg, n) => st.split.slice();
  };
  const applyPilot = spec => {
    for (const [seat, o] of Object.entries(spec)) {
      const g = G(seat), P = g.pilot;
      if ('declineDraw' in o) P.declineDraw = () => o.declineDraw;
      if ('letOppDraw' in o) P.letOppDraw = () => o.letOppDraw;
      if ('chooseDrawCount' in o) P.chooseDrawCount = (gg, max) => Math.min(max, o.chooseDrawCount);
      if ('wantsDiscard' in o) P.wantsDiscard = () => o.wantsDiscard;
      if (o.discard) P.chooseDiscard = (gg, n) => gg.you.hand.filter(c => (o.discard === 'land' ? c.def.isLand : !c.def.isLand)).concat(gg.you.hand).filter((c, i, a) => a.indexOf(c) === i).slice(0, n);
      if (o.targetPlayer) { const p = playerOf(g, o.targetPlayer); P.chooseTargetPlayer = () => p; }
      if (o.targetPlayers) { const ps = o.targetPlayers.map(s => playerOf(g, s)); P.chooseTargetPlayers = (gg, legal) => legal.filter(l => ps.some(p => (p.self && l.self) || (p.opp && l.opp === p.opp))); }
      if (o.namedOpp) P.chooseNamedOpp = (gg, opps) => opps.find(p => p.game === G(o.namedOpp)) || opps[0];
      if (o.modes) P.chooseModes = () => o.modes.slice();
      if ('unlessDamage' in o) P.chooseUnlessDamage = () => o.unlessDamage;
      if ('may' in o) P.chooseMay = () => o.may;
      if (o.damageOrder) P.chooseDamageOrder = (gg, opts) => (o.damageOrder === 'max' ? Math.max(...opts) : Math.min(...opts));
      if ('replacement' in o) P.chooseReplacement = (gg, info, opts) => Math.min(o.replacement, opts.length - 1);
      if (o.source) P.chooseSource = (gg, cands) => cands.find(c => c === bfRef(o.source).o) || null;
      if (o.choosePlayer) P.choosePlayerFor = (gg, ps) => ps.find(p => (o.choosePlayer === seat ? p === gg : p.game === G(o.choosePlayer))) || ps[0];
    }
  };
  for (const st of r.steps) {
    const tag = `${r.card} [${r.variation}]: ${st.why ? st.why + ' — ' : ''}`;
    if (st.pilot) applyPilot(st.pilot);
    if (st.put) {
      if (st.aim) aimPilot(G(st.put.split(':')[0]), st);
      const ob = put(st.put, st.zone, st.attach ? { attachTo: bfRef(st.attach).o } : undefined, o => { if (st.counters) for (const [k, v] of Object.entries(st.counters)) (o.home || G(st.put.split(':')[0])).addCounter(o, k, v); });
      if (st.tapped) ob.tapped = true;
      if (st.level) ob.level = st.level;
      if (st.attacking) { ob.attacking = true; ob.tapped = true; }
      if (st.attachPlayer) ob.enchantsPlayer = G(st.attachPlayer);
      settle();
    } else if (st.library) {
      for (const [seat, n] of Object.entries(st.library)) { const g = G(seat); while (g.you.library.length > n) g.move(g.you.library[g.you.library.length - 1], 'exile'); }
    } else if (st.hand) {
      for (const [seat, n] of Object.entries(st.hand)) { const g = G(seat); while (g.you.hand.length > n) g.move(g.you.hand[g.you.hand.length - 1], 'exile'); while (g.you.hand.length < n && g.you.library.length) { const c = g.you.library.find(x => x.def.isLand) || g.you.library[0]; g.move(c, 'hand'); } }
    } else if (st.handCards) {
      for (const [seat, names] of Object.entries(st.handCards)) for (const n of names) put(seat + ':' + n, 'hand');
    } else if (st.top) {
      const [seat, name] = st.top.split(':'), g = G(seat), c = g.you.library.find(x => nameIs(x, name));
      if (!c) throw new Error('not in library: ' + st.top);
      g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c);
    } else if (st.speed) {   // T75: { speed: { seat: n } } a player's speed (702.179)
      for (const [seat, n] of Object.entries(st.speed)) { G(seat).speed = n; G(seat).dirty(); }
    } else if (st.life) {
      for (const [seat, n] of Object.entries(st.life)) G(seat).you.life = n;
    } else if (st.cast) {
      const [seat] = st.cast.split(':'), g = G(seat);
      aimPilot(g, st);
      const o = put(st.cast, 'hand'); const was = t.active; if (!st.notActive) t.active = g;
      if (st.counterOpp) {                    // an opponent's spell on the stack for this one to counter
        const [os] = st.counterOpp.split(':'), og = G(os), sp = put(st.counterOpp, 'hand');
        for (let i = 0; i < 12; i++) og.you.pool.push('WUBRG');
        const oi = og.castable(sp, 'hand'); if (oi) { const wa = t.active; t.active = og; og.cast(sp, oi); og.you.pool.length = 0; t.active = wa; }
      }
      if (st.lands) for (const l of st.lands) put(seat + ':' + l, 'battlefield');
      if (!st.lands) { for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); g.you.pool.push('C', 'C'); }
      const info = g.castable(o, st.mode || 'hand');
      if (!info) { check(`${tag}${st.cast} can be cast`, false); t.active = was; continue; }
      if (st.x != null) info.x = st.x;
      if (st.kicked != null) info.kicks = +st.kicked;
      if (st.gone) {                         // the target leaves while the spell is on the stack (608.2b)
        const go = bfRef(st.gone), P = go.g.pilot, r0 = P.respond; let done = false;
        P.respond = (v, w) => { if (!done && w.stack.length && go.o.zone === 'battlefield') { done = true; go.g.move(go.o, 'graveyard'); } return r0 ? r0.call(P, v, w) : null; };
      }
      g.cast(o, info); g.you.pool.length = 0;
      if (heldStack) { heldStack = false; t.running = false; }   // T59: stackSpell's spell resolves after this one
      settle(); if (!st.keepActive) t.active = was;
    } else if (st.stackSpell) {            // T59: an opponent's spell cast and left on the stack (for a later activation to aim at)
      const [os] = st.stackSpell.split(':'), og = G(os), sp = put(st.stackSpell, 'hand'); aimPilot(og, st);
      for (let i = 0; i < 12; i++) og.you.pool.push('WUBRG');
      const oi = og.castable(sp, 'hand'); if (!oi) { check(`${tag}${st.stackSpell} can be cast`, false); continue; }
      const wa = t.active; t.active = og; t.running = true; og.cast(sp, oi); og.you.pool.length = 0; t.active = wa; heldStack = true;   // (held: nobody resolves it until the next cast / activation is on the stack)
    } else if (st.payWith) {               // pay a mana cost with that source alone (its mana ability resolves)
      const { g } = bfRef(st.payWith); const plan = g.planPay(Object.assign({ generic: 0, pips: [] }, st.cost || { generic: 1 }));
      if (!plan) { check(`${tag}${st.payWith} can pay`, false); continue; }
      g.pay(plan); settle();
    } else if (st.handAct) {             // a "discard this card: …" ability (channel) from the hand
      const [seat, name] = st.handAct.split(':'), g = G(seat), o = g.you.hand.find(x => nameIs(x, name));
      if (!o) { check(`${tag}${st.handAct} is in hand`, false); continue; }
      aimPilot(g, st);
      if (st.pool) for (let i = 0; i < st.pool; i++) g.you.pool.push('WUBRG');
      const rec = o.def.handAbilities[st.k || 0], info = rec && g.handActivatable(o, rec);
      if (!info) { check(`${tag}hand ability of ${st.handAct} can be activated`, false); continue; }
      g.activateFromHand(o, rec, info); settle();
    } else if (st.activate) {
      const { g, o } = bfRef(st.activate);
      if (!o) { check(`${tag}${st.activate} is on the battlefield`, false); continue; }
      aimPilot(g, st);
      if (st.loyalty) { const was = t.active; t.active = g; g.activateLoyalty(o, o.def.loyaltyAbilities[st.k || 0]); settle(); t.active = was; continue; }
      if (st.pool) for (let i = 0; i < st.pool; i++) g.you.pool.push('WUBRG');
      const rec = o.def.activated[st.k || 0];
      const info = g.activatable(o, rec, st.x);
      if (!info) { check(`${tag}ability ${st.k || 0} of ${st.activate} can be activated`, false); continue; }
      if (st.x != null) info.x = st.x;
      g.activate(o, rec, info); if (heldStack) { heldStack = false; t.running = false; } settle();
    } else if (st.fire) {
      const { g, o } = bfRef(st.fire);
      aimPilot(g, st);
      const rec = o.def.triggers[st.k || 0];
      const evt = Object.assign({ obj: st.evtObj ? bfRef(st.evtObj).o : o, controller: st.controller || 'you' }, st.opp ? { opp: g.opps.find(p => p.game === G(st.opp)) } : {}, st.amount != null ? { amount: st.amount } : {}, st.index != null ? { index: st.index } : {});
      g.queue.push({ src: o, rec, evt }); settle();
    } else if (st.drawStep) {
      const g = G(st.drawStep); t.active = g; g.you.drawnThisTurn = 0; g._phase('draw'); g.emit('draw_step'); g.draw(1, { drawStep: true }); settle();
    } else if (st.upkeep) {
      const g = G(st.upkeep); t.active = g; if (t.nextUpkeep && t.nextUpkeep.length) g.runAt(t.nextUpkeep); if (g.atUpkeep && g.atUpkeep.length) g.runAt(g.atUpkeep); g.emit('upkeep'); settle();
    } else if (st.turn) {
      for (const x of t.games) { if (st.only && x !== G(st.turn)) continue; x.turnSeq = (x.turnSeq || 1) + 1; x.turnKey = 'y' + x.turnSeq; x.you.drawnThisTurn = 0; } t.active = G(st.turn);   // only: just that seat's turn begins (a real turn order)
      if (t.turnNo != null) t.turnNo++;
    } else if (st.mark) {
      for (const k of [].concat(st.mark)) { const [seat, what] = k.split(':'); marks[k] = what === 'life' ? G(seat).you.life : G(seat).you[what].length; }
      for (const g of t.games) drawsSeen.set(g, 0);
    } else if (st.count) {
      for (const [k, want] of Object.entries(st.count)) {
        const i0 = k.indexOf(':'), seat = k.slice(0, i0), what = k.slice(i0 + 1), g = G(seat);
        const [nm, ...path] = what.split('.'); const ob = path.length ? bfRef(seat + ':' + nm).o : null;
        const got = path.length ? (!ob ? 'gone' : path[0] === 'damage' ? ob.damage || 0 : path[0] === 'loyalty' ? (ob.counters && ob.counters.loyalty) || 0 : path[0] === 'tapped' ? +!!ob.tapped : path[0] === 'chosenType' ? +!!ob.chosenType : path[0] === 'attacking' ? +!!ob.attacking : path[0] === 'kw' ? +!!(ob.home || g).hasKw(ob, path.slice(1).join('.')) : path[0] === 'hurt' ? +(ob.hurtKey === g.dmgKey()) : path[0] === 'counters' ? (ob.counters && ob.counters[path[1]]) || 0 : '?')
          : what === 'tokens' ? g.bf.filter(x => x.isToken).length: what === 'poison' ? g.you.poison || 0 : what === 'energy' ? (g.you.pcounters && g.you.pcounters.energy) || 0 : what === 'cmd' ? (G('me').opps.find(p => p.game === g) || {}).cmdDmg || 0 : what === 'hurt' ? +(g.you.hurtKey === g.dmgKey()) : what === 'life' ? g.you.life : ['hand', 'library', 'graveyard', 'exile'].includes(what) ? g.you[what].length : g.bf.filter(o => nameIs(o, what)).length;
        const w = typeof want === 'string' ? (marks[k] || 0) + +want : want;
        check(`${tag}${k} = ${want}`, got === w, typeof want === "string" ? got + " (was " + (marks[k] || 0) + ")" : got);
      }
    } else if (st.dmg) {
      const d = st.dmg, src = d.from ? bfRef(d.from) : { g: G('op'), o: null }, dealer = src.g;
      if (/^player:/.test(d.to)) { const tg = G(d.to.slice(7)); if (tg === dealer) dealer.damageYou(d.n, src.o, { damage: true, combat: !!d.combat }); else { const opp = dealer.opps.find(p => p.game === tg); dealer.damageOpp(opp, d.n, { damage: true, src: src.o, combat: !!d.combat }); dealer.checkOpp(opp); } }
      else { const v = bfRef(d.to); if (!v.o) { check(`${tag}${d.to} is on the battlefield`, false); continue; } if (v.g.isCreature(v.o)) dealer.damageCreature(v.o, d.n, src.o, { combat: !!d.combat }); else dealer.damagePermanent(v.o, d.n, src.o, { combat: !!d.combat }); }
      for (const g of t.games) if (!g.eliminated) g.sba(); settle();
    } else if (st.destroy) {
      const { g, o } = bfRef(st.destroy);
      if (!o) { check(`${tag}${st.destroy} is on the battlefield`, false); continue; }
      g.destroy(o, st.noRegen ? { noRegen: true } : undefined); settle();
    } else if (st.gy) {
      const i0 = st.gy.indexOf(':'), seat = st.gy.slice(0, i0), name = st.gy.slice(i0 + 1), g = G(seat);
      const o = g.bf.find(x => nameIs(x, name)) || ['hand', 'library', 'exile'].map(z => g.you[z].find(x => nameIs(x, name))).find(Boolean);
      if (!o) { check(`${tag}${st.gy} exists`, false); continue; }
      (o.owner && o.owner.move ? o.owner : g).move(o, 'graveyard'); settle();
    } else if (st.draw) {
      const [seat, n] = st.draw.split(':'); G(seat).draw(+n); settle();
    } else if (st.fight) {
      const a = bfRef(st.fight.att), bl = st.fight.blockers.map(x => bfRef(x));
      a.o.attacking = true; a.o.tapped = true; for (const b of bl) { b.o.blocking = a.g.turnKey; (b.o.blockingAtts = b.o.blockingAtts || []).push(a.o); }   // as Table#declareBlocks records them
      a.g.combat = a.g.combat || { attackers: [a.o], blocked: new Set([a.o]) };
      t.fight(a.g, a.o, { dg: bl[0].g, blockers: bl.map(b => b.o) });
      for (const g of t.games) if (!g.eliminated) g.sba(); settle();
    } else if (st.total) {
      for (const [k, want] of Object.entries(st.total)) { const got = k.split('+').reduce((n, x) => { const j = x.lastIndexOf('.'), o = bfRef(x.slice(0, j)).o; return n + ((o && o[x.slice(j + 1)]) || 0); }, 0); check(`${tag}${k} = ${want}`, got === want, got); }
    } else if (st.where) {
      for (const [k, want] of Object.entries(st.where)) { const i0 = k.indexOf(':'), seat = k.slice(0, i0), name = k.slice(i0 + 1), g = G(seat); const z = g.bf.some(x => nameIs(x, name)) ? 'battlefield' : ['hand', 'library', 'graveyard', 'exile', 'command'].find(zz => g.you[zz].some(x => nameIs(x, name))) || 'nowhere'; check(`${tag}${k} is in ${want}`, z === want, z); }
    } else if (st.libPos) {
      for (const [k, want] of Object.entries(st.libPos)) { const [seat, name] = k.split(':'), L = G(seat).you.library, i = L.findIndex(x => nameIs(x, name)); check(`${tag}${k} is on the ${want} of the library`, want === 'top' ? i === 0 : i === L.length - 1 && i >= 0, i + ' of ' + L.length); }
    } else if (st.drawNow) {                 // a draw with no state-based check after it (704.5b: the loss waits for the check)
      const [seat, n] = st.drawNow.split(':'), g = G(seat); g.draw(+n);
      check(`${tag}${seat} drew from an empty library and is still in the game until the check`, !!g.drewEmpty && !g.eliminated, { drewEmpty: !!g.drewEmpty, eliminated: !!g.eliminated });
    } else if (st.handGy) {
      for (const [seat, n] of Object.entries(st.handGy)) { const g = G(seat), got = g.you.hand.length - (marks[seat + ':hand'] || 0) + g.you.graveyard.length - (marks[seat + ':graveyard'] || 0); check(`${tag}${seat}: ${n} cards went to hand and graveyard together`, got === n, got); }
    } else if (st.diedThisTurn != null) {
      G('me').diedThisTurn = st.diedThisTurn;
    } else if (st.draws) {
      for (const [seat, n] of Object.entries(st.draws)) check(`${tag}${seat} drew ${n} card${n === 1 ? '' : 's'}, each its own draw event`, drawsSeen.get(G(seat)) === n, drawsSeen.get(G(seat)));
    } else if (st.sba) { for (const g of t.games) if (!g.eliminated) g.sba(); settle(); }
    else if (st.lost) {
      for (const [seat, want] of Object.entries(st.lost)) { const g = G(seat); check(`${tag}${seat} ${want ? 'has lost' : 'is still in the game'}`, !!g.eliminated === want, { eliminated: !!g.eliminated, drewEmpty: !!g.drewEmpty }); }
    } else if (st.won) {
      for (const [seat, want] of Object.entries(st.won)) { const g = G(seat); check(`${tag}${seat} ${want ? 'has won' : 'has not won'}`, !!(g.won || (t.winner === g)) === want, { won: g.won, over: g.over }); }
    } else if (st.asked) {
      for (const [what, want] of Object.entries(st.asked)) check(`${tag}the person was ${want ? '' : 'not '}asked "${what}"`, asked.includes(what) === want, asked);
    } else if (st.counters) {
      for (const [k, want] of Object.entries(st.counters)) { const { o } = bfRef(k); const got = o ? (o.counters && o.counters['+1/+1']) || 0 : 'gone'; check(`${tag}${k} has ${want} +1/+1 counter${want === 1 ? '' : 's'}`, got === want, got); }
    }
  }
  // the reading: no replacement ability, prevention or regeneration of the card left unread (a tail row: at least one is)
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
  const un = []; let n = 0;
  const walk = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'prevent_damage' || e.op === 'regenerate') { n++; const rd = e.rd; if (!rd) un.push('no reading'); else if (rd.unread) un.push(rd.unread); } walk(e.sub); walk([].concat(e.then || [])); walk([].concat(e.else || [])); for (const o of (e.modes && e.modes.options) || e.options || []) walk(Array.isArray(o) ? o : (o && o.effects) || []); } };
  if (d) for (const k of ['statics', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'replacements', 'handAbilities', 'gyAbilities']) for (const rec of d[k] || []) walk(rec.a.effects);
  if (d) for (const rec of d.replacements || []) { n++; const rr = RR.read(rec, d); if (rr.unread) un.push(rr.unread); }
  if (process.env.LOG) { for (const l of t.games[0].log || []) console.log('    log', l.text); for (const g of t.games) for (const [k, v] of g.skips) console.log('    skip', SEATS[t.games.indexOf(g)], k, [...v].join('; ')); }
  if (r.tail) check(`${r.card}: a wording of the card is parked and its reader says so (${un.length} unread)`, !!d && un.length > 0, un);
  else check(`${r.card}: every replacement, prevention and regeneration of the card is read (${n})`, !!d && !un.length, un);
}

console.log('part: replacement, prevent_damage, regenerate (P22)');
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
