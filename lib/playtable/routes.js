'use strict';
// The Archive's own playtest table: its endpoints (docs/31-playtest-table.md).
//
//   GET  /api/playtable/status            { enabled }
//   POST /api/playtable/start { deckId, opponents?: 1–3 (3), bracket?: 1–4 | null }
//                                         signed-in owner of the deck → { id, opponents: [{ commander, bracket }], note? }
//   GET  /api/playtable/:id/events?from=N the game as Server-Sent Events, from event N on (the owner only)
//   POST /api/playtable/:id/act           { reply, value } | { send: settings | concede }
//   POST /api/playtable/:id/leave         the person is done with the table
//
// The decks, the structural checks and the opponents are Playtest vs AI's own (lib/playtest/decks.js): the same
// judged pool sits here. No tabletop is involved, so none of this needs TABLETOP_URL or PLAYTEST_SECRET.
// PLAYTABLE=off switches the feature off (every route then answers 404).

const crypto = require('crypto');
const express = require('express');
const { snapshotDeck } = require('../sim-snapshot');
const { loadDeck, humanProblem, chooseOpponents, sparringPool } = require('../playtest/decks');
const { cardInfoMap } = require('./session');

const enabled = env => String(env.PLAYTABLE || '').trim().toLowerCase() !== 'off';

/** The catalogue's picture of each card of these snapshots: oracle id → { scryfall_id, image_normal, faces_json }. */
async function artFor(db, snaps) {
  const ids = [...new Set(snaps.flatMap(s => (s.cards || []).map(c => c.row && c.row.oracle_id).filter(Boolean)))];
  const out = new Map();
  for (let i = 0; i < ids.length; i += 400) {
    const [rows] = await db.query('SELECT oracle_id, scryfall_id, image_normal, faces_json FROM scryfall_oracle_cards WHERE oracle_id IN (?)', [ids.slice(i, i + 400)]);
    for (const r of rows) {
      let faces = r.faces_json;
      if (typeof faces === 'string') { try { faces = JSON.parse(faces); } catch { faces = null; } }
      out.set(r.oracle_id, { scryfall_id: r.scryfall_id, image_normal: r.image_normal, faces_json: faces });
    }
  }
  return out;
}

/**
 * @param {object} o
 *   db()            mysql2 pool
 *   requireAuth     the app's middleware (sets req.accountId)
 *   manager         TableSessions
 *   env?            process.env
 *   gameChangers?() names (lower case) of the Game Changers, for the opponents' brackets
 *   load?, snapshot?, choose?, art?   injectable for tests
 */
