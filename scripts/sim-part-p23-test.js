#!/usr/bin/env node
'use strict';
// Part test P23: change_type, set_pt, transform_flip. One runner, one table per part (scripts/fixtures/parts/change_type.json,
// set_pt.json, transform_flip.json; card rows + IR: scripts/fixtures/parts/p23-cards.json). The readings are
// engine2/sim/read/change_type.js, set_pt.js and transform_flip.js (e.rd); engine2/sim/layers.js applies what a permanent is
// (613: types, colours, abilities lost, base size, by timestamp). Every row also checks that no effect of its card of the
// three parts is left unread.
//
// Steps: those of scripts/sim-part-p20-test.js, plus
//   is         { "seat:Card": { types, notTypes, subs, notSubs, colors: "UB" | "", pt: "3/2", kws, notKws, creature: bool,
//                acts: n (activated abilities it has), trigs: n, name, mv, legendary: bool, mana: "G" (what it taps for now),
//                tapsForMana: bool, canAttack: bool, face: "Back Name", flipped: bool, transformed: bool } }
//              what the permanent is right now, as its controller's game sees it
//   ptIn       { "seat:Card": "4/4" }    its power/toughness wherever the card is (604.3: hand, graveyard, library …)
//   subIn      { "seat:Card": { elf: true } }   does the card have that subtype where it is (a card not on the battlefield)
//   cleanup    true                      the cleanup step: "until end of turn" ends (514.2)
//   turnOf     "seat"                    that seat's turn begins ("until your next turn" of theirs ends)
//   addCounters { "seat:Card": { kind: n } }
//   fireTwice  "seat:Card"               its trigger `k` put on the stack twice before either resolves (701.28f)
//   transformIt { "seat:Card": bool }    the game tries to transform it (Game#transform); did it?
//   canActivate { "seat:Card": bool }, k   can its activated ability `k` be activated now (mana available)?
//   logHas     { seat: "words" }        that seat's game log has a line with these words
//   flipIt     { "seat:Card": bool }    the game tries to flip it (Game#flip); did it?
//   sick       "seat:Card" | [..]        it came under its controller's control this turn (302.6)
//   stamp      "seat:Card"               it gets a new timestamp now (613.7: as if it had just entered)
//   chooses    { seat, type, color, landType }   (P23b) what that AI seat chooses from now on (as a permanent enters, or as a change resolves)
//   crew       { "seat:Vehicle": ["seat:Creature", ..] }   (P23b) crews it (Game#crew)
//   put … asItEnters: true                (P23b) leave it tapped or untapped as the game put it (614.12 checks)
//   human seat: answers.pick_one = the option word chosen (a creature type, a colour, a basic land type)

