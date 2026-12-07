#!/usr/bin/env node
'use strict';
/**
 * scripts/sim-judge.js — an AI judge for the pod simulator, and pilots that learn from it.
 *
 * Step 1, judge:  play traced four-player games, hand each one to Claude turn by turn (what
 *   the player did, what they still held, the mana they left unspent, every board), and get
 *   back a 0–10 score per turn plus a list of misplays in a fixed vocabulary.
 *
 *     node scripts/sim-judge.js --dir <decks> --out judge.json [--games 8] [--decks a,b]
 *                               [--model sonnet] [--jobs 3] [--learned learned.json] [--seed 1]
 *                               [--cover]   (pods balanced so every deck sits in about 4 × games / decks games)
 *
 * Step 2, learn:  turn the judge's repeated complaints into candidate lessons per deck — a
 *   pilot setting ("stop holding mana back") or a card note ("leave this ability alone",
 *   "cast this sooner") — and keep only the ones self-play does not contradict.
 *
 *     node scripts/sim-judge.js --learn judge.json --dir <decks> --out learned.json
 *                               [--learned learned.json] [--pods 100] [--confirm 150]
 *
 * The judge is a language model reading a terse log. It can be wrong about a card or about what
 * the simulator did, so nothing it says changes a pilot until games played with the lesson agree:
 *   - a pilot setting must WIN more (≥1.5 pts on the trial pods, ≥1 pt on a fresh set);
 *   - a card note must not lose (no worse than −1 pt over both sets together).
 * Complaints tagged `engine_suspect` are not lessons; they are listed for a human to check the rules.
 *
 * Calls go through the `claude` CLI on the logged-in subscription (same runner as the semantics
 * extraction): no API key is read, and none is needed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const sim = require('../engine2/sim');
const { coverPods } = require('../lib/sim-cover');
const runner = require('./lib/semantics-runner-core');

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] != null ? process.argv[i + 1] : dflt; };
const dir = arg('--dir', path.join(__dirname, '..', 'engine2', 'sim', 'fixtures'));
const out = arg('--out', path.join(process.cwd(), 'judge.json'));
const learnFrom = arg('--learn', null);
const learnedFile = arg('--learned', null);
const GAMES = +arg('--games', 8), JOBS = +arg('--jobs', 3), SEED = +arg('--seed', 1), MODEL = arg('--model', 'sonnet');
const PODS = +arg('--pods', 100), CONFIRM = +arg('--confirm', 150);
const want = (arg('--decks', '') || '').split(',').filter(Boolean);
// --dump <dir>: write each game exactly as the judge reads it (game-<n>.txt) and stop, without calling the judge.
const dumpDir = arg('--dump', null);

const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
const pool = files.map(f => Object.assign(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), { slug: f.replace(/\.json$/, '') }));
const keyOf = d => d.commander || d.name;
const LEARNED = learnedFile && fs.existsSync(learnedFile) ? JSON.parse(fs.readFileSync(learnedFile, 'utf8')) : null;
const learned = LEARNED ? LEARNED.learned : null;

const CATEGORIES = ['unspent_mana', 'missed_land_drop', 'wasted_activation', 'pointless_cast', 'should_have_cast', 'bad_attack',
  'missed_attack', 'bad_block', 'bad_target', 'sequencing', 'overextended', 'engine_suspect', 'other'];

const SYSTEM = [
  'You are an expert Magic: The Gathering Commander player acting as a judge of play quality.',
  'You are shown one four-player Commander game played by automated pilots in a simulator, one player-turn at a time.',
  'For every player-turn, give a score from 0 to 10 for the quality of that player\'s decisions: 10 means you see no better line with what the player could know; 5 a clear inefficiency; 0–2 a blunder that throws away the game or a key resource. Judge decisions, never luck. A turn with nothing useful available that does nothing is a 10.',
  'List each misplay you can point to. Use exactly one category per misplay:',
  '- unspent_mana: mana left over while a card in hand (or the commander in the command zone) was affordable and worth casting. Mana kept up for an instant or flash card in hand (marked "instant") to use on the other players\' turns is not unspent.',
  '- missed_land_drop: held a land and did not play one.',
  '- wasted_activation: an activated or loyalty ability used for no benefit, or at a real cost for nothing.',
  '- pointless_cast: a spell cast when it could do nothing useful, or far too early.',
  '- should_have_cast: a specific card held that should have been cast this turn (name it in `card`).',
  '- bad_attack: attacked into a clearly losing exchange, or left itself dead to the swing back for no gain.',
  '- missed_attack: did not attack when attacking was clearly right (open opponent, lethal available, safe damage).',
  '- bad_block: a block (or no block) that was clearly wrong.',
  '- bad_target: removal, a counterspell or another targeted effect aimed at the wrong thing or wrong player.',
  '- sequencing: right cards, wrong order.',
  '- overextended: dumped the hand into an obvious sweeper, or committed far more than needed.',
  '- engine_suspect: the log shows something that looks like a simulator or rules error rather than a choice — a card doing nothing it should, an illegal play, an impossible number. Use this instead of blaming the pilot.',
  '- other: anything else, explained in the note.',
  'In `card`, give the exact card name from the log that the misplay is about (empty if none). Severity: 1 minor, 2 clear, 3 game-changing. Notes: at most 25 words, concrete.',
  'A line "combo plan: assembling …" means that pilot is deliberately playing for a combo and names what it still waits for. Holding its commander or the combo\'s host back, keeping creatures home ("kept home (no free attack)"), and discarding or milling the named pieces are the plan, not misplays — judge instead whether it digs for the missing pieces well and goes off as soon as it can. A line "combo: …" or "loop: …" is the combo being executed as a shortcut (one real cycle, then repeated); it is not an engine error.',
  'The log is terse: an effect that prints nothing is not proof nothing happened, and hidden information (opponents\' hands) stays hidden. Do not invent misplays to fill space — most ordinary turns deserve 8–10 and an empty list. Use your knowledge of what the named cards actually do.',
  'Return one entry for every turn number you are given, in order.',
].join('\n');

const SCHEMA = JSON.stringify({
  type: 'object', additionalProperties: false, required: ['turns'],
  properties: { turns: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['n', 'score', 'misplays'],
    properties: {
      n: { type: 'integer' }, score: { type: 'integer', minimum: 0, maximum: 10 },
      misplays: { type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['category', 'card', 'severity', 'note'],
        properties: { category: { type: 'string', enum: CATEGORIES }, card: { type: 'string' }, severity: { type: 'integer', minimum: 1, maximum: 3 }, note: { type: 'string' } } } },
    } } } },
});

function shuffle(a, rng) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/** The game as the judge reads it. */
function gameText(t, pod) {
  const seatName = s => 'P' + (s + 1) + ' ' + keyOf(pod[t.order[s]]);
  const L = [];
  L.push('Players (turn order): ' + t.seats.map((_, s) => seatName(s)).join(' · '));
  L.push('Log lines start with [n] = the player acting. Everyone starts at 40 life.');
  L.push('', 'Opening hands:', ...t.opening);
  t.turns.forEach((u, i) => {
    const d = u.detail || {};
    L.push('', '=== Turn #' + (i + 1) + ' — round ' + u.round + ', ' + seatName(u.seat) + ' ===');
    L.push(...u.lines);
    L.push('End of turn for ' + seatName(u.seat) + ': unspent mana ' + (d.mana || 0) + (d.mana && d.colours ? ' [colours it can make: ' + d.colours + ']' : '') + (d.saved ? ' (' + d.saved + ' of it from Treasures and other one-use sources, kept for later)' : '') + ', ' + (d.lands || 0) + ' lands · hand: ' + ((d.hand || []).join(', ') || 'empty')
      + (d.command && d.command.length ? ' · in command zone: ' + d.command.join(', ') : ''));
    (d.boards || []).forEach((b, s) => L.push('  ' + seatName(s) + ': ' + (b ? 'life ' + u.life[s] + ', ' + b.lands + ' lands, hand ' + u.hand[s] + ', graveyard ' + b.graveyard + ' — ' + (b.permanents.join(', ') || 'no other permanents') : 'eliminated')));
  });
  L.push('', t.winner ? 'Winner: ' + t.winner + ' (round ' + t.turn + ')' : 'No winner by round ' + t.turn);
  return L.join('\n');
}

