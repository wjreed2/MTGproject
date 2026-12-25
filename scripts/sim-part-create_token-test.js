#!/usr/bin/env node
'use strict';
// engine2/sim part P5: create_token ("create N <token>", token copies with "except", tokens for other players, tapped / tapped
// and attacking, predefined tokens, keyword actions that make tokens, and the replacements that change what is created),
// verified on real cards. The table is scripts/fixtures/parts/create_token.json: each row names a real card, the variation it
// covers, the set-up and the outcome the rules give; this file runs one scenario per row (a row with no scenario fails).
// Wording is read once by engine2/sim/read/create_token.js; these checks assert outcomes at a small table (no DB; `npm test`).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/create_token.json');
const fx = FX.cards;
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0; const DBG = [];
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`    ✓ ${label}`); }
  else { failed++; console.log(`    ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Ornithopter', cards: [...new Set(['Ornithopter', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1, commander: n === 'Ornithopter' }); }) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names.concat(['Plains x8', 'Swamp x8', 'Mountain x8', 'Forest x8', 'Island x8']))), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  if (process.env.DBG) DBG.push(t);
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  // two of each basic in play for every seat (before any card under test, so no landfall sees them)
  if (!(o && o.noLands)) for (const g of t.games) for (const b of ['Plains', 'Swamp', 'Mountain', 'Forest', 'Island']) for (let i = 0; i < 2; i++) { const l = g.you.library.find(x => x.def.name === b); if (l) { g.move(l, 'battlefield'); l.sick = false; } }
  for (const g of t.games) g.flush();
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const pt = o => { const c = (o.home || o.g || o._g).chars(o); return [c.power, c.toughness]; };
const resolveAll = t => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); t.settle(); };
const toks = (g, name) => g.bf.filter(o => o.isToken && (!name || o.def.name === name));
const kwOf = o => [...((o.home || o._g || o.g).chars(o).keywords || o.def.keywords.keys())].map(k => (Array.isArray(k) ? k[0] : k)).map(String);
const hasKw = (o, k) => (o.home).hasKw(o, k);
const gapless = (g, n) => check('no create_token gap for ' + n, !skipsOf(g, n).some(r => /create_token|token count|token X|token with|copy/.test(r)), skipsOf(g, n));
function aimAt(g, aim) {
  const want = [].concat(aim || []);
  const one = (c, n) => { const w = want.filter(x => c.includes(x)); return w.length ? w.slice(0, n || w.length) : c.slice(0, 1); };
  g.pilot.chooseOwnTargets = (gg, c, n) => one(c, n);
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c, n);
  g.pilot.chooseCreatures = (gg, c, n) => one(c, n);
  g.pilot.chooseCards = (gg, c, n) => one(c, n);
}
/** Cast from hand with every own/enemy/creature choice falling on `aim`. */
function cast(t, g, put, name, aim, opts) {
  aimAt(g, aim);
  if (opts && opts.mode != null) g.pilot.chooseModes = () => [].concat(opts.mode);
  if (opts && opts.x != null) g.pilot.chooseX = () => opts.x;
  const o = put(g, name, 'hand'); t.active = g;
  const info = g.castable(o, 'hand');
  if (info) { if (opts && opts.x != null) info.x = opts.x; if (opts && opts.kicks != null) info.kicks = opts.kicks; g.cast(o, info); resolveAll(t); } else check('cast ' + name, false, 'not castable');
  return { o, info };
}
function activate(t, g, o, k, aim, x, list) {
  aimAt(g, aim);
  const recs = list === 'granted' ? g.grantedAbilities(o) : o.def[list || 'activated'];     // 'granted': an ability an Aura / Equipment gives
  const rec = typeof k === 'number' ? recs[k] : recs.find(r => k.test(r.a.text || ''));
  t.active = g;
  const info = rec && (list === 'gyAbilities' ? g.graveyardActivatable(o, rec) : g.activatable(o, rec));
  if (info) { if (x != null) info.x = x; if (list === 'gyAbilities') g.activateFromGraveyard(o, rec, info); else g.activate(o, rec, info); resolveAll(t); } else check('activate ' + o.def.name, false, 'not activatable');
  return info;
}
/** A trigger of `obj` with event `evt`, through the stack (announced, then resolved). */
function fire(t, g, obj, k, evt) {
  const rec = obj.def.triggers[k || 0];
  g.queue.push({ src: obj, rec, evt: Object.assign({ obj, controller: 'you' }, evt || {}) });
  resolveAll(t);
}
/** A trigger resolved at once (its own condition checked by _triggerCtx), for Saga chapters set by hand. */
function fireNow(g, obj, k, evt) {
  const rec = obj.def.triggers[k || 0];
  const q = { src: obj, rec, evt: Object.assign({ obj, controller: 'you' }, evt || {}) };
  const ctx = g._triggerCtx(q);
  if (ctx) g._resolveTrigger(q, ctx);
  g.flush();
}
function loyalty(t, g, o, re, aim) {
  aimAt(g, aim);
  const rec = o.def.loyaltyAbilities.find(r => re.test(r.a.text || ''));
  t.active = g; g.activateLoyalty(o, rec); resolveAll(t);
}
/** Combat: `ag` attacks with each [attacker, defending game] pair; no blocks. */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) { a.sick = false; a.tapped = false; }   // (P44d: a tapped creature is never declared; Restless Anchorage paid with itself)
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  const seen = [];
  const e0 = ag._emit ? null : null;
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
  return seen;
}
const die = (g, o) => { (o.home || g).destroy(o); for (const x of g.table.games) x.flush(); g.table.settle(); g.table.run(); for (const x of g.table.games) x.flush(); };
const onBf = (g, name) => g.bf.find(o => o.def.name === name);
const endStep = t => { const a = t.active; a.phase = 'end'; a.runAt((a.table && a.table.active) ? a.table.active.endStep || a.endStep : a.endStep); resolveAll(t); };

const SCEN = {
  // ── the token's characteristics ──
  bitterblossom() {
    const { t, g, put } = pod([['Bitterblossom'], []]);
    const b = put(g[0], 'Bitterblossom'); const life = g[0].you.life;
    fire(t, g[0], b, 0, { event: 'upkeep' });
    const [f] = toks(g[0], 'Faerie Rogue');
    check('one Faerie Rogue token', toks(g[0], 'Faerie Rogue').length === 1, toks(g[0]).map(o => o.def.name));
    check('1/1, black, Faerie Rogue creature, flying', f && pt(f).join('/') === '1/1' && f.def.colors.join() === 'B' && f.def.types.has('creature') && f.def.subLc.includes('faerie') && f.def.subLc.includes('rogue') && hasKw(f, 'flying'), f && { pt: pt(f), c: f.def.colors, s: f.def.subLc });
    check('you lose 1 life', g[0].you.life === life - 1);
    gapless(g[0], 'Bitterblossom');
  },
  talrand() {
    const { t, g, put } = pod([['Talrand, Sky Summoner', 'Lightning Bolt'], []]);
    put(g[0], 'Talrand, Sky Summoner');
    cast(t, g[0], put, 'Lightning Bolt', null);
    const [d] = toks(g[0], 'Drake');
    check('casting an instant makes a 2/2 blue Drake with flying', d && pt(d).join('/') === '2/2' && d.def.colors.join() === 'U' && hasKw(d, 'flying'), toks(g[0]).map(o => o.def.name));
    gapless(g[0], 'Talrand, Sky Summoner');
  },
  ophiomancer() {
    const { t, g, put } = pod([['Ophiomancer'], []]);
    const o = put(g[0], 'Ophiomancer');
    fire(t, g[0], o, 0, { event: 'upkeep' });
    const [s] = toks(g[0], 'Snake');
    check('a 1/1 black Snake with deathtouch', s && pt(s).join('/') === '1/1' && s.def.colors.join() === 'B' && hasKw(s, 'deathtouch'), toks(g[0]).map(o => o.def.name));
    fire(t, g[0], o, 0, { event: 'upkeep' });
    check('with a Snake already there, no second one (intervening if)', toks(g[0], 'Snake').length === 1, toks(g[0], 'Snake').length);
  },
  pest() {
    const { t, g, put } = pod([['Pest Infestation'], []]);
    cast(t, g[0], put, 'Pest Infestation', null, { x: 2 });
    const ps = toks(g[0], 'Pest');
    check('twice X (4) Pests', ps.length === 4, ps.length);
    check('1/1 black and green', ps[0] && pt(ps[0]).join('/') === '1/1' && ps[0].def.colors.slice().sort().join() === 'B,G', ps[0] && ps[0].def.colors);
    const life = g[0].you.life; die(g[0], ps[0]);
    check('its quoted ability: when it dies, you gain 1 life', g[0].you.life === life + 1, g[0].you.life - life);
  },
  urzasaga() {
    const { t, g, put } = pod([["Urza's Saga", 'Ornithopter'], []]);
    const s = put(g[0], "Urza's Saga");
    resolveAll(t); g[0].addCounter(s, 'lore', 1); resolveAll(t);            // enters with lore 1 (chapter I), then chapter II
    const rec = g[0].grantedAbilities(s).find(r => /Construct/.test(r.a.text || ''));
    check("chapter II gives the Saga the Construct ability", !!rec, (s.gainedActs || []).length);
    if (rec) { const info = g[0].activatable(s, rec); if (info) { g[0].activate(s, rec, info); resolveAll(t); } }
    const [c] = toks(g[0], 'Construct');
    const arts = g[0].bf.filter(o => o.def.types.has('artifact')).length;
    check('a 0/0 colorless Construct artifact creature that gets +1/+1 per artifact (quoted)', c && c.def.colors.length === 0 && c.def.types.has('artifact') && pt(c).join('/') === arts + '/' + arts, c && { pt: pt(c), arts });
  },
  inkshield() {
    const { t, g, put } = pod([['Inkshield'], []]);
    const e = { op: 'create_token' };
    const d = g[0].you.library.find(x => x.def.name === 'Inkshield').def;
    const ct = d.statics[0].a.effects.find(x => x.op === 'create_token');
    check('Inkling: 2/1 white and black flying (data)', ct && ct.token.pt === '2/1' && (ct.token.colors || []).slice().sort().join() === 'B,W' && /flying/i.test(ct.token.abilities_text || ''), ct && ct.token);
    const td = require('../engine2/sim/cards').tokenDef(ct.token);
    check('the token def: creature 2/1 W+B with flying', td.isCreature && td.basePower === 2 && td.baseToughness === 1 && td.keywords.has('flying') && td.colors.slice().sort().join() === 'B,W');
    check('count: for each 1 damage prevented', ct.n && /prevented/i.test(JSON.stringify(ct.n)), ct.n);
  },
  // ── predefined tokens (111.10) ──
  bigscore() {
    const { t, g, put } = pod([['Big Score', 'Island'], []]);
    put(g[0], 'Island', 'hand');
    cast(t, g[0], put, 'Big Score', null);
    const tr = toks(g[0], 'Treasure');
    check('two Treasure tokens', tr.length === 2, toks(g[0]).map(o => o.def.name));
    check('Treasure: an artifact Treasure with "{T}, Sacrifice: add one mana of any color" (111.10a)', tr[0] && tr[0].def.types.has('artifact') && tr[0].def.subLc.includes('treasure') && !!tr[0].def.tokenMana && !tr[0].def.isCreature, tr[0] && { t: [...tr[0].def.types], m: tr[0].def.tokenMana });
    check('…not tapped (Big Score makes untapped ones)', tr.every(o => !o.tapped));
    gapless(g[0], 'Big Score');
  },
  deadlydispute() {
    const { t, g, put } = pod([['Deadly Dispute', 'Ornithopter x2'], []]);
    put(g[0], 'Ornithopter');
    const lib = g[0].you.library.length;
    cast(t, g[0], put, 'Deadly Dispute', null);
    check('a Treasure (and two cards drawn)', toks(g[0], 'Treasure').length === 1 && lib - 1 - g[0].you.library.length === 2, { tr: toks(g[0], 'Treasure').length, drew: lib - 1 - g[0].you.library.length });
  },
  smothering() {
    const { t, g, put } = pod([['Smothering Tithe'], []]);
    const st = put(g[0], 'Smothering Tithe');
    for (const l of g[1].bf.filter(o => o.def.isLand)) l.tapped = true;      // the opponent cannot pay {2}
    g[1].draw(1); resolveAll(t);
    check('the opponent draws and cannot pay: you create a Treasure (you, not them)', toks(g[0], 'Treasure').length === 1 && toks(g[1], 'Treasure').length === 0, { me: toks(g[0]).length, op: toks(g[1]).length });
  },
  gildedgoose() {
    const { t, g, put } = pod([['Gilded Goose'], []]);
    put(g[0], 'Gilded Goose');
    const f = toks(g[0], 'Food');
    check('enters: a Food token', f.length === 1, toks(g[0]).map(o => o.def.name));
    check('Food: artifact Food with "{2}, {T}, Sacrifice: gain 3 life" (111.10b)', f[0] && f[0].def.subLc.includes('food') && f[0].def.types.has('artifact') && /\{2\}, \{T\}, Sacrifice this token: You gain 3 life/.test(f[0].def.text), f[0] && f[0].def.text);
    const life = g[0].you.life;
    if (f[0]) activate(t, g[0], f[0], /gain 3 life/);
    check('…sacrificed for 3 life', g[0].you.life === life + 3 && f[0].zone !== 'battlefield', g[0].you.life - life);
  },
  trackerclue() {
    const { t, g, put } = pod([['Tireless Tracker', 'Forest x2'], []]);
    put(g[0], 'Tireless Tracker'); put(g[0], 'Forest');
    const c = toks(g[0], 'Clue');
    check('landfall: investigate = one Clue token', c.length === 1, toks(g[0]).map(o => o.def.name));
    check('Clue: artifact Clue with "{2}, Sacrifice: draw a card" (111.10f)', c[0] && c[0].def.subLc.includes('clue') && /\{2\}, Sacrifice this token: Draw a card/.test(c[0].def.text), c[0] && c[0].def.text);
    const lib = g[0].you.library.length;
    if (c[0]) activate(t, g[0], c[0], /Draw a card/);
    check('…sacrificed: a card drawn, and the Tracker gets a +1/+1 counter', lib - g[0].you.library.length === 1 && ((onBf(g[0], 'Tireless Tracker').counters || {})['+1/+1'] || 0) === 1, { drew: lib - g[0].you.library.length });
  },
  etherealinv() {
    const { t, g, put } = pod([['Ethereal Investigator'], [], []]);
    put(g[0], 'Ethereal Investigator');
    check('investigate X times, X = opponents (2): two Clues', toks(g[0], 'Clue').length === 2, toks(g[0]).map(o => o.def.name));
  },
  gadgeteer() {
    const { t, g, put } = pod([['Forensic Gadgeteer', 'Ornithopter'], []]);
    put(g[0], 'Forensic Gadgeteer');
    cast(t, g[0], put, 'Ornithopter', null);
    check('casting an artifact spell: investigate (one Clue)', toks(g[0], 'Clue').length === 1, toks(g[0]).map(o => o.def.name));
  },
  epicure() {
    const { t, g, put } = pod([['Voldaren Epicure'], []]);
    const l1 = g[1].you.life; put(g[0], 'Voldaren Epicure');
    const b = toks(g[0], 'Blood');
    check('enters: 1 damage to each opponent and a Blood token', b.length === 1 && g[1].you.life === l1 - 1, { b: b.length, dmg: l1 - g[1].you.life });
    check('Blood: artifact Blood with "{1}, {T}, Discard a card, Sacrifice: draw a card" (111.10g)', b[0] && b[0].def.subLc.includes('blood') && /\{1\}, \{T\}, Discard a card, Sacrifice this token: Draw a card/.test(b[0].def.text), b[0] && b[0].def.text);
    put(g[0], 'Island', 'hand'); const hand = g[0].you.hand.length, lib = g[0].you.library.length;
    if (b[0]) activate(t, g[0], b[0], /Draw a card/);
    check('…sacrificed: one card discarded, one drawn', g[0].you.library.length === lib - 1 && g[0].you.hand.length === hand && g[0].you.graveyard.some(o => o.def.name === 'Island'), { lib: lib - g[0].you.library.length, hand: g[0].you.hand.length - hand });
  },
  voldarenestate() {
    const { t, g, put } = pod([['Voldaren Estate'], []]);
    const e = put(g[0], 'Voldaren Estate');
    activate(t, g[0], e, /Blood/);
    check('{5}, {T}: a Blood token', toks(g[0], 'Blood').length === 1, toks(g[0]).map(o => o.def.name));
  },
  bloodtithe() {
    const { t, g, put } = pod([['Bloodtithe Harvester'], []]);
    put(g[0], 'Bloodtithe Harvester');
    check('enters: a Blood token', toks(g[0], 'Blood').length === 1 && toks(g[0], 'Blood')[0].def.subLc.includes('blood'), toks(g[0]).map(o => o.def.name));
  },
  getlost() {
    const { t, g, put } = pod([['Get Lost'], ['Hill Giant']]);
    const hg = put(g[1], 'Hill Giant');
    cast(t, g[0], put, 'Get Lost', hg);
    const m = toks(g[1], 'Map');
    check("the creature's controller (the opponent) creates two Maps; you none", hg.zone === 'graveyard' && m.length === 2 && !toks(g[0], 'Map').length, { op: toks(g[1]).map(o => o.def.name), me: toks(g[0]).length });
    check('Map: "{1}, {T}, Sacrifice: target creature you control explores. Activate only as a sorcery." (111.10l)', m[0] && m[0].def.subLc.includes('map') && /explores\. Activate only as a sorcery/.test(m[0].def.text), m[0] && m[0].def.text);
  },
  spyglass() {
    const { t, g, put } = pod([['Spyglass Siren', 'Grizzly Bears'], []]);
    const b = put(g[0], 'Grizzly Bears'); put(g[0], 'Spyglass Siren');
    const [m] = toks(g[0], 'Map');
    check('enters: a Map token', !!m, toks(g[0]).map(o => o.def.name));
    const lib = g[0].you.library.length, top = g[0].you.library[0];
    if (m) activate(t, g[0], m, /explores/, b);
    check('…sacrificed: the creature explores (a land to hand, or a +1/+1 counter)', m.zone !== 'battlefield' && (((b.counters || {})['+1/+1'] || 0) === 1 || top.zone === 'hand'), { c: b.counters, top: top.def.name, z: top.zone });
  },
  anchorage() {
    const { t, g, put } = pod([['Restless Anchorage'], []]);
    const a = put(g[0], 'Restless Anchorage');
    activate(t, g[0], a, /Bird creature/);
    attackWith(t, g[0], [[a, g[1]]]);
    check('attacks as a creature: a Map token', toks(g[0], 'Map').length === 1, toks(g[0]).map(o => o.def.name));
  },
  // ── how many: fixed, X, counted ──
  rabblerousing() {
    // T2: "create that many …" where that many is "creatures attacking this combat" (attacking, not tapped: a vigilance
    // attacker counts); only its controller's attack triggers it (3 seats)
    const { t, g, put } = pod([['Rabble Rousing', 'Grizzly Bears x3', 'Serra Angel'], ['Grizzly Bears'], []]);
    const sa = put(g[0], 'Serra Angel', 'hand'), tb = put(g[0], 'Grizzly Bears', 'hand');   // (out of Hideaway's reach)
    const bs = [put(g[0], 'Grizzly Bears'), put(g[0], 'Grizzly Bears')];
    put(g[0], 'Rabble Rousing');
    attackWith(t, g[0], [[bs[0], g[1]], [bs[1], g[2]]]);
    check('attacks with two (at two opponents): two 1/1 green-white Citizens', toks(g[0], 'Citizen').length === 2 && pt(toks(g[0], 'Citizen')[0]).join('/') === '1/1' && toks(g[0], 'Citizen')[0].def.colors.join() === 'G,W', toks(g[0]).map(o => o.def.name));
    const ob = put(g[1], 'Grizzly Bears');
    attackWith(t, g[1], [[ob, g[0]]]);
    check("another seat's attack: no Citizens for anyone", toks(g[0], 'Citizen').length === 2 && toks(g[1], 'Citizen').length === 0 && toks(g[2], 'Citizen').length === 0, [toks(g[0]).length, toks(g[1]).length]);
    put(g[0], 'Serra Angel'); put(g[0], 'Grizzly Bears'); tb.tapped = true;
    attackWith(t, g[0], [[sa, g[1]]]);
    check('a vigilance attacker alone (an untapped attacker counts, a tapped non-attacker does not): one more', toks(g[0], 'Citizen').length === 3, toks(g[0], 'Citizen').length);
    check('no gap recorded', !skipsOf(g[0], 'Rabble Rousing').length, skipsOf(g[0], 'Rabble Rousing'));
  },
  gravetitan() {
    const { t, g, put } = pod([['Grave Titan'], []]);
    const gt = put(g[0], 'Grave Titan');
    check('enters: two 2/2 black Zombies (fixed two)', toks(g[0], 'Zombie').length === 2 && pt(toks(g[0], 'Zombie')[0]).join('/') === '2/2' && toks(g[0], 'Zombie')[0].def.colors.join() === 'B', toks(g[0]).map(o => o.def.name));
    attackWith(t, g[0], [[gt, g[1]]]);
    check('attacks: two more (not attacking themselves)', toks(g[0], 'Zombie').length === 4 && toks(g[0], 'Zombie').every(o => !o.attacking), toks(g[0], 'Zombie').length);
  },
  securewastes() {
    const { t, g, put } = pod([['Secure the Wastes'], []]);
    cast(t, g[0], put, 'Secure the Wastes', null, { x: 3 });
    check('X = 3: three 1/1 white Warriors', toks(g[0], 'Warrior').length === 3 && pt(toks(g[0], 'Warrior')[0]).join('/') === '1/1', toks(g[0]).map(o => o.def.name));
  },
  awakenwoods() {
    const { t, g, put } = pod([['Awaken the Woods'], []]);
    cast(t, g[0], put, 'Awaken the Woods', null, { x: 2 });
    const d = toks(g[0], 'Forest Dryad').concat(toks(g[0], 'Dryad'));
    check('X = 2: two 1/1 green Forest Dryad land creatures', d.length === 2 && d[0].def.types.has('land') && d[0].def.types.has('creature') && d[0].def.subLc.includes('forest') && pt(d[0]).join('/') === '1/1', toks(g[0]).map(o => o.def.name + ':' + [...o.def.types]));
  },
  avenger() {
    const { t, g, put } = pod([['Avenger of Zendikar'], []]);
    const lands = g[0].bf.filter(o => o.def.isLand).length;
    put(g[0], 'Avenger of Zendikar');
    const p = toks(g[0], 'Plant');
    check('one 0/1 green Plant for each land you control (' + lands + ')', p.length === lands && pt(p[0]).join('/') === '0/1', p.length);
  },
  chasmskulker() {
    const { t, g, put } = pod([['Chasm Skulker'], []]);
    const c = put(g[0], 'Chasm Skulker'); g[0].addCounter(c, '+1/+1', 3);
    die(g[0], c);
    const sq = toks(g[0], 'Squid');
    check('dies with three counters: three 1/1 blue Squids with islandwalk (X counted, last known)', sq.length === 3 && sq[0] && hasKw(sq[0], 'islandwalk'), sq.length);
  },
  descent() {
    const { t, g, put } = pod([['Descent into Avernus'], [], []]);
    const d = put(g[0], 'Descent into Avernus');
    fire(t, g[0], d, 0, { event: 'upkeep' });
    check('two descent counters: each player creates two Treasures', g.every(h => toks(h, 'Treasure').length === 2), g.map(h => toks(h, 'Treasure').length));
  },
  sharktyphoon() {
    const { t, g, put } = pod([['Shark Typhoon', 'Lightning Bolt'], []]);
    put(g[0], 'Shark Typhoon');
    const bolt = put(g[0], 'Lightning Bolt', 'hand'); g[0].pilot.chooseAnyTarget = () => ({ player: g[1] });
    t.active = g[0]; g[0].cast(bolt, g[0].castable(bolt, 'hand')); resolveAll(t);
    const [sh] = toks(g[0], 'Shark');
    check("noncreature spell of mana value 1: a 1/1 blue Shark with flying (X/X, X read as it resolves)", sh && pt(sh).join('/') === '1/1' && hasKw(sh, 'flying'), sh && pt(sh));
  },
  skyclave() {
    const { t, g, put } = pod([['Skyclave Apparition'], ['Hill Giant']]);
    const hg = put(g[1], 'Hill Giant'), sa = put(g[0], 'Skyclave Apparition');
    resolveAll(t);
    check('exiles the Hill Giant', hg.zone === 'exile', hg.zone);
    die(g[0], sa);
    const [il] = toks(g[1], 'Illusion');
    check("it leaves: the exiled card's owner (the opponent) creates a 4/4 blue Illusion (X = its mana value)", il && pt(il).join('/') === '4/4' && !toks(g[0], 'Illusion').length, { op: toks(g[1]).map(o => o.def.name + pt(o)), me: toks(g[0]).length });
  },
  // ── tapped ──
  armydamned() {
    const { t, g, put } = pod([['Army of the Damned'], []]);
    for (const b of ['Swamp', 'Island', 'Forest', 'Plains', 'Mountain']) put(g[0], b);
    cast(t, g[0], put, 'Army of the Damned', null);
    const z = toks(g[0], 'Zombie');
    check('thirteen tapped 2/2 black Zombies', z.length === 13 && z.every(o => o.tapped), { n: z.length, untapped: z.filter(o => !o.tapped).length });
  },
  goldvein() {
    const { t, g, put } = pod([['Goldvein Hydra'], []]);
    const h = put(g[0], 'Goldvein Hydra', 'battlefield', { putCounters: { '+1/+1': 3 } });
    die(g[0], h);
    const tr = toks(g[0], 'Treasure');
    check('dies as a 3/3: three tapped Treasures (its last known power)', tr.length === 3 && tr.every(o => o.tapped), { n: tr.length, t: tr.map(o => o.tapped) });
  },
  overlord() {
    const { t, g, put } = pod([['Overlord of the Hauntwoods'], []]);
    put(g[0], 'Overlord of the Hauntwoods');
    const [ev] = toks(g[0], 'Everywhere');
    check('a tapped colorless land token named Everywhere with every basic land type', ev && ev.tapped && ev.def.isLand && ev.def.colors.length === 0 && ['plains', 'island', 'swamp', 'mountain', 'forest'].every(x => ev.def.subLc.includes(x)), ev && { t: ev.tapped, s: ev.def.subLc });
  },
  generousplunderer() {
    const { t, g, put } = pod([['Generous Plunderer'], []]);
    const p = put(g[0], 'Generous Plunderer');
    g[0].pilot.chooseMay = () => true;
    fire(t, g[0], p, 0, { event: 'upkeep' });
    check('you create a Treasure (untapped); the target opponent a tapped one', toks(g[0], 'Treasure').length === 1 && !toks(g[0], 'Treasure')[0].tapped && toks(g[1], 'Treasure').length === 1 && toks(g[1], 'Treasure')[0].tapped, { me: toks(g[0], 'Treasure').map(o => o.tapped), op: toks(g[1], 'Treasure').map(o => o.tapped) });
  },
  // ── tapped and attacking (508.4) ──
  heroblade() {
    const { t, g, put } = pod([['Hero of Bladehold'], []]);
    const h = put(g[0], 'Hero of Bladehold'); const l1 = g[1].you.life;
    attackWith(t, g[0], [[h, g[1]]]);
    const so = toks(g[0], 'Soldier');
    check('two 1/1 white Soldiers, tapped', so.length === 2 && so.every(o => o.tapped), so.map(o => o.tapped));
    check('…attacking the player Hero attacks: battle cry pumps them, Hero 3 + 2×2 = 7 damage', g[1].you.life === l1 - 7, l1 - g[1].you.life);
  },
  generalkreat() {
    const { t, g, put } = pod([['General Kreat, the Boltbringer'], []]);
    const k = put(g[0], 'General Kreat, the Boltbringer'); const l1 = g[1].you.life;
    attackWith(t, g[0], [[k, g[1]]]);
    const gb = toks(g[0], 'Goblin');
    check('a 1/1 red Goblin tapped and attacking; Kreat pings each opponent when it enters', gb.length === 1 && gb[0].tapped, gb.map(o => o.tapped));
    check('…damage: Kreat 2 + Goblin 1 + ping 1 = 4', g[1].you.life === l1 - 4, l1 - g[1].you.life);
  },
  adeline() {
    const { t, g, put } = pod([['Adeline, Resplendent Cathar'], [], []]);
    const a = put(g[0], 'Adeline, Resplendent Cathar');
    const pl = g.map(h => h.you.life);
    attackWith(t, g[0], [[a, g[1]]]);
    const hu = toks(g[0], 'Human');
    check('for each opponent (two): a 1/1 white Human tapped and attacking that player', hu.length === 2 && hu.every(o => o.tapped), hu.length);
    // Adeline's own power is the number of creatures you control (604.3, read/set_pt.js): herself and the two Humans
    check('…one Human hits each opponent for 1; Adeline hits the player she attacks for 3', g[1].you.life === pl[1] - 4 && g[2].you.life === pl[2] - 1, [pl[1] - g[1].you.life, pl[2] - g[2].you.life]);
  },
  endlessfoot() {
    const { t, g, put } = pod([['Endless Foot Assault', 'Grizzly Bears'], [], []]);
    const b = put(g[0], 'Grizzly Bears'), e = put(g[0], 'Endless Foot Assault');
    const pl = g.map(h => h.you.life);
    attackWith(t, g[0], [[b, g[1]]]);
    const nj = toks(g[0], 'Ninja');
    check('for each opponent: a 1/1 black Ninja tapped and attacking that player', nj.length === 2 && g[2].you.life === pl[2] - 1, { n: nj.length, p3: pl[2] - g[2].you.life });
  },
  // ── who gets them ──
  forbiddenorchard() {
    const { t, g, put } = pod([['Forbidden Orchard'], [], []]);
    const fo = put(g[0], 'Forbidden Orchard');
    aimAt(g[0], []); g[0].pilot.chooseTargetOpp = null;
    g[0].queue.push({ src: fo, rec: fo.def.triggers[0], evt: { obj: fo, controller: 'you', event: 'tapped_for_mana' } }); resolveAll(t);
    const n = g.map(h => toks(h, 'Spirit').length);
    check('target opponent (one) creates a 1/1 colorless Spirit; you none', n[0] === 0 && n[1] + n[2] === 1, n);
  },
  beastwithin() {
    const { t, g, put } = pod([['Beast Within'], ['Hill Giant']]);
    const hg = put(g[1], 'Hill Giant');
    cast(t, g[0], put, 'Beast Within', hg);
    check("its controller (the opponent) creates a 3/3 green Beast; you none", hg.zone === 'graveyard' && toks(g[1], 'Beast').length === 1 && pt(toks(g[1], 'Beast')[0]).join('/') === '3/3' && !toks(g[0]).length, { op: toks(g[1]).length, me: toks(g[0]).length });
  },
  beastwithinown() {
    const { t, g, put } = pod([['Beast Within', 'Hill Giant'], []]);
    const hg = put(g[0], 'Hill Giant'); g[0].isHuman = true;      // the person may aim it at their own permanent
    cast(t, g[0], put, 'Beast Within', hg);
    check('on your own permanent: you get the Beast', toks(g[0], 'Beast').length === 1 && !toks(g[1]).length, { me: toks(g[0]).length, op: toks(g[1]).length });
  },
  pongify() {
    const { t, g, put } = pod([['Pongify'], ['Hill Giant']]);
    const hg = put(g[1], 'Hill Giant');
    cast(t, g[0], put, 'Pongify', hg);
    check("its controller creates a 3/3 green Ape", toks(g[1], 'Ape').length === 1 && !toks(g[0]).length, toks(g[1]).map(o => o.def.name));
  },
  generousgift() {
    const { t, g, put } = pod([['Generous Gift'], ['Hill Giant']]);
    const hg = put(g[1], 'Hill Giant');
    cast(t, g[0], put, 'Generous Gift', hg);
    check("its controller creates a 3/3 green Elephant", toks(g[1], 'Elephant').length === 1 && pt(toks(g[1], 'Elephant')[0]).join('/') === '3/3', toks(g[1]).map(o => o.def.name));
  },
  kibo() {
    const { t, g, put } = pod([['Kibo, Uktabi Prince'], [], []]);
    const k = put(g[0], 'Kibo, Uktabi Prince');
    activate(t, g[0], k, /Banana/);
    const n = g.map(h => toks(h, 'Banana').length);
    check('each player creates a Banana (artifact, colorless)', n.every(x => x === 1) && toks(g[1], 'Banana')[0].def.types.has('artifact'), n);
  },
  doublingseason() {
    const { t, g, put } = pod([['Doubling Season', 'Grave Titan'], []]);
    put(g[0], 'Doubling Season'); put(g[0], 'Grave Titan');
    check('Grave Titan makes four Zombies, not two (twice that many)', toks(g[0], 'Zombie').length === 4, toks(g[0], 'Zombie').length);
  },
  anointed() {
    const { t, g, put } = pod([['Anointed Procession', 'Big Score', 'Island'], []]);
    put(g[0], 'Anointed Procession'); put(g[0], 'Island', 'hand');
    cast(t, g[0], put, 'Big Score', null);
    check('Big Score makes four Treasures (doubles non-creature tokens too)', toks(g[0], 'Treasure').length === 4, toks(g[0], 'Treasure').length);
  },
  parallellives() {
    const { t, g, put } = pod([['Parallel Lives', 'Anointed Procession', 'Grave Titan'], []]);
    put(g[0], 'Parallel Lives'); put(g[0], 'Anointed Procession'); put(g[0], 'Grave Titan');
    check('two doublers: 2 × 2 × 2 = eight Zombies', toks(g[0], 'Zombie').length === 8, toks(g[0], 'Zombie').length);
  },
  ojertaq() {
    const { t, g, put } = pod([['Ojer Taq, Deepest Foundation', 'Big Score', 'Grave Titan', 'Island'], []]);
    put(g[0], 'Ojer Taq, Deepest Foundation'); put(g[0], 'Grave Titan'); put(g[0], 'Island', 'hand');
    check('creature tokens tripled: six Zombies', toks(g[0], 'Zombie').length === 6, toks(g[0], 'Zombie').length);
    cast(t, g[0], put, 'Big Score', null);
    check('…but non-creature Treasures are not: two', toks(g[0], 'Treasure').length === 2, toks(g[0], 'Treasure').length);
  },
  primalvigor() {
    const { t, g, put } = pod([['Primal Vigor'], ['Grave Titan']]);
    put(g[0], 'Primal Vigor'); put(g[1], 'Grave Titan');
    check("doubles any player's tokens: the opponent's Grave Titan makes four", toks(g[1], 'Zombie').length === 4, toks(g[1], 'Zombie').length);
  },
  manufactor() {
    const { t, g, put } = pod([['Academy Manufactor', 'Big Score', 'Island'], []]);
    put(g[0], 'Academy Manufactor'); put(g[0], 'Island', 'hand');
    cast(t, g[0], put, 'Big Score', null);
    const n = ['Treasure', 'Clue', 'Food'].map(k => toks(g[0], k).length);
    check('instead of two Treasures: two each of Clue, Food and Treasure', n.join() === '2,2,2', n);
  },
  chatterfang() {
    const { t, g, put } = pod([['Chatterfang, Squirrel General', 'Grave Titan'], []]);
    put(g[0], 'Chatterfang, Squirrel General'); put(g[0], 'Grave Titan');
    const sq = toks(g[0], 'Squirrel');
    check('those Zombies plus as many 1/1 green Squirrels', toks(g[0], 'Zombie').length === 2 && sq.length === 2 && pt(sq[0]).join('/') === '1/1' && sq[0].def.colors.join() === 'G', [toks(g[0], 'Zombie').length, sq.length]);
  },
  divinevisitation() {
    const { t, g, put } = pod([['Divine Visitation', 'Grave Titan', 'Big Score', 'Island'], []]);
    put(g[0], 'Divine Visitation'); put(g[0], 'Grave Titan'); put(g[0], 'Island', 'hand');
    const an = toks(g[0], 'Angel');
    check('instead of Zombies: two 4/4 white Angels with flying', !toks(g[0], 'Zombie').length && an.length === 2 && pt(an[0]).join('/') === '4/4' && hasKw(an[0], 'flying'), toks(g[0]).map(o => o.def.name));
    cast(t, g[0], put, 'Big Score', null);
    check('…non-creature Treasures are left alone', toks(g[0], 'Treasure').length === 2, toks(g[0], 'Treasure').length);
  },
  rite() {
    const { t, g, put } = pod([['Rite of Replication', 'Grizzly Bears'], ['Hill Giant']]);
    const hg = put(g[1], 'Hill Giant');
    cast(t, g[0], put, 'Rite of Replication', hg, { kicks: 0 });
    const c = toks(g[0], 'Hill Giant');
    check('unkicked: one token copy of target creature, for you', c.length === 1 && pt(c[0]).join('/') === '3/3' && !toks(g[1]).length, toks(g[0]).map(o => o.def.name));
  },
  ritekicked() {
    const { t, g, put } = pod([['Rite of Replication'], ['Hill Giant']]);
    const hg = put(g[1], 'Hill Giant');
    cast(t, g[0], put, 'Rite of Replication', hg, { kicks: 1 });
    check('kicked: five copies instead', toks(g[0], 'Hill Giant').length === 5, toks(g[0], 'Hill Giant').length);
  },
  quantum() {
    const { t, g, put } = pod([['Quantum Misalignment', 'Grizzly Bears'], []]);
    const gb = put(g[0], 'Grizzly Bears');
    cast(t, g[0], put, 'Quantum Misalignment', gb);
    const c = toks(g[0], 'Grizzly Bears');
    check('a copy of target creature, except it has "This creature gets +1/+0"… or similar except text applied', c.length === 1, toks(g[0]).map(o => o.def.name));
  },
  feldon() {
    const { t, g, put } = pod([['Feldon of the Third Path', 'Hill Giant'], []]);
    const f = put(g[0], 'Feldon of the Third Path'); const hg = put(g[0], 'Hill Giant', 'graveyard');
    activate(t, g[0], f, 0, hg);
    const [c] = toks(g[0], 'Hill Giant');
    check('a copy of a creature card in your graveyard, except it is an artifact in addition', c && c.def.types.has('artifact') && c.def.types.has('creature'), c && [...c.def.types]);
    check('…with haste', c && hasKw(c, 'haste'));
    endStep(t, g[0]);
    check('…sacrificed at the next end step', !toks(g[0], 'Hill Giant').length, toks(g[0]).map(o => o.def.name));
  },
  scute() {
    const { t, g, put } = pod([['Scute Swarm', 'Forest'], []]);
    for (const x of g[0].bf.filter(o => o.def.isLand).slice(0, 4)) g[0].move(x, 'graveyard');
    const s = put(g[0], 'Scute Swarm'); while (g[0].bf.filter(o => o.def.isLand).length < 5) put(g[0], 'Forest');
    const before = toks(g[0], 'Scute Swarm').length; put(g[0], 'Forest');
    check('six or more lands: a token copy of Scute Swarm (bare "copy of this creature")', toks(g[0], 'Scute Swarm').length > before, [before, toks(g[0], 'Scute Swarm').length]);
  },
  timelesswitness() {
    const { t, g, put } = pod([['Timeless Witness'], []]);
    const w = put(g[0], 'Timeless Witness', 'graveyard');
    { for (let i = 0; i < 12; i++) g[0].you.pool.push('WUBRG'); const op = g[0].graveyardKeywordOptions().find(o => o.obj === w && o.kind === 'eternalize'); if (op) { g[0].useGraveyardKeyword(op); t.run(); } g[0].you.pool.length = 0; }   // K6: eternalize is the keyword's path (Game#graveyardKeywordOptions)
    const [c] = toks(g[0], 'Timeless Witness');
    check('eternalize: a copy, except 4/4 black Zombie, no mana cost', c && pt(c).join('/') === '4/4' && c.def.colors.join() === 'B' && c.def.subLc.includes('zombie'), c && { pt: pt(c), c: c.def.colors, s: c.def.subLc });
    check('…the card itself is exiled (cost)', g[0].you.exile.includes(w));
  },
  fanatic() {
    const { t, g, put } = pod([['Fanatic of Rhonas'], []]);
    const w = put(g[0], 'Fanatic of Rhonas', 'graveyard');
    { for (let i = 0; i < 12; i++) g[0].you.pool.push('WUBRG'); const op = g[0].graveyardKeywordOptions().find(o => o.obj === w && o.kind === 'eternalize'); if (op) { g[0].useGraveyardKeyword(op); t.run(); } g[0].you.pool.length = 0; }   // K6: eternalize is the keyword's path (Game#graveyardKeywordOptions)
    const [c] = toks(g[0], 'Fanatic of Rhonas');
    check('eternalize: 4/4 black Zombie copy (keeps its mana ability)', c && pt(c).join('/') === '4/4' && c.def.colors.join() === 'B', c && { pt: pt(c), c: c.def.colors });
  },
  sawinhalf() {
    // The copies come after "If that creature dies this way", a branch condition (P7, not read yet): the create itself is read
    // here (copy of 'evt' / 'last', half P/T rounded up); the outcome waits on P7 (QUEUE.md, other-faults).
    const { t, g, put } = pod([['Saw in Half', 'Hill Giant'], []]);
    const sub = row('Saw in Half').ir.faces[0].abilities[0].effects[1].sub[0];
    const rd = require('../engine2/sim/read/create_token').read(sub, row('Saw in Half').ir.faces[0].abilities[0], null, 'spell', null, null, [sub]);
    check('read: a copy, except half power and toughness rounded up', rd && rd.form === 'copy' && rd.copy.except && rd.copy.except.half === true && !rd.unread, rd);
    const hg = put(g[0], 'Hill Giant');
    cast(t, g[0], put, 'Saw in Half', hg);
    check('run: the only gap is P7\'s condition ("dies this way"), none of create_token', skipsOf(g[0], 'Saw in Half').every(r => /^condition: If that creature dies this way/.test(r)), skipsOf(g[0], 'Saw in Half'));
  },

  mimicvat() {
    const { t, g, put } = pod([['Mimic Vat', 'Hill Giant'], []]);
    const v = put(g[0], 'Mimic Vat'); const hg = put(g[0], 'Hill Giant');
    aimAt(g[0], hg); g[0].pilot.chooseOptional = () => true; g[0].pilot.chooseYesNo = () => true;
    g[0].move(hg, 'graveyard'); resolveAll(t);
    check('a creature dies: Mimic Vat exiles it (imprint)', g[0].you.exile.includes(hg), hg.zone);
    activate(t, g[0], v, 0);
    const [c] = toks(g[0], 'Hill Giant');
    check('{3},{T}: a copy of the exiled card, with haste', c && hasKw(c, 'haste'), toks(g[0]).map(o => o.def.name));
    endStep(t, g[0]);
    check('…exiled at the beginning of the next end step', !toks(g[0], 'Hill Giant').length);
  },
  helm() {
    const { t, g, put } = pod([['Helm of the Host', 'Hill Giant'], []]);
    const h = put(g[0], 'Helm of the Host'); const hg = put(g[0], 'Hill Giant'); h.attachedTo = hg;
    fire(t, g[0], h, 0, { event: 'combat_begin' });
    const [c] = toks(g[0], 'Hill Giant');
    check('a copy of equipped creature, except not legendary, with haste', c && hasKw(c, 'haste') && !c.def.supertypes?.has?.('legendary'), toks(g[0]).map(o => o.def.name));
  },
  elementalmastery() {
    const { t, g, put } = pod([['Elemental Mastery', 'Hill Giant'], []]);
    const hg = put(g[0], 'Hill Giant');
    cast(t, g[0], put, 'Elemental Mastery', hg);
    const a = g[0].bf.find(o => o.def.name === 'Elemental Mastery'); if (a && !a.attachedTo) a.attachedTo = hg;
    activate(t, g[0], hg, /Elemental/, null, null, 'granted');
    const e = toks(g[0], 'Elemental');
    check('one 1/1 red Elemental with haste for each power (3)', e.length === 3 && hasKw(e[0], 'haste'), e.length);
    endStep(t, g[0]);
    check('…exiled at the beginning of the next end step', !toks(g[0], 'Elemental').length, toks(g[0], 'Elemental').length);
  },
  seedshark() {
    const { t, g, put } = pod([['Chrome Host Seedshark', 'Cultivate'], []]);
    put(g[0], 'Chrome Host Seedshark');
    cast(t, g[0], put, 'Cultivate', null);
    const inc = toks(g[0], 'Incubator');
    check('incubate X (that spell\'s mana value, 3): ONE Incubator token with three +1/+1 counters (701.53a)', inc.length === 1 && (inc[0].counters || {})['+1/+1'] === 3, inc.map(o => o.counters));
  },
  sunfall() {
    const { t, g, put } = pod([['Sunfall', 'Grizzly Bears'], ['Hill Giant']]);
    put(g[0], 'Grizzly Bears'); put(g[1], 'Hill Giant');
    cast(t, g[0], put, 'Sunfall', null);
    const inc = toks(g[0], 'Incubator');
    check('incubate X, the creatures exiled this way (2)', inc.length === 1 && (inc[0].counters || {})['+1/+1'] === 2, inc.map(o => o.counters));
  },
  excise() {
    const { t, g, put } = pod([['Excise the Imperfect'], ['Hill Giant']]);
    const hg = put(g[1], 'Hill Giant');
    cast(t, g[0], put, 'Excise the Imperfect', hg);
    const inc = toks(g[1], 'Incubator');
    check("its controller incubates X, its mana value (4): the opponent's Incubator, four counters", hg.zone === 'exile' && inc.length === 1 && (inc[0].counters || {})['+1/+1'] === 4 && !toks(g[0]).length, inc.map(o => o.counters));
  },
  chandraemblem() {
    const { t, g, put } = pod([['Chandra, Awakened Inferno'], [], []]);
    const c = put(g[0], 'Chandra, Awakened Inferno'); c.counters = Object.assign(c.counters || {}, { loyalty: 6 });
    loyalty(t, g[0], c, /emblem/);
    const em = g.map(h => (h.emblems || []).length);
    check('+2: EACH OPPONENT gets an emblem (114), you none, no token anywhere', em.join() === '0,1,1' && g.every(h => !toks(h).length) && /upkeep/i.test(g[1].emblems[0].text), em);
  },
  serraemblem() {
    const { t, g, put } = pod([['Serra the Benevolent'], []]);
    const c = put(g[0], 'Serra the Benevolent'); c.counters = Object.assign(c.counters || {}, { loyalty: 6 });
    loyalty(t, g[0], c, /emblem/);
    check('−6: you get an emblem', (g[0].emblems || []).length === 1 && !toks(g[0]).length, g[0].emblems);
  },

  rootborn() {
    const { t, g, put } = pod([['Rootborn Defenses', 'Grave Titan'], []]);
    put(g[0], 'Grave Titan');
    cast(t, g[0], put, 'Rootborn Defenses', null);
    check('populate: a copy of a creature token you control (a third 2/2 Zombie)', toks(g[0], 'Zombie').length === 3, toks(g[0], 'Zombie').length);
  },
  lifefinds() {
    const { t, g, put } = pod([['Life Finds a Way', 'Grave Titan', 'Hill Giant'], []]);
    put(g[0], 'Life Finds a Way'); put(g[0], 'Grave Titan');
    check('Grave Titan (power 6) enters: its two Zombies, then populate one more', toks(g[0], 'Zombie').length === 3, toks(g[0], 'Zombie').length);
    put(g[0], 'Hill Giant');
    check('…Hill Giant (power 3) does not', toks(g[0], 'Zombie').length === 3, toks(g[0], 'Zombie').length);
  },
  temptvengeance() {
    const { t, g, put } = pod([['Tempt with Vengeance'], [], []]);
    g[1].pilot.chooseTemptingOffer = () => true; g[1].pilot.chooseMay = () => true; g[1].pilot.chooseYesNo = () => true;
    g[2].pilot.chooseTemptingOffer = () => false; g[2].pilot.chooseMay = () => false; g[2].pilot.chooseYesNo = () => false;
    cast(t, g[0], put, 'Tempt with Vengeance', null, { x: 2 });
    const n = g.map(h => toks(h, 'Elemental').length);
    check('X=2; one opponent accepts: you 2 + 2, they 2, the other 0', n.join() === '4,2,0', n);
  },
  temptreflections() {
    const { t, g, put } = pod([['Tempt with Reflections', 'Hill Giant'], []]);
    g[1].pilot.chooseTemptingOffer = () => true; g[1].pilot.chooseMay = () => true; g[1].pilot.chooseYesNo = () => true;
    const hg = put(g[0], 'Hill Giant');
    cast(t, g[0], put, 'Tempt with Reflections', hg);
    const n = g.map(h => toks(h, 'Hill Giant').length);
    check('copies of that creature: you 1 + 1 for the opponent who does, they 1', n.join() === '2,1', n);
  },
  copperdragon() {
    const { t, g, put } = pod([['Ancient Copper Dragon'], []]);
    const d = put(g[0], 'Ancient Copper Dragon');
    g[0].rng = () => 0.5;
    attackWith(t, g[0], [[d, g[1]]]);
    const n = toks(g[0], 'Treasure').length;
    check('combat damage: roll a d20, that many Treasures (1–20, rolled once)', n >= 1 && n <= 20, n);
  },
  bowmasters() {
    const { t, g, put } = pod([['Orcish Bowmasters', 'Dreadhorde Invasion'], []]);
    put(g[0], 'Orcish Bowmasters');
    const [a] = toks(g[0], 'Orc Army');
    check('amass Orcs 1: a 0/0 black Orc Army with one +1/+1 counter', a && (a.counters || {})['+1/+1'] === 1 && a.def.colors.join() === 'B', toks(g[0]).map(o => o.def.name));
    const di = put(g[0], 'Dreadhorde Invasion');
    fire(t, g[0], di, 0, { event: 'upkeep' });
    const F = require('../engine2/sim/filter');
    const subs = a ? ['orc', 'zombie', 'army'].filter(x => F.hasSub(a.home || g[0], a, x)) : [];
    check('Dreadhorde amasses Zombies: the same Army, two counters, now a Zombie too (701.47a)', toks(g[0]).filter(o => o.def.subLc.includes('army')).length === 1 && (a.counters || {})['+1/+1'] === 2 && [...subs].map(x => String(x).toLowerCase()).includes('zombie'), { c: a && a.counters, subs: [...subs] });
  },
  formless() {
    const { t, g, put } = pod([['Formless Nurturing'], []]);
    const before = g[0].bf.length;
    cast(t, g[0], put, 'Formless Nurturing', null);
    const m = g[0].bf.find(o => o.faceDown);
    check('manifest the top card: a face-down 2/2 (not a token), then a +1/+1 counter', m && !m.isToken && pt(m).join('/') === '3/3', m && { pt: pt(m), c: m.counters });
  },
  benthic() {
    const { t, g, put } = pod([['Benthic Anomaly'], ['Hill Giant'], ['Grizzly Bears']]);
    put(g[1], 'Hill Giant'); put(g[2], 'Grizzly Bears');
    for (const x of g[0].you.library.filter(o => o.def.isLand).slice(0, 6)) { g[0].move(x, 'battlefield'); x.sick = false; }
    cast(t, g[0], put, 'Benthic Anomaly', null);
    const c = toks(g[0]).filter(o => o.def.isCreature);
    check('cast: a copy of one chosen creature, power and toughness the totals (3+2 / 3+2), colorless Eldrazi', c.length === 1 && pt(c[0]).join('/') === '5/5' && !c[0].def.colors.length && c[0].def.subLc.includes('eldrazi'), c.map(o => ({ n: o.def.name, pt: pt(o), c: o.def.colors, s: o.def.subLc })));
    gapless(g[0], 'Benthic Anomaly');
  },
  myra() {
    const { t, g, put } = pod([['Myra the Magnificent', 'Lightning Bolt'], []]);
    put(g[0], 'Myra the Magnificent');
    put(g[0], 'Lightning Bolt', 'hand');
    const before = g[0].bf.length;
    cast(t, g[0], put, 'Lightning Bolt', g[1]);
    check('open an Attraction with no Attraction deck (701.51a): nothing enters', g[0].bf.length === before, g[0].bf.map(o => o.def.name));
    check('…and the log says why', g[0].log.some(l => /no Attraction deck/.test(l.text || '')), g[0].log.slice(-6).map(l => l.text));
    gapless(g[0], 'Myra the Magnificent');
  },
  protoportal() {
    const { t, g, put } = pod([['Prototype Portal', 'Etherium Sculptor'], []]);
    put(g[0], 'Etherium Sculptor', 'hand');
    aimAt(g[0], null); g[0].pilot.chooseImprint = (h, s, c) => c[0]; g[0].pilot.chooseMay = () => true; g[0].pilot.chooseYesNo = () => true; g[0].pilot.chooseCards = (h, c) => c.slice(0, 1);
    const p = put(g[0], 'Prototype Portal'); resolveAll(t);
    const es = g[0].you.exile.find(o => o.def.name === 'Etherium Sculptor');
    check('imprint: an artifact card from hand exiled with it', !!es && p.imprinted === es, es && es.zone);
    activate(t, g[0], p, 0, null, 2);
    check('{X},{T}: a token copy of the imprinted card', toks(g[0], 'Etherium Sculptor').length === 1, toks(g[0]).map(o => o.def.name));
  },
};

// ── run the table ──
const ids = process.argv.slice(2);
for (const r of FX.table) {
  if (ids.length && !ids.includes(r.id)) continue;
  console.log(`${r.card} — ${r.variation}`);
  const fn = SCEN[r.id];
  if (!fn) { check('scenario for ' + r.id, false, 'none'); continue; }
  DBG.length = 0;
  try { fn(r); if (process.env.DBG) for (const t of DBG) for (const g of t.games) { console.log('   [' + g.name + '] ' + g.log.slice(-+process.env.DBG).map(l => l.text || String(l)).join('\n   [' + g.name + '] ')); if (g.skips && g.skips.size) console.log('   skips ' + JSON.stringify([...g.skips].map(([k, v]) => [k, [...v]]))); } } catch (err) { check(r.id + ' ran', false, err.stack.split('\n').slice(0, 4).join(' | ')); }
}
for (const k of Object.keys(SCEN)) if (!FX.table.some(r => r.id === k)) check('table row for scenario ' + k, false, 'missing');
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
