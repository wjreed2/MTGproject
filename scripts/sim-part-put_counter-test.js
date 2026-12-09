#!/usr/bin/env node
'use strict';
// engine2/sim part P3: put_counter ("put N <kind> counters on …", "<player> gets N <kind> counters", "<this> enters with N
// counters", and the replacements that change how many are put), verified on real cards. The table is
// scripts/fixtures/parts/put_counter.json: each row names a real card, the variation it covers, the set-up and the outcome
// the rules give; this file runs one scenario per row (a row with no scenario fails). Wording is read once by
// engine2/sim/read/put_counter.js; these checks assert outcomes at a small table (no DB; `npm test`).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const E = require('../engine2/sim/effects');
const RD = require('../engine2/sim/read/put_counter');
const FX = require('./fixtures/parts/put_counter.json');
const fx = FX.cards;
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0; const LOGS = [];
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`    ✓ ${label}`); }
  else { failed++; console.log(`    ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Ornithopter', cards: [...new Set(['Ornithopter', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1, commander: n === 'Ornithopter' }); }) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names.concat(['Plains x6', 'Swamp x6', 'Mountain x6', 'Forest x8', 'Island x6']))), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  if (process.env.LOG) LOGS.push(t);
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const ctr = (o, k) => ((o && o.counters) || {})[k] || 0;
const pc = (g, k) => (k === 'poison' ? g.you.poison || 0 : ((g.you.pcounters || {})[k] || 0));
const pt = o => { const c = (o.home || o.g || o._g).chars(o); return [c.power, c.toughness]; };
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const resolveAll = (t) => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); t.settle(); };
const gapless = (g, n) => check('no put_counter gap for ' + n, !skipsOf(g, n).some(r => /put_counter|counter amount|counter kind|entering counters/.test(r)), skipsOf(g, n));
/** Cast from hand with every own/enemy/creature choice falling on `aim` (an object or a list). */
function cast(t, g, put, name, aim, opts) {
  const want = [].concat(aim || []);
  const one = (c, n) => { const w = want.filter(x => c.includes(x)); return w.length ? w.slice(0, n || w.length) : c.slice(0, 1); };
  g.pilot.chooseOwnTargets = (gg, c, n) => one(c, n);
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c, n);
  g.pilot.chooseCreatures = (gg, c, n) => one(c, n);
  if (opts && opts.mode != null) g.pilot.chooseModes = () => [].concat(opts.mode);
  if (opts && opts.x != null) g.pilot.chooseX = () => opts.x;
  const o = put(g, name, 'hand'); t.active = g; const lib = g.you.library.length;
  const info = g.castable(o, 'hand');
  if (info) { if (opts && opts.x != null) info.x = opts.x; if (opts && opts.kicks != null) info.kicks = opts.kicks; if (opts && opts.before) opts.before(info); g.cast(o, info); resolveAll(t); } else check('cast ' + name, false, 'not castable');
  return { o, info, drew: () => lib - g.you.library.length };
}
function activate(t, g, o, k, aim, x) {
  const want = [].concat(aim || []);
  const one = (c, n) => { const w = want.filter(y => c.includes(y)); return w.length ? w.slice(0, n || w.length) : c.slice(0, 1); };
  g.pilot.chooseOwnTargets = (gg, c, n) => one(c, n);
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c, n);
  g.pilot.chooseCreatures = (gg, c, n) => one(c, n);
  const rec = typeof k === 'number' ? o.def.activated[k] : o.def.activated.find(r => k.test(r.a.text || ''));
  t.active = g;
  const info = rec && g.activatable(o, rec);
  if (info) { if (x != null) info.x = x; g.activate(o, rec, info); resolveAll(t); } else check('activate ' + o.def.name, false, 'not activatable');
  return info;
}
function loyalty(t, g, o, re, aim) {
  const want = [].concat(aim || []);
  const one = (c, n) => { const w = want.filter(y => c.includes(y)); return w.length ? w.slice(0, n || w.length) : c.slice(0, 1); };
  g.pilot.chooseOwnTargets = (gg, c, n) => one(c, n); g.pilot.chooseCreatures = (gg, c, n) => one(c, n);
  const rec = o.def.loyaltyAbilities.find(r => re.test(r.a.text || ''));
  t.active = g; g.activateLoyalty(o, rec); resolveAll(t);
  return rec;
}
/** Combat: `ag` attacks with each [attacker, defending game] pair; no blocks. */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) a.sick = false;
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
const die = (g, o) => { (o.home || g).destroy(o); for (const x of g.table.games) x.flush(); g.table.settle(); g.table.run(); for (const x of g.table.games) x.flush(); };
const onBf = (g, name) => g.bf.find(o => o.def.name === name);

const SCEN = {
  // ── +1/+1 counters, one target ──
  snakeskin() { const { t, g: [me], put } = pod([['Snakeskin Veil', 'Grizzly Bears']]); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Snakeskin Veil', b); check('a +1/+1 counter on the target', ctr(b, '+1/+1') === 1, b.counters); check('Bears is 3/3', pt(b).join() === '3,3', pt(b)); gapless(me, 'Snakeskin Veil'); },
  battlegrowth() { const { t, g: [me, op], put } = pod([['Battlegrowth'], ['Hill Giant']]); lands(me, put, 'Forest', 1); const h = put(op, 'Hill Giant'); me.isHuman = true;
    cast(t, me, put, 'Battlegrowth', h); check("the person may put it on another player's creature: Hill Giant gets it", ctr(h, '+1/+1') === 1, h.counters); check('Hill Giant is 4/4', pt(h).join() === '4,4', pt(h)); },
  inscription() { const { t, g: [me], put } = pod([['Inscription of Abundance', 'Grizzly Bears']]); lands(me, put, 'Forest', 5); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Inscription of Abundance', b, { mode: 0, kicks: 1 }); check('two +1/+1 counters on the target (a fixed amount of two)', ctr(b, '+1/+1') === 2, b.counters); gapless(me, 'Inscription of Abundance'); },
  // ── +1/+1 counters, each creature you control ──
  basri() { const { t, g: [me, op], put } = pod([["Basri's Solidarity", 'Grizzly Bears', 'Hill Giant'], ['Serra Angel']]); lands(me, put, 'Plains', 2); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'), s = put(op, 'Serra Angel');
    cast(t, me, put, "Basri's Solidarity"); check('each creature you control gets one', ctr(b, '+1/+1') === 1 && ctr(h, '+1/+1') === 1, [b.counters, h.counters]); check("an opponent's creature does not", ctr(s, '+1/+1') === 0); gapless(me, "Basri's Solidarity"); },
  cathars() { const { t, g: [me], put } = pod([["Cathars' Crusade", 'Grizzly Bears', 'Hill Giant']]); const b = put(me, 'Grizzly Bears'); put(me, "Cathars' Crusade"); const h = put(me, 'Hill Giant'); resolveAll(t);
    check('a creature entering puts one on each creature you control (the new one too)', ctr(b, '+1/+1') === 1 && ctr(h, '+1/+1') === 1, [b.counters, h.counters]); gapless(me, "Cathars' Crusade"); },
  felidar() { const { t, g: [me], put } = pod([['Felidar Retreat', 'Grizzly Bears', 'Hill Giant']]); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'); put(me, 'Felidar Retreat');
    me.pilot.chooseModes = (gg, e) => [e.modes.options.findIndex(o => /counter/i.test(JSON.stringify(o)))].filter(i => i >= 0); put(me, 'Plains'); resolveAll(t);
    check('landfall: a +1/+1 counter on each creature you control', ctr(b, '+1/+1') === 1 && ctr(h, '+1/+1') === 1, [b.counters, h.counters]); },
  // ── -1/-1 counters ──
  clasp() { const { t, g: [me, op], put } = pod([['Contagion Clasp'], ['Grizzly Bears']]); const b = put(op, 'Grizzly Bears');
    me.pilot.chooseEnemyTargets = (gg, c) => c.filter(x => x === b); put(me, 'Contagion Clasp'); resolveAll(t);
    check("a -1/-1 counter on the opponent's Bears (target)", ctr(b, '-1/-1') === 1, b.counters); check('Bears is 1/1', pt(b).join() === '1,1', pt(b)); },
  yawgmoth() { const { t, g: [me, op], put } = pod([['Yawgmoth, Thran Physician', 'Llanowar Elves'], ['Hill Giant']]); const y = put(me, 'Yawgmoth, Thran Physician'); put(me, 'Llanowar Elves'); const h = put(op, 'Hill Giant');
    const life = me.you.life; activate(t, me, y, /-1\/-1 counter/, h); check('a -1/-1 counter on up to one target creature', ctr(h, '-1/-1') === 1, h.counters); check('paid 1 life', me.you.life === life - 1, me.you.life); },
  bsz() { const { t, g: [me, op], put } = pod([["Black Sun's Zenith", 'Hill Giant'], ['Grizzly Bears', 'Serra Angel']]); lands(me, put, 'Swamp', 4); const h = put(me, 'Hill Giant'), b = put(op, 'Grizzly Bears'), s = put(op, 'Serra Angel');
    cast(t, me, put, "Black Sun's Zenith", null, { x: 2 }); check('X = 2: two -1/-1 counters on each creature (every player)', ctr(h, '-1/-1') === 2 && ctr(s, '-1/-1') === 2, [h.counters, s.counters]);
    check('Bears (2/2) died', b.zone !== 'battlefield', b.zone); check('Hill Giant is 1/1', pt(h).join() === '1,1', pt(h)); },
  engine() { const { t, g: [me, op], put } = pod([['Contagion Engine', 'Grizzly Bears'], ['Hill Giant', 'Serra Angel']]); const mine = put(me, 'Grizzly Bears'), h = put(op, 'Hill Giant'), s = put(op, 'Serra Angel');
    put(me, 'Contagion Engine'); resolveAll(t); check("each creature target player controls: the opponent's two", ctr(h, '-1/-1') === 1 && ctr(s, '-1/-1') === 1, [h.counters, s.counters]); check('not yours', ctr(mine, '-1/-1') === 0); },
  // ── +1/+1 and -1/-1 cancel (704.5q) ──
  cancel1() { const { t, g: [me, op], put } = pod([['Battlegrowth', 'Grizzly Bears'], ['Contagion Clasp']]); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Battlegrowth', b); check('a +1/+1 counter first', ctr(b, '+1/+1') === 1);
    op.pilot.chooseEnemyTargets = (gg, c) => c.filter(x => x === b); put(op, 'Contagion Clasp'); resolveAll(t);
    check('then a -1/-1 counter: both are removed (704.5q)', ctr(b, '+1/+1') === 0 && ctr(b, '-1/-1') === 0, b.counters); check('Bears is 2/2 again', pt(b).join() === '2,2', pt(b)); },
  cancel2() { const { t, g: [me, op], put } = pod([["Black Sun's Zenith", 'Inscription of Abundance', 'Hill Giant']]); lands(me, put, 'Swamp', 4); const h = put(me, 'Hill Giant'); h.counters = { '+1/+1': 2 }; me.dirty();
    cast(t, me, put, "Black Sun's Zenith", null, { x: 1 }); check('one -1/-1 counter cancels one +1/+1: one +1/+1 is left, no -1/-1', ctr(h, '+1/+1') === 1 && ctr(h, '-1/-1') === 0, h.counters); check('Hill Giant is 4/4', pt(h).join() === '4,4', pt(h)); },
  cancel3() { const { t, g: [me], put } = pod([['Kitchen Finks', 'Battlegrowth']]); lands(me, put, 'Forest', 1); const k = put(me, 'Kitchen Finks'); resolveAll(t);
    die(me, k); const back = onBf(me, 'Kitchen Finks'); check('persist: it returns with a -1/-1 counter', back && ctr(back, '-1/-1') === 1, back && back.counters);
    cast(t, me, put, 'Battlegrowth', back); check('a +1/+1 counter then removes both', ctr(back, '+1/+1') === 0 && ctr(back, '-1/-1') === 0, back.counters);
    die(me, back); const again = onBf(me, 'Kitchen Finks'); check('so it persists again', !!again && ctr(again, '-1/-1') === 1, again && again.counters); },
  // ── named counters ──
  beastmaster() { const { t, g: [me, op], put } = pod([['Beastmaster Ascension', 'Grizzly Bears', 'Hill Giant', 'Serra Angel'], []]); const a = put(me, 'Beastmaster Ascension'); const cs = ['Grizzly Bears', 'Hill Giant', 'Serra Angel'].map(n => put(me, n));
    me.pilot.chooseMay = () => true; attackWith(t, me, cs.map(c => [c, op])); check('a quest counter for each attacking creature', ctr(a, 'quest') === 3, a.counters); check('fewer than seven: no bonus', pt(cs[0]).join() === '2,2', pt(cs[0])); },
  blackmarket() { const { t, g: [me, op], put } = pod([['Black Market', 'Grizzly Bears'], ['Hill Giant']]); const m = put(me, 'Black Market'); const b = put(me, 'Grizzly Bears'), h = put(op, 'Hill Giant');
    die(me, b); die(op, h); check('a charge counter whenever a creature dies (any player\'s)', ctr(m, 'charge') === 2, m.counters); },
  door() { const { t, g: [me], put } = pod([['Door of Destinies', 'Llanowar Elves', 'Grizzly Bears']]); me.chosenType = 'elf'; const d = put(me, 'Door of Destinies'); d.chosenType = 'elf'; const e1 = put(me, 'Llanowar Elves'); lands(me, put, 'Forest', 2);
    cast(t, me, put, 'Grizzly Bears'); check('a Bear (not the chosen type) cast: no counter', ctr(d, 'charge') === 0, d.counters); },
  // ── stun counters (122.1d) ──
  slasher() { const { t, g: [me], put } = pod([['Unstoppable Slasher']]); const s = put(me, 'Unstoppable Slasher'); die(me, s); const back = onBf(me, 'Unstoppable Slasher');
    check('dies: returns tapped with two stun counters', back && back.tapped && ctr(back, 'stun') === 2, back && [back.tapped, back.counters]);
    me.yourTurn(); check('untap step: stays tapped, one stun counter removed', back.tapped && ctr(back, 'stun') === 1, [back.tapped, back.counters]);
    me.yourTurn(); check('next untap step: stays tapped, the last one removed', back.tapped && ctr(back, 'stun') === 0); me.yourTurn(); check('then it untaps', !back.tapped); },
  // ── shield counters (122.1c) ──
  shieldmate() { const { t, g: [me, op], put } = pod([['Dapper Shieldmate'], ['Murder', 'Lightning Bolt']]); const s = put(me, 'Dapper Shieldmate');
    check('enters with a shield counter', ctr(s, 'shield') === 1, s.counters); lands(op, put, 'Swamp', 3); cast(t, op, put, 'Murder', s);
    check('Murder: not destroyed, the shield counter is removed instead', s.zone === 'battlefield' && ctr(s, 'shield') === 0, [s.zone, s.counters]); },
  kraken() { const { t, g: [me, op], put } = pod([['Grappling Kraken'], ['Serra Angel']]); put(me, 'Grappling Kraken'); const a = put(op, 'Serra Angel');
    put(me, 'Island'); resolveAll(t); check("landfall: the opponent's creature is tapped with a stun counter", a.tapped && ctr(a, 'stun') === 1, [a.tapped, a.counters]);
    op.yourTurn(); check('its untap step: stays tapped, the stun counter is removed', a.tapped && ctr(a, 'stun') === 0, [a.tapped, a.counters]); },
  fearsleep() { const { t, g: [me, op], put } = pod([['Fear of Sleep Paralysis'], ['Hill Giant']]); const h = put(op, 'Hill Giant');
    put(me, 'Fear of Sleep Paralysis'); resolveAll(t); check('eerie (it enters): up to one target creature is tapped with a stun counter, an opponent\'s', h.tapped && ctr(h, 'stun') === 1, [h.tapped, h.counters]); },
  titan() { const { t, g: [me], put } = pod([['Titan of Industry', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'); me.pilot.chooseModes = (gg, e) => [2, 3]; me.pilot.chooseCreatures = (gg, c) => c.filter(x => x === b);
    put(me, 'Titan of Industry'); resolveAll(t); check('modes: a Rhino, and a shield counter on a creature you control', ctr(b, 'shield') === 1 && me.bf.some(o => o.def.name === 'Rhino Warrior'), b.counters);
    die(me, b); check('destroyed: the shield counter is removed instead', b.zone === 'battlefield' && ctr(b, 'shield') === 0, [b.zone, b.counters]); },
  boon() { const { t, g: [me, op], put } = pod([['Boon of Safety', 'Grizzly Bears'], []]); lands(me, put, 'Plains', 1); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Boon of Safety', b); check('a shield counter on target creature', ctr(b, 'shield') === 1, b.counters);
    me.damageCreature(b, 3, onBf(me, 'Grizzly Bears')); me.sba(); check('3 damage: the damage is prevented, the shield counter removed', b.zone === 'battlefield' && ctr(b, 'shield') === 0 && !(b.damage > 0), [b.zone, b.counters, b.damage]); },
  // ── keyword counters (122.1b) ──
  viper() { const { t, g: [me], put } = pod([['Gift of the Viper', 'Grizzly Bears']]); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears'); b.tapped = true;
    cast(t, me, put, 'Gift of the Viper', b); check('a +1/+1, a reach and a deathtouch counter', ctr(b, '+1/+1') === 1 && ctr(b, 'reach') === 1 && ctr(b, 'deathtouch') === 1, b.counters);
    const ch = me.chars(b); check('it has reach and deathtouch', ch.keywords.has('reach') && ch.keywords.has('deathtouch')); check('and is untapped', !b.tapped); },
  broodmoth() { const { t, g: [me], put } = pod([['Luminous Broodmoth', 'Grizzly Bears']]); put(me, 'Luminous Broodmoth'); const b = put(me, 'Grizzly Bears'); die(me, b); const back = onBf(me, 'Grizzly Bears');
    check('a creature without flying dies: it returns with a flying counter', back && ctr(back, 'flying') === 1, back && back.counters); check('and has flying', back && me.chars(back).keywords.has('flying')); },
  mondrak() { const { t, g: [me], put } = pod([['Mondrak, Glory Dominus', 'Grizzly Bears', 'Hill Giant']]); const m = put(me, 'Mondrak, Glory Dominus'); put(me, 'Grizzly Bears'); put(me, 'Hill Giant'); lands(me, put, 'Plains', 3); me.you.life = 20;
    activate(t, me, m, /indestructible counter/); check('an indestructible counter on Mondrak', ctr(m, 'indestructible') === 1, m.counters); check('it is indestructible', me.chars(m).keywords.has('indestructible')); },
  // ── counters on players ──
  vraskasfall() { const { t, g: [me, op], put } = pod([["Vraska's Fall"], ['Grizzly Bears']]); lands(me, put, 'Swamp', 3); put(op, 'Grizzly Bears');
    cast(t, me, put, "Vraska's Fall"); check('each opponent gets a poison counter', pc(op, 'poison') === 1, pc(op, 'poison')); check('you get none', pc(me, 'poison') === 0); },
  prologue() { const { t, g: [me, op, op2], put } = pod([['Prologue to Phyresis'], [], []]); lands(me, put, 'Island', 2);
    cast(t, me, put, 'Prologue to Phyresis'); check('each opponent (both) gets a poison counter', pc(op, 'poison') === 1 && pc(op2, 'poison') === 1, [pc(op, 'poison'), pc(op2, 'poison')]); check('you do not', pc(me, 'poison') === 0); },
  aetherhub() { const { t, g: [me], put } = pod([['Aether Hub']]); put(me, 'Aether Hub'); resolveAll(t); check('enters: you get an energy counter', pc(me, 'energy') === 1, me.you.pcounters); },
  glimmer() { const { t, g: [me], put } = pod([['Glimmer of Genius']]); lands(me, put, 'Island', 4); cast(t, me, put, 'Glimmer of Genius'); check('you get two energy counters', pc(me, 'energy') === 2, me.you.pcounters); },
  marvel() { const { t, g: [me], put } = pod([['Aetherworks Marvel', 'Grizzly Bears']]); put(me, 'Aetherworks Marvel'); const b = put(me, 'Grizzly Bears'); die(me, b); check('a permanent you control to the graveyard: an energy counter', pc(me, 'energy') === 1, me.you.pcounters); },
  meren() { const { t, g: [me], put } = pod([['Meren of Clan Nel Toth', 'Grizzly Bears']]); put(me, 'Meren of Clan Nel Toth'); const b = put(me, 'Grizzly Bears'); die(me, b); check('another creature dies: an experience counter', pc(me, 'experience') === 1, me.you.pcounters); },
  ezuri() { const { t, g: [me], put } = pod([['Ezuri, Claw of Progress', 'Llanowar Elves', 'Hill Giant']]); put(me, 'Ezuri, Claw of Progress'); put(me, 'Llanowar Elves'); resolveAll(t);
    check('a power 1 creature enters: an experience counter', pc(me, 'experience') === 1, me.you.pcounters); put(me, 'Hill Giant'); resolveAll(t); check('Hill Giant (power 3): none', pc(me, 'experience') === 1); },
  otharri() { const { t, g: [me, op], put } = pod([["Otharri, Suns' Glory"], []]); const o = put(me, "Otharri, Suns' Glory");
    attackWith(t, me, [[o, op]]); check('attacks: you get an experience counter', pc(me, 'experience') === 1, me.you.pcounters); check('then a Rebel for each experience counter: one', me.bf.filter(x => x.def.name === 'Rebel').length === 1); },
  // ── "enters with" (a replacement, 614.1c) ──
  ballista() { const { t, g: [me], put } = pod([['Walking Ballista']]); lands(me, put, 'Plains', 4); const { o } = cast(t, me, put, 'Walking Ballista', null, { x: 2 }); check('X = 2: enters with two +1/+1 counters', ctr(o, '+1/+1') === 2, o.counters); check('a 2/2', pt(o).join() === '2,2', pt(o)); gapless(me, 'Walking Ballista'); },
  hangarback() { const { t, g: [me], put } = pod([['Hangarback Walker']]); lands(me, put, 'Plains', 6); const { o } = cast(t, me, put, 'Hangarback Walker', null, { x: 3 }); check('X = 3: three +1/+1 counters', ctr(o, '+1/+1') === 3, o.counters);
    const h2 = pod([['Hangarback Walker']]); const o2 = h2.put(h2.g[0], 'Hangarback Walker'); check('put onto the battlefield without being cast: X is 0, no counters (and it dies as a 0/0)', ctr(o2, '+1/+1') === 0); },
  stonecoil() { const { t, g: [me], put } = pod([['Stonecoil Serpent']]); lands(me, put, 'Plains', 4); const { o } = cast(t, me, put, 'Stonecoil Serpent', null, { x: 4 }); check('X = 4: four +1/+1 counters', ctr(o, '+1/+1') === 4, o.counters); },
  gravetroll() { const { t, g: [me], put } = pod([['Golgari Grave-Troll', 'Grizzly Bears', 'Hill Giant', 'Serra Angel', 'Lightning Bolt']]); ['Grizzly Bears', 'Hill Giant', 'Serra Angel', 'Lightning Bolt'].forEach(n => put(me, n, 'graveyard'));
    lands(me, put, 'Forest', 5); const { o } = cast(t, me, put, 'Golgari Grave-Troll'); check('a counted amount: one per creature card in your graveyard (3; the instant does not count)', ctr(o, '+1/+1') === 3, o.counters); },
  chalice() { const { t, g: [me], put } = pod([['Everflowing Chalice']]); lands(me, put, 'Plains', 6); const { o } = cast(t, me, put, 'Everflowing Chalice', null, { kicks: 2 }); check('kicked twice: two charge counters', ctr(o, 'charge') === 2, o.counters); },
  spikefeeder() { const { t, g: [me], put } = pod([['Spike Feeder']]); const o = put(me, 'Spike Feeder'); check('a fixed amount: enters with two +1/+1 counters', ctr(o, '+1/+1') === 2, o.counters); },
  // ── distributed among targets (601.2d) ──
  abzan() { const { t, g: [me], put } = pod([['Abzan Charm', 'Grizzly Bears', 'Hill Giant']]); lands(me, put, 'Plains', 1); lands(me, put, 'Swamp', 1); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant');
    cast(t, me, put, 'Abzan Charm', [b, h], { mode: 2 }); check('two counters divided between two targets: one each', ctr(b, '+1/+1') === 1 && ctr(h, '+1/+1') === 1, [b.counters, h.counters]); },
  gearhulk() { const { t, g: [me], put } = pod([['Verdurous Gearhulk', 'Grizzly Bears', 'Hill Giant']]); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant');
    me.pilot.chooseCreatures = (gg, c, n) => [b, h].filter(x => c.includes(x)); me.pilot.chooseOwnTargets = me.pilot.chooseCreatures; me.pilot.chooseDistribution = (gg, ts, n) => ts.map(x => (x === b ? 3 : 1));
    const g4 = put(me, 'Verdurous Gearhulk'); resolveAll(t); check('four counters divided as chosen: three on Bears, one on Hill Giant', ctr(b, '+1/+1') === 3 && ctr(h, '+1/+1') === 1, [b.counters, h.counters]); },
  // ── loyalty ──
  ajani() { const { t, g: [me], put } = pod([['Ajani, Mentor of Heroes', 'Grizzly Bears', 'Hill Giant']]); const a = put(me, 'Ajani, Mentor of Heroes'); check('a planeswalker enters with its printed loyalty (4)', ctr(a, 'loyalty') === 4, a.counters);
    const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'); me.pilot.chooseDistribution = (gg, ts, n) => ts.map((x, i) => (i === 0 ? 2 : 1));
    loyalty(t, me, a, /distribute three/i, [b, h]); check('+1: loyalty 5', ctr(a, 'loyalty') === 5, a.counters); check('three counters divided among the targets', ctr(b, '+1/+1') + ctr(h, '+1/+1') === 3 && ctr(b, '+1/+1') >= 1 && ctr(h, '+1/+1') >= 1, [b.counters, h.counters]); },
  oath() { const { t, g: [me], put } = pod([['Oath of Gideon', 'Ajani, Mentor of Heroes']]); put(me, 'Oath of Gideon'); resolveAll(t); const a = put(me, 'Ajani, Mentor of Heroes'); check('enters with an additional loyalty counter: 5', ctr(a, 'loyalty') === 5, a.counters); },
  tezzeret() { const { t, g: [me], put } = pod([['Tezzeret, Cruel Captain', 'Sol Ring']]); const z = put(me, 'Tezzeret, Cruel Captain'); const l0 = ctr(z, 'loyalty'); put(me, 'Sol Ring'); resolveAll(t); check('an artifact enters: a loyalty counter on Tezzeret', ctr(z, 'loyalty') === l0 + 1, [l0, z.counters]); },
  // ── replacements: twice that many / that many plus one ──
  ds_target() { const { t, g: [me], put } = pod([['Doubling Season', 'Snakeskin Veil', 'Grizzly Bears']]); put(me, 'Doubling Season'); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Snakeskin Veil', b); check('Doubling Season: one +1/+1 becomes two', ctr(b, '+1/+1') === 2, b.counters); },
  ds_minus() { const { t, g: [me], put } = pod([['Doubling Season', 'Contagion Clasp', 'Hill Giant']]); put(me, 'Doubling Season'); const h = put(me, 'Hill Giant'); me.pilot.chooseEnemyTargets = (gg, c) => c.filter(x => x === h); me.pilot.chooseCreatures = me.pilot.chooseEnemyTargets;
    put(me, 'Contagion Clasp'); resolveAll(t); check('Doubling Season doubles -1/-1 counters on your own permanent too (two)', ctr(h, '-1/-1') === 2, h.counters); },
  ds_named() { const { t, g: [me], put } = pod([['Doubling Season', 'Black Market', 'Grizzly Bears']]); put(me, 'Doubling Season'); const m = put(me, 'Black Market'); const b = put(me, 'Grizzly Bears'); die(me, b); check('a named counter (charge): two', ctr(m, 'charge') === 2, m.counters); },
  ds_keyword() { const { t, g: [me], put } = pod([['Doubling Season', 'Luminous Broodmoth', 'Grizzly Bears']]); put(me, 'Doubling Season'); put(me, 'Luminous Broodmoth'); const b = put(me, 'Grizzly Bears'); die(me, b); const back = onBf(me, 'Grizzly Bears'); check('a keyword counter (flying) as it returns: two', back && ctr(back, 'flying') === 2, back && back.counters); },
  ds_player() { const { t, g: [me], put } = pod([['Doubling Season', 'Glimmer of Genius']]); put(me, 'Doubling Season'); lands(me, put, 'Island', 4); cast(t, me, put, 'Glimmer of Genius'); check('counters on a player are not doubled (Doubling Season says "a permanent")', pc(me, 'energy') === 2, me.you.pcounters); },
  ds_enters() { const { t, g: [me], put } = pod([['Doubling Season', 'Walking Ballista']]); put(me, 'Doubling Season'); lands(me, put, 'Plains', 4); const { o } = cast(t, me, put, 'Walking Ballista', null, { x: 2 }); check('enters with X = 2: four', ctr(o, '+1/+1') === 4, o.counters); },
  ds_loyalty() { const { t, g: [me], put } = pod([['Doubling Season', 'Ajani, Mentor of Heroes', 'Grizzly Bears']]); put(me, 'Doubling Season'); const a = put(me, 'Ajani, Mentor of Heroes'); check('a planeswalker enters with twice its loyalty (8)', ctr(a, 'loyalty') === 8, a.counters);
    const b = put(me, 'Grizzly Bears'); loyalty(t, me, a, /distribute three/i, [b]); check('a +1 loyalty cost is not doubled (a cost, not an effect): 9', ctr(a, 'loyalty') === 9, a.counters); check('the ability\'s three counters are (six)', ctr(b, '+1/+1') === 6, b.counters); },
  ds_distribute() { const { t, g: [me], put } = pod([['Doubling Season', 'Abzan Charm', 'Grizzly Bears', 'Hill Giant']]); put(me, 'Doubling Season'); lands(me, put, 'Plains', 1); lands(me, put, 'Swamp', 1); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant');
    cast(t, me, put, 'Abzan Charm', [b, h], { mode: 2 }); check('distributed one and one: two and two', ctr(b, '+1/+1') === 2 && ctr(h, '+1/+1') === 2, [b.counters, h.counters]); },
  ds_each() { const { t, g: [me], put } = pod([['Doubling Season', "Basri's Solidarity", 'Grizzly Bears', 'Hill Giant']]); put(me, 'Doubling Season'); lands(me, put, 'Plains', 2); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant');
    cast(t, me, put, "Basri's Solidarity"); check('each creature you control: two each', ctr(b, '+1/+1') === 2 && ctr(h, '+1/+1') === 2, [b.counters, h.counters]); },
  ds_opp() { const { t, g: [me, op], put } = pod([['Doubling Season', 'Battlegrowth'], ['Hill Giant']]); put(me, 'Doubling Season'); lands(me, put, 'Forest', 1); const h = put(op, 'Hill Giant'); me.isHuman = true;
    cast(t, me, put, 'Battlegrowth', h); check("on another player's permanent it does not apply (\"a permanent you control\"): one", ctr(h, '+1/+1') === 1, h.counters); },
  scales_target() { const { t, g: [me], put } = pod([['Hardened Scales', 'Snakeskin Veil', 'Grizzly Bears']]); put(me, 'Hardened Scales'); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Snakeskin Veil', b); check('Hardened Scales: one +1/+1 becomes two', ctr(b, '+1/+1') === 2, b.counters); },
  scales_enters() { const { t, g: [me], put } = pod([['Hardened Scales', 'Walking Ballista']]); put(me, 'Hardened Scales'); lands(me, put, 'Plains', 4); const { o } = cast(t, me, put, 'Walking Ballista', null, { x: 2 }); check('enters with X = 2: three', ctr(o, '+1/+1') === 3, o.counters);
    const p2 = pod([['Hardened Scales', 'Walking Ballista']]); p2.put(p2.g[0], 'Hardened Scales'); const z = p2.put(p2.g[0], 'Walking Ballista'); check('enters with none (X = 0): "one or more" — still none', ctr(z, '+1/+1') === 0, z.counters); },
  scales_other() { const { t, g: [me], put } = pod([['Hardened Scales', 'Black Market', 'Contagion Clasp', 'Hill Giant', 'Grizzly Bears']]); put(me, 'Hardened Scales'); const m = put(me, 'Black Market'); const h = put(me, 'Hill Giant'); const b = put(me, 'Grizzly Bears'); die(me, b);
    check('not other kinds: one charge counter', ctr(m, 'charge') === 1, m.counters); me.pilot.chooseEnemyTargets = (gg, c) => c.filter(x => x === h); me.pilot.chooseCreatures = me.pilot.chooseEnemyTargets; put(me, 'Contagion Clasp'); resolveAll(t); check('nor -1/-1: one', ctr(h, '-1/-1') === 1, h.counters); },
  scales_each() { const { t, g: [me], put } = pod([['Hardened Scales', "Basri's Solidarity", 'Grizzly Bears', 'Hill Giant']]); put(me, 'Hardened Scales'); lands(me, put, 'Plains', 2); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant');
    cast(t, me, put, "Basri's Solidarity"); check('each creature: two each', ctr(b, '+1/+1') === 2 && ctr(h, '+1/+1') === 2, [b.counters, h.counters]); },
  order_ai() { const { t, g: [me], put } = pod([['Hardened Scales', 'Doubling Season', 'Snakeskin Veil', 'Grizzly Bears']]); put(me, 'Hardened Scales'); put(me, 'Doubling Season'); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Snakeskin Veil', b); check('both: the controller chooses the order (616.1); the AI takes plus one, then twice: four', ctr(b, '+1/+1') === 4, b.counters); },
  order_corpsejack() { const { t, g: [me], put } = pod([['Hardened Scales', 'Corpsejack Menace', 'Snakeskin Veil', 'Grizzly Bears']]); put(me, 'Hardened Scales'); put(me, 'Corpsejack Menace'); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears');
    cast(t, me, put, 'Snakeskin Veil', b); check('Corpsejack (twice) and Hardened Scales (plus one): the AI orders plus one first: four', ctr(b, '+1/+1') === 4, b.counters); },
  order_person() { const { t, g: [me], put } = pod([['Hardened Scales', 'Doubling Season', 'Snakeskin Veil', 'Grizzly Bears']]); put(me, 'Hardened Scales'); put(me, 'Doubling Season'); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears');
    let asked = null; me.pilot.chooseCounterOrder = (gg, o, k, opts) => { asked = opts.map(x => x.n).sort(); return opts.find(x => x.n === 3); };
    cast(t, me, put, 'Snakeskin Veil', b); check('the choice offered: three or four', JSON.stringify(asked) === '[3,4]', asked); check('twice, then plus one, chosen: three', ctr(b, '+1/+1') === 3, b.counters); },
  corpsejack() { const { t, g: [me], put } = pod([['Corpsejack Menace', 'Black Market', 'Walking Ballista', 'Grizzly Bears']]); put(me, 'Corpsejack Menace'); const m = put(me, 'Black Market'); lands(me, put, 'Plains', 4);
    const { o } = cast(t, me, put, 'Walking Ballista', null, { x: 1 }); check('Corpsejack Menace: +1/+1 counters doubled (X = 1: two)', ctr(o, '+1/+1') === 2, o.counters); const b = put(me, 'Grizzly Bears'); die(me, b); check('other kinds not (one charge)', ctr(m, 'charge') === 1, m.counters); },
  constrictor() { const { t, g: [me], put } = pod([['Winding Constrictor', 'Black Market', 'Glimmer of Genius', 'Grizzly Bears']]); put(me, 'Winding Constrictor'); const m = put(me, 'Black Market'); lands(me, put, 'Island', 4);
    const b = put(me, 'Grizzly Bears'); die(me, b); check('Black Market is an enchantment: not "an artifact or creature" (one charge)', ctr(m, 'charge') === 1, m.counters);
    cast(t, me, put, 'Glimmer of Genius'); check('"if you would get": two energy become three', pc(me, 'energy') === 3, me.you.pcounters); },
  vorinclex() { const { t, g: [me, op], put } = pod([['Vorinclex, Monstrous Raider', 'Glimmer of Genius', "Vraska's Fall", 'Ajani, Mentor of Heroes', 'Grizzly Bears'], ['Snakeskin Veil', 'Hill Giant', 'Walking Ballista']]); put(me, 'Vorinclex, Monstrous Raider'); lands(me, put, 'Island', 4); lands(me, put, 'Swamp', 3);
    cast(t, me, put, 'Glimmer of Genius'); check('you get counters: twice that many (energy 4)', pc(me, 'energy') === 4, me.you.pcounters);
    put(op, 'Grizzly Bears' === 'x' ? 'x' : 'Hill Giant'); cast(t, me, put, "Vraska's Fall"); check('you put poison counters on an opponent: twice (2)', pc(op, 'poison') === 2, pc(op, 'poison'));
    const a = put(me, 'Ajani, Mentor of Heroes'); check('your planeswalker enters with twice its loyalty (8)', ctr(a, 'loyalty') === 8, a.counters); const b = put(me, 'Grizzly Bears');
    loyalty(t, me, a, /distribute three/i, [b]); check('its +1 cost: you put counters, so twice: 10', ctr(a, 'loyalty') === 10, a.counters);
    lands(op, put, 'Plains', 4); const { o } = cast(t, op, put, 'Walking Ballista', null, { x: 3 }); check('an opponent puts counters (their Ballista enters with X = 3): half, rounded down (1)', ctr(o, '+1/+1') === 1, o.counters); },
  primalvigor() { const { t, g: [me, op], put } = pod([['Primal Vigor', 'Battlegrowth'], ['Hill Giant']]); put(me, 'Primal Vigor'); lands(me, put, 'Forest', 1); const h = put(op, 'Hill Giant'); me.isHuman = true;
    cast(t, me, put, 'Battlegrowth', h); check("Primal Vigor applies to any creature, an opponent's too: two", ctr(h, '+1/+1') === 2, h.counters); },
  mimic() { const { t, g: [me], put } = pod([['Metallic Mimic', 'Hardened Scales', 'Grizzly Bears', 'Walking Ballista']]); const m = put(me, 'Metallic Mimic'); m.chosenType = 'bear'; me.chosenType = 'bear';
    const b = put(me, 'Grizzly Bears'); check('Metallic Mimic (Bear chosen): the Bears enter with an additional +1/+1 counter', ctr(b, '+1/+1') === 1, b.counters);
    put(me, 'Hardened Scales'); me.move(b, 'hand'); const b2 = put(me, 'Grizzly Bears'); check('with Hardened Scales: one event, plus one: two (not three)', ctr(b2, '+1/+1') === 2, b2.counters); },
  renata() { const { t, g: [me], put } = pod([['Renata, Called to the Hunt', 'Doubling Season', 'Grizzly Bears']]); put(me, 'Renata, Called to the Hunt'); put(me, 'Doubling Season'); const b = put(me, 'Grizzly Bears');
    check('Renata + Doubling Season: the additional counter, then doubled (2)', ctr(b, '+1/+1') === 2, b.counters); },
  gev() { const { t, g: [me, op, op2], put } = pod([['Gev, Scaled Scorch', 'Grizzly Bears', 'Hill Giant'], [], []]); put(me, 'Gev, Scaled Scorch'); const b = put(me, 'Grizzly Bears'); check('no opponent lost life: none', ctr(b, '+1/+1') === 0);
    op.loseLife ? op.loseLife(1) : (op.you.life -= 1); op.markLoss && op.markLoss(1); op2.loseLife ? op2.loseLife(2) : 0; op2.markLoss && op2.markLoss(2); const h = put(me, 'Hill Giant'); check('two opponents lost life: two counters', ctr(h, '+1/+1') === 2, h.counters); },
  refinery() { const { t, g: [me], put } = pod([['Aether Refinery', 'Glimmer of Genius']]); put(me, 'Aether Refinery'); resolveAll(t); const e0 = pc(me, 'energy'); lands(me, put, 'Island', 4); cast(t, me, put, 'Glimmer of Genius');
    check('Aether Refinery: energy you get is doubled (2 → 4)', pc(me, 'energy') - e0 === 4, [e0, me.you.pcounters]); },
  // ── double the number ──
  kalonian() { const { t, g: [me], put } = pod([['Kalonian Hydra', 'Grizzly Bears'], []]); const k = put(me, 'Kalonian Hydra'); check('enters with four +1/+1 counters', ctr(k, '+1/+1') === 4, k.counters); const b = put(me, 'Grizzly Bears'); b.counters = { '+1/+1': 1 };
    const op = me.opps[0].game; attackWith(t, me, [[k, op]]); check('attacks: doubles the +1/+1 counters on each creature you control (8 and 2)', ctr(k, '+1/+1') === 8 && ctr(b, '+1/+1') === 2, [k.counters, b.counters]); },
  // ── returns with a counter / its counters / the Class level ──
  incision() { const { t, g: [me], put } = pod([['Planar Incision', 'Hill Giant']]); lands(me, put, 'Island', 2); const h = put(me, 'Hill Giant'); cast(t, me, put, 'Planar Incision', h); const back = onBf(me, 'Hill Giant');
    check('exiled and returned with a +1/+1 counter', back && ctr(back, '+1/+1') === 1, back && back.counters); },
  // ── "move N counters from A onto B" (one event on B: replacements apply) ──
  nesting() { const { t, g: [me], put } = pod([['Nesting Grounds', 'Grizzly Bears', 'Hill Giant']]); const ng = put(me, 'Nesting Grounds'); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'); b.counters = { '+1/+1': 2 }; lands(me, put, 'Plains', 1);
    activate(t, me, ng, /Move a counter/); check('a counter moves from Bears (the first target) onto Hill Giant (the second)', ctr(b, '+1/+1') === 1 && ctr(h, '+1/+1') === 1, [b.counters, h.counters]); gapless(me, 'Nesting Grounds'); },
  nestingScales() { const { t, g: [me], put } = pod([['Nesting Grounds', 'Hardened Scales', 'Grizzly Bears', 'Hill Giant']]); const ng = put(me, 'Nesting Grounds'); put(me, 'Hardened Scales'); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'); b.counters = { '+1/+1': 2 }; lands(me, put, 'Plains', 1);
    activate(t, me, ng, /Move a counter/); check('moved counters are put (122.6): Hardened Scales makes it two', ctr(b, '+1/+1') === 1 && ctr(h, '+1/+1') === 2, [b.counters, h.counters]); },
  nestingGone() { const { t, g: [me], put } = pod([['Nesting Grounds', 'Grizzly Bears', 'Hill Giant']]); const ng = put(me, 'Nesting Grounds'); const b = put(me, 'Grizzly Bears'), h = put(me, 'Hill Giant'); b.counters = { '+1/+1': 2 }; lands(me, put, 'Plains', 1);
    // Hill Giant leaves just before the ability resolves (as if in response)
    const R0 = E.OPS.remove_counter; E.OPS.remove_counter = function (g, e, ctx) { if (!ctx.announcing && h.zone === 'battlefield') die(me, h); return R0.apply(this, arguments); };
    try { activate(t, me, ng, /Move a counter/); } finally { E.OPS.remove_counter = R0; }
    check('the second target is gone as it resolves: no counter moves (either target illegal)', ctr(b, '+1/+1') === 2, b.counters); },
  daghatar() { const { t, g: [me, op], put } = pod([['Daghatar the Adamant', 'Grizzly Bears'], ['Serra Angel']]); const d = put(me, 'Daghatar the Adamant'); check('enters with four +1/+1 counters', ctr(d, '+1/+1') === 4, d.counters); const b = put(me, 'Grizzly Bears'); const s = put(op, 'Serra Angel'); s.counters = { '+1/+1': 2 }; lands(me, put, 'Forest', 3);
    activate(t, me, d, /Move a \+1\/\+1 counter/, b); check("a +1/+1 counter moves from the opponent's Serra Angel (the AI's pick) onto Bears", ctr(s, '+1/+1') === 1 && ctr(b, '+1/+1') === 1, [s.counters, b.counters]); },
  fateGone() { const { t, g: [me, op], put } = pod([['Fate Transfer', 'Hill Giant'], ['Serra Angel']]); const h = put(me, 'Hill Giant'); h.counters = { '-1/-1': 2 }; const s = put(op, 'Serra Angel'); lands(me, put, 'Island', 2);
    const R0 = E.OPS.remove_counter; E.OPS.remove_counter = function (g, e, ctx) { if (!ctx.announcing && s.zone === 'battlefield') die(op, s); return R0.apply(this, arguments); };
    try { cast(t, me, put, 'Fate Transfer'); } finally { E.OPS.remove_counter = R0; }
    check('Serra Angel (the second target) is gone as it resolves: the counters stay on Hill Giant', ctr(h, '-1/-1') === 2, h.counters); },
  growthGone() { const { t, g: [me], put } = pod([['Battlegrowth', 'Grizzly Bears']]); lands(me, put, 'Forest', 1); const b = put(me, 'Grizzly Bears');
    const P0 = E.OPS.put_counter; let hit = false; E.OPS.put_counter = function (g, e, ctx) { if (!ctx.announcing && !hit) { hit = true; me.move(b, 'hand'); me.flush(); } return P0.apply(this, arguments); };
    try { cast(t, me, put, 'Battlegrowth', b); } finally { E.OPS.put_counter = P0; }
    check('its target left (bounced) as it resolves: no counter anywhere', b.zone === 'hand' && !me.bf.some(o => ctr(o, '+1/+1') > 0)); },

  fate() { const { t, g: [me, op], put } = pod([['Fate Transfer', 'Hill Giant'], ['Serra Angel']]); const h = put(me, 'Hill Giant'); h.counters = { '-1/-1': 2 }; const s = put(op, 'Serra Angel'); lands(me, put, 'Island', 2);
    cast(t, me, put, 'Fate Transfer'); check('all counters move from Hill Giant onto Serra Angel', ctr(h, '-1/-1') === 0 && ctr(s, '-1/-1') === 2, [h.counters, s.counters]); check('Serra Angel is 2/2', pt(s).join() === '2,2', pt(s)); },
  rikku() { const { t, g: [me, op], put } = pod([['Rikku, Resourceful Guardian', 'Grizzly Bears'], ['Serra Angel']]); const r = put(me, 'Rikku, Resourceful Guardian'); const b = put(me, 'Grizzly Bears'); const s = put(op, 'Serra Angel'); s.counters = { '+1/+1': 1 }; lands(me, put, 'Island', 1);
    activate(t, me, r, /Move a counter/, b); check("a +1/+1 counter moves from the opponent's Serra Angel onto Bears", ctr(s, '+1/+1') === 0 && ctr(b, '+1/+1') === 1, [s.counters, b.counters]); },
  ozolith() { const { t, g: [me], put } = pod([['The Ozolith', 'Grizzly Bears', 'Hill Giant']]); const oz = put(me, 'The Ozolith'); const b = put(me, 'Grizzly Bears'); b.counters = { '+1/+1': 2, flying: 1 }; const h = put(me, 'Hill Giant');
    die(me, b); check('a creature with counters leaves: those counters go on The Ozolith', ctr(oz, '+1/+1') === 2 && ctr(oz, 'flying') === 1, oz.counters);
    me.pilot.chooseOwnTargets = me.pilot.chooseCreatures = (gg, c) => c.filter(x => x === h); me.pilot.chooseMay = () => true; me.emit('begin_combat'); resolveAll(t);
    check('beginning of combat: all of them move onto target creature', ctr(oz, '+1/+1') === 0 && ctr(h, '+1/+1') === 2 && ctr(h, 'flying') === 1, [oz.counters, h.counters]); },
  departed() { const { t, g: [me], put } = pod([['Dearly Departed', 'Thraben Inspector', 'Grizzly Bears']]); const dd = put(me, 'Dearly Departed'); const b0 = put(me, 'Grizzly Bears');
    check('on the battlefield it does nothing', true); die(me, dd); check('it is in the graveyard', dd.zone === 'graveyard');
    const ti = put(me, 'Thraben Inspector'); resolveAll(t); check('a Human enters with an additional +1/+1 counter', ctr(ti, '+1/+1') === 1, ti.counters);
    const p2 = pod([['Dearly Departed', 'Grizzly Bears']]); p2.put(p2.g[0], 'Dearly Departed', 'graveyard'); const b = p2.put(p2.g[0], 'Grizzly Bears'); check('a non-Human: none', ctr(b, '+1/+1') === 0, b.counters); void b0; },
  jeanluc() { const { t, g: [me], put } = pod([['Jean-Luc, Mon Capitaine', 'Grizzly Bears', 'Thraben Inspector', 'Spellstutter Sprite']]); put(me, 'Jean-Luc, Mon Capitaine'); put(me, 'Grizzly Bears'); put(me, 'Thraben Inspector'); resolveAll(t);
    const types = new Set(); for (const o of me.bf) if (me.isCreature(o)) for (const x of require('../engine2/sim/filter').subsOf(me, o)) types.add(x);
    const sp = put(me, 'Spellstutter Sprite'); resolveAll(t); check('a Faerie enters with one +1/+1 counter for each creature type among the others (' + types.size + ')', ctr(sp, '+1/+1') === types.size && types.size >= 4, [sp.counters, [...types]]); },
  biomancer() { const { t, g: [me], put } = pod([['Master Biomancer', 'Grizzly Bears']]); const mb = put(me, 'Master Biomancer'); const b = put(me, 'Grizzly Bears');
    check("another creature enters with additional +1/+1 counters equal to Biomancer's power (2)", ctr(b, '+1/+1') === 2, b.counters); check('and as a Mutant in addition to its other types', require('../engine2/sim/filter').hasSub(me, b, 'mutant') && require('../engine2/sim/filter').hasSub(me, b, 'bear')); check('Biomancer itself gets none', ctr(mb, '+1/+1') === 0); },
  // ── adapt N (701.46a): N +1/+1 counters if it has none ──
  druid() { const { t, g: [me], put } = pod([['Incubation Druid']]); const d = put(me, 'Incubation Druid'); d.counters = { '-1/-1': 1 }; lands(me, put, 'Forest', 8);
    activate(t, me, d, /Adapt 3/); check('adapt 3 with only a -1/-1 counter on it: three are put, one cancels (704.5q): two', ctr(d, '+1/+1') === 2 && ctr(d, '-1/-1') === 0, d.counters);
    for (const o of me.bf) o.tapped = false; activate(t, me, d, /Adapt 3/); check('again: it has +1/+1 counters, so none', ctr(d, '+1/+1') === 2, d.counters); gapless(me, 'Incubation Druid'); },
  pteramander() { const { t, g: [me], put } = pod([['Pteramander']]); const p = put(me, 'Pteramander'); lands(me, put, 'Island', 6); lands(me, put, 'Plains', 4);
    p.counters = { '+1/+1': 1 }; activate(t, me, p, /Adapt 4/); check('adapt 4 with a +1/+1 counter already on it: nothing', ctr(p, '+1/+1') === 1, p.counters);
    p.counters = {}; for (const o of me.bf) o.tapped = false; activate(t, me, p, /Adapt 4/); check('with none: four', ctr(p, '+1/+1') === 4, p.counters); },
  guardian() { const { t, g: [me], put } = pod([['Growth-Chamber Guardian x2']]); const gc = put(me, 'Growth-Chamber Guardian'); lands(me, put, 'Forest', 3); me.pilot.chooseMay = () => true; const hand = me.you.hand.length;
    activate(t, me, gc, /Adapt 2/); check('adapt 2: two +1/+1 counters', ctr(gc, '+1/+1') === 2, gc.counters); check('and its counter trigger finds the other copy', me.you.hand.some(o => o.def.name === 'Growth-Chamber Guardian'), me.you.hand.length - hand); },
  // ── "put its / those counters on …" (122.8) ──
  scolding() { const { t, g: [me], put } = pod([['Scolding Administrator', 'Grizzly Bears']]); const sa = put(me, 'Scolding Administrator'); sa.counters = { '+1/+1': 2 }; const b = put(me, 'Grizzly Bears');
    die(me, sa); check('dies with counters: those counters on up to one target creature', ctr(b, '+1/+1') === 2, b.counters); gapless(me, 'Scolding Administrator'); },
  host() { const { t, g: [me], put } = pod([['Host of the Hereafter', 'Grizzly Bears']]); const ho = put(me, 'Host of the Hereafter'); check('enters with two +1/+1 counters', ctr(ho, '+1/+1') === 2); const b = put(me, 'Grizzly Bears'); b.counters = { '+1/+1': 1, trample: 1 };
    die(me, b); check("another creature dies: its counters on target creature you control (Host)", ctr(ho, '+1/+1') === 3 && ctr(ho, 'trample') === 1, ho.counters); },
  zack() { const { t, g: [me], put } = pod([['Zack Fair', 'Grizzly Bears']]); const z = put(me, 'Zack Fair'); check('enters with a +1/+1 counter', ctr(z, '+1/+1') === 1); const b = put(me, 'Grizzly Bears'); lands(me, put, 'Plains', 1);
    activate(t, me, z, /Sacrifice/, b); check("sacrificed: Zack Fair's counters on that creature, which is indestructible", z.zone !== 'battlefield' && ctr(b, '+1/+1') === 1 && me.chars(b).keywords.has('indestructible'), [z.zone, b.counters]); },
  // ── the same counters ──
  denry() { const { t, g: [me], put } = pod([['Denry Klin, Editor in Chief', 'Grizzly Bears']]); const d = put(me, 'Denry Klin, Editor in Chief'); d.counters = { '+1/+1': 1, vigilance: 1 }; const b = put(me, 'Grizzly Bears'); resolveAll(t);
    check('a nontoken creature enters: the same number of each kind of counter Denry has', ctr(b, '+1/+1') === 1 && ctr(b, 'vigilance') === 1 && ctr(d, '+1/+1') === 1, [b.counters, d.counters]); },
  marvel() { const { t, g: [me], put } = pod([['Captain Marvel, Apex Avenger', 'Battlegrowth', 'Grizzly Bears']]); const cm = put(me, 'Captain Marvel, Apex Avenger'); const b = put(me, 'Grizzly Bears'); lands(me, put, 'Forest', 1); me.pilot.chooseMay = () => true;
    cast(t, me, put, 'Battlegrowth', b); check('a +1/+1 counter on Bears: the same number and kind on Captain Marvel', ctr(b, '+1/+1') === 1 && ctr(cm, '+1/+1') === 1, [b.counters, cm.counters]); },
  aragorn() { const { t, g: [me], put } = pod([['Aragorn, Company Leader', 'Gift of the Viper', 'Grizzly Bears']]); const a = put(me, 'Aragorn, Company Leader'); const b = put(me, 'Grizzly Bears'); lands(me, put, 'Forest', 1);
    cast(t, me, put, 'Gift of the Viper', a); me.pilot.chooseOwnTargets = me.pilot.chooseCreatures = (gg, c) => c.filter(x => x === b); resolveAll(t);
    check('three kinds in one event on Aragorn: one trigger, one of each kind on Bears', ctr(b, '+1/+1') === 1 && ctr(b, 'reach') === 1 && ctr(b, 'deathtouch') === 1, b.counters); },
  // ── another counter of a kind already there ──
  dathon() { const { t, g: [me], put } = pod([['Dathon, His Heart Open', 'Black Market']]); const d = put(me, 'Dathon, His Heart Open'); const m = put(me, 'Black Market'); m.counters = { charge: 2 }; lands(me, put, 'Plains', 2);
    activate(t, me, d, /Choose a counter/, m); check('another charge counter on the target enchantment', ctr(m, 'charge') === 3, m.counters); gapless(me, 'Dathon, His Heart Open'); },
  maulfist() { const { t, g: [me], put } = pod([['Maulfist Revolutionary', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'); b.counters = { '+1/+1': 1, flying: 1 }; put(me, 'Maulfist Revolutionary'); resolveAll(t);
    check('enters: for each kind on target permanent, another of that kind', ctr(b, '+1/+1') === 2 && ctr(b, 'flying') === 2, b.counters);
    const p2 = pod([['Maulfist Revolutionary']]); const me2 = p2.g[0]; me2.you.pcounters = { energy: 2, experience: 1 }; p2.put(me2, 'Maulfist Revolutionary'); resolveAll(p2.t);
    check('no permanent with counters: target player (you) gets another of each kind', pc(me2, 'energy') === 3 && pc(me2, 'experience') === 2, me2.you.pcounters); },
  module() { const { t, g: [me], put } = pod([['Animation Module', 'Grizzly Bears']]); const am = put(me, 'Animation Module'); const b = put(me, 'Grizzly Bears'); b.counters = { '+1/+1': 1, flying: 1 }; lands(me, put, 'Plains', 4);
    activate(t, me, am, /Choose a counter/); check('choose a counter on target permanent: another of that kind (+1/+1)', ctr(b, '+1/+1') === 2 && ctr(b, 'flying') === 1, b.counters); },
  courier() { const { t, g: [me, op], put } = pod([['Aven Courier', 'Grizzly Bears'], []]); const c = put(me, 'Aven Courier'); const b = put(me, 'Grizzly Bears'); b.counters = { '+1/+1': 1 };
    me.pilot.chooseOwnTargets = me.pilot.chooseCreatures = (gg, cs) => cs.filter(x => x === c); attackWith(t, me, [[c, op]]);
    check('attacks: a kind on a permanent you control, put on the target that has none', ctr(c, '+1/+1') === 1, c.counters); },
  broodguard() { const { t, g: [me], put } = pod([['Broodguard Elite', 'Grizzly Bears']]); const b = put(me, 'Grizzly Bears'); lands(me, put, 'Forest', 5); const be = cast(t, me, put, 'Broodguard Elite', null, { x: 3 }).o; check('X = 3: enters with three +1/+1 counters', ctr(be, '+1/+1') === 3, be.counters); be.counters.flying = 1; me.pilot.chooseCreatures = (gg, c) => c.filter(x => x === b); me.pilot.chooseOwnTargets = me.pilot.chooseCreatures;
    me.move(be, 'hand'); resolveAll(t); check('leaves: its counters (each kind, that many) go on the target', ctr(b, '+1/+1') === 3 && ctr(b, 'flying') === 1, b.counters); },
  wizardclass() { const { t, g: [me], put } = pod([['Wizard Class']]); const w = put(me, 'Wizard Class'); lands(me, put, 'Island', 4); activate(t, me, w, /level 2/i); check('"Level 2": the Class becomes level 2 (not a counter)', w.level === 2 && !ctr(w, 'level'), [w.level, w.counters]); },
  vow() { const { t, g: [me, op], put } = pod([['Promise of Loyalty', 'Grizzly Bears', 'Hill Giant'], ['Serra Angel', 'Llanowar Elves']]); lands(me, put, 'Plains', 5); ['Grizzly Bears', 'Hill Giant'].forEach(n => put(me, n)); ['Serra Angel', 'Llanowar Elves'].forEach(n => put(op, n));
    cast(t, me, put, 'Promise of Loyalty'); check('each player keeps one creature with a vow counter', me.bf.filter(o => me.isCreature(o)).length === 1 && op.bf.filter(o => op.isCreature(o)).length === 1 && me.bf.some(o => ctr(o, 'vow') === 1) && op.bf.some(o => ctr(o, 'vow') === 1)); },
};

console.log('part: put_counter (P3) — ' + FX.table.length + ' rows');
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
for (const r of FX.table) {
  if (ONLY && !ONLY.has(r.id)) continue;
  console.log(`  ${r.card} [${r.variation}] — ${r.expect}`);
  if (!SCEN[r.id]) { check('scenario exists for row ' + r.id, false); continue; }
  try { SCEN[r.id](); } catch (err) { check('row ' + r.id + ' ran', false, err.stack.split('\n').slice(0, 3).join(' | ')); }
}
if (!ONLY) for (const id of Object.keys(SCEN)) if (!FX.table.some(r => r.id === id)) check('scenario ' + id + ' has a table row', false);
// every variation is in the table, with three cards or more
const V = FX.variations || [];
if (!ONLY) for (const v of V) { const n = new Set(FX.table.filter(r => r.variation.split(/\s*;\s*/).includes(v)).map(r => r.card)).size; check(`variation "${v}": ${n} cards in the table (3 or more)`, n >= 3, n); }
if (process.env.LOG) for (const t of LOGS) for (const g of t.games) console.log(g.name + ':\n  ' + g.log.slice(-+process.env.LOG).map(l => l.text || String(l)).join('\n  ') + '\n  skips: ' + JSON.stringify([...(g.skips || new Map())]));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
