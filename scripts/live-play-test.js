#!/usr/bin/env node
'use strict';
// engine2/live — live-play driver tests (no DB/network; wired into `npm test`).
//
//   • whole games, a scripted human against three AI seats, many seeds: no throws, every game ends;
//   • the operation stream is complete: replayed into the reference model it reproduces every AI
//     seat's public zones, hand and library sizes and life at the start of every turn;
//   • no card an AI seat holds in hand or library is named in an operation before it is public;
//   • the human's board, as the table reports it, is what the mirror seat holds;
//   • reconciling what the human did to an AI seat (a permanent removed, a life total set) and a
//     replaced human board;
//   • the worker path gives the same stream as the in-thread path;
//   • batch simulation is untouched by loading and running the live driver.
//
// LIVE_POOL=<dir of deck snapshots> LIVE_GAMES=<n> runs the games over a larger pool.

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
const pool = process.env.LIVE_POOL
  ? fs.readdirSync(process.env.LIVE_POOL).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(process.env.LIVE_POOL, f), 'utf8')))
  : ['krenko-goblins', 'sythis-enchantress', 'talrand-spellslinger'].map(fixture);

// Batch traces before anything of engine2/live is loaded.
const batchPod = [pool[0], pool[1 % pool.length], pool[2 % pool.length], pool[0]];
const batchBefore = [1, 2].map(seed => sim.tracePod(batchPod, { seed }).lines.join('\n'));

const { playDirect } = require('../engine2/live/driver');
const { makeScriptedHuman } = require('../engine2/live/fake-adapter');
const { runLive } = require('../engine2/live/worker');
const { modelSeat } = require('../engine2/live/protocol');
const { keyOf } = require('../engine2/live/stream');
const { pickOpponents } = require('../engine2/live/opponents');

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
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One game with every check wired in. Returns { result, problems[] }. */
function checkedGame(human, opponents, seed, humanSeat, extra, cfg) {
  const problems = [], publicEver = new Set();
  let T = null, D = null, lastBoard = false, turns = 0;
  const note = p => { if (problems.length < 6) problems.push(p); };
  const A = makeScriptedHuman(human, Object.assign({ seat: humanSeat, seed }, extra || {}, {
    onOp(op) {
      if (!T) return;
      // Leaks: a name only ever seen in an AI hand / library (or one of the human's unknown cards).
      const hidden = new Set(), human = new Set();
      for (const g of T.games) {               // eliminated seats too: what was public stays public
        for (const z of ['battlefield', 'graveyard', 'exile', 'command']) for (const o of g.you[z]) if (!(g.isHuman && !o.known && !o.isToken)) publicEver.add(o.def.name);
        for (const it of T.stack) if (it.obj && it.obj.def) publicEver.add(it.obj.def.name);
      }
      for (const g of T.games) {
        if (g.eliminated) continue;
        if (g.isHuman) { for (const z of ['hand', 'library', 'graveyard', 'exile']) for (const o of g.you[z]) if (!o.known) human.add(o.def.name); }
        else for (const z of ['hand', 'library']) for (const o of g.you[z]) hidden.add(o.def.name);
      }
      // A card this op itself puts into a public zone is public from now on (revealed, exiled face up…).
      if ((op.type === 'move' || op.type === 'cast') && op.to && !['hand', 'library', 'gone'].includes(op.to)) for (const c of op.cards || [op.card]) if (c.name) publicEver.add(c.name);
      let text = JSON.stringify(op, (k, v) => (k === 'guess' ? undefined : v));      // `guess` is a hint about the human's own unseen card
      for (const n of [...publicEver].sort((a, b) => b.length - a.length)) text = text.split(n).join('');
      for (const n of [...hidden, ...human]) if (!publicEver.has(n) && new RegExp('(^|[^A-Za-z])' + esc(n) + '($|[^A-Za-z])').test(text)) note(`seed ${seed} op ${op.seq} names hidden card "${n}": ${op.text}`);
      // At each turn: the replayed stream equals the engine, seat by seat.
      if (op.type === 'turn' || op.type === 'game_over') {
        turns++;
        for (const g of T.games) {
          if (g.eliminated || g.isHuman) continue;
          const d = firstDiff(modelSeat(A.model, g.seat), engineSeat(T, g.seat), `seat ${g.seat}`);
          if (d) note(`seed ${seed} before op ${op.seq} (${op.text}): ${d}`);
          const m = A.model.seats[g.seat];
          for (const f in (m && m.cmd) || {}) { const p = g.opps.find(x => x.game.seat === +f); }
        }
        for (const g of T.games) if (!g.eliminated && A.model.seats[g.seat].life !== g.you.life) note(`seed ${seed} life of seat ${g.seat}: stream ${A.model.seats[g.seat].life} vs engine ${g.you.life}`);
      }
    },
  }));
  const next = A.next;
  A.next = ctx => {
    // After a board report has been applied, the mirror is what the table holds.
    if (lastBoard && T) {
      const H = T.games[humanSeat], tb = A.table;
      const names = arr => arr.map(x => x.name || x.def.name).sort().join('|');
      for (const z of ['battlefield', 'graveyard', 'exile']) if (names(H.you[z]) !== names(tb.inZone(z))) note(`seed ${seed} human ${z}: mirror [${names(H.you[z])}] vs table [${names(tb.inZone(z))}]`);
      if (H.you.hand.length !== tb.z.hand.length) note(`seed ${seed} human hand: mirror ${H.you.hand.length} vs table ${tb.z.hand.length}`);
      if (H.you.life !== tb.life) note(`seed ${seed} human life: mirror ${H.you.life} vs table ${tb.life}`);
    }
    const ev = next(ctx);
    lastBoard = ev && ev.type === 'board';
    return ev;
  };
  let result = null;
  try { result = playDirect(Object.assign({ human, opponents, seed, humanSeat, maxTurns: 30, onTable: (t, d) => { T = t; D = d; } }, cfg || {}), A); }
  catch (e) { problems.unshift(`seed ${seed} threw: ${e.stack.split('\n').slice(0, 4).join(' | ')}`); }
  return { result, problems, A, T, turns };
}

