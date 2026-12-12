#!/usr/bin/env node
'use strict';
// Part test P19: graveyard returns, the parts reanimate and return_from_gy (returning or putting cards from a graveyard to
// the battlefield, a hand or the top of a library; from your graveyard, an opponent's, any graveyard, each player's own; under
// your control or its owner's; by type and qualifier: mana value N or less, power N or less, a permanent card, "put there from
// the battlefield this turn"; one target, several, "up to", all; tapped, tapped and attacking; with counters, with a finality
// counter; riders on the returned permanent (gains haste, a black Zombie in addition, exile it at the next end step, "if it
// would leave the battlefield, exile it instead"); Auras returned attached to something legal or staying in the graveyard
// (303.4f); "return this card from your graveyard" and "if this card is in your graveyard"; a target that left the graveyard
// before resolution (608.2b); enters triggers of the new object; Grafdigger's Cage / Rest in Peace; a blink's second half; the
// person's seat choosing what returns).
// Table: scripts/fixtures/parts/reanimate.json; card rows + IR: scripts/fixtures/parts/reanimate-cards.json. The reading is
// engine2/sim/read/reanimate.js (e.rd); every row also checks that no graveyard-return effect of its card is left unread.
//
// Steps: those of scripts/sim-part-discard-test.js, plus
//   controls   { "seat:Card": "seat" }   that seat controls the card on the battlefield (another player's card under yours)
//   attackingIs { "seat:Card": bool }
//   colourIs   { "seat:Card": ["B", …] } its colours now;  subIs { "seat:Card": "zombie" } it has that subtype now
//   notCreature { "seat:Card": bool }    it is not a creature now (the Enduring cycle)
//   counterKind { "seat:Card": { kind: n } }
//   topIs      { seat: "Card" }          the top card of that seat's library
//   attachedTo { "seat:Aura": "seat:Host" | null }
//   holdCast / respond: cast and leave it on the stack; move a card ("seat:Card" to a zone) in response; then resolve
//   moveNow    { "seat:Card": "zone" }  move a card now (in response to a held spell)
//   pick       { seat: ["Card", …] }    that seat's pilot picks these cards first when it chooses cards (chooseCards/chooseUpTo)
//   activatable { "seat:Card": bool }   (T38) its k-th activated ability can (not) be activated now (pool: mana given)
if (process.env.DBGF) require(process.env.DBGF);
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RR = require('../engine2/sim/read/reanimate');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/reanimate-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/reanimate.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(BASICS.filter(b => !names.some(n => n.startsWith(b))).map(n => Object.assign({}, row(n), { qty: 12 }))) });
const SEATS = ['me', 'op', 'op2'];
const ZONES = ['battlefield', 'hand', 'library', 'graveyard', 'exile', 'command', 'stack'];

function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q.what); if (q.private) asked.priv = (asked.priv || new Set()).add(q.what); return Object.prototype.hasOwnProperty.call(answers, q.what) ? answers[q.what] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); },
    chooseTargetPlayer: (g) => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
    chooseStack: () => null,
    priority: () => null,
  };
}

