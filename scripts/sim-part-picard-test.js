#!/usr/bin/env node
'use strict';
// Part test Picard (17 Dec): Will's Captain Jean-Luc Picard deck, every card the deck check could not yet vouch for, played
// by name on the three-seat table of scripts/sim-seat-harness.js. The deck's plan: make Officers off creature and Spacecraft
// spells, tap seven of them, fetch Deep Space 9 with seven charge counters. Card rows + IR in
// scripts/fixtures/parts/picard-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/picard-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const top = (H, s) => { const [seat] = s.split(':'); const o = H.find(s, ['library']); const lib = H.G(seat).you.library; lib.splice(lib.indexOf(o), 1); lib.unshift(o); return o; };
const named = (g, re) => g.bf.filter(o => re.test(o.def.name));
const officers = g => g.bf.filter(o => o.isToken && (o.def.subLc || []).includes('officer'));
const station = (H, seat, ship, by) => {   // station once, as a sorcery in main 1, tapping `by`
  const g = H.G(seat), T = g.table, was = T.active; T.active = g; g.phase = 'main1';
  const sr = ship.def.activated.find(r => r.station), info = sr && g.activatable(ship, sr);
  if (info) { g.activate(ship, sr, Object.assign({}, info, { tapOther: by })); H.settle(); }
  T.active = was; return !!info;
};

