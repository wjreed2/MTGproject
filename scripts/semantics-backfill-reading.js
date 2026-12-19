#!/usr/bin/env node
'use strict';
/**
 * Reading-check corrections: card data (card_semantics.ir_json) that contradicts the card's Oracle text, as found by
 * scripts/playtest-reading-check.js (engine2/fixtures/reading-flags.json). No LLM re-extraction: each correction is
 * either a class rule that rebuilds the field from the printed words the check quotes, or a hand-written patch for one
 * card (MANUAL below), reviewed against the card's Oracle text.
 *
 * Same contract as semantics-backfill-feedback.js: writes ir_json and bumps updated_at so `semantics:push` carries the
 * rows to prod; rows with status 'manual' are left alone; idempotent (a corrected card is no longer flagged, so a second
 * run changes nothing). Only the faces' abilities / keywords change, never provides / needs / anti, so the axes table
 * needs no resync.
 *
 * Class rules (each takes the field from the words the check quotes for THAT effect):
 *   amount            n becomes the printed number ("draw two cards" -> fixed 2)
 *   pump              pump.p / pump.t become the printed "+N/+N"
 *   duration          duration becomes eot / until_your_next_turn
 *   targets_count     n_targets becomes the printed count; up_to is set for "up to N target"
 *   modes_choose      modes.choose becomes the printed count ("one or both" 2, "one or more" / "any number" every mode)
 *   controller        the target filter's controller becomes you / opp
 *   who               target.who becomes the printed player
 *   keyword_unprinted a keyword the card only names in a sentence is taken off the face's keyword list
 * Everything else (target_lost, modes_count, unread_sentence, and any class flag the rule would get wrong) is a MANUAL
 * patch, or is listed at the end as left for review.
 *
 * Usage:
 *   node scripts/semantics-backfill-reading.js            # dry run: every change as before / after, nothing written
 *   node scripts/semantics-backfill-reading.js --card "Name"
 *   node scripts/semantics-backfill-reading.js --apply    # write (NOT run by the playtest agents: Will decides)
 */

const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const RC = require('./playtest-reading-check');

const APPLY = process.argv.includes('--apply');
const ONE = (() => { const i = process.argv.indexOf('--card'); return i >= 0 ? process.argv[i + 1] : null; })();

const WORD_N = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, twenty: 20 };
const num = w => { const s = String(w).toLowerCase(); return WORD_N[s] != null ? WORD_N[s] : (/^\d+$/.test(s) ? +s : null); };
const quoted = d => (/^"([^"]*)"/.exec(d) || [])[1] || '';

