#!/usr/bin/env node
'use strict';
// T267: amounts the reader keeps as words that the engine counts only at use (silent: the card counted as verified, play
// recorded a gap and the effect did nothing). Rows at three seats (me, op, op2): the seat using the card counts its own board.
//  1. fixed by general rules (engine2/sim/filter.js, read/amount.js):
//     - "snow" is a supertype in a counted phrase: Priest of the Haunted Edge "-X/-X, where X is the number of snow lands you control"
//     - "<phrase> your opponents control": Viridian Lorebearers "+X/+X, where X is the number of artifacts your opponents control"
//     - "for each of its colors" / 'its colors': the colours of the creature the static gives the bonus to (Knight of New Alara)
//     - a pump's size filed into its amount ("+1/+0 for each oil counter on it": Exuberant Fuseling)
//     - "-ies" plurals of a subtype ("Allies": Vastwood Animist's X/X)
//  2. the detector (scripts/playtest-card-lock.js qtyGaps: pumpQtyGaps, qWordGaps, the CDA): a pump / CDA / set_pt amount
//     filter.quantity cannot count is words:quantity (Coat of Arms, Maraxus of Keld, Candlekeep Inspiration); amounts a step
//     record answers (Strength-Testing Hammer "the result"), a spell's X (Toxic Deluge) and a keyword's spelled-out copy (Frost
//     Giant's Rampage, Drogskol Reinforcements' melee) are not flagged.
// Rows: scripts/fixtures/parts/t267-cards.json.
const { mk } = require('./sim-seat-harness');
const sim = require('../engine2/sim');
const L = require('./playtest-card-lock.js');
const cards = require('./fixtures/parts/t267-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const SEATS = ['me', 'op', 'op2'];
const defOf = name => sim.loadDeck({ name: 'T', commander: 'Hill Giant', cards: [Object.assign({}, cards.find(c => c.name === 'Hill Giant'), { qty: 1 }), Object.assign({}, cards.find(c => c.name === name), { qty: 1 })] }).unique.find(d => d.name === name);
const qGaps = name => L.useGaps(defOf(name)).filter(u => u.part === 'words:quantity');
const pt = (H, s) => { const r = H.ref(s), ch = r.g.chars(r.o); return ch.power + '/' + ch.toughness; };
const deckFor = (seat, mine, theirs) => { const d = {}; for (const s of SEATS) d[s] = s === seat ? mine : theirs; return d; };
const others = seat => SEATS.filter(s => s !== seat);

for (const seat of SEATS) {
  console.log(`seat ${seat}: Priest of the Haunted Edge counts its controller's snow lands`);
  { const H = mk(deckFor(seat, ['Priest of the Haunted Edge', 'Snow-Covered Forest x2', 'Hill Giant'], ['Hill Giant', 'Snow-Covered Forest']), { ai: true, cards });
    H.put(seat + ':Priest of the Haunted Edge'); for (const s of SEATS) { H.put(s + ':Hill Giant'); H.put(s + ':Snow-Covered Forest'); } H.put(seat + ':Snow-Covered Forest');
    const tgt = others(seat)[0] + ':Hill Giant'; H.aim(H.G(seat), tgt);
    check(`${seat}: activated`, H.activate(seat + ':Priest of the Haunted Edge', 0) === true);
    check(`${seat}: the target gets -2/-2 (two snow lands of ${seat}, not the others')`, pt(H, tgt) === '1/1', pt(H, tgt));
    check(`${seat}: no gap`, !H.skips().some(x => /amount/.test(x)), H.skips()); }

  console.log(`seat ${seat}: Viridian Lorebearers counts the artifacts of its controller's opponents`);
  { const H = mk(deckFor(seat, ['Viridian Lorebearers', 'Sol Ring', 'Forest x4'], ['Sol Ring', 'Mind Stone']), { ai: true, cards });
    H.put(seat + ':Viridian Lorebearers'); H.put(seat + ':Sol Ring'); for (const s of others(seat)) { H.put(s + ':Sol Ring'); H.put(s + ':Mind Stone'); }
    H.aim(H.G(seat), seat + ':Viridian Lorebearers');
    check(`${seat}: activated`, H.activate(seat + ':Viridian Lorebearers', 0, { pool: ['G', 'G', 'G', 'G'] }) === true);
    check(`${seat}: +4/+4 (four opposing artifacts, its own Sol Ring not counted)`, pt(H, seat + ':Viridian Lorebearers') === '7/7', pt(H, seat + ':Viridian Lorebearers'));
    check(`${seat}: no gap`, !H.skips().some(x => /amount/.test(x)), H.skips()); }

  console.log(`seat ${seat}: Knight of New Alara gives each other multicoloured creature +1/+1 per colour`);
  { const H = mk(deckFor(seat, ['Knight of New Alara', 'Watchwolf'], ['Watchwolf']), { ai: true, cards });
    H.put(seat + ':Knight of New Alara'); for (const s of SEATS) H.put(s + ':Watchwolf');
    check(`${seat}: its Watchwolf (green-white) is 5/5`, pt(H, seat + ':Watchwolf') === '5/5', pt(H, seat + ':Watchwolf'));
    check(`${seat}: the Knight itself is 2/2`, pt(H, seat + ':Knight of New Alara') === '2/2', pt(H, seat + ':Knight of New Alara'));
    for (const s of others(seat)) check(`${seat}: ${s}'s Watchwolf stays 3/3`, pt(H, s + ':Watchwolf') === '3/3', pt(H, s + ':Watchwolf'));
    check(`${seat}: the audit records no formula gap for the Knight`, !H.skips().some(x => /formula/.test(x)), H.skips()); }

  console.log(`seat ${seat}: Exuberant Fuseling gets +1/+0 for each oil counter on it`);
  { const H = mk(deckFor(seat, ['Exuberant Fuseling'], ['Exuberant Fuseling']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Exuberant Fuseling');
    const r = H.ref(seat + ':Exuberant Fuseling'), k = (r.o.counters.oil || 0); r.g.addCounter(r.o, 'oil', 2);
    check(`${seat}: 0/1 with ${k + 2} oil counters is ${k + 2}/1`, pt(H, seat + ':Exuberant Fuseling') === (k + 2) + '/1', pt(H, seat + ':Exuberant Fuseling'));
    for (const s of others(seat)) check(`${seat}: ${s}'s copy is ${k}/1`, pt(H, s + ':Exuberant Fuseling') === k + '/1', pt(H, s + ':Exuberant Fuseling')); }

  console.log(`seat ${seat}: Vastwood Animist's land becomes an X/X, X the Allies its controller controls`);
  { const H = mk(deckFor(seat, ['Vastwood Animist', 'Forest'], ['Vastwood Animist', 'Forest']), { ai: true, cards });
    for (const s of SEATS) { H.put(s + ':Vastwood Animist'); H.put(s + ':Forest'); }
    H.aim(H.G(seat), seat + ':Forest');
    check(`${seat}: activated (in the active player's turn: the until-end-of-turn effect is that turn's)`, H.activate(seat + ':Vastwood Animist', 0, { keepTurn: true }) === true);
    check(`${seat}: its Forest is a 1/1 (one Ally of its own)`, H.ref(seat + ':Forest').g.isCreature(H.ref(seat + ':Forest').o) && pt(H, seat + ':Forest') === '1/1', [pt(H, seat + ':Forest'), H.G(seat).log.slice(-3).map(x => x.text)]);
    check(`${seat}: no gap`, !H.skips().some(x => /amount/.test(x)), H.skips()); }
}

console.log('the lock: fixed amounts are not flagged');
for (const n of ['Priest of the Haunted Edge', 'Viridian Lorebearers', 'Knight of New Alara', 'Exuberant Fuseling', 'Kelsien, the Plague', 'Civic Saber', 'Vastwood Animist']) check(`${n}: no words:quantity`, !qGaps(n).length, qGaps(n));
console.log('the lock: amounts the engine cannot count are words:quantity');
// (T274: Coat of Arms and Maraxus of Keld are read and counted now (scripts/sim-part-t274-test.js); the static-pump example (Coram, the Undertaker since T326: Centaur of Attention is read) is a
// wording still unread, and the two old examples are checked verified and played below)
check('Coram, the Undertaker: read now (T326 filter.js greatest power among creature cards in all graveyards; played in scripts/sim-part-t326-test.js), no words:quantity', !qGaps('Coram, the Undertaker').length, qGaps('Coram, the Undertaker'));
check('Centaur of Attention: read now (T326 amount.js storedMode; played in scripts/sim-part-t326-test.js), no words:quantity', !qGaps('Centaur of Attention').length, qGaps('Centaur of Attention'));
for (const n of ['Coat of Arms', 'Maraxus of Keld']) check(`${n}: read now (T274), no words:quantity`, !qGaps(n).length, qGaps(n));
check('Candlekeep Inspiration: read now (T326 amount.js ownExGy; played in scripts/sim-part-t326-test.js), no words:quantity', !qGaps('Candlekeep Inspiration').length, qGaps('Candlekeep Inspiration'));
console.log('the lock: amounts play answers are not flagged');
for (const n of ['Toxic Deluge', 'Frost Giant', 'Drogskol Reinforcements', 'Strength-Testing Hammer', 'Ebony Fly']) check(`${n}: no words:quantity`, !qGaps(n).length, qGaps(n));
// T326: Coram, the Undertaker in play: +X/+0 for the greatest power among creature cards in all graveyards (Hill Giant, 3)
{ const H = mk({ me: ['Coram, the Undertaker', 'Hill Giant'] }, { ai: true, cards }); H.put('me:Coram, the Undertaker'); const a = H.pt('me:Coram, the Undertaker'); H.put('me:Hill Giant', 'graveyard'); H.settle();
  const b = H.pt('me:Coram, the Undertaker');
  check('Coram, the Undertaker in play: +3/+0 once a Hill Giant is in a graveyard, no gap', b.split('/')[0] - a.split('/')[0] === 3 && b.split('/')[1] === a.split('/')[1] && !H.skips().length, [a, b, H.skips()]); }
// T274: Coat of Arms and Maraxus of Keld in play: the counted amounts
{ const H = mk({ me: ['Coat of Arms', 'Hill Giant', 'Llanowar Elves'], op: ['Llanowar Elves'] }, { ai: true, cards }); H.put('me:Coat of Arms'); H.put('me:Hill Giant'); H.put('me:Llanowar Elves'); H.put('op:Llanowar Elves');
  check('Coat of Arms in play: each Llanowar Elves (one other Elf) is 2/2, the Hill Giant 3/3, no gap', H.pt('me:Llanowar Elves') === '2/2' && H.pt('op:Llanowar Elves') === '2/2' && H.pt('me:Hill Giant') === '3/3' && !H.skips().some(x => /formula/.test(x)), [H.pt('me:Llanowar Elves'), H.pt('op:Llanowar Elves'), H.pt('me:Hill Giant'), H.skips()]); }
{ const H = mk({ me: ['Maraxus of Keld', 'Hill Giant'], op: ['Hill Giant'] }, { ai: true, cards }); H.put('me:Maraxus of Keld'); H.put('me:Hill Giant'); H.put('op:Hill Giant');
  const n = H.G('me').bf.filter(o => !o.tapped && (o.def.isLand || H.G('me').isCreature(o) || o.def.types.has('artifact'))).length;
  check(`Maraxus of Keld in play: ${n}/${n} (its controller's untapped artifacts, creatures and lands)`, H.pt('me:Maraxus of Keld') === n + '/' + n, H.pt('me:Maraxus of Keld')); }

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
