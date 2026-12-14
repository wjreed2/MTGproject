#!/usr/bin/env node
'use strict';
// Part test T228 (top-10000 conditions, continuing T211 / T223), each a general rule:
//  - read/branch.js: "if you cast them" (a plural-named creature's own enters trigger) is was_cast of the source, and "if you cast
//    them and there are three or more Dragon and/or Lesson cards in your graveyard" both halves (Ran and Shaw).
//  - read/branch.js crewed_by: "if an <subtype> crewed it this turn" asks the creatures that crewed the source this turn
//    (Game#crew crewersTurn; Adrestia).
//  - read/branch.js opp_cdmg_legend: "an opponent was dealt combat damage by a legendary creature this turn" (Blitzball's
//    activation): Game#damage keeps legCdmgKey on the player hit.
//  - read/trigger_attack.js at 'ctrlN': "whenever this creature attacks a player who controls eight or more lands" (Owlbear Cub):
//    what the attacked player controls as attackers are declared.
// Ran and Shaw runs on each seat (a, the others d and e); the combat rows use the scripted seat (me) attacking op.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t228-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Shivan Dragon' ? 'Shivan Dragon x3' : n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function me(label, fn) {
  try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const count = (H, s, n) => H.G(s).bf.filter(o => o.def.name === n).length;
const toGy = (H, s, n, k) => { const g = H.G(s); for (let i = 0; i < k; i++) { const o = g.you.library.find(x => x.def.name === n); if (o) g.move(o, 'graveyard'); } };
const unsick = H => { for (const g of H.t.games) for (const o of g.bf) o.sick = false; };

// -- Ran and Shaw: "When Ran and Shaw enter, if you cast them and there are three or more Dragon and/or Lesson cards in your
//    graveyard, create a token that's a copy of Ran and Shaw, except it's not legendary." --
row('Ran and Shaw cast with three Dragon cards in the graveyard: a nonlegendary token copy', (H, a, d, e, L) => {
  toGy(H, a, 'Shivan Dragon', 3);
  H.cast(a + ':Ran and Shaw');
  check(L + ': two Ran and Shaw', count(H, a, 'Ran and Shaw') === 2, H.bf(a));
  const tok = H.G(a).bf.find(o => o.def.name === 'Ran and Shaw' && o.isToken);
  check(L + ': the token is not legendary', !!tok && !tok.def.isLegendary, tok && tok.def.isLegendary);
  check(L + ': no copy for the others', count(H, d, 'Ran and Shaw') === 0 && count(H, e, 'Ran and Shaw') === 0, [H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Ran and Shaw cast with two Dragon cards in the graveyard: no token', (H, a, d, e, L) => {
  toGy(H, a, 'Shivan Dragon', 2);
  H.cast(a + ':Ran and Shaw');
  check(L + ': one Ran and Shaw', count(H, a, 'Ran and Shaw') === 1, H.bf(a));
  noGap(H, L);
});
row('Ran and Shaw put onto the battlefield (not cast) with three Dragon cards: no token', (H, a, d, e, L) => {
  toGy(H, a, 'Shivan Dragon', 3);
  H.put(a + ':Ran and Shaw'); H.settle();
  check(L + ': one Ran and Shaw', count(H, a, 'Ran and Shaw') === 1, H.bf(a));
  noGap(H, L);
});
row('Ran and Shaw: three Dragon cards in an OPPONENT\'s graveyard do not count', (H, a, d, e, L) => {
  toGy(H, d, 'Shivan Dragon', 3);
  H.cast(a + ':Ran and Shaw');
  check(L + ': one Ran and Shaw', count(H, a, 'Ran and Shaw') === 1, H.bf(a));
  noGap(H, L);
});

// -- Adrestia: "Whenever Adrestia attacks, if an Assassin crewed it this turn, draw a card. Adrestia becomes an Assassin ..." --
for (const [crewer, want] of [['Royal Assassin', true], ['Hill Giant', false]]) {
  me(`Adrestia crewed by ${crewer}: ${want ? 'draws a card' : 'no card'}`, (H, L) => {
    const g = H.G('me'); H.put('me:Adrestia'); H.put('me:' + crewer); unsick(H);
    const v = H.ref('me:Adrestia').o, c = H.ref('me:' + crewer).o; let hand0 = null;
    H.turn('me', { main1: () => { hand0 = g.you.hand.length; g.crew(v, [c]); }, attack: [['me:Adrestia', 'op']] });
    check(L + ': attacked (op lost life)', H.G('op').you.life < 40, H.life());
    check(L + ': hand ' + (want ? 'grew by one in combat' : 'did not grow in combat'), hand0 != null && g.you.hand.length - hand0 === (want ? 1 : 0), [hand0, g.you.hand.length]);
    noGap(H, L);
  });
}

// -- Blitzball: "{T}, Sacrifice this artifact: Draw two cards. Activate only if an opponent was dealt combat damage by a legendary
//    creature this turn." --
for (const [att, want] of [['Isamaru, Hound of Konda', true], ['Hill Giant', false]]) {
  me(`Blitzball after ${att} hits an opponent: ${want ? 'can' : 'cannot'} be activated`, (H, L) => {
    const g = H.G('me'); H.put('me:Blitzball'); H.put('me:' + att); unsick(H);
    let r = 'not tried', h0 = 0;
    H.turn('me', { attack: [['me:' + att, 'op']], main2: () => { h0 = g.you.hand.length; r = H.activate('me:Blitzball', 0, { keepTurn: true }); } });
    check(L + ': op was hit', H.G('op').you.life < 40, H.life());
    check(L + ': activation ' + (want ? 'allowed' : 'refused'), want ? r === true : r == null, r);
    if (want) check(L + ': drew two, Blitzball gone', g.you.hand.length === h0 + 2 && count(H, 'me', 'Blitzball') === 0, [h0, g.you.hand.length, H.bf('me')]);
    noGap(H, L);
  });
}
me('Blitzball before any combat damage: cannot be activated', (H, L) => {
  H.put('me:Blitzball'); unsick(H); H.t.active = H.G('me');
  check(L + ': refused', H.activate('me:Blitzball', 0) == null);
});

// -- Owlbear Cub: "Whenever this creature attacks a player who controls eight or more lands, look at the top eight cards ..." --
for (const [n, want] of [[8, true], [7, false]]) {
  me(`Owlbear Cub attacks a player with ${n} lands: ${want ? 'triggers' : 'does not trigger'}`, (H, L) => {
    const op = H.G('op'); H.put('me:Owlbear Cub'); unsick(H);
    for (let i = 0; i < n; i++) H.put('op:Forest');
    const g = H.G('me'), top = g.you.library.find(o => o.def.name === 'Hill Giant'); g.you.library.splice(g.you.library.indexOf(top), 1); g.you.library.splice(1, 0, top);   // (the draw step takes the top card)
    H.ans.may = true; H.ans.yesno = true;
    H.turn('me', { attack: [['me:Owlbear Cub', 'op']] });
    const looked = H.log(/looks at 8 cards/).length > 0;
    check(L + ': ' + (want ? 'the trigger resolved' : 'no trigger'), looked === want, H.log(/Owlbear|Hill Giant/, 8));
    if (want) check(L + ': Hill Giant put onto the battlefield attacking', count(H, 'me', 'Hill Giant') === 1, H.bf('me'));
    check(L + ': op controls ' + n + ' lands', op.bf.filter(o => o.def.isLand).length === n);
    noGap(H, L);
  });
}

console.log(`sim-part-t228: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
