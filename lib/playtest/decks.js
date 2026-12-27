'use strict';
// The decks of a playtest: the person's own deck, and the opponents the engine can play.
//
// A deck becomes a sim snapshot (lib/sim-snapshot.js: card rows + CardIRs from the DB). No deck is put through the
// deck check (lib/playtest/deck-check.js) before a game any more (Will, 23 Dec: the cards are verified by the card
// lock, so any deck may play): that check is only the deck menu's "Check deck", on request.
//   • the person's deck: the structural checks here (commander, a full Commander deck);
//   • an opponent: readable (a commander the engine reads, a full deck; a house deck also by the static pass, which
//     plays no games) AND judged: a house deck only with an entry with a `judged` date in
//     engine2/fixtures/judged-decks.json; a user's own deck only with a playtest_deck_checks row whose judged_at is set
//     and whose list_hash is the deck's current list hash (editing a deck un-judges it).
// Opponents are drawn at random from one pool: the same user's judged Commander decks and the judged house decks
// (the public EDHREC-average lists in engine2/fixtures/decks, snapshotted from the DB; the committed sim fixtures when
// the DB has none, under the same manifest). A user's decks are only ever loaded for that user's session. Never is a
// seat filled with an un-judged deck: with fewer eligible opponents the table has fewer AI seats.

const fs = require('fs');
const path = require('path');
const { snapshotDeck, cardName } = require('../sim-snapshot');
const { pickOpponents, bracketOf } = require('../../engine2/live/opponents');
const DC = require('./deck-check');

const OWN_DECKS_MAX = 12;
let HOUSE_DIR = path.join(__dirname, '..', '..', 'engine2', 'fixtures', 'decks');
let FIXTURE_DIR = path.join(__dirname, '..', '..', 'engine2', 'sim', 'fixtures');
let MANIFEST = path.join(__dirname, '..', '..', 'engine2', 'fixtures', 'judged-decks.json');
/** A full Commander deck: 100 cards, the commander included. */
const { cardLine } = require('../deck-decklist-text');
const DECK_SIZE = 100;

const parse = v => (typeof v === 'string' ? JSON.parse(v) : v);

/** One deck of an account as a plain list: { id, name, format, commander, commander2, cards: [{ name, qty }], shareToken, linkOff }, or null. */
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
  const printings = {};               // card name → the printings the deck holds of it: [{ qty, set, number, scryfallId }]
  let commander = null, commander2 = null;   // partners, a Background, Friends forever: two cards flagged commander (903.3c)
  for (const c of raw) {
    const name = String((c && c.name) || '').trim();
    if (!name) continue;
    (printings[name] = printings[name] || []).push({ qty: Math.max(1, Math.floor(Number(c.qty) || 1)), set: c.set, number: c.number, scryfallId: c.scryfallId });
    if (c.isCommander && !commander) commander = name;
    else if (c.isCommander && !commander2 && name !== commander) commander2 = name;
    byName.set(name, (byName.get(name) || 0) + Math.max(1, Math.floor(Number(c.qty) || 1)));
  }
  if (!commander && data.commander) { const want = String(data.commander).trim().toLowerCase(); commander = [...byName.keys()].find(n => n.toLowerCase() === want) || null; }
  return { id: row.id, name: data.name || row.name || 'Untitled', format: String(data.format || row.format || '').toLowerCase(), commander, commander2,
    cards: [...byName].map(([name, qty]) => ({ name, qty })), printings, shareToken: row.share_token || null, linkOff: !!Number(row.share_link_off) };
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

/** Why a deck cannot be the person's deck in a playtest (plain words), or null: the structural checks only; the cards are deck-check.js's. */
function humanProblem(deck, snap) {
  if (!deck.commander) return 'This deck has no commander set. Playtest vs AI plays Commander: choose a commander for the deck first.';
  const cv = coverage(snap);
  if (cv.total < DECK_SIZE) return `This deck has ${cv.total} cards. Playtest vs AI needs a full Commander deck (${DECK_SIZE} cards with the commander).`;
  for (const name of [deck.commander, deck.commander2].filter(Boolean)) {
    const cmd = snap.cards.find(c => c.commander && c.name === cardName(name));
    if (!cmd || !cmd.row) return `The rules engine does not know your commander (${name}) yet, so this deck cannot be playtested.`;
  }
  return null;
}
/** An opponent's structure: a readable commander, a full deck. */
function opponentOk(snap) {
  const cv = coverage(snap);
  const cmd = (snap.cards || []).find(c => c.commander);
  return !!(cmd && cmd.row && cmd.ir) && cv.total >= 95 && cv.unknown === 0;
}
/** The engine reads every card of a snapshot by the static part of the deck check alone (deterministic, no games):
 *  what a house deck needs to be a seat or a sparring deck. */
function processable(snap) { return DC.problemsOf(snap, [DC.staticRecords(snap)]).problems.length === 0; }