console.log('Captain Jean-Luc Picard: other creatures +1/+1; casting a creature or Spacecraft spell makes an Officer; tap seven Officers: a Spacecraft with seven charge counters');
row('Picard: Officers, then Deep Space 9', () => {
  const H = mk({ me: ['Captain Jean-Luc Picard', 'Raging Goblin x4', 'U.S.S. Enterprise-A, Free Spirit', 'Deep Space 9', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const pc = H.put('me:Captain Jean-Luc Picard');
  for (let i = 0; i < 4; i++) H.cast('me:Raging Goblin');
  check('four creature spells: four Officers', officers(g).length === 4, [H.bf('me')]);
  check('an Officer is 2/2 under Picard (1/1 +1/+1)', officers(g).every(o => g.chars(o).power === 2 && g.chars(o).toughness === 2), officers(g).map(o => g.chars(o).power));
  check('Picard himself is not pumped (2/3)', g.chars(pc).power === 2 && g.chars(pc).toughness === 3, [g.chars(pc).power, g.chars(pc).toughness]);
  H.cast('me:U.S.S. Enterprise-A, Free Spirit');
  check('a Spacecraft spell: one more Officer, and its own three (8)', officers(g).length === 8, [officers(g).length, H.bf('me')]);
  const r = H.activate('me:Captain Jean-Luc Picard', 0);
  const ds = named(g, /^Deep Space 9$/)[0];
  check('tap seven Officers: Deep Space 9 onto the battlefield', r === true && !!ds, [r, H.bf('me'), H.log(/Picard|Deep Space|Officer/i, 6)]);
  check('with seven charge counters', !!ds && (ds.counters || {}).charge === 7, ds && ds.counters);
  check('seven Officers tapped, one not', officers(g).filter(o => o.tapped).length === 7, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Picard: he is an Officer himself; six are not enough', () => {
  const H = mk({ me: ['Captain Jean-Luc Picard', 'Raging Goblin x6', 'Deep Space 9'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const pc = H.put('me:Captain Jean-Luc Picard');
  for (let i = 0; i < 5; i++) H.cast('me:Raging Goblin');
  check('five Officer tokens', officers(g).length === 5, H.bf('me'));
  check('five tokens and Picard: six, not enough (Goblins do not count)', H.activate('me:Captain Jean-Luc Picard', 0) === null && !named(g, /^Deep Space 9$/).length, H.bf('me'));
  H.cast('me:Raging Goblin');
  check('six tokens and Picard (a Human Officer): seven', H.activate('me:Captain Jean-Luc Picard', 0) === true && named(g, /^Deep Space 9$/).length === 1 && pc.tapped, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('U.S.S. Enterprise-A, Free Spirit: ward 2; enters with three Officers; station 6+: an artifact creature with flying and lifelink');
row('Enterprise-A', () => {
  const H = mk({ me: ['U.S.S. Enterprise-A, Free Spirit', 'Hill Giant x2'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.cast('me:U.S.S. Enterprise-A, Free Spirit');
  const en = named(g, /^U\.S\.S\. Enterprise-A/)[0];
  check('enters: three 1/1 red Officer tokens', officers(g).length === 3 && officers(g).every(o => g.chars(o).power === 1), H.bf('me'));
  check('ward 2', !!en && g.hasKw(en, 'ward'), en && [...g.chars(en).keywords]);
  check('no charge counters: not a creature', !!en && !g.isCreature(en));
  const a = H.put('me:Hill Giant'), b = H.put('me:Hill Giant'); a.sick = b.sick = true;
  check('station with a Hill Giant: 3 counters, still no creature', station(H, 'me', en, a) && (en.counters || {}).charge === 3 && !g.isCreature(en), en.counters);
  en.used = {};   // (the AI stations a permanent once a turn: game.js policy; this is the next turn's)
  check('station again: 6, an artifact creature with flying and lifelink', station(H, 'me', en, b) && (en.counters || {}).charge === 6 && g.isCreature(en) && g.hasKw(en, 'flying') && g.hasKw(en, 'lifelink'), [en.counters, [...g.chars(en).keywords]]);
  en.sick = false; const l0 = g.you.life;
  H.turn('me', { attack: [['me:U.S.S. Enterprise-A, Free Spirit', 'op']] });
  check('attacks for 5, gains 5', H.G('op').you.life === 35 && g.you.life === l0 + 5, [H.life()]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rescue Skiff: enters, return a creature or enchantment card from your graveyard; station 10+: a flying artifact creature');
row('Rescue Skiff', () => {
  const H = mk({ me: ['Rescue Skiff', 'Serra Angel', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Serra Angel', 'graveyard');
  H.cast('me:Rescue Skiff');
  const sk = named(g, /^Rescue Skiff$/)[0];
  check('Serra Angel back on the battlefield', named(g, /^Serra Angel$/).length === 1 && !H.z('me', 'graveyard').includes('Serra Angel'), [H.bf('me'), H.z('me', 'graveyard')]);
  check('not a creature yet', !!sk && !g.isCreature(sk));
  const hg = H.put('me:Hill Giant'); hg.sick = true;
  check('station: three counters', station(H, 'me', sk, hg) && (sk.counters || {}).charge === 3, sk.counters);
  g.addCounter(sk, 'charge', 6); H.settle();
  check('9 counters: still not a creature', !g.isCreature(sk));
  g.addCounter(sk, 'charge', 1); H.settle();
  check('10: a 5/6 flying artifact creature', g.isCreature(sk) && g.hasKw(sk, 'flying') && g.chars(sk).power === 5, [g.chars(sk).power, [...g.chars(sk).keywords]]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dawnstrike Vanguard: your end step, if you control two or more tapped creatures, a +1/+1 counter on each other creature you control');
for (const n of [2, 1]) row(`Dawnstrike Vanguard, ${n} tapped`, () => {
  const H = mk({ me: ['Dawnstrike Vanguard', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const dv = H.put('me:Dawnstrike Vanguard'), hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre');
  const atk = [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']].slice(0, n);
  H.turn('me', { attack: atk });
  const got = H.ctr('me:Hill Giant') === 1 && H.ctr('me:Gray Ogre') === 1;
  if (n === 2) check('two attacked (tapped): a counter on each other creature, none on the Vanguard', got && !(dv.counters || {})['+1/+1'], [hg.counters, go.counters, dv.counters]);
  else check('only one tapped: no counters', H.ctr('me:Hill Giant') === 0 && H.ctr('me:Gray Ogre') === 0, [hg.counters, go.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Viv Vision, Teen Synthezoid: attacking, draw if her power is 4 or more; power-up {7}: two +1/+1 counters');
row('Viv Vision', () => {
  const H = mk({ me: ['Viv Vision, Teen Synthezoid', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const vv = H.put('me:Viv Vision, Teen Synthezoid');
  let h0 = 0; H.turn('me', { main1: () => { h0 = g.you.hand.length; }, attack: [['me:Viv Vision, Teen Synthezoid', 'op']] });
  check('power 2: attacks, no card', g.you.hand.length === h0, [h0, H.z('me', 'hand')]);
  const r = H.activate('me:Viv Vision, Teen Synthezoid', 0, { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C'] });
  check('power-up for {7}: two +1/+1 counters (4/4)', r === true && H.ctr('me:Viv Vision, Teen Synthezoid') === 2 && g.chars(vv).power === 4, [r, vv.counters]);
  vv.tapped = false;
  H.turn('me', { main1: () => { h0 = g.you.hand.length; }, attack: [['me:Viv Vision, Teen Synthezoid', 'op']] });
  check('power 4: attacks, draws a card', g.you.hand.length === h0 + 1, [h0, H.z('me', 'hand'), H.log(/Viv|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Momo, Friendly Flier: the first non-Lemur creature spell with flying each of your turns costs {1} less; another flier enters: +1/+1');
row('Momo', () => {
  const H = mk({ me: ['Momo, Friendly Flier', 'Serra Angel x2', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mo = H.put('me:Momo, Friendly Flier');
  check('a non-flier (Hill Giant {3}{R}) costs full: three mana is not enough', H.cast('me:Hill Giant', { pool: ['R', 'C', 'C'] }) === null);
  check('the first flier (Serra Angel {3}{W}{W}) for four', !!H.cast('me:Serra Angel', { pool: ['W', 'W', 'C', 'C'] }) && named(g, /^Serra Angel$/).length === 1, H.bf('me'));
  check('another flier entered: Momo 2/2', g.chars(mo).power === 2, g.chars(mo).power);
  check('the second flier that turn costs full: four is not enough', H.cast('me:Serra Angel', { pool: ['W', 'W', 'C', 'C'] }) === null, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Momo: not on an opponent\'s turn', () => {
  const H = mk({ me: ['Momo, Friendly Flier', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Momo, Friendly Flier'); const T = g.table, was = T.active; T.active = H.G('op');
  const ob = H.put('me:Serra Angel', 'hand'); for (const m of ['W', 'W', 'C', 'C']) g.you.pool.push(m);
  const info = g.castable(ob, 'hand'); g.you.pool.length = 0; T.active = was;
  check('opponent\'s turn: Serra Angel not castable for four (no flash anyway, and no reduction)', !info);
});

console.log('Starfleet Academy: {5}, {T}: mana of one colour equal to the creature types among non-Borg creatures you control');
row('Starfleet Academy', () => {
  const H = mk({ me: ['Starfleet Academy', 'Captain Jean-Luc Picard', 'Raging Goblin', 'Mirror Entity', 'Conquest Mission', 'Sol Ring', 'Plains x5'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sa = H.put('me:Starfleet Academy'); H.put('me:Captain Jean-Luc Picard'); H.put('me:Raging Goblin');
  for (let i = 0; i < 5; i++) H.put('me:Plains');
  const units = () => { const s = g.sources().find(x => x.obj === sa), alt = s && (s.alts || []).find(a => a.input === 5); return alt ? alt.units : null; };
  const u1 = units();
  check('{5}, {T}: Human, Officer, Goblin, Berserker: four of one colour', !!u1 && u1.length === 4 && new Set(u1).size === 1, [u1]);
  H.put('me:Conquest Mission'); H.put('me:Sol Ring');
  check('a Borg token (Conquest Mission) adds nothing', JSON.stringify(units()) === JSON.stringify(u1), [H.bf('me'), H.src('me')]);
  H.put('me:Mirror Entity');
  check('a changeling is a Borg too: it adds nothing', JSON.stringify(units()) === JSON.stringify(u1), [H.src('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Angelic Aberration: enters, sacrifice any number of creatures with base power or toughness 1 or less, a 4/4 flying vigilance Eldrazi Angel for each');
row('Angelic Aberration', () => {
  const H = mk({ me: ['Angelic Aberration', 'Raging Goblin', 'Memnite', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Raging Goblin'); H.put('me:Memnite'); H.put('me:Hill Giant');
  H.cast('me:Angelic Aberration');
  const toks = g.bf.filter(o => o.isToken && /Eldrazi Angel/.test(o.def.name));
  check('Raging Goblin (1/1) and Memnite (0/0) sacrificed, Hill Giant kept', !named(g, /^Raging Goblin$|^Memnite$/).length && named(g, /^Hill Giant$/).length === 1, H.bf('me'));
  check('two 4/4 flying vigilance Eldrazi Angel tokens', toks.length === 2 && toks.every(o => g.chars(o).power === 4 && g.hasKw(o, 'flying') && g.hasKw(o, 'vigilance')), [H.bf('me'), H.log(/Aberration|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Conquest Mission: a nontoken artifact enters: a quest counter, a 1/1 Borg artifact creature; at six or more, two');
row('Conquest Mission', () => {
  const H = mk({ me: ['Conquest Mission', 'Sol Ring', 'Ornithopter', 'Memnite'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cm = H.put('me:Conquest Mission');
  const borg = () => g.bf.filter(o => o.isToken && (o.def.subLc || []).includes('borg')).length;
  H.put('me:Sol Ring');
  check('Sol Ring: one quest counter, one Borg', H.ctr('me:Conquest Mission', 'quest') === 1 && borg() === 1, [cm.counters, H.bf('me')]);
  check('the Borg token entering (a token) adds nothing', H.ctr('me:Conquest Mission', 'quest') === 1);
  g.addCounter(cm, 'quest', 4); H.settle();
  H.put('me:Ornithopter');
  check('sixth counter: two Borg tokens', H.ctr('me:Conquest Mission', 'quest') === 6 && borg() === 3, [cm.counters, H.bf('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Decree of Justice: X 4/4 flying Angels; cycling {2}{W}, then pay X: X 1/1 Soldiers');
row('Decree of Justice: cast', () => {
  const H = mk({ me: ['Decree of Justice'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.cast('me:Decree of Justice', { x: 2 });
  const an = g.bf.filter(o => o.isToken && /Angel/.test(o.def.name));
  check('X=2: two 4/4 flying Angels', an.length === 2 && an.every(o => g.chars(o).power === 4 && g.hasKw(o, 'flying')), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Decree of Justice: cycled', () => {
  const H = mk({ me: ['Decree of Justice', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const dj = H.put('me:Decree of Justice', 'hand'); top(H, 'me:Hill Giant');
  const T = g.table; T.active = g; g.phase = 'main1';
  for (const m of ['W', 'W', 'W', 'C', 'C', 'C']) g.you.pool.push(m);
  const rec = dj.def.handAbilities.find(r => r.cycInst), info = rec && g.handActivatable(dj, rec);
  check('cycling activatable', !!info);
  if (info) { g.activateFromHand(dj, rec, info); H.settle(); }
  const so = g.bf.filter(o => o.isToken && /Soldier/.test(o.def.name));
  check('drew a card', H.z('me', 'hand').includes('Hill Giant'), H.z('me', 'hand'));
  check('paid the rest for X: Soldier tokens', so.length >= 1 && so.every(o => g.chars(o).power === 1), [H.bf('me'), H.log(/Decree|Soldier|cycl/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Discerning Financier: your upkeep, if an opponent controls more lands, a Treasure; {2}{W}: give a Treasure to another player, draw');
row('Discerning Financier', () => {
  const H = mk({ me: ['Discerning Financier', 'Hill Giant x3'], op: ['Forest', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Discerning Financier'); H.put('op:Forest'); H.put('op:Island');
  H.turn('me', {});
  const tr = () => g.bf.filter(o => /Treasure/.test(o.def.name));
  check('op has more lands: a Treasure at upkeep', tr().length === 1, H.bf('me'));
  const h0 = g.you.hand.length;
  const r = H.activate('me:Discerning Financier', 0, { pool: ['W', 'C', 'C'] });
  check('{2}{W}: the Treasure goes to another player, draw', r === true && tr().length === 0 && g.you.hand.length === h0 + 1 && (H.G('op').bf.concat(H.G('op2').bf)).some(o => /Treasure/.test(o.def.name)), [r, H.bf('me'), H.bf('op'), H.bf('op2')]);
  H.put('me:Forest'); H.put('me:Island'); H.put('me:Plains');
  H.turn('me', {});
  check('not behind on lands: no Treasure', tr().length === 0, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Inspiring Leader: commander creatures you own have "creature tokens you control get +2/+2"');
row('Inspiring Leader', () => {
  const H = mk({ me: ['Inspiring Leader', 'U.S.S. Enterprise-A, Free Spirit'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Inspiring Leader'); H.cast('me:U.S.S. Enterprise-A, Free Spirit');
  check('commander not out: Officers 1/1', officers(g).length === 3 && officers(g).every(o => g.chars(o).power === 1), officers(g).map(o => g.chars(o).power));
  H.put('me:Grizzly Bears');
  check('commander out: Officers 3/3', officers(g).every(o => g.chars(o).power === 3 && g.chars(o).toughness === 3), officers(g).map(o => g.chars(o).power));
  check('the commander itself unchanged (2/2)', H.pt('me:Grizzly Bears') === '2/2', H.pt('me:Grizzly Bears'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Loyal Warhound: enters, if an opponent controls more lands, a basic Plains onto the battlefield tapped');
for (const behind of [true, false]) row(`Loyal Warhound, ${behind ? 'behind' : 'level'}`, () => {
  const H = mk({ me: ['Loyal Warhound'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); if (behind) H.put('op:Forest');
  H.cast('me:Loyal Warhound');
  const pl = named(g, /^Plains$/);
  if (behind) check('behind: a Plains from the library, tapped', pl.length === 1 && pl[0].tapped, H.bf('me'));
  else check('level: no Plains', pl.length === 0, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Nick Fury, Spymaster: a creature attacks alone: draw, then you may put a creature with mana value 3 or less from your hand onto the battlefield tapped, attacking, indestructible');
row('Nick Fury', () => {
  const H = mk({ me: ['Nick Fury, Spymaster', 'Gray Ogre', 'Hill Giant', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Nick Fury, Spymaster'); H.put('me:Gray Ogre', 'hand'); top(H, 'me:Serra Angel'); top(H, 'me:Hill Giant');   // (drawn: Hill Giant, at the draw step; Serra Angel, by Nick Fury)
  g.pilot.chooseMay = () => true;
  H.turn('me', { attack: [['me:Nick Fury, Spymaster', 'op']] });
  check('drew (the Serra Angel)', H.z('me', 'hand').includes('Serra Angel'), H.z('me', 'hand'));
  check('Gray Ogre (MV 3) put in attacking: op took 4 + 2', H.G('op').you.life === 34 && named(g, /^Gray Ogre$/).length === 1, [H.life(), H.bf('me'), H.log(/Fury|Ogre/i, 8)]);
  check('the Ogre gained indestructible that turn, not Nick Fury', H.log(/Gray Ogre gains indestructible/).length === 1 && !H.log(/Nick Fury, Spymaster gains indestructible/).length, H.log(/indestructible/));
  check('the Hill Giant (MV 4) stays in hand', H.z('me', 'hand').includes('Hill Giant'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sunstar Expansionist: enters, if an opponent controls more lands, a Lander token; landfall +1/+0');
row('Sunstar Expansionist', () => {
  const H = mk({ me: ['Sunstar Expansionist'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Forest');
  H.cast('me:Sunstar Expansionist');
  check('behind on lands: a Lander token', g.bf.some(o => o.isToken && /Lander/.test(o.def.name)), H.bf('me'));
  H.put('me:Plains');
  check('landfall: 3/3 this turn', H.pt('me:Sunstar Expansionist') === '3/3', H.pt('me:Sunstar Expansionist'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('We Ride at Dawn: legendary creature spells have convoke; your commander attacks: a 1/1 Mercenary');
row('We Ride at Dawn', () => {
  const H = mk({ me: ['We Ride at Dawn', 'Captain Jean-Luc Picard', 'Hill Giant x3'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:We Ride at Dawn'); H.put('me:Grizzly Bears');
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  check('the commander attacks: a Mercenary token', g.bf.some(o => o.isToken && /Mercenary/.test(o.def.name)), H.bf('me'));
  const hs = [1, 2].map(() => H.put('me:Hill Giant')); hs.forEach(o => { o.sick = true; });   // (the AI convokes in main 1 only with creatures that would not attack)
  check('Picard ({2}{W}) for {W} alone: two creatures that would not attack (sick) convoke the {2}', !!H.cast('me:Captain Jean-Luc Picard', { pool: ['W'] }) && named(g, /^Captain Jean-Luc Picard$/).length === 1 && g.bf.filter(o => o.tapped && o.def.name !== 'Grizzly Bears').length === 2, [H.bf('me')]);
  check('a nonlegendary creature has no convoke: Hill Giant ({3}{R}) for {R} and the rest untapped is not cast', (() => { hs.forEach(o => { o.tapped = false; }); return H.cast('me:Hill Giant', { pool: ['R'] }) === null; })(), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