// ── 1. whole games ───────────────────────────────────────────────────────────
console.log('live games — a scripted human against three AI seats');
{
  const N = +(process.env.LIVE_GAMES || 50);
  let threw = 0, unfinished = 0, streamBad = 0, prompts = {}, events = 0, ops = 0, humanWins = 0, turns = 0;
  const bad = [], unexpected = {};
  for (let i = 0; i < N; i++) {
    const seed = 1000 + i;
    const human = pool[i % pool.length];
    const others = pool.filter(d => d !== human);
    const opponents = [0, 1, 2].map(k => others[(i + k) % others.length]);
    const r = checkedGame(human, opponents, seed, i % 4);
    if (!r.result) threw++;
    else { ops += r.result.ops; if (r.result.humanWon) humanWins++; for (const k in r.result.prompts) prompts[k] = (prompts[k] || 0) + r.result.prompts[k]; for (const k in r.result.unexpected) unexpected[k] = (unexpected[k] || 0) + r.result.unexpected[k]; if (!r.result.reason) unfinished++; }
    events += r.A.events.length; turns += r.turns;
    if (r.problems.length) { streamBad++; bad.push(...r.problems.slice(0, 2)); }
  }
  console.log(`    ${N} games, ${ops} ops, ${turns} turns checked, ${events} human events, prompts ${JSON.stringify(prompts)}, human won ${humanWins}${Object.keys(unexpected).length ? ', fallback pilot calls ' + JSON.stringify(unexpected) : ''}`);
  check(`${N} games run to the end without throwing`, threw === 0 && unfinished === 0, bad.filter(b => /threw/.test(b)).slice(0, 3).join(' || ') || `${unfinished} unfinished`);
  check('stream replays to the engine state every turn, names nothing hidden, mirror matches the table', streamBad === 0, `${streamBad} games: ` + bad.slice(0, 4).join(' || '));
  check('the human is asked things (blocks, respond…) and acts (casts, attacks, board reports)', (prompts.respond || 0) > 0 && (prompts.blocks || 0) > 0 && events > N * 5);
}

