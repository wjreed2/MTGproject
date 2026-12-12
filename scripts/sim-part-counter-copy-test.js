#!/usr/bin/env node
'use strict';
// Part test P21: counter_spell and copy_spell. Counter: a target spell by type and qualifier (noncreature, mana value N or
// less, multicoloured), "unless its controller pays" fixed / X / counted (the person's seat asked), an activated or
// triggered ability (never a mana ability), a spell that can't be countered (the rest still resolves), where the countered
// card goes (graveyard, exile, top / bottom of library, hand, exiled with "you may cast it"), a countered commander offered
// the command zone (903.9a), riders on its controller (loses life, draws, creates a Treasure). Copy: a target instant or
// sorcery, your own spell as you cast it and "when you next cast", new targets (707.10c: all, some or none changed, each
// legal), modes / X / kicker kept (707.10), copies not cast (no cast trigger, no storm count) unless the words cast them, a
// copy of a permanent spell becoming a token (608.3f), replicate paid several times, and the AI never countering or
// copying onto its own spell unless that is right. Tables: scripts/fixtures/parts/counter_spell.json and copy_spell.json
// (the table's "part" names the op whose readings are checked); card rows + IR: scripts/fixtures/parts/counter_copy-cards.json.
// The readings are engine2/sim/read/counter_spell.js and copy_spell.js (e.rd); every row checks no effect of the part's op
// on its card is left unread.
//
// Steps: those of scripts/sim-part-destroy-test.js, plus
//   stack     "seat:Card"   that seat casts it for real and it stays on the stack (aim / aims / x / kick / from: "command")
//   cast …    aimStack: "seat:Card" | [..]  the stack item(s) the counter / copy takes (the AI's choice when left out);
//             newTargets: true | false  the copier's answer to "choose new targets?"; a cast onto a held stack also stays
//   activate … the same, onto a held stack
//   castable  { "seat:Card": bool }  it can (not) be cast now (from hand)
//   stackHas  { "seat:Card": n }     that many items of that card on the stack (copies counted)
//   spells    { seat: n }            spells cast this turn (the storm count)
//   imprint   { "seat:Holder": "seat:Card" }  the card exiled and imprinted on the permanent
//   counterIs { "seat:Card": { kind: n } }  that many counters of that kind on it
//   rng       { seat: v }        that seat's random numbers are all v (a coin flip: v < 0.5 wins)

if (process.env.DBGF) require(process.env.DBGF);
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RDS = { counter_spell: require('../engine2/sim/read/counter_spell'), copy_spell: require('../engine2/sim/read/copy_spell'), gain_control: require('../engine2/sim/read/gain_control'), destroy: require('../engine2/sim/read/destroy') };   // (T72: gain_control_spell.json, control of a spell)
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/counter_copy-cards.json').cards;
const table = require(process.argv[2] ? require('path').resolve(process.argv[2]) : './fixtures/parts/counter_spell.json');
const OP = table.part, RD = RDS[OP];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || ((x.row && x.row.name) || x.name).split(' // ').includes(name)); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(BASICS.filter(b => !names.some(n => n.startsWith(b))).map(n => Object.assign({}, row(n), { qty: 12 }))) });
const SEATS = ['me', 'op', 'op2'];
const ZONES = ['battlefield', 'hand', 'library', 'graveyard', 'exile', 'command', 'stack'];

let STUB = null;
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q.what); return Object.prototype.hasOwnProperty.call(answers, q.what) ? answers[q.what] : dflt; };
  return STUB = {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => x === (c.def ? c.def.name : c))); },
    chooseTargetPlayer: (g) => { const v = pick({ what: 'target_player' }, null); return v === 'me' || v == null ? { self: true } : { opp: g.opps.find(p => p.game.name === v) }; },
    chooseAnyTarget: (g, ctx, w) => { const v = pick({ what: 'any_target' }, null); if (v == null) return null; if (/^player:/.test(v)) { const seat = v.slice(7); return seat === g.name ? { self: true } : { opp: g.opps.find(p => p.game.name === seat) }; } const o = g.bf.concat(g.foreignBf ? g.foreignBf() : []).find(x => x.def.name === v); return o ? { obj: o } : null; },
    chooseStack: list => { asked.push('stack'); const p = STUB.stackPick && STUB.stackPick(list.map(x => x.it)); return p ? list.find(x => x.it === p) : null; },
    priority: () => null,
  };
}

