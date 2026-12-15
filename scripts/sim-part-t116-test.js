#!/usr/bin/env node
'use strict';
// T116 (12 Dec): silent-fault audit of TARGETING and the STACK on verified cards, played on the three-seat table of
// scripts/sim-seat-harness.js (each row at every seat: a = the acting seat, d = the next seat, e = the one after).
//   protection  a target with protection from the spell's quality is no legal choice as the spell is cast (702.16b): another
//               legal target is chosen (effects.js chosen); the person's legal check counts protection on their own
//               creatures too, and a protection from another quality does not stop the spell (legal.js targetable)
//   copies      a copy whose target player changes keeps "that player" with it (Twincast / Reverberate on Sign in Blood:
//               the new target draws AND loses the life; copyTargets carries tpFollow)
//   damage      "N damage to <target> and M damage to <someone else>": the first recipient is read from its own words only
//               (Psionic Blast, Char, Forge Devil, Goblin Artillery dealt the targeted damage to their controller), and
//               "another target creature" is a creature, not any target (Olivia Voldaren, Ravenous Tyrannosaurus)
//   fizzle      one of two targets illegal: the rest still happens; all illegal: nothing (608.2b)
//   stack       APNAP order of simultaneous triggers (603.3b), ward on abilities, Stifle on a trigger, "can't be countered",
//               "unless its controller pays", "up to" with no target, "target creature an opponent controls"
// Card rows + IR: scripts/fixtures/parts/t116-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t116-cards.json').cards;
const L = require('../engine2/live/legal');
const SEATS = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
let passed = 0, failed = 0;
function check(label, ok, det) { if (ok) passed++; else { failed++; console.log('FAIL ' + label + (det !== undefined ? ' :: ' + JSON.stringify(det).slice(0, 400) : '')); } }
const table = opts => mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts || {}));
const life = (H, s) => H.G(s).you.life;
const has = (H, s, n) => H.bf(s).some(x => x.replace(/\(T\)$/, '') === n);
function rows(name, fn, seats) {
  for (const a of seats || SEATS) { const d = NX[a], e = NX[d], label = name + ' [' + a + ']';
    try { fn(a, d, e, (what, ok, det) => check(label + ': ' + what, ok, det)); } catch (err) { check(label + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); } }
}
const defOf = n => { const H = table(); return H.def(n); };
const rdOf = (n, i) => { const d = defOf(n); const es = []; for (const k of ['statics', 'triggers', 'activated']) for (const r of d[k] || []) for (const x of (r.a && r.a.effects) || []) if (x.op === 'damage') es.push(x); return es[i || 0] && es[i || 0].rd; };

// ── protection at announcement (effects.js chosen) ──
rows('Murder: pro-black White Knight is no target, the other creature is', (a, d, e, ok) => {
  const H = table(); H.put(d + ':White Knight'); H.put(e + ':Savannah Lions');
  H.cast(a + ':Murder', { pool: 'BBC', aim: d + ':White Knight' });
  ok('White Knight stays', has(H, d, 'White Knight'), H.bf(d)); ok('Lions destroyed', !has(H, e, 'Savannah Lions'), H.log(null, 5));
  ok('no fizzle', !H.log(/fizzles/).length, H.log(null, 5));
});
rows('Swords to Plowshares: pro-white Black Knight is no target, the other creature is', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Black Knight'); H.put(e + ':Savannah Lions');
  H.cast(a + ':Swords to Plowshares', { pool: 'W', aim: d + ':Black Knight' });
  ok('Black Knight stays (protection from white)', has(H, d, 'Black Knight'), H.bf(d)); ok('Lions exiled instead', !has(H, e, 'Savannah Lions'), H.log(null, 5));
  ok('Lions\' controller gains 2', life(H, e) === 42 && life(H, d) === 40 && life(H, a) === 40, H.life());
});
{ const H = table({ ai: false }); H.put('op:White Knight'); H.put('op2:Savannah Lions');
  H.cast('me:Murder', { pool: 'BBC', aim: 'op:White Knight' });
  check('person: Murder aimed at pro-black White Knight goes to a legal creature', has(H, 'op', 'White Knight') && !has(H, 'op2', 'Savannah Lions'), H.log(null, 5)); }
