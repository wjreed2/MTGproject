#!/usr/bin/env node
'use strict';
// engine2/live — live-play driver tests (no DB/network; wired into `npm test`).
//
// The person's seat is a real engine seat (a HumanGame): the engine runs the rules for it, the
// person only states intents and answers prompts. These tests prove:
//   1. whole games with a "legal random" person (every intent and answer drawn from what the
//      prompt or the legal-actions list offers, sometimes something illegal, sometimes a change
//      made by hand), many seeds: no throws, every game ends, engine invariants hold, the op
//      stream replays every seat's public zones, hand and library sizes and life at every turn,
//      no hidden card is named in a public op or a prompt, private ops are the person's only;
//   2. the AI pilots never look at the person's hand or library: with those cards' identities
//      scrambled whenever an AI pilot is deciding, every game plays out identically;
//   3. specific rules cases: an unaffordable cast and a sorcery at instant speed are refused, an
//      illegal block is refused and asked again, the person counters an AI spell, their ETB
//      trigger asks for its target, attack taxes are asked, planeswalkers can be attacked, crew,
//      the manual-resolution hatch, elimination with the AIs playing on, player counters;
//   4. priority windows: only where the person could act; pass-until-end-of-turn; stops;
//   5. the worker path gives the same stream; batch simulation is untouched.
//
// LIVE_POOL=<dir of deck snapshots> LIVE_GAMES=<n> runs the random games over a larger pool.
//
// The whole-game batches (sections 1, 1b and 2) are most of the run time, and each game depends
// only on its own number. So they are dealt out to LIVE_SHARDS child processes (default: one per
// CPU, at most 6), game i going to child i % LIVE_SHARDS, while this process runs sections 3-7.
// The children's counts are added up and checked here, after the other sections. The games and
// the checks are the same as in one process; LIVE_SHARDS=1 runs everything in this process, in
// the order of the sections.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { fork } = require('child_process');
const sim = require('../engine2/sim');

// A child process is given LIVE_SHARD=k/n: it plays its share of the whole games, sends the counts
// to the parent and ends.
const SHARD = process.env.LIVE_SHARD ? process.env.LIVE_SHARD.split('/').map(Number) : null;
const SHARDS = SHARD ? 1 : Math.max(1, Math.floor(+process.env.LIVE_SHARDS) || Math.min(os.availableParallelism(), 6));
const mine = i => !SHARD || i % SHARD[1] === SHARD[0];
// Adds two processes' counts: numbers add, lists join, objects add key by key.
function addCounts(a, b) {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (typeof a === 'number') return a + b;
  if (Array.isArray(a)) return a.concat(b);
  const out = Object.assign({}, a);
  for (const k of Object.keys(b)) out[k] = addCounts(a[k], b[k]);
  return out;
}

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 600)}` : ''}`); }
}
const FIX = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');
const fixture = slug => JSON.parse(fs.readFileSync(path.join(FIX, slug + '.json'), 'utf8'));
const fixtures = ['krenko-goblins', 'sythis-enchantress', 'talrand-spellslinger'].map(fixture);
const pool = process.env.LIVE_POOL
  ? fs.readdirSync(process.env.LIVE_POOL).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(process.env.LIVE_POOL, f), 'utf8')))
  : fixtures;

// Batch traces before anything of engine2/live is loaded.
const batchPod = [pool[0], pool[1 % pool.length], pool[2 % pool.length], pool[0]];
const batchBefore = [1, 2].map(seed => sim.tracePod(batchPod, { seed }).lines.join('\n'));

const { playDirect, LIVE_CAPS } = require('../engine2/live/driver');
const { makeRandomHuman, makeReasonableHuman } = require('../engine2/live/fake-adapter');
const { runLive } = require('../engine2/live/worker');
const { modelSeat, emptyModel, applyOp } = require('../engine2/live/protocol');
const { keyOf } = require('../engine2/live/stream');
const { pickOpponents, bracketOf } = require('../engine2/live/opponents');
const { loadDeck } = require('../engine2/sim/run');

// ── the engine's public state, read independently of the stream ─────────────
function engineSeat(T, s) {
  const g = T.games[s], counters = o => { const c = {}; for (const k of Object.keys(o.counters || {}).sort()) if (o.counters[k]) c[k] = o.counters[k]; return c; };
  // (a foretold card lies face down in exile: public as "foretold card"; a curse is attached to the player it enchants)
  const card = (o, bf) => ({ key: keyOf(o), name: o.zone === 'exile' && o.foretold ? 'foretold card' : o.def.name, tapped: bf ? !!o.tapped : false, counters: bf ? counters(o) : {},
    attachedTo: bf ? (o.attachedTo ? keyOf(o.attachedTo) : o.pacifies && o.pacifies.zone === 'battlefield' ? keyOf(o.pacifies) : o.enchantsPlayer && o.enchantsPlayer.seat != null && !o.enchantsPlayer.eliminated ? 'player:' + o.enchantsPlayer.seat : null) : null });
  const zones = {};
  for (const z of ['battlefield', 'graveyard', 'exile', 'command']) zones[z] = g.you[z].filter(o => !(o.stolen && z === 'exile' && o.stolen.held)).map(o => card(o, z === 'battlefield'));
  zones.stack = T.stack.filter(it => it.kind === 'spell' && !it.copy && it.g === g && it.obj.zone === 'stack').map(it => card(it.obj, false));
  zones.phased = (g.phased || []).filter(o => o.zone === 'phased').map(o => card(o, false));
  for (const z in zones) zones[z].sort((a, b) => (a.key < b.key ? -1 : 1));
  return { life: g.you.life, poison: g.you.poison || 0, hand: g.you.hand.length, library: g.you.library.length, zones };
}
function firstDiff(a, b, p) {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = firstDiff(a[k], b[k], p + '.' + k); if (d) return d; } }
  return `${p}: stream ${JSON.stringify(a).slice(0, 200)} vs engine ${JSON.stringify(b).slice(0, 200)}`;
}
// A basic land's name is also a land type ("whenever a player taps an Island"): not a card leaking. Names the person holds
// themselves may appear in their private ops and prompts.
const BASICS = new Set(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Wastes']);
const STEP_ORDER = ['untap', 'upkeep', 'draw', 'main1', 'combat', 'attackers', 'blockers', 'damage', 'end_combat', 'main2', 'end', 'cleanup'];
const SEEN_ZONES = new Set(['battlefield', 'graveyard', 'exile', 'command', 'stack']);
const minus = (a, b) => new Set([...a].filter(n => !b.has(n)));
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Engine invariants: every card in exactly one zone of one seat, its `zone` field agreeing; life totals are numbers. */
function invariants(T) {
  const seen = new Map(), bad = [];
  for (const g of T.games) {
    if (g.eliminated) continue;
    if (!Number.isFinite(g.you.life)) bad.push(`seat ${g.seat} life ${g.you.life}`);
    for (const z of ['battlefield', 'graveyard', 'exile', 'command', 'hand', 'library']) for (const o of g.you[z]) {
      if (seen.has(o)) bad.push(`${o.def.name} in seat ${seen.get(o)} and seat ${g.seat} ${z}`);
      seen.set(o, g.seat + ':' + z);
      if (o.zone !== z && !(z === 'exile' && o.stolen)) bad.push(`${o.def.name} listed in ${z} but zone=${o.zone}`);
    }
  }
  return bad;
}

/**
 * One game with every check wired in. `make(opts)` builds the person (fake-adapter). Returns { result, problems[], A, T, D, turns, prompts }.
 */
function checkedGame(human, opponents, seed, humanSeat, make, cfg, adapterOpts) {
  const problems = [], publicEver = new Set(), promptsSeen = [];
  let T = null, D = null, turns = 0, passEotTurn = null, stepAt = null;
  const opsSeen = {};
  const note = p => { if (problems.length < 6) problems.push(p); };
  const names = () => {
    const hidden = new Set(), mine = new Set();
    for (const g of T.games) {               // eliminated seats too: what was public stays public
      for (const z of ['battlefield', 'graveyard', 'exile', 'command']) for (const o of g.you[z]) if (!(z === 'exile' && o.foretold)) publicEver.add(o.def.name);
    }
    for (const it of T.stack) if (it.obj && it.obj.def) publicEver.add(it.obj.def.name);
    for (const g of T.games) {
      // (an AI seat that left: its cards are gone. The person's own hand stays theirs to see: the stream may still say it after they
      // are out, an op made before the loss and sent after it, r: seed 1086, "Your hand: ... Sol Ring" at -74 life)
      if (g.eliminated && !g.isHuman) continue;
      for (const z of ['hand', 'library']) for (const o of g.you[z]) if (!BASICS.has(o.def.name)) (g.isHuman ? mine : hidden).add(o.def.name);
      // face down (morph, manifest) or foretold: hidden as surely as a card in hand
      for (const o of g.you.battlefield.concat(g.you.exile)) { const real = o.faceDown ? o.faceDown.def.name : o.zone === 'exile' && o.foretold ? o.def.name : null; if (real && !BASICS.has(real)) (g.isHuman ? mine : hidden).add(real); }
    }
    for (const it of T.stack) if (it.obj && it.obj.faceDown) (it.g.isHuman ? mine : hidden).add(it.obj.faceDown.def.name);
    return { hidden, mine };
  };
  // Names the reader may see are cut out of the text first (longest first: "Bonehoard Dracosaur" is not "Bonehoard").
  const leaks = (json, set, mine) => { let text = json; for (const n of [...publicEver, ...(mine || [])].sort((a, b) => b.length - a.length)) text = text.split(n).join(''); return [...set].filter(n => !publicEver.has(n) && new RegExp('(^|[^A-Za-z])' + esc(n) + '($|[^A-Za-z])').test(text)); };
  const A = make(Object.assign({ seat: humanSeat, seed }, adapterOpts || {}, {
    onOp(op) {
      if (!T) return;
      const { hidden, mine } = names();
      // An ability activated from a hidden zone (ninjutsu, cycling, channel) is announced: its source is public from then on.
      if ((op.type === 'ability' || op.type === 'trigger') && op.card && op.card.name) publicEver.add(op.card.name);
      // A reveal shows its cards to everyone (Chaos Warp, explore, a dig): public from then on.
      if (op.type === 'reveal') for (const c of op.cards || []) if (c.name) publicEver.add(c.name);
      if ((op.type === 'move' || op.type === 'cast') && op.to && !['hand', 'library', 'gone'].includes(op.to)) for (const c of op.cards || [op.card]) if (c.name) publicEver.add(c.name);
      // (a face-down card's `real` is the adapter's own, to find the physical card; it is never said or shown — the rest of the op is checked)
      const seen = JSON.stringify(op, (k, v) => (k === 'real' ? undefined : v));
      if (op.private) {
        if (op.seat !== humanSeat) note(`seed ${seed} private op for seat ${op.seat}: ${op.text}`);
        for (const n of leaks(seen, minus(hidden, mine), mine)) note(`seed ${seed} private op ${op.seq} names an AI's hidden card "${n}": ${op.text}`);
      } else {
        for (const n of leaks(seen, new Set([...hidden, ...mine]))) note(`seed ${seed} op ${op.seq} names hidden card "${n}": ${op.text}`);
      }
      if (op.type === 'turn') passEotTurn = null;
      if (op.type === 'turn' || op.type === 'game_over') {
        turns++;
        for (const g of T.games) {
          if (g.eliminated) continue;
          const d = firstDiff(modelSeat(A.model, g.seat), engineSeat(T, g.seat), `seat ${g.seat}`);
          if (d) note(`seed ${seed} before op ${op.seq} (${op.text}): ${d}`);
        }
        for (const b of invariants(T)) note(`seed ${seed} invariant: ${b}`);
      }
      if (op.type === 'step') {
        // Steps of one turn come in rules order (combat may repeat; a seat out mid-turn stops early).
        const i = STEP_ORDER.indexOf(op.step);
        if (i < 0) note(`seed ${seed} unknown step ${op.step}`);
        else if (op.step !== 'untap' && stepAt && stepAt.seat === op.seat && i <= stepAt.i && !(op.step === 'combat' && stepAt.i >= STEP_ORDER.indexOf('combat'))) note(`seed ${seed} step ${op.step} after ${STEP_ORDER[stepAt.i]} in one turn`);
        if (op.step === 'untap') { if (stepAt && stepAt.i < STEP_ORDER.indexOf('cleanup') && !T.games[stepAt.seat].eliminated && !opsSeen.outThisTurn) note(`seed ${seed} turn ended at ${STEP_ORDER[stepAt.i]} without cleanup`); opsSeen.outThisTurn = false; }
        stepAt = { seat: op.seat, i };
      }
      if (op.type === 'eliminated') opsSeen.outThisTurn = true;
      opsSeen[op.type] = (opsSeen[op.type] || 0) + 1;
      if (op.type === 'attack') for (const a of op.attackers) if (!a.target || a.defender == null) note(`seed ${seed} attack op without a target: ${op.text}`);
    },
    onAsk(p) {
      promptsSeen.push(p);
      if (!T) return;
      const { hidden, mine } = names();
      for (const n of leaks(JSON.stringify(p), minus(hidden, mine), mine)) note(`seed ${seed} prompt ${p.kind} names an AI's hidden card "${n}": ${p.text}`);
      if (p.default === undefined) note(`seed ${seed} prompt ${p.kind} has no default`);
      if (p.kind === 'priority') {
        if (!p.legal.length && !p.forced) note(`seed ${seed} priority offered with nothing to do: ${p.text}`);
        if (passEotTurn) note(`seed ${seed} priority after "pass until end of turn": ${p.text}`);
      }
    },
    onAnswer(p, a) { if (p.kind === 'priority' && a && a.until === 'end_of_turn') passEotTurn = true; },
    onNext(ctx, ev) { if (ev && ev.until === 'end_of_turn') passEotTurn = true; },
  }));
  let result = null;
  // A card that passes through a public zone between two checkpoints (discarded, then returned to hand) was seen by everyone.
  // (a card foretold goes to exile face down: not seen)
  const seeMoves = t => { for (const g of t.games) { const mv = g.move, cast = g.cast; let foretelling = null;
    g.cast = function (o, info) { foretelling = info && info.mode === 'foretell_exile' ? o : null; try { return cast.apply(this, arguments); } finally { foretelling = null; } };
    g.move = function (o) { const was = o && o.zone; const r = mv.apply(this, arguments); if (o && o.def && o !== foretelling && !(o.zone === 'exile' && o.foretold) && (SEEN_ZONES.has(was) || SEEN_ZONES.has(o.zone))) publicEver.add(o.def.name); return r; }; } };
  try { result = playDirect(Object.assign({ human, opponents, seed, humanSeat, maxTurns: 30, onTable: (t, d) => { T = t; D = d; seeMoves(t); } }, cfg || {}), A); }
  catch (e) { problems.unshift(`seed ${seed} threw: ${e.stack.split('\n').slice(0, 5).join(' | ')}`); }
  return { result, problems, A, T, D, turns, prompts: promptsSeen, opsSeen };
}

// ── 1. whole games ───────────────────────────────────────────────────────────
const T0 = Date.now();
function randomGames() {
const tally = { opTypes: {}, unread: {}, prompts: {}, steps: {}, stack: {}, refused: 0, gaps: 0, autopass: 0, skips: 0, attackPw: 0, ops: 0, humanWins: 0, events: 0 };
{
  const N = +(process.env.LIVE_GAMES || 200);
  let threw = 0, unfinished = 0, streamBad = 0, turns = 0;
  const bad = [];
  for (let i = 0; i < N; i++) {
    if (!mine(i)) continue;
    const seed = 1000 + i;
    const human = pool[i % pool.length];
    const others = pool.length > 1 ? pool.filter(d => d !== human) : pool;
    const opponents = [0, 1, 2].map(k => others[(i + k) % others.length]);
    const r = checkedGame(human, opponents, seed, i % 4, makeRandomHuman);
    if (!r.result) threw++;
    else {
      tally.ops += r.result.ops; if (r.result.humanWon) tally.humanWins++; if (!r.result.reason) unfinished++;
      for (const k in r.result.prompts) tally.prompts[k] = (tally.prompts[k] || 0) + r.result.prompts[k];
      tally.refused += r.result.refused; tally.gaps += r.result.gaps.length;
    }
    for (const p of r.prompts) if (p.kind === 'priority') { if (p.reason === 'step') tally.steps[p.step] = (tally.steps[p.step] || 0) + 1; else tally.stack[p.item + (p.source === r.result?.humanSeat ? ':own' : ':ai')] = (tally.stack[p.item + (p.source === (i % 4) ? ':own' : ':ai')] || 0) + 1; }
    for (const p of r.prompts) if (p.kind === 'attackers') tally.attackPw += p.defenders.some(d => d.kind === 'planeswalker') ? 1 : 0;
    tally.events += r.A.events.length; turns += r.turns;
    for (const k in r.opsSeen) if (k !== 'outThisTurn') tally.opTypes[k] = (tally.opTypes[k] || 0) + r.opsSeen[k];
    if (r.result) for (const u of r.result.unread) { tally.unread[u.kind] = (tally.unread[u.kind] || 0) + 1; if (!u.name || !u.reason || !(u.count > 0) || !('oracle_id' in u) || !('text' in u)) { streamBad++; bad.push(`seed ${seed} malformed unread row ${JSON.stringify(u)}`); } }
    if (r.problems.length) { streamBad++; bad.push(...r.problems.slice(0, 2)); }
  }
  return { tally, threw, unfinished, streamBad, turns, bad };
}
}
function randomReport({ tally, threw, unfinished, streamBad, turns, bad }) {
  const N = +(process.env.LIVE_GAMES || 200);
  console.log('live games — a legal random person against three AI seats');
  console.log(`    ${N} games in ${((Date.now() - T0) / 1000).toFixed(1)}s${SHARDS > 1 ? ` (in ${SHARDS} processes, alongside the other sections)` : ''}, ${tally.ops} ops, ${turns} turns checked, ${tally.events} intents, ${tally.refused} refused, person won ${tally.humanWins}`);
  console.log(`    prompts ${JSON.stringify(tally.prompts)}`);
  console.log(`    priority at steps ${JSON.stringify(tally.steps)}, on the stack ${JSON.stringify(tally.stack)}`);
  check(`${N} games run to the end without throwing`, threw === 0 && unfinished === 0, bad.filter(b => /threw/.test(b)).slice(0, 3).join(' || ') || `${unfinished} unfinished`);
  check('every turn: the stream replays every seat (the person\'s too), invariants hold, nothing hidden is named, private ops are the person\'s, every prompt has a default', streamBad === 0, `${streamBad} games: ` + bad.slice(0, 4).join(' || '));
  check('the person is asked at every kind of choice (mulligan, targets, yes/no, attackers, blocks, priority)', ['mulligan', 'choose', 'yesno', 'attackers', 'blocks', 'priority'].every(k => tally.prompts[k] > 0), tally.prompts);
  check('priority windows open on AI spells and triggers and at empty-stack steps', (tally.stack['spell:ai'] || 0) > 0 && (tally.stack['trigger:ai'] || 0) > 0 && ['upkeep', 'end'].every(s => tally.steps[s] > 0), { steps: tally.steps, stack: tally.stack });
  check('…and are skipped where the person could do nothing', (tally.prompts.priority_skip || 0) > (tally.prompts.priority || 0), { skipped: tally.prompts.priority_skip, asked: tally.prompts.priority });
  check('illegal intents are refused (with a reason), not thrown', tally.refused > 0, tally.refused);
  console.log(`    op types ${JSON.stringify(tally.opTypes)}`);
  console.log(`    not-read rows by kind ${JSON.stringify(tally.unread)}`);
  check('every step of every turn is an op, in rules order; triggers, abilities, resolutions, combat damage, P/T and damage are ops', ['step', 'trigger', 'ability', 'resolve', 'combat_damage', 'pt', 'damage', 'attack', 'blocks'].every(k => tally.opTypes[k] > 0), tally.opTypes);
  check('the not-read list is produced (engine skips, by-hand changes), each row { oracle_id, name, text, reason, count }', (tally.unread.skip || 0) > 0 && (tally.unread.by_hand || 0) > 0, tally.unread);
}

// ── 1b. a reasonable person sometimes wins ───────────────────────────────────
function reasonableGames() {
  const N = +(process.env.LIVE_REASONABLE || 24);
  let wins = 0, threw = 0, bad = [];
  for (let i = 0; i < N; i++) {
    if (!mine(i)) continue;
    const human = pool[i % pool.length], others = pool.length > 1 ? pool.filter(d => d !== human) : pool;
    const r = checkedGame(human, [0, 1, 2].map(k => others[(i + k) % others.length]), 5000 + i, i % 4, makeReasonableHuman);
    if (!r.result) threw++; else if (r.result.humanWon) wins++;
    if (r.problems.length) bad.push(...r.problems.slice(0, 1));
  }
  return { wins, threw, bad };
}
function reasonableReport({ wins, threw, bad }) {
  const N = +(process.env.LIVE_REASONABLE || 24);
  console.log('a reasonable person');
  console.log(`    ${N} games: the person won ${wins}`);
  check('reasonable games run clean', threw === 0 && !bad.length, bad.slice(0, 3));
  check('a reasonable person can win', wins > 0, wins);
}

// ── 2. the AI pilots do not look at the person's hidden cards ───────────────
function scrambleGames() {
  const N = +(process.env.LIVE_SCRAMBLE || 16);
  const altDefs = loadDeck(fixtures[2]).unique.filter(d => !d.isLand).concat(loadDeck(fixtures[1]).unique.filter(d => !d.isLand));
  const run = (i, scramble) => {
    const human = pool[i % pool.length], others = pool.length > 1 ? pool.filter(d => d !== human) : pool;
    const texts = [];
    const A = makeRandomHuman({ seed: 7000 + i, onOp: op => { if (!op.private) texts.push(op.type + '|' + op.text); } });
    let on = false, saved = null;
    const hs = i % 4;
    const swap = H => { saved = new Map(); for (const o of H.you.hand.concat(H.you.library)) { saved.set(o, o.def); o.def = altDefs[(o.id * 7) % altDefs.length]; } };
    const unswap = () => { for (const [o, d] of saved) o.def = d; saved = null; };
    const onTable = (T, D) => {
      if (!scramble) return;
      const H = T.games[hs];
      const outside = fn => function () { const was = on; if (was) { unswap(); on = false; } try { return fn.apply(this, arguments); } finally { if (was) { swap(H); on = true; } } };
      const inside = fn => function () { const did = !on; if (did) { swap(H); on = true; } try { return fn.apply(this, arguments); } finally { if (did) { unswap(); on = false; } } };
      // Inside an AI pilot's decision: scrambled. Inside anything the engine, the table, the stream or the person's pilot does: real.
      for (const g of T.games) {
        for (let p = Object.getPrototypeOf(g); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) for (const k of Object.getOwnPropertyNames(p)) {
          if (k === 'constructor' || Object.prototype.hasOwnProperty.call(g, k + '__w')) continue;
          const d = Object.getOwnPropertyDescriptor(p, k);
          if (d && typeof d.value === 'function' && !Object.prototype.hasOwnProperty.call(g, k)) { g[k] = outside(d.value); g[k + '__w'] = true; }
        }
        for (const k of Object.keys(g)) if (typeof g[k] === 'function' && !k.endsWith('__w') && !g[k + '__w']) { g[k] = outside(g[k]); g[k + '__w'] = true; }
        if (!g.isHuman) for (const k of Object.keys(g.pilot)) if (typeof g.pilot[k] === 'function') g.pilot[k] = inside(g.pilot[k]);
        else for (const k of Object.keys(g.pilot)) if (typeof g.pilot[k] === 'function') g.pilot[k] = outside(g.pilot[k]);
      }
      for (const k of ['run', 'push', 'settle', 'collect', 'declareBlocks', 'payTax', 'discardInstead', 'payAttackTax', 'eliminate', 'counter', 'canBlock', 'attackTax', 'locked']) if (typeof T[k] === 'function') T[k] = outside(T[k]);
      for (const k of ['sync', 'flush', 'onNote', 'push']) D.S[k] = outside(D.S[k].bind(D.S));
    };
    const r = playDirect({ human, opponents: [0, 1, 2].map(k => others[(i + k) % others.length]), seed: 7000 + i, humanSeat: hs, maxTurns: 25, onTable }, A);
    return { texts, r };
  };
  let same = 0, diff = [];
  for (let i = 0; i < N; i++) {
    if (!mine(i)) continue;
    const a = run(i, false), b = run(i, true);
    const k = a.texts.findIndex((t, j) => t !== b.texts[j]);
    if (k < 0 && a.texts.length === b.texts.length) same++; else diff.push({ i, at: k, plain: a.texts[k], scrambled: b.texts[k] });
  }
  return { same, diff };
}
function scrambleReport({ same, diff }) {
  const N = +(process.env.LIVE_SCRAMBLE || 16);
  console.log("no peeking — the person's hand and library scrambled while an AI pilot decides");
  check(`${N} games play out identically with the person's hidden cards scrambled during every AI decision`, same === N, diff.slice(0, 2));
}

// ── the whole-game batches: here, or dealt out to child processes ────────────
const playBatches = () => ({ random: randomGames(), reasonable: reasonableGames(), scramble: scrambleGames() });
const reportBatches = b => { randomReport(b.random); reasonableReport(b.reasonable); scrambleReport(b.scramble); };
if (SHARD) return process.send(playBatches(), () => process.exit(0));
let batches = null;
if (SHARDS === 1) reportBatches(playBatches());
else {
  batches = Promise.all(Array.from({ length: SHARDS }, (_, k) => new Promise((resolve, reject) => {
    const child = fork(__filename, [], { env: Object.assign({}, process.env, { LIVE_SHARD: k + '/' + SHARDS }), silent: true });
    let counts = null;
    child.stdout.resume();
    child.stderr.pipe(process.stderr);
    child.on('message', m => { counts = m; });
    child.on('error', reject);
    child.on('exit', (code, signal) => counts ? resolve(counts) : reject(new Error(`whole-game process ${k + 1} of ${SHARDS} ended without its counts (${signal || 'exit ' + code})`)));
  }))).then(parts => parts.reduce(addCounts));
  batches.catch(() => {});   // reported where it is awaited, at the end
}

// ── 3. specific cases, on a 1-v-1 or 4-seat table set up by hand ─────────────
console.log('rules cases');
const ALL = new Map();
for (const fx of fixtures) for (const c of fx.cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
const real = (name, qty) => Object.assign({}, ALL.get(name), { qty: qty || 1, commander: false });
/** A card made up for a test: { name, types, sub?, cost, pt?, loyalty?, keywords?, abilities?, text? }. */
function made(s) {
  const card = s.types.map(t => t[0].toUpperCase() + t.slice(1));
  const tl = (s.super || []).concat(card).join(' ') + (s.sub ? ' — ' + s.sub.join(' ') : '');
  const text = s.text != null ? s.text : (s.abilities || []).map(a => a.text).join('\n');
  return { name: s.name, qty: s.qty || 1, commander: !!s.commander,
    row: { name: s.name, type_line: tl, oracle_text: text, mana_cost: s.cost || '', cmc: 0, power: s.pt ? String(s.pt[0]) : null, toughness: s.pt ? String(s.pt[1]) : null, loyalty: s.loyalty != null ? String(s.loyalty) : null,
      keywords_json: (s.keywords || []).map(k => k.name), layout: 'normal', produced_mana_json: null, color_identity_json: s.colors || [] },
    ir: s.noIR ? null : { layout: 'normal', roles: [], provides: [], faces: [{ face_name: s.name, types: { super: s.super || [], card, sub: s.sub || [] }, mana_cost: s.cost || null, mana_value: 0, colors: s.colors || [],
      pt: s.pt ? { power: String(s.pt[0]), toughness: String(s.pt[1]) } : null, loyalty: s.loyalty != null ? String(s.loyalty) : null, costs: { additional: [], alternative: [] }, keywords: s.keywords || [], abilities: s.abilities || [], restrictions: [] }] } };
}
const CARDS = {
  cmd: made({ name: 'Test Commander', types: ['creature'], super: ['Legendary'], cost: '{9}', pt: [1, 1], commander: true }),
  bear: made({ name: 'Test Bear', types: ['creature'], cost: '{1}{G}', pt: [2, 2] }),
  brute: made({ name: 'Test Brute', types: ['creature'], cost: '{2}{R}', pt: [3, 3] }),
  ogre: made({ name: 'Test Ogre', types: ['creature'], cost: '{3}{R}', pt: [5, 5] }),
  flyer: made({ name: 'Test Flyer', types: ['creature'], cost: '{2}{U}', pt: [3, 3], keywords: [{ name: 'Flying' }] }),
  flametongue: made({ name: 'Test Flametongue', types: ['creature'], cost: '{2}{R}', pt: [2, 2], abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, text: 'destroy target creature an opponent controls' }], text: 'When this creature enters, destroy target creature an opponent controls.' }] }),
  walker: made({ name: 'Test Walker', types: ['planeswalker'], super: ['Legendary'], cost: '{3}{W}', loyalty: 4, abilities: [{ kind: 'activated', cost: { other: '+1' }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: '+1: You gain 1 life.' }] }),
  wagon: made({ name: 'Test Wagon', types: ['artifact'], sub: ['Vehicle'], cost: '{2}', pt: [4, 4], keywords: [{ name: 'Crew', param: 1 }], text: 'Crew 1' }),
  mystery: made({ name: 'Test Mystery', types: ['sorcery'], cost: '{R}', noIR: true, text: 'Something the engine has no rules data for.' }),
};
function deckOf(cards, land, n) {
  const list = [CARDS.cmd].concat(cards.map(c => (typeof c === 'string' ? (CARDS[c] ? Object.assign({}, CARDS[c]) : real(c)) : c)));
  list.push(real(land, n || 60));
  return { name: 'test', commander: 'Test Commander', cards: list };
}
/** Set the table up by hand once every seat has drawn: each seat's hand and battlefield, by name. */
function stager(spec) {
  return (T, D) => {
    const last = T.games[T.games.length - 1], setup = last.setup;
    last.setup = function () {
      setup.call(this);
      for (const g of T.games) {
        const s = spec[g.seat]; if (!s) continue;
        const take = (name, zone) => { const o = g.you.library.find(x => x.def.name === name) || g.you.hand.find(x => x.def.name === name); if (!o) throw new Error('stage: no ' + name + ' for seat ' + g.seat); g._remove(o); o.zone = zone; g.you[zone].push(o); if (zone === 'battlefield') { o.sick = false; o.tapped = false; if (o.def.isPlaneswalker) o.counters = { loyalty: +o.def.loyalty }; } return o; };
        for (const o of g.you.hand.slice()) { g._remove(o); o.zone = 'library'; g.you.library.push(o); }
        for (const n of s.battlefield || []) take(n, 'battlefield');
        for (const n of s.hand || []) take(n, 'hand');
        for (const n of s.graveyard || []) take(n, 'graveyard');
        const lib = g.you.library, keep = lib.filter(o => !(s.bottom || []).includes(o.def.name)), rest = lib.filter(o => (s.bottom || []).includes(o.def.name));
        lib.length = 0; lib.push(...keep, ...rest);
        if (s.life != null) g.you.life = s.life;
        g.dirty();
      }
      if (spec.after) spec.after(T, D);
    };
  };
}
/** A scripted person: `turn(ctx, A)` → intent (default pass), `ask(prompt, A)` → answer (default null). */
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
const refusals = A => A.ops.filter(op => op.type === 'refused').map(op => op.text);
const skipsOf0 = T => [...T.games[0].skips.keys()].length > 0 && [...T.games[0].skips.keys()].some(n => n === 'Water Wings');
const at = (T, seat, name) => { for (const z of ['battlefield', 'graveyard', 'exile', 'hand', 'library', 'command']) if (T.games[seat].you[z].some(o => o.def.name === name)) return z; return null; };

// 3a. refused: unaffordable, sorcery at instant speed; Lightning Bolt at the AI's face at instant speed.
{
  let turnN = 0, asked = 0;
  const { A, T } = scenario(deckOf(['Siege-Gang Commander', "Krenko's Command", 'Lightning Bolt'], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain'], hand: ['Siege-Gang Commander', "Krenko's Command", 'Lightning Bolt'] }, 1: { battlefield: ['Island'] } },
    { turn(ctx) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && turnN++ === 0) return { type: 'cast', card: { name: 'Siege-Gang Commander' } }; return null; },
      ask(p) {
        if (p.kind !== 'priority' || p.active !== 1) return null;
        asked++;
        if (asked === 1) return { type: 'cast', card: { name: "Krenko's Command" } };
        if (asked === 2) return { type: 'cast', card: { name: 'Lightning Bolt' }, targets: ['player:1'] };
        return { type: 'pass' };
      } }, { maxTurns: 2 });
  const rs = refusals(A);
  check('an unaffordable cast is refused with a one-line reason', rs.some(t => /Siege-Gang Commander.*needs|needs \{/.test(t)), rs);
  check('a sorcery at instant speed is refused', rs.some(t => /sorcery/i.test(t) && /Krenko's Command/.test(t)), rs);
  check('…the window asks again, and an instant cast then goes to the stack aimed at the named player', T.games[1].you.life === 37 && at(T, 0, 'Lightning Bolt') === 'graveyard', { life: T.games[1].you.life, asked });
}

// 3b. the person counters an AI spell.
{
  let countered = null;
  const { A, T } = scenario(deckOf(['Counterspell'], 'Island'), deckOf(['Test Ogre'].map(n => CARDS.ogre), 'Mountain'),
    { 0: { battlefield: ['Island', 'Island'], hand: ['Counterspell'] }, 1: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Test Ogre'] } },
    { ask(p) { if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'spell' && p.source === 1 && !countered) { const c = p.legal.find(a => a.counters); if (c) { countered = p.card; return { type: 'cast', id: c.id }; } } return null; } }, { maxTurns: 2 });
  check('the person counters an AI spell from a priority window', countered && countered.name === 'Test Ogre' && at(T, 1, 'Test Ogre') === 'graveyard' && at(T, 0, 'Counterspell') === 'graveyard', { countered, ogre: at(T, 1, 'Test Ogre') });
  check('…and the cast op named the spell before the window', A.ops.some(op => op.type === 'cast' && op.card.name === 'Test Ogre'));
  check('…the table says the Ogre is countered (not that it resolves); the Counterspell resolves', A.ops.some(op => op.type === 'move' && /Test Ogre is countered → /.test(op.text)) && !A.ops.some(op => /Test Ogre resolves/.test(op.text || '')) && A.ops.some(op => /Counterspell resolves → /.test(op.text || '')), A.ops.filter(op => /Ogre|Counterspell/.test(op.text || '')).map(op => op.text));
}

// 3c. the person's ETB trigger with a target: asked, and the chosen creature dies.
{
  let prompt = null;
  const { T } = scenario(deckOf([CARDS.flametongue], 'Mountain'), deckOf([CARDS.bear, CARDS.ogre], 'Forest'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ['Test Flametongue'] }, 1: { battlefield: ['Test Bear', 'Test Ogre'] } },
    { turn(ctx) { const a = ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && ctx.legal.find(x => x.card.name === 'Test Flametongue'); return a ? { type: 'cast', id: a.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets' && p.source && p.source.name === 'Test Flametongue') { prompt = p; const pick = p.options.find(x => x.name === 'Test Bear'); return { choose: [pick.key] }; } return null; } }, { maxTurns: 1 });
  check('the person\'s ETB trigger asks for its target (both AI creatures offered)', prompt && prompt.options.length === 2 && prompt.min === 1, prompt && prompt.options.map(x => x.name));
  check('…and resolves on the one they chose (not the engine\'s pick)', at(T, 1, 'Test Bear') === 'graveyard' && at(T, 1, 'Test Ogre') === 'battlefield', { bear: at(T, 1, 'Test Bear'), ogre: at(T, 1, 'Test Ogre') });
}

// 3c'. A 1/1 cast under "creatures your opponents control get -1/-1" (Spore Frog under M.O.D.O.K.): the table sees it
// reach the battlefield, then why it dies — not a card going straight from the stack to the graveyard.
{
  const frog = made({ name: 'Test Frog', types: ['creature'], sub: ['Frog'], cost: '{G}', pt: [1, 1] });
  const shrinker = made({ name: 'Test Shrinker', types: ['creature'], cost: '{3}{B}{B}', pt: [2, 2], abilities: [{ kind: 'static', applies_to: { types: ['creature'], controller: 'opp', all: true },
    effects: [{ op: 'pump', pump: { p: -1, t: -1 }, duration: 'while_condition' }], text: 'Creatures your opponents control get -1/-1.' }] });
  const { A, T } = scenario(deckOf([frog], 'Forest'), deckOf([shrinker], 'Island'),
    { 0: { battlefield: ['Forest'], hand: ['Test Frog'] }, 1: { battlefield: ['Test Shrinker'] } },
    { turn(ctx) { const a = ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && ctx.legal.find(x => x.card.name === 'Test Frog'); return a ? { type: 'cast', id: a.id } : null; } }, { maxTurns: 1 });
  const ops = A.ops.filter(op => (op.type === 'move' && (op.card || {}).name === 'Test Frog') || (op.type === 'say' && /Test Frog dies/.test(op.text)));
  const toBf = ops.findIndex(op => op.type === 'move' && op.to === 'battlefield'), said = ops.findIndex(op => op.type === 'say'), gone = ops.findIndex(op => op.type === 'move' && op.from === 'battlefield' && op.to === 'graveyard');
  check('a creature that dies as it enters is shown on the battlefield first, then why it died, then leaving', at(T, 0, 'Test Frog') === 'graveyard' && toBf >= 0 && said > toBf && gone > said && /toughness is 0 \(Test Shrinker\)/.test(ops[said].text),
    ops.map(op => op.type + ':' + (op.from || '') + '>' + (op.to || '') + (op.text ? ' ' + op.text : '')));
}

// 3d. attack tax (Ghostly Prison): asked; yes pays and attacks, no stays home.
for (const pay of [true, false]) {
  let taxAsk = null;
  const { T } = scenario(deckOf([CARDS.bear], 'Mountain'), deckOf(['Ghostly Prison'], 'Plains'),
    { 0: { battlefield: ['Test Bear', 'Mountain', 'Mountain'] }, 1: { battlefield: ['Ghostly Prison'] } },
    { turn(ctx) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1') return { type: 'attack', attacks: [{ card: { name: 'Test Bear' }, target: 'player:1' }] }; return null; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'attack_tax') { taxAsk = p; return { yes: pay }; } return null; } }, { maxTurns: 1 });
  check(`attack tax is asked, not paid silently (answer ${pay ? 'yes: it attacks' : 'no: it stays home'})`, taxAsk && taxAsk.amount === 2 && T.games[1].you.life === (pay ? 38 : 40), { asked: !!taxAsk, life: T.games[1].you.life });
}

// 3e. a planeswalker attacked.
{
  let offered = null;
  const r = scenario(deckOf([CARDS.brute], 'Mountain'), deckOf([CARDS.walker], 'Plains'),
    { 0: { battlefield: ['Test Brute'] }, 1: { battlefield: ['Test Walker'] } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.att) { A.att = true; return { type: 'attack' }; } return null; },
      ask(p) { if (p.kind === 'attackers') { offered = p.defenders; const w = p.defenders.find(d => d.kind === 'planeswalker'); return { attacks: [{ card: p.attackers[0].key, target: w.key }] }; } return null; } }, { maxTurns: 1 });
  const attackOp = r.A.ops.find(op => op.type === 'attack' && op.seat === 0);
  const w = r.T.games[1].you.battlefield.find(o => o.def.name === 'Test Walker');
  check('planeswalkers are offered as attack targets', offered && offered.some(d => d.kind === 'planeswalker' && d.name === 'Test Walker' && d.loyalty === 4), offered);
  check('…the attack op names the planeswalker, and the damage comes off its loyalty', attackOp && attackOp.attackers[0].target.kind === 'planeswalker' && /Test Walker/.test(attackOp.text) && r.A.ops.some(op => op.type === 'counters' && op.card.name === 'Test Walker' && op.counters.loyalty === 1), { op: attackOp && attackOp.text, loyalty: w && w.counters && w.counters.loyalty });
}

// 3f. crew.
{
  let crewAsk = null;
  const { T, A } = scenario(deckOf([CARDS.wagon, CARDS.bear], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Test Wagon', 'Test Bear'] }, 1: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        const crew = ctx.legal.find(a => a.ability === 'crew');
        if (crew && !A.crewed) { A.crewed = true; return { type: 'activate', id: crew.id }; }
        if (!A.attacked) { A.attacked = true; return { type: 'attack', attacks: [{ card: { name: 'Test Wagon' }, target: 'player:1' }] }; }
        return null;
      },
      ask(p) { if (p.kind === 'choose' && p.what === 'crew') crewAsk = p; return null; } }, { maxTurns: 1 });
  check('crew is in the legal actions, taps the crew and the vehicle attacks', A.crewed && T.games[1].you.life === 36, { crewed: A.crewed, life: T.games[1].you.life, refused: refusals(A) });
  check('…the person chooses which creatures crew (or it is forced when only one can)', !crewAsk || crewAsk.min === 1, crewAsk);
}

// 3f'. Station (Evendo, Waking Haven): the person picks the creature tapped, and the Planet gets charge counters equal
// to that creature's power (not the land's, which has none).
{
  const planet = made({ name: 'Test Planet', types: ['land'], sub: ['Planet'], cost: '', keywords: [{ name: 'Station' }], abilities: [
    { kind: 'activated', cost: { other: 'Tap another creature you control' }, activation_limit: 'sorcery_only', effects: [{ op: 'put_counter', counter_kind: 'charge', n: { kind: 'variable', formula: 'equal to its power' }, target: { who: 'you' } }],
      text: 'Station (Tap another creature you control: Put charge counters equal to its power on this Planet. Station only as a sorcery.)' }] });
  let tapAsk = null;
  const { T, A } = scenario(deckOf([planet, CARDS.bear, CARDS.ogre], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Test Planet', 'Test Bear', 'Test Ogre'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; const s = ctx.legal.find(a => /Station/.test(a.label)); return s ? { type: 'activate', id: s.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'tap') { tapAsk = p; return { choose: [p.options.find(o => o.name === 'Test Bear').key] }; } return null; } }, { maxTurns: 1 });
  const pl = T.games[0].you.battlefield.find(o => o.def.name === 'Test Planet'), bear = T.games[0].you.battlefield.find(o => o.def.name === 'Test Bear');
  check('station: the person is asked which creature to tap (both offered)', tapAsk && tapAsk.options.length === 2, tapAsk && tapAsk.options.map(o => o.name));
  check('…the creature picked is tapped and the Planet gets charge counters equal to its power', !!bear.tapped && ((pl.counters || {}).charge || 0) === 2 && A.ops.some(op => op.type === 'counters' && /2 charge counters/.test(op.text)), { charge: pl.counters, bearTapped: bear.tapped });
}

// 3f''. Equip: the person picks the creature as they activate it; "{1} less for each color of the creature it targets"
// (Dragonfire Blade) is that creature's cost — {1} for a three-colour one with one land.
{
  const blade = made({ name: 'Test Blade', types: ['artifact'], sub: ['Equipment'], cost: '{1}', keywords: [{ name: 'Equip', param: '{4}' }], abilities: [
    { kind: 'static', applies_to: { text: 'equipped creature' }, effects: [{ op: 'pump', pump: { p: 2, t: 2 }, text: 'Equipped creature gets +2/+2' }], text: 'Equipped creature gets +2/+2.' },
    { kind: 'activated', cost: { mana: '{4}' }, effects: [{ op: 'attach', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'Equip {4}' },
      { op: 'cost_reduction', n: { kind: 'variable', formula: '{1} less to activate for each color of the creature it targets' }, text: 'This ability costs {1} less to activate for each color of the creature it targets.' }],
      text: 'Equip {4}. This ability costs {1} less to activate for each color of the creature it targets.' }] });
  const frog = made({ name: 'Test Bant Frog', types: ['creature'], cost: '{G}{W}{U}', pt: [1, 3], colors: ['G', 'W', 'U'] });
  const boots = made({ name: 'Test Boots', types: ['artifact'], sub: ['Equipment'], cost: '{2}', keywords: [{ name: 'Equip', param: '{1}' }], abilities: [
    { kind: 'activated', cost: { mana: '{1}' }, activation_limit: 'sorcery_only', effects: [{ op: 'attach', target: { who: 'any', object: { types: ['creature'], controller: 'you' }, n_targets: 1 } }], text: 'Equip {1}' }] });
  let legal = null;
  const one = scenario(deckOf([blade, frog, CARDS.bear], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Test Blade', 'Test Bant Frog', 'Test Bear', 'Forest'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; legal = ctx.legal; const e = ctx.legal.find(a => /Test Blade: Equip/.test(a.label)); return e ? { type: 'activate', id: e.id } : null; } }, { maxTurns: 1 });
  const b1 = one.T.games[0].you.battlefield.find(o => o.def.name === 'Test Blade');
  check('equip that costs {1} less per colour of its target: offered for {1} with one land and a three-colour creature', (legal || []).some(a => /Test Blade: Equip/.test(a.label) && a.cost === '{1}'), (legal || []).filter(a => /Blade/.test(a.label)).map(a => a.cost));
  check('…and it goes on that creature (the only one it is affordable for: no question)', b1.attachedTo && b1.attachedTo.def.name === 'Test Bant Frog', b1.attachedTo && b1.attachedTo.def.name);
  let ask = null;
  const two = scenario(deckOf([boots, frog, CARDS.bear], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Test Boots', 'Test Bant Frog', 'Test Bear', 'Forest'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; const e = ctx.legal.find(a => /Test Boots: Equip/.test(a.label)); return e ? { type: 'activate', id: e.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'attach') { ask = p; return { choose: [p.options.find(o => o.name === 'Test Bear').key] }; } return null; } }, { maxTurns: 1 });
  const b2 = two.T.games[0].you.battlefield.find(o => o.def.name === 'Test Boots');
  check('equip: the person is asked which creature as they activate it, and it is attached to the one they picked', ask && ask.options.length === 2 && b2.attachedTo && b2.attachedTo.def.name === 'Test Bear', { asked: ask && ask.options.map(o => o.name), on: b2.attachedTo && b2.attachedTo.def.name });
}

// 3f'''. Warp with X = 0: "{X}{G}{G}, Warp {X}{G}" with one Forest is cast for its warp cost (X = 0), not refused for want
// of the mana cost; a card put down without a mode takes the way that is legal.
{
  const elite = made({ name: 'Test Elite', types: ['creature'], cost: '{X}{G}{G}', pt: [0, 0], keywords: [{ name: 'Warp', param: '{X}{G}' }],
    abilities: [{ kind: 'replacement', replaces: { event: 'etb', scope: { or_self: true } }, effects: [{ op: 'put_counter', n: { kind: 'x' }, counter_kind: '+1/+1', target: { who: 'you', object: { or_self: true } } }], text: 'This creature enters with X +1/+1 counters on it.' }] });
  elite.ir.faces[0].costs.alternative = [{ name: 'other', cost: '{X}{G}', zone_cast_from: 'hand', text: 'Warp {X}{G}: exiled at the beginning of the next end step; may be cast from exile on a later turn' }];
  let legal = null;
  const { A } = scenario(deckOf([elite], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Forest'], hand: ['Test Elite'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; legal = ctx.legal; return { type: 'cast', card: { name: 'Test Elite' } }; } }, { maxTurns: 1 });
  check('warp with X = 0 is offered for {G} with one Forest', (legal || []).some(a => a.mode === 'warp' && a.cost === '{G}' && /X = 0/.test(a.label)), (legal || []).filter(a => /Elite/.test(a.label)).map(a => a.label + ' ' + a.cost));
  check('…a card put down without a mode is cast the legal way (warp), not refused for its mana cost', !refusals(A).length && A.ops.some(op => op.type === 'cast' && op.card && op.card.name === 'Test Elite'), refusals(A));
}

// 3g. an illegal block is refused with the reason and asked again.
{
  const blocksAsks = [];
  const { A } = scenario(deckOf([CARDS.bear], 'Forest'), deckOf([CARDS.flyer, made({ name: 'Test Flyer Two', types: ['creature'], cost: '{2}{U}', pt: [3, 3], keywords: [{ name: 'Flying' }] }), CARDS.ogre], 'Island'),
    { 0: { battlefield: ['Test Bear'] }, 1: { battlefield: ['Test Flyer', 'Test Flyer Two', 'Test Ogre'] } },
    { ask(p) {
        if (p.kind !== 'blocks') return null;
        blocksAsks.push(p);
        const fl = p.attackers.find(a => /Flyer/.test(a.name));
        if (blocksAsks.length === 1 && fl) return { blocks: [{ attacker: fl.key, blockers: [p.blockers[0].key] }] };
        return { blocks: [] };
      } }, { maxTurns: 2 });
  const fl = blocksAsks[0] && blocksAsks[0].attackers.find(a => /Flyer/.test(a.name));
  check('the AI attacked with a flyer and the person was asked to block (the legal matrix excludes the bear on the flyer)', !!fl && blocksAsks[0].legal[fl.key].length === 0, blocksAsks[0] && blocksAsks[0].legal);
  check('…blocking the flyer is refused with the reason and asked again', blocksAsks.length >= 2 && /flying/.test(blocksAsks[1].error || '') && refusals(A).some(t => /flying/.test(t)), { errors: blocksAsks.map(p => p.error), refused: refusals(A) });
}

// 3h. the manual-resolution hatch.
{
  let manualAsk = null, windowSeen = false, ogreKey = null;
  const { T, A } = scenario(deckOf([CARDS.mystery], 'Mountain'), deckOf([CARDS.ogre], 'Forest'),
    { 0: { battlefield: ['Mountain'], hand: ['Test Mystery'] }, 1: { battlefield: ['Test Ogre'] } },
    { turn(ctx, A) {
        if (ctx.kind === 'manual') { windowSeen = true; if (!A.did) { A.did = true; ogreKey = [...A.model.seats[1].zones.battlefield.values()].find(c => c.name === 'Test Ogre').key; return { type: 'ai_card', key: ogreKey, to: 'graveyard' }; } return { type: 'done' }; }
        if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.cast) { A.cast = true; return { type: 'cast', card: { name: 'Test Mystery' } }; }
        return null;
      },
      ask(p) { if (p.kind === 'manual') { manualAsk = p; return { mode: 'manual' }; } return null; } }, { maxTurns: 1 });
  check('a card the engine cannot play asks: engine or by hand', manualAsk && manualAsk.phase === 'before' && /no rules data/.test(manualAsk.reason), manualAsk);
  check('…by hand: the spell resolves to the graveyard and the person fixes the table (an AI creature removed, echoed)', windowSeen && at(T, 0, 'Test Mystery') === 'graveyard' && at(T, 1, 'Test Ogre') === 'graveyard' && A.ops.some(op => op.type === 'move' && op.card.key === ogreKey && op.echo), { mystery: at(T, 0, 'Test Mystery'), ogre: at(T, 1, 'Test Ogre') });
}

// 3i. elimination: the AIs play on (default) — or the playtest ends (playOn: false).
for (const playOn of [true, false]) {
  let sent = false, outAt = null;
  const A = scripted({ turn(ctx) { if (ctx.kind === 'turn' && ctx.round === 2 && !sent) { sent = true; return { type: 'set_life', seat: 0, life: 0 }; } return null; } });
  const emit = A.emit; A.emit = op => { emit(op); if (op.type === 'eliminated' && op.seat === 0) outAt = A.ops.length; };
  const res = playDirect({ human: fixtures[0], opponents: [fixtures[1], fixtures[2], fixtures[0]], seed: 21, humanSeat: 0, maxTurns: 30, playOn }, A);
  const after = outAt == null ? [] : A.ops.slice(outAt);
  if (playOn && res.winner != null) check('the winner is announced once (the game_over op), not twice', A.ops.filter(op => /\bwins\b/.test(op.text || '')).length === 1, A.ops.filter(op => /\bwins\b/.test(op.text || '')).map(op => op.type + ': ' + op.text));
  if (playOn) check('after the person is out the AI seats play on to the end', res.humanOut && after.filter(op => op.type === 'turn').length >= 3 && after.some(op => op.type === 'game_over') && res.winner !== 0, { out: res.humanOut, turnsAfter: after.filter(op => op.type === 'turn').length, reason: res.reason });
  else check('…and with playOn: false the playtest ends there', res.humanOut && after.filter(op => op.type === 'turn').length === 0 && /you are out/.test(res.reason), { reason: res.reason, turnsAfter: after.filter(op => op.type === 'turn').length });
}

// 3i2. the combat that knocks a player out: each hit is said before the life it costs and before the elimination (a game
// Will played, 9 Dec: the last attacker's hit was logged after "is out of the game").
{
  const { A } = scenario(deckOf([], 'Forest'), deckOf([CARDS.ogre, Object.assign({}, CARDS.ogre, { qty: 1 }), Object.assign({}, CARDS.ogre, { qty: 1 })].map((c, i) => Object.assign({}, c, { qty: 1, name: i ? 'Test Ogre ' + (i + 1) : c.name })), 'Mountain'),
    { 0: {}, 1: { battlefield: ['Test Ogre', 'Test Ogre 2', 'Test Ogre 3'] }, after: T => { T.games[0].you.life = 12; for (const p of T.games[1].opps) if (p.game === T.games[0]) p.life = 12; } },
    { ask(p) { return p.kind === 'blocks' ? { blocks: [] } : null; } }, { maxTurns: 2, playOn: false });
  const out = A.ops.findIndex(op => op.type === 'eliminated' && op.seat === 0);
  const hits = A.ops.map((op, i) => [op, i]).filter(([op]) => op.type === 'combat_damage' && op.to && op.to.kind === 'player' && op.to.seat === 0);
  const lifeAt = A.ops.findIndex(op => op.type === 'life' && op.seat === 0 && op.life <= 0);
  check('three 5/5s at a person on 12: three hits of 5 are said', hits.length === 3 && hits.every(([op]) => op.amount === 5), hits.map(([op]) => op.text));
  check('…every hit before the life line that takes them to 0 or less, and before "is out of the game"', out > 0 && lifeAt > 0 && hits.every(([, i]) => i < lifeAt && i < out), { hits: hits.map(([, i]) => i), lifeAt, out, texts: A.ops.slice(Math.max(0, (hits[0] || [0, 0])[1] - 1), out + 1).map(op => op.type + ': ' + (op.text || '')) });
  const ll = A.ops[lifeAt];
  check('…and the life line counts all of it (12 -> -3)', ll && ll.life === -3, ll && ll.text);
}

// 3j. poison and player counters are absolute ops for every seat; the live caps are in force on a live table only.
{
  const { A, T } = scenario(deckOf([], 'Mountain'), [deckOf([], 'Island'), deckOf([], 'Plains')],
    { 0: {}, 1: {}, 2: {}, after: T => { T.games[1].you.poison = 3; T.games[2].you.pcounters = Object.assign({}, T.games[2].you.pcounters, { energy: 2 }); T.games[0].you.pcounters = Object.assign({}, T.games[0].you.pcounters, { experience: 1 }); } }, {}, { maxTurns: 1 });
  check('poison and player counters (energy, experience) are emitted as absolute ops, the person\'s seat included', A.ops.some(op => op.type === 'poison' && op.seat === 1 && op.poison === 3) && A.ops.some(op => op.type === 'player_counters' && op.seat === 2 && op.counters.energy === 2) && A.ops.some(op => op.type === 'player_counters' && op.seat === 0 && op.counters.experience === 1),
    A.ops.filter(op => op.type === 'poison' || op.type === 'player_counters').map(op => op.text));
  const batch = sim.tracePod(batchPod, { seed: 1 });
  check('live caps raised on a live table only', T.games[0].capOf('permanents', 200) === LIVE_CAPS.permanents && T.liveCaps.actions === LIVE_CAPS.actions && !!batch);
}

// 3k. a spell with a required target and no legal one is refused (and not offered as castable); "destroy target
// creature" offers the person's own creatures too.
const murder = made({ name: 'Test Murder', types: ['instant'], cost: '{R}', abilities: [{ kind: 'static', effects: [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'Destroy target creature.' }], text: 'Destroy target creature.' }] });
{
  let offered = true;
  const { A } = scenario(deckOf([murder], 'Mountain'), deckOf([], 'Island'), { 0: { battlefield: ['Mountain'], hand: ['Test Murder'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; offered = ctx.legal.some(a => a.card.name === 'Test Murder'); return { type: 'cast', card: { name: 'Test Murder' } }; } return null; } }, { maxTurns: 1 });
  check('a targeted spell with no legal target is refused with the reason, and not in the legal list', !offered && refusals(A).some(t => /Test Murder: there is no legal target/.test(t)), { offered, refused: refusals(A) });
}
{
  let offered = true;
  const { A } = scenario(deckOf(['Counterspell'], 'Island'), deckOf([], 'Mountain'), { 0: { battlefield: ['Island', 'Island'], hand: ['Counterspell'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; offered = ctx.legal.some(a => a.card.name === 'Counterspell'); return { type: 'cast', card: { name: 'Counterspell' } }; } return null; } }, { maxTurns: 1 });
  check('…a counterspell with no spell on the stack likewise', !offered && refusals(A).some(t => /Counterspell: there is no spell on the stack to counter/.test(t)), { offered, refused: refusals(A) });
}
{
  let prompt = null;
  const { T } = scenario(deckOf([murder, CARDS.bear], 'Mountain'), deckOf([CARDS.ogre], 'Island'),
    { 0: { battlefield: ['Mountain', 'Test Bear'], hand: ['Test Murder'] }, 1: { battlefield: ['Test Ogre'] } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Test Murder' } }; } return null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets') { prompt = p; return { choose: [p.options.find(o => o.name === 'Test Bear').key] }; } return null; } }, { maxTurns: 1 });
  check('"destroy target creature" offers the person\'s own creatures as well as the AI\'s, and destroys the one chosen', prompt && prompt.options.map(o => o.name).sort().join() === 'Test Bear,Test Ogre' && at(T, 0, 'Test Bear') === 'graveyard' && at(T, 1, 'Test Ogre') === 'battlefield', prompt && prompt.options.map(o => o.name));
  check('…its prompt says what the target is for in words (no engine op names)', prompt && /choose a target to destroy/.test(prompt.text) && !/\(|_/.test(prompt.text), prompt && prompt.text);
}

// 3l. ward (702.21, engine2/sim/ward.js): targeting an AI creature with ward puts a ward trigger on the stack; as it resolves
// the person is asked to pay; not paying counters the spell. The target prompt shows the ward cost beside the creature.
for (const pay of [true, false]) {
  const warded = made({ name: 'Test Warded', types: ['creature'], cost: '{1}{U}', pt: [2, 2], keywords: [{ name: 'Ward', param: '{2}' }], text: 'Ward {2}' });
  let asked = null, tprompt = null;
  const { A, T } = scenario(deckOf([murder], 'Mountain'), deckOf([warded], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ['Test Murder'] }, 1: { battlefield: ['Test Warded'] } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Test Murder' } }; } return null; },
      ask(p) { if (p.what === 'targets') { tprompt = p; return null; } if (p.what === 'ward') { asked = p; return { yes: pay }; } return null; } }, { maxTurns: 1 });
  const shown = A.ops.some(op => op.type === 'trigger' && op.card && op.card.name === 'Test Warded');
  check(`ward {2} is asked and shown as a trigger (${pay ? 'paid: the creature is destroyed' : 'not paid: the spell is countered'})`, asked && /\{2\}/.test(asked.text) && shown && at(T, 1, 'Test Warded') === (pay ? 'graveyard' : 'battlefield') && at(T, 0, 'Test Murder') === 'graveyard',
    { asked: asked && asked.text, warded: at(T, 1, 'Test Warded'), shown });
  if (pay) check('…the target prompt shows the ward cost beside the warded creature', !tprompt || tprompt.options.some(o => /Test Warded \(ward: \{2\}\)/.test(o.name)), tprompt && tprompt.options.map(o => o.name));
}

// 3m. an Aura whose creature dies goes to the graveyard, so Rancor comes back to its owner's hand.
{
  const greenMurder = Object.assign({}, murder, { row: Object.assign({}, murder.row, { mana_cost: '{G}' }), ir: Object.assign({}, murder.ir, { faces: [Object.assign({}, murder.ir.faces[0], { mana_cost: '{G}' })] }) });
  const { T, A } = scenario(deckOf([greenMurder, CARDS.bear, 'Rancor'], 'Forest'), deckOf([CARDS.ogre], 'Island'),
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Test Bear'], hand: ['Test Murder', 'Rancor'] }, 1: { battlefield: ['Test Ogre'] } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.r) { A.r = 1; return { type: 'cast', card: { name: 'Rancor' } }; }
        if (!A.m) { A.m = 1; return { type: 'cast', card: { name: 'Test Murder' } }; }
        return null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets') { const b = p.options.find(o => o.name === 'Test Bear'); return b ? { choose: [b.key] } : null; } return null; } }, { maxTurns: 1 });
  check('an Aura left without its creature goes to the graveyard; Rancor returns to its owner\'s hand', at(T, 0, 'Test Bear') === 'graveyard' && at(T, 0, 'Rancor') === 'hand' && A.ops.some(op => op.type === 'trigger' && op.card && op.card.name === 'Rancor'), { rancor: at(T, 0, 'Rancor') });
}

// 3n. goaded / without abilities: a status op on the creature (not only a line of narration).
{
  const impetus = made({ name: 'Test Impetus', types: ['enchantment'], sub: ['Aura'], cost: '{R}', text: 'Enchant creature\nEnchanted creature gets +2/+2 and is goaded.', abilities: [{ kind: 'static', applies_to: { text: 'enchanted creature' }, effects: [{ op: 'pump', pump: { p: 2, t: 2 }, duration: 'permanent', text: 'Enchanted creature gets +2/+2' }], text: 'Enchanted creature gets +2/+2 and is goaded.' }], keywords: [{ name: 'Enchant', param: 'creature' }] });
  const blank = made({ name: 'Test Blank', types: ['enchantment'], sub: ['Aura'], cost: '{R}', text: 'Enchant creature\nEnchanted creature loses all abilities.', abilities: [{ kind: 'static', applies_to: { text: 'enchanted creature' }, effects: [{ op: 'change_type', becomes: { loses_abilities: true }, duration: 'while_condition' }], text: 'Enchanted creature loses all abilities.' }], keywords: [{ name: 'Enchant', param: 'creature' }] });   // (the card data of a real Aura of this kind: the reader works from it)
  const asks = [];
  const { A } = scenario(deckOf([impetus, blank, CARDS.bear], 'Mountain'), [deckOf([CARDS.ogre], 'Island'), deckOf([CARDS.flyer], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Test Bear'], hand: ['Test Impetus', 'Test Blank'] }, 1: { battlefield: ['Test Ogre'] }, 2: { battlefield: ['Test Flyer'] } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.r) { A.r = 1; return { type: 'cast', card: { name: 'Test Impetus' } }; }
        if (!A.b) { A.b = 1; return { type: 'cast', card: { name: 'Test Blank' } }; }
        return null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'aura_host') { asks.push(p.options.map(o => o.name)); return { choose: [p.options.find(o => o.name === 'Test Ogre').key] }; } return null; } }, { maxTurns: 1 });
  const st = A.ops.filter(op => op.type === 'status' && op.card.name === 'Test Ogre').map(op => op.status.join('+'));
  check('a goad Aura can go on an AI creature; goaded and "no abilities" are status ops on it', asks.length === 2 && asks[0].includes('Test Ogre') && st.includes('goaded') && st.includes('goaded+no abilities'), { asks, st });
}

// 3o. combat ops in order: the declare-attackers step before the person is asked; a fight before the damage marked on
// each creature; combat damage to a planeswalker as a combat_damage op before its loyalty changes.
{
  let stepFirst = null;
  scenario(deckOf([CARDS.brute], 'Mountain'), deckOf([CARDS.bear], 'Forest'), { 0: { battlefield: ['Test Brute'] }, 1: { battlefield: ['Test Bear'] } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.att) { A.att = true; return { type: 'attack' }; } return null; },
      ask(p, A) { if (p.kind === 'attackers' && stepFirst == null) { const last = A.ops.filter(op => op.type === 'step').pop(); stepFirst = !!last && last.step === 'attackers'; } return null; } }, { maxTurns: 1 });
  check('the declare-attackers step op comes before the person is asked to declare attackers', stepFirst === true, stepFirst);
  const { A } = scenario(deckOf([CARDS.bear, CARDS.brute], 'Forest'), deckOf([CARDS.ogre], 'Mountain'), { 0: { battlefield: ['Test Bear'] }, 1: { battlefield: ['Test Ogre'] } },
    { ask(p) { if (p.kind === 'blocks') return { blocks: [{ attacker: p.attackers[0].key, blockers: [p.blockers[0].key] }] }; return null; } }, { maxTurns: 2 });
  const i = A.ops.findIndex(op => op.type === 'combat_damage' && op.blockers), d = A.ops.findIndex(op => op.type === 'damage' && op.card.name === 'Test Bear');
  check('a fight is one combat_damage op (saying who dies) before the damage marked on each creature', i >= 0 && d > i && /Test Bear dies/.test(A.ops[i].text), A.ops[i] && A.ops[i].text);
  const r = scenario(deckOf([CARDS.brute], 'Mountain'), deckOf([CARDS.walker], 'Plains'), { 0: { battlefield: ['Test Brute'] }, 1: { battlefield: ['Test Walker'] } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.att) { A.att = true; return { type: 'attack' }; } return null; },
      ask(p) { if (p.kind === 'attackers') return { attacks: [{ card: p.attackers[0].key, target: p.defenders.find(x => x.kind === 'planeswalker').key }] }; return null; } }, { maxTurns: 1 });
  const ci = r.A.ops.findIndex(op => op.type === 'combat_damage' && op.to && op.to.kind === 'planeswalker'), li = r.A.ops.findIndex(op => op.type === 'counters' && op.card.name === 'Test Walker' && op.counters.loyalty === 1);
  check('combat damage to a planeswalker is a combat_damage op, before its loyalty counters change', ci >= 0 && li > ci && r.A.ops[ci].amount === 3 && r.A.ops[ci].to.card.name === 'Test Walker', { ci, li });
}

// 3o2. blocks: the prompt says why each creature can't block an attacker, and which attackers have menace; one blocker on
// a menace attacker is refused, two are accepted.
{
  const brawler = made({ name: 'Test Brawler', types: ['creature'], cost: '{3}{R}', pt: [4, 4], keywords: [{ name: 'Menace' }] });
  const seen = [];
  scenario(deckOf([CARDS.bear, CARDS.brute], 'Forest'), deckOf([CARDS.flyer, brawler], 'Island'),
    { 0: { battlefield: ['Test Bear', 'Test Brute', 'Forest'] }, 1: { battlefield: ['Test Flyer', 'Test Brawler'] } },
    { ask(p) {
        if (p.kind !== 'blocks') return null;
        seen.push({ why: p.why, menace: p.menace, legal: p.legal, error: p.error, names: p.attackers.map(a => a.name) });
        const fl = p.attackers.find(a => a.name === 'Test Flyer'), br = p.attackers.find(a => a.name === 'Test Brawler');
        if (!br) return null;
        if (seen.length === 1) return { blocks: [{ attacker: br.key, blockers: [p.blockers[0].key] }] };
        return { blocks: [{ attacker: br.key, blockers: [p.blockers[0].key, p.blockers[1].key] }] };
      } }, { maxTurns: 2 });
  const f = seen[0] || {}, fl = f.names && Object.keys(f.why || {}).length;
  const flyKey = f.legal && Object.keys(f.legal).find(k => !(f.legal[k] || []).length);
  check('blocks: each creature that can\'t block an attacker comes with the reason (flying)', !!flyKey && Object.values((f.why || {})[flyKey] || {}).every(t => /can't block Test Flyer \(it has flying\)/.test(t)) && Object.keys((f.why || {})[flyKey] || {}).length === 2, f);
  check('blocks: the menace attackers are named; one blocker on one is refused with the reason, two are accepted',
    (f.menace || []).length === 1 && seen.length === 2 && /menace: block it with two or more/.test(seen[1].error || '') && !seen[2], seen.map(x => x.error));
}

// 3o3. the cleanup discard: more than seven cards at the end of the person's turn, they choose what goes
{
  const asks = [];
  const { T } = scenario(deckOf([CARDS.bear], 'Mountain'), deckOf([CARDS.ogre], 'Island'),
    { 0: { hand: ['Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Test Bear'] }, 1: {} },
    { turn(ctx) { return null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'discard') { asks.push(p); return { choose: p.options.filter(o => o.name === 'Mountain').slice(0, p.min).map(o => o.key) }; } return null; } }, { maxTurns: 1 });
  const g = T.games[0];
  check('cleanup: over seven cards, the person is asked which to discard (exactly the excess), and those go',
    asks.length === 1 && asks[0].min === asks[0].max && g.you.hand.length === 7 && g.you.hand.some(o => o.def.name === 'Test Bear'), { asks: asks.map(a => [a.min, a.max, a.options.length]), hand: g.you.hand.length });
}

// 3o4. the person's own turn: summoning sickness and haste, the mana pool emptying between steps, priority with their
// own spell on the stack, "you may" with no answer taking the default.
{
  const hasty = made({ name: 'Test Hasty', types: ['creature'], cost: '{R}', pt: [2, 1], keywords: [{ name: 'Haste' }] });
  const shock = made({ name: 'Test Zap', types: ['instant'], cost: '{R}', abilities: [{ kind: 'static', effects: [{ op: 'damage', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent' }, text: 'Test Zap deals 1 damage to target opponent.' }], text: 'Test Zap deals 1 damage to target opponent.' }], text: 'Test Zap deals 1 damage to target opponent.' });
  let able = null, poolMain2 = null, poolMain1 = null, ownPriority = null;
  const { A } = scenario(deckOf([CARDS.bear, hasty, shock, shock], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Test Bear', 'Test Hasty', 'Test Zap', 'Test Zap'] }, 1: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1) return null;
        if (ctx.phase === 'main1') {
          if (!A.b) { A.b = 1; return { type: 'cast', card: { name: 'Test Bear' } }; }
          if (!A.h) { A.h = 1; return { type: 'cast', card: { name: 'Test Hasty' } }; }
          if (!A.z) { A.z = 1; return { type: 'cast', card: { name: 'Test Zap' } }; }
          if (!A.t) { A.t = 1; return { type: 'tap_mana', card: { name: 'Mountain' } }; }
          if (poolMain1 == null) poolMain1 = (ctx.pool || []).join('');
          if (!A.a) { A.a = 1; return { type: 'attack' }; }
        }
        if (ctx.phase === 'main2' && poolMain2 == null) poolMain2 = (ctx.pool || []).join('');
        return null; },
      ask(p) {
        if (p.kind === 'attackers' && !able) { able = p.attackers.map(a => a.name); return { attacks: [] }; }
        if (p.kind === 'priority' && p.active === 0 && ownPriority == null && /Test Zap/.test(p.text || '')) ownPriority = p.text;
        return null; } }, { maxTurns: 1 });
  check('summoning sickness: a creature cast this turn cannot attack; one with haste can', able && able.includes('Test Hasty') && !able.includes('Test Bear'), able);
  check('mana tapped ahead floats in its step and is gone in the next (the pool empties between steps)', poolMain1 === 'R' && poolMain2 === '', { poolMain1, poolMain2, refused: refusals(A) });
  check('with their own spell on the stack and an instant they could cast, the person gets priority (it says so)', !!ownPriority, ownPriority);
}

// 3p. one card, several legal plays: each is its own action with its own label and cost (the table offers the choice).
/** A modal double-faced card made for a test: two faces, either `made` spec. */
function madeMdfc(front, back, extra) {
  const a = made(front), b = made(back), name = front.name + ' // ' + back.name;
  return Object.assign({ name, qty: 1, commander: !!front.commander,
    row: Object.assign({}, a.row, { name, type_line: a.row.type_line + ' // ' + b.row.type_line, layout: 'modal_dfc', produced_mana_json: back.produces || null, faces_json: [{ name: front.name }, { name: back.name }] }),
    ir: { layout: 'modal_dfc', roles: [], provides: [], faces: [a.ir.faces[0], b.ir.faces[0]] } }, extra || {});
}
const manaAb = c => ({ kind: 'mana', cost: { mana: null, tap: true }, activation_limit: 'any_time', effects: [{ op: 'add_mana', mana: '{' + c + '}', target: { who: 'you' } }], text: '{T}: Add {' + c + '}.' });
{
  const sink = madeMdfc({ name: 'Test Sink', types: ['instant'], cost: '{1}{U}{U}', abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Draw a card.' }] },
    { name: 'Test Springs', types: ['land'], abilities: [manaAb('U')], produces: ['U'] });
  const path2 = madeMdfc({ name: 'Test Pathway', types: ['land'], abilities: [manaAb('U')], produces: ['U'] }, { name: 'Test Otherway', types: ['land'], abilities: [manaAb('B')], produces: ['B'] });
  const evoker = made({ name: 'Test Evoker', types: ['creature'], cost: '{3}{U}{U}', pt: [3, 3] });
  evoker.ir.faces[0].costs.alternative = [{ name: 'evoke', cost: '{U}', text: 'Evoke {U}' }];
  let legal = null, legal2 = null;
  const { T, A } = scenario(deckOf([sink, path2, evoker], 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island'], hand: ['Test Sink // Test Springs', 'Test Pathway // Test Otherway', 'Test Evoker'] }, 1: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!legal) { legal = ctx.legal; const a = ctx.legal.find(x => x.id.endsWith(':back') && x.card.name.startsWith('Test Sink')); return a ? { type: 'play_land', id: a.id } : null; }
        if (!legal2) { legal2 = ctx.legal; const a = ctx.legal.find(x => x.mode === 'evoke'); return a ? { type: 'cast', id: a.id } : null; }
        return null;
      } }, { maxTurns: 1 });
  const by = (l, name) => (l || []).filter(x => x.card.name.startsWith(name)).map(x => `${x.type}|${x.label}|${x.cost}`).sort();
  check('a modal card with a land face: "Play <land face> (land side)" and "Cast <spell face>" with its cost are two actions', JSON.stringify(by(legal, 'Test Sink')) === JSON.stringify(['cast|Cast Test Sink|{1}{U}{U}', 'play_land|Play Test Springs (land side)|']), by(legal, 'Test Sink'));
  check('…a pathway offers both land faces', JSON.stringify(by(legal, 'Test Pathway')) === JSON.stringify(['play_land|Play Test Otherway (land side)|', 'play_land|Play Test Pathway|']), by(legal, 'Test Pathway'));
  check('…an alternative cost is its own action: "Cast X" {3}{U}{U} and "Cast X (evoke)" {U}', JSON.stringify(by(legal, 'Test Evoker')) === JSON.stringify(['cast|Cast Test Evoker (evoke)|{U}']) || JSON.stringify(by(legal, 'Test Evoker')).includes('(evoke)|{U}'), by(legal, 'Test Evoker'));
  const sinkObj = T.games[0].you.battlefield.find(o => /Test (Sink|Springs)/.test(o.def.name));
  check('…the land side chosen is played as that land (no cast); the land drop is used', sinkObj && sinkObj.def.name === 'Test Springs' && !A.ops.some(op => op.type === 'cast' && /Test Sink/.test(op.card.name)) && !(legal2 || []).some(x => x.type === 'play_land'), sinkObj && sinkObj.def.name);
  check('…the evoke cast chosen is cast for {U}', A.ops.some(op => op.type === 'cast' && op.card.name === 'Test Evoker'), refusals(A));
}
{
  // A modal double-faced commander: either face from the command zone, the tax on both.
  const valki = madeMdfc({ name: 'Test Valki', types: ['creature'], super: ['Legendary'], cost: '{1}{B}', pt: [2, 1], commander: true }, { name: 'Test Lantern', types: ['artifact'], super: ['Legendary'], cost: '{3}{B}' });
  const human = { name: 'test', commander: 'Test Valki // Test Lantern', cards: [valki, real('Swamp', 60)] };
  if (!ALL.has('Swamp')) human.cards[1] = real('Island', 60);
  let legal = null;
  const { T } = scenario(human, deckOf([], 'Island'), { 0: { battlefield: [ALL.has('Swamp') ? 'Swamp' : 'Island', ALL.has('Swamp') ? 'Swamp' : 'Island', ALL.has('Swamp') ? 'Swamp' : 'Island', ALL.has('Swamp') ? 'Swamp' : 'Island', ALL.has('Swamp') ? 'Swamp' : 'Island', ALL.has('Swamp') ? 'Swamp' : 'Island'] }, 1: {}, after: T => { T.games[0].you.commanderCasts = 1; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || legal) return null;
        legal = ctx.legal; const a = ctx.legal.find(x => x.mode === 'command_back'); return a ? { type: 'cast', id: a.id } : null;
      } }, { maxTurns: 1 });
  const cmd = (legal || []).filter(x => x.type === 'cast').map(x => `${x.label}|${x.cost}`).sort();
  const on = T.games[0].you.battlefield.find(o => /Test (Valki|Lantern)/.test(o.def.name));
  const swampOk = ALL.has('Swamp');
  check('a modal double-faced commander: both faces castable from the command zone, each with the commander tax', swampOk ? JSON.stringify(cmd) === JSON.stringify(['Cast Test Lantern from the command zone|{5}{B}', 'Cast Test Valki from the command zone|{3}{B}']) : cmd.length === 0, cmd);
  if (swampOk) check('…the back face cast from the command zone arrives as that face and counts as a commander cast', on && on.def.name === 'Test Lantern' && T.games[0].you.commanderCasts === 2, { on: on && on.def.name, casts: T.games[0].you.commanderCasts });
}

// 3o5. a land's own ability does not open a priority window by itself (fetch lands would stop every step); with a stop
// the window opens and the ability is in it
{
  const spring = made({ name: 'Test Spring', types: ['land'], abilities: [manaAb('G'), { kind: 'activated', cost: { mana: '{1}', tap: true }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: '{1}, {T}: You gain 1 life.' }], text: '{T}: Add {G}.\n{1}, {T}: You gain 1 life.' });
  const run = stops => {
    const seen = [];
    scenario(deckOf([spring], 'Forest'), deckOf([], 'Island'), { 0: { battlefield: ['Test Spring', 'Forest', 'Forest'] }, 1: {} },
      { ask(p) { if (p.kind === 'priority' && p.active === 1) seen.push({ step: p.step, forced: p.forced, legal: (p.legal || []).map(a => a.label) }); return null; } }, Object.assign({ maxTurns: 2 }, stops ? { stops } : {}));
    return seen;
  };
  const plain = run(null), stopped = run({ mine: [], theirs: ['upkeep'] });
  check('a land ability alone opens no priority window on the others\' turns', plain.length === 0, plain);
  check('…with a stop there, the window opens and offers it', stopped.some(x => x.step === 'upkeep' && x.legal.some(l => /Test Spring: \{1\}, \{T\}: You gain 1 life/.test(l))), stopped);
}

// 3q. damage aimed by the person, in a four-seat game: every legal player and permanent is offered for each wording.
{
  const dmg = (name, text, target) => made({ name, types: ['instant'], cost: '{R}', abilities: [{ kind: 'static', effects: [{ op: 'damage', n: { kind: 'fixed', value: 2 }, target, text }], text }] });
  const spells = [
    dmg('Test Shock', 'Test Shock deals 2 damage to any target.', { who: 'any', object: { types: ['creature', 'planeswalker', 'battle'], text: 'any target' }, n_targets: 1 }),
    dmg('Test Strike', 'Test Strike deals 2 damage to target player or planeswalker.', { who: 'any', object: { types: ['planeswalker'], text: 'target player or planeswalker' }, n_targets: 1 }),
    dmg('Test Jab', 'Test Jab deals 2 damage to target opponent.', { who: 'target_opponent' }),
    dmg('Test Poke', 'Test Poke deals 2 damage to target player.', { who: 'target_player' }),
    dmg('Test Spark', 'Test Spark deals 2 damage to target creature or player.', { who: 'any', object: { types: ['creature'], text: 'target creature or player' }, n_targets: 1 }),
    dmg('Test Zap', 'Test Zap deals 2 damage to target creature.', { who: 'any', object: { types: ['creature'], text: 'target creature' }, n_targets: 1 }),
    dmg('Test Snipe', 'Test Snipe deals 2 damage to target creature an opponent controls.', { who: 'any', object: { types: ['creature'], controller: 'opp', text: 'target creature an opponent controls' }, n_targets: 1 }),
    made({ name: 'Test Insight', types: ['instant'], cost: '{R}', abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'target_player' }, text: 'Target player draws two cards.' }], text: 'Target player draws two cards.' }] }),
    made({ name: 'Test Grind', types: ['instant'], cost: '{R}', abilities: [{ kind: 'static', effects: [{ op: 'mill', n: { kind: 'fixed', value: 3 }, target: { who: 'target_player' }, text: 'Target player mills three cards.' }], text: 'Target player mills three cards.' }] }),
  ];
  const veiled = made({ name: 'Test Veiled', types: ['creature'], cost: '{1}{G}', pt: [2, 2], keywords: [{ name: 'Hexproof' }] });
  const asked = {}, answer = { 'Test Insight': 'player:2', 'Test Grind': 'player:0', 'Test Shock': 'player:0', 'Test Strike': 'Test Walker', 'Test Jab': 'player:3', 'Test Poke': 'player:2', 'Test Spark': 'Test Brute', 'Test Zap': 'Test Ogre' };
  const { T, A } = scenario(deckOf(spells.concat([CARDS.brute]), 'Mountain'), [deckOf([CARDS.ogre], 'Island'), deckOf([CARDS.walker], 'Plains'), deckOf([veiled, CARDS.bear], 'Forest')],
    { 0: { battlefield: ['Test Brute'].concat(Array(9).fill('Mountain')), hand: spells.map(s => s.name) }, 1: { battlefield: ['Test Ogre'] }, 2: { battlefield: ['Test Walker'] }, 3: { battlefield: ['Test Veiled', 'Test Bear'] } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        A.n = (A.n || 0); const s = spells[A.n++]; return s ? { type: 'cast', card: { name: s.name } } : null;
      },
      ask(p) {
        if (p.kind !== 'choose' || (p.purpose !== 'damage' && p.purpose !== 'player') || !p.source) return null;
        asked[p.source.name] = p.options.map(o => (o.kind === 'player' ? 'player:' + o.seat : o.name)).sort();
        const want = answer[p.source.name]; const o = p.options.find(x => x.key === want || x.name === want);
        return o ? { choose: [o.key] } : null;
      } }, { maxTurns: 1, seed: 5 });
  const P = ['player:0', 'player:1', 'player:2', 'player:3'];
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify([...b].sort());
  check('"any target": every living player (the person too) and every creature, planeswalker and battle they may target', eq(asked['Test Shock'], P.concat(['Test Bear', 'Test Brute', 'Test Ogre', 'Test Walker'])), asked['Test Shock']);
  check('"target player or planeswalker": every player and planeswalker, no creature', eq(asked['Test Strike'], P.concat(['Test Walker'])), asked['Test Strike']);
  check('"target opponent": the three opponents, not the person', eq(asked['Test Jab'], ['player:1', 'player:2', 'player:3']), asked['Test Jab']);
  check('"target player": every player, the person included', eq(asked['Test Poke'], P), asked['Test Poke']);
  check('"target creature or player": every player and every creature they may target, no planeswalker', eq(asked['Test Spark'], P.concat(['Test Bear', 'Test Brute', 'Test Ogre'])), asked['Test Spark']);
  check('"target creature": the person\'s own creatures too, never one with hexproof of an opponent\'s', eq(asked['Test Zap'], ['Test Bear', 'Test Brute', 'Test Ogre']), asked['Test Zap']);
  check('"target creature an opponent controls": not the person\'s own (one left after the rest: no question)', !asked['Test Snipe'] || !asked['Test Snipe'].includes('Test Brute'), asked['Test Snipe']);
  // what the person's own turn did (the AI seats attack afterwards)
  const mine = A.ops.slice(0, A.ops.findIndex(op => op.type === 'turn' && op.seat === 1));
  const lifeOf = s => { const l = mine.filter(op => op.type === 'life' && op.seat === s).pop(); return l ? l.life : 40; };
  const hit = name => mine.filter(op => op.type === 'damage' && op.card.name === name).reduce((n, op) => n + Math.max(0, op.delta), 0);
  const loyal = (mine.filter(op => op.type === 'counters' && op.card.name === 'Test Walker').pop() || { counters: {} }).counters.loyalty;
  check('…each lands where the person aimed it: themselves, the planeswalker, seat 3, seat 2, their own creature, the Ogre', lifeOf(0) === 38 && lifeOf(3) === 38 && lifeOf(2) === 38 && lifeOf(1) === 40 && hit('Test Brute') === 2 && hit('Test Ogre') >= 2 && loyal === 2,
    { lives: [0, 1, 2, 3].map(lifeOf), brute: hit('Test Brute'), ogre: hit('Test Ogre'), loyal });
  check('"target player draws / mills": every player offered (the person too); an opponent drew, the person milled', eq(asked['Test Insight'] || [], P) && eq(asked['Test Grind'] || [], P) && mine.some(op => op.type === 'draw' && op.seat === 2 && op.count === 2) && mine.filter(op => op.type === 'move' && op.from === 'library' && op.to === 'graveyard' && op.fromSeat === 0).length >= 1,
    { insight: asked['Test Insight'], grind: asked['Test Grind'], draws: mine.filter(op => op.type === 'draw').map(op => op.seat + ':' + op.count), mills: mine.filter(op => op.type === 'move' && op.to === 'graveyard' && op.from === 'library').map(op => op.fromSeat) });
}

// 3r. status ops: exerted and "doesn't untap" go on as it happens and come off at the right untap step.
{
  const exerter = made({ name: 'Test Exerter', types: ['creature'], cost: '{1}{W}', pt: [2, 2], abilities: [{ kind: 'activated', cost: { other: 'exert this creature' }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'Exert this creature: You gain 2 life.' }] });
  const freeze = made({ name: 'Test Freeze', types: ['instant'], cost: '{R}', abilities: [{ kind: 'static', effects: [{ op: 'tap', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: "Tap target creature. It doesn't untap during its controller's next untap step." }], text: "Tap target creature. It doesn't untap during its controller's next untap step." }] });
  let offered = null;
  const { A, T } = scenario(deckOf([exerter, freeze], 'Mountain'), deckOf([CARDS.ogre], 'Island'),
    { 0: { battlefield: ['Test Exerter', 'Mountain'], hand: ['Test Freeze'] }, 1: { battlefield: ['Test Ogre'] } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.e) { A.e = 1; offered = ctx.legal.find(x => x.card.name === 'Test Exerter'); return offered ? { type: 'activate', id: offered.id } : null; }
        if (!A.f) { A.f = 1; return { type: 'cast', card: { name: 'Test Freeze' }, targets: [{ name: 'Test Ogre' }] }; }
        return null;
      } }, { maxTurns: 2 });
  const idx = (pred) => A.ops.findIndex(pred);
  const st = name => A.ops.map((op, i) => [op, i]).filter(([op]) => op.type === 'status' && op.card.name === name);
  const untap = (seat, round) => idx(op => op.type === 'step' && op.step === 'untap' && op.seat === seat && op.round === round);
  const ex = st('Test Exerter'), fr = st('Test Ogre');
  check('an "exert this" ability is offered (its cost is modelled) and the person is not told it cannot be played', !!offered && !A.ops.some(op => op.type === 'say' && /Test Exerter/.test(op.text) && /not modelled/.test(op.text)), offered && offered.label);
  check('exerted: a status op when it is exerted, and [] at its controller\'s next untap step', ex.length >= 2 && ex[0][0].status.includes('exerted') && ex[1][0].status.length === 0 && ex[1][1] > untap(0, 2) && untap(0, 2) > 0, ex.map(([op, i]) => op.status.join('+') + '@' + i).concat(['untap0r2@' + untap(0, 2)]));
  check('"doesn\'t untap": a status op when tapped down, kept through its controller\'s next untap step, then []', fr.length >= 2 && fr[0][0].status.includes("doesn't untap") && fr[1][0].status.length === 0 && fr[1][1] > untap(1, 1) && (T.games[1].you.battlefield.find(o => o.def.name === 'Test Ogre') || {}).tapped !== undefined,
    fr.map(([op, i]) => op.status.join('+') + '@' + i).concat(['untap1r1@' + untap(1, 1)]));
}
{
  // goad until the goader's next turn: on when goaded, off when the person's next turn begins
  const goader = made({ name: 'Test Goader', types: ['sorcery'], cost: '{R}', abilities: [{ kind: 'static', effects: [{ op: 'grant_ability', keyword: 'goad', target: { who: 'any', object: { types: ['creature'], controller: 'opp' } }, text: 'Goad each creature your opponents control that entered this turn.' }], text: 'Goad target creature.' }] });
  const { A } = scenario(deckOf([goader], 'Mountain'), deckOf([CARDS.ogre], 'Island'),
    { 0: { battlefield: ['Mountain'], hand: ['Test Goader'] }, 1: { battlefield: ['Test Ogre'] }, after: T => { for (const o of T.games[1].you.battlefield) o.enteredTurn = T.games[0].turn + 1; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.g) { A.g = 1; return { type: 'cast', card: { name: 'Test Goader' } }; } return null; } }, { maxTurns: 2 });
  const st = A.ops.map((op, i) => [op, i]).filter(([op]) => op.type === 'status' && op.card.name === 'Test Ogre');
  check('goaded: a status op when goaded, [] when the goader\'s next turn begins', st.length >= 2 && st[0][0].status.includes('goaded') && st[1][0].status.length === 0, st.map(([op, i]) => op.status.join('+') + '@' + i));
}

// 3s. the person's choices the rules give them: the commander's zone, the legend rule, the order of their triggers.
for (const toCommand of [true, false]) {
  let asked = null;
  const { T } = scenario(deckOf([murder], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain'], hand: ['Test Murder'] }, 1: {}, after: T => { const g = T.games[0], c = g.you.command[0]; g._remove(c); c.zone = 'battlefield'; c.sick = false; g.you.battlefield.push(c); g.dirty(); } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Test Murder' }, targets: [{ name: 'Test Commander' }] }; } return null; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'commander_zone') { asked = p; return { yes: toCommand }; } return null; } }, { maxTurns: 1 });
  check(`the commander would die: the person is asked whether it goes to the command zone (answer ${toCommand ? 'yes' : 'no'})`, asked && /command zone/.test(asked.text) && at(T, 0, 'Test Commander') === (toCommand ? 'command' : 'graveyard'), { asked: asked && asked.text, at: at(T, 0, 'Test Commander') });
}
{
  const legend = made({ name: 'Test Legend', types: ['creature'], super: ['Legendary'], cost: '{1}', pt: [2, 2] });
  let asked = null, keepKey = null;
  const { T } = scenario(deckOf([legend, Object.assign({}, legend)], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Test Legend'], hand: ['Test Legend'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Test Legend' } }; } return null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'legend') { asked = p; keepKey = p.options[1].key; return { choose: [keepKey] }; } return null; } }, { maxTurns: 1 });
  const on = T.games[0].you.battlefield.filter(o => o.def.name === 'Test Legend');
  check('the legend rule: the person keeps the one they choose (the other goes to the graveyard)', asked && asked.options.length === 2 && on.length === 1 && keyOf(on[0]) === keepKey && T.games[0].you.graveyard.some(o => o.def.name === 'Test Legend'), { asked: !!asked, on: on.map(keyOf), keepKey });
}
{
  const upk = (name, n) => made({ name, types: ['enchantment'], cost: '{1}', abilities: [{ kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'you' }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: n }, target: { who: 'you' }, text: `you gain ${n} life` }], text: `At the beginning of your upkeep, you gain ${n} life.` }] });
  let asked = null;
  const { A } = scenario(deckOf([upk('Test Dawn', 1), upk('Test Dusk', 2)], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Test Dawn', 'Test Dusk'] }, 1: {} },
    { ask(p) { if (p.kind === 'choose' && p.what === 'order' && !asked) { asked = p; const dusk = p.options.find(o => /Test Dusk/.test(o.name)), dawn = p.options.find(o => /Test Dawn/.test(o.name)); return { choose: [dusk.key, dawn.key] }; } return null; } }, { maxTurns: 2 });
  const res = A.ops.filter(op => op.type === 'resolve' && op.card && /Test (Dawn|Dusk)/.test(op.card.name)).map(op => op.card.name);
  check('two different triggers of the person\'s at once: they order them (Dusk put on first, so Dawn resolves first)', asked && asked.options.length === 2 && asked.min === 2 && res[0] === 'Test Dawn' && res[1] === 'Test Dusk', { asked: asked && asked.options.map(o => o.name), res: res.slice(0, 4) });
}
// Many identical triggers (Shared Animosity once per attacking goblin) with one other: the person orders two groups,
// not every trigger; each group goes on the stack together and every trigger still resolves, in stack order.
// With priority set to auto-pass ('stops'), they are asked only at their stops.
const goblins = ['Goblin Instigator', 'Goblin Chieftain', 'Goblin Piledriver', 'Goblin Warchief', 'Goblin Matron', 'Goblin Lackey'];
for (const respond of ['able', 'stops']) {
  let order = null;
  const { A } = scenario(deckOf(['Krenko, Mob Boss', 'Shared Animosity', ...goblins, 'Goblin Bombardment'], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Shared Animosity', 'Krenko, Mob Boss', 'Goblin Bombardment', ...goblins, 'Mountain', 'Mountain', 'Mountain'] }, 1: { battlefield: ['Island'], life: 200 } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.canAttack && !A.c) { A.c = 1; return { type: 'attack' }; } return null; },
      ask(p) {
        if (p.kind === 'attackers') return { attacks: p.attackers.map(a => ({ card: a.key, target: 'player:1' })) };
        if (p.kind === 'choose' && p.what === 'order') { order = p; return { choose: p.options.map(o => o.key).reverse() }; }
        return null;
      } }, { maxTurns: 1, respond, stops: { mine: ['end'], theirs: [] } });
  const pushed = A.ops.filter(op => op.type === 'trigger' && op.card && op.card.name === 'Shared Animosity').length;
  const resolved = A.ops.filter(op => op.type === 'resolve' && op.card && op.card.name === 'Shared Animosity').length;
  const asks = A.prompts.filter(p => p.kind === 'priority');
  if (respond === 'able') {
    check('identical triggers are ordered as one group: two choices for seven attackers\' triggers, the count in its name', order && order.options.length === 2 && order.min === 2 && order.options.some(o => /Shared Animosity.*\(×7\)/.test(o.name)), order && order.options.map(o => o.name));
    check('…and every one of them still goes on the stack and resolves', pushed === 7 && resolved === 7, { pushed, resolved });
    check('…asking for priority (the default): a sacrifice outlet opens windows at each step', asks.length > 3, asks.length);
  } else {
    check('priority on auto-pass (respond "stops"): asked only at their stop', asks.length === 1 && asks[0].step === 'end' && asks[0].forced, asks.map(p => p.step || p.reason));
    check('…the triggers still all resolve', pushed === 7 && resolved === 7, { pushed, resolved });
  }
}
{
  // London mulligan: the first one is free in multiplayer; the second puts one card on the bottom, chosen by the person.
  let mull = 0, bottom = null;
  const M = scripted({ ask(p) { if (p.kind === 'mulligan') { mull++; return { keep: mull > 2 }; } if (p.kind === 'choose' && p.what === 'bottom') { bottom = p; return { choose: [p.options[p.options.length - 1].key] }; } return null; } });
  playDirect({ human: fixtures[0], opponents: [fixtures[1], fixtures[2], fixtures[0]], seed: 41, humanSeat: 0, maxTurns: 1 }, M);
  const kept = M.ops.find(op => op.type === 'say' && op.seat === 0 && /^You keep/.test(op.text));
  check('mulligans: asked each time; two mulligans keep 6 (the first is free) with the bottom card chosen by the person', mull === 3 && bottom && bottom.min === 1 && bottom.options.length === 7 && kept && /keep 6 cards \(2 mulligans\)/.test(kept.text), { mull, bottom: bottom && bottom.options.length, kept: kept && kept.text, says: M.ops.filter(op => op.type === "say" && /keep/.test(op.text)).map(op => op.seat + op.text) });
}

// 3r. the newer rules for the person's seat: face down (morph) and face up, foretell, a colour and a creature type
// chosen as a permanent enters, a curse's player, the Ring-bearer, madness, eternalize, a fog in the priority strip and
// its status, the person's own infinite loop.
{
  const hidden = made({ name: 'Test Hidden', types: ['creature'], cost: '{4}{G}{G}', pt: [5, 5], keywords: [{ name: 'Morph', param: '{1}{G}' }], text: 'Morph {1}{G}' });
  const seer = made({ name: 'Test Seer', types: ['creature'], cost: '{2}{G}', pt: [2, 2], abilities: [{ kind: 'activated', cost: { tap: true }, effects: [{ op: 'transform_flip', target: { who: 'any', object: { types: ['creature'], controller: 'you' }, n_targets: 1 }, text: 'Turn target face-down attacking creature you control face up.' }], text: '{T}: Turn target face-down attacking creature you control face up.' }] });
  let legal1 = null, legal2 = null, legal3 = null;
  const { T, A } = scenario(deckOf([hidden, seer], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Test Seer'], hand: ['Test Hidden'] }, 1: {} },
    { turn(ctx) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1') return null;
        if (ctx.round === 1 && !legal1) { legal1 = ctx.legal; const a = ctx.legal.find(x => x.mode === 'facedown'); return a ? { type: 'cast', id: a.id } : null; }
        if (ctx.round === 1 && !legal2) { legal2 = ctx.legal; return null; }
        if (ctx.round === 2 && !legal3) { legal3 = ctx.legal; const a = ctx.legal.find(x => x.ability === 'faceup'); return a ? { type: 'activate', id: a.id } : null; }
        return null;
      } }, { maxTurns: 3 });
  const fd = (legal1 || []).find(x => x.mode === 'facedown');
  check('an ability that turns a face-down attacking creature face up is not offered with no such creature (Kaust)', !(legal1 || []).some(x => /Test Seer/.test(x.label)) && !(legal3 || []).some(x => /Test Seer/.test(x.label)), (legal1 || []).map(x => x.label));
  check('morph: "Cast X face down (morph)" for {3} is a legal action beside the ordinary cast', !!fd && fd.label === 'Cast Test Hidden face down (morph)' && fd.cost === '{3}' && fd.speed === 'sorcery', (legal1 || []).map(x => x.label + '|' + x.cost));
  const pub = A.ops.filter(op => !op.private), priv = A.ops.filter(op => op.private);
  const castOp = pub.find(op => op.type === 'cast' && op.card && op.card.faceDown);
  check('…cast face down, the table is told "face-down creature" only; the real name is in no public line, only in the ref\'s adapter-only `real`',
    !!castOp && castOp.card.name === 'face-down creature' && castOp.card.real === 'Test Hidden' && !pub.some(op => op.seq < (pub.find(o => /face up/.test(o.text || '')) || { seq: 1e9 }).seq && JSON.stringify(op, (k, v) => (k === 'real' ? undefined : v)).includes('Test Hidden')), castOp);
  check('…the person is told privately what their face-down creature is', priv.some(op => op.type === 'facedown' && op.card.name === 'Test Hidden' && /Test Hidden \(morph\)/.test(op.text)), priv.filter(op => op.type === 'facedown'));
  const up = (legal3 || []).find(x => x.ability === 'faceup');
  check('…turning it face up is a legal action at instant speed with its morph cost, named for the person', !!up && up.label === 'Turn Test Hidden face up (morph)' && up.cost === '{1}{G}' && up.speed === 'instant', (legal3 || []).map(x => x.label + '|' + x.cost));
  const tr = pub.find(op => op.type === 'transform' && op.faceUp);
  const obj = T.games[0].you.battlefield.find(o => o.def.name === 'Test Hidden');
  check('…turned face up: a transform op with faceUp, and the engine has the real 5/5', !!tr && tr.name === 'Test Hidden' && obj && !obj.faceDown && T.games[0].chars(obj).power === 5, { tr, refused: refusals(A) });
}
{
  const omen = made({ name: 'Test Omen', types: ['instant'], cost: '{2}{U}{U}', abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'Draw two cards.' }], text: 'Draw two cards.\nForetell {U}' });
  omen.ir.faces[0].costs.alternative = [{ name: 'foretell', cost: '{U}', text: 'Foretell {U}' }];
  let legal1 = null, legal2 = null;
  const { T, A } = scenario(deckOf([omen], 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island'], hand: ['Test Omen'] }, 1: {} },
    { turn(ctx) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1') return null;
        if (ctx.round === 1 && !legal1) { legal1 = ctx.legal; const a = ctx.legal.find(x => x.mode === 'foretell_exile'); return a ? { type: 'cast', id: a.id } : null; }
        if (ctx.round === 2 && !legal2) { legal2 = ctx.legal; const a = ctx.legal.find(x => x.mode === 'foretell'); return a ? { type: 'cast', id: a.id } : null; }
        return null;
      } }, { maxTurns: 3 });
  const fe = (legal1 || []).find(x => x.mode === 'foretell_exile'), fc = (legal2 || []).find(x => x.mode === 'foretell');
  check('foretell: "Foretell X (exile it face down)" for {2} is a way to play the card in hand', !!fe && fe.label === 'Foretell Test Omen (exile it face down)' && fe.cost === '{2}', (legal1 || []).map(x => x.label + '|' + x.cost));
  const ex = A.ops.find(op => op.type === 'move' && op.to === 'exile' && op.from === 'hand');
  check('…the table sees a "foretold card" go to exile, never its name', !!ex && ex.card.name === 'foretold card' && ex.card.faceDown, ex);
  check('…on a later turn "Cast X (foretold)" for its foretell cost, from exile', !!fc && fc.cost === '{U}' && fc.label === 'Cast Test Omen (foretold)' && at(T, 0, 'Test Omen') === 'graveyard', { fc, refused: refusals(A) });
}
{
  const banner = made({ name: 'Test Banner', types: ['artifact'], cost: '{1}', text: 'As this artifact enters, choose a color.' });
  const totem = made({ name: 'Test Totem', types: ['artifact'], cost: '{1}', text: 'As this artifact enters, choose a creature type.' });
  const curse = made({ name: 'Test Curse', types: ['enchantment'], sub: ['Aura', 'Curse'], cost: '{1}', keywords: [{ name: 'Enchant', param: 'player' }], text: 'Enchant player\nEnchanted player can\'t gain life.' });
  const asks = [];
  const bear = made({ name: 'Test Bear', types: ['creature'], sub: ['Bear'], cost: '{1}{G}', pt: [2, 2] });
  const { T, A } = scenario(deckOf([banner, totem, curse, bear, Object.assign({}, bear), Object.assign({}, bear)], 'Forest'), [deckOf([], 'Island'), deckOf([], 'Island'), deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest'], hand: ['Test Banner', 'Test Totem', 'Test Curse'] }, 1: {}, 2: {}, 3: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null;
        for (const n of ['Test Banner', 'Test Totem', 'Test Curse']) if (!A[n]) { A[n] = 1; return { type: 'cast', card: { name: n } }; }
        return null;
      },
      ask(p) {
        if (p.kind === 'modes' && /choose a colou?r/.test(p.text)) { asks.push(p); return { modes: [p.options.findIndex(o => o.text === 'red')] }; }
        if (p.kind === 'modes' && /creature type/.test(p.text)) { asks.push(p); return { modes: [p.options.findIndex(o => o.text === 'Bear')] }; }
        if (p.kind === 'choose' && p.purpose === 'enchant_player') { asks.push(p); return { choose: ['player:2'] }; }
        return null;
      } }, { maxTurns: 1 });
  const g = T.games[0], b = g.bf.find(o => o.def.name === 'Test Banner'), t = g.bf.find(o => o.def.name === 'Test Totem'), c = g.bf.find(o => o.def.name === 'Test Curse');
  check('"as this enters, choose a color": the person picks from the five colours (the strip\'s list)', asks.some(p => p.options.length === 5) && b && b.chosenColor === 'R', { asks: asks.map(p => p.text), chosen: b && b.chosenColor });
  check('"…choose a creature type": the types of their deck first; the pick is kept', asks.some(p => /creature type/.test(p.text) && p.options[0].text === 'Bear') && t && t.chosenType === 'bear', { opts: (asks.find(p => /creature type/.test(p.text)) || {}).options, chosen: t && t.chosenType });
  const att = A.ops.find(op => op.type === 'attach' && op.card.name === 'Test Curse');
  check('a curse: the person picks which player it enchants (each opponent, or themselves); the table is told it is attached to that player', c && c.enchantsPlayer === T.games[2] && !!att && att.to && att.to.player === 2 && /enchants /.test(att.text),
    { opts: (asks.find(p => p.purpose === 'enchant_player') || {}).options, att, refused: refusals(A) });
}
{
  const tempt = made({ name: 'Test Tempt', types: ['sorcery'], cost: '{1}', abilities: [{ kind: 'static', effects: [{ op: 'ring_tempts', text: 'The Ring tempts you.' }], text: 'The Ring tempts you.' }], text: 'The Ring tempts you.' });
  let ask = null;
  const { T, A } = scenario(deckOf([tempt, CARDS.bear, CARDS.brute], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Test Bear', 'Test Brute'], hand: ['Test Tempt'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.t) { A.t = 1; return { type: 'cast', card: { name: 'Test Tempt' } }; } return null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'ring_bearer') { ask = p; return { choose: [p.options.find(o => o.name === 'Test Bear').key] }; } return null; } }, { maxTurns: 1 });
  const g = T.games[0];
  check('the Ring tempts you: the person chooses the Ring-bearer', !!ask && g.ringBearer && g.ringBearer.def.name === 'Test Bear', { ask: ask && ask.options.map(o => o.name), rb: g.ringBearer && g.ringBearer.def.name });
  check('…the Ring-bearer is shown (a status) and the seat is "tempted by the Ring"', A.ops.some(op => op.type === 'status' && op.card.name === 'Test Bear' && op.status.includes('ring-bearer')) && A.ops.some(op => op.type === 'designations' && op.seat === 0 && op.ring === 1),
    A.ops.filter(op => op.type === 'status' || op.type === 'designations').map(op => op.text));
}
{
  const mad = made({ name: 'Test Madcap', types: ['creature'], cost: '{3}{R}{R}', pt: [4, 4], text: 'Madness {R}' });
  mad.ir.faces[0].costs.alternative = [{ name: 'madness', cost: '{R}', text: 'Madness {R}' }];
  const loot = made({ name: 'Test Rummage', types: ['sorcery'], cost: '{R}', abilities: [{ kind: 'static', effects: [{ op: 'discard', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Discard a card.' }], text: 'Discard a card.' }], text: 'Discard a card.' });
  let asked = null;
  const { T } = scenario(deckOf([mad, loot], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain'], hand: ['Test Rummage', 'Test Madcap'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; return { type: 'cast', card: { name: 'Test Rummage' } }; } return null; },
      ask(p) { if (p.kind === 'yesno' && /madness/.test(p.text)) { asked = p; return { yes: true }; } return null; } }, { maxTurns: 1 });
  check('madness: discarded, the person is asked whether to cast it for its madness cost; yes casts it', !!asked && at(T, 0, 'Test Madcap') === 'battlefield', { asked: asked && asked.text, at: at(T, 0, 'Test Madcap') });
}
{
  const mummy = made({ name: 'Test Mummy', types: ['creature'], sub: ['Human'], cost: '{1}{B}', pt: [2, 2], keywords: [{ name: 'Eternalize', param: '{2}{B}' }], text: 'Eternalize {2}{B}' });
  let legal = null;
  const { T } = scenario(deckOf([mummy], 'Swamp' in {} ? 'Swamp' : 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island'], hand: [] }, 1: {}, after: T => { const g = T.games[0], o = g.you.library.find(x => x.def.name === 'Test Mummy'); g._remove(o); o.zone = 'graveyard'; g.you.graveyard.push(o); g.planPay = (c) => Object.getPrototypeOf(Object.getPrototypeOf(g)).planPay.call(g, Object.assign({}, c, { pips: c.pips.map(() => 'U') })); } },
    { turn(ctx) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !legal) { legal = ctx.legal; const a = ctx.legal.find(x => x.ability === 'eternalize'); return a ? { type: 'activate', id: a.id } : null; } return null; } }, { maxTurns: 1 });
  const tok = T.games[0].bf.find(o => o.isToken && /Test Mummy/.test(o.def.name));
  check('eternalize from the graveyard is a legal action at sorcery speed; taken, a 4/4 black Zombie token copy', (legal || []).some(x => x.label === 'Eternalize Test Mummy' && x.speed === 'sorcery') && !!tok && T.games[0].chars(tok).power === 4, (legal || []).map(x => x.label));
}
{
  const fog = made({ name: 'Test Fog', types: ['instant'], cost: '{G}', abilities: [{ kind: 'static', effects: [{ op: 'prevent_damage', text: 'Prevent all combat damage that would be dealt this turn.' }], text: 'Prevent all combat damage that would be dealt this turn.' }], text: 'Prevent all combat damage that would be dealt this turn.' });
  let offered = null;
  const { T, A } = scenario(deckOf([fog], 'Forest'), deckOf([CARDS.ogre], 'Island'),
    { 0: { battlefield: ['Forest'], hand: ['Test Fog'] }, 1: { battlefield: ['Test Ogre'] } },
    { ask(p) {
        if (p.kind === 'priority' && p.active === 1 && (p.step === 'attackers' || p.step === 'blockers') && !offered) { offered = p; const a = (p.legal || []).find(x => x.card.name === 'Test Fog'); return a ? { type: 'cast', id: a.id } : null; }
        return null; } }, { maxTurns: 2 });
  const turn2 = A.ops.findIndex(op => op.type === 'turn' && op.round === 2), early = A.ops.slice(0, turn2 < 0 ? A.ops.length : turn2);
  check('a fog is offered in the priority strip once attackers are declared, and cast there prevents the combat damage', !!offered && !early.some(op => op.type === 'life' && op.seat === 0) && early.some(op => op.type === 'say' && /combat damage is prevented/.test(op.text)) && at(T, 0, 'Test Fog') === 'graveyard', { offered: offered && offered.legal.map(x => x.label), life: T.games[0].you.life });
  check('…the creatures it shields show it (status "damage prevented") for the turn', A.ops.some(op => op.type === 'status' && op.card.name === 'Test Ogre' && op.status.includes('damage prevented')), A.ops.filter(op => op.type === 'status').map(op => op.text));
}
// Alternative costs the sim does not cast itself, offered to the person as cast modes of their own; and the
// choices the person makes as things resolve (exert, goad, venture).
{
  // Emerge: the person chooses the creature to sacrifice; the cost is reduced by its mana value.
  const fiend = made({ name: 'Test Fiend', types: ['creature'], cost: '{5}{U}{U}', pt: [5, 6], text: 'Emerge {5}{U}{U}' });
  fiend.ir.faces[0].costs.alternative = [{ name: 'emerge', cost: '{5}{U}{U}', text: 'Emerge {5}{U}{U}', zone_cast_from: 'hand' }];
  let legal = null, ask = null;
  const { T } = scenario(deckOf([fiend, 'bear', 'brute'], 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island', 'Test Bear', 'Test Brute'], hand: ['Test Fiend'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; legal = ctx.legal; return { type: 'cast', card: { name: 'Test Fiend' }, mode: 'emerge' }; } return null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'sacrifice' && p.purpose === 'emerge') { ask = p; return { choose: [p.options.find(o => o.name === 'Test Brute').key] }; } return null; } }, { maxTurns: 1 });
  const g = T.games[0], islands = g.bf.filter(o => o.def.name === 'Island');
  check('emerge is a cast mode of its own when a creature could be sacrificed', (legal || []).some(x => x.card.name === 'Test Fiend' && x.mode === 'emerge' && /emerge/.test(x.label)), (legal || []).filter(x => x.card.name === 'Test Fiend'));
  check('…the person picks the creature to sacrifice (both creatures offered)', !!ask && ask.options.length === 2, ask && ask.options.map(o => o.name));
  check('…the chosen creature is sacrificed, the other stays, and the cost is reduced by its mana value ({2}{U}{U}: one Island left untapped)',
    at(T, 0, 'Test Fiend') === 'battlefield' && at(T, 0, 'Test Brute') === 'graveyard' && at(T, 0, 'Test Bear') === 'battlefield' && islands.filter(o => !o.tapped).length === 1, { fiend: at(T, 0, 'Test Fiend'), brute: at(T, 0, 'Test Brute'), untapped: islands.filter(o => !o.tapped).length });
}
{
  // Warp: cast for the warp cost; exiled at the next end step; castable from exile on a later turn, not the same one.
  const warper = made({ name: 'Test Warper', types: ['creature'], cost: '{3}{R}', pt: [3, 3], text: 'Warp {R}' });
  warper.ir.faces[0].costs.alternative = [{ name: 'other', cost: '{R}', text: 'Warp {R}', zone_cast_from: 'hand' }];
  const seen = {};
  let TT = null;
  const { T } = scenario(deckOf([warper], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Test Warper'] }, 1: {}, after: t => { TT = t; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn') return null;
        const fromExile = ctx.legal.find(x => x.card.name === 'Test Warper' && x.mode === 'exile');
        if (ctx.round === 1 && ctx.phase === 'main1' && !A.r) { A.r = 1; seen.warp = ctx.legal.find(x => x.card.name === 'Test Warper' && x.mode === 'warp'); return seen.warp ? { type: 'cast', id: seen.warp.id } : null; }
        if (ctx.round === 1 && ctx.phase === 'main2') { seen.sameTurn = !!fromExile; seen.zone1 = at(TT, 0, 'Test Warper'); }
        if (ctx.round === 2 && ctx.phase === 'main1' && !A.r2) { A.r2 = 1; seen.zone2 = at(TT, 0, 'Test Warper'); seen.later = !!fromExile; return fromExile ? { type: 'cast', id: fromExile.id } : null; }
        return null; } }, { maxTurns: 2 });
  check('warp is offered as a cast mode from hand, and cast for it the creature enters', !!seen.warp && /warp/.test(seen.warp.label) && seen.zone1 === 'battlefield', seen);
  check('…the warped card is exiled at the end step, and cannot be cast from exile that same turn', seen.sameTurn === false && seen.zone2 === 'exile', seen);
  check('…on a later turn it is castable from exile, for its mana cost', seen.later === true && at(T, 0, 'Test Warper') === 'battlefield' && T.games[0].bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 4, { seen, at: at(T, 0, 'Test Warper') });
}
{
  // Exert as it attacks: asked per creature; yes applies the "when you do" and it does not untap next untap step.
  const champ = () => made({ name: 'Test Champion', types: ['creature'], cost: '{2}{R}', pt: [3, 3], keywords: [{ name: 'Exert', param: null }], abilities: [{ kind: 'triggered', trigger: { event: 'attack', subject: { or_self: true }, controller_scope: 'you', condition: { text: 'You may exert this creature as it attacks' } },
    effects: [{ op: 'pump', pump: { p: 2, t: 0 }, duration: 'eot' }], text: 'You may exert this creature as it attacks. When you do, it gets +2/+0 until end of turn.' }] });
  const run = exert => {
    let asked = null, tappedNext = null, TT = null;
    const { T } = scenario(deckOf([champ()], 'Mountain'), deckOf([], 'Island'),
      { 0: { battlefield: ['Test Champion'] }, 1: {}, after: t => { TT = t; } },
      { turn(ctx) { if (ctx.kind === 'turn' && ctx.round === 2 && ctx.phase === 'main1' && tappedNext == null) tappedNext = !!TT.games[0].bf.find(o => o.def.name === 'Test Champion').tapped; return null; },
        ask(p, A) {
          if (p.kind === 'attackers' && !A.att) { A.att = 1; return { attacks: [{ card: p.attackers[0].key, target: 'player:1' }] }; }
          if (p.kind === 'attackers') return { attacks: [] };
          if (p.kind === 'yesno' && p.what === 'exert') { asked = p; return { yes: exert }; }
          return null; } }, { maxTurns: 2 });
    return { asked: asked && asked.text, tappedNext, life: T.games[1].you.life };
  };
  const y = run(true), n = run(false);
  check('exert: the person is asked as the creature attacks; the prompt says what exerting does', !!y.asked && /Exert Test Champion/.test(y.asked) && /\+2\/\+0/.test(y.asked), y.asked);
  check('…exerted: the "when you do" applies (5 damage) and it stays tapped through the next untap step', y.life === 35 && y.tappedNext === true, y);
  check('…not exerted: no bonus (3 damage) and it untaps as normal', !!n.asked && n.life === 37 && n.tappedNext === false, n);
}
{
  // Combat Celebrant (its catalogue IR): exerted as it attacks, "untap all other creatures … an additional combat
  // phase". Two combats, not one per attack: it stays tapped for the second, is not exerted again that turn, and
  // stays tapped through its next untap step. On the AI's seat too (the AI exerts it; it used to take combats
  // until the cap, since every extra combat untapped every creature and nothing was exerted).
  const celebrant = () => made({ name: 'Combat Celebrant', types: ['creature'], sub: ['Human', 'Warrior'], cost: '{2}{R}', pt: [4, 1], keywords: [{ name: 'Exert', param: null }],
    abilities: [{ kind: 'triggered', trigger: { event: 'attack', subject: { or_self: true }, controller_scope: 'you', condition: { text: "If this creature hasn't been exerted this turn" }, once_each_turn: false }, cost: { other: 'exert' },
      effects: [{ op: 'untap', target: { who: 'you', object: { types: ['creature'], controller: 'you', other: true, all: true } }, text: 'untap all other creatures you control' },
        { op: 'extra_combat', n: { kind: 'fixed', value: 1 }, text: 'after this phase, there is an additional combat phase' }],
      text: "If this creature hasn't been exerted this turn, you may exert it as it attacks. When you do, untap all other creatures you control and after this phase, there is an additional combat phase." }] });
  const run = aiSeat => {
    const seat = aiSeat ? 1 : 0, mine = deckOf([celebrant(), CARDS.bear, CARDS.brute], 'Mountain'), theirs = deckOf([], 'Island');
    const { A, T } = scenario(aiSeat ? theirs : mine, aiSeat ? mine : theirs,
      { [seat]: { battlefield: ['Combat Celebrant', 'Test Bear', 'Test Brute'] }, [1 - seat]: {} },
      { ask(p) { if (p.kind === 'attackers') return { attacks: p.attackers.map(a => ({ card: a.key, target: 'player:1' })) }; if (p.kind === 'yesno' && p.what === 'exert') return { yes: true }; return null; } },
      { maxTurns: 2 });
    // per turn of that seat: how many combats it attacked in, and whether Celebrant was among the attackers of each
    const turns = [];
    let cur = null;
    for (const op of A.ops) {
      if (op.type === 'turn') cur = op.seat === seat ? (turns.push([]), turns[turns.length - 1]) : null;
      if (op.type === 'attack' && cur && op.seat === seat) cur.push(op.attackers.some(a => a.card.name === 'Combat Celebrant'));
    }
    return { turns, opp: T.games[1 - seat].you.life };
  };
  for (const aiSeat of [false, true]) {
    const r = run(aiSeat), who = aiSeat ? 'the AI' : 'the person';
    check(`Combat Celebrant (${who}): two combats on its turn, it attacks in the first only`, JSON.stringify(r.turns[0]) === '[true,false]', r.turns);
    check(`…(${who}) exerted: it does not untap the next turn, so that turn has one combat without it`, JSON.stringify(r.turns[1]) === '[false]', r.turns);
  }
}
{
  // Goad target creature: the person picks (the AI would have picked the biggest).
  const goader = made({ name: 'Test Goader', types: ['creature'], cost: '{1}{R}', pt: [2, 2], abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'grant_keyword', keyword: 'Goad', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 } }], text: 'When this creature enters, goad target creature.' }] });
  let ask = null;
  const { T } = scenario(deckOf([goader], 'Mountain'), deckOf(['ogre', 'bear'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain'], hand: ['Test Goader'] }, 1: { battlefield: ['Test Ogre', 'Test Bear'] } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; return { type: 'cast', card: { name: 'Test Goader' } }; } return null; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'goad') { ask = p; return { choose: [p.options.find(o => o.name === 'Test Bear').key] }; } return null; } }, { maxTurns: 1 });
  const bf1 = T.games[1].bf, bear = bf1.find(o => o.def.name === 'Test Bear'), ogre = bf1.find(o => o.def.name === 'Test Ogre');
  check('goad: the person chooses which creature is goaded (offered both, and any other creature: "target creature" may be their own; the AI default was the Ogre)', !!ask && ['Test Ogre', 'Test Bear'].every(n => ask.options.some(o => o.name === n)) && (ask.default.choose || [])[0] === ask.options.find(o => o.name === 'Test Ogre').key, ask && { o: ask.options.map(o => o.name), d: ask.default });
  check('…the chosen creature is goaded, the other is not', !!bear && !!bear.goad && !!ogre && !ogre.goad, { bear: bear && bear.goad, ogre: ogre && ogre.goad });
}
{
  // "If <condition>, you may pay {G} rather than pay this spell's mana cost" (the Traps): offered only when the condition holds.
  const trap = made({ name: 'Test Trap', types: ['instant'], cost: '{3}{G}{G}', abilities: [{ kind: 'static', effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 5 }, target: { who: 'you' }, text: 'You gain 5 life.' }], text: 'You gain 5 life.' }] });
  trap.ir.faces[0].costs.alternative = [{ name: 'free_condition', cost: '{G}', text: "If it's not your turn, you may pay {G} rather than pay this spell's mana cost.", condition: { text: "If it's not your turn" } }];
  let mine = null, theirs = null;
  const { T } = scenario(deckOf([trap], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Forest'], hand: ['Test Trap'] }, 1: {} },
    { turn(ctx) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !mine) mine = ctx.legal.filter(x => x.card.name === 'Test Trap'); return null; },
      ask(p) { if (p.kind === 'priority' && p.active === 1 && !theirs) { theirs = (p.legal || []).filter(x => x.card.name === 'Test Trap'); const a = theirs.find(x => x.mode === 'alt'); return a ? { type: 'cast', id: a.id } : null; } return null; } }, { maxTurns: 2 });
  check('a conditional alternative cost is not offered while its condition is false (on your own turn)', Array.isArray(mine) && !mine.some(x => x.mode === 'alt'), mine);
  check('…offered when it holds (an opponent\'s turn), labelled with the condition, and cast for {G}', (theirs || []).some(x => x.mode === 'alt' && /not your turn/.test(x.label)) && at(T, 0, 'Test Trap') === 'graveyard' && T.games[0].you.life === 45, { theirs, life: T.games[0].you.life });
}
{
  // Venture: the person chooses the dungeon, then the room at each fork.
  const delver = made({ name: 'Test Delver', types: ['creature'], cost: '{1}', pt: [1, 1], qty: 2, abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'put_counter', n: { kind: 'fixed', value: 1 }, counter_kind: 'dungeon', target: { who: 'you' }, text: 'venture into the dungeon' }], text: 'When this creature enters, venture into the dungeon.' }] });
  const asks = [];
  const { T } = scenario(deckOf([delver], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain'], hand: ['Test Delver', 'Test Delver'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && (A.r || 0) < 2) { A.r = (A.r || 0) + 1; return { type: 'cast', card: { name: 'Test Delver' } }; } return null; },
      ask(p) {
        if (p.kind === 'modes' && p.what === 'dungeon') { asks.push(p); return { modes: [p.options.findIndex(o => /^Lost Mine/.test(o.text))] }; }
        if (p.kind === 'modes' && p.what === 'room') { asks.push(p); return { modes: [p.options.findIndex(o => /^Goblin Lair/.test(o.text))] }; }
        return null; } }, { maxTurns: 1 });
  const g = T.games[0];
  check('venture: the person is asked which dungeon to enter (three choices)', !!asks[0] && asks[0].what === 'dungeon' && asks[0].options.length === 3, asks.map(a => a.what));
  check('…and which room at a fork; the chosen room\'s ability resolves (Goblin Lair: a Goblin token)', !!asks[1] && asks[1].what === 'room' && asks[1].options.length === 2 && !!g.dungeon && g.dungeon.name === 'Lost Mine of Phandelver' && g.dungeon.room === 1 && g.bf.some(o => o.isToken && /Goblin/.test(o.def.name)), { d: g.dungeon, toks: g.bf.filter(o => o.isToken).map(o => o.def.name) });
}
{
  // A cost paid instead of the mana cost (the Flares, Force of Will): offered only when it can be paid, and paid.
  const gain = n => [{ kind: 'static', effects: [{ op: 'gain_life', n: { kind: 'fixed', value: n }, target: { who: 'you' }, text: `You gain ${n} life.` }], text: `You gain ${n} life.` }];
  const flare = made({ name: 'Test Flare', types: ['sorcery'], cost: '{1}{U}{U}', colors: ['U'], abilities: gain(3) });
  flare.ir.faces[0].costs.alternative = [{ cost: null, name: 'free_condition', text: "sacrifice a nontoken blue creature rather than pay this spell's mana cost", condition: { text: "You may sacrifice a nontoken blue creature rather than pay this spell's mana cost." } }];
  const drake = made({ name: 'Test Drake', types: ['creature'], cost: '{1}{U}', colors: ['U'], pt: [2, 2] });
  const runFlare = bf => {
    let legal = null;
    const { T } = scenario(deckOf([flare, drake, 'brute'], 'Island'), deckOf([], 'Island'),
      { 0: { battlefield: bf, hand: ['Test Flare'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; legal = ctx.legal.filter(x => x.card.name === 'Test Flare'); const s = legal.find(x => x.mode === 'subst'); return s ? { type: 'cast', id: s.id } : null; } return null; } }, { maxTurns: 1 });
    return { legal, T };
  };
  const no = runFlare(['Island', 'Island', 'Test Brute']);
  check('Flare-style "sacrifice a nontoken blue creature rather than pay": not offered (nor as a free cast) without such a creature', Array.isArray(no.legal) && !no.legal.some(x => x.mode === 'subst' || x.mode === 'free'), no.legal);
  const yes = runFlare(['Island', 'Test Drake', 'Test Brute']);
  check('…offered with one, labelled with the cost; cast, the blue creature is sacrificed (the red one stays), no mana spent',
    (yes.legal || []).some(x => x.mode === 'subst' && /sacrifice a nontoken blue creature instead/.test(x.label)) && at(yes.T, 0, 'Test Drake') === 'graveyard' && at(yes.T, 0, 'Test Brute') === 'battlefield' && yes.T.games[0].you.life === 43 && !yes.T.games[0].bf.some(o => o.def.name === 'Island' && o.tapped),
    { legal: yes.legal, drake: at(yes.T, 0, 'Test Drake'), life: yes.T.games[0].you.life });
}
{
  // A spell whose effect needs a target is not offered (to the person) or cast (by an AI seat) with none there: Pitfall Trap with no attacker.
  const pit = made({ name: 'Test Pitfall', types: ['instant'], cost: '{2}{W}', colors: ['W'], abilities: [{ kind: 'static', effects: [{ op: 'destroy', target: { who: 'any', n_targets: 1, object: { types: ['creature'], text: 'attacking, without flying' } } }], text: 'Destroy target attacking creature without flying.' }] });
  let mine = null, aiCan = null, TT = null;
  scenario(deckOf([pit, 'brute'], 'Plains'), deckOf([pit, 'brute'], 'Plains'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Test Brute'], hand: ['Test Pitfall'] }, 1: { battlefield: ['Plains', 'Plains', 'Plains'], hand: ['Test Pitfall'] }, after: t => { TT = t; } },
    { turn(ctx) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !mine) { mine = ctx.legal.filter(x => x.card.name === 'Test Pitfall'); const g1 = TT.games[1]; aiCan = g1.castable(g1.you.hand.find(o => o.def.name === 'Test Pitfall'), 'hand'); } return null; } }, { maxTurns: 1 });
  check('Pitfall Trap-style "destroy target attacking creature" with no attacker: not offered to the person, and not castable for an AI seat', Array.isArray(mine) && mine.length === 0 && !aiCan, { mine, aiCan: !!aiCan });
}
{
  // "Sacrifice a creature or discard a card" (Bone Shards): the person picks which one; only that one is paid.
  const shards = made({ name: 'Test Shards', types: ['sorcery'], cost: '{U}', colors: ['U'], abilities: [{ kind: 'static', effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'You gain 1 life.' }] });
  shards.ir.faces[0].costs.additional = [{ kind: 'sacrifice', n: null, what: { types: ['creature'], controller: 'you' }, text: 'sacrifice a creature or discard a card' }, { kind: 'discard', n: 1, text: 'sacrifice a creature or discard a card' }];
  let ask = null;
  const { T } = scenario(deckOf([shards, 'brute', 'bear'], 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: ['Island', 'Test Brute'], hand: ['Test Shards', 'Test Bear'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.r) { A.r = 1; return { type: 'cast', card: { name: 'Test Shards' } }; } return null; },
      ask(p) { if (p.kind === 'modes' && p.what === 'additional_cost') { ask = p; return { modes: [p.options.findIndex(o => /^Discard/.test(o.text))] }; } return null; } }, { maxTurns: 1 });
  check('Bone Shards-style "sacrifice a creature or discard a card": the person is asked which; discarding keeps the creature', !!ask && ask.options.length === 2 && at(T, 0, 'Test Bear') === 'graveyard' && at(T, 0, 'Test Brute') === 'battlefield' && at(T, 0, 'Test Shards') === 'graveyard', { ask: ask && ask.options.map(o => o.text), bear: at(T, 0, 'Test Bear'), brute: at(T, 0, 'Test Brute') });
}
// AI seats at a live table emerge, warp, exert and choose dungeon rooms when their pilot says so; each has an ablation key.
{
  const fiendAI = () => { const f = made({ name: 'Test Deep Fiend', types: ['creature'], cost: '{5}{U}{U}', colors: ['U'], pt: [5, 6], text: 'Emerge {5}{U}{U}' }); f.ir.faces[0].costs.alternative = [{ name: 'emerge', cost: '{5}{U}{U}', text: 'Emerge {5}{U}{U}', zone_cast_from: 'hand' }]; return f; };
  const runE = skill => scenario(deckOf([], 'Island'), deckOf([fiendAI(), 'brute'], 'Island'),
    { 0: {}, 1: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Test Brute'], hand: ['Test Deep Fiend'] } }, {}, { maxTurns: 1, skill });
  const e1 = runE(undefined), e0 = runE('expert-emerge');
  check('an AI seat emerges when the reduced cost brings the spell down now: the Brute is sacrificed, the Fiend enters, and the table is told', at(e1.T, 1, 'Test Deep Fiend') === 'battlefield' && at(e1.T, 1, 'Test Brute') === 'graveyard' && e1.A.ops.some(op => /emerge: sacrifice Test Brute/.test(op.text || '')), { fiend: at(e1.T, 1, 'Test Deep Fiend'), brute: at(e1.T, 1, 'Test Brute') });
  check('…ablation "expert-emerge": it does not', at(e0.T, 1, 'Test Deep Fiend') === 'hand' && at(e0.T, 1, 'Test Brute') === 'battlefield');

  const warperAI = () => { const w = made({ name: 'Test Warp Scout', types: ['creature'], cost: '{3}{R}', colors: ['R'], pt: [2, 2], text: 'Warp {R}\nWhen this creature enters, you gain 3 life.',
    abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 3 }, target: { who: 'you' } }], text: 'When this creature enters, you gain 3 life.' }] });
    w.ir.faces[0].costs.alternative = [{ name: 'other', cost: '{R}', text: 'Warp {R}', zone_cast_from: 'hand' }]; return w; };
  const runW = skill => scenario(deckOf([], 'Island'), deckOf([warperAI()], 'Mountain'),
    { 0: {}, 1: { battlefield: ['Mountain'], hand: ['Test Warp Scout'] } }, {}, { maxTurns: 1, skill });
  const w1 = runW(undefined), w0 = runW('expert-warp');
  const scout = w1.T.games[1].you.exile.find(o => o.def.name === 'Test Warp Scout');
  check('an AI seat warps a creature with an enters ability a turn early: cast for {R}, its life gain, exiled at the end step, castable from exile later', !!scout && w1.T.games[1].you.life === 43 && !!scout.warpedAt && scout.warpedAt === w1.T.games[1].turnMark() && !w1.T.games[1].exilePlayable(scout) && w1.A.ops.some(op => /warp/.test(op.text || '') && /Test Warp Scout/.test(op.text || '')), { zone: at(w1.T, 1, 'Test Warp Scout'), life: w1.T.games[1].you.life });
  check('…ablation "expert-warp": it waits', at(w0.T, 1, 'Test Warp Scout') === 'hand');

  const champAI = () => made({ name: 'Test Exert Champ', types: ['creature'], cost: '{2}{R}', pt: [3, 3], keywords: [{ name: 'Exert', param: null }], abilities: [{ kind: 'triggered', trigger: { event: 'attack', subject: { or_self: true }, controller_scope: 'you', condition: { text: 'You may exert this creature as it attacks' } },
    effects: [{ op: 'pump', pump: { p: 2, t: 0 }, duration: 'eot' }], text: 'You may exert this creature as it attacks. When you do, it gets +2/+0 until end of turn.' }] });
  const runX = skill => scenario(deckOf([], 'Island'), deckOf([champAI()], 'Mountain'),
    { 0: { life: 5 }, 1: { battlefield: ['Test Exert Champ'] } }, { ask(p) { return p.kind === 'blocks' ? { blocks: [] } : null; } }, { maxTurns: 1, skill });
  const x1 = runX(undefined), x0 = runX('expert-exert');
  check('an AI seat exerts when the bonus makes the attack lethal: the table is told, and the person (5 life) takes 5', x1.A.ops.some(op => /Test Exert Champ is exerted/.test(op.text || '')) && x1.T.games[0].you.life <= 0, { life: x1.T.games[0].you.life, said: x1.A.ops.filter(op => /exert/i.test(op.text || '')).map(op => op.text) });
  check('…ablation "expert-exert": not exerted, no bonus (3 damage)', !x0.A.ops.some(op => /is exerted/.test(op.text || '')) && x0.T.games[0].you.life === 2, x0.T.games[0].you.life);

  const delverAI = () => made({ name: 'Test Delver AI', types: ['creature'], cost: '{1}', pt: [1, 1], abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'venture', target: { who: 'you' } }], text: 'When this creature enters, venture into the dungeon.' }] });
  const v1 = scenario(deckOf([], 'Island'), deckOf([delverAI()], 'Mountain'), { 0: {}, 1: { battlefield: ['Mountain'], hand: ['Test Delver AI'] } }, {}, { maxTurns: 1 });
  const vg = v1.T.games[1];
  check('an AI seat ventures with its own pick of dungeon (a live dungeon, room by room), and the table is told', !!vg.dungeon && vg.dungeon.live === true && v1.A.ops.some(op => /ventures into /.test(op.text || '')), { d: vg.dungeon, said: v1.A.ops.filter(op => /venture/.test(op.text || '')).map(op => op.text) });
  const g0 = v1.T.games[1], maps = require('../engine2/live/dungeons').MAPS;
  check('…its room pick at a fork is the room worth most (Mad Mage-style choice: a draw over nothing), and "expert-venture" takes the first', g0.pilot.chooseRoom(g0, [{ effects: [] }, { effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }] }]) === 1 && require('../engine2/sim').makePilot({ skill: 'expert-venture' }).chooseRoom(g0, [{ effects: [] }, { effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }] }]) === 0 && !!maps['Lost Mine of Phandelver']);
}
{
  // Utopia Sprawl at a live table: cast onto the Forest the person picks, the colour asked once and shown on the card;
  // each time that Forest is tapped for mana the extra mana lands in the pool at once; it falls off with the Forest.
  const seen = { hostAsk: null, colourAsks: 0, pool: [], pool2: [], frozen: null };
  let TT = null, host = null;
  const { A } = scenario(deckOf(['Utopia Sprawl'], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Forest', 'Forest', 'Forest'], hand: ['Utopia Sprawl'] }, 1: {}, after: t => { TT = t; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        const g = TT.games[0], us = g.bf.find(o => o.def.name === 'Utopia Sprawl');
        if (!A.r) { A.r = 1; return { type: 'cast', card: { name: 'Utopia Sprawl' } }; }
        if (A.r === 1 && us && us.attachedTo) { A.r = 2; host = us.attachedTo; g.you.pool = []; return { type: 'tap_mana', card: { key: '0:' + host.id } }; }
        if (A.r === 2) { A.r = 3; seen.pool = g.you.pool.slice(); host.tapped = false; g.you.pool = []; g.dirty(); return { type: 'tap_mana', card: { key: '0:' + host.id } }; }
        if (A.r === 3) { A.r = 4; seen.pool2 = g.you.pool.slice(); g.you.pool = []; g.move(host, 'graveyard'); g.sba(); return null; }
        return null; },
      ask(p) {
        if (p.kind === 'choose' && p.what === 'aura_host') { seen.hostAsk = p; return { choose: [p.options[1].key] }; }
        if (p.kind === 'modes' && /Utopia Sprawl: choose a colou?r/.test(p.text || '')) { seen.colourAsks++; return { modes: [p.options.findIndex(o => o.text === 'blue')] }; }
        return null; } }, { maxTurns: 1 });
  const g = TT.games[0], us = g.you.graveyard.concat(g.bf).find(o => o.def.name === 'Utopia Sprawl');
  check('Utopia Sprawl: the person picks which Forest (all three offered) and the colour, asked once', !!seen.hostAsk && seen.hostAsk.options.length === 3 && seen.colourAsks === 1 && us.chosenColor === 'U', { host: seen.hostAsk && seen.hostAsk.options.length, asks: seen.colourAsks, c: us && us.chosenColor });
  check('…the table is told: attached to the Forest, and the chosen colour shown on the card', A.ops.some(op => op.type === 'attach' && op.card.name === 'Utopia Sprawl' && op.to && op.to.name === 'Forest') && A.ops.some(op => op.type === 'status' && op.card.name === 'Utopia Sprawl' && op.status.includes('chosen blue')), A.ops.filter(op => op.type === 'attach' || op.type === 'status').map(op => op.text));
  check('…tapping that Forest for mana: {G} and one blue straight into the pool; untapped and tapped again: both again', seen.pool.join() === 'G,U' && seen.pool2.join() === 'G,U', seen);
  check('…the Forest leaves the battlefield: the Aura goes to the graveyard', us.zone === 'graveyard', us.zone);
}
{
  // Mana Flare-style rules on an opponent's permanent reach the person's lands; Vorinclex's other half keeps them tapped.
  const flareAll = made({ name: 'Test Heartbeat', types: ['enchantment'], cost: '{2}{G}{G}', colors: ['G'], abilities: [{ kind: 'triggered', trigger: { event: 'tapped_for_mana', subject: { types: ['land'], controller: 'any' }, controller_scope: 'any' }, effects: [{ op: 'add_mana', n: { kind: 'fixed', value: 1 }, target: { who: 'any' }, text: 'that player adds one mana of any type that land produced.' }], text: 'Whenever a player taps a land for mana, that player adds one mana of any type that land produced.' }] });
  const vor = made({ name: 'Test Vorinclex', types: ['creature'], cost: '{6}{G}{G}', colors: ['G'], pt: [7, 6], abilities: [
    { kind: 'triggered', trigger: { event: 'tapped_for_mana', subject: { types: ['land'] }, controller_scope: 'you' }, effects: [{ op: 'add_mana', n: { kind: 'fixed', value: 1 }, mana: 'any type that land produced' }], text: 'Whenever you tap a land for mana, add one mana of any type that land produced.' },
    { kind: 'triggered', trigger: { event: 'tapped_for_mana', subject: { types: ['land'], controller: 'opp' }, controller_scope: 'opponent' }, effects: [{ op: 'restriction', restriction_kind: 'cant_untap', target: { who: 'controller', object: { types: ['land'], text: 'that land' } }, text: "that land doesn't untap during its controller's next untap step" }], text: "Whenever an opponent taps a land for mana, that land doesn't untap during its controller's next untap step." }] });
  let TT = null, pool = null, avail = null;
  scenario(deckOf([], 'Forest'), deckOf([flareAll, vor], 'Island'),
    { 0: { battlefield: ['Forest'] }, 1: { battlefield: ['Island', 'Test Heartbeat', 'Test Vorinclex'] }, after: t => { TT = t; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        const g = TT.games[0];
        if (!A.r) { A.r = 1; avail = g.available(); g.you.pool = []; return { type: 'tap_mana', card: { name: 'Forest' } }; }
        if (A.r === 1) { A.r = 2; pool = g.you.pool.slice(); }
        return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0], g1 = TT.games[1], fo = g0.bf.find(o => o.def.name === 'Forest'), isl = g1.bf.find(o => o.def.name === 'Island');
  check("an opponent's Heartbeat of Spring: the person's Forest makes {G}{G}, and the can-I-afford count agrees (2)", (pool || []).join() === 'G,G' && avail === 2, { pool, avail });
  check("…an opponent's Vorinclex: that Forest doesn't untap in its controller's next untap step; Vorinclex's own Island makes three (Heartbeat and Vorinclex)", fo.frozen === true && (g1.sources().find(x => x.obj === isl) || { units: [] }).units.length === 3, { frozen: fo.frozen, isl: (g1.sources().find(x => x.obj === isl) || {}).units });
}
{
  // Force of Will: pay 1 life and exile a blue card from hand; the person picks which card.
  const will = made({ name: 'Test Will', types: ['instant'], cost: '{3}{U}{U}', colors: ['U'], abilities: [{ kind: 'static', effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 2 }, target: { who: 'you' }, text: 'You gain 2 life.' }], text: 'You gain 2 life.' }] });
  will.ir.faces[0].costs.alternative = [{ cost: null, name: 'other', text: "You may pay 1 life and exile a blue card from your hand rather than pay this spell's mana cost.", condition: null }];
  const blueA = made({ name: 'Test Blue A', types: ['sorcery'], cost: '{U}', colors: ['U'] }), blueB = made({ name: 'Test Blue B', types: ['sorcery'], cost: '{2}{U}', colors: ['U'] });
  let ask = null, legal = null;
  const { T } = scenario(deckOf([will, blueA, blueB], 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: [], hand: ['Test Will', 'Test Blue A', 'Test Blue B'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; legal = ctx.legal.filter(x => x.card.name === 'Test Will'); const s = legal.find(x => x.mode === 'subst'); return s ? { type: 'cast', id: s.id } : null; } return null; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'alternative_cost') { ask = p; return { choose: [p.options.find(o => o.name === 'Test Blue B').key] }; } return null; } }, { maxTurns: 1 });
  check('Force of Will-style: offered with no lands; the person picks the blue card to exile (privately)', !!ask && ask.what === 'exile' && ask.private === true && ask.options.length === 2 && (legal || []).some(x => x.mode === 'subst'), ask && { what: ask.what, o: ask.options.map(o => o.name) });
  check('…the picked card is exiled, the other stays, and 1 life is paid (40 - 1 + 2)', at(T, 0, 'Test Blue B') === 'exile' && at(T, 0, 'Test Blue A') === 'hand' && T.games[0].you.life === 41, { b: at(T, 0, 'Test Blue B'), a: at(T, 0, 'Test Blue A'), life: T.games[0].you.life });
}
{
  // T29: "If you control a Forest, rather than pay this spell's mana cost, you may have an opponent gain 3 life." (Invigorate's
  // structured form): offered with a Forest and no mana; the opponent gains the life, the person's creature gets +4/+4
  const inv = made({ name: 'Test Invigorate', types: ['instant'], cost: '{2}{G}', colors: ['G'], abilities: [{ kind: 'static', effects: [{ op: 'pump', pump: { p: 4, t: 4 }, target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, duration: 'eot' }], text: 'Target creature gets +4/+4 until end of turn.' }] });
  inv.ir.faces[0].costs.alternative = [{ name: 'substitute_cost', condition: { text: 'If you control a Forest' }, pay: [{ kind: 'other', n: 3, text: 'have an opponent gain 3 life' }], text: "If you control a Forest, rather than pay this spell's mana cost, you may have an opponent gain 3 life." }];
  const runInv = land => {
    let legal = null;
    const { T } = scenario(deckOf([inv, 'brute'], land), deckOf([], 'Island'),
      { 0: { battlefield: [land, 'Test Brute'], hand: ['Test Invigorate'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; legal = ctx.legal.filter(x => x.card.name === 'Test Invigorate'); const s = legal.find(x => x.mode === 'subst'); return s ? { type: 'cast', id: s.id } : null; } return null; } }, { maxTurns: 1 });
    return { legal, T };
  };
  const no = runInv('Island');
  check('Invigorate-style "have an opponent gain 3 life": not offered without a Forest', Array.isArray(no.legal) && !no.legal.some(x => x.mode === 'subst'), no.legal);
  const yes = runInv('Forest');
  check('…offered with a Forest; cast, the opponent gains 3 life and the caster none', (yes.legal || []).some(x => x.mode === 'subst') && yes.T.games[1].you.life === 43 && yes.T.games[0].you.life === 40, { legal: yes.legal, life: yes.T.games.map(g => g.you.life) });
}
{
  // A substitute cost the engine does not read ("discard an Island card and another card") is never offered, never free.
  const foil = made({ name: 'Test Foil', types: ['instant'], cost: '{2}{U}{U}', colors: ['U'], abilities: [{ kind: 'static', effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'You gain 1 life.' }] });
  foil.ir.faces[0].costs.alternative = [{ cost: null, name: 'free_condition', text: "You may discard an Island card and another card rather than pay this spell's mana cost.", condition: null }];
  let legal = null;
  scenario(deckOf([foil], 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: [], hand: ['Test Foil', 'Island', 'Island'] }, 1: {} },
    { turn(ctx) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !legal) legal = ctx.legal.filter(x => x.card.name === 'Test Foil'); return null; } }, { maxTurns: 1 });
  check('an alternative cost that is not read is not offered at all (no free cast on a guess)', Array.isArray(legal) && legal.length === 0, legal);
}
{
  // The same, in the structured form (IR p15: substitute_cost with pay[]), which is read in preference to the text.
  const gain = n => [{ kind: 'static', effects: [{ op: 'gain_life', n: { kind: 'fixed', value: n }, target: { who: 'you' }, text: `You gain ${n} life.` }], text: `You gain ${n} life.` }];
  const flare = made({ name: 'Test Flare P15', types: ['sorcery'], cost: '{1}{U}{U}', colors: ['U'], abilities: gain(3) });
  flare.ir.faces[0].costs.alternative = [{ name: 'substitute_cost', pay: [{ kind: 'sacrifice', n: 1, what: { types: ['creature'], colors: ['U'], token: false, controller: 'you' } }], text: "You may sacrifice a nontoken blue creature rather than pay this spell's mana cost." }];
  const will = made({ name: 'Test Will P15', types: ['instant'], cost: '{3}{U}{U}', colors: ['U'], abilities: gain(2) });
  will.ir.faces[0].costs.alternative = [{ name: 'substitute_cost', pay: [{ kind: 'pay_life', n: 1 }, { kind: 'exile_from_hand', n: 1, what: { colors: ['U'], other: true, zone: 'hand', controller: 'you' } }], text: "You may pay 1 life and exile a blue card from your hand rather than pay this spell's mana cost." }];
  const odd = made({ name: 'Test Odd P15', types: ['instant'], cost: '{2}{G}', colors: ['G'], abilities: gain(1) });
  odd.ir.faces[0].costs.alternative = [{ name: 'substitute_cost', pay: [{ kind: 'other', n: 3, text: 'have an opponent gain 3 life' }], text: "rather than pay this spell's mana cost, you may have an opponent gain 3 life" }];
  const bare = made({ name: 'Test Bare P15', types: ['instant'], cost: '{2}{U}', colors: ['U'], abilities: gain(1) });
  bare.ir.faces[0].costs.alternative = [{ name: 'substitute_cost', pay: [], cost: null, text: "You may cast this spell for nothing." }];
  const drake = made({ name: 'Test Drake P15', types: ['creature'], cost: '{1}{U}', colors: ['U'], pt: [2, 2] });
  const blue = made({ name: 'Test Blue P15', types: ['sorcery'], cost: '{U}', colors: ['U'] });
  const run = (bf, hand) => {
    let legal = null;
    const { T } = scenario(deckOf([flare, will, odd, bare, drake, blue, 'brute'], 'Island'), deckOf([], 'Island'),
      { 0: { battlefield: bf, hand }, 1: {} },
      { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; legal = ctx.legal.filter(x => /P15/.test(x.card.name)); const s = legal.find(x => x.mode === 'subst' && /Flare/.test(x.card.name)) || legal.find(x => x.mode === 'subst'); return s ? { type: 'cast', id: s.id } : null; } return null; } }, { maxTurns: 1 });
    return { legal, T };
  };
  const a = run(['Test Brute'], ['Test Flare P15', 'Test Odd P15', 'Test Bare P15']);
  check('p15 form: a Flare is not offered without a nontoken blue creature; an unread payment ("have an opponent gain 3 life") and an empty pay[] with no cost or condition are never offered',
    Array.isArray(a.legal) && a.legal.length === 0, a.legal);
  const b = run(['Test Drake P15', 'Test Brute'], ['Test Flare P15']);
  check('p15 form: with a nontoken blue creature the Flare is offered, and casting it sacrifices that creature', (b.legal || []).some(x => x.mode === 'subst') && at(b.T, 0, 'Test Drake P15') === 'graveyard' && b.T.games[0].you.life === 43, { legal: b.legal, life: b.T.games[0].you.life });
  const c = run([], ['Test Will P15', 'Test Blue P15']);
  check('p15 form: Force of Will exiles the blue card (the only one: not asked) and pays 1 life', (c.legal || []).some(x => x.mode === 'subst' && /exile a blue card/.test(x.label)) && at(c.T, 0, 'Test Blue P15') === 'exile' && c.T.games[0].you.life === 41, { legal: c.legal, life: c.T.games[0].you.life });
}
{
  // The vocab v7 form ({ op: 'venture' }) asks the same.
  const v7 = made({ name: 'Test Delver V7', types: ['creature'], cost: '{1}', pt: [1, 1], abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'venture', target: { who: 'you' } }], text: 'When this creature enters, venture into the dungeon.' }] });
  let asked = null;
  const { T } = scenario(deckOf([v7], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain'], hand: ['Test Delver V7'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !A.r) { A.r = 1; return { type: 'cast', card: { name: 'Test Delver V7' } }; } return null; },
      ask(p) { if (p.kind === 'modes' && p.what === 'dungeon') { asked = p; return { modes: [p.options.findIndex(o => /^Tomb of Annihilation/.test(o.text))] }; } return null; } }, { maxTurns: 1 });
  check('venture as a vocab v7 op: the dungeon is asked and entered', !!asked && !!T.games[0].dungeon && T.games[0].dungeon.name === 'Tomb of Annihilation', T.games[0].dungeon);
}
{
  // A spell aimed at a spell (Misdirection) is not offered with nothing on the stack, whatever its cost.
  const mis = made({ name: 'Test Misdirect', types: ['instant'], cost: '{3}{U}{U}', colors: ['U'], abilities: [{ kind: 'static', effects: [{ op: 'other', text: 'Change the target of target spell with a single target.' }], text: 'Change the target of target spell with a single target.' }] });
  mis.ir.faces[0].costs.alternative = [{ name: 'substitute_cost', pay: [{ kind: 'exile_from_hand', n: 1, what: { colors: ['U'], other: true, zone: 'hand', controller: 'you' } }], text: "You may exile a blue card from your hand rather than pay this spell's mana cost." }];
  const blue = made({ name: 'Test Blue M', types: ['sorcery'], cost: '{U}', colors: ['U'] });
  let legal = null;
  const { T } = scenario(deckOf([mis, blue], 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island'], hand: ['Test Misdirect', 'Test Blue M'] }, 1: {} },
    { turn(ctx) { if (ctx.kind === 'turn' && ctx.phase === 'main1' && ctx.round === 1 && !legal) legal = ctx.legal.filter(x => x.card.name === 'Test Misdirect'); return null; } }, { maxTurns: 1 });
  check('"target spell" with an empty stack: not offered either way (no card exiled for nothing)', Array.isArray(legal) && legal.length === 0 && at(T, 0, 'Test Blue M') === 'hand', legal);
}
{
  // The person's own loop: asked before it is shortcut; "one at a time" keeps the game going.
  const H = require('../engine2/live/human');
  const D0 = { yesno: s => { D0.asked = s; return false; } };
  const P = H.makeHumanPilot(D0);
  check('their own infinite loop: the person is asked (shortcut it, or keep resolving one at a time) — no silent end', P.confirmLoop({}, ['Test Bond', 'Test Blood']) === false && /Infinite loop: your Test Bond and Test Blood/.test(D0.asked.text) && D0.asked.dflt === true, D0.asked);
  P.chooseMay({}, { src: { def: { name: 'Angel of Sanctions' } } }, 'you may exile target nonland permanent an opponent controls until this creature leaves the battlefield.');
  check('a "you may" question ends in one question mark, not ".?" (seen in a browser game)', D0.asked.text === 'Angel of Sanctions: you may exile target nonland permanent an opponent controls until this creature leaves the battlefield?', D0.asked.text);
  const { Stream } = require('../engine2/live/stream');
  const S = new Stream({ games: [{ name: 'Krenko, Mob Boss' }, { name: 'Sythis' }] }, { emit() {} }, { human: 1 });
  const said = S.finishSay({ seat: 0, raw: 'loop: Sanguine Bond and Exquisite Blood trigger each other with no end — repeated until each opponent is out' }, new Set());
  check('an AI\'s infinite loop is said plainly and loudly before the game ends', /^Krenko: infinite loop — Sanguine Bond and Exquisite Blood trigger each other with no end\. The loop is repeated until every opponent is out of the game\.$/.test(said.text) && said.weight === 5, said);
}

// 3z. cards a Playtest vs AI deck check blocked, now working at the person's seat (real rows from
// scripts/fixtures/playtest-cards.json; the AI side of each is in scripts/sim-playtest-cards-test.js).
for (const c of require('./fixtures/playtest-cards.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
// Bestow, disturb, prototype at the person's seat: each way to cast the card is offered with its cost; the person's
// cast puts the right form on the table (scripts/sim-playtest-forms-test.js is the kernel side).
{
  let TT = null, legal = null, hostAsk = null;
  scenario(deckOf(['Boon Satyr', 'Hill Giant', 'Grizzly Bears'], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Hill Giant', 'Grizzly Bears'], hand: ['Boon Satyr'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; for (const o of T.games[0].bf) o.sick = false; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; legal = ctx.legal.filter(a => a.card.name === 'Boon Satyr'); return { type: 'cast', card: { name: 'Boon Satyr' }, mode: 'bestow' }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'aura_host') { hostAsk = p; return { choose: [p.options.find(o => o.name === 'Grizzly Bears').key] }; } return null; } }, { maxTurns: 1 });
  const g = TT.games[0], bs = g.bf.concat(g.you.graveyard).find(o => o.def.name === 'Boon Satyr'), gb = g.bf.find(o => o.def.name === 'Grizzly Bears');
  const ways = (legal || []).map(a => a.mode + ' ' + a.cost);
  check('Boon Satyr: offered as a creature ({1}{G}{G}) and for bestow ({3}{G}{G})', ways.some(w => /^hand \{1\}\{G\}\{G\}$/.test(w)) && ways.some(w => /^bestow \{3\}\{G\}\{G\}$/.test(w)) && (legal || []).some(a => /\(bestow: an Aura\)/.test(a.label)), ways);
  check('…bestowed: the person picks the creature among their own (Hill Giant, Grizzly Bears), and it enchants Grizzly Bears', !!hostAsk && hostAsk.options.length === 2 && !!bs && bs.attachedTo === gb && bs.def.bestowed && g.chars(gb).power === 6, { ask: hostAsk && hostAsk.options.map(o => o.name), at: bs && bs.attachedTo && bs.attachedTo.def.name });
}
{
  // Bestowed, then the creature dies: the table shows the Aura, then the creature it becomes.
  let TT = null, A0 = null;
  const r = scenario(deckOf(['Hopeful Eidolon', 'Hill Giant'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Hill Giant'], hand: ['Hopeful Eidolon'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        const g = TT.games[0];
        if (!A.r) { A.r = 1; return { type: 'cast', card: { name: 'Hopeful Eidolon' }, mode: 'bestow' }; }
        if (A.r === 1) { A.r = 2; A0 = A; const hg = g.bf.find(o => o.def.name === 'Hill Giant'); if (hg) { g.move(hg, 'graveyard'); g.sba(); } return null; }
        return null; } }, { maxTurns: 1 });
  const g = TT.games[0], he = g.bf.find(o => o.def.name === 'Hopeful Eidolon');
  const ops = r.A.ops.filter(op => op.card && op.card.name === 'Hopeful Eidolon');
  check('Hopeful Eidolon bestowed: the table marks it bestowed (an Aura), attached to Hill Giant', ops.some(op => op.type === 'status' && (op.status || []).includes('bestowed')) && ops.some(op => op.type === 'attach' && op.to && op.to.name === 'Hill Giant'), ops.map(op => op.type + ':' + (op.status || '') ));
  check('…Hill Giant dies: it stays, a 1/1 creature, no longer bestowed', !!he && g.isCreature(he) && !he.def.bestowed && ops.some(op => op.type === 'status' && !(op.status || []).includes('bestowed')), he && he.zone);
}
{
  // Disturb from the graveyard; prototype from hand.
  let TT = null, legal = null;
  const r = scenario(deckOf(['Lunarch Veteran // Luminous Phantom', 'Steel Seraph'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains'], hand: ['Steel Seraph'], graveyard: ['Lunarch Veteran // Luminous Phantom'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.r) { A.r = 1; legal = ctx.legal.filter(a => /Lunarch|Luminous|Steel Seraph/.test(a.card.name)).map(a => a.mode + ' ' + a.cost + ' ' + a.label); return { type: 'cast', card: { name: 'Lunarch Veteran' }, mode: 'disturb' }; }
        if (A.r === 1) { A.r = 2; return { type: 'cast', card: { name: 'Steel Seraph' }, mode: 'prototype' }; }
        return null; } }, { maxTurns: 1 });
  const g = TT.games[0], lp = g.bf.find(o => o.def.name === 'Luminous Phantom'), ss = g.bf.find(o => o.def.name === 'Steel Seraph');
  check('Lunarch Veteran in the graveyard: offered with disturb for {1}{W}; Steel Seraph from hand: {6} not affordable, prototype {1}{W}{W} offered', (legal || []).some(w => /^disturb \{1\}\{W\} Cast Luminous Phantom/.test(w)) && (legal || []).some(w => /^prototype \{1\}\{W\}\{W\}/.test(w)) && !(legal || []).some(w => /^hand \{6\}/.test(w)), legal);
  check('…cast: Luminous Phantom (a 1/1 flier) and a 3/3 white prototyped Steel Seraph, marked prototyped', !!lp && g.chars(lp).keywords.has('flying') && !!ss && g.chars(ss).power === 3 && ss.def.colors.join('') === 'W' && r.A.ops.some(op => op.type === 'status' && op.card && op.card.name === 'Steel Seraph' && (op.status || []).includes('prototyped')), { lp: !!lp, ss: ss && g.chars(ss) });
}
// (house-pool cards, second batch: the AI side of each is in scripts/sim-playtest-cards-2-test.js)
for (const pay of [true, false]) {
  // "…unless you pay {1}" (Gateway Plaza, the person's): asked whether to pay; yes taps the Plains and keeps it, no sacrifices it.
  let asked = null;
  const { T, A } = scenario(deckOf(['Gateway Plaza'], 'Plains'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Plains'], hand: ['Gateway Plaza'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.p) return null; A.p = 1; return { type: 'play_land', card: { name: 'Gateway Plaza' } }; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'unless') { asked = p; return { yes: pay }; } return null; } }, { maxTurns: 1 });
  check(`"unless you pay {1}" (Gateway Plaza, the person's): asked to pay {1}; ${pay ? 'yes: it stays' : 'no: it is sacrificed'}`, !!asked && /\{1\}/.test(asked.text) && at(T, 0, 'Gateway Plaza') === (pay ? 'battlefield' : 'graveyard'),
    { asked: asked && asked.text, where: at(T, 0, 'Gateway Plaza'), refused: refusals(A) });
}
for (const top of [true, false]) {
  // Hinder (the person's) counters the AI's Hill Giant: "your choice of the top or bottom of its owner's library" — asked.
  let asked = null, countered = null;
  const { T } = scenario(deckOf(['Hinder'], 'Island'), deckOf(['Hill Giant'], 'Mountain'),
    { 0: { battlefield: ['Island', 'Island', 'Island'], hand: ['Hinder'] }, 1: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Hill Giant'] } },
    { ask(p) {
        if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'spell' && p.source === 1 && !countered) { const c = p.legal.find(a => a.counters); if (c) { countered = p.card; return { type: 'cast', id: c.id }; } }
        if (p.kind === 'yesno' && p.what === 'tuck') { asked = p; return { yes: top }; }
        return null; } }, { maxTurns: 2 });
  // (on top it is drawn again next turn: the table's own line says where it went)
  const went = T.games[1].log.map(l => l.text || '').find(t => /Hill Giant goes to the (top|bottom) of its owner's library instead/.test(t));
  check(`Hinder (the person's): asked top or bottom for the countered Hill Giant; ${top ? 'top' : 'bottom'} of its owner's library`, !!countered && !!asked && /Hill Giant/.test(asked.text) && !!went && went.includes(top ? 'the top' : 'the bottom'),
    { countered, asked: asked && asked.text, went, zone: at(T, 1, 'Hill Giant') });
}
{
  // Rushed Rebirth (the person's): "Choose target creature" — asked which; the chosen one (their Llanowar Elves, not the
  // Craw Wurm the AI would pick) carries the "when it dies this turn" trigger.
  let asked = null, TT = null;
  scenario(deckOf(['Rushed Rebirth', 'Craw Wurm', 'Llanowar Elves', 'Forest'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', 'Forest', 'Craw Wurm', 'Llanowar Elves'], hand: ['Rushed Rebirth'] }, 1: {}, after(t) { TT = t; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.r) return null; A.r = 1; return { type: 'cast', card: { name: 'Rushed Rebirth' } }; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'delayed_dies' && !asked) { asked = p; return { choose: [p.options.find(o => o.name === 'Llanowar Elves').key] }; } return null; } }, { maxTurns: 1 });
  const me = TT && TT.games[0], el = me && me.bf.find(o => o.def.name === 'Llanowar Elves'), cw = me && me.bf.find(o => o.def.name === 'Craw Wurm');
  check('Rushed Rebirth (the person\'s): asked which creature; the Llanowar Elves carries the trigger, the Craw Wurm does not', !!asked && asked.options.some(o => o.name === 'Craw Wurm') && !!el && !!(el.whenDies && el.whenDies.length) && !!cw && !(cw.whenDies && cw.whenDies.length),
    { asked: asked && asked.options.map(o => o.name), el: !!(el && el.whenDies), cw: !!(cw && cw.whenDies) });
}
{
  // A delayed trigger on the stack (Ideas Unbound's end-step discard, the person's own): at the end step it is on the
  // stack with its source and the person gets priority; they Stifle it, so they keep the three cards.
  let seen = null, cast = false, TT = null;
  scenario(deckOf(['Ideas Unbound', 'Stifle'], 'Island'), [deckOf([], 'Mountain')],
    { 0: { battlefield: ['Island', 'Island', 'Island'], hand: ['Ideas Unbound', 'Stifle'] }, 1: {}, after(t) { TT = t; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.i) return null; A.i = 1; return { type: 'cast', card: { name: 'Ideas Unbound' } }; },
      ask(p) {
        if (p.kind === 'priority' && p.reason === 'stack' && !cast && (p.stack || []).some(s => s.kind === 'trigger' && s.card && s.card.name === 'Ideas Unbound')) {
          seen = p.stack.map(s => s.kind + ':' + (s.card && s.card.name)); const c = p.legal.find(a => a.card && a.card.name === 'Stifle');
          if (c) { cast = true; return { type: 'cast', id: c.id }; }
        }
        return null; } }, { maxTurns: 1 });
  const me = TT && TT.games[0];
  check('Ideas Unbound (the person\'s): the end-step discard goes on the stack as a trigger, the person may respond; Stifle counters it and the three cards stay', !!seen && cast && !!me && me.you.hand.length >= 3 && me.you.graveyard.some(o => o.def.name === 'Stifle'),
    { seen, cast, hand: me && me.you.hand.length, gy: me && me.you.graveyard.map(o => o.def.name) });
}
for (const colour of ['red', 'green']) {
  // Mana tapped ahead (the person's): a Taiga with no colour named and two Mountains float; Slaying Fire is paid from that
  // pool (the third Mountain stays untapped), and they are asked what the Taiga's mana was spent as — red makes three red
  // mana (adamant: 4 damage), green leaves two (3 damage).
  let asked = null, TT = null, untapped = null;
  scenario(deckOf(['Slaying Fire', 'Taiga'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Taiga', 'Mountain', 'Mountain', 'Mountain'], hand: ['Slaying Fire'] }, 1: {}, after(t) { TT = t; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null;
        if (!A.t) { A.t = 1; return { type: 'tap_mana', cards: [{ name: 'Taiga' }, { name: 'Mountain' }, { name: 'Mountain' }] }; }
        if (!A.c) { A.c = 1; return { type: 'cast', card: { name: 'Slaying Fire' }, targets: ['player:1'] }; }
        if (untapped == null) untapped = TT.games[0].bf.filter(o => o.def.name === 'Mountain' && !o.tapped).length;
        return null; },
      ask(p) { if (p.what === 'spend_colour') { asked = p; return { modes: [p.options.findIndex(o => o.text === colour)] }; } return null; } }, { maxTurns: 1 });
  const lost = TT ? 40 - TT.games[1].you.life : null;      // START_LIFE
  check(`tapped ahead (the person's): Slaying Fire is paid from the floating mana (one Mountain left untapped); asked the Taiga's colour, ${colour}: ${colour === 'red' ? 4 : 3} damage`, !!asked && untapped === 1 && lost === (colour === 'red' ? 4 : 3),
    { asked: asked && asked.text, untapped, lost });
}
{
  // Mana tapped ahead and not spent is gone when the step ends.
  let seen = null, TT = null;
  scenario(deckOf([], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain'] }, 1: {}, after(t) { TT = t; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1) return null;
        if (ctx.phase === 'main1' && !A.t) { A.t = 1; return { type: 'tap_mana', cards: [{ name: 'Mountain' }] }; }
        if (ctx.phase === 'main1' && A.t === 1) { A.t = 2; seen = { main1: TT.games[0].you.pool.slice() }; }
        if (ctx.phase === 'main2' && seen && !seen.main2) seen.main2 = TT.games[0].you.pool.slice();
        return null; } }, { maxTurns: 1 });
  check('tapped ahead and not spent: the {R} floats in the main phase and is gone in the next one', !!seen && JSON.stringify(seen.main1) === '["R"]' && JSON.stringify(seen.main2) === '[]', seen);
}
{
  // Smuggler's Surprise (the person's): spree — asked which modes as it is cast; only "+ {1} — hexproof and indestructible"
  // is chosen, so it costs {G}{1} and their Nyxbloom Ancient (power 5) gains both.
  let asked = null, TT = null, seen = null;
  const { T, A } = scenario(deckOf(["Smuggler's Surprise", 'Craw Wurm'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Craw Wurm'], hand: ["Smuggler's Surprise"] }, 1: {}, after(t) { TT = t; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null;
        if (!A.s) { A.s = 1; return { type: 'cast', card: { name: "Smuggler's Surprise" } }; }
        if (!seen) { const g = TT.games[0], cw = g.bf.find(o => o.def.name === 'Craw Wurm'); seen = { hex: g.hasKw(cw, 'hexproof'), ind: g.hasKw(cw, 'indestructible'), tapped: g.bf.filter(o => o.def.name === 'Forest' && o.tapped).length }; }
        return null; },
      ask(p) { if (p.kind === 'modes' && !asked) { asked = p; return { modes: [2] }; } return null; } }, { maxTurns: 1 });
  check("Smuggler's Surprise (the person's): asked for one or more modes with their costs; only the third: two lands paid, the Craw Wurm has hexproof and indestructible", !!asked && asked.min === 1 && asked.max === 3 && /^\+ \{1\} — Creatures you control with power 4/.test(asked.options[2].text) && at(T, 0, "Smuggler's Surprise") === 'graveyard' && !!seen && seen.hex && seen.ind && seen.tapped === 2,
    { asked: asked && asked.options.map(o => o.text), seen, where: at(T, 0, "Smuggler's Surprise"), refused: refusals(A) });
}
{
  // Zul Ashur, Lich Lord (the person's): {T}, and they pick which Zombie card in their graveyard may be cast this turn
  // (the Vengeful Dead, not the Headless Rider); then they cast it from the graveyard.
  let asked = null, offered = null;
  const { T, A } = scenario(deckOf(['Zul Ashur, Lich Lord', 'Headless Rider', 'Vengeful Dead'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Zul Ashur, Lich Lord'], graveyard: ['Headless Rider', 'Vengeful Dead'] }, 1: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null;
        if (!A.z) { const z = ctx.legal.find(a => a.type === 'activate' && /Zul Ashur/.test(a.label)); if (!z) return null; A.z = 1; return { type: 'activate', id: z.id }; }
        if (!A.c) { offered = ctx.legal.filter(a => a.type === 'cast' && a.card && /Headless Rider|Vengeful Dead/.test(a.card.name)).map(a => a.card.name); const c = ctx.legal.find(a => a.type === 'cast' && a.card && a.card.name === 'Vengeful Dead'); if (!c) return null; A.c = 1; return { type: 'cast', id: c.id }; }
        return null; },
      ask(p) { if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Vengeful Dead') && p.options.some(o => o.name === 'Headless Rider')) { asked = p; return { choose: [p.options.find(o => o.name === 'Vengeful Dead').key] }; } return null; } }, { maxTurns: 1 });
  check('Zul Ashur (the person\'s): asked which Zombie card; only the Vengeful Dead is offered to cast from the graveyard, and it is cast', !!asked && JSON.stringify(offered) === '["Vengeful Dead"]' && at(T, 0, 'Vengeful Dead') === 'battlefield' && at(T, 0, 'Headless Rider') === 'graveyard',
    { asked: asked && asked.options.map(o => o.name), offered, vd: at(T, 0, 'Vengeful Dead'), refused: refusals(A) });
}
{
  // Ram Through (the person's): they aim it at the AI's Hill Giant, then are asked which of their creatures deals the
  // damage — the Grizzly Bears, not the Craw Wurm the AI would pick: 2 damage, the Giant lives.
  let askedMine = null, AA = null, resolvedFirst = null;
  const { T, A } = scenario(deckOf(['Ram Through', 'Craw Wurm', 'Grizzly Bears'], 'Forest'), [deckOf(['Hill Giant'], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Craw Wurm', 'Grizzly Bears'], hand: ['Ram Through'] }, 1: { battlefield: ['Hill Giant'] } },
    { turn(ctx, A) { AA = A; if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.r) return null; A.r = 1; return { type: 'cast', card: { name: 'Ram Through' } }; },
      ask(p) {
        if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Hill Giant')) return { choose: [p.options.find(o => o.name === 'Hill Giant').key] };
        if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Grizzly Bears') && p.options.some(o => o.name === 'Craw Wurm')) { askedMine = p; resolvedFirst = !!AA && AA.ops.some(op => /Ram Through resolves|deals \d+ damage to/.test(op.text || '')); return { choose: [p.options.find(o => o.name === 'Grizzly Bears').key] }; }
        return null; } }, { maxTurns: 1 });
  const said = T.games[0].log.map(l => l.text || String(l)).filter(l => /deals \d+ damage to .*Hill Giant/.test(l));
  check('Ram Through (the person\'s): asked which of their creatures deals the damage (as it is cast, before it resolves); the Grizzly Bears deal 2 to the Hill Giant, which lives', !!askedMine && resolvedFirst === false && said.length === 1 && /Grizzly Bears deals 2 damage/.test(said[0]) && at(T, 1, 'Hill Giant') === 'battlefield',
    { asked: askedMine && askedMine.options.map(o => o.name), said, refused: refusals(A) });
}
{
  // Kindred Judgment: the person names the creature type as it resolves; every creature not of it is destroyed.
  const asks = [];
  const { T, A } = scenario(deckOf(['Kindred Judgment', 'Llanowar Elves', 'Grizzly Bears'], 'Plains'), [deckOf(['Hill Giant', 'Llanowar Elves'], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Llanowar Elves', 'Grizzly Bears'], hand: ['Kindred Judgment'] }, 1: { battlefield: ['Hill Giant', 'Llanowar Elves'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.kj) return null; A.kj = 1; return { type: 'cast', card: { name: 'Kindred Judgment' } }; },
      ask(p) { if (p.kind === 'modes' && /creature type/.test(p.text)) { asks.push(p); return { modes: [p.options.findIndex(o => o.text === 'Elf')] }; } return null; } }, { maxTurns: 1 });
  const where = (i, n) => { const g = T.games[i]; return g.bf.some(o => o.def.name === n) ? 'battlefield' : g.you.graveyard.some(o => o.def.name === n) ? 'graveyard' : 'elsewhere'; };
  check('Kindred Judgment: the person is asked for a creature type as it resolves, the types of their deck first', asks.length === 1 && asks[0].options.some(o => o.text === 'Elf'), { asks: asks.map(p => p.text), refused: refusals(A) });
  check('…Elf named: both Elves stay, the Bears and the Hill Giant are destroyed', where(0, 'Llanowar Elves') === 'battlefield' && where(1, 'Llanowar Elves') === 'battlefield' && where(0, 'Grizzly Bears') === 'graveyard' && where(1, 'Hill Giant') === 'graveyard',
    ['Llanowar Elves', 'Grizzly Bears'].map(n => where(0, n)).concat(['Llanowar Elves', 'Hill Giant'].map(n => where(1, n))));
}
{
  // Curious Colossus: the person picks the target opponent; that player's creatures lose all abilities and are 1/1.
  let asked = null;
  const { T, A } = scenario(deckOf(['Curious Colossus'], 'Plains'), [deckOf(['Hill Giant'], 'Island'), deckOf(['Elvish Archdruid'], 'Island'), deckOf([], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains'], hand: ['Curious Colossus'] }, 1: { battlefield: ['Hill Giant'] }, 2: { battlefield: ['Elvish Archdruid'] }, 3: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.cc) return null; A.cc = 1; return { type: 'cast', card: { name: 'Curious Colossus' } }; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'player') { asked = p; return { choose: ['player:2'] }; } return null; } }, { maxTurns: 1 });
  const ar = T.games[2].bf.find(o => o.def.name === 'Elvish Archdruid'), gi = T.games[1].bf.find(o => o.def.name === 'Hill Giant');
  check('Curious Colossus: the person picks which opponent', !!asked && asked.options.length === 3, { asked, refused: refusals(A) });
  check('…that opponent\'s creature loses all abilities and is 1/1; the other opponent\'s is untouched', !!ar && !!ar.blank && T.games[2].chars(ar).power === 1 && T.games[2].chars(ar).toughness === 1 && !!gi && !gi.neutered && T.games[1].chars(gi).power === 3,
    { ar: ar && T.games[2].chars(ar), gi: gi && T.games[1].chars(gi) });
}

{
  // Kagha: a land milled this turn is a legal "Play … from your graveyard" for the person, once; one milled before is not.
  let legal = null, legal2 = null, TT = null;
  const { T, A } = scenario(deckOf(['Kagha, Shadow Archdruid'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Kagha, Shadow Archdruid'], hand: [] }, 1: {},
      after: t => { TT = t; const g = t.games[0], fs = g.you.library.filter(o => o.def.name === 'Forest').slice(0, 2); g.move(fs[0], 'graveyard'); g.move(fs[1], 'graveyard'); fs[0].fromLibKey = 'y' + ((g.turnSeq || 0) + 1); fs[1].fromLibKey = 'long ago'; g.dirty(); } },   // the first: milled "this turn" (the turn about to begin)
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null;
        const g = TT.games[0];
        if (!legal) { legal = ctx.legal; const a = ctx.legal.find(x => x.type === 'play_land' && /from your graveyard/.test(x.label)); return a ? { type: 'land', id: a.id } : null; }
        if (!legal2) legal2 = ctx.legal;
        return null;
      } }, { maxTurns: 1 });
  const gyPlays = (legal || []).filter(x => x.type === 'play_land' && /from your graveyard/.test(x.label));
  check('Kagha: the person may play a Forest milled this turn from the graveyard (one offer: the one milled long ago is not)', gyPlays.length === 1 && gyPlays[0].label === 'Play Forest from your graveyard', (legal || []).map(x => x.label));
  check('…played, and no second graveyard play is offered that turn', T.games[0].bf.filter(o => o.def.name === 'Forest').length === 3 && !(legal2 || []).some(x => /from your graveyard/.test(x.label)), { forests: T.games[0].bf.filter(o => o.def.name === 'Forest').length, refused: refusals(A), legal2: (legal2 || []).map(x => x.label) });
}
{
  // Lluwen: "Discard a land card" as a cost: the person picks among the land cards in hand only.
  let asked = null;
  const { T, A } = scenario(deckOf(['Lluwen, Imperfect Naturalist', 'Grizzly Bears', 'Swamp'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Lluwen, Imperfect Naturalist'], hand: ['Swamp', 'Grizzly Bears'] }, 1: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.done) return null;
        const a = ctx.legal.find(x => x.type === 'activate' && /Worm/.test(x.label + ' ' + (x.text || '')));
        A.done = 1; return a ? { type: 'activate', id: a.id } : null;
      },
      ask(p) { if (p.kind === 'choose' && /discard/i.test(p.what || p.purpose || p.text || '')) { asked = p; return { choose: [p.options[0].key] }; } return null; } }, { maxTurns: 1 });
  const worms = T.games[0].bf.filter(o => o.isToken && o.def.name === 'Worm').length;
  check('Lluwen: activated by the person; the land discard is paid (Swamp) and Worms come; the Bears stay in hand', at(T, 0, 'Swamp') === 'graveyard' && at(T, 0, 'Grizzly Bears') === 'hand' && worms >= 1, { swamp: at(T, 0, 'Swamp'), bears: at(T, 0, 'Grizzly Bears'), worms, asked: asked && asked.options, refused: refusals(A) });
}

{
  // Necrodominance: at the person's end step they name how much life to pay, then draw that many.
  let asked = null;
  const { T, A } = scenario(deckOf(['Necrodominance'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Necrodominance'], hand: [] }, 1: {} },
    { ask(p) { if (p.kind === 'number' && /pay any amount of life/i.test(p.text)) { asked = p; return { value: 3 }; } return null; } }, { maxTurns: 1 });
  const g = T.games[0];
  check('Necrodominance: the person is asked how much life to pay (0 up to their life less one)', !!asked && asked.min === 0 && asked.max === 39, { asked, refused: refusals(A) });
  check('…paid 3: three cards drawn, 3 life gone (no draw step under Necrodominance)', g.you.life === 37 && g.you.hand.length === 3, { life: g.you.life, hand: g.you.hand.length });
}
{
  // Clackbridge Troll under an AI: at its combat the person (its opponent) is asked whether to sacrifice a creature.
  let asked = null;
  const { T, A } = scenario(deckOf(['Hill Giant'], 'Forest'), [deckOf(['Clackbridge Troll'], 'Swamp')],
    { 0: { battlefield: ['Forest', 'Hill Giant'], hand: [] }, 1: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Clackbridge Troll'] } },
    { ask(p) { if (p.kind === 'yesno' && /sacrifice a creature of your choice/i.test(p.text)) { asked = p; return { yes: true }; } if (p.kind === 'choose' && /sacrific/i.test((p.what || '') + ' ' + (p.text || ''))) return { choose: [p.options[0].key] }; return null; } }, { maxTurns: 2 });
  const tr = T.games[1].bf.find(o => o.def.name === 'Clackbridge Troll');
  check('Clackbridge Troll (an AI\'s): at its combat the person is asked whether to sacrifice a creature', !!asked && /taps it, gains 3 life and draws a card/.test(asked.text), { asked, refused: refusals(A) });
  check('…the person said yes: their Hill Giant is gone and the Troll\'s controller gained 3', at(T, 0, 'Hill Giant') !== 'battlefield' && T.games[1].you.life >= 43 && !!tr, { giant: at(T, 0, 'Hill Giant'), life: T.games[1].you.life });
}
{
  // Gemstone Caverns: the person is not the starting player; asked whether to begin with it, then which card to exile.
  let asked = null, exiled = null;
  const { T, A } = scenario(deckOf(['Gemstone Caverns', 'Hill Giant', 'Grizzly Bears'], 'Forest'), [deckOf([], 'Island')],
    { 0: {}, 1: { hand: ['Gemstone Caverns', 'Hill Giant', 'Grizzly Bears', 'Forest'] } },
    { ask(p) { if (p.kind === 'yesno' && /opening hand: begin the game with it/i.test(p.text)) { asked = p; return { yes: true }; } if (p.kind === 'choose' && p.what === 'exile') { exiled = p; return { choose: [p.options.find(o => o.name === 'Grizzly Bears').key] }; } return null; } }, { maxTurns: 1, humanSeat: 1 });
  const g = T.games.find(x => x.isHuman), gc = g.bf.find(o => o.def.name === 'Gemstone Caverns');
  check('Gemstone Caverns: the person (second in turn order) is asked to begin with it', !!asked, { refused: refusals(A), prompts: A.prompts.map(p => p.kind + ':' + (p.text || '').slice(0, 60)) });
  check('…it starts on the battlefield with a luck counter; the card they picked (Grizzly Bears) is exiled', !!gc && (gc.counters || {}).luck === 1 && !!exiled && g.you.exile.some(o => o.def.name === 'Grizzly Bears'), { gc: gc && gc.counters, exile: g.you.exile.map(o => o.def.name) });
}

{
  // Signature Slam cast by the person: a counter on their creature, then each modified creature of theirs deals its power to
  // the creature of the opponent's they aimed at.
  const seen = [];
  const { T, A } = scenario(deckOf(['Signature Slam', 'Hill Giant'], 'Forest'), [deckOf(['Hill Giant'], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Hill Giant'], hand: ['Signature Slam'] }, 1: { battlefield: ['Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.ss) return null; A.ss = 1; return { type: 'cast', card: { name: 'Signature Slam' } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets') { seen.push(p); const mine = p.options.find(o => o.name === 'Hill Giant' && o.seat === 0), theirs = p.options.find(o => o.name === 'Hill Giant' && o.seat !== 0); const pick = seen.length === 1 ? mine || p.options[0] : theirs || p.options[0]; return { choose: [pick.key] }; } return null; } }, { maxTurns: 1 });
  const mine = T.games[0].bf.find(o => o.def.name === 'Hill Giant');
  check('Signature Slam (the person\'s): their Hill Giant gets the counter and its 4 damage kills the opponent\'s Hill Giant', !!mine && (mine.counters || {})['+1/+1'] === 1 && at(T, 1, 'Hill Giant') === 'graveyard', { counters: mine && mine.counters, theirs: at(T, 1, 'Hill Giant'), asked: seen.map(p => p.options.map(o => o.name + '@' + o.seat)), refused: refusals(A) });
}
{
  // Bonny Pall cast by the person: Beau comes as big as their lands, and grows with them.
  const { T, A } = scenario(deckOf(['Bonny Pall, Clearcutter', 'Forest'], 'Island'), [deckOf([], 'Swamp')],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island', 'Forest'], hand: ['Bonny Pall, Clearcutter'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.bp) return null; A.bp = 1; return { type: 'cast', card: { name: 'Bonny Pall, Clearcutter' } }; } }, { maxTurns: 1 });
  const g = T.games[0], beau = g.bf.find(o => o.isToken && o.def.name === 'Beau'), lands = g.bf.filter(o => o.def.isLand).length;
  check('Bonny Pall (the person\'s): Beau, a legendary Ox, is as big as their lands', !!beau && g.chars(beau).power === lands && g.chars(beau).toughness === lands && beau.def.isLegendary !== false, { beau: beau && g.chars(beau), lands, refused: refusals(A) });
}

{
  // Fell the Mighty cast by the person: they pick the creature whose power sets the bar; everything stronger dies.
  let asked = null;
  const { T, A } = scenario(deckOf(['Fell the Mighty', 'Grizzly Bears'], 'Plains'), [deckOf(['Hill Giant', 'Llanowar Elves'], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Grizzly Bears'], hand: ['Fell the Mighty'] }, 1: { battlefield: ['Hill Giant', 'Llanowar Elves'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.fm) return null; A.fm = 1; return { type: 'cast', card: { name: 'Fell the Mighty' } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets' && p.source && p.source.name === 'Fell the Mighty') { asked = p; const el = p.options.find(o => o.name === 'Llanowar Elves'); return { choose: [el.key] }; } return null; } }, { maxTurns: 1 });
  check('Fell the Mighty (the person\'s): asked which creature; the Elves (power 1) chosen, the Bears and the Hill Giant die, the Elves stay', !!asked && at(T, 0, 'Grizzly Bears') === 'graveyard' && at(T, 1, 'Hill Giant') === 'graveyard' && at(T, 1, 'Llanowar Elves') === 'battlefield',
    { asked: asked && asked.options.map(o => o.name), bears: at(T, 0, 'Grizzly Bears'), giant: at(T, 1, 'Hill Giant'), elves: at(T, 1, 'Llanowar Elves'), refused: refusals(A) });
}
{
  // Urza's Saga at the person's seat: after chapter II, its "{2}, {T}: Create a Construct" is offered to them.
  let offered = null;
  const { T, A } = scenario(deckOf(["Urza's Saga"], 'Island'), [deckOf([], 'Swamp')],
    { 0: { battlefield: ['Island', 'Island', 'Island'], hand: ["Urza's Saga"] }, 1: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1') return null;
        if (ctx.round === 1 && !A.us) { A.us = 1; const a = ctx.legal.find(x => x.type === 'play_land' && /Urza/.test(x.label)); return a ? { type: 'land', id: a.id } : null; }
        if (ctx.round === 2 && !offered) { offered = ctx.legal.filter(x => x.type === 'activate' && /Construct/.test((x.label || '') + ' ' + (x.text || ''))); return offered[0] ? { type: 'activate', id: offered[0].id } : null; }
        return null;
      } }, { maxTurns: 3 });
  const g = T.games[0];
  check("Urza's Saga (the person's): chapter II's Construct ability is offered and makes a Construct", !!offered && offered.length === 1 && g.bf.some(o => o.isToken && o.def.name === 'Construct'), { offered: offered && offered.map(x => x.label), bf: g.bf.map(o => o.def.name), refused: refusals(A) });
}

{
  // Deep-Cavern Bat cast by the person: they see the opponent's hand and pick the card to exile until the Bat leaves.
  let asked = null;
  const { T, A } = scenario(deckOf(['Deep-Cavern Bat'], 'Swamp'), [deckOf(['Hill Giant', 'Lightning Bolt'], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp'], hand: ['Deep-Cavern Bat'] }, 1: { hand: ['Hill Giant', 'Lightning Bolt', 'Island'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.db) return null; A.db = 1; return { type: 'cast', card: { name: 'Deep-Cavern Bat' } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'cards' && p.options.some(o => o.name === 'Lightning Bolt')) { asked = p; return { choose: [p.options.find(o => o.name === 'Lightning Bolt').key] }; } return null; } }, { maxTurns: 1 });
  check('Deep-Cavern Bat (the person\'s): offered the opponent\'s nonland cards only; the Lightning Bolt they pick is exiled', !!asked && !asked.options.some(o => o.name === 'Island') && at(T, 1, 'Lightning Bolt') === 'exile' && at(T, 1, 'Hill Giant') === 'hand',
    { asked: asked && asked.options.map(o => o.name), bolt: at(T, 1, 'Lightning Bolt'), refused: refusals(A) });
}
{
  // Sneak at the person's seat: Raphael is offered after blockers; the unblocked Hill Giant goes back, he comes in attacking.
  let asked = null;
  const { T, A } = scenario(deckOf(['Raphael, the Nightwatcher', 'Hill Giant'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Hill Giant'], hand: ['Raphael, the Nightwatcher'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.att) { A.att = true; return { type: 'attack' }; } return null; },
      ask(p) {
        if (p.kind === 'attackers') return { attacks: [{ card: p.attackers.find(a => a.name === 'Hill Giant').key, target: p.defenders.find(d => d.kind === 'player').key }] };
        if (p.kind === 'ninjutsu') { asked = p; return { ninja: p.ninjas[0].key, returning: p.unblocked[0].key }; }
        return null; } }, { maxTurns: 1 });
  const raph = T.games[0].bf.find(o => o.def.name === 'Raphael, the Nightwatcher');
  check('Sneak (the person\'s): asked as "Sneak"; the Hill Giant returns to hand and Raphael is on the battlefield', !!asked && /^Sneak:/.test(asked.text) && at(T, 0, 'Hill Giant') === 'hand' && !!raph, { text: asked && asked.text, giant: at(T, 0, 'Hill Giant'), raph: !!raph, life: T.games[1].you.life, refused: refusals(A) });
}

{
  // Gift at the person's seat: Long River's Pull at an AI artifact spell — asked whether to promise the gift; promised,
  // the opponent draws and the artifact is countered.
  let gift = null, cast = false;
  const relic = made({ name: 'Test Relic', types: ['artifact'], cost: '{2}' });
  const { T, A } = scenario(deckOf(["Long River's Pull"], 'Island'), deckOf([relic], 'Mountain'),
    { 0: { battlefield: ['Island', 'Island'], hand: ["Long River's Pull"] }, 1: { battlefield: ['Mountain', 'Mountain'], hand: ['Test Relic'] } },
    { ask(p) {
        if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'spell' && p.source === 1 && !cast) { const c = p.legal.find(a => a.counters); if (c) { cast = true; return { type: 'cast', id: c.id }; } }
        if (p.kind === 'yesno' && p.what === 'gift') { gift = p; return { yes: true }; }
        return null; } }, { maxTurns: 2 });
  check("Gift (the person's): asked whether to promise it; promised, Long River's Pull counters the Test Relic (an artifact spell)", !!gift && at(T, 1, 'Test Relic') === 'graveyard' && at(T, 0, "Long River's Pull") === 'graveyard',
    { gift: gift && gift.text, relic: at(T, 1, 'Test Relic'), refused: refusals(A) });
}
{
  // Strive at the person's seat: asked how many targets beyond the first (and which), the cost rising with each.
  let asked = null, picked = null;
  const { T, A } = scenario(deckOf(['Solidarity of Heroes', 'Hill Giant', 'Grizzly Bears', 'Serra Angel'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Hill Giant', 'Grizzly Bears', 'Serra Angel'], hand: ['Solidarity of Heroes'] }, 1: {},
      after(T) { const g = T.games[0]; g.bf.filter(o => g.isCreature(o) && o.def.name !== 'Test Commander').forEach((o, i) => g.addCounter(o, '+1/+1', i + 1)); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.so) return null; A.so = 1; return { type: 'cast', card: { name: 'Solidarity of Heroes' } }; },
      ask(p) {
        if (p.kind === 'number' && p.what === 'strive') { asked = p; return { value: 1 }; }
        if (p.kind === 'choose' && p.what === 'targets' && p.options.some(o => o.name === 'Hill Giant')) { picked = p; return { choose: ['Hill Giant', 'Grizzly Bears'].map(n => p.options.find(o => o.name === n).key) }; }
        return null; } }, { maxTurns: 1 });
  const g = T.games[0], c = n => (g.bf.find(o => o.def.name === n).counters || {})['+1/+1'];
  check('Strive (the person\'s): asked how many extra targets (up to 1 with five lands); the two picked double, the third does not', !!asked && asked.max === 1 && !!picked && c('Hill Giant') === 2 && c('Grizzly Bears') === 4 && c('Serra Angel') === 3,
    { max: asked && asked.max, picked: !!picked, counters: ['Hill Giant', 'Grizzly Bears', 'Serra Angel'].map(c), refused: refusals(A) });
}
{
  // Promise of Loyalty cast by the person: they choose which creature of theirs keeps the vow counter.
  let asked = null;
  const { T, A } = scenario(deckOf(['Promise of Loyalty', 'Hill Giant', 'Grizzly Bears'], 'Plains'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Hill Giant', 'Grizzly Bears'], hand: ['Promise of Loyalty'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.pl) return null; A.pl = 1; return { type: 'cast', card: { name: 'Promise of Loyalty' } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'keep') { asked = p; return { choose: [p.options.find(o => o.name === 'Grizzly Bears').key] }; } return null; } }, { maxTurns: 1 });
  check('Promise of Loyalty (the person\'s): they keep the Grizzly Bears they pick, with a vow counter; the Hill Giant is sacrificed', !!asked && at(T, 0, 'Grizzly Bears') === 'battlefield' && at(T, 0, 'Hill Giant') === 'graveyard' && (T.games[0].bf.find(o => o.def.name === 'Grizzly Bears').counters || {}).vow === 1,
    { asked: asked && asked.options.map(o => o.name), bears: at(T, 0, 'Grizzly Bears'), giant: at(T, 0, 'Hill Giant'), refused: refusals(A) });
}
{
  // Forgotten Ancient at the person's upkeep: how many counters move, and onto which creature.
  let asked = null;
  const { T, A } = scenario(deckOf(['Forgotten Ancient', 'Hill Giant'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forgotten Ancient', 'Hill Giant'] }, 1: {},
      after(T) { const g = T.games[0]; g.addCounter(g.bf.find(o => o.def.name === 'Forgotten Ancient'), '+1/+1', 3); } },
    { ask(p) {
        if (p.kind === 'yesno' && /Forgotten Ancient/.test(p.text || '')) return { yes: true };
        if (p.kind === 'number' && p.what === 'move_counters') { if (asked) return { value: 0 }; asked = p; return { value: 2 }; }
        if (p.kind === 'choose' && p.what === 'targets' && p.options.some(o => o.name === 'Hill Giant')) return { choose: [p.options.find(o => o.name === 'Hill Giant').key] };
        return null; } }, { maxTurns: 2 });
  const g = T.games[0], c = n => ((g.bf.find(o => o.def.name === n) || {}).counters || {})['+1/+1'] || 0;
  check('Forgotten Ancient (the person\'s): asked how many of its three to move; the two they name go onto the Hill Giant', !!asked && /it has 3/.test(asked.text) && c('Hill Giant') === 2 && c('Forgotten Ancient') >= 1,
    { asked: asked && asked.text, giant: c('Hill Giant'), ancient: c('Forgotten Ancient'), refused: refusals(A) });
}

{
  // Unstable Glyphbridge cast by the person: they choose which creature of power 2 or less survives for each player.
  const asked = [];
  const GB = 'Unstable Glyphbridge // Sandswirl Wanderglyph';
  const { T, A } = scenario(deckOf([GB, 'Grizzly Bears', 'Llanowar Elves'], 'Plains'), [deckOf(['Grizzly Bears', 'Hill Giant'], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Grizzly Bears', 'Llanowar Elves'], hand: [GB] }, 1: { battlefield: ['Grizzly Bears', 'Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.gb) return null; A.gb = 1; return { type: 'cast', card: { name: GB } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'keep') { asked.push(p); const o = p.options.find(o => o.name === 'Llanowar Elves') || p.options[0]; return { choose: [o.key] }; } return null; } }, { maxTurns: 1 });
  check('Unstable Glyphbridge (the person\'s): asked once per player; their pick, the Llanowar Elves, survives and their Grizzly Bears die; the Hill Giant dies too', asked.length === 2 && at(T, 0, 'Llanowar Elves') === 'battlefield' && at(T, 0, 'Grizzly Bears') === 'graveyard' && at(T, 1, 'Hill Giant') === 'graveyard' && at(T, 1, 'Grizzly Bears') === 'battlefield',
    { asked: asked.map(p => p.options.map(o => o.name)), elves: at(T, 0, 'Llanowar Elves'), bears: at(T, 0, 'Grizzly Bears'), giant: at(T, 1, 'Hill Giant'), refused: refusals(A) });
}

{
  // Underrealm Lich (the person's): each draw shows the top three; the card they pick goes to hand, the others to the graveyard.
  let asked = null;
  const { T, A } = scenario(deckOf(['Underrealm Lich', 'Hill Giant'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', 'Underrealm Lich'] }, 1: {},
      after(T) { const lib = T.games[0].you.library, i = lib.findIndex(o => o.def.name === 'Hill Giant'); if (i > 0) lib.unshift(lib.splice(i, 1)[0]); lib.splice(1, 0, lib.splice(1, 1)[0]); } },
    { ask(p) { if (p.kind === 'choose' && p.what === 'cards' && !asked && p.options.some(o => o.name === 'Hill Giant')) { asked = p; return { choose: [p.options.find(o => o.name === 'Hill Giant').key] }; } return null; } }, { maxTurns: 3 });
  check('Underrealm Lich (the person\'s): asked to pick one of the top three; the Hill Giant they pick is in hand', !!asked && asked.options.length === 3 && at(T, 0, 'Hill Giant') !== 'library' && at(T, 0, 'Hill Giant') !== 'graveyard',
    { asked: asked && asked.options.map(o => o.name), giant: at(T, 0, 'Hill Giant'), refused: refusals(A) });
}

{
  // Pulling Teeth cast by the person: the clash shows them their top card and they choose top or bottom.
  let asked = null, topCard = null, TT = null;
  const { T, A } = scenario(deckOf(['Pulling Teeth', 'Hill Giant'], 'Swamp'), [deckOf(['Grizzly Bears', 'Shock'], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp'], hand: ['Pulling Teeth'] }, 1: { hand: ['Grizzly Bears', 'Shock'] },
      after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.pt) return null; A.pt = 1;
        const lib = TT.games[0].you.library, i = lib.findIndex(o => o.def.name === 'Hill Giant'); if (i >= 0) lib.unshift(lib.splice(i, 1)[0]); topCard = lib[0]; return { type: 'cast', card: { name: 'Pulling Teeth' } }; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'scry' && !asked && /Hill Giant/.test(p.text || '')) { asked = p; return { yes: false }; } return null; } }, { maxTurns: 1 });
  const lib = T.games[0].you.library;
  check('Pulling Teeth (the person\'s): the clash reveals their Hill Giant; they send it to the bottom', !!asked && !!topCard && lib[lib.length - 1] === topCard && T.games[0].log.some(l => /clash with/.test(l.text || String(l))),
    { asked: asked && asked.text, top: topCard && topCard.def.name, bottom: lib.length && lib[lib.length - 1].def.name, refused: refusals(A) });
}

{
  // Uro escaped by the person: they pick which five of the six other graveyard cards are exiled; the one they keep stays.
  const URO = "Uro, Titan of Nature's Wrath";
  let asked = null;
  const { T, A } = scenario(deckOf([URO, 'Grizzly Bears', 'Hill Giant', 'Shock', 'Raise Dead', 'Llanowar Elves', 'Serra Angel', 'Forest', 'Forest', 'Island', 'Island'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Island', 'Island'] }, 1: {},
      after(T) { const g = T.games[0]; for (const n of [URO, 'Grizzly Bears', 'Hill Giant', 'Shock', 'Raise Dead', 'Llanowar Elves', 'Serra Angel']) { const o = g.you.library.find(x => x.def.name === n) || g.you.hand.find(x => x.def.name === n); if (o) g.move(o, 'graveyard'); } } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.u) return null; A.u = 1; return { type: 'cast', card: { name: URO }, mode: 'escape' }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'exile_graveyard') { asked = p; return { choose: p.options.filter(o => o.name !== 'Serra Angel').slice(0, 5).map(o => o.key) }; } return null; } }, { maxTurns: 1 });
  check('Uro (the person\'s): escaped from the graveyard; they choose the five exiled and keep the Serra Angel there', !!asked && at(T, 0, URO) === 'battlefield' && at(T, 0, 'Serra Angel') === 'graveyard' && at(T, 0, 'Hill Giant') === 'exile',
    { asked: asked && asked.options.map(o => o.name), uro: at(T, 0, URO), angel: at(T, 0, 'Serra Angel'), refused: refusals(A) });
}

{
  // Leyline Tyrant (the person's) dies: they say how much {R} to pay (2 of 3) and aim it at the opponent.
  let asked = null, TT = null;
  const { T, A } = scenario(deckOf(['Leyline Tyrant', 'Shock'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain', 'Leyline Tyrant'], hand: ['Shock'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.s) return null; A.s = 1; TT.games[0].bf.find(o => o.def.name === 'Leyline Tyrant').damage = 3; return { type: 'cast', card: { name: 'Shock' } }; },
      ask(p) {
        if (p.kind === 'number' && p.what === 'mana_amount') { asked = p; return { value: 2 }; }
        if (p.kind === 'choose' && p.purpose === 'damage' && p.source && p.source.name === 'Shock') { const o = p.options.find(x => x.name === 'Leyline Tyrant'); return o ? { choose: [o.key] } : null; }
        if (p.kind === 'choose' && p.purpose === 'damage' && p.source && p.source.name === 'Leyline Tyrant') { const o = p.options.find(x => x.kind === 'player' && x.seat === 1); return o ? { choose: [o.key] } : null; }
        return null; } }, { maxTurns: 1 });
  check('Leyline Tyrant (the person\'s): asked how much {R} (up to 3); the 2 they pay hit the opponent for 2', !!asked && asked.max === 3 && at(T, 0, 'Leyline Tyrant') === 'graveyard' && T.games[1].you.life === 38,
    { asked: asked && [asked.text, asked.max], tyrant: at(T, 0, 'Leyline Tyrant'), oppLife: T.games[1].you.life, refused: refusals(A) });
}

{
  // Palace Siege cast by the person: they choose Khans or Dragons as it enters; Dragons drains at their next upkeep.
  let asked = null;
  const { T, A } = scenario(deckOf(['Palace Siege'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp'], hand: ['Palace Siege'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.p) return null; A.p = 1; return { type: 'cast', card: { name: 'Palace Siege' } }; },
      ask(p) { if (p.kind === 'modes' && p.what === 'named_mode') { asked = p; return { modes: [p.options.findIndex(o => /^Dragons/.test(o.text))] }; } return null; } }, { maxTurns: 3 });
  const ps = T.games[0].bf.find(o => o.def.name === 'Palace Siege');
  check('Palace Siege (the person\'s): asked Khans or Dragons as it enters; Dragons drains the opponent at their upkeep', !!asked && asked.options.length === 2 && !!ps && ps.chosenMode === 'dragons' && T.games[1].you.life <= 38,
    { asked: asked && asked.options.map(o => o.text.slice(0, 30)), mode: ps && ps.chosenMode, oppLife: T.games[1].you.life, refused: refusals(A) });
}

{
  // Windbrisk Heights played by the person: hideaway shows them the top four; the one they pick is exiled under it.
  let asked = null, picked = null;
  const { T, A } = scenario(deckOf(['Windbrisk Heights', 'Hill Giant', 'Serra Angel', 'Grizzly Bears', 'Shock'], 'Plains'), [deckOf([], 'Island')],
    { 0: { hand: ['Windbrisk Heights'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.w) return null; A.w = 1; return { type: 'play_land', card: { name: 'Windbrisk Heights' } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'hideaway') { asked = p; const o = p.options[p.options.length - 1]; picked = o.name; return { choose: [o.key] }; } return null; } }, { maxTurns: 1 });
  const wh = T.games[0].bf.find(o => o.def.name === 'Windbrisk Heights');
  check('Windbrisk Heights (the person\'s): asked which of the top four to hide; that card is exiled under it', !!asked && asked.options.length === 4 && !!wh && !!wh.hidden && wh.hidden.def.name === picked && wh.hidden.zone === 'exile',
    { asked: asked && asked.options.map(o => o.name), picked, hidden: wh && wh.hidden && wh.hidden.def.name, refused: refusals(A) });
  // …face down: no public op names the hidden card (only the person's own private prompt showed it)
  const pub = A.ops.filter(op => !op.private && op.type !== 'ask' && op.kind !== 'choose');
  const named = pub.filter(op => (op.text && picked && op.text.includes(picked)) || (op.card && op.card.name === picked) || (op.cards || []).some(c => c && c.name === picked));
  check('…face down: no public op names it ("a face-down card" in exile)', !!picked && !named.length, named.map(op => op.type + ': ' + op.text));
}

{
  // Expel the Interlopers cast by the person: they choose the number (4); only power 4 or more dies.
  let asked = null;
  const { T, A } = scenario(deckOf(['Expel the Interlopers', 'Hill Giant'], 'Plains'), [deckOf(['Serra Angel', 'Grizzly Bears'], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Hill Giant'], hand: ['Expel the Interlopers'] }, 1: { battlefield: ['Serra Angel', 'Grizzly Bears'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.e) return null; A.e = 1; return { type: 'cast', card: { name: 'Expel the Interlopers' } }; },
      ask(p) { if (p.kind === 'number' && p.what === 'chosen_number') { asked = p; return { value: 4 }; } return null; } }, { maxTurns: 1 });
  check('Expel the Interlopers (the person\'s): asked for a number 0–10; with 4 the Serra Angel dies, the Hill Giant and Grizzly Bears live', !!asked && asked.min === 0 && asked.max === 10 && at(T, 1, 'Serra Angel') === 'graveyard' && at(T, 0, 'Hill Giant') === 'battlefield' && at(T, 1, 'Grizzly Bears') === 'battlefield',
    { asked: asked && [asked.min, asked.max], angel: at(T, 1, 'Serra Angel'), giant: at(T, 0, 'Hill Giant'), refused: refusals(A) });
}

{
  // Redirect Lightning (the person's): the AI's Lash Out at their Grizzly Bears; they answer, pay 5 life (not {2}), and send it at the AI's Hill Giant.
  let costAsk = null, newAsk = null;
  const { T, A } = scenario(deckOf(['Redirect Lightning', 'Grizzly Bears'], 'Mountain'), [deckOf(['Lash Out', 'Hill Giant'], 'Mountain')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Grizzly Bears'], hand: ['Redirect Lightning'] }, 1: { battlefield: ['Mountain', 'Mountain', 'Hill Giant'], hand: ['Lash Out'] } },
    { ask(p, A) {
        if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'spell' && p.source === 1 && p.card && p.card.name === 'Lash Out' && !A.r) { const c = p.legal.find(x => x.card && x.card.name === 'Redirect Lightning'); if (c) { A.r = 1; return { type: 'cast', id: c.id }; } }
        if (p.kind === 'priority') return { type: 'pass' };            // hold it for the Lash Out
        if (p.kind === 'modes' && p.what === 'additional_cost') { costAsk = p; return { modes: [p.options.findIndex(o => /5 life/.test(o.text))] }; }
        if (p.kind === 'choose' && p.purpose === 'retarget') { newAsk = p; const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; }
        return null; } }, { maxTurns: 2 });
  check('Redirect Lightning (the person\'s): asked 5 life or {2}, then the new target; the Lash Out kills the AI\'s Hill Giant, they paid 5 life', !!costAsk && costAsk.options.length === 2 && !!newAsk && at(T, 1, 'Hill Giant') === 'graveyard' && at(T, 0, 'Grizzly Bears') === 'battlefield' && T.games[0].you.life === 35,
    { cost: costAsk && costAsk.options, newAsk: newAsk && newAsk.options.map(o => o.name), giant: at(T, 1, 'Hill Giant'), bears: at(T, 0, 'Grizzly Bears'), life: T.games[0].you.life, refused: refusals(A) });
  const rl = A.ops.findIndex(op => op.type === 'cast' && op.card && op.card.name === 'Redirect Lightning'), ni = A.prompts.indexOf(newAsk);
  check('…its target (the Lash Out) is chosen as it is cast and shown on the cast; the new target is asked as it resolves', rl >= 0 && (A.ops[rl].targets || []).some(t => t.name === 'Lash Out') && ni >= 0, { targets: rl >= 0 && A.ops[rl].targets });
}

{
  // Water Wings (the person's): they aim it at their Grizzly Bears, not the Hill Giant; the Bears are a 4/4 flier.
  let asked = null;
  const { T, A } = scenario(deckOf(['Water Wings', 'Grizzly Bears', 'Hill Giant'], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Island', 'Island', 'Grizzly Bears', 'Hill Giant'], hand: ['Water Wings'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.w) return null; A.w = 1; return { type: 'cast', card: { name: 'Water Wings' } }; },
      ask(p) { if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Grizzly Bears') && p.options.some(o => o.name === 'Hill Giant')) { asked = asked || p; return { choose: [p.options.find(o => o.name === 'Grizzly Bears').key] }; } return null; } }, { maxTurns: 1 });
  const said = T.games[0].log.map(l => l.text || String(l)).filter(l => /Grizzly Bears has base power and toughness 4\/4|Hill Giant has base power/.test(l));
  check('Water Wings (the person\'s): asked which creature; their Grizzly Bears (not the Hill Giant) has base power and toughness 4/4 this turn', !!asked && said.length === 1 && /Grizzly Bears/.test(said[0]) && !skipsOf0(T),
    { asked: asked && asked.options.map(o => o.name), said, refused: refusals(A) });
}

{
  // Vicious Shadows (the person's): their Shock kills the AI's Llanowar Elves; they aim the Shadows at the AI, who takes as
  // much as the cards in the AI's hand.
  let asked = null;
  const { T, A } = scenario(deckOf(['Vicious Shadows', 'Shock'], 'Mountain'), [deckOf(['Llanowar Elves', 'Hill Giant'], 'Forest')],
    { 0: { battlefield: ['Mountain', 'Vicious Shadows'], hand: ['Shock'] }, 1: { battlefield: ['Llanowar Elves'], hand: ['Forest', 'Forest', 'Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.v) return null; A.v = 1; return { type: 'cast', card: { name: 'Shock' } }; },
      ask(p) {
        if (p.kind !== 'choose' || p.what !== 'targets' || !p.source) return null;
        if (p.source.name === 'Shock') { const el = p.options.find(o => o.name === 'Llanowar Elves'); return el ? { choose: [el.key] } : null; }
        if (p.source.name === 'Vicious Shadows') { asked = p; const ai = p.options.find(o => o.kind === 'player' && o.seat === 1); return { choose: [ai.key] }; }
        return null; } }, { maxTurns: 1 });
  const lost = 40 - T.games[1].you.life, hand = T.games[1].you.hand.length;   // the AI's three cards, unplayed on the person's turn
  check('Vicious Shadows (the person\'s): the Elves die, they are asked which player, and the AI takes damage equal to its hand (3)', !!asked && at(T, 1, 'Llanowar Elves') === 'graveyard' && hand === 3 && lost === 3 && asked.options.every(o => o.kind === 'player'),
    { asked: asked && asked.options.map(o => o.kind + '@' + o.seat), hand, lost, elves: at(T, 1, 'Llanowar Elves'), refused: refusals(A) });
}

{
  // Animate Dead (the person's): they choose from every graveyard — the AI's Hill Giant, not their own Bears — and it
  // comes back under their control with the Aura on it.
  let asked = null;
  const { T, A } = scenario(deckOf(['Animate Dead', 'Grizzly Bears'], 'Swamp'), [deckOf(['Hill Giant'], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp'], hand: ['Animate Dead'], graveyard: ['Grizzly Bears'] }, 1: { graveyard: ['Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.ad) return null; A.ad = 1; return { type: 'cast', card: { name: 'Animate Dead' } }; },
      ask(p) { if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Hill Giant')) { asked = p; return { choose: [p.options.find(o => o.name === 'Hill Giant').key] }; } return null; } }, { maxTurns: 1 });
  const g = T.games[0], hg = g.bf.find(o => o.def.name === 'Hill Giant'), ad = g.bf.find(o => o.def.name === 'Animate Dead');
  check('Animate Dead (the person\'s): offered both graveyards, the AI\'s Hill Giant chosen; it is theirs now, a 2/3 with the Aura on it', !!asked && asked.options.some(o => o.name === 'Grizzly Bears') && !!hg && !!ad && ad.attachedTo === hg && g.chars(hg).power === 2,
    { asked: asked && asked.options.map(o => o.name), hg: !!hg, att: ad && ad.attachedTo && ad.attachedTo.def.name, refused: refusals(A) });
}

{
  // Loot, Exuberant Explorer (the person's): of the top six, they pick the Hill Giant over the Craw Wurm; it comes onto the battlefield.
  let asked = null;
  const { T, A } = scenario(deckOf(['Loot, Exuberant Explorer', 'Hill Giant', 'Craw Wurm'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Loot, Exuberant Explorer'] }, 1: {},
      after(T) { const lib = T.games[0].you.library; for (const n of ['Craw Wurm', 'Hill Giant']) { const o = lib.find(x => x.def.name === n); lib.splice(lib.indexOf(o), 1); lib.unshift(o); } const f = lib.find(x => x.def.name === 'Forest'); lib.splice(lib.indexOf(f), 1); lib.unshift(f); } },   // (a Forest on top for the draw step)
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.lt) return null; const l = ctx.legal.find(a => /Loot, Exuberant Explorer/.test(a.label) && /Look at the top six/i.test(a.label + ' ' + (a.text || ''))) || ctx.legal.find(a => a.type === 'activate' && /Loot/.test(a.label)); if (!l) return null; A.lt = 1; return { type: 'activate', id: l.id }; },
      ask(p) { if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Hill Giant') && p.options.some(o => o.name === 'Craw Wurm')) { asked = p; return { choose: [p.options.find(o => o.name === 'Hill Giant').key] }; } return null; } }, { maxTurns: 1 });
  check('Loot, Exuberant Explorer (the person\'s): asked which creature from the top six; the Hill Giant (not the Craw Wurm) comes onto the battlefield', !!asked && at(T, 0, 'Hill Giant') === 'battlefield' && at(T, 0, 'Craw Wurm') === 'library',
    { asked: asked && asked.options.map(o => o.name), giant: at(T, 0, 'Hill Giant'), wurm: at(T, 0, 'Craw Wurm'), refused: refusals(A) });
}

{
  // Serpent's Soul-Jar (the person's): their Llanowar Elves and Elvish Mystic were exiled with it; {T}, pay 2 life, and they
  // are offered both from exile — they cast the Elves, and the Mystic is no longer offered.
  let offered = null, after = null;
  const { T, A } = scenario(deckOf(["Serpent's Soul-Jar", 'Llanowar Elves', 'Elvish Mystic'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', "Serpent's Soul-Jar"] }, 1: {},
      after(T) { const g = T.games[0], jar = g.bf.find(o => o.def.name === "Serpent's Soul-Jar");
        for (const n of ['Llanowar Elves', 'Elvish Mystic']) { const o = g.you.library.find(x => x.def.name === n); g._remove(o); o.zone = 'exile'; g.you.exile.push(o); o.exiledWith = jar; } } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null;
        const cast = n => ctx.legal.find(a => a.type === 'cast' && a.card && a.card.name === n);
        if (!A.sj) { const j = ctx.legal.find(a => a.type === 'activate' && /Serpent's Soul-Jar/.test(a.label)); if (!j) return null; A.sj = 1; return { type: 'activate', id: j.id }; }
        if (!A.le) { offered = ['Llanowar Elves', 'Elvish Mystic'].filter(cast); const c = cast('Llanowar Elves'); if (!c) return null; A.le = 1; return { type: 'cast', id: c.id }; }
        if (after == null) after = ['Llanowar Elves', 'Elvish Mystic'].filter(cast);
        return null; } }, { maxTurns: 1 });
  check("Serpent's Soul-Jar (the person's): after paying 2 life both exiled Elves are offered; the Llanowar Elves is cast, then the Mystic is not offered", !!offered && offered.length === 2 && at(T, 0, 'Llanowar Elves') === 'battlefield' && Array.isArray(after) && !after.length && T.games[0].you.life === 38,
    { offered, after, elves: at(T, 0, 'Llanowar Elves'), life: T.games[0].you.life, refused: refusals(A) });
}

{
  // Rishkar's Expertise (the person's): asked spell by spell, the Craw Wurm (6) never offered; they decline the Hill Giant and
  // take the Llanowar Elves.
  const asked = [];
  const { T, A } = scenario(deckOf(["Rishkar's Expertise", 'Hill Giant', 'Craw Wurm', 'Llanowar Elves'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'], hand: ["Rishkar's Expertise", 'Hill Giant', 'Craw Wurm', 'Llanowar Elves'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.re) return null; A.re = 1; return { type: 'cast', card: { name: "Rishkar's Expertise" } }; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'may_cast') { asked.push(p.card && p.card.name); return { yes: !!p.card && p.card.name === 'Llanowar Elves' }; } return null; } }, { maxTurns: 1 });
  check("Rishkar's Expertise (the person's): asked which spell to cast free; the Craw Wurm (mana value 6) is never offered, the Llanowar Elves is cast", asked.includes('Llanowar Elves') && !asked.includes('Craw Wurm') && at(T, 0, 'Llanowar Elves') === 'battlefield' && at(T, 0, 'Hill Giant') === 'hand',
    { asked, elves: at(T, 0, 'Llanowar Elves'), giant: at(T, 0, 'Hill Giant'), refused: refusals(A) });
}
{
  // Goldspan Dragon (the AI's): the person's Shock aimed at it gives the AI a Treasure.
  const { T, A } = scenario(deckOf(['Shock'], 'Mountain'), [deckOf(['Goldspan Dragon'], 'Mountain')],
    { 0: { battlefield: ['Mountain'], hand: ['Shock'] }, 1: { battlefield: ['Goldspan Dragon'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.s) return null; A.s = 1; return { type: 'cast', card: { name: 'Shock' } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets' && p.source && p.source.name === 'Shock') { const gd = p.options.find(o => o.name === 'Goldspan Dragon'); return gd ? { choose: [gd.key] } : null; } return null; } }, { maxTurns: 1 });
  const tre = T.games[1].bf.filter(o => o.def.subLc && o.def.subLc.includes('treasure')).length;
  check('Goldspan Dragon (the AI\'s): the person\'s Shock at it makes the AI a Treasure', tre >= 1, { tre, refused: refusals(A) });
}
{
  // Modular (the person's): their Shock kills their own Arcbound Worker. As the modular trigger goes on the stack they
  // choose its target among their artifact creatures (the Ornithopter, not the Arcbound Stinger); on resolution they are
  // asked whether to move the counters, and say yes.
  const seen = [];
  const { T, A } = scenario(deckOf(['Shock', 'Arcbound Worker', 'Arcbound Stinger', 'Ornithopter'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Arcbound Worker', 'Arcbound Stinger', 'Ornithopter'], hand: ['Shock'] }, 1: {},
      after(T) { for (const o of T.games[0].bf) if (/^Arcbound/.test(o.def.name)) o.counters = { '+1/+1': 1 }; } },   // placed by hand: the counters modular enters with
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.s) return null; A.s = 1; return { type: 'cast', card: { name: 'Shock' } }; },
      ask(p) {
        if (p.kind === 'choose' && p.what === 'targets' && p.source && p.source.name === 'Shock') { const w = p.options.find(o => o.name === 'Arcbound Worker'); return w ? { choose: [w.key] } : null; }
        if (p.kind === 'choose' && p.what === 'targets' && p.source && p.source.name === 'Arcbound Worker') { seen.push(['target', p.options.map(o => o.name).sort().join(',')]); const o = p.options.find(x => x.name === 'Ornithopter'); return o ? { choose: [o.key] } : null; }
        if (p.kind === 'yesno' && p.what === 'may' && p.card && p.card.name === 'Arcbound Worker') { seen.push(['may']); return { yes: true }; }
        return null; } }, { maxTurns: 1 });
  const orn = T.games[0].bf.find(o => o.def.name === 'Ornithopter'), st = T.games[0].bf.find(o => o.def.name === 'Arcbound Stinger');
  check('Modular (the person\'s): the target is chosen as the trigger goes on the stack (Arcbound Stinger or Ornithopter), then "may" on resolution; the Ornithopter gets the +1/+1 counter',
    seen.length === 2 && seen[0][0] === 'target' && seen[0][1] === 'Arcbound Stinger,Ornithopter' && seen[1][0] === 'may' && at(T, 0, 'Arcbound Worker') === 'graveyard' && !!orn && (orn.counters || {})['+1/+1'] === 1 && !!st && (st.counters || {})['+1/+1'] === 1,
    { seen, worker: at(T, 0, 'Arcbound Worker'), orn: orn && orn.counters, st: st && st.counters, refused: refusals(A) });
}

{
  // Bident of Thassa (the person's): on the AI's turn, before combat, they activate it — the AI's Hill Giant, facing their
  // Craw Wurm, has to attack.
  let used = false;
  const { T, A } = scenario(deckOf(['Bident of Thassa', 'Craw Wurm'], 'Island'), [deckOf(['Hill Giant'], 'Mountain')],
    { 0: { battlefield: ['Island', 'Island', 'Bident of Thassa', 'Craw Wurm'] }, 1: { battlefield: ['Hill Giant', 'Mountain'] } },
    { ask(p) {
        if (p.kind !== 'priority' || p.active !== 1 || used || !/upkeep|draw|main1|beginning_of_combat/.test(p.step || p.phase || '')) return null;
        const b = (p.legal || []).find(a => a.type === 'activate' && /Bident of Thassa/.test(a.label)); if (!b) return null;
        used = true; return { type: 'activate', id: b.id }; } }, { maxTurns: 2 });
  const hg = T.games[1].you.battlefield.concat(T.games[1].you.graveyard).find(o => o.def.name === 'Hill Giant');
  check('Bident of Thassa (the person\'s): activated on the AI\'s turn, the AI\'s Hill Giant attacks', used && !!hg && !!hg.attackedKey, { used, attacked: hg && hg.attackedKey, refused: refusals(A) });
}

{
  // Baral (the person's): their Counterspell answers the AI's Hill Giant; Baral asks whether to draw, they do, and they pick
  // the card to discard.
  let may = null, disc = null;
  const { T, A } = scenario(deckOf(['Baral, Chief of Compliance', 'Counterspell', 'Craw Wurm'], 'Island'), [deckOf(['Hill Giant'], 'Mountain')],
    { 0: { battlefield: ['Island', 'Island', 'Baral, Chief of Compliance'], hand: ['Counterspell', 'Craw Wurm'] }, 1: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Hill Giant'] } },
    { ask(p, A) {
        if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'spell' && p.source === 1 && p.card && p.card.name === 'Hill Giant' && !A.c) { const c = p.legal.find(x => x.card && x.card.name === 'Counterspell'); if (c) { A.c = 1; return { type: 'cast', id: c.id }; } }
        if (p.kind === 'priority') return { type: 'pass' };
        if (p.kind === 'yesno' && p.what === 'may_draw') { may = p; return { yes: true }; }
        if (p.kind === 'choose' && /discard/i.test(p.what + ' ' + (p.purpose || '') + ' ' + (p.text || ''))) { disc = p; const w = p.options.find(o => o.name === 'Craw Wurm'); return w ? { choose: [w.key] } : null; }
        return null; } }, { maxTurns: 2 });
  check('Baral (the person\'s): the Counterspell counters the Hill Giant; asked to draw, they loot away the Craw Wurm', !!may && !!disc && at(T, 1, 'Hill Giant') === 'graveyard' && at(T, 0, 'Craw Wurm') === 'graveyard',
    { may: !!may, disc: disc && disc.options.map(o => o.name), giant: at(T, 1, 'Hill Giant'), wurm: at(T, 0, 'Craw Wurm'), refused: refusals(A) });
}

{
  // The Gitrog Monster (the person's): at their upkeep they are asked to sacrifice a land instead; they give up the Forest
  // (not the Swamp), the Monster stays, and the land going to the graveyard draws them a card.
  let asked = null, which = null;
  const { T, A } = scenario(deckOf(['The Gitrog Monster', 'Forest'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', 'Forest', 'The Gitrog Monster'] }, 1: {} },
    { ask(p) {
        if (p.kind === 'yesno' && p.what === 'unless') { asked = p; return { yes: true }; }
        if (p.kind === 'choose' && p.what === 'sacrifice') { which = p; const f = p.options.find(o => o.name === 'Forest'); return f ? { choose: [f.key] } : null; }
        return null; } }, { maxTurns: 1 });
  check('The Gitrog Monster (the person\'s): asked at upkeep, they sacrifice the Forest; the Monster stays', !!asked && !!which && at(T, 0, 'The Gitrog Monster') === 'battlefield' && at(T, 0, 'Forest') === 'graveyard' && at(T, 0, 'Swamp') === 'battlefield',
    { asked: !!asked, which: which && which.options.map(o => o.name), gm: at(T, 0, 'The Gitrog Monster'), forest: at(T, 0, 'Forest'), refused: refusals(A) });
}

{
  // Ruthless Technomancer (the person's): they choose X=2, sacrifice both artifacts, and bring back the Grizzly Bears (power 2).
  let xAsk = null;
  const { T, A } = scenario(deckOf(['Ruthless Technomancer', 'Sol Ring', 'Mind Stone', 'Elvish Mystic', 'Grizzly Bears'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Ruthless Technomancer', 'Sol Ring', 'Mind Stone'], graveyard: ['Elvish Mystic', 'Grizzly Bears'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.rt) return null; const r = ctx.legal.find(a => a.type === 'activate' && /Ruthless Technomancer/.test(a.label) && /Sacrifice X/i.test(a.label)); if (!r) return null; A.rt = 1; return { type: 'activate', id: r.id }; },
      ask(p) {
        if (p.what === 'sacrifice_x') { xAsk = p; return { value: 2 }; }
        if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Grizzly Bears')) return { choose: [p.options.find(o => o.name === 'Grizzly Bears').key] };
        return null; } }, { maxTurns: 1 });
  check('Ruthless Technomancer (the person\'s): asked for X, X=2: both artifacts go and the Grizzly Bears return', !!xAsk && at(T, 0, 'Grizzly Bears') === 'battlefield' && at(T, 0, 'Sol Ring') === 'graveyard' && at(T, 0, 'Mind Stone') === 'graveyard',
    { xAsk: xAsk && [xAsk.min, xAsk.max], bears: at(T, 0, 'Grizzly Bears'), arts: [at(T, 0, 'Sol Ring'), at(T, 0, 'Mind Stone')], refused: refusals(A) });
}

{
  // Clavileño (the person's): they attack with Clavileño and the Vampire Nighthawk and pick the Nighthawk to become a Demon.
  let asked = null;
  const { T, A } = scenario(deckOf(['Clavileño, First of the Blessed', 'Vampire Nighthawk'], 'Plains'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Plains', 'Clavileño, First of the Blessed', 'Vampire Nighthawk'] }, 1: {} },
    { ask(p) {
        if (p.kind === 'attackers' && !asked) { const opp = p.defenders.find(d => d.kind === 'player'); return { attacks: p.attackers.map(a => ({ card: a.key, target: opp.key })) }; }
        if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Vampire Nighthawk')) { asked = p; return { choose: [p.options.find(o => o.name === 'Vampire Nighthawk').key] }; }
        return null; } }, { maxTurns: 1 });
  const g = T.games[0], vn = g.bf.find(o => o.def.name === 'Vampire Nighthawk'), cl = g.bf.find(o => o.def.name === 'Clavileño, First of the Blessed');
  const F = require('../engine2/sim/filter');
  check('Clavileño (the person\'s): attacking with two Vampires, asked which; the Nighthawk is a Demon, Clavileño is not', !!asked && asked.options.length === 2 && !!vn && F.hasSub(g, vn, 'demon') && !!cl && !F.hasSub(g, cl, 'demon'),
    { asked: asked && asked.options.map(o => o.name), refused: refusals(A) });
}

{
  // New Blood (the person's): they tap their Vampire Nighthawk, take the AI's Llanowar Elves, and pick Druid (not Elf) to
  // become Vampire.
  let asked = null;
  const { T, A } = scenario(deckOf(['New Blood', 'Vampire Nighthawk'], 'Swamp'), [deckOf(['Llanowar Elves'], 'Forest')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Vampire Nighthawk'], hand: ['New Blood'] }, 1: { battlefield: ['Llanowar Elves'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.nb) return null; A.nb = 1; return { type: 'cast', card: { name: 'New Blood' } }; },
      ask(p) {
        if (p.kind === 'choose' && p.what === 'targets' && p.options.some(o => o.name === 'Llanowar Elves')) return { choose: [p.options.find(o => o.name === 'Llanowar Elves').key] };
        if (p.kind === 'modes' && p.options.some(o => o.text === 'Druid')) { asked = p; return { modes: [p.options.find(o => o.text === 'Druid').index] }; }
        return null; } }, { maxTurns: 1 });
  const el = T.games[0].bf.find(o => o.def.name === 'Llanowar Elves');
  check('New Blood (the person\'s): the Elves are theirs, asked which type; Druid becomes Vampire (still an Elf)', !!asked && !!el && el.subSwap && el.subSwap.from === 'druid',
    { asked: asked && asked.options.map(o => o.text), el: !!el, swap: el && el.subSwap, refused: refusals(A) });
}

{
  // Volo (the person's): casting the Llanowar Elves, they are asked which type the Journal notes and pick Druid.
  let asked = null;
  const { T, A } = scenario(deckOf(['Volo, Itinerant Scholar', 'Llanowar Elves', 'Forest'], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Forest'], hand: ['Volo, Itinerant Scholar', 'Llanowar Elves'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null; if (!A.v) { A.v = 1; return { type: 'cast', card: { name: 'Volo, Itinerant Scholar' } }; } if (!A.e) { A.e = 1; return { type: 'cast', card: { name: 'Llanowar Elves' } }; } return null; },
      ask(p) { if (p.kind === 'modes' && /note which creature type/.test(p.text || '')) { asked = p; return { modes: [p.options.find(o => o.text === 'Druid').index] }; } return null; } }, { maxTurns: 1 });
  const jr = T.games[0].bf.find(o => o.def.name === "Volo's Journal");
  check('Volo (the person\'s): casting the Elves, asked Elf or Druid; the Journal notes Druid', !!asked && !!jr && (jr.noted || []).join() === 'druid', { asked: asked && asked.options.map(o => o.text), noted: jr && jr.noted, refused: refusals(A) });
}

{
  // Flame of Anor (the person's) with a Wizard: they may choose two modes — 5 to the AI's Hill Giant and destroy its Sol Ring.
  let asked = null;
  const { T, A } = scenario(deckOf(['Flame of Anor', 'Talrand, Sky Summoner', 'Island'], 'Mountain'), [deckOf(['Hill Giant', 'Sol Ring'], 'Island')],
    { 0: { battlefield: ['Mountain', 'Island', 'Mountain', 'Talrand, Sky Summoner'], hand: ['Flame of Anor'] }, 1: { battlefield: ['Hill Giant', 'Sol Ring'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.f) return null; A.f = 1; return { type: 'cast', card: { name: 'Flame of Anor' } }; },
      ask(p) { if (p.kind === 'modes' && !asked) { asked = p; return { modes: [1, 2] }; } return null; } }, { maxTurns: 1 });
  check('Flame of Anor (the person\'s): with Talrand, asked for one or two modes; both the Hill Giant and the Sol Ring go', !!asked && asked.min === 1 && asked.max === 2 && at(T, 1, 'Hill Giant') === 'graveyard' && at(T, 1, 'Sol Ring') === 'graveyard',
    { asked: asked && [asked.min, asked.max], giant: at(T, 1, 'Hill Giant'), ring: at(T, 1, 'Sol Ring'), refused: refusals(A) });
}

{
  // Flashback (the person's): they pick which graveyard card gains flashback (the Shock, not the Lightning Bolt), then cast it from there.
  let asked = null;
  const { T, A } = scenario(deckOf(['Flashback', 'Shock', 'Lightning Bolt'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ['Flashback'], graveyard: ['Shock', 'Lightning Bolt'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null;
        if (!A.f) { A.f = 1; return { type: 'cast', card: { name: 'Flashback' } }; }
        if (!A.s) { A.s = 1; return { type: 'cast', card: { name: 'Shock' }, mode: 'flashback', targets: ['player:1'] }; }
        return null; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'flashback') { asked = p; return { choose: [p.options.find(o => o.name === 'Shock').key] }; } return null; } }, { maxTurns: 1 });
  check('Flashback (the person\'s): asked which card; the Shock is cast from the graveyard and exiled, the Bolt stays', !!asked && asked.options.length === 2 && at(T, 0, 'Shock') === 'exile' && at(T, 0, 'Lightning Bolt') === 'graveyard' && T.games[1].you.life === 38,
    { asked: asked && asked.options.map(o => o.name), shock: at(T, 0, 'Shock'), life: T.games[1].you.life, refused: refusals(A) });
}

{
  // Animate Dead (the person's): its target, a creature card in a graveyard, is chosen as the Aura is cast — they pick the
  // AI's Craw Wurm over their own Hill Giant; the cast shows it as the target; nothing is asked again as it resolves.
  const asks = [];
  const { T, A } = scenario(deckOf(['Animate Dead', 'Hill Giant', 'Swamp'], 'Swamp'), [deckOf(['Craw Wurm'], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp'], hand: ['Animate Dead'], graveyard: ['Hill Giant'] }, 1: { graveyard: ['Craw Wurm'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Animate Dead' } }; },
      ask(p, A) {
        if (p.kind !== 'choose' || !(p.what === 'aura_host' || p.what === 'targets' || p.what === 'cards')) return null;
        asks.push({ what: p.what, at: A.ops.length, names: (p.options || []).map(o => o.name) });
        const o = (p.options || []).find(x => x.name === 'Craw Wurm');
        return o ? { choose: [o.key] } : null;
      } }, { maxTurns: 1 });
  const castAt = A.ops.findIndex(op => op.type === 'cast' && op.card && op.card.name === 'Animate Dead');
  const cast = A.ops[castAt];
  check("Animate Dead (the person's): asked for the creature card as it is cast (both graveyards offered), before the cast goes on the stack", asks.length === 1 && asks[0].at <= castAt && asks[0].names.includes('Craw Wurm') && asks[0].names.includes('Hill Giant'), { asks, castAt });
  check('…the cast shows the Craw Wurm as its target; it comes back under their control and nothing more is asked', !!cast && (cast.targets || []).some(t => t.name === 'Craw Wurm') && T.games[0].bf.some(o => o.def.name === 'Craw Wurm') && at(T, 0, 'Hill Giant') === 'graveyard' && asks.length === 1,
    { targets: cast && cast.targets, bf: T.games[0].bf.map(o => o.def.name), asks: asks.length, refused: refusals(A) });
}

{
  // Mind Rot (the person's): "target player" is asked as it is cast, shown on the cast, and that player discards.
  const asks = [];
  const { T, A } = scenario(deckOf(['Mind Rot', 'Swamp'], 'Swamp'), [deckOf(['Hill Giant', 'Llanowar Elves'], 'Island'), deckOf(['Craw Wurm', 'Sol Ring'], 'Forest')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp'], hand: ['Mind Rot'] }, 1: { hand: ['Hill Giant', 'Llanowar Elves'] }, 2: { hand: ['Craw Wurm', 'Sol Ring'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Mind Rot' } }; },
      ask(p, A) {
        if (p.kind !== 'choose' || p.what !== 'targets' || p.purpose !== 'player') return null;
        asks.push({ at: A.ops.length, keys: (p.options || []).map(o => o.key) });
        return { choose: ['player:2'] };
      } }, { maxTurns: 1 });
  const castAt = A.ops.findIndex(op => op.type === 'cast' && op.card && op.card.name === 'Mind Rot');
  const cast = A.ops[castAt];
  const h2 = T.games[2].you.hand.filter(o => ['Craw Wurm', 'Sol Ring'].includes(o.def.name)).length, h1 = T.games[1].you.hand.filter(o => ['Hill Giant', 'Llanowar Elves'].includes(o.def.name)).length;
  check("Mind Rot (the person's): asked which player as it is cast (themselves included), once", asks.length === 1 && asks[0].at <= castAt && asks[0].keys.includes('player:0') && asks[0].keys.includes('player:2'), { asks, castAt });
  check('…the cast shows that player as its target; that player discards two, the other none', !!cast && (cast.targets || []).some(t => t.key === 'player:2') && h2 === 0 && h1 === 2, { targets: cast && cast.targets, h1, h2, refused: refusals(A) });
}

// K2: buyback, replicate, entwine, fuse, awaken at the person's seat — each offered with the total it makes, chosen as the
// spell is cast, shown on the table (scripts/sim-playtest-k2-test.js is the kernel side).
{
  let TT = null, legal = null; const asks = [];
  const { A } = scenario(deckOf(['Capsize', 'Island'], 'Island'), deckOf(['Hill Giant'], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island', 'Island'], hand: ['Capsize'] }, 1: { battlefield: ['Island', 'Hill Giant'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; legal = ctx.legal.filter(a => a.card.name === 'Capsize'); return { type: 'cast', card: { name: 'Capsize' } }; },
      ask(p) { asks.push(p); if (p.kind === 'yesno' && p.what === 'buyback') return { yes: true }; if (p.kind === 'choose') { const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const g = TT.games[0], cap = [...g.you.hand, ...g.you.graveyard].find(o => o.def.name === 'Capsize');
  const bq = asks.find(p => p.what === 'buyback');
  check('Capsize: the action lists its buyback ({3}); the person is asked with the total ({4}{U}{U})', (legal || []).some(a => a.buyback === '{3}') && !!bq && /Total: \{4\}\{U\}\{U\}/.test(bq.text || ''), [legal && legal.map(a => a.buyback), bq && bq.text]);
  check('…paid: the Hill Giant is bounced and Capsize is back in the person\'s hand; the table says buyback was paid', cap && cap.zone === 'hand' && at(TT, 1, 'Hill Giant') === 'hand' && A.ops.some(op => /cast Capsize with buyback/.test(op.text || '')), [cap && cap.zone, at(TT, 1, 'Hill Giant'), A.ops.filter(op => op.type === 'cast').map(op => op.text)]);
}
{
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Pyromatics'], 'Mountain'), deckOf(['Hill Giant', 'Grizzly Bears'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Pyromatics'] }, 1: { battlefield: ['Island', 'Grizzly Bears'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; return { type: 'cast', card: { name: 'Pyromatics' } }; },
      ask(p) { asks.push(p); if (p.kind === 'number' && p.what === 'replicate') return { value: 2 }; if (p.kind === 'choose') { const o = p.options.find(x => x.name === 'Grizzly Bears'); if (o && !asks.some(q => q !== p && q.kind === 'choose' && q.picked === 'gb')) { p.picked = 'gb'; return { choose: [o.key] }; } const pl = p.options.find(x => /player:1|^P2|opponent/i.test(String(x.key) + ' ' + String(x.name))); return pl ? { choose: [pl.key] } : null; } return null; } }, { maxTurns: 1 });
  const rq = asks.find(p => p.what === 'replicate'), tq = asks.filter(p => p.kind === 'choose');
  const op1 = TT.games[1];
  check('Pyromatics: asked how many times to pay replicate ({1}{R}), up to 2 with six Mountains', !!rq && rq.max === 2, rq && [rq.min, rq.max, rq.text]);
  const gb = op1.bf.find(o => o.def.name === 'Grizzly Bears');
  check('…three target choices (the spell, then each copy as the replicate trigger resolves): 1 to Grizzly Bears, 2 to the opponent', tq.length === 3 && gb && A.ops.some(op => op.type === 'damage' && op.delta === 1 && /Grizzly Bears/.test(JSON.stringify(op.card || '') + (op.text || ''))) && op1.you.life === 38, [tq.length, gb && gb.damage, op1.you.life, tq.map(p => p.text)]);
  check('…the table says the replicate cost was paid twice', A.ops.some(op => /cast Pyromatics paying its replicate cost 2×/.test(op.text || '')), A.ops.filter(op => op.type === 'cast').map(op => op.text));
}
{
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Barbed Lightning'], 'Mountain'), deckOf(['Hill Giant'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Barbed Lightning'] }, 1: { battlefield: ['Island', 'Hill Giant'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; return { type: 'cast', card: { name: 'Barbed Lightning' } }; },
      ask(p) { asks.push(p); if (p.kind === 'yesno' && p.what === 'entwine') return { yes: true }; if (p.kind === 'choose') { const o = p.options.find(x => x.key === 'player:1') || p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const eq = asks.find(p => p.what === 'entwine');
  check('Barbed Lightning: asked to entwine for {2} more (total {4}{R}); no modes prompt once entwined', !!eq && /Total: \{4\}\{R\}/.test(eq.text || '') && !asks.some(p => p.kind === 'modes'), [eq && eq.text, asks.map(p => p.kind + ':' + p.what)]);
  const pq = asks.find(p => p.kind === 'choose' && p.options.some(o => o.key === 'player:1'));
  check('…the player-or-planeswalker mode offers players only (no creature)', !!pq && !pq.options.some(o => o.name === 'Hill Giant'), pq && pq.options.map(o => o.name));
  check('…both modes: the Giant takes 3 and dies, the opponent takes 3; the table says entwined', at(TT, 1, 'Hill Giant') === 'graveyard' && TT.games[1].you.life === 37 && A.ops.some(op => /cast Barbed Lightning entwined/.test(op.text || '')), [at(TT, 1, 'Hill Giant'), TT.games[1].you.life]);
}
{
  let TT = null, legal = null;
  const { A } = scenario(deckOf(['Wear // Tear', 'Plains'], 'Mountain'), deckOf(['Sol Ring', "Artist's Talent"], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Plains'], hand: ['Wear // Tear'] }, 1: { battlefield: ['Island', 'Sol Ring', "Artist's Talent"] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; legal = ctx.legal.filter(a => a.card.name === 'Wear // Tear'); return { type: 'cast', card: { name: 'Wear // Tear' }, mode: 'fuse' }; },
      ask(p) { return null; } }, { maxTurns: 1 });
  const fz = (legal || []).find(a => a.mode === 'fuse');
  check('Wear // Tear: offered fused (both halves) for {1}{R}{W}', !!fz && /fused: both halves/.test(fz.label) && /^\{1\}\{R\}\{W\}$|^\{1\}\{W\}\{R\}$/.test(fz.cost), (legal || []).map(a => a.label + ' ' + a.cost));
  check('…cast fused: Sol Ring and Artist\'s Talent are destroyed; the table says fused', at(TT, 1, 'Sol Ring') === 'graveyard' && at(TT, 1, "Artist's Talent") === 'graveyard' && A.ops.some(op => /cast Wear \/\/ Tear fused/.test(op.text || '')), [at(TT, 1, 'Sol Ring'), at(TT, 1, "Artist's Talent")]);
}
{
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Ruinous Path', 'Forest'], 'Swamp'), deckOf(['Hill Giant'], 'Island'),
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Forest'], hand: ['Ruinous Path'] }, 1: { battlefield: ['Island', 'Hill Giant'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; return { type: 'cast', card: { name: 'Ruinous Path' }, mode: 'awaken' }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.purpose === 'awaken') { const o = p.options.find(x => x.name === 'Forest'); return o ? { choose: [o.key] } : null; } if (p.kind === 'choose') { const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const g = TT.games[0], fo = g.bf.find(o => o.def.name === 'Forest');
  check('Ruinous Path for its awaken cost: the person picks the land (the Forest)', asks.some(p => p.purpose === 'awaken') && fo && (fo.counters || {})['+1/+1'] === 4, [asks.map(p => p.purpose || p.what), fo && fo.counters]);
  check('…the Forest is a 4/4 Elemental creature with haste, still a land; the Giant is destroyed; the table says awaken', fo && g.isCreature(fo) && g.isLandObj(fo) && g.chars(fo).power === 4 && g.chars(fo).keywords.has('haste') && at(TT, 1, 'Hill Giant') === 'graveyard' && A.ops.some(op => /cast Ruinous Path for its awaken cost/.test(op.text || '')), fo && [g.chars(fo), at(TT, 1, 'Hill Giant')]);
}
// K3: splice, cipher, casualty at the person's seat (scripts/sim-playtest-k3-test.js is the kernel side).
for (const c of require('./fixtures/playtest-cards-k3.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Splice: Glacial Ray cast with the other Glacial Ray spliced onto it; it stays in hand; each text's target chosen on cast.
  let TT = null, legal = null; const asks = [];
  const { A } = scenario(deckOf(['Glacial Ray', 'Glacial Ray'], 'Mountain'), deckOf(['Hill Giant'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Glacial Ray', 'Glacial Ray'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; legal = ctx.legal.filter(a => a.card.name === 'Glacial Ray'); return { type: 'cast', card: { name: 'Glacial Ray' } }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'splice') return { choose: p.options.map(o => o.key) }; if (p.kind === 'choose') { const o = p.options.find(x => x.key === 'player:1'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const g = TT.games[0], sq = asks.find(p => p.what === 'splice');
  check('Glacial Ray: the action lists the splice card; the person is asked which cards to splice (cost shown)', (legal || []).some(a => (a.splice || []).some(x => /Glacial Ray \(Splice onto Arcane \{1\}\{R\}\)/.test(x))) && !!sq && sq.min === 0 && /\{1\}\{R\}/.test(sq.text || ''), [legal && legal.map(a => a.splice), sq && sq.text]);
  check('…spliced: two target choices, 2 + 2 damage to the opponent; one Glacial Ray stays in hand; the table says it was spliced', asks.filter(p => p.kind === 'choose' && p.what !== 'splice').length === 2 && TT.games[1].you.life === 36 && g.you.hand.filter(o => o.def.name === 'Glacial Ray').length === 1 && A.ops.some(op => /cast Glacial Ray with Glacial Ray spliced onto it/.test(op.text || '')), [TT.games[1].you.life, g.you.hand.map(o => o.def.name), A.ops.filter(op => op.type === 'cast').map(op => op.text)]);
}
{
  // Cipher: Shadow Slice encoded on Serra Angel (the person picks); the Angel connects: the person may cast a copy.
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Shadow Slice', 'Serra Angel', 'Grizzly Bears'], 'Swamp'), deckOf([], 'Island'),
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Serra Angel', 'Grizzly Bears'], hand: ['Shadow Slice'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.r) { A.r = 1; return { type: 'cast', card: { name: 'Shadow Slice' } }; }
        if (A.r === 1) { A.r = 2; return { type: 'attack', attacks: [{ card: { name: 'Serra Angel' }, target: 'player:1' }] }; }
        return null; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'cipher') { const o = p.options.find(x => x.name === 'Serra Angel'); return { choose: [o.key] }; } if (p.kind === 'yesno' && p.what === 'may_cast') return { yes: true }; if (p.kind === 'choose') { const o = p.options.find(x => x.key === 'player:1'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const cq = asks.find(p => p.what === 'cipher'), mq = asks.find(p => p.what === 'may_cast');
  check('Shadow Slice: the person is asked which creature to encode it on (or none): both creatures offered', !!cq && cq.min === 0 && cq.options.some(o => o.name === 'Serra Angel') && cq.options.some(o => o.name === 'Grizzly Bears'), cq && [cq.min, cq.options.map(o => o.name)]);
  check('…Serra Angel deals combat damage: asked to cast a copy free; 3 + 4 + 3 = 10 life lost; the table shows the encoding and the copy', !!mq && TT.games[1].you.life === 30 && A.ops.some(op => /encoded on Serra Angel/.test(op.text || '')) && A.ops.some(op => /Shadow Slice without paying its mana cost/.test(op.text || '')), [TT.games[1].you.life, mq && mq.text, A.ops.filter(op => /Shadow Slice/.test(op.text || '')).map(op => op.text)]);
}
{
  // Casualty 2: Light 'Em Up. Only creatures with power 2 or greater are offered; the copy's target is chosen again.
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(["Light 'Em Up", 'Hill Giant', 'Raging Goblin'], 'Mountain'), deckOf(['Llanowar Elves', 'Ornithopter'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Hill Giant', 'Raging Goblin'], hand: ["Light 'Em Up"] }, 1: { battlefield: ['Island', 'Llanowar Elves', 'Ornithopter'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; return { type: 'cast', card: { name: "Light 'Em Up" } }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'casualty') { const o = p.options.find(x => x.name === 'Hill Giant'); return { choose: [o.key] }; }
        if (p.kind === 'choose') { const n = asks.filter(q => q.kind === 'choose' && q.what !== 'casualty').length; const o = p.options.find(x => x.name === (n === 1 ? 'Llanowar Elves' : 'Ornithopter')); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const kq = asks.find(p => p.what === 'casualty');
  check("Light 'Em Up: asked for casualty 2 — Hill Giant offered, Raging Goblin (power 1) not", !!kq && kq.min === 0 && kq.options.some(o => o.name === 'Hill Giant') && !kq.options.some(o => o.name === 'Raging Goblin'), kq && kq.options.map(o => o.name));
  check('…the Giant is sacrificed; the spell and its copy (new target) kill the Elves and the Ornithopter; the table says casualty', at(TT, 0, 'Hill Giant') === 'graveyard' && at(TT, 1, 'Llanowar Elves') === 'graveyard' && at(TT, 1, 'Ornithopter') === 'graveyard' && A.ops.some(op => /casualty paid/.test(op.text || '')), [at(TT, 0, 'Hill Giant'), at(TT, 1, 'Llanowar Elves'), at(TT, 1, 'Ornithopter'), asks.map(p => p.what)]);
}
{
  // Casualty with a creature of too little power named in the intent: refused, with the reason.
  const { A } = scenario(deckOf(["Light 'Em Up", 'Raging Goblin'], 'Mountain'), deckOf(['Llanowar Elves'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Raging Goblin'], hand: ["Light 'Em Up"] }, 1: { battlefield: ['Island', 'Llanowar Elves'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; return { type: 'cast', card: { name: "Light 'Em Up" }, casualty: { name: 'Raging Goblin' } }; },
      ask(p) { return null; } }, { maxTurns: 1 });
  check("Light 'Em Up with casualty naming Raging Goblin (power 1): refused, saying why", refusals(A).some(r => /casualty 2 needs a creature you control with power 2 or greater \(Raging Goblin has power 1\)/.test(r)), refusals(A));
}
// (F1 cards: the AI side of each is in scripts/sim-playtest-f1-test.js)
for (const c of require('./fixtures/playtest-cards-f1.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const two of [false, true]) {
  // Akrasan Squire (the person's): exalted triggers only when the person's creature attacks alone.
  const { T } = scenario(deckOf(['Akrasan Squire', 'Hill Giant', 'Llanowar Elves'], 'Plains'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Akrasan Squire', 'Hill Giant', 'Llanowar Elves'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.att) return null; A.att = true;
      return { type: 'attack', attacks: [{ card: { name: 'Hill Giant' }, target: 'player:1' }].concat(two ? [{ card: { name: 'Llanowar Elves' }, target: 'player:1' }] : []) }; } }, { maxTurns: 1 });
  check(`Akrasan Squire (the person's): ${two ? 'Giant and Elves attack: no exalted, 3 + 1 damage' : 'the Giant attacks alone: exalted +1/+1, 4 damage'}`, T.games[1].you.life === 40 - 4, T.games[1].you.life);
}
{
  // Twist Allegiance (the person's): "You and target opponent each gain control of all creatures the other controls until
  // end of turn. Untap those creatures. Those creatures gain haste until end of turn." The person picks the second opponent.
  const asks = [];
  const { T } = scenario(deckOf(['Twist Allegiance', 'Hill Giant'], 'Mountain'), [deckOf(['Llanowar Elves'], 'Forest'), deckOf(['Craw Wurm'], 'Forest')],
    { 0: { battlefield: ['Hill Giant', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Twist Allegiance'] }, 1: { battlefield: ['Llanowar Elves'] }, 2: { battlefield: ['Craw Wurm'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Twist Allegiance' } }; },
      ask(p) {
        if (p.kind !== 'choose' || p.what !== 'targets' || p.purpose !== 'player') return null;
        asks.push((p.options || []).map(o => o.key));
        return { choose: ['player:2'] };
      } }, { maxTurns: 1 });
  check("Twist Allegiance (the person's): asked which opponent; the Craw Wurm (theirs) was mine this turn and back with them after it; the Elves never moved",
    asks.length === 1 && asks[0].includes('player:1') && asks[0].includes('player:2') && T.games[2].bf.some(o => o.def.name === 'Craw Wurm') && T.games[0].bf.some(o => o.def.name === 'Hill Giant') && T.games[1].bf.some(o => o.def.name === 'Llanowar Elves')
    && T.log.some(l => /gain control of .*'s Craw Wurm until end of turn/.test(l.text || '')) && !T.log.some(l => /gain control of .*Llanowar Elves/.test(l.text || '')), { asks, log: T.log.map(l => l.text || '').filter(t => /Twist|control/.test(t)).slice(0, 6) });
}

// (KM1 cards: the AI side of each is in scripts/sim-playtest-km1-test.js)
for (const c of require('./fixtures/playtest-cards-km1.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Split second (702.61a): the person casts Sudden Shock and, while it is on the stack, grabs priority to cast Lightning
  // Bolt (an intent sent unasked): refused with the reason. Nothing could be done, so no priority window opened for it.
  let DD = null; const windows = [];
  const { A, T } = scenario(deckOf(['Sudden Shock', 'Lightning Bolt'], 'Mountain'), [deckOf(['Hill Giant'], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ['Sudden Shock', 'Lightning Bolt'] }, 1: { battlefield: ['Island', 'Hill Giant'] }, after(T, D) { DD = D; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1;
      DD.queue.push({ type: 'cast', card: { name: 'Lightning Bolt' }, targets: ['player:1'] });
      return { type: 'cast', card: { name: 'Sudden Shock' }, targets: ['player:1'] }; },
      ask(p) { if (p.kind === 'priority' && p.reason === 'stack' && p.card && p.card.name === 'Sudden Shock') windows.push(p.legal.map(a => a.label)); return null; } }, { maxTurns: 1 });
  const rs = refusals(A);
  check("Sudden Shock (the person's): Lightning Bolt cast while it is on the stack is refused, saying Sudden Shock has split second", rs.some(t => /Sudden Shock has split second/.test(t)), rs);
  check('…no priority window was opened over it (nothing could be done)', !windows.length, windows);
  check('…Sudden Shock resolves (2 damage); Lightning Bolt is still in hand', T.games[1].you.life === 38 && at(T, 0, 'Lightning Bolt') === 'hand', { life: T.games[1].you.life, bolt: at(T, 0, 'Lightning Bolt') });
}

{
  // Mentor (the person's Truefire Captain, 4 power): the person picks the target as the trigger goes on the stack —
  // offered the attacking Goblin and Giant (lesser power), they choose the Giant.
  const asks = [];
  const { T } = scenario(deckOf(['Truefire Captain', 'Raging Goblin', 'Hill Giant'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Truefire Captain', 'Raging Goblin', 'Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.att) return null; A.att = true;
      return { type: 'attack', attacks: ['Truefire Captain', 'Raging Goblin', 'Hill Giant'].map(n => ({ card: { name: n }, target: 'player:1' })) }; },
      ask(p) { if (p.kind !== 'choose' || p.purpose !== 'counters') return null; asks.push(p.options.map(o => o.name).sort().join(',')); const o = p.options.find(x => x.name === 'Hill Giant'); return { choose: [o.key] }; } }, { maxTurns: 1 });
  const hg = T.games[0].bf.find(o => o.def.name === 'Hill Giant');
  check("Truefire Captain (the person's): mentor asks for the target among the Goblin and the Giant; the Giant gets the counter (4 + 1 + 4 damage)",
    asks.length === 1 && asks[0] === 'Hill Giant,Raging Goblin' && (hg.counters || {})['+1/+1'] === 1 && T.games[1].you.life === 31, { asks, c: hg.counters, life: T.games[1].you.life });
}

// (EV1 cards: damage as trigger events; the AI side is in scripts/sim-playtest-ev1-test.js)
for (const c of require('./fixtures/playtest-cards-ev1.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // The Sensational She-Hulk (the person's): "Whenever a creature you control is dealt damage, you may have The Sensational
  // She-Hulk deal that much damage to any target. Do this only once each turn." The person Shocks their own Hill Giant twice:
  // the first time they decline, the second time they accept (the limit is on doing it) and aim the 2 damage at the opponent.
  const seen = [];
  const { T } = scenario(deckOf(['Jennifer Walters // The Sensational She-Hulk', 'Hill Giant', real('Shock', 2)], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Jennifer Walters // The Sensational She-Hulk', 'Hill Giant', 'Mountain', 'Mountain'], hand: ['Shock', 'Shock'] },
      after(T) { const g = T.games[0]; g.transform(g.bf.find(o => /Jennifer Walters/.test(o.def.name) || /She-Hulk/.test(o.def.name))); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null; A.c = (A.c || 0) + 1; if (A.c > 2) return null; return { type: 'cast', card: { name: 'Shock' } }; },
      ask(p, A) {
        if (p.kind === 'choose' && p.what === 'targets') {
          const giant = (p.options || []).find(x => x.name === 'Hill Giant'), opp = (p.options || []).find(x => x.key === 'player:1');
          const forShock = /^Shock:/.test(p.text || '');
          seen.push(forShock ? 'cast' : 'she-hulk-target');
          return { choose: [forShock && giant ? giant.key : opp ? opp.key : (p.options[0] || {}).key] };
        }
        if (p.kind === 'yesno' && /^may/.test(p.what || '')) { const n = seen.filter(x => x === 'may').length; seen.push('may'); return { yes: n >= 1 }; }
        return null;
      } }, { maxTurns: 1 });
  const g0 = T.games[0];
  check("The Sensational She-Hulk (the person's): targets chosen as each trigger goes on the stack, asked 'may' twice (declined, then accepted); 2 damage to the opponent once; the Giant died to the second Shock",
    seen.join() === 'cast,she-hulk-target,may,cast,she-hulk-target,may' && T.games[1].you.life === 38 && g0.you.graveyard.some(o => o.def.name === 'Hill Giant'), { seen, life: T.games[1].you.life, log: T.log.map(l => l.text || '').filter(t => /She-Hulk|Shock|damage/.test(t)).slice(0, 12) });
}

{
  // Enlist (the person's Coalition Warbrute): asked as it attacks; the person enlists Hill Giant (tapped, +3/+0).
  const asks = [];
  const { T } = scenario(deckOf(['Coalition Warbrute', 'Hill Giant'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Coalition Warbrute', 'Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.att) return null; A.att = true;
      return { type: 'attack', attacks: [{ card: { name: 'Coalition Warbrute' }, target: 'player:1' }] }; },
      ask(p) { if (p.kind !== 'choose' || p.what !== 'enlist') return null; asks.push(p.options.map(o => o.name).join(',')); return { choose: [p.options.find(o => o.name === 'Hill Giant').key] }; } }, { maxTurns: 1 });
  const hg = T.games[0].bf.find(o => o.def.name === 'Hill Giant');
  check("Coalition Warbrute (the person's): asked to enlist; Hill Giant enlisted (tapped), 6 trample damage", asks.length === 1 && asks[0] === 'Hill Giant' && hg.tapped && T.games[1].you.life === 34, { asks, tapped: hg.tapped, life: T.games[1].you.life });
}
{
  // Read ahead (the person's The Elder Dragon War): asked for the chapter; chapter III makes the Dragon and nothing else.
  const asks = [];
  const { T } = scenario(deckOf(['The Elder Dragon War', 'Hill Giant'], 'Mountain'), [deckOf(['Raging Goblin'], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain', 'Hill Giant'], hand: ['The Elder Dragon War'] }, 1: { battlefield: ['Raging Goblin'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'The Elder Dragon War' } }; },
      ask(p) { if (p.kind !== 'number' || p.what !== 'read_ahead') return null; asks.push([p.min, p.max]); return { value: 3 }; } }, { maxTurns: 1 });
  const g = T.games[0];
  check("The Elder Dragon War (the person's): asked for a chapter 1 to 3; chapter III: a 4/4 Dragon, no damage dealt", asks.length === 1 && asks[0][0] === 1 && asks[0][1] === 3 && g.bf.some(o => o.isToken && /Dragon/.test(o.def.name)) && at(T, 1, 'Raging Goblin') === 'battlefield' && T.games[1].you.life === 40,
    { asks, toks: g.bf.filter(o => o.isToken).map(o => o.def.name), gob: at(T, 1, 'Raging Goblin'), life: T.games[1].you.life });
}
{
  // Forbidden Orchard (the person's): "Whenever you tap this land for mana, target opponent creates a 1/1 colorless Spirit
  // creature token." Paying for Llanowar Elves taps it; the trigger goes on the stack and the person picks the second opponent.
  const asks = [];
  const { T } = scenario(deckOf(['Forbidden Orchard', 'Llanowar Elves'], 'Forest'), [deckOf([], 'Island'), deckOf([], 'Island')],
    { 0: { battlefield: ['Forbidden Orchard'], hand: ['Llanowar Elves'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Llanowar Elves' } }; },
      ask(p) {
        if (p.kind === 'choose' && (p.options || []).some(o => o.key === 'player:2')) { asks.push((p.options || []).map(o => o.key)); return { choose: ['player:2'] }; }
        return null;
      } }, { maxTurns: 1 });
  const sp = i => T.games[i].bf.filter(o => o.isToken && /Spirit/.test(o.def.name)).length;
  check("Forbidden Orchard (the person's): tapped to pay; asked which opponent (not themselves); that one gets a 1/1 Spirit",
    asks.length === 1 && !asks[0].includes('player:0') && sp(2) === 1 && sp(1) === 0 && T.games[0].bf.some(o => o.def.name === 'Llanowar Elves'), { asks, s1: sp(1), s2: sp(2) });
}

{
  // Minds Aglow (the person's): "Join forces — Starting with you, each player may pay any amount of mana. Each player draws X
  // cards, where X is the total amount of mana paid this way." The person has 4 lands left after casting it and pays 2;
  // the AI opponents pay nothing, so every player draws 2.
  let asked = null;
  const { T } = scenario(deckOf(['Minds Aglow'], 'Island'), [deckOf([], 'Forest'), deckOf([], 'Forest')],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island'], hand: ['Minds Aglow'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Minds Aglow' } }; },
      ask(p) { if (p.kind === 'number' && p.what === 'join_forces') { asked = p; return { value: 2 }; } return null; } }, { maxTurns: 1 });
  const me = T.games[0];
  check("Minds Aglow (the person's): asked how much mana to pay (0-4); pays 2; Minds Aglow resolved; two Islands still untapped",
    !!asked && asked.min === 0 && asked.max === 4 && me.you.graveyard.some(c => c.def.name === 'Minds Aglow') && me.bf.filter(o => o.def.name === 'Island' && !o.tapped).length === 2,
    { asked: asked && { min: asked.min, max: asked.max }, untapped: me.bf.filter(o => o.def.name === 'Island' && !o.tapped).length });
}

// (K7 cards: the AI side of each is in scripts/sim-playtest-k7-test.js)
for (const c of require('./fixtures/playtest-cards-k7.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Plot (702.170): the person plots Visage Bandit in their first main phase ({2}{U}, exiled face up), can't cast it that
  // turn, and casts it free on their next turn as a copy of their Hill Giant (asked which creature to copy).
  let TT = null; const asks = [], seen = {};
  const { A } = scenario(deckOf(['Visage Bandit', 'Hill Giant'], 'Island'), deckOf([], 'Forest'),
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Hill Giant'], hand: ['Visage Bandit'] }, 1: { battlefield: ['Forest'] }, after(T) { TT = T; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn') return null;
        const vb = ctx.legal.filter(a => a.card.name === 'Visage Bandit');
        if (ctx.round === 1 && ctx.phase === 'main1' && !A.p) { A.p = 1; seen.r1 = vb.map(a => [a.mode, a.label, a.cost, a.speed]); return { type: 'cast', card: { name: 'Visage Bandit' }, mode: 'plot_exile' }; }
        if (ctx.round === 1 && ctx.phase === 'main2' && !A.q) { A.q = 1; seen.r1b = vb.map(a => a.mode); return { type: 'cast', card: { name: 'Visage Bandit' }, mode: 'plot' }; }
        if (ctx.round === 2 && ctx.phase === 'main1' && !A.c) { A.c = 1; seen.r2 = vb.map(a => [a.mode, a.cost]); return { type: 'cast', card: { name: 'Visage Bandit' }, mode: 'plot' }; }
        return null; },
      ask(p) { asks.push(p); if (p.kind === 'choose') { const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 3 });
  check('Visage Bandit in hand with three lands ({3}{U} out of reach): offered only as "Plot" for {2}{U}, at sorcery speed', (seen.r1 || []).length === 1 && seen.r1[0][0] === 'plot_exile' && /^Plot Visage Bandit/.test(seen.r1[0][1]) && seen.r1[0][2] === '{2}{U}' && seen.r1[0][3] === 'sorcery', seen.r1);
  check('…plotted: not offered again that turn, and the cast attempt is refused with the reason', !(seen.r1b || []).length && refusals(A).some(r => /became plotted this turn: cast it on a later turn/.test(r)), [seen.r1b, refusals(A)]);
  check('…next turn: offered from exile for no mana; cast, the person picks Hill Giant to copy; it is a Shapeshifter Rogue Giant', (seen.r2 || []).some(x => x[0] === 'plot' && (x[1] === '' || x[1] === '{0}')) && asks.some(p => p.kind === 'choose' && p.options.some(o => o.name === 'Hill Giant'))
    && TT.games[0].bf.filter(o => o.def.name === 'Hill Giant').length === 2 && TT.games[0].bf.some(o => o.frontDef && o.frontDef.name === 'Visage Bandit' && o.def.subLc.includes('rogue')), [seen.r2, TT.games[0].bf.map(o => o.def.name), asks.map(p => p.kind + ':' + p.what)]);
  check('…the table said it was plotted', A.ops.some(op => /Visage Bandit becomes plotted/.test(op.text || '') || /plot Visage Bandit/.test(op.text || '')), A.ops.filter(op => /Visage/.test(op.text || '')).map(op => op.text));
}

{
  // Monstrosity X (701.37): the person activates Hydra Broodmaster ({X}{X}{G}) with five lands and is asked X (1–2);
  // they choose 1: one counter, one 1/1 Hydra. Activated again later: already monstrous, nothing.
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Hydra Broodmaster'], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Hydra Broodmaster'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || (A.n || 0) >= 2 || A.r === ctx.round) return null; A.r = ctx.round; A.n = (A.n || 0) + 1; const m = ctx.legal.find(a => /Monstrosity/.test(a.label)); return m ? { type: 'activate', id: m.id } : null; },
      ask(p) { asks.push(p); if (p.kind === 'x') return { value: 1 }; return null; } }, { maxTurns: 3 });
  const hb = TT.games[0].bf.find(o => o.def.name === 'Hydra Broodmaster'), hy = TT.games[0].bf.filter(o => o.isToken && o.def.name === 'Hydra');
  const xq = asks.find(p => p.kind === 'x');
  check('Hydra Broodmaster: the person is asked X (1–2) and picks 1: one +1/+1 counter, monstrous, one 1/1 Hydra token', !!xq && xq.max === 2 && hb && hb.monstrous && (hb.counters || {})['+1/+1'] === 1 && hy.length === 1 && TT.games[0].chars(hy[0]).power === 1, [xq && [xq.min, xq.max], hb && hb.counters, hy.length]);
  check('…activated again next turn: already monstrous, nothing more', hy.length === 1 && (hb.counters || {})['+1/+1'] === 1 && A.ops.some(op => /already monstrous/.test(op.text || '')), A.ops.filter(op => /monstrous/.test(op.text || '')).map(op => op.text));
}

for (const haste of [true, false]) {
  // Riot (702.136a): the person casts Zhur-Taa Goblin and is asked "+1/+1 counter or haste"; with haste it attacks at once.
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Zhur-Taa Goblin', 'Forest'], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Forest'], hand: ['Zhur-Taa Goblin'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.c) { A.c = 1; return { type: 'cast', card: { name: 'Zhur-Taa Goblin' } }; }
        if (!A.a) { A.a = 1; return { type: 'attack', attacks: [{ card: { name: 'Zhur-Taa Goblin' }, target: 'player:1' }] }; }
        return null; },
      ask(p) { asks.push(p); if (p.kind === 'yesno' && p.what === 'riot') return { yes: !haste }; return null; } }, { maxTurns: 1 });
  const rq = asks.find(p => p.what === 'riot'), zg = TT.games[0].bf.find(o => o.def.name === 'Zhur-Taa Goblin');
  check(`Zhur-Taa Goblin (the person's): asked riot; ${haste ? 'haste: it attacks this turn for 2' : '+1/+1 counter: a 3/3 that cannot attack this turn'}`, !!rq && !!zg && (haste ? TT.games[1].you.life === 38 : TT.games[1].you.life === 40 && (zg.counters || {})['+1/+1'] === 1), [rq && rq.text, TT.games[1].you.life, zg && zg.counters]);
}

for (const barg of [true, false]) {
  // Bargain (702.166): the person casts Candy Grapple at the opponent's Craw Wurm (6/4), is asked whether to bargain, and
  // (yes) picks Glorious Anthem over Ornithopter to sacrifice: -5/-5 kills the Wurm. (no) -3/-3: the Wurm lives, nothing sacrificed.
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Candy Grapple', 'Ornithopter', 'Glorious Anthem'], 'Swamp'), deckOf(['Craw Wurm'], 'Forest'),
    { 0: { battlefield: ['Swamp', 'Swamp', 'Ornithopter', 'Glorious Anthem'], hand: ['Candy Grapple'] }, 1: { battlefield: ['Forest', 'Craw Wurm'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Candy Grapple' }, targets: [{ name: 'Craw Wurm' }] }; },
      ask(p) { asks.push(p);
        if (p.kind === 'yesno' && p.what === 'bargain') return { yes: barg };
        if (p.kind === 'choose' && p.purpose === 'bargain') { const o = p.options.find(x => x.name === 'Glorious Anthem'); return o ? { choose: [o.key] } : null; }
        return null; } }, { maxTurns: 1 });
  const g = TT.games[0], wurm = TT.games[1].bf.some(o => o.def.name === 'Craw Wurm'), bq = asks.find(p => p.what === 'bargain'), pq = asks.find(p => p.purpose === 'bargain');
  if (barg) check('Candy Grapple (the person\'s): asked to bargain; yes; picks Glorious Anthem (Ornithopter offered too): the Anthem is sacrificed, the Wurm gets -5/-5 and dies', !!bq && !!pq && pq.options.some(o => o.name === 'Ornithopter') && g.you.graveyard.some(o => o.def.name === 'Glorious Anthem') && g.bf.some(o => o.def.name === 'Ornithopter') && !wurm, [!!bq, pq && pq.options.map(o => o.name), g.you.graveyard.map(o => o.def.name), wurm, refusals(A)]);
  else check('…no bargain: nothing sacrificed and the Wurm (6/4) survives -3/-3', !!bq && !pq && g.bf.some(o => o.def.name === 'Glorious Anthem') && wurm, [!!bq, g.you.graveyard.map(o => o.def.name), wurm, refusals(A)]);
}

// Sonnet A: the costs "Discard a card at random" and "Return a land you control to its owner's hand" at the person's seat
// (scripts/sim-playtest-sonnet-a-test.js is the kernel side).
for (const c of require('./fixtures/playtest-cards-sa.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Pyromancy (the person's): the random discard is part of the cost, not a prompt; its mana value is the damage.
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Pyromancy', 'Hill Giant', 'Shock', 'Llanowar Elves'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Pyromancy', 'Mountain', 'Mountain', 'Mountain'], hand: ['Hill Giant', 'Shock', 'Llanowar Elves'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; const a = ctx.legal.find(x => /Pyromancy: \{3\}, Discard a card at random/.test(x.label)); return a ? { type: 'activate', id: a.id, targets: ['player:1'] } : null; },
      ask(p) { asks.push(p); return null; } }, { maxTurns: 1 });
    const g = TT.games[0], gone = g.you.graveyard.map(o => o.def.name), mv = g.you.graveyard[0] ? g.you.graveyard[0].def.mv : -1;
  check('Pyromancy (the person\'s): one card of the hand is discarded at random as the cost, with no prompt for it', gone.length === 1 && g.you.hand.length === 3 && !asks.some(p => p.what === 'discard'), { gone, asks: asks.map(p => p.what), refused: refusals(A) });
  check('…the table shows it ("Pyromancy: discards X at random") and the damage equals that card\'s mana value', A.ops.some(op => new RegExp('Pyromancy: discards ' + gone[0] + ' at random').test(op.text || '')) && TT.games[1].you.life === 40 - mv, { life: TT.games[1].you.life, gone });
}
{
  // Meloku (the person's): asked which land to return (any of theirs, tapped or not); it goes to their hand; the Illusion arrives.
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Meloku the Clouded Mirror', 'Forest', 'Mountain'], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Meloku the Clouded Mirror', 'Island', 'Forest', 'Mountain'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; const a = ctx.legal.find(x => /Meloku the Clouded Mirror: \{1\}, Return a land/.test(x.label)); return a ? { type: 'activate', id: a.id } : null; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'return') { const o = p.options.find(x => x.name === 'Forest'); return { choose: [o.key] }; } return null; } }, { maxTurns: 1 });
  const g = TT.games[0], q = asks.find(p => p.what === 'return');
  check('Meloku (the person\'s): asked which land to return: all three lands offered, exactly one to pick', !!q && q.min === 1 && q.max === 1 && ['Island', 'Forest', 'Mountain'].every(n => q.options.some(o => o.name === n)), q && [q.min, q.max, q.options.map(o => o.name)]);
  check('…the Forest the person picked is back in their hand (the Island/Mountain stay), and a 1/1 flying Illusion appeared', g.you.hand.some(o => o.def.name === 'Forest') && g.bf.filter(o => o.def.isLand).map(o => o.def.name).sort().join() === 'Island,Mountain' && g.bf.some(o => o.isToken && o.def.name === 'Illusion'), { hand: g.you.hand.map(o => o.def.name), bf: g.bf.map(o => o.def.name) });
}
{
  // with one land there is nothing to choose: no prompt
  const asks = [];
  const { T } = scenario(deckOf(['Meloku the Clouded Mirror', 'Forest', 'Mountain'], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Meloku the Clouded Mirror', 'Island'] }, 1: { battlefield: ['Island'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; const a = ctx.legal.find(x => /Meloku the Clouded Mirror: \{1\}, Return a land/.test(x.label)); return a ? { type: 'activate', id: a.id } : null; },
      ask(p) { asks.push(p); return null; } }, { maxTurns: 1 });
  check('Meloku (the person\'s) with one land: it is the one returned (tapped for the {1} first): no prompt', !asks.some(p => p.what === 'return') && T.games[0].you.hand.some(o => o.def.name === 'Island') && T.games[0].bf.some(o => o.isToken), asks.map(p => p.what));
}
// (K7b cards: the AI side of each is in scripts/sim-playtest-k7b-test.js)
for (const c of require('./fixtures/playtest-cards-k7b.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Harmonize (702.180): Wild Ride in the person's graveyard, two Mountains, Hill Giant and Raging Goblin. Offered from the
  // graveyard; the person taps Hill Giant (power 3) for {4}{R} → {1}{R}, targets Raging Goblin; Wild Ride is exiled.
  let TT = null; const asks = [], seen = {};
  const { A } = scenario(deckOf(['Wild Ride', 'Hill Giant', 'Raging Goblin'], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Hill Giant', 'Raging Goblin'], graveyard: ['Wild Ride'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null;
        A.c = 1; seen.acts = ctx.legal.filter(a => a.card.name === 'Wild Ride').map(a => [a.mode, a.label, a.cost]);
        seen.pump = () => { const g0 = TT.games[0], gb = g0.bf.find(o => o.def.name === 'Raging Goblin'); return gb && [g0.chars(gb).power, g0.hasKw(gb, 'haste')]; };
        return { type: 'cast', card: { name: 'Wild Ride' }, mode: 'harmonize' }; },
      ask(p) { asks.push(p);
        if (p.kind === 'choose' && p.what === 'harmonize') { const o = p.options.find(x => x.name === 'Hill Giant'); return { choose: [o.key] }; }
        if (p.kind === 'choose') { const o = p.options.find(x => x.name === 'Raging Goblin'); if (o) { seen.tgt = 1; setTimeout(() => {}, 0); return { choose: [o.key] }; } }
        return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0], hg = g0.bf.find(o => o.def.name === 'Hill Giant'), wr = g0.you.exile.find(o => o.def.name === 'Wild Ride');
  const hq = asks.find(p => p.what === 'harmonize');
  check('Wild Ride offered from the graveyard as harmonize ({4}{R})', (seen.acts || []).some(a => a[0] === 'harmonize' && /harmonize/.test(a[1])), seen.acts);
  check('…the person is asked which creature to tap (none allowed), Hill Giant and Raging Goblin offered', !!hq && hq.min === 0 && hq.options.some(o => o.name === 'Hill Giant') && hq.options.some(o => o.name === 'Raging Goblin'), hq && [hq.min, hq.options.map(o => o.name)]);
  check('…Hill Giant tapped, {1}{R} paid (both Mountains), Wild Ride exiled', hg && hg.tapped && g0.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 2 && !!wr && !g0.you.graveyard.some(o => o.def.name === 'Wild Ride'), [hg && hg.tapped, g0.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length, !!wr]);
  check('…the table said so', A.ops.some(op => /harmonize\): taps Hill Giant/.test(op.text || '')) && A.ops.some(op => /Wild Ride is exiled instead/.test(op.text || '')), A.ops.filter(op => /Wild Ride/.test(op.text || '')).map(op => op.text));
}
{
  // Freerunning (702.173): the person attacks with Royal Assassin (an Assassin) in round 1; in the second main phase Eagle
  // Vision is offered for its freerunning cost {1}{U} (not before combat) and draws three.
  let TT = null; const seen = {};
  const { A } = scenario(deckOf(['Eagle Vision', 'Royal Assassin', 'Swamp'], 'Island'), deckOf([], 'Forest'),
    { 0: { battlefield: ['Island', 'Island', 'Royal Assassin'], hand: ['Eagle Vision'] }, 1: { battlefield: ['Forest'] }, after(T) { TT = T; for (const o of T.games[0].bf) o.sick = false; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1) return null;
        const ev = ctx.legal.filter(a => a.card.name === 'Eagle Vision').map(a => [a.mode, a.cost]);
        if (ctx.phase === 'main1' && !A.a) { A.a = 1; seen.before = ev; return { type: 'attack', attacks: [{ card: { name: 'Royal Assassin' }, target: 'player:1' }] }; }
        if (ctx.phase === 'main2' && !A.c) { A.c = 1; seen.after = ev; seen.h0 = TT.games[0].you.hand.length; return { type: 'cast', card: { name: 'Eagle Vision' }, mode: 'freerunning' }; }
        return null; },
      ask() { return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0];
  check('Eagle Vision: before combat damage only its mana cost is listed (no freerunning)', !(seen.before || []).some(a => a[0] === 'freerunning'), seen.before);
  check('…after Royal Assassin dealt combat damage: offered for freerunning {1}{U}', (seen.after || []).some(a => a[0] === 'freerunning' && a[1] === '{1}{U}'), seen.after);
  check('…cast: three cards drawn, Eagle Vision in the graveyard', g0.you.graveyard.some(o => o.def.name === 'Eagle Vision') && g0.you.hand.length === seen.h0 - 1 + 3, [g0.you.hand.length, seen.h0]);
}
{
  // Impending (702.176): the person casts Overlord of the Floodpits for {1}{U}{U} with three Islands: four time counters, not
  // a creature; it enters: draw two, then the person discards a card (asked).
  let TT = null; const asks = [], seen = {};
  const { A } = scenario(deckOf(['Overlord of the Floodpits', 'Hill Giant'], 'Island'), deckOf([], 'Forest'),
    { 0: { battlefield: ['Island', 'Island', 'Island'], hand: ['Overlord of the Floodpits', 'Hill Giant'] }, 1: { battlefield: ['Forest'] }, after(T) { TT = T; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null;
        A.c = 1; seen.acts = ctx.legal.filter(a => a.card.name === 'Overlord of the Floodpits').map(a => [a.mode, a.cost, a.label]);
        return { type: 'cast', card: { name: 'Overlord of the Floodpits' }, mode: 'impending' }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'discard') { const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0], ov = g0.bf.find(o => o.def.name === 'Overlord of the Floodpits');
  check('Overlord of the Floodpits offered for impending {1}{U}{U}', (seen.acts || []).some(a => a[0] === 'impending' && a[1] === '{1}{U}{U}'), seen.acts);
  check('…enters with time counters, not a creature (one comes off at the end step: 3 left)', ov && (ov.counters || {}).time === 3 && !g0.isCreature(ov), ov && [ov.counters, g0.isCreature(ov)]);
  check('…its enters trigger: the person discards Hill Giant after drawing two', asks.some(p => p.what === 'discard') && g0.you.graveyard.some(o => o.def.name === 'Hill Giant'), asks.map(p => p.kind + ':' + p.what));
}

// (W1 cards: ward; the AI side is in scripts/sim-playtest-w1-test.js)
// P51b: the person's seat picks what pays for delve, improvise and convoke (702.66 / 702.126 / 702.51): the cards exiled
// from the graveyard, the artifacts and creatures tapped (castable's picks are only the default).
for (const c of require('./fixtures/parts/p51b-cards.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const c of require('./fixtures/parts/cost.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
// "Equip abilities you activate that target this creature cost {3} less" (Fervent Champion; Game#equipHostCost): the person is
// asked which creature with each one's cost, and pays the cost of the one picked
{
  let TT = null, ask = null, legal = null;
  scenario(deckOf(['Loxodon Warhammer', 'Fervent Champion', 'Hill Giant'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Loxodon Warhammer', 'Fervent Champion', 'Hill Giant'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; legal = ctx.legal; const e = ctx.legal.find(a => /Loxodon Warhammer: Equip/.test(a.label)); return e ? { type: 'activate', id: e.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'attach') { ask = p; return { choose: [p.options.find(o => o.name === 'Hill Giant').key] }; } return null; } }, { maxTurns: 1 });
  const g = TT.games[0], lw = g.bf.find(o => o.def.name === 'Loxodon Warhammer');
  check('Loxodon Warhammer with Fervent Champion out: offered for {0}; asked which creature, each with its cost (Champion {0}, Hill Giant {3})', (legal || []).some(a => /Loxodon Warhammer: Equip/.test(a.label) && a.cost === '{0}') && !!ask && ask.options.length === 2 && /Fervent Champion \{0\}/.test(ask.text) && /Hill Giant \{3\}/.test(ask.text), [ask && ask.text, (legal || []).filter(a => /Warhammer/.test(a.label)).map(a => a.cost)]);
  check('…Hill Giant picked: it is equipped and the full {3} is paid (three Plains tapped)', lw && lw.attachedTo && lw.attachedTo.def.name === 'Hill Giant' && g.bf.filter(o => o.def.name === 'Plains' && o.tapped).length === 3, [lw && lw.attachedTo && lw.attachedTo.def.name, g.bf.filter(o => o.def.name === 'Plains' && o.tapped).length]);
}
// "costs {3} less if it targets a tapped creature" (Game#spellCost targetIf): the person may pay in full and target any creature
for (const full of [true, false]) {
  let TT = null; const asks = [];
  scenario(deckOf(['Luminous Rebuke'], 'Plains'), deckOf(['Serra Angel', 'Hill Giant'], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains'], hand: ['Luminous Rebuke'] }, 1: { battlefield: ['Island', 'Serra Angel', 'Hill Giant'] },
      after(T) { TT = T; T.games[1].bf.find(o => o.def.name === 'Hill Giant').tapped = true; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Luminous Rebuke' } }; },
      ask(p) { asks.push(p); if (p.kind === 'yesno' && p.what === 'full_cost') return { yes: full };
        if (p.kind === 'choose') { const o = p.options.find(x => x.name === 'Serra Angel') || p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const fq = asks.find(p => p.what === 'full_cost'), tq = asks.find(p => p.kind === 'choose');
  const names = tq ? tq.options.map(o => o.name) : [];
  if (full) check('Luminous Rebuke (the person\'s), Hill Giant tapped: asked to pay the full {4}{W}; yes: Serra Angel can be targeted and is destroyed', !!fq && /\{4\}\{W\}/.test(fq.text || '') && names.includes('Serra Angel') && at(TT, 1, 'Serra Angel') === 'graveyard', [fq && fq.text, names, at(TT, 1, 'Serra Angel')]);
  else check('…no: {1}{W}, only the tapped Hill Giant is offered, and it is destroyed', !!fq && !names.includes('Serra Angel') && at(TT, 1, 'Hill Giant') === 'graveyard' && at(TT, 1, 'Serra Angel') === 'battlefield', [names, at(TT, 1, 'Hill Giant'), at(TT, 1, 'Serra Angel')]);
}
// T32: Defiler of Faith's "you may pay 2 life" (601.2f-h): the person is asked as the spell is cast; yes takes one {W} off
for (const c of require('./fixtures/parts/t32-cards.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const pay of [true, false]) {
  let TT = null; const asks = [];
  scenario(deckOf(['Defiler of Faith', 'Serra Angel'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Defiler of Faith'], hand: ['Serra Angel'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Serra Angel' } }; },
      ask(p) { asks.push(p); if (p.kind === 'yesno' && p.what === 'defiler_life') return { yes: pay }; return null; } }, { maxTurns: 1 });
  const g = TT.games[0], q = asks.find(p => p.what === 'defiler_life'), tapped = g.bf.filter(o => o.def.name === 'Plains' && o.tapped).length;
  if (pay) check('Defiler of Faith (the person\'s), Serra Angel: asked to pay 2 life for {W} less; yes: 38 life, four Plains tapped', !!q && /Defiler of Faith: pay 2 life/.test(q.text || '') && g.you.life === 38 && tapped === 4 && at(TT, 0, 'Serra Angel') === 'battlefield', [q && q.text, g.you.life, tapped, at(TT, 0, 'Serra Angel')]);
  else check('…no: 40 life, five Plains tapped, Serra Angel cast', !!q && g.you.life === 40 && tapped === 5 && at(TT, 0, 'Serra Angel') === 'battlefield', [g.you.life, tapped, at(TT, 0, 'Serra Angel')]);
}
{
  // Treasure Cruise {7}{U} with one Island: the person exiles exactly the seven cards it names, keeping Llanowar Elves.
  let TT = null; const asks = [];
  const gy = ['Opt', 'Lightning Bolt', 'Divination', 'Thoughtcast', 'Murderous Cut', 'Dig Through Time', 'Temporal Trespass', 'Llanowar Elves'];
  scenario(deckOf(['Treasure Cruise'].concat(gy), 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: ['Island'], hand: ['Treasure Cruise'], graveyard: gy }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Treasure Cruise' } }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'exile' && p.purpose === 'delve') return { choose: p.options.filter(o => o.name !== 'Llanowar Elves').map(o => o.key) }; return null; } }, { maxTurns: 1 });
  const g = TT.games[0], q = asks.find(p => p.what === 'exile' && p.purpose === 'delve');
  check('Treasure Cruise (the person\'s, delve): asked which graveyard cards to exile, all eight offered, up to seven, none required', !!q && q.min === 0 && q.max === 7 && q.options.length === 8, q && [q.min, q.max, q.options.length]);
  check('…the seven named are exiled, Llanowar Elves stays, Treasure Cruise resolved (three cards drawn)', g.you.graveyard.some(o => o.def.name === 'Llanowar Elves') && gy.filter(n => n !== 'Llanowar Elves').every(n => g.you.exile.some(o => o.def.name === n)) && g.you.graveyard.some(o => o.def.name === 'Treasure Cruise') && g.you.hand.length >= 3,
    { gy: g.you.graveyard.map(o => o.def.name), ex: g.you.exile.map(o => o.def.name), hand: g.you.hand.length });
}
{
  // Stoke the Flames {2}{R}{R} with one Mountain: the person taps Hill Giant (red: pays {R}), Savannah Lions and a summoning-sick
  // Llanowar Elves ({1} each); the untapped Memnite (an artifact creature) is not tapped.
  let TT = null; const asks = [];
  scenario(deckOf(['Stoke the Flames', 'Hill Giant', 'Savannah Lions', 'Llanowar Elves', 'Memnite'], 'Mountain'), deckOf(['Hill Giant'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Hill Giant', 'Savannah Lions', 'Llanowar Elves', 'Memnite'], hand: ['Stoke the Flames'] }, 1: { battlefield: ['Island'] },
      after(T) { TT = T; const g = T.games[0]; g.bf.find(o => o.def.name === 'Llanowar Elves').sick = true; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Stoke the Flames' }, targets: ['player:1'] }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'tap' && p.purpose === 'convoke') return { choose: p.options.filter(o => ['Hill Giant', 'Savannah Lions', 'Llanowar Elves'].includes(o.name)).map(o => o.key) }; return null; } }, { maxTurns: 1 });
  const g = TT.games[0], q = asks.find(p => p.what === 'tap' && p.purpose === 'convoke'), tp = n => g.bf.find(o => o.def.name === n).tapped;
  check('Stoke the Flames (the person\'s, convoke): asked which creatures to tap, the four untapped creatures offered (a summoning-sick one too)', !!q && q.min === 0 && ['Hill Giant', 'Savannah Lions', 'Llanowar Elves', 'Memnite'].every(n => q.options.some(o => o.name === n)), q && q.options.map(o => o.name));
  check('…Hill Giant, Savannah Lions and the sick Llanowar Elves tapped, Memnite untapped, the Mountain paid the other {R}; 4 damage to the AI', tp('Hill Giant') && tp('Savannah Lions') && tp('Llanowar Elves') && !tp('Memnite') && tp('Mountain') && g.table.games[1].you.life === 36,
    { t: ['Hill Giant', 'Savannah Lions', 'Llanowar Elves', 'Memnite', 'Mountain'].map(tp), life: g.table.games[1].you.life });
}
{
  // Bottle-Cap Blast {4}{R} (improvise) with one Mountain: the person taps the four artifacts it names (Thought Monitor stays
  // untapped); Hill Giant is not an artifact and is not offered.
  let TT = null; const asks = [];
  scenario(deckOf(['Bottle-Cap Blast', 'Ornithopter', 'Bonesplitter', 'Memnite', 'Frogmite', 'Thought Monitor', 'Hill Giant'], 'Mountain'), deckOf(['Hill Giant'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Ornithopter', 'Bonesplitter', 'Memnite', 'Frogmite', 'Thought Monitor', 'Hill Giant'], hand: ['Bottle-Cap Blast'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Bottle-Cap Blast' }, targets: ['player:1'] }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'tap' && p.purpose === 'improvise') return { choose: p.options.filter(o => o.name !== 'Thought Monitor').map(o => o.key) }; return null; } }, { maxTurns: 1 });
  const g = TT.games[0], q = asks.find(p => p.what === 'tap' && p.purpose === 'improvise'), tp = n => g.bf.find(o => o.def.name === n).tapped;
  check('Bottle-Cap Blast (the person\'s, improvise): asked which artifacts to tap, only artifacts offered (not Hill Giant)', !!q && q.min === 0 && q.options.length === 5 && !q.options.some(o => o.name === 'Hill Giant'), q && q.options.map(o => o.name));
  check('…Ornithopter, Bonesplitter, Memnite and Frogmite tapped, Thought Monitor untapped; 5 damage to the AI', tp('Ornithopter') && tp('Bonesplitter') && tp('Memnite') && tp('Frogmite') && !tp('Thought Monitor') && g.table.games[1].you.life === 35,
    { t: ['Bonesplitter', 'Memnite', 'Frogmite', 'Thought Monitor'].map(tp), life: g.table.games[1].you.life });
}
for (const c of require('./fixtures/playtest-cards-w1.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const pay of [true, false]) {
  // Ward—Pay 3 life (Sedgemoor Witch, the AI's): the person casts Swords to Plowshares at it; the ward trigger goes on the
  // stack; the person is asked "pay 3 life?" and pays (the Witch is exiled, 3 life lost) or does not (Swords is countered).
  let asked = null, tprompt = null, TT = null, life = null;
  const { A } = scenario(deckOf(['Swords to Plowshares', 'Hill Giant'], 'Plains'), deckOf(['Sedgemoor Witch'], 'Swamp'),
    { 0: { battlefield: ['Plains', 'Hill Giant'], hand: ['Swords to Plowshares'] }, 1: { battlefield: ['Sedgemoor Witch'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Swords to Plowshares' } }; }
        if (ctx.round === 1 && A.c && life === null && TT && !TT.stack.length) life = TT.games[0].you.life;
        return null; },
      ask(p) { if (p.what === 'targets') { tprompt = p; const o = p.options.find(x => /Sedgemoor Witch/.test(x.name)); return o ? { choose: [o.key] } : null; } if (p.what === 'ward') { asked = p; return { yes: pay }; } return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0];
  check(`Sedgemoor Witch (Ward—Pay 3 life): the person is asked to pay 3 life (${pay ? 'pays: Witch exiled, 40 → 37' : 'declines: Swords countered'})`,
    !!asked && /3 life/.test(asked.text) && (pay ? at(TT, 1, 'Sedgemoor Witch') === 'exile' && life === 37 : at(TT, 1, 'Sedgemoor Witch') === 'battlefield' && life === 40) && at(TT, 0, 'Swords to Plowshares') === 'graveyard',
    { asked: asked && asked.text, w: at(TT, 1, 'Sedgemoor Witch'), life });
  if (pay) check('…the target prompt said "ward: Pay 3 life" beside the Witch', !!tprompt && tprompt.options.some(o => /Sedgemoor Witch \(ward: Pay 3 life\)/.test(o.name)), tprompt && tprompt.options.map(o => o.name));
}
{
  // Ward—Discard a card or pay {2} (Titania, the AI's): the person picks how to pay (discard Hill Giant) from a list.
  let asked = null, TT = null;
  const { A } = scenario(deckOf(['Swords to Plowshares', 'Hill Giant'], 'Plains'), deckOf(['Titania, Rugged Rumbler'], 'Forest'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains'], hand: ['Swords to Plowshares', 'Hill Giant'] }, 1: { battlefield: ['Titania, Rugged Rumbler'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Swords to Plowshares' } }; } return null; },
      ask(p) { if (p.what === 'targets') { const o = p.options.find(x => /Titania/.test(x.name)); return o ? { choose: [o.key] } : null; }
        if (p.what === 'ward') { asked = p; const i = (p.options || []).findIndex(o => /discard/.test(o.text)); return { modes: [i] }; }
        if (p.what === 'discard') { const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  check('Titania (Ward—Discard a card or pay {2}): the person chooses "discard a card"; Hill Giant discarded, Titania exiled, no extra mana spent',
    !!asked && asked.options.length === 3 && at(TT, 0, 'Hill Giant') === 'graveyard' && at(TT, 1, 'Titania, Rugged Rumbler') === 'exile' && TT.games[0].bf.filter(o => o.def.name === 'Plains' && o.tapped).length === 1,
    { opts: asked && asked.options.map(o => o.text), hg: at(TT, 0, 'Hill Giant'), ti: at(TT, 1, 'Titania, Rugged Rumbler') });
}

{
  // Role tokens (Witch's Mark, the person's): "Create a Wicked Role token attached to up to one target creature you control."
  // The person is asked which creature as the spell is cast, and picks Grizzly Bears over the AI's default (Hill Giant).
  let tp = null, TT = null;
  scenario(deckOf(["Witch's Mark", 'Hill Giant', 'Grizzly Bears'], 'Mountain'), deckOf(['Grizzly Bears'], 'Forest'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Hill Giant', 'Grizzly Bears'], hand: ["Witch's Mark"] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: "Witch's Mark" } }; } return null; },
      ask(p) { if (p.what === 'targets' && !tp) { tp = p; const o = p.options.find(x => /Grizzly Bears/.test(x.name)); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0], role = g0.bf.find(o => o.def.role === 'wicked'), host = role && role.attachedTo;
  check("Witch's Mark (the person's): asked which creature gets the Wicked Role (Hill Giant and Grizzly Bears offered); picks Grizzly Bears: a 3/3 with the Role",
    !!tp && tp.options.length === 2 && !!host && host.def.name === 'Grizzly Bears' && g0.chars(host).power === 3, { opts: tp && tp.options.map(o => o.name), host: host && host.def.name });
}

// (EV2 cards: blocks as trigger events; the AI side is in scripts/sim-playtest-ev2-test.js)
for (const c of require('./fixtures/playtest-cards-ev2.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Grazilaxx (the person's): "Whenever a creature you control becomes blocked, you may return it to its owner's hand." The AI
  // blocks the person's Hill Giant with Wall of Stone; the person is asked and says yes: the Giant goes back to hand.
  const asks = [];
  const { T } = scenario(deckOf(['Grazilaxx, Illithid Scholar', 'Hill Giant'], 'Island'), [deckOf(['Wall of Stone'], 'Mountain')],
    { 0: { battlefield: ['Grazilaxx, Illithid Scholar', 'Hill Giant'] }, 1: { battlefield: ['Wall of Stone'] },
      after(T) { T.games[1].pilot.chooseBlocks = (g, atts) => new Map(atts.filter(a => a.def.name === 'Hill Giant').map(a => [a, g.bf.filter(o => o.def.name === 'Wall of Stone')])); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.att) return null; A.att = true;
      return { type: 'attack', attacks: [{ card: { name: 'Hill Giant' }, target: 'player:1' }] }; },
      ask(p) { if (p.kind === 'yesno' && /^may/.test(p.what || '')) { asks.push(p.text); return { yes: true }; } return null; } }, { maxTurns: 1 });
  check("Grazilaxx (the person's): Hill Giant becomes blocked; the person is asked 'may return it' and accepts: it is in hand",
    asks.length === 1 && at(T, 0, 'Hill Giant') === 'hand', { asks, z: at(T, 0, 'Hill Giant') });
}
{
  // Goblin Cadets (the person's), two opponents: "Whenever this creature blocks or becomes blocked, target opponent gains
  // control of it." Seat 1 blocks it; the person chooses the target opponent (seat 2), who gains control of it.
  const asks = [];
  const { T } = scenario(deckOf(['Goblin Cadets'], 'Mountain'), [deckOf(['Wall of Stone'], 'Mountain'), deckOf([], 'Island')],
    { 0: { battlefield: ['Goblin Cadets'] }, 1: { battlefield: ['Wall of Stone'] },
      after(T) { T.games[1].pilot.chooseBlocks = (g, atts) => new Map(atts.map(a => [a, g.bf.filter(o => o.def.name === 'Wall of Stone')])); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.att) return null; A.att = true;
      return { type: 'attack', attacks: [{ card: { name: 'Goblin Cadets' }, target: 'player:1' }] }; },
      ask(p) {
        if (p.kind === 'choose' && (p.options || []).some(o => o.key === 'player:2')) { asks.push(p.options.map(o => o.key).join(',')); return { choose: ['player:2'] }; }
        return null; } }, { maxTurns: 1 });
  check("Goblin Cadets (the person's): blocked by seat 1, the person picks the target opponent (seat 2), who gains control of it",
    asks.length === 1 && T.games[2].bf.some(o => o.def.name === 'Goblin Cadets') && !T.games[0].bf.some(o => o.def.name === 'Goblin Cadets'), { asks, s2: T.games[2].bf.map(o => o.def.name) });
}
{
  // Vulturous Aven (the person's): "Exploit. When this creature exploits a creature, you draw two cards and you lose 2 life."
  // As exploit resolves the person is asked which creature to sacrifice (or none) and picks Memnite over Hill Giant.
  const asks = [];
  const { T } = scenario(deckOf(['Vulturous Aven', 'Memnite', 'Hill Giant'], 'Swamp'), [deckOf([], 'Mountain')],
    { 0: { battlefield: ['Memnite', 'Hill Giant', 'Swamp', 'Swamp', 'Swamp', 'Swamp'], hand: ['Vulturous Aven'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.cast) return null; A.cast = true; return { type: 'cast', card: { name: 'Vulturous Aven' } }; },
      ask(p) {
        if (p.kind === 'choose' && p.what === 'exploit') { asks.push(p.options.map(o => o.name).sort().join(',') + ' min ' + p.min); return { choose: [p.options.find(o => o.name === 'Memnite').key] }; }
        return null; } }, { maxTurns: 1 });
  const g0 = T.games[0];
  check("Vulturous Aven (the person's): asked which creature to exploit (none allowed); Memnite sacrificed, Hill Giant stays; draws two, loses 2",
    asks.length === 1 && /Memnite/.test(asks[0]) && /Hill Giant/.test(asks[0]) && at(T, 0, 'Memnite') === 'graveyard' && at(T, 0, 'Hill Giant') === 'battlefield' && g0.you.life === 38,
    { asks, m: at(T, 0, 'Memnite'), life: g0.you.life });
}
{
  // Merfolk Branchwalker (the person's): "When this creature enters, it explores." A nonland card is revealed: the person is
  // asked whether it goes to the graveyard and says yes.
  const asks = [];
  const { T } = scenario(deckOf(['Merfolk Branchwalker', 'Hill Giant', 'Gray Ogre', 'Memnite'], 'Forest'), [deckOf([], 'Mountain')],
    { 0: { battlefield: ['Forest', 'Forest'], hand: ['Merfolk Branchwalker'], bottom: ['Forest'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.cast) return null; A.cast = true; return { type: 'cast', card: { name: 'Merfolk Branchwalker' } }; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'explore') { asks.push(p.text); return { yes: true }; } return null; } }, { maxTurns: 1 });
  const g0 = T.games[0], mb = g0.bf.find(o => o.def.name === 'Merfolk Branchwalker');
  check("Merfolk Branchwalker (the person's): explores a nonland card; the person is asked and puts it into the graveyard; a +1/+1 counter",
    asks.length === 1 && !!mb && (mb.counters || {})['+1/+1'] === 1 && g0.you.graveyard.some(o => ['Hill Giant', 'Gray Ogre', 'Memnite'].includes(o.def.name)), { asks, c: mb && mb.counters, gy: g0.you.graveyard.map(o => o.def.name) });
}
// (Sonnet audit fixes, EV2 step 6: Oboro Breezecaller / Moonbow Illusionist target any land, the person choosing)
{
  // Oboro Breezecaller (the person's): "{2}, Return a land you control to its owner's hand: Untap target land." Every land on
  // the battlefield is offered (the opponent's, untapped ones too); the person untaps the opponent's tapped Mountain.
  let q = null;
  const { T } = scenario(deckOf(['Oboro Breezecaller'], 'Island'), [deckOf([], 'Mountain')],
    { 0: { battlefield: ['Oboro Breezecaller', 'Island', 'Island', 'Island'] }, 1: { battlefield: ['Mountain', 'Mountain'] },
      after(T) { T.games[1].bf.find(o => o.def.name === 'Mountain').tapped = true; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; const a = ctx.legal.find(x => /Oboro Breezecaller/.test(x.label) && /Untap/i.test(x.label)); return a ? { type: 'activate', id: a.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'untap') { q = p; const o = p.options.find(x => x.name === 'Mountain' && x.tapped) || p.options.find(x => x.name === 'Mountain'); return { choose: [o.key] }; } return null; } }, { maxTurns: 1 });
  const ms = T.games[1].bf.filter(o => o.def.name === 'Mountain');
  check("Oboro Breezecaller (the person's): asked among every land (the opponent's untapped one too); the opponent's Mountain is untapped",
    !!q && q.options.filter(o => o.name === 'Mountain').length === 2 && q.options.some(o => o.name === 'Island') && ms.every(o => !o.tapped), { opts: q && q.options.map(o => o.name), t: ms.map(o => o.tapped) });
}
{
  // Moonbow Illusionist (the person's): "{2}, Return a land you control to its owner's hand: Target land becomes the basic land
  // type of your choice until end of turn." The person is asked for the target among all lands and picks their own Island.
  let q = null;
  const { T } = scenario(deckOf(['Moonbow Illusionist'], 'Island'), [deckOf([], 'Mountain')],
    { 0: { battlefield: ['Moonbow Illusionist', 'Island', 'Island', 'Island', 'Island'] }, 1: { battlefield: ['Mountain'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; const a = ctx.legal.find(x => /Moonbow Illusionist/.test(x.label)); return a ? { type: 'activate', id: a.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'land_type') { q = p; return { choose: [p.options.find(x => x.name === 'Island').key] }; } return null; } }, { maxTurns: 1 });
  check("Moonbow Illusionist (the person's): asked for the target land among all lands (theirs and the opponent's); picks their own Island",
    !!q && q.options.some(o => o.name === 'Mountain') && q.options.some(o => o.name === 'Island') && T.games[1].bf.some(o => o.def.name === 'Mountain'), { opts: q && q.options.map(o => o.name) });
}

// (K7c cards: fabricate, squad, offspring, mobilize; the AI side is in scripts/sim-playtest-k7c-test.js)
for (const c of require('./fixtures/playtest-cards-k7c.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Squad (702.157): the person casts Imperial Hullbreachers with five Plains: asked how many times to pay squad {2} (0–1),
  // answers 1 → the card and one token copy. Offspring (702.175): Prosperous Bandit with four Mountains: asked yes/no, pays.
  let TT = null; const asks = [];
  scenario(deckOf(['Imperial Hullbreachers'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains'], hand: ['Imperial Hullbreachers'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Imperial Hullbreachers' } }; } return null; },
      ask(p) { asks.push(p); if (p.what === 'squad') return { value: 1 }; return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.what === 'squad'), hb = TT.games[0].bf.filter(o => o.def.name === 'Imperial Hullbreachers');
  check('Imperial Hullbreachers: the person is asked how many times to pay squad {2} (0 to 1)', !!q && q.kind === 'number' && q.min === 0 && q.max === 1, q && [q.kind, q.min, q.max]);
  check('…pays once: the card and one token copy, five Plains tapped', hb.length === 2 && hb.filter(o => o.isToken).length === 1 && TT.games[0].bf.filter(o => o.def.name === 'Plains' && o.tapped).length === 5, [hb.length, TT.games[0].bf.filter(o => o.def.name === 'Plains' && o.tapped).length]);
}
{
  let TT = null; const asks = [];
  scenario(deckOf(['Prosperous Bandit'], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Prosperous Bandit'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Prosperous Bandit' } }; } return null; },
      ask(p) { asks.push(p); if (p.what === 'offspring') return { yes: true }; return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.what === 'offspring'), g0 = TT.games[0], pb = g0.bf.filter(o => o.def.name === 'Prosperous Bandit'), tok = pb.find(o => o.isToken);
  check('Prosperous Bandit: the person is asked whether to pay offspring {1}; pays → a 1/1 token copy', !!q && q.kind === 'yesno' && pb.length === 2 && !!tok && g0.chars(tok).power === 1, [q && q.kind, pb.length]);
}
{
  // Fabricate (702.123): Weaponcraft Enthusiast — the AI would make Servos; the person chooses the two +1/+1 counters.
  let TT = null; const asks = [];
  scenario(deckOf(['Weaponcraft Enthusiast'], 'Swamp'), deckOf([], 'Island'),
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp'], hand: ['Weaponcraft Enthusiast'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Weaponcraft Enthusiast' } }; } return null; },
      ask(p) { asks.push(p); if (p.what === 'fabricate') return { yes: true }; return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.what === 'fabricate'), g0 = TT.games[0], we = g0.bf.find(o => o.def.name === 'Weaponcraft Enthusiast');
  check('Weaponcraft Enthusiast: the person is asked counters or Servos (default Servos), chooses counters → two +1/+1 counters, no Servo', !!q && q.kind === 'yesno' && q.default && q.default.yes === false && we && (we.counters || {})['+1/+1'] === 2 && !g0.bf.some(o => o.def.name === 'Servo'), [q && q.default, we && we.counters]);
}
{
  // Mobilize (702.181): the person attacks with Voice of Victory: two tapped and attacking Warriors; 3 damage; gone after the end step.
  let TT = null; const seen = {};
  scenario(deckOf(['Voice of Victory'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Voice of Victory'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; for (const o of T.games[0].bf) o.sick = false; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1) return null;
        if (ctx.phase === 'main1' && !A.a) { A.a = 1; seen.l0 = TT.games[1].you.life; return { type: 'attack', attacks: [{ card: { name: 'Voice of Victory' }, target: 'player:1' }] }; }
        if (ctx.phase === 'main2' && !A.m) { A.m = 1; seen.ws = TT.games[0].bf.filter(o => o.def.name === 'Warrior').length; seen.l1 = TT.games[1].you.life; }
        return null; },
      ask() { return null; } }, { maxTurns: 1 });
  check('Voice of Victory attacks: two Warriors, 1 + 1 + 1 damage', seen.ws === 2 && seen.l0 - seen.l1 === 3, seen);
  check('…sacrificed at the beginning of the next end step', !TT.games[0].bf.some(o => o.def.name === 'Warrior'), TT.games[0].bf.map(o => o.def.name));
}

{
  // Backup (702.165): the person casts Boon-Bringer Valkyrie with Hill Giant out; asked for the target as the trigger goes on
  // the stack, picks Hill Giant: a +1/+1 counter, flying, first strike and lifelink until end of turn.
  let TT = null; const asks = [], seen = {};
  scenario(deckOf(['Boon-Bringer Valkyrie', 'Hill Giant'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Hill Giant'], hand: ['Boon-Bringer Valkyrie'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1) return null;
        if (ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Boon-Bringer Valkyrie' } }; }
        if (A.c && !seen.kw && TT && !TT.stack.length) { const g0 = TT.games[0], hg = g0.bf.find(o => o.def.name === 'Hill Giant'); if (hg && (hg.counters || {})['+1/+1']) seen.kw = ['flying', 'first strike', 'lifelink'].filter(k => g0.hasKw(hg, k)); }
        return null; },
      ask(p) { asks.push(p); if (p.what === 'targets' && p.purpose === 'backup') { const o = p.options.find(x => /Hill Giant/.test(x.name)); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.purpose === 'backup'), g0 = TT.games[0], hg = g0.bf.find(o => o.def.name === 'Hill Giant');
  check('Boon-Bringer Valkyrie: the person picks the backup target (Hill Giant, the Valkyrie offered too)', !!q && q.options.some(o => /Boon-Bringer/.test(o.name)) && (hg.counters || {})['+1/+1'] === 1, [q && q.options.map(o => o.name), hg.counters]);
  check('…Hill Giant had flying, first strike and lifelink that turn', (seen.kw || []).length === 3, seen.kw);
}
{
  // Outlast (702.107): the person activates Salt Road Patrol's outlast {1}{W} in the first main phase: tapped, a +1/+1 counter.
  let TT = null; const seen = {};
  scenario(deckOf(['Salt Road Patrol'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Salt Road Patrol'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; for (const o of T.games[0].bf) o.sick = false; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null;
        const act = ctx.legal.find(a => a.card && a.card.name === 'Salt Road Patrol' && /outlast/i.test(a.label || a.text || ''));
        seen.act = act && (act.label || act.text); A.c = 1;
        return act ? { type: 'activate', id: act.id } : null; },
      ask() { return null; } }, { maxTurns: 1 });
  const sp = TT.games[0].bf.find(o => o.def.name === 'Salt Road Patrol');
  check('Salt Road Patrol: outlast offered to the person and activated — a +1/+1 counter', !!seen.act && (sp.counters || {})['+1/+1'] === 1, [seen.act, sp.counters]);
}

{
  // Partner with (702.124j): the person casts Lore Weaver; the target player is asked as the trigger goes on the stack (the
  // person picks themself), then whether to put Ley Weaver into their hand: yes.
  let TT = null; const asks = [];
  scenario(deckOf(['Lore Weaver', 'Ley Weaver'], 'Island'), deckOf([], 'Forest'),
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island'], hand: ['Lore Weaver'] }, 1: { battlefield: ['Forest'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Lore Weaver' } }; } return null; },
      ask(p) { asks.push(p);
        if (p.what === 'targets' && p.purpose === 'player') { const o = p.options.find(x => x.seat === 0) || p.options.find(x => /player:0/.test(x.key)); return o ? { choose: [o.key] } : null; }
        if (p.what === 'partner_with') return { yes: true }; return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0];
  check('Lore Weaver: the person chose the target player and took Ley Weaver from the library', asks.some(p => p.what === 'partner_with') && g0.you.hand.some(o => o.def.name === 'Ley Weaver'), [asks.map(p => p.what + ':' + (p.purpose || '')), g0.you.hand.map(o => o.def.name)]);
}

// (C2 cards, owner decks: Thranduil's Garden of Freyalise and Glissa Sunslayer; the AI side is in scripts/sim-playtest-c2-test.js)
for (const c of require('./fixtures/playtest-cards-c2.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const pay of [false, true]) {
  // "As this land enters, you may pay 3 life. If you don't, it enters tapped." The person plays Garden of Freyalise (the land
  // face of Disciple of Freyalise) and is asked; no → tapped at 40 life, yes → untapped at 37.
  let TT = null; const asks = [];
  scenario(deckOf(['Disciple of Freyalise // Garden of Freyalise'], 'Forest'), deckOf([], 'Island'),
    { 0: { hand: ['Disciple of Freyalise // Garden of Freyalise'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.p) return null; const a = ctx.legal.find(x => x.type === 'play_land' && x.id.endsWith(':back')); if (!a) return null; A.p = 1; return { type: 'play_land', id: a.id }; },
      ask(p) { asks.push(p); if (p.what === 'pay_life_untapped') return { yes: pay }; return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.what === 'pay_life_untapped'), gd = TT.games[0].bf.find(o => o.def.name === 'Garden of Freyalise');
  check(`Garden of Freyalise: the person is asked to pay 3 life; ${pay ? 'yes → untapped, 37 life' : 'no → tapped, 40 life'}`, !!q && q.kind === 'yesno' && !!gd && gd.tapped === !pay && TT.games[0].you.life === (pay ? 37 : 40), { q: !!q, gd: gd && gd.tapped, life: TT.games[0].you.life });
}
{
  // Glissa Sunslayer (the person's) hits a player: the person chooses the mode "Remove up to three counters from target
  // permanent", the target (the opponent's Ajani with 4 loyalty) and how many: 2 → Ajani at 2 loyalty.
  let TT = null, seenL = null; const asks = [];
  scenario(deckOf(['Glissa Sunslayer'], 'Forest'), deckOf(['Ajani, Caller of the Pride', 'Hill Giant'], 'Plains'),
    { 0: { battlefield: ['Forest', 'Glissa Sunslayer'] }, 1: { battlefield: ['Ajani, Caller of the Pride'] }, after(T) { TT = T; for (const o of T.games[0].bf) o.sick = false; const aj = T.games[1].bf.find(o => o.def.name === 'Ajani, Caller of the Pride'); aj.counters = { loyalty: 4 }; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1) return null;
        if (ctx.phase === 'main2' && !A.m) { A.m = 1; const o = TT.games[1].bf.find(x => x.def.name === 'Ajani, Caller of the Pride'); seenL = o && o.counters.loyalty; }
        if (ctx.phase !== 'main1' || A.a) return null; A.a = 1; return { type: 'attack', attacks: [{ card: { name: 'Glissa Sunslayer' }, target: 'player:1' }] }; },
      ask(p) {
        asks.push(p);
        if (p.kind === 'modes') return { modes: [2] };
        if (p.kind === 'choose' && p.purpose === 'remove_counter') { const o = p.options.find(x => x.name === 'Ajani, Caller of the Pride'); return o ? { choose: [o.key] } : null; }
        if (p.what === 'remove_counters') return { value: 2 };
        return null; } }, { maxTurns: 1 });
  const aj = TT.games[1].bf.find(o => o.def.name === 'Ajani, Caller of the Pride'), qn = asks.find(p => p.what === 'remove_counters'), qt = asks.find(p => p.kind === 'choose' && p.purpose === 'remove_counter');
  check('Glissa Sunslayer: the person picks the permanent (Ajani offered) and how many loyalty counters (0 to 3) → removes 2', !!qt && !!qn && qn.min === 0 && qn.max === 3 && seenL === 2, { qt: !!qt, qn: qn && [qn.min, qn.max], c: seenL, asked: asks.map(p => p.what || p.kind) });
}

// (K7d cards: Phyrexian mana, Skrelv, Slaughter the Strong, Transmutation Font, Fabrication Foundry; AI side in scripts/sim-playtest-k7d-test.js)
for (const c of require('./fixtures/playtest-cards-k7d.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Skrelv: the person activates it with a Plains untapped: asked {W/P} mana or 2 life (pays mana), the colour (red) as it
  // resolves, and the target among their other creatures (Hill Giant, not Savannah Lions).
  let TT = null, seenMods = null; const asks = [];
  scenario(deckOf(['Skrelv, Defector Mite', 'Hill Giant', 'Savannah Lions'], 'Plains'), deckOf(['Raging Goblin'], 'Mountain'),
    { 0: { battlefield: ['Plains', 'Skrelv, Defector Mite', 'Hill Giant', 'Savannah Lions'] }, 1: { battlefield: ['Mountain', 'Raging Goblin'] }, after(T) { TT = T; for (const o of T.games[0].bf) o.sick = false; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1) return null; if (A.did && !seenMods) { const h = TT.games[0].bf.find(o => o.def.name === 'Hill Giant'); if (h && (h.mods || []).length) seenMods = h.mods.slice(); } if (ctx.phase !== 'main1' || A.did) return null; A.did = true; const s = ctx.legal.find(a => /Skrelv/.test(a.label) && /Choose a color/i.test(a.label)); return s ? { type: 'activate', id: s.id } : null; },
      ask(p) { asks.push(p);
        if (p.what === 'phyrexian') return { yes: true };
        if (p.kind === 'modes' && p.options && p.options.some(o => o.text === 'red')) return { modes: [p.options.find(o => o.text === 'red').index] };
        if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Hill Giant')) return { choose: [p.options.find(o => o.name === 'Hill Giant').key] };
        return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0], hg = g0.bf.find(o => o.def.name === 'Hill Giant'), q = asks.find(p => p.what === 'phyrexian');
  check('Skrelv: the person is asked to pay {W/P} with {W} or 2 life; pays {W}: life unchanged', !!q && q.kind === 'yesno' && g0.you.life === 40, [q && q.kind, g0.you.life]);
  check('…asked the colour, and the target among their other creatures (Skrelv not offered)', asks.some(p => p.kind === 'modes' && p.options.some(o => o.text === 'red')) && asks.some(p => p.kind === 'choose' && p.options.some(o => o.name === 'Hill Giant') && !p.options.some(o => o.name === 'Skrelv, Defector Mite')), asks.map(p => p.kind + ':' + (p.what || '')));
  check('…Hill Giant gains toxic 1, hexproof from red, can\'t be blocked by red creatures this turn', !!seenMods && seenMods.some(m => m.toxicN === 1) && seenMods.some(m => m.hexFrom === 'R') && seenMods.some(m => m.noBlockColor === 'R'), seenMods);
}
{
  // Slaughter the Strong: the person keeps Hill Giant + Ornithopter (total power 3); the others are sacrificed. A pick over 4 is asked again.
  let TT = null; const asks = [];
  scenario(deckOf(['Slaughter the Strong', 'Hill Giant', 'Savannah Lions', 'Craw Wurm', 'Ornithopter'], 'Plains'), deckOf(['Raging Goblin'], 'Mountain'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Hill Giant', 'Savannah Lions', 'Craw Wurm', 'Ornithopter'], hand: ['Slaughter the Strong'] }, 1: { battlefield: ['Mountain', 'Raging Goblin'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Slaughter the Strong' } }; } return null; },
      ask(p) { asks.push(p); if (p.what === 'keep') { const k = n => p.options.find(o => o.name === n).key; return asks.filter(x => x.what === 'keep').length === 1 ? { choose: [k('Craw Wurm')] } : { choose: [k('Hill Giant'), k('Ornithopter')] }; } return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0], keeps = asks.filter(p => p.what === 'keep');
  check('Slaughter the Strong: the person chooses what to keep; Craw Wurm alone (power 6) is refused and asked again', keeps.length === 2, keeps.length);
  check('…keeps Hill Giant and Ornithopter (total power 3); Savannah Lions and Craw Wurm sacrificed; the opponent keeps Raging Goblin (power 1)', g0.bf.some(o => o.def.name === 'Hill Giant') && g0.bf.some(o => o.def.name === 'Ornithopter') && !g0.bf.some(o => o.def.name === 'Savannah Lions') && !g0.bf.some(o => o.def.name === 'Craw Wurm') && TT.games[1].bf.some(o => o.def.name === 'Raging Goblin'), g0.bf.map(o => o.def.name));
}
{
  // Transmutation Font: the person makes a Food (the choice asked as it resolves); then, with Blood, Clue, Clue, Food, sacrifices
  // three with different names (asked) to search for Sol Ring.
  let TT = null; const asks = [];
  scenario(deckOf(['Transmutation Font', 'Sol Ring'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Transmutation Font'] }, 1: { battlefield: ['Island'] },
      after(T) { TT = T; const g = T.games[0]; const { tokenDef } = require('../engine2/sim/cards'); for (const n of ['Blood', 'Clue', 'Clue']) g.createToken(tokenDef({ name: n, types: 'Artifact', predefined: true }), {}); } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.a) { A.a = 1; const s = ctx.legal.find(a => /Transmutation Font/.test(a.label) && /Blood token/.test(a.label)); return s ? { type: 'activate', id: s.id } : null; }
        if (!A.b && !TT.stack.length) { A.b = 1; const s = ctx.legal.find(a => /Transmutation Font/.test(a.label) && /Sacrifice three/.test(a.label)); return s ? { type: 'activate', id: s.id } : null; }
        return null; },
      ask(p) { asks.push(p);
        if (p.kind === 'modes' && p.options.some(o => /Food/.test(o.text))) { for (const o of TT.games[0].bf) if (o.def.name === 'Transmutation Font') o.tapped = false; return { modes: [p.options.find(o => /Food/.test(o.text)).index] }; }   // (untapped by hand for the second ability)
        if (p.what === 'sacrifice') { const ks = []; for (const n of ['Blood', 'Clue', 'Food']) ks.push(p.options.find(o => o.name === n && !ks.includes(o.key)).key); return { choose: ks }; }
        return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0];
  check('Transmutation Font: the person picks the token (Blood / Clue / Food named) and gets a Food', asks.some(p => p.kind === 'modes' && p.options.some(o => /Create a Food token/.test(o.text))), asks.map(p => p.kind + ':' + (p.what || '')));
  check('…then sacrifices Blood, Clue and Food (asked; one Clue left) and Sol Ring is put onto the battlefield', asks.some(p => p.what === 'sacrifice') && g0.bf.filter(o => o.isToken).map(o => o.def.name).join() === 'Clue' && g0.bf.some(o => o.def.name === 'Sol Ring'), g0.bf.map(o => o.def.name));
}
{
  // Fabrication Foundry: the person exiles Memnite and the Bauble (X = 0 + 1) and returns Sol Ring (mana value 1); Mind Stone (2) is out of reach.
  let TT = null; const asks = [];
  scenario(deckOf(['Fabrication Foundry', 'Memnite', "Wayfarer's Bauble", 'Mind Stone', 'Sol Ring'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Fabrication Foundry', 'Memnite', "Wayfarer's Bauble"], graveyard: ['Mind Stone', 'Sol Ring'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; const s = ctx.legal.find(a => /Fabrication Foundry/.test(a.label) && /Exile one or more/.test(a.label)); return s ? { type: 'activate', id: s.id } : null; },
      ask(p) { asks.push(p); if (p.what === 'exile') return { choose: p.options.filter(o => o.name === 'Memnite' || o.name === "Wayfarer's Bauble").map(o => o.key) }; return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0];
  check('Fabrication Foundry: the person chooses the artifacts to exile (Memnite + Bauble, X = 1) and returns Sol Ring (Mind Stone not offered)', asks.some(p => p.what === 'exile') && g0.bf.some(o => o.def.name === 'Sol Ring') && !g0.bf.some(o => o.def.name === 'Mind Stone') && g0.you.exile.length === 2, { bf: g0.bf.map(o => o.def.name), ex: g0.you.exile.map(o => o.def.name) });
}

{
  // Station (702.184): the person stations Galvanizing Sawship by tapping Hill Giant (asked: Hill Giant or Llanowar Elves);
  // three charge counters make it a 6/5 flier with haste (3+), and it attacks that turn.
  let TT = null; const asks = []; const seen = {};
  scenario(deckOf(['Galvanizing Sawship', 'Hill Giant', 'Llanowar Elves'], 'Mountain'), deckOf([], 'Island'),
    { 0: { battlefield: ['Mountain', 'Galvanizing Sawship', 'Hill Giant', 'Llanowar Elves'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1) return null;
        if (ctx.phase === 'main1' && !A.s) { A.s = 1; const s = ctx.legal.find(a => /Galvanizing Sawship/.test(a.label) && /Station/.test(a.label)); return s ? { type: 'activate', id: s.id } : null; }
        if (ctx.phase === 'main1' && A.s && !A.a && !TT.stack.length) { A.a = 1; const g0 = TT.games[0], gs = g0.bf.find(o => o.def.name === 'Galvanizing Sawship'); seen.c = (gs.counters || {}).charge; seen.cr = g0.isCreature(gs); seen.l0 = TT.games[1].you.life; return { type: 'attack', attacks: [{ card: { name: 'Galvanizing Sawship' }, target: 'player:1' }] }; }
        if (ctx.phase === 'main2' && !A.m) { A.m = 1; seen.l1 = TT.games[1].you.life; }
        return null; },
      ask(p) { asks.push(p); if (p.what === 'tap') return { choose: [p.options.find(o => o.name === 'Hill Giant').key] }; return null; } }, { maxTurns: 1 });
  check('Station: the person is asked which creature to tap (Hill Giant or Llanowar Elves; not the Sawship)', asks.some(p => p.what === 'tap' && p.options.length === 2 && !p.options.some(o => o.name === 'Galvanizing Sawship')), asks.map(p => p.what));
  check('…Hill Giant (power 3): three charge counters; at 3+ the Sawship is a creature and attacks with haste for 6', seen.c === 3 && seen.cr && seen.l0 - seen.l1 === 6, seen);
}

{
  // Craft (702.167): the person crafts Oteclan Landmark and picks the material: Mind Stone on the battlefield rather than the
  // default (Sol Ring in the graveyard). It returns as Oteclan Levitator.
  let TT = null; const asks = [];
  scenario(deckOf(['Oteclan Landmark', 'Sol Ring', 'Mind Stone'], 'Plains'), deckOf([], 'Island'),
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Oteclan Landmark', 'Mind Stone'], graveyard: ['Sol Ring'] }, 1: { battlefield: ['Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.did) return null; A.did = true; const s = ctx.legal.find(a => /Oteclan Landmark/.test(a.label) && /Craft/.test(a.label)); return s ? { type: 'activate', id: s.id } : null; },
      ask(p) { asks.push(p); if (p.what === 'craft') return { choose: [p.options.find(o => o.name === 'Mind Stone').key] }; return null; } }, { maxTurns: 1 });
  const g0 = TT.games[0], q = asks.find(p => p.what === 'craft');
  check('Craft: the person is asked for the material among their artifacts and graveyard (Sol Ring and Mind Stone offered)', !!q && q.options.some(o => o.name === 'Sol Ring') && q.options.some(o => o.name === 'Mind Stone'), q && q.options.map(o => o.name));
  check('…Mind Stone exiled, Sol Ring stays in the graveyard; Oteclan Levitator on the battlefield', g0.you.exile.some(o => o.def.name === 'Mind Stone') && g0.you.graveyard.some(o => o.def.name === 'Sol Ring') && g0.bf.some(o => o.def.name === 'Oteclan Levitator'), g0.bf.map(o => o.def.name));
}

// (H1 cards, owner decks: Helga's Starfall Invocation (gift) and Evendo, Waking Haven (station twice); AI side in scripts/sim-playtest-h1-test.js)
for (const c of require('./fixtures/playtest-cards-h1.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const promise of [true, false]) {
  // Gift (702.174): the person casts Starfall Invocation; asked to promise a gift and, yes, which opponent (three of them):
  // P2 is picked and draws a card first; all creatures die and the person's Craw Wurm comes back. No: nobody draws, nothing back.
  let TT = null, h0 = null; const asks = [];
  scenario(deckOf(['Starfall Invocation', 'Craw Wurm'], 'Plains'), [deckOf(['Hill Giant'], 'Island'), deckOf(['Serra Angel'], 'Island'), deckOf([], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Craw Wurm'], hand: ['Starfall Invocation'] }, 1: { battlefield: ['Hill Giant'] }, 2: { battlefield: ['Serra Angel'] }, 3: {},
      after(T) { TT = T; h0 = T.games.map(h => h.you.hand.length); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; h0 = TT.games.map(h => h.you.hand.length); return { type: 'cast', card: { name: 'Starfall Invocation' } }; },
      ask(p) { asks.push(p); if (p.what === 'gift') return { yes: promise }; if (p.kind === 'choose' && p.purpose === 'player') return { choose: ['player:2'] }; return null; } }, { maxTurns: 1 });
  const qg = asks.find(p => p.what === 'gift'), qp = asks.find(p => p.kind === 'choose' && p.purpose === 'player');
  const where = (i, n) => { const h = TT.games[i]; const o = h.bf.find(x => x.def.name === n) || h.you.graveyard.find(x => x.def.name === n); return o ? o.zone : null; };
  if (promise) {
    check('Starfall Invocation: the person is asked to promise a gift, then which of the three opponents', !!qg && qg.kind === 'yesno' && !!qp && qp.options.length === 3, { qg: !!qg, qp: qp && qp.options.map(o => o.name), asked: asks.map(p => p.what || p.kind) });
    check('…P2 (picked) draws a card, P1 and P3 do not; all creatures destroyed; the person\'s Craw Wurm returns', TT.games[2].you.hand.length === h0[2] + 1 && TT.games[1].you.hand.length === h0[1] && TT.games[3].you.hand.length === h0[3] && where(1, 'Hill Giant') === 'graveyard' && where(2, 'Serra Angel') === 'graveyard' && where(0, 'Craw Wurm') === 'battlefield',
      { hands: TT.games.map((h, i) => h.you.hand.length - h0[i]), giant: where(1, 'Hill Giant'), angel: where(2, 'Serra Angel'), wurm: where(0, 'Craw Wurm') });
  } else {
    check('Starfall Invocation, no gift: no opponent is asked for or draws; all creatures destroyed, Craw Wurm stays dead', !!qg && !qp && TT.games.slice(1).every((h, i) => h.you.hand.length === h0[i + 1]) && where(0, 'Craw Wurm') === 'graveyard' && where(2, 'Serra Angel') === 'graveyard',
      { qp: !!qp, hands: TT.games.map((h, i) => h.you.hand.length - h0[i]), wurm: where(0, 'Craw Wurm') });
  }
}
{
  // Station (702.184a) may be activated any number of times: the person stations Evendo with Hill Giant, then again with
  // Craw Wurm in the same main phase → 3 + 6 = 9 charge counters.
  let TT = null; const tapped = [];
  scenario(deckOf(['Evendo, Waking Haven', 'Hill Giant', 'Craw Wurm'], 'Forest'), deckOf([], 'Island'),
    { 0: { battlefield: ['Evendo, Waking Haven', 'Hill Giant', 'Craw Wurm'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || (A.n || 0) >= 2) return null; const a = ctx.legal.find(x => /Station/.test(x.label)); if (!a) return null; A.n = (A.n || 0) + 1; return { type: 'activate', id: a.id }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'tap') { const want = tapped.length ? 'Craw Wurm' : 'Hill Giant'; const o = p.options.find(x => x.name === want); tapped.push(want); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const ev = TT.games[0].bf.find(o => o.def.name === 'Evendo, Waking Haven');
  const tappedNow = TT.games[0].bf.filter(o => o.tapped && /Hill Giant|Craw Wurm/.test(o.def.name)).map(o => o.def.name);
  check('Evendo: the person stations twice in one turn (Hill Giant picked, then Craw Wurm, the only one left): 9 charge counters, both tapped', !!ev && ((ev.counters || {}).charge || 0) === 9 && tapped[0] === 'Hill Giant' && tappedNow.length === 2, { c: ev && ev.counters, tapped, tappedNow });
}

// (JY cards, the owner's Jyoti deck: where the person chooses — Rite of Replication's target and kicker and the legend rule,
// Copycrook's optional copy, Meneldor's "up to one", a storm copy's new target, Joint Exploration's "you may"; AI side and
// every sentence in scripts/sim-playtest-jy-test.js)
for (const c of require('./fixtures/playtest-cards-jy.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Rite of Replication, kicked, at the person's own legendary creature: every creature on the table is offered; five tokens;
  // then ONE legend-rule question among the six.
  let TT = null; const asks = [];
  scenario(deckOf(['Rite of Replication', 'Isamaru, Hound of Konda', 'Hill Giant'], 'Island'), deckOf(['Craw Wurm'], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island', 'Isamaru, Hound of Konda', 'Hill Giant'], hand: ['Rite of Replication'] }, 1: { battlefield: ['Craw Wurm'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; A.act = ctx.legal.find(x => x.card && x.card.name === 'Rite of Replication'); return { type: 'cast', card: { name: 'Rite of Replication' }, kick: true }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.purpose === 'copy') { const o = p.options.find(x => x.name === 'Isamaru, Hound of Konda'); return o ? { choose: [o.key] } : null; } if (p.what === 'legend') { return { choose: [p.options[p.options.length - 1].key] }; } return null; } }, { maxTurns: 1 });
  const qt = asks.find(p => p.kind === 'choose' && p.purpose === 'copy'), ql = asks.filter(p => p.what === 'legend');
  const dogs = TT.games[0].bf.filter(o => o.def.name === 'Isamaru, Hound of Konda');
  check('Rite of Replication: the person is asked which creature to copy — their own legendary one, their Hill Giant and the opponent\'s Craw Wurm are all offered, and one must be chosen', !!qt && ['Craw Wurm', 'Hill Giant', 'Isamaru, Hound of Konda'].every(n => qt.options.some(o => o.name === n)) && qt.min === 1, qt && { o: qt.options.map(o => o.name), min: qt.min });
  check('…kicked (nine mana): five tokens, then the legend rule asks once, among all six', ql.length === 1 && ql[0].options.length === 6 && /you control 6 Isamaru, Hound of Konda\. Keep which one\? \(the others go to the graveyard\)/.test(ql[0].text) && TT.games[0].bf.filter(o => o.def.isLand && o.tapped).length === 9, ql.map(p => p.text));
  check('…the one they picked (a token) is the one that stays; the card is in the graveyard', dogs.length === 1 && dogs[0].isToken === true && at(TT, 0, 'Isamaru, Hound of Konda') === 'battlefield' && TT.games[0].you.graveyard.some(o => o.def.name === 'Isamaru, Hound of Konda'), { n: dogs.length, tok: dogs[0] && dogs[0].isToken });
}
for (const copy of [true, false]) {
  // Copycrook: "You may … enter as a copy of any creature on the battlefield" — asked, any creature offered, none allowed.
  let TT = null; const asks = [];
  scenario(deckOf(['Copycrook', 'Hill Giant'], 'Island'), deckOf(['Craw Wurm'], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Hill Giant'], hand: ['Copycrook'] }, 1: { battlefield: ['Craw Wurm'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Copycrook' } }; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.purpose === 'copy') { const o = p.options.find(x => x.name === 'Craw Wurm'); return { choose: copy && o ? [o.key] : [] }; } return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.kind === 'choose' && p.purpose === 'copy');
  const cc = TT.games[0].bf.find(o => o.def.name === 'Craw Wurm');
  if (copy) check('Copycrook: the person is asked what to copy (may be nothing: min 0), an opponent\'s creature is offered; picking Craw Wurm, it enters as a 6/4 Craw Wurm with the connive ability', !!q && q.min === 0 && q.options.some(o => o.name === 'Craw Wurm') && q.options.some(o => o.name === 'Hill Giant') && !!cc && TT.games[0].chars(cc).power === 6 && cc.def.triggers.some(x => /attacks, it connives/i.test(x.a.text || '')), q && { min: q.min, o: q.options.map(o => o.name), cc: !!cc });
  else check('Copycrook: choosing nothing, it enters as itself (a 0/0) and is put into the graveyard', !!q && !cc && at(TT, 0, 'Copycrook') === 'graveyard', { cc: !!cc, at: at(TT, 0, 'Copycrook') });
}
for (const pick of [true, false]) {
  // Meneldor: combat damage to a player → "up to one target creature you own": asked, their own creatures only, none allowed.
  let TT = null; const asks = []; let h0 = 0;
  scenario(deckOf(['Meneldor, Swift Savior', 'Elvish Visionary'], 'Island'), deckOf(['Craw Wurm'], 'Island'),
    { 0: { battlefield: ['Meneldor, Swift Savior', 'Elvish Visionary'] }, 1: { battlefield: ['Craw Wurm'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; h0 = TT.games[0].you.hand.length; return { type: 'attack', attacks: [{ card: { name: 'Meneldor, Swift Savior' }, target: 'player:1' }] }; } return null; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'targets' && /Meneldor/.test(p.text || '')) { const o = p.options.find(x => x.name === 'Elvish Visionary'); return { choose: pick && o ? [o.key] : [] }; } return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.kind === 'choose' && p.what === 'targets' && /Meneldor/.test(p.text || ''));
  const ev = TT.games[0].bf.find(o => o.def.name === 'Elvish Visionary');
  if (pick) check('Meneldor deals combat damage to a player: the person is asked for up to one creature they own (min 0; the opponent\'s Craw Wurm is not offered); Elvish Visionary is blinked and draws a card', !!q && q.min === 0 && q.max === 1 && !q.options.some(o => o.name === 'Craw Wurm') && q.options.some(o => o.name === 'Meneldor, Swift Savior') && TT.games[1].you.life === 37 && !!ev && ev.bfEntries >= 1 && ev.sick === true && TT.games[0].you.hand.length === h0 + 1, q && { min: q.min, o: q.options.map(o => o.name), hand: TT.games[0].you.hand.length - h0, sick: ev && ev.sick });
  else check('Meneldor: choosing no target, nothing is exiled', !!q && !!ev && ev.sick === false && TT.games[0].you.hand.length === h0, { q: !!q, sick: ev && ev.sick });
}
{
  // Amphibian Downpour after another spell: storm copies it once, and the person picks the copy's own target.
  let TT = null; const asks = []; let n = 0;
  scenario(deckOf(['Amphibian Downpour', 'Opt'], 'Island'), deckOf(['Craw Wurm', 'Serra Angel'], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island'], hand: ['Amphibian Downpour', 'Opt'] }, 1: { battlefield: ['Craw Wurm', 'Serra Angel'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null; if (!A.c) { A.c = 1; return { type: 'cast', card: { name: 'Opt' } }; } if (A.c === 1) { A.c = 2; return { type: 'cast', card: { name: 'Amphibian Downpour' } }; } return null; },
      ask(p) { asks.push(p); if (p.what === 'aura_host') { const want = n++ === 0 ? 'Serra Angel' : 'Craw Wurm'; const o = p.options.find(x => x.name === want); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const qs = asks.filter(p => p.what === 'aura_host');
  const op = TT.games[1], frogs = op.bf.filter(o => !o.def.isLand && require('../engine2/sim/filter').subsOf(op, o).join() === 'frog' && op.chars(o).power === 1 && op.chars(o).keywords.size === 0).map(o => o.def.name).sort();
  const auras = TT.games[0].bf.filter(o => o.def.name === 'Amphibian Downpour');
  check('Amphibian Downpour as the second spell of the turn: the person picks its target, then (storm) a target for the one copy — both asked, both opponents\' creatures offered each time', qs.length === 2 && qs.every(q => ['Craw Wurm', 'Serra Angel'].every(nm => q.options.some(o => o.name === nm))), qs.map(q => q.options.map(o => o.name)));
  check('…both creatures are 1/1 Frogs with no abilities; one Aura is the card, the other a token', frogs.join() === 'Craw Wurm,Serra Angel' && auras.length === 2 && auras.filter(o => o.isToken).length === 1, { frogs, n: auras.length });
}
for (const yes of [true, false]) {
  // Joint Exploration, kicked: "you may put a land card from your hand onto the battlefield" is asked.
  let TT = null; const asks = [];
  scenario(deckOf(['Joint Exploration', 'Forest'], 'Island'), deckOf([], 'Island'),
    { 0: { battlefield: ['Island', 'Island', 'Forest'], hand: ['Joint Exploration', 'Island'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Joint Exploration' }, kick: true }; },
      ask(p) { asks.push(p); if (p.kind === 'yesno' && p.what === 'may') return { yes }; return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.kind === 'yesno' && p.what === 'may' && /land card/.test(p.text || ''));
  const landsNow = TT.games[0].bf.filter(o => o.def.isLand).length;
  check(`Joint Exploration, kicked: the person is asked whether to put a land card onto the battlefield (${yes ? 'yes: a fourth land, and the land drop is still unused' : 'no: it stays in hand'})`, !!q && landsNow === (yes ? 4 : 3) && TT.games[0].you.landsPlayed === 0, { q: !!q, landsNow, played: TT.games[0].you.landsPlayed, asks: asks.map(p => (p.what || p.kind) + ':' + (p.text || '')) });
}

// Two kicker costs (702.33b): the person is asked about each ("Kick Stormscape Battlemage with its {W} kicker?"); only the
// {2}{B} one taken: Hill Giant destroyed, no life gained (obj.liveKickedWith; read/branch.js "kicked with its {X} kicker").
for (const c of require('./fixtures/parts/t326-cards.json').cards) if (c.name === 'Stormscape Battlemage' && !ALL.has(c.name)) ALL.set(c.name, c);
for (const pick of [['{2}{B}'], ['{W}', '{2}{B}']]) {
  let TT = null; const asks = [];
  scenario(deckOf(['Stormscape Battlemage', 'Plains', 'Swamp', 'Swamp', 'Swamp'], 'Island'), deckOf(['Hill Giant'], 'Island'),
    { 0: { battlefield: ['Island', 'Plains', 'Swamp', 'Swamp', 'Swamp', 'Island', 'Island'], hand: ['Stormscape Battlemage'] }, 1: { battlefield: ['Hill Giant'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Stormscape Battlemage' } }; },
      ask(p) { asks.push(p); if (p.kind === 'yesno' && p.what === 'kicker') return { yes: pick.some(c => p.text.includes('its ' + c + ' kicker')) }; return null; } }, { maxTurns: 1 });
  const q = asks.filter(p => p.what === 'kicker').map(p => p.text), me = TT.games[0], op = TT.games[1];
  check(`Stormscape Battlemage, the person kicks with ${pick.join(' and ')}: asked once per kicker; ${pick.includes('{W}') ? '3 life' : 'no life'}, Hill Giant destroyed`,
    q.length === 2 && /\{W\} kicker/.test(q[0]) && /\{2\}\{B\} kicker/.test(q[1]) && me.you.life === 40 + (pick.includes('{W}') ? 3 : 0) && !op.bf.some(o => o.def.name === 'Hill Giant'),
    { q, life: me.you.life, op: op.bf.map(o => o.def.name) });
}

// "Spend only black mana on X" on an activated {X} (Crypt Rats, read/activated.js rd.xColour): the person's X is at most the
// black they have (2 Swamps, not the 3 Mountains too), and X = 1 taps one Swamp, no Mountain
for (const c of require('./fixtures/parts/t326-cards.json').cards) if (c.name === 'Crypt Rats' && !ALL.has(c.name)) ALL.set(c.name, c);
{
  let TT = null, offered = null;
  scenario(deckOf(['Crypt Rats', 'Swamp', 'Swamp', 'Mountain', 'Mountain', 'Mountain'], 'Swamp'), deckOf([], 'Island'),
    { 0: { battlefield: ['Crypt Rats', 'Swamp', 'Swamp', 'Mountain', 'Mountain', 'Mountain'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; offered = ctx.legal.find(a => a.card && a.card.name === 'Crypt Rats' && a.type === 'activate'); return offered ? { type: 'activate', id: offered.id, x: 1 } : null; } }, { maxTurns: 1 });
  const me = TT.games[0], tapped = n => me.bf.filter(o => o.def.name === n && o.tapped).length;
  check("Crypt Rats (the person's): X offered up to 2 (black only); X = 1 taps one Swamp and no Mountain; 1 damage to each player",
    !!offered && offered.x && offered.x.max === 2 && tapped('Swamp') === 1 && tapped('Mountain') === 0 && me.you.life === 39 && TT.games[1].you.life === 39,
    { x: offered && offered.x, sw: tapped('Swamp'), mt: tapped('Mountain'), life: TT.games.map(g => g.you.life) });
}

// Talrand house deck: a person sets X and chooses exactly X creatures from across the table.
for (const c of require('./fixtures/playtest-cards-talrand.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  let xPrompt = null, targetPrompt = null;
  const { T, A } = scenario(deckOf(['Curse of the Swine', 'Hill Giant'], 'Island'),
    [deckOf(['Ornithopter', 'Grizzly Bears'], 'Island')],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Hill Giant'], hand: ['Curse of the Swine'] },
      1: { battlefield: ['Ornithopter', 'Grizzly Bears'] } },
    { turn(ctx, A) {
        if (A.swine || ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1) return null;
        A.swine = ctx.legal.find(x => x.type === 'cast' && x.card.name === 'Curse of the Swine');
        if (A.swine) return { type: 'cast', id: A.swine.id };
      },
      ask(p) {
        if (p.kind === 'x') { xPrompt = p; return { value: 2 }; }
        if (p.kind === 'choose' && p.purpose === 'exile') {
          targetPrompt = p;
          return { choose: p.options.filter(o => ['Hill Giant', 'Ornithopter'].includes(o.name)).map(o => o.key) };
        }
      } }, { maxTurns: 1 });
  check('Curse of the Swine offers X=0 through the affordable target count and requires exactly X choices', !!xPrompt
    && xPrompt.min === 0 && xPrompt.max === 2 && !!targetPrompt && targetPrompt.min === 2 && targetPrompt.max === 2 && targetPrompt.options.length === 3,
  { x: xPrompt, targets: targetPrompt, refused: refusals(A) });
  check('Curse of the Swine exiles the two chosen creatures and each controller gets a Boar', at(T, 0, 'Hill Giant') === 'exile'
    && at(T, 1, 'Ornithopter') === 'exile' && at(T, 1, 'Grizzly Bears') === 'battlefield'
    && T.games.every(g => g.bf.filter(o => o.isToken && o.def.name === 'Boar').length === 1),
  { own: at(T, 0, 'Hill Giant'), other: at(T, 1, 'Ornithopter'), bear: at(T, 1, 'Grizzly Bears'), refused: refusals(A) });
}

// (VR cards, the owner's Vraska deck: where the person chooses — Redirect Lightning at a spell aimed at a player, Flame of Anor's
// one or two modes, Artist's Talent's level-ups and its "you may discard"; AI side and every sentence in scripts/sim-playtest-vr-test.js)
for (const c of require('./fixtures/playtest-cards-vr.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // The AI's Lightning Bolt aimed at the person: they answer with Redirect Lightning; "change the target" is not a "may" (no
  // yes/no); the new target may be a player — the AI itself — or a creature.
  let newAsk = null, mayAsk = null, life0 = null;
  const { T, A } = scenario(deckOf(['Redirect Lightning', 'Grizzly Bears'], 'Mountain'), [deckOf(['Lightning Bolt', 'Ornithopter'], 'Mountain')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Grizzly Bears'], hand: ['Redirect Lightning'] }, 1: { battlefield: ['Mountain', 'Ornithopter'], hand: ['Lightning Bolt'] }, after(T) { T.games[1].pilot.chooseAnyTarget = undefined; } },
    { ask(p, A) {
        if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'spell' && p.source === 1 && p.card && p.card.name === 'Lightning Bolt' && !A.r) { const c = p.legal.find(x => x.card && x.card.name === 'Redirect Lightning'); if (c) { A.r = 1; life0 = A.T ? null : null; return { type: 'cast', id: c.id }; } }
        if (p.kind === 'priority') return { type: 'pass' };
        if (p.kind === 'modes' && p.what === 'additional_cost') return { modes: [p.options.findIndex(o => /\{2\}/.test(o.text))] };
        if (p.kind === 'yesno' && /new target/i.test(p.text || '')) { mayAsk = p; return { yes: true }; }
        if (p.kind === 'choose' && p.purpose === 'retarget') { newAsk = p; const o = p.options.find(x => x.kind === 'player' && x.seat === 1); return o ? { choose: [o.key] } : null; }
        return null; } }, { maxTurns: 2 });
  const boltAtMe = A.ops.some(op => op.type === 'cast' && op.card && op.card.name === 'Lightning Bolt');
  check('Redirect Lightning (the person\'s) at the AI\'s Bolt aimed at them: no "may" question; the new target list holds players (the AI) and creatures (the AI\'s Ornithopter)', boltAtMe && !mayAsk && !!newAsk && newAsk.options.some(o => o.kind === 'player' && o.seat === 1) && newAsk.options.some(o => o.name === 'Ornithopter') && !newAsk.options.some(o => o.kind === 'player' && o.seat === 0),
    { bolt: boltAtMe, may: !!mayAsk, opts: newAsk && newAsk.options.map(o => o.name || o.kind + o.seat), refused: refusals(A) });
  check('…sent at the AI: the AI loses 3, the person loses nothing (paid {2}, not life)', T.games[1].you.life === 37 && T.games[0].you.life === 40, { ai: T.games[1].you.life, me: T.games[0].you.life });
}
for (const two of [true, false]) {
  // Flame of Anor with a Wizard (Prodigal Sorcerer): the person is asked for one or two modes.
  let q = null;
  const { T, A } = scenario(deckOf(['Flame of Anor', 'Prodigal Sorcerer', 'Island'], 'Mountain'), [deckOf(['Sol Ring', 'Hill Giant'], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Island', 'Prodigal Sorcerer'], hand: ['Flame of Anor'] }, 1: { battlefield: ['Sol Ring', 'Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Flame of Anor' } }; },
      ask(p) { if (p.kind === 'modes') { q = p; return { modes: two ? [1, 2] : [1] }; } if (p.kind === 'choose' && p.what === 'targets') { const o = p.options.find(x => x.name === 'Sol Ring') || p.options.find(x => x.name === 'Hill Giant'); const want = p.options.find(x => /Sol Ring/.test(x.name)) && /artifact/i.test(p.text || '') ? p.options.find(x => x.name === 'Sol Ring') : p.options.find(x => x.name === 'Hill Giant') || o; return want ? { choose: [want.key] } : null; } return null; } }, { maxTurns: 1 });
  check(`Flame of Anor with a Wizard (the person's): asked for one or two modes (min 1, max 2); ${two ? 'two: Sol Ring destroyed and Hill Giant dealt 5' : 'one: only Sol Ring destroyed'}`, !!q && q.min === 1 && q.max === 2 && at(T, 1, 'Sol Ring') === 'graveyard' && at(T, 1, 'Hill Giant') === (two ? 'graveyard' : 'battlefield'),
    { q: q && [q.min, q.max], ring: at(T, 1, 'Sol Ring'), giant: at(T, 1, 'Hill Giant'), refused: refusals(A) });
}
{
  // Artist's Talent: Level 2 is offered as an activation (sorcery speed) and goes on the stack; casting a noncreature spell then
  // asks "discard a card?" — yes discards and draws.
  let mayQ = null;
  const { T, A } = scenario(deckOf(["Artist's Talent", 'Divination', 'Memnite', real('Mountain', 6)], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Island', 'Island', 'Island', "Artist's Talent"], hand: ['Divination', 'Memnite'] }, 1: {} },
    { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
        if (!A.c) { const l = ctx.legal.find(x => /Level 2/.test(x.label || '')); A.c = 1; A.lvl = l || null; return l ? { type: 'activate', id: l.id } : null; }
        if (A.c === 1) { A.c = 2; return { type: 'cast', card: { name: 'Divination' } }; }
        return null; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'may_discard') { mayQ = p; return { yes: true }; } if (p.kind === 'choose' && p.what === 'discard') { const o = p.options.find(x => x.name === 'Memnite'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const at0 = T.games[0].bf.find(o => o.def.name === "Artist's Talent");
  const lvlOp = A.ops.findIndex(op => op.type === 'activate' && /Artist's Talent/.test(JSON.stringify(op)));
  check("Artist's Talent (the person's): Level 2 is offered in their main phase, used, and it reaches level 2", !!A.lvl && at0 && at0.level === 2, { lvl: !!A.lvl, level: at0 && at0.level, refused: refusals(A) });
  check('…with level 2 Divination costs {1}{U} (two lands of the six left after the {2}{R} level-up and the spell: one untapped)', T.games[0].bf.filter(o => o.def.isLand && !o.tapped).length === 1, T.games[0].bf.filter(o => o.def.isLand && !o.tapped).length);
  check('…casting Divination asks "discard a card?"; yes: Memnite is discarded and a card drawn', !!mayQ && at(T, 0, 'Memnite') === 'graveyard', { q: !!mayQ, mem: at(T, 0, 'Memnite') });
}

// (SY cards, the house Sythis deck: where the person chooses or pays — Yenna's Aura copy and what it enchants, Destiny
// Spinner's land, Weaver of Harmony's copy, Solitary Confinement's discard and its shroud; AI side and every sentence in
// scripts/sim-playtest-sy-test.js)
for (const c of require('./fixtures/playtest-cards-sy.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Yenna (the person's): copy their Rancor; the Aura token enters attached to a creature THEY choose (303.4f).
  let tq = null, hq = null;
  const { T, A } = scenario(deckOf(['Yenna, Redtooth Regent', 'Rancor', 'Llanowar Elves'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Yenna, Redtooth Regent', 'Llanowar Elves'], hand: ['Rancor'] }, 1: {},
      after(T) { const g = T.games[0], r = g.you.hand.find(o => o.def.name === 'Rancor'), y = g.bf.find(o => o.def.name === 'Yenna, Redtooth Regent'); g.move(r, 'battlefield', { attachTo: y }); if (!r.attachedTo) r.attachedTo = y; g.dirty(); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; const l = ctx.legal.find(x => x.type === 'activate' && /Yenna/.test(x.label || '')); A.c = 1; return l ? { type: 'activate', id: l.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets' && !tq) { tq = p; const o = p.options.find(x => x.name === 'Rancor'); return o ? { choose: [o.key] } : null; }
        if (p.kind === 'choose' && p.what === 'aura_host') { hq = p; const o = p.options.find(x => x.name === 'Llanowar Elves'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const g = T.games[0], tk = g.bf.find(o => o.isToken && o.def.name === 'Rancor'), y = g.bf.find(o => o.def.name === 'Yenna, Redtooth Regent');
  check('Yenna (the person\'s): Rancor (the only legal target) copied; they are asked what the Aura token enchants (Yenna or Llanowar Elves), pick the Elves; Yenna untaps', !!hq && hq.options.some(x => x.name === 'Yenna, Redtooth Regent') && !!tk && tk.attachedTo && tk.attachedTo.def.name === 'Llanowar Elves' && y && !y.tapped,
    { t: !!tq, h: hq && hq.options.map(x => x.name), att: tk && tk.attachedTo && tk.attachedTo.def.name, tapped: y && y.tapped, refused: refusals(A) });
}
{
  // Destiny Spinner (the person's): they choose which of their lands becomes the X/X.
  let q = null, pick = null;
  const { T, A } = scenario(deckOf(['Destiny Spinner', 'Ghostly Prison', 'Plains'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Plains', 'Destiny Spinner', 'Ghostly Prison'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; const l = ctx.legal.find(x => x.type === 'activate' && /Destiny Spinner/.test(x.label || '')); A.c = 1; return l ? { type: 'activate', id: l.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets' && p.purpose === 'animate') { q = p; const o = p.options.find(x => x.name === 'Plains'); pick = o; return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const g = T.games[0], pl = g.bf.find(o => o.def.name === 'Plains');
  check('Destiny Spinner (the person\'s): asked which land of theirs; the Plains they chose became a 2/2 creature with haste and trample until end of turn (two enchantments; the game is over its turn now)', !!q && q.options.length >= 5 && !!pl && g.log.some(l => /Plains becomes a 2\/2 creature with trample, haste until end of turn/.test(l.text || l)),
    { q: q && q.options.map(x => x.name), log: g.log.filter(l => /becomes a/.test(l.text || l)).map(l => l.text || l), refused: refusals(A) });
}
{
  // Weaver of Harmony (the person's): Sythis's cast trigger on the stack; in response they activate Weaver and copy it.
  const { T, A } = scenario(deckOf(['Weaver of Harmony', "Sythis, Harvest's Hand", 'Ghostly Prison', 'Plains'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Plains', 'Weaver of Harmony', "Sythis, Harvest's Hand"], hand: ['Ghostly Prison'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Ghostly Prison' } }; },
      ask(p, A) { if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'trigger' && !A.w) { const l = p.legal.find(x => x.type === 'activate' && /Weaver of Harmony/.test(x.label || '')); if (l) { A.w = 1; return { type: 'activate', id: l.id }; } }
        if (p.kind === 'priority') return { type: 'pass' }; return null; } }, { maxTurns: 1 });
  const g = T.games[0];
  check('Weaver of Harmony (the person\'s): activated in response to Sythis\'s trigger, the copy resolves too: 2 life, 2 cards', !!A.w && g.you.life === 42 && g.bf.some(o => o.def.name === 'Ghostly Prison'),
    { w: !!A.w, life: g.you.life, refused: refusals(A) });
}
{
  // Solitary Confinement (the person's): at their upkeep they are asked to discard a card or sacrifice it; and with it out,
  // their own "target player" choice does not offer themselves (shroud).
  let uq = null, tq = null;
  const { T, A } = scenario(deckOf(['Solitary Confinement', 'Flame of Anor', 'Memnite', 'Island'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Island', 'Solitary Confinement'], hand: ['Flame of Anor', 'Memnite'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Flame of Anor' } }; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'unless') { uq = p; return { yes: true }; }
        if (p.kind === 'choose' && p.what === 'discard') { const o = p.options.find(x => x.name === 'Memnite'); return o ? { choose: [o.key] } : null; }
        if (p.kind === 'modes') return { modes: [0] };
        if (p.kind === 'choose' && p.what === 'targets' && p.purpose === 'player') { tq = p; return { choose: [p.options[0].key] }; } return null; } }, { maxTurns: 1 });
  check('Solitary Confinement (the person\'s): at their upkeep "discard a card?"; yes: Memnite discarded, Confinement stays', !!uq && at(T, 0, 'Memnite') === 'graveyard' && at(T, 0, 'Solitary Confinement') === 'battlefield', { u: !!uq, m: at(T, 0, 'Memnite'), sc: at(T, 0, 'Solitary Confinement'), refused: refusals(A) });
  check('…"You have shroud": Flame of Anor\'s "target player draws two cards" offers only the opponent, not themselves', !!tq && tq.options.every(x => x.seat !== 0), { opts: tq && tq.options.map(x => x.kind + x.seat) });
}

// (IG cards, the owner's Ingris deck: where the person chooses or pays — Rose Room Treasurer's {X} and its target,
// Postmortem Professor's graveyard ability and the card its cost exiles, a Class level-up; AI side and every sentence in
// scripts/sim-playtest-ig-test.js)
for (const f of ['ig', 'jy']) for (const c of require('./fixtures/playtest-cards-' + f + '.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const x of [2, 0]) {
  // Rose Room Treasurer: two Treasures, then the third time "you may pay {X}" — the person says how much; "when you do" its
  // target is theirs to choose (an opponent's Memnite offered).
  let TT = null; const asks = [];
  scenario(deckOf(['Rose Room Treasurer', 'Memnite', 'Memnite', 'Memnite'], 'Mountain'), deckOf(['Memnite'], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Rose Room Treasurer'], hand: ['Memnite', 'Memnite', 'Memnite'] }, 1: { battlefield: ['Memnite'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || (A.c || 0) >= 3) return null; A.c = (A.c || 0) + 1; return { type: 'cast', card: { name: 'Memnite' } }; },
      ask(p) { asks.push(p); if (p.kind === 'number' && p.what === 'pay_x') return { value: x }; if (p.kind === 'choose' && /Rose Room/.test(p.text || '') ) { const o = (p.options || []).find(y => y.name === 'Memnite' && y.seat === 1) || (p.options || []).find(y => y.name === 'Memnite' && !/your/i.test(y.label || '')); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.kind === 'number' && p.what === 'pay_x');
  const treas = TT.games[0].bf.filter(o => o.def.name === 'Treasure').length;
  if (x) check('Rose Room Treasurer: the first two creatures entering make Treasures; the third time the person is asked how much {X} to pay (up to all their mana: 3 lands + 2 Treasures = 5), and pays 2', !!q && q.max === 5 && q.min === 0, { q: q && { min: q.min, max: q.max }, treas });
  if (x) check('…"when you do" (a trigger): they choose the target — the opponent\'s Memnite takes 2 and dies', at(TT, 1, 'Memnite') === 'graveyard', { m: at(TT, 1, 'Memnite'), asks: asks.map(p => p.kind + ':' + (p.what || '')) });
  else check('Rose Room Treasurer: paying 0 — nothing happens (the opponent\'s Memnite lives), two Treasures made', !!q && at(TT, 1, 'Memnite') === 'battlefield' && treas === 2, { m: at(TT, 1, 'Memnite'), treas });
}
{
  // Postmortem Professor: activated from the graveyard; the person picks which instant or sorcery card the cost exiles.
  let TT = null; const asks = []; let offered = null;
  scenario(deckOf(['Postmortem Professor', 'Lightning Bolt', 'Divination', 'Hill Giant'], 'Swamp'), deckOf(['Memnite'], 'Island'),
    { 0: { battlefield: ['Swamp', 'Swamp'], graveyard: ['Postmortem Professor', 'Lightning Bolt', 'Divination', 'Hill Giant'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; offered = ctx.legal.find(a => /Postmortem Professor \(from graveyard\)/.test(a.label)); return offered ? { type: 'activate', id: offered.id } : null; },
      ask(p) { asks.push(p); if (p.kind === 'choose' && p.what === 'exile_graveyard') { const o = p.options.find(y => y.name === 'Lightning Bolt'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const q = asks.find(p => p.kind === 'choose' && p.what === 'exile_graveyard');
  check('Postmortem Professor: offered from the graveyard; the person is asked which instant or sorcery card to exile (Bolt and Divination, not Hill Giant)', !!offered && !!q && q.options.map(o => o.name).sort().join() === 'Divination,Lightning Bolt', { offered: !!offered, opts: q && q.options.map(o => o.name) });
  check('…the Bolt they picked is exiled, Divination stays, and the Professor returns to the battlefield', at(TT, 0, 'Lightning Bolt') === 'exile' && at(TT, 0, 'Divination') === 'graveyard' && at(TT, 0, 'Postmortem Professor') === 'battlefield', ['Lightning Bolt', 'Divination', 'Postmortem Professor'].map(n => at(TT, 0, n)));
}
{
  // Ninja Teen: "{1}{B}: Level 2" offered to the person as a sorcery-speed action; it resolves (via the stack) to level 2.
  let TT = null; let offered = null;
  scenario(deckOf(['Ninja Teen', 'Hill Giant'], 'Swamp'), deckOf(['Memnite'], 'Island'),
    { 0: { battlefield: ['Swamp', 'Swamp', 'Ninja Teen', 'Hill Giant'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; offered = ctx.legal.find(a => /Ninja Teen/.test(a.label) && /Level 2/.test(a.label)); return offered ? { type: 'activate', id: offered.id } : null; } }, { maxTurns: 1 });
  const nt = TT.games[0].bf.find(o => o.def.name === 'Ninja Teen'), gi = TT.games[0].bf.find(o => o.def.name === 'Hill Giant');
  check('Ninja Teen: the person can gain level 2 ({1}{B}, sorcery speed); then their creatures get +1/+0 and menace', !!offered && offered.speed === 'sorcery' && nt && nt.level === 2 && TT.games[0].chars(gi).power === 4 && TT.games[0].hasKw(gi, 'menace'), { offered: !!offered, lvl: nt && nt.level });
}
for (const yes of [true, false]) {
  // Tempt with Vengeance cast by the AI: the person, as an opponent, is asked whether to take the tempting offer.
  let TT = null; const asks = [];
  scenario(deckOf(['Hill Giant'], 'Island'), deckOf(['Tempt with Vengeance'], 'Mountain'),
    { 0: { battlefield: ['Island'] }, 1: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ['Tempt with Vengeance'] }, after(T) { TT = T; } },
    { ask(p) { if (p.kind === 'yesno' && /Elemental/.test(p.text || '')) { asks.push(p); return { yes }; } return null; } }, { maxTurns: 2 });
  const mine = TT.games[0].bf.filter(o => o.def.name === 'Elemental').length, theirs = TT.games[1].bf.filter(o => o.def.name === 'Elemental').length;
  const cast = at(TT, 1, 'Tempt with Vengeance') === 'graveyard';
  if (yes) check('Tempt with Vengeance (cast by the AI): the person is asked whether to create X Elementals; saying yes, they get X and the caster gets X more', cast && asks.length === 1 && mine > 0 && theirs === 2 * mine, { cast, asks: asks.length, mine, theirs });
  else check('…saying no: the person gets none and the caster only its own X', cast && asks.length === 1 && mine === 0 && theirs > 0, { cast, asks: asks.length, mine, theirs });
}
// (BF cards) Ms. Bumbleflower's cards at the person's seat.
for (const c of require('./fixtures/playtest-cards-bf.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Bilbo's Gambit at an AI creature spell: asked which spell to return and whether to promise the gift; the spell goes to hand.
  let asked = null, gift = null, cast = false;
  const { T, A } = scenario(deckOf(["Bilbo's Gambit"], 'Plains'), deckOf(['Test Ogre'].map(n => CARDS.ogre), 'Mountain'),
    { 0: { battlefield: ['Plains', 'Plains'], hand: ["Bilbo's Gambit"] }, 1: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Test Ogre'] } },
    { ask(p) {
        if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'spell' && p.source === 1 && !cast) { const c = p.legal.find(a => a.card && a.card.name === "Bilbo's Gambit"); if (c) { cast = true; return { type: 'cast', id: c.id }; } }
        if (/return which spell/.test(p.text || '')) { asked = p; return null; }
        if (p.kind === 'yesno' && p.what === 'gift') { gift = p; return { yes: true }; }
        return null; } }, { maxTurns: 2 });
  check("Bilbo's Gambit (the person's): cast at an AI spell, gift promised; the Test Ogre leaves the stack to its owner's hand and spells are locked that turn", cast && !!gift && A.ops.some(o => o.type === 'move' && /Test Ogre leaves the stack .*hand/.test(o.text || '')) && A.ops.some(o => /players can't cast spells this turn/.test(o.text || '')) && at(T, 0, "Bilbo's Gambit") === 'graveyard',
    { cast, gift: gift && gift.text, asked: asked && asked.text, ogre: at(T, 1, 'Test Ogre'), refused: refusals(A) });
}
{
  // Tenuous Truce: "Enchant opponent" never offers the person's own seat.
  let asked = null;
  const { A } = scenario(deckOf(['Tenuous Truce'], 'Plains'), [deckOf([], 'Island'), deckOf([], 'Swamp')],
    { 0: { battlefield: ['Plains', 'Plains'], hand: ['Tenuous Truce'] }, 1: {}, 2: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.tt) return null; A.tt = 1; return { type: 'cast', card: { name: 'Tenuous Truce' } }; },
      ask(p) { if (p.purpose === 'enchant_player') { asked = p; return { choose: [p.options[0].key] }; } return null; } }, { maxTurns: 1 });
  check('Tenuous Truce (the person\'s): enchant which player offers only opponents', !!asked && asked.options.length === 2 && asked.options.every(o => o.seat !== 0),
    { options: asked && asked.options.map(o => o.seat), refused: refusals(A) });
}
{
  // Intellectual Offering: two "choose an opponent" prompts, not targets.
  const asked = [];
  const { A } = scenario(deckOf(['Intellectual Offering'], 'Island'), [deckOf([], 'Island'), deckOf([], 'Swamp')],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island'], hand: ['Intellectual Offering'] }, 1: {}, 2: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.io) return null; A.io = 1; return { type: 'cast', card: { name: 'Intellectual Offering' } }; },
      ask(p) { if (/choose an opponent/.test(p.text || '')) { asked.push(p); return { choose: [p.options[0].key] }; } return null; } }, { maxTurns: 1 });
  check('Intellectual Offering (the person\'s): asked twice to choose an opponent (not a target), opponents only', asked.length === 2 && asked.every(p => p.purpose === 'player' && p.options.every(o => o.seat !== 0)),
    { n: asked.length, texts: asked.map(p => p.text), refused: refusals(A) });
}

// (XY cards, the house xyris-wheels deck: where the person chooses or pays — Jeska's Will's modes with a commander out and
// the opponent whose hand it counts, Roar of Resistance's {1}{R}, Wayward Swordtooth left out of the attack until the city's
// blessing; AI side and every sentence in scripts/sim-playtest-xy-test.js)
for (const c of require('./fixtures/playtest-cards-xy.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Jeska's Will with the person's commander on the battlefield: one or both modes; the target opponent is the person's pick
  let mq = null, oq = null;
  const { T, A } = scenario(deckOf(["Jeska's Will", 'Hill Giant', 'Opt', 'Llanowar Elves'], 'Mountain'), [deckOf([], 'Island'), deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ["Jeska's Will"] }, 1: { hand: ['Island', 'Island'] }, 2: { hand: ['Island', 'Island', 'Island', 'Island', 'Island'] },
      after(T) { const g = T.games[0]; g.move(g.commander, 'battlefield'); g.flush(); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: "Jeska's Will" } }; },
      ask(p) {
        if (p.kind === 'modes' && /Jeska/.test(p.text || '')) { mq = p; return { modes: [0, 1] }; }
        if (p.kind === 'choose' && /Jeska/.test(p.text || '') && p.options.some(o => o.seat === 1)) { oq = p; const o = p.options.find(x => x.seat === 1); return { choose: [o.key] }; }
        return null; } }, { maxTurns: 1 });
  check('Jeska\'s Will (the person\'s, commander on the battlefield): asked for one or two modes', !!mq && mq.min === 1 && mq.max === 2, mq && { min: mq.min, max: mq.max, refused: refusals(A) });
  check('…asked which opponent is the target (both offered); seat 1 chosen', !!oq && oq.options.filter(o => o.seat === 1 || o.seat === 2).length === 2, oq && oq.options.map(o => o.seat));
  check('…both modes happened: three cards of the person\'s library are in exile', T.games[0].you.exile.length >= 3, T.games[0].you.exile.map(o => o.def.name));
}
{
  // Jeska's Will with no commander out: one mode only
  let mq = null;
  const { T, A } = scenario(deckOf(["Jeska's Will"], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ["Jeska's Will"] }, 1: { hand: ['Island', 'Island'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: "Jeska's Will" } }; },
      ask(p) { if (p.kind === 'modes' && /Jeska/.test(p.text || '')) { mq = p; return { modes: [1] }; } return null; } }, { maxTurns: 1 });
  check('Jeska\'s Will (the person\'s, no commander on the battlefield): exactly one mode', !!mq && mq.min === 1 && mq.max === 1, mq && { min: mq.min, max: mq.max, refused: refusals(A) });
}
{
  // Roar of Resistance: the person is asked to pay {1}{R} when they attack; yes: +2/+0
  let q = null;
  const { T, A } = scenario(deckOf(['Roar of Resistance', 'Hill Giant'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Roar of Resistance', 'Hill Giant'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'attack' }; } return null; },
      ask(p) {
        if (p.kind === 'attackers') { const o = (p.options || p.attackers || []).find(x => x.name === 'Hill Giant'); const d = (p.defenders || [])[0]; return o ? { attacks: [{ card: o.key || o.card, target: d && d.key }] } : null; }
        if (p.kind === 'yesno' && /Roar of Resistance/.test(p.text || '')) { q = p; return { yes: true }; }
        return null; } }, { maxTurns: 1 });
  check('Roar of Resistance (the person\'s): asked whether to pay {1}{R} when they attack; paid: Hill Giant deals 5', !!q && T.games[1].you.life === 35, { q: !!q, life: T.games[1].you.life, refused: refusals(A) });
}
{
  // Wayward Swordtooth: not offered as an attacker without the city's blessing
  let q = null;
  const { T, A } = scenario(deckOf(['Wayward Swordtooth', 'Hill Giant'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Wayward Swordtooth', 'Hill Giant'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'attack' }; } return null; },
      ask(p) { if (p.kind === 'attackers') { q = p; return { attacks: [] }; } return null; } }, { maxTurns: 1 });
  const names = q ? (q.options || q.attackers || []).map(o => o.name) : [];
  check('Wayward Swordtooth (the person\'s, no city\'s blessing): not offered as an attacker; Hill Giant is', !!q && names.includes('Hill Giant') && !names.includes('Wayward Swordtooth'), { names, refused: refusals(A) });
}

// (VO cards, the house Volo deck: where the person chooses — Double Major's spell, Mosswort Bridge's hidden card and its
// "you may play", Octomancer's gift and the token it copies; AI side and every sentence in scripts/sim-playtest-vo-test.js)
for (const c of require('./fixtures/playtest-cards-vo.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Double Major (the person's): cast in response to their own Hill Giant; the copy becomes a token.
  const { T, A } = scenario(deckOf(['Double Major', 'Hill Giant', 'Island', 'Forest'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain', 'Island', 'Forest'], hand: ['Hill Giant', 'Double Major'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Hill Giant' } }; },
      ask(p, A) { if (p.kind === 'priority' && p.reason === 'stack' && !A.d) { A.d = 1; A.offered = (p.legal || []).some(x => x.type === 'cast' && /Double Major/.test(x.label || (x.card && x.card.name) || '')); return { type: 'cast', card: { name: 'Double Major' } }; }
        if (p.kind === 'priority') return { type: 'pass' }; return null; } }, { maxTurns: 1 });
  const g = T.games[0], gs = g.bf.filter(o => o.def.name === 'Hill Giant');
  check('Double Major (the person\'s): offered with their Hill Giant on the stack; cast in response, the Giant and a token copy of it', !!A.offered && gs.length === 2 && gs.filter(o => o.isToken).length === 1,
    { offered: A.offered, giants: gs.map(o => o.isToken), refused: refusals(A) });
}
{
  // Double Major (the person's): not offered with no creature spell of theirs on the stack.
  let seen = null;
  const { T, A } = scenario(deckOf(['Double Major', 'Island', 'Forest'], 'Mountain'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Island', 'Forest'], hand: ['Double Major'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; seen = ctx.legal.some(x => x.type === 'cast' && /Double Major/.test(x.label || (x.card && x.card.name) || '')); return null; },
      ask(p) { if (p.kind === 'priority') return { type: 'pass' }; return null; } }, { maxTurns: 1 });
  check('Double Major (the person\'s): with nothing on the stack it is not among their legal casts', seen === false, { seen });
}
{
  // Mosswort Bridge (the person's): as it enters they choose which of the top four cards is exiled face down.
  let hq = null;
  const { T, A } = scenario(deckOf(['Mosswort Bridge', 'Sol Ring', 'Opt', 'Memnite'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest'], hand: ['Mosswort Bridge'] }, 1: {},
      after(T) { const lib = T.games[0].you.library; for (const n of ['Sol Ring', 'Opt', 'Memnite']) { const o = lib.find(x => x.def.name === n); if (o) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); } } } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.p) return null; A.p = 1; return { type: 'play_land', card: { name: 'Mosswort Bridge' } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'hideaway') { hq = p; const o = p.options.find(x => x.name === 'Sol Ring'); return o ? { choose: [o.key] } : null; }
        if (p.kind === 'priority') return { type: 'pass' }; return null; } }, { maxTurns: 1 });
  const g = T.games[0], mb = g.bf.find(o => o.def.name === 'Mosswort Bridge');
  check('Mosswort Bridge (the person\'s): hideaway asks which of the top four to exile; they hide Sol Ring; it enters tapped',
    !!hq && hq.options.length === 4 && at(T, 0, 'Sol Ring') === 'exile' && !!mb && mb.tapped, { h: hq && hq.options.map(x => x.name), ring: at(T, 0, 'Sol Ring'), refused: refusals(A) });
}
for (const yes of [true, false]) {
  // Mosswort Bridge (the person's): Sol Ring hidden under it; at total power 10 they activate it and are asked "you may play".
  let mq = null;
  const { T, A } = scenario(deckOf(['Mosswort Bridge', 'Sol Ring', 'Hill Giant'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Mosswort Bridge', 'Hill Giant'] }, 1: {},
      after(T) { const g = T.games[0], mb = g.bf.find(o => o.def.name === 'Mosswort Bridge'), ring = g.you.library.find(o => o.def.name === 'Sol Ring');
        g.move(ring, 'exile'); mb.hidden = ring; mb.tapped = false; const hg = g.bf.find(o => o.def.name === 'Hill Giant'); hg.counters = { '+1/+1': 7 }; g.dirty(); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.a) return null;
        const l = ctx.legal.find(x => x.type === 'activate' && /Mosswort Bridge/.test(x.label || '') && /exiled card/.test(x.label || '')); if (!l) return null; A.a = 1; return { type: 'activate', id: l.id }; },
      ask(p) { if (p.kind === 'yesno' && /you may play Sol Ring/i.test(p.text || '')) { mq = p; return { yes }; }
        if (p.kind === 'priority') return { type: 'pass' }; return null; } }, { maxTurns: 1 });
  check(`Mosswort Bridge (the person's): at total power 10 asked "you may play" the hidden Sol Ring; ${yes ? 'yes: it is cast without paying its mana cost' : 'no: it stays exiled'}`,
    !!A.a && !!mq && (yes ? at(T, 0, 'Sol Ring') === 'battlefield' : at(T, 0, 'Sol Ring') === 'exile'), { a: A.a, m: !!mq, ring: at(T, 0, 'Sol Ring'), refused: refusals(A) });
}
{
  // Octomancer (the person's): they promise the gift (the opponent gets the Octopus); at their end step they choose the token to copy.
  let gq = null, tq = null;
  const { T, A } = scenario(deckOf(['Octomancer', real('Island', 4)], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Island', 'Island'], hand: ['Octomancer'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Octomancer' } }; },
      ask(p) { if (p.kind === 'yesno' && /gift/i.test((p.what || '') + ' ' + (p.text || '')) && !gq) { gq = p; return { yes: true }; }
        if (p.kind === 'choose' && /gift/i.test((p.what || '') + ' ' + (p.purpose || '') + ' ' + (p.text || '')) && !gq) { gq = p; return { choose: [p.options[0].key] }; }
        if (p.kind === 'choose' && p.what === 'targets' && p.options.some(x => x.name === 'Octopus')) { tq = p; const o = p.options.find(x => x.name === 'Octopus'); return { choose: [o.key] }; }
        if (p.kind === 'priority') return { type: 'pass' }; return null; } }, { maxTurns: 1 });
  const g = T.games[0], op = T.games[1];
  // The Octopus is the one token that entered this turn, so it is the one legal target (nothing to ask); at the opponent's end step
  // (another turn) no token has entered, so there is no second copy.
  check('Octomancer (the person\'s): asked about the gift; promised, the opponent creates an 8/8 Octopus; at their end step the one token that entered this turn is copied: an Octopus for them, and none at the opponent\'s end step',
    !!gq && op.bf.some(o => o.isToken && o.def.name === 'Octopus') && !tq && g.bf.filter(o => o.isToken && o.def.name === 'Octopus').length === 1,
    { g: !!gq, t: tq && tq.options.map(x => x.name), mine: g.bf.filter(o => o.isToken).map(o => o.def.name), theirs: op.bf.filter(o => o.isToken).map(o => o.def.name), refused: refusals(A) });
}

// T239: each copy's "target opponent" is its own choice; a keyword a static effect grants is shown at the table.
for (const f of ['sacrifice_forced-cards', 'copy-spell-opp', 'counter_copy-cards', 't206-cards']) for (const c of require('./fixtures/parts/' + f + '.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Twincast with Twinning Staff copies Cruel Edict twice in one resolution: the person names an opponent for each copy
  // (707.10c), not one answer reused for both (live/driver.js chooseOpponent kept it per resolving item).
  const SW = Object.assign(made({ name: 'Swamp', types: ['land'], super: ['Basic'], sub: ['Swamp'], text: '({T}: Add {B}.)' }), { qty: 5 });
  const asked = [], answers = ['player:1', 'player:2', 'player:3'];
  const { T, A } = scenario(deckOf(['Cruel Edict', 'Twincast', 'Twinning Staff', SW, 'Island', 'Island'], 'Mountain'), [deckOf(['Hill Giant'], 'Island'), deckOf(['Hill Giant'], 'Island'), deckOf(['Hill Giant'], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Island', 'Island', 'Twinning Staff'], hand: ['Cruel Edict', 'Twincast'] }, 1: { battlefield: ['Hill Giant'] }, 2: { battlefield: ['Hill Giant'] }, 3: { battlefield: ['Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.ce) return null; A.ce = 1; return { type: 'cast', card: { name: 'Cruel Edict' } }; },
      ask(p, A) {
        if (p.kind === 'priority' && p.reason === 'stack' && !A.tc) { const c = p.legal.find(a => a.card && a.card.name === 'Twincast'); if (c) { A.tc = 1; return { type: 'cast', id: c.id }; } }
        if (p.kind === 'yesno' && p.what === 'new_targets') return { yes: true };
        if (p.kind === 'choose' && p.purpose === 'player') { asked.push(p.text); return { choose: [answers[asked.length - 1] || answers[0]] }; }
        return null; } }, { maxTurns: 1 });
  const giants = [1, 2, 3].map(s => T.games[s].bf.filter(o => o.def.name === 'Hill Giant').length);
  check('Cruel Edict copied twice by one Twincast (Twinning Staff): the person is asked for an opponent three times, once per spell, each copy named', asked.length === 3 && asked.filter(t => /^Cruel Edict: choose an opponent/.test(t)).length === 3, { asked, refused: refusals(A) });
  check('…each opponent named sacrifices their Hill Giant (no answer reused)', giants.every(n => n === 0), giants);
}
{
  // Eldrazi Monument: "Creatures you control get +1/+1, have flying, and are indestructible." The keywords it grants reach the
  // table and log as a `keywords` op (the live game: Will thought a block by such a creature was illegal); printed ones are not re-said.
  const { A } = scenario(deckOf(['Eldrazi Monument', 'Grizzly Bears'], 'Plains'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Grizzly Bears'], hand: ['Eldrazi Monument'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.em) return null; A.em = 1; return { type: 'cast', card: { name: 'Eldrazi Monument' } }; } }, { maxTurns: 1 });
  const kw = A.ops.filter(op => op.type === 'keywords' && op.card && op.card.name === 'Grizzly Bears');
  check('Eldrazi Monument: the Bears\' flying and indestructible from it go out as a public keywords op with the card and a line', kw.length >= 1 && !kw[0].private && kw[0].granted.includes('flying') && kw[0].keywords.includes('indestructible') && /Grizzly Bears has flying, indestructible/.test(kw[0].text),
    A.ops.filter(op => op.type === 'keywords').map(op => op.text));
  check('…no keywords op for a creature whose keywords did not change (printed ones are the baseline)', !A.ops.some(op => op.type === 'keywords' && op.card && op.card.name !== 'Grizzly Bears' && !/flying, indestructible/.test(op.text)), A.ops.filter(op => op.type === 'keywords').map(op => op.text));
}

// ── 4. priority settings ─────────────────────────────────────────────────────
console.log('priority settings');
{
  const human = pool[0], opponents = [pool[1 % pool.length], pool[2 % pool.length], pool[0]];
  // Stops: off by default; { mine: [upkeep], theirs: [end] } stops there even with nothing to do; a settings
  // event mid-game adds "my draw step".
  const forced = {}, unforced = {};
  let toggledAt = null, drawAfter = 0, drawBefore = 0, stopsShown = true;
  const make = o => {
    const A = makeReasonableHuman(o), intent = A.intent, answer = A.answer;
    A.answer = p => { if (p.kind === 'priority' && p.forced && p.step === 'draw' && p.active === A.seat && toggledAt == null) drawBefore++; return answer(p); };
    A.intent = ctx => {
      if (ctx.kind === 'turn' && !ctx.stops) stopsShown = false;
      if (ctx.kind === 'turn' && ctx.round >= 3 && toggledAt == null) { toggledAt = ctx.round; return { type: 'settings', stop: { step: 'draw', whose: 'mine', on: true } }; }
      return intent(ctx);
    };
    return A;
  };
  for (let s = 0; s < 4; s++) {
    toggledAt = null;
    const r = checkedGame(human, opponents, 900 + s, s, make, { stops: { mine: ['upkeep'], theirs: ['end'] } });
    for (const p of r.prompts) if (p.kind === 'priority' && p.reason === 'step') {
      const mine = p.active === s, k = (mine ? 'mine:' : 'theirs:') + p.step;
      if (p.forced) forced[k] = (forced[k] || 0) + 1; else unforced[k] = (unforced[k] || 0) + 1;
      if (!p.stops || !Array.isArray(p.stops.mine)) stopsShown = false;
      if (mine && p.step === 'draw' && p.forced) drawAfter++;
    }
  }
  check('stops: forced windows open at exactly the chosen steps (my upkeep, their end steps), even with nothing to do', forced['mine:upkeep'] > 0 && forced['theirs:end'] > 0 && Object.keys(forced).every(k => ['mine:upkeep', 'theirs:end', 'mine:draw'].includes(k)), forced);
  check('…a settings event mid-game turns on a stop (my draw step) from then on', drawAfter > 0 && drawBefore === 0, { drawAfter, drawBefore });
  check('…and the stops are in the turn and priority summaries', stopsShown);
  {
    const steps = {};
    for (let s = 0; s < 2; s++) { const r = checkedGame(human, opponents, 920 + s, s, makeReasonableHuman); for (const p of r.prompts) if (p.kind === 'priority' && p.forced) steps[p.step] = 1; }
    check('…with no stops set (the default) no window is forced', !Object.keys(steps).length, steps);
  }
  let n = 0;
  const r = checkedGame(human, opponents, 950, 1, makeRandomHuman, { respond: 'never' });
  for (const p of r.prompts) if (p.kind === 'priority') n++;
  check("respond: 'never' opens no priority window", n === 0 && !!r.result, n);
}

// ── 5. escape hatch on the person's own board ───────────────────────────────
console.log('escape hatch');
{
  let tokenKey = null;
  const A = scripted({ turn(ctx, A) {
    if (ctx.kind === 'turn' && ctx.round === 2 && !A.sent) { A.sent = true; const bf = [...A.model.seats[0].zones.battlefield.values()].map(c => ({ key: c.key, name: c.name, tapped: c.tapped })); return { type: 'board', battlefield: bf.concat([{ id: 'x2', name: 'Goblin', token: true, pt: '1/1', typeLine: 'Token Creature — Goblin' }]), life: 33 }; }
    return null;
  } });
  let T = null;
  playDirect({ human: fixtures[0], opponents: [fixtures[1], fixtures[2], fixtures[0]], seed: 31, humanSeat: 0, maxTurns: 3, onTable: t => { T = t; } }, A);
  const tok = T.games[0].you.battlefield.find(o => o.extId === 'x2');
  tokenKey = tok && keyOf(tok);
  check('a board correction adds a token by hand and sets life; its ops are echoes', !!tok && A.ops.some(op => op.type === 'token' && op.echo) && A.ops.some(op => op.type === 'life' && op.seat === 0 && op.life === 33 && op.echo), { tok: !!tok });
}

// ── 6. opponents ─────────────────────────────────────────────────────────────
console.log('opponents');
{
  const decks = pool.length >= 4 ? pool : pool.concat(pool.map(d => Object.assign({}, d, { commander: d.commander + ' (copy)', name: d.name + ' copy' })));
  const picks = pickOpponents(decks[0], decks, { seed: 3 });
  check('three opponents, none with the person\'s commander', picks.length === Math.min(3, decks.length - 1) && picks.every(p => p.commander !== decks[0].commander), picks.map(p => p.commander));
  check('three different decks', new Set(picks.map(p => p.commander)).size === picks.length);
  check('deterministic for a seed', JSON.stringify(pickOpponents(decks[0], decks, { seed: 3 }).map(p => p.commander)) === JSON.stringify(picks.map(p => p.commander)));
  // at random from the whole pool: over many seeds every candidate turns up, none every time
  const many = Array.from({ length: 12 }, (_, i) => Object.assign({}, decks[i % decks.length], { commander: 'Pool ' + i, bracket: 1 + (i % 4) }));
  const seenCount = new Map();
  for (let seed = 1; seed <= 200; seed++) for (const p of pickOpponents(decks[0], many, { seed })) seenCount.set(p.commander, (seenCount.get(p.commander) || 0) + 1);
  check('opponents at random: every deck in the pool is picked across seeds, none in every game', seenCount.size === 12 && Math.max(...seenCount.values()) < 120, [...seenCount.values()]);
  check('one or two opponents when asked', pickOpponents(decks[0], many, { seed: 5, count: 1 }).length === 1 && pickOpponents(decks[0], many, { seed: 5, count: 2 }).length === 2);
  const b3 = pickOpponents(decks[0], many, { seed: 9, bracket: 3 });
  check('a bracket asked for: decks of that bracket', b3.length === 3 && b3.every(p => p.bracket === 3), b3.map(p => p.bracket));
  const few = many.filter(p => p.bracket !== 1 || p.commander === 'Pool 0');
  const b1 = pickOpponents(decks[0], few, { seed: 9, bracket: 1 });
  check('…too few of it: the one there is, then the nearest bracket', b1[0].bracket === 1 && b1.slice(1).every(p => p.bracket === 2), b1.map(p => p.bracket));
  const gc = new Set(['sol ring', 'rhystic study', 'cyclonic rift', 'demonic tutor']);
  const list = names => ({ cards: names.map(name => ({ name })) });
  check('bracket from Game Changers: none 2, one to three 3, four or more 4, a weakened list with none 1, unknown list null',
    bracketOf(list(['Forest']), gc) === 2 && bracketOf(list(['Rhystic Study']), gc) === 3 && bracketOf(list(['Sol Ring', 'Rhystic Study', 'Cyclonic Rift', 'Demonic Tutor']), gc) === 4
      && bracketOf(Object.assign(list(['Forest']), { weak: true }), gc) === 1 && bracketOf(list(['Sol Ring']), null) === null);
}

// (MR cards, the house Meren deck: where the person chooses — Deathrite Shaman's target card in any graveyard (their own
// included, chosen as the ability goes on the stack), Braids, Arisen Nightmare's "you may sacrifice" (or none); AI side and
// every sentence in scripts/sim-playtest-mr-test.js)
for (const c of require('./fixtures/playtest-cards-mr.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Deathrite Shaman {B},{T}: the person picks their own Lightning Bolt, not the AI's Divination (the default)
  let q = null;
  const { T, A } = scenario(deckOf(['Deathrite Shaman', 'Lightning Bolt'], 'Swamp'), [deckOf(['Divination'], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Deathrite Shaman'], graveyard: ['Lightning Bolt'] }, 1: { graveyard: ['Divination'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; const l = ctx.legal.find(x => x.type === 'activate' && /instant or sorcery/.test((x.label || '') + ' ' + (x.text || ''))); A.l = l; if (!l) return null; A.c = 1; return { type: 'activate', id: l.id }; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'exile' && /Deathrite/.test(p.text || '')) { q = p; const o = p.options.find(x => x.name === 'Lightning Bolt'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  check('Deathrite Shaman (the person\'s): {B},{T} offered; asked which instant or sorcery card in a graveyard (theirs and the AI\'s both offered)', !!A.l && !!q && q.options.some(x => x.name === 'Lightning Bolt') && q.options.some(x => x.name === 'Divination'), { l: !!A.l, q: q && q.options.map(o => o.name), refused: refusals(A) });
  check('…their own Lightning Bolt is exiled, Divination stays; the opponent loses 2 life', at(T, 0, 'Lightning Bolt') === 'exile' && at(T, 1, 'Divination') === 'graveyard' && T.games[1].you.life === 38, { bolt: at(T, 0, 'Lightning Bolt'), div: at(T, 1, 'Divination'), life: T.games[1].you.life });
}
{
  // Braids, Arisen Nightmare: at the person's end step they sacrifice Hill Giant; the AI (no token) does not answer: it loses 2,
  // the person draws (compared with the same table where the person chooses none)
  const run = pick => { let q = null;
    const r = scenario(deckOf(['Braids, Arisen Nightmare', 'Llanowar Elves', 'Hill Giant'], 'Swamp'), [deckOf(['Ornithopter'], 'Island')],
      { 0: { battlefield: ['Swamp', 'Braids, Arisen Nightmare', 'Llanowar Elves', 'Hill Giant'] }, 1: { battlefield: ['Ornithopter'] } },
      { turn() { return null; },
        ask(p) { if (p.kind === 'choose' && p.what === 'sacrifice' && /Braids/.test(p.text || '') && !q) { q = p; const o = pick && p.options.find(x => x.name === pick); return { choose: o ? [o.key] : [] }; } return null; } }, { maxTurns: 1 });
    return Object.assign(r, { q }); };
  const yes = run('Hill Giant'), no = run(null), q = yes.q;
  check('Braids (the person\'s): at their end step asked what to sacrifice, with none allowed (min 0); Braids, Llanowar Elves, Hill Giant and Swamp offered', !!q && q.min === 0 && ['Braids, Arisen Nightmare', 'Llanowar Elves', 'Hill Giant', 'Swamp'].every(n => q.options.some(x => x.name === n)), q && { min: q.min, o: q.options.map(o => o.name), refused: refusals(yes.A) });
  check('…Hill Giant sacrificed; the AI keeps Ornithopter, loses 2 life, and the person draws one card more than when choosing none', at(yes.T, 0, 'Hill Giant') === 'graveyard' && at(yes.T, 1, 'Ornithopter') === 'battlefield' && yes.T.games[1].you.life === 38 && yes.T.games[0].you.hand.length === no.T.games[0].you.hand.length + 1,
    { giant: at(yes.T, 0, 'Hill Giant'), life: yes.T.games[1].you.life, hand: [yes.T.games[0].you.hand.length, no.T.games[0].you.hand.length] });
  check('…choosing none: nothing sacrificed and the AI loses no life', !!no.q && at(no.T, 0, 'Hill Giant') === 'battlefield' && at(no.T, 0, 'Llanowar Elves') === 'battlefield' && no.T.games[1].you.life === 40, { life: no.T.games[1].you.life });
}

{
  // Meren of Clan Nel Toth: at the person's end step they choose target creature card in their graveyard; both offered (not only the one that would return)
  let q = null;
  const { T, A } = scenario(deckOf(['Meren of Clan Nel Toth', 'Hill Giant', 'Llanowar Elves'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', 'Meren of Clan Nel Toth'], graveyard: ['Hill Giant', 'Llanowar Elves'] }, 1: {} },
    { turn() { return null; },
      ask(p) { if (p.kind === 'choose' && /Meren/.test(p.text || '') && !q) { q = p; const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  check('Meren (the person\'s): at their end step asked to choose target creature card in their graveyard; Hill Giant and Llanowar Elves both offered', !!q && ['Hill Giant', 'Llanowar Elves'].every(n => q.options.some(x => x.name === n)), q && { o: q.options.map(o => o.name), text: q.text, refused: refusals(A) });
  check('…Hill Giant (mana value 4, no experience counters) goes to their hand; Llanowar Elves stays in the graveyard', at(T, 0, 'Hill Giant') === 'hand' && at(T, 0, 'Llanowar Elves') === 'graveyard', { giant: at(T, 0, 'Hill Giant'), elf: at(T, 0, 'Llanowar Elves') });
}

{
  // Scry: Preordain cast by the person (scry 2). Top of library: Hill Giant, Sol Ring, Ornithopter. They keep both and
  // put Sol Ring on top of Hill Giant, so Preordain then draws Sol Ring and Hill Giant is the next card.
  let qa = null, qo = null, TT = null;
  const { T, A } = scenario(deckOf(['Preordain', 'Hill Giant', 'Sol Ring', 'Ornithopter'], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Island'], hand: ['Preordain'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.c) return null; A.c = 1;
        const lib = TT.games[0].you.library; for (const n of ['Ornithopter', 'Sol Ring', 'Hill Giant']) { const i = lib.findIndex(o => o.def.name === n); lib.unshift(lib.splice(i, 1)[0]); }
        return { type: 'cast', card: { name: 'Preordain' } }; },
      ask(p) {
        if (p.kind === 'choose' && p.what === 'scry' && !qa) { qa = p; return { choose: [] }; }
        if (p.kind === 'choose' && p.what === 'order' && p.purpose === 'scry_top' && !qo) { qo = p; return { choose: ['Sol Ring', 'Hill Giant'].map(n => p.options.find(o => o.name === n).key) }; }
        return null; } }, { maxTurns: 1 });
  check('Scry (Preordain, the person\'s): asked which of the top two go to the bottom (none allowed), then the order of the two kept on top', !!qa && qa.min === 0 && qa.options.length === 2 && !!qo && qo.min === 2 && qo.max === 2, { qa: qa && qa.options.map(o => o.name), qo: qo && qo.options.map(o => o.name), refused: refusals(A) });
  check('…Sol Ring was put on top, so Preordain drew it; Hill Giant is now the top card', at(T, 0, 'Sol Ring') !== 'library' && T.games[0].you.library[0].def.name === 'Hill Giant', { ring: at(T, 0, 'Sol Ring'), top: T.games[0].you.library[0].def.name });
}
{
  // Scry 2 with both to the bottom: the person orders the bottom too
  let qb = null, TT = null;
  const { T, A } = scenario(deckOf(['Preordain', 'Hill Giant', 'Sol Ring', 'Ornithopter'], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Island'], hand: ['Preordain'] }, 1: {}, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.c) return null; A.c = 1;
        const lib = TT.games[0].you.library; for (const n of ['Ornithopter', 'Sol Ring', 'Hill Giant']) { const i = lib.findIndex(o => o.def.name === n); lib.unshift(lib.splice(i, 1)[0]); }
        return { type: 'cast', card: { name: 'Preordain' } }; },
      ask(p) {
        if (p.kind === 'choose' && p.what === 'scry') return { choose: p.options.map(o => o.key) };
        if (p.kind === 'choose' && p.what === 'order' && p.purpose === 'scry_bottom' && !qb) { qb = p; return { choose: ['Hill Giant', 'Sol Ring'].map(n => p.options.find(o => o.name === n).key) }; }
        return null; } }, { maxTurns: 1 });
  const lib = T.games[0].you.library;
  check('Scry, both to the bottom: asked their order; the last picked (Sol Ring) is the bottom card, Hill Giant just above it; Preordain drew Ornithopter', !!qb && lib[lib.length - 1].def.name === 'Sol Ring' && lib[lib.length - 2].def.name === 'Hill Giant' && at(T, 0, 'Ornithopter') !== 'library',
    { qb: qb && qb.options.map(o => o.name), bottom: lib.slice(-2).map(o => o.def.name), orn: at(T, 0, 'Ornithopter'), refused: refusals(A) });
}

// (WZ cards, the house Wilhelt deck: where the person chooses or pays — Relentless Dead's {B} and its {X} target (chosen as
// the trigger goes on the stack; X paid on resolution), Poppet Stitcher's "you may transform", The Scarab God's target card in
// any graveyard (their own too), Empty the Laboratory's X; AI side and every sentence in scripts/sim-playtest-wz-test.js)
for (const c of require('./fixtures/playtest-cards-wz.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Relentless Dead: the person bolts their own Relentless Dead; asked to pay {B} (yes), to choose the {X} trigger's target
  // (Walking Corpse, not Diregraf Ghoul), then to pay {2}
  let tq = null; const pays = [];
  const { T, A } = scenario(deckOf(['Relentless Dead', 'Lightning Bolt', 'Mountain', 'Walking Corpse', 'Diregraf Ghoul'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Mountain', 'Swamp', 'Swamp', 'Swamp', 'Relentless Dead'], hand: ['Lightning Bolt'], graveyard: ['Walking Corpse', 'Diregraf Ghoul'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; const l = ctx.legal.find(x => x.type === 'cast' && x.card && x.card.name === 'Lightning Bolt'); return l ? { type: 'cast', id: l.id } : null; },
      ask(p) {
        if (p.kind === 'choose' && /Lightning Bolt/.test(p.text || '')) { const o = p.options.find(x => x.name === 'Relentless Dead'); return o ? { choose: [o.key] } : null; }
        if (p.kind === 'choose' && p.what === 'cards' && (p.options || []).some(x => x.name === 'Walking Corpse') && !tq) { tq = p; const o = p.options.find(x => x.name === 'Walking Corpse'); return o ? { choose: [o.key] } : null; }
        if (p.kind === 'yesno' && p.what === 'may_pay' && /Relentless Dead/.test(p.text || '')) { pays.push(p.text); return { yes: true }; }
        return null; } }, { maxTurns: 1 });
  check('Relentless Dead (the person\'s): the {X} trigger asks for its target as it goes on the stack: Walking Corpse and Diregraf Ghoul offered (not itself: "another")', !!tq && ['Walking Corpse', 'Diregraf Ghoul'].every(n => tq.options.some(x => x.name === n)) && !tq.options.some(x => x.name === 'Relentless Dead'), tq && tq.options.map(x => x.name));
  check('…the prompt names the card that asks ("Relentless Dead: Choose a card …")', !!tq && /^Relentless Dead: Choose a card/.test(tq.text || ''), tq && tq.text);
  check('…asked to pay {B} and to pay {2} (X = the chosen card\'s mana value)', pays.some(t => /\{B\}/.test(t)) && pays.some(t => /\{2\}/.test(t)), pays);
  check('…Relentless Dead back in hand; Walking Corpse on the battlefield; Diregraf Ghoul still in the graveyard', at(T, 0, 'Relentless Dead') === 'hand' && at(T, 0, 'Walking Corpse') === 'battlefield' && at(T, 0, 'Diregraf Ghoul') === 'graveyard', { rd: at(T, 0, 'Relentless Dead'), wc: at(T, 0, 'Walking Corpse'), dg: at(T, 0, 'Diregraf Ghoul') });
}
{
  // The Scarab God: the person picks their own Walking Corpse, not the AI's Llanowar Elves
  let q = null;
  const { T, A } = scenario(deckOf(['The Scarab God', 'Walking Corpse', 'Island', 'Island'], 'Swamp'), [deckOf(['Llanowar Elves'], 'Forest')],
    { 0: { battlefield: ['Swamp', 'Swamp', 'Island', 'Island', 'The Scarab God'], graveyard: ['Walking Corpse'] }, 1: { graveyard: ['Llanowar Elves'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; const l = ctx.legal.find(x => x.type === 'activate' && /Exile target creature card/.test((x.label || '') + ' ' + (x.text || ''))); A.l = l; if (!l) return null; A.c = 1; return { type: 'activate', id: l.id }; },
      ask(p) { if (p.kind === 'choose' && /Scarab God/.test(p.text || '') && !q) { q = p; const o = p.options.find(x => x.name === 'Walking Corpse'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const cp = T.games[0].bf.find(o => o.isToken && o.def.name === 'Walking Corpse');
  check('The Scarab God (the person\'s): asked which creature card in a graveyard (theirs and the AI\'s both offered)', !!A.l && !!q && ['Walking Corpse', 'Llanowar Elves'].every(n => q.options.some(x => x.name === n)), q && q.options.map(x => x.name));
  check('…their Walking Corpse is exiled and a 4/4 black Zombie token copy of it is made; the Elves stay', T.games[0].you.exile.some(o => o.def.name === 'Walking Corpse') && !!cp && T.games[0].chars(cp).power === 4 && at(T, 1, 'Llanowar Elves') === 'graveyard', { wc: at(T, 0, 'Walking Corpse'), cp: !!cp });
}
{
  // Empty the Laboratory: the person chooses X = 1 of their two Zombies and which one to sacrifice
  let xq = null, sq = null;
  const { T, A } = scenario(deckOf(['Empty the Laboratory', 'Diregraf Ghoul', 'Gravecrawler', 'Walking Corpse'], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Diregraf Ghoul', 'Gravecrawler'], hand: ['Empty the Laboratory'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; const l = ctx.legal.find(x => x.type === 'cast' && x.card && x.card.name === 'Empty the Laboratory'); return l ? { type: 'cast', id: l.id } : null; },
      ask(p) {
        if (p.kind === 'x') { xq = p; return { value: 1 }; }
        if (p.kind === 'choose' && p.what === 'sacrifice' && !sq) { sq = p; const o = p.options.find(x => x.name === 'Gravecrawler'); return o ? { choose: [o.key] } : null; }
        return null; } }, { maxTurns: 1 });
  check('Empty the Laboratory (the person\'s): asked for X', !!xq, xq);
  check('…X = 1: asked which Zombie to sacrifice; Gravecrawler goes, Diregraf Ghoul stays; one Zombie creature card from the library comes in', !!sq && at(T, 0, 'Gravecrawler') !== 'battlefield' && at(T, 0, 'Diregraf Ghoul') === 'battlefield' && at(T, 0, 'Walking Corpse') === 'battlefield', { sq: !!sq, gc: at(T, 0, 'Gravecrawler'), wc: at(T, 0, 'Walking Corpse') });
}
{
  // Poppet Stitcher: three Zombie tokens from three Opts, then at the person's next upkeep "you may transform" — declined: it stays
  const asks = [];
  const { T, A } = scenario(deckOf(['Poppet Stitcher', 'Opt', 'Opt', 'Opt'], 'Island'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Poppet Stitcher'], hand: ['Opt', 'Opt', 'Opt'] }, 1: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null; const l = ctx.legal.find(x => x.type === 'cast' && x.card && x.card.name === 'Opt'); return l ? { type: 'cast', id: l.id } : null; },
      ask(p) { if (p.kind === 'yesno' && p.what === 'may' && /Poppet Stitcher/.test(p.text || '')) { asks.push(p.text); return { yes: false }; } return null; } }, { maxTurns: 2 });
  const toks = T.games[0].bf.filter(o => o.isToken && o.def.name === 'Zombie').length;
  check('Poppet Stitcher (the person\'s): three Opts, three Zombie tokens; at their next upkeep asked "you may transform"; declined, it is still Poppet Stitcher', toks >= 3 && asks.length >= 1 && T.games[0].bf.some(o => o.def.name === 'Poppet Stitcher'), { toks, asks, bf: T.games[0].bf.map(o => o.def.name) });
}

// (VN cards, the owner's Vren deck: where the person chooses or pays — which opponent gets Akroan Horse, Curse of the
// Swine's X and its targets (their own creature and a token too), Flare of Malice's "sacrifice a nontoken black creature"
// instead of its mana cost, Kaya's Ghostform's host (a planeswalker of theirs; never an opponent's creature), Myrkul's
// Edict's "choose an opponent"; AI side and every sentence in scripts/sim-playtest-vn-test.js)
for (const c of require('./fixtures/playtest-cards-vn.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Akroan Horse: "an opponent gains control of it" — the person chooses which (seat 2, not the default)
  let q = null;
  const { T, A } = scenario(deckOf(['Akroan Horse'], 'Plains'), [deckOf([], 'Island'), deckOf([], 'Island')],
    { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains'], hand: ['Akroan Horse'] }, 1: {}, 2: {} },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Akroan Horse' } }; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'player' && /Akroan Horse/.test(p.text || '')) { q = p; const o = p.options.find(x => x.seat === 2); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  check('Akroan Horse (the person\'s): asked which opponent gains control of it (both offered); the one chosen (seat 2) controls it', !!q && q.options.length === 2 && T.games[2].bf.some(o => o.def.name === 'Akroan Horse') && !T.games[0].bf.some(o => o.def.name === 'Akroan Horse') && !T.games[1].bf.some(o => o.def.name === 'Akroan Horse'),
    { q: q && q.options.map(o => o.seat), s2: T.games[2].bf.map(o => o.def.name), refused: refusals(A) });
}
{
  // Curse of the Swine: X = 2 (of up to 3), aimed at the person's own Hill Giant and the AI's Soldier token: each controller gets a Boar
  let q = null, xq = null;
  const { T, A } = scenario(deckOf(['Curse of the Swine', 'Hill Giant'], 'Island'), [deckOf(['Memnite'], 'Island')],
    { 0: { battlefield: ['Island', 'Island', 'Island', 'Island', 'Island', 'Hill Giant'], hand: ['Curse of the Swine'] }, 1: { battlefield: ['Memnite'] },
      after(T) { const h = T.games[1]; h.createToken(require('../engine2/sim').cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1', colors: ['W'] })); } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; const l = ctx.legal.find(x => x.type === 'cast' && x.card && x.card.name === 'Curse of the Swine'); return l ? { type: 'cast', id: l.id } : null; },
      ask(p) {
        if (p.kind === 'x') { xq = p; return { value: 2 }; }
        if (p.kind === 'choose' && p.purpose === 'exile') { q = p; const ks = p.options.filter(x => (x.name === 'Hill Giant' && x.seat === 0) || (x.name === 'Soldier' && x.seat === 1)).map(x => x.key); return { choose: ks }; }
        return null; } }, { maxTurns: 1 });
  const boars = s => T.games[s].bf.filter(o => o.isToken && o.def.name === 'Boar').length;
  check('Curse of the Swine (the person\'s): X may go up to 3 (their mana, three creatures: their own Hill Giant, the AI\'s Memnite and Soldier token), not only the opponents\' non-token creatures (1)', !!xq && xq.max === 3, xq);
  check('…two targets asked for; their own Hill Giant and the AI\'s Soldier token are offered', !!q && q.min <= 2 && q.max === 2 && q.options.some(x => x.name === 'Hill Giant' && x.seat === 0) && q.options.some(x => x.name === 'Soldier' && x.seat === 1), q && { min: q.min, max: q.max, o: q.options.map(x => x.name + '@' + x.seat) });
  check('…both exiled; the person gets a Boar for Hill Giant, the AI one for its token; Memnite untouched', at(T, 0, 'Hill Giant') === 'exile' && !T.games[1].bf.some(o => o.def.name === 'Soldier') && boars(0) === 1 && boars(1) === 1 && at(T, 1, 'Memnite') === 'battlefield',
    { giant: at(T, 0, 'Hill Giant'), boars: [boars(0), boars(1)], refused: refusals(A) });
}
{
  // Flare of Malice: cast for its other cost — sacrifice a nontoken black creature (two offered; the person picks Vampire Nighthawk)
  let q = null;
  const { T, A } = scenario(deckOf(['Flare of Malice', 'Vampire Nighthawk', 'Gray Merchant of Asphodel'], 'Plains'), [deckOf(['Hill Giant', 'Memnite'], 'Island')],
    { 0: { battlefield: ['Plains', 'Vampire Nighthawk', 'Gray Merchant of Asphodel'], hand: ['Flare of Malice'] }, 1: { battlefield: ['Hill Giant', 'Memnite'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; const l = ctx.legal.find(x => x.type === 'cast' && x.card && x.card.name === 'Flare of Malice' && x.mode === 'subst'); A.l = l; return l ? { type: 'cast', id: l.id } : null; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'alternative_cost') { q = p; const o = p.options.find(x => x.name === 'Vampire Nighthawk'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  check('Flare of Malice (the person\'s): offered for its other cost with only a Plains (no black mana); asked which nontoken black creature to sacrifice', !!A.l && !!q && q.options.length === 2, { l: !!A.l, q: q && q.options.map(o => o.name), refused: refusals(A) });
  check('…Vampire Nighthawk sacrificed, Gray Merchant kept, no land tapped; the AI sacrifices Hill Giant (the greatest mana value), Memnite stays', at(T, 0, 'Vampire Nighthawk') === 'graveyard' && at(T, 0, 'Gray Merchant of Asphodel') === 'battlefield' && !T.games[0].bf.some(o => o.def.isLand && o.tapped) && at(T, 1, 'Hill Giant') === 'graveyard' && at(T, 1, 'Memnite') === 'battlefield',
    { nh: at(T, 0, 'Vampire Nighthawk'), gm: at(T, 0, 'Gray Merchant of Asphodel'), giant: at(T, 1, 'Hill Giant'), mem: at(T, 1, 'Memnite') });
}
{
  // Kaya's Ghostform: the host list is the person's creatures and planeswalkers; the AI's creature is not on it
  let q = null;
  const { T, A } = scenario(deckOf(["Kaya's Ghostform", 'Hill Giant', 'Liliana of the Veil'], 'Swamp'), [deckOf(['Craw Wurm'], 'Island')],
    { 0: { battlefield: ['Swamp', 'Hill Giant', 'Liliana of the Veil'], hand: ["Kaya's Ghostform"] }, 1: { battlefield: ['Craw Wurm'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: "Kaya's Ghostform" } }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'aura_host') { q = p; const o = p.options.find(x => x.name === 'Liliana of the Veil'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const gf = T.games[0].bf.find(o => o.def.name === "Kaya's Ghostform");
  check('Kaya\'s Ghostform (the person\'s): asked which creature or planeswalker of theirs to enchant — Hill Giant and Liliana, not the AI\'s Craw Wurm', !!q && q.options.length === 2 && q.options.some(x => x.name === 'Liliana of the Veil') && q.options.some(x => x.name === 'Hill Giant') && !q.options.some(x => x.name === 'Craw Wurm'),
    { q: q && q.options.map(o => o.name), refused: refusals(A) });
  const log0 = T.games[0].log.map(l => l.text || String(l)), died = log0.findIndex(l => /Liliana of the Veil has no loyalty left/.test(l));
  check('…it enchants Liliana; when the AI\'s Craw Wurm attacks her to 0 loyalty, Ghostform returns her to the battlefield under the person\'s control (the Aura itself in the graveyard)',
    died >= 0 && log0.slice(died).some(l => /return Liliana of the Veil → battlefield/.test(l)) && at(T, 0, 'Liliana of the Veil') === 'battlefield' && at(T, 0, "Kaya's Ghostform") === 'graveyard' && (!gf || gf.attachedTo && gf.attachedTo.def.name === 'Liliana of the Veil'),
    { gf: at(T, 0, "Kaya's Ghostform"), lil: at(T, 0, 'Liliana of the Veil'), log: log0.slice(-6) });
}
{
  // Myrkul's Edict, a 5: "Choose an opponent" — the person's choice stands (seat 2, the one with more creatures)
  let q = null;
  const { T, A } = scenario(deckOf(["Myrkul's Edict"], 'Swamp'), [deckOf(['Memnite'], 'Island'), deckOf(['Hill Giant', 'Craw Wurm'], 'Island')],
    { 0: { battlefield: ['Swamp', 'Swamp'], hand: ["Myrkul's Edict"] }, 1: { battlefield: ['Memnite'] }, 2: { battlefield: ['Hill Giant', 'Craw Wurm'] }, after(T) { T.games[0].rng = () => 0.225; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: "Myrkul's Edict" } }; },
      ask(p) { if (p.kind === 'choose' && p.purpose === 'player') { q = p; const o = p.options.find(x => x.seat === 2); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const gone2 = ['Hill Giant', 'Craw Wurm'].filter(n => at(T, 2, n) === 'graveyard').length;
  check('Myrkul\'s Edict (the person\'s), rolling 5: asked to choose an opponent; the one chosen (seat 2) sacrifices one creature, the other (seat 1) nothing', !!q && gone2 === 1 && at(T, 1, 'Memnite') === 'battlefield',
    { q: q && q.options.map(o => o.seat), gone2, mem: at(T, 1, 'Memnite'), refused: refusals(A) });
}
{
  // Tribute to Horobi at two lore counters: the third comes in the person's main phase, Echo of Death's Wail arrives (haste) and
  // attacks; "you may sacrifice another creature": asked yes/no, then which (Memnite); a card is drawn
  let may = null, which = null, h0 = null;
  const { T, A } = scenario(deckOf(["Tribute to Horobi // Echo of Death's Wail", 'Memnite', 'Hill Giant'], 'Swamp'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Swamp', "Tribute to Horobi // Echo of Death's Wail", 'Memnite', 'Hill Giant'] }, 1: {},
      after(T) { const s = T.games[0].bf.find(o => /Tribute/.test(o.def.name)); s.counters = { lore: 2 }; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.att) return null; A.att = 1; h0 = A.T.games[0].you.hand.length; return { type: 'attack', attacks: [{ card: { name: "Echo of Death's Wail" }, target: 'player:1' }] }; },
      ask(p, A) {
        if (p.kind === 'yesno' && /Echo of Death's Wail/.test(p.text || '')) { may = p; return { yes: true }; }
        if (p.kind === 'choose' && p.what === 'sacrifice' && /Echo of Death's Wail/.test(p.text || (p.source && p.source.name) || '')) { which = p; const o = p.options.find(x => x.name === 'Memnite'); return o ? { choose: [o.key] } : null; }
        return null; } }, { maxTurns: 1 });
  check('Tribute to Horobi (the person\'s): chapter III in their main phase — Echo of Death\'s Wail is on their battlefield, and attacks the same turn (haste)', T.games[0].bf.some(o => o.def.name === "Echo of Death's Wail") && A.ops.some(op => /attack/i.test(op.type || '') && /Echo/.test(JSON.stringify(op))), { bf: T.games[0].bf.map(o => o.def.name), refused: refusals(A) });
  check('…"If you do, draw a card": one card more in hand than before the attack', h0 != null && T.games[0].you.hand.length >= h0 + 1, { h0, h: T.games[0].you.hand.length });
  check('…"you may sacrifice another creature": asked yes/no, then which — Memnite and Hill Giant offered, not Echo itself; Memnite sacrificed', !!may && !!which && which.options.some(x => x.name === 'Hill Giant') && !which.options.some(x => /Echo/.test(x.name || '')) && at(T, 0, 'Memnite') === 'graveyard' && at(T, 0, 'Hill Giant') === 'battlefield',
    { may: !!may, which: which && which.options.map(x => x.name), mem: at(T, 0, 'Memnite') });
}

// (edgar-vampires house deck: the AI side of each is in scripts/sim-playtest-ed-test.js)
for (const c of require('./fixtures/playtest-cards-ed.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  // Sorin, Imperious Bloodlord (the person's): "+1: You may sacrifice a Vampire. When you do, Sorin deals 3 damage to any
  // target and you gain 3 life." The person says yes to the sacrifice; the reflexive trigger (603.12) then goes on the stack
  // and the person picks its target as it does (an opponent's creature here).
  let TT = null; const asks = [];
  const { A } = scenario(deckOf(['Sorin, Imperious Bloodlord', 'Vampire Nighthawk'], 'Swamp'), [deckOf(['Hill Giant'], 'Island')],
    { 0: { battlefield: ['Sorin, Imperious Bloodlord', 'Vampire Nighthawk', 'Swamp'] }, 1: { battlefield: ['Hill Giant', 'Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; const a = ctx.legal.find(x => /Sorin, Imperious Bloodlord \(\+1\): You may sacrifice a Vampire/.test(x.label)); return a ? { type: 'activate', id: a.id } : null; },
      ask(p) { asks.push(p);
        if (p.kind === 'yesno') return { yes: true };
        if (p.kind === 'choose' && p.what === 'sacrifice') { const o = p.options.find(x => x.name === 'Vampire Nighthawk'); return o ? { choose: [o.key] } : null; }
        if (p.kind === 'choose') { const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; }
        return null; } }, { maxTurns: 1 });
  const g = TT.games[0], foe = TT.games[1];
  const tq = asks.find(p => p.kind === 'choose' && p.options.some(o => o.name === 'Hill Giant'));
  const mq = asks.findIndex(p => p.kind === 'yesno' && /sacrifice a Vampire/i.test(p.text || '')), ti = asks.findIndex(p => p.kind === 'choose' && p.what === 'targets');
  check('Sorin (the person\'s) +1: the person is asked "you may sacrifice a Vampire?" before the target is chosen', mq >= 0 && ti > mq, asks.map(p => p.kind + ':' + p.what + ':' + p.text));
  check('Sorin (the person\'s) +1: the person sacrifices the Vampire, then picks the reflexive trigger\'s target from every legal one (players too)', g.you.graveyard.some(o => o.def.name === 'Vampire Nighthawk') && !!tq && tq.options.some(o => o.kind === 'player' && o.seat === 1) && tq.options.some(o => o.kind === 'player' && o.seat === 0), { asks: asks.map(p => p.kind + ':' + p.what + ':' + (p.options || []).map(o => o.name).join('/')), refused: refusals(A) });
  check('…Sorin deals 3 damage to the Hill Giant it picked (dies) and the person gains 3 life; Sorin goes to 5 loyalty', at(TT, 1, 'Hill Giant') === 'graveyard' && g.you.life === 43 && g.bf.find(o => o.def.name === 'Sorin, Imperious Bloodlord').counters.loyalty === 5, { giant: at(TT, 1, 'Hill Giant'), life: g.you.life });
}
{
  // …the person declines the sacrifice: nothing is sacrificed and no reflexive trigger
  let TT = null; const asks = [];
  scenario(deckOf(['Sorin, Imperious Bloodlord', 'Vampire Nighthawk'], 'Swamp'), [deckOf(['Hill Giant'], 'Island')],
    { 0: { battlefield: ['Sorin, Imperious Bloodlord', 'Vampire Nighthawk', 'Swamp'] }, 1: { battlefield: ['Hill Giant', 'Island'] }, after(T) { TT = T; } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; const a = ctx.legal.find(x => /Sorin, Imperious Bloodlord \(\+1\): You may sacrifice a Vampire/.test(x.label)); return a ? { type: 'activate', id: a.id } : null; },
      ask(p) { asks.push(p); if (p.kind === 'yesno' && /sacrifice a Vampire/i.test(p.text || '')) return { yes: false }; return null; } }, { maxTurns: 1 });
  const g = TT.games[0];
  check('Sorin (the person\'s) +1, declined: the Vampire stays, no target is asked for, no damage, no life', at(TT, 0, 'Vampire Nighthawk') === 'battlefield' && !asks.some(p => p.what === 'targets') && g.you.life === 40 && at(TT, 1, 'Hill Giant') === 'battlefield', { asks: asks.map(p => p.kind + ':' + p.what), life: g.you.life });
}
// (MU cards, the house Muldrotha deck: where the person chooses or pays — The Gitrog Monster's "unless you sacrifice a land"
// (declined, then accepted), Kheru Goldkeeper's Renew aimed at an opponent's creature; AI side and every sentence in
// scripts/sim-playtest-mu-test.js)
for (const c of require('./fixtures/playtest-cards-mu.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
for (const keep of [false, true]) {
  // The Gitrog Monster (the person's), at their upkeep with two Forests: asked; no sacrifices Gitrog, yes asks which land
  let asked = null, which = null;
  const { T, A } = scenario(deckOf(['The Gitrog Monster'], 'Forest'), [deckOf([], 'Island')],
    { 0: { battlefield: ['Forest', 'Forest', 'The Gitrog Monster'] }, 1: {} },
    { turn() { return null; },
      ask(p) {
        if (p.kind === 'yesno' && p.what === 'unless' && /Gitrog/.test(p.text || '')) { asked = p; return { yes: keep }; }
        if (p.kind === 'choose' && p.what === 'sacrifice') { which = p; return { choose: [p.options[0].key] }; }
        return null; } }, { maxTurns: 1 });
  const lands = T.games[0].bf.filter(o => o.def.isLand).length;
  check(`The Gitrog Monster (the person's): at their upkeep asked whether to sacrifice a land; ${keep ? 'yes: asked which (two Forests), one goes, Gitrog stays and a card is drawn' : 'no: Gitrog is sacrificed, both Forests stay'}`,
    !!asked && (keep ? !!which && which.options.length === 2 && which.options.every(o => o.name === 'Forest') && at(T, 0, 'The Gitrog Monster') === 'battlefield' && lands === 1 : !which && at(T, 0, 'The Gitrog Monster') === 'graveyard' && lands === 2),
    { asked: asked && asked.text, which: which && which.options.map(o => o.name), gitrog: at(T, 0, 'The Gitrog Monster'), lands, refused: refusals(A) });
}
{
  // Kheru Goldkeeper's Renew from the person's graveyard: every creature is offered (theirs and the AI's); the AI's Hill Giant gets the counters
  let q = null;
  const { T, A } = scenario(deckOf(['Kheru Goldkeeper', 'Memnite', 'Swamp', 'Forest'], 'Island'), [deckOf(['Hill Giant'], 'Island')],
    { 0: { battlefield: ['Island', 'Island', 'Swamp', 'Forest', 'Island', 'Memnite'], graveyard: ['Kheru Goldkeeper'] }, 1: { battlefield: ['Hill Giant'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; const l = ctx.legal.find(x => x.type === 'activate' && x.card && x.card.name === 'Kheru Goldkeeper'); A.l = l; if (!l) return null; A.c = 1; return { type: 'activate', id: l.id }; },
      ask(p) { if (p.kind === 'choose' && p.what === 'targets') { q = p; const o = p.options.find(x => x.name === 'Hill Giant'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const hg = T.games[1].bf.find(o => o.def.name === 'Hill Giant');
  check('Kheru Goldkeeper (the person\'s): Renew offered from the graveyard in their main phase; the target list has their Memnite and the AI\'s Hill Giant', !!A.l && !!q && q.options.some(o => o.name === 'Memnite' && o.seat === 0) && q.options.some(o => o.name === 'Hill Giant' && o.seat === 1),
    { l: !!A.l, q: q && q.options.map(o => o.name + '@' + o.seat), refused: refusals(A) });
  check('…Kheru exiled; Hill Giant has two +1/+1 counters and a flying counter (5/5, flying)', at(T, 0, 'Kheru Goldkeeper') === 'exile' && !!hg && (hg.counters || {})['+1/+1'] === 2 && (hg.counters || {}).flying === 1 && T.games[1].chars(hg).power === 5 && T.games[1].chars(hg).keywords.has('flying'),
    { kheru: at(T, 0, 'Kheru Goldkeeper'), counters: hg && hg.counters });
}

// ── 7. worker path, batch untouched ──────────────────────────────────────────
console.log('worker and batch');
(async () => {
  const human = pool[0], opponents = [pool[1 % pool.length], pool[2 % pool.length], pool[0]];
  const a = [], b = [];
  const A1 = makeRandomHuman({ seed: 9, onOp: op => a.push(op.text) });
  const r1 = playDirect({ human, opponents, seed: 9, humanSeat: 2 }, A1);
  const A2 = makeRandomHuman({ seed: 9, onOp: op => b.push(op.text) });
  const e2 = A2.emit; A2.emit = async op => { e2(op); await null; };
  const r2 = await runLive({ human, opponents, seed: 9, humanSeat: 2 }, A2).done;
  const i = a.findIndex((t, k) => t !== b[k]);
  check('a game through the worker gives the same operations as in-thread', a.length === b.length && i < 0 && r1.reason === r2.reason, { i, a: a[i], b: b[i], la: a.length, lb: b.length });
  check('the not-read list comes back with the result, the same through the worker', Array.isArray(r2.unread) && JSON.stringify(r1.unread) === JSON.stringify(r2.unread), { a: r1.unread.length, b: r2.unread.length });
  // Abnormal end: the adapter fails mid-game. The rejection, and session.unread(), still carry the list.
  {
    let n = 0;
    const A3 = makeRandomHuman({ seed: 11, meddle: 1 });
    const emit = A3.emit; A3.emit = op => { if (++n > 300) throw new Error('adapter gone'); return emit(op); };
    const s3 = runLive({ human, opponents, seed: 11, humanSeat: 0 }, A3);
    let err = null; try { await s3.done; } catch (e) { err = e; }
    check('on an abnormal end the error and session.unread() carry the not-read list so far', !!err && Array.isArray(err.unread) && err.unread.length > 0 && s3.unread().length === err.unread.length, err ? { msg: err.message, n: err.unread && err.unread.length, s: s3.unread().length } : 'no error');
  }
  // Settings sent unasked through the worker, while the AI players are acting: a stop on their upkeep from then on.
  {
    let send = null, sentAt = null, before = 0, after = 0;
    const A4 = makeReasonableHuman({ seed: 13 });
    const ans = A4.answer;
    A4.answer = p => { if (p.kind === 'priority' && p.forced && p.step === 'upkeep' && p.active !== 1) { if (sentAt == null) before++; else after++; } return ans(p); };
    const em = A4.emit;
    A4.emit = op => { em(op); if (sentAt == null && op.type === 'turn' && op.round === 2 && op.seat !== 1 && send) { sentAt = op.round; setTimeout(() => send({ type: 'settings', stop: { step: 'upkeep', whose: 'theirs', on: true } }), 0); } };
    A4.attach = s => { send = s; };
    await runLive({ human, opponents, seed: 13, humanSeat: 1, maxTurns: 6 }, A4).done;
    check('through the worker, a stop switched on unasked while the AI players act applies from then on', sentAt != null && before === 0 && after > 0, { sentAt, before, after });
  }
  // Ability costs that exile cards from the graveyard, or discard the hand (scripts/sim-playtest-sonnet-b-test.js is the kernel side).
  for (const c of require('./fixtures/playtest-cards-sb.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
  {
    // Grim Lavamancer (the person's): {R}, {T}, Exile two cards from your graveyard. They are asked which two of the three
    // (the Swamp and the Forest, not the Island); both leave the graveyard for exile; the Lavamancer taps and the ability
    // is on the stack with the cost already paid.
    let asked = null;
    const { T, A } = scenario(deckOf(['Grim Lavamancer', 'Island', 'Swamp', 'Forest'], 'Mountain'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Mountain', 'Grim Lavamancer'], graveyard: ['Island', 'Swamp', 'Forest'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.did) return null; const a = ctx.legal.find(x => x.type === 'activate' && /Grim Lavamancer/.test(x.label)); if (!a) return null; A.did = true; return { type: 'activate', id: a.id }; },
        ask(p) {
          if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Swamp') && p.options.some(o => o.name === 'Island') && p.options.some(o => o.name === 'Forest')) { asked = p; return { choose: [p.options.find(o => o.name === 'Swamp').key, p.options.find(o => o.name === 'Forest').key] }; }
          return null; } }, { maxTurns: 1 });
    check('Grim Lavamancer (the person\'s): asked which two graveyard cards to exile, the Swamp and Forest are exiled and the Island stays', !!asked && asked.min === 2 && asked.max === 2 && at(T, 0, 'Swamp') === 'exile' && at(T, 0, 'Forest') === 'exile' && at(T, 0, 'Island') === 'graveyard',
      { asked: asked && { min: asked.min, max: asked.max, o: asked.options.map(o => o.name) }, s: at(T, 0, 'Swamp'), f: at(T, 0, 'Forest'), i: at(T, 0, 'Island'), refused: refusals(A) });
    check('…and 2 damage was dealt (the opponent is at 38)', T.games[1].you.life === 38, T.games[1].you.life);
  }
  {
    // too few cards: the Lavamancer is not offered with one card in the graveyard
    let offered = true;
    scenario(deckOf(['Grim Lavamancer', 'Island'], 'Mountain'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Mountain', 'Grim Lavamancer'], graveyard: ['Island'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.did) return null; A.did = true; offered = ctx.legal.some(x => x.type === 'activate' && /Grim Lavamancer/.test(x.label)); return null; } }, { maxTurns: 1 });
    check('Grim Lavamancer with one card in the graveyard is not in the legal actions', !offered);
  }
  {
    // Necropolis Fiend (the person's): X is asked (limited by the graveyard and the mana), then the cards
    let xAsk = null, cardAsk = null;
    const { T, A } = scenario(deckOf(['Necropolis Fiend', 'Island', 'Swamp', 'Forest', 'Plains'], 'Swamp'), [deckOf(['Hill Giant'], 'Island')],
      { 0: { battlefield: ['Swamp', 'Swamp', 'Swamp', 'Necropolis Fiend'], graveyard: ['Island', 'Swamp', 'Forest', 'Plains'] }, 1: { battlefield: ['Hill Giant'] } },
      { turn(ctx, A) { if (A.did && ctx.kind === 'turn' && ctx.phase === 'main1' && A.seen == null) A.seen = A.T.games[1].bf.filter(o => o.def.name === 'Hill Giant').map(o => A.T.games[1].chars(o).toughness); if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.did) return null; const a = ctx.legal.find(x => x.type === 'activate' && /Necropolis Fiend/.test(x.label) && x.x); if (!a) return null; A.did = true; A.legal = a; return { type: 'activate', id: a.id }; },
        ask(p) {
          if (p.kind === 'x') { xAsk = p; return { value: 2 }; }
          if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Forest') && p.options.length === 4) { cardAsk = p; return { choose: [p.options.find(o => o.name === 'Forest').key, p.options.find(o => o.name === 'Plains').key] }; }
          if (p.kind === 'choose' && p.options && p.options.some(o => o.name === 'Hill Giant')) return { choose: [p.options.find(o => o.name === 'Hill Giant').key] };
          return null; } }, { maxTurns: 1 });
    check('Necropolis Fiend (the person\'s): X is asked (1 to 3, the Swamps), then which 2 cards; Forest and Plains exiled, {2} paid, the Giant (3/3) is 1/1', !!xAsk && xAsk.max === 3 && !!cardAsk && cardAsk.min === 2 && at(T, 0, 'Forest') === 'exile' && at(T, 0, 'Plains') === 'exile' && at(T, 0, 'Island') === 'graveyard'
      && A.seen && A.seen[0] === 1 && T.games[0].bf.filter(o => o.def.isLand && !o.tapped).length === 1,
      { x: xAsk && xAsk.max, c: cardAsk && cardAsk.min, f: at(T, 0, 'Forest'), p: at(T, 0, 'Plains'), i: at(T, 0, 'Island'), tough: A.seen, untapped: T.games[0].bf.filter(o => o.def.isLand && !o.tapped).length, refused: refusals(A) });
  }
  {
    // Slate of Ancestry (the person's): {4}, {T}, Discard your hand: the whole hand is discarded (no choice offered), then a card for each creature
    let askedDiscard = false;
    const { T, A } = scenario(deckOf(['Slate of Ancestry', 'Hill Giant', 'Elvish Mystic', 'Island', 'Swamp'], 'Plains'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Slate of Ancestry', 'Hill Giant', 'Elvish Mystic'], hand: ['Island', 'Swamp'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || A.did) return null; const a = ctx.legal.find(x => x.type === 'activate' && /Slate of Ancestry/.test(x.label)); if (!a) return null; A.did = true; return { type: 'activate', id: a.id }; },
        ask(p) { if (p.kind === 'choose' && /discard/i.test(p.what || '')) askedDiscard = true; return null; } }, { maxTurns: 1 });
    check('Slate of Ancestry (the person\'s): the hand (Island, Swamp) is discarded without being asked which, and two cards are drawn (two creatures)', !askedDiscard && at(T, 0, 'Island') === 'graveyard' && at(T, 0, 'Swamp') === 'graveyard' && T.games[0].you.hand.length === 2,
      { asked: askedDiscard, hand: T.games[0].you.hand.map(o => o.def.name), refused: refusals(A) });
  }
  {
    let ownOptions = null, opposingOptions = null;
    const { T, A } = scenario(deckOf(['Oko, Thief of Crowns','Arcane Signet','Llanowar Elves'], 'Forest'), deckOf(['Hill Giant','Memnite'], 'Island'),
      { 0: { battlefield: ['Oko, Thief of Crowns','Arcane Signet','Llanowar Elves'] }, 1: { battlefield: ['Hill Giant','Memnite'] }, after(T) { const o = T.games[0].bf.find(x => x.def.name === 'Oko, Thief of Crowns'); o.counters = { loyalty: 5 }; } },
      { turn(ctx) { if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || this.did) return null; const a = ctx.legal.find(x => x.type === 'activate' && /Oko, Thief of Crowns/.test(x.label) && /−5|Exchange control/.test(x.label)); if (!a) return null; this.did = true; return { type: 'activate', id: a.id }; },
        ask(p) { if (p.kind !== 'choose') return null; const giant = p.options.find(o => o.name === 'Hill Giant'); if (giant) { opposingOptions = p.options.map(o => o.name); return { choose: [giant.key] }; } const signet = p.options.find(o => o.name === 'Arcane Signet'); if (signet) { ownOptions = p.options.map(o => o.name); return { choose: [signet.key] }; } return null; } }, { maxTurns: 1 });
    check('Oko’s −5 prompts the person to choose one own artifact or creature and one opposing low-power creature, then exchanges their control', !!ownOptions && !!opposingOptions && T.games[0].bf.some(o => o.stolen && o.def.name === 'Hill Giant') && T.games[1].bf.some(o => o.stolen && o.def.name === 'Arcane Signet'), { ownOptions, opposingOptions, refused: refusals(A) });
  }
  // (RH cards, the house Rhys tokens deck: where the person chooses or pays — Halo Fountain's untap cost, Rootborn Defenses' populate)
  for (const c of require('./fixtures/playtest-cards-rh.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
  {
    // Halo Fountain (the person's): "Untap two tapped creatures you control": they pick which two of their three tapped creatures.
    let uq = null;
    const { T, A } = scenario(deckOf(['Halo Fountain', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant'], 'Plains'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Halo Fountain', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null;
          const g = A.T.games[0];
          // the creatures were tapped earlier this turn; the first answer (offered before they were) is refused, the next one is real
          if (!A.tp) { A.tp = 1; for (const o of g.bf) if (g.isCreature(o)) o.tapped = true; g.dirty(); return { type: 'activate', card: { name: 'Halo Fountain' }, text: 'Draw a card' }; }
          A.c = 1; return { type: 'activate', card: { name: 'Halo Fountain' }, text: 'Draw a card' }; },
        ask(p) { if (p.kind === 'choose' && p.what === 'untap') { uq = p; return { choose: p.options.filter(x => x.name !== 'Hill Giant').map(x => x.key) }; } return null; } }, { maxTurns: 1 });
    const g = T.games[0], st = n => { const o = g.bf.find(x => x.def.name === n); return o && o.tapped; };
    check('Halo Fountain (the person\'s): {W}{W}, {T}, untap two: asked which two of the three tapped creatures; the Elves untap, the Giant stays tapped', !!uq && uq.options.length === 3 && uq.min === 2 && st('Llanowar Elves') === false && st('Elvish Mystic') === false && st('Hill Giant') === true,
      { q: uq && uq.options.map(x => x.name), min: uq && uq.min, tapped: ['Llanowar Elves', 'Elvish Mystic', 'Hill Giant'].map(st), refused: refusals(A), legal: A.lastLegal });
  }
  {
    // Rootborn Defenses (the person's): populate — they choose which of their creature tokens is copied.
    let pq = null;
    const { T, A } = scenario(deckOf(['Rootborn Defenses', 'Raise the Alarm', 'Secure the Wastes'], 'Plains'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Plains'], hand: ['Rootborn Defenses', 'Raise the Alarm', 'Secure the Wastes'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
          A.n = (A.n || 0) + 1;
          if (A.n === 1) return { type: 'cast', card: { name: 'Raise the Alarm' } };
          if (A.n === 2) return { type: 'cast', card: { name: 'Secure the Wastes' }, x: 1 };
          if (A.n === 3) return { type: 'cast', card: { name: 'Rootborn Defenses' } };
          return null; },
        ask(p) { if (p.kind === 'number') return { value: 1 };
          if (p.kind === 'choose' && p.what === 'targets' && p.purpose === 'populate') { pq = p; const o = p.options.find(x => x.name === 'Warrior'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
    const g = T.games[0], toks = n => g.bf.filter(o => o.isToken && o.def.name === n).length;
    check('Rootborn Defenses (the person\'s): populate asks which creature token (Soldier or Warrior); they pick the Warrior: two Warriors, two Soldiers', !!pq && toks('Warrior') === 2 && toks('Soldier') === 2,
      { q: pq && pq.options.map(x => x.name), w: toks('Warrior'), s: toks('Soldier'), refused: refusals(A) });
  }
// (KO cards, the house deck korvold-aristocrats: where the person chooses or pays — Deflecting Swat cast without paying its
// mana cost (their commander out) at the AI's Bolt aimed at them; Boseiju, Who Endures's channel from the hand at the AI's
// artifact, the AI then searching; AI side and every sentence in scripts/sim-playtest-ko-test.js)
for (const c of require('./fixtures/playtest-cards-ko.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
{
  let offered = null, newAsk = null;
  const { T, A } = scenario(deckOf(['Deflecting Swat', 'Grizzly Bears'], 'Mountain'), [deckOf(['Lightning Bolt', 'Ornithopter'], 'Mountain')],
    { 0: { battlefield: ['Grizzly Bears'], hand: ['Deflecting Swat'] }, 1: { battlefield: ['Mountain', 'Ornithopter'], hand: ['Lightning Bolt'] },
      after(T) { const g = T.games[0], c = g.you.command.find(o => o.isCommander); if (c) { g.move(c, 'battlefield'); c.sick = false; g.flush(); } T.games[1].pilot.chooseAnyTarget = undefined; } },
    { ask(p, A) {
        if (p.kind === 'priority' && p.reason === 'stack' && p.item === 'spell' && p.source === 1 && p.card && p.card.name === 'Lightning Bolt' && !A.r) { const c = p.legal.find(x => x.card && x.card.name === 'Deflecting Swat'); offered = c || null; if (c) { A.r = 1; return { type: 'cast', id: c.id }; } }
        if (p.kind === 'priority') return { type: 'pass' };
        if (p.kind === 'yesno' && /new target/i.test(p.text || '')) return { yes: true };
        if (p.kind === 'choose' && p.purpose === 'retarget') { newAsk = p; const o = p.options.find(x => x.kind === 'player' && x.seat === 1); return o ? { choose: [o.key] } : null; }
        return null; } }, { maxTurns: 2 });
  const boltCast = A.ops.some(op => op.type === 'cast' && op.card && op.card.name === 'Lightning Bolt');
  check('Deflecting Swat (the person\'s, no land, their commander out): offered for free in answer to the AI\'s Bolt', boltCast && !!offered && offered.mode === 'free', { bolt: boltCast, offered: offered && { mode: offered.mode, label: offered.label }, refused: refusals(A) });
  check('…asked for the new target; sent at the AI, the AI loses 3 and the person nothing', !!newAsk && T.games[1].you.life === 37 && T.games[0].you.life === 40, { ask: !!newAsk, ai: T.games[1].you.life, me: T.games[0].you.life });
}
{
  let tq = null;
  const { T, A } = scenario(deckOf(['Boseiju, Who Endures'], 'Forest'), [deckOf(['Sol Ring', 'Arcane Signet'], 'Swamp')],
    { 0: { battlefield: ['Forest', 'Forest'], hand: ['Boseiju, Who Endures'] }, 1: { battlefield: ['Sol Ring', 'Arcane Signet', 'Swamp'] } },
    { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; const a = ctx.legal.find(x => x.type === 'activate' && /Boseiju/.test(x.label || '') && /Channel/i.test((x.label || '') + ' ' + (x.text || ''))); A.c = 1; A.a = a; return a ? { type: 'activate', id: a.id } : null; },
      ask(p) { if (p.kind === 'choose' && (p.what === 'targets' || p.purpose === 'destroy' || p.purpose === 'target')) { tq = p; const o = p.options.find(x => x.name === 'Sol Ring'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
  const searched = T.games[1].log.some(l => /searches library: 1 card/.test(l.text || '')) && T.games[1].bf.filter(o => o.def.name === 'Swamp').length >= 2;
  check('Boseiju, Who Endures (the person\'s): channel offered from the hand; asked for the target (the AI\'s Sol Ring offered, not its basic Swamp)', !!A.a && !!tq && tq.options.some(x => x.name === 'Sol Ring') && tq.options.some(x => x.name === 'Arcane Signet') && !tq.options.some(x => x.name === 'Swamp'), { a: !!A.a, opts: tq && tq.options.map(o => o.name), refused: refusals(A) });
  check('…Sol Ring destroyed, Boseiju discarded; the AI ("that player") searched out a land with a basic land type', at(T, 1, 'Sol Ring') === 'graveyard' && at(T, 0, 'Boseiju, Who Endures') === 'graveyard' && at(T, 1, 'Arcane Signet') === 'battlefield' && searched, { ring: at(T, 1, 'Sol Ring'), b: at(T, 0, 'Boseiju, Who Endures'), searched });
}

  // (OM cards, the house Omnath deck: where the person chooses — Risen Reef's "you may put it onto the battlefield", Conduit of
  // Worlds' target card and whether to cast it, Wrenn and Seven's "any number of land cards"; AI side and every sentence in
  // scripts/sim-playtest-om-test.js)
  for (const c of require('./fixtures/playtest-cards-om.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
  {
    let q = null;
    const { T, A } = scenario(deckOf(['Risen Reef', 'Island', 'Plains'], 'Forest'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Forest', 'Island', 'Forest'], hand: ['Risen Reef'] }, 1: {},
        after(T) { const g = T.games[0], L = g.you.library, i = L.findIndex(o => o.def.name === 'Plains'); if (i >= 0) { const [o] = L.splice(i, 1); L.unshift(o); } } },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; A.c = 1; return { type: 'cast', card: { name: 'Risen Reef' } }; },
        ask(p) { if (p.kind === 'yesno' && p.what === 'may' && /battlefield/i.test(p.text || '')) { q = p; return { yes: false }; } return null; } }, { maxTurns: 1 });
    check('Risen Reef (the person\'s): Plains on top; asked whether to put it onto the battlefield; no: it goes to their hand', !!q && at(T, 0, 'Plains') === 'hand', { q: q && q.text, plains: at(T, 0, 'Plains'), refused: refusals(A) });
  }
  {
    let tq = null, cq = null;
    const { T, A } = scenario(deckOf(['Conduit of Worlds', 'Hill Giant', 'Llanowar Elves'], 'Forest'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Forest', 'Forest', 'Forest', 'Forest', 'Conduit of Worlds'], graveyard: ['Hill Giant', 'Llanowar Elves'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; const l = ctx.legal.find(x => x.type === 'activate' && /Conduit of Worlds/.test(x.label || '')); A.c = 1; return l ? { type: 'activate', id: l.id } : null; },
        ask(p) { if (p.kind === 'choose' && p.what === 'cards' && !tq) { tq = p; const o = p.options.find(x => x.name === 'Llanowar Elves'); return o ? { choose: [o.key] } : null; }
          if (p.kind === 'yesno' && p.what === 'may' && /Llanowar Elves/.test(p.text || '')) { cq = p; return { yes: true }; } return null; } }, { maxTurns: 1 });
    check('Conduit of Worlds (the person\'s): asked which card in their graveyard (Hill Giant or Llanowar Elves) as it is activated, then whether to cast it; yes: the Elves are cast and resolve', !!tq && tq.options.length === 2 && !!cq && at(T, 0, 'Llanowar Elves') === 'battlefield' && at(T, 0, 'Hill Giant') === 'graveyard',
      { t: tq && tq.options.map(x => x.name), c: !!cq, el: at(T, 0, 'Llanowar Elves'), refused: refusals(A) });
  }
  {
    let q = null;
    const { T, A } = scenario(deckOf(['Wrenn and Seven', 'Island', 'Swamp'], 'Forest'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Forest', 'Wrenn and Seven'], hand: ['Island', 'Swamp'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.c) return null; const l = ctx.legal.find(x => x.type === 'activate' && /Wrenn and Seven/.test(x.label || '') && /\bPut any number of land/.test(x.label || '')); A.labels = ctx.legal.map(x => x.label); A.c = 1; return l ? { type: 'activate', id: l.id } : null; },
        ask(p) { if (p.kind === 'choose' && p.what === 'cards') { q = p; const o = p.options.find(x => x.name === 'Island'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
    const g = T.games[0], isl = g.bf.find(o => o.def.name === 'Island');
    check('Wrenn and Seven 0 (the person\'s): asked which land cards (any number, none allowed); they pick the Island: it enters tapped, the Swamp stays in hand', !!q && q.min === 0 && !!isl && isl.tapped && at(T, 0, 'Swamp') === 'hand',
      { q: q && { min: q.min, max: q.max, opts: q.options.map(x => x.name) }, isl: !!isl && isl.tapped, sw: at(T, 0, 'Swamp'), refused: refusals(A), labels: A.labels });
  }
  {
    let modes = null, target = null;
    const { A, T } = scenario(deckOf([real('Hullbreaker Horror'), real('Sol Ring'), real('Opt')], 'Island'), deckOf([], 'Island'),
      { 0: { battlefield: ['Hullbreaker Horror', 'Sol Ring', 'Island', 'Island'], hand: ['Opt'] }, 1: {} },
      { turn(ctx) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !this.did) { this.did = true; return { type: 'cast', card: { name: 'Opt' } }; } return null; },
        ask(p) {
          if (p.kind === 'modes' && p.card && p.card.name === 'Hullbreaker Horror') { modes = p; return { modes: [1] }; }
          if (p.kind === 'choose' && p.what === 'targets' && p.source && p.source.name === 'Hullbreaker Horror') { target = p; const ring = p.options.find(o => o.name === 'Sol Ring'); return ring ? { choose: [ring.key] } : null; }
          return null;
        } }, { maxTurns: 1 });
    check('Hullbreaker Horror (the person’s): its trigger offers up to one mode, and the person can choose the permanent mode and target Sol Ring', !!modes && modes.min === 0 && modes.max === 1 && !!target && /permanent/i.test(target.text) && at(T, 0, 'Sol Ring') === 'hand', { modes: modes && { min: modes.min, max: modes.max, text: modes.text }, target: target && target.text, ring: at(T, 0, 'Sol Ring'), refused: refusals(A) });
  }
  const after = [1, 2].map(seed => sim.tracePod(batchPod, { seed }).lines.join('\n'));
  {
    // Chaos Warp cast by the person at the AI's Hill Giant: its owner reveals the top card, and the table gets a reveal op naming it.
    let done = 0;
    const { T, A } = scenario(deckOf(['Chaos Warp'], 'Mountain'), [deckOf(['Hill Giant'], 'Island')],
      { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ['Chaos Warp'] }, 1: { battlefield: ['Hill Giant'] } },
      { turn(ctx, A) {
        if (ctx.kind !== 'turn' || ctx.phase !== 'main1' || ctx.round !== 1 || done) return null; done = 1;
        const hg = A.T.games[1].bf.find(o => o.def.name === 'Hill Giant');
        return { type: 'cast', card: { name: 'Chaos Warp' }, targets: [keyOf(hg)] };
      } }, { maxTurns: 1 });
    const rv = A.ops.filter(op => op.type === 'reveal');
    check('Chaos Warp: a reveal op for the owner\'s top card, naming it, said to everyone', rv.length === 1 && rv[0].seat === 1 && rv[0].from === 'library' && !!rv[0].cards[0].name && !rv[0].private && /reveals /.test(rv[0].text),
      { rv: rv.map(op => op.text), refused: refusals(A), hg: at(T, 1, 'Hill Giant') });
  }
  // P55 keyword:ninjutsu at the person's seat (702.49a): after blockers they are offered the ninja; the unblocked Raging Goblin
  // goes back to hand and the ninja is on the battlefield, tapped and attacking, and deals its combat damage.
  for (const c of require('./fixtures/parts/p55-cards.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
  for (const [ninja, pw] of [['Ninja of the Deep Hours', 2], ['Prosperous Thief', 3], ['Mistblade Shinobi', 1]]) {
    let asked = null;
    const { T, A } = scenario(deckOf([ninja, 'Raging Goblin'], 'Island'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Island', 'Island', 'Island', 'Raging Goblin'], hand: [ninja] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.att) { A.att = true; return { type: 'attack' }; } return null; },
        ask(p) {
          if (p.kind === 'attackers') return { attacks: [{ card: p.attackers.find(a => a.name === 'Raging Goblin').key, target: p.defenders.find(d => d.kind === 'player').key }] };
          if (p.kind === 'ninjutsu') { asked = p; return { ninja: p.ninjas[0].key, returning: p.unblocked[0].key }; }
          return null; } }, { maxTurns: 1 });
    const n = T.games[0].bf.find(o => o.def.name === ninja);
    check(`Ninjutsu (the person's) ${ninja}: offered after blockers; Raging Goblin back to hand, the ninja on the battlefield, ${pw} damage dealt`, !!asked && at(T, 0, 'Raging Goblin') === 'hand' && !!n && T.games[1].you.life === 40 - pw,
      { asked: !!asked, goblin: at(T, 0, 'Raging Goblin'), ninja: at(T, 0, ninja), life: T.games[1].you.life, refused: refusals(A) });
  }
  // K8b keyword:escalate at the person's seat (702.120a; scripts/fixtures/parts/keyword_escalate.json is the kernel side): asked how
  // many extra modes to pay for, each paying the escalate cost; then which modes (exactly 1 + that many).
  for (const c of require('./fixtures/parts/keyword-k8-cards.json').cards) if (!ALL.has(c.name)) ALL.set(c.name, c);
  {
    const asks = [];
    const { A } = scenario(deckOf(['Borrowed Grace', 'Hill Giant'], 'Plains'), [deckOf([], 'Island')],
      { 0: { battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Hill Giant'], hand: ['Borrowed Grace'] }, 1: {} },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1') return null;
          if (A.r) { if (!A.seen) { const g = A.T.games[0], hg = g.bf.find(o => o.def.name === 'Hill Giant'); A.seen = { pt: hg && [g.chars(hg).power, g.chars(hg).toughness], tapped: g.bf.filter(o => o.def.name === 'Plains' && o.tapped).length }; } return null; }
          A.r = 1; return { type: 'cast', card: { name: 'Borrowed Grace' } }; },
        ask(p) { asks.push(p); if (p.what === 'escalate') return { value: 1 }; return null; } }, { maxTurns: 1 });
    const eq = asks.find(p => p.what === 'escalate'), sn = A.seen;   // (seen in main phase 1 after it resolved: the pump ends with the turn)
    check('Escalate (the person\'s) Borrowed Grace: asked how many extra modes (up to 1); paid once: both modes, the Giant is 5/5 and all five Plains are tapped', !!eq && eq.max === 1 && !!sn && sn.pt && sn.pt[0] === 5 && sn.pt[1] === 5 && sn.tapped === 5, { eq: eq && [eq.min, eq.max, eq.text], sn });
  }
  {
    const asks = [];
    const { T } = scenario(deckOf(['Collective Defiance'], 'Mountain'), [deckOf(['Hill Giant'], 'Island')],
      { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain', 'Mountain'], hand: ['Collective Defiance'] }, 1: { battlefield: ['Hill Giant'] } },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; return { type: 'cast', card: { name: 'Collective Defiance' } }; },
        ask(p) { asks.push(p); if (p.what === 'escalate') return { value: 1 }; if (p.kind === 'modes') return { modes: [1, 2] };
          if (p.kind === 'choose') { const o = p.options.find(x => x.name === 'Hill Giant') || p.options.find(x => x.key === 'player:1'); return o ? { choose: [o.key] } : null; } return null; } }, { maxTurns: 1 });
    const mq = asks.find(p => p.kind === 'modes');
    check('Escalate (the person\'s) Collective Defiance: escalate 1, asked for two modes; 4 to the Giant, 3 to the opponent', !!mq && mq.min === 2 && mq.max === 2 && at(T, 1, 'Hill Giant') === 'graveyard' && T.games[1].you.life === 37, { mq: mq && [mq.min, mq.max], hg: at(T, 1, 'Hill Giant'), life: T.games[1].you.life, asks: asks.map(p => p.kind + ':' + p.what) });
  }
  // K8b keyword:conspire at the person's seat (702.78a): asked as it is cast which two creatures sharing a color to tap (or
  // none); tapped, a copy with a new target: both artifacts destroyed.
  {
    const asks = [];
    const { T, A } = scenario(deckOf(['Gleeful Sabotage', 'Runeclaw Bear', 'Llanowar Elves'], 'Forest'), [deckOf(['Ornithopter', 'Sol Ring'], 'Island')],
      { 0: { battlefield: ['Forest', 'Forest', 'Runeclaw Bear', 'Llanowar Elves'], hand: ['Gleeful Sabotage'] }, 1: { battlefield: ['Ornithopter', 'Sol Ring'] } },
      { turn(ctx, A) { if (ctx.kind !== 'turn' || ctx.round !== 1 || ctx.phase !== 'main1' || A.r) return null; A.r = 1; return { type: 'cast', card: { name: 'Gleeful Sabotage' } }; },
        ask(p) { asks.push(p); if (p.what === 'conspire') return { choose: p.options.filter(o => o.name === 'Runeclaw Bear' || o.name === 'Llanowar Elves').map(o => o.key) };
          if (p.kind === 'choose') { const used = asks.filter(q => q !== p && q.kind === 'choose' && q.what !== 'conspire').length; const o = p.options.find(x => x.name === (used ? 'Sol Ring' : 'Ornithopter')) || p.options.find(x => x.name === 'Sol Ring'); return o ? { choose: [o.key] } : null; }
          if (p.kind === 'yesno') return { yes: true }; return null; } }, { maxTurns: 1 });
    const cq = asks.find(p => p.what === 'conspire');
    check('Conspire (the person\'s) Gleeful Sabotage: asked which two creatures to tap (the Bear and the Elves offered); a copy: Ornithopter and Sol Ring both destroyed', !!cq && cq.max === 2 && cq.options.some(o => o.name === 'Runeclaw Bear') && at(T, 1, 'Ornithopter') === 'graveyard' && at(T, 1, 'Sol Ring') === 'graveyard', { cq: cq && [cq.min, cq.max, cq.options.map(o => o.name)], orn: at(T, 1, 'Ornithopter'), ring: at(T, 1, 'Sol Ring'), asks: asks.map(p => p.kind + ':' + (p.what || '') + ':' + (p.text || '').slice(0, 60)), ref: refusals(A) });
  }
  check('batch traces identical before and after loading and running the live driver', after.every((t, k) => t === batchBefore[k]));
  if (batches) reportBatches(await batches);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
