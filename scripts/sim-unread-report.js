#!/usr/bin/env node
/**
 * Run four-player pods over a directory of sim snapshots, store everything the engine did not
 * read in sim_unread_effects (lib/sim-unread.js), mark rows fixed that this run shows are read
 * now, and print the top of the open list.
 *
 * Usage:
 *   node scripts/sim-unread-report.js --dir <snapshots> [--pods 100] [--seed 1] [--min-games 5] [--top 40]
 *                                     [--dry-run] [--no-mark-fixed] [--allow-remote-db]
 *
 * "Fixed": an open row whose card had the chance to run its text (cast, entered the battlefield,
 * or one of its abilities resolved) in at least --min-games games of this run, and whose reason
 * never recurred. A card that was never drawn proves nothing and is left open.
 *
 * Refuses a non-local DB_HOST unless --allow-remote-db is given.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const sim = require('../engine2/sim');
const U = require('../lib/sim-unread');

function arg(argv, name, dflt) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; }

function engineVersion() {
  try {
    const sha = execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = execSync('git status --porcelain -- engine2/sim', { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return sha + (dirty ? '-dirty' : '');
  } catch (_) { return null; }
}

/** Play the pods and collect what was not read. Pure apart from the simulator: no DB. */
function collect(pool, pods, seed) {
  const rng = sim.mulberry32(seed);
  const rows = [], exercised = [];
  for (let p = 0; p < pods; p++) {
    const a = pool.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    const r = sim.simulatePod(a.slice(0, 4), { games: 4, seed: seed * 1000 + p });
    rows.push(...r.unread.rows); exercised.push(...r.unread.exercised);
  }
  // A card with no semantics in a snapshot is not read at all, drawn or not.
  const seen = new Set();
  for (const fx of pool) for (const c of fx.cards) {
    if (c.ir || seen.has(c.name) || /^(plains|island|swamp|mountain|forest|wastes)$/i.test(c.name)) continue;
    seen.add(c.name);
    rows.push({ name: c.name, oracle_id: (c.row && c.row.oracle_id) || null, reason: 'no card semantics — played as a blank card', count: 1, games: 1 });
  }
  return { rows, exercised };
}

async function main() {
  const argv = process.argv.slice(2);
  const dir = arg(argv, '--dir');
  if (!dir) { console.error('usage: sim-unread-report.js --dir <snapshots> [--pods N] [--seed S] [--min-games N] [--top N] [--dry-run] [--no-mark-fixed]'); process.exit(2); }
  const pods = +arg(argv, '--pods', 100), seed = +arg(argv, '--seed', 1), minGames = +arg(argv, '--min-games', 5), top = +arg(argv, '--top', 40);
  const dry = argv.includes('--dry-run'), markFixed = !argv.includes('--no-mark-fixed');
  if (!/^(localhost|127\.0\.0\.1|::1|)$/i.test(String(process.env.DB_HOST || '')) && !argv.includes('--allow-remote-db') && !dry) {
    console.error('DB_HOST is not local; refusing. Pass --allow-remote-db to run against it deliberately.');
    process.exit(2);
  }
  const pool = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  if (pool.length < 4) { console.error('need at least four decks in ' + dir); process.exit(2); }
  const t0 = Date.now();
  const { rows, exercised } = collect(pool, pods, seed);
  const merged = U.mergeRows(rows);
  console.log(`${pool.length} decks · ${pods} pods (${pods * 4} games) in ${((Date.now() - t0) / 1000).toFixed(0)}s · ${merged.length} card×reason rows · ${new Set(merged.map(r => r.name)).size} cards`);
  if (dry) {
    for (const r of merged.sort((a, b) => b.games - a.games).slice(0, top)) console.log(String(r.games).padStart(5), r.name, '::', String(r.reason).slice(0, 110));
    return;
  }
  const mysql = require('mysql2/promise');
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'mtgproject', charset: 'utf8mb4',
  });
  try {
    await U.ensureSimUnreadTable(db);
    const before = await U.counts(db);
    const ver = engineVersion();
    await U.upsertUnread(db, merged, { source: 'batch', engineVersion: ver });
    let fixed = 0;
    if (markFixed) {
      const open = await U.listOpen(db, { limit: 100000 });
      const keys = U.fixedCandidates(open, new Set(merged.map(r => r.key)), exercised, minGames);
      fixed = await U.setStatus(db, keys, 'fixed', `not seen in ${pods * 4} games on ${ver || '?'} with the card exercised in ≥${minGames}`);
    }
    const after = await U.counts(db);
    console.log(`engine ${ver} · open ${before.open} → ${after.open} (cards ${before.openCards} → ${after.openCards}) · marked fixed this run ${fixed} · fixed total ${after.fixed} · wontfix ${after.wontfix}`);
    for (const r of await U.listOpen(db, { limit: top })) console.log(String(r.games_seen).padStart(6), String(r.times_seen).padStart(7), r.card_name, '::', r.reason + (r.detail ? ': ' + String(r.detail).slice(0, 90) : ''));
  } finally {
    await db.end();
  }
}

if (require.main === module) main().catch(e => { console.error(e.code || e.message); process.exit(1); });
module.exports = { collect };
