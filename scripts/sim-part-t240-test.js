#!/usr/bin/env node
'use strict';
// Part test T240: the copy effects T234 left (707.2): a "becomes a copy" inside a branch, and token copies made by a choice or a
// trigger's own permanent.
//  - "If you do, ~ becomes a copy of that card" after a search into the graveyard (Scion of the Ur-Dragon) or an exile from
//    among the cards milled this way (Shadow Kin): read/copy_permanent.js becomeOf rd.of 'moved' (the card the effect before the
//    branch moved, read through the branch: walk's `before`); "from among the cards milled this way" is any player's milled card
//    (read/exile.js whose 'milled', ctx.milled).
//  - a reflexive "When you do, this creature becomes a copy of another target creature you control, except it has this ability
//    and "…"" (Aurora Shifter): "this ability" is the trigger that made the reflexive one (ctx.reflexOf), the quoted one its own.
//  - "Choose a creature type. For each creature you control of the chosen type, create a token that's a copy of that creature"
//    (Kindred Charge): form 'each' with the chosen type; its haste and end-step exile effects act on those tokens.
//  - "create a token that's a copy of that Wizard" (Inalla): "that <subtype>" of a trigger whose subject has it is the trigger's
//    permanent (read/create_token.js 'evt').
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat rows
// where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t240-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const nm = o => o.def.name;
// a library of exactly these cards (the first named is on top)
const lib = (H, s, names) => { const g = H.G(s); for (const o of g.you.library.slice()) g.move(o, 'exile'); for (const n of names.slice().reverse()) H.put(s + ':' + n, 'library'); };
const upkeep = (H, a) => { H.t.active = H.G(a); H.G(a).phase = 'upkeep'; H.G(a).emit('upkeep'); H.settle(); H.G(a).phase = 'main1'; };
const combat = (H, a) => { H.t.active = H.G(a); H.G(a).phase = 'combat'; H.G(a).emit('begin_combat'); H.settle(); H.G(a).phase = 'main1'; };
const endStep = (H, a) => { const A = H.G(a); H.t.active = A; A.phase = 'end'; A.runAt(A.endStep); H.settle(); A.phase = 'main1'; };
const energy = (H, s, n) => { const g = H.G(s); g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: n }); };
const trig = (o, re) => (o.def.triggers || []).some(r => r && r.a && re.test(r.a.text || ''));

// ── Scion of the Ur-Dragon: "{2}: Search your library for a Dragon permanent card and put it into your graveyard. If you do,
//    Scion of the Ur-Dragon becomes a copy of that card until end of turn. Then shuffle." ──
row('Scion of the Ur-Dragon: finds Shivan Dragon, puts it in a\'s graveyard and is Shivan Dragon until end of turn', (H, a, d, e, L) => {
  const sc = H.put(a + ':Scion of the Ur-Dragon'); lib(H, a, ['Hill Giant', 'Shivan Dragon', 'Island']);
  const dsh = H.put(d + ':Shivan Dragon', 'graveyard');
  check(L + ': activated', !!H.activate(a + ':Scion of the Ur-Dragon', 0, { pool: ['C', 'C'] }));
  check(L + ': Shivan Dragon in a\'s graveyard, not in the library', H.z(a, 'graveyard').includes('Shivan Dragon') && !H.z(a, 'library').includes('Shivan Dragon'), H.z(a, 'graveyard'));
  check(L + ': it is Shivan Dragon 5/5', nm(sc) === 'Shivan Dragon' && H.G(a).chars(sc).power === 5 && H.G(a).chars(sc).toughness === 5, nm(sc));
  check(L + ': d\'s Shivan Dragon still in d\'s graveyard; e has no Dragon', dsh.zone === 'graveyard' && !H.bf(e).some(x => /Dragon/.test(x)));
  H.t.cleanup();
  check(L + ': cleanup: Scion of the Ur-Dragon again', nm(sc) === 'Scion of the Ur-Dragon' && H.G(a).chars(sc).power === 4, nm(sc));
  noGap(H, L);
});
row('Scion of the Ur-Dragon: no Dragon in the library: nothing found, it stays itself (if you do)', (H, a, d, e, L) => {
  const sc = H.put(a + ':Scion of the Ur-Dragon'); lib(H, a, ['Hill Giant', 'Island']); H.put(a + ':Shivan Dragon', 'graveyard');
  H.activate(a + ':Scion of the Ur-Dragon', 0, { pool: ['C', 'C'] });
  check(L + ': still Scion of the Ur-Dragon (the Shivan Dragon already in the graveyard is not "that card")', nm(sc) === 'Scion of the Ur-Dragon', nm(sc));
});

