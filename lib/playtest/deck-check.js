'use strict';
// Can the rules engine play every card of a deck? (docs/30-playtest-vs-ai.md, "Deck check")
//
// A deck may be played at a Playtest vs AI table — by the person, or by an AI seat as an opponent — only when the
// engine can process every card in it. The check has two parts:
//   1. a static pass over each card: no catalogue row or no semantics; and everything Game#audit records when a card
//      first appears (keywords, statics, replacements, cast restrictions the kernel does not model), and every effect
//      op no handler reads (a condition depends on the moment it is checked, so conditions are left to the sweep);
//   2. a short headless sweep: a few dozen fast games with the deck in a pod, collecting what the engine skipped on
//      that deck's cards as they ran (Game#skip / Game#unread, the same records lib/sim-unread.js stores), any throw,
//      and any loop the kernel had to stop.
// The result is kept per (account, deck, list hash) in playtest_deck_checks with the engine revision it was made
// with, so it runs once per deck version and again after an engine change. Every blocking card and clause also goes
// to the not-read worklist (lib/sim-unread.js, source "playtest").
//
// Reasons for the person are plain English: "no card data yet", or "the engine can't yet do: <the card's own
// sentence>". No internal op names or axis tokens.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ENGINE_DIRS = [path.join(__dirname, '..', '..', 'engine2', 'sim'), path.join(__dirname, '..', '..', 'engine2', 'live')];
const TABLE = 'playtest_deck_checks';

