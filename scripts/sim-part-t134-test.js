#!/usr/bin/env node
'use strict';
// T134 (12 Dec): removal readers, shapes that held cards back as words:destroy / words:bounce / words:damage, played on the
// three-seat table of scripts/sim-seat-harness.js (each row at every seat: a = the acting seat, d = the next, e = the one after).
//   unless_ctl   "<destroy / return> … unless its controller pays {N}" (read/destroy.js, read/bounce.js rd.unlessCtl; effects.js
//                removal): as it resolves the CONTROLLER of the object may pay (Table#payTax: that seat's pilot, the person
//                asked "pay_unless"); paid, the object stays; nobody else is asked (Crystal Shard, Erratic Portal, Withdraw,
//                Plague Fiend)
//   that_note    the data's note on an untargeted anaphor ("that creature (the one dealt combat damage)", "(the blocker)") is
//                the trigger's object, no filter (read/destroy.js dropText): Plague Fiend, Evil Eye of Urborg
//   exiled_with  "into their owner's hand" (Kyren Archive), "each player returns to their hand all cards they own exiled with
//                it" (Parallax Nexus), "a card exiled with this creature / this Saga" one card chosen by the controller
//                (Bane Alley Broker, Roads Go Ever, Ever On; a search that exiles on such a card marks what it exiled)
//   twice        "damage equal to twice <a count read/amount.js reads>" (Chaotic Backlash: white and/or blue permanents the
//                damaged player controls)
// Card rows + IR: scripts/fixtures/parts/t134-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t134-cards.json').cards;
const SEATS = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
let passed = 0, failed = 0;
function check(label, ok, det) { if (ok) passed++; else { failed++; console.log('FAIL ' + label + (det !== undefined ? ' :: ' + JSON.stringify(det).slice(0, 500) : '')); } }
const table = opts => mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts || {}));
const has = (H, s, n) => H.bf(s).some(x => x.replace(/\(T\)$/, '') === n);
const inZ = (H, s, z, n) => H.z(s, z).includes(n);
function rows(name, fn, seats) {
  for (const a of seats || SEATS) { const d = NX[a], e = NX[d], label = name + ' [' + a + ']';
    try { fn(a, d, e, (what, ok, det) => check(label + ': ' + what, ok, det)); } catch (err) { check(label + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); } }
}
// every seat's payUnless answers `ans[seat]` and logs that it was asked
function payers(H, ans) { const asked = []; for (const s of SEATS) { const g = H.G(s); if (g.isHuman) continue; g.pilot.payUnless = (gg, n) => { asked.push(s + ':' + n); return !!ans[s]; }; } return asked; }
const lands = (H, s, k) => { for (let i = 0; i < (k || 2); i++) H.put(s + ':Island'); };
const tappedLands = (H, s) => H.G(s).bf.filter(o => o.def.isLand && o.tapped).length;

