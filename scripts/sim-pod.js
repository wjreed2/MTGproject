#!/usr/bin/env node
'use strict';
/**
 * Four-player games: every seat is a real deck played by the same pilot (engine2/sim/table.js).
 *
 *   node scripts/sim-pod.js A B C D [--games 200] [--seed 1]      # one pod, seating rotated
 *   node scripts/sim-pod.js A B C D --trace 7                      # one game, play by play
 *   node scripts/sim-pod.js --focus A [--pods 60] [--dir DIR]      # A against random threes from DIR
 *
 * A deck is a slug in --dir (default engine2/sim/fixtures) or a path to a sim fixture JSON.
 */
const fs = require('fs');
const path = require('path');
const sim = require('../engine2/sim');

const argv = process.argv.slice(2);
const val = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] != null ? argv[i + 1] : dflt; };
const flagArgs = new Set(['--games', '--seed', '--turns', '--trace', '--dir', '--focus', '--pods']);
const names = argv.filter((a, i) => !a.startsWith('--') && !flagArgs.has(argv[i - 1]));
const dir = val('--dir', path.join(__dirname, '..', 'engine2', 'sim', 'fixtures'));
const load = slug => JSON.parse(fs.readFileSync(fs.existsSync(slug) ? slug : path.join(dir, slug.replace(/\.json$/, '') + '.json'), 'utf8'));
const seed = parseInt(val('--seed', '1'), 10), maxTurns = parseInt(val('--turns', '25'), 10);
const pct = x => (x * 100).toFixed(0).padStart(3) + '%';
const short = fx => (fx.commander || fx.name);

function report(r, fixtures) {
  console.log(`${r.games} four-player games (seed ${r.seed}, ${r.ms} ms) · median length ${r.medianLength} turns · ${r.draws} with no winner by turn ${r.maxTurns}`);
  console.log(`win rate by starting seat:  ${r.bySeat.map(b => `${b.seat}${['st', 'nd', 'rd', 'th'][b.seat - 1]} ${pct(b.rate).trim()}`).join('   ')}`);
  console.log('');
  console.log('deck'.padEnd(34) + 'wins   median win turn   out first   by seat (1st/2nd/3rd/4th)');
  for (const d of r.decks) console.log(short(d).slice(0, 32).padEnd(34) + pct(d.winRate) + '   ' + String(d.medianWinTurn == null ? '–' : d.medianWinTurn).padStart(8) + '          ' + pct(d.outFirst) + '       ' + d.bySeat.map(b => pct(b.rate).trim()).join(' / '));
}

const focus = val('--focus', null);
if (focus) {
  // One deck against random threes drawn from the folder: how it does overall, by seat, and against each deck.
  const pods = parseInt(val('--pods', '60'), 10);
  const me = load(focus);
  const pool = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => load(path.join(dir, f))).filter(fx => fx.commander !== me.commander);
  const rng = sim.mulberry32(seed * 31 + 7);
  const seat = [0, 0, 0, 0].map(() => ({ games: 0, wins: 0 })), vs = new Map();
  let games = 0, wins = 0, outFirst = 0; const winTurns = [], lengths = [];
  const t0 = Date.now();
  for (let p = 0; p < pods; p++) {
    const picks = pool.slice(); for (let i = picks.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [picks[i], picks[j]] = [picks[j], picks[i]]; }
    const three = picks.slice(0, 3);
    const r = sim.simulatePod([me, ...three], { games: 4, seed: seed * 1000 + p, maxTurns });
    const d = r.decks[0];
    games += d.games; wins += d.wins; outFirst += d.outFirst * d.games; if (d.medianWinTurn != null) winTurns.push(d.medianWinTurn); lengths.push(r.medianLength);
    d.bySeat.forEach((b, i) => { seat[i].games += b.games; seat[i].wins += b.wins; });
    for (const o of three) { const k = short(o); const v = vs.get(k) || { games: 0, wins: 0, theirs: 0 }; v.games += d.games; v.wins += d.wins; v.theirs += r.decks[[me, ...three].indexOf(o)].wins; vs.set(k, v); }
  }
  const med = a => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : '–');
  console.log(`${short(me)} against ${pods} random pods from ${pool.length} decks — ${games} games (${Date.now() - t0} ms)`);
  console.log(`wins ${pct(wins / games).trim()} (an even share of a four-player game is 25%) · typical winning turn ${med(winTurns)} · games last ${med(lengths)} turns · eliminated first ${pct(outFirst / games).trim()}`);
  console.log(`by starting seat:  ${seat.map((s, i) => `${i + 1}${['st', 'nd', 'rd', 'th'][i]} ${pct(s.wins / Math.max(1, s.games)).trim()}`).join('   ')}`);
  console.log('');
  console.log('with this deck at the table'.padEnd(36) + 'games   ' + short(me).split(',')[0] + ' wins   that deck wins');
  for (const [k, v] of [...vs].sort((a, b) => a[1].wins / a[1].games - b[1].wins / b[1].games)) console.log(k.slice(0, 34).padEnd(36) + String(v.games).padStart(5) + '   ' + pct(v.wins / v.games).padStart(8) + '   ' + pct(v.theirs / v.games).padStart(12));
  process.exit(0);
}

if (names.length !== 4) { console.error('usage: sim-pod.js A B C D [--games N] [--seed N] [--turns N] [--trace SEED] [--dir DIR]\n       sim-pod.js --focus A [--pods N] [--dir DIR]'); process.exit(2); }
const fixtures = names.map(load);
if (argv.includes('--trace')) {
  const t = sim.tracePod(fixtures, { seed: parseInt(val('--trace', '1'), 10), maxTurns });
  fixtures.forEach((fx, i) => console.log(`[${i + 1}] ${short(fx)}`));
  console.log(t.lines.join('\n'));
  process.exit(0);
}
report(sim.simulatePod(fixtures, { games: parseInt(val('--games', '200'), 10), seed, maxTurns }), fixtures);
