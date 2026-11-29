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

console.log(`deck-decklist-text: ${n} passed`);