const DDL = `
  CREATE TABLE IF NOT EXISTS ${TABLE} (
    account_id  BIGINT UNSIGNED NOT NULL,
    deck_id     VARCHAR(64) NOT NULL,
    list_hash   CHAR(40) NOT NULL,
    swept_at    BIGINT NULL,
    judged_at   BIGINT NULL,
    checked_at  BIGINT NULL,
    engine_rev  VARCHAR(64) NULL,
    problems    MEDIUMTEXT NULL,
    PRIMARY KEY (account_id, deck_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

/** Create the table if it is missing (and add the check columns to an older one). Safe to run any number of times. */
async function ensureDeckChecksTable(db) {
  await db.query(DDL);
  const [cols] = await db.query(`SHOW COLUMNS FROM ${TABLE}`);
  const have = new Set(cols.map(c => c.Field));
  for (const [c, t] of [['checked_at', 'BIGINT NULL'], ['engine_rev', 'VARCHAR(64) NULL'], ['problems', 'MEDIUMTEXT NULL']]) {
    if (!have.has(c)) await db.query(`ALTER TABLE ${TABLE} ADD COLUMN ${c} ${t}`);
  }
}

/**
 * A deck list's hash: sha1 of its sorted "qty name" lines and its commander, names lower-cased and trimmed, so the
 * same list always hashes the same and any edit (a card, a count, the commander) changes it.
 * @param {{ commander?: string|null, cards: [{ name, qty? }] }} deck
 */
function listHash(deck) {
  const qty = new Map();
  for (const c of (deck && deck.cards) || []) {
    const n = String((c && c.name) || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (n) qty.set(n, (qty.get(n) || 0) + Math.max(1, Math.floor(Number(c.qty) || 1)));
  }
  const lines = [...qty].map(([n, q]) => `${q} ${n}`).sort();
  lines.push('commander: ' + String((deck && deck.commander) || '').trim().toLowerCase());
  return crypto.createHash('sha1').update(lines.join('\n')).digest('hex');
}

let _rev = null;
/** The engine's revision: a hash of the engine's own source (engine2/sim, engine2/live), so any engine change re-checks. */
function engineRev() {
  if (_rev) return _rev;
  const h = crypto.createHash('sha1');
  for (const dir of ENGINE_DIRS) {
    let files = [];
    try { files = fs.readdirSync(dir).filter(f => f.endsWith('.js') || f.endsWith('.json')).sort(); } catch (_) { /* absent */ }
    for (const f of files) { h.update(f); h.update(fs.readFileSync(path.join(dir, f))); }
  }
  // the check itself: a change to how decks are checked re-checks them too
  for (const f of ['deck-check.js', 'card-pass.js', 'proven.js']) { try { h.update(f); h.update(fs.readFileSync(path.join(__dirname, f))); } catch (_) { /* absent */ } }
  // the proven cards (lib/playtest/proven.js): a new proof lifts a block, so it re-checks
  try { h.update('card-lock-proven.json'); h.update(fs.readFileSync(require('./proven').PROVEN)); } catch (_) { /* absent */ }
  _rev = 'e' + h.digest('hex').slice(0, 12);
  return _rev;
}

// ── reasons in plain English ────────────────────────────────────────────────────────────────────────────────────
/** Approximations the engine makes on purpose (caps, a halved pile): the card still plays. Not blocking. */
const BENIGN = /^(token count capped|spell copies capped|spell copy chain stopped|pile choice approximated)/i;
/**
 * The engine's own safety caps (mana from one source, the permanent count, multipliers, repeat counts, token copies that
 * trigger themselves — Scute Swarm, Game#createToken): a test game ran into a bound the engine sets on itself, not a card
 * it cannot do. Logged, never blocking. A trigger loop is not one.
 */
const CAP = /^(mana from one source capped|permanent cap reached|damage multiplier capped|repeat count capped|token\/counter\/proliferate multiplier capped|token copies with triggers capped at \d+$|turn cap)/i;

/** A card's oracle text: the row's, else its faces' (a double-faced card keeps its text on the faces). */
function oracleOf(row) {
  if (!row) return '';
  if (row.oracle_text) return String(row.oracle_text);
  const faces = Array.isArray(row.faces_json) ? row.faces_json : [];
  return faces.map(f => f && f.oracle_text).filter(Boolean).join('\n');
}

/** The card's sentences, verbatim: split at line breaks and sentence ends, but not inside quotes or reminder text. */
function sentencesOf(text) {
  const out = [];
  for (const line of String(text || '').split(/\n+/)) {
    let cur = '', depth = 0, quote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      cur += ch;
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === '"' || ch === '“' || ch === '”') quote = !quote;
      else if (/[.!?]/.test(ch) && !depth && !quote && (i === line.length - 1 || line[i + 1] === ' ')) { out.push(cur.trim()); cur = ''; }
    }
    if (cur.trim()) out.push(cur.trim());
  }
  // a sentence that is only reminder text belongs to the one before it
  return out.filter(s => !/^\([^)]*\)$/.test(s));
}

const _norm = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const _stem = w => w.replace(/'s$/, '').replace(/(ies)$/, 'y').replace(/(es|s)$/, '');

/**
 * The card's own sentence (oracle text, verbatim) that an engine record is about. Always a whole sentence from the
 * card: a record's fragment ("unless it's your turn") gives the sentence that holds it; a record with no matching
 * sentence gives the card's whole text (its own words, never an engine label).
 */
function clauseOf(oracle, detail, keyword) {
  const text = String(oracle || '');
  const sentences = sentencesOf(text);
  const whole = () => sentences.join(' ') || null;
  if (keyword) {
    const k = keyword.toLowerCase();
    const re = new RegExp('\\b' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
    const line = text.split(/\n+/).find(l => l.toLowerCase().startsWith(k) || re.test(l));
    if (line) return line.replace(/\s*\([^)]*\)\s*$/, '').trim();
    return whole() || keyword;
  }
  const d = String(detail || '').replace(/^(static|replacement effect|cast restriction|static condition|condition|filter|token ability|static restriction \([^)]*\)|static pump with a formula|cost reduction(?: condition| amount)?)\s*:?\s*/i, '').trim();
  if (!sentences.length) return d || null;
  if (d) {
    const nd = _norm(d);
    // the record quotes the card (whole or a fragment): the sentence that holds it
    const probe = nd.slice(0, Math.min(nd.length, 50));
    const hit = sentences.find(s => _norm(s).includes(probe)) || sentences.find(s => nd.includes(_norm(s)) && _norm(s).length > 12);
    if (hit) return hit;
    const words = new Set(nd.split(' ').map(_stem).filter(w => w.length > 2));
    let best = null, bestScore = 0;
    for (const s of sentences) {
      const sw = new Set(_norm(s).split(' ').map(_stem));
      const score = [...words].filter(w => sw.has(w)).length / Math.max(1, words.size);
      if (score > bestScore) { bestScore = score; best = s; }
    }
    if (bestScore >= 0.5) return best;
  }
  return sentences.length === 1 ? sentences[0] : whole();
}

/** One engine record about a card → a plain reason for the person, or null when it does not block. */
function plainReason(reason, oracle) {
  const r = String(reason || '');
  if (BENIGN.test(r) || CAP.test(r)) return null;
  if (/^no card semantics/i.test(r)) return 'no card data yet';
  if (/^keyword: /i.test(r)) return `the engine can't yet do: ${clauseOf(oracle, null, r.slice(9))}`;
  if (/^other face not played/i.test(r)) return "the engine can't yet play this card's other face";
  if (/^power\/toughness from the hand-kept fallback/i.test(r)) return null;      // plays, with its stats from a kept table
  if (/^vehicle with no readable crew cost/i.test(r)) return `the engine can't yet do: ${clauseOf(oracle, null, 'crew')}`;
  if (/trigger cap reached|possible infinite loop/i.test(r)) return 'a test game looped on this card and had to be stopped';
  if (/^the engine stopped/i.test(r)) return r;
  // effect coverage (the strict gate, on by default): a part of the card the deck check never saw do anything
  const nsw = /^not seen working: ([\s\S]*?)(?: \(([^()]*)\))?$/i.exec(r);   // [\s\S]: a spree mode's words start with the reminder line
  if (nsw) return /^keyword not implemented$/i.test(nsw[2] || '') ? `the deck check never saw this work: ${clauseOf(oracle, null, nsw[1])}` : `the deck check never saw this work: ${clauseOf(oracle, nsw[1]) || 'part of its text'}`;
  const m = /^[a-z_ ]+ not modelled:?\s*(.*)$/i.exec(r);
  const clause = clauseOf(oracle, m ? m[1] : r.replace(/^[^:]{0,60}:\s*/, ''));
  return `the engine can't yet do: ${clause || 'part of its text'}`;
}

