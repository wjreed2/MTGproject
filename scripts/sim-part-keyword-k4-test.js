#!/usr/bin/env node
'use strict';
// K4: keyword:heal (701.19a, regeneration's reminder), firebending (702.189), saddle (702.171), discover (701.57), exhaust
// (702.177), gift (702.174), power-up (its reminder text: not yet in the CR of 2026-04-17). Each keyword's wording is read once by engine2/sim/read/keyword.js into def.rdKw; game.js,
// effects.js, pilot.js, live/legal.js and live/driver.js read the fields only. Real cards at a three-seat table, rows on the
// AI seat and on the person's seat (makeHumanPilot with scripted answers) where the rules give a choice. No DB.
// CardIRs: scripts/fixtures/parts/keyword-k4-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const LEGAL = require('../engine2/live/legal');
const fx = require('./fixtures/parts/keyword-k4-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const CMD = 'Llanowar Elves';
const deckOf = names => ({ name: 'T', commander: CMD, cards: [...new Set([CMD].concat(names))].map(n => Object.assign({}, row(n), { qty: 1, commander: n === CMD }))
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) });
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => x.name === name);

/** A scripted person: answers by question kind (`ans`), else the default; every question asked is kept in `asked`. */
function humanStub(ans) {
  const asked = [];
  const D = {
    yesno(q) { asked.push(q); return q.what in ans ? ans[q.what] : q.dflt; },
    ask(q, cb) { asked.push(q); const a = ans[q.what + ':' + (q.purpose || '')] || ans[q.what]; return cb(a !== undefined ? (typeof a === 'function' ? a(q) : a) : q.default); },
    choose(q) { asked.push(q); const a = ans[q.what]; return a !== undefined ? (typeof a === 'function' ? a(q) : a) : q.dflt; },
    pickOne(q) { asked.push(q); return (q.dflt !== undefined ? q.dflt : (q.cands || [])[0]); },
    number(q) { asked.push(q); return q.dflt; },
    askNumber(q) { asked.push(q); return q.dflt; }, ninjutsuStep() {}, orderTriggers(g, xs) { return xs; }, chooseStack(q) { return q && q.dflt; },
    chooseAnyTarget() { return null; }, chooseTargetPlayer(q) { return q && q.dflt; }, ref(x) { return x; }, opt(x) { return x; },
    note() {}, refuse() {},
  };
  return { D, asked };
}
/** Three seats; `human` true makes seat 0 the person (scripted by `ans`). */
function pod(a, b, c, opts) {
  opts = opts || {}; const lists = [a, b || [], c || []];
  const seats = lists.map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; x.pilot.respond = () => null; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  t.active = t.games[0];
  let H = null;
  if (opts.human) {
    H = humanStub(opts.ans || {});
    const ai = t.games[0].pilot;
    t.games[0].pilot = Object.assign({}, ai, makeHumanPilot(H.D), { respond: () => null });
    t.games[0].isHuman = true;
  }
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name && x.zone !== (zone || 'battlefield'))).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); ob.sick = false; h.flush(); if (ob.zone === 'battlefield') ob.tapped = false; return ob; };
  return { t, g: t.games[0], op: t.games[1], op2: t.games[2], put, H };
}
const resolveAll = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const lands = (h, put, name, n) => { for (let i = 0; i < n; i++) put(h, name); };
const castHand = (h, name, opts) => {
  const o = h.you.hand.find(x => x.def.name === name) || h.you.library.find(x => x.def.name === name);
  if (o.zone !== 'hand') h.move(o, 'hand');
  const info = h.castable(o, 'hand'); if (!info) return { o, info };
  h.cast(o, info, opts); resolveAll(h.table); return { o, info };
};
const activate = (h, o, re) => { const rec = (o.def.activated || []).find(r => re.test(String(r.a.text || ''))); if (!rec) return 'no ability'; const info = h.activatable(o, rec); if (!info) return 'not activatable'; h.activate(o, rec, info); resolveAll(h.table); return true; };
function attack(t, ag, atts, onDeclared) {
  const dg = t.games[1], p = ag.opps.find(q => q.game === dg);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(atts.map(a => [a, p])); return atts; };
  ag.pilot.chooseDefender = (h, x) => h.attackPlan && h.attackPlan.get(x);
  for (const a of atts) { a.sick = false; a.tapped = false; }
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  let seen = null;
  const s0 = t.settle.bind(t);
  t.settle = function () { const r = s0(); if (seen == null && ag.combat && ag.combat.declared && ag.combat.declared.length) { seen = ag.you.pool.slice(); if (onDeclared) onDeclared(); } return r; };
  ag.combatPhase(0); resolveAll(t);
  t.settle = s0;
  ag._phase('main2');
  return seen || [];
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('the reader: each keyword\'s printed wording, read into def.rdKw');
const READER = [
  ['Mire Boa', 'heal', { n: 1 }], ['Drudge Skeletons', 'heal', { n: 1 }], ['Asceticism', 'heal', { n: 1 }], ['Regenerate', 'heal', { n: 1 }], ['Knight of the Holy Nimbus', 'heal', { n: 1 }],
  ['Wolverine, Fierce Fighter', 'heal', { n: 1 }],   // (T326 batch 10: the heal replacement line read, read/keyword.js SPECIAL.heal; Game#markDamage)
  ['Ozai, the Phoenix King', 'firebending', { param: 4, x: null }], ['Zuko, Exiled Prince', 'firebending', { param: 3, x: null }], ['Uncle Iroh', 'firebending', { param: 1, x: null }],
  ['Firebending Student', 'firebending', { param: null, x: "this creature's power" }], ['Sun Warriors', 'firebending', { param: null, x: 'the number of creatures you control' }], ['Zuko, Firebending Master', 'firebending', { param: null, x: 'the number of experience counters you have' }],
  ['District Mascot', 'saddle', { param: 1, wants: true }], ['Bulwark Ox', 'saddle', { param: 1, wants: true }], ['Seraphic Steed', 'saddle', { param: 4, wants: true }], ['Alacrian Jaguar', 'saddle', { param: 1, wants: true }],
  ['Giant Beaver', 'saddle', { param: 3, wants: true }],   // (e2: "that saddled it this turn" read by filter.js)
  ['Trumpeting Carnosaur', 'discover', { n: 1 }], ['Hidden Nursery', 'discover', { n: 1 }], ["Etali's Favor", 'discover', { n: 1 }], ['Monstrous Vortex', 'discover', { n: 1 }], ['Chimil, the Inner Sun', 'discover', { n: 1 }], ['Daring Discovery', 'discover', { n: 1 }],
  ['Pantlaza, Sun-Favored', 'discover', { n: 1 }], ["Zoyowa's Justice", 'discover', { n: 1 }],
  ['Mai, Jaded Edge', 'exhaust', { n: 1 }], ['Draconautics Engineer', 'exhaust', { n: 2 }], ['Jeong Jeong, the Deserter', 'exhaust', { n: 1 }], ['Loot, the Pathfinder', 'exhaust', { n: 3 }], ['Rocketeer Boostbuggy', 'exhaust', { n: 1 }],
  ['Wear Down', 'gift', { kind: 'card' }], ['Into the Flood Maw', 'gift', { kind: 'fish' }], ['Parting Gust', 'gift', { kind: 'fish' }], ['Octomancer', 'gift', { kind: 'octopus' }], ['Scrapshooter', 'gift', { kind: 'card' }], ['Perch Protection', 'gift', { kind: 'turn' }],
];
for (const [card, kw, want] of READER) {
  const v = defOf(card).rdKw && defOf(card).rdKw[kw];
  const ok = want === null ? !!(v && v.unread) : v && !v.unread && Object.entries(want).every(([k, w]) => JSON.stringify(v[k]) === JSON.stringify(w));
  check(`${card}: ${kw} ${want === null ? 'is unread (parked)' : JSON.stringify(want)}`, ok, v);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('heal (701.19a): regeneration heals all damage on the creature, taps it and removes it from combat');
for (const [name, land, n, how] of [['Mire Boa', 'Forest', 1, 'self'], ['Drudge Skeletons', 'Swamp', 1, 'self'], ['Asceticism', 'Forest', 2, 'target']]) {
  const { t, g, put } = pod([name, 'Grizzly Bears'], ['Hill Giant'], ['Gray Ogre']);
  lands(g, put, land, n + 1);
  const o = how === 'self' ? put(g, name) : (put(g, name), put(g, 'Grizzly Bears'));
  if (how === 'target') g.pilot.chooseTargets = undefined;
  const src = g.bf.find(x => x.def.name === name);
  const r = activate(g, src, /regenerate/i);
  o.damage = 1; o.attacking = true; o.tapped = false;
  const gone = g.destroy(o);
  check(`${name}: regeneration shield on ${o.def.name} (${r}): destroy replaced, healed (damage 0), tapped, out of combat`, r === true && !gone && o.zone === 'battlefield' && o.tapped && !o.damage && !o.attacking, { r, gone, z: o.zone, d: o.damage });
  void t;
}
{ // a spell: Regenerate on a creature, then lethal damage (704.5g) heals instead of destroying
  const { t, g, put } = pod(['Regenerate', 'Grizzly Bears'], [], []);
  lands(g, put, 'Forest', 2); const b = put(g, 'Grizzly Bears');
  castHand(g, 'Regenerate');
  b.damage = 3; g.dirty(); g.sba(); resolveAll(t);
  check('Regenerate: lethal damage on Grizzly Bears is healed by regeneration (state-based destruction replaced)', b.zone === 'battlefield' && !b.damage && b.tapped, { z: b.zone, d: b.damage });
}
{ // Knight of the Holy Nimbus: "If this creature would be destroyed, regenerate it." (no shield needed)
  const { t, g, op, put } = pod(['Knight of the Holy Nimbus'], ['Murder'], []);
  const k = put(g, 'Knight of the Holy Nimbus'); k.damage = 1;
  const gone = g.destroy(k);
  check('Knight of the Holy Nimbus: destroyed → regenerated: healed and tapped', !gone && k.zone === 'battlefield' && !k.damage && k.tapped, { z: k.zone, d: k.damage });
  void t; void op;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('firebending (702.189): whenever it attacks, add N {R}; the mana lasts until end of combat');
for (const [name, n] of [['Azula, On the Hunt', 2], ['Zuko, Exiled Prince', 3], ['Uncle Iroh', 1]]) {
  const { t, g, put } = pod([name], ['Grizzly Bears'], ['Grizzly Bears']);
  const o = put(g, name); g.you.pool.length = 0;
  const pool = attack(t, g, [o]);
  check(`${name}: attacking adds ${'{R}'.repeat(n)} during combat; emptied after combat`, pool.filter(c => c === 'R').length === n && !g.you.pool.includes('R'), { pool, after: g.you.pool });
}
{ // Ozai, the Phoenix King: firebending 4, and its own "If you would lose unspent mana, that mana becomes red instead" keeps it
  const { t, g, put } = pod(['Ozai, the Phoenix King'], ['Grizzly Bears'], ['Grizzly Bears']);
  const o = put(g, 'Ozai, the Phoenix King'); g.you.pool.length = 0;
  const pool = attack(t, g, [o]);
  check('Ozai, the Phoenix King: firebending 4 adds {R}{R}{R}{R}; kept after combat by its own replacement', pool.filter(c => c === 'R').length === 4 && g.you.pool.filter(c => c === 'R').length === 4, { pool, after: g.you.pool });
}
for (const [name, setup, want] of [
  ['Firebending Student', (g, put, o) => { o.counters = { '+1/+1': 2 }; g.dirty(); }, 3],
  ['Sun Warriors', (g, put) => { put(g, 'Grizzly Bears'); put(g, 'Hill Giant'); }, 3],
  ['Zuko, Firebending Master', g => { g.you.pcounters = Object.assign({}, g.you.pcounters, { experience: 2 }); }, 2],
]) {
  const { t, g, put } = pod([name, 'Grizzly Bears', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']);
  const o = put(g, name); setup(g, put, o); g.you.pool.length = 0;
  const pool = attack(t, g, [o]);
  check(`${name}: firebending X = ${want} as it attacks`, pool.filter(c => c === 'R').length === want, pool);
}
{ // the person's seat: the mana is the person's (the attacker's controller), the other seats get none
  const { t, g, op, op2, put } = pod(['Zuko, Exiled Prince'], ['Grizzly Bears'], ['Grizzly Bears'], { human: true });
  const o = put(g, 'Zuko, Exiled Prince'); for (const x of t.games) x.you.pool.length = 0;
  let others = null;
  const pool = attack(t, g, [o], () => { others = [op.you.pool.length, op2.you.pool.length]; });
  check('person\'s seat: Zuko, Exiled Prince attacks: {R}{R}{R} in the person\'s pool, none for the other seats (WHO)', pool.filter(c => c === 'R').length === 3 && others && others[0] === 0 && others[1] === 0, { pool, others });
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('saddle (702.171): tap other creatures with total power N or more, as a sorcery; saddled until end of turn');
for (const [name, need, riders] of [['District Mascot', 1, ['Grizzly Bears']], ['Bulwark Ox', 1, ['Grizzly Bears']], ['Seraphic Steed', 4, ['Grizzly Bears', 'Hill Giant']], ['Trained Arynx', 2, ['Grizzly Bears']], ['Dracosaur Auxiliary', 3, ['Grizzly Bears', 'Hill Giant']]]) {
  const { t, g, put } = pod([name, 'Grizzly Bears', 'Hill Giant'], [], []);
  const m = put(g, name), rs = riders.map(r => put(g, r));
  // T54: Trained Arynx / Dracosaur Auxiliary: the data's own "Saddle N" activated record goes (Game#saddle runs the keyword)
  check(`${name}: no spelled-out "Saddle" activated copy`, !(m.def.activated || []).some(r => /^saddle\b/i.test(String(r.a.text || ''))), (m.def.activated || []).map(r => r.a.text));
  check(`${name}: saddle ${need} is read (Game#saddleOf)`, g.saddleOf(m) === need, g.saddleOf(m));
  const weak = need > 2 ? g.saddle(m, [rs[0]]) : null;
  if (need > 2) check(`${name}: riders with power ${g.crewPower(rs[0])} < ${need} are refused`, weak === false && !g.isSaddled(m));
  g.phase = 'combat';
  check(`${name}: not outside a main phase (sorcery speed)`, g.saddle(m, rs) === false);
  g.phase = 'main1';
  check(`${name}: saddled; the riders are tapped; the Mount is not`, g.saddle(m, rs) === true && g.isSaddled(m) && rs.every(r => r.tapped) && !m.tapped);
  t.games[0].turnKey = 'y4'; t.round = (t.round || 0) + 1;
  check(`${name}: no longer saddled on a later turn`, !g.isSaddled(m));
}
{ // "attacks while saddled": Seraphic Steed makes an Angel only when saddled
  for (const sad of [true, false]) {
    const { t, g, put } = pod(['Seraphic Steed', 'Hill Giant', 'Gray Ogre'], ['Grizzly Bears'], []);
    const m = put(g, 'Seraphic Steed'), a = put(g, 'Hill Giant'), b = put(g, 'Gray Ogre');
    if (sad) g.saddle(m, [a, b]);
    attack(t, g, [m]);
    const angels = g.bf.filter(o => o.def.name === 'Angel' || /angel/i.test(o.def.name)).length;
    check(`Seraphic Steed: attacks ${sad ? 'saddled → an Angel token' : 'unsaddled → no token'}`, angels === (sad ? 1 : 0), angels);
  }
}
{ // the AI saddles a Mount with a "while saddled" ability, tapping creatures that could not attack anyway
  const { t, g, put } = pod(['District Mascot', 'Grizzly Bears'], [], []);
  const m = put(g, 'District Mascot'), b = put(g, 'Grizzly Bears'); b.sick = true;
  g.pilot.saddle(g);
  check('AI seat: District Mascot is saddled with the summoning-sick Grizzly Bears', g.isSaddled(m) && b.tapped);
  void t;
}
{ // the person's seat: saddle is offered as a sorcery-speed action (live/legal.js), not while the stack holds something
  const { t, g, put } = pod(['Bulwark Ox', 'Grizzly Bears'], [], [], { human: true });
  const m = put(g, 'Bulwark Ox'); put(g, 'Grizzly Bears');
  const acts = LEGAL.legalActions ? LEGAL.legalActions(g) : LEGAL.actions(g);
  const sa = acts.find(a => a.ability === 'saddle');
  check('person\'s seat: "Saddle Bulwark Ox (saddle 1)" is a legal sorcery-speed action', !!sa && sa.speed === 'sorcery' && sa._.obj === m, acts.map(a => a.label));
  g.saddle(m, [g.bf.find(o => o.def.name === 'Grizzly Bears')]);
  const acts2 = LEGAL.legalActions ? LEGAL.legalActions(g) : LEGAL.actions(g);
  check('person\'s seat: once saddled, not offered again this turn', !acts2.some(a => a.ability === 'saddle'));
  void t;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('discover (701.57): exile from the top until a nonland card with mana value N or less; cast it free or put it into your hand; the rest to the bottom');
function discoverRow(name, how, top, want, human, ans) {
  const { t, g, put } = pod([name, 'Gray Ogre', 'Craw Wurm'].concat(top), [], [], { human, ans });
  lands(g, put, 'Forest', 8); lands(g, put, 'Mountain', 4);
  const lib = g.you.library, tops = top.map(n => lib.find(o => o.def.name === n));
  const rest = lib.filter(o => !tops.includes(o));
  lib.length = 0; lib.push(...tops, ...rest);
  const n0 = lib.length;
  how(g, put, t);
  resolveAll(t);
  return { g, t, n0 };
}
for (const [name, how, n] of [
  ['Trumpeting Carnosaur', (g, put) => { put(g, 'Trumpeting Carnosaur'); }, 5],
  ["Etali's Favor", (g, put) => { put(g, 'Gray Ogre'); const r = castHand(g, "Etali's Favor"); if (!r.info) console.log('    (Etali\'s Favor not castable)'); }, 3],
  ['Hidden Nursery', (g, put) => { const l = put(g, 'Hidden Nursery'); activate(g, l, /discover/i); }, 4],
  ['Daring Discovery', g => { const r = castHand(g, 'Daring Discovery'); if (!r.info) console.log('    (Daring Discovery not castable)'); }, 4],
]) {
  // top: two lands, a card too big (Craw Wurm, 6), then Hill Giant (4) or Grizzly Bears (2)
  const hitName = n >= 4 ? 'Hill Giant' : 'Grizzly Bears';
  const top = ['Plains', 'Craw Wurm', hitName].filter((x, i, a) => a.indexOf(x) === i);
  const { g, t } = discoverRow(name, how, top.filter(x => x !== 'Plains'), null);
  const hit = g.bf.find(o => o.def.name === hitName && o.castFree !== undefined) || g.bf.find(o => o.def.name === hitName);
  const wurm = g.you.library.find(o => o.def.name === 'Craw Wurm');
  check(`${name}: discover ${n}: ${hitName} cast without paying (on the battlefield); Craw Wurm (MV 6) to the bottom`, !!hit && !!wurm && g.you.library.indexOf(wurm) === g.you.library.length - 1, { hit: !!hit, wurmAt: wurm && g.you.library.indexOf(wurm), len: g.you.library.length });
  void t;
}
{ // Monstrous Vortex: discover X, X = the creature spell's mana value
  const { g } = discoverRow('Monstrous Vortex', (g, put) => { put(g, 'Monstrous Vortex'); const w = g.you.library.find(o => o.def.name === 'Craw Wurm'); g.move(w, 'hand'); castHand(g, 'Craw Wurm'); }, ['Hill Giant', 'Air Elemental'], null);
  check('Monstrous Vortex: casting Craw Wurm (power 6, MV 6) discovers 6: Hill Giant cast free', !!g.bf.find(o => o.def.name === 'Hill Giant'), g.bf.map(o => o.def.name));
}
{ // Chimil: the data spells discover out (exile until, cast or hand, the rest to the bottom)
  const { g } = discoverRow('Chimil, the Inner Sun', (g, put) => { const c = put(g, 'Chimil, the Inner Sun'); const rec = c.def.triggers[0]; g.queue.push({ src: c, rec, evt: {} }); }, ['Craw Wurm', 'Hill Giant'], null);
  check('Chimil: discover 5 at end step: Hill Giant cast free, Craw Wurm to the bottom', !!g.bf.find(o => o.def.name === 'Hill Giant') && g.you.library[g.you.library.length - 1].def.name === 'Craw Wurm', g.bf.map(o => o.def.name));
}
{ // the person's seat: asked whether to cast it; "no" puts it into the hand (701.57a)
  const { g, t } = discoverRow('Trumpeting Carnosaur', (g, put) => { put(g, 'Trumpeting Carnosaur'); }, ['Hill Giant'], null, true, { may_cast: false });
  const h = t.games[0];
  check('person\'s seat: discover 5, declines to cast Hill Giant → it goes to the hand', g.you.hand.some(o => o.def.name === 'Hill Giant') && !g.bf.some(o => o.def.name === 'Hill Giant'), { hand: g.you.hand.map(o => o.def.name) });
  void h;
}
{ // "you may discover X, where X is that creature's toughness" (Pantlaza): the person is asked first (runList, read/optional.js)
  for (const yes of [true, false]) {
    const { g } = discoverRow('Pantlaza, Sun-Favored', (g, put) => { put(g, 'Pantlaza, Sun-Favored'); }, ['Craw Wurm', 'Hill Giant'], null, true, { may: yes, may_cast: true });
    const giant = g.bf.some(o => o.def.name === 'Hill Giant');
    check(`person's seat: Pantlaza enters (toughness 4); ${yes ? 'discovers 4: Hill Giant cast free' : 'declines: nothing exiled'}`, yes ? giant : (!giant && !g.you.exile.length), { giant, exile: g.you.exile.map(o => o.def.name) });
  }
}
{ // the person's seat: says yes → cast free
  const { g } = discoverRow('Trumpeting Carnosaur', (g, put) => { put(g, 'Trumpeting Carnosaur'); }, ['Hill Giant'], null, true, { may_cast: true });
  check('person\'s seat: discover 5, casts Hill Giant without paying', g.bf.some(o => o.def.name === 'Hill Giant'));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('exhaust (702.177): activate each exhaust ability only once (per object, 400.7)');
for (const [name, land, n, re] of [['Mai, Jaded Edge', 'Mountain', 3, /exhaust/i], ['Jeong Jeong, the Deserter', 'Mountain', 3, /exhaust/i], ['Rocketeer Boostbuggy', 'Mountain', 3, /exhaust/i]]) {
  const { t, g, put } = pod([name], [], []);
  lands(g, put, land, n * 2 + 2);
  const o = put(g, name);
  const r1 = activate(g, o, re);
  const counters = JSON.stringify(o.counters || {});
  const r2 = activate(g, o, re);
  check(`${name}: the exhaust ability once (${r1}); a second activation is refused (${r2})`, r1 === true && r2 === 'not activatable', { r1, r2, counters });
  g.move(o, 'hand'); g.move(o, 'battlefield'); o.sick = false; g.flush();
  for (const l of g.bf.filter(x => x.def.isLand)) l.tapped = false;
  const r3 = activate(g, o, re);
  check(`${name}: after leaving and returning it is a new object: activatable again (${r3})`, r3 === true, r3);
  void t;
}
{ // Draconautics Engineer: two exhaust abilities, each once
  const { t, g, put } = pod(['Draconautics Engineer'], [], []);
  lands(g, put, 'Mountain', 8);
  const o = put(g, 'Draconautics Engineer');
  const recs = o.def.activated.filter(r => /exhaust/i.test(String(r.a.text || '')) || (r.a.rd && r.a.rd.exhaust));
  const a1 = g.activatable(o, recs[0]); if (a1) { g.activate(o, recs[0], a1); resolveAll(t); }
  const b1 = recs[1] && g.activatable(o, recs[1]);
  check('Draconautics Engineer: using one exhaust ability leaves the other available', !!a1 && !!b1 && !g.activatable(o, recs[0]), { n: recs.length, a1: !!a1, b1: !!b1 });
}
{ // the person's seat: the exhaust ability is listed once, not after use
  const { t, g, put } = pod(['Mai, Jaded Edge'], [], [], { human: true });
  lands(g, put, 'Mountain', 4); const o = put(g, 'Mai, Jaded Edge');
  const list = () => (LEGAL.legalActions ? LEGAL.legalActions(g) : LEGAL.actions(g)).filter(a => a.card && a.card.name === 'Mai, Jaded Edge' && a.type === 'activate');
  const before = list().length;
  activate(g, o, /exhaust/i);
  check('person\'s seat: Mai\'s exhaust ability offered before, not after it was activated', before >= 1 && list().length === 0, { before, after: list().length });
  void t;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('gift (702.174): promise an opponent a gift as you cast it; that opponent gets it first (instants/sorceries) or as it enters (permanents)');
function giftRow(spell, opts) {
  opts = opts || {};
  const { t, g, op, op2, put, H } = pod([spell, 'Grizzly Bears', 'Hill Giant'], ['Grizzly Bears', 'Gray Ogre', 'Chimil, the Inner Sun'], ['Grizzly Bears'], { human: opts.human, ans: opts.ans });
  lands(g, put, 'Island', 5); lands(g, put, 'Swamp', 5); lands(g, put, 'Forest', 3); lands(g, put, 'Plains', 3); lands(g, put, 'Mountain', 2);
  put(op, 'Gray Ogre'); put(op2, 'Grizzly Bears');   // targets for the spells' own effects (chosen as they are cast)
  if (spell === 'Wear Down') put(op, 'Chimil, the Inner Sun');   // (house22: "destroy target artifact or enchantment" needs one to be cast at all, 601.2c)
  if (opts.setup) opts.setup({ t, g, op, op2, put });
  if (!opts.human) { g.pilot.chooseGift = () => opts.promise !== false; g.pilot.chooseGiftOpp = (h, opps) => opps.find(p => p.game === (opts.to === 2 ? op2 : op)) || opps[0]; }
  const snap = h => ({ hand: h.you.hand.length, fish: h.bf.filter(o => /fish/i.test(o.def.name)).length, oct: h.bf.filter(o => /octopus/i.test(o.def.name)).length, xt: h.you.extraTurns || 0 });
  const b = [op, op2].map(snap);
  const r = castHand(g, spell);
  const a = [op, op2].map(snap);
  return { t, g, op, op2, b, a, r, H };
}
for (const [spell, kind, key, setup] of [
  ['Wear Down', 'card', 'hand', null],
  ['Into the Flood Maw', 'fish', 'fish', null],
  ['Parting Gust', 'fish', 'fish', null],
  ['Octomancer', 'octopus', 'oct', null],
  ['Scrapshooter', 'card', 'hand', null],
  ['Perch Protection', 'turn', 'xt', null],
]) {
  const x = giftRow(spell, { to: 2, setup });
  const got = x.a[1][key] - x.b[1][key], other = x.a[0][key] - x.b[0][key];
  check(`${spell}: gift ${kind} promised to seat 3: seat 3 gets it, seat 2 does not (WHO)`, !!x.r.info && got === 1 && other === 0, { info: !!x.r.info, got, other, b: x.b, a: x.a });
  const y = giftRow(spell, { to: 2, promise: false, setup });
  const got2 = y.a[1][key] - y.b[1][key] + y.a[0][key] - y.b[0][key];
  check(`${spell}: no promise: no gift`, !!y.r.info && got2 === 0, got2);
}
{ // the person promises the gift and picks the opponent (human.js chooseGift / chooseGiftOpp)
  const x = giftRow('Wear Down', { human: true, ans: { gift: true, 'targets:player': q => ({ choose: [q.options[q.options.length - 1].key] }) } });
  const asked = x.H.asked.map(q => q.what + (q.purpose ? ':' + q.purpose : ''));
  check('person\'s seat: Wear Down: asked to promise and to whom; the chosen (last) opponent draws, the other does not', asked.includes('gift') && x.a[1].hand - x.b[1].hand === 1 && x.a[0].hand === x.b[0].hand, { asked, b: x.b, a: x.a });
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('power-up ("Power-up — cost: effect": activate each power-up ability only once; reduce the cost by its mana cost if it entered this turn)');
// T54: Molly Hayes / Extremis Elite / Bold Biochemist: the data files the reminder as the ability's cost words (cost.other):
// it is the keyword's rule, not a cost to pay (read/activated.js leaves no unread)
const LAND = { 'Serpent Specialist': 'Forest', 'Bold Biochemist': 'Island' };
for (const [name, cost, mc, n] of [['Serpent Specialist', 4, 1, 2], ['Loki Laufeyson', 5, 2, 2], ['Volcanic Villain', 6, 3, 2], ['Molly Hayes, Runaway', 6, 3, 2], ['Extremis Elite', 5, 2, 2], ['Bold Biochemist', 6, 2, 1]]) {
  const v = defOf(name).rdKw['power-up'];
  check(`${name}: power-up read (${JSON.stringify(v)})`, v && !v.unread && v.n === 1, v);
  { const d = defOf(name), r = d.activated.find(x => /^power-up/i.test(String(x.a.text || ''))); const ra = require('../engine2/sim/read/activated').read(r.a, d);
    check(`${name}: the power-up's cost words are read (no unread; rd.powerup)`, !ra.unread && ra.powerup === true, ra.unread); }
  { // entered this turn: costs its printed cost less its mana cost
    const { t, g, put } = pod([name], [], []);
    lands(g, put, LAND[name] || 'Mountain', cost - mc);
    const o = put(g, name); o.enteredTid = t.turnId();
    const rec = o.def.activated.find(r => /^power-up/i.test(String(r.a.text || '')));
    const info = g.activatable(o, rec);
    const total = info ? info.cost.generic + info.cost.pips.length : null;
    check(`${name}: entered this turn: the power-up costs ${cost - mc} (${cost} less its mana value ${mc}) and is paid with ${cost - mc} lands`, total === cost - mc, { total });
    if (info) { g.activate(o, rec, info); resolveAll(t); }
    check(`${name}: ${n} +1/+1 counters; a second activation is refused`, ((o.counters || {})['+1/+1'] || 0) === n && !g.activatable(o, rec), o.counters);
    g.move(o, 'hand'); g.move(o, 'battlefield'); o.sick = false; g.flush(); o.enteredTid = 'earlier';
    lands(g, put, LAND[name] || 'Mountain', mc); for (const l of g.bf.filter(x => x.def.isLand)) l.tapped = false;
    const i2 = g.activatable(o, rec);
    check(`${name}: a new object (left and came back, 400.7) may power up again; not entered this turn: the full ${cost}`, !!i2 && i2.cost.generic + i2.cost.pips.length === cost, i2 && i2.cost);
  }
}
{ // the person's seat: offered once
  const { t, g, put } = pod(['Serpent Specialist'], [], [], { human: true });
  lands(g, put, 'Forest', 4); const o = put(g, 'Serpent Specialist');
  const list = () => (LEGAL.legalActions ? LEGAL.legalActions(g) : LEGAL.actions(g)).filter(a => a.card && a.card.name === 'Serpent Specialist' && a.type === 'activate');
  const before = list().length;
  activate(g, o, /^power-up/i);
  check('person\'s seat: Serpent Specialist\'s power-up offered before, not after it was activated', before >= 1 && list().length === 0, { before, after: list().length });
  void t;
}
for (const name of ['Hulk, Gamma Goliath', 'Wonder Man, Hollywood Hero', 'Kang the Conqueror']) {
  const v = defOf(name).rdKw['power-up'];
  // (T326: Hulk's cut, Wonder Man's extra time and Kang's extra-turn ban are played now: rows in sim-part-t326-test.js)
  check(`${name}: its line about power-up abilities is read`, !!(v && !v.unread && v.n === 1), v);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nwarp (702.185a): cast for the warp cost, exiled at the next end step (delayed trigger), castable from exile on a later turn');
const LIVE = require('../engine2/live/legal');
const endStep = (t, g) => { g.runAt(g.endStep); resolveAll(t); };
for (const [name, land, warp] of [['Exalted Sunborn', 'Plains', 2], ['Weftstalker Ardent', 'Mountain', 1], ['Starfield Shepherd', 'Plains', 2], ['Bygone Colossus', 'Plains', 3]]) {
  check(`${name}: the reader has its warp cost`, (defOf(name).rdKw.warp || {}).n === 1, defOf(name).rdKw.warp);
  for (const who of ['AI', 'person']) {
    const { t, g, put } = pod([name].concat(Array(9).fill(land)), [], [], { human: who === 'person' });
    lands(g, put, land, warp);
    const o = g.you.library.find(x => x.def.name === name); g.move(o, 'hand');
    const info = LIVE.quietly(g, () => LIVE.altInfo(g, o, 'warp'));
    check(`${who}: ${name} offered for its warp cost (${warp} mana)`, !!info && info.cost.generic + info.cost.pips.length === warp, info && info.cost);
    if (!info) continue;
    const cast = Object.assign({}, info); delete cast.sac;
    g.cast(o, cast); resolveAll(t);
    check(`${who}: ${name} enters; a spell was warped this turn (702.185c)`, o.zone === 'battlefield' && t.warped === t.turnId(), o.zone);
    const stack = []; const run0 = t.run.bind(t); t.run = function () { if (t.stack && t.stack.length) stack.push(...t.stack.map(x => String(x.text || x.label || ''))); return run0(); };
    endStep(t, g); t.run = run0;
    check(`${who}: at the end step it is exiled by a delayed trigger`, o.zone === 'exile' && !!o.warpedAt, { zone: o.zone });
    const sameTurn = who === 'person' ? LIVE.legalActions(g).some(a => a.card && a.card.name === name) : !!g.castable(o, 'exile');
    check(`${who}: not castable from exile the same turn`, !sameTurn);
    g.turnSeq++; t.round = (t.round || 0) + 1;
    lands(g, put, land, Math.max(0, (defOf(name).mv || 0) - warp)); for (const l of g.bf) l.tapped = false;
    const later = who === 'person' ? LIVE.legalActions(g).some(a => a.card && a.card.name === name) : !!g.castable(o, 'exile');
    check(`${who}: castable from exile on a later turn`, later, { mark: o.warpedAt, now: g.turnMark(), ok: g.exilePlayable(o), c: !!g.castable(o, 'exile') });
  }
}
{ // flickered before the end step: a new object (400.7), the delayed trigger does nothing
  const { t, g, put } = pod(['Weftstalker Ardent', 'Mountain'], [], []);
  lands(g, put, 'Mountain', 1);
  const o = g.you.library.find(x => x.def.name === 'Weftstalker Ardent'); g.move(o, 'hand');
  const info = LIVE.quietly(g, () => LIVE.altInfo(g, o, 'warp')); const c = Object.assign({}, info); delete c.sac;
  g.cast(o, c); resolveAll(t); g.move(o, 'exile'); g.move(o, 'battlefield'); g.flush();
  endStep(t, g);
  check('Weftstalker Ardent left and returned before the end step: it stays on the battlefield (400.7)', o.zone === 'battlefield');
}
{ // e2: Timeline Culler, "You may cast this card from your graveyard using its warp ability" (read/cost.js castSelf via 'warp')
  const v = defOf('Timeline Culler').rdKw.warp; check('Timeline Culler: warp {B}, pay 2 life read; the graveyard line too (castSelfVia warp)', !!v && !v.unread && v.cost === '{B}' && v.life === 2 && defOf('Timeline Culler').castSelfVia === 'warp', v);
  for (const who of ['AI', 'person']) {
    const { t, g, put } = pod(['Timeline Culler'].concat(Array(5).fill('Swamp')), [], [], { human: who === 'person' });
    lands(g, put, 'Swamp', 1);
    const o = g.you.library.find(x => x.def.name === 'Timeline Culler'); g.move(o, 'graveyard');
    const offered = who === 'person' ? LIVE.legalActions(g).some(a => a.card && a.card.name === 'Timeline Culler') : true;
    const info = LIVE.quietly(g, () => LIVE.altInfo(g, o, 'warp'));
    check(`${who}: from the graveyard, offered for its warp cost ({B} and 2 life)`, offered && !!info && info.cost.pips.length === 1 && info.cost.generic === 0 && info.cost.life === 2, info && info.cost);
    check(`${who}: not for its mana cost from the graveyard`, !g.castable(o, 'hand'));
    if (!info) continue;
    const life0 = g.you.life, cast = Object.assign({}, info); delete cast.sac; cast.liveMode = 'warp';
    g.cast(o, cast); resolveAll(t);
    check(`${who}: it enters; 2 life paid`, o.zone === 'battlefield' && g.you.life === life0 - 2, [o.zone, g.you.life]);
    endStep(t, g);
    check(`${who}: exiled at the end step (warp), castable from exile on a later turn`, o.zone === 'exile' && !!o.warpedAt && !g.castable(o, 'exile'), o.zone);
  }
  const { g, put } = pod(['Timeline Culler', 'Swamp'], [], []); lands(g, put, 'Swamp', 1);
  const o = g.you.library.find(x => x.def.name === 'Timeline Culler'); g.move(o, 'exile');
  check('Timeline Culler in exile (not warped out): no warp from there', !LIVE.quietly(g, () => LIVE.altInfo(g, o, 'warp')));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nearthbend (701.66a): target land you control, chosen on the stack; a 0/0 land creature with haste, N +1/+1 counters; returns tapped when it dies or is exiled');
const p1 = o => ((o.counters || {})['+1/+1'] || 0);
const ebLands = g => g.bf.filter(o => o.def.isLand && p1(o) > 0);
for (const [name, n, how] of [['Earthbending Lesson', 4, 'cast'], ['Badgermole Cub', 1, 'enters'], ['Bumi, Unleashed', 4, 'enters'], ['Dai Li Agents', 2, 'enters'], ["Bumi's Feast Lecture", 2, 'cast']]) {
  const { t, g, put } = pod([name].concat(Array(6).fill('Forest')), [], []);
  lands(g, put, 'Forest', 6);
  if (how === 'cast') { g.you.pool = g.you.pool || []; castHand(g, name); } else { put(g, name); resolveAll(t); }
  const eb = ebLands(g), tot = eb.reduce((a, o) => a + p1(o), 0), l = eb[0];
  const ch = l && g.chars(l);
  check(`${name}: ${n} +1/+1 counter${n === 1 ? '' : 's'} on land${how === 'enters' ? ' (its enters trigger)' : ''}, once (the reminder's pieces are not run again)${name === "Bumi's Feast Lecture" ? ': X = twice the Foods you control (read/amount.js)' : ''}`, tot === n, { tot, lands: eb.map(o => o.def.name + ':' + p1(o)) });
  check(`${name}: that land is a creature with haste and still a land, power ${p1(l || {})}`, !!l && g.isCreature(l) && ch.keywords.has('haste') && l.def.isLand && ch.power === p1(l), ch && { p: ch.power, kw: [...ch.keywords] });
}
{ // the person's seat: asked which land, while the spell is on the stack; X/N in the prompt
  let onStack = null, pick = null;
  const { t, g, put } = pod(['Earthbending Lesson'].concat(Array(6).fill('Forest')), [], [], { human: true, ans: { targets: q => { if (q.purpose !== 'earthbend') return q.dflt; onStack = (g.you.hand.concat(g.you.library).find(x => x.def.name === 'Earthbending Lesson') || { zone: 'stack' }).zone === 'stack' || !!(t.stack && t.stack.length); pick = q.cands[2]; return [pick]; } } });
  lands(g, put, 'Forest', 5);
  castHand(g, 'Earthbending Lesson');
  check('person\'s seat: asked for the target land as Earthbending Lesson goes on the stack (601.2c), the land picked gets the 4 counters', onStack === true && !!pick && p1(pick) === 4, { onStack, pick: pick && p1(pick) });
}
{ // the target is gone on resolution: the spell does nothing (608.2b), no other land is chosen
  const { t, g, put } = pod(['Earthbending Lesson'].concat(Array(6).fill('Forest')), [], []);
  lands(g, put, 'Forest', 5);
  const o = g.you.library.find(x => x.def.name === 'Earthbending Lesson'); g.move(o, 'hand');
  let tgt = null; const c0 = g.pilot.chooseEarthbendLand; g.pilot.chooseEarthbendLand = (h, cands) => (tgt = c0.call(g.pilot, h, cands));
  const info = g.castable(o, 'hand'); g.cast(o, info); for (const x of t.games) x.flush();
  if (tgt) g.move(tgt, 'graveyard');
  resolveAll(t);
  check('the target land left before resolution: no land gets counters (608.2b)', !!tgt && ebLands(g).length === 0, { tgt: tgt && tgt.def.name, eb: ebLands(g).length });
}
{ // dies: returns tapped by a trigger on the stack
  const { t, g, put } = pod(['Earthbending Lesson', 'Earthbending Lesson'].concat(Array(6).fill('Forest')), [], []);
  lands(g, put, 'Forest', 5); castHand(g, 'Earthbending Lesson');
  const l = ebLands(g)[0];
  const L0 = g.log.length;
  g.destroy ? g.destroy(l) : g.move(l, 'graveyard'); resolveAll(t);
  const seen = g.log.slice(L0).map(x => x.text).filter(x => /triggers \(delayed\)|returns tapped \(earthbent\)/i.test(x));
  check('the earthbent land dies: it returns to the battlefield tapped, a plain land (no counters, not a creature)', !!l && l.zone === 'battlefield' && l.tapped && p1(l) === 0 && !g.isCreature(l), l && { zone: l.zone, tapped: l.tapped });
  check('…by a trigger that used the stack (603.2, the reminder\'s "When it dies")', seen.length === 2 && /triggers \(delayed\)/.test(seen[0]), seen);
  const l2 = l; l2.tapped = false; { const sp = g.you.graveyard.find(x => x.def.name === 'Earthbending Lesson'); if (sp) g.move(sp, 'hand'); } for (const x of g.bf) x.tapped = false; castHand(g, 'Earthbending Lesson');
  const l3 = ebLands(g)[0]; g.move(l3, 'exile'); resolveAll(t);
  check('…and exiled: it returns too (701.66a "dies or is put into exile")', !!l3 && l3.zone === 'battlefield' && l3.tapped);
}
{ // WHO: three seats; seat 2 earthbends its own land; seats 1 and 3 untouched
  const { t, g, op, op2, put } = pod(Array(6).fill('Forest'), ['Earthbending Lesson'].concat(Array(6).fill('Forest')), Array(6).fill('Forest'));
  lands(g, put, 'Forest', 3); lands(op2, put, 'Forest', 3); lands(op, put, 'Forest', 5);
  t.active = op; op.phase = 'main1'; castHand(op, 'Earthbending Lesson');
  check('WHO: seat 2\'s Earthbending Lesson earthbends a land seat 2 controls; seats 1 and 3 have none', ebLands(op).length === 1 && ebLands(g).length === 0 && ebLands(op2).length === 0, [ebLands(g).length, ebLands(op).length, ebLands(op2).length]);
  void t;
}
// e2: now read (sim-part-e2-test.js plays them): Kyoshi's "That land becomes an Island", Toph's "mana spent to cast her",
// Rockalanche's spell (no ability record in the data: cards.js makes one from the printed line), Fatal Fissure's earthbend in
// its "when that creature dies this turn" trigger (read/earthbend.js: the branch's own effects), Earthshape's "that land's power"
// (filter.js ctx.earthLand)
for (const name of ['The Legend of Kyoshi // Avatar Kyoshi', 'Toph, Greatest Earthbender', 'Rockalanche', 'Fatal Fissure', 'Earthshape']) {
  let v = null; try { v = defOf(name).rdKw.earthbend; } catch (_) { v = { unread: 'not in fixture' }; }
  check(`${name}: read (e2)`, !!(v && !v.unread && v.n === 1), v);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nprepared (722.3): enters prepared, becomes prepared, casts a copy of its prepare spell and is unprepared');
const SFY = 'Studious First-Year // Rampant Growth', ABI = 'Abigale, Poet Laureate // Heroic Stanza', KIR = 'Kirol, History Buff // Pack a Punch';
for (const who of ['AI', 'person']) {
  const { t, g, put } = pod([SFY, 'Forest', 'Forest', 'Forest', 'Forest'], [], [], { human: who === 'person' });
  lands(g, put, 'Forest', 2);
  const o = put(g, SFY);
  check(`${who}: Studious First-Year enters prepared (722.3a; its "enters prepared" read, not a words:replacement)`, o.prepared === true && !(defOf(SFY).rdKw.prepared || {}).unread, defOf(SFY).rdKw.prepared);
  const offered = () => LIVE.legalActions(g).some(a => a.ability === 'prepared' && a.card && a.card.name === o.def.name);
  if (who === 'person') check('person\'s seat: "Cast Rampant Growth (prepared …)" is a legal action', offered());
  const lands0 = g.bf.filter(x => x.def.isLand).length;
  g.castPrepared(o); resolveAll(t);
  check(`${who}: the copy of Rampant Growth is cast and resolves (a land onto the battlefield); the creature is unprepared (722.3c)`, g.bf.filter(x => x.def.isLand).length === lands0 + 1 && !o.prepared, { lands: g.bf.filter(x => x.def.isLand).length - lands0, prepared: o.prepared });
  if (who === 'person') check('person\'s seat: no longer offered once unprepared', !offered());
}
{ // becomes prepared: "Whenever you cast a creature spell" (grant_keyword form prepared) — WHO: only its controller's spells
  const { t, g, op, put } = pod([ABI, 'Grizzly Bears', 'Forest', 'Forest'], ['Grizzly Bears', 'Forest', 'Forest'], []);
  const a = put(g, ABI);
  lands(op, put, 'Forest', 2); t.active = op; castHand(op, 'Grizzly Bears');
  check('WHO: an opponent casts a creature spell: Abigale is not prepared (3 seats)', !a.prepared);
  t.active = g; lands(g, put, 'Forest', 2); castHand(g, 'Grizzly Bears');
  check('Abigale: you cast a creature spell: it becomes prepared', a.prepared === true);
}
{ // the data files "becomes prepared" as its reminder (copy_spell 'by'): read and played (e.rdPrep)
  const { t, g, put } = pod([KIR, 'Grizzly Bears'], [], []);
  const k = put(g, KIR); const b = g.you.library.find(x => x.def.name === 'Grizzly Bears'); g.move(b, 'graveyard'); g.flush(); resolveAll(t);
  check('Kirol: before, not prepared', !k.prepared);
  g.move(b, 'hand'); resolveAll(t);
  check('Kirol: a card leaves your graveyard: it becomes prepared (its copy_spell reminder, read)', k.prepared === true && !(defOf(KIR).rdKw.prepared || {}).unread);
}
{ // T8: the data files "this creature becomes prepared" as a transform_flip (read/keyword.js SPECIAL.prepared e.rdPrep)
  const GR = 'Grave Researcher // Reanimate', SS = 'Scheming Silvertongue // Sign in Blood', SG = 'Stensian Sanguinist // Exsanguinate';
  const fire = (t, g, o, k) => { g.queue.push({ src: o, rec: o.def.triggers[k], evt: { obj: o, controller: 'you' } }); resolveAll(t); };
  for (const [n, want] of [[3, true], [2, false]]) {
    const { t, g, put } = pod([GR, 'Hill Giant', 'Memnite', 'Serra Angel'], [], []);
    const o = put(g, GR); for (const c of ['Hill Giant', 'Memnite', 'Serra Angel'].slice(0, n)) put(g, c, 'graveyard');
    for (const c of ['Hill Giant', 'Memnite', 'Serra Angel'].slice(n)) put(g, c, 'exile');
    fire(t, g, o, 0);
    check(`Grave Researcher: upkeep, ${n} creature cards in your graveyard: ${want ? 'becomes prepared' : 'not prepared'}`, !!o.prepared === want && !(defOf(GR).rdKw.prepared || {}).unread, { p: o.prepared, rd: defOf(GR).rdKw.prepared });
  }
  for (const [gain, want] of [[2, true], [1, false]]) {
    const { t, g, put } = pod([SS], [], []);
    const o = put(g, SS); g.gainLife(gain); fire(t, g, o, 0);
    check(`Scheming Silvertongue: second main phase, gained ${gain} life: ${want ? 'becomes prepared' : 'not prepared (603.4)'}`, !!o.prepared === want, o.prepared);
  }
  { const { t, g, put } = pod([SG], [], []);
    const o = put(g, SG); const k = o.def.triggers.findIndex(r => r.a.trigger.event === 'deal_combat_damage');
    check('Stensian Sanguinist: its "becomes prepared" read (two printed lines run together in the data are one)', k >= 0 && !(defOf(SG).rdKw.prepared || {}).unread, defOf(SG).rdKw.prepared);
    fire(t, g, o, k);
    check('  the damage trigger resolves: Stensian Sanguinist becomes prepared', o.prepared === true, o.prepared); }
}
{ // T8: Leech Collector's transform_flip "becomes prepared" is read now (it was parked): played
  const LC = 'Leech Collector // Bloodletting';
  const { t, g, put } = pod([LC], [], []);
  const o = put(g, LC); resolveAll(t);
  check('Leech Collector: read (no longer parked)', !(defOf(LC).rdKw.prepared || {}).unread, defOf(LC).rdKw.prepared);
  g.gainLife(1); resolveAll(t);
  check('  you gain life for the first time this turn: it becomes prepared', o.prepared === true, o.prepared);
}
{ // T39: "{3}, {T}: Target creature becomes prepared." is read now (read/grant_keyword.js rd.target; effects.js prepares the
  // chosen creature, one with a prepare spell, 722.3a): the row that parked it is a played row
  const SW = 'Skycoach Waypoint', LC = 'Leech Collector // Bloodletting';
  check(`${SW}: "Target creature becomes prepared" is read (no longer parked)`, !(defOf(SW).rdKw.prepared || {}).unread, defOf(SW).rdKw.prepared);
  const { t, g, put } = pod([SW, LC, 'Forest'], [], []);
  const w = put(g, SW), lc = put(g, LC); lands(g, put, 'Forest', 3); resolveAll(t); lc.prepared = false;
  const r = activate(g, w, /becomes prepared/i);
  check(`${SW}: activated ({3}, {T}) (${r})`, r === true, r);
  check(`${SW}: ${LC} became prepared`, lc.prepared === true, lc.prepared);
  check(`${SW}: no gaps`, !(g.skips && g.skips.has(SW)), g.skips && [...g.skips.entries()]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
