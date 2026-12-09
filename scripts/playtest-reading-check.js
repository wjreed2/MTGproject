#!/usr/bin/env node
'use strict';
// The reading check (docs/30-playtest-vs-ai.md, "Reading check"): is a card's data a faithful reading of its printed text?
//
// The card data (card_semantics.ir_json, docs/engine2-ir-spec.md) was written by a model from each card's Oracle text
// and validated for shape, identity, keywords and vocabulary (engine2/validator.js). Nothing compared its details with
// the text. This does, deterministically, for every Commander-legal card, effect by effect, where an effect carries
// its own words (`text`) or is the only effect of its ability:
//
//   WRONG (the data contradicts the text; the card cannot count as verified until it is corrected):
//     modes_count        the number of bullets is not the number of modes in the data
//     modes_choose       "choose two" / "choose one or both" against modes.choose
//     targets_count      "two target …", "up to two target …" against target.n_targets / target.up_to
//     target_lost        the words say "target …" and the data targets nothing (or applies to all)
//     who                "each opponent draws" / "target player discards" … against target.who
//     controller         "target creature you control" / "… an opponent controls" against the filter's controller
//     amount             "draw two cards", "deals 3 damage", "gain 4 life", "create two …" against n
//     pump               "gets +2/+2" against pump.p / pump.t
//     duration           "until end of turn" / "until your next turn" against duration
//     unread_sentence    a sentence of the card that no ability, effect, cost or restriction in the data quotes
//
//   NO FIELD (the text says something the data has no place for, so the engine can only get it from the words; these
//   are counted, not held against the card: they are the work list for the part readers, engine2/sim/read/):
//     optional           "you may …"
//     modes_up_to        "choose up to one —"
//     filter_text        a target filter with a free-text qualifier ("nonland", "with flying", …)
//
//   node scripts/playtest-reading-check.js [--write] [--sample N] [--code <code>] [--card "Name"] [--top N]
//     --write    write engine2/fixtures/reading-flags.json (the WRONG flags by card; scripts/playtest-card-lock.js
//                reads it: a flagged card is never "verified")
//     --sample   print N example cards per code (default 4); --code limits the examples to one code
//     --card     print everything found on one card
//     --top      only the N most played cards (edhrec_rank)
// Read-only on the database.

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'engine2', 'fixtures', 'reading-flags.json');

const args = process.argv.slice(2);
const has = n => args.includes('--' + n);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };

const WORD_N = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, twenty: 20 };
const NUM = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|twenty|\\d+|x)';
const num = w => { const s = String(w).toLowerCase(); return s === 'x' ? 'X' : (WORD_N[s] != null ? WORD_N[s] : (/^\d+$/.test(s) ? +s : null)); };
const norm = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9+\-/{}' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const parse = v => { if (v == null) return null; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (_) { return null; } };

/** A text's sentences, verbatim: split at line breaks and sentence ends, not inside quotes or reminder text. */
function sentencesOf(text) {
  const out = [];
  for (const line of String(text || '').split(/\n+/)) {
    let cur = '', depth = 0, quote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]; cur += ch;
      if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === '"' || ch === '“' || ch === '”') quote = !quote;
      else if (/[.!?]/.test(ch) && !depth && !quote && (i === line.length - 1 || line[i + 1] === ' ')) { out.push(cur.trim()); cur = ''; }
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out.map(s => s.replace(/\([^)]*\)/g, '').trim()).filter(Boolean);
}

const CONTAINERS = new Set(['modal', 'branch', 'repeat_for_each']);
/** Every effect under a list, with its depth. */
function deep(effs, out = [], d = 0) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    out.push(e);
    for (const k of ['sub', 'then', 'else']) if (Array.isArray(e[k])) deep(e[k], out, d + 1);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) deep(Array.isArray(o) ? o : [o], out, d + 1);
  }
  return out;
}
/** A quoted ability inside the words ("… has '{T}: Draw a card'") is another ability's text: taken out before reading. */
const unquote = t => String(t || '').replace(/"[^"]*"/g, ' ').replace(/“[^”]*”/g, ' ');

