#!/usr/bin/env node
'use strict';
/**
 * Build the goldfish-sim REVIEW page: for each deck, the turns-to-win numbers plus three
 * full play-by-play games (a fast one, a typical one, a slow one) and everything the kernel
 * skipped — so a person who knows the deck can judge whether the simulator plays it sanely.
 *
 *   node scripts/sim-review.js                         # the committed sim fixtures
 *   node scripts/sim-review.js --dir /path/to/fixtures # any folder of sim fixtures
 *   node scripts/sim-review.js krenko-goblins --games 2000 --out /tmp/review
 *
 * Writes <out>/index.html + <out>/review-data.js (open index.html in a browser).
 */
const fs = require('fs');
const path = require('path');
const sim = require('../engine2/sim');

const argv = process.argv.slice(2);
const val = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] != null ? argv[i + 1] : dflt; };
const flagArgs = new Set(['--games', '--seed', '--turns', '--dir', '--out', '--interaction', '--opponents']);
const dir = val('--dir', path.join(__dirname, '..', 'engine2', 'sim', 'fixtures'));
const out = val('--out', path.join(require('os').tmpdir(), 'sim-review'));
const games = parseInt(val('--games', '1000'), 10), seed = parseInt(val('--seed', '1'), 10);
const maxTurns = parseInt(val('--turns', '20'), 10), interaction = val('--interaction', 'hold'), opponents = val('--opponents', 'typical');
const only = argv.filter((a, i) => !a.startsWith('--') && !flagArgs.has(argv[i - 1]));
const slugs = (only.length ? only : fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, ''))).sort();

// Split a trace into turns: [{ title, lines, summary }].
function byTurn(lines) {
  const turns = [{ title: 'Opening hand', lines: [], summary: '' }];
  for (const l of lines) {
    const m = /^── (.+) ──$/.exec(l);
    if (m) { turns.push({ title: m[1], lines: [], summary: '' }); continue; }
    const cur = turns[turns.length - 1];
    if (/^\s+end of turn:/.test(l)) cur.summary = l.replace(/^\s+end of turn:\s*/, ''); else cur.lines.push(l);
  }
  return turns;
}

function sample(fixture, label, why, g) {
  if (!g) return null;
  const t = sim.traceGame(fixture, { seed: g.seed, maxTurns, interaction, opponents });
  return { label, why, seed: g.seed, winTurn: t.winTurn, won: t.won, result: t.won ? `Won on turn ${t.winTurn}` : (t.game.over ? `Lost on turn ${t.game.turn}: ${t.game.winReason}` : `No win in ${maxTurns} turns`),
    turns: byTurn(t.lines), skips: t.skips };
}

const decks = [];
for (const slug of slugs) {
  const fixture = JSON.parse(fs.readFileSync(path.join(dir, slug + '.json'), 'utf8'));
  const r = sim.simulate(fixture, { games, seed, maxTurns, interaction, opponents, perGame: true });
  // Rank games by speed (never-won = slowest) and take the 10th / 50th / 90th percentile game.
  const ranked = r.perGame.slice().sort((a, b) => (a.winTurn == null ? 99 : a.winTurn) - (b.winTurn == null ? 99 : b.winTurn) || a.seed - b.seed);
  const at = p => ranked[Math.min(ranked.length - 1, Math.floor(p * ranked.length))];
  decks.push({
    slug, name: fixture.name, commander: fixture.commander, plan: r.plan.direction, games: r.games, maxTurns,
    winRate: r.winRate, median: r.winRate >= 0.5 ? r.medianAll : null, p25: r.p25, p75: r.p75, fastest: r.fastest, losses: r.losses,
    winByTurn: r.winByTurn, avgDamageByTurn: r.avgDamageByTurn, avgManaByTurn: r.avgManaByTurn,
    commanderTurn: r.avgCommanderTurn, commanderCastRate: r.commanderCastRate, mulligans: r.avgMulligans,
    uniqueCards: r.uniqueCards, missingIR: fixture.missing_ir || [],
    unmodelled: r.unmodelled.map(u => ({ name: u.name, share: u.games / r.games, reasons: u.reasons.slice(0, 3) })),
    kernelNotes: r.kernelNotes,
    samples: [
      sample(fixture, 'Fast game', 'faster than 9 in 10', at(0.1)),
      sample(fixture, 'Typical game', 'the median game', at(0.5)),
      sample(fixture, 'Slow game', 'slower than 9 in 10', at(0.9)),
    ].filter(Boolean),
  });
  console.log(`${slug}: ${(r.winRate * 100).toFixed(0)}% win, median ${r.winRate >= 0.5 ? r.medianAll : '>' + maxTurns}`);
}

fs.mkdirSync(out, { recursive: true });
const data = { generated: new Date().toISOString().slice(0, 10), games, seed, maxTurns, interaction, opponents, decks };
fs.writeFileSync(path.join(out, 'review-data.js'), 'window.SIM_REVIEW = ' + JSON.stringify(data) + ';\n');
fs.copyFileSync(path.join(__dirname, 'sim-review.template.html'), path.join(out, 'index.html'));
console.log(`\nReview page → ${path.join(out, 'index.html')}`);