function parseJudge(stdout) {
  const w = JSON.parse(String(stdout));
  if (w && w.is_error) throw new Error('claude reported error: ' + String(w.result || '').slice(0, 200));
  for (let v of [w.structured_output, w.result, w]) {
    if (typeof v === 'string') { try { v = JSON.parse(v.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); } catch (_) { continue; } }
    if (v && Array.isArray(v.turns)) return v;
  }
  throw new Error('no {turns:[...]} in claude output');
}

async function judgeGame(job, cwd) {
  const text = gameText(job.trace, job.pod);
  // A game whose log ran away (a loop the sim cut off at its trigger cap) is too long to pass as an argument: report it, judge the rest.
  if (text.length > 400000) { console.error('  game ' + job.id + ' not judged: its log is ' + Math.round(text.length / 1000) + ' kB (look for "(stopped: …)" in a --dump)'); return null; }
  const args = runner.buildClaudeArgs({ userMessage: 'Judge this game. There are ' + job.trace.turns.length + ' turns (#1 to #' + job.trace.turns.length + ').\n\n' + text, systemPrompt: SYSTEM, schemaJson: SCHEMA, model: MODEL });
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await runner.callClaude(args, cwd, 600000);
    try {
      if (r.err && !r.stdout) throw r.err;
      const v = parseJudge(r.stdout);
      return v.turns.filter(x => job.trace.turns[x.n - 1]).map(x => {
        const u = job.trace.turns[x.n - 1];
        return { n: x.n, round: u.round, seat: u.seat, deck: keyOf(job.pod[job.trace.order[u.seat]]), score: x.score, misplays: x.misplays || [] };
      });
    } catch (e) { if (attempt === 1) { console.error('  judge failed for game ' + job.id + ': ' + String(e.message).slice(0, 160)); return null; } }
  }
  return null;
}

