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

const fs = require('fs');
const path = require('path');
const sim = require('../engine2/sim');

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
const { pickOpponents } = require('../engine2/live/opponents');
const { loadDeck } = require('../engine2/sim/run');

// ── the engine's public state, read independently of the stream ─────────────
function engineSeat(T, s) {
  const g = T.games[s], counters = o => { const c = {}; for (const k of Object.keys(o.counters || {}).sort()) if (o.counters[k]) c[k] = o.counters[k]; return c; };
  const card = (o, bf) => ({ key: keyOf(o), name: o.def.name, tapped: bf ? !!o.tapped : false, counters: bf ? counters(o) : {},
    attachedTo: bf ? (o.attachedTo ? keyOf(o.attachedTo) : o.pacifies && o.pacifies.zone === 'battlefield' ? keyOf(o.pacifies) : null) : null });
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
      for (const z of ['battlefield', 'graveyard', 'exile', 'command']) for (const o of g.you[z]) publicEver.add(o.def.name);
    }
    for (const it of T.stack) if (it.obj && it.obj.def) publicEver.add(it.obj.def.name);
    for (const g of T.games) {
      if (g.eliminated) continue;
      for (const z of ['hand', 'library']) for (const o of g.you[z]) if (!BASICS.has(o.def.name)) (g.isHuman ? mine : hidden).add(o.def.name);
    }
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
      if ((op.type === 'move' || op.type === 'cast') && op.to && !['hand', 'library', 'gone'].includes(op.to)) for (const c of op.cards || [op.card]) if (c.name) publicEver.add(c.name);
      if (op.private) {
        if (op.seat !== humanSeat) note(`seed ${seed} private op for seat ${op.seat}: ${op.text}`);
        for (const n of leaks(JSON.stringify(op), minus(hidden, mine), mine)) note(`seed ${seed} private op ${op.seq} names an AI's hidden card "${n}": ${op.text}`);
      } else {
        for (const n of leaks(JSON.stringify(op), new Set([...hidden, ...mine]))) note(`seed ${seed} op ${op.seq} names hidden card "${n}": ${op.text}`);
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
  const seeMoves = t => { for (const g of t.games) { const mv = g.move; g.move = function (o) { const was = o && o.zone; const r = mv.apply(this, arguments); if (o && o.def && (SEEN_ZONES.has(was) || SEEN_ZONES.has(o.zone))) publicEver.add(o.def.name); return r; }; } };
  try { result = playDirect(Object.assign({ human, opponents, seed, humanSeat, maxTurns: 30, onTable: (t, d) => { T = t; D = d; seeMoves(t); } }, cfg || {}), A); }
  catch (e) { problems.unshift(`seed ${seed} threw: ${e.stack.split('\n').slice(0, 5).join(' | ')}`); }
  return { result, problems, A, T, D, turns, prompts: promptsSeen, opsSeen };
}

