'use strict';
/**
 * A deck list + its CardIRs as one self-contained sim snapshot ({ name, commander, cards: [{ name, qty,
 * commander?, row, ir }], missing_ir }), the shape engine2/sim and engine2/live take.
 *
 * Read-only against the DB (scryfall_oracle_cards + card_semantics). `db` is anything with mysql2's
 * promise `query` (a connection or a pool). Used by scripts/sim-snapshot-deck.js (fixtures) and the
 * playtest pod (lib/playtest).
 */

const ROW_COLS = ['oracle_id', 'name', 'type_line', 'oracle_text', 'mana_cost', 'cmc', 'power', 'toughness',
  'loyalty', 'keywords_json', 'layout', 'produced_mana_json', 'color_identity_json', 'faces_json'];

const parseMaybe = v => { if (v == null || typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return v; } };

/**
 * @param {object} db   mysql2/promise connection or pool
 * @param {{ name, commander, source?, cards: [{ name, qty }] }} deck
 */
async function snapshotDeck(db, deck) {
  const entries = [{ name: deck.commander, qty: 1, commander: true },
    ...deck.cards.filter(c => c.name !== deck.commander).map(c => ({ name: c.name, qty: c.qty || 1 }))];
  const names = [...new Set(entries.map(e => e.name))];
  const [rows] = await db.query(
    `SELECT ${ROW_COLS.map(c => 'o.' + c).join(', ')}, s.ir_json, s.status
       FROM scryfall_oracle_cards o LEFT JOIN card_semantics s ON s.oracle_id = o.oracle_id
      WHERE o.name IN (?)`, [names]);
  // Several oracle rows can share a name (tokens, art cards); prefer a real card, then the one with an IR.
  // (An art-series row named "Clearwater Pathway" once stood in for the land, so the deck never played it.)
  const junk = r => /^(art_series|token|double_faced_token|emblem|vanguard|scheme|planar)$/i.test(String(r.layout || ''));
  const byName = new Map();
  const keep = (key, r) => {
    const cur = byName.get(key);
    if (!cur || (junk(cur) && !junk(r)) || (junk(cur) === junk(r) && r.ir_json && !cur.ir_json)) byName.set(key, r);
  };
  for (const r of rows) keep(r.name, r);
  // Decklists name a double-faced card by its front face; the oracle row is "Front // Back".
  for (const name of names.filter(n => !byName.has(n) || !byName.get(n).ir_json || junk(byName.get(n)))) {
    const [more] = await db.query(
      `SELECT ${ROW_COLS.map(c => 'o.' + c).join(', ')}, s.ir_json, s.status
         FROM scryfall_oracle_cards o LEFT JOIN card_semantics s ON s.oracle_id = o.oracle_id
        WHERE o.name LIKE ?`, [name.replace(/[%_\\]/g, '\\$&') + ' // %']);
    for (const r of more) keep(name, r);
  }
  const cards = [], missing = [];
  for (const e of entries) {
    const r = byName.get(e.name);
    if (!r) { missing.push(e.name); cards.push({ ...e, row: null, ir: null }); continue; }
    const row = {};
    for (const c of ROW_COLS) row[c] = parseMaybe(r[c]);
    // Faces: only what the sim reads (a double-faced creature's power, toughness, loyalty and a battle's
    // defense live here; scripts/backfill-face-stats.js fills them for rows imported before they were stored).
    row.faces_json = Array.isArray(row.faces_json) ? row.faces_json.map(f => ({ name: f.name, power: f.power, toughness: f.toughness, loyalty: f.loyalty, defense: f.defense })) : null;
    let ir = null;
    if (r.ir_json) { ir = JSON.parse(r.ir_json); delete ir._prov; } else missing.push(e.name);
    cards.push({ ...e, row, ir });
  }
  return { name: deck.name, commander: deck.commander, source: deck.source, cards, missing_ir: missing };
}

module.exports = { snapshotDeck, ROW_COLS };