/** Check one face: { wrong: [{code, detail}], nofield: [{code, detail}] }. */
function checkFace(face, oracle, kwNames) {
  const wrong = [], nofield = []; let effects = 0, worded = 0;
  const W = (code, detail) => wrong.push({ code, detail: String(detail).slice(0, 200) });
  const NF = (code, detail) => nofield.push({ code, detail: String(detail).slice(0, 120) });
  const blobParts = [];
  const abilities = Array.isArray(face.abilities) ? face.abilities : [];
  for (const a of abilities) {
    if (!a) continue;
    blobParts.push(a.text || '');
    if (a.cost_text) blobParts.push(a.cost_text);
    const all = deep(a.effects);
    for (const e of all) { blobParts.push(e.text || ''); if (e.condition && e.condition.text) blobParts.push(e.condition.text); if (e.token && e.token.abilities_text) blobParts.push(e.token.abilities_text); }
    const leaves = all.filter(e => !CONTAINERS.has(e.op));
    const atext = String(a.text || '');
    const textUses = new Map(); for (const e of all) if (e.text) textUses.set(e.text, (textUses.get(e.text) || 0) + 1);

    for (const e of all) {
      // the words this effect is read from: its own, else its ability's when it is the ability's only effect
      const own = e.text ? String(e.text) : (leaves.length === 1 && !CONTAINERS.has(e.op) && all.length === 1 ? atext : '');
      const t = unquote(own), tl = t.toLowerCase();
      if (!CONTAINERS.has(e.op)) { effects++; if (t) worded++; }

      if (e.op === 'modal' && e.modes && Array.isArray(e.modes.options)) {
        const src = unquote(e.text || atext);
        const bullets = (src.match(/•/g) || []).length;
        if (bullets && bullets !== e.modes.options.length) W('modes_count', `${bullets} bullets, ${e.modes.options.length} modes in the data: ${src.slice(0, 90)}`);
        const head = src.split('•')[0].toLowerCase();
        const up = /choose up to (one|two|three|four)\b/.exec(head);
        if (up) NF('modes_up_to', head.trim().slice(-60));
        let want = null;
        if (up) want = num(up[1]);
        else if (/choose one or both/.test(head)) want = 2;
        else if (/choose (one or more|any number)/.test(head)) want = e.modes.options.length;
        else if (!/\binstead\b/.test(head)) { const m = /choose (one|two|three|four)\b(?! or)/.exec(head); if (m) want = num(m[1]); }
        if (want != null && bullets && e.modes.choose !== want) W('modes_choose', `"${head.trim().slice(-50)}" but choose is ${e.modes.choose}`);
        continue;
      }
      if (!t || CONTAINERS.has(e.op)) continue;
      // words shared by several effects describe more than this one; an ability's words also describe its trigger and cost
      const shared = !!e.text && textUses.get(e.text) > 1, ownWords = !!e.text && !shared;

      if (/\byou may\b/.test(tl)) NF('optional', (/\byou may [a-z ]{0,40}/.exec(tl) || [''])[0]);
      const tg = e.target || null, f = (tg && tg.object) || null;
      if (f && f.text) NF('filter_text', String(f.text).toLowerCase().trim());

      // targets
      const multi = new RegExp('\\b(up to )?' + NUM + ' (?:other |another )?target\\b').exec(tl);
      const anyTarget = /\btarget\b/.test(tl);
      if (multi && tg) {
        const n = num(multi[2]);
        const have = tg.n_targets == null ? 1 : tg.n_targets;
        if (typeof n === 'number' && n > 1 && have !== n) W('targets_count', `"${multi[0]}" but n_targets is ${tg.n_targets == null ? 'not set' : tg.n_targets}: ${t.slice(0, 80)}`);
        if (multi[1] && !tg.up_to) W('targets_count', `"${multi[0]}" but up_to is not set: ${t.slice(0, 80)}`);
      }
      if (anyTarget && !shared && !/\b(that|the|those|chosen|each|new|other) targets?\b/.test(tl) && !/\btargets\b/.test(tl)) {
        const targets = tg && (/^target_/.test(tg.who || '') || (f && !f.all) || tg.n_targets);
        if (!targets) W('target_lost', `the words target something, the data ${tg ? (f && f.all ? 'applies to all' : 'has no target object') : 'has no target'}: ${t.slice(0, 90)}`);
      }

      // who the effect is done to
      if (['draw', 'discard', 'mill', 'lose_life', 'gain_life', 'sacrifice_forced'].includes(e.op)) {
        const m = /^(?:then )?(each opponent|each player|target opponent|target player)\b(?! may| who| chooses)/.exec(tl.trim());
        if (m && !shared) {
          const want = m[1].replace(' ', '_'), got = (tg && tg.who) || 'you';
          if (got !== want) W('who', `"${m[1]} …" but who is ${got}: ${t.slice(0, 80)}`);
        }
      }

      // whose permanents
      if (f && ownWords && !/\b(whenever|when|if|for each|as long as|unless|where x)\b/.test(tl)) {
        const m = /\b(?:target|each|all)\b[^.,;:]{0,60}?\b(you control|you don't control|an opponent controls|your opponents control|opponents control)\b/.exec(tl);
        const kinds = new Set((tl.match(/you don't control|an opponent controls|your opponents control|opponents control|you control/g) || []).map(x => x === 'you control' ? 'you' : 'opp'));
        if (m && kinds.size === 1) {
          const want = [...kinds][0], got = f.controller || null;
          if (got && got !== 'any' && got !== want) W('controller', `"${m[1]}" but the filter's controller is ${got}: ${t.slice(0, 80)}`);
          else if (!got || got === 'any') W('controller', `"${m[1]}" but the filter has no controller: ${t.slice(0, 80)}`);
        }
      }

      // how many / how much
      const AMOUNT = {
        draw: new RegExp('\\bdraws? ' + NUM + ' (?:additional )?cards?\\b'), mill: new RegExp('\\bmills? ' + NUM + ' cards?\\b'),
        scry: new RegExp('\\bscry ' + NUM + '\\b'), surveil: new RegExp('\\bsurveil ' + NUM + '\\b'),
        gain_life: new RegExp('\\bgains? ' + NUM + ' life\\b'), lose_life: new RegExp('\\bloses? ' + NUM + ' life\\b'),
        damage: new RegExp('\\bdeals? ' + NUM + ' damage\\b'), discard: new RegExp('\\bdiscards? ' + NUM + ' cards?\\b'),
        create_token: new RegExp('\\bcreates? ' + NUM + ' (?!number)'),
      }[e.op];
      if (AMOUNT) {
        const hits = tl.match(new RegExp(AMOUNT.source, 'g')) || [];
        const m = AMOUNT.exec(tl);
        if (m && hits.length === 1 && !shared && !(e.op === 'create_token' && /\bx\/x\b/.test(tl))) {
          const want = num(m[1]), n = e.n || null;
          const fixed = n && n.kind === 'fixed' ? n.value : (n == null ? 1 : null);
          if (typeof want === 'number' && fixed != null && fixed !== want) W('amount', `"${m[0]}" but n is ${n ? n.value : 'not set (one)'}: ${t.slice(0, 80)}`);
          else if (typeof want === 'number' && n && n.kind !== 'fixed' && !/\bfor each\b|\bequal to\b|\bplus\b|\btimes\b|\bthat many\b|\btwice\b/.test(tl)) W('amount', `"${m[0]}" but n is not a fixed number (${n.kind}): ${t.slice(0, 80)}`);
          else if (want === 'X' && n && n.kind === 'fixed') W('amount', `"${m[0]}" but n is fixed at ${n.value}: ${t.slice(0, 80)}`);
        }
      }
      if (e.op === 'pump' && e.pump) {
        const hits = tl.match(/gets? [+-](?:\d+|x)\/[+-](?:\d+|x)/g) || [];
        const m = /gets? ([+-]\d+)\/([+-]\d+)/.exec(tl);
        if (m && hits.length === 1 && (+m[1] !== e.pump.p || +m[2] !== e.pump.t)) W('pump', `"${m[0]}" but pump is ${e.pump.p}/${e.pump.t}`);
      }

      // how long
      if (e.duration) {
        if (/until end of turn/.test(tl) && !shared && !/until your next turn|for as long as|as long as/.test(tl) && e.duration !== 'eot') W('duration', `"until end of turn" but duration is ${e.duration}: ${t.slice(0, 80)}`);
        if (/until your next turn/.test(tl) && e.duration !== 'until_your_next_turn') W('duration', `"until your next turn" but duration is ${e.duration}: ${t.slice(0, 80)}`);
      } else if (/until your next turn/.test(tl) && ['pump', 'grant_keyword', 'grant_ability', 'gain_control', 'restriction', 'set_pt'].includes(e.op)) W('duration', `"until your next turn" but no duration: ${t.slice(0, 80)}`);
    }
  }
  for (const r of face.restrictions || []) blobParts.push((r && r.text) || '');
  for (const k of ['additional', 'alternative']) for (const c of ((face.costs || {})[k]) || []) blobParts.push((c && (c.text || c.cost_text || c.name)) || '', JSON.stringify(c || ''));
  if (face.cdf) blobParts.push(typeof face.cdf === 'string' ? face.cdf : (face.cdf.text || JSON.stringify(face.cdf)));
  for (const k of face.keywords || []) blobParts.push(`${k.name} ${k.param || ''}`);

  // every sentence of the card is quoted somewhere in the data
  const blob = norm(blobParts.join(' \n '));
  const kws = [...new Set([...(kwNames || []), ...((face.keywords || []).map(k => k && k.name).filter(Boolean))].map(k => String(k).toLowerCase()))];
  for (const line of String(oracle || '').split(/\n+/)) {
    const bare = line.replace(/\([^)]*\)/g, '').trim();
    if (!bare) continue;
    const bl = bare.toLowerCase();
    // a keyword line: "Flying, vigilance", "Equip {2}", "Ward—Pay 2 life.", "Flashback {2}{U}"
    if (kws.some(k => bl === k || bl.startsWith(k + ' ') || bl.startsWith(k + ',') || bl.startsWith(k + '—') || bl.startsWith(k + ' —') || bl.startsWith(k + ';'))) continue;
    for (const s of sentencesOf(bare)) {
      const ns = norm(s);
      if (ns.length < 12) continue;
      if (blob.includes(ns)) continue;
      // quoted piecewise: at least 80% of its words, in runs of four, appear in the data
      const ws = ns.split(' '); let hit = 0, tot = 0;
      for (let i = 0; i + 4 <= ws.length; i++) { tot++; if (blob.includes(ws.slice(i, i + 4).join(' '))) hit++; }
      if (tot && hit / tot >= 0.8) continue;
      W('unread_sentence', s);
    }
  }
  return { wrong, nofield, effects, worded };
}

function checkCard(row, ir) {
  const faces = Array.isArray(ir && ir.faces) ? ir.faces : [];
  const rowFaces = parse(row.faces_json) || [];
  const kw = parse(row.keywords_json) || [];
  const wrong = [], nofield = []; let effects = 0, worded = 0;
  faces.forEach((face, i) => {
    let oracle = row.oracle_text || '';
    if (faces.length > 1 || !oracle) {
      const rf = rowFaces.find(f => f && face.face_name && f.name === face.face_name) || rowFaces[i];
      if (rf && rf.oracle_text != null) oracle = rf.oracle_text; else if (faces.length > 1) oracle = '';
    }
    const r = checkFace(face, oracle, kw);
    wrong.push(...r.wrong); nofield.push(...r.nofield); effects += r.effects; worded += r.worded;
  });
  return { wrong, nofield, effects, worded };
}

async function main() {
  require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
  const db = await require('mysql2/promise').createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: +process.env.DB_PORT || 3306, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  const one = opt('card');
  const [rows] = await db.query(
    `SELECT o.name, o.oracle_text, o.faces_json, o.keywords_json, o.edhrec_rank, s.ir_json
       FROM scryfall_oracle_cards o JOIN card_semantics s ON s.oracle_id = o.oracle_id
      WHERE (o.legal_commander = 1 OR o.commander_legal = 1) AND o.type_line NOT LIKE 'Basic%' ${one ? 'AND o.name = ?' : ''}
      ORDER BY o.name`, one ? [one] : []);
  await db.end();
  const top = +opt('top', 0);
  const cards = {}, counts = {}, nf = {}, nfCards = {}, examples = {}, filterText = new Map();
  let n = 0, flagged = 0, topN = 0, topFlagged = 0, effects = 0, worded = 0, fully = 0;
  for (const row of rows) {
    const rank = row.edhrec_rank || 99999;
    if (top && rank > top) continue;
    const ir = parse(row.ir_json); if (!ir) continue;
    n++; const isTop = rank <= 5000; if (isTop) topN++;
    let r; try { r = checkCard(row, ir); } catch (e) { r = { wrong: [{ code: 'check_failed', detail: String(e.message).slice(0, 120) }], nofield: [] }; }
    if (one) { console.log(JSON.stringify(r, null, 1)); return; }
    effects += r.effects || 0; worded += r.worded || 0; if ((r.effects || 0) === (r.worded || 0)) fully++;
    if (r.wrong.length) {
      flagged++; if (isTop) topFlagged++;
      cards[row.name] = r.wrong;
      for (const c of new Set(r.wrong.map(w => w.code))) { counts[c] = (counts[c] || 0) + 1; (examples[c] = examples[c] || []).push({ name: row.name, rank, detail: r.wrong.find(w => w.code === c).detail }); }
    }
    for (const c of new Set(r.nofield.map(w => w.code))) nfCards[c] = (nfCards[c] || 0) + 1;
    for (const w of r.nofield) { nf[w.code] = (nf[w.code] || 0) + 1; if (w.code === 'filter_text') filterText.set(w.detail, (filterText.get(w.detail) || 0) + 1); }
  }
  console.log(`${n} cards read${top ? ' (the ' + top + ' most played)' : ''}; ${flagged} have data that contradicts or misses their text (${topFlagged} of the ${topN} most-played 5,000)`);
  console.log(`reach of the check: ${worded} of ${effects} effects carry words of their own to compare (${Math.round(100 * worded / Math.max(1, effects))}%); on ${fully} cards every effect does. An effect without its own words is only covered by the sentence check, so a card not listed is NOT proven faithful.`);
  console.log('WRONG, by cards:');
  const sample = +opt('sample', 4), only = opt('code');
  for (const [c, k] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(k).padStart(6)}  ${c}`);
    if (only && only !== c) continue;
    for (const x of examples[c].sort((a, b) => a.rank - b.rank).slice(0, only ? Math.max(sample, 25) : sample)) console.log(`            ${x.name}: ${x.detail}`);
  }
  console.log('NO FIELD for it in the data (the engine reads the words), by cards / by uses:');
  for (const c of Object.keys(nf).sort((a, b) => nf[b] - nf[a])) console.log(`  ${String(nfCards[c]).padStart(6)} / ${String(nf[c]).padStart(6)}  ${c}`);
  console.log(`  filter qualifiers kept as free text: ${filterText.size} distinct; the most common: ` + [...filterText].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([t, k]) => `${t} (${k})`).join('; '));
  if (has('write')) {
    const sorted = {}; for (const k of Object.keys(cards).sort()) sorted[k] = cards[k].map(w => `${w.code}: ${w.detail}`);
    fs.writeFileSync(OUT, JSON.stringify({ note: 'Reading check (scripts/playtest-reading-check.js): cards whose data contradicts or misses their printed text. A card listed here is never "verified" by scripts/playtest-card-lock.js. Regenerate after card data is corrected.', read: n, flagged, effects, effects_compared: worded, cards_fully_compared: fully, counts, cards: sorted }, null, 0).replace(/\],"/g, '],\n"') + '\n');
    console.log(`written: ${OUT}`);
  }
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { checkCard, checkFace, sentencesOf };
