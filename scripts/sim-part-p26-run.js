'use strict';
// Shared table runner for the P26 parts (the small effect types): the step language of scripts/sim-part-destroy-test.js,
// plus
//   counters    { "seat:Card": { kind: n } }   the counters on it (kinds not named are not checked)
//   energy      { seat: n }                    set the player's energy
//   pcount      { "seat:energy": n }           a player's counters
//   addCounters { "seat:Card": { kind: n } }   put counters on it (no triggers wanted: settles after)
//   run / expect  "<name>"                     a step / a check the part's test script defines (extra[name](ctx, step))
// Table JSON: { part, ops: [effect types whose wording each row's card must have read], rows }. Card rows + IR:
// scripts/fixtures/parts/p26-cards.json (tools/p26/mkfx.js).
if (process.env.DBGF) require(process.env.DBGF);
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
let fx = require('./fixtures/parts/p26-cards.json').cards;
let table = null, EXTRA = {};

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name || x.name.split(' // ')[1] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(BASICS.filter(b => !names.some(n => n.startsWith(b))).map(n => Object.assign({}, row(n), { qty: 12 }))) });
const SEATS = ['me', 'op', 'op2'];
const ZONES = ['battlefield', 'hand', 'library', 'graveyard', 'exile', 'command', 'stack'];

function stubD(answers, asked) {
  const pick = (q, dflt) => { const w = q.what || q.kind; asked.push(w); return Object.prototype.hasOwnProperty.call(answers, w) ? answers[w] : dflt; };   // (POOLB: a modes menu has kind, no what)
  return {
    ref: o => (o && o.def ? o.def.name : o),
    opt: o => ({ name: o && o.def ? o.def.name : String(o) }),   // (POOLB: human.js chooseModes names the card)
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : q.kind === 'modes' ? { modes: [].concat(v) } : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); const r = q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); if (q.what === 'order') r.sort((a, b) => [].concat(v).indexOf(a.def ? a.def.name : a) - [].concat(v).indexOf(b.def ? b.def.name : b)); return r; },   // (P45) an order is the order of the answer
    chooseTargetPlayer: (g) => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
    chooseStack: () => null,
    orderTriggers: () => {},   // P55d: two instances of one trigger (603.2d): the stub keeps the engine's order
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = (q.names || q.options || []).findIndex(x => String(x).startsWith(v) || (x && x.name === v)); return i >= 0 ? i : (q.rooms || []).findIndex(r => r && r.name === v); },   // (P26f) the dungeon / the room
    priority: () => null,
  };
}