// ── 1. the static pass ──────────────────────────────────────────────────────────────────────────────────────────
let _effectsSrc = null;
/** Ops the effects runner reads: a handler, or a case of its own in effects.js. */
function opRead(op) {
  const effects = require('../../engine2/sim/effects');
  if (effects.OPS[op]) return true;
  if (_effectsSrc == null) { try { _effectsSrc = fs.readFileSync(path.join(ENGINE_DIRS[0], 'effects.js'), 'utf8'); } catch (_) { _effectsSrc = ''; } }
  return _effectsSrc.includes(`'${op}'`);
}

/**
 * The static records of a snapshot: Map card name → Set of engine reasons. Unknown cards and cards without semantics,
 * what Game#audit records for each card, and effect ops nothing reads.
 */
function staticRecords(snap) {
  const out = new Map();
  const add = (n, r) => { let s = out.get(n); if (!s) out.set(n, (s = new Set())); s.add(r); };
  const sim = require('../../engine2/sim');
  const fixture = { name: snap.name, commander: snap.commander, cards: (snap.cards || []).filter(c => c.row) };
  for (const c of snap.cards || []) {
    if (!c.row) add(c.name, 'no card semantics — unknown to the catalogue');
    else if (!c.ir && !/\bBasic\b/.test(c.row.type_line || '')) add(c.name, 'no card semantics — played as a blank card');
  }
  let deck = null, g = null;
  try {
    deck = sim.loadDeck(fixture);
    g = new sim.Game(deck, { opponents: 'silent', pilot: sim.makePilot({}), rng: sim.mulberry32(1) });
  } catch (e) { add(snap.commander || snap.name, 'the engine stopped reading this deck: ' + ((e && e.message) || e)); return out; }
  for (const def of deck.unique || []) {
    if (!def || def.noIR) continue;
    const name = def.frontName || def.name;
    const obj = { def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g };
    try {
      g.skips.clear(); g.skipCounts.clear(); g.audited.delete(def.name);
      g.audit(obj);
      for (const [n, rs] of g.skips) for (const r of rs) add(n === def.name ? name : n, r);
    } catch (e) { add(name, 'the engine stopped reading this card: ' + ((e && e.message) || e)); }
    // every effect of every ability: an op nothing reads
    const walk = (effs, text) => {
      for (const e of effs || []) {
        if (!e || !e.op) continue;
        if (!opRead(e.op)) add(name, `${e.op} not modelled: ${e.text || text || ''}`);
        if (e.sub) walk([].concat(e.sub), e.text || text);
        if (e.then) walk([].concat(e.then), e.text || text);
        if (e.else) walk([].concat(e.else), e.text || text);
      }
    };
    for (const a of def.abilities || []) if (a && a.kind !== 'static') walk(a.effects, a.text);
  }
  return out;
}