// ── 2. reconcile: what the human does to the table ───────────────────────────
console.log('reconcile — the table is the truth');
{
  const human = pool[0], opponents = [pool[1 % pool.length], pool[2 % pool.length], pool[1 % pool.length]];
  let T = null, D = null;
  const seen = [];
  const A = makeScriptedHuman(human, { seat: 0, seed: 77, meddle: 0, respondRate: 0, onOp: op => seen.push(op) });
  const script = [];
  const next = A.next;
  let at = null;
  A.next = ctx => {
    if (ctx.kind === 'turn' && ctx.round === 4 && !at) {
      at = {};
      // An AI permanent: removed by the human ("I Swords your creature").
      const ai = T.games.filter(g => !g.isHuman && !g.eliminated);
      const victim = ai.map(g => g.bf.find(o => !o.def.isLand && !o.isCommander) || g.bf.find(o => o.def.isLand)).find(Boolean);
      at.victim = victim; at.victimKey = victim && keyOf(victim);
      at.victimSeat = victim && victim.home.seat;
      at.lifeSeat = ai[0].seat;
      at.from = seen.length;
      script.push({ type: 'ai_card', key: at.victimKey, to: 'exile' });
      script.push({ type: 'set_life', seat: at.lifeSeat, life: 23 });
      // The human's board, replaced wholesale: two new permanents by name and a token.
      const tb = A.table;
      script.push({ type: 'board', life: 31, hand: 2, battlefield: tb.inZone('battlefield').filter(c => c.isLand).map(c => ({ id: c.id, name: c.name, tapped: false })).concat([{ id: 'x1', name: human.commander, tapped: true }, { id: 'x2', name: 'Goblin', token: true, pt: '1/1', typeLine: 'Token Creature — Goblin' }]), graveyard: [], exile: [] });
      script.push({ type: 'check' });
      script.push({ type: 'board', life: 31, hand: 2, battlefield: tb.inZone('battlefield').filter(c => c.isLand).map(c => ({ id: c.id, name: c.name, tapped: false })).concat([{ id: 'x1', name: human.commander, tapped: true }, { id: 'x2', name: 'Goblin', token: true, pt: '1/1', typeLine: 'Token Creature — Goblin' }]), graveyard: [], exile: [] });
      script.push({ type: 'check2' });
      script.push({ type: 'pass' });
    }
    while (script.length) {
      const ev = script.shift();
      if (ev.type === 'check') { at.afterBoard = seen.length; at.mirror = T.games[0].bf.map(o => o.def.name + (o.isToken ? ' token' : '') + (o.tapped ? '*' : '')).sort(); at.ext = T.games[0].bf.map(o => o.extId).filter(Boolean).sort(); at.hand = T.games[0].you.hand.length; at.life = T.games[0].you.life; continue; }
      if (ev.type === 'check2') { at.after2 = seen.length; continue; }
      return ev;
    }
    return next(ctx);
  };
  playDirect({ human, opponents, seed: 77, humanSeat: 0, maxTurns: 6, onTable: (t, d) => { T = t; D = d; } }, A);
  check('the scenario ran (an AI permanent to remove on round 4)', !!(at && at.victim), at);
  if (at && at.victim) {
    const ops = seen.slice(at.from);
    const mv = ops.find(o => (o.type === 'move') && o.card.key === at.victimKey);
    check('AI permanent the human removed: in exile in the engine', at.victim.isCommander ? at.victim.zone === 'command' : at.victim.zone === 'exile', at.victim.zone);
    check('…and in the stream as an echo (the table already shows it)', !!(mv && mv.echo && (mv.to === 'exile' || mv.to === 'command')), mv);
    const lf = ops.find(o => o.type === 'life' && o.seat === at.lifeSeat);
    check('AI life total the human set: engine follows, echo op', T.games[at.lifeSeat].eliminated || (!!lf && lf.echo && lf.life === 23), lf);
    const exp = ['Goblin token*'.replace('*', ''), human.commander + '*'];
    check('human board replaced: the mirror holds exactly the reported permanents', exp.every(n => at.mirror.includes(n)) && at.mirror.filter(n => !/token|\*/.test(n) || n === human.commander + '*').length === at.mirror.length - 1, at.mirror);
    check('…bound to the table\'s ids, with hand size and life taken from the report', at.ext.includes('x1') && at.ext.includes('x2') && at.hand === 2 && at.life === 31, at);
    check('…and nothing published back for the human\'s own seat', !seen.slice(at.from, at.afterBoard).some(o => o.seat === 0 && !o.echo && o.type !== 'say' && o.type !== 'turn'), seen.slice(at.from, at.afterBoard).filter(o => o.seat === 0 && !o.echo).map(o => o.text));
    check('the same board reported twice changes nothing', seen.slice(at.afterBoard, at.after2).filter(o => o.type !== 'say').length === 0, seen.slice(at.afterBoard, at.after2).map(o => o.text));
  }
}