/** Class rules: (flag, effect, face) -> a note, or null when the rule cannot decide (the flag is then left for review). */
const RULES = {
  amount(w, e) {
    const q = quoted(w.detail), m = /(\w+) (?:additional )?(?:cards?|life|damage|\w+)?\s*$/.exec(q.replace(/ $/, ''));
    const word = (/\b(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|twenty|\d+)\b(?=\s+(?:additional |cards?|life|damage|$))/.exec(q) || /\bcreates? (\w+)/.exec(q) || m || [])[1];
    const n = num(word);
    if (n == null) return null;
    e.n = { kind: 'fixed', value: n };
    return `n -> fixed ${n} ("${q.trim()}")`;
  },
  pump(w, e) {
    const m = /"gets? ([+-]\d+)\/([+-]\d+)"/.exec(w.detail);
    if (!m || !e.pump) return null;
    e.pump.p = +m[1]; e.pump.t = +m[2];
    return `pump -> ${m[1]}/${m[2]}`;
  },
  duration(w, e) {
    const d = /^"until end of turn"/.test(w.detail) ? 'eot' : /^"until your next turn"/.test(w.detail) ? 'until_your_next_turn' : null;
    if (!d) return null;
    e.duration = d;
    return `duration -> ${d}`;
  },
  targets_count(w, e) {
    const m = /^"(up to )?(\w+) (?:other |another )?target"/.exec(w.detail);
    const n = m && num(m[2]);
    if (!m || n == null) return null;
    e.target = e.target || { who: 'any' };
    const notes = [];
    if (n > 1 && e.target.n_targets !== n) { e.target.n_targets = n; notes.push(`n_targets -> ${n}`); }
    if (n === 1 && e.target.n_targets == null) { e.target.n_targets = 1; notes.push('n_targets -> 1'); }
    if (m[1] && !e.target.up_to) { e.target.up_to = true; notes.push('up_to -> true'); }
    return notes.join(', ') || null;
  },
  modes_choose(w, e) {
    if (!e.modes || !Array.isArray(e.modes.options)) return null;
    const head = String(w.detail).toLowerCase();
    const n = /one or both/.test(head) ? 2 : /one or more|any number/.test(head) ? e.modes.options.length : null;
    if (n == null) return null;
    e.modes.choose = n;
    return `modes.choose -> ${n}`;
  },
  controller(w, e) {
    const m = /^"(you control|you don't control|an opponent controls|your opponents control|opponents control)"/.exec(w.detail);
    const f = e.target && e.target.object;
    if (!m || !f) return null;
    f.controller = m[1] === 'you control' ? 'you' : 'opp';
    return `target filter controller -> ${f.controller}`;
  },
  who(w, e) {
    const m = /^"(each opponent|each player|target opponent|target player) /.exec(w.detail);
    if (!m) return null;
    e.target = e.target || {};
    e.target.who = m[1].replace(' ', '_');
    if (/^target/.test(m[1])) e.target.n_targets = 1;
    return `target.who -> ${e.target.who}`;
  },
  keyword_unprinted(w, e, face) {
    const k = (/keyword (.+?), no line/.exec(w.detail) || [])[1];
    if (!k || !Array.isArray(face.keywords)) return null;
    const before = face.keywords.length;
    face.keywords = face.keywords.filter(x => !x || x.name !== k);
    return face.keywords.length < before ? `keyword ${k} taken off the face's keyword list (only named in a sentence)` : null;
  },
};

/** Flags the class rule gets wrong for one card, by card name: the flag is left for review with this reason. */
const SKIP = {};