// ── unless its controller pays ──
for (const pay of [false, true]) rows('Crystal Shard on ' + 'd\'s Savannah Lions, d ' + (pay ? 'pays {1}' : 'does not pay'), (a, d, e, ok) => {
  const H = table(); H.put(a + ':Crystal Shard'); H.put(d + ':Savannah Lions'); H.put(e + ':Hill Giant'); lands(H, d); lands(H, e);
  const asked = payers(H, { [d]: pay, [e]: true, [a]: true });
  ok('activated', H.activate(a + ':Crystal Shard', 0, { pool: ['U', 'C', 'C', 'C'], aim: d + ':Savannah Lions' }) === true, H.log(null, 6));
  ok('only the controller ' + d + ' is asked', asked.length === 1 && asked[0] === d + ':1', asked);
  if (pay) { ok('Lions stays', has(H, d, 'Savannah Lions'), H.bf(d)); ok(d + ' tapped a land', tappedLands(H, d) === 1, H.bf(d)); }
  else { ok('Lions in its owner\'s hand', inZ(H, d, 'hand', 'Savannah Lions') && !has(H, d, 'Savannah Lions'), H.z(d, 'hand')); ok(d + ' paid nothing', tappedLands(H, d) === 0); }
  ok(e + '\'s Hill Giant untouched, ' + e + ' paid nothing', has(H, e, 'Hill Giant') && tappedLands(H, e) === 0, H.bf(e));
});
rows('Erratic Portal on its controller\'s own creature: the controller (a) is the one asked', (a, d, e, ok) => {
  const H = table(); H.put(a + ':Erratic Portal'); H.put(a + ':Hill Giant'); lands(H, d);
  const asked = payers(H, { [a]: false, [d]: true, [e]: true });
  ok('activated', H.activate(a + ':Erratic Portal', 0, { pool: ['C'], aim: a + ':Hill Giant' }) === true, H.log(null, 6));
  ok('only ' + a + ' asked', asked.length === 1 && asked[0] === a + ':1', asked);
  ok('Hill Giant in ' + a + '\'s hand', inZ(H, a, 'hand', 'Hill Giant'), H.z(a, 'hand'));
});
rows('Withdraw: first target always returns, second only unless its controller pays', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Savannah Lions'); H.put(e + ':Hill Giant'); lands(H, d); lands(H, e);
  const asked = payers(H, { [d]: true, [e]: true, [a]: true });
  const g = H.G(a); let n = 0; const order = [H.ref(d + ':Savannah Lions').o, H.ref(e + ':Hill Giant').o];
  g.pilot.chooseEnemyTargets = (gg, c, k, why, legal) => { const L = legal ? legal() : c; const o = order[n++]; return L.includes(o) ? [o] : L.slice(0, 1); };
  H.cast(a + ':Withdraw', { pool: 'UUC' });
  ok('Lions (first target) in ' + d + '\'s hand', inZ(H, d, 'hand', 'Savannah Lions'), [H.bf(d), H.log(null, 8)]);
  ok('Hill Giant (second) stays: ' + e + ' paid', has(H, e, 'Hill Giant') && tappedLands(H, e) === 1, H.bf(e));
  ok('only ' + e + ' was asked', asked.length === 1 && asked[0] === e + ':1', asked);
});
{ // the person controls the creature: asked "pay_unless", pays
  const H = table({ ai: false }); H.put('op:Crystal Shard'); H.put('me:Savannah Lions'); lands(H, 'me'); H.ans.pay_unless = true;
  H.activate('op:Crystal Shard', 0, { pool: ['U', 'C', 'C', 'C'], aim: 'me:Savannah Lions' });
  check('person: asked to pay for Crystal Shard', H.asked.some(q => /^pay_unless:.*Crystal Shard/.test(q)), H.asked);
  check('person: paid, Lions stays', has(H, 'me', 'Savannah Lions') && tappedLands(H, 'me') === 1, H.bf('me'));
  const H2 = table({ ai: false }); H2.put('op:Crystal Shard'); H2.put('me:Savannah Lions'); lands(H2, 'me'); H2.ans.pay_unless = false;
  H2.activate('op:Crystal Shard', 0, { pool: ['U', 'C', 'C', 'C'], aim: 'me:Savannah Lions' });
  check('person: declined, Lions in hand', inZ(H2, 'me', 'hand', 'Savannah Lions'), H2.z('me', 'hand')); }

// ── Plague Fiend / Evil Eye: the trigger's object ──
for (const pay of [false, true]) rows('Plague Fiend deals combat damage to blocker (d\'s Wall of Stone): destroy unless d pays {2}' + (pay ? ' (pays)' : ''), (a, d, e, ok) => {
  const H = table(); H.put(a + ':Plague Fiend'); H.put(d + ':Wall of Stone'); H.put(e + ':Savannah Lions'); lands(H, d, 3); lands(H, e, 3);
  const asked = payers(H, { [d]: pay, [e]: true, [a]: true });
  H.turn(a, { attack: [[a + ':Plague Fiend', d]] }, { [d]: { blocks: { [d + ':Wall of Stone']: a + ':Plague Fiend' } } });
  ok('only ' + d + ' asked {2}', asked.filter(x => x === d + ':2').length === 1 && asked.every(x => x.startsWith(d)), asked);
  ok(pay ? 'Wall stays' : 'Wall destroyed', has(H, d, 'Wall of Stone') === pay, [H.bf(d), H.log(/Plague|Wall|pays/, 8)]);
  ok('Plague Fiend and ' + e + '\'s Lions untouched', has(H, a, 'Plague Fiend') && has(H, e, 'Savannah Lions'));
});
rows('Evil Eye of Urborg becomes blocked by d\'s Hill Giant: the blocker is destroyed', (a, d, e, ok) => {
  const H = table(); H.put(a + ':Evil Eye of Urborg'); H.put(d + ':Hill Giant'); H.put(e + ':Savannah Lions');
  H.turn(a, { attack: [[a + ':Evil Eye of Urborg', d]] }, { [d]: { blocks: { [d + ':Hill Giant']: a + ':Evil Eye of Urborg' } } });
  ok('Hill Giant destroyed', !has(H, d, 'Hill Giant') && inZ(H, d, 'graveyard', 'Hill Giant'), [H.bf(d), H.log(null, 10)]);
  ok('Evil Eye and ' + e + '\'s Lions stay', has(H, a, 'Evil Eye of Urborg') && has(H, e, 'Savannah Lions'), [H.bf(a), H.bf(e)]);
});

