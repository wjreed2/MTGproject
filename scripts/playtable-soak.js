#!/usr/bin/env node
// Many whole games through the playtest table's session (docs/31-playtest-table.md), with a scripted person at the
// table: every event the page would get, from real decks. It says which operations and questions came up, and how
// each game ended; with --out it keeps each game's event log, for replaying into the page in a browser.
// Not part of `npm test` (it wants a pool of deck snapshots and minutes of time).
//
//   node scripts/playtable-soak.js [--pool <dir of deck snapshots>] [--games 20] [--turns 10] [--seed 1] [--out <dir>]
//
// The pool defaults to the three committed sim fixtures. One game at a time: each is a worker thread.
'use strict';

const fs = require('fs');
const path = require('path');
const { TableSession, cardInfoMap } = require('../lib/playtable/session');
const { makeRandomHuman, makeReasonableHuman } = require('../engine2/live/fake-adapter');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const POOL = arg('pool', path.join(__dirname, '..', 'engine2', 'sim', 'fixtures'));
const GAMES = +arg('games', 20), TURNS = +arg('turns', 10), SEED = +arg('seed', 1), OUT = arg('out', null);
const GAME_MS = +arg('ms', 180000);

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const files = fs.readdirSync(POOL).filter(f => f.endsWith('.json')).sort();
const load = f => JSON.parse(fs.readFileSync(path.join(POOL, f), 'utf8'));
const full = s => s && s.commander && Array.isArray(s.cards) && s.cards.reduce((n, c) => n + (c.qty || 1), 0) >= 99;

const seen = { op: {}, ask: {}, next: {} };
const bump = (m, k) => { m[k] = (m[k] || 0) + 1; };
const ends = { over: 0, error: 0, slow: 0 };
const bad = [];

function play(i) {
  const rng = mulberry32(SEED * 1000 + i);
  const pick = () => { for (let k = 0; k < 50; k++) { const f = files[Math.floor(rng() * files.length)]; let s = null; try { s = load(f); } catch (_) { s = null; } if (full(s)) return Object.assign(s, { file: f }); } throw new Error('no full deck in the pool'); };
  const human = pick(), opponents = [pick(), pick(), pick()].slice(0, 1 + Math.floor(rng() * 3));
  const seed = Math.floor(rng() * 1e6), humanSeat = seed % (1 + opponents.length);
  const bot = (i % 2 ? makeReasonableHuman : makeRandomHuman)({ seed, seat: humanSeat });
  return new Promise(resolve => {
    const s = new TableSession({ id: 'soak' + i, accountId: 0, human, opponents, seed, humanSeat, maxTurns: TURNS, deckName: human.name, info: cardInfoMap([human, ...opponents], null, null) });
    const label = `#${i} ${human.file} vs ${opponents.map(o => o.file).join(', ')} (seed ${seed}, ${i % 2 ? 'reasonable' : 'random'})`;
    let done = false;
    const finish = how => {
      if (done) return; done = true;
      clearTimeout(cap);
      ends[how]++;
      if (how !== 'over') bad.push(`${how}: ${label}${s.error ? ' — ' + s.error : ''}`);
      if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, `game-${String(i).padStart(3, '0')}.json`), JSON.stringify({ label, how, events: s.events })); }
      const n = s.events.length;
      s.end('soak');
      console.log(`${how.padEnd(5)} ${String(n).padStart(6)} events  ${label}`);
      resolve();
    };
    const cap = setTimeout(() => finish('slow'), GAME_MS);
    s.subscribe(0, ev => {
      if (ev.t === 'op') { bump(seen.op, ev.op.type); try { bot.emit(ev.op); } catch (e) { bad.push(`bot.emit threw on ${ev.op.type}: ${e.message} — ${label}`); } }
      else if (ev.t === 'ask') { bump(seen.ask, ev.prompt.kind + (ev.prompt.what ? '/' + ev.prompt.what : '')); setImmediate(() => { let a = null; try { a = bot.ask(ev.prompt); } catch (e) { a = null; } s.act({ reply: ev.id, value: a }); }); }
      else if (ev.t === 'next') { bump(seen.next, ev.ctx.kind); setImmediate(() => { let a = null; try { a = bot.next(ev.ctx); } catch (e) { a = null; } s.act({ reply: ev.id, value: a || { type: ev.ctx.kind === 'manual' ? 'done' : 'pass' } }); }); }
      else if (ev.t === 'over') finish('over');
      else if (ev.t === 'error') finish('error');
    });
    s.start();
  });
}

(async () => {
  console.log(`pool: ${POOL} (${files.length} files) · ${GAMES} games · ${TURNS} turns each`);
  for (let i = 0; i < GAMES; i++) await play(i);
  const list = m => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ');
  console.log(`\noperations: ${list(seen.op)}\nquestions:  ${list(seen.ask)}\nturns:      ${list(seen.next)}`);
  console.log(`\n${ends.over} finished, ${ends.error} stopped by an engine error, ${ends.slow} over the time cap`);
  for (const b of bad) console.log('  ' + b);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