async function judge() {
  const rng = sim.mulberry32(SEED * 104729 + 3);
  const jobs = [];
  const focus = want.length ? pool.filter(d => want.includes(d.slug)) : null;
  if (want.length && focus.length !== want.length) throw new Error('unknown deck in --decks');
  const covered = process.argv.includes('--cover') && !focus ? coverPods(pool, GAMES, rng) : null;
  for (let k = 0; k < GAMES; k++) {
    const first = focus ? focus[k % focus.length] : null;
    const rest = covered ? null : shuffle(pool.filter(d => d !== first), rng);
    const pod = covered ? covered[k] : first ? [first, rest[0], rest[1], rest[2]] : rest.slice(0, 4);
    const order = [0, 1, 2, 3].map(i => (i + k) % 4);
    const trace = sim.tracePod(pod, { seed: SEED * 1000 + k, order, learned });
    jobs.push({ id: k + 1, pod, trace });
  }
  if (dumpDir) {
    fs.mkdirSync(dumpDir, { recursive: true });
    for (const j of jobs) fs.writeFileSync(path.join(dumpDir, 'game-' + j.id + '.txt'), gameText(j.trace, j.pod));
    console.log('wrote ' + jobs.length + ' game(s) to ' + dumpDir);
    return;
  }
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-judge-'));
  console.log('judging ' + jobs.length + ' game(s) with ' + MODEL + ', ' + JOBS + ' at a time');
  const games = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      const turns = await judgeGame(job, cwd);
      if (!turns) continue;
      const mean = turns.reduce((a, x) => a + x.score, 0) / (turns.length || 1);
      console.log('  game ' + job.id + ': ' + job.pod.map(keyOf).join(' / ') + ' — ' + turns.length + ' turns, mean ' + mean.toFixed(1) + ', ' + turns.reduce((a, x) => a + x.misplays.length, 0) + ' misplays');
      games.push({ id: job.id, decks: job.trace.order.map(i => keyOf(job.pod[i])), winner: job.trace.winner, rounds: job.trace.turn, turns });
    }
  };
  await Promise.all(Array.from({ length: Math.min(JOBS, jobs.length) }, worker));
  games.sort((a, b) => a.id - b.id);
  const result = { generated: new Date().toISOString(), model: MODEL, seed: SEED, games, summary: summarise(games) };
  fs.writeFileSync(out, JSON.stringify(result, null, 1));
  printSummary(result.summary);
  console.log('\nwrote ' + out);
}

