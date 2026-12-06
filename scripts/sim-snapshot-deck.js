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

const ROW_COLS = ['oracle_id', 'name', 'type_line', 'oracle_text', 'mana_cost', 'cmc', 'power', 'toughness',
  'loyalty', 'keywords_json', 'layout', 'produced_mana_json', 'color_identity_json', 'faces_json'];

const parseMaybe = v => { if (v == null || typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return v; } };

async function snapshotDeck(db, deck) {
  const entries = [{ name: deck.commander, qty: 1, commander: true },
    ...deck.cards.filter(c => c.name !== deck.commander).map(c => ({ name: c.name, qty: c.qty || 1 }))];
  const names = [...new Set(entries.map(e => e.name))];
  const [rows] = await db.query(
    `SELECT ${ROW_COLS.map(c => 'o.' + c).join(', ')}, s.ir_json, s.status
       FROM scryfall_oracle_cards o LEFT JOIN card_semantics s ON s.oracle_id = o.oracle_id
      WHERE o.name IN (?)`, [names]);
  // Several oracle rows can share a name (tokens, art cards); prefer a real card, then the one with an IR.
  // (An art-series row named "Clearwater Pathway" once stood in for the land, so the deck never played it.)
  const junk = r => /^(art_series|token|double_faced_token|emblem|vanguard|scheme|planar)$/i.test(String(r.layout || ''));
  const byName = new Map();
  const keep = (key, r) => {
    const cur = byName.get(key);
    if (!cur || (junk(cur) && !junk(r)) || (junk(cur) === junk(r) && r.ir_json && !cur.ir_json)) byName.set(key, r);
  };
  for (const r of rows) keep(r.name, r);
  // Decklists name a double-faced card by its front face; the oracle row is "Front // Back".
  for (const name of names.filter(n => !byName.has(n) || !byName.get(n).ir_json || junk(byName.get(n)))) {
    const [more] = await db.query(
      `SELECT ${ROW_COLS.map(c => 'o.' + c).join(', ')}, s.ir_json, s.status
         FROM scryfall_oracle_cards o LEFT JOIN card_semantics s ON s.oracle_id = o.oracle_id
        WHERE o.name LIKE ?`, [name.replace(/[%_\\]/g, '\\$&') + ' // %']);
    for (const r of more) keep(name, r);
  }
  const cards = [], missing = [];
  for (const e of entries) {
    const r = byName.get(e.name);
    if (!r) { missing.push(e.name); cards.push({ ...e, row: null, ir: null }); continue; }
    const row = {};
    for (const c of ROW_COLS) row[c] = parseMaybe(r[c]);
    // Faces: only what the sim reads (a double-faced creature's power, toughness, loyalty and a battle's
    // defense live here; scripts/backfill-face-stats.js fills them for rows imported before they were stored).
    row.faces_json = Array.isArray(row.faces_json) ? row.faces_json.map(f => ({ name: f.name, power: f.power, toughness: f.toughness, loyalty: f.loyalty, defense: f.defense })) : null;
    let ir = null;
    if (r.ir_json) { ir = JSON.parse(r.ir_json); delete ir._prov; } else missing.push(e.name);
    cards.push({ ...e, row, ir });
  }
  return { name: deck.name, commander: deck.commander, source: deck.source, cards, missing_ir: missing };
}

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
