#!/usr/bin/env node
'use strict';
// T319: the unverified cards real users have in the most decks, built by general rule (three seats: me, op, op2; rows assert which
// seat paid and got the mana, and that the others did not):
//   storage X   Game#manaVary: "{1}, Remove X storage counters from this land: Add X mana in any combination of {B} and/or {R}"
//               (Molten Slagheap, Dreadship Reef, Saltcrusted Steppe, Fungal Reaches), "{T}, Remove X storage counters …: Add X mana
//               in any combination of colors. Spend this mana only …" (Crucible of the Spirit Dragon), "{T}, Remove X +1/+1 counters
//               from this creature: Add X mana of any one color" (Haruspex): one source option per X (107.3, chosen as the cost is
//               paid), the counters removed as the mana is used (before: 'mana ability with an extra cost (unused)', no mana)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t319-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, decks, body, opts) => {
  let H;
  try { H = mk(decks, Object.assign({ ai: true, cards }, opts || {})); body(H, (l, ok, d) => check(label + ': ' + l, ok, d)); const sk = H.skips().filter(x => !((opts && opts.allow) || []).some(a => x.includes(a))); check(label + ': no gaps', sk.length === 0, sk); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 4).join(' ')); }
};
const S = ['me', 'op', 'op2'];
const others = s => S.filter(x => x !== s);

console.log('storage X: Remove X storage counters: Add X mana');
for (const [land, n] of [['Molten Slagheap', 3], ['Dreadship Reef', 3], ['Saltcrusted Steppe', 3], ['Fungal Reaches', 3]]) {
  for (const s of S) {
    row(`${land} on ${s} (3 storage counters) + 2 Forests pay Hill Giant {3}{R}`, { me: [land, 'Hill Giant'], op: [land, 'Hill Giant'], op2: [land, 'Hill Giant'] }, (H, c) => {
      const o = H.put(s + ':' + land); o.counters = { storage: n };
      for (const x of S) { H.put(x + ':Forest'); H.put(x + ':Forest'); }
      const red = /Slagheap|Fungal/.test(land);
      const gi = H.cast(s + ':Hill Giant', { noMana: true });
      c(red ? 'Hill Giant cast' : 'Hill Giant not castable (no red)', red ? !!gi && gi.zone === 'battlefield' : !gi, gi && gi.zone);
      c(red ? 'storage counters spent' : 'counters kept', red ? (o.counters.storage || 0) < n : o.counters.storage === n, o.counters);
      for (const x of others(s)) { c(x + ' Hill Giant in hand', !H.ref(x + ':Hill Giant').o, H.bf(x)); c(x + ' Forests untapped', H.G(x).bf.filter(b => b.tapped).length === 0, H.bf(x)); }
    });
  }
}
for (const s of S) {
  row(`Crucible of the Spirit Dragon on ${s} (4 storage) + 2 Mountains: Shivan Dragon yes, Hill Giant no (Dragons only)`, { me: ['Crucible of the Spirit Dragon', 'Shivan Dragon', 'Hill Giant'], op: ['Crucible of the Spirit Dragon', 'Shivan Dragon', 'Hill Giant'], op2: ['Crucible of the Spirit Dragon', 'Shivan Dragon', 'Hill Giant'] }, (H, c) => {
    const o = H.put(s + ':Crucible of the Spirit Dragon'); o.counters = { storage: 4 };
    H.put(s + ':Forest'); H.put(s + ':Forest');
    c('Hill Giant not castable', !H.cast(s + ':Hill Giant', { noMana: true }));
    c('counters kept', o.counters.storage === 4, o.counters);
    o.tapped = false; for (const b of H.G(s).bf) b.tapped = false; H.G(s).dirty();
    H.put(s + ':Mountain'); H.put(s + ':Mountain');
    for (const b of H.G(s).bf.filter(b => b.def.name === 'Forest')) H.G(s).move(b, 'graveyard');
    const sd = H.cast(s + ':Shivan Dragon', { noMana: true });
    c('Shivan Dragon cast', !!sd && sd.zone === 'battlefield', sd && sd.zone);
    c('4 storage counters removed', (o.counters.storage || 0) === 0, o.counters);
    for (const x of others(s)) c(x + ' nothing cast', H.G(x).bf.length === 0, H.bf(x));
  });
  row(`Mage-Ring Network on ${s} (3 storage) + Mountain: Hill Giant {3}{R}`, { me: ['Mage-Ring Network', 'Hill Giant'], op: ['Mage-Ring Network', 'Hill Giant'], op2: ['Mage-Ring Network', 'Hill Giant'] }, (H, c) => {
    const o = H.put(s + ':Mage-Ring Network'); o.counters = { storage: 3 };
    H.put(s + ':Mountain');
    const gi = H.cast(s + ':Hill Giant', { noMana: true });
    c('Hill Giant cast', !!gi && gi.zone === 'battlefield', gi && gi.zone);
    c('3 storage counters removed', (o.counters.storage || 0) === 0, o.counters);
    for (const x of others(s)) c(x + ' nothing cast', H.G(x).bf.length === 0, H.bf(x));
  });
  row(`Haruspex on ${s} (3 +1/+1 counters) + Forest: Hill Giant {3}{R}, X mana of one color`, { me: ['Haruspex', 'Hill Giant'], op: ['Haruspex', 'Hill Giant'], op2: ['Haruspex', 'Hill Giant'] }, (H, c) => {
    const o = H.put(s + ':Haruspex'); o.counters = { '+1/+1': 3 }; H.G(s).dirty();
    H.put(s + ':Forest');
    const gi = H.cast(s + ':Hill Giant', { noMana: true });
    c('Hill Giant cast', !!gi && gi.zone === 'battlefield', gi && gi.zone);
    c('3 counters removed, Haruspex 2/2', (o.counters['+1/+1'] || 0) === 0 && H.pt(s + ':Haruspex') === '2/2', [o.counters, H.pt(s + ':Haruspex')]);
    for (const x of others(s)) c(x + ' nothing cast', H.G(x).bf.length === 0, H.bf(x));
  });
}
row('Molten Slagheap with no storage counters: no X source', { me: ['Molten Slagheap', 'Hill Giant'], op: [], op2: [] }, (H, c) => {
  H.put('me:Molten Slagheap'); H.put('me:Mountain'); H.put('me:Mountain');
  c('Hill Giant not castable', !H.cast('me:Hill Giant', { noMana: true }));
});
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