function runRow(r) {
  // every card a step names is in its seat's deck (twice when "#2" is named)
  const named = SEATS.map(() => new Map());
  const note = s => { if (typeof s !== 'string' || !/^(me|op|op2):/.test(s)) return; const [seat, rest] = s.split(':'); const m = /#(\d+)$/.exec(rest), nm = m ? rest.slice(0, m.index) : rest; if (/ Token$/.test(nm) || nm === 'Grizzly Bears' || BASICS.includes(nm) || ZONES.concat(['life']).includes(nm)) return; const mp = named[SEATS.indexOf(seat)]; mp.set(nm, Math.max(mp.get(nm) || 1, m ? +m[1] : 1)); };
  const scan = v => { if (typeof v === 'string') note(v); else if (Array.isArray(v)) v.forEach(scan); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { note(k); scan(x); } };
  scan(r.steps);
  for (const st of r.steps) if (st.handCards) for (const [seat, ns] of Object.entries(st.handCards)) for (const n of ns) note(seat + ':' + n);
  const decks = SEATS.slice(0, r.seats || 2).map((s, i) => ((r.decks && r.decks[s]) || []).concat(i === 0 ? [r.card] : []).concat([...named[i]].filter(([n]) => !(i === 0 && n === r.card)).map(([n, k]) => (k > 1 ? n + ' x' + k : n))));
  const asked = [];
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: SEATS[i], pilot: r.human === SEATS[i] ? makeHumanPilot(stubD(r.answers || {}, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  const G = s => t.games[SEATS.indexOf(s)];
  if (r.human) G(r.human).isHuman = true;
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name || (o.frontDef && o.frontDef.name.split(' // ')[0] === name) || (o.faceDown && (o.faceDown.def.name === name)); };
  const split = s => { const [seat, rest] = s.split(':'); const m = /#(\d+)$/.exec(rest); return { seat, g: G(seat), name: m ? rest.slice(0, m.index) : rest, k: m ? +m[1] - 1 : 0 }; };
  const bfRef = s => { const { g, name, k } = split(s); return { g, o: g.bf.concat(g.foreignBf ? g.foreignBf() : []).filter(o => nameIs(o, name) && (o.ownerCard ? true : (o.home || g) === g || true))[k] || null }; };
  // a card wherever it is, looked for in its owner's zones (and stand-ins of it elsewhere)
  const find = s => { const { g, name, k } = split(s); for (const z of ZONES) { const hit = (g.you[z === 'battlefield' ? 'battlefield' : z] || (z === 'battlefield' ? g.bf : [])).filter(o => nameIs(o, name)); if (hit[k]) return { o: hit[k], z }; } const bf = g.bf.filter(o => nameIs(o, name)); if (bf[k]) return { o: bf[k], z: 'battlefield' }; for (const h of t.games) { const f = h.bf.filter(o => nameIs(o, name) && o.ownerCard && o.ownerCard.h === g); if (f[k]) return { o: f[k], z: 'battlefield' }; } return null; };
  const put = (s, zone, mo) => {
    const { g, name } = split(s);
    const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => g.you[z].find(x => nameIs(x, name))).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + s);
    g.move(ob, zone || 'battlefield', mo); ob.sick = false; if (mo && mo.quiet) for (const x of t.games) x.queue.length = 0; g.flush(); return ob;
  };
  const settle = () => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } };
  const marks = {}; let held = null;
  const refOf = s => { if (/^player:/.test(s)) return null; const b = bfRef(s).o; if (b) return b; const f = find(s); return f && f.o; };
  const aimPilot = (g, st) => {
    const aims = [].concat(st.aims || (st.aim && !/^player:/.test(st.aim) ? [st.aim] : [])).map(refOf).filter(Boolean);
    const decline = st.decline;
    const pickN = (c, n) => (decline ? [] : aims.length ? aims.filter(a => c.includes(a)).slice(0, n || aims.length) : c.slice(0, n || 1));
    const P = g.pilot;
    if (g.isHuman) return;
    P.chooseOwnTargets = (gg, c, n) => pickN(c, n);
    P.chooseEnemyTargets = (gg, c, n, why, legal) => pickN(legal ? legal() : c, n);
    P.chooseCreatures = (gg, c, n) => pickN(c, n);
    P.chooseGraveyardTargets = (gg, c, n) => pickN(c, n);
    P.chooseExileFromGraveyard = (gg, c, n) => pickN(c, n);
    if (aims.length) P.chooseUpTo = (gg, c, n) => pickN(c, n);
    if (st.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, st.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1);
    if (decline) { P.chooseMay = () => false; }
    if (st.mayNo) P.chooseMay = () => false;
    if (st.mayYes) P.chooseMay = () => true;                   // targets as usual, every "you may" answered no
    if (st.aim && /^player:/.test(st.aim)) { const seat = st.aim.slice(7); const p = seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(q => q.game === G(seat)) }; P.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; }
    if (st.modes) P.chooseModes = () => st.modes.slice();
    if (st.keep) { const ks = [].concat(st.keep).map(refOf); P.chooseKeepN = (gg, c) => c.filter(x => ks.includes(x)); P.chooseKeep = (gg, c) => c.find(x => ks.includes(x)) || c[0]; }
  };
  const order = [], chose = new Map(SEATS.map(x => [x, []]));
  for (const g of t.games) {
    const P = g.pilot, seat = SEATS[t.games.indexOf(g)];
    for (const k of ['chooseDiscard', 'chooseFromHand', 'chooseDiscardUpTo', 'chooseUnlessDiscard', 'chooseReveal', 'chooseKeepN', 'wantsDiscard']) {
      const base = P[k]; if (typeof base !== 'function') continue;
      P[k] = function (...args) { if (k === 'chooseDiscard') order.push(seat); chose.get(seat).push(k); return base.apply(this, args); };
    }
  }
  for (const st of r.steps) {
    const tag = `${r.card} [${r.variation}]: ${st.why ? st.why + ' — ' : ''}`;
    if (st.put) {
      const ob = put(st.put, st.zone, Object.assign(st.attach ? { attachTo: bfRef(st.attach).o } : {}, r.steps.some(x => x.fire === st.put) ? { quiet: true } : {}));   // quiet: the row fires this card's trigger itself
      if (st.counters) for (const [k, v] of Object.entries(st.counters)) (ob.home || split(st.put).g).addCounter(ob, k, v);
      if (st.tapped) ob.tapped = true;
      if (st.token) { ob.isToken = true; }
      settle();
    } else if (st.commander) {
      const g = G(st.commander), c = g.you.command.find(o => o.isCommander);
      if (!c) throw new Error('no commander in the command zone: ' + st.commander);
      g.move(c, 'battlefield'); c.sick = false; g.flush(); settle();
    } else if (st.library) {
      for (const [seat, n] of Object.entries(st.library)) { const g = G(seat); while (g.you.library.length > n) { const c = g.you.library[g.you.library.length - 1]; g.you.library.pop(); c.zone = 'void'; } }
    } else if (st.top) {
      for (const s of [].concat(st.top).reverse()) { const { g, name } = split(s); const c = g.you.library.find(x => nameIs(x, name)); if (!c) throw new Error('not in library: ' + s); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); }
    } else if (st.graveyard) {
      for (const s of [].concat(st.graveyard)) put(s, 'graveyard');
    } else if (st.handCards) {
      for (const [seat, names] of Object.entries(st.handCards)) for (const n of names) put(seat + ':' + n, 'hand');
    } else if (st.life) {
      for (const [seat, n] of Object.entries(st.life)) G(seat).you.life = n;
    } else if (st.cast) {
      const { g } = split(st.cast);
      aimPilot(g, st);
      const o = put(st.cast, 'hand'); const was = t.active; t.active = g;
      if (st.counterOpp) {
        const og = split(st.counterOpp).g, sp = put(st.counterOpp, 'hand');
        for (let i = 0; i < 12; i++) og.you.pool.push('WUBRG');
        const oi = og.castable(sp, 'hand');
        if (!oi) { check(`${tag}${st.counterOpp} can be cast`, false); continue; }
        og.move(sp, 'stack'); og.you.pool.length = 0;
        const item = { kind: 'spell', g: og, obj: sp, label: sp.def.name, ctx: {}, resolve: () => { og.move(sp, sp.def.isPermanent ? 'battlefield' : 'graveyard'); } };
        t.stack.push(item);
        for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG');
        const info = g.castable(o, 'hand');
        if (!info) { check(`${tag}${st.cast} can be cast`, false); continue; }
        g.cast(o, info, { aim: item }); g.you.pool.length = 0; settle(); t.active = was; continue;
      }
      for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); g.you.pool.push('C', 'C');
      const info = g.castable(o, st.mode || 'hand');
      if (!info) { check(`${tag}${st.cast} can be cast`, false); t.active = was; continue; }
      if (st.x != null) info.x = st.x;
      if ('kick' in st) info.kicks = st.kick ? 1 : 0;
      if (st.hold) { t.running = true; g.cast(o, info); g.you.pool.length = 0; held = was; continue; }
      g.cast(o, info); g.you.pool.length = 0; settle(); t.active = was;
    } else if (st.activate) {
      const { g, o } = bfRef(st.activate);
      if (!o) { check(`${tag}${st.activate} is on the battlefield`, false); continue; }
      aimPilot(g, st);
      for (let i = 0; i < (st.pool || 8); i++) g.you.pool.push('WUBRG');
      if (st.loyalty != null) { const rec = o.def.loyaltyAbilities[st.loyalty]; if (!g.loyaltyOptions(o).some(x => (x.rec || x) === rec)) { check(`${tag}loyalty ability ${st.loyalty} of ${st.activate} can be activated`, false); continue; } g.activateLoyalty(o, rec); settle(); continue; }
      const rec = o.def.activated[st.k || 0];
      const info = g.activatable(o, rec, st.x);
      if (!info) { check(`${tag}ability ${st.k || 0} of ${st.activate} can be activated`, false); g.you.pool.length = 0; continue; }
      if (st.x != null) info.x = st.x;
      g.activate(o, rec, info); g.you.pool.length = 0; settle();
    } else if (st.activatable) {              // T38: { "seat:Card": bool } its k-th activated ability can (not) be activated now
      for (const [k, want] of Object.entries(st.activatable)) { const { g, o } = bfRef(k); if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; }
        for (let i = 0; i < (st.pool || 8); i++) g.you.pool.push('WUBRG');
        const can = !!g.activatable(o, o.def.activated[st.k || 0], st.x); g.you.pool.length = 0;
        check(`${tag}ability ${st.k || 0} of ${k} can${want ? '' : 'not'} be activated`, can === want, can); }
    } else if (st.gain) {                     // T8: a life gain this turn (Game#gainLife: lifeGainTurn)
      for (const [seat, n] of Object.entries(st.gain)) G(seat).gainLife(n);
    } else if (st.fire) {
      const { g, o } = bfRef(st.fire);
      if (!o) { check(`${tag}${st.fire} is on the battlefield`, false); continue; }
      aimPilot(g, st);
      for (let i = 0; i < (st.pool || 0); i++) g.you.pool.push('WUBRG');
      if (st.counterOpp) {                    // an opponent's spell already on the stack for the trigger to aim at
        const og = split(st.counterOpp).g, sp = put(st.counterOpp, 'hand');
        og.move(sp, 'stack');
        t.stack.push({ kind: 'spell', g: og, obj: sp, label: sp.def.name, ctx: {}, resolve: () => { og.move(sp, sp.def.isPermanent ? 'battlefield' : 'graveyard'); } });
      }
      const rec = o.def.triggers[st.k || 0];
      const evt = Object.assign({ obj: st.evtObj ? refOf(st.evtObj) : o, controller: st.controller || 'you' }, st.opp ? { opp: g.opps.find(p => p.game === G(st.opp)) } : {}, st.event ? { event: st.event } : {});
      g.queue.push({ src: o, rec, evt }); settle();
    } else if (st.endStep) {
      const g = G(st.endStep); t.active = g; g._phase && g._phase('end'); g.emit('end_step'); settle(); g.runAt(g.endStep); settle(); if (process.env.LOG) console.log('    stack after end step:', t.stack.length, t.running, g.queue.length);
    } else if (st.leave) {
      const { g, o } = bfRef(st.leave); if (!o) { check(`${tag}${st.leave} is on the battlefield`, false); continue; }
      (o.home || g).move(o, st.to || 'graveyard'); settle();
    } else if (st.resolve) { t.running = false; t.run(); settle(); if (held) t.active = held; held = null;
    } else if (st.regen) { const { o } = bfRef(st.regen); o.regen = { key: t.turnId(), n: 1 };
    } else if (st.shield) { const { g, o } = bfRef(st.shield); (o.home || g).addCounter(o, 'shield', 1);
    } else if (st.mod) { for (const [k, m] of Object.entries(st.mod)) { const { g, o } = bfRef(k); (o.home || g).addMod(o, Object.assign({ until: 'eot' }, m)); }
    } else if (st.attack) { for (const k of [].concat(st.attack)) { const { o } = bfRef(k); o.attacking = true; o.tapped = true; }
    } else if ('skipped' in st) { const got = t.games.flatMap(h => [...(h.skips || new Map())].filter(([n]) => n === r.card || n === r.card.split(' // ')[0]).flatMap(([, v]) => [...v])); check(`${tag}${st.skipped ? 'a gap is' : 'no gap is'} recorded`, st.skipped ? got.length > 0 : !got.length, got);
    } else if (st.sacPick) {
      for (const [seat, names] of Object.entries(st.sacPick)) { const g = G(seat), P = g.pilot, base = P.chooseSacrifice; P.chooseSacrifice = function (gg, c, n, s) { const want = c.filter(x => names.some(nm => nameIs(x, nm))); const rest = base.call(this, gg, c.filter(x => !want.includes(x)), Math.max(0, n - want.length), s); return want.slice(0, n).concat(rest).slice(0, n); }; P.chooseMaySacrifice = (gg, c) => c.find(x => names.some(nm => nameIs(x, nm))) || null; }
    } else if (st.discardPick) {
      for (const [seat, names] of Object.entries(st.discardPick)) { const g = G(seat), P = g.pilot, base = P.chooseDiscard, baseUp = P.chooseDiscardUpTo;
        const pref = (c, n) => { const want = c.filter(x => names.some(nm => nameIs(x, nm))); return want.slice(0, n).concat(c.filter(x => !want.includes(x))).slice(0, n); };
        P.chooseDiscard = function (gg, n, except, opts) { chose.get(seat).push('chooseDiscard'); order.push(seat); const c = gg.you.hand.filter(o => o !== except && (!opts || !opts.only || opts.only(o))); return pref(c, n); };
        P.chooseDiscardUpTo = function (gg, n, opts) { chose.get(seat).push('chooseDiscardUpTo'); const c = gg.you.hand.filter(o => (!opts || !opts.only || opts.only(o)) && names.some(nm => nameIs(o, nm))); return c.slice(0, n); };
        P.chooseKeepN = function (gg, cs, n) { chose.get(seat).push('chooseKeepN'); return cs.filter(x => !names.some(nm => nameIs(x, nm))).slice(0, n); };
        P.chooseUnlessDiscard = function (gg, alt) { chose.get(seat).push('chooseUnlessDiscard'); return alt.find(x => names.some(nm => nameIs(x, nm))) || null; };
        P.chooseReveal = function (gg, n) { chose.get(seat).push('chooseReveal'); return pref(gg.you.hand.slice(), n); };
        P.wantsDiscard = function () { chose.get(seat).push('wantsDiscard'); return true; };
      }
    } else if (st.casterPick) {
      const seat = st.by || 'me', P = G(seat).pilot;
      P.chooseFromHand = function (gg, owner, pool, n) { chose.get(seat).push('chooseFromHand'); const want = pool.filter(x => st.casterPick.some(nm => nameIs(x, nm))); return want.concat(pool.filter(x => !want.includes(x))).slice(0, n); };
    } else if (st.chose) {
      for (const [seat, want] of Object.entries(st.chose)) { const got = chose.get(seat); check(`${tag}${seat} was asked to choose: ${want.join(', ') || 'nothing'}`, JSON.stringify(got) === JSON.stringify(want), got); }
    } else if (st.cleanup) {
      const g = G(st.cleanup); t.active = g; g.cleanupHand(); settle();
    } else if (st.private) {
      for (const [what, want] of Object.entries(st.private)) check(`${tag}the person's "${what}" prompt was ${want ? '' : 'not '}private`, !!(asked.priv && asked.priv.has(what)) === want, [...(asked.priv || [])]);
    } else if (st.unlogged) {
      // a revealed hand stays hidden from the other seats: no seat's shared log names a card that was only looked at
      const lines = t.games.flatMap(g => (g.log || []).map(l => String(l.text || l)));
      for (const nm of st.unlogged) check(`${tag}no seat's log names ${nm}`, !lines.some(l => l.includes(nm)), lines.filter(l => l.includes(nm)));
    } else if (st.unlessPay) {
      for (const [seat, v] of Object.entries(st.unlessPay)) { const P = G(seat).pilot; P.chooseUnless = () => !!v; }
    } else if (st.madness) {
      for (const [seat, v] of Object.entries(st.madness)) { const P = G(seat).pilot, base = P.mayCast; P.mayCast = function (gg, o, mode) { return mode === 'madness' ? !!v : base ? base.call(this, gg, o, mode) : true; }; }
    } else if (st.activateGy) {
      const { g, name } = split(st.activateGy); const o = g.you.graveyard.find(x => nameIs(x, name));
      if (!o) { check(`${tag}${st.activateGy} is in the graveyard`, false); continue; }
      aimPilot(g, st);
      if (st.sacrifice) { const so = refOf(st.sacrifice); g.pilot.chooseSacrifice = (gg, c, n) => c.filter(x => x === so).concat(c.filter(x => x !== so)).slice(0, n); }
      for (let i = 0; i < (st.pool || 8); i++) g.you.pool.push('WUBRG');
      const rec = (o.def.gyAbilities || [])[st.k || 0];
      const info = rec && g.graveyardActivatable(o, rec);
      if (!info) { check(`${tag}the graveyard ability of ${st.activateGy} can be activated`, false); g.you.pool.length = 0; continue; }
      g.activateFromGraveyard(o, rec, info); g.you.pool.length = 0; settle();
    } else if (st.fireGy) {
      const { g, name } = split(st.fireGy); const o = g.you.graveyard.find(x => nameIs(x, name));
      if (!o) { check(`${tag}${st.fireGy} is in the graveyard`, false); continue; }
      aimPilot(g, st);
      for (let i = 0; i < (st.pool || 0); i++) g.you.pool.push('WUBRG');
      const recs = (o.def.triggers || []).filter(r => !st.event || (r.a.trigger && (r.a.trigger.event === st.event || (st.event === 'landfall' && /land/.test(JSON.stringify(r.a.trigger))))));
      const rec = recs[st.k || 0] || o.def.triggers[0];
      const evt = Object.assign({ obj: st.evtObj ? refOf(st.evtObj) : o, controller: 'you' }, st.event ? { event: st.event } : {});
      const ctx = g._triggerCtx({ src: o, rec, evt });
      if (ctx) g._resolveTrigger({ src: o, rec, evt }, ctx); else if (process.env.LOG) console.log('    (the trigger did not start: its condition)');
      g.you.pool.length = 0; settle();
    } else if (st.attackWith) {
      const g = G(st.attackWith[0].split(':')[0]);
      g.combat = g.combat || { attackers: [], index: 0 };
      for (const k of st.attackWith) { const { o } = bfRef(k); o.attacking = true; o.tapped = true; o.attackedKey = g.turnKey; g.combat.attackers.push(o); if (g.attackPlan) g.attackPlan.set(o, g.opps[0]); }
    } else if (st.hasteIs) { for (const [k, v] of Object.entries(st.hasteIs)) { const { name } = split(k); const h = t.games.find(x => x.bf.some(o => nameIs(o, name))); const o = h && h.bf.find(x => nameIs(x, name)); check(`${tag}${k} has ${v ? '' : 'no '}haste`, !!o && !!h.hasKw(o, 'haste') === v, o ? h.hasKw(o, 'haste') : 'gone'); }
    } else if (st.controls) { for (const [k, seat] of Object.entries(st.controls)) { const { name } = split(k); const hit = t.games.find(h => h.bf.some(o => nameIs(o, name))); check(`${tag}${k} is controlled by ${seat}`, !!hit && hit === G(seat), hit ? SEATS[t.games.indexOf(hit)] : 'nobody'); }
    } else if (st.attackingIs) { for (const [k, v] of Object.entries(st.attackingIs)) { const { name } = split(k); const o = t.games.flatMap(h => h.bf).find(x => nameIs(x, name)); check(`${tag}${k} is ${v ? '' : 'not '}attacking`, !!o && !!o.attacking === v && (!v || t.games.some(h => h.combat && h.combat.attackers.includes(o))), o ? o.attacking : 'gone'); }
    } else if (st.colourIs) { for (const [k, v] of Object.entries(st.colourIs)) { const { name } = split(k); const h = t.games.find(x => x.bf.some(o => nameIs(o, name))); const o = h && h.bf.find(x => nameIs(x, name)); const got = o ? ((h.chars(o).colors || o.def.colors || []).slice().sort().join('')) : 'gone'; check(`${tag}${k} is ${v.join('')}`, got === v.slice().sort().join(''), got); }
    } else if (st.subIs) { const F = require('../engine2/sim/filter'); for (const [k, v] of Object.entries(st.subIs)) { const { name } = split(k); const h = t.games.find(x => x.bf.some(o => nameIs(o, name))); const o = h && h.bf.find(x => nameIs(x, name)); check(`${tag}${k} is a ${v}`, !!o && F.hasSub(h, o, v), o ? F.subsOf(h, o) : 'gone'); }
    } else if (st.exileWith) { for (const [k, src] of Object.entries(st.exileWith)) { const { g, o } = bfRef(k); const s0 = refOf(src); if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; } (o.home || g).move(o, 'exile'); o.exiledWith = s0; } settle();   // "exiled with" a card, as its own exile would mark it
    } else if (st.typeIs) { for (const [k, v] of Object.entries(st.typeIs)) { const { name } = split(k); const h = t.games.find(x => x.bf.some(o => nameIs(o, name))); const o = h && h.bf.find(x => nameIs(x, name)); check(`${tag}${k} is an ${v}`, !!o && o.def.types.has(v), o ? [...o.def.types].join(' ') : 'gone'); }
    } else if (st.notCreature) { for (const [k, v] of Object.entries(st.notCreature)) { const { name } = split(k); const h = t.games.find(x => x.bf.some(o => nameIs(o, name))); const o = h && h.bf.find(x => nameIs(x, name)); check(`${tag}${k} is ${v ? 'not ' : ''}a creature`, !!o && !h.isCreature(o) === v, o ? h.isCreature(o) : 'gone'); }
    } else if (st.counterKind) { for (const [k, want] of Object.entries(st.counterKind)) { const { name } = split(k); const o = t.games.flatMap(h => h.bf).find(x => nameIs(x, name)); for (const [kind, n] of Object.entries(want)) { const got = o ? (o.counters && o.counters[kind]) || 0 : -1; check(`${tag}${k} has ${n} ${kind} counter(s)`, got === n, got); } }
    } else if (st.topIs) { for (const [seat, nm] of Object.entries(st.topIs)) { const top = G(seat).you.library[0]; check(`${tag}${seat}'s library top is ${nm}`, !!top && nameIs(top, nm), top ? top.def.name : 'empty'); }
    } else if (st.attachedTo) { for (const [k, v] of Object.entries(st.attachedTo)) { const { name } = split(k); const o = t.games.flatMap(h => h.bf).find(x => nameIs(x, name)); const host = v ? refOf(v) : null; check(`${tag}${k} is attached to ${v || 'nothing'}`, v ? !!o && o.attachedTo === host : !o, o ? (o.attachedTo ? o.attachedTo.def.name : 'unattached') : 'not on the battlefield'); }
    } else if (st.moveNow) { for (const [k, z] of Object.entries(st.moveNow)) { const f = find(k); const { g } = split(k); if (!f) { check(`${tag}${k} exists`, false); continue; } g.move(f.o, z); }
    } else if (st.pick) {
      for (const [seat, names] of Object.entries(st.pick)) { const P = G(seat).pilot; const pref = (c, n) => { const want = c.filter(x => names.some(nm => nameIs(x, nm))); return want.concat(c.filter(x => !want.includes(x))).slice(0, n); }; P.chooseCards = (gg, c, n) => pref(c, n); P.chooseUpTo = (gg, c, n) => c.filter(x => names.some(nm => nameIs(x, nm))).slice(0, n); P.chooseGraveyardTargets = (gg, c, n) => pref(c, n); }
    } else if (st.tappedIs) { for (const [k, v] of Object.entries(st.tappedIs)) { const { o } = bfRef(k); check(`${tag}${k} is ${v ? '' : 'un'}tapped`, !!o && !!o.tapped === v, o ? o.tapped : 'gone'); }
    } else if (st.counterIs) { for (const [k, v] of Object.entries(st.counterIs)) { const { o } = bfRef(k); const n = o ? (o.counters && o.counters['+1/+1']) || 0 : -1; check(`${tag}${k} has ${v} +1/+1 counter(s)`, n === v, n); }
    } else if (st.damageFrom) { const s0 = refOf(st.damageFrom.src), { g, o } = bfRef(st.damageFrom.to); const was = t.active; t.active = s0.home; g.dmgBatch(() => g.damageCreature(o, st.damageFrom.n, s0)); settle(); t.active = was;
    } else if (st.keepPick) { for (const [seat, names] of Object.entries(st.keepPick)) { const P = G(seat).pilot; P.chooseKeepN = (gg, c) => c.filter(x => names.some(nm => nameIs(x, nm))); }
    } else if (st.order) { check(`${tag}choices asked in the order ${st.order.join(', ')}`, JSON.stringify(order) === JSON.stringify(st.order), order);
    } else if (st.upkeep) { const g = G(st.upkeep); t.active = g; for (const x of t.games) x.turnKey = 'u' + SEATS.indexOf(st.upkeep); g._phase ? g._phase('upkeep') : null; g.emit('upkeep'); settle(); if (g.atUpkeep && g.atUpkeep.length) { g.runAt(g.atUpkeep); settle(); }
    } else if (st.active) { t.active = G(st.active);
    } else if (st.keepCmd) { for (const [seat, v] of Object.entries(st.keepCmd)) G(seat).returnExiledCommander = () => !!v;
    } else if (st.sba) { for (const g of t.games) if (!g.eliminated) g.sba(); settle(); }
    else if (st.mark) {
      for (const k of [].concat(st.mark)) { const [seat, what] = k.split(':'); marks[k] = what === 'life' ? G(seat).you.life : G(seat).you[what].length; }
    } else if (st.count) {
      for (const [k, want] of Object.entries(st.count)) {
        const [seat, what] = k.split(':'), g = G(seat);
        const got = what === 'life' ? g.you.life : ['hand', 'library', 'graveyard', 'exile', 'command'].includes(what) ? g.you[what].length : / Token$/.test(what) ? g.bf.filter(o => o.isToken && (o.def.name === what.slice(0, -6) || o.def.subLc.includes(what.slice(0, -6).toLowerCase()))).length : g.bf.filter(o => nameIs(o, what)).length;
        const w = typeof want === 'string' ? (marks[k] || 0) + +want : want;
        check(`${tag}${k} = ${want}`, got === w, typeof want === 'string' ? got + ' (was ' + (marks[k] || 0) + ')' : got);
      }
    } else if (st.where) {
      for (const [k, want] of Object.entries(st.where)) { const f = find(k); const got = f ? f.z : 'gone'; check(`${tag}${k} is in ${want}`, got === want, got); }
    } else if (st.faceDown) {
      for (const [k, want] of Object.entries(st.faceDown)) { const f = find(k); const got = !!(f && f.z === 'exile' && f.o.exiledFaceDown); check(`${tag}${k} is ${want ? '' : 'not '}face down in exile`, got === want, f ? f.z : 'gone'); }
    } else if (st.playable) {
      for (const [k, who] of Object.entries(st.playable)) { const f = find(k); const pg = who ? G(who) : null; const o = f && f.o; const stand = o && pg && pg.you.exile.find(x => x === o || (x.stolen && x.stolen.card === o)); const got = !!(o && f.z === 'exile' && pg && (pg.exilePlayable(stand || o))); const any = !!(o && t.games.some(h => { const s2 = h.you.exile.find(x => x === o || (x.stolen && x.stolen.card === o)); return s2 && h.exilePlayable(s2); })); check(`${tag}${k} ${who ? 'may be played by ' + who : 'may not be played by anyone'}`, who ? got : !any, { zone: f && f.z, got, any }); }
    } else if (st.exiledWith) {
      for (const [k, src] of Object.entries(st.exiledWith)) { const f = find(k); const s = src ? refOf(src) : null; const got = f && f.o.exiledWith; check(`${tag}${k} is ${src ? 'exiled with ' + src : 'linked to nothing'}`, src ? got === s && !!s : !got, got ? got.def.name : got); }
    } else if (st.fresh) {
      for (const [k] of Object.entries(st.fresh)) { const { o } = bfRef(k); const cs = o && Object.values(o.counters || {}).reduce((a, b) => a + b, 0); check(`${tag}${k} came back as a new object (summoning sick, no counters, no Aura)`, !!o && o.sick && !cs && !(o.home || G(k.split(':')[0])).bf.some(x => x.attachedTo === o), o ? { sick: o.sick, counters: o.counters } : 'gone'); }
    } else if (st.askedAny) { check(`${tag}the person was asked (${asked.join(', ')})`, asked.length > 0, asked);
    } else if (st.asked) {
      for (const [what, want] of Object.entries(st.asked)) check(`${tag}the person was ${want ? '' : 'not '}asked "${what}"`, asked.includes(what) === want, asked);
    } else if (st.pilot) {
      for (const [seat, o] of Object.entries(st.pilot)) { const P = G(seat).pilot; if (o.decline) { P.chooseMay = () => false; } if (o.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, o.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1); if ('keepCommander' in o) G(seat).returnExiledCommander = () => !o.keepCommander; if (o.noSac) { P.chooseMaySacrifice = () => null; P.chooseMay = () => false; } }
    }
  }
  // the reading: no discard effect of the card left unread
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
  const un = []; let n = 0;
  const walk = (es, a) => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'reanimate' || e.op === 'return_from_gy') { n++; const rd = e.rd && e.rd.gy ? e.rd : RR.read(e, a, d); if (!rd || rd.unread) un.push(rd ? rd.unread : 'no reading'); } walk(e.sub, a); walk([].concat(e.then || []), a); walk([].concat(e.else || []), a); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a); } };
  if (d) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements', 'handAbilities', 'gyAbilities', 'manaAbilities']) for (const rec of d[k] || []) walk(rec.a.effects, rec.a);
  if (process.env.LOG) for (const g of t.games) for (const l of g.log || []) console.log('    log', SEATS[t.games.indexOf(g)], l.text);
  if (process.env.LOG) for (const g of t.games) for (const [k, v] of g.skips || []) console.log('    skip', SEATS[t.games.indexOf(g)], k, [...v].join(' / '));
  check(`${r.card}: every graveyard-return effect of the card is read (${n})`, !!d && !un.length, un);
}