// ── cards exiled with it ──
rows('Kyren Archive: exiled cards to their owner\'s hand', (a, d, e, ok) => {
  const H = table(); const k = H.put(a + ':Kyren Archive'); const g = H.G(a);
  const x1 = H.find(a + ':Divination'), x2 = H.find(a + ':Lightning Bolt'); g.move(x1, 'exile'); g.move(x2, 'exile'); x1.exiledWith = k; x2.exiledWith = k;
  const y = H.find(d + ':Divination'); H.G(d).move(y, 'exile');   // another exiled card, not with it
  ok('activated', H.activate(a + ':Kyren Archive', 0, { pool: ['C', 'C', 'C', 'C', 'C'] }) === true, H.log(null, 6));
  ok('both its cards in ' + a + '\'s hand', inZ(H, a, 'hand', 'Divination') && inZ(H, a, 'hand', 'Lightning Bolt'), H.z(a, 'hand'));
  ok(d + '\'s exiled Divination stays', inZ(H, d, 'exile', 'Divination'), H.z(d, 'exile'));
  ok('Archive sacrificed', !has(H, a, 'Kyren Archive'));
});
rows('Kyren Archive\'s upkeep exile is linked to it', (a, d, e, ok) => {
  const H = table(); const k = H.put(a + ':Kyren Archive'); const g = H.G(a); g.pilot.chooseMay = () => true;
  const top = g.you.library[0]; H.turn(a, {});
  ok('top card exiled face down with it', top.zone === 'exile' && top.exiledWith === k, [top.zone, !!top.exiledWith]);
});
rows('Parallax Nexus leaves: each player gets back the cards they own exiled with it', (a, d, e, ok) => {
  const H = table(); const nx = H.put(a + ':Parallax Nexus'); const g = H.G(a);
  const cd = H.put(d + ':Divination', 'hand'), ce = H.put(e + ':Lightning Bolt', 'hand');
  const opp = p => g.opps.find(x => x.game === H.G(p));
  g.targetOpp = () => opp(d); g.pilot.chooseTargetPlayer = () => ({ opp: opp(d) });
  ok('activated', H.activate(a + ':Parallax Nexus', 0, { keepTurn: false }) === true, H.log(null, 6));
  ok(d + ' exiled a card, linked', H.G(d).you.exile.some(o => o.exiledWith === nx), H.z(d, 'exile'));
  const other = H.find(e + ':Lightning Bolt'); H.G(e).move(other, 'exile');   // exiled, not with it
  g.sacrifice(nx); H.settle();
  ok(d + '\'s card back in ' + d + '\'s hand', !H.G(d).you.exile.some(o => o.def.name === 'Divination') && inZ(H, d, 'hand', 'Divination'), [H.z(d, 'exile'), H.z(d, 'hand')]);
  ok(e + '\'s unlinked exile stays', inZ(H, e, 'exile', 'Lightning Bolt'), H.z(e, 'exile'));
});
rows('Bane Alley Broker: one card exiled with it to its owner\'s hand, the controller chooses', (a, d, e, ok) => {
  const H = table(); const b = H.put(a + ':Bane Alley Broker'); const g = H.G(a);
  const x1 = H.find(a + ':Divination'), x2 = H.find(a + ':Lightning Bolt'); g.move(x1, 'exile'); g.move(x2, 'exile'); x1.exiledWith = b; x2.exiledWith = b;
  g.pilot.chooseCards = (gg, c) => [c.find(o => o.def.name === 'Lightning Bolt')];
  ok('activated', H.activate(a + ':Bane Alley Broker', 1, { pool: ['U', 'B'] }) === true, H.log(null, 6));
  ok('Lightning Bolt in hand, Divination still exiled', inZ(H, a, 'hand', 'Lightning Bolt') && inZ(H, a, 'exile', 'Divination'), [H.z(a, 'hand'), H.z(a, 'exile')]);
  ok('others\' hands unchanged', !inZ(H, d, 'hand', 'Lightning Bolt') && !inZ(H, e, 'hand', 'Lightning Bolt'));
});
rows('Bane Alley Broker: draw, exile a card from hand face down, linked', (a, d, e, ok) => {
  const H = table(); const b = H.put(a + ':Bane Alley Broker'); H.put(a + ':Divination', 'hand');
  ok('activated', H.activate(a + ':Bane Alley Broker', 0) === true, H.log(null, 6));
  ok('one card exiled with it', H.G(a).you.exile.filter(o => o.exiledWith === b).length === 1, H.z(a, 'exile'));
});
rows('Roads Go Ever, Ever On: chapter I exiles two Plains with it, chapter II puts one in hand', (a, d, e, ok) => {
  const H = table(); const s = H.put(a + ':Roads Go Ever, Ever On'); const g = H.G(a);
  const ex = g.you.exile.filter(o => o.exiledWith === s);
  ok('two Plains exiled with it', ex.length === 2 && ex.every(o => o.def.name === 'Plains'), H.z(a, 'exile'));
  const hand0 = H.z(a, 'hand').filter(n => n === 'Plains').length;
  const oth0 = [d, e].map(x => H.z(x, 'hand').length);
  g.addCounter(s, 'lore', 1); H.settle();
  ok('chapter II: one Plains to hand', H.z(a, 'hand').filter(n => n === 'Plains').length === hand0 + 1 && g.you.exile.filter(o => o.exiledWith === s).length === 1, [H.z(a, 'hand'), H.z(a, 'exile'), H.log(null, 6)]);
  ok('nobody else got a card', [d, e].every((x, i) => H.z(x, 'hand').length === oth0[i]), [d, e].map(x => H.z(x, 'hand')));
});