/** The judged-decks manifest: { "<fixture basename>": { swept, judged, round } }; {} when absent or unreadable. */
function judgedManifest() {
  try {
    const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    return (m && m.decks && typeof m.decks === 'object') ? m.decks : {};
  } catch (_) { return {}; }
}
const isJudged = (manifest, base) => !!(manifest[base] && manifest[base].judged);

let housePool = null, houseAll = null;
/**
 * The house opponents that may sit at a table: judged (the manifest) and read by the static pass (no games are
 * played to seat one, so a cold start costs only the reading), as snapshots from the DB (cached), else the committed sim fixtures under the same manifest. The lists weakened on purpose (weak-*.json) come
 * with `weak: true`: they are opponents only at a bracket 1 or 2 table. `all: true` gives every house deck the engine
 * reads, judged or not (sparring for the deck check's sweep only, never a seat).
 */
const inflight = new Map();
async function housePoolSnapshots(db, opts) {
  const all = !!(opts && opts.all);
  if (!all && housePool) return housePool;
  if (all && houseAll) return houseAll;
  // one build at a time
  const k = all ? 'all' : 'judged';
  if (!inflight.has(k)) inflight.set(k, buildHousePool(db, all).finally(() => inflight.delete(k)));
  return inflight.get(k);
}
async function buildHousePool(db, all) {
  const manifest = judgedManifest();
  let out = [], fromDb = false;
  try {
    // every house deck the static pass reads: the sparring set; a seat is one of them that is judged
    const readable = houseAll || [];
    if (!houseAll) {
      for (const f of fs.readdirSync(HOUSE_DIR).filter(f => f.endsWith('.json'))) {
        const base = f.replace(/\.json$/, '');
        const deck = JSON.parse(fs.readFileSync(path.join(HOUSE_DIR, f), 'utf8'));
        const snap = await snapshotDeck(db, deck);
        if (opponentOk(snap) && processable(snap)) readable.push(Object.assign(snap, { origin: 'house', slug: base }, f.startsWith('weak-') ? { weak: true } : {}));
      }
    }
    out = all ? readable : readable.filter(snap => isJudged(manifest, snap.slug));
    if (readable.length) { houseAll = readable; fromDb = true; }
  } catch (e) { /* no DB, or no semantics: fall through to the fixtures */ }
  // the committed fixtures only when the DB gave no house deck at all
  if (!out.length && !fromDb) {
    for (const f of fs.readdirSync(FIXTURE_DIR).filter(f => f.endsWith('.json'))) {
      const base = f.replace(/\.json$/, '');
      if (!all && !isJudged(manifest, base)) continue;
      const snap = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, f), 'utf8'));
      if (!out.some(s => s.commander === snap.commander)) out.push(Object.assign(snap, { origin: 'fixture', slug: base }));
    }
  }
  if (all) houseAll = out; else housePool = out;
  return out;
}

/**
 * The first `n` snapshots, by name, of housePoolSnapshots(db, { all: true }): the house decks the card pass seats
 * (card-pass.js cardPassRecords sorts its sparring set by name and takes the first SPARRING_SEATS). The same snapshots
 * that list would give, without reading the rest of the house decks: the decks are tried in the order of their names
 * (a deck's name is in its file) and the reading stops at the n-th one the static pass reads. null when that cannot be
 * told this way (fewer than n readable decks, or the database failed): the caller then asks for the whole pool.
 * Nothing is cached: a new set of snapshots every call (scripts/playtest-card-lock.js, one deck per process).
 */
async function housePoolFirst(db, n) {
  try {
    const decks = fs.readdirSync(HOUSE_DIR).filter(f => f.endsWith('.json')).map(f => ({ f, deck: JSON.parse(fs.readFileSync(path.join(HOUSE_DIR, f), 'utf8')) }));
    // the snapshot's name and commander are the list's own (lib/sim-snapshot.js), so the card pass's order is known before any card is read
    const key = d => String(d.name || cardName(d.commander));
    decks.sort((a, b) => key(a.deck).localeCompare(key(b.deck)));   // (a stable sort, as the card pass's: equal names stay in file order)
    const out = [];
    for (const { f, deck } of decks) {
      const snap = await snapshotDeck(db, deck);
      if (opponentOk(snap) && processable(snap)) out.push(Object.assign(snap, { origin: 'house', slug: f.replace(/\.json$/, '') }, f.startsWith('weak-') ? { weak: true } : {}));
      if (out.length >= n) return out;
    }
  } catch (_) { /* the whole pool's own fallbacks decide */ }
  return null;
}

/**
 * The card lock's sparring decks, PINNED (Will, 12 Dec). Taking the first three readable house decks by name
 * (housePoolFirst) let a reader change that made one of them read or unread swap a sparring deck, which changed every
 * deck's card-pass games and showed up as regressions on unrelated cards. So the lock seats this fixed list, the set
 * housePoolFirst gave on 12 Dec. A pinned deck that cannot be read or seated throws: never a silent fallback.
 */