console.log('part: reanimate + return_from_gy (P19)');
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
// Heroic Return's "This spell costs {2} less to cast if a creature is attacking you" (read/branch.js 'attacked_you'): the cost
// it asks with an opponent's creature attacking you, then attacking someone else, then none
if (!process.env.ROW || process.env.ROW === 'Heroic Return') {
  console.log('Heroic Return [cost: "if a creature is attacking you"]');
  const seats = [['Heroic Return'], ['Hill Giant'], ['Savannah Lions']].map((ns, i) => ({ deck: sim.loadDeck(deckOf(ns)), name: SEATS[i], pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  const [me, op, op2] = t.games;
  const hr = me.you.library.find(o => o.def.name === 'Heroic Return'); me.move(hr, 'hand');
  const hg = op.you.library.find(o => o.def.name === 'Hill Giant'); op.move(hg, 'battlefield');
  const mv = () => { me.dirty(); const c = me.spellCost(hr); return c && c.generic; };
  const base = mv();
  hg.attacking = true; op.attackPlan = new Map([[hg, op.opps.find(p => p.game === me)]]);
  const at = mv();
  op.attackPlan = new Map([[hg, op.opps.find(p => p.game === op2)]]);
  const other = mv();
  check('{5}{W} with nothing attacking; {2} less with a creature attacking you; full again when it attacks another player', base === 5 && at === 3 && other === 5, [base, at, other]);
  check('nothing flagged', !(me.skips && me.skips.get('Heroic Return')), me.skips && [...(me.skips.get('Heroic Return') || [])]);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
