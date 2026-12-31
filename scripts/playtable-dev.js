#!/usr/bin/env node
'use strict';
// The playtest table on its own, with no database and no sign-in: the page, its files and its endpoints, with the
// committed sim fixtures as decks (docs/31-playtest-table.md). For working on the table itself.
//
//   node scripts/playtable-dev.js [--port 3111]
//   → http://localhost:3111/playtable.html?deck=krenko-goblins&name=Krenko
//
// Decks: the snapshots in engine2/sim/fixtures (krenko-goblins, sythis-enchantress, talrand-spellslinger). They hold
// no pictures, so the page asks Scryfall for each card by name. `?seed=N` on the page's URL is not read: the seed is
// random, or PLAYTABLE_SEED for a game that repeats.

const fs = require('fs');
const path = require('path');
const express = require('express');
const { playtableRouter } = require('../lib/playtable/routes');
const { TableSessions } = require('../lib/playtable/session');
const { pickOpponents } = require('../engine2/live/opponents');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(ROOT, 'engine2', 'sim', 'fixtures');
const args = process.argv.slice(2);
const port = +(args[args.indexOf('--port') + 1] || 0) || +process.env.PORT || 3111;

// PLAYTABLE_DECKS=<dir>: a folder of deck snapshots to play with in place of the fixtures (a deck's id is its file name)
const FIXDIR = process.env.PLAYTABLE_DECKS || FIX;
let cache = null;
const fixtures = () => cache || (cache = fs.readdirSync(FIXDIR).filter(f => f.endsWith('.json')).slice(0, +process.env.PLAYTABLE_DECKS_MAX || 60).map(f => { try { return Object.assign(JSON.parse(fs.readFileSync(path.join(FIXDIR, f), 'utf8')), { slug: f.replace(/\.json$/, '') }); } catch (_) { return null; } }).filter(s => s && s.commander && s.cards.reduce((n, c) => n + (c.qty || 1), 0) >= 99));

const app = express();
app.use(express.json({ limit: '1mb' }));
const manager = new TableSessions({ max: 4 });
app.use('/api/playtable', playtableRouter({
  db: () => null,
  requireAuth: (req, res, next) => { req.accountId = 1; next(); },
  manager,
  load: async (db, accountId, deckId) => {
    const snap = fixtures().find(s => s.slug === deckId);
    return snap ? { id: deckId, name: snap.name || snap.commander, format: 'commander', commander: snap.commander, commander2: snap.commander2 || null, cards: snap.cards.map(c => ({ name: c.name, qty: c.qty || 1 })), printings: {}, snap } : null;
  },
  snapshot: async (db, deck) => fixtures().find(s => s.commander === deck.commander && (s.name || s.commander) === deck.name) || fixtures().find(s => s.commander === deck.commander),
  choose: async (db, accountId, deckId, human, seed, o) => {
    const pool = fixtures().filter(s => s.slug !== deckId);
    const picked = pickOpponents(human, pool, { seed: +process.env.PLAYTABLE_SEED || seed, count: Math.min(o.count, pool.length) });
    // three fixtures only: a third opponent is a second copy of one of them (a mirror seat is fine for looking at the table)
    while (picked.length < o.count && pool.length) picked.push(pool[picked.length % pool.length]);
    return picked;
  },
  art: async () => null,
}));
app.get('/playtable.html', (req, res) => res.sendFile(path.join(ROOT, 'playtable.html')));
for (const dir of ['js', 'styles', 'fonts', 'icons']) app.use('/' + dir, express.static(path.join(ROOT, dir)));
app.get('/', (req, res) => res.redirect('/playtable.html?deck=krenko-goblins&name=Krenko%20Goblins'));

app.listen(port, () => console.log(`playtest table (fixtures, no database): http://localhost:${port}/playtable.html?deck=krenko-goblins&name=Krenko%20Goblins`));
