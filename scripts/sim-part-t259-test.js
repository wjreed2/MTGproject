#!/usr/bin/env node
'use strict';
// Part test T259: delayed triggers made by a Saga chapter, a mana ability or a one-shot effect (603.7c): "when you next cast
// <a spell> this turn" and "whenever <event> this turn".
//  - "When you next cast an instant or sorcery spell with mana value 4 or less this turn, copy that spell" (Dual Strike,
//    Gadwick's First Duel III): read/branch.js turn_when with once and event cast_spell; the head ("Whenever you cast …") is read
//    by read/trigger_cast_spell.js, its effect when it triggers (effects.js turnWhen). A head that reader cannot read (Loki's
//    "less than or equal to Loki's power") stays words.
//  - "copy it twice" (Summon: G.F. Cerberus III): read/copy_spell.js form 'next' rd.times; the chapter's ability word "Double —"
//    is no doubling (read/keyword.js noAw).
//  - "The next red or green creature spell you cast this turn can be cast without paying its mana cost" (World War Hulk I):
//    read/cost.js turnCutWords free; Game#spellCost.
//  - "II, III — Whenever a creature you control enters this turn, …" (Thunder of Unity) filed as a standing etb trigger
//    "during chapters II and III": refiled as the chapter ability making the delayed trigger (cards.js).
//  - "{T}: Add {C}{C}. When you next cast a spell with {X} in its mana cost this turn, you draw a card and gain half X life"
//    (Brass Infiniscope) filed as a standing cast trigger: refiled into the mana ability (cards.js), a rider of the mana ability
//    (read/add_mana.js); X is that spell's X (Game#_triggerCtx).
//  - "{T}: Add {G}. When you next cast a Bird creature spell this turn, it enters with an additional +1/+1 counter on it"
//    (Chocobo Camp): read/put_counter.js next_cast with spell words.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t259-cards.json')).cards;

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
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); H.t.active = H.G('me'); H.G('me').phase = 'main1'; fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const K = { keepTurn: true };
const copies = (H, name) => H.log(new RegExp('copy ' + name + ' ×(\\d)')).map(l => +/×(\d)/.exec(l)[1]);
const lore = (H, s, o) => { H.G(s).addCounter(o, 'lore', 1); H.settle(); };
const life = (H, s) => H.G(s).you.life;

// ── Dual Strike: "When you next cast an instant or sorcery spell with mana value 4 or less this turn, copy that spell." ──
row('Dual Strike: the next small instant is copied once; a creature spell, a big X spell and other players\' spells are not', (H, a, d, e, L) => {
  H.cast(a + ':Dual Strike', K);
  H.cast(d + ':Lightning Bolt', { keepTurn: true, aim: 'player:' + e });
  check(L + ': d\'s Lightning Bolt is not copied (only its controller\'s spells)', copies(H, 'Lightning Bolt').length === 0, H.log(/cop/));
  H.cast(a + ':Shivan Dragon', K);
  H.cast(a + ':Fireball', { keepTurn: true, x: 4, aim: 'player:' + d });
  check(L + ': Shivan Dragon and Fireball with X 4 (mana value 5) are not copied', copies(H, 'Shivan Dragon').length + copies(H, 'Fireball').length === 0, H.log(/cop/));
  const l0 = life(H, d);
  H.cast(a + ':Divination', K);
  check(L + ': Divination is copied once', copies(H, 'Divination').join() === '1', H.log(/cop/));
  H.cast(a + ':Opt', K);
  check(L + ': Opt (later) is not copied: once', copies(H, 'Opt').length === 0, H.log(/cop/));
  check(L + ': d\'s life untouched by the copies', life(H, d) === l0);
  noGap(H, L);
});
row('Dual Strike: the delayed trigger ends with the turn', (H, a, d, e, L) => {
  H.cast(a + ':Dual Strike', K);
  H.turn(d, {}); H.t.active = H.G(a); H.G(a).phase = 'main1';
  H.cast(a + ':Opt', K);
  check(L + ': Opt next turn is not copied', copies(H, 'Opt').length === 0, H.log(/cop/));
});

// ── Gadwick's First Duel III: "When you next cast an instant or sorcery spell with mana value 3 or less this turn, copy that spell." ──
row('Gadwick\'s First Duel III: the Saga is sacrificed, its delayed trigger copies the next small spell', (H, a, d, e, L) => {
  const g = H.put(a + ':Gadwick\'s First Duel'); lore(H, a, g); lore(H, a, g);
  check(L + ': the Saga is sacrificed after III', g.zone === 'graveyard', g.zone);
  H.cast(a + ':Fireball', { keepTurn: true, x: 3, aim: 'player:' + d });
  check(L + ': Fireball with X 3 (mana value 4) is not copied', copies(H, 'Fireball').length === 0, H.log(/cop/));
  H.cast(a + ':Lightning Bolt', { keepTurn: true, aim: 'player:' + d });
  check(L + ': Lightning Bolt is copied once', copies(H, 'Lightning Bolt').join() === '1', H.log(/cop/));
  noGap(H, L);
});

