#!/usr/bin/env node
'use strict';
// Part test T33 (12 Dec: top-5000 cards held back by one part or by the reading check): rows played on the three-seat table
// of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t33-cards.json. Each block names the
// part and the reader that reads it.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t33-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

// ── "for each opponent, create a tapped token that's a copy of the exiled card attacking that opponent" ──────────────────
// read/create_token.js copy.eachOpp 'attacking': one token per opponent, each attacking that opponent (508.4); never a target
// (the reading check's notATarget).
console.log('a token copy attacking each opponent: read/create_token.js copy.eachOpp');
row('Mardu Siegebreaker', () => {
  const H = mk({ me: ['Mardu Siegebreaker', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant');
  H.cast('me:Mardu Siegebreaker', { aim: 'me:Hill Giant' });
  check('Mardu Siegebreaker: enters, exiles your Hill Giant until it leaves', H.z('me', 'exile').includes('Hill Giant'), H.z('me', 'exile'));
  H.ref('me:Mardu Siegebreaker').o.sick = false;
  let mid = null;
  const g = H.G('me'), atk0 = g.combatPhase.bind(g);
  g.combatPhase = function (...a) { const r = atk0(...a); mid = g.bf.filter(o => o.def.name === 'Hill Giant' && o.isToken).map(o => ({ tapped: !!o.tapped, attacking: !!o.attacking, at: o.attackTarget && o.attackTarget.game ? H.t.games.indexOf(o.attackTarget.game) : null })); return r; };
  H.turn('me', { attack: [['me:Mardu Siegebreaker', 'op']] });
  const life = ['me', 'op', 'op2'].map(s => H.G(s).you.life);
  check('Mardu Siegebreaker attacks seat 2: a 3/3 Hill Giant copy hits each opponent (seat 2: 4 deathtouch + 3, seat 3: 3; you 0) (WHO)', life[0] === 40 && life[1] === 33 && life[2] === 37, life);
  check('Mardu Siegebreaker: two token copies were made, tapped', !!mid && mid.length === 2 && mid.every(x => x.tapped), mid);
  check('Mardu Siegebreaker: at your end step the tokens are sacrificed; the exiled Hill Giant stays exiled', !g.bf.some(o => o.def.name === 'Hill Giant') && H.z('me', 'exile').includes('Hill Giant'), { bf: H.bf('me'), ex: H.z('me', 'exile') });
  check('Mardu Siegebreaker: no gaps', H.skips().length === 0, H.skips());
});

// ── printed rules read by read/restriction.js rdr (T33) ──────────────────────────────────────────────────────────────────
console.log('damage kept through cleanup (514.2) / stun counters that stay (122.1d): read/restriction.js rdr');
row('Ancient Adamantoise: damage stays', () => {
  const H = mk({ me: ['Ancient Adamantoise', 'Hill Giant'], op: ['Shock'], op2: [] }, { ai: true, cards });
  H.put('me:Ancient Adamantoise'); H.put('me:Hill Giant');
  check('Ancient Adamantoise: "Damage isn\'t removed ..." read (rdr.keepsDamage)', require('../engine2/sim/read/restriction').rdr(H.def('Ancient Adamantoise')).keepsDamage === true);
  H.cast('op:Shock', { aim: 'me:Hill Giant' });   // redirected to the Adamantoise (its replacement)
  const ad = H.ref('me:Ancient Adamantoise').o, hg = H.ref('me:Hill Giant').o;
  const d0 = ad.damage;
  H.cast('op:Shock', { aim: 'player:me', from: 'graveyard' });
  const d1 = ad.damage;
  H.turn('op', {});   // a whole turn: its cleanup step
  check('Ancient Adamantoise: the damage marked on it is still there after the cleanup step; your Hill Giant\'s is gone', ad.damage === d1 && d1 > 0 && !(hg.damage > 0), { d0, d1, after: ad.damage, hg: hg.damage });
  H.turn('me', {});
  check('Ancient Adamantoise: and after a second cleanup step', ad.damage === d1, ad.damage);
});
row('Fear of Sleep Paralysis: the opponent\'s stun counter stays', () => {
  const H = mk({ me: ['Fear of Sleep Paralysis', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  check('Fear of Sleep Paralysis: "Stun counters can\'t be removed ..." read (rdr.stunStays)', require('../engine2/sim/read/restriction').rdr(H.def('Fear of Sleep Paralysis')).stunStays === true);
  H.put('op:Gray Ogre'); H.put('me:Hill Giant');
  const og = H.ref('op:Gray Ogre').o, hg = H.ref('me:Hill Giant').o;
  H.cast('me:Fear of Sleep Paralysis', { aim: 'op:Gray Ogre' });
  check('Fear of Sleep Paralysis enters: the opponent\'s Gray Ogre tapped with a stun counter (WHO)', og.tapped && (og.counters.stun || 0) === 1, { t: og.tapped, c: og.counters });
  H.turn('op', {});
  check('Fear of Sleep Paralysis: the Gray Ogre stays tapped through its controller\'s untap step and keeps the stun counter', og.tapped && (og.counters.stun || 0) === 1, { t: og.tapped, c: og.counters });
  H.turn('op', {});
  check('Fear of Sleep Paralysis: and the next', og.tapped && (og.counters.stun || 0) === 1, { t: og.tapped, c: og.counters });
  hg.tapped = true; hg.counters = Object.assign(hg.counters || {}, { stun: 1 });
  H.turn('me', {});
  check('Fear of Sleep Paralysis: your own Hill Giant with a stun counter: the counter is removed, it stays tapped once (122.1d)', hg.tapped && !(hg.counters.stun > 0), { t: hg.tapped, c: hg.counters });
  H.G('me').move(H.ref('me:Fear of Sleep Paralysis').o, 'graveyard'); H.settle();
  H.turn('op', {});
  check('Fear of Sleep Paralysis gone: the Gray Ogre\'s stun counter is removed instead of untapping', og.tapped && !(og.counters.stun > 0), { t: og.tapped, c: og.counters });
  check('no gaps', H.skips().length === 0, H.skips());
});

// ── Assault Suit: "Equipped creature … can't attack you or planeswalkers you control, and can't be sacrificed" ──────────────
// read/restriction.js rdr.vowEquip (Game#mayAttackAt: the Equipment's controller) and read/sacrifice_forced.js PROTECT
// 'equipped' (Game#sacProtected).
console.log('Assault Suit: read/restriction.js rdr.vowEquip, read/sacrifice_forced.js protect equipped');
const suitUp = (extra) => {
  const H = mk({ me: ['Assault Suit', 'Hill Giant'].concat(extra || []), op: ['Diabolic Edict'], op2: [] }, { ai: true, cards });
  const s = H.put('me:Assault Suit'), hg = H.put('me:Hill Giant');
  H.activate('me:Assault Suit', 0, { aim: 'me:Hill Giant', pool: ['C', 'C', 'C'] });
  return { H, s, hg };
};
row('Assault Suit: attack', () => {
  const { H, s, hg } = suitUp();
  check('Assault Suit: equipped, Hill Giant 5/5 with haste', s.attachedTo === hg && H.pt('me:Hill Giant') === '5/5' && H.kws('me:Hill Giant').includes('haste'), [H.pt('me:Hill Giant'), H.kws('me:Hill Giant')]);
  H.G('me').pilot.chooseMay = () => true;
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  const life = ['me', 'op', 'op2'].map(x => H.G(x).you.life);
  check('Assault Suit: at seat 2\'s upkeep seat 2 gains control of the Hill Giant; it attacks seat 3 for 5; you take nothing (WHO)', life[0] === 40 && life[2] === 35, life);
  check('Assault Suit: back to you at end of turn', H.G('me').bf.includes(hg), H.bf('me'));
});
row('Assault Suit: can\'t attack you, direct', () => {
  const { H, hg } = suitUp();
  const me = H.G('me'), op = H.G('op');
  const s = H.ref('me:Assault Suit').o;
  const opp = (g, seat) => g.opps.find(q => q.game === H.G(seat));
  // the Hill Giant under seat 2's control (the upkeep trigger's gain of control), then asked directly
  H.G('me').pilot.chooseMay = () => true;
  const was = H.t.active; H.t.active = op; op.phase = 'upkeep';
  op.queue.push({ src: s, rec: s.def.triggers[0], evt: { controller: 'opponent', opp: me.opps.find(q => q.game === op) } }); H.settle(); H.t.active = was;
  const nowOp = op.bf.includes(hg) || op.bf.some(x => x.stolen && x.stolen.card === hg);
  const o = op.bf.find(x => x === hg || (x.stolen && x.stolen.card === hg));
  check('Assault Suit: seat 2 controls the Hill Giant after the upkeep trigger, untapped', nowOp && !!o && !o.tapped, H.bf('op'));
  if (o) {
    check('Assault Suit: it may not attack you (the Suit\'s controller) (WHO)', !op.mayAttackAt(o, opp(op, 'me')), true);
    check('Assault Suit: it may attack seat 3', !!op.mayAttackAt(o, opp(op, 'op2')), true);
  }
});
row('Assault Suit: can\'t be sacrificed', () => {
  const { H, hg } = suitUp(['Gray Ogre']);
  H.put('me:Gray Ogre');
  H.cast('op:Diabolic Edict', { aim: 'player:me' });
  check('Assault Suit: Diabolic Edict at you: the equipped Hill Giant can\'t be sacrificed, Gray Ogre is', H.G('me').bf.includes(hg) && H.z('me', 'graveyard').includes('Gray Ogre'), { bf: H.bf('me'), gy: H.z('me', 'graveyard') });
  check('no gaps', H.skips().length === 0, H.skips());
});

// ── Mirri, Weatherlight Duelist: "As long as Mirri is tapped, no more than one creature can attack you each combat" ─────────
// read/restriction.js LOCKS attack_cap with tapped (rdr.locks via selfTappedCap; Table#locksOn, Table#capAttackers)
console.log('Mirri: an attack cap while tapped (read/restriction.js attack_cap tapped)');
for (const tapped of [true, false]) row('Mirri tapped ' + tapped, () => {
  const H = mk({ me: ['Mirri, Weatherlight Duelist'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const m = H.put('me:Mirri, Weatherlight Duelist'); H.put('op:Hill Giant'); H.put('op:Gray Ogre');
  m.tapped = tapped; H.t.games.forEach(g => g.dirty());
  H.G('me').pilot.chooseBlocks = () => new Map();
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Gray Ogre', 'me']] });
  const life = ['me', 'op', 'op2'].map(x => H.G(x).you.life);
  if (tapped) check('Mirri tapped: seat 2 sends both at you; only one may (Hill Giant, 3), the other goes at seat 3 (Gray Ogre, 2) (WHO)', life[0] === 37 && life[2] === 38, life);
  else check('Mirri untapped: both attack you (5)', life[0] === 35 && life[2] === 40, life);
  check('Mirri: no gaps', H.skips().length === 0, H.skips());
});
row('Mirri: the person\'s seat may not declare two attackers at Mirri\'s controller', () => {
  const H = mk({ me: ['Hill Giant', 'Gray Ogre'], op: ['Mirri, Weatherlight Duelist'], op2: [] }, { cards });
  const m = H.put('op:Mirri, Weatherlight Duelist'); m.tapped = true; H.put('me:Hill Giant'); H.put('me:Gray Ogre');
  const g = H.G('me'), at = g.opps.find(q => q.game === H.G('op')), at2 = g.opps.find(q => q.game === H.G('op2'));
  const hg = H.ref('me:Hill Giant').o, go = H.ref('me:Gray Ogre').o;
  H.t.games.forEach(x => x.dirty());
  check('Mirri tapped: two at its controller is refused', !!H.t.attackCapWhy(g, new Map([[hg, at], [go, at]])), H.t.attackCapWhy(g, new Map([[hg, at], [go, at]])));
  check('Mirri tapped: one at its controller and one at seat 3 is allowed', !H.t.attackCapWhy(g, new Map([[hg, at], [go, at2]])));
  m.tapped = false; H.t.games.forEach(x => x.dirty()); H.t.epoch = (H.t.epoch || 0) + 1;
  check('Mirri untapped: two at its controller is allowed', !H.t.attackCapWhy(g, new Map([[hg, at], [go, at]])));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
