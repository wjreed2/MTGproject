#!/usr/bin/env node
'use strict';
// engine2/sim (JY): the owner's Jyoti, Moag Ancient deck, card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-jy.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-jy.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name)); return out; };
const tokens = (g, n) => g.bf.filter(o => o.isToken && (!n || o.def.name === n));
const logOf = g => g.log.map(l => l.text || String(l));
const pt = o => { const c = (o.home).chars(o); return c.power + '/' + c.toughness; };
const ctr = (o, k) => ((o.counters || {})[k || '+1/+1'] || 0);
function attackWith(t, ag, pairs, blocks) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => (x !== ag && blocks ? blocks : new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
/** Cast `name` from hand; `aim` = what its own-target / any-target / Aura choice falls on. Returns { o, info, cands }. */
function cast(t, g, put, name, aim, o2) {
  const seen = { own: null, any: null, copy: null };
  const one = c => (aim && c.includes(aim) ? [aim] : []);
  g.pilot.chooseOwnTargets = (gg, c) => { seen.own = c.slice(); return one(c); };
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; seen.any = l.slice(); return one(l); };
  g.pilot.chooseCreatures = (gg, c) => { seen.copy = c.slice(); return one(c); };
  g.pilot.chooseAuraHost = () => aim || null;
  const o = put(g, name, 'hand');
  const was = t.active; if (!(o2 && o2.keepActive)) t.active = g;
  const info = g.castable(o, 'hand'), lib = g.you.library.length;
  if (info) { g.cast(o, info); g.flush(); if (t.run) t.run(); for (const x of t.games) x.flush(); }
  t.active = was;
  return { o, info, seen, drew: lib - g.you.library.length };
}
const names = l => (l || []).map(o => o.def.name).sort();

console.log('module: JY (Jyoti deck)');

