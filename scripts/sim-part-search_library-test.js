#!/usr/bin/env node
'use strict';
// Part test P17: search_library (CR 701.23; reveal 701.20, scry 701.22, surveil 701.25, mill 701.17 as the search cards use
// them). What may be found (a basic land, a card by type, subtype, name, mana value, power or colour, any card); where it
// goes (hand, battlefield, battlefield tapped, top of library after the shuffle, graveyard, exile face down); revealed or
// not (701.23e); several and "up to"; "with different names"; finding nothing when the quality is hidden (701.23b) and
// having to find "a card" (701.23d); another player's library, each player's, "its controller may search"; "that player
// shuffles" and no shuffle without the word; "can't search" and Aven Mindcensor's top four (701.23f); the tempting offer;
// picks among cards looked at, their order, scry / surveil choices and mill with fewer cards than asked. The reading is
// engine2/sim/read/search_library.js (e.rd); every row checks that no search effect of its card is left unread.
//
// (header kept from the harness this one was copied from:)
// Part test P14: life (gain_life, lose_life, drain; CR 119). Who gains or loses (you, a target player, each opponent, each
// player, the controller of the permanent or spell acted on, the player an event is about); fixed, X and counted amounts
// ("equal to its power", "for each", half or a third rounded up / down); a drain whose gain is fixed or equal to the life
// actually lost; loss of life is not damage (no prevention, no lifelink); "can't gain life", "can't lose life" and a life
// total that can't change; gains doubled, increased, prevented or turned into a loss by replacements (616.1: the affected
// player orders them; the person is asked); "whenever you gain life" once per event and once per lifelink source in combat;
// life totals set or exchanged (119.5: a gain or loss of the difference); paying life (119.4) versus losing it; lifelink on
// noncombat damage to a planeswalker; a player at 0 or less life losing at the next state-based check (704.5a), not in the
// middle of a resolution. Table: scripts/fixtures/parts/life.json; card rows + IR: scripts/fixtures/parts/life-cards.json.
// The reading is engine2/sim/read/gain_life.js (+ lose_life.js, drain.js; e.rd); every row also checks that no life effect
// of its card is left unread.
//
// Steps: those of scripts/sim-part-destroy-test.js, plus
//   combat   { attackers: ["me:Card", …], at: "op" }   a real combat (no blocks)
//   active   "op"                                     whose turn it is
//   out      { "op": true }                           eliminated (or not)
//   counters { "me:Card": { "+1/+1": 2 } }            counters on a permanent
//   damage   { src: "me:Card", to: "op:Card" | "player:op", n: 2 }   noncombat damage from a source (Game#damage…)

