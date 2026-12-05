#!/usr/bin/env node
'use strict';
/**
 * Goldfish-simulate a deck: turns-to-win distribution + what the kernel could not execute.
 *
 *   node scripts/sim-deck.js krenko-goblins                 # 1000 games, summary
 *   node scripts/sim-deck.js krenko-goblins --games 5000 --seed 7
 *   node scripts/sim-deck.js krenko-goblins --trace 3       # play-by-play of the game with seed 3
 *   node scripts/sim-deck.js talrand-spellslinger --interaction fire
 *   node scripts/sim-deck.js path/to/fixture.json --json
 *
 * Deck = a sim fixture made by scripts/sim-snapshot-deck.js (engine2/sim/fixtures/<slug>.json).
 * --interaction hold (default): removal / counterspells are dead cards (strict goldfish).
 * --interaction fire: they may be cast into an imaginary target when that triggers something.
 * --opponents typical (default): opponents take ordinary turns and decide whether to pay your taxes.
 * --opponents silent: opponents do nothing at all.
 */
const fs = require('fs');
const path = require('path');
const sim = require('../engine2/sim');

const argv = process.argv.slice(2);
const val = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] != null ? argv[i + 1] : dflt; };
const flagArgs = new Set(['--games', '--seed', '--turns', '--trace', '--interaction', '--opponents', '--dir']);
const slug = argv.find((a, i) => !a.startsWith('--') && !flagArgs.has(argv[i - 1]));
if (!slug) { console.error('usage: sim-deck.js <deck-slug | fixture.json> [--games N] [--seed N] [--turns N] [--trace SEED] [--interaction hold|fire] [--opponents typical|silent] [--json]'); process.exit(2); }
const dir = val('--dir', path.join(__dirname, '..', 'engine2', 'sim', 'fixtures'));
const file = fs.existsSync(slug) ? slug : path.join(dir, slug.replace(/\.json$/, '') + '.json');
const fixture = JSON.parse(fs.readFileSync(file, 'utf8'));
const opts = { games: parseInt(val('--games', '1000'), 10), seed: parseInt(val('--seed', '1'), 10), maxTurns: parseInt(val('--turns', '20'), 10), interaction: val('--interaction', 'hold'), opponents: val('--opponents', 'typical') };

if (argv.includes('--trace')) {
  const t = sim.traceGame(fixture, { ...opts, seed: parseInt(val('--trace', '1'), 10) });
  console.log(t.lines.join('\n'));
  console.log(t.won ? `\nWon on turn ${t.winTurn}.` : `\nNo win within ${opts.maxTurns} turns.`);
  if (t.skips.length) { console.log('\nSkipped (not simulated) this game:'); for (const s of t.skips) console.log(`  ${s.name} — ${s.reasons.join(' | ')}`); }
} else {
  const r = sim.simulate(fixture, opts);
  console.log(argv.includes('--json') ? JSON.stringify(r, null, 1) : sim.formatReport(r));
}
