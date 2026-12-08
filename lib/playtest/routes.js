'use strict';
// Playtest vs AI: the archive's endpoints (docs/30-playtest-vs-ai.md).
//
//   GET  /api/playtest/status         { enabled }  (the deck menu shows "Playtest vs AI" only when on)
//   POST /api/playtest/start {deckId, opponents?: 1–3 (3), bracket?: 1–4 | null (any)}
//                                     signed-in owner of the deck → { url, opponents: [{ commander, short, yours, bracket }], note? }
//                                     422 { reason: 'cards', problems: [{ card, reasons }] } when the engine cannot play every card
//   POST /api/playtest/check {deckId, force?}  the deck check alone (lib/playtest/deck-check.js) → { ok, problems, cached, ms }
//   GET  /api/playtest/pool?deckId=   how many judged opponents may sit at the table → { total, house, own }
//
// The feature is on only when both TABLETOP_URL and PLAYTEST_SECRET are set; otherwise every route
// here answers 404 and the menu entry stays hidden.

const crypto = require('crypto');
const express = require('express');
const { snapshotDeck } = require('../sim-snapshot');
const { loadDeck, humanProblem, chooseOpponents, sparringPool, opponentPoolCount } = require('./decks');
const DC = require('./deck-check');
const { upsertUnread } = require('../sim-unread');
const { shortName } = require('./tabletop-adapter');

function playtestConfig(env) {
  const url = String(env.TABLETOP_URL || '').trim().replace(/\/+$/, '');
  const secret = String(env.PLAYTEST_SECRET || '').trim();
  return { enabled: !!url && secret.length >= 16, url, secret };
}

/**
 * @param {object} o
 *   db()            mysql2 pool
 *   requireAuth     the app's middleware (sets req.accountId)
 *   baseUrl(req)    the archive's public base URL (share links)
 *   manager         SessionManager
 *   env             process.env (read on every request, so it can be switched off without a restart of this module)
 *   limits?         { start: { max, windowMs }, check: { max, windowMs } } per account (defaults: 6 tables and 20 fresh
 *                   deck checks a minute). Only the expensive work counts: a table made, a check that really runs. The
 *                   reads (GET status, GET pool), refusals (a bad request, a blocked deck) and a cached verdict cost nothing.
 *   isCached?(db, accountId, deck) → is the check of this deck version already stored? (injectable for tests)
 *   gameChangers?() → names (lower case) of the Commander Game Changers, for the opponents' brackets; without it, or
 *                   when it fails, a bracket asked for is not applied (opponents are then any bracket)
 *   snapshot?, choose?, load?, check?(db, { accountId, deck, snap, force }), poolCount?   injectable for tests
 */