// ── 1. whole games ───────────────────────────────────────────────────────────
console.log('live games — a legal random person against three AI seats');
const tally = { opTypes: {}, unread: {}, prompts: {}, steps: {}, stack: {}, refused: 0, gaps: 0, autopass: 0, skips: 0, attackPw: 0, ops: 0, humanWins: 0, events: 0 };
{
  const N = +(process.env.LIVE_GAMES || 200);
  let threw = 0, unfinished = 0, streamBad = 0, turns = 0;
  const bad = [];
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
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
  console.log(`    ${N} games in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${tally.ops} ops, ${turns} turns checked, ${tally.events} intents, ${tally.refused} refused, person won ${tally.humanWins}`);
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
console.log('a reasonable person');
{
  const N = +(process.env.LIVE_REASONABLE || 24);
  let wins = 0, threw = 0, bad = [];
  for (let i = 0; i < N; i++) {
    const human = pool[i % pool.length], others = pool.length > 1 ? pool.filter(d => d !== human) : pool;
    const r = checkedGame(human, [0, 1, 2].map(k => others[(i + k) % others.length]), 5000 + i, i % 4, makeReasonableHuman);
    if (!r.result) threw++; else if (r.result.humanWon) wins++;
    if (r.problems.length) bad.push(...r.problems.slice(0, 1));
  }
  console.log(`    ${N} games: the person won ${wins}`);
  check('reasonable games run clean', threw === 0 && !bad.length, bad.slice(0, 3));
  check('a reasonable person can win', wins > 0, wins);
}

// ── 2. the AI pilots do not look at the person's hidden cards ───────────────
console.log("no peeking — the person's hand and library scrambled while an AI pilot decides");
{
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
    const a = run(i, false), b = run(i, true);
    const k = a.texts.findIndex((t, j) => t !== b.texts[j]);
    if (k < 0 && a.texts.length === b.texts.length) same++; else diff.push({ i, at: k, plain: a.texts[k], scrambled: b.texts[k] });
  }
  check(`${N} games play out identically with the person's hidden cards scrambled during every AI decision`, same === N, diff.slice(0, 2));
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
  const res = playDirect(Object.assign({ human, opponents: [].concat(ai), seed: 11, humanSeat: 0, maxTurns: 6, onTable: (t, d) => { T = t; D = d; st(t, d); } }, cfg || {}), A);
  return { res, A, T, D };
}
const refusals = A => A.ops.filter(op => op.type === 'refused').map(op => op.text);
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
  if (playOn) check('after the person is out the AI seats play on to the end', res.humanOut && after.filter(op => op.type === 'turn').length >= 3 && after.some(op => op.type === 'game_over') && res.winner !== 0, { out: res.humanOut, turnsAfter: after.filter(op => op.type === 'turn').length, reason: res.reason });
  else check('…and with playOn: false the playtest ends there', res.humanOut && after.filter(op => op.type === 'turn').length === 0 && /you are out/.test(res.reason), { reason: res.reason, turnsAfter: after.filter(op => op.type === 'turn').length });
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
}

// 3l. ward: targeting an AI creature with ward asks the person to pay; not paying counters the spell.
for (const pay of [true, false]) {
  const warded = made({ name: 'Test Warded', types: ['creature'], cost: '{1}{U}', pt: [2, 2], keywords: [{ name: 'Ward', param: '{2}' }], text: 'Ward {2}' });
  let asked = null;
  const { A, T } = scenario(deckOf([murder], 'Mountain'), deckOf([warded], 'Island'),
    { 0: { battlefield: ['Mountain', 'Mountain', 'Mountain'], hand: ['Test Murder'] }, 1: { battlefield: ['Test Warded'] } },
    { turn(ctx, A) { if (ctx.kind === 'turn' && ctx.round === 1 && ctx.phase === 'main1' && !A.c) { A.c = 1; return { type: 'cast', card: { name: 'Test Murder' } }; } return null; },
      ask(p) { if (p.what === 'ward') { asked = p; return { yes: pay }; } return null; } }, { maxTurns: 1 });
  const shown = A.ops.some(op => op.type === 'trigger' && op.card && op.card.name === 'Test Warded') && A.ops.some(op => op.type === 'say' && /ward/.test(op.text));
  check(`ward {2} is asked and shown as a trigger (${pay ? 'paid: the creature is destroyed' : 'not paid: the spell is countered'})`, asked && asked.amount === 2 && shown && at(T, 1, 'Test Warded') === (pay ? 'graveyard' : 'battlefield') && at(T, 0, 'Test Murder') === 'graveyard',
    { asked: asked && asked.text, warded: at(T, 1, 'Test Warded'), shown });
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
  const blank = made({ name: 'Test Blank', types: ['enchantment'], sub: ['Aura'], cost: '{R}', text: 'Enchant creature\nEnchanted creature loses all abilities.', keywords: [{ name: 'Enchant', param: 'creature' }] });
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
  const after = [1, 2].map(seed => sim.tracePod(batchPod, { seed }).lines.join('\n'));
  check('batch traces identical before and after loading and running the live driver', after.every((t, k) => t === batchBefore[k]));
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