// ── twice a count ──
rows('Chaotic Backlash: twice the white and/or blue permanents the target player controls', (a, d, e, ok) => {
  const H = table(); H.put(d + ':Serra Angel'); H.put(d + ':Island'); H.put(d + ':Savannah Lions'); H.put(d + ':Hill Giant'); H.put(e + ':Serra Angel'); H.put(a + ':Elite Vanguard');
  const l0 = SEATS.map(s => H.G(s).you.life);
  H.cast(a + ':Chaotic Backlash', { pool: 'RRRRR', aim: 'player:' + d });
  const dl = SEATS.map((s, i) => l0[i] - H.G(s).you.life);
  ok(d + ' is dealt 4 (Serra Angel + Savannah Lions; Island colourless, Hill Giant red)', dl[SEATS.indexOf(d)] === 4, [dl, H.log(null, 6)]);
  ok('nobody else is dealt damage', dl[SEATS.indexOf(a)] === 0 && dl[SEATS.indexOf(e)] === 0, dl);
});

// ── two- and three-target damage ──
for (const card of ['Cunning Strike', 'Lunge']) rows(card + ': 2 to target creature (e\'s Hill Giant... no: d\'s Savannah Lions) and 2 to target player d', (a, d, e, ok) => {
  const H = table({ ai: false }); const me = 'me'; if (a !== 'me') return ok('skip (person casts)', true);
  H.put(d + ':Savannah Lions'); H.put(e + ':Hill Giant');
  const l0 = SEATS.map(s => H.G(s).you.life);
  const g = H.G(me), seq = [{ obj: H.ref(d + ':Savannah Lions').o }, { opp: g.opps.find(x => x.game === H.G(d)) }]; let n = 0;
  g.pilot.chooseAnyTarget = () => seq[n++] || null;
  H.cast(me + ':' + card);
  const dl = SEATS.map((s, i) => l0[i] - H.G(s).you.life);
  ok('Lions dead', !has(H, d, 'Savannah Lions'), [H.bf(d), H.log(null, 8)]);
  ok('only ' + d + ' loses 2', dl[SEATS.indexOf(d)] === 2 && dl[SEATS.indexOf(me)] === 0 && dl[SEATS.indexOf(e)] === 0, [dl, H.asked]);
  ok(e + '\'s Hill Giant unhurt', has(H, e, 'Hill Giant') && !(H.ref(e + ':Hill Giant').o.damage), H.bf(e));
}, ['me']);
rows('Cone of Flame: 1, 2 and 3 damage to three different targets', (a, d, e, ok) => {
  const H = table({ ai: false }); H.put(d + ':Savannah Lions'); H.put(d + ':Hill Giant'); H.put(e + ':Serra Angel');
  H.ans.any_target = null; const g = H.G(a); const order = [H.ref(d + ':Savannah Lions').o, H.ref(d + ':Hill Giant').o, H.ref(e + ':Serra Angel').o]; let n = 0;
  g.pilot.chooseAnyTarget = (gg, ctx, w) => { const o = order[n++]; return o ? { obj: o } : null; };
  H.cast(a + ':Cone of Flame');
  ok('three targets chosen', n === 3, n);
  ok('Lions dead (1), Hill Giant 2 marked, Serra Angel 3 marked', !has(H, d, 'Savannah Lions') && (H.ref(d + ':Hill Giant').o || {}).damage === 2 && (H.ref(e + ':Serra Angel').o || {}).damage === 3, [H.bf(d), H.bf(e), H.log(null, 8)]);
}, ['me']);
rows('Cone of Flame: the second target cannot be the first', (a, d, e, ok) => {
  const H = table({ ai: false }); H.put(d + ':Hill Giant'); H.put(e + ':Serra Angel');
  const g = H.G(a), hg = H.ref(d + ':Hill Giant').o, sa = H.ref(e + ':Serra Angel').o; const seen = [];
  g.pilot.chooseAnyTarget = (gg, ctx, w) => { seen.push(w && w.exclude ? w.exclude.def.name : null); return { obj: seen.length === 1 ? hg : seen.length === 2 ? hg : sa }; };
  H.cast(a + ':Cone of Flame');
  ok('Hill Giant is dealt 1 only (the repeat pick is refused)', (H.ref(d + ':Hill Giant').o || {}).damage === 1, [H.bf(d), H.log(null, 10)]);
}, ['me']);

