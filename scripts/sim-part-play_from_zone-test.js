#!/usr/bin/env node
'use strict';
// Part test P15: play_from_zone and the cast permissions that go with it: playing from exile, from the graveyard, from the
// top of the library and from an opponent's library or graveyard; "you may play it this turn", "until the end of your next
// turn" and "for as long as it remains exiled"; lands against spells (a land uses the land play, only on your own turn);
// "without paying its mana cost" (X is 0, additional costs still due); "mana of any type / as though it were mana of any
// color"; timing as the card's type allows; standing permissions ("cast creature spells from the top of your library");
// once-a-turn permissions; where the card goes afterwards ("exile it instead"); the permission ending when its source
// leaves; and the person's seat offered these cards (legal.js) while the AI uses them. Table:
// scripts/fixtures/parts/play_from_zone.json; card rows + IR: scripts/fixtures/parts/play_from_zone-cards.json. The reading
// is engine2/sim/read/play_from_zone.js (e.rd); every row also checks that no play_from_zone effect of its card is unread.
//
// Steps: those of scripts/sim-part-destroy-test.js, plus
//   turn      "seat"           that seat's turn now (same round), main phase, empty stack
//   nextTurn  "seat"           that seat's NEXT turn (its turn number + 1, a new round), main phase, a new land play
//   phase     "combat" | ...   the active seat's phase
//   options   { "seat:Card": true | false }  may that seat play / cast it now (the AI's sources; legal.js on the person's seat)
//   play      "seat:Card"      play or cast it through that permission (a land is played: the land play is used); `x`
//   landsPlayed { seat: n }    lands played this turn
//   exileTop  { seat: n }      the top n cards of that seat's library are exiled for nothing (fixture set-up)
//   lore      "seat:Saga"      its next chapter; lifeIs { seat: n } asserts a life total (P15c)
//   mutated   { "seat:Card": n }  it has mutated n times (T196)
//   libBottom { "seat": [names] }  those cards are the bottom of that library, in any order (T196)
//   exileCounters { "seat:Card": { kind: n } }  it is in exile with those counters (T196)
if (process.env.DBGF) require(process.env.DBGF);
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RD = require('../engine2/sim/read/play_from_zone');
const LEGAL = require('../engine2/live/legal');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/play_from_zone-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/play_from_zone.json');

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
  const note = s => { if (typeof s !== 'string' || !/^(me|op|op2):/.test(s)) return; const s2 = s.replace(/@(?:me|op|op2)$/, ''), seat = s2.slice(0, s2.indexOf(':')), rest = s2.slice(s2.indexOf(':') + 1); const m = /#(\d+)$/.exec(rest), nm = m ? rest.slice(0, m.index) : rest; if (/ Token$/.test(nm) || nm === 'Grizzly Bears' || BASICS.includes(nm) || ZONES.concat(['life']).includes(nm)) return; const mp = named[SEATS.indexOf(seat)]; mp.set(nm, Math.max(mp.get(nm) || 1, m ? +m[1] : 1)); };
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
  const split = s => { const seat = s.slice(0, s.indexOf(':')), rest = s.slice(s.indexOf(':') + 1); const m = /#(\d+)$/.exec(rest); return { seat, g: G(seat), name: m ? rest.slice(0, m.index) : rest, k: m ? +m[1] - 1 : 0 }; };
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
  // what the AI pilot's sources offer (pilot.js castOptions / playLand read exactly these) and what legal.js offers the person
  const landOk = (g, o) => g.sorceryOk() && g.you.landsPlayed < g.landPlays() && ((o.zone === 'exile' && g.exilePlayable(o)) || (o.zone === 'library' && g.topLand() === o) || (o.zone === 'graveyard' && g.gyLands().includes(o)) || o.zone === 'hand');
  const castOk = (g, o) => { const fo = g.castFromOptions().find(c => c.obj === o); if (fo) return fo; if (o.zone === 'exile' && g.exilePlayable(o)) { const timing = g.sorceryOk() || o.def.types.has('instant') || o.def.keywords.has('flash'); const info = timing && g.castable(o, 'exile'); return info ? { obj: o, info } : null; } return null; };
  const canPlayAI = (g, o) => (o.def.isLand ? landOk(g, o) : !!castOk(g, o));
  const humanOffers = (g, o) => LEGAL.legalActions(g).some(a => a.card && a.card.name === o.def.name && (a.type === 'play_land' || a.type === 'cast') && a.card.zone === o.zone);
  const playIt = (g, o, st) => {
    if (o.def.isLand) { if (!landOk(g, o)) return false; g.playLand(o); return o.zone === 'battlefield'; }
    const c = castOk(g, o); if (!c) return false;
    if (st.x != null) c.info.x = st.x;
    if (c.mark) c.mark();
    g.cast(o, c.info); return true;
  };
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
    if (decline) { P.chooseMay = () => false; }
    if (st.aim && /^player:/.test(st.aim)) { const seat = st.aim.slice(7); const p = seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(q => q.game === G(seat)) }; P.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; }
    if (st.modes) P.chooseModes = () => st.modes.slice();
    if (st.keep) { const ks = [].concat(st.keep).map(refOf); P.chooseKeepN = (gg, c) => c.filter(x => ks.includes(x)); P.chooseKeep = (gg, c) => c.find(x => ks.includes(x)) || c[0]; }
  };
  for (const st of r.steps) {
    const tag = `${r.card} [${r.variation}]: ${st.why ? st.why + ' — ' : ''}`;
    if (st.put) {
      const ob = put(st.put, st.zone, Object.assign(st.attach ? { attachTo: bfRef(st.attach).o } : {}, r.steps.some(x => x.fire === st.put) ? { quiet: true } : {}));   // quiet: the row fires this card's trigger itself
      if (st.counters) for (const [k, v] of Object.entries(st.counters)) (ob.home || split(st.put).g).addCounter(ob, k, v);
      if (st.tapped) ob.tapped = true;
      if (st.level) { ob.level = st.level; ob.home && ob.home.dirty && ob.home.dirty(); }   // T20: a Class at that level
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
    } else if (st.lore) {                    // a Saga's next chapter (a lore counter, 714.2b)
      const { g, o } = bfRef(st.lore); g._lore(o); settle();
    } else if (st.costIs) {                  // the mana it costs its owner to cast from exile now (P15c: "costs {2} more", free)
      for (const [k, n] of Object.entries(st.costIs)) { const { g } = split(k), f = find(k); for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); const info = f && f.z === 'exile' && g.castable(f.o, 'exile'); g.you.pool.length = 0; const c = info ? info.cost.generic + info.cost.pips.length : null; check(`${r.card} [${r.variation}]: ${k} costs ${n} from exile`, c === n, c); }
    } else if (st.hasKw) {                   // T8: a permanent has (or lacks) a keyword now: { "me:Card": { "haste": true } }
      for (const [k, want] of Object.entries(st.hasKw)) { const { g, o } = bfRef(k); for (const [kw, v] of Object.entries(want)) check(`${r.card} [${r.variation}]: ${k} ${v ? 'has' : 'lacks'} ${kw}`, !!o && g.hasKw(o, kw) === v); }
    } else if (st.permIs) {                  // a permanent's counters and tapped state (P15c)
      for (const [k, want] of Object.entries(st.permIs)) { const { o } = bfRef(k); const got = o ? { tapped: !!o.tapped, counters: Object.assign({}, ...Object.keys(want.counters || {}).map(c => ({ [c]: (o.counters || {})[c] || 0 }))) } : null; check(`${r.card} [${r.variation}]: ${k} is ${JSON.stringify(want)}`, !!o && (want.tapped == null || got.tapped === want.tapped) && Object.entries(want.counters || {}).every(([c, n]) => got.counters[c] === n), got); }
    } else if (st.handActivate) {          // P15d: an ability activated from the hand
      const { g } = split(st.handActivate), f = find(st.handActivate), o = f && f.z === 'hand' ? f.o : null;
      if (!o) { check(`${tag}${st.handActivate} is in hand`, false); continue; }
      for (let i = 0; i < (st.pool || 8); i++) g.you.pool.push('WUBRG');
      const rec = o.def.handAbilities[st.k || 0], info = rec && g.handActivatable(o, rec);
      check(`${tag}${st.handActivate}'s ability can be activated from hand`, !!info);
      if (info) g.activateFromHand(o, rec, info);
      g.you.pool.length = 0; settle();
    } else if (st.untap) { const { o } = bfRef(st.untap); if (o) o.tapped = false;   // P15d
    } else if (st.energy) {                  // P15d: a player's energy counters
      for (const [seat, n] of Object.entries(st.energy)) { const g = G(seat); g.you.pcounters = g.you.pcounters || {}; g.you.pcounters.energy = n; }
    } else if (st.lifeIs) {
      for (const [seat, n] of Object.entries(st.lifeIs)) check(`${r.card} [${r.variation}]: ${seat} is at ${n} life`, G(seat).you.life === n, G(seat).you.life);
    } else if (st.loseLife) {
      for (const [seat, n] of Object.entries(st.loseLife)) G(seat).loseLife(n);   // a loss of life this turn (Game#markLoss)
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
    } else if (st.attack) {                  // T20: that seat attacks with these creatures (Game#combatPhase: declared, attack triggers, damage)
      const refs = [].concat(st.attack).map(x => bfRef(x)), g = refs[0].g, was = t.active; t.active = g;
      g.pilot.chooseAttackers = () => refs.map(x => x.o).filter(Boolean); g.pilot.chooseBlockers = () => [];
      for (const h of t.games) if (h !== g) h.pilot.chooseBlockers = () => [];
      g.combatPhase(0); settle(); t.active = was; g.phase = 'main2';
    } else if (st.fire) {
      const { g, o } = bfRef(st.fire);
      if (!o) { check(`${tag}${st.fire} is on the battlefield`, false); continue; }
      aimPilot(g, st);
      if (st.counterOpp) {                    // an opponent's spell already on the stack for the trigger to aim at
        const og = split(st.counterOpp).g, sp = put(st.counterOpp, 'hand');
        og.move(sp, 'stack');
        t.stack.push({ kind: 'spell', g: og, obj: sp, label: sp.def.name, ctx: {}, resolve: () => { og.move(sp, sp.def.isPermanent ? 'battlefield' : 'graveyard'); } });
      }
      const gk = st.granted ? g.rules().grantTriggers.filter(k => k.src === o)[st.k || 0] : null;   // a trigger it grants (in quotation marks): on itself
      const rec = gk ? gk.rec : o.def.triggers[st.k || 0];
      const evt = Object.assign({ obj: st.evtObj ? refOf(st.evtObj) : o, controller: st.controller || 'you' }, st.opp ? { opp: g.opps.find(p => p.game === G(st.opp)) } : {}, st.event ? { event: st.event } : {}, st.amount != null ? { amount: st.amount } : {});
      g.queue.push({ src: o, rec, evt }); settle();
    } else if (st.turn) {
      const g = G(st.turn); t.active = g; for (const x of t.games) x.phase = x === g ? (st.phaseOf || 'main1') : 'opp'; t.stack.length = 0;
    } else if (st.nextTurn) {
      const g = G(st.nextTurn); t.round = (t.round || 1) + 1; g.turnSeq = (g.turnSeq || 0) + 1; g.turnKey = 'y' + g.turnSeq; g.you.landsPlayed = 0; t.active = g;
      for (const x of t.games) x.phase = x === g ? 'main1' : 'opp';
    } else if (st.phase) { t.active.phase = st.phase;
    } else if (st.landsPlayedIs) { for (const [seat, n] of Object.entries(st.landsPlayedIs)) check(`${tag}${seat} has played ${n} land(s) this turn`, G(seat).you.landsPlayed === n, G(seat).you.landsPlayed);
    } else if (st.landsPlayed) { for (const [seat, n] of Object.entries(st.landsPlayed)) G(seat).you.landsPlayed = n;
    } else if (st.options) {
      for (const [k, want] of Object.entries(st.options)) {
        const by = /@(me|op|op2)$/.exec(k), kk = by ? k.slice(0, by.index) : k;
        const g = by ? G(by[1]) : split(kk).g; g.syncExiledWith();
        const f = find(kk), o = f && (by ? g.you.exile.find(x => x === f.o || (x.stolen && x.stolen.card === f.o)) : f.o);
        for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); g.dirty();
        const ai = !!o && canPlayAI(g, o), hm = !!o && humanOffers(g, o);
        g.you.pool.length = 0; g.dirty();
        check(`${tag}${kk} ${want ? 'may' : 'may not'} be played${by ? ' by ' + by[1] : ''} now (AI sources${g.isHuman ? ' and the person\'s actions' : ''})`, g.isHuman ? hm === want && ai === want : ai === want, { zone: f && f.z, ai, person: hm });
      }
    } else if (st.play) {
      const f = find(st.play), g = st.by ? G(st.by) : split(st.play).g;
      g.syncExiledWith();
      const o = f && (st.by ? g.you.exile.find(x => x === f.o || (x.stolen && x.stolen.card === f.o)) : f.o);   // another player's card: the stand-in in the player's exile
      aimPilot(g, st);
      if (!o) { check(`${tag}${st.play} exists`, false); continue; }
      for (let i = 0; i < (st.pool == null ? 12 : st.pool); i++) g.you.pool.push(st.colour || 'WUBRG');
      if (process.env.LOG) console.log('    play', o.def.name, o.zone, g.exilePlayable(o), !!o.stolen, o.playableUntil, o.playTurn, t.turnId(), g.turnSeq);
      const ok = playIt(g, o, st);
      check(`${tag}${st.play} is played`, ok);
      g.you.pool.length = 0; settle();
    } else if (st.chosen) {
      for (const [k, v] of Object.entries(st.chosen)) { const { o } = bfRef(k); o.chosenType = v; split(k).g.dirty(); }
    } else if (st.exileWith) {
      for (const [k, src] of Object.entries(st.exileWith)) { const o = put(k, 'exile'); o.exiledWith = refOf(src); }
    } else if (st.exileTop) {
      for (const [seat, n] of Object.entries(st.exileTop)) { const g = G(seat); for (let i = 0; i < n && g.you.library.length; i++) g.move(g.you.library[0], 'exile'); }
    } else if (st.endStep) {
      const g = G(st.endStep); t.active = g; g.runAt(g.endStep); settle(); if (process.env.LOG) console.log('    stack after end step:', t.stack.length, t.running, g.queue.length);
    } else if (st.leave) {
      const { g, o } = bfRef(st.leave); if (!o) { check(`${tag}${st.leave} is on the battlefield`, false); continue; }
      (o.home || g).move(o, st.to || 'graveyard'); settle();
    } else if (st.resolve) { t.running = false; t.run(); settle(); if (held) t.active = held; held = null;
    } else if (st.sacrifice) { for (const k of [].concat(st.sacrifice)) { const { g, o } = bfRef(k); (o.home || g).sacrifice(o); } settle();   // T82: a seat sacrifices a permanent (Game#sacrifice: sacTurn, the sacrifice event)
    } else if (st.regen) { const { o } = bfRef(st.regen); o.regen = { key: t.turnId(), n: 1 };
    } else if (st.shield) { const { g, o } = bfRef(st.shield); (o.home || g).addCounter(o, 'shield', 1);
    } else if (st.mod) { for (const [k, m] of Object.entries(st.mod)) { const { g, o } = bfRef(k); (o.home || g).addMod(o, Object.assign({ until: 'eot' }, m)); }
    } else if (st.attack) { for (const k of [].concat(st.attack)) { const { o } = bfRef(k); o.attacking = true; o.tapped = true; }
    } else if (st.exileCounters) { for (const [k, want] of Object.entries(st.exileCounters)) { const f = find(k); const got = f && f.z === 'exile' ? Object.assign({}, f.o.counters) : null; check(`${tag}${k} is in exile with ${JSON.stringify(want)}`, !!got && Object.entries(want).every(([c, n]) => (got[c] || 0) === n), got || (f ? f.z : 'gone')); }   // T196
    } else if (st.libBottom) { for (const [seat, names] of Object.entries(st.libBottom)) { const L = G(seat).you.library, got = L.slice(L.length - names.length).map(o => o.def.name); check(`${tag}the bottom of ${seat}'s library is ${names.join(', ')} (any order)`, got.length === names.length && names.every(n => got.includes(n)), got); }   // T196
    } else if (st.mutated) { for (const [k, n] of Object.entries(st.mutated)) { const { o } = bfRef(k); o.merged = Array.from({ length: n }, () => o); }   // T196: it has mutated n times (only the count is read: F.quantity)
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
    } else if (st.pilot) {
      for (const [seat, o] of Object.entries(st.pilot)) { const P = G(seat).pilot; if (o.decline) { P.chooseMay = () => false; } if (o.pickCard) P.chooseCards = (gg, c, n) => c.filter(x => nameIs(x, o.pickCard)).concat(c).filter((x, i, a) => a.indexOf(x) === i).slice(0, n || 1); if ('keepCommander' in o) G(seat).returnExiledCommander = () => !o.keepCommander; }
    }
  }
  // the reading: no play_from_zone effect of the card left unread
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
  const un = []; let n = 0;
  const walk = (es, a) => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'play_from_zone') { n++; const rd = e.rd || RD.read(e, a, d); if (!rd || rd.unread) un.push(rd ? rd.unread : 'no reading'); } walk(e.sub, a); walk([].concat(e.then || []), a); walk([].concat(e.else || []), a); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a); } };
  if (d) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements', 'handAbilities', 'gyAbilities', 'manaAbilities']) for (const rec of d[k] || []) walk(rec.a.effects, rec.a);
  if (process.env.LOG) for (const g of t.games) for (const l of g.log || []) console.log('    log', SEATS[t.games.indexOf(g)], l.text);
  if (process.env.LOG) for (const g of t.games) for (const [k, v] of g.skips || []) console.log('    skip', SEATS[t.games.indexOf(g)], k, [...v].join(' / '));
  check(`${r.card}: every play_from_zone effect of the card is read (${n})`, !!d && !un.length, un);
}

console.log('part: play_from_zone (P15)');
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
