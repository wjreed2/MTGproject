#!/usr/bin/env node
'use strict';
// T149: top-ranked cards one part away (continuing T145's pool), by shape, at three seats (me, op, op2: each seat's
// permanents, the next seat is its opponent). Rows: scripts/fixtures/parts/t149-cards.json.
//   "Whenever one or more <type> [and/or <type>] cards leave your graveyard [during your turn]" filed as ltb: re-filed as
//   leaves_graveyard (cards.js) and read by read/trigger_leaves_graveyard.js: Thran Vigil, Dredger's Insight, Kishla Skimmer
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t149-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains'].includes(n))
  .map(n => (['Grizzly Bears', 'Hill Giant', 'Ornithopter'].includes(n) ? n + ' x3' : n)).concat(['Forest x6']);
const NX = { me: 'op', op: 'op2', op2: 'me' };
const SEATS = ['me', 'op', 'op2'];
const table = () => mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
const each = (title, fn) => { console.log(title); for (const a of SEATS) { const H = table(); try { fn(H, a, NX[a], NX[NX[a]]); } catch (e) { check(a + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } check(a + ': no gap', !H.skips().length, H.skips()); } };

for (const whose of ['own', 'opp']) {
  each(`cards leave a graveyard on the ${whose === 'own' ? "controller's" : "opponent's"} turn`, (H, a, d) => {
    H.put(a + ':Thran Vigil'); H.put(a + ":Dredger's Insight"); H.put(a + ':Kishla Skimmer'); H.put(a + ':Grizzly Bears');
    const g1 = H.put(a + ':Hill Giant', 'graveyard'), g2 = H.put(a + ':Ornithopter', 'graveyard'), og = H.put(d + ':Hill Giant', 'graveyard');
    H.t.active = H.G(whose === 'own' ? a : d);
    const L0 = H.G(a).you.life, h0 = H.z(a, 'hand').length;
    H.G(d).move(og, 'exile'); H.settle();
    check(`${a}: a card leaving ${d}'s graveyard (the opponent's) gives ${a} nothing`, H.G(a).you.life === L0 && H.z(a, 'hand').length === h0 && H.ctr(a + ':Grizzly Bears') === 0, [H.G(a).you.life - L0, H.z(a, 'hand').length - h0]);
    H.G(a).move(g1, 'exile'); H.G(a).move(g2, 'exile'); H.settle();
    check(`${a}: two creature/artifact cards leave ${a}'s graveyard together: Dredger's Insight gains 1 life once (one batch)`, H.G(a).you.life === L0 + 1, H.G(a).you.life - L0);
    if (whose === 'own') {
      check(`${a}: Thran Vigil puts one +1/+1 counter on a creature ${a} controls`, H.ctr(a + ':Grizzly Bears') + H.ctr(a + ':Kishla Skimmer') === 1, [H.ctr(a + ':Grizzly Bears'), H.ctr(a + ':Kishla Skimmer')]);
      check(`${a}: Kishla Skimmer draws one card (only once each turn)`, H.z(a, 'hand').length === h0 + 1, H.z(a, 'hand').length - h0);
    } else {
      check(`${a}: on ${d}'s turn Thran Vigil does nothing (during your turn)`, H.ctr(a + ':Grizzly Bears') + H.ctr(a + ':Kishla Skimmer') === 0);
      check(`${a}: on ${d}'s turn Kishla Skimmer draws nothing`, H.z(a, 'hand').length === h0, H.z(a, 'hand').length - h0);
    }
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
