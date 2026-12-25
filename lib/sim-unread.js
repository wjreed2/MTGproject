'use strict';
/**
 * What the engine did not read — a stored worklist (table sim_unread_effects).
 *
 * The pod simulator (engine2/sim) skips any card text it cannot play and records why with
 * Game#skip(name, reason). Game#unread() returns those per seat, with card identity, at the end
 * of a game; simulatePod() merges them as result.unread. This module stores them so the list
 * can be worked down: one row per (card, normalised reason), with counters, first/last seen,
 * where it was seen (batch runs or live playtests), the engine version, and a status.
 *
 * Callers:
 *   - scripts/sim-unread-report.js (batch): runs pods over snapshots, upserts, marks fixed.
 *   - the live playtest: at the end of a game, for each seat
 *       await upsertUnread(db, game.unread().rows.map(r => ({ ...r, games: 1 })), { source: 'playtest', engineVersion })
 *     Nothing here assumes a batch run; rows carry no user ids or deck contents.
 *
 * `db` is anything with mysql2's promise `query(sql, params)`.
 */
const crypto = require('crypto');

const TABLE = 'sim_unread_effects';
const SOURCES = ['batch', 'playtest'];

const DDL = `
  CREATE TABLE IF NOT EXISTS ${TABLE} (
    id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    unread_key        CHAR(40) NOT NULL,
    oracle_id         CHAR(36) NULL,
    card_name         VARCHAR(255) NOT NULL,
    reason            VARCHAR(255) NOT NULL,
    detail            TEXT NULL,
    times_seen        BIGINT UNSIGNED NOT NULL DEFAULT 0,
    games_seen        BIGINT UNSIGNED NOT NULL DEFAULT 0,
    first_seen        BIGINT NOT NULL,
    last_seen         BIGINT NOT NULL,
    sources           SET('batch','playtest') NOT NULL DEFAULT '',
    first_engine      VARCHAR(64) NULL,
    last_engine       VARCHAR(64) NULL,
    status            ENUM('open','fixed','wontfix') NOT NULL DEFAULT 'open',
    status_note       VARCHAR(512) NULL,
    status_changed_at BIGINT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_sim_unread_key (unread_key),
    INDEX idx_sim_unread_status (status, games_seen),
    INDEX idx_sim_unread_card (card_name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

/** Create the table if it is missing. Additive; safe to run any number of times. */
async function ensureSimUnreadTable(db) { await db.query(DDL); }

/** One spelling for the same reason: case, whitespace, dashes, quotes and a trailing full stop. */
function normalizeReason(reason) {
  return String(reason || '').normalize('NFKC').toLowerCase()
    .replace(/[−–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
}

/** "condition: if you control a Gate" → { reason: 'condition', detail: 'if you control a Gate' }. */
function splitReason(reason) {
  const s = String(reason || '').trim(), i = s.indexOf(': ');
  return i > 0 && i < 120 ? { reason: s.slice(0, i), detail: s.slice(i + 2) } : { reason: s, detail: null };
}

/**
 * The same gap on the same card is one row: card name + normalised reason. The name, not the
 * oracle id, so a sighting without an id (a token, a caller that has none) lands on the same row;
 * the oracle id is stored alongside once known.
 */
function unreadKey(row) {
  const who = 'n:' + String(row.name || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha1').update(who + '|' + normalizeReason(row.reason)).digest('hex');
}

/** Merge rows that share a key (counts add up) — so one call never sends the same key twice. */
function mergeRows(rows) {
  const out = new Map();
  for (const r of rows || []) {
    if (!r || !r.name || !r.reason) continue;
    const k = unreadKey(r), a = out.get(k);
    if (a) { a.count += r.count || 1; a.games += r.games || 1; if (!a.oracle_id && r.oracle_id) a.oracle_id = r.oracle_id; }
    else out.set(k, { key: k, oracle_id: r.oracle_id || null, name: String(r.name).slice(0, 255), reason: r.reason, text: r.text || null, count: r.count || 1, games: r.games || 1 });
  }
  return [...out.values()];
}

/**
 * Add a batch of { oracle_id, name, reason, text?, count, games? } rows. Counters add up; a row
 * that was marked fixed and is seen again is reopened (wontfix stays wontfix).
 * Returns the number of distinct keys written.
 */
async function upsertUnread(db, rows, opts) {
  const o = Object.assign({ source: 'batch', engineVersion: null, now: Date.now() }, opts);
  if (!SOURCES.includes(o.source)) throw new Error('sim-unread: source must be batch or playtest');
  const merged = mergeRows(rows);
  for (let i = 0; i < merged.length; i += 200) {
    const chunk = merged.slice(i, i + 200), vals = [], ph = [];
    for (const r of chunk) {
      const sp = splitReason(r.reason);
      ph.push('(?,?,?,?,?,?,?,?,?,?,?,?)');
      vals.push(r.key, r.oracle_id, r.name, sp.reason.slice(0, 255), r.text || sp.detail, r.count, r.games, o.now, o.now, o.source, o.engineVersion, o.engineVersion);
    }
    await db.query(
      `/* sim-unread:upsert */ INSERT INTO ${TABLE}
         (unread_key, oracle_id, card_name, reason, detail, times_seen, games_seen, first_seen, last_seen, sources, first_engine, last_engine)
       VALUES ${ph.join(',')}
       ON DUPLICATE KEY UPDATE
         oracle_id = COALESCE(oracle_id, VALUES(oracle_id)),
         times_seen = times_seen + VALUES(times_seen),
         games_seen = games_seen + VALUES(games_seen),
         last_seen = GREATEST(last_seen, VALUES(last_seen)),
         sources = CONCAT_WS(',', NULLIF(sources, ''), VALUES(sources)),
         last_engine = VALUES(last_engine),
         status_note = IF(status = 'fixed', CONCAT('reopened: seen again on ', COALESCE(VALUES(last_engine), '?')), status_note),
         status_changed_at = IF(status = 'fixed', VALUES(last_seen), status_changed_at),
         status = IF(status = 'fixed', 'open', status)`, vals);
  }
  return merged.length;
}

/** Open rows, most frequent first. */
async function listOpen(db, opts) {
  const o = Object.assign({ limit: 50, status: 'open' }, opts);
  const [rows] = await db.query(
    `/* sim-unread:list */ SELECT unread_key, oracle_id, card_name, reason, detail, times_seen, games_seen, first_seen, last_seen, sources, last_engine, status, status_note
       FROM ${TABLE} WHERE status = ? ORDER BY games_seen DESC, times_seen DESC, card_name LIMIT ?`, [o.status, Math.max(1, o.limit | 0)]);
  return rows;
}

/** Counts by status, for before/after reports. */
async function counts(db) {
  const [rows] = await db.query(`/* sim-unread:counts */ SELECT status, COUNT(*) AS n, COUNT(DISTINCT card_name) AS cards FROM ${TABLE} GROUP BY status`);
  const out = { open: 0, fixed: 0, wontfix: 0, openCards: 0 };
  for (const r of rows) { out[r.status] = Number(r.n); if (r.status === 'open') out.openCards = Number(r.cards); }
  return out;
}

/** Set a row's status by key (open / fixed / wontfix), with a note. */
async function setStatus(db, keys, status, note, now) {
  if (!['open', 'fixed', 'wontfix'].includes(status)) throw new Error('sim-unread: bad status');
  if (!keys || !keys.length) return 0;
  const [r] = await db.query(`/* sim-unread:status */ UPDATE ${TABLE} SET status = ?, status_note = ?, status_changed_at = ? WHERE unread_key IN (?)`,
    [status, note ? String(note).slice(0, 512) : null, now || Date.now(), keys]);
  return r.affectedRows;
}

/**
 * After a run: which open rows can be called fixed. A row qualifies when its card had the chance
 * to run its text in at least `minGames` games of this run (cast, entered the battlefield, or one
 * of its abilities resolved — `exercised`) and the row's reason did not recur once. Cards never
 * drawn, and kernel-wide rows ("(kernel)"), are never marked. Pure: returns the keys.
 */
function fixedCandidates(openRows, seenKeys, exercised, minGames) {
  const min = minGames || 5, out = [];
  const games = new Map();
  for (const e of exercised || []) games.set(String(e.name).toLowerCase(), (games.get(String(e.name).toLowerCase()) || 0) + (e.games || 1));
  for (const r of openRows) {
    if (!r.card_name || r.card_name.startsWith('(')) continue;
    if (seenKeys.has(r.unread_key)) continue;
    if ((games.get(r.card_name.toLowerCase()) || 0) >= min) out.push(r.unread_key);
  }
  return out;
}

module.exports = { TABLE, DDL, ensureSimUnreadTable, normalizeReason, splitReason, unreadKey, mergeRows, upsertUnread, listOpen, counts, setStatus, fixedCandidates };
