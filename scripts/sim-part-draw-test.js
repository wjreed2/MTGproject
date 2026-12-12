#!/usr/bin/env node
'use strict';
// Part test P4: draw ("<who> [may] draw(s) <amount>", connive / recruit / learn, "put N of them into your hand" which is not a
// draw, replacements of a draw, "can't draw", drawing from an empty library). Table: scripts/fixtures/parts/draw.json, one row
// per real card: a set-up and the exact outcome the Oracle text and the Comprehensive Rules give. Card rows + IR:
// scripts/fixtures/parts/draw-cards.json (no DB). The reading is engine2/sim/read/draw.js (e.rd); every row also checks that
// no draw effect of its card is left unread.
//
// Steps (seats "me", "op", "op2"; a ref is "seat:Card", "#2" for the second of that name):
//   put        "me:Card" onto the battlefield (zone: another zone; counters; tapped; attach "me:Host")
//   library    { seat: n }  leave exactly n cards in that seat's library (the rest go to exile, out of the way)
//   hand       { seat: n }  fill that seat's hand from its library to n cards (fillers: basic lands unless names given)
//   handCards  { seat: ["Card", …] }  put those cards (from the library) into that hand
//   top        "me:Card"    put that card on top of its library
//   life       { seat: n }
//   cast       "me:Card" (aim "seat:Card" | "player:seat", x, modes, mode, kicked) — resolves at once
//   activate   "me:Card" (k, aim, x, loyalty: true)
//   fire       "me:Card" (k: its k-th trigger; evtObj "seat:Card"; opp "seat": the event's other player; controller)
//   drawStep   "seat"       that seat's draw step: "at the beginning of …" triggers, then the turn's draw (504.1)
//   upkeep     "seat"       that seat's upkeep begins (the next-upkeep delayed draws)
//   pilot      { seat: { declineDraw: bool, letOppDraw: bool, chooseDrawCount: n, wantsDiscard: bool, discard: "land"|"nonland",
//              targetPlayer: "seat", targetPlayers: ["seat", …], namedOpp: "seat", modes: [i] } }  the AI's answers
//   human      "seat"       that seat is the person (engine2/live/human.js); `answers` { what: answer } script its prompts
//   count      { "me:hand": 7 | "+2", "op:library", "me:graveyard", "me:exile", "me:life", "me:Card" (on the battlefield) }
//   mark       "me:hand" (remember a zone's size for "+N")
//   draws      { seat: n }  "whenever you draw a card" events since the last mark (each card drawn is its own event, 121.2)
//   lost       { seat: true | false }  out of the game; `sba` first runs the state-based actions
//   asked      { what: true | false }  the person's seat was (not) asked that question
//   counters   { "me:Card": n }  its +1/+1 counters

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RD = require('../engine2/sim/read/draw');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/draw-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/draw.json');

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
  const pick = (q, dflt) => { asked.push(q.what); return Object.prototype.hasOwnProperty.call(answers, q.what) ? answers[q.what] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); },
    chooseTargetPlayer: (g, ctx, e) => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
    chooseStack: () => null,
    priority: () => null,
  };
}

