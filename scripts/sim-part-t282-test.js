#!/usr/bin/env node
'use strict';
// Part test T282 (14 Dec, top-10000 words:grant_ability): rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows + IR in scripts/fixtures/parts/t282-cards.json.
//   class level    read/add_mana.js spend "to gain a Class level" (716.2a): mana a granted ability makes pays a Class's level-up
//                  ability (rec.levelUp, Game spendOnly) and the spells named, nothing else (Sorcerer Class)
//   ward beside    read/grant_ability.js: 'has ward {2} and "{T}: Add …"' — the ward is the ward reader's, the quoted mana
//                  ability is read as the grant it is (Leyline Immersion)
//   cast trigger   a granted "Whenever you cast …" trigger given by an effect ("it becomes a 2/4 Wizard creature with …",
//                  Great Hall of the Biblioplex): obj.gained cast, heard in Game#_emit with the holder as the head's source
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t282-cards.json')).cards;
const GA = require('../engine2/sim/read/grant_ability');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const gaOf = d => { const out = []; const walk = (es, a) => { for (const e of es || []) { if (!e) continue; if (e.op === 'grant_ability') out.push(GA.of(e, a, d)); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a); } }; for (const a of d.abilities || []) walk(a.effects, a); return out; };
const srcOf = (g, spendOn) => g.sourcesFor(spendOn).map(s => (s.obj || s.o || s.src || { def: { name: '?' } }).def.name);

console.log('the readers');
row('readers', () => {
  const H = mk({ me: ['Sorcerer Class', 'Leyline Immersion', 'Great Hall of the Biblioplex', 'Thundering Mightmare', 'Hunting Grounds'] }, { ai: true, cards });
  for (const n of ['Sorcerer Class', 'Leyline Immersion', 'Great Hall of the Biblioplex', 'Thundering Mightmare', 'Hunting Grounds']) {
    const rs = gaOf(H.def(n));
    check(`${n}: every grant read (none unread)`, rs.length > 0 && rs.every(r => r && !r.unread), rs.map(r => r && r.unread));
  }
});

