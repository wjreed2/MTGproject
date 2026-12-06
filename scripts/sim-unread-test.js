#!/usr/bin/env node
/**
 * lib/sim-unread.js — normalisation, keys, merging, upsert idempotence, listing, fixed marking.
 * No database: a small in-memory stand-in plays the three statements the library sends.
 * (The real table is exercised by scripts/sim-unread-report.js against a local DB.)
 */
'use strict';
const U = require('../lib/sim-unread');
const sim = require('../engine2/sim');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); }
}

/** Enough of MySQL for the library: the upsert, the list, the counts and the status update. */
function fakeDb() {
  const rows = new Map();
  return {
    rows,
    async query(sql, p) {
      if (/CREATE TABLE IF NOT EXISTS/.test(sql)) return [{}];
      if (/sim-unread:upsert/.test(sql)) {
        for (let i = 0; i < p.length; i += 12) {
          const [key, oid, name, reason, detail, times, games, first, last, source, fe, le] = p.slice(i, i + 12);
          const r = rows.get(key);
          if (!r) rows.set(key, { unread_key: key, oracle_id: oid, card_name: name, reason, detail, times_seen: times, games_seen: games, first_seen: first, last_seen: last, sources: new Set([source]), first_engine: fe, last_engine: le, status: 'open', status_note: null });
          else {
            r.oracle_id = r.oracle_id || oid; r.times_seen += times; r.games_seen += games; r.last_seen = Math.max(r.last_seen, last); r.sources.add(source); r.last_engine = le;
            if (r.status === 'fixed') { r.status = 'open'; r.status_note = 'reopened: seen again on ' + le; }
          }
        }
        return [{ affectedRows: p.length / 12 }];
      }
      if (/sim-unread:list/.test(sql)) {
        const [status, limit] = p;
        return [[...rows.values()].filter(r => r.status === status).sort((a, b) => b.games_seen - a.games_seen || b.times_seen - a.times_seen).slice(0, limit)];
      }
      if (/sim-unread:counts/.test(sql)) {
        const by = new Map();
        for (const r of rows.values()) { const b = by.get(r.status) || { status: r.status, n: 0, names: new Set() }; b.n++; b.names.add(r.card_name); by.set(r.status, b); }
        return [[...by.values()].map(b => ({ status: b.status, n: b.n, cards: b.names.size }))];
      }
      if (/sim-unread:status/.test(sql)) {
        const [status, note, , keys] = p; let n = 0;
        for (const k of keys) { const r = rows.get(k); if (r) { r.status = status; r.status_note = note; n++; } }
        return [{ affectedRows: n }];
      }
      throw new Error('unexpected SQL: ' + sql.slice(0, 60));
    },
  };
}

