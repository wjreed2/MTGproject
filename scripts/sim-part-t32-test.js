#!/usr/bin/env node
'use strict';
// Part test T32 (12 Dec, top-5000 words:restriction / words:cost_reduction / grant_ability / set_pt leftovers): rows played on the
// three-seat table of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t32-cards.json.
//   life eot      read/restriction.js life_lock until 'eot': "Until end of turn, your life total can't change" (Flare of
//                 Fortitude; Game#lifeFrozen through g.lifeLockEot = the table's turn id): the caster only, this turn only
//   no loyalty    lock no_loyalty "Players can't activate planeswalkers' loyalty abilities." (The Immortal Sun; Table#cantActivateWhy
//                 asked by Game#loyaltyOptions): every player's planeswalkers, its controller's too, gone with the card
//   own instant   rdr.selfInstantLoyalty "You may activate loyalty abilities of ~ on any player's turn any time you could cast an
//   loyalty       instant" (Teferi, Master of Time; Game#instantLoyalty(obj), live/legal.js): that planeswalker only, once a turn
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t32-cards.json')).cards;
const L = require('../engine2/live/legal');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const unreadOf = d => { const out = []; const w = l => { for (const e of l || []) { if (!e) continue; if (e.rd && e.rd.unread) out.push(e.op + ': ' + e.rd.unread); w(e.sub); } };
  for (const k of ['triggers', 'statics', 'activated', 'replacements', 'loyaltyAbilities']) for (const r of d[k] || []) w((r.a || r).effects); return out; };

console.log('Flare of Fortitude: your life total can\'t change until end of turn');
row('flare', () => {
  const H = mk({ me: ['Flare of Fortitude'], op: ['Lightning Helix', 'Lightning Bolt'], op2: ['Lightning Bolt'] }, { cards });
  check('Flare: nothing unread', unreadOf(H.def('Flare of Fortitude')).length === 0, unreadOf(H.def('Flare of Fortitude')));
  const me = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  check('cast', !!H.cast('me:Flare of Fortitude'), H.asked);
  check('the caster\'s life is frozen', me.lifeFrozen() && !op.lifeFrozen() && !op2.lifeFrozen());
  H.cast('op:Lightning Helix', { aim: 'player:me', keepTurn: true });   // instant speed on the caster's turn (the turn id the lock holds)
  check('Lightning Helix at the caster: no life lost (119.8), its caster gains 3', me.you.life === 40 && op.you.life === 43, H.life());
  H.cast('op2:Lightning Bolt', { aim: 'player:op', keepTurn: true });
  check('another player\'s life still changes (WHO: op loses 3)', op.you.life === 40 && me.you.life === 40 && op2.you.life === 40, H.life());
  H.turn('op', {});
  check('the next turn: frozen no more', !me.lifeFrozen());
  H.cast('op:Lightning Bolt', { aim: 'player:me', keepTurn: true });
  check('a Bolt next turn takes 3', me.you.life === 37, H.life());
});