console.log('Sorcerer Class: granted mana, spend only on instants, sorceries or a Class level');
row('Sorcerer Class level 1: nothing granted', () => {
  const H = mk({ me: ['Sorcerer Class', 'Grizzly Bears', 'Opt'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const cl = H.put('me:Sorcerer Class'); cl.level = 1; H.put('me:Grizzly Bears');
  check('level 1: Grizzly Bears is no mana source', !srcOf(H.G('me'), H.find('me:Opt')).includes('Grizzly Bears'), srcOf(H.G('me'), H.find('me:Opt')));
});
for (const seat of ['me', 'op']) row(`Sorcerer Class level 2 on seat ${seat}`, () => {
  const other = seat === 'me' ? 'op' : 'me';
  const H = mk({ me: ['Sorcerer Class', 'Grizzly Bears', 'Opt', 'Hill Giant'], op: ['Sorcerer Class', 'Grizzly Bears', 'Opt', 'Hill Giant'], op2: ['Grizzly Bears', 'Opt'] }, { ai: true, cards });
  const cl = H.put(seat + ':Sorcerer Class'); cl.level = 2; H.G(seat).dirty();
  for (const s of ['me', 'op', 'op2']) H.put(s + ':Grizzly Bears');
  const g = H.G(seat);
  check('an instant (Opt): the holder\'s Grizzly Bears pays', srcOf(g, H.find(seat + ':Opt')).includes('Grizzly Bears'), srcOf(g, H.find(seat + ':Opt')));
  check('a creature spell (Hill Giant): it does not', !srcOf(g, H.find(seat + ':Hill Giant')).includes('Grizzly Bears'), srcOf(g, H.find(seat + ':Hill Giant')));
  check('nothing named (a tax): it does not', !srcOf(g, null).includes('Grizzly Bears'));
  const lv = cl.def.activated.find(r => r.levelUp === 3);
  check('the Class\'s level 3 ability: it pays', !!lv && srcOf(g, { abilityOf: cl, rec: lv }).includes('Grizzly Bears'), lv && srcOf(g, { abilityOf: cl, rec: lv }));
  const other1 = cl.def.activated.find(r => !r.levelUp);
  if (other1) check('another ability: it does not', !srcOf(g, { abilityOf: cl, rec: other1 }).includes('Grizzly Bears'));
  check(`WHO: seat ${other}'s Grizzly Bears gets nothing`, !srcOf(H.G(other), H.find(other + ':Opt')).includes('Grizzly Bears'), srcOf(H.G(other), H.find(other + ':Opt')));
  check('WHO: seat op2\'s Grizzly Bears gets nothing', !srcOf(H.G('op2'), H.find('op2:Opt')).includes('Grizzly Bears'));
  // played: Opt paid by the Bears alone
  const ob = H.find(seat + ':Opt'); g.move(ob, 'hand');
  const was = H.t.active; H.t.active = g; g.phase = 'main1';
  const info = g.castable(ob, 'hand');
  check('Opt castable with the Bears as the only mana', !!info);
  if (info) { g.cast(ob, info); H.settle(); }
  H.t.active = was;
  check('Opt resolved; the Bears tapped for it', H.z(seat, 'graveyard').includes('Opt') && H.ref(seat + ':Grizzly Bears').o.tapped, { gy: H.z(seat, 'graveyard'), bf: H.bf(seat) });
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Leyline Immersion: ward {2} and five mana for spells (enchant legendary creature)');
for (const seat of ['me', 'op2']) row(`Leyline Immersion on seat ${seat}`, () => {
  const H = mk({ me: ['Leyline Immersion', 'Isamaru, Hound of Konda', 'Hill Giant', 'Opt'], op: ['Isamaru, Hound of Konda', 'Hill Giant'], op2: ['Leyline Immersion', 'Isamaru, Hound of Konda', 'Hill Giant', 'Opt'] }, { ai: true, cards });
  const g = H.G(seat), b = H.put(seat + ':Isamaru, Hound of Konda'); H.put('op:Isamaru, Hound of Konda');
  H.put(seat + ':Leyline Immersion', 'battlefield', { attachTo: b }); g.dirty(); H.settle();
  const s = g.sourcesFor(H.find(seat + ':Hill Giant')).find(x => (x.obj || x.o || x.src) === b);
  check('enchanted creature: five mana of any colours for a spell', !!s && s.units.length === 5, s && s.units);
  check('not for an ability or a tax', !srcOf(g, null).includes('Isamaru, Hound of Konda'));
  check('WHO: the other seat\'s Isamaru, Hound of Konda has no mana ability', !srcOf(H.G('op'), H.find('op:Hill Giant')).includes('Isamaru, Hound of Konda'));
  check('enchanted creature has ward', H.kws(seat + ':Isamaru, Hound of Konda').some(k => /^ward/.test(k)) || (b.def && false) || JSON.stringify(H.G(seat).chars(b)).includes('ward'), H.kws(seat + ':Isamaru, Hound of Konda'));
  const ob = H.find(seat + ':Hill Giant'); g.move(ob, 'hand');
  const was = H.t.active; H.t.active = g; g.phase = 'main1';
  const info = g.castable(ob, 'hand');
  check('Hill Giant ({3}{R}) castable from Isamaru alone', !!info);
  if (info) { g.cast(ob, info); H.settle(); }
  H.t.active = was;
  check('Hill Giant on the battlefield, Isamaru tapped', g.bf.some(o => o.def.name === 'Hill Giant') && b.tapped, H.bf(seat));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Great Hall of the Biblioplex: a cast trigger the land gains when it becomes a creature');
row('Great Hall', () => {
  const H = mk({ me: ['Great Hall of the Biblioplex', 'Opt', 'Hill Giant', 'Shock'], op: ['Great Hall of the Biblioplex', 'Opt', 'Shock'], op2: ['Opt'] }, { ai: true, cards });
  const gh = H.put('me:Great Hall of the Biblioplex'); H.put('op:Great Hall of the Biblioplex');
  const k = gh.def.activated.findIndex(r => /^\{5\}/.test(r.a.text || ''));
  check('the {5} ability found', k >= 0);
  H.activate('me:Great Hall of the Biblioplex', k, { pool: ['C', 'C', 'C', 'C', 'C'] });
  check('it is a 2/4 creature', H.pt('me:Great Hall of the Biblioplex') === '2/4', H.pt('me:Great Hall of the Biblioplex'));
  H.cast('me:Opt'); H.cast('me:Shock', { aim: 'player:op2' });
  check('two instants cast: 4/4', H.pt('me:Great Hall of the Biblioplex') === '4/4', H.pt('me:Great Hall of the Biblioplex'));
  H.cast('me:Hill Giant');
  check('a creature spell: no trigger (still 4/4)', H.pt('me:Great Hall of the Biblioplex') === '4/4', H.pt('me:Great Hall of the Biblioplex'));
  H.cast('op:Opt'); H.cast('op2:Opt');
  check("WHO: other players' instants: no trigger (still 4/4)", H.pt('me:Great Hall of the Biblioplex') === '4/4', H.pt('me:Great Hall of the Biblioplex'));
  check("WHO: seat op's Great Hall (not animated) is no creature", H.pt('op:Great Hall of the Biblioplex') !== '3/4' && !H.G('op').isCreature(H.ref('op:Great Hall of the Biblioplex').o), H.pt('op:Great Hall of the Biblioplex'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Great Hall: no duration, so the creature and its trigger stay next turn', () => {
  const H = mk({ me: ['Great Hall of the Biblioplex', 'Opt', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Great Hall of the Biblioplex');
  H.activate('me:Great Hall of the Biblioplex', H.def('Great Hall of the Biblioplex').activated.findIndex(r => /^\{5\}/.test(r.a.text || '')), { pool: ['C', 'C', 'C', 'C', 'C'] });
  H.turn('op', {}); H.turn('me', {});
  const g = H.G('me');
  check('next turns: still a 2/4 creature', g.isCreature(H.ref('me:Great Hall of the Biblioplex').o) && H.pt('me:Great Hall of the Biblioplex') === '2/4', H.pt('me:Great Hall of the Biblioplex'));
  H.cast('me:Divination');
  check('a sorcery cast now: 3/4', H.pt('me:Great Hall of the Biblioplex') === '3/4', H.pt('me:Great Hall of the Biblioplex'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('granted "Whenever an opponent casts a spell, …"');
row('Thundering Mightmare: paired, each of the pair hears opponents casting', () => {
  const H = mk({ me: ['Thundering Mightmare', 'Grizzly Bears', 'Hill Giant', 'Opt'], op: ['Opt', 'Grizzly Bears'], op2: ['Opt'] }, { ai: true, cards });
  const tm = H.put('me:Thundering Mightmare'), gb = H.put('me:Grizzly Bears'), hg = H.put('me:Hill Giant'); H.put('op:Grizzly Bears');
  tm.pairedWith = gb; gb.pairedWith = tm; H.G('me').dirty(); H.settle();
  H.cast('op:Opt');
  check('seat op casts: Mightmare and its partner each get a +1/+1 counter', H.ctr('me:Thundering Mightmare') === 1 && H.ctr('me:Grizzly Bears') === 1, [H.ctr('me:Thundering Mightmare'), H.ctr('me:Grizzly Bears')]);
  check('WHO: the unpaired Hill Giant gets none; seat op\'s own Bears none', H.ctr('me:Hill Giant') === 0 && H.ctr('op:Grizzly Bears') === 0);
  H.cast('op2:Opt');
  check('seat op2 casts: one more each', H.ctr('me:Thundering Mightmare') === 2 && H.ctr('me:Grizzly Bears') === 2, [H.ctr('me:Thundering Mightmare'), H.ctr('me:Grizzly Bears')]);
  H.cast('me:Opt');
  check('WHO: its controller casting: no counter', H.ctr('me:Thundering Mightmare') === 2 && H.ctr('me:Grizzly Bears') === 2, [H.ctr('me:Thundering Mightmare'), H.ctr('me:Grizzly Bears')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Thundering Mightmare: unpaired, nothing', () => {
  const H = mk({ me: ['Thundering Mightmare', 'Grizzly Bears'], op: ['Opt'], op2: [] }, { ai: true, cards });
  const tm = H.put('me:Thundering Mightmare'); H.put('me:Grizzly Bears'); tm.pairedWith = null; H.G('me').dirty(); H.settle();
  H.cast('op:Opt');
  check('no pair: no counters', H.ctr('me:Thundering Mightmare') === 0 && H.ctr('me:Grizzly Bears') === 0, [H.ctr('me:Thundering Mightmare'), H.ctr('me:Grizzly Bears')]);
});
for (const n of [3, 7]) row(`Hunting Grounds with ${n} cards in the graveyard`, () => {
  const H = mk({ me: ['Hunting Grounds', 'Hill Giant', 'Grizzly Bears'], op: ['Opt', 'Hill Giant'], op2: ['Opt'] }, { ai: true, cards });
  H.put('me:Hunting Grounds');
  const g = H.G('me'); for (let i = 0; i < n; i++) g.move(g.you.library[0], 'graveyard');
  g.move(H.find('me:Hill Giant'), 'hand'); H.G('op').move(H.find('op:Hill Giant'), 'hand'); H.settle();
  H.cast('me:Grizzly Bears');
  check('WHO: its controller casting: nothing put', !g.bf.some(o => o.def.name === 'Hill Giant'), H.bf('me'));
  H.cast('op:Opt');
  if (n >= 7) check('threshold, an opponent casts: Hill Giant put from hand onto the battlefield', g.bf.some(o => o.def.name === 'Hill Giant') && !H.z('me', 'hand').includes('Hill Giant'), H.bf('me'));
  else check('no threshold: nothing put', !g.bf.some(o => o.def.name === 'Hill Giant'), H.bf('me'));
  check("WHO: seat op's Hill Giant stays in its hand", H.z('op', 'hand').includes('Hill Giant'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
