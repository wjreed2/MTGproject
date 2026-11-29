/**
 * Plain-text decklist for a shared deck, read by other apps that import a deck
 * from its share link (the tabletop's "Import deck" box takes a /d/<token> link).
 *
 * MTGA format, same as the Tabletop Simulator export in js/deck-export.js:
 *   Commander / Deck / Sideboard sections, "1 Name (SET) 123" lines.
 * Set + collector number keep the printing the owner chose; a card without
 * both falls back to a name-only line. The maybeboard and planned adds/cuts
 * are not part of the playable deck, so they are left out. The match
 * sideboard is included only while the owner has it turned on.
 */

function _cardLine(card) {
  const qty = Math.max(1, Math.floor(Number(card?.qty) || 1));
  const name = String(card?.name || '').replace(/[\r\n]+/g, ' ').trim();
  if (!name) return null;
  const set = String(card?.set || '').trim().toUpperCase();
  const num = String(card?.number || '').trim();
  const printing = /^[A-Z0-9]{2,6}$/.test(set) && /^[^\s()[\]]{1,12}$/.test(num) ? ` (${set}) ${num}` : '';
  return `${qty} ${name}${printing}`;
}

/**
 * @param {object} deck  deck JSON (decks.data): name, commander, sideboard, sideboardEnabled
 * @param {object[]} cards mainboard cards (deck_cards rows, or deck.cards)
 * @returns {string}
 */
function buildDecklistText(deck, cards) {
  const main = Array.isArray(cards) ? cards.filter(c => c && c.name) : [];
  let commanders = main.filter(c => c.isCommander);
  // Older decks name the commander on the deck but never flagged the card.
  if (!commanders.length && deck?.commander) {
    const want = String(deck.commander).trim().toLowerCase();
    const hit = main.find(c => String(c.name || '').trim().toLowerCase() === want);
    if (hit) commanders = [hit];
  }
  const cmdSet = new Set(commanders);
  const rest = main.filter(c => !cmdSet.has(c));
  const side = deck?.sideboardEnabled && Array.isArray(deck?.sideboard)
    ? deck.sideboard.filter(c => c && c.name)
    : [];

  const lines = [];
  const section = (label, list) => {
    const out = list.map(_cardLine).filter(Boolean);
    if (!out.length) return;
    if (lines.length) lines.push('');
    lines.push(label, ...out);
  };
  section('Commander', commanders);
  section('Deck', rest);
  section('Sideboard', side);
  return lines.join('\n');
}

module.exports = { buildDecklistText };
