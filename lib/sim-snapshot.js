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
/**
 * A reversible printing (Secret Lair and the like) is named "Hallowed Fountain // Hallowed Fountain" by Scryfall, with
 * the same card on both sides; the oracle catalogue knows it as "Hallowed Fountain". Such a name means the single card.
 */
function cardName(n) {
  const parts = String(n || '').split(' // ');
  return parts.length > 1 && parts.every(p => p.trim() === parts[0].trim()) ? parts[0].trim() : n;
}

async function snapshotDeck(db, deck) {
  const commander = cardName(deck.commander);
  // a second commander (partners, a Background, Friends forever, 903.3c): flagged too, so the engine pairs them (engine2/sim/run.js loadDeck)
  const commander2 = deck.commander2 && cardName(deck.commander2) !== commander ? cardName(deck.commander2) : null;
  const entries = [{ name: commander, qty: 1, commander: true }, ...(commander2 ? [{ name: commander2, qty: 1, commander: true }] : []),
    ...deck.cards.filter(c => cardName(c.name) !== commander && cardName(c.name) !== commander2).map(c => ({ name: cardName(c.name), qty: c.qty || 1 }))];
  const names = [...new Set(entries.map(e => e.name))];
  const [rows] = await db.query(
    `SELECT ${ROW_COLS.map(c => 'o.' + c).join(', ')}, s.ir_json, s.status
       FROM scryfall_oracle_cards o LEFT JOIN card_semantics s ON s.oracle_id = o.oracle_id
      WHERE o.name IN (?)`, [names]);
  // Several oracle rows can share a name (tokens, art cards); prefer a real card, then the one with an IR.
  // (An art-series row named "Clearwater Pathway" once stood in for the land, so the deck never played it.)
  const junk = r => /^(art_series|token|double_faced_token|emblem|vanguard|scheme|planar|front_card)$/i.test(String(r.layout || ''));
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
    // The faces' oracle text too: the deck check quotes a back face's own words.
    row.faces_json = Array.isArray(row.faces_json) ? row.faces_json.map(f => ({ name: f.name, power: f.power, toughness: f.toughness, loyalty: f.loyalty, defense: f.defense, oracle_text: f.oracle_text })) : null;
    let ir = null;
    if (r.ir_json) { ir = JSON.parse(r.ir_json); delete ir._prov; } else missing.push(e.name);
    cards.push({ ...e, row, ir });
  }
  // trip3 (meld, 701.42): a card that says "… meld them into <name>" carries the melded card's row and IR (entry.meld), which the
  // sim builds when the pair melds (engine2/sim/cards.js buildDef meldEntry)
  { const want = new Map();
    for (const c of cards) { const m = c.row && /\bmeld them into ([^.]+?)\./i.exec(String(c.row.oracle_text || '')); if (m) want.set(c, m[1].trim()); }
    if (want.size) {
      const [mr] = await db.query(
        `SELECT ${ROW_COLS.map(c => 'o.' + c).join(', ')}, s.ir_json, s.status
           FROM scryfall_oracle_cards o LEFT JOIN card_semantics s ON s.oracle_id = o.oracle_id
          WHERE o.name IN (?)`, [[...new Set(want.values())]]);
      for (const [c, nm] of want) { const r = mr.find(x => x.name === nm && x.ir_json); if (!r) continue;
        const row = {}; for (const k of ROW_COLS) row[k] = parseMaybe(r[k]);
        const ir = JSON.parse(r.ir_json); delete ir._prov;
        c.meld = { name: nm, row, ir }; } } }
  // c5 (Garth One-Eye): a card whose ability makes copies of cards it names ("Choose a card name that hasn't been chosen from among
  // Disenchant, Braingeyser, …") carries those cards' rows and IR (entry.named), which the sim builds as the copy is created
  // (engine2/sim/cards.js buildDef namedEntries)
  { const want = new Map();
    for (const c of cards) { const m = c.row && /\bchoose a card name that hasn'?t been chosen from among ([^.]+)\./i.exec(String(c.row.oracle_text || '')); if (m) want.set(c, m[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(Boolean)); }
    if (want.size) {
      const [nr] = await db.query(
        `SELECT ${ROW_COLS.map(c => 'o.' + c).join(', ')}, s.ir_json, s.status
           FROM scryfall_oracle_cards o LEFT JOIN card_semantics s ON s.oracle_id = o.oracle_id
          WHERE o.name IN (?)`, [[...new Set([].concat(...want.values()))]]);
      for (const [c, names] of want) {
        c.named = names.map(nm => { const r = nr.find(x => x.name === nm && x.ir_json); if (!r) return null;
          const row = {}; for (const k of ROW_COLS) row[k] = parseMaybe(r[k]);
          const ir = JSON.parse(r.ir_json); delete ir._prov; return { name: nm, row, ir }; }).filter(Boolean); } } }
  return { name: deck.name, commander, ...(commander2 ? { commander2 } : {}), source: deck.source, cards, missing_ir: missing };
}

module.exports = { cardName, snapshotDeck, ROW_COLS };