function playtestRouter(o) {
  const r = express.Router();
  const env = o.env || process.env;
  const load = o.load || loadDeck;
  const snapshot = o.snapshot || snapshotDeck;
  const choose = o.choose || chooseOpponents;
  const poolCount = o.poolCount || opponentPoolCount;
  // the deck check, cached per deck version; its blocking cards go to the not-read worklist (source "playtest")
  const unread = db => rows => upsertUnread(db, rows, { source: 'playtest', engineVersion: DC.engineRev() });
  const check = o.check || ((db, a) => DC.checkDeck(db, Object.assign({ sparring: () => sparringPool(db), unread: unread(db) }, a)));
  const blocked = (res, chk) => res.status(422).json({ error: DC.problemsText(chk.problems), reason: 'cards', problems: chk.problems });
  const off = (req, res, next) => (playtestConfig(env).enabled ? next() : res.status(404).json({ error: 'Not found' }));

  r.get('/status', (req, res) => res.json({ enabled: playtestConfig(env).enabled }));

  r.get('/pool', off, o.requireAuth, async (req, res) => {
    try {
      const n = await poolCount(o.db(), req.accountId, String(req.query.deckId || '').slice(0, 64));
      res.set('Cache-Control', 'no-store');
      res.json(n);
    } catch (e) { res.status(502).json({ error: 'Could not count the opponents right now.' }); }
  });

  const mw = [off, o.requireAuth];
  // Per-account budgets (in memory): a table made, and a deck check that really runs, each count once.
  const lim = Object.assign({ start: { max: 6, windowMs: 60000 }, check: { max: 20, windowMs: 60000 } }, o.limits || {});
  const spent = { start: new Map(), check: new Map() };
  const left = (kind, acct) => { const w = lim[kind], now = Date.now(); const xs = (spent[kind].get(acct) || []).filter(t => now - t < w.windowMs); spent[kind].set(acct, xs); return w.max - xs.length; };
  const charge = (kind, acct) => { left(kind, acct); spent[kind].get(acct).push(Date.now()); };
  const tooMany = (res, kind) => { res.set('Retry-After', '60'); return res.status(429).json({ reason: 'rate', error: kind === 'start'
    ? 'You have started several tables in the last minute. Wait a minute, then start again.'
    : 'Your decks have been checked many times in the last minute. Wait a minute, then check again.' }); };
  const isCached = o.isCached || (async (db, acct, deck) => !!(await DC.cachedCheck(db, acct, deck.id, DC.listHash(deck)).catch(() => null)));
  /** The deck check under the check budget: a stored verdict is free; a fresh one needs budget. Returns the check, or null (429 sent). */
  const budgetedCheck = async (req, res, db, deck, snap, force) => {
    const acct = req.accountId;
    const cached = !force && await isCached(db, acct, deck);
    if (!cached && left('check', acct) <= 0) { tooMany(res, 'check'); return null; }
    const chk = await check(db, { accountId: acct, deck, snap, force });
    if (!chk.cached) charge('check', acct);
    return chk;
  };
  // the deck check alone (the deck menu's "Check deck for Playtest vs AI")
  r.post('/check', ...mw, async (req, res) => {
    const deckId = String((req.body && req.body.deckId) || '').trim();
    if (!deckId || deckId.length > 64) return res.status(400).json({ error: 'Choose a deck to check' });
    try {
      const db = o.db();
      const deck = await load(db, req.accountId, deckId);
      if (!deck) return res.status(404).json({ error: 'Deck not found' });
      const snap = await snapshot(db, { name: deck.name, commander: deck.commander, cards: deck.cards });
      const problem = humanProblem(deck, snap);
      if (problem) return res.json({ ok: false, error: problem, problems: [], cached: false });
      const chk = await budgetedCheck(req, res, db, deck, snap, !!(req.body && req.body.force));
      if (!chk) return;
      res.set('Cache-Control', 'no-store');
      res.json({ ok: chk.ok, problems: chk.problems, cached: !!chk.cached, ms: chk.ms });
    } catch (e) {
      console.error('[playtest] deck check failed:', (e && e.message) || e);
      res.status(502).json({ error: 'Could not check the deck right now. Try again in a moment.' });
    }
  });

  r.post('/start', ...mw, async (req, res) => {
    const cfg = playtestConfig(env);
    const deckId = String((req.body && req.body.deckId) || '').trim();
    if (!deckId || deckId.length > 64) return res.status(400).json({ error: 'Choose a deck to playtest' });
    const body = req.body || {};
    const count = body.opponents == null ? 3 : Number(body.opponents);
    if (!Number.isInteger(count) || count < 1 || count > 3) return res.status(400).json({ error: 'Choose one, two or three opponents' });
    const bracket = body.bracket == null || body.bracket === '' ? null : Number(body.bracket);
    if (bracket !== null && (!Number.isInteger(bracket) || bracket < 1 || bracket > 4)) return res.status(400).json({ error: 'Choose a bracket from 1 to 4, or any' });
    try {
      const db = o.db();
      const deck = await load(db, req.accountId, deckId);
      if (!deck) return res.status(404).json({ error: 'Deck not found' });
      if (!/commander|edh/.test(deck.format) && deck.format) return res.status(422).json({ error: 'Playtest vs AI plays Commander: this deck is not a Commander deck.' });
      const human = await snapshot(db, { name: deck.name, commander: deck.commander, cards: deck.cards });
      const problem = humanProblem(deck, human);
      if (problem) return res.status(422).json({ error: problem, reason: 'deck' });
      // every card must be one the engine can play (cached per deck version; a few seconds when it runs)
      const chk = await budgetedCheck(req, res, db, deck, human, false);
      if (!chk) return;
      if (!chk.ok) return blocked(res, chk);
      if (left('start', req.accountId) <= 0) return tooMany(res, 'start');
      if (!o.manager.hasRoom(req.accountId)) return res.status(503).json({ error: 'Every AI playtest table is in use right now. Try again in a few minutes.' });
      // The person's deck reaches the table through its share link (the tabletop fetches /api/decks/link/<token>/decklist).
      let token = deck.shareToken;
      if (!token) {
        if (deck.linkOff) return res.status(409).json({ error: 'This deck\'s share link is turned off, and the table loads your deck through it. Turn the link on in Share, then try again.', reason: 'link' });
        token = crypto.randomBytes(16).toString('base64url');
        const [u] = await db.query('UPDATE decks SET share_token = ? WHERE account_id = ? AND id = ? AND share_token IS NULL AND share_link_off = 0', [token, req.accountId, deck.id]);
        if (!u.affectedRows) {
          const again = await load(db, req.accountId, deckId);
          token = again && again.shareToken;
          if (!token) return res.status(409).json({ error: 'Could not make a share link for this deck.', reason: 'link' });
        }
      }
      const seed = crypto.randomInt(1, 2 ** 31 - 1);
      let gameChangers = null;
      if (bracket !== null && o.gameChangers) {
        try { gameChangers = new Set((await o.gameChangers()).map(n => String(n).toLowerCase())); }
        catch (e) { console.warn('[playtest] Game Changer list unavailable; opponents of any bracket:', (e && e.message) || e); }
      }
      const opponents = await choose(db, req.accountId, deck.id, human, seed, { count, bracket, gameChangers, sparring: () => sparringPool(db), unread: unread(db) });
      // only judged decks the engine can play sit at the table: fewer of them, fewer AI seats; none, no table
      if (!opponents.length) return res.status(503).json({ error: 'No opponent decks have been checked and approved for Playtest vs AI yet, so a table cannot be set up. Try again later.', reason: 'pool' });
      const note = opponents.length < count ? `Only ${opponents.length === 1 ? 'one approved opponent deck is' : opponents.length + ' approved opponent decks are'} available, so your table has ${opponents.length === 1 ? 'one AI player' : opponents.length + ' AI players'}.` : null;
      let name = null;
      // the name the person sits under at the table (and in every line about them): their display name, else their
      // username, else the part of their email before the @ (as the app names accounts elsewhere); never "Player"
      try {
        const [[a]] = await db.query('SELECT display_name, username, email FROM accounts WHERE id = ?', [req.accountId]);
        const local = a && a.email ? String(a.email).split('@')[0] : '';
        name = (a && (a.display_name || a.username || local)) || null;
      } catch { /* nameless is fine */ }
      charge('start', req.accountId);
      const { url } = await o.manager.start({
        id: crypto.randomBytes(6).toString('hex'), accountId: req.accountId, tabletopUrl: cfg.url, secret: cfg.secret,
        human, humanName: name ? String(name).slice(0, 32) : null, deckLink: `${o.baseUrl(req)}/d/${token}`, opponents, seed,
      });
      res.set('Cache-Control', 'no-store');
      res.json({ url, opponents: opponents.map(s => ({ commander: s.commander, short: shortName(s.commander), yours: s.origin === 'own', bracket: s.bracket || null })), ...(note ? { note } : {}) });
    } catch (e) {
      if (e && e.code === 'busy') return res.status(503).json({ error: 'Every AI playtest table is in use right now. Try again in a few minutes.' });
      console.error('[playtest] start failed:', (e && e.message) || e);
      res.status(502).json({ error: 'Could not set up the table right now. Try again in a moment.' });
    }
  });
  return r;
}

module.exports = { playtestRouter, playtestConfig };
