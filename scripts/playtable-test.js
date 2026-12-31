#!/usr/bin/env node
// The Archive's own playtest table (docs/31-playtest-table.md): the session between the engine and the page, and the
// endpoints. No database, no network, no browser: the decks are the committed sim fixtures and the "page" is a
// scripted reader of the event stream that answers every question.
//
//   node scripts/playtable-test.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const { TableSession, TableSessions, cardInfoMap, publicCopy, namesIn } = require('../lib/playtable/session');
const { playtableRouter } = require('../lib/playtable/routes');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failed++; console.log('  ✗ ' + label + (detail !== undefined ? '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : '')); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 60000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(10); } return !!fn(); }

const FIX = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');
const fixture = f => JSON.parse(fs.readFileSync(path.join(FIX, f + '.json'), 'utf8'));
const krenko = fixture('krenko-goblins'), sythis = fixture('sythis-enchantress'), talrand = fixture('talrand-spellslinger');

/** A page that only ever takes the default: every question its default, every "your play?" a pass. */
function reader(session, opts = {}) {
  const seen = [];
  const stop = session.subscribe(opts.from || 0, ev => {
    seen.push(ev);
    if (opts.silent) return;
    if (ev.t === 'ask') setImmediate(() => session.act({ reply: ev.id, value: null }));
    if (ev.t === 'next') setImmediate(() => session.act({ reply: ev.id, value: { type: ev.ctx.kind === 'manual' ? 'done' : 'pass' } }));
  });
  return { seen, stop };
}

(async () => {
  console.log('card details');
  {
    const snap = { commander: 'Delver of Secrets', cards: [
      { name: 'Delver of Secrets', commander: true, row: { oracle_id: 'o1', name: 'Delver of Secrets // Insectile Aberration', type_line: 'Creature — Human Wizard // Creature — Human Insect', oracle_text: '', mana_cost: '{U}', power: '1', toughness: '1', layout: 'transform', faces_json: [{ name: 'Delver of Secrets', power: '1', toughness: '1', oracle_text: 'front' }, { name: 'Insectile Aberration', power: '3', toughness: '2', oracle_text: 'Flying' }] } },
      { name: 'Island', row: { oracle_id: 'o2', name: 'Island', type_line: 'Basic Land — Island', oracle_text: '({T}: Add {U}.)', mana_cost: '' } },
      { name: 'Mystery', row: null },
    ] };
    const art = new Map([['o1', { scryfall_id: '11111111-2222-3333-4444-555555555555', image_normal: null, faces_json: [{ image_uris: { normal: 'https://img/front.jpg' } }, { image_uris: { normal: 'https://img/back.jpg' } }] }], ['o2', { scryfall_id: 'aaaaaaaa-2222-3333-4444-555555555555', image_normal: 'https://img/island.jpg', faces_json: null }]]);
    const m = cardInfoMap([snap], art, { Island: [{ qty: 1, scryfallId: 'bbbbbbbb-2222-3333-4444-555555555555' }] });
    check('a card is known by its deck name and by its catalogue name', m.get('Delver of Secrets') && m.get('Delver of Secrets // Insectile Aberration'));
    check('a two-sided card has its front and its back', m.get('Delver of Secrets').img === 'https://img/front.jpg' && m.get('Delver of Secrets').back === 'https://img/back.jpg', m.get('Delver of Secrets'));
    check('the back face is known by its own name, with its own picture and size', m.get('Insectile Aberration').img === 'https://img/back.jpg' && m.get('Insectile Aberration').pt === '3/2', m.get('Insectile Aberration'));
    check('the printing the deck holds wins over the catalogue\'s', /bbbbbbbb/.test(m.get('Island').img), m.get('Island').img);
    check('a card the catalogue does not know still has an entry', m.get('Mystery') && m.get('Mystery').type === '');
    const noArt = cardInfoMap([snap], null, null);
    check('without pictures the type line and text are still there', noArt.get('Island').type === 'Basic Land — Island' && noArt.get('Island').img === null);
    check('publicCopy drops a face-down card\'s real name at any depth', JSON.stringify(publicCopy({ a: [{ card: { key: 'k', name: 'face-down creature', real: 'Hooded Hydra' } }] })).indexOf('Hooded') < 0);
    check('namesIn finds card names and the card a token came from', (() => { const s = namesIn({ card: { key: 'k', name: 'Forest' }, cards: [{ key: 't', name: 'Bird', typeLine: 'Token Creature — Bird', from: 'Swan Song' }] }); return s.has('Forest') && s.has('Bird') && s.has('Swan Song'); })());
  }

  console.log('a whole game through the session');
  let firstRun = null;
  {
    const logs = [], stored = [];
    const s = new TableSession({ id: 'g1', accountId: 7, human: krenko, opponents: [sythis, talrand], seed: 11, humanSeat: 1, maxTurns: 5, deckName: 'Goblins',
      info: cardInfoMap([krenko, sythis, talrand], null, null), log: l => logs.push(l), store: rows => stored.push(rows) });
    s.start();
    const r = reader(s);
    await until(() => s.state === 'over');
    const ev = s.events;
    firstRun = ev;
    check('the game ends', s.state === 'over' && ev.some(e => e.t === 'over'), s.error || s.state);
    check('the first event says who the person is', ev[0].t === 'hello' && ev[0].you === 1 && ev[0].seats === 3 && ev[0].deck === 'Goblins', ev[0]);
    check('every event carries its index', ev.every((e, i) => e.n === i));
    check('operations, questions and the person\'s turns all reach the page', ['op', 'ask', 'next', 'answered'].every(t => ev.some(e => e.t === t)), [...new Set(ev.map(e => e.t))]);
    check('every question is closed by an answered event', ev.filter(e => e.t === 'ask' || e.t === 'next').every(q => ev.some(a => a.t === 'answered' && a.id === q.id)));
    check('question ids are never reused', new Set(ev.filter(e => e.t === 'ask' || e.t === 'next').map(e => e.id)).size === ev.filter(e => e.t === 'ask' || e.t === 'next').length);
    check('the page got every event the session holds', r.seen.length === ev.length, [r.seen.length, ev.length]);
    check('no event carries a hidden real name', !/"real":/.test(JSON.stringify(ev)));
    // a card's details come with the first event that names it, never before and never twice
    let ok = true, twice = false; const known = new Set();
    for (const e of ev) {
      for (const k of Object.keys(e.cards || {})) { if (known.has(k)) twice = true; known.add(k); }
      const body = Object.assign({}, e); delete body.cards;
      for (const nm of namesIn(body)) if (s.o.info.has(nm) && !known.has(nm)) ok = false;
    }
    check('a card\'s details arrive with the first event that names it', ok);
    check('…and only once', !twice);
    // nothing of another seat's hand is told before that card is shown
    const first = ev.findIndex(e => e.t === 'op' && e.op.type === 'turn');
    const early = new Set(ev.slice(0, first).flatMap(e => Object.keys(e.cards || {})));
    const theirs = new Set([...sythis.cards, ...talrand.cards].map(c => c.name).filter(nm => !krenko.cards.some(c => c.name === nm)));
    const leaked = [...early].filter(nm => theirs.has(nm) && nm !== sythis.commander && nm !== talrand.commander);
    check('before the first turn the page knows no opponent card but the commanders', leaked.length === 0, leaked);
    check('the person\'s opening hand is told to them', ev.some(e => e.t === 'op' && e.op.type === 'drawn' && e.op.cards.length === 7));
    const result = ev.find(e => e.t === 'over').result;
    check('the result says who won and how', typeof result.reason === 'string' && result.rounds >= 1 && 'humanWon' in result, result);
    check('a finished game takes no more answers', !!s.act({ reply: 'q1', value: null }).error);

    // reconnecting: the stream from any index is the same events
    const again = reader(s, { from: 100, silent: true });
    check('a reader that starts at event 100 gets the rest, unchanged', again.seen.length === ev.length - 100 && again.seen[0].n === 100 && again.seen[again.seen.length - 1].n === ev.length - 1, [again.seen.length, ev.length]);
    again.stop(); r.stop();
    s.end('test');
    check('ending a session is safe twice', (s.end('again'), s.ended));
  }

  console.log('the same seed plays the same game');
  {
    const s = new TableSession({ id: 'g2', accountId: 7, human: krenko, opponents: [sythis, talrand], seed: 11, humanSeat: 1, maxTurns: 5, deckName: 'Goblins', info: cardInfoMap([krenko, sythis, talrand], null, null) });
    s.start(); reader(s);
    await until(() => s.state === 'over');
    const strip = evs => JSON.stringify(evs.map(e => Object.assign({}, e, { id: e.t === 'hello' ? '' : e.id })));
    check('event for event', strip(s.events) === strip(firstRun), [s.events.length, firstRun.length]);
    s.end('test');
  }

  console.log('answers');
  {
    const s = new TableSession({ id: 'g3', accountId: 7, human: krenko, opponents: [sythis], seed: 3, humanSeat: 0, maxTurns: 4 });
    s.start();
    const r = reader(s, { silent: true });
    await until(() => !!s.pending);
    const q = s.pending;
    check('the engine waits on its first question (the opening hand)', q.kind === 'ask' && s.events[s.events.length - 1].prompt.kind === 'mulligan', s.events[s.events.length - 1]);
    check('an answer to another question is refused', !!s.act({ reply: 'nope', value: { keep: true } }).error && s.pending === q);
    check('something that is neither an answer nor a setting is refused', !!s.act({ hello: 1 }).error && !!s.act({ send: { type: 'board' } }).error);
    check('a setting sent while a question is open does not answer it', s.act({ send: { type: 'settings', stop: { step: 'end', whose: 'theirs', on: true } } }).ok === true && s.pending === q);
    check('the right answer is taken', s.act({ reply: q.id, value: { keep: true } }).ok === true);
    await until(() => s.pending && s.pending.kind === 'next', 30000);
    const t = s.pending;
    check('on their turn the engine asks for the person\'s play, with what is legal', !!t && t.kind === 'next' && Array.isArray(s.events[s.events.length - 1].ctx.legal), s.events[s.events.length - 1].t);
    const land = s.events[s.events.length - 1].ctx.legal.find(a => a.type === 'play_land');
    if (land) {
      s.act({ reply: t.id, value: { type: 'play_land', id: land.id } });
      await until(() => s.events.some(e => e.t === 'op' && e.op.type === 'move' && e.op.card.key === land.card.key && e.op.to === 'battlefield'), 10000);
      check('a land played from the list of legal plays goes to the battlefield', s.events.some(e => e.t === 'op' && e.op.type === 'move' && e.op.card.key === land.card.key && e.op.to === 'battlefield'));
    } else check('a land played from the list of legal plays goes to the battlefield (no land in this hand: skipped)', true);
    await until(() => s.pending && s.pending.kind === 'next', 10000);
    const before = s.events.length;
    check('conceding while the engine waits for a play is taken as that play', s.act({ send: { type: 'concede' } }).ok === true);
    await until(() => s.state === 'over', 30000);
    check('the person is out and the game ends', s.events.some(e => e.t === 'op' && e.op.type === 'eliminated' && e.op.seat === 0) && s.events.length > before, s.state);
    r.stop(); s.end('test');
  }

  console.log('a game nobody watches is stopped');
  {
    const s = new TableSession({ id: 'g4', accountId: 7, human: krenko, opponents: [sythis], seed: 5, idleMs: 60 });
    s.start();
    await until(() => s.ended, 5000);
    check('with no reader the session ends by itself', s.ended && s.state === 'ended', s.state);
    const s2 = new TableSession({ id: 'g5', accountId: 7, human: krenko, opponents: [sythis], seed: 5, idleMs: 60 });
    s2.start();
    const r = reader(s2, { silent: true });
    await sleep(200);
    check('with a reader it stays', !s2.ended);
    let bye = null; s2.subscribe(s2.events.length, ev => { if (ev.t === 'closed') bye = ev; });
    s2.end('test');
    check('readers are told when a table closes', bye && bye.why === 'test', bye);
    r.stop();
  }

  console.log('an engine that throws, or goes silent, stops the game cleanly');
  {
    let stopped = 0;
    const boom = (cfg, ad) => ({ done: new Promise((_, rej) => setTimeout(() => { ad.emit({ seq: 1, type: 'say', seat: null, text: 'hello', weight: 0 }); rej(new Error('kaboom')); }, 10)), stop: () => { stopped++; }, unread: () => [] });
    const s = new TableSession({ id: 'e1', accountId: 7, human: krenko, opponents: [sythis], seed: 1, run: boom });
    s.start(); const r = reader(s, { silent: true });
    await until(() => s.state === 'over', 3000);
    const err = r.seen.find(e => e.t === 'error');
    check('a throw becomes one error event the page can show', !!err && /stopped/.test(err.text) && !/kaboom/.test(err.text), r.seen.map(e => e.t));
    check('…its worker is stopped at once', stopped === 1, stopped);
    check('…and the game takes no more answers', !!s.act({ send: { type: 'concede' } }).error);
    r.stop(); s.end('test');

    let stopped2 = 0;
    const silent = () => ({ done: new Promise(() => {}), stop: () => { stopped2++; }, unread: () => [] });
    const q = new TableSession({ id: 'e2', accountId: 7, human: krenko, opponents: [sythis], seed: 1, run: silent, stallMs: 120 });
    q.start(); const r2 = reader(q, { silent: true });
    await until(() => q.state === 'over', 3000);
    check('an engine silent too long is stopped with the same error event', r2.seen.some(e => e.t === 'error') && stopped2 === 1 && /no progress/.test(q.error || ''), q.error);
    r2.stop(); q.end('test');

    const waits = (cfg, ad) => { ad.ask({ id: 1, kind: 'yesno', seat: 0, text: '?', default: { yes: false } }); return { done: new Promise(() => {}), stop: () => {}, unread: () => [] }; };
    const w = new TableSession({ id: 'e3', accountId: 7, human: krenko, opponents: [sythis], seed: 1, run: waits, stallMs: 120 });
    w.start(); const r3 = reader(w, { silent: true });
    await sleep(500);
    check('a game waiting on the person is never called stalled', w.state === 'playing' && !r3.seen.some(e => e.t === 'error'));
    r3.stop(); w.end('test');
  }

  console.log('tables: one per account, a cap');
  {
    const m = new TableSessions({ max: 2, log: () => {} });
    const mk = (id, accountId) => m.start({ id, accountId, human: krenko, opponents: [sythis], seed: 2, idleMs: 60000 });
    const a = mk('a', 1), b = mk('b', 1);
    check('a new table replaces the same account\'s old one', a.ended && !b.ended && m.get('a') === null && m.get('b') === b);
    const c = mk('c', 2);
    check('two accounts, two tables', m.size === 2 && m.hasRoom(1) && !m.hasRoom(3));
    let busy = null; try { mk('d', 3); } catch (e) { busy = e; }
    check('past the cap a start is refused', busy && busy.code === 'busy');
    m.stopAll();
    check('stopAll ends them', b.ended && c.ended && m.size === 0);
  }

  console.log('the endpoints');
  {
    const manager = new TableSessions({ max: 2, log: () => {} });
    const env = {};
    let me = 1;
    const app = express();
    app.use(express.json());
    app.use('/api/playtable', playtableRouter({
      db: () => null, env, manager,
      requireAuth: (req, res, next) => { if (!me) return res.status(401).json({ error: 'Not signed in' }); req.accountId = me; next(); },
      load: async (db, acct, id) => (id === 'mine' && acct === 1 ? { id, name: 'Goblins', format: 'commander', commander: krenko.commander, cards: krenko.cards.map(c => ({ name: c.name, qty: c.qty || 1 })), printings: {} }
        : id === 'modern' && acct === 1 ? { id, name: 'Burn', format: 'modern', commander: null, cards: [] }
        : id === 'short' && acct === 1 ? { id, name: 'Short', format: 'commander', commander: krenko.commander, cards: krenko.cards.slice(0, 20).map(c => ({ name: c.name, qty: 1 })), printings: {} } : null),
      snapshot: async (db, deck) => (deck.cards.length < 30 ? Object.assign({}, krenko, { cards: krenko.cards.slice(0, 20) }) : krenko),
      choose: async (db, acct, id, human, seed, o) => (env.NOPOOL ? [] : [sythis, talrand].slice(0, o.count)),
      art: async () => { throw new Error('no catalogue'); },
    }));
    const server = http.createServer(app);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}/api/playtable`;
    const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); return { status: r.status, body: await r.json().catch(() => null) }; };

    check('status says the feature is on', (await (await fetch(base + '/status')).json()).enabled === true);
    me = 0;
    check('signed out: 401', (await post('/start', { deckId: 'mine' })).status === 401);
    me = 1;
    check('no deck: 400', (await post('/start', {})).status === 400);
    check('four opponents: 400', (await post('/start', { deckId: 'mine', opponents: 4 })).status === 400);
    check('someone else\'s deck: 404', (await post('/start', { deckId: 'theirs' })).status === 404);
    check('not a Commander deck: 422', (await post('/start', { deckId: 'modern' })).status === 422);
    const short = await post('/start', { deckId: 'short' });
    check('not a full deck: 422, in the table\'s own words', short.status === 422 && short.body.reason === 'deck' && !/vs AI/.test(short.body.error), short.body);
    env.NOPOOL = '1';
    check('no approved opponents: 503', (await post('/start', { deckId: 'mine' })).status === 503);
    delete env.NOPOOL;
    const one = await post('/start', { deckId: 'mine', opponents: 3 });
    check('a table is made; fewer opponents than asked for is said', one.status === 200 && typeof one.body.id === 'string' && one.body.opponents.length === 2 && /2 AI players/.test(one.body.note || ''), one.body);
    const id = one.body.id;
    check('the catalogue failing does not stop the table (pictures are then asked by name)', manager.get(id) && manager.get(id).o.info.get(krenko.commander).img === null);

    // the stream
    const ac = new AbortController();
    const res = await fetch(`${base}/${id}/events?from=0`, { signal: ac.signal });
    check('the stream is Server-Sent Events, not cached or transformed', res.status === 200 && /text\/event-stream/.test(res.headers.get('content-type')) && /no-transform/.test(res.headers.get('cache-control')));
    const dec = new TextDecoder(); let buf = ''; const got = [];
    const rd = res.body.getReader();
    (async () => { try { for (;;) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); if (line.startsWith('data: ')) got.push(JSON.parse(line.slice(6))); } } } catch (_) { /* aborted */ } })();
    await until(() => got.some(e => e.t === 'ask'), 20000);
    check('it carries the game up to the first question', got[0] && got[0].t === 'hello' && got.some(e => e.t === 'op' && e.op.type === 'game_start') && got.some(e => e.t === 'ask'), got.map(e => e.t).slice(0, 6));
    const q = got.find(e => e.t === 'ask');
    check('a wrong answer: 409', (await post(`/${id}/act`, { reply: 'zz', value: null })).status === 409);
    check('the answer: 200', (await post(`/${id}/act`, { reply: q.id, value: null })).status === 200);
    await until(() => got.some(e => e.t === 'answered' && e.id === q.id), 5000);
    check('…and the stream says it was taken', got.some(e => e.t === 'answered' && e.id === q.id));
    me = 2;
    check('another account cannot read the table: 404', (await fetch(`${base}/${id}/events`)).status === 404);
    check('…nor answer for it: 404', (await post(`/${id}/act`, { reply: 'q1', value: null })).status === 404);
    me = 1;
    check('leaving ends the table', (await post(`/${id}/leave`)).status === 200 && manager.get(id) === null);
    await until(() => got.some(e => e.t === 'closed'), 3000);
    check('the stream is told and closed', got.some(e => e.t === 'closed'));
    check('a table that is gone: 404', (await post(`/${id}/act`, { reply: 'q1', value: null })).status === 404);
    ac.abort();

    for (let i = 0; i < 6; i++) await post('/start', { deckId: 'mine', opponents: 1 });
    const over = await post('/start', { deckId: 'mine', opponents: 1 });
    check('a seventh table in a minute: 429 with Retry-After', over.status === 429 && over.body.reason === 'rate', over);
    env.PLAYTABLE = 'off';
    check('switched off: every route answers 404', (await post('/start', { deckId: 'mine' })).status === 404 && (await (await fetch(base + '/status')).json()).enabled === false);
    manager.stopAll();
    await new Promise(r => server.close(r));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