function runRow(r) {
  const decks = SEATS.slice(0, r.seats || 2).map((s, i) => ((r.decks && r.decks[s]) || []).concat(i === 0 ? [r.card] : []));
  const asked = [];
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: SEATS[i], pilot: r.human === SEATS[i] ? makeHumanPilot(stubD(r.answers || {}, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }   // the turn's first draw is behind us
  t.active = t.games[0];
  const G = s => t.games[SEATS.indexOf(s)];
  if (r.human) G(r.human).isHuman = true;
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name; };
  const bfRef = s => { const [seat, rest] = s.split(':'), g = G(seat); const m = /#(\d+)$/.exec(rest), name = m ? rest.slice(0, m.index) : rest; return { g, o: g.bf.filter(o => nameIs(o, name))[m ? +m[1] - 1 : 0] || null }; };
  const put = (s, zone, mo) => {
    const [seat, name] = s.split(':'), g = G(seat);
    const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => g.you[z].find(x => nameIs(x, name))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + s);
    g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob;
  };
  const playerOf = (g, seat) => (seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(p => p.game === G(seat)) });
  const settle = () => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } };
  const drawsSeen = new Map(t.games.map(g => [g, 0]));
  for (const g of t.games) { const e0 = g.emit.bind(g); g.emit = (ev, evt) => { if (ev === 'draw' && !(evt && evt.controller === 'opp')) drawsSeen.set(g, drawsSeen.get(g) + 1); return e0(ev, evt); }; }
  const marks = {};
  const aimPilot = (g, st) => {
    const aim = st.aim && !/^player:/.test(st.aim) ? bfRef(st.aim).o : null;
    const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1));
    g.pilot.chooseOwnTargets = (gg, c) => one(c);
    g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c);
    g.pilot.chooseCreatures = (gg, c, n) => (aim && c.includes(aim) ? [aim] : c.slice(0, n || 1));
    if (st.aim && /^player:/.test(st.aim)) { const p = playerOf(g, st.aim.slice(7)); g.pilot.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; }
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
      // (t19: a list answers one choice each: Gluntch chooses a player for the counters, then a second for the draw)
      if (o.choosePlayer) { const seq = [].concat(o.choosePlayer); P.choosePlayerFor = (gg, ps) => { const c = seq.length > 1 ? seq.shift() : seq[0]; return ps.find(p => (c === seat ? p === gg : p.game === G(c))) || ps[0]; }; }
    }
  };
  for (const st of r.steps) {
    const tag = `${r.card} [${r.variation}]: ${st.why ? st.why + ' — ' : ''}`;
    if (st.pilot) applyPilot(st.pilot);
    if (st.put) {
      const ob = put(st.put, st.zone, st.attach ? { attachTo: bfRef(st.attach).o } : undefined);
      if (st.counters) for (const [k, v] of Object.entries(st.counters)) (ob.home || G(st.put.split(':')[0])).addCounter(ob, k, v);
      if (st.tapped) ob.tapped = true;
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
      if (st.kicked) info.kicks = 1;
      g.cast(o, info); g.you.pool.length = 0; settle(); if (!st.keepActive) t.active = was;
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
      g.activate(o, rec, info); settle();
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
      for (const x of t.games) { x.turnSeq = (x.turnSeq || 1) + 1; x.turnKey = 'y' + x.turnSeq; x.you.drawnThisTurn = 0; } t.active = G(st.turn);
      if (t.turnNo != null) t.turnNo++;
    } else if (st.mark) {
      for (const k of [].concat(st.mark)) { const [seat, what] = k.split(':'); marks[k] = what === 'life' ? G(seat).you.life : G(seat).you[what].length; }
      for (const g of t.games) drawsSeen.set(g, 0);
    } else if (st.count) {
      for (const [k, want] of Object.entries(st.count)) {
        const [seat, what] = k.split(':'), g = G(seat);
        const got = what === 'life' ? g.you.life : ['hand', 'library', 'graveyard', 'exile'].includes(what) ? g.you[what].length : g.bf.filter(o => nameIs(o, what)).length;
        const w = typeof want === 'string' ? (marks[k] || 0) + +want : want;
        check(`${tag}${k} = ${want}`, got === w, typeof want === "string" ? got + " (was " + (marks[k] || 0) + ")" : got);
      }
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
  // the reading: no draw effect of the card left unread
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
  const un = []; let n = 0;
  const walk = (es, a) => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'draw') { n++; const rd = e.rd || RD.read(e, a, d); if (rd && rd.unread) un.push(rd.unread); } walk(e.sub, a); walk([].concat(e.then || []), a); walk([].concat(e.else || []), a); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a); } };
  if (d) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements', 'handAbilities', 'gyAbilities']) for (const rec of d[k] || []) walk(rec.a.effects, rec.a);
  if (process.env.LOG) for (const g of t.games) for (const l of g.log || []) console.log('    log', SEATS[t.games.indexOf(g)], l.text);
  check(`${r.card}: every draw effect of the card is read (${n})`, !!d && !un.length, un);
}

console.log('part: draw (P4)');
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
