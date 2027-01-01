#!/usr/bin/env node
/**
 * Deck validation: a card whose own text says how many a deck can have ("any number of cards named …", "up to nine
 * cards named Nazgûl") is held to that number, not to the format's limit. Runs validateDeck out of js/decks.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '../js/decks.js'), 'utf8');
const from = src.indexOf('const FORMAT_RULES = {');
const to = src.indexOf('function _deckValidationErrorNameSet(');
if (from < 0 || to < from) { console.error('FAIL: validateDeck not found in js/decks.js'); process.exit(1); }
const box = {};
vm.runInNewContext(src.slice(from, to) + '\nthis.validateDeck = validateDeck; this.deckCopyLimit = deckCopyLimit;', box);
const { validateDeck, deckCopyLimit } = box;

let passed = 0, failed = 0;
const ok = (cond, what) => { if (cond) passed++; else { failed++; console.error('FAIL: ' + what); } };

const filler = n => Array.from({ length: n }, (_, i) => ({ name: 'Filler ' + i, qty: 1 }));
const deck = (format, cards) => ({ format, commander: 'Filler 0', cards });
const dup = (format, card, total) => validateDeck(deck(format, [card, ...filler(total - card.qty)])).filter(i => i.fix === 'duplicate');

// the card's own text
ok(deckCopyLimit({ name: 'Nazgûl', oracleText: 'Deathtouch\nA deck can have up to nine cards named Nazgûl.' }) === 9, 'Nazgûl text: nine');
ok(deckCopyLimit({ name: 'Hare Apparent', oracleText: 'A deck can have any number of cards named Hare Apparent.' }) === Infinity, 'Hare Apparent text: any number');
ok(deckCopyLimit({ name: 'Some New Card', oracleText: 'A deck can have up to 12 cards named Some New Card.' }) === 12, 'a new card with a digit');
ok(deckCopyLimit({ name: 'Some New Card', faces: [{ oracle_text: 'A deck can have any number of cards named Some New Card.' }] }) === Infinity, 'text on a face');
// by name, when the deck card carries no text
ok(deckCopyLimit({ name: 'Nazgûl' }) === 9, 'Nazgûl by name');
ok(deckCopyLimit({ name: 'Seven Dwarves' }) === 7, 'Seven Dwarves by name');
for (const n of ['Relentless Rats', 'Rat Colony', 'Shadowborn Apostle', 'Persistent Petitioners', "Dragon's Approach", 'Slime Against Humanity', 'Hare Apparent', 'Templar Knight', 'Tempest Hawk', 'Cid, Timeless Artificer'])
  ok(deckCopyLimit({ name: n }) === Infinity, n + ' by name');
ok(deckCopyLimit({ name: 'Sol Ring', oracleText: '{T}: Add {C}{C}.' }) === null, 'an ordinary card has no limit of its own');

// Commander
ok(dup('Commander', { name: 'Nazgûl', qty: 5 }, 100).length === 0, 'Commander: five Nazgûl are allowed');
ok(dup('Commander', { name: 'Nazgûl', qty: 9 }, 100).length === 0, 'Commander: nine Nazgûl are allowed');
{ const d = dup('Commander', { name: 'Nazgûl', qty: 10 }, 100);
  ok(d.length === 1 && d[0].targetQty === 9 && /up to 9 copies allowed \(found 10\)/.test(d[0].msg), 'Commander: ten Nazgûl are one too many, fix to nine'); }
ok(dup('Commander', { name: 'Hare Apparent', qty: 30 }, 100).length === 0, 'Commander: thirty Hare Apparent are allowed');
ok(dup('Commander', { name: 'Seven Dwarves', qty: 8 }, 100).length === 1, 'Commander: eight Seven Dwarves are too many');
{ const d = dup('Commander', { name: 'Sol Ring', qty: 2 }, 100);
  ok(d.length === 1 && d[0].targetQty === 1, 'Commander: two Sol Ring are still refused'); }
ok(dup('Commander', { name: 'Forest', qty: 30 }, 100).length === 0, 'Commander: basic lands as before');
{ const split = validateDeck(deck('Commander', [{ name: 'Nazgûl', qty: 3 }, { name: 'Nazgûl', qty: 4 }, ...filler(93)])).filter(i => i.fix === 'duplicate');
  ok(split.length === 0, 'Commander: Nazgûl over two printings are counted together (seven)'); }
// 60-card formats
ok(dup('Modern', { name: 'Hare Apparent', qty: 20 }, 60).length === 0, 'Modern: twenty Hare Apparent are allowed');
ok(dup('Modern', { name: 'Nazgûl', qty: 9 }, 60).length === 0, 'Modern: nine Nazgûl are allowed');
{ const d = dup('Modern', { name: 'Lightning Bolt', qty: 5 }, 60);
  ok(d.length === 1 && d[0].targetQty === 4, 'Modern: five of an ordinary card are still refused'); }
ok(dup('Vintage', { name: 'Relentless Rats', qty: 20 }, 60).length === 0, 'Vintage: twenty Relentless Rats are allowed');

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
