#!/usr/bin/env node
// Part test T272: "Whenever a creature blocks this turn, its controller gets a poison counter" (Noxious Assault): the delayed
// head of any player's blocking creature (read/branch.js turn_when), "its controller gets" a player counter for the event
// creature's controller (read/put_counter.js), the block event's opponent (block-events.js evt.opp). Game#combatPhase drops an
// attacker a scripted pilot names after it died (the T269 TypeError: only the seat harness could reach it).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e, in turn order.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t272-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); H.t.active = H.G(a); H.G(a).phase = 'main1'; fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const K = { keepTurn: true };
const life = (H, s) => H.G(s).you.life;
const on = (H, s, n) => H.G(s).bf.some(o => o.def.name === n);
const count = (H, s, n) => H.G(s).bf.filter(o => o.def.name === n).length;
const hand = (H, s) => H.G(s).you.hand.length;


// ── Noxious Assault: "Creatures you control get +2/+2 until end of turn. Whenever a creature blocks this turn, its controller gets a poison counter." ──
row("Noxious Assault: each blocking creature's controller gets a poison counter this turn (d and e, not a); a block on a later turn gives none", (H, a, d, e, L) => {
  H.put(d + ':Craw Wurm'); H.put(e + ':Hill Giant'); H.put(e + ':Craw Wurm'); H.put(a + ':Grizzly Bears'); H.put(a + ':Llanowar Elves');
  H.turn(a, { main1: () => check(L + ': cast', !!H.cast(a + ':Noxious Assault', K)), attack: [[a + ':Grizzly Bears', d], [a + ':Llanowar Elves', e]] },
    { [d]: { blocks: { [d + ':Craw Wurm']: a + ':Grizzly Bears' } }, [e]: { blocks: { [e + ':Hill Giant']: a + ':Llanowar Elves' } } });
  const p = s => H.G(s).you.poison || 0;
  check(L + ': d and e each got one poison counter, a none', p(d) === 1 && p(e) === 1 && p(a) === 0, [p(a), p(d), p(e)]);
  H.turn(d, { attack: [[d + ':Craw Wurm', e]] }, { [e]: { blocks: { [e + ':Craw Wurm']: d + ':Craw Wurm' } } });
  check(L + ": on d's turn e's block gives no poison (the trigger ended with a's turn)", p(e) === 1 && p(d) === 1, [p(a), p(d), p(e)]);
  noGap(H, L);
});
row("Noxious Assault: a creature of its caster's that blocks gives the caster a poison counter (cast on d's turn)", (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(a + ':Craw Wurm');
  H.turn(d, { main1: () => check(L + ': cast', !!H.cast(a + ':Noxious Assault', K)), attack: [[d + ':Hill Giant', a]] }, { [a]: { blocks: { [a + ':Craw Wurm']: d + ':Hill Giant' } } });
  const p = s => H.G(s).you.poison || 0;
  check(L + ': a got one poison counter, d and e none', p(a) === 1 && p(d) === 0 && p(e) === 0, [p(a), p(d), p(e)]);
  noGap(H, L);
});

console.log(`sim-part-t272: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
