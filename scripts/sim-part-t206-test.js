#!/usr/bin/env node
'use strict';
// T206: three faults from Will's live game (logs/playtest/2026-12-13-1259-JYCNVA.log, engine d82e9e41, the person playing
// Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel):
//   1. a "target opponent" trigger of the person's put on the stack by another player's creature dying was given that
//      player as its target without asking (the event's player stood in for the person's choice);
//   2. pass until end of turn (the tabletop's Pass turn) still stopped at every later step of the turn;
//   3. a creature without flying or reach blocked a flyer.
// Cards: scripts/fixtures/parts/t206-cards.json (real rows) and made-up test cards (no DB).
const fs = require('fs');
const path = require('path');
const { playDirect } = require('../engine2/live/driver');
const { emptyModel, applyOp } = require('../engine2/live/protocol');

let passed = 0, failed = 0;
const pending = [];
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ok ${label}`); }
  else { failed++; console.log(`  FAIL ${label}${detail !== undefined ? ` (${JSON.stringify(detail).slice(0, 600)})` : ''}`); }
}
const FIX = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');
const ALL = new Map();
for (const slug of ['krenko-goblins', 'sythis-enchantress', 'talrand-spellslinger']) for (const c of JSON.parse(fs.readFileSync(path.join(FIX, slug + '.json'), 'utf8')).cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const c of require('./fixtures/parts/t206-cards.json').cards) ALL.set(c.name, c);
const real = (name, qty) => { const c = ALL.get(name); if (!c) throw new Error('no fixture row: ' + name); return Object.assign({}, c, { qty: qty || 1, commander: false }); };
function made(s) {
  const card = s.types.map(t => t[0].toUpperCase() + t.slice(1));
  const tl = (s.super || []).concat(card).join(' ') + (s.sub ? ' — ' + s.sub.join(' ') : '');
  const text = s.text != null ? s.text : (s.abilities || []).map(a => a.text).join('\n');
  return { name: s.name, qty: s.qty || 1, commander: !!s.commander,
    row: { name: s.name, type_line: tl, oracle_text: text, mana_cost: s.cost || '', cmc: 0, power: s.pt ? String(s.pt[0]) : null, toughness: s.pt ? String(s.pt[1]) : null, loyalty: null,
      keywords_json: (s.keywords || []).map(k => k.name), layout: 'normal', produced_mana_json: null, color_identity_json: s.colors || [] },
    ir: { layout: 'normal', roles: [], provides: [], faces: [{ face_name: s.name, types: { super: s.super || [], card, sub: s.sub || [] }, mana_cost: s.cost || null, mana_value: 0, colors: s.colors || [],
      pt: s.pt ? { power: String(s.pt[0]), toughness: String(s.pt[1]) } : null, loyalty: null, costs: { additional: [], alternative: [] }, keywords: s.keywords || [], abilities: s.abilities || [], restrictions: [] }] } };
}
const CARDS = {
  cmd: made({ name: 'Test Commander', types: ['creature'], super: ['Legendary'], cost: '{9}', pt: [1, 1], commander: true }),
  bear: made({ name: 'Test Bear', types: ['creature'], cost: '{1}{G}', pt: [2, 2] }),
  ogre: made({ name: 'Test Ogre', types: ['creature'], cost: '{3}{R}', pt: [5, 5] }),
  flyer: made({ name: 'Test Flyer', types: ['creature'], cost: '{2}{U}', pt: [3, 3], keywords: [{ name: 'Flying' }] }),
};
function deckOf(cards, land, n) {
  const list = [CARDS.cmd].concat(cards.map(c => (typeof c === 'string' ? (CARDS[c] ? Object.assign({}, CARDS[c]) : real(c)) : c)));
  list.push(real(land, n || 60));
  return { name: 'test', commander: 'Test Commander', cards: list };
}
function stager(spec) {
  return (T, D) => {
    const last = T.games[T.games.length - 1], setup = last.setup;
    last.setup = function () {
      setup.call(this);
      for (const g of T.games) {
        const s = spec[g.seat]; if (!s) continue;
        const take = (name, zone) => { const o = g.you.library.find(x => x.def.name === name) || g.you.hand.find(x => x.def.name === name); if (!o) throw new Error('stage: no ' + name + ' for seat ' + g.seat); g._remove(o); o.zone = zone; g.you[zone].push(o); if (zone === 'battlefield') { o.sick = false; o.tapped = false; } return o; };
        for (const o of g.you.hand.slice()) { g._remove(o); o.zone = 'library'; g.you.library.push(o); }
        for (const n of s.battlefield || []) take(n, 'battlefield');
        for (const n of s.hand || []) take(n, 'hand');
        if (s.life != null) g.you.life = s.life;
        g.dirty();
      }
      if (spec.after) spec.after(T, D);
    };
  };
}
function scripted(o) {
  const model = emptyModel();
  const A = { ops: [], prompts: [], model, attach(s) { A.send = s; },
    emit(op) { applyOp(model, op); A.ops.push(op); },
    ask(p) { A.prompts.push(p); const a = o.ask ? o.ask(p, A) : null; return a === undefined ? null : a; },
    next(ctx) { const e = o.turn ? o.turn(ctx, A) : null; return e || { type: ctx.kind === 'turn' ? 'pass' : 'done' }; } };
  return A;
}
function scenario(human, ai, spec, person, cfg) {
  let T = null, D = null;
  const st = stager(spec);
  const A = scripted(person);
  const res = playDirect(Object.assign({ human, opponents: [].concat(ai), seed: 11, humanSeat: 0, maxTurns: 6, onTable: (t, d) => { T = t; D = d; A.T = t; st(t, d); } }, cfg || {}), A);
  return { res, A, T, D };
}
const SEPH = 'Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel';
const playerAsk = p => p.kind === 'choose' && (p.options || []).length && p.options.every(o => o.kind === 'player');

console.log("1. the person's \"target opponent\" trigger from another player's creature dying asks which opponent");
{
  const asked = [];
  const { T, A } = scenario(deckOf([SEPH], 'Forest'), [deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest')],
    { 0: { battlefield: [SEPH] }, 1: { battlefield: ['Test Bear'] }, 2: { battlefield: ['Test Bear'] }, 3: { battlefield: ['Test Bear'], life: 40 } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.done) return null; A.done = true;
        for (const s of [1, 2]) { const h = A.T.games[s], b = h.bf.find(o => o.def.name === 'Test Bear'); if (b) h.sacrifice(b); }
        return null; },
      ask(p) { if (playerAsk(p)) { asked.push(p.options.map(o => o.key)); return { choose: ['player:3'] }; } return null; } }, { maxTurns: 1 });
  check('asked once for each of the two triggers', asked.length === 2, asked);
  check('the eliminated / the person never offered; the three opponents offered', asked.every(k => k.join() === 'player:1,player:2,player:3' || k.slice().sort().join() === 'player:1,player:2,player:3'), asked);
  const trig = A.ops.filter(o => o.type === 'trigger' && o.seat === 0).map(o => (o.targets || []).map(x => x.key).join());
  check('both triggers target seat 3 (the person\'s pick), not the player whose creature died', trig.length === 2 && trig.every(k => k === 'player:3'), trig);
  check('seat 3 lost 2 life, the person gained 2', T.games[3].you.life === 38 && T.games[0].you.life === 42, T.games.map(g => g.you.life));
}

console.log('1b. an eliminated opponent is never offered as the target');
{
  const asked = [];
  const { T, A } = scenario(deckOf([SEPH], 'Forest'), [deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest')],
    { 0: { battlefield: [SEPH] }, 1: { battlefield: ['Test Bear'] }, 2: { battlefield: ['Test Bear'] }, 3: { battlefield: ['Test Bear'] } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.done) return null; A.done = true;
        A.T.games[2].you.life = 0; A.T.games[2].dirty();
        const h = A.T.games[1], b = h.bf.find(o => o.def.name === 'Test Bear'); h.sacrifice(b);
        return null; },
      ask(p) { if (playerAsk(p)) { asked.push(p.options.map(o => o.key).sort().join()); return { choose: ['player:3'] }; } return null; } }, { maxTurns: 1 });
  check('seat 2 is out of the game', !!T.games[2].eliminated);
  check('asked with seats 1 and 3 only', asked.length >= 1 && asked.every(k => k === 'player:1,player:3'), asked);
}

console.log('2a. END TURN in the first main phase ends the turn: the second main phase is not asked (24 Dec)');
{
  // The tabletop sends two things for END TURN: the answer to the open question (pass until end of turn) and a settings
  // event. They arrive in either order; with the settings event second it used to hand the second main phase back.
  const run = (late, main) => {
    const asked = []; let queued = null;
    const A = scripted({ turn(ctx) {
      if (ctx.kind !== 'turn' || ctx.round !== 1) return null;
      asked.push(ctx.phase);
      if (ctx.phase !== 'main1') return null;
      if (late) queued = [{ type: 'settings', passUntil: 'end_of_turn', ...(main ? { main: true } : {}) }];
      return { type: 'pass', until: 'end_of_turn' };
    } });
    A.poll = () => { const q = queued; queued = null; return q || []; };
    playDirect({ human: deckOf(['bear'], 'Forest'), opponents: [deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest')], seed: 11, humanSeat: 0, maxTurns: 1 }, A);
    return asked;
  };
  check('the answer alone: main 1 asked, main 2 not', run(false, false).join() === 'main1', run(false, false));
  check('the settings event after the answer (as the tabletop sends it): main 2 still not asked', run(true, true).join() === 'main1', run(true, true));
  check('an older table\'s settings event (no `main`) after the answer: main 2 still not asked', run(true, false).join() === 'main1', run(true, false));
  // END TURN pressed while nothing is asked, early in the person's own turn: neither main phase is asked
  const idle = main => {
    const asked = []; let T = null, sent = false;
    const A = scripted({ turn(ctx) { if (ctx.kind === 'turn' && ctx.round === 1) asked.push(ctx.phase); return null; } });
    A.poll = () => { if (sent || !T || !T.active || T.active.seat !== 0) return []; sent = true; return [{ type: 'settings', passUntil: 'end_of_turn', ...(main ? { main: true } : {}) }]; };
    playDirect({ human: deckOf(['bear'], 'Forest'), opponents: [deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest'), deckOf(['bear'], 'Forest')], seed: 11, humanSeat: 0, maxTurns: 1, onTable: t => { T = t; } }, A);
    return { asked, sent };
  };
  const yes = idle(true), no = idle(false);
  check('END TURN before the main phase (`main`): no main phase asked', yes.sent && yes.asked.length === 0, yes);
  check('pass-until-end-of-turn without `main` (from a window): the main phases are still theirs', no.sent && no.asked.join() === 'main1,main2', no);
}

console.log('2. Pass turn: a priority question reached after Pass turn was pressed is passed until end of turn');
{
  const { TabletopAdapter } = require('../lib/playtest/tabletop-adapter');
  const run = async passing => {
    let asked = 0;
    const fake = { stopped: false, passing, stops: { mine: [], theirs: [] }, gate: async () => {}, mapActions: () => [], waitFor: async () => { asked++; return { reply: { pass: true } }; } };
    const r = await TabletopAdapter.prototype.ask.call(fake, { kind: 'priority', text: "Seat 2's upkeep. You have priority.", legal: [{ type: 'cast' }], pool: [] });
    return { r, asked };
  };
  pending.push((async () => {
    const on = await run(true), off = await run(false);
    check('passing on: not asked, answered pass until end of turn', on.asked === 0 && on.r && on.r.type === 'pass' && on.r.until === 'end_of_turn', on);
    check('passing off: asked as before', off.asked === 1 && off.r && off.r.type === 'pass' && !off.r.until, off);
  })().catch(e => check('adapter ask ran', false, e.message)));
}

console.log('3. a creature without flying or reach can not block a flyer (printed, the transformed back face, Maha on the field)');
{
  const sim = require('../engine2/sim');
  const { Table } = require('../engine2/sim/table');
  const sdeck = names => ({ name: 'T', commander: 'Krenko, Mob Boss', cards: [real('Krenko, Mob Boss')].concat(names.map(n => real(n, 4)), [real('Mountain', 40)]) });
  const build = theirs => {
    const seats = [sdeck(['Maha, Its Feathers Night', SEPH]), sdeck(['Scute Swarm'].concat(theirs || []))].map((d, i) => ({ deck: sim.loadDeck(d), name: 'P' + i, pilot: sim.makePilot({ interaction: 'fire' }) }));
    const t = new Table(seats, { rng: sim.mulberry32(3), trace: true });
    for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; }
    t.active = t.games[0];
    const [g, h] = t.games;
    const put = (G, n) => { const o = ['library', 'hand'].map(z => G.you[z].find(x => x.def.name === n)).find(Boolean); G.move(o, 'battlefield'); G.flush(); o.sick = false; o.tapped = false; return o; };
    return { t, g, h, put };
  };
  const blocksOf = (t, g, h, atts, bl) => {
    h.pilot.chooseBlocks = () => new Map(atts.map((a, k) => [a, [bl[k]]]));
    const opp = g.opps.find(p => p.game === h);
    const out = t.declareBlocks(g, new Map(atts.map(a => [a, opp])));
    return atts.map(a => (out.get(a) ? out.get(a).blockers.length : 0));
  };
  {
    const { t, g, h, put } = build();
    const fl = put(g, SEPH), ss = [put(h, 'Scute Swarm'), put(h, 'Scute Swarm')];
    check('the front face (no flying) can be blocked by Scute Swarm', t.canBlock(h, ss[0], g, fl));
    g.transform(fl); g.flush();
    check('the transformed back face has flying', g.chars(fl).keywords.has('flying'), [...g.chars(fl).keywords]);
    check('the back face can not be blocked by Scute Swarm', !t.canBlock(h, ss[0], g, fl));
    const maha = put(g, 'Maha, Its Feathers Night');
    check("Maha's printed flying: Scute Swarm can not block it (with Maha's base toughness 1 on the field)", !t.canBlock(h, ss[1], g, maha) && h.chars(ss[1]).toughness === 1, h.chars(ss[1]).toughness);
    check('the AI\'s declared blocks of both flyers by Scute Swarms are refused', blocksOf(t, g, h, [fl, maha], ss).join() === '0,0', blocksOf(t, g, h, [fl, maha], ss));
  }
  {
    // the live game: Rhys controlled Eldrazi Monument ("Creatures you control ... have flying"), so its Scute Swarms could block
    const { t, g, h, put } = build(['Eldrazi Monument']);
    const maha = put(g, 'Maha, Its Feathers Night'), ss = put(h, 'Scute Swarm'); put(h, 'Eldrazi Monument');
    check('with Eldrazi Monument Scute Swarm has flying and may block Maha (the live game\'s block was legal)', h.chars(ss).keywords.has('flying') && t.canBlock(h, ss, g, maha), [...h.chars(ss).keywords]);
  }
}

Promise.all(pending).then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