// ── Summon: G.F. Cerberus: "II — Double — When you next cast an instant or sorcery spell this turn, copy it. …
//    III — Triple — When you next cast an instant or sorcery spell this turn, copy it twice. …" ──
row('Summon: G.F. Cerberus: II copies the next instant once; III copies the next one twice, after the Saga is gone', (H, a, d, e, L) => {
  const sg = H.put(a + ':Summon: G.F. Cerberus'); lore(H, a, sg);
  H.cast(a + ':Shivan Dragon', K);
  check(L + ': a creature spell is not copied', copies(H, 'Shivan Dragon').length === 0);
  const l0 = life(H, d);
  H.cast(a + ':Lightning Bolt', { keepTurn: true, aim: 'player:' + d });
  check(L + ': II: Lightning Bolt copied once', copies(H, 'Lightning Bolt').join() === '1', H.log(/cop/));
  check(L + ': d took 6 (Bolt and its copy)', life(H, d) === l0 - 6, life(H, d) - l0);
  lore(H, a, sg);
  check(L + ': sacrificed after III', sg.zone === 'graveyard', sg.zone);
  H.cast(a + ':Divination', K);
  check(L + ': III: Divination copied twice', copies(H, 'Divination').join() === '2', H.log(/cop/));
  H.cast(a + ':Opt', K);
  check(L + ': Opt after it: not copied', copies(H, 'Opt').length === 0);
  noGap(H, L);
});
person('Summon: G.F. Cerberus III on the person\'s seat: the copies are made', (H, L) => {
  const sg = H.put('me:Summon: G.F. Cerberus'); lore(H, 'me', sg); lore(H, 'me', sg);
  H.cast('me:Divination', K);
  check(L + ': both chapters\' delayed triggers (II and III, one turn) copy it: three copies', copies(H, 'Divination').reduce((x, y) => x + y, 0) === 3, H.log(/cop/));
  noGap(H, L);
});

// ── World War Hulk I: "The next red or green creature spell you cast this turn can be cast without paying its mana cost." ──
row('World War Hulk I: the next red or green creature spell costs nothing; a white one costs full; only the next one', (H, a, d, e, L) => {
  H.put(a + ':World War Hulk'); const A = H.G(a);
  const sa = H.put(a + ':Serra Angel', 'hand'), sh = H.put(a + ':Shivan Dragon', 'hand'), hg = H.put(a + ':Hill Giant', 'hand');
  check(L + ': Serra Angel (white) still costs {3}{W}{W}', A.spellCost(sa, 'hand').generic === 3 && A.spellCost(sa, 'hand').pips.length === 2, A.spellCost(sa, 'hand'));
  check(L + ': d\'s Shivan Dragon costs full (the cut is a\'s)', H.G(d).spellCost(H.put(d + ':Shivan Dragon', 'hand'), 'hand').generic === 4);
  const c = A.spellCost(sh, 'hand');
  check(L + ': Shivan Dragon costs nothing', c.generic === 0 && !c.pips.length, c);
  check(L + ': cast with no mana', !!H.cast(a + ':Shivan Dragon', { keepTurn: true, noMana: true }) && H.bf(a).includes('Shivan Dragon'), H.bf(a));
  check(L + ': Hill Giant (the one after) costs {3}{R}', A.spellCost(hg, 'hand').generic === 3 && A.spellCost(hg, 'hand').pips.length === 1, A.spellCost(hg, 'hand'));
  noGap(H, L);
});

// ── Thunder of Unity: "I — You draw two cards and you lose 2 life. II, III — Whenever a creature you control enters this turn,
//    each opponent loses 1 life and you gain 1 life." ──
row('Thunder of Unity: II makes a turn-long trigger: a\'s creatures entering drain each opponent; d\'s do not; it ends with the turn', (H, a, d, e, L) => {
  const sg = H.put(a + ':Thunder of Unity');
  const l0 = [a, d, e].map(s => life(H, s));
  check(L + ': I: a lost 2 life, nobody else changed', life(H, a) === l0[0] && life(H, d) === l0[1], [a, d, e].map(s => life(H, s)));
  H.put(a + ':Hill Giant');
  check(L + ': before II, a creature entering does nothing', life(H, d) === l0[1] && life(H, a) === l0[0]);
  lore(H, a, sg);
  H.put(a + ':Walking Corpse');
  check(L + ': II: each opponent lost 1, a gained 1', life(H, d) === l0[1] - 1 && life(H, e) === l0[2] - 1 && life(H, a) === l0[0] + 1, [a, d, e].map(s => life(H, s)));
  H.put(d + ':Llanowar Elves');
  check(L + ': d\'s creature entering: nothing', life(H, d) === l0[1] - 1 && life(H, a) === l0[0] + 1, [a, d, e].map(s => life(H, s)));
  check(L + ': the Saga is still there (its last chapter is III)', sg.zone === 'battlefield', sg.zone);
  H.turn(d, {});
  H.put(a + ':Serra Angel');
  check(L + ': next turn: no drain', life(H, d) === l0[1] - 1 && life(H, a) === l0[0] + 1, [a, d, e].map(s => life(H, s)));
  noGap(H, L);
});

