#!/usr/bin/env node
/**
 * Backfill/refresh scryfall_oracle_cards from the Scryfall oracle bulk feed: the engine2
 * columns (keywords_json, legalities_json, layout, edhrec_rank, produced_mana_json,
 * legal_commander) PLUS the text ground-truth the validator compares against
 * (oracle_text, type_line, mana_cost, faces_json, power/toughness/loyalty — rows imported
 * before faces_json existed otherwise break multiface validation). Lighter companion to
 * the full admin re-import (POST /api/admin/scryfall/import-oracle).
 *
 * Only UPDATEs existing rows — never inserts. Idempotent; safe to re-run.
 *
 * Usage: node scripts/backfill-oracle-columns.js
 */
'use strict';

const mysql = require('mysql2/promise');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
// stream-json's exports map only exposes the root; use resolved path for sub-modules
// (same workaround as server.js:22).
const { withParserAsStream: streamJsonArray } = require(
  path.join(__dirname, '..', 'node_modules/stream-json/src/streamers/stream-array.js'));
const { asStream: streamJsonl } = require(
  path.join(__dirname, '..', 'node_modules/stream-json/src/jsonl/parser.js'));

function pool() {
  return mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'mtgproject',
    connectionLimit: 4,
    charset: 'utf8mb4',
  });
}

async function main() {
  const db = pool();
  try {
    const idxRes = await fetch('https://api.scryfall.com/bulk-data', { headers: { 'User-Agent': 'MTGproject-engine2/1.0' } });
    if (!idxRes.ok) throw new Error(`bulk-data index HTTP ${idxRes.status}`);
    const idx = await idxRes.json();
    const feed = (idx?.data || []).find(r => r?.type === 'oracle_cards');
    // The bulk feed moved from a plain .json array (download_uri) to gzip-compressed
    // JSONL (jsonl_download_uri) — same dual-format handling as the server import.
    const bulkUri = feed?.jsonl_download_uri || feed?.download_uri;
    if (!bulkUri) throw new Error('oracle_cards feed missing');
    const bulkIsGz = /\.gz(\?|$)/i.test(bulkUri);
    const bulkIsJsonl = /\.jsonl(\.gz)?(\?|$)/i.test(bulkUri);
    console.log(`streaming ${bulkUri} (updated ${feed.updated_at})`);
    const dataRes = await fetch(bulkUri, { headers: { 'User-Agent': 'MTGproject-engine2/1.0' } });
    if (!dataRes.ok) throw new Error(`bulk download HTTP ${dataRes.status}`);

    const conn = await db.getConnection();
    let updated = 0, seen = 0, batch = [];
    // Same compact per-face payload the server import writes (server.js facesToJson).
    const facesToJson = (c) => {
      const faces = Array.isArray(c?.card_faces) ? c.card_faces : [];
      if (faces.length < 2) return null;
      return JSON.stringify(faces.map(f => ({
        name: f?.name || '',
        type_line: f?.type_line || '',
        oracle_text: f?.oracle_text || '',
        mana_cost: f?.mana_cost || '',
        image_uris: f?.image_uris
          ? { small: f.image_uris.small || null, normal: f.image_uris.normal || null, large: f.image_uris.large || null }
          : null,
        // Per-face stats: a double-faced creature's power/toughness (and a walker's loyalty, a
        // battle's defense) live only here — the row's own columns are NULL for these layouts.
        ...Object.fromEntries(['power', 'toughness', 'loyalty', 'defense']
          .filter(k => f?.[k] != null && f[k] !== '').map(k => [k, String(f[k])])),
      })));
    };
    const flush = async () => {
      if (!batch.length) return;
      await conn.beginTransaction();
      for (const row of batch) {
        const [r] = await conn.query(
          `UPDATE scryfall_oracle_cards SET keywords_json=?, legalities_json=?, layout=?,
             edhrec_rank=?, produced_mana_json=?, legal_commander=?,
             oracle_text=?, type_line=?, mana_cost=?, faces_json=?, power=?, toughness=?, loyalty=?
           WHERE oracle_id=?`, row);
        if (r.affectedRows) updated++;
      }
      await conn.commit();
      batch = [];
      process.stdout.write(`\r${seen} scanned · ${updated} updated   `);
    };

    await new Promise((resolve, reject) => {
      const nodeStream = require('stream').Readable.fromWeb(dataRes.body);
      const decoded = bulkIsGz ? nodeStream.pipe(require('zlib').createGunzip()) : nodeStream;
      const arr = decoded.pipe(bulkIsJsonl ? streamJsonl() : streamJsonArray());
      if (decoded !== nodeStream) decoded.on('error', reject);
      arr.on('data', ({ value: c }) => {
        seen++;
        const oid = String(c?.oracle_id || '').toLowerCase();
        if (!/^[0-9a-f-]{36}$/i.test(oid)) return;
        batch.push([
          JSON.stringify(Array.isArray(c?.keywords) ? c.keywords : []),
          JSON.stringify(c?.legalities || {}),
          c?.layout || null,
          Number.isFinite(Number(c?.edhrec_rank)) ? Number(c.edhrec_rank) : null,
          JSON.stringify(Array.isArray(c?.produced_mana) ? c.produced_mana : []),
          c?.legalities?.commander === 'legal' ? 1 : 0,
          c?.oracle_text || null,
          c?.type_line || null,
          c?.mana_cost || null,
          facesToJson(c),
          c?.power || null,
          c?.toughness || null,
          c?.loyalty || null,
          oid,
        ]);
        if (batch.length >= 200) {
          arr.pause();
          flush().then(() => arr.resume()).catch(e => { arr.destroy(e); reject(e); });
        }
      });
      arr.on('end', () => flush().then(resolve).catch(reject));
      arr.on('error', reject);
      nodeStream.on('error', reject);
    });
    conn.release();
    const [[stats]] = await db.query(
      `SELECT COUNT(*) total, SUM(keywords_json IS NOT NULL) filled, SUM(legal_commander=1) cmdr
       FROM scryfall_oracle_cards`);
    console.log(`\ndone: ${updated} rows updated · ${stats.filled}/${stats.total} have keywords_json · ${stats.cmdr} commander-legal`);
  } finally {
    await db.end();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