function runRow(r) {
  // every card a step names is in its seat's deck (twice when "#2" is named)
  const named = SEATS.map(() => new Map());
  const note = s => { if (typeof s !== 'string' || !/^(me|op|op2):/.test(s)) return; const [seat, rest] = s.split(':'); const m = /#(\d+)$/.exec(rest), nm = m ? rest.slice(0, m.index) : rest; if (fx.some(x => ((x.row && x.row.name) || x.name).split(' // ').indexOf(nm) > 0) || / Token$/.test(nm) || nm === 'Grizzly Bears' || BASICS.includes(nm) || ZONES.concat(['life']).includes(nm)) return; const mp = named[SEATS.indexOf(seat)]; mp.set(nm, Math.max(mp.get(nm) || 1, m ? +m[1] : 1)); };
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
  const settle = () => { for (let i = 0; i < 4; i++) { t.collect(); t.settle(); if (t.run) t.run(); } };
  const marks = {}; let held = null;
  const refOf = s => { if (/^player:/.test(s)) return null; const b = bfRef(s).o; if (b) return b; const f = find(s); return f && f.o; };
  const stackItem = s => { const { g, name, k } = split(s); return t.stack.filter(it => it.g === g && (it.obj ? nameIs(it.obj, name) : it.src && nameIs(it.src, name)))[k] || null; };
  const aimPilot = (g, st) => {
    if (st.aimStack) {
      const want = [].concat(st.aimStack).map(stackItem).filter(Boolean), P0 = g.pilot;
      const pk = items => want.find(w => items.includes(w)) || null;
      if (g.isHuman) { if (STUB) STUB.stackPick = pk; }
      else { P0.chooseStackSpell = (gg, items) => pk(items); P0.chooseCopySpell = (gg, items) => pk(items); P0.chooseStackAbility = (gg, items) => pk(items); P0.chooseCopyAbility = (gg, items) => pk(items); P0.chooseCopySpells = (gg, items) => items.filter(x => want.includes(x)); }
    }
    if ('newTargets' in st && !g.isHuman) g.pilot.chooseNewTargets = () => !!st.newTargets;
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
    // "any target" (Lightning Bolt): the named permanent or player
    if (aims.length || (st.aim && /^player:/.test(st.aim))) P.chooseAnyTarget = (gg, ctx, w) => { if (aims.length) { const o = aims.find(x => x.zone === 'battlefield'); return o ? { obj: o } : null; } const seat = st.aim.slice(7); return seat === SEATS[t.games.indexOf(gg)] ? { self: true } : { opp: gg.opps.find(q => q.game === G(seat)) }; };
    if (st.aim && /^player:/.test(st.aim)) { const seat = st.aim.slice(7); const p = seat === SEATS[t.games.indexOf(g)] ? { self: true } : { opp: g.opps.find(q => q.game === G(seat)) }; P.chooseTargetPlayer = () => p; g.targetOpp = () => p.opp || g.opps[0]; }
    if (st.modes) P.chooseModes = () => st.modes.slice();
    // spree (P43): the modes are fixed, and paid for, as it is cast (Game#castable asks chooseSpree), not when they are chosen
    if (st.modes) P.chooseSpree = (gg, obj, e) => { const cs = gg.spreeCosts(obj.def, e); const picks = st.modes.filter(i => cs[i]); const cost = { generic: 0, pips: [] }; for (const i of picks) { cost.generic += cs[i].generic; cost.pips.push(...cs[i].pips); } return { picks, cost }; };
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
    } else if (st.stack) {
      const { g } = split(st.stack);
      aimPilot(g, st);
      const was = t.active; t.active = g;
      let o;
      if (st.from === 'command') { o = g.you.command.find(c => nameIs(c, split(st.stack).name)); if (!o) throw new Error('not in the command zone: ' + st.stack); }
      else o = put(st.stack, 'hand');
      for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); g.you.pool.push('C', 'C');
      const info = g.castable(o, st.from || st.mode || 'hand');
      if (!info) { check(`${tag}${st.stack} can be cast`, false); t.active = was; continue; }
      if (st.x != null) info.x = st.x;
      if ('kick' in st) info.kicks = st.kick ? 1 : 0;
      if (st.replicate != null) info.replicate = st.replicate;
      t.running = true; g.cast(o, info); g.you.pool.length = 0; t.collect(); t.settle(); held = held || was; t.active = was;
    } else if (st.castable) {
      for (const [k, want] of Object.entries(st.castable)) { const { g } = split(k); const o = put(k, 'hand'); for (let i = 0; i < 12; i++) g.you.pool.push('WUBRG'); const got = !!g.castable(o, 'hand'); g.you.pool.length = 0; check(`${tag}${k} can${want ? '' : 'not'} be cast now`, got === want, got); }
    } else if (st.libTop || st.libBottom) {
      for (const [seat, nm] of Object.entries(st.libTop || st.libBottom)) { const lib = G(seat).you.library, c = st.libTop ? lib[0] : lib[lib.length - 1]; check(`${tag}${nm} is on the ${st.libTop ? 'top' : 'bottom'} of ${seat}'s library`, !!c && nameIs(c, nm), c ? c.def.name : 'empty'); }
    } else if (st.tappedLands) {
      for (const [seat, want] of Object.entries(st.tappedLands)) { const g = G(seat), got = g.bf.filter(o => g.isLandObj(o) && o.tapped).length; check(`${tag}${seat} has ${want} tapped land${want === 1 ? '' : 's'}`, got === want, got); }
    } else if (st.manaAbilityFits) {
      // a mana ability never goes on the stack (605.3b) and is never a counter's target: offered one, the reading refuses it
      const { g, o } = bfRef(st.manaAbilityFits.src), me = G(st.manaAbilityFits.by || 'me');
      const d = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
      const es = []; const walk = xs => { for (const e of xs || []) { if (e && e.op === 'counter_spell') es.push(e); if (e && e.sub) walk(e.sub); } };
      for (const k of ['statics', 'triggers', 'activated']) for (const rec of d[k] || []) walk(rec.a.effects);
      const E = require('../engine2/sim/effects');
      for (const tr of [false, true]) {
        const it = { kind: 'ability', g, src: o, label: o.def.name, ctx: {}, trigger: tr ? {} : null, manaAbility: true };
        check(`${tag}a ${tr ? 'triggered' : 'activated'} mana ability of ${o.def.name} is not a legal target`, es.length && es.every(e => !E.csFits(e.rd, it, me, {})), es.length);
        check(`${tag}the same ${tr ? 'triggered' : 'activated'} ability, not a mana ability, is`, es.length && es.some(e => E.csFits(e.rd, Object.assign({}, it, { manaAbility: false }), me, {})), es.length);
      }
    } else if (st.stackHas) {
      for (const [k, want] of Object.entries(st.stackHas)) { const { g, name } = split(k); const got = t.stack.filter(it => it.g === g && (it.obj ? nameIs(it.obj, name) : it.src && nameIs(it.src, name))).length; check(`${tag}${want} of ${k} on the stack`, got === want, got); }
    } else if (st.spells) {
      for (const [seat, want] of Object.entries(st.spells)) { const got = G(seat).you.spellsThisTurn || 0; check(`${tag}${seat} cast ${want} spell${want === 1 ? '' : 's'} this turn`, got === want, got); }
    } else if (st.imprint) {
      for (const [h, c] of Object.entries(st.imprint)) { const { o } = bfRef(h); const card = put(c, 'exile'); card.exiledWith = o; o.imprinted = card; }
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
      if (st.replicate != null) info.replicate = st.replicate;
      if (held || t.running) { const ai = st.aimStack ? stackItem([].concat(st.aimStack)[0]) : null; if (st.x != null) info.x = st.x; if ('kick' in st) info.kicks = st.kick ? 1 : 0; g.cast(o, info, ai ? { aim: ai } : {}); g.you.pool.length = 0; t.collect(); t.settle(); t.active = was; continue; }
      if (st.x != null) info.x = st.x;
      if ('kick' in st) info.kicks = st.kick ? 1 : 0;
      if (st.hold) { t.running = true; g.cast(o, info); g.you.pool.length = 0; held = was; continue; }
      g.cast(o, info); g.you.pool.length = 0; settle(); t.active = was;
    } else if (st.activatable) {
      for (const [k, want] of Object.entries(st.activatable)) { const { g, o } = bfRef(k); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const got = !!(o && g.activatable(o, o.def.activated[st.k || 0])); g.you.pool.length = 0; check(`${tag}${k} can${want ? '' : 'not'} be activated now`, got === want, got); }
    } else if (st.activate) {
      const { g, o } = bfRef(st.activate);
      if (!o) { check(`${tag}${st.activate} is on the battlefield`, false); continue; }
      aimPilot(g, st);
      for (let i = 0; i < (st.pool || 8); i++) g.you.pool.push('WUBRG');
      if (st.loyalty != null) { const rec = o.def.loyaltyAbilities[st.loyalty]; if (!g.loyaltyOptions(o).some(x => (x.rec || x) === rec)) { check(`${tag}loyalty ability ${st.loyalty} of ${st.activate} can be activated`, false); continue; } g.activateLoyalty(o, rec); settle(); continue; }
      const rec = o.def.activated[st.k || 0];
      const info = g.activatable(o, rec, st.x);
      if (st.refused) { check(`${tag}ability ${st.k || 0} of ${st.activate} can't be activated (no legal target)`, !info, !!info); g.you.pool.length = 0; continue; }   // T82
      if (!info) { check(`${tag}ability ${st.k || 0} of ${st.activate} can be activated`, false); g.you.pool.length = 0; continue; }
      if (st.x != null) info.x = st.x;
      g.activate(o, rec, info); g.you.pool.length = 0; if (held || t.running) { t.collect(); t.settle(); } else settle();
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
    } else if (st.rng) { for (const [seat, v] of Object.entries(st.rng)) G(seat).rng = () => v;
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
    } else if (st.counterIs) {
      for (const [k, want] of Object.entries(st.counterIs)) { const { o } = bfRef(k); for (const [kind, n] of Object.entries(want)) { const got = o ? ((o.counters || {})[kind] || 0) : 'gone'; check(`${tag}${k} has ${n} ${kind} counter(s)`, got === n, got); } }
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
  // the reading: no effect of the part's op on the card left unread
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => nameIs(x, r.card));
  const un = []; let n = 0;
  const walk = (es, a) => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === OP) { n++; const rd = e.rd || RD.read(e, a, d); if (!rd || rd.unread) un.push(rd ? rd.unread : 'no reading'); } walk(e.sub, a); walk([].concat(e.then || []), a); walk([].concat(e.else || []), a); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a); } };
  if (d) for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements', 'handAbilities', 'gyAbilities', 'manaAbilities']) for (const rec of d[k] || []) walk(rec.a.effects, rec.a);
  if (process.env.LOG) for (const g of t.games) for (const l of g.log || []) console.log('    log', SEATS[t.games.indexOf(g)], l.text);
  if (process.env.LOG) for (const g of t.games) for (const [k, v] of g.skips || []) console.log('    skip', SEATS[t.games.indexOf(g)], k, [...v].join(' / '));
  if (!r.unreadOk) check(`${r.card}: every ${OP} effect of the card is read (${n})`, !!d && !un.length, un);
}

console.log('part: ' + OP + ' (P21)');
for (const r of table.rows) {
  if (process.env.ROW && r.card !== process.env.ROW) continue;
  console.log(`${r.card} [${r.variation}] — ${r.text}`);
  try { runRow(r); } catch (err) { check(`${r.card}: runs`, false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