// ── 2b. respond 'able': every priority point on an AI's doing ────────────────
console.log("respond 'able' — asked at every AI spell, ability, trigger and attack");
{
  const N = +(process.env.LIVE_ABLE_GAMES || 12);
  let threw = 0, unfinished = 0, streamBad = 0, responded = 0;
  const items = {}, bad = [], noCard = [];
  for (let i = 0; i < N; i++) {
    const seed = 3000 + i;
    const human = pool[i % pool.length];
    const others = pool.filter(d => d !== human);
    const opponents = [0, 1, 2].map(k => others[(i + k) % others.length]);
    const r = checkedGame(human, opponents, seed, i % 4, { respondRate: 0.25, onAsk: p => {
      if (p.kind !== 'respond') return;
      items[p.item] = (items[p.item] || 0) + 1;
      if (p.item !== 'combat' && !p.card && p.item !== 'trigger') noCard.push(p.text);
      if (p.item === 'combat' && !(p.attackers || []).length) noCard.push(p.text);
    }, onAnswer: (p, a) => { if (p.kind === 'respond' && a && a.respond) responded++; } }, { respond: 'able' });
    if (!r.result) threw++; else if (!r.result.reason) unfinished++;
    if (r.problems.length) { streamBad++; bad.push(...r.problems.slice(0, 2)); }
  }
  console.log(`    ${N} games, respond items ${JSON.stringify(items)}, responded ${responded}`);
  check(`${N} games run to the end without throwing`, threw === 0 && unfinished === 0, bad.filter(b => /threw/.test(b)).slice(0, 3).join(' || ') || `${unfinished} unfinished`);
  check('stream and mirror stay right with the human responding', streamBad === 0, `${streamBad} games: ` + bad.slice(0, 4).join(' || '));
  check('asked on AI spells, triggered abilities and attacks (before blockers)', items.spell > 0 && items.trigger > 0 && items.combat > 0, items);
  check('each question names what it is about (the card, or the attackers)', noCard.length === 0, noCard.slice(0, 3));
  check('the human responded sometimes, and the game went on', responded > 0, responded);
}

// ── 3. opponents ─────────────────────────────────────────────────────────────
console.log('opponents');
{
  const decks = pool.length >= 4 ? pool : pool.concat(pool.map(d => Object.assign({}, d, { commander: d.commander + ' (copy)', name: d.name + ' copy' })));
  const picks = pickOpponents(decks[0], decks, { seed: 3 });
  check('three opponents, none with the human\'s commander', picks.length === Math.min(3, decks.length - 1) && picks.every(p => p.commander !== decks[0].commander), picks.map(p => p.commander));
  check('three different decks', new Set(picks.map(p => p.commander)).size === picks.length);
  check('deterministic for a seed', JSON.stringify(pickOpponents(decks[0], decks, { seed: 3 }).map(p => p.commander)) === JSON.stringify(picks.map(p => p.commander)));
}

// ── 4. worker path, batch untouched ──────────────────────────────────────────
console.log('worker and batch');
(async () => {
  const human = pool[0], opponents = [pool[1 % pool.length], pool[2 % pool.length], pool[0]];
  const a = [], b = [];
  const A1 = makeScriptedHuman(human, { seat: 2, seed: 9, onOp: op => a.push(op.text) });
  const r1 = playDirect({ human, opponents, seed: 9, humanSeat: 2 }, A1);
  const A2 = makeScriptedHuman(human, { seat: 2, seed: 9, onOp: op => b.push(op.text) });
  const e2 = A2.emit; A2.emit = async op => { e2(op); await null; };
  const r2 = await runLive({ human, opponents, seed: 9, humanSeat: 2 }, A2).done;
  const i = a.findIndex((t, k) => t !== b[k]);
  check('a game through the worker gives the same operations as in-thread', a.length === b.length && i < 0 && r1.reason === r2.reason, { i, a: a[i], b: b[i], la: a.length, lb: b.length });
  const after = [1, 2].map(seed => sim.tracePod(batchPod, { seed }).lines.join('\n'));
  check('batch traces identical before and after loading and running the live driver', after.every((t, k) => t === batchBefore[k]));
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
