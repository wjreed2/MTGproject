#!/usr/bin/env node
'use strict';
// Part test T215 (top-10000 shard: restrictions, cost changes, prevention, replacement, untap), each a general rule:
//  - read/restriction.js 'cast_cap': "You can cast only one more spell this turn" (Irencrag Feat): Table#castBans cap = the
//    caster's casts so far this turn + N; only the caster is held, only this turn.
//  - read/restriction.js 'dmg_no_loss': "As long as <condition>, damage doesn't cause you to lose life" (Archon of Coronation):
//    Game#dmgNoLoss; the damage is dealt (and still takes the crown, 724.2) but no life is lost; other loss still happens.
//  - read/cost.js timed tax with the duration in front ("Until your next turn, spells your opponents cast cost {1} more to
//    cast": Tax Collector's mode, the data keeps the words as e.duration): Table#castBans rd.tax, ended as a cast ban is.
//  - read/restriction.js LOCKS spell_tax chosenName: "Spells with the chosen name cost {N} more to cast" (Disruptor Flute):
//    Table#spellTax for every player's spells of the name its permanent chose as it entered.
//  - Game#audit: detain spelled out by the card's own restriction effects (Tax Collector's Arrest mode) is not a keyword gap.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t215-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// -- Irencrag Feat: "Add seven {R}. You can cast only one more spell this turn." --
row('Irencrag Feat: one more spell this turn for its caster, then none; other players are not held', (H, a, d, e, L) => {
  check(L + ': Feat cast', !!H.cast(a + ':Irencrag Feat'));
  check(L + ': one more spell is allowed (Opt)', !!H.cast(a + ':Opt'), H.log(/can/));
  check(L + ': a third spell is refused (Shock)', !H.cast(a + ':Shock'), H.z(a, 'graveyard'));
  check(L + ': Shock stays in hand', H.z(a, 'hand').includes('Shock'));
  check(L + ': d can still cast two spells', !!H.cast(d + ':Opt') && !!H.cast(d + ':Shock'));
  check(L + ': e is not held either', !!H.cast(e + ':Opt'));
  noGap(H, L);
});

// -- Archon of Coronation: "As long as you're the monarch, damage doesn't cause you to lose life." --
const oppOf = (H, by, to) => H.G(by).livingOpps().find(p => p.game === H.G(to));
row('Archon of Coronation: while monarch, damage costs its controller no life; other life loss and other seats still count', (H, a, d, e, L) => {
  H.put(a + ':Archon of Coronation');
  check(L + ': a is the monarch', !!H.G(a).you.monarch);
  const l0 = H.G(a).you.life;
  H.G(d).damageOpp(oppOf(H, d, a), 3, { damage: true, src: null });
  check(L + ': 3 noncombat damage: no life lost', H.G(a).you.life === l0, H.life());
  H.G(d).loseLifeOpp(oppOf(H, d, a), 2);
  check(L + ': plain life loss still happens (2)', H.G(a).you.life === l0 - 2, H.life());
  const le = H.G(e).you.life; H.G(d).damageOpp(oppOf(H, d, e), 3, { damage: true, src: null });
  check(L + ': e (no Archon) loses 3 from damage', H.G(e).you.life === le - 3, H.life());
  H.G(d).becomeMonarch();
  check(L + ': d took the crown', !!H.G(d).you.monarch && !H.G(a).you.monarch);
  const l1 = H.G(a).you.life; H.G(d).damageOpp(oppOf(H, d, a), 3, { damage: true, src: null });
  check(L + ': not the monarch: damage costs life again', H.G(a).you.life === l1 - 3, H.life());
  noGap(H, L);
});

// -- Tax Collector: ETB modal; "Tax — Until your next turn, spells your opponents cast cost {1} more to cast." --
row('Tax Collector (Tax mode): opponents pay {1} more until its controller\'s next turn; its controller does not', (H, a, d, e, L) => {
  H.cast(a + ':Tax Collector', { modes: [0] });
  check(L + ': Tax Collector on the battlefield', H.bf(a).some(x => /Tax Collector/.test(x)));
  check(L + ': d cannot cast Shock with {R} only', !H.cast(d + ':Shock', { pool: ['R'] }));
  check(L + ': e cannot cast Shock with {R} only', !H.cast(e + ':Shock', { pool: ['R'] }));
  check(L + ': d casts Shock with {R}{R}', !!H.cast(d + ':Shock', { pool: ['R', 'R'] }));
  check(L + ': a casts Opt with {U} only (not taxed)', !!H.cast(a + ':Opt', { pool: ['U'] }));
  H.turn(d, {}); H.turn(e, {}); H.turn(a, {});
  check(L + ': after a\'s next turn begins, e casts Opt with {U} only', !!H.cast(e + ':Opt', { pool: ['U'] }));
  noGap(H, L);
});

// -- Disruptor Flute: "As this artifact enters, choose a card name. Spells with the chosen name cost {3} more to cast." --
row('Disruptor Flute: the chosen name costs {3} more for every player; other names do not', (H, a, d, e, L) => {
  H.G(a).pilot.chooseCardName = () => 'Shock';
  H.put(a + ':Disruptor Flute');
  const fl = H.G(a).bf.find(o => o.def.name === 'Disruptor Flute');
  check(L + ': Shock named', fl && fl.chosenName === 'Shock', fl && fl.chosenName);
  check(L + ': d cannot cast Shock with three mana', !H.cast(d + ':Shock', { pool: ['R', 'C', 'C'] }));
  check(L + ': d casts Shock with four mana', !!H.cast(d + ':Shock', { pool: ['R', 'C', 'C', 'C'] }));
  check(L + ': a (its controller) is taxed too', !H.cast(a + ':Shock', { pool: ['R', 'C', 'C'] }));
  check(L + ': e casts Opt (another name) with {U}', !!H.cast(e + ':Opt', { pool: ['U'] }));
  noGap(H, L);
});

console.log(`sim-part-t215: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
