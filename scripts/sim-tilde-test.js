// TILDE: a card's own name swapped for '~' must still match where a reader expects 'this'/'~' at a word end.
// '~' is not a word character, so '(?:this|~)\b' never matches '~ ' or '~' at the end: readers use '(?!\w)'.
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const X = require('../engine2/sim/read/exile');
const def = { name: 'Test Warden', types: new Set(['creature']), keywords: new Set(), text: '' };
const mk = (text, cond) => ({ op: 'exile', text, target: { who: 'any', object: { zone: 'hand' } }, zone_from: 'hand', condition: cond ? { text: cond } : null });
let rd = X.read(mk('exile target card from an opponent\'s hand', 'until ~ leaves the battlefield'), { text: 'When ~ enters, exile target card from an opponent\'s hand until ~ leaves the battlefield.' }, def, null);
assert.strictEqual(rd.until, 'leaves', 'condition "until ~ leaves the battlefield" is a duration');
assert.strictEqual(rd.condRead, true);
rd = X.read(mk('exile target nonland card from an opponent\'s hand until ~ leaves the battlefield'), { text: 'When ~ enters, exile target nonland card from an opponent\'s hand until ~ leaves the battlefield.' }, def, null);
assert.strictEqual(rd.until, 'leaves', '"until ~ leaves" in the effect words is a duration');
// no reader may put \b straight after a '~' alternative again
const dir = path.join(__dirname, '../engine2/sim/read'); const bad = [];
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((l, i) => { if (/[(|]~[|)](?:[^()/]|\([^()]*\))*?\)\\b|~\\b/.test(l)) bad.push(f + ':' + (i + 1)); });
assert.deepStrictEqual(bad, [], 'a "~" alternative followed by \\b (use (?!\\w)): ' + bad.join(', '));
console.log('sim-tilde-test: OK');