/** Per deck: mean score, misplays by category and by card. */
function summarise(games) {
  const decks = {};
  const all = { turns: 0, score: 0, categories: {} };
  for (const g of games) for (const t of g.turns) {
    const d = decks[t.deck] || (decks[t.deck] = { turns: 0, score: 0, games: new Set(), categories: {}, cards: {}, notes: [] });
    d.turns++; d.score += t.score; d.games.add(g.id); all.turns++; all.score += t.score;
    for (const m of t.misplays) {
      d.categories[m.category] = (d.categories[m.category] || 0) + 1;
      all.categories[m.category] = (all.categories[m.category] || 0) + 1;
      if (m.card) { const k = m.category + ' | ' + m.card; const c = d.cards[k] || (d.cards[k] = { n: 0, severity: 0, games: new Set() }); c.n++; c.severity += m.severity; c.games.add(g.id); }
      d.notes.push({ game: g.id, turn: t.n, category: m.category, card: m.card, severity: m.severity, note: m.note });
    }
  }
  for (const d of Object.values(decks)) { d.mean = +(d.score / d.turns).toFixed(2); d.games = d.games.size; for (const c of Object.values(d.cards)) c.games = c.games.size; delete d.score; }
  return { mean: all.turns ? +(all.score / all.turns).toFixed(2) : null, turns: all.turns, categories: all.categories, decks };
}

function printSummary(s) {
  console.log('\nmean turn score ' + s.mean + ' over ' + s.turns + ' turns');
  console.log('misplays: ' + Object.entries(s.categories).sort((a, b) => b[1] - a[1]).map(([k, v]) => v + ' ' + k).join(' · '));
  for (const [name, d] of Object.entries(s.decks).sort((a, b) => a[1].mean - b[1].mean)) {
    console.log('  ' + d.mean.toFixed(1) + '  ' + name + ' (' + d.turns + ' turns, ' + d.games + ' games): ' + (Object.entries(d.categories).sort((a, b) => b[1] - a[1]).map(([k, v]) => v + ' ' + k).join(', ') || 'clean'));
  }
}

// ── learning ────────────────────────────────────────────────────────────────────────────────
// What a repeated complaint suggests trying. Settings are tried one value at a time from the
// tuner's own candidate list; card notes come straight from the card the judge named.
const KNOBS = {
  unspent_mana: [{ commander: 70 }, { ramp: -35 }],
  missed_attack: [{ guard: 0 }, { trade: 2 }],
  bad_attack: [{ guard: 1.5 }, { trade: 0.5 }],
  bad_block: [{ blockTrade: 1.6 }, { blockTrade: 0.6 }, { chump: 0 }],
  overextended: [{ sweep: 25 }],
  bad_target: [{ lead: 15 }, { lead: 0 }],
};
const CARD_NOTES = { wasted_activation: { activate: false }, should_have_cast: { cast: 25 }, pointless_cast: { cast: -25 } };

function candidatesFor(d) {
  const perGame = k => (d.categories[k] || 0) / Math.max(1, d.games);
  const knobs = [], cards = [];
  for (const [cat, list] of Object.entries(KNOBS)) if ((d.categories[cat] || 0) >= 3 && perGame(cat) >= 1) for (const c of list) if (!knobs.some(x => JSON.stringify(x.set) === JSON.stringify(c))) knobs.push({ why: cat + ' ×' + d.categories[cat], set: c });
  for (const [k, c] of Object.entries(d.cards)) {
    const [cat, card] = k.split(' | ');
    if (CARD_NOTES[cat] && (c.n >= 3 || (c.n >= 2 && c.severity >= 4))) cards.push({ why: cat + ' ×' + c.n, card, set: CARD_NOTES[cat] });
  }
  return { knobs, cards };
}