// ── 2. the sweep ────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * A few dozen fast games with the deck at a pod of `sparring` snapshots (rotated seats), until `games` or `budgetMs`.
 * Returns { records: Map name → Set reasons (the deck's own seat only), games, ms }.
 */
function sweepRecords(snap, sparring, o) {
  // The same deck version always gets the same games: a seed from its list hash (seedFrom), the sparring decks in a fixed
  // order, and a game count that does not depend on the clock (budgetMs is only a runaway guard, and says so).
  const opt = Object.assign({ games: 24, budgetMs: 120000, maxTurns: 12, seed: 7 }, o);
  if (opt.seedFrom) opt.seed = parseInt(String(opt.seedFrom).replace(/[^0-9a-f]/gi, '').slice(0, 7) || '7', 16) || 7;
  const sim = require('../../engine2/sim');
  const out = new Map();
  const add = (n, r) => { let s = out.get(n); if (!s) out.set(n, (s = new Set())); s.add(r); };
  const t0 = Date.now();
  const mine = sim.loadDeck(snap);
  const sorted = (sparring || []).slice().sort((a, b) => String(a.name || a.commander).localeCompare(String(b.name || b.commander)));
  const others = sorted.slice(0, 12).map(s => ({ deck: sim.loadDeck(s), name: s.commander || s.name }));
  if (!others.length) return { records: out, games: 0, ms: 0 };
  let gi = 0;
  for (; gi < opt.games && Date.now() - t0 < opt.budgetMs; gi++) {
    const rng = sim.mulberry32(opt.seed * 100003 + gi);
    const opps = [0, 1, 2].map(k => others[(gi * 3 + k) % others.length]);
    const at = gi % 4;
    const seats = opps.map(x => ({ deck: x.deck, name: x.name, pilot: sim.makePilot({ interaction: 'fire' }) }));
    seats.splice(at, 0, { deck: mine, name: snap.commander || snap.name, pilot: sim.makePilot({ interaction: 'fire' }) });
    let t;
    try {
      t = new sim.Table(seats, { rng, maxTurns: opt.maxTurns, trace: false });
      t.play();
    } catch (e) {
      // a throw: blamed on the card being resolved when it can be told, else on the deck
      const msg = String((e && e.message) || e).slice(0, 160);
      const g = t && t.games && t.games[at];
      const last = g && g.liveSrc && g.liveSrc.def ? g.liveSrc.def.name : null;
      add(last || snap.commander || snap.name, 'the engine stopped in a test game' + (last ? '' : ' with this deck') + ': ' + msg);
      continue;
    }
    const g = t.games[at];
    for (const [n, rs] of g.skips) for (const r of rs) add(n, r);
  }
  if (gi < opt.games) console.warn(`[playtest] deck check: ${snap.commander || snap.name} swept ${gi} of ${opt.games} games before the ${opt.budgetMs} ms guard`);
  return { records: out, games: gi, ms: Date.now() - t0 };
}

// ── together ────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The deck's problems: [{ card, reasons: [plain English] }], sorted by card name, plus the raw engine records for the
 * not-read worklist. Records about cards not in the deck (a sparring deck's, the kernel's own) are dropped, except a
 * loop the kernel stopped in a game where this deck took part, which is put on the deck's commander.
 */
function problemsOf(snap, recordMaps) {
  const inDeck = new Map();
  for (const c of snap.cards || []) {
    inDeck.set(c.name, c);
    if (c.row && c.row.name) inDeck.set(c.row.name, c);
    const front = String(c.name).split(' // ')[0];
    inDeck.set(front, c);
  }
  const by = new Map(), raw = [], notes = [];
  for (const m of recordMaps) {
    for (const [n0, rs] of m) {
      const n = String(n0).replace(/ token$/, '');
      let c = inDeck.get(n) || inDeck.get(n.split(' // ')[0]);
      if (!c && n0 === '(kernel)') c = inDeck.get(snap.commander) || null;
      if (!c) continue;
      for (const r of rs) {
        if (CAP.test(String(r))) { notes.push(`${c.name}: ${r}`); continue; }
        const plain = plainReason(r, oracleOf(c.row));
        if (!plain) continue;
        const key = c.name;
        if (!by.has(key)) by.set(key, new Set());
        by.get(key).add(plain);
        raw.push({ name: c.name, oracle_id: (c.row && c.row.oracle_id) || null, reason: r, count: 1, games: 1 });
      }
    }
  }
  const problems = [...by].map(([card, rs]) => ({ card, reasons: [...rs] })).sort((a, b) => a.card.localeCompare(b.card));
  return { problems, raw, notes };
}

/**
 * Check a snapshot now (no cache): { ok, problems, games, ms, raw }.
 * @param {object} snap      lib/sim-snapshot.js snapshot
 * @param {object[]} sparring snapshots to fill the pod with (judged opponents; the house pool when none is judged)
 */
/** Problems with a proven card's "never saw this work" reasons taken out (its other reasons stay): { all, provenWaived }. */
function waiveProven(problems, pv) {
  const { UNSEEN } = require('./proven'), all = [], provenWaived = [];
  for (const p of problems) {
    if (!pv.has(p.card)) { all.push(p); continue; }
    const left = p.reasons.filter(r => !UNSEEN.test(r));
    if (left.length) all.push(Object.assign({}, p, { reasons: left }));
    if (left.length < p.reasons.length) provenWaived.push({ card: p.card, worksIn: 'a play test (' + pv.get(p.card) + ')', reasons: p.reasons.filter(r => UNSEEN.test(r)) });
  }
  return { all, provenWaived };
}

function checkSnapshot(snap, sparring, o) {
  const t0 = Date.now();
  const st = staticRecords(snap);
  const cov = coverageOn(o);
  // every distinct card, exercised once whether or not a game draws it (lib/playtest/card-pass.js)
  let cp;
  try { cp = require('./card-pass').cardPassRecords(snap, sparring, cov ? Object.assign({}, o && o.cardPass, { coverage: {} }) : o && o.cardPass); } catch (e) { cp = { records: new Map([[snap.commander || snap.name, new Set(['the engine stopped while trying this deck\'s cards: ' + String((e && e.message) || e).slice(0, 160)])]]) }; }
  // swept even when the static pass already blocks it, so the person sees every card at once, not one batch at a time
  let sw;
  try { sw = sweepRecords(snap, sparring, o); } catch (e) { sw = { records: new Map([[snap.commander || snap.name, new Set(['the engine stopped in a test game with this deck: ' + String((e && e.message) || e).slice(0, 160)])]]), games: 0 }; }
  const maps = [st, cp.records, sw.records];
  if (cov && cp.coverage) maps.push(coverageRecords(snap, cp.coverage));
  const { problems: all0, raw, notes } = problemsOf(snap, maps);
  // A card proven by a play test (engine2/fixtures/card-lock-proven.json, a test in `npm test` that plays it by name) is not
  // blocked by "never saw this work" (Will, 17 Dec: "cards proven by tests shouldn't block decks"); its other reasons stay.
  const { all, provenWaived } = waiveProven(all0, require('./proven').proven());
  // A card whose only problem is a part the check never saw run is not blocked when that card works in another deck (Will,
  // 16 Dec): its pass again in a sparring deck with the card added. Its gap still goes to the not-read worklist (raw).
  const elsewhere = cov ? workedElsewhere(snap, sparring, all, maps, o) : new Map();
  const problems = all.filter(p => !elsewhere.has(p.card));
  const waived = [...elsewhere].map(([card, host]) => ({ card, worksIn: host, reasons: (all.find(p => p.card === card) || {}).reasons || [] })).concat(provenWaived.filter(w => !elsewhere.has(w.card)));
  if (notes.length) console.info(`[playtest] deck check: ${snap.commander || snap.name} hit engine safety caps (not blocking): ${notes.join('; ')}`);
  if (waived.length) console.info(`[playtest] deck check: ${snap.commander || snap.name}: not seen working here but works in another deck (not blocking): ${waived.map(w => `${w.card} (in ${w.worksIn})`).join('; ')}`);
  return { ok: problems.length === 0, problems, games: sw.games, ms: Date.now() - t0, raw, notes, waived };
}

/** A coverage record that only says a part never ran here (not an engine gap: no keyword or event the engine lacks). */
const ONLY_UNSEEN = r => /^not seen working: /i.test(String(r)) && !/\((?:keyword not implemented|the engine never sends this event[^()]*)\)$/i.test(String(r));
/** How many sparring decks a card is tried in before it counts as not working anywhere. */
const ELSEWHERE_DECKS = 3;
/**
 * The problem cards whose every record is ONLY_UNSEEN and that run in full in another deck: Map card → that deck's name.
 * Each is tried, alone, in the sparring decks in name order (the card added to the deck's list; the others seated as before)
 * until one sees every part of it work. Interactions particular to this deck (Hullbreaker Horror bouncing the spell a
 * Counterspell aims at) then do not block a card the engine plays.
 */
function workedElsewhere(snap, sparring, problems, maps, o) {
  const out = new Map();
  if (!problems.length || !(sparring || []).length) return out;
  const CP = require('./card-pass');
  const hosts = sparring.slice().sort((a, b) => String(a.name || a.commander).localeCompare(String(b.name || b.commander))).slice(0, ELSEWHERE_DECKS);
  for (const p of problems) {
    const rs = maps.flatMap(m => [...(m.get(p.card) || m.get(String(p.card).split(' // ')[0]) || [])]);
    if (!rs.length || !rs.every(ONLY_UNSEEN)) continue;
    const entry = (snap.cards || []).find(c => c.name === p.card);
    if (!entry) continue;
    for (const host of hosts) {
      if ((host.cards || []).some(c => c.name === p.card && c.commander)) continue;
      const h = Object.assign({}, host, { cards: (host.cards || []).filter(c => c.name !== p.card).concat([Object.assign({}, entry, { commander: false, qty: 1 })]) });
      let ok = false;
      try {
        const r = CP.cardPassRecords(h, sparring.filter(s => s !== host), Object.assign({}, o && o.cardPass, { coverage: {}, only: new Set([p.card]) }));
        const covRs = r.coverage ? coverageRecords(h, r.coverage).get(p.card) : null;
        const own = r.records.get(p.card);
        ok = !(covRs && covRs.size) && !(own && [...own].some(x => plainReason(x, oracleOf(entry.row))));
      } catch (_) { ok = false; }
      if (ok) { out.set(p.card, host.commander || host.name); break; }
    }
  }
  return out;
}

/**
 * Effect coverage in the deck check (lib/playtest/card-pass.js `coverage`, engine2/sim/coverage.js): ON by default and
 * BLOCKING (Will, 8 Dec: the strict gate). Off only with o.coverage === false or PLAYTEST_DECK_COVERAGE=0. A card is also reported when a part of it never ran in its card
 * pass: an ability never set off or activated, an effect whose condition never held, a mode never chosen, an op that did
 * nothing. Its records start "not seen working: ".
 */
function coverageOn(o) { if (o && o.coverage === false) return false; if (o && o.coverage) return true; return process.env.PLAYTEST_DECK_COVERAGE !== '0'; }
/** The revision a cached check must carry: the engine's, marked when coverage was part of it. */
function revFor(o) { return engineRev() + (coverageOn(o) ? 'c2' : ''); }   // c2: a gap seen only here, in a card that works in another deck, does not block (16 Dec)
/** Coverage records: Map card name → Set reasons. */
function coverageRecords(snap, cov) {
  const sim = require('../../engine2/sim'), C = require('../../engine2/sim/coverage');
  const out = new Map();
  const defs = new Map(((sim.loadDeck(snap).unique) || []).filter(Boolean).map(d => [d.name, d]));
  for (const [name, sum] of cov) {
    const rs = C.records(defs.get(name), sum);
    if (rs.length) out.set(name, new Set(rs));
  }
  return out;
}

/** The cached check of an account's deck, when it is for this list and this engine: { ok, problems, checkedAt } or null. */
async function cachedCheck(db, accountId, deckId, hash, o) {
  const [rows] = await db.query(`SELECT list_hash, checked_at, engine_rev, problems, judged_at, swept_at FROM ${TABLE} WHERE account_id = ? AND deck_id = ? LIMIT 1`, [accountId, String(deckId)]);
  const r = rows[0];
  if (!r || r.list_hash !== hash || r.engine_rev !== revFor(o) || r.checked_at == null) return null;
  let problems = [];
  try { problems = JSON.parse(r.problems || '[]') || []; } catch (_) { problems = []; }
  return { ok: problems.length === 0, problems, checkedAt: Number(r.checked_at), cached: true };
}

/**
 * Check an account's deck, from the cache when it is fresh (same list hash and engine revision), else now; the result
 * is stored (a changed list also clears swept_at / judged_at: an edited deck is not judged any more) and its blocking
 * records go to the not-read worklist.
 * @returns {Promise<{ ok, problems: [{ card, reasons }], cached: boolean, ms: number, games?: number }>}
 */
async function checkDeck(db, o) {
  const { accountId, deck, snap } = o;
  const hash = listHash(deck);
  const t0 = Date.now();
  if (!o.force) {
    const c = await cachedCheck(db, accountId, deck.id, hash, o).catch(() => null);
    if (c) return Object.assign(c, { ms: Date.now() - t0 });
  }
  const sparring = o.sparring ? await o.sparring() : [];
  const res = checkSnapshot(snap, sparring, Object.assign({ seedFrom: hash }, o.sweep, coverageOn(o) ? { coverage: true } : {}));
  const now = Date.now();
  try {
    await db.query(`INSERT INTO ${TABLE} (account_id, deck_id, list_hash, checked_at, engine_rev, problems) VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE swept_at = IF(list_hash = VALUES(list_hash), swept_at, NULL), judged_at = IF(list_hash = VALUES(list_hash), judged_at, NULL),
        list_hash = VALUES(list_hash), checked_at = VALUES(checked_at), engine_rev = VALUES(engine_rev), problems = VALUES(problems)`,
    [accountId, String(deck.id), hash, now, revFor(o), JSON.stringify(res.problems)]);
  } catch (e) { console.warn('[playtest] could not store a deck check:', (e && e.message) || e); }
  if (res.raw.length && o.unread) { try { await o.unread(res.raw); } catch (_) { /* the worklist is best effort */ } }
  return { ok: res.ok, problems: res.problems, cached: false, ms: Date.now() - t0, games: res.games };
}

/** Problems as one plain message (a toast, a log line); the UI lists them card by card. */
function problemsText(problems) {
  const n = problems.length;
  return `${n} card${n === 1 ? '' : 's'} in this deck ${n === 1 ? "isn't" : "aren't"} playable by the rules engine yet: ` +
    problems.slice(0, 6).map(p => `${p.card} (${p.reasons[0]})`).join('; ') + (n > 6 ? `; and ${n - 6} more` : '') + '.';
}

module.exports = { waiveProven, coverageOn, coverageRecords, workedElsewhere, ONLY_UNSEEN, _setRev: r => { _rev = r; }, TABLE, DDL, ensureDeckChecksTable, listHash, engineRev, plainReason, clauseOf, staticRecords, sweepRecords, problemsOf, checkSnapshot, cachedCheck, checkDeck, problemsText, BENIGN, CAP, oracleOf, sentencesOf };