// ── Brass Infiniscope: "{T}: Add {C}{C}. When you next cast a spell with {X} in its mana cost this turn, you draw a card and gain
//    half X life, rounded down." ──
row('Brass Infiniscope: its mana pays for Fireball X 5: a draws one card and gains 2 life; once', (H, a, d, e, L) => {
  for (let i = 0; i < 5; i++) H.put(a + ':Mountain');
  const bi = H.put(a + ':Brass Infiniscope'); H.G(a).dirty();
  const h0 = H.G(a).you.hand.length, l0 = life(H, a);
  H.cast(a + ':Fireball', { keepTurn: true, noMana: true, x: 5, aim: 'player:' + d });
  check(L + ': Brass Infiniscope was tapped for the Fireball', bi.tapped, H.bf(a));
  check(L + ': one trigger: drew one, gained 2 (half of X 5, rounded down)', H.log(/Infiniscope\) triggers/).length === 1 && life(H, a) === l0 + 2 && H.G(a).you.hand.length === h0 + 1, [life(H, a) - l0, H.G(a).you.hand.length - h0]);
  H.cast(a + ':Blaze', { keepTurn: true, x: 4, aim: 'player:' + d });
  check(L + ': Blaze after it: no second trigger', H.log(/Infiniscope\) triggers/).length === 1 && life(H, a) === l0 + 2, H.log(/Infiniscope/));
  noGap(H, L);
});
row('Brass Infiniscope: a spell without {X} does not use it up; d\'s X spell does not trigger it', (H, a, d, e, L) => {
  H.put(a + ':Island');
  const bi = H.put(a + ':Brass Infiniscope'); H.G(a).dirty();
  const l0 = life(H, a), h0 = H.G(a).you.hand.length;
  H.cast(a + ':Divination', { keepTurn: true, noMana: true });
  check(L + ': Infiniscope tapped for Divination', bi.tapped);
  H.cast(d + ':Fireball', { keepTurn: true, x: 4, aim: 'player:' + e });
  check(L + ': d\'s Fireball: no trigger', H.log(/Infiniscope\) triggers/).length === 0, H.log(/Infiniscope/));
  const l1 = life(H, a);   // (d's Fireball may be divided onto a)
  H.cast(a + ':Fireball', { keepTurn: true, x: 3, aim: 'player:' + d });
  check(L + ': a\'s Fireball X 3 (after Divination): draws one, gains 1', H.log(/Infiniscope\) triggers/).length === 1 && life(H, a) === l1 + 1 && H.G(a).you.hand.length === h0 + 2 + 1 - 0, [life(H, a) - l1, H.G(a).you.hand.length - h0, l0]);
  noGap(H, L);
});

// ── Chocobo Camp: "{T}: Add {G}. When you next cast a Bird creature spell this turn, it enters with an additional +1/+1 counter on it." ──
row('Chocobo Camp: its mana makes the next Bird creature spell enter with a +1/+1 counter; a non-Bird does not take it', (H, a, d, e, L) => {
  const A = H.G(a); for (let i = 0; i < 3; i++) H.put(a + ':Mountain'); const cc = H.put(a + ':Chocobo Camp'); cc.tapped = false; A.dirty();   // (it enters tapped)
  check(L + ': Hill Giant cast with the Camp\'s green and three Mountains', !!H.cast(a + ':Hill Giant', { keepTurn: true, noMana: true }) && cc.tapped, H.bf(a));
  check(L + ': Hill Giant has no counter', H.ctr(a + ':Hill Giant') === 0, H.ctr(a + ':Hill Giant'));
  H.cast(d + ':Birds of Paradise', K);
  check(L + ': d\'s Birds of Paradise has no counter', H.ctr(d + ':Birds of Paradise') === 0);
  H.cast(a + ':Birds of Paradise', K);
  check(L + ': a\'s Birds of Paradise enters with one +1/+1 counter', H.ctr(a + ':Birds of Paradise') === 1, H.ctr(a + ':Birds of Paradise'));
  noGap(H, L);
});

console.log(`sim-part-t259: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