function runRow(r) {
  // every card a step names is in its seat's deck (twice when "#2" is named)
  const named = SEATS.map(() => new Map());
  const note = s => { if (typeof s !== 'string' || !/^(me|op|op2):/.test(s)) return; const i0 = s.indexOf(':'), seat = s.slice(0, i0), rest = s.slice(i0 + 1); /* a card name may hold a colon (Summon: …) */ const m = /#(\d+)$/.exec(rest), nm = m ? rest.slice(0, m.index) : rest; if (/ Token$/.test(nm) || nm === 'Grizzly Bears' || BASICS.includes(nm) || ZONES.concat(['life', 'energy', 'poison', 'experience', 'rad']).includes(nm)) return; const mp = named[SEATS.indexOf(seat)]; mp.set(nm, Math.max(mp.get(nm) || 1, m ? +m[1] : 1)); };
  const scan = v => { if (typeof v === 'string') note(v); else if (Array.isArray(v)) v.forEach(scan); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { note(k); scan(x); } };
  scan(r.steps);
  for (const st of r.steps) if (st.handCards) for (const [seat, ns] of Object.entries(st.handCards)) for (const n of ns) note(seat + ':' + n);
  const decks = SEATS.slice(0, r.seats || 2).map((s, i) => ((r.decks && r.decks[s]) || []).concat(i === 0 && !((named[0].get(r.card) || 1) > 1) ? [r.card] : []).concat([...named[i]].filter(([n, k]) => !(i === 0 && n === r.card && k < 2)).map(([n, k]) => (k > 1 ? n + ' x' + k : n))));
  const asked = [];
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: SEATS[i], pilot: r.human === SEATS[i] ? makeHumanPilot(stubD(r.answers || {}, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  const G = s => t.games[SEATS.indexOf(s)];
  if (r.human) G(r.human).isHuman = true;
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name || (o.faceDown && (o.faceDown.def.name === name)); };
  const split = s => { const i0 = s.indexOf(':'), seat = i0 < 0 ? s : s.slice(0, i0), rest = i0 < 0 ? undefined : s.slice(i0 + 1); /* a card name may hold a colon (Summon: …); a bare seat ('op', an aim at a player) has no card */ const m = /#(\d+)$/.exec(rest); return { seat, g: G(seat), name: m ? rest.slice(0, m.index) : rest, k: m ? +m[1] - 1 : 0 }; };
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
    if (st.ai) return;   // the AI's own choices (a row about what the pilot picks)
    P.chooseOwnTargets = (gg, c, n) => pickN(c, n);
    P.chooseEnemyTargets = (gg, c, n, why, legal) => pickN(legal ? legal() : c, n);
    P.chooseCreatures = (gg, c, n) => pickN(c, n);
    P.chooseWearers = (gg, c, n) => pickN(c, n === Infinity ? 0 : n);   // (P25c) target Equipment / Auras to attach
    P.chooseGraveyardTargets = (gg, c, n) => pickN(c, n);
    P.chooseExileFromGraveyard = (gg, c, n) => pickN(c, n);
    if (aims.length || decline) P.chooseGoad = (gg, c, n) => pickN(c, n);
    if (aims.length) P.chooseCounterRemoval = (gg, c) => pickN(c, 1)[0] || c[0];
    if (st.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, st.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1);
    if (decline) { P.chooseMay = () => false; }
    if (st.aim && /^player:/.test(st.aim)) { const seat = st.aim.slice(7); const p = seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(q => q.game === G(seat)) }; P.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; }
    if (st.modes) { P.chooseModes = () => st.modes.slice(); P.chooseSpree = (gg, obj, e) => { const cs = gg.spreeCosts(obj.def, e), cost = { generic: 0, pips: [] }; for (const i of st.modes) { cost.generic += cs[i].generic; cost.pips.push(...cs[i].pips); } return { picks: st.modes.slice(), cost }; }; }   // (T11: a spree card's modes too)
    if (aims.length && st.auraAim !== false) { const h0 = P.chooseAuraHost; P.chooseAuraHost = (gg, a) => aims.find(x => !gg.enchantHosts || gg.enchantHosts(a).includes(x)) || (h0 ? h0.call(P, gg, a) : null); }   // (P25) an Aura spell's target
    if (st.keep) { const ks = [].concat(st.keep).map(refOf); P.chooseKeepN = (gg, c) => c.filter(x => ks.includes(x)); P.chooseKeep = (gg, c) => c.find(x => ks.includes(x)) || c[0]; }
  };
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
      const o = put(st.cast, st.from || 'hand'); const was = t.active; if (!st.offTurn) t.active = g;   // (K8b: offTurn, cast on another player's turn)
      if (st.counterOpp) {
        const og = split(st.counterOpp).g, sp = put(st.counterOpp, 'hand');
        for (let i = 0; i < 12; i++) og.you.pool.push('WUBRG');
        const oi = og.castable(sp, 'hand');
        if (!oi) { check(`${tag}${st.counterOpp} can be cast`, false); continue; }
        og.move(sp, 'stack'); og.you.pool.length = 0;
        const item = { kind: 'spell', g: og, obj: sp, label: sp.def.name, ctx: {}, resolve: () => { og.move(sp, sp.def.isPermanent ? 'battlefield' : 'graveyard'); } };
        t.stack.push(item);
        for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG');
        const info = g.castable(o, st.mode || 'hand');
        if (!info) { check(`${tag}${st.cast} can be cast`, false); continue; }
        g.cast(o, info, { aim: item }); g.you.pool.length = 0; settle(); t.active = was; continue;
      }
      if (st.pool) g.you.pool.push(...st.pool); else { for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); g.you.pool.push('C', 'C'); }   // P53c: a row's own mana (converge, adamant, strive)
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
    } else if (st.endStepEvent) {           // T82: that seat's end step begins (the end_step event every seat hears: "at the beginning of the end step" abilities)
      const g = G(st.endStepEvent), was = t.active; t.active = g; g.phase = 'end'; g.emit('end_step'); settle(); t.active = was;
    } else if (st.endStep) {
      const g = G(st.endStep); t.active = g; g.runAt(g.endStep); settle(); if (process.env.LOG) console.log('    stack after end step:', t.stack.length, t.running, g.queue.length);
    } else if (st.leave) {
      const { g, o } = bfRef(st.leave); if (!o) { check(`${tag}${st.leave} is on the battlefield`, false); continue; }
      (o.home || g).move(o, st.to || 'graveyard'); settle();
    } else if (st.resolve) { t.running = false; t.run(); settle(); if (held) t.active = held; held = null;
    } else if (st.regen) { const { o } = bfRef(st.regen); o.regen = { key: t.turnId(), n: 1 };
    } else if (st.shield) { const { g, o } = bfRef(st.shield); (o.home || g).addCounter(o, 'shield', 1);
    } else if (st.mod) { for (const [k, m] of Object.entries(st.mod)) { const { g, o } = bfRef(k); (o.home || g).addMod(o, Object.assign({ until: 'eot' }, m)); }
    } else if (st.untap) { for (const k of [].concat(st.untap)) { const { o } = bfRef(k); if (o) o.tapped = false; }   // (a permanent that entered tapped: Rotating Fireplace)
    } else if (st.combat) {                  // T82: a real combat (Game#combatPhase): { "me:Card": "op", ... } each attacker at that player, no blocks
      const ents = Object.entries(st.combat).map(([k, s]) => [bfRef(k), s]), g = ents[0][0].g, was = t.active; t.active = g;
      g.attackPlan = new Map(); for (const [r, s] of ents) g.attackPlan.set(r.o, g.opps.find(p => p.game === G(s)));
      g.pilot.chooseAttackers = () => ents.map(([r]) => r.o); g.pilot.chooseBlockers = () => [];
      for (const h of t.games) if (h !== g) h.pilot.chooseBlockers = () => [];
      g.combatPhase(0); settle(); t.active = was; g.phase = 'main2';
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
    } else if (st.counters) {
      for (const [k, want] of Object.entries(st.counters)) { const o = refOf(k); const got = Object.fromEntries(Object.entries((o && o.counters) || {}).filter(([, v]) => v > 0)); const w = Object.fromEntries(Object.entries(want).filter(([, v]) => v > 0)); check(`${tag}${k} has counters ${JSON.stringify(w)}`, !!o && Object.keys(w).every(x => got[x] === w[x]) && Object.keys(got).filter(x => !(x in w)).every(x => !(x in want) ? !st.exact : true), got); }
    } else if (st.energy) {
      for (const [seat, n] of Object.entries(st.energy)) { const g = G(seat); g.you.pcounters = g.you.pcounters || {}; g.you.pcounters.energy = n; }
    } else if (st.pcount) {
      for (const [k, want] of Object.entries(st.pcount)) { const [seat, what] = k.split(':'); const got = ((G(seat).you.pcounters) || {})[what] || 0; check(`${tag}${k} = ${want}`, got === want, got); }
    } else if (st.addCounters) {
      for (const [k, cs] of Object.entries(st.addCounters)) { const o = refOf(k); for (const [kk, v] of Object.entries(cs)) (o.home || split(k).g).addCounter(o, kk, v); } settle();
    } else if (st.expect) {
      const ctxE = { t, G, refOf, find, bfRef, SEATS, asked, put };   // (K8b: put, for castmode / offers checks)
      for (const [name, fn] of Object.entries(st.expect)) { let ok = false, det; try { const v = EXTRA[fn](ctxE, st); ok = v === true || (v && v.ok); det = v && v.det; } catch (e) { det = e.message; } check(`${tag}${name}`, ok, det); }
    } else if (st.run) {
      const ctxE = { t, G, refOf, find, bfRef, SEATS, asked, settle, put, aimPilot, split };
      EXTRA[st.run](ctxE, st); if (!st.hold) settle();
    } else if (st.pilot) {
      for (const [seat, o] of Object.entries(st.pilot)) { const P = G(seat).pilot; if (o.decline) { P.chooseMay = () => false; } if (o.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, o.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1); if ('keepCommander' in o) G(seat).returnExiledCommander = () => !o.keepCommander; }
    }
  }
  // the reading: no destroy effect of the card left unread (one another reader claims, e.rdBy, is that reader's: the card lock counts it so)
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
  const un = []; let n = 0;
  const OPS = [].concat(table.ops || table.part);
  const walk = (es, a) => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (OPS.includes(e.op) && !e.rdBy) { n++; const RX = require('../engine2/sim/read/' + e.op); const rd = e.rd || RX.read(e, a, d); if (!rd || rd.unread) un.push(rd ? rd.unread : 'no reading'); } walk(e.sub, a); walk([].concat(e.then || []), a); walk([].concat(e.else || []), a); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a); } };
  if (d) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements', 'handAbilities', 'gyAbilities', 'manaAbilities']) for (const rec of d[k] || []) walk(rec.a.effects, rec.a);
  if (process.env.LOG) for (const g of t.games) for (const l of g.log || []) console.log('    log', SEATS[t.games.indexOf(g)], l.text);
  if (process.env.LOG) for (const g of t.games) for (const [k, v] of g.skips || []) console.log('    skip', SEATS[t.games.indexOf(g)], k, [...v].join(' / '));
  if (!r.unreadOk) check(`${r.card}: every ${OPS.join('/')} effect of the card is read (${n})`, !!d && !un.length, un);
  else check(`${r.card}: its ${OPS.join('/')} wording is marked unread (a tail)`, un.length > 0, n);
}

function runTable(tbl, extra) {
table = tbl; EXTRA = extra || {};
if (tbl.cards) { const more = require(require('path').resolve(__dirname, tbl.cards)).cards; fx = more.concat(fx.filter(x => !more.some(c => c.name === x.name))); }   // a part's own card rows (P25: p25-cards.json)
console.log('part: ' + tbl.part + ' (P26)');
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
return failed;
}
module.exports = { runTable };
