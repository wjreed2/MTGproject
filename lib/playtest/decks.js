'use strict';
// The decks of a playtest: the person's own deck, and three opponents the engine can play.
//
// A deck becomes a sim snapshot (lib/sim-snapshot.js: card rows + CardIRs from the DB). The engine
// can only play cards it has semantics for, so a deck is checked before a game:
//   • the person's deck: they play it themselves, but the AI players read it (blockers, threats,
//     removal targets), so at least HUMAN_MIN of its non-land cards need semantics and at most
//     HUMAN_UNKNOWN_MAX cards may be unknown to the catalogue altogether;
//   • an opponent deck: the AI plays every card, so OPPONENT_MIN of its non-land cards.
// Opponents are drawn at random from one pool: the same user's other Commander decks that pass and
// the house pool (the public EDHREC-average lists in engine2/fixtures/decks, snapshotted from the
// DB; the committed sim fixtures when the DB has none). A user's decks are only ever loaded for that
// user's session.

const fs = require('fs');
const path = require('path');
const { snapshotDeck } = require('../sim-snapshot');
const { pickOpponents, bracketOf } = require('../../engine2/live/opponents');

const HUMAN_MIN = 0.8;
const HUMAN_UNKNOWN_MAX = 5;
const OPPONENT_MIN = 0.97;
const OWN_DECKS_MAX = 12;
const HOUSE_DIR = path.join(__dirname, '..', '..', 'engine2', 'fixtures', 'decks');
const FIXTURE_DIR = path.join(__dirname, '..', '..', 'engine2', 'sim', 'fixtures');

const parse = v => (typeof v === 'string' ? JSON.parse(v) : v);

/** One deck of an account as a plain list: { id, name, format, commander, cards: [{ name, qty }], shareToken, linkOff }, or null. */
async function loadDeck(db, accountId, deckId) {
  const [rows] = await db.query('SELECT id, name, format, data, share_token, share_link_off FROM decks WHERE account_id = ? AND id = ? LIMIT 1', [accountId, String(deckId)]);
  if (!rows.length) return null;
  return deckFromRow(db, accountId, rows[0]);
}
async function deckFromRow(db, accountId, row) {
  const data = parse(row.data) || {};
  const [cardRows] = await db.query('SELECT card_data FROM deck_cards WHERE account_id = ? AND deck_id = ? ORDER BY sort_order ASC', [accountId, row.id]);
  const raw = cardRows.length ? cardRows.map(r => parse(r.card_data)) : (data.cards || []);
  const byName = new Map();
  let commander = null;
  for (const c of raw) {
    const name = String((c && c.name) || '').trim();
    if (!name) continue;
    if (c.isCommander && !commander) commander = name;
    byName.set(name, (byName.get(name) || 0) + Math.max(1, Math.floor(Number(c.qty) || 1)));
  }
  if (!commander && data.commander) { const want = String(data.commander).trim().toLowerCase(); commander = [...byName.keys()].find(n => n.toLowerCase() === want) || null; }
  return { id: row.id, name: data.name || row.name || 'Untitled', format: String(data.format || row.format || '').toLowerCase(), commander,
    cards: [...byName].map(([name, qty]) => ({ name, qty })), shareToken: row.share_token || null, linkOff: !!Number(row.share_link_off) };
}

/** How much of a snapshot the engine can play. */
function coverage(snap) {
  let nonland = 0, withIr = 0, unknown = 0;
  const missing = [];
  for (const c of snap.cards || []) {
    const q = c.qty || 1;
    if (!c.row) { unknown += q; missing.push(c.name); continue; }
    if (/\bLand\b/.test(c.row.type_line || '')) continue;
    nonland += q;
    if (c.ir) withIr += q; else missing.push(c.name);
  }
  const total = (snap.cards || []).reduce((s, c) => s + (c.qty || 1), 0);
  return { total, nonland, withIr, unknown, ratio: nonland ? withIr / nonland : 0, missing };
}