// ── Shadow Kin: "At the beginning of your upkeep, each player mills three cards. You may exile a creature card from among the
//    cards milled this way. If you do, this creature becomes a copy of that card, except it has this ability." ──
row('Shadow Kin: only e mills a creature; a exiles it from e\'s graveyard and Shadow Kin is that creature, with this ability', (H, a, d, e, L) => {
  const sk = H.put(a + ':Shadow Kin'); H.put(a + ':Serra Angel', 'graveyard');
  lib(H, a, ['Lightning Bolt', 'Divination', 'Island']); lib(H, d, ['Island', 'Divination', 'Lightning Bolt']); lib(H, e, ['Island', 'Hill Giant', 'Island']);
  upkeep(H, a);
  check(L + ': each player milled three', [a, d, e].every(s => H.z(s, 'library').length === 0), [a, d, e].map(s => H.z(s, 'library')));
  check(L + ': e\'s Hill Giant exiled', H.z(e, 'exile').includes('Hill Giant') && !H.z(e, 'graveyard').includes('Hill Giant'), H.z(e, 'graveyard'));
  check(L + ': a\'s Serra Angel (not milled this way) stays in a\'s graveyard', H.z(a, 'graveyard').includes('Serra Angel'));
  check(L + ': Shadow Kin is Hill Giant 3/3', nm(sk) === 'Hill Giant' && H.G(a).chars(sk).power === 3, nm(sk));
  check(L + ': it keeps the upkeep ability', trig(sk, /each player mills three cards/));
  H.t.cleanup();
  check(L + ': for good: still Hill Giant after cleanup', nm(sk) === 'Hill Giant', nm(sk));
  noGap(H, L);
});
row('Shadow Kin: no creature card milled: nothing exiled, it stays Shadow Kin', (H, a, d, e, L) => {
  const sk = H.put(a + ':Shadow Kin'); H.put(d + ':Hill Giant', 'graveyard');
  lib(H, a, ['Lightning Bolt', 'Island', 'Island']); lib(H, d, ['Island', 'Divination', 'Island']); lib(H, e, ['Island', 'Island', 'Island']);
  upkeep(H, a);
  check(L + ': d\'s old Hill Giant not taken', H.z(d, 'graveyard').includes('Hill Giant'));
  check(L + ': still Shadow Kin', nm(sk) === 'Shadow Kin', nm(sk));
  noGap(H, L);
});
person('Shadow Kin: the person chooses among the creature cards every player milled', (H, L) => {
  const sk = H.put('me:Shadow Kin');
  lib(H, 'me', ['Hill Giant', 'Island', 'Island']); lib(H, 'op', ['Serra Angel', 'Island', 'Island']); lib(H, 'op2', ['Island', 'Island', 'Island']);
  H.ans.exile_graveyard = ['Serra Angel'];
  upkeep(H, 'me');
  check(L + ': offered Hill Giant and Serra Angel', H.asked.some(x => /Hill Giant/.test(x) && /Serra Angel/.test(x)), H.asked);
  check(L + ': op\'s Serra Angel exiled; Shadow Kin is Serra Angel', H.z('op', 'exile').includes('Serra Angel') && nm(sk) === 'Serra Angel', nm(sk));
  check(L + ': my Hill Giant stays in my graveyard', H.z('me', 'graveyard').includes('Hill Giant'));
  noGap(H, L);
});

// ── Aurora Shifter: "At the beginning of combat on your turn, you may pay {E}{E}. When you do, this creature becomes a copy of
//    another target creature you control, except it has this ability and "Whenever this creature deals combat damage to a
//    player, you get that many {E}."" ──
row('Aurora Shifter: a pays {E}{E}; it becomes a\'s Serra Angel with both abilities; d\'s Shivan Dragon is no choice', (H, a, d, e, L) => {
  const au = H.put(a + ':Aurora Shifter'); const sa = H.put(a + ':Serra Angel'); const ds = H.put(d + ':Shivan Dragon'); H.put(e + ':Hill Giant');
  energy(H, a, 3);
  combat(H, a);
  check(L + ': one energy left', (H.G(a).you.pcounters || {}).energy === 1, H.G(a).you.pcounters);
  check(L + ': it is Serra Angel 4/4 flying', nm(au) === 'Serra Angel' && H.G(a).chars(au).power === 4 && H.G(a).chars(au).keywords.has('flying'), nm(au));
  check(L + ': it has this ability and the energy one', trig(au, /^At the beginning of combat on your turn, you may pay/) && trig(au, /^Whenever this creature deals combat damage to a player, you get that many/), au.def.triggers.map(r => r.a.text.slice(0, 40)));
  check(L + ': the other creatures unchanged', nm(sa) === 'Serra Angel' && nm(ds) === 'Shivan Dragon' && H.bf(e).includes('Hill Giant'));
  H.t.cleanup();
  check(L + ': for good: still Serra Angel after cleanup', nm(au) === 'Serra Angel', nm(au));
  noGap(H, L);
});
row('Aurora Shifter: one energy: it cannot pay, stays itself', (H, a, d, e, L) => {
  const au = H.put(a + ':Aurora Shifter'); H.put(a + ':Serra Angel'); energy(H, a, 1);
  combat(H, a);
  check(L + ': Aurora Shifter, the energy kept', nm(au) === 'Aurora Shifter' && (H.G(a).you.pcounters || {}).energy === 1, [nm(au), H.G(a).you.pcounters]);
});
row('Aurora Shifter: d\'s turn: its trigger is "on your turn" only', (H, a, d, e, L) => {
  const au = H.put(a + ':Aurora Shifter'); H.put(a + ':Serra Angel'); energy(H, a, 3);
  combat(H, d);
  check(L + ': still Aurora Shifter, 3 energy', nm(au) === 'Aurora Shifter' && (H.G(a).you.pcounters || {}).energy === 3, [nm(au), H.G(a).you.pcounters]);
});

