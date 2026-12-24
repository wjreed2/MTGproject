#!/usr/bin/env node
'use strict';
// Part test T229 (rank <= 10000 shard: trigger:mill heads), each a general rule in read/trigger_mill.js, played on three
// seats: every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t229-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Plains x12']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const toTop = (H, s, name) => { const o = H.find(s + ':' + name); const g = H.G(s); g.move(o, 'library'); const L = g.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); return o; };

// -- Disa the Restless: "Whenever a Lhurgoyf permanent card is put into your graveyard from anywhere other than the battlefield,
//    put it onto the battlefield." --
row('Disa: a discards Tarmogoyf: it comes back onto a\'s battlefield', (H, a, d, e, L) => {
  H.put(a + ':Disa the Restless'); const g = H.G(a); const t = H.put(a + ':Tarmogoyf', 'hand');
  g.discard(t); H.settle();
  check(L + ': Tarmogoyf on a\'s battlefield', n(H, a, /^Tarmogoyf/) === 1, [H.bf(a), H.z(a, 'graveyard')]);
  noGap(H, L);
});
row('Disa: a mills Tarmogoyf: it comes back; a non-Lhurgoyf (Hill Giant) milled stays', (H, a, d, e, L) => {
  H.put(a + ':Disa the Restless'); const g = H.G(a); toTop(H, a, 'Hill Giant'); toTop(H, a, 'Tarmogoyf');
  g.mill(2); H.settle();
  check(L + ': Tarmogoyf back, Hill Giant in the graveyard', n(H, a, /^Tarmogoyf/) === 1 && H.z(a, 'graveyard').includes('Hill Giant'), [H.bf(a), H.z(a, 'graveyard')]);
  noGap(H, L);
});
row('Disa: a\'s Tarmogoyf dies (from the battlefield): it stays in the graveyard', (H, a, d, e, L) => {
  H.put(a + ':Disa the Restless'); const g = H.G(a); const t = H.put(a + ':Tarmogoyf');
  g.move(t, 'graveyard'); H.settle();
  check(L + ': Tarmogoyf in a\'s graveyard', H.z(a, 'graveyard').includes('Tarmogoyf') && n(H, a, /^Tarmogoyf/) === 0, [H.bf(a), H.z(a, 'graveyard')]);
  noGap(H, L);
});
row('Disa: d discards its own Tarmogoyf: not a\'s graveyard, nothing happens', (H, a, d, e, L) => {
  H.put(a + ':Disa the Restless'); const t = H.put(d + ':Tarmogoyf', 'hand');
  H.G(d).discard(t); H.settle();
  check(L + ': Tarmogoyf stays in d\'s graveyard', H.z(d, 'graveyard').includes('Tarmogoyf') && n(H, a, /^Tarmogoyf/) + n(H, d, /^Tarmogoyf/) === 0, [H.bf(a), H.bf(d), H.z(d, 'graveyard')]);
  noGap(H, L);
});

// -- Gaea's Blessing: "When this card is put into your graveyard from your library, shuffle your graveyard into your library." --
row('Gaea\'s Blessing milled from a\'s library: a\'s graveyard (with Opt) shuffled into a\'s library; d\'s graveyard untouched', (H, a, d, e, L) => {
  H.put(a + ':Opt', 'graveyard'); H.put(d + ':Opt', 'graveyard'); toTop(H, a, "Gaea's Blessing");
  H.G(a).mill(1); H.settle();
  check(L + ': a\'s graveyard empty, both in a\'s library', H.z(a, 'graveyard').length === 0 && H.z(a, 'library').includes("Gaea's Blessing") && H.z(a, 'library').includes('Opt'), H.z(a, 'graveyard'));
  check(L + ': d\'s Opt still in d\'s graveyard', H.z(d, 'graveyard').includes('Opt'));
  noGap(H, L);
});
row('Gaea\'s Blessing discarded from hand: no trigger (not from the library)', (H, a, d, e, L) => {
  H.put(a + ':Opt', 'graveyard'); const gb = H.put(a + ":Gaea's Blessing", 'hand');
  H.G(a).discard(gb); H.settle();
  check(L + ': both stay in a\'s graveyard', H.z(a, 'graveyard').includes("Gaea's Blessing") && H.z(a, 'graveyard').includes('Opt'), H.z(a, 'graveyard'));
  noGap(H, L);
});

// -- Narcomoeba: "When this card is put into your graveyard from your library, you may put it onto the battlefield." --
row('Narcomoeba milled from a\'s library: a puts it onto a\'s battlefield', (H, a, d, e, L) => {
  toTop(H, a, 'Narcomoeba'); H.G(a).mill(1); H.settle();
  check(L + ': Narcomoeba on a\'s battlefield', n(H, a, /^Narcomoeba/) === 1, [H.bf(a), H.z(a, 'graveyard')]);
  check(L + ': not on d or e', n(H, d, /^Narcomoeba/) + n(H, e, /^Narcomoeba/) === 0);
  noGap(H, L);
});
row('Narcomoeba discarded: stays in the graveyard', (H, a, d, e, L) => {
  const o = H.put(a + ':Narcomoeba', 'hand'); H.G(a).discard(o); H.settle();
  check(L + ': Narcomoeba in a\'s graveyard', H.z(a, 'graveyard').includes('Narcomoeba') && n(H, a, /^Narcomoeba/) === 0, [H.bf(a), H.z(a, 'graveyard')]);
  noGap(H, L);
});

console.log(`sim-part-t229: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