// the person's legal check (legal.js noTargetReason / targetable): protection counts on their own creatures too
{ const H = table({ ai: false }); H.put('me:White Knight'); const g = H.G('me');
  const reason = n => { const o = H.find('me:' + n); g.move(o, 'hand'); return L.noTargetReason(g, o.def, o); };
  check('person: Murder with only their own pro-black White Knight: no legal target', !!reason('Murder'), reason('Murder'));
  check('person: Swords to Plowshares may target their own White Knight', reason('Swords to Plowshares') === null, reason('Swords to Plowshares'));
  H.put('op:Black Knight');
  check('person: Murder may target an opponent\'s pro-white Black Knight', reason('Murder') === null, reason('Murder'));
  check('person: Doom Blade (nonblack) has no target (White Knight pro-black, Black Knight black)', !!reason('Doom Blade'), reason('Doom Blade')); }
rows('hexproof / shroud: opponent\'s Slippery Bogle and Argothian Enchantress are no targets of Murder', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Slippery Bogle'); H.put(d + ':Argothian Enchantress'); H.put(e + ':Savannah Lions');
  H.cast(a + ':Murder', { pool: 'BBC', aim: d + ':Slippery Bogle' });
  ok('Bogle and Enchantress stay', has(H, d, 'Slippery Bogle') && has(H, d, 'Argothian Enchantress'), H.bf(d)); ok('Lions destroyed', !has(H, e, 'Savannah Lions'));
});

// ── copies keep "that player" (effects.js copyTargets: tpFollow) ──
rows('Twincast on Sign in Blood: the copy\'s new target player draws two AND loses 2', (a, d, e, ok) => {
  const H = table(); H.respondWith(a, 'Twincast');
  const h = SEATS.map(s => H.G(s).you.hand.length);
  H.cast(d + ':Sign in Blood', { pool: 'BBC', aim: 'player:' + d });
  const dh = SEATS.map((s, i) => H.G(s).you.hand.length - h[i]), A = SEATS.indexOf(a), D = SEATS.indexOf(d), E = SEATS.indexOf(e);
  ok('copied', H.log(/copy Sign in Blood/).length === 1, H.log(null, 8));
  // the copier's AI aims the copy at itself (draw + lose life is a self-target: PLAYER_SELF_OPS); the original stays on d
  ok('copier drew 2 and lost 2', dh[A] === 2 && life(H, a) === 38, { dh, life: H.life() });
  ok('original\'s target drew 2 and lost 2 (once)', dh[D] === 2 && life(H, d) === 38, { dh, life: H.life() });
  ok('third seat untouched', dh[E] === 0 && life(H, e) === 40, { dh, life: H.life() });
});