// ── Kindred Charge: "Choose a creature type. For each creature you control of the chosen type, create a token that's a copy of
//    that creature. Those tokens gain haste. Exile them at the beginning of the next end step." ──
row('Kindred Charge: a names Elf; a copy of each of a\'s Elves, with haste, exiled at the next end step; d\'s Elf not copied', (H, a, d, e, L) => {
  H.put(a + ':Llanowar Elves'); H.put(a + ':Fyndhorn Elves'); H.put(a + ':Hill Giant'); H.put(d + ':Elvish Mystic'); H.put(e + ':Fyndhorn Elves');
  check(L + ': cast', !!H.cast(a + ':Kindred Charge', { pool: ['R', 'R', 'R', 'R', 'R', 'R'] }));
  const toks = H.G(a).bf.filter(o => o.isToken);
  check(L + ': two tokens, Llanowar Elves and Fyndhorn Elves', toks.length === 2 && toks.map(nm).sort().join() === 'Fyndhorn Elves,Llanowar Elves', toks.map(nm));
  check(L + ': both have haste', toks.every(o => H.G(a).chars(o).keywords.has('haste')));
  check(L + ': no Hill Giant copy; d and e have no tokens', !toks.some(o => nm(o) === 'Hill Giant') && !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  endStep(H, a);
  check(L + ': end step: the tokens are gone, the Elves stay', !H.G(a).bf.some(o => o.isToken) && H.bf(a).filter(x => /Elves/.test(x)).length === 2, H.bf(a));
  noGap(H, L);
});
person('Kindred Charge: the person names Giant: only Hill Giant is copied', (H, L) => {
  H.put('me:Llanowar Elves'); H.put('me:Hill Giant');
  H.ans.word = 'Giant';
  H.cast('me:Kindred Charge', { pool: ['R', 'R', 'R', 'R', 'R', 'R'] });
  const toks = H.G('me').bf.filter(o => o.isToken);
  check(L + ': one token, Hill Giant', toks.length === 1 && nm(toks[0]) === 'Hill Giant', toks.map(nm));
  noGap(H, L);
});

// ── Inalla, Archmage Ritualist: "Eminence — Whenever another nontoken Wizard you control enters, if Inalla is in the command zone
//    or on the battlefield, you may pay {1}. If you do, create a token that's a copy of that Wizard. The token gains haste. Exile
//    it at the beginning of the next end step." ──
row('Inalla: a\'s Prodigal Sorcerer enters: a pays {1}, a hasty token copy, exiled at the next end step; d\'s Wizard does nothing for a', (H, a, d, e, L) => {
  H.put(a + ':Inalla, Archmage Ritualist'); H.put(a + ':Sol Ring');
  H.cast(a + ':Prodigal Sorcerer', { pool: ['U', 'U', 'U'] }); H.settle();
  const toks = H.G(a).bf.filter(o => o.isToken);
  check(L + ': one token copy of Prodigal Sorcerer with haste', toks.length === 1 && nm(toks[0]) === 'Prodigal Sorcerer' && H.G(a).chars(toks[0]).keywords.has('haste'), toks.map(nm));
  H.cast(d + ':Prodigal Sorcerer', { pool: ['U', 'U', 'U'] }); H.settle();
  check(L + ': d\'s Wizard: no token for a or d', H.G(a).bf.filter(o => o.isToken).length === 1 && !H.G(d).bf.some(o => o.isToken));
  endStep(H, a);
  check(L + ': end step: the token is gone, the card stays', !H.G(a).bf.some(o => o.isToken) && H.bf(a).includes('Prodigal Sorcerer'), H.bf(a));
  noGap(H, L);
});
row('Inalla: a non-Wizard entering does nothing', (H, a, d, e, L) => {
  H.put(a + ':Inalla, Archmage Ritualist'); H.put(a + ':Sol Ring');
  H.cast(a + ':Hill Giant', { pool: ['R', 'R', 'R', 'R'] }); H.settle();
  check(L + ': no token', !H.G(a).bf.some(o => o.isToken), H.bf(a));
});
person('Inalla: the person declines to pay {1}: no token', (H, L) => {
  H.put('me:Inalla, Archmage Ritualist'); H.put('me:Sol Ring');
  H.ans.may_pay = false;
  H.cast('me:Prodigal Sorcerer', { pool: ['U', 'U', 'U'] }); H.settle();
  check(L + ': asked whether to pay', H.asked.some(x => /\{1\}|pay/i.test(x)), H.asked);
  check(L + ': no token', !H.G('me').bf.some(o => o.isToken), H.bf('me'));
});

console.log(`sim-part-t240: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
