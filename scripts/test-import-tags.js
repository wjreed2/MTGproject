#!/usr/bin/env node
/* Decklist text import reads "{Tag, Tag}" blocks: the app's own export, and "(SET) 123 {…}" lines. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
const decksSrc = read('decks.js');
const tagFns = decksSrc.slice(decksSrc.indexOf('function normalizeDeckTagName'), decksSrc.indexOf('function _customTagsHas'));

async function run(fn, ids, text, collection = []) {
  const els = {};
  const el = id => (els[id] ??= { value: '', checked: false, classList: { add() {}, remove() {} } });
  const ctx = {
    document: { getElementById: el, addEventListener() {} }, console, setTimeout, collection, decks: [], notes: [],
    localStorage: { setItem() {} }, recordDeckEvent() {}, save() {}, showTab() {},
    showNotif(m, bad) { if (bad) throw new Error(m); },
  };
  vm.createContext(ctx);
  vm.runInContext('var activeDeckId;' + tagFns + read('import.js') + ';enrichCardsByName = async () => [];', ctx);
  el(ids).value = text;
  await vm.runInContext(`${fn}()`, ctx);
  return JSON.parse(JSON.stringify(ctx.decks[0]));
}
module.exports = { run };

if (require.main === module) (async () => {
  const text = [
    '1 Tymna the Weaver (C16) 48 {Card Draw, Lifegain} *CMDR*',
    '1 Sol Ring [CMM #410 foil] {Ramp}',
    '1 Fire // Ice {Burn, Removal}',
    '3 Forest',
  ].join('\n');
  for (const [fn, id] of [['importFromText', 'textImportInput'], ['importFromMoxfield', 'moxfieldInput']]) {
    const d = await run(fn, id, text, [{ name: 'Forest', uid: 'f', customTags: ['Mine'] }]);
    const by = n => d.cards.find(c => c.name === n);
    assert.deepStrictEqual(d.cards.map(c => c.name), ['Tymna the Weaver', 'Sol Ring', 'Fire // Ice', 'Forest']);
    assert.deepStrictEqual(by('Tymna the Weaver').customTags, ['Card Draw', 'Lifegain']);
    assert.strictEqual(by('Tymna the Weaver').isCommander, true);
    assert.deepStrictEqual(by('Sol Ring').customTags, ['Ramp']);
    assert.strictEqual(by('Sol Ring').number, '410');
    assert.deepStrictEqual(by('Fire // Ice').customTags, ['Burn', 'Removal']);
    assert.deepStrictEqual(by('Forest').customTags, ['Mine']);
    console.log('  ok ' + fn);
  }
})().catch(e => { console.error(e); process.exit(1); });