// ── damage "to <target> and N damage to you" (read/damage.js) ──
rows('Psionic Blast at the next seat: 4 to it, 2 to the caster', (a, d, e, ok) => {
  const H = table(); H.cast(a + ':Psionic Blast', { pool: 'UCC', aim: 'player:' + d });
  ok('lives', life(H, a) === 38 && life(H, d) === 36 && life(H, e) === 40, H.life());
});
rows('Char at the next seat: 4 to it, 2 to the caster', (a, d, e, ok) => {
  const H = table(); H.cast(a + ':Char', { pool: 'RCC', aim: 'player:' + d });
  ok('lives', life(H, a) === 38 && life(H, d) === 36 && life(H, e) === 40, H.life());
});
rows('Forge Devil: 1 to target creature, 1 to you', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Llanowar Elves'); H.cast(a + ':Forge Devil', { pool: 'R', aim: d + ':Llanowar Elves' });
  ok('Elves dies', !has(H, d, 'Llanowar Elves'), H.bf(d)); ok('caster lost 1, others none', life(H, a) === 39 && life(H, d) === 40 && life(H, e) === 40, H.life());
});
rows('Goblin Artillery: 2 to any target, 3 to you', (a, d, e, ok) => {
  const H = table(); H.put(a + ':Goblin Artillery'); H.activate(a + ':Goblin Artillery', 0, { aim: 'player:' + d });
  ok('lives', life(H, a) === 37 && life(H, d) === 38 && life(H, e) === 40, H.life());
});
rows('Fireslinger: 1 to any target, 1 to you', (a, d, e, ok) => {
  const H = table(); H.put(a + ':Fireslinger'); H.activate(a + ':Fireslinger', 0, { aim: 'player:' + d });
  ok('lives', life(H, a) === 39 && life(H, d) === 39 && life(H, e) === 40, H.life());
});
rows('Trick Shot: 6 to target creature, 2 to up to one other target creature TOKEN (never a player)', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Savannah Lions'); H.cast(a + ':Trick Shot', { pool: 'RCCCCC' });
  ok('Lions dies', !has(H, d, 'Savannah Lions'), H.bf(d)); ok('no player dealt damage', SEATS.every(s => life(H, s) === 40), H.life());
});
rows('Burning Sun\'s Avatar: 3 to target opponent, 3 to up to one creature', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Savannah Lions'); H.cast(a + ':Burning Sun\'s Avatar', { pool: 'RRRCCC' });
  ok('one opponent lost 3, caster none', life(H, a) === 40 && [life(H, d), life(H, e)].sort().join() === '37,40', H.life()); ok('Lions dies', !has(H, d, 'Savannah Lions'));
});
check('reading: Olivia Voldaren "another target creature" is a creature, never a player', (() => { const r = rdOf('Olivia Voldaren'); return r && r.to === 'aim' && r.aim.player === null && r.aim.creature && r.aim.another; })(), rdOf('Olivia Voldaren'));
check('reading: Ravenous Tyrannosaurus "up to one other target creature": creature only, up to one', (() => { const r = rdOf('Ravenous Tyrannosaurus'); return r && r.aim && r.aim.player === null && r.aim.creature && !r.aim.planeswalker && r.aim.min === 0; })(), rdOf('Ravenous Tyrannosaurus'));
// (T326: the unconditional sentence is "to target creature"; the threshold sentence is two damage effects, the creature then its controller)
check('reading: Kamahl\'s Sledge "4 damage to that creature and 4 damage to that creature\'s controller": first to the creature', (() => { const r = rdOf('Kamahl\'s Sledge'), d = defOf('Kamahl\'s Sledge'), br = d.statics.flatMap(x => x.a.effects).find(x => x.op === 'branch'), s = br && br.sub.filter(x => x.op === 'damage').map(x => x.rd); return r && r.to === 'aim' && s && s.length === 2 && s[0].to === 'it' && s[1].to === 'player' && s[1].player === 'aim_ctl'; })(), rdOf('Kamahl\'s Sledge'));
check('reading: Drakuseth "4 damage to any target and 3 damage to each of up to two other targets": first is one required target', (() => { const r = rdOf('Drakuseth, Maw of Flames'); return r && r.aim && r.aim.n === 1 && r.aim.min === 1; })(), rdOf('Drakuseth, Maw of Flames'));
check('reading: Psionic Blast first damage to the target, second to you', (() => { const r0 = rdOf('Psionic Blast', 0), r1 = rdOf('Psionic Blast', 1); return r0 && r0.to === 'aim' && r1 && r1.to === 'you'; })(), [rdOf('Psionic Blast', 0), rdOf('Psionic Blast', 1)]);

