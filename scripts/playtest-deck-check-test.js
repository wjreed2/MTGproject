#!/usr/bin/env node
'use strict';
// The strict gate (every part of a card seen running; on by default) is tested in playtest-coverage-test.js. This file tests
// the rest of the deck check on small synthetic decks whose scenarios do not reach every part, so it is switched off here.
process.env.PLAYTEST_DECK_COVERAGE = '0';
// The Playtest vs AI deck check and opponent gate (lib/playtest/deck-check.js, lib/playtest/decks.js):
// every card must be one the engine can play; only judged decks sit as opponents. No DB: an in-memory stand-in.
const fs = require('fs');
const os = require('os');
const path = require('path');
const DC = require('../lib/playtest/deck-check');
const D = require('../lib/playtest/decks');

let pass = 0, fail = 0;
const check = (label, ok, info) => { if (ok) { pass++; console.log('  ✓ ' + label); } else { fail++; console.log('  ✗ ' + label + (info !== undefined ? '  — ' + JSON.stringify(info).slice(0, 400) : '')); } };
const FX = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');
const L = f => JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
const talrand = L('talrand-spellslinger.json'), sythis = L('sythis-enchantress.json'), krenko = L('krenko-goblins.json');
const sparring = [talrand, sythis, krenko];
const cmd = talrand.cards.find(c => c.commander), island = talrand.cards.find(c => c.name === 'Island');
const clean = () => ({ name: 'Clean', commander: cmd.name, cards: [cmd, Object.assign({}, island, { qty: 99 })] });

/** An in-memory db: playtest_deck_checks, decks / deck_cards, and the snapshot's card rows (from the fixtures). */
function fakeDb(o) {
  const checks = o.checks || new Map();            // 'acct|deck' → row
  const rows = new Map();
  for (const fx of sparring) for (const c of fx.cards) if (c.row) rows.set(c.row.name, Object.assign({}, c.row, { ir_json: c.ir ? JSON.stringify(c.ir) : null, status: 'valid' }));
  const db = {
    checks,
    async query(sql, p) {
      if (/^SHOW COLUMNS/.test(sql)) return [[{ Field: 'checked_at' }, { Field: 'engine_rev' }, { Field: 'problems' }]];
      if (/CREATE TABLE/.test(sql)) return [[]];
      if (/^SELECT list_hash, checked_at/.test(sql)) { const r = checks.get(p[0] + '|' + p[1]); return [r ? [r] : []]; }
      if (/^INSERT INTO playtest_deck_checks/.test(sql)) {
        const k = p[0] + '|' + p[1], old = checks.get(k) || {};
        const same = old.list_hash === p[2];
        checks.set(k, { account_id: p[0], deck_id: p[1], list_hash: p[2], checked_at: p[3], engine_rev: p[4], problems: p[5], judged_at: same ? old.judged_at : null, swept_at: same ? old.swept_at : null });
        return [{ affectedRows: 1 }];
      }
      if (/SELECT deck_id, list_hash FROM playtest_deck_checks/.test(sql)) return [[...checks.values()].filter(r => r.account_id === p[0] && r.judged_at != null && r.deck_id !== p[1])];
      if (/SELECT COUNT\(\*\) AS n FROM playtest_deck_checks/.test(sql)) return [[{ n: [...checks.values()].filter(r => r.account_id === p[0] && r.judged_at != null && r.deck_id !== p[1]).length }]];
      if (/FROM decks WHERE account_id = \? AND id = \?/.test(sql)) { const d = (o.decks || {})[p[1]]; return [d ? [{ id: p[1], name: d.name, format: 'commander', data: JSON.stringify({ name: d.name, format: 'commander', commander: d.commander }), share_token: null, share_link_off: 0 }] : []]; }
      if (/FROM deck_cards/.test(sql)) { const d = (o.decks || {})[p[1]]; return [d ? d.cards.map(c => ({ card_data: JSON.stringify({ name: c.name, qty: c.qty, isCommander: c.name === d.commander }) })) : []]; }
      if (/FROM scryfall_oracle_cards/.test(sql)) { const names = [].concat(p[0]); return [names.map(n => rows.get(n)).filter(Boolean)]; }
      throw new Error('fake db: ' + sql.slice(0, 80));
    },
  };
  return db;
}

