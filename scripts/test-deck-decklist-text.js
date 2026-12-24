#!/usr/bin/env node
/* Decklist text served at GET /api/decks/link/:token/decklist (read by the tabletop's deck import). */
const assert = require('assert');
const path = require('path');
const { buildDecklistText } = require(path.join(__dirname, '..', 'lib', 'deck-decklist-text.js'));

let n = 0;
function t(name, fn) { fn(); n++; console.log('  ok ' + name); }

t('commander, deck and printings', () => {
  const text = buildDecklistText({ name: 'X' }, [
    { name: 'Atraxa, Praetors\' Voice', qty: 1, set: 'c16', number: '28', isCommander: true },
    { name: 'Sol Ring', qty: 1, set: 'cmm', number: '410' },
    { name: 'Forest', qty: 12 },
  ]);
  assert.strictEqual(text, [
    'Commander', '1 Atraxa, Praetors\' Voice (C16) 28', '',
    'Deck', '1 Sol Ring (CMM) 410', '12 Forest',
  ].join('\n'));
});

t('commander found by deck.commander when the card is not flagged', () => {
  const text = buildDecklistText({ commander: 'Krenko, Mob Boss' }, [
    { name: 'Goblin Guide', qty: 1 }, { name: 'Krenko, Mob Boss', qty: 1 },
  ]);
  assert.ok(text.startsWith('Commander\n1 Krenko, Mob Boss\n\nDeck\n1 Goblin Guide'));
});

t('double-faced names kept whole; bad printings dropped to name-only', () => {
  const text = buildDecklistText({}, [
    { name: 'Delver of Secrets // Insectile Aberration', qty: 1, set: 'isd', number: '51' },
    { name: 'Odd', qty: 1, set: 'way too long', number: '1' },
    { name: 'Odd Num', qty: 1, set: 'lea', number: '1 2' },
  ]);
  assert.ok(text.includes('1 Delver of Secrets // Insectile Aberration (ISD) 51'));
  assert.ok(text.includes('\n1 Odd\n'));
  assert.ok(text.endsWith('\n1 Odd Num'));
});

t('sideboard only while enabled; maybeboard never', () => {
  const deck = { sideboard: [{ name: 'Pyroblast', qty: 2 }], maybeboard: [{ name: 'Maybe', qty: 1 }] };
  const cards = [{ name: 'Island', qty: 1 }];
  assert.ok(!buildDecklistText(deck, cards).includes('Pyroblast'));
  const on = buildDecklistText({ ...deck, sideboardEnabled: true }, cards);
  assert.ok(on.endsWith('Sideboard\n2 Pyroblast'));
  assert.ok(!on.includes('Maybe'));
});

t('newlines in a name cannot inject lines; empty deck is empty text', () => {
  const text = buildDecklistText({}, [{ name: 'A\nSideboard\n4 B', qty: 1 }]);
  assert.strictEqual(text.split('\n').length, 2);
  assert.strictEqual(buildDecklistText({}, []), '');
});

t('ids: every line with a Scryfall id names its exact printing, set and number or not; off by default', () => {
  const id = '45c6871c-0b6a-4ae1-a2b6-e1049b2225ea';
  const cards = [{ name: 'Sol Ring', qty: 1, set: 'c21', number: '263', scryfallId: id.toUpperCase() }, { name: 'Giant-Man', qty: 1, set: 'msc', scryfallId: id }, { name: 'Island', qty: 3, scryfallId: 'nope' }];
  assert.strictEqual(buildDecklistText({}, cards, { ids: true }), `Deck\n1 Sol Ring (C21) 263 ^sf:${id}^\n1 Giant-Man ^sf:${id}^\n3 Island`);
  assert.ok(!buildDecklistText({}, cards).includes('^'));
});

t('an opponent that is somebody\'s deck is dealt that deck\'s printings; a house deck is names only', () => {
  const { decklistText } = require('../lib/playtest/decks');
  const id = '45c6871c-0b6a-4ae1-a2b6-e1049b2225ea', id2 = '026c499d-3d5b-4f65-a824-f78f146b82ef';
  const cards = [{ name: 'Gisela', commander: true, qty: 1 }, { name: 'Plains', qty: 5 }, { name: 'Bears', qty: 1 }];
  const printings = { Gisela: [{ qty: 1, set: 'avr', number: '209', scryfallId: id }], Plains: [{ qty: 2, set: 'znr', number: '266', scryfallId: id2 }, { qty: 2, set: 'neo' }] };
  assert.strictEqual(decklistText({ cards, printings }), `Commander\n1 Gisela (AVR) 209 ^sf:${id}^\n\nDeck\n2 Plains (ZNR) 266 ^sf:${id2}^\n2 Plains\n1 Plains\n1 Bears`);
  assert.strictEqual(decklistText({ cards }), 'Commander\n1 Gisela\n\nDeck\n5 Plains\n1 Bears');
});

console.log(`deck-decklist-text: ${n} passed`);