// ── fizzle: some targets illegal vs all (608.2b) ──
rows('Electrolyze: one of two targets exiled in response, the other still takes 1 and the caster draws', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Savannah Lions'); H.put(e + ':Llanowar Elves'); const h0 = H.G(a).you.hand.length;
  H.respondWith(d, 'Swords to Plowshares', { aim: d + ':Savannah Lions' });
  H.cast(a + ':Electrolyze', { pool: 'URC', aim: d + ':Savannah Lions' });
  ok('two targets announced', H.log(/targeting .*Savannah Lions, .*Llanowar Elves/).length === 1, H.log(null, 9));
  ok('Elves dealt 1 (dies)', !has(H, e, 'Llanowar Elves'), H.bf(e)); ok('drew one', H.G(a).you.hand.length - h0 === 1, H.G(a).you.hand.length - h0);
});
rows('Electrolyze: its only target exiled in response: no damage, no draw', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Savannah Lions'); const h0 = H.G(a).you.hand.length;
  H.G(a).pilot.chooseDamageTargets = undefined;   // (the AI's own choice adds a player as the second target: one target only here)
  H.respondWith(d, 'Swords to Plowshares', { aim: d + ':Savannah Lions' });
  H.cast(a + ':Electrolyze', { pool: 'URC', aim: d + ':Savannah Lions' });
  ok('one target', H.log(/targeting [a-z0-9]+'s Savannah Lions$/).length === 1, H.log(null, 8));
  ok('fizzles', H.log(/Electrolyze fizzles/).length === 1, H.log(null, 8)); ok('no draw', H.G(a).you.hand.length - h0 === 0, H.G(a).you.hand.length - h0);
  ok('no player dealt damage', life(H, a) === 40 && life(H, e) === 40 && life(H, d) === 42, H.life());
});

// ── stack ──
for (const ap of SEATS) {
  const H = table(); for (const s of SEATS) H.put(s + ':Blood Artist'); const L0 = H.put(NX[ap] + ':Savannah Lions');
  H.t.active = H.G(ap); H.G(NX[ap]).move(L0, 'graveyard'); H.settle();
  const order = H.log(/Blood Artist triggers \(dies\)/).map(l => /^\[(\d)\]/.exec(l)[1]);
  const want = [NX[NX[ap]], NX[ap], ap].map(s => String(SEATS.indexOf(s) + 1));   // put on the stack AP first, so it resolves last
  check(`APNAP (603.3b): three Blood Artist triggers on ${ap}'s turn resolve last-in first-out`, order.join() === want.join(), { order, want });
}
{ const H = table({ ai: false }); H.put('op:Kappa Cannoneer'); H.put('me:Prodigal Pyromancer');
  H.activate('me:Prodigal Pyromancer', 0, { aim: 'op:Kappa Cannoneer' });
  check('ward counters an ability that targets it, unpaid', H.log(/ability is countered \(ward\)/).length === 1 && SEATS.every(s => life(H, s) === 40), H.log(null, 6)); }
rows('Stifle counters a triggered ability (Blood Artist\'s)', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Blood Artist'); H.put(d + ':Savannah Lions'); let used = false;
  H.resp[a] = (g, v) => { if (used || !v.top || v.top.g === g || v.top.kind === 'spell') return null; used = true; const o = H.put(a + ':Stifle', 'hand'); g.you.pool.push('U'); const info = g.castable(o, 'hand'); return info ? { obj: o, info } : null; };
  H.cast(d + ':Murder', { pool: 'BBC', aim: d + ':Savannah Lions' });
  ok('countered', H.log(/Blood Artist's ability is countered/).length === 1, H.log(null, 8)); ok('no life changed', SEATS.every(s => life(H, s) === 40), H.life());
});
rows('Abrupt Decay can\'t be countered; Mana Leak unpaid counters', (a, d, e, ok) => {
  const H = table(); H.put(a + ':Savannah Lions'); H.respondWith(a, 'Counterspell');
  H.cast(d + ':Abrupt Decay', { pool: 'BG', aim: a + ':Savannah Lions' });
  ok('Decay resolves', !has(H, a, 'Savannah Lions') && H.log(/can't be countered/).length === 1, H.log(null, 6));
  H.respondWith(a, 'Mana Leak'); H.cast(d + ':Lightning Bolt', { pool: 'R', aim: 'player:' + a });
  ok('Bolt countered', H.log(/Lightning Bolt is countered/).length === 1 && life(H, a) === 40, H.log(null, 4));
});
rows('Ravenous Chupacabra: "target creature an opponent controls" with only its controller\'s creatures: nothing', (a, d, e, ok) => {
  const H = table(); H.put(a + ':Savannah Lions'); H.cast(a + ':Ravenous Chupacabra', { pool: 'BBCC' });
  ok('own Lions stays', has(H, a, 'Savannah Lions'), H.bf(a));
});
rows('Force of Vigor ("up to two") with no artifact or enchantment: cast, nothing destroyed', (a, d, e, ok) => {
  const H = table(); H.put(a + ':Savannah Lions'); const r = H.cast(a + ':Force of Vigor', { pool: 'GGCC' });
  ok('cast', !!r && H.z(a, 'graveyard').includes('Force of Vigor'), H.z(a, 'graveyard')); ok('Lions stays', has(H, a, 'Savannah Lions'));
});
console.log(`\n${path.basename(__filename)}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