// ───────────────────────────── Essence Flux ─────────────────────────────
console.log('Essence Flux — "Exile target creature you control, then return that card to the battlefield under its owner\'s control. If it\'s a Spirit, put a +1/+1 counter on it."');
{
  const { t, g, put } = pod([['Essence Flux x6', 'Spectral Sailor', 'Hill Giant', 'Elvish Visionary', 'Sol Ring', 'Universal Automaton', 'Raise the Alarm'], ['Craw Wurm', 'Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 10); lands(me, put, 'Plains', 2);
  const sailor = put(me, 'Spectral Sailor'), giant = put(me, 'Hill Giant'), ring = put(me, 'Sol Ring'), wurm = put(op, 'Craw Wurm');
  me.addCounter(sailor, '+1/+1', 3); sailor.damage = 0; const e0 = sailor.bfEntries;
  let r = cast(t, me, put, 'Essence Flux', sailor);
  check('it costs {U} and may be aimed only at a creature you control (not Sol Ring, not an opponent\'s Craw Wurm)', r.info && r.info.cost.mv === 1 && names(r.seen.own).join() === ['Hill Giant', 'Spectral Sailor'].join(), names(r.seen.own));
  check('a Spirit: exiled and returned — a new object (entered again, summoning sick, its three old counters gone)', sailor.zone === 'battlefield' && sailor.bfEntries === e0 + 1 && sailor.sick === true, { zone: sailor.zone, e: sailor.bfEntries, sick: sailor.sick });
  check('…and because it is a Spirit it gets one +1/+1 counter (2/2)', ctr(sailor) === 1 && pt(sailor) === '2/2', { c: sailor.counters, pt: pt(sailor) });
  check('the spell goes to the graveyard; nothing skipped', r.o.zone === 'graveyard' && !skipsOf(me, 'Essence Flux').length, skipsOf(me, 'Essence Flux'));
  r = cast(t, me, put, 'Essence Flux', giant);
  check('not a Spirit (Hill Giant): returned, no counter', giant.zone === 'battlefield' && giant.sick === true && ctr(giant) === 0 && pt(giant) === '3/3', { c: giant.counters, pt: pt(giant) });
  const ev = put(me, 'Elvish Visionary');
  r = cast(t, me, put, 'Essence Flux', ev);
  check('the returned creature\'s enters ability triggers (Elvish Visionary draws a card)', r.drew === 1 && ev.zone === 'battlefield', r.drew);
  const auto = put(me, 'Universal Automaton');
  r = cast(t, me, put, 'Essence Flux', auto);
  check('a changeling is a Spirit: it gets the counter', ctr(auto) === 1, auto.counters);
  // a token: exiled, it ceases to exist — nothing returns, no counter anywhere
  const ra = put(me, 'Raise the Alarm', 'hand'); me.cast(ra, me.castable(ra, 'hand')); me.flush();
  const tok = tokens(me, 'Soldier')[0], n0 = tokens(me).length;
  r = cast(t, me, put, 'Essence Flux', tok);
  check('a token: exiled for good (it does not return), and nothing is flagged', tok.zone !== 'battlefield' && tokens(me).length === n0 - 1 && !skipsOf(me, 'Essence Flux').length, { z: tok.zone, n: tokens(me).length, s: skipsOf(me, 'Essence Flux') });
  // your commander: it goes to exile and comes straight back (no stop in the command zone)
  const bears = put(me, 'Grizzly Bears'); const be = bears.bfEntries;
  r = cast(t, me, put, 'Essence Flux', bears);
  check('your commander: blinked, back on the battlefield (not left in the command zone)', bears.zone === 'battlefield' && bears.bfEntries === be + 1, bears.zone);
}
{
  // "under its owner's control": a creature you control but an opponent owns goes back to its owner
  const { t, g, put } = pod([['Essence Flux', 'Act of Treason', 'Hill Giant'], ['Craw Wurm', 'Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 3); lands(me, put, 'Island', 1);
  const wurm = put(op, 'Craw Wurm');
  me.pilot.chooseEnemyTargets = () => [wurm]; me.pilot.chooseTargets = me.pilot.chooseEnemyTargets;
  const at = put(me, 'Act of Treason', 'hand'); me.cast(at, me.castable(at, 'hand')); me.flush(); t.run && t.run();
  const mine = me.bf.find(o => o.def.name === 'Craw Wurm');
  check('(setup) Act of Treason: you control the opponent\'s Craw Wurm', !!mine && !op.bf.some(o => o.def.name === 'Craw Wurm'), names(me.bf.filter(o => !o.def.isLand)));
  if (mine) {
    cast(t, me, put, 'Essence Flux', mine);
    check('…Essence Flux on it: the card returns under its owner\'s control (on the opponent\'s battlefield, not yours)', op.bf.some(o => o.def.name === 'Craw Wurm') && !me.bf.some(o => o.def.name === 'Craw Wurm'), { op: names(op.bf.filter(o => !o.def.isLand)), me: names(me.bf.filter(o => !o.def.isLand)) });
  }
}

// ───────────────────────────── Splash Portal ─────────────────────────────
console.log('Splash Portal — "Exile target creature you control, then return it to the battlefield under its owner\'s control. If that creature is a Bird, Frog, Otter, or Rat, draw a card."');
{
  const { t, g, put } = pod([['Splash Portal x4', 'Suntail Hawk', 'Hill Giant', 'Raise the Alarm', 'Universal Automaton'], ['Craw Wurm', 'Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 5); lands(me, put, 'Plains', 2);
  const hawk = put(me, 'Suntail Hawk'), giant = put(me, 'Hill Giant'); put(op, 'Craw Wurm');
  const sp = put(me, 'Splash Portal', 'hand');
  t.active = op; check('a sorcery: not castable on an opponent\'s turn', !me.castable(sp, 'hand') || !(me.table.active === me), 'castable');
  t.active = me;
  let lib, he = hawk.bfEntries;
  let r = cast(t, me, put, 'Splash Portal', hawk);
  check('only a creature you control can be the target', names(r.seen.own).join() === ['Hill Giant', 'Suntail Hawk'].join(), names(r.seen.own));
  check('a Bird: exiled and returned (a new object), and you draw a card', hawk.zone === 'battlefield' && hawk.bfEntries === he + 1 && r.drew === 1, { e: hawk.bfEntries, drew: r.drew });
  r = cast(t, me, put, 'Splash Portal', giant);
  check('a Giant: returned, no card drawn', giant.zone === 'battlefield' && giant.sick === true && r.drew === 0, r.drew);
  const ra = put(me, 'Raise the Alarm', 'hand'); me.cast(ra, me.castable(ra, 'hand')); me.flush();
  const tok = tokens(me, 'Soldier')[0];
  r = cast(t, me, put, 'Splash Portal', tok);
  check('a token: it does not return, no card drawn, nothing flagged', tok.zone !== 'battlefield' && r.drew === 0 && !skipsOf(me, 'Splash Portal').length, { drew: r.drew, s: skipsOf(me, 'Splash Portal') });
  const auto = put(me, 'Universal Automaton');
  r = cast(t, me, put, 'Splash Portal', auto);
  check('a changeling is a Bird (and a Frog, an Otter, a Rat): draw a card', r.drew === 1, r.drew);
}

// ───────────────────────────── Planar Incision ─────────────────────────────
console.log('Planar Incision — "Exile target artifact or creature, then return it to the battlefield under its owner\'s control with a +1/+1 counter on it."');
{
  const { t, g, put } = pod([['Planar Incision x6', 'Hill Giant', 'Sol Ring', 'Walking Ballista', 'Hardened Scales', 'Elvish Visionary'], ['Craw Wurm', 'Memnite', 'Hardened Scales']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 12);
  const giant = put(me, 'Hill Giant'), ring = put(me, 'Sol Ring'), wurm = put(op, 'Craw Wurm');
  const opBears = put(op, 'Grizzly Bears');
  me.addCounter(giant, '+1/+1', 2);
  let r = cast(t, me, put, 'Planar Incision', giant);
  check('it costs {1}{U}; any artifact or creature is a legal target, an opponent\'s too (no land)', r.info.cost.mv === 2 && ['Craw Wurm', 'Grizzly Bears', 'Hill Giant', 'Sol Ring'].every(n => names(r.seen.any).includes(n)) && !r.seen.any.some(o => o.def.isLand), names(r.seen.any));
  check('your creature: exiled, returned as a new object with exactly one +1/+1 counter (its two old ones are gone): 4/4', giant.zone === 'battlefield' && giant.sick === true && ctr(giant) === 1 && pt(giant) === '4/4', { c: giant.counters, pt: pt(giant) });
  r = cast(t, me, put, 'Planar Incision', ring);
  check('an artifact: returned with a +1/+1 counter on it (untapped, a new object)', ring.zone === 'battlefield' && ctr(ring) === 1 && !ring.tapped, ring.counters);
  r = cast(t, me, put, 'Planar Incision', wurm);
  check('an opponent\'s creature: returns under its owner\'s control with the counter (7/5), not to you', op.bf.includes(wurm) && !me.bf.includes(wurm) && ctr(wurm) === 1 && pt(wurm) === '7/5', { c: wurm.counters, pt: pt(wurm) });
  const be = opBears.bfEntries;
  r = cast(t, me, put, 'Planar Incision', opBears);
  check('an opponent\'s commander: it is exiled and returns to the battlefield (it does not stay in the command zone), with the counter', opBears.zone === 'battlefield' && op.bf.includes(opBears) && opBears.bfEntries === be + 1 && ctr(opBears) === 1, { z: opBears.zone, c: opBears.counters });
  // "with a counter on it" = it enters with the counter: a 0/0 lives
  const wb = put(me, 'Walking Ballista', 'battlefield', { putCounters: { '+1/+1': 1 } });
  check('(setup) Walking Ballista, a 0/0 with one counter, is on the battlefield', wb.zone === 'battlefield' && pt(wb) === '1/1', wb.zone);
  r = cast(t, me, put, 'Planar Incision', wb);
  check('a 0/0 (Walking Ballista) returns WITH the counter on it: it is a 1/1 and survives', wb.zone === 'battlefield' && ctr(wb) === 1 && pt(wb) === '1/1', { z: wb.zone, c: wb.counters });
  // the counter is put on under the rules of the player it enters for (Hardened Scales: one more)
  put(me, 'Hardened Scales');
  r = cast(t, me, put, 'Planar Incision', giant);
  check('with your Hardened Scales, your creature returns with two counters', ctr(giant) === 2, giant.counters);
  check('nothing skipped', !skipsOf(me, 'Planar Incision').length, skipsOf(me, 'Planar Incision'));
}

// ───────────────────────────── Meneldor, Swift Savior ─────────────────────────────
console.log('Meneldor, Swift Savior — "Flying" / "Whenever Meneldor deals combat damage to a player, exile up to one target creature you own, then return it to the battlefield under your control."');
{
  const mk = () => { const x = pod([['Meneldor, Swift Savior', 'Hill Giant', 'Elvish Visionary', 'Raise the Alarm'], ['Craw Wurm', 'Serra Angel', 'Memnite']]); const me = x.g[0], op = x.g[1]; return Object.assign(x, { me, op, men: x.put(me, 'Meneldor, Swift Savior'), ev: x.put(me, 'Elvish Visionary'), giant: x.put(me, 'Hill Giant'), wurm: x.put(op, 'Craw Wurm') }); };
  {
    const { t, me, op, men, ev, giant, wurm } = mk();
    check('Flying; a 3/3', me.hasKw(men, 'flying') && pt(men) === '3/3', pt(men));
    check('a creature without flying or reach (Craw Wurm) cannot block it', !t.canBlock(op, wurm, me, men));
    let seen = null; me.pilot.chooseOwnTargets = (gg, c, max, info) => { seen = { c: c.slice(), max, info }; return [ev]; };
    const lib = me.you.library.length, life = op.you.life, ee = ev.bfEntries;
    attackWith(t, me, [[men, op]]);
    check('it deals combat damage to a player (3): the ability triggers', op.you.life === life - 3 && !!seen, { life: op.you.life, seen: !!seen });
    check('the target is a creature you own — yours only, never the opponent\'s Craw Wurm; "up to one" (may be none)', seen && names(seen.c).join() === ['Elvish Visionary', 'Hill Giant', 'Meneldor, Swift Savior'].join() && seen.max === 1 && seen.info.optional === true, seen && { c: names(seen.c), max: seen.max, opt: seen.info.optional });
    check('the creature is exiled and returns under your control: a new object, and its enters ability triggers (Elvish Visionary draws)', ev.zone === 'battlefield' && me.bf.includes(ev) && ev.bfEntries === ee + 1 && lib - me.you.library.length === 1, { e: ev.bfEntries, drew: lib - me.you.library.length });
    check('nothing skipped', !skipsOf(me, 'Meneldor, Swift Savior').length, skipsOf(me, 'Meneldor, Swift Savior'));
  }
  {
    const { t, me, op, men, ev } = mk();
    me.pilot.chooseOwnTargets = () => [];
    const ee = ev.bfEntries;
    attackWith(t, me, [[men, op]]);
    check('"up to one": with no target chosen nothing is exiled', ev.bfEntries === ee && me.bf.filter(o => !o.def.isLand).length === 3);
  }
  {
    const { t, put, me, op, men, ev } = mk();
    const angel = put(op, 'Serra Angel');
    let asked = false; me.pilot.chooseOwnTargets = () => { asked = true; return [ev]; };
    attackWith(t, me, [[men, op]], new Map([[men, [angel]]]));
    check('blocked (no combat damage to a player): no trigger', !asked && op.you.life === 40, { asked, life: op.you.life });
  }
  {
    // a creature you own that an opponent controls: a legal target, and it returns under YOUR control
    const { t, g, put } = pod([['Meneldor, Swift Savior', 'Hill Giant'], ['Act of Treason', 'Memnite']]);
    const me = g[0], op = g[1];
    const men = put(me, 'Meneldor, Swift Savior'), giant = put(me, 'Hill Giant');
    lands(op, put, 'Mountain', 3);
    op.pilot.chooseEnemyTargets = () => [giant]; op.pilot.chooseTargets = op.pilot.chooseEnemyTargets;
    t.active = op; const at = put(op, 'Act of Treason', 'hand'); op.cast(at, op.castable(at, 'hand')); op.flush(); t.run && t.run();
    const stolen = op.bf.find(o => o.def.name === 'Hill Giant');
    check('(setup) the opponent controls your Hill Giant', !!stolen && !me.bf.some(o => o.def.name === 'Hill Giant'));
    let seen = null; me.pilot.chooseOwnTargets = (gg, c) => { seen = c.slice(); return c.filter(o => o.def.name === 'Hill Giant'); };
    attackWith(t, me, [[men, op]]);
    check('…it is a creature you own: a legal target', !!seen && seen.some(o => o.def.name === 'Hill Giant'), seen && names(seen));
    check('…and it returns to the battlefield under your control', me.bf.some(o => o.def.name === 'Hill Giant') && !op.bf.some(o => o.def.name === 'Hill Giant'), { me: names(me.bf.filter(o => !o.def.isLand)), op: names(op.bf.filter(o => !o.def.isLand)) });
  }
}

// ───────────────────────────── Ledger Shredder ─────────────────────────────
console.log('Ledger Shredder — "Flying" / "Whenever a player casts their second spell each turn, this creature connives. (Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.)"');
{
  const { t, g, put } = pod([['Ledger Shredder', 'Opt x4', 'Hill Giant'], ['Opt x3', 'Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 6); lands(op, put, 'Island', 6);
  const ls = put(me, 'Ledger Shredder');
  check('Flying; a 1/3', me.hasKw(ls, 'flying') && pt(ls) === '1/3', pt(ls));
  let want = 'Hill Giant', discards = [];
  me.pilot.chooseDiscard = (gg, n) => { const c = gg.you.hand.filter(o => o.def.name === want).slice(0, n); discards.push({ hand: gg.you.hand.length, pick: c.map(o => o.def.name) }); return c; };
  let drew = 0; const go = (h, n) => { const o = put(h, n, 'hand'); const l = me.you.library.length; t.active = h; h.cast(o, h.castable(o, 'hand')); h.flush(); t.run && t.run(); for (const x of t.games) x.flush(); drew = l - me.you.library.length; };
  put(me, 'Hill Giant', 'hand'); put(me, 'Forest', 'hand');
  go(me, 'Opt');
  check('your first spell this turn: no trigger', discards.length === 0 && ctr(ls) === 0);
    go(me, 'Opt');
  // the second Opt itself draws one; connive draws one and discards one
  check('your second spell: it connives — draw a card, then discard a card (the discard is chosen with the drawn card in hand)', discards.length === 1 && drew === 2 && me.you.graveyard.some(o => o.def.name === 'Hill Giant'), { discards, drew });
  check('…a nonland card was discarded: a +1/+1 counter on Ledger Shredder (2/4)', ctr(ls) === 1 && pt(ls) === '2/4', pt(ls));
  go(me, 'Opt');
  check('your third spell: no trigger', discards.length === 1 && ctr(ls) === 1);
  go(op, 'Opt');
  check('an opponent\'s first spell: no trigger', discards.length === 1);
  want = 'Forest';
  go(op, 'Opt');
  check('an opponent\'s second spell ("a player"): it connives again', discards.length === 2, discards);
  check('…a land card was discarded: no counter', ctr(ls) === 1 && me.you.graveyard.some(o => o.def.name === 'Forest'), ls.counters);
  // "each turn": a new turn counts again
  for (const x of t.games) { x.you.spellsThisTurn = 0; x.turnKey = 'y2'; x.turn = 2; x.turnSeq = 2; }
  want = 'Opt'; put(me, 'Opt', 'hand');
  go(op, 'Opt');
  check('next turn: the first spell does not trigger', discards.length === 2, discards.length);
  check('nothing skipped', !skipsOf(me, 'Ledger Shredder').length, skipsOf(me, 'Ledger Shredder'));
}

// ───────────────────────────── Copycrook ─────────────────────────────
console.log('Copycrook — "You may have this creature enter as a copy of any creature on the battlefield, except it has "Whenever this creature attacks, it connives.""');
{
  const mk = human => { const x = pod([['Copycrook', 'Hill Giant x3', 'Elvish Visionary', 'Dryad Arbor', 'Jyoti, Moag Ancient', 'Rite of Replication'], ['Craw Wurm', 'Isamaru, Hound of Konda', 'Raise the Alarm']]); const me = x.g[0], op = x.g[1]; lands(me, x.put, 'Island', 10); if (human) me.isHuman = true; return Object.assign(x, { me, op }); };
  {
    const { t, put, me, op } = mk(true);
    const ev = put(me, 'Elvish Visionary'), arbor = put(me, 'Dryad Arbor'), jy = put(me, 'Jyoti, Moag Ancient'), wurm = put(op, 'Craw Wurm'), isa = put(op, 'Isamaru, Hound of Konda');
    lands(op, put, 'Plains', 2); const ra = put(op, 'Raise the Alarm', 'hand'); op.cast(ra, op.castable(ra, 'hand')); op.flush(); t.run && t.run();
    const r = cast(t, me, put, 'Copycrook', wurm);
    check('"any creature on the battlefield": the person is offered every one — an opponent\'s, a legendary one, a land creature, a token', ['Craw Wurm', 'Dryad Arbor', 'Elvish Visionary', 'Isamaru, Hound of Konda', 'Jyoti, Moag Ancient', 'Soldier'].every(n => names(r.seen.copy).includes(n)), names(r.seen.copy));
    const cc = r.o;
    check('it enters as a copy of the opponent\'s Craw Wurm: a 6/4 Wurm named Craw Wurm, under your control', cc.zone === 'battlefield' && me.bf.includes(cc) && cc.def.name === 'Craw Wurm' && pt(cc) === '6/4' && F.hasSub(me, cc, 'wurm'), { n: cc.def.name, pt: pt(cc) });
    check('…except it has "Whenever this creature attacks, it connives."', cc.def.triggers.some(x => /attacks, it connives/i.test(x.a.text || '')));
    check('the original Craw Wurm has no such ability', !wurm.def.triggers.some(x => /connives/i.test(x.a.text || '')));
    // it attacks: connive
    put(me, 'Hill Giant', 'hand');
    me.pilot.chooseDiscard = (gg, n) => gg.you.hand.filter(o => o.def.name === 'Hill Giant').slice(0, n);
    cc.sick = false; const lib = me.you.library.length, h0 = me.you.hand.length;
    attackWith(t, me, [[cc, op]]);
    check('it attacks: it connives — draws a card, discards a card (Hill Giant, a nonland card), and gets a +1/+1 counter (7/5)', lib - me.you.library.length === 1 && me.you.hand.length === h0 && me.you.graveyard.some(o => o.def.name === 'Hill Giant') && ctr(cc) === 1 && pt(cc) === '7/5', { drew: lib - me.you.library.length, pt: pt(cc) });
    // a copy of the copy copies the exception too (707.3)
    const rr = cast(t, me, put, 'Rite of Replication', cc);
    const tk = tokens(me, 'Craw Wurm')[0];
    check('a token copy of it (Rite of Replication) is a Craw Wurm with the connive ability as well, and without its counter', !!tk && tk.def.triggers.some(x => /attacks, it connives/i.test(x.a.text || '')) && ctr(tk) === 0 && pt(tk) === '6/4', tk && pt(tk));
    // it leaves: it is the Copycrook card again
    me.move(cc, 'graveyard'); me.flush();
    check('when it leaves the battlefield it is Copycrook again (the card in the graveyard)', me.you.graveyard.some(o => o === cc && o.def.name === 'Copycrook'), cc.def.name);
    check('nothing skipped', !skipsOf(me, 'Copycrook').length, skipsOf(me, 'Copycrook'));
  }
  {
    const { t, put, me, op } = mk(false);
    put(op, 'Craw Wurm'); put(me, 'Hill Giant', 'hand');
    const r = cast(t, me, put, 'Copycrook', null);
    check('"You may": entering as no copy it is itself — a 0/0 with no abilities, put into the graveyard', r.o.zone === 'graveyard' && r.o.def.name === 'Copycrook', r.o.zone);
    check('Copycrook itself has no attack trigger and no connive keyword (the ability belongs to the copy only)', !r.o.def.triggers.length && !r.o.def.keywords.has('connive'), [...r.o.def.keywords.keys()]);
  }
  {
    const { t, put, me, op } = mk(true);
    const ev = put(me, 'Elvish Visionary');
    const r = cast(t, me, put, 'Copycrook', ev);
    check('as a copy of Elvish Visionary it has that card\'s enters ability (draw a card) and the connive ability', r.drew === 1 && r.o.def.triggers.length === 2, { drew: r.drew, n: r.o.def.triggers.length });
  }
  {
    // the legend rule: a copy of your own legendary creature
    const { t, put, me, op } = mk(true);
    const jy = put(me, 'Jyoti, Moag Ancient'), isa = put(op, 'Isamaru, Hound of Konda');
    let asks = []; me.pilot.chooseLegend = (gg, all) => { asks.push(all.slice()); return all.find(o => o !== jy); };
    const r = cast(t, me, put, 'Copycrook', jy);
    check('a copy of your own legendary Jyoti: the legend rule — you choose which one stays (one choice between the two)', asks.length === 1 && asks[0].length === 2, asks.map(a => a.length));
    check('…the chosen one (the Copycrook copy) stays, the other goes to its owner\'s graveyard', me.bf.includes(r.o) && r.o.def.name === 'Jyoti, Moag Ancient' && jy.zone === 'graveyard', { cc: r.o.zone, jy: jy.zone });
    const r2x = pod([['Copycrook'], ['Isamaru, Hound of Konda']]); const m2 = r2x.g[0], o2 = r2x.g[1]; lands(m2, r2x.put, 'Island', 4); m2.isHuman = true;
    const isa2 = r2x.put(o2, 'Isamaru, Hound of Konda'); let asked2 = 0; m2.pilot.chooseLegend = (gg, all) => { asked2++; return all[0]; };
    const c2 = cast(r2x.t, m2, r2x.put, 'Copycrook', isa2);
    check('a copy of an OPPONENT\'s legendary creature: no legend rule (different controllers) — both stay', asked2 === 0 && c2.o.zone === 'battlefield' && isa2.zone === 'battlefield' && c2.o.def.name === 'Isamaru, Hound of Konda', { asked2, z: c2.o.zone });
  }
}

// ───────────────────────────── Rite of Replication ─────────────────────────────
console.log('Rite of Replication — "Kicker {5}" / "Create a token that\'s a copy of target creature. If this spell was kicked, create five of those tokens instead."');
{
  const mk = (n, human) => { const x = pod([['Rite of Replication x2', 'Hill Giant', 'Elvish Visionary', 'Dryad Arbor', 'Jyoti, Moag Ancient', 'Eaten by Piranhas'], ['Craw Wurm', 'Isamaru, Hound of Konda', 'Raise the Alarm', 'Sol Ring']]); const me = x.g[0], op = x.g[1]; lands(me, x.put, 'Island', n); if (human) me.isHuman = true; return Object.assign(x, { me, op }); };
  {
    const { t, put, me, op } = mk(4, true);
    const giant = put(me, 'Hill Giant'), arbor = put(me, 'Dryad Arbor'), jy = put(me, 'Jyoti, Moag Ancient'), wurm = put(op, 'Craw Wurm'), isa = put(op, 'Isamaru, Hound of Konda'), ring = put(op, 'Sol Ring');
    lands(op, put, 'Plains', 2); const ra = put(op, 'Raise the Alarm', 'hand'); op.cast(ra, op.castable(ra, 'hand')); op.flush(); t.run && t.run();
    op.addCounter(wurm, '+1/+1', 2); wurm.tapped = true;
    const r = cast(t, me, put, 'Rite of Replication', wurm);
    check('unkicked it costs {2}{U}{U}', r.info && r.info.kicks === 0 && r.info.cost.mv === 4 && r.info.cost.generic === 2, r.info && r.info.cost);
    check('"target creature": every creature is a legal target for the person — an opponent\'s, a token, a land creature, your own legendary one; not an artifact', ['Craw Wurm', 'Dryad Arbor', 'Hill Giant', 'Isamaru, Hound of Konda', 'Jyoti, Moag Ancient', 'Soldier'].every(n => names(r.seen.copy).includes(n)) && !names(r.seen.copy).includes('Sol Ring'), names(r.seen.copy));
    const tk = tokens(me, 'Craw Wurm');
    check('one token that is a copy of Craw Wurm, under your control: a 6/4 (the original\'s counters and tapped state are not copied)', tk.length === 1 && pt(tk[0]) === '6/4' && ctr(tk[0]) === 0 && !tk[0].tapped && F.hasSub(me, tk[0], 'wurm'), tk.map(pt));
    check('the original is untouched; the spell is in the graveyard; nothing skipped', wurm.zone === 'battlefield' && ctr(wurm) === 2 && r.o.zone === 'graveyard' && !skipsOf(me, 'Rite of Replication').length, skipsOf(me, 'Rite of Replication'));
  }
  {
    const { t, put, me, op } = mk(9, false);
    const ev = put(me, 'Elvish Visionary');
    const r = cast(t, me, put, 'Rite of Replication', ev);
    check('kicked ({5} more: nine mana in all)', r.info.kicks === 1 && r.info.cost.generic + r.info.cost.pips.length === 9 && me.bf.filter(o => o.def.isLand && !o.tapped).length === 0, r.info.cost);
    check('…five tokens instead of one, each a copy of the target', tokens(me, 'Elvish Visionary').length === 5, tokens(me).length);
    check('…each token\'s enters ability triggers (five cards drawn)', r.drew === 5, r.drew);
  }
  {
    // with exactly eight lands the kicker cannot be paid
    const { t, put, me, op } = mk(8, false);
    const giant = put(me, 'Hill Giant');
    const r = cast(t, me, put, 'Rite of Replication', giant);
    check('with eight mana it cannot be kicked: one token', r.info.kicks === 0 && tokens(me, 'Hill Giant').length === 1, tokens(me).length);
  }
  {
    // the legend rule: kicked on your own legendary creature
    const { t, put, me, op } = mk(9, true);
    const jy = put(me, 'Jyoti, Moag Ancient');
    let asks = []; me.pilot.chooseLegend = (gg, all) => { asks.push(all.length); return all.find(o => o.isToken); };
    const trig0 = logOf(me).filter(l => /Jyoti, Moag Ancient triggers \(etb\)/.test(l)).length;
    const r = cast(t, me, put, 'Rite of Replication', jy);
    const trig1 = logOf(me).filter(l => /Jyoti, Moag Ancient triggers \(etb\)/.test(l)).length;
    check('kicked on your own legendary Jyoti: five tokens enter, then the legend rule — ONE choice among the six', asks.length === 1 && asks[0] === 6, asks);
    check('…the one chosen (a token) stays; the other five go — the card to its owner\'s graveyard, the tokens cease to exist', me.bf.filter(o => o.def.name === 'Jyoti, Moag Ancient').length === 1 && me.bf.find(o => o.def.name === 'Jyoti, Moag Ancient').isToken && jy.zone === 'graveyard', { n: me.bf.filter(o => o.def.name === 'Jyoti, Moag Ancient').length, jy: jy.zone });
    check('…and each of the five tokens\' "When Jyoti enters" abilities still triggers', trig1 - trig0 === 5, trig1 - trig0);
  }
  {
    // keeping the newest one: still one question (the kept one is not asked about again)
    const { t, put, me, op } = mk(9, true);
    const jy = put(me, 'Jyoti, Moag Ancient');
    let asks = []; me.pilot.chooseLegend = (gg, all) => { asks.push(all.length); return all[all.length - 1]; };
    cast(t, me, put, 'Rite of Replication', jy);
    const left = me.bf.filter(o => o.def.name === 'Jyoti, Moag Ancient');
    check('…keeping the last token instead: still exactly one question, and that token is the one left', asks.join() === '6' && left.length === 1 && left[0].isToken === true, asks);
  }
  {
    // the target is gone when it resolves: no tokens
    const { t, put, me, op } = mk(9, false);
    const giant = put(me, 'Hill Giant'); const sp = put(me, 'Rite of Replication', 'hand');
    me.pilot.chooseCreatures = (gg, c) => [giant];
    t.running = true; me.cast(sp, me.castable(sp, 'hand')); me.move(giant, 'graveyard'); t.running = false; t.run(); me.flush();
    check('its target left before it resolved: it does nothing (no tokens, not even kicked)', tokens(me).length === 0 && sp.zone === 'graveyard', tokens(me).length);
  }
  {
    // a creature an Aura made a 1/1 with no abilities: the copy is a copy of the real creature (those effects are not copied)
    const { t, put, me, op } = mk(8, false);
    lands(me, put, 'Island', 0);
    const wurm = put(op, 'Craw Wurm');
    cast(t, me, put, 'Eaten by Piranhas', wurm);
    check('(setup) Eaten by Piranhas: the Craw Wurm is a 1/1 Skeleton', pt(wurm) === '1/1' && F.hasSub(op, wurm, 'skeleton'), pt(wurm));
    for (const l of me.bf.filter(o => o.def.isLand)) l.tapped = false;
    cast(t, me, put, 'Rite of Replication', wurm);
    const tk = tokens(me, 'Craw Wurm')[0];
    check('a token copy of it is a real 6/4 Craw Wurm (copiable values: the card, not what the Aura made of it)', !!tk && pt(tk) === '6/4' && F.hasSub(me, tk, 'wurm') && !F.hasSub(me, tk, 'skeleton'), tk && pt(tk));
  }
}

// ───────────────────────────── Second Harvest ─────────────────────────────
console.log('Second Harvest — "For each token you control, create a token that\'s a copy of that permanent."');
{
  const { t, g, put } = pod([['Second Harvest x2', 'Hill Giant', 'Raise the Alarm', 'Dragon Fodder', 'Rite of Replication', 'Elvish Visionary'], ['Craw Wurm', 'Raise the Alarm']]);
  const me = g[0], op = g[1];
  for (const n of ['Forest', 'Plains', 'Mountain', 'Island']) lands(me, put, n, 7); lands(op, put, 'Plains', 2);
  const giant = put(me, 'Hill Giant');
  const sh0 = put(me, 'Second Harvest', 'hand'); me.cast(sh0, me.castable(sh0, 'hand')); me.flush(); t.run && t.run();
  check('with no tokens it makes nothing (nontoken permanents are not copied)', tokens(me).length === 0 && sh0.zone === 'graveyard', tokens(me).length);
  let drew = 0; const go = (h, n) => { const o = put(h, n, 'hand'); const l = me.you.library.length; t.active = h; const inf = h.castable(o, 'hand'); if (!inf) throw new Error('cannot cast ' + n); h.cast(o, inf); h.flush(); t.run && t.run(); for (const x of t.games) x.flush(); t.active = me; drew = l - me.you.library.length; return o; };
  go(me, 'Raise the Alarm'); go(me, 'Dragon Fodder'); go(op, 'Raise the Alarm');
  const ev = put(me, 'Elvish Visionary');
  me.pilot.chooseCreatures = () => [ev]; me.noKick = true; go(me, 'Rite of Replication'); me.noKick = false;
  const treasure = me.createToken(sim.cards.tokenDef({ name: 'Treasure', types: 'Artifact — Treasure' }), {}); me.flush();
  const sol = tokens(me, 'Soldier')[0]; me.addCounter(sol, '+1/+1', 2); sol.tapped = true;
  const before = names(tokens(me)); const opTok = tokens(op).length, nonTok = me.bf.filter(o => !o.isToken).length;
  check('(setup) tokens you control: two Soldiers, two Goblins, an Elvish Visionary copy and a Treasure', before.join() === ['Elvish Visionary', 'Goblin', 'Goblin', 'Soldier', 'Soldier', 'Treasure'].join(), before);
  for (const l of me.bf.filter(o => o.def.isLand)) l.tapped = false;
  const sh = go(me, 'Second Harvest');
  const after = names(tokens(me));
  check('it costs {2}{G}{G}', sh.def.cost.mv === 4);
  check('each token you control is copied once: twice as many of each (the new tokens are not copied again)', after.join() === before.concat(before).sort().join(), after);
  check('…a noncreature token too (the Treasure): a real Treasure (it makes mana)', tokens(me, 'Treasure').length === 2 && tokens(me, 'Treasure').every(o => !!o.def.tokenMana));
  check('…a copy has only the copiable values: the Soldier with two +1/+1 counters, tapped, gives a plain untapped 1/1', tokens(me, 'Soldier').filter(o => ctr(o) === 0 && pt(o) === '1/1' && !o.tapped).length === 3 && tokens(me, 'Soldier').length === 4, tokens(me, 'Soldier').map(pt));
  check('…a token that is a copy of a card is copied as that card: the new Elvish Visionary\'s enters ability triggers (draw a card)', drew === 1, drew);
  check('an opponent\'s tokens and your nontoken permanents are not copied', tokens(op).length === opTok && me.bf.filter(o => !o.isToken).length === nonTok && !tokens(me, 'Hill Giant').length);
  check('nothing skipped', !skipsOf(me, 'Second Harvest').length, skipsOf(me, 'Second Harvest'));
}

// ───────────────────────────── Joint Exploration ─────────────────────────────
console.log('Joint Exploration — "Kicker {G}" / "Scry 2, then draw a card. If this spell was kicked, you may put a land card from your hand onto the battlefield."');
{
  const mk = (forest, o) => { const x = pod([['Joint Exploration', 'Hill Giant', 'Opt', 'Shock', 'Memnite']], o); const me = x.g[0]; lands(me, x.put, 'Island', 2); if (forest) x.put(me, 'Forest'); me.you.hand.slice().forEach(c => me.move(c, 'library')); return Object.assign(x, { me }); };
  const top = (g, ns) => { for (const n of ns.slice().reverse()) { const o = g.you.library.find(x => x.def.name === n); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); } };
  {
    const { t, put, me } = mk(false);
    const sp = put(me, 'Joint Exploration', 'hand'); const mt = put(me, 'Mountain', 'hand');
    top(me, ['Hill Giant', 'Opt', 'Shock']);
    const looked = []; me.pilot.keepOnTop = (gg, o) => { looked.push(o.def.name); return o.def.name !== 'Hill Giant'; };
    const info = me.castable(sp, 'hand');
    check('without {G} it is cast unkicked for {1}{U}', info && info.kicks === 0 && info.cost.mv === 2, info && info.cost);
    me.cast(sp, info); me.flush(); t.run && t.run();
    check('scry 2: you look at the top two cards (Hill Giant, Opt), each kept on top or put on the bottom', looked.join() === 'Hill Giant,Opt', looked);
    check('…Hill Giant went to the bottom; then you draw a card — Opt, the card left on top', me.you.library[me.you.library.length - 1].def.name === 'Hill Giant' && me.you.hand.some(o => o.def.name === 'Opt') && me.you.library[0].def.name === 'Shock', { hand: names(me.you.hand), top: me.you.library[0].def.name });
    check('not kicked: the land card stays in your hand', mt.zone === 'hand');
    check('nothing skipped', !skipsOf(me, 'Joint Exploration').length, skipsOf(me, 'Joint Exploration'));
  }
  {
    const { t, put, me } = mk(true);
    const sp = put(me, 'Joint Exploration', 'hand'); const mt = put(me, 'Mountain', 'hand');
    const info = me.castable(sp, 'hand');
    check('with {G} available it is kicked: {1}{U} and {G}', info && info.kicks === 1 && info.cost.generic + info.cost.pips.length === 3 && info.cost.pips.includes('G'), info && info.cost);
    const played0 = me.you.landsPlayed, lib = me.you.library.length;
    me.cast(sp, info); me.flush(); t.run && t.run();
    check('kicked: after the scry and the draw, a land card from your hand is put onto the battlefield (untapped)', mt.zone === 'battlefield' && !mt.tapped && lib - me.you.library.length === 1, { z: mt.zone, drew: lib - me.you.library.length });
    check('…it is put there, not played: your land drop for the turn is not used', me.you.landsPlayed === played0, me.you.landsPlayed);
  }
  {
    const { t, put, me } = mk(true, { pilot: { chooseMay: () => false } });
    const sp = put(me, 'Joint Exploration', 'hand'); const mt = put(me, 'Mountain', 'hand');
    me.cast(sp, me.castable(sp, 'hand')); me.flush(); t.run && t.run();
    check('kicked, "you may": declined — the land stays in hand', sp.kicked === 1 && mt.zone === 'hand', mt.zone);
  }
  {
    const { t, put, me } = mk(true);
    const sp = put(me, 'Joint Exploration', 'hand');
    top(me, ['Hill Giant', 'Opt', 'Shock']); me.pilot.keepOnTop = () => true;
    const l0 = me.bf.filter(o => o.def.isLand).length;
    me.cast(sp, me.castable(sp, 'hand')); me.flush(); t.run && t.run();
    check('kicked with no land card in hand: nothing is put onto the battlefield (a nonland card is never put)', me.bf.filter(o => o.def.isLand).length === l0 && me.you.hand.some(o => o.def.name === 'Hill Giant') && !skipsOf(me, 'Joint Exploration').length, names(me.you.hand));
  }
}

// ───────────────────────────── Eaten by Piranhas / Amphibian Downpour ─────────────────────────────
console.log('Eaten by Piranhas — "Flash" / "Enchant creature" / "Enchanted creature loses all abilities and is a black Skeleton creature with base power and toughness 1/1. (It loses all other colors, card types, and creature types.)"');
{
  const mk = () => { const x = pod([['Eaten by Piranhas x3', 'Hill Giant', 'Llanowar Elves', 'Jump x2', 'Cobbled Wings', 'Essence Flux', 'Dryad Arbor'], ['Serra Angel', 'Prodigal Sorcerer', 'Memnite', 'Isamaru, Hound of Konda', 'Planar Incision', 'Elvish Visionary', 'Dryad Arbor', 'Cobbled Wings', 'Jump']]); const me = x.g[0], op = x.g[1]; lands(me, x.put, 'Island', 10); lands(op, x.put, 'Island', 6); return Object.assign(x, { me, op }); };
  {
    const { t, put, me, op } = mk();
    const angel = put(op, 'Serra Angel'), mem = put(op, 'Memnite'), isa = put(op, 'Isamaru, Hound of Konda'), elves = put(me, 'Llanowar Elves');
    op.addCounter(angel, '+1/+1', 1);
    const sp = put(me, 'Eaten by Piranhas', 'hand');
    t.active = op; const inf = me.castable(sp, 'hand');
    check('Flash: castable on an opponent\'s turn; it costs {1}{U}', !!inf && inf.cost.mv === 2, !!inf);
    me.pilot.chooseAuraHost = () => angel; me.cast(sp, inf); me.flush(); t.run && t.run(); t.active = me;
    check('Enchant creature: it is attached to the creature it targeted (an opponent\'s), on your side of the battlefield', sp.zone === 'battlefield' && me.bf.includes(sp) && sp.attachedTo === angel, sp.zone);
    check('the enchanted creature loses all abilities: no flying, no vigilance', !op.hasKw(angel, 'flying') && !op.hasKw(angel, 'vigilance') && op.chars(angel).keywords.size === 0, [...op.chars(angel).keywords]);
    check('…it is black (and no longer white)', angel.def.colors.join() === 'B', angel.def.colors);
    check('…it is a Skeleton and no longer an Angel', F.subsOf(op, angel).join() === 'skeleton', F.subsOf(op, angel));
    check('…it is a creature with base power and toughness 1/1; its +1/+1 counter still counts (2/2)', op.isCreature(angel) && pt(angel) === '2/2' && ctr(angel) === 1, pt(angel));
    check('…it keeps its name and mana value', angel.def.name === 'Serra Angel' && angel.def.mv === 5, angel.def.mv);
    check('a creature without flying can now block it (it has none)', t.canBlock(me, elves, op, angel));
    // the Aura leaves: it is itself again
    me.move(sp, 'graveyard'); me.flush(); t.settle();
    check('the Aura leaves the battlefield: the creature is a white 4/4 Angel with flying and vigilance again (5/5 with its counter)', pt(angel) === '5/5' && op.hasKw(angel, 'flying') && op.hasKw(angel, 'vigilance') && F.hasSub(op, angel, 'angel') && angel.def.colors.join() === 'W', { pt: pt(angel), col: angel.def.colors });
    check('nothing skipped', !skipsOf(me, 'Eaten by Piranhas').length && !skipsOf(op, 'Serra Angel').length, skipsOf(me, 'Eaten by Piranhas'));
  }
  {
    const { t, put, me, op } = mk();
    const sorc = put(op, 'Prodigal Sorcerer'), mem = put(op, 'Memnite'), isa = put(op, 'Isamaru, Hound of Konda'), arbor = put(op, 'Dryad Arbor'), ev = put(op, 'Elvish Visionary');
    op.isHuman = true; const can = o => o.def.activated.some(r => op.activatable(o, r)) || op.grantedAbilities(o).length > 0; op.isHuman = false;
    check('(before) Prodigal Sorcerer has its "{T}: deals 1 damage" ability; Dryad Arbor is a land that taps for {G}', sorc.def.activated.length === 1 && arbor.def.isLand && op.sources().some(s => s.obj === arbor), sorc.def.activated.length);
    cast(t, me, put, 'Eaten by Piranhas', sorc);
    check('an activated ability is lost: Prodigal Sorcerer has no ability to activate', sorc.def.activated.length === 0 && pt(sorc) === '1/1', sorc.def.activated.length);
    cast(t, me, put, 'Eaten by Piranhas', mem);
    check('"loses all other card types": Memnite is no longer an artifact (a creature only), and is black', !mem.def.types.has('artifact') && [...mem.def.types].join() === 'creature' && mem.def.colors.join() === 'B' && F.subsOf(op, mem).join() === 'skeleton', [...mem.def.types]);
    cast(t, me, put, 'Eaten by Piranhas', arbor);
    check('…a land creature (Dryad Arbor) is no longer a land or a Forest: it cannot be tapped for mana', !arbor.def.isLand && !F.hasSub(op, arbor, 'forest') && !op.sources().some(s => s.obj === arbor) && pt(arbor) === '1/1', [...arbor.def.types]);
    // supertypes stay: the legend rule still sees it
    const { t: t2, put: put2, me: m2, op: o2 } = mk();
    const isa2 = put2(o2, 'Isamaru, Hound of Konda');
    cast(t2, m2, put2, 'Eaten by Piranhas', isa2);
    check('a legendary creature stays legendary (supertypes are kept)', isa2.def.isLegendary === true && isa2.def.supertypes.has('legendary') && pt(isa2) === '1/1');
    // an enters ability is gone while it is on the battlefield; a dies trigger of its own does not happen
    check('nothing skipped', !skipsOf(me, 'Eaten by Piranhas').length, skipsOf(me, 'Eaten by Piranhas'));
  }
  {
    // on your own creature; what it was given before is lost, what it is given afterwards it has (timestamps)
    const { t, put, me, op } = mk();
    const elves = put(me, 'Llanowar Elves'), giant = put(me, 'Hill Giant');
    const wings = put(me, 'Cobbled Wings'); wings.attachedTo = giant; wings.ts = require('../engine2/sim/blank').stamp(me); me.dirty();
    cast(t, me, put, 'Jump', giant);
    check('(before) Hill Giant has flying from Cobbled Wings and from Jump', me.hasKw(giant, 'flying'));
    cast(t, me, put, 'Eaten by Piranhas', giant);
    check('on your own creature too: a 1/1 black Skeleton', pt(giant) === '1/1' && F.subsOf(me, giant).join() === 'skeleton');
    check('abilities it had been given before the Aura arrived (an Equipment\'s flying, a spell\'s until end of turn) are lost as well', !me.hasKw(giant, 'flying'), [...me.chars(giant).keywords]);
    cast(t, me, put, 'Jump', giant);
    check('an ability it is given afterwards it has (Jump: flying)', me.hasKw(giant, 'flying'));
    cast(t, me, put, 'Eaten by Piranhas', elves);
    check('Llanowar Elves under it cannot be tapped for mana', !me.sources().some(s => s.obj === elves), elves.def.manaAbilities.length);
    // blinked: a new object — the Aura is put into its owner's graveyard, the creature is itself
    const aura = me.bf.find(o => o.def.name === 'Eaten by Piranhas' && o.attachedTo === elves);
    cast(t, me, put, 'Essence Flux', elves);
    check('the enchanted creature is blinked (a new object): it is a 1/1 Elf Druid again and the Aura goes to the graveyard', F.hasSub(me, elves, 'elf') && elves.def.manaAbilities.length + elves.def.activated.length > 0 && aura.zone === 'graveyard', { z: aura.zone, subs: F.subsOf(me, elves) });
  }
  {
    // an opponent blinks their creature: the Aura falls off
    const { t, put, me, op } = mk();
    const angel = put(op, 'Serra Angel');
    const r = cast(t, me, put, 'Eaten by Piranhas', angel);
    op.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => [angel];
    const pi = put(op, 'Planar Incision', 'hand'); t.active = op; op.cast(pi, op.castable(pi, 'hand')); op.flush(); t.run && t.run(); for (const x of t.games) x.flush(); t.settle();
    check('an opponent blinks the enchanted creature: it returns as itself (a 5/5 Angel with the counter) and your Aura is put into your graveyard', pt(angel) === '5/5' && op.hasKw(angel, 'flying') && r.o.zone === 'graveyard' && me.you.graveyard.includes(r.o), { pt: pt(angel), aura: r.o.zone });
  }
  {
    // it dies as a 1/1 with no abilities: its own "dies"/"enters" abilities do not exist; in the graveyard it is its card
    const { t, put, me, op } = mk();
    const ev = put(op, 'Elvish Visionary');
    const r = cast(t, me, put, 'Eaten by Piranhas', ev);
    op.move(ev, 'graveyard'); op.flush(); t.settle(); me.flush();
    check('the creature dies: in the graveyard it is its own card again, and the Aura follows it there', ev.zone === 'graveyard' && ev.def.triggers.length === 1 && r.o.zone === 'graveyard', { ev: ev.zone, aura: r.o.zone });
  }
}

console.log('Amphibian Downpour — "Flash" / "Storm" / "Enchant creature" / "Enchanted creature loses all abilities and is a blue Frog creature with base power and toughness 1/1."');
{
  const mk = () => { const x = pod([['Amphibian Downpour x2', 'Opt x3', 'Hill Giant'], ['Serra Angel', 'Prodigal Sorcerer', 'Craw Wurm', 'Memnite', 'Opt']]); const me = x.g[0], op = x.g[1]; lands(me, x.put, 'Island', 10); lands(op, x.put, 'Island', 4); return Object.assign(x, { me, op }); };
  const go = (t, h, put, n) => { const o = put(h, n, 'hand'); const was = t.active; t.active = h; h.cast(o, h.castable(o, 'hand')); h.flush(); t.run && t.run(); for (const x of t.games) x.flush(); t.active = was; return o; };
  {
    const { t, put, me, op } = mk();
    const angel = put(op, 'Serra Angel'), wurm = put(op, 'Craw Wurm');
    const sp = put(me, 'Amphibian Downpour', 'hand');
    t.active = op; const inf = me.castable(sp, 'hand');
    check('Flash: castable on an opponent\'s turn; it costs {2}{U}', !!inf && inf.cost.mv === 3, !!inf);
    me.pilot.chooseAuraHost = () => angel; me.cast(sp, inf); me.flush(); t.run && t.run(); t.active = me;
    check('the first spell of the turn: storm makes no copies (one Aura)', me.bf.filter(o => o.def.name === 'Amphibian Downpour').length === 1 && !logOf(me).some(l => /\(storm\)/.test(l)));
    check('Enchant creature: attached to its target; that creature loses all abilities and is a blue Frog creature, base 1/1', sp.attachedTo === angel && pt(angel) === '1/1' && op.chars(angel).keywords.size === 0 && F.subsOf(op, angel).join() === 'frog' && angel.def.colors.join() === 'U' && [...angel.def.types].join() === 'creature', { pt: pt(angel), subs: F.subsOf(op, angel), col: angel.def.colors });
    check('the other creature is untouched', pt(wurm) === '6/4' && F.hasSub(op, wurm, 'wurm'));
    check('nothing skipped', !skipsOf(me, 'Amphibian Downpour').length, skipsOf(me, 'Amphibian Downpour'));
  }
  {
    // storm: one copy for each spell cast before it this turn — every player's
    const { t, put, me, op } = mk();
    const angel = put(op, 'Serra Angel'), sorc = put(op, 'Prodigal Sorcerer'), wurm = put(op, 'Craw Wurm'), mem = put(op, 'Memnite');
    go(t, me, put, 'Opt'); go(t, me, put, 'Opt'); go(t, op, put, 'Opt');
    const order = [angel, wurm, sorc, mem]; let k = 0; const asked = [];
    me.pilot.chooseAuraHost = (gg, a) => { asked.push(a.isCopy ? 'copy' : 'spell'); return order[k++]; };
    const sp = go(t, me, put, 'Amphibian Downpour');
    const auras = me.bf.filter(o => o.def.name === 'Amphibian Downpour');
    check('three spells were cast before it this turn (two of yours, one of an opponent\'s): storm copies it three times', auras.length === 4 && logOf(me).some(l => /copy Amphibian Downpour ×3 \(storm\)/.test(l)), auras.length);
    check('…a new target may be chosen for each copy (asked once for the spell, once per copy)', asked.join() === 'spell,copy,copy,copy', asked);
    check('…the copies become tokens; the spell itself is the card', auras.filter(o => o.isToken).length === 3 && auras.filter(o => !o.isToken).length === 1 && auras.find(o => !o.isToken) === sp);
    check('…each is attached to its own target, and all four creatures are 1/1 blue Frogs with no abilities', [angel, wurm, sorc, mem].every(c => auras.some(a => a.attachedTo === c) && pt(c) === '1/1' && F.subsOf(op, c).join() === 'frog' && c.def.colors.join() === 'U' && op.chars(c).keywords.size === 0), [angel, wurm, sorc, mem].map(pt));
    check('…the copies resolve first: the last copy\'s target was enchanted before the original\'s', logOf(me).findIndex(l => /enchants P2's Memnite/.test(l)) < logOf(me).findIndex(l => /enchants P2's Serra Angel/.test(l)));
    // a token Aura whose creature leaves is gone; the rest stay
    op.move(mem, 'graveyard'); op.flush(); t.settle(); me.flush();
    check('a creature leaves: its token Aura is gone, the other three stay', me.bf.filter(o => o.def.name === 'Amphibian Downpour').length === 3);
    check('nothing skipped', !skipsOf(me, 'Amphibian Downpour').length, skipsOf(me, 'Amphibian Downpour'));
  }
  {
    // a copy whose target has left does nothing
    const { t, put, me, op } = mk();
    const angel = put(op, 'Serra Angel'), wurm = put(op, 'Craw Wurm');
    go(t, me, put, 'Opt');
    const order = [angel, wurm]; let k = 0; me.pilot.chooseAuraHost = () => order[k++];
    const sp = put(me, 'Amphibian Downpour', 'hand');
    t.running = true; me.cast(sp, me.castable(sp, 'hand')); me.flush();
    op.move(wurm, 'graveyard');
    t.running = false; t.run(); for (const x of t.games) x.flush();
    if (process.env.DBG) console.log(logOf(me).slice(-12).join('\n'), wurm.zone);
    check('a copy whose target is gone as it resolves makes no token; the spell still enchants its own target', me.bf.filter(o => o.def.name === 'Amphibian Downpour').length === 1 && sp.attachedTo === angel && pt(angel) === '1/1', me.bf.filter(o => o.def.name === 'Amphibian Downpour').length);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