/** Why a deck cannot be the person's deck in a playtest yet (plain words), or null when it can. */
function humanProblem(deck, snap) {
  if (!deck.commander) return 'This deck has no commander set. Playtest vs AI plays Commander: choose a commander for the deck first.';
  const cv = coverage(snap);
  if (cv.total < 60) return `This deck has ${cv.total} cards. Playtest vs AI needs a full Commander deck.`;
  const cmd = snap.cards.find(c => c.commander);
  if (!cmd || !cmd.row) return `The AI players do not know your commander (${deck.commander}) yet, so this deck cannot be playtested.`;
  if (cv.unknown > HUMAN_UNKNOWN_MAX || cv.ratio < HUMAN_MIN) {
    const ex = cv.missing.slice(0, 3).join(', ');
    return `This deck cannot be playtested yet: the AI players can read only ${cv.withIr} of its ${cv.nonland} spells (they need ${Math.round(HUMAN_MIN * 100)}%).${ex ? ' Not yet readable: ' + ex + (cv.missing.length > 3 ? ' and ' + (cv.missing.length - 3) + ' more.' : '.') : ''}`;
  }
  return null;
}
function opponentOk(snap) {
  const cv = coverage(snap);
  const cmd = (snap.cards || []).find(c => c.commander);
  return !!(cmd && cmd.row && cmd.ir) && cv.total >= 95 && cv.unknown === 0 && cv.ratio >= OPPONENT_MIN;
}

let housePool = null;
/**
 * The house opponents: public average lists snapshotted from the DB (cached), else the committed fixtures. The lists
 * weakened on purpose (weak-*.json) come with `weak: true`: they are opponents only at a bracket 1 or 2 table.
 */
async function housePoolSnapshots(db) {
  if (housePool) return housePool;
  const out = [];
  try {
    for (const f of fs.readdirSync(HOUSE_DIR).filter(f => f.endsWith('.json'))) {
      const deck = JSON.parse(fs.readFileSync(path.join(HOUSE_DIR, f), 'utf8'));
      const snap = await snapshotDeck(db, deck);
      if (opponentOk(snap)) out.push(Object.assign(snap, { origin: 'house' }, f.startsWith('weak-') ? { weak: true } : {}));
    }
  } catch (e) { /* no DB, or no semantics: fall through to the fixtures */ }
  if (out.length < 3) {
    for (const f of fs.readdirSync(FIXTURE_DIR).filter(f => f.endsWith('.json'))) {
      const snap = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, f), 'utf8'));
      if (!out.some(s => s.commander === snap.commander)) out.push(Object.assign(snap, { origin: 'fixture' }));
    }
  }
  housePool = out;
  return out;
}

/**
 * `count` opponents (1–3) for `human`, at random from the same account's other Commander decks the engine can play
 * and the house pool together. With a `bracket` (1–4), decks of that bracket first, then the nearest (bracketOf, from
 * `gameChangers`: a Set of lower-case names); each pick carries its `bracket` (null when not known). Deterministic
 * for a seed.
 *
 * @param {{ count?: number, bracket?: number|null, gameChangers?: Set<string>|null }} [opts]
 */
async function chooseOpponents(db, accountId, humanDeckId, human, seed, opts) {
  const o = Object.assign({ count: 3, bracket: null, gameChangers: null }, opts);
  const [rows] = await db.query("SELECT id, name, format, data, share_token, share_link_off FROM decks WHERE account_id = ? AND id <> ? ORDER BY updated_at DESC LIMIT 60", [accountId, String(humanDeckId)]);
  const own = [];
  for (const row of rows) {
    if (own.length >= OWN_DECKS_MAX) break;
    const data = parse(row.data) || {};
    if (!/commander|edh/i.test(String(data.format || row.format || ''))) continue;
    const deck = await deckFromRow(db, accountId, row);
    if (!deck.commander || deck.cards.reduce((s, c) => s + c.qty, 0) < 95) continue;
    const snap = await snapshotDeck(db, { name: deck.name, commander: deck.commander, cards: deck.cards });
    if (opponentOk(snap)) own.push(Object.assign(snap, { origin: 'own' }));
  }
  // the weakened house lists only at a casual table (or when the person asked for bracket 1 or 2)
  const house = (await housePoolSnapshots(db)).filter(h => !h.weak || (o.bracket && o.bracket <= 2));
  // (a copy per request: the cached house snapshots are shared, and the bracket depends on today's Game Changer list)
  const pool = [...own, ...house].map(s => Object.assign({}, s, { bracket: bracketOf(s, o.gameChangers) }));
  return pickOpponents(human, pool, { seed, count: o.count, bracket: o.bracket });
}

/** A snapshot as decklist text for the tabletop's deck import. */
function decklistText(snap) {
  const cmd = snap.cards.filter(c => c.commander).map(c => `1 ${c.name}`);
  const rest = snap.cards.filter(c => !c.commander).map(c => `${c.qty || 1} ${c.name}`);
  return ['Commander', ...cmd, '', 'Deck', ...rest].join('\n');
}

module.exports = { loadDeck, coverage, humanProblem, opponentOk, chooseOpponents, housePoolSnapshots, decklistText, HUMAN_MIN, OPPONENT_MIN, _resetHousePool: () => { housePool = null; } };
