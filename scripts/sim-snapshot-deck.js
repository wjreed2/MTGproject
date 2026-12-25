#!/usr/bin/env node
'use strict';
/**
 * Snapshot a deck fixture + its CardIRs into a self-contained sim fixture, so the
 * simulator and its tests run with no DB/network (engine2/sim/fixtures/<deck>.json).
 *
 * READ-ONLY against the local DB (card_semantics + scryfall_oracle_cards).
 *
 * Usage:
 *   node scripts/sim-snapshot-deck.js krenko-goblins talrand-spellslinger
 *   node scripts/sim-snapshot-deck.js --all            # every engine2/fixtures/decks/*.json
 *   node scripts/sim-snapshot-deck.js --out /tmp/x krenko-goblins
 *   node scripts/sim-snapshot-deck.js --out /tmp/x /path/to/my-deck.json   # { name, commander, cards: [{ name, qty }] }
 */

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const DECK_DIR = path.join(__dirname, '..', 'engine2', 'fixtures', 'decks');
const DEFAULT_OUT = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');

const { snapshotDeck } = require('../lib/sim-snapshot');

async function main() {
  const argv = process.argv.slice(2);
  const outIdx = argv.indexOf('--out');
  const outDir = outIdx >= 0 ? argv.splice(outIdx, 2)[1] : DEFAULT_OUT;
  const all = argv.includes('--all');
  const slugs = all ? fs.readdirSync(DECK_DIR).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, ''))
    : argv.filter(a => !a.startsWith('--'));
  if (!slugs.length) { console.error('usage: sim-snapshot-deck.js <deck-slug>… | --all'); process.exit(2); }
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'mtgproject', charset: 'utf8mb4',
  });
  fs.mkdirSync(outDir, { recursive: true });
  for (const slug of slugs) {
    // A slug names a deck in engine2/fixtures/decks; a path to any deck-list JSON works too.
    const file = fs.existsSync(slug) ? slug : path.join(DECK_DIR, slug + '.json');
    const deck = JSON.parse(fs.readFileSync(file, 'utf8'));
    const snap = await snapshotDeck(db, deck);
    const out = path.join(outDir, path.basename(file, '.json') + '.json');
    fs.writeFileSync(out, JSON.stringify(snap) + '\n');
    const total = snap.cards.reduce((s, c) => s + c.qty, 0);
    console.log(`${slug}: ${snap.cards.length} unique / ${total} cards, ${snap.missing_ir.length} without IR` +
      (snap.missing_ir.length ? ` (${snap.missing_ir.join(', ')})` : '') + ` → ${path.relative(process.cwd(), out)}`);
  }
  await db.end();
}

if (require.main === module) main().catch(e => { console.error(e.code || e.message); process.exit(1); });
module.exports = { snapshotDeck };