(async () => {
  console.log('sim-unread — normalisation and keys');
  check('case, whitespace, dashes and a trailing full stop do not matter',
    U.normalizeReason('Condition:  If you control a Gate.') === U.normalizeReason('condition: if you control a gate') &&
    U.normalizeReason('loyalty −X ability') === U.normalizeReason('loyalty -X ability'));
  check('the same gap on the same card has one key', U.unreadKey({ oracle_id: 'ABC', name: 'X', reason: 'filter: foo.' }) === U.unreadKey({ oracle_id: 'abc', name: 'X', reason: 'Filter: foo' }));
  check('a different card or reason is a different key', U.unreadKey({ name: 'X', reason: 'a' }) !== U.unreadKey({ name: 'Y', reason: 'a' }) && U.unreadKey({ name: 'X', reason: 'a' }) !== U.unreadKey({ name: 'X', reason: 'b' }));
  const sp = U.splitReason('trigger condition: attacks you or a planeswalker you control');
  check('a reason splits into its class and the card text', sp.reason === 'trigger condition' && sp.detail === 'attacks you or a planeswalker you control', sp);
  const m = U.mergeRows([{ name: 'A', reason: 'r', count: 2, games: 1 }, { name: 'A', reason: 'R.', count: 3, games: 1, oracle_id: 'o1' }, { name: '', reason: 'x' }]);
  check('rows sharing a key merge, counts adding up; nameless rows are dropped', m.length === 1 && m[0].count === 5 && m[0].games === 2 && m[0].oracle_id === 'o1', m);

  console.log('sim-unread — upsert, list, fixed');
  const db = fakeDb();
  await U.ensureSimUnreadTable(db);
  const batch = [{ name: 'Card A', oracle_id: 'a1', reason: 'condition: if foo', count: 4, games: 2 }, { name: 'Card B', oracle_id: 'b1', reason: 'filter: bar', count: 1, games: 1 }];
  await U.upsertUnread(db, batch, { source: 'batch', engineVersion: 'v1', now: 1 });
  await U.upsertUnread(db, batch, { source: 'batch', engineVersion: 'v1', now: 2 });
  const a = [...db.rows.values()].find(r => r.card_name === 'Card A');
  check('upserting the same rows twice keeps one row per gap', db.rows.size === 2);
  check('…and adds the counters', a.times_seen === 8 && a.games_seen === 4 && a.first_seen === 1 && a.last_seen === 2, a);
  check('the text after the reason class is stored as the detail', a.reason === 'condition' && a.detail === 'if foo');
  await U.upsertUnread(db, [{ name: 'Card A', oracle_id: 'a1', reason: 'Condition: If foo.', count: 1 }], { source: 'playtest', engineVersion: 'v2', now: 3 });
  check('a playtest sighting of the same gap lands on the same row', db.rows.size === 2 && a.sources.has('playtest') && a.sources.has('batch') && a.last_engine === 'v2');
  let threw = false; try { await U.upsertUnread(db, batch, { source: 'other' }); } catch (_) { threw = true; }
  check('an unknown source is refused', threw);
  const open = await U.listOpen(db, { limit: 10 });
  check('open rows list most-seen first', open.length === 2 && open[0].card_name === 'Card A', open.map(r => r.card_name));
  // Fixed: B was exercised in 6 games without its gap; A recurred; C never drawn.
  db.rows.set('c', { unread_key: 'c', card_name: 'Card C', reason: 'x', times_seen: 1, games_seen: 1, status: 'open', sources: new Set(['batch']) });
  db.rows.set('k', { unread_key: 'k', card_name: '(kernel)', reason: 'trigger cap', times_seen: 1, games_seen: 1, status: 'open', sources: new Set(['batch']) });
  const keys = U.fixedCandidates(await U.listOpen(db, { limit: 100 }), new Set([U.unreadKey(batch[0])]), [{ name: 'Card A', games: 9 }, { name: 'Card B', games: 6 }, { name: '(kernel)', games: 99 }], 5);
  check('fixed: only a card exercised enough whose gap did not recur', keys.length === 1 && db.rows.get(keys[0]).card_name === 'Card B', keys.map(k => db.rows.get(k).card_name));
  check('too few games exercised is not enough', U.fixedCandidates(await U.listOpen(db, { limit: 100 }), new Set(), [{ name: 'Card B', games: 4 }], 5).length === 0);
  await U.setStatus(db, keys, 'fixed', 'test', 4);
  const c = await U.counts(db);
  check('counts by status', c.open === 3 && c.fixed === 1, c);
  await U.upsertUnread(db, [batch[1]], { source: 'batch', engineVersion: 'v3', now: 5 });
  check('a fixed gap seen again is reopened', db.rows.get(keys[0]).status === 'open' && /reopened/.test(db.rows.get(keys[0]).status_note));

  console.log('sim-unread — the engine hands it over at the end of a game');
  const fs = require('fs'), path = require('path');
  const dir = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');
  const fx = fs.readdirSync(dir).filter(f => f.endsWith('.json')).slice(0, 4).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  if (fx.length === 4) {
    const r = sim.simulatePod(fx, { games: 2, seed: 3 });
    const u = r.unread;
    check('simulatePod returns unread rows with card, reason and counts', u && Array.isArray(u.rows) && u.rows.every(x => x.name && x.reason && x.count >= 1 && x.games >= 1), u && u.rows.slice(0, 2));
    check('…and the cards that had the chance to run', Array.isArray(u.exercised) && u.exercised.length > 10 && u.exercised.some(e => e.oracle_id));
  }

  console.log(`\nsim-unread: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
