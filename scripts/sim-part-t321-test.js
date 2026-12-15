#!/usr/bin/env node
'use strict';
// Part test T321 (14 Dec, words:copy_spell in real users' decks): rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows in scripts/fixtures/parts/t321-cards.json.
//   counter kinds  "copy it for each kind of counter among permanents you control" (Storm of Forms): read/copy_spell.js n
//                  'counter_kinds', the distinct counter kinds on the copier's own permanents only
//   becomes        "you may copy it, except the copy is a 1/1 Spirit in addition to its other types. Do this only once each
//                  turn." (Donal, Herald of Wings): rd.except.becomes, base 1/1 and the subtype, on the token the copy becomes
//   copy aims tok  "create a 1/1 red Soldier creature token with haste, then copy that spell. The copy targets that token."
//                  (Frontline Heroism): rd.aimLast, the copy's one target is the token made the step before
//   legend other   "Copy target activated or triggered ability you control from another legendary source that's not a
//                  commander" (The Peregrine Dynamo): abilities.legendOther
//   next loyalty   "copy the next loyalty ability you activate this turn when you activate it" (Jaya's Phoenix): form
//                  'next_loyalty', a once-only delayed trigger for the turn
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t321-cards.json')).cards;
const RD = require('../engine2/sim/read/copy_spell');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const cps = d => { const out = []; const walk = (es, a) => { for (const e of es || []) { if (!e) continue; if (e.op === 'copy_spell') out.push(RD.read(e, a, d)); walk(e.sub, a); } }; for (const a of d.abilities || []) walk(a.effects, a); return out; };

console.log('the reader');
row('reader', () => {
  const H = mk({ me: ['Storm of Forms', 'Donal, Herald of Wings', 'Frontline Heroism', 'The Peregrine Dynamo', "Jaya's Phoenix"] }, { ai: true, cards });
  const want = {
    'Storm of Forms': r => r.form === 'copy' && r.src === 'evt' && r.n.k === 'counter_kinds' && r.newTargets === 'may',
    'Donal, Herald of Wings': r => r.form === 'copy' && r.src === 'evt' && r.may && r.once && r.except && r.except.becomes && r.except.becomes.sub === 'Spirit',
    'Frontline Heroism': r => r.form === 'copy' && r.src === 'evt' && r.aimLast,
    'The Peregrine Dynamo': r => r.form === 'copy' && r.src === 'target' && r.ctl === 'you' && r.abilities && r.abilities.legendOther && !r.spells,
    "Jaya's Phoenix": r => r.form === 'next_loyalty',
  };
  for (const n of Object.keys(want)) { const rs = cps(H.def(n)); check(`${n}: read`, rs.length === 1 && !rs[0].unread && want[n](rs[0]), rs); }
});