if (process.env.DBGF) require(process.env.DBGF);
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RDS = { change_type: require('../engine2/sim/read/change_type'), set_pt: require('../engine2/sim/read/set_pt'), transform_flip: require('../engine2/sim/read/transform_flip') };
const BLANK = require('../engine2/sim/blank');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/p23-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/change_type.json');
const PART = table.part;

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
  const pick = (q, dflt) => { asked.push(q.what); return Object.prototype.hasOwnProperty.call(answers, q.what) ? answers[q.what] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    opt: o => o,
    ask: (q, map) => { const v = pick(Object.assign({}, q, { what: q.what || q.kind }), null); if (q.kind === 'modes' && v != null) return map({ modes: [].concat(v) }); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); const nm = c => (c.def ? c.def.name : c), out = []; for (const x of [].concat(v)) { const c = q.cands.find(c => nm(c) === x && !out.includes(c)); if (c) out.push(c); } return out; },   // in the answer's order (an order prompt)
    chooseTargetPlayer: (g) => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
    chooseStack: () => null,
    pickOne: q => { const v = pick({ what: 'pick_one' }, null); if (v == null) return q.dflt || 0; const i = (q.options || []).findIndex(o => String(o).toLowerCase() === String(v).toLowerCase()); return i < 0 ? q.dflt || 0 : i; },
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
  const decks = SEATS.slice(0, r.seats || 2).map((s, i) => ((r.decks && r.decks[s]) || []).concat(i === 0 && !named[0].has(r.card) ? [r.card] : []).concat([...named[i]].map(([n, k]) => (k > 1 ? n + ' x' + k : n))));
  const asked = [];
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: SEATS[i], pilot: r.human === SEATS[i] ? makeHumanPilot(stubD(r.answers || {}, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  const G = s => t.games[SEATS.indexOf(s)];
  if (r.human) G(r.human).isHuman = true;
  const nameIs = (o, name) => { const nm = (o.def || o).name; return nm === name || nm.split(' // ')[0] === name || (o.def || o).frontName === name || String((o.def || o).frontName || '').split(' // ')[0] === name || (o.faceDown && (o.faceDown.def.name === name)); };
  const split = s => { const [seat, rest] = s.split(':'); const m = /#(\d+)$/.exec(rest); return { seat, g: G(seat), name: m ? rest.slice(0, m.index) : rest, k: m ? +m[1] - 1 : 0 }; };
  const tokRef = (g, name, k) => { const w = name.slice(0, -6); return g.bf.filter(o => o.isToken && (o.def.name === w || o.def.subLc.includes(w.toLowerCase())))[k] || null; };
  const bfRef = s => { const { g, name, k } = split(s); if (/ Token$/.test(name)) return { g, o: tokRef(g, name, k) }; return { g, o: g.bf.concat(g.foreignBf ? g.foreignBf() : []).filter(o => nameIs(o, name) && (o.ownerCard ? true : (o.home || g) === g || true))[k] || null }; };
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
    P.chooseShapeTargets = (gg, c, n) => pickN(c, n);
    if (aims.length) P.chooseLandToChange = (gg) => aims[0];
    if (st.landType) P.chooseBasicLandType = () => st.landType;
    if (aims.length || decline) P.chooseUntap = (gg, c, n) => pickN(c, n);
    P.chooseGraveyardTargets = (gg, c, n) => pickN(c, n);
    P.chooseExileFromGraveyard = (gg, c, n) => pickN(c, n);
    if (st.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, st.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1);
    if (decline) { P.chooseMay = () => false; }
    if (st.aim && /^player:/.test(st.aim)) { const seat = st.aim.slice(7); const p = seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(q => q.game === G(seat)) }; P.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; }
    if (st.modes) P.chooseModes = () => st.modes.slice();
    if (st.rng) { const seq = st.rng.slice(), was = t.rng; t.rng = () => (seq.length ? seq.shift() : was()); }   // the next random draws (a mode chosen at random)
    if (st.order) P.chooseOrder = (gg, cards) => st.order.map(n => cards.find(c => nameIs(c, n))).filter(Boolean).concat(cards.filter(c => !st.order.some(n => nameIs(c, n))));
    if (st.untapPick) P.chooseUntap = (gg, c, n) => c.filter(x => [].concat(st.untapPick).some(k => refOf(k) === x)).slice(0, n);
    if ('tapOrUntap' in st) P.chooseTapOrUntap = () => st.tapOrUntap;
    if ('may' in st) P.chooseMay = () => !!st.may;
    if (st.keep) { const ks = [].concat(st.keep).map(refOf); P.chooseKeepN = (gg, c) => c.filter(x => ks.includes(x)); P.chooseKeep = (gg, c) => c.find(x => ks.includes(x)) || c[0]; }
  };
  for (const st of r.steps) {
    const tag = `${r.card} [${r.variation}]: ${st.why ? st.why + ' — ' : ''}`;
    if (st.put) {
      const ob = put(st.put, st.zone, Object.assign(st.attach ? { attachTo: bfRef(st.attach).o } : {}, st.quiet || r.steps.some(x => x.fire === st.put) ? { quiet: true } : {}));   // quiet: the row fires this card's trigger itself
      if (st.counters) for (const [k, v] of Object.entries(st.counters)) (ob.home || split(st.put).g).addCounter(ob, k, v);
      if (!st.asItEnters) ob.tapped = !!st.tapped;   // (a land that enters tapped is untapped for the row unless it says tapped; asItEnters: as the game left it)
      if (st.token) { ob.isToken = true; }
      settle();
    } else if (st.chooses) {                   // P23b: what an AI seat chooses from now on ({ seat, type: 'elf', color: 'G', landType: 'swamp' })
      const P = G(st.chooses.seat || 'me').pilot;
      if (st.chooses.type) P.chooseCreatureType = () => st.chooses.type;
      if (st.chooses.color) P.chooseColor = () => st.chooses.color;
      if (st.chooses.landType) P.chooseBasicLandType = () => st.chooses.landType;
    } else if (st.crew) {                      // P23b: { "seat:Vehicle": ["seat:Crewer", ..] } crews it (Game#crew; the ability resolves)
      for (const [k, cs] of Object.entries(st.crew)) { const { g, o } = bfRef(k); const did = !!o && g.crew(o, cs.map(c => bfRef(c).o)); settle(); check(`${r.card} [${r.variation}]: ${k} is crewed`, did, did); }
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
      info.entwine = !!st.entwine; info.buyback = !!st.buyback;   // optional costs only when the row says so
      if (st.hold) { t.running = true; g.cast(o, info); g.you.pool.length = 0; held = was; continue; }
      g.cast(o, info); g.you.pool.length = 0; settle(); t.active = was;
    } else if (st.mutated) { for (const [k, n] of Object.entries(st.mutated)) { const { o } = bfRef(k); o.merged = Array.from({ length: n }, () => o); }   // (only the count is read: F.quantity "the number of times this creature has mutated")
    } else if (st.gyActivate) {                // a graveyard ability of a card in its owner's graveyard
      const { g, name } = split(st.gyActivate); const o = g.you.graveyard.find(c => nameIs(c, name));
      if (!o) { check(`${tag}${st.gyActivate} is in the graveyard`, false); continue; }
      for (let i = 0; i < (st.pool || 8); i++) g.you.pool.push('WUBRG');
      const rec = o.def.gyAbilities[st.k || 0], info = rec && g.graveyardActivatable(o, rec);
      if (!info) { check(`${tag}graveyard ability ${st.k || 0} of ${st.gyActivate} can be activated`, false); g.you.pool.length = 0; continue; }
      g.activateFromGraveyard(o, rec, info); g.you.pool.length = 0; settle();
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
      const evt = Object.assign({ obj: st.evtObj ? refOf(st.evtObj) : o, controller: st.controller || 'you' }, st.opp ? { opp: g.opps.find(p => p.game === G(st.opp)) } : {}, st.event ? { event: st.event } : {}, st.amount != null ? { amount: st.amount } : {});
      g.queue.push({ src: o, rec, evt }); settle();
    } else if (st.is) {
      for (const [k, want] of Object.entries(st.is)) {
        const { g, o } = bfRef(k);
        if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; }
        const h = o.home || g, d = o.def, ch = h.chars(o), F = require('../engine2/sim/filter');
        const subs = F.subsOf(h, o), col = ['W', 'U', 'B', 'R', 'G'].filter(c => (d.colors || []).includes(c)).join('');
        const got = { types: [...d.types].sort(), subs: [...subs], colors: col, pt: ch.power + '/' + ch.toughness, kws: [...ch.keywords].sort(), creature: h.isCreature(o), name: d.name };
        const say = (what, ok) => check(`${tag}${k} ${what}`, ok, got);
        if (want.types) say('is ' + want.types.join(' + '), want.types.every(x => d.types.has(x)));
        if (want.notTypes) say('is no ' + want.notTypes.join(', no '), want.notTypes.every(x => !d.types.has(x)));
        if (want.subs) say('is ' + want.subs.join(' + ') + ' (subtypes)', want.subs.every(x => F.hasSub(h, o, x)));
        if (want.notSubs) say('is no ' + want.notSubs.join(', no '), want.notSubs.every(x => !F.hasSub(h, o, x)));
        if ('colors' in want) say('is ' + (want.colors || 'colourless'), col === want.colors);
        if (want.pt) say('is ' + want.pt, got.pt === want.pt);
        if (want.kws) say('has ' + want.kws.join(', '), want.kws.every(x => h.hasKw(o, x)));
        if (want.notKws) say('has no ' + want.notKws.join(', no '), want.notKws.every(x => !h.hasKw(o, x)));
        if ('creature' in want) say(want.creature ? 'is a creature' : 'is not a creature', got.creature === want.creature);
        if ('acts' in want) say('has ' + want.acts + ' activated abilit' + (want.acts === 1 ? 'y' : 'ies'), (d.activated || []).length + (o.gainedActs || []).length === want.acts);
        if ('trigs' in want) say('has ' + want.trigs + ' triggered abilit' + (want.trigs === 1 ? 'y' : 'ies'), (d.triggers || []).length === want.trigs);
        if (want.name) say('is named ' + want.name, d.name === want.name || (!o.frontDef && !o.flipped && d.name.split(' // ')[0] === want.name));
        if ('mv' in want) say('has mana value ' + want.mv, d.mv === want.mv);
        if ('legendary' in want) say(want.legendary ? 'is legendary' : 'is not legendary', d.supertypes.has('legendary') === want.legendary);
        if ('mana' in want) { const was = o.tapped, ws = o.sick; o.tapped = false; o.sick = false; h.dirty(); const src = h.sources().find(x => x.obj === o); const units = src ? [...new Set((src.options ? src.options.flatMap(op => op.units) : src.units).flat().join('').split(''))].sort().join('') : ''; o.tapped = was; o.sick = ws; h.dirty(); say('taps for ' + (want.mana || 'nothing'), units === [...want.mana].sort().join('')); }
        if ('tapsForMana' in want) { const src = h.sources().find(x => x.obj === o); say(want.tapsForMana ? 'can be tapped for mana now' : 'cannot be tapped for mana now', !!src === want.tapsForMana); }
        if ('canAttack' in want) say(want.canAttack ? 'can attack' : 'cannot attack (summoning sick)', (h.isCreature(o) && !o.tapped && (!o.sick || h.hasKw(o, 'haste'))) === want.canAttack);
        if (want.face) say('has ' + want.face + ' face up', d.name === want.face);
        if ('flipped' in want) say(want.flipped ? 'is flipped' : 'is not flipped', !!o.flipped === want.flipped);
        if ('transformed' in want) say(want.transformed ? 'is transformed' : 'is front face up', (!!o.frontDef && !o.flipped) === want.transformed);
      }
    } else if (st.ptIn) {
      for (const [k, want] of Object.entries(st.ptIn)) { const f = find(k); const ch = f && split(k).g.chars(f.o); check(`${tag}${k} is ${want} in ${f ? f.z : '?'}`, !!ch && ch.power + '/' + ch.toughness === want, ch ? ch.power + '/' + ch.toughness + ' in ' + f.z : 'gone'); }
    } else if (st.subIn) {
      for (const [k, want] of Object.entries(st.subIn)) { const f = find(k); const F = require('../engine2/sim/filter'); for (const [sub, yes] of Object.entries(want)) check(`${tag}${k} is ${yes ? 'a' : 'no'} ${sub} in ${f ? f.z : '?'}`, !!f && F.hasSub(split(k).g, f.o, sub) === yes, f ? f.z : 'gone'); }
    } else if (st.cleanup) { t.cleanup(); settle();
    } else if (st.turnOf) { const g = G(st.turnOf); t.round = (t.round || 0) + 1; t.active = g; for (const x of t.games) { x.turn++; x.turnSeq++; x.turnKey = 'y' + x.turnSeq; } require('../engine2/sim/layers').endNextTurn(g); for (const x of t.games) x.dirty(); settle();
    } else if (st.addCounters) { for (const [k, cs] of Object.entries(st.addCounters)) { const { g, o } = bfRef(k); for (const [kind, n] of Object.entries(cs)) (o.home || g).addCounter(o, kind, n); } settle();
    } else if (st.fireTwice) {
      const { g, o } = bfRef(st.fireTwice);
      if (!o) { check(`${tag}${st.fireTwice} is on the battlefield`, false); continue; }
      aimPilot(g, st);
      const rec = o.def.triggers[st.k || 0];
      for (let i = 0; i < 2; i++) g.queue.push({ src: o, rec, evt: Object.assign({ obj: o, controller: 'you' }, st.event ? { event: st.event } : {}) });
      settle();
    } else if (st.transformIt) { for (const [k, want] of Object.entries(st.transformIt)) { const { g, o } = bfRef(k); if (st.aim || st.aims || st.pickCard || 'may' in st) aimPilot(g, st); const did = !!o && (o.home || g).transform(o); settle(); check(`${tag}${k} ${want ? 'transforms' : 'does not transform'}`, did === want, did); }
    } else if (st.canActivate) { for (const [k, want] of Object.entries(st.canActivate)) { const { g, o } = bfRef(k); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const ok = !!o && !!g.activatable(o, o.def.activated[st.k || 0]); g.you.pool.length = 0; check(`${tag}ability ${st.k || 0} of ${k} ${want ? 'can' : 'cannot'} be activated`, ok === want, ok); }
    } else if (st.logHas) { for (const [seat, want] of Object.entries(st.logHas)) { const lines = (G(seat).log || []).map(l => l.text); check(`${tag}${seat}'s log has "${want}"`, lines.some(l => l.includes(want)), lines.slice(-4)); }
    } else if (st.flipIt) { for (const [k, want] of Object.entries(st.flipIt)) { const { g, o } = bfRef(k); const did = !!o && (o.home || g).flip(o); settle(); check(`${tag}${k} ${want ? 'flips' : 'does not flip'}`, did === want, did); }
    } else if (st.sick) { for (const k of [].concat(st.sick)) { const { g, o } = bfRef(k); o.sick = true; (o.home || g).dirty(); }
    } else if (st.stamp) { for (const k of [].concat(st.stamp)) { const { g, o } = bfRef(k); o.ts = BLANK.stamp(o.home || g); (o.home || g).dirty(); } settle();
    } else if (st.endStep) {
      const g = G(st.endStep); t.active = g; g.runAt(g.endStep); settle(); if (process.env.LOG) console.log('    stack after end step:', t.stack.length, t.running, g.queue.length);
    } else if (st.leave) {
      const { g, o } = bfRef(st.leave); if (!o) { check(`${tag}${st.leave} is on the battlefield`, false); continue; }
      (o.home || g).move(o, st.to || 'graveyard'); settle();
    } else if (st.tap) { for (const k of [].concat(st.tap)) { const { o } = bfRef(k); if (!o) { check(`${tag}${k} is on the battlefield`, false); continue; } o.tapped = true; (o.home || split(k).g).dirty(); }
    } else if (st.steal) { const [taker, rest] = st.steal.split('<'); const { o } = bfRef(rest); const g = G(taker); if (!o) { check(`${tag}${rest} is on the battlefield`, false); continue; } g.takeControl(o, {}); settle();
    } else if (st.tapped) { for (const [k, want] of Object.entries(st.tapped)) { const { o } = bfRef(k); check(`${tag}${k} is ${want ? '' : 'un'}tapped`, !!o && !!o.tapped === want, o ? !!o.tapped : 'not on the battlefield'); }
    } else if (st.frozen) { for (const [k, want] of Object.entries(st.frozen)) { const { o } = bfRef(k); check(`${tag}${k} ${want ? 'stays' : "doesn't stay"} tapped through the next untap step`, !!o && !!o.frozen === want, o ? !!o.frozen : 'not on the battlefield'); }
    } else if (st.attacking) { for (const [k, want] of Object.entries(st.attacking)) { const { o } = bfRef(k); check(`${tag}${k} is ${want ? '' : 'not '}attacking`, !!o && !!o.attacking === want, o ? !!o.attacking : 'not on the battlefield'); }
    } else if (st.countersOf) { for (const [k, want] of Object.entries(st.countersOf)) { const { o } = bfRef(k); for (const [kind, n] of Object.entries(want)) check(`${tag}${k} has ${n} ${kind} counter(s)`, !!o && ((o.counters || {})[kind] || 0) === n, o ? o.counters : 'not on the battlefield'); }
    } else if (st.libAt) { for (const [k, want] of Object.entries(st.libAt)) { const { g, name, k: kk } = split(k); const L = g.you.library; const hits = L.map((c, i) => [c, i]).filter(([c]) => nameIs(c, name)); const i = hits[kk] ? hits[kk][1] : -999; const got = i < 0 ? 'not in library' : want < 0 ? i - L.length : i; check(`${tag}${k} is ${want === 0 ? 'on top of' : want === -1 ? 'on the bottom of' : want > 0 ? (want + 1) + ' from the top of' : (-want) + ' from the bottom of'} its owner's library`, got === want, got); }
    } else if (st.untapStep) { const g = G(st.untapStep); t.active = g; g.untapStep(); settle();
    } else if (st.commanderInstead) { for (const [seat, v] of Object.entries(st.commanderInstead)) G(seat).commanderInstead = () => v;
    } else if ('stackCount' in st) { check(`${tag}${st.stackCount} on the stack`, t.stack.length === st.stackCount, t.stack.map(x => x.label));
    } else if (st.resolve) { t.running = false; t.run(); settle(); if (held) t.active = held; held = null;
    } else if (st.regen) { const { o } = bfRef(st.regen); o.regen = { key: t.turnId(), n: 1 };
    } else if (st.shield) { const { g, o } = bfRef(st.shield); (o.home || g).addCounter(o, 'shield', 1);
    } else if (st.mod) { for (const [k, m] of Object.entries(st.mod)) { const { g, o } = bfRef(k); (o.home || g).addMod(o, Object.assign({ until: 'eot' }, m)); }
    } else if (st.combat) { const g = G(st.combat), P = g.pilot, ca = P.chooseAttackers; P.chooseAttackers = () => []; t.active = g; try { g.combatPhase(1); settle(); } finally { P.chooseAttackers = ca; }
    } else if (st.attack) { for (const k of [].concat(st.attack)) { const { o } = bfRef(k); o.attacking = true; o.tapped = true; o.attackedKey = (o.home || G(k.split(':')[0])).turnKey; }
    } else if ('skipped' in st) { const got = t.games.flatMap(h => [...(h.skips || new Map())].filter(([n]) => n === r.card || n === r.card.split(' // ')[0]).flatMap(([, v]) => [...v])); check(`${tag}${st.skipped ? 'a gap is' : 'no gap is'} recorded`, st.skipped ? got.length > 0 : !got.length, got);
    } else if (st.sba) { for (const g of t.games) if (!g.eliminated) g.sba(); settle(); }
    else if (st.mark) {
      for (const k of [].concat(st.mark)) { const [seat, what] = k.split(':'); marks[k] = what === 'life' ? G(seat).you.life : G(seat).you[what].length; }
    } else if (st.count) {
      for (const [k, want] of Object.entries(st.count)) {
        const [seat, what] = k.split(':'), g = G(seat);
        const got = what === 'life' ? g.you.life : what === 'battlefield' ? g.bf.length : ['hand', 'library', 'graveyard', 'exile', 'command'].includes(what) ? g.you[what].length : / Token$/.test(what) ? g.bf.filter(o => o.isToken && (o.def.name === what.slice(0, -6) || o.def.subLc.includes(what.slice(0, -6).toLowerCase()))).length : g.bf.filter(o => nameIs(o, what)).length;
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
      for (const [seat, o] of Object.entries(st.pilot)) { const P = G(seat).pilot; if (o.decline) { P.chooseMay = () => false; } if (o.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, o.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1); if ('keepCommander' in o) G(seat).returnExiledCommander = () => !o.keepCommander; }
    }
  }
  // the reading: no change_type, set_pt or transform_flip effect of the card left unread (both faces)
  const d0 = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
  const un = []; let n = 0;
  const walk = (es, a, d) => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (RDS[e.op]) { n++; const rd = e.rd || RDS[e.op].read(e, a, d); if (!rd || rd.unread) un.push(e.op + ': ' + (rd ? rd.unread : 'no reading')); } walk(e.sub, a, d); walk([].concat(e.then || []), a, d); walk([].concat(e.else || []), a, d); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a, d); } };
  for (const d of [d0, d0 && d0.backDef, d0 && d0.flipDef].filter(Boolean)) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements', 'handAbilities', 'gyAbilities', 'manaAbilities']) for (const rec of d[k] || []) walk(rec.a.effects, rec.a, d);
  if (process.env.LOG) for (const g of t.games) for (const l of g.log || []) console.log('    log', SEATS[t.games.indexOf(g)], l.text);
  if (process.env.LOG) for (const g of t.games) for (const [k, v] of g.skips || []) console.log('    skip', SEATS[t.games.indexOf(g)], k, [...v].join(' / '));
  if (!r.tail) check(`${r.card}: every change_type / set_pt / transform_flip effect of the card is read (${n})`, !!d0 && !un.length, un);
  else check(`${r.card}: a tail card: its unread wording is marked (${un.length})`, un.length > 0, un);
}

console.log(`part: ${PART} (P23)`);
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
