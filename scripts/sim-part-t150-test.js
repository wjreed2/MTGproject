#!/usr/bin/env node
'use strict';
// Part test T150: permanent cast / activate / block rules that were the ONLY blocker of their cards (words:restriction*),
// read as table locks (read/restriction.js LOCKS -> Table#locksOn) and enforced there:
//  - "Players can't cast spells during combat" (Basandra): the card entry is now read as the existing no_combat_cast lock.
//  - "During combat, players can't cast instant spells or activate abilities that aren't mana abilities" (Hand to Hand).
//  - "Players can cast spells [and activate abilities] only during their own turns" (Dosan, City of Solitude; lock own_turn).
//  - "Players can't cast spells from graveyards or activate abilities of cards in graveyards" (Ashes of the Abhorrent;
//    cast_from + actsFrom, Table#zoneActBanWhy from Game#graveyardActivatable).
//  - "As long as this creature is attacking, defending player can't cast spells" (Wardscale Dragon; only the player it attacks).
//  - "Black creatures can't block" (Razorjaw Oni; lock no_block_all, Table#canBlock, every seat's creatures of that colour).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a) and checks the next seat (d) and the
// one after (e). Cards: scripts/fixtures/parts/t150-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t150-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of (opts && opts.seats) || S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const at = (H, seat, phase) => { const g = H.G(seat); H.t.active = g; for (const x of H.t.games) { x.phase = phase; x.combat = null; } H.t.epoch = (H.t.epoch || 0) + 1; };
const fill = g => { for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C', 'C', 'C'])) g.you.pool.push(m); };
const canCast = (H, s, name, zone) => { const g = H.G(s); const ob = H.find(s + ':' + name, [zone || 'hand']) || H.put(s + ':' + name, zone || 'hand'); fill(g); const ok = !!g.castable(ob, zone || 'hand') && !H.t.cantCastWhy(g, ob); g.you.pool.length = 0; return ok; };
const mayAct = (H, s, name, k) => { const { g, o } = H.ref(s + ':' + name); fill(g); const ok = !!g.activatable(o, o.def.activated[k || 0]); g.you.pool.length = 0; return ok; };
const manaOk = (H, s, name) => { const { g, o } = H.ref(s + ':' + name); return !H.t.cantActivateWhy(g, o); };

row('Basandra: no player casts a spell during combat (any seat\'s combat); main phases are fine', (H, a, d, e, L) => {
  H.put(a + ':Basandra, Battle Seraph');
  at(H, d, 'combat');
  for (const s of [a, d, e]) check(L + ': ' + s + ' can\'t cast Lightning Bolt in d\'s combat', !canCast(H, s, 'Lightning Bolt'));
  at(H, d, 'main1');
  for (const s of [a, d, e]) check(L + ': ' + s + ' can cast Lightning Bolt in d\'s main phase', canCast(H, s, 'Lightning Bolt'));
  noGap(H, L);
});
row('Hand to Hand: during combat no instant and no non-mana activation; sorcery-speed spells and mana abilities unaffected', (H, a, d, e, L) => {
  H.put(a + ':Hand to Hand'); for (const s of [a, d, e]) { H.put(s + ':Prodigal Pyromancer'); H.put(s + ':Llanowar Elves'); }
  at(H, a, 'combat');
  for (const s of [a, d, e]) {
    check(L + ': ' + s + ' can\'t cast Lightning Bolt (instant)', !canCast(H, s, 'Lightning Bolt'));
    check(L + ': ' + s + ' can\'t activate Prodigal Pyromancer', !mayAct(H, s, 'Prodigal Pyromancer'));
    check(L + ': ' + s + '\'s Llanowar Elves can still tap for mana', manaOk(H, s, 'Llanowar Elves'));
  }
  at(H, a, 'main1');
  for (const s of [a, d, e]) { check(L + ': ' + s + ' main phase: Lightning Bolt castable', canCast(H, s, 'Lightning Bolt')); check(L + ': ' + s + ' main phase: Pyromancer activatable', mayAct(H, s, 'Prodigal Pyromancer')); }
  noGap(H, L);
});
row('Dosan: each player casts spells only during their own turn', (H, a, d, e, L) => {
  H.put(a + ':Dosan the Falling Leaf'); for (const s of [a, d, e]) H.put(s + ':Prodigal Pyromancer');
  at(H, d, 'main1');
  check(L + ': d (active) can cast Lightning Bolt', canCast(H, d, 'Lightning Bolt'));
  check(L + ': a (not active) can\'t', !canCast(H, a, 'Lightning Bolt'));
  check(L + ': e (not active) can\'t', !canCast(H, e, 'Lightning Bolt'));
  check(L + ': activating abilities is not restricted (a\'s Pyromancer on d\'s turn)', mayAct(H, a, 'Prodigal Pyromancer'));
  at(H, a, 'main1');
  check(L + ': a can on its own turn', canCast(H, a, 'Lightning Bolt'));
  noGap(H, L);
});
row('City of Solitude: off-turn players neither cast nor activate (mana abilities included, 605.1a)', (H, a, d, e, L) => {
  H.put(a + ':City of Solitude'); for (const s of [a, d, e]) { H.put(s + ':Prodigal Pyromancer'); H.put(s + ':Llanowar Elves'); }
  at(H, e, 'main1');
  for (const s of [a, d]) {
    check(L + ': ' + s + ' can\'t cast Lightning Bolt on e\'s turn', !canCast(H, s, 'Lightning Bolt'));
    check(L + ': ' + s + ' can\'t activate Prodigal Pyromancer on e\'s turn', !mayAct(H, s, 'Prodigal Pyromancer'));
    check(L + ': ' + s + '\'s Llanowar Elves can\'t tap for mana on e\'s turn', !manaOk(H, s, 'Llanowar Elves'));
  }
  check(L + ': e (active) casts and activates', canCast(H, e, 'Lightning Bolt') && mayAct(H, e, 'Prodigal Pyromancer') && manaOk(H, e, 'Llanowar Elves'));
  noGap(H, L);
});
row('Ashes of the Abhorrent: no flashback from a graveyard, no graveyard ability; a hand cast and a battlefield ability are fine', (H, a, d, e, L) => {
  H.put(a + ':Ashes of the Abhorrent');
  for (const s of [a, d, e]) {
    check(L + ': ' + s + ' can\'t flash back Think Twice', !canCast(H, s, 'Think Twice', 'graveyard'));
    const sk = H.put(s + ':Reassembling Skeleton', 'graveyard'); const g = H.G(s); fill(g);
    check(L + ': ' + s + ' can\'t return Reassembling Skeleton from the graveyard', !g.graveyardActivatable(sk, sk.def.gyAbilities[0])); g.you.pool.length = 0;
    check(L + ': ' + s + ' can cast Lightning Bolt from hand', canCast(H, s, 'Lightning Bolt'));
  }
  at(H, a, 'main1'); H.put(d + ':Prodigal Pyromancer');
  check(L + ': d\'s Prodigal Pyromancer (battlefield) still activatable', mayAct(H, d, 'Prodigal Pyromancer'));
  noGap(H, L);
});
row('Without Ashes the Skeleton returns from the graveyard (the check is the lock\'s)', (H, a, d, e, L) => {
  const sk = H.put(a + ':Reassembling Skeleton', 'graveyard'); const g = H.G(a); at(H, a, 'main1'); fill(g);
  check(L + ': activatable', !!g.graveyardActivatable(sk, sk.def.gyAbilities[0]));
}, { seats: ['me'] });
row('Wardscale Dragon: while it attacks, only the defending player can\'t cast spells', (H, a, d, e, L) => {
  const wd = H.put(a + ':Wardscale Dragon'); at(H, a, 'combat');
  check(L + ': before it attacks, d can cast Lightning Bolt', canCast(H, d, 'Lightning Bolt'));
  wd.attacking = true; wd.defending = { game: H.G(d) };
  check(L + ': attacking d: d can\'t cast Lightning Bolt', !canCast(H, d, 'Lightning Bolt'));
  check(L + ': e (not attacked) can', canCast(H, e, 'Lightning Bolt'));
  check(L + ': its controller can', canCast(H, a, 'Lightning Bolt'));
  wd.attacking = false;
  check(L + ': after combat d can again', canCast(H, d, 'Lightning Bolt'));
  noGap(H, L);
});
row('Razorjaw Oni: no black creature blocks (any seat\'s, its own too); red creatures do', (H, a, d, e, L) => {
  H.put(a + ':Razorjaw Oni'); const att = H.put(d + ':Craw Wurm');
  for (const s of [a, e]) {
    const bk = H.put(s + ':Drudge Skeletons'), rd = H.put(s + ':Hill Giant');
    check(L + ': ' + s + '\'s Drudge Skeletons can\'t block', !H.t.canBlock(H.G(s), bk, H.G(d), att));
    check(L + ': ' + s + '\'s Hill Giant can block', H.t.canBlock(H.G(s), rd, H.G(d), att));
  }
  const oni = H.ref(a + ':Razorjaw Oni').o;
  check(L + ': Razorjaw Oni itself (black) can\'t block', !H.t.canBlock(H.G(a), oni, H.G(d), att));
  noGap(H, L);
});

console.log(`sim-part-t150: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