console.log('Storm of Forms: one copy per kind of counter among your permanents');
row('Storm of Forms', () => {
  const H = mk({ me: ['Storm of Forms', 'Llanowar Elves', 'Jace Beleren'], op: ['Hill Giant', 'Llanowar Elves', 'Serra Angel'], op2: ['Serra Angel'] }, { ai: true, cards });
  const wb = H.put('me:Llanowar Elves'); H.G('me').addCounter(wb, '+1/+1', 1);
  const jb = H.put('me:Jace Beleren');
  const ob = H.put('op:Serra Angel'); H.G('op').addCounter(ob, '-1/-1', 1);   // another player's counter kind never counts
  H.put('op:Hill Giant'); H.put('op:Llanowar Elves'); H.put('op2:Serra Angel');
  const kinds = new Set(H.G('me').bf.flatMap(o => Object.keys(o.counters || {}).filter(k => o.counters[k] > 0)));
  check('me has two kinds (+1/+1, loyalty)', kinds.size === 2, [...kinds]);
  H.cast('me:Storm of Forms', { aim: 'op:Hill Giant' });
  const copies = H.log(/copy Storm of Forms/).length;
  check('copied twice', /×2/.test(H.log(/copy Storm of Forms/).join(' ')), H.log(/copy Storm of Forms/));
  const back = ['op', 'op2'].flatMap(s => H.z(s, 'hand').filter(n => ['Hill Giant', 'Llanowar Elves', 'Serra Angel'].includes(n)));
  check('two copies on the stack (the AI keeps the target: the copies and then the spell fizzle once it is gone)', H.log(/targeting op's Hill Giant/).length === 3 && H.log(/fizzles/).length === 2, H.log(/targeting|fizzles/));
  check('one permanent returned', back.length === 1, { back, copies });
  check('WHO: Hill Giant (the original target) returned to its owner op', H.z('op', 'hand').includes('Hill Giant'));
  check("WHO: the caster's own permanents stay", H.bf('me').includes('Llanowar Elves') && H.bf('me').includes('Jace Beleren'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Storm of Forms, no counters', () => {
  const H = mk({ me: ['Storm of Forms'], op: ['Hill Giant', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const ob = H.put('op:Llanowar Elves'); H.G('op').addCounter(ob, '+1/+1', 2); H.put('op:Hill Giant');
  H.cast('me:Storm of Forms', { aim: 'op:Hill Giant' });
  check('WHO: only an opponent has counters: no copy', H.log(/copy Storm of Forms/).length === 0, H.log(/copy Storm/));
  check('the spell itself resolved', H.z('op', 'hand').includes('Hill Giant'));
  check('Llanowar Elves stays', H.bf('op').includes('Llanowar Elves'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Donal, Herald of Wings: the copy is a 1/1 Spirit too, once each turn');
for (const seat of ['me', 'op']) row(`Donal on ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['Donal, Herald of Wings', 'Serra Angel x2', 'Hill Giant'], [other]: ['Serra Angel'], op2: [] }, { ai: seat !== 'me', cards });
  H.ans.may = true; H.ans.yesno = true;
  H.put(seat + ':Donal, Herald of Wings');
  H.cast(other + ':Serra Angel');
  check("WHO: another player's flying creature spell is not copied", H.G(other).bf.filter(o => o.def.name === 'Serra Angel').length === 1, H.bf(other));
  H.cast(seat + ':Hill Giant');
  check('a creature without flying: not copied', H.G(seat).bf.filter(o => o.def.name === 'Hill Giant').length === 1, H.bf(seat));
  H.cast(seat + ':Serra Angel');
  const angels = H.G(seat).bf.filter(o => o.def.name === 'Serra Angel');
  check('Serra Angel and a token copy', angels.length === 2 && angels.filter(o => o.isToken || o.token).length === 1, angels.map(o => [o.def.name, !!(o.isToken || o.token)]));
  const tok = angels.find(o => o.isToken || o.token);
  if (tok) { const c = (tok.home || H.G(seat)).chars(tok); check('the token is a 1/1', c.power === 1 && c.toughness === 1, [c.power, c.toughness]);
    check('the token is a Spirit Angel', tok.def.subLc.includes('spirit') && tok.def.subLc.includes('angel'), tok.def.subLc);
    check('the token keeps flying', c.keywords.has('flying'), [...c.keywords]); }
  const real = angels.find(o => !(o.isToken || o.token));
  if (real) { const c = (real.home || H.G(seat)).chars(real); check('the cast Serra Angel stays a 4/4', c.power === 4 && c.toughness === 4, [c.power, c.toughness]); }
  const n0 = H.G(seat).bf.length;
  H.cast(seat + ':Serra Angel');
  const a2 = H.G(seat).bf.filter(o => o.def.name === 'Serra Angel');
  check('second flier this turn: once each turn, not copied', a2.length === 3 && H.G(seat).bf.length === n0 + 1, a2.length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Frontline Heroism: a Soldier token, and a copy aimed at it');
for (const seat of ['me', 'op']) row(`Frontline Heroism on ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['Frontline Heroism', 'Giant Growth x2', 'Hill Giant', 'Lightning Bolt'], [other]: ['Giant Growth', 'Grizzly Bears'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put(seat + ':Frontline Heroism');
  const sold0 = H.G(seat).bf.filter(o => o.def.name === 'Soldier').length;
  check('enters: one Soldier', sold0 === 1, H.bf(seat));
  H.put(seat + ':Hill Giant'); H.put('op2:Hill Giant');
  H.cast(seat + ':Giant Growth', { aim: seat + ':Hill Giant' });
  const sold = H.G(seat).bf.filter(o => o.def.name === 'Soldier');
  check('a second Soldier is made', sold.length === 2, H.bf(seat));
  check('Hill Giant got +3/+3 once', H.pt(seat + ':Hill Giant') === '6/6', H.pt(seat + ':Hill Giant'));
  const nw = sold.find(o => o !== H.G(seat).bf.find(x => x.def.name === 'Soldier'));
  if (nw) { const c = (nw.home || H.G(seat)).chars(nw); check('the copy targets the new token: 4/4', c.power === 4 && c.toughness === 4, [c.power, c.toughness]); }
  const old = H.G(seat).bf.find(x => x.def.name === 'Soldier'); { const c = H.G(seat).chars(old); check('the first Soldier stays 1/1', c.power === 1, [c.power, c.toughness]); }
  check("WHO: op2's Hill Giant is untouched", H.pt('op2:Hill Giant') === '3/3', H.pt('op2:Hill Giant'));
  // a spell aimed at an opponent's creature does not trigger it
  const n = H.G(seat).bf.filter(o => o.def.name === 'Soldier').length;
  H.cast(seat + ':Lightning Bolt', { aim: 'op2:Hill Giant' });
  check('a spell at an opponent creature: no trigger', H.G(seat).bf.filter(o => o.def.name === 'Soldier').length === n, H.bf(seat));
  // another player's spell does not trigger it
  H.put(other + ':Grizzly Bears');
  H.cast(other + ':Giant Growth', { aim: other + ':Grizzly Bears' });
  check("WHO: another player's spell: no trigger", H.G(seat).bf.filter(o => o.def.name === 'Soldier').length === n && H.G(other).bf.filter(o => o.def.name === 'Soldier').length === 0, [H.bf(seat), H.bf(other)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Peregrine Dynamo: copies an ability of another legendary source of yours');
for (const seat of ['me', 'op']) row(`Peregrine Dynamo on ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['The Peregrine Dynamo', 'Kamahl, Pit Fighter', 'Prodigal Sorcerer'], [other]: ['Kamahl, Pit Fighter', 'Hill Giant'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G(seat), dyn = H.put(seat + ':The Peregrine Dynamo'), k = H.put(seat + ':Kamahl, Pit Fighter'), ps = H.put(seat + ':Prodigal Sorcerer');
  H.put(other + ':Kamahl, Pit Fighter');
  const T = H.t;
  const lifeOp2 = H.G('op2').you.life, lifeO = H.G(other).you.life;
  // nothing to copy: the Dynamo can't be activated
  g.you.pool.push('C'); check('no ability on the stack: not activatable', !g.activatable(dyn, dyn.def.activated[0]), null); g.you.pool.length = 0;
  // Kamahl's ability on the stack, aimed at op2; the Dynamo copies it
  T.active = g; const run0 = T.run; T.run = () => {};
  H.aim(g, 'player:op2'); g.activate(k, k.def.activated[0], g.activatable(k, k.def.activated[0]));
  g.you.pool.push('C'); const info = g.activatable(dyn, dyn.def.activated[0]);
  check('a legendary source of yours: activatable', !!info);
  if (info) g.activate(dyn, dyn.def.activated[0], info);
  T.run = run0; H.settle();
  check('WHO: op2 took 3 twice (the ability and its copy)', H.G('op2').you.life === lifeOp2 - 6, H.life());
  check(`WHO: ${other} was not hit`, H.G(other).you.life === lifeO, H.life());
  // a non-legendary source (Prodigal Sorcerer): not a legal target
  T.run = () => {}; H.aim(g, 'player:op2'); g.activate(ps, ps.def.activated[0], g.activatable(ps, ps.def.activated[0]));
  dyn.tapped = false; g.dirty(); g.you.pool.push('C');
  check('a non-legendary source: not activatable', !g.activatable(dyn, dyn.def.activated[0]));
  g.you.pool.length = 0; T.run = run0; H.settle();
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Jaya's Phoenix: the next loyalty ability this turn is copied");
row("Jaya's Phoenix", () => {
  const H = mk({ me: ["Jaya's Phoenix", 'Jace Beleren', 'Ajani Goldmane'], op: ['Jace Beleren'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ph = H.put("me:Jaya's Phoenix"), jb = H.put('me:Jace Beleren');
  const rec = ph.def.triggers.find(r => r.a && /combat damage/.test(r.a.text || ''));
  g.queue.push({ src: ph, rec, evt: { obj: ph } }); H.settle();
  check('the delayed trigger is armed', H.log(/next loyalty ability/).length === 1, H.log(/loyalty/));
  const hand = s => H.G(s).you.hand.length, h0 = ['me', 'op', 'op2'].map(hand);
  H.activate('me:Jace Beleren', 0, { loyalty: true });
  const plus = jb.def.loyaltyAbilities.findIndex(r => r.loyalty === 2);
  const h1 = ['me', 'op', 'op2'].map(hand);
  check('Jace +2 (each player draws a card) copied: each player drew two', plus === 0 && h1.every((n, i) => n === h0[i] + 2), { h0, h1 });
  // used once: the next loyalty ability this turn (Ajani's +1: gain 2 life) is not copied
  const aj = H.put('me:Ajani Goldmane'), life0 = H.G('me').you.life;
  H.activate('me:Ajani Goldmane', 0, { loyalty: true });
  check('used once: the next loyalty ability is not copied (2 life, not 4)', H.G('me').you.life === life0 + 2, H.life());
  // an opponent's loyalty ability is never copied
  const oj = H.put('op:Jace Beleren');
  const h2 = ['me', 'op', 'op2'].map(hand);
  H.activate('op:Jace Beleren', 0, { loyalty: true });
  const h3 = ['me', 'op', 'op2'].map(hand);
  check("WHO: an opponent's loyalty ability is not copied", h3.every((n, i) => n === h2[i] + 1), { h2, h3 });
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spelltwine: both exiled cards copied and the copies cast, free and not optional');
for (const seat of ['me', 'op']) row(`Spelltwine on ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ [seat]: ['Spelltwine', 'Divination'], [other]: ['Lightning Bolt'], op2: [] }, { ai: seat !== 'me', cards });
  H.ans.may = false; H.ans.yesno = false;   // the person declining every "may" changes nothing: the casts are not optional
  H.put(seat + ':Divination', 'graveyard'); H.put(other + ':Lightning Bolt', 'graveyard'); H.put(seat + ':Spelltwine', 'hand');
  const lib0 = H.G(seat).you.library.length, lifeO = H.G(other).you.life, lifeO2 = H.G('op2').you.life, lifeMe = H.G(seat).you.life;
  H.cast(seat + ':Spelltwine', { aim: 'player:op2' });
  check('Divination and Lightning Bolt exiled from their graveyards', H.z(seat, 'exile').includes('Divination') && H.z(other, 'exile').includes('Lightning Bolt'), [H.z(seat, 'exile'), H.z(other, 'exile')]);
  check('Spelltwine exiled', H.z(seat, 'exile').includes('Spelltwine'), H.z(seat, 'exile'));
  check('WHO: the caster drew two (the Divination copy)', H.G(seat).you.library.length === lib0 - 2, lib0 - H.G(seat).you.library.length);
  const lost = { [seat]: lifeMe - H.G(seat).you.life, [other]: lifeO - H.G(other).you.life, op2: lifeO2 - H.G('op2').you.life };
  check('WHO: the Bolt copy, cast by the caster, hit an opponent of the caster for 3', lost[seat] === 0 && lost[other] + lost.op2 === 3, lost);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
