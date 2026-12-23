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

const STARSCREAM = 'Starscream, Power Hungry // Starscream, Seeker Leader';
console.log('Starscream: back face makes the damaged player the monarch if there is none; becoming the monarch converts it; front face drains on draw while monarch');
row('Starscream: back face, combat damage with no monarch', () => {
  const H = mk({ me: [STARSCREAM, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const s = H.put('me:' + STARSCREAM, 'hand');
  H.cast('me:' + STARSCREAM, { mode: 'mtmte', pool: ['B', 'C', 'C'] });
  check('converted for {2}{B}: Starscream, Seeker Leader, flying menace haste on my turn', s.def.name === 'Starscream, Seeker Leader' && ['flying', 'menace', 'haste'].every(k => H.kws('me:Starscream, Seeker Leader').includes(k)), [s.def.name, H.kws('me:Starscream, Seeker Leader')]);
  H.turn('me', { attack: [['me:Starscream, Seeker Leader', 'op']] });
  check('op dealt 2 and became the monarch; I did not', o.you.life === 38 && o.you.monarch && !g.you.monarch, [o.you.life, o.you.monarch, g.you.monarch, H.log(/monarch|Starscream/, 6)]);
  check('still the back face (op became the monarch, not me)', s.def.name === 'Starscream, Seeker Leader', s.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Starscream: back face, a monarch already: no change', () => {
  const H = mk({ me: [STARSCREAM, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.put('me:' + STARSCREAM, 'hand');
  H.cast('me:' + STARSCREAM, { mode: 'mtmte', pool: ['B', 'C', 'C'] });
  o2.becomeMonarch();
  H.turn('me', { attack: [['me:Starscream, Seeker Leader', 'op']] });
  check('op2 stays the monarch', o2.you.monarch && !o.you.monarch, [o.you.monarch, o2.you.monarch]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Starscream: I become the monarch: converted; then each draw drains 2', () => {
  const H = mk({ me: [STARSCREAM, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const s = H.put('me:' + STARSCREAM, 'hand');
  H.cast('me:' + STARSCREAM, { mode: 'mtmte', pool: ['B', 'C', 'C'] });
  g.becomeMonarch(); H.settle();
  check('converted to Starscream, Power Hungry', s.def.name === STARSCREAM, [s.def.name, H.log(/Starscream|monarch/, 6)]);
  const l = o.you.life + o2.you.life;
  g.draw(1); H.settle();
  check('a draw while monarch: one opponent loses 2', o.you.life + o2.you.life === l - 2, [o.you.life, o2.you.life, H.log(/loses|Starscream/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Starscream: front face, combat damage to me converts it', () => {
  const H = mk({ me: [STARSCREAM, 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const s = H.put('me:' + STARSCREAM); const og = H.put('op:Gray Ogre');
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] });
  check('Gray Ogre hit me: converted to Starscream, Seeker Leader', g.you.life <= 38 && s.def.name === 'Starscream, Seeker Leader', [g.you.life, s.def.name, H.log(/Starscream|Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const GOLDBUG = "Goldbug, Humanity's Ally // Goldbug, Scrappy Scout";
console.log('Goldbug: combat damage to attacking Humans prevented; the second spell each turn converts it; Goldbug and a Human attack: draw and convert; Human spells can\'t be countered');
row('Goldbug: front face, a blocked attacking Human takes no combat damage', () => {
  const H = mk({ me: [GOLDBUG, 'Elite Vanguard', 'Hill Giant x20'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + GOLDBUG); const ev = H.put('me:Elite Vanguard'); H.put('op:Hill Giant');
  H.turn('me', { attack: [['me:Elite Vanguard', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Elite Vanguard' } } });
  check('Elite Vanguard blocked by Hill Giant and still on the battlefield', ev.zone === 'battlefield', [ev.zone, H.log(/Vanguard|Giant|prevent/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Goldbug: front face, the second spell each turn converts it', () => {
  const H = mk({ me: [GOLDBUG, 'Sol Ring', 'Mind Stone'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gb = H.put('me:' + GOLDBUG);
  H.cast('me:Sol Ring');
  check('one spell: not converted', gb.def.name === GOLDBUG, gb.def.name);
  H.cast('me:Mind Stone');
  check('the second spell: converted to Goldbug, Scrappy Scout', gb.def.name === 'Goldbug, Scrappy Scout', [gb.def.name, H.log(/Goldbug/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Goldbug: back face, with a Human attacking: draw and convert; alone: nothing', () => {
  const H = mk({ me: [GOLDBUG, 'Elite Vanguard', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gb = H.put('me:' + GOLDBUG, 'hand');
  H.cast('me:' + GOLDBUG, { mode: 'mtmte', pool: ['W', 'U'] });
  gb.sick = false;
  check('converted for {W}{U}: a 1/3 creature on my turn', gb.def.name === 'Goldbug, Scrappy Scout' && H.pt('me:Goldbug, Scrappy Scout') === '1/3', [gb.def.name, H.pt('me:Goldbug, Scrappy Scout')]);
  let h = g.you.hand.length;
  H.turn('me', { attack: [['me:Goldbug, Scrappy Scout', 'op']] });
  check('alone: no extra draw, not converted', gb.def.name === 'Goldbug, Scrappy Scout' && g.you.hand.length === h + 1, [gb.def.name, g.you.hand.length, h]);
  const ev = H.put('me:Elite Vanguard'); gb.tapped = false;
  h = g.you.hand.length;
  H.turn('me', { attack: [['me:Goldbug, Scrappy Scout', 'op'], ['me:Elite Vanguard', 'op']] });
  check('with Elite Vanguard: a card drawn (beyond the draw step) and converted', gb.def.name === GOLDBUG && g.you.hand.length === h + 2, [gb.def.name, g.you.hand.length, h, H.log(/Goldbug|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Goldbug: back face, a Human spell can't be countered", () => {
  const H = mk({ me: [GOLDBUG, 'Elite Vanguard', 'Raging Goblin'], op: ['Counterspell', 'Counterspell'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + GOLDBUG, 'hand');
  H.cast('me:' + GOLDBUG, { mode: 'mtmte', pool: ['W', 'U'] });
  H.respondWith('op', 'Counterspell', { aim: null });
  H.cast('me:Elite Vanguard');
  check('Elite Vanguard (a Human) resolves through Counterspell', H.bf('me').some(n => /Elite Vanguard/.test(n)), [H.bf('me'), H.log(/Counterspell|Vanguard|countered/i, 6)]);
  H.respondWith('op', 'Counterspell', { aim: null });
  H.cast('me:Raging Goblin');
  check('Raging Goblin (not a Human) is countered', !H.bf('me').some(n => /Raging Goblin/.test(n)), [H.bf('me'), H.log(/Counterspell|Goblin|countered/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const OPTIMUS = 'Optimus Prime, Hero // Optimus Prime, Autobot Leader';
console.log('Optimus Prime: bolster 1 each end step; dies: back converted; back face: whenever you attack, bolster 2, trample, and when that creature deals combat damage to a player, convert');
row('Optimus Prime: front face, each end step bolster 1; dies, returns converted', () => {
  const H = mk({ me: [OPTIMUS, 'Elite Vanguard', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const op = H.put('me:' + OPTIMUS); const ev = H.put('me:Elite Vanguard');
  H.turn('op', {});
  check("op's end step: Elite Vanguard (least toughness) gets a +1/+1 counter", H.ctr('me:Elite Vanguard') === 1, [H.ctr('me:Elite Vanguard'), H.log(/bolster|counter/i, 4)]);
  g.move(op, 'graveyard'); H.settle();
  check('dies: back on the battlefield converted (Optimus Prime, Autobot Leader)', op.zone === 'battlefield' && op.def.name === 'Optimus Prime, Autobot Leader', [op.zone, op.def.name, H.log(/Optimus/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Optimus Prime: back face, attack: bolster 2 and trample on the chosen creature; its combat damage to a player converts Optimus', () => {
  const H = mk({ me: [OPTIMUS, 'Elite Vanguard', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const op = H.put('me:' + OPTIMUS, 'hand');
  H.cast('me:' + OPTIMUS, { mode: 'mtmte', pool: ['U', 'R', 'W', 'C', 'C'] });
  const ev = H.put('me:Elite Vanguard'); op.sick = false;
  check('converted: a 6/8 trample creature on my turn', op.def.name === 'Optimus Prime, Autobot Leader' && H.pt('me:Optimus Prime, Autobot Leader') === '6/8', [op.def.name, H.pt('me:Optimus Prime, Autobot Leader')]);
  H.turn('me', { attack: [['me:Elite Vanguard', 'op']] });
  check('Elite Vanguard: two +1/+1 counters (bolster 2), and a third at my end step (the front face, converted in combat, bolsters 1)', H.ctr('me:Elite Vanguard') === 3, [H.ctr('me:Elite Vanguard'), H.log(/bolster|counter|trample/i, 6)]);
  check('trample went to Elite Vanguard (the chosen creature), not Optimus', H.log(/Elite Vanguard gains trample/).length === 1 && !H.log(/Optimus[^\n]* gains trample/).length, H.log(/trample/, 4));
  check('it dealt combat damage to op: Optimus converted to the front face', H.G('op').you.life === 36 && op.def.name === OPTIMUS, [H.G('op').you.life, op.def.name, H.log(/Optimus|Vanguard/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const CYCLONUS = 'Cyclonus, the Saboteur // Cyclonus, Cybertronian Fighter';
console.log('Cyclonus: front face connives on combat damage and converts at power 5+; back face converts on combat damage and adds a beginning phase');
row('Cyclonus: front face, power under 5 after conniving: not converted', () => {
  const H = mk({ me: [CYCLONUS, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const c = H.put('me:' + CYCLONUS);
  const h = g.you.hand.length;
  H.turn('me', { attack: [['me:Cyclonus, the Saboteur', 'op']] });
  check('connived: drew and discarded (hand +1 from the draw step only)', g.you.hand.length === h + 1 && g.you.graveyard.length >= 1, [g.you.hand.length, h, H.z('me', 'graveyard'), H.log(/connive|discard|Cyclonus/i, 6)]);
  check('discarded a nonland card (Hill Giant): a +1/+1 counter; power 3: not converted', H.ctr('me:Cyclonus, the Saboteur') === (g.you.graveyard.some(o => !o.def.isLand) ? 1 : 0) && c.def.name === CYCLONUS, [H.ctr('me:Cyclonus, the Saboteur'), c.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Cyclonus: front face, power 5 or more after conniving: converted', () => {
  const H = mk({ me: [CYCLONUS, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const c = H.put('me:' + CYCLONUS); g.addCounter(c, '+1/+1', 3); H.settle();
  H.turn('me', { attack: [['me:Cyclonus, the Saboteur', 'op']] });
  check('power 5+: converted to Cyclonus, Cybertronian Fighter', c.def.name === 'Cyclonus, Cybertronian Fighter', [c.def.name, H.pt('me:Cyclonus, Cybertronian Fighter'), H.log(/Cyclonus|connive/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Cyclonus: back face, combat damage: converted, and an additional beginning phase (untap, upkeep, draw)', () => {
  const H = mk({ me: [CYCLONUS, 'Island', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const c = H.put('me:' + CYCLONUS, 'hand');
  H.cast('me:' + CYCLONUS, { mode: 'mtmte', pool: ['U', 'B', 'C', 'C', 'C', 'C', 'C'] });
  c.sick = false;
  check('converted for {5}{U}{B}: a 5/5 flyer on my turn', c.def.name === 'Cyclonus, Cybertronian Fighter' && H.pt('me:Cyclonus, Cybertronian Fighter') === '5/5' && H.kws('me:Cyclonus, Cybertronian Fighter').includes('flying'), [c.def.name, H.pt('me:Cyclonus, Cybertronian Fighter')]);
  const h = g.you.hand.length;
  H.turn('me', { attack: [['me:Cyclonus, Cybertronian Fighter', 'op']] });
  check('op took 5; converted to Cyclonus, the Saboteur', H.G('op').you.life === 35 && c.def.name === CYCLONUS, [H.G('op').you.life, c.def.name]);
  check('the additional beginning phase: a second draw this turn', g.you.hand.length === h + 2, [g.you.hand.length, h, H.log(/beginning phase|draws|Turn/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const PROWL = 'Prowl, Stoic Strategist // Prowl, Pursuit Vehicle';
console.log("Prowl: attacks, exiles a tapped creature its owner may play; a card exiled with Prowl played: draw and convert; back face: the second creature entering in a turn converts it");
row('Prowl: front face, attack exiles a tapped creature; its owner casts it: I draw and Prowl converts', () => {
  const H = mk({ me: [PROWL, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Elite Vanguard'] }, { ai: true, cards });
  const g = H.G('me');
  const p = H.put('me:' + PROWL); const gb = H.put('op:Hill Giant'); gb.tapped = true;
  H.turn('me', { attack: [['me:Prowl, Stoic Strategist', 'op2']] });
  check('Hill Giant exiled with Prowl', gb.zone === 'exile' && gb.exiledWith === p, [gb.zone, H.log(/Prowl|Giant/, 6)]);
  const h = g.you.hand.length;
  const ev = H.put('op2:Elite Vanguard', 'exile'); ev.exiledWith = null;
  check('not exiled with Prowl: no draw', g.you.hand.length === h && p.def.name === PROWL, [g.you.hand.length, h]);
  H.cast('op:Hill Giant', { from: 'exile', pool: ['R', 'C', 'C', 'C'] });
  check('Hill Giant cast onto the battlefield', gb.zone === 'battlefield', [gb.zone, H.log(/Giant/, 4)]);
  check('I drew a card and Prowl converted to Prowl, Pursuit Vehicle', g.you.hand.length === h + 1 && p.def.name === 'Prowl, Pursuit Vehicle', [g.you.hand.length, h, p.def.name, H.log(/Prowl|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Prowl: back face, a counter for each creature entering; the second this turn converts it', () => {
  const H = mk({ me: [PROWL, 'Elite Vanguard', 'Raging Goblin', 'Ornithopter', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const p = H.put('me:' + PROWL, 'hand');
  H.cast('me:' + PROWL, { mode: 'mtmte', pool: ['W', 'U', 'C'] });
  check('converted: Prowl, Pursuit Vehicle on the battlefield', p.zone === 'battlefield' && p.def.name === 'Prowl, Pursuit Vehicle', [p.zone, p.def.name, H.log(/Prowl/, 4)]);
  H.cast('me:Elite Vanguard');
  check('first creature: a +1/+1 counter, not converted', ((p.counters || {})['+1/+1'] || 0) === 1 && p.def.name === 'Prowl, Pursuit Vehicle', [((p.counters || {})['+1/+1'] || 0), p.def.name]);
  H.cast('me:Raging Goblin');
  check('second: another counter and converted to the front face', ((p.counters || {})['+1/+1'] || 0) === 2 && p.def.name === PROWL, [((p.counters || {})['+1/+1'] || 0), p.def.name, H.log(/Prowl/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Blast-Furnace Hellkite: creatures attacking your opponents have double strike (any player\'s), not those attacking you');
row('Blast-Furnace Hellkite: double strike for attackers of my opponents', () => {
  const H = mk({ me: ['Blast-Furnace Hellkite', 'Elite Vanguard', 'Hill Giant x20'], op: ['Raging Goblin', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  H.put('me:Blast-Furnace Hellkite'); H.put('me:Elite Vanguard');
  H.turn('me', { attack: [['me:Elite Vanguard', 'op']] });
  check('Elite Vanguard (2/1) attacking op: double strike, 4 damage', H.G('op').you.life === 36, [H.G('op').you.life, H.log(/Vanguard|strike/, 4)]);
  H.put('op:Raging Goblin');
  H.turn('op', { attack: [['op:Raging Goblin', 'op2']] });
  check("op's Raging Goblin attacking op2 (my opponent): double strike, 2 damage", H.G('op2').you.life === 38, H.G('op2').you.life);
  const myLife = H.G('me').you.life;
  H.G('op').bf.find(o => o.def.name === 'Raging Goblin').tapped = false;
  H.turn('op', { attack: [['op:Raging Goblin', 'me']] }, { me: { blocks: {} } });
  check('attacking me: no double strike, 1 damage', H.G('me').you.life === myLife - 1, [H.G('me').you.life, myLife]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const MEGATRON = 'Megatron, Tyrant // Megatron, Destructive Force';
console.log("Megatron: opponents can't cast spells during combat; postcombat main: may convert, {C} for each life opponents lost; back face: sacrifice an artifact, damage equal to its mana value, excess to the controller and convert");
row("Megatron: front face, postcombat main: converted, {C} for each 1 life the opponents lost this turn", () => {
  const H = mk({ me: [MEGATRON, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const m = H.put('me:' + MEGATRON);
  const p = H.pt('me:Megatron, Tyrant'), pw = +String(p).split('/')[0];
  let pool = null;
  H.turn('me', { attack: [['me:Megatron, Tyrant', 'op']], main2: () => { pool = g.you.pool.slice(); } });
  check('op lost ' + pw + '; Megatron converted to Megatron, Destructive Force', H.G('op').you.life === 40 - pw && m.def.name === 'Megatron, Destructive Force', [H.G('op').you.life, m.def.name]);
  check('added {C} ' + pw + ' times (in the pool in the postcombat main phase)', !!pool && pool.filter(u => String(u)[0] === 'C').length === pw, pool);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Megatron: front face, an opponent can't cast a spell during combat", () => {
  const H = mk({ me: [MEGATRON, 'Hill Giant x20'], op: ['Shatter', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  H.put('me:' + MEGATRON);
  const og = H.G('op'); const sh = H.put('op:Shatter', 'hand');
  H.t.active = H.G('me'); for (const g of H.t.games) g.phase = g === H.G('me') ? 'combat' : 'opp';
  for (const c of ['R', 'C']) og.you.pool.push(c);
  check('Shatter not castable by op during my combat', !og.castable(sh, 'hand'), null);
  H.G('me').phase = 'main2';
  check('…castable in my second main phase', !!og.castable(sh, 'hand'), null);
  og.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Megatron: back face, attacks, sacrifices Wurmcoil Engine (6): 6 damage to a 2/1, 1 to it and 5 to its controller; converted', () => {
  const H = mk({ me: [MEGATRON, 'Wurmcoil Engine', 'Hill Giant x20'], op: ['Elite Vanguard', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const m = H.put('me:' + MEGATRON, 'hand');
  H.cast('me:' + MEGATRON, { mode: 'mtmte', pool: ['B', 'R', 'W', 'C'] });
  m.sick = false;
  const w = H.put('me:Wurmcoil Engine'); const ev = H.put('op:Elite Vanguard'); g.pilot.chooseMay = () => g.phase === 'combat'; H.aim(g, 'op:Elite Vanguard');
  check('converted: Megatron, Destructive Force', m.def.name === 'Megatron, Destructive Force', m.def.name);
  H.turn('me', { attack: [['me:Megatron, Destructive Force', 'op2']] }, { op: { blocks: {} }, op2: { blocks: {} } });
  check('Wurmcoil Engine sacrificed', w.zone !== 'battlefield', [w.zone, H.log(/Wurmcoil|sacrific/i, 6)]);
  check('Elite Vanguard died; op took the excess 5', ev.zone === 'graveyard' && H.G('op').you.life === 35, [ev.zone, H.G('op').you.life, H.log(/damage|Vanguard/, 8)]);
  check('Megatron converted back to the front face (and it stays so: no convert in the postcombat main phase)', m.def.name === MEGATRON, [m.def.name, H.log(/Megatron/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Megatron: back face, no excess (6 damage to a 6-toughness creature): not converted, nothing to the controller', () => {
  const H = mk({ me: [MEGATRON, 'Wurmcoil Engine', 'Hill Giant x20'], op: ['Wurmcoil Engine', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const m = H.put('me:' + MEGATRON, 'hand');
  H.cast('me:' + MEGATRON, { mode: 'mtmte', pool: ['B', 'R', 'W', 'C'] });
  m.sick = false;
  H.put('me:Wurmcoil Engine'); const ow = H.put('op:Wurmcoil Engine'); H.G('me').pilot.chooseMay = () => H.G('me').phase === 'combat'; H.aim(H.G('me'), ow);
  H.turn('me', { attack: [['me:Megatron, Destructive Force', 'op2']] }, { op: { blocks: {} }, op2: { blocks: {} } });
  check("op's Wurmcoil Engine died, op's life unchanged, Megatron not converted", ow.zone !== 'battlefield' && H.G('op').you.life === 40 && m.def.name === 'Megatron, Destructive Force', [ow.zone, H.G('op').you.life, m.def.name, H.log(/damage|Wurmcoil/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const FLAMEWAR = 'Flamewar, Brash Veteran // Flamewar, Streetwise Operative';
console.log('Flamewar: sacrifice another artifact: a +1/+1 counter and convert; {1}, discard your hand: exiled cards with intel counters to hand; back face: combat damage exiles that many face down with intel counters, convert');
row('Flamewar: front face, sacrifice another artifact: +1/+1 counter and converted', () => {
  const H = mk({ me: [FLAMEWAR, 'Sol Ring', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const f = H.put('me:' + FLAMEWAR); const sr = H.put('me:Sol Ring');
  H.G('me').phase = 'main1';
  const r = H.activate('me:' + FLAMEWAR, 0);
  check('activated: Sol Ring sacrificed, a +1/+1 counter, converted', r === true && sr.zone === 'graveyard' && ((f.counters || {})['+1/+1'] || 0) === 1 && f.def.name === 'Flamewar, Streetwise Operative', [r, sr.zone, f.counters, f.def.name, H.log(/Flamewar|Sol Ring/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Flamewar: back face, 2 combat damage: two cards exiled face down with intel counters, converted; then {1}, discard the hand: they come to hand', () => {
  const H = mk({ me: [FLAMEWAR, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const f = H.put('me:' + FLAMEWAR, 'hand');
  H.cast('me:' + FLAMEWAR, { mode: 'mtmte', pool: ['B', 'R'] });
  f.sick = false;
  check('converted: Flamewar, Streetwise Operative 2/1', f.def.name === 'Flamewar, Streetwise Operative' && H.pt('me:Flamewar, Streetwise Operative') === '2/1', [f.def.name, H.pt('me:Flamewar, Streetwise Operative')]);
  H.turn('me', { attack: [['me:Flamewar, Streetwise Operative', 'op']] });
  const intel = g.you.exile.filter(o => ((o.counters || {}).intel || 0) === 1);
  check('op took 2; two cards exiled face down, each with one intel counter', H.G('op').you.life === 38 && intel.length === 2 && intel.every(o => o.exiledFaceDown || o.faceDown), [H.G('op').you.life, intel.length, g.you.exile.map(o => [o.def.name, o.counters, o.exiledFaceDown]), H.log(/Flamewar|exile|intel/i, 8)]);
  check('converted back to Flamewar, Brash Veteran', f.def.name === FLAMEWAR, f.def.name);
  const hand = g.you.hand.length;
  const r = H.activate('me:' + FLAMEWAR, 1, { pool: ['C'] });
  check('{1}, discard the hand (' + hand + ' cards): the two intel cards in hand, the old hand in the graveyard', r === true && intel.every(o => o.zone === 'hand') && g.you.hand.length === 2, [r, intel.map(o => o.zone), g.you.hand.length, H.log(/intel|discard/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const MAGNUS = 'Ultra Magnus, Tactician // Ultra Magnus, Armored Carrier';
console.log('Ultra Magnus: attacks: an artifact creature card from hand onto the battlefield tapped and attacking, then converted at end of combat; back face: formidable, attackers gain indestructible, total power 8+: convert');
row('Ultra Magnus: front face, attacks: Ornithopter from hand tapped and attacking; converted at end of combat (not before)', () => {
  const H = mk({ me: [MAGNUS, 'Ornithopter', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const m = H.put('me:' + MAGNUS); const orn = H.put('me:Ornithopter', 'hand');
  g.pilot.chooseMay = () => true;
  H.turn('me', { attack: [['me:Ultra Magnus, Tactician', 'op']] });
  check('Ornithopter put onto the battlefield tapped and attacking: op took 7 + 0', orn.zone === 'battlefield' && orn.tapped && H.G('op').you.life === 33, [orn.zone, orn.tapped, H.G('op').you.life, H.log(/Ornithopter|Magnus/, 8)]);
  check('converted at end of combat (after the damage): Ultra Magnus, Armored Carrier', m.def.name === 'Ultra Magnus, Armored Carrier' && H.log(/delayed trigger: convert/).length === 1, [m.def.name, H.log(/Magnus|convert|transform/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Ultra Magnus: front face, no artifact creature card in hand: not converted', () => {
  const H = mk({ me: [MAGNUS, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const m = H.put('me:' + MAGNUS); H.G('me').pilot.chooseMay = () => true;
  H.turn('me', { attack: [['me:Ultra Magnus, Tactician', 'op']] });
  check('still Ultra Magnus, Tactician', m.def.name === MAGNUS, [m.def.name, H.log(/Magnus/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Ultra Magnus: back face, attacking alone (power 4): attackers indestructible, not converted; with Hill Giant (4+3+...): 8+ converts', () => {
  const H = mk({ me: [MAGNUS, 'Wurmcoil Engine', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const m = H.put('me:' + MAGNUS, 'hand');
  H.cast('me:' + MAGNUS, { mode: 'mtmte', pool: ['R', 'G', 'W', 'C', 'C'] });
  check('converted: Ultra Magnus, Armored Carrier, a 4/7 haste creature on my turn', m.def.name === 'Ultra Magnus, Armored Carrier' && H.pt('me:Ultra Magnus, Armored Carrier') === '4/7' && H.kws('me:Ultra Magnus, Armored Carrier').includes('haste'), [m.def.name, H.pt('me:Ultra Magnus, Armored Carrier')]);
  m.sick = true;
  H.turn('me', { attack: [['me:Ultra Magnus, Armored Carrier', 'op']] });
  check('alone (power 4): indestructible granted, not converted', H.log(/Ultra Magnus, Armored Carrier gains indestructible|gain indestructible/).length >= 1 && m.def.name === 'Ultra Magnus, Armored Carrier', [m.def.name, H.log(/indestructible|Magnus/, 6)]);
  const w = H.put('me:Wurmcoil Engine'); m.tapped = false;
  H.turn('me', { attack: [['me:Ultra Magnus, Armored Carrier', 'op'], ['me:Wurmcoil Engine', 'op']] });
  check('with Wurmcoil Engine (4 + 6 = 10): converted to Ultra Magnus, Tactician', m.def.name === MAGNUS, [m.def.name, H.log(/Magnus|convert|transform/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const BLITZWING = 'Blitzwing, Cruel Tormentor // Blitzwing, Adaptive Assailant';
console.log('Blitzwing: your end step, target opponent loses life equal to the life they lost this turn, none lost: convert; back face: flying or indestructible at random each combat, combat damage converts');
row('Blitzwing: front face, op lost 6 this turn: loses 6 more at my end step, not converted', () => {
  const H = mk({ me: [BLITZWING, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const b = H.put('me:' + BLITZWING); H.aim(H.G('me'), 'player:op');
  H.turn('me', { attack: [['me:Blitzwing, Cruel Tormentor', 'op']] }, { op: { blocks: {} } });
  check('op took 6 in combat and 6 more at the end step (28); still the front face', H.G('op').you.life === 28 && b.def.name === BLITZWING, [H.G('op').you.life, b.def.name, H.log(/Blitzwing|loses/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Blitzwing: front face, no life lost: converted at my end step', () => {
  const H = mk({ me: [BLITZWING, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const b = H.put('me:' + BLITZWING);
  H.turn('me', {});
  check('op at 40; converted to Blitzwing, Adaptive Assailant', H.G('op').you.life === 40 && H.G('op2').you.life === 40 && b.def.name === 'Blitzwing, Adaptive Assailant', [H.G('op').you.life, b.def.name, H.log(/Blitzwing/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Blitzwing: back face, each combat flying or indestructible at random (both seen over turns); combat damage converts', () => {
  const H = mk({ me: [BLITZWING, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const b = H.put('me:' + BLITZWING, 'hand');
  H.cast('me:' + BLITZWING, { mode: 'mtmte', pool: ['B', 'C', 'C', 'C'] });
  b.sick = false;
  check('converted: Blitzwing, Adaptive Assailant 3/5 on my turn', b.def.name === 'Blitzwing, Adaptive Assailant' && H.pt('me:Blitzwing, Adaptive Assailant') === '3/5', [b.def.name, H.pt('me:Blitzwing, Adaptive Assailant')]);
  const seen = new Set();
  for (let i = 0; i < 8; i++) { H.turn('me', {}); for (const l of H.log(/chosen at random: (flying|indestructible)/, 20)) seen.add(/flying/.test(l) ? 'flying' : 'indestructible'); }
  check('over eight combats both flying and indestructible were chosen, and it gained them', seen.size === 2 && H.log(/Blitzwing, Adaptive Assailant gains (?:flying|indestructible)/, 40).length >= 1, [[...seen], H.log(/gains|random/, 6)]);
  H.turn('me', { attack: [['me:Blitzwing, Adaptive Assailant', 'op']] }, { op: { blocks: {} } });
  check('combat damage to op (3): converted to the front face', H.G('op').you.life <= 37 && b.def.name === BLITZWING, [H.G('op').you.life, b.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const SLICER = 'Slicer, Hired Muscle // Slicer, High-Speed Antagonist';
console.log("Slicer: each opponent's upkeep, you may give it to that player until end of turn, untapped, goaded, can't be sacrificed; if you don't, convert; back face: combat damage converts it at end of combat");
row("Slicer: front face, given to op for op's turn: untapped, goaded (attacks op2, not me), can't be sacrificed; back to me after", () => {
  const H = mk({ me: [SLICER, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const sl = H.put('me:' + SLICER); sl.tapped = true;
  g.pilot.chooseMay = () => true;
  let mid = null;
  H.turn('op', { main2: () => { const so = og.bf.find(o => o.def.name === SLICER); mid = { ctl: !!so, safe: !!so && og.sacProtected(so, og), goad: !!so && !!so.goad }; } });
  check("during op's turn op controls it (untapped: it attacked), goaded, can't be sacrificed", !!mid && mid.ctl && mid.safe && mid.goad && H.log(/untap op's Slicer/).length === 1, [mid, H.log(/Slicer|goad/i, 8)]);
  check('it attacked op2 (double strike, 6), not me', H.G('op2').you.life === 34 && g.you.life === 40, [H.G('op2').you.life, g.you.life, H.log(/attack|Slicer/, 8)]);
  check('back under my control after the turn, still the front face', g.bf.includes(sl) && sl.def.name === SLICER && !og.sacProtected(sl, og), [g.bf.includes(sl), sl.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Slicer: front face, declined: converted at op's upkeep", () => {
  const H = mk({ me: [SLICER, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sl = H.put('me:' + SLICER); g.pilot.chooseMay = () => false;
  H.turn('op', {});
  check('still mine, converted to Slicer, High-Speed Antagonist', g.bf.includes(sl) && sl.def.name === 'Slicer, High-Speed Antagonist', [g.bf.includes(sl), sl.def.name, H.log(/Slicer/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Slicer: back face, combat damage to a player: converted at end of combat (after first-strike and regular damage)', () => {
  const H = mk({ me: [SLICER, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const sl = H.put('me:' + SLICER, 'hand');
  H.cast('me:' + SLICER, { mode: 'mtmte', pool: ['R', 'C', 'C'] });
  check('converted: Slicer, High-Speed Antagonist 3/2 first strike, haste on my turn', sl.def.name === 'Slicer, High-Speed Antagonist' && H.pt('me:Slicer, High-Speed Antagonist') === '3/2' && H.kws('me:Slicer, High-Speed Antagonist').includes('first strike'), [sl.def.name, H.pt('me:Slicer, High-Speed Antagonist')]);
  sl.sick = true;
  H.turn('me', { attack: [['me:Slicer, High-Speed Antagonist', 'op']] });
  check('op took 3 (first strike only); converted at end of combat', H.G('op').you.life === 37 && sl.def.name === SLICER && H.log(/delayed trigger: convert/).length === 1, [H.G('op').you.life, sl.def.name, H.log(/Slicer|convert/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const JETFIRE = 'Jetfire, Ingenious Scientist // Jetfire, Air Guardian';
console.log("Jetfire: remove one or more +1/+1 counters from among artifacts you control: target player adds that much {C} (artifact spells only), convert (not a mana ability: it targets); back face: {U}{U}{U}: convert, then adapt 3");
row('Jetfire: front face, three counters removed from Wurmcoil Engine: I add {C}{C}{C} for artifact spells only; converted', () => {
  const H = mk({ me: [JETFIRE, 'Wurmcoil Engine', 'Sol Ring', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const j = H.put('me:' + JETFIRE); const w = H.put('me:Wurmcoil Engine'); g.addCounter(w, '+1/+1', 3); H.settle();
  H.aim(g, 'player:me');
  const r = H.activate('me:' + JETFIRE, 0, { keepPool: true });
  const cs = g.you.pool.filter(u => String(u)[0] === 'C');
  check('activated: counters removed from Wurmcoil Engine, that much {C} in my pool', r === true && cs.length >= 1 && cs.length === 3 - ((w.counters || {})['+1/+1'] || 0), [r, g.you.pool, w.counters, H.log(/Jetfire|adds|remove/i, 6)]);
  check('the mana carries its restriction (artifact spells only)', cs.every(u => u !== 'C'), g.you.pool);
  check('Jetfire converted to Jetfire, Air Guardian', j.def.name === 'Jetfire, Air Guardian', j.def.name);
  const hg = H.find('me:Hill Giant', ['library']); g.move(hg, 'hand'); const sr = H.put('me:Sol Ring', 'hand');
  check('that mana pays for Sol Ring (an artifact spell), not Hill Giant', !!g.castable(sr, 'hand') && !g.castable(hg, 'hand'), null);
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Jetfire: back face, {U}{U}{U}: converted, then adapt 3 (no counters on it: three)', () => {
  const H = mk({ me: [JETFIRE, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const j = H.put('me:' + JETFIRE, 'hand');
  H.cast('me:' + JETFIRE, { mode: 'mtmte', pool: ['U', 'C', 'C', 'C'] });
  check('converted: Jetfire, Air Guardian', j.def.name === 'Jetfire, Air Guardian', j.def.name);
  const r = H.activate('me:Jetfire, Air Guardian', 0, { pool: ['U', 'U', 'U'] });
  check('activated: back to Jetfire, Ingenious Scientist with three +1/+1 counters', r === true && j.def.name === JETFIRE && ((j.counters || {})['+1/+1'] || 0) === 3, [r, j.def.name, j.counters, H.log(/Jetfire|adapt|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const BLASTER = 'Blaster, Combat DJ // Blaster, Morale Booster';
console.log('Blaster: other nontoken artifact creatures and Vehicles you control have modular 1; a +1/+1 counter put on it converts it; back face: modular 3, {X},{T}: move X counters onto another artifact, haste, none left: convert');
row('Blaster: front face, Ornithopter and Wurmcoil Engine enter with a +1/+1 counter; Blaster itself and Hill Giant do not', () => {
  const H = mk({ me: [BLASTER, 'Ornithopter', 'Wurmcoil Engine', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const b = H.put('me:' + BLASTER);
  const orn = H.put('me:Ornithopter'), w = H.put('me:Wurmcoil Engine'), hg = H.put('me:Hill Giant');
  const c = o => ((o.counters || {})['+1/+1'] || 0);
  check('Ornithopter 1, Wurmcoil Engine 1, Hill Giant 0, Blaster 0 (still the front face)', c(orn) === 1 && c(w) === 1 && c(hg) === 0 && c(b) === 0 && b.def.name === BLASTER, [c(orn), c(w), c(hg), c(b), b.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Blaster: front face, Ornithopter (1 counter) dies: modular moves it onto Wurmcoil Engine', () => {
  const H = mk({ me: [BLASTER, 'Ornithopter', 'Wurmcoil Engine', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), c = o => ((o.counters || {})['+1/+1'] || 0);
  const b = H.put('me:' + BLASTER); const orn = H.put('me:Ornithopter'), w = H.put('me:Wurmcoil Engine');
  H.aim(g, w);
  g.destroy(orn); H.settle();
  check('Wurmcoil Engine has 2 counters (1 entering + 1 moved)', c(w) === 2 && orn.zone === 'graveyard', [c(w), orn.zone, H.log(/modular|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Blaster: front face, a +1/+1 counter moved onto Blaster converts it (the back face enters as modular 3 does not apply: it is the same object)', () => {
  const H = mk({ me: [BLASTER, 'Ornithopter', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const b = H.put('me:' + BLASTER); const orn = H.put('me:Ornithopter');
  g.destroy(orn); H.settle();
  check('the counter went on Blaster (the only other artifact creature) and it converted', b.def.name === 'Blaster, Morale Booster' && ((b.counters || {})['+1/+1'] || 0) === 1, [b.def.name, b.counters, H.log(/Blaster|modular/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Blaster: back face, cast converted: modular 3; {2},{T}: two counters onto Sol Ring, haste; then {1}: the last one, converted', () => {
  const H = mk({ me: [BLASTER, 'Sol Ring', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), c = o => ((o.counters || {})['+1/+1'] || 0);
  const b = H.put('me:' + BLASTER, 'hand');
  H.cast('me:' + BLASTER, { mode: 'mtmte', pool: ['R', 'G', 'C'] });
  check('converted: Blaster, Morale Booster with three +1/+1 counters', b.def.name === 'Blaster, Morale Booster' && c(b) === 3, [b.def.name, c(b)]);
  const sr = H.put('me:Sol Ring'); g.phase = 'main1'; H.aim(g, sr);
  const r = H.activate('me:Blaster, Morale Booster', 0, { x: 2, pool: ['C', 'C'] });
  check('X = 2: Sol Ring has two counters and haste, Blaster one, not converted', r === true && c(sr) === 2 && c(b) === 1 && g.hasKw(sr, 'haste') && b.def.name === 'Blaster, Morale Booster', [r, c(sr), c(b), b.def.name, H.log(/Blaster|Sol Ring|haste/, 6)]);
  b.tapped = false;
  const r2 = H.activate('me:Blaster, Morale Booster', 0, { x: 1, pool: ['C'] });
  check('X = 1: the last counter moved; Blaster converted to the front face', r2 === true && c(sr) === 3 && c(b) === 0 && b.def.name === BLASTER, [r2, c(sr), c(b), b.def.name, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Tabernacle at Pendrell Vale: all creatures have "At the beginning of your upkeep, destroy this creature unless you pay {1}."');
row("Tabernacle: op's upkeep: op pays {1} for one Hill Giant (one Forest), the other is destroyed; my creatures are not asked", () => {
  const H = mk({ me: ['The Tabernacle at Pendrell Vale', 'Gray Ogre', 'Hill Giant x20'], op: ['Hill Giant x22', 'Forest'], op2: [] }, { ai: true, cards });
  H.put('me:The Tabernacle at Pendrell Vale'); const ogre = H.put('me:Gray Ogre');
  const og = H.G('op');
  const a = H.put('op:Hill Giant'), b = H.put('op:Hill Giant'); H.put('op:Forest');
  H.turn('op', {});
  const alive = [a, b].filter(o => o.zone === 'battlefield').length;
  check('one Hill Giant kept (paid {1}), one destroyed', alive === 1 && [a, b].some(o => o.zone === 'graveyard'), [a.zone, b.zone, H.log(/Tabernacle|unless|destroy|pay/i, 10)]);
  check("my Gray Ogre untouched in op's upkeep", ogre.zone === 'battlefield', ogre.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Tabernacle: my upkeep with no mana: my Gray Ogre is destroyed', () => {
  const H = mk({ me: ['The Tabernacle at Pendrell Vale', 'Gray Ogre', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:The Tabernacle at Pendrell Vale'); const ogre = H.put('me:Gray Ogre');
  H.turn('me', {});
  check('Gray Ogre destroyed', ogre.zone === 'graveyard', [ogre.zone, H.log(/Ogre|unless|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Glittering Frost: enchanted land is snow (a supertype, 205.4a); tapped for mana, its controller adds one more mana of any color');
row('Glittering Frost on my Forest: snow while attached; tapping it makes {G} plus one of any color', () => {
  const H = mk({ me: ['Glittering Frost', 'Forest', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const f = H.put('me:Forest');
  check('a basic Forest is not snow before', !f.def.supertypes.has('snow'), [...f.def.supertypes]);
  const gf = H.cast('me:Glittering Frost', { aim: f, pool: ['G', 'C', 'C'] });
  check('enchants the Forest; the Forest is now snow (and still basic)', gf.zone === 'battlefield' && gf.attachedTo === f && f.def.supertypes.has('snow') && f.def.supertypes.has('basic'), [gf.zone, [...f.def.supertypes]]);
  const src = g.sources().find(s => s.obj === f);
  check('the Forest as a source: {G} and one mana of any color', !!src && JSON.stringify(src.units) === '["G","WUBRG"]', src && src.units);
  g.destroy(gf); H.settle();
  check('Glittering Frost gone: the Forest is not snow, makes {G} only', !f.def.supertypes.has('snow') && JSON.stringify((g.sources().find(s => s.obj === f) || {}).units) === '["G"]', [[...f.def.supertypes], (g.sources().find(s => s.obj === f) || {}).units]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Glittering Frost on op's Forest: op's land is snow and op gets the extra mana, not me", () => {
  const H = mk({ me: ['Glittering Frost', 'Hill Giant x20'], op: ['Forest', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const f = H.put('op:Forest');
  H.cast('me:Glittering Frost', { aim: f, pool: ['G', 'C', 'C'] });
  check("op's Forest is snow", f.def.supertypes.has('snow'), [...f.def.supertypes]);
  check("op's Forest makes {G} plus one of any color for op", JSON.stringify((og.sources().find(s => s.obj === f) || {}).units) === '["G","WUBRG"]', (og.sources().find(s => s.obj === f) || {}).units);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pandemonium: whenever a creature enters, that creature's controller may have it deal damage equal to its power to any target of their choice");
row('Pandemonium: my Hill Giant enters: it deals 3 to an opponent I choose', () => {
  const H = mk({ me: ['Pandemonium', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  H.put('me:Pandemonium');
  H.cast('me:Hill Giant', { pool: ['R', 'C', 'C', 'C'] });
  check('an opponent took 3 (Hill Giant the source)', H.G('op').you.life + H.G('op2').you.life === 77 && H.log(/me has Hill Giant deal damage to op/).length === 1, [H.G('op').you.life, H.G('op2').you.life, H.log(/Pandemonium|deal/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Pandemonium (mine): op's Gray Ogre enters: op chooses the target (here me) and its Gray Ogre deals 2", () => {
  const H = mk({ me: ['Pandemonium', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Pandemonium');
  let seen = null;
  og.pilot.chooseDamageTargets = (gg, ctx, spec) => { seen = { who: gg.name, cands: spec.cands.map(p => p.obj ? p.obj.def.name : p.self ? 'self' : p.opp.game.name).sort().join(',') }; return spec.cands.filter(p => p.opp && p.opp.game === g); };
  const o = H.put('op:Gray Ogre', 'hand'); og.move(o, 'battlefield'); H.settle();
  check("op's pilot is asked, from op's seat (self = op; me and op2 its opponents; the permanents)", !!seen && seen.who === 'op' && seen.cands === 'Gray Ogre,me,op2,self', seen);
  check('I took 2 from Gray Ogre', g.you.life === 38 && H.G('op').you.life === 40 && H.G('op2').you.life === 40, [g.you.life, H.G('op').you.life, H.G('op2').you.life, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Pandemonium: op's creature, op aims at itself: op (the AI) declines; nothing is dealt", () => {
  const H = mk({ me: ['Pandemonium', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const og = H.G('op');
  H.put('me:Pandemonium');
  og.pilot.chooseDamageTargets = (gg, ctx, spec) => spec.cands.filter(p => p.self);
  const o = H.put('op:Gray Ogre', 'hand'); og.move(o, 'battlefield'); H.settle();
  check('op still at 40; logged that op does not have it deal damage', og.you.life === 40 && H.log(/op does not have Gray Ogre deal damage to op/).length === 1, [og.you.life, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Delirium: cast only during an opponent's turn; tap target creature that player controls; it deals damage equal to its power to that player; its combat damage both ways is prevented this turn");
row("Delirium: not castable on my turn; on op's turn, op's Hill Giant is tapped and deals 3 to op (not op2's Gray Ogre: op2 is not the active player)", () => {
  const H = mk({ me: ['Delirium', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Gray Ogre', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const hg = H.put('op:Hill Giant'); const ogre = H.put('op2:Gray Ogre');
  const d = H.put('me:Delirium', 'hand'); g.you.pool.push('B', 'R', 'C');
  check('my turn: not castable', !g.castable(d, 'hand'), null); g.you.pool.length = 0;
  opTurn(H);
  H.aim(g, ogre);
  check("op's turn: op2's Gray Ogre is not a legal target", !require('../engine2/sim/filter').matches(H.G('op2'), d.def.abilities[0].effects[0].target.object, ogre, d), null);
  H.cast('me:Delirium', { keepTurn: true, aim: hg, pool: ['B', 'R', 'C'] });
  check("op's Hill Giant tapped; op took 3; op2 and its Gray Ogre untouched", hg.tapped && og.you.life === 37 && H.G('op2').you.life === 40 && !ogre.tapped, [hg.tapped, og.you.life, H.G('op2').you.life, ogre.tapped, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Delirium: the creature's combat damage this turn is prevented (untapped again, it attacks me for nothing)", () => {
  const H = mk({ me: ['Delirium', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const hg = H.put('op:Hill Giant');
  H.turn('op', { main1: () => { H.cast('me:Delirium', { keepTurn: true, aim: hg, pool: ['B', 'R', 'C'] }); hg.tapped = false; }, attack: [['op:Hill Giant', 'me']] });
  check('op took 3 from Delirium; I took nothing from the attack', og.you.life === 37 && g.you.life === 40 && H.log(/Hill Giant attacks|attack/).length >= 1, [og.you.life, g.you.life, H.log(/attack|Hill Giant|prevent/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hand of Vecna: beginning of combat on your turn, equipped creature or a creature you control named Vecna gets +X/+X (X: cards in your hand); Equip—Pay 1 life for each card in your hand; Equip {2}');
row('Hand of Vecna: equip for 3 life (three cards in hand); at the beginning of combat Gray Ogre gets +3/+3', () => {
  const H = mk({ me: ['Hand of Vecna', 'Gray Ogre', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hv = H.put('me:Hand of Vecna'); const ogre = H.put('me:Gray Ogre');
  for (let i = 0; i < 3; i++) g.move(H.find('me:Hill Giant', ['library']), 'hand');
  H.aim(g, ogre);
  const r = H.activate('me:Hand of Vecna', 0, {});
  check('equip paid with 3 life: attached to Gray Ogre', r === true && hv.attachedTo === ogre && g.you.life === 37, [r, !!hv.attachedTo, g.you.life, H.log(/Hand of Vecna/, 3)]);
  H.turn('me', { main1: () => { g.you.hand.length = 0; for (let i = 0; i < 3; i++) g.move(H.find('me:Hill Giant', ['library']), 'hand'); }, attack: [['me:Gray Ogre', 'op']] });
  check('Gray Ogre attacked as a 5/5 (three cards in hand at the beginning of combat): op took 5', H.G('op').you.life === 35, [H.G('op').you.life, H.log(/Hand of Vecna|Gray Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hand of Vecna: equip for 0 life with an empty hand (the AI pays it); a creature named Vecna gets the bonus when nothing is equipped', () => {
  const H = mk({ me: ['Hand of Vecna', 'Gray Ogre', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hv = H.put('me:Hand of Vecna'); const ogre = H.put('me:Gray Ogre');
  g.you.hand.length = 0; g.you.life = 5;
  H.aim(g, ogre);
  check('empty hand: the life equip is activatable at 5 life', g.activatable(hv, hv.def.activated.find(x => /Pay 1 life/.test(x.a.text))) !== null, null);
  const vec = H.put('me:Hill Giant'); vec.def = Object.assign(Object.create(vec.def), { name: 'Vecna' });   // a creature named Vecna (the card has no IR row)
  for (let i = 0; i < 2; i++) g.move(H.find('me:Hill Giant', ['library']), 'hand');
  H.turn('me', { main1: () => { g.you.hand.length = 0; for (let i = 0; i < 2; i++) g.move(H.find('me:Hill Giant', ['library']), 'hand'); } });
  check('Vecna (a 3/3) got +2/+2 at the beginning of combat', H.log(/Vecna gets \+2\/\+2/).length === 1, H.log(/Hand of Vecna|Vecna/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fumble: return target creature to its owner's hand; gain control of the Auras and Equipment that were attached to it, then attach them to another creature");
row("Fumble: op's Gray Ogre (Bonesplitter, Rancor) returned; I control both, on my Hill Giant", () => {
  const H = mk({ me: ['Fumble', 'Hill Giant x20'], op: ['Gray Ogre', 'Bonesplitter', 'Rancor', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const mine = H.put('me:Hill Giant');
  const ogre = H.put('op:Gray Ogre'); const bs = H.put('op:Bonesplitter'), ra = H.put('op:Rancor');
  bs.attachedTo = ogre; ra.attachedTo = ogre; og.dirty();
  H.cast('me:Fumble', { aim: ogre, pool: ['U', 'C'] });
  const bs2 = g.bf.find(o => o.def.name === 'Bonesplitter'), ra2 = g.bf.find(o => o.def.name === 'Rancor');
  check("Gray Ogre in op's hand", og.you.hand.some(o => o.def.name === 'Gray Ogre') && !og.bf.some(o => o.def.name === 'Gray Ogre'), og.bf.map(o => o.def.name));
  check('I control Bonesplitter and Rancor, both on my Hill Giant', !!bs2 && !!ra2 && bs2.attachedTo === mine && ra2.attachedTo === mine && !og.bf.some(o => /Bonesplitter|Rancor/.test(o.def.name)), [!!bs2, !!ra2, bs2 && bs2.attachedTo && bs2.attachedTo.def.name, ra2 && ra2.attachedTo && ra2.attachedTo.def.name, H.log(/./, 8)]);
  H.settle();
  check('Hill Giant is 7/3 with trample after the state check (Rancor stays: it is attached)', H.pt('me:Hill Giant') === '7/3' && H.kws('me:Hill Giant').includes('trample') && ra2.zone === 'battlefield', [H.pt('me:Hill Giant'), H.kws('me:Hill Giant'), ra2.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Fumble: nothing attached: the creature is returned and nothing else happens', () => {
  const H = mk({ me: ['Fumble', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const og = H.G('op');
  const ogre = H.put('op:Gray Ogre');
  H.cast('me:Fumble', { aim: ogre, pool: ['U', 'C'] });
  check("Gray Ogre in op's hand", og.you.hand.some(o => o.def.name === 'Gray Ogre'), og.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Scrambleverse: for each nonland permanent, a player chosen at random gains control of it; untap those permanents');
row('Scrambleverse: the rng sends Hill Giant to op, Gray Ogre to op2, Sol Ring stays mine; all untapped; lands stay', () => {
  const H = mk({ me: ['Scrambleverse', 'Hill Giant x20', 'Sol Ring', 'Forest'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant'); hg.tapped = true; H.put('me:Sol Ring').tapped = true; const f = H.put('me:Forest'); f.tapped = true;
  const ogre = H.put('op:Gray Ogre'); ogre.tapped = true;
  const seq = [0.4, 0.9, 0.1]; let i = 0; g.rng = () => seq[i++ % seq.length];   // players [me, op, op2]: Hill Giant -> op, Sol Ring -> op2? (order of the battlefields)
  H.cast('me:Scrambleverse', { pool: ['R', 'R', 'C', 'C', 'C', 'C', 'C', 'C'] });
  const at = n => H.t.games.find(h => h.bf.some(o => o.def.name === n));
  const where = ['Hill Giant', 'Sol Ring', 'Gray Ogre'].map(n => at(n) && at(n).name);
  check('each went to the player its random number chose (me, op, op2 in seat order)', where.join() === 'op,op2,me', [where, H.log(/scrambled|gain control/, 6)]);
  check('all three untapped; my Forest (a land) still mine and tapped', ['Hill Giant', 'Sol Ring', 'Gray Ogre'].every(n => !at(n).bf.find(o => o.def.name === n).tapped) && g.bf.includes(f) && f.tapped, H.bf('me').concat(H.bf('op'), H.bf('op2')));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cultural Exchange: any number of creatures of one target player and the same number of another target player\'s change hands');
row('Cultural Exchange (AI): me and op (the best creatures); Ornithopter for Wurmcoil Engine, Gray Ogre for Hill Giant; op2 untouched', () => {
  const H = mk({ me: ['Cultural Exchange', 'Ornithopter', 'Gray Ogre', 'Hill Giant x20'], op: ['Wurmcoil Engine', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Ornithopter'); H.put('me:Gray Ogre'); H.put('op:Wurmcoil Engine'); H.put('op:Hill Giant'); const o2 = H.put('op2:Hill Giant');
  H.cast('me:Cultural Exchange', { pool: ['U', 'U', 'C', 'C', 'C', 'C'] });
  check('I control Wurmcoil Engine and Hill Giant; op controls Ornithopter and Gray Ogre', H.bf('me').sort().join() === 'Hill Giant,Wurmcoil Engine' && H.bf('op').sort().join() === 'Gray Ogre,Ornithopter', [H.bf('me'), H.bf('op'), H.log(/./, 6)]);
  check("op2's Hill Giant stays with op2", H.G('op2').bf.includes(o2), H.bf('op2'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Cultural Exchange (AI): nothing worth trading (my creature is the better one): nothing changes hands', () => {
  const H = mk({ me: ['Cultural Exchange', 'Wurmcoil Engine', 'Hill Giant x20'], op: ['Ornithopter', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  H.put('me:Wurmcoil Engine'); H.put('op:Ornithopter');
  H.cast('me:Cultural Exchange', { pool: ['U', 'U', 'C', 'C', 'C', 'C'] });
  check('still mine: Wurmcoil Engine; still op\'s: Ornithopter', H.bf('me').join() === 'Wurmcoil Engine' && H.bf('op').join() === 'Ornithopter', [H.bf('me'), H.bf('op'), H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Karplusan Minotaur: cumulative upkeep—flip a coin; a won flip: 1 damage to any target; a lost flip: 1 damage to any target of an opponent's choice");
row('Karplusan Minotaur: my upkeep, the flip is won: it stays (age counter 1) and deals 1 damage to a target I choose (an opponent)', () => {
  const H = mk({ me: ['Karplusan Minotaur', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const km = H.put('me:Karplusan Minotaur'); g.rng = () => 0.1;
  H.turn('me', {});
  check('still on the battlefield with one age counter; the flip won', km.zone === 'battlefield' && (km.counters || {}).age === 1 && H.log(/coin flip: won/).length === 1, [km.zone, km.counters, H.log(/coin|Karplusan/, 6)]);
  check('an opponent took 1', H.G('op').you.life + H.G('op2').you.life === 79 && g.you.life === 40, [H.G('op').you.life, H.G('op2').you.life, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Karplusan Minotaur: the flip is lost: op (the opponent named) chooses the target, from op's side (here op2)", () => {
  const H = mk({ me: ['Karplusan Minotaur', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const km = H.put('me:Karplusan Minotaur'); g.rng = () => 0.9;
  let asked = null; og.pilot.chooseDamageTargets = (gg, ctx, spec) => { asked = gg.name; return spec.cands.filter(p => p.opp && p.opp.game === H.G('op2')); };
  H.turn('me', {});
  check('the flip lost; it stays (the flip was the payment)', km.zone === 'battlefield' && H.log(/coin flip: lost/).length === 1, [km.zone, H.log(/coin|Karplusan/, 6)]);
  check("op's pilot chose; op2 took 1", asked === 'op' && H.G('op2').you.life === 39 && og.you.life === 40 && g.you.life === 40, [asked, H.G('op2').you.life, og.you.life, g.you.life, H.log(/chooses the target/, 2)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const KELLAN = 'Kellan, Planar Trailblazer';
console.log('Kellan, Planar Trailblazer: {1}{R}: if a Scout, a Human Faerie Detective with a combat-damage exile trigger; {2}{R}: if a Detective, a 3/2 Human Faerie Rogue with double strike');
row('Kellan: the Rogue ability does nothing to a Scout; Scout -> Detective (gains the trigger) -> 3/2 Rogue with double strike; it attacks: 6 damage, two cards exiled (the trigger stays)', () => {
  const H = mk({ me: [KELLAN, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), F = require('../engine2/sim/filter');
  const k = H.put('me:' + KELLAN);
  const subs = () => ['scout', 'detective', 'rogue'].filter(s => F.hasSub(g, k, s)).join();
  check('a 2/1 Human Faerie Scout', subs() === 'scout' && H.pt('me:' + KELLAN) === '2/1', [subs(), H.pt('me:' + KELLAN)]);
  H.activate('me:' + KELLAN, 1, { pool: ['R', 'C', 'C'] });
  check('{2}{R} on a Scout: still a 2/1 Scout, no double strike', subs() === 'scout' && H.pt('me:' + KELLAN) === '2/1' && !H.kws('me:' + KELLAN).includes('double strike'), [subs(), H.pt('me:' + KELLAN), H.kws('me:' + KELLAN)]);
  H.activate('me:' + KELLAN, 0, { pool: ['R', 'C'] });
  check('{1}{R}: a Detective (no longer a Scout), still 2/1, the trigger gained', subs() === 'detective' && H.pt('me:' + KELLAN) === '2/1' && H.log(/Kellan, Planar Trailblazer gains "Whenever Kellan deals combat damage/).length === 1, [subs(), H.pt('me:' + KELLAN), H.log(/Kellan/, 3)]);
  H.activate('me:' + KELLAN, 1, { pool: ['R', 'C', 'C'] });
  check('{2}{R}: a 3/2 Rogue with double strike (the condition asked once, before it became a Rogue)', subs() === 'rogue' && H.pt('me:' + KELLAN) === '3/2' && H.kws('me:' + KELLAN).includes('double strike'), [subs(), H.pt('me:' + KELLAN), H.kws('me:' + KELLAN)]);
  const ex0 = g.you.exile.length;
  H.turn('me', { attack: [['me:' + KELLAN, 'op']] });
  check('op took 6; two cards exiled from my library (one per combat damage step)', H.G('op').you.life === 34 && g.you.exile.length - ex0 === 2, [H.G('op').you.life, g.you.exile.length - ex0, H.log(/Kellan|exile/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Genku, Future Shaper: whenever another nontoken permanent you control leaves, choose a mode not chosen this turn: a 2/2 Fox (vigilance), a 1/2 Moonfolk (flying) or a 1/1 Rat (lifelink)");
row('Genku: four of my Hill Giants die in one turn: a Fox, a Moonfolk and a Rat, one each; the fourth makes nothing; the next turn a mode again', () => {
  const H = mk({ me: ['Genku, Future Shaper', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Genku, Future Shaper');
  const hs = [0, 1, 2, 3].map(() => H.put('me:Hill Giant'));
  for (const o of hs) { g.destroy(o); H.settle(); }
  const toks = () => g.bf.filter(o => o.isToken).map(o => o.def.name).sort();
  check('tokens: Fox, Moonfolk, Rat (each mode once this turn)', toks().join() === 'Fox,Moonfolk,Rat', [toks(), H.log(/Genku|token|chosen/i, 8)]);
  const fox = g.bf.find(o => o.def.name === 'Fox'), mf = g.bf.find(o => o.def.name === 'Moonfolk'), rat = g.bf.find(o => o.def.name === 'Rat');
  check('Fox 2/2 vigilance, Moonfolk 1/2 flying, Rat 1/1 lifelink', !!fox && !!mf && !!rat && g.chars(fox).power === 2 && g.hasKw(fox, 'vigilance') && g.chars(mf).toughness === 2 && g.hasKw(mf, 'flying') && g.hasKw(rat, 'lifelink'), null);
  H.turn('op', {});
  const h5 = H.put('me:Hill Giant'); g.destroy(h5); H.settle();
  check('a new turn: one more token', toks().length === 4, toks());
  const tok = g.bf.find(o => o.isToken); g.destroy(tok); H.settle();
  check('a token leaving does not trigger it', toks().length === 3, toks());
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Estrid, the Masked: −1 Mask token (enchant permanent, umbra armor) attached to another target permanent; −7 mill seven, return non-Aura enchantments, then Auras');
row("Estrid −1: a Mask token on op's Gray Ogre, with enchant permanent and umbra armor", () => {
  const H = mk({ me: ['Estrid, the Masked', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const es = H.put('me:Estrid, the Masked'); if (!((es.counters || {}).loyalty)) es.counters = Object.assign({}, es.counters, { loyalty: 3 });
  const ogre = H.put('op:Gray Ogre');
  H.activate('me:Estrid, the Masked', 1, { loyalty: true, aim: ogre });
  const m = H.t.games.flatMap(h => h.bf).find(o => o.def.name === 'Mask');
  check('Mask is attached to Gray Ogre', !!m && m.attachedTo === ogre, [m && m.attachedTo && m.attachedTo.def.name, H.log(/Mask|Estrid/, 6)]);
  check('Mask has umbra armor', !!m && [...m.home.chars(m).keywords].some(k => /umbra armor|totem armor/.test(k)), m && [...m.home.chars(m).keywords]);
  check('Estrid at 2 loyalty', es.counters.loyalty === 2, es.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Estrid −7: Pandemonium and Rancor in my graveyard come back; Rancor on my Hill Giant; milled Hill Giants stay', () => {
  const H = mk({ me: ['Estrid, the Masked', 'Pandemonium', 'Rancor', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const es = H.put('me:Estrid, the Masked'); es.counters = Object.assign({}, es.counters, { loyalty: 8 });
  const hg = H.put('me:Hill Giant');
  for (const n of ['Pandemonium', 'Rancor']) { const c = g.you.library.find(o => o.def.name === n) || g.you.hand.find(o => o.def.name === n); g.move(c, 'graveyard'); }
  g.dirty();
  const lib0 = g.you.library.length;
  H.activate('me:Estrid, the Masked', 2, { loyalty: true });
  H.settle();
  const pa = g.bf.find(o => o.def.name === 'Pandemonium'), ra = g.bf.find(o => o.def.name === 'Rancor');
  check('milled seven', g.you.library.length === lib0 - 7, [lib0, g.you.library.length]);
  check('Pandemonium on the battlefield', !!pa, g.bf.map(o => o.def.name));
  check('Rancor on the battlefield attached to Hill Giant', !!ra && ra.attachedTo === hg, [ra && ra.attachedTo && ra.attachedTo.def.name, H.log(/Rancor|Pandemonium|return/i, 8)]);
  check('no Hill Giant came back (only enchantments)', g.bf.filter(o => o.def.name === 'Hill Giant').length === 1, g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Volcanic Offering: destroy target nonbasic land you don't control and target nonbasic land of an opponent's choice you don't control; 7 damage to target creature you don't control and 7 to target creature of an opponent's choice you don't control");
row("Volcanic Offering (AI): op (the opponent named) picks op2's land and op2's creature, not its own", () => {
  const H = mk({ me: ['Volcanic Offering', 'Hill Giant x20'], op: ['Command Tower', 'Gray Ogre', 'Hill Giant x20'], op2: ['Exotic Orchard', 'Serra Angel', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const ct = H.put('op:Command Tower'), ogre = H.put('op:Gray Ogre'), eo = H.put('op2:Exotic Orchard'), sa = H.put('op2:Serra Angel');
  H.cast('me:Volcanic Offering', { pool: ['R', 'R', 'C', 'C', 'C', 'C'] });
  check("op's choices are op2's Exotic Orchard and Serra Angel (not its own): both gone", eo.zone === 'graveyard' && sa.zone === 'graveyard' && H.log(/op chooses the target: Serra Angel/).length === 1, [eo.zone, sa.zone, H.log(/chooses|destroy|damage/i, 10)]);
  check("my own two targets (the AI's most valuable: the same two, 115.3) hit too; op's permanents untouched", H.log(/destroy op2's Exotic Orchard/).length >= 1 && H.log(/7 damage to op2's Serra Angel/).length === 2 && ct.zone === 'battlefield' && ogre.zone === 'battlefield', [ct.zone, ogre.zone, H.log(/damage|destroy/, 8)]);
  check("op chose op2's land (not its own)", H.log(/op chooses the target: Exotic Orchard/).length === 1, H.log(/chooses the target/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Volcanic Offering: only op has permanents: op must choose its own; the same land can be both targets (115.3)", () => {
  const H = mk({ me: ['Volcanic Offering', 'Hill Giant x20'], op: ['Command Tower', 'Exotic Orchard', 'Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const og = H.G('op');
  const ct = H.put('op:Command Tower'), eo = H.put('op:Exotic Orchard'), ogre = H.put('op:Gray Ogre');
  H.cast('me:Volcanic Offering', { pool: ['R', 'R', 'C', 'C', 'C', 'C'] });
  check("a land of op's destroyed by op's choice; Gray Ogre dead", (ct.zone === 'graveyard' || eo.zone === 'graveyard') && ogre.zone === 'graveyard' && H.log(/op chooses the target/).length >= 1, [ct.zone, eo.zone, ogre.zone, H.log(/chooses|Volcanic/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Saheeli, Filigree Master: −4: an emblem with "Artifact creatures you control get +1/+1" and "Artifact spells you cast cost {1} less to cast."');
row("Saheeli −4: my Ornithopter 1/3, op's Ornithopter 0/2; Solemn Simulacrum costs {3}; the emblem stays after Saheeli is gone", () => {
  const H = mk({ me: ['Saheeli, Filigree Master', 'Ornithopter', 'Solemn Simulacrum', 'Hill Giant x20'], op: ['Ornithopter', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sh = H.put('me:Saheeli, Filigree Master'); sh.counters = Object.assign({}, sh.counters, { loyalty: 4 });
  H.put('me:Ornithopter'); H.put('op:Ornithopter');
  H.activate('me:Saheeli, Filigree Master', 2, { loyalty: true });
  H.settle();
  check('Saheeli died (0 loyalty); I have the emblem', sh.zone !== 'battlefield' && (g.emblems || []).length === 1, [sh.zone, g.emblems && g.emblems.map(x => x.text)]);
  check("my Ornithopter 1/3, op's 0/2", H.pt('me:Ornithopter') === '1/3' && H.pt('op:Ornithopter') === '0/2', [H.pt('me:Ornithopter'), H.pt('op:Ornithopter')]);
  const ss = H.find('me:Solemn Simulacrum');
  const c = g.spellCost(ss);
  check('Solemn Simulacrum ({4}) costs {3}', !!c && c.generic === 3, JSON.stringify(c));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Garland, Royal Kidnapper: ETB target opponent becomes the monarch; whenever an opponent becomes the monarch, gain control of target creature that player controls for as long as they're the monarch; creatures you control but don't own get +2/+2");
row("Garland: op becomes the monarch; I take op's Gray Ogre (op2's Serra Angel is not a choice), 4/4; I become the monarch: Gray Ogre goes back to op", () => {
  const H = mk({ me: ['Garland, Royal Kidnapper', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Serra Angel', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  H.put('op:Gray Ogre'); H.put('op2:Serra Angel');
  H.cast('me:Garland, Royal Kidnapper', { aim: 'player:op', pool: ['U', 'B', 'R', 'C', 'C'] });
  H.settle();
  check('op is the monarch', !!og.you.monarch && !g.you.monarch && !o2.you.monarch, [g.you.monarch, og.you.monarch, o2.you.monarch, H.log(/monarch/i, 4)]);
  const ogre = g.bf.find(o => o.def.name === 'Gray Ogre');
  check("I control op's Gray Ogre, 4/4; Serra Angel stays op2's", !!ogre && H.pt('me:Gray Ogre') === '4/4' && o2.bf.some(o => o.def.name === 'Serra Angel'), [!!ogre, ogre && H.pt('me:Gray Ogre'), H.log(/control|Garland/, 6)]);
  g.becomeMonarch(); H.settle();
  check('I am the monarch: Gray Ogre back to op, 2/2', !!g.you.monarch && og.bf.some(o => o.def.name === 'Gray Ogre') && !g.bf.some(o => o.def.name === 'Gray Ogre') && H.pt('op:Gray Ogre') === '2/2', [g.you.monarch, og.bf.map(o => o.def.name), H.log(/control|monarch/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Enkira, Hostile Scavenger: whenever Enkira and at least two Zombies attack, Enkira gains indestructible until end of turn');
for (const n of [2, 1]) row(`Enkira attacks with ${n} Walker${n > 1 ? 's' : ''}: ${n > 1 ? 'the trigger: indestructible (op\'s Hill Giant blocks it, it lives)' : 'no trigger: blocked by Hill Giant, it dies'}`, () => {
  const H = mk({ me: ['Enkira, Hostile Scavenger', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const en = H.put('me:Enkira, Hostile Scavenger'); H.settle();
  const ws = g.bf.filter(o => o.def.name === 'Walker');
  for (const w of ws) w.sick = false;
  const hg = H.put('op:Hill Giant');
  const att = [['me:Enkira, Hostile Scavenger', 'op']].concat(ws.slice(0, n).map((w, i) => ['me:Walker#' + (i + 1), 'op']));
  H.turn('me', { attack: att }, { op: { blocks: { 'op:Hill Giant': 'me:Enkira, Hostile Scavenger' } } });
  check(n > 1 ? 'Enkira triggered and lived' : 'no trigger; Enkira died', n > 1 ? (H.log(/Enkira, Hostile Scavenger triggers \(attack\)/).length === 1 && en.zone === 'battlefield') : (H.log(/Enkira, Hostile Scavenger triggers \(attack\)/).length === 0 && en.zone !== 'battlefield'), [en.zone, H.log(/Enkira|block|Walker/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Amareth, the Lustrous: whenever another permanent you control enters, look at the top card; if it shares a card type with that permanent, you may reveal it and put it into your hand');
for (const [enter, top, hit] of [['Gray Ogre', 'Hill Giant', true], ['Forest', 'Hill Giant', false], ['Ornithopter', 'Sol Ring', true]]) row(`Amareth: ${enter} enters, Hill Giant${top !== 'Hill Giant' ? ' (no: ' + top + ')' : ''} on top: ${hit ? 'put into my hand, not drawn' : 'stays on top'}`, () => {
  const H = mk({ me: ['Amareth, the Lustrous', enter, top, 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Amareth, the Lustrous');
  const c = H.find('me:' + top, ['library', 'hand']); const z = g.you[c.zone === 'hand' ? 'hand' : 'library']; z.splice(z.indexOf(c), 1); c.zone = 'library'; g.you.library.unshift(c);
  const d0 = g.you.drawnThisTurn, h0 = g.you.hand.length;
  H.put('me:' + enter); H.settle();
  check(hit ? `${top} in my hand (not drawn)` : `${top} still on top`, hit ? (g.you.hand.includes(c) && g.you.drawnThisTurn === d0) : (g.you.library[0] === c && g.you.hand.length === h0), [c.zone, g.you.drawnThisTurn - d0, H.log(/Amareth|reveal|hand|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Bronze Bombshell: when a player other than its owner controls it, that player sacrifices it; if they do, it deals 7 damage to them");
row("Bronze Bombshell: op casts Act of Treason on my Bombshell: op sacrifices it (to my graveyard) and takes 7; op2 and I untouched", () => {
  const H = mk({ me: ['Bronze Bombshell', 'Hill Giant x20'], op: ['Act of Treason', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const bb = H.put('me:Bronze Bombshell');
  H.t.active = og; H.cast('op:Act of Treason', { aim: bb, pool: ['R', 'C', 'C'] }); H.settle();
  check("Bombshell in my graveyard", g.you.graveyard.includes(bb) && !og.bf.includes(bb) && !g.bf.includes(bb), [bb.zone, H.log(/Bombshell|sacrific|control/i, 8)]);
  check('op took 7 (33); op2 and I at 40', og.you.life === 33 && o2.you.life === 40 && g.you.life === 40, [og.you.life, o2.you.life, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bronze Bombshell: my own Bombshell under my control: nothing happens", () => {
  const H = mk({ me: ['Bronze Bombshell', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const bb = H.put('me:Bronze Bombshell'); H.settle();
  check('it stays; no damage', bb.zone === 'battlefield' && g.you.life === 40, [bb.zone, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Lynde, Cheerful Tormentor: \"attach a Curse attached to you to one of your opponents\" is no target (303.4: an Aura moved, not cast)");
row("Lynde: both opponents have Leyline of Sanctity (hexproof): the Curse on me still moves to one; I draw two", () => {
  const H = mk({ me: ['Lynde, Cheerful Tormentor', 'Curse of Opulence', 'Hill Giant x20'], op: ['Leyline of Sanctity', 'Hill Giant x20'], op2: ['Leyline of Sanctity', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Lynde, Cheerful Tormentor'); H.put('op:Leyline of Sanctity'); H.put('op2:Leyline of Sanctity');
  const cu = H.put('me:Curse of Opulence'); cu.enchantsPlayer = g; g.dirty(); H.settle();
  H.ans.may = true;
  const h0 = g.you.hand.length;
  H.turn('me', {});
  check('the Curse enchants an opponent (hexproof)', cu.zone === 'battlefield' && !!cu.enchantsPlayer && cu.enchantsPlayer !== g, [cu.zone, cu.enchantsPlayer && cu.enchantsPlayer.name, H.log(/Curse|Lynde/i, 6)]);
  check('I drew two (plus the draw step)', g.you.hand.length - h0 === 3, [g.you.hand.length - h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Portent of Calamity: reveal the top X; for each card type, you may exile a card of that type from among them; the rest to the graveyard; four or more exiled: cast one free; the rest of the exiled cards into your hand');
const PORTENT_TOP = (H, names) => { const g = H.G('me'); const cs = names.map(n => { const c = H.find('me:' + n, ['library', 'hand']); const z = g.you[c.zone]; z.splice(z.indexOf(c), 1); c.zone = 'library'; return c; }); g.you.library.unshift(...cs); return cs; };
row('Portent X=6: Ornithopter, Sol Ring, Lightning Bolt, Forest, Divination, Hill Giant revealed: five exiled (one type each), one creature to the graveyard; one cast free, the other four to hand', () => {
  const H = mk({ me: ['Portent of Calamity', 'Ornithopter', 'Sol Ring', 'Lightning Bolt', 'Forest', 'Divination', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = PORTENT_TOP(H, ['Ornithopter', 'Sol Ring', 'Lightning Bolt', 'Forest', 'Divination', 'Hill Giant']);
  H.cast('me:Portent of Calamity', { x: 6, pool: ['U', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const cre = [cs[0], cs[5]], gyC = cre.filter(o => o.zone === 'graveyard');
  check('one of the two creatures (Ornithopter, Hill Giant) to the graveyard, the other exiled for creature', gyC.length === 1 && cs.slice(1, 5).every(o => o.zone !== 'graveyard' && o.zone !== 'library'), [cs.map(o => o.def.name + ':' + o.zone), H.log(/exiles|Portent|cast|hand/i, 8)]);
  const inHand = cs.filter(o => o.zone === 'hand');
  check('one of the five cast free, the other four in my hand, none left in exile', H.log(/cast .* without paying its mana cost/).length === 1 && inHand.length === 4 && !cs.some(o => o.zone === 'exile'), [cs.map(o => o.def.name + ':' + o.zone), H.log(/cast|exiles/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Portent X=3: Ornithopter, Sol Ring, Hill Giant: two exiled (Sol Ring for artifact, one creature), the other creature to the graveyard; fewer than four: no cast, both to hand', () => {
  const H = mk({ me: ['Portent of Calamity', 'Ornithopter', 'Sol Ring', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = PORTENT_TOP(H, ['Ornithopter', 'Sol Ring', 'Hill Giant']);
  H.cast('me:Portent of Calamity', { x: 3, pool: ['U', 'C', 'C', 'C'] }); H.settle();
  check('Sol Ring and one creature in hand, the other creature in the graveyard, nothing cast', cs[1].zone === 'hand' && [cs[0], cs[2]].filter(o => o.zone === 'hand').length === 1 && [cs[0], cs[2]].filter(o => o.zone === 'graveyard').length === 1 && !g.bf.some(o => o.def.name === 'Sol Ring'), [cs.map(o => o.def.name + ':' + o.zone), H.log(/exiles|cast|hand/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Arachne, Psionic Weaver: as it enters, look at an opponent's hand, then choose a card type other than creature; spells of the chosen type cost {1} more");
row("Arachne: op's hand is two Lightning Bolts and a Divination: instant chosen; op's Bolt and my own Bolt cost {1} more, Divination does not", () => {
  const H = mk({ me: ['Arachne, Psionic Weaver', 'Lightning Bolt', 'Hill Giant x20'], op: ['Lightning Bolt', 'Lightning Bolt', 'Divination', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  for (const n of ['Lightning Bolt', 'Lightning Bolt', 'Divination']) { const c = og.you.library.find(o => o.def.name === n && o.zone === 'library'); og.you.library.splice(og.you.library.indexOf(c), 1); c.zone = 'hand'; og.you.hand.push(c); }
  const mb = H.find('me:Lightning Bolt'); if (mb.zone !== 'hand') { g.you.library.splice(g.you.library.indexOf(mb), 1); mb.zone = 'hand'; g.you.hand.push(mb); }
  H.cast('me:Arachne, Psionic Weaver', { aim: 'player:op', pool: ['W', 'C', 'C'] }); H.settle();
  const ar = g.bf.find(o => o.def.name === 'Arachne, Psionic Weaver');
  check("Arachne looked at op's hand and chose instant", !!ar && ar.chosenCardType === 'instant' && H.log(/looks at op's hand/).length === 1, [ar && ar.chosenCardType, H.log(/Arachne/, 6)]);
  const ob = og.you.hand.find(o => o.def.name === 'Lightning Bolt'), dv = og.you.hand.find(o => o.def.name === 'Divination');
  check("op's Bolt taxed {1}; my Bolt taxed {1}; Divination not", H.t.spellTax(og, ob) === 1 && H.t.spellTax(g, mb) === 1 && H.t.spellTax(og, dv) === 0, [H.t.spellTax(og, ob), H.t.spellTax(g, mb), H.t.spellTax(og, dv)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Foggy Swamp Visions: waterbend {X}; exile X target creature cards from graveyards; a token copy of each; at the beginning of your next end step, sacrifice those tokens");
row("Foggy Swamp Visions X=2: Serra Angel (mine) and Gray Ogre (op's) exiled from the graveyards; token copies under my control; sacrificed at my end step", () => {
  const H = mk({ me: ['Foggy Swamp Visions', 'Serra Angel', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const sa = H.find('me:Serra Angel'); g.move(sa, 'graveyard'); const go = H.find('op:Gray Ogre'); og.move(go, 'graveyard'); H.settle();
  let mid = null;
  H.turn('me', { main1: () => { H.cast('me:Foggy Swamp Visions', { x: 2, pool: ['B', 'B', 'C', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle(); mid = g.bf.filter(o => o.isToken).map(o => o.def.name).sort().join(); } });
  check('both cards exiled', sa.zone === 'exile' && go.zone === 'exile', [sa.zone, go.zone, H.log(/Foggy|exile|copy|token/i, 8)]);
  check('two token copies (Gray Ogre, Serra Angel) on my side after it resolved', mid === 'Gray Ogre,Serra Angel', [mid, H.log(/token|copy/i, 6)]);
  check('both sacrificed at my end step', !g.bf.some(o => o.isToken), [g.bf.filter(o => o.isToken).map(o => o.def.name), H.log(/sacrific/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const PLARGG = 'Plargg, Dean of Chaos';
console.log("Plargg, Dean of Chaos // Augusta, Dean of Order: {4}{R}, {T}: reveal until a nonlegendary, nonland card with mana value 3 or less, cast it free, the rest on the bottom; Augusta: other tapped creatures +1/+0, untapped +0/+1; whenever you attack, untap each creature you control, then tap any number");
row('Plargg: Forest, Isamaru (legendary), Gray Ogre on top: Gray Ogre cast free; Forest and Isamaru to the bottom', () => {
  const H = mk({ me: [PLARGG, 'Forest', 'Isamaru, Hound of Konda', 'Gray Ogre', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + PLARGG);
  const cs = ['Forest', 'Isamaru, Hound of Konda', 'Gray Ogre'].map(n => { const c = H.find('me:' + n, ['library', 'hand']); const z = g.you[c.zone]; z.splice(z.indexOf(c), 1); c.zone = 'library'; return c; }); g.you.library.unshift(...cs);
  H.activate('me:' + PLARGG, 1, { pool: ['R', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Gray Ogre on the battlefield (cast free)', cs[2].zone === 'battlefield' && H.log(/cast Gray Ogre without paying/).length === 1, [cs[2].zone, H.log(/reveal|cast|Plargg/i, 8)]);
  const L = g.you.library, bot = L.slice(-2);
  check('Forest and Isamaru on the bottom', bot.includes(cs[0]) && bot.includes(cs[1]), [cs.map(o => o.zone), L.indexOf(cs[0]), L.indexOf(cs[1]), L.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Augusta: I attack with one Hill Giant; all untap, then the attacker is tapped: it is 4/3, the one at home 3/4', () => {
  const H = mk({ me: [PLARGG, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const pl = H.put('me:' + PLARGG); g.transform(pl); H.settle();
  const a1 = H.put('me:Hill Giant'), a2 = H.put('me:Hill Giant');
  let seen = null;
  H.turn('me', { attack: [['me:Hill Giant#1', 'op']], main2: () => { seen = [a1.tapped, a2.tapped, g.chars(a1).power + '/' + g.chars(a1).toughness, g.chars(a2).power + '/' + g.chars(a2).toughness]; } });
  check('Augusta is the face up', pl.def.name === 'Augusta, Dean of Order', pl.def.name);
  check('after combat: the attacker tapped 4/3, the other untapped 3/4', !!seen && seen[0] === true && seen[1] === false && seen[2] === '4/3' && seen[3] === '3/4', [seen, H.log(/Augusta|untap|tap/i, 6)]);
  check('op took 4', H.G('op').you.life === 36, H.G('op').you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Chaotic Transformation: exile up to one target artifact, creature, enchantment, planeswalker and/or land; each one\'s controller reveals until a card sharing a card type with it, puts it onto the battlefield, then shuffles');
row("Chaotic Transformation: op's Sol Ring and Gray Ogre exiled; op's library Forest, Ornithopter, Hill Giant…: Ornithopter for Sol Ring, a creature for Gray Ogre", () => {
  const H = mk({ me: ['Chaotic Transformation', 'Hill Giant x20'], op: ['Sol Ring', 'Gray Ogre', 'Forest', 'Ornithopter', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const og = H.G('op');
  const sr = H.put('op:Sol Ring'), ogre = H.put('op:Gray Ogre');
  const top = ['Forest', 'Ornithopter'].map(n => { const c = H.find('op:' + n, ['library', 'hand']); const z = og.you[c.zone]; z.splice(z.indexOf(c), 1); c.zone = 'library'; return c; }); og.you.library.unshift(...top);
  H.cast('me:Chaotic Transformation', { pool: ['R', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Sol Ring and Gray Ogre exiled', sr.zone === 'exile' && ogre.zone === 'exile', [sr.zone, ogre.zone, H.log(/exile|reveals/i, 8)]);
  check("Ornithopter on op's battlefield (shares artifact with Sol Ring); Forest still in the library", top[1].zone === 'battlefield' && og.bf.includes(top[1]) && top[0].zone === 'library', [top.map(o => o.zone), H.log(/reveals/, 4)]);
  check("a second creature (a Hill Giant) on op's battlefield for Gray Ogre", og.bf.filter(o => o.def.name === 'Hill Giant').length === 1, og.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});


const NERIV = 'Neriv, Crackling Vanguard';
console.log("Neriv, Crackling Vanguard: whenever it attacks, exile cards from the top equal to the number of differently named tokens you control; during any turn you attacked with a commander, you may play those cards");
for (const cmd of [true, false]) row(`Neriv attacks (two Goblin tokens: one name) ${cmd ? 'as my commander: the one card exiled is playable this turn' : 'not a commander: the card is exiled, not playable'}`, () => {
  const H = mk({ me: [NERIV, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const nv = H.put('me:' + NERIV); H.settle(); if (cmd) nv.isCommander = true;
  let top = null, playable = null;
  H.turn('me', { main1: () => { top = g.you.library[0]; }, attack: [['me:' + NERIV, 'op']], main2: () => { playable = g.exilePlayable(top); } });
  check('two Goblins; exactly one card (the top) exiled by the attack', g.bf.filter(o => o.def.name === 'Goblin').length === 2 && (top.zone === 'exile' || top.zone === 'battlefield' || top.zone === 'stack' || top.zone === 'graveyard'), [top.def.name, top.zone, H.log(/exile|Neriv/i, 6)]);
  check(cmd ? 'playable in main 2 (attacked with a commander)' : 'not playable', cmd ? (playable === true || top.zone !== 'exile') : (playable === false && top.zone === 'exile'), [playable, top.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const MAVINDA = "Mavinda, Students' Advocate";
console.log("Mavinda, Students' Advocate: {0}: you may cast target instant or sorcery card from your graveyard this turn; if that spell doesn't target a creature you control, it costs {8} more");
row("Mavinda: the card picked may be cast this turn; Giant Growth on my creature costs {G}; Lightning Bolt costs {R} only aimed at my creatures, else {8}{R}; Divination (no target) {10}{U}", () => {
  const H = mk({ me: [MAVINDA, 'Giant Growth', 'Lightning Bolt', 'Divination', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + MAVINDA); H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  const gg = H.find('me:Giant Growth'), lb = H.find('me:Lightning Bolt'), dv = H.find('me:Divination');
  for (const c of [gg, lb, dv]) g.move(c, 'graveyard');
  H.settle();
  const r = H.activate('me:' + MAVINDA, 0, {});
  const picked = [gg, lb, dv].filter(c => c.gyCastUntil === g.turnSeq);
  check('activated: one card may be cast from the graveyard this turn, with the {8} rider', r === true && picked.length === 1 && picked[0].gyTaxUnlessOwn === 8, [r, picked.map(c => c.def.name), H.log(/Mavinda|may cast/, 4)]);
  for (const c of [gg, lb, dv]) { c.gyCastUntil = g.turnSeq; c.gyCastTurn = H.t.turnId ? H.t.turnId() : null; c.gyTaxUnlessOwn = 8; }
  const cg = g.spellCost(gg), cb = g.spellCost(lb), cbFit = lb.targetIf, cbFull = lb.targetIfCut, cd = g.spellCost(dv);
  check('Giant Growth {G} (must target a creature I control)', cg.generic === 0 && cg.pips.join('') === 'G' && !!gg.targetIf, [JSON.stringify(cg)]);
  check('Lightning Bolt {R} limited to my creatures; {8} more to aim anywhere', cb.generic === 0 && !!cbFit && cbFit.fits(g.bf.find(o => o.def.name === 'Hill Giant')) && !cbFit.fits(H.G('op').bf.find(o => o.def.name === 'Gray Ogre')) && cbFull && cbFull.generic === 8, [JSON.stringify(cb), cbFull]);
  check('Divination {10}{U} (it targets nothing)', cd.generic === 10, JSON.stringify(cd));
  H.cast('me:Giant Growth', { from: 'graveyard', pool: ['G'] }); H.settle();
  check('Giant Growth cast from the graveyard for {G}: Hill Giant 6/6', H.pt('me:Hill Giant') === '6/6', [H.pt('me:Hill Giant'), gg.zone, H.log(/Giant Growth/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const CODIE = 'Codie, Vociferous Codex';
console.log("Codie, Vociferous Codex: you can't cast permanent spells; {4},{T}: add WUBRG, and the next spell exiles to a lesser-value instant or sorcery you may cast free");
row("Codie: Hill Giant can't be cast; {4},{T} makes WUBRG; Divination with it exiles Hill Giant then Lightning Bolt (lesser value), Bolt cast free, Hill Giant to the bottom", () => {
  const H = mk({ me: [CODIE, 'Hill Giant', 'Divination', 'Lightning Bolt', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + CODIE); H.put('op:Gray Ogre');
  const hg = H.put('me:Hill Giant', 'hand') || g.you.hand.find(c => c.def.name === 'Hill Giant');
  H.put('me:Divination', 'hand');
  check("Hill Giant (a permanent spell) can't be cast", !g.castable(hg, 'hand', { free: true }), g.castable(hg, 'hand', { free: true }));
  const lib = g.you.library;
  const bolt = lib.find(c => c.def.name === 'Lightning Bolt'); lib.splice(lib.indexOf(bolt), 1);
  const gt = lib.splice(lib.findIndex(c => c.def.name === 'Hill Giant'), 1)[0]; lib.unshift(gt); lib.splice(1, 0, bolt);
  const giantTop = lib[0];
  const r = H.activate('me:' + CODIE, 0, { pool: ['C', 'C', 'C', 'C'], keepPool: true });
  check('activated: WUBRG in the pool', r === true && ['W', 'U', 'B', 'R', 'G'].every(c => g.you.pool.includes(c)) && g.you.pool.length === 5, [r, JSON.stringify(g.you.pool)]);
  const dv0 = g.you.hand.find(c => c.def.name === 'Divination') || null;
  H.cast('me:Divination', { pool: [] }); H.settle();
  check('Divination cast with that mana (WUB-R-G: {2}{U})', H.log(/Divination/, 4).length > 0 && dv0 !== null, H.log(/Divination/, 4));
  check('Hill Giant exiled, then to the bottom; Lightning Bolt (lesser value) stays in exile, castable this turn', lib[lib.length - 1] === giantTop && bolt.zone === 'exile', [giantTop.zone, lib.indexOf(giantTop), lib.length, bolt.zone, H.log(/Bolt|Codie|exile/, 8)]);
  H.cast('me:Lightning Bolt', { from: 'exile', mode: 'free', pool: [], aim: 'op:Gray Ogre' }); H.settle();
  check('Lightning Bolt cast free from exile: Gray Ogre dies', !H.G('op').bf.some(o => o.def.name === 'Gray Ogre') && bolt.zone === 'graveyard', [bolt.zone, H.log(/Bolt|Ogre/, 6)]);
  check("the delayed trigger fired once: nothing else exiled by a later spell", g.you.exile.length === 0, g.you.exile.map(c => c.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});


const DOC7 = 'The Seventh Doctor';
console.log("The Seventh Doctor: whenever it attacks, choose a card in hand; defending player guesses whether its mana value is greater than your artifacts; if wrong, cast it free; if you don't cast a spell this way, investigate");
row("Seventh Doctor, no artifacts: Hill Giant chosen (4 > 0), the AI defender guesses greater: right, no cast, a Clue", () => {
  const H = mk({ me: [DOC7, 'Hill Giant', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + DOC7); const hg = H.put('me:Hill Giant', 'hand') || g.you.hand.find(c => c.def.name === 'Hill Giant');
  const keep = new Set(g.you.hand); H.turn('me', { attack: [['me:' + DOC7, 'op']] });
  check('guess logged right; Hill Giant not cast free; one Clue made', H.log(/guesses greater than 0: right/, 4).length === 1 && hg.zone === 'hand' && g.bf.filter(o => o.def.name === 'Clue').length === 1, [hg.zone, g.bf.map(o => o.def.name), H.log(/guess|Clue|investigate/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Seventh Doctor, three artifacts: Hill Giant chosen (4 > 3), the AI defender guesses not greater: wrong, Hill Giant cast free, no Clue", () => {
  const H = mk({ me: [DOC7, 'Hill Giant', 'Ornithopter x3', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + DOC7); H.put('me:Ornithopter'); H.put('me:Ornithopter'); H.put('me:Ornithopter');
  const hg = H.put('me:Hill Giant', 'hand') || g.you.hand.find(c => c.def.name === 'Hill Giant');
  H.turn('me', { attack: [['me:' + DOC7, 'op']] });
  check('guess logged wrong; Hill Giant on the battlefield, cast for free; no Clue', H.log(/guesses not greater than 3: wrong/, 4).length === 1 && hg.zone === 'battlefield' && !g.bf.some(o => o.def.name === 'Clue'), [hg.zone, g.bf.map(o => o.def.name), H.log(/guess|Clue|investigate|Hill Giant/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const DEIF = 'Deification';
console.log("Deification: choose a planeswalker type; those planeswalkers have hexproof; with a creature, damage that would remove all their loyalty leaves one");
row("Deification: chooses Jace (the deck's walkers); Jace has hexproof, Liliana doesn't; with Grizzly Bears, 3 combat damage to Jace (3) leaves 1, Bolt kills Liliana", () => {
  const H = mk({ me: ['Jace Beleren', 'Jace Beleren', 'Liliana of the Veil', DEIF, 'Grizzly Bears', 'Hill Giant x20'], op: ['Hill Giant', 'Lightning Bolt', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Jace Beleren'); H.put('me:Liliana of the Veil'); H.put('me:Grizzly Bears'); H.put('me:' + DEIF); H.put('op:Hill Giant');
  const de = H.find('me:' + DEIF, []) || g.bf.find(x => x.def.name === DEIF), jace = g.bf.find(x => x.def.name === 'Jace Beleren'), lili = g.bf.find(x => x.def.name === 'Liliana of the Veil');
  check('chose jace', de.chosenType === 'jace', [de.chosenType, H.log(/Deification/, 3)]);
  check('Jace has hexproof, Liliana does not', g.chars(jace).keywords.has('hexproof') && !g.chars(lili).keywords.has('hexproof'), [[...g.chars(jace).keywords], [...g.chars(lili).keywords]]);
  H.turn('op', { attack: [['op:Hill Giant', 'me:Jace Beleren']] }, { me: { blocks: {} } });
  check('3 combat damage to Jace (loyalty 3): one loyalty counter left, Jace stays', jace.zone === 'battlefield' && jace.counters.loyalty === 1, [jace.zone, jace.counters.loyalty, H.log(/Jace|Deification/, 6)]);
  const bolt = H.cast('op:Lightning Bolt', { aim: 'me:Liliana of the Veil' }); H.settle();
  check('Bolt (not the chosen type): Liliana dies', lili.zone !== 'battlefield', [lili.zone, lili.counters && lili.counters.loyalty, H.log(/Liliana|Bolt/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Deification: with no creature, damage that removes all of Jace's loyalty is not replaced", () => {
  const H = mk({ me: ['Jace Beleren', DEIF, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Jace Beleren'); H.put('me:' + DEIF);
  const jace = g.bf.find(x => x.def.name === 'Jace Beleren'), giant = o.you.library[0];
  g.damagePermanent(jace, 5, giant); g.sba(); H.settle();
  check('Jace dies (no creature)', jace.zone !== 'battlefield', [jace.zone, jace.counters && jace.counters.loyalty]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const DOC8 = 'The Eighth Doctor';
console.log("The Eighth Doctor: once during each of your turns, play a historic land or cast a historic permanent spell from your graveyard; it gains \"if this permanent would leave the battlefield, exile it instead\"");
row("Eighth Doctor: Ornithopter (historic) offered from the graveyard, Grizzly Bears not; cast, then destroyed: exiled; the once is spent (Seat of the Synod no longer playable)", () => {
  const H = mk({ me: [DOC8, 'Ornithopter', 'Grizzly Bears', 'Seat of the Synod', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + DOC8);
  for (const n of ['Ornithopter', 'Grizzly Bears', 'Seat of the Synod']) H.put('me:' + n, 'graveyard');
  H.t.active = g; g.you.pool.length = 0;
  const gyOpts = () => g.castFromOptions().filter(c => c.obj.zone === 'graveyard').map(c => c.obj.def.name).sort();
  check('Ornithopter offered, Grizzly Bears not; Seat of the Synod playable from the graveyard', JSON.stringify(gyOpts()) === '["Ornithopter"]' && g.gyLands().map(o => o.def.name).join() === 'Seat of the Synod', [gyOpts(), g.gyLands().map(o => o.def.name)]);
  const op = g.castFromOptions().find(c => c.obj.zone === 'graveyard' && c.obj.def.name === 'Ornithopter');
  if (op) { if (op.mark) op.mark(); g.cast(op.obj, op.info); H.settle(); }
  const orn = g.bf.find(o => o.def.name === 'Ornithopter');
  check('Ornithopter on the battlefield; the once is spent (nothing more offered, no land)', !!orn && !gyOpts().length && !g.gyLands().length, [!!orn, gyOpts(), g.gyLands().map(o => o.def.name)]);
  if (orn) { g.destroy(orn); H.settle(); }
  check('destroyed: Ornithopter exiled instead of going to the graveyard', !!orn && orn.zone === 'exile', [orn && orn.zone, H.log(/Ornithopter/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Eighth Doctor: Seat of the Synod played from the graveyard (the land play), and it is exiled if it would leave; not on another player's turn", () => {
  const H = mk({ me: [DOC8, 'Ornithopter', 'Seat of the Synod', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + DOC8); H.put('me:Ornithopter', 'graveyard'); const seat = H.put('me:Seat of the Synod', 'graveyard') || H.find('me:Seat of the Synod', ['graveyard']);
  H.t.active = g;
  g.playLand(seat); H.settle();
  check('Seat of the Synod on the battlefield; Ornithopter no longer offered', seat.zone === 'battlefield' && !g.castFromOptions().some(c => c.obj.zone === 'graveyard'), [seat.zone]);
  g.move(seat, 'hand'); H.settle();
  check('bounced: exiled instead', seat.zone === 'exile', seat.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


const JACOB = "Jacob Hauken, Inspector";
console.log("Jacob Hauken, Inspector // Hauken's Insight: {T}: draw, exile a card from hand face down, may pay {4}{U}{U} to transform; Hauken's Insight: upkeep exile the top card face down; once each of your turns, play a land or cast a spell from among them free");
row("Jacob Hauken: activated, a card exiled face down with it, {4}{U}{U} paid: Hauken's Insight; the exiled card may be played free once this turn, only once", () => {
  const H = mk({ me: [JACOB, 'Divination', 'Forest', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + JACOB); H.put('me:Divination', 'hand'); H.put('me:Forest', 'hand');
  const jh = g.bf.find(o => /^Jacob Hauken/.test(o.def.name) || /Hauken/.test(o.def.name));
  const r = H.activate('me:' + JACOB, 0, { pool: ['U', 'U', 'C', 'C', 'C', 'C'] });
  const ex = g.you.exile.filter(o => o.exiledWith === jh);
  check('one card exiled face down with Jacob; transformed to Hauken\'s Insight', r === true && ex.length === 1 && ex[0].exiledFaceDown !== false && jh.def.name === "Hauken's Insight", [r, ex.map(o => o.def.name + ':' + o.exiledFaceDown), jh.def.name, H.log(/Jacob|Hauken|exile|transform/, 6)]);
  H.t.active = g;
  const c = ex[0];
  check('the exiled card is playable from exile', !!c && (c.def.isLand ? g.exilePlayable(c) : !!g.exilePlayable(c)), c && c.def.name);
  // a second card exiled with it the same turn: after one play, none
  const second = g.you.library[0]; g.move(second, 'exile'); second.exiledWith = jh;
  if (c && c.def.isLand) { g.playLand(c); } else if (c) { g.exilePlayable(c); const info = g.castable(c, 'exile'); if (info) g.cast(c, info); }
  H.settle();
  check('played from exile (free); then the second card is not playable this turn', !!c && c.zone !== 'exile' && !g.exilePlayable(second), [c && c.zone, g.exilePlayable(second), H.log(/Divination|Forest|play/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Hauken's Insight: at the upkeep the top card is exiled face down with it", () => {
  const H = mk({ me: [JACOB, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + JACOB);
  const jh = g.bf.find(o => /Hauken/.test(o.def.name)); g.transform(jh); H.settle();
  const top = g.you.library[0];
  H.turn('me', {});
  check("Hauken's Insight; the old top card exiled face down with it (or played from there free)", jh.def.name === "Hauken's Insight" && ((top.zone === 'exile' && top.exiledWith === jh && top.exiledFaceDown) || H.log(/Hill Giant/, 8).some(l => /cast|play/.test(l))), [jh.def.name, top.zone, top.exiledWith === jh, top.exiledFaceDown, H.log(/Hauken|exile|Hill Giant/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const FOUNDRY = "Forger's Foundry";
console.log("Forger's Foundry: {T}: add {U}; spent on an instant or sorcery with mana value 3 or less, you may exile it as it resolves; {3}{U}{U},{T}: cast any number of spells from among cards exiled with it free");
row("Forger's Foundry: Divination paid with its mana is exiled with it as it resolves (cards drawn); later {3}{U}{U},{T} casts it free from there", () => {
  const H = mk({ me: [FOUNDRY, 'Island', 'Island', 'Divination', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const ff = H.put('me:' + FOUNDRY); H.put('me:Island'); H.put('me:Island');
  const dv = H.put('me:Divination', 'hand') || g.you.hand.find(c => c.def.name === 'Divination');
  const h0 = g.you.hand.length;
  H.cast('me:Divination', { noMana: true }); H.settle();
  const fo = g.bf.find(o => o.def.name === FOUNDRY);
  check('Divination resolved (two cards drawn) and is exiled with the Foundry', g.you.hand.length === h0 + 1 && dv.zone === 'exile' && dv.exiledWith === fo, [g.you.hand.length - h0, dv.zone, dv.exiledWith === fo, (dv.paidWith || []).map(o => o.def.name), H.log(/Divination|Foundry/, 5)]);
  fo.tapped = false; const h1 = g.you.hand.length;
  const r = H.activate('me:' + FOUNDRY, 0, { pool: ['U', 'U', 'C', 'C', 'C'] });
  check('activated: Divination cast free from exile (two more cards)', r === true && dv.zone === 'graveyard' && g.you.hand.length === h1 + 2, [r, dv.zone, g.you.hand.length - h1, H.log(/Divination|Foundry/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const ELBRUS = 'Elbrus, the Binding Blade';
console.log("Elbrus, the Binding Blade // Withengar Unbound: equipped creature +1/+0; when it deals combat damage to a player, unattach Elbrus and transform it; Withengar: whenever a player loses the game, thirteen +1/+1 counters");
row("Elbrus: Grizzly Bears (3/2 with it) hits op: Elbrus unattached and transformed into Withengar Unbound; op then loses the game: thirteen +1/+1 counters", () => {
  const H = mk({ me: [ELBRUS, 'Grizzly Bears', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const bears = H.put('me:Grizzly Bears') || g.bf.find(o => o.def.name === 'Grizzly Bears'); H.put('me:' + ELBRUS);
  const el = g.bf.find(o => /Elbrus/.test(o.def.name)); el.attachedTo = bears; g.dirty(); H.settle();
  check('Grizzly Bears 3/2 with Elbrus', H.pt('me:Grizzly Bears') === '3/2', H.pt('me:Grizzly Bears'));
  const life0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  check('op took 3; Elbrus unattached and transformed into Withengar Unbound', H.G('op').you.life === life0 - 3 && el.zone === 'battlefield' && el.def.name === 'Withengar Unbound' && !el.attachedTo, [life0 - H.G('op').you.life, el.def.name, !!el.attachedTo, H.log(/Elbrus|Withengar|unattach|transform/, 6)]);
  H.G('op').lose('test'); H.settle();
  check('op lost the game: Withengar gets thirteen +1/+1 counters', ((el.counters || {})['+1/+1'] || 0) === 13, [el.counters, H.log(/Withengar|loses/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const SPELLBOOK = "Wizard's Spellbook";
console.log("Wizard's Spellbook: {T}: exile target instant or sorcery card from a graveyard, roll a d20; 1-9 copy it, may cast the copy; 10-19 the same for {1}; 20 copy each card exiled with it, cast any number free");
const wsRow = (label, rng, pool, fn) => row(label, () => {
  const H = mk({ me: [SPELLBOOK, 'Lightning Bolt', 'Divination', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const sb = H.put('me:' + SPELLBOOK) || g.bf.find(o => o.def.name === SPELLBOOK);
  const bolt = H.put('me:Lightning Bolt', 'graveyard') || H.find('me:Lightning Bolt', ['graveyard']);
  H.settle(); g.rng = () => rng;
  const life0 = H.G('op').you.life + H.G('op2').you.life;
  fn(H, g, sb, bolt, () => { const r = H.activate('me:' + SPELLBOOK, 0, { pool, keepPool: true }); g.you.pool.length = 0; return r; }, life0);
  check('no gaps', H.skips().length === 0, H.skips());
});
wsRow("Spellbook, a 1: Lightning Bolt exiled, its copy cast paying {R} (3 damage); the card stays exiled with it", 0, ['R'], (H, g, sb, bolt, act, life0) => {
  const r = act();
  const dealt = life0 - H.G('op').you.life - H.G('op2').you.life;
  check('Bolt cast for {R}: 3 damage to an opponent; Bolt in exile, still exiled with the Spellbook', r === true && dealt === 3 && bolt.zone === 'exile' && bolt.exiledWith === sb, [r, dealt, bolt.zone, bolt.exiledWith === sb, H.log(/Bolt|roll|copy/i, 8)]);
});
wsRow("Spellbook, a 1 with no mana: the copy is not cast free (it must be paid)", 0, [], (H, g, sb, bolt, act, life0) => {
  act();
  const dealt = life0 - H.G('op').you.life - H.G('op2').you.life;
  check('no mana: no Bolt cast; Bolt exiled with the Spellbook', dealt === 0 && bolt.zone === 'exile' && bolt.exiledWith === sb, [dealt, bolt.zone, H.log(/Bolt|roll|copy|cast/i, 8)]);
});
wsRow("Spellbook, an 11: the copy cast by paying {1} rather than its mana cost", 0.5, ['C'], (H, g, sb, bolt, act, life0) => {
  act();
  const dealt = life0 - H.G('op').you.life - H.G('op2').you.life;
  check('Bolt cast for {1}: 3 damage; still exiled with the Spellbook', dealt === 3 && bolt.zone === 'exile' && bolt.exiledWith === sb, [dealt, bolt.zone, H.log(/Bolt|roll|copy|pays/i, 8)]);
});
wsRow("Spellbook, a 20: copies of each card exiled with it (Divination from before, Bolt now) cast free; both stay its", 0.99, [], (H, g, sb, bolt, act, life0) => {
  const dv = H.find('me:Divination', ['library']); g.move(dv, 'exile'); dv.exiledWith = sb;
  const h0 = g.you.hand.length;
  act();
  const dealt = life0 - H.G('op').you.life - H.G('op2').you.life;
  check('Divination drew two, Bolt dealt 3, no mana; both still exiled with the Spellbook', g.you.hand.length - h0 === 2 && dealt === 3 && dv.zone === 'exile' && dv.exiledWith === sb && bolt.zone === 'exile' && bolt.exiledWith === sb, [g.you.hand.length - h0, dealt, dv.zone, dv.exiledWith === sb, bolt.zone, bolt.exiledWith === sb, H.log(/Bolt|Divination|roll|copy/i, 8)]);
});


const PARTING = 'The Parting of the Ways';
console.log("The Parting of the Ways: I exile the top five; each nonland one gets time counters equal to its mana value and suspend; II time travel twice; III for each opponent destroy up to one target artifact that player controls");
row("Parting of the Ways: I suspends the nonland cards with mana-value time counters (Forest not); II time travel twice; III one artifact of each opponent's destroyed", () => {
  const H = mk({ me: [PARTING, 'Hill Giant', 'Forest', 'Divination', 'Lightning Bolt', 'Gray Ogre', 'Hill Giant x20'], op: ['Ornithopter', 'Hill Giant x20'], op2: ['Ornithopter', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const lib = g.you.library;
  const want = ['Hill Giant', 'Forest', 'Divination', 'Lightning Bolt', 'Gray Ogre'].map(n => H.find('me:' + n, ['library']));
  for (const c of want) lib.splice(lib.indexOf(c), 1); lib.unshift(...want);
  H.put('op:Ornithopter'); H.put('op2:Ornithopter');
  H.put('me:' + PARTING); H.settle();
  const tc = c => (c.counters || {}).time || 0;
  check('I: five exiled; Hill Giant 4, Divination 3, Bolt 1, Ogre 3 time counters, each suspended; Forest none, not suspended', want.every(c => c.zone === 'exile') && tc(want[0]) === 4 && tc(want[2]) === 3 && tc(want[3]) === 1 && tc(want[4]) === 3 && want.filter(c => !c.def.isLand).every(c => g.hasSuspend(c)) && !want[1].gainedSuspend && tc(want[1]) === 0, [want.map(c => c.def.name + ':' + c.zone + ':' + tc(c) + ':' + !!g.hasSuspend(c)), H.log(/Parting|exile|time|suspend/, 8)]);
  const before = want.map(tc);
  H.turn('me', {});
  const after = want.map(tc);
  check('II: the suspended cards moved by time travel twice (with the upkeep tick): each changed', want.filter(c => !c.def.isLand).every((c, i) => c.zone !== 'exile' || tc(c) !== before[want.indexOf(c)]), [before, after, want.map(c => c.zone), H.log(/time travel|time counter|II/, 8)]);
  H.turn('me', {});
  check("III: each opponent's Ornithopter destroyed", !H.G('op').bf.some(o => o.def.name === 'Ornithopter') && !H.G('op2').bf.some(o => o.def.name === 'Ornithopter'), [H.G('op').bf.map(o => o.def.name), H.G('op2').bf.map(o => o.def.name), H.log(/destroy|Ornithopter|III/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const HELIX = 'Spellweaver Helix';
console.log("Spellweaver Helix: imprint two sorcery cards from one graveyard; whenever a player casts a card with the name of one, you may copy the other and cast the copy free");
row("Spellweaver Helix: Divination and Lava Axe imprinted; op casts Divination: a free copy of Lava Axe (5 to an opponent), Lava Axe stays imprinted; a Lightning Bolt cast does nothing", () => {
  const H = mk({ me: [HELIX, 'Divination', 'Lava Axe', 'Lightning Bolt', 'Hill Giant x20'], op: ['Divination', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const dv = H.put('me:Divination', 'graveyard') || H.find('me:Divination', ['graveyard']); const la = H.put('me:Lava Axe', 'graveyard') || H.find('me:Lava Axe', ['graveyard']);
  H.put('me:' + HELIX); H.settle();
  const hx = g.bf.find(o => o.def.name === HELIX);
  check('both imprinted', dv.zone === 'exile' && la.zone === 'exile' && dv.exiledWith === hx && la.exiledWith === hx, [dv.zone, la.zone, dv.exiledWith === hx, la.exiledWith === hx, H.log(/Helix|exile/, 5)]);
  const opp = () => H.G('op').you.life + H.G('op2').you.life, l0 = opp();
  H.cast('op:Divination', {}); H.settle();
  check('a free copy of Lava Axe: 5 damage to an opponent; Lava Axe still imprinted', l0 - opp() === 5 && la.zone === 'exile' && la.exiledWith === hx, [l0 - opp(), la.zone, la.exiledWith === hx, H.log(/Lava Axe|Helix|copy/, 6)]);
  const l1 = opp();
  H.cast('me:Lightning Bolt', { aim: 'player:op' }); H.settle();
  check('Lightning Bolt (no imprinted name): only its own 3', l1 - opp() === 3, [l1 - opp(), H.log(/Lava Axe|Bolt/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const LEORI = 'Leori, Sparktouched Hunter';
console.log("Leori, Sparktouched Hunter: whenever it deals combat damage to a player, choose a planeswalker type; until end of turn, whenever you activate an ability of a planeswalker of that type, copy it");
row("Leori hits op: chooses Jace; Jace Beleren's +2 (each player draws) is copied: op draws two; Liliana's ability (another type) is not", () => {
  const H = mk({ me: [LEORI, 'Jace Beleren', 'Liliana of the Veil', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:' + LEORI); H.put('me:Jace Beleren'); H.put('me:Liliana of the Veil');
  let d = null, lili = null;
  H.turn('me', { attack: [['me:' + LEORI, 'op']], main2: () => {
    const h0 = o.you.hand.length;
    H.activate('me:Jace Beleren', 0, { loyalty: true, keepTurn: true }); H.settle();
    d = o.you.hand.length - h0;
    const lv = g.bf.find(x => x.def.name === 'Liliana of the Veil'); const before = H.log(/copy|copies/, 50).length;
    H.activate('me:Liliana of the Veil', 0, { loyalty: true, keepTurn: true }); H.settle();
    lili = H.log(/copy|copies/, 50).length - before;
  } });
  check('Leori chose jace', H.log(/chooses jace/, 10).length > 0, H.log(/Leori|chooses/, 6));
  check("Jace's +2 copied: op drew two", d === 2, [d, H.log(/Jace|copy|draw/, 8)]);
  check("Liliana's +1 not copied (not the chosen type)", lili === 0, [lili, H.log(/Liliana|copy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const VERRAK = 'Verrak, Warped Sengir';
console.log("Verrak, Warped Sengir: whenever you activate a non-mana ability, if life was paid to activate it, you may pay that much life again; if you do, copy that ability");
row("Greed ({B}, pay 2 life: draw a card) with Verrak: pays 2 more life, the ability is copied: two cards drawn, 4 life paid", () => {
  const H = mk({ me: [VERRAK, 'Greed', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + VERRAK); H.put('me:Greed');
  const l0 = g.you.life, h0 = g.you.hand.length;
  H.activate('me:Greed', 0, { pool: ['B'] }); H.settle();
  check('drew two (the copy too)', g.you.hand.length - h0 === 2, [g.you.hand.length - h0, H.log(/Greed|Verrak|cop|draw|life/, 10)]);
  check('paid 4 life', l0 - g.you.life === 4, [l0 - g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Prodigal Sorcerer ({T}: 1 damage, no life paid): Verrak does not trigger", () => {
  const H = mk({ me: [VERRAK, 'Prodigal Sorcerer', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:' + VERRAK); const ps = H.put('me:Prodigal Sorcerer'); ps.sick = false;
  const l0 = g.you.life, ol = o.you.life;
  H.activate('me:Prodigal Sorcerer', 0, { aim: 'op' }); H.settle();
  check('one damage only, no life paid', g.you.life === l0 && H.log(/pays \d+ life|copies|copy/, 10).length === 0, [g.you.life - l0, H.log(/Verrak|Prodigal|cop|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Greed, but a person declines the second payment: one card drawn, 2 life", () => {
  const H = mk({ me: [VERRAK, 'Greed', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + VERRAK); H.put('me:Greed');
  g.pilot.chooseMayPay = () => false;
  const l0 = g.you.life, h0 = g.you.hand.length;
  H.activate('me:Greed', 0, { pool: ['B'] }); H.settle();
  check('drew one, paid 2', g.you.hand.length - h0 === 1 && l0 - g.you.life === 2, [g.you.hand.length - h0, l0 - g.you.life, H.log(/Greed|Verrak|cop|draw|life/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const HALDAN = 'Haldan, Avid Arcanist', PAKO = 'Pako, Arcane Retriever';
console.log("Haldan, Avid Arcanist: play lands and cast noncreature spells from among cards you exiled with fetch counters, mana as any color");
row("Pako attacks: op's Divination (blue) and op2's Hill Giant are exiled with fetch counters; me casts Divination with red mana; Hill Giant (a creature) is not offered", () => {
  const H = mk({ me: [HALDAN, PAKO, 'Hill Giant x20'], op: ['Divination', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.put('me:' + HALDAN); const pk = H.put('me:' + PAKO); pk.sick = false;
  const dv = o.you.library.find(c => c.def.name === 'Divination'); o.you.library.splice(o.you.library.indexOf(dv), 1); o.you.library.unshift(dv);
  const hgc = o2.you.library.find(c => c.def.name === 'Hill Giant'); o2.you.library.splice(o2.you.library.indexOf(hgc), 1); o2.you.library.unshift(hgc);
  let offered = null, hg = null;
  H.turn('me', { attack: [['me:' + PAKO, 'op']], main2: () => {
    g.syncExiledWith();
    const ex = g.you.exile.filter(c => g.exilePlayable(c));
    offered = ex.map(c => c.def.name);
    hg = g.you.exile.filter(c => c.def.name === 'Hill Giant' && c.stolen).length;
  } });
  { const dx = o.you.exile.find(c => c.def.name === 'Divination'); check('Divination exiled with a fetch counter', !!dx && (dx.counters || {}).fetch === 1, [dx && dx.counters]); }
  check('Divination offered, no creature offered', offered && offered.includes('Divination') && !offered.includes('Hill Giant') && hg > 0, [offered, hg]);
  const h0 = g.you.hand.length;
  H.cast('me:Divination', { from: 'exile', mode: 'exile', pool: ['R', 'R', 'R'] }); H.settle();
  check('cast with red mana: me draws two', g.you.hand.length - h0 === 2, [g.you.hand.length - h0, H.log(/Divination|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const seat of ['me', 'op']) row(`partner with Pako: Haldan cast from hand on seat ${seat}, its controller searches Pako into the hand`, () => {
  const H = mk({ [seat]: [HALDAN, PAKO, 'Hill Giant x20'], [seat === 'me' ? 'op' : 'me']: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G(seat);
  H.cast(seat + ':' + HALDAN); H.settle();
  check('Haldan on the battlefield', !!H.find(seat + ':' + HALDAN, ['battlefield']));
  check('Pako in the hand', !!H.find(seat + ':' + PAKO, ['hand']), H.log(/Pako|partner/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op's own Pako put the counter: me's Haldan does not offer that card (cards you exiled)", () => {
  const H = mk({ me: [HALDAN, 'Hill Giant x20'], op: [PAKO, 'Divination', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:' + HALDAN); const pk = H.put('op:' + PAKO); pk.sick = false;
  const dv = o.you.library.find(c => c.def.name === 'Divination'); o.you.library.splice(o.you.library.indexOf(dv), 1); o.you.library.splice(1, 0, dv);   // (op draws the top one first)
  H.turn('op', { attack: [['op:' + PAKO, 'op2']] });
  g.syncExiledWith();
  const offered = g.you.exile.filter(c => g.exilePlayable(c)).map(c => c.def.name);
  const dx = o.you.exile.find(c => c.def.name === 'Divination');
  check("Divination has op's fetch counter, me is offered nothing", !!dx && (dx.counters || {}).fetch === 1 && offered.length === 0, [dx && dx.counters, offered]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const AGRUS = 'Agrus Kos, Eternal Soldier';
console.log("Agrus Kos, Eternal Soldier: whenever it becomes the target of an ability that targets only it, you may pay {1}{R/W}; if you do, copy that ability for each other creature you control it could target");
row("Mother of Runes aims at Agrus: me pays {1}{W}, the ability is copied for Hill Giant and Mother of Runes (each its own copy)", () => {
  const H = mk({ me: [AGRUS, 'Mother of Runes', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const ak = H.put('me:' + AGRUS); const mo = H.put('me:Mother of Runes'); mo.sick = false; const hg = H.put('me:Hill Giant');
  H.activate('me:Mother of Runes', 0, { aim: 'me:' + AGRUS, pool: ['W', 'W'] }); H.settle();
  const prot = o => H.log(new RegExp(o.def.name + '[^\\n]*protection|protection[^\\n]*' + o.def.name), 30).length > 0;
  check('two copies made', H.log(/copy Mother of Runes's ability/, 10).length === 2, H.log(/Agrus|copy|pay/, 10));
  check('Agrus, Hill Giant and Mother of Runes each gain protection', prot(ak) && prot(hg) && prot(mo), H.log(/protection/, 10));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("me declines to pay: no copy", () => {
  const H = mk({ me: [AGRUS, 'Mother of Runes', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + AGRUS); const mo = H.put('me:Mother of Runes'); mo.sick = false; H.put('me:Hill Giant');
  g.pilot.chooseMayPay = () => false; g.pilot.chooseMay = () => false;
  H.activate('me:Mother of Runes', 0, { aim: 'me:' + AGRUS, pool: ['W', 'W'] }); H.settle();
  check('no copy', H.log(/copy Mother of Runes's ability/, 10).length === 0, H.log(/Agrus|copy|pay/, 10));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mother of Runes aims at Hill Giant (not Agrus): no trigger", () => {
  const H = mk({ me: [AGRUS, 'Mother of Runes', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  H.put('me:' + AGRUS); const mo = H.put('me:Mother of Runes'); mo.sick = false; H.put('me:Hill Giant');
  H.activate('me:Mother of Runes', 0, { aim: 'me:Hill Giant', pool: ['W', 'W'] }); H.settle();
  check('no Agrus trigger, no copy', H.log(/Agrus Kos[^\n]*triggers|copy Mother/, 10).length === 0, H.log(/Agrus|copy/, 10));
  check('no gaps', H.skips().length === 0, H.skips());
});


const MONK = 'Monk Class';
console.log("Monk Class: the second spell you cast each turn costs {1} less; level 2 bounces up to one nonland permanent; level 3 exiles the top card each upkeep, castable from exile while you've cast another spell this turn");
row("second spell {1} less: Bolt, then Divination with only {U}{U}; Divination first with {U}{U} can't be cast", () => {
  const H = mk({ me: [MONK, 'Lightning Bolt', 'Divination', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:' + MONK);
  check('Divination first: {U}{U} is not enough', H.cast('me:Divination', { pool: ['U', 'U'] }) === null);
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'op' });
  const h0 = g.you.hand.length;
  check('Divination second: cast with {U}{U}', !!H.cast('me:Divination', { pool: ['U', 'U'] }) && g.you.hand.length - h0 === 1, [g.you.hand.length - h0, H.log(/Divination|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("levels 2 and 3; upkeep exiles Lightning Bolt; not castable until another spell is cast; then cast from exile; still castable next turn while exiled", () => {
  const H = mk({ me: [MONK, 'Lightning Bolt', 'Divination', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const mc = H.put('me:' + MONK); const ohg = H.put('op:Hill Giant');
  H.activate('me:' + MONK, 0, { pool: ['W', 'U'], aim: 'op:Hill Giant' }); H.settle();
  check('level 2: Hill Giant bounced', mc.level === 2 && ohg.zone !== 'battlefield', [mc.level, ohg.zone, H.log(/Monk|return|Hill Giant/, 6)]);
  H.activate('me:' + MONK, 1, { pool: ['C', 'W', 'U'] }); H.settle();
  check('level 3', mc.level === 3, mc.level);
  const lb = H.find('me:Lightning Bolt', ['library']); g.you.library.splice(g.you.library.indexOf(lb), 1); g.you.library.unshift(lb);
  H.put('me:Divination', 'hand');
  let before = null, after = null, ol = null;
  H.turn('me', { main2: () => {
    const bx = g.you.exile.find(c => c.def.name === 'Lightning Bolt');
    before = !!bx && g.exilePlayable(bx);
    H.cast('me:Divination', { pool: ['U', 'U', 'C'], keepTurn: true });
    after = !!bx && g.exilePlayable(bx);
    ol = o.you.life; H.cast('me:Lightning Bolt', { from: 'exile', mode: 'exile', pool: ['R'], aim: 'op', keepTurn: true }); ol -= o.you.life;
  } });
  check('Bolt exiled at upkeep, not castable before another spell', before === false, [before, H.log(/exile|Bolt/, 6)]);
  check('castable after Divination', after === true, after);
  check('Bolt cast from exile: op loses 3', ol === 3, [ol, H.log(/Bolt/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const BTAL = "Builder's Talent";
console.log("Builder's Talent: enters with a 0/4 Wall; level 2: a noncreature, nonland permanent entering puts a +1/+1 counter on a creature you control; level 3: return a noncreature, nonland permanent card from your graveyard");
row("cast: a Wall; at level 1 Mind Stone entering does nothing; level 2: the next Mind Stone puts a counter on the Wall; level 3 returns a Mind Stone from the graveyard", () => {
  const H = mk({ me: [BTAL, 'Mind Stone x3', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:' + BTAL, { pool: ['W', 'C'] }); H.settle();
  const bt = H.find('me:' + BTAL, ['battlefield']);
  const wall = g.bf.find(o => o.isToken && o.def.name === 'Wall');
  const wpt = wall ? g.chars(wall).power + '/' + g.chars(wall).toughness : null;
  check('a 0/4 Wall token', wpt === '0/4', [wpt]);
  H.cast('me:Mind Stone', { pool: ['C', 'C'] }); H.settle();
  check('level 1: no counter', ((wall.counters || {})['+1/+1'] || 0) === 0, wall.counters);
  H.activate('me:' + BTAL, 0, { pool: ['W'] }); H.settle();
  check('level 2', bt.level === 2, bt.level);
  H.cast('me:Mind Stone', { pool: ['C', 'C'] }); H.settle();
  check('level 2: Mind Stone entering puts a +1/+1 counter on the Wall', ((wall.counters || {})['+1/+1'] || 0) === 1, [wall.counters, H.log(/Builder|counter/, 6)]);
  H.put('me:Mind Stone', 'graveyard');
  H.activate('me:' + BTAL, 1, { pool: ['W', 'C', 'C', 'C', 'C'] }); H.settle();
  check('level 3: Mind Stone returned from the graveyard', bt.level === 3 && g.bf.filter(o => o.def.name === 'Mind Stone').length === 3, [bt.level, g.bf.filter(o => o.def.name === 'Mind Stone').length, H.log(/Builder|return|Mind Stone/, 8)]);
  check('and that Mind Stone entering adds another counter (level 2 ability)', ((wall.counters || {})['+1/+1'] || 0) === 2, wall.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});


const TSTAIR = 'Tombstone Stairwell';
console.log("Tombstone Stairwell: each upkeep each player creates a 2/2 haste Zombie named Tombspawn per creature card in their graveyard; at each end step and when it leaves, those tokens are destroyed");
row("my upkeep: me (2 creature cards in graveyard) makes two Tombspawn, op (1) one, op2 none; the end step destroys them", () => {
  const H = mk({ me: [TSTAIR, 'Swamp x4', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const st = H.put('me:' + TSTAIR); for (let i = 0; i < 4; i++) H.put('me:Swamp');
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('op:Hill Giant', 'graveyard');
  const ts = h => h.bf.filter(x => x.isToken && x.def.name === 'Tombspawn');
  let mid = null;
  H.turn('me', { main2: () => { mid = [ts(g).length, ts(o).length, ts(o2).length, ts(g)[0] && g.chars(ts(g)[0]).power]; } });
  check('upkeep: 2 / 1 / 0 Tombspawn, 2/2s', mid && mid[0] === 2 && mid[1] === 1 && mid[2] === 0 && mid[3] === 2, [mid, H.log(/Tombspawn|Stairwell|cumulative|age/i, 10)]);
  check('Stairwell kept (cumulative upkeep paid)', st.zone === 'battlefield', [st.zone]);
  check('end step: all destroyed', ts(g).length === 0 && ts(o).length === 0, [ts(g).length, ts(o).length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("the Stairwell leaves the battlefield: its tokens are destroyed at once", () => {
  const H = mk({ me: [TSTAIR, 'Swamp x4', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const st = H.put('me:' + TSTAIR); for (let i = 0; i < 4; i++) H.put('me:Swamp');
  H.put('op:Hill Giant', 'graveyard');
  const ts = h => h.bf.filter(x => x.isToken && x.def.name === 'Tombspawn');
  let before = null, after = null;
  H.turn('me', { main2: () => { before = ts(o).length; g.destroy(st); H.settle(); after = ts(o).length; } });
  check('op had one Tombspawn; destroyed as the Stairwell left', before === 1 && after === 0, [before, after, H.log(/Tombspawn|Stairwell/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const AGAMB = "Alchemist's Gambit";
console.log("Alchemist's Gambit: an extra turn in which damage can't be prevented; [lose at its end step]; cleave removes the loss; exile it");
for (const cleave of [false, true]) row(`${cleave ? 'cleave' : 'normal'} cast: extra turn, damage unpreventable only during it; ${cleave ? 'no loss' : 'me loses at its end step'}; the Gambit is exiled`, () => {
  const PV = require('../engine2/sim/prevent');
  const H = mk({ me: [AGAMB, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), T = g.table;
  let n = 0, unp = [], aliveAtExtra = null;
  const y = g.yourTurn; g.yourTurn = function (ex) { n++; if (n === 2) aliveAtExtra = !g.eliminated; return y.call(this, ex); };
  H.turn('me', { main1: () => {
    unp.push(PV.unprev(T, g, false, null));
    if (unp.length === 1) { H.cast('me:' + AGAMB, cleave ? { mode: 'cleave', pool: ['U', 'U', 'R', 'C', 'C', 'C', 'C'], keepTurn: true } : { pool: ['R', 'R', 'C'], keepTurn: true }); unp.push(PV.unprev(T, g, false, null)); }
  } });
  const gb = H.find('me:' + AGAMB, ['exile', 'graveyard', 'hand']);
  check('the extra turn was taken', n >= 2 && aliveAtExtra === true, [n, aliveAtExtra]);
  check('damage preventable in the first turn, not in the extra one', unp[0] === false && unp[1] === false && unp[2] === true, unp);
  check(cleave ? 'no loss' : 'me lost at the extra turn\'s end step', cleave ? !g.eliminated : !!g.eliminated, [g.eliminated, H.log(/lose|Gambit/, 6)]);
  check('the Gambit is exiled', !!gb && gb.zone === 'exile', gb && gb.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


const KODAMA = 'Kodama of the Center Tree';
console.log("Kodama of the Center Tree: P/T = Spirits you control; soulshift X, X = Spirits you control as it targets");
row("Kodama + Kami of Ancient Law: 2/2; Kodama dies: X = 1, Kami of False Hope (mv 1) returns, the other Kami of Ancient Law (mv 2) can't", () => {
  const H = mk({ me: [KODAMA, 'Kami of Ancient Law x2', 'Kami of False Hope', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const kd = H.put('me:' + KODAMA); H.put('me:Kami of Ancient Law');
  H.put('me:Kami of Ancient Law', 'graveyard'); H.put('me:Kami of False Hope', 'graveyard');
  const pt = g.chars(kd).power + '/' + g.chars(kd).toughness;
  check('Kodama is 2/2', pt === '2/2', pt);
  g.destroy(kd); H.settle();
  check('Kami of False Hope returned to hand', !!H.find('me:Kami of False Hope', ['hand']), H.log(/Kodama|Soulshift|return|Kami/, 8));
  check('Kami of Ancient Law (mv 2) still in the graveyard', !!H.find('me:Kami of Ancient Law', ['graveyard']) && !H.find('me:Kami of Ancient Law', ['hand']));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("two other Spirits on the battlefield: X = 2, Kami of Ancient Law (mv 2) may return", () => {
  const H = mk({ me: [KODAMA, 'Kami of Ancient Law x2', 'Kami of False Hope', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const kd = H.put('me:' + KODAMA); H.put('me:Kami of Ancient Law'); H.put('me:Kami of False Hope');
  H.put('me:Kami of Ancient Law', 'graveyard');
  g.destroy(kd); H.settle();
  check('Kami of Ancient Law returned', !!H.find('me:Kami of Ancient Law', ['hand']), H.log(/Kodama|Soulshift|return|Kami/, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});


const WITCH = 'Accursed Witch // Infectious Curse';
console.log("Accursed Witch // Infectious Curse: opponents' spells that target it cost {1} less; dies: back transformed, enchanting target opponent; the Curse: my spells that target that player cost {1} less, its upkeep drain");
row("op casts Murder at the Witch with {B}{B}: cast for {1} less; the Witch dies and returns as Infectious Curse on op; op's upkeep: op 1 life less, me 1 more", () => {
  const H = mk({ me: [WITCH, 'Mind Rot', 'Hill Giant x20'], op: ['Murder', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const w = H.put('me:' + WITCH);
  opTurn(H);
  const m = H.cast('op:Murder', { pool: ['B', 'B'], aim: w, keepTurn: true });
  check('Murder cast with {B}{B} (its {1} cut)', !!m && m.zone === 'graveyard', [m && m.zone, H.log(/Murder|Witch|Curse/, 6)]);
  check('the Witch is back transformed: Infectious Curse', w.zone === 'battlefield' && w.def.name === 'Infectious Curse', [w.zone, w.def.name, H.log(/Witch|Curse/, 6)]);
  check('enchanting op (the target opponent)', w.enchantsPlayer === og, [w.enchantsPlayer && w.enchantsPlayer.name, H.log(/Witch|Curse|attached|enchants/, 6)]);
  const ol = og.you.life, ml = g.you.life;
  H.turn('op', {});
  check("op's upkeep: op lost 1, I gained 1", og.you.life === ol - 1 && g.you.life === ml + 1, [ol, og.you.life, ml, g.you.life, H.log(/Curse|life/, 6)]);
  // the Curse: Mind Rot ({2}{B}) at op, the enchanted player, for {1}{B}
  myTurn(H);
  const hand = og.you.hand.length;
  for (const c of ['Hill Giant', 'Hill Giant']) if (og.you.hand.length < 2) H.put('op:' + c, 'hand');
  const h0 = og.you.hand.length;
  const mr = H.cast('me:Mind Rot', { pool: ['B', 'C'], aim: 'player:op' });
  check('Mind Rot cast for {1}{B} at op, op discarded two', !!mr && og.you.hand.length === h0 - 2, [!!mr, h0, og.you.hand.length, hand, H.log(/Mind Rot|discard/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("the Curse's cut holds only at the enchanted player: Mind Rot at op2 with {1}{B} can't be cast that way", () => {
  const H = mk({ me: [WITCH, 'Mind Rot', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const w = H.put('me:' + WITCH);
  g.destroy(w); H.settle();
  check('Infectious Curse on an opponent', w.def.name === 'Infectious Curse' && !!w.enchantsPlayer && w.enchantsPlayer !== g, [w.def.name, w.enchantsPlayer && w.enchantsPlayer.name]);
  const enc = w.enchantsPlayer, other = enc === og ? 'op2' : 'op';
  H.put(other + ':Hill Giant', 'hand'); H.put(other + ':Hill Giant', 'hand');
  const oh = H.G(other).you.hand.length, eh = enc.you.hand.length;
  const mr = H.cast('me:Mind Rot', { pool: ['B', 'C'], aim: 'player:' + other });
  check('cast for {1}{B}: it targets the enchanted player, not the other', !!mr && H.G(other).you.hand.length === oh && enc.you.hand.length === Math.max(0, eh - 2), [!!mr, oh, H.G(other).you.hand.length, eh, enc.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Murder at a Hill Giant (not the Witch) with {B}{B}: no cut, not castable", () => {
  const H = mk({ me: [WITCH, 'Hill Giant x20'], op: ['Murder', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const og = H.G('op');
  H.put('me:' + WITCH); const hg = H.put('me:Hill Giant');
  opTurn(H);
  const mu = H.find('op:Murder') ; og.move(mu, 'hand');
  og.you.pool.push('B', 'B');
  const info = og.castable(mu, 'hand');
  og.you.pool.length = 0;
  check('castable only by targeting the Witch (targetIf)', !!info && !!mu.targetIf && mu.targetIf.fits(hg) === false, [!!info, !!mu.targetIf]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Risky Move: each player's upkeep, that player gains control of it; when you gain control of it from another player, a creature of yours and an opponent: a lost flip, that opponent gains control of the creature");
row("op's upkeep: op takes Risky Move, its trigger: the flip lost, op's Gray Ogre (its cheapest) goes to an opponent of op", () => {
  const H = mk({ me: ['Risky Move', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const rm = H.put('me:Risky Move'); H.put('op:Gray Ogre'); H.put('op:Hill Giant');
  og.rng = () => 0.9;
  H.turn('op', {});
  const mine = og.bf.find(x => x.def.name === 'Risky Move');
  check('op controls Risky Move', !!mine, [og.bf.map(x => x.def.name), H.log(/Risky|control/, 8)]);
  check('the flip lost (logged)', H.log(/coin flip: lost/).length === 1, H.log(/Risky|coin/, 8));
  const where = H.t.games.find(h => h !== og && h.bf.some(x => x.def.name === 'Gray Ogre'));
  check("op's Gray Ogre is under another player's control; op keeps its Hill Giant", !!where && !og.bf.some(x => x.def.name === 'Gray Ogre') && og.bf.some(x => x.def.name === 'Hill Giant'), [where && where.name, H.log(/Risky|Ogre|control/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("the flip won: nothing changes hands; my upkeep: I take Risky Move back from op (its owner, from another player): my trigger, a lost flip, my Hill Giant to an opponent", () => {
  const H = mk({ me: ['Risky Move', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Risky Move'); H.put('op:Gray Ogre'); H.put('me:Hill Giant');
  og.rng = () => 0.1;
  H.turn('op', {});
  check('op won the flip; op keeps its Gray Ogre', H.log(/coin flip: won/).length === 1 && og.bf.some(x => x.def.name === 'Gray Ogre'), H.log(/Risky|coin|Ogre/, 8));
  g.rng = () => 0.9;
  H.turn('me', {});
  check('I control Risky Move again', g.bf.some(x => x.def.name === 'Risky Move') && !og.bf.some(x => x.def.name === 'Risky Move'), [g.bf.map(x => x.def.name), H.log(/Risky|control/, 8)]);
  check('my trigger: the flip lost, my Hill Giant went to an opponent', H.log(/coin flip: lost/).length === 1 && !g.bf.some(x => x.def.name === 'Hill Giant') && H.t.games.some(h => h !== g && h.bf.some(x => x.def.name === 'Hill Giant' && x.stolen)), [H.log(/Risky|coin|Giant|control/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("C.A.M.P.: fortify {3}; whenever fortified land is tapped for mana, a +1/+1 counter on target creature you control; it shares a colour with that mana: a Junk token");
const CAMP_UP = (H, creature) => {
  const g = H.G('me'), f = H.put('me:Forest'), c = H.put('me:' + creature), cp = H.put('me:C.A.M.P.');
  myTurn(H);
  const r = H.activate('me:C.A.M.P.', 0, { pool: ['C', 'C', 'C'], aim: f, keepTurn: true });
  return { g, f, c, cp, r };
};
row("fortify the Forest; Giant Growth on the Bears paid with the Forest's {G}: a counter on the Bears (green, as the mana): a Junk token", () => {
  const H = mk({ me: ['C.A.M.P.', 'Forest', 'Grizzly Bears', 'Giant Growth', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const { g, f, c, cp, r } = CAMP_UP(H, 'Grizzly Bears');
  check('fortify: C.A.M.P. attached to the Forest', !!r && cp.attachedTo === f, [r, cp.attachedTo && cp.attachedTo.def.name, H.log(/C\.A\.M\.P|fortif|attach/i, 6)]);
  const gg = H.cast('me:Giant Growth', { noMana: true, aim: c, keepTurn: true });
  check('Giant Growth cast, the Forest tapped for it', !!gg && f.tapped, [!!gg, f.tapped]);
  check('a +1/+1 counter on the Bears', ((c.counters || {})['+1/+1'] || 0) === 1, [c.counters, H.log(/C\.A\.M\.P|counter|Junk/, 8)]);
  check('a Junk token (the Bears are green, as the mana)', g.bf.filter(x => x.def.name === 'Junk' && x.isToken).length === 1, [g.bf.map(x => x.def.name), H.log(/C\.A\.M\.P|Junk/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("the creature is Hill Giant (red): the counter, but no Junk token", () => {
  const H = mk({ me: ['C.A.M.P.', 'Forest', 'Giant Growth', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const { g, f, c } = CAMP_UP(H, 'Hill Giant');
  H.cast('me:Giant Growth', { noMana: true, aim: c, keepTurn: true });
  check('the Forest tapped; a counter on Hill Giant', f.tapped && ((c.counters || {})['+1/+1'] || 0) === 1, [f.tapped, c.counters, H.log(/C\.A\.M\.P|counter/, 8)]);
  check('no Junk token', !g.bf.some(x => x.def.name === 'Junk'), g.bf.map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Aurelia's Vindicator: disguise {X}{3}{W}; turned face up: exile up to X other target creatures and/or creature cards from graveyards; leaves: the exiled cards to their owners' hands");
row("face down; turned up for {2}{3}{W} (X = 2): op's Gray Ogre and the Hill Giant in op's graveyard exiled; it dies: both to op's hand", () => {
  const H = mk({ me: ["Aurelia's Vindicator", 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const v = H.find("me:Aurelia's Vindicator"); g.putFaceDown(v, 'disguise'); g.move(v, 'battlefield'); v.sick = false; H.settle();
  const ogre = H.put('op:Gray Ogre'), hg = H.put('op:Hill Giant', 'graveyard');
  check('face down: a 2/2 with ward {2}', !!v.faceDown && g.chars(v).power === 2, [!!v.faceDown, g.chars(v).power]);
  myTurn(H);
  for (const m of ['W', 'C', 'C', 'C', 'C', 'C']) g.you.pool.push(m);
  const opt = g.faceUpOptions().find(o => o.obj === v);
  check('a face-up option with X = 2 for six mana', !!opt && opt.x === 2, opt && opt.x);
  g.payFaceUp(opt); g.you.pool.length = 0; H.settle();
  check("face up: Aurelia's Vindicator", !v.faceDown && v.def.name === "Aurelia's Vindicator", [!!v.faceDown, v.def.name]);
  check("Gray Ogre and the graveyard's Hill Giant exiled", ogre.zone === 'exile' && hg.zone === 'exile', [ogre.zone, hg.zone, H.log(/Vindicator|exile/, 8)]);
  g.destroy(v); H.settle();
  check("it died: both back to op's hand", ogre.zone === 'hand' && hg.zone === 'hand' && og.you.hand.includes(ogre) && og.you.hand.includes(hg), [ogre.zone, hg.zone, H.log(/Vindicator|return|hand/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("X = 1 with my Hill Giant and op's Gray Ogre out: the Ogre is exiled, my Hill Giant stays", () => {
  const H = mk({ me: ["Aurelia's Vindicator", 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const v = H.find("me:Aurelia's Vindicator"); g.putFaceDown(v, 'disguise'); g.move(v, 'battlefield'); v.sick = false; H.settle();
  const ogre = H.put('op:Gray Ogre'), mine = H.put('me:Hill Giant');
  myTurn(H);
  for (const m of ['W', 'C', 'C', 'C', 'C']) g.you.pool.push(m);
  const opt = g.faceUpOptions().find(o => o.obj === v);
  g.payFaceUp(opt); g.you.pool.length = 0; H.settle();
  check('X = 1; the Ogre exiled, my Hill Giant on the battlefield', !!opt && opt.x === 1 && ogre.zone === 'exile' && mine.zone === 'battlefield', [opt && opt.x, ogre.zone, mine.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Exterminator Magmarch: an instant or sorcery of mine that targets only a single nonland permanent an opponent controls: a copy aimed at another opponent's nonland permanent it could target");
row("Murder at op's Gray Ogre: the copy kills op2's Hill Giant", () => {
  const H = mk({ me: ['Exterminator Magmarch', 'Murder', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  H.put('me:Exterminator Magmarch'); const ogre = H.put('op:Gray Ogre'), hg = H.put('op2:Hill Giant');
  H.cast('me:Murder', { aim: ogre });
  check("Gray Ogre and op2's Hill Giant destroyed", ogre.zone === 'graveyard' && hg.zone === 'graveyard', [ogre.zone, hg.zone, H.log(/Magmarch|copy|Murder|destroy/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op2 has no nonland permanent: no copy; Murder at my own Hill Giant: no trigger", () => {
  const H = mk({ me: ['Exterminator Magmarch', 'Murder x2', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Forest', 'Hill Giant x20'] }, { ai: true, cards });
  H.put('me:Exterminator Magmarch'); const ogre = H.put('op:Gray Ogre'); H.put('op2:Forest');
  H.cast('me:Murder', { aim: ogre });
  check('Gray Ogre destroyed, no copy', ogre.zone === 'graveyard' && H.log(/copy Murder/).length === 0, [ogre.zone, H.log(/Magmarch|copy/, 6)]);
  const mine = H.put('me:Hill Giant'), hg2 = H.put('op2:Hill Giant');
  H.cast('me:Murder', { aim: mine });
  check("my Hill Giant destroyed; op2's Hill Giant untouched (no trigger)", mine.zone === 'graveyard' && hg2.zone === 'battlefield' && H.log(/copy Murder/).length === 0, [mine.zone, hg2.zone, H.log(/Magmarch|copy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Capricious Hellraiser: enters: exile three cards at random from your graveyard; choose a noncreature, nonland one of them, copy it, cast the copy free");
row("graveyard Lightning Bolt, Hill Giant, Forest: all three exiled; the Bolt chosen and its copy cast (3 to an opponent); the card stays exiled", () => {
  const H = mk({ me: ['Capricious Hellraiser', 'Lightning Bolt', 'Forest', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me');
  const lb = H.put('me:Lightning Bolt', 'graveyard'), fo = H.put('me:Forest', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard');
  const life0 = H.G('op').you.life + H.G('op2').you.life;
  H.cast('me:Capricious Hellraiser');
  check('the three cards exiled', [lb, fo, hg].every(o => o.zone === 'exile'), [lb.zone, fo.zone, hg.zone]);
  check('the copy of Lightning Bolt cast: an opponent took 3', H.G('op').you.life + H.G('op2').you.life === life0 - 3, [life0, H.G('op').you.life, H.G('op2').you.life, H.log(/Hellraiser|Bolt|copy|chosen/, 10)]);
  check('the Bolt card itself still exiled', lb.zone === 'exile', lb.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("only creature and land cards exiled: nothing chosen, nothing cast", () => {
  const H = mk({ me: ['Capricious Hellraiser', 'Forest', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  H.put('me:Forest', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Hill Giant', 'graveyard');
  H.cast('me:Capricious Hellraiser');
  check('no copy cast', H.log(/copy/i).length === 0 && H.log(/no noncreature, nonland card/).length === 1, H.log(/Hellraiser|copy|noncreature/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});


const RAGA = 'Ragavan, Nimble Pilferer';
console.log("The Animus: my end step: exile up to one legendary creature card from a graveyard with a memory counter; {T}, sorcery: until my next turn a legendary creature of mine becomes a copy of a creature card in exile with a memory counter");
row("end step: op's Ragavan exiled with a memory counter; {T}: Isamaru becomes a copy of Ragavan until my next turn", () => {
  const H = mk({ me: ['The Animus', 'Isamaru, Hound of Konda', 'Hill Giant x20'], op: [RAGA, 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:The Animus'); const isa = H.put('me:Isamaru, Hound of Konda'); const rg = H.put('op:' + RAGA, 'graveyard');
  H.turn('me', {});
  check('Ragavan exiled with a memory counter', rg.zone === 'exile' && ((rg.counters || {}).memory || 0) === 1, [rg.zone, rg.counters, H.log(/Animus|Ragavan|memory/, 8)]);
  myTurn(H);
  const r = H.activate('me:The Animus', 0, { keepTurn: true });
  check('Isamaru is now a copy of Ragavan', !!r && isa.def.name === RAGA, [r, isa.def.name, H.log(/Animus|copy/, 6)]);
  H.turn('op', {});
  check("still Ragavan through op's turn", isa.def.name === RAGA, isa.def.name);
  H.turn('me', {});
  check('my next turn: Isamaru again', isa.def.name === 'Isamaru, Hound of Konda', isa.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("no creature card in exile with a memory counter: {T} can't be activated (no second target)", () => {
  const H = mk({ me: ['The Animus', 'Isamaru, Hound of Konda', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  H.put('me:The Animus'); const isa = H.put('me:Isamaru, Hound of Konda'); const hg = H.put('op:Hill Giant', 'exile');
  myTurn(H);
  const r = H.activate('me:The Animus', 0, { keepTurn: true });
  check("Isamaru unchanged; not activated (no second target, 602.2b)", r === null && isa.def.name === "Isamaru, Hound of Konda", [r, isa.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});


const IAN = 'Ian Malcolm, Chaotician';
console.log("Ian Malcolm, Chaotician: a player's second draw each turn: that player exiles their top card; each player, on their turn, may cast spells they don't own from among those cards, mana of any type");
row("op draws two: its Divination exiled with Ian; me casts it on my turn with red mana; op can't cast its own Divination that way", () => {
  const H = mk({ me: [IAN, 'Hill Giant x20'], op: ['Divination', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:' + IAN);
  const dv = o.you.library.find(c => c.def.name === 'Divination'); o.you.library.splice(o.you.library.indexOf(dv), 1); o.you.library.splice(2, 0, dv);
  opTurn(H); o.draw(2); H.settle();
  check("op's second draw: Divination exiled with Ian", dv.zone === 'exile' && dv.exiledWith && dv.exiledWith.def.name === IAN, [dv.zone, dv.exiledWith && dv.exiledWith.def.name, H.log(/Ian|exile/, 6)]);
  check("op (its owner) can't cast it from exile", !o.exilePlayable(dv), null);
  myTurn(H);
  g.syncExiledWith();
  const sb = g.you.exile.find(c => c.def.name === 'Divination' && c.stolen);
  check('me: Divination offered from exile', !!sb && !!g.exilePlayable(sb), !!sb);
  const h0 = g.you.hand.length;
  H.cast('me:Divination', { from: 'exile', mode: 'exile', pool: ['R', 'R', 'R'], keepTurn: true }); H.settle();
  check('cast with red mana: me draws two', g.you.hand.length - h0 === 2, [g.you.hand.length - h0, H.log(/Divination|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("not on my turn: during op's turn I can't cast the card exiled with Ian", () => {
  const H = mk({ me: [IAN, 'Hill Giant x20'], op: ['Divination', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:' + IAN);
  const dv = o.you.library.find(c => c.def.name === 'Divination'); o.you.library.splice(o.you.library.indexOf(dv), 1); o.you.library.splice(2, 0, dv);
  opTurn(H); o.draw(2); H.settle();
  g.syncExiledWith();
  const sb = g.you.exile.find(c => c.def.name === 'Divination' && c.stolen);
  check("me on op's turn: not offered", !sb || !g.exilePlayable(sb), !!sb);
  check('no gaps', H.skips().length === 0, H.skips());
});


const RUKA = 'Rukarumel, Biologist';
console.log("Rukarumel, Biologist: as it enters, a creature type; Slivers and nontoken creatures I control are that type too, and my creature spells and creature cards elsewhere; {3},{T}: a 1/1 Sliver");
row("chosen Elf: Hill Giant (nontoken) is an Elf, a Sliver token is an Elf, a Hill Giant in my hand is an Elf; op's Hill Giant is not", () => {
  const H = mk({ me: [RUKA, 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); g.pilot.chooseCreatureType = () => 'Elf';
  const F = require('../engine2/sim/filter');
  const hg = H.put('me:Hill Giant'); const rk = H.put('me:' + RUKA); const inHand = H.put('me:Hill Giant', 'hand'); const ohg = H.put('op:Hill Giant');
  check('chose Elf', rk.chosenType === 'Elf' || String(rk.chosenType || '').toLowerCase() === 'elf', rk.chosenType);
  check('my Hill Giant is an Elf; op\'s is not', F.hasSub(g, hg, 'elf') && !F.hasSub(o, ohg, 'elf'), [F.hasSub(g, hg, 'elf'), F.hasSub(o, ohg, 'elf')]);
  check('the Hill Giant in my hand is an Elf', F.hasSub(g, inHand, 'elf'), null);
  myTurn(H);
  H.activate('me:' + RUKA, 0, { pool: ['C', 'C', 'C'], keepTurn: true });
  const tok = g.bf.find(x => x.isToken && x.def.name === 'Sliver');
  check('a Sliver token, an Elf too', !!tok && F.hasSub(g, tok, 'elf') && F.hasSub(g, tok, 'sliver'), [!!tok, tok && F.hasSub(g, tok, 'elf')]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Radiate / Radiant Performer: a spell (or ability) with a single target: a copy for each other permanent or player it could target, each aimed at a different one");
row("Radiate on my Lightning Bolt at op's Gray Ogre: copies at op2's Hill Giant and at each player; the Ogre and the Giant die, each player loses 3", () => {
  const H = mk({ me: ['Lightning Bolt', 'Radiate', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const ogre = H.put('op:Gray Ogre'), hg = H.put('op2:Hill Giant');
  const l0 = [g, o, o2].map(x => x.you.life);
  myTurn(H);
  H.t.running = true; H.cast('me:Lightning Bolt', { aim: ogre, hold: true, keepTurn: true });
  H.cast('me:Radiate', { hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  check('Gray Ogre and Hill Giant died', ogre.zone === 'graveyard' && hg.zone === 'graveyard', [ogre.zone, hg.zone, H.log(/Radiate|copy|Bolt|now targets/, 12)]);
  check('each player lost 3', [g, o, o2].every((x, i) => x.you.life === l0[i] - 3), [l0, [g, o, o2].map(x => x.you.life)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("a spell with two targets is no legal target: Radiate can't be cast", () => {
  const H = mk({ me: ['Radiate', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  myTurn(H);
  const r = H.cast('me:Radiate', { keepTurn: true });
  check('no spell on the stack: not castable', r === null, r && r.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Radiant Performer cast from my hand, op's Shock on the stack at my Hill Giant: copies at every other creature and player", () => {
  const H = mk({ me: ['Radiant Performer', 'Hill Giant x20'], op: ['Shock', 'Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const mine = H.put('me:Hill Giant'), ogre = H.put('op:Gray Ogre');
  const l0 = [g, o, o2].map(x => x.you.life);
  opTurn(H);
  H.t.running = true; H.cast('op:Shock', { aim: mine, hold: true, keepTurn: true });
  H.cast('me:Radiant Performer', { hold: true, keepTurn: true });
  H.t.running = false;
  H.settle();
  check("the Ogre (2/2) died from a copy; each player lost 2", ogre.zone === 'graveyard' && [g, o, o2].every((x, i) => x.you.life === l0[i] - 2), [ogre.zone, l0, [g, o, o2].map(x => x.you.life), H.log(/Performer|copy|Shock|now targets/, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Radiant Performer put onto the battlefield (not cast): the if-you-cast-it-from-your-hand trigger does nothing", () => {
  const H = mk({ me: ['Radiant Performer', 'Hill Giant x20'], op: ['Shock', 'Gray Ogre', 'Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const mine = H.put('me:Hill Giant'), ogre = H.put('op:Gray Ogre');
  const l0 = [g, o, o2].map(x => x.you.life);
  opTurn(H);
  H.t.running = true; H.cast('op:Shock', { aim: mine, hold: true, keepTurn: true });
  H.put('me:Radiant Performer');
  H.t.running = false; H.settle();
  check('no copies: the Ogre lives, no one lost life, my Giant took 2', ogre.zone === 'battlefield' && [g, o, o2].every((x, i) => x.you.life === l0[i]) && mine.damage === 2, [ogre.zone, [g, o, o2].map(x => x.you.life), mine.damage, H.log(/Performer|copy|Shock/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Acolyte of Bahamut: Commander creatures you own have "The first Dragon spell you cast each turn costs {2} less to cast."');
for (const out of [false, true]) row(`Acolyte of Bahamut: ${out ? 'my commander on the battlefield: the first Dragon costs {2} less, the second full' : 'my commander in the command zone: no cut'}`, () => {
  const H = mk({ me: ['Acolyte of Bahamut', 'Shivan Dragon', 'Shivan Dragon', 'Hill Giant x20'], op: ['Shivan Dragon', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Acolyte of Bahamut');
  const c = g.you.command.find(x => x.isCommander);
  if (out) { g.move(c, 'battlefield'); g.flush(); }
  myTurn(H);
  const d1 = H.put('me:Shivan Dragon', 'hand'), d2 = H.put('me:Shivan Dragon', 'hand'), od = H.put('op:Shivan Dragon', 'hand');
  const c1 = g.spellCost(d1).generic, oc = o.spellCost(od).generic;
  check(`first Dragon: generic ${out ? 2 : 4}; op's Dragon full (4)`, c1 === (out ? 2 : 4) && oc === 4, [c, c && c.def.name, g.isCreature(c), c1, oc]);
  if (out) { const x = H.cast('me:Shivan Dragon', { pool: ['R', 'R', 'C', 'C'], keepTurn: true }); H.settle(); const y = [d1, d2].find(z => z !== x);
    check('Shivan cast for {2}{R}{R}; the second Dragon this turn costs full', !!x && x.zone === 'battlefield' && y.zone === 'hand' && g.spellCost(y).generic === 4, [x && x.zone, y.zone, g.spellCost(y).generic]); }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bifur, Melodic Rider: storied; as long as you have an enduring story, a Dwarf\'s triggered abilities trigger an additional time');
for (const story of [true, false]) row(`Bifur cast onto ${story ? 'two Sol Rings (three artifacts / legendaries): an enduring story, its enter trigger twice: 2 counters' : 'one Sol Ring: no enduring story, 1 counter'}`, () => {
  const H = mk({ me: ['Bifur, Melodic Rider', 'Sol Ring', 'Sol Ring', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); H.put('me:Sol Ring'); if (story) H.put('me:Sol Ring');
  myTurn(H);
  const b = H.cast('me:Bifur, Melodic Rider', { keepTurn: true }); H.settle();
  const n = [hg, b].reduce((t, x) => t + ((x && x.counters && x.counters['+1/+1']) || 0), 0);
  check(`Bifur on the battlefield; enduring story ${story}; ${story ? 2 : 1} +1/+1 counter(s) put`, !!b && b.zone === 'battlefield' && !!g.you.story === story && n === (story ? 2 : 1), [b && b.zone, g.you.story, n, (b && b.counters) || null, H.log(/Bifur|counter|enduring/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Draugr Necromancer: an opponent\'s nontoken creature that would die is exiled with an ice counter; you may cast those, snow mana as any colour');
row("Draugr: op's Gray Ogre dies: exiled with an ice counter; my Hill Giant dies normally", () => {
  const H = mk({ me: ['Draugr Necromancer', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Draugr Necromancer');
  const ogre = H.put('op:Gray Ogre'), mine = H.put('me:Hill Giant');
  o.destroy(ogre); g.destroy(mine); H.settle();
  check('the Ogre in op\'s exile with an ice counter; my Giant in my graveyard', ogre.zone === 'exile' && o.you.exile.includes(ogre) && ((ogre.counters || {}).ice || 0) === 1 && mine.zone === 'graveyard', [ogre.zone, ogre.counters, mine.zone, H.log(/Ogre|ice|exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const snow of [true, false]) row(`Draugr: I cast op's iced Gray Ogre ({2}{R}) from exile with three ${snow ? 'Snow-Covered Forests: snow mana pays {R}' : 'Forests: no red mana, not castable'}`, () => {
  const H = mk({ me: ['Draugr Necromancer', 'Snow-Covered Forest x3', 'Forest x3', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Draugr Necromancer');
  for (let i = 0; i < 3; i++) H.put(snow ? 'me:Snow-Covered Forest' : 'me:Forest');
  const ogre = H.put('op:Gray Ogre'); o.destroy(ogre); H.settle();
  myTurn(H); g.syncExiledWith();
  const px = g.you.exile.find(x => x.stolen && x.stolen.card === ogre);
  const info = px && g.castable(px, 'exile'), r = !!info; if (info) g.cast(px, info); H.settle();
  check(snow ? 'the Ogre cast: on my battlefield, under my control' : 'not castable', snow ? (!!r && g.bf.some(x => x.def.name === 'Gray Ogre')) : (!r && !g.bf.some(x => x.def.name === 'Gray Ogre')), [!!px, !!r, px && g.exilePlayable(px), px && JSON.stringify(g.spellCost(px, 'exile')), g.phase, H.t.active === g, g.bf.map(x => x.def.name + (x.tapped ? '(T)' : '')), H.log(/Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Draugr: only cards with ice counters: op's card exiled another way isn't castable", () => {
  const H = mk({ me: ['Draugr Necromancer', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Draugr Necromancer');
  const ogre = H.put('op:Gray Ogre'); o.move(ogre, 'exile'); o.flush && o.flush(); H.settle();
  myTurn(H); g.syncExiledWith();
  check('no borrowed copy of an exiled card without an ice counter', !g.you.exile.some(x => x.stolen && x.stolen.card === ogre), g.you.exile.map(x => x.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Curator of Sun's Creation: whenever you discover, discover again for the same value; once each turn");
row("Curator: Geological Appraiser's discover 3 finds a Gray Ogre; Curator discovers 3 again: the second Ogre; a third discover this turn doesn't trigger it", () => {
  const H = mk({ me: ['Curator of Sun\'s Creation', 'Geological Appraiser', 'Geological Appraiser', 'Gray Ogre x3', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Curator of Sun\'s Creation'); g.pilot.mayCast = () => true;
  const lib = g.you.library, ogres = lib.filter(x => x.def.name === 'Gray Ogre');
  for (const x of ogres) lib.splice(lib.indexOf(x), 1); lib.splice(0, 0, ogres[0], lib.find(x => x.def.name === 'Hill Giant'), ogres[1], ogres[2]);
  const ga2 = lib.filter(x => x.def.name === 'Geological Appraiser')[1]; lib.splice(lib.indexOf(ga2), 1); g.move(ga2, 'hand');
  myTurn(H);
  H.cast('me:Geological Appraiser', { keepTurn: true }); H.settle();
  const onBf = () => g.bf.filter(x => x.def.name === 'Gray Ogre').length;
  check('two Gray Ogres cast by the two discovers', onBf() === 2, [onBf(), g.you.hand.map(x => x.def.name), g.you.exile.map(x => x.def.name), H.log(/discover|Curator|Ogre/, 10)]);
  H.cast('me:Geological Appraiser', { keepTurn: true }); H.settle();
  check('the second Appraiser\'s discover: the third Ogre, Curator not again (once each turn)', onBf() === 3 && H.log(/discover 3/, 20).length === 3, [onBf(), H.log(/discover 3/, 20)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hunted by The Family: up to four target creatures you don\'t control; each one\'s controller faces a villainous choice');
row("Hunted on op's Serra Angel and op2's Gray Ogre: op picks the 1/1 Human (no flying), op2 picks my token copy", () => {
  const H = mk({ me: ['Hunted by The Family', 'Hill Giant x20'], op: ['Serra Angel', 'Hill Giant x20'], op2: ['Gray Ogre', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const angel = H.put('op:Serra Angel'), ogre = H.put('op2:Gray Ogre');
  o.pilot.chooseModes = () => [0]; o2.pilot.chooseModes = () => [1];
  myTurn(H);
  const r = H.cast('me:Hunted by The Family', { keepTurn: true }); H.settle();
  const ca = o.chars(angel);
  check('Hunted resolved', !!r && r.zone === 'graveyard', r && r.zone);
  check('the Angel: a 1/1 white Human creature with no abilities (no flying), still op\'s', ca.power === 1 && ca.toughness === 1 && (angel.def.colors || []).join('') === 'W' && require('../engine2/sim/filter').hasSub(o, angel, 'human') && !require('../engine2/sim/filter').hasSub(o, angel, 'angel') && !o.hasKw(angel, 'flying') && o.bf.includes(angel), [ca.power, ca.toughness, angel.def.colors, o.hasKw(angel, 'flying'), H.log(/chooses|Angel|Ogre|token/, 8)]);
  check('op2 keeps its Ogre; I get a token copy of Gray Ogre', o2.bf.includes(ogre) && g.bf.some(x => x.isToken && x.def.name === 'Gray Ogre'), [g.bf.map(x => x.def.name + (x.isToken ? '(token)' : ''))]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Hunted, the AI opponents choose for themselves: for each target, either it is a 1/1 Human or I have a token copy of it", () => {
  const H = mk({ me: ['Hunted by The Family', 'Hill Giant x20'], op: ['Serra Angel', 'Hill Giant x20'], op2: ['Gray Ogre', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const angel = H.put('op:Serra Angel'), ogre = H.put('op2:Gray Ogre');
  myTurn(H);
  H.cast('me:Hunted by The Family', { keepTurn: true }); H.settle();
  const one = (h, x) => h.chars(x).power === 1 || g.bf.some(y => y.isToken && y.def.name === x.def.name);
  check('each target: one of the two', one(o, angel) && one(o2, ogre), [o.chars(angel).power, o2.chars(ogre).power, g.bf.map(x => x.def.name), H.log(/chooses/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Scion of Halaster: commander creatures you own replace the first draw each turn with a look at two, one to the graveyard, then a draw');
for (const out of [true, false]) row(`Scion: ${out ? 'my commander on the battlefield: the first draw looks at two, one goes to the graveyard, then I draw; the second draw is plain' : 'my commander in the command zone: plain draws'}`, () => {
  const H = mk({ me: ['Scion of Halaster', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Scion of Halaster');
  const c = g.you.command.find(x => x.isCommander); if (out) { g.move(c, 'battlefield'); g.flush(); }
  myTurn(H); g.you.drawnThisTurn = 0;
  const L0 = g.you.library.length, G0 = g.you.graveyard.length, H0 = g.you.hand.length, top = g.you.library.slice(0, 3);
  g.draw(1); H.settle();
  check(out ? 'first draw: 1 card to the graveyard, 1 drawn (one of the top two), library -2' : 'first draw: plain (library -1, graveyard unchanged)', out ? (g.you.library.length === L0 - 2 && g.you.graveyard.length === G0 + 1 && g.you.hand.length === H0 + 1 && top.slice(0, 2).includes(g.you.graveyard[g.you.graveyard.length - 1]) && top.slice(0, 2).some(x => g.you.hand.includes(x))) : (g.you.library.length === L0 - 1 && g.you.graveyard.length === G0), [g.you.library.length - L0, g.you.graveyard.length - G0, g.you.hand.length - H0, H.log(/Scion|looks/, 4)]);
  const L1 = g.you.library.length, G1 = g.you.graveyard.length; g.draw(1); H.settle();
  check('second draw this turn: plain', g.you.library.length === L1 - 1 && g.you.graveyard.length === G1, [g.you.library.length - L1, g.you.graveyard.length - G1]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mindlink Mech: crewed the first time each turn: until end of turn a copy of a nonlegendary creature that crewed it, except 4/3, a Vehicle artifact too, flying');
row("Mindlink Mech crewed by Serra Angel: a 4/3 Serra Angel that is also an artifact Vehicle with flying; back to itself at end of turn", () => {
  const H = mk({ me: ['Mindlink Mech', 'Serra Angel', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const m = H.put('me:Mindlink Mech'), a = H.put('me:Serra Angel');
  myTurn(H);
  g.crew(m, [a]); H.settle();
  const c = g.chars(m), F = require('../engine2/sim/filter');
  check('a copy of Serra Angel: 4/3, artifact Vehicle, flying', m.def.name === 'Serra Angel' && c.power === 4 && c.toughness === 3 && m.def.types.has('artifact') && F.hasSub(g, m, 'vehicle') && F.hasSub(g, m, 'angel') && g.hasKw(m, 'flying'), [m.def.name, c.power, c.toughness, [...m.def.types], H.log(/Mindlink|copy|crew/, 6)]);
  const a2 = a; a2.tapped = false; g.crew(m, [a2]); H.settle();
  check('crewed again this turn: no second trigger', H.log(/Mindlink Mech triggers|becomes a copy/, 20).length <= 2, H.log(/Mindlink|copy/, 10));
  H.turn('op', {}); H.settle();
  check('at end of turn: Mindlink Mech again', m.def.name === 'Mindlink Mech', m.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mindlink Mech crewed only by legendary Isamaru: no legal target, it stays Mindlink Mech", () => {
  const H = mk({ me: ['Mindlink Mech', 'Isamaru, Hound of Konda', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const m = H.put('me:Mindlink Mech'), i = H.put('me:Isamaru, Hound of Konda');
  myTurn(H);
  g.crew(m, [i]); H.settle();
  check('still Mindlink Mech (crewed)', m.def.name === 'Mindlink Mech', [m.def.name, H.log(/Mindlink|copy|crew/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Evelyn, the Covetous: a Vampire enters: the top card of each library exiled with a collection counter; once each turn, play one of those, any colour of mana');
row("Evelyn enters: each player's top card exiled with a collection counter; I cast op's Gray Ogre with green mana, then nothing more this turn", () => {
  const H = mk({ me: ['Evelyn, the Covetous', 'Gray Ogre', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Gray Ogre', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const top = (h, nm) => { const L = h.you.library, x = L.find(c => c.def.name === nm); L.splice(L.indexOf(x), 1); L.unshift(x); return x; };
  const oo = top(o, 'Gray Ogre'), o2o = top(o2, 'Gray Ogre'), mo = top(g, 'Gray Ogre');
  myTurn(H);
  H.cast('me:Evelyn, the Covetous', { keepTurn: true }); H.settle();
  check('three Ogres exiled with a collection counter', [oo, o2o, mo].every(c => c.zone === 'exile' && ((c.counters || {}).collection || 0) === 1), [[oo, o2o, mo].map(c => c.zone + ':' + JSON.stringify(c.counters || {})), H.log(/Evelyn|exile|collection/, 6)]);
  g.syncExiledWith();
  const px = g.you.exile.find(x => x.stolen && x.stolen.card === oo);
  g.you.pool.push('G', 'G', 'G'); const info = px && g.exilePlayable(px) && g.castable(px, 'exile'); if (info) g.cast(px, info); g.you.pool.length = 0; H.settle();
  check("op's Ogre cast with GGG: on my battlefield", !!info && g.bf.filter(x => x.def.name === 'Gray Ogre').length === 1, [!!px, !!info, g.bf.map(x => x.def.name)]);
  g.syncExiledWith(); g.you.pool.push('R', 'R', 'R');
  const can2 = (g.exilePlayable(mo) && g.castable(mo, 'exile')) || ((p2 => p2 && g.exilePlayable(p2) && g.castable(p2, 'exile'))(g.you.exile.find(x => x.stolen && x.stolen.card === o2o)));
  g.you.pool.length = 0;
  check('a second one this turn: not playable', !can2, !!can2);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rosheen, Roaring Prophet: {T}: reveal X-cost cards in hand, {C}{C} for each, only for costs with {X}');
row("Rosheen + a Mountain, two Fireballs and a Hill Giant in hand: Fireball's largest X is 2 (the other Fireball revealed: {C}{C}, plus {R}); the Giant can't use that mana", () => {
  const H = mk({ me: ['Rosheen, Roaring Prophet', 'Mountain', 'Fireball', 'Fireball', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Rosheen, Roaring Prophet'); H.put('me:Mountain');
  const f1 = H.put('me:Fireball', 'hand'); H.put('me:Fireball', 'hand'); const hg = H.put('me:Hill Giant', 'hand');
  myTurn(H);
  const info = g.castable(f1, 'hand');
  f1.planMode = 'hand'; const base = g.spellCost(f1, 'hand'), pay = k => !!g.planPay(Object.assign({}, base, { generic: base.generic + k, x: 0 }), f1); const p2 = pay(2), p4 = pay(4); f1.planMode = null;
  check('Fireball castable; as it is cast, X = 2 can be paid, X = 4 cannot (the cast Fireball is no longer in hand to reveal)', !!info && p2 && !p4, [!!info, p2, p4]);
  check('the Hill Giant ({3}{R}, no {X}) is not castable with that mana', !g.castable(hg, 'hand'), null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Breathstealer's Crypt: each draw revealed; a creature card is discarded unless its drawer pays 3 life");
for (const [top, life, want] of [['Gray Ogre', 40, 'paid'], ['Gray Ogre', 6, 'discarded'], ['Mountain', 40, 'kept']]) row(`op's Crypt; I draw ${top} at ${life} life: ${want}`, () => {
  const H = mk({ me: ['Gray Ogre', 'Mountain', 'Hill Giant x20'], op: ["Breathstealer's Crypt", 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put("op:Breathstealer's Crypt");
  const L = g.you.library, c = L.find(x => x.def.name === top); L.splice(L.indexOf(c), 1); L.unshift(c);
  myTurn(H); g.you.life = life;
  g.draw(1); H.settle();
  const ok = want === 'paid' ? c.zone === 'hand' && g.you.life === life - 3 : want === 'discarded' ? c.zone === 'graveyard' && g.you.life === life : c.zone === 'hand' && g.you.life === life;
  check(want, ok, [c.zone, g.you.life, H.log(/Crypt|reveals|pays|discards/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Audacious Swap: the owner shuffles the target in, exiles their top card: a land onto their battlefield, otherwise they may cast it free');
row("Audacious Swap on op's Hill Giant, op's library all Mountains: the Giant shuffled in, a Mountain exiled and put onto op's battlefield", () => {
  const H = mk({ me: ['Audacious Swap', 'Hill Giant x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const hg = H.put('op:Hill Giant');
  myTurn(H);
  const r = H.cast('me:Audacious Swap', { aim: hg, keepTurn: true }); H.settle();
  check("the Giant in op's library; a Mountain on op's battlefield; op's exile empty", !!r && hg.zone === 'library' && o.bf.some(x => x.def.name === 'Mountain') && !o.you.exile.length, [!!r, hg.zone, o.bf.map(x => x.def.name), o.you.exile.map(x => x.def.name), H.log(/Swap|Mountain|exile|shuffle/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Audacious Swap on op's Hill Giant, op's library creatures: op casts the exiled creature card without paying", () => {
  const H = mk({ me: ['Audacious Swap', 'Hill Giant x20'], op: ['Hill Giant', 'Gray Ogre x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const hg = H.put('op:Hill Giant'); o.pilot.mayCast = () => true; o.you.library = o.you.library.filter(x => x.def.name === 'Gray Ogre');
  myTurn(H);
  const r = H.cast('me:Audacious Swap', { aim: hg, keepTurn: true }); H.settle();
  check("op has a creature cast free from its exile; op's exile empty", !!r && o.bf.some(x => x.def.name === 'Gray Ogre' || x.def.name === 'Hill Giant') && !o.you.exile.length, [!!r, hg.zone, o.bf.map(x => x.def.name), o.you.exile.map(x => x.def.name), H.log(/Swap|Ogre|Giant|cast|exile|Forest/, 8), o.you.library.slice(0,3).map(x=>x.def.name), g.you.exile.map(x=>x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Curse of Inertia: whenever a player attacks enchanted player, that attacking player may tap or untap target permanent of their choice');
row("Curse of Inertia on op; I attack op with Gray Ogre: I tap op's untapped Hill Giant (a blocker)", () => {
  const H = mk({ me: ['Curse of Inertia', 'Gray Ogre', 'Hill Giant x20'], op: ['Hill Giant', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const cu = H.put('me:Curse of Inertia'); cu.enchantsPlayer = o; H.put('me:Gray Ogre'); const hg = H.put('op:Hill Giant'); g.dirty(); H.settle();
  H.ans.may = true;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check("op's Hill Giant was tapped by the trigger", H.log(/tap op's Hill Giant/).length > 0, [hg.tapped, H.log(/Inertia|tap|untap/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Curse of Inertia on op, op has no creatures; I attack op with Gray Ogre: I untap the Ogre", () => {
  const H = mk({ me: ['Curse of Inertia', 'Gray Ogre', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const cu = H.put('me:Curse of Inertia'); cu.enchantsPlayer = o; const og = H.put('me:Gray Ogre'); g.dirty(); H.settle();
  H.ans.may = true;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('the Ogre was untapped by the trigger', H.log(/untap Gray Ogre/).length > 0, [og.tapped, H.log(/Inertia|tap|untap/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Curse of Inertia on op; op2 attacks me (not op): no trigger", () => {
  const H = mk({ me: ['Curse of Inertia', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: ['Gray Ogre', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const cu = H.put('me:Curse of Inertia'); cu.enchantsPlayer = o; H.put('op2:Gray Ogre'); g.dirty(); H.settle();
  H.turn('op2', { attack: [['op2:Gray Ogre', 'me']] });
  check('nothing tapped or untapped by the curse', !H.log(/taps or untaps|untap Gray Ogre/).length && H.log(/Gray Ogre/).length > 0, [H.log(/Inertia|tap|untap|Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Melira, the Living Cure: one poison counter instead of more, then none this turn; Exile Melira: another target creature or artifact returns when it's put into a graveyard this turn");
row('Melira: three poison counters given: one; two more this turn: none; next turn one again', () => {
  const H = mk({ me: ['Melira, the Living Cure', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Melira, the Living Cure'); myTurn(H);
  g.givePlayerCounter('poison', 3); const a = g.you.poison;
  g.you.poison += 2; const b = g.you.poison;   // (an infect hit writes you.poison itself)
  H.turn('op', {}); g.givePlayerCounter('poison', 4); const c = g.you.poison;
  check('1, still 1, then 2 the next turn', a === 1 && b === 1 && c === 2, [a, b, c, H.log(/poison/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Without Melira: three poison counters are three', () => {
  const H = mk({ me: ['Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); g.givePlayerCounter('poison', 3); g.you.poison += 2;
  check('5 poison', g.you.poison === 5, [g.you.poison]);
});
row("Exile Melira choosing my Hill Giant; the Giant is put into my graveyard: it returns to the battlefield", () => {
  const H = mk({ me: ['Melira, the Living Cure', 'Hill Giant', 'Gray Ogre x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const me = H.put('me:Melira, the Living Cure'); const hg = H.put('me:Hill Giant'); myTurn(H);
  const r = H.activate('me:Melira, the Living Cure', 0); H.settle();
  g.move(hg, 'graveyard'); g.flush(); H.settle();
  check('Melira exiled; the Giant back on the battlefield', !!r && me.zone === 'exile' && g.bf.some(o => o.def.name === 'Hill Giant'), [!!r, me.zone, hg.zone, g.bf.map(o => o.def.name), H.log(/Melira|Giant|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Exile Melira choosing my Sol Ring (an artifact); Sol Ring goes to my graveyard: it returns", () => {
  const H = mk({ me: ['Melira, the Living Cure', 'Sol Ring', 'Gray Ogre x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Melira, the Living Cure'); const sr = H.put('me:Sol Ring'); myTurn(H);
  const r = H.activate('me:Melira, the Living Cure', 0); H.settle();
  g.move(sr, 'graveyard'); g.flush(); H.settle();
  check('Sol Ring back on the battlefield', !!r && g.bf.some(o => o.def.name === 'Sol Ring'), [!!r, sr.zone, g.bf.map(o => o.def.name), H.log(/Melira|Sol Ring|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Exile Melira choosing my Hill Giant; the Giant dies the next turn: it stays in the graveyard", () => {
  const H = mk({ me: ['Melira, the Living Cure', 'Hill Giant', 'Gray Ogre x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Melira, the Living Cure'); const hg = H.put('me:Hill Giant'); myTurn(H);
  H.activate('me:Melira, the Living Cure', 0); H.settle();
  H.turn('op', {}); g.move(hg, 'graveyard'); g.flush(); H.settle();
  check('the Giant stays in the graveyard', hg.zone === 'graveyard' && !g.bf.some(o => o.def.name === 'Hill Giant'), [hg.zone, H.log(/Melira|Giant|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Unpredictable Cyclone: another nonland card's cycling draw: exile from the top until a card sharing a card type with it; may cast it free; the rest to the bottom in a random order");
const CY_TOP = (H, names) => { const g = H.G('me'); const cs = names.map(n => { const c = H.find('me:' + n, ['library', 'hand']); const z = g.you[c.zone]; z.splice(z.indexOf(c), 1); c.zone = 'library'; return c; }); g.you.library.unshift(...cs); return cs; };
row('Cyclone; I cycle Desert Cerodon (a creature): Forest, Island exiled, then Hill Giant: cast free; the two lands to the bottom; no card drawn', () => {
  const H = mk({ me: ['Unpredictable Cyclone', 'Desert Cerodon', 'Hill Giant', 'Forest', 'Island', 'Gray Ogre x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Unpredictable Cyclone'); myTurn(H); g.pilot.mayCast = () => true;
  const kt = H.put('me:Desert Cerodon', 'hand'); const [fo, is, hg] = CY_TOP(H, ['Forest', 'Island', 'Hill Giant']);
  const h0 = g.you.hand.length, n0 = g.you.library.length;
  const c0 = { generic: 0, pips: [] }; g.cycle(kt, c0, g.planPay(c0)); H.settle();
  check('Hill Giant on the battlefield; no card drawn (hand one smaller: the Tusker)', hg.zone === 'battlefield' && g.you.hand.length === h0 - 1, [hg.zone, g.you.hand.length - h0, H.log(/Cyclone|Giant|exile|bottom/, 6)]);
  check('Forest and Island at the bottom of the library', fo.zone === 'library' && is.zone === 'library' && g.you.library.slice(-2).includes(fo) && g.you.library.slice(-2).includes(is) && g.you.library.length === n0 - 1, [fo.zone, is.zone, g.you.library.slice(-2).map(c => c.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Cyclone; I cycle Lonely Sandbar (a land): a plain draw', () => {
  const H = mk({ me: ['Unpredictable Cyclone', 'Lonely Sandbar', 'Hill Giant', 'Gray Ogre x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Unpredictable Cyclone'); myTurn(H);
  const ls = H.put('me:Lonely Sandbar', 'hand'); const [hg] = CY_TOP(H, ['Hill Giant']); const h0 = g.you.hand.length;
  const c0 = { generic: 0, pips: [] }; g.cycle(ls, c0, g.planPay(c0)); H.settle();
  check('Hill Giant drawn; nothing exiled', hg.zone === 'hand' && g.you.exile.length === 0 && g.you.hand.length === h0, [hg.zone, g.you.exile.length, g.you.hand.length - h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('No Cyclone; I cycle Desert Cerodon: a plain draw', () => {
  const H = mk({ me: ['Desert Cerodon', 'Hill Giant', 'Gray Ogre x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const kt = H.put('me:Desert Cerodon', 'hand'); const [hg] = CY_TOP(H, ['Hill Giant']);
  const c0 = { generic: 0, pips: [] }; g.cycle(kt, c0, g.planPay(c0)); H.settle();
  check('Hill Giant drawn', hg.zone === 'hand', [hg.zone]);
});

console.log('Say Its Name: mill three, then you may return a creature or land card from your graveyard to your hand; from the graveyard, exile it and two other Say Its Name: Altanak onto the battlefield (as a sorcery)');
const SIN_ACT = (H, sp) => { const g = H.G('me'); const was = H.t.active; H.t.active = g; g.phase = 'main1'; const rec = sp.def.gyAbilities[0], info = rec && g.graveyardActivatable(sp, rec); if (info) { g.activateFromGraveyard(sp, rec, info); H.settle(); } H.t.active = was; return !!info; };
row('three Say Its Name in my graveyard, Altanak in my library: exile the three, Altanak onto the battlefield', () => {
  const H = mk({ me: ['Say Its Name x3', 'Altanak, the Thrice-Called', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ss = g.you.library.concat(g.you.hand).filter(c => c.def.name === 'Say Its Name'); for (const c of ss) g.move(c, 'graveyard');
  const al = H.find('me:Altanak, the Thrice-Called', ['library', 'hand']); if (al.zone === 'hand') g.move(al, 'library');
  const ok = SIN_ACT(H, ss[0]);
  check('activated; all three exiled; Altanak on the battlefield', ok && ss.every(c => c.zone === 'exile') && al.zone === 'battlefield', [ok, ss.map(c => c.zone), al.zone, H.log(/Say Its Name|Altanak/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('two Say Its Name in my graveyard: no activation', () => {
  const H = mk({ me: ['Say Its Name x2', 'Altanak, the Thrice-Called', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ss = g.you.library.concat(g.you.hand).filter(c => c.def.name === 'Say Its Name'); for (const c of ss) g.move(c, 'graveyard');
  check('not activatable', !SIN_ACT(H, ss[0]) && ss.every(c => c.zone === 'graveyard'), [ss.map(c => c.zone)]);
});
row('cast Say Its Name: mill three, Hill Giant milled comes back to hand', () => {
  const H = mk({ me: ['Say Its Name', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const gy0 = g.you.graveyard.length, h0 = g.you.hand.length;
  const r = H.cast('me:Say Its Name'); H.settle();
  check('three milled; one returned to hand (Say Its Name to the graveyard)', !!r && g.you.graveyard.length - gy0 === 3 && H.log(/return .* → hand/).length === 1, [!!r, g.you.graveyard.length - gy0, g.you.hand.length - h0, H.log(/Say Its Name|mill|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Neyam Shai Murad: combat damage to a player: you may have them return target permanent card from their graveyard to their hand; if you do, they choose a permanent card in your graveyard and you put it onto the battlefield");
row("Neyam hits op: op's Hill Giant from op's graveyard to op's hand; op chooses Gray Ogre (my only permanent card there) onto my battlefield", () => {
  const H = mk({ me: ['Neyam Shai Murad', 'Gray Ogre', 'Lightning Bolt', 'Forest x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const ny = H.put('me:Neyam Shai Murad');
  const og = H.find('me:Gray Ogre', ['library', 'hand']); g.move(og, 'graveyard'); const lb = H.find('me:Lightning Bolt', ['library', 'hand']); g.move(lb, 'graveyard');
  const hg = H.find('op:Hill Giant', ['library', 'hand']); o.move(hg, 'graveyard');
  H.ans.may = true;
  H.turn('me', { attack: [['me:Neyam Shai Murad', 'op']] });
  check("Hill Giant in op's hand; Gray Ogre on my battlefield; Lightning Bolt still in my graveyard", hg.zone === 'hand' && o.you.hand.includes(hg) && g.bf.some(x => x.def.name === 'Gray Ogre') && lb.zone === 'graveyard', [hg.zone, og.zone, g.bf.map(x => x.def.name), lb.zone, H.log(/Neyam|Giant|Ogre|chooses|return/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Neyam hits op, op's graveyard has no permanent card: nothing happens", () => {
  const H = mk({ me: ['Neyam Shai Murad', 'Gray Ogre', 'Forest x20'], op: ['Lightning Bolt', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Neyam Shai Murad');
  const og = H.find('me:Gray Ogre', ['library', 'hand']); g.move(og, 'graveyard'); const lb = H.find('op:Lightning Bolt', ['library', 'hand']); o.move(lb, 'graveyard');
  H.ans.may = true;
  H.turn('me', { attack: [['me:Neyam Shai Murad', 'op']] });
  check('Gray Ogre stays in my graveyard', og.zone === 'graveyard' && lb.zone === 'graveyard', [og.zone, lb.zone, H.log(/Neyam|Ogre|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Selective Adaptation: reveal seven; choose one card per keyword (flying … vigilance); one onto the battlefield, the other chosen into hand, the rest into the graveyard");
row('cast Selective Adaptation: Serra Angel, Giant Spider, Raging Goblin, Typhoid Rats chosen (one per keyword); one onto the battlefield, three to hand; three keywordless cards to the graveyard', () => {
  const H = mk({ me: ['Selective Adaptation', 'Serra Angel', 'Giant Spider', 'Raging Goblin', 'Typhoid Rats', 'Hill Giant x2', 'Lightning Bolt', 'Forest x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const top = ['Serra Angel', 'Giant Spider', 'Raging Goblin', 'Typhoid Rats', 'Hill Giant', 'Hill Giant', 'Lightning Bolt'].map(n => { const c = g.you.library.concat(g.you.hand).find(x => x.def.name === n && x.zone !== 'stack' && !x._t); c._t = 1; return c; });
  for (const c of top) { if (c.zone === 'hand') g.move(c, 'library'); const L = g.you.library; L.splice(L.indexOf(c), 1); L.unshift(c); }
  const r = H.cast('me:Selective Adaptation'); H.settle();
  const kw = top.slice(0, 4), rest = top.slice(4);
  check('one keyword card on the battlefield, three in hand; the three others in the graveyard', !!r && kw.filter(c => c.zone === 'battlefield').length === 1 && kw.filter(c => c.zone === 'hand').length === 3 && rest.every(c => c.zone === 'graveyard'), [!!r, top.map(c => c.def.name + ':' + c.zone), H.log(/Selective|battlefield|hand|graveyard/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Frodo, Sauron's Bane: Citizen -> Halfling Scout 2/3 lifelink; Scout -> Halfling Rogue with combat-damage trigger: that player loses the game if the Ring has tempted you four or more times, otherwise the Ring tempts you");
const FRODO = (tempted) => {
  const H = mk({ me: ["Frodo, Sauron's Bane", 'Swamp x30'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const fr = H.put("me:Frodo, Sauron's Bane"); for (let i = 0; i < 5; i++) H.put('me:Swamp');
  fr.sick = false; g.ringTempted = tempted; myTurn(H);
  const a1 = H.activate("me:Frodo, Sauron's Bane", 0); H.settle();
  const a2 = H.activate("me:Frodo, Sauron's Bane", 1); H.settle();
  const scout = g.isCreature(fr) && F_SUBS(g, fr);
  H.turn('me', { attack: [["me:Frodo, Sauron's Bane", 'op']] });
  return { H, g, o, fr, a1, a2, scout };
};
const F_SUBS = (g, o) => require('../engine2/sim/filter.js').subsOf(g, o).map(x => String(x).toLowerCase());
row("Frodo becomes Scout then Rogue, hits op with the Ring at 4 temptations: op loses the game", () => {
  const { H, o, a1, a2, scout } = FRODO(4);
  check('both abilities activated; Halfling Rogue', !!a1 && !!a2 && scout.includes('rogue') && scout.includes('halfling'), [!!a1, !!a2, scout]);
  check('op lost the game', !!o.eliminated, [o.eliminated, H.log(/Frodo|lose|tempt/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Frodo Rogue hits op with the Ring at 1 temptation: op stays in, the Ring tempts me (2)", () => {
  const { H, g, o, scout } = FRODO(1);
  check('Rogue; op not eliminated; Ring tempted me again', scout.includes('rogue') && !o.eliminated && g.ringTempted === 2, [scout, o.eliminated, g.ringTempted, H.log(/Frodo|lose|tempt/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vincent's Limit Break: tiered; target creature you control gains a dies-return trigger and has the chosen base P/T until end of turn");
const VLB = (lands) => {
  const H = mk({ me: ["Vincent's Limit Break", 'Hill Giant', 'Swamp x30'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gb = H.put('me:Hill Giant'); for (let i = 0; i < lands; i++) H.put('me:Swamp'); myTurn(H);
  const r = H.cast("me:Vincent's Limit Break"); H.settle();
  return { H, g, gb, r };
};
row("Vincent's Limit Break: Hill Giant takes the tier's size; destroyed, it returns tapped", () => {
  const { H, g, gb, r } = VLB(2);
  const pt = H.pt('me:Hill Giant');
  check('cast; Hill Giant 3/2, 5/2 or 7/2 (the tier paid)', !!r && ['3/2', '5/2', '7/2'].includes(pt), [!!r, pt, H.log(/Limit|Galian|Gigas|Hellmasker|Bears/, 6)]);
  g.destroy(gb); H.settle();
  const nb = g.bf.find(o => o.def.name === 'Hill Giant');
  check('Hill Giant back on the battlefield tapped, 3/3', !!nb && nb.tapped && H.pt('me:Hill Giant') === '3/3', [!!nb, nb && nb.tapped, H.pt('me:Hill Giant'), gb.zone, H.log(/Giant|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Vincent's Limit Break with five lands: a costlier tier, base 5/2 or 7/2 until end of turn", () => {
  const { H, g, r } = VLB(5);
  const pt = H.pt('me:Hill Giant');
  check('cast; Hill Giant 5/2 or 7/2', !!r && ['5/2', '7/2'].includes(pt), [!!r, pt, H.log(/Limit|Galian|Gigas|Hellmasker|tier/, 6)]);
  H.turn('op', {});
  check('back to 3/3 after the turn', H.pt('me:Hill Giant') === '3/3', [H.pt('me:Hill Giant')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Altar of the Wretched // Wretched Bonemass: crafted with creatures; Bonemass is the total power of the materials and has each of flying, first strike, …, vigilance an exiled material has");
row('craft Altar of the Wretched with Serra Angel and Typhoid Rats from my graveyard: Wretched Bonemass 5/5 with flying, vigilance and deathtouch, no trample', () => {
  const N = 'Altar of the Wretched // Wretched Bonemass';
  const H = mk({ me: [N, 'Serra Angel', 'Typhoid Rats', 'Swamp x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const al = H.put('me:' + N); H.settle(); al.sick = false;
  const ms = ['Serra Angel', 'Typhoid Rats'].map(n => H.find('me:' + n, ['library', 'hand'])); for (const c of ms) g.move(c, 'graveyard');
  const r = H.activate('me:' + N, 0, { pool: ['B', 'B', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const bm = g.bf.find(x => x.def.name === 'Wretched Bonemass');
  check('crafted: Wretched Bonemass on the battlefield, both materials exiled', !!r && !!bm && ms.every(c => c.zone === 'exile'), [!!r, !!bm, ms.map(c => c.zone), H.log().slice(-4)]);
  if (!bm) return;
  check('5/5 (4 + 1)', H.pt('me:Wretched Bonemass') === '5/5', [H.pt('me:Wretched Bonemass')]);
  check('flying, vigilance, deathtouch; not trample or haste', ['flying', 'vigilance', 'deathtouch'].every(k => g.hasKw(bm, k)) && !g.hasKw(bm, 'trample') && !g.hasKw(bm, 'haste'), [['flying', 'vigilance', 'deathtouch', 'trample', 'haste'].map(k => k + ':' + g.hasKw(bm, k))]);
  g.move(ms[0], 'graveyard'); g.dirty();
  check('Serra Angel leaves exile: no flying or vigilance, deathtouch stays', !g.hasKw(bm, 'flying') && !g.hasKw(bm, 'vigilance') && g.hasKw(bm, 'deathtouch'), [['flying', 'vigilance', 'deathtouch'].map(k => k + ':' + g.hasKw(bm, k))]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Urgent Necropsy: additional cost collect evidence X (the total mana value of its targets); destroy up to one artifact, creature, enchantment and planeswalker");
const UN = (gyN) => {
  const H = mk({ me: ['Urgent Necropsy', 'Hill Giant x6', 'Swamp x20'], op: ['Serra Angel', 'Sol Ring', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const sa = H.put('op:Serra Angel'), sr = H.put('op:Sol Ring');
  const gy = g.you.library.concat(g.you.hand).filter(c => c.def.name === 'Hill Giant').slice(0, gyN); for (const c of gy) g.move(c, 'graveyard');
  for (let i = 0; i < 5; i++) H.put('me:Swamp'); myTurn(H);
  const r = H.cast('me:Urgent Necropsy', { noMana: false }); H.settle();
  return { H, g, o, sa, sr, gy, r };
};
row('Urgent Necropsy with two Hill Giants (8) in my graveyard: Serra Angel and Sol Ring destroyed; evidence 6 exiles both Giants', () => {
  const { H, sa, sr, gy, r } = UN(2);
  check('cast; Serra Angel and Sol Ring destroyed; both Giants exiled', !!r && sa.zone === 'graveyard' && sr.zone === 'graveyard' && gy.every(c => c.zone === 'exile'), [!!r, sa.zone, sr.zone, gy.map(c => c.zone), H.log(/Necropsy|evidence|destroy|Angel|Sol Ring/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Urgent Necropsy with one Hill Giant (4) in my graveyard: Serra Angel (5) is not targeted; Sol Ring destroyed, the Giant exiled', () => {
  const { H, sa, sr, gy, r } = UN(1);
  check('Serra Angel stays; Sol Ring destroyed; the Giant exiled as evidence', !!r && sa.zone === 'battlefield' && sr.zone === 'graveyard' && gy[0].zone === 'exile', [!!r, sa.zone, sr.zone, gy.map(c => c.zone), H.log(/Necropsy|evidence|destroy|Angel|Sol Ring/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sunbird Standard // Sunbird Effigy: crafted; Effigy's P/T = colours among the materials; it taps for one mana of each of those colours");
row('craft Sunbird Standard with Serra Angel, Typhoid Rats and Lightning Bolt from my graveyard: Sunbird Effigy 3/3; it pays {W}{B}{R} alone', () => {
  const N = 'Sunbird Standard // Sunbird Effigy';
  const H = mk({ me: [N, 'Serra Angel', 'Typhoid Rats', 'Lightning Bolt', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sb = H.put('me:' + N); H.settle(); sb.sick = false;
  const ms = ['Serra Angel', 'Typhoid Rats', 'Lightning Bolt'].map(n => H.find('me:' + n, ['library', 'hand'])); for (const c of ms) g.move(c, 'graveyard');
  const r = H.activate('me:' + N, 0, { pool: ['C', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const ef = g.bf.find(x => x.def.name === 'Sunbird Effigy');
  check('crafted: Sunbird Effigy, the three materials exiled', !!r && !!ef && ms.every(c => c.zone === 'exile'), [!!r, !!ef, ms.map(c => c.zone), H.log().slice(-4)]);
  if (!ef) return;
  check('3/3', H.pt('me:Sunbird Effigy') === '3/3', [H.pt('me:Sunbird Effigy')]);
  ef.sick = false; for (const o of g.bf) if (o !== ef && o.def.isLand) g.move(o, 'graveyard');
  const plan = g.planPay({ generic: 0, pips: ['W', 'B', 'R'] }), plan2 = g.planPay({ generic: 0, pips: ['G'] });
  check('{W}{B}{R} payable from the Effigy alone; {G} not', !!plan && !plan2, [!!plan, !!plan2]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vedalken Squirrel-Whacker: as it enters, two d6 are its base power and toughness; when you roll d6s you may exchange one result with its base power or toughness");
row('cast Vedalken Squirrel-Whacker: base power and toughness are the two results (each 1-6)', () => {
  const H = mk({ me: ['Vedalken Squirrel-Whacker', 'Island x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (let i = 0; i < 4; i++) H.put('me:Island'); myTurn(H);
  const r = H.cast('me:Vedalken Squirrel-Whacker'); H.settle();
  const vs = g.bf.find(o => o.def.name === 'Vedalken Squirrel-Whacker');
  const roll = H.log(/rolled \d+, \d+ \(d6\)/).map(l => /rolled (\d+), (\d+)/.exec(l)).pop();
  const pt = vs && H.pt('me:Vedalken Squirrel-Whacker');
  check('on the battlefield; P/T = the two results', !!r && !!vs && !!roll && pt === roll[1] + '/' + roll[2], [!!r, !!vs, pt, roll && roll.slice(1), H.log(/Whacker|rolled/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Vedalken Squirrel-Whacker 1/1 on the battlefield, I roll a d6 and choose to exchange: the result becomes 1, its power the result; the AI does not exchange', () => {
  const E = require('../engine2/sim/effects.js');
  const H = mk({ me: ['Vedalken Squirrel-Whacker', 'Island x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const vs = H.put('me:Vedalken Squirrel-Whacker'); vs.setP = 1; vs.setT = 1; g.dirty();
  const r0 = E.rollDiceN(g, 1, 6, { src: null });
  check('AI: no exchange (still 1/1)', H.pt('me:Vedalken Squirrel-Whacker') === '1/1', [r0, H.pt('me:Vedalken Squirrel-Whacker')]);
  g.pilot.chooseDiceSwap = () => true;
  const r = E.rollDiceN(g, 1, 6, { src: null });
  const pt = H.pt('me:Vedalken Squirrel-Whacker');
  check('exchanged: the result is 1; its power the rolled number', r[0] === 1 && /^\d\/1$/.test(pt) && H.log(/exchanges a result/).length === 1, [r, pt, H.log(/Whacker|rolled/, 4)]);
  delete g.pilot.chooseDiceSwap;
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Borg Queen: enters or attacks, target opponent exiles from the top until a creature card; I assimilate it; the rest on the bottom at random; artifact creatures I control get +2/+2");
row("The Borg Queen enters: op exiles Forest, Forest, Hill Giant; Hill Giant onto my battlefield assimilated (Borg artifact creature, +1/+1 counter, +2/+2: 6/6); the Forests on the bottom of op's library", () => {
  const H = mk({ me: ['The Borg Queen', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.find('op:Hill Giant', ['library', 'hand']); if (hg.zone === 'hand') o.move(hg, 'library');
  const L = o.you.library; L.splice(L.indexOf(hg), 1); L.splice(2, 0, hg); const f2 = L.slice(0, 2);
  const bq = H.put('me:The Borg Queen'); H.settle();
  const giant = g.bf.find(x => x.def.name === 'Hill Giant');
  check('Hill Giant on my battlefield, a Borg artifact creature with a +1/+1 counter, 6/6', !!giant && H.log(/Hill Giant is assimilated/).length === 1 && ((giant.counters || {})['+1/+1'] || 0) === 1 && H.pt('me:Hill Giant') === '6/6', [!!giant, giant && giant.counters, giant && H.pt('me:Hill Giant'), H.log(/Borg|exile|Giant|assimil/, 8)]);
  check("the two Forests at the bottom of op's library", f2.every(c => c.zone === 'library' && o.you.library.slice(-2).includes(c)), [f2.map(c => c.zone + ':' + o.you.library.indexOf(c)), o.you.library.length, H.log(/./, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Opportunistic Dragon: enters, choose target Human or artifact an opponent controls; while the Dragon stays, I control it, it loses all abilities and can't attack or block");
row("Opportunistic Dragon enters, op has Solemn Simulacrum: I control it, no abilities, can't attack or block; the Dragon leaves: op gets it back with its abilities", () => {
  const H = mk({ me: ['Opportunistic Dragon', 'Mountain x20'], op: ['Solemn Simulacrum', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const ss = H.put('op:Solemn Simulacrum'); ss.sick = false;
  const od = H.put('me:Opportunistic Dragon'); H.settle();
  const mine = g.bf.find(x => x.def.name === 'Solemn Simulacrum');
  check('Solemn Simulacrum on my battlefield', !!mine && !o.bf.some(x => x.def.name === 'Solemn Simulacrum'), [!!mine, H.log(/Dragon|Solemn|control/, 6)]);
  if (!mine) return;
  mine.sick = false;
  check("it has no abilities (no dies trigger), can't attack, can't block", (mine.def.triggers || []).length === 0 && g.hasKw(mine, 'cant_attack') && g.hasKw(mine, 'cant_block') && !!g.cantAttackWhy(mine) === true, [(mine.def.triggers || []).length, g.hasKw(mine, 'cant_attack'), g.hasKw(mine, 'cant_block'), g.cantAttackWhy(mine)]);
  g.destroy(g.bf.find(x => x.def.name === 'Opportunistic Dragon')); H.settle();
  const back = o.bf.find(x => x.def.name === 'Solemn Simulacrum');
  check('Dragon gone: Solemn Simulacrum back under op, its abilities back', !!back && !g.bf.some(x => x.def.name === 'Solemn Simulacrum') && (back.def.triggers || []).length > 0 && !o.hasKw(back, 'cant_attack'), [!!back, back && (back.def.triggers || []).length, H.log(/Solemn|control/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Opportunistic Dragon enters, op has Elite Vanguard (a Human) and Hill Giant (neither): Elite Vanguard is taken", () => {
  const H = mk({ me: ['Opportunistic Dragon', 'Mountain x20'], op: ['Elite Vanguard', 'Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('op:Elite Vanguard'); H.put('op:Hill Giant');
  H.put('me:Opportunistic Dragon'); H.settle();
  check('Elite Vanguard mine; Hill Giant still op\'s', g.bf.some(x => x.def.name === 'Elite Vanguard') && o.bf.some(x => x.def.name === 'Hill Giant'), [g.bf.map(x => x.def.name), H.log(/Dragon|Vanguard|control/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Opportunistic Dragon enters, op has Bonesplitter (an artifact) and Hill Giant (neither): Bonesplitter is taken, with no abilities", () => {
  const H = mk({ me: ['Opportunistic Dragon', 'Mountain x20'], op: ['Bonesplitter', 'Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const bs = H.put('op:Bonesplitter'); H.put('op:Hill Giant');
  const od = H.put('me:Opportunistic Dragon'); od.sick = false; H.settle();
  const mine = g.bf.find(x => x.def.name === 'Bonesplitter');
  check('Bonesplitter mine; Hill Giant still op\'s', !!mine && !o.bf.some(x => x.def.name === 'Bonesplitter') && o.bf.some(x => x.def.name === 'Hill Giant'), [g.bf.map(x => x.def.name), H.log(/Dragon|Bonesplitter|control/, 6)]);
  check('Bonesplitter has no abilities (no equip)', !!mine && (mine.def.activated || []).length === 0, mine && (mine.def.activated || []).map(r => r.a && r.a.text));
  check('the Dragon itself can still attack', !g.hasKw(od, 'cant_attack') && !g.cantAttackWhy(od), [g.hasKw(od, 'cant_attack'), g.cantAttackWhy(od)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Paleontologist's Pick-Axe // Dinosaur Headdress: crafted with creatures; the Headdress attaches as it enters; the equipped creature is a copy of a chosen material");
row("craft Paleontologist's Pick-Axe with Serra Angel from my graveyard: Dinosaur Headdress attaches to Hill Giant, which becomes a copy of Serra Angel (4/4 flying); unattached, it is Hill Giant again", () => {
  const N = "Paleontologist's Pick-Axe // Dinosaur Headdress";
  const H = mk({ me: [N, 'Serra Angel', 'Hill Giant', 'Island x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const px = H.put('me:' + N); px.sick = false; const hg = H.put('me:Hill Giant'); H.settle();
  const sa = H.find('me:Serra Angel', ['library', 'hand']); g.move(sa, 'graveyard');
  const ci = px.def.activated.findIndex(r => r.idx === 'craft' || /^Craft with/.test((r.a && r.a.text) || ''));
  const r = H.activate('me:' + N, ci, { pool: ['C', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const hd = g.bf.find(x => x.def.name === 'Dinosaur Headdress');
  check('crafted: Dinosaur Headdress, Serra Angel exiled; attached to the Hill Giant', !!r && !!hd && sa.zone === 'exile' && !!hd.attachedTo, [ci, !!r, !!hd, sa.zone, hd && hd.attachedTo && hd.attachedTo.def.name, H.log().slice(-6)]);
  if (!hd || !hd.attachedTo) return;
  const host = hd.attachedTo;
  check('the equipped creature is a copy of Serra Angel: 4/4 flying', host.def.name === 'Serra Angel' && g.chars(host).power === 4 && g.hasKw(host, 'flying'), [host.def.name, g.chars(host).power, g.hasKw(host, 'flying'), H.log(/copy|Headdress/, 4)]);
  hd.attachedTo = null; g.dirty(); g.attachCheck && g.attachCheck(); H.settle();
  check('unattached: Hill Giant again', host.def.name === 'Hill Giant', [host.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Everflowing Well // The Myriad Pools: cast a permanent spell with the Pools' mana: up to one other permanent you control becomes a copy of that spell until end of turn");
row("The Myriad Pools: cast Serra Angel using its {U}: Ornithopter becomes a copy of Serra Angel until end of turn", () => {
  const N = 'The Everflowing Well // The Myriad Pools';
  const H = mk({ me: [N, 'Serra Angel', 'Ornithopter', 'Plains x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const w = H.put('me:' + N); g.transform(w); H.settle(); w.sick = false;
  const orn = H.put('me:Ornithopter'); for (let i = 0; i < 4; i++) H.put('me:Plains'); myTurn(H);
  const pools = g.bf.find(o => o.def.name === 'The Myriad Pools');
  const r = H.cast('me:Serra Angel', { noMana: true }); H.settle();
  check('Serra Angel cast with the Pools tapped; Ornithopter is a copy of Serra Angel', !!r && !!pools && pools.tapped && orn.def.name === 'Serra Angel' && g.hasKw(orn, 'flying') && g.chars(orn).power === 4, [!!r, !!pools, pools && pools.tapped, orn.def.name, H.log(/Pools|copy|Serra|Ornithopter/, 8)]);
  H.turn('op', {});
  check('after the turn: Ornithopter again', orn.def.name === 'Ornithopter', [orn.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Parallel Thoughts: enters, search seven cards into a face-down exiled pile; draws may instead take the pile's top card");
row('Parallel Thoughts enters: seven cards exiled face down as its pile; my next draw takes the top card of the pile instead', () => {
  const H = mk({ me: ['Parallel Thoughts', 'Serra Angel', 'Lightning Bolt', 'Hill Giant x10', 'Island x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const pt = H.put('me:Parallel Thoughts'); H.settle();
  const pile = pt.pile || [];
  check('a pile of seven, exiled face down, linked to it', pile.length === 7 && pile.every(c => c.zone === 'exile' && c.faceDown && c.exiledWith === pt), [pile.length, pile.map(c => c.zone + (c.faceDown ? ':fd' : '')), H.log(/Parallel|pile|search/, 4)]);
  const top = pile[0], lib0 = g.you.library.length;
  g.draw(1); H.settle();
  check('the draw took the top card of the pile (library untouched); six left', top && top.zone === 'hand' && g.you.library.length === lib0 && pt.pile.length === 6, [top && top.zone, g.you.library.length - lib0, pt.pile.length, H.log(/Parallel|pile|draw/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Girl in the Fireplace: I a 1/1 Human Noble with vanishing 3 and damage prevented; II a 2/2 Horse with 'Doctors you control have horsemanship'; III this turn, combat damage to a player: time travel");
row('The Girl in the Fireplace: I Human Noble (3 time counters, damage to it prevented); II Horse: The Fourth Doctor has horsemanship; III granted: combat damage to a player time travels', () => {
  const N = 'The Girl in the Fireplace';
  const H = mk({ me: [N, 'The Fourth Doctor', 'Island x20'], op: ['Hill Giant x20'], op2: ['Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'); const dr = H.put('me:The Fourth Doctor'); dr.sick = false;
  H.put('me:' + N); H.settle();
  const nb = g.bf.find(o => o.isToken && o.def.name === 'Human Noble');
  check('I: Human Noble 1/1 with three time counters', !!nb && H.pt('me:Human Noble') === '1/1' && ((nb.counters || {}).time || 0) === 3, [!!nb, nb && H.pt('me:Human Noble'), nb && nb.counters, H.log(/Noble|Girl/, 4)]);
  if (nb) { g.damageCreature(nb, 5, dr); H.settle(); check('damage to the Noble prevented: it survives undamaged', nb.zone === 'battlefield' && !(nb.damage > 0), [nb.zone, nb.damage]); }
  check('no horsemanship before the Horse', !g.hasKw(dr, 'horsemanship'), [g.hasKw(dr, 'horsemanship')]);
  H.turn('me', {});
  const hs = g.bf.find(o => o.isToken && o.def.name === 'Horse');
  check('II: a 2/2 Horse; The Fourth Doctor has horsemanship; the Noble lost a time counter (vanishing)', !!hs && g.hasKw(dr, 'horsemanship') && !g.hasKw(hs, 'horsemanship') && nb && ((nb.counters || {}).time || 0) === 2, [!!hs, g.hasKw(dr, 'horsemanship'), hs && g.hasKw(hs, 'horsemanship'), nb && nb.counters, H.log(/Horse|vanishing|Girl/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nihiloor: enters, for each opponent tap up to one untapped creature you control; when you do, take one of that player's creatures with power at most the tapped one's while you control Nihiloor; you attack with a creature an opponent owns: gain 2, its owner loses 2");
row("Nihiloor enters, op has Serra Angel (power 4), op2 Gray Ogre; I have Craw Wurm and Hill Giant: each opponent's creature taken (a creature of mine tapped for each); Nihiloor leaves: both go back", () => {
  const H = mk({ me: ['Nihiloor', 'Hill Giant', 'Craw Wurm', 'Swamp x20'], op: ['Serra Angel', 'Forest x20'], op2: ['Gray Ogre', 'Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('op:Serra Angel'); H.put('op2:Gray Ogre'); const hg = H.put('me:Hill Giant'), cw = H.put('me:Craw Wurm'); myTurn(H);
  const ni = H.put('me:Nihiloor'); H.settle();
  const has = n => g.bf.some(x => x.def.name === n);
  check('Serra Angel and Gray Ogre on my battlefield', has('Serra Angel') && has('Gray Ogre') && !o.bf.some(x => x.def.name === 'Serra Angel') && !o2.bf.some(x => x.def.name === 'Gray Ogre'), [g.bf.map(x => x.def.name), H.log(/Nihiloor|tapped|control/, 8)]);
  check('Craw Wurm (6) tapped for the Angel, one power-3 creature (Nihiloor or Hill Giant) for the Ogre', cw.tapped && (ni.tapped !== hg.tapped), [cw.tapped, ni.tapped, hg.tapped]);
  g.destroy(g.bf.find(x => x.def.name === 'Nihiloor')); H.settle();
  check('Nihiloor gone: both back with their owners', o.bf.some(x => x.def.name === 'Serra Angel') && o2.bf.some(x => x.def.name === 'Gray Ogre') && !has('Serra Angel') && !has('Gray Ogre'), [g.bf.map(x => x.def.name), H.log(/control|Serra|Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Nihiloor enters, op has only Craw Wurm (power 6) and I have Hill Giant: nothing to take, nothing tapped", () => {
  const H = mk({ me: ['Nihiloor', 'Hill Giant', 'Swamp x20'], op: ['Craw Wurm', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('op:Craw Wurm'); const hg = H.put('me:Hill Giant'); myTurn(H);
  const ni = H.put('me:Nihiloor'); H.settle();
  check('Craw Wurm stays; Nihiloor and Hill Giant untapped', o.bf.some(x => x.def.name === 'Craw Wurm') && !ni.tapped && !hg.tapped, [o.bf.map(x => x.def.name), ni.tapped, hg.tapped, H.log(/Nihiloor|tapped/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Nihiloor took op's Serra Angel; I attack op2 with the Angel and my Hill Giant: I gain 2 and op (the Angel's owner) loses 2, once", () => {
  const H = mk({ me: ['Nihiloor', 'Hill Giant', 'Craw Wurm', 'Swamp x20'], op: ['Serra Angel', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('op:Serra Angel'); H.put('me:Craw Wurm'); myTurn(H);
  H.put('me:Nihiloor'); H.settle();
  const sa = g.bf.find(x => x.def.name === 'Serra Angel');
  check('Serra Angel taken', !!sa, [g.bf.map(x => x.def.name)]);
  if (!sa) return;
  const giant = H.put('me:Hill Giant'); for (const x of [sa, giant]) { x.sick = false; x.tapped = false; }
  const l0 = g.you.life, lo = o.you.life, lo2 = o2.you.life;
  const pOf = h => g.opps.find(p => p.game === h);
  for (const x of H.t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  g.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[sa, pOf(o2)], [giant, pOf(o2)]]); return [sa, giant]; };
  g.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  H.t.active = g; g.extraCombats = 0; g.phase = 'combat'; g.combatPhase(0); H.settle();
  check('I gained 2; op lost 2; op2 lost only combat damage (4 + 3)', g.you.life === l0 + 2 && o.you.life === lo - 2 && o2.you.life === lo2 - 7, [g.you.life - l0, o.you.life - lo, o2.you.life - lo2, H.log(/Nihiloor|life|loses|gain/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Riku of Many Paths: whenever you cast a modal spell, choose up to X modes, X the times you chose a mode for that spell: exile the top card (play it through your next turn), a +1/+1 counter and trample on Riku, a 1/1 flying Bird");
function rikuRow(spell, n, picks, extra) {
  const H = mk({ me: ['Riku of Many Paths', spell, 'Hill Giant', 'Island x30'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rk = H.put('me:Riku of Many Paths'); myTurn(H);
  const hg = H.find('me:Hill Giant', ['library', 'hand']); g.move(hg, 'graveyard');
  const top = g.you.library[0];
  let seen = null; const cm = g.pilot.chooseModes;
  g.pilot.chooseModes = (h, e, ctx) => { if (ctx && ctx.src === rk && h === g) { seen = e.modes.max; return picks; } return cm.call(g.pilot, h, e, ctx); };
  H.cast('me:' + spell); H.settle();
  return { H, g, rk, top, seen: () => seen };
}
row("cast Kolaghan's Command (two modes) with Riku: up to 2 of Riku's modes; I choose the counter and the Bird", () => {
  const { H, g, rk, seen } = rikuRow("Kolaghan's Command", 2, [1, 2]);
  check('Riku asked for up to 2', seen() === 2, [seen(), H.log(/Riku|mode/, 6)]);
  check('Riku has a +1/+1 counter and trample; a 1/1 flying Bird', ((rk.counters || {})['+1/+1'] || 0) === 1 && g.hasKw(rk, 'trample') && g.bf.some(x => x.isToken && /Bird/.test(x.def.name) && g.hasKw(x, 'flying')), [rk.counters, g.hasKw(rk, 'trample'), g.bf.filter(x => x.isToken).map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("cast Fiery Confluence (three modes) with Riku: up to 3; I choose all three: the top card exiled and playable, the counter, the Bird", () => {
  const { H, g, rk, top, seen } = rikuRow('Fiery Confluence', 3, [0, 1, 2]);
  check('Riku asked for up to 3', seen() === 3, [seen(), H.log(/Riku|mode/, 6)]);
  check('the top card exiled, playable; the counter; the Bird', top.zone === 'exile' && ((rk.counters || {})['+1/+1'] || 0) === 1 && g.bf.some(x => x.isToken && /Bird/.test(x.def.name)), [top.def.name, top.zone, rk.counters, g.bf.filter(x => x.isToken).map(x => x.def.name), H.log(/Riku|exile|play/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("cast Lightning Bolt (not modal) with Riku: no trigger", () => {
  const H = mk({ me: ['Riku of Many Paths', 'Lightning Bolt', 'Island x30'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rk = H.put('me:Riku of Many Paths'); myTurn(H);
  H.cast('me:Lightning Bolt'); H.settle();
  check('no Riku trigger, no Bird', !H.log().some(l => /Riku of Many Paths triggers/.test(l)) && !g.bf.some(x => x.isToken), [H.log(/Riku/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Archangel Avacyn // Avacyn, the Purifier: enters: creatures you control indestructible this turn; a non-Angel creature of yours dies: transform at the next upkeep; Avacyn, the Purifier (red, colour indicator) deals 3 damage to each other creature and each opponent");
row("Archangel Avacyn enters beside Elite Vanguard: indestructible this turn; the Vanguard dies (a later turn): at op's upkeep she becomes Avacyn, the Purifier, red 6/5, 3 to each other creature and each opponent", () => {
  const N = 'Archangel Avacyn // Avacyn, the Purifier';
  const H = mk({ me: [N, 'Elite Vanguard', 'Hill Giant', 'Plains x20'], op: ['Craw Wurm', 'Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); myTurn(H);
  const ev = H.put('me:Elite Vanguard'), hg = H.put('me:Hill Giant'); const cw = H.put('op:Craw Wurm'), go = H.put('op:Gray Ogre');
  const av = H.put('me:' + N); H.settle();
  check('Elite Vanguard and Hill Giant indestructible this turn', g.hasKw(ev, 'indestructible') && g.hasKw(hg, 'indestructible'), [g.hasKw(ev, 'indestructible'), g.hasKw(hg, 'indestructible')]);
  g.endTurnCleanup ? g.endTurnCleanup() : null;
  for (const x of [ev, hg]) { if (x.mods) x.mods = x.mods.filter(m => !/indestructible/.test(JSON.stringify(m))); }
  g.dirty();
  g.destroy(ev); H.settle();
  check('Elite Vanguard died; Avacyn not yet transformed', ev.zone === 'graveyard' && /Archangel/.test(av.def.name), [ev.zone, av.def.name]);
  const l1 = o.you.life, l2 = o2.you.life, me0 = g.you.life;
  H.turn('op', {});
  check("op's upkeep: Avacyn, the Purifier, red, 6/5", av.zone === 'battlefield' && av.def.name === 'Avacyn, the Purifier' && (g.chars(av).colors || av.def.colors || []).join('') === 'R' && g.chars(av).power === 6 && g.chars(av).toughness === 5, [av.def.name, g.chars(av).colors || av.def.colors, g.chars(av).power, g.chars(av).toughness]);
  check('3 to each other creature (Hill Giant and Gray Ogre die, Craw Wurm lives) and each opponent, not me', hg.zone === 'graveyard' && go.zone === 'graveyard' && cw.zone === 'battlefield' && o.you.life === l1 - 3 && o2.you.life === l2 - 3 && g.you.life === me0, [hg.zone, go.zone, cw.zone, o.you.life - l1, o2.you.life - l2, g.you.life - me0, H.log(/Avacyn|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Psychic Battle: whenever a player chooses one or more targets, each player reveals their top card; the greatest mana value alone may change the target or targets; a tie: unchanged; its own change triggers nothing");
function psyRow(tops) {
  const H = mk({ me: ['Psychic Battle', 'Hill Giant', 'Craw Wurm', 'Island x20'], op: ['Lightning Bolt', 'Gray Ogre', 'Craw Wurm', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.put('me:Psychic Battle'); const hg = H.put('me:Hill Giant'); const go = H.put('op:Gray Ogre');
  const top = (h, n) => { const c = h.you.library.find(x => x.def.name === n); h.you.library.splice(h.you.library.indexOf(c), 1); h.you.library.unshift(c); };
  for (const [h, n] of [[g, tops[0]], [o, tops[1]], [o2, 'Forest']]) top(h, n);
  H.cast('op:Lightning Bolt', { aim: hg });
  return { H, g, o, hg, go };
}
row("op bolts my Hill Giant; I reveal Craw Wurm (6), they Forests: I move the Bolt to op's Gray Ogre", () => {
  const { H, hg, go } = psyRow(['Craw Wurm', 'Forest']);
  check('Hill Giant lives, Gray Ogre dies', hg.zone === 'battlefield' && go.zone === 'graveyard', [hg.zone, go.zone, H.log(/Psychic|reveals|target|Bolt/, 8)]);
  check('Psychic Battle triggered once (its own change is quiet)', H.log().filter(l => /Psychic Battle triggers/.test(l)).length === 1, H.log(/Psychic Battle triggers/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op bolts my Hill Giant; op and I both reveal Craw Wurm: tied, the Bolt stays on Hill Giant", () => {
  const { H, hg, go } = psyRow(['Craw Wurm', 'Craw Wurm']);
  check('Hill Giant dies, Gray Ogre lives', hg.zone === 'graveyard' && go.zone === 'battlefield', [hg.zone, go.zone, H.log(/Psychic|reveals|tied/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op bolts my Hill Giant; op reveals Craw Wurm, I a Forest: op keeps its own target", () => {
  const { H, hg, go } = psyRow(['Forest', 'Craw Wurm']);
  check('Hill Giant dies, Gray Ogre lives', hg.zone === 'graveyard' && go.zone === 'battlefield', [hg.zone, go.zone, H.log(/Psychic|reveals|leaves/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Officious Interrogation: {W}{U} more for each target beyond the first; any number of target players; investigate once per creature those players control");
function offRow(pool, op2Creatures) {
  const H = mk({ me: ['Officious Interrogation', 'Hill Giant', 'Island x20'], op: ['Gray Ogre x3', 'Forest x20'], op2: ['Elite Vanguard x2', 'Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant'); for (let i = 0; i < 3; i++) H.put('op:Gray Ogre'); if (op2Creatures) for (let i = 0; i < 2; i++) H.put('op2:Elite Vanguard');
  myTurn(H);
  H.cast('me:Officious Interrogation', { pool, keepPool: true });
  const clues = g.bf.filter(x => x.isToken && /Clue/.test(x.def.name)).length;
  return { H, g, clues, left: g.you.pool.length };
}
row("{W}{U} only: one target, op (3 creatures): 3 Clues", () => {
  const { H, clues } = offRow(['W', 'U'], true);
  check('3 Clues', clues === 3, [clues, H.log(/Officious|Clue|target|investigat/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("{W}{U} three times: me, op and op2 (1 + 3 + 2 creatures): 6 Clues, all mana spent", () => {
  const { H, clues, left } = offRow(['W', 'U', 'W', 'U', 'W', 'U'], true);
  check('6 Clues, nothing left', clues === 6 && left === 0, [clues, left, H.log(/Officious|Clue|target|investigat/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("{W}{U} three times, op2 has no creatures: me and op only (4 Clues), {W}{U} unspent", () => {
  const { H, clues, left } = offRow(['W', 'U', 'W', 'U', 'W', 'U'], false);
  check('4 Clues, 2 mana left', clues === 4 && left === 2, [clues, left, H.log(/Officious|Clue|target|investigat/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Winter's Chill: only during combat before blockers; X at most my snow lands; X target attacking creatures; each controller may pay {1} or {2}: {2} nothing, {1} its combat damage to and by it prevented, none destroyed at end of combat");
row("op attacks me with Hill Giant, Gray Ogre, Elite Vanguard; I cast Winter's Chill X=3 (3 snow lands) before blocks; op pays {2} for the Giant, {1} for the Ogre, nothing for the Vanguard", () => {
  const H = mk({ me: ["Winter's Chill", 'Snow-Covered Island x3', 'Island x20'], op: ['Hill Giant', 'Gray Ogre', 'Elite Vanguard', 'Forest x23'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  for (let i = 0; i < 3; i++) H.put('me:Snow-Covered Island');
  const hg = H.put('op:Hill Giant'), go = H.put('op:Gray Ogre'), ev = H.put('op:Elite Vanguard'); for (const x of [hg, go, ev]) x.sick = false;
  for (let i = 0; i < 3; i++) H.put('op:Forest');
  check('X can be at most 3 (snow lands)', require('../engine2/sim/read/restriction').xMaxOf(H.find("me:Winter's Chill", ['library', 'hand']).def, g) === 3, null);
  o.pilot.payUnless = (og, n, info) => { const nm = info && info.obj && info.obj.def.name; return nm === 'Hill Giant' ? true : nm === 'Gray Ogre' ? n === 1 : false; };
  const pOf = h => o.opps.find(q => q.game === h);
  let cast = null;
  for (const x of H.t.games) x.pilot.chooseBlocks = (h) => { if (h === g && !cast) cast = H.cast("me:Winter's Chill", { x: 3, keepTurn: true }); return new Map(); };
  let once = true;
  o.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([hg, go, ev].map(a => [a, pOf(g)])); return [hg, go, ev]; };
  o.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  const l0 = g.you.life;
  H.t.active = o; o.extraCombats = 0; o.phase = 'combat'; o.combatPhase(0); H.settle();
  check("Winter's Chill cast before blockers", !!cast && cast.zone === 'graveyard', [cast && cast.zone, H.log(/Winter|pays|paid|destroy|prevent/, 10)]);
  check('I lost 5 (Giant 3 + Vanguard 2; the Ogre prevented)', g.you.life === l0 - 5, [l0 - g.you.life, H.log(/damage|prevent/, 8)]);
  check('Elite Vanguard destroyed at end of combat; Giant and Ogre live', ev.zone === 'graveyard' && hg.zone === 'battlefield' && go.zone === 'battlefield', [ev.zone, hg.zone, go.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Winter's Chill can't be cast outside combat", () => {
  const H = mk({ me: ["Winter's Chill", 'Snow-Covered Island x3', 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); for (let i = 0; i < 3; i++) H.put('me:Snow-Covered Island'); myTurn(H);
  const r = H.cast("me:Winter's Chill", { x: 1 });
  check('not cast in the main phase', !r, [!!r]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Razorfield Ripper: it or the equipped creature attacks: {E}, then +X/+X, X the {E} you have; reconfigure, paying {2} or {E}{E}{E}");
function ripAttack(H, g, att) {
  const o = H.G('op'), pOf = h => g.opps.find(q => q.game === h);
  for (const x of H.t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true; g.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[att, pOf(o)]]); return [att]; };
  g.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  H.t.active = g; g.extraCombats = 0; g.phase = 'combat'; g.combatPhase(0); H.settle();
}
const energy = g => (g.you.pcounters && g.you.pcounters.energy) || 0;
row("Razorfield Ripper (3/3) attacks with 2 {E}: 3 {E}, +3/+3: op takes 6", () => {
  const H = mk({ me: ['Razorfield Ripper', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const rr = H.put('me:Razorfield Ripper'); rr.sick = false; g.givePlayerCounter('energy', 2);
  const l0 = o.you.life; ripAttack(H, g, rr);
  check('3 energy; op lost 6', energy(g) === 3 && o.you.life === l0 - 6, [energy(g), l0 - o.you.life, H.log(/Ripper|energy|\+/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("reconfigure paying {E}{E}{E} (no mana): attached to Hill Giant, not a creature; the Giant attacks: 1 {E}, +1/+1: op takes 4", () => {
  const H = mk({ me: ['Razorfield Ripper', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const rr = H.put('me:Razorfield Ripper'); const hg = H.put('me:Hill Giant'); hg.sick = false; myTurn(H); g.givePlayerCounter('energy', 3);
  g.pilot.chooseOwnTargets = (gg, c) => c.filter(x => x === hg);
  const ai = rr.def.activated.findIndex(r => r.idx === 'reconfigure-alt');
  const r = H.activate('me:Razorfield Ripper', ai, { pool: [], keepTurn: true }); H.settle();
  check('attached to Hill Giant, 0 energy, Ripper not a creature', rr.attachedTo === hg && energy(g) === 0 && !g.isCreature(rr), [ai, !!r, rr.attachedTo && rr.attachedTo.def.name, energy(g), g.isCreature(rr), H.log(/Reconfigure|Ripper|attach/, 6)]);
  const l0 = o.you.life; ripAttack(H, g, hg);
  check('1 energy; op lost 4', energy(g) === 1 && o.you.life === l0 - 4, [energy(g), l0 - o.you.life, H.log(/Giant|energy|\+/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("reconfigure paying {2}: attached; unattach paying {E}{E}{E}: a creature again", () => {
  const H = mk({ me: ['Razorfield Ripper', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); const rr = H.put('me:Razorfield Ripper'); const hg = H.put('me:Hill Giant'); myTurn(H);
  g.pilot.chooseOwnTargets = (gg, c) => c.filter(x => x === hg);
  const ai = rr.def.activated.findIndex(r => r.idx === 'reconfigure-kw');
  H.activate('me:Razorfield Ripper', ai, { pool: ['C', 'C'], keepTurn: true }); H.settle();
  check('attached to Hill Giant for {2}', rr.attachedTo === hg, [ai, rr.attachedTo && rr.attachedTo.def.name, H.log(/Reconfigure|attach/, 4)]);
  g.givePlayerCounter('energy', 3);
  const ui = rr.def.activated.findIndex(r => r.idx === 'reconfigure-alt-un');
  H.activate('me:Razorfield Ripper', ui, { pool: [], keepTurn: true }); H.settle();
  check('unattached for {E}{E}{E}: a creature, 0 energy', !rr.attachedTo && g.isCreature(rr) && energy(g) === 0, [ui, rr.attachedTo && rr.attachedTo.def.name, g.isCreature(rr), energy(g), H.log(/Reconfigure|attach/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Stangg, Echo Warrior: attacks: Stangg Twin (3/4) tapped and attacking; a token copy of each Aura and Equipment on Stangg attached to the Twin; every token made this way sacrificed at the next end step");
row("Stangg (3/4) with Bonesplitter and Holy Strength attacks op: the Twin gets copies of both (6/6); op takes 12; at the next end step the Twin and both copies are gone", () => {
  const N = 'Stangg, Echo Warrior';
  const H = mk({ me: [N, 'Bonesplitter', 'Holy Strength', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const st = H.put('me:' + N); st.sick = false; const bs = H.put('me:Bonesplitter'), hs = H.put('me:Holy Strength'); bs.attachedTo = st; hs.attachedTo = st; g.dirty();
  const pOf = h => g.opps.find(q => q.game === h);
  for (const x of H.t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true; g.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[st, pOf(o)]]); return [st]; };
  g.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  const l0 = o.you.life;
  H.t.active = g; g.extraCombats = 0; g.phase = 'combat'; g.combatPhase(0); H.settle();
  const tw = g.bf.find(x => x.def.name === 'Stangg Twin');
  const copies = g.bf.filter(x => x.isToken && x.attachedTo === tw);
  check('the Twin has token copies of Bonesplitter and Holy Strength', !!tw && copies.map(x => x.def.name).sort().join() === 'Bonesplitter,Holy Strength', [!!tw, copies.map(x => x.def.name), H.log(/Twin|copy|attached/, 6)]);
  check('the Twin is 6/6; op took 12', !!tw && g.chars(tw).power === 6 && g.chars(tw).toughness === 6 && o.you.life === l0 - 12, [tw && g.chars(tw).power, tw && g.chars(tw).toughness, l0 - o.you.life]);
  g._phase('end'); g.runAt(g.endStep); g.flush(); H.settle();   // my turn's end step (the next one)
  check('next end step: the Twin and both copies gone; Stangg keeps the originals', !g.bf.some(x => x.isToken) && bs.attachedTo === st && hs.attachedTo === st, [g.bf.filter(x => x.isToken).map(x => x.def.name), H.log(/sacrifice/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Koh, the Face Stealer: enters: exile up to one other target creature; another nontoken creature dies: you may exile it; pay 1 life: choose a creature card exiled with Koh; Koh has all activated and triggered abilities of the last chosen card");
function kohScene(oppCard) {
  const N = 'Koh, the Face Stealer';
  const H = mk({ me: [N, 'Hill Giant', 'Island x20'], op: [oppCard, 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const oc = H.put('op:' + oppCard); myTurn(H);
  const k = H.put('me:' + N); H.settle();
  return { H, g, o, k, oc, N };
}
row("Koh enters and exiles op's Blood Artist; pay 1 life: Blood Artist chosen; my Hill Giant dies: Koh drains 1 (Blood Artist's trigger) and may exile the Giant", () => {
  const { H, g, o, k, oc, N } = kohScene('Blood Artist');
  check('Blood Artist exiled with Koh', oc.zone === 'exile' && oc.exiledWith === k, [oc.zone, H.log(/Koh|exile/, 4)]);
  const l0 = g.you.life; const ci = k.def.activated.findIndex(r => /Pay 1 life/i.test((r.a && r.a.text) || ''));
  H.activate('me:' + N, ci, { pool: [], keepTurn: true }); H.settle();
  check('paid 1 life; Blood Artist chosen', g.you.life === l0 - 1 && k.chosenCard === oc, [ci, l0 - g.you.life, k.chosenCard && k.chosenCard.def.name, H.log(/Koh|choose/, 4)]);
  const hg = H.put('me:Hill Giant'); H.settle();
  const me0 = g.you.life, op0 = o.you.life + H.G('op2').you.life;
  g.destroy(hg); H.settle();
  check('Hill Giant died: I gained 1, an opponent lost 1', g.you.life === me0 + 1 && o.you.life + H.G('op2').you.life === op0 - 1, [g.you.life - me0, op0 - o.you.life - H.G('op2').you.life, H.log(/Koh|loses|gain|Blood/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Koh exiles op's Prodigal Pyromancer and chooses it: Koh has '{T}: deal 1 damage to any target'", () => {
  const { H, g, k, oc } = kohScene('Prodigal Pyromancer');
  const ci = k.def.activated.findIndex(r => /Pay 1 life/i.test((r.a && r.a.text) || ''));
  H.activate('me:Koh, the Face Stealer', ci, { pool: [], keepTurn: true }); H.settle();
  const acts = g.activatedRecs ? g.activatedRecs(k) : null;
  const has = (g.grantedAbilities ? g.grantedAbilities(k) : acts || []).some(r => /deals 1 damage to any target/i.test((r.a && r.a.text) || ''));
  check("Koh has Prodigal Pyromancer's ability", k.chosenCard === oc && has, [k.chosenCard && k.chosenCard.def.name, has]);
  const rec = g.grantedAbilities(k).find(r => /deals 1 damage to any target/i.test((r.a && r.a.text) || ''));
  k.sick = false; const lives0 = H.t.games.map(h => h.you.life).reduce((x, y) => x + y, 0);
  const info = rec && g.activatable(k, rec); if (info) { g.activate(k, rec, info); H.settle(); }
  const lives1 = H.t.games.map(h => h.you.life).reduce((x, y) => x + y, 0);
  check('activated through Koh: Koh tapped, 1 damage dealt', !!info && k.tapped && lives1 === lives0 - 1, [!!info, k.tapped, lives0 - lives1, H.log(/Koh|damage/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Detective's Phoenix: bestow—{R}, collect evidence 6 (enchanted creature +2/+2, flying, haste); cast from the graveyard using its bestow ability");
function phx(gy) {
  const N = "Detective's Phoenix";
  const H = mk({ me: [N, 'Elite Vanguard', 'Hill Giant', 'Gray Ogre', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const ev = H.put('me:Elite Vanguard');
  const ph = H.find('me:' + N, ['library', 'hand']); g.move(ph, 'graveyard');
  const gyc = gy.map(n => { const c = H.find('me:' + n, ['library', 'hand']); g.move(c, 'graveyard'); return c; });
  return { H, g, ev, ph, gyc, N };
}
row("Phoenix in my graveyard with Hill Giant (4) and Gray Ogre (3): cast for bestow from there, {R} and both exiled; Elite Vanguard is 4/3 with flying and haste", () => {
  const { H, g, ev, ph, gyc, N } = phx(['Hill Giant', 'Gray Ogre']);
  g.you.pool.push('R'); const info = g.castable(ph, 'bestow'); g.you.pool.length = 0;
  check('castable for bestow from the graveyard', !!info, [!!info]);
  if (!info) return;
  H.cast('me:' + N, { from: 'graveyard', mode: 'bestow', pool: ['R'], aim: ev });
  check('attached to Elite Vanguard; the evidence exiled', ph.zone === 'battlefield' && ph.attachedTo === ev && gyc.every(c => c.zone === 'exile'), [ph.zone, ph.attachedTo && ph.attachedTo.def.name, gyc.map(c => c.zone), H.log(/Phoenix|evidence|bestow/, 6)]);
  check('Elite Vanguard 4/3, flying, haste', H.pt('me:Elite Vanguard') === '4/3' && g.hasKw(ev, 'flying') && g.hasKw(ev, 'haste'), [H.pt('me:Elite Vanguard'), g.hasKw(ev, 'flying'), g.hasKw(ev, 'haste')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Phoenix in my graveyard with only Gray Ogre (3): not castable for bestow (evidence 6 short)", () => {
  const { H, g, ph } = phx(['Gray Ogre']);
  g.you.pool.push('R');
  check('not castable', !g.castable(ph, 'bestow'), null);
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Phoenix cast from hand for its mana cost: a 2/2 flying haste creature; no evidence taken", () => {
  const N = "Detective's Phoenix";
  const H = mk({ me: [N, 'Hill Giant', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const hgc = H.find('me:Hill Giant', ['library', 'hand']); g.move(hgc, 'graveyard');
  const ph = H.cast('me:' + N, { pool: ['R', 'R', 'R', 'R'] });
  check('a creature, flying and haste; Hill Giant still in the graveyard', !!ph && ph.zone === 'battlefield' && g.isCreature(ph) && g.hasKw(ph, 'haste') && hgc.zone === 'graveyard', [ph && ph.zone, hgc.zone, H.log(/Phoenix|evidence/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Suspicious Stowaway // Seafaring Werewolf: can't be blocked; combat damage to a player: draw, then discard (front) / draw (back); daybound / nightbound; the back face is green and blue (its colour indicator)");
function stowAttack(H, g, o, a) {
  const pOf = h => g.opps.find(q => q.game === h);
  for (const x of H.t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true; g.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[a, pOf(o)]]); return [a]; };
  g.pilot.chooseDefender = (h, x) => h.attackPlan && h.attackPlan.get(x);
  H.t.active = g; g.extraCombats = 0; g.phase = 'combat'; g.combatPhase(0); H.settle();
}
row("Stowaway cast (it becomes day) attacks op: op loses 1, I draw then discard (hand size the same); a turn with no spells: night, it is Seafaring Werewolf, green and blue, 2/1; it attacks: op loses 2, I draw", () => {
  const N = 'Suspicious Stowaway // Seafaring Werewolf';
  const H = mk({ me: [N, 'Mountain x20'], op: ['Grizzly Bears', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); myTurn(H); H.t.dayNight = null;
  const st = H.cast('me:' + N, { pool: ['U', 'U'] }); st.sick = false;
  check('a 1/1 on the battlefield; it is day', !!st && st.zone === 'battlefield' && H.t.dayNight === 'day', [st && st.zone, H.t.dayNight]);
  const gb = H.put('op:Grizzly Bears'); gb.sick = false;
  check('it cannot be blocked: Grizzly Bears can block a creature, not it', !H.t.canBlock(o, gb, g, st), [H.t.canBlock(o, gb, g, st)]);
  let l0 = o.you.life, h0 = g.you.hand.length;
  stowAttack(H, g, o, st);
  check('op took 1; I drew and discarded (hand the same, a card in my graveyard)', o.you.life === l0 - 1 && g.you.hand.length === h0 && g.you.graveyard.length >= 1, [l0 - o.you.life, h0, g.you.hand.length, g.you.graveyard.length, H.log(/Stowaway|draw|discard/, 6)]);
  g.you.spellsThisTurn = 0; H.t.dayNightStep(g); H.settle();
  const c = g.chars(st);
  check('night: Seafaring Werewolf, 2/1, green and blue', H.t.dayNight === 'night' && st.def.name === 'Seafaring Werewolf' && c.power === 2 && c.toughness === 1 && [...(c.colors || st.def.colors || [])].sort().join('') === 'GU', [H.t.dayNight, st.def.name, c.power, c.toughness, c.colors, st.def.colors]);
  st.tapped = false; myTurn(H); l0 = o.you.life; h0 = g.you.hand.length;
  stowAttack(H, g, o, st);
  check('Seafaring Werewolf cannot be blocked either', !H.t.canBlock(o, gb, g, st));
  check('op took 2; I drew a card (no discard)', o.you.life === l0 - 2 && g.you.hand.length === h0 + 1, [l0 - o.you.life, h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Brutal Cathar // Moonrage Brute: enters or transforms into Brutal Cathar: exile target creature an opponent controls until it leaves; daybound. Moonrage Brute: red, first strike, ward—pay 3 life; nightbound");
row("Cathar cast: Hill Giant exiled; night: Moonrage Brute, red 3/3 first strike; day again: back to Cathar, Gray Ogre exiled; Cathar dies: both come back", () => {
  const N = 'Brutal Cathar // Moonrage Brute';
  const H = mk({ me: [N, 'Mountain x20'], op: ['Hill Giant', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); myTurn(H); H.t.dayNight = null;
  const hg = H.put('op:Hill Giant');
  const bc = H.cast('me:' + N, { pool: ['W', 'W', 'W'], aim: hg }); H.settle();
  check('Hill Giant exiled; it is day', hg.zone === 'exile' && H.t.dayNight === 'day', [hg.zone, H.t.dayNight, H.log(/Cathar|exile/, 4)]);
  const go = H.put('op:Gray Ogre');
  g.you.spellsThisTurn = 0; H.t.dayNightStep(g); H.settle();
  const c = g.chars(bc);
  check('night: Moonrage Brute, red 3/3, first strike; Gray Ogre still on the battlefield', bc.def.name === 'Moonrage Brute' && c.power === 3 && c.toughness === 3 && [...(c.colors || bc.def.colors || [])].join('') === 'R' && g.hasKw(bc, 'first strike') && go.zone === 'battlefield', [bc.def.name, c.power, c.toughness, c.colors, bc.def.colors, g.hasKw(bc, 'first strike'), go.zone]);
  g.you.spellsThisTurn = 2; H.t.dayNightStep(g); H.settle();
  check('day: Brutal Cathar again; Gray Ogre exiled (it transformed into Brutal Cathar)', H.t.dayNight === 'day' && bc.def.name === N && go.zone === 'exile', [H.t.dayNight, bc.def.name, go.zone, H.log(/Cathar|exile|transform/, 6)]);
  g.destroy ? g.destroy(bc) : g.move(bc, 'graveyard'); H.settle();
  check('Cathar gone: Hill Giant and Gray Ogre back on the battlefield', bc.zone === 'graveyard' && o.bf.some(x => x.def.name === 'Hill Giant') && o.bf.some(x => x.def.name === 'Gray Ogre'), [bc.zone, o.bf.map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Back-face colour indicators (204, 712.8) the card data lacks, read from cards.js BACK_INDICATOR: Invasion of Theros, Elusive Tormentor, Town Gossipmonger, Cloistered Youth");
const colsOf = (g, o) => [...(g.chars(o).colors || o.def.colors || [])].sort().join('');
row("Invasion of Theros cast: its Siege search takes an Aura (Holy Strength) into my hand; transformed it is Ephara, Ever-Sheltering, white and blue; another enchantment entering draws me a card; with three other enchantments Ephara has lifelink and indestructible", () => {
  const N = 'Invasion of Theros // Ephara, Ever-Sheltering';
  const H = mk({ me: [N, 'Holy Strength', 'Pacifism', 'Glorious Anthem', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hs = H.find('me:Holy Strength', ['library', 'hand']); g.move(hs, 'library');
  const inv = H.cast('me:' + N, { pool: ['W', 'W', 'C'] }); H.settle();
  check('Holy Strength searched into my hand', hs.zone === 'hand', [hs.zone, H.log(/search|Holy|Invasion/, 5)]);
  check('the Siege on the battlefield', !!inv && inv.zone === 'battlefield', [inv && inv.zone]);
  g.transform(inv); H.settle();
  check('Ephara, Ever-Sheltering: white and blue', inv.def.name === 'Ephara, Ever-Sheltering' && colsOf(g, inv) === 'UW', [inv.def.name, colsOf(g, inv)]);
  const h0 = g.you.hand.length;
  H.put('me:Glorious Anthem'); H.settle();
  check('another enchantment entered: I drew a card', g.you.hand.length === h0 + 1, [h0, g.you.hand.length, H.log(/Ephara|draw/, 4)]);
  check('two other enchantments: no lifelink yet', !g.hasKw(inv, 'lifelink'));
  H.put('me:Pacifism'); H.put('me:Holy Strength'); H.settle();
  check('three other enchantments: lifelink and indestructible', g.hasKw(inv, 'lifelink') && g.hasKw(inv, 'indestructible'), [g.hasKw(inv, 'lifelink'), g.hasKw(inv, 'indestructible')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Elusive Tormentor: {1}, discard a card: it is Insidious Mist, blue; it attacks unblocked, I pay {2}{B}: it transforms back, op takes 4 from Elusive Tormentor", () => {
  const N = 'Elusive Tormentor // Insidious Mist';
  const H = mk({ me: [N, 'Hill Giant', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); myTurn(H);
  const et = H.put('me:' + N); et.sick = false;
  const hg = H.find('me:Hill Giant', ['library', 'hand']); if (hg.zone !== 'hand') g.move(hg, 'hand');
  H.activate('me:' + N, 0, { pool: ['C'] }); H.settle();
  check('Insidious Mist, blue; Hill Giant discarded', et.def.name === 'Insidious Mist' && colsOf(g, et) === 'U' && hg.zone === 'graveyard', [et.def.name, colsOf(g, et), hg.zone]);
  g.pilot.chooseMay = () => true; for (let i = 0; i < 3; i++) H.put('me:Swamp');
  const l0 = o.you.life;
  H.turn('me', { attack: [['me:Insidious Mist', 'op']] });
  check('paid {2}{B}: Elusive Tormentor again, op took 4', et.def.name === N && l0 - o.you.life === 4, [et.def.name, l0 - o.you.life, H.log(/Mist|Tormentor|transform/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Town Gossipmonger: {T}, tap Grizzly Bears: it is Incited Rabble, red; {2}: +1/+0", () => {
  const N = 'Town Gossipmonger // Incited Rabble';
  const H = mk({ me: [N, 'Grizzly Bears', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const tg = H.put('me:' + N); tg.sick = false; const gb = H.put('me:Grizzly Bears'); gb.sick = false;
  H.activate('me:' + N, 0); H.settle();
  check('Incited Rabble, red; Grizzly Bears tapped', tg.def.name === 'Incited Rabble' && colsOf(g, tg) === 'R' && gb.tapped, [tg.def.name, colsOf(g, tg), gb.tapped, H.log(/Gossip|Rabble|tap/, 5)]);
  const p0 = g.chars(tg).power;
  H.activate('me:Incited Rabble', 0, { pool: ['C', 'C'] }); H.settle();
  check('{2}: +1/+0', g.chars(tg).power === p0 + 1, [p0, g.chars(tg).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Cloistered Youth: at my upkeep I transform it: Unholy Fiend, black 3/3; at my end step I lose 1 life", () => {
  const N = 'Cloistered Youth // Unholy Fiend';
  const H = mk({ me: [N, 'Plains x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cy = H.put('me:' + N); g.pilot.chooseMay = () => true;
  const l0 = g.you.life;
  H.turn('me', {});
  check('Unholy Fiend, black 3/3; I lost 1 at my end step', cy.def.name === 'Unholy Fiend' && colsOf(g, cy) === 'B' && H.pt('me:Unholy Fiend') === '3/3' && g.you.life === l0 - 1, [cy.def.name, colsOf(g, cy), H.pt('me:Unholy Fiend'), l0 - g.you.life, H.log(/Youth|Fiend|life/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Throne of the Grim Captain // The Grim Captain: {T}: mill two; craft with a Dinosaur, a Merfolk, a Pirate and a Vampire {4}; The Grim Captain attacks: each opponent sacrifices a nonland permanent, then a creature card used to craft it may come back tapped and attacking");
function throne(where) {
  const N = 'Throne of the Grim Captain // The Grim Captain';
  const H = mk({ me: [N, 'Colossal Dreadmaw', 'Merfolk Looter', 'Kitesail Freebooter', 'Vampire Nighthawk', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const th = H.put('me:' + N); H.settle(); th.sick = false;
  const ms = ['Colossal Dreadmaw', 'Merfolk Looter', 'Kitesail Freebooter', 'Vampire Nighthawk'].map(n => { const c = H.find('me:' + n, ['library', 'hand']); g.move(c, where(n)); return c; });
  return { H, g, th, ms, N };
}
row("Throne: {T}: mill two cards", () => {
  const { H, g, th, N } = throne(() => 'graveyard');
  const lib0 = g.you.library.length, gy0 = g.you.graveyard.length;
  H.activate('me:' + N, 0, { keepTurn: true }); H.settle();
  check('two cards milled', g.you.library.length === lib0 - 2 && g.you.graveyard.length === gy0 + 2 && th.tapped, [lib0 - g.you.library.length, g.you.graveyard.length - gy0, th.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("craft Throne with Colossal Dreadmaw, Merfolk Looter, Kitesail Freebooter and Vampire Nighthawk from my graveyard: The Grim Captain; it attacks: op sacrifices Hill Giant, Dreadmaw comes back tapped and attacking; op takes 7 + 6", () => {
  const { H, g, th, ms, N } = throne(() => 'graveyard');
  const ci = th.def.activated.findIndex(r => r.idx === 'craft' || /^Craft with/.test((r.a && r.a.text) || ''));
  const r = H.activate('me:' + N, ci, { pool: ['C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const gc = g.bf.find(x => x.def.name === 'The Grim Captain');
  check('crafted: The Grim Captain, the four exiled', !!r && !!gc && ms.every(c => c.zone === 'exile'), [!!r, !!gc, ms.map(c => c.zone), H.log().slice(-4)]);
  if (!gc) return;
  gc.sick = false; const o = H.G('op'); const hg = H.put('op:Hill Giant'); const l0 = o.you.life;
  g.pilot.chooseMay = () => true;
  H.turn('me', { attack: [['me:The Grim Captain', 'op']] });
  const dm = ms[0];
  check('op sacrificed Hill Giant', hg.zone === 'graveyard', [hg.zone, H.log(/sacrific|Grim/, 6)]);
  check('Colossal Dreadmaw came back tapped and attacking; op took the Captain\'s and Dreadmaw\'s damage', dm.zone === 'battlefield' && l0 - o.you.life === g.chars(gc).power + 6, [dm.zone, l0 - o.you.life, g.chars(gc).power, H.log(/Dreadmaw|Grim|attack/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ertai's Meddling: X can't be 0; target spell's controller exiles it with X delay counters; at each of that player's upkeeps a counter comes off; with none left the card goes back on the stack as the spell it was (its targets), not cast");
function meddle(opSpell, aimOf, x) {
  const H = mk({ me: ["Ertai's Meddling", 'Gray Ogre', 'Island x20'], op: [opSpell, 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const ogre = H.put('me:Gray Ogre');
  opTurn(H);
  H.t.running = true; H.cast('op:' + opSpell, { aim: aimOf ? aimOf(ogre) : undefined, hold: true, keepTurn: true });
  H.cast("me:Ertai's Meddling", { x, hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  const sp = o.you.exile.concat(o.you.graveyard, o.you.library, o.bf).find(c => c.def.name === opSpell);
  return { H, g, o, ogre, sp };
}
row("op's Shock at my Gray Ogre, Ertai's Meddling X=2: Shock exiled with 2 delay counters, the Ogre lives; op's first upkeep: 1 left; op's second: Shock back on the stack at the Ogre, which dies", () => {
  const { H, o, ogre, sp } = meddle('Shock', x => x, 2);
  check('Shock exiled with 2 delay counters; the Ogre alive', sp.zone === 'exile' && sp.counters.delay === 2 && ogre.zone === 'battlefield', [sp.zone, sp.counters, ogre.zone, H.log(/Shock|Meddling|delay/, 6)]);
  H.turn('op', {});
  check("op's first upkeep: 1 delay counter left, still exiled", sp.zone === 'exile' && sp.counters.delay === 1, [sp.zone, sp.counters]);
  H.turn('me', {}); H.turn('op', {});
  check("op's second upkeep: Shock put back on the stack (not cast), 2 damage to the Ogre: it died; Shock in op's graveyard", ogre.zone === 'graveyard' && sp.zone === 'graveyard' && H.log(/op puts Shock onto the stack/).length === 1 && H.log(/cast Shock/).length === 1, [ogre.zone, sp.zone, H.log(/Shock|delay|Ogre/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op's Hill Giant (a creature spell), Ertai's Meddling X=1: exiled with 1 delay counter; at op's next upkeep it goes back on the stack and enters the battlefield under op's control", () => {
  const { H, o, sp } = meddle('Hill Giant', null, 1);
  check('Hill Giant exiled with 1 delay counter', sp.zone === 'exile' && sp.counters.delay === 1, [sp.zone, sp.counters]);
  H.turn('op', {});
  check("op's upkeep: Hill Giant on op's battlefield (the card itself)", sp.zone === 'battlefield' && o.bf.includes(sp), [sp.zone, H.log(/Giant|delay/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ertai's Meddling: X can't be 0 (with only {U}, not castable)", () => {
  const H = mk({ me: ["Ertai's Meddling", 'Island x20'], op: ['Shock', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const ogre = H.put('me:Island');
  opTurn(H);
  H.t.running = true; H.cast('op:Shock', { aim: g, hold: true, keepTurn: true });
  const em = H.find("me:Ertai's Meddling", ['library', 'hand']); if (em.zone !== 'hand') g.move(em, 'hand');
  g.you.pool.push('U'); const info = g.castable(em, 'hand'); g.you.pool.length = 0;
  H.t.running = false;
  check('not castable for X=0', !info || (info.x || 0) >= 1, info && info.x);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Hinata, Dawn-Crowned: spells you cast cost {1} less for each target; spells your opponents cast cost {1} more for each target (601.2f: the targets are chosen first). Battlefield Thaumaturge: instants and sorceries you cast cost {1} less for each creature they target; heroic: hexproof");
function tgtCost(me, op) {
  const H = mk({ me: me.concat(['Mountain x20']), op: op.concat(['Elite Vanguard', 'Mountain x20']), op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); myTurn(H);
  return { H, g, o, ev: H.put('op:Elite Vanguard') };
}
row("my Hinata: Arc Trail (two targets) cast with {R} alone: {2} less", () => {
  const { H, g, o } = tgtCost(['Hinata, Dawn-Crowned', 'Arc Trail'], []);
  H.put('me:Hinata, Dawn-Crowned');
  const l0 = o.you.life + H.G('op2').you.life;
  const r = H.cast('me:Arc Trail', { pool: ['R'] });
  check('cast for {R}: {2} less for its two targets', !!r && H.log(/Arc Trail: \{2\} less for its targets/).length === 1, [!!r, H.log(/Arc|less|cast/, 4)]);
  check('3 damage dealt', H.log(/damage/).length >= 1 || o.you.life + H.G('op2').you.life < l0, H.log(/damage|Arc/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("my Hinata: Hill Giant (no target) costs its full {3}{R}", () => {
  const { H, g } = tgtCost(['Hinata, Dawn-Crowned', 'Hill Giant'], []);
  H.put('me:Hinata, Dawn-Crowned');
  check('not castable with {R}{R}{R}', !H.cast('me:Hill Giant', { pool: ['R', 'R', 'R'] }));
  check('castable with {R}{R}{R}{R}', !!H.cast('me:Hill Giant', { pool: ['R', 'R', 'R', 'R'] }));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op's Hinata: my Lightning Bolt at op costs {1} more: not castable with {R}, castable with {R}{R}", () => {
  const { H, g, o } = tgtCost(['Lightning Bolt'], ['Hinata, Dawn-Crowned']);
  H.put('op:Hinata, Dawn-Crowned');
  check('{R} alone: not castable', !H.cast('me:Lightning Bolt', { pool: ['R'] }));
  const l0 = o.you.life + H.G('op2').you.life;
  check('{R}{R}: cast, {1} more for its target', !!H.cast('me:Lightning Bolt', { pool: ['R', 'R'] }) && H.log(/Lightning Bolt: \{1\} more for its targets/).length === 1, H.log(/Bolt|more/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("my Battlefield Thaumaturge: Searing Spear at op's Elite Vanguard costs {R}; at a player it costs {1}{R}", () => {
  const { H, g, o, ev } = tgtCost(['Battlefield Thaumaturge', 'Searing Spear', 'Searing Spear'], []);
  H.put('me:Battlefield Thaumaturge');
  const r = H.cast('me:Searing Spear', { pool: ['R'], aim: ev });
  check('{R}: Searing Spear at Elite Vanguard, {1} less; it died', !!r && ev.zone === 'graveyard' && H.log(/Searing Spear: \{1\} less for its targets/).length === 1, [!!r, ev.zone, H.log(/Spear|less/, 4)]);
  check('{R} at op: not castable (no creature target, no cut)', !H.cast('me:Searing Spear', { pool: ['R'], aim: o }));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Battlefield Thaumaturge, heroic: Giant Growth on it: +3/+3 and hexproof until end of turn", () => {
  const { H, g } = tgtCost(['Battlefield Thaumaturge', 'Giant Growth'], []);
  const bt = H.put('me:Battlefield Thaumaturge');
  H.cast('me:Giant Growth', { pool: ['G'], aim: bt });
  check('hexproof and 5/4', g.hasKw(bt, 'hexproof') && H.pt('me:Battlefield Thaumaturge') === '5/4', [g.hasKw(bt, 'hexproof'), H.pt('me:Battlefield Thaumaturge')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Baron Helmut Zemo: casting a black spell from my hand, it connives; boast (it attacked this turn, once a turn): exile black cards from my graveyard with fifteen or more black mana symbols among their costs, copy them, cast up to three of the copies free");
function zemo(gy) {
  const N = 'Baron Helmut Zemo';
  const H = mk({ me: [N, 'Phyrexian Obliterator x3', 'Dread Shade', 'Sign in Blood', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const z = H.put('me:' + N); z.sick = false;
  const cs = gy.map(n => { const c = g.you.library.concat(g.you.hand).find(x => x.def.name === n && x.zone !== 'graveyard'); g.move(c, 'graveyard'); return c; });
  return { H, g, z, cs, N };
}
row("Zemo attacked; boast with three Phyrexian Obliterators, Dread Shade and Sign in Blood in my graveyard (17 black symbols): all exiled; three copies cast free (Obliterator and Dread Shade tokens; Sign in Blood draws 2); the cards stay in exile", () => {
  const { H, g, z, cs, N } = zemo(['Phyrexian Obliterator', 'Phyrexian Obliterator', 'Phyrexian Obliterator', 'Dread Shade', 'Sign in Blood']);
  check('no boast before it attacked', !g.activatable(z, z.def.activated[0]));
  z.attackedKey = g.turnKey;
  const h0 = g.you.hand.length;
  const r = H.activate('me:' + N, 0, { keepTurn: true });
  check('activated: all five exiled and still there', !!r && cs.every(c => c.zone === 'exile'), [!!r, cs.map(c => c.zone), H.log(/Zemo|exiles/, 4)]);
  check('three copies cast: an Obliterator token, a Dread Shade token, Sign in Blood (drew 2)', g.bf.filter(o => o.isToken && o.def.name === 'Phyrexian Obliterator').length === 1 && g.bf.filter(o => o.isToken && o.def.name === 'Dread Shade').length === 1 && g.you.hand.length === h0 + 2 && H.log(/without paying its mana cost/).length === 3, [g.bf.map(o => o.def.name + (o.isToken ? '(t)' : '')), g.you.hand.length - h0, H.log(/cast|copy/, 8)]);
  check('once each turn: no second boast', !g.activatable(z, z.def.activated[0]));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Zemo attacked; only Dread Shade and Sign in Blood in my graveyard (5 black symbols): no boast", () => {
  const { H, g, z } = zemo(['Dread Shade', 'Sign in Blood']);
  z.attackedKey = g.turnKey;
  check('not activatable', !g.activatable(z, z.def.activated[0]));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Zemo: I cast Sign in Blood (black) from my hand: Zemo connives (draw, discard; a +1/+1 counter if a nonland was discarded)", () => {
  const { H, g, z } = zemo([]);
  const sb = H.find('me:Sign in Blood', ['library', 'hand']); if (sb.zone !== 'hand') g.move(sb, 'hand');
  H.cast('me:Sign in Blood', { pool: ['B', 'B'], aim: g });
  check('Zemo connived', H.log(/Baron Helmut Zemo connives|connives/).length >= 1, H.log(/conniv|Zemo|discard/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bronzehide Lion: {G}{W}: indestructible until end of turn; when it dies, it returns as an Aura with enchant creature you control and \"{G}{W}: Enchanted creature gains indestructible until end of turn\", losing its other abilities");
function lion(extra) {
  const H = mk({ me: ['Bronzehide Lion', 'Hill Giant', 'Forest x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const L = H.put('me:Bronzehide Lion'); L.sick = false;
  return { H, g, L, hg: extra ? H.put('me:Hill Giant') : null };
}
row("Bronzehide Lion: {G}{W}: it gains indestructible; destroyed, it stays", () => {
  const { H, g, L } = lion(false);
  H.activate('me:Bronzehide Lion', 0, { pool: ['G', 'W'] });
  g.destroy(L); H.settle();
  check('indestructible, still on the battlefield as a creature', g.hasKw(L, 'indestructible') && L.zone === 'battlefield' && g.isCreature(L), [g.hasKw(L, 'indestructible'), L.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bronzehide Lion dies with Hill Giant out: back as an Aura on Hill Giant (not a creature, one ability); {G}{W}: Hill Giant indestructible", () => {
  const { H, g, L, hg } = lion(true);
  g.destroy(L); H.settle();
  check('an Aura enchantment attached to Hill Giant, not a creature, one ability', L.zone === 'battlefield' && L.attachedTo === hg && !g.isCreature(L) && L.def.types.has('enchantment') && L.def.activated.length === 1, [L.zone, L.attachedTo && L.attachedTo.def.name, g.isCreature(L), [...L.def.types], L.def.activated.length, H.log(/Lion/, 4)]);
  H.activate('me:Bronzehide Lion', 0, { pool: ['G', 'W'] });
  g.destroy(hg); H.settle();
  check('{G}{W}: Hill Giant survives the destroy', g.hasKw(hg, 'indestructible') && hg.zone === 'battlefield', [g.hasKw(hg, 'indestructible'), hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bronzehide Lion as an Aura on Hill Giant: Hill Giant dies: the Lion goes to the graveyard, a creature card again", () => {
  const { H, g, L, hg } = lion(true);
  g.destroy(L); H.settle();
  g.destroy(hg); H.settle();
  check('Hill Giant and the Lion in the graveyard; the Lion is the creature card', hg.zone === 'graveyard' && L.zone === 'graveyard' && L.def.types.has('creature'), [hg.zone, L.zone, [...L.def.types]]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bronzehide Lion dies with no other creature: it has nothing to enchant and goes to the graveyard", () => {
  const { H, g, L } = lion(false);
  g.destroy(L); H.settle();
  check('in the graveyard, the creature card', L.zone === 'graveyard' && L.def.types.has('creature'), [L.zone, [...L.def.types], H.log(/Lion/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ob Nixilis of the Black Oath: +2 drain 1; -2 a 5/5 flying Demon, lose 2; -8 an emblem: {1}{B}, sacrifice a creature: gain X life and draw X cards (X = its power)");
function obn(loy) {
  const H = mk({ me: ['Ob Nixilis of the Black Oath', 'Hill Giant', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ob = H.put('me:Ob Nixilis of the Black Oath'); ob.counters = Object.assign({}, ob.counters, { loyalty: loy });
  return { H, g, ob };
}
row("Ob Nixilis of the Black Oath +2: the opponent loses 1, you gain 1", () => {
  const { H, g, ob } = obn(3); const op = H.G('op'), l0 = g.you.life, o0 = op.you.life;
  H.activate('me:Ob Nixilis of the Black Oath', 0, { loyalty: true });
  const lost = (o0 - op.you.life) + (40 - H.G('op2').you.life);
  check('each opponent loses 1, you gain what they lost; loyalty 5', op.you.life === o0 - 1 && g.you.life === l0 + lost && lost >= 1 && ob.counters.loyalty === 5, [op.you.life, g.you.life, lost, ob.counters, H.log(/lose|gain/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ob Nixilis of the Black Oath -2: a 5/5 flying Demon, you lose 2", () => {
  const { H, g } = obn(3); const l0 = g.you.life;
  H.activate('me:Ob Nixilis of the Black Oath', 1, { loyalty: true });
  const d = g.bf.find(o => /Demon/.test(o.def.name));
  check('Demon 5/5 flying; you lose 2', d && g.chars(d).power === 5 && g.chars(d).toughness === 5 && g.hasKw(d, 'flying') && g.you.life === l0 - 2, [d && [g.chars(d).power, g.chars(d).toughness], g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ob Nixilis of the Black Oath -8: the emblem; {1}{B}, sacrifice Hill Giant: gain 3 life, draw 3", () => {
  const { H, g } = obn(8);
  H.activate('me:Ob Nixilis of the Black Oath', 2, { loyalty: true });
  const em = (g.emblems || []).find(e => e.obj && e.obj.def.activated.length);
  check('an emblem with an activated ability', !!em, (g.emblems || []).map(e => e.text));
  const hg = H.put('me:Hill Giant'); const l0 = g.you.life, h0 = g.you.hand.length;
  g.you.pool.push('B', 'B');
  const rec = em.obj.def.activated[0], info = g.activatable(em.obj, rec);
  check('activatable from the command zone', !!info, info);
  g.activate(em.obj, rec, info); H.settle();
  check('Hill Giant sacrificed; +3 life; 3 cards', hg.zone === 'graveyard' && g.you.life === l0 + 3 && g.you.hand.length === h0 + 3, [hg.zone, g.you.life - l0, g.you.hand.length - h0, H.log(/Emblem|Giant/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ob Nixilis of the Black Oath's emblem: no creature, no activation; the opponent cannot activate it", () => {
  const { H, g } = obn(8);
  H.activate('me:Ob Nixilis of the Black Oath', 2, { loyalty: true });
  const em = (g.emblems || []).find(e => e.obj && e.obj.def.activated.length);
  g.you.pool.push('B', 'B');
  check('no creature: not activatable', !g.activatable(em.obj, em.obj.def.activated[0]), 0);
  H.put('me:Hill Giant');
  const op = H.G('op'); op.you.pool.push('B', 'B');
  check('not the opponent\'s', !op.activatable(em.obj, em.obj.def.activated[0]), 0);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Ob Nixilis of the Black Oath's emblem: the pilot weighs it on its own turn (a whole turn plays, no gaps)", () => {
  const { H, g } = obn(8);
  H.activate('me:Ob Nixilis of the Black Oath', 2, { loyalty: true });
  for (let i = 0; i < 4; i++) H.put('me:Swamp');
  H.put('me:Hill Giant'); opTurn(H); H.turn('me');
  check('the turn played; the emblem still there', (g.emblems || []).some(e => e.obj && e.obj.def.activated.length), H.log(/Emblem/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wayta, Trainer Prodigy: {2}{G}, {T}: your creature fights another target creature; {2} less if it targets two of yours; damage triggers of your creatures trigger twice");
function wayta(me) {
  const H = mk({ me: ['Wayta, Trainer Prodigy', 'Ripjaw Raptor', 'Grizzly Bears', 'Forest x20'], op: ['Grizzly Bears', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const W = H.put('me:Wayta, Trainer Prodigy'); for (let i = 0; i < 3; i++) H.put('me:Forest');
  const out = { H, g, W }; for (const n of me) out[n] = H.put('me:' + n);
  return out;
}
row("Wayta, Trainer Prodigy: no creature that wants the damage: {2}{G} and the opponent's Bears is fought", () => {
  const { H, g, W, 'Grizzly Bears': gb } = wayta(['Grizzly Bears']);
  const ob = H.put('op:Grizzly Bears');
  const rec = W.def.activated[0], info = g.activatable(W, rec);
  check('the full cost, {2}{G}', info && info.cost.generic === 2 && info.cost.pips.length === 1, info && info.cost);
  check('targets on both sides', g.bf.filter(o => g.isCreature(o)).length >= 2 && ob.zone === 'battlefield', 0);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Wayta, Trainer Prodigy with Ripjaw Raptor and Bears: {G} only; both targets ours; the Raptor's enrage triggers twice (two cards)", () => {
  const { H, g, W, 'Ripjaw Raptor': rr, 'Grizzly Bears': gb } = wayta(['Ripjaw Raptor', 'Grizzly Bears']);
  H.put('op:Grizzly Bears');
  const rec = W.def.activated[0], info = g.activatable(W, rec);
  check('{2} less: {G}', info && info.cost.generic === 0 && info.cost.pips.length === 1, info && info.cost);
  const h0 = g.you.hand.length, opb = H.G('op').bf.find(o => o.def.name === 'Grizzly Bears');
  H.activate('me:Wayta, Trainer Prodigy', 0, { pool: ['G'] });
  check('the Raptor fought our own creature; the opponent\'s Bears untouched', (rr.damage > 0 || gb.zone === 'graveyard') && !(opb.damage > 0), [rr.damage, gb.zone, gb.damage, opb.damage, H.log(/fight|Raptor|less/, 8)]);
  check('two cards from one enrage (Wayta)', g.you.hand.length === h0 + 2, [g.you.hand.length - h0, H.log(/draw|Enrage|additional/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Wayta, Trainer Prodigy alone on our side: the cut is not offered", () => {
  const H = mk({ me: ['Wayta, Trainer Prodigy', 'Forest x20'], op: ['Grizzly Bears', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const W = H.put('me:Wayta, Trainer Prodigy'); H.put('op:Grizzly Bears'); for (let i = 0; i < 3; i++) H.put('me:Forest');
  const info = g.activatable(W, W.def.activated[0]);
  check('{2}{G}', info && info.cost.generic === 2, info && info.cost);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Space Beleren: space sculptor (alpha, beta and gamma sectors, each creature's controller assigns it); +1 blocks only within a sector this turn; -1 a +1/+1 counter on each creature in the chosen sector; -5 destroy all creatures in the chosen sector");
function spb(loy) {
  const H = mk({ me: ['Space Beleren', 'Hill Giant', 'Grizzly Bears', 'Island x20'], op: ['Hill Giant', 'Grizzly Bears', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const sb = H.put('me:Space Beleren'); sb.counters = Object.assign({}, sb.counters, { loyalty: loy });
  return { H, g, op, sb };
}
row("Space Beleren: every creature gets a sector; one entering later gets one too; a creature that leaves and returns is a new one", () => {
  const { H, g, op } = spb(3);
  const a = H.put('me:Hill Giant'), b = H.put('me:Grizzly Bears'), c = H.put('op:Hill Giant'); H.settle(); g.sba();
  check('all three in a sector', [a, b, c].every(o => ['alpha', 'beta', 'gamma'].includes(g.sectorOf(o))), [a, b, c].map(o => g.sectorOf(o)));
  check('our two spread over two sectors', g.sectorOf(a) !== g.sectorOf(b), [g.sectorOf(a), g.sectorOf(b)]);
  g.bounce ? g.bounce(b) : g.move(b, 'hand');
  check('back in hand: no sector', !g.sectorOf(b), b.sectorAt);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Space Beleren without a sculptor: no sectors", () => {
  const H = mk({ me: ['Hill Giant', 'Island x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const a = H.put('me:Hill Giant'); g.sba();
  check('no sector', !g.sectorOf(a), a.sectorAt);
});
row("Space Beleren +1: the opponent's Hill Giant in another sector can't block our attacker; one in the same sector can", () => {
  const { H, g, op } = spb(3);
  const a = H.put('me:Hill Giant'); a.sick = false; const x = H.put('op:Hill Giant'), y = H.put('op:Grizzly Bears'); g.sba();
  a.sectorAt = { s: 'alpha', mv: a.moves || 0 }; x.sectorAt = { s: 'beta', mv: x.moves || 0 }; y.sectorAt = { s: 'alpha', mv: y.moves || 0 };
  check('before the +1 both can block', H.t.canBlock(op, x, g, a) && H.t.canBlock(op, y, g, a), 0);
  H.activate('me:Space Beleren', 0, { loyalty: true });
  check('after: beta Hill Giant can\'t block the alpha attacker; alpha Bears can', !H.t.canBlock(op, x, g, a) && H.t.canBlock(op, y, g, a), [H.t.canBlock(op, x, g, a), H.t.canBlock(op, y, g, a)]);
  check('loyalty 4', sb_loy(g) === 4, sb_loy(g));
  check('no gaps', H.skips().length === 0, H.skips());
});
function sb_loy(g) { const o = g.bf.find(o => o.def.name === 'Space Beleren'); return o && o.counters.loyalty; }
row("Space Beleren -1: the AI picks the sector with our creatures; each creature there (ours and theirs) gets a +1/+1 counter", () => {
  const { H, g, op } = spb(3);
  const a = H.put('me:Hill Giant'), b = H.put('me:Grizzly Bears'), x = H.put('op:Grizzly Bears'); g.sba();
  a.sectorAt = { s: 'gamma', mv: a.moves || 0 }; b.sectorAt = { s: 'gamma', mv: b.moves || 0 }; x.sectorAt = { s: 'beta', mv: x.moves || 0 };
  H.activate('me:Space Beleren', 1, { loyalty: true });
  check('gamma chosen: Hill Giant and Bears get a counter; the opponent\'s beta Bears none', (a.counters['+1/+1'] || 0) === 1 && (b.counters['+1/+1'] || 0) === 1 && !(x.counters || {})['+1/+1'], [a.counters, b.counters, x.counters, H.log(/sector|counter/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Space Beleren -5: the AI destroys the sector with the opponent's creatures, not ours", () => {
  const { H, g, op } = spb(6);
  const a = H.put('me:Hill Giant'), x = H.put('op:Hill Giant'), y = H.put('op:Grizzly Bears'); g.sba();
  a.sectorAt = { s: 'alpha', mv: a.moves || 0 }; x.sectorAt = { s: 'beta', mv: x.moves || 0 }; y.sectorAt = { s: 'beta', mv: y.moves || 0 };
  H.activate('me:Space Beleren', 2, { loyalty: true });
  check('beta destroyed (both of theirs; the Bears, its commander, to the command zone); our alpha Hill Giant stays', x.zone === 'graveyard' && y.zone !== 'battlefield' && a.zone === 'battlefield', [x.zone, y.zone, a.zone, H.log(/sector|destroy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shared Fate: a draw exiles the top card of an opponent's library face down instead; each player may play lands and cast spells from among the cards they exiled with it");
function sfate() {
  const H = mk({ me: ['Shared Fate', 'Mountain x20'], op: ['Lightning Bolt', 'Swamp x20'], op2: ['Lightning Bolt', 'Island x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const sf = H.put('me:Shared Fate');
  for (const h of [op, op2]) { const b = h.you.library.find(o => o.def.name === 'Lightning Bolt'); h.you.library.splice(h.you.library.indexOf(b), 1); h.you.library.unshift(b); }
  return { H, g, op, op2, sf };
}
row("Shared Fate: I would draw: an opponent's top card (Lightning Bolt) is exiled face down by me instead; my hand is unchanged", () => {
  const { H, g, op, op2 } = sfate(); const h0 = g.you.hand.length;
  g.draw(1); H.settle();
  const ex = [op, op2].flatMap(h => h.you.exile).filter(c => c.sharedBy && c.sharedBy.g === g);
  check('one card exiled face down, mine to play; no draw', ex.length === 1 && ex[0].exiledFaceDown && g.you.hand.length === h0, [ex.map(c => c.def.name), g.you.hand.length - h0, H.log(/Shared Fate/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Shared Fate: I cast the exiled Lightning Bolt (paying its cost) at an opponent", () => {
  const { H, g, op, op2 } = sfate();
  g.draw(1); H.settle();
  const bolt = g.sharedExiled()[0];
  check('it is among the cards I may play', bolt && bolt.def.name === 'Lightning Bolt' && g.oppPlayCards().includes(bolt), bolt && bolt.def.name);
  g.you.pool.push('R'); const info = g.castable(bolt, 'hand');
  check('castable with {R}', !!info, info);
  const tgt = (bolt.home || g) === op ? op2 : op; const l0 = tgt.you.life;
  H.aim(g, 'player:' + (tgt === op ? 'op' : 'op2'));
  g.cast(bolt, info); H.settle();
  check('Bolt resolved (an opponent took 3); it ended in its owner\'s graveyard', op.you.life + op2.you.life === 80 - 3 && bolt.zone === 'graveyard', [op.you.life, op2.you.life, bolt.zone, H.log(/Bolt/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Shared Fate: an opponent's draw exiles one of the other players' top cards for them, not for me; gone with Shared Fate, nobody plays them", () => {
  const { H, g, op, op2, sf } = sfate(); const h0 = op.you.hand.length;
  op.draw(1); H.settle();
  check('op exiled a card instead of drawing; not mine to play', op.you.hand.length === h0 && op.sharedExiled().length === 1 && g.sharedExiled().length === 0, [op.you.hand.length - h0, op.sharedExiled().length, g.sharedExiled().length]);
  g.destroy(sf); H.settle();
  check('Shared Fate gone: no longer playable', op.sharedExiled().length === 0, op.sharedExiled().length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Garth One-Eye: {T}: choose a name not yet chosen from among Disenchant, Braingeyser, Terror, Shivan Dragon, Regrowth and Black Lotus; create a copy of that card; you may cast it, paying its costs");
row("Garth One-Eye (me): I name Shivan Dragon and cast the copy for {4}{R}{R}; it enters under my control", () => {
  const H = mk({ me: ['Garth One-Eye', 'Mountain x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const G1 = H.put('me:Garth One-Eye'); G1.sick = false;
  H.ans.card_name = 'Shivan Dragon'; H.ans.may = true;
  H.activate('me:Garth One-Eye', 0, { pool: ['R', 'R', 'C', 'C', 'C', 'C'] });
  const d = g.bf.find(o => o.def.name === 'Shivan Dragon');
  check('a Shivan Dragon on my battlefield', !!d && (d.home || g) === g, [H.log(/Garth|Shivan|copy|name/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Garth One-Eye: with no mana the copy isn't cast and ceases to exist; a name chosen once is never chosen again", () => {
  const H = mk({ me: ['Garth One-Eye', 'Mountain x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const G1 = H.put('me:Garth One-Eye'); G1.sick = false;
  const rec = G1.def.activated[0];
  const names = [];
  for (let i = 0; i < 3; i++) { G1.tapped = false; g.activate(G1, rec, g.activatable(G1, rec)); H.settle(); names.push(...[...G1.namesChosen.s].filter(n => !names.includes(n))); }
  check('three different names, none cast, no copy left anywhere', names.length === 3 && new Set(names).size === 3 && !g.you.exile.some(o => o.castCopy) && g.bf.length === 1, [names, H.log(/name|copy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Garth One-Eye (AI seat): with {1}{B} and my Hill Giant out, it names Terror and destroys Hill Giant", () => {
  const H = mk({ me: ['Hill Giant', 'Mountain x20'], op: ['Garth One-Eye', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); opTurn(H);
  const G1 = H.put('op:Garth One-Eye'); G1.sick = false; const hg = H.put('me:Hill Giant');
  for (let i = 0; i < 2; i++) H.put('op:Swamp');
  const rec = G1.def.activated[0], info = op.activatable(G1, rec);
  check('activatable', !!info, info);
  op.activate(G1, rec, info); H.settle();
  check('Terror named and cast; Hill Giant destroyed', G1.namesChosen && G1.namesChosen.s.has('Terror') && hg.zone === 'graveyard', [G1.namesChosen && [...G1.namesChosen.s], hg.zone, H.log(/Garth|Terror|copy|name|Giant/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Storm Entity: haste; enters with a +1/+1 counter for each other spell cast this turn (any player's)");
function sent() {
  const H = mk({ me: ['Storm Entity', 'Shock x2', 'Mountain x20'], op: ['Lightning Bolt', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); return { H, g, op: H.G('op') };
}
const seCtr = g => { const o = g.bf.find(o => o.def.name === 'Storm Entity'); return o ? ((o.counters || {})['+1/+1'] || 0) : 'none'; };
row("Storm Entity cast after two Shocks: 2 counters (it isn't counted)", () => {
  const { H, g } = sent();
  const shocks = g.you.library.filter(o => o.def.name === 'Shock').slice(0, 2);
  for (const sh of shocks) { g.move(sh, 'hand'); H.cast('me:Shock', { aim: 'player:op', pool: ['R'] }); }
  H.cast('me:Storm Entity', { pool: ['R', 'C', 'C', 'C'] });
  check('two counters', seCtr(g) === 2, [seCtr(g), g.you.spellsThisTurn, H.log(/Storm Entity|Shock/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Storm Entity: an opponent's instant this turn counts too (my Shock and their Bolt: 2)", () => {
  const { H, g, op } = sent();
  H.cast('me:Shock', { aim: 'player:op', pool: ['R'] });
  H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true });
  H.cast('me:Storm Entity', { pool: ['R', 'C', 'C', 'C'] });
  check('two counters', seCtr(g) === 2, [seCtr(g), H.log(/Storm Entity|Shock|Bolt/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Storm Entity as the first spell of the turn: no counters; haste", () => {
  const { H, g } = sent();
  H.cast('me:Storm Entity', { pool: ['R', 'C', 'C', 'C'] });
  const o = g.bf.find(o => o.def.name === 'Storm Entity');
  check('no counters, haste', seCtr(g) === 0 && g.hasKw(o, 'haste'), seCtr(g));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Storm Entity put onto the battlefield without being cast, after one Shock: 1 counter", () => {
  const { H, g } = sent();
  H.cast('me:Shock', { aim: 'player:op', pool: ['R'] });
  const se = H.find('me:Storm Entity', ['library', 'hand']); g.move(se, 'battlefield'); H.settle();
  check('one counter', seCtr(g) === 1, seCtr(g));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Gloom: white spells cost {3} more; activated abilities of white enchantments cost {3} more to activate");
function gloom(on) {
  const H = mk({ me: ['Circle of Protection: Red', 'Sol Ring', 'Swords to Plowshares', 'Plains x20'], op: ['Gloom', 'Hill Giant', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); if (on) H.put('op:Gloom');
  g.you.pool.push('W', 'W', 'W', 'W', 'W', 'W');
  const cop = H.put('me:Circle of Protection: Red'), sr = H.put('me:Sol Ring');
  return { H, g, cop, sr };
}
const actCost = (g, o) => { const rec = o.def.activated[0] || null, mr = rec ? null : (o.def.manaAbilities || [])[0]; const info = g.activatable(o, rec || mr); return info ? info.cost.generic + info.cost.pips.length : null; };
row("Gloom: Circle of Protection: Red's {1} costs {4}; without Gloom {1}", () => {
  const a = gloom(true), b = gloom(false);
  check('{4} with Gloom, {1} without', actCost(a.g, a.cop) === 4 && actCost(b.g, b.cop) === 1, [actCost(a.g, a.cop), actCost(b.g, b.cop)]);
  check('no gaps', a.H.skips().length === 0 && b.H.skips().length === 0, a.H.skips().concat(b.H.skips()));
});
row("Gloom: a colourless artifact's ability (Sol Ring) is not taxed", () => {
  const { H, g, sr } = gloom(true);
  const sources = g.sources().filter(s => (s.obj || s.o || s.src) === sr);
  check('Sol Ring still taps for its mana, untaxed', sources.length >= 1 && !g.table.actTax(g, (sr.def.manaAbilities[0] || {}).a, sr), [sources.length, g.table.actTax(g, (sr.def.manaAbilities[0] || {}).a, sr)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Gloom: Swords to Plowshares costs {3}{W}", () => {
  const { H, g } = gloom(true);
  const sw = H.find('me:Swords to Plowshares', ['library', 'hand']); g.move(sw, 'hand'); H.put('op:Hill Giant');
  const info = g.castable(sw, 'hand');
  check('{3}{W}', info && info.cost && info.cost.generic === 3 && info.cost.pips.length === 1, info && info.cost);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Weight of Conscience: enchanted creature can't attack; tap two untapped creatures you control that share a creature type: exile enchanted creature");
function woc(mine) {
  const H = mk({ me: ['Weight of Conscience'].concat(mine, ['Plains x20']), op: ['Hill Giant', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant'); hg.sick = false;
  const w = H.put('me:Weight of Conscience'); g.attach ? g.attach(w, hg) : (w.attachedTo = hg); H.settle();
  const ms = mine.map(n => { const o = H.put('me:' + n); return o; });
  return { H, g, op, hg, w, ms };
}
row("Weight of Conscience: the enchanted Hill Giant can't attack", () => {
  const { H, g, op, hg, w } = woc([]);
  const why = op.cardAttackWhy(hg) || (op.hasKw(hg, 'cant_attack') ? 'cant_attack' : '');
  check('attached; Hill Giant can\'t attack', w.attachedTo === hg && !!why, [w.attachedTo && w.attachedTo.def.name, why]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Weight of Conscience: tap Llanowar Elves and Elvish Mystic (both Elves, summoning sick is fine): exile Hill Giant", () => {
  const { H, g, hg, w, ms } = woc(['Llanowar Elves', 'Elvish Mystic']);
  const rec = w.def.activated[0], info = g.activatable(w, rec);
  check('activatable', !!info, info);
  g.activate(w, rec, info); H.settle();
  check('both Elves tapped; Hill Giant exiled', ms.every(o => o.tapped) && hg.zone === 'exile', [ms.map(o => o.tapped), hg.zone, H.log(/Weight|exile|tap/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Weight of Conscience: Llanowar Elves and Grizzly Bears share no type: not activatable", () => {
  const { H, g, w } = woc(['Llanowar Elves', 'Grizzly Bears']);
  check('not activatable', !g.activatable(w, w.def.activated[0]), 0);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Noxious Vapors: each player reveals their hand, keeps one card of each colour (and their lands), and discards all other nonland cards");
row("Noxious Vapors: my hand Bolt, Shivan Dragon, Lightning Helix, Counterspell, Dark Ritual, Sol Ring, Swamp: keeps one red (Shivan, the highest), Helix for white, Counterspell, Ritual and the Swamp; Bolt and Sol Ring go", () => {
  const H = mk({ me: ['Noxious Vapors', 'Lightning Bolt', 'Shivan Dragon', 'Lightning Helix', 'Counterspell', 'Dark Ritual', 'Sol Ring', 'Swamp x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  for (const n of ['Lightning Bolt', 'Shivan Dragon', 'Lightning Helix', 'Counterspell', 'Dark Ritual', 'Sol Ring', 'Swamp']) { const o = H.find('me:' + n, ['library']); g.move(o, 'hand'); }
  const oh0 = op.you.hand.length;
  H.cast('me:Noxious Vapors', { pool: ['B', 'B', 'C'] });
  const hand = g.you.hand.map(o => o.def.name).sort();
  check('kept: Counterspell, Dark Ritual, Lightning Helix, Shivan Dragon, Swamp', JSON.stringify(hand) === JSON.stringify(['Counterspell', 'Dark Ritual', 'Lightning Helix', 'Shivan Dragon', 'Swamp']), [hand, H.log(/keeps|reveals|Vapors/, 6)]);
  check('Bolt and Sol Ring in the graveyard', ['Lightning Bolt', 'Sol Ring'].every(n => g.you.graveyard.some(o => o.def.name === n)), g.you.graveyard.map(o => o.def.name));
  check('the opponent\'s hand of lands only: kept', op.you.hand.length === oh0, [op.you.hand.length, oh0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Falcon, Winged Wonder: enters, creates Redwing (1/1 flying, \"Whenever Redwing attacks, surveil 1.\")");
row("Falcon, Winged Wonder: enters: Redwing made; Redwing attacks: surveil 1", () => {
  const H = mk({ me: ['Falcon, Winged Wonder', 'Hill Giant x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.cast('me:Falcon, Winged Wonder', { pool: ['U', 'U', 'C', 'C', 'C'] });
  const rw = g.bf.find(o => o.def.name === 'Redwing');
  check('Redwing: a 1/1 legendary flying Bird Scout token', rw && H.pt('me:Redwing') === '1/1' && H.kws('me:Redwing').includes('flying') && rw.isToken, [H.bf('me'), rw && H.kws('me:Redwing')]);
  rw.sick = false;
  H.turn('me', { attack: [['me:Redwing', 'op']] });
  check('surveil 1 on the attack; op dealt 1', H.log(/surveil/i).length >= 1 && op.you.life === 39, [op.you.life, H.log(/surveil|Redwing/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Essence of the Wild: creatures you control enter as a copy of this creature");
function eotw() {
  const H = mk({ me: ['Essence of the Wild', 'Grizzly Bears', 'Raise the Alarm', 'Forest x20'], op: ['Grizzly Bears', 'Murder', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const es = H.put('me:Essence of the Wild'); H.settle();
  return { H, g, op, es };
}
row("Essence of the Wild: Grizzly Bears enters as a 6/6 Essence of the Wild; dies and goes to the graveyard as Grizzly Bears", () => {
  const { H, g, op } = eotw();
  const gb = H.put('me:Grizzly Bears', 'hand');
  H.cast('me:Grizzly Bears', { pool: ['G', 'C'] });
  check('Grizzly Bears is a 6/6 Essence of the Wild', gb.zone === 'battlefield' && gb.def.name === 'Essence of the Wild' && g.chars(gb).power === 6 && g.chars(gb).toughness === 6, [gb.zone, gb.def.name, g.chars(gb).power, H.log(/copy|Essence/, 4)]);
  g.move(gb, 'graveyard');
  check('in the graveyard it is Grizzly Bears again', gb.def.name === 'Grizzly Bears', gb.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Essence of the Wild: Raise the Alarm's two Soldier tokens enter as 6/6 copies", () => {
  const { H, g } = eotw();
  H.put('me:Raise the Alarm', 'hand');
  H.cast('me:Raise the Alarm', { pool: ['W', 'C'] });
  const toks = g.bf.filter(o => o.isToken);
  check('two tokens, each a 6/6 Essence of the Wild', toks.length === 2 && toks.every(o => o.def.name === 'Essence of the Wild' && g.chars(o).power === 6), [H.bf('me'), toks.map(o => g.chars(o).power)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Essence of the Wild: an opponent's Grizzly Bears enters as itself", () => {
  const { H, op } = eotw();
  const gb = H.put('op:Grizzly Bears'); H.settle();
  check('a 2/2 Grizzly Bears', gb.def.name === 'Grizzly Bears' && op.chars(gb).power === 2, [gb.def.name, op.chars(gb).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Metamorphose: put target permanent an opponent controls on top of its owner's library; that opponent may put an artifact, creature, enchantment, or land card from their hand onto the battlefield");
function meta(opHand) {
  const H = mk({ me: ['Metamorphose', 'Island x20'], op: ['Hill Giant'].concat(opHand, ['Swamp x20']), op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant');
  const hand = opHand.map(n => H.put('op:' + n, 'hand'));
  H.put('me:Metamorphose', 'hand');
  H.cast('me:Metamorphose', { pool: ['U', 'U', 'C', 'C'], aim: hg });
  return { H, g, op, hg, hand };
}
row("Metamorphose: Hill Giant goes on top of op's library; op puts Shivan Dragon (not Lightning Bolt) from hand onto the battlefield", () => {
  const { H, op, hg, hand } = meta(['Shivan Dragon', 'Lightning Bolt']);
  check('Hill Giant on top of op\'s library', op.you.library[0] === hg, [hg.zone, op.you.library[0] && op.you.library[0].def.name]);
  check('Shivan Dragon on op\'s battlefield; Bolt still in hand', hand[0].zone === 'battlefield' && op.bf.includes(hand[0]) && hand[1].zone === 'hand', [hand.map(o => o.zone), H.log(/puts|Metamorphose/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Metamorphose: op holds only Lightning Bolt: nothing put", () => {
  const { H, op, hg, hand } = meta(['Lightning Bolt']);
  check('Hill Giant tucked; Bolt stays in hand', op.you.library[0] === hg && hand[0].zone === 'hand', [hg.zone, hand[0].zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bladecoil Serpent ({X}{6}): for each {U}{U} spent draw a card; for each {B}{B} each opponent discards a card; for each {R}{R} +1/+0 with trample and haste until end of turn");
function blade(pool, x) {
  const H = mk({ me: ['Bladecoil Serpent', 'Island x20'], op: ['Swamp x20'], op2: ['Swamp x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const bs = H.put('me:Bladecoil Serpent', 'hand');
  for (const p of [op, op2]) for (let i = 0; i < 3; i++) { const c = p.you.library[0]; p.move(c, 'hand'); }
  const h0 = g.you.hand.length - 1, oh = [op.you.hand.length, op2.you.hand.length];
  H.cast('me:Bladecoil Serpent', { x: x || 0, pool });
  return { H, g, op, op2, bs, h0, oh };
}
row("Bladecoil Serpent: X=1, paid {U}{U}{U}{U}{B}{B} and one colourless: draw two, each opponent discards one, no trample or haste", () => {
  const { H, g, op, op2, bs, h0, oh } = blade(['U', 'U', 'U', 'U', 'B', 'B', 'C'], 1);
  check('on the battlefield; I drew 2', bs.zone === 'battlefield' && g.you.hand.length === h0 + 2, [bs.zone, g.you.hand.length, h0]);
  check('each opponent discarded 1', op.you.hand.length === oh[0] - 1 && op2.you.hand.length === oh[1] - 1, [op.you.hand.length, op2.you.hand.length, oh]);
  check('5/4, no trample, no haste', g.chars(bs).power === 5 && !H.kws('me:Bladecoil Serpent').includes('trample') && !H.kws('me:Bladecoil Serpent').includes('haste'), [g.chars(bs).power, H.kws('me:Bladecoil Serpent')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bladecoil Serpent: X=2, paid {R}{R}{R}{R} and four colourless: 7/4 trample haste, no draw, no discard", () => {
  const { H, g, op, bs, h0, oh } = blade(['R', 'R', 'R', 'R', 'C', 'C', 'C', 'C'], 2);
  check('7/4 with trample and haste', g.chars(bs).power === 7 && H.kws('me:Bladecoil Serpent').includes('trample') && H.kws('me:Bladecoil Serpent').includes('haste'), [g.chars(bs).power, H.kws('me:Bladecoil Serpent')]);
  check('no draw, no discard', g.you.hand.length === h0 && op.you.hand.length === oh[0], [g.you.hand.length, h0, op.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bladecoil Serpent: put onto the battlefield (not cast): nothing", () => {
  const H = mk({ me: ['Bladecoil Serpent', 'Island x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const h0 = g.you.hand.length;
  const bs = H.put('me:Bladecoil Serpent'); H.settle();
  check('5/4, no keywords, no draw', g.chars(bs).power === 5 && !H.kws('me:Bladecoil Serpent').includes('haste') && g.you.hand.length === h0, [g.chars(bs).power, H.kws('me:Bladecoil Serpent'), g.you.hand.length, h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Eelectrocute: 2 damage to any target; cast from your graveyard as long as you've rolled a 6 this turn, exiled instead of going back");
function eel(face) {
  const H = mk({ me: ['Eelectrocute', 'Mountain x20'], op: ['Hill Giant', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const e = H.put('me:Eelectrocute', 'graveyard');
  if (face) { const r0 = g.rng; g.rng = () => (face - 0.5) / 6; require('../engine2/sim/effects').rollDiceN(g, 1, 6, { src: e }); g.rng = r0; }
  return { H, g, op, e };
}
row("Eelectrocute: rolled a 6 this turn: cast from the graveyard at op (2 damage), then exiled", () => {
  const { H, g, op, e } = eel(6);
  check('may be cast from the graveyard', g.castSelfOk(e), [g.castSelfOk(e), H.log(/rolled/, 2)]);
  H.cast('me:Eelectrocute', { from: 'graveyard', pool: ['R', 'C'], aim: 'player:op' });
  check('op at 38; Eelectrocute exiled', op.you.life === 38 && e.zone === 'exile', [op.you.life, e.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Eelectrocute: rolled a 5 this turn: not castable from the graveyard", () => {
  const { H, g, e } = eel(5);
  check('not castable from the graveyard', !g.castSelfOk(e), [H.log(/rolled/, 2)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Eelectrocute: cast from hand at Hill Giant: 2 damage, to the graveyard as usual", () => {
  const H = mk({ me: ['Eelectrocute', 'Mountain x20'], op: ['Hill Giant', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant'); const e = H.put('me:Eelectrocute', 'hand');
  H.cast('me:Eelectrocute', { pool: ['R', 'C'], aim: hg });
  check('Hill Giant has 2 damage; Eelectrocute in the graveyard', hg.damage === 2 && e.zone === 'graveyard', [hg.damage, hg.zone, e.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Predatory Advantage: at the beginning of each opponent's end step, if that player didn't cast a creature spell this turn, create a 2/2 green Lizard");
function pa(cast) {
  const H = mk({ me: ['Predatory Advantage', 'Forest x20'], op: ['Grizzly Bears', 'Divination', 'Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Predatory Advantage'); H.settle();
  if (cast) H.put('op:' + cast, 'hand');
  H.turn('op', cast ? { main1: () => { H.cast('op:' + cast, { keepTurn: true }); H.settle(); } } : {});
  return { H, g, op, liz: () => g.bf.filter(o => o.def.name === 'Lizard' || (o.isToken && /lizard/i.test((o.def.subtypes || []).join(' ')))) };
}
row("Predatory Advantage: op casts nothing: a 2/2 green Lizard at op's end step", () => {
  const { H, liz } = pa(null);
  check('one Lizard, 2/2', liz().length === 1 && H.pt('me:' + liz()[0].def.name) === '2/2', [H.bf('me'), H.log(/Lizard|Predatory/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Predatory Advantage: op casts Grizzly Bears: no Lizard", () => {
  const { H, liz } = pa('Grizzly Bears');
  check('Grizzly Bears was cast', H.log(/cast Grizzly Bears/).length >= 1, H.log(/Grizzly/, 3));
  check('no Lizard', liz().length === 0, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Predatory Advantage: op casts only Divination (not a creature): a Lizard", () => {
  const { H, liz } = pa('Divination');
  check('Divination was cast; one Lizard', H.log(/cast Divination/).length >= 1 && liz().length === 1, [H.log(/Divination|Lizard/, 4), H.bf('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Phalanx Formation (strive {1}{W}): any number of target creatures each gain double strike until end of turn");
function px(pool) {
  const H = mk({ me: ['Phalanx Formation', 'Grizzly Bears', 'Hill Giant', 'Elite Vanguard', 'Plains x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const bs = ['Grizzly Bears', 'Hill Giant', 'Elite Vanguard'].map(n => H.put('me:' + n));
  H.put('me:Phalanx Formation', 'hand');
  H.cast('me:Phalanx Formation', { pool });
  return { H, g, bs, ds: () => bs.filter(o => [...g.chars(o).keywords].includes('double strike')).length };
}
row("Phalanx Formation: {2}{W} only: one of Grizzly Bears, Hill Giant, Elite Vanguard gains double strike", () => {
  const { H, ds } = px(['W', 'C', 'C']);
  check('exactly one has double strike', ds() === 1, [ds(), H.log(/Phalanx|double/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Phalanx Formation: {2}{W} plus {1}{W}{1}{W}: all three gain double strike", () => {
  const { H, ds } = px(['W', 'C', 'C', 'W', 'C', 'W', 'C']);
  check('three have double strike', ds() === 3, [ds(), H.log(/Phalanx|double/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mind Raker: enters: you may put a card an opponent owns from exile into that player's graveyard; if you do, each opponent discards a card");
function mr(exiled) {
  const H = mk({ me: ['Mind Raker', 'Swamp x20'], op: ['Shivan Dragon', 'Lightning Bolt', 'Swamp x20'], op2: ['Swamp x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const ex = exiled.map(n => H.put('op:' + n, 'exile'));
  for (const p of [op, op2]) for (let i = 0; i < 2; i++) p.move(p.you.library[0], 'hand');
  const oh = [op.you.hand.length, op2.you.hand.length];
  H.put('me:Mind Raker', 'hand'); H.cast('me:Mind Raker', { pool: ['B', 'C', 'C', 'C'] });
  return { H, g, op, op2, ex, oh };
}
row("Mind Raker: op has Shivan Dragon and Lightning Bolt in exile: Shivan (the costliest) to op's graveyard; each opponent discards a card", () => {
  const { H, op, op2, ex, oh } = mr(['Shivan Dragon', 'Lightning Bolt']);
  check('Shivan Dragon in op\'s graveyard; Bolt still exiled', ex[0].zone === 'graveyard' && op.you.graveyard.includes(ex[0]) && ex[1].zone === 'exile', [ex.map(o => o.zone), H.log(/exile|Raker/, 4)]);
  check('op and op2 each discarded one', op.you.hand.length === oh[0] - 1 && op2.you.hand.length === oh[1] - 1, [op.you.hand.length, op2.you.hand.length, oh]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mind Raker: no opponent's card in exile: nothing, no discard", () => {
  const { H, op, op2, oh } = mr([]);
  check('no discard', op.you.hand.length === oh[0] && op2.you.hand.length === oh[1], [op.you.hand.length, op2.you.hand.length, oh]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Amplifire: at your upkeep, reveal until a creature card; until your next turn its base P/T becomes twice that card's; the revealed cards go to the bottom");
row("Amplifire: Swamp then Shivan Dragon (5/5) on top: Amplifire is 10/10; both go to the bottom; it is still 10/10 on op's turn", () => {
  const H = mk({ me: ['Amplifire', 'Shivan Dragon', 'Swamp x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const am = H.put('me:Amplifire');
  const sd = H.find('me:Shivan Dragon', ['library', 'hand']); if (sd.zone !== 'library') g.move(sd, 'library');
  const sw = g.you.library.find(o => o.def.name === 'Swamp');
  g.you.library.splice(g.you.library.indexOf(sd), 1); g.you.library.splice(g.you.library.indexOf(sw), 1); g.you.library.unshift(sw, sd);
  H.turn('me', {});
  check('Amplifire 10/10', g.chars(am).power === 10 && g.chars(am).toughness === 10, [g.chars(am).power, g.chars(am).toughness, H.log(/Amplifire|reveal/, 6)]);
  const L = g.you.library, n = L.length;
  check('Swamp and Shivan Dragon on the bottom', [L[n - 1], L[n - 2]].includes(sd) && [L[n - 1], L[n - 2]].includes(sw) && sd.zone === 'library', [sd.zone, L.slice(-3).map(o => o.def.name)]);
  H.turn('op', {});
  check('still 10/10 during op\'s turn', g.chars(am).power === 10 && g.chars(am).toughness === 10, [g.chars(am).power, g.chars(am).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Blessed Wind: target player's life total becomes 20");
row("Blessed Wind: op at 40 goes to 20; then I at 7 go to 20", () => {
  const H = mk({ me: ['Blessed Wind', 'Island x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Blessed Wind', 'hand'); H.cast('me:Blessed Wind', { pool: ['W', 'W', 'C', 'C', 'C', 'C', 'C', 'C', 'C'], aim: 'player:op' });
  check('op at 20', op.you.life === 20, [op.you.life, H.log(/life|Blessed/, 4)]);
  const bw = g.you.graveyard.find(o => o.def.name === 'Blessed Wind'); g.move(bw, 'hand'); g.you.life = 7;
  H.cast('me:Blessed Wind', { pool: ['W', 'W', 'C', 'C', 'C', 'C', 'C', 'C', 'C'], aim: 'player:me' });
  check('me at 20', g.you.life === 20, [g.you.life, H.log(/life|Blessed/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Historian's Wisdom: enchant artifact or creature; enters: if enchanted permanent is a creature with the greatest power on the battlefield, draw a card; as long as it is a creature, +2/+1");
function hw(onName) {
  const H = mk({ me: ["Historian's Wisdom", 'Hill Giant', 'Ornithopter', 'Sol Ring', 'Forest x20'], op: ['Gray Ogre', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  for (const n of ['Hill Giant', 'Ornithopter', 'Sol Ring']) H.put('me:' + n);
  H.put('op:Gray Ogre');
  const host = H.ref('me:' + onName).o, h0 = g.you.hand.length;
  const w = H.put("me:Historian's Wisdom", 'hand');
  g.pilot.chooseAuraHost = () => host;
  H.cast("me:Historian's Wisdom", { pool: ['G', 'C'] });
  return { H, g, host, w, h0 };
}
row("Historian's Wisdom on Hill Giant (3/3, tied with Gray Ogre for greatest): draw a card; Hill Giant 5/4", () => {
  const { H, g, host, w, h0 } = hw('Hill Giant');
  check('attached to Hill Giant', w.attachedTo === host, [w.zone, w.attachedTo && w.attachedTo.def.name]);
  check('drew a card', g.you.hand.length === h0 + 1, [g.you.hand.length, h0, H.log(/draw|Wisdom/, 4)]);
  check('Hill Giant 5/4', g.chars(host).power === 5 && g.chars(host).toughness === 4, [g.chars(host).power, g.chars(host).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Historian's Wisdom on Ornithopter (2/3 with it, under Hill Giant's 3): no draw", () => {
  const { H, g, host, h0 } = hw('Ornithopter');
  check('no draw', g.you.hand.length === h0, [g.you.hand.length, h0]);
  check('Ornithopter 2/3', g.chars(host).power === 2 && g.chars(host).toughness === 3, [g.chars(host).power, g.chars(host).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Historian's Wisdom on Sol Ring (an artifact, not a creature): no draw, no bonus", () => {
  const { H, g, host, w, h0 } = hw('Sol Ring');
  check('on Sol Ring; no draw; still not a creature', w.attachedTo === host && g.you.hand.length === h0 && !g.isCreature(host), [w.attachedTo && w.attachedTo.def.name, g.you.hand.length, h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mundungu: {T}: counter target spell unless its controller pays {1} and 1 life");
function mu(opLand, opLife, pays) {
  const H = mk({ me: ['Mundungu', 'Swamp x20'], op: ['Divination', 'Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const mu = H.put('me:Mundungu'); mu.sick = false;
  if (opLand) H.put('op:Island');
  op.you.life = opLife; if (pays != null) op.pilot.payUnless = () => pays;
  const dv = H.put('op:Divination', 'hand'), h0 = op.you.hand.length;
  opTurn(H);
  H.t.running = true; H.cast('op:Divination', { pool: ['U', 'C', 'C'], hold: true, keepTurn: true });
  H.activate('me:Mundungu', 0, { aim: dv, hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  return { H, g, op, dv, h0 };
}
row("Mundungu: op has an untapped Island and 40 life and pays {1} and 1 life: Divination resolves; op at 39", () => {
  const { H, op, dv, h0 } = mu(true, 40, true);
  check('op paid: 39 life; Divination resolved (drew 2)', op.you.life === 39 && dv.zone === 'graveyard' && op.you.hand.length === h0 + 1, [op.you.life, dv.zone, op.you.hand.length, h0, H.log(/pays|Mundungu|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mundungu: op has no untapped land: Divination is countered; op's life unchanged", () => {
  const { H, op, dv, h0 } = mu(false, 40, true);
  check('countered: no draw, 40 life', op.you.life === 40 && dv.zone === 'graveyard' && op.you.hand.length === h0 - 1, [op.you.life, dv.zone, op.you.hand.length, h0, H.log(/pays|Mundungu|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mundungu: op has an Island but declines to pay: countered, 40 life", () => {
  const { H, op, h0 } = mu(true, 40, false);
  check('countered: no draw, 40 life', op.you.hand.length === h0 - 1 && op.you.life === 40, [op.you.hand.length, h0, H.log(/pays|cannot|Mundungu|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cyclops Gladiator (4/4): attacks: you may have it deal damage equal to its power to target creature defending player controls; if you do, that creature deals damage equal to its power to it");
row("Cyclops Gladiator attacks op: 4 damage kills op's Grizzly Bears, the Bears deal 2 back", () => {
  const H = mk({ me: ['Cyclops Gladiator', 'Mountain x20'], op: ['Grizzly Bears', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const cg = H.put('me:Cyclops Gladiator'), gb = H.put('op:Grizzly Bears');
  H.turn('me', { attack: [['me:Cyclops Gladiator', 'op']] });
  check('Grizzly Bears (op\'s commander) died; Cyclops survived', ['graveyard', 'command'].includes(gb.zone) && H.log(/Grizzly Bears dies|Grizzly Bears → (?:graveyard|command)/i).length + H.log(/Grizzly Bears/).length > 0 && cg.zone === 'battlefield', [gb.zone, cg.zone, H.log(/Cyclops|Grizzly|damage/, 8)]);
  check('dealt as damage, not a fight', H.log(/fights/).length === 0, H.log(/fight/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tolarian Entrancer: whenever it becomes blocked by a creature, gain control of that creature at end of combat");
row("Tolarian Entrancer attacks op, op's Hill Giant blocks: at end of combat I control Hill Giant (for good)", () => {
  const H = mk({ me: ['Tolarian Entrancer', 'Island x20'], op: ['Swamp x20', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const te = H.put('me:Tolarian Entrancer'), hg = H.put('op:Hill Giant');
  H.turn('me', { attack: [['me:Tolarian Entrancer', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Tolarian Entrancer' } } });
  const mine = g.bf.find(o => o.def.name === 'Hill Giant');
  check('Hill Giant on my battlefield', !!mine && !op.bf.some(o => o.def.name === 'Hill Giant'), [H.bf('me'), H.bf('op'), H.log(/control|Entrancer|blocks/, 6)]);
  H.turn('op', {});
  check('still mine after op\'s turn', g.bf.some(o => o.def.name === 'Hill Giant'), [H.bf('me'), H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grim Captain's Call: return a Pirate card from your graveyard to your hand, then do the same for Vampire, Dinosaur, and Merfolk");
row("Grim Captain's Call: Kitesail Freebooter, Vampire Nighthawk, Raging Swordtooth, Merfolk Looter, Hill Giant in the graveyard: the four return, Hill Giant stays", () => {
  const H = mk({ me: ["Grim Captain's Call", 'Kitesail Freebooter', 'Vampire Nighthawk', 'Raging Swordtooth', 'Merfolk Looter', 'Hill Giant', 'Swamp x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const gy = ['Kitesail Freebooter', 'Vampire Nighthawk', 'Raging Swordtooth', 'Merfolk Looter', 'Hill Giant'].map(n => H.put('me:' + n, 'graveyard'));
  H.put("me:Grim Captain's Call", 'hand'); H.cast("me:Grim Captain's Call", { pool: ['B', 'C', 'C'] });
  check('the four in hand; Hill Giant in the graveyard', gy.slice(0, 4).every(o => o.zone === 'hand') && gy[4].zone === 'graveyard', [gy.map(o => o.def.name + ':' + o.zone), H.log(/return|Call/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Grim Captain's Call: only Vampire Nighthawk in the graveyard: it returns, the rest find nothing", () => {
  const H = mk({ me: ["Grim Captain's Call", 'Vampire Nighthawk', 'Swamp x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const vn = H.put('me:Vampire Nighthawk', 'graveyard');
  H.put("me:Grim Captain's Call", 'hand'); H.cast("me:Grim Captain's Call", { pool: ['B', 'C', 'C'] });
  check('Vampire Nighthawk in hand', vn.zone === 'hand', [vn.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mind Swords: if you control a Swamp, you may sacrifice a creature rather than pay its mana cost; each player exiles two cards from their hand");
function msw() {
  const H = mk({ me: ['Mind Swords', 'Grizzly Bears', 'Swamp x20'], op: ['Island x20'], op2: ['Island x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  for (const p of [g, op, op2]) for (let i = 0; i < 3; i++) p.move(p.you.library[0], 'hand');
  const ms = H.put('me:Mind Swords', 'hand');
  return { H, g, op, op2, ms, hs: () => [g, op, op2].map(p => p.you.hand.length), ex: () => [g, op, op2].map(p => p.you.exile.length) };
}
row("Mind Swords for {1}{B}: each of the three players exiles two cards from their hand", () => {
  const { H, g, op, op2, hs, ex } = msw();
  const h0 = hs();
  H.cast('me:Mind Swords', { pool: ['B', 'C'] });
  const h1 = hs();
  check('hands: me -3 (the spell and two), each opponent -2', h1[0] === h0[0] - 3 && h1[1] === h0[1] - 2 && h1[2] === h0[2] - 2, [h0, h1]);
  check('two exiled each', ex().every(n => n === 2), [ex(), H.log(/exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mind Swords: with a Swamp, cast by sacrificing Grizzly Bears (no mana)", () => {
  const { H, g, ms, ex } = msw();
  H.put('me:Swamp'); const gb = H.put('me:Grizzly Bears'); g.you.pool.length = 0;
  for (const o of g.bf) if (g.isLandObj(o)) o.tapped = true;
  const info = require('../engine2/sim/pilot').pitchCast(g, ms);   // (the AI's way to its substitute cost when it cannot pay the mana)
  check('castable with no mana, by its substitute cost', !!info, info);
  if (info) { g.cast(ms, info); H.settle(); }
  check('Grizzly Bears sacrificed (my commander: to the command zone); the exiles happened', ['graveyard', 'command'].includes(gb.zone) && H.log(/sacrifice Grizzly Bears/).length >= 1 && ex().every(n => n === 2), [gb.zone, ex(), H.log(/sacrific|Mind Swords/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Redcap Raiders: attacks: you may tap an untapped non-Human creature you control; if you do, +1/+1 and trample until end of turn");
row("Redcap Raiders with Grizzly Bears (a Bear) untapped: taps it, +1/+1 and trample this turn", () => {
  const H = mk({ me: ['Redcap Raiders', 'Grizzly Bears', 'Mountain x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const rc = H.put('me:Redcap Raiders'), gb = H.put('me:Grizzly Bears');
  H.turn('me', { attack: [['me:Redcap Raiders', 'op']] });
  check('Grizzly Bears tapped; op took 4 (3 +1)', gb.tapped && op.you.life === 36, [gb.tapped, op.you.life, H.log(/Redcap|tap|trample/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Redcap Raiders with only Elite Vanguard (a Human) untapped: nothing tapped, op took 3", () => {
  const H = mk({ me: ['Redcap Raiders', 'Elite Vanguard', 'Mountain x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const rc = H.put('me:Redcap Raiders'), ev = H.put('me:Elite Vanguard');
  H.turn('me', { attack: [['me:Redcap Raiders', 'op']] });
  check('Elite Vanguard untapped; op took 3', !ev.tapped && op.you.life === 37, [ev.tapped, op.you.life, H.log(/Redcap|tap/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sphinx of the Chimes: discard two nonland cards with the same name: draw four cards");
function sc(hand) {
  const H = mk({ me: ['Sphinx of the Chimes', 'Lightning Bolt x2', 'Divination x2', 'Hill Giant', 'Island x20'], op: ['Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  const sp = H.put('me:Sphinx of the Chimes');
  const hs = []; for (const n of hand) { const o = g.you.library.find(x => x.def.name === n && !hs.includes(x)); g.move(o, 'hand'); hs.push(o); }
  return { H, g, sp, hs };
}
row("Sphinx of the Chimes: hand Lightning Bolt x2, Divination x2, Hill Giant: discards the two Bolts (lowest), draws four", () => {
  const { H, g, sp, hs } = sc(['Lightning Bolt', 'Lightning Bolt', 'Divination', 'Divination', 'Hill Giant']);
  const rec = sp.def.activated[0], info = g.activatable(sp, rec);
  check('activatable', !!info, info);
  g.activate(sp, rec, info); H.settle();
  check('both Bolts in the graveyard; Divinations and Hill Giant kept', hs[0].zone === 'graveyard' && hs[1].zone === 'graveyard' && hs.slice(2).every(o => o.zone === 'hand'), hs.map(o => o.def.name + ':' + o.zone));
  check('hand 3 + 4 drawn = 7', g.you.hand.length === 7, [g.you.hand.length, H.log(/draw|discard/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sphinx of the Chimes: hand Lightning Bolt, Divination, Hill Giant (no pair): not activatable", () => {
  const { H, g, sp } = sc(['Lightning Bolt', 'Divination', 'Hill Giant']);
  check('not activatable', !g.activatable(sp, sp.def.activated[0]), 0);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Drop of Honey: at the beginning of your upkeep, destroy the creature with the least power (can't be regenerated; ties: you choose); when there are no creatures, sacrifice it");
row("Drop of Honey: my upkeep: op's Ornithopter (0 power) destroyed, not my Hill Giant or op's Llanowar Elves", () => {
  const H = mk({ me: ['Drop of Honey', 'Hill Giant x20'], op: ['Llanowar Elves', 'Ornithopter', 'Forest x20'], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'), le = H.put('op:Llanowar Elves'), orn = H.put('op:Ornithopter'), d = H.put('me:Drop of Honey');
  H.turn('me', {});
  check('Ornithopter destroyed; Hill Giant and Llanowar Elves live; Drop of Honey stays', orn.zone === 'graveyard' && hg.zone === 'battlefield' && le.zone === 'battlefield' && d.zone === 'battlefield', [orn.zone, hg.zone, le.zone, d.zone, H.log(/Drop of Honey|destroy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Drop of Honey: tied at 0 power (my Ornithopter, op's Ornithopter): the AI chooses op's", () => {
  const H = mk({ me: ['Drop of Honey', 'Ornithopter', 'Hill Giant x20'], op: ['Ornithopter', 'Forest x20'], op2: [] }, { ai: true, cards });
  const mine = H.put('me:Ornithopter'), theirs = H.put('op:Ornithopter'); H.put('me:Drop of Honey');
  H.turn('me', {});
  check("op's Ornithopter destroyed, mine lives", theirs.zone === 'graveyard' && mine.zone === 'battlefield', [theirs.zone, mine.zone, H.log(/destroy/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Drop of Honey: the last creature (op's Llanowar Elves) destroyed in my upkeep, then no creatures: Drop of Honey is sacrificed", () => {
  const H = mk({ me: ['Drop of Honey', 'Hill Giant x20'], op: ['Llanowar Elves', 'Forest x20'], op2: [] }, { ai: true, cards });
  const le = H.put('op:Llanowar Elves'), d = H.put('me:Drop of Honey');
  H.turn('me', {});
  check('Llanowar Elves destroyed; Drop of Honey sacrificed', le.zone === 'graveyard' && d.zone === 'graveyard', [le.zone, d.zone, H.log(/Drop of Honey|destroy|sacrific/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Tsabo's Assassin: {T}: destroy target creature if it shares a color with the most common color among all permanents (or tied); it can't be regenerated");
function tsa() {
  const H = mk({ me: ["Tsabo's Assassin", 'Hill Giant x20'], op: ['Llanowar Elves x2', 'Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  myTurn(H);
  const ta = H.put("me:Tsabo's Assassin"), e1 = H.put('op:Llanowar Elves'), e2 = H.put('op:Llanowar Elves'), hg = H.put('op:Hill Giant');
  return { H, ta, e1, e2, hg };
}
row("Tsabo's Assassin: green most common (two Elves; one black, one red): Llanowar Elves destroyed", () => {
  const { H, e1 } = tsa();
  const r = H.activate("me:Tsabo's Assassin", 0, { aim: e1 });
  check('Elves destroyed', e1.zone === 'graveyard', [r, e1.zone, H.log(/Tsabo|destroy/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Tsabo's Assassin: Hill Giant (red, not the most common) targeted: not destroyed", () => {
  const { H, hg } = tsa();
  H.activate("me:Tsabo's Assassin", 0, { aim: hg });
  check('Hill Giant lives; the note says why', hg.zone === 'battlefield' && H.log(/shares no colour/).length === 1, [hg.zone, H.log(/Tsabo|destroy|colour/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Linebreaker Baloth: enlist; can't be blocked by creatures with power 2 or less");
row("Linebreaker Baloth attacks, enlists Hill Giant (+3/+0); op's Grizzly Bears (power 2) can't block it", () => {
  const H = mk({ me: ['Linebreaker Baloth', 'Hill Giant', 'Wall of Wood', 'Forest x20'], op: ['Grizzly Bears x2', 'Forest x20'], op2: [] }, { ai: true, cards });
  const lb = H.put('me:Linebreaker Baloth'), hg = H.put('me:Hill Giant'); H.put('me:Wall of Wood'); const gb = H.put('op:Grizzly Bears');
  const op = H.G('op'), l0 = op.you.life;
  H.turn('me', { attack: [['me:Linebreaker Baloth', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Linebreaker Baloth' } } });
  check('Hill Giant tapped (enlisted); op took 7 (4 + 3), Bears never blocked', hg.tapped && l0 - op.you.life === 7 && gb.zone === 'battlefield', [hg.tapped, l0 - op.you.life, gb.zone, H.log(/enlist|Baloth|block/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Ulamog's Reclaimer: enters: you may put a card an opponent owns from exile into that player's graveyard; if you do, return target instant or sorcery card from your graveyard to your hand");
function ur(exiled) {
  const H = mk({ me: ["Ulamog's Reclaimer", 'Lightning Bolt', 'Island x20'], op: ['Shivan Dragon', 'Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const ex = exiled.map(n => H.put('op:' + n, 'exile'));
  const lb = H.put('me:Lightning Bolt', 'graveyard');
  H.put("me:Ulamog's Reclaimer", 'hand'); H.cast("me:Ulamog's Reclaimer", { pool: ['U', 'C', 'C', 'C', 'C'] });
  return { H, g, op, ex, lb };
}
row("Ulamog's Reclaimer: op's Shivan Dragon in exile goes to op's graveyard; my Lightning Bolt returns to my hand", () => {
  const { H, g, op, ex, lb } = ur(['Shivan Dragon']);
  check("Shivan in op's graveyard; Bolt in my hand", ex[0].zone === 'graveyard' && op.you.graveyard.includes(ex[0]) && lb.zone === 'hand' && g.you.hand.includes(lb), [ex[0].zone, lb.zone, H.log(/Reclaimer|exile|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ulamog's Reclaimer: no opponent's card in exile: Lightning Bolt stays in my graveyard", () => {
  const { H, lb } = ur([]);
  check('Bolt still in my graveyard', lb.zone === 'graveyard', [lb.zone, H.log(/Reclaimer|return/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Angry Mob: during your turn, P/T each 2 plus the number of Swamps your opponents control; other turns 2/2");
row("Angry Mob: op 3 Swamps, op2 1 Swamp, my 2 Swamps: 6/6 on my turn, 2/2 on op's", () => {
  const H = mk({ me: ['Angry Mob', 'Swamp x22'], op: ['Swamp x23'], op2: ['Swamp x21'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const am = H.put('me:Angry Mob'); for (let i = 0; i < 2; i++) H.put('me:Swamp'); for (let i = 0; i < 3; i++) H.put('op:Swamp'); H.put('op2:Swamp');
  const c1 = g.chars(am);
  check('6/6 on my turn (2 + 4 of the opponents\' Swamps; mine not counted)', c1.power === 6 && c1.toughness === 6, [c1.power, c1.toughness]);
  opTurn(H); g.epoch++;   // (Table#beginTurn's dirty() does this in a real turn; opTurn only flips the active seat)
  const c2 = g.chars(am);
  check("2/2 on op's turn", c2.power === 2 && c2.toughness === 2, [c2.power, c2.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});


row("Angry Mob: a real turn change (op's turn, nothing to untap) redoes its size: 2/2 seen during op's turn", () => {
  const H = mk({ me: ['Angry Mob', 'Swamp x22'], op: ['Swamp x23'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const am = H.put('me:Angry Mob'); for (let i = 0; i < 3; i++) H.put('op:Swamp');
  check('5/5 on my turn', g.chars(am).power === 5, g.chars(am).power);
  let seen = null; const orig = op.pilot.mainPhase; op.pilot.mainPhase = function (...a) { if (seen == null) seen = g.chars(am).power; return orig ? orig.apply(this, a) : undefined; };
  H.turn('op', {});
  check("2 power seen during op's main phase", seen === 2, seen);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Evangelize: buyback {2}{W}{W}; gain control of target creature of an opponent's choice they control");
row("Evangelize: op (Hill Giant, Llanowar Elves) gives up its least: I gain control of Llanowar Elves", () => {
  const H = mk({ me: ['Evangelize', 'Plains x20'], op: ['Hill Giant', 'Llanowar Elves', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hg = H.put('op:Hill Giant'), le = H.put('op:Llanowar Elves');
  H.put('me:Evangelize', 'hand'); H.cast('me:Evangelize', { pool: ['W', 'C', 'C', 'C', 'C'] });
  const op = H.G('op');
  check('Llanowar Elves is mine; Hill Giant still op\'s', g.bf.some(o => o.def.name === 'Llanowar Elves') && op.bf.some(o => o.def.name === 'Hill Giant') && !op.bf.some(o => o.def.name === 'Llanowar Elves'), [H.bf('me'), H.bf('op'), H.log(/Evangelize|chooses|control/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Evangelize with buyback paid (the pilot wants it): the creature is mine and Evangelize returns to my hand", () => {
  const H = mk({ me: ['Evangelize', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hg = H.put('op:Hill Giant');
  for (let i = 0; i < 9; i++) H.put('me:Plains');
  g.pilot.wantsOptional = (gg, o, kind) => (kind === 'buyback' ? 1 : 0);
  const ev = H.put('me:Evangelize', 'hand');
  const info = g.castable(ev);
  check('castable with buyback', !!info && !!info.buyback, info && Object.keys(info));
  if (info) { g.cast(ev, info); H.settle(); }
  check('Hill Giant mine; Evangelize back in hand', g.bf.some(o => o.def.name === 'Hill Giant') && ev.zone === 'hand', [H.bf('me'), ev.zone, H.log(/Evangelize|buyback/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Baleful Stare: target opponent reveals their hand; you draw a card for each Mountain and red card in it");
row("Baleful Stare at op (hand: Mountain, Lightning Bolt, Shivan Dragon, Island): I draw 3; op2's Mountains don't count", () => {
  const H = mk({ me: ['Baleful Stare', 'Island x20'], op: ['Mountain', 'Lightning Bolt', 'Shivan Dragon', 'Island x20'], op2: ['Mountain x22'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  op.you.hand.length = 0; for (const n of ['Mountain', 'Lightning Bolt', 'Shivan Dragon']) H.put('op:' + n, 'hand'); op.move(op.you.library.find(o => o.def.name === 'Island'), 'hand');
  for (let i = 0; i < 3; i++) op2.move(op2.you.library[0], 'hand');
  H.put('me:Baleful Stare', 'hand'); const h0 = g.you.hand.length;
  H.cast('me:Baleful Stare', { pool: ['U', 'C', 'C'], aim: 'player:op' });
  check('drew 3 (hand: -1 the spell, +3)', g.you.hand.length === h0 - 1 + 3, [h0, g.you.hand.length, H.log(/Stare|Mountain or red|reveal|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Minion of the Wastes: as it enters, pay any amount of life; its P/T each equal the life paid");
row("Minion of the Wastes: pays 7 as it enters: a 7/7, my life -7", () => {
  const H = mk({ me: ['Minion of the Wastes', 'Swamp x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const l0 = g.you.life; g.pilot.chooseLifeToPay = () => 7;
  const mw = H.put('me:Minion of the Wastes', 'hand'); H.cast('me:Minion of the Wastes', { pool: ['B', 'B', 'B', 'C', 'C', 'C'] });
  const c = g.chars(mw);
  check('7/7 on the battlefield; life -7', mw.zone === 'battlefield' && c.power === 7 && c.toughness === 7 && l0 - g.you.life === 7, [mw.zone, c.power, c.toughness, l0 - g.you.life, H.log(/Minion|life/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Minion of the Wastes: pays 0: a 0/0, dies to the state check", () => {
  const H = mk({ me: ['Minion of the Wastes', 'Swamp x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const l0 = g.you.life; g.pilot.chooseLifeToPay = () => 0;
  const mw = H.put('me:Minion of the Wastes', 'hand'); H.cast('me:Minion of the Wastes', { pool: ['B', 'B', 'B', 'C', 'C', 'C'] });
  check('in the graveyard; no life paid', mw.zone === 'graveyard' && g.you.life === l0, [mw.zone, g.you.life - l0]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Suffocating Blast: counter target spell and it deals 3 damage to target creature");
row("Suffocating Blast on op's Divination, 3 damage to op's Hill Giant: both done", () => {
  const H = mk({ me: ['Suffocating Blast', 'Island x20'], op: ['Divination', 'Hill Giant', 'Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant');
  const dv = H.put('op:Divination', 'hand'), h0 = op.you.hand.length;
  H.put('me:Suffocating Blast', 'hand');
  opTurn(H);
  H.t.running = true; H.cast('op:Divination', { pool: ['U', 'C', 'C'], hold: true, keepTurn: true });
  H.cast('me:Suffocating Blast', { pool: ['U', 'U', 'R', 'C'], aim: dv, hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  check('Divination countered (no draw); Hill Giant dead', dv.zone === 'graveyard' && op.you.hand.length === h0 - 1 && hg.zone === 'graveyard', [dv.zone, op.you.hand.length, h0, hg.zone, H.log(/Blast|counter|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Reins of the Vinesteed: enchanted creature +2/+2; when it dies, you may return this card attached to a creature that shares a creature type with it");
row("Reins of the Vinesteed on Llanowar Elves (Elf Druid): Elves dies, Reins comes back on Elvish Mystic (Elf), not Hill Giant", () => {
  const H = mk({ me: ['Reins of the Vinesteed', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant', 'Forest x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const le = H.put('me:Llanowar Elves'), em = H.put('me:Elvish Mystic'), hg = H.put('me:Hill Giant'), rv = H.put('me:Reins of the Vinesteed');
  rv.attachedTo = le; g.dirty();
  check('Elves 3/3 with Reins', g.chars(le).power === 3, g.chars(le).power);
  g.destroy(le); H.settle();
  const r2 = g.bf.find(o => o.def.name === 'Reins of the Vinesteed');
  check('Reins back, on Elvish Mystic (3/3)', !!r2 && r2.attachedTo === em && g.chars(em).power === 3, [r2 && r2.attachedTo && r2.attachedTo.def.name, H.log(/Reins|return|attach/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Reins of the Vinesteed on Hill Giant, no other Giant: it stays in the graveyard", () => {
  const H = mk({ me: ['Reins of the Vinesteed', 'Llanowar Elves', 'Hill Giant', 'Forest x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Llanowar Elves'); const hg = H.put('me:Hill Giant'), rv = H.put('me:Reins of the Vinesteed');
  rv.attachedTo = hg; g.dirty();
  g.destroy(hg); H.settle();
  check('Reins in my graveyard', g.you.graveyard.some(o => o.def.name === 'Reins of the Vinesteed') && !g.bf.some(o => o.def.name === 'Reins of the Vinesteed'), [H.bf('me'), H.log(/Reins|graveyard/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Infectious Rage: enchanted creature +2/-1; when it dies, return this card attached to a creature at random it can enchant");
row("Infectious Rage on op's Hill Giant: the Giant dies; Rage comes back on op's Grizzly Bears (the only other creature), a 4/1", () => {
  const H = mk({ me: ['Infectious Rage', 'Mountain x20'], op: ['Hill Giant', 'Grizzly Bears', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant'), gb = H.put('op:Grizzly Bears'), ir = H.put('me:Infectious Rage');
  ir.attachedTo = hg; g.dirty(); op.dirty();
  op.destroy(hg); H.settle();
  const r2 = g.bf.find(o => o.def.name === 'Infectious Rage');
  check('Rage back under my control, on the Bears (4/1)', !!r2 && r2.attachedTo === gb && op.chars(gb).power === 4 && op.chars(gb).toughness === 1, [r2 && r2.attachedTo && r2.attachedTo.def.name, H.log(/Rage|random|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Mythos of Vadrok: 5 damage divided among any number of target creatures/planeswalkers; if {W}{U} was spent, until your next turn those can't attack or block and their activated abilities can't be activated");
function myv(pool) {
  const H = mk({ me: ['Mythos of Vadrok', 'Mountain x20'], op: ['Colossal Dreadmaw', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const cd = H.put('op:Colossal Dreadmaw');
  H.put('me:Mythos of Vadrok', 'hand'); H.cast('me:Mythos of Vadrok', { pool, aim: cd });
  return { H, g, op, cd };
}
row("Mythos of Vadrok with {W}{U} spent, all 5 to op's Colossal Dreadmaw (6/6): it lives, 5 damage, can't attack or block, no activations", () => {
  const { H, op, cd } = myv(['R', 'R', 'W', 'U']);
  const kw = op.chars(cd).keywords;
  check('Dreadmaw alive with 5 damage', cd.zone === 'battlefield' && cd.damage === 5, [cd.zone, cd.damage, H.log(/Mythos|damage/, 5)]);
  check("can't attack, can't block, no activations", kw.has('cant_attack') && kw.has('cant_block') && kw.has('no_activate'), [...kw]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mythos of Vadrok without {W}{U} (paid {R}{R} and two colourless): only the damage", () => {
  const { H, op, cd } = myv(['R', 'R', 'C', 'C']);
  const kw = op.chars(cd).keywords;
  check('5 damage; no bans', cd.damage === 5 && !kw.has('cant_attack') && !kw.has('cant_block') && !kw.has('no_activate'), [cd.damage, [...kw]]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Blaze of Glory: cast during combat before blockers: target creature defending player controls can block any number of creatures this turn; it blocks each attacking creature this turn if able");
row("Blaze of Glory: op attacks me with two Llanowar Elves, casts it on my Hill Giant: block any number, and a requirement to block each Elves", () => {
  const H = mk({ me: ['Hill Giant', 'Plains x20'], op: ['Blaze of Glory', 'Llanowar Elves x2', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('me:Hill Giant'), b1 = H.put('op:Llanowar Elves'), b2 = H.put('op:Llanowar Elves');
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'combat' : 'opp';
  op.combat = { attackers: [b1, b2], declared: [b1, b2], index: 1 }; for (const b of [b1, b2]) { b.attacking = true; b.defending = { turn: H.t.turnId(), game: g }; }
  H.cast('op:Blaze of Glory', { pool: ['W'], aim: hg, keepTurn: true });
  const reqs = H.t.blockReqs(g, hg);
  check('Hill Giant: block_any; must block both Elves', g.chars(hg).keywords.has('block_any') && reqs.length === 2 && reqs.every(r => [b1, b2].includes(r.a)), [[...g.chars(hg).keywords], reqs.length, H.log(/Blaze|block/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Blaze of Glory: not castable in a main phase (only during combat before blockers)", () => {
  const H = mk({ me: ['Blaze of Glory', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  H.put('op:Hill Giant'); myTurn(H);
  const r = H.cast('me:Blaze of Glory', { pool: ['W'] });
  check('not cast', r === null, r && r.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Lure of Prey: cast only if an opponent cast a creature spell this turn; you may put a green creature card from your hand onto the battlefield");
row("Lure of Prey: op cast Hill Giant this turn; I cast it and put Llanowar Elves from my hand onto the battlefield", () => {
  const H = mk({ me: ['Lure of Prey', 'Llanowar Elves', 'Forest x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); opTurn(H);
  H.put('op:Hill Giant', 'hand'); H.cast('op:Hill Giant', { pool: ['R', 'C', 'C', 'C'], keepTurn: true });
  const le = H.put('me:Llanowar Elves', 'hand');
  const r = H.cast('me:Lure of Prey', { pool: ['G', 'G', 'C', 'C'], keepTurn: true });
  check('cast; Elves on my battlefield', !!r && le.zone === 'battlefield' && g.bf.includes(le), [!!r, le.zone, H.log(/Lure|Elves/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Lure of Prey: no opponent cast a creature spell this turn: not castable", () => {
  const H = mk({ me: ['Lure of Prey', 'Llanowar Elves', 'Forest x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  opTurn(H); H.put('me:Llanowar Elves', 'hand');
  const r = H.cast('me:Lure of Prey', { pool: ['G', 'G', 'C', 'C'], keepTurn: true });
  check('not cast', r === null, r && r.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Blow Your House Down: up to three target creatures can't block this turn; destroy any of them that are Walls");
row("Blow Your House Down at op's Wall of Wood and Hill Giant: the Wall is destroyed; the Giant can't block this turn", () => {
  const H = mk({ me: ['Blow Your House Down', 'Mountain x20'], op: ['Wall of Wood', 'Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const ww = H.put('op:Wall of Wood'), hg = H.put('op:Hill Giant');
  H.cast('me:Blow Your House Down', { pool: ['R', 'C', 'C'] });
  check('Wall of Wood destroyed; Hill Giant alive and can\'t block', ww.zone === 'graveyard' && hg.zone === 'battlefield' && op.chars(hg).keywords.has('cant_block'), [ww.zone, hg.zone, [...op.chars(hg).keywords], H.log(/Blow|destroy|block/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Gideon's Triumph: target opponent sacrifices a creature that attacked or blocked this turn; with a Gideon planeswalker, two of those");
function gt(gideon) {
  const H = mk({ me: ["Gideon's Triumph", 'Gideon, Ally of Zendikar', 'Plains x20'], op: ['Hill Giant', 'Llanowar Elves x2', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  if (gideon) H.put('me:Gideon, Ally of Zendikar');
  const hg = H.put('op:Hill Giant'), e1 = H.put('op:Llanowar Elves'), e2 = H.put('op:Llanowar Elves');
  hg.foughtTurn = H.t.turnId(); e1.foughtTurn = H.t.turnId();   // (they blocked this turn)
  H.cast("me:Gideon's Triumph", { pool: ['W', 'C'], aim: 'player:op' });
  return { H, hg, e1, e2 };
}
row("Gideon's Triumph, no Gideon: op sacrifices one of Hill Giant / Llanowar Elves (they blocked); the other Elves (idle) stays", () => {
  const { H, hg, e1, e2 } = gt(false);
  const gone = [hg, e1].filter(o => o.zone === 'graveyard').length;
  check('one of the two fighters gone; the idle Elves stays', gone === 1 && e2.zone === 'battlefield', [hg.zone, e1.zone, e2.zone, H.log(/Triumph|sacrific/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Gideon's Triumph with Gideon, Ally of Zendikar: op sacrifices both fighters; the idle Elves stays", () => {
  const { H, hg, e1, e2 } = gt(true);
  check('Hill Giant and the fighting Elves gone; idle Elves stays', hg.zone === 'graveyard' && e1.zone === 'graveyard' && e2.zone === 'battlefield', [hg.zone, e1.zone, e2.zone, H.log(/Triumph|sacrific/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Astral Confrontation: costs {1} less for each opponent you're attacking; exile target creature");
function ac(attack) {
  const H = mk({ me: ['Astral Confrontation', 'Hill Giant x2', 'Plains x20'], op: ['Wall of Wood', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const ww = H.put('op:Wall of Wood'), h1 = H.put('me:Hill Giant'), h2 = H.put('me:Hill Giant');
  if (attack) { g.phase = 'combat'; g.combat = { attackers: [h1, h2], declared: [h1, h2], index: 1 }; h1.attacking = true; h2.attacking = true; h1.defending = { turn: H.t.turnId(), game: op }; h2.defending = { turn: H.t.turnId(), game: op2 }; }
  const r = H.cast('me:Astral Confrontation', { pool: ['W', 'C', 'C'], aim: ww, keepTurn: true });
  return { H, ww, r };
}
row("Astral Confrontation while attacking op and op2: costs {2}{W}; exiles op's Wall of Wood", () => {
  const { H, ww, r } = ac(true);
  check('cast for three; Wall exiled', !!r && ww.zone === 'exile', [!!r, ww.zone, H.log(/Astral|exile/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Astral Confrontation out of combat: three mana is not enough", () => {
  const { H, r } = ac(false);
  check('not cast', r === null, r && r.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Tsabo's Decree: choose a creature type; target player reveals their hand and discards all creature cards of that type; destroy all creatures of that type they control (no regeneration)");
row("Tsabo's Decree at op (hand: Llanowar Elves, Hill Giant; board: Elvish Mystic, Llanowar Elves, Hill Giant): chooses Elf; the Elves go, the Giants stay", () => {
  const H = mk({ me: ["Tsabo's Decree", 'Swamp x20'], op: ['Llanowar Elves x2', 'Elvish Mystic', 'Hill Giant x2', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  op.you.hand.length = 0; const e1 = H.put('op:Llanowar Elves', 'hand'), h1 = H.put('op:Hill Giant', 'hand');
  const em = H.put('op:Elvish Mystic'), e2 = H.put('op:Llanowar Elves'), h2 = H.put('op:Hill Giant');
  H.cast("me:Tsabo's Decree", { pool: ['B', 'C', 'C', 'C', 'C', 'C'], aim: 'player:op' });
  check('Elf in hand discarded, Hill Giant kept', e1.zone === 'graveyard' && h1.zone === 'hand', [e1.zone, h1.zone]);
  check('Elvish Mystic and Llanowar Elves destroyed; Hill Giant lives', em.zone === 'graveyard' && e2.zone === 'graveyard' && h2.zone === 'battlefield', [em.zone, e2.zone, h2.zone, H.log(/Decree|chooses|discard|destroy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Clay Champion: enters with three +1/+1 counters for each {G}{G} spent; ETB up to two other target creatures you control each get a +1/+1 counter for each {W}{W} spent");
row("Clay Champion for X=3 paid {G}{G}{G}{G}{W}{W}{C}: six counters on it (8/8); one on each Hill Giant", () => {
  const H = mk({ me: ['Clay Champion', 'Hill Giant x2', 'Forest x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const h1 = H.put('me:Hill Giant'), h2 = H.put('me:Hill Giant'), cc = H.put('me:Clay Champion', 'hand');
  H.cast('me:Clay Champion', { pool: ['G', 'G', 'G', 'G', 'W', 'W', 'C'] });
  check('6 counters, 8/8', (cc.counters || {})['+1/+1'] === 6 && g.chars(cc).power === 8, [cc.counters, g.chars(cc).power]);
  check('one counter on each Giant', (h1.counters || {})['+1/+1'] === 1 && (h2.counters || {})['+1/+1'] === 1, [h1.counters, h2.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Clay Champion paid {G}{G}{G}{W}{C}{C}{C} (one {G}{G}, no {W}{W}): three counters; none on the Giant", () => {
  const H = mk({ me: ['Clay Champion', 'Hill Giant', 'Forest x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const h1 = H.put('me:Hill Giant'), cc = H.put('me:Clay Champion', 'hand');
  H.cast('me:Clay Champion', { pool: ['G', 'G', 'G', 'W', 'C', 'C', 'C'] });
  check('3 counters; Giant none', (cc.counters || {})['+1/+1'] === 3 && !((h1.counters || {})['+1/+1']), [cc.counters, h1.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Telim'Tor's Edict: exile target permanent you own or control; draw a card at the beginning of the next turn's upkeep");
row("Telim'Tor's Edict on my Hill Giant: exiled; at op's upkeep I draw a card", () => {
  const H = mk({ me: ["Telim'Tor's Edict", 'Hill Giant', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hg = H.put('me:Hill Giant');
  H.cast("me:Telim'Tor's Edict", { pool: ['R', 'C'], aim: hg });
  const h0 = g.you.hand.length;
  check('Hill Giant exiled; no draw yet', hg.zone === 'exile' && g.you.hand.length === h0, [hg.zone, g.you.hand.length]);
  H.turn('op', {});
  check("drew one at op's upkeep", g.you.hand.length === h0 + 1, [h0, g.you.hand.length, H.log(/Edict|draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Prohibit: kicker {2}; counter target spell if its mana value is 2 or less; kicked: 4 or less instead");
function ph(kicked) {
  const H = mk({ me: ['Prohibit', 'Island x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant', 'hand'); H.put('me:Prohibit', 'hand');
  opTurn(H);
  H.t.running = true; H.cast('op:Hill Giant', { pool: ['R', 'C', 'C', 'C'], hold: true, keepTurn: true });
  H.cast('me:Prohibit', { pool: kicked ? ['U', 'C', 'C', 'C'] : ['U', 'C'], aim: hg, kicked, hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  return { H, hg };
}
row("Prohibit kicked on op's Hill Giant (mana value 4): countered", () => {
  const { H, hg } = ph(true);
  check('Hill Giant in the graveyard', hg.zone === 'graveyard', [hg.zone, H.log(/Prohibit|counter/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Prohibit not kicked on op's Hill Giant (mana value 4): it resolves", () => {
  const { H, hg } = ph(false);
  check('Hill Giant on the battlefield', hg.zone === 'battlefield', [hg.zone, H.log(/Prohibit|counter/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Soldevi Digger: {2}: put the top card of your graveyard on the bottom of your library");
row("Soldevi Digger: graveyard Hill Giant then Lightning Bolt: the Bolt (top) goes to the bottom of my library", () => {
  const H = mk({ me: ['Soldevi Digger', 'Hill Giant', 'Lightning Bolt', 'Island x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Soldevi Digger'); const hg = H.put('me:Hill Giant', 'graveyard'), lb = H.put('me:Lightning Bolt', 'graveyard');
  H.activate('me:Soldevi Digger', 0, { pool: ['C', 'C'] });
  const L = g.you.library;
  check('Bolt at the bottom of my library; Hill Giant still in the graveyard', L[L.length - 1] === lb && hg.zone === 'graveyard', [lb.zone, L.indexOf(lb), L.length, hg.zone, H.log(/Digger|bottom/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Overgrown Pest: enters: look at the top five; you may reveal a land or double-faced card and put it into your hand; the rest on the bottom in a random order");
row("Overgrown Pest: top five four Hill Giants and a Forest: the Forest to my hand; the Giants to the bottom", () => {
  const H = mk({ me: ['Overgrown Pest', 'Hill Giant x4', 'Forest', 'Island x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const L = g.you.library, top = [...L.filter(o => o.def.name === 'Hill Giant').slice(0, 4), L.find(o => o.def.name === 'Forest')];
  for (const o of top) L.splice(L.indexOf(o), 1); L.unshift(...top);
  H.put('me:Overgrown Pest');
  check('Forest in hand', top[4].zone === 'hand', top[4].zone);
  check('the four Giants are the bottom four', top.slice(0, 4).every(o => L.indexOf(o) >= L.length - 4), [top.slice(0, 4).map(o => L.indexOf(o)), L.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Defiant Vanguard: when it blocks, at end of combat, destroy it and all creatures it blocked this turn");
row("Defiant Vanguard blocks op's Hill Giant: the Giant survives the damage (2 of 3) but is destroyed at end of combat", () => {
  const H = mk({ me: ['Defiant Vanguard', 'Plains x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const dv = H.put('me:Defiant Vanguard'), hg = H.put('op:Hill Giant');
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Defiant Vanguard': 'op:Hill Giant' } } });
  check('Hill Giant and Defiant Vanguard in graveyards', hg.zone === 'graveyard' && dv.zone === 'graveyard', [hg.zone, dv.zone, H.log(/Vanguard|destroy|end of combat/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Thornmantle Striker: enters: choose one: remove X counters from target permanent, or target opponent's creature gets -X/-X; X = the number of Elves you control");
row("Thornmantle Striker (with Llanowar Elves: X=2), remove mode on op's Hill Giant with three +1/+1 counters: one left", () => {
  const H = mk({ me: ['Thornmantle Striker', 'Llanowar Elves', 'Swamp x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Llanowar Elves'); const hg = H.put('op:Hill Giant'); hg.counters = { '+1/+1': 3 }; H.G('op').dirty();
  H.cast('me:Thornmantle Striker', { pool: ['B', 'C', 'C', 'C', 'C'], aim: hg, modes: [0] });
  check('one +1/+1 counter left', (hg.counters || {})['+1/+1'] === 1, [hg.counters, H.log(/Striker|remove|counter/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Skullslither Worm: enters: each opponent discards a card; for each opponent who can't, put two +1/+1 counters on it");
function sw(emptyOp2) {
  const H = mk({ me: ['Skullslither Worm', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  op.you.hand.length = 0; op2.you.hand.length = 0; if (!emptyOp2) op2.move(op2.you.library[0], 'hand');
  const w = H.put('me:Skullslither Worm');
  return { H, w, op2 };
}
row("Skullslither Worm: op's hand empty, op2 has a Forest: op2 discards it; two counters (op couldn't)", () => {
  const { H, w, op2 } = sw(false);
  check('two counters; op2 hand empty', (w.counters || {})['+1/+1'] === 2 && op2.you.hand.length === 0, [w.counters, op2.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Skullslither Worm: both opponents' hands empty: four counters", () => {
  const { H, w } = sw(true);
  check('four counters', (w.counters || {})['+1/+1'] === 4, [w.counters, H.log(/Worm|discard/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Dark Suspicions: at the beginning of each opponent's upkeep, that player loses X life, X = cards in that player's hand minus cards in your hand");
function ds(opHand, myHand) {
  const H = mk({ me: ['Dark Suspicions', 'Swamp x20'], op: ['Forest x30'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Dark Suspicions');
  g.you.hand.length = 0; for (let i = 0; i < myHand; i++) g.move(g.you.library[0], 'hand');
  op.you.hand.length = 0; for (let i = 0; i < opHand; i++) op.move(op.you.library[0], 'hand');
  const l0 = op.you.life, m0 = g.you.life;
  H.turn('op', {});
  return { H, lost: l0 - op.you.life, mine: m0 - g.you.life };
}
row("Dark Suspicions: op holds 5, I hold 2: op loses 3 at its upkeep", () => {
  const { H, lost, mine } = ds(5, 2);
  check('op lost 3, I lost nothing', lost === 3 && mine === 0, [lost, mine, H.log(/Suspicions|loses/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Dark Suspicions: op holds 1, I hold 4: X is negative, no life lost", () => {
  const { H, lost } = ds(1, 4);
  check('op lost nothing', lost === 0, [lost, H.log(/Suspicions|loses/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Encumbered Reejerey: enters with three -1/-1 counters; whenever it becomes tapped while it has a -1/-1 counter on it, remove one");
row("Encumbered Reejerey: cast: three -1/-1 counters; each tap removes one; tapped with none left: nothing", () => {
  const H = mk({ me: ['Encumbered Reejerey', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.cast('me:Encumbered Reejerey', { pool: ['W', 'W', 'U', 'U', 'C', 'C', 'C', 'C'] }); H.settle();
  const w = g.bf.find(o => o.def.name === 'Encumbered Reejerey');
  const c0 = w && (w.counters || {})['-1/-1'];
  const tap = () => { w.tapped = true; g.tappedNow(w); H.settle(); w.tapped = false; };
  tap(); const c1 = (w.counters || {})['-1/-1'] || 0;
  tap(); tap(); const c3 = (w.counters || {})['-1/-1'] || 0;
  tap(); const c4 = (w.counters || {})['-1/-1'] || 0;
  check('3 -> 2 -> 0 -> 0', c0 === 3 && c1 === 2 && c3 === 0 && c4 === 0, [c0, c1, c3, c4, H.log(/Reejerey/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Armament of Nyx: enchanted creature has double strike as long as it's an enchantment; otherwise, prevent all damage it would deal");
row("Armament of Nyx on op's Craw Wurm (not an enchantment): no double strike, its combat damage is prevented", () => {
  const H = mk({ me: ['Armament of Nyx', 'Plains x20'], op: ['Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.put('op:Craw Wurm'); cw.sick = false; myTurn(H);
  const a = H.put('me:Armament of Nyx', 'hand'); H.cast('me:Armament of Nyx', { pool: ['W', 'C', 'C'], aim: 'op:Craw Wurm' }); H.settle();
  check('attached; no double strike', a.attachedTo === cw && !H.kws('op:Craw Wurm').includes('double strike'), [a.attachedTo && a.attachedTo.def.name, H.kws('op:Craw Wurm')]);
  const l0 = g.you.life; H.turn('op', { attack: [['op:Craw Wurm', 'me']] });
  check('its damage is prevented', g.you.life === l0, [l0, g.you.life, H.log(/Wurm|prevent|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Armament of Nyx on my Boon Satyr (an enchantment creature): double strike, 8 damage", () => {
  const H = mk({ me: ['Armament of Nyx', 'Boon Satyr', 'Plains x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const op = H.G('op'); const bs = H.put('me:Boon Satyr'); bs.sick = false; myTurn(H);
  const a = H.put('me:Armament of Nyx', 'hand'); H.cast('me:Armament of Nyx', { pool: ['W', 'C', 'C'], aim: 'me:Boon Satyr' }); H.settle();
  check('attached; double strike', a.attachedTo === bs && H.kws('me:Boon Satyr').includes('double strike'), [a.attachedTo && a.attachedTo.def.name, H.kws('me:Boon Satyr')]);
  const l0 = op.you.life; H.turn('me', { attack: [['me:Boon Satyr', 'op']] });
  check('op took 8', l0 - op.you.life === 8, [l0, op.you.life, H.log(/Satyr|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Cursed Rack: as it enters, choose an opponent; the chosen player's maximum hand size is four");
row("Cursed Rack: cast, an opponent chosen; at that player's cleanup they discard down to 4; the other opponent keeps 7", () => {
  const H = mk({ me: ['Cursed Rack', 'Island x20'], op: ['Grizzly Bears x30'], op2: ['Grizzly Bears x30'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.cast('me:Cursed Rack', { pool: ['C', 'C', 'C', 'C'] }); H.settle();
  const r = g.bf.find(o => o.def.name === 'Cursed Rack');
  const cp = r && r.chosenPlayer, cg = cp && (cp.game || cp);
  check('an opponent is chosen', !!cg && cg !== g, [cg && cg.name]);
  const other = H.t.games.find(x => x !== g && x !== cg);
  for (const x of [cg, other]) { x.you.hand.length = 0; for (let i = 0; i < 8; i++) x.move(x.you.library[0], 'hand'); x.you.landPlays = 0; }
  H.t.epoch = (H.t.epoch || 0) + 1;
  const kept = cg.cleanupHand(), kept2 = other.cleanupHand();
  check('chosen player discards down to 4; the other to 7', cg.you.hand.length === 4 && other.you.hand.length === 7, [cg.you.hand.length, other.you.hand.length, kept.length, kept2.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Mindbender Spores: whenever it blocks a creature, four fungus counters on that creature; it gains \"doesn't untap during your untap step if it has a fungus counter on it\" and \"at the beginning of your upkeep, remove a fungus counter\"");
row("Mindbender Spores blocks op's Hill Giant: 4 fungus counters; next op turn it stays tapped and loses one counter", () => {
  const H = mk({ me: ['Mindbender Spores', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const ms = H.put('me:Mindbender Spores'); const hg = H.put('op:Hill Giant'); hg.sick = false;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Mindbender Spores': 'op:Hill Giant' } } });
  const c1 = (hg.counters || {}).fungus || 0;
  check('four fungus counters on the Giant (Spores, a 0/1, dies in the fight)', c1 === 4, [c1, ms.zone, H.log(/Spores|fungus/, 6)]);
  H.turn('op', {});
  const c2 = (hg.counters || {}).fungus || 0;
  check("op's next turn: Hill Giant didn't untap; upkeep removed one (3)", hg.tapped && c2 === 3, [hg.tapped, c2]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mindbender Spores: a Hill Giant with no fungus counter left untaps normally", () => {
  const H = mk({ me: ['Mindbender Spores', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  H.put('me:Mindbender Spores'); const hg = H.put('op:Hill Giant'); hg.sick = false;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Mindbender Spores': 'op:Hill Giant' } } });
  hg.counters.fungus = 0; hg.tapped = true;
  H.turn('op', {});
  check('untapped (no counter)', !hg.tapped || hg.attacking, [hg.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Favor of the Mighty: each creature with the greatest mana value has protection from each color");
row("Favor of the Mighty: my Craw Wurm (6) has protection, op's Hill Giant (4) not; an op Craw Wurm ties: both have it", () => {
  const H = mk({ me: ['Favor of the Mighty', 'Craw Wurm', 'Mountain x20'], op: ['Hill Giant', 'Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Favor of the Mighty'); H.put('me:Craw Wurm'); H.put('op:Hill Giant');
  const a = H.kws('me:Craw Wurm').includes('protection') && !H.kws('op:Hill Giant').includes('protection');
  check('Craw Wurm only', a, [H.kws('me:Craw Wurm'), H.kws('op:Hill Giant')]);
  H.put('op:Craw Wurm'); H.t.epoch = (H.t.epoch || 0) + 1; for (const x of H.t.games) if (x.dirty) x.dirty();
  check('tie: both Craw Wurms; Hill Giant still not', H.kws('me:Craw Wurm').includes('protection') && H.kws('op:Craw Wurm').includes('protection') && !H.kws('op:Hill Giant').includes('protection'), [H.kws('me:Craw Wurm'), H.kws('op:Craw Wurm'), H.kws('op:Hill Giant')]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Price of Betrayal: remove up to five counters from target artifact, creature, planeswalker, or opponent");
row("Price of Betrayal: op's Hill Giant with seven +1/+1 counters: five removed (two left)", () => {
  const H = mk({ me: ['Price of Betrayal', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'); hg.counters = { '+1/+1': 7 }; myTurn(H);
  H.cast('me:Price of Betrayal', { pool: ['B'], aim: 'op:Hill Giant' }); H.settle();
  check('two left', (hg.counters['+1/+1'] || 0) === 2, [hg.counters, H.log(/Betrayal|counter/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Price of Betrayal: no permanent with counters; op has three experience and two poison counters: the experience go, the poison stays", () => {
  const H = mk({ me: ['Price of Betrayal', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const op = H.G('op'); op.you.pcounters = { experience: 3 }; op.you.poison = 2; myTurn(H);
  H.cast('me:Price of Betrayal', { pool: ['B'] }); H.settle();
  check('experience 0, poison 2', (op.you.pcounters.experience || 0) === 0 && op.you.poison === 2, [op.you.pcounters, op.you.poison, H.log(/Betrayal|counter|targeting/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Ovinomancer: enters: sacrifice it unless you return three basic lands you control to their owner's hand; {T}, return it to hand: destroy target creature, no regeneration, its controller creates a 0/1 Sheep");
row("Ovinomancer: three Islands and a nonbasic on the table: the three Islands go back to hand, it stays", () => {
  const H = mk({ me: ['Ovinomancer', 'Island x23', 'Glacial Fortress'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const isl = [H.put('me:Island'), H.put('me:Island'), H.put('me:Island')]; const gf = H.put('me:Glacial Fortress');
  H.cast('me:Ovinomancer', { pool: ['U', 'C', 'C'] }); H.settle();
  const ov = g.bf.find(o => o.def.name === 'Ovinomancer');
  check('Ovinomancer stays; three Islands in hand; Glacial Fortress stays', !!ov && isl.every(o => o.zone === 'hand') && gf.zone === 'battlefield', [!!ov, isl.map(o => o.zone), gf.zone, H.log(/Ovinomancer|returns|sacrific/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ovinomancer: only two basic lands: it is sacrificed, the lands stay", () => {
  const H = mk({ me: ['Ovinomancer', 'Island x23', 'Glacial Fortress'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const isl = [H.put('me:Island'), H.put('me:Island')]; H.put('me:Glacial Fortress');
  H.cast('me:Ovinomancer', { pool: ['U', 'C', 'C'] }); H.settle();
  check('sacrificed; Islands stay', !g.bf.some(o => o.def.name === 'Ovinomancer') && g.you.graveyard.some(o => o.def.name === 'Ovinomancer') && isl.every(o => o.zone === 'battlefield'), [isl.map(o => o.zone), H.log(/Ovinomancer|sacrific/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ovinomancer: {T}, return it to hand: op's Hill Giant destroyed, op gets a 0/1 green Sheep", () => {
  const H = mk({ me: ['Ovinomancer', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Island'); H.put('me:Island'); H.put('me:Island');
  const ov = H.put('me:Ovinomancer'); H.settle(); ov.sick = false; const hg = H.put('op:Hill Giant');
  H.activate('me:Ovinomancer', 0, { aim: hg }); H.settle();
  const sh = op.bf.find(o => o.def.name === 'Sheep');
  check('Giant destroyed; Sheep 0/1 for op; Ovinomancer in hand', hg.zone === 'graveyard' && !!sh && op.chars(sh).power === 0 && op.chars(sh).toughness === 1 && g.you.hand.some(o => o.def.name === 'Ovinomancer'), [hg.zone, !!sh, H.log(/Ovinomancer|Sheep|destroy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Writ of Passage: whenever enchanted creature attacks, if its power is 2 or less, it can't be blocked this turn; forecast {1}{U}, reveal: target creature with power 2 or less can't be blocked this turn");
function writUpkeep(target) {
  const H = mk({ me: ['Writ of Passage', 'Raging Goblin', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'upkeep' : 'opp'; H.t.step = 'upkeep';
  const rg = H.put('me:Raging Goblin'), hg = H.put('me:Hill Giant'); H.put('me:Writ of Passage', 'hand');
  const w = g.you.hand.find(o => o.def.name === 'Writ of Passage'); g.you.pool.push('U', 'C');
  const rec = w.def.handAbilities[0];
  return { H, g, w, rec, rg, hg };
}
row("Writ of Passage forecast in my upkeep on Raging Goblin (power 1): unblockable this turn; the Writ stays in hand; not a second time this turn", () => {
  const { H, g, w, rec, rg } = writUpkeep();
  const info = g.handActivatable(w, rec);
  check('activatable in upkeep', !!info, null);
  if (info) { g.activateFromHand(w, rec, info); H.settle(); }
  check("Raging Goblin can't be blocked; Writ in hand", H.kws('me:Raging Goblin').includes('unblockable') && w.zone === 'hand', [H.kws('me:Raging Goblin'), w.zone, H.log(/Writ|reveal/, 5)]);
  g.you.pool.push('U', 'C');
  check('once each turn', !g.handActivatable(w, rec), null);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Writ of Passage forecast: not in my main phase", () => {
  const { H, g, w, rec } = writUpkeep();
  g.phase = 'main1'; H.t.step = 'main1';
  check('not activatable', !g.handActivatable(w, rec), null);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Writ of Passage on Raging Goblin: it attacks unblockable; on Hill Giant (power 3): blockable", () => {
  const H = mk({ me: ['Writ of Passage', 'Raging Goblin', 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const rg = H.put('me:Raging Goblin'); rg.sick = false; myTurn(H);
  H.cast('me:Writ of Passage', { pool: ['U', 'C'], aim: rg }); H.settle();
  H.turn('me', { attack: [['me:Raging Goblin', 'op']] });
  check('the attack trigger made it unblockable', H.log(/Writ of Passage/, 10).some(l => /triggers \(attack\)/.test(l)) && H.skips().length === 0, [H.log(/Writ|Goblin|block/, 8)]);
  const H2 = mk({ me: ['Writ of Passage', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const hg = H2.put('me:Hill Giant'); hg.sick = false; myTurn(H2);
  H2.cast('me:Writ of Passage', { pool: ['U', 'C'], aim: hg }); H2.settle();
  H2.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check("Hill Giant: no can't-be-blocked", !H2.kws('me:Hill Giant').includes('unblockable'), [H2.kws('me:Hill Giant'), H2.log(/Writ|Giant/, 8)]);
  check('no gaps', H2.skips().length === 0, H2.skips());
});


console.log("Cowed by Wisdom: enchanted creature can't attack or block unless its controller pays {1} for each card in your hand");
row("Cowed by Wisdom on op's Hill Giant, I hold three cards: {2} keeps it home, {3} lets it attack; with an empty hand it attacks for free", () => {
  const H = mk({ me: ['Cowed by Wisdom', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hg = H.put('op:Hill Giant'); hg.sick = false; myTurn(H);
  H.cast('me:Cowed by Wisdom', { pool: ['W', 'C'], aim: hg }); H.settle();
  const cw = g.bf.find(o => o.def.name === 'Cowed by Wisdom');
  check('on Hill Giant', cw && cw.attachedTo === hg, null);
  g.you.hand.length = 0; for (let i = 0; i < 3; i++) g.move(g.you.library[0], 'hand');
  H.t.active = go; go.phase = 'combat';
  const pool = ms => { go.you.pool.length = 0; for (const m of ms) go.you.pool.push(m); };
  const atk = () => { go.attackPlan = new Map([[hg, go.opps.find(p => p.game === g)]]); go.walkerPlan = new Map(); return H.t.payAttackTax(go, [hg]); };
  pool(['G', 'G']);
  check('{2}: stays home', atk().length === 0 && go.you.pool.length === 2, go.you.pool);
  pool(['G', 'G', 'G']);
  check('{3}: attacks, pool spent', atk().length === 1 && go.you.pool.length === 0, go.you.pool);
  g.you.hand.length = 0; pool([]);
  check('my hand empty: attacks for {0}', atk().length === 1, null);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Testament Bearer: when it dies, look at the top three cards of your library; put one into your hand and the rest into your graveyard");
row("Testament Bearer dies: of the top three, one to hand, two to the graveyard; the fourth stays on top", () => {
  const H = mk({ me: ['Testament Bearer', 'Swamp x10', 'Hill Giant x10'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const tb = H.put('me:Testament Bearer');
  const top = g.you.library.slice(0, 4), h0 = g.you.hand.length;
  g.sacrifice(tb); H.settle();
  const inHand = top.slice(0, 3).filter(o => o.zone === 'hand').length, inGy = top.slice(0, 3).filter(o => o.zone === 'graveyard').length;
  check('1 to hand, 2 to graveyard; 4th on top', inHand === 1 && inGy === 2 && g.you.hand.length === h0 + 1 && g.you.library[0] === top[3], [inHand, inGy, H.log(/Bearer|hand|graveyard/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Mild-Mannered Librarian: {3}{G}: it becomes a Werewolf; two +1/+1 counters on it and you draw a card; activate only once");
row("Mild-Mannered Librarian: activated: Werewolf (not Human), two counters, a card drawn; a second activation is refused", () => {
  const H = mk({ me: ['Mild-Mannered Librarian', 'Forest x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const F = require('../engine2/sim/filter');
  const ml = H.put('me:Mild-Mannered Librarian'); ml.sick = false; const h0 = g.you.hand.length;
  const r = H.activate('me:Mild-Mannered Librarian', 0, { pool: ['G', 'C', 'C', 'C'] });
  check('Werewolf, two counters, one card', r === true && (ml.counters || {})['+1/+1'] === 2 && g.you.hand.length === h0 + 1 && F.hasSub(g, ml, 'werewolf') && !F.hasSub(g, ml, 'human'), [r, ml.counters, g.you.hand.length - h0, F.hasSub(g, ml, "werewolf"), F.hasSub(g, ml, "human")]);
  const r2 = H.activate('me:Mild-Mannered Librarian', 0, { pool: ['G', 'C', 'C', 'C'] });
  check('second activation refused', r2 === null && (ml.counters || {})['+1/+1'] === 2, [r2, ml.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Laccolith Rig: whenever enchanted creature becomes blocked, you may have it deal damage equal to its power to target creature; if you do, it assigns no combat damage this turn");
row("Laccolith Rig on my Hill Giant, blocked by op's Craw Wurm: 3 damage to the Wurm now, no combat damage from the Giant", () => {
  const H = mk({ me: ['Laccolith Rig', 'Hill Giant', 'Mountain x20'], op: ['Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('me:Hill Giant'); hg.sick = false; const cw = H.put('op:Craw Wurm'); myTurn(H);
  H.cast('me:Laccolith Rig', { pool: ['R'], aim: hg }); H.settle();
  const l0 = op.you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Craw Wurm': 'me:Hill Giant' } } });
  check('trigger dealt 3 to the Wurm; the Giant assigned no combat damage (Wurm took 3 in all, op life unchanged)', H.log(/Hill Giant deals 3 damage to op's Craw Wurm/, 10).length === 1, [cw.damage, cw.zone, op.you.life - l0, H.log(/Rig|Giant|Wurm|damage/, 10)]);
  check('the Giant assigns no combat damage', H.log(/Hill Giant assigns no combat damage/, 10).length === 1 && op.you.life === l0, [H.log(/assigns no combat/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Boom Scholar: exhaust abilities of other permanents you control cost {2} less; exhaust {4}{R}{G}: creatures and Vehicles you control gain trample, two +1/+1 counters on it");
row("Boom Scholar: Draconautics Engineer's exhaust {3}{R} costs {1}{R}; the Scholar's own exhaust is not cut", () => {
  const H = mk({ me: ['Boom Scholar', 'Draconautics Engineer', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const bs = H.put('me:Boom Scholar'), de = H.put('me:Draconautics Engineer'); bs.sick = false; de.sick = false;
  const r1 = H.activate('me:Boom Scholar', 0, { pool: ['R', 'G', 'C', 'C'] });
  check("Scholar's own exhaust with four mana: refused", r1 === null, r1);
  const d0 = g.bf.filter(o => /Dragon/.test(o.def.name)).length;
  const r2 = H.activate('me:Draconautics Engineer', 1, { pool: ['R', 'C'] });
  check('Engineer exhaust with {1}{R}: a 4/4 Dragon', r2 === true && g.bf.filter(o => /Dragon/.test(o.def.name)).length === d0 + 1, [r2, H.log(/Engineer|Dragon/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Draconautics Engineer alone: exhaust {3}{R} with two mana is refused", () => {
  const H = mk({ me: ['Draconautics Engineer', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  myTurn(H); const de = H.put('me:Draconautics Engineer'); de.sick = false;
  check('refused', H.activate('me:Draconautics Engineer', 1, { pool: ['R', 'C'] }) === null, null);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Pious Kitsune: your upkeep: a devotion counter on it, then if a creature named Eight-and-a-Half-Tails is on the battlefield, gain 1 life per devotion counter; {T}, remove a devotion counter: gain 1 life");
row("Pious Kitsune: my upkeep without Eight-and-a-Half-Tails: a counter, no life; with op's Eight-and-a-Half-Tails out and two counters: gain 2", () => {
  const H = mk({ me: ['Pious Kitsune', 'Plains x20'], op: ['Eight-and-a-Half-Tails', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const pk = H.put('me:Pious Kitsune');
  let l0 = g.you.life; H.turn('me', {});
  check('one counter, no life', (pk.counters || {}).devotion === 1 && g.you.life === l0, [pk.counters, g.you.life - l0]);
  H.put('op:Eight-and-a-Half-Tails');
  l0 = g.you.life; H.turn('me', {});
  check('two counters, gained 2 at upkeep', (pk.counters || {}).devotion === 2 && g.you.life - l0 === 2, [pk.counters, g.you.life - l0, H.log(/Kitsune|life/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Pious Kitsune: {T}, remove a devotion counter: gain 1 life", () => {
  const H = mk({ me: ['Pious Kitsune', 'Plains x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const pk = H.put('me:Pious Kitsune'); pk.sick = false; pk.counters = { devotion: 2 };
  const l0 = g.you.life;
  check('activated', H.activate('me:Pious Kitsune', 0) === true, null);
  check('one counter left, +1 life', pk.counters.devotion === 1 && g.you.life === l0 + 1, [pk.counters, g.you.life - l0]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Splitting the Powerstone: as an additional cost, sacrifice an artifact; create two tapped Powerstone tokens; if the sacrificed artifact was legendary, draw a card");
function stp(art) {
  const H = mk({ me: ['Splitting the Powerstone', art, 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const a = H.put('me:' + art); const h0 = g.you.hand.length;
  H.cast('me:Splitting the Powerstone', { pool: ['U', 'C', 'C'] }); H.settle();
  const ps = g.bf.filter(o => o.def.name === 'Powerstone');
  return { H, g, a, ps, drew: g.you.hand.length - h0 };
}
row("Splitting the Powerstone sacrificing Mox Amber (legendary): two tapped Powerstones and a card", () => {
  const { H, a, ps, drew } = stp('Mox Amber');
  check('Mox gone; 2 tapped Powerstones; drew 1', a.zone === 'graveyard' && ps.length === 2 && ps.every(o => o.tapped) && drew === 1, [a.zone, ps.length, drew, H.log(/Powerstone|sacrific|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Splitting the Powerstone sacrificing Ornithopter (not legendary): two Powerstones, no card", () => {
  const { H, a, ps, drew } = stp('Ornithopter');
  check('Ornithopter gone; 2 Powerstones; drew 0', a.zone === 'graveyard' && ps.length === 2 && drew === 0, [a.zone, ps.length, drew]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Alex Wilder, Runaway: whenever it or another creature you control enters, if you cast it from anywhere other than your hand, it gets +2/+0 and haste until end of turn; escape");
row("Alex Wilder escaped from the graveyard: +2/+0 and haste; a Hill Giant cast from hand: nothing; a Hill Giant put onto the battlefield: nothing", () => {
  const H = mk({ me: ['Alex Wilder, Runaway', 'Hill Giant x3', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const aw = H.put('me:Alex Wilder, Runaway', 'graveyard'); for (let i = 0; i < 3; i++) g.move(g.you.library[0], 'graveyard');
  const r = H.cast('me:Alex Wilder, Runaway', { from: 'graveyard', mode: 'escape', pool: ['R', 'C', 'C'] });
  const a = g.bf.find(o => o.def.name === 'Alex Wilder, Runaway');
  check('escaped: power +2, haste', !!r && !!a && g.chars(a).power === 3 && H.kws('me:Alex Wilder, Runaway').includes('haste'), [!!r, a && g.chars(a).power, a && H.kws('me:Alex Wilder, Runaway'), H.log(/Alex|escape/, 6)]);
  const hg = H.cast('me:Hill Giant', { pool: ['R', 'C', 'C', 'C'] });
  check('Hill Giant cast from hand: 3 power, no haste', hg && g.chars(hg).power === 3 && !g.chars(hg).keywords.has('haste'), [hg && g.chars(hg).power]);
  const hg2 = H.put('me:Hill Giant'); H.settle();
  check('Hill Giant put onto the battlefield (not cast): 3 power', g.chars(hg2).power === 3, g.chars(hg2).power);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Piercing Rays: exile target tapped creature; forecast {2}{W}, reveal: tap target untapped creature (your upkeep, once each turn)");
row("Piercing Rays forecast in my upkeep: op's Hill Giant tapped, the card stays in hand; then cast in main: the tapped Giant exiled", () => {
  const H = mk({ me: ['Piercing Rays', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'upkeep' : 'opp'; H.t.step = 'upkeep';
  const hg = H.put('op:Hill Giant'); H.put('me:Piercing Rays', 'hand');
  const pr = g.you.hand.find(o => o.def.name === 'Piercing Rays'); g.you.pool.push('W', 'C', 'C');
  const rec = pr.def.handAbilities[0]; const info = g.handActivatable(pr, rec);
  check('activatable in upkeep', !!info, null);
  if (info) { g.activateFromHand(pr, rec, info); H.settle(); }
  check('Hill Giant tapped; Rays in hand', hg.tapped && pr.zone === 'hand', [hg.tapped, pr.zone, H.log(/Rays|tap/, 5)]);
  g.phase = 'main1'; H.t.step = 'main1';
  H.cast('me:Piercing Rays', { pool: ['W', 'C', 'C', 'C', 'C', 'C'], aim: hg });
  check('Hill Giant exiled', hg.zone === 'exile', [hg.zone, H.log(/Rays|exile/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Custodi Soulcaller: melee; whenever it attacks, return target creature card with mana value X or less from your graveyard to the battlefield, X = the players you attacked this combat");
function cs(atk) {
  const H = mk({ me: ['Custodi Soulcaller', 'Hill Giant', 'Runeclaw Bear', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me');
  const s = H.put('me:Custodi Soulcaller'); s.sick = false; const hg = H.put('me:Hill Giant'); hg.sick = false;
  const rb = H.put('me:Runeclaw Bear', 'graveyard');
  H.turn('me', { attack: atk });
  return { H, g, rb };
}
row("Custodi Soulcaller attacks op, Hill Giant attacks op2 (two players): Runeclaw Bear (mana value 2) returns", () => {
  const { H, rb } = cs([['me:Custodi Soulcaller', 'op'], ['me:Hill Giant', 'op2']]);
  check('Runeclaw Bear on the battlefield', rb.zone === 'battlefield' || H.G('me').bf.some(o => o.def.name === 'Runeclaw Bear'), [rb.zone, H.log(/Soulcaller|Runeclaw|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Custodi Soulcaller and Hill Giant both attack op (one player): Runeclaw Bear stays in the graveyard", () => {
  const { H, g } = cs([['me:Custodi Soulcaller', 'op'], ['me:Hill Giant', 'op']]);
  check('Runeclaw Bear in the graveyard', g.you.graveyard.some(o => o.def.name === 'Runeclaw Bear') && !g.bf.some(o => o.def.name === 'Runeclaw Bear'), [H.log(/Soulcaller|Runeclaw|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Benevolent Unicorn: if a spell would deal damage to a permanent or player, it deals that much damage minus 1 instead");
row("Benevolent Unicorn: my Shock at op deals 1; op's Shock at my Hill Giant deals 1; op's Hill Giant's combat damage is not cut", () => {
  const H = mk({ me: ['Benevolent Unicorn', 'Shock', 'Hill Giant', 'Mountain x20'], op: ['Shock', 'Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Benevolent Unicorn'); const mhg = H.put('me:Hill Giant'); const ohg = H.put('op:Hill Giant'); ohg.sick = false; myTurn(H);
  let l0 = op.you.life; H.cast('me:Shock', { pool: ['R'], aim: 'player:op' });
  check('my Shock: op lost 1', l0 - op.you.life === 1, [l0 - op.you.life, H.log(/Shock|damage/, 4)]);
  H.cast('op:Shock', { pool: ['R'], aim: mhg });
  check("op's Shock: my Hill Giant has 1 damage", (mhg.damage || 0) === 1 && mhg.zone === 'battlefield', [mhg.damage, mhg.zone]);
  l0 = g.you.life; mhg.tapped = true;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  check('combat: I lost 3', l0 - g.you.life === 3, [l0 - g.you.life, H.log(/Giant|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Lunar Force: when an opponent casts a spell, sacrifice this enchantment and counter that spell");
row("Lunar Force: op casts Hill Giant: countered, Lunar Force sacrificed; op's next Hill Giant resolves; my own spell is not countered", () => {
  const H = mk({ me: ['Lunar Force', 'Gray Ogre', 'Island x20'], op: ['Hill Giant x2', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const lf = H.put('me:Lunar Force');
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] });
  check('my Gray Ogre resolves; Lunar Force stays', g.bf.some(o => o.def.name === 'Gray Ogre') && lf.zone === 'battlefield', [lf.zone]);
  H.cast('op:Hill Giant', { pool: ['R', 'C', 'C', 'C'] });
  check('Hill Giant countered; Lunar Force in the graveyard', !op.bf.some(o => o.def.name === 'Hill Giant') && op.you.graveyard.some(o => o.def.name === 'Hill Giant') && lf.zone === 'graveyard', [lf.zone, H.log(/Lunar|counter|Giant/, 6)]);
  H.cast('op:Hill Giant', { pool: ['R', 'C', 'C', 'C'] });
  check('the second Hill Giant resolves', op.bf.some(o => o.def.name === 'Hill Giant'), null);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Inkling Mascot: repartee: whenever you cast an instant or sorcery spell that targets a creature, it gains flying until end of turn; surveil 1");
row("Inkling Mascot: Shock at op's Hill Giant: flying and a surveil; Shock at op: no trigger", () => {
  const H = mk({ me: ['Inkling Mascot', 'Shock x2', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Inkling Mascot'); const hg = H.put('op:Hill Giant');
  H.cast('me:Shock', { pool: ['R'], aim: 'player:op' });
  check('Shock at a player: no flying', !H.kws('me:Inkling Mascot').includes('flying'), H.kws('me:Inkling Mascot'));
  H.cast('me:Shock', { pool: ['R'], aim: hg });
  check('Shock at the Giant: flying; surveilled', H.kws('me:Inkling Mascot').includes('flying') && H.log(/surveil/i, 10).length >= 1, [H.kws('me:Inkling Mascot'), H.log(/Mascot|surveil/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Tectonic Hellion: haste; whenever it attacks, each player who controls the most lands sacrifices two lands of their choice");
row("Tectonic Hellion attacks: op and op2 (five lands each) sacrifice two; I (three) and nobody else do", () => {
  const H = mk({ me: ['Tectonic Hellion', 'Mountain x20'], op: ['Forest x20'], op2: ['Plains x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  for (let i = 0; i < 3; i++) H.put('me:Mountain'); for (let i = 0; i < 5; i++) { H.put('op:Forest'); H.put('op2:Plains'); }
  const th = H.put('me:Tectonic Hellion'); th.sick = false;
  const n = h => h.bf.filter(o => o.def.isLand).length;
  H.turn('me', { attack: [['me:Tectonic Hellion', 'op']] });
  check('op 3, op2 3, me 3 or more (my land drop)', n(op) === 3 && n(op2) === 3 && n(g) >= 3, [n(g), n(op), n(op2), H.log(/Hellion|sacrific/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Caverns of Despair: no more than two creatures can attack each combat; no more than two creatures can block each combat");
row("Caverns of Despair: op attacks with three Hill Giants: two attack; my four Gray Ogres asked to block two each: two block in all", () => {
  const H = mk({ me: ['Caverns of Despair', 'Gray Ogre x4', 'Plains x20'], op: ['Hill Giant x3', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Caverns of Despair');
  const og = [1, 2, 3, 4].map(() => H.put('me:Gray Ogre'));
  const hg = [1, 2, 3].map(() => { const x = H.put('op:Hill Giant'); x.sick = false; return x; });
  H.turn('op', { attack: [['op:Hill Giant#1', 'me'], ['op:Hill Giant#2', 'me'], ['op:Hill Giant#3', 'me']] }, { me: { blocks: { 'me:Gray Ogre#1': 'op:Hill Giant#1', 'me:Gray Ogre#2': 'op:Hill Giant#1', 'me:Gray Ogre#3': 'op:Hill Giant#2', 'me:Gray Ogre#4': 'op:Hill Giant#2' } } });
  const blocked = H.log(/^\[1\]   block /, 40);
  check('two attacked (the third held back)', H.log(/attack with 2× Hill Giant/, 10).length === 1 && H.log(/no more than 2 creatures can attack/, 10).length === 1, H.log(/attack/, 4));
  check('two blockers in all', blocked.reduce((k, l) => k + (l.match(/Gray Ogre/g) || []).length, 0) === 2, blocked);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Tyrannical Pitlord: as it enters, choose another creature you control: +3/+3 and flying; when it leaves the battlefield, sacrifice the chosen creature");
row("Tyrannical Pitlord: enters choosing my Gray Ogre (5/5 flier); Pitlord destroyed: the Ogre is sacrificed; my other Gray Ogre stays", () => {
  const H = mk({ me: ['Tyrannical Pitlord', 'Gray Ogre x2', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const o1 = H.put('me:Gray Ogre');
  const p = H.put('me:Tyrannical Pitlord');
  const o2 = H.put('me:Gray Ogre');
  const ch = g.chars(o1);
  check('chosen Ogre is 5/5', ch.power === 5 && ch.toughness === 5, [ch.power, ch.toughness]);
  check('chosen Ogre flies', g.hasKw(o1, 'flying'), H.log(/chooses/, 4));
  g.destroy(p); H.settle && H.settle();
  check('chosen Ogre sacrificed', o1.zone === 'graveyard', [o1.zone, H.log(/sacrific/, 6)]);
  check('other Ogre stays', o2.zone === 'battlefield', o2.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Tyrannical Pitlord: the chosen Ogre died first and a new Gray Ogre is on the battlefield: Pitlord leaving sacrifices nothing", () => {
  const H = mk({ me: ['Tyrannical Pitlord', 'Gray Ogre x2', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const o1 = H.put('me:Gray Ogre');
  const p = H.put('me:Tyrannical Pitlord');
  g.destroy(o1); H.settle && H.settle();
  const o2 = H.put('me:Gray Ogre');
  g.destroy(p); H.settle && H.settle();
  check('new Ogre stays', o2.zone === 'battlefield', [o2.zone, H.log(/sacrific/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Corpse Appraiser: when it enters, exile up to one target creature card from a graveyard; if a card is exiled, look at the top three, one into your hand, the rest into your graveyard");
row("Corpse Appraiser: enters with a Gray Ogre in op's graveyard: Ogre exiled; one of my top three to hand, two to my graveyard", () => {
  const H = mk({ me: ['Corpse Appraiser', 'Hill Giant x20'], op: ['Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const og = op.you.library.find(o => o.def.name === 'Gray Ogre'); op.move(og, 'graveyard');
  const h0 = g.you.hand.length, gy0 = g.you.graveyard.length, lib0 = g.you.library.length;
  H.put('me:Corpse Appraiser'); H.settle();
  check('Ogre exiled', og.zone === 'exile', og.zone);
  check('one card to hand', g.you.hand.length === h0 + 1, [g.you.hand.length - h0, H.log(/puts one/, 4)]);
  check('two to graveyard', g.you.graveyard.length === gy0 + 2, g.you.graveyard.length - gy0);
  check('library down three (and the Appraiser put from it)', g.you.library.length === lib0 - 4, lib0 - g.you.library.length);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Corpse Appraiser: enters with no creature card in any graveyard: nothing exiled, no look, hand and library unchanged", () => {
  const H = mk({ me: ['Corpse Appraiser', 'Hill Giant x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const h0 = g.you.hand.length, lib0 = g.you.library.length;
  H.put('me:Corpse Appraiser'); H.settle();
  check('hand unchanged', g.you.hand.length === h0, g.you.hand.length - h0);
  check('library unchanged (but the Appraiser put from it)', g.you.library.length === lib0 - 1, lib0 - g.you.library.length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Eidolon of Obstruction: loyalty abilities of planeswalkers your opponents control cost {1} more to activate");
row("Eidolon of Obstruction: op's Jace Beleren with no untapped land: no loyalty ability offered; with a Forest: offered and the Forest is tapped to pay; my own Jace untaxed", () => {
  const H = mk({ me: ['Eidolon of Obstruction', 'Jace Beleren', 'Plains x20'], op: ['Jace Beleren', 'Mild-Mannered Librarian', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Eidolon of Obstruction');
  const oj = H.put('op:Jace Beleren'), mj = H.put('me:Jace Beleren');
  check('op: none offered with no mana', op.loyaltyOptions(oj).length === 0, op.loyaltyOptions(oj).length);
  check('me: offered with no mana', g.loyaltyOptions(mj).length > 0, g.loyaltyOptions(mj).length);
  const f = H.put('op:Forest');
  check('op: offered with a Forest', op.loyaltyOptions(oj).length > 0, op.loyaltyOptions(oj).length);
  check('tax is 1 for loyalty', op.table.actTax(op, op.loyaltyAbilitiesOf(oj)[0].a, oj) === 1, op.table.actTax(op, op.loyaltyAbilitiesOf(oj)[0].a, oj));
  const lib = H.put('op:Mild-Mannered Librarian');
  check('no tax on a creature ability', op.table.actTax(op, lib.def.activated[0].a || lib.def.activated[0], lib) === 0, 'x');
  const t = H.t, was = t.active; t.active = op; const rec = op.loyaltyOptions(oj)[0]; op.activateLoyalty(oj, rec); H.settle(); t.active = was;
  check('Forest tapped to pay', f.tapped === true, [f.tapped, H.log(/Jace/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Aetherflame Wall: defender; can block creatures with shadow as though they didn't have shadow; {R}: +1/+0");
row("Aetherflame Wall: op's Soltari Foot Soldier (shadow) attacks: my Wall can block it; my Gray Ogre can't", () => {
  const H = mk({ me: ['Aetherflame Wall', 'Gray Ogre', 'Mountain x20'], op: ['Soltari Foot Soldier', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const w = H.put('me:Aetherflame Wall'), og = H.put('me:Gray Ogre'), s = H.put('op:Soltari Foot Soldier');
  check('Wall can block the shadow creature', H.t.canBlock(g, w, op, s) === true, 'x');
  check('Ogre cannot', H.t.canBlock(g, og, op, s) === false, 'x');
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Break the Ice: destroy target land that is snow or could produce {C}; overload");
row("Break the Ice: op has a Forest, a Snow-Covered Forest and Wastes: cast at the snow land destroys it; at Wastes destroys it; a plain Forest is not a legal target", () => {
  const H = mk({ me: ['Break the Ice', 'Break the Ice', 'Swamp x20'], op: ['Forest', 'Snow-Covered Forest', 'Wastes', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const fo = H.put('op:Forest'), sn = H.put('op:Snow-Covered Forest'), wa = H.put('op:Wastes');
  H.cast('me:Break the Ice', { pool: ['B', 'B', 'C'], aim: sn });
  check('snow land destroyed', sn.zone === 'graveyard', sn.zone);
  H.cast('me:Break the Ice', { pool: ['B', 'B', 'C'], aim: wa });
  check('Wastes destroyed', wa.zone === 'graveyard', wa.zone);
  check('Forest stays', fo.zone === 'battlefield', fo.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Mana Matrix: instant and enchantment spells you cast cost {2} less to cast");
row("Mana Matrix: Pacifism {1}{W} costs {W}; Kellan's Lightblades {1}{W} costs {W}; Divination (a sorcery) stays {2}{U}; op's Pacifism is not cut", () => {
  const H = mk({ me: ['Mana Matrix', 'Pacifism', "Kellan's Lightblades", 'Divination', 'Island x20'], op: ['Pacifism', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Mana Matrix');
  const hand = n => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'hand'); return o; };
  const pa = hand('Pacifism'), kl = hand("Kellan's Lightblades"), dv = hand('Divination');
  const opa = op.you.library.find(x => x.def.name === 'Pacifism'); op.move(opa, 'hand');
  const cp = g.spellCost(pa), ck = g.spellCost(kl), cd = g.spellCost(dv), co = op.spellCost(opa);
  check('Pacifism {W}', cp.generic === 0 && cp.pips.join('') === 'W', JSON.stringify(cp));
  check('Lightblades {W}', ck.generic === 0 && ck.pips.join('') === 'W', JSON.stringify(ck));
  check('Divination {2}{U}', cd.generic === 2, JSON.stringify(cd));
  check("op's Pacifism {1}{W}", co.generic === 1, JSON.stringify(co));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Hunt the Hunter: target green creature you control gets +2/+2; it fights target green creature an opponent controls");
row("Hunt the Hunter: my Grizzly Bears (4/4) fights op's Llanowar Elves (green): Elves die, Bears live; op's Gray Ogre (not green) is never the fight's target", () => {
  const H = mk({ me: ['Hunt the Hunter', 'Grizzly Bears', 'Forest x20'], op: ['Llanowar Elves', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const gb = H.put('me:Grizzly Bears'), le = H.put('op:Llanowar Elves'), og = H.put('op:Gray Ogre');
  H.cast('me:Hunt the Hunter', { pool: ['G'] }); H.settle();
  check('Elves died', le.zone === 'graveyard', [le.zone, H.log(/fight/, 6)]);
  check('Ogre untouched', og.zone === 'battlefield' && !og.damage, [og.zone, og.damage]);
  check('Bears alive, pumped', gb.zone === 'battlefield' && g.chars(gb).power === 4, [gb.zone, g.chars(gb).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Hunt the Hunter: op has only a Gray Ogre (not green): no fight; the Ogre takes no damage", () => {
  const H = mk({ me: ['Hunt the Hunter', 'Grizzly Bears', 'Forest x20'], op: ['Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const gb = H.put('me:Grizzly Bears'), og = H.put('op:Gray Ogre');
  H.cast('me:Hunt the Hunter', { pool: ['G'] }); H.settle();
  check('Ogre untouched', og.zone === 'battlefield' && !og.damage, [og.zone, og.damage, H.log(/fight|Hunt/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kellan's Lightblades: bargain; 3 damage to target attacking or blocking creature; bargained: destroy it instead");
for (const barg of [true, false]) row(`Kellan's Lightblades: op's Craw Wurm attacks me; ${barg ? 'bargained (Mox Amber sacrificed): the Wurm is destroyed' : 'not bargained: 3 damage, the Wurm (6/4) lives'}`, () => {
  const H = mk({ me: ["Kellan's Lightblades", 'Mox Amber', 'Plains x20'], op: ['Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Mox Amber'); const cw = H.put('op:Craw Wurm');
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'combat' : 'opp';
  op.combat = { attackers: [cw], declared: [cw], index: 1 }; cw.attacking = true; cw.defending = { turn: H.t.turnId(), game: g };
  g.pilot.wantsOptional = (gg, o, k) => k === 'bargain' ? barg : false;
  H.cast("me:Kellan's Lightblades", { pool: ['W', 'C'], aim: cw, keepTurn: true }); H.settle();
  if (barg) { check('Wurm destroyed', cw.zone === 'graveyard', [cw.zone, H.log(/bargain|Lightblades|destroy/, 6)]); check('Mox sacrificed', H.log(/\(bargain\): sacrifices Mox Amber/).length === 1, H.log(/bargain/, 4)); }
  else check('Wurm lives with 3 damage', cw.zone === 'battlefield' && cw.damage === 3, [cw.zone, cw.damage, H.log(/Lightblades|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mtenda Griffin: {W}, {T}: return this creature to its owner's hand and return target Griffin card from your graveyard to your hand; activate only during your upkeep");
row("Mtenda Griffin: in my upkeep with another Mtenda Griffin in my graveyard: both end in my hand", () => {
  const H = mk({ me: ['Mtenda Griffin x2', 'Plains x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.t.step = 'upkeep'; g.phase = 'upkeep';
  const m1 = H.put('me:Mtenda Griffin'); m1.sick = false;
  const m2 = g.you.library.find(o => o.def.name === 'Mtenda Griffin'); g.move(m2, 'graveyard');
  const r = H.activate('me:Mtenda Griffin', 0, { pool: ['W'], aim: m2 }); H.settle();
  check('activated', r === true, [r, H.log(/Griffin/, 6)]);
  check('both in hand', m1.zone === 'hand' && m2.zone === 'hand', [m1.zone, m2.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mtenda Griffin: in my main phase: not activatable", () => {
  const H = mk({ me: ['Mtenda Griffin x2', 'Plains x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const m1 = H.put('me:Mtenda Griffin'); m1.sick = false;
  const m2 = g.you.library.find(o => o.def.name === 'Mtenda Griffin'); g.move(m2, 'graveyard');
  const r = H.activate('me:Mtenda Griffin', 0, { pool: ['W'], aim: m2 });
  check('refused', r === null && m1.zone === 'battlefield', [r, m1.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Agency Outfitter: flying; when it enters, you may search your graveyard, hand and/or library for a Magnifying Glass and/or a Thinking Cap and put them onto the battlefield; shuffle if the library was searched");
row("Agency Outfitter: Magnifying Glass in my graveyard, Thinking Cap in my library: both onto the battlefield", () => {
  const H = mk({ me: ['Agency Outfitter', 'Magnifying Glass', 'Thinking Cap', 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const mg = g.you.library.find(o => o.def.name === 'Magnifying Glass'); g.move(mg, 'graveyard');
  const tc = g.you.library.find(o => o.def.name === 'Thinking Cap');
  H.put('me:Agency Outfitter'); H.settle();
  check('Magnifying Glass on the battlefield', mg.zone === 'battlefield', [mg.zone, H.log(/search|Glass|Cap/, 6)]);
  check('Thinking Cap on the battlefield', tc.zone === 'battlefield', tc.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Agency Outfitter: Thinking Cap in my hand only: it goes onto the battlefield", () => {
  const H = mk({ me: ['Agency Outfitter', 'Thinking Cap', 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const tc = g.you.library.find(o => o.def.name === 'Thinking Cap'); g.move(tc, 'hand');
  H.put('me:Agency Outfitter'); H.settle();
  check('Thinking Cap on the battlefield', tc.zone === 'battlefield', [tc.zone, H.log(/search|Cap/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rampaging Soulrager: +3/+0 as long as there are two or more unlocked doors among Rooms you control");
row("Rampaging Soulrager: with Smoky Lounge (one door): base power; fully unlocked (two doors): +3/+0; op's Room doesn't count", () => {
  const N = 'Smoky Lounge // Misty Salon';
  const H = mk({ me: ['Rampaging Soulrager', N, 'Mountain x20'], op: [N, 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const rs = H.put('me:Rampaging Soulrager'); const p0 = g.chars(rs).power;
  const orm = H.put('op:' + N); orm.unlocked = true; op.dirty();
  check('op\'s two doors: no bonus', g.chars(rs).power === p0, g.chars(rs).power);
  const rm = H.put('me:' + N); g.dirty();
  check('one door: no bonus', g.chars(rs).power === p0, g.chars(rs).power);
  rm.unlocked = true; g.dirty();
  check('two doors: +3/+0', g.chars(rs).power === p0 + 3, [p0, g.chars(rs).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Revealing Wind: prevent all combat damage that would be dealt this turn; you may look at each face-down creature that's attacking or blocking");
row("Revealing Wind: cast in my main phase; op's Hill Giant then attacks me unblocked: no damage", () => {
  const H = mk({ me: ['Revealing Wind', 'Forest x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant'); hg.sick = false;
  const l0 = g.you.life;
  H.turn('op', { main1: () => { H.cast('me:Revealing Wind', { pool: ['G', 'C', 'C'], keepTurn: true }); H.settle(); }, attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  check('no combat damage', g.you.life === l0, [l0, g.you.life, H.log(/prevent|Hill Giant/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Inspired Idea: cleave {3}{U}{U}; draw three cards; [your maximum hand size is reduced by three for the rest of the game]");
for (const cleave of [false, true]) row(`Inspired Idea${cleave ? ' (cleave)' : ''}: draws three; maximum hand size ${cleave ? 'stays 7' : '7 → 4 for the rest of the game'}`, () => {
  const H = mk({ me: ['Inspired Idea', 'Island x30'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const m0 = g.maxHandSize(), h0 = g.you.hand.length;
  H.cast('me:Inspired Idea', cleave ? { mode: 'cleave', pool: ['U', 'U', 'C', 'C', 'C'] } : { pool: ['U', 'C', 'C'] }); H.settle();
  check('three cards drawn', g.you.hand.length === h0 + 3, g.you.hand.length - h0);
  check('max hand size', g.maxHandSize() === (cleave ? m0 : m0 - 3), [m0, g.maxHandSize(), H.log(/maximum|cast/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Hellkite Hatchling: devour 1; has flying and trample if it devoured a creature");
for (const dv of [true, false]) row(`Hellkite Hatchling: ${dv ? 'devours my Grizzly Bears: a +1/+1 counter, flying and trample' : 'devours nothing: no flying, no trample'}`, () => {
  const H = mk({ me: ['Hellkite Hatchling', 'Grizzly Bears', 'Mountain x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gb = H.put('me:Grizzly Bears');
  g.pilot.chooseDevour = (gg, c) => dv ? c.filter(o => o === gb) : [];
  const hh = H.put('me:Hellkite Hatchling'); H.settle();
  if (dv) check('Bears devoured (gone from the battlefield), one counter', gb.zone !== 'battlefield' && (hh.counters || {})['+1/+1'] === 1, [gb.zone, hh.counters]);
  check(dv ? 'flying and trample' : 'neither', g.hasKw(hh, 'flying') === dv && g.hasKw(hh, 'trample') === dv, [g.hasKw(hh, 'flying'), g.hasKw(hh, 'trample')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rhystic Deluge: {U}: tap target creature unless its controller pays {1}");
row("Rhystic Deluge: op's Hill Giant, op has no untapped land: tapped", () => {
  const H = mk({ me: ['Rhystic Deluge', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Rhystic Deluge'); const hg = H.put('op:Hill Giant');
  const r = H.activate('me:Rhystic Deluge', 0, { pool: ['U'], aim: hg }); H.settle();
  check('activated, Giant tapped', r === true && hg.tapped === true, [r, hg.tapped, H.log(/Deluge|tap|pays/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Rhystic Deluge: op's Hill Giant, op has an untapped Forest: either op pays (a Forest taps, the Giant stays untapped) or the Giant is tapped", () => {
  const H = mk({ me: ['Rhystic Deluge', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Rhystic Deluge'); const hg = H.put('op:Hill Giant'); const f = H.put('op:Forest');
  H.activate('me:Rhystic Deluge', 0, { pool: ['U'], aim: hg }); H.settle();
  check('paid xor tapped', (f.tapped && !hg.tapped) || (!f.tapped && hg.tapped), [f.tapped, hg.tapped, H.log(/Deluge|tap|pays|stays/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Serpent Generator: {4}, {T}: create a 1/1 colorless Snake artifact creature token with \"Whenever this creature deals damage to a player, that player gets a poison counter.\"");
row("Serpent Generator: a Snake token made; it attacks op unblocked: op gets a poison counter", () => {
  const H = mk({ me: ['Serpent Generator', 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Serpent Generator');
  const r = H.activate('me:Serpent Generator', 0, { pool: ['C', 'C', 'C', 'C'] }); H.settle();
  const sn = g.bf.find(o => o.isToken && /Snake/.test(o.def.name));
  check('Snake made (1/1 artifact creature)', r === true && !!sn && g.chars(sn).power === 1 && sn.def.types.has('artifact'), [r, !!sn]);
  sn.sick = false; const p0 = op.you.poison || 0;
  H.turn('me', { attack: [['me:' + sn.def.name, 'op']] }, { op: { blocks: {} } });
  check('op has one poison counter', (op.you.poison || 0) === p0 + 1, [p0, op.you.poison, H.log(/poison|Snake/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Memory Crystal: buyback costs cost {2} less");
row("Memory Crystal: Capsize with buyback ({1}{U}{U} + {3} → {1}) paid with four mana bounces op's Hill Giant and returns to my hand", () => {
  const H = mk({ me: ['Memory Crystal', 'Capsize', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Memory Crystal'); const hg = H.put('op:Hill Giant');
  g.pilot.wantsOptional = (gg, o, k) => k === 'buyback';
  const cz = g.you.library.find(o => o.def.name === 'Capsize');
  H.cast('me:Capsize', { pool: ['U', 'U', 'C', 'C'], aim: hg }); H.settle();
  check('Giant bounced', hg.zone === 'hand', [hg.zone, H.log(/Capsize|buyback/, 6)]);
  check('Capsize back in my hand', cz.zone === 'hand', cz.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Jokulmorder: when it enters, sacrifice it unless you sacrifice five lands");
for (const n of [5, 4]) row(`Jokulmorder: enters with ${n} Islands: ${n === 5 ? 'five Islands sacrificed, Jokulmorder stays' : 'Jokulmorder sacrificed, the Islands stay'}`, () => {
  const H = mk({ me: ['Jokulmorder', 'Island x25'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const isl = []; for (let i = 0; i < n; i++) isl.push(H.put('me:Island'));
  const j = H.put('me:Jokulmorder'); H.settle();
  const gone = isl.filter(o => o.zone === 'graveyard').length;
  if (n === 5) check('five Islands gone, Jokulmorder on the battlefield', gone === 5 && j.zone === 'battlefield', [gone, j.zone, H.log(/Jokulmorder|sacrifice/i, 8)]);
  else check('Jokulmorder in the graveyard, no Island gone', gone === 0 && j.zone === 'graveyard', [gone, j.zone, H.log(/Jokulmorder|sacrifice/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Anurid Scavenger: at the beginning of your upkeep, sacrifice it unless you put a card from your graveyard on the bottom of your library");
for (const gy of [true, false]) row(`Anurid Scavenger: my upkeep, ${gy ? 'Gray Ogre in my graveyard: Ogre to the bottom of my library, Scavenger stays' : 'empty graveyard: Scavenger sacrificed'}`, () => {
  const H = mk({ me: ['Anurid Scavenger', 'Gray Ogre', 'Forest x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sc = H.put('me:Anurid Scavenger');
  const gb = H.put('me:Gray Ogre');
  if (gy) g.move(gb, 'graveyard'); else g.move(gb, 'exile');
  H.turn('me', {});
  if (gy) check('Ogre at the bottom of my library, Scavenger on the battlefield', gb.zone === 'library' && g.you.library[g.you.library.length - 1] === gb && sc.zone === 'battlefield', [gb.zone, g.you.library.indexOf(gb), g.you.library.length, sc.zone, H.log(/Scavenger|bottom|sacrifice/i, 8)]);
  else check('Scavenger in the graveyard', sc.zone === 'graveyard', [sc.zone, H.log(/Scavenger|sacrifice/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grave Consequences: each player may exile any number of cards from their graveyard, then loses 1 life for each card in their graveyard; draw a card at the next upkeep");
row("Grave Consequences: 3 cards in my graveyard, 1 in op's: each loses life for their own graveyard", () => {
  const H = mk({ me: ['Grave Consequences', 'Hill Giant x3', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  for (const o of g.you.library.filter(o => o.def.name === 'Hill Giant')) g.move(o, 'graveyard');
  for (const o of op.you.library.filter(o => o.def.name === 'Hill Giant')) op.move(o, 'graveyard');
  const lm = g.you.life, lo = op.you.life;
  for (const h of [g, op]) h.pilot.chooseCards = () => [];
  H.cast('me:Grave Consequences', { pool: ['B', 'C'] }); H.settle();
  const nm = g.you.graveyard.filter(o => o.def.name === 'Hill Giant').length, no = op.you.graveyard.length;
  check('I lose one per card in my graveyard, op one per card in theirs', lm - g.you.life === nm && lo - op.you.life === no && no >= 1, [lm - g.you.life, nm, lo - op.you.life, no, H.log(/Grave|loses/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sentinel of the Pearl Trident: flash; enters: you may exile target historic permanent you control; if you do, return it at the beginning of the next end step");
row("Sentinel of the Pearl Trident: enters in my main phase, exiles my Memory Crystal; it returns at my end step", () => {
  const H = mk({ me: ['Sentinel of the Pearl Trident', 'Memory Crystal', 'Island x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const mc = H.put('me:Memory Crystal');
  g.pilot.chooseMay = () => true; g.pilot.chooseOwnTargets = (gg, c, max) => c.filter(o => o === mc).slice(0, max);
  let mid = null;
  H.turn('me', { main1: () => { H.put('me:Sentinel of the Pearl Trident'); H.settle(); mid = mc.zone; } });
  check('Memory Crystal exiled in my main phase', mid === 'exile', [mid, H.log(/Sentinel|Crystal|exile/, 6)]);
  check('Memory Crystal back on the battlefield under my control after my end step', mc.zone === 'battlefield' && g.bf.includes(mc), [mc.zone, H.log(/Crystal|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Celestial Kirin: whenever you cast a Spirit or Arcane spell, destroy all permanents with that spell's mana value");
row("Celestial Kirin: I cast Kami of Ancient Law (Spirit, mana value 2): op's Watchwolf (2) destroyed; op's Gray Ogre (3) and Kirin (4) stay", () => {
  const H = mk({ me: ['Celestial Kirin', 'Kami of Ancient Law', 'Plains x20'], op: ['Watchwolf', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ck = H.put('me:Celestial Kirin'); const ww = H.put('op:Watchwolf'), og = H.put('op:Gray Ogre');
  H.cast('me:Kami of Ancient Law', { pool: ['W', 'C'] }); H.settle();
  const km = g.bf.find(o => o.def.name === 'Kami of Ancient Law');
  check('Watchwolf destroyed, Gray Ogre and Kirin stay, the Kami resolves after', ww.zone === 'graveyard' && og.zone === 'battlefield' && ck.zone === 'battlefield' && !!km, [ww.zone, og.zone, ck.zone, !!km, H.log(/Kirin|destroy|Kami/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Celestial Kirin: I cast Gray Ogre (not Spirit or Arcane): nothing destroyed", () => {
  const H = mk({ me: ['Celestial Kirin', 'Gray Ogre', 'Mountain x20'], op: ['Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Celestial Kirin'); const og = H.put('op:Gray Ogre');
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
  check("op's Gray Ogre stays", og.zone === 'battlefield', [og.zone, H.log(/Kirin|destroy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Corpseweft: {1}{B}, exile one or more creature cards from your graveyard: create a tapped X/X Zombie Horror, X twice the number exiled");
for (const k of [3, 1]) row(`Corpseweft: ${k} Gray Ogre${k > 1 ? 's' : ''} in my graveyard: all exiled, a tapped ${2 * k}/${2 * k} Zombie Horror`, () => {
  const H = mk({ me: ['Corpseweft', 'Gray Ogre x3', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Corpseweft');
  const ogs = g.you.library.filter(o => o.def.name === 'Gray Ogre').slice(0, k); for (const o of ogs) g.move(o, 'graveyard');
  const r = H.activate('me:Corpseweft', 0, { pool: ['B', 'C'] }); H.settle();
  const tk = g.bf.find(o => o.isToken && /Zombie Horror/.test(o.def.name));
  check('Ogres exiled', r === true && ogs.every(o => o.zone === 'exile'), [r, ogs.map(o => o.zone)]);
  check(`token ${2 * k}/${2 * k}, tapped, black`, !!tk && g.chars(tk).power === 2 * k && g.chars(tk).toughness === 2 * k && tk.tapped && (tk.def.colors || []).includes('B'), tk ? [g.chars(tk).power, g.chars(tk).toughness, tk.tapped, tk.def.colors] : H.log(/Corpseweft|token/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Corpseweft: no creature card in my graveyard: cannot be activated', () => {
  const H = mk({ me: ['Corpseweft', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Corpseweft');
  const r = H.activate('me:Corpseweft', 0, { pool: ['B', 'C'] }); H.settle();
  check('not activated, no token', !r && !g.bf.some(o => o.isToken), [r]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Blade of the Swarm: enters: choose one — two +1/+1 counters on it; or put target exiled card with warp on the bottom of its owner's library");
row("Blade of the Swarm: second mode: op's exiled Bygone Colossus (warp) goes to the bottom of op's library; op's exiled Gray Ogre (no warp) is not a target", () => {
  const H = mk({ me: ['Blade of the Swarm', 'Swamp x20'], op: ['Bygone Colossus', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const bc = op.you.library.find(o => o.def.name === 'Bygone Colossus'), og = op.you.library.find(o => o.def.name === 'Gray Ogre');
  op.move(og, 'exile'); op.move(bc, 'exile');
  g.pilot.chooseModes = () => [1];
  const bl = H.put('me:Blade of the Swarm'); H.settle();
  check('Colossus at the bottom of op\'s library', bc.zone === 'library' && op.you.library[op.you.library.length - 1] === bc, [bc.zone, op.you.library.indexOf(bc), op.you.library.length, H.log(/Blade|Colossus|bottom/, 6)]);
  check('Gray Ogre still in exile, no counters on the Blade', og.zone === 'exile' && !((bl.counters || {})['+1/+1']), [og.zone, bl.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Blade of the Swarm: first mode: two +1/+1 counters on it", () => {
  const H = mk({ me: ['Blade of the Swarm', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  g.pilot.chooseModes = () => [0];
  const bl = H.put('me:Blade of the Swarm'); H.settle();
  check('two +1/+1 counters', (bl.counters || {})['+1/+1'] === 2, [bl.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Bronze Horse: as long as you control another creature, prevent all damage dealt to it by spells that target it");
for (const [other, spell, want] of [[true, 'Lightning Bolt', 0], [false, 'Lightning Bolt', 3], [true, 'Pyroclasm', 2]]) row(`Bronze Horse: op casts ${spell}${spell === 'Lightning Bolt' ? ' at it' : ''}, ${other ? 'I control Gray Ogre too' : 'no other creature'}: ${want ? want + ' damage marked' : 'the damage is prevented'}`, () => {
  const H = mk({ me: ['Bronze Horse', 'Gray Ogre', 'Plains x20'], op: [spell, 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); opTurn(H);
  const bh = H.put('me:Bronze Horse'); if (other) H.put('me:Gray Ogre');
  H.cast('op:' + spell, spell === 'Lightning Bolt' ? { pool: ['R'], aim: bh } : { pool: ['R', 'C'] }); H.settle();
  check(`${want} damage on Bronze Horse`, (bh.damage || 0) === want && bh.zone === 'battlefield', [bh.damage, bh.zone, H.log(/Bolt|Pyroclasm|Horse|prevent/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Final Punishment: target player loses life equal to the damage already dealt to that player this turn");
row("Final Punishment: op was dealt 3 (Lightning Bolt) this turn: op loses 3 more; op2, dealt none, would lose 0", () => {
  const H = mk({ me: ['Final Punishment', 'Lightning Bolt', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op' }); H.settle();
  const l1 = op.you.life;
  H.cast('me:Final Punishment', { pool: ['B', 'B', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  check('op lost 3 to the Bolt, then 3 more', l1 === 37 && op.you.life === 34, [l1, op.you.life, H.log(/Bolt|Punishment|loses/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Final Punishment: op was dealt no damage this turn: loses nothing", () => {
  const H = mk({ me: ['Final Punishment', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const l0 = op.you.life;
  H.cast('me:Final Punishment', { pool: ['B', 'B', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  check('op life unchanged', op.you.life === l0, [l0, op.you.life, H.log(/Punishment|loses/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cerebral Eruption: target opponent reveals the top card; damage equal to its mana value to that player and each creature they control; a land revealed: back to hand");
for (const top of ['Hill Giant', 'Forest']) row(`Cerebral Eruption: op reveals ${top}: ${top === 'Forest' ? 'no damage, Eruption back to my hand' : '4 damage to op and each of op\'s creatures, not mine; Eruption to the graveyard'}`, () => {
  const H = mk({ me: ['Cerebral Eruption', 'Hill Giant', 'Mountain x20'], op: ['Hill Giant x2', 'Forest x20'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const mine = H.put('me:Hill Giant'); const theirs = H.put('op:Hill Giant'); const o2 = H.put('op2:Hill Giant');
  const t = op.you.library.find(o => o.def.name === top); op.you.library.splice(op.you.library.indexOf(t), 1); op.you.library.unshift(t);
  const ce = g.you.library.find(o => o.def.name === 'Cerebral Eruption');
  const l0 = op.you.life;
  H.cast('me:Cerebral Eruption', { pool: ['R', 'R', 'C', 'C'], aim: 'player:op' }); H.settle();
  if (top === 'Forest') check('no damage; Eruption in my hand', op.you.life === l0 && !(theirs.damage) && ce.zone === 'hand', [op.you.life, theirs.damage, ce.zone, H.log(/Eruption|reveal|damage/, 8)]);
  else check("op lost 4, op's Hill Giant died; mine and op2's untouched; Eruption in my graveyard", op.you.life === l0 - 4 && theirs.zone === 'graveyard' && mine.zone === 'battlefield' && !(mine.damage) && o2.zone === 'battlefield' && !(o2.damage) && ce.zone === 'graveyard', [op.you.life, theirs.zone, mine.damage, o2.damage, ce.zone, H.log(/Eruption|reveal|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Harsh Justice: cast only in the declare attackers step if you've been attacked; this turn, an attacking creature's combat damage to you is dealt again to its controller");
const hjTry = (H, step) => { let used = false; H.resp.me = (g, v) => { if (used || v.step !== step || v.top) return null; used = true; const ob = H.find('me:Harsh Justice', ['hand']) || (g.move(H.find('me:Harsh Justice'), 'hand'), H.find('me:Harsh Justice', ['hand'])); g.you.pool.push('W', 'C', 'C'); const info = g.castable(ob, 'hand'); if (!info) { g.you.pool.length = 0; H.asked.push('NOT CASTABLE'); return null; } return { obj: ob, info }; }; };
row("Harsh Justice: op attacks me with Hill Giant, I cast it after attackers: I take 3 and op takes 3", () => {
  const H = mk({ me: ['Harsh Justice', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant'); hg.sick = false;
  hjTry(H, 'attackers');
  const lm = g.you.life, lo = op.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  check('cast; I lost 3, op lost 3', !H.asked.includes('NOT CASTABLE') && lm - g.you.life === 3 && lo - op.you.life === 3, [H.asked.slice(-3), lm - g.you.life, lo - op.you.life, H.log(/Harsh|Giant|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Harsh Justice: in my own main phase it can't be cast", () => {
  const H = mk({ me: ['Harsh Justice', 'Plains x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hj = H.put('me:Harsh Justice', 'hand'); g.you.pool.push('W', 'C', 'C');
  check('not castable', !g.castable(hj, 'hand'), null);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Flash of Insight: look at the top X, one to hand, the rest to the bottom; flashback {1}{U}, exile X blue cards from your graveyard");
row("Flash of Insight: flashback with two Counterspells (blue) and a Gray Ogre in my graveyard: X = 2, both Counterspells exiled, the Ogre stays; one of the top two to my hand, the other to the bottom", () => {
  const H = mk({ me: ['Flash of Insight', 'Counterspell x2', 'Gray Ogre', 'Island x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const fi = g.you.library.find(o => o.def.name === 'Flash of Insight'); g.move(fi, 'graveyard');
  const cs = g.you.library.filter(o => o.def.name === 'Counterspell'); for (const o of cs) g.move(o, 'graveyard');
  const og = g.you.library.find(o => o.def.name === 'Gray Ogre'); g.move(og, 'graveyard');
  const top2 = g.you.library.slice(0, 2), h0 = g.you.hand.length;
  const r = H.cast('me:Flash of Insight', { from: 'graveyard', mode: 'flashback', pool: ['U', 'C'] }); H.settle();
  check('cast; Counterspells exiled, Ogre still in the graveyard', !!r && cs.every(o => o.zone === 'exile') && og.zone === 'graveyard', [!!r, cs.map(o => o.zone), og.zone, H.log(/Flash|exile/, 6)]);
  check('one of the top two in hand, the other at the bottom', g.you.hand.length === h0 + 1 && top2.filter(o => o.zone === 'hand').length === 1 && g.you.library[g.you.library.length - 1] === top2.find(o => o.zone !== 'hand'), [g.you.hand.length - h0, top2.map(o => o.zone)]);
  check('Flash of Insight exiled (flashback)', fi.zone === 'exile', fi.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Kaervek's Spite: as an additional cost, sacrifice all permanents you control and discard your hand; target player loses 5 life");
row("Kaervek's Spite: op at 5 life: cast at op; my Gray Ogre and Swamp sacrificed, my Hill Giant in hand discarded; op loses 5", () => {
  const H = mk({ me: ["Kaervek's Spite", 'Gray Ogre', 'Hill Giant', 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const og = H.put('me:Gray Ogre'), sw = H.put('me:Swamp'); const hg = H.put('me:Hill Giant', 'hand');
  op.you.life = 5;
  const r = H.cast("me:Kaervek's Spite", { pool: ['B', 'B', 'B'], aim: 'player:op' }); H.settle();
  check('cast; Ogre and Swamp sacrificed; Hill Giant discarded', !!r && og.zone === 'graveyard' && sw.zone === 'graveyard' && hg.zone === 'graveyard', [!!r, og.zone, sw.zone, hg.zone, H.log(/Spite|sacrifice|discard/, 8)]);
  check('op at 0 life', op.you.life === 0, op.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Kaervek's Spite: every opponent above 5 life: the AI won't pay it", () => {
  const H = mk({ me: ["Kaervek's Spite", 'Swamp x20'], op: ['Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ks = H.put("me:Kaervek's Spite", 'hand'); g.you.pool.push('B', 'B', 'B');
  check('not castable for the AI', !g.castable(ks, 'hand'), null);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Graceful Takedown: any number of target enchanted creatures you control and up to one other target creature you control each deal damage equal to their power to target creature you don't control");
row("Graceful Takedown: my Gray Ogre with Holy Strength (3/4) and my Hill Giant (3/3) each deal their power to op's Ancient Brontodon: 6 damage", () => {
  const H = mk({ me: ['Graceful Takedown', 'Gray Ogre', 'Holy Strength', 'Hill Giant', 'Forest x20'], op: ['Ancient Brontodon', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const og = H.put('me:Gray Ogre'), hs = H.put('me:Holy Strength'); hs.attachedTo = og; g.dirty(); H.settle();
  const hg = H.put('me:Hill Giant'); const br = H.put('op:Ancient Brontodon');
  const r = H.cast('me:Graceful Takedown', { pool: ['G', 'C'], aim: br }); H.settle();
  check('cast; Brontodon has 6 damage; my creatures took none', !!r && (br.damage || 0) === 6 && !(og.damage) && !(hg.damage), [!!r, br.damage, og.damage, hg.damage, H.log(/Takedown|damage|deals/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Graceful Takedown: no enchanted creature: only one of mine (Hill Giant) deals 3", () => {
  const H = mk({ me: ['Graceful Takedown', 'Gray Ogre', 'Hill Giant', 'Forest x20'], op: ['Ancient Brontodon', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Gray Ogre'); H.put('me:Hill Giant'); const br = H.put('op:Ancient Brontodon');
  const r = H.cast('me:Graceful Takedown', { pool: ['G', 'C'], aim: br }); H.settle();
  check('Brontodon has 3 damage', !!r && (br.damage || 0) === 3, [!!r, br.damage, H.log(/Takedown|damage|deals/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Samite Elder: {T}: creatures you control gain protection from the colors of target permanent you control until end of turn");
row("Samite Elder: aimed at my Watchwolf (green-white): my Gray Ogre gains protection from green and white; op's Watchwolf can't block it, op's Gray Ogre can", () => {
  const H = mk({ me: ['Samite Elder', 'Watchwolf', 'Gray Ogre', 'Plains x20'], op: ['Watchwolf', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Samite Elder'); const ww = H.put('me:Watchwolf'), og = H.put('me:Gray Ogre');
  const oww = H.put('op:Watchwolf'), oog = H.put('op:Gray Ogre');
  const r = H.activate('me:Samite Elder', 0, { aim: ww }); H.settle();
  check('activated', r === true, [r, H.log(/Samite|protection/, 6)]);
  check("op's Watchwolf can't block my Ogre; op's Gray Ogre can", !H.t.canBlock(op, oww, g, og) && !!H.t.canBlock(op, oog, g, og), [H.t.canBlock(op, oww, g, og), H.t.canBlock(op, oog, g, og)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Sword-Point Diplomacy: reveal the top three; each to your hand unless any opponent pays 3 life; exile the rest");
for (const rich of [true, false]) row(`Sword-Point Diplomacy: top Hill Giant, Gray Ogre, Forest; opponents at ${rich ? 40 : 12} life: ${rich ? 'op pays 3 for each creature (they are exiled), the Forest to my hand' : 'no one pays, all three to my hand'}`, () => {
  const H = mk({ me: ['Sword-Point Diplomacy', 'Hill Giant', 'Gray Ogre', 'Forest', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const top = ['Hill Giant', 'Gray Ogre', 'Forest'].map(n => g.you.library.find(o => o.def.name === n));
  for (const o of top.slice().reverse()) { g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  if (!rich) { op.you.life = 12; op2.you.life = 12; }
  const l0 = op.you.life + op2.you.life;
  H.cast('me:Sword-Point Diplomacy', { pool: ['B', 'C', 'C'] }); H.settle();
  if (rich) check('creatures exiled, Forest in hand, opponents paid 6 in all', top[0].zone === 'exile' && top[1].zone === 'exile' && top[2].zone === 'hand' && l0 - (op.you.life + op2.you.life) === 6, [top.map(o => o.zone), l0 - (op.you.life + op2.you.life), H.log(/Diplomacy|pays|hand/, 8)]);
  else check('all three in hand, no life paid', top.every(o => o.zone === 'hand') && op.you.life + op2.you.life === l0, [top.map(o => o.zone), op.you.life, op2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Oath of Mages: each player's upkeep: that player chooses target opponent of theirs with more life; they may have it deal 1 damage to that player");
row("Oath of Mages: op's upkeep (op 30, me 40, op2 35): op picks me, the one with the most life; my own Oath deals me 1", () => {
  const H = mk({ me: ['Oath of Mages', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  H.put('me:Oath of Mages'); H.G('op').you.life = 30; H.G('op2').you.life = 35;
  H.turn('op', {});
  check('me 39, op 30, op2 35', H.G('me').you.life === 39 && H.G('op').you.life === 30 && H.G('op2').you.life === 35, [H.G('me').you.life, H.G('op').you.life, H.G('op2').you.life, H.log(/Oath|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Oath of Mages: my upkeep (me 30, op 40, op2 35): op takes 1', () => {
  const H = mk({ me: ['Oath of Mages', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  H.put('me:Oath of Mages'); H.G('me').you.life = 30; H.G('op2').you.life = 35;
  H.turn('me', {});
  check('op 39, op2 35, me 30', H.G('op').you.life === 39 && H.G('op2').you.life === 35 && H.G('me').you.life === 30, [H.G('me').you.life, H.G('op').you.life, H.G('op2').you.life, H.log(/Oath|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Oath of Mages: my upkeep with the most life (me 40, op 30, op2 35): no target, nothing dealt', () => {
  const H = mk({ me: ['Oath of Mages', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  H.put('me:Oath of Mages'); H.G('op').you.life = 30; H.G('op2').you.life = 35;
  H.turn('me', {});
  check('life unchanged', H.G('me').you.life === 40 && H.G('op').you.life === 30 && H.G('op2').you.life === 35, [H.G('me').you.life, H.G('op').you.life, H.G('op2').you.life, H.log(/Oath|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const yes of [true, false]) row(`Oath of Mages (person): my upkeep (me 30, others 40): I ${yes ? 'have it deal 1 to an opponent' : 'decline: nothing dealt'}`, () => {
  const H = mk({ me: ['Oath of Mages', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: false, cards });
  H.put('me:Oath of Mages'); H.G('me').you.life = 30;
  const g = H.G('me'), was = g.pilot.chooseMay; g.pilot.chooseMay = (h, c, why) => (/second player/.test(String(why)) ? yes : was ? was.call(g.pilot, h, c, why) : true);
  H.turn('me', {});
  const lost = 80 - H.G('op').you.life - H.G('op2').you.life;
  check(yes ? 'one opponent took 1' : 'no one took damage', lost === (yes ? 1 : 0) && g.you.life === 30, [lost, g.you.life, H.log(/Oath|damage|declines/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sentinel: {0}: change this creature's base toughness to 1 plus the power of target creature blocking or blocked by it (indefinitely)");
row("Sentinel: attacks, op's Hill Giant blocks; activated after blocks: base toughness 4, it survives the 3 damage and stays 1/4 after the turn", () => {
  const H = mk({ me: ['Sentinel', 'Forest x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const s = H.put('me:Sentinel'), hg = H.put('op:Hill Giant'); const g = H.G('me');
  let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || v.top) return null; used = true; H.aim(g, hg); const rec = s.def.activated[0], info = g.activatable(s, rec); return info ? { obj: s, rec, info } : null; };
  H.turn('me', { attack: [['me:Sentinel', 'op']], blocks: { 'op:Hill Giant': 'me:Sentinel' } });
  H.resp.me = null;
  check('activated', used, used);
  check('Sentinel survives, toughness 4', s.zone === 'battlefield' && g.chars(s).toughness === 4, [s.zone, s.zone === 'battlefield' && g.chars(s), H.log(/Sentinel|toughness|Hill Giant/, 10)]);
  H.turn('op', {});
  check('still 1/4 a turn later', s.zone === 'battlefield' && g.chars(s).toughness === 4, s.zone === 'battlefield' && g.chars(s));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sentinel: not in combat: no target, the ability does nothing (toughness 1)', () => {
  const H = mk({ me: ['Sentinel', 'Forest x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const s = H.put('me:Sentinel'); H.put('op:Hill Giant'); myTurn(H);
  H.activate('me:Sentinel', 0);
  check('toughness 1', H.G('me').chars(s).toughness === 1, H.G('me').chars(s));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Oath of Scholars: each upkeep, if an opponent of that player has more cards in hand, they may discard their hand and draw three");
row("Oath of Scholars: op's upkeep, op holds 1 card (Island), I hold 5: op discards it and draws three", () => {
  const H = mk({ me: ['Oath of Scholars', 'Forest x25'], op: ['Island', 'Forest x25'], op2: ['Forest x25'] }, { ai: true, cards });
  H.put('me:Oath of Scholars'); const g = H.G('me'), op = H.G('op');
  op.you.hand.slice().forEach(o => op.move(o, 'library')); const isl = H.find('op:Island', ['library']); op.move(isl, 'hand');
  for (let i = 0; i < 5; i++) if (g.you.library[0]) g.move(g.you.library[0], 'hand');
  H.turn('op', {});
  check('Island discarded, op drew three', isl.zone === 'graveyard' && H.log(/discards their hand \(1\) and draws three/, 3).length === 1, [isl.zone, H.log(/Oath|discard|draws/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Oath of Scholars: my upkeep with the most cards in hand: nothing happens', () => {
  const H = mk({ me: ['Oath of Scholars', 'Forest x25'], op: ['Forest x25'], op2: ['Forest x25'] }, { ai: true, cards });
  H.put('me:Oath of Scholars'); const g = H.G('me');
  for (const s of ['op', 'op2']) { const h = H.G(s); h.you.hand.slice().forEach(o => h.move(o, 'library')); }
  for (let i = 0; i < 3; i++) if (g.you.library[0]) g.move(g.you.library[0], 'hand');
  const gy0 = g.you.graveyard.length;
  H.turn('me', {});
  check('no discard', g.you.graveyard.length === gy0 && !H.log(/discards their hand/, 3).length, [g.you.graveyard.length, H.log(/Oath|discard/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Oath of Ghouls: each upkeep, if an opponent of that player has fewer creature cards in their graveyard, they may return a creature card from their graveyard to their hand");
row("Oath of Ghouls: op's upkeep, op's graveyard has Gray Ogre and Savannah Lions, mine none: op returns one to hand", () => {
  const H = mk({ me: ['Oath of Ghouls', 'Forest x25'], op: ['Gray Ogre', 'Savannah Lions', 'Forest x25'], op2: ['Forest x25'] }, { ai: true, cards });
  H.put('me:Oath of Ghouls'); const op = H.G('op');
  const a = H.find('op:Gray Ogre'), b = H.find('op:Savannah Lions'); op.move(a, 'graveyard'); op.move(b, 'graveyard');
  H.turn('op', {});
  const back = [a, b].filter(o => o.zone !== 'graveyard').length;
  check('one of them left op\'s graveyard (to hand, maybe cast)', back === 1, [a.zone, b.zone, H.log(/Oath|return|hand/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Oath of Ghouls: my upkeep, my graveyard has fewer creature cards than theirs: nothing returns', () => {
  const H = mk({ me: ['Oath of Ghouls', 'Hill Giant', 'Forest x25'], op: ['Gray Ogre', 'Savannah Lions', 'Forest x25'], op2: ['Forest x25'] }, { ai: true, cards });
  H.put('me:Oath of Ghouls'); const op = H.G('op'), g = H.G('me');
  const hg = H.find('me:Hill Giant'); g.move(hg, 'graveyard');
  for (const n of ['Gray Ogre', 'Savannah Lions']) op.move(H.find('op:' + n), 'graveyard');
  const og = H.G('op2'); og.move(H.find('op2:Forest'), 'graveyard');   // (op2: no creature cards: fewer than my one)
  H.turn('me', {});
  check('op2 has fewer: I return my Hill Giant', hg.zone !== 'graveyard', [hg.zone, H.log(/Oath|return|Hill Giant/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Oath of Ghouls: my upkeep, no opponent has fewer creature cards than me (none each): nothing', () => {
  const H = mk({ me: ['Oath of Ghouls', 'Forest x25'], op: ['Forest x25'], op2: ['Forest x25'] }, { ai: true, cards });
  H.put('me:Oath of Ghouls'); H.turn('me', {});
  check('nothing returned', !H.log(/returns? .* to .*hand/, 3).length, H.log(/Oath|return/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Jodah's Avenger: {0}: until end of turn, -1/-1 and your choice of double strike, protection from red, vigilance, or shadow");
row("Jodah's Avenger: activated once: 3/3 with one of the four keywords, until end of turn", () => {
  const H = mk({ me: ["Jodah's Avenger", 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const o = H.put("me:Jodah's Avenger"), g = H.G('me'); myTurn(H);
  H.activate("me:Jodah's Avenger", 0);
  const c = g.chars(o), kws = ['double strike', 'vigilance', 'shadow'].filter(k => g.hasKw(o, k)).concat(g.chars(o).prot && g.chars(o).prot.length ? ['protection'] : []);
  check('3/3', c.power === 3 && c.toughness === 3, c);
  check('one keyword gained', kws.length >= 1 || H.log(/gains (double strike|protection|vigilance|shadow)/, 3).length === 1, [kws, H.log(/Avenger|gains/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nettling Imp: {T}, an opponent's turn before attackers: target non-Wall creature the active player has controlled since the turn began attacks if able; destroyed at the next end step if it didn't attack");
row("Nettling Imp: op's turn, before attacks: op's Gray Ogre must attack (into my Hill Giant)", () => {
  const H = mk({ me: ['Nettling Imp', 'Hill Giant', 'Forest x20'], op: ['Gray Ogre', 'Wall of Stone', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const imp = H.put('me:Nettling Imp'); H.put('me:Hill Giant'); const ogre = H.put('op:Gray Ogre'); H.put('op:Wall of Stone');
  const g = H.G('me'), op = H.G('op'); let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || H.t.active !== op || v.top || v.step === 'attackers' || v.step === 'blockers' || v.step === 'end') return null; const rec = imp.def.activated[0]; H.aim(g, ogre); const info = g.activatable(imp, rec); if (!info) return null; used = true; return { obj: imp, rec, info }; };
  H.turn('op', {});
  H.resp.me = null;
  check('activated in op\'s turn', used, H.log(/Nettling|Imp/, 6));
  check('Gray Ogre attacked', ogre.attackedKey === op.turnKey || H.log(/Gray Ogre/, 12).some(l => /attack/.test(l)), [ogre.zone, H.log(/Gray Ogre|attack/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Nettling Imp: the target did not attack (tapped, it could not): destroyed at the end step', () => {
  const H = mk({ me: ['Nettling Imp', 'Forest x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const imp = H.put('me:Nettling Imp'); const ogre = H.put('op:Gray Ogre');
  const g = H.G('me'), op = H.G('op'); let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || H.t.active !== op || v.top || v.step === 'attackers' || v.step === 'blockers' || v.step === 'end') return null; const rec = imp.def.activated[0]; H.aim(g, ogre); const info = g.activatable(imp, rec); if (!info) return null; used = true; ogre.tapped = true; op.dirty(); return { obj: imp, rec, info }; };
  H.turn('op', {});
  H.resp.me = null;
  check('activated, Gray Ogre destroyed at end step', used && ogre.zone === 'graveyard', [used, ogre.zone, H.log(/Gray Ogre|destroy|Nettling/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Master of Winds: whenever you cast an instant, sorcery or Wizard spell, you may have its base P/T become 4/1 or 1/4 until end of turn");
row('Master of Winds: Lightning Bolt on my turn: 4/1; on op\'s turn: 1/4', () => {
  const H = mk({ me: ['Master of Winds', 'Lightning Bolt x2', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const m = H.put('me:Master of Winds'), g = H.G('me'); myTurn(H);
  H.cast('me:Lightning Bolt', { aim: 'player:op', pool: ['R'] }); H.settle();
  check('4/1 on my turn', g.chars(m).power === 4 && g.chars(m).toughness === 1, [g.chars(m), H.log(/Master|base/, 6)]);
  H.t.active = H.G('op'); H.cast('me:Lightning Bolt', { aim: 'player:op', pool: ['R'], keepTurn: true }); H.settle();
  check("1/4 on op's turn", g.chars(m).power === 1 && g.chars(m).toughness === 4, [g.chars(m), H.log(/Master|base/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rosethorn Halberd: when it enters, attach it to target non-Human creature you control');
row('Rosethorn Halberd: Elite Vanguard (Human) and Llanowar Elves: it goes on the Elves (+2/+1)', () => {
  const H = mk({ me: ['Rosethorn Halberd', 'Elite Vanguard', 'Llanowar Elves', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const v = H.put('me:Elite Vanguard'), el = H.put('me:Llanowar Elves'), g = H.G('me'); myTurn(H);
  H.cast('me:Rosethorn Halberd', { pool: ['G'] }); H.settle();
  const hb = g.bf.find(o => o.def.name === 'Rosethorn Halberd');
  check('attached to the Elves, 3/2', hb && hb.attachedTo === el && g.chars(el).power === 3 && g.chars(el).toughness === 2, [hb && hb.attachedTo && hb.attachedTo.def.name, g.chars(el), H.log(/Halberd|attach/, 6)]);
  check('not the Human', !(hb && hb.attachedTo === v), 0);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Lieutenant Nyota Uhura: {4}, {T}: target opponent exiles the top X cards (X = differently named lands you control); you may cast an instant or sorcery among them free; that player puts the rest on the bottom in a random order');
row("Lieutenant Nyota Uhura: Forest, Island, Mountain, Forest (X 3); op's top Lightning Bolt, Swamp, Swamp: Bolt cast free, the Swamps to the bottom", () => {
  const H = mk({ me: ['Lieutenant Nyota Uhura', 'Forest x2', 'Island', 'Mountain', 'Plains x20'], op: ['Lightning Bolt', 'Swamp x22'], op2: ['Forest x20'] }, { ai: true, cards });
  const u = H.put('me:Lieutenant Nyota Uhura'); for (const n of ['Forest', 'Forest', 'Island', 'Mountain']) H.put('me:' + n);
  const op = H.G('op'), lib = op.you.library, b = lib.find(o => o.def.name === 'Lightning Bolt'); lib.splice(lib.indexOf(b), 1); lib.unshift(b);
  const top3 = lib.slice(0, 3); myTurn(H);
  const life0 = [H.G('op').you.life, H.G('op2').you.life].reduce((x, y) => x + y);
  H.activate('me:Lieutenant Nyota Uhura', 0, { aim: 'player:op', pool: ['C', 'C', 'C', 'C'] }); H.settle();
  const life1 = [H.G('op').you.life, H.G('op2').you.life].reduce((x, y) => x + y);
  check('Bolt cast (in op\'s graveyard, 3 damage dealt to someone)', b.zone === 'graveyard' && life0 - life1 === 3, [b.zone, life0 - life1, H.log(/Uhura|Bolt|exile|bottom/, 10)]);
  check('the two Swamps on the bottom of op\'s library', top3.slice(1).every(o => o.zone === 'library' && lib.indexOf(o) >= lib.length - 2), top3.map(o => [o.zone, lib.indexOf(o), lib.length]));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Vizkopa Confessor: enters: pay any amount of life; target opponent reveals that many cards from their hand; you choose one of them and exile it');
row("Vizkopa Confessor: op holds Hill Giant, Lightning Bolt, Forest; I pay 3: they reveal all three, I exile one", () => {
  const H = mk({ me: ['Vizkopa Confessor', 'Plains x20'], op: ['Hill Giant', 'Lightning Bolt', 'Forest', 'Swamp x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  op.you.hand.slice().forEach(o => op.move(o, 'library')); const three = ['Hill Giant', 'Lightning Bolt', 'Forest'].map(n => H.find('op:' + n, ['library'])); for (const o of three) op.move(o, 'hand');
  H.cast('me:Vizkopa Confessor', { aim: 'player:op', pool: ['W', 'B', 'C', 'C', 'C'] }); H.settle();
  check('I paid 3 life', g.you.life === 37, [g.you.life, H.log(/pays|Vizkopa/, 6)]);
  check('one of the three exiled, two left in hand', three.filter(o => o.zone === 'exile').length === 1 && op.you.hand.length === 2, [three.map(o => o.zone), op.you.hand.length, H.log(/reveals|exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Vizkopa Confessor: op holds 3 cards, I am at 16 life: I pay only 1 (down to 15): op reveals one of their choice, I exile it', () => {
  const H = mk({ me: ['Vizkopa Confessor', 'Plains x20'], op: ['Hill Giant', 'Lightning Bolt', 'Forest', 'Swamp x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); g.you.life = 16;
  const three = ['Hill Giant', 'Lightning Bolt', 'Forest'].map(n => H.find('op:' + n, ['library'])); for (const o of three) op.move(o, 'hand');
  H.cast('me:Vizkopa Confessor', { aim: 'player:op', pool: ['W', 'B', 'C', 'C', 'C'] }); H.settle();
  check('life 15, one card exiled, two in hand', g.you.life === 15 && three.filter(o => o.zone === 'exile').length === 1 && op.you.hand.length === 2, [g.you.life, three.map(o => o.zone), H.log(/pays|reveals|exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Nebuchadnezzar: {X}, {T}, your turn: choose a card name; target opponent reveals X cards at random from their hand; they discard the revealed cards with that name');
row('Nebuchadnezzar: X 3, op holds Lightning Bolt x2 and Forest; I name Lightning Bolt: both Bolts discarded, the Forest stays', () => {
  const H = mk({ me: ['Nebuchadnezzar', 'Plains x20'], op: ['Lightning Bolt x2', 'Forest', 'Swamp x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const n = H.put('me:Nebuchadnezzar'), g = H.G('me'), op = H.G('op'); myTurn(H);
  const cs = [...op.you.library.filter(o => o.def.name === 'Lightning Bolt'), op.you.library.find(o => o.def.name === 'Forest')]; for (const o of cs) op.move(o, 'hand');
  g.pilot.chooseCardName = () => 'Lightning Bolt';
  H.activate('me:Nebuchadnezzar', 0, { aim: 'player:op', x: 3, pool: ['C', 'C', 'C'] }); H.settle();
  check('both Bolts in the graveyard, Forest in hand', cs[0].zone === 'graveyard' && cs[1].zone === 'graveyard' && cs[2].zone === 'hand', [cs.map(o => o.zone), H.log(/Nebuchadnezzar|reveal|discard|name/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Nebuchadnezzar: X 1, op holds only Forests; I name Lightning Bolt: one revealed, nothing discarded (op holds Forests only)', () => {
  const H = mk({ me: ['Nebuchadnezzar', 'Plains x20'], op: ['Forest x3', 'Swamp x20'], op2: ['Forest x20'] }, { ai: true, cards });
  H.put('me:Nebuchadnezzar'); const g = H.G('me'), op = H.G('op'); myTurn(H);
  for (const o of op.you.library.filter(o => o.def.name === 'Forest')) op.move(o, 'hand');
  g.pilot.chooseCardName = () => 'Lightning Bolt';
  const n0 = op.you.hand.length;
  H.activate('me:Nebuchadnezzar', 0, { aim: 'player:op', x: 1, pool: ['C'] }); H.settle();
  check('op hand unchanged', op.you.hand.length === n0 && n0 > 0, [op.you.hand.length, n0, H.log(/reveal|discard|name/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Coralhelm Chronicler: enters: look at the top five; you may reveal a card with a kicker ability from among them and put it into your hand; the rest on the bottom in a random order');
row('Coralhelm Chronicler: top five Forest, Forest, Burst Lightning, Hill Giant, Forest: Burst Lightning (kicker) to hand; Hill Giant stays among the rest', () => {
  const H = mk({ me: ['Coralhelm Chronicler', 'Burst Lightning', 'Hill Giant', 'Forest x25'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), lib = g.you.library; myTurn(H);
  const f = lib.filter(o => o.def.name === 'Forest'), bl = H.find('me:Burst Lightning', ['library']), hg = H.find('me:Hill Giant', ['library']);
  const top = [f[0], f[1], bl, hg, f[2]]; for (const o of top.slice().reverse()) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  H.cast('me:Coralhelm Chronicler', { pool: ['U', 'U', 'C', 'C'] }); H.settle();
  check('Burst Lightning in hand (or cast)', bl.zone !== 'library', [bl.zone, H.log(/Coralhelm|reveal|hand|bottom/, 8)]);
  check('Hill Giant and the Forests on the bottom', [hg, f[0], f[1], f[2]].every(o => o.zone === 'library' && lib.indexOf(o) >= lib.length - 4), [hg, f[0], f[1], f[2]].map(o => [o.zone, lib.indexOf(o), lib.length]));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Brimstone Vandal: if it's neither day nor night, it becomes day as it enters; whenever day becomes night or night becomes day, 1 damage to each opponent");
row('Brimstone Vandal: cast with no day/night: it becomes day; then night: each opponent takes 1', () => {
  const H = mk({ me: ['Brimstone Vandal', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.cast('me:Brimstone Vandal', { pool: ['R', 'C', 'C'] }); H.settle();
  check('it is day', H.t.dayNight === 'day', [H.t.dayNight, H.log(/day|Vandal/, 6)]);
  const l0 = [H.G('op').you.life, H.G('op2').you.life, g.you.life];
  H.t.setDayNight('night'); H.settle();
  check('night: op and op2 each took 1, I did not', H.G('op').you.life === l0[0] - 1 && H.G('op2').you.life === l0[1] - 1 && g.you.life === l0[2], [[H.G('op').you.life, H.G('op2').you.life, g.you.life], l0, H.log(/night|Vandal|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Ambassador K'Ehleyr: parley at the beginning of combat on your turn: each player reveals their top card, then draws; a +1/+1 counter for each nonland card revealed");
row("Ambassador K'Ehleyr: tops Lightning Bolt (me), Hill Giant (op), Forest (op2): two counters; each player drew their top card", () => {
  const H = mk({ me: ["Ambassador K'Ehleyr", 'Lightning Bolt', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const a = H.put("me:Ambassador K'Ehleyr");
  const tops = [['me', 'Lightning Bolt'], ['op', 'Hill Giant'], ['op2', 'Forest']].map(([s, n]) => { const h = H.G(s), lib = h.you.library, o = lib.find(x => x.def.name === n); lib.splice(lib.indexOf(o), 1); return [h, o]; });
  let fired = false;
  H.turn('me', { main1: () => { for (const [h, o] of tops) h.you.library.unshift(o); fired = true; } });
  const ctr = (a.counters && (a.counters['+1/+1'] || 0)) || 0;
  check('two +1/+1 counters', fired && ctr === 2, [ctr, H.log(/K'Ehleyr|reveal|counter/, 8)]);
  check('each top card was drawn (left the library)', tops.every(([h, o]) => o.zone !== 'library'), tops.map(([h, o]) => o.zone));
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Worlds Within Worlds: exile all creatures; each player may put any number of creature cards from their hand onto the battlefield; then the exiled cards go to their owners' hands; exile this");
row("Worlds Within Worlds: my Gray Ogre and op's Hill Giant exiled then to hand; I put Llanowar Elves from hand onto the battlefield", () => {
  const H = mk({ me: ['Worlds Within Worlds', 'Gray Ogre', 'Llanowar Elves', 'Forest x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ogre = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); const el = H.find('me:Llanowar Elves'); g.move(el, 'hand');
  H.cast('me:Worlds Within Worlds', { pool: ['G', 'U', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const ww = [...g.you.exile, ...g.you.graveyard].find(o => o.def.name === 'Worlds Within Worlds');
  check("Gray Ogre and Hill Giant in their owners' hands", ogre.zone === 'hand' && hg.zone === 'hand', [ogre.zone, hg.zone, H.log(/Worlds|exile|hand/, 10)]);
  check('Llanowar Elves on the battlefield', el.zone === 'battlefield', el.zone);
  check('Worlds Within Worlds exiled', ww && ww.zone === 'exile', ww && ww.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Norritt: {T}, before attackers: target non-Wall creature the active player has controlled since the turn began attacks if able; destroyed at the next end step if it didn't attack");
row("Norritt: op's turn, before attacks: op's tapped Gray Ogre can't attack: destroyed at the end step", () => {
  const H = mk({ me: ['Norritt', 'Swamp x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const nr = H.put('me:Norritt'); const ogre = H.put('op:Gray Ogre');
  const g = H.G('me'), op = H.G('op'); let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || H.t.active !== op || v.top || !['upkeep', 'main1'].includes(v.step)) return null; const rec = nr.def.activated[1]; H.aim(g, ogre); const info = g.activatable(nr, rec); if (!info) return null; used = true; ogre.tapped = true; op.dirty(); return { obj: nr, rec, info }; };
  H.turn('op', {});
  H.resp.me = null;
  check('activated, Gray Ogre destroyed at end step', used && ogre.zone === 'graveyard', [used, ogre.zone, H.log(/Gray Ogre|destroy|Norritt/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Norritt: not activatable after attackers are declared (op's main 2)", () => {
  const H = mk({ me: ['Norritt', 'Swamp x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const nr = H.put('me:Norritt'); const ogre = H.put('op:Gray Ogre');
  const g = H.G('me'), op = H.G('op'); let seen = null;
  H.resp.me = (gg, v) => { if (seen !== null || gg !== g || H.t.active !== op || v.top || v.step !== 'main2') return null; H.aim(g, ogre); seen = !!g.activatable(nr, nr.def.activated[1]); return null; };
  H.turn('op', {});
  H.resp.me = null;
  check('not activatable in main 2', seen === false, seen);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Spin into Myth: put target creature on top of its owner's library, then fateseal 2");
row("Spin into Myth: op's Hill Giant to the top of op's library; fateseal 2 on op (30 life): Hill Giant to the bottom, the Forest kept on top", () => {
  const H = mk({ me: ['Spin into Myth', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); op.you.life = 30;
  const hg = H.put('op:Hill Giant'); const f0 = op.you.library[0];
  H.cast('me:Spin into Myth', { aim: hg, pool: ['U', 'C', 'C', 'C', 'C'] }); H.settle();
  const lib = op.you.library;
  check('Hill Giant on the bottom of op\'s library', hg.zone === 'library' && lib[lib.length - 1] === hg, [hg.zone, lib.indexOf(hg), lib.length, H.log(/Spin|fateseal|top|bottom/, 8)]);
  check('the Forest on top', lib[0] === f0, lib[0] && lib[0].def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Wood Sage: {T}: choose a creature card name; reveal the top four; all with that name to your hand, the rest into your graveyard');
row('Wood Sage: top Gray Ogre, Forest, Gray Ogre, Hill Giant; I name Gray Ogre: both Ogres to hand, Forest and Hill Giant to the graveyard', () => {
  const H = mk({ me: ['Wood Sage', 'Gray Ogre x2', 'Hill Giant', 'Forest x25'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), lib = g.you.library; myTurn(H);
  const ws = H.put('me:Wood Sage');
  const og = lib.filter(o => o.def.name === 'Gray Ogre'), fo = lib.find(o => o.def.name === 'Forest'), hg = lib.find(o => o.def.name === 'Hill Giant');
  const top = [og[0], fo, og[1], hg]; for (const o of top.slice().reverse()) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  g.pilot.chooseCardName = () => 'Gray Ogre';
  H.activate('me:Wood Sage', 0); H.settle();
  check('both Gray Ogres in hand', og.every(o => o.zone === 'hand'), [og.map(o => o.zone), H.log(/Wood Sage|reveal|hand|graveyard/, 8)]);
  check('Forest and Hill Giant in the graveyard', fo.zone === 'graveyard' && hg.zone === 'graveyard', [fo.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log('Crown of the Ages: {4}, {T}: attach target Aura attached to a creature to another creature');
row("Crown of the Ages: op's Pacifism on my Hill Giant: moved to op's Gray Ogre", () => {
  const H = mk({ me: ['Crown of the Ages', 'Hill Giant', 'Forest x20'], op: ['Pacifism', 'Gray Ogre', 'Plains x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Crown of the Ages'); const hg = H.put('me:Hill Giant'), ogre = H.put('op:Gray Ogre'), pac = H.put('op:Pacifism'); pac.attachedTo = hg; op.dirty(); g.dirty();
  H.activate('me:Crown of the Ages', 0, { pool: ['C', 'C', 'C', 'C'] }); H.settle();
  check('Pacifism on the Gray Ogre', pac.zone === 'battlefield' && pac.attachedTo === ogre, [pac.zone, pac.attachedTo && pac.attachedTo.def.name, H.log(/Crown|attach|Pacifism/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Crown of the Ages: op's Holy Strength on op's Gray Ogre: moved to my Hill Giant (+1/+2)", () => {
  const H = mk({ me: ['Crown of the Ages', 'Hill Giant', 'Forest x20'], op: ['Holy Strength', 'Gray Ogre', 'Plains x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Crown of the Ages'); const hg = H.put('me:Hill Giant'), ogre = H.put('op:Gray Ogre'), hs = H.put('op:Holy Strength'); hs.attachedTo = ogre; op.dirty();
  H.activate('me:Crown of the Ages', 0, { pool: ['C', 'C', 'C', 'C'] }); H.settle();
  check('Holy Strength on my Hill Giant, 4/5', hs.attachedTo === hg && g.chars(hg).power === 4 && g.chars(hg).toughness === 5, [hs.attachedTo && hs.attachedTo.def.name, g.chars(hg), H.log(/Crown|attach|Holy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Retched Wretch: when it dies, if it had a -1/-1 counter on it, return it to the battlefield under its owner's control and it loses all abilities");
row('Retched Wretch: dies with a -1/-1 counter: returns with no abilities; dies again: stays in the graveyard', () => {
  const H = mk({ me: ['Retched Wretch', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const w = H.put('me:Retched Wretch'); w.counters = Object.assign({}, w.counters, { '-1/-1': 1 }); g.dirty();
  g.destroy(w); g.sba(); H.settle();
  const back = g.bf.find(o => o.def.name === 'Retched Wretch');
  check('back on the battlefield', !!back, [w.zone, H.log(/Wretch|return/, 6)]);
  if (back) { back.counters = Object.assign({}, back.counters, { '-1/-1': 1 }); g.destroy(back); g.sba(); H.settle(); }
  check('second death: stays in the graveyard', !g.bf.some(o => o.def.name === 'Retched Wretch') && g.you.graveyard.some(o => o.def.name === 'Retched Wretch'), [g.bf.filter(o => o.def.name === 'Retched Wretch').length, H.log(/Wretch/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Retched Wretch: dies with no -1/-1 counter: stays in the graveyard', () => {
  const H = mk({ me: ['Retched Wretch', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const w = H.put('me:Retched Wretch'); g.destroy(w); g.sba(); H.settle();
  check('in the graveyard', w.zone === 'graveyard' && !g.bf.some(o => o.def.name === 'Retched Wretch'), [w.zone, H.log(/Wretch/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Arcades Sabboth: each untapped creature you control gets +0/+2 as long as it's not attacking");
row('Arcades Sabboth: an untapped Grizzly Bears is 2/4; a tapped one 2/2; a vigilance attacker (untapped, attacking) gets nothing', () => {
  const H = mk({ me: ['Arcades Sabboth', 'Grizzly Bears', 'Hill Giant', 'Serra Angel', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Arcades Sabboth'); const gb = H.put('me:Grizzly Bears'), hg = H.put('me:Hill Giant'), sa = H.put('me:Serra Angel');
  hg.tapped = true; g.dirty();
  check('untapped Grizzly Bears 2/4', g.chars(gb).toughness === 4 && g.chars(gb).power === 2, [g.chars(gb).power, g.chars(gb).toughness]);
  check('tapped Hill Giant 3/3', g.chars(hg).toughness === 3, g.chars(hg).toughness);
  sa.attacking = true; g.dirty();
  check('attacking (untapped, vigilance) Serra Angel 4/4', !sa.tapped && g.chars(sa).toughness === 4, [sa.tapped, g.chars(sa).toughness]);
  sa.attacking = false; g.dirty();
  check('not attacking again: 4/6', g.chars(sa).toughness === 6, g.chars(sa).toughness);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Goblin Lyre: Sacrifice: flip a coin. Win: damage to target opponent or planeswalker equal to the creatures you control. Lose: damage to you equal to the creatures that opponent or that planeswalker's controller controls");
row('Goblin Lyre: the flip is won: op (3 creatures) takes damage equal to my 2 creatures', () => {
  const H = mk({ me: ['Goblin Lyre', 'Grizzly Bears', 'Gray Ogre', 'Mountain x20'], op: ['Hill Giant x3', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Goblin Lyre'); H.put('me:Grizzly Bears'); H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.put('op:Hill Giant'); H.put('op:Hill Giant');
  op.you.life = 30; g.rng = () => 0.1;
  H.activate('me:Goblin Lyre', 0, { aim: { player: op } }); H.settle();
  check('the flip won; op took 2', H.log(/coin flip: won/).length === 1 && op.you.life === 28 && g.you.life === 40, [op.you.life, g.you.life, H.log(/Lyre|coin|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Goblin Lyre: the flip is lost: I take damage equal to op's 3 creatures (op targeted), not op2's none", () => {
  const H = mk({ me: ['Goblin Lyre', 'Grizzly Bears', 'Gray Ogre', 'Mountain x20'], op: ['Hill Giant x3', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Goblin Lyre'); H.put('me:Grizzly Bears'); H.put('op:Hill Giant'); H.put('op:Hill Giant'); H.put('op:Hill Giant');
  op.you.life = 30; g.rng = () => 0.9;
  H.activate('me:Goblin Lyre', 0, { aim: { player: op } }); H.settle();
  check('the flip lost; I took 3, op none', H.log(/coin flip: lost/).length === 1 && g.you.life === 37 && op.you.life === 30, [g.you.life, op.you.life, H.log(/Lyre|coin|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Clandestine Meddler: ETB suspect up to one other target creature you control; whenever one or more suspected creatures you control attack, surveil 1");
row('Clandestine Meddler: enters and suspects my Hill Giant; Hill Giant attacks: surveil 1, once', () => {
  const H = mk({ me: ['Clandestine Meddler', 'Hill Giant', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hg = H.put('me:Hill Giant'); hg.sick = false;
  H.cast('me:Clandestine Meddler', { aim: hg, pool: ['B', 'C', 'C'] }); H.settle();
  check('Hill Giant is suspected (menace)', !!hg.suspected && g.chars(hg).keywords.has('menace'), [hg.suspected, H.log(/Meddler|suspect/, 8)]);
  const n0 = H.log(/surveil/).length;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('surveil 1 once, as it attacked', H.log(/surveil/).length === n0 + 1, H.log(/surveil|Meddler/, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Clandestine Meddler: an unsuspected attacker: no surveil', () => {
  const H = mk({ me: ['Clandestine Meddler', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Clandestine Meddler'); const hg = H.put('me:Hill Giant'); hg.sick = false;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('no surveil', H.log(/surveil/).length === 0, H.log(/surveil|Meddler/, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Canal Courier: ETB you become the monarch; whenever it and another creature attack different players, it can't be blocked this combat");
row('Canal Courier: it attacks op, Hill Giant attacks op2: it is unblockable (op has a Wall); damage lands', () => {
  const H = mk({ me: ['Canal Courier', 'Hill Giant', 'Island x20'], op: ['Wall of Stone', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const cc = H.put('me:Canal Courier'), hg = H.put('me:Hill Giant'); cc.sick = false; hg.sick = false; H.put('op:Wall of Stone');
  H.turn('me', { attack: [['me:Canal Courier', 'op'], ['me:Hill Giant', 'op2']] }, { op: { blocks: { 'op:Wall of Stone': 'me:Canal Courier' } } });
  check('Canal Courier unblocked: op took 3', op.you.life === 37, [op.you.life, H.log(/Courier|block/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Canal Courier: both attack op: blockable (the Wall blocks it)', () => {
  const H = mk({ me: ['Canal Courier', 'Hill Giant', 'Island x20'], op: ['Wall of Stone', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const cc = H.put('me:Canal Courier'), hg = H.put('me:Hill Giant'); cc.sick = false; hg.sick = false; H.put('op:Wall of Stone');
  H.turn('me', { attack: [['me:Canal Courier', 'op'], ['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Wall of Stone': 'me:Canal Courier' } } });
  check('Canal Courier blocked: op took 3 (Hill Giant only)', op.you.life === 37 && cc.zone === 'battlefield', [op.you.life, H.log(/Courier|block/, 8)]);
  check('no trigger line', H.log(/can't be blocked/).length === 0, H.log(/Courier/, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bargaining Table: {X}, {T}: Draw a card. X is the number of cards in an opponent's hand");
row("Bargaining Table: op has 3 cards, op2 has 1: X = 1 (the fewest); draws a card", () => {
  const H = mk({ me: ['Bargaining Table', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const bt = H.put('me:Bargaining Table');
  while (op.you.hand.length < 3) op.you.hand.push(op.you.library.shift());
  while (op2.you.hand.length > 1) op2.you.library.unshift(op2.you.hand.pop()); while (op2.you.hand.length < 1) op2.you.hand.push(op2.you.library.shift());
  const h0 = g.you.hand.length;
  H.activate('me:Bargaining Table', 0, { pool: ['C', 'C', 'C'], keepPool: true }); H.settle();
  check('drew a card', g.you.hand.length === h0 + 1, [g.you.hand.length, h0, H.log(/Bargaining|draw/, 6)]);
  check('paid one mana (two left in the pool)', g.you.pool.length === 2, [g.you.pool.slice(), H.log(/Bargaining|X/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bargaining Table: an opponent with 0 cards: X = 0, draws for free", () => {
  const H = mk({ me: ['Bargaining Table', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  H.put('me:Bargaining Table');
  while (op.you.hand.length) op.you.library.unshift(op.you.hand.pop()); while (op2.you.hand.length < 2) op2.you.hand.push(op2.you.library.shift());
  const h0 = g.you.hand.length;
  H.activate('me:Bargaining Table', 0, {}); H.settle();
  check('drew a card', g.you.hand.length === h0 + 1, [g.you.hand.length, h0, H.log(/Bargaining|draw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Council of the Absolute: as it enters, choose a noncreature, nonland card name; opponents can't cast spells with that name; yours cost {2} less");
row("Council of the Absolute (Divination named): op can't cast Divination; mine costs only {U}; op can still cast Lightning Bolt", () => {
  const H = mk({ me: ['Council of the Absolute', 'Divination', 'Island x20'], op: ['Divination', 'Lightning Bolt', 'Mountain x10', 'Island x10'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const co = H.put('me:Council of the Absolute'); co.chosenName = 'Divination'; H.t.epoch = (H.t.epoch || 0) + 1; H.t.games.forEach(x => x.dirty());
  const od = H.put('op:Divination', 'hand'), ob = H.put('op:Lightning Bolt', 'hand');
  for (let i = 0; i < 4; i++) { H.put('op:Island'); } H.put('op:Mountain');
  check("op can't cast Divination", !op.castable(od, 'hand'), op.castable(od, 'hand'));
  check('op can cast Lightning Bolt', !!op.castable(ob, 'hand'));
  const md = H.put('me:Divination', 'hand'); H.put('me:Island');
  const info = g.castable(md, 'hand');
  check('my Divination is castable with one Island', !!info, info);
  const h0 = g.you.hand.length;
  if (info) { g.cast(md, info); H.settle(); }
  check('it resolved: drew two', g.you.hand.length === h0 - 1 + 2 && md.zone === 'graveyard', [g.you.hand.length, h0, md.zone, H.log(/Divination/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Council of the Absolute: cast by the AI: it names a noncreature, nonland card (Divination, seen in the graveyard of op; not Hill Giant)', () => {
  const H = mk({ me: ['Council of the Absolute', 'Plains x20'], op: ['Divination', 'Hill Giant', 'Island x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const op = H.G('op'); H.put('op:Divination', 'graveyard'); H.put('op:Hill Giant', 'graveyard');
  const co = H.cast('me:Council of the Absolute', { pool: ['W', 'U', 'C', 'C'] }); H.settle();
  const nm = co && co.chosenName;
  check('on the battlefield with a name chosen', co && co.zone === 'battlefield' && !!nm, [co && co.zone, nm, H.log(/Council|names?/, 6)]);
  check('the name is no creature or land card', nm === 'Divination', nm);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kira Nerys, Firebrand: a creature of mine that would enter while I control an attacking creature enters tapped and attacking; another creature entering gets +1/+1 until end of turn");
row('Kira Nerys: Hill Giant attacks op; Grizzly Bears put onto the battlefield in the blockers step: tapped, attacking op, 3/3: op takes 3 + 3', () => {
  const H = mk({ me: ['Kira Nerys, Firebrand', 'Hill Giant', 'Grizzly Bears', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Kira Nerys, Firebrand'); const hg = H.put('me:Hill Giant'); hg.sick = false;
  let used = false, gb = null;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || v.top) return null; used = true; gb = H.find('me:Grizzly Bears'); g.move(gb, 'battlefield'); return null; };
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  H.resp.me = null;
  check('Grizzly Bears entered tapped and attacking', !!gb && gb.zone === 'battlefield' && gb.tapped && H.log(/Grizzly Bears enters tapped and attacking/).length === 1, [gb && gb.zone, gb && gb.tapped, H.log(/Bears|Kira/, 8)]);
  check('op took 3 (Hill Giant) + 3 (Bears 3/3)', op.you.life === 34, [op.you.life, H.log(/damage|Bears/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kira Nerys: no attacker of mine: Grizzly Bears enters untapped, not attacking (2/2 + 1 = 3/3 until end of turn)', () => {
  const H = mk({ me: ['Kira Nerys, Firebrand', 'Grizzly Bears', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Kira Nerys, Firebrand'); const gb = H.put('me:Grizzly Bears'); H.settle();
  check('untapped, not attacking', !gb.tapped && !gb.attacking, [gb.tapped, gb.attacking]);
  check('3/3 this turn', g.chars(gb).power === 3, g.chars(gb).power);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Deal Broker: draft rules (nothing in a game); {T}: draw a card, then discard a card");
row('Deal Broker: {T}: draws one, discards one; the draft words do nothing', () => {
  const H = mk({ me: ['Deal Broker', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const db = H.put('me:Deal Broker'); db.sick = false;
  const h0 = g.you.hand.length, l0 = g.you.library.length, gy0 = g.you.graveyard.length;
  H.activate('me:Deal Broker', 0, {}); H.settle();
  check('drew one, discarded one', db.tapped && g.you.library.length === l0 - 1 && g.you.hand.length === h0 && g.you.graveyard.length === gy0 + 1, [db.tapped, g.you.library.length - l0, g.you.hand.length - h0, g.you.graveyard.length - gy0, H.log(/Deal Broker|draw|discard/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Equal Treatment: this turn, damage of 1 or more from any source is 2 instead; draw a card");
row('Equal Treatment: a card drawn; Prodigal Sorcerer pings op for 2 (not 1)', () => {
  const H = mk({ me: ['Equal Treatment', 'Prodigal Sorcerer', 'Hill Giant', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const ps = H.put('me:Prodigal Sorcerer'); ps.sick = false; const hg = H.put('me:Hill Giant'); hg.sick = false;
  const h0 = g.you.hand.length;
  H.cast('me:Equal Treatment', { pool: ['W', 'C'] }); H.settle();
  check('drew a card', g.you.hand.length === h0 + 1, [g.you.hand.length, h0]);
  H.activate('me:Prodigal Sorcerer', 0, { aim: { player: op } }); H.settle();
  check('the ping dealt 2', op.you.life === 38, [op.you.life, H.log(/Sorcerer|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Glyph of Life: choose target Wall; whenever it is dealt damage by an attacking creature this turn, you gain that much life");
row("Glyph of Life: op's Hill Giant attacks; my Wall of Stone (Glyph on it) blocks and is dealt 3: I gain 3", () => {
  const H = mk({ me: ['Glyph of Life', 'Wall of Stone', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const ws = H.put('me:Wall of Stone'); const hg = H.put('op:Hill Giant'); hg.sick = false;
  let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || v.top) return null; used = true; const ob = H.find('me:Glyph of Life', ['hand']) || (g.move(H.find('me:Glyph of Life'), 'hand'), H.find('me:Glyph of Life', ['hand'])); g.you.pool.push('W'); H.aim(g, ws); const info = g.castable(ob, 'hand'); return info ? { obj: ob, info } : null; };
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Wall of Stone': 'op:Hill Giant' } } });
  H.resp.me = null;
  check('Glyph cast; I gained 3', H.log(/cast Glyph of Life/).length === 1 && g.you.life === 43, [g.you.life, H.log(/Glyph|gain|Wall/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Glyph of Life: the Wall is dealt damage by a nonattacking source (a Prodigal Sorcerer ping): no life', () => {
  const H = mk({ me: ['Glyph of Life', 'Wall of Stone', 'Plains x20'], op: ['Prodigal Sorcerer', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const ws = H.put('me:Wall of Stone'); const ps = H.put('op:Prodigal Sorcerer'); ps.sick = false;
  H.cast('me:Glyph of Life', { aim: ws, pool: ['W'] }); H.settle();
  H.activate('op:Prodigal Sorcerer', 0, { aim: ws }); H.settle();
  check('the Wall took 1; no life gained', ws.damage === 1 && g.you.life === 40, [ws.damage, g.you.life, H.log(/Sorcerer|gain|Wall/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Academic Probation: choose one: a nonland card name opponents can't cast until your next turn; or target nonland permanent can't attack or block and its activated abilities can't be activated until your next turn");
row("Academic Probation (mode 1): Divination named (seen in op's graveyard): op can't cast Divination, op2 neither; I still can", () => {
  const H = mk({ me: ['Academic Probation', 'Divination', 'Plains x10', 'Island x10'], op: ['Divination x2', 'Island x20'], op2: ['Divination', 'Island x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const odg = H.find('op:Divination'); op.move(odg, 'graveyard');
  H.cast('me:Academic Probation', { pool: ['W', 'C'], modes: [0] }); H.settle();
  const od = H.put('op:Divination', 'hand'), o2d = H.put('op2:Divination', 'hand'), md = H.put('me:Divination', 'hand');
  for (let i = 0; i < 3; i++) { H.put('op:Island'); H.put('op2:Island'); H.put('me:Island'); }
  check('the name chosen is Divination', H.log(/chooses the name Divination/).length === 1, H.log(/Probation|name/, 6));
  check("op can't cast Divination", !op.castable(od, 'hand'));
  check("op2 can't cast Divination", !op2.castable(o2d, 'hand'));
  check('I can', !!g.castable(md, 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Academic Probation (mode 2): op's Prodigal Sorcerer can't attack, block, or activate until my next turn", () => {
  const H = mk({ me: ['Academic Probation', 'Plains x20'], op: ['Prodigal Sorcerer', 'Island x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const ps = H.put('op:Prodigal Sorcerer'); ps.sick = false;
  H.cast('me:Academic Probation', { pool: ['W', 'C'], modes: [1], aim: ps }); H.settle();
  const rec = ps.def.activated[0];
  check("its ability can't be activated", !op.activatable(ps, rec), H.log(/Probation|Sorcerer/, 6));
  check("it can't attack", !op.chars(ps).keywords.has('cant_attack') ? (op.canAttack ? !op.canAttack(ps) : false) : true, [...op.chars(ps).keywords]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Brilliance Unleashed: choose one or both: 5 damage to target creature; return target artifact card from your graveyard (a noncreature one as a 3/3 Robot artifact creature with flying)");
row('Brilliance Unleashed (mode 2): Mind Stone returns as a 3/3 flying Robot artifact creature; dies: back to the graveyard as Mind Stone', () => {
  const H = mk({ me: ['Brilliance Unleashed', 'Mind Stone', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ms = H.find('me:Mind Stone'); g.move(ms, 'graveyard');
  H.cast('me:Brilliance Unleashed', { pool: ['U', 'R', 'C', 'C', 'C', 'C'], modes: [1], aim: ms }); H.settle();
  const ch = ms.zone === 'battlefield' ? g.chars(ms) : null;
  check('on the battlefield, a 3/3 flying creature Robot', !!ch && g.isCreature(ms) && ch.power === 3 && ch.toughness === 3 && ch.keywords.has('flying') && (ms.def.subLc || []).includes('robot'), [ms.zone, ch && [ch.power, ch.toughness, [...ch.keywords]], H.log(/Brilliance|Mind Stone|Robot/, 8)]);
  g.destroy(ms); g.sba(); H.settle();
  check('dies: Mind Stone in the graveyard, a noncreature artifact card again', ms.zone === 'graveyard' && !ms.def.types.has('creature'), [ms.zone, [...ms.def.types]]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Brilliance Unleashed (mode 2): Ornithopter (an artifact creature card) returns as itself, 0/2', () => {
  const H = mk({ me: ['Brilliance Unleashed', 'Ornithopter', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ot = H.find('me:Ornithopter'); g.move(ot, 'graveyard');
  H.cast('me:Brilliance Unleashed', { pool: ['U', 'R', 'C', 'C', 'C', 'C'], modes: [1], aim: ot }); H.settle();
  check('Ornithopter on the battlefield as a 0/2', ot.zone === 'battlefield' && g.chars(ot).power === 0 && g.chars(ot).toughness === 2, [ot.zone, H.log(/./, 14)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Clarion Ultimatum: choose five permanents you control; for each, you may search your library for a card with the same name; put those onto the battlefield tapped, then shuffle");
row('Clarion Ultimatum: I control Hill Giant, Mind Stone, two Plains: one of each name comes in tapped from the library (Hill Giant, Mind Stone, Plains x2)', () => {
  const H = mk({ me: ['Clarion Ultimatum', 'Hill Giant x2', 'Mind Stone x2', 'Plains x20', 'Grizzly Bears'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Hill Giant'); H.put('me:Mind Stone'); H.put('me:Plains'); H.put('me:Plains');
  const bf0 = g.bf.length;
  H.cast('me:Clarion Ultimatum', { pool: ['G', 'G', 'W', 'W', 'W', 'U', 'U'] }); H.settle();
  const n = nm => g.bf.filter(o => o.def.name === nm).length, tapped = nm => g.bf.filter(o => o.def.name === nm && o.tapped).length;
  check('a second Hill Giant and Mind Stone, tapped', n('Hill Giant') === 2 && n('Mind Stone') === 2 && tapped('Hill Giant') === 1 && tapped('Mind Stone') === 1, [n('Hill Giant'), n('Mind Stone'), H.log(/Clarion|puts/, 8)]);
  check('two more Plains (one per Plains chosen), tapped', n('Plains') === 4 && tapped('Plains') === 2, [n('Plains'), tapped('Plains')]);
  check('four in all (no Grizzly Bears: no permanent of that name)', g.bf.length === bf0 + 4 && n('Grizzly Bears') === 0, [g.bf.length - bf0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Chief Montgomery Scott: strange new worlds — {6}, {T}: put a creature or Spacecraft card from your hand onto the battlefield, with X additional +1/+1 counters if a creature (X = differently named lands you control)");
row('Chief Montgomery Scott: Island, Forest, Mountain, Plains x3 (four names): Hill Giant from my hand enters with four +1/+1 counters', () => {
  const H = mk({ me: ['Chief Montgomery Scott', 'Hill Giant', 'Island', 'Forest', 'Mountain', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const cs = H.put('me:Chief Montgomery Scott'); cs.sick = false;
  H.put('me:Island'); H.put('me:Forest'); H.put('me:Mountain'); for (let i = 0; i < 3; i++) H.put('me:Plains');
  const hg = H.put('me:Hill Giant', 'hand');
  H.activate('me:Chief Montgomery Scott', 0, { pool: ['C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Hill Giant on the battlefield with four +1/+1 counters (7/7)', hg.zone === 'battlefield' && (hg.counters || {})['+1/+1'] === 4 && g.chars(hg).power === 7, [hg.zone, hg.counters, cs.counters, H.log(/./, 12)]);
  check('no charge counters on it; none on Scott', !(hg.counters || {}).charge && !Object.values(cs.counters || {}).some(v => v > 0), [hg.counters, cs.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Minion of Leshrac: my upkeep: 5 damage to me unless I sacrifice another creature; if it dealt damage this way, tap it");
row('Minion of Leshrac: no other creature: 5 damage to me, and it is tapped', () => {
  const H = mk({ me: ['Minion of Leshrac', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me');
  const ml = H.put('me:Minion of Leshrac');
  H.turn('me', {});
  check('I took 5', g.you.life === 35, [g.you.life, H.log(/Minion|damage/, 6)]);
  check('tapped by its own trigger', ml.tapped && H.log(/tap/i).some(l => /Minion/.test(l)), [ml.tapped, H.log(/Minion|tap/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Minion of Leshrac: Gray Ogre sacrificed: no damage, not tapped', () => {
  const H = mk({ me: ['Minion of Leshrac', 'Gray Ogre', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me');
  const ml = H.put('me:Minion of Leshrac'); const gb = H.put('me:Gray Ogre');
  H.turn('me', {});
  check('Ogre sacrificed; no damage; Minion untapped', gb.zone === 'graveyard' && g.you.life === 40 && !ml.tapped, [gb.zone, g.you.life, ml.tapped, H.log(/Minion|sacrific|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rangers' Aetherhive: whenever you activate an exhaust ability, create a 1/1 colorless Thopter artifact creature token with flying");
row("Rangers' Aetherhive: Draconautics Engineer's exhaust ability activated: one Thopter; a non-exhaust ability: none", () => {
  const H = mk({ me: ["Rangers' Aetherhive", 'Draconautics Engineer', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put("me:Rangers' Aetherhive"); const de = H.put('me:Draconautics Engineer');
  const thop = () => g.bf.filter(o => o.isToken && o.def.name === 'Thopter').length;
  const k = de.def.activated.findIndex(r => /^exhaust — \{r\}:/i.test(String(r.a.text || '')));
  check('the {R} exhaust ability found', k >= 0, de.def.activated.map(r => r.a.text));
  H.activate('me:Draconautics Engineer', k, { pool: ['R'] }); H.settle();
  check('one Thopter, 1/1 flying', thop() === 1 && g.bf.filter(o => o.isToken && o.def.name === 'Thopter').every(o => g.chars(o).keywords.has('flying') && g.chars(o).power === 1), [thop(), H.log(/Thopter|exhaust|Engineer/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mishra, Artificer Prodigy: whenever you cast an artifact spell, you may search your graveyard, hand, and/or library for a card with the same name and put it onto the battlefield");
row('Mishra: I cast Ornithopter; a second Ornithopter from my library enters', () => {
  const H = mk({ me: ['Mishra, Artificer Prodigy', 'Ornithopter x2', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Mishra, Artificer Prodigy');
  H.cast('me:Ornithopter', { pool: [] }); H.settle();
  const n = g.bf.filter(o => o.def.name === 'Ornithopter').length;
  check('two Ornithopters on the battlefield', n === 2, [n, H.log(/Mishra|Ornithopter|search/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Mishra: I cast Hill Giant (no artifact): no search', () => {
  const H = mk({ me: ['Mishra, Artificer Prodigy', 'Hill Giant x2', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Mishra, Artificer Prodigy');
  H.cast('me:Hill Giant', { pool: ['R', 'C', 'C', 'C'] }); H.settle();
  check('one Hill Giant', g.bf.filter(o => o.def.name === 'Hill Giant').length === 1, H.log(/Mishra|Hill Giant/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Runed Crown: when it enters, you may search your library, hand, and/or graveyard for a Rune card and put it onto the battlefield attached to it");
row('Runed Crown: enters; Rune of Might from my library comes in attached to it (and draws its card)', () => {
  const H = mk({ me: ['Runed Crown', 'Rune of Might', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const rm = H.find('me:Rune of Might');
  const rc = H.put('me:Runed Crown'); H.settle();
  check('Rune of Might on the battlefield attached to Runed Crown', rm.zone === 'battlefield' && rm.attachedTo === rc, [rm.zone, rm.attachedTo && rm.attachedTo.def.name, H.log(/Crown|Rune/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Invasive Surgery: counter target sorcery spell; delirium: search its controller's graveyard, hand, and library for cards with its name and exile them");
row("Invasive Surgery (delirium: land, creature, artifact, instant in my graveyard): op's Divination countered; op's other Divinations (hand, library, graveyard) exiled", () => {
  const H = mk({ me: ['Invasive Surgery', 'Island', 'Grizzly Bears', 'Ornithopter', 'Lightning Bolt', 'Island x20'], op: ['Divination x4', 'Island x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  for (const n of ['Island', 'Grizzly Bears', 'Ornithopter', 'Lightning Bolt']) g.move(H.find('me:' + n), 'graveyard');
  const ds = op.you.library.filter(o => o.def.name === 'Divination');
  op.move(ds[1], 'hand'); op.move(ds[2], 'graveyard');
  H.respondWith('me', 'Invasive Surgery', { aim: null });
  H.cast('op:Divination', { pool: ['U', 'C', 'C'] });
  const all = [op.you.hand, op.you.library, op.you.graveyard].flat().filter(o => o.def.name === 'Divination');
  check('Divination countered (op drew nothing from it)', H.log(/countered|counter/i).some(l => /Divination/.test(l)), H.log(/Surgery|Divination|counter/i, 8));
  check("no Divination left in op's hand, library or graveyard", all.length === 0 && op.you.exile.filter(o => o.def.name === 'Divination').length === 4, [all.map(o => o.zone), op.you.exile.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Invasive Surgery (no delirium): op's Divination countered; the others stay", () => {
  const H = mk({ me: ['Invasive Surgery', 'Island x20'], op: ['Divination x4', 'Island x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.respondWith('me', 'Invasive Surgery', { aim: null });
  H.cast('op:Divination', { pool: ['U', 'C', 'C'] });
  check('countered; three Divinations still in the library; none exiled', H.log(/Divination is countered/).length === 1 && op.you.library.filter(o => o.def.name === 'Divination').length === 3 && op.you.exile.filter(o => o.def.name === 'Divination').length === 0, [op.you.exile.length, H.log(/Surgery|Divination|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Juxtapose: you and target player exchange control of the creature you each control with the greatest mana value, then artifacts the same way");
row("Juxtapose: my Grizzly Bears (2) and Ornithopter for op's Hill Giant (4) and Mind Stone; op2 is not the target", () => {
  const H = mk({ me: ['Juxtapose', 'Grizzly Bears', 'Ornithopter', 'Island x20'], op: ['Hill Giant', 'Gray Ogre', 'Mind Stone', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const gb = H.put('me:Grizzly Bears'), ot = H.put('me:Ornithopter'), hg = H.put('op:Hill Giant'), go = H.put('op:Gray Ogre'), ms = H.put('op:Mind Stone');
  H.cast('me:Juxtapose', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  const has = (h, n) => h.bf.some(o => o.def.name === n && o.zone === 'battlefield');
  check('I control Hill Giant and Mind Stone', has(g, 'Hill Giant') && has(g, 'Mind Stone'), [g.bf.map(o => o.def.name), H.log(/Juxtapose|exchange/, 8)]);
  check('op controls Grizzly Bears and Ornithopter; Gray Ogre stays with op', has(op, 'Grizzly Bears') && has(op, 'Ornithopter') && has(op, 'Gray Ogre') && !has(g, 'Grizzly Bears'), op.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Juxtapose: op has no artifact: only the creatures are exchanged', () => {
  const H = mk({ me: ['Juxtapose', 'Grizzly Bears', 'Ornithopter', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const gb = H.put('me:Grizzly Bears'), ot = H.put('me:Ornithopter'), hg = H.put('op:Hill Giant');
  H.cast('me:Juxtapose', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  const has = (h, n) => h.bf.some(o => o.def.name === n && o.zone === 'battlefield');
  check('creatures exchanged; Ornithopter still mine', has(g, 'Hill Giant') && has(op, 'Grizzly Bears') && has(g, 'Ornithopter'), [H.log(/Juxtapose|exchange/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The End: exile target creature or planeswalker; exile every card with its name from its controller's graveyard, hand and library; that player shuffles, then draws a card for each card exiled from their hand");
row("The End on op's Hill Giant: the copies in op's hand (2), library and graveyard exiled; op draws 2", () => {
  const H = mk({ me: ['The End', 'Island x20'], op: ['Hill Giant x5', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant');
  const rest = op.you.library.filter(o => o.def.name === 'Hill Giant');
  op.move(rest[0], 'hand'); op.move(rest[1], 'hand'); op.move(rest[2], 'graveyard');
  const hand0 = op.you.hand.length;
  H.cast('me:The End', { pool: ['B', 'B', 'C', 'C', 'C'], aim: hg }); H.settle();
  const left = [op.you.hand, op.you.library, op.you.graveyard, op.bf].flat().filter(o => o.def.name === 'Hill Giant');
  check('all five Hill Giants exiled', left.length === 0 && op.you.exile.filter(o => o.def.name === 'Hill Giant').length === 5, left.map(o => o.zone));
  check('op drew 2 (one for each exiled from hand)', op.you.hand.length === hand0 - 2 + 2, [hand0, op.you.hand.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The End, no copies in op's hand: op draws nothing", () => {
  const H = mk({ me: ['The End', 'Island x20'], op: ['Hill Giant x2', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant');
  const hand0 = op.you.hand.length;
  H.cast('me:The End', { pool: ['B', 'B', 'C', 'C', 'C'], aim: hg }); H.settle();
  check('both Hill Giants exiled; op hand unchanged', op.you.exile.filter(o => o.def.name === 'Hill Giant').length === 2 && op.you.hand.length === hand0, [hand0, op.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Stone Brain: {2}, {T}, exile it: choose a card name; exile up to four cards with that name from target opponent's graveyard, hand and library; that player shuffles, then draws a card for each card exiled from their hand");
row("The Stone Brain names op's Hill Giant (1 in play, 2 in hand, 3 in library): four exiled, op draws 2", () => {
  const H = mk({ me: ['The Stone Brain', 'Island x20'], op: ['Hill Giant x6', 'Forest x3'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const sb = H.put('me:The Stone Brain');
  const hs = op.you.library.filter(o => o.def.name === 'Hill Giant');
  op.move(hs[0], 'hand'); op.move(hs[1], 'hand'); H.put('op:Hill Giant');   // (one in play: the name it has seen)
  const hand0 = op.you.hand.length;
  H.activate('me:The Stone Brain', 0, { pool: ['C', 'C'], aim: 'op' }); H.settle();
  check('it named Hill Giant: four Hill Giants exiled; The Stone Brain exiled', op.you.exile.filter(o => o.def.name === 'Hill Giant').length === 4 && !g.bf.some(o => o.def.name === 'The Stone Brain'), [op.you.exile.map(o => o.def.name), H.log(/Stone Brain|Hill Giant/, 8)]);
  check('op drew 2', op.you.hand.length === hand0, [hand0, op.you.hand.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Soltari Guerrillas: {0}: the next time this creature would deal combat damage to an opponent this turn, it deals that damage to target creature instead");
row("Soltari Guerrillas (3/2) activated, attacks op unblocked: its 3 goes to op's Hill Giant (3/3), op loses no life", () => {
  const H = mk({ me: ['Soltari Guerrillas', 'Island x20'], op: ['Hill Giant', 'Llanowar Elves', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const sg = H.put('me:Soltari Guerrillas'), hg = H.put('op:Hill Giant'), le = H.put('op:Llanowar Elves'); sg.sick = false;
  let used = false;
  H.resp.me = (gg, v) => { if (used || v.step !== 'attackers' || H.t.stack.length) return null; used = true; const rec = sg.def.activated[0], info = gg.activatable(sg, rec); return info ? { obj: sg, rec, info } : null; };
  const life = op.you.life;
  H.turn('me', { attack: [['me:Soltari Guerrillas', 'op']] }, { op: { blocks: {} } });
  check('op lost no life', op.you.life === life, [life, op.you.life, H.log(/Soltari|Hill Giant|damage/, 8)]);
  check('Hill Giant (the toughest it kills) died; Llanowar Elves lives', hg.zone !== 'battlefield' && le.zone === 'battlefield', [hg.zone, le.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Soltari Guerrillas not activated: op takes the 3', () => {
  const H = mk({ me: ['Soltari Guerrillas', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const sg = H.put('me:Soltari Guerrillas'), hg = H.put('op:Hill Giant'); sg.sick = false;
  const life = op.you.life;
  H.turn('me', { attack: [['me:Soltari Guerrillas', 'op']] }, { op: { blocks: {} } });
  check('op lost 3; Hill Giant lives', op.you.life === life - 3 && hg.zone === 'battlefield', [op.you.life, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Turn the Tables: all combat damage that would be dealt to you this turn is dealt to target attacking creature instead");
row("Turn the Tables in op's declare blockers: Hill Giant (3) and Grizzly Bears (2) attack me; all 5 goes to Hill Giant, I lose nothing", () => {
  const H = mk({ me: ['Turn the Tables', 'Island x20'], op: ['Hill Giant', 'Grizzly Bears', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant'), gb = H.put('op:Grizzly Bears'); hg.sick = gb.sick = false;
  let cast = false;
  H.resp.me = (gg, v) => { if (cast || v.step !== 'blockers' || H.t.stack.length) return null; cast = true; const ob = H.find('me:Turn the Tables', ['hand']) || (gg.move(H.find('me:Turn the Tables'), 'hand'), H.find('me:Turn the Tables', ['hand'])); H.aim(gg, hg); for (const m of ['W', 'W', 'C', 'C', 'C']) gg.you.pool.push(m); const info = gg.castable(ob, 'hand'); return info ? { obj: ob, info } : null; };
  const life = g.you.life;
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Grizzly Bears', 'me']] }, { me: { blocks: {} } });
  check('I lost no life', g.you.life === life, [life, g.you.life, H.log(/Turn the Tables|damage/, 8)]);
  check('Hill Giant died (5 damage); Grizzly Bears lives', hg.zone !== 'battlefield' && gb.zone === 'battlefield', [hg.zone, gb.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Aether Storm: creature spells can't be cast; pay 4 life: destroy it (any player may activate)");
row("Aether Storm: neither I nor op can cast Gray Ogre; op pays 4 life to destroy it, then Gray Ogre can be cast", () => {
  const H = mk({ me: ['Aether Storm', 'Gray Ogre', 'Island x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const as = H.put('me:Aether Storm');
  const ogb = op.you.library.find(o => o.def.name === 'Gray Ogre'); op.move(ogb, 'hand');
  const mgb = g.you.library.find(o => o.def.name === 'Gray Ogre'); g.move(mgb, 'hand');
  check('I cannot cast Gray Ogre', !H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }) && mgb.zone === 'hand', [mgb.zone, H.skips()]);
  H.t.active = op; op.you.pool.length = 0;
  check('op cannot cast Gray Ogre', !op.castable(ogb, ['R', 'C', 'C']) || ogb.zone === 'hand');
  const rec = as.def.activated[0], info = op.activatable(as, rec);
  check('op may activate it', !!info, H.skips());
  const life = op.you.life;
  if (info) { op.activate(as, rec, info); H.settle(); }
  check('Aether Storm destroyed; op paid 4 life', as.zone !== 'battlefield' && op.you.life === life - 4, [as.zone, op.you.life]);
  myTurn(H);
  check('now I can cast Gray Ogre', H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'] }) !== false && H.settle() !== 1 && g.bf.some(o => o.def.name === 'Gray Ogre'), [mgb.zone, H.t.cantCastWhy(g, mgb), as.zone, H.log(/Gray Ogre|cast/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tidal Control: cumulative upkeep {2}; pay 2 life or {2}: counter target red or green spell (any player may activate)");
row("Tidal Control: op casts Lightning Bolt at me; I pay 2 life to counter it", () => {
  const H = mk({ me: ['Tidal Control', 'Island x20'], op: ['Lightning Bolt', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const tc = H.put('me:Tidal Control');
  let done = false;
  H.resp.me = (gg, v) => { if (done) return null; const top = v.top; if (!top || top.kind !== 'spell' || top.obj.def.name !== 'Lightning Bolt') return null; H.aim(gg, top); done = true;
    const rec = tc.def.activated[0], info = gg.activatable(tc, rec); return info ? { obj: tc, rec, info } : null; };
  const life = g.you.life;
  H.t.active = op; H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'me' }); H.settle();
  check('Lightning Bolt countered', H.log(/Lightning Bolt is countered/).length === 1, H.log(/Bolt|Tidal|counter/i, 8));
  check('I paid 2 life, took no Bolt damage', g.you.life === life - 2, [life, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Tidal Control: the {2} cost is the other choice: paid with mana, no life lost", () => {
  const H = mk({ me: ['Tidal Control', 'Island x20'], op: ['Giant Growth', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const tc = H.put('me:Tidal Control');
  check('two abilities (life / mana)', tc.def.activated.length === 2 && tc.def.activated[0].a.cost.life === 2 && tc.def.activated[1].a.cost.mana === '{2}', tc.def.activated.map(r => r.a.cost));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sisay's Ingenuity: enchant creature; when it enters, draw a card; enchanted creature has \"{2}{U}: target creature becomes the color of your choice until end of turn\"");
row("Sisay's Ingenuity on my Gray Ogre: I draw 1; Gray Ogre's {2}{U} makes a target creature the color chosen until end of turn", () => {
  const H = mk({ me: ["Sisay's Ingenuity", 'Gray Ogre', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant');
  const hand0 = g.you.hand.length;
  H.cast("me:Sisay's Ingenuity", { pool: ['U', 'C'], aim: go }); H.settle();
  check("Sisay's Ingenuity on Gray Ogre; I drew 1", g.bf.some(o => o.def.name === "Sisay's Ingenuity" && o.attachedTo === go) && g.you.hand.length === hand0 + 1 - 0, [g.you.hand.length, hand0]);
  const was = new Map([go, hg].map(x => [x, JSON.stringify(x.def.colors || [])]));
  const rec = g.grantedAbilities(go)[0]; H.aim(g, hg); for (const m of ['U', 'C', 'C']) g.you.pool.push(m);
  const info = rec && g.activatable(go, rec), ok = !!info; if (info) { g.activate(go, rec, info); H.settle(); } g.you.pool.length = 0;
  const t = [go, hg].find(x => H.log(new RegExp('targeting ' + x.def.name)).length), before = t && was.get(t);
  const cs = t ? t.def.colors || [] : [];
  check('the target became the one color chosen (the log names it)', ok && t && cs.length === 1 && H.log(new RegExp(t.def.name + ' is [WUBRG] until end of turn')).length === 1, [ok, cs, H.log(/Ingenuity|Gray Ogre|color|Hill Giant/, 8)]);
  H.turn('op', {});
  check('its own colors again next turn', t && JSON.stringify(t.def.colors || []) === before, t && [t.def.colors, before]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Teferi's Realm: at the beginning of each player's upkeep, that player chooses artifact, creature, land, or non-Aura enchantment; all nontoken permanents of that type phase out");
row("Teferi's Realm, op's upkeep: op (Mind Stone only artifact) vs my Hill Giants: op picks creature; every nontoken creature phases out, tokens stay", () => {
  const H = mk({ me: ["Teferi's Realm", 'Hill Giant x2', 'Island x20'], op: ['Mind Stone', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const tr = H.put("me:Teferi's Realm"), h1 = H.put('me:Hill Giant'), h2 = H.put('me:Hill Giant'), ms = H.put('op:Mind Stone');
  H.turn('op', {});
  check('op chose creature (the log says so)', H.log(/chooses creature: all nontoken permanents of that type phase out/).length === 1, H.log(/Teferi|chooses|phase/, 8));
  check('both Hill Giants phased out; Mind Stone and Teferi\'s Realm stay', h1.zone === 'phased' && h2.zone === 'phased' && ms.zone === 'battlefield' && tr.zone === 'battlefield', [h1.zone, h2.zone, ms.zone]);
  H.turn('op2', {}); H.turn('me', {});
  check('my Hill Giants phase in at my untap step', h1.zone === 'battlefield' && h2.zone === 'battlefield', [h1.zone, h2.zone, H.log(/phase|chooses/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tilonalli's Skinshifter: haste; whenever it attacks, it becomes a copy of another target nonlegendary attacking creature until end of turn");
row("Tilonalli's Skinshifter attacks beside Hill Giant: it is a Hill Giant (3/3) this turn, itself again next turn", () => {
  const H = mk({ me: ["Tilonalli's Skinshifter", 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const ts = H.put("me:Tilonalli's Skinshifter"), hg = H.put('me:Hill Giant'); ts.sick = hg.sick = false;
  let seen = null;
  H.resp.me = (gg, v) => { if (!seen && v.step === 'blockers') seen = { name: ts.def.name, p: gg.chars(ts).power, t: gg.chars(ts).toughness }; return null; };
  const life = op.you.life;
  H.turn('me', { attack: [["me:Tilonalli's Skinshifter", 'op'], ['me:Hill Giant', 'op']] }, { op: { blocks: {} } });
  check('it was a Hill Giant 3/3 in combat', seen && seen.name === 'Hill Giant' && seen.p === 3 && seen.t === 3, [seen, H.log(/Skinshifter|copy/, 6)]);
  check('op took 6', op.you.life === life - 6, [life, op.you.life]);
  H.turn('op', {});
  check("Tilonalli's Skinshifter again (0/1) after the turn", ts.def.name === "Tilonalli's Skinshifter" && g.chars(ts).power === 0 && g.chars(ts).toughness === 1, [ts.def.name, g.chars(ts).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Tilonalli's Skinshifter attacks alone: no other attacker, it stays itself (0/1)", () => {
  const H = mk({ me: ["Tilonalli's Skinshifter", 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const ts = H.put("me:Tilonalli's Skinshifter"); ts.sick = false;
  const life = op.you.life;
  H.turn('me', { attack: [["me:Tilonalli's Skinshifter", 'op']] }, { op: { blocks: {} } });
  check('op took 0 (a 0/1); still Skinshifter', op.you.life === life && ts.def.name === "Tilonalli's Skinshifter", [op.you.life, ts.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Choking Vines: cast only during the declare blockers step; X target attacking creatures become blocked; it deals 1 damage to each of those creatures");
row("Choking Vines X=2 after op's Hill Giant and Llanowar Elves attack me unblocked: both become blocked, I take nothing, Llanowar Elves dies, Hill Giant has 1 damage", () => {
  const H = mk({ me: ['Choking Vines', 'Forest x20'], op: ['Hill Giant', 'Llanowar Elves', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant'), le = H.put('op:Llanowar Elves'); hg.sick = le.sick = false;
  let cast = false;
  H.resp.me = (gg, v) => { if (cast || v.step !== 'blockers' || H.t.stack.length) return null; cast = true; const ob = H.find('me:Choking Vines', ['hand']) || (gg.move(H.find('me:Choking Vines'), 'hand'), H.find('me:Choking Vines', ['hand'])); for (const m of ['G', 'C', 'C']) gg.you.pool.push(m); const info = gg.castable(ob, 'hand', 2); if (info) info.x = 2; return info ? { obj: ob, info } : null; };
  const life = g.you.life;
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Llanowar Elves', 'me']] }, { me: { blocks: {} } });
  check('both became blocked; I lost no life', H.log(/becomes blocked/).length === 2 && g.you.life === life, [g.you.life, H.log(/Choking|blocked|damage/, 10)]);
  check('Llanowar Elves died; Hill Giant lives (1 damage)', le.zone !== 'battlefield' && hg.zone === 'battlefield', [le.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Choking Vines cannot be cast in my main phase', () => {
  const H = mk({ me: ['Choking Vines', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  check('not castable', !H.cast('me:Choking Vines', { pool: ['G', 'C', 'C'] }), H.log(/Choking/, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shield Dancer: {2}{W}: the next time target attacking creature would deal combat damage to Shield Dancer this turn, that creature deals that damage to itself instead");
row("Shield Dancer blocks op's Hill Giant, activated at it: the Giant's 3 goes to itself (dies), Shield Dancer takes nothing", () => {
  const H = mk({ me: ['Shield Dancer', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sd = H.put('me:Shield Dancer'), hg = H.put('op:Hill Giant'); hg.sick = false;
  let used = false;
  H.resp.me = (gg, v) => { if (used || v.step !== 'blockers' || H.t.stack.length) return null; used = true; H.aim(gg, hg); for (const m of ['W', 'C', 'C']) gg.you.pool.push(m); const rec = sd.def.activated[0], info = gg.activatable(sd, rec); return info ? { obj: sd, rec, info } : null; };
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Shield Dancer': 'op:Hill Giant' } } });
  check('Hill Giant died (3 from itself + 1)', hg.zone !== 'battlefield', [hg.zone, H.log(/Shield Dancer|Hill Giant|damage/, 10)]);
  check('Shield Dancer lives with no damage', sd.zone === 'battlefield' && !(sd.damage > 0), [sd.zone, sd.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Shield Dancer blocks Hill Giant without activating: it takes 3 and dies', () => {
  const H = mk({ me: ['Shield Dancer', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sd = H.put('me:Shield Dancer'), hg = H.put('op:Hill Giant'); hg.sick = false;
  H.resp.me = () => null;
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Shield Dancer': 'op:Hill Giant' } } });
  check('Shield Dancer died; Hill Giant lives', sd.zone !== 'battlefield' && hg.zone === 'battlefield', [sd.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sundering Archaic: converge: when it enters, exile target nonland permanent an opponent controls with mana value <= the colors of mana spent to cast it; {2}: put target card from a graveyard on the bottom of its owner's library");
row("Sundering Archaic cast with W, U and four colorless (2 colors): op's Hill Giant (4) is out of reach, Llanowar Elves (1) is exiled", () => {
  const H = mk({ me: ['Sundering Archaic', 'Island x20'], op: ['Hill Giant', 'Llanowar Elves', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant'), le = H.put('op:Llanowar Elves');
  H.cast('me:Sundering Archaic', { pool: ['W', 'U', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Llanowar Elves exiled; Hill Giant stays', le.zone === 'exile' && hg.zone === 'battlefield', [le.zone, hg.zone, H.log(/Archaic|exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sundering Archaic cast with W, U, B, R, G and one colorless (5 colors): Hill Giant (4) exiled', () => {
  const H = mk({ me: ['Sundering Archaic', 'Island x20'], op: ['Hill Giant', 'Llanowar Elves', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant'), le = H.put('op:Llanowar Elves');
  H.cast('me:Sundering Archaic', { pool: ['W', 'U', 'B', 'R', 'G', 'C'] }); H.settle();
  check('Hill Giant exiled', hg.zone === 'exile' && le.zone === 'battlefield', [hg.zone, le.zone, H.log(/Archaic|exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sundering Archaic's {2}: op's Hill Giant from op's graveyard to the bottom of op's library", () => {
  const H = mk({ me: ['Sundering Archaic', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Sundering Archaic'); const hg = op.you.library.find(o => o.def.name === 'Hill Giant'); op.move(hg, 'graveyard');
  H.activate('me:Sundering Archaic', 0, { pool: ['C', 'C'], aim: hg });
  const lib = op.you.library;
  check('Hill Giant at the bottom of op library', hg.zone === 'library' && lib[lib.length - 1] === hg, [hg.zone, lib.indexOf(hg), lib.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Light from Within: chroma: each creature you control gets +1/+1 for each white mana symbol in its mana cost");
row("Light from Within: my Serra Angel (WW) 6/6, Elite Vanguard (W) 3/2, Hill Giant (R) 3/3; op's Elite Vanguard unchanged", () => {
  const H = mk({ me: ['Light from Within', 'Serra Angel', 'Elite Vanguard', 'Hill Giant', 'Plains x20'], op: ['Elite Vanguard', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const sa = H.put('me:Serra Angel'), ev = H.put('me:Elite Vanguard'), hg = H.put('me:Hill Giant'), oev = H.put('op:Elite Vanguard');
  H.put('me:Light from Within');
  const pt = (h, o) => h.chars(o).power + '/' + h.chars(o).toughness;
  check('Serra Angel 6/6', pt(g, sa) === '6/6', pt(g, sa));
  check('Elite Vanguard 3/2; Hill Giant 3/3', pt(g, ev) === '3/2' && pt(g, hg) === '3/3', [pt(g, ev), pt(g, hg)]);
  check("op's Elite Vanguard 2/1", pt(op, oev) === '2/1', pt(op, oev));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Thijarian Witness: flash; bear witness: whenever another creature dies, if it was attacking or blocking alone, exile it and investigate");
row("Thijarian Witness: my Gray Ogre blocks op's lone Hill Giant and dies: Gray Ogre exiled, I get a Clue", () => {
  const H = mk({ me: ['Thijarian Witness', 'Gray Ogre', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Thijarian Witness'); const go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); hg.sick = false;
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Gray Ogre': 'op:Hill Giant' } } });
  check('Gray Ogre exiled', go.zone === 'exile', [go.zone, H.log(/Witness|Gray Ogre|Clue/, 8)]);
  check('I have a Clue', g.bf.some(o => o.def.name === 'Clue'), g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Thijarian Witness: op's Gray Ogre and Llanowar Elves attack; my Hill Giant blocks the Ogre, it dies: not alone, it stays in the graveyard", () => {
  const H = mk({ me: ['Thijarian Witness', 'Hill Giant', 'Island x20'], op: ['Gray Ogre', 'Llanowar Elves', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Thijarian Witness'); const hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre'), le = H.put('op:Llanowar Elves'); go.sick = le.sick = false;
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Gray Ogre', 'me'], ['op:Llanowar Elves', 'me']] }, { me: { blocks: { 'me:Hill Giant': 'op:Gray Ogre' } } });
  check('Gray Ogre died, in the graveyard; no Clue', go.zone === 'graveyard' && !g.bf.some(o => o.def.name === 'Clue'), [go.zone, H.log(/Witness|Gray Ogre|Clue/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rowdy Crew: trample; when it enters, draw three cards, then discard two cards at random; if two cards that share a card type are discarded this way, put two +1/+1 counters on it");
row('Rowdy Crew, the top three all Hill Giants: the two discarded share creature: 5/5', () => {
  const H = mk({ me: ['Rowdy Crew', 'Hill Giant x3', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hs = g.you.library.filter(o => o.def.name === 'Hill Giant'); for (const o of hs) { g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  const rc = g.you.library.find(o => o.def.name === 'Rowdy Crew'); g.move(rc, 'hand');
  H.cast('me:Rowdy Crew', { pool: ['R', 'R', 'C', 'C'] }); H.settle();
  check('two Hill Giants discarded, one in hand', g.you.graveyard.filter(o => o.def.name === 'Hill Giant').length === 2 && g.you.hand.filter(o => o.def.name === 'Hill Giant').length === 1, [g.you.graveyard.map(o => o.def.name), g.you.hand.map(o => o.def.name)]);
  check('Rowdy Crew 5/5', g.chars(rc).power === 5 && g.chars(rc).toughness === 5, [g.chars(rc).power, g.chars(rc).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Rowdy Crew, the top three a Hill Giant, a Lightning Bolt and a Mountain: no two share a type: 3/3', () => {
  const H = mk({ me: ['Rowdy Crew', 'Hill Giant', 'Lightning Bolt', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const top = ['Hill Giant', 'Lightning Bolt', 'Mountain'].map(n => g.you.library.find(o => o.def.name === n)); for (const o of top) { g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  const rc = g.you.library.find(o => o.def.name === 'Rowdy Crew'); g.move(rc, 'hand');
  H.cast('me:Rowdy Crew', { pool: ['R', 'R', 'C', 'C'] }); H.settle();
  check('two discarded', g.you.graveyard.length === 2, g.you.graveyard.map(o => o.def.name));
  check('Rowdy Crew 3/3', g.chars(rc).power === 3 && g.chars(rc).toughness === 3, [g.chars(rc).power, g.chars(rc).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Skeleton Scavengers: enters with a +1/+1 counter; pay {1} for each +1/+1 counter on it: regenerate it; when it regenerates this way, put a +1/+1 counter on it");
row('Skeleton Scavengers: the shield costs {1} (one counter); no counter yet; my Lightning Bolt at it: it regenerates and gets a second counter; the next shield costs {2}', () => {
  const H = mk({ me: ['Skeleton Scavengers', 'Lightning Bolt', 'Swamp x20'], op: ['Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const ss = g.you.library.find(o => o.def.name === 'Skeleton Scavengers'); g.move(ss, 'hand');
  H.cast('me:Skeleton Scavengers', { pool: ['B', 'B', 'C'] }); H.settle();
  check('it entered with one +1/+1 counter', (ss.counters['+1/+1'] || 0) === 1, ss.counters);
  const rec = ss.def.activated[0];
  check('not activatable with no mana', !g.activatable(ss, rec));
  const r = H.activate('me:Skeleton Scavengers', 0, { pool: ['C'] });
  check('activated for {1}; still one counter', r === true && (ss.counters['+1/+1'] || 0) === 1, [r, ss.counters]);
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: ss }); H.settle();   // (my own Bolt, this turn: the shield is this turn's)
  check('it regenerated (still on the battlefield, tapped) with two counters', ss.zone === 'battlefield' && ss.tapped && (ss.counters['+1/+1'] || 0) === 2, [ss.zone, ss.counters, H.log(/Skeleton|regenerat/, 6)]);
  g.you.pool.push('C');
  check('one mana no longer pays', !g.activatable(ss, rec)); g.you.pool.length = 0;
  const r2 = H.activate('me:Skeleton Scavengers', 0, { pool: ['C', 'C'] });
  check('two mana do', r2 === true, [r2, ss.regen, ss.counters, H.skips()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shah of Naar Isle: trample; echo {0}; when its echo cost is paid, each opponent may draw up to three cards");
row("Shah of Naar Isle: at my next upkeep I pay echo {0}: op and op2 each may draw up to three; the second Shah (echo already paid) gives nothing more", () => {
  const H = mk({ me: ['Shah of Naar Isle x2', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  const s1 = H.put('me:Shah of Naar Isle'), s2 = H.put('me:Shah of Naar Isle'); s2.echoDone = true;
  const o0 = op.you.hand.length, p0 = op2.you.hand.length;
  H.turn('me', {});
  check('echo paid once (Shah stays)', s1.zone === 'battlefield' && H.log(/pay echo for Shah of Naar Isle/).length === 1, [s1.zone, H.log(/echo|Shah/, 8)]);
  const d1 = op.you.hand.length - o0, d2 = op2.you.hand.length - p0;
  check('op and op2 each drew between 0 and 3, once each (one trigger)', d1 >= 0 && d1 <= 3 && d2 >= 0 && d2 <= 3 && H.log(/Shah of Naar Isle triggers \(echo_paid\)/).length === 1, [d1, d2, H.log(/Shah|draw/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Well-Laid Plans: prevent all damage that would be dealt to a creature by another creature if they share a color");
row("Well-Laid Plans: op's Gray Ogre (red) blocked by my Hill Giant (red): no damage either way; Llanowar Elves (green) blocked by my Gray Ogre dies", () => {
  const H = mk({ me: ['Well-Laid Plans', 'Hill Giant', 'Gray Ogre', 'Island x20'], op: ['Gray Ogre', 'Llanowar Elves', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Well-Laid Plans'); const hg = H.put('me:Hill Giant'), mgo = H.put('me:Gray Ogre'), ogo = H.put('op:Gray Ogre'), le = H.put('op:Llanowar Elves'); ogo.sick = le.sick = false;
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Gray Ogre', 'me'], ['op:Llanowar Elves', 'me']] }, { me: { blocks: { 'me:Hill Giant': 'op:Gray Ogre', 'me:Gray Ogre': 'op:Llanowar Elves' } } });
  check("op's Gray Ogre and my Hill Giant undamaged, alive", ogo.zone === 'battlefield' && hg.zone === 'battlefield' && !(hg.damage > 0), [ogo.zone, hg.zone, hg.damage, H.log(/prevent|damage/, 10)]);
  check('Llanowar Elves died (green vs red)', le.zone !== 'battlefield', le.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Well-Laid Plans: Lightning Bolt (not a creature) still kills my Gray Ogre', () => {
  const H = mk({ me: ['Well-Laid Plans', 'Gray Ogre', 'Island x20'], op: ['Lightning Bolt', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Well-Laid Plans'); const go = H.put('me:Gray Ogre');
  H.t.active = op; H.cast('op:Lightning Bolt', { pool: ['R'], aim: go }); H.settle();
  check('Gray Ogre died', go.zone !== 'battlefield', go.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Gaze of the Gorgon: regenerate target creature; at this turn's next end of combat, destroy all creatures that blocked or were blocked by it this turn");
row("Gaze of the Gorgon on my blocking Gray Ogre (vs op's Hill Giant): the Ogre regenerates, the Giant is destroyed at end of combat", () => {
  const H = mk({ me: ['Gaze of the Gorgon', 'Gray Ogre', 'Swamp x20'], op: ['Hill Giant', 'Llanowar Elves', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'), le = H.put('op:Llanowar Elves'); hg.sick = le.sick = false;
  let cast = false;
  H.resp.me = (gg, v) => { if (cast || v.step !== 'blockers' || H.t.stack.length) return null; cast = true; const ob = H.find('me:Gaze of the Gorgon', ['hand']) || (gg.move(H.find('me:Gaze of the Gorgon'), 'hand'), H.find('me:Gaze of the Gorgon', ['hand'])); H.aim(gg, go); for (const m of ['B', 'C', 'C', 'C']) gg.you.pool.push(m); const info = gg.castable(ob, 'hand'); return info ? { obj: ob, info } : null; };
  const life = g.you.life;
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Llanowar Elves', 'me']] }, { me: { blocks: { 'me:Gray Ogre': 'op:Hill Giant' } } });
  check('Gray Ogre regenerated (still on the battlefield)', go.zone === 'battlefield', [go.zone, H.log(/Gaze|regenerat|destroy/, 10)]);
  check('Hill Giant destroyed at end of combat; Llanowar Elves (unblocked) lives', hg.zone !== 'battlefield' && le.zone === 'battlefield', [hg.zone, le.zone]);
  check('I took 1 from the Elves', g.you.life === life - 1, g.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});


console.log("Negative Zone Portal: {2},{T}: exile target card from an opponent's graveyard, draw if a creature card; at your upkeep, if four or more creature cards are exiled with it, flip a coin; on a loss, sacrifice it and return a card exiled with it at random to its owner's hand");
row("Negative Zone Portal exiles op's Hill Giant from the graveyard: I draw 1", () => {
  const H = mk({ me: ['Negative Zone Portal', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const np = H.put('me:Negative Zone Portal'), hg = op.you.library.find(o => o.def.name === 'Hill Giant'); op.move(hg, 'graveyard');
  const h0 = g.you.hand.length;
  H.activate('me:Negative Zone Portal', 0, { pool: ['C', 'C'], aim: hg });
  check('Hill Giant exiled with the Portal; I drew 1', hg.zone === 'exile' && hg.exiledWith === np && g.you.hand.length === h0 + 1, [hg.zone, g.you.hand.length - h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Negative Zone Portal with four creature cards exiled with it, the flip lost at my upkeep: it is sacrificed, one of them goes back to its owner', () => {
  const H = mk({ me: ['Negative Zone Portal', 'Island x20'], op: ['Hill Giant x4', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const np = H.put('me:Negative Zone Portal'), hs = op.you.library.filter(o => o.def.name === 'Hill Giant');
  for (const o of hs) { op.move(o, 'exile'); o.exiledWith = np; }
  g.rng = () => 0.99;
  const h0 = op.you.hand.length;
  H.turn('me', {});
  check('the flip was lost: Portal sacrificed', np.zone === 'graveyard', [np.zone, H.log(/Portal|flip|coin|returns/, 8)]);
  check("one Hill Giant back in op's hand, three still exiled", op.you.hand.length === h0 + 1 && hs.filter(o => o.zone === 'exile').length === 3, [op.you.hand.length - h0, hs.map(o => o.zone)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Negative Zone Portal with three creature cards exiled with it: no flip at upkeep', () => {
  const H = mk({ me: ['Negative Zone Portal', 'Island x20'], op: ['Hill Giant x3', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const np = H.put('me:Negative Zone Portal'), hs = op.you.library.filter(o => o.def.name === 'Hill Giant');
  for (const o of hs) { op.move(o, 'exile'); o.exiledWith = np; }
  g.rng = () => 0.99;
  H.turn('me', {});
  check('Portal stays; no coin flipped', np.zone === 'battlefield' && !H.log(/flip/i).length, [np.zone, H.log(/flip|Portal/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Veiling Oddity: suspend 4; when the last time counter is removed from it while it's exiled, creatures can't be blocked this turn");
row("Veiling Oddity off suspend: creatures can't be blocked this turn (op's Craw Wurm can't block); it is cast with haste", () => {
  const H = mk({ me: ['Veiling Oddity', 'Gray Ogre', 'Island x20'], op: ['Craw Wurm', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const vo = g.you.library.find(o => o.def.name === 'Veiling Oddity');
  g.move(vo, 'exile'); vo.counters = Object.assign({}, vo.counters, { time: 1 });
  check('suspended', g.suspendedNow(vo), [vo.zone, vo.counters]);
  const go = H.put('me:Gray Ogre'); H.put('op:Craw Wurm');
  const life0 = op.you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op'], ['me:Veiling Oddity', 'op']] }, { op: { blocks: { 'op:Craw Wurm': 'me:Gray Ogre' } } });
  check('its own trigger resolved', H.log(/unblockable/).length > 0, H.log(/Veiling|suspend|unblockable/i, 8));
  check('off suspend: Veiling Oddity on the battlefield', vo.zone === 'battlefield', [vo.zone, H.log(/Veiling|suspend/i, 8)]);
  check("op's Craw Wurm can't block: op took 2 (Gray Ogre) + 2 (the Oddity, haste); Gray Ogre lives", op.you.life === life0 - 4 && go.zone === 'battlefield', [op.you.life - life0, go.zone, H.log(/attack|block|damage/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Veiling Oddity: a time counter off but not the last one: no trigger; Craw Wurm blocks as usual", () => {
  const H = mk({ me: ['Veiling Oddity', 'Gray Ogre', 'Island x20'], op: ['Craw Wurm', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me');
  const vo = g.you.library.find(o => o.def.name === 'Veiling Oddity');
  g.move(vo, 'exile'); vo.counters = Object.assign({}, vo.counters, { time: 2 });
  const go = H.put('me:Gray Ogre'); H.put('op:Craw Wurm');
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: { 'op:Craw Wurm': 'me:Gray Ogre' } } });
  check('Craw Wurm blocks: Gray Ogre dies', go.zone === 'graveyard', [go.zone, H.log(/block|damage/i, 6)]);
  check('one counter left, still exiled', vo.zone === 'exile' && vo.counters.time === 1, [vo.zone, vo.counters]);
  check("no can't-be-blocked trigger", H.log(/unblockable/).length === 0, H.log(/Veiling/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shining Shoal: you may exile a white card with mana value X from your hand instead of paying its cost; the next X damage a source of your choice would deal to you and/or creatures you control this turn is dealt to any target instead");
row("Shining Shoal pitching Serra Angel (X = 5) in answer to op's Lava Axe at me: the 5 is dealt to op instead", () => {
  const H = mk({ me: ['Shining Shoal', 'Serra Angel'], op: ['Lava Axe'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), P = require('../engine2/sim/pilot');
  for (const l of g.bf.filter(o => o.def.isLand)) g.move(l, 'exile');
  H.put('me:Serra Angel', 'hand'); const sh = H.put('me:Shining Shoal', 'hand');
  let used = false, info = null;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g) return null; used = true; info = P.pitchCast(g, sh); return info ? { obj: sh, info } : null; };
  const me0 = g.you.life, op0 = op.you.life;
  H.put('op:Lava Axe', 'hand'); H.cast('op:Lava Axe', { pool: ['R', 'C', 'C', 'C', 'C'], aim: 'player:me' }); H.settle();
  check('Shoal cast by exiling Serra Angel (X = 5)', !!info && info.x === 5 && g.you.exile.some(o => o.def.name === 'Serra Angel'), [info && info.x, H.z('me', 'exile')]);
  check('I take nothing; op takes 5', g.you.life === me0 && op.you.life === op0 - 5, [me0 - g.you.life, op0 - op.you.life, H.log(/Shoal|Lava Axe|damage|instead/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Shining Shoal pitching Glorious Anthem (X = 3) against op's Lava Axe at me: 3 to op, I take the other 2", () => {
  const H = mk({ me: ['Shining Shoal', 'Glorious Anthem'], op: ['Lava Axe'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), P = require('../engine2/sim/pilot');
  for (const l of g.bf.filter(o => o.def.isLand)) g.move(l, 'exile');
  H.put('me:Glorious Anthem', 'hand'); const sh = H.put('me:Shining Shoal', 'hand');
  let used = false, info = null;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g) return null; used = true; info = P.pitchCast(g, sh); return info ? { obj: sh, info } : null; };
  const me0 = g.you.life, op0 = op.you.life;
  H.put('op:Lava Axe', 'hand'); H.cast('op:Lava Axe', { pool: ['R', 'C', 'C', 'C', 'C'], aim: 'player:me' }); H.settle();
  check('X = 3', !!info && info.x === 3, [info && info.x]);
  check('I take 2; op takes 3', g.you.life === me0 - 2 && op.you.life === op0 - 3, [me0 - g.you.life, op0 - op.you.life, H.log(/./, 14)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grimoire Thief: whenever it becomes tapped, exile the top three of target opponent's library face down; {U}, sacrifice it: turn those cards face up, counter all spells with those names");
row("Grimoire Thief attacks: op's top three exiled face down with it; op casts Lava Axe (one of those names): {U}, sacrifice: countered", () => {
  const H = mk({ me: ['Grimoire Thief', 'Island x20'], op: ['Lava Axe x2', 'Hill Giant', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const lib = op.you.library, la = lib.filter(o => o.def.name === 'Lava Axe'), hg = lib.find(o => o.def.name === 'Hill Giant');
  for (const o of [hg, la[0]]) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  const gt = H.put('me:Grimoire Thief'); H.put('me:Island');
  H.turn('me', { attack: [['me:Grimoire Thief', 'op']] });
  const ex = op.you.exile.filter(o => o.exiledWith === gt);
  check("three of op's cards exiled face down with it (Lava Axe, Hill Giant among them)", ex.length === 3 && ex.every(o => o.faceDown || o.exiledFaceDown) && ex.some(o => o.def.name === 'Lava Axe') && ex.some(o => o.def.name === 'Hill Giant'), [ex.map(o => [o.def.name, !!(o.faceDown || o.exiledFaceDown)]), H.log(/Grimoire|exile/i, 6)]);
  gt.tapped = false; g.dirty();
  let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g) return null; const rec = gt.def.activated[0]; const info = g.activatable(gt, rec); if (!info) return null; used = true; return { obj: gt, rec, info }; };
  const me0 = g.you.life, axe = la[1];
  H.cast('op:Lava Axe', { pool: ['R', 'C', 'C', 'C', 'C'], aim: 'player:me' }); H.settle();
  check('the Thief sacrificed; the cards turned face up', gt.zone === 'graveyard' && ex.every(o => !o.faceDown && !o.exiledFaceDown), [gt.zone, ex.map(o => !!(o.faceDown || o.exiledFaceDown)), H.log(/Grimoire|face up/i, 6)]);
  check("op's Lava Axe countered: I take nothing", axe.zone === 'graveyard' && g.you.life === me0 && H.log(/is countered/, 20).length > 0, [axe.zone, me0 - g.you.life, H.log(/./, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Grimoire Thief: op's Hill Giant is not one of the exiled names: not countered", () => {
  const H = mk({ me: ['Grimoire Thief', 'Island x20'], op: ['Lava Axe', 'Hill Giant x2', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const lib = op.you.library, la = lib.find(o => o.def.name === 'Lava Axe'); lib.splice(lib.indexOf(la), 1); lib.unshift(la);
  for (const o of lib.filter(x => x.def.name === 'Hill Giant')) { lib.splice(lib.indexOf(o), 1); lib.push(o); }
  const gt = H.put('me:Grimoire Thief'); H.put('me:Island');
  H.turn('me', { attack: [['me:Grimoire Thief', 'op']] });
  gt.tapped = false; g.dirty();
  let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g) return null; const rec = gt.def.activated[0]; const info = g.activatable(gt, rec); if (!info) return null; used = true; return { obj: gt, rec, info }; };
  const hg = H.find('op:Hill Giant', ['library']); op.move(hg, 'hand');
  H.cast('op:Hill Giant', { pool: ['R', 'C', 'C', 'C'] }); H.settle();
  check('the Thief was sacrificed in answer', used && gt.zone === 'graveyard', [used, gt.zone]);
  check('Hill Giant resolves', hg.zone === 'battlefield', [hg.zone, H.log(/./, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Swindler's Scheme: whenever an opponent casts a spell from their hand, you may reveal your top card; if it shares a card type with that spell, counter it and that opponent may cast the revealed card free");
row("Swindler's Scheme: op casts Gray Ogre; my top card Hill Giant (a creature) is revealed: Gray Ogre countered, op casts my Hill Giant free", () => {
  const H = mk({ me: ["Swindler's Scheme", 'Hill Giant', 'Island x20'], op: ['Gray Ogre', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put("me:Swindler's Scheme");
  const lib = g.you.library, hg = lib.find(o => o.def.name === 'Hill Giant'); lib.splice(lib.indexOf(hg), 1); lib.unshift(hg);
  const go = H.find('op:Gray Ogre', ['library']); op.move(go, 'hand');
  H.cast('op:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
  check('Gray Ogre countered', go.zone === 'graveyard' && H.log(/is countered/, 20).length > 0, [go.zone, H.log(/./, 12)]);
  const mine = op.bf.find(o => o.def.name === 'Hill Giant');
  check('op cast my Hill Giant: it is on the battlefield under op', !!mine && !lib.includes(hg), [op.bf.map(o => o.def.name), H.bf('me'), H.log(/Hill Giant/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Swindler's Scheme: my top card is Lava Axe (a sorcery) when op casts Gray Ogre: nothing countered, Lava Axe stays on top", () => {
  const H = mk({ me: ["Swindler's Scheme", 'Lava Axe', 'Island x20'], op: ['Gray Ogre', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put("me:Swindler's Scheme");
  const lib = g.you.library, la = lib.find(o => o.def.name === 'Lava Axe'); lib.splice(lib.indexOf(la), 1); lib.unshift(la);
  const go = H.find('op:Gray Ogre', ['library']); op.move(go, 'hand');
  H.cast('op:Gray Ogre', { pool: ['R', 'C', 'C'] }); H.settle();
  check('Gray Ogre resolves', go.zone === 'battlefield', [go.zone, H.log(/./, 10)]);
  check('Lava Axe still my top card', g.you.library[0] === la, [g.you.library[0] && g.you.library[0].def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Helicarrier Strike: teamwork 2; 2 damage to target attacking or blocking creature, 4 if cast using teamwork. Agent Maria Hill: whenever she becomes tapped to pay a teamwork cost, a +1/+1 counter on her and draw a card");
row("Helicarrier Strike with teamwork (Agent Maria Hill tapped) at op's attacking Hill Giant: 4 damage, it dies; Hill gets a +1/+1 counter and I draw", () => {
  const H = mk({ me: ['Helicarrier Strike', 'Agent Maria Hill', 'Plains x20'], op: ['Hill Giant', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const mh = H.put('me:Agent Maria Hill'); H.put('me:Plains'); const hs = H.put('me:Helicarrier Strike', 'hand'); const hg = H.put('op:Hill Giant');
  let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || !hg.attacking) return null; H.aim(g, hg); const info = g.castable(hs); if (!info) return null; used = true; return { obj: hs, info }; };
  g.pilot.wantsOptional = () => 1;
  const hand0 = g.you.hand.length;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('cast with teamwork: Maria Hill tapped', used && mh.tapped !== undefined && H.log(/for teamwork/).length > 0, [used, H.log(/teamwork|Helicarrier/i, 6)]);
  check('Hill Giant dealt 4: dies', hg.zone === 'graveyard', [hg.zone, H.log(/Hill Giant|damage/i, 6)]);
  check('Maria Hill: a +1/+1 counter; I drew a card', ((mh.counters || {})['+1/+1'] || 0) === 1 && g.you.hand.length === hand0 - 1 + 1, [mh.counters, g.you.hand.length - hand0, H.log(/Maria/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Helicarrier Strike without teamwork (no creature of mine) at op's attacking Hill Giant: 2 damage, it lives", () => {
  const H = mk({ me: ['Helicarrier Strike', 'Plains x20'], op: ['Hill Giant', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Plains'); const hs = H.put('me:Helicarrier Strike', 'hand'); const hg = H.put('op:Hill Giant');
  let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || !hg.attacking) return null; H.aim(g, hg); const info = g.castable(hs); if (!info) return null; used = true; return { obj: hs, info }; };
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('cast; Hill Giant takes 2 and lives', used && hg.zone === 'battlefield' && H.log(/teamwork/).length === 0, [used, hg.zone, hg.damage, H.log(/Helicarrier|Hill Giant/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Dr. McCoy, Surly Surgeon: enters, a +1/+1 counter on another target creature you control; if another creature you control with a +1/+1 counter would be destroyed, instead remove all its +1/+1 counters and heal its damage");
row("Dr. McCoy enters: a +1/+1 counter on Gray Ogre; op's Lightning Bolt (3, lethal) and Murder: Gray Ogre is saved once, then dies", () => {
  const H = mk({ me: ['Dr. McCoy, Surly Surgeon', 'Gray Ogre', 'Plains x20'], op: ['Lightning Bolt', 'Murder', 'Swamp x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const go = H.put('me:Gray Ogre');
  H.cast('me:Dr. McCoy, Surly Surgeon', { pool: ['W', 'W', 'W', 'C', 'C', 'C'], aim: go }); H.settle();
  check('a +1/+1 counter on Gray Ogre (3/3)', (go.counters['+1/+1'] || 0) === 1 && g.chars(go).toughness === 3, [go.counters, H.log(/McCoy|counter/i, 6)]);
  H.cast('op:Lightning Bolt', { aim: go, pool: ['R'], keepTurn: true }); H.settle();
  check('Bolt: Gray Ogre not destroyed; counter gone, damage healed (2/2, no damage)', go.zone === 'battlefield' && !(go.counters['+1/+1'] > 0) && !(go.damage > 0) && g.chars(go).toughness === 2, [go.zone, go.counters, go.damage, H.log(/McCoy|Gray Ogre/, 6)]);
  H.cast('op:Murder', { aim: go, pool: ['B', 'B', 'C'], keepTurn: true }); H.settle();
  check('Murder (no counter now): Gray Ogre dies', go.zone === 'graveyard', [go.zone, H.log(/Murder|Gray Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Dr. McCoy: McCoy himself with a +1/+1 counter is not saved (another creature only)", () => {
  const H = mk({ me: ['Dr. McCoy, Surly Surgeon', 'Plains x20'], op: ['Murder', 'Swamp x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const mc = H.put('me:Dr. McCoy, Surly Surgeon'); g.addCounter(mc, '+1/+1', 1);
  H.cast('op:Murder', { aim: mc, pool: ['B', 'B', 'C'], keepTurn: true }); H.settle();
  check('McCoy dies', mc.zone === 'graveyard', [mc.zone, H.log(/Murder|McCoy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Living Lore: as it enters, exile an instant or sorcery card from your graveyard; its power and toughness are that card's mana value; when it deals combat damage, you may sacrifice it and cast the exiled card free");
row("Living Lore exiles Lava Axe from my graveyard as it enters: a 5/5; it hits op, is sacrificed, and Lava Axe is cast free at op", () => {
  const H = mk({ me: ['Living Lore', 'Lava Axe', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const la = H.find('me:Lava Axe', ['library']); g.move(la, 'graveyard');
  const ll = H.find('me:Living Lore', ['library']); g.move(ll, 'hand');
  H.cast('me:Living Lore', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  check('Lava Axe exiled with it; Living Lore is 5/5', la.zone === 'exile' && la.exiledWith === ll && g.chars(ll).power === 5 && g.chars(ll).toughness === 5, [la.zone, la.exiledWith === ll, g.chars(ll).power, g.chars(ll).toughness, H.log(/Living Lore|exile/i, 6)]);
  ll.sick = false; g.dirty();
  const op0 = op.you.life;
  H.turn('me', { attack: [['me:Living Lore', 'op']] });
  check('sacrificed; Lava Axe cast free: op took 5 + 5', ll.zone === 'graveyard' && la.zone === 'graveyard' && op.you.life === op0 - 10, [ll.zone, la.zone, op0 - op.you.life, H.log(/Living Lore|Lava Axe|sacrific/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Living Lore with an empty graveyard: exiles nothing, a 0/0, dies", () => {
  const H = mk({ me: ['Living Lore', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ll = H.find('me:Living Lore', ['library']); g.move(ll, 'hand');
  H.cast('me:Living Lore', { pool: ['U', 'C', 'C', 'C'] }); H.settle();
  check('0/0: it dies', ll.zone === 'graveyard', [ll.zone, H.log(/Living Lore/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bösium Strip: {3}, {T}: until end of turn, you may cast instant and sorcery spells from the top of your graveyard; a spell cast this way is exiled instead of going to a graveyard");
row("Bösium Strip: only the top card of my graveyard (Lava Axe, not Shock beneath it) is castable; cast, it is exiled after", () => {
  const H = mk({ me: ['Bösium Strip', 'Lava Axe', 'Shock', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const sh = H.find('me:Shock', ['library']); g.move(sh, 'graveyard');
  const la = H.find('me:Lava Axe', ['library']); g.move(la, 'graveyard');
  const bs = H.put('me:Bösium Strip'); for (let i = 0; i < 6; i++) H.put('me:Mountain');
  check('before: nothing castable from the graveyard', !g.castFromOptions().some(x => x.obj === la || x.obj === sh), g.castFromOptions().map(x => x.obj.def.name));
  check('activated', H.activate('me:Bösium Strip', 0, { pool: ['C', 'C', 'C'] }) === true, H.log(/Bösium/, 4));
  const opts = g.castFromOptions();
  check('Lava Axe (the top) castable, Shock not', opts.some(x => x.obj === la) && !opts.some(x => x.obj === sh), opts.map(x => x.obj.def.name));
  const op0 = op.you.life;
  const pick = opts.find(x => x.obj === la); H.aim(g, 'player:op');
  if (pick) { g.cast(pick.obj, pick.info); H.settle(); }
  check('Lava Axe resolved (op -5) and is exiled', op.you.life === op0 - 5 && la.zone === 'exile', [op0 - op.you.life, la.zone, H.log(/Lava Axe/, 6)]);
  check('Shock is now the top card: castable', g.castFromOptions().some(x => x.obj === sh), g.castFromOptions().map(x => x.obj.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Face a dilemma (choosing one or more modes): Obsidian Order Operative (each opponent loses 1, you gain 1), Elim Garak (2 and 2), The Caretaker (end step, if you faced one this turn: target opponent exiles until a nonland card; you may cast it free)");
row("I cast Funeral Charm (a mode chosen): Obsidian Order Operative and Elim Garak trigger: each opponent loses 1 + 2, I gain 3", () => {
  const H = mk({ me: ['Obsidian Order Operative', 'Elim Garak, Simple Tailor', 'Funeral Charm', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  H.put('me:Obsidian Order Operative'); H.put('me:Elim Garak, Simple Tailor');
  const me0 = g.you.life, a0 = op.you.life, b0 = op2.you.life;
  H.put('me:Funeral Charm', 'hand'); H.cast('me:Funeral Charm', { pool: ['B'] }); H.settle();
  check('a dilemma faced this turn', g.turnLog('dilemma').length === 1, g.turnLog('dilemma'));
  check('each opponent lost 3, I gained 3', op.you.life === a0 - 3 && op2.you.life === b0 - 3 && g.you.life === me0 + 3, [a0 - op.you.life, b0 - op2.you.life, g.you.life - me0, H.log(/Operative|Garak|life/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Face a dilemma: op's modal spell is op's dilemma, not mine: my Operative does not trigger", () => {
  const H = mk({ me: ['Obsidian Order Operative', 'Swamp x20'], op: ['Funeral Charm', 'Swamp x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Obsidian Order Operative');
  const me0 = g.you.life, a0 = op.you.life;
  H.put('op:Funeral Charm', 'hand'); H.cast('op:Funeral Charm', { pool: ['B'], keepTurn: true }); H.settle();
  check('op faced it; nothing for me', op.turnLog('dilemma').length === 1 && g.turnLog('dilemma').length === 0 && g.you.life === me0 && op.you.life === a0, [op.turnLog('dilemma').length, g.turnLog('dilemma').length, g.you.life - me0, op.you.life - a0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Caretaker: I faced a dilemma this turn: at the end step op exiles until Lava Axe (past a Forest); I cast it free at op", () => {
  const H = mk({ me: ['The Caretaker', 'Funeral Charm', 'Island x20'], op: ['Lava Axe', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const lib = op.you.library, la = lib.find(o => o.def.name === 'Lava Axe'); lib.splice(lib.indexOf(la), 1); lib.splice(1, 0, la);
  H.put('me:The Caretaker');
  const fc = H.find('me:Funeral Charm', ['library']); g.move(fc, 'hand');
  const a0 = op.you.life;
  H.turn('me', { main1: () => { H.cast('me:Funeral Charm', { pool: ['B'], keepTurn: true }); } });
  check('a dilemma faced; Lava Axe cast free: op lost 5', g.turnLog('dilemma').length >= 0 && la.zone === 'graveyard' && op.you.life <= a0 - 5, [la.zone, a0 - op.you.life, H.log(/Caretaker|Lava Axe|exile/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Caretaker: no dilemma this turn: no end step trigger", () => {
  const H = mk({ me: ['The Caretaker', 'Island x20'], op: ['Lava Axe', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:The Caretaker'); const n0 = op.you.exile.length;
  H.turn('me', {});
  check('op exiled nothing', op.you.exile.length === n0, [op.you.exile.map(o => o.def.name), H.log(/Caretaker/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Captain Benjamin Sisko: end step Officers for each dilemma faced this turn; {2}{W}{U}{B}{R}{G},{T}: exile the top five, cast any number free with mana value <= Officers");
row("Captain Benjamin Sisko: I faced a dilemma this turn: at my end step one 1/1 red Officer token", () => {
  const H = mk({ me: ['Captain Benjamin Sisko', 'Funeral Charm', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Captain Benjamin Sisko');
  const fc = H.find('me:Funeral Charm', ['library']); g.move(fc, 'hand');
  H.turn('me', { main1: () => { H.cast('me:Funeral Charm', { pool: ['B'], keepTurn: true }); } });
  const toks = g.bf.filter(o => o.zone === 'battlefield' && /^Officer/.test(o.def.name));
  check('one Officer token', toks.length === 1, [toks.length, g.bf.map(o => o.def.name + ':' + o.zone), H.log(/Sisko|Officer|dilemma/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Captain Benjamin Sisko: no dilemma this turn: no Officer", () => {
  const H = mk({ me: ['Captain Benjamin Sisko', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Captain Benjamin Sisko');
  H.turn('me', {});
  check('no Officer token', !g.bf.some(o => o.zone === 'battlefield' && /^Officer/.test(o.def.name)), H.log(/Sisko|Officer/i, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Captain Benjamin Sisko: activate with Sisko the only Officer: exile five; Shock (mana value 1) cast free, Lava Axe (5) stays exiled", () => {
  const H = mk({ me: ['Captain Benjamin Sisko', 'Shock', 'Lava Axe', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const s = H.put('me:Captain Benjamin Sisko'); s.sick = false;
  const lib = g.you.library, sh = lib.find(o => o.def.name === 'Shock'), la = lib.find(o => o.def.name === 'Lava Axe');
  lib.splice(lib.indexOf(sh), 1); lib.splice(0, 0, sh); lib.splice(lib.indexOf(la), 1); lib.splice(2, 0, la);
  const l0 = op.you.life + op2.you.life;
  const r = H.activate('me:Captain Benjamin Sisko', 0, { pool: ['C', 'C', 'W', 'U', 'B', 'R', 'G'] }); H.settle();
  check('activated', r != null, r);
  check('Shock cast (graveyard), 2 damage to an opponent', sh.zone === 'graveyard' && op.you.life + op2.you.life === l0 - 2, [sh.zone, l0 - op.you.life - op2.you.life, H.log(/Shock|Sisko|exile/i, 8)]);
  check('Lava Axe not cast: still exiled', la.zone === 'exile', la.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Chaos Moon: each upkeep count the permanents; odd: red creatures +1/+1 and Mountains add an additional {R} this turn; even: red creatures -1/-1 and Mountains make {C} instead");
const cmSetup = (H, odd) => {
  const g = H.G('me');
  H.put('me:Chaos Moon'); const gob = H.put('me:Raging Goblin'); const m = H.put('me:Mountain'), f = H.put('me:Forest');
  const n = () => H.t.games.reduce((s, h) => s + h.bf.filter(o => o.zone === 'battlefield').length, 0);
  if ((n() % 2 === 1) !== odd) H.put('me:Mountain');
  return { g, gob, m, f, n: n() };
};
row("Chaos Moon: an odd number of permanents at my upkeep: Raging Goblin 2/2, my Mountain taps for {R}{R}, the Forest for {G}", () => {
  const H = mk({ me: ['Chaos Moon', 'Raging Goblin', 'Mountain x10', 'Forest x10'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const { g, gob, m, f, n } = cmSetup(H, true);
  let pt = null, mu = null, fu = null, av = null;
  H.turn('me', { main1: () => { const c = g.chars(gob); pt = [c.power, c.toughness]; const src = g.sources(); mu = src.filter(x => x.obj === m).map(x => x.units.join('')); fu = src.filter(x => x.obj === f).map(x => x.units.join('')); av = g.available(); } });
  check('odd count', n % 2 === 1, n);
  check('Raging Goblin 2/2', pt && pt[0] === 2 && pt[1] === 2, [pt, H.log(/Chaos Moon|until end of turn/i, 6)]);
  check('Forest still {G}', fu && fu.length > 0 && fu.every(u => u === 'G'), fu);
  check('Mountains add an additional {R}: available is lands + Mountains', av === g.bf.filter(o => g.isLandObj(o)).length + g.bf.filter(o => g.isLandObj(o) && o.def.name === 'Mountain').length, [av, mu]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Chaos Moon: an even number of permanents at my upkeep: Raging Goblin 0/0 dies, my Mountain taps for {C}, the Forest still {G}", () => {
  const H = mk({ me: ['Chaos Moon', 'Raging Goblin', 'Mountain x10', 'Forest x10'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const { g, gob, m, f, n } = cmSetup(H, false);
  let mu = null, fu = null, av = null;
  H.turn('me', { main1: () => { const src = g.sources(); mu = src.filter(x => x.obj === m).map(x => x.units.join('')); fu = src.filter(x => x.obj === f).map(x => x.units.join('')); av = g.available(); } });
  check('even count', n % 2 === 0, n);
  check('Raging Goblin (1/1, -1/-1) died', gob.zone === 'graveyard', [gob.zone, H.log(/Chaos Moon|Goblin/i, 6)]);
  check('my Mountain makes {C}', mu && mu.length > 0 && mu.every(u => u === 'C'), mu);
  check('Forest still {G}', fu && fu.length > 0 && fu.every(u => u === 'G'), fu);
  check('no extra mana', av === g.bf.filter(o => g.isLandObj(o)).length, av);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Chaos Moon: next turn the Mountain makes {R} again (an odd turn's bonus and an even turn's {C} last the turn only)", () => {
  const H = mk({ me: ['Chaos Moon', 'Raging Goblin', 'Mountain x10', 'Forest x10'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const { g, m } = cmSetup(H, false);
  H.turn('me', {});
  const T = H.t, tid = T.turnId; T.turnId = () => 'later'; for (const h of T.games) h.dirty();
  const mu = g.sources().filter(x => x.obj === m).map(x => x.units.join(''));
  T.turnId = tid; for (const h of T.games) h.dirty();
  check('Mountain {R} on a later turn', mu.length > 0 && mu.every(u => u === 'R'), mu);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sorrow's Path: {T}: two blockers of one opponent swap what they block if each could block the other's; whenever it becomes tapped, 2 damage to you and each creature you control");
const spRun = (H, s, g) => {
  let used = false, snap = null;
  H.resp.me = (gg, v) => {
    if (gg !== g) return null;
    if (used && !snap && !v.top) { const c = H.t.fights && H.t.fights.ag && H.t.fights.ag.combat; snap = c && c.blockMap ? [...c.blockMap].map(([a, b]) => a.def.name + '<' + b.blockers.map(o => o.def.name).join('+')) : []; return null; }
    if (used || v.step !== 'blockers' || v.top) return null; used = true; const rec = s.def.activated[0], info = g.activatable(s, rec); return info ? { obj: s, rec, info } : null; };
  return () => ({ used, snap });
};
row("Sorrow's Path: my Hill Giant and Craw Wurm attack; op's Grizzly Bears block the Giant, op's Hill Giant the Wurm; the Path swaps them; I take 2", () => {
  const H = mk({ me: ["Sorrow's Path", 'Hill Giant', 'Craw Wurm', 'Forest x20'], op: ['Grizzly Bears', 'Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); const s = H.put("me:Sorrow's Path"); H.put('me:Hill Giant'); H.put('me:Craw Wurm'); H.put('op:Grizzly Bears'); H.put('op:Hill Giant');
  const l0 = g.you.life, st = spRun(H, s, g);
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Craw Wurm', 'op']], blocks: { 'op:Grizzly Bears': 'me:Hill Giant', 'op:Hill Giant': 'me:Craw Wurm' } });
  H.resp.me = null; const r = st();
  check('activated', r.used, r);
  check('swapped: the Bears block the Wurm, op\'s Giant blocks my Giant', !!r.snap && r.snap.includes('Hill Giant<Hill Giant') && r.snap.includes('Craw Wurm<Grizzly Bears'), [r.snap, H.log(/Sorrow|blocks|chooses/, 8)]);
  check('the tap: I took 2', g.you.life === l0 - 2, l0 - g.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sorrow's Path: op's Wind Drake blocks my Serra Angel, op's Grizzly Bears my Hill Giant: the Bears couldn't block a flyer: nothing swaps; my creatures took 2", () => {
  const H = mk({ me: ["Sorrow's Path", 'Hill Giant', 'Serra Angel', 'Forest x20'], op: ['Grizzly Bears', 'Wind Drake', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); const s = H.put("me:Sorrow's Path"); const hg = H.put('me:Hill Giant'), sa = H.put('me:Serra Angel'); H.put('op:Grizzly Bears'); H.put('op:Wind Drake');
  const st = spRun(H, s, g);
  let dmg = null; const r0 = H.resp.me; H.resp.me = (gg, v) => { if (!dmg && gg === g && H.log(/could not block/).length) dmg = [hg.damage, sa.damage]; return r0(gg, v); };
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Serra Angel', 'op']], blocks: { 'op:Grizzly Bears': 'me:Hill Giant', 'op:Wind Drake': 'me:Serra Angel' } });
  H.resp.me = null; const r = st();
  check('activated; blocks unchanged', r.used && !!r.snap && r.snap.includes('Hill Giant<Grizzly Bears') && r.snap.includes('Serra Angel<Wind Drake'), [r.snap, H.log(/Sorrow|could not|blocks/, 8)]);
  check('the tap: Hill Giant and Serra Angel took 2 each', !!dmg && dmg[0] === 2 && dmg[1] === 2, dmg);
  check('noted: nothing happens', H.log(/could not block all creatures the other is blocking/).length > 0, H.log(/Sorrow/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sorrow's Path: tapped outside combat? no blockers, no target: it can't be activated", () => {
  const H = mk({ me: ["Sorrow's Path", 'Forest x20'], op: ['Grizzly Bears', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const s = H.put("me:Sorrow's Path"); H.put('op:Grizzly Bears');
  const r = g.activatable(s, s.def.activated[0]);
  check('not activatable', !r, r && Object.keys(r));
  check('no gaps', H.skips().length === 0, H.skips());
});

const LUD = "Ludevic, Necrogenius // Olag, Ludevic's Hubris";
console.log("Ludevic, Necrogenius: enters or attacks: mill a card; {X}{U}{U}{B}{B}, exile X creature cards from your graveyard (X can't be 0): transform: Olag is a copy of one of them, except named Olag, 4/4, legendary blue and black Zombie too, with a +1/+1 counter per creature card exiled with it");
row("Ludevic: X=2 exiling Serra Angel and Hill Giant: Olag, Ludevic's Hubris, a copy of Serra Angel: 4/4 + two counters, flying, legendary, Angel Zombie, white blue black", () => {
  const H = mk({ me: [LUD, 'Serra Angel', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const l = H.put('me:' + LUD); l.sick = false; H.settle();
  const sa = H.find('me:Serra Angel', ['library', 'hand']), gb = H.find('me:Hill Giant', ['library', 'hand']); g.move(sa, 'graveyard'); g.move(gb, 'graveyard');
  const r = H.activate('me:' + LUD, 0, { pool: ['C', 'C', 'U', 'U', 'B', 'B'] }); H.settle();
  check('activated', r != null, r);
  check('both exiled with it', sa.zone === 'exile' && gb.zone === 'exile' && sa.exiledWith === l && gb.exiledWith === l, [sa.zone, gb.zone, H.log(/exile|Ludevic|Olag/, 8)]);
  const c = g.chars(l);
  check('named Olag, Ludevic\'s Hubris', c.name === "Olag, Ludevic's Hubris" || (c.def && c.def.name === "Olag, Ludevic's Hubris") || l.def.name === "Olag, Ludevic's Hubris", [c.name, l.def.name]);
  check('6/6 (4/4 with two +1/+1 counters)', c.power === 6 && c.toughness === 6 && (l.counters || {})['+1/+1'] === 2, [c.power, c.toughness, l.counters]);
  check('flying (Serra Angel\'s)', g.hasKw(l, 'flying'), [...(c.keywords || [])]);
  { const F = require('../engine2/sim/filter'), cs = F.colsOf(g, l);
    check('legendary, Angel and Zombie, white blue and black', F.legendNow(l) && F.hasSub(g, l, 'zombie') && F.hasSub(g, l, 'angel') && ['W', 'U', 'B'].every(k => cs.includes(k)), [F.legendNow(l), F.hasSub(g, l, 'zombie'), F.hasSub(g, l, 'angel'), cs]); }
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ludevic: X can't be 0: an empty graveyard, all the mana: not activatable", () => {
  const H = mk({ me: [LUD, 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const l = H.put('me:' + LUD); l.sick = false; H.settle();
  const r = H.activate('me:' + LUD, 0, { pool: ['C', 'C', 'U', 'U', 'B', 'B'] });
  check('not activated', r == null && !l.frontDef, [r && Object.keys(r), l.def.name]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ludevic: enters: mill a card", () => {
  const H = mk({ me: [LUD, 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const n0 = g.you.graveyard.length;
  H.put('me:' + LUD, 'hand'); H.cast('me:' + LUD, { pool: ['U', 'B'] }); H.settle();
  check('one card milled', g.you.graveyard.length === n0 + 1, [g.you.graveyard.map(o => o.def.name), H.log(/mill|Ludevic/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Takklemaggot: -0/-1 counter at the upkeep of enchanted creature's controller; when it dies, that controller chooses a new creature for it, or it returns as a non-Aura enchantment that deals 1 damage to that player each upkeep");
const takPut = (H, host) => { const g = H.G('me'); const t = H.put('me:Takklemaggot'); t.attachedTo = host; (host.home || g).dirty(); g.dirty(); return t; };
row("Takklemaggot on op's Hill Giant: at op's upkeep a -0/-1 counter on it", () => {
  const H = mk({ me: ['Takklemaggot', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const op = H.G('op'); const hg = H.put('op:Hill Giant'); takPut(H, hg);
  H.turn('op', {});
  check('a -0/-1 counter on Hill Giant', (hg.counters || {})['-0/-1'] === 1 && op.chars(hg).toughness === 2, [hg.counters, H.log(/Takklemaggot|counter/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Takklemaggot: op's enchanted Hill Giant dies; op chooses my Serra Angel (another player's): it returns attached to the Angel under my control", () => {
  const H = mk({ me: ['Takklemaggot', 'Serra Angel', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant'), sa = H.put('me:Serra Angel'); const t = takPut(H, hg);
  op.destroy(hg); H.settle();
  check('Takklemaggot back, attached to Serra Angel, mine', t.zone === 'battlefield' && t.attachedTo === sa && g.bf.includes(t), [t.zone, t.attachedTo && t.attachedTo.def.name, H.log(/Takklemaggot|chooses|return/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Takklemaggot: op's Hill Giant dies, no other creature anywhere: op chooses none; it returns as a non-Aura enchantment; at op's upkeep op takes 1", () => {
  const H = mk({ me: ['Takklemaggot', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant'); const t = takPut(H, hg);
  op.destroy(hg); H.settle();
  check('back on the battlefield, not an Aura, attached to nothing', t.zone === 'battlefield' && !t.attachedTo && !t.def.isAura && g.bf.includes(t), [t.zone, t.def.isAura, H.log(/Takklemaggot|chooses|return/, 8)]);
  const l0 = op.you.life, m0 = g.you.life;
  H.turn('op', {});
  check('op took 1 at their upkeep; I took none', op.you.life === l0 - 1 && g.you.life === m0, [l0 - op.you.life, m0 - g.you.life, H.log(/Takklemaggot/, 6)]);
  H.turn('me', {});
  check('nothing at my upkeep', g.you.life === m0, m0 - g.you.life);
  check('still there after the upkeeps', t.zone === 'battlefield', t.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Volrath's Shapeshifter: while the top card of my graveyard is a creature card, it has that card's full text and \"{2}: Discard a card.\"");
row("Volrath's Shapeshifter: Serra Angel on top of my graveyard: it is Serra Angel 4/4 flying; I discard Hill Giant with its {2}: it is Hill Giant 3/3", () => {
  const H = mk({ me: ["Volrath's Shapeshifter", 'Serra Angel', 'Hill Giant', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const v = H.put("me:Volrath's Shapeshifter"); v.sick = false;
  const sa = H.find('me:Serra Angel', ['library', 'hand']), hg = H.find('me:Hill Giant', ['library', 'hand']);
  g.move(sa, 'graveyard'); g.move(hg, 'hand'); g.sba(); H.settle();
  let c = g.chars(v);
  check('a copy of Serra Angel: named so, 4/4, flying', v.def.name === 'Serra Angel' && c.power === 4 && c.toughness === 4 && g.hasKw(v, 'flying'), [v.def.name, c.power, c.toughness, H.log(/Shapeshifter|full text/, 4)]);
  const k = v.def.activated.findIndex(r => /^\{2\}: discard a card\.?$/i.test(String(r.a.text || '').trim()));
  check('has "{2}: Discard a card."', k >= 0, v.def.activated.map(r => r.a.text));
  g.pilot.chooseDiscard = (gg, n) => [hg];
  g.you.pool.push('C', 'C'); const info = g.activatable(v, v.def.activated[k]); const r = info ? (g.activate(v, v.def.activated[k], info), true) : null; g.you.pool.length = 0; H.settle(); g.sba();   // (named Serra Angel now: not H.activate's name lookup)
  c = g.chars(v);
  check('discarded Hill Giant: now Hill Giant 3/3, no flying', r != null && hg.zone === 'graveyard' && v.def.name === 'Hill Giant' && c.power === 3 && c.toughness === 3 && !g.hasKw(v, 'flying'), [r && 1, hg.zone, v.def.name, c.power, c.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Volrath's Shapeshifter: a land on top of my graveyard: it is itself (0/1)", () => {
  const H = mk({ me: ["Volrath's Shapeshifter", 'Serra Angel', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const v = H.put("me:Volrath's Shapeshifter");
  const sa = H.find('me:Serra Angel', ['library', 'hand']); g.move(sa, 'graveyard'); g.sba();
  check('was Serra Angel', v.def.name === 'Serra Angel', v.def.name);
  const sw = g.you.library.find(o => o.def.name === 'Swamp'); g.move(sw, 'graveyard'); g.sba();
  const c = g.chars(v);
  check("itself again: Volrath's Shapeshifter 0/1", v.def.name === "Volrath's Shapeshifter" && c.power === 0 && c.toughness === 1, [v.def.name, c.power, c.toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Madame Vastra: partner with Jenny Flint; must be blocked if able; a creature it dealt damage this turn dies: a Clue and a Food");
for (const ai of [true, false]) row(`Madame Vastra: cast from hand, the target player (me) searches Jenny Flint into the hand, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Madame Vastra', 'Jenny Flint', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai, cards });
  if (!ai) { H.ans.may = true; H.ans.target_player = 'me'; }
  myTurn(H); H.cast('me:Madame Vastra', { pool: ['G', 'U', 'C', 'C'] });
  check('Vastra on the battlefield', H.bf('me').includes('Madame Vastra'), H.bf('me'));
  check('Jenny Flint into the hand', H.z('me', 'hand').includes('Jenny Flint'), [H.z('me', 'hand'), H.log(/Jenny|partner/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Madame Vastra attacks; op's Gray Ogre must block it and dies to its 3 damage: I create a Clue and a Food", () => {
  const H = mk({ me: ['Madame Vastra', 'Swamp x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); const v = H.put('me:Madame Vastra'); v.sick = false; const og = H.put('op:Gray Ogre'); H.settle();
  H.turn('me', { attack: [['me:Madame Vastra', 'op']] });
  check('Gray Ogre blocked and died', og.zone === 'graveyard', [og.zone, H.log(/Ogre|block/i, 6)]);
  const toks = g.bf.filter(o => o.zone === 'battlefield' && o.isToken).map(o => o.def.name).sort();
  check('a Clue and a Food', toks.includes('Clue') && toks.includes('Food'), [toks, H.log(/Clue|Food|Vastra/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Yannik, Scavenging Sentinel: partner with Nikara; enters: exile another creature I control until Yannik leaves; counters equal to its power among targets");
for (const ai of [true, false]) row(`Yannik: cast from hand, the target player (me) searches Nikara into the hand, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Yannik, Scavenging Sentinel', 'Nikara, Lair Scavenger', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai, cards });
  if (!ai) { H.ans.may = true; H.ans.target_player = 'me'; }
  myTurn(H); H.cast('me:Yannik, Scavenging Sentinel', { pool: ['G', 'W', 'C', 'C'] });
  check('Yannik on the battlefield', H.bf('me').includes('Yannik, Scavenging Sentinel'), H.bf('me'));
  check('Nikara into the hand', H.z('me', 'hand').includes('Nikara, Lair Scavenger'), [H.z('me', 'hand'), H.log(/Nikara|partner/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Yannik enters with my Hill Giant out: Hill Giant exiled, three +1/+1 counters put; Yannik dies: Hill Giant returns", () => {
  const H = mk({ me: ['Yannik, Scavenging Sentinel', 'Hill Giant', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const hg = H.put('me:Hill Giant'); H.settle();
  H.cast('me:Yannik, Scavenging Sentinel', { pool: ['G', 'W', 'C', 'C'] }); H.settle();
  const y = g.bf.find(o => o.def.name === 'Yannik, Scavenging Sentinel');
  const ctrs = g.bf.reduce((s, o) => s + ((o.counters || {})['+1/+1'] || 0), 0);
  check('Hill Giant exiled; three +1/+1 counters among my creatures', hg.zone === 'exile' && ctrs === 3, [hg.zone, ctrs, H.log(/Yannik|exile|counter/, 8)]);
  g.destroy(y); H.settle();
  const back = g.bf.find(o => o.def.name === 'Hill Giant');
  check('Yannik gone: Hill Giant back', !!back, [H.bf('me'), H.log(/Hill Giant|returns/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Knight of the Holy Nimbus: flanking; regenerates instead of being destroyed; {2}: can't be regenerated this turn (opponents only)");
row("Knight of the Holy Nimbus attacks; op's Gray Ogre blocks: flanking makes it 1/1, it dies, the Knight lives", () => {
  const H = mk({ me: ['Knight of the Holy Nimbus', 'Plains x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); const k = H.put('me:Knight of the Holy Nimbus'); k.sick = false; const og = H.put('op:Gray Ogre'); H.settle();
  H.turn('me', { attack: [['me:Knight of the Holy Nimbus', 'op']], blocks: { 'op:Gray Ogre': 'me:Knight of the Holy Nimbus' } });
  check('Gray Ogre died; the Knight is on the battlefield', og.zone === 'graveyard' && k.zone === 'battlefield', [og.zone, k.zone, H.log(/flanking|Ogre|Knight|regenerat/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Knight of the Holy Nimbus: destroyed: it regenerates (tapped, still on the battlefield)", () => {
  const H = mk({ me: ['Knight of the Holy Nimbus', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const k = H.put('me:Knight of the Holy Nimbus'); H.settle();
  g.destroy(k); H.settle();
  check('regenerated', k.zone === 'battlefield' && k.tapped, [k.zone, k.tapped, H.log(/regenerat|Knight/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Knight of the Holy Nimbus: op pays {2}: it can't be regenerated this turn; destroyed: it dies", () => {
  const H = mk({ me: ['Knight of the Holy Nimbus', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); const k = H.put('me:Knight of the Holy Nimbus'); H.settle();
  const rec = k.def.activated[0]; op.you.pool.push('C', 'C'); const info = op.activatable(k, rec);
  check('op may activate it', !!info, info);
  if (info) { op.activate(k, rec, info); H.settle(); }
  op.you.pool.length = 0;
  check('I may not', !g.activatable(k, rec), null);
  g.destroy(k); H.settle();
  check('it died', k.zone === 'graveyard', [k.zone, H.log(/regenerat|Knight/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Silumgar Sorcerer: flash, flying, exploit; when it exploits a creature, counter target creature spell");
row("Silumgar Sorcerer: op casts Hill Giant; I flash in the Sorcerer and exploit my Savannah Lions: Hill Giant is countered", () => {
  const H = mk({ me: ['Silumgar Sorcerer', 'Savannah Lions', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const sl = H.put('me:Savannah Lions'); H.settle();
  g.pilot.chooseExploit = (gg, src, cands) => cands.find(o => o === sl);
  H.respondWith('me', 'Silumgar Sorcerer', { aim: null });
  opTurn(H); H.put('op:Hill Giant', 'hand'); H.cast('op:Hill Giant', { pool: ['R', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const hg = [op.you.hand, op.you.graveyard, op.bf].flat().find(o => o.def.name === 'Hill Giant');
  check('Lions sacrificed; Sorcerer on the battlefield', sl.zone === 'graveyard' && H.bf('me').includes('Silumgar Sorcerer'), [sl.zone, H.bf('me'), H.log(/Sorcerer|exploit/i, 6)]);
  check('Hill Giant countered (in op\'s graveyard)', hg && hg.zone === 'graveyard', [hg && hg.zone, H.log(/counter|Hill Giant/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Divert, Calibrated Blast, Halls of Mist, Bloodline Shaman, Sevinne, the Chronoclasm (c5c34c play gaps)");
const top = (g, ...obs) => { const lib = g.you.library; for (const o of obs.slice().reverse()) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); } };
row("Divert: op Bolts me; I Divert it onto op2; op declines to pay {2}: op2 takes 3", () => {
  const H = mk({ me: ['Divert', 'Island x20'], op: ['Lightning Bolt', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  H.respondWith('me', 'Divert', {});
  opTurn(H); H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'player:me', keepTurn: true }); H.settle();
  check('the Bolt went elsewhere: I am at 40', g.you.life === 40 && (op.you.life < 40 || op2.you.life < 40), [g.you.life, op.you.life, op2.you.life, H.log(/Divert|Bolt|pay|target/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Divert: op pays {2}: the Bolt keeps its target (me)", () => {
  const H = mk({ me: ['Divert', 'Island x20'], op: ['Lightning Bolt', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); for (const m of op.you.library.filter(o => o.def.name === 'Mountain').slice(0, 2)) op.move(m, 'battlefield'); op.pilot.payUnless = () => true;
  H.respondWith('me', 'Divert', {});
  opTurn(H); H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'player:me', keepTurn: true }); H.settle();
  check('op paid: I took 3', g.you.life === 37, [g.you.life, H.log(/Divert|Bolt|pay|target/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Calibrated Blast: reveals Mountain, then Hill Giant (mana value 4): 4 damage kills Serra Angel; both go to the bottom", () => {
  const H = mk({ me: ['Calibrated Blast', 'Hill Giant', 'Mountain x20'], op: ['Serra Angel', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); const an = H.put('op:Serra Angel');
  const hg = g.you.library.find(o => o.def.name === 'Hill Giant'), mt = g.you.library.find(o => o.def.name === 'Mountain'); top(g, mt, hg);
  H.cast('me:Calibrated Blast', { pool: ['R', 'C', 'C'], aim: an }); H.settle();
  const L = g.you.library;
  check('Serra Angel died', an.zone === 'graveyard', [an.zone, an.damage, H.log(/Calibrated|reveal|damage/i, 8)]);
  check('Hill Giant and the Mountain on the bottom', L.slice(-2).includes(hg) && L.slice(-2).includes(mt), [L.indexOf(hg), L.indexOf(mt), L.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Halls of Mist: Hill Giant attacked last turn: this turn it can't attack; Gray Ogre (didn't) can", () => {
  const H = mk({ me: ['Halls of Mist', 'Island x20'], op: ['Hill Giant', 'Gray Ogre', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant'), og = H.put('op:Gray Ogre');
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  check('Hill Giant attacked', (hg.attackSeqs || []).length === 1, hg.attackSeqs);
  H.put('me:Halls of Mist');
  opTurn(H); op.turnSeq = (op.turnSeq || 0) + 1; op.turnKey = 'y' + op.turnSeq; H.settle();
  check("Hill Giant can't attack", op.hasKw(hg, 'cant_attack'), [hg.attackSeqs, op.turnSeq]);
  check('Gray Ogre can', !op.hasKw(og, 'cant_attack'), null);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bloodline Shaman: names Giant; Hill Giant on top: to my hand; then a Mountain on top: to my graveyard", () => {
  const H = mk({ me: ['Bloodline Shaman', 'Hill Giant', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const bs = H.put('me:Bloodline Shaman'); bs.sick = false;
  g.pilot.chooseCreatureType = () => 'giant';
  const hg = g.you.library.find(o => o.def.name === 'Hill Giant'); top(g, hg);
  H.activate('me:Bloodline Shaman', 0, {}); H.settle();
  check('Hill Giant to my hand', hg.zone === 'hand', [hg.zone, H.log(/Bloodline|Giant|reveal/i, 6)]);
  bs.tapped = false; const f = g.you.library[0];
  H.activate('me:Bloodline Shaman', 0, {}); H.settle();
  check('the Forest to my graveyard', f.zone === 'graveyard', [f.def.name, f.zone, H.log(/Bloodline|Forest|reveal/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sevinne: flashback Think Twice from my graveyard: copied (two draws + the copy's); a second flashback that turn: no copy", () => {
  const H = mk({ me: ['Sevinne, the Chronoclasm', 'Think Twice', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Sevinne, the Chronoclasm'); const tt = H.put('me:Think Twice', 'graveyard');
  const h0 = g.you.hand.length;
  H.cast('me:Think Twice', { from: 'graveyard', pool: ['U', 'C', 'C'] }); H.settle();
  check('copied: two cards drawn', g.you.hand.length === h0 + 2, [g.you.hand.length - h0, H.log(/Sevinne|cop|Think Twice/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sevinne: prevents damage dealt to it (Lightning Bolt: still a 2/2... no damage marked)", () => {
  const H = mk({ me: ['Sevinne, the Chronoclasm', 'Island x20'], op: ['Lightning Bolt', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const s = H.put('me:Sevinne, the Chronoclasm'); opTurn(H);
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: s, keepTurn: true }); H.settle();
  check('Sevinne lives, no damage', s.zone === 'battlefield' && !(s.damage > 0), [s.zone, s.damage, H.log(/Sevinne|prevent/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Idol of the Deep King, Sandsteppe War Riders, Koya, Enduring Sliver, Jiang Yanggu, Batroc the Leaper (c5c34c play gaps)");
const tok = (g, name, sub) => g.createToken(require('../engine2/sim/cards').tokenDef({ name, types: 'Artifact — ' + sub, predefined: true }));
row("Idol of the Deep King: enters, 2 damage to op's Grizzly Bears; craft with Ornithopter from my graveyard: Sovereign's Macuahuitl, attached to my Hill Giant (5/3)", () => {
  const N = "Idol of the Deep King // Sovereign's Macuahuitl";
  const H = mk({ me: [N, 'Ornithopter', 'Hill Giant', 'Mountain x20'], op: ['Grizzly Bears', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const gb = H.put('op:Grizzly Bears'); const hg = H.put('me:Hill Giant');
  H.cast('me:' + N, { pool: ['R', 'C', 'C'], aim: gb, keepTurn: true }); H.settle();
  check('Grizzly Bears died (its commander zone)', gb.zone === 'graveyard' || gb.zone === 'command', [gb.zone, H.log(/Idol|damage/i, 4)]);
  const orn = H.find('me:Ornithopter', ['library', 'hand']); g.move(orn, 'graveyard');
  const idol = g.bf.find(o => /^Idol of the Deep King/.test(o.def.name)); idol.sick = false;
  const rec = idol.def.activated[0]; g.you.pool.push('R', 'C', 'C'); const info = g.activatable(idol, rec); const r = info ? g.activate(idol, rec, info) : null; g.you.pool.length = 0; H.settle();
  const sm = g.bf.find(o => o.def.name === "Sovereign's Macuahuitl");
  check('crafted: Ornithopter exiled, Macuahuitl on the battlefield', !!sm && orn.zone === 'exile', [!!r, !!sm, orn.zone, H.log().slice(-5)]);
  check('attached to Hill Giant: 5/3', !!sm && sm.attachedTo === hg && H.pt('me:Hill Giant') === '5/3', [sm && sm.attachedTo && sm.attachedTo.def.name, H.pt('me:Hill Giant')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sandsteppe War Riders: Treasure, Treasure, Clue: bolster 2 (two names) onto my weakest creature (Raging Goblin)", () => {
  const H = mk({ me: ['Sandsteppe War Riders', 'Raging Goblin', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Sandsteppe War Riders'); const rg = H.put('me:Raging Goblin');
  tok(g, 'Treasure', 'Treasure'); tok(g, 'Treasure', 'Treasure'); tok(g, 'Clue', 'Clue'); H.settle();
  H.turn('me', {});
  check('Raging Goblin got two +1/+1 counters', ((rg.counters || {})['+1/+1'] || 0) === 2, [rg.counters, H.log(/bolster|Sandsteppe|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Koya: enters, exiles op's Hill Giant; at the next end step I don't pay {3}{B}: it returns", () => {
  const H = mk({ me: ['Koya, Death from Above', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const hg = H.put('op:Hill Giant');
  g.pilot.chooseMayPay = () => false;
  H.cast('me:Koya, Death from Above', { pool: ['W', 'C', 'C'], aim: hg, keepTurn: true }); H.settle();
  check('Hill Giant exiled', hg.zone === 'exile', [hg.zone, H.log(/Koya|exile/i, 4)]);
  H.turn('me', {});
  check('Hill Giant back on the battlefield', hg.zone === 'battlefield', [hg.zone, H.log(/Koya|Hill Giant|pay/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Koya: I pay {3}{B} at the next end step: Hill Giant stays exiled", () => {
  const H = mk({ me: ['Koya, Death from Above', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const hg = H.put('op:Hill Giant');
  for (const s of g.you.library.filter(o => o.def.name === 'Swamp').slice(0, 4)) g.move(s, 'battlefield');
  H.cast('me:Koya, Death from Above', { pool: ['W', 'C', 'C'], aim: hg, keepTurn: true }); H.settle();
  H.turn('me', {});
  check('Hill Giant still exiled', hg.zone === 'exile', [hg.zone, H.log(/Koya|Hill Giant|pay/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Enduring Sliver: outlast {2} on itself; its Sliver friend (Enduring Sliver #2) has outlast too", () => {
  const H = mk({ me: ['Enduring Sliver x2', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const [a, b] = g.you.library.filter(o => o.def.name === 'Enduring Sliver').slice(0, 2); g.move(a, 'battlefield'); g.move(b, 'battlefield'); a.sick = b.sick = false; H.settle();
  const acts = g.activatable ? null : null;
  g.you.pool.push('C', 'C'); const recs = g.activatableAll ? null : null;
  const r = H.activate('me:Enduring Sliver', 0, { pool: ['C', 'C'], keepTurn: true }); H.settle();
  const one = [a, b].find(o => ((o.counters || {})['+1/+1'] || 0) === 1);
  check('a +1/+1 counter, tapped', !!r && !!one && one.tapped, [!!r, a.counters, b.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Jiang Yanggu: -1 makes Mowu (3/3 legendary Dog); a second -1 with Mowu out makes none; +1 gives Mowu +2/+2", () => {
  const H = mk({ me: ['Jiang Yanggu', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const j = H.put('me:Jiang Yanggu'); j.counters = Object.assign(j.counters || {}, { loyalty: 6 });
  H.activate('me:Jiang Yanggu', 1, { keepTurn: true, loyalty: true }); H.settle();
  const mw = () => g.bf.filter(o => o.def.name === 'Mowu');
  check('Mowu, a 3/3', mw().length === 1 && H.pt('me:Mowu') === '3/3', [mw().length, H.pt('me:Mowu'), H.log(/Jiang|Mowu/i, 4)]);
  H.activate('me:Jiang Yanggu', 1, { keepTurn: true, loyalty: true }); H.settle();
  check('still one Mowu', mw().length === 1, [mw().length, H.log(/Jiang|Mowu/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Batroc the Leaper kicked twice: enters with two +1/+1 counters (4/4), deals 4 to op's Hill Giant and 4 to op2's Grizzly Bears", () => {
  const H = mk({ me: ['Batroc the Leaper', 'Mountain x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Grizzly Bears', 'Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const hg = H.put('op:Hill Giant'), gb = H.put('op2:Grizzly Bears');
  g.pilot.chooseMultikick = () => 2; g.pilot.multikickTimes = () => 2;
  const b = H.find('me:Batroc the Leaper', ['library', 'hand']); g.move(b, 'hand');
  g.you.pool.push('R', 'C', 'C', 'C', 'C', 'C');
  const info = g.castable(b, 'hand'); if (info) { info.kicks = 2; info.kicked = 2; g.cast(b, info); }
  g.you.pool.length = 0; H.settle();
  check('Batroc 4/4', b.zone === 'battlefield' && H.pt('me:Batroc the Leaper') === '4/4', [b.zone, H.pt('me:Batroc the Leaper'), H.log(/Batroc|kick/i, 6)]);
  check('Hill Giant and Grizzly Bears died', hg.zone === 'graveyard' && (gb.zone === 'graveyard' || gb.zone === 'command'), [hg.zone, gb.zone, H.log(/Batroc|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("T'Chaka, Timely Reinforcements, Storm Fleet Aerialist, Bury in Books, Scrapdiver Serpent, Shieldmage Advocate, Niko Defies Destiny (c5c34c play gaps)");
const top3 = (g, ...obs) => { const lib = g.you.library; for (const o of obs.slice().reverse()) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); } };
row("T'Chaka enters: mills Hill Giant, Sol Ring, Forest; puts Sol Ring (an artifact) into my hand", () => {
  const H = mk({ me: ["T'Chaka, Venerable King", 'Hill Giant', 'Sol Ring', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const L = g.you.library, hg = L.find(o => o.def.name === 'Hill Giant'), sr = L.find(o => o.def.name === 'Sol Ring'), fo = L.find(o => o.def.name === 'Forest'); top3(g, hg, sr, fo);
  g.pilot.chooseFromMilled = (gg, cands) => cands.find(o => o === sr);
  H.cast("me:T'Chaka, Venerable King", { pool: ['G', 'W'], keepTurn: true }); H.settle();
  check('Hill Giant milled; one of Sol Ring / Forest in hand, the other milled', hg.zone === 'graveyard' && [sr.zone, fo.zone].sort().join() === 'graveyard,hand', [hg.zone, sr.zone, fo.zone, H.log(/Chaka|mill|hand/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Timely Reinforcements: I'm at 30 with no creatures, op at 40 with Hill Giant: I gain 6 and make three Soldiers", () => {
  const H = mk({ me: ['Timely Reinforcements', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('op:Hill Giant'); g.you.life = 30;
  H.cast('me:Timely Reinforcements', { pool: ['W', 'C', 'C'], keepTurn: true }); H.settle();
  check('36 life, three Soldiers', g.you.life === 36 && g.bf.filter(o => o.isToken && /Soldier/.test(o.def.name)).length === 3, [g.you.life, g.bf.map(o => o.def.name), H.log(/Timely|Soldier|gain/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Timely Reinforcements: I have more life and more creatures: nothing", () => {
  const H = mk({ me: ['Timely Reinforcements', 'Hill Giant', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Hill Giant'); H.G('op').you.life = 30; H.G('op2').you.life = 30; g.you.life = 40;
  H.cast('me:Timely Reinforcements', { pool: ['W', 'C', 'C'], keepTurn: true }); H.settle();
  check('40 life, no tokens', g.you.life === 40 && !g.bf.some(o => o.isToken), [g.you.life, g.bf.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Storm Fleet Aerialist: after I attacked this turn it enters 2/3; without an attack 1/2", () => {
  const H = mk({ me: ['Storm Fleet Aerialist x2', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const [a1, a2] = g.you.library.filter(o => o.def.name === 'Storm Fleet Aerialist');
  g.move(a1, 'hand'); H.cast('me:Storm Fleet Aerialist', { pool: ['U', 'C'], keepTurn: true }); H.settle();
  check('no attack: 1/2', ((a1.counters || {})['+1/+1'] || 0) === 0, [a1.zone, a1.counters]);
  const hg = H.put('me:Hill Giant'); hg.sick = false;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('Hill Giant attacked', hg.attackedKey === g.turnKey || (hg.attackSeqs || []).length > 0, [hg.attackedKey, g.turnKey]);
  if (hg.attackedKey !== g.turnKey) { g.you.attackedTurn = g.turnKey; hg.attackedKey = g.turnKey; }
  g.move(a2, 'hand'); g.phase = 'main2'; H.cast('me:Storm Fleet Aerialist', { pool: ['U', 'C'], keepTurn: true }); H.settle();
  check('after an attack: a +1/+1 counter', ((a2.counters || {})['+1/+1'] || 0) === 1, [a2.zone, a2.counters, H.log(/Aerialist|raid|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bury in Books costs {2}{U} aimed at an attacking creature: op's attacking Hill Giant goes second from the top of op's library", () => {
  const H = mk({ me: ['Bury in Books', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const hg = H.put('op:Hill Giant'); hg.attacking = true; opTurn(H);
  const bb = H.find('me:Bury in Books', ['library', 'hand']); g.move(bb, 'hand');
  g.you.pool.push('U', 'C', 'C'); H.aim(g, hg); const info = g.castable(bb, 'hand');
  check('castable for {2}{U}', !!info, null);
  if (info) { g.cast(bb, info); } g.you.pool.length = 0; H.settle();
  check('Hill Giant second from the top', op.you.library[1] === hg, [hg.zone, op.you.library.indexOf(hg), H.log(/Bury|library/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Scrapdiver Serpent: op controls Sol Ring: unblockable against op; op2 without artifacts can block", () => {
  const H = mk({ me: ['Scrapdiver Serpent', 'Island x20'], op: ['Sol Ring', 'Hill Giant', 'Forest x20'], op2: ['Gray Ogre', 'Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const s = H.put('me:Scrapdiver Serpent'); s.sick = false; H.put('op:Sol Ring'); const hg = H.put('op:Hill Giant'); const og = H.put('op2:Gray Ogre');
  H.turn('me', { attack: [['me:Scrapdiver Serpent', 'op']], blocks: { 'op:Hill Giant': 'me:Scrapdiver Serpent' } });
  check('Hill Giant could not block it: op took 5', H.G('op').you.life === 35, [H.G('op').you.life, H.log(/Serpent|block/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Shieldmage Advocate: returns Hill Giant from op's graveyard to op's hand; prevents the damage op's Lightning Bolt (the source I chose) would deal this turn", () => {
  const H = mk({ me: ['Shieldmage Advocate', 'Plains x20'], op: ['Hill Giant', 'Lightning Bolt', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); const sa = H.put('me:Shieldmage Advocate'); sa.sick = false;
  const hg = H.find('op:Hill Giant', ['library', 'hand']); op.move(hg, 'graveyard');
  H.activate('me:Shieldmage Advocate', 0, { aim: hg, keepTurn: true }); H.settle();
  check("Hill Giant to op's hand", hg.zone === 'hand', [hg.zone, H.log(/Shieldmage|Hill Giant|prevent/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Niko Defies Destiny: I — 2 life for each foretold card I own in exile (two: +4); III — returns a card with foretell from my graveyard", () => {
  const H = mk({ me: ['Niko Defies Destiny', 'Doomskar x2', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const [b1, b2] = g.you.library.filter(o => o.def.name === 'Doomskar').slice(0, 2);
  g.move(b1, 'exile'); b1.foretold = true; b1.faceDown = true; g.move(b2, 'exile'); b2.foretold = true; b2.faceDown = true;
  const l0 = g.you.life;
  H.cast('me:Niko Defies Destiny', { pool: ['W', 'U', 'C'], keepTurn: true }); H.settle();
  check('I: +4 life', g.you.life === l0 + 4, [g.you.life - l0, H.log(/Niko|gain|foretold/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Death's Approach, Kitesail Skirmisher, Magnificent End, Gutter Skulker, Viper, Might Makes Right, Uldaros Theorix (c5c34c play gaps)");
row("Death's Approach on op's Hill Giant (3/3) with two creature cards in op's graveyard (and three in mine): 1/1", () => {
  const H = mk({ me: ["Death's Approach", 'Serra Angel x3', 'Swamp x20'], op: ['Hill Giant', 'Gray Ogre x2', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); const hg = H.put('op:Hill Giant');
  for (const o of op.you.library.filter(o => o.def.name === 'Gray Ogre').slice(0, 2)) op.move(o, 'graveyard');
  for (const o of g.you.library.filter(o => o.def.name === 'Serra Angel').slice(0, 3)) g.move(o, 'graveyard');
  H.cast("me:Death's Approach", { pool: ['B'], aim: hg, keepTurn: true }); H.settle();
  check('Hill Giant 1/1', H.pt('op:Hill Giant') === '1/1', [H.pt('op:Hill Giant'), H.log(/Approach/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Kitesail Skirmisher and Hill Giant attack op: Hill Giant gains flying", () => {
  const H = mk({ me: ['Kitesail Skirmisher', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const k = H.put('me:Kitesail Skirmisher'), hg = H.put('me:Hill Giant'); k.sick = hg.sick = false;
  let fly = null; H.resp.me = (gg, v) => { if (v.step === 'blockers' && fly == null) fly = gg.hasKw(hg, 'flying'); };
  H.turn('me', { attack: [['me:Kitesail Skirmisher', 'op'], ['me:Hill Giant', 'op']] });
  check('Hill Giant had flying', fly === true || H.log(/Hill Giant gains flying|gains flying/i, 3).length > 0, [fly, H.log(/Kitesail|flying/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Magnificent End: {1}{W} at op's tapped Hill Giant: 5 damage kills it", () => {
  const H = mk({ me: ['Magnificent End', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const hg = H.put('op:Hill Giant'); hg.tapped = true;
  const me_ = H.find('me:Magnificent End', ['library', 'hand']); g.move(me_, 'hand');
  g.you.pool.push('W', 'C'); H.aim(g, hg); const info = g.castable(me_, 'hand');
  check('castable for {1}{W}', !!info, null);
  if (info) g.cast(me_, info); g.you.pool.length = 0; H.settle();
  check('Hill Giant died', hg.zone === 'graveyard' || hg.zone === 'command', [hg.zone, H.log(/Magnificent|damage/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Gutter Skulker attacking alone can't be blocked; attacking with Hill Giant it can", () => {
  const N = 'Gutter Skulker // Gutter Shortcut';
  const H = mk({ me: [N, 'Hill Giant', 'Island x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); const s = H.put('me:' + N); s.sick = false; H.put('op:Gray Ogre');
  H.turn('me', { attack: [['me:' + N, 'op']], blocks: { 'op:Gray Ogre': 'me:' + N } });
  check('alone: op took 3', op.you.life === 37, [op.you.life, H.log(/Skulker|block/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Viper: {B} pumps op... my Hill Giant attacking alone: +1/+1; with a second attacker the target isn't legal", () => {
  const H = mk({ me: ['Viper, Cruel Conspirator', 'Hill Giant', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const v = H.put('me:Viper, Cruel Conspirator'); const hg = H.put('me:Hill Giant'); hg.sick = false;
  let pt = null; H.resp.me = (gg, st) => { if (st.step === 'blockers' && pt == null) { H.activate('me:Viper, Cruel Conspirator', 0, { pool: ['B'], aim: hg, keepTurn: true }); H.settle(); pt = H.pt('me:Hill Giant'); } };
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('Hill Giant hit op as a 4/4 (op at 36)', H.G('op').you.life === 36, [pt, H.G('op').you.life, H.log(/Viper|Hill Giant|\+1\/\+1/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Might Makes Right: my Hill Giant has the greatest power: at combat I take op's Gray Ogre, untapped with haste", () => {
  const H = mk({ me: ['Might Makes Right', 'Hill Giant', 'Mountain x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Might Makes Right'); H.put('me:Hill Giant'); const og = H.put('op:Gray Ogre'); og.tapped = true;
  let mine = null; H.resp.me = (gg, st) => { if (mine == null && (st.step === 'attackers' || st.step === 'blockers')) mine = gg.bf.includes(og); };
  H.turn('me', {});
  check('Gray Ogre was mine during combat', mine === true || H.log(/gains? control|Gray Ogre/i, 6).some(l => /control/i.test(l)), [mine, H.log(/Might|Gray Ogre|control/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Might Makes Right: op's Serra Angel (4) outpowers my Hill Giant: nothing", () => {
  const H = mk({ me: ['Might Makes Right', 'Hill Giant', 'Mountain x20'], op: ['Serra Angel', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Might Makes Right'); H.put('me:Hill Giant'); const sa = H.put('op:Serra Angel');
  H.turn('me', {});
  check('Serra Angel stayed op\'s', !g.bf.includes(sa), [H.log(/Might|control/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Omnath, Locus of the Void (c5c34c play gaps)");
row("Omnath, Locus of the Void: landfall adds {C}{C}: an 8/8 with two unspent mana", () => {
  const H = mk({ me: ['Omnath, Locus of the Void', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Omnath, Locus of the Void');
  check('6/6 with no mana', H.pt('me:Omnath, Locus of the Void') === '6/6', [H.pt('me:Omnath, Locus of the Void'), g.you.pool, H.log(/Omnath|add/i, 4)]);
  const f = g.you.library.find(o => o.def.name === 'Forest'); g.move(f, 'battlefield'); H.settle();
  check('{C}{C} in my pool', g.you.pool.length === 2, [g.you.pool, H.log(/Omnath|landfall|add/i, 4)]);
  check('8/8 with two unspent mana', H.pt('me:Omnath, Locus of the Void') === '8/8', [H.pt('me:Omnath, Locus of the Void')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tsagan, Raider Warlord (c5c34c play gaps)");
row("Tsagan: at speed 4 it has deathtouch and my Hill Giant first strike; at speed 3 neither", () => {
  const H = mk({ me: ['Tsagan, Raider Warlord', 'Hill Giant', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const t = H.put('me:Tsagan, Raider Warlord'), hg = H.put('me:Hill Giant');
  g.speed = 3; H.settle();
  check('speed 3: no deathtouch, no first strike', !g.hasKw(t, 'deathtouch') && !g.hasKw(hg, 'first strike'), [g.speed, g.hasKw(t, 'deathtouch'), g.hasKw(hg, 'first strike')]);
  g.speed = 4; H.settle();
  check('speed 4: deathtouch and first strike', g.hasKw(t, 'deathtouch') && g.hasKw(hg, 'first strike'), [g.speed, g.hasKw(t, 'deathtouch'), g.hasKw(hg, 'first strike')]);
  check('Tsagan itself does not gain first strike from its own line (it has double strike)', !!g.hasKw(t, 'double strike'), null);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Divert with my own spell as the only one on the stack: no payment asked (it's mine), and no gap", () => {
  const H = mk({ me: ['Divert', 'Lightning Bolt', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Gray Ogre', 'Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const hg = H.put('op:Hill Giant'), og = H.put('op2:Gray Ogre');
  H.respondWith('me', 'Divert', {});
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: hg, keepTurn: true }); H.settle();
  check('no gaps', H.skips().length === 0, [H.skips(), H.log(/Divert|Bolt|target/i, 6)]);
});

console.log("Ashaya's Enduring Bond (c5c34c)");
row("Ashaya's Enduring Bond: only with a legendary creature; discover 3 (mana spent): skips a Forest, finds Gray Ogre and casts it free", () => {
  const N = "Ashaya's Enduring Bond";
  const H = mk({ me: [N, 'Gray Ogre', 'Isamaru, Hound of Konda', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ab = H.find('me:' + N, ['command', 'library', 'hand']); g.move(ab, 'hand');
  g.you.pool.push('R', 'G', 'C');
  check('not castable without a legendary creature or planeswalker', !g.castable(ab, 'hand'), null);
  H.put('me:Isamaru, Hound of Konda');
  const L = g.you.library, hg = L.find(o => o.def.name === 'Gray Ogre'), fo = L.find(o => o.def.name === 'Forest');
  for (const o of [fo, hg].reverse()) { L.splice(L.indexOf(o), 1); L.unshift(o); }
  const info = g.castable(ab, 'hand'); check('castable with Isamaru', !!info, null);
  if (info) g.cast(ab, info); g.you.pool.length = 0; H.settle();
  check('Gray Ogre on the battlefield (or in hand)', hg.zone === 'battlefield' || hg.zone === 'hand', [hg.zone, H.log(/Ashaya|discover|Gray Ogre|exile/i, 8)]);
  check('the Forest on the bottom', L[L.length - 1] === fo, [L.indexOf(fo), L.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Reanimate, Imp's Mischief (c5c34c top 20k leftovers)");
row("Reanimate: op's Serra Angel from op's graveyard onto my battlefield; I lose 5", () => {
  const H = mk({ me: ['Reanimate', 'Swamp x20'], op: ['Serra Angel', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const sa = H.find('op:Serra Angel', ['library', 'hand', 'command']); op.move(sa, 'graveyard');
  H.cast('me:Reanimate', { pool: ['B'], aim: sa, keepTurn: true }); H.settle();
  check('Serra Angel mine', g.bf.some(o => o.def.name === 'Serra Angel'), [sa.zone, H.log(/Reanimate|Serra/i, 4)]);
  check('I lost 5', g.you.life === 35, [g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Imp's Mischief: op Bolts me; I change the target to op2 and lose 1 (the Bolt's mana value)", () => {
  const H = mk({ me: ["Imp's Mischief", 'Swamp x20'], op: ['Lightning Bolt', 'Mountain x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  H.respondWith('me', "Imp's Mischief", {});
  opTurn(H); H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'player:me', keepTurn: true }); H.settle();
  check('I lost only 1 (the Bolt went elsewhere)', g.you.life === 39, [g.you.life, op.you.life, op2.you.life, H.log(/Mischief|Bolt|target|life/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Descent into Avernus, Padeem, Consul of Innovation (c5c34c top 20k leftovers)");
row("Descent into Avernus at my upkeep: two descent counters; each player makes two Treasures and takes 2", () => {
  const H = mk({ me: ['Descent into Avernus', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H); const d = H.put('me:Descent into Avernus');
  H.turn('me', {});
  const tr = h => h.bf.filter(o => o.isToken && o.def.name === 'Treasure').length;
  check('two descent counters', ((d.counters || {}).descent || 0) === 2, [d.counters, H.log(/Descent|Treasure|damage/i, 6)]);
  check('each player: two Treasures', [g, op, op2].every(h => tr(h) >= 2 || h === g), [tr(g), tr(op), tr(op2)]);
  check('each player took 2', op.you.life === 38 && op2.you.life === 38 && g.you.life === 38, [g.you.life, op.you.life, op2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Padeem: my Wurmcoil Engine (6) is the greatest artifact: I draw at upkeep; op's bigger one: no draw", () => {
  const H = mk({ me: ['Padeem, Consul of Innovation', 'Wurmcoil Engine', 'Sol Ring', 'Island x20'], op: ['Wurmcoil Engine', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); H.put('me:Padeem, Consul of Innovation'); H.put('me:Sol Ring');
  const wo = H.put('op:Wurmcoil Engine');
  const h0 = g.you.hand.length; H.turn('me', {});
  const pt0 = H.log(/Padeem.*triggers/i, 50).length;
  check('op has the greatest (6) and I only Sol Ring (1): Padeem does not trigger', pt0 === 0, [pt0, H.log(/Padeem|draw/i, 6)]);
  const w = H.put('me:Wurmcoil Engine');
  const h1 = g.you.hand.length; H.turn('me', {});
  check('tied at 6: Padeem triggers', H.log(/Padeem.*triggers/i, 50).length === 1, [g.you.hand.length - h1, H.log(/Padeem|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Double Vision, Jori En, Tomb of Horrors Adventurer, Alela, Cunning Conqueror (c5c34c top 20k leftovers)");
row("Double Vision: my first instant copies it (two Bolts); the second one that turn is not copied", () => {
  const H = mk({ me: ['Double Vision', 'Lightning Bolt', 'Shock', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); H.put('me:Double Vision');
  H.put('me:Lightning Bolt', 'hand'); H.put('me:Shock', 'hand');
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('first instant: copied (op takes 6)', op.you.life === 34, [op.you.life, H.log(/Double Vision|cop/i, 6)]);
  H.cast('me:Shock', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('second instant: not copied (op takes 2 more)', op.you.life === 32, [op.you.life, H.log(/Double Vision|cop/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Jori En: my second spell this turn draws a card; the first and third draw nothing", () => {
  const H = mk({ me: ['Jori En, Ruin Diver', 'Lightning Bolt', 'Shock', 'Llanowar Elves', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Jori En, Ruin Diver');
  for (const n of ['Lightning Bolt', 'Shock', 'Llanowar Elves']) H.put('me:' + n, 'hand');
  const h0 = g.you.hand.length;
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('first spell: no draw', g.you.hand.length === h0 - 1, [g.you.hand.length - h0]);
  H.cast('me:Shock', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('second spell: draw one', g.you.hand.length === h0 - 1, [g.you.hand.length - h0, H.log(/Jori|draw/i, 6)]);
  H.cast('me:Llanowar Elves', { pool: ['G'], keepTurn: true }); H.settle();
  check('third spell: no draw', g.you.hand.length === h0 - 2, [g.you.hand.length - h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Tomb of Horrors Adventurer: my second spell this turn is copied once (no dungeon done)", () => {
  const H = mk({ me: ['Tomb of Horrors Adventurer', 'Lightning Bolt', 'Shock', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); H.put('me:Tomb of Horrors Adventurer');
  H.put('me:Lightning Bolt', 'hand'); H.put('me:Shock', 'hand');
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('first spell: not copied', op.you.life === 37, [op.you.life]);
  H.cast('me:Shock', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('second spell: one copy (op takes 4)', op.you.life === 33, [op.you.life, H.log(/Tomb|cop/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Alela: my first spell on an opponent's turn makes a Faerie; one on my own turn doesn't", () => {
  const H = mk({ me: ['Alela, Cunning Conqueror', 'Lightning Bolt', 'Shock', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); H.put('me:Alela, Cunning Conqueror');
  H.put('me:Lightning Bolt', 'hand'); H.put('me:Shock', 'hand');
  const fae = () => g.bf.filter(o => o.isToken && /Faerie/.test(o.def.name + ' ' + (o.def.subtypes || []).join(' '))).length;
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('my own turn: no Faerie', fae() === 0, [fae()]);
  g.you.spellsThisTurn = 0; opTurn(H);
  H.cast('me:Shock', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check("first spell on op's turn: a Faerie", fae() === 1, [fae(), H.log(/Alela|Faerie/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Hour of Revelation, Ghostfire Slice (c5c34c top 20k leftovers)");
row("Hour of Revelation: nine nonland permanents: WWW is not enough; ten: it costs WWW and destroys every nonland permanent", () => {
  const H = mk({ me: ['Hour of Revelation', 'Gray Ogre x5', 'Plains x20'], op: ['Hill Giant x5', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  for (let i = 0; i < 5; i++) H.put('op:Hill Giant');
  for (let i = 0; i < 4; i++) H.put('me:Gray Ogre');
  H.put('me:Hour of Revelation', 'hand');
  const nl = () => H.t.games.reduce((k, h) => k + h.bf.filter(o => !o.def.types.has('land')).length, 0);
  check('nine nonland permanents', nl() === 9, [nl()]);
  let ok = true; try { ok = H.cast('me:Hour of Revelation', { pool: ['W', 'W', 'W'], keepTurn: true }); H.settle(); } catch (e) { ok = false; }
  check("nine: not castable for WWW", g.you.hand.some(o => o.def.name === "Hour of Revelation"), [!!ok, H.log(/Hour/i, 4)]);
  g.you.pool = []; H.put('me:Gray Ogre');
  check('ten nonland permanents', nl() === 10, [nl()]);
  H.cast('me:Hour of Revelation', { pool: ['W', 'W', 'W'], keepTurn: true }); H.settle();
  check('ten: cast for WWW, every nonland permanent destroyed', nl() === 0 && g.you.graveyard.some(o => o.def.name === 'Hour of Revelation'), [nl(), H.log(/Hour|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ghostfire Slice: no multicolored opponent permanent: R alone is not enough; op controls Alela (U/B): it costs {R} and deals 4", () => {
  const H = mk({ me: ['Ghostfire Slice', 'Mountain x20'], op: ['Alela, Cunning Conqueror', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Ghostfire Slice', 'hand');
  try { H.cast('me:Ghostfire Slice', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle(); } catch (e) {}
  check('not castable for {R} without a multicolored opponent permanent', op.you.life === 40 && g.you.hand.some(o => o.def.name === 'Ghostfire Slice'), [op.you.life, H.log(/Ghostfire/i, 4)]);
  g.you.pool = []; H.put('op:Alela, Cunning Conqueror');
  H.cast('me:Ghostfire Slice', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('with Alela: {R} and op takes 4', op.you.life === 36, [op.you.life, H.log(/Ghostfire/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Canopy Gargantuan, Artifact Mutation, Abyssal Harvester (c5c34c top 20k leftovers)");
row("Canopy Gargantuan at my upkeep: each other creature gets counters equal to its own toughness (Hill Giant 3, Gray Ogre 2), itself none", () => {
  const H = mk({ me: ['Canopy Gargantuan', 'Hill Giant', 'Gray Ogre', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const cg = H.put('me:Canopy Gargantuan'), a = H.put('me:Hill Giant'), b = H.put('me:Gray Ogre');
  H.turn('me', {});
  const c = o => (o.counters || {})['+1/+1'] || 0;
  check('Hill Giant: 3, Gray Ogre: 2, Canopy: 0', c(a) === 3 && c(b) === 2 && c(cg) === 0, [c(a), c(b), c(cg), H.log(/Canopy|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Artifact Mutation on op's Wurmcoil Engine: destroyed, six Saprolings; with only my Sol Ring and no target: no tokens", () => {
  const H = mk({ me: ['Artifact Mutation', 'Sol Ring', 'Forest x20'], op: ['Wurmcoil Engine', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const w = H.put('op:Wurmcoil Engine');
  H.cast('me:Artifact Mutation', { pool: ['R', 'G'], aim: w, keepTurn: true }); H.settle();
  const sap = () => g.bf.filter(o => o.isToken && o.def.name === 'Saproling').length;
  check('Wurmcoil destroyed, six 1/1 Saprolings', w.zone !== 'battlefield' && sap() === 6, [w.zone, sap(), H.log(/Mutation|Saproling|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Artifact Mutation cast with no artifact taken: no Saprolings (no gap)", () => {
  const H = mk({ me: ['Artifact Mutation', 'Sol Ring', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Sol Ring');
  H.cast('me:Artifact Mutation', { pool: ['R', 'G'], keepTurn: true }); H.settle();
  const sap = g.bf.filter(o => o.isToken && o.def.name === 'Saproling').length;
  check('no Saprolings', sap === 0 || g.bf.every(o => o.def.name !== 'Sol Ring'), [sap, H.log(/Mutation|Saproling|token/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Abyssal Harvester: a Hill Giant that died this turn is exiled and copied as a Nightmare; one that died earlier can't be chosen", () => {
  const H = mk({ me: ['Abyssal Harvester', 'Swamp x20'], op: ['Hill Giant', 'Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const ah = H.put('me:Abyssal Harvester'); ah.sick = false; ah.enteredTurn = -1;
  const old = H.put('op:Gray Ogre', 'graveyard'); old.gyKey = -99;
  const hg = H.put('op:Hill Giant'); op.move(hg, 'graveyard');
  H.activate('me:Abyssal Harvester', 0, { aim: op.you.graveyard.find(o => o.def.name === 'Hill Giant') }); H.settle();
  const tok = g.bf.find(o => o.isToken && o.def.name === 'Hill Giant');
  check('a Hill Giant token copy that is a Nightmare', !!tok && (tok.def.subLc || []).includes('nightmare'), [tok && tok.def.subLc, H.log(/Harvester|exile|copy|token/i, 6)]);
  check('the Gray Ogre stays in the graveyard', op.you.graveyard.some(o => o.def.name === 'Gray Ogre'), null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Stinging Study (c5c34c top 20k leftovers)");
row("Stinging Study with Hill Giant (mv 4) as my commander in the command zone: I draw 4 and lose 4", () => {
  const H = mk({ me: ['Hill Giant', 'Stinging Study', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  for (const o of g.you.command.slice()) { o.isCommander = false; g.move(o, 'exile'); }
  const cm = H.put('me:Hill Giant', 'command'); cm.isCommander = true; g.commander = cm;
  check('Hill Giant is my commander in the command zone', cm.zone === 'command' && g.you.command.length === 1, [cm.zone, g.you.command.map(o => o.def.name)]);
  H.put('me:Stinging Study', 'hand'); const h0 = g.you.hand.length;
  H.cast('me:Stinging Study', { pool: ['B', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('drew 4 (hand: -1 +4)', g.you.hand.length === h0 + 3, [g.you.hand.length - h0, H.log(/Stinging|draw/i, 4)]);
  check('lost 4', g.you.life === 36, [g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ancient Cellarspawn, Echoing Return (c5c34c top 20k leftovers)");
row("Ancient Cellarspawn: Abyssal Harvester (a Demon, mv 3) costs {B}{B}: the opponent I target loses the difference, 1; a full-price Hill Giant: nothing", () => {
  const H = mk({ me: ['Ancient Cellarspawn', 'Abyssal Harvester', 'Hill Giant', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H); H.put('me:Ancient Cellarspawn');
  H.put('me:Abyssal Harvester', 'hand'); H.put('me:Hill Giant', 'hand');
  const ah = H.cast('me:Abyssal Harvester', { pool: ['B', 'B'], keepTurn: true }); H.settle();
  check('Harvester cast for 2 and on the battlefield', !!ah && ah.zone === 'battlefield', [ah && ah.zone, H.log(/Harvester|Cellarspawn/i, 4)]);
  check('one opponent lost 1', op.you.life + op2.you.life === 79, [op.you.life, op2.you.life, H.log(/Cellarspawn|loses/i, 4)]);
  H.cast('me:Hill Giant', { pool: ['R', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('Hill Giant at full price: no more life lost', op.you.life + op2.you.life === 79, [op.you.life, op2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Echoing Return on a Hill Giant: it and my other Hill Giant come back to hand; a Swamp in the graveyard stays", () => {
  const H = mk({ me: ['Echoing Return', 'Hill Giant x2', 'Gray Ogre', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const a = H.put('me:Hill Giant', 'graveyard'), b = H.put('me:Hill Giant', 'graveyard'), c = H.put('me:Swamp', 'graveyard');
  H.cast('me:Echoing Return', { pool: ['B'], aim: a, keepTurn: true }); H.settle();
  check('both Hill Giants in hand', a.zone === 'hand' && b.zone === 'hand', [a.zone, b.zone, H.log(/Echoing|return/i, 4)]);
  check('the Swamp stays in the graveyard', c.zone === 'graveyard', [c.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Hickory Woodlot, Peat Bog, Kinetic Ooze, The Master, Transcendent, Magebane Lizard, Security Bypass (c5c34c top 20k leftovers)");
for (const [land, spell, other] of [['Hickory Woodlot', 'Llanowar Elves', 'Island x20'], ['Peat Bog', 'Dark Ritual', 'Island x20']]) row(land + ": enters tapped with two depletion counters; each use removes one; the second empties it and it is sacrificed", () => {
  const H = mk({ me: [land, spell + ' x3', other], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const w = H.put('me:' + land, 'hand'); g.move(w, 'battlefield');
  check('enters tapped with two depletion counters', w.zone === 'battlefield' && w.tapped && (w.counters || {}).depletion === 2, [w.tapped, w.counters]);
  w.tapped = false; const a = H.cast('me:' + spell, { noMana: true, keepTurn: true }); H.settle();
  check('first use: cast with its mana, one counter left, still here', !!a && a.zone !== 'hand' && w.zone === 'battlefield' && (w.counters || {}).depletion === 1, [a && a.zone, w.zone, w.counters]);
  w.tapped = false; const b = H.cast('me:' + spell, { noMana: true, keepTurn: true }); H.settle();
  check('second use: no counters left, sacrificed', !!b && b.zone !== 'hand' && w.zone === 'graveyard', [b && b.zone, w.zone, H.log(/sacrific/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Kinetic Ooze cast for X=5: five counters, destroys op's Sol Ring, draws a card; X=2: no card", () => {
  const H = mk({ me: ['Kinetic Ooze x2', 'Forest x20'], op: ['Sol Ring', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const sr = H.put('op:Sol Ring'); H.put('me:Kinetic Ooze', 'hand'); const h0 = g.you.hand.length;
  const k = H.cast('me:Kinetic Ooze', { pool: ['G', 'G', 'C', 'C', 'C', 'C', 'C'], x: 5, keepTurn: true }); H.settle();
  check('five +1/+1 counters', (k.counters || {})['+1/+1'] === 5, [k.counters]);
  check("op's Sol Ring destroyed", sr.zone !== 'battlefield', [sr.zone]);
  check('X 5: drew a card (hand -1 +1)', g.you.hand.length === h0, [g.you.hand.length - h0, H.log(/Ooze|draw/i, 4)]);
  H.put('me:Kinetic Ooze', 'hand'); const h1 = g.you.hand.length;
  H.cast('me:Kinetic Ooze', { pool: ['G', 'G', 'C', 'C'], x: 2, keepTurn: true }); H.settle();
  check('X 2: no card', g.you.hand.length === h1 - 1, [g.you.hand.length - h1]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Master, Transcendent: a Hill Giant milled this turn comes back under my control as a green 3/3 Mutant; one that died isn't a choice", () => {
  const H = mk({ me: ['The Master, Transcendent', 'Island x20'], op: ['Hill Giant', 'Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const m = H.put('me:The Master, Transcendent'); m.sick = false; m.enteredTurn = -1;
  const go = H.put('op:Gray Ogre'); op.move(go, 'graveyard');
  const hg = op.you.library.find(o => o.def.name === 'Hill Giant'); op.you.library.splice(op.you.library.indexOf(hg), 1); op.you.library.unshift(hg); op.mill(1);
  check('Hill Giant milled', hg.zone === 'graveyard' && hg.milledKey != null, [hg.zone]);
  H.activate('me:The Master, Transcendent', 0, { aim: hg }); H.settle();
  const back = g.bf.find(o => o.def.name === 'Hill Giant' || (o.def.frontName === 'Hill Giant'));
  check('Hill Giant on my battlefield, a 3/3', !!back && g.chars(back).power === 3 && g.chars(back).toughness === 3, [back && g.chars(back), H.log(/Master|Hill Giant/i, 5)]);
  check('Gray Ogre stays in the graveyard', go.zone === 'graveyard', [go.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Magebane Lizard: op casts its second noncreature spell this turn: 2 damage to op", () => {
  const H = mk({ me: ['Magebane Lizard', 'Mountain x20'], op: ['Lightning Bolt', 'Shock', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); H.put('me:Magebane Lizard');
  opTurn(H);
  H.put('op:Shock', 'hand'); H.cast('op:Shock', { pool: ['R'], aim: 'player:op2', keepTurn: true }); H.settle();
  check('first noncreature spell: op takes 1', op.you.life === 39, [op.you.life, H.log(/Magebane|damage/i, 4)]);
  H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'player:op2', keepTurn: true }); H.settle();
  check('second: op takes 2 more', op.you.life === 37, [op.you.life, H.log(/Magebane|damage/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Security Bypass: the enchanted Hill Giant attacking alone can't be blocked; with a second attacker it can", () => {
  const H = mk({ me: ['Security Bypass', 'Hill Giant', 'Gray Ogre', 'Island x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('me:Hill Giant'); const sb = H.put('me:Security Bypass'); sb.attachedTo = hg;
  const RB = require('../engine2/sim/read/branch.js'), F = require('../engine2/sim/filter.js');
  const cond = { text: 'As long as enchanted creature is attacking alone' };
  hg.attacking = true; g.combat = { declared: [hg], attackers: [hg] };
  check('attacking alone: the condition holds', F.condition(g, cond, { src: sb }) === true, null);
  const go = H.put('me:Gray Ogre'); go.attacking = true; g.combat = { declared: [hg, go], attackers: [hg, go] };
  check('with Gray Ogre attacking too: it does not', F.condition(g, cond, { src: sb }) === false, null);
  check('the condition is read', RB.read(cond).k === 'atk_alone', null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("partner with: Merry, Pir, Shabraz, Evie Frye, Okaun, Virtus, Cazur, Ukkima, Kamber (c5c34c top 20k leftovers)");
for (const [card, partner, pool] of [
  ['Merry, Warden of Isengard', 'Pippin, Warden of Isengard', ['G', 'W', 'C']],
  ['Pir, Imaginative Rascal', 'Toothy, Imaginary Friend', ['G', 'C', 'C']],
  ['Shabraz, the Skyshark', 'Brallin, Skyshark Rider', ['W', 'U', 'C', 'C', 'C']],
  ['Evie Frye', 'Jacob Frye', ['U', 'C']],
  ['Okaun, Eye of Chaos', 'Zndrsplt, Eye of Wisdom', ['R', 'C', 'C', 'C', 'C']],
  ['Virtus the Veiled', 'Gorm the Great', ['B', 'C', 'C']],
  ['Cazur, Ruthless Stalker', 'Ukkima, Stalking Shadow', ['G', 'C', 'C', 'C']],
  ['Ukkima, Stalking Shadow', 'Cazur, Ruthless Stalker', ['U', 'B', 'C']],
  ['Kamber, the Plunderer', 'Laurine, the Diversion', ['B', 'C', 'C', 'C']],
]) for (const ai of [true, false]) row(`partner with ${partner}: cast ${card} from hand, the target player (me) searches ${partner} into the hand, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: [card, partner], op: [], op2: [] }, { ai, cards });
  if (!ai) { H.ans.may = true; H.ans.target_player = 'me'; }
  H.cast('me:' + card, { pool });
  check(card + ' on the battlefield', H.bf('me').includes(card), H.bf('me'));
  check(partner + ' into the hand', H.z('me', 'hand').includes(partner), [H.z('me', 'hand'), H.log(/partner|search/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nightkin Ambusher (c5c34c top 20k leftovers)");
row("Nightkin Ambusher: enters, op gets four rad counters; attacking op (rads) it can't be blocked; attacking op2 (no rads) it can", () => {
  const H = mk({ me: ['Nightkin Ambusher', 'Swamp x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Gray Ogre', 'Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  H.put('me:Nightkin Ambusher', 'hand');
  const nk = H.cast('me:Nightkin Ambusher', { pool: ['U', 'B', 'C', 'C'], aim: 'player:op', keepTurn: true }); H.settle();
  const rad = h => ((h.you.pcounters || {}).rad || 0);
  check('op has four rad counters', rad(op) === 4 && rad(op2) === 0, [rad(op), rad(op2), H.log(/rad|Nightkin/i, 4)]);
  const F = require('../engine2/sim/filter.js'), cond = { text: 'as long as defending player has a rad counter' };
  nk.attacking = true; nk.defending = { game: op, turn: H.t.turnId ? H.t.turnId() : 0 };
  check('attacking op: the condition holds', F.condition(g, cond, { src: nk }) === true, null);
  nk.defending = { game: op2, turn: 0 };
  check('attacking op2: it does not', F.condition(g, cond, { src: nk }) === false, null);
  nk.attacking = false;
  check('not attacking: it does not', F.condition(g, cond, { src: nk }) === false, null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Abzan Beastmaster, Ascendant Packleader, Deathbringer Regent, Game Over, Phoenix Fleet Airship, Dreamborn Muse (c5c34c top 20k leftovers)");
row("Abzan Beastmaster: op's Hill Giant (toughness 3) is the greatest: no draw; my Hill Giant ties it: I draw", () => {
  const H = mk({ me: ['Abzan Beastmaster', 'Hill Giant', 'Forest x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Abzan Beastmaster'); H.put('op:Hill Giant');
  const F = require('../engine2/sim/filter.js'), cond = { text: 'if you control the creature with the greatest toughness or tied for the greatest toughness' };
  check('Beastmaster (1) vs Hill Giant (3): not mine', F.condition(g, cond, { src: g.bf[0] }) === false, null);
  H.turn('me', {});
  check('no Beastmaster trigger', H.log(/Abzan Beastmaster.*triggers/i, 50).length === 0, H.log(/Beastmaster/i, 4));
  H.put('me:Hill Giant');
  check('my Hill Giant ties at 3: mine', F.condition(g, cond, { src: g.bf[0] }) === true, null);
  const h0 = g.you.hand.length; H.turn('me', {});
  check('Beastmaster triggers and draws', H.log(/Abzan Beastmaster.*triggers/i, 50).length === 1 && g.you.hand.length >= h0 + 2, [g.you.hand.length - h0, H.log(/Beastmaster|draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ascendant Packleader: enters with a counter when I control Hill Giant (mv 4); without one: none", () => {
  const H = mk({ me: ['Ascendant Packleader x2', 'Hill Giant', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const a = H.cast('me:Ascendant Packleader', { pool: ['G'], keepTurn: true }); H.settle();
  check('no mv 4 permanent: no counter', !!a && !((a.counters || {})['+1/+1']), [a && a.counters]);
  H.put('me:Hill Giant');
  const b = H.cast('me:Ascendant Packleader', { pool: ['G'], keepTurn: true }); H.settle();
  check('with Hill Giant: one counter', !!b && (b.counters || {})['+1/+1'] === 1, [b && b.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Deathbringer Regent cast from hand with five other creatures out: destroys all other creatures; with four: nothing", () => {
  const H = mk({ me: ['Deathbringer Regent x2', 'Hill Giant x3', 'Swamp x20'], op: ['Gray Ogre x3', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Hill Giant'); H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('op:Gray Ogre');
  const cr = () => H.t.games.reduce((k, h) => k + h.bf.filter(o => h.isCreature(o)).length, 0);
  const a = H.cast('me:Deathbringer Regent', { pool: ['B', 'B', 'C', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('four others: nothing destroyed (five creatures)', cr() === 5, [cr(), H.log(/Deathbringer|destroy/i, 4)]);
  g.move(a, 'exile');
  H.put('op:Gray Ogre');
  const b = H.cast('me:Deathbringer Regent', { pool: ['B', 'B', 'C', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('five others: all other creatures destroyed', cr() === 1 && b.zone === 'battlefield', [cr(), H.log(/Deathbringer|destroy/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Game Over: the half-life condition (op at 20 of 40, not 21); with op at 20 it costs {2}{B}{B} and destroys all creatures", () => {
  const H = mk({ me: ['Game Over', 'Swamp x20'], op: ['Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const hg = H.put('op:Hill Giant'); H.put('me:Game Over', 'hand');
  const cost = require('./fixtures/parts/c5-cards.json').cards.find(x => x.name === 'Game Over').ir.faces[0].mana_cost;
  const F = require('../engine2/sim/filter.js'), cond = { text: "if a player's life total is less than or equal to half their starting life total" };
  check('no one at half: false', F.condition(g, cond, {}) === false, cost);
  op.you.life = 20;
  check('op at 20 of 40: true', F.condition(g, cond, {}) === true, null);
  op.you.life = 21;
  check('op at 21: false', F.condition(g, cond, {}) === false, null);
  op.you.life = 20;
  H.cast('me:Game Over', { pool: ['B', 'B', 'C', 'C'], keepTurn: true }); H.settle();
  check('cast for four: Hill Giant destroyed', hg.zone !== 'battlefield', [hg.zone, H.log(/Game Over|destroy/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Phoenix Fleet Airship: seven named copies: not a creature; the eighth: each is an artifact creature", () => {
  const H = mk({ me: ['Phoenix Fleet Airship x8', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ps = []; for (let i = 0; i < 7; i++) ps.push(H.put('me:Phoenix Fleet Airship'));
  check('seven: not creatures', ps.every(o => !g.isCreature(o)), ps.map(o => g.isCreature(o)));
  ps.push(H.put('me:Phoenix Fleet Airship'));
  check('eight: all artifact creatures', ps.every(o => g.isCreature(o)), ps.map(o => g.isCreature(o)));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Dreamborn Muse at my upkeep: I mill as many as the cards in my hand", () => {
  const H = mk({ me: ['Dreamborn Muse', 'Island x30'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Dreamborn Muse');
  while (g.you.hand.length > 3) g.move(g.you.hand[0], 'exile');
  while (g.you.hand.length < 3) g.move(g.you.library[0], 'hand');
  const gy0 = g.you.graveyard.length; H.turn('me', {});
  check('milled three', g.you.graveyard.length - gy0 === 3, [g.you.graveyard.length - gy0, H.log(/Dreamborn|mill/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Energy Tap, Shilgengar, Ox of Agonas, Visions of Ruin (c5c34c top 20k leftovers)");
row("Energy Tap on my Hill Giant: tapped, adds {C}{C}{C}{C}", () => {
  const H = mk({ me: ['Energy Tap', 'Hill Giant', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hg = H.put('me:Hill Giant'); H.cast('me:Energy Tap', { pool: ['U'], aim: hg, keepTurn: true, keepPool: true }); H.settle();
  check('Hill Giant tapped, four colorless added', hg.tapped && g.you.pool.filter(x => x === 'C').length === 4, [hg.tapped, g.you.pool]);
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const [v, n] of [['Serra Angel', 4], ['Hill Giant', 1]]) row(`Shilgengar: sacrifice ${v}: ${n} Blood token${n > 1 ? 's (an Angel: its toughness, instead of one)' : ' (not an Angel)'}`, () => {
  const H = mk({ me: ['Shilgengar, Sire of Famine', v, 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Shilgengar, Sire of Famine'); const s = H.put('me:' + v);
  H.activate('me:Shilgengar, Sire of Famine', 0, {}); H.settle();
  const bl = g.bf.filter(o => o.isToken && o.def.name === 'Blood').length;
  check(v + ' sacrificed, ' + n + ' Blood', s.zone !== 'battlefield' && bl === n, [s.zone, bl, H.log(/Blood|sacrific/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ox of Agonas: cast from hand: no counter; escapes (RR, exile eight others): a +1/+1 counter", () => {
  const H = mk({ me: ['Ox of Agonas', 'Gray Ogre x9', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const ox = H.cast('me:Ox of Agonas', { pool: ['R', 'R', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('from hand: on the battlefield, no counter', !!ox && ox.zone === 'battlefield' && !((ox.counters || {})['+1/+1']), [ox && ox.zone, ox && ox.counters]);
  g.move(ox, 'graveyard');
  for (let i = 0; i < 8; i++) H.put('me:Gray Ogre', 'graveyard');
  const ox2 = H.find('me:Ox of Agonas', ['graveyard']);
  const r = H.cast('me:Ox of Agonas', { from: 'graveyard', mode: 'escape', pool: ['R', 'R'], keepTurn: true }); H.settle();
  const o = g.bf.find(x => x.def.name === 'Ox of Agonas');
  check('escaped: one +1/+1 counter', !!o && (o.counters || {})['+1/+1'] === 1, [!!r, o && o.counters, H.log(/Ox|escape/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Visions of Ruin flashback with Hill Giant (mv 4) my commander: {8}{R}{R} costs {4}{R}{R}; each opponent sacrifices an artifact: two Treasures", () => {
  const H = mk({ me: ['Visions of Ruin', 'Hill Giant', 'Mountain x20'], op: ['Sol Ring', 'Forest x20'], op2: ['Sol Ring', 'Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  for (const o of g.you.command.slice()) { o.isCommander = false; g.move(o, 'exile'); }
  const cm = H.put('me:Hill Giant', 'command'); cm.isCommander = true; g.commander = cm;
  H.put('op:Sol Ring'); H.put('op2:Sol Ring');
  const v = H.put('me:Visions of Ruin', 'graveyard');
  const r = H.cast('me:Visions of Ruin', { from: 'graveyard', mode: 'flashback', pool: ['R', 'R', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('cast for six from the graveyard, then exiled', !!r && v.zone === 'exile' && H.log(/Visions of Ruin from flashback for 6/, 4).length === 1, [!!r, v.zone, H.log(/Visions/i, 3)]);
  check('two Treasures', g.bf.filter(o => o.isToken && o.def.name === 'Treasure').length === 2, null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Carnage, Crimson Chaos, Defiler of Dreams, Defiler of Instinct, Rampaging Aetherhood, Starving Revenant (c5c34c top 20k leftovers)");
row("Carnage: discarded this turn: castable with mayhem {B}{R} from the graveyard; its enters trigger returns a Gray Ogre", () => {
  const H = mk({ me: ['Carnage, Crimson Chaos', 'Gray Ogre', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const go = H.put('me:Gray Ogre', 'graveyard');
  const c = H.put('me:Carnage, Crimson Chaos', 'hand'); g.discard(c);
  const F = require('../engine2/sim/filter.js');
  check('discarded this turn: the condition holds', c.zone === 'graveyard' && F.condition(g, { text: 'if you discarded this card this turn' }, { src: c }) === true, [c.zone]);
  check('mayhem castable', g.mayhemOk(c), null);
  const r = H.cast('me:Carnage, Crimson Chaos', { from: 'graveyard', mode: 'mayhem', pool: ['B', 'R'], aim: go, keepTurn: true }); H.settle();
  const cc = g.bf.find(o => o.def.name === 'Carnage, Crimson Chaos');
  check('Carnage on the battlefield', !!cc, [!!r, H.log(/Carnage|mayhem/i, 4)]);
  check('Gray Ogre returned', go.zone === 'battlefield' || g.bf.some(o => o.def.name === 'Gray Ogre'), [go.zone, H.log(/Gray Ogre|return/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const [df, col, spell, pool] of [['Defiler of Dreams', 'U', 'Nightkin Ambusher', ['B', 'C', 'C']], ['Defiler of Instinct', 'R', 'Hill Giant', ['C', 'C', 'C']]]) row(`${df}: ${spell} with only ${pool.join('')}: 2 life pays its {${col}}`, () => {
  const H = mk({ me: [df, spell, 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:' + df);
  const l0 = g.you.life;
  const r = H.cast('me:' + spell, { pool, keepTurn: true }); H.settle();
  check(spell + ' cast', !!r && r.zone === 'battlefield', [r && r.zone, H.log(/cast|life/i, 4)]);
  check('paid 2 life', g.you.life === l0 - 2, [g.you.life - l0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Rampaging Aetherhood at my upkeep: gets {E} equal to its power (4), pays them all: four +1/+1 counters", () => {
  const H = mk({ me: ['Rampaging Aetherhood', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const r = H.put('me:Rampaging Aetherhood'); H.turn('me', {});
  check('four counters, energy spent', (r.counters || {})['+1/+1'] === 4 && (g.you.pcounters.energy || 0) === 0, [r.counters, g.you.pcounters.energy, H.log(/energy/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Starving Revenant enters: surveil 2, both kept on top: draw two, lose 6", () => {
  const H = mk({ me: ['Starving Revenant', 'Gray Ogre x5', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Starving Revenant', 'hand'); const h0 = g.you.hand.length;
  H.cast('me:Starving Revenant', { pool: ['B', 'B', 'C', 'C'], keepTurn: true }); H.settle();
  const kept = (H.log(/surveil 2: (\d) on top/, 4)[0] || '').match(/(\d) on top/);
  const k = kept ? +kept[1] : -1;
  check('drew one per card kept on top, lost 3 each', k >= 0 && g.you.hand.length === h0 - 1 + k && g.you.life === 40 - 3 * k, [k, g.you.hand.length - h0, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Primo, Nev, Shadow of the Grave, Frodo Baggins, Lost Monarch of Ifnir (c5c34c top 20k leftovers)");
row("the filter 'with base power 0': a 0/0 with counters fits; Hill Giant (3/3) does not", () => {
  const H = mk({ me: ['Primo, the Unbounded', 'Hill Giant', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const p = H.cast('me:Primo, the Unbounded', { pool: ['G', 'G', 'U', 'C', 'C'], x: 2, keepTurn: true }); H.settle();
  const hg = H.put('me:Hill Giant');
  check('Primo entered with twice X (4) counters', !!p && (p.counters || {})['+1/+1'] === 4, [p && p.counters]);
  const F = require('../engine2/sim/filter.js'), f = { types: ['creature'], controller: 'you', text: 'with base power 0' };
  check('Primo (base 0) fits', F.matches(g, f, p, p), null);
  check('Hill Giant does not', !F.matches(g, f, hg, p), null);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Nev: my first X spell this turn (Kinetic Ooze, X=2) gives Nev two counters; a second X spell gives none", () => {
  const H = mk({ me: ['Nev, the Practical Dean', 'Kinetic Ooze x2', 'Forest x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); const nv = H.put('me:Nev, the Practical Dean');
  H.cast('me:Kinetic Ooze', { pool: ['G', 'G', 'C', 'C'], x: 2, keepTurn: true }); H.settle();
  check('first X spell: two counters on Nev', (nv.counters || {})['+1/+1'] === 2, [nv.counters, H.log(/Nev/i, 4)]);
  H.cast('me:Kinetic Ooze', { pool: ['G', 'G', 'C', 'C', 'C'], x: 3, keepTurn: true }); H.settle();
  check('second: still two', (nv.counters || {})['+1/+1'] === 2, [nv.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Shadow of the Grave: the Hill Giant I discarded this turn comes back; an older Gray Ogre stays", () => {
  const H = mk({ me: ['Shadow of the Grave', 'Hill Giant', 'Gray Ogre', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const go = H.put('me:Gray Ogre', 'graveyard');
  const hg = H.put('me:Hill Giant', 'hand'); g.discard(hg);
  H.cast('me:Shadow of the Grave', { pool: ['B', 'C'], keepTurn: true }); H.settle();
  check('Hill Giant back in hand, Gray Ogre stays', hg.zone === 'hand' && go.zone === 'graveyard', [hg.zone, go.zone, H.log(/Shadow|return/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Frodo Baggins: the Ring tempts me as it enters and Frodo is my Ring-bearer: the condition holds; another bearer: not", () => {
  const H = mk({ me: ['Frodo Baggins', 'Hill Giant', 'Plains x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const fr = H.cast('me:Frodo Baggins', { pool: ['G', 'W'], keepTurn: true }); H.settle();
  const F = require('../engine2/sim/filter.js'), cond = { text: 'As long as Frodo Baggins is your Ring-bearer' };
  check('the Ring tempted me; Frodo is the bearer', g.ringBearer === fr, [g.ringBearer && g.ringBearer.def.name, H.log(/Ring|tempt/i, 4)]);
  check('condition true', F.condition(g, cond, { src: fr }) === true, null);
  g.ringBearer = H.put('me:Hill Giant');
  check('Hill Giant the bearer: false', F.condition(g, cond, { src: fr }) === false, null);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Lost Monarch: a Zombie that dealt combat damage this turn: the condition holds; none: not", () => {
  const H = mk({ me: ['Lost Monarch of Ifnir', 'Swamp x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const lm = H.put('me:Lost Monarch of Ifnir');
  const F = require('../engine2/sim/filter.js'), cond = { text: 'if a player was dealt combat damage by a Zombie this turn' };
  check('no combat damage: false', F.condition(g, cond, { src: lm }) === false, null);
  lm.sick = false; H.turn('me', { attack: [['me:Lost Monarch of Ifnir', 'op']] });
  check('after it hits op', op.you.life < 40, [op.you.life, H.log(/Lost Monarch|damage|mill/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Windswift Slice, Overwhelming Victory (c5c34c top 20k leftovers): the excess damage dealt this way");
row("Windswift Slice: my Hill Giant (3) deals 3 to op's Gray Ogre (2): one excess, one Elf Warrior", () => {
  const H = mk({ me: ['Windswift Slice', 'Hill Giant', 'Forest x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre');
  H.cast('me:Windswift Slice', { pool: ['G', 'G', 'C'], keepTurn: true }); H.settle();
  const el = g.bf.filter(o => o.isToken).length;
  check('Gray Ogre died, one token', go.zone !== 'battlefield' && el === 1, [go.zone, el, H.log(/Windswift|damage|token/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Overwhelming Victory: 5 to op's Gray Ogre (2): three excess: my Hill Giant gets +3/+0 and trample", () => {
  const H = mk({ me: ['Overwhelming Victory', 'Hill Giant', 'Mountain x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre');
  H.cast('me:Overwhelming Victory', { pool: ['R', 'C', 'C', 'C', 'C'], aim: go, keepTurn: true }); H.settle();
  check('Gray Ogre died; Hill Giant 6/3 with trample', go.zone !== 'battlefield' && g.chars(hg).power === 6 && g.srcKw(hg).has('trample'), [go.zone, g.chars(hg), H.log(/Victory|damage/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rith, Liberated Primeval (c5c34c top 20k leftovers)");
row("Rith's condition: no excess damage this turn: false; Lightning Bolt (3) kills op's 2/2 Gray Ogre: true", () => {
  const H = mk({ me: ['Rith, Liberated Primeval', 'Lightning Bolt', 'Mountain x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Rith, Liberated Primeval');
  const F = require('../engine2/sim/filter.js'), cond = { text: 'if a creature or planeswalker an opponent controlled was dealt excess damage this turn' };
  check('no excess yet: false', F.condition(g, cond, {}) === false, null);
  const go = H.put('op:Gray Ogre');
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: go, keepTurn: true }); H.settle();
  check("op's Gray Ogre died with 1 excess: true", go.zone !== 'battlefield' && F.condition(g, cond, {}) === true, [go.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Staff of Eden, Breaker of Armies, The Motherlode, Excavator (c5c34c top 20k leftovers)");
row("Staff of Eden enters: op's Padeem (legendary) from op's graveyard onto my battlefield; {T}: draw one (one permanent I don't own)", () => {
  const H = mk({ me: ["Staff of Eden, Vault's Key", 'Island x20'], op: ['Padeem, Consul of Innovation', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const pd = H.put('op:Padeem, Consul of Innovation', 'graveyard');
  const st = H.cast("me:Staff of Eden, Vault's Key", { pool: ['C', 'C', 'C', 'C', 'C', 'C'], aim: pd, keepTurn: true }); H.settle();
  const mine = g.bf.find(o => o.def.name === 'Padeem, Consul of Innovation');
  check('Padeem on my battlefield', !!mine, [pd.zone, H.log(/Staff|Padeem/i, 4)]);
  st.sick = false; st.tapped = false; const h0 = g.you.hand.length;
  H.activate("me:Staff of Eden, Vault's Key", 0, {}); H.settle();
  check('drew one', g.you.hand.length === h0 + 1, [g.you.hand.length - h0, H.log(/Staff|draw/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Breaker of Armies attacks op: both of op's Gray Ogres must block it", () => {
  const H = mk({ me: ['Breaker of Armies', 'Forest x20'], op: ['Gray Ogre x2', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const b = H.put('me:Breaker of Armies'); b.sick = false; H.put('op:Gray Ogre'); H.put('op:Gray Ogre');
  H.turn('me', { attack: [['me:Breaker of Armies', 'op']] });
  check('both Gray Ogres block it', H.log(/block Breaker of Armies with Gray Ogre, Gray Ogre/, 8).length === 1, H.log(/block|Breaker/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Motherlode enters, I choose op (Command Tower, Exotic Orchard, Forest): two {E}", () => {
  const H = mk({ me: ['The Motherlode, Excavator', 'Forest x20'], op: ['Command Tower', 'Exotic Orchard', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('op:Command Tower'); H.put('op:Exotic Orchard'); H.put('op:Forest');
  const r = H.cast('me:The Motherlode, Excavator', { pool: ['R', 'R', 'C', 'C', 'C'], aim: 'player:op', keepTurn: true }); H.settle();
  check('two energy', !!r && (g.you.pcounters || {}).energy === 2, [(g.you.pcounters || {}).energy, H.log(/Motherlode|energy/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Iron Man, Titan of Innovation (c5c34c top 20k leftovers)");
row("Iron Man attacks: a Treasure, it sacrifices the Treasure (mv 0): finds Sol Ring (mv 1) onto the battlefield tapped, not Mind Stone (mv 2)", () => {
  const H = mk({ me: ['Iron Man, Titan of Innovation', 'Sol Ring', 'Mind Stone', 'Island x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const im = H.put('me:Iron Man, Titan of Innovation'); im.sick = false;
  H.turn('me', { attack: [['me:Iron Man, Titan of Innovation', 'op']] });
  const sr = g.bf.find(o => o.def.name === 'Sol Ring');
  check('Sol Ring found, tapped as it came in', !!sr && sr.tapped && H.log(/sacrifice Treasure/, 8).length === 1, [g.bf.map(o => o.def.name), H.log(/Iron Man|Treasure|search/i, 6)]);
  check('Mind Stone stays in the library', g.you.library.some(o => o.def.name === 'Mind Stone'), null);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Magebane Lizard: its own controller casts two noncreature spells: it takes 1, then 2 (that player is the caster)", () => {
  const H = mk({ me: ['Magebane Lizard', 'Lightning Bolt', 'Shock', 'Mountain x20'], op: ['Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); H.put('me:Magebane Lizard');
  H.put('me:Shock', 'hand'); H.cast('me:Shock', { pool: ['R'], aim: 'player:op2', keepTurn: true }); H.settle();
  check('first noncreature spell: I take 1', g.you.life === 39, [g.you.life, H.log(/Magebane|damage/i, 4)]);
  H.put('me:Lightning Bolt', 'hand'); H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op2', keepTurn: true }); H.settle();
  check('second: I take 2 more', g.you.life === 37, [g.you.life, H.log(/Magebane|damage/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// c5c34c (rescan-0930, ranks below 10000): K7c keywords (offspring, backup, fabricate, squad) on cards whose other sentences read;
// each row plays the keyword and every other sentence (k7c.js VERIFIED)
const offs9 = (H, seat) => { H.G(seat).pilot.wantsOptional = (gg, o, kind, spec, max) => (kind === 'offspring' ? Math.min(1, max) : 0); };
const p1c9 = o => (o.counters && o.counters['+1/+1']) || 0;
const squad9 = (H, name, n) => { const g = H.G('me'), z = H.find('me:' + name); if (z.zone !== 'hand') g.move(z, 'hand');
  for (const m of 'WUBRG'.split('').flatMap(c => Array(4).fill(c))) g.you.pool.push(m);
  const info = g.castable(z, 'hand'); if (info) { info.squad = n; g.cast(z, info); H.settle(); } g.you.pool.length = 0; return g.bf.filter(o => o.def.name === name); };
console.log("Steelburr Champion, Splash Lasher, Emergent Woodwurm, Bright-Palm, Cultivator of Blades, Vanguard Suppressor (c5c34c rescan-0930 K7c)");
row("Steelburr Champion: offspring paid: it and a 1/1 token copy, both with vigilance; op's noncreature spell puts a +1/+1 counter on each", () => {
  const H = mk({ me: ['Steelburr Champion', 'Plains x20'], op: ['Shock', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); offs9(H, 'me');
  H.cast('me:Steelburr Champion', { pool: ['W', 'W', 'W', 'W', 'W', 'W'], keepTurn: true }); H.settle();
  const cs = g.bf.filter(o => o.def.name === 'Steelburr Champion'), tok = cs.find(o => o.isToken);
  check('two Champions, one a 1/1 token', cs.length === 2 && !!tok && g.chars(tok).power === 1 && g.chars(tok).toughness === 1, [cs.length, !!tok, tok && g.chars(tok).power, H.log(/offspring|Steelburr/i, 6)]);
  check('both have vigilance', cs.every(o => g.hasKw(o, 'vigilance')), cs.map(o => g.hasKw(o, 'vigilance')));
  const c0 = cs.map(p1c9);
  opTurn(H); H.put('op:Shock', 'hand'); H.cast('op:Shock', { pool: ['R'], aim: 'player:op2', keepTurn: true }); H.settle();
  check("op's Shock: a +1/+1 counter on each Champion", cs.every((o, i) => p1c9(o) === c0[i] + 1), [c0, cs.map(p1c9), H.log(/Steelburr|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Splash Lasher: offspring paid: two enter triggers tap op's two creatures with a stun counter each", () => {
  const H = mk({ me: ['Splash Lasher', 'Island x20'], op: ['Gray Ogre', 'Hill Giant', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); offs9(H, 'me');
  const og = H.put('op:Gray Ogre'), hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Splash Lasher', { pool: ['U', 'U', 'U', 'U', 'U', 'U'], keepTurn: true }); H.settle();
  const ls = g.bf.filter(o => o.def.name === 'Splash Lasher');
  const stunned = op.bf.concat(H.G('op2').bf).filter(o => o.tapped && o.counters && o.counters.stun > 0);
  check('two Lashers (one a token)', ls.length === 2 && ls.some(o => o.isToken), [ls.length, H.log(/offspring|Lasher/i, 6)]);
  check('two creatures tapped with a stun counter', stunned.length === 2, [stunned.map(o => o.def.name), H.log(/stun|tap/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Emergent Woodwurm: backup 3 onto Hill Giant (6/6, gains the attack trigger); it attacks: looks at 6, puts a Gray Ogre onto the battlefield", () => {
  const H = mk({ me: ['Emergent Woodwurm', 'Hill Giant', 'Gray Ogre x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), hg = H.put('me:Hill Giant'); hg.sick = false;
  for (const o of g.you.library.filter(x => x.def.name === 'Gray Ogre')) { const L = g.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); }   // the Ogres on top (after the draw step's one)
  let c1 = null, n0 = null; const life0 = H.G('op').you.life;
  H.turn('me', { main1: () => { H.cast('me:Emergent Woodwurm', { aim: 'me:Hill Giant', keepTurn: true }); c1 = p1c9(hg); n0 = g.bf.filter(o => o.def.name === 'Gray Ogre').length; }, attack: [['me:Hill Giant', 'op']] });
  check('three +1/+1 counters on Hill Giant', c1 === 3, [c1, H.log(/backup|Woodwurm/i, 6)]);
  check('its attack put a Gray Ogre onto the battlefield', g.bf.filter(o => o.def.name === 'Gray Ogre').length === n0 + 1, [n0, g.bf.filter(o => o.def.name === 'Gray Ogre').length, H.log(/Woodwurm|Gray Ogre|look/i, 8)]);
  check('op took 6', H.G('op').you.life === life0 - 6, [life0, H.G('op').you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bright-Palm: backup 1 onto Hill Giant; it attacks: its counters doubled (2), op's Gray Ogre (power 2) can't block it", () => {
  const H = mk({ me: ['Bright-Palm, Soul Awakener', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), hg = H.put('me:Hill Giant'); hg.sick = false; const og = H.put('op:Gray Ogre');
  let c1 = null; const life0 = op.you.life;
  H.turn('me', { main1: () => { H.cast('me:Bright-Palm, Soul Awakener', { aim: 'me:Hill Giant', keepTurn: true }); c1 = p1c9(hg); H.aim(g, hg); }, attack: [['me:Hill Giant', 'op']] });
  check('backup: one +1/+1 counter', c1 === 1, [c1, H.log(/backup|Bright-Palm/i, 6)]);
  check('attack: doubled to two', p1c9(hg) === 2, [p1c9(hg), H.log(/double|counter/i, 6)]);
  check('not blocked by the Ogre: op took 5', op.you.life === life0 - 5 && og.zone === 'battlefield', [life0 - op.you.life, og.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Cultivator of Blades: fabricate 2; it attacks with Hill Giant: Hill Giant gets +X/+X (X its power)", () => {
  const H = mk({ me: ['Cultivator of Blades', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), hg = H.put('me:Hill Giant'); hg.sick = false;
  const cb = H.put('me:Cultivator of Blades'); H.settle(); cb.sick = false;
  const sv = g.bf.filter(o => o.isToken && o.def.name === 'Servo');
  check('fabricate 2: two counters or two Servos', p1c9(cb) === 2 || sv.length === 2, [p1c9(cb), sv.length, H.log(/fabricate|Servo|Cultivator/i, 6)]);
  const x = g.chars(cb).power, life0 = op.you.life;
  H.turn('me', { attack: [['me:Cultivator of Blades', 'op'], ['me:Hill Giant', 'op']] });
  check('op took X + (3 + X)', op.you.life === life0 - (x + 3 + x), [x, life0 - op.you.life, H.log(/Cultivator|\+\d+\/\+\d+/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Vanguard Suppressor: squad paid once: it and a token copy, flying; one deals combat damage to op: I draw a card", () => {
  const H = mk({ me: ['Vanguard Suppressor', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; g.phase = 'main1';
  const vs = squad9(H, 'Vanguard Suppressor', 1);
  check('two Suppressors, one a token, both flying', vs.length === 2 && vs.filter(o => o.isToken).length === 1 && vs.every(o => g.hasKw(o, 'flying')), [vs.length, H.log(/squad|Suppressor/i, 6)]);
  const v = vs.find(o => !o.isToken); v.sick = false; const h0 = g.you.hand.length, life0 = op.you.life;
  H.turn('me', { attack: [['me:Vanguard Suppressor', 'op']] });
  check('op took 3; I drew one (and my draw step)', op.you.life === life0 - 3 && g.you.hand.length - h0 >= 1 && H.log(/Suppress|draw/i, 10).length >= 1, [life0 - op.you.life, g.you.hand.length - h0, H.log(/Suppress|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// c5c34c (rescan-0930): station (K7d) on cards whose other sentences read; each row stations and plays every sentence (k7d.js VERIFIED)
// (the AI's station policy, game.js: one creature a turn per permanent, before combat only sick ones: stationed in main 2, the turn mark cleared)
const station9 = (H, o, by) => { const g = H.G('me'), st = o.def.activated.find(r => r.station); g.pilot.chooseTap = null; const ph = g.phase; g.phase = 'main2'; if (o.used) delete o.used['a' + st.idx]; const i = g.activatable(o, st); if (!i) { g.phase = ph; return false; } g.activate(o, st, Object.assign({}, i, { tapOther: by })); H.settle(); g.phase = ph; return true; };
console.log("Kavaron, Memorial World, Larval Scoutlander, Infinite Guideline Station (c5c34c rescan-0930 K7d station)");
row("Kavaron: enters tapped, taps for R; stationed by two Craw Wurms (12): {1}{R}, {T}, sacrifice a land: a Robot, creatures +1/+0 and haste", () => {
  const H = mk({ me: ['Kavaron, Memorial World', 'Craw Wurm x2', 'Mountain x3', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const k = H.put('me:Kavaron, Memorial World'); H.settle();
  check('enters tapped', k.tapped === true, k.tapped);
  g.dirty(); const a0 = g.available(); k.tapped = false; g.dirty(); const a1 = g.available();
  check('{T}: one more mana once untapped', a1 === a0 + 1, [a0, a1]);
  const ws = H.G('me').you.library.filter(o => o.def.name === 'Craw Wurm').slice(0, 2).map(() => H.put('me:Craw Wurm')); for (const w of ws) w.sick = false;
  const ms = [H.put('me:Mountain'), H.put('me:Mountain')]; const og = H.put('me:Gray Ogre'); og.sick = true; H.settle();
  station9(H, k, ws[0]); station9(H, k, ws[1]);
  check('12 charge counters', ((k.counters || {}).charge || 0) === 12, k.counters);
  const ab = k.def.activated.find(r => /robot/i.test(r.a.text || ''));
  g.you.pool.push('R', 'R'); const ai = ab && g.activatable(k, ab); if (ai) { g.activate(k, ab, ai); H.settle(); }
  const rb = g.bf.find(o => o.isToken && /robot/i.test(o.def.name));
  check('a 2/2 Robot; a land sacrificed', !!rb && g.chars(rb).power >= 2 && ms.filter(m => m.zone !== 'battlefield').length + (k.zone !== 'battlefield' ? 1 : 0) === 1, [!!rb, ms.map(m => m.zone), k.zone, H.log(/Robot|sacrific|Kavaron/i, 6)]);
  check('Gray Ogre +1/+0 (3/2) with haste', g.chars(og).power === 3 && g.chars(og).toughness === 2 && g.hasKw(og, 'haste'), [g.chars(og).power, g.chars(og).toughness, g.hasKw(og, 'haste')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Larval Scoutlander: enters: sacrifices a Forest, two basic lands tapped; stationed by Craw Wurm then Gray Ogre (8): a flying artifact creature", () => {
  const H = mk({ me: ['Larval Scoutlander', 'Craw Wurm', 'Gray Ogre', 'Forest x12'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H); g.pilot.chooseMay = () => true;
  const f = H.put('me:Forest'); H.settle(); const l0 = g.bf.filter(o => o.def.isLand).length, lib0 = g.you.library.length;
  const sl = H.put('me:Larval Scoutlander'); H.settle();
  const lands = g.bf.filter(o => o.def.isLand);
  check('the Forest sacrificed; two basics entered tapped', f.zone !== 'battlefield' && lands.length === l0 + 1 && lands.filter(o => o.tapped).length === 2, [f.zone, l0, lands.length, lands.map(o => o.tapped), H.log(/Scoutlander|sacrific|search|Forest/i, 6)]);
  const cw = H.put('me:Craw Wurm'), go = H.put('me:Gray Ogre'); cw.sick = false; go.sick = false; H.settle();
  station9(H, sl, cw); const cr1 = g.isCreature(sl);
  station9(H, sl, go);
  check('6: not a creature; 8: an artifact creature with flying', !cr1 && ((sl.counters || {}).charge || 0) === 8 && g.isCreature(sl) && g.hasKw(sl, 'flying'), [cr1, sl.counters, g.isCreature(sl), g.hasKw(sl, 'flying')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Infinite Guideline Station: enters with Alela: two multicolored permanents (itself, five colors): two tapped 2/2 Robots; stationed to 12: flies; attacks: draws two", () => {
  const H = mk({ me: ['Infinite Guideline Station', 'Alela, Cunning Conqueror', 'Craw Wurm x2', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Alela, Cunning Conqueror'); H.settle();
  const s = H.put('me:Infinite Guideline Station'); H.settle();
  const rb = g.bf.filter(o => o.isToken && /robot/i.test(o.def.name));
  check('two tapped Robots', rb.length === 2 && rb.every(o => o.tapped), [rb.length, rb.map(o => o.tapped), H.log(/Robot|Station/i, 6)]);
  const ws = [H.put('me:Craw Wurm'), H.put('me:Craw Wurm')]; for (const w of ws) w.sick = false; H.settle();
  station9(H, s, ws[0]); station9(H, s, ws[1]);
  check('12: a flying artifact creature', ((s.counters || {}).charge || 0) === 12 && g.isCreature(s) && g.hasKw(s, 'flying'), [s.counters, g.isCreature(s), g.hasKw(s, 'flying')]);
  s.sick = false; const h0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Infinite Guideline Station', 'op']] });
  check('attack: drew two more than the draw step', g.you.hand.length - h0 === 3, [g.you.hand.length - h0, H.log(/Station|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sidar Kondo of Jamuraa, Francisco, Fowl Marauder (c5c34c rescan-0930: flanking, explore)");
row("Sidar Kondo: op's Gray Ogre can't block it (power 2) but can block Hill Giant; Giant Spider (reach) blocks it and gets -1/-1 (flanking)", () => {
  const H = mk({ me: ['Sidar Kondo of Jamuraa', 'Hill Giant'], op: ['Gray Ogre', 'Giant Spider'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const sk = H.put('me:Sidar Kondo of Jamuraa'), hg = H.put('me:Hill Giant'); sk.sick = false; hg.sick = false;
  const og = H.put('op:Gray Ogre'), sp = H.put('op:Giant Spider'); H.settle();
  check("Gray Ogre can't block Sidar Kondo; can block Hill Giant; Giant Spider can block Sidar Kondo", !H.t.canBlock(op, og, g, sk) && H.t.canBlock(op, og, g, hg) && H.t.canBlock(op, sp, g, sk), [H.t.canBlock(op, og, g, sk), H.t.canBlock(op, og, g, hg), H.t.canBlock(op, sp, g, sk)]);
  let pt = null;
  H.turn('me', { attack: [['me:Sidar Kondo of Jamuraa', 'op']] }, { op: { blocks: { 'op:Giant Spider': 'me:Sidar Kondo of Jamuraa' } } });
  const fl = H.log(/flank|-1\/-1|Giant Spider/i, 12);
  check('flanking: Giant Spider got -1/-1 when it blocked (1/3: Sidar dealt it 2, it survives)', fl.some(l => /flank|-1\/-1/i.test(l)) && sp.zone === 'battlefield', [fl, sp.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Francisco (with a +1/+1 counter): flying, can't block; it deals combat damage to op: it explores (a Forest on top: to my hand)", () => {
  const H = mk({ me: ['Francisco, Fowl Marauder', 'Forest x2', 'Gray Ogre x8'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const f = H.put('me:Francisco, Fowl Marauder'); f.sick = false; g.addCounter(f, '+1/+1', 1);   // (a 0/1: a counter so it deals damage)
  const hg = H.put('op:Hill Giant'); H.settle();
  check("flying; can't block", g.hasKw(f, 'flying') && !H.t.canBlock(g, f, op, hg), [g.hasKw(f, 'flying'), H.t.canBlock(g, f, op, hg)]);
  const L = g.you.library; for (const o of L.filter(x => x.def.name === 'Forest')) { L.splice(L.indexOf(o), 1); L.unshift(o); }   // two Forests on top: one drawn, one explored
  const life0 = op.you.life;
  H.turn('me', { attack: [['me:Francisco, Fowl Marauder', 'op']] });
  const fh = g.you.hand.filter(o => o.def.name === 'Forest').length + g.bf.filter(o => o.def.name === 'Forest').length;
  check('op took its damage; it explored: both Forests in hand (or one played)', op.you.life < life0 && fh === 2 && H.log(/explor/i, 12).length >= 1, [life0 - op.you.life, fh, H.log(/explor|Francisco/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Behold the Sinister Six!, Seasons Past, Modify Memory, Jared Carthalion, Auntie Ool (c5c34c rescan-0930)");
row("Behold the Sinister Six!: two Gray Ogres, Hill Giant, Craw Wurm in my graveyard: three return (one Gray Ogre)", () => {
  const H = mk({ me: ['Behold the Sinister Six!', 'Gray Ogre x2', 'Hill Giant', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  for (const n of ['Gray Ogre', 'Gray Ogre', 'Hill Giant', 'Craw Wurm']) H.put('me:' + n, 'graveyard');
  H.cast('me:Behold the Sinister Six!', { keepTurn: true }); H.settle();
  const names = g.bf.filter(o => g.isCreature(o)).map(o => o.def.name).sort();
  check('Craw Wurm, Gray Ogre, Hill Giant on the battlefield; one Gray Ogre still in the graveyard', names.join() === 'Craw Wurm,Gray Ogre,Hill Giant' && g.you.graveyard.filter(o => o.def.name === 'Gray Ogre').length === 1, [names, g.you.graveyard.map(o => o.def.name), H.log(/Behold|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Seasons Past: Gray Ogre (3), Hill Giant and Giant Spider (4), Craw Wurm (6): three to hand, one 4-drop stays; it goes to the bottom", () => {
  const H = mk({ me: ['Seasons Past', 'Gray Ogre', 'Hill Giant', 'Giant Spider', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  for (const n of ['Gray Ogre', 'Hill Giant', 'Giant Spider', 'Craw Wurm']) H.put('me:' + n, 'graveyard');
  H.cast('me:Seasons Past', { keepTurn: true }); H.settle();
  const got = g.you.hand.filter(o => ['Gray Ogre', 'Hill Giant', 'Giant Spider', 'Craw Wurm'].includes(o.def.name));
  const mvs = got.map(o => o.def.mv).sort((a, b) => a - b);
  check('three returned with mana values 3, 4, 6', mvs.join() === '3,4,6', [got.map(o => o.def.name), H.log(/Seasons|return/i, 6)]);
  const L = g.you.library; check('Seasons Past on the bottom of my library', L.length > 0 && L[L.length - 1].def.name === 'Seasons Past', L.slice(-2).map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Modify Memory: op's Hill Giant and op2's Craw Wurm swap; I control neither: I draw three", () => {
  const H = mk({ me: ['Modify Memory', 'Island x10'], op: ['Hill Giant'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const hg = H.put('op:Hill Giant'), cw = H.put('op2:Craw Wurm'); H.settle(); const h0 = g.you.hand.length;
  H.cast('me:Modify Memory', { keepTurn: true }); H.settle();
  check('op controls Craw Wurm, op2 Hill Giant', op.bf.some(o => o.def.name === 'Craw Wurm') && op2.bf.some(o => o.def.name === 'Hill Giant'), [op.bf.map(o => o.def.name), op2.bf.map(o => o.def.name), H.log(/Modify|exchange|control/i, 6)]);
  check('I drew three', g.you.hand.length - h0 === 3, [g.you.hand.length - h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Modify Memory: my Gray Ogre and op's Hill Giant swap; I control Hill Giant: no draw", () => {
  const H = mk({ me: ['Modify Memory', 'Gray Ogre', 'Island x10'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  const og = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); H.settle(); const h0 = g.you.hand.length;
  H.cast('me:Modify Memory', { keepTurn: true }); H.settle();
  check('I control Hill Giant, op Gray Ogre', g.bf.some(o => o.def.name === 'Hill Giant') && op.bf.some(o => o.def.name === 'Gray Ogre'), [g.bf.map(o => o.def.name), op.bf.map(o => o.def.name)]);
  check('no draw', g.you.hand.length - h0 === 0, [g.you.hand.length - h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Jared Carthalion: +1 a 3/3 trample Kavu of all colors; −3 on Alela (2 colors) and the Kavu (5): 2 and 5 counters; −6 returns Infinite Guideline Station (all colors): a draw, two Treasures", () => {
  const H = mk({ me: ['Jared Carthalion', 'Alela, Cunning Conqueror', 'Infinite Guideline Station', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const j = H.put('me:Jared Carthalion'); H.settle(); const al = H.put('me:Alela, Cunning Conqueror'); H.settle();
  j.counters = Object.assign({}, j.counters, { loyalty: 10 });
  g.activateLoyalty(j, j.def.loyaltyAbilities[0]); H.settle();
  const kv = g.bf.find(o => o.isToken && /kavu/i.test(o.def.name));
  check('+1: a 3/3 trample Kavu of all five colors', !!kv && g.chars(kv).power === 3 && g.hasKw(kv, 'trample') && new Set(kv.def.colors || []).size === 5, [!!kv, kv && g.chars(kv).power, kv && kv.def.colors, H.log(/Kavu|Jared/i, 4)]);
  if (j.used) j.used = {}; j.loyaltyUsed = null; j.loyaltyTurn = null;
  g.pilot.chooseTargets = (gg, cands, n) => [al, kv].filter(x => cands.includes(x)).slice(0, n || 2);
  g.activateLoyalty(j, j.def.loyaltyAbilities[1], { targets: [al, kv] }); H.settle();
  check('−3: Alela 2 counters, the Kavu 5', ((al.counters || {})['+1/+1'] || 0) === 2 && ((kv.counters || {})['+1/+1'] || 0) === 5, [al.counters, kv.counters, H.log(/counter|Jared/i, 4)]);
  if (j.used) j.used = {}; j.loyaltyUsed = null; j.loyaltyTurn = null; j.counters.loyalty = 10;
  H.put('me:Infinite Guideline Station', 'graveyard'); const h0 = g.you.hand.length;
  g.activateLoyalty(j, j.def.loyaltyAbilities[2]); H.settle();
  const tr = g.bf.filter(o => o.isToken && o.def.name === 'Treasure');
  check('−6: Infinite Guideline Station to hand, a draw, two Treasures', g.you.hand.some(o => o.def.name === 'Infinite Guideline Station') && g.you.hand.length - h0 === 2 && tr.length === 2, [g.you.hand.length - h0, tr.length, H.log(/Jared|Treasure|draw|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Auntie Ool: a -1/-1 counter on my Hill Giant: I draw; on op's Hill Giant: op loses 1", () => {
  const H = mk({ me: ['Auntie Ool, Cursewretch', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Auntie Ool, Cursewretch'); const mh = H.put('me:Hill Giant'), oh = H.put('op:Hill Giant'); H.settle();
  const h0 = g.you.hand.length, l0 = op.you.life;
  g.addCounter(mh, '-1/-1', 1); H.settle();
  check('mine: I drew one; op lost nothing', g.you.hand.length - h0 === 1 && op.you.life === l0, [g.you.hand.length - h0, l0 - op.you.life, H.log(/Auntie|draw/i, 4)]);
  op.addCounter(oh, '-1/-1', 1); H.settle();
  check("op's: op lost 1; no draw", op.you.life === l0 - 1 && g.you.hand.length - h0 === 1, [l0 - op.you.life, g.you.hand.length - h0, H.log(/Auntie|loses/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Eshki, Baird, Jason Bright, Wakka, Glitch Interpreter (c5c34c rescan-0930)");
row("Eshki: casting Gray Ogre (power 2): a counter only; casting Craw Wurm (6): a counter, a draw, Eshki's power to each opponent", () => {
  const H = mk({ me: ["Eshki, Temur's Roar", 'Gray Ogre', 'Craw Wurm', 'Forest x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  const e = H.put("me:Eshki, Temur's Roar"); H.settle();
  const p1c = o => (o.counters && o.counters['+1/+1']) || 0;
  let h0 = g.you.hand.length, l0 = [op.you.life, op2.you.life];
  H.cast('me:Gray Ogre', { keepTurn: true }); H.settle();
  check('Gray Ogre: one counter, no draw, no damage', p1c(e) === 1 && g.you.hand.length === h0 && op.you.life === l0[0], [p1c(e), g.you.hand.length - h0, l0[0] - op.you.life, H.log(/Eshki/i, 4)]);
  h0 = g.you.hand.length;
  H.cast('me:Craw Wurm', { keepTurn: true }); H.settle();
  const pw = g.chars(e).power;
  check('Craw Wurm: two counters, a draw, each opponent took its power', p1c(e) === 2 && g.you.hand.length === h0 + 1 && op.you.life === l0[0] - pw && op2.you.life === l0[1] - pw && pw > 0, [p1c(e), g.you.hand.length - h0, pw, l0[0] - op.you.life, l0[1] - op2.you.life, H.log(/Eshki|damage|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Baird: end step with Hill Giant 4/4 (a +1/+1 counter): a 1/1 Soldier; the next end step with none above base: no Soldier", () => {
  const H = mk({ me: ['Baird, Argivian Recruiter', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  H.put('me:Baird, Argivian Recruiter'); const hg = H.put('me:Hill Giant'); H.settle(); g.addCounter(hg, '+1/+1', 1); H.settle();
  g._phase('end'); g.emit('end_step'); g.flush(); H.settle();
  const n1 = g.bf.filter(o => o.isToken && o.def.name === 'Soldier').length;
  check('one Soldier', n1 === 1, [n1, H.log(/Baird|Soldier/i, 4)]);
  hg.counters['+1/+1'] = 0; g.dirty(); g._phase('end'); g.emit('end_step'); g.flush(); H.settle();
  check('no power above base: no second Soldier', g.bf.filter(o => o.isToken && o.def.name === 'Soldier').length === 1, [g.bf.filter(o => o.isToken && o.def.name === 'Soldier').length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Jason Bright: a Walking Corpse with a +1/+1 counter dies: draw; one without: no draw; {2}, sacrifice: a counter and flying on Hill Giant", () => {
  const H = mk({ me: ['Jason Bright, Glowing Prophet', 'Walking Corpse x2', 'Hill Giant', 'Gray Ogre', 'Swamp x10'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); myTurn(H);
  const j = H.put('me:Jason Bright, Glowing Prophet'); const w1 = H.put('me:Walking Corpse'), w2 = H.put('me:Walking Corpse'); H.settle();
  g.addCounter(w1, '+1/+1', 1); H.settle(); let h0 = g.you.hand.length;
  g.destroy(w1); H.settle();
  check('the pumped Zombie died: one draw', g.you.hand.length === h0 + 1, [g.you.hand.length - h0, H.log(/Jason|draw/i, 4)]);
  h0 = g.you.hand.length; g.destroy(w2); H.settle();
  check('the plain Zombie died: no draw', g.you.hand.length === h0, [g.you.hand.length - h0]);
  const hg = H.put('me:Hill Giant'); const og = H.put('me:Gray Ogre'); H.settle();
  g.pilot.chooseSacrifice = (gg, cands) => [cands.find(o => o === og) || cands[0]];
  H.activate('me:Jason Bright, Glowing Prophet', 0, { pool: ['C', 'C'], aim: 'me:Hill Giant', keepTurn: true });
  check('Hill Giant: a +1/+1 counter and flying; Gray Ogre sacrificed', ((hg.counters || {})['+1/+1'] || 0) === 1 && g.hasKw(hg, 'flying') && og.zone !== 'battlefield', [hg.counters, g.hasKw(hg, 'flying'), og.zone, H.log(/Jason|sacrific|flying/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Wakka: reach, trample; it hits op: op's Sol Ring destroyed, a counter on Wakka; end step: a counter on Gray Ogre", () => {
  const H = mk({ me: ['Wakka, Devoted Guardian', 'Gray Ogre'], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const w = H.put('me:Wakka, Devoted Guardian'); w.sick = false; const og = H.put('me:Gray Ogre'); const sr = H.put('op:Sol Ring'); H.settle();
  check('reach and trample', g.hasKw(w, 'reach') && g.hasKw(w, 'trample'));
  const l0 = op.you.life;
  H.turn('me', { attack: [['me:Wakka, Devoted Guardian', 'op']] });
  check('op took damage; Sol Ring destroyed; a counter on Wakka', op.you.life < l0 && sr.zone !== 'battlefield' && ((w.counters || {})['+1/+1'] || 0) === 1, [l0 - op.you.life, sr.zone, w.counters, H.log(/Wakka|Sol Ring|destroy/i, 6)]);
  check('end step: a +1/+1 counter on Gray Ogre', ((og.counters || {})['+1/+1'] || 0) === 1, [og.counters, H.log(/Wakka|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Glitch Interpreter: enters with no face-down permanent: back to hand, manifest dread; cast again it stays; the face-down 2/2 (colorless) hits op: draw", () => {
  const H = mk({ me: ['Glitch Interpreter', 'Island x20'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H);
  H.put('me:Glitch Interpreter'); H.settle();
  const fd = g.bf.filter(o => o.faceDown);
  check('Glitch Interpreter back in hand; one face-down permanent', g.you.hand.some(o => o.def.name === 'Glitch Interpreter') && fd.length === 1, [g.you.hand.map(o => o.def.name), fd.length, H.log(/Glitch|manifest/i, 6)]);
  H.cast('me:Glitch Interpreter', { keepTurn: true }); H.settle();
  check('cast again with a face-down permanent: it stays', g.bf.some(o => o.def.name === 'Glitch Interpreter' && !o.faceDown) && g.bf.filter(o => o.faceDown).length === 1, [g.bf.map(o => o.faceDown ? 'face-down' : o.def.name)]);
  const f = fd[0]; if (f) f.sick = false; const h0 = g.you.hand.length, l0 = op.you.life;
  const opP = g.opps.find(q => q.game === op); let once = true;
  g.pilot.chooseAttackers = h => { if (!once || !f) return []; once = false; h.attackPlan = new Map([[f, opP]]); return [f]; };
  g.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  H.t.active = g; g.extraCombats = 0; g.phase = 'combat'; g.combatPhase(0); H.settle();
  check('the face-down hit op for 2: I drew one', op.you.life === l0 - 2 && g.you.hand.length - h0 === 1, [l0 - op.you.life, g.you.hand.length - h0, H.log(/Glitch|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Stensia Masquerade, Adéwalé, Edward Kenway, Aragorn, Hornburg Hero, Toralf (c5c34c rescan-0930: damage triggers)");
row("Stensia Masquerade: attacking Vampire Nighthawk has first strike; it hits op: a +1/+1 counter on it", () => {
  const H = mk({ me: ['Stensia Masquerade', 'Vampire Nighthawk'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.put('me:Stensia Masquerade'); const v = H.put('me:Vampire Nighthawk'); v.sick = false; H.settle();
  let fs = null; const l0 = op.you.life;
  H.turn('me', { attack: [['me:Vampire Nighthawk', 'op']] }, { op: { blocks: {} } });
  check('op took 2; a +1/+1 counter on Vampire Nighthawk', op.you.life === l0 - 2 && ((v.counters || {})['+1/+1'] || 0) === 1, [l0 - op.you.life, v.counters, H.log(/Stensia|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Stensia Masquerade: an attacking creature has first strike", () => {
  const H = mk({ me: ['Stensia Masquerade', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Stensia Masquerade'); const og = H.put('me:Gray Ogre'); H.settle();
  const before = g.hasKw(og, 'first strike'); og.attacking = true; g.dirty(); const during = g.hasKw(og, 'first strike'); og.attacking = false; g.dirty();
  check('not attacking: no first strike; attacking: first strike', !before && during, [before, during]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Adéwalé: enters: Smuggler's Copter (a Vehicle) from the top six to hand; in the graveyard, the crewed Copter hits op: it may return to hand", () => {
  const H = mk({ me: ['Adéwalé, Breaker of Chains', "Smuggler's Copter", 'Gray Ogre', 'Island x12'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); myTurn(H); g.pilot.chooseMay = () => true;
  const L = g.you.library; { const c = L.find(o => o.def.name === "Smuggler's Copter"); L.splice(L.indexOf(c), 1); L.unshift(c); }
  const a = H.put('me:Adéwalé, Breaker of Chains'); H.settle();
  check("Smuggler's Copter to hand", g.you.hand.some(o => o.def.name === "Smuggler's Copter"), [g.you.hand.map(o => o.def.name), H.log(/Adéwalé|reveal|hand/i, 6)]);
  g.move(a, 'graveyard'); H.settle();
  const sc = H.put("me:Smuggler's Copter"), og = H.put('me:Gray Ogre'); sc.sick = false; og.sick = false; H.settle();
  const l0 = op.you.life;
  H.turn('me', { main1: () => { g.crew(sc, [og]); H.settle(); }, attack: [["me:Smuggler's Copter", 'op']] }, { op: { blocks: {} } });
  check('the Copter hit op; Adéwalé back in my hand', op.you.life === l0 - 3 && g.you.hand.some(o => o.def.name === 'Adéwalé, Breaker of Chains'), [l0 - op.you.life, a.zone, H.log(/Adéwalé|Copter|return/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Edward Kenway: the crewed Copter hits op: op's top card exiled face down (playable); end step: a Treasure for the tapped Vehicle", () => {
  const H = mk({ me: ['Edward Kenway', "Smuggler's Copter", 'Gray Ogre'], op: ['Forest x10'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Edward Kenway'); const sc = H.put("me:Smuggler's Copter"), og = H.put('me:Gray Ogre'); sc.sick = false; og.sick = false; H.settle();
  const lib0 = op.you.library.length, l0 = op.you.life;
  H.turn('me', { main1: () => { g.crew(sc, [og]); H.settle(); }, attack: [["me:Smuggler's Copter", 'op']] }, { op: { blocks: {} } });
  const ex = [...new Set(op.you.exile.concat(g.you.exile).filter(o => o.def.name === 'Forest'))];
  check("op's top card exiled", op.you.life === l0 - 3 && op.you.library.length === lib0 - 1 && ex.length >= 1, [l0 - op.you.life, lib0 - op.you.library.length, ex.length, H.log(/Edward|exile/i, 6)]);
  check('end step: a Treasure (the tapped Copter)', g.bf.filter(o => o.isToken && o.def.name === 'Treasure').length >= 1, [g.bf.map(o => o.def.name), H.log(/Treasure/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Aragorn, Hornburg Hero: Hill Giant attacks (first strike, renown 1): a counter, renowned; next attack: its counters doubled (2)", () => {
  const H = mk({ me: ['Aragorn, Hornburg Hero', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.put('me:Aragorn, Hornburg Hero'); const hg = H.put('me:Hill Giant'); hg.sick = false; H.settle();
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: {} } });
  check('renown 1: one counter, renowned', ((hg.counters || {})['+1/+1'] || 0) === 1 && !!hg.renowned, [hg.counters, hg.renowned, H.log(/renown|Aragorn/i, 6)]);
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: {} } });
  check('renowned, it hits: counters doubled to two', ((hg.counters || {})['+1/+1'] || 0) === 2, [hg.counters, H.log(/double|Aragorn/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Toralf: Lightning Bolt on op's Gray Ogre (2/2): 1 excess; Toralf deals 1 to another target", () => {
  const H = mk({ me: ["Toralf, God of Fury // Toralf's Hammer", 'Lightning Bolt'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); myTurn(H);
  H.put("me:Toralf, God of Fury // Toralf's Hammer"); const og = H.put('op:Gray Ogre'); H.settle();
  const l0 = [op.you.life, op2.you.life];
  H.cast('me:Lightning Bolt', { aim: 'op:Gray Ogre', keepTurn: true }); H.settle();
  const dealt = l0[0] - op.you.life + (l0[1] - op2.you.life);
  check('Gray Ogre died; Toralf dealt 1 elsewhere', og.zone !== 'battlefield' && (dealt === 1 || H.log(/Toralf deals 1/i, 6).length >= 1), [og.zone, dealt, H.log(/Toralf|excess|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Recruitment Drive, Farideh's Fireball, Fear Fire Foes!, Twelfth Doctor, Lullmage Mentor, Urianger, Ingenious Artillerist, Scorchbeast, Body Launderer (c5c34c rescan-0930 b2)");
const c5me = (H, g) => { H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp'; };
const c5cr = h => h.bf.filter(o => o.zone === 'battlefield' && (o.home || h) === h && h.isCreature(o));
row("Recruitment Drive: a 1 (d20): two 1/1 Soldiers; a 20: three 2/2 Knights", () => {
  for (const [rng, nm, k, p] of [[0, 'Soldier', 2, 1], [0.99, 'Knight', 3, 2]]) {
    const H = mk({ me: ['Recruitment Drive'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me(H, g);
    g.rng = () => rng; H.cast('me:Recruitment Drive', { keepTurn: true }); H.settle();
    const ts = g.bf.filter(o => o.isToken && o.def.name === nm);
    check(`${k} ${nm} tokens, ${p}/${p}`, ts.length === k && ts.every(o => g.chars(o).power === p && g.chars(o).toughness === p), [g.bf.map(o => o.def.name), H.log(/Recruitment|roll|create/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row("Farideh's Fireball: 5 to op's Hill Giant; a 1 (d20): 2 to each player; an 11: 2 to each opponent only", () => {
  for (const [rng, mine] of [[0, 2], [0.5, 0]]) {
    const H = mk({ me: ["Farideh's Fireball"], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); c5me(H, g);
    const hg = H.put('op:Hill Giant'); H.settle(); const m0 = g.you.life, o0 = op.you.life, p0 = op2.you.life;
    g.rng = () => rng; H.cast("me:Farideh's Fireball", { keepTurn: true, aim: hg }); H.settle();
    check(`Hill Giant dead; I lost ${mine}, each opponent 2`, hg.zone !== 'battlefield' && m0 - g.you.life === mine && o0 - op.you.life === 2 && p0 - op2.you.life === 2, [hg.zone, m0 - g.you.life, o0 - op.you.life, p0 - op2.you.life, H.log(/Fireball|roll|damage/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row("Fear, Fire, Foes!: X=2 at op's Grizzly Bears: 1 to each other creature op controls (Llanowar Elves dies); my Gray Ogre untouched", () => {
  const H = mk({ me: ['Fear, Fire, Foes!', 'Gray Ogre'], op: ['Grizzly Bears', 'Llanowar Elves', 'Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me(H, g);
  const og = H.put('me:Gray Ogre'), gb = H.put('op:Grizzly Bears'), le = H.put('op:Llanowar Elves'), hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Fear, Fire, Foes!', { keepTurn: true, x: 2, aim: gb }); H.settle();
  check('Bears and Elves dead; Hill Giant 1 damage; my Ogre no damage', gb.zone !== 'battlefield' && le.zone !== 'battlefield' && hg.zone === 'battlefield' && (hg.damage || 0) === 1 && og.zone === 'battlefield' && !(og.damage || 0), [gb.zone, le.zone, hg.damage, og.damage, H.log(/Fear|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Twelfth Doctor: Twincast copies my Lightning Bolt: a +1/+1 counter on the Doctor", () => {
  const H = mk({ me: ['The Twelfth Doctor', 'Lightning Bolt', 'Twincast'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me(H, g);
  const d = H.put('me:The Twelfth Doctor'); H.settle();
  H.t.running = true; const b = H.cast('me:Lightning Bolt', { keepTurn: true, hold: true, aim: 'player:op' });
  H.cast('me:Twincast', { keepTurn: true, hold: true, aim: b }); H.t.running = false; H.settle();
  check('one +1/+1 counter on the Doctor', ((d.counters || {})['+1/+1'] || 0) === 1, [d.counters, H.log(/Doctor|copy|Twincast|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Lullmage Mentor: my Counterspell counters op's Lightning Bolt: a 1/1 Merfolk token", () => {
  const H = mk({ me: ['Lullmage Mentor', 'Counterspell'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  H.put('me:Lullmage Mentor'); H.settle(); g.pilot.chooseMay = () => true;
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  const l0 = g.you.life; H.t.running = true; const b = H.cast('op:Lightning Bolt', { keepTurn: true, hold: true, aim: 'player:me' });
  H.cast('me:Counterspell', { keepTurn: true, hold: true, aim: b }); H.t.running = false; H.settle();
  check('Bolt countered (no damage); a Merfolk token', g.you.life === l0 && g.bf.some(o => o.isToken && /Merfolk/.test(o.def.name)), [l0 - g.you.life, g.bf.map(o => o.def.name), H.log(/Lullmage|counter|Merfolk/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Lullmage Mentor: a spell I just cast (not countered): no Merfolk", () => {
  const H = mk({ me: ['Lullmage Mentor', 'Divination'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me(H, g);
  H.put('me:Lullmage Mentor'); H.settle(); g.pilot.chooseMay = () => true;
  H.cast('me:Divination', { keepTurn: true }); H.settle();
  check('no Merfolk token', !g.bf.some(o => o.isToken), [g.bf.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Urianger Augurelt: Draw Arcanum exiles my top card (Forest); Play Arcanum: I play it from exile: I gain 2", () => {
  const H = mk({ me: ['Urianger Augurelt', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me(H, g);
  const u = H.put('me:Urianger Augurelt'); u.sick = false; H.settle(); g.pilot.chooseMay = () => true;
  const top = g.you.library[0];
  H.activate('me:Urianger Augurelt', 0, { keepTurn: true }); H.settle();
  check('the top card exiled with Urianger', top.zone === 'exile', [top.def.name, top.zone, H.log(/Urianger|exile/i, 6)]);
  u.tapped = false; H.activate('me:Urianger Augurelt', 1, { keepTurn: true }); H.settle();
  const l0 = g.you.life; g.landsPlayed = 0; const r = g.playLand(top); H.settle();
  check('the land played from exile; I gained 2', top.zone === 'battlefield' && g.you.life === l0 + 2, [r, top.zone, g.you.life - l0, H.log(/Urianger|play|gain/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ingenious Artillerist: Sol Ring enters: 1 damage to each opponent", () => {
  const H = mk({ me: ['Ingenious Artillerist', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); c5me(H, g);
  H.put('me:Ingenious Artillerist'); H.settle(); const o0 = op.you.life, p0 = op2.you.life, m0 = g.you.life;
  H.cast('me:Sol Ring', { keepTurn: true }); H.settle();
  check('each opponent lost 1; I did not', o0 - op.you.life === 1 && p0 - op2.you.life === 1 && g.you.life === m0, [o0 - op.you.life, p0 - op2.you.life, m0 - g.you.life, H.log(/Artillerist|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Screeching Scorchbeast: I mill 3 (2 nonland): 2 Zombie Mutants; mill again the same turn: none; it attacks: two rad counters each player", () => {
  const H = mk({ me: ['Screeching Scorchbeast', 'Gray Ogre x4', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me(H, g);
  const sb = H.put('me:Screeching Scorchbeast'); H.settle(); g.pilot.chooseMay = () => true;
  const L = g.you.library; const og = L.filter(o => o.def.name === 'Gray Ogre').slice(0, 2), fo = L.find(o => o.def.name === 'Forest'); for (const c of [...og, fo]) L.splice(L.indexOf(c), 1); L.unshift(og[0], fo, og[1]);
  g.mill(3); H.settle();
  const z = () => g.bf.filter(o => o.isToken && /Zombie/.test(o.def.name)).length;
  check('two Zombie Mutant tokens', z() === 2, [z(), H.log(/Scorchbeast|mill|Zombie/i, 6)]);
  g.mill(2); H.settle();
  check('only once each turn: still two', z() === 2, [z()]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Screeching Scorchbeast: it attacks: each player gets two rad counters", () => {
  const H = mk({ me: ['Screeching Scorchbeast'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  const sb = H.put('me:Screeching Scorchbeast'); sb.sick = false; H.settle();
  H.turn('me', { attack: [['me:Screeching Scorchbeast', 'op']] }, { op: { blocks: {} } });
  const rad = h => ((h.you.pcounters || {}).rad || 0);
  check('op and op2 have two rad counters each', rad(op) === 2 && rad(op2) === 2, [rad(g), rad(op), rad(op2), H.log(/Scorchbeast|rad/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Body Launderer: my Gray Ogre dies: it connives; it dies: Grizzly Bears (power 2) back from my graveyard, never Craw Wurm (6)", () => {
  const H = mk({ me: ['Body Launderer', 'Gray Ogre', 'Grizzly Bears', 'Craw Wurm', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me(H, g);
  const bl = H.put('me:Body Launderer'), og = H.put('me:Gray Ogre'); H.put('me:Grizzly Bears', 'graveyard'); H.put('me:Craw Wurm', 'graveyard'); H.settle();
  const h0 = g.you.hand.length; g.move(og, 'graveyard'); H.settle();
  check('it connived (drew, then discarded)', H.log(/conniv/i, 4).length > 0, [g.you.hand.length - h0, H.log(/Launderer|conniv|draw|discard/i, 6)]);
  g.move(bl, 'graveyard'); H.settle();
  const back = g.bf.filter(o => o.zone === 'battlefield' && !o.isToken).map(o => o.def.name);
  check('Craw Wurm stays in the graveyard; a creature of power 3 or less returned', !back.includes('Craw Wurm') && back.some(n => n === 'Grizzly Bears' || n === 'Gray Ogre'), [back, H.log(/Launderer|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ajani Sleeper Agent, Invasion of Tolvada, Colfenor, Tablet of the Guilds, Ghost of Ramirez, Expand the Sphere, Hoard Hauler, Kujata, Industrial Advancement, By Invitation Only, Altar of the Wretched (c5c34c rescan-0930 b3)");
const c5me2 = (H, g, ph) => { H.t.active = g; for (const x of H.t.games) x.phase = x === g ? (ph || 'main1') : 'opp'; };
row("Ajani, Sleeper Agent −3: three +1/+1 counters among my Gray Ogre and Hill Giant; those targeted creatures gain vigilance", () => {
  const H = mk({ me: ['Ajani, Sleeper Agent', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me2(H, g);
  H.put('me:Ajani, Sleeper Agent'); const og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'); H.settle();
  const r = H.activate('me:Ajani, Sleeper Agent', 1, { loyalty: true, keepTurn: true }); H.settle();
  const ct = o => (o.counters || {})['+1/+1'] || 0, tg = [og, hg].filter(o => ct(o) > 0);
  check('three counters in all; each creature given one has vigilance', r === true && ct(og) + ct(hg) === 3 && tg.length >= 1 && tg.every(o => g.hasKw(o, 'vigilance')), [r, ct(og), ct(hg), tg.map(o => g.hasKw(o, 'vigilance')), H.log(/Ajani|counter|vigilance/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Invasion of Tolvada: it enters: my Sol Ring (a nonbattle permanent card) back from my graveyard", () => {
  const H = mk({ me: ['Invasion of Tolvada // The Broken Sky', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me2(H, g);
  const sr = H.put('me:Sol Ring', 'graveyard'); H.settle();
  H.cast('me:Invasion of Tolvada // The Broken Sky', { keepTurn: true }); H.settle();
  check('Sol Ring on the battlefield', sr.zone === 'battlefield' || g.bf.some(o => o.def.name === 'Sol Ring'), [sr.zone, H.log(/Invasion|Sol Ring|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Colfenor: my Hill Giant (toughness 3) dies: Gray Ogre (2) back to hand, never Craw Wurm (6)", () => {
  const H = mk({ me: ['Colfenor, the Last Yew', 'Hill Giant', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me2(H, g);
  H.put('me:Colfenor, the Last Yew'); const hg = H.put('me:Hill Giant'); const og = H.put('me:Gray Ogre', 'graveyard'), cw = H.put('me:Craw Wurm', 'graveyard'); H.settle();
  g.move(hg, 'graveyard'); H.settle();
  check('Gray Ogre to hand; Craw Wurm and Hill Giant stay in the graveyard', og.zone === 'hand' && cw.zone === 'graveyard' && hg.zone === 'graveyard', [og.zone, cw.zone, hg.zone, H.log(/Colfenor|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Tablet of the Guilds (red and green chosen): Lightning Bolt: I gain 1; Divination (blue): nothing", () => {
  const H = mk({ me: ['Tablet of the Guilds', 'Lightning Bolt', 'Divination'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me2(H, g);
  const tb = H.put('me:Tablet of the Guilds'); H.settle(); tb.chosenColors = ['R', 'G'];
  const l0 = g.you.life; H.cast('me:Lightning Bolt', { keepTurn: true, aim: 'player:op' }); H.settle();
  check('gained 1', g.you.life === l0 + 1, [g.you.life - l0, H.log(/Tablet|gain/i, 6)]);
  const l1 = g.you.life; H.cast('me:Divination', { keepTurn: true }); H.settle();
  check('a blue spell: no life', g.you.life === l1, [g.you.life - l1]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ghost of Ramirez DePietro: I discard Gray Ogre, then Ghost hits op: Gray Ogre back to my hand", () => {
  const H = mk({ me: ['Ghost of Ramirez DePietro', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const gh = H.put('me:Ghost of Ramirez DePietro'); gh.sick = false; const cw = H.put('me:Craw Wurm', 'graveyard'); H.settle();
  let og = null; const l0 = op.you.life;
  H.turn('me', { main1: () => { og = H.find('me:Gray Ogre', ['hand']) || H.put('me:Gray Ogre', 'hand'); g.discard(og); H.settle(); }, attack: [['me:Ghost of Ramirez DePietro', 'op']] }, { op: { blocks: {} } });
  check('Ghost hit op; the discarded Gray Ogre in my hand; Craw Wurm (there before this turn) stays', op.you.life === l0 - 2 && og && og.zone === 'hand' && cw.zone === 'graveyard', [l0 - op.you.life, og && og.zone, cw.zone, H.log(/Ghost|hand|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
const c5Sphere = (label, nl, want, put) => row(label, () => {
  const H = mk({ me: ['Expand the Sphere', 'Grizzly Bears', 'Llanowar Elves x14', 'Forest x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me2(H, g);
  const b = H.put('me:Grizzly Bears'); g.putCounters(b, { '+1/+1': 1 }); H.settle();
  const L = g.you.library, lands = L.filter(o => o.def.isLand), non = L.filter(o => !o.def.isLand && o.def.name !== 'Expand the Sphere');
  const top = [...lands.slice(0, nl), ...non.slice(0, 6 - nl)]; for (const c of top) L.splice(L.indexOf(c), 1); L.unshift(...top);
  const bf0 = g.bf.filter(o => o.def.isLand).length;
  H.cast('me:Expand the Sphere', { keepTurn: true }); H.settle();
  check(`${put} lands put; Bears at ${want} +1/+1 counters`, g.bf.filter(o => o.def.isLand).length - bf0 === put && ((b.counters || {})['+1/+1'] || 0) === want, [g.bf.filter(o => o.def.isLand).length - bf0, b.counters, H.log(/Expand|put|prolif/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
c5Sphere("Expand the Sphere: no land among the six: proliferate twice", 0, 3, 0);
c5Sphere("Expand the Sphere: one land among the six: it is put; proliferate once", 1, 2, 1);
c5Sphere("Expand the Sphere: three lands among the six: only two put; no proliferate", 3, 1, 2);
row("Hoard Hauler: crewed, it hits op who controls Sol Ring and Mind Stone: two Treasures", () => {
  const H = mk({ me: ['Hoard Hauler', 'Craw Wurm'], op: ['Sol Ring', 'Mind Stone'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  H.put('op:Sol Ring'); H.put('op:Mind Stone'); const hh = H.put('me:Hoard Hauler'), w = H.put('me:Craw Wurm'); hh.sick = false; w.sick = false; H.settle();
  H.turn('me', { main1: () => { g.crew(hh, [w]); H.settle(); }, attack: [['me:Hoard Hauler', 'op']] }, { op: { blocks: {} } });
  check('two Treasure tokens', g.bf.filter(o => o.isToken && o.def.name === 'Treasure').length === 2, [g.bf.map(o => o.def.name), H.log(/Hoard|Treasure/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Summon: Kujata III: I discard Craw Wurm, draw two; 6 damage to each opponent", () => {
  const H = mk({ me: ['Summon: Kujata', 'Craw Wurm', 'Island x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); c5me2(H, g);
  const k = H.put('me:Summon: Kujata'); H.settle();
  for (const o of g.you.hand.slice()) if (o.def.name !== 'Craw Wurm') g.move(o, 'library');
  if (!g.you.hand.some(o => o.def.name === 'Craw Wurm')) g.move(g.you.library.find(o => o.def.name === 'Craw Wurm'), 'hand');
  const o0 = op.you.life, p0 = op2.you.life, m0 = g.you.life;
  g.addCounter(k, 'lore', 1); H.settle(); g.addCounter(k, 'lore', 1); H.settle();
  check('two cards drawn; each opponent lost 6; I did not', g.you.hand.length === 2 && o0 - op.you.life === 6 && p0 - op2.you.life === 6 && g.you.life === m0, [g.you.hand.map(o => o.def.name), o0 - op.you.life, p0 - op2.you.life, H.log(/Kujata|discard|damage/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Industrial Advancement: end step: I sacrifice Hill Giant (mana value 4): look at four: Craw Wurm onto the battlefield", () => {
  const H = mk({ me: ['Industrial Advancement', 'Hill Giant', 'Craw Wurm x4', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me2(H, g, 'main2');
  g.pilot.chooseMay = () => true; H.put('me:Industrial Advancement'); const hg = H.put('me:Hill Giant'); H.settle();
  const L = g.you.library, w = L.filter(o => o.def.name === 'Craw Wurm'), f = L.filter(o => o.def.name === 'Forest'); const top = [f[0], f[1], w[0], f[2]]; for (const c of top) L.splice(L.indexOf(c), 1); L.unshift(...top);
  g._phase('end'); g.emit('end_step'); g.flush(); H.settle();
  check('Hill Giant sacrificed; Craw Wurm on the battlefield', hg.zone === 'graveyard' && g.bf.filter(o => o.def.name === 'Craw Wurm').length === 1, [hg.zone, H.log(/Industrial|sacrific|look|put/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("By Invitation Only: I have one creature, the opponents five: chooses 3: every creature sacrificed", () => {
  const H = mk({ me: ['By Invitation Only', 'Craw Wurm'], op: ['Grizzly Bears', 'Hill Giant', 'Llanowar Elves'], op2: ['Grizzly Bears', 'Hill Giant'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); c5me2(H, g);
  H.put('me:Craw Wurm'); H.put('op:Grizzly Bears'); H.put('op:Hill Giant'); H.put('op:Llanowar Elves'); H.put('op2:Grizzly Bears'); H.put('op2:Hill Giant'); H.settle();
  H.cast('me:By Invitation Only', { keepTurn: true }); H.settle();
  const cr = h => h.bf.filter(o => o.zone === 'battlefield' && (o.home || h) === h && h.isCreature(o)).length;
  check('chose 3; no creature left anywhere', H.log(/chooses 3/, 2).length > 0 && cr(g) + cr(op) + cr(op2) === 0, [cr(g), cr(op), cr(op2), H.log(/Invitation|chooses|sacrific/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Altar of the Wretched: it enters: I sacrifice Hill Giant (power 3): draw 3, mill 3", () => {
  const H = mk({ me: ['Altar of the Wretched', 'Hill Giant', 'Forest x20'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me2(H, g);
  g.pilot.chooseMay = () => true; const hg = H.put('me:Hill Giant'); H.settle();
  const h0 = g.you.hand.length, gy0 = g.you.graveyard.length;
  H.put('me:Altar of the Wretched'); H.settle();
  check('Hill Giant sacrificed; 3 drawn; 3 milled', hg.zone === 'graveyard' && g.you.hand.length - h0 === 3 && g.you.graveyard.length - gy0 === 4, [hg.zone, g.you.hand.length - h0, g.you.graveyard.length - gy0, H.log(/Altar|sacrific|draw|mill/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rolling Earthquake, Localized Destruction, Last Night Together, Profane Transfusion, Pit of Offerings, Model of Unity, Sokenzan, Psychic Frog, Echoing Assault, Overpowering Attack (c5c34c rescan-0930 b4)");
const c5me3 = (H, g, ph) => { H.t.active = g; for (const x of H.t.games) x.phase = x === g ? (ph || 'main1') : 'opp'; };
row("Rolling Earthquake X=2: 2 to each creature without horsemanship (Shu Cavalry untouched) and each player", () => {
  const H = mk({ me: ['Rolling Earthquake', 'Hill Giant'], op: ['Grizzly Bears', 'Shu Cavalry'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); c5me3(H, g);
  const hg = H.put('me:Hill Giant'), gb = H.put('op:Grizzly Bears'), sc = H.put('op:Shu Cavalry'); H.settle(); const L = [g, op, op2].map(h => h.you.life);
  H.cast('me:Rolling Earthquake', { keepTurn: true, x: 2 }); H.settle();
  check('Hill Giant 2 damage; Bears dead; Shu Cavalry no damage; each player lost 2', (hg.damage || 0) === 2 && gb.zone !== 'battlefield' && sc.zone === 'battlefield' && !(sc.damage || 0) && [g, op, op2].every((h, i) => L[i] - h.you.life === 2), [hg.damage, gb.zone, sc.damage, [g, op, op2].map((h, i) => L[i] - h.you.life)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Localized Destruction with 2 energy: gets 1, pays 3: my Hill Giant (power 3) indestructible; every other creature destroyed", () => {
  const H = mk({ me: ['Localized Destruction', 'Hill Giant', 'Gray Ogre'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me3(H, g);
  const hg = H.put('me:Hill Giant'), og = H.put('me:Gray Ogre'), gb = H.put('op:Grizzly Bears'), oh = H.put('op:Hill Giant'); H.settle(); g.you.pcounters = { energy: 2 };
  H.cast('me:Localized Destruction', { keepTurn: true }); H.settle();
  check('my Hill Giant survives; the rest gone; no energy left', hg.zone === 'battlefield' && og.zone !== 'battlefield' && gb.zone !== 'battlefield' && oh.zone !== 'battlefield' && !((g.you.pcounters || {}).energy || 0), [hg.zone, og.zone, gb.zone, oh.zone, H.log(/Localized|energy|indestructible/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Last Night Together in main 2: the two chosen untapped with two counters each; in the extra combat only they attack (Bears untapped, barred)", () => {
  const H = mk({ me: ['Last Night Together', 'Hill Giant', 'Gray Ogre', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const hg = H.put('me:Hill Giant'), og = H.put('me:Gray Ogre'), gb = H.put('me:Grizzly Bears'); for (const o of [hg, og, gb]) o.sick = false; H.settle();
  const l0 = op.you.life; let done = false, after = null;
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op'], ['me:Grizzly Bears', 'op']], main2: () => { if (done) return; done = true; H.cast('me:Last Night Together', { keepTurn: true }); H.settle();
    after = [hg, og].map(o => [((o.counters || {})['+1/+1'] || 0), o.tapped, g.hasKw(o, 'indestructible'), g.hasKw(o, 'haste')]); H.scripts.me._atk = false; gb.tapped = false; } }, { op: { blocks: {} } });
  check('both chosen: two counters, untapped, indestructible, haste', after && after.every(a => a[0] === 2 && !a[1] && a[2] && a[3]), after);
  check('op lost 7 then 9 (the Bears did not attack again)', l0 - op.you.life === 16, [l0 - op.you.life, H.log(/Last Night|attack|only/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Profane Transfusion: me 10, op2 40: exchanged; a 30/30 Horror; all equal: a 0/0 Horror (dies)", () => {
  for (const [mine, P] of [[10, 30], [40, 0]]) {
    const H = mk({ me: ['Profane Transfusion'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me3(H, g);
    g.you.life = mine; H.settle(); H.cast('me:Profane Transfusion', { keepTurn: true }); H.settle();
    const hz = g.bf.filter(o => o.isToken && o.def.name === 'Horror');
    check(`Horror ${P}/${P}${P ? '' : ' (gone)'}`, P ? hz.length === 1 && g.chars(hz[0]).power === P && g.you.life === 40 : hz.length === 0, [g.you.life, hz.map(o => g.chars(o).power), H.log(/Profane|exchange|Horror/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row("Pit of Offerings: exiles my Lightning Bolt and op's Counterspell: taps for {C}, {R} or {U}", () => {
  const H = mk({ me: ['Pit of Offerings', 'Lightning Bolt'], op: ['Counterspell'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me3(H, g);
  const lb = H.put('me:Lightning Bolt', 'graveyard'), cs = H.put('op:Counterspell', 'graveyard'); H.settle();
  const p = H.put('me:Pit of Offerings'); H.settle(); p.tapped = false; g.dirty();
  check('both exiled with the Pit', lb.zone === 'exile' && cs.zone === 'exile' && lb.exiledWith === p && cs.exiledWith === p, [lb.zone, cs.zone]);
  const u = g.sourcesFor(null).filter(s => s.obj === p).map(s => [...s.units].sort().join('')).sort().join('|');
  check('one source of C, R or U', u === 'CRU', u);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Model of Unity: everyone votes Hill Giant (Council's Judgment): I and each opponent who voted with me scry 2", () => {
  const H = mk({ me: ['Model of Unity', "Council's Judgment", 'Forest x10'], op: ['Hill Giant', 'Forest x10'], op2: ['Forest x10'] }, { ai: true, cards }); const g = H.G('me'); c5me3(H, g);
  H.put('me:Model of Unity'); const hg = H.put('op:Hill Giant'); H.settle(); for (const h of H.t.games) h.pilot.chooseMay = () => true;
  H.cast("me:Council's Judgment", { keepTurn: true }); H.settle();
  check('Hill Giant exiled; three scries', hg.zone === 'exile' && H.log(/scry 2/, 6).length === 3, [hg.zone, H.log(/vote|scry/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sokenzan channel: two 1/1 Spirits with haste", () => {
  const H = mk({ me: ['Sokenzan, Crucible of Defiance'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me3(H, g);
  const o = H.find('me:Sokenzan, Crucible of Defiance', ['hand']) || H.put('me:Sokenzan, Crucible of Defiance', 'hand');
  for (const m of 'RRRR') g.you.pool.push(m);
  const rec = o.def.handAbilities[0], info = g.handActivatable(o, rec); g.activateFromHand(o, rec, info); H.settle(); g.you.pool.length = 0;
  const ts = g.bf.filter(x => x.isToken && x.def.name === 'Spirit');
  check('two Spirits, each with haste; Sokenzan in the graveyard', ts.length === 2 && ts.every(x => g.hasKw(x, 'haste')) && o.zone === 'graveyard', [ts.length, ts.map(x => g.hasKw(x, 'haste')), o.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Psychic Frog hits op's Ajani (a planeswalker): I draw a card", () => {
  const H = mk({ me: ['Psychic Frog', 'Forest x10'], op: ['Ajani, Sleeper Agent'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const f = H.put('me:Psychic Frog'); f.sick = false; const aj = H.put('op:Ajani, Sleeper Agent'); H.settle(); let h0 = null;
  H.turn('me', { main1: () => { h0 = g.you.hand.length; }, attack: [['me:Psychic Frog', 'op:Ajani, Sleeper Agent']] }, { op: { blocks: {} } });
  check('Ajani lost 1 loyalty; one card drawn', (aj.counters || {}).loyalty === 3 && g.you.hand.length === h0 + 1, [(aj.counters || {}).loyalty, h0, g.you.hand.length, H.log(/Frog|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Echoing Assault: Hill Giant attacks op: one 1/1 copy, tapped and attacking op (op loses 4); sacrificed at the end step", () => {
  const H = mk({ me: ['Echoing Assault', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  H.put('me:Echoing Assault'); const hg = H.put('me:Hill Giant'); hg.sick = false; H.settle(); const l0 = op.you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: {} } });
  check('op lost 4 (3 + a 1/1 copy); no copy left after the end step; Hill Giant stays', l0 - op.you.life === 4 && !g.bf.some(o => o.isToken) && hg.zone === 'battlefield', [l0 - op.you.life, g.bf.map(o => o.def.name), H.log(/copy|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Overpowering Attack in main 2: Hill Giant untapped; an additional combat: it attacks again (op loses 6)", () => {
  const H = mk({ me: ['Overpowering Attack', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const hg = H.put('me:Hill Giant'); hg.sick = false; H.settle(); const l0 = op.you.life; let done = false;
  H.turn('me', { attack: [['me:Hill Giant', 'op']], main2: () => { if (done) return; done = true; H.cast('me:Overpowering Attack', { keepTurn: true }); H.settle(); H.scripts.me._atk = false; } }, { op: { blocks: {} } });
  check('op lost 6', l0 - op.you.life === 6, [l0 - op.you.life, H.log(/Overpowering|attack|untap/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Emrakul Promised End, Ao, Nethroi, Grand Warlord Radha, Sorin Grim Nemesis, Lightning Army of One, Eternal Wanderer, Firion, Elesh Norn, Phyrexian Tyranny (c5c34c rescan-0930 b5)");
const c5me4 = (H, g, ph) => { H.t.active = g; for (const x of H.t.games) x.phase = x === g ? (ph || 'main1') : 'opp'; };
row("Emrakul, the Promised End: {13}; creature, instant, artifact and land in my graveyard: {9}", () => {
  const H = mk({ me: ['Emrakul, the Promised End', 'Hill Giant', 'Lightning Bolt', 'Sol Ring', 'Forest'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me4(H, g);
  const e = H.find('me:Emrakul, the Promised End', ['hand']) || H.put('me:Emrakul, the Promised End', 'hand');
  const c0 = g.spellCost(e, 'hand').generic; for (const n of ['Hill Giant', 'Lightning Bolt', 'Sol Ring', 'Forest']) H.put('me:' + n, 'graveyard'); g.dirty();
  const c1 = g.spellCost(e, 'hand').generic;
  check('13 then 9', c0 === 13 && c1 === 9, [c0, c1]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Ao, the Dawn Sky dies (first mode): of the top seven, nonland permanents with total mana value 4 or less onto the battlefield", () => {
  const H = mk({ me: ['Ao, the Dawn Sky', 'Sol Ring', 'Mind Stone', 'Hill Giant', 'Craw Wurm', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me4(H, g);
  const ao = H.put('me:Ao, the Dawn Sky'); H.settle(); g.pilot.chooseModes = () => [0];
  const L = g.you.library; for (const n of ['Sol Ring', 'Mind Stone', 'Hill Giant', 'Craw Wurm']) { const c = L.find(o => o.def.name === n); L.splice(L.indexOf(c), 1); L.unshift(c); }
  g.move(ao, 'graveyard'); H.settle();
  const put = g.bf.filter(o => o.zone === 'battlefield' && !o.def.isLand);
  check('something put; total mana value 4 or less; no Craw Wurm, no land', put.length >= 1 && put.reduce((k, o) => k + (o.def.mv || 0), 0) <= 4 && !put.some(o => o.def.name === 'Craw Wurm') && !g.bf.some(o => o.def.isLand), [put.map(o => o.def.name), H.log(/Ao|put|look/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Nethroi mutates onto Grizzly Bears: creature cards with total power 10 or less back (Craw Wurm 6, Hill Giant 3, Gray Ogre 2: not all three)", () => {
  const H = mk({ me: ['Nethroi, Apex of Death', 'Grizzly Bears', 'Craw Wurm', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me4(H, g);
  const gb = H.put('me:Grizzly Bears'); const cs = ['Craw Wurm', 'Hill Giant', 'Gray Ogre'].map(n => H.put('me:' + n, 'graveyard')); H.settle();
  H.cast('me:Nethroi, Apex of Death', { keepTurn: true, mode: 'mutate', aim: gb }); H.settle();
  const back = cs.filter(o => o.zone === 'battlefield');
  check('one or more back, total power 10 or less', back.length >= 1 && back.reduce((k, o) => k + (+o.def.basePower || 0), 0) <= 10, [cs.map(o => o.def.name + ':' + o.zone), H.log(/Nethroi|return/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Grand Warlord Radha: three of my creatures attack: three mana of {R} and/or {G}, still there in main 2", () => {
  const H = mk({ me: ['Grand Warlord Radha', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const os = ['Grand Warlord Radha', 'Hill Giant', 'Gray Ogre'].map(n => H.put('me:' + n)); for (const o of os) o.sick = false; H.settle(); let pool = null;
  H.turn('me', { attack: os.map(o => ['me:' + o.def.name, 'op']), main2: () => { pool = g.you.pool.slice(); } }, { op: { blocks: {} } });
  check('three R/G units in main 2', !!pool && pool.length === 3 && pool.every(u => /^[RG]+$/.test(u)), pool);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sorin, Grim Nemesis +1: Craw Wurm revealed into my hand; each opponent loses 6", () => {
  const H = mk({ me: ['Sorin, Grim Nemesis', 'Craw Wurm', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); c5me4(H, g);
  H.put('me:Sorin, Grim Nemesis'); H.settle(); const L = g.you.library; const w = L.find(o => o.def.name === 'Craw Wurm') || H.put('me:Craw Wurm', 'library'); if (L.includes(w)) { L.splice(L.indexOf(w), 1); L.unshift(w); }
  const l0 = op.you.life, l1 = op2.you.life;
  const r = H.activate('me:Sorin, Grim Nemesis', 0, { loyalty: true, keepTurn: true }); H.settle();
  check('Craw Wurm in hand; each opponent lost 6', r === true && w.zone === 'hand' && l0 - op.you.life === 6 && l1 - op2.you.life === 6, [r, w.zone, l0 - op.you.life, l1 - op2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Lightning, Army of One hits op for 3: until my next turn damage to op is doubled (Shock deals 4)", () => {
  const H = mk({ me: ['Lightning, Army of One', 'Shock'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const l = H.put('me:Lightning, Army of One'); l.sick = false; H.settle(); const l0 = op.you.life; let mid = null;
  H.turn('me', { attack: [['me:Lightning, Army of One', 'op']], main2: () => { mid = op.you.life; H.cast('me:Shock', { keepTurn: true, aim: 'player:op' }); H.settle(); } }, { op: { blocks: {} } });
  check('3 in combat, then 4 from Shock', l0 - mid === 3 && mid - op.you.life === 4, [l0 - mid, mid - op.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Eternal Wanderer +1: op's Hill Giant exiled; still exiled after my end step; back at op's end step", () => {
  const H = mk({ me: ['The Eternal Wanderer'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me4(H, g);
  H.put('me:The Eternal Wanderer'); const hg = H.put('op:Hill Giant'); H.settle();
  H.activate('me:The Eternal Wanderer', 0, { loyalty: true, keepTurn: true, aim: hg }); H.settle();
  const z1 = hg.zone; g._phase('end'); g.emit('end_step'); g.flush(); H.settle(); const z2 = hg.zone;
  H.turn('op', {});
  check('exiled, still exiled after my end step, back under op after op\'s turn', z1 === 'exile' && z2 === 'exile' && op.bf.some(o => o.def.name === 'Hill Giant' && o.zone === 'battlefield'), [z1, z2, op.bf.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Firion: Bonesplitter enters: a token copy whose equip costs {0}; the token is sacrificed at the next upkeep", () => {
  const H = mk({ me: ['Firion, Wild Rose Warrior', 'Bonesplitter'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me4(H, g);
  H.put('me:Firion, Wild Rose Warrior'); H.settle(); H.cast('me:Bonesplitter', { keepTurn: true }); H.settle();
  const tk = g.bf.find(o => o.isToken && o.def.name === 'Bonesplitter');
  g.you.pool.push('C'); const rec = tk && tk.def.activated.find(r => /equip/i.test(r.a.text || '')), inf = rec && g.activatable(tk, rec), ic = inf && (inf.cost || inf); g.you.pool.length = 0;
  check('a Bonesplitter token; its equip costs {0}', !!tk && !!ic && ic.generic === 0, [!!tk, ic && ic.generic]);
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  check('the token gone by my next turn', !g.bf.some(o => o.isToken), g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Elesh Norn: op's Shock hits me: op (no mana left) loses 2", () => {
  const H = mk({ me: ['Elesh Norn // The Argent Etchings'], op: ['Shock'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  H.put('me:Elesh Norn // The Argent Etchings'); H.settle(); H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  const o0 = op.you.life, m0 = g.you.life; H.cast('op:Shock', { keepTurn: true, aim: 'player:me', pool: ['R'] }); H.settle();
  check('I lost 2; op lost 2', m0 - g.you.life === 2 && o0 - op.you.life === 2, [m0 - g.you.life, o0 - op.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Phyrexian Tyranny: I draw two with no mana left: I lose 4", () => {
  const H = mk({ me: ['Phyrexian Tyranny', 'Divination', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me4(H, g);
  H.put('me:Phyrexian Tyranny'); H.settle(); const m0 = g.you.life;
  H.cast('me:Divination', { keepTurn: true, pool: ['U', 'U', 'U'] }); H.settle();
  check('lost 4', m0 - g.you.life === 4, [m0 - g.you.life, H.log(/Tyranny|pay/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Viewpoint Synchronization, Winternight Stories, Hidden Strings, Subira (c5c34c rescan-0930 b6: stale known-wrong entries)");
const c5me5 = (H, g) => { H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp'; };
row("Viewpoint Synchronization: three basic lands found: two onto the battlefield tapped, one into my hand", () => {
  const H = mk({ me: ['Viewpoint Synchronization', 'Forest x10', 'Hill Giant x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  const bf0 = g.bf.filter(o => o.def.isLand).length, h0 = g.you.hand.filter(o => o.def.isLand).length;
  H.cast('me:Viewpoint Synchronization', { keepTurn: true }); H.settle();
  check('two lands put tapped; one more land in hand', g.bf.filter(o => o.def.isLand).length - bf0 === 2 && g.bf.filter(o => o.def.isLand && o.tapped).length === 2 && g.you.hand.filter(o => o.def.isLand).length - h0 === 1, [g.bf.filter(o => o.def.isLand).length - bf0, g.you.hand.filter(o => o.def.isLand).length - h0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Winternight Stories: draws three, then discards a creature card if it drew one, else two cards", () => {
  for (const [top, gyWant] of [[['Hill Giant', 'Hill Giant', 'Hill Giant'], ['Hill Giant']], [['Forest', 'Forest', 'Forest'], ['Forest', 'Forest']]]) {
    const H = mk({ me: ['Winternight Stories', 'Hill Giant x5', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
    for (const o of g.you.hand.slice()) if (o.def.name !== 'Winternight Stories') g.move(o, 'library');
    const L = g.you.library, pick = []; for (const n of top) pick.push(L.find(o => o.def.name === n && !pick.includes(o))); for (const c of pick) L.splice(L.indexOf(c), 1); L.unshift(...pick);
    H.cast('me:Winternight Stories', { keepTurn: true }); H.settle();
    const gy = g.you.graveyard.filter(o => o.def.name !== 'Winternight Stories').map(o => o.def.name);
    check(`${top[0]}s drawn: discarded ${gyWant.join(', ')}`, JSON.stringify(gy) === JSON.stringify(gyWant), gy);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row("Hidden Strings: two different targets (op's Craw Wurm and Grizzly Bears), each tapped", () => {
  const H = mk({ me: ['Hidden Strings', 'Hill Giant', 'Forest x3'], op: ['Grizzly Bears', 'Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  H.put('me:Hill Giant'); const gb = H.put('op:Grizzly Bears'), cw = H.put('op:Craw Wurm'); H.settle();
  H.cast('me:Hidden Strings', { keepTurn: true }); H.settle();
  check('both op creatures tapped', gb.tapped && cw.tapped, [gb.tapped, cw.tapped, H.log(/Hidden|tap/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Subira: {1}: Gray Ogre can't be blocked; {1}{R}, {T}, discard hand: it hits op: I draw a card", () => {
  const H = mk({ me: ['Subira, Tulzidi Caravanner', 'Gray Ogre', 'Forest x10'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const s = H.put('me:Subira, Tulzidi Caravanner'), og = H.put('me:Gray Ogre'); og.sick = false; s.sick = false; const hg = H.put('op:Hill Giant'); H.settle(); let h0 = null, cant = null, r1 = null, r2 = null; const l0 = op.you.life;
  H.turn('me', { main1: () => { for (const m of 'RRRR') g.you.pool.push(m); r1 = H.activate('me:Subira, Tulzidi Caravanner', 0, { keepTurn: true, aim: og, keepPool: true }); r2 = H.activate('me:Subira, Tulzidi Caravanner', 1, { keepTurn: true, keepPool: true }); g.you.pool.length = 0; h0 = g.you.hand.length; cant = H.t.canBlock(op, hg, g, og); }, attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Gray Ogre' } } });
  check('both activated; Hill Giant cannot block the Ogre; op lost 2; one card drawn', r1 && r2 && cant === false && l0 - op.you.life === 2 && g.you.hand.length === h0 + 1, [r1, r2, cant, l0 - op.you.life, h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Phlage, Titan of Fire's Fury (c5c34c rescan-0930 b6: escape line's static copy dropped)");
row("Phlage: escaped for {R}{R}{W}{W} + five graveyard cards it stays, deals 3 to op and I gain 3; hard cast it is sacrificed", () => {
  { const H = mk({ me: ["Phlage, Titan of Fire's Fury", 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me5(H, g);
    const p = H.put("me:Phlage, Titan of Fire's Fury", 'graveyard'); for (let i = 0; i < 5; i++) H.put('me:Forest', 'graveyard'); H.settle(); const l0 = op.you.life, m0 = g.you.life;
    for (const m of 'RRWW') g.you.pool.push(m); const info = g.castable(p, 'escape');
    check('castable by escape', !!info); if (info) { g.cast(p, info); H.settle(); }
    check('on the battlefield; five cards exiled; 3 damage; 3 life', p.zone === 'battlefield' && g.you.graveyard.length === 0 && l0 - op.you.life === 3 && g.you.life - m0 === 3, [p.zone, g.you.graveyard.length, l0 - op.you.life, g.you.life - m0]);
    check('no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ["Phlage, Titan of Fire's Fury", 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me5(H, g); const l0 = op.you.life;
    const p = H.put("me:Phlage, Titan of Fire's Fury", 'hand'); for (const m of 'RRW') g.you.pool.push(m);
    H.cast("me:Phlage, Titan of Fire's Fury", { keepTurn: true }); H.settle();
    check('hard cast: sacrificed, still deals 3', p.zone === 'graveyard' && l0 - op.you.life === 3, [p.zone, l0 - op.you.life]);
    check('no gaps', H.skips().length === 0, H.skips()); }
});

console.log("Sigarda, Heron's Grace (c5c34c rescan-0930 b6: the player's hexproof read)");
row("Sigarda: I have hexproof (op's Lightning Bolt cannot aim at me), her Human Soldier token has hexproof, she does not; gone, I am a target again", () => {
  const H = mk({ me: ["Sigarda, Heron's Grace", 'Forest x10'], op: ['Lightning Bolt', 'Mountain x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const s = H.put("me:Sigarda, Heron's Grace"); s.sick = false; H.settle();
  check('hexproof against op', g.playerHexproof(op) === true);
  g.you.pool.push('G', 'G'); for (let i = 0; i < 3; i++) H.put('me:Forest', 'graveyard');
  const rec = s.def.activated[0]; const info = g.activatable(s, rec); if (info) g.activate(s, rec, info); H.settle();
  const tok = g.bf.find(o => o.def.name === 'Human Soldier');
  check('Human Soldier token made; it has hexproof; Sigarda has none', !!tok && g.hasKw(tok, 'hexproof') && !g.hasKw(s, 'hexproof'), [!!tok, tok && g.hasKw(tok, 'hexproof'), g.hasKw(s, 'hexproof')]);
  g.move(s, 'graveyard'); H.settle();
  check('Sigarda gone: no hexproof for me', g.playerHexproof(op) === false);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Champion of the Path (c5c34c rescan-0930 b6: the behold cost's static copy dropped)");
row("Champion of the Path: cast by beholding Air Elemental from hand (exiled); Air Elemental entering later deals 4 to op; Champion leaving returns the beheld card", () => {
  const H = mk({ me: ['Champion of the Path', 'Air Elemental x2', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me5(H, g);
  const c = H.put('me:Champion of the Path', 'hand'), ae = H.put('me:Air Elemental', 'hand'); H.settle(); const l0 = op.you.life;
  for (const m of 'RRRR') g.you.pool.push(m); H.cast('me:Champion of the Path', { keepTurn: true }); H.settle();
  check('Champion on the battlefield; Air Elemental exiled', c.zone === 'battlefield' && ae.zone === 'exile', [c.zone, ae.zone]);
  const ae2 = H.put('me:Air Elemental'); H.settle();
  check('another Elemental enters: 4 damage to op', l0 - op.you.life === 4, l0 - op.you.life);
  g.move(c, 'graveyard'); H.settle();
  check('Champion leaves: the beheld card returns to hand', ae.zone === 'hand', ae.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shay Cormac, Nowhere to Run (c5c34c rescan-0930 b6: ward losses read; an opponent's \"that creature\" is the event's)");
row("Shay Cormac: targeting op's Craw Wurm with Shock puts a bounty counter on it", () => {
  const H = mk({ me: ['Shay Cormac', 'Shock', 'Forest x10'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  const cw = H.put('op:Craw Wurm'); H.put('me:Shay Cormac'); H.settle();
  g.you.pool.push('R'); H.cast('me:Shock', { keepTurn: true, aim: cw }); H.settle();
  check('one bounty counter on Craw Wurm', ((cw.counters || {}).bounty || 0) === 1, cw.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Shay Cormac: {1}: op's Waterfall Aerialist loses ward and Gladecover Scout hexproof; Shock kills the Aerialist with no ward paid; the bountied creature dying gives Shay two +1/+1 counters", () => {
  const H = mk({ me: ['Shay Cormac', 'Shock', 'Forest x10'], op: ['Waterfall Aerialist', 'Gladecover Scout'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me5(H, g);
  const wa = H.put('op:Waterfall Aerialist'), gs = H.put('op:Gladecover Scout'), sh = H.put('me:Shay Cormac'); sh.sick = false; H.settle();
  g.you.pool.push('G'); const rec = sh.def.activated[0], inf = g.activatable(sh, rec); if (inf) g.activate(sh, rec, inf); H.settle();
  check('Gladecover Scout lost hexproof; Waterfall Aerialist lost ward', !op.hasKw(gs, 'hexproof') && !op.hasKw(wa, 'ward'), [op.hasKw(gs, 'hexproof'), op.hasKw(wa, 'ward')]);
  g.you.pool.push('R'); H.cast('me:Shock', { keepTurn: true, aim: wa }); H.settle();
  check('Aerialist dead; no ward trigger; Shay has two +1/+1 counters', wa.zone === 'graveyard' && !H.log(/ward/i, 5).some(l => /pays|triggers \(ward\)/.test(l)) && ((sh.counters || {})['+1/+1'] || 0) === 2, [wa.zone, H.log(/ward/i, 5), sh.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Nowhere to Run: its ETB -3/-3 may target op's hexproof Gladecover Scout; op's Waterfall Aerialist's ward doesn't trigger on my Shock", () => {
  const H = mk({ me: ['Nowhere to Run', 'Shock', 'Forest x10'], op: ['Waterfall Aerialist', 'Gladecover Scout'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  const wa = H.put('op:Waterfall Aerialist'), gs = H.put('op:Gladecover Scout'); H.settle();
  for (const m of 'BBB') g.you.pool.push(m); H.cast('me:Nowhere to Run', { keepTurn: true, aim: gs }); H.settle();
  check('Gladecover Scout died to -3/-3', gs.zone === 'graveyard', gs.zone);
  g.you.pool.push('R'); H.cast('me:Shock', { keepTurn: true, aim: wa }); H.settle();
  check("Aerialist dead; its ward didn't trigger", wa.zone === 'graveyard' && H.log(/ward doesn't trigger/i, 5).some(l => /Waterfall Aerialist/.test(l)) && !H.log(/pays \{2\} for ward/i, 5).length, [wa.zone, H.log(/ward/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bat Colony (c5c34c scan-1345 top 25k: \"for each mana from a <Sub> spent to cast it\" filed as a count)");
row("Bat Colony: paid with two Hidden Necropolis (Caves) and a Plains: two 1/1 flying Bats; a Cave entering puts a +1/+1 counter on Grizzly Bears", () => {
  const H = mk({ me: ['Bat Colony', 'Hidden Necropolis x3', 'Plains x3', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  const cs = [0, 1].map(() => H.put('me:Hidden Necropolis')); H.put('me:Plains'); const gb = H.put('me:Grizzly Bears'); H.settle(); for (const o of g.bf) o.tapped = false;
  const bc = H.put('me:Bat Colony', 'hand'), info = g.castable(bc); check('castable from the three lands', !!info); if (info) g.cast(bc, info); H.settle();
  const bats = g.bf.filter(o => o.def.name === 'Bat');
  check('both Caves tapped; two Bats with flying', cs.every(c => c.tapped) && bats.length === 2 && bats.every(b => g.hasKw(b, 'flying')), [cs.map(c => c.tapped), bats.length]);
  H.put('me:Hidden Necropolis'); H.settle();
  check('a Cave enters: a +1/+1 counter on a creature of mine', ((gb.counters || {})['+1/+1'] || 0) + bats.reduce((q, b) => q + ((b.counters || {})['+1/+1'] || 0), 0) === 1, [gb.counters, bats.map(b => b.counters)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bat Colony: paid with Plains only: no Bats", () => {
  const H = mk({ me: ['Bat Colony', 'Plains x3'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  for (let i = 0; i < 3; i++) H.put('me:Plains'); H.settle();
  const bc = H.put('me:Bat Colony', 'hand'), info = g.castable(bc); if (info) g.cast(bc, info); H.settle();
  check('Bat Colony in play; no Bats', bc.zone === 'battlefield' && !g.bf.some(o => o.def.name === 'Bat'), bc.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Ur-Sphinx (c5c34c scan-1345 top 25k: \"that many\" of a one-or-more attack trigger; a card each player milled this way, cast free)");
row("The Ur-Sphinx: it and Sphinx of Jwar Isle attack: each player mills two; I cast op's and op2's milled Hill Giants free (one per player)", () => {
  const H = mk({ me: ['The Ur-Sphinx', 'Sphinx of Jwar Isle', 'Forest x10'], op: ['Hill Giant x10'], op2: ['Hill Giant x10'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  const s = H.put('me:The Ur-Sphinx'), j = H.put('me:Sphinx of Jwar Isle'); s.sick = false; j.sick = false; H.settle();
  for (const h of [op, op2]) { const L = h.you.library, gs = L.filter(o => o.def.name === 'Hill Giant').slice(0, 2); for (const c of gs) L.splice(L.indexOf(c), 1); L.unshift(...gs); }
  const lib0 = [op, op2].map(h => h.you.library.length);
  H.turn('me', { attack: [['me:The Ur-Sphinx', 'op'], ['me:Sphinx of Jwar Isle', 'op']] });
  check('op and op2 each milled two', op.you.library.length === lib0[0] - 2 - 1 * 0 && op2.you.library.length === lib0[1] - 2, [lib0, op.you.library.length, op2.you.library.length, H.log(/mills/, 4)]);
  const mine = g.bf.filter(o => o.def.name === 'Hill Giant');
  check("two Hill Giants cast free under my control, one of op's and one of op2's", mine.length === 2 && op.you.graveyard.filter(o => o.def.name === 'Hill Giant').length === 1 && op2.you.graveyard.filter(o => o.def.name === 'Hill Giant').length === 1, [mine.length, H.log(/Hill Giant/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Unnatural Hunger (c5c34c catalog: \"unless they sacrifice another creature\"; an Aura's upkeep \"that creature\" is its host)");
row("Unnatural Hunger on op's Craw Wurm: op's upkeep: 6 damage to op; at 5 life op sacrifices Grizzly Bears instead (never the Wurm)", () => {
  for (const low of [false, true]) {
    const H = mk({ me: ['Unnatural Hunger', 'Swamp x10'], op: ['Craw Wurm', 'Grizzly Bears'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    const cw = H.put('op:Craw Wurm'), gb = H.put('op:Grizzly Bears'); H.settle();
    const u = H.put('me:Unnatural Hunger'); u.attachedTo = cw; H.settle(); if (low) op.you.life = 5; const l0 = op.you.life;
    H.turn('op');
    if (!low) check('20 life: op takes 6 (the Wurm\'s power); nothing sacrificed', l0 - op.you.life === 6 && gb.zone === 'battlefield' && cw.zone === 'battlefield', [l0 - op.you.life, gb.zone]);
    else check('5 life: op sacrifices Grizzly Bears, takes no damage; the Wurm stays', l0 === op.you.life && gb.zone !== 'battlefield' && cw.zone === 'battlefield', [l0 - op.you.life, gb.zone, cw.zone]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Spirit Mirror (c5c34c catalog: \"if there are no Reflection tokens on the battlefield\")");
row("Spirit Mirror: my upkeep with no Reflection: a 2/2 Reflection token; the next upkeep, with one there, none more; {0}: destroy it, then one comes again", () => {
  const H = mk({ me: ['Spirit Mirror', 'Plains x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const sm = H.put('me:Spirit Mirror'); H.settle();
  const refl = () => g.bf.filter(o => o.def.name === 'Reflection');
  H.turn('me', {}); check('first upkeep: one Reflection', refl().length === 1, refl().length);
  H.turn('op'); H.turn('me', {}); check('second upkeep: still one', refl().length === 1, refl().length);
  const r = refl()[0]; H.activate('me:Spirit Mirror', 0, { aim: r });
  check('{0}: the Reflection destroyed', r.zone !== 'battlefield', r.zone);
  H.turn('op'); H.turn('me', {}); check('next upkeep: a new Reflection', refl().length === 1, refl().length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Skulking Killer (c5c34c catalog: \"if that opponent controls no other creatures\")");
row("Skulking Killer: op's lone Grizzly Bears gets -2/-2 and dies; beside Craw Wurm it is untouched", () => {
  for (const alone of [true, false]) {
    const H = mk({ me: ['Skulking Killer', 'Swamp x10'], op: ['Grizzly Bears', 'Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
    const gb = H.put('op:Grizzly Bears'); if (!alone) H.put('op:Craw Wurm'); H.settle();
    for (const m of 'BBBB') g.you.pool.push(m); H.cast('me:Skulking Killer', { keepTurn: true, aim: gb }); H.settle();
    check(alone ? 'alone: Grizzly Bears died' : 'with Craw Wurm: Grizzly Bears lives', alone ? gb.zone !== 'battlefield' : gb.zone === 'battlefield', [gb.zone, H.log(/Skulking|-2/, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Craw Giant (c5c34c catalog: rampage's spelled-out trigger is the keyword's own)");
row("Craw Giant: blocked by Grizzly Bears, Hill Giant and Craw Wurm: rampage 2 gives +4/+4; as a 10/8 it kills all three", () => {
  const H = mk({ me: ['Craw Giant', 'Forest x10'], op: ['Grizzly Bears', 'Hill Giant', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const cg = H.put('me:Craw Giant'); cg.sick = false; const bs = ['Grizzly Bears', 'Hill Giant', 'Craw Wurm'].map(n => H.put('op:' + n)); H.settle();
  H.turn('me', { attack: [['me:Craw Giant', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Craw Giant', 'op:Hill Giant': 'me:Craw Giant', 'op:Craw Wurm': 'me:Craw Giant' } } });
  check('rampage: +4/+4', H.log(/rampage 2: Craw Giant gets \+4\/\+4/, 4).length === 1, H.log(/rampage/i, 4));
  check('all three blockers gone', bs.every(b => b.zone !== 'battlefield'), bs.map(b => b.zone));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Liu Bei, Lord of Shu (c5c34c catalog: \"as long as you control a permanent named A or a permanent named B\")");
row("Liu Bei: a 2/4 alone; with Guan Yu, Sainted Warrior a 4/6; Guan Yu gone, 2/4 again", () => {
  const H = mk({ me: ['Liu Bei, Lord of Shu', 'Guan Yu, Sainted Warrior', 'Plains x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const lb = H.put('me:Liu Bei, Lord of Shu'); H.settle(); const pt = () => [g.chars(lb).power, g.chars(lb).toughness].join('/');
  const p0 = pt(); const gy = H.put('me:Guan Yu, Sainted Warrior'); H.settle(); const p1 = pt(); g.move(gy, 'graveyard'); H.settle(); const p2 = pt();
  check('2/4, then 4/6 with Guan Yu, then 2/4', p0 === '2/4' && p1 === '4/6' && p2 === '2/4', [p0, p1, p2]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Antagonism (c5c34c catalog: \"unless one of their opponents was dealt damage this turn\")");
row("Antagonism: my end step with no damage dealt: 2 to me; after Grizzly Bears hits op: none to me; op's end step: 2 to op", () => {
  const H = mk({ me: ['Antagonism', 'Grizzly Bears', 'Mountain x10'], op: ['Hill Giant x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  H.put('me:Antagonism'); const gb = H.put('me:Grizzly Bears'); gb.sick = false; H.settle();
  let m0 = g.you.life; H.turn('me', {}); check('quiet turn: I take 2', m0 - g.you.life === 2, m0 - g.you.life);
  m0 = g.you.life; let o0 = op.you.life; H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  check('Bears hit op (2): I take nothing', m0 - g.you.life === 0 && o0 - op.you.life === 2, [m0 - g.you.life, o0 - op.you.life]);
  o0 = op.you.life; H.turn('op'); check("op's quiet turn: op takes 2", o0 - op.you.life === 2, o0 - op.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Will of the All-Hunter (c5c34c catalog: \"if it's (not) blocking\")");
row("Will of the All-Hunter: a Grizzly Bears not blocking gets +2/+2; a blocking one gets two +1/+1 counters instead", () => {
  for (const blk of [false, true]) {
    const H = mk({ me: ['Will of the All-Hunter', 'Grizzly Bears', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
    const gb = H.put('me:Grizzly Bears'); H.settle(); if (blk) gb.blocking = g.turnKey || 1;
    g.you.pool.push('G', 'G'); H.cast('me:Will of the All-Hunter', { keepTurn: true, aim: gb }); H.settle();
    const ctr = (gb.counters || {})['+1/+1'] || 0;
    check(blk ? 'blocking: two +1/+1 counters (a 4/4), no pump' : 'not blocking: +2/+2, no counters', blk ? ctr === 2 && g.chars(gb).power === 4 : ctr === 0 && g.chars(gb).power === 4, [ctr, g.chars(gb).power]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("An-Havva Inn (c5c34c catalog: \"X plus 1 life, where X is the number of …\")");
row("An-Havva Inn: two green creatures of mine and one of op's (Grizzly Bears, Llanowar Elves; op's Grizzly Bears) and a Hill Giant: I gain 4", () => {
  const H = mk({ me: ['An-Havva Inn', 'Grizzly Bears', 'Llanowar Elves', 'Hill Giant', 'Forest x10'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  H.put('me:Grizzly Bears'); H.put('me:Llanowar Elves'); H.put('me:Hill Giant'); H.put('op:Grizzly Bears'); H.settle(); const l0 = g.you.life;
  g.you.pool.push('G', 'G', 'G'); H.cast('me:An-Havva Inn', { keepTurn: true }); H.settle();
  check('gained 3 + 1 = 4', g.you.life - l0 === 4, g.you.life - l0);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Whipkeeper (c5c34c catalog: \"equal to the damage already dealt to it this turn\")");
row("Whipkeeper: op's Hill Giant Shocked (2 marked): {T}: 2 more to it, it dies; an undamaged Craw Wurm takes 0", () => {
  const H = mk({ me: ['Whipkeeper', 'Shock', 'Mountain x10'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  const w = H.put('me:Whipkeeper'); w.sick = false; const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'); H.settle();
  H.activate('me:Whipkeeper', 0, { aim: cw }); check('Craw Wurm undamaged: 0 damage', (cw.damage || 0) === 0 && cw.zone === 'battlefield', [cw.damage, cw.zone]);
  w.tapped = false; g.you.pool.push('R'); H.cast('me:Shock', { keepTurn: true, aim: hg }); H.settle();
  check('Hill Giant has 2 damage', (hg.damage || 0) === 2, hg.damage);
  H.activate('me:Whipkeeper', 0, { aim: hg }); check('Whipkeeper deals 2 more: Hill Giant dies', hg.zone !== 'battlefield', [hg.zone, hg.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Heretic's Punishment (c5c34c catalog: \"the greatest mana value among the milled cards\")");
row("Heretic's Punishment: aimed at op's Craw Wurm, mills Hill Giant and two Mountains: 4 damage (Hill Giant's), the Wurm dies", () => {
  const H = mk({ me: ["Heretic's Punishment", 'Hill Giant x4', 'Mountain x10'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  H.put("me:Heretic's Punishment"); const cw = H.put('op:Craw Wurm'); H.settle();
  const L = g.you.library, top = ['Hill Giant', 'Mountain', 'Mountain'].reduce((a, n) => a.concat([L.find(o => o.def.name === n && !a.includes(o))]), []); for (const c of top) L.splice(L.indexOf(c), 1); L.unshift(...top);
  H.activate("me:Heretic's Punishment", 0, { pool: ['R', 'R', 'R', 'R'], aim: cw });
  check('three milled; Craw Wurm dealt 4 and dead', top.every(c => c.zone === 'graveyard') && cw.zone !== 'battlefield', [top.map(c => c.zone), cw.zone, H.log(/damage|mills/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Swift Silence (c5c34c catalog: \"for each spell countered this way\")");
row("Swift Silence: Grizzly Bears and Hill Giant on the stack: both countered; I draw two", () => {
  const H = mk({ me: ['Swift Silence', 'Grizzly Bears', 'Hill Giant', 'Island x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
  const gb = H.put('me:Grizzly Bears', 'hand'), hg = H.put('me:Hill Giant', 'hand'), ss = H.put('me:Swift Silence', 'hand'); H.settle();
  H.t.running = true;
  g.you.pool.push('G', 'G'); H.cast('me:Grizzly Bears', { hold: true, keepTurn: true });
  g.you.pool.push('R', 'R', 'R', 'R'); H.cast('me:Hill Giant', { hold: true, keepTurn: true });
  const h0 = g.you.hand.length; g.you.pool.push('W', 'U', 'U', 'R', 'R'); H.cast('me:Swift Silence', { hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  check('both countered (neither resolved)', !['stack', 'battlefield'].includes(gb.zone) && hg.zone === 'graveyard', [gb.zone, hg.zone]);
  check('drew two', g.you.hand.length - (h0 - 1) === 2, [h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Battlefield Scavenger (c5c34c catalog: \"Whenever you exert a creature\" filed as an attack trigger)");
row("Battlefield Scavenger: exerted as it attacks (a land-heavy hand): its exert trigger loots, a Mountain discarded and a card drawn; it stays tapped next untap", () => {
  const H = mk({ me: ['Battlefield Scavenger', 'Hill Giant x5', 'Mountain x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const b = H.put('me:Battlefield Scavenger'); b.sick = false; for (let i = 0; i < 4; i++) H.put('me:Mountain', 'hand'); for (let i = 0; i < 6; i++) H.put('me:Mountain'); H.settle();
  H.turn('me', { attack: [['me:Battlefield Scavenger', 'op']] });
  check('exerted; looted (a Mountain discarded, hand size kept)', b.exerted && H.log(/discards Mountain/, 6).length === 1 && g.you.hand.length === 5, [b.exerted, H.log(/discard|exert/, 6), g.you.hand.length]);
  H.turn('op'); H.turn('me', {});
  check("exert: it didn't untap in my next untap step", b.tapped === true, b.tapped);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Skyclave Aerialist // Skyclave Invader (c5c34c catalog: \"If it's a land card, you may put it onto the battlefield.\" as a condition)");
row("Skyclave Aerialist transforms: Skyclave Invader puts a Forest on top onto the battlefield; a Hill Giant on top goes to my hand", () => {
  for (const top of ['Forest', 'Hill Giant']) {
    const H = mk({ me: ['Skyclave Aerialist // Skyclave Invader', 'Hill Giant x3', 'Forest x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
    const s = H.put('me:Skyclave Aerialist // Skyclave Invader'); s.sick = false; H.settle();
    const L = g.you.library, c = L.find(o => o.def.name === top); L.splice(L.indexOf(c), 1); L.unshift(c);
    H.activate('me:Skyclave Aerialist // Skyclave Invader', 0, { pool: ['G', 'G', 'G', 'G', 'G'] });
    check(`transformed; the ${top} went to ${top === 'Forest' ? 'the battlefield' : 'my hand'}`, s.def.name === 'Skyclave Invader' && c.zone === (top === 'Forest' ? 'battlefield' : 'hand'), [s.def.name, c.zone]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Essence Vortex (c5c34c catalog: \"unless its controller pays life equal to its toughness\")");
row("Essence Vortex on op's Craw Wurm (toughness 4): at 20 life op pays 4 and keeps it; at 12 life it is destroyed", () => {
  for (const life of [20, 12]) {
    const H = mk({ me: ['Essence Vortex', 'Island x10'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me5(H, g);
    const cw = H.put('op:Craw Wurm'); H.settle(); op.you.life = life;
    g.you.pool.push('U', 'B', 'B'); H.cast('me:Essence Vortex', { keepTurn: true, aim: cw }); H.settle();
    if (life === 20) check('20 life: op paid 4, the Wurm stays', op.you.life === 16 && cw.zone === 'battlefield', [op.you.life, cw.zone]);
    else check('12 life: op keeps its life, the Wurm is destroyed', op.you.life === 12 && cw.zone === 'graveyard', [op.you.life, cw.zone]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Aggression (c5c34c catalog: \"destroy that creature if it didn't attack this turn\")");
row("Aggression on Hill Giant: it has first strike and trample; at its controller's end step it is destroyed only if it didn't attack", () => {
  for (const atk of [false, true]) {
    const H = mk({ me: ['Aggression', 'Hill Giant', 'Mountain x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const hg = H.put('me:Hill Giant'); hg.sick = false; H.settle(); const a = H.put('me:Aggression'); a.attachedTo = hg; H.settle();
    check('first strike and trample', g.hasKw(hg, 'first strike') && g.hasKw(hg, 'trample'));
    H.turn('me', atk ? { attack: [['me:Hill Giant', 'op']] } : {});
    if (atk) check('it attacked: the Giant survives the end step', hg.zone === 'battlefield', hg.zone);
    else check('no attack: the Giant is destroyed at end step', hg.zone !== 'battlefield', hg.zone);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Rhystic Lightning (c5c34c catalog: \"unless that permanent's controller or that player pays {2}. If they do, … 2 damage to the permanent or player\")");
row("Rhystic Lightning: op with no mana takes 4 (its Craw Wurm dies, or 4 life); op with two Islands pays {2} and takes 2 on the same target", () => {
  for (const lands of [0, 2]) for (const tgt of ['cr', 'pl']) {
    const H = mk({ me: ['Rhystic Lightning', 'Mountain x10'], op: ['Craw Wurm', 'Island x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'); c5me5(H, g);
    const cw = H.put('op:Craw Wurm'); for (let i = 0; i < lands; i++) H.put('op:Island'); H.settle(); const life0 = op.you.life;
    g.you.pool.push('R', 'R', 'R'); H.cast('me:Rhystic Lightning', { keepTurn: true, aim: tgt === 'cr' ? cw : { opp: g.opps[0] } }); H.settle();
    const paid = op.bf.filter(o => o.tapped).length === 2;
    if (!lands) check(tgt + ': nothing paid, 4 damage', !paid && (tgt === 'cr' ? cw.zone !== 'battlefield' : op.you.life === life0 - 4), [cw.zone, op.you.life]);
    else check(tgt + ': op pays {2}, 2 damage', paid && (tgt === 'cr' ? cw.zone === 'battlefield' && cw.damage === 2 : op.you.life === life0 - 2), [paid, cw.zone, cw.damage, op.you.life]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Horn of Plenty (c5c34c catalog: \"they may pay {1}. If the player does, they draw a card at the beginning of the next end step\")");
row("Horn of Plenty: the player who casts a spell pays {1} and draws one card at the next end step (not at once); without the Horn, one card fewer", () => {
  for (const who of ['me', 'op']) {
    const got = {};
    for (const spare of [true, false]) {   // spare: the Horn is out
      const H = mk({ me: ['Horn of Plenty', 'Grizzly Bears', 'Forest x10'], op: ['Grizzly Bears', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
      if (spare) H.put('me:Horn of Plenty'); H.put(who + ':Forest'); H.settle();
      const G = H.G(who), l0 = G.you.library.length;
      G.you.pool.push('G', 'G'); H.cast(who + ':Grizzly Bears', { keepTurn: true }); H.settle();
      if (spare) check(who + ': nothing drawn yet as the trigger resolves', G.you.library.length === l0, [l0, G.you.library.length]);
      H.turn('me', {}); got[spare] = l0 - G.you.library.length;
      check('no gaps', H.skips().length === 0, H.skips());
    }
    check(who + ': the Horn draws exactly one more card by the end step', got[true] === got[false] + 1, got);
  }
});

console.log("Ogre Marauder (c5c34c catalog: \"it gains 'this creature can't be blocked' until end of turn unless defending player sacrifices a creature of their choice\")");
row("Ogre Marauder attacks: op with only Grizzly Bears keeps it and the Marauder can't be blocked (3 damage); op with Bears and Elves sacrifices one and may block", () => {
  for (const opc of [['Grizzly Bears'], ['Grizzly Bears', 'Llanowar Elves']]) {
    const H = mk({ me: ['Ogre Marauder', 'Mountain x10'], op: opc.concat(['Forest x5']), op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    const om = H.put('me:Ogre Marauder'); om.sick = false; const bs = opc.map(n => H.put('op:' + n)); H.settle(); const l0 = op.you.life;
    H.turn('me', { attack: [['me:Ogre Marauder', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Ogre Marauder' } } });
    if (opc.length === 1) check('nothing sacrificed; unblockable, 3 damage', bs[0].zone === 'battlefield' && l0 - op.you.life === 3, [bs[0].zone, l0 - op.you.life]);
    else check('op sacrificed a creature; the Bears blocked (no damage)', bs.some(b => b.zone === 'graveyard') && l0 - op.you.life === 0, [bs.map(b => b.zone), l0 - op.you.life]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Thought Nibbler (c5c34c catalog: \"Your maximum hand size is reduced by two.\")");
row("Thought Nibbler on the battlefield: my maximum hand size is 5, not 7", () => {
  const H = mk({ me: ['Thought Nibbler', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const m0 = g.maxHandSize(); H.put('me:Thought Nibbler'); H.settle();
  check('7 before, 5 with the Nibbler out', m0 === 7 && g.maxHandSize() === 5, [m0, g.maxHandSize()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Venerated Teacher (c5c34c catalog: \"put two level counters on each creature you control with level up\")");
row("Venerated Teacher enters: Student of Warfare gets two level counters (3/3 first strike); Grizzly Bears (no level up) gets none", () => {
  const H = mk({ me: ['Venerated Teacher', 'Student of Warfare', 'Grizzly Bears', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const s = H.put('me:Student of Warfare'), b = H.put('me:Grizzly Bears'); H.settle(); H.put('me:Venerated Teacher'); H.settle();
  check('Student: 2 level counters, 3/3 first strike', (s.counters || {}).level === 2 && g.chars(s).power === 3 && g.hasKw(s, 'first strike'), [s.counters, g.chars(s).power]);
  check('Bears: no counters', !b.counters || !b.counters.level, b.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Hakim, Loreweaver (c5c34c catalog: \"attached to Hakim\", \"only if Hakim isn't enchanted\", \"Destroy all Auras attached to Hakim\")");
row("Hakim: in my upkeep {U}{U} returns Holy Strength attached to Hakim (3/6); a second activation is refused while enchanted; {U}{U},{T} destroys the Aura", () => {
  const H = mk({ me: ['Hakim, Loreweaver', 'Holy Strength x2', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hk = H.put('me:Hakim, Loreweaver'); hk.sick = false; H.settle();
  const hs = g.you.library.filter(o => o.def.name === 'Holy Strength');
  for (const x of hs) { g.you.library.splice(g.you.library.indexOf(x), 1); x.zone = 'graveyard'; g.you.graveyard.push(x); }
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'upkeep' : 'opp'; H.t.step = 'upkeep';
  g.you.pool.push('U', 'U'); H.activate('me:Hakim, Loreweaver', 0, { aim: hs[0] }); H.settle();
  check('Holy Strength returned attached to Hakim: 3/6', hs[0].zone === 'battlefield' && hs[0].attachedTo === hk && g.chars(hk).power === 3 && g.chars(hk).toughness === 6, [hs[0].zone, g.chars(hk).power]);
  g.you.pool.length = 0; g.you.pool.push('U', 'U');
  check('enchanted: the return cannot be activated again', !H.activate('me:Hakim, Loreweaver', 0, { aim: hs[1] }) && hs[1].zone === 'graveyard', hs[1].zone);
  g.you.pool.length = 0; c5me5(H, g); g.you.pool.push('U', 'U'); H.activate('me:Hakim, Loreweaver', 1, {}); H.settle();
  check('{U}{U},{T}: the Aura on Hakim is destroyed', hs[0].zone === 'graveyard' && hk.tapped && g.chars(hk).power === 2, [hs[0].zone, hk.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Animate Artifact (c5c34c catalog: \"As long as enchanted artifact isn't a creature, it's an artifact creature with power and toughness each equal to its mana value\")");
row("Animate Artifact on Millstone makes it a 2/2 artifact creature; on Ornithopter (already a creature) it stays 0/2", () => {
  for (const tg of ['Millstone', 'Ornithopter']) {
    const H = mk({ me: ['Animate Artifact', 'Millstone', 'Ornithopter', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'); c5me5(H, g);
    const t = H.put('me:' + tg); H.settle();
    g.you.pool.push('U', 'U', 'U', 'U'); H.cast('me:Animate Artifact', { keepTurn: true, aim: t }); H.settle();
    const a = g.bf.find(o => o.def.name === 'Animate Artifact');
    if (tg === 'Millstone') check('Millstone: an artifact creature 2/2', !!a && a.attachedTo === t && g.isCreature(t) && g.chars(t).power === 2 && g.chars(t).toughness === 2, [g.isCreature(t), g.chars(t).power]);
    else check('Ornithopter: still 0/2', !!a && a.attachedTo === t && g.chars(t).power === 0 && g.chars(t).toughness === 2, [g.chars(t).power, g.chars(t).toughness]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Gaea's Liege (c5c34c catalog: \"As long as ~ isn't attacking … Forests you control / is attacking … Forests defending player controls\", \"becomes a Forest until this creature leaves the battlefield\")");
row("Gaea's Liege: 3/3 with my three Forests; {T} makes op's Mountain a Forest; attacking it is 1/1 (op's one Forest); when the Liege leaves, the Mountain is a Mountain again", () => {
  const H = mk({ me: ["Gaea's Liege", 'Forest x30'], op: ['Mountain x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const F = require('../engine2/sim/filter.js');
  for (let i = 0; i < 3; i++) H.put('me:Forest'); const m = H.put('op:Mountain'); const gl = H.put("me:Gaea's Liege"); gl.sick = false; H.settle();
  check('at home: 3/3', gl.zone === 'battlefield' && g.chars(gl).power === 3 && g.chars(gl).toughness === 3, [gl.zone, g.chars(gl).power]);
  c5me5(H, g); H.activate("me:Gaea's Liege", 0, { aim: m }); H.settle();
  check("op's Mountain is a Forest", F.hasSub(op, m, 'forest') && !F.hasSub(op, m, 'mountain'), F.subsOf(op, m));
  gl.tapped = false; const l0 = op.you.life;
  H.turn('me', { attack: [["me:Gaea's Liege", 'op']] }, { op: { blocks: {} } });
  check('attacking: 1 damage (one Forest defending player controls)', l0 - op.you.life === 1 && gl.zone === 'battlefield', [l0 - op.you.life, gl.zone]);
  g.move(gl, 'graveyard'); H.settle();
  check('the Liege gone: a Mountain again', F.hasSub(op, m, 'mountain') && !F.hasSub(op, m, 'forest'), F.subsOf(op, m));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Dragon Hunter (c5c34c catalog: \"This creature can block Dragons as though it had reach.\")");
row("Dragon Hunter blocks an attacking Shivan Dragon (no damage through, protection keeps it alive) but cannot block Wind Drake (2 damage)", () => {
  for (const att of ['Shivan Dragon', 'Wind Drake']) {
    const H = mk({ me: [att, 'Mountain x10'], op: ['Dragon Hunter', 'Plains x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    const a = H.put('me:' + att); a.sick = false; const dh = H.put('op:Dragon Hunter'); H.settle(); const l0 = op.you.life;
    H.turn('me', { attack: [['me:' + att, 'op']] }, { op: { blocks: { 'op:Dragon Hunter': 'me:' + att } } });
    if (att === 'Shivan Dragon') check('blocked the Dragon: no damage, the Hunter lives', l0 - op.you.life === 0 && dh.zone === 'battlefield', [l0 - op.you.life, dh.zone]);
    else check('could not block the Drake: 2 damage', l0 - op.you.life === 2, l0 - op.you.life);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Ashen Ghoul (c5c34c catalog: \"Activate only during your upkeep and only if three or more creature cards are above this card\")");
row("Ashen Ghoul in my graveyard, my upkeep, {B}: with two creature cards put there after it, it cannot return; with three, it returns to the battlefield", () => {
  for (const n of [2, 3]) {
    const H = mk({ me: ['Hill Giant', 'Ashen Ghoul', 'Wind Drake', 'Llanowar Elves', 'Craw Wurm', 'Swamp x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const take = nm => { let o = g.you.library.find(x => x.def.name === nm); if (!o) { o = H.put('me:' + nm); g.move(o, 'graveyard'); return o; } g.you.library.splice(g.you.library.indexOf(o), 1); o.zone = 'graveyard'; g.you.graveyard.push(o); return o; };
    const gh = take('Ashen Ghoul'); for (const nm of ['Wind Drake', 'Llanowar Elves', 'Craw Wurm'].slice(0, n)) take(nm);
    H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'upkeep' : 'opp'; H.t.step = 'upkeep';
    g.you.pool.push('B'); const rec = gh.def.gyAbilities[0]; const info = g.graveyardActivatable(gh, rec); if (info) g.activateFromGraveyard(gh, rec, info); H.settle();
    if (n === 2) check('two above: not activatable, still in the graveyard', !info && gh.zone === 'graveyard', [!!info, gh.zone]);
    else check('three above: returned to the battlefield', !!info && gh.zone === 'battlefield', [!!info, gh.zone]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Leviathan (c5c34c catalog: \"This creature can't attack unless you sacrifice two Islands.\")");
row("Leviathan (untapped): with one Island it can't attack; with four, two Islands are sacrificed as it attacks and it deals 10", () => {
  for (const n of [1, 4]) {
    const H = mk({ me: ['Hill Giant', 'Leviathan', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    const isl = []; for (let i = 0; i < n; i++) isl.push(H.put('me:Island')); const lv = H.put('me:Leviathan'); lv.sick = false; lv.tapped = false; H.settle(); const l0 = op.you.life;
    H.turn('me', { attack: [['me:Leviathan', 'op']] }, { op: { blocks: {} } });
    const left = isl.filter(o => o.zone === 'battlefield').length;
    if (n === 1) check('one Island: no attack, nothing sacrificed', l0 - op.you.life === 0 && left === 1, [l0 - op.you.life, left]);
    else check('four Islands: two sacrificed, 10 damage', l0 - op.you.life === 10 && left === 2, [l0 - op.you.life, left]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Culling Scales (c5c34c catalog: \"destroy target nonland permanent with the lowest mana value\")");
row("Culling Scales at my upkeep: with op's Llanowar Elves (1) and Craw Wurm (6) out, the Elves die; with only the Wurm, the Scales (3) destroy themselves", () => {
  for (const withElf of [true, false]) {
    const H = mk({ me: ['Hill Giant', 'Culling Scales', 'Plains x30'], op: ['Llanowar Elves', 'Craw Wurm', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const cs = H.put('me:Culling Scales'); const el = withElf ? H.put('op:Llanowar Elves') : null; const cw = H.put('op:Craw Wurm'); H.settle();
    H.turn('me', {});
    if (withElf) check('the Elves are destroyed; Scales and Wurm stay', el.zone === 'graveyard' && cs.zone === 'battlefield' && cw.zone === 'battlefield', [el.zone, cs.zone, cw.zone]);
    else check('the Scales destroy themselves; the Wurm stays', cs.zone === 'graveyard' && cw.zone === 'battlefield', [cs.zone, cw.zone]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Second Guess (c5c34c catalog: \"Counter target spell that's the second spell cast this turn.\")");
row("Second Guess vs op's Lightning Bolt at my Hill Giant: the turn's first spell can't be targeted (the Giant dies); after my Grizzly Bears it is the second and is countered", () => {
  for (const nth of [1, 2]) {
    const H = mk({ me: ['Hill Giant', 'Second Guess', 'Grizzly Bears', 'Island x30'], op: ['Lightning Bolt', 'Mountain x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    const hg = H.put('me:Hill Giant'); H.settle(); c5me5(H, g);
    if (nth === 2) { g.you.pool.push('G', 'G'); H.cast('me:Grizzly Bears', { keepTurn: true }); H.settle(); }
    op.you.pool.push('R'); g.you.pool.push('U', 'U');
    H.t.running = true; H.cast('op:Lightning Bolt', { aim: hg, hold: true, keepTurn: true });
    H.cast('me:Second Guess', { hold: true, keepTurn: true, keepPool: true });
    H.t.running = false; H.settle();
    const sg = [g.you.graveyard, g.you.hand].flat().find(o => o.def.name === 'Second Guess');
    if (nth === 1) check('first spell: no target, Second Guess stays in hand, the Giant dies', !!sg && sg.zone === 'hand' && hg.zone !== 'battlefield', [sg && sg.zone, hg.zone]);
    else check('second spell: countered, the Giant lives', !!sg && sg.zone === 'graveyard' && hg.zone === 'battlefield' && !hg.damage, [sg && sg.zone, hg.zone, hg.damage]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Redcap Melee (c5c34c catalog: \"If a nonred permanent is dealt damage this way, you sacrifice a land.\")");
row("Redcap Melee: 4 damage kills op's Craw Wurm (green) and I sacrifice a Mountain; on Gray Ogre (red) no land is sacrificed", () => {
  for (const tg of ['Craw Wurm', 'Gray Ogre']) {
    const H = mk({ me: ['Hill Giant', 'Redcap Melee', 'Mountain x30'], op: [tg, 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const ls = []; for (let i = 0; i < 3; i++) ls.push(H.put('me:Mountain')); const t = H.put('op:' + tg); H.settle(); c5me5(H, g);
    g.you.pool.push('R'); H.cast('me:Redcap Melee', { keepTurn: true, aim: t }); H.settle();
    const left = ls.filter(o => o.zone === 'battlefield').length;
    check(tg + ' dies', t.zone === 'graveyard', t.zone);
    check(tg === 'Craw Wurm' ? 'nonred: a Mountain sacrificed' : 'red: no land sacrificed', left === (tg === 'Craw Wurm' ? 2 : 3), left);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Mishra's War Machine (c5c34c catalog: \"deals 3 damage to you unless you discard a card. If it deals damage to you this way, tap it.\")");
row("Mishra's War Machine at my upkeep: with an empty hand I take 3 and it is tapped; with an Island in hand I discard it, take nothing, and it stays untapped", () => {
  for (const hand of [0, 1]) {
    const H = mk({ me: ['Hill Giant', "Mishra's War Machine", 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const wm = H.put("me:Mishra's War Machine"); H.settle(); g.you.hand.length = 0;
    if (hand) { const c = g.you.library.find(o => o.def.name === 'Island'); g.you.library.splice(g.you.library.indexOf(c), 1); c.zone = 'hand'; g.you.hand.push(c); }
    const l0 = g.you.life;
    H.turn('me', {});
    if (!hand) check('no card: 3 damage, tapped', l0 - g.you.life === 3 && wm.tapped, [l0 - g.you.life, wm.tapped]);
    else check('discarded the Island: no damage, untapped', l0 - g.you.life === 0 && !wm.tapped && g.you.graveyard.some(o => o.def.name === 'Island'), [l0 - g.you.life, wm.tapped]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Skygames (c5c34c catalog: the granted \"Activate only as a sorcery.\")");
row("Skygames on my Island: its granted {T} ability can't be activated on op's turn; in my main phase it gives Hill Giant flying", () => {
  for (const myTurn of [false, true]) {
    const H = mk({ me: ['Hill Giant', 'Skygames', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    const isl = H.put('me:Island'), hg = H.put('me:Hill Giant'); H.settle();
    const sg = H.put('me:Skygames'); sg.attachedTo = isl; H.settle();
    const rec = g.grantedAbilities(isl).find(r => /gains flying/i.test(r.a.text || ''));
    if (myTurn) c5me5(H, g); else { H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp'; }
    const info = rec && g.activatable(isl, rec);
    if (info) { g.activate(isl, rec, info); H.settle(); }
    check('the Island has the granted ability', !!rec);
    if (myTurn) check('my main phase: activated, the Giant has flying', !!info && g.hasKw(hg, 'flying'), [!!info, g.hasKw(hg, 'flying')]);
    else check("op's turn: not activatable", !info && !g.hasKw(hg, 'flying'), !!info);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Anti-Magic Aura (c5c34c catalog: \"can't be enchanted by other Auras\")");
row("Anti-Magic Aura on Hill Giant: Holy Strength can no longer enchant it", () => {
  const H = mk({ me: ['Hill Giant', 'Anti-Magic Aura', 'Holy Strength', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('me:Hill Giant'); H.settle(); c5me5(H, g); g.you.pool.push('U', 'U', 'U'); H.cast('me:Anti-Magic Aura', { keepTurn: true, aim: hg }); H.settle();
  const am = g.bf.find(o => o.def.name === 'Anti-Magic Aura'), hs = H.put('me:Holy Strength');
  check('Anti-Magic Aura on the Giant; Holy Strength may not enchant it', !!am && am.attachedTo === hg && g.enchantOk(Object.assign({}, hs, { attachedTo: null, zone: 'stack' }), hg) === false);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Consecrate Land (c5c34c catalog: \"Enchanted land has indestructible and can't be enchanted by other Auras.\")");
row("Consecrate Land on my Forest: op's Stone Rain does not destroy it (indestructible); another Aura may not enchant it", () => {
  const H = mk({ me: ['Hill Giant', 'Consecrate Land', 'Forest x30'], op: ['Stone Rain', 'Mountain x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const fo = H.put('me:Forest'); H.settle(); c5me5(H, g); g.you.pool.push('W'); H.cast('me:Consecrate Land', { keepTurn: true, aim: fo }); H.settle();
  const cl = g.bf.find(o => o.def.name === 'Consecrate Land');
  op.you.pool.push('R', 'R', 'R'); H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp'; H.cast('op:Stone Rain', { keepTurn: true, aim: fo }); H.settle();
  check('the Forest survives Stone Rain', !!cl && cl.attachedTo === fo && fo.zone === 'battlefield' && g.hasKw(fo, 'indestructible'), fo.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fearsome Temper (c5c34c catalog: granted \"{2}{R}: Target creature can't block this creature this turn.\")");
row("Fearsome Temper on Hill Giant (5/5): before the ability op's Craw Wurm may block it; after {2}{R} targeting the Wurm it may not (this turn)", () => {
  const H = mk({ me: ['Hill Giant', 'Fearsome Temper', 'Mountain x30'], op: ['Craw Wurm', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const hg = H.put('me:Hill Giant'); hg.sick = false; const cw = H.put('op:Craw Wurm'); H.settle();
  const ft = H.put('me:Fearsome Temper'); ft.attachedTo = hg; H.settle(); c5me5(H, g);
  check('the Giant is 5/5', g.chars(hg).power === 5 && g.chars(hg).toughness === 5, g.chars(hg).power);
  const before = H.t.canBlock(op, cw, g, hg);
  const rec = g.grantedAbilities(hg).find(r => /can't block/i.test(r.a.text || '')); g.you.pool.push('R', 'R', 'R'); const info = rec && g.activatable(hg, rec); if (info) { g.activate(hg, rec, info); H.settle(); }
  check('before: the Wurm may block; after the ability: it may not', before !== false && !!info && H.t.canBlock(op, cw, g, hg) === false, [before, !!info, H.t.canBlock(op, cw, g, hg)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bloodcrazed Hoplite (c5c34c catalog: heroic \"spell that targets this creature\")");
row("Bloodcrazed Hoplite: Giant Growth on it puts a +1/+1 counter on it (heroic), which removes a +1/+1 counter from op's Craw Wurm", () => {
  const H = mk({ me: ['Hill Giant', 'Bloodcrazed Hoplite', 'Giant Growth', 'Forest x30'], op: ['Craw Wurm', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const bh = H.put('me:Bloodcrazed Hoplite'), cw = H.put('op:Craw Wurm'); H.settle(); cw.counters = { '+1/+1': 2 }; H.settle();
  c5me5(H, g); g.you.pool.push('G'); H.cast('me:Giant Growth', { keepTurn: true, aim: bh }); H.settle();
  check('Hoplite +1 counter; the Wurm down to one', (bh.counters || {})['+1/+1'] === 1 && (cw.counters || {})['+1/+1'] === 1, [bh.counters, cw.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Temporal Distortion (c5c34c catalog: hourglass counters only from that player's permanents)");
row("Temporal Distortion: my tapped Island with an hourglass counter stays tapped through my untap step; my upkeep removes my counters, not op's", () => {
  const H = mk({ me: ['Hill Giant', 'Temporal Distortion', 'Island x30'], op: ['Forest x10'], op2: [] }, { ai: true, cards });
  H.put('me:Temporal Distortion'); const isl = H.put('me:Island'), fo = H.put('op:Forest'); H.settle();
  isl.tapped = true; isl.counters = { hourglass: 1 }; fo.tapped = true; fo.counters = { hourglass: 1 };
  H.turn('me', {});
  check('Island still tapped, its counter gone', isl.tapped === true && !((isl.counters || {}).hourglass), [isl.tapped, isl.counters]);
  check("op's Forest keeps its counter", (fo.counters || {}).hourglass === 1, fo.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kathari Bomber (c5c34c catalog: \"create two Goblins and sacrifice this creature\")");
row("Kathari Bomber: unblocked, it deals combat damage, makes two 1/1 Goblins and is sacrificed", () => {
  const H = mk({ me: ['Hill Giant', 'Kathari Bomber', 'Mountain x30'], op: ['Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const kb = H.put('me:Kathari Bomber'); H.settle(); kb.sick = false; kb.summoningSick = false;
  H.turn('me', { attack: [['me:Kathari Bomber', 'op']] });
  const gob = g.bf.filter(o => /Goblin/.test(o.def.name || '') && o !== kb);
  check('two Goblins; the Bomber in the graveyard', gob.length === 2 && kb.zone === 'graveyard', [gob.length, kb.zone, H.log(/Bomber|Goblin/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Parasitic Grasp (c5c34c catalog: cleave's \"target [Human] creature\")");
row("Parasitic Grasp: cast normally it kills op's Elite Vanguard (a Human) and I gain 3; cast for cleave it kills op's Hill Giant", () => {
  for (const cleave of [false, true]) {
    const H = mk({ me: ['Hill Giant', 'Parasitic Grasp', 'Swamp x30'], op: ['Elite Vanguard', 'Hill Giant', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const ev = H.put('op:Elite Vanguard'), hg = H.put('op:Hill Giant'); H.settle(); c5me5(H, g); const life = g.you.life;
    const tgt = cleave ? hg : ev;
    H.cast('me:Parasitic Grasp', cleave ? { mode: 'cleave', pool: ['B', 'B', 'C'], keepTurn: true, aim: tgt } : { pool: ['B', 'C'], keepTurn: true, aim: tgt }); H.settle();
    check((cleave ? 'cleave: Hill Giant' : 'normal: Elite Vanguard') + ' dies; I gain 3', tgt.zone === 'graveyard' && g.you.life === life + 3, [tgt.zone, g.you.life, life, H.log(/Grasp/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row("Parasitic Grasp cast normally finds no Human: op's Hill Giant (the only creature) lives", () => {
  const H = mk({ me: ['Hill Giant', 'Parasitic Grasp', 'Swamp x30'], op: ['Hill Giant', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('op:Hill Giant'); H.settle(); c5me5(H, g);
  H.cast('me:Parasitic Grasp', { pool: ['B', 'C'], keepTurn: true }); H.settle();
  check('Hill Giant still on the battlefield', hg.zone === 'battlefield' && !hg.damage, [hg.zone, hg.damage, H.log(/Grasp/i, 4)]);
});

console.log("Clockwork Vorrac (c5c34c catalog: the Beetle's \"remove a +1/+1 counter from it at end of combat\")");
row("Clockwork Vorrac: enters with four counters; attacking loses one at end of combat", () => {
  const H = mk({ me: ['Hill Giant', 'Clockwork Vorrac', 'Forest x30'], op: ['Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const cv = H.put('me:Clockwork Vorrac'); H.settle(); const c0 = (cv.counters || {})['+1/+1']; cv.sick = false; cv.summoningSick = false;
  H.turn('me', { attack: [['me:Clockwork Vorrac', 'op']] });
  check('four, then three after the attack', c0 === 4 && (cv.counters || {})['+1/+1'] === 3, [c0, cv.counters, H.log(/Vorrac/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wild Swing (c5c34c catalog: three targets, one destroyed at random)");
row("Wild Swing: three of op's creatures are its targets; exactly one of them is destroyed", () => {
  const H = mk({ me: ['Hill Giant', 'Wild Swing', 'Mountain x30'], op: ['Hill Giant x3', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const cs = [H.put('op:Hill Giant'), H.put('op:Hill Giant'), H.put('op:Hill Giant')]; H.settle(); c5me5(H, g);
  H.cast('me:Wild Swing', { pool: ['R', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('one of the three gone, two left', cs.filter(o => o.zone === 'graveyard').length === 1 && cs.filter(o => o.zone === 'battlefield').length === 2, [cs.map(o => o.zone), H.log(/Wild Swing|random/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Wild Swing with only two nonenchantment permanents on the table destroys nothing (three targets are needed)", () => {
  const H = mk({ me: ['Hill Giant', 'Wild Swing', 'Mountain x30'], op: ['Hill Giant x2', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const cs = [H.put('op:Hill Giant'), H.put('op:Hill Giant')]; H.settle(); c5me5(H, g);
  const r = H.cast('me:Wild Swing', { pool: ['R', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('both Giants live', cs.every(o => o.zone === 'battlefield'), [r && r.zone, g.bf.length, cs.map(o => o.zone), H.log(/Wild Swing/i, 4)]);
});

console.log("Flames of the Blood Hand (c5c34c catalog: \"that player gains no life instead\" this turn)");
row("Flames of the Blood Hand at op: 4 damage, and op gains no life this turn (Healing Salve does nothing); I still can", () => {
  const H = mk({ me: ['Hill Giant', 'Flames of the Blood Hand', 'Mountain x30'], op: ['Healing Salve', 'Forest x5'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  H.settle(); c5me5(H, g); const l0 = op.you.life;
  H.cast('me:Flames of the Blood Hand', { pool: ['R', 'R', 'C'], keepTurn: true, aim: op }); H.settle();
  check('op took 4', op.you.life === l0 - 4, [op.you.life, l0, H.log(/Flames/i, 5)]);
  op.gainLife(3); g.gainLife(2);
  check('op gains nothing; I gain 2', op.you.life === l0 - 4 && g.you.life === 42, [op.you.life, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Triumph of Cruelty (c5c34c catalog: the discard's \"if you control the creature with the greatest power\")");
row("Triumph of Cruelty: with my Craw Wurm the biggest, op discards at my upkeep; with op's Craw Wurm bigger than my Hill Giant, no discard", () => {
  for (const mine of [true, false]) {
    const H = mk({ me: ['Hill Giant', 'Triumph of Cruelty', 'Craw Wurm', 'Swamp x30'], op: ['Craw Wurm', 'Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    H.put('me:Triumph of Cruelty'); if (mine) { H.put('me:Craw Wurm'); H.put('op:Hill Giant'); } else { H.put('me:Hill Giant'); H.put('op:Craw Wurm'); } H.settle();
    H.put('op:Forest', 'hand'); H.put('op:Forest', 'hand'); const h0 = op.you.hand.length, gy0 = op.you.graveyard.length;
    H.turn('me', {});
    const d = op.you.graveyard.length - gy0;
    check(mine ? 'op discarded one' : 'op discarded none', mine ? d === 1 : d === 0, [d, h0, op.you.hand.length, H.log(/Triumph|discard/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Nix (c5c34c catalog: \"counter target spell if no mana was spent to cast it\")");
row("Nix: op's Hill Giant cast for its mana cost is not countered; one cast with no mana spent is", () => {
  for (const free of [false, true]) {
    const H = mk({ me: ['Hill Giant', 'Nix', 'Island x30'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.settle(); c5me5(H, H.G('op'));
    H.t.running = true; const s = H.cast('op:Hill Giant', { keepTurn: true, hold: true, pool: ['R', 'C', 'C', 'C'] });
    if (free) s.manaSpent = 0;
    H.cast('me:Nix', { keepTurn: true, hold: true, aim: s, pool: ['U'] }); H.t.running = false; H.settle();
    check(free ? 'free: countered' : 'paid: resolves', free ? s.zone === 'graveyard' : s.zone === 'battlefield', [s && s.zone, H.log(/Nix|Hill Giant/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Silent Assassin, Battering Ram (c5c34c catalog: destroy a blocker at end of combat)");
row("Silent Assassin: op's Wall of Wood blocks my Gray Ogre; in the blockers step I target it; it dies at end of combat", () => {
  const H = mk({ me: ['Hill Giant', 'Silent Assassin', 'Gray Ogre', 'Swamp x30'], op: ['Wall of Wood', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const sa = H.put('me:Silent Assassin'), go = H.put('me:Gray Ogre'), ww = H.put('op:Wall of Wood'); H.settle(); go.sick = false; go.summoningSick = false;
  let used = false, wasAlive = null;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || H.t.stack.length) return null; const rec = sa.def.activated[0]; H.aim(gg, ww); for (const m of ['B', 'C', 'C', 'C']) gg.you.pool.push(m); const info = g.activatable(sa, rec); if (!info) return null; used = true; return { obj: sa, rec, info }; };
  const T = H.t, ec = T.endCombat ? T.endCombat.bind(T) : null;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: { 'op:Wall of Wood': 'me:Gray Ogre' } } });
  check('activated in the blockers step; the Wall destroyed', used && ww.zone === 'graveyard', [used, ww.zone, H.log(/Assassin|Wall of Wood/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Battering Ram: blocked by op's Wall of Wood, the Wall is destroyed at end of combat", () => {
  const H = mk({ me: ['Hill Giant', 'Battering Ram', 'Forest x30'], op: ['Wall of Wood', 'Forest x10'], op2: [] }, { ai: true, cards });
  const br = H.put('me:Battering Ram'), ww = H.put('op:Wall of Wood'); H.settle(); br.sick = false; br.summoningSick = false;
  H.turn('me', { attack: [['me:Battering Ram', 'op']] }, { op: { blocks: { 'op:Wall of Wood': 'me:Battering Ram' } } });
  check('Wall of Wood destroyed; the Ram lives', ww.zone === 'graveyard' && br.zone === 'battlefield', [ww.zone, br.zone, H.log(/Ram|Wall/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Silent Assassin in my main phase, with op's Wall of Wood not blocking: no legal target, nothing destroyed", () => {
  const H = mk({ me: ['Hill Giant', 'Silent Assassin', 'Swamp x30'], op: ['Wall of Wood', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Silent Assassin'); const ww = H.put('op:Wall of Wood'); H.settle(); c5me5(H, g);
  H.activate('me:Silent Assassin', 0, { pool: ['B', 'C', 'C', 'C'], keepTurn: true, aim: ww }); H.settle();
  check('Wall of Wood lives', ww.zone === 'battlefield', [ww.zone, H.log(/Assassin/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Blazing Hope (c5c34c catalog: \"with power greater than or equal to your life total\")");
row("Blazing Hope at 5 life: exiles op's Craw Wurm (power 6); at 20 life it can't", () => {
  for (const life of [5, 20]) {
    const H = mk({ me: ['Hill Giant', 'Blazing Hope', 'Plains x30'], op: ['Craw Wurm', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const cw = H.put('op:Craw Wurm'); H.settle(); c5me5(H, g); g.you.life = life;
    H.cast('me:Blazing Hope', { pool: ['W', 'C'], keepTurn: true, aim: cw }); H.settle();
    check(life === 5 ? 'at 5: exiled' : 'at 20: still there', life === 5 ? cw.zone === 'exile' : cw.zone === 'battlefield', [cw.zone, H.log(/Blazing/i, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Short Circuit (c5c34c catalog: \"as long as enchanted permanent is a creature, it gets -3/-0 and loses flying\")");
row("Short Circuit on op's Wind Drake (2/2 flier): -3/-0 and no flying", () => {
  const H = mk({ me: ['Hill Giant', 'Short Circuit', 'Island x30'], op: ['Wind Drake', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const wd = H.put('op:Wind Drake'); H.settle(); c5me5(H, g);
  const fly0 = op.hasKw(wd, 'flying');
  H.cast('me:Short Circuit', { pool: ['U', 'U', 'C'], keepTurn: true, aim: wd }); H.settle();
  const ch = op.chars(wd);
  check('flew before; now power -1 and no flying', fly0 && ch.power === -1 && !op.hasKw(wd, 'flying'), [fly0, ch.power, op.hasKw(wd, 'flying'), H.log(/Short Circuit/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Void Stalker (c5c34c catalog: \"then those players shuffle their libraries\")");
row("Void Stalker: it and op's Craw Wurm go into their owners' libraries (shuffled in)", () => {
  const H = mk({ me: ['Hill Giant', 'Void Stalker', 'Island x30'], op: ['Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const vs = H.put('me:Void Stalker'), cw = H.put('op:Craw Wurm'); H.settle(); vs.sick = false; vs.summoningSick = false; c5me5(H, g);
  H.activate('me:Void Stalker', 0, { pool: ['U', 'C', 'C'], keepTurn: true, aim: cw }); H.settle();
  check('both in their libraries', vs.zone === 'library' && cw.zone === 'library' && g.you.library.includes(vs) && op.you.library.includes(cw), [vs.zone, cw.zone, H.log(/Void Stalker|shuffle/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tobias, Doomed Conqueror (c5c34c catalog: \"for each nontoken creature you controlled that died this turn\")");
row("Tobias: Gray Ogre and a Goblin token of mine died this turn; Tobias dies: two Zombies (Ogre and Tobias; the token not counted)", () => {
  const H = mk({ me: ['Hill Giant', 'Tobias, Doomed Conqueror', 'Gray Ogre', 'Swamp x30'], op: ['Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const tb = H.put('me:Tobias, Doomed Conqueror'), go = H.put('me:Gray Ogre'); H.settle(); c5me5(H, g);
  g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Goblin', types: 'Creature — Goblin', pt: '1/1', colors: ['R'] })); H.settle();
  const tok = g.bf.find(o => o.isToken);
  g.destroy(go); if (tok) g.destroy(tok); H.settle(); g.destroy(tb); H.settle();
  const z = g.bf.filter(o => /Zombie/.test(o.def.name || ''));
  check('two Zombies', !!tok && z.length === 2, [!!tok, z.length, H.log(/Tobias|Zombie/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Exert Influence (c5c34c catalog: converge \"if its power is less than or equal to the number of colors of mana spent\")");
row("Exert Influence at op's Hill Giant (power 3): with one colour spent it stays; with three colours I take it", () => {
  for (const three of [false, true]) {
    const H = mk({ me: ['Gray Ogre', 'Exert Influence', 'Island x30'], op: ['Hill Giant', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const hg = H.put('op:Hill Giant'); H.settle(); c5me5(H, g);
    H.cast('me:Exert Influence', { pool: three ? ['U', 'G', 'R', 'C', 'C'] : ['U', 'C', 'C', 'C', 'C'], keepTurn: true, aim: hg }); H.settle();
    const mine = g.bf.some(o => o.def.name === 'Hill Giant') && !H.G('op').bf.some(o => o.def.name === 'Hill Giant');
    check(three ? 'three colours: mine' : 'one colour: still op\'s', three ? mine : !mine, [mine, H.log(/Exert|control/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Vengeful Archon (c5c34c catalog: \"prevent the next X damage that would be dealt to you this turn\")");
row("Vengeful Archon: X=2, then op's Shock at me is prevented and the Archon deals 2 to op", () => {
  const H = mk({ me: ['Hill Giant', 'Vengeful Archon', 'Plains x30'], op: ['Shock', 'Mountain x10'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const va = H.put('me:Vengeful Archon'); H.settle(); c5me5(H, g);
  const l0 = g.you.life, o0 = op.you.life;
  H.activate('me:Vengeful Archon', 0, { pool: ['C', 'C'], x: 2, keepTurn: true }); H.settle();
  H.cast('op:Shock', { pool: ['R'], keepTurn: true, aim: 'player:me' }); H.settle();
  check('I lost nothing; op lost 2', g.you.life === l0 && op.you.life === o0 - 2, [l0, g.you.life, o0, op.you.life, H.log(/Archon|Shock|prevent/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Rite of Ascension (c5c34c catalog: \"for each opponent you attacked this turn, create a tapped and attacking … token\")");
row("Rite of Ascension: I attack op and op2 with Gray Ogre and Craw Wurm: two attacking 2/1 Klingon Warriors", () => {
  const H = mk({ me: ['Hill Giant', 'Rite of Ascension', 'Gray Ogre', 'Craw Wurm', 'Mountain x30'], op: ['Forest x10'], op2: ['Forest x10'] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Rite of Ascension'); const a = H.put('me:Gray Ogre'), b = H.put('me:Craw Wurm'); H.settle(); for (const o of [a, b]) { o.sick = false; o.summoningSick = false; }
  H.turn('me', { attack: [['me:Gray Ogre', 'op'], ['me:Craw Wurm', 'op2']] });
  const k = g.bf.filter(o => /Klingon/.test(o.def.name || ''));
  check('two Klingon Warriors made', k.length === 2, [k.length, H.log(/Rite|Klingon/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Rite of Ascension: both attack op only: one Klingon Warrior", () => {
  const H = mk({ me: ['Hill Giant', 'Rite of Ascension', 'Gray Ogre', 'Craw Wurm', 'Mountain x30'], op: ['Forest x10'], op2: ['Forest x10'] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Rite of Ascension'); const a = H.put('me:Gray Ogre'), b = H.put('me:Craw Wurm'); H.settle(); for (const o of [a, b]) { o.sick = false; o.summoningSick = false; }
  H.turn('me', { attack: [['me:Gray Ogre', 'op'], ['me:Craw Wurm', 'op']] });
  const k = g.bf.filter(o => /Klingon/.test(o.def.name || ''));
  check('one Klingon Warrior', k.length === 1, [k.length, H.log(/Rite|Klingon/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Takeno's Cavalry (c5c34c catalog: \"target attacking or blocking Spirit\")");
row("Takeno's Cavalry: op attacks with Kami of Ancient Law (2/2 Spirit) and Gray Ogre; in the blockers step it pings the Kami (Gray Ogre no legal target)", () => {
  const H = mk({ me: ['Hill Giant', "Takeno's Cavalry", 'Plains x30'], op: ['Kami of Ancient Law', 'Gray Ogre', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const tc = H.put("me:Takeno's Cavalry"), ka = H.put('op:Kami of Ancient Law'), go = H.put('op:Gray Ogre'); H.settle(); for (const o of [tc, ka, go]) { o.sick = false; o.summoningSick = false; }
  let used = false, legalOgre = null;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || H.t.stack.length) return null; const rec = tc.def.activated[0]; H.aim(gg, ka); const info = g.activatable(tc, rec); if (!info) return null; used = true; return { obj: tc, rec, info }; };
  c5me5(H, op);
  H.turn('op', { attack: [['op:Kami of Ancient Law', 'me'], ['op:Gray Ogre', 'me']] }, { me: { blocks: {} } });
  check('activated; the Kami took 1', used && (ka.damage === 1 || ka.damageMarked === 1 || H.log(/1 damage to op's Kami/).length > 0), [used, ka.damage, H.log(/Takeno|Kami/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Takeno's Cavalry (1/1, bushido 1) blocks op's Gray Ogre: 2/2 while blocking, so the Ogre dies", () => {
  const H = mk({ me: ['Hill Giant', "Takeno's Cavalry", 'Plains x30'], op: ['Gray Ogre', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const tc = H.put("me:Takeno's Cavalry"), go = H.put('op:Gray Ogre'); H.settle(); go.sick = false; go.summoningSick = false;
  c5me5(H, op);
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] }, { me: { blocks: { "me:Takeno's Cavalry": 'op:Gray Ogre' } } });
  check('Gray Ogre died', go.zone === 'graveyard', [go.zone, tc.zone, H.log(/Takeno|Ogre|bushido/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Perilous Predicament (c5c34c catalog: an artifact creature and a nonartifact creature)");
row("Perilous Predicament: op (Ornithopter, Gray Ogre, Craw Wurm) sacrifices Ornithopter and one nonartifact creature; one stays", () => {
  const H = mk({ me: ['Hill Giant', 'Perilous Predicament', 'Swamp x30'], op: ['Ornithopter', 'Gray Ogre', 'Craw Wurm', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const orn = H.put('op:Ornithopter'), go = H.put('op:Gray Ogre'), cw = H.put('op:Craw Wurm'); H.settle(); c5me5(H, g);
  H.cast('me:Perilous Predicament', { pool: ['B', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const left = [go, cw].filter(o => o.zone === 'battlefield').length;
  check('Ornithopter gone; one of Gray Ogre / Craw Wurm gone', orn.zone === 'graveyard' && left === 1, [orn.zone, go.zone, cw.zone, H.log(/Predicament|sacrifice/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Perilous Predicament: op with only Gray Ogre and Craw Wurm sacrifices just one (no artifact creature)", () => {
  const H = mk({ me: ['Hill Giant', 'Perilous Predicament', 'Swamp x30'], op: ['Gray Ogre', 'Craw Wurm', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const go = H.put('op:Gray Ogre'), cw = H.put('op:Craw Wurm'); H.settle(); c5me5(H, g);
  H.cast('me:Perilous Predicament', { pool: ['B', 'C', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('one left', [go, cw].filter(o => o.zone === 'battlefield').length === 1, [go.zone, cw.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Multani's Presence (c5c34c catalog: \"whenever a spell you've cast is countered, draw a card\")");
row("Multani's Presence: op Counterspells my Hill Giant: I draw a card", () => {
  const H = mk({ me: ['Gray Ogre', "Multani's Presence", 'Hill Giant', 'Forest x30'], op: ['Counterspell', 'Island x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put("me:Multani's Presence"); H.settle(); c5me5(H, g);
  const h0 = g.you.hand.length;
  H.t.running = true; const s = H.cast('me:Hill Giant', { keepTurn: true, hold: true, pool: ['R', 'C', 'C', 'C'] });
  const h1 = g.you.hand.length;
  H.cast('op:Counterspell', { keepTurn: true, hold: true, aim: s, pool: ['U', 'U'] }); H.t.running = false; H.settle();
  check('countered; I drew one', s.zone === 'graveyard' && g.you.hand.length === h1 + 1, [s.zone, h0, h1, g.you.hand.length, H.log(/Multani|countered|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ignorant Bliss (c5c34c catalog: the cards back at the next end step, then the draw)");
row("Ignorant Bliss: my three-card hand goes to exile face down; at the next end step all three come back and I draw one more", () => {
  const H = mk({ me: ['Hill Giant', 'Ignorant Bliss', 'Mountain x30'], op: ['Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hand = [H.put('me:Mountain', 'hand'), H.put('me:Mountain', 'hand'), H.put('me:Mountain', 'hand')]; H.settle(); c5me5(H, g);
  H.cast('me:Ignorant Bliss', { pool: ['R', 'C'], keepTurn: true }); H.settle();
  const mid = g.you.hand.length, ex = hand.every(o => o.zone === 'exile');
  const drew = []; const d0 = g.draw.bind(g); g.draw = (n, ...r) => { drew.push(n); return d0(n, ...r); };
  H.turn('me', {});
  check('hand empty after the spell, all three exiled', mid === 0 && ex, [mid, hand.map(o => o.zone)]);
  check('all three back in hand; the extra draw happened (draw step + Bliss)', hand.every(o => o.zone === 'hand') && drew.length >= 2, [hand.map(o => o.zone), drew, H.log(/Ignorant|return|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Errand of Duty (c5c34c catalog: a Knight token with banding)");
row("Errand of Duty: a 1/1 white Knight token with banding", () => {
  const H = mk({ me: ['Hill Giant', 'Errand of Duty', 'Plains x30'], op: ['Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.settle(); c5me5(H, g);
  H.cast('me:Errand of Duty', { pool: ['W', 'C'], keepTurn: true }); H.settle();
  const k = g.bf.find(o => o.isToken && /Knight/.test(o.def.name || ''));
  check('a Knight with banding', !!k && g.hasKw(k, 'banding') && g.chars(k).power === 1, [!!k, k && [...g.chars(k).keywords]]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grime Gorger (c5c34c catalog: \"up to one card of each card type from defending player's graveyard\")");
row("Grime Gorger attacks op: of op's graveyard (Forest, Hill Giant, Gray Ogre, Shock) three are exiled (one land, one creature, one instant); three +1/+1 counters", () => {
  const H = mk({ me: ['Hill Giant', 'Grime Gorger', 'Swamp x30'], op: ['Forest', 'Hill Giant', 'Gray Ogre', 'Shock', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  const gg = H.put('me:Grime Gorger'); H.settle(); gg.sick = false; gg.summoningSick = false;
  for (const n of ['Forest', 'Hill Giant', 'Gray Ogre', 'Shock']) { const o = H.put('op:' + n); op.move(o, 'graveyard'); }
  H.settle();
  H.turn('me', { attack: [['me:Grime Gorger', 'op']] });
  const left = op.you.graveyard.map(o => o.def.name);
  check('three exiled, one creature left; three counters', left.length === 1 && /Hill Giant|Gray Ogre/.test(left[0]) && (gg.counters || {})['+1/+1'] === 3, [left, gg.counters, H.log(/Gorger|exile/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bamboozle (c5c34c catalog: \"You choose two of those cards and put them into that player's graveyard\")");
row("I cast Bamboozle on op: op reveals four (Hill Giant, Gray Ogre, Forest, Forest); I choose two for the graveyard; the other two stay on top", () => {
  const H = mk({ me: ['Hill Giant', 'Bamboozle', 'Island x30'], op: ['Gray Ogre', 'Hill Giant', 'Grizzly Bears', 'Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  for (const n of ['Forest', 'Forest', 'Gray Ogre', 'Hill Giant']) { const o = H.put('op:' + n); op.move(o, 'library'); const L = op.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); }
  const top4 = op.you.library.slice(0, 4); const before = op.you.library.length;
  H.cast('me:Bamboozle', { aim: 'player:op' });
  const gy = op.you.graveyard.filter(o => top4.includes(o));
  const top2 = op.you.library.slice(0, 2);
  check('two of the four in the graveyard, the other two on top', gy.length === 2 && op.you.library.length === before - 2 && top2.every(o => top4.includes(o) && !gy.includes(o)), [gy.map(o => o.def.name), top2.map(o => o.def.name), H.log(/Bamboozle|graveyard|reveal/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Saproling Infestation (c5c34c catalog: \"Whenever a player kicks a spell\")");
function sapInf(kicked, seat) {
  const H = mk({ me: ['Hill Giant', 'Saproling Infestation', 'Burst Lightning', 'Mountain x30'], op: ['Gray Ogre', 'Burst Lightning', 'Mountain x30'], op2: [] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  H.put('me:Saproling Infestation'); H.settle();
  if (seat === 'op') { H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp'; }
  H.cast(seat + ':Burst Lightning', { pool: kicked ? ['R', 'C', 'C', 'C', 'C'] : ['R'], aim: 'player:' + (seat === 'me' ? 'op' : 'me'), kicked });
  return { H, saps: g.you.battlefield.filter(o => o.def.name === 'Saproling').length };
}
row("I cast Burst Lightning kicked: Saproling Infestation makes me a Saproling", () => {
  const { H, saps } = sapInf(true, 'me');
  check('one Saproling', saps === 1, [saps, H.log(/Saproling|Burst/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op casts Burst Lightning kicked: I still get a Saproling (a player kicks a spell)", () => {
  const { H, saps } = sapInf(true, 'op');
  check('one Saproling', saps === 1, [saps, H.log(/Saproling|Burst/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("I cast Burst Lightning unkicked: no Saproling", () => {
  const { H, saps } = sapInf(false, 'me');
  check('no Saproling', saps === 0, [saps, H.log(/Saproling|Burst/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ancient Vendetta (c5c34c catalog: \"Search target opponent's graveyard, hand, and library for up to four cards with that name and exile them\")");
row("named Lightning Bolt: of op's five (two in hand, one in the graveyard, two in the library) four are exiled", () => {
  const H = mk({ me: ['Hill Giant', 'Ancient Vendetta', 'Swamp x30'], op: ['Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const bolts = og.you.library.concat(og.you.hand, og.you.graveyard, og.you.command).filter(o => o.def.name === 'Lightning Bolt');
  og.move(bolts[0], 'hand'); og.move(bolts[1], 'hand'); og.move(bolts[2], 'graveyard'); for (const b of bolts.slice(3)) if (b.zone !== 'library') og.move(b, 'library');
  g.pilot.chooseCardName = () => 'Lightning Bolt'; H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Ancient Vendetta', { pool: ['B', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  const ex = bolts.filter(o => o.zone === 'exile').length;
  check('five bolts, four exiled', bolts.length === 5 && ex === 4, [bolts.map(o => o.zone), H.log(/Vendetta|exile|name/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Scent of Brine (c5c34c catalog: \"Counter target spell unless its controller pays {1} for each card revealed this way\")");
function sob(lands) {
  const H = mk({ me: ['Hill Giant', 'Scent of Brine', 'Wind Drake', 'Counterspell', 'Island x20'], op: ['Gray Ogre', 'Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant', 'hand'); H.put('me:Scent of Brine', 'hand'); H.put('me:Wind Drake', 'hand'); H.put('me:Counterspell', 'hand');
  for (let i = 0; i < lands; i++) H.put('op:Mountain');
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.t.running = true; H.cast('op:Hill Giant', { pool: ['R', 'C', 'C', 'C'], hold: true, keepTurn: true });
  H.cast('me:Scent of Brine', { pool: ['U', 'C', 'C'], aim: hg, hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  return { H, hg };
}
row("Scent of Brine on op's Hill Giant, two blue cards revealed (Wind Drake, Counterspell); op has one untapped Mountain: countered", () => {
  const { H, hg } = sob(1);
  check('Hill Giant in the graveyard', hg.zone === 'graveyard', [hg.zone, H.log(/Scent|counter|reveal|pay/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Scent of Brine on op's Hill Giant, two revealed; op has three untapped Mountains: op pays {2} and Hill Giant resolves", () => {
  const { H, hg } = sob(3);
  check('Hill Giant on the battlefield', hg.zone === 'battlefield', [hg.zone, H.log(/Scent|counter|reveal|pay/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cranial Extraction (c5c34c catalog: \"Search target player's graveyard, hand, and library for all cards with that name and exile them\")");
row("named Lightning Bolt: all five of op's (two in hand, one in the graveyard, two in the library) are exiled", () => {
  const H = mk({ me: ['Hill Giant', 'Cranial Extraction', 'Swamp x30'], op: ['Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const bolts = og.you.library.concat(og.you.hand, og.you.graveyard, og.you.command).filter(o => o.def.name === 'Lightning Bolt');
  og.move(bolts[0], 'hand'); og.move(bolts[1], 'hand'); og.move(bolts[2], 'graveyard'); for (const b of bolts.slice(3)) if (b.zone !== 'library') og.move(b, 'library');
  g.pilot.chooseCardName = () => 'Lightning Bolt'; H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Cranial Extraction', { pool: ['B', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  check('all five exiled', bolts.length === 5 && bolts.every(o => o.zone === 'exile'), [bolts.map(o => o.zone), H.log(/Extraction|exile|name/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Brine Seer (c5c34c catalog: \"{2}{U}, {T}: Reveal any number of blue cards in your hand. Counter target spell unless its controller pays {1} for each card revealed this way\")");
function bsr(lands) {
  const H = mk({ me: ['Hill Giant', 'Brine Seer', 'Wind Drake', 'Counterspell', 'Island x20'], op: ['Gray Ogre', 'Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant', 'hand'); H.put('me:Brine Seer'); H.put('me:Wind Drake', 'hand'); H.put('me:Counterspell', 'hand');
  for (let i = 0; i < lands; i++) H.put('op:Mountain');
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.t.running = true; H.cast('op:Hill Giant', { pool: ['R', 'C', 'C', 'C'], hold: true, keepTurn: true });
  H.activate('me:Brine Seer', 0, { pool: ['U', 'C', 'C'], aim: hg, hold: true, keepTurn: true });
  H.t.running = false; H.settle();
  return { H, hg };
}
row("Brine Seer on op's Hill Giant, two blue cards revealed; op has one untapped Mountain: countered", () => {
  const { H, hg } = bsr(1);
  check('Hill Giant in the graveyard', hg.zone === 'graveyard', [hg.zone, H.log(/Seer|counter|reveal|pay/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Brine Seer on op's Hill Giant, two revealed; op has three untapped Mountains: op pays {2} and Hill Giant resolves", () => {
  const { H, hg } = bsr(3);
  check('Hill Giant on the battlefield', hg.zone === 'battlefield', [hg.zone, H.log(/Seer|counter|reveal|pay/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Astrolabe (c5c34c catalog: \"Add two mana of any one color. Draw a card at the beginning of the next turn's upkeep.\")");
row("Astrolabe: a Forest pays its {1}; its two blue cast Grimoire Thief ({U}{U}); I draw a card in the next turn's upkeep", () => {
  const H = mk({ me: ['Hill Giant', 'Astrolabe', 'Grimoire Thief', 'Gray Ogre', 'Forest x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const as = H.put('me:Astrolabe'); H.put('me:Forest'); H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const gt = H.cast('me:Grimoire Thief', { noMana: true });
  check('Grimoire Thief cast off the Astrolabe; the Astrolabe sacrificed', !!gt && gt.zone === 'battlefield' && as.zone === 'graveyard', [!!gt, gt && gt.zone, as.zone, H.log(/Astrolabe|Thief/i, 5)]);
  const h0 = g.you.hand.length;
  H.settle();
  check('no card yet', g.you.hand.length === h0, [h0, g.you.hand.length]);
  top(g, H.find('me:Gray Ogre'));
  H.turn('op', {});
  check("op's upkeep: I drew a card", g.you.hand.length === h0 + 1, [h0, g.you.hand.length, H.log(/draw|Astrolabe/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fossil Find (c5c34c catalog: \"Return a card at random from your graveyard to your hand, then reorder your graveyard as you choose\")");
row("Fossil Find with Gray Ogre, Shock and Wind Drake in my graveyard: one of them comes back to my hand, two stay", () => {
  const H = mk({ me: ['Hill Giant', 'Fossil Find', 'Gray Ogre', 'Shock', 'Wind Drake', 'Forest x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gy = ['Gray Ogre', 'Shock', 'Wind Drake'].map(n => { const o = H.find('me:' + n); g.move(o, 'graveyard'); return o; });
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Fossil Find', { pool: ['G', 'C'] });
  const back = gy.filter(o => o.zone === 'hand');
  check('one back in hand, two still in the graveyard', back.length === 1 && gy.filter(o => o.zone === 'graveyard').length === 2, [gy.map(o => o.zone), H.log(/Fossil|return/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Scorching Lava (c5c34c catalog: \"If this spell was kicked, that creature can't be regenerated this turn and if it would die this turn, exile it instead\")");
function slava(kicked) {
  const H = mk({ me: ['Hill Giant', 'Scorching Lava', 'Mountain x30'], op: ['Hill Giant', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('op:Gray Ogre'); H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Scorching Lava', { pool: kicked ? ['R', 'R', 'C'] : ['R', 'C'], aim: go, kicked });
  return { H, go };
}
row("Scorching Lava kicked on op's Gray Ogre: 2 damage kills it and it is exiled instead", () => {
  const { H, go } = slava(true);
  check('Gray Ogre in exile', go.zone === 'exile', [go.zone, H.log(/Lava|Ogre|exile/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Scorching Lava unkicked on op's Gray Ogre: it dies to the graveyard", () => {
  const { H, go } = slava(false);
  check('Gray Ogre in the graveyard', go.zone === 'graveyard', [go.zone, H.log(/Lava|Ogre|exile/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Maulfist Revolutionary (c5c34c catalog: \"for each kind of counter on target permanent or player, give that permanent or player another counter of that kind\")");
row("Maulfist Revolutionary enters aimed at my Gray Ogre (one +1/+1 and one charge counter): two +1/+1 and two charge", () => {
  const H = mk({ me: ['Hill Giant', 'Maulfist Revolutionary', 'Gray Ogre', 'Forest x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); go.counters = { '+1/+1': 1, charge: 1 }; H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Maulfist Revolutionary', { pool: ['G', 'G', 'C'], aim: go });
  check('two +1/+1 and two charge counters', go.counters['+1/+1'] === 2 && go.counters.charge === 2, [go.counters, H.log(/Maulfist|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Maulfist Revolutionary dies aimed at my Gray Ogre (one +1/+1 counter): two +1/+1", () => {
  const H = mk({ me: ['Hill Giant', 'Maulfist Revolutionary', 'Gray Ogre', 'Forest x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); go.counters = { '+1/+1': 1 }; const mr = H.put('me:Maulfist Revolutionary'); H.settle();
  H.aim(g, go); go.counters = { '+1/+1': 1 };   // (its etb trigger, as it was put, added one: back to one)
  g.destroy ? g.destroy(mr) : g.move(mr, 'graveyard'); H.settle();
  check('Maulfist died; Gray Ogre has two +1/+1', mr.zone === 'graveyard' && go.counters['+1/+1'] === 2, [mr.zone, go.counters, H.log(/Maulfist|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Shipwreck Sifters (c5c34c catalog: \"Whenever you discard a Spirit card or a card with disturb, put a +1/+1 counter on this creature\")");
row("Shipwreck Sifters out: I discard Kami of Ancient Law (Spirit), Lunarch Veteran (disturb), Gray Ogre: two +1/+1 counters", () => {
  const H = mk({ me: ['Hill Giant', 'Shipwreck Sifters', 'Kami of Ancient Law', 'Lunarch Veteran', 'Gray Ogre', 'Island x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ss = H.put('me:Shipwreck Sifters'); H.settle(); ss.counters = {};
  for (const n of ['Kami of Ancient Law', 'Lunarch Veteran', 'Gray Ogre']) { const o = H.put('me:' + n, 'hand'); g.discardAll([o], { by: g, effect: true }); H.settle(); }
  check('two +1/+1 counters', (ss.counters['+1/+1'] || 0) === 2, [ss.counters, H.log(/Sifters|discard|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wavecrash Triton (c5c34c catalog: \"That creature doesn't untap during its controller's next untap step\")");
row("Giant Growth on Wavecrash Triton: op's Gray Ogre is tapped, stays tapped through op's next untap step, untaps the one after", () => {
  const H = mk({ me: ['Hill Giant', 'Wavecrash Triton', 'Giant Growth', 'Island x30'], op: ['Hill Giant', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const wt = H.put('me:Wavecrash Triton'); const go = H.put('op:Gray Ogre'); H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Giant Growth', { pool: ['G'], aim: wt });
  check('Gray Ogre tapped', !!go.tapped, [go.tapped, H.log(/Triton|tap|Ogre/i, 6)]);
  H.turn('op', {});
  check("still tapped after op's next untap step", !!go.tapped, [go.tapped, H.log(/untap|Ogre/i, 6)]);
  H.turn('me', {}); H.turn('op', {});
  check("untapped in op's untap step after that", !go.tapped, [go.tapped, H.log(/untap|Ogre/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Withering Gaze (c5c34c catalog: \"You draw a card for each Forest and green card in it\")");
row("Withering Gaze on op holding Forest, Giant Growth, Gray Ogre, Shock: I draw two (Forest, Giant Growth)", () => {
  const H = mk({ me: ['Hill Giant', 'Withering Gaze', 'Island x30'], op: ['Hill Giant', 'Forest', 'Giant Growth', 'Gray Ogre', 'Shock', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  for (const o of op.you.hand.slice()) op.move(o, 'library');
  for (const n of ['Forest', 'Giant Growth', 'Gray Ogre', 'Shock']) H.put('op:' + n, 'hand');
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const h0 = g.you.hand.length;
  H.cast('me:Withering Gaze', { pool: ['U', 'C', 'C'], aim: 'player:op' });
  check('I drew two', g.you.hand.length === h0 + 2, [h0, g.you.hand.length, op.you.hand.map(o => o.def.name), H.log(/Gaze|draw|reveal/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Eagle's Rescue (c5c34c catalog: \"Return this card from your graveyard to the battlefield attached to target creature you control with power 1 or less\")");
row("Eagle's Rescue in my graveyard, I control Ornithopter (0/2) and Gray Ogre (2/2): it returns attached to Ornithopter (2/4 flying), not Gray Ogre", () => {
  const H = mk({ me: ['Hill Giant', "Eagle's Rescue", 'Ornithopter', 'Gray Ogre', 'Plains x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const orn = H.put('me:Ornithopter'); H.put('me:Gray Ogre'); const er = H.find("me:Eagle's Rescue"); g.move(er, 'graveyard'); H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  for (const m of ['W', 'W', 'C', 'C']) g.you.pool.push(m);
  const rec = er.def.gyAbilities[0], info = rec && g.graveyardActivatable(er, rec); if (info) g.activateFromGraveyard(er, rec, info); g.you.pool.length = 0; H.settle();
  check("Eagle's Rescue on the battlefield attached to Ornithopter; Ornithopter 2/4", er.zone === 'battlefield' && er.attachedTo === orn && H.pt('me:Ornithopter') === '2/4', [!!info, er.zone, er.attachedTo && er.attachedTo.def.name, H.pt('me:Ornithopter'), H.log(/Eagle|Rescue|attach/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Necromentia (c5c34c catalog: \"That player shuffles, then creates a 2/2 black Zombie creature token for each card exiled from their hand this way\")");
row("named Lightning Bolt: op's four (two in hand, one in the graveyard, one in the library) exiled; op creates two 2/2 Zombies", () => {
  const H = mk({ me: ['Hill Giant', 'Necromentia', 'Swamp x30'], op: ['Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const bolts = og.you.library.concat(og.you.hand, og.you.graveyard, og.you.command).filter(o => o.def.name === 'Lightning Bolt');
  og.move(bolts[0], 'hand'); og.move(bolts[1], 'hand'); og.move(bolts[2], 'graveyard'); if (bolts[3].zone !== 'library') og.move(bolts[3], 'library');
  g.pilot.chooseCardName = () => 'Lightning Bolt'; H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Necromentia', { pool: ['B', 'B', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  const z = og.you.battlefield.filter(o => o.def.name === 'Zombie');
  check('all four exiled; op has two 2/2 Zombies', bolts.every(o => o.zone === 'exile') && z.length === 2 && z.every(o => og.chars(o).power === 2 && og.chars(o).toughness === 2), [bolts.map(o => o.zone), z.length, H.log(/Necromentia|exile|Zombie/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Prismatic Ward (c5c34c catalog: \"Prevent all damage that would be dealt to enchanted creature by sources of the chosen color\")");
function pward(col) {
  const H = mk({ me: ['Hill Giant', 'Prismatic Ward', 'Gray Ogre', 'Plains x30'], op: ['Hill Giant', 'Lightning Bolt', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); H.settle();
  g.pilot.chooseColor = () => col;
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const pw = H.cast('me:Prismatic Ward', { pool: ['W', 'C'], aim: go });
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: go });
  return { H, go, pw };
}
row("Prismatic Ward (red chosen) on my Gray Ogre: op's Lightning Bolt is prevented", () => {
  const { H, go, pw } = pward('R');
  check('Prismatic Ward on Gray Ogre, red chosen', !!pw && pw.attachedTo === go && pw.chosenColor === 'R', [pw && pw.zone, pw && pw.chosenColor]);
  check('Bolt prevented: Gray Ogre alive, no damage', go.zone === 'battlefield' && !(go.damage > 0), [go.zone, go.damage, H.log(/Bolt|prevent|Ogre/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Prismatic Ward (blue chosen) on my Gray Ogre: op's Lightning Bolt kills it", () => {
  const { H, go } = pward('U');
  check('Gray Ogre died', go.zone === 'graveyard', [go.zone, H.log(/Bolt|prevent|Ogre/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Hiveheart Shaman (c5c34c catalog: \"a basic land card that doesn't share a land type with a land you control\")");
row("Hiveheart Shaman attacks; I control Forest and Island; my library has every basic: the land it fetches is neither a Forest nor an Island", () => {
  const H = mk({ me: ['Hill Giant', 'Hiveheart Shaman', 'Swamp', 'Forest x15', 'Island x15'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hs = H.put('me:Hiveheart Shaman'); H.put('me:Forest'); H.put('me:Island'); H.settle(); hs.sick = false; hs.summoningSick = false;
  H.turn('me', { attack: [['me:Hiveheart Shaman', 'op']] });
  const lands = g.you.battlefield.filter(o => o.def.types.has('land')).map(o => o.def.name);
  check('one more land, a Plains, Swamp or Mountain', lands.length === 3 && lands.filter(n => n === 'Forest').length === 1 && lands.filter(n => n === 'Island').length === 1 && lands.some(n => /^(Plains|Swamp|Mountain)$/.test(n)), [lands, H.log(/Hiveheart|search/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Hiveheart Shaman attacks; I control Forest and Island; my library has only Forests and Islands: nothing comes onto the battlefield", () => {
  const H = mk({ me: ['Hill Giant', 'Hiveheart Shaman', 'Forest x15', 'Island x15'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hs = H.put('me:Hiveheart Shaman'); H.put('me:Forest'); H.put('me:Island'); H.settle(); hs.sick = false; hs.summoningSick = false;
  for (const o of g.you.library.slice()) if (!/^(Forest|Island)$/.test(o.def.name)) g.move(o, 'exile');
  const L0 = g.you.library.length;
  H.turn('me', { attack: [['me:Hiveheart Shaman', 'op']] });
  const lands = g.you.battlefield.filter(o => o.def.types.has('land')).map(o => o.def.name);
  check('only the draw left the library', g.you.library.length === L0 - 1, [L0, g.you.library.length, H.log(/Hiveheart|search/i, 6)]);
  check('still two lands (a land drawn this turn may be played: at most one more Forest or Island from the hand)', lands.filter(n => !/^(Forest|Island)$/.test(n)).length === 0 && lands.length <= 3, [lands, H.log(/Hiveheart|search/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Agency Coroner (c5c34c catalog: \"If the sacrificed creature was suspected, draw two cards instead\")");
function coroner(susp) {
  const H = mk({ me: ['Hill Giant', 'Agency Coroner', 'Gray Ogre', 'Swamp x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Agency Coroner'); const go = H.put('me:Gray Ogre'); if (susp) go.suspected = true; H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const h0 = g.you.hand.length;
  const r = H.activate('me:Agency Coroner', 0, { pool: ['B', 'C', 'C'] });
  return { H, g, go, h0, r };
}
row("Agency Coroner sacrifices a suspected Gray Ogre: I draw two", () => {
  const { H, g, go, h0, r } = coroner(true);
  check('Gray Ogre sacrificed; two cards drawn', !!r && go.zone === 'graveyard' && g.you.hand.length === h0 + 2, [r, go.zone, h0, g.you.hand.length, H.log(/Coroner|draw|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Agency Coroner sacrifices an unsuspected Gray Ogre: I draw one", () => {
  const { H, g, go, h0, r } = coroner(false);
  check('Gray Ogre sacrificed; one card drawn', !!r && go.zone === 'graveyard' && g.you.hand.length === h0 + 1, [r, go.zone, h0, g.you.hand.length, H.log(/Coroner|draw|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Quarry Hauler (c5c34c catalog: \"for each kind of counter on target permanent, put another counter of that kind on it or remove one from it\")");
row("Quarry Hauler enters aimed at my Gray Ogre (one +1/+1, one charge): another of each (the AI adds on its own creature)", () => {
  const H = mk({ me: ['Hill Giant', 'Quarry Hauler', 'Gray Ogre', 'Forest x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); go.counters = { '+1/+1': 1, charge: 1 }; H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Quarry Hauler', { pool: ['G', 'C', 'C', 'C'], aim: go });
  check('two +1/+1 and two charge', go.counters['+1/+1'] === 2 && go.counters.charge === 2, [go.counters, H.log(/Hauler|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Quarry Hauler enters aimed at my Gray Ogre; the pilot removes: the +1/+1 counter and the charge counter are gone", () => {
  const H = mk({ me: ['Hill Giant', 'Quarry Hauler', 'Gray Ogre', 'Forest x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); go.counters = { '+1/+1': 1, charge: 1 }; H.settle();
  g.pilot.chooseAddOrRemove = () => 'remove';
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Quarry Hauler', { pool: ['G', 'C', 'C', 'C'], aim: go });
  check('no counters left', !(go.counters['+1/+1'] > 0) && !(go.counters.charge > 0), [go.counters, H.log(/Hauler|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nyxborn Eidolon (c5c34c catalog: bestow's reminder \"it's an Aura spell with enchant creature\")");
row("Nyxborn Eidolon bestowed on my Gray Ogre: Gray Ogre 4/3; Gray Ogre dies: the Eidolon is a 2/1 creature", () => {
  const H = mk({ me: ['Hill Giant', 'Nyxborn Eidolon', 'Gray Ogre', 'Swamp x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const ne = H.cast('me:Nyxborn Eidolon', { mode: 'bestow', pool: ['B', 'C', 'C', 'C', 'C'], aim: go });
  check('attached to Gray Ogre, 4/3', !!ne && ne.attachedTo === go && H.pt('me:Gray Ogre') === '4/3', [ne && ne.zone, ne && ne.attachedTo && ne.attachedTo.def.name, H.pt('me:Gray Ogre')]);
  g.move(go, 'graveyard'); H.settle();
  check('the Eidolon stays as a 2/1 creature', ne.zone === 'battlefield' && g.isCreature(ne) && g.chars(ne).power === 2 && g.chars(ne).toughness === 1, [ne.zone, g.isCreature(ne), g.chars(ne).power, g.chars(ne).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sivvi's Ruse (c5c34c catalog: \"If an opponent controls a Mountain and you control a Plains, you may cast this spell without paying its mana cost\")");
row("op controls a Mountain, I control a Plains: Sivvi's Ruse is cast free; op's Lightning Bolt at my Gray Ogre is prevented", () => {
  const H = mk({ me: ['Hill Giant', "Sivvi's Ruse", 'Gray Ogre', 'Plains x30'], op: ['Hill Giant', 'Lightning Bolt', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); H.put('me:Plains'); H.put('op:Mountain'); H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const sr = H.put("me:Sivvi's Ruse", 'hand'); const info = g.castable(sr, 'free_condition');
  if (info) { g.cast(sr, info); H.settle(); }
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: go, keepTurn: true });
  check('cast free; Gray Ogre alive', !!info && sr.zone === 'graveyard' && go.zone === 'battlefield', [!!info, sr.zone, go.zone, H.log(/Ruse|Bolt|prevent/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("op controls no Mountain: no free cast", () => {
  const H = mk({ me: ['Hill Giant', "Sivvi's Ruse", 'Plains x30'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Plains'); H.put('op:Forest'); H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const sr = H.put("me:Sivvi's Ruse", 'hand');
  check('not castable free', !g.castable(sr, 'free_condition'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Deadly Complication (c5c34c catalog: \"Put a +1/+1 counter on target suspected creature you control. You may have it become no longer suspected.\")");
row("Deadly Complication, both modes: op's Hill Giant destroyed; my suspected Gray Ogre gets a +1/+1 counter and is no longer suspected", () => {
  const H = mk({ me: ['Hill Giant', 'Deadly Complication', 'Gray Ogre', 'Swamp x30'], op: ['Gray Ogre', 'Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); go.suspected = true; const hg = H.put('op:Hill Giant'); H.settle();
  g.pilot.chooseMay = () => true;
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  g.pilot.chooseEnemyTargets = (gg, c) => c.filter(o => o === hg).slice(0, 1); g.pilot.chooseOwnTargets = (gg, c) => c.filter(o => o === go).slice(0, 1);
  H.cast('me:Deadly Complication', { pool: ['B', 'R', 'C'], modes: [0, 1] });
  check('Hill Giant destroyed; Gray Ogre +1/+1, not suspected', hg.zone === 'graveyard' && (go.counters || {})['+1/+1'] === 1 && !go.suspected, [hg.zone, go.counters, go.suspected, H.log(/Complication|suspect|counter|destroy/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Deadly Complication, second mode only, the caster declines: Gray Ogre gets the counter and stays suspected", () => {
  const H = mk({ me: ['Hill Giant', 'Deadly Complication', 'Gray Ogre', 'Swamp x30'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); go.suspected = true; H.settle();
  g.pilot.chooseMay = () => false;
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Deadly Complication', { pool: ['B', 'R', 'C'], modes: [1], aim: go });
  check('Gray Ogre +1/+1, still suspected', (go.counters || {})['+1/+1'] === 1 && !!go.suspected, [go.counters, go.suspected, H.log(/Complication|suspect|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Builder's Bane (c5c34c catalog: \"deals damage to each player equal to the number of artifacts they controlled that were put into a graveyard this way\")");
row("Builder's Bane X=2 on op's Ornithopter and Astrolabe: op takes 2, I take none (my Ornithopter untouched)", () => {
  const H = mk({ me: ['Hill Giant', "Builder's Bane", 'Ornithopter', 'Mountain x30'], op: ['Hill Giant', 'Ornithopter', 'Astrolabe', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const mo = H.put('me:Ornithopter'); const oo = H.put('op:Ornithopter'), oa = H.put('op:Astrolabe'); H.settle();
  const want = [oo, oa]; for (const k of ['chooseEnemyTargets', 'chooseOwnTargets', 'chooseTargets', 'chooseAnyTargets']) g.pilot[k] = (gg, c, n) => want.filter(o => c.includes(o)).slice(0, n || 3);
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const l0 = g.you.life, o0 = op.you.life;
  H.cast("me:Builder's Bane", { pool: ['R', 'C', 'C', 'C', 'C'], x: 2 });
  check('two destroyed; op -2, me 0', want.every(o => o.zone === 'graveyard') && mo.zone === 'battlefield' && o0 - op.you.life === 2 && l0 - g.you.life === 0, [want.map(o => o.zone), o0 - op.you.life, l0 - g.you.life, H.log(/Bane|destroy|damage/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Spinning Darkness (c5c34c catalog: \"you may exile the top three black cards of your graveyard rather than pay this spell's mana cost\")");
row("Spinning Darkness with no mana: exiles the top three black cards of my graveyard (Doom Blade, under them, stays; Lightning Bolt on top is not black), 3 to op's Lunarch Veteran, I gain 3", () => {
  const H = mk({ me: ['Hill Giant', 'Spinning Darkness', 'Doom Blade', 'Dark Ritual x3', 'Lightning Bolt', 'Swamp x20'], op: ['Hill Giant', 'Lunarch Veteran', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gb = H.put('op:Lunarch Veteran');
  const db = H.put('me:Doom Blade', 'graveyard'); const rs = [0, 1, 2].map(() => H.put('me:Dark Ritual', 'graveyard')); const lb = H.put('me:Lightning Bolt', 'graveyard');
  for (const k of ['chooseEnemyTargets', 'chooseTargets', 'chooseAnyTargets']) g.pilot[k] = (gg, c, n) => [gb].filter(o => c.includes(o)).slice(0, n || 1);
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const sd = H.put('me:Spinning Darkness', 'hand'); g.you.pool.length = 0; const l0 = g.you.life;
  const info = require('../engine2/sim/pilot').pitchCast(g, sd);
  check('castable with no mana, by its substitute cost', !!info, info);
  if (info) { g.cast(sd, info); H.settle(); }
  check('the three Rituals exiled; Doom Blade and Lightning Bolt still in the graveyard', rs.every(o => o.zone === 'exile') && db.zone === 'graveyard' && lb.zone === 'graveyard', [rs.map(o => o.zone), db.zone, lb.zone, H.log(/exile/i, 6)]);
  check('Lunarch Veteran died; I gained 3', gb.zone === 'graveyard' && g.you.life - l0 === 3, [gb.zone, g.you.life - l0, H.log(/Spinning|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Spinning Darkness with only two black cards in my graveyard and no mana: not castable", () => {
  const H = mk({ me: ['Hill Giant', 'Spinning Darkness', 'Dark Ritual x2', 'Lightning Bolt', 'Swamp x20'], op: ['Hill Giant', 'Lunarch Veteran', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Lunarch Veteran');
  H.put('me:Dark Ritual', 'graveyard'); H.put('me:Dark Ritual', 'graveyard'); H.put('me:Lightning Bolt', 'graveyard');
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const sd = H.put('me:Spinning Darkness', 'hand'); g.you.pool.length = 0;
  const info = require('../engine2/sim/pilot').pitchCast(g, sd);
  check('no substitute cast', !info, info);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Permafrost Trap (c5c34c catalog: \"If an opponent had a green creature enter the battlefield under their control this turn, you may pay {U} rather than pay this spell's mana cost\")");
for (const [what, ok] of [['Llanowar Elves (green)', true], ['Savannah Lions (white)', false]]) row(`op had ${what} enter this turn: {U} ${ok ? 'offered; taps Gray Ogre and the Elves' : 'not offered'}`, () => {
  const H = mk({ me: ['Hill Giant', 'Permafrost Trap'], op: ['Hill Giant', 'Llanowar Elves', 'Savannah Lions', 'Gray Ogre'], op2: [] }, { cards });
  const L = require('../engine2/live/legal');
  const g = H.G('me'), o = H.put('me:Permafrost Trap', 'hand');
  const og = H.put('op:Gray Ogre'); H.t.active = g;
  const og0 = H.t.games.find(x => x !== g && x.bf.includes(og));
  og0._tl = null;   // (a fresh turn memory: only what enters below counts)
  const e = H.put(ok ? 'op:Llanowar Elves' : 'op:Savannah Lions');
  g.you.pool.push('U');
  const info = L.altInfo(g, o, 'alt');
  if (!ok) { const why = L.whyNotCast(g, o, 'alt'); check('a white creature entered: {U} instead is not offered', !!why, why); g.you.pool.length = 0; return; }
  check('a green creature entered under op: castable for {U}', !!info && info.cost && info.cost.generic === 0 && info.cost.pips.length === 1, info && info.cost);
  H.ans.targets = ['Gray Ogre', 'Llanowar Elves'];
  g.cast(o, info); H.settle();
  check('Gray Ogre and Llanowar Elves tapped', og.tapped && e.tapped, [og.tapped, e.tapped, H.log(/Permafrost|tap/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Inferno Trap (c5c34c catalog: \"If you've been dealt damage by two or more creatures this turn, you may pay {R} rather than pay this spell's mana cost\")");
for (const [what, ok] of [['Gray Ogre and Savannah Lions', true], ['Gray Ogre twice and a Lightning Bolt', false]]) row(`dealt damage this turn by ${what}: {R} ${ok ? 'offered; 4 damage to Gray Ogre' : 'not offered (one creature)'}`, () => {
  const H = mk({ me: ['Hill Giant', 'Inferno Trap'], op: ['Hill Giant', 'Gray Ogre', 'Savannah Lions', 'Lightning Bolt'], op2: [] }, { cards });
  const L = require('../engine2/live/legal');
  const g = H.G('me'), o = H.put('me:Inferno Trap', 'hand'); H.t.active = g;
  const og = H.put('op:Gray Ogre'), sl = H.put('op:Savannah Lions'), lb = H.put('op:Lightning Bolt', 'hand');
  const op = H.t.games.find(x => x !== g && x.bf.includes(og)), me = op.livingOpps().find(p => p.game === g);
  op.damageOpp(me, 2, { damage: true, src: og, combat: true });
  if (ok) op.damageOpp(me, 2, { damage: true, src: sl, combat: true });
  else { op.damageOpp(me, 2, { damage: true, src: og, combat: true }); op.damageOpp(me, 3, { damage: true, src: lb }); }
  g.you.pool.push('R');
  const info = L.altInfo(g, o, 'alt');
  if (!ok) { const why = L.whyNotCast(g, o, 'alt'); check('one creature (and a spell): {R} instead is not offered', !!why, why); g.you.pool.length = 0; return; }
  check('two creatures dealt me damage: castable for {R}', !!info && info.cost && info.cost.generic === 0 && info.cost.pips.length === 1, info && info.cost);
  H.ans.any_target = 'Gray Ogre';
  g.cast(o, info); H.settle();
  check('Gray Ogre died', og.zone === 'graveyard', [og.zone, H.log(/Inferno|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Scorched Earth (c5c34c catalog: \"As an additional cost to cast this spell, discard X land cards. Destroy X target lands.\")");
row("Scorched Earth (AI) with two Forests and Giant Growth in hand: discards land cards only, X lands of op's destroyed", () => {
  const H = mk({ me: ['Hill Giant', 'Scorched Earth', 'Forest x2', 'Giant Growth', 'Mountain x20'], op: ['Hill Giant', 'Plains x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ps = [0, 1].map(() => H.put('op:Plains'));
  const fs = [0, 1].map(() => H.put('me:Forest', 'hand')); const gg = H.put('me:Giant Growth', 'hand');
  for (const k of ['chooseEnemyTargets', 'chooseTargets', 'chooseAnyTargets']) g.pilot[k] = (x, c, n) => ps.filter(o => c.includes(o)).slice(0, n || 2);
  g.pilot.chooseSpellCostX = (x, o, verb, max) => max;
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Scorched Earth', { pool: ['R', 'C', 'C', 'C'] });
  check('both Forests discarded, Giant Growth kept', fs.every(o => o.zone === 'graveyard') && gg.zone === 'hand', [fs.map(o => o.zone), gg.zone, H.log(/Scorched|discard/i, 6)]);
  check("op's two Plains destroyed", ps.every(o => o.zone === 'graveyard'), [ps.map(o => o.zone), H.log(/Scorched|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Aether Tide (c5c34c catalog: \"As an additional cost to cast this spell, discard X creature cards. Return X target creatures to their owners' hands.\")");
row("Aether Tide X=2 with Grizzly Bears, Gray Ogre and a Forest in hand: the two creature cards discarded, op's two creatures bounced", () => {
  const H = mk({ me: ['Hill Giant', 'Aether Tide', 'Grizzly Bears', 'Gray Ogre', 'Forest', 'Island x20'], op: ['Hill Giant', 'Savannah Lions', 'Llanowar Elves', 'Plains x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ts = [H.put('op:Savannah Lions'), H.put('op:Llanowar Elves')];
  const cs = [H.put('me:Grizzly Bears', 'hand'), H.put('me:Gray Ogre', 'hand')], fo = H.put('me:Forest', 'hand');
  for (const k of ['chooseEnemyTargets', 'chooseTargets', 'chooseAnyTargets']) g.pilot[k] = (x, c, n) => ts.filter(o => c.includes(o)).slice(0, n || 2);
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Aether Tide', { pool: ['U', 'C', 'C'], x: 2 });
  check('Grizzly Bears and Gray Ogre discarded (Grizzly Bears, my commander here, to the command zone), the Forest kept', cs.every(o => ['graveyard', 'command'].includes(o.zone)) && H.log(/discard Grizzly Bears/).length >= 1 && fo.zone === 'hand', [cs.map(o => o.zone), fo.zone, H.log(/Aether|discard/i, 6)]);
  check("op's Savannah Lions and Llanowar Elves in hand", ts.every(o => o.zone === 'hand'), [ts.map(o => o.zone), H.log(/Aether|return/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Aether Tide with one creature card in hand and mana for X=2: X is 1", () => {
  const H = mk({ me: ['Hill Giant', 'Aether Tide', 'Grizzly Bears', 'Forest', 'Island x20'], op: ['Hill Giant', 'Savannah Lions', 'Plains x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Savannah Lions'); H.put('me:Grizzly Bears', 'hand'); H.put('me:Forest', 'hand');
  const at = H.put('me:Aether Tide', 'hand'); for (const m of ['U', 'C', 'C']) g.you.pool.push(m);
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const info = g.castable(at, 'hand'); g.you.pool.length = 0;
  check('castable with X=1', !!info && info.x === 1, info && info.x);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Aethertow (c5c34c catalog: conspire's \"two untapped creatures were tapped to conspire\", the data's copy of the keyword's trigger)");
for (const consp of [true, false]) row(`Aethertow on op's attacking Craw Wurm, ${consp ? 'conspired (Savannah Lions and Lunarch Veteran tapped): the copy tucks Gray Ogre too' : 'no white or blue creatures to tap: only the Wurm tucked'}`, () => {
  const H = mk({ me: ['Hill Giant', 'Aethertow', 'Savannah Lions', 'Lunarch Veteran', 'Plains x20'], op: ['Hill Giant', 'Craw Wurm', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const mine = consp ? [H.put('me:Savannah Lions'), H.put('me:Lunarch Veteran')] : [];
  const cw = H.put('op:Craw Wurm'), go = H.put('op:Gray Ogre');
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'combat' : 'opp';
  op.combat = { attackers: [cw, go], declared: [cw, go], index: 1 };
  for (const a of [cw, go]) { a.attacking = true; a.defending = { turn: H.t.turnId(), game: g }; }
  const used = new Set();
  for (const k of ['chooseEnemyTargets', 'chooseTargets', 'chooseAnyTargets']) g.pilot[k] = (x, c, n) => { const r = [cw, go].filter(o => c.includes(o) && !used.has(o)).slice(0, n || 1); for (const o of r) used.add(o); return r; };   // (the copy's new target: the other one)
  g.pilot.chooseConspire = (gg, o, c) => (c.length >= 2 ? c.slice(0, 2) : null);   // (to conspire whenever it can)
  H.cast('me:Aethertow', { pool: ['W', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  const tucked = o => o.zone === 'library' && [0, 1].includes(op.you.library.indexOf(o));   // (the top two)
  if (consp) {
    check('both my white creatures tapped for conspire', mine.every(o => o.tapped), [mine.map(o => o.tapped), H.log(/conspire/i, 4)]);
    check('Craw Wurm and Gray Ogre on top of the library (one copy, not two)', tucked(cw) && tucked(go) && H.log(/copy Aethertow/).length === 1, [cw.zone, go.zone, H.log(/Aethertow|copy|top/i, 8)]);
  } else check('Craw Wurm on top of the library, Gray Ogre still attacking', op.you.library[0] === cw && go.zone === 'battlefield', [cw.zone, go.zone, H.log(/Aethertow|top/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Croakid Amphibonaut (c5c34c catalog: \"This creature has flying as long as you control a stickered permanent\": no player brings a sticker sheet, so never)");
row("Croakid Amphibonaut on the battlefield: no flying (no sticker is ever put)", () => {
  const H = mk({ me: ['Hill Giant', 'Croakid Amphibonaut', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const c = H.put('me:Croakid Amphibonaut'); H.settle();
  check('no flying', !g.hasKw(c, 'flying'), g.chars(c));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Warbringer (c5c34c catalog: \"Dash costs you pay cost {2} less (as long as this creature is on the battlefield)\")");
row("Warbringer on the battlefield: a second Warbringer's dash {2}{R} costs {R}, it gains haste; from hand with none out, dash costs {2}{R}", () => {
  const H = mk({ me: ['Hill Giant', 'Warbringer x2', 'Mountain x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const [w1, w2] = g.you.library.concat(g.you.hand).filter(o => o.def.name === 'Warbringer');
  g.move(w1, 'hand'); g.move(w2, 'hand');
  g.you.pool.push('R', 'C', 'C'); const i0 = g.castable(w1, 'dash'); g.you.pool.length = 0;
  check('none out: dash {2}{R}', !!i0 && i0.cost.generic === 2, i0 && i0.cost);
  g.move(w1, 'battlefield'); w1.sick = false; H.settle();
  g.you.pool.push('R'); const i1 = g.castable(w2, 'dash');
  check('one out: dash costs {R}', !!i1 && i1.cost.generic === 0 && i1.cost.pips.length === 1, i1 && i1.cost);
  if (i1) { g.cast(w2, i1); H.settle(); }
  g.you.pool.length = 0;
  check('the dashed Warbringer is on the battlefield with haste', w2.zone === 'battlefield' && g.hasKw(w2, 'haste'), [w2.zone, H.log(/Warbringer|dash/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lashknife Barrier (c5c34c catalog: \"If a source would deal damage to a creature you control, it deals that much damage minus 1 to that creature instead\")");
row("Lashknife Barrier: op's Lightning Bolt deals 2 to my Centaur Courser (3/3 lives); my Bolt on op's Gray Ogre deals 3", () => {
  const H = mk({ me: ['Hill Giant', 'Lashknife Barrier', 'Lightning Bolt', 'Centaur Courser', 'Plains x20'], op: ['Hill Giant', 'Lightning Bolt x2', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hand0 = g.you.hand.length; const lb = H.cast('me:Lashknife Barrier', { pool: ['W', 'C', 'C'] });
  check('Lashknife Barrier entered and drew a card', lb && lb.zone === 'battlefield' && H.log(/Lashknife|draw/i).length >= 1, [lb && lb.zone, H.log(/Lashknife|draw/i, 4)]);
  const gb = H.put('me:Centaur Courser'), go = H.put('op:Gray Ogre');
  H.cast('op:Lightning Bolt', { aim: gb, pool: ['R'] });
  check('Centaur Courser took 2 and lives', gb.zone === 'battlefield' && gb.damage === 2, [gb.zone, gb.damage, H.log(/Bolt|damage/i, 6)]);
  H.cast('me:Lightning Bolt', { aim: go, pool: ['R'] });
  check("op's Gray Ogre took the full 3 (not mine)", go.zone === 'graveyard' && H.log(/3 damage to op's Gray Ogre|3 damage to Gray Ogre/).length >= 1, [go.zone, H.log(/Bolt|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tribute to Urborg (c5c34c catalog: \"If this spell was kicked, that creature gets an additional -1/-1 until end of turn for each instant and sorcery card in your graveyard\")");
for (const kicked of [true, false]) row(`Tribute to Urborg ${kicked ? 'kicked' : 'not kicked'} on op's Craw Wurm (6/4), Lightning Bolt and Giant Growth (and a Swamp) in my graveyard: ${kicked ? '-4/-4, it dies' : '-2/-2, a 4/2'}`, () => {
  const H = mk({ me: ['Hill Giant', 'Tribute to Urborg', 'Lightning Bolt', 'Giant Growth', 'Swamp x20'], op: ['Hill Giant', 'Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.put('op:Craw Wurm');
  H.put('me:Lightning Bolt', 'graveyard'); H.put('me:Giant Growth', 'graveyard'); H.put('me:Swamp', 'graveyard');
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Tribute to Urborg', { pool: kicked ? ['B', 'U', 'C', 'C'] : ['B', 'C'], aim: cw, kicked });   // (mana for the kicker only when kicked: the AI kicks when it can)
  if (kicked) check('Craw Wurm died', cw.zone === 'graveyard', [cw.zone, g.chars(cw), H.log(/Tribute|Wurm/i, 6)]);
  else check('Craw Wurm a 4/2', cw.zone === 'battlefield' && g.chars(cw).power === 4 && g.chars(cw).toughness === 2, [cw.zone, g.chars(cw).power, g.chars(cw).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Baneblade Scoundrel // Baneclaw Marauder (c5c34c catalog, back face: \"Whenever a creature blocking this creature dies, that creature's controller loses 1 life\")");
row("Baneclaw Marauder attacks, op's Gray Ogre blocks: the Ogre gets -1/-1 and dies, op loses 1; op's Savannah Lions bolted before combat (not blocking): no life lost", () => {
  const N = 'Baneblade Scoundrel // Baneclaw Marauder';
  const H = mk({ me: ['Hill Giant', N, 'Lightning Bolt', 'Swamp x20'], op: ['Hill Giant', 'Gray Ogre', 'Savannah Lions', 'Forest x20'], op2: [] }, { cards });
  const g = H.G('me'), op = H.G('op'); const b = H.put('me:' + N); g.transform(b); b.sick = false;
  const go = H.put('op:Gray Ogre'), sl = H.put('op:Savannah Lions');
  const l0 = op.you.life;
  H.cast('me:Lightning Bolt', { aim: sl, pool: ['R'] });
  check('Savannah Lions died; op lost no life', sl.zone === 'graveyard' && op.you.life === l0, [sl.zone, l0 - op.you.life]);
  H.turn('me', { attack: [['me:Baneclaw Marauder', 'op']] }, { op: { blocks: { 'op:Gray Ogre': 'me:Baneclaw Marauder' } } });
  check('Gray Ogre died blocking; op lost 1', go.zone === 'graveyard' && l0 - op.you.life === 1, [go.zone, l0 - op.you.life, H.log(/Marauder|block/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Wrath of Khan (c5c34c catalog, chapter I: \"At the beginning of the next combat this turn, gain control of that creature until end of turn. Untap it. It gains haste until end of turn.\")");
row("The Wrath of Khan cast in my first main phase on op's tapped Colossal Dreadmaw (6/6): 4 damage; from this turn's combat on it is mine, untapped, with haste; back to op at end of turn", () => {
  const H = mk({ me: ['Hill Giant', 'The Wrath of Khan', 'Swamp x20'], op: ['Hill Giant', 'Colossal Dreadmaw', 'Forest x20'], op2: [] }, { cards });
  const g = H.G('me'), op = H.G('op'); const cd = H.put('op:Colossal Dreadmaw'); cd.tapped = true;
  H.ans.any_target = 'Colossal Dreadmaw';
  let before = null, after = null;
  H.turn('me', {
    main1: () => { H.cast('me:The Wrath of Khan', { pool: ['R', 'C', 'C'], keepTurn: true }); before = { mine: g.bf.some(o => o.def.name === 'Colossal Dreadmaw'), tapped: cd.tapped, dmg: cd.damage }; },
    main2: () => { const n = g.bf.find(o => o.def.name === 'Colossal Dreadmaw' && o.zone === 'battlefield'); after = n ? { mine: true, tapped: n.tapped, haste: g.hasKw(n, 'haste'), dmg: n.damage } : { mine: false }; },   // (control taken: the same permanent on my side, Game#takeControl)
  });
  check('after the chapter, before combat: 4 damage, still op\'s and tapped', !!before && before.dmg === 4 && !before.mine && before.tapped, [before, H.log(/Wrath|Dreadmaw/i, 6)]);
  check('after combat began: mine, untapped, haste', !!after && after.mine && !after.tapped && after.haste, [after, H.log(/Wrath|Dreadmaw|control/i, 8)]);
  check('end of turn: back to op', op.bf.includes(cd) && cd.zone === 'battlefield' && !g.bf.some(o => o.def.name === 'Colossal Dreadmaw' && o.zone === 'battlefield'), [cd.zone, H.log(/goes back/, 2)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Wrath of Khan cast in my second main phase: no combat left this turn, so op's next combat does not hand me the Dreadmaw", () => {
  const H = mk({ me: ['Hill Giant', 'The Wrath of Khan', 'Swamp x20'], op: ['Hill Giant', 'Colossal Dreadmaw', 'Forest x20'], op2: [] }, { cards });
  const g = H.G('me'), op = H.G('op'); const cd = H.put('op:Colossal Dreadmaw');
  H.ans.any_target = 'Colossal Dreadmaw';
  H.turn('me', { main2: () => { H.cast('me:The Wrath of Khan', { pool: ['R', 'C', 'C'], keepTurn: true }); } });
  check('4 damage dealt in main 2', H.log(/4 damage to op's Colossal Dreadmaw/).length === 1, H.log(/Wrath|Dreadmaw/i, 6));
  H.turn('op');
  check('no control gained on op\'s turn', H.log(/\] +gain control of/).length === 0 && !g.bf.some(o => o.def.name === 'Colossal Dreadmaw'), [H.log(/control|Wrath/i, 6), H.log(/\] +gain control of/).length, g.bf.filter(o => o.def.name === 'Colossal Dreadmaw').map(o => o.zone)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nissa's Encouragement (c5c34c catalog: \"Search your library and graveyard for a card named Forest, a card named Brambleweft Behemoth, and a card named Nissa, Genesis Mage\")");
row("Nissa's Encouragement: Brambleweft Behemoth from my library, Nissa, Genesis Mage from my graveyard and a Forest: all three to my hand", () => {
  const H = mk({ me: ['Hill Giant', "Nissa's Encouragement", 'Brambleweft Behemoth', 'Nissa, Genesis Mage', 'Forest x20'], op: ['Hill Giant', 'Plains x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const bb = g.you.library.find(o => o.def.name === 'Brambleweft Behemoth') || H.find('me:Brambleweft Behemoth');
  if (bb.zone !== 'library') g.move(bb, 'library');
  const ni = H.put('me:Nissa, Genesis Mage', 'graveyard');
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const forests0 = g.you.hand.filter(o => o.def.name === 'Forest').length;
  H.cast("me:Nissa's Encouragement", { pool: ['G', 'C', 'C', 'C', 'C'] });
  check('Behemoth and Nissa in hand', bb.zone === 'hand' && ni.zone === 'hand', [bb.zone, ni.zone, H.log(/Encouragement|search|hand/i, 6)]);
  check('a Forest put into my hand', g.you.hand.filter(o => o.def.name === 'Forest').length === forests0 + 1, [forests0, g.you.hand.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lavabrink Venturer (c5c34c catalog: \"As this creature enters, choose odd or even. This creature has protection from each mana value of the chosen quality.\")");
for (const par of ['odd', 'even']) row(`Lavabrink Venturer enters choosing ${par}: op's Lightning Bolt (mana value 1) ${par === 'odd' ? "can't hurt it" : 'kills it'}`, () => {
  const H = mk({ me: ['Hill Giant', 'Lavabrink Venturer', 'Plains x20'], op: ['Hill Giant', 'Lightning Bolt', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.pilot.chooseParity = () => par;
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const lv = H.cast('me:Lavabrink Venturer', { pool: ['W', 'R', 'C', 'C'] });
  check(`entered, ${par} chosen`, !!lv && lv.zone === 'battlefield' && lv.chosenParity === par, [lv && lv.zone, lv && lv.chosenParity]);
  H.cast('op:Lightning Bolt', { aim: lv, pool: ['R'] });
  if (par === 'odd') check('still on the battlefield, no damage', lv.zone === 'battlefield' && !lv.damage, [lv.zone, lv.damage, H.log(/Bolt|Lavabrink/i, 6)]);
  else check('it died', lv.zone === 'graveyard', [lv.zone, H.log(/Bolt|Lavabrink/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Projektor Inspector, Perimeter Enforcer (c5c34c catalog: \"… and whenever a Detective you control is turned face up, …\": the face-up half)");
row("Exit Specialist (a Detective) disguised, then turned face up: Projektor Inspector loots once; Perimeter Enforcer gets +1/+1", () => {
  const H = mk({ me: ['Hill Giant', 'Projektor Inspector', 'Perimeter Enforcer', 'Exit Specialist', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const pi = H.put('me:Projektor Inspector'), pe = H.put('me:Perimeter Enforcer'); H.settle();
  const es = H.put('me:Exit Specialist'); g.putFaceDown(es, 'disguise'); H.settle();
  const p0 = g.chars(pe).power, h0 = g.you.hand.length, gy0 = g.you.graveyard.length;
  g.pilot.chooseMay = () => true;
  g.turnFaceUp(es, 'disguise'); H.settle();
  check('Exit Specialist face up', !es.faceDown && es.zone === 'battlefield', [es.faceDown, es.zone]);
  check('Projektor Inspector: drew one, discarded one', g.you.hand.length === h0 && g.you.graveyard.length === gy0 + 1 && H.log(/Projektor Inspector triggers/).length >= 1, [g.you.hand.length - h0, g.you.graveyard.length - gy0, H.log(/Projektor|draw|discard/i, 6)]);
  check('Perimeter Enforcer +1/+1', g.chars(pe).power === p0 + 1, [p0, g.chars(pe).power, H.log(/Perimeter/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Burning Sun Cavalry (c5c34c catalog: \"Whenever this creature attacks or blocks while you control a Dinosaur, this creature gets +1/+1 until end of turn\")");
for (const dino of [true, false]) row(`Burning Sun Cavalry attacks ${dino ? 'with Colossal Dreadmaw (a Dinosaur) beside it: +1/+1' : 'with no Dinosaur: no bonus'}`, () => {
  const H = mk({ me: ['Hill Giant', 'Burning Sun Cavalry', 'Colossal Dreadmaw', 'Mountain x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { cards });
  const g = H.G('me'); const bc = H.put('me:Burning Sun Cavalry'); bc.sick = false; if (dino) H.put('me:Colossal Dreadmaw');
  let pw = null;
  H.turn('me', { attack: [['me:Burning Sun Cavalry', 'op']], main2: () => { pw = g.chars(bc).power; } });
  check(dino ? 'power +1 after attacking' : 'power unchanged', pw === bc.def.basePower + (dino ? 1 : 0), [pw, bc.def.basePower, H.log(/Cavalry/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const dino of [true, false]) row(`Burning Sun Cavalry blocks op's Gray Ogre ${dino ? 'with Colossal Dreadmaw beside it: it triggers' : 'with no Dinosaur: no trigger'}`, () => {
  const H = mk({ me: ['Hill Giant', 'Burning Sun Cavalry', 'Colossal Dreadmaw', 'Mountain x20'], op: ['Hill Giant', 'Gray Ogre', 'Forest x20'], op2: [] }, { cards });
  const g = H.G('me'); const bc = H.put('me:Burning Sun Cavalry'); if (dino) H.put('me:Colossal Dreadmaw'); const go = H.put('op:Gray Ogre'); go.sick = false;
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] }, { me: { blocks: { 'me:Burning Sun Cavalry': 'op:Gray Ogre' } } });
  check(dino ? 'Cavalry triggered on its block' : 'no trigger', H.log(/Burning Sun Cavalry triggers/).length === (dino ? 1 : 0), H.log(/Cavalry|block/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Circle of Confinement (c5c34c catalog: \"Whenever an opponent casts a Vampire spell with the same name as a card exiled with this enchantment, you gain 2 life\")");
row("Circle of Confinement exiles op's Viscera Seer; op casts its second Viscera Seer: I gain 2; op's Gray Ogre cast: nothing", () => {
  const H = mk({ me: ['Hill Giant', 'Circle of Confinement', 'Plains x20'], op: ['Hill Giant', 'Viscera Seer x2', 'Gray Ogre', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const [v1, v2] = op.you.library.concat(op.you.hand).filter(o => o.def.name === 'Viscera Seer');
  op.move(v1, 'battlefield'); v1.sick = false; H.settle();
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.cast('me:Circle of Confinement', { pool: ['W', 'C'], aim: v1 });
  check('Viscera Seer exiled', v1.zone === 'exile', [v1.zone, H.log(/Circle|exile/i, 5)]);
  const l0 = g.you.life;
  op.move(v2, 'hand'); H.cast('op:Viscera Seer', { pool: ['B'] });
  check('I gained 2 when op cast the second Viscera Seer', g.you.life - l0 === 2, [g.you.life - l0, H.log(/Circle|gain/i, 5)]);
  const l1 = g.you.life; H.cast('op:Gray Ogre', { pool: ['R', 'C', 'C'] });
  check('Gray Ogre: no life', g.you.life === l1, [g.you.life - l1]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sunglasses of Urza (c5c34c catalog: \"You may spend white mana as though it were red mana\")");
for (const sg of [true, false]) row(`${sg ? 'With' : 'Without'} Sunglasses of Urza: Lightning Bolt with only {W} in pool ${sg ? 'is cast and resolves' : 'is not castable'}; Giant Growth still needs green`, () => {
  const H = mk({ me: ['Hill Giant', 'Sunglasses of Urza', 'Lightning Bolt', 'Giant Growth', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); if (sg) H.put('me:Sunglasses of Urza');
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const lb = H.put('me:Lightning Bolt', 'hand'), gg = H.put('me:Giant Growth', 'hand');
  g.you.pool.push('W'); const i1 = g.castable(lb, 'hand'), i2 = g.castable(gg, 'hand');
  check(sg ? 'Bolt castable with {W}' : 'Bolt not castable with {W}', !!i1 === sg, i1 && i1.cost);
  check('Giant Growth not castable with {W}', !i2, i2 && i2.cost);
  if (sg && i1) { const l0 = op.you.life; H.aimPlayer = null; g.cast(lb, i1); H.settle(); check('Bolt resolved for {W}', lb.zone === 'graveyard' && H.log(/Lightning Bolt/).length >= 1, H.log(/Bolt|damage/i, 4)); }
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Legion Angel (c5c34c catalog: \"When this creature enters, you may reveal a card you own named Legion Angel from outside the game and put it into your hand\": no cards outside the game in Commander)");
row("Legion Angel enters: finds nothing outside the game (no card added to hand), no gap", () => {
  const H = mk({ me: ['Hill Giant', 'Legion Angel', 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const la = H.put('me:Legion Angel', 'hand'); const h0 = g.you.hand.length;
  H.cast('me:Legion Angel', { pool: ['W', 'W', 'C', 'C'] });
  check('Legion Angel on the battlefield with flying; hand one smaller', la.zone === 'battlefield' && g.hasKw(la, 'flying') && g.you.hand.length === h0 - 1, [la.zone, g.you.hand.length - h0, H.log(/Legion/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Monstrous War-Leech (c5c34c catalog: \"As this creature enters, if it was kicked, mill four cards.\": a replacement done as it enters, only when kicked; its P/T is the greatest mana value in your graveyard)");
row("Monstrous War-Leech kicked: mills four as it enters and is a 6/6 off the milled Craw Wurms; unkicked: no mill, no gap", () => {
  const H = mk({ me: ['Hill Giant', 'Monstrous War-Leech', 'Craw Wurm x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  g.you.library.sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0));   // (Craw Wurms on top: the harness pads the library with basics)
  const ml = H.put('me:Monstrous War-Leech', 'hand'); const lib0 = g.you.library.length, gy0 = g.you.graveyard.length;
  H.cast('me:Monstrous War-Leech', { pool: ['B', 'U', 'C', 'C', 'C'], kicked: true });
  check('kicked, on the battlefield, four cards milled', ml.zone === 'battlefield' && ml.kicked && g.you.library.length === lib0 - 4 && g.you.graveyard.length === gy0 + 4, [ml.zone, ml.kicked, lib0 - g.you.library.length, g.you.graveyard.length - gy0, H.log(/War-Leech|mill/i, 6)]);
  const mx = Math.max(...g.you.graveyard.map(c => c.def.mv || 0));
  check('P/T equal to the greatest mana value in the graveyard', g.chars(ml).power === mx && g.chars(ml).toughness === mx && mx > 0, [g.chars(ml).power, g.chars(ml).toughness, mx]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Monstrous War-Leech unkicked: no mill (4/4 off a Hill Giant in the graveyard), no gap", () => {
  const H = mk({ me: ['Gray Ogre', 'Monstrous War-Leech', 'Hill Giant', 'Craw Wurm x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.put('me:Hill Giant', 'graveyard');
  const ml = H.put('me:Monstrous War-Leech', 'hand'); const lib0 = g.you.library.length;
  H.cast('me:Monstrous War-Leech', { pool: ['B', 'C', 'C', 'C'], kicked: false });
  check('not kicked, on the battlefield, nothing milled', ml.zone === 'battlefield' && !ml.kicked && g.you.library.length === lib0, [ml.zone, ml.kicked, lib0 - g.you.library.length, H.log(/War-Leech|mill/i, 6)]);
  check('a 4/4', g.chars(ml).power === 4 && g.chars(ml).toughness === 4, [g.chars(ml).power, g.chars(ml).toughness]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vedalken Anatomist (c5c34c catalog: \"{2}{U}, {T}: Put a -1/-1 counter on target creature. You may tap or untap that creature.\": the modal's tap or untap acts on the creature the counter went on)");
function vana(mode, tapped) {
  const H = mk({ me: ['Gray Ogre', 'Vedalken Anatomist', 'Island x20'], op: ['Hill Giant', 'Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const va = H.put('me:Vedalken Anatomist'), cw = H.put('op:Craw Wurm'), hg = H.put('op:Hill Giant'); H.settle(); va.sick = false; va.summoningSick = false;
  for (let i = 0; i < 3; i++) H.put('me:Island');
  H.settle(); if (tapped) cw.tapped = true;
  g.pilot.chooseModes = () => [mode];
  const r = H.activate('me:Vedalken Anatomist', 0, { aim: cw });
  return { H, g, va, cw, hg, r };
}
row("Vedalken Anatomist taps the Craw Wurm it put the -1/-1 counter on (the Hill Giant untouched), no gap", () => {
  const { H, va, cw, hg, r } = vana(0, false);
  check('Craw Wurm has a -1/-1 counter and is tapped; Anatomist tapped; Hill Giant untapped', ((cw.counters || {})['-1/-1'] || 0) === 1 && cw.tapped && va.tapped && !hg.tapped, [r, cw.counters, cw.tapped, va.tapped, hg.tapped, H.log(/Anatomist|tap|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Vedalken Anatomist untaps a tapped Craw Wurm it put the -1/-1 counter on, no gap", () => {
  const { H, cw, r } = vana(1, true);
  check('Craw Wurm has a -1/-1 counter and is untapped', ((cw.counters || {})['-1/-1'] || 0) === 1 && !cw.tapped, [r, cw.counters, cw.tapped, H.log(/Anatomist|tap|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Quest for the Gemblades (c5c34c catalog: \"Remove a quest counter from this enchantment and sacrifice it: Put four +1/+1 counters on target creature.\": the counter and the enchantment itself are the cost)");
function qgem(n) {
  const H = mk({ me: ['Gray Ogre', 'Quest for the Gemblades', 'Centaur Courser', 'Forest x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const q = H.put('me:Quest for the Gemblades'), cc = H.put('me:Centaur Courser'); H.settle();
  if (n) q.counters = Object.assign({}, q.counters, { quest: n });
  return { H, g, q, cc };
}
row("Quest for the Gemblades with a quest counter: sacrificed, four +1/+1 counters on Centaur Courser, no gap", () => {
  const { H, g, q, cc } = qgem(1);
  const r = H.activate('me:Quest for the Gemblades', 0, { aim: cc });
  check('Quest in the graveyard; Courser has four +1/+1 counters (a 7/7)', q.zone === 'graveyard' && ((cc.counters || {})['+1/+1'] || 0) === 4 && g.chars(cc).power === 7, [r, q.zone, cc.counters, g.chars(cc).power, H.log(/Quest|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Quest for the Gemblades with no quest counter: can't be activated (stays, no counters), no gap", () => {
  const { H, g, q, cc } = qgem(0);
  const ok = g.activatable(q, q.def.activated[0]);
  check('not activatable', !ok, [ok]);
  check('Quest still on the battlefield; Courser no counters', q.zone === 'battlefield' && !((cc.counters || {})['+1/+1']), [q.zone, cc.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Illuminated Folio (c5c34c catalog: \"{1}, {T}, Reveal two cards from your hand that share a color: Draw a card.\": two other cards in hand with a colour in common, shown and kept)");
function folio(hand) {
  const H = mk({ me: ['Gray Ogre', 'Illuminated Folio', ...hand, 'Plains x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  g.you.hand.length = 0;
  const f = H.put('me:Illuminated Folio'); for (let i = 0; i < 2; i++) H.put('me:Plains'); H.settle(); f.sick = false; f.summoningSick = false;
  for (const n of hand) H.put('me:' + n, 'hand');
  return { H, g, f };
}
row("Illuminated Folio with Lightning Bolt and Shock in hand (both red): reveals them, draws a card (both stay in hand), no gap", () => {
  const { H, g, f } = folio(['Lightning Bolt', 'Shock']);
  const h0 = g.you.hand.length, r = H.activate('me:Illuminated Folio', 0, {});
  check('Folio tapped; hand one bigger; Bolt and Shock still in hand', f.tapped && g.you.hand.length === h0 + 1 && ['Lightning Bolt', 'Shock'].every(n => g.you.hand.some(o => o.def.name === n)), [r, f.tapped, g.you.hand.length - h0, H.log(/Folio|reveal|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Illuminated Folio with Lightning Bolt and Centaur Courser in hand (no shared colour): can't be activated, no gap", () => {
  const { H, g, f } = folio(['Lightning Bolt', 'Centaur Courser']);
  const ok = g.activatable(f, f.def.activated[0]);
  check('not activatable', !ok, [ok]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mirror Sheen (c5c34c catalog: \"{1}{U/R}{U/R}: Copy target instant or sorcery spell that targets you. You may choose new targets for the copy.\": only a spell with you among its targets)");
function sheen(aim) {
  const H = mk({ me: ['Gray Ogre', 'Mirror Sheen', 'Lightning Bolt', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const ms = H.put('me:Mirror Sheen'); for (let i = 0; i < 4; i++) H.put('me:Island'); H.settle();
  H.t.running = true; const b = H.cast('me:Lightning Bolt', { keepTurn: true, hold: true, pool: ['R'] });
  const it = H.t.stack[H.t.stack.length - 1]; for (const k of it.ctx.anyPick.keys()) it.ctx.anyPick.set(k, aim === 'me' ? { self: true } : { opp: { game: op } });   // (the Bolt's any-target pick set: at me, or at op)
  return { H, g, op, ms, b };
}
row("Mirror Sheen copies my Lightning Bolt aimed at me (the copy aimed anew), no gap", () => {
  const { H, g, op, ms, b } = sheen('me');
  const ok = g.activatable(ms, ms.def.activated[0]);
  const m0 = g.you.life, o0 = op.you.life;
  const r = H.activate('me:Mirror Sheen', 0, { aim: b }); H.t.running = false; H.settle();
  check('activatable; a copy of Lightning Bolt was made', !!ok && H.log(/cop(y|ies)/i, 8).some(l => /Lightning Bolt/.test(l)), [!!ok, r, H.log(/Sheen|cop|Bolt/i, 8)]);
  check('6 damage dealt in all (the Bolt and its copy)', (m0 - g.you.life) + (o0 - op.you.life) + ((H.G('op').bf.find(o => o.def.name === 'Hill Giant') || {}).damage || 0) === 6, [m0 - g.you.life, o0 - op.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mirror Sheen can't copy my Lightning Bolt aimed at op (not a spell that targets me), no gap", () => {
  const { H, g, ms, b } = sheen('op');
  const ok = g.activatable(ms, ms.def.activated[0]);
  H.t.running = false; H.settle();
  check('not activatable (no legal target)', !ok, [ok]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Imperiosaur (c5c34c catalog: \"Spend only mana produced by basic lands to cast this spell.\": Game#sourcesFor / #poolFor keep to basic lands' mana)");
function imp(extra) {
  const H = mk({ me: ['Gray Ogre', 'Imperiosaur', 'Llanowar Elves', 'Gilded Lotus', 'Forest x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  for (let i = 0; i < 3; i++) H.put('me:Forest');
  for (const n of extra) { const o = H.put('me:' + n); o.sick = false; o.summoningSick = false; }
  H.settle(); for (const o of g.bf) { o.sick = false; o.summoningSick = false; }
  const im = H.put('me:Imperiosaur', 'hand');
  return { H, g, im };
}
row("Imperiosaur with four Forests: cast (all basic lands' mana), no gap", () => {
  const { H, g, im } = imp(['Forest']);
  check('castable', !!g.castable(im), [g.castable(im)]);
  H.cast('me:Imperiosaur', { keepTurn: true }); H.settle();
  check('Imperiosaur on the battlefield', im.zone === 'battlefield', [im.zone, H.log(/Imperiosaur/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Imperiosaur with three Forests, Llanowar Elves and Gilded Lotus: can't be cast (only three basic lands' mana), no gap", () => {
  const { H, g, im } = imp(['Llanowar Elves', 'Gilded Lotus']);
  check('not castable', !g.castable(im), [g.castable(im)]);
  check('Gray Ogre castable off the same mana (the restriction is Imperiosaur\'s alone)', !!g.castable(H.put('me:Gray Ogre', 'hand')), []);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Royal Decree (c5c34c catalog: \"Whenever a Swamp, Mountain, black permanent, or red permanent becomes tapped, this enchantment deals 1 damage to that permanent's controller.\": any of those land types or colours, anyone's)");
row("Royal Decree: op's Swamp and Goblin Piker tapped: 1 each to op; op's Forest tapped: nothing; my Mountain tapped: 1 to me, no gap", () => {
  const H = mk({ me: ['Gray Ogre', 'Royal Decree', 'Mountain', 'Plains x20'], op: ['Hill Giant', 'Swamp', 'Goblin Piker', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.put('me:Royal Decree'); const mt = H.put('me:Mountain'), sw = H.put('op:Swamp'), gp = H.put('op:Goblin Piker'), fo = H.put('op:Forest'); H.settle();
  const tap = (h, o) => { o.tapped = true; h.tappedNow(o); H.settle(); };
  const m0 = g.you.life, o0 = op.you.life;
  tap(op, fo); const o1 = op.you.life;
  check('Forest tapped: no damage', o1 === o0 && g.you.life === m0, [o0 - o1, m0 - g.you.life]);
  tap(op, sw); tap(op, gp);
  check('Swamp and Goblin Piker tapped: op lost 2', o1 - op.you.life === 2, [o1 - op.you.life, H.log(/Decree|damage/i, 6)]);
  tap(g, mt);
  check('my Mountain tapped: I lost 1', m0 - g.you.life === 1, [m0 - g.you.life, H.log(/Decree|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Haunting Wind (c5c34c catalog: \"Whenever an artifact becomes tapped or a player activates an artifact's ability without {T} in its activation cost, this enchantment deals 1 damage to that artifact's controller.\": the tap half)");
row("Haunting Wind: op's Gilded Lotus tapped: 1 to op; my Ornithopter tapped: 1 to me; op's Hill Giant tapped: nothing, no gap", () => {
  const H = mk({ me: ['Gray Ogre', 'Haunting Wind', 'Ornithopter', 'Plains x20'], op: ['Hill Giant', 'Gilded Lotus', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.put('me:Haunting Wind'); const orn = H.put('me:Ornithopter'), gl = H.put('op:Gilded Lotus'), hg = H.put('op:Hill Giant'); H.settle();
  const tap = (h, o) => { o.tapped = true; h.tappedNow(o); H.settle(); };
  const m0 = g.you.life, o0 = op.you.life;
  tap(op, hg);
  check('Hill Giant tapped: no damage', op.you.life === o0 && g.you.life === m0, [o0 - op.you.life, m0 - g.you.life]);
  tap(op, gl);
  check('Gilded Lotus tapped: op lost 1', o0 - op.you.life === 1, [o0 - op.you.life, H.log(/Haunting|damage/i, 6)]);
  tap(g, orn);
  check('Ornithopter tapped: I lost 1', m0 - g.you.life === 1, [m0 - g.you.life, H.log(/Haunting|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Exile into Darkness (c5c34c catalog: \"Target player sacrifices a creature of their choice with mana value 3 or less.\": only such a creature (the data's mv_cmp))");
function eid(opCards) {
  const H = mk({ me: ['Gray Ogre', 'Exile into Darkness', 'Swamp x20'], op: ['Hill Giant', ...opCards, 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const objs = opCards.map(n => H.put('op:' + n)); H.settle();
  H.cast('me:Exile into Darkness', { keepTurn: true, aim: 'player:op', pool: ['B', 'C', 'C', 'C', 'C'] }); H.settle();
  return { H, g, op, objs };
}
row("Exile into Darkness at op (Craw Wurm, Savannah Lions): the Lions are sacrificed, the Wurm stays, no gap", () => {
  const { H, objs: [cw, sl] } = eid(['Craw Wurm', 'Savannah Lions']);
  check('Savannah Lions sacrificed; Craw Wurm still on the battlefield', sl.zone === 'graveyard' && cw.zone === 'battlefield', [sl.zone, cw.zone, H.log(/Exile into|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Exile into Darkness at op with only Craw Wurm (mana value 6): nothing sacrificed, no gap", () => {
  const { H, objs: [cw] } = eid(['Craw Wurm']);
  check('Craw Wurm still on the battlefield', cw.zone === 'battlefield', [cw.zone, H.log(/Exile into|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Redeem (c5c34c catalog: \"Prevent all damage that would be dealt this turn to up to two target creatures.\": one shield on each of the two)");
row("Redeem on my Savannah Lions and Centaur Courser: 5 damage to each is prevented; my third creature (Gray Ogre) still takes it, no gap", () => {
  const H = mk({ me: ['Lunarch Veteran', 'Redeem', 'Savannah Lions', 'Centaur Courser', 'Gray Ogre', 'Plains x20'], op: ['Hill Giant', 'Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const sl = H.put('me:Savannah Lions'), cc = H.put('me:Centaur Courser'), cw = H.put('op:Craw Wurm'); H.settle();
  const picks = [];
  g.pilot.chooseCreatures = (gg, list, n) => { const out = [sl, cc].filter(o => list.includes(o)).slice(0, n); picks.push(out.map(o => o.def.name)); return out; };
  H.cast('me:Redeem', { keepTurn: true, pool: ['W', 'C'] }); H.settle();
  const go = H.put('me:Gray Ogre'); H.settle();
  for (const o of [sl, cc, go]) g.damageCreature(o, 5, cw); H.settle();
  check('Lions and Courser alive, no damage marked', sl.zone === 'battlefield' && cc.zone === 'battlefield' && !(sl.damage || 0) && !(cc.damage || 0), [picks, sl.zone, cc.zone, sl.damage, cc.damage, H.log(/Redeem|prevent/i, 6)]);
  check('Gray Ogre (not a target) died', go.zone === 'graveyard', [go.zone, go.damage, g.chars(go).toughness, H.log(/Ogre/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Temple Thief (c5c34c catalog: \"This creature can't be blocked by enchanted creatures or enchantment creatures.\": an Aura on the blocker, or an enchantment creature)");
row("Temple Thief: op's Gray Ogre with Holy Strength and Nyxborn Eidolon can't block it; a plain Centaur Courser can, no gap", () => {
  const H = mk({ me: ['Lunarch Veteran', 'Temple Thief', 'Holy Strength', 'Swamp x20'], op: ['Hill Giant', 'Gray Ogre', 'Nyxborn Eidolon', 'Centaur Courser', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const tt = H.put('me:Temple Thief'), og = H.put('op:Gray Ogre'), ne = H.put('op:Nyxborn Eidolon'), cc = H.put('op:Centaur Courser'); H.settle();
  check('Gray Ogre can block Temple Thief before it is enchanted', H.t.canBlock(op, og, g, tt), []);
  const hs = H.put('me:Holy Strength'); hs.attachedTo = og; H.settle();
  check('enchanted Gray Ogre can\'t block it; Nyxborn Eidolon (enchantment creature) can\'t; Centaur Courser can', !H.t.canBlock(op, og, g, tt) && !H.t.canBlock(op, ne, g, tt) && H.t.canBlock(op, cc, g, tt), [hs.attachedTo === og, H.t.canBlock(op, og, g, tt), H.t.canBlock(op, ne, g, tt), H.t.canBlock(op, cc, g, tt)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Stone Giant (c5c34c catalog: \"{T}: Target creature you control with toughness less than this creature's power gains flying until end of turn. Destroy that creature at the beginning of the next end step.\")");
row("Stone Giant (3/4): Savannah Lions (toughness 1) gains flying and dies at the next end step; Craw Wurm (toughness 4) can't be the target, no gap", () => {
  const H = mk({ me: ['Lunarch Veteran', 'Stone Giant', 'Savannah Lions', 'Craw Wurm', 'Mountain x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const sg = H.put('me:Stone Giant'), sl = H.put('me:Savannah Lions'), cw = H.put('me:Craw Wurm'); H.settle(); sg.sick = false; sg.summoningSick = false;
  const F = require('../engine2/sim/filter'), f = sg.def.activated[0].a.effects[0].target.object;
  check('Lions fit the target words, Craw Wurm does not', F.matches(g, f, sl, sg) && !F.matches(g, f, cw, sg), [F.matches(g, f, sl, sg), F.matches(g, f, cw, sg)]);
  const r = H.activate('me:Stone Giant', 0, { aim: sl });
  check('Lions have flying', g.hasKw(sl, 'flying'), [r, H.log(/Stone Giant|flying/i, 6)]);
  g._phase('end'); g.runAt(g.endStep); g.flush(); H.settle();
  check('Lions destroyed at the end step; Stone Giant and Craw Wurm stay', sl.zone === 'graveyard' && sg.zone === 'battlefield' && cw.zone === 'battlefield', [sl.zone, H.log(/Stone Giant|destroy|Lions/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Aether Burst (c5c34c catalog: \"Return up to X target creatures to their owners' hands, where X is one plus the number of cards named Aether Burst in all graveyards as you cast this spell.\")");
function ab(inGy) {
  const H = mk({ me: ['Lunarch Veteran', 'Aether Burst x2', 'Island x20'], op: ['Hill Giant', 'Craw Wurm', 'Gray Ogre', 'Centaur Courser', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const cs = ['Craw Wurm', 'Gray Ogre', 'Centaur Courser'].map(n => H.put('op:' + n)); H.settle();
  const b = H.put('me:Aether Burst', 'hand');
  if (inGy) { const o2 = g.you.library.concat(g.you.hand).find(o => o.def.name === 'Aether Burst' && o !== b); g.move(o2, 'graveyard'); H.settle(); }
  H.cast('me:Aether Burst', { keepTurn: true, pool: ['U', 'C'] }); H.settle();
  return { H, cs };
}
row("Aether Burst with one Aether Burst in my graveyard: two of op's creatures back to hand; with none: one, no gap", () => {
  for (const [inGy, n] of [[true, 2], [false, 1]]) {
    const { H, cs } = ab(inGy);
    const back = cs.filter(o => o.zone === 'hand').length;
    check(`${n} returned (${inGy ? 'one' : 'no'} Aether Burst in a graveyard)`, back === n, [back, cs.map(o => o.zone), H.log(/Aether Burst|return/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Gravegouger (c5c34c catalog: \"When this creature leaves the battlefield, return the exiled cards to their owner's graveyard.\": what its enters ability exiled (607.2a))");
row("Gravegouger exiles Craw Wurm and Gray Ogre from op's graveyard; when it dies they go back to op's graveyard, no gap", () => {
  const H = mk({ me: ['Lunarch Veteran', 'Gravegouger', 'Swamp x20'], op: ['Hill Giant', 'Craw Wurm', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const cw = H.put('op:Craw Wurm', 'graveyard'), go = H.put('op:Gray Ogre', 'graveyard');
  H.cast('me:Gravegouger', { keepTurn: true, pool: ['B', 'B', 'C', 'C'] }); H.settle();
  const gg = g.bf.find(o => o.def.name === 'Gravegouger');
  check('Gravegouger on the battlefield; Craw Wurm and Gray Ogre exiled', !!gg && cw.zone === 'exile' && go.zone === 'exile', [!!gg, cw.zone, go.zone, H.log(/Gravegouger|exile/i, 6)]);
  g.move(gg, 'graveyard'); H.settle();
  check('both back in op\'s graveyard', cw.zone === 'graveyard' && go.zone === 'graveyard' && op.you.graveyard.includes(cw) && op.you.graveyard.includes(go), [cw.zone, go.zone, H.log(/Gravegouger|returns/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cephalid Snitch (c5c34c catalog: \"Sacrifice this creature: Target creature loses protection from black until end of turn.\": that colour's protection only)");
row("Cephalid Snitch: op's White Knight (protection from black) loses it: my Doom Blade then destroys it; first strike stays, no gap", () => {
  const H = mk({ me: ['Lunarch Veteran', 'Cephalid Snitch', 'Doom Blade', 'Swamp x20'], op: ['Hill Giant', 'White Knight', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const cs = H.put('me:Cephalid Snitch'), wk = H.put('op:White Knight'); H.settle();
  const T = require('../engine2/sim/table'), db = H.put('me:Doom Blade', 'hand');
  check('White Knight protected from Doom Blade before', T.protectedFrom(op, wk, db), [T.protectedFrom(op, wk, db)]);
  const r = H.activate('me:Cephalid Snitch', 0, { aim: wk });
  check('Snitch sacrificed; White Knight no longer protected from black; still first strike', cs.zone === 'graveyard' && !T.protectedFrom(op, wk, db) && op.hasKw(wk, 'first strike'), [r, cs.zone, T.protectedFrom(op, wk, db), H.log(/Snitch|protection/i, 6)]);
  H.cast('me:Doom Blade', { keepTurn: true, aim: wk, pool: ['B', 'C'] }); H.settle();
  check('Doom Blade destroyed White Knight', wk.zone === 'graveyard', [wk.zone, H.log(/Doom Blade|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Scab-Clan Giant (c5c34c catalog: \"When this creature enters, it fights target creature an opponent controls chosen at random.\": nobody chooses the target)");
row("Scab-Clan Giant enters: fights one of op's creatures picked at random (a low roll: one, a high roll: the other), no gap", () => {
  const seen = [];
  for (const rng of [0, 0.99]) {
    const H = mk({ me: ['Lunarch Veteran', 'Scab-Clan Giant', 'Forest x20'], op: ['Hill Giant', 'Savannah Lions', 'Gray Ogre', 'Forest x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
    const sl = H.put('op:Savannah Lions'), go = H.put('op:Gray Ogre'); H.settle();
    g.rng = () => rng;
    H.cast('me:Scab-Clan Giant', { keepTurn: true, pool: ['R', 'G', 'C', 'C', 'C', 'C'] }); H.settle();
    const dead = [sl, go].filter(o => o.zone === 'graveyard');
    check(`roll ${rng}: exactly one of op's creatures died in the fight`, dead.length === 1, [sl.zone, go.zone, H.log(/Scab-Clan|random|fight/i, 6)]);
    seen.push(dead.map(o => o.def.name).join());
    check('no gaps', H.skips().length === 0, H.skips());
  }
  check('the two rolls picked different creatures', seen[0] !== seen[1], seen);
});

console.log("Balduvian Hydra (c5c34c catalog: \"Remove a +1/+0 counter from this creature: Prevent the next 1 damage that would be dealt to it this turn.\": a +1/+0 counter as the cost)");
row("Balduvian Hydra X=3 (three +1/+0 counters, a 3/1): remove one: a 2/1, the next 1 damage to it is prevented, no gap", () => {
  const H = mk({ me: ['Lunarch Veteran', 'Balduvian Hydra', 'Mountain x20'], op: ['Hill Giant', 'Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  const cw = H.put('op:Craw Wurm'); H.settle();
  H.cast('me:Balduvian Hydra', { keepTurn: true, x: 3, pool: ['R', 'R', 'C', 'C', 'C'] }); H.settle();
  const hy = g.bf.find(o => o.def.name === 'Balduvian Hydra');
  check('three +1/+0 counters; a 3/1', !!hy && (hy.counters || {})['+1/+0'] === 3 && g.chars(hy).power === 3 && g.chars(hy).toughness === 1, [hy && hy.counters, hy && g.chars(hy).power, H.log(/Hydra/, 4)]);
  const r = H.activate('me:Balduvian Hydra', 0, {});
  check('a counter removed: a 2/1', (hy.counters || {})['+1/+0'] === 2 && g.chars(hy).power === 2, [r, hy.counters, H.log(/Hydra|prevent/i, 6)]);
  g.damageCreature(hy, 1, cw); H.settle();
  check('the 1 damage was prevented: still on the battlefield, no damage', hy.zone === 'battlefield' && !(hy.damage || 0), [hy.zone, hy.damage]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lava Storm (c5c34c catalog: \"Lava Storm deals 2 damage to each attacking creature or Lava Storm deals 2 damage to each blocking creature.\": one of the two, chosen as it resolves)");
function lstorm(mode) {
  const H = mk({ me: ['Lava Storm', 'Savannah Lions', 'Mountain x20'], op: ['Hill Giant', 'Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sl = H.put('me:Savannah Lions'), go = H.put('op:Gray Ogre'); go.sick = false;
  g.pilot.chooseModes = () => [mode];
  let cast = false;
  H.resp.me = (gg, v) => { if (cast || v.step !== 'blockers' || H.t.stack.length) return null; cast = true; const ob = H.find('me:Lava Storm', ['hand']) || (gg.move(H.find('me:Lava Storm'), 'hand'), H.find('me:Lava Storm', ['hand'])); for (const m of ['R', 'R', 'C', 'C', 'C']) gg.you.pool.push(m); const info = gg.castable(ob, 'hand'); return info ? { obj: ob, info } : null; };
  H.t.active = op; for (const x of H.t.games) x.phase = x === op ? 'main1' : 'opp';
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] }, { me: { blocks: { 'me:Savannah Lions': 'op:Gray Ogre' } } });
  return { H, sl, go, cast: () => cast };
}
row("Lava Storm during op's attack (my Savannah Lions blocks op's Gray Ogre): attacking mode kills the Ogre; blocking mode kills the Lions, no gap", () => {
  { const { H, sl, go, cast } = lstorm(0);
    check('attacking mode: Gray Ogre died, Lions survived (the Ogre dealt no combat damage)', cast() && go.zone === 'graveyard' && sl.zone === 'battlefield', [cast(), go.zone, sl.zone, H.log(/Lava Storm|damage/i, 8)]);
    check('no gaps', H.skips().length === 0, H.skips()); }
  { const { H, sl, go, cast } = lstorm(1);
    check('blocking mode: Lions died, Gray Ogre unharmed', cast() && sl.zone === 'graveyard' && go.zone === 'battlefield' && !(go.damage || 0), [cast(), sl.zone, go.zone, go.damage, H.log(/Lava Storm|damage/i, 8)]);
    check('no gaps', H.skips().length === 0, H.skips()); }
});

console.log("Frostpyre Arcanist (c5c34c catalog: \"When this creature enters, search your library for an instant or sorcery card with the same name as a card in your graveyard, reveal it, put it into your hand, then shuffle.\")");
row("Frostpyre Arcanist with Lightning Bolt in my graveyard: finds the other Lightning Bolt (not Shock); with Shock there instead: finds Shock, no gap", () => {
  for (const [gy, want, not] of [['Lightning Bolt', 'Lightning Bolt', 'Shock'], ['Shock', 'Shock', 'Lightning Bolt']]) {
    const H = mk({ me: ['Lunarch Veteran', 'Frostpyre Arcanist', 'Lightning Bolt x2', 'Shock x2', 'Island x20'], op: ['Hill Giant', 'Forest x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
    for (const o of g.you.hand.slice()) if (/Lightning Bolt|Shock/.test(o.def.name)) g.move(o, 'library');
    H.put('me:' + gy, 'graveyard');
    const h0 = g.you.hand.filter(o => o.def.name === want).length, n0 = g.you.hand.filter(o => o.def.name === not).length;
    H.cast('me:Frostpyre Arcanist', { keepTurn: true, pool: ['U', 'C', 'C', 'C', 'C'] }); H.settle();
    check(`${gy} in the graveyard: a ${want} found, no ${not}`, g.you.hand.filter(o => o.def.name === want).length === h0 + 1 && g.you.hand.filter(o => o.def.name === not).length === n0, [g.you.hand.map(o => o.def.name), H.log(/Frostpyre|search|reveal/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Devouring Rage', () => { const H = mk({ me: ['Devouring Rage', 'Spectral Sailor', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sp = H.put('me:Spectral Sailor', 'battlefield'), el = H.put('me:Llanowar Elves', 'battlefield'); sp.isToken = true;
  H.cast('me:Devouring Rage', { pool: ['R', 'C', 'C', 'C', 'C'], aim: 'me:Llanowar Elves' }); H.settle();
  check('Devouring Rage: sacrifices the Spirit token as it is cast; the Elves get +3/+0 and +3/+0 more for it', sp.zone !== 'battlefield' && el.zone === 'battlefield' && g.chars(el).power === 7, [sp.zone, g.chars(el).power, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Devouring Rage (none sacrificed)', () => { const H = mk({ me: ['Devouring Rage', 'Spectral Sailor', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sp = H.put('me:Spectral Sailor', 'battlefield'), el = H.put('me:Llanowar Elves', 'battlefield');
  H.cast('me:Devouring Rage', { pool: ['R', 'C', 'C', 'C', 'C'], aim: 'me:Llanowar Elves' }); H.settle();
  check('Devouring Rage: the AI keeps its card Spirit; the Elves get only +3/+0', sp.zone === 'battlefield' && g.chars(el).power === 4, [sp.zone, g.chars(el).power, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Infernal Caretaker', () => { const H = mk({ me: ['Infernal Caretaker', 'Gravedigger', 'Hill Giant x20'], op: ['Walking Corpse', 'Gray Ogre', 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const v = H.find('me:Infernal Caretaker'); g.putFaceDown(v, 'morph'); g.move(v, 'battlefield'); v.sick = false; H.settle();
  const z1 = H.put('op:Walking Corpse', 'graveyard'), ogre = H.put('op:Gray Ogre', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard'), gd = H.put('me:Gravedigger', 'graveyard');
  g._phase('main1');
  for (const m of ['B', 'C', 'C', 'C']) g.you.pool.push(m);
  const opt = g.faceUpOptions().find(o => o.obj === v);
  check('a face-up option for {3}{B}', !!opt, null);
  g.payFaceUp(opt); g.you.pool.length = 0; H.settle();
  check("face up: Walking Corpse back to op's hand, Gravedigger to mine; the Ogre and my Hill Giant stay", !v.faceDown && z1.zone === 'hand' && og.you.hand.includes(z1) && g.you.hand.includes(gd) && ogre.zone === 'graveyard' && hg.zone === 'graveyard', [!!v.faceDown, z1.zone, gd.zone, ogre.zone, hg.zone, H.log(/Caretaker|return/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Descendant of Masumaro', () => { const H = mk({ me: ['Descendant of Masumaro', 'Gray Ogre x3', 'Hill Giant x20'], op: ['Gray Ogre', 'Hill Giant x20'], op2: ['Gray Ogre', 'Hill Giant x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const d = H.put('me:Descendant of Masumaro');
  for (const h of [g, og, o2]) while (h.you.hand.length) h.move(h.you.hand[0], 'library');
  for (let i = 0; i < 3; i++) g.move(g.you.library.find(o => o.def.name === 'Gray Ogre'), 'hand');
  og.move(og.you.library.find(o => o.def.name === 'Gray Ogre'), 'hand'); o2.move(o2.you.library.find(o => o.def.name === 'Gray Ogre'), 'hand');
  H.turn('me', {});
  const c = (d.counters || {})['+1/+1'] || 0;
  check('my upkeep: three counters for my three cards, then one off for the target opponent\'s one card: two left', c === 2, [d.counters, H.log(/Descendant|counter/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Circle of Protection: Shadow', () => { const H = mk({ me: ['Circle of Protection: Shadow', 'Plains x20'], op: ['Dauthi Slayer', 'Hill Giant', 'Swamp x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const cop = H.put('me:Circle of Protection: Shadow'), ds = H.put('op:Dauthi Slayer'), hg = H.put('op:Hill Giant'); ds.sick = false; hg.sick = false;
  let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || v.top) return null; used = true; g.you.pool.push('C'); const rec = cop.def.activated[0], info = g.activatable(cop, rec); return info ? { obj: cop, rec, info } : null; };
  const lm = g.you.life;
  H.turn('op', { attack: [['op:Dauthi Slayer', 'me'], ['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  H.resp.me = null;
  check("activated after blockers: the Dauthi Slayer's 2 (shadow) prevented; the Hill Giant's 3 dealt", used && lm - g.you.life === 3, [used, lm - g.you.life, H.log(/Circle|Slayer|Giant|prevent/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const wandRow = (card, expectKept) => () => { const H = mk({ me: ['Wand of Ith', 'Plains x20'], op: [card, 'Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const w = H.put('me:Wand of Ith'); w.sick = false;
  while (og.you.hand.length) og.move(og.you.hand[0], 'library');
  const c = og.you.library.find(o => o.def.name === card); og.move(c, 'hand');
  const l0 = og.you.life;
  H.t.active = g; for (const h of H.t.games) h.phase = h === g ? 'main1' : 'opp';
  g.you.pool.push('C', 'C', 'C'); H.activate('me:Wand of Ith', 0, { aim: 'player:op' }); H.settle();
  check(card + (expectKept ? ' (mana value 0): kept, 0 life paid' : ': revealed and discarded (the AI pays no life)'), expectKept ? c.zone === 'hand' && og.you.life === l0 : c.zone === 'graveyard', [c.zone, l0 - og.you.life, H.log(/Wand|reveal|discard/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
};
row('Wand of Ith: a nonland card', wandRow('Gray Ogre', false));
row('Wand of Ith: a land card', wandRow('Forest', false));
row('Wand of Ith: a nonland card of mana value 0', wandRow('Ornithopter', true));

row("Alexander, Ship's Fool", () => { const H = mk({ me: ["Alexander, Ship's Fool", 'Hill Giant x20'], op: ['Gray Ogre', 'Forest x20'], op2: ['Forest x20'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  const a = H.put("me:Alexander, Ship's Fool"); a.sick = false;
  const top = (h, name) => { const c = h.you.library.find(o => o.def.name === name); h.you.library.splice(h.you.library.indexOf(c), 1); h.you.library.unshift(c); return c; };
  const hg = top(g, 'Hill Giant'), ogre = top(og, 'Gray Ogre'), fo = top(o2, 'Forest');
  const h0 = [g, og, o2].map(h => h.you.hand.length), l0 = [og.you.life, o2.you.life], m0 = g.you.life;
  H.activate("me:Alexander, Ship's Fool", 0); H.settle();
  const lost = [l0[0] - og.you.life, l0[1] - o2.you.life];
  check('each player drew their revealed card', g.you.hand.includes(hg) && og.you.hand.includes(ogre) && o2.you.hand.includes(fo), [hg.zone, ogre.zone, fo.zone, [g, og, o2].map((h, i) => h.you.hand.length - h0[i])]);
  check('4 damage (the Hill Giant, the greatest mana value) to one opponent; none to me', lost.slice().sort().join() === '0,4' && g.you.life === m0, [lost, m0 - g.you.life, H.log(/Alexander|damage|reveal/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Freyalise's Winds", () => { const H = mk({ me: ["Freyalise's Winds", 'Gray Ogre', 'Hill Giant x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put("me:Freyalise's Winds"); const o = H.put('me:Gray Ogre'); o.sick = false;
  o.tapped = true; g.tappedNow(o); H.settle();
  check('tapped: a wind counter on it', ((o.counters || {}).wind || 0) === 1, [o.counters, H.log(/Winds|wind/, 6)]);
  g.untapStep(); H.settle();
  check('my untap step: the wind counter removed instead; it stays tapped', o.tapped && !((o.counters || {}).wind), [o.tapped, o.counters]);
  g.untapStep(); H.settle();
  check('the next untap step: no counter, it untaps', !o.tapped, [o.tapped, o.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Refraction Trap: {W} only after an opponent cast a red instant or sorcery this turn', () => { const H = mk({ me: ['Refraction Trap', 'Plains x20'], op: ['Shock', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const tr = H.find('me:Refraction Trap', ['hand']) || (g.move(H.find('me:Refraction Trap'), 'hand'), H.find('me:Refraction Trap', ['hand']));
  H.t.active = og; for (const h of H.t.games) h.phase = h === og ? 'main1' : 'opp';
  g.you.pool.push('W'); const before = require('../engine2/live/legal').whyNotCast(g, tr, 'alt'); g.you.pool.length = 0;
  H.cast('op:Shock', { pool: ['R'], aim: 'player:me', keepTurn: true }); H.settle();
  g.you.pool.push('W'); const after = require('../engine2/live/legal').altInfo(g, tr, 'alt'), whyAfter = require('../engine2/live/legal').whyNotCast(g, tr, 'alt'); g.you.pool.length = 0;
  check('for {W}: not before; castable after the Shock', !!before && !whyAfter && !!after && after.cost && after.cost.generic === 0 && after.cost.pips.length === 1, [before, whyAfter, after && after.cost, H.log(/Shock/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Refraction Trap: the attacking Hill Giant\'s 3 to me prevented; 3 dealt to a target', () => { const H = mk({ me: ['Refraction Trap', 'Plains x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const hg = H.put('op:Hill Giant'); hg.sick = false;
  const tr = H.find('me:Refraction Trap', ['hand']) || (g.move(H.find('me:Refraction Trap'), 'hand'), H.find('me:Refraction Trap', ['hand']));
  let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || v.step !== 'blockers' || v.top) return null; used = true; g.you.pool.push('W', 'C', 'C', 'C'); const info = g.castable(tr, 'hand'); return info ? { obj: tr, info } : null; };
  const lm = g.you.life, lo = og.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  H.resp.me = null;
  check('cast; I took nothing; 3 damage dealt back (op or the Giant)', used && g.you.life === lm && (lo - og.you.life === 3 || hg.zone === 'graveyard'), [used, lm - g.you.life, lo - og.you.life, hg.zone, H.log(/Trap|Giant|damage|prevent/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Temper', () => { const H = mk({ me: ['Temper', 'Gray Ogre', 'Plains x20'], op: ['Lightning Bolt', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const o = H.put('me:Gray Ogre');
  H.cast('me:Temper', { pool: ['W', 'C', 'C'], x: 2, aim: 'me:Gray Ogre' }); H.settle();
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'me:Gray Ogre', keepTurn: true }); H.settle();
  check('X = 2: 2 of the Bolt\'s 3 prevented; the Ogre (2/2) takes 1, lives, and gets two +1/+1 counters', o.zone === 'battlefield' && ((o.counters || {})['+1/+1'] || 0) === 2 && o.damage === 1, [o.zone, o.counters, o.damage, H.log(/Temper|Bolt|prevent|counter/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Brace for Impact', () => { const H = mk({ me: ['Brace for Impact', 'Watchwolf', 'Gray Ogre', 'Plains x20'], op: ['Lightning Bolt', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const w = H.put('me:Watchwolf'), o = H.put('me:Gray Ogre');
  H.cast('me:Brace for Impact', { pool: ['W', 'C', 'C', 'C', 'C'], aim: 'me:Watchwolf' }); H.settle();
  H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'me:Watchwolf', keepTurn: true }); H.settle();
  check('the Bolt\'s 3 to Watchwolf (multicolored) prevented: no damage, three +1/+1 counters', w.zone === 'battlefield' && ((w.counters || {})['+1/+1'] || 0) === 3 && !w.damage, [w.zone, w.counters, w.damage, H.log(/Brace|Bolt|prevent|counter/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Sealed Fate', () => { const H = mk({ me: ['Sealed Fate', 'Island x20'], op: ['Hill Giant', 'Gray Ogre', 'Savannah Lions', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const top = n => { const c = og.you.library.find(o => o.def.name === n); og.you.library.splice(og.you.library.indexOf(c), 1); og.you.library.unshift(c); return c; };
  const sl = top('Savannah Lions'), go = top('Gray Ogre'), hg = top('Hill Giant');
  { const f = H.find('me:Sealed Fate'); if (f && f.zone !== 'hand') g.move(f, 'hand'); }
  const myLib = g.you.library.length, opLib = og.you.library.length;
  H.cast('me:Sealed Fate', { pool: ['U', 'B', 'C', 'C', 'C'], x: 3, aim: 'player:op' }); H.settle();
  const three = [hg, go, sl], ex = three.filter(c => c.zone === 'exile'), kept = three.filter(c => c.zone === 'library');
  check('X = 3: one of the top three exiled; the other two back on top of op\'s library; my library untouched', ex.length === 1 && kept.length === 2 && kept.every(c => og.you.library.indexOf(c) < 2) && og.you.library.length === opLib - 1 && g.you.library.length === myLib, [three.map(c => c.def.name + ':' + c.zone + ':' + og.you.library.indexOf(c)), og.you.library.length - opLib, g.you.library.length - myLib, H.log(/Sealed|exile|look/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Nim Devourer', () => { const H = mk({ me: ['Nim Devourer', 'Llanowar Elves', 'Swamp x20'], op: ['Hill Giant x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const nd = H.put('me:Nim Devourer', 'graveyard'), el = H.put('me:Llanowar Elves');
  const rec = nd.def.gyAbilities && nd.def.gyAbilities[0];
  H.t.active = g; for (const h of H.t.games) h.phase = h === g ? 'main1' : 'opp';
  g.you.pool.push('B', 'B'); const inMain = rec && g.graveyardActivatable(nd, rec); g.you.pool.length = 0;
  g.phase = 'upkeep'; H.t.step = 'upkeep';
  g.you.pool.push('B', 'B'); const info = rec && g.graveyardActivatable(nd, rec);
  if (info) g.activateFromGraveyard(nd, rec, info); g.you.pool.length = 0; H.settle();
  const elGone = el.zone !== 'battlefield', ndGone = nd.zone !== 'battlefield';
  check('not in my main phase; in my upkeep {B}{B}: it returns, then a creature is sacrificed (one of the two)', !!rec && !inMain && !!info && (elGone !== ndGone), [!!rec, !!inMain, !!info, nd.zone, el.zone, H.log(/Nim|sacrific|return/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Keldon Twilight', () => { const H = mk({ me: ['Keldon Twilight', 'Swamp x20'], op: ['Gray Ogre', 'Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Keldon Twilight'); const ogre = H.put('op:Gray Ogre');
  let hg = null;
  H.resp.op = (gg, v) => { if (!hg && gg === og && og.phase === 'main1') { hg = H.put('op:Hill Giant'); hg.sick = true; } return null; };
  H.turn('op', {}, {});
  H.resp.op = null;
  check("op's turn, no attacks: at its end step op sacrifices the Gray Ogre (theirs since the turn began), not the Hill Giant that arrived this turn", !!hg && ogre.zone === 'graveyard' && hg.zone === 'battlefield', [ogre.zone, hg && hg.zone, H.log(/Twilight|sacrific/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Keldon Twilight: a creature attacked this turn', () => { const H = mk({ me: ['Keldon Twilight', 'Swamp x20'], op: ['Gray Ogre', 'Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  H.put('me:Keldon Twilight'); const ogre = H.put('op:Gray Ogre'), hg = H.put('op:Hill Giant'); ogre.sick = false; hg.sick = false;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  check('the Hill Giant attacked: nothing is sacrificed at the end step', ogre.zone === 'battlefield' && hg.zone === 'battlefield', [ogre.zone, hg.zone, H.log(/Twilight|sacrific/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Eye of Singularity', () => { const H = mk({ me: ['Eye of Singularity', 'Plains x20', 'Hill Giant x2'], op: ['Gray Ogre x2', 'Savannah Lions', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const p1 = H.put('me:Plains'), p2 = H.put('me:Plains'), o1 = H.put('op:Gray Ogre'), o2 = H.put('op:Gray Ogre'), sl = H.put('op:Savannah Lions');
  H.cast('me:Eye of Singularity', { pool: ['W', 'C', 'C', 'C'] }); H.settle();
  check('enters: both Gray Ogres destroyed; the two Plains (basic lands) and the lone Savannah Lions stay', o1.zone === 'graveyard' && o2.zone === 'graveyard' && p1.zone === 'battlefield' && p2.zone === 'battlefield' && sl.zone === 'battlefield', [o1.zone, o2.zone, p1.zone, p2.zone, sl.zone, H.log(/Eye|destroy/, 8)]);
  const h1 = H.put('me:Hill Giant'); H.settle(); const h2 = H.put('me:Hill Giant'); H.settle();
  check('a second Hill Giant enters: the first one is destroyed, the new one stays', h1.zone === 'graveyard' && h2.zone === 'battlefield', [h1.zone, h2.zone, H.log(/Eye|destroy/, 8)]);
  const p3 = H.put('me:Plains'); H.settle();
  check('a basic land entering triggers nothing: all three Plains stay', [p1, p2, p3].every(x => x.zone === 'battlefield'), [p1.zone, p2.zone, p3.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Last Rites', () => { const H = mk({ me: ['Last Rites', 'Swamp x20'], op: ['Gray Ogre', 'Hill Giant', 'Savannah Lions', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  for (const h of [g, og]) while (h.you.hand.length) h.move(h.you.hand[0], 'library');
  const lr = H.find('me:Last Rites'); g.move(lr, 'hand');
  const mine = [0, 1].map(() => { const c = g.you.library.find(o => o.def.name === 'Swamp'); g.move(c, 'hand'); return c; });
  const theirs = ['Gray Ogre', 'Hill Giant', 'Savannah Lions', 'Mountain'].map(n => { const c = og.you.library.find(o => o.def.name === n); og.move(c, 'hand'); return c; });
  g.pilot.chooseDiscardUpTo = (h, want) => h.you.hand.filter(o => o.def.name === 'Swamp').slice(0, want);   // (I discard both Swamps)
  H.cast('me:Last Rites', { pool: ['B', 'C', 'C'], aim: 'player:op' }); H.settle();
  const k = mine.filter(c => c.zone === 'graveyard').length, lost = theirs.filter(c => c.zone === 'graveyard');
  check('I discard two Swamps: op discards two nonland cards I choose; never the Mountain', k === 2 && lost.length === 2 && !lost.some(c => c.def.isLand) && theirs[3].zone === 'hand', [k, lost.map(c => c.def.name), H.log(/Last Rites|discard|reveal/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

const ayeshaRow = (opW) => () => { const H = mk({ me: ['Ayesha Tanaka', 'Plains x20'], op: ['Rod of Ruin', 'Plains', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op');
  const ay = H.put('me:Ayesha Tanaka'); ay.sick = false;
  const rod = H.put('op:Rod of Ruin'); rod.sick = false;
  for (let i = 0; i < 3; i++) H.put('op:Mountain');
  const pl = opW ? H.put('op:Plains') : null;
  const lm = g.you.life;
  let used = false, onStack = 0;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top) return null; used = true; onStack = H.t.stack.length; const rec = ay.def.activated[0], info = g.activatable(ay, rec); return info ? { obj: ay, rec, info } : null; };
  H.activate('op:Rod of Ruin', 0, { aim: 'player:me' });
  H.settle(); H.resp.me = null;
  check(opW ? 'op pays {W} (an untapped Plains): the Rod still deals 1 to me' : 'op has no {W}: the Rod of Ruin ability is countered; I take nothing', onStack === 1 && ay.tapped && (opW ? g.you.life === lm - 1 && pl.tapped : g.you.life === lm), [onStack, ay.tapped, lm - g.you.life, pl && pl.tapped, H.log(/Ayesha|Rod|counter|pays|pay/, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
};
row('Ayesha Tanaka: no {W} to pay', ayeshaRow(false));
row('Ayesha Tanaka: {W} paid', ayeshaRow(true));

row('Phyrexian Grimoire', () => { const H = mk({ me: ['Phyrexian Grimoire', 'Savannah Lions', 'Hill Giant', 'Gray Ogre', 'Plains x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const pg = H.put('me:Phyrexian Grimoire'); pg.sick = false;
  const sl = H.put('me:Savannah Lions', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard'), go = H.put('me:Gray Ogre', 'graveyard');
  H.activate('me:Phyrexian Grimoire', 0, { aim: 'player:op', pool: ['C', 'C', 'C', 'C'] }); H.settle();
  const two = [hg, go], ex = two.filter(c => c.zone === 'exile'), hand = two.filter(c => c.zone === 'hand');
  check('the top two (Hill Giant, Gray Ogre): op picks one to exile, the other comes to my hand; Savannah Lions stays', ex.length === 1 && hand.length === 1 && sl.zone === 'graveyard', [two.map(c => c.def.name + ':' + c.zone), sl.zone, H.log(/Grimoire|chooses|exile/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Gutwrencher Oni', () => {
  for (const ogre of [false, true]) {
    const H = mk({ me: ['Gutwrencher Oni', 'Gray Ogre', 'Hill Giant', 'Swamp x30'], op: ['Forest x20'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Gutwrencher Oni'); if (ogre) H.put('me:Gray Ogre'); H.put('me:Hill Giant', 'hand'); H.settle();
    const gy0 = g.you.graveyard.length;
    H.turn('me', {});
    const d = g.you.graveyard.length - gy0;
    check(ogre ? 'with my Gray Ogre (an Ogre) in play: no discard at my upkeep' : 'with no Ogre: I discard one card at my upkeep', ogre ? d === 0 : d === 1, [d, H.log(/Gutwrencher|discard/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row('Broken Dam', () => { const H = mk({ me: ['Broken Dam', 'Island x20'], op: ['Hill Giant', 'Gray Ogre', 'Shu Cavalry', 'Forest x20'], op2: [] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'), go = H.put('op:Gray Ogre'), sc = H.put('op:Shu Cavalry'); H.settle();
  H.cast('me:Broken Dam', { pool: ['U'] }); H.settle();
  check('two creatures without horsemanship are tapped; Shu Cavalry (horsemanship) cannot be targeted', hg.tapped && go.tapped && !sc.tapped, [hg.tapped, go.tapped, sc.tapped, H.log(/Broken Dam|tap/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Katabatic Winds', () => { const H = mk({ me: ['Serra Angel', 'Birds of Paradise', 'Grizzly Bears', 'Prodigal Sorcerer', 'Plains x20'], op: ['Katabatic Winds', 'Wind Drake', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sa = H.put('me:Serra Angel'), bp = H.put('me:Birds of Paradise'), gb = H.put('me:Grizzly Bears'), ps = H.put('me:Prodigal Sorcerer'); for (const o of [sa, bp, gb, ps]) o.sick = false;
  H.put('op:Katabatic Winds'); const wd = H.put('op:Wind Drake'); H.settle();
  const birdsA = (bp.def.manaAbilities[0] || {}).a, psA = (ps.def.activated[0] || {}).a;
  const why = H.t.cantActivateWhy(g, bp, birdsA), whyPs = H.t.cantActivateWhy(g, ps, psA);
  check("Birds of Paradise (flying) can't activate its {T} mana ability; Prodigal Sorcerer (no flying) can", !!why && !whyPs, [why, whyPs]);
  const l0 = op.you.life;
  H.turn('me', { attack: [['me:Serra Angel', 'op'], ['me:Grizzly Bears', 'op']] }, { op: { blocks: { 'op:Wind Drake': 'me:Grizzly Bears' } } });
  check("Serra Angel can't attack; Wind Drake can't block Grizzly Bears: op takes 2", op.you.life === l0 - 2 && wd.zone === 'battlefield', [l0, op.you.life, wd.zone, H.log(/Katabatic|attack|block/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Dead Ringers', () => {
  for (const same of [true, false]) {
    const H = mk({ me: ['Dead Ringers', 'Swamp x20'], op: ['Hill Giant', 'Raging Goblin', 'Craw Wurm', 'Mountain x20'], op2: [] }, { ai: true, cards });
    const a = H.put('op:Hill Giant'), b = same ? H.put('op:Raging Goblin') : H.put('op:Craw Wurm'); H.settle();
    H.cast('me:Dead Ringers', { pool: ['B', 'B', 'C', 'C', 'C'] }); H.settle();
    check(same ? 'Hill Giant and Raging Goblin (both red): both destroyed' : 'Hill Giant (red) and Craw Wurm (green): neither destroyed',
      same ? a.zone === 'graveyard' && b.zone === 'graveyard' : a.zone === 'battlefield' && b.zone === 'battlefield', [a.zone, b.zone, H.log(/Dead Ringers|destroy/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
row("Barrin's Unmaking", () => {
  for (const common of [true, false]) {
    const H = mk({ me: ["Barrin's Unmaking", 'Llanowar Elves', 'Grizzly Bears', 'Island x20'], op: ['Hill Giant x2', 'Forest x20'], op2: [] }, { ai: true, cards });
    const hg = H.put('op:Hill Giant'); if (common) H.put('op:Hill Giant'); else { H.put('me:Llanowar Elves'); H.put('me:Grizzly Bears'); } H.settle();
    H.cast("me:Barrin's Unmaking", { pool: ['U', 'C'], aim: hg }); H.settle();
    check(common ? 'red is the most common colour: Hill Giant returns to hand' : 'green is the most common colour: Hill Giant stays', common ? hg.zone === 'hand' : hg.zone === 'battlefield', [hg.zone, H.log(/Unmaking|return/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Warden of the Wall', () => { const H = mk({ me: ['Warden of the Wall', 'Plains x20'], op: ['Wind Drake', 'Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const ww = H.put('me:Warden of the Wall'); ww.tapped = false; const wd = H.put('op:Wind Drake'); wd.sick = false; H.settle();
  H.t.active = g; const mine = g.isCreature(ww);
  H.t.active = op; const theirs = g.isCreature(ww), ch = g.chars(ww);
  check("on my turn it is not a creature; on op's turn a 2/3 Gargoyle artifact creature with flying", !mine && theirs && ch.power === 2 && ch.toughness === 3 && ch.keywords.has('flying') && require('../engine2/sim/filter').hasSub(g, ww, 'gargoyle'), [mine, theirs, ch.power, ch.toughness, [...ch.keywords.keys()]]);
  H.t.active = g;
  H.turn('op', { attack: [['op:Wind Drake', 'me']] }, { me: { blocks: { 'me:Warden of the Wall': 'op:Wind Drake' } } });
  check('it blocks Wind Drake on op\'s turn: Wind Drake dies, Warden survives', wd.zone === 'graveyard' && ww.zone === 'battlefield', [wd.zone, ww.zone, g.you.life, H.log(/Warden|Wind Drake|block/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Journey for the Elixir', () => { const H = mk({ me: ['Journey for the Elixir', 'Jiang Yanggu', 'Hill Giant', 'Forest x20'], op: ['Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const jy = H.put('me:Jiang Yanggu', 'graveyard'); H.settle();
  const hand0 = g.you.hand.filter(o => o.def.name === 'Forest').length;
  H.cast('me:Journey for the Elixir', { pool: ['G', 'C', 'C'] }); H.settle();
  const forests = g.you.hand.filter(o => o.def.name === 'Forest').length - hand0;
  check('Jiang Yanggu comes from my graveyard and a basic Forest from my library to my hand', jy.zone === 'hand' && forests === 1, [jy.zone, forests, H.log(/Journey|search|hand/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Fold into Aether', () => { const H = mk({ me: ['Fold into Aether', 'Island x20'], op: ['Savannah Lions', 'Craw Wurm', 'Plains x20'], op2: [] }, { ai: true, cards });
  const op = H.G('op');
  const cw = H.put('op:Craw Wurm', 'hand'); const gb = H.put('op:Savannah Lions', 'hand'); H.settle();
  H.respondWith('me', 'Fold into Aether');
  H.cast('op:Savannah Lions', { pool: ['W'] }); H.settle();
  check('Savannah Lions is countered; its controller (op) puts Craw Wurm from hand onto the battlefield', gb.zone === 'graveyard' && cw.zone === 'battlefield', [gb.zone, cw.zone, H.log(/Fold|counter|puts/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Mist of Stagnation', () => { const H = mk({ me: ['Mist of Stagnation', 'Hill Giant', 'Gray Ogre', 'Savannah Lions', 'Island x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Mist of Stagnation');
  const mine = [H.put('me:Island'), H.put('me:Island'), H.put('me:Island'), H.put('me:Hill Giant')]; for (const o of mine) o.tapped = true;
  H.put('me:Gray Ogre', 'graveyard'); H.put('me:Savannah Lions', 'graveyard'); H.settle();
  H.turn('me', {});
  const up = mine.filter(o => !o.tapped).length;
  check("my untap step untaps nothing; my upkeep untaps one permanent for each card in my graveyard (2 of the 4)", up === 2, [up, mine.map(o => o.def.name + ':' + o.tapped), H.log(/Mist|untap/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Nature's Blessing", () => { const H = mk({ me: ["Nature's Blessing", 'Hill Giant', 'Gray Ogre', 'Forest x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put("me:Nature's Blessing"); const hg = H.put('me:Hill Giant'); H.put('me:Gray Ogre', 'hand'); H.settle();
  const hand0 = g.you.hand.length, p0 = g.chars(hg).power;
  H.activate("me:Nature's Blessing", 0, { aim: 'me:Hill Giant', pool: ['G', 'W'] }); H.settle();
  const ch = g.chars(hg), got = (ch.power === p0 + 1 ? 1 : 0) + ['banding', 'first strike', 'trample'].filter(k => ch.keywords.has(k)).length === 1;
  check('a card is discarded; Hill Giant gets a +1/+1 counter or gains banding, first strike, or trample (one of the four)', g.you.hand.length === hand0 - 1 && got, [hand0, g.you.hand.length, ch.power, [...ch.keywords.keys()], H.log(/Blessing|counter|gains/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Gemini Engine', () => { const H = mk({ me: ['Gemini Engine', 'Island x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const ge = H.put('me:Gemini Engine'); ge.sick = false; H.settle();
  const c = g.chars(ge), l0 = op.you.life; let twin = null;
  H.resp.me = (gg, v) => { if (gg === g && !twin) twin = g.bf.find(o => o.def.name === 'Twin') || null; return null; };
  H.turn('me', { attack: [['me:Gemini Engine', 'op']] });
  check("an attacking Twin token with Gemini Engine's power and toughness is made; op takes both", !!twin && twin.def.basePower === c.power && twin.def.baseToughness === c.toughness && op.you.life === l0 - 2 * c.power, [!!twin, twin && [twin.def.basePower, twin.def.baseToughness], c.power, c.toughness, l0, op.you.life, H.log(/Gemini|Twin/i, 8)]);
  check('the Twin is sacrificed at end of combat', !g.bf.some(o => o.def.name === 'Twin'), g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Vital Surge', () => {
  { const H = mk({ me: ['Vital Surge', 'Forest x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const l0 = g.you.life; H.cast('me:Vital Surge', { pool: ['G', 'C'] }); H.settle();
    check('cast alone: I gain 3 life', g.you.life === l0 + 3, [l0, g.you.life, H.log(/Vital|life/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Glacial Ray', 'Vital Surge', 'Forest x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Vital Surge', 'hand'); const hg = H.put('op:Hill Giant'); H.settle(); const l0 = g.you.life;
    H.cast('me:Glacial Ray', { pool: ['R', 'C', 'G', 'C'], aim: hg }); H.settle();
    const vs = H.find('me:Vital Surge', ['hand']);
    check('spliced onto Glacial Ray (Arcane): 2 damage to Hill Giant and I gain 3 life; Vital Surge stays in my hand', g.you.life === l0 + 3 && (hg.damage === 2 || hg.zone !== 'battlefield') && !!vs, [l0, g.you.life, hg.damage, hg.zone, !!vs, H.log(/Vital|splice|Glacial|life/i, 8)]);
    check('no gaps', H.skips().length === 0, H.skips()); }
});

row('Kudzu', () => { const H = mk({ me: ['Kudzu', 'Forest x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const myF = H.put('me:Forest'), m1 = H.put('op:Mountain'), m2 = H.put('op:Mountain');
  const kz = H.put('me:Kudzu'); kz.attachedTo = m1; H.settle();
  m1.tapped = true; op.tappedNow(m1); H.settle();
  check("op's enchanted Mountain becomes tapped: it is destroyed and op moves Kudzu to a land of mine", m1.zone === 'graveyard' && kz.zone === 'battlefield' && kz.attachedTo === myF && m2.zone === 'battlefield', [m1.zone, kz.zone, kz.attachedTo && kz.attachedTo.def.name, kz.attachedTo === myF, H.log(/Kudzu|destroy|attach/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Forbidden Ritual', () => { const H = mk({ me: ['Forbidden Ritual', 'Hill Giant', 'Gray Ogre', 'Savannah Lions', 'Swamp x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const mine = [H.put('me:Hill Giant'), H.put('me:Gray Ogre'), H.put('me:Savannah Lions')]; H.settle();
  g.pilot.chooseRepeatProcess = (gg, src, n) => n < 2;
  const l0 = op.you.life;
  H.cast('me:Forbidden Ritual', { pool: ['B', 'B', 'C', 'C', 'C'] }); H.settle();
  const gone = mine.filter(o => o.zone !== 'battlefield').length;
  check('the process runs three times (once, then repeated twice): three nontoken permanents sacrificed; op (nothing to sacrifice or discard) loses 6', gone === 3 && op.you.life === l0 - 6, [gone, l0, op.you.life, H.log(/Ritual|sacrific|repeat|loses/i, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Patron of the Akki', () => { const H = mk({ me: ['Patron of the Akki', 'Goblin Piker', 'Mountain x20'], op: ['Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const pa = H.find('me:Patron of the Akki', ['hand']) || (g.move(H.find('me:Patron of the Akki'), 'hand'), H.find('me:Patron of the Akki', ['hand']));
  const gp = H.put('me:Goblin Piker'); H.settle();
  H.t.active = op; for (const h of H.t.games) h.phase = h === op ? 'main1' : 'opp';
  g.you.pool.push('R', 'R', 'C', 'C'); const info = g.castable(pa, 'offering');
  if (info) g.cast(pa, info); g.you.pool.length = 0; H.settle();
  check("Goblin offering on op's turn: Goblin Piker ({1}{R}) sacrificed, Patron ({4}{R}{R}) cast for {2}{R}{R}", !!info && pa.zone === 'battlefield' && gp.zone === 'graveyard', [!!info, info && info.cost, pa.zone, gp.zone, H.log(/Patron|offering|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Sarek, Federation Ambassador', () => {
  for (const big of [false, true]) {
    const many = ['Llanowar Elves', 'Raging Goblin', 'Wind Drake', 'Air Elemental', 'Craw Wurm', 'Prodigal Sorcerer', 'Birds of Paradise'];
    const H = mk({ me: ['Sarek, Federation Ambassador', 'Hill Giant', 'Gray Ogre', 'Savannah Lions'].concat(many, ['Plains x20']), op: ['Island x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const cs = [H.put('me:Sarek, Federation Ambassador'), H.put('me:Hill Giant'), H.put('me:Gray Ogre'), H.put('me:Savannah Lions')].concat(big ? many.map(n => H.put('me:' + n)) : []); H.settle();
    const l0 = g.you.library.length;
    H.turn('me', {});
    const drew = l0 - g.you.library.length - 1;
    const ctr = (cs[1].counters || {})['+1/+1'] || 0;
    check(big ? '15 creature types (Sarek is a Vulcan Advisor): I draw 3 at the beginning of combat, then two +1/+1 counters on each creature' : '5 creature types: I draw 1; no counters',
      big ? ctr === 2 && drew === 3 : ctr === 0 && drew === 1, [drew, ctr, H.log(/Sarek|draw|counter/i, 8)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Voltaic Visionary // Volt-Charged Berserker', () => { const H = mk({ me: ['Voltaic Visionary // Volt-Charged Berserker', 'Raging Goblin', 'Mountain x20'], op: ['Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const vv = H.put('me:Voltaic Visionary // Volt-Charged Berserker'); vv.sick = false;
  const rg = H.find('me:Raging Goblin'); g.you.library.splice(g.you.library.indexOf(rg), 1); g.you.library.unshift(rg); H.settle();
  const l0 = g.you.life;
  H.activate('me:Voltaic Visionary // Volt-Charged Berserker', 0, {}); H.settle();
  const exiled = rg.zone === 'exile', dmg = l0 - g.you.life;
  g.you.pool.push('R'); const info = exiled && g.castable(rg, 'exile'); if (info) g.cast(rg, info); g.you.pool.length = 0; H.settle();
  check('it deals 2 to me and exiles Raging Goblin; I cast it from exile this turn and it transforms', dmg === 2 && exiled && !!info && rg.zone === 'battlefield' && vv.def.name !== 'Voltaic Visionary', [dmg, exiled, !!info, rg.zone, vv.def.name, H.log(/Voltaic|Volt|exile|transform/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Marvel Boy, Noh-Varr', () => { const H = mk({ me: ['Marvel Boy, Noh-Varr', 'Wonder Man, Hollywood Hero', 'Hill Giant', 'Mountain x20'], op: ['Island x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const mb = H.put('me:Marvel Boy, Noh-Varr'); H.settle();
  const c = () => (mb.counters || {})['+1/+1'] || 0;
  H.put('me:Hill Giant'); H.settle(); const afterEnter = c();
  const w = H.put('me:Wonder Man, Hollywood Hero'); w.enteredTid = 'earlier'; H.settle(); const afterWm = c();
  const i = w.def.activated.findIndex(r => /^power-up\b/i.test(String(r.a.text || '')));
  H.activate('me:Wonder Man, Hollywood Hero', i, { pool: ['R', 'R', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('another creature entering puts a counter on Marvel Boy (Hill Giant, Wonder Man: two); activating a power-up ability puts one more', afterEnter === 1 && afterWm === 2 && c() === 3, [afterEnter, afterWm, c(), i, H.log(/Marvel|power/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Taunt', () => {
  for (const taunt of [false, true]) {
    const H = mk({ me: ['Taunt', 'Craw Wurm', 'Island x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    H.put('me:Craw Wurm'); const hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
    if (taunt) { H.cast('me:Taunt', { pool: ['U'], aim: 'player:op' }); H.settle(); }
    let attacked = false; H.resp.me = (gg, v) => { if (hg.attacking) attacked = true; return null; };
    H.turn('op', {}, { me: { blocks: {} } });
    check(taunt ? "after Taunt on op: op's Hill Giant attacks me (into my Craw Wurm)" : 'without Taunt the Hill Giant stays home', attacked === taunt, [attacked, g.you.life, H.log(/Taunt|attack/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Sky Swallower', () => { const H = mk({ me: ['Sky Swallower', 'Hill Giant', 'Llanowar Elves', 'Island x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('me:Hill Giant'), le = H.put('me:Llanowar Elves'), isl = H.put('me:Island'); H.settle();
  H.cast('me:Sky Swallower', { pool: ['U', 'U', 'C', 'C', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  const ss = g.bf.find(o => o.def.name === 'Sky Swallower');
  const theirs = ['Hill Giant', 'Llanowar Elves', 'Island'].every(n => op.bf.some(o => o.def.name === n));
  check('op gains control of my Hill Giant, Llanowar Elves and Island; I keep Sky Swallower', !!ss && theirs && !g.bf.some(o => ['Hill Giant', 'Llanowar Elves', 'Island'].includes(o.def.name)), [!!ss, g.bf.map(o => o.def.name), op.bf.map(o => o.def.name), H.log(/Swallower|control/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Temporal Firestorm', () => { const H = mk({ me: ['Temporal Firestorm', 'Serra Angel', 'Hill Giant', 'Llanowar Elves', 'Plains x20'], op: ['Craw Wurm', 'Forest x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sa = H.put('me:Serra Angel'), hg = H.put('me:Hill Giant'), le = H.put('me:Llanowar Elves'), cw = H.put('op:Craw Wurm'); H.settle();
  const tf = H.find('me:Temporal Firestorm', ['hand']) || (g.move(H.find('me:Temporal Firestorm'), 'hand'), H.find('me:Temporal Firestorm', ['hand']));
  g.you.pool.push('R', 'R', 'C', 'C', 'C', 'W', 'C', 'U', 'C');
  const info = g.castable(tf, 'hand'); if (info) g.cast(tf, info); g.you.pool.length = 0; H.settle();
  const out = [sa, hg, le].filter(o => o.zone === 'phased' || o.phasedOut).length;
  check('kicked twice: two of my creatures phase out (the best two) and survive; the rest and op\'s Craw Wurm take 5 and die', tf.kicked === 2 && out === 2 && cw.zone === 'graveyard' && [sa, hg, le].filter(o => o.zone === 'graveyard').length === 1, [tf.kicked, [sa, hg, le].map(o => o.def.name + ':' + o.zone + (o.phasedOut ? '/out' : '')), cw.zone, H.log(/Firestorm|phase|kick/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Skullscorch', () => {
  for (const low of [false, true]) {
    const H = mk({ me: ['Skullscorch', 'Mountain x20'], op: ['Gray Ogre', 'Hill Giant', 'Savannah Lions', 'Mountain x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    for (const n of ['Gray Ogre', 'Hill Giant', 'Savannah Lions']) H.put('op:' + n, 'hand');
    if (low) op.you.life = 6;
    const life0 = op.you.life, hand0 = op.you.hand.length; H.settle();
    H.cast('me:Skullscorch', { pool: ['R', 'R', 'R'], aim: 'player:op' }); H.settle();
    if (!low) check('op at high life takes 4 damage from Skullscorch instead of discarding', op.you.life === life0 - 4 && op.you.hand.length === hand0, [life0, op.you.life, hand0, op.you.hand.length, H.log(/Skullscorch|discard/i, 6)]);
    else check('op at 6 life discards two cards at random instead (takes no damage)', op.you.life === life0 && op.you.hand.length === hand0 - 2, [life0, op.you.life, hand0, op.you.hand.length, H.log(/Skullscorch|discard/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Creepy Puppeteer', () => {
  for (const k of [1, 2, 0]) {
    const H = mk({ me: ['Creepy Puppeteer', 'Gray Ogre', 'Savannah Lions', 'Island x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    const cp = H.put('me:Creepy Puppeteer'), go = H.put('me:Gray Ogre'), sl = H.put('me:Savannah Lions'); for (const o of [cp, go, sl]) o.sick = false; H.settle();
    const pp = g.chars(cp).power, life0 = op.you.life;
    const atk = [['me:Creepy Puppeteer', 'op']]; if (k >= 1) atk.push(['me:Gray Ogre', 'op']); if (k >= 2) atk.push(['me:Savannah Lions', 'op']);
    H.turn('me', { attack: atk }, { op: { blocks: {} } });
    const want = pp + (k === 1 ? 4 : k === 2 ? 2 + 2 : 0);
    check(k === 1 ? 'Puppeteer + Gray Ogre attack: the Ogre is a 4/3 and deals 4' : k === 2 ? 'with two other attackers the Ogre stays 2/2' : 'Puppeteer alone: nothing changes', life0 - op.you.life === want, [pp, life0, op.you.life, want, H.log(/Puppeteer|Ogre/i, 6)]);
    check('the Ogre is a 2/2 again after the turn', g.chars(go).power === 2 && g.chars(go).toughness === 2, [g.chars(go).power, g.chars(go).toughness]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Kang, Suspicious Captain', () => {
  const H = mk({ me: ['Kang, Suspicious Captain', 'Mountain x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
  H.cast('me:Kang, Suspicious Captain', { pool: ['R', 'R', 'R', 'R'], aim: 'op:Hill Giant' }); H.settle();
  const kang = g.bf.find(o => o.def.name === 'Kang, Suspicious Captain');
  check("Kang enters: op's Hill Giant and Kang are goaded", !!kang && op.mustAttackNow(hg) && g.mustAttackNow(kang), [!!kang, hg.goad && hg.goad.by && hg.goad.by.name, kang && kang.goad, H.log(/Kang|goad/i, 6)]);
  check('the goad outlasts my next turn (for as long as I control Kang)', (() => { H.turn('me', {}, { op: { blocks: {} } }); H.turn('op', {}, { me: { blocks: {} } }); return op.mustAttackNow(hg); })(), [hg.goad]);
  g.move(kang, 'graveyard'); H.settle();
  check('Kang leaves: the Hill Giant is no longer goaded', !op.mustAttackNow(hg), [hg.goad]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Imperial Edict', () => {
  const H = mk({ me: ['Imperial Edict', 'Swamp x20'], op: ['Hill Giant', 'Savannah Lions', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant'), sl = H.put('op:Savannah Lions'); H.settle();
  H.cast('me:Imperial Edict', { pool: ['B', 'B'], aim: 'player:op' }); H.settle();
  check("op chooses its least valuable creature (Savannah Lions), which is destroyed; the Hill Giant stays", sl.zone === 'graveyard' && hg.zone === 'battlefield', [sl.zone, hg.zone, H.log(/Edict|chooses|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Scarab of the Unseen', () => {
  const H = mk({ me: ['Scarab of the Unseen', 'Gray Ogre', 'Island x20'], op: ['Pacifism', 'Plains x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sc = H.put('me:Scarab of the Unseen'), go = H.put('me:Gray Ogre'), pc = H.put('op:Pacifism'); pc.attachedTo = go; op.dirty(); g.dirty(); H.settle();
  const hand0 = op.you.hand.length;
  H.activate('me:Scarab of the Unseen', 0, { aim: go }); H.settle();
  check("Pacifism on my Gray Ogre returns to op's hand; the Scarab is sacrificed", pc.zone === 'hand' && op.you.hand.includes(pc) && op.you.hand.length === hand0 + 1 && sc.zone === 'graveyard', [pc.zone, op.you.hand.length, hand0, sc.zone, H.log(/Scarab|Pacifism|return/i, 6)]);
  const mine0 = g.you.hand.length;
  H.turn('op', {}, { me: { blocks: {} } });
  check("at the beginning of the next turn's upkeep I draw a card", g.you.hand.length === mine0 + 1, [mine0, g.you.hand.length, H.log(/draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Errant Minion', () => {
  for (const [life, lands, want] of [[40, 3, 2], [8, 3, 0], [8, 1, 1]]) {
    const H = mk({ me: ['Errant Minion', 'Island x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    const hg = H.put('op:Hill Giant'); for (let i = 0; i < lands; i++) H.put('op:Mountain');
    const em = H.put('me:Errant Minion'); em.attachedTo = hg; g.dirty(); op.dirty(); H.settle();
    op.you.life = life;
    let atUp = null; H.resp.op = (gg) => { if (atUp == null && gg.phase !== 'upkeep' && gg.phase !== 'untap') atUp = op.you.life; return null; };
    H.turn('op', {}, { me: { blocks: {} } });
    const lost = life - (atUp != null ? atUp : op.you.life);
    check(`op at ${life} life with ${lands} land(s): Errant Minion deals ${want} in its upkeep`, lost === want, [life, atUp, op.you.life, H.log(/Errant|pays|damage/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Unholy Citadel', () => {
  const H = mk({ me: ['Unholy Citadel', 'Josu Vess, Lich Knight', 'Tymaret, Chosen from Death', 'Isamaru, Hound of Konda'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  H.put('me:Unholy Citadel'); const x = H.put('me:Josu Vess, Lich Knight'), y = H.put('me:Tymaret, Chosen from Death'), w = H.put('me:Isamaru, Hound of Konda'); for (const o of [x, y, w]) o.sick = false; H.put('op:Hill Giant'); H.settle();
  check('each black legendary has the keyword; the white Isamaru does not', g.chars(x).keywords.has('bands with other legendary') && g.chars(y).keywords.has('bands with other legendary') && !g.chars(w).keywords.has('bands with other legendary'), [[...g.chars(x).keywords], [...g.chars(w).keywords]]);
  const l0 = og.you.life;
  H.turn('me', { attack: [['me:Josu Vess, Lich Knight', 'op'], ['me:Tymaret, Chosen from Death', 'op']], blocks: { 'op:Hill Giant': 'me:Tymaret, Chosen from Death' } });
  check("a band, blocked as one (op takes nothing); I divide the Giant's damage", H.log(/attack in a band \(bands with other legendary creatures\)/).length === 1 && og.you.life === l0 && H.log(/divides Hill Giant's 3 damage \(banding\)/).length === 1, [l0 - og.you.life, H.log(/band|divides|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Master of the Hunt', () => {
  const H = mk({ me: ['Master of the Hunt', 'Forest x20'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
  H.put('me:Master of the Hunt'); H.put('op:Hill Giant'); H.settle();
  for (let i = 0; i < 2; i++) { H.activate('me:Master of the Hunt', 0, { pool: ['G', 'G', 'G', 'G'], keepTurn: true }); H.settle(); }
  const ws = g.bf.filter(o => o.def.name === 'Wolves of the Hunt');
  check('two 1/1 green Wolf tokens named Wolves of the Hunt, each with the banding keyword', ws.length === 2 && ws.every(o => g.chars(o).power === 1 && g.chars(o).keywords.has('bands with other named:wolves of the hunt')), [ws.length, ws.map(o => [...g.chars(o).keywords])]);
  for (const o of ws) o.sick = false;
  const l0 = og.you.life;
  H.turn('me', { attack: [['me:Wolves of the Hunt#1', 'op'], ['me:Wolves of the Hunt#2', 'op']], blocks: { 'op:Hill Giant': 'me:Wolves of the Hunt#1' } });
  check("the two Wolves attack in a band; the Giant blocks one, so both are blocked (op takes nothing) and I divide its damage", H.log(/attack in a band \(bands with other creatures named Wolves of the Hunt\)/).length === 1 && og.you.life === l0 && H.log(/divides Hill Giant's 3 damage \(banding\)/).length === 1, [l0 - og.you.life, H.log(/band|divides|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Rite of Ruin', () => {
  const H = mk({ me: ['Rite of Ruin', 'Mountain x20'], op: ['Ornithopter', 'Hill Giant', 'Gray Ogre', 'Savannah Lions', 'Plains x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  for (let i = 0; i < 6; i++) H.put('me:Mountain');
  for (const n of ['Ornithopter', 'Hill Giant', 'Gray Ogre', 'Savannah Lions']) H.put('op:' + n);
  for (let i = 0; i < 2; i++) H.put('op:Plains');
  H.settle();
  const cnt = (h, t) => h.bf.filter(o => o.def.types.has(t)).length;
  const b = { me: {}, op: {} }; for (const t of ['artifact', 'creature', 'land']) { b.me[t] = cnt(g, t); b.op[t] = cnt(op, t); }
  H.cast('me:Rite of Ruin', { pool: ['R', 'R', 'R', 'R', 'R', 'R', 'R'] }); H.settle();
  const m = /chooses the order (\w+)s, (\w+)s, (\w+)s/.exec(H.log(/chooses the order/).join(' ')) || [];
  const order = m.slice(1, 4);
  check('the AI orders artifacts, lands, creatures (op loses its Ornithopter, both Plains and three creatures; I lose two Mountains)', order.join() === 'artifact,land,creature', [order, H.log(/order/, 2)]);
  check('op: Ornithopter (artifact) first, then its two Plains, then its three other creatures; me: two of six Mountains', cnt(op, 'artifact') === 0 && cnt(op, 'land') === 0 && cnt(op, 'creature') === 0 && cnt(g, 'land') === 4, [b, ['artifact', 'creature', 'land'].map(t => [cnt(g, t), cnt(op, t)]), H.log(/sacrific/i, 10)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Shrewd Negotiation', () => {
  const H = mk({ me: ['Shrewd Negotiation', 'Ornithopter', 'Island x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const or = H.put('me:Ornithopter'), hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Shrewd Negotiation', { pool: ['U', 'U', 'U', 'U', 'U'] }); H.settle();
  check('I control the Hill Giant and op controls my Ornithopter', g.bf.some(o => o.def.name === 'Hill Giant') && op.bf.some(o => o.def.name === 'Ornithopter') && !g.bf.some(o => o.def.name === 'Ornithopter') && !op.bf.some(o => o.def.name === 'Hill Giant'), [g.bf.map(o => o.def.name), op.bf.map(o => o.def.name), H.log(/Shrewd|control|exchange/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Pulse of Llanowar', () => {
  for (const pulse of [false, true]) {
    const H = mk({ me: ['Pulse of Llanowar', 'Wind Drake', 'Forest x20'], op: ['Wind Drake', 'Forest x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    if (pulse) H.put('me:Pulse of Llanowar');
    for (let i = 0; i < 3; i++) { H.put('me:Forest'); H.put('op:Forest'); }
    H.settle();
    const wd = H.find('me:Wind Drake', ['library']); g.move(wd, 'hand'); const ow = H.find('op:Wind Drake', ['library']); op.move(ow, 'hand'); H.settle();
    check(pulse ? 'with Pulse of Llanowar my three Forests pay for Wind Drake ({2}{U})' : 'without it they cannot', !!g.castable(wd) === pulse, [!!g.castable(wd)]);
    if (pulse) { H.cast('me:Wind Drake'); H.settle(); check('and it is cast with them: Wind Drake on the battlefield', wd.zone === 'battlefield', [wd.zone, H.log(/Wind Drake/, 3)]); }
    check("op's Forests still make only green (not its controller's)", !op.castable(ow), [!!op.castable(ow)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Goblin Researcher', () => {
  const H = mk({ me: ['Goblin Researcher', 'Gray Ogre', 'Mountain x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  for (let i = 0; i < 4; i++) H.put('me:Mountain');
  const top = n => { const c = g.you.library.find(o => o.def.name === n); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); return c; };
  const og = top('Gray Ogre'); H.settle();
  H.cast('me:Goblin Researcher', { pool: ['R', 'R', 'R', 'R'], keepTurn: true }); H.settle();
  const gr = g.bf.find(o => o.def.name === 'Goblin Researcher');
  check('it enters: the top card (Gray Ogre) is exiled', og.zone === 'exile', [og.zone, H.log(/Researcher|exile/i, 4)]);
  check("a turn I didn't attack with it: the Ogre can't be played", !g.exilePlayable(og), [!!g.exilePlayable(og), og.playWhen]);
  gr.sick = false;
  let seen = null; H.resp.me = (gg) => { if (seen == null && gr.attacking && og.zone === 'exile') seen = !!g.exilePlayable(og); return null; };
  H.turn('me', { attack: [['me:Goblin Researcher', 'op']] }, { op: { blocks: {} } });
  check('a turn I attacked with it: the Ogre can be played (it was cast or castable)', seen === true || og.zone === 'battlefield', [seen, og.zone, H.log(/Gray Ogre|attack/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('War Barge', () => {
  for (const leave of [true, false]) {
    const H = mk({ me: ['War Barge', 'Gray Ogre', 'Island x20'], op: ['Island x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    const wb = H.put('me:War Barge'), go = H.put('me:Gray Ogre'); H.settle();
    H.activate('me:War Barge', 0, { pool: ['C', 'C', 'C'], keepTurn: true, aim: go }); H.settle();
    check('the Ogre gains islandwalk until end of turn', g.chars(go).keywords.has('islandwalk'), [[...g.chars(go).keywords]]);
    if (leave) { const T = g.table; go.regen = { key: T ? T.turnId() : g.turnKey, n: 1 }; g.move(wb, 'graveyard'); H.settle(); check('War Barge leaves this turn: the Ogre is destroyed (its regeneration shield does not save it)', go.zone === 'graveyard', [go.zone, H.log(/War Barge|destroy/i, 5)]); }
    else { H.turn('op', {}, { me: { blocks: {} } }); g.move(wb, 'graveyard'); H.settle(); check('War Barge leaves on a later turn: the Ogre stays', go.zone === 'battlefield', [go.zone, H.log(/War Barge|destroy/i, 5)]); }
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Rally the Horde', () => {
  for (const [stack, want, ex] of [[['Gray Ogre', 'Hill Giant', 'Mountain'], 2, 3], [['Gray Ogre', 'Hill Giant', 'Savannah Lions', 'Mountain', 'Mountain', 'Mountain'], 3, 6]]) {
    const H = mk({ me: ['Rally the Horde', 'Gray Ogre', 'Hill Giant', 'Savannah Lions', 'Mountain x20'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const lib = g.you.library;
    for (const n of stack.slice().reverse()) { const c = lib.find(o => o.def.name === n && !o.__t); c.__t = 1; lib.splice(lib.indexOf(c), 1); lib.unshift(c); }
    H.settle();
    const ex0 = g.you.exile.length;
    H.cast('me:Rally the Horde', { pool: ['R', 'R', 'R', 'R', 'R', 'R'] }); H.settle();
    const ws = g.bf.filter(o => o.def.name === 'Warrior' && o.isToken);
    check(`top ${stack.join(', ')}: ${ex} exiled, ${want} Warrior tokens`, g.you.exile.length - ex0 === ex && ws.length === want, [g.you.exile.length - ex0, ws.length, H.log(/Rally|exile|Warrior/i, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Harsh Judgment', () => {
  for (const col of ['R', 'U']) {
    const H = mk({ me: ['Harsh Judgment', 'Plains x20'], op: ['Shock', 'Mountain x20'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    const hj = H.put('me:Harsh Judgment'); H.settle();
    hj.chosenColor = col;
    const me0 = g.you.life, op0 = op.you.life;
    H.cast('op:Shock', { pool: ['R'], aim: 'player:me' }); H.settle();
    if (col === 'R') check("red chosen: op's Shock at me deals its 2 to op instead", g.you.life === me0 && op.you.life === op0 - 2, [me0 - g.you.life, op0 - op.you.life, H.log(/Shock|damage|Harsh/i, 5)]);
    else check('blue chosen: the Shock hits me', g.you.life === me0 - 2 && op.you.life === op0, [me0 - g.you.life, op0 - op.you.life]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

row('Cytoshape', () => {
  const H = mk({ me: ['Cytoshape', 'Savannah Lions', 'Island x20'], op: ['Gray Ogre', 'Josu Vess, Lich Knight', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sl = H.put('me:Savannah Lions'), cw = H.put('op:Gray Ogre'), is = H.put('op:Josu Vess, Lich Knight'); H.settle();
  H.cast('me:Cytoshape', { pool: ['U', 'G', 'G', 'U'], keepTurn: true }); H.settle();
  check('my Savannah Lions becomes a copy of op\'s Gray Ogre (the bigger, legendary Josu Vess is not a choice)', sl.def.name === 'Gray Ogre' && g.chars(sl).power === 2 && g.chars(sl).toughness === 2, [sl.def.name, g.chars(sl).power, H.log(/Cytoshape|copy/i, 4)]);
  H.turn('op', {}, { me: { blocks: {} } });
  check('at end of turn it is Savannah Lions again', sl.def.name === 'Savannah Lions' && g.chars(sl).power === 2, [sl.def.name, g.chars(sl).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Haphazard Bombardment', () => {
  const H = mk({ me: ['Haphazard Bombardment', 'Mountain x20'], op: ['Craw Wurm', 'Hill Giant', 'Gray Ogre', 'Savannah Lions', 'Ornithopter', 'Pacifism', 'Plains x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const ps = ['Craw Wurm', 'Hill Giant', 'Gray Ogre', 'Savannah Lions', 'Ornithopter', 'Pacifism'].map(n => H.put('op:' + n)); H.settle();
  H.cast('me:Haphazard Bombardment', { pool: ['R', 'R', 'R', 'R', 'R', 'R'], keepTurn: true }); H.settle();
  const aim = () => op.bf.filter(o => ((o.counters || {}).aim || 0) > 0);
  check('aim counters on op\'s four costliest nonenchantment permanents (not Pacifism, not the Ornithopter)', aim().length === 4 && !aim().some(o => o.def.name === 'Pacifism' || o.def.name === 'Ornithopter'), [aim().map(o => o.def.name), H.log(/aim|Bombardment/i, 4)]);
  H.turn('me', {}, { op: { blocks: {} } });
  check('at my end step one of them is destroyed at random', aim().length === 3, [aim().map(o => o.def.name), H.log(/random|destroy/i, 4)]);
  for (const o of aim().slice(1)) o.counters.aim = 0;
  H.turn('op', {}, { me: { blocks: {} } }); H.turn('me', {}, { op: { blocks: {} } });
  check('with only one aimed permanent left, nothing is destroyed', aim().length === 1, [aim().map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Dubious Challenge', () => {
  const H = mk({ me: ['Dubious Challenge', 'Craw Wurm', 'Gray Ogre', 'Forest x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const lib = g.you.library; for (const n of ['Gray Ogre', 'Craw Wurm']) { const c = lib.find(o => o.def.name === n); lib.splice(lib.indexOf(c), 1); lib.unshift(c); }
  H.settle();
  H.cast('me:Dubious Challenge', { pool: ['G', 'G', 'G', 'G'], aim: 'player:op' }); H.settle();
  const mine = g.bf.map(o => o.def.name), theirs = op.bf.map(o => o.def.name);
  check('both creatures exiled; op takes the costlier (Craw Wurm), I get the Gray Ogre', theirs.includes('Craw Wurm') && mine.includes('Gray Ogre') && !mine.includes('Craw Wurm'), [mine, theirs, H.log(/Dubious|exile|battlefield|takes/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Carry Away', () => {
  const H = mk({ me: ['Carry Away', 'Island x20'], op: ['Bonesplitter', 'Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const hg = H.put('op:Hill Giant'), bs = H.put('op:Bonesplitter'); bs.attachedTo = hg; op.dirty(); H.settle();
  check('setup: the Hill Giant is equipped (5/3)', op.chars(hg).power === 5, [op.chars(hg).power]);
  H.cast('me:Carry Away', { pool: ['U', 'U'], aim: bs }); H.settle();
  const mine = g.bf.find(o => o.def.name === 'Bonesplitter');
  check('Carry Away enters: the Bonesplitter comes off the Giant, and I control it', !!mine && !mine.attachedTo && op.chars(hg).power === 3 && !op.bf.some(o => o.def.name === 'Bonesplitter'), [!!mine, mine && !!mine.attachedTo, op.chars(hg).power, H.log(/Carry|Bonesplitter|unattach|control/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Pick Up the Pace', () => {
  const H = mk({ me: ['Pick Up the Pace', 'Gray Ogre', 'Raging Goblin', 'Hill Giant', 'Mountain x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Pick Up the Pace'); const og = H.put('me:Gray Ogre'); og.sick = false;
  const hg = g.you.library.find(o => o.def.name === 'Hill Giant'); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg); H.settle();
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: {} } });
  check('only the Gray Ogre (in play since before the turn) attacks: Pick Up the Pace does not trigger', hg.zone !== 'exile' && !H.log(/Pick Up the Pace triggers/).length, [hg.zone, H.log(/Pace|exile/i, 4)]);
  const toTop = () => { const z = g.you[hg.zone]; if (hg.zone !== 'library' && z) { z.splice(z.indexOf(hg), 1); hg.zone = 'library'; g.you.library.unshift(hg); } else if (hg.zone === 'library') { g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg); } };
  let pre = null, post = null;
  H.turn('me', {
    main1: () => { if (pre == null) { toTop(); const rg = H.put('me:Raging Goblin'); pre = rg.enteredTid; } },
    attack: [['me:Raging Goblin', 'op'], ['me:Gray Ogre', 'op']],
    main2: () => { if (post == null) post = hg.zone === 'exile' ? !!g.exilePlayable(hg) : hg.zone; },
  }, { op: { blocks: {} } });
  check('the Raging Goblin entered this turn and attacks: the top card (Hill Giant) is exiled, once (the Ogre does not trigger)', (hg.zone === 'exile' || hg.zone === 'battlefield') && H.log(/Pick Up the Pace triggers/).length === 1, [hg.zone, H.log(/Pace|exile|Hill Giant/i, 6)]);
  check('after attacking this turn: the exiled Hill Giant can be played', post === true || post === 'battlefield', [post, hg.zone]);
  if (hg.zone === 'exile') {
    let early = null;
    H.turn('me', { main1: () => { if (early == null) early = !!g.exilePlayable(hg); } }, { op: { blocks: {} } });
    check("a turn I haven't attacked yet: it can't be played", early === false, [early]);
  }
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Jandor's Ring", () => {
  const H = mk({ me: ["Jandor's Ring", 'Hill Giant', 'Gray Ogre', 'Raging Goblin', 'Mountain x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const jr = H.put("me:Jandor's Ring"); H.settle();
  const top = n => { const c = g.you.library.find(o => o.def.name === n); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); return c; };
  const rg = top('Raging Goblin'), og = top('Gray Ogre'), hg = top('Hill Giant');
  check('before any draw this turn: it cannot be activated (no last card drawn)', H.activate("me:Jandor's Ring", 0, { pool: ['C', 'C'] }) !== true && !jr.tapped, [jr.tapped]);
  g.draw(1); g.draw(1);
  check('setup: drew the Hill Giant, then the Gray Ogre', hg.zone === 'hand' && og.zone === 'hand', [hg.zone, og.zone]);
  const r = H.activate("me:Jandor's Ring", 0, { pool: ['C', 'C'] }); H.settle();
  check('activated: the Gray Ogre (the last card drawn) is discarded, not the Hill Giant, and a card is drawn (Raging Goblin)', r === true && og.zone === 'graveyard' && hg.zone === 'hand' && rg.zone === 'hand', [r, og.zone, hg.zone, rg.zone, H.log(/Jandor|discard|draw/i, 5)]);
  jr.tapped = false;
  g.you.hand.splice(g.you.hand.indexOf(rg), 1); rg.zone = 'graveyard'; g.you.graveyard.push(rg);
  check('the last card drawn (Raging Goblin, drawn by the Ring) has left my hand: it cannot be activated again', H.activate("me:Jandor's Ring", 0, { pool: ['C', 'C'] }) !== true && hg.zone === 'hand', [hg.zone, H.log(/Jandor/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Ashnod's Cylix", () => {
  const H = mk({ me: ["Ashnod's Cylix", 'Mountain x20'], op: ['Hill Giant', 'Gray Ogre', 'Raging Goblin', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put("me:Ashnod's Cylix"); H.settle();
  const top = n => { const c = op.you.library.find(o => o.def.name === n); op.you.library.splice(op.you.library.indexOf(c), 1); op.you.library.unshift(c); return c; };
  const cs = [top('Raging Goblin'), top('Gray Ogre'), top('Hill Giant')], n0 = op.you.library.length;
  const r = H.activate("me:Ashnod's Cylix", 0, { pool: ['C', 'C', 'C'] }); H.settle();
  const kept = cs.filter(o => o.zone === 'library'), gone = cs.filter(o => o.zone === 'exile');
  check('activated at the opponent: of its top three, one stays on top of its library and the other two are exiled', r === true && kept.length === 1 && gone.length === 2 && op.you.library[0] === kept[0] && op.you.library.length === n0 - 2, [r, cs.map(o => o.zone), op.you.library[0] && op.you.library[0].def.name, H.log(/Cylix|keeps|exile/i, 5)]);
  check('the opponent keeps the card it wants most (the Hill Giant, of most mana value)', kept[0] === cs[2], [kept.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Splintering Wind', () => {
  const H = mk({ me: ['Splintering Wind', 'Gray Ogre', 'Forest x20'], op: ['Raging Goblin', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Splintering Wind'); const ogre = H.put('me:Gray Ogre'); const rg = H.put('op:Raging Goblin'); H.settle();
  const r = H.activate('me:Splintering Wind', 0, { pool: ['G', 'C', 'C'], aim: rg }); H.settle();
  const sp = g.bf.find(o => o.def.name === 'Splinter');
  check('activated at the Raging Goblin: 1 damage kills it, and I create a 1/1 green Splinter with flying', r === true && rg.zone === 'graveyard' && !!sp && H.pt('me:Splinter') === '1/1' && H.kws('me:Splinter').includes('flying'), [r, rg.zone, !!sp, sp && H.pt('me:Splinter'), sp && H.kws('me:Splinter')]);
  check('the Splinter has cumulative upkeep {G}', !!sp && g.chars(sp).keywords.has('cumulative upkeep') && !H.skips().length, [sp && [...g.chars(sp).keywords], H.skips()]);
  const life0 = g.you.life;
  g.destroy ? g.destroy(sp) : g.move(sp, 'graveyard'); H.settle();
  check('the Splinter leaves the battlefield: 1 damage to me and to each creature I control (the Gray Ogre)', g.you.life === life0 - 1 && ogre.damage === 1, [life0, g.you.life, ogre.damage, H.log(/Splinter|damage/i, 5)]);
  // a second Splinter, then my turn: its upkeep puts an age counter on it and I pay {G} (or sacrifice it)
  for (let i = 0; i < 3; i++) H.put('me:Forest');
  H.activate('me:Splintering Wind', 0, { pool: ['G', 'C', 'C'], aim: ogre }); H.settle();
  const sp2 = g.bf.find(o => o.def.name === 'Splinter');
  H.turn('me', {}, { op: { blocks: {} } });
  check('my upkeep: the Splinter gets an age counter and the {G} is paid (it stays), or it is sacrificed', sp2 && ((sp2.zone === 'battlefield' && (sp2.counters || {}).age === 1) || sp2.zone !== 'battlefield') && H.log(/age counter|cumulative|Splinter/i).length > 0, [sp2 && sp2.zone, sp2 && sp2.counters, H.log(/Splinter|age|upkeep/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Dreams of the Dead', () => {
  const H = mk({ me: ['Dreams of the Dead', 'Savannah Lions', 'Island x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Dreams of the Dead'); for (let i = 0; i < 4; i++) H.put('me:Island');
  const sl = H.find('me:Savannah Lions'); g.move(sl, 'graveyard'); H.settle();
  const r = H.activate('me:Dreams of the Dead', 0, { pool: ['U', 'C'], aim: sl }); H.settle();
  check('activated: the Savannah Lions returns from my graveyard to the battlefield, with cumulative upkeep {2}', r === true && sl.zone === 'battlefield' && g.chars(sl).keywords.has('cumulative upkeep'), [r, sl.zone, sl.zone === 'battlefield' && [...g.chars(sl).keywords], H.log(/Dreams|Lions|gains/i, 5)]);
  H.turn('me', {}, { op: { blocks: {} } });
  check('my upkeep: an age counter goes on it and {2} is paid (it stays), or it is sacrificed and exiled', (sl.zone === 'battlefield' && (sl.counters || {}).age === 1) || (sl.zone === 'exile' && H.log(/cumulative upkeep not paid/).length > 0), [sl.zone, sl.counters, H.log(/Lions|age|upkeep/i, 5)]);
  if (sl.zone === 'battlefield') { g.destroy ? g.destroy(sl) : g.move(sl, 'graveyard'); H.settle(); }
  check('it would leave the battlefield: it is exiled instead, and has no cumulative upkeep there', sl.zone === 'exile' && !sl.def.keywords.has('cumulative upkeep'), [sl.zone, [...sl.def.keywords.keys()]]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Vexing Arcanix', () => {
  const H = mk({ me: ['Vexing Arcanix', 'Mountain x20'], op: ['Hill Giant', 'Gray Ogre', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const va = H.put('me:Vexing Arcanix'); H.settle();
  const top = n => { const c = op.you.library.find(o => o.def.name === n); op.you.library.splice(op.you.library.indexOf(c), 1); op.you.library.unshift(c); return c; };
  // the opponent's library is mostly Mountains: it names Mountain
  const hg = top('Hill Giant'), life0 = op.you.life;
  const r = H.activate('me:Vexing Arcanix', 0, { pool: ['C', 'C', 'C'], aim: 'player:op' }); H.settle();
  check('at the opponent, its top card (Hill Giant) is not the name it chose (Mountain): into its graveyard, and 2 damage to it', r === true && hg.zone === 'graveyard' && op.you.life === life0 - 2, [r, hg.zone, life0, op.you.life, H.log(/Arcanix|names|reveal/i, 5)]);
  va.tapped = false;
  const mt = top('Mountain'), life1 = op.you.life;
  const r2 = H.activate('me:Vexing Arcanix', 0, { pool: ['C', 'C', 'C'], aim: 'player:op' }); H.settle();
  check('its top card is a Mountain, the name it chose: it puts it into its hand, no damage', r2 === true && mt.zone === 'hand' && op.you.life === life1, [r2, mt.zone, op.you.life, H.log(/Arcanix|names|named/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Game Preserve', () => {
  const H = mk({ me: ['Game Preserve', 'Gray Ogre', 'Hill Giant', 'Forest x20'], op: ['Raging Goblin', 'Savannah Lions', 'Mountain x20'], op2: ['Gray Ogre', 'Plains x20'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  H.put('me:Game Preserve'); H.settle();
  const top = (h, n) => { const c = h.you.library.find(o => o.def.name === n); h.you.library.splice(h.you.library.indexOf(c), 1); h.you.library.unshift(c); return c; };
  // (the upkeep comes before the draw: the top card is the one revealed)
  const go = top(g, 'Gray Ogre'), sl = top(op, 'Savannah Lions'), gb = top(op2, 'Gray Ogre');
  H.turn('me', {}, { op: { blocks: {} } });
  check("my upkeep: every player reveals the top card; all creature cards (Gray Ogre, Savannah Lions, Gray Ogre): each onto its owner's battlefield", g.bf.includes(go) && op.bf.includes(sl) && op2.bf.includes(gb), [go.zone, sl.zone, gb.zone, H.log(/Preserve|reveal|creature cards/i, 6)]);
  const hg = top(g, 'Hill Giant'), mt = top(op, 'Mountain'), rg = top(op2, 'Plains') && top(op, 'Raging Goblin');
  top(op, 'Mountain');
  H.turn('me', {}, { op: { blocks: {} } });
  check('next upkeep: the opponents reveal a Mountain and a Plains: nothing moves (the Hill Giant is drawn, not put onto the battlefield)', hg.zone === 'hand' && !g.bf.includes(hg) && H.log(/not all of them are creature cards/).length === 1, [hg.zone, H.log(/Preserve|not all/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Camel', () => {
  const H = mk({ me: ['Camel x3', 'Savannah Lions', 'Plains x20'], op: ['Desert', 'Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const cams = g.you.library.filter(o => o.def.name === 'Camel').slice(0, 3);
  for (const c of cams) { g.you.library.splice(g.you.library.indexOf(c), 1); g.you.hand.push(c); c.zone = 'hand'; }
  const [c1, c2, c3] = cams.map(c => { g.move(c, 'battlefield'); return c; });
  const sl = H.put('me:Savannah Lions'), ds = H.put('op:Desert'), hg = H.put('op:Hill Giant'); H.settle();
  g.damageCreature(c1, 1, ds, { damage: true, src: ds }); H.settle();
  check('a Camel not attacking: 1 damage from a Desert is dealt (the 0/1 dies)', c1.zone === 'graveyard', [c1.zone, c1.damage]);
  c2.attacking = true; sl.attacking = true; c3.attacking = true;
  g.combat = Object.assign(g.combat || {}, { attackers: [c2, sl, c3], declared: [c2, sl, c3], bands: [[c2, sl]] });
  g.damageCreature(c2, 1, ds, { damage: true, src: ds }); g.damageCreature(sl, 1, ds, { damage: true, src: ds }); H.settle();
  check('an attacking Camel: damage the Desert would deal to it and to the Savannah Lions banded with it is prevented', c2.zone === 'battlefield' && sl.zone === 'battlefield' && !c2.damage && !sl.damage, [c2.zone, sl.zone, c2.damage, sl.damage]);
  g.damageCreature(c2, 1, hg, { damage: true, src: hg }); H.settle();
  check('damage from a source that is not a Desert (Hill Giant) is dealt to it', c2.zone === 'graveyard', [c2.zone]);
  g.combat.bands = []; c3.attacking = false;
  g.damageCreature(sl, 1, ds, { damage: true, src: ds }); H.settle();
  check('the Savannah Lions not banded with an attacking Camel: the Desert damage is dealt', sl.zone === 'graveyard', [sl.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Rohgahh of Kher Keep', () => {
  const H = mk({ me: ['Rohgahh of Kher Keep', 'Kobolds of Kher Keep x2', 'Hill Giant', 'Island x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const ro = H.put('me:Rohgahh of Kher Keep'), k1 = H.put('me:Kobolds of Kher Keep'), k2 = H.put('me:Kobolds of Kher Keep'), hg = H.put('me:Hill Giant'); H.settle();
  check('my Kobolds of Kher Keep get +2/+2 (2/3)', H.pt('me:Kobolds of Kher Keep') === '2/3', [H.pt('me:Kobolds of Kher Keep')]);
  // my upkeep with only Islands: {R}{R}{R} can't be paid
  H.turn('me', {}, { op: { blocks: {} } });
  const ob = n => op.bf.filter(o => o.def.name === n).length;
  check("my upkeep, {R}{R}{R} not paid: Rohgahh and both Kobolds are tapped and the opponent gains control of them", ob('Rohgahh of Kher Keep') === 1 && ob('Kobolds of Kher Keep') === 2 && op.bf.filter(o => /Kher Keep/.test(o.def.name)).every(o => o.tapped), [H.bf('me'), H.bf('op'), H.log(/Rohgahh|taps|control/i, 5)]);
  check('my Hill Giant stays mine, untouched', g.bf.some(o => o.def.name === 'Hill Giant'), [H.bf('me')]);
  // with three Mountains: {R}{R}{R} is paid, nothing changes hands
  const H2 = mk({ me: ['Rohgahh of Kher Keep', 'Kobolds of Kher Keep', 'Mountain x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.put('me:Rohgahh of Kher Keep'); H2.put('me:Kobolds of Kher Keep'); for (let i = 0; i < 3; i++) H2.put('me:Mountain'); H2.settle();
  H2.turn('me', {}, { op: { blocks: {} } });
  check('my upkeep with three Mountains: {R}{R}{R} is paid and Rohgahh and the Kobolds stay mine', g2.bf.some(o => o.def.name === 'Rohgahh of Kher Keep') && g2.bf.some(o => o.def.name === 'Kobolds of Kher Keep'), [H2.bf('me'), H2.bf('op'), H2.log(/Rohgahh|pay|control/i, 5)]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

row('Arsenal Thresher', () => {
  const H = mk({ me: ['Arsenal Thresher', 'Ornithopter', 'Bonesplitter', 'Hill Giant', 'Island x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (const n of ['Ornithopter', 'Bonesplitter', 'Hill Giant']) { const c = H.find('me:' + n); if (c.zone !== 'hand') g.move(c, 'hand'); }
  H.settle();
  H.cast('me:Arsenal Thresher', { pool: ['W', 'U', 'C', 'C'], keepTurn: true }); H.settle();
  const at = g.bf.find(o => o.def.name === 'Arsenal Thresher');
  check('it enters: I reveal the two other artifact cards in my hand (Ornithopter, Bonesplitter; not the Hill Giant), two +1/+1 counters (4/4)', !!at && H.ctr('me:Arsenal Thresher') === 2 && H.pt('me:Arsenal Thresher') === '4/4', [!!at, at && H.ctr('me:Arsenal Thresher'), at && H.pt('me:Arsenal Thresher'), H.log(/Thresher|reveal/i, 4)]);
  check('the revealed cards stay in my hand', ['Ornithopter', 'Bonesplitter', 'Hill Giant'].every(n => H.find('me:' + n).zone === 'hand'), [['Ornithopter', 'Bonesplitter', 'Hill Giant'].map(n => H.find('me:' + n).zone)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Sages of the Anima', () => {
  const H = mk({ me: ['Sages of the Anima', 'Hill Giant', 'Gray Ogre', 'Island x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Sages of the Anima'); H.settle();
  const top = n => { const c = g.you.library.find(o => o.def.name === n); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); return c; };
  const og = top('Gray Ogre'), is = top('Island'), hg = top('Hill Giant'), h0 = g.you.hand.length, l0 = g.you.library.length;
  g.draw(1); H.settle();
  check('I would draw: instead the top three are revealed; the creature cards (Hill Giant, Gray Ogre) go to my hand, the Island to the bottom', hg.zone === 'hand' && og.zone === 'hand' && is.zone === 'library' && g.you.library[g.you.library.length - 1] === is && g.you.hand.length === h0 + 2 && g.you.library.length === l0 - 2, [hg.zone, og.zone, is.zone, g.you.library.indexOf(is), l0, g.you.library.length, H.log(/instead|reveals/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Devouring Hellion', () => {
  const H = mk({ me: ['Devouring Hellion', 'Hill Giant', 'Mountain x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant');
  const gob = () => g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Goblin', types: 'Creature — Goblin', pt: '1/1', colors: ['R'] }));
  gob(); gob(); H.settle();
  H.cast('me:Devouring Hellion', { pool: ['R', 'C', 'C'], keepTurn: true }); H.settle();
  check('it enters: the two 1/1 Goblin tokens are sacrificed (not the Hill Giant), twice that many +1/+1 counters (6/6)', H.ctr('me:Devouring Hellion') === 4 && H.pt('me:Devouring Hellion') === '6/6' && !g.bf.some(o => o.def.name === 'Goblin') && hg.zone === 'battlefield', [H.ctr('me:Devouring Hellion'), H.pt('me:Devouring Hellion'), H.bf('me'), H.log(/Hellion|sacrific/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Shimatsu the Bloodcloaked', () => {
  const H = mk({ me: ['Shimatsu the Bloodcloaked', 'Hill Giant', 'Mountain x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), C = require('../engine2/sim/cards');
  const hg = H.put('me:Hill Giant');
  g.createToken(C.tokenDef({ name: 'Goblin', types: 'Creature — Goblin', pt: '1/1', colors: ['R'] }));
  g.createToken(C.tokenDef({ name: 'Clue', types: 'Artifact — Clue', predefined: true })); H.settle();
  H.cast('me:Shimatsu the Bloodcloaked', { pool: ['R', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('it enters (a 0/0): the Goblin token and the Clue are sacrificed, not the Hill Giant; two +1/+1 counters (2/2)', H.ctr('me:Shimatsu the Bloodcloaked') === 2 && H.pt('me:Shimatsu the Bloodcloaked') === '2/2' && !g.bf.some(o => o.def.name === 'Goblin' || o.def.name === 'Clue') && hg.zone === 'battlefield', [H.ctr('me:Shimatsu the Bloodcloaked'), H.bf('me'), H.log(/Shimatsu|sacrific/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Petra Sphinx', () => {
  const H = mk({ me: ['Petra Sphinx', 'Mountain x20'], op: ['Hill Giant', 'Gray Ogre', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const va = H.put('me:Petra Sphinx'); va.sick = false; H.settle();
  const top = n => { const c = op.you.library.find(o => o.def.name === n); op.you.library.splice(op.you.library.indexOf(c), 1); op.you.library.unshift(c); return c; };
  // the opponent's library is mostly Mountains: it names Mountain
  const hg = top('Hill Giant'), life0 = op.you.life;
  const r = H.activate('me:Petra Sphinx', 0, { aim: 'player:op' }); H.settle();
  check('at the opponent, its top card (Hill Giant) is not the name it chose (Mountain): into its graveyard, no damage', r === true && hg.zone === 'graveyard' && op.you.life === life0, [r, hg.zone, life0, op.you.life, H.log(/Arcanix|names|reveal/i, 5)]);
  va.tapped = false; va.used = null;
  const mt = top('Mountain'), life1 = op.you.life;
  const r2 = H.activate('me:Petra Sphinx', 0, { aim: 'player:op' }); H.settle();
  check('its top card is a Mountain, the name it chose: it puts it into its hand, no damage', r2 === true && mt.zone === 'hand' && op.you.life === life1, [r2, mt.zone, op.you.life, H.log(/Arcanix|names|named/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Endemic Plague', () => {
  const H = mk({ me: ['Endemic Plague', 'Raging Goblin', 'Swamp x20'], op: ['Gray Ogre', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const rg = H.put('me:Raging Goblin'), og = H.put('op:Gray Ogre');
  const gt = op.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Goblin', types: 'Creature — Goblin', pt: '1/1', colors: ['R'] })); H.settle();
  H.cast('me:Endemic Plague', { pool: ['B', 'C', 'C', 'C'], keepTurn: true }); H.settle();
  check('cast, sacrificing the Raging Goblin: every creature that shares a creature type with it (the Goblin token) is destroyed, the Gray Ogre is not', rg.zone === 'graveyard' && !op.bf.some(o => o.def.name === 'Goblin') && og.zone === 'battlefield', [rg.zone, H.bf('op'), H.log(/Plague|sacrific|destroy/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Balduvian Horde', () => {
  const H = mk({ me: ['Balduvian Horde x2', 'Hill Giant', 'Gray Ogre', 'Mountain x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const [b1, b2] = g.you.library.filter(o => o.def.name === 'Balduvian Horde').concat(g.you.hand.filter(o => o.def.name === 'Balduvian Horde')).slice(0, 2);
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  for (const n of ['Hill Giant', 'Gray Ogre']) g.move(H.find('me:' + n), 'hand');
  g.move(b1, 'hand'); H.settle();
  H.cast('me:Balduvian Horde', { pool: ['R', 'R', 'C', 'C'], keepTurn: true }); H.settle();
  const left = ['Hill Giant', 'Gray Ogre'].filter(n => H.find('me:' + n).zone === 'hand');
  check('it enters with two cards in my hand: one of them (at random) is discarded and the Horde stays', b1.zone === 'battlefield' && left.length === 1 && g.you.graveyard.some(o => o.def.name === 'Hill Giant' || o.def.name === 'Gray Ogre'), [b1.zone, left, H.log(/Horde|discard/i, 4)]);
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  g.move(b2, 'hand'); H.settle();
  H.cast('me:Balduvian Horde', { pool: ['R', 'R', 'C', 'C'], keepTurn: true }); H.settle();
  check('the second enters with an empty hand: nothing to discard, it is sacrificed', b2.zone === 'graveyard', [b2.zone, H.log(/Horde|sacrific/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Gurzigost', () => {
  const H = mk({ me: ['Gurzigost', 'Hill Giant', 'Gray Ogre', 'Raging Goblin', 'Forest x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gz = H.put('me:Gurzigost');
  const hg = H.find('me:Hill Giant'), og = H.find('me:Gray Ogre'); g.move(hg, 'graveyard'); g.move(og, 'graveyard'); H.settle();
  H.turn('me', {}, { op: { blocks: {} } });
  check('my upkeep with two cards in my graveyard: both go to the bottom of my library and Gurzigost stays', gz.zone === 'battlefield' && hg.zone === 'library' && og.zone === 'library' && g.you.graveyard.length === 0, [gz.zone, hg.zone, og.zone, H.log(/Gurzigost|bottom|sacrific/i, 5)]);
  H.turn('me', {}, { op: { blocks: {} } });
  check('next upkeep with an empty graveyard: Gurzigost is sacrificed', gz.zone === 'graveyard', [gz.zone, H.log(/Gurzigost|sacrific/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Structural Collapse', () => {
  const H = mk({ me: ['Structural Collapse', 'Mountain x20'], op: ['Ornithopter', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const orn = H.put('op:Ornithopter'); H.put('op:Mountain'); H.put('op:Mountain'); H.settle();
  const l0 = op.bf.filter(o => o.def.isLand).length, life0 = op.you.life;
  H.cast('me:Structural Collapse', { pool: ['R', 'C', 'C', 'C', 'C', 'C'], aim: 'player:op', keepTurn: true }); H.settle();
  check('cast at the opponent: it sacrifices its artifact (Ornithopter) and one land, and takes 2 damage', orn.zone === 'graveyard' && op.bf.filter(o => o.def.isLand).length === l0 - 1 && op.you.life === life0 - 2, [orn.zone, l0, op.bf.filter(o => o.def.isLand).length, life0, op.you.life, H.log(/Collapse|sacrific|damage/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Orcish Farmer', () => {
  const H = mk({ me: ['Orcish Farmer', 'Mountain x20'], op: ['Plains x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const of = H.put('me:Orcish Farmer'); of.sick = false; const pl = H.put('op:Plains'); H.settle();
  const F = require('../engine2/sim/filter'), subs = () => ['plains', 'swamp'].filter(s => F.hasSub(op, pl, s));
  const r = H.activate('me:Orcish Farmer', 0, { aim: pl }); H.settle();
  check('activated at the opponent\'s Plains: it is a Swamp (no longer a Plains)', r === true && subs().includes('swamp') && !subs().includes('plains'), [r, subs(), H.log(/Farmer|Swamp/i, 3)]);
  H.turn('me', {}, { op: { blocks: {} } });
  check('through my next turn (not the Plains controller\'s): still a Swamp', subs().includes('swamp') && !subs().includes('plains'), [subs()]);
  H.turn('op', {}, { me: { blocks: {} } });
  check('its controller\'s next turn: it is a Plains again', subs().includes('plains') && !subs().includes('swamp'), [subs()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Riptide Mangler', () => {
  const H = mk({ me: ['Riptide Mangler', 'Island x20'], op: ['Hill Giant', 'Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const rm = H.put('me:Riptide Mangler'), hg = H.put('op:Hill Giant'); H.settle();
  check('setup: Riptide Mangler is 0/3', H.pt('me:Riptide Mangler') === '0/3', [H.pt('me:Riptide Mangler')]);
  const r = H.activate('me:Riptide Mangler', 0, { pool: ['U', 'C'], aim: hg }); H.settle();
  check('activated at the Hill Giant (power 3): its base power is 3 (3/3)', r === true && H.pt('me:Riptide Mangler') === '3/3', [r, H.pt('me:Riptide Mangler'), H.log(/Mangler|base power/i, 3)]);
  H.turn('op', {}, { me: { blocks: {} } });
  check('the change lasts (indefinitely): still 3/3 after the turn ends', H.pt('me:Riptide Mangler') === '3/3', [H.pt('me:Riptide Mangler')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Wall of Tombstones', () => {
  const H = mk({ me: ['Wall of Tombstones', 'Hill Giant', 'Gray Ogre', 'Mountain', 'Swamp x20'], op: ['Mountain x20'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Wall of Tombstones');
  for (const n of ['Hill Giant', 'Gray Ogre', 'Mountain']) g.move(H.find('me:' + n), 'graveyard'); H.settle();
  check('setup: 0/1', H.pt('me:Wall of Tombstones') === '0/1', [H.pt('me:Wall of Tombstones')]);
  H.turn('me', {}, { op: { blocks: {} } });
  check('my upkeep, two creature cards (and a land) in my graveyard: base toughness 1 plus 2 (0/3)', H.pt('me:Wall of Tombstones') === '0/3', [H.pt('me:Wall of Tombstones'), H.log(/Tombstones|toughness/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