const LOCK_SPARRING = ['edhrec-animpakal-gnomes', 'chulane-blink', 'edgar-vampires'];
async function lockSparring(db, slugs = LOCK_SPARRING) {
  const out = [];
  for (const slug of slugs) {
    const deck = JSON.parse(fs.readFileSync(path.join(HOUSE_DIR, slug + '.json'), 'utf8'));
    const snap = await snapshotDeck(db, deck);
    if (!(opponentOk(snap) && processable(snap))) throw new Error(`pinned sparring deck ${slug} is not readable by the static pass (lib/playtest/decks.js LOCK_SPARRING)`);
    out.push(Object.assign(snap, { origin: 'house', slug }, slug.startsWith('weak-') ? { weak: true } : {}));
  }
  return out;
}

/**
 * The account's own Commander decks that may be opponents: judged for their current list (playtest_deck_checks) and
 * readable (opponentOk). Never the deck the person plays.
 */
async function ownOpponents(db, accountId, humanDeckId) {
  let judged = [];
  try {
    const [rows] = await db.query(`SELECT deck_id, list_hash FROM ${DC.TABLE} WHERE account_id = ? AND judged_at IS NOT NULL AND deck_id <> ?`, [accountId, String(humanDeckId)]);
    judged = rows;
  } catch (_) { return []; }        // no table yet: nobody's decks are judged
  const own = [];
  for (const j of judged.slice(0, OWN_DECKS_MAX)) {
    const deck = await loadDeck(db, accountId, j.deck_id);
    if (!deck || !deck.commander || !/commander|edh|^$/.test(deck.format)) continue;
    if (DC.listHash(deck) !== j.list_hash) continue;                  // edited since it was judged
    const snap = await snapshotDeck(db, { name: deck.name, commander: deck.commander, commander2: deck.commander2, cards: deck.cards });
    if (opponentOk(snap)) own.push(Object.assign(snap, { origin: 'own', printings: deck.printings }));
  }
  return own;
}

/** Decks to fill the deck check's sweep pod with: the judged pool when there is one, else every house deck the engine reads. */
async function sparringPool(db) {
  const judged = await housePoolSnapshots(db);
  return judged.length >= 3 ? judged : housePoolSnapshots(db, { all: true });
}

/** How many opponents may sit at this person's table: judged, house and own. */
async function opponentPoolCount(db, accountId, humanDeckId) {
  const house = await housePoolSnapshots(db);
  let own = 0;
  try {
    const [rows] = await db.query(`SELECT COUNT(*) AS n FROM ${DC.TABLE} WHERE account_id = ? AND judged_at IS NOT NULL AND deck_id <> ?`, [accountId, String(humanDeckId || '')]);
    own = Number(rows[0].n) || 0;
  } catch (_) { own = 0; }
  return { house: house.length, own, total: house.length + own };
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
  const own = await ownOpponents(db, accountId, humanDeckId);
  // the weakened house lists only at a casual table (or when the person asked for bracket 1 or 2)
  const house = (await housePoolSnapshots(db)).filter(h => !h.weak || (o.bracket && o.bracket <= 2));
  // (a copy per request: the cached house snapshots are shared, and the bracket depends on today's Game Changer list)
  const pool = [...own, ...house].map(s => Object.assign({}, s, { bracket: bracketOf(s, o.gameChangers) }));
  return pickOpponents(human, pool, { seed, count: Math.min(o.count, pool.length), bracket: o.bracket });
}

/**
 * A snapshot as decklist text for the tabletop's deck import. A snapshot made from somebody's deck carries the
 * printings that deck holds (`printings`, loadDeck), and its lines name them, so the table shows that deck's own
 * cards; a house deck has none and gets the tabletop's pick.
 */
function decklistText(snap) {
  const held = snap.printings || {};
  const lines = (c, n) => {
    const ps = (held[c.name] || []).map(p => ({ ...p }));
    const out = [];
    let left = n;
    for (const p of ps) {
      if (left <= 0) break;
      const q = Math.min(left, p.qty || 1);
      out.push(cardLine({ ...p, name: c.name, qty: q }, true));
      left -= q;
      p.qty -= q;                                // (the commander's copy is taken from the same printings first)
    }
    if (left > 0) out.push(`${left} ${c.name}`);
    return out;
  };
  const cmd = snap.cards.filter(c => c.commander).flatMap(c => lines(c, 1));
  const rest = snap.cards.filter(c => !c.commander).flatMap(c => lines(c, c.qty || 1));
  return ['Commander', ...cmd, '', 'Deck', ...rest].join('\n');
}

module.exports = { sparringPool, loadDeck, coverage, humanProblem, opponentOk, processable, judgedManifest, chooseOpponents, ownOpponents, opponentPoolCount, housePoolSnapshots, housePoolFirst, lockSparring, LOCK_SPARRING, decklistText, listHash: DC.listHash, DECK_SIZE, _resetHousePool: () => { housePool = null; houseAll = null; inflight.clear(); },
  /** Tests: other places for the house decks, the sim fixtures and the manifest. */
  _setPaths: p => { if (p.houseDir) HOUSE_DIR = p.houseDir; if (p.fixtureDir) FIXTURE_DIR = p.fixtureDir; if (p.manifest) MANIFEST = p.manifest; housePool = null; houseAll = null; } };