console.log('The Immortal Sun: players can\'t activate planeswalkers\' loyalty abilities');
row('sun', () => {
  const H = mk({ me: ['The Immortal Sun', 'Jace Beleren'], op: ['Jace Beleren'] }, { cards });
  check('Sun: nothing unread', unreadOf(H.def('The Immortal Sun')).length === 0, unreadOf(H.def('The Immortal Sun')));
  const me = H.G('me'), op = H.G('op');
  const jm = H.put('me:Jace Beleren'), jo = H.put('op:Jace Beleren');
  jm.counters = { loyalty: 3 }; jo.counters = { loyalty: 3 };
  check('without the Sun: both Jaces have loyalty options', me.loyaltyOptions(jm).length > 0 && op.loyaltyOptions(jo).length > 0);
  const sun = H.put('me:The Immortal Sun');
  check('with the Sun: the opponent\'s Jace has none (AI)', op.loyaltyOptions(jo).length === 0);
  check('with the Sun: its controller\'s Jace has none either', me.loyaltyOptions(jm).length === 0);
  const acts = L.legalActions(me).filter(a => /Jace/.test(a.label || ''));
  check('the person is offered no Jace loyalty ability', acts.length === 0, acts.map(a => a.label));
  check('the reason names the Sun', /The Immortal Sun: Players can't activate/.test(H.t.cantActivateWhy(op, jo, jo.def.loyaltyAbilities[0].a) || ''), H.t.cantActivateWhy(op, jo, jo.def.loyaltyAbilities[0].a));
  me.move(sun, 'graveyard'); H.settle();
  check('the Sun gone: loyalty abilities again', op.loyaltyOptions(jo).length > 0 && me.loyaltyOptions(jm).length > 0);
});

console.log('Teferi, Master of Time: its loyalty abilities at instant speed on any player\'s turn');
row('teferi', () => {
  const H = mk({ me: ['Teferi, Master of Time', 'Jace Beleren'], op: ['Grizzly Bears'] }, { cards });
  check('Teferi: its static stays unread (T35: reading it shifts the card lock sparring set; Will to pin the set)', unreadOf(H.def('Teferi, Master of Time')).length > 0, unreadOf(H.def('Teferi, Master of Time')));
  const me = H.G('me'), op = H.G('op');
  const tf = H.put('me:Teferi, Master of Time'), jc = H.put('me:Jace Beleren'); tf.counters = { loyalty: 3 }; jc.counters = { loyalty: 3 };
  check('Teferi reads the permission, Jace does not', me.instantLoyalty(tf) && !me.instantLoyalty(jc));
  H.t.active = op; op.phase = 'main1'; me.phase = 'main1';
  const acts = L.legalActions(me).filter(a => a.type === 'activate');
  check('on an opponent\'s turn the person is offered Teferi\'s loyalty abilities', acts.some(a => /Teferi/.test(a.label)), acts.map(a => a.label));
  check('… and not Jace\'s (another planeswalker)', !acts.some(a => /Jace/.test(a.label)), acts.map(a => a.label));
  const plus = tf.def.loyaltyAbilities.find(r => r.loyalty === 1);
  me.activateLoyalty(tf, plus); H.settle();
  check('+1 used on that turn: loyalty 4', (tf.counters.loyalty || 0) === 4, tf.counters);
  const again = L.legalActions(me).filter(a => /Teferi/.test(a.label || ''));
  check('once a turn (606.3): not offered again this turn', again.length === 0, again.map(a => a.label));
  H.t.active = me;
});

console.log('the Defilers: you may pay 2 life as an additional cost; one pip of that colour less');
row('defiler readers', () => {
  const H = mk({ me: ['Defiler of Faith', 'Defiler of Dreams', 'Defiler of Instinct'] }, { cards });
  for (const n of ['Defiler of Faith', 'Defiler of Dreams', 'Defiler of Instinct']) check(n + ': nothing unread', unreadOf(H.def(n)).length === 0, unreadOf(H.def(n)));
});
const defRow = (label, o, f) => row(label, () => {
  const H = mk({ me: o.me || [], op: o.op || [], op2: o.op2 || [] }, { cards, ai: true });
  for (const s of ['me', 'op', 'op2']) for (const n of o['bf_' + s] || []) H.put(s + ':' + n);
  for (const s of ['me', 'op', 'op2']) if (o['life_' + s] != null) H.G(s).you.life = o['life_' + s];
  f(H);
});
defRow('Faith, AI with 40 life', { me: ['Defiler of Faith', 'Serra Angel'], bf_me: ['Defiler of Faith'] }, H => {
  const me = H.G('me'), sa = H.put('me:Serra Angel', 'hand'); me.you.pool.push('W', 'W', 'W', 'C', 'C', 'C'); const info = me.castable(sa, 'hand'); me.you.pool.length = 0;
  check('Defiler of Faith, Serra Angel {3}{W}{W}, 40 life: the AI pays 2 life, {3}{W} left', info && info.defiler.length === 1 && info.cost.life === 2 && info.cost.pips.join('') === 'W' && info.cost.generic === 3, info && [info.cost, info.defiler.length]);
  H.cast('me:Serra Angel');
  check('… cast: 38 life, Serra Angel on the battlefield, the Soldier from its cast trigger', me.you.life === 38 && !!H.ref('me:Serra Angel').o && me.bf.some(o => /Soldier/.test(o.def.name)), [H.life(), H.bf('me')]);
});
defRow('Faith, AI with 15 life and mana enough', { me: ['Defiler of Faith', 'Serra Angel'], bf_me: ['Defiler of Faith'], life_me: 15 }, H => {
  const me = H.G('me'); H.cast('me:Serra Angel');
  check('15 life and the mana to pay: no life paid', me.you.life === 15 && !!H.ref('me:Serra Angel').o, H.life());
});
defRow('Faith, AI with 15 life one {W} short', { me: ['Defiler of Faith', 'Serra Angel'], bf_me: ['Defiler of Faith'], life_me: 15 }, H => {
  const me = H.G('me'); H.cast('me:Serra Angel', { pool: ['W', 'C', 'C', 'C'] });
  check('15 life, {W}{C}{C}{C} in pool: pays 2 life to cast it (13)', me.you.life === 13 && !!H.ref('me:Serra Angel').o, [H.life(), H.bf('me')]);
});
defRow('Faith, AI with 12 life one {W} short', { me: ['Defiler of Faith', 'Serra Angel'], bf_me: ['Defiler of Faith'], life_me: 12 }, H => {
  const me = H.G('me'), sa = H.put('me:Serra Angel', 'hand'); me.you.pool.push('W', 'C', 'C', 'C');
  check('12 life (10 after): the AI does not pay, and cannot cast it', !me.castable(sa, 'hand') && me.you.life === 12);
  me.you.pool.length = 0;
});
defRow('Faith: hybrid pip, not a nonpermanent, not another colour', { me: ['Defiler of Faith', 'Boros Reckoner', 'Swords to Plowshares', 'Hill Giant'], bf_me: ['Defiler of Faith'] }, H => {
  const me = H.G('me');
  const br = H.put('me:Boros Reckoner', 'hand'), sw = H.put('me:Swords to Plowshares', 'hand'), hg = H.put('me:Hill Giant', 'hand');
  me.you.pool.push('W', 'W', 'W', 'R', 'R', 'R');
  check('Boros Reckoner {R/W}{R/W}{R/W} (a white permanent): one hybrid pip off', me.defilerOffers(br).length === 1 && (me.castable(br, 'hand') || {}).cost.pips.length === 2, me.castable(br, 'hand') && me.castable(br, 'hand').cost);
  check('Swords to Plowshares (white, not a permanent spell): no offer', me.defilerOffers(sw).length === 0);
  check('Hill Giant (red): no offer from Faith', me.defilerOffers(hg).length === 0);
  me.you.pool.length = 0;
});
defRow('Dreams and Instinct: their own colours', { me: ['Defiler of Dreams', 'Defiler of Instinct', 'Phantom Warrior', 'Hill Giant', 'Serra Angel'], bf_me: ['Defiler of Dreams', 'Defiler of Instinct'] }, H => {
  const me = H.G('me');
  const pw = H.put('me:Phantom Warrior', 'hand'), hg = H.put('me:Hill Giant', 'hand'), sa = H.put('me:Serra Angel', 'hand');
  check('Phantom Warrior (blue): Dreams only', me.defilerOffers(pw).map(x => x.src.def.name).join() === 'Defiler of Dreams');
  check('Hill Giant (red): Instinct only', me.defilerOffers(hg).map(x => x.src.def.name).join() === 'Defiler of Instinct');
  check('Serra Angel (white): neither', me.defilerOffers(sa).length === 0);
  H.cast('me:Phantom Warrior');
  check('Phantom Warrior cast with 40 life: 38, the Dreams draw trigger drew a card', me.you.life === 38 && !!H.ref('me:Phantom Warrior').o, H.life());
  H.cast('me:Hill Giant', { aim: 'player:op' });
  check('Hill Giant cast: 36 life', me.you.life === 36 && !!H.ref('me:Hill Giant').o, H.life());
});
defRow('Faith: only its controller (WHO)', { op: ['Serra Angel'], op2: ['Defiler of Faith'], bf_op2: ['Defiler of Faith'] }, H => {
  const op = H.G('op'), sa = H.put('op:Serra Angel', 'hand');
  check('an opponent\'s Defiler of Faith offers nothing', op.defilerOffers(sa).length === 0);
  H.cast('op:Serra Angel');
  check('… op casts Serra Angel with no life paid, op2 unchanged', op.you.life === 40 && H.G('op2').you.life === 40 && !!H.ref('op:Serra Angel').o, H.life());
});
row('Faith: the person\'s castable takes the cut only when the mana needs it', () => {
  const H = mk({ me: ['Defiler of Faith', 'Serra Angel'] }, { cards });
  const me = H.G('me'); H.put('me:Defiler of Faith'); const sa = H.put('me:Serra Angel', 'hand');
  me.you.pool.push('W', 'W', 'C', 'C', 'C');
  const full = me.castable(sa, 'hand');
  check('enough mana: castable leaves it to the person (no cut, no life)', full && !full.defiler.length && !full.cost.life, full && full.cost);
  me.you.pool.length = 0; me.you.pool.push('W', 'C', 'C', 'C');
  const short = me.castable(sa, 'hand');
  check('one {W} short: castable offers it with the cut (the driver asks)', short && short.defiler.length === 1 && short.cost.life === 2, short && short.cost);
  me.you.pool.length = 0;
});

console.log('Changeling Wayfinder: "Changeling" filed as a grant is the keyword\'s own');
row('wayfinder', () => {
  const H = mk({ me: ['Changeling Wayfinder'] }, { cards, ai: true });
  check('nothing unread', unreadOf(H.def('Changeling Wayfinder')).length === 0, unreadOf(H.def('Changeling Wayfinder')));
  const o = H.put('me:Changeling Wayfinder'), me = H.G('me');
  check('… F.hasSub Goblin and Elf', require('../engine2/sim/filter').hasSub(me, o, 'goblin') && require('../engine2/sim/filter').hasSub(me, o, 'elf'));
});

console.log('Restless Spire: "During your turn, this creature has first strike." until end of turn');
row('spire', () => {
  const H = mk({ me: ['Restless Spire'], op: ['Silvercoat Lion'] }, { cards, ai: true });
  check('nothing unread', unreadOf(H.def('Restless Spire')).length === 0, unreadOf(H.def('Restless Spire')));
  const me = H.G('me'), op = H.G('op'), sp = H.put('me:Restless Spire'); sp.tapped = false; me.dirty();
  check('activated on its controller\'s turn', H.activate('me:Restless Spire', 0, { pool: ['U', 'R'] }) === true, H.skips());
  check('a 2/1 creature with first strike on its controller\'s turn', me.isCreature(sp) && H.pt('me:Restless Spire') === '2/1' && H.kws('me:Restless Spire').includes('first strike'), [H.pt('me:Restless Spire'), H.kws('me:Restless Spire')]);
  H.t.active = op; me.dirty();
  check('the same turn seen as another player\'s: no first strike (only during your turn)', !H.kws('me:Restless Spire').includes('first strike'), H.kws('me:Restless Spire'));
  H.t.active = me; me.dirty();
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