function learn() {
  const J = JSON.parse(fs.readFileSync(learnFrom, 'utf8'));
  const base = LEARNED ? JSON.parse(JSON.stringify(LEARNED.learned || {})) : {};
  const report = {};
  const score = (me, params, pods, salt) => {
    const others = pool.filter(d => d !== me), rng = sim.mulberry32(SEED * 7919 + salt);
    let wins = 0;
    for (let p = 0; p < pods; p++) {
      const a = shuffle(others.slice(), rng);
      wins += sim.simulatePod([me, a[0], a[1], a[2]], { games: 4, seed: salt * 100000 + p, params: [params, null, null, null], learned: base }).decks[0].wins;
    }
    return wins;
  };
  const merge = (cur, c) => {
    const n = JSON.parse(JSON.stringify(cur || {}));
    if (c.card) { n.cards = n.cards || {}; n.cards[c.card] = Object.assign({}, n.cards[c.card], c.set); } else Object.assign(n, c.set);
    return n;
  };
  for (const [name, d] of Object.entries(J.summary.decks)) {
    const me = pool.find(x => keyOf(x) === name);
    if (!me || (want.length && !want.includes(me.slug))) continue;
    const cand = candidatesFor(d);
    const rows = [];
    if (!cand.knobs.length && !cand.cards.length) { report[name] = { judged: d.mean, lessons: rows }; continue; }
    let cur = base[name] || null;
    let curTune = score(me, cur, PODS, 51), curConf = score(me, cur, CONFIRM, 67);
    for (const c of cand.knobs.concat(cand.cards)) {
      const next = merge(cur, c);
      if (JSON.stringify(next) === JSON.stringify(cur || {})) continue;
      const tune = score(me, next, PODS, 51), dT = 100 * (tune - curTune) / (PODS * 4);
      const row = { lesson: c.card ? c.card + ': ' + JSON.stringify(c.set) : JSON.stringify(c.set), why: c.why, trial: +dT.toFixed(1), fresh: null, kept: false };
      rows.push(row);
      // A setting has to win more before a second look; a card note only has to not lose.
      if (!c.card && dT < 1.5) continue;
      const conf = score(me, next, CONFIRM, 67), dC = 100 * (conf - curConf) / (CONFIRM * 4);
      row.fresh = +dC.toFixed(1);
      const both = 100 * (tune + conf - curTune - curConf) / ((PODS + CONFIRM) * 4);
      row.kept = c.card ? both >= -1 : dC >= 1;
      if (row.kept) { cur = next; curTune = tune; curConf = conf; }
    }
    if (cur && Object.keys(cur).length) base[name] = cur;
    report[name] = { judged: d.mean, lessons: rows };
    console.log(name + ' (judge ' + d.mean + '): ' + (rows.map(r => (r.kept ? '✓ ' : '✗ ') + r.lesson + ' [' + r.why + '; trial ' + r.trial + (r.fresh == null ? '' : ', fresh ' + r.fresh) + ']').join(' · ') || 'nothing to try'));
  }
  const suspects = [];
  for (const [name, d] of Object.entries(J.summary.decks)) for (const n of d.notes) if (n.category === 'engine_suspect') suspects.push(Object.assign({ deck: name }, n));
  const result = Object.assign({}, LEARNED || { defaults: sim.PARAM_DEFAULTS }, { generated: new Date().toISOString(), learned: base, judge: { from: path.basename(learnFrom), model: J.model, report, suspects } });
  fs.writeFileSync(out, JSON.stringify(result, null, 1));
  console.log('\n' + suspects.length + ' engine_suspect note(s) for a human to check · wrote ' + out);
}

if (require.main === module) {
  if (learnFrom) learn();
  else judge().catch(e => { console.error(e); process.exit(1); });
}
module.exports = { gameText, summarise, candidatesFor, CATEGORIES };