/** Hand-written patches, by card name: (ir, row) -> [notes]. Each was checked against the card's Oracle text. */
const ab = (ir, test, f = 0) => ((ir.faces[f] || {}).abilities || []).find(a => test(String(a.text || ''), a));
const MANUAL = {
  // "{3}, {T}: Choose a counter on target permanent or player. Give that permanent or player another counter of that kind."
  'Animation Module': ir => {
    const a = ab(ir, t => /^\{3\}, \{T\}: Choose a counter/.test(t)), e = a && a.effects[0];
    if (!e || e.op !== 'put_counter' || (e.target && e.target.n_targets)) return [];
    e.target = { who: 'any', n_targets: 1, object: { types: ['permanent'], text: 'permanent or player' } };
    return ['put_counter: target -> one target permanent or player (the "or player" kept as filter words: no field for it)'];
  },
  // earthbend: "target land becomes a 0/0 creature" is one target; the change_type effect holds it, so the words move there
  'Bumi, Unleashed': ir => {
    const a = ab(ir, t => /earthbend 4/.test(t)); if (!a) return [];
    const ct = a.effects.find(e => e.op === 'change_type'), sp = a.effects.find(e => e.op === 'set_pt' && e.text);
    if (!ct || !sp) return [];
    ct.text = sp.text; delete sp.text;
    return ['earthbend: the words "target land becomes a 0/0 creature that\'s still a land" move from the set_pt (no target) to the change_type that holds the target land'];
  },
  // "{T}: Move a shield counter from this land onto target creature.": the remove half is this land's, the put half targets
  'Diamond City': ir => {
    const a = ab(ir, t => /Move a shield counter/.test(t)); if (!a) return [];
    const rm = a.effects.find(e => e.op === 'remove_counter'), put = a.effects.find(e => e.op === 'put_counter');
    if (!rm || !put || !/target creature/.test(rm.text || '')) return [];
    rm.text = 'Move a shield counter from this land'; put.text = 'onto target creature';
    return ['move a shield counter: the remove_counter keeps "from this land", the put_counter (which targets) gets "onto target creature"'];
  },
  // "{6}: Create a token that's a copy of target creature card exiled with this artifact, except it's a 6/6 green Dinosaur ..."
  'Dino DNA': ir => {
    const a = ab(ir, t => /^\{6\}: Create a token that's a copy/.test(t)), e = a && a.effects[0];
    if (!e || (e.target && e.target.n_targets)) return [];
    e.target = { who: 'you', n_targets: 1, object: { types: ['creature'], zone: 'exile', text: 'exiled with this artifact' } };
    return ['create_token: target -> one target creature card in exile "exiled with this artifact"'];
  },
  // "-2: Sacrifice a creature. When you do, Minsc & Boo deals X damage to any target ..."
  'Minsc & Boo, Timeless Heroes': ir => {
    const a = ab(ir, t => /Sacrifice a creature\. When you do/.test(t)), e = a && a.effects.find(x => x.op === 'damage');
    if (!e || (e.target && e.target.n_targets)) return [];
    e.target = { who: 'any', n_targets: 1 };
    return ['damage: "any target" -> n_targets 1'];
  },
  // the prevent_damage effect quoted the redirect's words too; the damage effect beside it holds the target
  'Nova Pentacle': ir => {
    const a = ab(ir, t => /next time a source of your choice/.test(t)), e = a && a.effects.find(x => x.op === 'prevent_damage');
    if (!e || !/target creature/.test(e.text || '')) return [];
    e.text = 'The next time a source of your choice would deal damage to you this turn';
    return ['prevent_damage: text -> "The next time a source of your choice would deal damage to you this turn" (the damage effect beside it has the redirect\'s words and the target)'];
  },
  // Reconfigure {3}: "Attach to target creature you control; or unattach from a creature." (written as an Equip's attach)
  'Ogre-Head Helm': ir => {
    const a = ab(ir, t => /^Reconfigure/.test(t)), e = a && a.effects.find(x => x.op === 'attach');
    if (!e || e.target) return [];
    e.target = { who: 'you', n_targets: 1, object: { types: ['creature'], controller: 'you' } };
    return ['reconfigure attach: target -> one target creature you control (as an Equip\'s attach)'];
  },
  // the modal's words lost the first bullet: they become the printed modes
  'Restoration Magic': (ir, row) => {
    const a = ir.faces[0].abilities.find(x => x.effects && x.effects[0] && x.effects[0].op === 'modal');
    const want = String(row.oracle_text || '').split('\n').filter(l => /^•/.test(l)).join('\n');
    if (!a || !want || a.text === want) return [];
    a.text = want;
    return ['modal ability text -> the three printed modes, each with its bullet'];
  },
  'Seize Opportunity': (ir, row) => {
    const a = ir.faces[0].abilities[0], e = a && a.effects[0];
    if (!e || e.op !== 'modal' || e.text === row.oracle_text) return [];
    a.text = e.text = row.oracle_text;
    return ['modal text -> the printed text, both modes with their bullets'];
  },
  // the power-defining ability was missing (written as Sima Yi's)
  Uchuulon: ir => {
    const f = ir.faces[0];
    if (f.abilities.some(a => a.effects && a.effects.some(e => e.op === 'set_pt'))) return [];
    f.abilities.unshift({ kind: 'static', layer: { layer: 7, sublayer: 'a' }, applies_to: { or_self: true }, effects: [{ op: 'set_pt', n: { kind: 'count', of: { sub: ['Crab', 'Ooze', 'Horror'], controller: 'you' } }, text: 'power is equal to the number of Crabs, Oozes, and/or Horrors you control' }], text: "Uchuulon's power is equal to the number of Crabs, Oozes, and/or Horrors you control." });
    return ['ability added: "Uchuulon\'s power is equal to the number of Crabs, Oozes, and/or Horrors you control." (as Sima Yi\'s)'];
  },
};

function walk(effs, fn) { for (const e of effs || []) { if (!e || typeof e !== 'object') continue; fn(e); for (const k of ['sub', 'then', 'else']) walk(e[k], fn); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk(Array.isArray(o) ? o : [o], fn); } }

/** Correct one card's data in place: { notes, left } */
function correct(row, ir) {
  const notes = [], left = [];
  if (MANUAL[row.name]) for (const n of MANUAL[row.name](ir, row) || []) notes.push(n);
  const faces = ir.faces || [];
  const res = RC.checkCard(row, ir);
  for (const w of res.wrong) {
    const skip = SKIP[row.name] && SKIP[row.name][w.code];
    if (skip) left.push(`${w.code}: ${w.detail} [left: ${skip}]`);
    const face = faces.find(f => (f.abilities || []).some(a => { let hit = false; walk(a.effects, x => { if (x === w.effect) hit = true; }); return hit; })) || faces[0];
    const rule = RULES[w.code];
    const note = !skip && rule && (w.effect || w.code === 'keyword_unprinted') ? rule(w, w.effect, face) : null;
    if (note) notes.push(`${w.code}: ${note}`);
  }
  for (const w of RC.checkCard(row, ir).wrong) left.push(`${w.code}: ${w.detail}`);
  return { notes, left };
}

/** The abilities and keywords of a face as lines, to print before / after. */
function lines(ir) {
  const out = [];
  (ir.faces || []).forEach((f, i) => {
    (f.abilities || []).forEach((a, j) => out.push(`f${i}a${j} ${JSON.stringify(a.effects)}`));
    out.push(`f${i} keywords ${JSON.stringify((f.keywords || []).map(k => k && k.name))}`);
  });
  return out;
}

(async () => {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: +(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'mtgproject', charset: 'utf8mb4',
  });
  const [rows] = await db.query(
    `SELECT o.oracle_id, o.name, o.oracle_text, o.faces_json, o.keywords_json, s.ir_json, s.status
       FROM scryfall_oracle_cards o JOIN card_semantics s ON s.oracle_id = o.oracle_id
      WHERE (o.legal_commander = 1 OR o.commander_legal = 1) AND o.type_line NOT LIKE 'Basic%' ${ONE ? 'AND o.name = ?' : ''}
      ORDER BY o.name`, ONE ? [ONE] : []);
  const now = Date.now();
  let flagged = 0, changed = 0, clean = 0;
  const leftAll = [];
  for (const row of rows) {
    const ir = typeof row.ir_json === 'string' ? JSON.parse(row.ir_json) : row.ir_json;
    if (!ir) continue;
    const first = RC.checkCard(row, ir);
    if (!first.wrong.length && !MANUAL[row.name]) continue;
    flagged++;
    if (row.status === 'manual') { leftAll.push(`${row.name}: status manual, hand-tuned rows are not changed`); continue; }
    const before = lines(ir);
    const { notes, left } = correct(row, ir);
    const after = lines(ir);
    const still = RC.checkCard(row, ir).wrong;
    if (!still.length) clean++;
    for (const l of left) leftAll.push(`${row.name}: ${l}`);
    if (!notes.length) continue;
    changed++;
    console.log(`\n== ${row.name}`);
    for (const n of notes) console.log(`   ${n}`);
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      if (before[i] === after[i]) continue;
      console.log(`   before ${before[i] || '(none)'}`);
      console.log(`   after  ${after[i] || '(none)'}`);
    }
    console.log(`   reading check after: ${still.length ? still.map(w => w.code).join(', ') : 'clean'}`);
    if (!APPLY) continue;
    await db.query('UPDATE card_semantics SET ir_json = ?, updated_at = ? WHERE oracle_id = ?', [JSON.stringify(ir), now, row.oracle_id]);
  }
  console.log(`\n${APPLY ? '' : 'dry run (nothing written; --apply writes): '}${flagged} flagged card(s), ${changed} ${APPLY ? 'changed' : 'would change'}, ${clean} clean after the change.`);
  if (leftAll.length) {
    // grouped by the check's code: these have no class rule here (the new P42 rules' flags) or need a person's reading
    const by = {};
    for (const l of leftAll) { const code = (/: ([a-z_]+): /.exec(l.replace(/^Summon: /, '')) || [])[1] || (/status manual/.test(l) ? 'status manual' : 'other'); (by[code] = by[code] || []).push(l); }
    console.log(`\nLeft for review: ${leftAll.length} flag(s) on cards this script does not correct, by the check's code:`);
    for (const [code, ls] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) { console.log(`\n-- ${code} (${ls.length})`); for (const l of ls) console.log('   ' + l); }
  }
  await db.end();
})().catch(e => { console.error(e); process.exit(1); });
