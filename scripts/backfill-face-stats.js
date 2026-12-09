#!/usr/bin/env node
/**
 * Backfill per-face power / toughness / loyalty / defense into scryfall_oracle_cards.faces_json.
 *
 * A multi-faced card (transform, modal_dfc, flip, adventure, split, prepare…) keeps its faces in
 * faces_json, but imports before 2026-12 stored only each face's name, type line, text, cost and
 * images — and the row's own power/toughness columns are NULL for these layouts, because Scryfall
 * puts the numbers on the faces. A double-faced creature (Tergrid, Avatar Aang, Edgar) therefore
 * had no readable P/T anywhere. The importers (server.js facesToJson, backfill-oracle-columns.js)
 * now write the stats; this script adds them to rows already imported, without touching anything
 * else in the row.
 *
 * Additive only: keys are merged into each stored face (matched by face name, else position).
 * A row is written only when a value changes, so running it twice updates nothing the second time.
 *
 * Usage:
 *   node scripts/backfill-face-stats.js                     # stream the Scryfall oracle bulk feed
 *   node scripts/backfill-face-stats.js --file oracle.jsonl.gz   # or a downloaded bulk file (.json/.jsonl/.gz)
 *   node scripts/backfill-face-stats.js --dry-run           # report what would change, write nothing
 *
 * Refuses to run against a non-local DB_HOST unless --allow-remote-db is given (production runs
 * are a deliberate, separate decision).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { withParserAsStream: streamJsonArray } = require(
  path.join(__dirname, '..', 'node_modules/stream-json/src/streamers/stream-array.js'));
const { asStream: streamJsonl } = require(
  path.join(__dirname, '..', 'node_modules/stream-json/src/jsonl/parser.js'));

const STATS = ['power', 'toughness', 'loyalty', 'defense'];

/** The stats a Scryfall face carries, as strings (Scryfall's own form: "4", "*", "1+*"). */
function faceStats(f) {
  const out = {};
  for (const k of STATS) if (f && f[k] != null && f[k] !== '') out[k] = String(f[k]);
  return out;
}

/**
 * Merge a Scryfall card's per-face stats into the stored faces array. Returns the new array,
 * or null when nothing would change. `stored` may be null (a row imported before faces_json):
 * then the full compact face payload is written, as the importers write it.
 */
function mergeFaceStats(stored, card) {
  const faces = Array.isArray(card && card.card_faces) ? card.card_faces : [];
  if (faces.length < 2) return null;
  if (!Array.isArray(stored) || !stored.length) {
    return faces.map(f => Object.assign({
      name: f.name || '', type_line: f.type_line || '', oracle_text: f.oracle_text || '', mana_cost: f.mana_cost || '',
      image_uris: f.image_uris ? { small: f.image_uris.small || null, normal: f.image_uris.normal || null, large: f.image_uris.large || null } : null,
    }, faceStats(f)));
  }
  let changed = false;
  const next = stored.map((sf, i) => {
    const src = faces.find(f => f && sf && f.name === sf.name) || faces[i];
    if (!src || !sf || typeof sf !== 'object') return sf;
    const st = faceStats(src), out = Object.assign({}, sf);
    for (const k of STATS) {
      if (st[k] != null && out[k] !== st[k]) { out[k] = st[k]; changed = true; }
    }
    return out;
  });
  return changed ? next : null;
}

const isLocalHost = h => /^(localhost|127\.0\.0\.1|::1|)$/i.test(String(h || ''));

async function openBulk(file) {
  if (file) {
    const s = fs.createReadStream(file);
    const gz = /\.gz$/i.test(file), jsonl = /\.jsonl(\.gz)?$/i.test(file);
    return { stream: gz ? s.pipe(require('zlib').createGunzip()) : s, jsonl };
  }
  const ua = { headers: { 'User-Agent': 'MTGproject-engine2/1.0', Accept: 'application/json' } };
  const idx = await (await fetch('https://api.scryfall.com/bulk-data', ua)).json();
  const feed = (idx && idx.data || []).find(r => r && r.type === 'oracle_cards');
  const uri = feed && (feed.jsonl_download_uri || feed.download_uri);
  if (!uri) throw new Error('oracle_cards feed missing from Scryfall bulk-data');
  console.log(`streaming ${uri} (updated ${feed.updated_at})`);
  const res = await fetch(uri, ua);
  if (!res.ok) throw new Error(`bulk download HTTP ${res.status}`);
  const s = require('stream').Readable.fromWeb(res.body);
  return { stream: /\.gz(\?|$)/i.test(uri) ? s.pipe(require('zlib').createGunzip()) : s, jsonl: /\.jsonl(\.gz)?(\?|$)/i.test(uri) };
}

async function main() {
  const argv = process.argv.slice(2);
  const dry = argv.includes('--dry-run');
  const fi = argv.indexOf('--file');
  const file = fi >= 0 ? argv[fi + 1] : null;
  if (!isLocalHost(process.env.DB_HOST) && !argv.includes('--allow-remote-db')) {
    console.error('DB_HOST is not local; refusing. Pass --allow-remote-db to run against it deliberately.');
    process.exit(2);
  }
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'mtgproject', charset: 'utf8mb4',
  });
  try {
    // Every row that has, or should have, faces: multi-faced layouts and "A // B" names.
    const [rows] = await db.query(
      `SELECT oracle_id, faces_json FROM scryfall_oracle_cards
        WHERE faces_json IS NOT NULL OR name LIKE '% // %'`);
    const want = new Map();
    for (const r of rows) {
      let f = r.faces_json;
      if (typeof f === 'string') { try { f = JSON.parse(f); } catch (_) { f = null; } }
      want.set(String(r.oracle_id).toLowerCase(), f);
    }
    console.log(`${want.size} multi-faced rows in the catalog${dry ? ' (dry run)' : ''}`);
    const { stream, jsonl } = await openBulk(file);
    const updates = [];
    let seen = 0;
    await new Promise((resolve, reject) => {
      const arr = stream.pipe(jsonl ? streamJsonl() : streamJsonArray());
      arr.on('data', ({ value: c }) => {
        seen++;
        const oid = String(c && c.oracle_id || '').toLowerCase();
        if (!want.has(oid)) return;
        const next = mergeFaceStats(want.get(oid), c);
        if (next) updates.push([JSON.stringify(next), oid]);
      });
      arr.on('end', resolve);
      arr.on('error', reject);
      stream.on('error', reject);
    });
    console.log(`${seen} cards scanned · ${updates.length} rows to update`);
    if (!dry) {
      for (let i = 0; i < updates.length; i += 200) {
        await db.beginTransaction();
        for (const u of updates.slice(i, i + 200)) await db.query('UPDATE scryfall_oracle_cards SET faces_json=? WHERE oracle_id=?', u);
        await db.commit();
      }
      console.log(`updated ${updates.length} rows`);
    }
  } finally {
    await db.end();
  }
}

if (require.main === module) main().catch(e => { console.error(e.code || e.message); process.exit(1); });
module.exports = { mergeFaceStats, faceStats };
