#!/usr/bin/env node
'use strict';
// Part test c5 (20 Dec, triplet c5c34c): the Transformers keywords (more than meets the eye 702.162, convert 701.50, living
// metal 702.161) and offering (702.48), with the cards that carry them, played on the three-seat table of
// scripts/sim-seat-harness.js. Card rows + IR in scripts/fixtures/parts/c5-cards.json.
const path = require('path');
const { mk, sim } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/c5-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const ARCEE = 'Arcee, Sharpshooter // Arcee, Acrobatic Coupe';
const opTurn = (H) => { H.t.active = H.G('op'); for (const g of H.t.games) g.phase = g === H.G('op') ? 'main1' : 'opp'; };
const myTurn = (H) => { H.t.active = H.G('me'); for (const g of H.t.games) g.phase = g === H.G('me') ? 'main1' : 'opp'; };

console.log('More than meets the eye: cast converted for its cost, from the hand; living metal; convert both ways (Arcee)');
row('Arcee: cast converted for {R}{W}', () => {
  const H = mk({ me: [ARCEE, 'Giant Growth', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const a = H.put('me:' + ARCEE, 'hand');
  g.you.pool.push('R', 'W');
  check('{R}{W} pays the more than meets the eye cost', !!g.castable(a, 'mtmte'), null);
  check('{R}{W} does not pay its mana cost {1}{R}{W}', !g.castable(a, 'hand'), null);
  const info = g.castable(a, 'mtmte');
  check('mana value on the stack is the front face\'s (3)', info && (a.def.backDef._mtmteCast || {}).mv === 3, info && a.def.backDef._mtmteCast && a.def.backDef._mtmteCast.mv);
  g.cast(a, info); g.you.pool.length = 0; H.settle();
  check('enters converted: Arcee, Acrobatic Coupe', a.zone === 'battlefield' && a.def.name === 'Arcee, Acrobatic Coupe', [a.zone, a.def.name, H.log(/Arcee/, 4)]);
  check('logged as converted', H.log(/converted, for its more than meets the eye cost/).length === 1, H.log(/Arcee/, 4));
  check('living metal: a 2/2 artifact creature during my turn', g.isCreature(a) && H.pt('me:Arcee, Acrobatic Coupe') === '2/2', [g.isCreature(a), H.pt('me:Arcee, Acrobatic Coupe')]);
  opTurn(H);
  check("living metal: not a creature during an opponent's turn", !g.isCreature(a), g.isCreature(a));
  myTurn(H);
  // the back face: a spell that targets a creature or Vehicle I control: that many +1/+1 counters, convert
  H.cast('me:Giant Growth', { aim: a });
  check('Giant Growth on Arcee: one +1/+1 counter, converted to Arcee, Sharpshooter', a.def.name === ARCEE && ((a.counters || {})['+1/+1'] || 0) === 1, [a.def.name, a.counters, H.log(/Arcee|Giant Growth/, 6)]);
  check('the front face is a creature on any turn', (opTurn(H), g.isCreature(a)), null); myTurn(H);
  // the front face: {1}, remove counters: that much damage to target creature, convert
  const ogre = H.put('op:Gray Ogre');
  const r = H.activate('me:Arcee, Sharpshooter', 0, { pool: ['C'], aim: ogre });
  check('activated: 1 counter removed, 1 damage to Gray Ogre, converted back', r && a.def.name === 'Arcee, Acrobatic Coupe' && ((a.counters || {})['+1/+1'] || 0) === 0 && (ogre.damage || 0) === 1, [r, a.def.name, a.counters, ogre.damage, H.log(/Arcee|Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Arcee: from the command zone, converted, with commander tax', () => {
  const H = mk({ me: [ARCEE], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const a = H.put('me:' + ARCEE, 'command'); a.isCommander = true; g.commander = a; g.you.commanderCasts = 1;
  g.you.pool.push('R', 'W');
  check('one earlier cast: {R}{W} alone does not pay it (tax {2})', !g.castable(a, 'mtmte'), null);
  g.you.pool.push('C', 'C');
  const info = g.castable(a, 'mtmte');
  check('{2}{R}{W} pays it from the command zone', !!info && info.cost.generic === 2, info && info.cost);
  if (info) { g.cast(a, info); g.you.pool.length = 0; H.settle(); }
  check('on the battlefield converted; commander casts now 2', a.zone === 'battlefield' && a.def.name === 'Arcee, Acrobatic Coupe' && g.you.commanderCasts === 2, [a.zone, a.def.name, g.you.commanderCasts]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Arcee: the AI casts it converted when it has only {R}{W}', () => {
  const H = mk({ me: [ARCEE, 'Mountain', 'Plains', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Mountain'); H.put('me:Plains'); H.put('me:Grizzly Bears'); const a = H.put('me:' + ARCEE, 'hand');
  for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile');   // no land drop: two mana only
  g.pilot = sim.makePilot({ interaction: 'fire' });
  H.t.round++; H.t.seatTurn(g); H.settle();
  check('cast converted on its own turn', a.zone === 'battlefield' && a.def.name === 'Arcee, Acrobatic Coupe', [a.zone, a.def.name, H.log(/Arcee|cast/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Arcee: a converted Arcee that leaves the battlefield is the front face again', () => {
  const H = mk({ me: [ARCEE], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const a = H.put('me:' + ARCEE, 'hand');
  H.cast('me:' + ARCEE, { mode: 'mtmte', pool: ['R', 'W'] });
  check('converted', a.def.name === 'Arcee, Acrobatic Coupe', a.def.name);
  g.move(a, 'hand'); H.settle();
  check('in the hand: Arcee, Sharpshooter (front face)', a.zone === 'hand' && a.def.name === ARCEE, [a.zone, a.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const RATCHET = 'Ratchet, Field Medic // Ratchet, Rescue Racer';
console.log('Ratchet: whenever you gain life, you may convert; when you do, return an artifact card with mana value up to the life gained this turn, tapped');
row('Ratchet: front face, gain 2 life', () => {
  const H = mk({ me: [RATCHET, 'Sol Ring', 'Mind Stone', 'Wurmcoil Engine', 'Healing Salve'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const r = H.put('me:' + RATCHET);
  for (const n of ['Mind Stone', 'Wurmcoil Engine']) H.put('me:' + n, 'graveyard');
  g.gainLife(2); H.settle();
  const ms = H.find('me:Mind Stone', ['graveyard']) || g.bf.find(o => o.def.name === 'Mind Stone');
  check('converted to Ratchet, Rescue Racer', r.def.name === 'Ratchet, Rescue Racer', [r.def.name, H.log(/Ratchet|Mind Stone|Wurmcoil/, 6)]);
  check('Mind Stone (mana value 2) returned tapped; Wurmcoil Engine (6) stays', ms && ms.zone === 'battlefield' && ms.tapped && H.find('me:Wurmcoil Engine', ['graveyard']), [ms && ms.zone, ms && ms.tapped, H.z('me', 'graveyard')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Ratchet: back face, a nontoken artifact of mine to the graveyard converts it, once each turn', () => {
  const H = mk({ me: [RATCHET, 'Sol Ring', 'Mind Stone', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const r = H.put('me:' + RATCHET, 'hand');
  H.cast('me:' + RATCHET, { mode: 'mtmte', pool: ['W', 'C'] });
  check('cast converted for {1}{W}: Ratchet, Rescue Racer, a 1/4 creature on my turn', r.def.name === 'Ratchet, Rescue Racer' && g.isCreature(r) && H.pt('me:Ratchet, Rescue Racer') === '1/4', [r.def.name, g.isCreature(r), H.pt('me:Ratchet, Rescue Racer')]);
  check('lifelink on the back face', H.kws('me:Ratchet, Rescue Racer').includes('lifelink'), H.kws('me:Ratchet, Rescue Racer'));
  const sr = H.put('me:Sol Ring'), ms = H.put('me:Mind Stone');
  g.move(sr, 'graveyard'); H.settle();
  check('Sol Ring to the graveyard: converted to Ratchet, Field Medic', r.def.name === RATCHET, [r.def.name, H.log(/Ratchet|Sol Ring/, 6)]);
  check('front face: a 2/4', H.pt('me:Ratchet, Field Medic') === '2/4', H.pt('me:Ratchet, Field Medic'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Ratchet: back face, once each turn', () => {
  const H = mk({ me: [RATCHET, 'Sol Ring', 'Mind Stone', 'Healing Salve'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const r = H.put('me:' + RATCHET, 'hand');
  H.cast('me:' + RATCHET, { mode: 'mtmte', pool: ['W', 'C'] });
  const sr = H.put('me:Sol Ring'), ms = H.put('me:Mind Stone');
  g.move(sr, 'graveyard'); H.settle();
  check('first artifact: converted to the front face', r.def.name === RATCHET, r.def.name);
  // back to the back face by its own front trigger (gain life, decline nothing): then a second artifact this turn does nothing
  g.gainLife(1); H.settle();
  const back = r.def.name === 'Ratchet, Rescue Racer';
  g.move(ms, 'graveyard'); H.settle();
  check('(converted again by gaining life) a second artifact this turn: no second convert', !back || r.def.name === 'Ratchet, Rescue Racer', [back, r.def.name, H.log(/Ratchet/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const SOUNDWAVE = 'Soundwave, Sonic Spy // Soundwave, Superior Captain';
console.log('Soundwave: converted; an odd / even spell converts it and makes Ravage / Laserbeak; a token\'s combat damage casts a copy from their graveyard');
row('Soundwave: back face, odd mana value', () => {
  const H = mk({ me: [SOUNDWAVE, 'Lightning Bolt', 'Divination'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const s = H.put('me:' + SOUNDWAVE, 'hand');
  H.cast('me:' + SOUNDWAVE, { mode: 'mtmte', pool: ['W', 'U', 'B', 'C', 'C'] });
  check('cast converted for {2}{W}{U}{B}: Soundwave, Superior Captain (an artifact, not a creature)', s.def.name === 'Soundwave, Superior Captain' && !g.isCreature(s), [s.def.name, g.isCreature(s)]);
  H.cast('me:Lightning Bolt', { aim: 'player:op' });
  const rav = g.bf.find(o => o.def.name === 'Ravage');
  check('Lightning Bolt (1, odd): converted to Soundwave, Sonic Spy and Ravage made', s.def.name === SOUNDWAVE && !!rav, [s.def.name, H.bf('me'), H.log(/Soundwave|Ravage|Laserbeak/, 6)]);
  check('Ravage: a legendary 3/3 black Robot artifact creature token with menace and deathtouch', rav && rav.isToken && H.pt('me:Ravage') === '3/3' && H.kws('me:Ravage').includes('menace') && H.kws('me:Ravage').includes('deathtouch') && rav.def.isLegendary, rav && [H.pt('me:Ravage'), H.kws('me:Ravage'), rav.def.isLegendary]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Soundwave: back face, even mana value', () => {
  const H = mk({ me: [SOUNDWAVE, 'Mind Stone'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const s = H.put('me:' + SOUNDWAVE, 'hand');
  H.cast('me:' + SOUNDWAVE, { mode: 'mtmte', pool: ['W', 'U', 'B', 'C', 'C'] });
  H.cast('me:Mind Stone');
  const lb = g.bf.find(o => o.def.name === 'Laserbeak');
  check('Mind Stone (2, even): converted, Laserbeak made (2/2 flying, hexproof)', s.def.name === SOUNDWAVE && lb && H.pt('me:Laserbeak') === '2/2' && H.kws('me:Laserbeak').includes('flying') && H.kws('me:Laserbeak').includes('hexproof'), [s.def.name, H.bf('me'), lb && H.kws('me:Laserbeak')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Soundwave: front face, a creature token deals 3 combat damage: a 3-mana-value instant or sorcery from their graveyard, copied and cast free; convert', () => {
  const H = mk({ me: [SOUNDWAVE, 'Lightning Bolt', 'Hill Giant x20'], op: ['Divination', 'Lightning Bolt', 'Shatter'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const s = H.put('me:' + SOUNDWAVE, 'hand');
  H.cast('me:' + SOUNDWAVE, { mode: 'mtmte', pool: ['W', 'U', 'B', 'C', 'C'] });
  H.cast('me:Lightning Bolt', { aim: 'player:op2' });
  const rav = g.bf.find(x => x.def.name === 'Ravage'); if (rav) rav.sick = false;
  for (const n of ['Divination', 'Lightning Bolt', 'Shatter']) H.put('op:' + n, 'graveyard');
  const hand0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Ravage', 'op']] });
  const div = o.you.exile.find(x => x.def.name === 'Divination');
  check('Divination (mana value 3) exiled from op\'s graveyard; Lightning Bolt (1) and Shatter (2) stay', !!div && o.you.graveyard.some(x => x.def.name === 'Lightning Bolt') && o.you.graveyard.some(x => x.def.name === 'Shatter'), [H.z('op', 'graveyard'), H.z('op', 'exile'), H.log(/Soundwave|Divination|exile|copy/i, 10)]);
  check('the copy cast: I drew two more (beyond the draw step)', g.you.hand.length >= hand0 + 3, [g.you.hand.length, hand0]);
  check('converted to Soundwave, Superior Captain', s.def.name === 'Soundwave, Superior Captain', s.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});

for (const yes of [true, false]) row('Soundwave: the person\'s seat, asked once whether to cast the copy (' + (yes ? 'yes' : 'no') + ')', () => {
  const H = mk({ me: [SOUNDWAVE, 'Lightning Bolt', 'Hill Giant x20'], op: ['Divination'], op2: [] }, { cards });
  const g = H.G('me');
  const s = H.put('me:' + SOUNDWAVE, 'hand');
  H.cast('me:' + SOUNDWAVE, { mode: 'mtmte', pool: ['W', 'U', 'B', 'C', 'C'] });
  H.cast('me:Lightning Bolt', { aim: 'player:op2' });
  const rav = g.bf.find(x => x.def.name === 'Ravage'); if (rav) rav.sick = false;
  H.put('op:Divination', 'graveyard');
  H.asked.length = 0; H.ans.may_cast = yes;
  H.turn('me', { attack: [['me:Ravage', 'op']] });
  check('one question about the copy', H.asked.filter(q => /divination|copy/i.test(q)).length === 1, H.asked);
  check(yes ? 'cast: converted' : 'declined: not cast, not converted', (s.def.name === 'Soundwave, Superior Captain') === yes && H.log(/cast Divination without paying/).length === (yes ? 1 : 0), [s.def.name, H.log(/Divination|Soundwave/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