if (process.env.DBGF) require(process.env.DBGF);
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RSL = require('../engine2/sim/read/search_library');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/search_library-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/search_library.json');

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
  const pick = (q, dflt) => { asked.push(q.what); asked.q = asked.q || []; asked.q.push(q); return Object.prototype.hasOwnProperty.call(answers, q.what) ? answers[q.what] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    ask: (q, map) => { const v = pick(Object.assign({}, q, { what: q.what || q.kind }), null); return map(v == null ? q.default : q.kind === 'modes' ? { modes: [].concat(v) } : { choose: [].concat(v) }); },
    opt: o => (o && o.def ? { name: o.def.name } : null),
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); },
    chooseTargetPlayer: (g) => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
    chooseStack: () => null,
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.findIndex(o => String(o).startsWith(v)); return i < 0 ? q.dflt || 0 : i; },
    priority: () => null,
    ninjutsuStep: () => {},   // (the person's ninjutsu window in combat: none here)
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
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name || (o.faceDown && (o.faceDown.def.name === name)); };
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
    if (st.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, st.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1);
    if (aims.length) { P.chooseAnyTarget = () => ({ obj: aims[0] }); }
    if (decline) { P.chooseMay = () => false; }
    if (st.accept) { P.chooseMay = () => true; }
    if (st.aim && /^player:/.test(st.aim)) { const seat = st.aim.slice(7); const p = seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(q => q.game === G(seat)) }; P.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; }
    if (st.aimPlayers) { const want = st.aimPlayers.map(x => (x === SEATS[t.games.indexOf(g)] ? 'self' : G(x))); P.chooseTargetPlayers = (gg, legal) => legal.filter(p => want.includes(p.self ? 'self' : p.opp && p.opp.game)); }
    if (st.modes) P.chooseModes = () => st.modes.slice();
    if (st.keep) { const ks = [].concat(st.keep).map(refOf); P.chooseKeepN = (gg, c) => c.filter(x => ks.includes(x)); P.chooseKeep = (gg, c) => c.find(x => ks.includes(x)) || c[0]; }
  };
  for (const st of r.steps) {
    const tag = `${r.card} [${r.variation}]: ${st.why ? st.why + ' — ' : ''}`;
    if (st.put) {
      const ob = put(st.put, st.zone, Object.assign(st.attach ? { attachTo: bfRef(st.attach).o } : {}, r.steps.some(x => x.fire === st.put) ? { quiet: true } : {}));   // quiet: the row fires this card's trigger itself
      if (st.counters) for (const [k, v] of Object.entries(st.counters)) (ob.home || split(st.put).g).addCounter(ob, k, v);
      if (st.tapped) ob.tapped = true;
      if (st.untapped) ob.tapped = false;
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
    } else if (st.fire) {
      const { g, o } = bfRef(st.fire);
      if (!o) { check(`${tag}${st.fire} is on the battlefield`, false); continue; }
      aimPilot(g, st);
      if (st.counterOpp) {                    // an opponent's spell already on the stack for the trigger to aim at
        const og = split(st.counterOpp).g, sp = put(st.counterOpp, 'hand');
        og.move(sp, 'stack');
        t.stack.push({ kind: 'spell', g: og, obj: sp, label: sp.def.name, ctx: {}, resolve: () => { og.move(sp, sp.def.isPermanent ? 'battlefield' : 'graveyard'); } });
      }
      const rec = o.def.triggers[st.k || 0];
      const evt = Object.assign({ obj: st.evtObj ? refOf(st.evtObj) : o, controller: st.controller || 'you' }, st.opp ? { opp: g.opps.find(p => p.game === G(st.opp)) } : {}, st.event ? { event: st.event } : {});
      g.queue.push({ src: o, rec, evt }); settle();
    } else if (st.endStep) {
      const g = G(st.endStep); t.active = g; g.runAt(g.endStep); settle(); if (process.env.LOG) console.log('    stack after end step:', t.stack.length, t.running, g.queue.length);
    } else if (st.leave) {
      const { g, o } = bfRef(st.leave); if (!o) { check(`${tag}${st.leave} is on the battlefield`, false); continue; }
      (o.home || g).move(o, st.to || 'graveyard'); settle();
    } else if (st.resolve) { t.running = false; t.run(); settle(); if (held) t.active = held; held = null;
    } else if (st.regen) { const { o } = bfRef(st.regen); o.regen = { key: t.turnId(), n: 1 };
    } else if (st.shield) { const { g, o } = bfRef(st.shield); (o.home || g).addCounter(o, 'shield', 1);
    } else if (st.mod) { for (const [k, m] of Object.entries(st.mod)) { const { g, o } = bfRef(k); (o.home || g).addMod(o, Object.assign({ until: 'eot' }, m)); }
    } else if (st.attack) { for (const k of [].concat(st.attack)) { const { o } = bfRef(k); o.attacking = true; o.tapped = true; }
    } else if ('skipped' in st) { const got = t.games.flatMap(h => [...(h.skips || new Map())].filter(([n]) => n === r.card || n === r.card.split(' // ')[0]).flatMap(([, v]) => [...v])); check(`${tag}${st.skipped ? 'a gap is' : 'no gap is'} recorded`, st.skipped ? got.length > 0 : !got.length, got);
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
    } else if (st.combat) {
      const ag = split(st.combat.attackers[0]).g, dg = G(st.combat.at), pOf = h => ag.opps.find(p => p.game === h);
      const atk = st.combat.attackers.map(k => bfRef(k).o).filter(Boolean);
      for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
      let once = true;
      ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(atk.map(a => [a, pOf(dg)])); return atk; };
      ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
      const was = t.active; t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
      ag.combatPhase(0); settle(); ag.phase = 'main1'; t.active = was;
    } else if (st.noActivate) {
      const { g, o } = bfRef(st.noActivate); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
      check(`${tag}${st.noActivate} can't be activated`, !!o && !g.activatable(o, o.def.activated[st.k || 0]), !!o); g.you.pool.length = 0;
    } else if (st.phase) { for (const [seat, ph] of Object.entries(st.phase)) { G(seat).phase = ph; t.step = ph; }
    } else if (st.active) { t.active = G(st.active); for (const x of t.games) x.phase = x === t.active ? 'main1' : 'opp';
    } else if (st.out) {
      for (const [seat, want] of Object.entries(st.out)) check(`${tag}${seat} is ${want ? '' : 'not '}out of the game`, !!G(seat).eliminated === want, { life: G(seat).you.life, out: !!G(seat).eliminated });
    } else if (st.counters && !st.put) {
      for (const [k, want] of Object.entries(st.counters)) { const { o } = bfRef(k); for (const [kind, n] of Object.entries(want)) { const got = o && o.counters ? o.counters[kind] || 0 : 0; check(`${tag}${k} has ${n} ${kind}`, got === n, got); } }
    } else if (st.damage) {
      const { g, o: src } = bfRef(st.damage.src);
      if (/^player:/.test(st.damage.to)) { const v = G(st.damage.to.slice(7)); if (v === g) g.damageYou(st.damage.n, src, { damage: true }); else g.damageOpp(g.opps.find(p => p.game === v), st.damage.n, { damage: true, src }); }
      else { const { o } = bfRef(st.damage.to); if (o.counters && (o.counters.loyalty != null || o.counters.defense != null) && !(o.home || g).isCreature(o)) g.damagePermanent(o, st.damage.n, src); else g.damageCreature(o, st.damage.n, src); }
      settle();
    } else if (st.handAct) {
      const { g } = split(st.handAct); aimPilot(g, st);
      const o = put(st.handAct, 'hand'); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG');
      const rec = o.def.handAbilities[st.k || 0], info = rec && g.handActivatable(o, rec);
      if (!info) { check(`${tag}${st.handAct} can be activated from the hand`, false); g.you.pool.length = 0; continue; }
      g.activateFromHand(o, rec, info); g.you.pool.length = 0; settle();
    } else if (st.isTapped) {
      for (const [k, want] of Object.entries(st.isTapped)) { const { o } = bfRef(k); check(`${tag}${k} is ${want ? '' : 'un'}tapped`, !!o && !!o.tapped === want, o ? !!o.tapped : 'not on the battlefield'); }
    } else if (st.controls) {
      for (const [k, seat] of Object.entries(st.controls)) { const nm = split(k).name; const h = G(seat); const o = h.bf.find(x => nameIs(x, nm)); check(`${tag}${seat} controls ${nm}`, !!o, h.bf.map(x => x.def.name).slice(-5)); }
    } else if (st.libTop) {
      for (const [seat, names] of Object.entries(st.libTop)) { const L = G(seat).you.library.slice(0, names.length).map(o => o.def.name); check(`${tag}${seat}'s library starts ${names.join(', ')}`, JSON.stringify(L) === JSON.stringify(names), L); }
    } else if (st.libNth) {
      for (const [seat, [k, nm]] of Object.entries(st.libNth)) { const o = G(seat).you.library[k - 1]; check(`${tag}${seat}'s library has ${nm} at ${k} from the top`, !!o && nameIs(o, nm), o ? o.def.name : 'none'); }
    } else if (st.libBottom) {
      for (const [seat, names] of Object.entries(st.libBottom)) { const lib = G(seat).you.library; const L = lib.slice(lib.length - names.length).map(o => o.def.name); check(`${tag}${seat}'s library ends ${names.join(', ')}`, JSON.stringify(L) === JSON.stringify(names), L); }
    } else if (st.logHas) {
      const all = t.games.flatMap(h => (h.log || []).map(l => l.text)).join('\n');
      for (const [txt, want] of Object.entries(st.logHas)) check(`${tag}the log ${want ? 'says' : 'does not say'} "${txt}"`, all.includes(txt) === want, want ? all.split('\n').slice(-8).join(' | ') : undefined);
    } else if (st.prompt) {
      const q = (asked.q || []).filter(x => x.what === st.prompt.what).pop();
      check(`${tag}the person is asked "${st.prompt.what}"`, !!q, asked);
      if (q) for (const [k, v] of Object.entries(st.prompt)) if (k !== 'what') { const got = k === 'cands' ? q.cands.map(c => c.def ? c.def.name : c).sort() : q[k]; check(`${tag}prompt ${k} = ${JSON.stringify(v)}`, JSON.stringify(got) === JSON.stringify(k === 'cands' ? v.slice().sort() : v), got); }
    } else if (st.shuffled) {
      for (const [seat, want] of Object.entries(st.shuffled)) { const g = G(seat); const n = g._shuffles || 0; check(`${tag}${seat}'s library was ${want ? '' : 'not '}shuffled`, (n > (marks['shuf:' + seat] || 0)) === want, n); }
    } else if (st.markShuffle) {
      for (const g of t.games) { if (!g._shufWrap) { const s0 = g.shuffle.bind(g); g.shuffle = arr => { if (arr === g.you.library) g._shuffles = (g._shuffles || 0) + 1; return s0(arr); }; g._shufWrap = true; } marks['shuf:' + SEATS[t.games.indexOf(g)]] = g._shuffles || 0; }
    } else if (st.search) {
      // the names are taken in order, each once ("Forest#2": the second Forest still to be found)
      for (const [seat, fn] of Object.entries(st.search)) { const P = G(seat).pilot, left = fn === 'none' ? [] : [].concat(fn); P.chooseSearch = (gg, c, n) => { const out = []; for (const nm0 of left.slice()) { if (out.length >= n) break; const m = /#(\d+)$/.exec(nm0), nm = m ? nm0.slice(0, m.index) : nm0; const hit = c.filter(x => nameIs(x, nm) && !out.includes(x))[m ? +m[1] - 1 : 0] || c.find(x => nameIs(x, nm) && !out.includes(x)); if (hit) { out.push(hit); left.splice(left.indexOf(nm0), 1); } } return out; }; }
    } else if (st.pilot) {
      for (const [seat, o] of Object.entries(st.pilot)) { const P = G(seat).pilot; if (o.decline) { P.chooseMay = () => false; } if (o.accept) { P.chooseMay = () => true; } if (o.order) P.chooseOrder = (gg, cs) => o.order.map(nm => cs.find(x => nameIs(x, nm))).filter(Boolean).concat(cs.filter(x => !o.order.some(nm => nameIs(x, nm)))); if (o.scryAway) P.chooseScry = (gg, cs) => ({ top: [], away: cs.slice() }); if (o.scryKeep) P.chooseScry = (gg, cs) => ({ top: cs.filter(x => o.scryKeep.some(nm => nameIs(x, nm))), away: cs.filter(x => !o.scryKeep.some(nm => nameIs(x, nm))) }); if (o.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, o.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1); if ('keepCommander' in o) G(seat).returnExiledCommander = () => !o.keepCommander; }
    }
  }
  // the reading: no life effect of the card left unread
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
  const un = []; let n = 0;
  const walk = (es, a) => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'search_library') { n++; const rd = e.rd || RSL.read(e, a, d); if (!rd || rd.unread) un.push(rd ? rd.unread : 'no reading'); } walk(e.sub, a); walk([].concat(e.then || []), a); walk([].concat(e.else || []), a); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a); } };
  if (d) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements', 'handAbilities', 'gyAbilities', 'manaAbilities']) for (const rec of d[k] || []) walk(rec.a.effects, rec.a);
  if (process.env.LOG) for (const g of t.games) for (const l of g.log || []) console.log('    log', SEATS[t.games.indexOf(g)], l.text);
  if (process.env.LOG) for (const g of t.games) for (const [k, v] of g.skips || []) console.log('    skip', SEATS[t.games.indexOf(g)], k, [...v].join(' / '));
  check(`${r.card}: every search effect of the card is read (${n})`, !!d && !un.length, un);
}

console.log('part: search_library (P17)');
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