// ── a card from that player's hand or graveyard ──
for (const card of ['Never Happened', 'Agonizing Remorse', 'Psychic Intrusion']) rows(card + ': exile a card from target opponent d\'s hand or graveyard', (a, d, e, ok) => {
  const H = table(); const g = H.G(a);
  H.put(d + ':Serra Angel', 'hand'); H.put(d + ':Island', 'hand'); H.put(d + ':Hill Giant', 'graveyard'); H.put(e + ':Serra Angel', 'hand');
  const opp = p => g.opps.find(x => x.game === H.G(p)); g.targetOpp = () => opp(d); g.pilot.chooseTargetPlayer = () => ({ opp: opp(d) });
  g.pilot.chooseCards = (gg, c) => { H.asked.push('chooseCards ' + c.map(o => o.def.name).join(',')); return [c.find(o => o.def.name === 'Hill Giant')]; };
  H.cast(a + ':' + card, { pool: 'UUUBBBCC' });
  const offered = (H.asked.find(x => /^chooseCards/.test(x)) || '');
  ok('offered d\'s Serra Angel (hand) and Hill Giant (graveyard), not the Island', /Serra Angel/.test(offered) && /Hill Giant/.test(offered) && !/Island/.test(offered), [offered, H.log(null, 8)]);
  ok('Hill Giant exiled from ' + d + '\'s graveyard', inZ(H, d, 'exile', 'Hill Giant') && !inZ(H, d, 'graveyard', 'Hill Giant'), [H.z(d, 'exile'), H.z(d, 'graveyard')]);
  ok(e + '\'s hand untouched, ' + d + ' keeps Serra Angel', inZ(H, e, 'hand', 'Serra Angel') && inZ(H, d, 'hand', 'Serra Angel'));
});
rows('Agonizing Remorse: a land in the graveyard may be chosen (any card there), never a land in hand', (a, d, e, ok) => {
  const H = table(); const g = H.G(a);
  H.put(d + ':Island', 'hand'); H.put(d + ':Forest', 'graveyard');
  const opp = p => g.opps.find(x => x.game === H.G(p)); g.targetOpp = () => opp(d); g.pilot.chooseTargetPlayer = () => ({ opp: opp(d) });
  let offered = null; g.pilot.chooseCards = (gg, c) => { offered = c.map(o => o.def.name + '@' + o.zone); return [c[0]]; };
  const l0 = H.G(a).you.life;
  H.cast(a + ':Agonizing Remorse', { pool: 'BBC' });
  ok('only the graveyard Forest offered', JSON.stringify(offered) === JSON.stringify(['Forest@graveyard']), offered);
  ok('Forest exiled; caster loses 1', inZ(H, d, 'exile', 'Forest') && H.G(a).you.life === l0 - 1, [H.z(d, 'exile'), H.life()]);
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
