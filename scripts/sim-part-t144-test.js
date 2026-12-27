#!/usr/bin/env node
'use strict';
// T144: repeat_for_each shapes (cards blocked only by words:repeat_for_each): one target per opponent with each verb,
// at three seats (me, op, op2): who is hit, who gets the token, the person asked. Rows: scripts/fixtures/parts/t144-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const legal = require('../engine2/live/legal');
const FX = require('./fixtures/parts/t144-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : null; return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => (typeof x === 'function' ? x(c) : x === c))); },
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null,
  };
}
function pod(lists, opts) {
  opts = opts || {};
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: i === 0 && opts.human ? makeHumanPilot(stubD(opts.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const lands = (g, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
  return { t, g: t.games, put, lands, asked };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const P = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) { a.sick = false; a.tapped = false; }
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush();
}
module.exports = { pod, check, gaps, P };

const putTop = (g, name) => { const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
const resolveAll = t => { t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };
const names = (g, z) => g.you[z || 'battlefield'] ? g.you[z].map(o => o.def.name) : [];
const onBf = (g, n) => g.bf.filter(o => o.def.name === n && !(o.home && o.home !== g));

// ── Shape 1: "For each opponent, <verb> up to one target creature that player controls" (read/repeat_for_each.js per_opp) ──
console.log('Tri-Sentinel ("When Tri-Sentinel enters, for each opponent, Tri-Sentinel deals 3 damage to up to one target creature that player controls"): one creature of EACH opponent, none of mine');
for (const seat of [0, 1]) {
  const all = ['Tri-Sentinel, Act of Vengeance', 'Raging Goblin', 'Hill Giant', 'Wind Drake'];
  const { t, g, put } = pod([all, all, all]);
  const src = g[seat], o1 = g[(seat + 1) % 3], o2 = g[(seat + 2) % 3];
  const mine = put(src, 'Raging Goblin'); const a = put(o1, 'Hill Giant'); const b = put(o2, 'Wind Drake');
  t.active = src;
  put(src, 'Tri-Sentinel, Act of Vengeance'); resolveAll(t); for (const x of g) x.flush();
  check(`seat ${seat}: each opponent's creature took 3 (both died), my Raging Goblin lives`, a.zone === 'graveyard' && b.zone === 'graveyard' && mine.zone === 'battlefield', [a.def.name, a.zone, b.def.name, b.zone, mine.zone]);
  check(`seat ${seat}: no gap`, !gaps(src, 'Tri-Sentinel, Act of Vengeance').length, gaps(src, 'Tri-Sentinel, Act of Vengeance'));
}
{
  const { t, g, put, asked } = pod([['Tri-Sentinel, Act of Vengeance', 'Raging Goblin'], ['Craw Wurm'], ['Wind Drake']], { human: {} });
  const [me, op, op2] = g; const cw = put(op, 'Craw Wurm'); const wd = put(op2, 'Wind Drake'); put(me, 'Raging Goblin');
  // the person answers Craw Wurm every time it is asked: legal for op's instance only (op2's must be op2's creature)
  let n = 0; me.pilot.chooseAnyTarget = () => { n++; return { obj: cw }; };
  put(me, 'Tri-Sentinel, Act of Vengeance'); resolveAll(t); for (const x of g) x.flush();
  check('the person is asked for each opponent', n >= 2, n);
  check('the person: op Craw Wurm (6/4) took 3 once and lives (op2\'s pick of op\'s creature refused), op2 Wind Drake untouched', cw.zone === 'battlefield' && cw.damage === 3 && wd.zone === 'battlefield' && !wd.damage, [cw.zone, cw.damage, wd.zone]);
}

console.log('Elminster\'s Simulacrum ("For each opponent, you create a token that\'s a copy of up to one target creature that player controls"): one copy of a creature of each opponent, mine');
for (const seat of [0, 2]) {
  const all = ['Elminster\'s Simulacrum', 'Grizzly Bears', 'Hill Giant', 'Wind Drake'];
  const { t, g, put, lands } = pod([all, all, all]);
  const src = g[seat], o1 = g[(seat + 1) % 3], o2 = g[(seat + 2) % 3];
  put(src, 'Grizzly Bears'); put(o1, 'Hill Giant'); put(o2, 'Wind Drake');
  lands(src, 'Island', 8); t.active = src; src.phase = 'main1';
  const es = put(src, 'Elminster\'s Simulacrum', 'hand'); src.cast(es, src.castable(es, 'hand')); resolveAll(t); for (const x of g) x.flush();
  const toks = src.bf.filter(o => o.isToken);
  check(`seat ${seat}: two tokens on the caster's battlefield, copies of Hill Giant and Wind Drake (not of my Grizzly Bears)`, toks.length === 2 && toks.some(o => o.def.name === 'Hill Giant') && toks.some(o => o.def.name === 'Wind Drake'), toks.map(o => o.def.name));
  check(`seat ${seat}: the opponents keep their creatures, no tokens there`, o1.bf.some(o => o.def.name === 'Hill Giant' && !o.isToken) && o2.bf.some(o => o.def.name === 'Wind Drake' && !o.isToken) && !o1.bf.some(o => o.isToken) && !o2.bf.some(o => o.isToken));
  check(`seat ${seat}: no gap`, !gaps(src, 'Elminster\'s Simulacrum').length, gaps(src, 'Elminster\'s Simulacrum'));
}
{
  const all = ['Elminster\'s Simulacrum', 'Grizzly Bears', 'Hill Giant', 'Craw Wurm'];
  const { t, g, put, lands } = pod([all, all, all]);
  const [me, op, op2] = g; put(op, 'Hill Giant'); put(op, 'Craw Wurm'); lands(me, 'Island', 8);
  const es = put(me, 'Elminster\'s Simulacrum', 'hand'); me.cast(es, me.castable(es, 'hand')); resolveAll(t); for (const x of g) x.flush();
  const toks = me.bf.filter(o => o.isToken);
  check('op2 has no creature: exactly one token (a copy of one of op\'s creatures)', toks.length === 1 && ['Hill Giant', 'Craw Wurm'].includes(toks[0].def.name), toks.map(o => o.def.name));
}

console.log('Sontaran General ("Battalion — ... for each opponent, goad up to one target creature that player controls. Those creatures can\'t block this turn"): one creature of each opponent goaded by me');
{
  const all = ['Sontaran General', 'Grizzly Bears', 'Raging Goblin', 'Hill Giant', 'Wind Drake'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  const sg = put(me, 'Sontaran General'), gb = put(me, 'Grizzly Bears'), rg = put(me, 'Raging Goblin');
  const hg = put(op, 'Hill Giant'), wd = put(op2, 'Wind Drake'), mine2 = put(me, 'Hill Giant');
  attackWith(t, me, [[sg, op], [gb, op], [rg, op2]]); resolveAll(t); for (const x of g) x.flush();
  const goaded = o => !!(o.goad && o.goad.by === me);
  check('op\'s Hill Giant and op2\'s Wind Drake are goaded; my own Hill Giant is not', !!goaded(hg) && !!goaded(wd) && !goaded(mine2), [goaded(hg), goaded(wd), goaded(mine2)]);
  check('no gap', !gaps(me, 'Sontaran General').length, gaps(me, 'Sontaran General'));
}
{
  const all = ['Sontaran General', 'Grizzly Bears', 'Raging Goblin', 'Hill Giant', 'Wind Drake'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  const sg = put(me, 'Sontaran General'), gb = put(me, 'Grizzly Bears'), rg = put(me, 'Raging Goblin');
  const hg = put(op, 'Hill Giant'), wd = put(op, 'Wind Drake');
  attackWith(t, me, [[sg, op2], [gb, op2], [rg, op2]]); resolveAll(t); for (const x of g) x.flush();
  const goaded = o => !!(o.goad && o.goad.by === me);
  check('op2 has no creature: exactly one of op\'s two creatures is goaded (op2\'s target is never op\'s)', [hg, wd].filter(goaded).length === 1, [goaded(hg), goaded(wd)]);
}

console.log('Luminate Primordial ("When this creature enters, for each opponent, exile up to one target creature that player controls and that player gains life equal to its power"): each opponent loses a creature and gains ITS power');
for (const seat of [0, 1]) {
  const all = ['Luminate Primordial', 'Grizzly Bears', 'Hill Giant', 'Craw Wurm'];
  const { t, g, put } = pod([all, all, all]);
  const src = g[seat], o1 = g[(seat + 1) % 3], o2 = g[(seat + 2) % 3];
  const mine = put(src, 'Grizzly Bears'), cw = put(o1, 'Craw Wurm'), hg = put(o2, 'Hill Giant');
  const L0 = g.map(x => x.you.life); t.active = src;
  put(src, 'Luminate Primordial'); resolveAll(t); for (const x of g) x.flush();
  const d = g.map((x, i) => x.you.life - L0[i]);
  check(`seat ${seat}: Craw Wurm and Hill Giant exiled, my Grizzly Bears stays`, cw.zone === 'exile' && hg.zone === 'exile' && mine.zone === 'battlefield', [cw.zone, hg.zone, mine.zone]);
  check(`seat ${seat}: Craw Wurm's controller gains 6, Hill Giant's gains 3, I gain nothing`, d[(seat + 1) % 3] === 6 && d[(seat + 2) % 3] === 3 && d[seat] === 0, d);
  check(`seat ${seat}: no gap`, !gaps(src, 'Luminate Primordial').length, gaps(src, 'Luminate Primordial'));
}
{
  const all = ['Luminate Primordial', 'Hill Giant'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g; const hg = put(op, 'Hill Giant'); const L0 = g.map(x => x.you.life);
  put(me, 'Luminate Primordial'); resolveAll(t); for (const x of g) x.flush();
  const d = g.map((x, i) => x.you.life - L0[i]);
  check('op2 has no creature: op2 gains no life, op gains 3', hg.zone === 'exile' && d[1] === 3 && d[2] === 0 && d[0] === 0, d);
}

// ── Shape 2: "For each <qualified> <type> you control, create a token that's a copy of that <type>" (copy_counted) ──
console.log('Multiversal Incursion ("For each nontoken creature you control, create a token that\'s a copy of that creature, except it isn\'t legendary"): mine only, nontoken only, the legendary copy not legendary');
for (const seat of [0, 1]) {
  const all = ['Multiversal Incursion', 'Isamaru, Hound of Konda', 'Grizzly Bears', 'Hill Giant', 'Sol Ring'];
  const { t, g, put, lands } = pod([all, all, all]);
  const src = g[seat], o1 = g[(seat + 1) % 3];
  put(src, 'Isamaru, Hound of Konda'); put(src, 'Grizzly Bears'); put(src, 'Sol Ring'); put(o1, 'Hill Giant');
  lands(src, 'Island', 6); lands(src, 'Mountain', 3); t.active = src; src.phase = 'main1';
  const c = put(src, 'Multiversal Incursion', 'hand'); src.cast(c, src.castable(c, 'hand')); resolveAll(t); for (const x of g) x.flush();
  const toks = src.bf.filter(o => o.isToken), isa = toks.filter(o => o.def.name === 'Isamaru, Hound of Konda');
  check(`seat ${seat}: two tokens (Isamaru, Grizzly Bears), no Sol Ring copy; Isamaru and its copy both stay (copy not legendary)`, toks.length === 2 && isa.length === 1 && toks.some(o => o.def.name === 'Grizzly Bears') && src.bf.filter(o => o.def.name === 'Isamaru, Hound of Konda').length === 2, toks.map(o => o.def.name));
  check(`seat ${seat}: the opponent got no token and its Hill Giant was not copied`, !g.some(x => x !== src && x.bf.some(o => o.isToken)) && !toks.some(o => o.def.name === 'Hill Giant'));
  check(`seat ${seat}: no gap`, !gaps(src, 'Multiversal Incursion').length, gaps(src, 'Multiversal Incursion'));
}

console.log('Oko, the Ringleader (−5: "For each other nonland permanent you control, create a token that\'s a copy of that permanent"): not Oko, not lands, not the opponents\'');
{
  const all = ['Oko, the Ringleader', 'Grizzly Bears', 'Sol Ring', 'Hill Giant'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  const ok = put(me, 'Oko, the Ringleader'); ok.counters = { loyalty: 6 }; put(me, 'Grizzly Bears'); put(me, 'Sol Ring'); put(me, 'Forest'); put(op, 'Hill Giant');
  const rec = me.loyaltyOptions(ok).find(r => r.loyalty === -5);
  me.activateLoyalty(ok, rec); resolveAll(t); for (const x of g) x.flush();
  const toks = me.bf.filter(o => o.isToken).map(o => o.def.name).sort();
  check('tokens: Grizzly Bears and Sol Ring only (no Oko, no Forest, no Hill Giant); Oko at 1 loyalty', JSON.stringify(toks) === '["Grizzly Bears","Sol Ring"]' && ok.counters.loyalty === 1, [toks, ok.counters]);
  check('no tokens for the opponents; no gap', !op.bf.some(o => o.isToken) && !op2.bf.some(o => o.isToken) && !gaps(me, 'Oko, the Ringleader').length, gaps(me, 'Oko, the Ringleader'));
}

console.log('Mirror-Style Master ("Whenever this creature attacks, for each attacking modified creature you control, create a tapped and attacking token that\'s a copy of that creature. Exile those tokens at end of combat")');
{
  const all = ['Mirror-Style Master', 'Grizzly Bears', 'Hill Giant', 'Raging Goblin'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  const ms = put(me, 'Mirror-Style Master'), gb = put(me, 'Grizzly Bears'), hg = put(me, 'Hill Giant'), rg = put(me, 'Raging Goblin');
  gb.counters = { p1p1: 1 }; rg.counters = { p1p1: 1 }; const oh = put(op, 'Hill Giant'); oh.counters = { p1p1: 1 }; me.dirty();
  const L0 = g.map(x => x.you.life);
  attackWith(t, me, [[ms, op], [gb, op], [hg, op2]]);
  resolveAll(t); for (const x of g) x.flush();
  const lines = t.log.map(x => x.text).filter(x => /create a token copy of/.test(x));
  check('attack trigger: a tapped and attacking copy of each attacking modified creature of mine (Mirror-Style Master with its backup counter, Grizzly Bears), not the unmodified Hill Giant nor the non-attacking Raging Goblin', lines.length === 2 && lines.some(x => /Mirror-Style Master/.test(x)) && lines.some(x => /Grizzly Bears/.test(x)), lines);
  check('the copies dealt combat damage to op (the originals 6, the copies more: at least 9 to op) and op2 took 3 from Hill Giant only', L0[1] - op.you.life >= 9 && L0[2] - op2.you.life === 3, g.map((x, i) => L0[i] - x.you.life));
  check('end of combat: the copies are exiled (no tokens left); no gap', !me.bf.some(o => o.isToken) && !gaps(me, 'Mirror-Style Master').filter(x => !/K7c keyword \(backup\)/.test(x)).length, gaps(me, 'Mirror-Style Master'));
}

// ── Shape 3: "<each opponent / that player> faces a villainous choice — A, or B" (read/modal.js 'villain', 701.56) ──
console.log('The Dalek Emperor ("At the beginning of combat on your turn, each opponent faces a villainous choice — That player sacrifices a creature of their choice, or you create a 3/3 black Dalek artifact creature token with menace")');
{
  const all = ['The Dalek Emperor', 'Grizzly Bears', 'Hill Giant'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  put(me, 'The Dalek Emperor'); const mine = put(me, 'Grizzly Bears'); const gb = put(op, 'Hill Giant');
  attackWith(t, me, []); resolveAll(t); for (const x of g) x.flush();
  const notes = t.log.map(x => x.text).filter(x => /chooses: /.test(x));
  const daleks = me.bf.filter(o => o.isToken && /Dalek/.test(o.def.name)).length;
  const opSac = gb.zone === 'graveyard';
  check('each opponent chose once (two choices), the AI op2 with no creature takes the sacrifice (nothing lost)', notes.length === 2 && /sacrifices/.test(notes[1]), notes);
  check('op: either its Hill Giant was sacrificed or I got a Dalek; op2 gave me no Dalek; my own Grizzly Bears untouched', mine.zone === 'battlefield' && (opSac ? daleks === 0 : daleks === 1), [opSac, daleks]);
  check('no tokens for the opponents; no gap', !op.bf.some(o => o.isToken) && !op2.bf.some(o => o.isToken) && !gaps(me, 'The Dalek Emperor').length, gaps(me, 'The Dalek Emperor'));
}
{
  // the person faces op's Dalek Emperor and chooses
  for (const pick of [0, 1]) {
    const all = ['The Dalek Emperor', 'Grizzly Bears', 'Hill Giant'];
    const { t, g, put, asked } = pod([all, all, all], { human: {} });
    const [me, op, op2] = g;
    put(op, 'The Dalek Emperor'); const hg = put(me, 'Hill Giant'); put(op2, 'Grizzly Bears');
    let q = null; const cm = me.pilot.chooseModes; me.pilot.chooseModes = (gg, e, ctx) => { q = e.modes; return [pick]; };
    attackWith(t, op, []); resolveAll(t); for (const x of g) x.flush();
    const daleks = op.bf.filter(o => o.isToken && /Dalek/.test(o.def.name)).length;
    check(`the person is asked (as the player facing it, two options) and picks ${pick ? 'the Dalek' : 'the sacrifice'}: ${pick ? 'Hill Giant stays' : 'Hill Giant sacrificed'}`, !!q && q.legal.length === 2 && q.against && (pick ? hg.zone === 'battlefield' : hg.zone === 'graveyard'), [!!q, hg.zone]);
    check(`pick ${pick}: op's Daleks = ${pick} from me plus op2's choice (0 or 1); I and op2 have no Dalek`, daleks >= pick && daleks <= pick + 1 && !me.bf.some(o => o.isToken) && !op2.bf.some(o => o.isToken), daleks);
  }
}

console.log('Damocles Base, Sword of Kang ("Whenever Damocles Base deals combat damage to a player, that player faces a villainous choice — They sacrifice a nontoken creature of their choice, or they lose 2 life and you draw two cards")');
{
  const all = ['Damocles Base, Sword of Kang', 'Grizzly Bears', 'Hill Giant'];
  const { t, g, put } = pod([all, all, all]);
  const [me, op, op2] = g;
  const db = put(me, 'Damocles Base, Sword of Kang'); const hg = put(op, 'Hill Giant'); const gb2 = put(op2, 'Hill Giant');
  db.crewedKey = me.turnKey; me.dirty();
  const L0 = g.map(x => x.you.life), H0 = me.you.hand.length;
  attackWith(t, me, [[db, op2]]); resolveAll(t); for (const x of g) x.flush();
  const notes = t.log.map(x => x.text).filter(x => /chooses: /.test(x));
  const d = g.map((x, i) => L0[i] - x.you.life);
  check('Damocles Base (crewed, 5 power) hit op2; op2, the player dealt damage, is the one that chooses, once', notes.length === 1 && /P3 chooses/.test(notes[0]), notes);
  check('op2 chose: either lost 2 more (7 in all) and I drew two, or sacrificed its Hill Giant; op untouched', d[1] === 0 && hg.zone === 'battlefield' && ((d[2] === 7 && me.you.hand.length - H0 === 2 && gb2.zone === 'battlefield') || (d[2] === 5 && me.you.hand.length === H0 && gb2.zone === 'graveyard')), [d, me.you.hand.length - H0, gb2.zone]);
  check('no gap', !gaps(me, 'Damocles Base, Sword of Kang').length, gaps(me, 'Damocles Base, Sword of Kang'));
}
{
  const all = ['Damocles Base, Sword of Kang', 'Grizzly Bears', 'Hill Giant'];
  const { t, g, put } = pod([all, all, all], { human: {} });
  const [me, op, op2] = g;
  const db = put(op, 'Damocles Base, Sword of Kang'); const hg = put(me, 'Hill Giant');
  db.crewedKey = op.turnKey; op.dirty();
  let q = null; me.pilot.chooseModes = (gg, e) => { q = e.modes; return [1]; };
  const L0 = g.map(x => x.you.life), H0 = op.you.hand.length, M0 = me.you.hand.length;
  attackWith(t, op, [[db, me]]); resolveAll(t); for (const x of g) x.flush();
  const d = g.map((x, i) => L0[i] - x.you.life);
  check('the person, dealt the damage, is asked and takes "lose 2 life and you draw two": I lose 5 + 2, op (the controller) draws two, my Hill Giant stays, op2 untouched', !!q && q.against && d[0] === 7 && op.you.hand.length - H0 === 2 && me.you.hand.length === M0 && hg.zone === 'battlefield' && d[2] === 0, [!!q, d, op.you.hand.length - H0]);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);   // (a failed check used to print and exit 0)