function playtableRouter(o) {
  const r = express.Router();
  const env = o.env || process.env;
  const load = o.load || loadDeck;
  const snapshot = o.snapshot || snapshotDeck;
  const choose = o.choose || chooseOpponents;
  const art = o.art || artFor;
  const off = (req, res, next) => (enabled(env) ? next() : res.status(404).json({ error: 'Not found' }));
  const mw = [off, o.requireAuth];
  // six tables a minute per account, in memory
  const spent = new Map();
  const left = acct => { const now = Date.now(); const xs = (spent.get(acct) || []).filter(t => now - t < 60000); spent.set(acct, xs); return 6 - xs.length; };

  r.get('/status', (req, res) => res.json({ enabled: enabled(env) }));

  r.post('/start', ...mw, async (req, res) => {
    const body = req.body || {};
    const deckId = String(body.deckId || '').trim();
    if (!deckId || deckId.length > 64) return res.status(400).json({ error: 'Choose a deck to playtest' });
    const count = body.opponents == null ? 3 : Number(body.opponents);
    if (!Number.isInteger(count) || count < 1 || count > 3) return res.status(400).json({ error: 'Choose one, two or three opponents' });
    const bracket = body.bracket == null || body.bracket === '' ? null : Number(body.bracket);
    if (bracket !== null && (!Number.isInteger(bracket) || bracket < 1 || bracket > 4)) return res.status(400).json({ error: 'Choose a bracket from 1 to 4, or any' });
    try {
      const db = o.db();
      const deck = await load(db, req.accountId, deckId);
      if (!deck) return res.status(404).json({ error: 'Deck not found' });
      if (!/commander|edh/.test(deck.format) && deck.format) return res.status(422).json({ error: 'The playtest table plays Commander: this deck is not a Commander deck.' });
      const human = await snapshot(db, { name: deck.name, commander: deck.commander, commander2: deck.commander2, cards: deck.cards });
      const problem = humanProblem(deck, human);
      if (problem) return res.status(422).json({ error: problem.replace(/Playtest vs AI/g, 'The playtest table'), reason: 'deck' });
      if (left(req.accountId) <= 0) { res.set('Retry-After', '60'); return res.status(429).json({ reason: 'rate', error: 'You have started several tables in the last minute. Wait a minute, then start again.' }); }
      if (!o.manager.hasRoom(req.accountId)) return res.status(503).json({ error: 'Every playtest table is in use right now. Try again in a few minutes.' });
      const seed = crypto.randomInt(1, 2 ** 31 - 1);
      let gameChangers = null;
      if (bracket !== null && o.gameChangers) {
        try { gameChangers = new Set((await o.gameChangers()).map(n => String(n).toLowerCase())); } catch (e) { /* opponents of any bracket */ }
      }
      const opponents = await choose(db, req.accountId, deck.id, human, seed, { count, bracket, gameChangers, sparring: () => sparringPool(db) });
      if (!opponents.length) return res.status(503).json({ error: 'No opponent decks have been checked and approved yet, so a table cannot be set up. Try again later.', reason: 'pool' });
      const note = opponents.length < count ? `Only ${opponents.length === 1 ? 'one approved opponent deck is' : opponents.length + ' approved opponent decks are'} available, so your table has ${opponents.length === 1 ? 'one AI player' : opponents.length + ' AI players'}.` : null;
      let pictures = null;
      try { pictures = await art(db, [human, ...opponents]); } catch (e) { pictures = null; }      // the page then asks Scryfall by name
      spent.get(req.accountId).push(Date.now());
      const s = o.manager.start({
        id: crypto.randomBytes(9).toString('base64url'), accountId: req.accountId, human, opponents, seed, deckName: deck.name,
        info: cardInfoMap([human, ...opponents], pictures, deck.printings),
      });
      res.set('Cache-Control', 'no-store');
      res.json({ id: s.id, opponents: opponents.map(x => ({ commander: x.commander, bracket: x.bracket || null })), ...(note ? { note } : {}) });
    } catch (e) {
      if (e && e.code === 'busy') return res.status(503).json({ error: 'Every playtest table is in use right now. Try again in a few minutes.' });
      console.error('[playtable] start failed:', (e && e.message) || e);
      res.status(502).json({ error: 'Could not set up the table right now. Try again in a moment.' });
    }
  });

  /** The caller's own table, or null (404 sent): a table is never shown to anyone else. */
  const mine = (req, res) => {
    const s = o.manager.get(req.params.id);
    if (!s || s.accountId !== req.accountId) { res.status(404).json({ error: 'This table is gone. Start a new one from the deck.' }); return null; }
    return s;
  };

  r.get('/:id/events', ...mw, (req, res) => {
    const s = mine(req, res);
    if (!s) return;
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    if (res.flushHeaders) res.flushHeaders();
    const write = ev => { res.write(`data: ${JSON.stringify(ev)}\n\n`); if (ev.t === 'closed') res.end(); };
    const stop = s.subscribe(parseInt(req.query.from, 10) || 0, write);
    const beat = setInterval(() => { try { res.write(': keep\n\n'); } catch { /* closed */ } }, 20000);
    if (beat.unref) beat.unref();
    req.on('close', () => { clearInterval(beat); stop(); });
  });

  r.post('/:id/act', ...mw, (req, res) => {
    const s = mine(req, res);
    if (!s) return;
    const out = s.act(req.body || {});
    res.status(out.error ? 409 : 200).json(out);
  });

  r.post('/:id/leave', ...mw, (req, res) => {
    const s = mine(req, res);
    if (!s) return;
    s.end('the person left the table');
    res.json({ ok: true });
  });
  return r;
}

module.exports = { playtableRouter, artFor, enabled };