(async () => {
  console.log('the list hash');
  {
    const a = { commander: 'Talrand, Sky Summoner', cards: [{ name: 'Island', qty: 99 }, { name: 'Talrand, Sky Summoner', qty: 1 }] };
    const b = { commander: 'talrand, sky summoner', cards: [{ name: 'Talrand, Sky Summoner', qty: 1 }, { name: 'island', qty: 98 }, { name: 'Island', qty: 1 }] };
    check('the same list in another order, case or split hashes the same', DC.listHash(a) === DC.listHash(b));
    check('a changed count changes it', DC.listHash(a) !== DC.listHash({ commander: a.commander, cards: [{ name: 'Island', qty: 98 }, a.cards[1]] }));
    check('a changed commander changes it', DC.listHash(a) !== DC.listHash(Object.assign({}, a, { commander: 'Someone Else' })));
    check('decks.js exports the same hash (for the judging agent)', D.listHash === DC.listHash);
  }

  console.log('the deck check');
  {
    const ok = DC.checkSnapshot(clean(), sparring, { games: 6 });
    check('a clean deck passes: no problems, the sweep ran', ok.ok && ok.problems.length === 0 && ok.games > 0, ok.problems);
    const noIr = clean();
    noIr.cards.push(Object.assign({}, talrand.cards.find(c => c.name === 'Counterspell'), { ir: null, qty: 1 }));
    const r1 = DC.checkSnapshot(noIr, sparring, { games: 4 });
    check('a card with no semantics blocks the deck and is named: "no card data yet"', !r1.ok && r1.problems.length === 1 && r1.problems[0].card === 'Counterspell' && r1.problems[0].reasons[0] === 'no card data yet', r1.problems);
    const unknown = clean();
    unknown.cards.push({ name: 'Not A Real Card', qty: 1, row: null, ir: null });
    const r2 = DC.checkSnapshot(unknown, sparring, { games: 4 });
    check('a card the catalogue does not know blocks too, the same plain reason', !r2.ok && r2.problems.some(p => p.card === 'Not A Real Card' && p.reasons[0] === 'no card data yet'), r2.problems);
    const oracle = 'Flying\nWhen this creature enters, frobnicate target creature an opponent controls.';
    const odd = clean();
    odd.cards.push({ name: 'Test Frobnicator', qty: 1, row: { oracle_id: 'test-frob', name: 'Test Frobnicator', type_line: 'Creature — Test', oracle_text: oracle, mana_cost: '{1}{U}', cmc: 2, power: '1', toughness: '1', keywords_json: '["Flying"]', layout: 'normal' },
      ir: { faces: [{ face_name: 'Test Frobnicator', types: { super: [], card: ['Creature'], sub: ['Test'] }, mana_cost: '{1}{U}', mana_value: 2, colors: ['U'], pt: { power: '1', toughness: '1' }, costs: { additional: [], alternative: [] }, keywords: [{ name: 'Flying' }],
        abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true } }, effects: [{ op: 'frobnicate', target: { who: 'any', n_targets: 1, object: { types: ['creature'], controller: 'opp' } }, text: 'frobnicate target creature an opponent controls' }], text: 'When this creature enters, frobnicate target creature an opponent controls.' }], restrictions: [] }] } });
    const r3 = DC.checkSnapshot(odd, sparring, { games: 4 });
    const p3 = r3.problems.find(p => p.card === 'Test Frobnicator');
    check('a card with an effect the engine cannot do blocks the deck, quoting the card\'s own sentence', !r3.ok && p3 && p3.reasons.includes("the engine can't yet do: When this creature enters, frobnicate target creature an opponent controls."), r3.problems);
    check('…and no internal op name in what the person reads', !JSON.stringify(r3.problems).includes('not modelled') && !/\bop\b|frobnicate not/.test(JSON.stringify(r3.problems)));
    check('…the engine\'s own record goes to the not-read worklist', r3.raw.some(x => x.name === 'Test Frobnicator' && /frobnicate not modelled/.test(x.reason) && x.oracle_id === 'test-frob'), r3.raw);
    check('plain reasons: approximations (a token cap) do not block', DC.plainReason('token count capped at 200', '') === null && DC.plainReason('pile choice approximated (kept the better half): x', '') === null);
    check('plain reasons: a keyword is quoted from its line of the card', DC.plainReason('keyword: sneak', 'Sneak {1}{R}{R} (You may cast this…)\nFlying') === "the engine can't yet do: Sneak {1}{R}{R}");
    // steady: the same deck version gets the same verdict, every time and in every process
    const seedFrom = DC.listHash({ commander: cmd.name, cards: noIr.cards });
    const a = DC.checkSnapshot(odd, sparring, { games: 6, seedFrom, budgetMs: Infinity }), b = DC.checkSnapshot(odd, sparring.slice().reverse(), { games: 6, seedFrom, budgetMs: Infinity });
    check('steady: the same deck and list hash give the same verdict (sparring order does not matter)', JSON.stringify(a.problems) === JSON.stringify(b.problems) && a.games === 6 && b.games === 6, [a.problems, b.problems]);
    // truthful: the engine's own safety caps never block, a loop still does
    check('a safety cap is not a card the engine cannot do: mana, permanents, multipliers, repeat counts', ['mana from one source capped at 60', 'permanent cap reached', 'damage multiplier capped at 64', 'repeat count capped at 50: x', 'token/counter/proliferate multiplier capped (64/64/8)'].every(r => DC.plainReason(r, 'Some text.') === null));
    const capped = DC.problemsOf(clean(), [new Map([[cmd.name, new Set(['mana from one source capped at 60'])]])]);
    check('…it is logged as a note, not a problem', capped.problems.length === 0 && capped.notes.length === 1 && /capped at 60/.test(capped.notes[0]), capped);
    check('…a trigger loop still blocks', !!DC.plainReason('trigger cap reached — possible infinite loop', ''));
    // truthful: every reason quotes a whole sentence of the card, never an engine label or a fragment
    const myth = "Your commander costs {1} less to cast for each time it's been cast from the command zone this game.\nWhenever your commander is put into the command zone from anywhere, draw a card.";
    check('an engine label ("cost reduction amount: …") gives the card\'s sentence', DC.plainReason("cost reduction amount: your commander costs {1} less to cast for each time it's been cast from the command zone this game", myth) === "the engine can't yet do: Your commander costs {1} less to cast for each time it's been cast from the command zone this game.");
    check('a bare label with no text gives the card\'s own words, not the label', !/cost reduction amount/.test(DC.plainReason('cost reduction amount', myth)) && DC.plainReason('cost reduction amount', myth).includes('Your commander costs {1} less'));
    const whale = { oracle_text: null, faces_json: [{ name: 'Horned Loch-Whale', oracle_text: "Flash\nWard {2}\nThis creature enters tapped unless it's your turn.\nWhenever this creature attacks, it gets +2/+0 until end of turn." }, { name: 'Lagoon Breach', oracle_text: 'The owner of target nonland permanent puts it on the top or bottom of their library.' }] };
    check('a fragment ("unless it\'s your turn") gives the whole sentence, from a double-faced card\'s faces', DC.plainReason("condition: unless it's your turn", DC.oracleOf(whale)) === "the engine can't yet do: This creature enters tapped unless it's your turn.");
    const { cardName } = require('../lib/sim-snapshot');
    check('a reversible printing ("Hallowed Fountain // Hallowed Fountain") resolves to the single card; a real double-faced name is kept', cardName('Hallowed Fountain // Hallowed Fountain') === 'Hallowed Fountain' && cardName('Horned Loch-Whale // Lagoon Breach') === 'Horned Loch-Whale // Lagoon Breach' && cardName('Island') === 'Island');
    check('sentences stay whole across quoted abilities and reminder text', JSON.stringify(DC.sentencesOf('Equipped creature has "{T}: Add {C}. Draw a card." (Reminder. Text.)\nFlying')) === JSON.stringify(['Equipped creature has "{T}: Add {C}. Draw a card." (Reminder. Text.)', 'Flying']), DC.sentencesOf('Equipped creature has "{T}: Add {C}. Draw a card." (Reminder. Text.)\nFlying'));
    const every = [r1, r2, r3, a].flatMap(r => r.problems.flatMap(p => p.reasons)).filter(x => x.startsWith("the engine can't yet do: "));
    check('every "can\'t yet do" reason in these checks is a sentence of the card (ends like one)', every.length > 0 && every.every(x => /[.!?)"]$|^the engine can't yet do: [A-Z][^:]*\S$/.test(x)), every);
  }

  console.log('Scute Swarm: no cap on token copies that trigger themselves (Will, 10 Dec)');
  {
    // Game#createToken makes every copy (only the general permanent cap remains) …
    const sim = require('../engine2/sim'), pc = require('./fixtures/playtest-cards.json').cards;
    const scute = pc.find(c => c.name === 'Scute Swarm'), isl = pc.find(c => c.name === 'Island');
    const snap = { name: 'Scute', commander: cmd.name, cards: [cmd, Object.assign({}, scute, { qty: 1 }), Object.assign({}, isl, { qty: 98 })] };
    const g = new sim.Game(sim.loadDeck(snap), sim.makePilot(), { rng: sim.mulberry32(1) });
    const sw = g.you.library.find(o => o.def.name === 'Scute Swarm'); g.move(sw, 'battlefield');
    let made = 0; for (let i = 0; i < 70; i++) if (g.createToken(sw.def)) made++;
    const recs = [...(g.skips.get('Scute Swarm') || [])];
    check('the engine makes all 70 Scute Swarm copies and records no cap', made === 70 && !recs.length, { made, recs });
    // … and the deck passes with no note about it.
    const r = DC.problemsOf(snap, [g.skips]);
    check('…a deck with Scute Swarm passes, with no Scute Swarm note', r.problems.length === 0 && !r.notes.some(n => /Scute Swarm/.test(n)), r);
    check('…only that cap: a token-copy gap that is not the cap still blocks', !!DC.plainReason('token copies with triggers not modelled', '') && !!DC.plainReason('token copies with triggers capped at 64 (and something else)', ''));
    const odd = Object.assign({}, snap, { cards: snap.cards.concat([{ name: 'Test Frobnicator', qty: 1, row: { oracle_id: 'test-frob', name: 'Test Frobnicator', oracle_text: 'When this creature enters, frobnicate target creature.' }, ir: {} }]) });
    const r2 = DC.problemsOf(odd, [g.skips, new Map([['Test Frobnicator', new Set(['frobnicate not modelled'])]])]);
    check('…an unrelated card the engine cannot read still blocks the same deck', r2.problems.length === 1 && r2.problems[0].card === 'Test Frobnicator', r2.problems);
  }

  console.log('the cached check');
  {
    const db = fakeDb({});
    const snap = clean();
    const deck = { id: 'd1', commander: snap.commander, cards: [{ name: cmd.name, qty: 1 }, { name: 'Island', qty: 99 }] };
    let swept = 0;
    const sp = async () => { swept++; return sparring; };
    DC._setRev('rev-a');
    const a = await DC.checkDeck(db, { accountId: 5, deck, snap, sparring: sp, sweep: { games: 4 } });
    const b = await DC.checkDeck(db, { accountId: 5, deck, snap, sparring: sp, sweep: { games: 4 } });
    check('the first start checks the deck; the second uses the stored result', a.ok && !a.cached && b.ok && b.cached && swept === 1, { a, b, swept });
    const edited = Object.assign({}, deck, { cards: [{ name: cmd.name, qty: 1 }, { name: 'Island', qty: 98 }, { name: 'Counterspell', qty: 1 }] });
    const c = await DC.checkDeck(db, { accountId: 5, deck: edited, snap, sparring: sp, sweep: { games: 4 } });
    check('an edited list is checked again', !c.cached && swept === 2);
    DC._setRev('rev-b');
    const e = await DC.checkDeck(db, { accountId: 5, deck: edited, snap, sparring: sp, sweep: { games: 4 } });
    check('a new engine revision is checked again', !e.cached && swept === 3);
    const blocked = await DC.checkDeck(db, { accountId: 5, deck: { id: 'd2', commander: snap.commander, cards: [] }, snap: (() => { const s = clean(); s.cards.push(Object.assign({}, talrand.cards.find(x => x.name === 'Counterspell'), { ir: null })); return s; })(), sparring: sp, unread: async rows => { blocked.sent = rows; } });
    const again = await DC.checkDeck(db, { accountId: 5, deck: { id: 'd2', commander: snap.commander, cards: [] }, snap: clean(), sparring: sp });
    check('a blocked result is stored with its cards, and comes back from the cache the same', !blocked.ok && again.cached && !again.ok && again.problems[0].card === 'Counterspell', again);
    DC._setRev(null);
  }

  console.log('every card is tried, drawn or not');
  {
    // a card the static pass reads but the engine cannot do at run time (an ETB with a condition no handler reads),
    // one copy among 98 Islands, and a seed whose few games never cast it: the sweep alone says nothing
    const arch = JSON.parse(JSON.stringify(talrand.cards.find(c => c.name === 'Archaeomancer')));
    arch.ir.faces[0].abilities[0].trigger.condition = { text: 'if the moon is full tonight' };
    const snap = { name: 'Moon', commander: cmd.name, cards: [cmd, Object.assign({}, island, { qty: 98 }), Object.assign(arch, { qty: 1 })] };
    const sweep = { games: 4, seedFrom: '1001' };
    check('…the static pass reads it', DC.problemsOf(snap, [DC.staticRecords(snap)]).problems.length === 0);
    check('…and this seed\'s games never reach it', DC.sweepRecords(snap, sparring, sweep).records.size === 0);
    const r = DC.checkSnapshot(snap, sparring, sweep);
    check('the deck is still blocked, on that card: the card pass tries every distinct card once', !r.ok && r.problems.length === 1 && r.problems[0].card === 'Archaeomancer', r.problems);
    const cp = require('../lib/playtest/card-pass').cardPassRecords(snap, sparring);
    check('…every distinct card but the basic lands, each once (here the commander and Archaeomancer)', cp.cards === 2, cp.cards);
  }

  console.log('the opponent gate');
  {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-gate-'));
    const house = path.join(tmp, 'house'), fixtures = path.join(tmp, 'fixtures');
    fs.mkdirSync(house); fs.mkdirSync(fixtures);
    // two processable decks: one judged, one not (named by their fixture basename in the manifest)
    const mk = (cmdName, name) => { const s = clean(); s.name = name; s.commander = cmdName; s.cards[0] = Object.assign({}, s.cards[0], { name: cmdName }); return s; };
    fs.writeFileSync(path.join(fixtures, 'judged-one.json'), JSON.stringify(Object.assign(clean(), { name: 'Judged' })));
    fs.writeFileSync(path.join(fixtures, 'unjudged-two.json'), JSON.stringify(sythis));
    const manifest = path.join(tmp, 'judged-decks.json');
    fs.writeFileSync(manifest, JSON.stringify({ version: 1, decks: { 'judged-one': { swept: '2026-12-07', judged: '2026-12-07', round: 'test' }, 'unjudged-two': { swept: '2026-12-07' } } }));
    D._setPaths({ houseDir: house, fixtureDir: fixtures, manifest });
    const db = fakeDb({});
    const human = { name: 'Me', commander: 'Krenko, Mob Boss', cards: krenko.cards };
    let unjudged = 0, judged = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const got = await D.chooseOpponents(db, 9, 'mine', human, seed, { count: 3 });
      for (const g of got) { if (g.commander === sythis.commander) unjudged++; if (g.commander === cmd.name) judged++; }
    }
    check('over 60 seeds an un-judged house deck is never picked; the judged one always is', unjudged === 0 && judged === 60, { unjudged, judged });
    const n = await D.opponentPoolCount(db, 9, 'mine');
    check('the pool count says how many judged opponents there are', n.total === 1 && n.house === 1 && n.own === 0, n);
    // the user's own deck: judged for an older list → not picked; judged for this list → picked
    const ownList = { name: 'Sythis', commander: sythis.commander, cards: sythis.cards.map(c => ({ name: c.name, qty: c.qty || 1 })) };
    const oldHash = DC.listHash({ commander: ownList.commander, cards: ownList.cards.slice(1) });
    const checks = new Map([['9|own1', { account_id: 9, deck_id: 'own1', list_hash: oldHash, judged_at: 1, checked_at: null }]]);
    const db2 = fakeDb({ checks, decks: { own1: ownList } });
    let picks = (await D.chooseOpponents(db2, 9, 'mine', human, 3, { count: 3 })).map(x => x.commander);
    check('an own deck edited after it was judged is not picked', !picks.includes(sythis.commander) && picks.length === 1, picks);
    // judged for this very list, but with cards the catalogue here does not know (opponentOk) → still not picked;
    // the deck check itself is never run to seat an opponent (the insert below would show it)
    checks.get('9|own1').list_hash = DC.listHash(ownList);
    picks = (await D.chooseOpponents(db2, 9, 'mine', human, 3, { count: 3, sparring: async () => sparring })).map(x => x.commander);
    check('an own deck judged for its list but not readable (cards the catalogue does not know) is not picked either', !picks.includes(sythis.commander), picks);
    check('…and no deck check was run or stored for it', checks.get('9|own1').checked_at == null, checks.get('9|own1'));
    // no judged house deck at all, and an own deck judged for this very list that the engine can play: it is the one
    fs.writeFileSync(manifest, JSON.stringify({ version: 1, decks: {} }));
    D._setPaths({ manifest });
    const cleanList = { name: 'Islands', commander: cmd.name, cards: [{ name: cmd.name, qty: 1 }, { name: 'Island', qty: 99 }] };
    const db3 = fakeDb({ checks: new Map([['9|own2', { account_id: 9, deck_id: 'own2', list_hash: DC.listHash(cleanList), judged_at: 1, checked_at: null }]]), decks: { own2: cleanList } });
    picks = await D.chooseOpponents(db3, 9, 'mine', human, 3, { count: 3, sparring: async () => sparring, sweep: { games: 4 } });
    check('an own deck judged for its current list and playable by the engine is picked (one seat: nothing else is eligible)', picks.length === 1 && picks[0].commander === cmd.name && picks[0].origin === 'own', picks.map(x => [x.commander, x.origin]));
    check('…with no judged house deck the pool is empty but for it', (await D.opponentPoolCount(db3, 9, 'mine')).total === 1);
    D._setPaths({ houseDir: path.join(__dirname, '..', 'engine2', 'fixtures', 'decks'), fixtureDir: FX, manifest: path.join(__dirname, '..', 'engine2', 'fixtures', 'judged-decks.json') });
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  {
    // A name shared by a theme card (layout front_card, type "Card") and the real card: the real one is played.
    const { snapshotDeck } = require('../lib/sim-snapshot');
    const row = (id, layout, type, ir) => ({ oracle_id: id, name: 'Savage Lands', type_line: type, oracle_text: '', mana_cost: null, cmc: 0, power: null, toughness: null, loyalty: null,
      keywords_json: '[]', layout, produced_mana_json: '[]', color_identity_json: '[]', faces_json: null, ir_json: ir, status: 'ok' });
    for (const order of [0, 1]) {
      const rows = [row('theme', 'front_card', 'Card', JSON.stringify({ abilities: [] })), row('real', 'normal', 'Land', JSON.stringify({ abilities: [{ kind: 'mana' }] }))];
      if (order) rows.reverse();
      const db = { async query(sql) { return /LIKE/.test(sql) ? [[]] : [rows]; } };
      const snap = await snapshotDeck(db, { name: 'x', commander: 'Savage Lands', cards: [{ name: 'Savage Lands', qty: 1 }] });
      check(`a front_card theme card never stands in for the real card of its name (${order ? 'real row first' : 'theme row first'})`, snap.cards[0].row && snap.cards[0].row.type_line === 'Land', snap.cards[0].row && snap.cards[0].row.type_line);
    }
  }

  {
    console.log('\nA card proven by a play test (card-lock-proven.json) is not blocked by "never saw this work"; other reasons still block');
    const PV = require('../lib/playtest/proven'), pv = PV.proven();
    const card = 'Temur Sabertooth', test = pv.get(card);
    check('Temur Sabertooth is proven (by a test in npm test that names it)', !!test, test);
    const unseen = 'the deck check never saw this work: {1}{G}: You may return another creature you control to its owner\'s hand.';
    const probs = [{ card, reasons: [unseen] }, { card: 'Not Proven Card', reasons: [unseen] }];
    const a = DC.waiveProven(probs, pv);
    check('the proven card is waived, naming its test', !a.all.some(p => p.card === card) && a.provenWaived.some(w => w.card === card && w.worksIn.includes(test)), a);
    check('an unproven card with the same reason still blocks', a.all.some(p => p.card === 'Not Proven Card'), a.all);
    const b = DC.waiveProven([{ card, reasons: [unseen, 'the engine stopped in a test game with this deck: boom'] }], pv);
    check('a proven card with another kind of problem still blocks, on that reason only', b.all.length === 1 && b.all[0].reasons.length === 1 && /engine stopped/.test(b.all[0].reasons[0]), b.all);
    const f = path.join(os.tmpdir(), 'proven-' + process.pid + '.json');
    fs.writeFileSync(f, JSON.stringify({ cards: { [card]: { test: 'scripts/not-in-npm-test.js', why: 'x' }, 'Gray Ogre': { test: 'scripts/sim-part-house5-test.js', why: 'x' }, 'Nowhere Card': { test: 'scripts/sim-part-house5-test.js', why: 'x' } } }));
    const c = PV.provenCards(f); fs.unlinkSync(f);
    check('a proof whose test is not in npm test, or whose test never names the card, does not count', c.has('Gray Ogre') && !c.has(card) && !c.has('Nowhere Card'), [...c]);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
