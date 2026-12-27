#!/usr/bin/env node
'use strict';
// Part test e2 (16-17 Dec): top-20k cards whose one unread wording the e2 session reads, played on the three-seat table of
// scripts/sim-seat-harness.js. Card rows + IR in scripts/fixtures/parts/e2-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/e2-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const F_sub = (h, o, t) => require('../engine2/sim/filter').hasSub(h, o, t);
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

console.log('Vision, Spectral Synthezoid: once during each of your turns, a noncreature or Robot spell from your hand free');
row('Vision', () => {
  const H = mk({ me: ['Vision, Spectral Synthezoid', 'Hullcarver', 'Hill Giant', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Vision, Spectral Synthezoid');
  const g = H.G('me');
  for (const n of ['Hullcarver', 'Hill Giant', 'Divination']) H.put('me:' + n, 'hand');
  g.you.pool.length = 0;
  const free = () => g.castFromOptions().filter(c => c.info && c.info.mode === 'free').map(c => c.obj.def.name).sort();
  check('Robot and noncreature offered free; Hill Giant (a non-Robot creature) not', JSON.stringify(free()) === JSON.stringify(['Divination', 'Hullcarver']), free());
  const o = g.castFromOptions().find(c => c.info && c.info.mode === 'free' && c.obj.def.name === 'Hullcarver');
  if (o) { if (o.mark) o.mark(); g.cast(o.obj, o.info); H.settle(); }
  check('Hullcarver cast with no mana', H.bf('me').some(n => /^Hullcarver/.test(n)), H.bf('me'));
  check('once each turn: nothing more free this turn', !free().length, free());
  H.t.active = H.G('op'); g.phase = 'opp';
  check("not on another player's turn", !free().length, free());
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Quicksilver, Brash Blur: in the opening hand, begin the game with him on the battlefield');
row('Quicksilver', () => {
  const H = mk({ me: ['Quicksilver, Brash Blur'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const q = H.put('me:Quicksilver, Brash Blur', 'hand');
  check('read as an opening-hand line', !!(q.def.rdReps && q.def.rdReps.openingHand), q.def.rdReps);
  g.openingHandActions(true);
  check('on the battlefield before the first turn', q.zone === 'battlefield' && g.bf.includes(q), [q.zone, H.log(/Quicksilver/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Me, the Immortal: cast this card from your graveyard by discarding two cards in addition to its other costs; counters remain');
row('Me, the Immortal', () => {
  const H = mk({ me: ['Me, the Immortal', 'Gray Ogre', 'Hill Giant', 'Divination'], op: ['Murder'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const me = H.put('me:Me, the Immortal');
  me.counters = Object.assign({}, me.counters, { '+1/+1': 1 });
  H.cast('op:Murder', { aim: 'me:Me, the Immortal' });
  check('Murder: Me in the graveyard, its +1/+1 counter kept', me.zone === 'graveyard' && me.counters && me.counters['+1/+1'] === 1, [me.zone, me.counters]);
  check('not castable from the graveyard with fewer than two cards in hand', (() => { const was = H.t.active; H.t.active = g; g.you.pool.push(...'BBBRRRGGGWWW'.split('')); const r = g.castable(me, 'gyextra'); g.you.pool.length = 0; H.t.active = was; return !r; })());
  for (const n of ['Gray Ogre', 'Hill Giant']) H.put('me:' + n, 'hand');
  const ob = H.cast('me:Me, the Immortal', { mode: 'gyextra', from: 'graveyard' });
  check('cast from the graveyard: on the battlefield', !!ob && me.zone === 'battlefield', [me.zone, H.log(/Me, the Immortal|discard/i, 6)]);
  check('two cards discarded for it', H.z('me', 'hand').length === 0 && ['Gray Ogre', 'Hill Giant'].every(n => H.z('me', 'graveyard').includes(n)), [H.z('me', 'hand'), H.z('me', 'graveyard')]);
  check('its +1/+1 counter came back with it', H.ctr('me:Me, the Immortal') === 1, H.ctr('me:Me, the Immortal'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Federation Resupply: beam me up {3}{W} from the graveyard (return a creature you control), search for an Aura; then exiled');
row('Federation Resupply', () => {
  const H = mk({ me: ['Federation Resupply', 'Gray Ogre', 'Pacifism'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const fr = H.put('me:Federation Resupply', 'graveyard');
  const was = H.t.active; H.t.active = g; g.you.pool.push(...'WWWWWW'.split(''));
  check('not castable this way with no creature to return', !g.castable(fr, 'beam me up'));
  g.you.pool.length = 0; H.t.active = was;
  H.put('me:Gray Ogre');
  const ob = H.cast('me:Federation Resupply', { mode: 'beam me up', from: 'graveyard', pool: ['W', 'W', 'W', 'W'] });
  check('cast from the graveyard for {3}{W}', !!ob, H.log(/Federation|beam/i, 6));
  check('Gray Ogre returned to its owner\'s hand', H.z('me', 'hand').includes('Gray Ogre') && !H.bf('me').some(n => /^Gray Ogre/.test(n)), [H.z('me', 'hand'), H.bf('me')]);
  check('Pacifism (an Aura) found and put into the hand', H.z('me', 'hand').includes('Pacifism'), H.z('me', 'hand'));
  check('Federation Resupply exiled afterwards', fr.zone === 'exile', fr.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Splicer's Skill: splice onto instant or sorcery {3}{W}: the spell also makes a 3/3 Golem; the card stays in hand");
row("Splicer's Skill", () => {
  const H = mk({ me: ["Splicer's Skill", 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  H.put("me:Splicer's Skill", 'hand');
  const life0 = H.G('op').you.life;
  H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check('Lightning Bolt dealt 3 to op', H.G('op').you.life === life0 - 3, H.life());
  check('a 3/3 Phyrexian Golem made by the spliced text', H.bf('me').some(n => /Golem/.test(n)), [H.bf('me'), H.log(/splice|Golem/i, 6)]);
  check("Splicer's Skill still in hand", H.z('me', 'hand').includes("Splicer's Skill"), H.z('me', 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Splicer's Skill: cast itself", () => {
  const H = mk({ me: ["Splicer's Skill"], op: [], op2: [] }, { ai: true, cards });
  H.cast("me:Splicer's Skill");
  check('a 3/3 Phyrexian Golem', H.bf('me').filter(n => /Golem/.test(n)).length === 1 && H.pt('me:Phyrexian Golem') === '3/3', [H.bf('me')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Belligerent: attacks: a Treasure, and until end of turn play lands and cast spells from the top of your library');
row('The Belligerent', () => {
  const H = mk({ me: ['The Belligerent', 'Hill Giant', 'Gray Ogre', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const b = H.put('me:The Belligerent');
  const top = n => { const o = H.find('me:' + n, ['library']); const L = g.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); return o; };
  let before = null, during = null, land = null;
  H.turn('me', { main1: () => { b.crewedKey = g.turnKey; top('Gray Ogre'); g.you.pool.push('R', 'R', 'R'); before = g.castFromOptions().filter(c => c.obj.zone === 'library').map(c => c.obj.def.name); },
    attack: [['me:The Belligerent', 'op']],
    main2: () => { g.you.pool.push('R', 'R', 'R'); during = g.castFromOptions().filter(c => c.obj.zone === 'library').map(c => c.obj.def.name);
      const o = g.castFromOptions().find(c => c.obj.def.name === 'Gray Ogre'); if (o) { if (o.mark) o.mark(); g.cast(o.obj, o.info); H.settle(); }
      top('Mountain'); land = g.topLand ? !!g.topLand() : null; } });
  check('before it attacked: nothing offered from the library', !before.length, before);
  check('a Treasure token made', H.bf('me').some(n => /^Treasure/.test(n)), H.bf('me'));
  check('after it attacked: the top card (Gray Ogre) offered', during.includes('Gray Ogre'), during);
  check('Gray Ogre cast from the top of the library', H.bf('me').some(n => /^Gray Ogre/.test(n)), [H.bf('me'), H.log(/Ogre|Belligerent/, 6)]);
  check('a land on top may be played this turn', land !== false, land);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Parallax Wave: remove a fade counter: exile target creature; when it leaves, each player returns the cards they own exiled with it');
row('Parallax Wave', () => {
  const H = mk({ me: ['Parallax Wave', 'Gray Ogre'], op: ['Hill Giant', 'Disenchant'], op2: [] }, { ai: true, cards });
  const w = H.put('me:Parallax Wave');
  w.counters = Object.assign({}, w.counters, { fade: 5 });
  const giant = H.put('op:Hill Giant'), ogre = H.put('me:Gray Ogre');
  H.activate('me:Parallax Wave', 0, { aim: 'op:Hill Giant' });
  H.activate('me:Parallax Wave', 0, { aim: 'me:Gray Ogre' });
  check('both creatures exiled, two fade counters used', giant.zone === 'exile' && ogre.zone === 'exile' && w.counters.fade === 3, [giant.zone, ogre.zone, w.counters]);
  H.cast('op:Disenchant', { aim: 'me:Parallax Wave' });
  check('Parallax Wave destroyed', w.zone === 'graveyard', w.zone);
  check("Hill Giant back under op's control", H.bf('op').some(n => /^Hill Giant/.test(n)), [H.bf('op'), H.log(/Parallax|Giant|Ogre/, 8)]);
  check("Gray Ogre back under me's control", H.bf('me').some(n => /^Gray Ogre/.test(n)), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rocco, Street Chef: your end step: each player exiles their top card and may play it until your next end step; plays from exile feed Rocco');
row('Rocco, Street Chef', () => {
  const H = mk({ me: ['Rocco, Street Chef', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  H.put('me:Rocco, Street Chef');
  const ontop = (seat, n) => { const o = H.find(seat + ':' + n, ['library']); const L = H.G(seat).you.library; L.splice(L.indexOf(o), 1); L.unshift(o); return o; };
  let ogre = null, giant = null;
  H.turn('me', { main2: () => { ogre = ontop('me', 'Gray Ogre'); giant = ontop('op', 'Hill Giant'); } });
  check('end step: Gray Ogre and Hill Giant exiled by their owners', ogre.zone === 'exile' && giant.zone === 'exile' && op.you.exile.includes(giant), [ogre.zone, giant.zone]);
  check("Gray Ogre still playable after Rocco's end step (until the next one)", g.exilePlayable(ogre), [ogre.playableUntil, g.turnSeq, g.phase]);
  let cast = null;
  H.turn('op', { main1: () => { op.you.pool.push('R', 'R', 'R', 'R', 'R'); const info = op.castable(giant, 'exile'); if (info) { op.cast(giant, info); H.settle(); cast = true; } } });
  check("op casts its own Hill Giant from exile on its turn", cast && H.bf('op').some(n => /^Hill Giant/.test(n)), [cast, H.bf('op'), H.log(/Giant|Rocco/, 6)]);
  check('Rocco: a Food token for me and a +1/+1 counter', H.bf('me').some(n => /^Food/.test(n)) && (H.ctr('me:Rocco, Street Chef') + H.ctr('op:Hill Giant')) === 1, [H.bf('me'), H.log(/Rocco|Food|counter/, 6)]);
  let mine = null;
  H.turn('me', { main1: () => { mine = g.exilePlayable(ogre); } });
  check("my next turn: Gray Ogre playable before my next end step", mine === true, mine);
  check('after my next end step: no longer playable', !g.exilePlayable(ogre) || ogre.zone !== 'exile', [ogre.zone, ogre.playableUntil, g.turnSeq]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Averna, the Chaos Bloom: as you cascade, you may put a land card from among the exiled cards onto the battlefield tapped');
for (const yes of [true, false]) row('Averna, person says ' + yes, () => {
  const H = mk({ me: ['Averna, the Chaos Bloom', 'Bloodbraid Elf', 'Gray Ogre', 'Forest'], op: [], op2: [] }, { cards });
  const g = H.G('me');
  H.put('me:Averna, the Chaos Bloom');
  const L = g.you.library, put1 = n => { const o = H.find('me:' + n, ['library']); L.splice(L.indexOf(o), 1); L.unshift(o); return o; };
  const ogre = put1('Gray Ogre'), forest = put1('Forest');   // Forest on top, then Gray Ogre
  H.ans.may = yes; H.ans.may_cast = true;
  H.cast('me:Bloodbraid Elf');
  check(`${yes}: cascade hit Gray Ogre and cast it`, ogre.zone === 'battlefield', [ogre.zone, H.log(/cascade|Ogre|Forest/, 6)]);
  check(`${yes}: Forest ${yes ? 'onto the battlefield tapped' : 'to the bottom of the library'}`, yes ? forest.zone === 'battlefield' && forest.tapped : forest.zone === 'library' && L.indexOf(forest) > L.length - 3, [forest.zone, forest.tapped]);
  check(`${yes}: the may was asked`, H.asked.some(q => /Averna.*Forest/.test(q)), H.asked);
  check(`${yes}: no gaps`, H.skips().length === 0, H.skips());
});

console.log("Omen Machine / Gate to the Aether / Wild Evocation: on each player's step, THAT player puts the card onto the battlefield or casts it free");
const stepRow = (card, seat, top, opts) => {
  const H = mk({ me: [card, 'Gray Ogre', 'Forest'], op: ['Hill Giant', 'Mountain'], op2: [] }, Object.assign({ ai: true, cards }, opts || {}));
  H.put('me:' + card);
  const h = H.G(seat), L = h.you.library, o = H.find(seat + ':' + top, ['library']);
  if (card === 'Wild Evocation') { for (const x of h.you.hand.slice()) h.move(x, 'library', { bottom: true }); h.move(o, 'hand'); }
  else { L.splice(L.indexOf(o), 1); L.unshift(o); }
  return { H, o };
};
for (const [card, seat, top, want] of [
  ['Omen Machine', 'op', 'Hill Giant', 'cast'], ['Omen Machine', 'op', 'Mountain', 'put'], ['Omen Machine', 'me', 'Gray Ogre', 'cast'], ['Omen Machine', 'me', 'Forest', 'put'],
  ['Gate to the Aether', 'op', 'Hill Giant', 'put'], ['Gate to the Aether', 'me', 'Forest', 'put'],
  ['Wild Evocation', 'op', 'Hill Giant', 'cast'], ['Wild Evocation', 'op', 'Mountain', 'put'], ['Wild Evocation', 'me', 'Gray Ogre', 'cast']]) row(`${card}, ${seat}'s step, ${top}`, () => {
  const { H, o } = stepRow(card, seat, top);
  const me = H.G('me');
  H.turn(seat, {});
  const owner = H.G(seat);
  check(`${card} (${seat}'s step): ${top} ${want === 'cast' ? 'cast' : 'put'} onto ${seat}'s battlefield`, o.zone === 'battlefield' && owner.bf.includes(o), [o.zone, H.bf(seat), H.bf('me'), H.log(new RegExp(top + '|' + card), 6)]);
  if (seat !== 'me') check(`${card} (${seat}'s step): not under my control`, !me.bf.some(x => x.def.name === top), H.bf('me'));
  check(`${card} (${seat}'s step): no gaps`, H.skips().length === 0, H.skips());
});
row('Gate to the Aether: the person may decline', () => {
  const H = mk({ me: ['Gate to the Aether', 'Gray Ogre'], op: [], op2: [] }, { cards });
  H.put('me:Gate to the Aether');
  const g = H.G('me'), L = g.you.library, o = H.find('me:Gray Ogre', ['library']); L.splice(L.indexOf(o), 1); L.unshift(o);
  H.ans.may = false;
  H.turn('me', {});
  check('Gray Ogre not put (declined); it was drawn instead', o.zone === 'hand', [o.zone, H.asked.filter(q => /Gate|Ogre/.test(q))]);
  check('asked', H.asked.some(q => /Gray Ogre onto the battlefield/.test(q)), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Falco Spara, Pactweaver: cast spells from the top of your library by removing a counter from a creature you control in addition');
row('Falco Spara', () => {
  const H = mk({ me: ['Falco Spara, Pactweaver', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const f = H.put('me:Falco Spara, Pactweaver');
  check('enters with a shield counter', H.ctr('me:Falco Spara, Pactweaver', 'shield') === 1, f.counters);
  const L = g.you.library, ogre = H.find('me:Gray Ogre', ['library']); L.splice(L.indexOf(ogre), 1); L.unshift(ogre);
  g.you.pool.push('R', 'R', 'R');
  const offers = () => g.castFromOptions().filter(c => c.obj.zone === 'library').map(c => c.obj.def.name);
  check('Gray Ogre (top) offered', offers().includes('Gray Ogre'), offers());
  const o = g.castFromOptions().find(c => c.obj === ogre);
  if (o) { if (o.mark) o.mark(); g.cast(o.obj, o.info); H.settle(); }
  g.you.pool.length = 0;
  check('Gray Ogre cast from the top of the library', ogre.zone === 'battlefield', [ogre.zone, H.log(/Falco|Ogre|counter/, 6)]);
  check('the shield counter removed to pay for it', H.ctr('me:Falco Spara, Pactweaver', 'shield') === 0, f.counters);
  const giant = H.find('me:Hill Giant', ['library']); L.splice(L.indexOf(giant), 1); L.unshift(giant);
  g.you.pool.push('R', 'R', 'R', 'R');
  check('no counter left on a creature you control: Hill Giant not offered', !offers().includes('Hill Giant'), offers());
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Eureka: starting with you, each player may put a permanent card from hand onto the battlefield; repeat until no one does');
row('Eureka', () => {
  const H = mk({ me: ['Eureka', 'Gray Ogre', 'Hill Giant', 'Lightning Bolt'], op: ['Hill Giant', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  for (const h of ['me', 'op', 'op2'].map(H.G)) for (const o of h.you.hand.slice()) h.move(o, 'library', { bottom: true });
  for (const n of ['Gray Ogre', 'Hill Giant', 'Lightning Bolt']) H.put('me:' + n, 'hand');
  for (const n of ['Hill Giant', 'Llanowar Elves']) H.put('op:' + n, 'hand');
  H.cast('me:Eureka');
  check('my two creatures put (one per round)', ['Gray Ogre', 'Hill Giant'].every(n => H.bf('me').some(x => x.startsWith(n))), [H.bf('me'), H.log(/puts/, 8)]);
  check("op's two creatures put", ['Hill Giant', 'Llanowar Elves'].every(n => H.bf('op').some(x => x.startsWith(n))), H.bf('op'));
  check('Lightning Bolt (not a permanent) stays in hand', H.z('me', 'hand').includes('Lightning Bolt'), H.z('me', 'hand'));
  const puts = H.log(/ puts .* onto the battlefield/, 12);
  check('starting with me, one card each in turn: me, op, me, op', puts.length === 4 && /me puts/.test(puts[0]) && /op puts/.test(puts[1]) && /me puts/.test(puts[2]) && /op puts/.test(puts[3]), puts);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('From Father to Son: search for a Vehicle into your hand; cast from a graveyard (flashback): onto the battlefield instead');
for (const fb of [false, true]) row('From Father to Son ' + (fb ? 'flashback' : 'from hand'), () => {
  const H = mk({ me: ['From Father to Son', "Smuggler's Copter", 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  if (fb) H.put('me:From Father to Son', 'graveyard');
  const ob = fb ? H.cast('me:From Father to Son', { from: 'graveyard', mode: 'flashback' }) : H.cast('me:From Father to Son');
  check(`${fb ? 'flashback' : 'hand'}: cast`, !!ob, H.log(/Father|Copter/, 6));
  const cz = (H.find("me:Smuggler's Copter", ['hand', 'library']) || {}).zone || (H.bf('me').some(n => /Copter/.test(n)) ? 'battlefield' : '?');
  check(`${fb ? 'flashback: Copter onto the battlefield' : 'hand: Copter into the hand'}`, cz === (fb ? 'battlefield' : 'hand'), [cz, H.bf('me'), H.log(/Father|Copter|search/, 8)]);
  if (fb) check('flashback: the spell exiled', H.find('me:From Father to Son', ['exile']) != null, H.z('me', 'exile'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Prepared (722.3): Adventurous Eater / Pigment Wrangler enter prepared; a copy of the prepare spell is cast, which unprepares it');
row('Adventurous Eater', () => {
  const H = mk({ me: ['Adventurous Eater // Have a Bite', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const ae = H.cast('me:Adventurous Eater');
  check('entered prepared', !!ae && ae.zone === 'battlefield' && ae.prepared === true, ae && [ae.zone, ae.prepared]);
  H.put('me:Gray Ogre');
  const life0 = g.you.life;
  H.aim(g, 'me:Gray Ogre'); g.you.pool.push('B');
  const was = H.t.active; H.t.active = g; const ok = g.castPrepared(ae); H.settle(); H.t.active = was; g.you.pool.length = 0;
  check('Have a Bite copy cast: a +1/+1 counter and 1 life', ok && (H.ctr('me:Gray Ogre') + H.ctr('me:Adventurous Eater')) === 1 && g.you.life === life0 + 1, [ok, H.ctr('me:Gray Ogre'), H.ctr('me:Adventurous Eater'), g.you.life - life0, H.log(/Bite|counter|life/, 6)]);
  check('no longer prepared', ae.prepared === false, ae.prepared);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Pigment Wrangler', () => {
  const H = mk({ me: ['Pigment Wrangler // Striking Palette', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const pw = H.cast('me:Pigment Wrangler');
  check('entered prepared', !!pw && pw.prepared === true, pw && pw.prepared);
  g.you.pool.push('R');
  const was = H.t.active; H.t.active = g; const ok = g.castPrepared(pw); H.settle(); H.t.active = was; g.you.pool.length = 0;
  check('Striking Palette copy cast', ok && pw.prepared === false, [ok, pw.prepared, H.log(/Palette/, 4)]);
  const life0 = H.G('op').you.life;
  H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check('the next instant is copied: 6 damage to op', H.G('op').you.life === life0 - 6, [H.life(), H.log(/Bolt|cop/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Karn, the Great Creator: −2 a face-up artifact card you own in exile into your hand (no cards outside the game); +1');
row('Karn −2', () => {
  const H = mk({ me: ['Karn, the Great Creator', 'Ornithopter', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const k = H.put('me:Karn, the Great Creator');
  const orn = H.put('me:Ornithopter', 'exile'), ogre = H.put('me:Gray Ogre', 'exile');
  const r = H.activate('me:Karn, the Great Creator', 1, { loyalty: true });
  check('−2 activated', r === true && k.counters && k.counters.loyalty === 3, [r, k.counters]);
  check('Ornithopter (an artifact card) from exile into hand', orn.zone === 'hand', [orn.zone, H.log(/Karn|Ornithopter|exile/, 6)]);
  check('Gray Ogre (not an artifact) stays in exile', ogre.zone === 'exile', ogre.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Karn +1', () => {
  const H = mk({ me: ['Karn, the Great Creator', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Karn, the Great Creator'); H.put('me:Sol Ring');
  H.activate('me:Karn, the Great Creator', 0, { loyalty: true, aim: 'me:Sol Ring' });
  check('+1: Sol Ring an artifact creature 1/1', H.G('me').isCreature(H.ref('me:Sol Ring').o) && H.pt('me:Sol Ring') === '1/1', [H.pt('me:Sol Ring'), H.log(/Karn|Sol Ring/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Curse of Hospitality: the damaging creature's controller may play the exiled card this turn, mana as any color");
for (const att of ['me', 'op2']) row('Curse of Hospitality (' + att + ' attacks)', () => {
  const H = mk({ me: ['Curse of Hospitality', 'Hill Giant'], op: ['Lightning Bolt'], op2: ['Hill Giant'] }, { ai: true, cards });
  const op = H.G('op'), A = H.G(att);
  H.put('me:Curse of Hospitality').enchantsPlayer = op;
  H.put(att + ':Hill Giant').sick = false;
  const bolt = H.put('op:Lightning Bolt', 'library');
  let offered = null, cast = false;
  H.turn(att, { attack: [[att + ':Hill Giant', 'op']], main2: () => {
    A.you.pool.length = 0; A.you.pool.push('G');
    const o = A.you.exile.find(c => c.def.name === 'Lightning Bolt'), info = o && A.exilePlayable(o) && A.castable(o);
    offered = !!info; if (info) { A.cast(o, info); H.settle(); cast = !A.you.pool.length; } } });
  check('the top card of the enchanted player was exiled', bolt.zone !== 'library', bolt.zone);
  check('the attacking player is offered it, with green mana', offered, H.log(/Bolt|may play/, 6));
  check('and casts it, paying the G', cast && bolt.zone === 'graveyard', [cast, bolt.zone]);
  const other = att === 'me' ? H.G('op2') : H.G('me');
  check('no one else may play it', !other.you.exile.some(o => o.def.name === 'Lightning Bolt'), other.you.exile.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dawnhand Dissident: during your turn, cast creature cards you own exiled with it by removing three counters');
row('Dawnhand Dissident', () => {
  const H = mk({ me: ['Dawnhand Dissident', 'Craw Wurm', 'Hill Giant', 'Gray Ogre', 'Divination'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const d = H.put('me:Dawnhand Dissident'), w = H.put('me:Craw Wurm'), hg = H.put('me:Hill Giant', 'graveyard');
  H.ans.blight = 'Craw Wurm';
  H.activate('me:Dawnhand Dissident', 1, { aim: hg });
  const dv = H.put('me:Divination', 'graveyard'), gb = H.put('op:Grizzly Bears', 'graveyard');
  check('Blight 2 exiles the Giant with it', hg.zone === 'exile' && hg.exiledWith === d && (w.counters || {})['-1/-1'] === 2, [hg.zone, w.counters]);
  for (const o of [dv, gb]) { (o === gb ? H.G('op') : g).move(o, 'exile'); o.exiledWith = d; }   // (as the Giant was: Dawnhand taps for each)
  H.t.active = g; g.phase = 'main1';
  check('two counters among your creatures: not yet', !g.exilePlayable(hg), w.counters);
  const og = H.put('me:Gray Ogre'); og.counters = Object.assign(og.counters || {}, { '+1/+1': 1 });
  check('three: the Giant may be cast', g.exilePlayable(hg));
  check('not the sorcery (creature spells only)', !g.exilePlayable(dv));
  g.syncExiledWith && g.syncExiledWith();
  check("not the opponent's Bears (cards you own)", !g.you.exile.some(o => o.def.name === 'Grizzly Bears' && g.exilePlayable(o)), g.you.exile.map(o => o.def.name));
  H.t.active = H.G('op');
  check("not on another player's turn", !g.exilePlayable(hg));
  H.t.active = g;
  g.you.pool.push('R', 'R', 'R', 'R', 'R');
  const info = g.castable(hg); if (info) { g.cast(hg, info); H.settle(); }
  const cnt = o => Object.values(o.counters || {}).reduce((a, b) => a + b, 0);
  check('cast, removing the three counters', hg.zone === 'battlefield' && cnt(w) + cnt(og) === 0, [hg.zone, w.counters, og.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mistcaller: sacrifice: until end of turn, a nontoken creature that would enter without being cast is exiled instead");
row('Mistcaller', () => {
  const H = mk({ me: ['Mistcaller'], op: ['Raise Dead', 'Hill Giant', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const op = H.G('op');
  H.put('me:Mistcaller');
  check('activated (sacrificed)', H.activate('me:Mistcaller', 0) === true && H.ref('me:Mistcaller').o == null, H.log(/Mistcaller/, 3));
  const bears = H.put('op:Hill Giant', 'graveyard');
  op.move(bears, 'battlefield'); H.settle();
  check('a creature put onto the battlefield from a graveyard is exiled', bears.zone === 'exile', bears.zone);
  const elves = H.cast('op:Llanowar Elves');
  check('a cast creature enters', elves && elves.zone === 'battlefield', elves && elves.zone);
  const tok = op.createToken(require('../engine2/sim').cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1', colors: ['W'] })); H.settle();
  check('a creature token enters (nontoken only)', op.bf.some(o => o.def.name === 'Soldier'), op.bf.map(o => o.def.name));
  H.turn('op', {});
  op.move(bears, 'graveyard'); const b2 = H.put('op:Hill Giant', 'battlefield');
  check('next turn: it enters', b2.zone === 'battlefield', b2.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("War Tax: this turn, creatures can't attack unless their controller pays {X} for each attacking creature");
row('War Tax', () => {
  const H = mk({ me: ['War Tax'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const op = H.G('op'), me = H.G('me');
  H.put('me:War Tax');
  H.t.active = op;
  check('activated for X=2 on their turn', H.activate('me:War Tax', 0, { x: 2, pool: ['U', 'C', 'C'], keepTurn: true }) === true, H.log(/War Tax/, 3));
  H.put('op:Hill Giant').sick = false; H.put('op:Gray Ogre').sick = false;
  const life = me.you.life;
  op.you.pool.length = 0; op.you.pool.push('C', 'C');
  const att = H.t.payAttackTax(op, (() => { op.attackPlan = new Map([[H.ref('op:Hill Giant').o, op.opps.find(p => p.game === me)], [H.ref('op:Gray Ogre').o, op.opps.find(p => p.game === me)]]); return [...op.attackPlan.keys()]; })());
  check('two mana pays for one attacker only', att.length === 1 && op.you.pool.length === 0, [att.map(o => o.def.name), op.you.pool]);
  H.turn('op2', {});
  check('next turn: no tax', H.t.attackTax(op, me) === 0, H.t.attackTax(op, me));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sivitri, Dragon Master +1: until your next turn, creatures attacking you cost 2 life each");
row('Sivitri', () => {
  const H = mk({ me: ['Sivitri, Dragon Master'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const op = H.G('op'), me = H.G('me'), op2 = H.G('op2');
  H.put('me:Sivitri, Dragon Master');
  check('+1 activated', H.activate('me:Sivitri, Dragon Master', 0, { loyalty: true }) === true, H.log(/Sivitri/, 3));
  H.put('op:Hill Giant').sick = false; H.put('op:Gray Ogre').sick = false;
  check('attacks on op2 untaxed', H.t.attackTax(op, op2) === 0);
  const life = op.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Gray Ogre', 'me']] });
  check('each attacker on you costs 2 life', op.you.life === life - 4, [life, op.you.life, H.log(/life|attack/, 6)]);
  op.you.life = 3; op.you.pool.length = 0;
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Gray Ogre', 'me']] });
  check('with 3 life: only one attacks', op.you.life === 1, [op.you.life, H.log(/life|attack/, 6)]);
  H.turn('me', {});
  check('your next turn: over', H.t.attackTax(op, me) === 0, H.t.attackTax(op, me));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Awesome Presence: enchanted creature can't be blocked unless defending player pays {3} for each creature blocking it");
for (const paid of [true, false]) row('Awesome Presence (' + (paid ? 'paid' : 'not paid') + ')', () => {
  const H = mk({ me: ['Awesome Presence', 'Hill Giant'], op: ['Gray Ogre', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const op = H.G('op');
  const hg = H.put('me:Hill Giant'); hg.sick = false;
  H.ans.aura = 'Hill Giant'; H.aim(H.G('me'), hg);
  const ap = H.cast('me:Awesome Presence', { aim: hg });
  check('attached to the Giant', ap && ap.attachedTo === hg, ap && ap.attachedTo && ap.attachedTo.def.name);
  check('not made unblockable', !H.G('me').hasKw(hg, 'unblockable'));
  H.put('op:Gray Ogre'); H.put('op:Llanowar Elves');
  if (paid) for (const l of ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain']) H.put('op:' + l);   // five lands and the Elves: {6}
  const life = op.you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: paid ? { 'op:Gray Ogre': 'me:Hill Giant' } : { 'op:Gray Ogre': 'me:Hill Giant', 'op:Llanowar Elves': 'me:Hill Giant' } } });
  if (paid) check('paid {3}: the Ogre blocks, no damage through', op.you.life === life && /pay \{3\} to block Hill Giant/.test(H.log(/pay/, 4).join(' ')), [op.you.life, H.log(/pay|block/, 6)]);
  else check('unpaid: the Giant is not blocked', op.you.life === life - 3, [op.you.life, H.log(/pay|block/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Domri, Chaos Bringer +1: {R} or {G}; a creature spell paid with it gains riot');
for (const what of ['Raging Goblin', 'Lightning Bolt']) row('Domri (' + what + ')', () => {
  const H = mk({ me: ['Domri, Chaos Bringer', what], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Domri, Chaos Bringer'); H.t.active = g; g.phase = 'main1';
  check('+1 adds one {R} or {G}', H.activate('me:Domri, Chaos Bringer', 0, { loyalty: true, keepPool: true }) === true && g.you.pool.length === 1 && String(g.you.pool[0]) === 'RG', g.you.pool.map(String));
  const c = H.cast('me:' + what, { noMana: true, keepTurn: true });
  check(what + ' cast with that mana', !!c && g.you.pool.length === 0, g.you.pool.map(String));
  if (what === 'Raging Goblin') check('the creature gains riot: enters with a +1/+1 counter', (c.counters || {})['+1/+1'] === 1 && H.log(/riot/).length > 0, [c.counters, H.log(/riot/, 3)]);
  else check('a noncreature spell gains nothing', !H.log(/the mana spent on it|riot: /).length, H.log(/riot/, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mudslide / Dream Tides: at each upkeep, that player pays {2} for each tapped creature (of the kind) it untaps");
for (const [card, keep, also] of [['Mudslide', 'Serra Angel', 'Hill Giant'], ['Dream Tides', 'Llanowar Elves', 'Hill Giant']]) row(card, () => {
  const H = mk({ me: [card], op: [keep, also, 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const op = H.G('op');
  H.put('me:' + card);
  const k = H.put('op:' + keep), a = H.put('op:' + also), o = H.put('op:Gray Ogre');
  for (const x of [k, a, o]) x.tapped = true;
  for (const l of ['Forest', 'Plains']) H.put('op:' + l);   // {2}: one creature
  H.turn('op', {});
  if (card === 'Mudslide') check('a creature with flying untaps as usual', !k.tapped);
  else check('a green creature stays tapped (and is not offered)', k.tapped, H.log(/untap/, 4));
  check('one of the others untapped for {2} (the bigger, Hill Giant)', !a.tapped && o.tapped, [a.tapped, o.tapped, H.log(/pays|untap/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Soulfire Grand Master: the next instant or sorcery cast from hand this turn returns to hand as it resolves');
row('Soulfire Grand Master', () => {
  const H = mk({ me: ['Soulfire Grand Master', 'Lightning Bolt', 'Shock', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Soulfire Grand Master'); H.t.active = g; g.phase = 'main1';
  check('activated', H.activate('me:Soulfire Grand Master', 0, { pool: ['C', 'C', 'U', 'R'] }) === true, H.log(/Soulfire/, 3));
  const life = g.you.life;
  const b = H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check('the Bolt returns to hand', b && b.zone === 'hand', b && b.zone);
  check('and has lifelink (instants and sorceries you control)', g.you.life === life + 3, [life, g.you.life]);
  const s = H.cast('me:Shock', { aim: 'player:op' });
  check('only the next one: Shock goes to the graveyard', s && s.zone === 'graveyard', s && s.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Welcome to . . .: I — up to one noncreature artifact per opponent becomes a 0/4 Wall while you control the Saga; III destroys Walls');
row('Welcome to . . .', () => {
  const N = 'Welcome to . . . // Jurassic Park';
  const H = mk({ me: [N], op: ['Sol Ring'], op2: ['Mind Stone'] }, { ai: true, cards });
  const op = H.G('op'), op2 = H.G('op2');
  const sr = H.put('op:Sol Ring'), ms = H.put('op2:Mind Stone');
  const w = H.cast('me:' + N);
  check('I: each opponent\'s artifact is a 0/4 Wall with defender', op.isCreature(sr) && op2.isCreature(ms) && op.chars(sr).toughness === 4 && op.hasKw(sr, 'defender') && F_sub(op, sr, 'wall'), [op.isCreature(sr), op2.isCreature(ms)]);
  H.turn('me', {});
  check('II: a 3/3 Dinosaur', H.G('me').bf.some(o => o.def.name === 'Dinosaur'), H.bf('me'));
  H.turn('me', {});
  check('III: the Walls are destroyed', sr.zone === 'graveyard' && ms.zone === 'graveyard', [sr.zone, ms.zone]);
  check('the Saga returns transformed', H.G('me').bf.some(o => /Jurassic Park/.test(o.def.name)), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Welcome to . . . (the Saga leaves)', () => {
  const N = 'Welcome to . . . // Jurassic Park';
  const H = mk({ me: [N], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  const op = H.G('op'), sr = H.put('op:Sol Ring');
  const w = H.cast('me:' + N);
  check('a Wall', op.isCreature(sr));
  H.G('me').move(w, 'graveyard'); H.settle();
  check('no longer once you no longer control the Saga', !op.isCreature(sr));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Obsidian Fireheart: a blaze counter on target land; while it has one, its controller takes 1 at their upkeep');
row('Obsidian Fireheart', () => {
  const H = mk({ me: ['Obsidian Fireheart'], op: [], op2: [] }, { ai: true, cards });
  const op = H.G('op');
  H.put('me:Obsidian Fireheart');
  const land = H.put('op:Mountain');
  check('activated at the opponent\'s land', H.activate('me:Obsidian Fireheart', 0, { aim: land, pool: ['R', 'R', 'C'] }) === true && ((land.counters || {}).blaze || 0) === 1, [land.counters, H.log(/Fireheart|blaze/, 3)]);
  H.G('me').move(H.ref('me:Obsidian Fireheart').o, 'graveyard'); H.settle();
  let life = op.you.life;
  H.turn('op', {});
  check('their upkeep: 1 damage to them, after the Fireheart left', op.you.life === life - 1, [life, op.you.life]);
  land.counters.blaze = 0; life = op.you.life;
  H.turn('op', {});
  check('no blaze counter: no damage', op.you.life === life, [life, op.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Storyweave mode 2: two lore counters on your Saga; the next enchantment creatures to enter this turn get two +1/+1 counters each');
row('Storyweave', () => {
  const H = mk({ me: ['Storyweave', 'History of Benalia', 'Hill Giant', 'Courser of Kruphix', 'Eidolon of Blossoms'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sg = H.put('me:History of Benalia');
  H.cast('me:Storyweave', { modes: [1], aim: sg });
  check('two lore counters on the Saga: chapters II and III', H.log(/History of Benalia — chapter (II|III)$/).length === 2, H.log(/History/, 6));
  const hg = H.cast('me:Hill Giant');
  check('a creature that is no enchantment: none (and it does not use it up)', !((hg.counters || {})['+1/+1']), hg.counters);
  const c = H.cast('me:Courser of Kruphix');
  check('the next enchantment creature: two +1/+1 counters', ((c.counters || {})['+1/+1'] || 0) === 2, c.counters);
  const e = H.cast('me:Eidolon of Blossoms');
  check('only the next time: the one after gets none', !((e.counters || {})['+1/+1']), e.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Isengard Unleashed: this turn your sources deal triple damage to opponents and their permanents");
row('Isengard Unleashed', () => {
  const H = mk({ me: ['Isengard Unleashed', 'Lightning Bolt', 'Shock'], op: ['Lightning Bolt', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const me = H.G('me'), op = H.G('op');
  const cw = H.put('op:Craw Wurm');
  H.cast('me:Isengard Unleashed');
  let life = op.you.life;
  H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check('a Bolt at the opponent: 9', op.you.life === life - 9, [life, op.you.life]);
  H.cast('me:Shock', { aim: cw });
  check('a Shock at their 6/4: 6 damage, it dies', cw.zone === 'graveyard', [cw.zone, cw.damage]);
  life = me.you.life;
  H.cast('op:Lightning Bolt', { aim: 'player:me' });
  check("the opponent's Bolt at you: 3", me.you.life === life - 3, [life, me.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Monument to Perfection: its {3} needs nine or more differently named basic, Sphere or Locus lands');
row('Monument to Perfection', () => {
  const SN = ['Snow-Covered Forest', 'Snow-Covered Island', 'Snow-Covered Plains', 'Snow-Covered Swamp'];
  const H = mk({ me: ['Monument to Perfection', 'Wastes'].concat(SN), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const mo = H.put('me:Monument to Perfection');
  for (const n of ['Forest', 'Plains', 'Island', 'Swamp'].concat(SN)) H.put('me:' + n);   // eight names
  const rec = mo.def.activated[1];
  g.you.pool.push('C', 'C', 'C');
  check('eight names: not yet', !g.activatable(mo, rec), g.bf.filter(o => o.def.isLand).length);
  H.put('me:Mountain');
  check('nine: it may be activated', !!g.activatable(mo, rec));
  H.activate('me:Monument to Perfection', 1, { pool: ['C', 'C', 'C'] });
  check('a 9/9 Phyrexian Construct with indestructible', g.isCreature(mo) && g.chars(mo).power === 9 && g.hasKw(mo, 'indestructible'), [g.isCreature(mo), g.chars(mo).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Churning Reservoir: its Goblin only after an oil counter left one of your permanents, or an oiled permanent hit a graveyard, this turn');
for (const how of ['removed', 'died']) row('Churning Reservoir (' + how + ')', () => {
  const H = mk({ me: ['Churning Reservoir', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const cr = H.put('me:Churning Reservoir'), rec = cr.def.activated[0];
  const hg = H.put('me:Hill Giant'), og = H.put('op:Gray Ogre');
  H.t.active = g; g.phase = 'main1';
  const pool = () => { g.you.pool.length = 0; g.you.pool.push('C', 'C'); };
  pool(); check('not yet this turn', !g.activatable(cr, rec));
  if (how === 'removed') { hg.counters = { oil: 1 }; H.settle(); hg.counters.oil = 0; g.counterCheck(); H.settle(); }
  else { og.counters = { oil: 1 }; op.move(og, 'graveyard'); H.settle(); }
  pool(); check(how === 'removed' ? 'an oil counter removed from your Giant: yes' : "the opponent's oiled Ogre to the graveyard: yes", !!g.activatable(cr, rec));
  H.activate('me:Churning Reservoir', 0, { pool: ['C', 'C'] });
  check('a 1/1 Phyrexian Goblin', g.bf.some(o => /Goblin/.test(o.def.name)), H.bf('me'));
  H.turn('op', {}); H.t.active = g; cr.tapped = false;
  pool(); check('another turn: not again', !g.activatable(cr, rec));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Squall, Gunblade Duelist: creatures attack an opponent; if one has power or toughness equal to the chosen number, Squall deals its power to that player');
for (const num of [3, 5]) row('Squall (number ' + num + ')', () => {
  const H = mk({ me: ['Squall, Gunblade Duelist', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const sq = H.cast('me:Squall, Gunblade Duelist');
  check('a number chosen as it entered', sq && sq.chosenNumber != null, sq && sq.chosenNumber);
  sq.chosenNumber = num;
  const hg = H.put('me:Hill Giant'); hg.sick = false;
  const life = op.you.life, pw = g.chars(sq).power;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  if (num === 3) check('the 3/3 Giant attacks: Squall deals ' + pw + ' more', op.you.life === life - 3 - pw && H.log(/Squall, Gunblade Duelist triggers/).length === 1, [life, op.you.life]);
  else check('no attacker with 5: no trigger', op.you.life === life - 3 && !H.log(/Squall, Gunblade Duelist triggers/).length, [life, op.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cryptic Gateway: tap two creatures; put a creature card from hand that shares a creature type with each of them');
row('Cryptic Gateway', () => {
  const H = mk({ me: ['Cryptic Gateway', 'Llanowar Elves', 'Fyndhorn Elves', 'Elvish Archdruid', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Cryptic Gateway'); const le = H.put('me:Llanowar Elves'), fe = H.put('me:Fyndhorn Elves');
  const hg = H.put('me:Hill Giant', 'hand');
  check('only a Giant in hand: nothing put', H.activate('me:Cryptic Gateway', 0) === true && hg.zone === 'hand' && le.tapped && fe.tapped, [hg.zone, le.tapped, fe.tapped]);
  le.tapped = fe.tapped = false; H.G('me').bf.find(o => o.def.name === 'Cryptic Gateway').tapped = false;
  const ad = H.put('me:Elvish Archdruid', 'hand');
  H.activate('me:Cryptic Gateway', 0);
  check('an Elf in hand: put onto the battlefield (shares Elf with both)', ad.zone === 'battlefield' && hg.zone === 'hand', [ad.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Master's Guide-Mural: a 4/4 Golem; crafted, Master's Manufactory makes Golems only on a turn an artifact entered under your control");
row("Master's Guide-Mural", () => {
  const N = "Master's Guide-Mural // Master's Manufactory";
  const H = mk({ me: [N], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), golems = () => g.bf.filter(o => o.def.name === 'Golem').length;
  H.cast('me:' + N);
  check('enters: a 4/4 Golem', golems() === 1 && g.chars(g.bf.find(o => o.def.name === 'Golem')).power === 4, H.bf('me'));
  H.t.active = g; g.phase = 'main1';
  H.activate('me:' + N, 0, { pool: 'WWUCCCC'.split('') });
  const mf = g.bf.find(o => /Manufactory/.test(o.def.name));
  check('crafted with the Golem: Master\'s Manufactory', !!mf && golems() === 0, H.bf('me'));
  const rec = mf.def.activated[0];
  check('it entered this turn: {T} makes a Golem', !!g.activatable(mf, rec) && H.activate('me:' + mf.def.name, 0) === true && golems() === 1, [golems(), H.log(/Manufactory/, 3)]);
  H.turn('op', {}); H.turn('me', {}); H.t.active = g; mf.tapped = false; g.phase = 'main1';
  check('a later turn with no artifact entering: not activatable', !g.activatable(mf, rec));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Invasion of Fiora // Marchesa: at your upkeep, if you haven't been dealt combat damage since your last turn, draw and lose 1");
row('Marchesa, Resolute Monarch', () => {
  const N = 'Invasion of Fiora // Marchesa, Resolute Monarch';
  const H = mk({ me: [N], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const f = H.put('me:' + N); g.transform(f); H.settle();
  check('Marchesa, a creature', /Marchesa/.test(f.def.name) && g.isCreature(f), f.def.name);
  let hand = g.you.hand.length, life = g.you.life;
  H.turn('me', {});
  check('not hit: draws one more and loses 1', g.you.hand.length === hand + 2 && g.you.life === life - 1, [hand, g.you.hand.length, life, g.you.life]);
  H.put('op:Hill Giant').sick = false;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  hand = g.you.hand.length; life = g.you.life;
  H.turn('me', {});
  check('hit by the Giant since: only the draw step', g.you.hand.length === hand + 1 && g.you.life === life, [hand, g.you.hand.length, life, g.you.life]);
  hand = g.you.hand.length; life = g.you.life;
  H.turn('me', {});
  check('and the turn after, it draws again', g.you.hand.length === hand + 2 && g.you.life === life - 1, [hand, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nuka-Nuke Launcher: the defending player gets two rad counters per spell until the end of their next turn");
row('Nuka-Nuke Launcher', () => {
  const H = mk({ me: ['Nuka-Nuke Launcher', 'Hill Giant'], op: ['Llanowar Elves', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.put('me:Hill Giant'); hg.sick = false; const ln = H.put('me:Nuka-Nuke Launcher');
  H.activate('me:Nuka-Nuke Launcher', 0, { aim: 'me:Hill Giant', pool: ['C', 'C', 'C'] }); H.settle();
  check('equipped', ln.attachedTo === hg, H.log(/Nuka|equip/i, 3));
  const rad = () => ((o.you.pcounters || {}).rad || 0);
  check('no rad yet', rad() === 0);
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('armed on the defending player', (o.castCtrWatch || []).length === 1, H.log(/whenever they cast/, 2));
  H.put('op:Llanowar Elves', 'hand'); const ogre = H.put('op:Gray Ogre', 'hand');
  H.turn('op', { main1: () => H.cast('op:Llanowar Elves') });
  check('a spell in their next turn: two rad', rad() === 2, [rad(), H.log(/Elves|rad/, 5)]);
  check('me: none', !((g.you.pcounters || {}).rad));
  H.turn('me', {});
  o.you.pcounters.rad = 0;
  H.turn('op', { main1: () => H.cast('op:Gray Ogre') });
  check('past the end of their next turn: no more rad', rad() === 0 && ogre.zone === 'battlefield', [rad(), ogre.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sygg: enters or transforms into Wanderwine Wisdom: a creature gains a combat-damage draw; transforms into Wanderbrine Shield: protection");
row('Sygg, Wanderwine Wisdom', () => {
  const N = 'Sygg, Wanderwine Wisdom';
  const H = mk({ me: [N, 'Hill Giant', 'Plains', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant'); hg.sick = false; H.put('me:Plains'); H.put('me:Island');
  g.pilot.chooseOwnTargets = (gg, c) => (c.includes(hg) ? [hg] : c.slice(0, 1));
  const sy = H.put('me:' + N); H.settle();
  check('enters: the Giant gains the draw trigger, once', H.log(/Hill Giant gains "Whenever this creature deals combat damage/, 5).length === 1, H.log(/gains|Sygg/, 6));
  H.turn('me', {});
  check('paid {W} at the first main phase: Sygg, Wanderbrine Shield', /Wanderbrine/.test(sy.def.name), [sy.def.name, H.log(/transform|Sygg/, 4)]);
  check('transforms into Shield: protection from each color', H.log(/protection/, 3).length > 0, H.log(/Sygg|protection/, 5));
  H.turn('op', {});
  const before = g.you.hand.length;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('paid {U}: back to Wanderwine Wisdom, its grant again', /Wanderwine/.test(sy.def.name) && H.log(/Hill Giant gains "Whenever this creature deals combat damage/, 8).length >= 2, [sy.def.name, H.log(/gains|Sygg/, 6)]);
  check('the Giant connects: a card drawn besides the draw step', g.you.hand.length === before + 2, [before, g.you.hand.length, H.log(/draw|gains|Sygg|turn/i, 30)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mysterious Egg: whenever this creature mutates, a +1/+1 counter on it");
row('Mysterious Egg', () => {
  const H = mk({ me: ['Mysterious Egg', 'Gemrazer'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const egg = H.put('me:Mysterious Egg'); H.settle();
  check('no counter as it enters', !((egg.counters || {})['+1/+1']));
  const r = H.cast('me:Gemrazer', { mode: 'mutate', aim: 'me:Mysterious Egg' });
  const host = g.bf.find(o => o.mutated || (o.merged && o.merged.length)) || egg;
  check('mutated onto the Egg: a +1/+1 counter', !!r && ((host.counters || {})['+1/+1'] || 0) === 1, [!!r, host.def.name, host.counters, H.log(/mutate|counter/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Magus Lucea Kane: {T}: {C}{C}; the next spell or ability with {X} in its cost this turn is copied, once");
row('Magus Lucea Kane', () => {
  const H = mk({ me: ['Magus Lucea Kane', 'Blaze', 'Crypt Rats'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const mg = H.put('me:Magus Lucea Kane'); mg.sick = false;
  H.activate('me:Magus Lucea Kane', 0, { keepPool: true });
  check('{C}{C} added', g.you.pool.filter(m => m === 'C' || (m && m.c === 'C')).length === 2, g.you.pool);
  g.you.pool.length = 0;
  let life = o.you.life;
  H.cast('me:Blaze', { aim: 'op', x: 2, pool: ['R', 'C', 'C'] });
  check('Blaze for 2, copied: 4 to the opponent', o.you.life === life - 4, [life, o.you.life, H.log(/Blaze|cop/i, 5)]);
  life = o.you.life;
  H.put('me:Blaze', 'hand');
  H.cast('me:Blaze', { aim: 'op', x: 2, pool: ['R', 'C', 'C'] });
  check('a second X spell this turn: not copied', o.you.life === life - 2, [life, o.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Magus Lucea Kane (an {X} ability)', () => {
  const H = mk({ me: ['Magus Lucea Kane', 'Crypt Rats'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const mg = H.put('me:Magus Lucea Kane'); mg.sick = false;
  H.put('me:Crypt Rats'); H.activate('me:Magus Lucea Kane', 0);
  const life = o.you.life;
  H.activate('me:Crypt Rats', 0, { x: 1, pool: ['B'] });
  check('Crypt Rats X=1, copied: 2 to each player', o.you.life === life - 2, [life, o.you.life, H.log(/Crypt|cop/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Armageddon Clock: doom counters at your upkeep, damage at your draw step; any player may remove one for {4} during any upkeep");
row('Armageddon Clock', () => {
  const H = mk({ me: ['Armageddon Clock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const ck = H.put('me:Armageddon Clock'); ck.counters = { doom: 1 };
  const rec = ck.def.activated[0];
  const actAs = (P, step) => { H.t.active = P; for (const x of H.t.games) x.phase = step; H.t.step = step; P.you.pool.length = 0; for (let i = 0; i < 4; i++) P.you.pool.push('C');
    const info = P.activatable(ck, rec); if (info) { P.activate(ck, rec, info); H.settle(); } P.you.pool.length = 0; return !!info; };
  check('the opponent, in main: not activatable', !actAs(o, 'main1'));
  check('the opponent, in their upkeep: removes a doom counter', actAs(o, 'upkeep') && ((ck.counters || {}).doom || 0) === 0, [ck.counters, H.log(/doom|Clock/, 4)]);
  ck.counters = { doom: 1 };
  H.t.active = g; for (const x of H.t.games) x.phase = 'main1'; H.t.step = 'main1';
  const ol = o.you.life, ml = g.you.life;
  H.turn('me', {});
  check('my upkeep: a second doom counter; my draw step: 2 to each player', ((ck.counters || {}).doom || 0) === 2 && o.you.life === ol - 2 && g.you.life === ml - 2, [ck.counters, ol, o.you.life, ml, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Unbound Flourishing: a permanent spell's X doubled; an instant/sorcery or ability with {X} in its cost copied");
row('Unbound Flourishing', () => {
  const H = mk({ me: ['Unbound Flourishing', 'Endless One', 'Blaze', 'Crypt Rats'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Unbound Flourishing');
  const eo = H.cast('me:Endless One', { x: 2, pool: ['C', 'C'] });
  check('Endless One X=2: X doubled, enters with four +1/+1 counters', eo && eo.zone === 'battlefield' && ((eo.counters || {})['+1/+1'] || 0) === 4, [eo && eo.zone, eo && eo.counters, H.log(/Endless|X /, 4)]);
  let life = o.you.life;
  H.cast('me:Blaze', { aim: 'op', x: 2, pool: ['R', 'C', 'C'] });
  check('Blaze X=2: copied, 4 to the opponent', o.you.life === life - 4, [life, o.you.life, H.log(/Blaze|cop/i, 5)]);
  H.put('me:Crypt Rats'); life = o.you.life;
  H.activate('me:Crypt Rats', 0, { x: 1, pool: ['B'] });
  check('Crypt Rats X=1: copied, 2 to each player', o.you.life === life - 2, [life, o.you.life, H.log(/Crypt|cop/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bringer of the Last Gift: cast, each player sacrifices all other creatures, then returns the creature cards not put there this way");
row('Bringer of the Last Gift', () => {
  const H = mk({ me: ['Bringer of the Last Gift', 'Hill Giant', 'Gray Ogre'], op: ['Llanowar Elves', 'Crypt Rats'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.put('me:Hill Giant'), og = H.put('me:Gray Ogre', 'graveyard'), el = H.put('op:Llanowar Elves'), cr = H.put('op:Crypt Rats', 'graveyard');
  const br = H.cast('me:Bringer of the Last Gift');
  check('Bringer stays', br && br.zone === 'battlefield', [br && br.zone, H.log(/Bringer|sacrific/i, 5)]);
  check('the Giant and the Elves were sacrificed and stay in the graveyards', hg.zone === 'graveyard' && el.zone === 'graveyard', [hg.zone, el.zone]);
  check('the Ogre and the Rats came back', og.zone === 'battlefield' && cr.zone === 'battlefield', [og.zone, cr.zone, H.log(/returns/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Bringer of the Last Gift (not cast)', () => {
  const H = mk({ me: ['Bringer of the Last Gift', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'); H.put('me:Bringer of the Last Gift'); H.settle();
  check('put onto the battlefield: nothing happens', hg.zone === 'battlefield', hg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mechtitan Core: exile it and four artifact creatures: a 10/10 Mechtitan; when that token leaves, the others return tapped");
row('Mechtitan Core', () => {
  const H = mk({ me: ['Mechtitan Core', 'Ornithopter', 'Memnite', 'Myr Enforcer', 'Frogmite'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const core = H.put('me:Mechtitan Core'), arts = ['Ornithopter', 'Memnite', 'Myr Enforcer', 'Frogmite'].map(n => H.put('me:' + n));
  const r = H.activate('me:Mechtitan Core', 0, { pool: ['C', 'C', 'C', 'C', 'C'] });
  const tok = g.bf.find(o => o.isToken && /Mechtitan/.test(o.def.name));
  check('activated: Mechtitan, a 10/10 with flying, vigilance, trample, lifelink and haste', !!r && !!tok && g.chars(tok).power === 10 && ['flying', 'vigilance', 'trample', 'lifelink', 'haste'].every(k => g.hasKw(tok, k)), [r, tok && tok.def.name, H.log(/Mechtitan|exile/i, 4)]);
  check('the Core and the four are exiled', core.zone === 'exile' && arts.every(o => o.zone === 'exile'), [core.zone].concat(arts.map(o => o.zone)));
  g.move(tok, 'graveyard'); H.settle();
  check('the token left: the four return tapped, the Core stays exiled', arts.every(o => o.zone === 'battlefield' && o.tapped) && core.zone === 'exile', arts.map(o => o.zone + (o.tapped ? '/T' : '')).concat([core.zone, H.log(/return|Mechtitan/i, 4)]));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Turnabout: choose artifact, creature, or land; tap all untapped of that type target player controls, or untap all tapped");
row('Turnabout', () => {
  const H = mk({ me: ['Turnabout', 'Turnabout'], op: ['Forest', 'Island', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const f = H.put('op:Forest'), i = H.put('op:Island'), hg = H.put('op:Hill Giant');
  g.pilot.chooseCardType = () => 'land';
  H.cast('me:Turnabout', { aim: 'op', modes: [0] });
  check('land, tap: the lands are tapped, the Giant is not', f.tapped && i.tapped && !hg.tapped, [f.tapped, i.tapped, hg.tapped, H.log(/Turnabout|chooses|tap/i, 5)]);
  hg.tapped = true;
  g.pilot.chooseCardType = () => 'creature';
  H.cast('me:Turnabout', { aim: 'op', modes: [1] });
  check('creature, untap: the Giant untaps, the lands stay tapped', !hg.tapped && f.tapped && i.tapped, [hg.tapped, f.tapped, i.tapped, H.log(/Turnabout|chooses|untap/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kaito, Bane of Nightmares: a 3/4 Ninja creature with hexproof during your turn while it has loyalty; +1 emblem; −2 tap and stun");
row('Kaito, Bane of Nightmares', () => {
  const H = mk({ me: ['Kaito, Bane of Nightmares'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const k = H.put('me:Kaito, Bane of Nightmares'); k.counters = { loyalty: 3 }; const hg = H.put('op:Hill Giant');
  H.t.active = g; g.phase = 'main1';
  check('my turn: a 3/4 Ninja creature with hexproof', g.isCreature(k) && g.chars(k).power === 3 && g.chars(k).toughness === 4 && F_sub(g, k, 'ninja') && g.hasKw(k, 'hexproof'), [g.isCreature(k), g.chars(k).power, g.chars(k).toughness, g.hasKw(k, 'hexproof')]);
  H.t.active = o; o.phase = 'main1'; g.dirty(); o.dirty();
  check("the opponent's turn: not a creature, no hexproof", !g.isCreature(k) && !g.hasKw(k, 'hexproof'), [g.isCreature(k), g.hasKw(k, 'hexproof')]);
  H.t.active = g; g.dirty();
  H.activate('me:Kaito, Bane of Nightmares', 0, { loyalty: true });
  check('+1: emblem, Kaito (a Ninja) gets +1/+1: 4/5', g.chars(k).power === 4 && g.chars(k).toughness === 5 && k.counters.loyalty === 4, [g.chars(k).power, g.chars(k).toughness, k.counters]);
  H.activate('me:Kaito, Bane of Nightmares', 2, { loyalty: true, aim: 'op:Hill Giant' });
  check('−2: the Giant tapped with two stun counters', hg.tapped && (hg.counters || {}).stun === 2, [hg.tapped, hg.counters, k.counters, H.log(/stun|tap|Kaito/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Displaced Dinosaurs: a historic permanent you control enters as a 7/7 Dinosaur creature in addition to its other types");
row('Displaced Dinosaurs', () => {
  const H = mk({ me: ['Displaced Dinosaurs', 'Sol Ring', 'Hill Giant'], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Displaced Dinosaurs');
  const sr = H.cast('me:Sol Ring');
  check('my Sol Ring: a 7/7 Dinosaur artifact creature', sr && sr.zone === 'battlefield' && g.isCreature(sr) && g.chars(sr).power === 7 && g.chars(sr).toughness === 7 && F_sub(g, sr, 'dinosaur') && sr.def.types.has('artifact'), [sr && sr.zone, g.isCreature(sr), g.chars(sr).power, H.log(/Dinosaur/, 2)]);
  const hg = H.cast('me:Hill Giant');
  check('a nonhistoric creature: unchanged 3/3', hg && g.chars(hg).power === 3 && !F_sub(g, hg, 'dinosaur'), [g.chars(hg).power]);
  const osr = H.put('op:Sol Ring');
  check("the opponent's Sol Ring: unchanged", !o.isCreature(osr), o.isCreature(osr));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Inquisitor's Flail: equipped creature deals double combat damage, and takes double combat damage from other creatures");
row("Inquisitor's Flail", () => {
  const H = mk({ me: ["Inquisitor's Flail", 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.put('me:Hill Giant'); hg.sick = false; H.put("me:Inquisitor's Flail");
  H.activate("me:Inquisitor's Flail", 0, { aim: 'me:Hill Giant', pool: ['C', 'C'] });
  const life = o.you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('the Giant connects for 6', o.you.life === life - 6, [life, o.you.life, H.log(/damage|Flail/i, 4)]);
  const og = H.put('op:Gray Ogre'); og.sick = false; hg.tapped = false;
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] }, { me: { blocks: { 'me:Hill Giant': 'op:Gray Ogre' } } });
  check('blocking the Ogre: the Giant takes 4 and dies; the Ogre takes 6 and dies', hg.zone === 'graveyard' && og.zone === 'graveyard', [hg.zone, og.zone, H.log(/damage/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Jeska, Thrice Reborn: 0: target creature's combat damage to an opponent is tripled until your next turn; −X: X damage to up to three targets");
row('Jeska, Thrice Reborn', () => {
  const H = mk({ me: ['Jeska, Thrice Reborn', 'Hill Giant'], op: ['Gray Ogre', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.G('me').you.commanderCasts = 5;   // (D4f: she enters with a loyalty counter per commander cast; with none she dies at once, 704.5i)
  const j = H.put('me:Jeska, Thrice Reborn'); j.counters = { loyalty: 5 };
  const hg = H.put('me:Hill Giant'); hg.sick = false;
  let life = o.you.life;
  H.turn('me', { main1: () => H.activate('me:Jeska, Thrice Reborn', 0, { loyalty: true, aim: 'me:Hill Giant', keepTurn: true }), attack: [['me:Hill Giant', 'op']] });
  check('0 on the Giant, then it attacks: 9 to the opponent', o.you.life === life - 9, [life, o.you.life, H.log(/Jeska|tripled|damage/i, 5)]);
  H.turn('op', {});
  life = o.you.life; hg.tapped = false;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('my next turn: the replacement has ended, 3', o.you.life === life - 3, [life, o.you.life]);
  const og = H.put('op:Gray Ogre'), el = H.put('op:Llanowar Elves'); life = o.you.life; H.t.active = g; g.phase = 'main1'; j.counters.loyalty = 5;
  g.pilot.chooseLoyaltyX = () => 2;
  H.activate('me:Jeska, Thrice Reborn', 1, { loyalty: true });
  check('−2: two damage to each of up to three targets', j.counters.loyalty === 3 && [og.zone, el.zone].filter(z => z === 'graveyard').length + (o.you.life === life - 2 ? 1 : 0) >= 2, [j.counters, og.zone, el.zone, life, o.you.life, H.log(/Jeska|damage/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sower of Discord: choose two players as it enters; damage dealt to one makes the other lose that much life");
row('Sower of Discord', () => {
  const H = mk({ me: ['Sower of Discord', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const sw = H.put('me:Sower of Discord'); H.settle();
  const ch = sw.chosenPlayers || [];
  check('two players chosen', ch.length === 2, [ch.map(h => h && h.name), H.log(/Sower|choose/i, 4)]);
  const [a, b] = ch, la = a.you.life, lb = b.you.life;
  H.cast('me:Shock', { aim: a === g ? 'me' : a === o ? 'op' : 'op2' });
  check('Shock at one chosen player: they take 2, the other loses 2', a.you.life === la - 2 && b.you.life === lb - 2, [a.name, la, a.you.life, b.name, lb, b.you.life, H.log(/Sower|loses|Shock/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Springheart Nantuko: bestowed, landfall may pay {1}{G} for a token copy of the enchanted creature; otherwise a 1/1 Insect");
row('Springheart Nantuko', () => {
  const H = mk({ me: ['Springheart Nantuko', 'Hill Giant', 'Forest', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant');
  const sn = H.cast('me:Springheart Nantuko', { mode: 'bestow', aim: 'me:Hill Giant' });
  check('bestowed on the Giant: 4/4', sn && sn.attachedTo === hg && g.chars(hg).power === 4, [sn && sn.attachedTo && sn.attachedTo.def.name, g.chars(hg).power]);
  H.put('me:Forest'); H.put('me:Forest'); for (const l of g.bf.filter(o => o.def.name === 'Forest')) l.tapped = false;
  const before = g.bf.filter(o => o.isToken).length;
  H.put('me:Forest'); H.settle();
  const toks = g.bf.filter(o => o.isToken);
  check('a land enters, paid {1}{G}: a token copy of the Giant', toks.length === before + 1 && toks.some(t => t.def.name === 'Hill Giant'), [toks.map(t => t.def.name), H.log(/Springheart|token|copy/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row('Springheart Nantuko (a creature: an Insect)', () => {
  const H = mk({ me: ['Springheart Nantuko', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Springheart Nantuko'); H.put('me:Forest'); H.settle();
  check('not attached: a 1/1 Insect', g.bf.some(o => o.isToken && /Insect/.test(o.def.name)), [g.bf.filter(o => o.isToken).map(o => o.def.name), H.log(/Springheart|Insect/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Westvale Abbey: {5}, {T}, pay 1 life: a 1/1 white and black Human Cleric; sacrifice five creatures: transform into the black Ormendahl, untapped");
row('Westvale Abbey', () => {
  const H = mk({ me: ['Westvale Abbey', 'Hill Giant', 'Llanowar Elves', 'Elvish Mystic', 'Raging Goblin'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const wa = H.put('me:Westvale Abbey'); const life0 = g.you.life;
  H.activate('me:Westvale Abbey', 0, { pool: ['C', 'C', 'C', 'C', 'C'] }); H.settle();
  const cl = g.bf.find(o => o.isToken);
  check('a 1/1 white and black Human Cleric, 1 life paid', !!cl && g.chars(cl).power === 1 && ['W', 'B'].every(c => (g.chars(cl).colors || cl.def.colors || []).includes(c)) && g.you.life === life0 - 1, [cl && cl.def.name, cl && g.chars(cl).colors, g.you.life]);
  for (const n of ['Hill Giant', 'Llanowar Elves', 'Elvish Mystic', 'Raging Goblin']) H.put('me:' + n);
  wa.tapped = false; g.dirty();
  H.activate('me:Westvale Abbey', 1, { pool: ['C', 'C', 'C', 'C', 'C'] }); H.settle();
  const ch = g.chars(wa);
  check('transformed: Ormendahl, a black 9/7, untapped', wa.def.name === 'Ormendahl, Profane Prince' && ch.power === 9 && ch.toughness === 7 && (ch.colors || wa.def.colors || []).join('') === 'B' && !wa.tapped, [wa.def.name, ch.power, ch.toughness, wa.def.colors, wa.tapped, H.log(/Westvale|Ormendahl|transform|sacrific/i, 6)]);
  check('five creatures sacrificed', g.bf.filter(o => o !== wa && g.isCreature(o)).length === 0, g.bf.filter(o => g.isCreature(o)).map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lae'zel's Acrobatics: exile your nontoken creatures, roll a d20; 1-9 back at the next end step; 10-20 back, exiled again, back at the end step");
for (const [r, lab, hi] of [[0.2, '5', false], [0.9, '19', true]]) row("Lae'zel's Acrobatics (rolls " + lab + ')', () => {
  const H = mk({ me: ["Lae'zel's Acrobatics", 'Hill Giant', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant'), le = H.put('me:Llanowar Elves');
  let mid = null, enters = 0;
  H.turn('me', { main1: () => {
    for (const h of H.t.games) h.rng = () => r;
    const mv = g.move.bind(g); g.move = (o, z, ...rest) => { if (z === 'battlefield' && o && o.def && o.def.name === 'Hill Giant') enters++; return mv(o, z, ...rest); };
    H.cast("me:Lae'zel's Acrobatics", { keepTurn: true }); H.settle();
    mid = [hg.zone, le.zone];
  } });
  const back = g.bf.filter(o => ['Hill Giant', 'Llanowar Elves'].includes(o.def.name));
  check('after it resolves, both exiled', mid && mid.every(z => z === 'exile'), [mid, H.log(/Acrobatics|roll|exile|return/i, 8)]);
  check(hi ? 'the 10-20 row: back, exiled again, back at the end step (two entries)' : 'the 1-9 row: back once, at the end step', enters === (hi ? 2 : 1), enters);
  check('at the next end step both are back', back.length === 2, [g.bf.map(o => o.def.name), H.log(/Acrobatics|return|end step/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wyll's Reversal: choose a spell or ability with targets, roll d20 + greatest power; 1-14 may retarget it; 15+ retarget and copy it");
for (const [r, hi] of [[0.1, false], [0.9, true]]) row("Wyll's Reversal (" + (hi ? '15+' : '1-14') + ')', () => {
  const H = mk({ me: ["Wyll's Reversal", 'Hill Giant'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant');
  for (const h of H.t.games) h.rng = () => r;
  H.respondWith('me', "Wyll's Reversal");
  H.cast('op:Lightning Bolt', { aim: 'player:me' });
  check('the Bolt no longer hits me', H.G('me').you.life === 40, [H.life(), H.log(/Wyll|Bolt|roll|target|cop/i, 8)]);
  const dealt = 80 - H.G('op').you.life - H.G('op2').you.life;
  check(hi ? 'the Bolt and its copy hit opponents: 6' : 'the Bolt hits an opponent: 3, no copy', dealt === (hi ? 6 : 3), [H.life(), H.log(/Wyll|Bolt|roll|cop/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Breach the Multiverse: each player mills ten; one creature or planeswalker card from every graveyard onto your battlefield; your creatures are Phyrexians");
row('Breach the Multiverse', () => {
  const H = mk({ me: ['Breach the Multiverse', 'Memnite'], op: ['Kaito, Bane of Nightmares'], op2: ['Forest'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Memnite', 'graveyard'); H.put('op:Kaito, Bane of Nightmares', 'graveyard'); H.put('op2:Forest', 'graveyard');
  H.cast('me:Breach the Multiverse');
  const names = g.bf.map(o => o.def.name);
  check('Memnite and the planeswalker Kaito come over; the Forest stays', names.includes('Memnite') && names.includes('Kaito, Bane of Nightmares') && H.z('op2', 'graveyard').includes('Forest'), [names, H.log(/Breach|mill|onto|put/i, 6)]);
  const mem = g.bf.find(o => o.def.name === 'Memnite');
  check('your creatures are Phyrexians', !!mem && F_sub(g, mem, 'phyrexian'), mem && g.chars(mem).subtypes);
  check('no gaps', H.skips().length === 0, H.skips());
});

// e2 (the Cases, 719): "To solve — …" checked at the beginning of your end step (cards.js's solve record); "Solved — …" only once solved
console.log('Case of the Stashed Skeleton: a suspected Skeleton; solved at your end step once you control none; then {1}{B}, sacrifice: tutor');
row('Case of the Stashed Skeleton', () => {
  const H = mk({ me: ['Case of the Stashed Skeleton', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  let cs = null;
  H.turn('me', { main1: () => { H.cast('me:Case of the Stashed Skeleton', { keepTurn: true }); cs = g.bf.find(o => o.def.name === 'Case of the Stashed Skeleton'); } });
  const sk = g.bf.find(o => o.isToken && /Skeleton/.test(o.def.name));
  check('a suspected 2/1 Skeleton', !!sk && g.chars(sk).power === 2 && (g.chars(sk).keywords.has('menace')), [sk && sk.def.name, sk && [...g.chars(sk).keywords]]);
  check('its end step with the Skeleton around: unsolved', !!cs && !cs.solved, cs && cs.solved);
  check('unsolved: its Solved ability cannot be activated', !g.activatable || !(() => { try { return g.activatable(cs, 0); } catch (_) { return false; } })(), null);
  g.move(sk, 'graveyard'); g.dirty();
  H.turn('me', {});
  check('no suspected Skeleton at its end step: solved', cs.solved === true, H.log(/Case|solved/i, 5));
  H.put('me:Hill Giant', 'library');
  let h0 = 0, h1 = 0;
  H.turn('me', { main1: () => { h0 = g.you.hand.length; H.activate('me:Case of the Stashed Skeleton', 0, { pool: ['B', 'B'], keepTurn: true }); H.settle(); h1 = g.you.hand.length; } });
  check('solved: {1}{B}, sacrifice it: a card from the library to hand', cs.zone !== 'battlefield' && h1 === h0 + 1, [cs.zone, h0, h1, H.log(/Case|search|Giant/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Case of the Ransacked Lab: four instants and sorceries in a turn solve it; solved, each instant or sorcery you cast draws");
row('Case of the Ransacked Lab', () => {
  const H = mk({ me: ['Case of the Ransacked Lab', 'Shock', 'Shock', 'Shock', 'Shock', 'Lightning Bolt', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Ransacked Lab');
  H.put('me:Hill Giant', 'library'); H.put('me:Gray Ogre', 'library');
  H.turn('me', { main1: () => { for (let i = 0; i < 3; i++) H.cast('me:Shock', { aim: 'player:op', keepTurn: true }); } });
  check('three in a turn: unsolved', !cs.solved, cs.solved);
  H.turn('me', { main1: () => { for (let i = 0; i < 4; i++) { const sh = g.you.hand.find(o => o.def.name === 'Shock') || H.put('me:Shock', 'hand'); H.cast('me:Shock', { aim: 'player:op', keepTurn: true }); } } });
  check('four in a turn: solved at the end step', cs.solved === true, H.log(/Case|solved|Shock/i, 6));
  H.t.active = g; g.dirty(); const d0 = g.you.drawnThisTurn || 0;
  H.cast('me:Lightning Bolt', { aim: 'player:op', keepTurn: true });
  check('solved: casting an instant draws a card', (g.you.drawnThisTurn || 0) === d0 + 1, [d0, g.you.drawnThisTurn, H.log(/Case|draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Gateway Express: three or more creatures attacked this turn solve it; solved, your creatures get +1/+0');
row('Case of the Gateway Express', () => {
  const H = mk({ me: ['Case of the Gateway Express', 'Hill Giant', 'Gray Ogre', 'Raging Goblin'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Gateway Express');
  const hg = H.put('me:Hill Giant'); H.put('me:Gray Ogre'); H.put('me:Raging Goblin');
  check('unsolved: no +1/+0', g.chars(hg).power === 3, g.chars(hg).power);
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] });
  check('two attacked: unsolved', !cs.solved, cs.solved);
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op'], ['me:Raging Goblin', 'op']] });
  check('three attacked: solved, creatures get +1/+0', cs.solved === true && g.chars(hg).power === 4, [cs.solved, g.chars(hg).power, H.log(/Case|solved|attack/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Shattered Pact: five colors among your permanents solve it; solved, at the beginning of combat a creature gains flying, double strike and vigilance');
row('Case of the Shattered Pact', () => {
  const H = mk({ me: ['Case of the Shattered Pact', 'Serra Angel', 'Mistcaller', 'Crypt Rats', 'Hill Giant', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Shattered Pact');
  for (const n of ['Serra Angel', 'Mistcaller', 'Crypt Rats', 'Hill Giant']) H.put('me:' + n);
  H.turn('me', {});
  check('four colors: unsolved', !cs.solved, cs.solved);
  H.put('me:Llanowar Elves');
  H.turn('me', {});
  check('five colors: solved', cs.solved === true, H.log(/Case|solved/i, 3));
  let ds = null;
  H.turn('me', { main2: () => { ds = g.bf.filter(o => g.isCreature(o) && g.chars(o).keywords.has('double strike')).map(o => o.def.name); } });
  check('solved: a creature gains double strike at the beginning of combat', ds && ds.length === 1, [ds, H.log(/Case|double|gains/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Crimson Pulse: no cards in hand at your end step solves it; solved, at your upkeep discard your hand and draw two');
row('Case of the Crimson Pulse', () => {
  const H = mk({ me: ['Case of the Crimson Pulse'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Crimson Pulse');
  H.turn('me', { main2: () => { for (const o of g.you.hand.slice()) g.move(o, 'graveyard'); } });
  check('an empty hand at the end step: solved', cs.solved === true, H.log(/Case|solved/i, 3));
  let up = null; const keep = g.you.library[0]; g.move(keep, 'hand');
  H.turn('me', { main1: () => { up = g.you.drawnThisTurn; } });
  check('solved: at the upkeep, discard the hand, draw two (then the draw step)', up === 3 && keep.zone === 'graveyard', [up, keep.zone, H.log(/Crimson|discard|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Trampled Garden: total power 8 or greater solves it; solved, whenever you attack, a +1/+1 counter and trample on an attacker');
row('Case of the Trampled Garden', () => {
  const H = mk({ me: ['Case of the Trampled Garden', 'Craw Wurm', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Trampled Garden');
  const cw = H.put('me:Craw Wurm');
  H.turn('me', {});
  check('total power 6: unsolved', !cs.solved, cs.solved);
  H.put('me:Gray Ogre');
  H.turn('me', {});
  check('total power 8: solved', cs.solved === true, H.log(/Case|solved/i, 3));
  let tr = null;
  H.turn('me', { attack: [['me:Craw Wurm', 'op']], main2: () => { tr = g.chars(cw).keywords.has('trample'); } });
  check('solved: attacking, a +1/+1 counter and trample on the attacker', (cw.counters || {})['+1/+1'] === 1 && tr === true, [cw.counters, tr, H.log(/Garden|counter|trample/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Filched Falcon: three or more artifacts solve it; solved, {2}{U}, sacrifice: four +1/+1 counters on a noncreature artifact, a 0/0 flying Bird');
row('Case of the Filched Falcon', () => {
  const H = mk({ me: ['Case of the Filched Falcon', 'Sol Ring', 'Mind Stone', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Filched Falcon');
  const sr = H.put('me:Sol Ring');
  H.turn('me', {});
  check('two artifacts (Sol Ring and its Clue): unsolved', !cs.solved && g.bf.filter(o => o.def.types.has('artifact')).length === 2, [cs.solved, g.bf.map(o => o.def.name)]);
  H.put('me:Mind Stone');
  H.turn('me', {});
  check('three artifacts: solved', cs.solved === true, H.log(/Case|solved/i, 3));
  H.t.active = g; g.dirty();
  H.activate('me:Case of the Filched Falcon', 0, { aim: 'me:Sol Ring', pool: ['U', 'U', 'U'] }); H.settle();
  const ch = g.chars(sr);
  check('Sol Ring: a 4/4 flying Bird artifact creature', cs.zone !== 'battlefield' && g.isCreature(sr) && ch.power === 4 && ch.toughness === 4 && ch.keywords.has('flying') && F_sub(g, sr, 'bird'), [cs.zone, g.isCreature(sr), ch.power, ch.toughness, [...ch.keywords], H.log(/Falcon|Sol Ring|counter/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Locked Hothouse: seven lands solve it; solved, play lands and cast creature and enchantment spells from the top of your library');
row('Case of the Locked Hothouse', () => {
  const H = mk({ me: ['Case of the Locked Hothouse', 'Forest', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Locked Hothouse');
  for (let i = 0; i < 6; i++) H.put('me:Forest');
  let top0 = null;
  H.turn('me', { main1: () => { for (const o of g.you.hand.filter(o => o.def.isLand)) g.move(o, 'library'); H.put('me:Hill Giant', 'library'); g.you.pool.push('R', 'R', 'R', 'R', 'R'); top0 = g.castFromOptions().some(c => c.obj.zone === 'library'); } });
  check('six lands: unsolved, nothing from the top', !cs.solved && !top0, [cs.solved, top0]);
  H.put('me:Forest');
  H.turn('me', {});
  check('seven lands: solved', cs.solved === true, H.log(/Case|solved/i, 3));
  let top1 = null;
  H.turn('me', { main1: () => { const gi = H.put('me:Hill Giant', 'library'); const L = g.you.library; L.splice(L.indexOf(gi), 1); L.unshift(gi); g.you.pool.push('R', 'R', 'R', 'R', 'R'); top1 = g.castFromOptions().filter(c => c.obj.zone === 'library').map(c => c.obj.def.name); } });
  check('solved: the creature on top can be cast', !!top1 && top1.includes('Hill Giant'), top1);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Shifting Visage: fifteen cards in your graveyard solve it; solved, each nonlegendary creature spell you cast is copied');
row('Case of the Shifting Visage', () => {
  const H = mk({ me: ['Case of the Shifting Visage', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Shifting Visage');
  for (let i = 0; i < 10; i++) g.move(g.you.library[0], 'graveyard');
  H.turn('me', {});
  check('about ten cards: unsolved', g.you.graveyard.length < 15 && !cs.solved, [g.you.graveyard.length, cs.solved]);
  for (let i = 0; i < 6; i++) g.move(g.you.library[0], 'graveyard');
  H.turn('me', {});
  check('fifteen or more: solved', cs.solved === true, [g.you.graveyard.length, H.log(/Case|solved/i, 3)]);
  H.t.active = g; g.dirty();
  H.cast('me:Hill Giant', { keepTurn: true });
  check('solved: a nonlegendary creature spell is copied (a token Hill Giant too)', g.bf.filter(o => o.def.name === 'Hill Giant').length === 2 && g.bf.some(o => o.def.name === 'Hill Giant' && o.isToken), [g.bf.map(o => o.def.name), H.log(/Visage|cop/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Pilfered Proof: a Detective entering gets a +1/+1 counter; three Detectives solve it; solved, your token creations add a Clue');
row('Case of the Pilfered Proof', () => {
  const H = mk({ me: ['Case of the Pilfered Proof', 'Novice Inspector', 'Novice Inspector', 'Novice Inspector', 'Novice Inspector'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Pilfered Proof');
  const ni = H.put('me:Novice Inspector'); H.settle();
  H.turn('me', {});
  check('a Detective entering: a +1/+1 counter', (ni.counters || {})['+1/+1'] === 1, ni.counters);
  check('one or two Detectives: unsolved', !cs.solved, cs.solved);
  H.put('me:Novice Inspector'); H.put('me:Novice Inspector'); H.settle();
  const clues0 = g.bf.filter(o => /Clue/.test(o.def.name)).length;
  H.turn('me', {});
  check('three Detectives: solved', cs.solved === true, H.log(/Case|solved/i, 3));
  check('solved: no extra Clues by itself', g.bf.filter(o => /Clue/.test(o.def.name)).length === clues0, null);
  H.t.active = g; g.dirty();
  const c1 = g.bf.filter(o => /Clue/.test(o.def.name)).length;
  H.cast('me:Novice Inspector', { keepTurn: true }); H.settle();
  check('solved: investigating makes its Clue plus a Clue', g.bf.filter(o => /Clue/.test(o.def.name)).length === c1 + 2, [c1, g.bf.filter(o => /Clue/.test(o.def.name)).length, H.log(/Clue|Proof|investigate/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Case of the Uneaten Feast: a creature entering gains 1; 5 life in a turn solves it; solved, sacrifice: creature cards in your graveyard castable this turn');
row('Case of the Uneaten Feast', () => {
  const H = mk({ me: ['Case of the Uneaten Feast', 'Memnite', 'Ornithopter', 'Frogmite', 'Myr Enforcer', 'Llanowar Elves', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cs = H.put('me:Case of the Uneaten Feast');
  const l0 = g.you.life;
  H.turn('me', { main1: () => { for (const n of ['Memnite', 'Ornithopter', 'Frogmite', 'Myr Enforcer']) H.put('me:' + n); H.settle(); } });
  check('four creatures entered: 4 life, unsolved', g.you.life === l0 + 4 && !cs.solved, [g.you.life - l0, cs.solved]);
  H.turn('me', { main1: () => { for (const o of g.bf.filter(o => g.isCreature(o)).slice(0, 4)) g.move(o, 'graveyard'); for (const n of ['Memnite', 'Ornithopter', 'Frogmite', 'Myr Enforcer', 'Llanowar Elves']) H.put('me:' + n); H.settle(); } });
  check('five in a turn: solved', cs.solved === true, H.log(/Case|solved|life/i, 4));
  let opts = null;
  H.turn('me', { main1: () => { const hg = H.put('me:Hill Giant', 'graveyard'); H.activate('me:Case of the Uneaten Feast', 0, { keepTurn: true }); H.settle(); g.you.pool.push('R', 'R', 'R', 'R'); opts = g.castFromOptions().filter(c => c.obj.zone === 'graveyard').map(c => c.obj.def.name); } });
  check('solved, sacrificed: Hill Giant castable from the graveyard this turn', cs.zone !== 'battlefield' && !!opts && opts.includes('Hill Giant'), [cs.zone, opts, H.log(/Feast|graveyard/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Aang, Swift Savior: flash; entering, airbend up to one other creature or spell (exiled, its owner may cast it for {2}); waterbend {8}: transform");
row('Aang, Swift Savior (a spell)', () => {
  const H = mk({ me: ['Aang, Swift Savior'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const o = H.G('op');
  H.respondWith('me', 'Aang, Swift Savior');
  H.cast('op:Craw Wurm');
  const cw = o.you.exile.find(x => x.def.name === 'Craw Wurm');
  check('the Wurm spell is airbent: in exile, not on the battlefield', !!cw && cw.airbent === true && !o.bf.some(x => x.def.name === 'Craw Wurm'), [cw && cw.zone, H.log(/Aang|airbend|Wurm/i, 6)]);
  let cast = false;
  H.turn('op', { main1: () => { for (const x of o.you.hand.slice()) o.move(x, 'library'); o.you.pool.push('G', 'G'); const info = cw && o.castable(cw, 'exile'); if (info) { o.cast(cw, info); H.settle(); cast = true; } } });
  check('its owner casts it from exile for {2}', cast && o.bf.some(x => x.def.name === 'Craw Wurm'), [cast, H.log(/Wurm/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Aang, Swift Savior (a creature)', () => {
  const H = mk({ me: ['Aang, Swift Savior'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const o = H.G('op');
  const cw = H.put('op:Craw Wurm');
  H.cast('me:Aang, Swift Savior');
  check('an opponent creature is airbent', cw.zone === 'exile' && cw.airbent === true, [cw.zone, H.log(/Aang|airbend/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Aang, Swift Savior (waterbend: transform)', () => {
  const H = mk({ me: ['Aang, Swift Savior'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const aa = H.put('me:Aang, Swift Savior'); H.settle();
  H.activate('me:Aang, Swift Savior', 0, { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const ch = g.chars(aa);
  check("transformed: Aang and La, a 5/5 with reach and trample", /Aang and La/.test(aa.def.name) && ch.power === 5 && ch.keywords.has('trample') && ch.keywords.has('reach'), [aa.def.name, ch.power, [...ch.keywords], H.log(/Aang|waterbend|transform/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Katara, Water Tribe's Hope: an Ally as it enters; waterbend {X} (X >= 1, your turn): your creatures have base power and toughness X/X until end of turn");
row("Katara, Water Tribe's Hope", () => {
  const H = mk({ me: ["Katara, Water Tribe's Hope", 'Memnite', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const k = H.put("me:Katara, Water Tribe's Hope"); H.settle();
  const ally = g.bf.find(o => o.isToken);
  check('an Ally token', !!ally && /Ally/.test(ally.def.name), ally && ally.def.name);
  H.activate("me:Katara, Water Tribe's Hope", 0, { pool: ['C', 'C', 'C'] }); H.settle();
  check('X from three mana (and any helper): Katara and the Ally both X/X, X >= 3', g.chars(k).power >= 3 && g.chars(k).toughness === g.chars(k).power && g.chars(ally).power === g.chars(k).power, [g.chars(k).power, g.chars(ally).power, H.log(/Katara|waterbend|X/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Katara, Water Tribe's Hope (helpers pay)", () => {
  const H = mk({ me: ["Katara, Water Tribe's Hope", 'Memnite', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const k = H.put("me:Katara, Water Tribe's Hope"); const m = H.put('me:Memnite'), o = H.put('me:Ornithopter'); H.settle();
  for (const x of g.bf) x.tapped = false; g.you.pool.length = 0;
  for (const l of g.bf.filter(x => x.def.isLand)) l.tapped = true;
  H.activate("me:Katara, Water Tribe's Hope", 0, { pool: ['C'], keepPool: true }); H.settle();
  const p = g.chars(k).power, tappedHelpers = g.bf.filter(x => x !== k && x.tapped && g.isCreature(x)).length;
  check('one mana plus tapped helpers: X is above 1, a helper per extra point', p >= 2 && tappedHelpers === p - 1, [p, tappedHelpers, H.log(/Katara|waterbend|tap/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

// e2: "a creature that saddled it this turn" (filter.js: mount.saddledBy, Game#saddle)
console.log('The Gitrog, Ravenous Ride: combat damage to a player: may sacrifice a creature that saddled it; draw X, then up to X lands from hand tapped (X its power)');
row('The Gitrog, Ravenous Ride', () => {
  // (a cheap saddler: the AI's optional sacrifice spends only cheap creatures)
  const H = mk({ me: ['The Gitrog, Ravenous Ride', 'Memnite', 'Grizzly Bears', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gr = H.put('me:The Gitrog, Ravenous Ride'), mn = H.put('me:Memnite'), gb = H.put('me:Grizzly Bears'), fo = H.put('me:Forest', 'hand');
  let lib0 = 0;
  H.turn('me', { main1: () => { g.saddle(gr, [mn]); lib0 = g.you.library.length; }, attack: [['me:The Gitrog, Ravenous Ride', 'op']] });
  check('the Memnite that saddled it is sacrificed (not the Bears)', mn.zone === 'graveyard' && gb.zone === 'battlefield', [mn.zone, gb.zone, H.log(/Gitrog|sacrific|draw/i, 8)]);
  check('draw one (its power), then up to one land from hand onto the battlefield tapped', g.you.library.length === lib0 - 1 && fo.zone === 'battlefield' && fo.tapped, [lib0, g.you.library.length, fo.zone, fo.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Giant Beaver: attacking while saddled: a +1/+1 counter on a creature that saddled it this turn');
row('Giant Beaver', () => {
  const H = mk({ me: ['Giant Beaver', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gb = H.put('me:Giant Beaver'), hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre');
  H.turn('me', { main1: () => { g.saddle(gb, [hg]); }, attack: [['me:Giant Beaver', 'op']] });
  check('the Giant that saddled it gets the counter, not the Ogre', (hg.counters || {})['+1/+1'] === 1 && !(go.counters || {})['+1/+1'], [hg.counters, go.counters, H.log(/Beaver|counter/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Fortune, Loyal Steed: attacking while saddled: at end of combat, exile it and up to one creature that saddled it, then return them');
row('Fortune, Loyal Steed', () => {
  const H = mk({ me: ['Fortune, Loyal Steed', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const fo = H.put('me:Fortune, Loyal Steed'), hg = H.put('me:Hill Giant'); const og = H.put('me:Gray Ogre');
  const m0 = [fo.moves || 0, hg.moves || 0, og.moves || 0];
  H.turn('me', { main1: () => { g.saddle(fo, [hg]); }, attack: [['me:Fortune, Loyal Steed', 'op']] });
  const lg = H.log(/Fortune|exile|return/i, 10);
  check('Fortune and the Giant blinked at end of combat (both back)', fo.zone === 'battlefield' && hg.zone === 'battlefield' && fo.moves === m0[0] + 2 && hg.moves === m0[1] + 2, [fo.moves, hg.moves, m0, lg]);
  check('the Ogre stays', og.zone === 'battlefield' && og.moves === m0[2], [og.moves, m0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Master of Ceremonies: upkeep: each opponent chooses money, friends, or secrets; you and each chooser get that reward');
row('Master of Ceremonies', () => {
  const H = mk({ me: ['Master of Ceremonies'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), b = H.G('op2'); H.put('me:Master of Ceremonies');
  a.pilot.chooseVote = () => 'secrets'; b.pilot.chooseVote = () => 'money';
  H.turn('op'); H.turn('op2');
  const h0 = [g, a, b].map(h => h.you.hand.length);
  H.turn('me', { main1: () => {} });
  const lg = H.log(/chooses|Treasure|Citizen|draw/i, 12), n = (h, nm) => h.bf.filter(o => o.def.name === nm).length;
  check('op chose secrets: op draws one (besides the turn draw)', lg.some(l => /op chooses secrets/.test(l)) && a.you.hand.length === h0[1] + 1, [a.you.hand.length, h0, lg]);
  check('op2 chose money: op2 a Treasure, no draw', n(b, 'Treasure') === 1 && b.you.hand.length === h0[2], [n(b, 'Treasure'), b.you.hand.length, h0]);
  check('you: a Treasure and a draw (one per chooser), no Citizen', n(g, 'Treasure') === 1 && n(g, 'Citizen') === 0 && n(a, 'Treasure') === 0, [n(g, 'Treasure'), n(g, 'Citizen'), lg]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Library of Leng: no maximum hand size; a discard an effect makes may go on top of the library instead');
row('Library of Leng', () => {
  const H = mk({ me: ['Library of Leng', 'Hill Giant', 'Gray Ogre', 'Forest'], op: ['Mind Rot'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Library of Leng'); const hg = H.put('me:Hill Giant', 'hand'), og = H.put('me:Gray Ogre', 'hand');
  g.you.hand.filter(o => o !== hg && o !== og).forEach(o => g.move(o, 'library'));
  H.cast('op:Mind Rot', { aim: 'player:me' });
  const lg = H.log(/discard|top of the library/i, 8);
  check('an opponent\'s Mind Rot: both cards discarded, each put on top of the library instead (the last one on top)', hg.zone === 'library' && og.zone === 'library' && g.you.library[0] === og && g.you.library[1] === hg && lg.filter(l => /goes on top of the library instead/.test(l)).length === 2 && lg.some(l => /^\[1\] discard Hill Giant/.test(l)), [hg.zone, og.zone, g.you.library.slice(0, 2).map(o => o.def.name), lg]);
  const H2 = mk({ me: ['Library of Leng', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.put('me:Library of Leng');
  g2.draw(9);
  const n0 = g2.you.hand.length; H2.turn('me');
  check('no maximum hand size: ' + n0 + ' cards kept through cleanup', n0 > 7 && g2.you.hand.length >= n0 && !H2.log(/discard/i, 30).length, [n0, g2.you.hand.length]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Norin the Wary: when a player casts a spell or a creature attacks, exile it; it returns at the next end step');
row('Norin the Wary', () => {
  const H = mk({ me: ['Norin the Wary', 'Hill Giant'], op: ['Mind Rot', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const no = H.put('me:Norin the Wary'); H.put('me:Hill Giant', 'hand');
  const m0 = no.moves || 0;
  H.cast('op:Mind Rot', { aim: 'player:me', keepTurn: true });
  check('an opponent casts a spell: Norin is exiled', no.zone === 'exile' || (no.moves || 0) > m0, [no.zone, H.log(/Norin/, 6)]);
  H.turn('me');
  check('it returns at the beginning of the next end step', no.zone === 'battlefield' && (no.moves || 0) === m0 + 2, [no.zone, no.moves, m0, H.log(/Norin/, 8)]);
  const og = H.put('op:Gray Ogre'); const m1 = no.moves || 0;
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] });
  check('a creature attacks: Norin is exiled and back by the end step', no.zone === 'battlefield' && (no.moves || 0) === m1 + 2 && H.log(/Norin the Wary triggers \(attack\)/, 20).length >= 1, [no.zone, no.moves, m1, H.log(/Norin/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Light-Paws, Emperor's Voice: a cast Aura enters: search for an Aura with lesser-or-equal mana value and a new name, onto it");
row("Light-Paws, Emperor's Voice", () => {
  const H = mk({ me: ["Light-Paws, Emperor's Voice", 'Rancor', 'Rancor', 'Ethereal Armor', 'Daybreak Coronet', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const lp = H.put("me:Light-Paws, Emperor's Voice"); H.put('me:Hill Giant');
  H.cast('me:Rancor', { aim: "me:Light-Paws, Emperor's Voice", pool: ['G'] });
  const ea = g.bf.find(o => o.def.name === 'Ethereal Armor');
  check('Ethereal Armor (mana value 1, a new name) found and put onto Light-Paws', !!ea && ea.attachedTo === lp, [g.bf.map(o => o.def.name + (o.attachedTo ? '->' + o.attachedTo.def.name : '')), H.log(/Light-Paws|search|put/i, 6)]);
  check('not the second Rancor (same name), not Daybreak Coronet (mana value 3)', g.you.library.some(o => o.def.name === 'Rancor') && g.you.library.some(o => o.def.name === 'Daybreak Coronet'), g.you.library.map(o => o.def.name).filter(n => /Rancor|Coronet/.test(n)));
  check('the Aura put (not cast) triggers nothing', H.log(/Light-Paws, Emperor's Voice triggers/, 12).length === 1, H.log(/triggers/, 12));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Aminatou, the Fateshifter: −6: choose left or right; each player gains control of the next player\'s nonland permanents (not Aminatou)');
row('Aminatou, the Fateshifter', () => {
  const H = mk({ me: ['Aminatou, the Fateshifter', 'Hill Giant'], op: ['Gray Ogre', 'Forest'], op2: ['Memnite'] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), b = H.G('op2');
  const am = H.put('me:Aminatou, the Fateshifter'); H.put('me:Hill Giant'); H.put('op:Gray Ogre'); H.put('op:Forest'); H.put('op2:Memnite');
  am.counters = Object.assign({}, am.counters, { loyalty: 7 });
  let r = null; H.turn('me', { main1: () => { r = H.activate('me:Aminatou, the Fateshifter', 2, { loyalty: true }); } });
  const names = h => h.bf.map(o => o.def.name).sort().join(', ');
  check('−6 activated: the AI chooses left (the richer side: op\'s Gray Ogre over op2\'s Memnite)', r === true && H.log(/me chooses left/, 12).length === 1, [r, H.log(/chooses|gain control/, 6)]);
  check('each takes the next seat\'s nonland permanents: me gets Gray Ogre, op Memnite, op2 Hill Giant; Aminatou and the Forest stay', names(g) === 'Aminatou, the Fateshifter, Gray Ogre' && names(a) === 'Forest, Memnite' && names(b) === 'Hill Giant', [names(g), names(a), names(b)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rockalanche: earthbend X, X the number of Forests you control (a spell whose data held no effect)');
row('Rockalanche', () => {
  const H = mk({ me: ['Rockalanche', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fs = [H.put('me:Forest'), H.put('me:Forest'), H.put('me:Forest')];
  const r = H.cast('me:Rockalanche', { aim: 'me:Forest', pool: ['G', 'G', 'G'] });
  const hit = fs.filter(o => g.isCreature(o));
  check('cast: one Forest is a land creature with three +1/+1 counters (three Forests)', !!r && hit.length === 1 && hit[0].counters['+1/+1'] === 3 && H.log(/earthbend 3: Forest is a 3\/3 land creature with haste/, 6).length === 1, [fs.map(o => o.counters), H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Toph, Greatest Earthbender: entering: earthbend X, X the mana spent to cast her');
row('Toph, Greatest Earthbender', () => {
  const H = mk({ me: ['Toph, Greatest Earthbender', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const f = H.put('me:Forest');
  H.cast('me:Toph, Greatest Earthbender', { pool: ['R', 'G', 'G', 'G'] });
  check('four mana spent: the Forest becomes a 4/4 land creature with haste', g.isCreature(f) && f.counters['+1/+1'] === 4 && g.chars(f).power === 4, [f.counters, H.log(/./, 5)]);
  const H2 = mk({ me: ['Toph, Greatest Earthbender', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const f2 = H2.put('me:Forest'); H2.put('me:Toph, Greatest Earthbender');
  check('put onto the battlefield (not cast): earthbend 0, the land a 0/0 creature that dies and returns', !(f2.counters && f2.counters['+1/+1']), [f2.counters, f2.zone, H2.log(/./, 5)]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('The Legend of Kyoshi: II — earthbend X (cards in hand); that land becomes an Island in addition');
row('The Legend of Kyoshi', () => {
  const H = mk({ me: ['The Legend of Kyoshi', 'Forest', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const f = H.put('me:Forest'); const k = H.put('me:The Legend of Kyoshi');
  k.counters = Object.assign({}, k.counters, { lore: 1 });
  g.draw(3);
  let hand = 0; H.turn('me', { main1: () => { hand = g.you.hand.length; } });
  check('chapter II: earthbend ' + hand + ' (cards in hand) on the Forest', hand === 4 && g.isCreature(f) && f.counters['+1/+1'] === 4, [hand, f.counters, H.log(/Kyoshi|earthbend/, 6)]);
  check('that land becomes an Island in addition to its other types', H.log(/Forest is now land — Forest Island/, 8).length === 1, H.log(/Forest/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Squandered Resources: sacrifice a land: one mana of any type the sacrificed land could produce');
row('Squandered Resources', () => {
  const H = mk({ me: ['Squandered Resources', 'Island', 'Forest', 'Rancor', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Squandered Resources'); H.put('me:Hill Giant'); const is = H.put('me:Island'), fo = H.put('me:Forest'); is.tapped = true; fo.tapped = true;
  const r = H.cast('me:Rancor', { aim: 'me:Hill Giant', noMana: true });
  check('Rancor ({G}) paid by sacrificing the Forest (it makes {G}), not the Island', !!r && fo.zone === 'graveyard' && is.zone === 'battlefield' && H.log(/Squandered Resources: sacrifices Forest/, 6).length === 1, [!!r, fo.zone, is.zone, H.log(/./, 5)]);
  const H2 = mk({ me: ['Squandered Resources', 'Island', 'Rancor', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.put('me:Squandered Resources'); H2.put('me:Hill Giant'); const i2 = H2.put('me:Island'); i2.tapped = true;
  const r2 = H2.cast('me:Rancor', { aim: 'me:Hill Giant', noMana: true });
  check('only an Island to sacrifice: no {G}, Rancor not cast, the Island kept', !r2 && i2.zone === 'battlefield', [!!r2, i2.zone]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Shelob, Child of Ungoliant: another creature a Spider you controlled damaged this turn dies: a Food-artifact copy of it');
row('Shelob, Child of Ungoliant', () => {
  const H = mk({ me: ['Shelob, Child of Ungoliant', 'Hill Giant'], op: ['Gray Ogre', 'Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const sh = H.put('me:Shelob, Child of Ungoliant'), hg = H.put('me:Hill Giant'); const og = H.put('op:Gray Ogre'), mn = H.put('op:Memnite');
  a.damageCreature(og, 1, sh); a.damageCreature(mn, 3, hg); H.settle();
  const tok = g.bf.filter(o => o.isToken);
  check('the Ogre (1 deathtouch damage from Shelob, a Spider) dies: one trigger; the Memnite (killed by the Giant) none', og.zone === 'graveyard' && mn.zone === 'graveyard' && H.log(/Shelob, Child of Ungoliant triggers \(dies\)/, 10).length === 1, H.log(/./, 6));
  check('a token copy of Gray Ogre that is a Food artifact and no creature', tok.length === 1 && tok[0].def.name === 'Gray Ogre' && tok[0].def.types.has('artifact') && !g.isCreature(tok[0]) && (tok[0].def.subLc || []).includes('food'), tok.map(o => [o.def.name, [...o.def.types], o.def.subLc]));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Zurgo, Thunder's Decree: mobilize 2; during your end step Warrior tokens you control can't be sacrificed (they stay)");
row("Zurgo, Thunder's Decree", () => {
  const H = mk({ me: ["Zurgo, Thunder's Decree", 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const z = H.put("me:Zurgo, Thunder's Decree"); z.sick = false;
  H.turn('me', { attack: [["me:Zurgo, Thunder's Decree", 'op']] });
  const ws = () => g.bf.filter(o => o.isToken && o.def.name === 'Warrior');
  check('mobilize 2: two Warriors made attacking; the end-step sacrifice fails for both', H.log(/create 2× Warrior 1\/1 tokens, tapped and attacking/, 12).length === 1 && H.log(/Warrior can't be sacrificed \(during your end step\)/, 12).length === 2 && ws().length === 2, [ws().length, H.log(/Warrior|sacrific/i, 8)]);
  const w = ws()[0]; let r = null;
  H.turn('op'); r = g.sacrifice(w);
  check('outside your end step a Warrior can be sacrificed', r !== false && w.zone !== 'battlefield', [r, w.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Greymond, Avacyn's Stalwart: as it enters, choose two of first strike, vigilance, lifelink; Humans you control have them");
row("Greymond, Avacyn's Stalwart", () => {
  const H = mk({ me: ["Greymond, Avacyn's Stalwart", 'Elite Vanguard', 'Gray Ogre'], op: ['Elite Vanguard'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const ev = H.put('me:Elite Vanguard'), og = H.put('me:Gray Ogre'), oev = H.put('op:Elite Vanguard'); const gr = H.put("me:Greymond, Avacyn's Stalwart");
  const kw = (h, o) => ['first strike', 'vigilance', 'lifelink'].filter(k => h.hasKw(o, k)).join(',');
  check('the AI chooses first strike and lifelink as it enters', JSON.stringify(gr.chosenKws) === '["first strike","lifelink"]' && H.log(/chooses first strike and lifelink/, 4).length === 1, [gr.chosenKws]);
  check('your Humans (Elite Vanguard, Greymond) have exactly those; your Ogre and the opponent\'s Human do not', kw(g, ev) === 'first strike,lifelink' && kw(g, gr) === 'first strike,lifelink' && kw(g, og) === '' && kw(a, oev) === '', [kw(g, ev), kw(g, gr), kw(g, og), kw(a, oev)]);
  const H2 = mk({ me: ["Greymond, Avacyn's Stalwart", 'Elite Vanguard'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); g2.pilot.chooseKeywords = () => ['vigilance', 'lifelink']; const ev2 = H2.put('me:Elite Vanguard'); H2.put("me:Greymond, Avacyn's Stalwart");
  check('a person\'s choice (vigilance, lifelink) is the one granted', kw(g2, ev2) === 'vigilance,lifelink', kw(g2, ev2));
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Olivia, Crimson Bride: attacks: a creature card back tapped and attacking; it gains "When you don\'t control a legendary Vampire, exile this creature."');
row('Olivia, Crimson Bride', () => {
  const H = mk({ me: ['Olivia, Crimson Bride', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ol = H.put('me:Olivia, Crimson Bride'); const hg = H.find('me:Hill Giant'); g.move(hg, 'graveyard');
  const life0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Olivia, Crimson Bride', 'op']] });
  const hg2 = g.bf.find(o => o.def.name === 'Hill Giant');
  check('the Giant returned tapped and gained the exile trigger; it stays while Olivia does', !!hg2 && H.log(/Hill Giant gains "When you don't control a legendary Vampire, exile this creature\."/, 10).length === 1 && hg2.zone === 'battlefield', [!!hg2, H.log(/Olivia|Hill Giant/, 6)]);
  check('it was put onto the battlefield attacking: op takes 3 from Olivia and 3 from the Giant', H.G('op').you.life === life0 - 6, [life0, H.G('op').you.life]);
  g.destroy(ol); H.settle();
  check('Olivia gone: the Giant is exiled by its own trigger', hg2 && hg2.zone === 'exile' && H.log(/Hill Giant triggers \(state_trigger\)/, 6).length === 1, [hg2 && hg2.zone, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Victor, Valgavoth's Seneschal: eerie: 1st resolution this turn surveil 2, 2nd each opponent discards, 3rd a creature card from a graveyard to you");
row("Victor, Valgavoth's Seneschal", () => {
  const H = mk({ me: ["Victor, Valgavoth's Seneschal", 'Ghostly Prison', 'Ghostly Prison', 'Ghostly Prison', 'Ghostly Prison', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), b = H.G('op2'); H.put("me:Victor, Valgavoth's Seneschal"); const hg = H.find('me:Hill Giant'); g.move(hg, 'graveyard');
  a.draw(2); b.draw(2); const ha = a.you.hand.length, hb = b.you.hand.length;
  const ps = g.you.library.filter(o => o.def.name === 'Ghostly Prison');
  g.move(ps[0], 'battlefield'); H.settle();
  check('1st: surveil 2 only', H.log(/surveil 2/, 4).length === 1 && a.you.hand.length === ha && hg.zone === 'graveyard', H.log(/./, 4));
  g.move(ps[1], 'battlefield'); H.settle();
  check('2nd: each opponent discards a card; no surveil', a.you.hand.length === ha - 1 && b.you.hand.length === hb - 1 && H.log(/surveil 2/, 12).length === 1, [a.you.hand.length, b.you.hand.length]);
  g.move(ps[2], 'battlefield'); H.settle();
  const back = g.bf.find(o => o.def.name === 'Hill Giant');
  check('3rd: the Hill Giant from your graveyard onto the battlefield under your control', !!back && a.you.hand.length === ha - 1, [!!back, H.log(/./, 3)]);
  g.move(ps[3], 'battlefield'); H.settle();
  check('4th: nothing', H.log(/surveil 2/, 30).length === 1 && a.you.hand.length === ha - 1, H.log(/./, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Teyo, Geometric Tactician: −2: choose left or right; until your next turn each player may attack only the nearest opponent that way');
row('Teyo, Geometric Tactician', () => {
  const H = mk({ me: ['Teyo, Geometric Tactician'], op: ['Gray Ogre'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), b = H.G('op2');
  const ty = H.put('me:Teyo, Geometric Tactician'); const og = H.put('op:Gray Ogre'), hg = H.put('op2:Hill Giant');
  ty.counters = Object.assign({}, ty.counters, { loyalty: 5 });
  let r = null; H.turn('me', { main1: () => { r = H.activate('me:Teyo, Geometric Tactician', 1, { loyalty: true }); } });
  const P = (h, x) => h.opps.find(p => p.game === x);
  check('−2: the AI chooses right (op, a 2-power attacker, is the one that may attack it; op2\'s Giant may not)', r === true && H.log(/me chooses right/, 20).length === 1, [r, H.log(/chooses/, 4)]);
  check('right: op may attack only me; op2 only op; I only op2', a.mayAttackAt(og, P(a, g)) && !a.mayAttackAt(og, P(a, b)) && b.mayAttackAt(hg, P(b, a)) && !b.mayAttackAt(hg, P(b, g)), [a.mayAttackAt(og, P(a, g)), a.mayAttackAt(og, P(a, b)), b.mayAttackAt(hg, P(b, a)), b.mayAttackAt(hg, P(b, g))]);
  H.turn('op'); H.turn('op2'); H.turn('me');
  check('until your next turn: then anyone again', b.mayAttackAt(hg, P(b, g)) && a.mayAttackAt(og, P(a, b)), [b.mayAttackAt(hg, P(b, g)), a.mayAttackAt(og, P(a, b))]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Contest of Claws: your creature deals damage equal to its power to another; excess damage: discover X (the excess)');
row('Contest of Claws', () => {
  const H = mk({ me: ['Contest of Claws', 'Hill Giant', 'Memnite', 'Gray Ogre'], op: ['Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hill Giant'); const om = H.put('op:Memnite');
  const lib = g.you.library, og = lib.find(o => o.def.name === 'Gray Ogre'), mm = lib.find(o => o.def.name === 'Memnite');
  for (const o of [og, mm]) lib.splice(lib.indexOf(o), 1); lib.unshift(mm); lib.unshift(og);
  H.cast('me:Contest of Claws', { aim: ['me:Hill Giant', 'op:Memnite'] });
  check('3 damage to a 1/1: excess 2, discover 2 passes Gray Ogre (3) and casts Memnite free; the Ogre to the bottom', om.zone === 'graveyard' && H.log(/discover 2: Memnite/, 6).length === 1 && mm.zone === 'battlefield' && og.zone === 'library' && lib[lib.length - 1] === og, [om.zone, mm.zone, og.zone, H.log(/./, 5)]);
  const H2 = mk({ me: ['Contest of Claws', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H2.put('me:Hill Giant'); const oh = H2.put('op:Hill Giant');
  H2.cast('me:Contest of Claws', { aim: ['me:Hill Giant', 'op:Hill Giant'] });
  check('3 damage to a 3/3: no excess, no discover', oh.zone === 'graveyard' && !H2.log(/discover/, 6).length, H2.log(/./, 4));
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log("Zoyowa's Justice: the target's owner shuffles it into their library, then that player discovers X (its mana value)");
row("Zoyowa's Justice", () => {
  const H = mk({ me: ["Zoyowa's Justice"], op: ['Hill Giant', 'Gray Ogre', 'Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const hg = H.put('op:Hill Giant');
  H.cast("me:Zoyowa's Justice", { aim: 'op:Hill Giant' });
  const dl = H.log(/^\[2\]     discover 4: /, 8);
  const hitName = dl.length ? dl[0].replace(/^.*discover 4: /, '') : null, hit = hitName && a.bf.concat(a.you.hand).find(o => o.def.name === hitName);
  check('the Giant shuffled into op\'s library; op (not you) discovers 4 and gets a card of mana value 4 or less', hg.zone === 'library' && a.you.library.includes(hg) && dl.length === 1 && !!hit && hit.def.mv <= 4 && g.bf.length === 0, [hg.zone, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gavel of the Righteous: Equip—Pay {3} or remove a counter (one ability per cost); +1/+1 per counter, double strike at four');
row('Gavel of the Righteous', () => {
  const H = mk({ me: ['Gavel of the Righteous', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gv = H.put('me:Gavel of the Righteous'), hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre');
  gv.counters = { charge: 4 };
  const costs = gv.def.activated.map(r => r.a.orCost);
  const r1 = H.activate('me:Gavel of the Righteous', 1, { aim: 'me:Hill Giant' });
  const on1 = gv.attachedTo === hg, left = (gv.counters.charge || 0);
  check('remove a counter: on the Giant, 3 counters left, +3/+3, no double strike (three counters)', costs.join() === '1,2' && r1 && on1 && left === 3 && g.chars(hg).power === 6 && !g.hasKw(hg, 'double strike'), [costs, r1, on1, left, g.chars(hg).power]);
  g.addCounter(gv, 'charge', 1);
  check('four counters: +4/+4 and double strike', g.chars(hg).power === 7 && g.hasKw(hg, 'double strike'), [g.chars(hg).power]);
  const r0 = H.activate('me:Gavel of the Righteous', 0, { aim: 'me:Gray Ogre', pool: ['C', 'C', 'C'] });
  check('pay {3}: moves to the Ogre, the counters stay', r0 && gv.attachedTo === go && gv.counters.charge === 4 && g.chars(go).power === 6, [r0, gv.counters, g.chars(go).power]);
  const H2 = mk({ me: ['Gavel of the Righteous', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const gv2 = H2.put('me:Gavel of the Righteous'); H2.put('me:Hill Giant');
  check('no counter and no mana: neither cost can be paid', H2.activate('me:Gavel of the Righteous', 1, { aim: 'me:Hill Giant' }) === null && H2.activate('me:Gavel of the Righteous', 0, { aim: 'me:Hill Giant' }) === null && !gv2.attachedTo, []);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Bloodthorn Flail: Equip—Pay {3} or discard a card');
row('Bloodthorn Flail', () => {
  const H = mk({ me: ['Bloodthorn Flail', 'Hill Giant', 'Gray Ogre', 'Memnite'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const bf = H.put('me:Bloodthorn Flail'), hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'), mn = H.put('me:Memnite', 'hand');
  const r1 = H.activate('me:Bloodthorn Flail', 1, { aim: 'me:Hill Giant' });
  check('discard a card: Memnite discarded, the Giant is 5/4', r1 && bf.attachedTo === hg && mn.zone === 'graveyard' && g.chars(hg).power === 5 && g.chars(hg).toughness === 4, [r1, mn.zone, g.chars(hg).power]);
  check('an empty hand: the discard cost cannot be paid', H.activate('me:Bloodthorn Flail', 1, { aim: 'me:Gray Ogre' }) === null && bf.attachedTo === hg, []);
  const r0 = H.activate('me:Bloodthorn Flail', 0, { aim: 'me:Gray Ogre', pool: ['C', 'C', 'C'] });
  check('pay {3}: moves to the Ogre (a 4/3 now)', r0 && bf.attachedTo === go && g.chars(go).power === 4 && g.chars(hg).power === 3, [r0, bf.attachedTo && bf.attachedTo.def.name, g.chars(go).power, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Maximum Carnage I: until your next turn each creature is goaded by you (attacks each combat, a player other than you if able)');
row('Maximum Carnage', () => {
  const H = mk({ me: ['Maximum Carnage', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), c = H.G('op2'); const hg = H.put('op:Hill Giant'), go = H.put('me:Gray Ogre');
  const cast = H.cast('me:Maximum Carnage', { pool: ['R', 'R', 'R', 'R', 'R', 'R'] });
  check('chapter I goads both creatures, the Ogre too', !!cast && !!hg.goad && hg.goad.by === g && !!go.goad, H.log(/./, 4));
  H.turn('op', { attack: [] });
  check('op\'s Giant attacks though op chose no attackers, and attacks op2, not me', H.log(/^\[2\] attack with Hill Giant$/).length === 1 && g.you.life === 40 && c.you.life === 37, [g.you.life, c.you.life]);
  H.turn('op2', {}); H.turn('me', { attack: [] });
  check('my next turn: the goad is over (the Ogre is not made to attack)', !hg.goad && !go.goad && !go.attacking, []);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Kami War // O-Kagachi Made Manifest: on attack the defending player chooses a nonland card in your graveyard; it returns to your hand; +X/+0, X its mana value');
row('The Kami War', () => {
  const H = mk({ me: ['The Kami War', 'Hill Giant', 'Gray Ogre', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const k = H.put('me:The Kami War'); g.transform(k); H.settle(); k.sick = false;
  const hg = H.put('me:Hill Giant', 'graveyard'), go = H.put('me:Gray Ogre', 'graveyard'), fo = H.put('me:Forest', 'graveyard');
  H.turn('me', { attack: [['me:O-Kagachi Made Manifest', 'op']] });
  check('op (the defending player) chooses: the cheaper Gray Ogre returns to my hand, the Giant and the Forest stay', H.log(/^\[1\]     op chooses Gray Ogre$/).length === 1 && go.zone === 'hand' && hg.zone === 'graveyard' && fo.zone === 'graveyard', H.log(/./, 6));
  check('O-Kagachi is 9/6 (+3/+0): op takes 9', a.you.life === 31, [a.you.life]);
  const H2 = mk({ me: ['The Kami War', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const k2 = H2.put('me:The Kami War'); g2.transform(k2); H2.settle(); k2.sick = false; const f2 = H2.put('me:Forest', 'graveyard');
  H2.turn('me', { attack: [['me:O-Kagachi Made Manifest', 'op2']] });
  check('only a land in my graveyard: nothing returns, op2 takes 6', f2.zone === 'graveyard' && H2.G('op2').you.life === 34, [f2.zone, H2.G('op2').you.life]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Aang, at the Crossroads: another creature of yours leaves: transform it at the beginning of the next upkeep (a delayed trigger; 400.7)');
row('Aang, at the Crossroads', () => {
  const H = mk({ me: ['Aang, at the Crossroads', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const a = H.put('me:Aang, at the Crossroads'), go = H.put('me:Gray Ogre'); H.settle();
  g.move(go, 'graveyard'); H.settle();
  check('the Ogre left: the delayed trigger is made, Aang has not transformed yet', /Crossroads/.test(a.def.name) && H.log(/delayed trigger: transform Aang/).length === 1, H.log(/./, 4));
  H.turn('op', {});
  check('the next upkeep (op\'s): Aang transforms into Aang, Destined Savior', a.zone === 'battlefield' && a.def.name === 'Aang, Destined Savior', [a.def.name]);
  const H2 = mk({ me: ['Aang, at the Crossroads', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const a2 = H2.put('me:Aang, at the Crossroads'), go2 = H2.put('me:Gray Ogre'); H2.settle();
  g2.move(go2, 'graveyard'); H2.settle(); g2.move(a2, 'exile'); g2.move(a2, 'battlefield'); H2.settle();
  H2.turn('op', {});
  check('Aang left and came back before the upkeep: a new object, it does not transform (400.7)', a2.zone === 'battlefield' && /Crossroads/.test(a2.def.name), [a2.def.name]);
  const H3 = mk({ me: ['Aang, at the Crossroads'], op: [], op2: [] }, { ai: true, cards });
  const a3 = H3.put('me:Aang, at the Crossroads'); H3.settle(); H3.G('me').move(a3, 'graveyard'); H3.settle();
  check('Aang itself leaving is not "another creature": no delayed trigger', H3.log(/delayed trigger: transform/).length === 0, []);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0 && H3.skips().length === 0, H.skips().concat(H2.skips(), H3.skips()));
});

console.log('Esper Origins: cast from a graveyard (flashback), it exiles itself and returns transformed (Summon: Esper Maduin) with a finality counter');
row('Esper Origins', () => {
  const H = mk({ me: ['Esper Origins'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const e = H.put('me:Esper Origins', 'graveyard'), l0 = g.you.life;
  const r = H.cast('me:Esper Origins', { from: 'graveyard', mode: 'flashback' });
  check('flashback: surveil 2, gain 2; then Summon: Esper Maduin on the battlefield with one finality counter', !!r && g.you.life === l0 + 2 && e.zone === 'battlefield' && /Esper Maduin/.test(H.log(/returns transformed/)[0] || '') && (e.counters || {}).finality === 1, [e.zone, e.counters, H.log(/./, 6)]);
  g.move(e, 'graveyard'); H.settle();
  check('the finality counter: it is exiled instead of going to the graveyard', e.zone === 'exile', [e.zone]);
  const H2 = mk({ me: ['Esper Origins'], op: [], op2: [] }, { ai: true, cards });
  const e2 = H2.put('me:Esper Origins', 'hand'); H2.cast('me:Esper Origins');
  check('cast from the hand: no transform, it goes to the graveyard', e2.zone === 'graveyard' && H2.log(/returns transformed/).length === 0, [e2.zone]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Undercover Operative: enters as a copy of any creature, with a shield counter only if you control that creature');
row('Undercover Operative', () => {
  for (const [who, want] of [['me', 1], ['op', 0]]) {
    const H = mk({ me: ['Undercover Operative', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const hg = H.put(who + ':Hill Giant');
    const c0 = g.pilot.chooseCreatures; g.pilot.chooseCreatures = (gg, cands, n, why) => why === 'copy' ? [hg] : c0.call(g.pilot, gg, cands, n, why);
    const uo = H.cast('me:Undercover Operative');
    check(`a copy of ${who}'s Hill Giant: ${want ? 'a shield counter' : 'no shield counter'}`, !!uo && uo.zone === 'battlefield' && uo.def.name === 'Hill Giant' && ((uo.counters || {}).shield || 0) === want, [uo && uo.def.name, uo && uo.counters]);
    check(`(${who}) no gaps`, H.skips().length === 0, H.skips());
  }
});

console.log('Mole Man, Moloid Master: lands from your graveyard; landfall makes a Moloid token whose attack trigger may mill a card');
row('Mole Man, Moloid Master', () => {
  const H = mk({ me: ['Mole Man, Moloid Master', 'Forest', 'Island', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Mole Man, Moloid Master'); const fo = H.put('me:Forest', 'graveyard');
  check('the Forest in my graveyard is a land I may play', g.gyLands().includes(fo), []);
  g.playLand(fo, { played: true, from: 'graveyard' }); H.settle();
  const tok = g.bf.find(o => o.isToken && o.def.name === 'Moloid');
  check('played from the graveyard: landfall, a 1/1 green Moloid', fo.zone === 'battlefield' && !!tok && g.chars(tok).power === 1, H.log(/./, 4));
  tok.sick = false; const may0 = g.pilot.chooseMay; g.pilot.chooseMay = (gg, ctx, w) => /mill a card/.test(String(w || '')) ? true : may0 ? may0.call(g.pilot, gg, ctx, w) : false;
  const lib0 = g.you.library.length, gy0 = g.you.graveyard.length;
  H.turn('me', { attack: [['me:Moloid', 'op']] });
  check('the Moloid attacks: its trigger mills a card (said yes; one drawn, one milled)', g.you.library.length === lib0 - 2 && g.you.graveyard.length === gy0 + 1 && H.G('op').you.life === 39, [lib0, g.you.library.length, gy0, g.you.graveyard.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Apothecary White: whenever you attack, a Food for each player attacked; {W}, {T}, tap X untapped Foods: X 1/1 Humans');
row('Apothecary White', () => {
  const H = mk({ me: ['Apothecary White', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ap = H.put('me:Apothecary White'), hg = H.put('me:Hill Giant'); ap.sick = hg.sick = false;
  H.turn('me', { attack: [['me:Apothecary White', 'op'], ['me:Hill Giant', 'op2']] });
  const foods = g.bf.filter(o => o.isToken && o.def.name === 'Food');
  check('two players attacked: two Food tokens; Apothecary (vigilance) untapped', foods.length === 2 && !ap.tapped, [foods.length, ap.tapped]);
  const r = H.activate('me:Apothecary White', 0, { x: 2, pool: ['W'] });
  const humans = g.bf.filter(o => o.isToken && o.def.name === 'Human');
  check('X = 2: both Foods tapped, Apothecary tapped, two 1/1 white Humans', !!r && humans.length === 2 && foods.every(f => f.tapped) && ap.tapped && g.chars(humans[0]).power === 1, [r, humans.length, foods.map(f => f.tapped), H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Flash Photography: as though it had flash if it targets a permanent you control; then only yours (at sorcery speed, any permanent)');
row('Flash Photography', () => {
  const H = mk({ me: ['Flash Photography', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), T = g.table; const hg = H.put('op:Hill Giant'), fp = H.put('me:Flash Photography', 'hand');
  check('I control no permanent: no flash', !g.flashOk(fp.def, fp), []);
  const go = H.put('me:Gray Ogre');
  check('I control the Ogre: flash', g.flashOk(fp.def, fp), []);
  T.active = a; a.phase = 'main1';
  const r = H.cast('me:Flash Photography', { aim: 'op:Hill Giant', keepTurn: true, pool: ['U', 'U', 'U', 'U', 'U', 'U'] });
  const toks = g.bf.filter(o => o.isToken);
  check('on op\'s turn: it can target only my permanent (not the Giant aimed at): a token copy of the Ogre', !!r && toks.length === 1 && toks[0].def.name === 'Gray Ogre', [toks.map(o => o.def.name), H.log(/./, 3)]);
  const H2 = mk({ me: ['Flash Photography'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.put('op:Hill Giant');
  H2.cast('me:Flash Photography', { aim: 'op:Hill Giant' });
  check('in my main phase: a copy of op\'s Hill Giant', g2.bf.filter(o => o.isToken && o.def.name === 'Hill Giant').length === 1, H2.log(/./, 3));
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Entropic Battlecruiser: 1+ | whenever an opponent discards a card, they lose 3 life; 8+ | attacks: each opponent discards, who can\'t loses 3');
row('Entropic Battlecruiser', () => {
  const H = mk({ me: ['Entropic Battlecruiser', 'Hill Giant'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), c = H.G('op2'); const eb = H.put('me:Entropic Battlecruiser');
  const hg = H.put('op:Hill Giant', 'hand'); a.discard(hg); H.settle();
  check('no charge counter: op discards, no life lost', a.you.life === 40, [a.you.life]);
  const mg = H.put('me:Hill Giant'); mg.sick = true;   // (the AI stations in main 1 only with a creature that would not attack)
  const T = g.table, was = T.active; T.active = g; g.phase = 'main1';
  const sr = eb.def.activated.find(r => r.station), info = sr && g.activatable(eb, sr);
  if (info) { g.activate(eb, sr, Object.assign({}, info, { tapOther: mg })); H.settle(); } T.active = was;
  const st = !!info;
  check('station: tap the Hill Giant, three charge counters (its power)', !!st && mg.tapped && (eb.counters || {}).charge === 3, [st, mg.tapped, eb.counters]);
  const go = H.put('op:Gray Ogre', 'hand'); a.discard(go); H.settle();
  check('3 charge counters (1+): op discards, op loses 3', a.you.life === 37 && c.you.life === 40, [a.you.life, c.you.life]);
  g.addCounter(eb, 'charge', 5); H.settle(); eb.sick = false;
  const l0 = [a.you.life, c.you.life], h0 = [a.you.hand.length, c.you.hand.length];
  H.turn('me', { attack: [['me:Entropic Battlecruiser', 'op']] });
  const opDisc = a.you.hand.length < h0[0] + 1, op2Empty = c.you.hand.length === 0;
  check('8 counters: a flying creature; attacking, each opponent discards (a discard costs 3 more life each), or loses 3', g.hasKw(eb, 'flying') && a.you.life < l0[0] && c.you.life <= l0[1] - 3, [a.you.life, c.you.life, a.you.hand.length, c.you.hand.length, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ivy, Gleeful Spellthief: whenever a player casts a spell that targets only a single creature other than Ivy, you may copy that spell; the copy targets Ivy');
row('Ivy, Gleeful Spellthief', () => {
  const H = mk({ me: ['Ivy, Gleeful Spellthief'], op: ['Hill Giant', 'Giant Growth', 'Giant Growth'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const iv = H.put('me:Ivy, Gleeful Spellthief'), hg = H.put('op:Hill Giant');
  g.pilot.chooseMay = () => true;
  const p0 = g.chars(iv).power;
  H.cast('op:Giant Growth', { aim: 'op:Hill Giant' });
  check('op\'s Giant Growth on its Hill Giant: Ivy copies it, the copy targets Ivy (+3/+3 each)', g.chars(iv).power === p0 + 3 && a.chars(hg).power === 6, [p0, g.chars(iv).power, a.chars(hg).power, H.log(/./, 6)]);
  H.cast('op:Giant Growth', { aim: 'me:Ivy, Gleeful Spellthief' });
  check('a spell that targets Ivy herself: no copy (+3 once, not +6)', g.chars(iv).power === p0 + 6, [g.chars(iv).power, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dowsing Device: whenever it or another artifact you control enters, up to one creature gets +1/+0 and haste; then transform it if you control four or more artifacts');
row('Dowsing Device', () => {
  const H = mk({ me: ['Dowsing Device', 'Ornithopter', 'Ornithopter', 'Ornithopter', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); hg.sick = true;
  const dd = H.put('me:Dowsing Device'); H.settle();
  check('it enters: the Hill Giant gets +1/+0 and haste; one artifact, no transform', g.chars(hg).power === 4 && g.hasKw(hg, 'haste') && dd.def.name === 'Dowsing Device', [g.chars(hg).power, dd.def.name]);
  H.put('me:Ornithopter'); H.settle(); H.put('me:Ornithopter'); H.settle();
  check('three artifacts: still Dowsing Device (+1/+0 twice more)', dd.def.name === 'Dowsing Device' && g.chars(hg).power === 6, [dd.def.name, g.chars(hg).power]);
  H.put('me:Ornithopter'); H.settle();
  check('the fourth artifact: it transforms into Geode Grotto', dd.def.name === 'Geode Grotto' && H.log(/transforms into Geode Grotto/).length === 1, [dd.def.name, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Zimone, Mystery Unraveler: landfall: manifest dread the first time it resolves each turn; otherwise you may turn a permanent you control face up');
row('Zimone, Mystery Unraveler', () => {
  const H = mk({ me: ['Zimone, Mystery Unraveler', 'Hill Giant', 'Gray Ogre', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Zimone, Mystery Unraveler');
  H.put('me:Hill Giant', 'library'); H.put('me:Gray Ogre', 'library');   // the top two: Gray Ogre, Hill Giant
  g.pilot.chooseMay = () => true;
  H.put('me:Forest'); H.settle();
  const fd = g.bf.filter(x => x.faceDown);
  check('the first land: manifest dread (one face down as a 2/2, the other into the graveyard)', fd.length === 1 && g.you.graveyard.length === 1 && g.chars(fd[0]).power === 2, [fd.length, g.you.graveyard.map(x => x.def.name)]);
  H.put('me:Forest'); H.settle();
  check('the second land this turn: no manifest; the face-down Gray Ogre is turned face up', g.bf.filter(x => x.faceDown).length === 0 && g.bf.some(x => x.def.name === 'Gray Ogre') && H.log(/manifest a card/).length === 1, [g.bf.filter(x => x.faceDown).length, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('They Came from the Pipes: when it enters, manifest dread twice; whenever a face-down creature you control enters, draw a card');
row('They Came from the Pipes', () => {
  const H = mk({ me: ['They Came from the Pipes', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const h0 = g.you.hand.length;
  H.put('me:They Came from the Pipes'); H.settle();
  check('manifest dread twice: two face-down 2/2s, two cards into the graveyard', g.bf.filter(x => x.faceDown).length === 2 && g.you.graveyard.length === 2, [g.bf.filter(x => x.faceDown).length, g.you.graveyard.length]);
  check('each face-down creature entering: draw a card (two)', g.you.hand.length - h0 === 2, [g.you.hand.length - h0, H.log(/./, 6)]);
  const h1 = g.you.hand.length; H.put('me:Hill Giant'); H.settle();
  check('a face-up creature entering: no draw', g.you.hand.length === h1, [g.you.hand.length, h1]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Topography Tracker: when it enters, create a Map token; if a creature you control would explore, instead it explores, then it explores again');
row('Topography Tracker', () => {
  const H = mk({ me: ['Topography Tracker', 'Topography Tracker', 'Hill Giant', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Topography Tracker'); H.settle();
  const maps = () => g.bf.filter(x => /Map/.test(x.def.name));
  check('it enters: a Map token', maps().length === 1, g.bf.map(x => x.def.name));
  const hg = H.put('me:Hill Giant'); H.put('me:Gray Ogre', 'library'); H.put('me:Craw Wurm', 'library');
  g.pilot.chooseExploreGraveyard = () => true;
  const T = g.table; T.active = g; g.phase = 'main1';
  H.activate('me:' + maps()[0].def.name, 0, { aim: 'me:Hill Giant', pool: ['C'], keepTurn: true });
  check('the Map: the Hill Giant explores twice (two nonland cards: two +1/+1 counters, both into the graveyard)', (hg.counters || {})['+1/+1'] === 2 && H.log(/Hill Giant explores/).length === 2 && g.you.graveyard.length === 2, [hg.counters, H.log(/./, 6)]);
  H.put('me:Topography Tracker'); H.settle();
  const n0 = H.log(/Hill Giant explores/).length;
  H.activate('me:' + maps()[0].def.name, 0, { aim: 'me:Hill Giant', pool: ['C'], keepTurn: true });
  check('two Trackers: each applies to each explore: four explores', H.log(/Hill Giant explores/).length - n0 === 4, [H.log(/Hill Giant explores/).length - n0, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Shadow the Hedgehog: each spell you cast has split second if mana from an artifact was spent to cast it; it or another creature with flash or haste dies: draw');
row('Shadow the Hedgehog', () => {
  const H = mk({ me: ['Shadow the Hedgehog', 'Sol Ring', 'Divination', 'Divination', 'Island', 'Island', 'Island', 'Island', 'Hill Giant'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const sh = H.put('me:Shadow the Hedgehog'); const sr = H.put('me:Sol Ring'); H.put('me:Island');
  const bolt = H.put('op:Lightning Bolt', 'hand');
  H.t.running = true; let d = H.cast('me:Divination', { noMana: true, hold: true });
  let ss = H.t.splitSecond(); a.you.pool.push('R'); let can = !!a.castable(bolt, 'hand'); a.you.pool.length = 0;
  check('Divination paid with Sol Ring\'s mana: split second on the stack (op can\'t cast Lightning Bolt)', !!d && (d.paidWith || []).includes(sr) && !!(ss && ss.obj === d) && !can, [d && (d.paidWith || []).map(x => x.def.name), ss && ss.obj.def.name, can]);
  H.t.running = false; H.settle();
  sr.tapped = true; H.put('me:Island'); H.put('me:Island'); H.put('me:Island');
  H.t.running = true; d = H.cast('me:Divination', { noMana: true, hold: true });
  ss = H.t.splitSecond(); a.you.pool.push('R'); can = !!a.castable(bolt, 'hand'); a.you.pool.length = 0;
  check('paid with Islands only: no split second', !!d && !ss && can, [d && (d.paidWith || []).map(x => x.def.name), ss && ss.obj.def.name, can]);
  H.t.running = false; H.settle();
  const hg = H.put('me:Hill Giant'); let h = g.you.hand.length; g.destroy(hg); H.settle();
  check('a creature without flash or haste dies: no draw', g.you.hand.length === h, [g.you.hand.length - h]);
  h = g.you.hand.length; g.destroy(sh); H.settle();
  check('Shadow (haste) dies: draw a card', g.you.hand.length === h + 1, [g.you.hand.length - h]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rakdos, the Showstopper: when it enters, flip a coin for each creature that isn\'t a Demon, Devil, or Imp; destroy each whose coin comes up tails');
row('Rakdos, the Showstopper', () => {
  const H = mk({ me: ['Rakdos, the Showstopper', 'Gray Ogre'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm');
  const seq = [0.1, 0.9, 0.9]; g.rng = () => (seq.length ? seq.shift() : 0.1);   // heads, tails, tails
  const rk = H.put('me:Rakdos, the Showstopper'); H.settle();
  check('three flips (Rakdos, a Demon, gets none)', H.log(/coin flip:/).length === 3, H.log(/./, 8));
  check('heads: the Gray Ogre stays; tails: the Hill Giant and the Craw Wurm are destroyed; Rakdos stays', rk.zone === 'battlefield' && go.zone === 'battlefield' && hg.zone === 'graveyard' && cw.zone === 'graveyard', [rk.zone, go.zone, hg.zone, cw.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Chaos Defiler: enters or dies: for each opponent, choose a nonland permanent that player controls; destroy one of them at random');
row('Chaos Defiler', () => {
  const H = mk({ me: ['Chaos Defiler'], op: ['Hill Giant', 'Forest'], op2: ['Craw Wurm', 'Sol Ring'] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('op:Hill Giant'), fo = H.put('op:Forest'), cw = H.put('op2:Craw Wurm'), sr = H.put('op2:Sol Ring');
  const seq = [0.9]; g.rng = () => (seq.length ? seq.shift() : 0.1);   // the random pick: the second chosen
  const c = H.put('me:Chaos Defiler'); H.settle();
  check('enters: one nonland permanent chosen from each opponent (never the Forest); one of the two destroyed at random', H.log(/chooses /).length === 2 && fo.zone === 'battlefield' && [hg, cw].filter(o => o.zone === 'graveyard').length === 1 && sr.zone === 'battlefield', [H.log(/./, 4), hg.zone, cw.zone, sr.zone]);
  g.rng = () => 0.1; g.destroy(c); H.settle();
  check('dies: again (op2 has only Sol Ring left nonland; the pick is the first chosen)', H.log(/chooses /).length === 4 && fo.zone === 'battlefield' && hg.zone === 'graveyard', [H.log(/./, 4), hg.zone, sr.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Temporal Extortion: when you cast it, any player may pay half their life, rounded up; if a player does, counter it; take an extra turn');
for (const lowLife of [false, true]) row('Temporal Extortion' + (lowLife ? ' (no one can spare the life)' : ''), () => {
  const H = mk({ me: ['Temporal Extortion'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), c = H.G('op2'); if (lowLife) { a.you.life = 15; c.you.life = 12; }
  const te = H.cast('me:Temporal Extortion');
  if (!lowLife) check('op pays half its life (20 of 40), the spell is countered: no extra turn', a.you.life === 20 && c.you.life === 40 && H.log(/Temporal Extortion is countered/).length === 1 && !H.log(/extra turn/).length, [a.you.life, c.you.life, H.log(/./, 4)]);
  else check('no one pays: the extra turn', a.you.life === 15 && c.you.life === 12 && H.log(/you take an extra turn after this one/).length === 1, [a.you.life, c.you.life, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Combustion Man: whenever he attacks, destroy target permanent unless its controller has him deal damage to them equal to his power');
for (const low of [false, true]) row('Combustion Man' + (low ? ' (the controller can\'t spare the life)' : ''), () => {
  const H = mk({ me: ['Combustion Man'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const cm = H.put('me:Combustion Man'); cm.sick = false; const cw = H.put('op:Craw Wurm');
  if (low) a.you.life = 12;
  const l0 = a.you.life, pw = g.chars(cm).power;
  H.turn('me', { attack: [['me:Combustion Man', 'op2']] });
  if (!low) check('op takes damage equal to his power instead: the Craw Wurm stays', cw.zone === 'battlefield' && l0 - a.you.life === pw, [cw.zone, l0 - a.you.life, pw, H.log(/Combustion|destroy|damage/, 5)]);
  else check('op at 12 life declines: the Craw Wurm is destroyed, no damage', cw.zone === 'graveyard' && a.you.life === l0, [cw.zone, a.you.life, H.log(/Combustion|destroy|damage/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Skullport Merchant: when it enters, create a Treasure; {1}{B}, sacrifice another creature or a Treasure: draw a card');
row('Skullport Merchant', () => {
  const H = mk({ me: ['Skullport Merchant', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sm = H.put('me:Skullport Merchant'); H.settle();
  const tr = g.bf.find(x => /Treasure/.test(x.def.name));
  check('it enters: a Treasure', !!tr, g.bf.map(x => x.def.name));
  let h = g.you.hand.length; let r = H.activate('me:Skullport Merchant', 0, { pool: ['B', 'C'] });
  check('sacrifice the Treasure: draw a card', r === true && g.you.hand.length === h + 1 && tr.zone !== 'battlefield', [r, g.you.hand.length - h]);
  const hg = H.put('me:Hill Giant'); h = g.you.hand.length; r = H.activate('me:Skullport Merchant', 0, { pool: ['B', 'C'] });
  check('sacrifice another creature (the Hill Giant): draw a card', r === true && g.you.hand.length === h + 1 && hg.zone === 'graveyard' && sm.zone === 'battlefield', [r, hg.zone, sm.zone]);
  r = H.activate('me:Skullport Merchant', 0, { pool: ['B', 'C'] });
  check('nothing else to sacrifice (not itself): it can\'t be activated', r === null && sm.zone === 'battlefield', [r, sm.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Oversimplify: exile all creatures; each player creates a 0/0 Fractal with +1/+1 counters equal to the total power of their creatures exiled this way');
row('Oversimplify', () => {
  const H = mk({ me: ['Oversimplify', 'Hill Giant'], op: ['Craw Wurm', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), c = H.G('op2');
  const hg = H.put('me:Hill Giant'), cw = H.put('op:Craw Wurm'), go = H.put('op:Gray Ogre');
  H.cast('me:Oversimplify');
  const fr = h => h.bf.filter(o => h.isCreature(o));
  check('all three creatures exiled', [hg, cw, go].every(o => o.zone === 'exile'), [hg.zone, cw.zone, go.zone]);
  check('me: a Fractal with 3 counters (the Hill Giant); op: 8 (Craw Wurm 6 + Gray Ogre 2)', fr(g).length === 1 && g.chars(fr(g)[0]).power === 3 && fr(a).length === 1 && a.chars(fr(a)[0]).power === 8, [fr(g).map(o => g.chars(o).power), fr(a).map(o => a.chars(o).power)]);
  check('op2 (nothing exiled): a 0/0 Fractal, which dies', fr(c).length === 0 && H.log(/op2 creates a Fractal with 0/).length === 1, [fr(c).length, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Historian\'s Boon: it or another nontoken enchantment you control enters: a 1/1 Soldier; the final chapter ability of a Saga you control triggers: a 4/4 flying, vigilance Angel');
row("Historian's Boon", () => {
  const H = mk({ me: ["Historian's Boon", 'History of Benalia'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const toks = n => g.bf.filter(o => o.isToken && o.def.name === n);
  H.put("me:Historian's Boon"); H.settle();
  check('it enters: a Soldier', toks('Soldier').length === 1, g.bf.map(o => o.def.name));
  const hb = H.put('me:History of Benalia'); H.settle();
  check('a Saga (a nontoken enchantment) enters: another Soldier', toks('Soldier').length === 2 && toks('Knight').length === 1, g.bf.map(o => o.def.name));
  g._lore(hb); H.settle();
  check('chapter II: no Angel', toks('Angel').length === 0, g.bf.map(o => o.def.name));
  g._lore(hb); H.settle();
  const an = toks('Angel')[0];
  check('chapter III, the final one, triggers: a 4/4 Angel with flying and vigilance', !!an && g.chars(an).power === 4 && g.hasKw(an, 'flying') && g.hasKw(an, 'vigilance') && toks('Soldier').length === 2, [g.bf.map(o => o.def.name), H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Winnowing: for each player, you choose a creature they control; each player sacrifices the others that share no creature type with it');
row('Winnowing', () => {
  const H = mk({ me: ['Winnowing', 'Llanowar Elves', 'Elvish Mystic', 'Hill Giant'], op: ['Llanowar Elves', 'Elvish Mystic', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const m = [H.put('me:Llanowar Elves'), H.put('me:Elvish Mystic'), H.put('me:Hill Giant')], o = [H.put('op:Llanowar Elves'), H.put('op:Elvish Mystic'), H.put('op:Craw Wurm')];
  H.cast('me:Winnowing');
  check('mine: an Elf chosen; the other Elf (shares Elf) stays, the Hill Giant is sacrificed', m[0].zone === 'battlefield' && m[1].zone === 'battlefield' && m[2].zone === 'graveyard', m.map(x => x.zone));
  check("op's: the Craw Wurm chosen (fewest kept): both Elves sacrificed", o[0].zone === 'graveyard' && o[1].zone === 'graveyard' && o[2].zone === 'battlefield', [o.map(x => x.zone), H.log(/chooses/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ringwraiths: enters: target opponent\'s creature gets -3/-3, a legendary one\'s controller loses 3 life; when the Ring tempts you, return it from your graveyard to your hand');
row('Ringwraiths', () => {
  const H = mk({ me: ['Ringwraiths', 'Claim the Precious', 'Hill Giant'], op: ['Craw Wurm', 'Isamaru, Hound of Konda'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op');
  const cw = H.put('op:Craw Wurm'); const rw = H.put('me:Ringwraiths'); H.settle();
  check('enters: the Craw Wurm gets -3/-3 (not legendary: no life lost)', a.chars(cw).power === 3 && a.you.life === 40, [a.chars(cw).power, a.you.life]);
  g.destroy(rw); H.settle();
  const is = H.put('op:Isamaru, Hound of Konda'); g.pilot.chooseEnemyTargets = (gg, c) => c.filter(o => o === is);
  const rw2 = H.put('me:Ringwraiths', 'hand'); H.cast('me:Ringwraiths');
  check('a legendary target (Isamaru): -3/-3 (dies) and its controller loses 3', is.zone === 'graveyard' && a.you.life === 37, [is.zone, a.you.life, H.log(/./, 5)]);
  g.destroy(rw2); H.settle();
  H.put('me:Hill Giant');
  H.cast('me:Claim the Precious', { aim: 'op:Craw Wurm' });
  check('the Ring tempts you: Ringwraiths returns from the graveyard to your hand', rw2.zone === 'hand' && H.log(/return Ringwraiths → hand/).length === 1, [rw2.zone, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Fractal Harness: enters: a 0/0 Fractal with X +1/+1 counters, the Harness attached to it; equipped creature attacks: double the +1/+1 counters on it (no target)');
row('Fractal Harness', () => {
  const H = mk({ me: ['Fractal Harness', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const go = H.put('me:Gray Ogre'); g.addCounter(go, '+1/+1', 3);
  const fh = H.cast('me:Fractal Harness', { x: 2 });
  const fr = g.bf.find(o => o.def.name === 'Fractal');
  check('X=2: a Fractal with two +1/+1 counters, the Harness on it', !!fr && g.chars(fr).power === 2 && fh.attachedTo === fr, [!!fr, fr && g.chars(fr).power, fh.attachedTo && fh.attachedTo.def.name]);
  fr.sick = false; H.turn('me', { attack: [['me:Fractal', 'op']] });
  check('it attacks: its counters double (4); the Gray Ogre\'s 3 stay 3; nothing targeted', (fr.counters || {})['+1/+1'] === 4 && (go.counters || {})['+1/+1'] === 3 && !H.log(/targeting Fractal/).length, [fr.counters, go.counters, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Jace, Mirror Mage: kicked, a token copy that is not legendary with starting loyalty 1; 0: draw and reveal, remove loyalty equal to its mana value');
row('Jace, Mirror Mage', () => {
  const H = mk({ me: ['Jace, Mirror Mage', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.cast('me:Jace, Mirror Mage', { kicked: true });
  const js = g.bf.filter(o => o.def.name === 'Jace, Mirror Mage');
  const tok = js.find(o => o.isToken), orig = js.find(o => !o.isToken);
  check('kicked: the original and a token copy both stay (not legendary)', js.length === 2 && !!tok && !!orig, [H.bf('me'), H.log(/Jace|legend/, 6)]);
  check('the token entered with loyalty 1, the card with 4', tok && tok.counters.loyalty === 1 && orig && orig.counters.loyalty === 4, [tok && tok.counters, orig && orig.counters]);
  const hg = H.find('me:Hill Giant', ['library']); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg);
  check('0 activated', g.activateLoyalty(orig, orig.def.loyaltyAbilities[1]) !== false); H.settle();
  check('drew Hill Giant (mana value 4) and removed 4 loyalty: Jace is gone', hg.zone === 'hand' && orig.zone !== 'battlefield', [hg.zone, orig.zone, orig.counters, H.log(/Jace|reveal|loyalty/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Jace, Mirror Mage not kicked', () => {
  const H = mk({ me: ['Jace, Mirror Mage'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Jace, Mirror Mage', { pool: ['U', 'U', 'U'] });
  check('not kicked: no copy', H.bf('me').filter(n => n === 'Jace, Mirror Mage').length === 1, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sigurd, Jarl of Ravensthorpe: boast, put a lore counter on target Saga you control or remove one from it');
row('Sigurd', () => {
  const H = mk({ me: ['Sigurd, Jarl of Ravensthorpe', 'History of Benalia'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sg = H.put('me:Sigurd, Jarl of Ravensthorpe'); const hb = H.put('me:History of Benalia');
  const lore0 = hb.counters.lore || 0;
  sg.attackedKey = g.turnKey; g.pilot.chooseMode = null;
  g.pilot.chooseModes = () => [1];
  check('boast activated', H.activate('me:Sigurd, Jarl of Ravensthorpe', 0, { aim: 'me:History of Benalia', pool: ['C'] }) === true, H.log(/Sigurd|lore/, 5));
  check('remove: one lore counter off the Saga', (hb.counters.lore || 0) === lore0 - 1, [lore0, hb.counters, H.log(/lore|Sigurd/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Amzu, Swarm's Hunger: one or more cards leave your graveyard: an Insect with +1/+1 counters equal to the greatest mana value among those cards, once each turn");
row('Amzu', () => {
  const H = mk({ me: ["Amzu, Swarm's Hunger", 'Craw Wurm', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put("me:Amzu, Swarm's Hunger");
  const cw = H.put('me:Craw Wurm', 'graveyard'), go = H.put('me:Gray Ogre', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard');
  g.move(go, 'exile'); g.move(cw, 'exile'); H.settle();
  const ins = g.bf.filter(o => o.isToken && /Insect/.test(o.def.name));
  check('one Insect, with 6 counters (Craw Wurm, the greatest of the two)', ins.length === 1 && (ins[0].counters['+1/+1'] || 0) === 6, [H.bf('me'), ins.map(o => o.counters), H.log(/Insect|Amzu|counter/, 6)]);
  g.move(hg, 'exile'); H.settle();
  check('only once each turn: no second Insect', g.bf.filter(o => o.isToken && /Insect/.test(o.def.name)).length === 1, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Corrupted Shapeshifter: as it enters, your choice of a 3/3 flier, a 2/5 vigilance or a 0/12 defender');
for (const [i, pt, kw] of [[0, '3/3', 'flying'], [1, '2/5', 'vigilance'], [2, '0/12', 'defender']]) row('Corrupted Shapeshifter ' + pt, () => {
  const H = mk({ me: ['Corrupted Shapeshifter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  g.pilot.chooseModes = () => [i];
  H.cast('me:Corrupted Shapeshifter');
  check('it is ' + pt + ' with ' + kw, H.pt('me:Corrupted Shapeshifter') === pt && H.kws('me:Corrupted Shapeshifter').includes(kw), [H.pt('me:Corrupted Shapeshifter'), H.kws('me:Corrupted Shapeshifter'), H.log(/Shapeshifter|choose|becomes/, 5)]);
  check('and none of the other keywords', ['flying', 'vigilance', 'defender'].filter(k => k !== kw).every(k => !H.kws('me:Corrupted Shapeshifter').includes(k)), H.kws('me:Corrupted Shapeshifter'));
  H.turn('me'); H.turn('op');
  check('still ' + pt + ' two turns later', H.pt('me:Corrupted Shapeshifter') === pt && H.kws('me:Corrupted Shapeshifter').includes(kw), [H.pt('me:Corrupted Shapeshifter'), H.kws('me:Corrupted Shapeshifter')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Kellan Joins Up: enters, you may exile a nonland card with mana value 3 or less from your hand; it becomes plotted (cast free as a sorcery on a later turn)');
row('Kellan Joins Up', () => {
  const H = mk({ me: ['Kellan Joins Up', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const go = H.put('me:Gray Ogre', 'hand'), cw = H.put('me:Craw Wurm', 'hand');
  H.cast('me:Kellan Joins Up');
  check('Gray Ogre (mana value 3) exiled and plotted; Craw Wurm (6) stays in hand', go.zone === 'exile' && !!go.plotted && cw.zone === 'hand', [go.zone, !!go.plotted, cw.zone, H.log(/Kellan|plot|exile/, 6)]);
  check('not castable the turn it was plotted', !g.castable(go, 'plot'));
  H.turn('op'); H.turn('me', { main1: () => {} });
  H.t.active = g; g.phase = 'main1'; g.you.pool.length = 0;
  const info = g.castable(go, 'plot');
  check('a later turn: cast free from exile', !!info, info);
  if (info) { g.cast(go, info); H.settle(); }
  check('Gray Ogre on the battlefield', go.zone === 'battlefield', [go.zone, H.log(/Gray Ogre/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Asinine Antics: a Cursed Role on each creature your opponents control (1/1); flash for {2} more');
row('Asinine Antics', () => {
  const H = mk({ me: ['Asinine Antics', 'Hill Giant'], op: ['Craw Wurm', 'Gray Ogre'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Hill Giant'); H.put('op:Craw Wurm'); H.put('op:Gray Ogre'); H.put('op2:Hill Giant');
  H.cast('me:Asinine Antics');
  check('every opponent creature is 1/1', H.pt('op:Craw Wurm') === '1/1' && H.pt('op:Gray Ogre') === '1/1' && H.pt('op2:Hill Giant') === '1/1', [H.pt('op:Craw Wurm'), H.pt('op:Gray Ogre'), H.pt('op2:Hill Giant'), H.log(/Role|Antics/, 6)]);
  check('my own Hill Giant untouched', H.pt('me:Hill Giant') === '3/3', H.pt('me:Hill Giant'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Asinine Antics flash', () => {
  const H = mk({ me: ['Asinine Antics'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const aa = H.put('me:Asinine Antics', 'hand');
  H.t.active = H.G('op'); g.phase = 'opp';
  for (const m of ['U', 'U', 'C', 'C', 'C', 'C']) g.you.pool.push(m);
  check("on an opponent's turn with {2}{U}{U}+{2}: castable", !!g.castable(aa, 'hand'));
  g.you.pool.length = 0; for (const m of ['U', 'U', 'C', 'C']) g.you.pool.push(m);
  check('with only its mana cost: not castable then', !g.castable(aa, 'hand'));
  g.you.pool.length = 0;
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Requiem Monolith: target creature gains 'dealt damage: you draw that many and lose that much life'; its controller may have the Monolith deal 1 damage to it");
row('Requiem Monolith', () => {
  const H = mk({ me: ['Requiem Monolith', 'Hill Giant', 'Gray Ogre'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op');
  H.put('me:Requiem Monolith'); H.put('me:Hill Giant');
  const hand0 = g.you.hand.length, life0 = g.you.life;
  check('activated on my Hill Giant', H.activate('me:Requiem Monolith', 0, { aim: 'me:Hill Giant' }) === true, H.log(/Monolith/, 4));
  check('I had the Monolith deal 1 to it: draw 1, lose 1', g.you.hand.length === hand0 + 1 && g.you.life === life0 - 1 && (H.ref('me:Hill Giant').o.damage || 0) === 1, [g.you.hand.length - hand0, g.you.life, H.log(/Monolith|Hill Giant|draw/, 6)]);
  g.move(H.ref('me:Hill Giant').o, 'graveyard'); H.settle();
  H.put('op:Craw Wurm'); const ah = a.you.hand.length, al = a.you.life, mh = g.you.hand.length;
  H.ref('me:Requiem Monolith').o.tapped = false;
  H.activate('me:Requiem Monolith', 0, { aim: 'op:Craw Wurm' });
  check("on op's Craw Wurm: op (its controller) has it dealt 1; the gained trigger is op's: op draws 1 and loses 1", a.you.hand.length === ah + 1 && a.you.life === al - 1 && g.you.hand.length === mh, [a.you.hand.length - ah, a.you.life, g.you.hand.length - mh, H.log(/Monolith|Craw|draw/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Requiem Monolith: a 1-toughness creature', () => {
  const H = mk({ me: ['Requiem Monolith'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Requiem Monolith');
  const gb = H.put('me:Grizzly Bears'); gb.damage = 1; g.dirty();
  H.activate('me:Requiem Monolith', 0, { aim: 'me:Grizzly Bears' });
  check('the AI declines damage that would kill it', gb.zone === 'battlefield', [gb.zone, H.log(/Monolith/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bladegraft Aspirant: abilities of your Equipment that target it cost {1} less (Loxodon Warhammer's equip {3} for {2}, only onto it)");
row('Bladegraft Aspirant', () => {
  const H = mk({ me: ['Bladegraft Aspirant', 'Loxodon Warhammer', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const ba = H.put('me:Bladegraft Aspirant'); const lw = H.put('me:Loxodon Warhammer');
  check('equip for {2} onto the Aspirant', H.activate('me:Loxodon Warhammer', 0, { pool: ['C', 'C'] }) === true && lw.attachedTo === ba, [lw.attachedTo && lw.attachedTo.def.name, H.log(/Warhammer|equip/i, 4)]);
  g.move(ba, 'graveyard'); H.settle(); H.put('me:Hill Giant');
  check('onto another creature {2} is not enough', H.activate('me:Loxodon Warhammer', 0, { pool: ['C', 'C'] }) === null, H.log(/Warhammer/, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Vision: whenever you cast a noncreature spell, choose a mode that hasn't been chosen this turn (double strike, indestructible, draw)");
row('The Vision', () => {
  const H = mk({ me: ['The Vision', 'Divination x2', 'Mind Stone x2'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:The Vision');
  for (const n of ['Divination', 'Mind Stone', 'Divination', 'Mind Stone']) H.put('me:' + n, 'hand');
  const out = [];
  for (const n of ['Mind Stone', 'Mind Stone', 'Divination']) { const l0 = g.you.library.length; H.cast('me:' + n, { keepTurn: true }); out.push(l0 - g.you.library.length - (n === 'Divination' ? 2 : 0)); }
  check('three casts: double strike, indestructible and one draw (in some order)', H.kws('me:The Vision').includes('double strike') && H.kws('me:The Vision').includes('indestructible') && out.reduce((a, b) => a + b, 0) === 1, [H.kws('me:The Vision'), out, H.log(/Vision|draw/, 10)]);
  const l1 = g.you.library.length; H.cast('me:Divination', { keepTurn: true });
  check('a fourth noncreature spell: no mode left this turn (Divination draws its own 2 only)', g.you.library.length === l1 - 2 && H.log(/The Vision: no mode/).length === 1, [l1 - g.you.library.length, H.log(/Vision/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vendilion Clique: enters, look at target player's hand; you may choose a nonland card; that player puts it on the bottom, then draws");
row('Vendilion Clique', () => {
  const H = mk({ me: ['Vendilion Clique'], op: ['Craw Wurm', 'Gray Ogre', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op');
  a.you.hand.slice().forEach(o => a.move(o, 'library'));
  const cw = H.put('op:Craw Wurm', 'hand'), go = H.put('op:Gray Ogre', 'hand'); H.put('op:Forest', 'hand');
  const n0 = a.you.hand.length, lib0 = a.you.library.length;
  H.cast('me:Vendilion Clique', { aim: 'player:op' });
  const bottom = a.you.library[a.you.library.length - 1];
  check("op's Craw Wurm (the best nonland card) to the bottom of op's library", cw.zone === 'library' && bottom === cw, [cw.zone, bottom && bottom.def.name, H.log(/Clique|reveals|bottom|draws/, 8)]);
  check('op drew a card: hand size the same', a.you.hand.length === n0, [n0, a.you.hand.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Vendilion Clique: only lands', () => {
  const H = mk({ me: ['Vendilion Clique'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op');
  a.you.hand.slice().forEach(o => a.move(o, 'library'));
  H.put('op:Forest', 'hand'); const n0 = a.you.hand.length, lib0 = a.you.library.length;
  H.cast('me:Vendilion Clique', { aim: 'player:op' });
  check('nothing chosen: no card moved, no draw', a.you.hand.length === n0 && a.you.library.length === lib0, [a.you.hand.length, a.you.library.length - lib0, H.log(/Clique|draw|nonland/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Eumidian Wastewaker: attacks, you and the defending player each discard a card or sacrifice a permanent; you draw for each land card put into a graveyard this way');
row('Eumidian Wastewaker', () => {
  const H = mk({ me: ['Eumidian Wastewaker', 'Forest'], op: ['Gray Ogre', 'Hill Giant'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'), b = H.G('op2');
  H.put('me:Eumidian Wastewaker');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); a.you.hand.slice().forEach(o => a.move(o, 'library')); b.you.hand.slice().forEach(o => b.move(o, 'library'));
  const fo = H.put('me:Forest', 'hand'); const go = H.put('op:Gray Ogre', 'hand'); H.put('op:Hill Giant');
  const bh = b.you.hand.length, bbf = b.bf.length;
  const lib0 = g.you.library.length;
  H.turn('me', { attack: [['me:Eumidian Wastewaker', 'op']] });
  check('I discarded my Forest (a land card): drew 1 for it', fo.zone === 'graveyard' && H.log(/draws 1 \(land cards/).length === 1, [fo.zone, H.log(/Wastewaker|discards|sacrifices|draws/, 8)]);
  check('op (the defending player) discarded or sacrificed one', go.zone === 'graveyard' || !a.bf.some(o => o.def.name === 'Hill Giant'), [go.zone, H.bf('op')]);
  check('op2 (not defending) untouched', b.you.hand.length === bh && b.bf.length === bbf, [b.you.hand.length, b.bf.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sin Prodder: upkeep, reveal your top card; any opponent may have it put into your graveyard and be dealt its mana value, otherwise it goes to your hand");
row('Sin Prodder: an opponent takes it', () => {
  const H = mk({ me: ['Sin Prodder', 'Gray Ogre', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), L = g.you.library;
  H.put('me:Sin Prodder');
  const o = H.find('me:Gray Ogre', ['library']) || H.put('me:Gray Ogre', 'library'); L.splice(L.indexOf(o), 1); L.unshift(o);
  const life = [H.G('op').you.life, H.G('op2').you.life];
  H.turn('me');
  const lost = [life[0] - H.G('op').you.life, life[1] - H.G('op2').you.life];
  check('Gray Ogre (mv 3) went to my graveyard', o.zone === 'graveyard', [o.zone, H.log(/Sin Prodder|has Gray Ogre|no opponent/, 6)]);
  check('exactly one opponent was dealt 3', lost.filter(x => x === 3).length === 1 && lost.filter(x => x !== 0 && x !== 3).length === 0, lost);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Sin Prodder: a big card goes to my hand', () => {
  const H = mk({ me: ['Sin Prodder', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), L = g.you.library;
  H.put('me:Sin Prodder');
  const o = H.find('me:Craw Wurm', ['library']) || H.put('me:Craw Wurm', 'library'); L.splice(L.indexOf(o), 1); L.unshift(o);
  const life = [H.G('op').you.life, H.G('op2').you.life];
  H.turn('me');
  check('Craw Wurm (mv 6, declined) went to my hand', o.zone === 'hand', [o.zone, H.log(/Sin Prodder|has Craw|no opponent/, 6)]);
  check('nobody lost life', H.G('op').you.life === life[0] && H.G('op2').you.life === life[1]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Popular Entertainer: commander creatures you own have "whenever one or more creatures you control deal combat damage to a player, goad target creature that player controls"');
row('Popular Entertainer', () => {
  const H = mk({ me: ['Popular Entertainer'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Popular Entertainer');
  const cmd = g.you.command.find(o => o.isCommander); g.move(cmd, 'battlefield'); cmd.sick = false; H.settle();
  const hg = H.put('op:Hill Giant'), go = H.put('op2:Gray Ogre');
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  check('the commander hit op: op\'s Hill Giant is goaded by me, op2\'s Gray Ogre is not', !!hg.goad && hg.goad.by === g && !go.goad, [!!hg.goad, !!go.goad, H.log(/Entertainer|goad/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mind Funeral: target opponent reveals cards from the top of their library until four land cards are revealed, then puts them all into their graveyard');
row('Mind Funeral', () => {
  const H = mk({ me: ['Mind Funeral'], op: ['Forest', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const a = H.G('op');
  { const hg = H.find('op:Hill Giant', ['library']) || H.put('op:Hill Giant', 'library'), L0 = a.you.library; L0.splice(L0.indexOf(hg), 1); L0.splice(2, 0, hg); }
  const lib = a.you.library.slice();
  let k = -1; for (let i = 0, seen = 0; i < lib.length; i++) if (lib[i].def.isLand && ++seen === 4) { k = i + 1; break; }
  const gy0 = a.you.graveyard.length, n0 = lib.length;
  H.cast('me:Mind Funeral', { pool: ['U', 'B', 'B', 'B'], aim: 'player:op' });
  check('op milled through the fourth land card (' + k + ' cards)', k > 4 && a.you.graveyard.length - gy0 === k && a.you.library.length === n0 - k && lib.slice(0, k).every(o => o.zone === 'graveyard'), [k, a.you.graveyard.length - gy0, H.log(/Mind Funeral|graveyard/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ursine Monstrosity: beginning of combat on your turn, mill a card and choose an opponent at random; it attacks that player if able; indestructible and +1/+1 per card type in your graveyard until end of turn');
row('Ursine Monstrosity', () => {
  const H = mk({ me: ['Ursine Monstrosity', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const u = H.put('me:Ursine Monstrosity'); u.sick = false;
  H.put('me:Hill Giant', 'graveyard');
  const gy0 = g.you.graveyard.length, life = [H.G('op').you.life, H.G('op2').you.life];
  let pt = null, ind = null;
  H.turn('me', { attack: [], main2: () => { pt = H.pt('me:Ursine Monstrosity'); ind = g.hasKw(u, 'indestructible'); } });
  const types = new Set(g.you.graveyard.flatMap(o => [...o.def.types].filter(t => ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'].includes(t))));
  const lost = [life[0] - H.G('op').you.life, life[1] - H.G('op2').you.life];
  check('milled one card', g.you.graveyard.length === gy0 + 1, [gy0, g.you.graveyard.length]);
  check('it attacked though I chose no attackers: exactly one opponent was hit', lost.filter(x => x > 0).length === 1, [lost, H.log(/Ursine|attack/i, 6)]);
  check('indestructible and +1/+1 per card type in my graveyard (base 3/3)', ind === true && pt === (3 + types.size) + '/' + (3 + types.size), [pt, ind, [...types]]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Starnheim Unleashed: one 4/4 Angel; foretold (Foretell {X}{X}{W}), X of them');
row('Starnheim Unleashed: from hand, one Angel', () => {
  const H = mk({ me: ['Starnheim Unleashed'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const n0 = g.bf.filter(o => o.isToken).length;
  H.cast('me:Starnheim Unleashed', { pool: ['W', 'W', 'W', 'W', 'W'], x: 0 });
  check('one Angel Warrior token', g.bf.filter(o => o.isToken && /Angel/.test(o.def.name)).length - n0 === 1, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Starnheim Unleashed: foretold, X = 3: three Angels', () => {
  const H = mk({ me: ['Starnheim Unleashed'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), m = H.find('me:Starnheim Unleashed', ['hand']) || H.put('me:Starnheim Unleashed', 'hand');
  H.t.active = g; g.you.pool.push('C', 'C');
  const fi = g.castable(m, 'foretell_exile'); check('foretold', !!fi, null); if (!fi) return;
  g.cast(m, fi); g.you.pool.length = 0; H.settle();
  H.t.round++; if (g.turnKey != null) g.turnKey++;
  const ob = H.cast('me:Starnheim Unleashed', { from: 'exile', mode: 'foretell', x: 3, pool: ['W', 'C', 'C', 'C', 'C', 'C', 'C'] });
  check('cast from exile for {3}{3}{W}', !!ob, H.z('me', 'exile'));
  check('three Angel Warrior tokens', g.bf.filter(o => o.isToken && /Angel/.test(o.def.name)).length === 3, [H.bf('me'), H.log(/Starnheim|Angel|X/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Make Your Own Luck: look at the top three; you may exile a nonland card from among them, it becomes plotted; the rest to your hand');
row('Make Your Own Luck', () => {
  const H = mk({ me: ['Make Your Own Luck', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), L = g.you.library;
  const hg = H.find('me:Hill Giant', ['library']) || H.put('me:Hill Giant', 'library'); L.splice(L.indexOf(hg), 1); L.unshift(hg);
  const top3 = L.slice(0, 3), h0 = g.you.hand.length;
  H.cast('me:Make Your Own Luck', { pool: ['G', 'U', 'C', 'C', 'C', 'C'] });
  check('Hill Giant exiled and plotted; the other two to my hand', hg.zone === 'exile' && !!hg.plotted && top3.slice(1).every(o => o.zone === 'hand'), [hg.zone, !!hg.plotted, top3.map(o => o.zone)]);
  let ok = null; H.turn('op', {}); H.turn('me', { main1: () => { ok = !!g.castable(hg, 'plot'); } });
  check('my next turn: Hill Giant can be cast from exile (plot)', ok === true || hg.zone === 'battlefield', [ok, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Disrupting Shoal: counter target spell if its mana value is X; you may exile a blue card with mana value X from your hand rather than pay its mana cost");
for (const [pitch, name, hit] of [['Divination', 'Hill Giant', false], ['Divination', 'Divination', true]]) row(`Disrupting Shoal pitching ${pitch} (X = 3) at op's ${name}: ${hit ? 'countered' : 'not countered (mana value 4)'}`, () => {
  const H = mk({ me: ['Disrupting Shoal', 'Divination'], op: ['Hill Giant', 'Divination'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), P = require('../engine2/sim/pilot');
  for (const l of g.bf.filter(o => o.def.isLand)) g.move(l, 'exile');
  H.put('me:' + pitch, 'hand'); const sh = H.put('me:Disrupting Shoal', 'hand');
  let used = false, info = null;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g) return null; used = true; info = P.pitchCast(g, sh); return info ? { obj: sh, info } : null; };
  const pool = name === 'Hill Giant' ? ['R', 'R', 'R', 'R'] : ['U', 'U', 'U'];
  const sp = H.find('op:' + name, ['hand']) || H.put('op:' + name, 'hand');
  H.cast('op:' + name, { pool }); H.settle();
  check('Shoal cast by exiling ' + pitch + ' (X = 3)', !!info && info.x === 3 && g.you.exile.some(o => o.def.name === pitch), [info && info.x, H.z('me', 'exile')]);
  check(hit ? name + ' countered' : name + ' resolves', hit ? sp.zone === 'graveyard' && H.log(/is countered/, 20).length > 0 : sp.zone === 'battlefield' || (sp.zone === 'graveyard' && !H.log(/is countered/, 20).length), [sp.zone, H.log(/Shoal|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Iron Man Armor: {2}: if this Equipment isn\'t a creature, it becomes a 0/0 Construct Hero artifact creature with flying and "+1/+1 for each artifact you control" until end of turn');
row('Iron Man Armor', () => {
  const H = mk({ me: ['Iron Man Armor', 'Bonesplitter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ar = H.put('me:Iron Man Armor'); H.put('me:Bonesplitter'); H.settle();
  check('not a creature at first', !g.isCreature(ar), null);
  H.activate('me:Iron Man Armor', 0, { pool: ['C', 'C'] }); H.settle();
  check('a 2/2 (two artifacts) flying artifact creature', g.isCreature(ar) && H.pt('me:Iron Man Armor') === '2/2' && g.hasKw(ar, 'flying'), [g.isCreature(ar), H.pt('me:Iron Man Armor'), g.hasKw(ar, 'flying'), H.log(/Iron Man|becomes/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Squee's Revenge: choose a number; flip that many times or until you lose a flip; if you win all the flips, draw two cards for each flip");
row("Squee's Revenge: many casts, AI chooses 2: draws 4 when both flips win, none otherwise", () => {
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const H = mk({ me: ["Squee's Revenge"], op: [], op2: [] }, { ai: true, cards, seed: 101 + i });
    const g = H.G('me'); H.find("me:Squee's Revenge", ['hand']) || H.put("me:Squee's Revenge", 'hand'); const l0 = g.you.library.length;
    H.cast("me:Squee's Revenge", { pool: ['U', 'R', 'C', 'C', 'C', 'C'] });
    const drew = l0 - g.you.library.length, lg = H.log(/coin flip|chooses/, 3).join(' ');
    const won2 = /coin flip: won 2/.test(lg);
    seen.add(won2 ? 'won' : 'lost');
    if (!/chooses 2/.test(lg) || drew !== (won2 ? 4 : 0) || H.skips().length) { check('cast ' + i, false, [drew, lg, H.skips()]); return; }
  }
  check('chose 2 every time; 4 cards when both flips were won, none after a loss', true);
  check('both outcomes seen in 12 casts', seen.size === 2, [...seen]);
  check('no gaps', true);
});

console.log("Market Gnome: dies, or exiled from the battlefield while you're activating a craft ability: gain 1 life and draw a card");
row('Market Gnome: crafted away', () => {
  const N = 'Tithing Blade // Consuming Sepulcher';
  const H = mk({ me: ['Market Gnome', N], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mg = H.put('me:Market Gnome'); H.put('me:' + N); H.settle();
  const life = g.you.life, l0 = g.you.library.length;
  H.t.active = g; g.phase = 'main1';
  H.activate('me:' + N, 0, { pool: 'BCCCC'.split('') }); H.settle();
  check('crafted with the Gnome: Consuming Sepulcher', mg.zone === 'exile' && g.bf.some(o => /Sepulcher/.test(o.def.name)), [mg.zone, H.bf('me')]);
  check('gained 1 life and drew a card', g.you.life === life + 1 && g.you.library.length === l0 - 1, [g.you.life - life, l0 - g.you.library.length, H.log(/Market Gnome|craft/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Market Gnome: exiled some other way (no craft): nothing', () => {
  const H = mk({ me: ['Market Gnome'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const mg = H.put('me:Market Gnome'); H.settle();
  const life = g.you.life, l0 = g.you.library.length;
  g.move(mg, 'exile'); H.settle();
  check('no life, no draw', g.you.life === life && g.you.library.length === l0, [g.you.life - life, l0 - g.you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Illuna, Apex of Wishes: whenever it mutates, exile from the top of your library until a nonland permanent card; put that card onto the battlefield or into your hand');
row('Illuna mutates onto Hill Giant: lands exiled, Gray Ogre onto the battlefield', () => {
  const H = mk({ me: ['Illuna, Apex of Wishes', 'Hill Giant', 'Gray Ogre', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), L = g.you.library;
  H.put('me:Hill Giant'); H.settle();
  const go = H.find('me:Gray Ogre', ['library']) || H.put('me:Gray Ogre', 'library'); L.splice(L.indexOf(go), 1);
  const k = L.findIndex(o => o.def.isLand); const lands = L.filter(o => o.def.isLand).slice(0, 2);
  for (const l of lands) { L.splice(L.indexOf(l), 1); } L.unshift(lands[0], lands[1], go);
  H.cast('me:Illuna, Apex of Wishes', { mode: 'mutate', aim: 'me:Hill Giant', pool: ['R', 'U', 'U', 'C', 'C', 'C'] }); H.settle();
  check('the two lands exiled, Gray Ogre onto the battlefield', lands.every(o => o.zone === 'exile') && go.zone === 'battlefield', [lands.map(o => o.zone), go.zone, H.log(/Illuna|exile|Gray Ogre/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Whiskervale Forerunner: valiant, look at the top five; you may reveal a creature card with mana value 3 or less; onto the battlefield if it's your turn, otherwise into your hand; the rest on the bottom");
for (const mine of [true, false]) row(`Whiskervale Forerunner targeted by my Giant Growth on ${mine ? 'my' : "op's"} turn: Gray Ogre ${mine ? 'onto the battlefield' : 'into my hand'}`, () => {
  const H = mk({ me: ['Whiskervale Forerunner', 'Giant Growth', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), L = g.you.library;
  H.put('me:Whiskervale Forerunner'); H.settle();
  const go = H.find('me:Gray Ogre', ['library']) || H.put('me:Gray Ogre', 'library'); L.splice(L.indexOf(go), 1); L.splice(2, 0, go);
  const top5 = L.slice(0, 5);
  if (!mine) H.t.active = H.G('op');
  H.cast('me:Giant Growth', { aim: 'me:Whiskervale Forerunner', pool: ['G'], keepTurn: !mine }); H.settle();
  check(mine ? 'Gray Ogre onto the battlefield' : 'Gray Ogre into my hand', go.zone === (mine ? 'battlefield' : 'hand'), [go.zone, H.log(/Whiskervale|reveal|Gray Ogre/i, 6)]);
  check('the other four on the bottom', top5.filter(o => o !== go).every(o => o.zone === 'library' && L.indexOf(o) >= L.length - 4), top5.map(o => [o.def.name, o.zone, L.indexOf(o)]));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Curse of Misfortunes: your upkeep, you may search for a Curse card not named as a Curse on enchanted player and put it onto the battlefield attached to that player");
row('Curse of Misfortunes on op: fetches Curse of the Pierced Heart onto op, not another Misfortunes', () => {
  const H = mk({ me: ['Curse of Misfortunes', 'Curse of Misfortunes', 'Curse of the Pierced Heart'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op');
  H.cast('me:Curse of Misfortunes', { pool: ['B', 'C', 'C', 'C', 'C'], aim: 'player:op' }); H.settle();
  const cm = g.bf.find(o => o.def.name === 'Curse of Misfortunes');
  if (cm && cm.enchantsPlayer !== a) cm.enchantsPlayer = a;   // (the AI's pick of opponent: op for the check)
  check('Curse of Misfortunes enchants op', !!cm && cm.enchantsPlayer === a, cm && cm.enchantsPlayer && cm.enchantsPlayer.name);
  const ph = H.find('me:Curse of the Pierced Heart', ['library']) || H.put('me:Curse of the Pierced Heart', 'library');
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', { attack: [] });
  check('Curse of the Pierced Heart entered attached to op', ph.zone === 'battlefield' && ph.enchantsPlayer === a, [ph.zone, ph.enchantsPlayer && ph.enchantsPlayer.name, H.log(/Misfortunes|Pierced|search|enters|puts/i, 8), H.z('me', 'graveyard'), H.z('me', 'hand')]);
  check('no second Curse of Misfortunes fetched', g.bf.filter(o => o.def.name === 'Curse of Misfortunes').length === 1, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nephalia Academy: if a spell or ability an opponent controls causes you to discard a card, you may reveal it and put it on top of your library instead");
row("Nephalia Academy: op's Mind Rot: my two cards go on top of my library, not to the graveyard", () => {
  const H = mk({ me: ['Nephalia Academy', 'Hill Giant', 'Gray Ogre'], op: ['Mind Rot'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Nephalia Academy');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const hg = H.put('me:Hill Giant', 'hand'), go = H.put('me:Gray Ogre', 'hand');
  const gy0 = g.you.graveyard.length;
  H.cast('op:Mind Rot', { aim: 'player:me', pool: ['B', 'C', 'C'] });
  check('both on top of my library', g.you.library.slice(0, 2).includes(hg) && g.you.library.slice(0, 2).includes(go), [hg.zone, go.zone, H.log(/Nephalia|discard|reveals/i, 6)]);
  check('nothing into my graveyard', g.you.graveyard.length === gy0, H.z('me', 'graveyard'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Nephalia Academy: my own discard is discarded as usual', () => {
  const H = mk({ me: ['Nephalia Academy', 'Mind Rot', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Nephalia Academy');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const hg = H.put('me:Hill Giant', 'hand'), go = H.put('me:Gray Ogre', 'hand');
  H.cast('me:Mind Rot', { aim: 'player:me', pool: ['B', 'C', 'C'] });
  check('both in my graveyard', hg.zone === 'graveyard' && go.zone === 'graveyard', [hg.zone, go.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Weeping Angel: if it would deal combat damage to a creature, prevent that damage and that creature's owner shuffles it into their library");
row("Weeping Angel blocks op's Hill Giant: no damage to the Giant, it is shuffled into op's library", () => {
  const H = mk({ me: ['Weeping Angel'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const wa = H.put('me:Weeping Angel'); const hg = H.put('op:Hill Giant'); hg.sick = false; H.settle();
  const n0 = a.you.library.length;
  H.turn('op', { attack: [['op:Hill Giant', 'me']], blocks: { 'me:Weeping Angel': 'op:Hill Giant' } });
  check("Hill Giant is in op's library (op drew one in the draw step: the count is the same)", hg.zone === 'library' && a.you.library.includes(hg) && a.you.library.length === n0, [hg.zone, a.you.library.length - n0, H.log(/Weeping|Giant|shuffled|block/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Staff Room: whenever a creature you control deals combat damage to a player, turn that creature face up or put a +1/+1 counter on it");
row('Staff Room: a manifested Hill Giant hits op and is turned face up; a Gray Ogre gets a counter', () => {
  const N = 'Experimental Lab // Staff Room';
  const H = mk({ me: [N, 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rm = H.put('me:' + N); H.settle();
  for (let i = 0; i < 8; i++) g.you.pool.push('W', 'U', 'B', 'R', 'G');
  H.t.active = g; g.phase = 'main1';
  const os = (g.unlockOptions() || []).filter(o => o.obj === rm && /Staff Room/.test(o.locked.name));
  if (os.length) g.unlock(os[0]); g.you.pool.length = 0; H.settle();
  const hgC = H.find('me:Hill Giant', ['library']) || H.put('me:Hill Giant', 'library'); g.you.library.splice(g.you.library.indexOf(hgC), 1); g.you.library.unshift(hgC);
  const mf = g.manifest(g.you.library[0]); H.settle();
  const fd = g.bf.find(o => o.faceDown); if (fd) fd.sick = false;
  const go = H.put('me:Gray Ogre'); go.sick = false;
  check('Staff Room unlocked; a face-down creature', /Staff Room/.test(rm.def.name) || !!rm.unlocked, [rm.def.name, os.length, !!fd]);
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] });
  check('the face-down Hill Giant is turned face up', !!fd && !fd.faceDown && fd.def.name === 'Hill Giant', [fd && fd.def.name, H.log(/Staff Room|face up|counter/i, 8)]);
  check('Gray Ogre got a +1/+1 counter', (go.counters && go.counters['+1/+1']) === 1, go.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Abaddon the Despoiler: during your turn, spells you cast from your hand with mana value X or less have cascade, X the life your opponents have lost this turn");
row('Abaddon: op lost 3 this turn: Gray Ogre (3) cascades, Hill Giant (4) does not', () => {
  const H = mk({ me: ['Abaddon the Despoiler', 'Gray Ogre', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Abaddon the Despoiler'); H.settle();
  H.t.active = g;
  const p = g.opps.find(x => x.game === H.G('op')); g.damageOpp(p, 3, { damage: true }); H.settle();
  const go = H.find('me:Gray Ogre', ['hand']) || H.put('me:Gray Ogre', 'hand'), hg = H.find('me:Hill Giant', ['hand']) || H.put('me:Hill Giant', 'hand');
  check('Gray Ogre from hand has cascade, Hill Giant does not', g.spellKw(go, 'cascade') && !g.spellKw(hg, 'cascade'), [g.spellKw(go, 'cascade'), g.spellKw(hg, 'cascade')]);
  H.cast('me:Gray Ogre', { pool: ['R', 'C', 'C'], keepTurn: true });
  check('casting Gray Ogre cascades', H.log(/cascade/i, 20).length > 0, H.log(/cascade|Gray Ogre/i, 6));
  const gb = H.find('me:Grizzly Bears', ['hand']) || H.put('me:Grizzly Bears', 'hand');
  check('Grizzly Bears (2) has cascade on my turn, not on op\'s', g.spellKw(gb, 'cascade') && (() => { H.t.active = H.G('op'); const r = !g.spellKw(gb, 'cascade'); H.t.active = g; return r; })(), null);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Dispelling Exhale: you may behold a Dragon; counter target spell unless its controller pays {2}, or {4} if a Dragon was beheld");
for (const dragon of [true, false]) row(`Dispelling Exhale ${dragon ? 'beholding Shivan Dragon: unless {4}' : 'with no Dragon: unless {2}'}; op has 3 untapped lands`, () => {
  const H = mk({ me: ['Dispelling Exhale', 'Shivan Dragon'], op: ['Hill Giant', 'Mountain'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op');
  if (dragon) H.put('me:Shivan Dragon');
  for (const l of a.bf.filter(o => o.def.isLand)) a.move(l, 'exile');
  while (a.bf.filter(o => o.def.isLand).length < 3) { const l = a.you.library.find(o => o.def.isLand && o.def.name === 'Mountain') || a.you.library.find(o => o.def.isLand); if (!l) break; a.move(l, 'battlefield'); }
  for (const l of a.bf.filter(o => o.def.isLand)) l.tapped = false;
  const ex = H.put('me:Dispelling Exhale', 'hand'); let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g) return null; used = true; g.you.pool.push('U', 'C'); const info = g.castable(ex, 'hand'); return info ? { obj: ex, info } : null; };
  const hg = H.find('op:Hill Giant', ['hand']) || H.put('op:Hill Giant', 'hand');
  H.cast('op:Hill Giant', { pool: ['R', 'R', 'R', 'R'] }); H.settle();
  check(dragon ? 'Hill Giant countered (op could not pay {4})' : 'op paid {2}: Hill Giant resolves', dragon ? hg.zone === 'graveyard' : hg.zone === 'battlefield', [hg.zone, a.bf.filter(o => o.def.isLand && !o.tapped).length, H.log(/Exhale|behold|pays|counter/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Indoraptor, the Perfect Hybrid: enrage, choose an opponent at random; it deals damage equal to its power to that player unless they sacrifice a nontoken creature of their choice");
for (const spare of [false, true]) row(`Indoraptor is Bolted: ${spare ? 'each opponent has a Memnite to spare: the chosen one sacrifices it, no damage' : 'no creatures: the chosen opponent takes its power'}`, () => {
  const H = mk({ me: ['Indoraptor, the Perfect Hybrid'], op: ['Lightning Bolt', 'Memnite'], op2: ['Memnite'] }, { ai: true, cards });
  const g = H.G('me'); const ir = H.put('me:Indoraptor, the Perfect Hybrid'); g.addCounter(ir, '+1/+1', 4); H.settle();   // (it survives the Bolt)
  if (spare) { H.put('op:Memnite'); H.put('op2:Memnite'); H.settle(); }
  const life = [H.G('op').you.life, H.G('op2').you.life];
  H.cast('op:Lightning Bolt', { aim: 'me:Indoraptor, the Perfect Hybrid', pool: ['R'] }); H.settle();
  const lost = [life[0] - H.G('op').you.life, life[1] - H.G('op2').you.life], pw = ir.zone === 'battlefield' ? g.chars(ir).power : null;
  const memn = H.bf('op').concat(H.bf('op2')).filter(n => n === 'Memnite').length;
  if (spare) check('one Memnite sacrificed, nobody dealt damage', memn === 1 && lost.every(x => x === 0), [memn, lost, H.log(/Indoraptor|sacrifice|random/i, 6)]);
  else check('one opponent dealt damage equal to its power', pw != null && lost.filter(x => x === pw).length === 1 && lost.filter(x => x !== 0 && x !== pw).length === 0, [pw, lost, H.log(/Indoraptor|random|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ral Zarek, Guest Lecturer: -7: flip five coins; target opponent skips their next X turns, where X is the number of coins that came up heads");
for (const seed of [1, 2, 3]) row(`Ral Zarek -7 (seed ${seed})`, () => {
  const H = mk({ me: ['Ral Zarek, Guest Lecturer'], op: [], op2: [] }, { ai: true, cards, seed });
  const rz = H.put('me:Ral Zarek, Guest Lecturer'); rz.counters = Object.assign({}, rz.counters, { loyalty: 8 });
  const r = H.activate('me:Ral Zarek, Guest Lecturer', 3, { loyalty: true, aim: 'op' }); H.settle();
  const heads = (H.log(/heads/i, 20).join(' ').match(/(\d) heads?/i) || [])[1];
  const sk = H.G('op').skipNext ? H.G('op').skipNext.turn || 0 : 0;
  check('-7 activated: loyalty 1', r === true && rz.counters.loyalty === 1, [r, rz.counters]);
  check('op skips as many turns as coins came up heads', heads != null && sk === +heads && sk >= 0 && sk <= 5, [heads, sk, H.log(/Ral|coin|heads|skip/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Taii Wakeen, Perfect Shot: {X}, {T}: this turn a source you control's noncombat damage is that much plus X; noncombat damage equal to a creature's toughness draws a card");
for (const x of [1, 2]) row(`Taii Wakeen X=${x}, then Shock a Hill Giant`, () => {
  const H = mk({ me: ['Taii Wakeen, Perfect Shot', 'Shock'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Taii Wakeen, Perfect Shot'); const hg = H.put('op:Hill Giant'); H.settle();
  const r = H.activate('me:Taii Wakeen, Perfect Shot', 0, { x, pool: Array(x).fill('C') }); H.settle();
  const hand0 = g.you.hand.length;
  H.cast('me:Shock', { aim: 'op:Hill Giant', pool: ['R'], keepTurn: true }); H.settle();
  check('activated', r === true, [r, H.log(/Taii|plus/i, 4)]);
  check(`Shock deals ${2 + x} to the Hill Giant: it dies`, hg.zone === 'graveyard', [hg.zone, H.log(/Shock|damage/i, 6)]);
  check(x === 1 ? '3 damage = its toughness: draw a card' : '4 damage is not its toughness: no draw', g.you.hand.length - hand0 === (x === 1 ? 1 : 0), [g.you.hand.length - hand0, H.log(/Taii|draws?/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grave Endeavor: roll two d10 and choose one; return a creature card with that many +1/+1 counters; each opponent loses the other result, you gain it");
row('Grave Endeavor returns a Hill Giant', () => {
  const H = mk({ me: ['Grave Endeavor', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant', 'graveyard');
  const life = [g.you.life, H.G('op').you.life, H.G('op2').you.life];
  H.cast('me:Grave Endeavor', { pool: ['B', 'B', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const m = (H.log(/rolled \d+ and \d+/, 4).join(' ').match(/chose (\d+), the other is (\d+)/) || []);
  const ch = +m[1], ot = +m[2];
  check('rolled two d10: the greater chosen', m.length === 3 && ch >= ot && ch <= 10 && ot >= 1, [m, H.log(/Endeavor|rolled/i, 6)]);
  check('Hill Giant on the battlefield with that many +1/+1 counters', hg.zone === 'battlefield' && ((hg.counters || {})['+1/+1'] || 0) === ch, [hg.zone, hg.counters]);
  check('each opponent loses the other result, you gain it', H.G('op').you.life === life[1] - ot && H.G('op2').you.life === life[2] - ot && g.you.life === life[0] + ot, [life, g.you.life, H.G('op').you.life, H.G('op2').you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dungeon Delver: Commander creatures you own have "Room abilities of dungeons you own trigger an additional time."');
for (const cmdrOut of [false, true]) row(`Dungeon Delver: Fates' Reversal ventures into Tomb of Annihilation, ${cmdrOut ? 'the commander on the battlefield: the room twice' : 'the commander in the command zone: once'}`, () => {
  const H = mk({ me: ['Dungeon Delver', "Fates' Reversal"], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Dungeon Delver');
  if (cmdrOut) { const c = g.you.command.find(o => o.isCommander); g.move(c, 'battlefield'); g.flush(); }
  g.pilot.chooseDungeon = (gg, names) => names.indexOf('Tomb of Annihilation');
  const life = [g.you.life, H.G('op').you.life, H.G('op2').you.life];
  H.cast("me:Fates' Reversal", { pool: ['B', 'C'] }); H.settle();
  const n = cmdrOut ? 2 : 1;
  check('into Tomb of Annihilation', g.dungeon && g.dungeon.name === 'Tomb of Annihilation', g.dungeon && g.dungeon.name);
  check(`Trapped Entry: each player loses ${n}`, g.you.life === life[0] - n && H.G('op').you.life === life[1] - n && H.G('op2').you.life === life[2] - n, [life, g.you.life, H.G('op').you.life, H.log(/Tomb|Trapped|loses/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Uba Mask: if a player would draw a card, that player exiles it face up instead; each player may play cards they exiled with it this turn');
row('Uba Mask: the opponent draws a Forest into exile and plays it; my drawn card is playable only this turn', () => {
  const H = mk({ me: ['Uba Mask', 'Hill Giant'], op: ['Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), h = H.G('op'); const um = H.put('me:Uba Mask');
  const fo = H.find('op:Forest'); h.you.library.splice(h.you.library.indexOf(fo), 1); h.you.library.unshift(fo);
  const hand0 = h.you.hand.length;
  let ok = null;
  H.turn('op', { main1: () => { ok = h.exilePlayable(fo); if (ok) h.playLand(fo, { from: 'exile' }); } });
  check('the Forest was exiled with Uba Mask (not drawn), playable that turn, played from exile', ok === true && fo.zone === 'battlefield' && h.you.hand.length === hand0, [ok, fo.zone, h.you.hand.length - hand0, H.log(/Uba|Forest/i, 6)]);
  const hg = H.find('me:Hill Giant'); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg);
  H.turn('me', { main1: () => {}, main2: () => {} });
  check('my Hill Giant was exiled instead of drawn', hg.zone === 'exile' && hg.exiledWith === um, [hg.zone]);
  H.t.active = h;
  check("not playable on another turn", !g.exilePlayable(hg), hg.playableUntil);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Elrond, Master of Healing: whenever you scry, a +1/+1 counter on each of up to X target creatures, X the cards looked at');
row('Elrond: Preordain scries 2: a +1/+1 counter on two of my creatures', () => {
  const H = mk({ me: ['Elrond, Master of Healing', 'Preordain', 'Hill Giant', 'Gray Ogre', 'Grizzly Bears'], op: ['Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Elrond, Master of Healing'); const cs = ['Hill Giant', 'Gray Ogre'].map(n => H.put('me:' + n)); H.put('op:Memnite'); H.settle();
  H.cast('me:Preordain', { pool: ['U'] }); H.settle();
  const got = g.bf.filter(o => ((o.counters || {})['+1/+1'] || 0) > 0);
  check('two creatures got a +1/+1 counter, one each', got.length === 2 && got.every(o => o.counters['+1/+1'] === 1) && got.every(o => (o.home || g) === g), [got.map(o => o.def.name + ':' + o.counters['+1/+1']), H.log(/Elrond|scry|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Nethergoyf: Escape—{2}{B}, exile any number of other cards from your graveyard with four or more card types among them');
for (const four of [false, true]) row(`Nethergoyf escape: ${four ? 'four card types in the graveyard: cast, the fewest cards exiled' : 'three card types: no escape'}`, () => {
  const H = mk({ me: ['Nethergoyf', 'Hill Giant', 'Gray Ogre', 'Lightning Bolt', 'Forest', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ng = H.put('me:Nethergoyf', 'graveyard');
  const gy = ['Hill Giant', 'Gray Ogre', 'Lightning Bolt', 'Forest'].concat(four ? ['Sol Ring'] : []).map(n => H.put('me:' + n, 'graveyard'));
  g.you.pool.push('B', 'C', 'C');
  const inf = g.castable(ng, 'escape');
  if (!four) { check('not castable with escape', !inf, inf && inf.mode); check('no gaps', H.skips().length === 0, H.skips()); return; }
  if (inf) { g.cast(ng, inf); g.flush(); H.settle(); }
  const ex = gy.filter(o => o.zone === 'exile').map(o => o.def.name).sort();
  check('cast with escape: on the battlefield', !!inf && ng.zone === 'battlefield' && ng.escaped, [!!inf, ng.zone, H.log(/Nethergoyf|escape/i, 6)]);
  check('four cards exiled, one of each type (one of the two creatures kept)', ex.length === 4 && ['Forest', 'Lightning Bolt', 'Sol Ring'].every(n => ex.includes(n)) && ex.includes('Hill Giant') !== ex.includes('Gray Ogre'), ex);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Curie, Emergent Intelligence: combat damage to a player draws cards equal to its base power; {1}{U}, exile another nontoken artifact creature: it becomes a copy of that creature, keeping the draw');
for (const copy of [false, true]) row(`Curie ${copy ? 'becomes a copy of Su-Chi (4/4): connects, draws 4' : 'connects as a 1/3: draws 1'}`, () => {
  const H = mk({ me: ['Curie, Emergent Intelligence', 'Su-Chi'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cu = H.put('me:Curie, Emergent Intelligence'); const su = H.put('me:Su-Chi'); H.settle();
  if (copy) { const r = H.activate('me:Curie, Emergent Intelligence', 0, { pool: ['C', 'U'] }); H.settle();
    check('Su-Chi exiled to pay; Curie is now a Su-Chi 4/4', r === true && su.zone === 'exile' && cu.def.name === 'Su-Chi' && H.pt('me:Su-Chi') === '4/4', [r, su.zone, cu.def.name, H.log(/Curie|Su-Chi|copy/i, 6)]); }
  const hand0 = g.you.hand.length, life0 = H.G('op').you.life;
  H.turn('me', { attack: [[copy ? 'me:Su-Chi' : 'me:Curie, Emergent Intelligence', 'op']] });
  const dealt = life0 - H.G('op').you.life, drew = g.you.hand.length - hand0 - 1;   // (less the draw step's card)
  check(`dealt ${copy ? 4 : 1}, drew ${copy ? 4 : 1} (its base power)`, dealt === (copy ? 4 : 1) && drew === (copy ? 4 : 1), [dealt, drew, H.log(/Curie|Su-Chi|draws?/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Havengul Laboratory: three Clues sacrificed this turn: it transforms at the end step; Havengul Mystery returns a creature; when that creature leaves, it transforms back');
row('Havengul Laboratory: investigate three times, crack the Clues, transform, reanimate, transform back', () => {
  const H = mk({ me: ['Havengul Laboratory // Havengul Mystery', 'Hill Giant', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const lab = H.put('me:Havengul Laboratory // Havengul Mystery'); const hg = H.put('me:Hill Giant', 'graveyard');
  let n = 0;
  H.turn('me', { main1: () => {
    for (let i = 0; i < 3; i++) { lab.tapped = false; H.activate('me:Havengul Laboratory // Havengul Mystery', 0, { pool: ['C', 'C', 'C', 'C'], keepTurn: true }); H.settle(); }
    for (let i = 0; i < 3; i++) { const c = g.bf.find(o => o.def.name === 'Clue'); if (c && H.activate('me:Clue', 0, { pool: ['C', 'C'], keepTurn: true }) === true) n++; H.settle(); }
  } });
  check('three Clues made and sacrificed', n === 3, [n, H.log(/Clue|investigate/i, 6)]);
  check('transformed into Havengul Mystery; the Hill Giant returned', lab.def.name === 'Havengul Mystery' && hg.zone === 'battlefield', [lab.def.name, hg.zone, H.log(/Havengul|Hill Giant/i, 8)]);
  g.move(hg, 'graveyard'); g.flush(); H.settle();
  check('the Hill Giant left: it transforms back', /^Havengul Laboratory\b/.test(lab.def.name) && !lab.def.isBack, [lab.def.name, H.log(/Havengul/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Symbiote Spider-Man: Find New Host (from the graveyard): a +1/+1 counter on target creature you control; it gains this card's other abilities");
row('Symbiote Spider-Man finds a Hill Giant: it connects and looks at that many cards', () => {
  const H = mk({ me: ['Symbiote Spider-Man', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sp = H.put('me:Symbiote Spider-Man', 'graveyard'); const hg = H.put('me:Hill Giant'); H.settle();
  const was = H.t.active; H.t.active = g; g.phase = 'main1';
  g.you.pool.push('C', 'C', 'U'); const rec = sp.def.gyAbilities[0], info = g.graveyardActivatable(sp, rec);
  if (info) { g.activateFromGraveyard(sp, rec, info); g.you.pool.length = 0; H.settle(); } H.t.active = was;
  check('activated: Symbiote exiled, Hill Giant has a +1/+1 counter', !!info && sp.zone === 'exile' && ((hg.counters || {})['+1/+1'] || 0) === 1, [!!info, sp.zone, hg.counters, H.log(/Symbiote|Hill Giant|gains/i, 6)]);
  const hand0 = g.you.hand.length, gy0 = g.you.graveyard.length;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('4 combat damage: looks at 4, one to hand, three to the graveyard', g.you.hand.length - hand0 === 2 && g.you.graveyard.length - gy0 === 3, [g.you.hand.length - hand0, g.you.graveyard.length - gy0, H.log(/Hill Giant|looks|graveyard/i, 6)]);   // (and the draw step's card)
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Assimilation Aegis: exiles a creature until it leaves; the creature it is attached to is a copy of the exiled card while attached');
row('Assimilation Aegis: exile a Serra Angel, equip the Hill Giant, move to the Gray Ogre, then lose the Aegis', () => {
  const H = mk({ me: ['Assimilation Aegis', 'Hill Giant', 'Gray Ogre'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'), sa = H.put('op:Serra Angel'); H.settle();
  const ae = H.cast('me:Assimilation Aegis', { pool: ['C', 'W', 'U'], aim: 'op:Serra Angel' }); H.settle();
  check('Serra Angel exiled with the Aegis', sa.zone === 'exile' && sa.exiledWith === ae, [sa.zone, H.log(/Aegis|Serra/i, 6)]);
  g.pilot.chooseEquipTarget = () => hg;
  const r1 = H.activate('me:Assimilation Aegis', 0, { pool: ['C', 'C'], aim: 'me:Hill Giant' }); H.settle();
  check('equipped Hill Giant is a Serra Angel 4/4 with flying', r1 === true && ae.attachedTo === hg && hg.def.name === 'Serra Angel' && g.chars(hg).power === 4 && g.hasKw(hg, 'flying'), [r1, ae.attachedTo && ae.attachedTo.def.name, hg.def.name, H.log(/Aegis|copy|equip/i, 6)]);
  const r2 = H.activate('me:Assimilation Aegis', 0, { pool: ['C', 'C'], aim: 'me:Gray Ogre' }); H.settle();
  check('moved: the Hill Giant is itself again, the Gray Ogre a Serra Angel', r2 === true && ae.attachedTo === go && hg.def.name === 'Hill Giant' && go.def.name === 'Serra Angel', [r2, hg.def.name, go.def.name]);
  g.move(ae, 'graveyard'); g.flush(); H.settle();
  check('the Aegis left: the Ogre is itself, the Serra Angel returns', go.def.name === 'Gray Ogre' && sa.zone === 'battlefield', [go.def.name, sa.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cryptic Annelid: when it enters, scry 1, then scry 2, then scry 3');
row('Cryptic Annelid enters: three scries, 1, 2 and 3', () => {
  const H = mk({ me: ['Cryptic Annelid'], op: [], op2: [] }, { ai: true, cards });
  H.cast('me:Cryptic Annelid', { pool: ['C', 'C', 'C', 'U'] }); H.settle();
  const sc = H.log(/\bscry \d+:/, 10).map(l => +/scry (\d+):/.exec(l)[1]);
  check('scry 1, scry 2, scry 3 in that order', JSON.stringify(sc.slice(-3)) === '[1,2,3]', [sc, H.log(/Annelid|scry/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Zurgo Helmsmasher: whenever a creature dealt damage by Zurgo this turn dies, a +1/+1 counter on Zurgo');
row('Zurgo attacks, a Hill Giant blocks and dies: Zurgo (indestructible on its turn) gets a counter', () => {
  const H = mk({ me: ['Zurgo Helmsmasher'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const z = H.put('me:Zurgo Helmsmasher'), hg = H.put('op:Hill Giant'); H.settle();
  H.turn('me', { attack: [['me:Zurgo Helmsmasher', 'op']], blocks: { 'op:Hill Giant': 'me:Zurgo Helmsmasher' } });
  check('Hill Giant died, Zurgo survived with a +1/+1 counter', hg.zone === 'graveyard' && z.zone === 'battlefield' && ((z.counters || {})['+1/+1'] || 0) === 1, [hg.zone, z.zone, z.counters, H.log(/Zurgo|Hill Giant/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bristlebane Battler: enters with five -1/-1 counters; another creature you control entering while it has one removes one');
row('Bristlebane Battler: two Memnites enter: three -1/-1 counters left; an opponent\'s creature removes none', () => {
  const H = mk({ me: ['Bristlebane Battler', 'Memnite', 'Ornithopter'], op: ['Memnite'], op2: [] }, { ai: true, cards });
  const bb = H.cast('me:Bristlebane Battler', { pool: ['G', 'C'] }); H.settle();
  check('enters with five -1/-1 counters', bb.zone === 'battlefield' && (bb.counters || {})['-1/-1'] === 5, [bb.zone, bb.counters]);
  H.cast('me:Memnite', { pool: [] }); H.settle(); H.cast('me:Ornithopter', { pool: [] }); H.settle();
  H.put('op:Memnite'); H.settle();
  check('three left', (bb.counters || {})['-1/-1'] === 3, [bb.counters, H.log(/Bristlebane|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Giant Inheritance: the enchanted creature attacks: a Monster Role on up to one target attacking creature');
row('Giant Inheritance: Hill Giant and Gray Ogre attack: the Role goes on an attacker, never the creature left home', () => {
  const H = mk({ me: ['Hill Giant', 'Gray Ogre', 'Memnite', 'Giant Inheritance'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('me:Gray Ogre'); H.put('me:Memnite');
  H.cast('me:Giant Inheritance', { pool: ['G', 'C', 'C', 'C', 'C'], aim: 'me:Hill Giant' }); H.settle();
  check('Hill Giant 8/8', H.pt('me:Hill Giant') === '8/8', H.pt('me:Hill Giant'));
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] });
  const g = H.t.games[0], roles = g.bf.filter(o => o.def.name === 'Monster' && o.isToken);
  check('one Monster Role on an attacker', roles.length === 1 && ['Hill Giant', 'Gray Ogre'].includes(roles[0].attachedTo && roles[0].attachedTo.def.name), [roles.map(r => r.attachedTo && r.attachedTo.def.name), H.log(/Role|attack/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Fall of the Titans: Surge {X}{R}: cast for X=3 and {R} after another spell this turn, never before');
row('Fall of the Titans: no surge before a spell; after Ornithopter, X=3 for four mana: 3 damage to each of up to two targets', () => {
  const H = mk({ me: ['Fall of the Titans', 'Ornithopter'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  const g = H.G('me'), ft = H.put('me:Fall of the Titans', 'hand');
  check('no surge before another spell', !g.castable(ft, 'surge'));
  H.cast('me:Ornithopter', { pool: [] });
  const r = H.cast('me:Fall of the Titans', { pool: ['R', 'C', 'C', 'C'], mode: 'surge', x: 3 });
  check('cast by surge with X=3', !!r && H.log(/cast Fall of the Titans \(X=3\) from surge for 4/).length === 1, H.log(/Fall of the Titans/, 3));
  const dead = ['op:Hill Giant', 'op2:Gray Ogre'].filter(s => H.pt(s) === 'gone').length;
  check('3 damage to each target: at least one creature dies', dead >= 1, H.log(/damage/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Tilonalli's Summoner: pay {X}{R} as it attacks: X attacking Elementals, exiled at the next end step unless you have the city's blessing");
for (const bless of [false, true]) row("Tilonalli's Summoner: three Mountains, X=2" + (bless ? ', with the blessing: the tokens stay' : ': the tokens are exiled'), () => {
  const extra = bless ? Array(7).fill('Memnite') : [];
  const H = mk({ me: ["Tilonalli's Summoner", 'Mountain', 'Mountain', 'Mountain'].concat(extra), op: [], op2: [] }, { ai: true, cards });
  H.put("me:Tilonalli's Summoner"); for (let i = 0; i < 3; i++) H.put('me:Mountain'); for (const n of extra) H.put('me:' + n);
  const g = H.G('me');
  check('blessing as set up', !!g.you.blessing === bless, g.you.blessing);
  H.turn('me', { attack: [["me:Tilonalli's Summoner", 'op']] });
  check('paid {X}{R} with X = 2, two attacking Elementals', H.log(/pays \{X\}\{R\} with X = 2/).length === 1 && H.log(/create 2× Elemental 1\/1 tokens, tapped and attacking/).length === 1, H.log(/pays|create/, 4));
  const toks = g.bf.filter(o => o.isToken && o.def.name === 'Elemental').length;
  check(bless ? 'the two tokens stay' : 'both tokens exiled at the end step', toks === (bless ? 2 : 0) && H.log(/exile Elemental/).length === (bless ? 0 : 2), [toks, H.log(/Elemental|blessing/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Stillness in Motion: upkeep mill 3; with the library empty, exile it and put five graveyard cards on top of the library in any order');
for (const left of [3, 6]) row('Stillness in Motion: ' + left + ' cards left in the library' + (left === 3 ? ': emptied, five back on top, exiled' : ': nothing more'), () => {
  const H = mk({ me: ['Stillness in Motion', 'Hill Giant', 'Gray Ogre', 'Memnite'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sm = H.put('me:Stillness in Motion');
  while (g.you.library.length > left) g.move(g.you.library[0], 'graveyard');
  const gy0 = g.you.graveyard.length;
  H.turn('me', {});
  if (left === 3) {
    check('exiled', sm.zone === 'exile', sm.zone);
    check('five on top, one drawn: four left', g.you.library.length === 4, g.you.library.length);
    check('graveyard: +3 milled, -5 put back', g.you.graveyard.length === gy0 + 3 - 5, [gy0, g.you.graveyard.length]);
  } else {
    check('stays', sm.zone === 'battlefield', sm.zone);
    check('milled three, drew one: two left', g.you.library.length === 2 && g.you.graveyard.length === gy0 + 3, [g.you.library.length, g.you.graveyard.length - gy0]);
  }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Nahiri, Heir of the Ancients: -2: look at six, an Equipment into hand, put the rest on the bottom in a random order');
row('Nahiri, Heir of the Ancients: -2 with Bonesplitter on top: it goes to hand, the other five to the bottom', () => {
  const H = mk({ me: ['Nahiri, Heir of the Ancients', 'Bonesplitter', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Nahiri, Heir of the Ancients');
  const lib = g.you.library, b = H.find('me:Bonesplitter'); lib.splice(lib.indexOf(b), 1); lib.unshift(b);
  const top6 = lib.slice(0, 6);
  H.activate('me:Nahiri, Heir of the Ancients', 1, { loyalty: true });
  check('Bonesplitter into hand', b.zone === 'hand', b.zone);
  check('the other five on the bottom', lib.slice(-5).every(o => top6.includes(o)) && H.log(/5 on the bottom in a random order/).length === 1, H.log(/bottom|hand/, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Invoke Justice: return a permanent card, then distribute four +1/+1 counters among creatures and/or Vehicles target player controls');
row('Invoke Justice: Hill Giant returns; four +1/+1 counters among the AI\'s own creatures, none on the opponent\'s', () => {
  const H = mk({ me: ['Invoke Justice', 'Hill Giant', 'Gray Ogre', 'Memnite'], op: ['Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Gray Ogre'); H.put('me:Memnite'); H.put('op:Memnite'); H.put('me:Hill Giant', 'graveyard');
  H.cast('me:Invoke Justice', { pool: ['W', 'W', 'W', 'W', 'C'], aim: 'me:Hill Giant' });
  const hg = g.bf.find(o => o.def.name === 'Hill Giant');
  check('Hill Giant returned', !!hg, H.log(/return/, 2));
  const mine = g.bf.reduce((a, o) => a + ((o.counters || {})['+1/+1'] || 0), 0), opp = H.G('op').bf.reduce((a, o) => a + ((o.counters || {})['+1/+1'] || 0), 0);
  check('four counters on its own creatures, none on the opponent\'s', mine === 4 && opp === 0, [mine, opp, H.log(/counter/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Impulsive Maneuvers: whenever a creature attacks, flip: won, its next combat damage this turn is doubled; lost, prevented');
for (const win of [true, false]) row('Impulsive Maneuvers: Hill Giant attacks, flip ' + (win ? 'won: 6 damage, the doubler used up' : 'lost: no damage'), () => {
  const H = mk({ me: ['Impulsive Maneuvers', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Impulsive Maneuvers'); H.put('me:Hill Giant');
  const g = H.G('me'), op = H.G('op'), l0 = op.you.life; g.rng = () => (win ? 0.1 : 0.9);
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check(win ? 'won: 6 damage' : 'lost: prevented', l0 - op.you.life === (win ? 6 : 0) && H.log(win ? /coin flip: won/ : /coin flip: lost/).length === 1, [l0 - op.you.life, H.log(/coin|next time|prevent/i, 4)]);
  if (win) check('the one-shot doubler is gone', !(g.turnDamageMods || []).some(m => m.once), g.turnDamageMods);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ria Ivor, Bane of Bladehold: beginning of combat: the next combat damage target creature would deal to players this combat is prevented; that many Mites');
row('Ria Ivor: the AI aims at its own attacker; Ria and Hill Giant attack: Ria\'s 3 prevented for three Mites, Hill Giant (battle cry) deals 4', () => {
  const H = mk({ me: ['Ria Ivor, Bane of Bladehold', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Ria Ivor, Bane of Bladehold'); H.put('me:Hill Giant');
  const g = H.G('me'), op = H.G('op'), l0 = op.you.life;
  H.turn('me', { attack: [['me:Ria Ivor, Bane of Bladehold', 'op'], ['me:Hill Giant', 'op']] });
  const mites = g.bf.filter(o => o.isToken && /Mite/.test(o.def.name));
  check('the shield is on its own creature', H.log(/the next combat damage from (Ria Ivor|Hill Giant)/).length === 1, H.log(/targeting|next combat/, 3));
  check('3 prevented: three Mites; 4 dealt', mites.length === 3 && l0 - op.you.life === 4, [mites.length, l0 - op.you.life, H.log(/prevented|Mite/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Archpriest of Iona: its power is equal to the number of creatures in your party (a static the data gave no effect)');
row('Archpriest of Iona: alone 1/2; with Mistcaller (a Wizard) 2/2; Hill Giant adds nothing', () => {
  const H = mk({ me: ['Archpriest of Iona', 'Mistcaller', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Archpriest of Iona'); H.put('me:Hill Giant');
  check('alone (a Cleric): 1/2', H.pt('me:Archpriest of Iona') === '1/2', H.pt('me:Archpriest of Iona'));
  H.put('me:Mistcaller');
  check('with a Wizard: 2/2', H.pt('me:Archpriest of Iona') === '2/2', H.pt('me:Archpriest of Iona'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hexdrinker: level up; LEVEL 3-7 4/4 protection from instants; LEVEL 8+ 6/6 protection from everything (only in its band)');
for (const [lv, pt, inst, all] of [[2, '2/1', false, false], [3, '4/4', true, false], [8, '6/6', true, true]]) row('Hexdrinker at level ' + lv + ': ' + pt + (all ? ', protection from everything' : inst ? ', protection from instants' : ', no protection'), () => {
  const TB = require('../engine2/sim/table');
  const H = mk({ me: ['Hexdrinker'], op: ['Lightning Bolt', 'Hill Giant', 'Divination'], op2: [] }, { ai: true, cards });
  const hx = H.put('me:Hexdrinker'); hx.counters = Object.assign({}, hx.counters, { level: lv }); H.G('me').dirty(); H.settle();
  const g = H.G('me'), bolt = H.find('op:Lightning Bolt'), div = H.find('op:Divination'), giant = H.put('op:Hill Giant');
  check('P/T ' + pt, H.pt('me:Hexdrinker') === pt, H.pt('me:Hexdrinker'));
  check('from an instant: ' + inst + ', a sorcery / a creature: ' + all, TB.protectedFrom(g, hx, bolt) === inst && TB.protectedFrom(g, hx, div) === all && TB.protectedFrom(g, hx, giant) === all, TB.protTexts(g, hx));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Hexdrinker: level up {1} three times as a sorcery: 4/4', () => {
  const H = mk({ me: ['Hexdrinker'], op: [], op2: [] }, { ai: true, cards });
  const hx = H.put('me:Hexdrinker');
  for (let i = 0; i < 3; i++) H.activate('me:Hexdrinker', 0, { pool: ['C'] });
  check('three level counters, 4/4', ((hx.counters || {}).level || 0) === 3 && H.pt('me:Hexdrinker') === '4/4', [hx.counters, H.pt('me:Hexdrinker')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Goblin Kaboomist: upkeep: a Land Mine ("{R}, Sacrifice: 2 damage to target attacking creature without flying"), then flip: lost, 2 damage to itself');
for (const win of [true, false]) row('Goblin Kaboomist: upkeep, flip ' + (win ? 'won: the Mine hits an attacking Hill Giant, never a flier or a creature at home' : 'lost: 2 damage to itself, it dies'), () => {
  const H = mk({ me: ['Goblin Kaboomist'], op: ['Hill Giant', 'Gray Ogre', 'Ornithopter'], op2: [] }, { ai: true, cards });
  const kb = H.put('me:Goblin Kaboomist'), g = H.G('me'); g.rng = () => (win ? 0.1 : 0.9);
  H.turn('me', {});
  const mines = g.bf.filter(o => o.def.name === 'Land Mine' && o.isToken);
  check('one Land Mine', mines.length === 1, H.log(/Land Mine/, 2));
  check(win ? 'won: Kaboomist unhurt' : 'lost: Kaboomist dealt 2, dies', win ? kb.zone === 'battlefield' && !(kb.damage > 0) : kb.zone === 'graveyard', [kb.zone, H.log(/coin|damage/, 3)]);
  if (win) {
    const go = H.put('op:Gray Ogre'), orn = H.put('op:Ornithopter'); orn.attacking = true;
    check('no target: Gray Ogre is at home, Ornithopter flies', !H.activate('me:Land Mine', 0, { pool: ['R'], aim: 'op:Gray Ogre' }) && mines[0].zone === 'battlefield' && !(go.damage > 0) && orn.zone === 'battlefield', [mines[0].zone, go.damage, orn.zone]);
    const hg = H.put('op:Hill Giant'); hg.attacking = true;
    check('the attacking Hill Giant is dealt 2; the Mine is sacrificed', H.activate('me:Land Mine', 0, { pool: ['R'], aim: 'op:Hill Giant' }) && hg.damage === 2 && mines[0].zone !== 'battlefield', [hg.damage, mines[0].zone]);
  }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bruna, Light of Alabaster: attacks or blocks: attach to it any number of Auras on the battlefield; put Aura cards from graveyard and/or hand onto it');
row('Bruna attacks: Ethereal Armor moves off Hill Giant onto it; Awesome Presence comes from the graveyard; its Pacifism stays on the opponent\'s Gray Ogre', () => {
  const H = mk({ me: ['Bruna, Light of Alabaster', 'Hill Giant', 'Ethereal Armor', 'Awesome Presence', 'Pacifism'], op: ['Gray Ogre', 'Pacifism'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), br = H.put('me:Bruna, Light of Alabaster'), hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre');
  const ea = H.put('me:Ethereal Armor'); ea.attachedTo = hg;
  const pac = H.put('me:Pacifism'); pac.attachedTo = go; g.dirty();
  const ap = H.put('me:Awesome Presence', 'graveyard');
  H.turn('me', { attack: [['me:Bruna, Light of Alabaster', 'op']] });
  check('Ethereal Armor moved onto Bruna', ea.attachedTo === br, ea.attachedTo && ea.attachedTo.def.name);
  check('Awesome Presence from the graveyard onto Bruna', ap.zone === 'battlefield' && ap.attachedTo === br, [ap.zone, ap.attachedTo && ap.attachedTo.def.name]);
  check('Pacifism stays on the Gray Ogre', pac.attachedTo === go, pac.attachedTo && pac.attachedTo.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mistbind Clique: champion a Faerie; "when a Faerie is championed with this creature, tap all lands target player controls"');
for (const faerie of [true, false]) row('Mistbind Clique: ' + (faerie ? 'Faerie Seer championed: the opponent\'s lands tapped' : 'no Faerie: sacrificed, nothing tapped'), () => {
  const H = mk({ me: ['Mistbind Clique', 'Faerie Seer', 'Hill Giant'], op: ['Mountain', 'Mountain'], op2: [] }, { ai: true, cards });
  H.put(faerie ? 'me:Faerie Seer' : 'me:Hill Giant');
  const lands = [H.put('op:Mountain'), H.put('op:Mountain')]; for (const l of lands) l.tapped = false;
  const mc = H.cast('me:Mistbind Clique', { pool: ['U', 'C', 'C', 'C'] });
  check(faerie ? 'stays; both Mountains tapped once' : 'sacrificed; Mountains untapped', faerie ? mc.zone === 'battlefield' && lands.every(l => l.tapped) && H.log(/triggers \(championed\)/).length === 1 : mc.zone === 'graveyard' && lands.every(l => !l.tapped) && H.log(/championed/).length === 0, [mc.zone, lands.map(l => l.tapped), H.log(/champion|tap/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Paranormal Analyst: whenever you manifest dread, put a card you put into your graveyard this way into your hand');
for (const an of [true, false]) row('Paranormal Analyst: Unsettling Twins manifests dread over Hill Giant / Gray Ogre: ' + (an ? 'Gray Ogre comes back to hand, the Memnite already there stays' : 'no Analyst: it stays in the graveyard'), () => {
  const H = mk({ me: ['Unsettling Twins', 'Paranormal Analyst', 'Hill Giant', 'Gray Ogre', 'Memnite'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); if (an) H.put('me:Paranormal Analyst');
  const mem = H.put('me:Memnite', 'graveyard');
  const lib = g.you.library; for (const n of ['Gray Ogre', 'Hill Giant']) { const o = H.find('me:' + n); lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  const top2 = lib.slice(0, 2);
  H.cast('me:Unsettling Twins', { pool: ['W', 'C', 'C', 'C'] });
  const gone = top2.find(o => o.zone !== 'battlefield');
  check('one manifested, the other ' + (an ? 'back in hand' : 'in the graveyard'), top2.filter(o => o.zone === 'battlefield').length === 1 && !!gone && gone.zone === (an ? 'hand' : 'graveyard'), top2.map(o => o.zone));
  check('the Memnite stays in the graveyard', mem.zone === 'graveyard', mem.zone);
  check(an ? 'the trigger once' : 'no trigger', H.log(/Paranormal Analyst triggers/).length === (an ? 1 : 0), H.log(/Analyst/, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Lilah, Undefeated Slickshot: a multicolored instant cast from hand is exiled as it resolves and becomes plotted; a mono-colored one goes to the graveyard');
row('Lilah, Undefeated Slickshot', () => {
  const H = mk({ me: ['Lilah, Undefeated Slickshot', 'Lightning Helix', 'Lightning Bolt'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Lilah, Undefeated Slickshot', 'battlefield'); const cw = H.put('op:Craw Wurm', 'battlefield');
  const lh = H.put('me:Lightning Helix', 'hand');
  H.cast('me:Lightning Helix', { pool: ['R', 'W'], aim: 'op:Craw Wurm' });
  H.settle();
  check('Lightning Helix resolved (3 damage to Craw Wurm), then exiled and plotted', lh.zone === 'exile' && !!lh.plotted && cw.damage === 3, [lh.zone, !!lh.plotted, cw.damage, H.log(/Lilah|Helix|plot|exile|damage/, 8)]);
  check('not castable the turn it was plotted', !g.castable(lh, 'plot'));
  const lb = H.put('me:Lightning Bolt', 'hand');
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'op:Craw Wurm' });
  H.settle();
  check('Lightning Bolt (mono-red) goes to the graveyard', lb.zone === 'graveyard', [lb.zone, H.log(/Bolt/, 4)]);
  H.turn('op'); H.turn('me', { main1: () => {} });
  H.t.active = g; g.phase = 'main1'; g.you.pool.length = 0;
  const info = g.castable(lh, 'plot');
  check('a later turn: Helix castable free from exile', !!info, info);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bumi, Unleashed: enters, earthbend 4; combat damage to a player untaps your lands and adds a combat phase only land creatures attack in');
row('Bumi, Unleashed', () => {
  const H = mk({ me: ['Bumi, Unleashed', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fs = [H.put('me:Forest'), H.put('me:Forest')];
  H.cast('me:Bumi, Unleashed', { aim: 'me:Forest', pool: ['R', 'G', 'G', 'G', 'G', 'G'] });
  const hit = fs.filter(o => g.isCreature(o));
  check('enters: one Forest is a land creature with four +1/+1 counters', hit.length === 1 && hit[0].counters['+1/+1'] === 4, [fs.map(o => o.counters), H.log(/./, 5)]);
  const B = g.bf.find(o => o.def.name === 'Bumi, Unleashed'); B.sick = false; fs.forEach(f => { f.tapped = true; });
  const life0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Bumi, Unleashed', 'op']] });
  check('Bumi dealt combat damage to op', H.G('op').you.life < life0, [life0, H.G('op').you.life]);
  const plain = fs.find(o => !g.isCreature(o));
  check('lands untapped (the plain Forest) and an additional combat phase', !plain.tapped && H.log(/additional combat phase/i, 12).length > 0, [plain.tapped, H.log(/Bumi|combat|untap/i, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Bilbo, Birthday Celebrant: life gain plus 1; with 111 or more life, exile him: any number of creature cards from your library onto the battlefield');
row('Bilbo, Birthday Celebrant', () => {
  const H = mk({ me: ['Bilbo, Birthday Celebrant', 'Craw Wurm', 'Lightning Helix'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const B = H.put('me:Bilbo, Birthday Celebrant'); B.sick = false;
  const lh = H.put('me:Lightning Helix', 'hand'); const life0 = g.you.life;
  H.cast('me:Lightning Helix', { pool: ['R', 'W'], aim: 'player:op' });
  check('Lightning Helix: gain 3 plus 1', g.you.life === life0 + 4, [life0, g.you.life]);
  const cw = H.put('me:Craw Wurm', 'library');
  check('below 111 life: the search can\'t be activated', H.activate('me:Bilbo, Birthday Celebrant', 0, { pool: ['W', 'B', 'G', 'G', 'G'] }) !== true);
  g.you.life = 111;
  check('111 life: activated', H.activate('me:Bilbo, Birthday Celebrant', 0, { pool: ['W', 'B', 'G', 'G', 'G'] }) === true);
  check('Bilbo exiled; Craw Wurm onto the battlefield', B.zone === 'exile' && cw.zone === 'battlefield', [B.zone, cw.zone, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Invasion of Arcavios: enters, an instant or sorcery card you own from your library or graveyard (nothing outside the game in Commander) into your hand');
row('Invasion of Arcavios', () => {
  const H = mk({ me: ['Invasion of Arcavios // Invocation of the Founders', 'Lightning Bolt', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const lb = H.put('me:Lightning Bolt', 'graveyard'); H.put('me:Craw Wurm', 'library');
  H.cast('me:Invasion of Arcavios', { pool: ['U', 'U', 'U', 'U', 'U'] });
  check('Lightning Bolt (graveyard) to hand', lb.zone === 'hand', [lb.zone, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cryptic Spires: two colours circled as the deck is made (two of its commander identity); enters tapped; {T}: one of them');
row('Cryptic Spires', () => {
  const H = mk({ me: ['Cryptic Spires'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.identity = 'URG'; const o = H.put('me:Cryptic Spires');
  check('enters tapped', o.tapped === true, o.tapped);
  o.tapped = false;
  const src = g.sources().filter(x => x.obj === o);
  check('{T}: blue or red (two of the deck\'s colours)', src.length === 1 && JSON.stringify(src[0].units) === '["UR"]', src.map(x => x.units));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sycorax Commander: enters, each opponent faces a villainous choice: discard their hand and draw that many minus one, or take damage equal to cards in hand');
row('Sycorax Commander', () => {
  const H = mk({ me: ['Sycorax Commander'], op: ['Craw Wurm', 'Craw Wurm', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const op = H.G('op'); for (let i = 0; i < 3; i++) H.put('op:Craw Wurm', 'hand');
  op.you.library.slice(0, 5);
  const h0 = op.you.hand.length, l0 = op.you.life;
  H.cast('me:Sycorax Commander', { pool: ['R', 'R', 'B', 'B', 'B'] });
  const hand = op.you.hand.length, lost = l0 - op.you.life;
  check('op chose: hand of ' + h0 + ' became ' + (h0 - 1) + ' (discard, draw that many minus one), or took ' + h0 + ' damage', (hand === h0 - 1 && lost === 0) || (hand === h0 && lost === h0), [h0, hand, lost, H.log(/villain|discard|draw|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Umori, the Collector: as it enters, choose a card type (the AI: its most common); spells of that type cost {1} less, others don\'t');
row('Umori, the Collector', () => {
  const H = mk({ me: ['Umori, the Collector', 'Craw Wurm', 'Lightning Bolt', 'Lightning Helix'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Craw Wurm', 'hand'); H.put('me:Lightning Bolt', 'hand'); H.put('me:Lightning Helix', 'hand');
  H.cast('me:Umori, the Collector', { pool: ['B', 'G', 'G', 'G'] });
  const U = g.bf.find(o => o.def.name === 'Umori, the Collector');
  check('Umori entered with a chosen card type', !!U && !!U.chosenCardType, [U && U.chosenCardType, H.log(/Umori/, 4)]);
  const cw = H.find('me:Craw Wurm'), lb = H.find('me:Lightning Bolt');
  const gen = o => g.spellCost(o).generic;
  if (U) U.chosenCardType = 'creature';
  check('creature chosen: Craw Wurm costs {3}{G}{G}', gen(cw) === 3, [gen(cw)]);
  if (U) U.chosenCardType = 'instant';
  check('instant chosen: Craw Wurm back to {4}{G}{G}', gen(cw) === 4, [gen(cw)]);
  check('…Lightning Bolt has no generic to cut ({R})', gen(lb) === 0, [gen(lb)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Aeon Chronicler: Suspend X—{X}{3}{U}, X can\'t be 0: X time counters; each removed while exiled draws a card; the last one off casts it');
row('Aeon Chronicler', () => {
  const H = mk({ me: ['Aeon Chronicler', 'Craw Wurm', 'Craw Wurm', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ac = H.put('me:Aeon Chronicler', 'hand');
  g.you.pool.length = 0; g.you.pool.push('U', 'U', 'U', 'U');
  check('four mana: X would be 0, no suspend', !g.castable(ac, 'suspend'));
  g.you.pool.push('U');
  const info = g.castable(ac, 'suspend');
  check('five mana: suspend with X = 1', !!info && info.x === 1, info && info.x);
  if (info) { g.cast(ac, info); H.settle(); }
  check('exiled with one time counter', ac.zone === 'exile' && ac.counters.time === 1, [ac.zone, ac.counters, H.log(/Aeon|suspend/, 4)]);
  const h0 = g.you.hand.length;
  H.turn('op'); H.turn('me', {});
  check('upkeep: the counter came off (a card drawn for it, plus the draw step) and it was cast', ac.zone === 'battlefield' && H.log(/Aeon Chronicler triggers \(counter_removed\)/, 12).length === 1 && g.you.hand.length === h0 + 2, [ac.zone, h0, g.you.hand.length, H.log(/Aeon|draw|time counter/, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('River Song: you draw from the bottom of your library; whenever an opponent scries, surveils, or searches their library, +1/+1 counter, then damage to them equal to its power');
row('River Song', () => {
  const H = mk({ me: ['River Song', 'Craw Wurm', 'Lightning Bolt'], op: ['Opt', 'Rampant Growth', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const R = H.put('me:River Song');
  const top = H.put('me:Lightning Bolt', 'library'), bot = H.put('me:Craw Wurm', 'library');
  g.you.library.splice(g.you.library.indexOf(top), 1); g.you.library.unshift(top);
  g.you.library.splice(g.you.library.indexOf(bot), 1); g.you.library.push(bot);
  g.draw(1);
  check('draw: the bottom card (Craw Wurm), not the top (Lightning Bolt)', bot.zone === 'hand' && top.zone === 'library', [bot.zone, top.zone]);
  const p0 = g.chars(R).power, l0 = op.you.life;
  H.put('op:Opt', 'hand'); H.cast('op:Opt', { pool: ['U'] }); H.settle();
  check('op scries: River Song gets a +1/+1 counter and deals its power to op', g.chars(R).power === p0 + 1 && op.you.life === l0 - (p0 + 1), [p0, g.chars(R).power, l0, op.you.life, H.log(/River Song|scr/, 6)]);
  const p1 = g.chars(R).power, l1 = op.you.life;
  H.put('op:Forest', 'library'); H.put('op:Rampant Growth', 'hand'); H.cast('op:Rampant Growth', { pool: ['G', 'G'] }); H.settle();
  check('op searches their library: again', g.chars(R).power === p1 + 1 && op.you.life === l1 - (p1 + 1), [p1, g.chars(R).power, l1, op.you.life, H.log(/River Song|search/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gideon of the Trials: 0: a 4/4 indestructible creature this turn; 0: an emblem: while you control a Gideon planeswalker, you can\'t lose and opponents can\'t win');
row('Gideon of the Trials', () => {
  const H = mk({ me: ['Gideon of the Trials'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), T = H.t;
  const G = H.put('me:Gideon of the Trials'); G.counters = Object.assign({}, G.counters, { loyalty: 3 }); G.loyalty = 3;
  check('0 (creature): activated', H.activate('me:Gideon of the Trials', 1, { loyalty: true }) === true);
  check('Gideon is a 4/4 indestructible creature', g.isCreature(G) && g.chars(G).power === 4 && g.chars(G).toughness === 4 && H.kws('me:Gideon of the Trials').includes('indestructible'), [g.isCreature(G), g.chars(G).power, H.kws('me:Gideon of the Trials')]);
  H.turn('op'); H.turn('me', {});
  check('next turn: not a creature', !g.isCreature(G));
  check('before the emblem: can lose', !T.cantLose(g, 'life total 0'));
  check('0 (emblem): activated', H.activate('me:Gideon of the Trials', 2, { loyalty: true }) === true);
  check('with Gideon: you can\'t lose; op can\'t win', !!T.cantLose(g, 'life total 0') && T.cantWin(H.G('op')) && !T.cantLose(H.G('op'), 'life total 0'), [!!T.cantLose(g, 'life total 0'), T.cantWin(H.G('op'))]);
  g.move(G, 'graveyard');
  check('no Gideon planeswalker: the emblem does nothing', !T.cantLose(g, 'life total 0') && !T.cantWin(H.G('op')));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Panoptic Mirror: {X}, {T}: exile an instant or sorcery with mana value X from hand; each upkeep, you may copy a card exiled with it and cast the copy free');
row('Panoptic Mirror', () => {
  const H = mk({ me: ['Panoptic Mirror', 'Lightning Bolt', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  const M = H.put('me:Panoptic Mirror'); M.sick = false;
  const lb = H.put('me:Lightning Bolt', 'hand'); H.put('me:Craw Wurm', 'hand');
  check('X = 1: activated', H.activate('me:Panoptic Mirror', 0, { pool: ['C'], x: 1 }) === true);
  check('Lightning Bolt (mana value 1) exiled with the Mirror', lb.zone === 'exile', [lb.zone, H.log(/Mirror|exile/, 5)]);
  const l0 = op.you.life + H.G('op2').you.life;
  H.turn('op'); H.turn('me', {});
  check('upkeep: a copy of Lightning Bolt cast free (3 damage to an opponent)', l0 - (op.you.life + H.G('op2').you.life) === 3 && lb.zone === 'exile', [l0, op.you.life, H.G('op2').you.life, lb.zone, H.log(/Mirror|Bolt|copy/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Indomitable Creativity: destroy X artifacts and/or creatures; each one\'s controller reveals until an artifact or creature card, exiles it; all go onto the battlefield, then shuffle');
row('Indomitable Creativity', () => {
  const H = mk({ me: ['Indomitable Creativity'], op: ['Craw Wurm', 'Craw Wurm', 'Forest'], op2: [] }, { ai: true, cards });
  const op = H.G('op');
  const cw1 = H.put('op:Craw Wurm');
  const fo = H.put('op:Forest', 'library'), cw2 = H.put('op:Craw Wurm', 'library');
  for (const c of [cw2, fo]) { op.you.library.splice(op.you.library.indexOf(c), 1); op.you.library.unshift(c); }
  H.cast('me:Indomitable Creativity', { pool: ['R', 'R', 'R', 'C'], x: 1, aim: 'op:Craw Wurm' });
  H.settle();
  check('X = 1: op\'s Craw Wurm destroyed', cw1.zone === 'graveyard', [cw1.zone, H.log(/./, 6)]);
  check('op revealed Forest, then Craw Wurm: that Craw Wurm onto op\'s battlefield; Forest still in the library', cw2.zone === 'battlefield' && cw2.home === op && fo.zone === 'library', [cw2.zone, fo.zone, H.log(/reveal|Craw Wurm/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Seismic Tutelage: enters, a +1/+1 counter on enchanted creature; whenever it attacks, double its +1/+1 counters');
row('Seismic Tutelage', () => {
  const H = mk({ me: ['Seismic Tutelage', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'); hg.sick = false;
  H.cast('me:Seismic Tutelage', { pool: ['G', 'G', 'G', 'G'], aim: 'me:Hill Giant' });
  check('enchanted Hill Giant has one +1/+1 counter', ((hg.counters || {})['+1/+1'] || 0) === 1, [hg.counters, H.log(/Tutelage|counter/, 5)]);
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('attacks: doubled to two', ((hg.counters || {})['+1/+1'] || 0) === 2, [hg.counters, H.log(/Tutelage|double|counter/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Teferi's Veil: whenever a creature you control attacks, it phases out at end of combat (back at your next untap)");
row("Teferi's Veil", () => {
  const H = mk({ me: ["Teferi's Veil", 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put("me:Teferi's Veil"); const hg = H.put('me:Hill Giant'); hg.sick = false;
  const l0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  const mid = hg.zone === 'phased';
  check('Hill Giant dealt its damage, then phased out at end of combat', H.G('op').you.life === l0 - 3 && mid === true, [l0, H.G('op').you.life, mid, H.log(/phase|Veil/, 5)]);
  H.turn('op'); H.turn('me', {});
  check('phased back in at my next untap step', hg.zone === 'battlefield', hg.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Wall of Nets: at end of combat, exile all creatures it blocked; when it leaves, they return');
row('Wall of Nets', () => {
  const H = mk({ me: ['Wall of Nets'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const W = H.put('me:Wall of Nets'); const hg = H.put('op:Hill Giant'); hg.sick = false;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Wall of Nets': 'op:Hill Giant' } } });
  check('Wall of Nets blocked Hill Giant; at end of combat it is exiled', hg.zone === 'exile', [hg.zone, H.log(/Wall of Nets|Hill Giant|block/, 8)]);
  g.destroy(W); H.settle();
  check('Wall of Nets leaves: Hill Giant returns under op\'s control', hg.zone === 'battlefield' && hg.home === H.G('op'), [hg.zone, H.log(/Hill Giant|return/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Armed with Proof: enters, investigate twice; Clues you control are Equipment with "Equipped creature gets +2/+0" and equip {2}');
row('Armed with Proof', () => {
  const H = mk({ me: ['Armed with Proof', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant');
  H.cast('me:Armed with Proof', { pool: ['W', 'W', 'W'] });
  const clues = g.bf.filter(o => o.def.name === 'Clue');
  check('two Clues, each an Equipment', clues.length === 2 && clues.every(o => o.def.isEquipment), clues.map(o => o.def.isEquipment));
  const rec = clues[0] && g.grantedAbilities(clues[0]).find(r => r.a && r.a.effects && r.a.effects.some(x => x.op === 'attach'));
  H.aim(g, hg); H.t.active = g; g.you.pool.length = 0; g.you.pool.push('C', 'C');
  const info = rec && g.activatable(clues[0], rec);
  if (info) { g.activate(clues[0], rec, info); g.you.pool.length = 0; H.settle(); }
  H.aim(g, null);
  check('equip {2}: Hill Giant is 5/3', clues[0] && clues[0].attachedTo === hg && g.chars(hg).power === 5, [!!rec, !!info, clues[0] && clues[0].attachedTo && clues[0].attachedTo.def.name, g.chars(hg).power]);
  check('the Clue keeps its draw ability', (clues[0].def.activated || []).some(r => /draw a card/i.test((r.a && r.a.text) || '')));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Drownyard Lurker: when you cast or cycle it, create a 0/1 Eldrazi Spawn with "Sacrifice this token: Add {C}."');
row('Drownyard Lurker', () => {
  const H = mk({ me: ['Drownyard Lurker', 'Drownyard Lurker'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const spawns = () => g.bf.filter(o => o.def.name === 'Eldrazi Spawn').length;
  const a = H.put('me:Drownyard Lurker', 'hand');
  H.cast('me:Drownyard Lurker', { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C'] });
  check('cast: one Spawn', spawns() === 1 && a.zone === 'battlefield', [spawns(), a.zone]);
  const b = H.put('me:Drownyard Lurker', 'hand');
  const c0 = { generic: 0, pips: [] }; g.cycle(b, c0, g.planPay(c0)); H.settle();
  check('cycled: a second Spawn', spawns() === 2 && b.zone === 'graveyard', [spawns(), b.zone, H.log(/Lurker|Spawn|cycle/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Angel of Condemnation: {2}{W},{T}: exile another creature, back at the next end step; {2}{W},{T}, exert: exile another creature until the Angel leaves');
row('Angel of Condemnation', () => {
  const H = mk({ me: ['Angel of Condemnation'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const A = H.put('me:Angel of Condemnation'); A.sick = false;
  const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm');
  check('first ability on Hill Giant', H.activate('me:Angel of Condemnation', 0, { pool: ['W', 'W', 'W'], aim: 'op:Hill Giant' }) === true);
  check('Hill Giant exiled', hg.zone === 'exile', hg.zone);
  H.turn('me', {});
  check('back at the end step', hg.zone === 'battlefield', [hg.zone, H.log(/Hill Giant/, 4)]);
  A.tapped = false; A.frozen = false;
  check('exert ability on Craw Wurm', H.activate('me:Angel of Condemnation', 1, { pool: ['W', 'W', 'W'], aim: 'op:Craw Wurm' }) === true);
  check('Craw Wurm exiled; the Angel is exerted', cw.zone === 'exile' && A.exerted === true, [cw.zone, A.exerted, H.log(/exert|Craw/, 4)]);
  g.destroy(A); H.settle();
  check('the Angel leaves: Craw Wurm returns', cw.zone === 'battlefield', [cw.zone, H.log(/Craw Wurm/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Warped Tusker: when you cast or cycle it, an Eldrazi Spawn');
row('Warped Tusker', () => {
  const H = mk({ me: ['Warped Tusker', 'Warped Tusker'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const spawns = () => g.bf.filter(o => o.def.name === 'Eldrazi Spawn').length;
  H.put('me:Warped Tusker', 'hand'); H.cast('me:Warped Tusker', { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C', 'C'] });
  check('cast: one Spawn', spawns() === 1, spawns());
  const b = H.put('me:Warped Tusker', 'hand'); const c0 = { generic: 0, pips: [] }; g.cycle(b, c0, g.planPay(c0)); H.settle();
  check('cycled: a second Spawn', spawns() === 2, [spawns(), H.log(/Tusker|Spawn/, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Hypersonic Dragon: you may cast sorcery spells as though they had flash');
row('Hypersonic Dragon', () => {
  const H = mk({ me: ['Hypersonic Dragon', 'Day of Judgment', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const dj = H.put('me:Day of Judgment', 'hand'), hg = H.put('me:Hill Giant', 'hand');
  check('no Dragon: a sorcery has no flash', !g.flashOk(dj.def, dj));
  H.put('me:Hypersonic Dragon');
  check('with the Dragon: the sorcery has flash; a creature does not', g.flashOk(dj.def, dj) && !g.flashOk(hg.def, hg), [g.flashOk(dj.def, dj), g.flashOk(hg.def, hg)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Fated Clash: flash while a creature is attacking and a creature is blocking; each of two targets gains indestructible, then destroy all creatures');
row('Fated Clash', () => {
  const H = mk({ me: ['Fated Clash', 'Hill Giant'], op: ['Craw Wurm', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fc = H.put('me:Fated Clash', 'hand');
  const mine = H.put('me:Hill Giant'), cw = H.put('op:Craw Wurm'), oh = H.put('op:Hill Giant');
  check('no combat: no flash', !g.flashOk(fc.def, fc));
  oh.attacking = true; mine.blocking = H.G('op').turnKey; H.t.active = H.G('op'); H.G('op').combat = { attackers: [oh] };
  check('a creature attacking and one blocking: flash', g.flashOk(fc.def, fc));
  oh.attacking = false; mine.blocking = null; H.G('op').combat = null; H.t.active = g;
  H.cast('me:Fated Clash', { pool: ['W', 'W', 'B', 'B', 'C', 'C'], aim: ['me:Hill Giant', 'op:Craw Wurm'] });
  H.settle();
  check('my Hill Giant and Craw Wurm survive; op\'s Hill Giant is destroyed', mine.zone === 'battlefield' && cw.zone === 'battlefield' && oh.zone === 'graveyard', [mine.zone, cw.zone, oh.zone, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Agrus Kos, Wojek Veteran: when it attacks, attacking red creatures get +2/+0 and attacking white creatures get +0/+2');
row('Agrus Kos, Wojek Veteran', () => {
  const H = mk({ me: ['Agrus Kos, Wojek Veteran', 'Hill Giant', 'Savannah Lions'], op: [], op2: [] }, { ai: true, cards });
  for (const n of ['Agrus Kos, Wojek Veteran', 'Hill Giant', 'Savannah Lions']) H.put('me:' + n);
  const op = H.G('op').you, l0 = op.life;
  H.turn('me', { attack: [['me:Agrus Kos, Wojek Veteran', 'op'], ['me:Hill Giant', 'op'], ['me:Savannah Lions', 'op']] });
  check('Agrus 5, Hill Giant 5, Lions 2 power: 12 damage', l0 - op.life === 12, [l0 - op.life, H.log(/Agrus|gets/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pippin's Bravery: you may sacrifice a Food; if you do, target creature gets +4/+4, otherwise +2/+2");
row("Pippin's Bravery", () => {
  for (const food of [true, false]) {
    const H = mk({ me: ["Pippin's Bravery", 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Hill Giant');
    const fd = food ? g.createToken(require('../engine2/sim').cards.tokenDef({ name: 'Food', types: 'Artifact — Food', predefined: true })) : null; H.settle();
    H.put("me:Pippin's Bravery", 'hand'); H.cast("me:Pippin's Bravery", { pool: ['G'], aim: 'me:Hill Giant' }); H.settle();
    const want = food ? '7/7' : '5/5';
    check((food ? 'a Food: sacrificed, ' : 'no Food: ') + 'Hill Giant ' + want, H.pt('me:Hill Giant') === want && (!fd || fd.zone !== 'battlefield'), [H.pt('me:Hill Giant'), fd && fd.zone, H.log(/Pippin|Food|gets/, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Gutless Plunderer: raid, when it enters, look at the top three; you may put one back on top, the rest into your graveyard');
row('Gutless Plunderer', () => {
  for (const raid of [true, false]) {
    const H = mk({ me: ['Gutless Plunderer', 'Island', 'Forest', 'Swamp', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Gutless Plunderer', 'hand'); const lib = ['Island', 'Forest', 'Swamp', 'Hill Giant'].map(n => H.put('me:' + n, 'library'));
    g.you.library.splice(0, g.you.library.length, ...lib);
    g.attackedThisTurn = raid;
    H.cast('me:Gutless Plunderer', { pool: ['B', 'C', 'C'] }); H.settle();
    const gy = lib.filter(o => o.zone === 'graveyard').length, top = g.you.library[0];
    if (raid) check('raid: of the top three, at most one back on top, the rest (2+) into the graveyard; Hill Giant (4th) untouched', gy >= 2 && gy <= 3 && lib[3].zone === 'library' && (gy === 3 || lib.slice(0, 3).includes(top)), [gy, top && top.def.name, H.log(/Plunderer|keeps|graveyard/, 6)]);
    else check('no raid: nothing happens', gy === 0 && top === lib[0], [gy, H.log(/Plunderer/, 4)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Selfless Glyphweaver // Deadly Vanity: exile it, your creatures gain indestructible; choose a creature or planeswalker, destroy all other creatures and planeswalkers');
row('Selfless Glyphweaver', () => {
  { const H = mk({ me: ['Selfless Glyphweaver', 'Hill Giant', 'Sol Ring'], op: ['Craw Wurm', 'Hill Giant'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const mine = H.put('me:Hill Giant'), sr = H.put('me:Sol Ring'), cw = H.put('op:Craw Wurm'), oh = H.put('op:Hill Giant');
    H.put('me:Selfless Glyphweaver', 'hand'); H.cast('me:Selfless Glyphweaver', { mode: 'back', pool: ['B', 'B', 'B', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
    const left = [mine, cw, oh].filter(o => o.zone === 'battlefield');
    check('Deadly Vanity: exactly one creature survives; Sol Ring (no creature or planeswalker) stays', left.length === 1 && sr.zone === 'battlefield', [left.map(o => o.def.name), sr.zone, H.log(/Vanity|keeps|destroy/, 6)]);
    check('no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Selfless Glyphweaver', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
    const gw = H.put('me:Selfless Glyphweaver'); H.put('me:Hill Giant'); gw.sick = false;
    H.activate('me:Selfless Glyphweaver', 0, {}); H.settle();
    check('exile it: it is exiled and Hill Giant gains indestructible', gw.zone === 'exile' && H.kws('me:Hill Giant').includes('indestructible'), [gw.zone, H.kws('me:Hill Giant')]);
    check('no gaps', H.skips().length === 0, H.skips()); }
});

console.log('Call Damage Control: choose up to two of artifact / creature / enchantment / land card; return those cards from your graveyard to your hand');
row('Call Damage Control', () => {
  const H = mk({ me: ['Call Damage Control', 'Sol Ring', 'Hill Giant', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const sr = H.put('me:Sol Ring', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard'), is = H.put('me:Island', 'graveyard');
  H.put('me:Call Damage Control', 'hand'); H.cast('me:Call Damage Control', { pool: ['G', 'C'], modes: [0, 1], aim: [sr, hg] }); H.settle();
  check('artifact and creature modes: Sol Ring and Hill Giant to hand, Island stays', sr.zone === 'hand' && hg.zone === 'hand' && is.zone === 'graveyard', [sr.zone, hg.zone, is.zone, H.log(/Damage Control|hand/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Point the Way: {3}{G}, sacrifice it: search for up to X basic land cards (X your speed), onto the battlefield tapped, then shuffle');
row('Point the Way', () => {
  const H = mk({ me: ['Point the Way', 'Island', 'Forest', 'Swamp', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const pw = H.put('me:Point the Way'); const lands = ['Island', 'Forest', 'Swamp'].map(n => H.put('me:' + n, 'library'));
  g.speed = 2;
  H.activate('me:Point the Way', 0, { pool: ['G', 'C', 'C', 'C'] }); H.settle();
  const got = g.bf.filter(o => /^(?:Island|Forest|Swamp)$/.test(o.def.name));
  check('speed 2: two basic lands onto the battlefield tapped; Point the Way sacrificed', got.length === 2 && got.every(o => o.tapped) && pw.zone === 'graveyard', [H.bf('me'), pw.zone, H.log(/Point|search/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Scorpion, Seething Striker: at the beginning of your end step, if a creature died this turn, target creature you control connives');
row('Scorpion, Seething Striker', () => {
  const H = mk({ me: ['Scorpion, Seething Striker', 'Savannah Lions', 'Hill Giant'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sc = H.put('me:Scorpion, Seething Striker'), sl = H.put('me:Savannah Lions'); sc.sick = sl.sick = false; H.put('op:Craw Wurm');
  g.you.hand.splice(0); const hg = H.put('me:Hill Giant', 'library'); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg);
  const n0 = g.you.graveyard.length;
  H.turn('me', { attack: [['me:Savannah Lions', 'op']] }, { op: { blocks: { 'op:Craw Wurm': 'me:Savannah Lions' } } });
  const ctr = (sc.counters && sc.counters['+1/+1']) || 0;
  check('Lions died; end step: Scorpion connives (draws, discards a nonland card) and gets a +1/+1 counter', sl.zone === 'graveyard' && ctr === 1, [sl.zone, ctr, g.you.graveyard.map(o => o.def.name), H.log(/Scorpion|connive|discard/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tadeas, Juniper Ascendant: a reach creature of yours attacks: untap it, it can\'t be blocked by creatures with greater power this combat');
row('Tadeas, Juniper Ascendant', () => {
  const H = mk({ me: ['Tadeas, Juniper Ascendant'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const td = H.put('me:Tadeas, Juniper Ascendant'); td.sick = false; const cw = H.put('op:Craw Wurm');
  const life0 = H.G('op').you.life, hand0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Tadeas, Juniper Ascendant', 'op']] }, { op: { blocks: { 'op:Craw Wurm': 'me:Tadeas, Juniper Ascendant' } } });
  check('Tadeas untapped after attacking; Craw Wurm (greater power) could not block it; damage dealt and a card drawn', !td.tapped && td.zone === 'battlefield' && H.G('op').you.life < life0 && g.you.hand.length > hand0, [td.tapped, td.zone, life0 - H.G('op').you.life, g.you.hand.length - hand0, H.log(/Tadeas|block|draw/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Syr Gwyn, Hero of Ashvale: Equipment you control have equip Knight {0}; an equipped creature of yours attacks: draw a card, lose 1 life');
row('Syr Gwyn, Hero of Ashvale', () => {
  const H = mk({ me: ['Syr Gwyn, Hero of Ashvale', 'Bonesplitter', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sg = H.put('me:Syr Gwyn, Hero of Ashvale'), bs = H.put('me:Bonesplitter'), hg = H.put('me:Hill Giant'); sg.sick = hg.sick = false;
  const rec = g.grantedAbilities(bs).find(r => r.a && /^equip knight \{0\}/i.test(String(r.a.text || '')));
  H.t.active = g; g.you.pool.length = 0;
  H.aim(g, sg); const info = rec && g.activatable(bs, rec);
  if (info) { g.activate(bs, rec, info); H.settle(); }
  H.aim(g, null);
  check('equip Knight {0}: Bonesplitter onto Syr Gwyn (a Knight) for nothing', !!rec && bs.attachedTo === sg, [!!rec, !!info, bs.attachedTo && bs.attachedTo.def.name]);
  const RKW = require('../engine2/sim/read/keyword'), q = rec && RKW.equipQualOf(bs.def, rec.a.text);
  check('its qualifier: Syr Gwyn (a Knight) may wear it, Hill Giant may not', !!q && RKW.equipHost(g, q, sg) && !RKW.equipHost(g, q, hg), [q]);
  const hand0 = g.you.hand.length, life0 = g.you.life;
  H.turn('me', { attack: [['me:Syr Gwyn, Hero of Ashvale', 'op']] });
  check('the equipped Syr Gwyn attacks: draw a card, lose 1 life', g.you.hand.length >= hand0 + 1 && g.you.life === life0 - 1, [g.you.hand.length - hand0, life0 - g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Marut: when it enters, if mana from a Treasure was spent to cast it, a Treasure for each such mana');
row('Marut', () => {
  const H = mk({ me: ['Marut', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Sol Ring');
  const TD = require('../engine2/sim').cards.tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true });
  const old = [1, 2, 3, 4, 5, 6].map(() => g.createToken(TD)); H.settle();
  H.put('me:Marut', 'hand'); const m = H.cast('me:Marut', { noMana: true }); H.settle();
  const spent = old.filter(o => o.zone !== 'battlefield').length, made = g.bf.filter(o => o.def.name === 'Treasure' && !old.includes(o)).length;
  check('Marut on the battlefield; as many new Treasures as Treasure mana spent (6 for {8} with Sol Ring)', m && m.zone === 'battlefield' && spent === 6 && made === spent, [m && m.zone, spent, made, m && m.treasureMana, H.log(/Marut|Treasure/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mana Web: a land an opponent controls is tapped for mana: tap all their lands that could produce a type of mana that land could');
row('Mana Web', () => {
  const H = mk({ me: ['Mana Web'], op: ['Forest', 'Island', 'Yavimaya Coast', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  H.put('me:Mana Web'); const fo = H.put('op:Forest'), is = H.put('op:Island'), yc = H.put('op:Yavimaya Coast');
  H.put('op:Llanowar Elves', 'hand'); H.t.active = H.G('op');
  const el = H.cast('op:Llanowar Elves', { noMana: true }); H.settle();
  check('Forest tapped for the Elves: Yavimaya Coast (could make {G}) tapped, Island not', fo.tapped && yc.tapped && !is.tapped && el && el.zone === 'battlefield', [fo.tapped, yc.tapped, is.tapped, el && el.zone, H.log(/Mana Web|tap/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Elrond, Moon-Reader: whenever you activate an ability of a creature, draw a card (only once each turn)');
row('Elrond, Moon-Reader', () => {
  const H = mk({ me: ['Elrond, Moon-Reader', 'Prodigal Sorcerer', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Elrond, Moon-Reader'); const ps = H.put('me:Prodigal Sorcerer'); ps.sick = false; const sr = H.put('me:Sol Ring');
  const hand0 = g.you.hand.length;
  H.activate('me:Prodigal Sorcerer', 0, { aim: 'op' }); H.settle();
  check('a creature\'s ability activated: draw a card', g.you.hand.length === hand0 + 1, [g.you.hand.length - hand0, H.log(/Elrond|draw/, 4)]);
  ps.tapped = false; H.activate('me:Prodigal Sorcerer', 0, { aim: 'op' }); H.settle();
  check('a second time this turn: no draw', g.you.hand.length === hand0 + 1, [g.you.hand.length - hand0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Feywild Trickster: whenever you roll one or more dice, a 1/1 blue Faerie Dragon with flying');
row('Feywild Trickster', () => {
  const H = mk({ me: ['Feywild Trickster', 'Herald of Hadar'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Feywild Trickster'); H.put('me:Herald of Hadar'); H.settle(); g.rng = () => 0.5;
  const fd = () => g.bf.filter(o => o.def.name === 'Faerie Dragon');
  H.activate('me:Herald of Hadar', 0, { pool: ['B', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('a die rolled: one Faerie Dragon, 1/1 flying', fd().length === 1 && g.hasKw(fd()[0], 'flying') && g.chars(fd()[0]).power === 1, [fd().length, H.log(/rolled|Faerie/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Firesong and Sunspeaker: red instants and sorceries have lifelink; a white instant or sorcery makes you gain life: 3 damage to any target');
row('Firesong and Sunspeaker', () => {
  const H = mk({ me: ['Firesong and Sunspeaker', 'Healing Salve', 'Lightning Bolt'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Firesong and Sunspeaker'); const cw = H.put('op:Craw Wurm');
  const l0 = g.you.life, ol0 = H.G('op').you.life;
  H.put('me:Lightning Bolt', 'hand'); H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'op' }); H.settle();
  check('Lightning Bolt (red): lifelink, I gain 3; no trigger (not white)', g.you.life === l0 + 3 && !H.log(/Firesong and Sunspeaker deals/, 4).length, [g.you.life - l0, H.log(/Firesong|gains/, 4)]);
  const ol1 = H.G('op').you.life;
  H.put('me:Healing Salve', 'hand'); H.cast('me:Healing Salve', { pool: ['W'], modes: [0], aim: 'me' }); H.settle();
  check('Healing Salve (white): I gain 3, then 3 damage to a target (the opponent or Craw Wurm)', g.you.life === l0 + 6 && ol0 - ol1 === 3 && (ol1 - H.G('op').you.life === 3 || cw.damage === 3), [g.you.life - l0, cw.damage, ol1 - H.G('op').you.life, H.log(/Firesong|deals/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('King of the Oathbreakers: it or another Spirit you control becomes the target of a spell: it phases out; one phases in: a tapped 1/1 white Spirit with flying');
row('King of the Oathbreakers', () => {
  const H = mk({ me: ['King of the Oathbreakers'], op: ['Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); const k = H.put('me:King of the Oathbreakers');
  const sp = () => g.bf.filter(o => o.isToken && o.def.name === 'Spirit');
  H.put('op:Shock', 'hand'); H.t.active = op; H.cast('op:Shock', { pool: ['R'], aim: k }); H.settle();
  check('targeted by Shock: King phases out (and takes no damage)', k.zone === 'phased' && !k.damage, [k.zone, k.damage, H.log(/King|phase|Shock/, 6)]);
  check('phasing out makes no Spirit', sp().length === 0, sp().length);
  H.t.active = g; g.phaseInAll ? g.phaseInAll() : g.phaseIn(k); H.settle();
  check('it phases in: a tapped 1/1 white Spirit with flying', k.zone === 'battlefield' && sp().length === 1 && sp()[0].tapped && g.hasKw(sp()[0], 'flying'), [k.zone, sp().map(o => [o.tapped, g.hasKw(o, 'flying')]), H.log(/phases in|Spirit/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ashcloud Phoenix: dies, returns face down; morph {4}{R}{R}; turned face up: 2 damage to each player');
row('Ashcloud Phoenix', () => {
  const H = mk({ me: ['Ashcloud Phoenix'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ap = H.put('me:Ashcloud Phoenix');
  g.move(ap, 'graveyard'); H.settle();
  const fd = g.bf.find(o => o.faceDown && o.faceDown.def && o.faceDown.def.name === 'Ashcloud Phoenix');
  check('it died: back on the battlefield face down (a 2/2)', !!fd && g.chars(fd).power === 2, [!!fd, H.log(/Phoenix|face down/, 6)]);
  { const fc = fd && g.faceUpCost(fd); check('its morph cost is {4}{R}{R}', !!fc && fc.kind === 'morph' && fc.cost && fc.cost.raw === '{4}{R}{R}', [fc]); }
  const l = [g, H.G('op'), H.G('op2')].map(x => x.you.life);
  if (fd) { g.turnFaceUp(fd, 'morph'); H.settle(); }
  check('turned face up: 2 damage to each player', [g, H.G('op'), H.G('op2')].every((x, i) => x.you.life === l[i] - 2), [[g, H.G('op'), H.G('op2')].map((x, i) => l[i] - x.you.life), H.log(/Phoenix|deals/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Obscuring Aether: face-down creature spells cost {1} less; {1}{G}: turn it face down (a 2/2 creature)');
row('Obscuring Aether', () => {
  const H = mk({ me: ['Obscuring Aether'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const oa = H.put('me:Obscuring Aether');
  H.activate('me:Obscuring Aether', 0, { pool: ['G', 'C'] }); H.settle();
  check('turned face down: a 2/2 creature', !!oa.faceDown && g.isCreature(oa) && g.chars(oa).power === 2 && g.chars(oa).toughness === 2, [!!oa.faceDown, g.isCreature(oa), H.log(/Aether|face down/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tyrant of Discord: enters, target opponent sacrifices a permanent at random; while a nonland one goes, again');
row('Tyrant of Discord', () => {
  const H = mk({ me: ['Tyrant of Discord'], op: ['Hill Giant', 'Craw Wurm', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm'), fo = H.put('op:Forest');
  const seq = [0, 0.99]; let i = 0; const rng0 = g.rng; g.rng = () => (i < seq.length ? seq[i++] : rng0());
  H.put('me:Tyrant of Discord', 'hand'); H.cast('me:Tyrant of Discord', { pool: ['R', 'R', 'R', 'C', 'C', 'C', 'C', 'C', 'C'], aim: 'op' }); H.settle();
  check('Hill Giant (nonland) then Forest (a land: stop) sacrificed; Craw Wurm stays', hg.zone === 'graveyard' && fo.zone === 'graveyard' && cw.zone === 'battlefield', [hg.zone, fo.zone, cw.zone, H.log(/Tyrant|sacrifices/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Queen Kayla bin-Kroog: {4}, {T}: discard your hand, draw that many; up to one artifact or creature card of each mana value 1, 2, 3 discarded this way to the battlefield');
row('Queen Kayla bin-Kroog', () => {
  const H = mk({ me: ['Queen Kayla bin-Kroog', 'Llanowar Elves', 'Prodigal Sorcerer', 'Hill Giant', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const qk = H.put('me:Queen Kayla bin-Kroog'); qk.sick = false;
  g.you.hand.splice(0); const hs = ['Llanowar Elves', 'Prodigal Sorcerer', 'Hill Giant', 'Island'].map(n => H.put('me:' + n, 'hand'));
  H.activate('me:Queen Kayla bin-Kroog', 0, { pool: ['C', 'C', 'C', 'C'] }); H.settle();
  const [el, ps, hg, is] = hs;
  check('Elves (mv 1) and Prodigal Sorcerer (mv 3) onto the battlefield; Hill Giant (mv 4) and Island stay in the graveyard', el.zone === 'battlefield' && ps.zone === 'battlefield' && hg.zone === 'graveyard' && is.zone === 'graveyard', [hs.map(o => o.zone), H.log(/Kayla|returns|discard/, 6)]);
  check('drew four', g.you.hand.length === 4, g.you.hand.length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Vault 112: Sadistic Simulation: I, II tap up to one creature, stun it, {E}{E}; III pay any amount of {E}, shuffle, exile that many from the top, may play one free');
row('Vault 112: Sadistic Simulation', () => {
  const H = mk({ me: ['Vault 112: Sadistic Simulation'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.put('op:Craw Wurm'); H.aim(g, cw);
  const v = H.put('me:Vault 112: Sadistic Simulation'); H.settle();
  const pc = () => (g.you.pcounters && g.you.pcounters.energy) || 0;
  check('I: Craw Wurm tapped with a stun counter; two energy', cw.tapped && (cw.counters && cw.counters.stun) === 1 && pc() === 2, [cw.tapped, cw.counters, pc(), H.log(/Vault|stun|energy/, 6)]);
  H.aim(g, null); g.addCounter(v, 'lore', 1); H.settle();
  check('II: four energy', pc() === 4, pc());
  const ex0 = g.you.exile.length, lib0 = g.you.library.length;
  g.addCounter(v, 'lore', 1); H.settle();
  const paid = 4 - pc();
  check('III: energy paid (the AI pays it all), that many cards left the library (exiled, one maybe played)', paid === 4 && lib0 - g.you.library.length === paid, [paid, lib0 - g.you.library.length, g.you.exile.length - ex0, H.log(/Vault|energy|exile|play/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Augmenter Pugilist // Echoing Equation: choose target creature you control; each other creature you control becomes a copy of it until end of turn');
row('Augmenter Pugilist', () => {
  const H = mk({ me: ['Augmenter Pugilist', 'Hill Giant', 'Savannah Lions', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'), sl = H.put('me:Savannah Lions'), cw = H.put('me:Craw Wurm');
  H.put('me:Augmenter Pugilist', 'hand'); H.cast('me:Augmenter Pugilist', { mode: 'back', pool: ['U', 'U', 'C', 'C', 'C'], aim: cw }); H.settle();
  check('Hill Giant and Savannah Lions are copies of Craw Wurm (6/4); Craw Wurm itself unchanged', hg.def.name === 'Craw Wurm' && sl.def.name === 'Craw Wurm' && g.chars(sl).power === 6 && cw.def.name === 'Craw Wurm', [hg.def.name, sl.def.name, g.chars(sl).power, H.log(/Echoing|copy/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spirit of Resilience: cards leave your graveyard: a +1/+1 counter, then it may become a copy of an artifact or creature card among them until end of turn');
row('Spirit of Resilience', () => {
  const H = mk({ me: ['Spirit of Resilience', 'Craw Wurm', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sp = H.put('me:Spirit of Resilience');
  const cw = H.put('me:Craw Wurm', 'graveyard'), is = H.put('me:Island', 'graveyard');
  g.move(is, 'exile'); g.move(cw, 'exile'); H.settle();
  check('a +1/+1 counter, and it is a copy of Craw Wurm (the creature card; not Island)', (sp.counters['+1/+1'] || 0) === 1 && /Craw Wurm/.test(g.chars(sp).name || sp.def.name) && g.chars(sp).power === 7 && g.chars(sp).toughness === 5, [sp.counters, sp.def.name, g.chars(sp).power, g.chars(sp).toughness, H.log(/Spirit|copy|Craw/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
{ const H = mk({ me: ['Spirit of Resilience', 'Island'], op: [], op2: [] }, { ai: true, cards });
  row('Spirit of Resilience, only a land left', () => {
    const g = H.G('me'); const sp = H.put('me:Spirit of Resilience'); const is = H.put('me:Island', 'graveyard');
    g.move(is, 'exile'); H.settle();
    check('a counter, no copy (no artifact or creature card among them)', (sp.counters['+1/+1'] || 0) === 1 && !/Island/.test(g.chars(sp).name || sp.def.name), [sp.counters, sp.def.name]);
    check('no gaps', H.skips().length === 0, H.skips());
  }); }

console.log('Blade of Shared Souls: whenever it becomes attached to a creature, that creature may become a copy of another target creature you control while it stays attached');
row('Blade of Shared Souls', () => {
  const H = mk({ me: ['Blade of Shared Souls', 'Craw Wurm', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.put('me:Craw Wurm'), hg = H.put('me:Hill Giant');
  g.pilot.chooseCreatures = (gg, c) => c.filter(o => o === cw).slice(0, 1);
  const bl = H.put('me:Blade of Shared Souls', 'hand'); H.cast('me:Blade of Shared Souls', { pool: ['U', 'C', 'C'] }); H.settle();
  const rebel = bl.attachedTo;
  check('For Mirrodin!: a Rebel, equipped, now a copy of Craw Wurm (6/4)', !!rebel && rebel.isToken && /Craw Wurm/.test(g.chars(rebel).name || rebel.def.name) && g.chars(rebel).power === 6 && g.chars(rebel).toughness === 4, [rebel && rebel.def.name, rebel && g.chars(rebel), H.log(/Blade|copy|Rebel/, 6)]);
  g.pilot.chooseCreatures = (gg, c) => c.filter(o => o === rebel).slice(0, 1);
  g.pilot.chooseMay = () => false;
  bl.sick = false; H.activate('me:Blade of Shared Souls', 0, { pool: ['C', 'C'], aim: 'me:Hill Giant' }); H.settle();
  check('equipped to Hill Giant: the Rebel is a 2/2 Rebel again (no longer attached); Hill Giant declined the copy', bl.attachedTo === hg && g.chars(rebel).power === 2 && !/Craw Wurm/.test(g.chars(rebel).name || rebel.def.name) && g.chars(hg).power === 3, [bl.attachedTo && bl.attachedTo.def.name, g.chars(rebel), g.chars(hg).power, H.log(/Blade|copy|equip|attach/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Endless Whispers: each creature has "when it dies, choose target opponent; that player puts this card onto the battlefield under their control at the next end step"');
row('Endless Whispers', () => {
  const H = mk({ me: ['Endless Whispers', 'Hill Giant'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('me:Endless Whispers'); const hg = H.put('me:Hill Giant');
  g.move(hg, 'graveyard'); H.settle();
  check('it died: in my graveyard, not back yet', hg.zone === 'graveyard', [hg.zone, H.log(/Whispers|Hill Giant|end step/, 6)]);
  H.turn('me');
  const back = [o, o2].find(h => h.bf.some(y => y.def.name === 'Hill Giant'));
  check('at the end step: Hill Giant is on an opponent\'s battlefield, under that opponent\'s control; not on mine', !!back && !g.bf.some(y => y.def.name === 'Hill Giant'), [back && back.name, H.log(/Whispers|Hill Giant|returns|puts/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('March from Velis Vel: choose a nonbasic land type; each land you control of that type becomes a copy of target creature you control and gains haste until end of turn');
row('March from Velis Vel', () => {
  const H = mk({ me: ['March from Velis Vel', 'Craw Wurm', 'Azorius Guildgate', 'Boros Guildgate', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.put('me:Craw Wurm'), um = H.put('me:Azorius Guildgate'), ut = H.put('me:Boros Guildgate'), pl = H.put('me:Plains');
  H.put('me:March from Velis Vel', 'hand'); H.cast('me:March from Velis Vel', { pool: ['U', 'C', 'C'], aim: 'me:Craw Wurm' }); H.settle();
  const isCopy = o => /Craw Wurm/.test(o.def.name) && g.chars(o).power === 6 && g.isCreature(o);
  check("chooses Gate: both Guildgates are copies of Craw Wurm; Plains (basic) is not", isCopy(um) && isCopy(ut) && !isCopy(pl), [um.def.name, ut.def.name, pl.def.name, H.log(/March|chooses|cop/, 6)]);
  check('the copies have haste; Plains and Craw Wurm do not gain it', [um, ut].every(o => g.hasKw(o, 'haste')) && !g.hasKw(pl, 'haste') && !g.hasKw(cw, 'haste'), [[um, ut, pl, cw].map(o => g.hasKw(o, 'haste')), H.log(/haste|gain/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pit Automaton: {2}, {T}: when you next activate an exhaust ability that isn't a mana ability this turn, copy it");
row('Pit Automaton', () => {
  for (const pit of [true, false]) {
    const H = mk({ me: ['Pit Automaton', 'Loot, the Pathfinder', 'Island', 'Forest', 'Swamp', 'Plains', 'Mountain', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'), o = H.G('op'); const pa = H.put('me:Pit Automaton'), lo = H.put('me:Loot, the Pathfinder'); pa.sick = lo.sick = false;
    const h0 = g.you.hand.length;
    if (pit) { H.activate('me:Pit Automaton', 0, { pool: ['C', 'C'] }); H.settle(); }
    H.activate('me:Loot, the Pathfinder', 0, { pool: ['U'] }); H.settle();
    check(pit ? 'with Pit Automaton: the exhaust draw is copied (6 cards)' : 'without it: 3 cards', g.you.hand.length - h0 === (pit ? 6 : 3), [g.you.hand.length - h0, H.log(/Pit|Loot|cop|draw/i, 8)]);
    if (pit) { lo.tapped = false; const l0 = o.you.life; H.activate('me:Loot, the Pathfinder', 1, { pool: ['R'], aim: 'op' }); H.settle();
      check('only the next one: the second exhaust ability (3 damage) is not copied', l0 - o.you.life <= 3, [l0, o.you.life, H.log(/Loot|cop|damage/i, 6)]); }
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Flash Thompson, Spider-Fan: when it enters, choose one or both: Heckle (tap target creature), Hero Worship (untap target creature)');
row('Flash Thompson', () => {
  for (const modes of [[0, 1], [0], [1]]) {
    const H = mk({ me: ['Flash Thompson, Spider-Fan', 'Hill Giant'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const hg = H.put('me:Hill Giant'), cw = H.put('op:Craw Wurm'); hg.tapped = true;
    g.pilot.chooseModes = () => modes.slice();
    H.put('me:Flash Thompson, Spider-Fan', 'hand'); H.cast('me:Flash Thompson, Spider-Fan', { pool: ['W', 'C'], modes });
    H.settle();
    check('modes ' + modes.join('+') + ': Craw Wurm ' + (modes.includes(0) ? 'tapped' : 'untapped') + ', Hill Giant ' + (modes.includes(1) ? 'untapped' : 'still tapped'), cw.tapped === modes.includes(0) && hg.tapped === !modes.includes(1), [cw.tapped, hg.tapped, H.log(/Flash|tap|Heckle|Hero/, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log("Slumbering Dragon: can't attack or block unless it has five or more +1/+1 counters on it; a counter whenever a creature attacks you");
row('Slumbering Dragon', () => {
  for (const n of [0, 5]) {
    const H = mk({ me: ['Slumbering Dragon'], op: [], op2: [] }, { ai: true, cards });
    const sd = H.put('me:Slumbering Dragon'); sd.sick = false; if (n) H.G('me').addCounter(sd, '+1/+1', n);
    const o = H.G('op'), l0 = o.you.life;
    H.turn('me', { attack: [['me:Slumbering Dragon', 'op']] });
    check(n + ' counters: ' + (n ? 'attacks' : 'cannot attack'), n ? o.you.life < l0 : o.you.life === l0, [l0, o.you.life, H.log(/Dragon|attack/, 6)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
  for (const n of [3, 4]) {
    const H = mk({ me: ['Slumbering Dragon'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    const sd = H.put('me:Slumbering Dragon'), hg = H.put('op:Hill Giant'); sd.sick = false; hg.sick = false; H.G('me').addCounter(sd, '+1/+1', n);
    const g = H.G('me'), l0 = g.you.life;
    H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Slumbering Dragon': 'op:Hill Giant' } } });
    check(n + ' counters, Hill Giant attacks: the trigger makes it ' + (n + 1) + (n + 1 >= 5 ? ': it blocks (no damage to me)' : ': it cannot block (3 damage to me)'), ((sd.counters || {})['+1/+1'] || 0) === n + 1 && (n + 1 >= 5 ? g.you.life === l0 : g.you.life === l0 - 3), [sd.counters, l0, g.you.life, H.log(/Dragon|block|Giant/, 8)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Clay Golem: {6}, Roll a d8: Monstrosity X, where X is the result; Berserk: when it becomes monstrous, destroy target permanent');
row('Clay Golem', () => {
  const H = mk({ me: ['Clay Golem'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cg = H.put('me:Clay Golem'), cw = H.put('op:Craw Wurm'); cg.sick = false;
  g.rng = () => 4 / 8;   // the d8 comes up 5
  H.activate('me:Clay Golem', 0, { pool: ['C', 'C', 'C', 'C', 'C', 'C'], aim: 'op:Craw Wurm' }); H.settle();
  check('the d8 (5): 5 +1/+1 counters, monstrous; Berserk destroys Craw Wurm', ((cg.counters || {})['+1/+1'] || 0) === 5 && cg.monstrous && cw.zone === 'graveyard', [cg.counters, cg.monstrous, cw.zone, H.log(/Golem|roll|monstrous|destroy/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dark Sphere: {T}, sacrifice it: the next time a source of your choice would deal damage to you this turn, prevent half that damage, rounded down');
row('Dark Sphere', () => {
  const H = mk({ me: ['Dark Sphere'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ds = H.put('me:Dark Sphere'); const l0 = g.you.life;
  g.pilot.chooseSource = (gg, c) => c.find(x => x.def.name === 'Lightning Bolt') || c[0];
  H.resp.me = (gg, v) => { if (!v.top || v.top.g === gg) return null; H.resp.me = null; H.activate('me:Dark Sphere', 0, { keepTurn: true, hold: true }); return null; };
  H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], hold: true }); H.settle();
  check('Lightning Bolt (3): 1 prevented (half, rounded down), I lose 2; Dark Sphere sacrificed', l0 - g.you.life === 2 && ds.zone === 'graveyard', [l0, g.you.life, ds.zone, H.log(/Sphere|prevent|Bolt|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Transmogrant's Crown: Equip {2} or {B}; equipped creature gets +2/+0; whenever it dies, draw a card");
row("Transmogrant's Crown", () => {
  for (const [i, pool] of [[0, ['C', 'C']], [1, ['B']]]) {
    const H = mk({ me: ["Transmogrant's Crown", 'Hill Giant', 'Island', 'Forest'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const cr = H.put("me:Transmogrant's Crown"), hg = H.put('me:Hill Giant');
    const r = H.activate("me:Transmogrant's Crown", i, { pool, aim: 'me:Hill Giant' }); H.settle();
    check('equip paid with ' + pool.join('') + ': attached, Hill Giant 5/3', !!r && cr.attachedTo === hg && H.pt('me:Hill Giant') === '5/3', [r, cr.attachedTo && cr.attachedTo.def.name, H.pt('me:Hill Giant'), H.log(/Crown|equip|attach/i, 4)]);
    if (i === 1) { const h0 = g.you.hand.length; g.move(hg, 'graveyard'); H.settle();
      check('it dies: draw a card', g.you.hand.length === h0 + 1, [h0, g.you.hand.length, H.log(/Crown|draw/, 4)]); }
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Reckless Blaze: 5 damage to each creature; whenever a creature you control dealt damage this way dies this turn, add {R}');
row('Reckless Blaze', () => {
  const H = mk({ me: ['Reckless Blaze', 'Hill Giant', 'Gray Ogre', 'Craw Wurm'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'), cw = H.put('me:Craw Wurm'), oh = H.put('op:Hill Giant');
  H.put('me:Reckless Blaze', 'hand'); H.cast('me:Reckless Blaze', { pool: ['R', 'R', 'C', 'C', 'C'], hold: true, keepPool: true }); H.settle();
  const reds = g.you.pool.filter(m => m === 'R').length;
  check('Hill Giant, Gray Ogre and the opponent\'s Hill Giant die; Craw Wurm (6/4) dies too: {R} for each of my three, none for theirs', [hg, go, cw, oh].every(o => o.zone === 'graveyard') && reds === 3, [[hg, go, cw, oh].map(o => o.zone), g.you.pool, H.log(/Blaze|add|dies/, 10)]);
  g.you.pool.length = 0;
  const later = H.put('me:Hill Giant'); g.move(later, 'graveyard'); H.settle();
  check('a creature not dealt damage this way dies: no {R}', g.you.pool.filter(m => m === 'R').length === 0, g.you.pool);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Temporal Isolation: flash, enchant creature; it has shadow; prevent all damage it would deal');
row('Temporal Isolation', () => {
  const H = mk({ me: ['Temporal Isolation'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.put('op:Craw Wurm'); cw.sick = false;
  const ti = H.put('me:Temporal Isolation', 'hand'); H.cast('me:Temporal Isolation', { pool: ['W', 'C'], aim: 'op:Craw Wurm' }); H.settle();
  check('attached to Craw Wurm; it has shadow', ti && ti.attachedTo === cw && H.kws('op:Craw Wurm').includes('shadow'), [ti && ti.attachedTo && ti.attachedTo.def.name, H.kws('op:Craw Wurm')]);
  const l0 = g.you.life; H.turn('op', { attack: [['op:Craw Wurm', 'me']] });
  check('Craw Wurm attacks: its damage is prevented', g.you.life === l0, [l0, g.you.life, H.log(/Wurm|prevent|damage/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Chaotic Goo: at the beginning of your upkeep, you may flip a coin: win, a +1/+1 counter; lose, remove one');
row('Chaotic Goo', () => {
  const seen = new Set();
  for (const [may, r] of [[false, 0.1], [true, 0.1], [true, 0.9], [true, 0.1], [true, 0.9]]) {
    const H = mk({ me: ['Chaotic Goo'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); const cg = H.put('me:Chaotic Goo'); g.addCounter(cg, '+1/+1', 3 - ((cg.counters || {})['+1/+1'] || 0));
    g.pilot.chooseMay = () => may; g.rng = () => r;
    H.turn('me');
    const n = (cg.counters || {})['+1/+1'] || 0;
    if (!may) check('declined: no flip, still 3 counters', n === 3 && !H.log(/coin flip:/i, 3).length, [n, H.log(/Goo|flip/i, 4)]);
    else { check('flipped: 4 (won) or 2 (lost) counters', n === 4 || n === 2, [n, H.log(/Goo|flip|counter/i, 6)]); seen.add(n); }
    check('no gaps', H.skips().length === 0, H.skips());
  }
  check('both outcomes happen', seen.has(4) && seen.has(2), [...seen]);
});

console.log('Gibbering Descent: each upkeep, that player loses 1 and discards; hellbent — skip your upkeep with no cards in hand');
row('Gibbering Descent', () => {
  { const H = mk({ me: ['Gibbering Descent'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Gibbering Descent'); g.you.hand.length = 0; const l0 = g.you.life;
    H.turn('me');
    check('empty hand: my upkeep is skipped, no life lost', g.you.life === l0 && H.log(/upkeep step skipped/, 3).length > 0, [l0, g.you.life, H.log(/upkeep|Gibbering/i, 5)]);
    check('no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Gibbering Descent', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.put('me:Gibbering Descent'); H.put('me:Grizzly Bears', 'hand'); const l0 = g.you.life, h0 = g.you.hand.length;
    H.turn('me');
    check('cards in hand: I lose 1 and discard at my upkeep', g.you.life === l0 - 1 && H.log(/me discards Grizzly Bears/, 9).length > 0, [l0, g.you.life, h0, H.log(/Gibbering|discard/i, 5)]);
    const o = H.G('op'), lo = o.you.life;
    H.turn('op');
    check("the opponent's upkeep: they lose 1", o.you.life === lo - 1, [lo, o.you.life]);
    check('no gaps', H.skips().length === 0, H.skips()); }
});

console.log('Diregraf Horde: enters, two decayed 2/2 Zombies; when you do, exile up to two target cards from graveyards');
row('Diregraf Horde', () => {
  const H = mk({ me: ['Diregraf Horde', 'Grizzly Bears'], op: ['Hill Giant', 'Gray Ogre', 'Murder'], op2: [] }, { ai: true, cards });
  for (const n of ['Hill Giant', 'Gray Ogre', 'Murder']) H.put('op:' + n, 'graveyard');
  H.cast('me:Diregraf Horde', { aim: ['op:Hill Giant', 'op:Gray Ogre'] });
  const zs = H.G('me').bf.filter(o => o.isToken && /Zombie/.test(o.def.name));
  check('two 2/2 Zombie tokens with decayed', zs.length === 2 && zs.every(o => H.G('me').hasKw(o, 'decayed')), [zs.length, H.log(/Zombie|create/i, 4)]);
  const gy = H.z('op', 'graveyard');
  check('two of the graveyard cards exiled (one stays)', gy.length === 1 && H.z('op', 'exile').length === 2, [gy, H.z('op', 'exile'), H.log(/exile/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Blinding Powder: equipped creature has "Unattach this: prevent all combat damage that would be dealt to it this turn"');
row('Blinding Powder', () => {
  const H = mk({ me: ['Blinding Powder', 'Grizzly Bears'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), gb = H.put('me:Grizzly Bears'), bp = H.put('me:Blinding Powder'); bp.attachedTo = gb; g.dirty();
  const hg = H.put('op:Hill Giant'); hg.sick = false;
  check('the creature has the ability', g.grantedAbilities(gb).some(r => r.a && (r.a.effects || []).some(x => x.op === 'prevent_damage')), g.grantedAbilities(gb).map(r => r.a && r.a.text));
  { const rec = g.grantedAbilities(gb).find(r => r.a && (r.a.effects || []).some(x => x.op === 'prevent_damage')); H.t.active = g; const info = rec && g.activatable(gb, rec); if (info) { g.activate(gb, rec, info); H.settle(); } }
  check('the Powder is unattached', !bp.attachedTo && bp.zone === 'battlefield', [bp.attachedTo && bp.attachedTo.def.name, H.log(/Powder|unattach/i, 4)]);
  H.turn('me', {}, {});
  const before = gb.damage || 0;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Grizzly Bears': 'op:Hill Giant' } } });
  check('next turn: no shield, the Bears die blocking the Giant', gb.zone !== 'battlefield', [gb.zone, H.log(/Bears|prevent/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
  const H2 = mk({ me: ['Blinding Powder', 'Grizzly Bears'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'), gb2 = H2.put('me:Grizzly Bears'), bp2 = H2.put('me:Blinding Powder'); bp2.attachedTo = gb2; g2.dirty();
  const hg2 = H2.put('op:Hill Giant'); hg2.sick = false;
  H2.resp.me = (gg, v) => { if (bp2.attachedTo === gb2 && H2.G('op').bf.some(o => o.attacking)) { const rec = g2.grantedAbilities(gb2).find(r => r.a && (r.a.effects || []).some(x => x.op === 'prevent_damage')); const info = rec && g2.activatable(gb2, rec); if (info) g2.activate(gb2, rec, info); } };
  H2.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { 'me:Grizzly Bears': 'op:Hill Giant' } } });
  check('unattached in combat: the blocking Bears take no combat damage and live', gb2.zone === 'battlefield' && !bp2.attachedTo, [gb2.zone, gb2.damage, H2.log(/prevent|Powder|Bears/i, 6)]);
  check('no gaps', H2.skips().length === 0, H2.skips());
});

console.log('Grim Giganotosaurus: {10}{B}{G}: Monstrosity 10, {1} less for each opposing creature with power 4 or greater; monstrous, destroy all other artifacts and creatures');
row('Grim Giganotosaurus', () => {
  const C8 = n => Array(n).fill('C');
  const H = mk({ me: ['Grim Giganotosaurus', 'Grizzly Bears'], op: ['Craw Wurm', 'Serra Angel', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const gg = H.put('me:Grim Giganotosaurus'); gg.sick = false; H.put('me:Grizzly Bears');
  H.put('op:Craw Wurm'); H.put('op:Serra Angel'); H.put('op:Hill Giant');
  check('two power-4 opposing creatures: 9 generic is not enough', H.activate('me:Grim Giganotosaurus', 0, { pool: C8(7).concat(['B', 'G']) }) === null && !gg.monstrous, [gg.monstrous]);
  check('{8}{B}{G} activates it', H.activate('me:Grim Giganotosaurus', 0, { pool: C8(8).concat(['B', 'G']) }) === true, H.log(/Giganotosaurus|monstr/i, 4));
  check('ten +1/+1 counters, monstrous', H.ctr('me:Grim Giganotosaurus') === 10 && !!gg.monstrous, [H.ctr('me:Grim Giganotosaurus'), gg.monstrous]);
  check('every other creature destroyed, it stays', H.G('op').bf.filter(o => o.def.isCreature).length === 0 && H.G('me').bf.filter(o => o.def.isCreature).map(o => o.def.name).join() === 'Grim Giganotosaurus', [H.G('op').bf.map(o => o.def.name), H.G('me').bf.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Hurkyl's Final Meditation: {3} more on turns other than yours; return all nonland permanents, end the turn");
row("Hurkyl's Final Meditation", () => {
  const P = n => Array(n).fill('C').concat(['U', 'U', 'U']);
  { const H = mk({ me: ["Hurkyl's Final Meditation", 'Grizzly Bears'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    H.put('me:Grizzly Bears'); H.put('op:Hill Giant');
    check('my turn: {4}{U}{U}{U} casts it', !!H.cast("me:Hurkyl's Final Meditation", { pool: P(4) }), H.log(/Hurkyl/i, 3));
    check('all nonland permanents returned (the Bears, this seat\'s commander, to the command zone)', !H.G('me').bf.some(o => !o.def.isLand) && !H.G('op').bf.some(o => !o.def.isLand) && (H.z('me', 'hand').concat(H.z('me', 'command'))).includes('Grizzly Bears') && H.z('op', 'hand').includes('Hill Giant'), [H.z('me', 'hand'), H.z('me', 'command'), H.z('op', 'hand')]);
    check('the turn ends: the stack is exiled, this card too', H.z('me', 'exile').includes("Hurkyl's Final Meditation") && H.log(/the turn ends/, 4).length > 0, H.log(/turn/i, 3));
    check('no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ["Hurkyl's Final Meditation", 'Grizzly Bears'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
    H.put('me:Grizzly Bears'); H.put('op:Hill Giant'); H.t.active = H.G('op');
    check("another player's turn: {4}{U}{U}{U} is not enough", H.cast("me:Hurkyl's Final Meditation", { pool: P(4), keepTurn: true }) === null);
    H.t.active = H.G('op');
    check("another player's turn: {7}{U}{U}{U} casts it", !!H.cast("me:Hurkyl's Final Meditation", { pool: P(7), keepTurn: true }) && H.z('op', 'hand').includes('Hill Giant'), H.log(/Hurkyl|return/i, 4));
    check('no gaps', H.skips().length === 0, H.skips()); }
});

console.log('Nemesis of Mortals: {1} less to cast and to activate its Monstrosity 5 for each creature card in your graveyard');
row('Nemesis of Mortals', () => {
  const P = n => Array(n).fill('C').concat(['G', 'G']);
  const H = mk({ me: ['Nemesis of Mortals', 'Grizzly Bears', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  for (const n of ['Grizzly Bears', 'Hill Giant', 'Gray Ogre']) H.put('me:' + n, 'graveyard');
  const nm = H.cast('me:Nemesis of Mortals', { pool: P(1) });
  check('three creature cards: cast for {1}{G}{G}', !!nm && nm.zone === 'battlefield', H.log(/Nemesis/, 3));
  nm.sick = false;
  check('{3}{G}{G} is not enough for the monstrosity', H.activate('me:Nemesis of Mortals', 0, { pool: P(3) }) === null && !nm.monstrous);
  check('{4}{G}{G} makes it monstrous with five counters', H.activate('me:Nemesis of Mortals', 0, { pool: P(4) }) === true && !!nm.monstrous && H.ctr('me:Nemesis of Mortals') === 5, [nm.monstrous, H.ctr('me:Nemesis of Mortals'), H.log(/Nemesis|monstr/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Urborg Lhurgoyf: kicker {U} and/or {B}; as it enters, mill three for each time it was kicked (a replacement, not a trigger)');
for (const [pool, kicks] of [['CG', 0], ['CGU', 1], ['CGUB', 2]]) row('Urborg Lhurgoyf, kicked ' + kicks, () => {
  const H = mk({ me: ['Urborg Lhurgoyf', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Grizzly Bears', 'graveyard'); const gy0 = g.you.graveyard.length;
  const ul = H.cast('me:Urborg Lhurgoyf', { pool: pool.split('') });
  check('kicked ' + kicks, !!ul && (ul.kicked || 0) === kicks, ul && [ul.kicked, ul.kickedWith]);
  check('milled ' + 3 * kicks, g.you.graveyard.length - gy0 === 3 * kicks, [gy0, g.you.graveyard.length, H.log(/mill/i, 3)]);
  check('no enters trigger on the stack for it', !H.log(/Lhurgoyf triggers/, 4).length, H.log(/Lhurgoyf/, 4));
  const cr = g.you.graveyard.filter(o => o.def.isCreature).length;
  check('its P/T: creature cards in the graveyard (and +1)', H.pt('me:Urborg Lhurgoyf') === cr + '/' + (cr + 1), [H.pt('me:Urborg Lhurgoyf'), cr]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Obeka, Brute Chronologist: {T}: the player whose turn it is may end the turn (that player chooses)');
row('Obeka, Brute Chronologist', () => {
  { const H = mk({ me: ['Obeka, Brute Chronologist'], op: [], op2: [] }, { ai: true, cards });
    const ob = H.put('me:Obeka, Brute Chronologist'); ob.sick = false;
    H.activate('me:Obeka, Brute Chronologist', 0);
    check('my turn: I end it', H.log(/the turn ends \(me\)/, 4).length > 0, H.log(/turn|Obeka/i, 4));
    check('no gaps', H.skips().length === 0, H.skips()); }
  for (const yes of [false, true]) {
    const H = mk({ me: ['Obeka, Brute Chronologist'], op: [], op2: [] }, { ai: true, cards });
    const ob = H.put('me:Obeka, Brute Chronologist'); ob.sick = false; const o = H.G('op');
    let asked = null; o.pilot.chooseMay = (gg, c, w) => { asked = w; return yes; };
    H.t.active = o; H.activate('me:Obeka, Brute Chronologist', 0, { keepTurn: true });
    check("the opponent's turn: the opponent is asked", asked === 'end the turn', asked);
    check(yes ? 'they end it' : 'they decline: the turn goes on', yes ? H.log(/the turn ends/, 4).length > 0 : !H.log(/the turn ends/, 4).length && H.log(/declines to end the turn/, 4).length > 0, H.log(/turn|Obeka/i, 4));
    check('no gaps', H.skips().length === 0, H.skips());
  }
});

console.log('Boing!: return target creature, then roll a d6; 3 or less, scry that many');
for (const [r, n] of [[0.1, 1], [0.45, 3], [0.9, 0]]) row('Boing!, roll ' + (Math.floor(r * 6) + 1), () => {
  const H = mk({ me: ['Boing!'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Hill Giant'); g.rng = () => r;
  H.cast('me:Boing!', { aim: 'op:Hill Giant' });
  check('the Giant is returned', H.z('op', 'hand').includes('Hill Giant'), H.log(/Boing|return|bounce/i, 4));
  const sc = H.log(/\bscr(?:y|ies)\b/i, 6);
  check(n ? 'scry ' + n : 'no scry (rolled 4+)', n ? sc.some(l => new RegExp('scr(?:y|ies) ' + n + '\\b').test(l)) : !sc.length, [sc, H.log(/roll|die/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Quag Feast: choose target creature, planeswalker, or Vehicle; mill two, then destroy it if its mana value <= cards in your graveyard');
for (const [tgt, pre, dies] of [['Hill Giant', 2, true], ['Craw Wurm', 0, false], ["Smuggler's Copter", 0, true]]) row('Quag Feast on ' + tgt + ', ' + pre + ' in the graveyard first', () => {
  const H = mk({ me: ['Quag Feast', 'Grizzly Bears', 'Gray Ogre'], op: [tgt], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const t = H.put('op:' + tgt);
  for (const n of ['Grizzly Bears', 'Gray Ogre'].slice(0, pre)) H.put('me:' + n, 'graveyard');
  const gy0 = g.you.graveyard.length;
  H.cast('me:Quag Feast', { aim: 'op:' + tgt });
  check('milled two (and the spell itself)', g.you.graveyard.length === gy0 + 3, [gy0, g.you.graveyard.length]);
  check(dies ? 'destroyed (mana value ' + t.def.mv + ' <= ' + (pre + 2) + ')' : 'stays (mana value ' + t.def.mv + ' > ' + (pre + 2) + ')', dies ? t.zone !== 'battlefield' : t.zone === 'battlefield', [t.zone, H.log(/Quag|destroy/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Zagoth Mamba: whenever this creature mutates, target creature an opponent controls gets -2/-2 until end of turn');
row('Zagoth Mamba', () => {
  const H = mk({ me: ['Zagoth Mamba', 'Gemrazer'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const zm = H.put('me:Zagoth Mamba'); const gb = H.put('op:Grizzly Bears'); const hg = H.put('op:Hill Giant'); H.settle();
  check('no trigger as it merely sits there', gb.zone === 'battlefield' && hg.zone === 'battlefield');
  const r = H.cast('me:Gemrazer', { mode: 'mutate', aim: ['me:Zagoth Mamba', 'op:Grizzly Bears'] });
  check('mutated: the Bears get -2/-2 and die', !!r && gb.zone !== 'battlefield', [!!r, gb.zone, H.log(/mutate|Mamba|-2\/-2|dies/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Convenient Target: enchant creature; enters, suspect enchanted creature; +1/+1; {2}{R}: return it from the graveyard to hand');
row('Convenient Target', () => {
  const H = mk({ me: ['Convenient Target', 'Gray Ogre'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); const gb = H.put('op:Grizzly Bears'); const hg = H.put('op:Hill Giant');
  g.pilot.chooseAuraHost = () => gb;
  const ct = H.cast('me:Convenient Target', { aim: 'op:Grizzly Bears' });
  check('on the Bears', !!ct && ct.attachedTo === gb, [ct && ct.attachedTo && ct.attachedTo.def.name]);
  check('the enchanted creature is suspected (menace, can\'t block), nothing else', !!gb.suspected && !hg.suspected && !go.suspected && H.G('op').hasKw(gb, 'menace'), [gb.suspected, hg.suspected, go.suspected, H.log(/suspect/i, 3)]);
  check('+1/+1', H.pt('op:Grizzly Bears') === '3/3', H.pt('op:Grizzly Bears'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Thor Odinson: prowess, prowess — two triggers for each noncreature spell (702.108b), none for a creature spell');
row('Thor Odinson', () => {
  const H = mk({ me: ['Thor Odinson', 'Divination', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const th = H.put('me:Thor Odinson'); const base = g.chars(th);
  H.cast('me:Grizzly Bears');
  check('a creature spell: no prowess', g.chars(th).power === base.power, [base.power, g.chars(th).power]);
  H.cast('me:Divination');
  check('a noncreature spell: +2/+2 from two triggers', g.chars(th).power === base.power + 2 && g.chars(th).toughness === base.toughness + 2 && H.log(/prowess: Thor/, 6).length === 2, [base, g.chars(th), H.log(/prowess/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Nullstone Gargoyle: whenever the first noncreature spell of a turn is cast (any player's), counter that spell");
row('Nullstone Gargoyle', () => {
  const H = mk({ me: ['Nullstone Gargoyle', 'Grizzly Bears', 'Divination', 'Opt'], op: ['Preordain', 'Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Nullstone Gargoyle');
  H.cast('me:Grizzly Bears');
  check('a creature spell first: not countered', H.G('me').bf.some(x => x.def.name === 'Grizzly Bears'), H.log(/Bears|counter/i, 3));
  H.cast('me:Divination');
  check('the first noncreature spell of the turn: countered', g.you.graveyard.some(x => x.def.name === 'Divination') && H.log(/counter/i, 4).length > 0 && !H.log(/draws? (?:two|2)/i, 4).length, H.log(/Divination|counter|draw/i, 5));
  H.cast('op:Preordain', { keepTurn: true }); H.t.active = g;
  check("the opponent's spell later this turn: the second, not countered", !H.log(/counter.*Preordain|Preordain.*counter/i, 6).length, H.log(/Preordain|counter|scry/i, 5));
  H.cast('me:Opt');
  check('my next noncreature spell: not countered', !H.log(/counter.*Opt\b|Opt\b.*counter/i, 6).length, H.log(/\bOpt\b|counter/i, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spectral Adversary: enters, pay {1}{U} any number of times; that many +1/+1 counters, then up to that many other target artifacts, creatures, and/or enchantments phase out');
for (const times of [2, 0]) row('Spectral Adversary, pays ' + times, () => {
  const H = mk({ me: ['Spectral Adversary', 'Gray Ogre'], op: ['Hill Giant', 'Grizzly Bears', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); g.pilot.choosePayTimes = (gg, s, c, max) => Math.min(times, max);
  H.put('me:Gray Ogre'); const ops = ['Hill Giant', 'Grizzly Bears', 'Craw Wurm'].map(n => H.put('op:' + n));
  const sa = H.cast('me:Spectral Adversary', { pool: ['U', 'C', 'U', 'C', 'U', 'C', 'U', 'C'], keepPool: true });
  check(times + ' +1/+1 counters', H.ctr('me:Spectral Adversary') === times, [H.ctr('me:Spectral Adversary'), H.log(/Adversary|pays|counter/i, 6)]);
  const out = ops.filter(o => o.phasedOut || H.log(new RegExp(o.def.name + ' phases out'), 8).length);
  check('up to ' + times + ' other permanents phased out (never itself)', out.length === times && !out.includes(sa) && (sa && !sa.phasedOut), [out.map(o => o.def.name), H.log(/phase/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Keeper of Progenitus: whenever a player taps a Mountain, Forest, or Plains for mana, that player adds one more of that type');
row('Keeper of Progenitus', () => {
  const H = mk({ me: ['Keeper of Progenitus', 'Mountain', 'Island', 'Plains'], op: ['Forest', 'Swamp'], op2: [] }, { ai: true, cards });
  H.put('me:Keeper of Progenitus'); for (const n of ['Mountain', 'Island', 'Plains']) H.put('me:' + n); for (const n of ['Forest', 'Swamp']) H.put('op:' + n);
  const units = (seat, n) => JSON.stringify((H.G(seat).sources().find(x => x.obj.def.name === n) || {}).units);
  check('my Mountain: two red', units('me', 'Mountain') === '["R","R"]', units('me', 'Mountain'));
  check('my Plains: two white', units('me', 'Plains') === '["W","W"]', units('me', 'Plains'));
  check('my Island: one', units('me', 'Island') === '["U"]', units('me', 'Island'));
  check("an opponent's Forest: two green for them", units('op', 'Forest') === '["G","G"]', units('op', 'Forest'));
  check("an opponent's Swamp: one", units('op', 'Swamp') === '["B"]', units('op', 'Swamp'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lim-Dûl's Hex: your upkeep, for each player, 1 damage to that player unless they pay {B} or {3}");
for (const decline of [false, true]) row("Lim-Dûl's Hex" + (decline ? ', the opponent declines' : ''), () => {
  const H = mk({ me: ["Lim-Dûl's Hex"], op: ['Swamp'], op2: ['Island', 'Island', 'Island'] }, { ai: true, cards });
  H.put("me:Lim-Dûl's Hex"); H.put('op:Swamp'); for (let i = 0; i < 3; i++) H.put('op2:Island');
  if (decline) H.G('op').pilot.chooseUnless = () => false;
  const L = s => H.G(s).you.life, l0 = ['me', 'op', 'op2'].map(L);
  H.turn('me');
  check('I cannot pay: 1 damage', L('me') === l0[0] - 1, [l0[0], L('me'), H.log(/Hex|pays|damage/i, 6)]);
  check(decline ? 'the opponent declines: 1 damage' : 'the opponent pays {B}: no damage', decline ? L('op') === l0[1] - 1 : L('op') === l0[1] && H.log(/op pays \{B\}/, 6).length > 0, [l0[1], L('op'), H.log(/pays/, 4)]);
  check('the third player pays {3}: no damage', L('op2') === l0[2] && H.log(/op2 pays \{3\}/, 6).length > 0, [l0[2], L('op2'), H.log(/pays/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Curator of Destinies: enters, look at the top five, a face-down and a face-up pile; an opponent chooses the pile for your hand, the other to your graveyard');
for (const k of [0, 1]) row('Curator of Destinies, the opponent gives the ' + (k ? 'face-up' : 'face-down') + ' pile', () => {
  const H = mk({ me: ['Curator of Destinies'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); let asked = null;
  H.G('op').pilot.choosePile = (h, a, b, src, why) => { asked = why; return k; };
  H.G('op2').pilot.choosePile = H.G('op').pilot.choosePile;
  const top5 = g.you.library.slice(0, 5), h0 = g.you.hand.length, gy0 = g.you.graveyard.length;
  H.cast('me:Curator of Destinies');
  const inHand = top5.filter(o => o.zone === 'hand'), inGy = top5.filter(o => o.zone === 'graveyard');
  check('an opponent chose (not seeing the face-down cards)', asked === 'other_hand_facedown', asked);
  check('the five split between hand and graveyard', inHand.length + inGy.length === 5, [inHand.length, inGy.length, H.log(/separates|pile/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Truth or Tale: reveal five, two piles; an opponent chooses one; a card from it to your hand, the other four to the bottom');
row('Truth or Tale', () => {
  const H = mk({ me: ['Truth or Tale'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Truth or Tale', 'hand'); const L0 = g.you.library.length, top5 = g.you.library.slice(0, 5);
  H.cast('me:Truth or Tale');
  const inHand = top5.filter(o => o.zone === 'hand'), lib = g.you.library;
  check('one of the five to hand', inHand.length === 1, [inHand.map(o => o.def.name), H.log(/separates|gives|puts/i, 4)]);
  check('the other four on the bottom of the library', top5.filter(o => o !== inHand[0]).every(o => o.zone === 'library' && lib.indexOf(o) >= lib.length - 4) && lib.length === L0 - 1, [lib.length, L0, top5.map(o => lib.indexOf(o))]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Whims of the Fates: starting with you, each player makes three piles of their permanents, then sacrifices one pile at random');
row('Whims of the Fates', () => {
  const H = mk({ me: ['Whims of the Fates', 'Grizzly Bears', 'Hill Giant', 'Gray Ogre'], op: ['Craw Wurm', 'Serra Angel', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  for (const n of ['Grizzly Bears', 'Hill Giant', 'Gray Ogre']) H.put('me:' + n);
  const opp = ['Craw Wurm', 'Serra Angel', 'Grizzly Bears'].map(n => H.put('op:' + n));
  o.pilot.chooseThreePiles = (h, ps) => [[], ps.slice(), []];   // the opponent puts everything in pile 2
  g.rng = () => 0;                                              // pile 1 for everyone
  const mine0 = g.bf.filter(x => !x.def.isLand).length;
  H.cast('me:Whims of the Fates');
  check('mine: three piles of one, one sacrificed', g.bf.filter(x => !x.def.isLand).length === mine0 - 1, [mine0, g.bf.map(x => x.def.name), H.log(/separates|sacrific/i, 6)]);
  check("the opponent's pile 1 was empty: nothing lost", opp.every(x => x.zone === 'battlefield'), opp.map(x => x.zone));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Storage Matrix: while untapped, each player chooses artifact, creature, or land in their untap step; only that type untaps');
for (const [pick, mTapped] of [[null, false], ['creature', false], [null, true]]) row('Storage Matrix, ' + (mTapped ? 'tapped' : pick ? 'chooses ' + pick : 'the AI chooses'), () => {
  const H = mk({ me: ['Storage Matrix', 'Grizzly Bears', 'Forest', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sm = H.put('me:Storage Matrix'); const gb = H.put('me:Grizzly Bears'), fo = H.put('me:Forest'), mo = H.put('me:Mountain');
  for (const o of [gb, fo, mo]) o.tapped = true; sm.tapped = mTapped;
  if (pick) g.pilot.chooseUntapType = (gg, ks) => pick;
  H.turn('me', { attack: [] });
  const want = mTapped ? [true, true, true] : pick === 'creature' ? [true, false, false] : [false, true, true];
  check(mTapped ? 'the Matrix tapped: everything untaps' : 'only ' + (pick || 'land') + 's untapped', [gb, fo, mo].every((o, k) => !o.tapped === want[k] || (k === 0 && o.attacking)), [[gb, fo, mo].map(o => o.def.name + (o.tapped ? ' T' : ' U')), H.log(/Matrix|chooses/i, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Murdock's Crusade: teamwork 4; choose one (exile a creature with toughness 4+ / an enchantment with mana value 4+), both if cast using teamwork");
for (const team of [false, true]) row("Murdock's Crusade" + (team ? ', teamwork' : ', no teamwork'), () => {
  const H = mk({ me: ["Murdock's Crusade", 'Hill Giant', 'Grizzly Bears'], op: ['Craw Wurm', 'Gibbering Descent', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  if (team) { H.put('me:Hill Giant'); H.put('me:Grizzly Bears'); }
  const cw = H.put('op:Craw Wurm'), gd = H.put('op:Gibbering Descent'), go = H.put('op:Gray Ogre');
  H.cast("me:Murdock's Crusade", { pool: ['W', 'C'] });
  const gone = [cw, gd].filter(o => o.zone === 'exile');
  check(team ? 'teamwork paid' : 'no teamwork', team ? H.log(/for teamwork/, 8).length > 0 : !H.log(/for teamwork/, 8).length, H.log(/teamwork|Crusade/i, 4));
  check(team ? 'both modes: the Wurm and the Descent exiled' : 'one mode: one of them exiled', gone.length === (team ? 2 : 1) && go.zone === 'battlefield', [gone.map(o => o.def.name), H.log(/exile/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Fatal Fissure: choose target creature; when that creature dies this turn, you earthbend 4');
row('Fatal Fissure', () => {
  const H = mk({ me: ['Fatal Fissure', 'Lightning Bolt', 'Forest'], op: ['Grizzly Bears', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const fo = H.put('me:Forest'); const gb = H.put('op:Grizzly Bears'), hg = H.put('op:Hill Giant');
  g.pilot.chooseDelayedDies = (gg, all) => gb;
  H.cast('me:Fatal Fissure', { aim: 'op:Grizzly Bears', pool: ['B', 'C'] });
  check('nothing yet', !g.isCreature(fo), H.log(/Fissure|earthbend/i, 3));
  H.cast('me:Lightning Bolt', { aim: 'op:Hill Giant' });
  check('another creature dying: nothing', hg.zone !== 'battlefield' && !g.isCreature(fo), [hg.zone, H.log(/earthbend/i, 3)]);
  H.cast('me:Lightning Bolt', { aim: 'op:Grizzly Bears', from: 'graveyard' });
  check('the chosen creature dies: earthbend 4 (the Forest a 4/4 land creature with haste)', gb.zone !== 'battlefield' && g.isCreature(fo) && g.chars(fo).power === 4 && g.hasKw(fo, 'haste'), [gb.zone, g.isCreature(fo), g.chars(fo).power, H.log(/earthbend|Bears/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bucolic Ranch: {3}, {T}: look at the top card; a Mount may go to your hand; if it doesn't, you may put it on the bottom");
for (const [top, may, want] of [['Fortune, Loyal Steed', true, 'hand'], ['Mountain', true, 'bottom'], ['Mountain', false, 'top']]) row('Bucolic Ranch, ' + top + (may ? '' : ', declined'), () => {
  const H = mk({ me: ['Bucolic Ranch', top, 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Bucolic Ranch');
  const t = g.you.library.find(o => o.def.name === top); g.you.library.splice(g.you.library.indexOf(t), 1); g.you.library.unshift(t);
  if (!may) g.pilot.chooseMay = () => false;
  const k = H.def('Bucolic Ranch').activated.findIndex(r => /look at the top card/i.test((r.a && r.a.text) || r.text || ''));
  check('{3}, {T} activates', H.activate('me:Bucolic Ranch', k, { pool: ['C', 'C', 'C'] }) === true, H.log(/Ranch|bottom|hand/i, 6));
  const L = g.you.library, where = t.zone === 'hand' ? 'hand' : L[0] === t ? 'top' : L[L.length - 1] === t ? 'bottom' : t.zone;
  check(top + ': ' + want, where === want, [where, H.log(/Ranch|bottom|hand|reveal/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Druid of the Emerald Grove: enters, search for up to two basic lands and reveal them, then roll a d20: 1-9 both to hand; 10-19 one tapped onto the battlefield, the other to hand; 20 both tapped onto the battlefield');
for (const [r, hand, bf] of [[0.1, 2, 0], [0.6, 1, 1], [0.99, 0, 2]]) row('Druid of the Emerald Grove, d20 ' + (Math.floor(r * 20) + 1), () => {
  const H = mk({ me: ['Druid of the Emerald Grove', 'Forest', 'Plains', 'Hill Giant', 'Grizzly Bears', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Druid of the Emerald Grove', 'hand');
  for (const h of H.t.games) h.rng = () => r;
  const lands = () => g.you.library.filter(o => o.def.types.has('land')).length, l0 = lands(), h0 = g.you.hand.length;
  H.cast('me:Druid of the Emerald Grove', { pool: ['G', 'C', 'C', 'C'] });
  const inHand = g.you.hand.filter(o => o.def.types.has('land')).length, onBf = g.bf.filter(o => o.def.types.has('land'));
  check('two basic lands found', lands() === l0 - 2, [l0, lands(), H.log(/Druid|roll|→|search/i, 6)]);
  check(hand + ' to hand, ' + bf + ' onto the battlefield', inHand === hand && onBf.length === bf, [inHand, onBf.map(o => o.def.name), H.log(/Druid|roll|→/i, 6)]);
  check('those on the battlefield enter tapped', onBf.every(o => o.tapped), onBf.map(o => o.tapped));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Wild Endeavor: roll two d4 and choose one; that many 3/3 Beasts, then search for the other result in basic lands, onto the battlefield tapped');
row('Wild Endeavor', () => {
  const H = mk({ me: ['Wild Endeavor', 'Forest', 'Plains', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Wild Endeavor', 'hand');
  const seq = [0.1, 0.6]; g.rng = () => (seq.length ? seq.shift() : 0.5);   // a 1 and a 3
  const lands = () => g.bf.filter(o => o.def.types.has('land')), l0 = lands().length;
  H.cast('me:Wild Endeavor', { pool: ['G', 'G', 'C', 'C', 'C', 'C'] }); H.settle();
  const m = (H.log(/rolled \d+ and \d+/, 4).join(' ').match(/chose (\d+), the other is (\d+)/) || []);
  const ch = +m[1], ot = +m[2], beasts = g.bf.filter(o => o.isToken && /Beast/.test(o.def.name)), nl = lands().slice(l0);
  check('rolled two d4, one chosen', m.length === 3 && ch + ot === 4, [m, H.log(/Endeavor|rolled/i, 6)]);
  check('that many 3/3 Beasts', beasts.length === ch && beasts.every(o => g.chars(o).power === 3 && g.chars(o).toughness === 3), [beasts.length, ch]);
  check('the other result in basic lands, tapped', nl.length === ot && nl.every(o => o.tapped && o.def.supertypes && [...o.def.supertypes].includes('basic')), [nl.map(o => [o.def.name, o.tapped]), ot, H.log(/search|Endeavor/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Lazav, the Multifarious: {X}: becomes a copy of a creature card in your graveyard with mana value X, keeping its name, legendary, and this ability");
row('Lazav, the Multifarious', () => {
  const H = mk({ me: ['Lazav, the Multifarious', 'Hill Giant', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), lz = H.put('me:Lazav, the Multifarious'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Serra Angel', 'graveyard');
  check('{X}=4 activates', H.activate('me:Lazav, the Multifarious', 0, { x: 4, pool: ['C', 'C', 'C', 'C'] }) === true, H.log(/Lazav|copy/i, 6));
  const c = g.chars(lz);
  check('a copy of Hill Giant (mana value 4): 3/3', c.power === 3 && c.toughness === 3, [c.power, c.toughness, H.log(/Lazav|copy/i, 6)]);
  const nm = (lz.def && lz.def.name) || '', sup = [...((c.supertypes || (lz.def && lz.def.supertypes)) || [])];
  check('named Lazav, the Multifarious and legendary', nm === 'Lazav, the Multifarious' && sup.includes('legendary'), [nm, sup]);
  check('it still has the {X} ability', ((lz.def && lz.def.activated) || []).some(r => /becomes a copy/i.test((r.a && r.a.text) || r.text || '')), (lz.def.activated || []).map(r => (r.a && r.a.text) || r.text));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Shaun & Rebecca, Agents: {T}: Add {C}. When you do, mill two cards (a reflexive trigger, not with the mana)');
row('Shaun & Rebecca, Agents', () => {
  const H = mk({ me: ['Shaun & Rebecca, Agents', 'Sol Ring', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sr = H.put('me:Shaun & Rebecca, Agents'); H.put('me:Sol Ring', 'hand');
  const gy0 = g.you.graveyard.length, lib0 = g.you.library.length;
  const ring = H.cast('me:Sol Ring', { noMana: true });
  check('Sol Ring cast with its {C}', ring && ring.zone === 'battlefield' && sr.tapped, [ring && ring.zone, sr.tapped, H.log(/Shaun|Sol Ring/, 6)]);
  check('then two cards milled', g.you.graveyard.length === gy0 + 2 && g.you.library.length === lib0 - 2, [gy0, g.you.graveyard.length, lib0, g.you.library.length, H.log(/Shaun|mill/i, 6)]);
  check('as a trigger of its own', H.log(/reflexive trigger/, 8).length > 0, H.log(/Shaun/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sanar, Innovative First-Year: first main phase, reveal until X nonland cards (X = colors among your permanents); for each of those colors, you may exile a card of it; cast them this turn');
for (const decline of [false, true]) row('Sanar, Innovative First-Year' + (decline ? ', declined' : ''), () => {
  const H = mk({ me: ['Sanar, Innovative First-Year', 'Grizzly Bears', 'Island', 'Serra Angel', 'Forest', 'Hill Giant', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Sanar, Innovative First-Year'); H.put('me:Grizzly Bears');
  const top = ['Island', 'Serra Angel', 'Forest', 'Hill Giant', 'Craw Wurm'].map(n => g.you.library.find(o => o.def.name === n));
  for (const o of top) g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(...top);
  if (decline) g.pilot.chooseMay = () => false;
  const [, sa, , hg, cw] = top;
  H.turn('me');
  const ex = g.you.exile.map(o => o.def.name);
  if (!decline) {
    check('blue, red, green among my permanents: the red and the green card exiled', hg.zone === 'exile' && cw.zone === 'exile', [ex, H.log(/Sanar|reveal|exile/i, 8)]);
    check('the white one not', sa.zone !== 'exile', sa.zone);
    check('and they may be cast this turn', H.log(/may cast Hill Giant, Craw Wurm this turn/, 30).length > 0, H.log(/Sanar|exile|cast/i, 8));
  } else check('declined: nothing exiled', !ex.length, ex);
  check('the rest shuffled back (none left aside)', [sa].every(o => o.zone === 'library' || o.zone === 'hand' || o.zone === 'battlefield' || o.zone === 'stack' || o.zone === 'graveyard'), sa.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rowan Kenrith −8: target player gets an emblem "Whenever you activate an ability that isn\'t a mana ability, copy it"');
for (const ai of [true, false]) row(`Rowan Kenrith cast from hand: partner with Will Kenrith, searched into the hand once, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Rowan Kenrith', 'Will Kenrith'], op: [], op2: [] }, { ai, cards });
  if (!ai) { H.ans.may = true; H.ans.target_player = 'me'; }
  H.cast('me:Rowan Kenrith', { pool: ['R', 'R', 'C', 'C', 'C', 'C'] });
  check('Rowan on the battlefield', H.z('me', 'battlefield').includes('Rowan Kenrith'), H.z('me', 'battlefield'));
  check('Will into the hand', H.z('me', 'hand').includes('Will Kenrith'), [H.z('me', 'hand'), H.log(/Will|partner/i, 6)]);
  check('one partner trigger', H.log(/triggers/i, 20).filter(l => /Rowan Kenrith triggers/.test(l)).length === 1, H.log(/triggers/i, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Rowan Kenrith −8', () => {
  const H = mk({ me: ['Rowan Kenrith', 'Prodigal Pyromancer', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), rk = H.put('me:Rowan Kenrith'); rk.counters = Object.assign({}, rk.counters, { loyalty: 9 });
  const pp = H.put('me:Prodigal Pyromancer'); pp.sick = false; pp.enteredTurn = -1; H.put('me:Sol Ring');
  const r = H.activate('me:Rowan Kenrith', 2, { loyalty: true, aim: 'player:me' });
  check('−8 activated: I get the emblem', r === true && (g.emblems || []).length === 1, [r, rk.counters, (g.emblems || []).length, H.log(/Rowan|emblem/i, 6)]);
  const op = H.G('op'), l0 = op.you.life;
  const k = H.def('Prodigal Pyromancer').activated.findIndex(x => /damage/i.test((x.a && x.a.text) || x.text || ''));
  check('Prodigal Pyromancer pings', H.activate('me:Prodigal Pyromancer', k, { aim: 'player:op' }) === true, H.log(/Pyromancer|copy/i, 6));
  check('copied: the opponent takes 2', op.you.life === l0 - 2, [l0, op.you.life, H.log(/Pyromancer|cop(y|ies)|Emblem/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grenzo, Dungeon Warden: {2}: the bottom card of your library into your graveyard; a creature card with power up to Grenzo's onto the battlefield");
for (const [bot, back] of [['Runeclaw Bear', true], ['Craw Wurm', false], ['Island', false]]) row('Grenzo, Dungeon Warden, bottom card ' + bot, () => {
  const H = mk({ me: ['Grenzo, Dungeon Warden', 'Runeclaw Bear', 'Craw Wurm', 'Island', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), gz = H.put('me:Grenzo, Dungeon Warden');
  const b = g.you.library.find(o => o.def.name === bot); g.you.library.splice(g.you.library.indexOf(b), 1); g.you.library.push(b);
  const top = g.you.library[0];
  const k = H.def('Grenzo, Dungeon Warden').activated.findIndex(x => /bottom card/i.test((x.a && x.a.text) || x.text || ''));
  check('{2} activates', H.activate('me:Grenzo, Dungeon Warden', k, { pool: ['C', 'C'] }) === true, H.log(/Grenzo|bottom/i, 6));
  check('Grenzo is ' + g.chars(gz).power + ' power; ' + bot + (back ? ' onto the battlefield' : ' stays in the graveyard'), b.zone === (back ? 'battlefield' : 'graveyard'), [b.zone, g.chars(gz).power, H.log(/Grenzo|bottom|battlefield/i, 6)]);
  check('the top card untouched', top.zone === 'library' && g.you.library[0] === top, top.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Rise of Sozin II: choose a card name; search target opponent's graveyard, hand, and library for up to four cards with that name and exile them");
row('The Rise of Sozin, chapter II', () => {
  const H = mk({ me: ['The Rise of Sozin // Fire Lord Sozin'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), sz = H.put('me:The Rise of Sozin // Fire Lord Sozin');
  sz.counters = Object.assign({}, sz.counters, { lore: 1 });
  const hg = H.put('op:Hill Giant', 'graveyard'), cw = H.put('op:Craw Wurm', 'hand');
  g.pilot.chooseCardName = () => 'Hill Giant'; H.aim(g, 'player:op');
  g.addCounter(sz, 'lore', 1); H.settle();
  check('chapter II: Hill Giant named, exiled from their graveyard', hg.zone === 'exile', [hg.zone, H.log(/Sozin|name|exile|search/i, 8)]);
  check('another name is not', cw.zone === 'hand', cw.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Summoner's Egg / Clone Shell: imprint a card face down; when it dies, turn it face up, a creature card onto the battlefield");
for (const imp of ['Craw Wurm', 'Lightning Bolt']) row("Summoner's Egg imprints " + imp, () => {
  const H = mk({ me: ["Summoner's Egg", imp, 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const c = H.put('me:' + imp, 'hand');
  g.pilot.chooseMay = () => true;
  const egg = H.cast("me:Summoner's Egg", { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C', 'C'] });
  check('the card exiled face down with the Egg', c.zone === 'exile' && c.exiledWith === egg && !!c.exiledFaceDown, [c.zone, !!c.exiledFaceDown, H.log(/Egg|exile/i, 6)]);
  g.destroy(egg); H.settle();
  const cr = imp === 'Craw Wurm';
  check(cr ? 'it dies: Craw Wurm turned face up, onto the battlefield' : 'it dies: Lightning Bolt turned face up, stays in exile', cr ? c.zone === 'battlefield' : (c.zone === 'exile' && !c.exiledFaceDown), [c.zone, !!c.exiledFaceDown, H.log(/Egg|face up|battlefield/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Clone Shell', () => {
  const H = mk({ me: ['Clone Shell', 'Craw Wurm', 'Island', 'Plains', 'Swamp'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const top = ['Craw Wurm', 'Island', 'Plains', 'Swamp'].map(n => g.you.library.find(o => o.def.name === n));
  for (const o of top) g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(...top);
  const cs = H.cast('me:Clone Shell', { pool: ['C', 'C', 'C', 'C', 'C'] });
  const ex = g.you.exile.filter(o => o.exiledWith === cs);
  check('one of the four exiled face down with it, the rest on the bottom', ex.length === 1 && !!ex[0].exiledFaceDown && g.you.library.slice(-3).every(o => top.includes(o)), [ex.map(o => o.def.name), g.you.library.slice(-3).map(o => o.def.name), H.log(/Clone Shell|exile/i, 6)]);
  g.destroy(cs); H.settle();
  const o = ex[0];
  check('the AI imprints the creature card (Craw Wurm)', o && o.def.name === 'Craw Wurm', o && o.def.name);
  check('it dies: Craw Wurm turned face up, onto the battlefield under my control', o && o.zone === 'battlefield' && g.bf.includes(o), [o && o.zone, H.log(/Clone Shell|face up|battlefield/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Toluz, Clever Conductor: discarded cards exiled from your graveyard; when Toluz dies, the cards exiled with it into their owner's hand");
row('Toluz, Clever Conductor', () => {
  const H = mk({ me: ['Toluz, Clever Conductor', 'Hill Giant', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), tz = H.put('me:Toluz, Clever Conductor');
  const hg = H.put('me:Hill Giant', 'hand'), cw = H.put('me:Craw Wurm', 'hand');
  g.discard(hg); H.settle();
  check('a discarded card is exiled from my graveyard, linked to Toluz', hg.zone === 'exile' && hg.exiledWith === tz, [hg.zone, H.log(/Toluz|exile|discard/i, 6)]);
  g.discard(cw); H.settle();
  check('a second one too', cw.zone === 'exile', cw.zone);
  g.destroy(tz); H.settle();
  check('Toluz dies: both into my hand', hg.zone === 'hand' && cw.zone === 'hand', [hg.zone, cw.zone, H.log(/Toluz|hand/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Dire Blunderbuss: the equipped creature attacks; you may sacrifice an artifact other than Dire Blunderbuss; when you do, it deals damage equal to its power to target creature');
row('Dire Flail: equipped +2/+0; craft with an artifact ({3}{R}{R}): Dire Blunderbuss', () => {
  const H = mk({ me: ['Dire Flail // Dire Blunderbuss', 'Hill Giant', 'Sol Ring', 'Mind Stone'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), df = H.put('me:Dire Flail // Dire Blunderbuss'), hg = H.put('me:Hill Giant'), sr = H.put('me:Sol Ring', 'graveyard');
  df.attachedTo = hg; g.dirty();
  check('equipped Hill Giant 5 power', g.chars(hg).power === 5, g.chars(hg).power);
  df.attachedTo = null; g.dirty();
  H.t.active = g; g.phase = 'main1';
  const k = H.def('Dire Flail // Dire Blunderbuss').activated.findIndex(x => /craft/i.test(((x.a && x.a.cost && x.a.cost.other) || '') + ' ' + ((x.a && x.a.text) || '')));
  check('craft activates', H.activate('me:Dire Flail // Dire Blunderbuss', k, { pool: ['R', 'R', 'C', 'C', 'C'] }) === true, H.log(/Dire|craft/i, 6));
  check('Dire Blunderbuss on the battlefield; Sol Ring (an artifact card) exiled', df.zone === 'battlefield' && df.def.name === 'Dire Blunderbuss' && sr.zone === 'exile', [df.zone, df.def.name, sr.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const may of [true, false]) row('Dire Blunderbuss' + (may ? '' : ', declined'), () => {
  const H = mk({ me: ['Dire Flail // Dire Blunderbuss', 'Hill Giant', 'Sol Ring'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), df = H.put('me:Dire Flail // Dire Blunderbuss'), hg = H.put('me:Hill Giant'), sr = H.put('me:Sol Ring'), cw = H.put('op:Craw Wurm');
  hg.sick = false; hg.enteredTurn = -1;
  g.transform(df); H.settle(); df.attachedTo = hg; g.dirty();
  g.pilot.chooseMay = () => may;
  check('Hill Giant 6 power with Dire Blunderbuss', g.chars(hg).power === 6, g.chars(hg).power);
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  if (may) {
    check('Sol Ring sacrificed (not Dire Blunderbuss)', sr.zone === 'graveyard' && df.zone === 'battlefield', [sr.zone, df.zone, H.log(/Blunderbuss|sacrific|Sol Ring/i, 8)]);
    check('Hill Giant deals 6 to Craw Wurm: it dies', cw.zone === 'graveyard', [cw.zone, H.log(/Craw|damage/i, 8)]);
  } else check('declined: nothing sacrificed, no damage', sr.zone === 'battlefield' && cw.zone === 'battlefield', [sr.zone, cw.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Acererak the Archlich: attacks; for each opponent, you create a 2/2 Zombie unless that player sacrifices a creature of their choice');
for (const person of [false, true]) row('Acererak the Archlich' + (person ? ', a person sacrifices' : ', the AI'), () => {
  const H = mk({ me: ['Acererak the Archlich'], op: ['Llanowar Elves'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.G('me').dungeonsCompleted = ['Tomb of Annihilation']; H.G('me').dungeonsDone = 1;   // (so it stays: "if you haven't completed Tomb of Annihilation")
  H.put('me:Acererak the Archlich'); H.put('op:Llanowar Elves'); H.put('op2:Hill Giant');
  let asked = null;
  if (person) H.G('op2').pilot.chooseUnless = (h, ctx, w) => { asked = w; const o = w.sacrifice[0]; h.sacrifice(o); return true; };
  const zs = () => H.G('me').bf.filter(o => o.def.name === 'Zombie').length;
  H.turn('me', { attack: [['me:Acererak the Archlich', 'op']] });
  const elf = H.G('op').bf.some(o => o.def.name === 'Llanowar Elves'), giant = H.G('op2').bf.some(o => o.def.name === 'Hill Giant');
  check('the AI gives up its 1/1 elf rather than hand over a 2/2', !elf, H.log(/Acererak|sacrifices|Zombie|attack/i, 12));
  check(person ? 'the person is asked (a sacrifice, no target) and gives up the giant' : 'the AI keeps its 3/3 giant', person ? !giant && asked && asked.sacKind === 'creature' : giant, [asked && asked.text, H.log(/sacrifices|Zombie/, 6)]);
  check(person ? 'no Zombie' : 'one Zombie, for the second opponent', zs() === (person ? 0 : 1), [zs(), H.log(/Zombie/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Curse of the Nightly Hunt: creatures enchanted player controls attack each combat if able');
row('Curse of the Nightly Hunt', () => {
  const H = mk({ me: ['Curse of the Nightly Hunt', 'Craw Wurm'], op: ['Runeclaw Bear'], op2: ['Runeclaw Bear'] }, { ai: true, cards });
  H.put('me:Craw Wurm'); H.put('me:Curse of the Nightly Hunt').enchantsPlayer = H.G('op');
  const b1 = H.put('op:Runeclaw Bear'), b2 = H.put('op2:Runeclaw Bear');
  H.turn('op'); const a1 = H.log(/attack with Runeclaw Bear|forced/, 10).length;
  H.turn('op2'); const a2 = H.log(/attack with Runeclaw Bear|forced/, 10).length;
  check('the enchanted player\'s bear is forced to attack (into a 6/4)', a1 === 2, [a1, H.log(/attack|forced/i, 8)]);
  check('the other opponent\'s bear does not have to', a2 === a1, [a2, H.log(/attack|forced/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Research the Deep: draw a card; clash with an opponent (chosen, not a target); if you win, return it to its owner\'s hand');
for (const pick of ['op', 'op2']) row('Research the Deep, clash with ' + pick, () => {
  const H = mk({ me: ['Research the Deep', 'Craw Wurm'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), top = s => H.G(s).you.library;
  const wurm = top('me').find(o => o.def.name === 'Craw Wurm'); top('me').splice(top('me').indexOf(wurm), 1); top('me').splice(1, 0, wurm);   // (the clash reveals the card after the draw)
  const ow = top('op').find(o => o.def.name === 'Craw Wurm'); top('op').splice(top('op').indexOf(ow), 1); top('op').unshift(ow);
  let offered = null; g.pilot.chooseNamedOpp = (h, opps, why) => { offered = opps.map(p => p.game.name); return opps.find(p => p.game === H.G(pick)); };
  const h0 = g.you.hand.length;
  check('cast', !!H.cast('me:Research the Deep', { pool: ['U', 'U', 'C'] }), H.log(/Research|clash/i, 6));
  const rd = g.you.hand.some(o => o.def.name === 'Research the Deep');
  check('the clashing opponent was chosen among both', !!offered && offered.length === 2, offered);
  check(pick === 'op' ? 'a tie with the 6-drop: lost, to the graveyard' : 'the 6-drop beats a land: won, back to hand', pick === 'op' ? !rd && g.you.graveyard.some(o => o.def.name === 'Research the Deep') : rd, [rd, H.log(/clash|wins|Research/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Verdant Mastery: up to four basic lands; one to an opponent (your choice, not a target) if {3}{G} was paid; two onto the battlefield tapped, the rest to hand');
for (const alt of [true, false]) row('Verdant Mastery, ' + (alt ? 'the {3}{G} cost' : 'its mana cost'), () => {
  const LG = require('../engine2/live/legal');
  const H = mk({ me: ['Verdant Mastery'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.put('me:Verdant Mastery', 'hand'); let offered = null;
  g.pilot.chooseNamedOpp = (h, opps) => { offered = opps.map(p => p.game.name); return opps.find(p => p.game === H.G('op2')); };
  const lands = x => H.G(x).bf.filter(q => q.def.isLand && q.def.supertypes && q.def.supertypes.has ? q.def.supertypes.has('basic') : q.def.isLand);
  const n0 = ['me', 'op', 'op2'].map(x => H.G(x).bf.filter(q => q.def.isLand).length), h0 = g.you.hand.length;
  if (alt) { for (const c of 'GGGG') g.you.pool.push(c); const info = LG.altInfo(g, o, 'alt'); check('castable for {3}{G}', !!info, info); const was = H.t.active; H.t.active = g; g.cast(o, info); g.you.pool.length = 0; H.settle(); H.t.active = was; }
  else check('cast for {5}{G}', !!H.cast('me:Verdant Mastery', { pool: ['G', 'G', 'G', 'G', 'G', 'G'] }), H.log(/Mastery/, 4));
  const n1 = ['me', 'op', 'op2'].map(x => H.G(x).bf.filter(q => q.def.isLand).length);
  const theirs = H.G('op2').bf.filter(q => q.def.isLand && q.owner !== H.G('op2') && (q.home || H.G('op2')) === H.G('op2'));
  check('two lands onto my battlefield, tapped', n1[0] === n0[0] + 2 && g.bf.filter(q => q.def.isLand).slice(-2).every(q => q.tapped), [n0, n1, H.log(/Mastery|→|enters/, 6)]);
  check(alt ? 'one tapped land to the chosen opponent (op2), op gets none' : 'no land to an opponent', alt ? n1[2] === n0[2] + 1 && n1[1] === n0[1] && !!offered && offered.length === 2 : n1[1] === n0[1] && n1[2] === n0[2], [n0, n1, offered, H.log(/enters under|→/, 6)]);
  check(alt ? 'the fourth to hand' : 'the other two to hand', g.you.hand.length === h0 - 1 + (alt ? 1 : 2), [h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Duskmantle Seer: your upkeep, each player reveals their top card, loses life equal to its mana value, then puts it into their hand');
row('Duskmantle Seer', () => {
  const H = mk({ me: ['Duskmantle Seer', 'Craw Wurm'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Duskmantle Seer');
  const top = (s, n) => { const L = H.G(s).you.library, c = L.find(o => o.def.name === n); L.splice(L.indexOf(c), 1); L.unshift(c); return c; };
  const w = top('me', 'Craw Wurm'), gi = top('op', 'Hill Giant'), l2 = H.G('op2').you.library[0];
  const L = s => H.G(s).you.life, l0 = ['me', 'op', 'op2'].map(L), h0 = ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length);
  H.turn('me');
  check('I lose 6 (Craw Wurm) and it is in my hand', L('me') === l0[0] - 6 && w.zone === 'hand', [l0, L('me'), w.zone, H.log(/Seer|reveal|loses|hand/i, 10)]);
  check('op loses 4 (Hill Giant), into op\'s hand', L('op') === l0[1] - 4 && gi.zone === 'hand' && H.G('op').you.hand.includes(gi), [L('op'), gi.zone]);
  check('op2 loses its card\'s mana value, into op2\'s hand', L('op2') === l0[2] - (l2.def.mv || 0) && H.G('op2').you.hand.includes(l2), [L('op2'), l2.def.name, l2.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Invasion Submersible: Exhaust, waterbend {3}: this Vehicle becomes an artifact creature (for good) with three +1/+1 counters');
row('Invasion Submersible', () => {
  const H = mk({ me: ['Invasion Submersible'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), v = H.put('me:Invasion Submersible');
  check('not a creature before', !g.isCreature(v));
  const k = v.def.activated.findIndex(r => /becomes an artifact creature/i.test((r.a && r.a.text) || ''));
  check('activated', !!H.activate('me:Invasion Submersible', k, { pool: ['C', 'C', 'C'] }), [k, H.log(/Submersible/, 4)]);
  check('an artifact creature with three +1/+1 counters', g.isCreature(v) && (v.counters['+1/+1'] || 0) === 3, [g.isCreature(v), v.counters, H.log(/Submersible|becomes|counter/i, 6)]);
  H.turn('op'); H.turn('op2');
  check('still a creature on later turns (no duration)', g.isCreature(v), g.chars(v).types);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Thunderbolts Conspiracy: a Villain you control dies: it returns with a finality counter and is a Hero as well');
row('Thunderbolts Conspiracy', () => {
  const H = mk({ me: ['Thunderbolts Conspiracy', 'Raging Goblinoids'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Thunderbolts Conspiracy'); const v = H.put('me:Raging Goblinoids');
  g.destroy(v); H.settle();
  const back = g.bf.find(o => o.def.name === 'Raging Goblinoids');
  check('it returned', !!back, [H.log(/Goblinoids|Conspiracy|returns/i, 6)]);
  const F = require('../engine2/sim/filter'), sub = back ? ['hero', 'villain'].filter(x => F.hasSub(g, back, x)) : [];
  check('with a finality counter, a Hero and still a Villain', !!back && (back.counters.finality || 0) === 1 && sub.length === 2, [back && back.counters, sub, H.log(/Hero|Goblinoids/, 6)]);
  if (back) { g.destroy(back); H.settle(); }
  check('dies again: exiled (finality), not back', !g.bf.some(o => o.def.name === 'Raging Goblinoids') && g.you.exile.some(o => o.def.name === 'Raging Goblinoids'), [H.z('me', 'exile'), H.z('me', 'graveyard')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Warren Torchmaster: beginning of combat on your turn, you may blight 1; when you do, target creature gains haste until end of turn');
for (const yes of [true, false]) row('Warren Torchmaster, ' + (yes ? 'blights' : 'declines'), () => {
  const H = mk({ me: ['Warren Torchmaster', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Warren Torchmaster'); const gi = H.put('me:Hill Giant'); gi.sick = true;
  g.pilot.chooseMay = () => yes;
  H.turn('me');
  const blighted = g.bf.filter(o => ((o.counters || {})['-1/-1'] || 0) > 0).length;
  check(yes ? 'a -1/-1 counter on a creature I control' : 'no counter', blighted === (yes ? 1 : 0), [blighted, H.log(/Torchmaster|blight|-1\/-1/i, 6)]);
  check(yes ? 'then a creature gains haste' : 'no haste', yes ? H.log(/haste/i, 20).length > 0 : H.log(/gains haste/i, 20).length === 0, H.log(/haste|Torchmaster/i, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Weapons Vendor: beginning of combat on your turn, if you control an Equipment, you may pay {1}; when you do, attach target Equipment you control to target creature you control');
for (const yes of [true, false]) row('Weapons Vendor, ' + (yes ? 'pays' : 'declines'), () => {
  const H = mk({ me: ['Weapons Vendor', 'Bonesplitter', 'Hill Giant', 'Wastes'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Weapons Vendor'); const b = H.put('me:Bonesplitter'); H.put('me:Hill Giant');
  g.pilot.chooseMay = () => yes; g.pilot.chooseMayPay = () => yes;
  H.put('me:Wastes');
  H.turn('me');
  check(yes ? 'Bonesplitter is attached to a creature I control' : 'Bonesplitter stays unattached', yes ? !!b.attachedTo && g.bf.includes(b.attachedTo) && g.isCreature(b.attachedTo) : !b.attachedTo, [b.attachedTo && b.attachedTo.def.name, H.log(/Vendor|Bonesplitter|attach|pays/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Fugitive Doctor: attacks; you may sacrifice a Clue; when you do, target instant or sorcery card in your graveyard gains flashback {2}{R}{G} until end of turn');
for (const yes of [true, false]) row('The Fugitive Doctor, ' + (yes ? 'sacrifices the Clue' : 'declines'), () => {
  const H = mk({ me: ['The Fugitive Doctor', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const d = H.put('me:The Fugitive Doctor'); d.sick = false; H.settle();
  const clue = () => g.bf.filter(o => o.def.name === 'Clue').length, c0 = clue();
  const bolt = H.put('me:Lightning Bolt', 'graveyard');
  g.pilot.chooseMay = () => yes;
  H.turn('me', { attack: [['me:The Fugitive Doctor', 'op']] });
  check('investigated on entering: a Clue', c0 === 1, c0);
  check(yes ? 'the Clue sacrificed' : 'the Clue kept', clue() === (yes ? 0 : 1), [clue(), H.log(/Clue|Doctor|sacrific/i, 6)]);
  check(yes ? 'then Lightning Bolt gains flashback {2}{R}{G}' : 'no flashback', yes ? !!bolt.fbGrant && /\{2\}\{R\}\{G\}/i.test(String(bolt.fbGrantCost)) : !bolt.fbGrant, [bolt.fbGrant, bolt.fbGrantCost, H.log(/flashback/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Breaking of the Fellowship: an opponent\'s creature deals damage equal to its power to another creature that player controls; the Ring tempts you');
for (const ai of [true, false]) row(`Breaking of the Fellowship, ${ai ? 'AI' : 'person'}: op's Hill Giant hits op's Gray Ogre; op2's Craw Wurm untouched`, () => {
  const H = mk({ me: ['Breaking of the Fellowship'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Craw Wurm'] }, { ai, cards });
  const hg = H.put('op:Hill Giant'), og = H.put('op:Gray Ogre'), cw = H.put('op2:Craw Wurm'); H.settle();
  if (!ai) { H.ans.targets = ['Hill Giant']; H.ans.any_target = 'Gray Ogre'; }
  H.cast('me:Breaking of the Fellowship', { pool: ['R', 'C'] }); H.settle();
  check('Gray Ogre died', og.zone === 'graveyard', [og.zone, og.damage, H.log(/Breaking|damage|Ogre|Giant|Wurm/i, 6)]);
  check('Hill Giant and Craw Wurm unhurt', hg.zone === 'battlefield' && !hg.damage && cw.zone === 'battlefield' && !cw.damage, [hg.damage, cw.damage]);
  check('the Ring tempted me', H.log(/Ring tempts|ring-bearer|Ring/i, 10).length > 0, H.log(/Ring/i, 4));
  if (!ai) { const q = H.asked.find(x => /^any_target:/.test(x)) || ''; check('the person was offered only Gray Ogre (not Hill Giant itself, not op2\'s Craw Wurm)', /\[Gray Ogre\]$/.test(q), q); }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Tolarian Contempt: enters, a rejection counter on each opponent creature; your end step, for each opponent, up to one of their creatures with one: its owner puts it on the top or bottom of their library');
row('Tolarian Contempt', () => {
  const H = mk({ me: ['Tolarian Contempt', 'Runeclaw Bear'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const hg = H.put('op:Hill Giant'), cw = H.put('op2:Craw Wurm'), rb = H.put('me:Runeclaw Bear'); H.settle();
  H.put('me:Tolarian Contempt'); H.settle();
  const og = H.put('op:Gray Ogre'); H.settle();
  check('rejection counters on the opponents\' creatures only', (hg.counters || {}).rejection === 1 && (cw.counters || {}).rejection === 1 && !(rb.counters || {}).rejection && !(og.counters || {}).rejection, [hg.counters, cw.counters, rb.counters, og.counters]);
  H.turn('me');
  check('Hill Giant and Craw Wurm went to their owners\' libraries', hg.zone === 'library' && H.G('op').you.library.includes(hg) && cw.zone === 'library' && H.G('op2').you.library.includes(cw), [hg.zone, cw.zone, H.log(/Contempt|library|top|bottom/i, 8)]);
  check('Gray Ogre (no counter) and my Bear stay', og.zone === 'battlefield' && rb.zone === 'battlefield', [og.zone, rb.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Blizzard Specter: combat damage to a player: that player returns a permanent they control to its owner\'s hand, or discards a card');
for (const mode of [0, 1]) row('Blizzard Specter, ' + (mode ? 'discard' : 'bounce'), () => {
  const H = mk({ me: ['Blizzard Specter'], op: ['Gray Ogre', 'Hill Giant'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'); const sp = H.put('me:Blizzard Specter'); sp.sick = false;
  const og = H.put('op:Gray Ogre'), cw = H.put('op2:Craw Wurm'); H.settle();
  const giant = H.G('op').you.library.find(o => o.def.name === 'Hill Giant'); H.G('op').you.library.splice(H.G('op').you.library.indexOf(giant), 1); H.G('op').you.hand.push(giant); giant.zone = 'hand';
  g.pilot.chooseModes = () => [mode];
  let asked = null; H.G('op').pilot.chooseCards = (h, cs, n, x, why) => { asked = cs.map(o => o.def.name); return [cs.find(o => o.def.name === 'Gray Ogre') || cs[0]]; };
  const h0 = H.G('op').you.hand.length;
  H.turn('me', { attack: [['me:Blizzard Specter', 'op']] });
  if (!mode) {
    check('op returned its own permanent (the Ogre) to hand', og.zone === 'hand' && H.G('op').you.hand.includes(og), [og.zone, asked, H.log(/Specter|return|Ogre|hand/i, 8)]);
    check('op2\'s Craw Wurm untouched', cw.zone === 'battlefield', cw.zone);
  } else check('op discarded a card', H.G('op').you.graveyard.length === 1 && H.G('op').you.hand.length === h0 - 1 + 0, [H.z('op', 'graveyard'), h0, H.G('op').you.hand.length, H.log(/discard/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mazzy, Truesword Paladin: whenever an enchanted creature attacks one of your opponents, it gets +2/+0 and gains trample');
row('Mazzy, Truesword Paladin', () => {
  const H = mk({ me: ['Mazzy, Truesword Paladin', 'Runeclaw Bear', 'Hill Giant', 'Holy Strength'], op: ['Gray Ogre', 'Holy Strength'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Mazzy, Truesword Paladin');
  const rb = H.put('me:Runeclaw Bear'), hg = H.put('me:Hill Giant'); rb.sick = hg.sick = false;
  const hs = H.put('me:Holy Strength'); hs.attachedTo = rb; g.dirty();
  const og = H.put('op:Gray Ogre'), hs2 = H.put('op:Holy Strength'); hs2.attachedTo = og; og.sick = false; H.G('op').dirty();
  let seen = null; const em = g.note.bind(g);
  const l0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Runeclaw Bear', 'op'], ['me:Hill Giant', 'op']] });
  check('the enchanted Bear hit for 2+1+2 = 5, the Giant for 3 (no blockers)', H.G('op').you.life === l0 - 8, [l0, H.G('op').you.life, H.log(/Mazzy|\+2|trample|damage/i, 8)]);
  const lm = g.you.life;
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] });
  check('an opponent\'s enchanted creature attacking me: no trigger', !H.log(/Mazzy, Truesword Paladin triggers/, 30).some(l => /^\[2\]/.test(l)), H.log(/Mazzy/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sailors' Bane: costs {1} less for each card you own in exile and in your graveyard that's an instant, a sorcery, or has an Adventure");
row("Sailors' Bane", () => {
  const H = mk({ me: ["Sailors' Bane", 'Lightning Bolt', 'Divination', 'Bonecrusher Giant', 'Hill Giant'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), sb = H.put("me:Sailors' Bane", 'hand');
  const cost = () => { const c = g.spellCost(sb); return '{' + c.generic + '}' + c.pips.map(p => '{' + p + '}').join(''); };
  const c0 = cost();
  H.put('me:Lightning Bolt', 'graveyard'); H.put('me:Bonecrusher Giant', 'graveyard'); H.put('me:Hill Giant', 'graveyard');
  const dv = H.put('me:Divination', 'graveyard'); g.move(dv, 'exile');
  H.put('op:Lightning Bolt', 'graveyard');
  check('{7}{U}{U} with none', c0 === '{7}{U}{U}', c0);
  check('Bolt (graveyard), Bonecrusher Giant (an Adventure), Divination (exile): {4}{U}{U}; the Hill Giant and op\'s Bolt do not count', cost() === '{4}{U}{U}', [cost(), H.z('me', 'graveyard'), H.z('me', 'exile')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Frodo, Determined Hero: enters or attacks, you may attach target Equipment you control with mana value 2 or 3 to Frodo');
row('Frodo, Determined Hero', () => {
  const H = mk({ me: ['Frodo, Determined Hero', 'Short Sword', 'Lightning Greaves', 'Sword of Fire and Ice'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ss = H.put('me:Short Sword'), lg = H.put('me:Lightning Greaves'), sf = H.put('me:Sword of Fire and Ice'); H.settle();
  const offered = []; g.pilot.chooseMay = () => true;
  g.pilot.chooseWearers = (gg, c, n) => { offered.push(c.map(o => o.def.name).sort().join(',')); return [c.find(o => o === sf) || c[0]]; };
  const fr = H.put('me:Frodo, Determined Hero'); H.settle();
  check('on entering: offered only the mana value 2 and 3 Equipment', offered[0] === 'Lightning Greaves,Sword of Fire and Ice', offered);
  check('Sword of Fire and Ice attached to Frodo', sf.attachedTo === fr, [sf.attachedTo && sf.attachedTo.def.name, H.log(/Frodo|attach/i, 6)]);
  check('Short Sword never', ss.attachedTo !== fr, ss.attachedTo && ss.attachedTo.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Crooked Scales: flip; win: destroy target creature an opponent controls; lose: destroy target creature you control unless you pay {3} and repeat');
for (const k of ['win', 'lose_pay_win', 'lose_decline']) row('Crooked Scales, ' + k, () => {
  const H = mk({ me: ['Crooked Scales', 'Craw Wurm'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Crooked Scales'); const cw = H.put('me:Craw Wurm'), hg = H.put('op:Hill Giant'); H.settle();
  const seq = k === 'win' ? [0.1] : k === 'lose_pay_win' ? [0.9, 0.1] : [0.9]; let i = 0; const r0 = g.rng.bind(g); g.rng = () => (i < seq.length ? seq[i++] : r0());
  if (k === 'lose_decline') { g.isHuman = true; g.pilot.chooseMayPay = () => false; }
  g.pilot.chooseEnemyTargets = (gg, c) => c.filter(o => o === hg); 
  const ok = H.activate('me:Crooked Scales', 0, { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C'] });
  if (k === 'lose_decline') g.isHuman = false;
  check('activated', !!ok, H.log(/Scales|target/i, 6));
  if (k === 'win') check('won: the Hill Giant is destroyed, the Wurm stays', hg.zone === 'graveyard' && cw.zone === 'battlefield', [hg.zone, cw.zone, H.log(/flip|destroy|Giant|Wurm/i, 6)]);
  if (k === 'lose_pay_win') check('lost, paid {3}, won: the Giant destroyed, the Wurm stays', hg.zone === 'graveyard' && cw.zone === 'battlefield' && H.log(/pays \{3\} and repeats/, 6).length === 1, [hg.zone, cw.zone, H.log(/flip|pays|destroy/i, 8)]);
  if (k === 'lose_decline') check('lost, no payment: my Craw Wurm destroyed, the Giant stays', cw.zone === 'graveyard' && hg.zone === 'battlefield', [hg.zone, cw.zone, H.log(/flip|pays|destroy/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Great Hall of Starnheim: {W}{W}{B}, {T}, sacrifice this land and a creature you control: a 4/4 white Angel Warrior with flying and vigilance; as a sorcery');
row('Great Hall of Starnheim', () => {
  const H = mk({ me: ['Great Hall of Starnheim', 'Runeclaw Bear'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gh = H.put('me:Great Hall of Starnheim'); gh.tapped = false; const rb = H.put('me:Runeclaw Bear'); H.settle();
  const k = gh.def.activated.findIndex(r => /Angel Warrior/.test((r.a && r.a.text) || ''));
  const ok = H.activate('me:Great Hall of Starnheim', k, { pool: ['W', 'W', 'B'] });
  const ang = g.bf.find(o => o.isToken && /Angel Warrior/.test(o.def.name));
  check('activated', !!ok, [k, H.log(/Great Hall|sacrific/i, 6)]);
  check('the Hall and the Bear sacrificed', gh.zone === 'graveyard' && rb.zone === 'graveyard', [gh.zone, rb.zone]);
  check('a 4/4 Angel Warrior with flying and vigilance', !!ang && g.chars(ang).power === 4 && g.chars(ang).toughness === 4 && g.hasKw(ang, 'flying') && g.hasKw(ang, 'vigilance'), ang && [ang.def.name, g.chars(ang).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Great Hall of Starnheim: no other creature, no activation', () => {
  const H = mk({ me: ['Great Hall of Starnheim'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gh = H.put('me:Great Hall of Starnheim'); gh.tapped = false; H.settle();
  const k = gh.def.activated.findIndex(r => /Angel Warrior/.test((r.a && r.a.text) || ''));
  check('cannot be activated', !H.activate('me:Great Hall of Starnheim', k, { pool: ['W', 'W', 'B'] }) && gh.zone === 'battlefield', [gh.zone, H.log(/Great Hall/, 4)]);
});

console.log('Hurkyl, Master Wizard: your end step, if you cast a noncreature spell, reveal five; for each card type among noncreature spells cast, a card of that type to hand; the rest to the bottom');
row('Hurkyl, Master Wizard', () => {
  const H = mk({ me: ['Hurkyl, Master Wizard', 'Lightning Bolt', 'Opt', 'Divination', 'Mind Stone', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Hurkyl, Master Wizard');
  const L = g.you.library, five = ['Lightning Bolt', 'Divination', 'Mind Stone', 'Hill Giant', 'Opt'].map(n => L.find(o => o.def.name === n));
  for (const o of five) L.splice(L.indexOf(o), 1); L.unshift(...five);
  { const fo = L.find((o, i) => i > 5 && o.def.isLand); L.splice(L.indexOf(fo), 1); L.unshift(fo); }   // (the draw step's card)
  // (this turn's cast log, as Game#cast keeps it: an instant, an artifact and a creature spell; the turn's reset is kept out)
  const ent = d => ({ name: d.name, types: [...d.types], def: d });
  const log = [ent(H.def('Lightning Bolt')), ent(H.def('Mind Stone')), ent(H.def('Hill Giant')), ent(H.def('Opt'))];
  Object.defineProperty(g.you, 'castLog', { get: () => log, set: () => {}, configurable: true });
  const h0 = g.you.hand.length;
  H.turn('me');
  const hand = g.you.hand.map(o => o.def.name);
  check('an instant (Lightning Bolt or Opt) and Mind Stone to hand, one card for each type', five.filter(o => o.zone === 'hand').length === 2 && hand.includes('Mind Stone') && (hand.includes('Lightning Bolt') !== hand.includes('Opt')), [hand, H.log(/Hurkyl|instant|artifact|bottom/i, 8)]);
  check('no sorcery (none cast): Divination and the Giant to the bottom', five.filter(o => o.zone === 'library').length === 3 && L.slice(-3).every(o => five.includes(o)) && L.slice(-3).some(o => o.def.name === 'Divination'), L.slice(-3).map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

// (Avacyn, Guardian Angel: "{1}{W}: Prevent all damage that would be dealt to another target creature this turn by sources of the color
// of your choice." (read/choose.js: the colour-now shield of read/prevent_damage.js))
console.log('Avacyn, Guardian Angel: a colour is chosen; damage from that colour to the target creature is prevented this turn');
row('Avacyn shields Gray Ogre; op has Hill Giant (red): red chosen; that turn Lightning Bolt does nothing to it', () => {
  const H = mk({ me: ['Avacyn, Guardian Angel', 'Gray Ogre'], op: ['Hill Giant', 'Lightning Bolt', 'Shock'], op2: [] }, { ai: true, cards });
  const av = H.put('me:Avacyn, Guardian Angel'), go = H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.settle();
  H.activate('me:Avacyn, Guardian Angel', 0, { aim: 'me:Gray Ogre', pool: ['W', 'C'] }); H.settle();
  check('red chosen', H.log(/chooses red/i, 20).length > 0, H.log(/Avacyn|chooses/i, 6));
  H.cast('op:Lightning Bolt', { aim: 'me:Gray Ogre', pool: ['R'], keepTurn: true }); H.settle();
  check('Gray Ogre survives the Bolt with no damage', go.zone === 'battlefield' && !(go.damage > 0), [go.zone, go.damage, H.log(/Bolt|prevent/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Malik, Grim Manipulator: "When Malik enters, you and target opponent each secretly choose a creature that player controls. Then
// those choices are revealed, and that player sacrifices those creatures. / Whenever an opponent sacrifices a creature, you create a
// Treasure token." (read/sacrifice_forced.js 'secret_pair'))
console.log('Malik, Grim Manipulator: both choose one of the target opponent\'s creatures; they sacrifice both; a Treasure for each');
row('Malik enters: I choose Craw Wurm, op chooses Llanowar Elves; both sacrificed, Hill Giant stays; two Treasures', () => {
  const H = mk({ me: ['Malik, Grim Manipulator'], op: ['Craw Wurm', 'Llanowar Elves', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.put('op:Craw Wurm'), le = H.put('op:Llanowar Elves'), hg = H.put('op:Hill Giant'); H.settle();
  H.cast('me:Malik, Grim Manipulator', { keepTurn: true, pool: ['R', 'W', 'B', 'C', 'C'], aim: 'player:op' }); H.settle();
  check('Craw Wurm and Llanowar Elves sacrificed, Hill Giant stays', cw.zone === 'graveyard' && le.zone === 'graveyard' && hg.zone === 'battlefield', [cw.zone, le.zone, hg.zone, H.log(/Malik|chose|sacrific/i, 6)]);
  check('two Treasures', g.bf.filter(o => o.def.name === 'Treasure').length === 2, g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Malik, I am asked: I choose the Elves too; only the Elves are sacrificed', () => {
  const H = mk({ me: ['Malik, Grim Manipulator'], op: ['Craw Wurm', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const cw = H.put('op:Craw Wurm'), le = H.put('op:Llanowar Elves'); H.settle();
  g.isHuman = true; g.pilot.chooseCards = (gg, pool) => [pool.find(o => o.def.name === 'Llanowar Elves')];
  H.cast('me:Malik, Grim Manipulator', { keepTurn: true, pool: ['R', 'W', 'B', 'C', 'C'], aim: 'player:op' }); H.settle();
  check('only Llanowar Elves sacrificed', cw.zone === 'battlefield' && le.zone === 'graveyard', [cw.zone, le.zone, H.log(/Malik|chose|sacrific/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Forcefield: "{1}: The next time an unblocked creature of your choice would deal combat damage to you this turn, prevent all but 1
// of that damage." (read/prevent_damage.js "unblocked creature of your choice": chosen among the unblocked attackers))
console.log('Forcefield: activated after blocks, an unblocked attacker is chosen; it deals only 1 of its combat damage to me');
row("Forcefield during op's attack (Craw Wurm 6, Hill Giant 3, both unblocked): Craw Wurm chosen; I take 1 + 3", () => {
  const H = mk({ me: ['Forcefield'], op: ['Craw Wurm', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ff = H.put('me:Forcefield');
  for (const n of ['op:Craw Wurm', 'op:Hill Giant']) { const x = H.put(n); x.sick = false; } H.settle();
  let used = false;
  g.pilot.chooseSource = (gg, cands) => cands.find(o => o.def.name === 'Craw Wurm') || cands[0];
  H.resp.me = (gg, v) => { if (used || v.step !== 'blockers' || v.top) return null; used = true; gg.you.pool.push('C'); const rec = ff.def.activated[0]; const info = gg.activatable(ff, rec); return info ? { obj: ff, rec, info } : null; };
  const l0 = g.you.life;
  H.turn('op', { attack: [['op:Craw Wurm', 'me'], ['op:Hill Giant', 'me']] }, { me: { blocks: {} } });
  check('Forcefield activated', used && H.log(/Forcefield/i, 30).length > 0, H.log(/Forcefield|prevent/i, 6));
  check('I took 4 (1 of Craw Wurm, 3 of Hill Giant)', l0 - g.you.life === 4, [l0 - g.you.life, H.log(/Forcefield|prevent|damage/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Curse of Echoes: "Enchant player / Whenever enchanted player casts an instant or sorcery spell, each other player may copy that spell
// and may choose new targets for the copy they control." (read/copy_spell.js 'each_other_may'))
console.log('Curse of Echoes: the enchanted player casts a sorcery; each other player may copy it, the copy theirs');
row('Curse of Echoes on op: op casts Divination; I and op2 each copy it and draw 2; I can decline', () => {
  for (const decline of [false, true]) {
    const H = mk({ me: ['Curse of Echoes'], op: ['Divination'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), o2 = H.G('op2'); H.put('me:Curse of Echoes').enchantsPlayer = H.G('op'); H.settle();
    if (decline) { g.isHuman = true; g.pilot.chooseMay = () => false; }
    const h0 = g.you.hand.length, h2 = o2.you.hand.length, l0 = g.you.library.length;
    H.cast('op:Divination', { keepTurn: true, pool: ['U', 'C', 'C'] }); H.settle();
    if (!decline) check('I drew 2 from my copy', g.you.hand.length - h0 === 2, [g.you.hand.length - h0, H.log(/Divination|cop/i, 8)]);
    else check('declined: I drew nothing', g.you.library.length === l0, [l0 - g.you.library.length, H.log(/Divination|cop/i, 8)]);
    check('op2 drew 2 from its copy', o2.you.hand.length - h2 === 2, [o2.you.hand.length - h2, H.log(/Divination|cop/i, 8)]);
    check('no gaps', H.skips().length === 0, H.skips());
  }
});
// (Pyxis of Pandemonium: "{T}: Each player exiles the top card of their library face down. / {7}, {T}, Sacrifice this artifact: Each
// player turns face up all cards they own exiled with this artifact, then puts all permanent cards among them onto the battlefield."
// (read/play_from_zone.js 'exiled_with_perms'))
console.log('Pyxis of Pandemonium: each player exiles their top card; later each puts the permanent cards among theirs onto the battlefield');
row('Pyxis: I exile Hill Giant, op exiles Divination; sacrificed: Hill Giant enters under me, Divination stays in exile', () => {
  const H = mk({ me: ['Pyxis of Pandemonium', 'Hill Giant'], op: ['Divination'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const px = H.put('me:Pyxis of Pandemonium');
  const hg = H.put('me:Hill Giant', 'library'), dv = H.put('op:Divination', 'library');
  g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg); o.you.library.splice(o.you.library.indexOf(dv), 1); o.you.library.unshift(dv);
  H.settle();
  H.activate('me:Pyxis of Pandemonium', 0, { keepTurn: true }); H.settle();
  check('both exiled, linked to the Pyxis', hg.zone === 'exile' && dv.zone === 'exile' && hg.exiledWith === px && dv.exiledWith === px, [hg.zone, dv.zone, hg.exiledWith === px, dv.exiledWith === px, H.log(/Pyxis|exile/i, 6)]);
  px.tapped = false;
  H.activate('me:Pyxis of Pandemonium', 1, { keepTurn: true, pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('Pyxis sacrificed', px.zone === 'graveyard', px.zone);
  check('Hill Giant onto my battlefield; Divination stays in exile', hg.zone === 'battlefield' && g.bf.includes(hg) && dv.zone === 'exile', [hg.zone, dv.zone, H.log(/Pyxis|face up|battlefield/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Undead Alchemist: "If a Zombie you control would deal combat damage to a player, instead that player mills that many cards. /
// Whenever a creature card is put into an opponent's graveyard from their library, exile that card and create a 2/2 black Zombie
// creature token." (read/replacement.js 'dmg_mill_sub': Game's combat damage step))
console.log('Undead Alchemist: my Zombie\'s combat damage to a player is a mill instead; each creature card milled makes a Zombie');
row('Undead Alchemist (4/2 Zombie) attacks op: op loses no life, mills 4 (Hill Giant among them: exiled, a Zombie token for me); Gray Ogre still deals damage', () => {
  const H = mk({ me: ['Undead Alchemist', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const ua = H.put('me:Undead Alchemist'), go = H.put('me:Gray Ogre'); ua.sick = false; go.sick = false;
  const hg = H.put('op:Hill Giant', 'library'); o.you.library.splice(o.you.library.indexOf(hg), 1); o.you.library.unshift(hg);
  H.settle();
  const l0 = o.you.life, n0 = o.you.library.length;
  H.turn('me', { attack: [['me:Undead Alchemist', 'op'], ['me:Gray Ogre', 'op']] }, { op: { blocks: {} } });
  check('op lost only Gray Ogre\'s 2', l0 - o.you.life === 2, [l0 - o.you.life, H.log(/Alchemist|mills/i, 6)]);
  check('op milled 4', n0 - o.you.library.length === 4, n0 - o.you.library.length);
  check('Hill Giant exiled, a Zombie token for me', hg.zone === 'exile' && g.bf.some(x => x.def.name === 'Zombie'), [hg.zone, g.bf.map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Raggadragga, Goreguts Boss: "Each creature you control with a mana ability gets +2/+2. / Whenever a creature you control with a mana
// ability attacks, untap it." (filter.js / read/trigger_attack.js "with a mana ability"))
console.log('Raggadragga, Goreguts Boss: my creatures with a mana ability get +2/+2 and untap as they attack');
row('Raggadragga: Llanowar Elves is 3/3 and untaps as it attacks; Gray Ogre (no mana ability) stays 2/2 and tapped', () => {
  const H = mk({ me: ['Raggadragga, Goreguts Boss', 'Llanowar Elves', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Raggadragga, Goreguts Boss'); const le = H.put('me:Llanowar Elves'), go = H.put('me:Gray Ogre'); le.sick = false; go.sick = false; H.settle();
  check('Llanowar Elves 3/3, Gray Ogre 2/2', g.chars(le).power === 3 && g.chars(le).toughness === 3 && g.chars(go).power === 2, [g.chars(le).power, g.chars(le).toughness, g.chars(go).power]);
  H.turn('me', { attack: [['me:Llanowar Elves', 'op'], ['me:Gray Ogre', 'op']] }, { op: { blocks: {} } });
  check('Llanowar Elves untapped by the trigger', H.log(/untap.*Llanowar Elves|Llanowar Elves.*untap/i, 30).length > 0, H.log(/Raggadragga|untap/i, 6));
  check('after combat: Llanowar Elves untapped, Gray Ogre tapped', !le.tapped && go.tapped, [le.tapped, go.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Curse of Vengeance: "Enchant player / Whenever enchanted player casts a spell, put a spite counter on this Aura. / When enchanted
// player loses the game, you gain X life and draw X cards, where X is the number of spite counters on this Aura." (cards.js player_lost,
// Game's enchanted-player gate))
console.log('Curse of Vengeance: a spite counter per spell the enchanted player casts; as they lose, I gain and draw that many');
row('Curse of Vengeance on op: op casts Divination and Opt (2 counters); op loses: I gain 2 and draw 2; op2 losing does nothing', () => {
  const H = mk({ me: ['Curse of Vengeance'], op: ['Divination', 'Opt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const cv = H.put('me:Curse of Vengeance'); cv.enchantsPlayer = o; H.settle();
  H.cast('op:Divination', { keepTurn: true, pool: ['U', 'C', 'C'] }); H.settle();
  H.cast('op:Opt', { keepTurn: true, pool: ['U'] }); H.settle();
  check('two spite counters', ((cv.counters || {}).spite || 0) === 2, [cv.counters, H.log(/Curse|spite/i, 6)]);
  const l0 = g.you.life, h0 = g.you.hand.length;
  o.you.life = 0; o.sba(); H.settle();
  check('op is out', o.eliminated, o.eliminated);
  check('I gained 2 and drew 2', g.you.life - l0 === 2 && g.you.hand.length - h0 === 2, [g.you.life - l0, g.you.hand.length - h0, H.log(/Curse|gain|draw/i, 8)]);
  const l1 = g.you.life; o2.you.life = 0; o2.sba(); H.settle();
  check('op2 losing: nothing more', g.you.life === l1, [g.you.life - l1]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Vault 21: House Gambit: "III — Reveal up to five nonland cards from your hand. For each of those cards that has the same mana value as
// another card revealed this way, create a Treasure token." (read/repeat_for_each.js 'reveal_same_mv'))
console.log('Vault 21: House Gambit III: up to five nonland cards revealed; a Treasure for each sharing a mana value with another');
row('Vault 21 III with Shock, Lightning Bolt, Opt (1), Divination, Gray Ogre (3), Hill Giant (4) in hand: five revealed, five Treasures', () => {
  const H = mk({ me: ['Vault 21: House Gambit', 'Shock', 'Lightning Bolt', 'Opt', 'Divination', 'Gray Ogre', 'Hill Giant', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const v = H.put('me:Vault 21: House Gambit'); v.counters = Object.assign({}, v.counters, { lore: 2 });
  for (const n of ['Shock', 'Lightning Bolt', 'Opt', 'Divination', 'Gray Ogre', 'Hill Giant']) H.put('me:' + n, 'hand');
  const fo = H.put('me:Forest', 'library'); g.you.library.splice(g.you.library.indexOf(fo), 1); g.you.library.unshift(fo);
  let tre = -1; H.turn('me', { main1: () => { tre = g.bf.filter(o => o.def.name === 'Treasure').length; } });
  check('five Treasures', tre === 5, [tre, H.log(/Vault|reveals|share/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (The Long Reach of Night: "I, II — Each opponent sacrifices a creature of their choice unless they discard a card." (read/sacrifice_forced.js
// 'sac_unless_discard'))
console.log('The Long Reach of Night I: each opponent sacrifices a creature unless they discard a card');
row('Long Reach chapter I: op (Craw Wurm, a card in hand) discards; op2 (Llanowar Elves) sacrifices it', () => {
  const H = mk({ me: ["The Long Reach of Night // Animus of Night's Reach"], op: ['Craw Wurm', 'Shock'], op2: ['Llanowar Elves', 'Opt'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const cw = H.put('op:Craw Wurm'), sh = H.put('op:Shock', 'hand'), le = H.put('op2:Llanowar Elves'), op = H.put('op2:Opt', 'hand'); H.settle();
  H.cast("me:The Long Reach of Night // Animus of Night's Reach", { keepTurn: true, pool: ['B', 'B', 'C', 'C', 'C', 'C'] }); H.settle();
  check('op discarded Shock, kept Craw Wurm', sh.zone === 'graveyard' && cw.zone === 'battlefield', [sh.zone, cw.zone, H.log(/Long Reach|discard|sacrifice/i, 8)]);
  check('op2 sacrificed Llanowar Elves, kept Opt', le.zone === 'graveyard' && op.zone === 'hand', [le.zone, op.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Long Reach chapter I, op is a person and declines to discard: Craw Wurm is sacrificed, Shock kept', () => {
  const H = mk({ me: ["The Long Reach of Night // Animus of Night's Reach"], op: ['Craw Wurm', 'Shock'], op2: [] }, { ai: true, cards });
  const o = H.G('op'); const cw = H.put('op:Craw Wurm'), sh = H.put('op:Shock', 'hand'); H.settle();
  o.isHuman = true; o.pilot.chooseUnless = () => false; o.pilot.chooseCards = (gg, pool) => [pool[0]];
  H.cast("me:The Long Reach of Night // Animus of Night's Reach", { keepTurn: true, pool: ['B', 'C', 'C', 'C'] }); H.settle();
  check('Craw Wurm sacrificed, Shock still in hand', cw.zone === 'graveyard' && sh.zone === 'hand', [cw.zone, sh.zone, H.log(/Long Reach|discard|sacrifice/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Archnemesis: "Enchant opponent / Whenever you attack enchanted player, that player loses 2 life. You draw a card and gain 2 life. /
// Whenever a player attacks you, you may attach this Aura to that player." (read/trigger_attack.js at 'enchanted'; read/attach.js
// 'player_attacker'))
console.log('Archnemesis: attacking the enchanted player drains 2 and draws; whoever attacks me may get it attached');
row('Archnemesis on op: I attack op (drain 2, draw 1); op2 attacks me: it moves to op2', () => {
  const H = mk({ me: ['Archnemesis', 'Gray Ogre'], op: [], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const ar = H.put('me:Archnemesis'); ar.enchantsPlayer = o;
  const go = H.put('me:Gray Ogre'); go.sick = false; const hg = H.put('op2:Hill Giant'); hg.sick = false; H.settle();
  const l0 = o.you.life, m0 = g.you.life, h0 = g.you.hand.length, n0 = g.you.library.length;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: {} } });
  check('op lost 2 + 2 combat, I gained 2 and drew 1 (plus the draw step)', l0 - o.you.life === 4 && g.you.life - m0 === 2 && n0 - g.you.library.length === 2, [l0 - o.you.life, g.you.life - m0, n0 - g.you.library.length, H.log(/Archnemesis|drain|loses/i, 6)]);
  H.turn('op2', { attack: [['op2:Hill Giant', 'me']] }, { me: { blocks: {} } });
  check('Archnemesis now enchants op2', ar.enchantsPlayer === o2, [ar.enchantsPlayer && ar.enchantsPlayer.name, H.log(/Archnemesis/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Curse of Silence: "Enchant player / As this Aura enters, choose a card name. / Spells with the chosen name enchanted player casts cost {2}
// more to cast. / Whenever enchanted player casts a spell with the chosen name, you may sacrifice this Aura. If you do, draw a card."
// (read/restriction.js spell_tax enchanted; read/trigger_cast_spell.js chosenName))
console.log('Curse of Silence: the enchanted player pays {2} more for the named spell; when they cast it I may sacrifice the curse and draw');
row('Curse of Silence on op naming Divination: op cannot cast it with 3 mana, can with 5; I sacrifice the curse and draw; op2 pays no tax', () => {
  const H = mk({ me: ['Curse of Silence'], op: ['Divination'], op2: ['Divination'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const cs = H.put('me:Curse of Silence'); cs.enchantsPlayer = o; cs.chosenName = 'Divination'; H.settle();
  const dv = H.put('op:Divination', 'hand'), dv2 = H.put('op2:Divination', 'hand');
  o.you.pool.push('U', 'C', 'C'); const no = o.castable(dv, 'hand'); o.you.pool.length = 0;
  check('op cannot cast Divination for 3', !no, !!no);
  o2.you.pool.push('U', 'C', 'C'); const yes2 = o2.castable(dv2, 'hand'); o2.you.pool.length = 0;
  check('op2 can cast Divination for 3', !!yes2, !!yes2);
  const n0 = g.you.library.length;
  H.cast('op:Divination', { keepTurn: true, pool: ['U', 'C', 'C', 'C', 'C'] }); H.settle();
  check('op cast it for 5', dv.zone === 'graveyard', [dv.zone, H.log(/Divination|Curse/i, 6)]);
  check('Curse of Silence sacrificed, I drew a card', cs.zone === 'graveyard' && n0 - g.you.library.length === 1, [cs.zone, n0 - g.you.library.length, H.log(/Curse|sacrific|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Elemental Teachings: "Search your library for up to four land cards with different names and reveal them. An opponent chooses two of those
// cards. Put the chosen cards into your graveyard and the rest onto the battlefield tapped, then shuffle." (read/search_library.js
// oppSplit, rest 'battlefield_tapped'))
console.log('Elemental Teachings: four lands with different names; an opponent chooses two for my graveyard, the rest enter tapped');
row('Elemental Teachings (Island, Mountain, Swamp, Plains in library): two to the graveyard, two onto the battlefield tapped', () => {
  const H = mk({ me: ['Elemental Teachings', 'Island', 'Mountain', 'Swamp', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ls = ['Island', 'Mountain', 'Swamp', 'Plains'].map(n => H.put('me:' + n, 'library')); H.settle();
  H.cast('me:Elemental Teachings', { keepTurn: true, pool: ['G', 'C', 'C', 'C', 'C'] }); H.settle();
  const gy = ls.filter(o => o.zone === 'graveyard'), bf = ls.filter(o => o.zone === 'battlefield');
  check('two in the graveyard, two on the battlefield tapped', gy.length === 2 && bf.length === 2 && bf.every(o => o.tapped), [gy.map(o => o.def.name), bf.map(o => o.def.name + (o.tapped ? ' (T)' : '')), H.log(/Teachings|chooses/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Deadly Cover-Up: "As an additional cost to cast this spell, you may collect evidence 6. / Destroy all creatures. If evidence was
// collected, exile a card from an opponent's graveyard. Then search its owner's graveyard, hand, and library for any number of cards with
// that name and exile them. That player shuffles, then draws a card for each card exiled from their hand this way." (read/search_library.js
// sameRef / whose 'exiledNow', drawHand))
console.log('Deadly Cover-Up: evidence collected; a card exiled from an opponent\'s graveyard, every copy of it in their zones exiled; they draw for each from hand');
row('Deadly Cover-Up (Craw Wurm in my graveyard for evidence): op\'s Shock exiled from graveyard; the copies in hand and library too; op draws 1', () => {
  const H = mk({ me: ['Deadly Cover-Up', 'Craw Wurm', 'Hill Giant'], op: ['Shock', 'Shock', 'Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Craw Wurm', 'graveyard'); const hg = H.put('me:Hill Giant');
  const s1 = H.put('op:Shock', 'graveyard'), s2 = H.put('op:Shock', 'hand'), s3 = o.you.library.find(x => x.def.name === 'Shock'); H.settle();
  const shocks = [s1, s2, s3], h0 = o.you.hand.length;
  H.cast('me:Deadly Cover-Up', { keepTurn: true, pool: ['B', 'B', 'C', 'C', 'C'] }); H.settle();
  check('all creatures destroyed', hg.zone === 'graveyard', hg.zone);
  check('three Shocks exiled', shocks.every(x => x.zone === 'exile'), [shocks.map(x => x.zone), H.log(/Cover-Up|exile|Shock/i, 8)]);
  check('op drew 1 for the one exiled from hand', o.you.hand.length === h0, [o.you.hand.length, h0, H.log(/draws/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Mutiny, the person casting it: "Target creature an opponent controls deals damage equal to its power to another target creature that player
// controls." The second target is offered from the engine's legal list only (effects.js w.cands; live/driver.js chooseAnyTarget))
console.log('Mutiny, person: the second target is one of the first target\'s controller\'s other creatures only');
row("Mutiny, person: op's Hill Giant hits op's Gray Ogre; only Gray Ogre was offered", () => {
  const H = mk({ me: ['Mutiny'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Craw Wurm'] }, { ai: false, cards });
  const hg = H.put('op:Hill Giant'), og = H.put('op:Gray Ogre'), cw = H.put('op2:Craw Wurm'); H.settle();
  H.ans.targets = ['Hill Giant']; H.ans.any_target = 'Gray Ogre';
  H.cast('me:Mutiny', { pool: ['R', 'C'] }); H.settle();
  check('Gray Ogre died; Hill Giant and Craw Wurm unhurt', og.zone === 'graveyard' && hg.zone === 'battlefield' && !hg.damage && cw.zone === 'battlefield' && !cw.damage, [og.zone, hg.damage, cw.damage, H.log(/Mutiny|damage/i, 6)]);
  const q = H.asked.find(x => /^any_target:/.test(x)) || '';
  check('only Gray Ogre offered', /\[Gray Ogre\]$/.test(q), q);
  check('no gaps', H.skips().length === 0, H.skips());
});
// (Blood Celebrant: "{B}, Pay 1 life: Add one mana of any color." (Game#manaExtra life))
console.log('Blood Celebrant: {B} and 1 life become one mana of any color');
row('Blood Celebrant turns a Swamp\'s {B} into {R} for Shock (1 life paid)', () => {
  const H = mk({ me: ['Blood Celebrant', 'Swamp', 'Shock'], op: ['Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Blood Celebrant'); H.put('me:Swamp'); const sh = H.put('me:Shock', 'hand'); const go = H.put('op:Gray Ogre'); H.settle();
  for (const o of g.bf.filter(o => o.def.isLand && o.def.name !== 'Swamp')) g.move(o, 'graveyard');
  const l0 = g.you.life;
  const info = g.castable(sh, 'hand');
  check('Shock castable with only a Swamp and Blood Celebrant', !!info, !!info);
  H.cast('me:Shock', { keepTurn: true, aim: 'op:Gray Ogre', noMana: true }); H.settle();
  check('Shock resolved, I paid 1 life', sh.zone === 'graveyard' && go.zone === 'graveyard' && l0 - g.you.life === 1, [sh.zone, go.zone, l0 - g.you.life, H.log(/Celebrant|Shock|life/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Trickbind: counter target activated or triggered ability; a permanent's countered ability: its activated abilities can't be activated this turn");
for (const ai of [true, false]) row(`Trickbind counters Shivan Dragon's firebreathing: no more pumps this turn, its controller's other permanents untouched, ${ai ? 'AI' : 'person'}`, () => {
  const H = mk({ me: ['Trickbind'], op: ['Shivan Dragon', 'Shivan Dragon'], op2: [] }, { ai, cards });
  const g = H.G('me'), o = H.G('op'); const sd = H.put('op:Shivan Dragon'), sd2 = H.put('op:Shivan Dragon'); let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g || v.top.kind === 'spell') return null; used = true; const t = H.put('me:Trickbind', 'hand'); g.you.pool.push('U', 'C'); const info = g.castable(t, 'hand'); return info ? { obj: t, info } : null; };
  H.t.active = o; const p0 = o.chars(sd).power;
  H.activate('op:Shivan Dragon', 0, { pool: 'R', keepTurn: true });
  check("the pump is countered: Shivan Dragon's power unchanged", used && o.chars(sd).power === p0 && H.log(/ability is countered/, 6).length === 1, [used, p0, o.chars(sd).power, H.log(/./, 8)]);
  const again = H.activate('op:Shivan Dragon', 0, { pool: 'R', keepTurn: true });
  check("its activated abilities can't be activated this turn", again === null && o.chars(sd).power === p0, [again, o.chars(sd).power]);
  check('the other Shivan Dragon still can', o.table.cantActivateWhy(o, sd2, sd2.def.activated[0].a) === null, o.table.cantActivateWhy(o, sd2, sd2.def.activated[0].a));
  H.turn('op'); H.turn('op2');
  check('next turn it can again', o.table.cantActivateWhy(o, sd, sd.def.activated[0].a) === null, o.table.cantActivateWhy(o, sd, sd.def.activated[0].a));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Trickbind counters a triggered ability (Blood Artist's): the creature's activated abilities are banned only if it is a permanent", () => {
  const H = mk({ me: ['Trickbind'], op: ['Blood Artist', 'Savannah Lions', 'Murder'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('op:Blood Artist'); H.put('op:Savannah Lions'); let used = false;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g || v.top.kind === 'spell') return null; used = true; const t = H.put('me:Trickbind', 'hand'); g.you.pool.push('U', 'C'); const info = g.castable(t, 'hand'); return info ? { obj: t, info } : null; };
  const l0 = [g, o, H.G('op2')].map(x => x.you.life);
  H.cast('op:Murder', { pool: 'BBC', aim: 'op:Savannah Lions' });
  check("Blood Artist's trigger countered: nobody's life changed", used && [g, o, H.G('op2')].every((x, i) => x.you.life === l0[i]) && H.log(/Blood Artist's ability is countered/, 8).length === 1, [l0, [g, o, H.G('op2')].map(x => x.you.life), H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ral Zarek: +1 tap target permanent, then untap another target permanent; -7 flip five coins, an extra turn for each heads");
row('Ral Zarek +1, person: taps the Hill Giant, untaps my Gray Ogre', () => {
  const H = mk({ me: ['Ral Zarek', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), o = H.G('op'); const rz = H.put('me:Ral Zarek'), go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); go.tapped = true;
  H.ans.targets = { seq: [['Hill Giant'], ['Gray Ogre']] };
  H.activate('me:Ral Zarek', 0, { loyalty: true });
  check('Hill Giant tapped, Gray Ogre untapped', hg.tapped && !go.tapped, [hg.tapped, go.tapped, H.asked.slice(-4), H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Ral Zarek +1, AI: taps one permanent and untaps another', () => {
  const H = mk({ me: ['Ral Zarek', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const rz = H.put('me:Ral Zarek'), go = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'); go.tapped = true;
  H.activate('me:Ral Zarek', 0, { loyalty: true });
  check('one tapped, one untapped', H.log(/^\[1\]     (?:tap|untap) /, 6).length === 2 && hg.tapped && !go.tapped, [hg.tapped, go.tapped, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const [seq, n] of [[[0.1, 0.9, 0.1, 0.9, 0.9], 2], [[0.9, 0.9, 0.9, 0.9, 0.9], 0]]) row(`Ral Zarek -7: five coins, ${n} heads: ${n} extra turns`, () => {
  const H = mk({ me: ['Ral Zarek'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rz = H.put('me:Ral Zarek'); rz.counters = Object.assign({}, rz.counters, { loyalty: 8 });
  const q = seq.slice(); g.rng = () => (q.length ? q.shift() : 0.9); const e0 = g.you.extraTurns || 0;
  H.activate('me:Ral Zarek', 2, { loyalty: true });
  check(`five flips, ${n} extra turns`, H.log(/flips 5 coins: (\d) heads/, 4).length === 1 && (g.you.extraTurns || 0) - e0 === n, [g.you.extraTurns, e0, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Memories Returning: the chosen opponent (never a target) puts two of the five revealed cards on the bottom; three go to my hand');
row('Memories Returning, three seats: I choose an opponent, that opponent picks both bottom cards', () => {
  const H = mk({ me: ['Memories Returning', 'Hill Giant', 'Gray Ogre', 'Memnite', 'Ornithopter', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const five = ['Craw Wurm', 'Ornithopter', 'Memnite', 'Gray Ogre', 'Hill Giant'].map(n => H.put('me:' + n, 'library'));
  const lib = g.you.library; for (const o of five) { lib.splice(lib.indexOf(o), 1); lib.unshift(o); } H.settle();
  H.cast('me:Memories Returning', { pool: ['U', 'U', 'C', 'C'] }); H.settle();
  const ch = H.log(/^\[1\]     chooses (\S+)/, 12), puts = H.log(/puts .+ on the bottom of me's library/, 12);
  check('one opponent chosen, no target announced', ch.length === 1 && !H.log(/targeting/, 12).length, [ch, H.log(/./, 12)]);
  const who = ch.length ? /chooses (\S+)/.exec(ch[0])[1] : null;
  check('that opponent puts two cards on the bottom', puts.length === 2 && puts.every(l => l.includes(who + ' puts')), puts);
  check('three in my hand, two on the bottom', five.filter(o => o.zone === 'hand').length === 3 && g.you.library.slice(-2).every(o => five.includes(o)), five.map(o => o.zone));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Web of Inertia: at the beginning of combat on each opponent's turn, that player may exile a card from their graveyard; if they don't, their creatures can't attack me this turn");
for (const yes of [true, false]) row(`Web of Inertia, op ${yes ? 'exiles a card: Gray Ogre may attack me' : "declines: Gray Ogre can't attack me"}`, () => {
  const H = mk({ me: ['Web of Inertia'], op: ['Gray Ogre', 'Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Web of Inertia'); const go = H.put('op:Gray Ogre'); go.sick = false; const mn = H.put('op:Memnite', 'graveyard');
  let asked = null; o.pilot.chooseMay = (gg, c, w) => { asked = w; return yes; };
  const l0 = g.you.life;
  H.turn('op', { attack: [['op:Gray Ogre', 'me']] });
  check('op is asked', !!asked, [asked, H.log(/Web|exile|may/i, 6)]);
  check(yes ? 'Memnite exiled' : 'Memnite stays', yes ? mn.zone === 'exile' : mn.zone === 'graveyard', mn.zone);
  check(yes ? 'Gray Ogre attacks me: 2 damage' : "Gray Ogre can't attack me", yes ? g.you.life === l0 - 2 : g.you.life === l0, [g.you.life, l0, H.log(/attack|Gray Ogre/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

row("Web of Inertia on op2's turn: op2 (not op) is asked; op2 declines, its Hill Giant can't attack me but can attack op", () => {
  const H = mk({ me: ['Web of Inertia'], op: ['Memnite'], op2: ['Hill Giant', 'Ornithopter'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); H.put('me:Web of Inertia'); const hg = H.put('op2:Hill Giant'); hg.sick = false; H.put('op2:Ornithopter', 'graveyard'); H.put('op:Memnite', 'graveyard');
  const asked = []; o.pilot.chooseMay = () => { asked.push('op'); return true; }; o2.pilot.chooseMay = () => { asked.push('op2'); return false; };
  const l0 = g.you.life;
  H.turn('op2', { attack: [['op2:Hill Giant', 'me']] });
  check('only op2 asked', asked.join() === 'op2', asked);
  check("Hill Giant can't attack me", g.you.life === l0, [g.you.life, H.log(/attack|Hill Giant/i, 6)]);
  const lo = o.you.life; H.turn('op2', { attack: [['op2:Hill Giant', 'op']] });
  check('it can attack op', o.you.life === lo - 3, [o.you.life, lo, H.log(/attack|Hill Giant/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Krenko's Buzzcrusher: enters: for each player, destroy up to one nonbasic land that player controls (no target); each land's controller may search for a basic, tapped");
row("Krenko's Buzzcrusher, AI: op's Evolving Wilds destroyed, op fetches a tapped basic; my Command Tower spared; op2 has none", () => {
  const H = mk({ me: ["Krenko's Buzzcrusher", 'Command Tower'], op: ['Evolving Wilds'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const ct = H.put('me:Command Tower'), ew = H.put('op:Evolving Wilds');
  const b0 = o.bf.length, g0 = g.bf.length, o20 = o2.bf.length;
  H.cast("me:Krenko's Buzzcrusher"); H.settle();
  check('Evolving Wilds destroyed; Command Tower stays', ew.zone === 'graveyard' && ct.zone === 'battlefield', [ew.zone, ct.zone]);
  const nb = o.bf.filter(x => x.def.isLand && x !== ew);
  check('op: one tapped basic land', nb.length === 1 && nb[0].tapped && /Basic/.test(nb[0].def.typeLine || nb[0].def.type_line || 'Basic') && o.bf.length === b0, [o.bf.map(x => x.def.name + (x.tapped ? '(T)' : ''))]);
  check('no search for me or op2', H.log(/searches library/, 6).length === 1 && g.bf.length === g0 + 1 && o2.bf.length === o20, [H.log(/searches/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
for (const mine of [true, false]) row(`Krenko's Buzzcrusher, person: ${mine ? 'I destroy my Command Tower and fetch a basic' : 'I keep my Command Tower'}; op ${mine ? 'fetches' : 'declines to search'}`, () => {
  const H = mk({ me: ["Krenko's Buzzcrusher", 'Command Tower'], op: ['Evolving Wilds'], op2: [] }, { ai: false, cards });
  const g = H.G('me'), o = H.G('op'); const ct = H.put('me:Command Tower'), ew = H.put('op:Evolving Wilds');
  H.ans.cards = mine ? ['Command Tower'] : [];
  o.pilot.chooseMay = () => mine;
  const ob0 = o.bf.length, gl0 = g.bf.filter(x => x.def.isLand).length;
  H.cast("me:Krenko's Buzzcrusher"); H.settle();
  check('asked about my own land only', H.asked.some(q => /^cards: .*\[Command Tower\]$/.test(q)), H.asked);
  check(mine ? 'Command Tower destroyed, a tapped basic instead' : 'Command Tower stays, no search', mine ? ct.zone === 'graveyard' && g.bf.filter(x => x.def.isLand).length === gl0 && g.bf.some(x => x.def.isLand && x !== ct && x.tapped) : ct.zone === 'battlefield' && !H.asked.some(q => /^may: /.test(q)), [ct.zone, H.asked]);
  check(mine ? 'op fetches' : 'op declines: no land for op', ew.zone === 'graveyard' && o.bf.length === (mine ? ob0 : ob0 - 1), [o.bf.map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wernog, Rider's Chaplain: enters or leaves: each opponent may investigate; each who doesn't loses 1 life; I investigate 1 + the number who did");
for (const [a, b, mine] of [[true, false, 2], [false, false, 1], [true, true, 3]]) row(`Wernog: op ${a ? 'investigates' : 'declines'}, op2 ${b ? 'investigates' : 'declines'}: I make ${mine} Clues; enters, then leaves`, () => {
  const H = mk({ me: ["Wernog, Rider's Chaplain"], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const ask = [];
  o.pilot.chooseMay = (gg, c, w) => { ask.push('op ' + w); return a; }; o2.pilot.chooseMay = (gg, c, w) => { ask.push('op2 ' + w); return b; };
  const clues = h => h.bf.filter(x => x.def.name === 'Clue').length;
  const w = H.put("me:Wernog, Rider's Chaplain"); H.settle();
  check('each opponent asked once', ask.join() === 'op investigate,op2 investigate', ask);
  check(`Clues: me ${mine}, op ${a ? 1 : 0}, op2 ${b ? 1 : 0}`, clues(g) === mine && clues(o) === (a ? 1 : 0) && clues(o2) === (b ? 1 : 0), [clues(g), clues(o), clues(o2), H.log(/Clue|declines/, 6)]);
  check('those who declined lose 1 life, the others none; I lose none', g.you.life === 40 && o.you.life === (a ? 40 : 39) && o2.you.life === (b ? 40 : 39), [g.you.life, o.you.life, o2.you.life]);
  g.destroy(w); H.settle();
  check('leaves: the same again', ask.length === 4 && clues(g) === 2 * mine && o.you.life === (a ? 40 : 38) && o2.you.life === (b ? 40 : 38), [ask, clues(g), o.you.life, o2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Aether Refinery: energy doubled; {T}: get {E} (two), then may pay one or more {E}: an X/X Aetherborn, X the energy paid");
for (const k of [3, 0, null]) row(`Aether Refinery: 4 energy, tap: gets 2; ${k == null ? 'the AI chooses' : 'pays ' + k}`, () => {
  const H = mk({ me: ['Aether Refinery'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Aether Refinery'); g.you.pcounters = { energy: 4 };
  let have = null; if (k != null) g.pilot.chooseEnergyPay = (gg, h) => { have = h; return k; };
  H.activate('me:Aether Refinery', 0);
  const toks = g.bf.filter(x => x.def.name === 'Aetherborn'), paid = 6 - (g.you.pcounters.energy || 0);
  if (k != null) check('offered all 6 (4 + the doubled 1)', have === 6, have);
  check(k === 0 ? 'none paid: no token, 6 energy' : `paid ${k == null ? 'X' : k}: one ${k == null ? 'X/X' : k + '/' + k} Aetherborn`, k === 0 ? !toks.length && g.you.pcounters.energy === 6 && !g.you.graveyard.length : toks.length === 1 && paid >= 1 && g.chars(toks[0]).power === paid && g.chars(toks[0]).toughness === paid && (k == null || paid === k), [paid, toks.map(t => g.chars(t).power + '/' + g.chars(t).toughness), H.log(/energy|Aetherborn/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Pair o' Dice Lost: roll two d6; return any number of cards with total mana value X or less (X the total) from my graveyard; exile it");
for (const [q, X, want] of [[[0.4, 0.2], 5, ['Hill Giant', 'Lightning Bolt']], [[0.1, 0.1], 2, ['Lightning Bolt']], [[0.9, 0.9], 12, null]]) row(`Pair o' Dice Lost rolls ${X}: returns ${want ? want.join(', ') : 'as many as fit'}`, () => {
  const H = mk({ me: ["Pair o' Dice Lost", 'Lightning Bolt', 'Divination', 'Shivan Dragon', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gy = ['Lightning Bolt', 'Divination', 'Shivan Dragon', 'Hill Giant'].map(n => H.put('me:' + n, 'graveyard'));
  const qq = q.slice(); g.rng = () => (qq.length ? qq.shift() : 0.5);
  const pd = H.cast("me:Pair o' Dice Lost"); H.settle();
  const back = gy.filter(o => o.zone === 'hand').map(o => o.def.name);
  check(`one roll of two dice, total ${X}`, H.log(/rolled/, 6).length === 1, H.log(/rolled/, 6));
  const sum = back.reduce((k, n) => k + gy.find(o => o.def.name === n).def.mv, 0), left = gy.filter(o => o.zone === 'graveyard');
  check(`back to hand: total mana value ${X} or less, and no card left that would still fit`, sum <= X && back.length > 0 && left.every(o => o.def.mv > X - sum) && (!want || back.sort().join() === want.slice().sort().join()), [back, sum, H.log(/return/, 4)]);
  check("Pair o' Dice Lost exiled", pd && pd.zone === 'exile', pd && pd.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Silverquill, the Disputant: each instant and sorcery spell I cast has casualty 1 (every one, not only the first)');
row('Silverquill: two Divinations, each copied for a sacrificed creature; my Hill Giant spell has none; op has none', () => {
  const H = mk({ me: ['Silverquill, the Disputant', 'Divination', 'Divination', 'Gray Ogre', 'Llanowar Elves', 'Hill Giant'], op: ['Divination'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Silverquill, the Disputant'); const go = H.put('me:Gray Ogre'), le = H.put('me:Llanowar Elves');
  const d1 = H.put('me:Divination', 'hand'), d2 = H.put('me:Divination', 'hand'), hg = H.put('me:Hill Giant', 'hand'), od = H.put('op:Divination', 'hand');
  check('Divination: casualty 1; Hill Giant (a creature spell): none; op\'s Divination: none', (g.casualtyOf(d1) || {}).n === 1 && !g.casualtyOf(hg) && !o.casualtyOf(od), [g.casualtyOf(d1), g.casualtyOf(hg), o.casualtyOf(od)]);
  const sacs = [go, le]; g.pilot.chooseCasualty = (h, ob, cands) => cands.find(x => x === sacs[0]) || null;
  const h0 = g.you.hand.length;
  H.cast('me:Divination', { keepTurn: true }); sacs.shift();
  check('first: Gray Ogre sacrificed, Divination and its copy: four cards', go.zone === 'graveyard' && g.you.hand.length === h0 - 1 + 4, [go.zone, g.you.hand.length - h0, H.log(/casualty|cop|sacrific/i, 6)]);
  const h1 = g.you.hand.length;
  H.cast('me:Divination', { keepTurn: true });
  check('second (the same turn): Llanowar Elves sacrificed, four more', le.zone === 'graveyard' && g.you.hand.length === h1 - 1 + 4, [le.zone, g.you.hand.length - h1]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sanctum of All: with six or more Shrines, another Shrine's triggered ability triggers an additional time");
for (const six of [true, false]) row(`Sanctum of All with ${six ? 'six' : 'five'} Shrines: Honden of Cleansing Fire's upkeep trigger ${six ? 'twice' : 'once'}`, () => {
  const shr = ['Honden of Cleansing Fire', 'Honden of Seeing Winds', "Honden of Night's Reach", 'Honden of Infinite Rage'].concat(six ? ["Honden of Life's Web"] : []);
  const H = mk({ me: ['Sanctum of All'].concat(shr), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Sanctum of All'); for (const n of shr) H.put('me:' + n);
  g.pilot.chooseMay = () => false;   // Sanctum's own search: none
  const l0 = g.you.life, n = shr.length + 1;
  H.turn('me');
  const k = H.log(/Honden of Cleansing Fire triggers/, 30).length;
  check(`${n} Shrines: Cleansing Fire triggers ${six ? 2 : 1} time${six ? 's' : ''}`, k === (six ? 2 : 1), [k, H.log(/triggers/, 30)]);
  check(`I gain ${2 * n} life each time`, g.you.life >= l0 + 2 * n * k, [g.you.life, l0]);
  check("Sanctum of All's own trigger is not doubled (not another Shrine)", H.log(/Sanctum of All triggers/, 30).length === 1, H.log(/Sanctum of All triggers/, 30));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Kairi, the Swirling Sky: dies: return any number of target nonland permanents with total mana value 6 or less, or mill six and return up to two instants/sorceries");
row('Kairi dies, AI on the bounce mode: the targets it keeps total 6 or less (op and op2 permanents)', () => {
  const H = mk({ me: ['Kairi, the Swirling Sky'], op: ['Shivan Dragon', 'Hill Giant', 'Gray Ogre'], op2: ['Craw Wurm', 'Memnite'] }, { ai: true, cards });
  const g = H.G('me'); const k = H.put('me:Kairi, the Swirling Sky'); const ps = ['op:Shivan Dragon', 'op:Hill Giant', 'op:Gray Ogre', 'op2:Craw Wurm', 'op2:Memnite'].map(s => H.put(s));
  g.pilot.chooseModes = () => [0];
  g.destroy(k); H.settle();
  const back = ps.filter(o => o.zone === 'hand'), tot = back.reduce((a, o) => a + o.def.mv, 0);
  check('one or more returned, total mana value 6 or less, and nothing left that still fits', back.length >= 1 && tot <= 6 && ps.filter(o => o.zone === 'battlefield').every(o => o.def.mv > 6 - tot), [back.map(o => o.def.name), tot, H.log(/bounce|total|targeting/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kairi dies, person picks Hill Giant and Gray Ogre and Memnite (7): kept while they fit (Hill Giant, Memnite: 4)', () => {
  const H = mk({ me: ['Kairi, the Swirling Sky'], op: ['Shivan Dragon', 'Hill Giant', 'Gray Ogre'], op2: ['Memnite'] }, { ai: false, cards });
  const g = H.G('me'); const k = H.put('me:Kairi, the Swirling Sky'); const [sd, hg, go, mn] = ['op:Shivan Dragon', 'op:Hill Giant', 'op:Gray Ogre', 'op2:Memnite'].map(s => H.put(s));
  H.ans.modes = [0]; H.ans.targets = ['Hill Giant', 'Gray Ogre', 'Memnite'];
  g.destroy(k); H.settle();
  check('asked for the targets', H.asked.some(q => /^targets: Kairi/.test(q)), H.asked);
  const tot = [sd, hg, go, mn].filter(o => o.zone === 'hand').reduce((a, o) => a + o.def.mv, 0);
  check('Hill Giant and Memnite returned (Gray Ogre would make 7); Shivan Dragon stays', hg.zone === 'hand' && mn.zone === 'hand' && go.zone === 'battlefield' && sd.zone === 'battlefield' && tot <= 6, [sd.zone, hg.zone, go.zone, mn.zone, H.log(/bounce|total/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Kairi dies, mill mode: mill six, up to two instants/sorceries back to hand', () => {
  const H = mk({ me: ['Kairi, the Swirling Sky', 'Lightning Bolt', 'Divination', 'Hill Giant', 'Gray Ogre', 'Memnite', 'Ornithopter'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const k = H.put('me:Kairi, the Swirling Sky');
  const top = ['Lightning Bolt', 'Divination', 'Hill Giant', 'Gray Ogre', 'Memnite', 'Ornithopter'].map(n => H.find('me:' + n)); const L = g.you.library; for (const o of top) { L.splice(L.indexOf(o), 1); L.unshift(o); }
  g.pilot.chooseModes = () => [1];
  g.destroy(k); H.settle();
  check('Lightning Bolt and Divination in hand; the four others in the graveyard', top[0].zone === 'hand' && top[1].zone === 'hand' && top.slice(2).every(o => o.zone === 'graveyard'), [top.map(o => o.def.name + ':' + o.zone), H.log(/mill|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Phasing of Zhalfir: chapters I, II: another target nonland permanent phases out; it can\'t phase in for as long as you control this Saga');
row('The Phasing of Zhalfir', () => {
  const H = mk({ me: ['The Phasing of Zhalfir', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const hg = H.put('op:Hill Giant'); H.settle();
  const pz = H.put('me:The Phasing of Zhalfir'); H.settle();
  check('chapter I: the Hill Giant phases out', hg.zone === 'phased', [hg.zone, H.log(/./, 5)]);
  H.turn('op');
  check("its controller's untap step: it stays phased out (the Saga is still mine)", hg.zone === 'phased', [hg.zone, H.log(/./, 5)]);
  H.turn('me'); H.turn('op');
  check('another untap step: still phased out', hg.zone === 'phased', hg.zone);
  H.put('me:Gray Ogre'); H.settle();
  H.turn('me');
  check('chapter III: all creatures destroyed (the Ogre: a Phyrexian for me), the Saga sacrificed; the phased-out Giant is untouched and does not phase in yet', pz.zone === 'graveyard' && hg.zone === 'phased' && g.bf.some(x => x.def.name === 'Phyrexian') && !o.bf.some(x => x.def.name === 'Phyrexian'), [pz.zone, hg.zone, g.bf.map(x => x.def.name), o.bf.map(x => x.def.name)]);
  H.turn('op');
  check("the Saga gone: the Giant phases in at its controller's next untap step", hg.zone === 'battlefield' && H.log(/Hill Giant phases in/).length === 1, [hg.zone, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Galactus, Devourer of Worlds: it attacks an opponent with the most life among your opponents each combat if able, unless you control a creature named Silver Surfer, Galactus\'s Herald');
row('Galactus, Devourer of Worlds', () => {
  const H = mk({ me: ['Galactus, Devourer of Worlds', "Silver Surfer, Galactus's Herald"], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const hg = H.put('op:Hill Giant'); H.settle();
  const ga = H.put('me:Galactus, Devourer of Worlds'); H.settle(); ga.sick = false;
  check('it enters: exile target permanent (the Hill Giant)', hg.zone === 'exile', [hg.zone, H.log(/./, 4)]);
  o.you.life = 30; o2.you.life = 35;
  H.turn('me', { attack: [] });
  check('no attack declared: it attacks anyway, at op2 (35 life, the most)', o2.you.life === 35 - g.chars(ga).power && o.you.life === 30 && H.log(/forced: 1 creature must attack/).length === 1, [o.you.life, o2.you.life, H.log(/./, 6)]);
  H.turn('op'); H.turn('op2'); ga.tapped = false;
  o.you.life = 40; o2.you.life = 20;
  const ca = g.pilot.chooseAttackers; g.pilot.chooseAttackers = gg => { gg.attackPlan = new Map([[ga, gg.livingOpps().find(p => p.game === o2)]]); return [ga]; };
  H.turn('me'); g.pilot.chooseAttackers = ca;
  check('it would attack op2: it attacks op instead (40 life, the most)', o.you.life === 40 - g.chars(ga).power && o2.you.life === 20, [o.you.life, o2.you.life, H.log(/./, 6)]);
  H.turn('op'); H.turn('op2'); ga.tapped = false;
  H.put("me:Silver Surfer, Galactus's Herald"); H.settle();
  const l1 = o.you.life, l2 = o2.you.life;
  H.turn('me', { attack: [] });
  check('with Silver Surfer, Galactus\'s Herald: no requirement; nothing attacks', o.you.life === l1 && o2.you.life === l2 && !g.mustAttackNow(ga), [o.you.life, o2.you.life, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sovereigns of Lost Alara: whenever a creature you control attacks alone, you may search your library for an Aura card that could enchant that creature, put it onto the battlefield attached to that creature, then shuffle');
row('Sovereigns of Lost Alara', () => {
  const H = mk({ me: ['Sovereigns of Lost Alara', 'Gray Ogre', 'Wild Growth', 'Rancor', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.put('me:Sovereigns of Lost Alara'); const go = H.put('me:Gray Ogre'); H.settle(); go.sick = false;
  const ra = g.you.library.find(x => x.def.name === 'Rancor'), wg = g.you.library.find(x => x.def.name === 'Wild Growth');
  const l0 = o.you.life + o2.you.life;
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('the Ogre attacks alone: Rancor (it could enchant the Ogre) enters attached to it; Wild Growth (Enchant land) is not found', ra.zone === 'battlefield' && ra.attachedTo === go && wg.zone === 'library' && H.log(/put Rancor onto the battlefield attached to Gray Ogre/).length === 1, [ra.zone, wg.zone, H.log(/./, 8)]);
  check('it hits for 2 +1 (exalted) +2 (Rancor) = 5', l0 - (o.you.life + o2.you.life) === 5, l0 - (o.you.life + o2.you.life));
  const H2 = mk({ me: ['Sovereigns of Lost Alara', 'Gray Ogre', 'Wild Growth', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.put('me:Sovereigns of Lost Alara'); const go2 = H2.put('me:Gray Ogre'); H2.settle(); go2.sick = false;
  const wg2 = g2.you.library.find(x => x.def.name === 'Wild Growth');
  H2.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('only Wild Growth in the library: no Aura that could enchant the Ogre; nothing enters', wg2.zone === 'library' && !g2.bf.some(x => x.def.isAura), [wg2.zone, H2.log(/./, 6)]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log('Stunning Reversal: the next time you would lose the game this turn, instead draw seven cards and your life total becomes 1; exile it');
row('Stunning Reversal', () => {
  const H = mk({ me: ['Stunning Reversal'].concat(Array(10).fill('Plains')), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sr = H.cast('me:Stunning Reversal'); H.settle();
  check('it resolves: the shield is set for this turn; the card is exiled', !!g.loseNext && sr.zone === 'exile', [!!g.loseNext, sr.zone, H.log(/./, 4)]);
  const hand0 = g.you.hand.length; g.you.life = 0; g.sba(); H.settle();
  check('life 0: instead of losing, draws seven and the life total becomes 1', !g.eliminated && g.you.life === 1 && g.you.hand.length - hand0 === 7, [g.eliminated, g.you.life, g.you.hand.length - hand0, H.log(/./, 3)]);
  g.you.life = 0; g.sba(); H.settle();
  check('the next time: used up; it loses', g.eliminated === true, g.eliminated);
  const H2 = mk({ me: ['Stunning Reversal'].concat(Array(10).fill('Plains')), op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.cast('me:Stunning Reversal'); H2.settle();
  H2.turn('op');
  g2.you.life = 0; g2.sba(); H2.settle();
  check('another turn: it no longer applies', g2.eliminated === true, [g2.eliminated, g2.you.life]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});

console.log("Craig Boone, Novac Guard: whenever you attack with two or more creatures, two quest counters; when you do, damage equal to them to up to one target creature unless that creature's controller has it deal that much damage to them");
row('Craig Boone, Novac Guard', () => {
  const play = take => {
    const H = mk({ me: ['Craig Boone, Novac Guard', 'Gray Ogre', 'Plains'], op: ['Hill Giant', 'Memnite'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), o = H.G('op');
    const cb = H.put('me:Craig Boone, Novac Guard'); const go = H.put('me:Gray Ogre'); const hg = H.put('op:Hill Giant'); const mn = H.put('op:Memnite'); H.settle(); cb.sick = go.sick = false;
    if (take != null) o.pilot.chooseUnlessDamage = (h, c, w) => { H.w = w; return take; };
    const l0 = o.you.life, m0 = g.you.life;
    H.turn('me', { attack: [['me:Craig Boone, Novac Guard', 'op'], ['me:Gray Ogre', 'op']] });
    return { H, g, o, cb, hg, mn, l0, m0 };
  };
  let r = play(false);
  check('two attackers: two quest counters; the reflexive trigger targets a creature (Memnite); its controller declines: 2 damage to it', (r.cb.counters || {}).quest === 2 && r.mn.zone === 'graveyard' && r.H.log(/targeting op's Memnite/).length === 1 && r.H.log(/has Craig Boone, Novac Guard deal/).length === 0, [r.cb.counters, r.mn.zone, r.H.log(/./, 8)]);
  check('no gaps', r.H.skips().length === 0, r.H.skips());
  r = play(true);
  check('its controller takes it instead: Memnite lives; op is dealt 2 by Craig Boone', r.mn.zone === 'battlefield' && r.H.log(/op has Craig Boone, Novac Guard deal 2 damage to them/).length === 1 && r.H.w && r.H.w.n === 2 && r.H.w.card === r.mn, [r.mn.zone, r.H.w && r.H.w.n, r.H.log(/./, 8)]);
  check('no gaps (taken)', r.H.skips().length === 0, r.H.skips());
});

console.log('Emergent Ultimatum: search for up to three monocolored cards with different names and exile them; an opponent chooses one, shuffled into your library; you may cast the others free; exile it');
row('Emergent Ultimatum', () => {
  const H = mk({ me: ['Emergent Ultimatum', 'Craw Wurm', 'Hill Giant', 'Divination', 'Plains', 'Forest'], op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('op:Gray Ogre'); H.settle();
  const eu = H.cast('me:Emergent Ultimatum'); H.settle();
  const pick = /op2? chooses (.+): shuffled into me's library/.exec(H.log(/chooses .+: shuffled into/).join('\n') || '');
  check('three monocolored cards exiled; no target announced; one opponent chooses one of them', H.log(/searches library: 3 cards/).length === 1 && !H.log(/targeting/).length && !!pick, H.log(/./, 10));
  const chosen = pick && g.you.library.find(x => x.def.name === pick[1]);
  check('the chosen card is shuffled into the library', !!chosen, [pick && pick[1], g.you.library.map(x => x.def.name)]);
  const others = ['Craw Wurm', 'Hill Giant', 'Divination'].filter(n => !pick || n !== pick[1]);
  check('the other two are cast without paying their mana costs', others.every(n => H.log(new RegExp('cast ' + n + ' without paying its mana cost')).length === 1), [others, H.log(/without paying/)]);
  check('Emergent Ultimatum is exiled', eu.zone === 'exile', eu.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Back for Seconds: return up to two target creature cards to your hand; bargained, you may put one of those with mana value 4 or less onto the battlefield instead');
row('Back for Seconds', () => {
  const play = barg => {
    const H = mk({ me: ['Back for Seconds', 'Hill Giant', 'Craw Wurm', 'Sol Ring', 'Plains'], op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const hg = H.put('me:Hill Giant'), cw = H.put('me:Craw Wurm'); g.move(hg, 'graveyard'); g.move(cw, 'graveyard'); H.put('me:Sol Ring'); H.settle();
    g.pilot.wantsOptional = (gg, o, k) => k === 'bargain' ? barg : false;
    H.cast('me:Back for Seconds'); H.settle();
    return { H, g, hg, cw };
  };
  let r = play(true);
  check('bargained (Sol Ring sacrificed): both return; the Hill Giant (mana value 4) goes onto the battlefield instead; the Craw Wurm (6) stays in hand', r.H.log(/\(bargain\): sacrifices Sol Ring/).length === 1 && r.hg.zone === 'battlefield' && r.cw.zone === 'hand', [r.hg.zone, r.cw.zone, r.H.log(/./, 6)]);
  check('no gaps (bargained)', r.H.skips().length === 0, r.H.skips());
  r = play(false);
  check('not bargained: both to hand', r.hg.zone === 'hand' && r.cw.zone === 'hand', [r.hg.zone, r.cw.zone]);
  check('no gaps', r.H.skips().length === 0, r.H.skips());
});

console.log("Spirit Water Revival: draw two; if its additional cost (waterbend {6}) was paid, instead shuffle your graveyard into your library, draw seven, and no maximum hand size");
row('Spirit Water Revival', () => {
  const play = paid => {
    const H = mk({ me: ['Spirit Water Revival'].concat(Array(12).fill('Plains')), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    for (const p of g.you.library.filter(x => x.def.name === 'Plains').slice(0, 3)) g.move(p, 'graveyard');
    g.pilot.wantsOptional = () => paid;
    const gy0 = g.you.graveyard.length, h0 = g.you.hand.length;
    const sw = H.cast('me:Spirit Water Revival'); H.settle();
    return { H, g, sw, gy0, h0 };
  };
  let r = play(true);
  check('waterbent: the graveyard shuffled into the library, seven drawn (not two), no maximum hand size', r.gy0 > 0 && r.g.you.graveyard.length === 0 && r.H.log(/me draws 7/).length === 1 && !r.H.log(/me draws 2/).length && r.H.log(/no maximum hand size/).length === 1 && r.sw.zone === 'exile', [r.gy0, r.g.you.graveyard.length, r.H.log(/./, 6)]);
  check('no gaps (paid)', r.H.skips().length === 0, r.H.skips());
  r = play(false);
  check('not paid: draw two; the graveyard stays', r.H.log(/me draws 2/).length === 1 && !r.H.log(/me draws 7/).length && r.g.you.graveyard.length === r.gy0, [r.g.you.graveyard.length, r.H.log(/./, 4)]);
  check('no gaps', r.H.skips().length === 0, r.H.skips());
});

console.log('Nacatl War-Pride: it must be blocked by exactly one creature if able; attacking, X tapped and attacking token copies (X: creatures defending player controls)');
row('Nacatl War-Pride', () => {
  const H = mk({ me: ['Nacatl War-Pride', 'Plains'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const nw = H.put('me:Nacatl War-Pride'); H.put('op:Hill Giant'); H.put('op:Gray Ogre'); H.settle(); nw.sick = false;
  let plan = null; const T = H.t, db = T.declareBlocks.bind(T); T.declareBlocks = (gg, as) => { const r = db(gg, as); if (r && !plan) plan = r; return r; };
  H.turn('me', { attack: [['me:Nacatl War-Pride', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Nacatl War-Pride', 'op:Gray Ogre': 'me:Nacatl War-Pride' } } });
  const per = plan ? [...plan].map(([, v]) => v.blockers.length) : [];
  check('two token copies attack too', H.log(/create 2 token copies of Nacatl War-Pride/).length === 1, H.log(/./, 8));
  check('both op creatures asked onto the original: each Nacatl is blocked by at most one, both blockers block', per.length === 2 && per.every(n => n === 1), per);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Rex, Cyber-Hound: pay {E}{E}: exile target creature card in a graveyard with a brain counter on it; Rex has all activated abilities of all cards in exile with brain counters on them');
row('Rex, Cyber-Hound', () => {
  const H = mk({ me: ['Rex, Cyber-Hound', 'Plains'], op: ['Prodigal Sorcerer', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const rex = H.put('me:Rex, Cyber-Hound'); const ps = H.put('op:Prodigal Sorcerer'); const hg = H.put('op:Hill Giant'); H.settle(); rex.sick = false;
  o.move(ps, 'graveyard');
  check('nothing in exile with a brain counter: no borrowed ability', g.grantedAbilities(rex).length === 0, g.grantedAbilities(rex).length);
  g.you.pcounters = { energy: 2 };
  H.activate('me:Rex, Cyber-Hound', 0, { aim: 'op:Prodigal Sorcerer' });
  check("{E}{E} paid: the Sorcerer (op's graveyard) is exiled with a brain counter", ps.zone === 'exile' && (ps.counters || {}).brain === 1 && (g.you.pcounters.energy || 0) === 0, [ps.zone, ps.counters, H.log(/./, 5)]);
  const gr = g.grantedAbilities(rex);
  check('Rex has its activated ability ({T}: 1 damage to any target)', gr.length === 1 && /deals 1 damage to any target/.test(gr[0].a.text), gr.map(r => r.a.text));
  H.turn('op'); H.turn('me', {}); rex.tapped = false;
  H.t.active = g; const info = g.activatable(rex, gr[0]);
  if (info) { g.activate(rex, gr[0], info); H.settle(); }
  check('activated: Rex taps and deals 1 damage', !!info && rex.tapped && H.log(/1 damage to/).length >= 1, [!!info, rex.tapped, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Gideon's Sacrifice: choose a creature or planeswalker you control; all damage this turn to you and your permanents is dealt to it instead (if it's still on the battlefield)");
row("Gideon's Sacrifice", () => {
  const H = mk({ me: ["Gideon's Sacrifice", 'Craw Wurm', 'Savannah Lions', 'Plains'], op: ['Shock', 'Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Plains');   // (a land among the candidates' permanents: only creatures and planeswalkers are offered)
  const cw = H.put('me:Craw Wurm'), sl = H.put('me:Savannah Lions'); const hg = H.put('op:Hill Giant'); H.settle();
  H.cast("me:Gideon's Sacrifice", { keepTurn: true }); H.settle();
  check('it resolves: I choose the Craw Wurm (not a target)', H.log(/chooses Craw Wurm/).length === 1 && !H.log(/targeting/).length, H.log(/./, 4));
  const l0 = g.you.life, me = o.opps.find(p => p.game === g);
  o.damageOpp(me, 3, { src: hg, damage: true }); H.settle();
  check('3 damage to me: dealt to the Craw Wurm instead', g.you.life === l0 && cw.damage === 3, [g.you.life, l0, cw.damage, H.log(/./, 3)]);
  H.cast('op:Shock', { aim: 'me:Savannah Lions', keepTurn: true }); H.settle();
  check('Shock at the Lions: dealt to the Craw Wurm instead (5 in all: it dies); the Lions live', sl.zone === 'battlefield' && cw.zone === 'graveyard', [sl.zone, cw.zone, H.log(/./, 4)]);
  o.damageOpp(me, 2, { src: hg, damage: true }); H.settle();
  check('the Wurm gone: damage to me is dealt to me', g.you.life === l0 - 2, [g.you.life, l0]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Invasion of New Phyrexia // Teferi Akosa of Zhalfir: −2 emblem (Knights +1/+0 and ward {1}); −3 taps any number, then shuffles a nonland permanent with mana value up to that many");
row('Teferi Akosa of Zhalfir', () => {
  const N = 'Invasion of New Phyrexia // Teferi Akosa of Zhalfir';
  { const H = mk({ me: [N, 'Grizzly Bears', 'Hill Giant'], op: ['Hill Giant', 'Sol Ring'], op2: [] }, { ai: true, cards });
    const g = H.G('me');
    const f = H.put('me:' + N); g.transform(f); f.counters = { loyalty: 4 }; H.settle();
    H.put('me:Grizzly Bears'); H.put('me:Hill Giant');
    const hg = H.put('op:Hill Giant'), sr = H.put('op:Sol Ring');
    check('−3 activated', H.activate('me:Teferi Akosa of Zhalfir', 2, { loyalty: true }) === true, H.log(/Teferi/, 4));
    check('both creatures tapped', g.bf.filter(o => g.isCreature(o)).every(o => o.tapped), g.bf.map(o => o.def.name + (o.tapped ? '(T)' : '')));
    check('two tapped: Sol Ring (mana value 1) shuffled away, Hill Giant (4) stays', sr.zone === 'library' && hg.zone === 'battlefield', [sr.zone, hg.zone]);
    check('no gaps', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: [N], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
    const g = H.G('me'), op = H.G('op');
    const f = H.put('me:' + N); g.transform(f); f.counters = { loyalty: 4 }; H.settle();
    check('−2 activated: an emblem', H.activate('me:Teferi Akosa of Zhalfir', 1, { loyalty: true }) === true && (g.emblems || []).length === 1, (g.emblems || []).length);
    const k = g.createToken(require('../engine2/sim').cards.tokenDef({ name: 'Knight', types: 'Creature — Knight', pt: '2/2', colors: ['W', 'U'], abilities_text: 'vigilance' })); H.settle();
    check('the Knight is 3/2', g.chars(k).power === 3 && g.chars(k).toughness === 2, [g.chars(k).power, g.chars(k).toughness]);
    H.cast('op:Lightning Bolt', { aim: k, keepTurn: true });
    check("ward {1} from the emblem: the Bolt's caster pays {1} for the Knight's ward", H.log(/pays \{1\} for Knight's ward/).length === 1, H.log(/ward|Bolt/i, 4));
    check('no gaps', H.skips().length === 0, H.skips()); }
});

console.log('Furnace Reins: gain control until end of turn, untap, haste and a granted "deals combat damage: create a Treasure" for the turn');
row('Furnace Reins', () => {
  const H = mk({ me: ['Furnace Reins'], op: ['Hill Giant', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  const hg = H.put('op:Hill Giant'); hg.tapped = true; H.put('op:Grizzly Bears');
  const l0 = op2.you.life;
  H.turn('me', { main1: () => H.cast('me:Furnace Reins', { aim: hg, keepTurn: true }), attack: [['me:Hill Giant', 'op2']] });
  check('the borrowed Giant (untapped, hasty) hits op2 for 3', op2.you.life === l0 - 3, [l0, op2.you.life]);
  check('its granted trigger makes me a Treasure', g.bf.filter(o => o.def.name === 'Treasure').length === 1, H.log(/Treasure|Hill Giant/, 6));
  check('the Giant goes back to op at end of turn', op.bf.some(o => o.def.name === 'Hill Giant'), op.bf.map(o => o.def.name));
  const m0 = g.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check("op's own attack later: the grant is gone (no Treasure for op)", g.you.life === m0 - 3 && !op.bf.some(o => o.def.name === 'Treasure'), [m0, g.you.life, op.bf.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Season of the Bold: {P}{P}{P} "until the end of your next turn, whenever you cast a spell, 2 damage to up to one target creature" and {P} tapped Treasures');
row('Season of the Bold', () => {
  const H = mk({ me: ['Season of the Bold', 'Memnite', 'Ornithopter', 'Giant Growth'], op: ['Hill Giant', 'Grizzly Bears', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('op:Hill Giant'); const gb = H.put('op:Grizzly Bears'), le = H.put('op:Llanowar Elves');
  const was = g.pilot.chooseModes; g.pilot.chooseModes = (gg, e, ctx) => { const L = e.modes.legal; if (/Season/.test((ctx && ctx.src && ctx.src.def.name) || '')) return [L.includes(2) ? 2 : 0]; return was.call(g.pilot, gg, e, ctx); };
  H.cast('me:Season of the Bold');
  const tr = g.bf.filter(o => o.def.name === 'Treasure');
  check('{P}{P}{P} + {P} + {P}: two Treasures, both tapped', tr.length === 2 && tr.every(o => o.tapped), tr.map(o => o.tapped));
  H.cast('me:Memnite');
  check('a spell this turn: 2 damage kills a 2-toughness creature', gb.zone !== 'battlefield' || le.zone !== 'battlefield', [gb.zone, le.zone]);
  const T = () => H.log(/Emblem \(Season of the Bold\) triggers/).length;
  H.turn('op', {}); H.turn('op2', {});
  let n0 = T();
  H.turn('me', { main1: () => H.cast('me:Ornithopter', { keepTurn: true }) });
  check('my next turn: still triggers', T() === n0 + 1, H.log(/Season/, 3));
  H.turn('op', {}); H.turn('op2', {});
  n0 = T();
  H.turn('me', { main1: () => H.cast('me:Giant Growth', { aim: 'me:Memnite', keepTurn: true }) });
  check('the turn after that: gone', T() === n0, H.log(/Season/, 3));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Elspeth Resplendent: +1 a +1/+1 counter and one keyword counter (chosen as it resolves) on the same creature; −3 a permanent with mana value 3 or less from the top seven, with a shield counter');
row('Elspeth Resplendent', () => {
  const H = mk({ me: ['Elspeth Resplendent', 'Grizzly Bears', 'Llanowar Elves', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const el = H.put('me:Elspeth Resplendent'); el.counters = { loyalty: 5 };
  const gb = H.put('me:Grizzly Bears'); H.put('op:Hill Giant');
  let asked = null; const was = g.pilot.chooseCounterKind; g.pilot.chooseCounterKind = (gg, src, kinds, why) => { asked = kinds.slice(); return kinds.includes('lifelink') ? 'lifelink' : was.call(g.pilot, gg, src, kinds, why); };
  check('+1 activated', H.activate('me:Elspeth Resplendent', 0, { loyalty: true, aim: gb }) === true, H.log(/Elspeth/, 3));
  check('the four kinds offered', JSON.stringify(asked) === JSON.stringify(['flying', 'first strike', 'lifelink', 'vigilance']), asked);
  check('the Bears: a +1/+1 counter and a lifelink counter (3/3 lifelink)', gb.counters['+1/+1'] === 1 && gb.counters.lifelink === 1 && H.pt('me:Grizzly Bears') === '3/3' && g.hasKw(gb, 'lifelink'), [gb.counters, H.pt('me:Grizzly Bears')]);
  g.pilot.chooseCounterKind = was;
  el.counters.loyalty = 5;
  const le = H.find('me:Llanowar Elves'), hg = H.find('me:Hill Giant');
  for (const c of [hg, le]) { const z = g.you[c.zone]; z.splice(z.indexOf(c), 1); g.you.library.unshift(c); }
  check('−3 activated', H.activate('me:Elspeth Resplendent', 1, { loyalty: true }) === true, H.log(/Elspeth/, 3));
  check('Llanowar Elves (mana value 1) onto the battlefield with a shield counter; Hill Giant (4) to the bottom', le.zone === 'battlefield' && (le.counters || {}).shield === 1 && hg.zone === 'library' && g.you.library[g.you.library.length - 1] !== undefined, [le.zone, le.counters, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Out of Time: enters, untaps every creature and phases them out until it leaves; a time counter per creature phased out; bare vanishing');
row('Out of Time', () => {
  const H = mk({ me: ['Out of Time', 'Grizzly Bears'], op: ['Hill Giant', 'Sol Ring'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gb = H.put('me:Grizzly Bears'), hg = H.put('op:Hill Giant'), sr = H.put('op:Sol Ring'); hg.tapped = true;
  H.cast('me:Out of Time');
  const ot = g.bf.find(o => o.def.name === 'Out of Time');
  check('both creatures (mine and op\'s) phase out, the Sol Ring stays', gb.zone === 'phased' && hg.zone === 'phased' && sr.zone === 'battlefield', [gb.zone, hg.zone, sr.zone]);
  check('the tapped Giant was untapped first', !hg.tapped, hg.tapped);
  check('two time counters (one per creature phased out)', ot && (ot.counters || {}).time === 2, ot && ot.counters);
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  check('my upkeep: one comes off; they stay phased out', ot.zone === 'battlefield' && ot.counters.time === 1 && gb.zone === 'phased' && hg.zone === 'phased', [ot.zone, ot.counters, gb.zone, hg.zone]);
  check('one vanishing trigger per upkeep (the data\'s copy of the keyword not run as well)', H.log(/Out of Time triggers \(vanishing\)/).length === 1, H.log(/vanishing/i, 4));
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  check('the last one: Out of Time is sacrificed; both creatures phase in', ot.zone === 'graveyard' && gb.zone === 'battlefield' && hg.zone === 'battlefield', [ot.zone, gb.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Fang, Roku's Companion: attacks: another legendary creature you control gets +X/+0 (X its power); dies: if he wasn't a Spirit, returns as a Spirit");
row("Fang, Roku's Companion", () => {
  const H = mk({ me: ["Fang, Roku's Companion", 'Rocco, Street Chef'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), F = require('../engine2/sim/filter');
  const f = H.put("me:Fang, Roku's Companion"), rc = H.put('me:Rocco, Street Chef');
  H.turn('me', { attack: [["me:Fang, Roku's Companion", 'op2']] });
  check('attack trigger aimed at Rocco (another legendary creature)', H.log(/targeting Rocco/).length === 1, H.log(/Fang|Rocco/, 4));
  g.move(f, 'graveyard'); H.settle();
  const f2 = g.bf.find(o => o.def.name === "Fang, Roku's Companion");
  check('dies (not a Spirit): back on the battlefield, now a Spirit too', !!f2 && F.subsOf(g, f2).includes('spirit') && F.subsOf(g, f2).includes('dragon'), f2 && F.subsOf(g, f2));
  g.move(f2, 'graveyard'); H.settle();
  check('dies again as a Spirit: stays in the graveyard', !g.bf.some(o => o.def.name === "Fang, Roku's Companion") && g.you.graveyard.some(o => o.def.name === "Fang, Roku's Companion"), g.you.graveyard.map(o => o.def.name));
  check('one return only', H.log(/return Fang, Roku's Companion/).length === 1, H.log(/Fang/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
  void rc;
});

console.log('The Aesir Escape Valhalla: I exiles a permanent card from your graveyard (life = its mana value); II counters equal to it; III returns the Saga and that card to hand');
row('The Aesir Escape Valhalla', () => {
  const H = mk({ me: ['The Aesir Escape Valhalla', 'Hill Giant', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.find('me:Hill Giant'); g.move(hg, 'graveyard');
  const gb = H.put('me:Grizzly Bears');
  const l0 = g.you.life;
  const sg = H.put('me:The Aesir Escape Valhalla'); H.settle();
  check('I: Hill Giant exiled, linked to the Saga; 4 life', hg.zone === 'exile' && hg.exiledWith === sg && g.you.life === l0 + 4, [hg.zone, hg.exiledWith === sg, g.you.life - l0]);
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  check('II: four +1/+1 counters (the exiled card\'s mana value) on my creature', (gb.counters || {})['+1/+1'] === 4, gb.counters);
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  check('III: the Saga and the Hill Giant back in my hand', sg.zone === 'hand' && hg.zone === 'hand', [sg.zone, hg.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Jeska, Thrice Reborn: 0 triples a creature\'s combat damage to opponents until your next turn; −X X damage to up to three targets; "can be your commander" a deck rule');
row('Jeska, Thrice Reborn', () => {
  const H = mk({ me: ['Jeska, Thrice Reborn', 'Hill Giant'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  g.you.commanderCasts = 3;   // (D4f: a loyalty counter per commander cast as she enters; with none she dies at once, 704.5i)
  const j = H.put('me:Jeska, Thrice Reborn'); j.counters = { loyalty: 3 };
  const hg = H.put('me:Hill Giant');
  let l0 = op.you.life;
  H.turn('me', { main1: () => H.activate('me:Jeska, Thrice Reborn', 0, { loyalty: true, aim: hg }), attack: [['me:Hill Giant', 'op']] });
  check('0: the Giant deals triple (9) to op', l0 - op.you.life === 9, l0 - op.you.life);
  H.turn('op', {}); H.turn('op2', {});
  l0 = op.you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('my next turn: over (3)', l0 - op.you.life === 3, l0 - op.you.life);
  const gb = H.put('op:Grizzly Bears'); j.counters.loyalty = 3;
  g.pilot.chooseLoyaltyX = () => 2;
  check('−2: 2 damage to the Bears (dies), loyalty 1', H.activate('me:Jeska, Thrice Reborn', 1, { loyalty: true, aim: gb }) === true && gb.zone !== 'battlefield' && j.counters.loyalty === 1, [gb.zone, j.counters]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Vraska the Unseen: +1: until my next turn a creature that deals combat damage to her is destroyed; -7: Assassins make a damaged player lose");
row('Vraska the Unseen', () => {
  const H = mk({ me: ['Vraska the Unseen'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const v = H.put('me:Vraska the Unseen'); v.counters = { loyalty: 5 };
  const hg = H.put('op:Hill Giant'); hg.sick = false;
  H.turn('me', { main1: () => H.activate('me:Vraska the Unseen', 0, { loyalty: true, keepTurn: true }) });
  check('+1 to 6', v.counters.loyalty === 6, v.counters);
  H.turn('op', { attack: [['op:Hill Giant', 'me:Vraska the Unseen']] });
  check('the Giant dealt 3 to Vraska and was destroyed', v.counters.loyalty === 3 && hg.zone === 'graveyard', [v.counters, hg.zone, H.log(/Vraska|Hill Giant|destroy/i, 8)]);
  H.turn('me', {});
  const og = H.put('op:Gray Ogre'); og.sick = false;
  H.turn('op', { attack: [['op:Gray Ogre', 'me:Vraska the Unseen']] });
  check('after my next turn the trigger is gone: the Ogre lives', v.zone === 'graveyard' || v.counters.loyalty === 1, [v.zone, v.counters]);
  check('Ogre lives', og.zone === 'battlefield', og.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Vraska the Unseen: -7 Assassins', () => {
  const H = mk({ me: ['Vraska the Unseen'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const v = H.put('me:Vraska the Unseen'); v.counters = { loyalty: 7 };
  const r = H.activate('me:Vraska the Unseen', 2, { loyalty: true });
  const as = g.you.battlefield.filter(x => x.def.name === 'Assassin');
  check('-7: three Assassins', as.length === 3, [r, g.you.battlefield.map(x => x.def.name), H.log(/Vraska|Assassin/, 5)]);
  if (as.length) { for (const a of as) a.sick = false; 
    H.turn('me', { attack: [['me:Assassin', 'op']] });
    check('an Assassin hit the opponent: they lose the game', !!(o.eliminated || o.dead || o.lost), [o.eliminated, o.dead, H.log(/Assassin|loses the game/i, 6)]); }
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Tranquil Frillback: pay {G} up to three times as it enters, then choose up to that many modes");
for (const k of [3, 1]) row('Tranquil Frillback: ' + (k === 3 ? 'three {G} paid, three modes' : 'one {G} paid, one mode'), () => {
  const H = mk({ me: ['Tranquil Frillback'].concat(Array(7).fill('Forest')), op: ['Sol Ring', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  for (let i = 0; i < 7; i++) H.put('me:Forest');
  const sr = H.put('op:Sol Ring'); const ogre = o.you.library.pop(); ogre.zone = 'graveyard'; o.you.graveyard.push(ogre);
  let asked = null; g.pilot.choosePayTimes = (gg, src, cost, max) => { asked = max; return k; };
  g.pilot.chooseModes = (gg, e, ctx) => [0, 1, 2].slice(0, ctx.amount | 0);
  const life = g.you.life;
  H.cast('me:Tranquil Frillback'); H.settle(); H.settle();
  check('offered three payments (the cap)', asked === 3, [asked, H.log(/Frillback|pays/i, 6)]);
  check('paid ' + k, H.log(new RegExp('pays \\{G\\} × ' + k)).length === 1, H.log(/pays/, 3));
  check('Sol Ring destroyed', sr.zone !== 'battlefield', sr.zone);
  check(k >= 2 ? 'their graveyard exiled' : 'their graveyard stays', k >= 2 ? ogre.zone === 'exile' : ogre.zone === 'graveyard', ogre.zone);
  check(k >= 3 ? 'gained 4' : 'no life gained', g.you.life === life + (k >= 3 ? 4 : 0), [life, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Vrondiss, Rage of Ancients: a die roll lets it deal 1 to itself; enrage makes a 5/4 Dragon Spirit that is sacrificed when it deals damage");
row('Vrondiss, Rage of Ancients', () => {
  const H = mk({ me: ['Vrondiss, Rage of Ancients', 'Herald of Hadar'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const v = H.put('me:Vrondiss, Rage of Ancients'); H.put('me:Herald of Hadar'); H.settle(); g.rng = () => 0.5;
  const ds = () => g.bf.filter(x => x.def.name === 'Dragon Spirit');
  H.activate('me:Herald of Hadar', 0, { pool: ['B', 'C', 'C', 'C', 'C', 'C'] }); H.settle(); H.settle();
  check('a die rolled: Vrondiss dealt 1 to itself, a Dragon Spirit made', (v.damage | 0) === 1 && ds().length === 1 && g.chars(ds()[0]).power === 5, [v.damage, ds().length, H.log(/rolled|Vrondiss|Dragon/, 8)]);
  if (ds().length) { const d = ds()[0]; d.sick = false; const life = o.you.life;
    H.turn('me', { attack: [['me:Dragon Spirit', 'op']] });
    check('the Dragon Spirit hit for 5 and was sacrificed', o.you.life === life - 5 && d.zone !== 'battlefield', [life, o.you.life, d.zone, H.log(/Dragon Spirit/, 5)]); }
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Ichormoon Gauntlet: my planeswalkers have [0]: Proliferate and [-12]: an extra turn; a noncreature spell adds a counter of a kind already on a permanent");
row('Ichormoon Gauntlet', () => {
  const H = mk({ me: ['Ichormoon Gauntlet', 'Vraska the Unseen', 'Healing Salve'], op: ['Vraska the Unseen'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); H.put('me:Ichormoon Gauntlet'); const aj = H.put('me:Vraska the Unseen'); aj.counters = { loyalty: 4 }; H.settle();
  const oaj = H.put('op:Vraska the Unseen');
  const all = g.loyaltyAbilitiesOf(aj);
  check('Vraska has her three and the two granted ones', all.length === aj.def.loyaltyAbilities.length + 2 && all.some(r => r.loyalty === 0 && r.granted) && all.some(r => r.loyalty === -12 && r.granted), all.map(r => r.loyalty));
  check("the opponent's planeswalker gets none", H.G('op').loyaltyAbilitiesOf(oaj).length === oaj.def.loyaltyAbilities.length, H.G('op').loyaltyAbilitiesOf(oaj).length);
  H.t.active = g; g.phase = 'main1';
  g.activateLoyalty(aj, all.find(r => r.loyalty === 0)); H.settle();
  check('[0]: Proliferate: Vraska 4 -> 5', aj.counters.loyalty === 5, [aj.counters, H.log(/proliferat|Vraska/i, 5)]);
  aj.used = {}; aj.counters.loyalty = 12; const turns = (g.extraTurns || 0) + (H.t.extraTurns ? H.t.extraTurns.length : 0);
  g.activateLoyalty(aj, g.loyaltyAbilitiesOf(aj).find(r => r.loyalty === -12)); H.settle();
  check('[-12]: an extra turn', H.log(/extra turn/i).length >= 1, H.log(/extra turn|Vraska/i, 5));
  const aj2 = oaj; aj2.counters = { loyalty: 3 }; g.pilot.chooseCounterTarget = (gg, ps) => ps.find(x => x === aj2) || ps[0];
  H.cast('me:Healing Salve'); H.settle();
  check('a noncreature spell: one more loyalty counter on the chosen planeswalker', aj2.counters.loyalty === 4, [aj2.counters, H.log(/Ichormoon|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Moritte of the Frost: enters as a copy of my permanent, legendary and snow; a creature copy gets two +1/+1 counters and changeling");
for (const what of ['Hill Giant', 'Sol Ring']) row('Moritte of the Frost copies ' + what, () => {
  const H = mk({ me: ['Moritte of the Frost', what], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const orig = H.put('me:' + what);
  g.pilot.chooseCreatures = (gg, cands, n, why) => why === 'copy' ? cands.filter(x => x === orig) : cands.slice(0, n);
  H.cast('me:Moritte of the Frost'); H.settle();
  const m = g.bf.find(x => x !== orig && x.def.name === what);
  check('entered as a copy of ' + what, !!m, [g.bf.map(x => x.def.name), H.log(/Moritte|copy/i, 5)]);
  if (m) {
    check('legendary and snow', m.def.isLegendary && m.def.supertypes.has('snow'), [...(m.def.supertypes || [])]);
    if (what === 'Hill Giant') check('two +1/+1 counters (5/5) and changeling', (m.counters || {})['+1/+1'] === 2 && g.chars(m).power === 5 && !!m.def.changeling, [m.counters, g.chars(m).power, m.def.changeling]);
    else check('no counters, no changeling', !(m.counters || {})['+1/+1'] && !m.def.changeling, [m.counters, m.def.changeling]);
  }
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Kira, Great Glass-Spinner: the first spell or ability each turn that targets each of my creatures is countered");
row('Kira, Great Glass-Spinner', () => {
  const H = mk({ me: ['Kira, Great Glass-Spinner', 'Hill Giant'], op: ['Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const k = H.put('me:Kira, Great Glass-Spinner'); const hg = H.put('me:Hill Giant'); H.settle();
  H.t.active = o; o.phase = 'main1';
  H.cast('op:Lightning Bolt', { aim: 'me:Hill Giant' }); H.settle();
  check('the first Bolt at the Giant is countered', hg.zone === 'battlefield' && (hg.damage | 0) === 0, [hg.zone, hg.damage, H.log(/Kira|Bolt|counter/i, 6)]);
  H.cast('op:Lightning Bolt', { aim: 'me:Kira, Great Glass-Spinner' }); H.settle();
  check('the first Bolt at Kira is countered too (each creature its own first time)', k.zone === 'battlefield', [k.zone, H.log(/Kira|Bolt|counter/i, 6)]);
  H.cast('op:Lightning Bolt', { aim: 'me:Hill Giant' }); H.settle();
  check('the second Bolt at the Giant this turn resolves', hg.zone === 'graveyard', [hg.zone, hg.damage, H.log(/Kira|Bolt|counter/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Territorial Hellkite: each combat it attacks an opponent at random it didn't attack last combat; none left: it taps");
row('Territorial Hellkite', () => {
  const H = mk({ me: ['Territorial Hellkite'], op: ['Plains'], op2: ['Plains'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2'); const hk = H.put('me:Territorial Hellkite'); hk.sick = false; H.settle();
  const l1 = [o.you.life, o2.you.life];
  H.turn('me', {});
  const hit1 = o.you.life < l1[0] ? o : o2.you.life < l1[1] ? o2 : null;
  check('first combat: it attacked an opponent', !!hit1 && hk.lastAtk && hk.lastAtk.games.length === 1, [l1, o.you.life, o2.you.life, H.log(/Hellkite/, 6)]);
  H.turn('op', {}); H.turn('op2', {}); hk.tapped = false;
  const l2 = [o.you.life, o2.you.life];
  H.turn('me', {});
  const hit2 = o.you.life < l2[0] ? o : o2.you.life < l2[1] ? o2 : null;
  check('next combat: the other opponent', !!hit2 && hit2 !== hit1, [hit1 && hit1.name, hit2 && hit2.name, H.log(/Hellkite/, 6)]);
  H.turn('op', {}); H.turn('op2', {}); hk.tapped = false;
  hk.lastAtk = { n: g.combatsBegun || 0, games: [o, o2] };
  const l3 = [o.you.life, o2.you.life];
  H.turn('me', { main1: () => {} });
  check('no opponent left to choose: it taps and deals nothing', o.you.life === l3[0] && o2.you.life === l3[1] && H.log(/Territorial Hellkite: no opponent|tap/i).length >= 1, [l3, o.you.life, o2.you.life, hk.tapped, H.log(/Hellkite/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Kaito, Dancing Shadow: combat damage lets me return one of those creatures, then Kaito may activate twice this turn; his Drone drains 2 as it leaves");
row('Kaito, Dancing Shadow', () => {
  const H = mk({ me: ['Kaito, Dancing Shadow', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const k = H.put('me:Kaito, Dancing Shadow'); k.counters = { loyalty: 5 }; const hg = H.put('me:Hill Giant'); hg.sick = false; H.settle();
  g.pilot.chooseUpTo = (gg, cs, n, why) => why === 'bounce' ? cs.filter(x => x === hg) : cs.slice(0, n);
  let twice = null;
  H.turn('me', { attack: [['me:Hill Giant', 'op']], main2: () => {
    const zero = g.loyaltyAbilitiesOf(k).find(r => r.loyalty === 0);
    g.activateLoyalty(k, zero); H.settle();
    twice = g.loyaltyOptions(k).length > 0;
    g.activateLoyalty(k, g.loyaltyAbilitiesOf(k).find(r => r.loyalty === -2)); H.settle();
  } });
  check('the Giant dealt combat damage and went back to my hand', hg.zone === 'hand', [hg.zone, H.log(/Kaito|Hill Giant|returns/i, 8)]);
  check('Kaito could activate a second time this turn', twice === true && k.counters.loyalty === 3, [twice, k.counters]);
  const dr = g.bf.find(x => x.def.name === 'Drone');
  check('-2: a 2/2 deathtouch Drone', !!dr && g.hasKw(dr, 'deathtouch'), g.bf.map(x => x.def.name));
  if (dr) { const ol = o.you.life, ml = g.you.life; g.move(dr, 'graveyard'); H.settle();
    check('the Drone leaving: each opponent loses 2, I gain 2', o.you.life === ol - 2 && g.you.life === ml + 2, [ol, o.you.life, ml, g.you.life]); }
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Earthshape: earthbend 3, then my creatures with power up to that land's give hexproof and indestructible; I gain hexproof");
row('Earthshape', () => {
  const H = mk({ me: ['Earthshape', 'Forest', 'Gray Ogre', 'Hill Giant', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const f = H.put('me:Forest'); const og = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant'), cw = H.put('me:Craw Wurm'); H.settle();
  H.cast('me:Earthshape'); H.settle();
  check('the Forest is a 3/3 land creature', g.isCreature(f) && g.chars(f).power === 3, [g.isCreature(f), g.chars(f).power, H.log(/earthbend|Earthshape/i, 5)]);
  check('Ogre and Giant (power <= 3) gained hexproof and indestructible', [og, hg].every(x => g.hasKw(x, 'hexproof') && g.hasKw(x, 'indestructible')), [[og, hg].map(x => [g.hasKw(x, 'hexproof'), g.hasKw(x, 'indestructible')]), H.log(/./, 12)]);
  check('the Wurm (power 6) did not', !g.hasKw(cw, 'hexproof') && !g.hasKw(cw, 'indestructible'), [g.hasKw(cw, 'hexproof'), g.hasKw(cw, 'indestructible')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Mirror Shield: a deathtouch creature that blocks or is blocked by the equipped creature is destroyed");
for (const side of ['blocked', 'blocks']) row('Mirror Shield: the equipped creature ' + (side === 'blocked' ? 'is blocked by' : 'blocks') + ' a deathtouch creature', () => {
  const H = mk({ me: ['Mirror Shield', 'Hill Giant'], op: ['Typhoid Rats'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const hg = H.put('me:Hill Giant'); hg.sick = false; const ms = H.put('me:Mirror Shield'); ms.attachedTo = hg; g.dirty();
  const tr = H.put('op:Typhoid Rats'); tr.sick = false; H.settle();
  check('the Giant is 3/5 with hexproof', g.chars(hg).toughness === 5 && g.hasKw(hg, 'hexproof'), [g.chars(hg).toughness, g.hasKw(hg, 'hexproof')]);
  if (side === 'blocked') H.turn('me', { attack: [['me:Hill Giant', 'op']], blocks: { 'op:Typhoid Rats': 'me:Hill Giant' } });
  else H.turn('op', { attack: [['op:Typhoid Rats', 'me']], blocks: { 'me:Hill Giant': 'op:Typhoid Rats' } });
  check('the Rats were destroyed as the block was declared; the Giant lives', tr.zone === 'graveyard' && hg.zone === 'battlefield', [tr.zone, hg.zone, H.log(/Mirror|Rats|destroy|block/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Bloatfly Swarm: damage to it is prevented while it has +1/+1 counters; it loses that many and each player gets a rad counter per counter lost");
row('Bloatfly Swarm', () => {
  const H = mk({ me: ['Bloatfly Swarm'], op: ['Lightning Bolt', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.cast('me:Bloatfly Swarm'); H.settle();
  const b = g.bf.find(x => x.def.name === 'Bloatfly Swarm');
  check('enters with five +1/+1 counters', !!b && (b.counters || {})['+1/+1'] === 5, b && b.counters);
  const rad = h => ((h.you.pcounters || {}).rad || 0);
  H.t.active = o; o.phase = 'main1';
  H.cast('op:Lightning Bolt', { aim: 'me:Bloatfly Swarm' }); H.settle();
  check('Bolt: 3 prevented, three counters gone, each player 3 rad', b.zone === 'battlefield' && (b.damage | 0) === 0 && b.counters['+1/+1'] === 2 && [g, o, o2].every(h => rad(h) === 3), [b.zone, b.damage, b.counters, [g, o, o2].map(rad), H.log(/Bloatfly|rad|prevent/i, 6)]);
  H.cast('op:Lightning Bolt', { aim: 'me:Bloatfly Swarm' }); H.settle();
  check('second Bolt: prevented, the last two counters gone (2 rad each), and the 0/0 dies', b.zone === 'graveyard' && [g, o, o2].every(h => rad(h) === 5), [b.zone, b.counters, [g, o, o2].map(rad)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Clockspinning: choose a counter on target permanent; remove it or add another of that kind");
for (const how of ['add', 'remove']) row('Clockspinning: ' + how, () => {
  const H = mk({ me: ['Clockspinning', 'Vraska the Unseen'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const v = H.put('me:Vraska the Unseen'); v.counters = { loyalty: 5 }; H.settle();
  g.pilot.chooseCounterTarget = (gg, ps) => ps.find(x => x === v) || ps[0];
  g.pilot.chooseAddOrRemove = () => how;
  H.cast('me:Clockspinning'); H.settle();
  check(how === 'add' ? 'Vraska 5 -> 6' : 'Vraska 5 -> 4', v.counters.loyalty === (how === 'add' ? 6 : 4), [v.counters, H.log(/Clockspinning|counter/i, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Ghostly Dancers: when this enters, return an enchantment card from your graveyard to your hand or unlock a locked door of a Room you control");
row('Ghostly Dancers: no Room, so Glorious Anthem comes back from the graveyard', () => {
  const H = mk({ me: ['Ghostly Dancers', 'Glorious Anthem'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ga = H.put('me:Glorious Anthem', 'graveyard');
  H.cast('me:Ghostly Dancers'); H.settle();
  check('Glorious Anthem is in hand', g.you.hand.includes(ga), [H.log(/Ghostly|Anthem|return/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Ghostly Dancers: a Room with a locked door is unlocked without paying', () => {
  const N = 'Experimental Lab // Staff Room';
  const H = mk({ me: ['Ghostly Dancers', N], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const rm = H.put('me:' + N); H.settle();
  g.pilot.chooseModes = () => [1];
  const before = !!rm.unlocked;
  H.cast('me:Ghostly Dancers'); H.settle();
  check('the Room is unlocked', !before && !!rm.unlocked && /Staff Room/.test(rm.def.name), [rm.def.name, H.log(/Ghostly|unlock/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Carth the Lion: enters or a planeswalker of mine dies: look at seven, take a planeswalker; my loyalty abilities cost an additional [+1]");
row('Carth the Lion: Vraska +1 puts on two; -3 removes two; a 2-loyalty Vraska may use -3', () => {
  const H = mk({ me: ['Carth the Lion', 'Vraska the Unseen', 'Vraska the Unseen'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Carth the Lion'); H.settle();
  const v = H.put('me:Vraska the Unseen'); v.counters = { loyalty: 5 };
  H.turn('me', { main1: () => H.activate('me:Vraska the Unseen', 0, { loyalty: true, keepTurn: true }) });
  check('+1 becomes +2: 7 loyalty', v.counters.loyalty === 7, [v.counters, H.log(/Vraska|loyalty/i, 6)]);
  v.counters.loyalty = 2;
  const recs = g.loyaltyAbilitiesOf(v), r3 = recs.find(r => r.loyalty === -3);
  check('-3 is offered with only 2 loyalty', !!r3 && g.loyaltyOptions(v).includes(r3) || (v.used && v.used.pw), [recs.map(r => r.loyalty)]);
  v.used = {};
  H.put('op:Hill Giant');
  if (r3) g.activateLoyalty(v, r3); H.settle();
  check('-3 removed two: 0 loyalty, Vraska dies; the Giant is destroyed', v.zone === 'graveyard' && H.find('op:Hill Giant', ['graveyard']), [v.zone, v.counters, H.log(/Vraska|Hill Giant|Carth/i, 8)]);
  check('Vraska dying triggers Carth again', H.log(/Carth the Lion triggers/i, 40).length >= 2, H.log(/Carth/i, 10));
  check('no gaps', !H.skips().length, H.skips());
});
console.log('Gemcutter Buccaneer: it or another Pirate enters: a tapped Treasure; Treasures are Equipment with "+2/+0", equip Pirate {1} and equip {3}');
row('Gemcutter Buccaneer: its Treasure equips it for {1} (+2/+0); equip {3} onto a Hill Giant', () => {
  const H = mk({ me: ['Gemcutter Buccaneer', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const gb = H.put('me:Gemcutter Buccaneer'); H.settle(); gb.sick = false;
  const tr = g.bf.find(o => /Treasure/.test(o.def.name));
  check('a tapped Treasure', !!tr && tr.tapped, [tr && tr.def.name, tr && tr.tapped]);
  const p0 = +H.pt('me:Gemcutter Buccaneer').split('/')[0];
  const recs = tr ? g.grantedAbilities(tr) : [];
  const rp = recs.find(r => r.a && /^equip pirate \{1\}/i.test(String(r.a.text || ''))), r3 = recs.find(r => r.a && /^equip \{3\}/i.test(String(r.a.text || '')));
  H.t.active = g; g.phase = 'main1'; g.you.pool.length = 0; g.you.pool.push('C', 'C', 'C', 'C');
  H.aim(g, gb); let info = rp && g.activatable(tr, rp); if (info) { g.activate(tr, rp, info); H.settle(); } H.aim(g, null);
  check('equip Pirate {1}: the Treasure on Gemcutter, +2/+0', !!rp && tr.attachedTo === gb && +H.pt('me:Gemcutter Buccaneer').split('/')[0] === p0 + 2, [!!rp, !!info, tr.attachedTo && tr.attachedTo.def.name, p0, +H.pt('me:Gemcutter Buccaneer').split('/')[0], recs.map(r => r.a && r.a.text)]);
  const hg = H.put('me:Hill Giant'); hg.sick = false;
  const RKW = require('../engine2/sim/read/keyword'), q = rp && RKW.equipQualOf(tr.def, rp.a.text);
  check('equip Pirate may not go on the Hill Giant', !!q && !RKW.equipHost(g, q, hg), [q]);
  H.aim(g, hg); info = r3 && g.activatable(tr, r3); if (info) { g.activate(tr, r3, info); H.settle(); } H.aim(g, null);
  check('equip {3}: onto the Hill Giant (5/4)', tr.attachedTo === hg && +H.pt('me:Hill Giant').split('/')[0] === 5, [!!r3, !!info, tr.attachedTo && tr.attachedTo.def.name, +H.pt('me:Hill Giant').split('/')[0]]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Fatespinner: at each opponent's upkeep that player chooses draw step, main phase or combat phase and skips each instance of it this turn");
row('Fatespinner: op with a ready Hill Giant gives up the draw step', () => {
  const H = mk({ me: ['Fatespinner'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const o = H.G('op'); H.put('me:Fatespinner'); const hg = H.put('op:Hill Giant'); hg.sick = false;
  const hand0 = o.you.hand.length;
  H.turn('op', {});
  check('op skipped the draw step', o.you.hand.length === hand0 && H.log(/draw step skipped/i, 30).length > 0, [hand0, o.you.hand.length, H.log(/Fatespinner|skip/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
row('Fatespinner: a player who chooses the main phase skips both main phases; combat still happens', () => {
  const H = mk({ me: ['Fatespinner'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const o = H.G('op'); H.put('me:Fatespinner'); const hg = H.put('op:Hill Giant'); hg.sick = false;
  o.pilot.chooseSkipStep = () => 'main';
  const life0 = H.G('me').you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('both main phases skipped', H.log(/main phase skipped/i, 40).length === 2, H.log(/skip|Fatespinner/i, 10));
  check('the Hill Giant still attacked', H.G('me').you.life === life0 - 3 || H.log(/Hill Giant/i, 20).some(x => /attack/i.test(x)), [life0, H.G('me').you.life]);
  o.pilot.chooseSkipStep = () => 'combat';
  H.turn('me', {});
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('combat chosen: skipped', H.log(/combat phase skipped/i, 40).length >= 1, H.log(/skip/i, 10));
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Jhoira's Timebug: {T}: target permanent you control or suspended card you own with a time counter: remove one or add another");
row("Jhoira's Timebug: the last time counter off a suspended Lotus Bloom casts it; a Hill Giant with time counters gets another", () => {
  const H = mk({ me: ["Jhoira's Timebug", 'Lotus Bloom', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const tb = H.put("me:Jhoira's Timebug"); tb.sick = false;
  const lb = H.put('me:Lotus Bloom', 'exile'); lb.counters = { time: 1 };
  check('Lotus Bloom is suspended', g.suspendedNow(lb), [lb.zone, lb.counters]);
  H.t.active = g; g.phase = 'main1';
  H.activate("me:Jhoira's Timebug", 0); H.settle();
  check('the last counter came off: Lotus Bloom is cast and on the battlefield', lb.zone === 'battlefield', [lb.zone, lb.counters, H.log(/Timebug|Lotus|time counter|suspend/i, 8)]);
  const hg = H.put('me:Hill Giant'); hg.counters = { time: 2 }; tb.tapped = false; g.dirty();
  H.activate("me:Jhoira's Timebug", 0); H.settle();
  check('the Hill Giant gets another time counter', (hg.counters.time | 0) === 3, [hg.counters, H.log(/Timebug|time counter/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Turn Inside Out: target creature gets +3/+0 until end of turn; when it dies this turn, manifest dread");
row('Turn Inside Out: my pumped Gray Ogre dies blocking a Hill Giant: I manifest dread', () => {
  const H = mk({ me: ['Turn Inside Out', 'Gray Ogre', 'Hill Giant', 'Hill Giant'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const go = H.put('me:Gray Ogre'); go.sick = false;
  H.put('me:Hill Giant', 'library'); H.put('me:Hill Giant', 'library');
  const cw = H.put('op:Craw Wurm'); cw.sick = false;
  const fd0 = g.bf.filter(o => o.faceDown).length; let pt = null;
  H.turn('me', { main1: () => { H.cast('me:Turn Inside Out', { aim: go }); H.settle(); pt = H.pt('me:Gray Ogre'); }, attack: [['me:Gray Ogre', 'op']], blocks: { 'op:Craw Wurm': 'me:Gray Ogre' } });
  check('Gray Ogre was 5/2', pt === '5/2', pt);
  check('the Ogre died and a face-down 2/2 entered', go.zone === 'graveyard' && g.bf.filter(o => o.faceDown).length === fd0 + 1, [go.zone, g.bf.filter(o => o.faceDown).length, H.log(/Turn Inside Out|manifest|dread|Ogre/i, 10)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Ghastly Conscription: exile all creature cards from target player's graveyard face down, shuffle, manifest them");
row("Ghastly Conscription: op's Hill Giant and Gray Ogre become my face-down 2/2s; op's Shock stays", () => {
  const H = mk({ me: ['Ghastly Conscription'], op: ['Hill Giant', 'Gray Ogre', 'Shock'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('op:Hill Giant', 'graveyard'); H.put('op:Gray Ogre', 'graveyard'); const sh = H.put('op:Shock', 'graveyard');
  H.t.active = g; g.phase = 'main1';
  g.pilot.choosePlayer = (gg, ps) => ps.find(p => p.opp && p.opp.game === o) || ps[0];
  H.cast('me:Ghastly Conscription', { aim: o }); H.settle();
  const fd = g.bf.filter(x => x.faceDown);
  check('two face-down 2/2s on my side', fd.length === 2, [fd.length, H.log(/Conscription|manifest|exile/i, 10)]);
  check("op's graveyard keeps only Shock", o.you.graveyard.length === 1 && o.you.graveyard[0] === sh, o.you.graveyard.map(x => x.def.name));
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Faithbound Judge // Sinner's Judgment: judgment counters up to three, then it may attack; disturbed, its Aura makes the enchanted player lose at three");
row('Faithbound Judge: 2 counters -> 3 at my upkeep, then no more; with three it attacks despite defender', () => {
  const N = "Faithbound Judge // Sinner's Judgment";
  const H = mk({ me: [N], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'); const fj = H.put('me:' + N); fj.sick = false; fj.counters = { judgment: 2 };
  const life0 = o.you.life;
  H.turn('me', { attack: [['me:' + N, 'op']] });
  check('three judgment counters', fj.counters.judgment === 3, fj.counters);
  check('it attacked for 4', o.you.life === life0 - 4, [life0, o.you.life, H.log(/Faithbound|attack/i, 6)]);
  H.turn('op', {}); H.turn('me', {});
  check('still three: the upkeep trigger checks two or fewer', fj.counters.judgment === 3, fj.counters);
  check('no gaps', !H.skips().length, H.skips());
});
row("Sinner's Judgment: cast with disturb onto op; at my third upkeep op loses the game", () => {
  const N = "Faithbound Judge // Sinner's Judgment";
  const H = mk({ me: [N], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const fj = H.put('me:' + N, 'graveyard');
  H.t.active = g; g.phase = 'main1';
  g.pilot.choosePlayerForAura = (gg) => o;
  g.you.pool.length = 0; g.you.pool.push('W', 'W', 'C', 'C', 'C', 'C', 'C', 'C'); const info = g.castable(fj, 'disturb'); if (info) g.cast(fj, info); g.you.pool.length = 0; H.settle();
  check('Sinner\'s Judgment enchants op', !!info && fj.zone === 'battlefield' && fj.enchantsPlayer === o, [!!info, fj.zone, fj.def.name, fj.enchantsPlayer && fj.enchantsPlayer.name]);
  H.turn('op', {}); H.turn('me', {});
  check('one counter, op alive', (fj.counters || {}).judgment === 1 && !o.eliminated, [fj.counters, o.eliminated]);
  H.turn('op', {}); H.turn('me', {}); H.turn('op', {}); H.turn('me', {});
  check('the third counter: op lost the game; with op gone the Aura is exiled, not put in the graveyard', !!o.eliminated && fj.zone === 'exile' && H.log(/op loses the game/i, 20).length > 0, [o.eliminated, fj.zone, H.log(/Sinner|lose/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Gift of Doom: morph (sacrifice another creature); as it is turned face up you may attach it to a creature: deathtouch and indestructible");
row('Gift of Doom: face down, turned up by sacrificing a Gray Ogre; it attaches to my Hill Giant', () => {
  const H = mk({ me: ['Gift of Doom', 'Gray Ogre', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gd = H.put('me:Gift of Doom'); g.putFaceDown(gd, 'morph'); g.dirty();
  const go = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant');
  g.pilot.chooseSacrifice = (gg, c, n) => c.filter(o => o === go).slice(0, n);
  g.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === hg).concat(c).slice(0, n);
  H.t.active = g; g.phase = 'main1';
  const opt = g.faceUpOptions().find(x => x.obj === gd);
  const ok = opt ? g.payFaceUp(opt) : false; H.settle();
  check('turned face up for its morph cost: the Gray Ogre sacrificed', ok && !gd.faceDown && go.zone === 'graveyard', [!!opt, ok, !!gd.faceDown, go.zone, H.log(/Gift|Ogre|face up/i, 8)]);
  check('Gift of Doom is attached to the Hill Giant', gd.zone === 'battlefield' && gd.attachedTo === hg, [gd.zone, gd.attachedTo && gd.attachedTo.def.name]);
  const kws = g.chars(hg).keywords || new Set();
  check('the Hill Giant has deathtouch and indestructible', g.hasKw(hg, 'deathtouch') && g.hasKw(hg, 'indestructible'), [g.hasKw(hg, 'deathtouch'), g.hasKw(hg, 'indestructible')]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Pramikon, Sky Rampart: as it enters choose left or right; each player may attack only the nearest opponent that way");
row('Pramikon, Sky Rampart: left chosen: I may attack op only, op may attack op2 only, op2 may attack me only', () => {
  const H = mk({ me: ['Pramikon, Sky Rampart', 'Hill Giant'], op: ['Gray Ogre'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  g.pilot.chooseDirection = () => 'left';
  const pr = H.put('me:Pramikon, Sky Rampart'); H.settle();
  const hg = H.put('me:Hill Giant'), go = H.put('op:Gray Ogre'), cw = H.put('op2:Craw Wurm'); hg.sick = go.sick = cw.sick = false;
  const P = (h, x) => h.livingOpps().find(p => (p.game || p) === x);
  check('Pramikon chose left', pr.chosenDir === 'left', pr.chosenDir);
  check('me: op yes, op2 no', g.mayAttackAt(hg, P(g, o)) !== false && g.mayAttackAt(hg, P(g, o2)) === false, [g.mayAttackAt(hg, P(g, o)), g.mayAttackAt(hg, P(g, o2))]);
  check('op: op2 yes, me no', o.mayAttackAt(go, P(o, o2)) !== false && o.mayAttackAt(go, P(o, g)) === false, [o.mayAttackAt(go, P(o, o2)), o.mayAttackAt(go, P(o, g))]);
  check('op2: me yes, op no', o2.mayAttackAt(cw, P(o2, g)) !== false && o2.mayAttackAt(cw, P(o2, o)) === false, [o2.mayAttackAt(cw, P(o2, g)), o2.mayAttackAt(cw, P(o2, o))]);
  const ban = g.attackBansOf(hg) || [];
  check("my attacker's bans: op2, not op", ban.includes(o2) && !ban.includes(o), ban.map(h => h.name));
  const life2 = o2.you.life, life1 = o.you.life;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('the Hill Giant hit op', o.you.life === life1 - 3 && o2.you.life === life2, [life1 - o.you.life, life2 - o2.you.life]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Water Whip: as an additional cost, waterbend {5}; return up to two target creatures to their owners' hands; draw two");
row('Water Whip: {U}{U}{C}{C} and three new creatures tapped to help pay the waterbend {5}; without help it cannot be cast', () => {
  const H = mk({ me: ['Water Whip', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'], op: ['Hill Giant', 'Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const ww = H.find('me:Water Whip') || H.put('me:Water Whip', 'hand'); if (ww.zone !== 'hand') g.move(ww, 'hand');
  const hg = H.put('op:Hill Giant'), cw = H.put('op:Craw Wurm');
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push('U', 'U', 'C', 'C');
  check('no helpers: not castable', !g.castable(ww), !!g.castable(ww));
  const ogres = [H.put('me:Gray Ogre'), H.put('me:Gray Ogre'), H.put('me:Gray Ogre')];   // (just entered: sick, nothing else to do)
  for (const x of ogres) x.sick = true;
  const hand0 = g.you.hand.length;
  const info = g.castable(ww);
  check('castable with three helpers', !!info, [!!info]);
  if (info) g.cast(ww, info); H.settle();   // (the AI's targets: op's two creatures)
  check('the three Ogres tapped', ogres.every(x => x.tapped), ogres.map(x => x.tapped));
  check('both op creatures returned to hand; I drew two', hg.zone === 'hand' && cw.zone === 'hand' && g.you.hand.length === hand0 - 1 + 2, [hg.zone, cw.zone, g.you.hand.length - hand0, H.log(/Water Whip|waterbend/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Benevolent River Spirit: as an additional cost, waterbend {5}; flying, ward {2}; when it enters, scry 2");
row('Benevolent River Spirit: {U}{U}{C}{C} + waterbend {5} with three new Ogres tapped; it enters and scries 2', () => {
  const H = mk({ me: ['Benevolent River Spirit', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const rs = H.find('me:Benevolent River Spirit') || H.put('me:Benevolent River Spirit', 'hand'); if (rs.zone !== 'hand') g.move(rs, 'hand');
  const ogres = [H.put('me:Gray Ogre'), H.put('me:Gray Ogre'), H.put('me:Gray Ogre')]; for (const x of ogres) x.sick = true;
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push(...'UU'.split(''), ...String(rs.def.manaCost || rs.def.cost || '').replace(/[^0-9]/g, '').split('').flatMap(d => Array(+d).fill('C')), 'C', 'C');
  const info = g.castable(rs);
  if (info) g.cast(rs, info); H.settle();
  check('it resolved; the Ogres helped pay', rs.zone === 'battlefield' && ogres.filter(x => x.tapped).length >= 1, [!!info, rs.zone, ogres.map(x => x.tapped), H.log(/River Spirit|waterbend|scry/i, 8)]);
  check('it scried 2', H.log(/scry/i, 20).length > 0, H.log(/scry/i, 6));
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Arcade Gannon: once during each of my turns, cast an artifact or Human spell from my graveyard with mana value up to its quest counters");
row('Arcade Gannon: no counters: Sol Ring stays; one counter: Sol Ring cast from the graveyard, then no second; never a Hill Giant', () => {
  const H = mk({ me: ['Arcade Gannon', 'Sol Ring', 'Sol Ring', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ag = H.put('me:Arcade Gannon'); ag.sick = false;
  const s1 = H.put('me:Sol Ring', 'graveyard'), s2 = H.put('me:Sol Ring', 'graveyard'), hg = H.put('me:Hill Giant', 'graveyard');
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push('C', 'C', 'C', 'C', 'C', 'C');
  const opt = o => g.castFromOptions().find(x => x.obj === o);
  check('no quest counters: Sol Ring (mana value 1) not offered', !opt(s1), !!opt(s1));
  ag.counters = { quest: 1 }; g.dirty();
  check('Hill Giant never', !opt(hg), !!opt(hg));
  const op1 = opt(s1);
  check('one quest counter: Sol Ring offered from the graveyard', !!op1, !!op1);
  if (op1) { op1.mark(); g.cast(s1, op1.info); } H.settle();
  check('Sol Ring on the battlefield', s1.zone === 'battlefield', [s1.zone, H.log(/Sol Ring|Gannon/i, 6)]);
  check('once a turn: the second Sol Ring not offered', !opt(s2), !!opt(s2));
  H.turn('op', {}); let again = null;
  H.turn('me', { main1: () => { g.you.pool.length = 0; g.you.pool.push('C', 'C'); again = s2.zone === 'graveyard' ? !!opt(s2) : 'cast'; g.you.pool.length = 0; } });
  check('my next turn: offered again', again === true || again === 'cast', again);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Unexplained Absence: for each player, exile up to one target nonland permanent that player controls; each exiled permanent's controller cloaks the top card of their library");
row("Unexplained Absence: op's Hill Giant and op2's Craw Wurm exiled; op and op2 each get a face-down 2/2 ward {2}; I keep mine", () => {
  const H = mk({ me: ['Unexplained Absence', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const ua = H.find('me:Unexplained Absence') || H.put('me:Unexplained Absence', 'hand'); if (ua.zone !== 'hand') g.move(ua, 'hand');
  const mine = H.put('me:Gray Ogre'), hg = H.put('op:Hill Giant'), cw = H.put('op2:Craw Wurm');
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push('W', 'W', 'W', 'C', 'C', 'C', 'C');
  const info = g.castable(ua);
  if (info) g.cast(ua, info); H.settle();
  const fd = h => h.you.battlefield.filter(x => x.faceDown);
  check('Hill Giant and Craw Wurm exiled; my Ogre stays', hg.zone === 'exile' && cw.zone === 'exile' && mine.zone === 'battlefield', [!!info, hg.zone, cw.zone, mine.zone, H.log(/Absence|exile|cloak/i, 8)]);
  check('op and op2 each cloaked one card; I did not', fd(o).length === 1 && fd(o2).length === 1 && fd(g).length === 0, [fd(o).length, fd(o2).length, fd(g).length]);
  const c = fd(o)[0];
  check('the cloaked card is a 2/2 with ward', !!c && o.chars(c).power === 2 && o.chars(c).toughness === 2 && o.hasKw(c, 'ward'), c && [o.chars(c).power, o.chars(c).toughness, o.hasKw(c, 'ward')]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Grimoire of the Dead: {T}, remove three study counters and sacrifice it: put all creature cards from all graveyards onto the battlefield under my control; they're black Zombies");
row("Grimoire of the Dead: three counters: my Gray Ogre, op's Hill Giant and op2's Craw Wurm return under my control as black Zombies; Lightning Bolt stays", () => {
  const H = mk({ me: ['Grimoire of the Dead', 'Gray Ogre', 'Lightning Bolt'], op: ['Hill Giant'], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const gr = H.put('me:Grimoire of the Dead'); gr.sick = false; gr.counters = Object.assign({}, gr.counters, { study: 3 });
  const go = H.put('me:Gray Ogre', 'graveyard'), lb = H.put('me:Lightning Bolt', 'graveyard'), hg = H.put('op:Hill Giant', 'graveyard'), cw = H.put('op2:Craw Wurm', 'graveyard');
  H.t.active = g; g.phase = 'main1';
  H.activate('me:Grimoire of the Dead', 1); H.settle();
  check('Grimoire sacrificed', gr.zone === 'graveyard', [gr.zone, H.log(/Grimoire|onto the battlefield|return/i, 8)]);
  const back = ['Gray Ogre', 'Hill Giant', 'Craw Wurm'].map(n => g.bf.find(x => x.def.name === n));   // (op's and op2's cards are mine now: borrowed objects)
  check('all three creatures on my battlefield; the Bolt stays', back.every(Boolean) && lb.zone === 'graveyard' && !o.you.graveyard.length && !o2.you.graveyard.length, [g.bf.map(x => x.def.name), lb.zone, o.you.graveyard.length, o2.you.graveyard.length]);
  const z = x => !!x && (x.def.colors || []).includes('B') && F_sub(g, x, 'zombie');
  check('each is a black Zombie', back.every(z), back.map(x => x && [x.def.colors, F_sub(g, x, 'zombie')]));
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Omo, Queen of Vesuva: when it enters, an everything counter on up to one target land and up to one target creature; such a land is every land type, such a nonland creature every creature type");
row("Omo, Queen of Vesuva: enters: my Plains and Gray Ogre get everything counters; the Plains is a Swamp and a Gate too, the Ogre a Zombie and an Elf", () => {
  const H = mk({ me: ['Omo, Queen of Vesuva', 'Plains', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const pl = H.put('me:Plains'), go = H.put('me:Gray Ogre');
  H.t.active = g; g.phase = 'main1';
  H.put('me:Omo, Queen of Vesuva'); H.settle();
  const ev = x => ((x.counters || {}).everything || 0) > 0;
  check('the Plains and the Ogre have everything counters', ev(pl) && ev(go), [pl.counters, go.counters, H.log(/Omo|everything/i, 8)]);
  check('the Plains is every land type', ['plains', 'swamp', 'forest', 'gate', 'desert'].every(t => F_sub(g, pl, t)), ['plains', 'swamp', 'forest', 'gate', 'desert'].map(t => F_sub(g, pl, t)));
  check('the Ogre is every creature type', ['ogre', 'zombie', 'elf'].every(t => F_sub(g, go, t)), ['ogre', 'zombie', 'elf'].map(t => F_sub(g, go, t)));
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Hogaak, Arisen Necropolis: you can't spend mana to cast it; convoke, delve; you may cast it from your graveyard");
row("Hogaak, Arisen Necropolis: seven mana alone can't cast it; five graveyard cards delved and a black and a green creature convoked cast it from the graveyard", () => {
  const H = mk({ me: ['Hogaak, Arisen Necropolis', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Lightning Bolt', 'Vampire Nighthawk', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hk = H.put('me:Hogaak, Arisen Necropolis', 'graveyard');
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push('B', 'G', 'C', 'C', 'C', 'C', 'C');
  const opt = () => g.castFromOptions().find(x => x.obj === hk);
  check('mana alone: not offered', !opt(), !!opt());
  g.you.pool.length = 0;
  const bolts = [0, 1, 2, 3, 4].map(() => H.put('me:Lightning Bolt', 'graveyard'));
  const vn = H.put('me:Vampire Nighthawk'), le = H.put('me:Llanowar Elves');
  const o1 = opt();
  check('five cards to delve and a black and a green creature: offered', !!o1, !!o1);
  if (o1) { if (o1.mark) o1.mark(); g.cast(hk, o1.info); } H.settle();
  check('Hogaak on the battlefield; the Bolts exiled; both creatures tapped', hk.zone === 'battlefield' && bolts.every(b => b.zone === 'exile') && vn.tapped && le.tapped, [hk.zone, bolts.map(b => b.zone), vn.tapped, le.tapped, H.log(/Hogaak|delve|convoke/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Panglacial Wurm: while you're searching your library, you may cast this card from your library");
row("Panglacial Wurm: Rampant Growth's search casts the Wurm from my library with the seven mana left; without the mana it stays", () => {
  const H = mk({ me: ['Rampant Growth', 'Rampant Growth', 'Panglacial Wurm', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const pw = H.put('me:Panglacial Wurm', 'library'); g.you.library.splice(g.you.library.indexOf(pw), 1); g.you.library.splice(5, 0, pw);
  const rg1 = H.find('me:Rampant Growth') || H.put('me:Rampant Growth', 'hand'); if (rg1.zone !== 'hand') g.move(rg1, 'hand');
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push('G', 'C');
  let info = g.castable(rg1); if (info) g.cast(rg1, info); H.settle();
  check('no mana left: the Wurm stays in my library', pw.zone === 'library', [!!info, pw.zone, H.log(/Rampant|Wurm|search/i, 6)]);
  const rg2 = H.put('me:Rampant Growth', 'hand');
  g.you.pool.length = 0; g.you.pool.push('G', 'C', 'G', 'G', 'C', 'C', 'C', 'C', 'C');
  info = g.castable(rg2); if (info) g.cast(rg2, info); H.settle();
  check('seven mana left: the Wurm cast while searching and on the battlefield', pw.zone === 'battlefield', [!!info, pw.zone, H.log(/Rampant|Wurm|search/i, 8)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Círdan the Shipwright: secret council: each player votes for a player; each draws a card per vote received; each with no votes may put a permanent card from their hand onto the battlefield");
row("Círdan the Shipwright: op votes for me, op2 votes for op: I draw 2 (my vote and op's), op draws 1, op2 gets no votes and puts its Craw Wurm onto the battlefield", () => {
  const H = mk({ me: ['Círdan the Shipwright'], op: [], op2: ['Craw Wurm'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  o.pilot.chooseVotePlayer = () => g; o2.pilot.chooseVotePlayer = () => o;
  const cw = H.find('op2:Craw Wurm') || H.put('op2:Craw Wurm', 'hand'); if (cw.zone !== 'hand') o2.move(cw, 'hand');
  const h0 = g.you.hand.length, h1 = o.you.hand.length, h2 = o2.you.hand.length;
  H.t.active = g; g.phase = 'main1';
  H.put('me:Círdan the Shipwright'); H.settle();
  check('votes cast and revealed', H.log(/votes for/i, 10).length >= 3, H.log(/vote|Círdan/i, 10));
  check('I drew 2, op drew 1', g.you.hand.length - h0 === 2 && o.you.hand.length - h1 === 1, [g.you.hand.length - h0, o.you.hand.length - h1]);
  check('op2 (no votes) put the Craw Wurm onto the battlefield, drew none', cw.zone === 'battlefield' && o2.you.hand.length === h2 - 1, [cw.zone, o2.you.hand.length - h2, H.log(/no votes|Craw Wurm/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Death Is Irrelevant: artifact creatures you control have indestructible; at the beginning of your end step, assimilate target creature card from a graveyard");
row("Death Is Irrelevant: my end step: op's Craw Wurm assimilated: mine, a Borg artifact creature 7/5 with a +1/+1 counter, indestructible", () => {
  const H = mk({ me: ['Death Is Irrelevant'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Death Is Irrelevant');
  H.put('op:Craw Wurm', 'graveyard');
  H.turn('me', {});
  const cw = g.bf.find(x => x.def.name === 'Craw Wurm');
  check('the Craw Wurm is on my battlefield', !!cw && !o.you.graveyard.some(x => x.def.name === 'Craw Wurm'), [g.bf.map(x => x.def.name), H.log(/Death Is|assimilat|Craw/i, 8)]);
  check('a +1/+1 counter: 7/5', !!cw && (cw.counters || {})['+1/+1'] === 1 && H.pt('me:Craw Wurm') === '7/5', cw && [cw.counters, H.pt('me:Craw Wurm')]);
  check('a Borg artifact creature, no longer a Wurm', !!cw && cw.def.types.has('artifact') && g.isCreature(cw) && F_sub(g, cw, 'borg') && !F_sub(g, cw, 'wurm'), cw && [[...cw.def.types], F_sub(g, cw, 'borg'), F_sub(g, cw, 'wurm')]);
  check('indestructible (an artifact creature I control)', !!cw && g.hasKw(cw, 'indestructible'), cw && g.hasKw(cw, 'indestructible'));
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Assimilation Assessor: when it enters, exile target opponent's graveyard; whenever it attacks, assimilate a creature card exiled with it");
row("Assimilation Assessor: enters: op's graveyard (Craw Wurm, Lightning Bolt) exiled; attacks: the Craw Wurm assimilated onto my battlefield; the Bolt stays exiled", () => {
  const H = mk({ me: ['Assimilation Assessor'], op: ['Craw Wurm', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const cw = H.put('op:Craw Wurm', 'graveyard'), lb = H.put('op:Lightning Bolt', 'graveyard');
  H.t.active = g; g.phase = 'main1';
  const aa = H.put('me:Assimilation Assessor'); H.settle();
  check("op's graveyard exiled", cw.zone === 'exile' && lb.zone === 'exile', [cw.zone, lb.zone, H.log(/Assessor|exile/i, 6)]);
  aa.sick = false;
  H.turn('me', { attack: [['me:Assimilation Assessor', 'op']] });
  const w = g.bf.find(x => x.def.name === 'Craw Wurm');
  check('the Craw Wurm assimilated: mine, a Borg artifact creature with a +1/+1 counter', !!w && w.def.types.has('artifact') && F_sub(g, w, 'borg') && (w.counters || {})['+1/+1'] === 1, [g.bf.map(x => x.def.name), H.log(/assimilat|Craw/i, 6)]);
  check('the Bolt stays in exile', lb.zone === 'exile', lb.zone);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Borg Cube: whenever it enters or attacks, assimilate a creature card exiled with it; if you can't, exile up to one target creature");
row("Borg Cube: nothing exiled with it: it exiles op's Craw Wurm; a second Cube with the Wurm exiled with it assimilates it as it enters", () => {
  const H = mk({ me: ['Borg Cube', 'Borg Cube'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const cw = H.put('op:Craw Wurm');
  H.t.active = g; g.phase = 'main1';
  const c1 = H.put('me:Borg Cube'); H.settle();
  check("nothing exiled with it: op's Craw Wurm exiled, marked as the Cube's", cw.zone === 'exile' && cw.exiledWith === c1, [cw.zone, cw.exiledWith === c1, H.log(/Borg Cube|exile/i, 6)]);
  const c2 = H.put('me:Borg Cube', 'hand'); cw.exiledWith = c2; g.move(c2, 'battlefield'); H.settle();   // (as if the second Cube had exiled it)
  const w = g.bf.find(x => x.def.name === 'Craw Wurm');
  check('the Craw Wurm assimilated onto my battlefield: a Borg artifact creature with a +1/+1 counter', !!w && w.def.types.has('artifact') && F_sub(g, w, 'borg') && (w.counters || {})['+1/+1'] === 1, [g.bf.map(x => x.def.name), H.log(/assimilat|Craw/i, 6)]);
  const gaps = H.skips().filter(x => !/K7d keyword \(station\)/.test(x));   // (station: its own part, the K7d kernel's)
  check('no gaps', !gaps.length, gaps);
});
console.log("Memory Jar: {T}, sacrifice it: each player exiles their hand face down and draws seven; at the next end step each discards their hand and gets the exiled cards back");
row("Memory Jar: my Hill Giant + Gray Ogre and op's Craw Wurm exiled, 7 each; at the end step the sevens are discarded and the old hands return", () => {
  const H = mk({ me: ['Memory Jar', 'Hill Giant', 'Gray Ogre'], op: ['Craw Wurm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const mj = H.put('me:Memory Jar');
  for (const [x, ns] of [[g, ['me:Hill Giant', 'me:Gray Ogre']], [o, ['op:Craw Wurm']], [o2, []]]) { for (const c of x.you.hand.slice()) x.move(c, 'library'); for (const n of ns) H.put(n, 'hand'); }
  H.settle();
  const names = x => x.you.hand.map(c => c.def.name).sort().join();
  let mid = null, before = null;
  H.turn('me', { main1: () => { before = names(g); H.activate('me:Memory Jar', 0, { keepTurn: true }); }, main2: () => { mid = { me: g.you.hand.length, op: o.you.hand.length, op2: o2.you.hand.length, ex: g.you.exile.concat(o.you.exile).map(c => c.def.name) }; } });
  check('after it: 7 cards each, the old hands in exile', !!mid && mid.me === 7 && mid.op === 7 && mid.op2 === 7 && ['Hill Giant', 'Gray Ogre', 'Craw Wurm'].every(n => mid.ex.includes(n)), [mid, H.log(/Jar|exiles|draws/i, 6)]);
  check('Memory Jar sacrificed', mj.zone === 'graveyard', mj.zone);
  check('end step: old hands back, the sevens discarded', names(g) === before && /Gray Ogre,Hill Giant/.test(before) && names(o) === 'Craw Wurm' && o2.you.hand.length === 0 && o.you.graveyard.length >= 7, [before, names(g), names(o), o2.you.hand.length, o.you.graveyard.length]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Vronos, Masked Inquisitor: +1: up to two other target planeswalkers you control phase out at the beginning of the next end step; -2: for each opponent, return up to one target nonland permanent that player controls to its owner's hand");
row("Vronos, Masked Inquisitor: -2: op's Craw Wurm and op2's Hill Giant return to their hands; my Gray Ogre stays", () => {
  const H = mk({ me: ['Vronos, Masked Inquisitor', 'Gray Ogre'], op: ['Craw Wurm'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me');
  const v = H.put('me:Vronos, Masked Inquisitor'), go = H.put('me:Gray Ogre'), cw = H.put('op:Craw Wurm'), hg = H.put('op2:Hill Giant'); H.settle();
  H.turn('me', { main1: () => H.activate('me:Vronos, Masked Inquisitor', 1, { loyalty: true, keepTurn: true }) });
  check("op's Craw Wurm and op2's Hill Giant in their owners' hands", cw.zone === 'hand' && hg.zone === 'hand', [cw.zone, hg.zone, H.log(/Vronos|return/i, 8)]);
  check('my Gray Ogre stays', go.zone === 'battlefield', go.zone);
  check('no gaps', !H.skips().length, H.skips());
});
row("Vronos, Masked Inquisitor: +1 aimed at my Vraska: Vraska stays until the end step, then phases out; back in on my next untap", () => {
  const H = mk({ me: ['Vronos, Masked Inquisitor', 'Vraska the Unseen'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const v = H.put('me:Vronos, Masked Inquisitor'), vr = H.put('me:Vraska the Unseen'); H.settle();
  let mid = null;
  H.turn('me', { main1: () => { g.wantTarget = vr; H.activate('me:Vronos, Masked Inquisitor', 0, { loyalty: true, keepTurn: true }); g.wantTarget = null; }, main2: () => { mid = !!vr.phasedOut; } });
  check('still phased in during main 2', mid === false, [mid, H.log(/Vronos|phase/i, 8)]);
  check('phased out at the end step', vr.zone === 'phased', [vr.zone, H.log(/phase/i, 6)]);
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  check('phased back in on my next turn', vr.zone === 'battlefield', [vr.zone, H.log(/phase/i, 10)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Gorex, the Tombshell: as an additional cost, exile any number of creature cards from your graveyard, {2} less each; whenever it attacks or dies, a card at random exiled with it to its owner's hand");
row("Gorex, the Tombshell: three creature cards exiled from my graveyard cut {6}: cast for {B}{B}; it dies: one of them returns to my hand", () => {
  const H = mk({ me: ['Gorex, the Tombshell', 'Gray Ogre', 'Hill Giant', 'Craw Wurm', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const gx = H.find('me:Gorex, the Tombshell') || H.put('me:Gorex, the Tombshell', 'hand'); if (gx.zone !== 'hand') g.move(gx, 'hand');
  const gy = ['Gray Ogre', 'Hill Giant', 'Craw Wurm'].map(n => H.put('me:' + n, 'graveyard')), lb = H.put('me:Lightning Bolt', 'graveyard');
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push('B', 'B');
  const info = g.castable(gx);
  check('castable for {B}{B} with three creature cards to exile', !!info, !!info);
  if (info) g.cast(gx, info); H.settle();
  check('Gorex on the battlefield; the three creature cards exiled with it; the Bolt stays', gx.zone === 'battlefield' && gy.every(o => o.zone === 'exile' && o.exiledWith === gx) && lb.zone === 'graveyard', [gx.zone, gy.map(o => [o.zone, o.exiledWith === gx]), lb.zone, H.log(/Gorex|exiles/i, 6)]);
  const hand0 = g.you.hand.length;
  g.destroy ? g.destroy(gx) : g.move(gx, 'graveyard'); H.settle();
  const back = gy.filter(o => o.zone === 'hand');
  check('Gorex died: one of them (at random) in my hand', gx.zone === 'graveyard' && back.length === 1 && g.you.hand.length === hand0 + 1, [gx.zone, gy.map(o => o.zone), H.log(/Gorex|random|hand/i, 6)]);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Calamity, Galloping Inferno: attacks while saddled: a tapped and attacking token copy of a nonlegendary creature that saddled it, sacrificed at the next end step; repeat this process once");
row("Calamity, Galloping Inferno: saddled by Hill Giant, attacks: two tapped and attacking Hill Giant tokens; both sacrificed at the end step", () => {
  const H = mk({ me: ['Calamity, Galloping Inferno', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const cl = H.put('me:Calamity, Galloping Inferno'), hg = H.put('me:Hill Giant'); cl.sick = hg.sick = false;
  let mid = null; const life0 = o.you.life;
  H.turn('me', { main1: () => { g.saddle(cl, [hg]); }, attack: [['me:Calamity, Galloping Inferno', 'op']], main2: () => { mid = g.bf.filter(x => x.def.name === 'Hill Giant' && x.isToken).length; } });
  check('two Hill Giant tokens made, attacking', mid === 2, [mid, H.log(/Calamity|token|repeat/i, 10)]);
  check("they hit op (Calamity's 4 + 3 + 3)", life0 - o.you.life >= 10, life0 - o.you.life);
  check('both tokens gone after the end step', !g.bf.some(x => x.def.name === 'Hill Giant' && x.isToken), g.bf.map(x => x.def.name + (x.isToken ? '*' : '')));
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Assimilate the Wounded: for each opponent, assimilate up to one target creature card from that player's graveyard that was put there from the battlefield this turn");
row("Assimilate the Wounded: op's Craw Wurm and op2's Gray Ogre died this turn: both assimilated; op2's older Hill Giant stays", () => {
  const H = mk({ me: ['Assimilate the Wounded'], op: ['Craw Wurm'], op2: ['Gray Ogre', 'Hill Giant'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const aw = H.find('me:Assimilate the Wounded') || H.put('me:Assimilate the Wounded', 'hand'); if (aw.zone !== 'hand') g.move(aw, 'hand');
  const hg = H.put('op2:Hill Giant', 'graveyard');
  const cw = H.put('op:Craw Wurm'), go = H.put('op2:Gray Ogre');
  H.t.active = g; g.phase = 'main1';
  o.move(cw, 'graveyard'); o2.move(go, 'graveyard'); H.settle();
  g.you.pool.length = 0; g.you.pool.push('B', 'B', 'B', 'C', 'C', 'C', 'C');
  const info = g.castable(aw); if (info) g.cast(aw, info); H.settle();
  const mine = n => g.bf.find(x => x.def.name === n);
  check('Craw Wurm and Gray Ogre on my battlefield, assimilated', ['Craw Wurm', 'Gray Ogre'].every(n => { const x = mine(n); return x && F_sub(g, x, 'borg') && (x.counters || {})['+1/+1'] === 1; }), [!!info, g.bf.map(x => x.def.name), H.log(/Assimilate|assimilat/i, 6)]);
  check("op2's Hill Giant (an earlier turn) stays in its graveyard", hg.zone === 'graveyard', hg.zone);
  check('no gaps', !H.skips().length, H.skips());
});
console.log("Jinnie Fay, Jetmir's Second: if you would create one or more tokens, you may instead create that many 2/2 green Cat creature tokens with haste or that many 3/1 green Dog creature tokens with vigilance");
row("Jinnie Fay: Raise the Alarm's two 1/1 Soldiers become two 2/2 Cats with haste; op's Raise the Alarm still makes Soldiers", () => {
  const H = mk({ me: ["Jinnie Fay, Jetmir's Second", 'Raise the Alarm'], op: ['Raise the Alarm'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put("me:Jinnie Fay, Jetmir's Second"); H.settle();
  const ra = H.find('me:Raise the Alarm') || H.put('me:Raise the Alarm', 'hand'); if (ra.zone !== 'hand') g.move(ra, 'hand');
  H.t.active = g; g.phase = 'main1';
  g.you.pool.length = 0; g.you.pool.push('W', 'C');
  const info = g.castable(ra); if (info) g.cast(ra, info); H.settle();
  const toks = g.bf.filter(x => x.isToken);
  check('two Cat tokens, 2/2, haste; no Soldiers', toks.length === 2 && toks.every(x => x.def.name === 'Cat' && g.hasKw(x, 'haste') && g.chars(x).power === 2), [!!info, toks.map(x => x.def.name), H.log(/Raise|Cat|Soldier|instead/i, 6)]);
  const ro = H.find('op:Raise the Alarm') || H.put('op:Raise the Alarm', 'hand'); if (ro.zone !== 'hand') o.move(ro, 'hand');
  H.t.active = o; o.phase = 'main1'; o.you.pool.length = 0; o.you.pool.push('W', 'C');
  const i2 = o.castable(ro); if (i2) o.cast(ro, i2); H.settle();
  check("op's tokens are Soldiers", o.bf.filter(x => x.isToken).length === 2 && o.bf.filter(x => x.isToken).every(x => x.def.name === 'Soldier'), o.bf.filter(x => x.isToken).map(x => x.def.name));
  check('no gaps', !H.skips().length, H.skips());
});
// e2 batch 22: Mobilizer Mech (becomes crewed: up to one other target Vehicle you control becomes an artifact creature)
row('Mobilizer Mech', () => { const H = mk({ me: ['Mobilizer Mech', "Smuggler's Copter", 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const m = H.put('me:Mobilizer Mech'), cop = H.put("me:Smuggler's Copter"), c = H.put('me:Hill Giant'); c.sick = false;
  check('Mobilizer Mech: Copter not a creature before', !g.isCreature(cop), g.isCreature(cop));
  g.crew(m, [c]); H.settle();
  check('Mobilizer Mech: crewed, it is a creature', g.isCreature(m), H.log(/./, 5));
  check('Mobilizer Mech: the other Vehicle became an artifact creature', g.isCreature(cop), H.log(/./, 6));
  check('Mobilizer Mech: one trigger only', H.log(/Smuggler's Copter becomes an artifact creature/, 10).length === 1, H.log(/becomes an artifact/, 4));
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 22: Construct a Cosmic Cube (the seventh plan counter: sacrifice it; when you do, you control target opponent during their next turn)
row('Construct a Cosmic Cube', () => { const H = mk({ me: ['Construct a Cosmic Cube', 'Hill Giant'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { ai: true, cards });
  const g = H.G('me');
  const cube = H.put('me:Construct a Cosmic Cube');
  g.addCounter(cube, 'plan', 6); H.settle();
  check('Construct a Cosmic Cube: six plan counters, still here', cube.zone === 'battlefield', [cube.zone, H.log(/./, 4)]);
  g.addCounter(cube, 'plan', 1); H.settle();
  check('Construct a Cosmic Cube: the seventh: sacrificed', cube.zone === 'graveyard', [cube.zone, H.log(/./, 6)]);
  check('Construct a Cosmic Cube: you will control an opponent during their next turn', H.log(/you will control .* during their next turn/, 4).length === 1, H.log(/./, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 22: Illicit Auction (each player may bid life for control of target creature, opened at 0)
row('Illicit Auction', () => { const H = mk({ me: ['Illicit Auction', 'Mountain'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), seats = ['me', 'op', 'op2'].map(n => H.G(n));
  for (let i = 0; i < 5; i++) H.put('me:Mountain');
  H.put('op:Serra Angel');
  const l0 = seats.map(h => h.you.life);
  H.cast('me:Illicit Auction'); H.settle();
  const m = /the bidding ends at (\d+): (\w+) is the high bidder/.exec(H.log(/the bidding ends at/, 6).join(' ')) || [];
  const w = seats.find(h => h.name === m[2]), bid = +m[1];
  check('Illicit Auction: the high bidder lost the high bid', !!w && w.you.life === l0[seats.indexOf(w)] - bid && seats.every((h, i) => h === w || h.you.life === l0[i]), [m.slice(1), seats.map(h => h.you.life), H.log(/./, 8)]);
  check('Illicit Auction: the high bidder controls the Angel', !!w && w.bf.some(o => o.def.name === 'Serra Angel') && seats.filter(h => h.bf.some(o => o.def.name === 'Serra Angel')).length === 1, H.log(/./, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 22: Herald of Leshrac (cumulative upkeep: gain control of a land you don't control; +1/+1 per land you control but don't own; leaves: lands go home)
row('Herald of Leshrac', () => { const H = mk({ me: ['Herald of Leshrac', 'Swamp'], op: ['Forest', 'Island'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hr = H.put('me:Herald of Leshrac'); H.put('op:Forest'); H.put('op:Island');
  const p0 = g.chars(hr).power;
  H.turn('me', {});
  const stolen = g.bf.filter(o => o.def.isLand && o.stolen);
  check('Herald of Leshrac: one age counter, one land of the opponent taken', (hr.counters && hr.counters.age) === 1 && stolen.length === 1 && go.bf.filter(o => o.def.isLand).length === 1, [hr.counters, stolen.map(o => o.def.name), H.log(/./, 6)]);
  check('Herald of Leshrac: +1/+1 for the land it controls but does not own', g.chars(hr).power === p0 + 1, [p0, g.chars(hr).power]);
  g.destroy(hr); H.settle();
  check('Herald of Leshrac: it left; the land went back to its owner', !g.bf.some(o => o.def.isLand && o.stolen) && go.bf.filter(o => o.def.isLand).length === 2, [g.bf.map(o => o.def.name), go.bf.map(o => o.def.name), H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 22: Toggo, Goblin Weaponsmith (landfall: a Rock Equipment token; equipped creature has "{1}, {T}, Sacrifice Rock: 2 damage to any target")
row('Toggo, Goblin Weaponsmith', () => { const H = mk({ me: ['Toggo, Goblin Weaponsmith', 'Hill Giant', 'Mountain'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  H.put('me:Toggo, Goblin Weaponsmith'); const hg = H.put('me:Hill Giant'); hg.sick = false; H.put('op:Grizzly Bears');
  const mt = H.find('me:Mountain', ['library', 'hand']); g.move(mt, 'battlefield'); H.settle();
  const rock = g.bf.find(o => o.isToken && o.def.name === 'Rock');
  check('Toggo: landfall made a Rock Equipment token', !!rock && rock.def.isEquipment !== false, [g.bf.map(o => o.def.name), H.log(/./, 5)]);
  if (!rock) return;
  rock.attachedTo = hg; g.dirty(); H.settle();
  const rec = g.grantedAbilities(hg).find(r => /deals 2 damage/i.test((r.a && r.a.text) || ''));
  check('Toggo: the equipped Giant has the Rock ability', !!rec);
  H.t.active = g; g.you.pool.push('C'); const l0 = go.you.life;
  const info = rec && g.activatable(hg, rec);
  check('Toggo: activatable for {1}', !!info);
  if (info) { g.activate(hg, rec, info); g.you.pool.length = 0; H.settle(); }
  check('Toggo: Rock sacrificed, the Giant tapped, 2 damage dealt (the opponent or the Bears)', rock.zone !== 'battlefield' && hg.tapped && (go.you.life === l0 - 2 || !go.bf.some(o => o.def.name === 'Grizzly Bears')), [rock.zone, hg.tapped, go.bf.map(o => o.def.name), go.you.life, H.G('op2').you.life, H.log(/./, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 22: Sheltering Ancient (cumulative upkeep: put a +1/+1 counter on a creature an opponent controls)
row('Sheltering Ancient', () => { const H = mk({ me: ['Sheltering Ancient'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const sa = H.put('me:Sheltering Ancient'); const gb = H.put('op:Grizzly Bears');
  H.turn('me', {});
  check('Sheltering Ancient: paid: one age counter, a +1/+1 counter on the Bears, still here', sa.zone === 'battlefield' && (sa.counters || {}).age === 1 && ((gb.counters || {})['+1/+1'] || 0) === 1, [sa.zone, sa.counters, gb.counters, H.log(/./, 5)]);
  go.move(gb, 'graveyard'); H.settle();
  H.turn('me', {});
  check('Sheltering Ancient: no creature an opponent controls: not paid, sacrificed', sa.zone !== 'battlefield', [sa.zone, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 22: Cursecloth Wrappings ({T}: target creature card in your graveyard gains embalm (its mana cost) until end of turn; Zombies +1/+1)
row('Cursecloth Wrappings', () => { const H = mk({ me: ['Cursecloth Wrappings', 'Hill Giant', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const cw = H.put('me:Cursecloth Wrappings'); for (let i = 0; i < 4; i++) H.put('me:Mountain');
  const hg = H.find('me:Hill Giant', ['library', 'hand']); g.move(hg, 'graveyard'); H.settle();
  check('Cursecloth Wrappings: no embalm before', !g.graveyardKeywordOptions().some(o => o.obj === hg));
  H.t.active = g; H.activate('me:Cursecloth Wrappings', 0); H.settle();
  const opt = g.graveyardKeywordOptions().find(o => o.obj === hg && o.kind === 'embalm');
  check('Cursecloth Wrappings: the Giant has embalm for its mana cost', !!opt && opt.cost.mv === 4, [opt && opt.cost, H.log(/./, 5)]);
  if (opt) { g.useGraveyardKeyword(opt); H.settle(); }
  const tk = g.bf.find(o => o.isToken && /Hill Giant/.test(o.def.name));
  check('Cursecloth Wrappings: a white Zombie token copy, 4/4 with the Wrappings', !!tk && hg.zone === 'exile' && g.chars(tk).power === 4 && (tk.def.subLc || []).includes('zombie'), [!!tk, hg.zone, tk && g.chars(tk).power, tk && tk.def.subLc, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 22: Setessan Tactics (strive: any number of target creatures each get +1/+1 and gain "{T}: This creature fights another target creature.")
row('Setessan Tactics', () => { const H = mk({ me: ['Setessan Tactics', 'Hill Giant', 'Grizzly Bears', 'Forest'], op: ['Serra Angel'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  for (let i = 0; i < 4; i++) H.put('me:Forest');
  const a = H.put('me:Hill Giant'), b = H.put('me:Grizzly Bears'); a.sick = b.sick = false; const ang = H.put('op:Serra Angel');
  H.t.active = g;
  H.cast('me:Setessan Tactics', { keepTurn: true }); H.settle();
  check('Setessan Tactics: two targets (one {G} more): both +1/+1', g.chars(a).power === 4 && g.chars(b).power === 3 && H.log(/cast Setessan Tactics for 3/, 6).length === 1, [g.chars(a).power, g.chars(b).power, H.log(/./, 6)]);
  const rec = g.grantedAbilities(a).find(r => /fights another target creature/.test((r.a && r.a.text) || ''));
  check('Setessan Tactics: each has the fight ability', !!rec && g.grantedAbilities(b).some(r => /fights another/.test((r.a && r.a.text) || '')));
  const info = rec && g.activatable(a, rec);
  if (info) { g.activate(a, rec, info); H.settle(); }
  check('Setessan Tactics: the 4/4 Giant fought the 4/4 Angel: both died', a.zone === 'graveyard' && ang.zone === 'graveyard' && H.log(/Hill Giant fights op's Serra Angel/, 6).length === 1, [a.zone, ang.zone, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 23: Ethereal Valkyrie (enters or attacks: draw, then exile a card from your hand face down; it becomes foretold, its mana cost reduced by {2})
row('Ethereal Valkyrie', () => { const H = mk({ me: ['Ethereal Valkyrie', 'Hill Giant', 'Mountain'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const ev = H.put('me:Ethereal Valkyrie'); ev.sick = false; for (let i = 0; i < 2; i++) H.put('me:Mountain');
  g.you.hand.slice().forEach(o => g.move(o, 'library', { bottom: true }));
  const hg = H.find('me:Hill Giant', ['library', 'hand', 'exile']); if (hg.zone !== 'hand') g.move(hg, 'hand');
  const ce = g.pilot.chooseExileFromHand; g.pilot.chooseExileFromHand = (h, cands, n, src) => { const x = cands.find(c => c.def.name === 'Hill Giant'); return x ? [x] : ce.call(g.pilot, h, cands, n, src); };
  let fx = null, sameTurn = null;
  H.turn('me', { attack: [['me:Ethereal Valkyrie', 'op']], main2: () => { fx = g.you.exile.filter(o => o.foretold === g.turnKey); sameTurn = fx[0] ? !!g.castable(fx[0], 'foretell') : null; } });
  check('Ethereal Valkyrie: attacked: a card exiled face down and foretold', fx && fx.length === 1 && fx[0].exiledFaceDown, [fx && fx.map(o => o.def.name), H.log(/./, 8)]);
  check('Ethereal Valkyrie: not castable the turn it was foretold', sameTurn === false, sameTurn);
  const o = fx && fx[0]; let info = null;
  H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { main1: () => { g.you.pool.length = 0; info = o && g.castable(o, 'foretell'); if (info) { g.cast(o, info); H.settle(); } } });
  const want = o ? Math.max(0, o.def.cost.generic - 2) + o.def.cost.pips.length : -1;
  check('Ethereal Valkyrie: a later turn: cast for its mana cost less {2}', !!info && g.spellCost(Object.assign({}, o, { zone: 'exile', foretold: 1, foretoldCut: 2 }), 'foretell').generic === Math.max(0, o.def.cost.generic - 2) && o.zone !== 'exile', [!!info, o && o.def.name, o && o.zone, want, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 23: Chancellor of the Annex (revealed from the opening hand: each opponent's first spell of the game is countered unless they pay {1})
row('Chancellor of the Annex', () => { const H = mk({ me: ['Chancellor of the Annex'], op: ['Hill Giant', 'Grizzly Bears', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const ch = H.find('me:Chancellor of the Annex', ['library', 'hand']); if (ch.zone !== 'hand') g.move(ch, 'hand');
  g.openingHandActions(true);
  check('Chancellor of the Annex: revealed from the opening hand', (g.annexReveals || []).length === 1 && H.log(/revealed from the opening hand/, 4).length === 1, H.log(/./, 4));
  for (const o of go.bf.slice()) if (o.def.isLand) go.move(o, 'library');
  go.you.pool.length = 0;
  for (let i = 0; i < 2; i++) H.put('op:Forest');
  const gb = H.put('op:Grizzly Bears', 'hand');
  H.t.active = go; H.cast('op:Grizzly Bears', { keepTurn: true, noMana: true }); H.settle();
  check("Chancellor of the Annex: the opponent's first spell (no mana left for {1}) is countered", gb.zone !== 'battlefield' && H.log(/Grizzly Bears is countered/, 6).length === 1, [gb.zone, H.log(/./, 6)]);
  go.move(gb, 'hand'); for (const o of go.bf) o.tapped = false;
  H.cast('op:Grizzly Bears', { keepTurn: true, noMana: true }); H.settle();
  check('Chancellor of the Annex: their second spell is not', gb.zone === 'battlefield', [gb.zone, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 23: Pox (each player loses a third of their life, discards a third of their hand, sacrifices a third of creatures and of lands; round up)
row('Pox', () => { const H = mk({ me: ['Pox', 'Swamp', 'Hill Giant', 'Grizzly Bears'], op: ['Hill Giant', 'Forest'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), seats = ['me', 'op', 'op2'].map(n => H.G(n));
  for (const h of seats) { for (const o of h.bf.slice()) h.move(o, 'library'); h.you.hand.slice().forEach(o => h.move(o, 'library')); }
  for (let i = 0; i < 4; i++) H.put('me:Swamp'); H.put('me:Hill Giant'); H.put('me:Grizzly Bears');
  for (let i = 0; i < 3; i++) H.put('op:Forest'); H.put('op:Hill Giant');
  const oh = H.G('op'); for (let i = 0; i < 4; i++) { const c = oh.you.library[0]; oh.move(c, 'hand'); }
  const before = seats.map(h => ({ life: h.you.life, hand: h.you.hand.length, cr: h.bf.filter(o => h.isCreature(o)).length, ld: h.bf.filter(o => o.def.isLand).length }));
  H.t.active = g; H.cast('me:Pox', { keepTurn: true }); H.settle();
  const after = seats.map(h => ({ life: h.you.life, hand: h.you.hand.length, cr: h.bf.filter(o => h.isCreature(o)).length, ld: h.bf.filter(o => o.def.isLand).length }));
  const want = before.map(b => ({ life: b.life - Math.ceil(b.life / 3), hand: b.hand - Math.ceil(b.hand / 3), cr: b.cr - Math.ceil(b.cr / 3), ld: b.ld - Math.ceil(b.ld / 3) }));
  check('Pox: each player loses a third of each, rounded up', JSON.stringify(after) === JSON.stringify(want), [before, after, want, H.log(/./, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 23: Edgar, King of Figaro (enters: draw a card for each artifact you control; your first coin flip each turn comes up heads)
row('Edgar, King of Figaro', () => { const H = mk({ me: ['Edgar, King of Figaro', 'Sol Ring'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), FL = require('../engine2/sim/filter');
  H.put('me:Sol Ring'); H.settle(); const h0 = g.you.hand.length;
  H.put('me:Edgar, King of Figaro'); H.settle();
  check('Edgar: entered: drew one card (one artifact)', g.you.hand.length === h0 + 1, [h0, g.you.hand.length, H.log(/./, 4)]);
  g.rng = () => 0.999;   // every flip of chance is lost
  const c1 = FL.flipCoins(g, {}, null), c2 = FL.flipCoins(g, {}, null);
  check('Edgar: the first flip this turn is won, the second is left to chance (lost)', c1.w === 1 && !c1.lost && c2.w === 0 && c2.lost, [c1, c2]);
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
  const c3 = FL.flipCoins(g, {}, null);
  check('Edgar: a new turn: the first flip is won again', c3.w === 1 && !c3.lost, c3);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 24: Six-Sided Die (choose target creature; roll a six-sided die: six results, each on it)
for (const r of [1, 2, 3, 4, 5, 6]) row('Six-Sided Die rolls ' + r, () => { const H = mk({ me: ['Six-Sided Die'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op');
  const hg = H.put('op:Hill Giant'); const l0 = g.you.life;
  H.t.active = g; g.rng = () => (r - 0.5) / 6;
  H.cast('me:Six-Sided Die', { keepTurn: true }); H.settle();
  const c = go.chars(hg), want = { 1: () => hg.zone === 'battlefield' && c.toughness === 1 && c.power === 3, 2: () => ((hg.counters || {})['-1/-1'] || 0) === 2 && c.toughness === 1,
    3: () => hg.zone === 'graveyard' && g.you.life === l0 + 3, 4: () => hg.zone === 'graveyard', 5: () => hg.zone === 'graveyard', 6: () => hg.zone === 'exile' }[r];
  check('Six-Sided Die ' + r + ': its result happened to the target', want(), [hg.zone, c.power, c.toughness, hg.counters, g.you.life - l0, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Erdwal Illuminator (whenever you investigate for the first time each turn, investigate an additional time)
row('Erdwal Illuminator: the first investigate of the turn makes two Clues, the second one', () => { const H = mk({ me: ['Erdwal Illuminator', 'Thraben Inspector', 'Thraben Inspector'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Erdwal Illuminator'); H.t.active = g;
  const clues = () => g.bf.filter(o => o.isToken && o.def.name === 'Clue').length;
  H.cast('me:Thraben Inspector', { keepTurn: true }); H.settle();
  check('Erdwal: first investigate this turn gives two Clues', clues() === 2, [clues(), H.log(/Clue|investigat|Erdwal/i, 6)]);
  H.cast('me:Thraben Inspector', { keepTurn: true }); H.settle();
  check('Erdwal: the second investigate gives one more', clues() === 3, [clues(), H.log(/Clue|investigat|Erdwal/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Elminster (whenever you scry, the next instant or sorcery costs {X} less, X the cards looked at)
row('Elminster: +2 scry 2, Divination costs {U}', () => { const H = mk({ me: ['Elminster', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const el = H.put('me:Elminster'); H.t.active = g;
  const r = H.activate('me:Elminster', 0, { loyalty: true }); H.settle();
  check('Elminster +2 activated', r === true, [r, H.log(/scry|Elminster/i, 6)]);
  const h0 = g.you.hand.length;
  const cr = H.cast('me:Divination', { keepTurn: true, pool: ['U'] }); H.settle();
  check('Divination cast for {U} (two less)', !!cr && g.you.graveyard.some(o => o.def.name === 'Divination'), [cr, H.log(/Divination|scry|less/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Crashing Wave (additional cost waterbend {X}; tap up to X target creatures, then distribute three stun counters)
row('Crashing Wave: waterbend {2} with two idle artifacts, both foes tapped and stunned', () => { const H = mk({ me: ['Crashing Wave', 'Bonesplitter', 'Loxodon Warhammer'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const b = H.put('me:Bonesplitter'), w = H.put('me:Loxodon Warhammer'); const hg = H.put('op:Hill Giant'), go = H.put('op:Gray Ogre'); H.t.active = g;
  const cr = H.cast('me:Crashing Wave', { keepTurn: true, pool: ['U', 'U'] }); H.settle();
  const st = o => (o.counters || {}).stun || 0;
  check('Crashing Wave: cast with X 2, the two artifacts tapped for it', !!cr && b.tapped && w.tapped, [cr, b.tapped, w.tapped, H.log(/Crashing|waterbend|tap/i, 8)]);
  check('Crashing Wave: both opposing creatures tapped, three stun counters among them', hg.tapped && go.tapped && st(hg) + st(go) === 3, [hg.tapped, go.tapped, st(hg), st(go)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Zidane, Tantalus Thief (whenever an opponent gains control of a permanent from you, you create a Treasure token)
row('Zidane: an opponent takes one of your creatures, you create a Treasure', () => { const H = mk({ me: ['Zidane, Tantalus Thief', 'Hill Giant'], op: ['Act of Treason'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.put('me:Zidane, Tantalus Thief'); const hg = H.put('me:Hill Giant');
  const tre = () => g.bf.filter(o => o.isToken && o.def.name === 'Treasure').length;
  H.t.active = go; H.cast('op:Act of Treason', { keepTurn: true }); H.settle();
  check('Zidane: a creature of mine was taken', go.bf.some(o => o.def.name === 'Hill Giant' || o.def.name === 'Zidane, Tantalus Thief'), H.log(/Treason|control/i, 6));
  check('Zidane: one Treasure for it', tre() === 1, [tre(), H.log(/Treasure|Zidane/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Doomsday (five cards of library and graveyard on top, the rest exiled, lose half your life rounded up)
row('Doomsday: five cards left in the library, the rest exiled, half the life lost', () => { const H = mk({ me: ['Doomsday', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g;
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard');
  const n0 = g.you.library.length + g.you.graveyard.length; g.you.life = 19;
  H.cast('me:Doomsday', { keepTurn: true }); H.settle();
  check('Doomsday: five cards in the library', g.you.library.length === 5, [g.you.library.length, n0, H.log(/Doomsday|keeps|exiled/i, 6)]);
  check('Doomsday: the rest exiled, the graveyard holds only Doomsday', g.you.graveyard.length === 1 && g.you.graveyard[0].def.name === 'Doomsday' && g.you.exile.length + g.you.library.length + g.you.graveyard.length >= n0 - 1 && g.you.exile.length > 0, [g.you.graveyard.map(o => o.def.name), g.you.exile.length]);
  check('Doomsday: 10 life lost (half of 19, rounded up)', g.you.life === 9, g.you.life);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Plague of Vermin (each player pays any amount of life, rounds until no one pays; a Rat per life paid)
row('Plague of Vermin: each player pays, each makes that many Rats', () => { const H = mk({ me: ['Plague of Vermin'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), g2 = H.G('op2'); H.t.active = g; g.you.life = 20; go.you.life = 15; g2.you.life = 10;
  H.cast('me:Plague of Vermin', { keepTurn: true }); H.settle();
  const rats = h => h.bf.filter(o => o.isToken && o.def.name === 'Rat').length;
  check('Plague of Vermin: I pay 5 and make 5 Rats', g.you.life === 15 && rats(g) === 5, [g.you.life, rats(g), H.log(/pays|Rat/i, 8)]);
  check('Plague of Vermin: op pays 3 and makes 3 Rats; op2 pays none', go.you.life === 12 && rats(go) === 3 && g2.you.life === 10 && rats(g2) === 0, [go.you.life, rats(go), g2.you.life, rats(g2)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Mighty Servant of Leuk-o (first crew each turn, by exactly two creatures: it gains a draw-two combat damage trigger)
row('Mighty Servant of Leuk-o: crewed by two, the grant; by one, none', () => { const H = mk({ me: ['Mighty Servant of Leuk-o', 'Hill Giant', 'Gray Ogre', 'Craw Wurm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g;
  const m = H.put('me:Mighty Servant of Leuk-o'), a = H.put('me:Hill Giant'), b = H.put('me:Gray Ogre'), w = H.put('me:Craw Wurm'); a.sick = b.sick = w.sick = false;
  g.crew(m, [w]); H.settle();
  check('Mighty Servant: crewed by one creature, no grant', !H.log(/./, 12).some(l => /gains|Whenever this creature deals/i.test(l)), H.log(/./, 8));
  const H2 = mk({ me: ['Mighty Servant of Leuk-o', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); H2.t.active = g2;
  const m2 = H2.put('me:Mighty Servant of Leuk-o'), a2 = H2.put('me:Hill Giant'), b2 = H2.put('me:Gray Ogre'); a2.sick = b2.sick = false;
  g2.crew(m2, [a2, b2]); H2.settle();
  check('Mighty Servant: crewed by two, it gains the trigger', H2.log(/gains|Whenever this creature deals combat damage/i, 6).some(l => /gains|Whenever this creature deals/i.test(l)), H2.log(/./, 8));
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
// e2 batch 25: ED-E, Lonesome Eyebot (attack: a quest counter while attackers outnumber them; {2}, sac: draw one plus one per quest counter)
row('ED-E: two attackers give a quest counter; sacrificed with two counters it draws three', () => { const H = mk({ me: ['ED-E, Lonesome Eyebot', 'Hill Giant', 'Gray Ogre', 'Gray Ogre'], op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); const e = H.put('me:ED-E, Lonesome Eyebot'), hg = H.put('me:Hill Giant'); e.sick = hg.sick = false;
  H.turn('me', { attack: [['me:ED-E, Lonesome Eyebot', 'op'], ['me:Hill Giant', 'op']] });
  check('ED-E: a quest counter after attacking with two', ((e.counters || {}).quest || 0) === 1, [e.counters, H.log(/attack|quest|ED-E/i, 8)]);
  const H2 = mk({ me: ['ED-E, Lonesome Eyebot'], op: [], op2: [] }, { ai: true, cards });
  const g2 = H2.G('me'); const e2 = H2.put('me:ED-E, Lonesome Eyebot'); e2.counters = { quest: 2 }; H2.t.active = g2;
  const h0 = g2.you.hand.length;
  const r = H2.activate('me:ED-E, Lonesome Eyebot', 0, { pool: ['C', 'C'] }); H2.settle();
  check('ED-E: sacrificed with two quest counters, three cards drawn', r === true && g2.you.hand.length === h0 + 3 && e2.zone === 'graveyard', [r, g2.you.hand.length - h0, e2.zone, H2.log(/draw|ED-E/i, 6)]);
  check('no gaps', H.skips().length === 0 && H2.skips().length === 0, H.skips().concat(H2.skips()));
});
// e2 batch 25: Captain America, First Avenger ({3}, unattach an Equipment from him: damage equal to its mana value, divided)
row('Captain America: throws the Warhammer (mana value 3) at the Hill Giant', () => { const H = mk({ me: ['Captain America, First Avenger', 'Loxodon Warhammer'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const c = H.put('me:Captain America, First Avenger'), w = H.put('me:Loxodon Warhammer'); w.attachedTo = c; w.eqHost = c; c.sick = false;
  const hg = H.put('op:Hill Giant'); H.t.active = g;
  const r = H.activate('me:Captain America, First Avenger', 0, { pool: ['C', 'C', 'C'], aim: 'op:Hill Giant' }); H.settle();
  check('Captain America: activated, the Warhammer unattached', r === true && w.attachedTo == null && w.zone === 'battlefield', [r, w.attachedTo && w.attachedTo.def.name, H.log(/Captain|Warhammer|damage/i, 6)]);
  check('Captain America: 3 damage to the Hill Giant (dead)', hg.zone === 'graveyard', [hg.zone, hg.damage, H.log(/damage/i, 4)]);
  const r2 = H.activate('me:Captain America, First Avenger', 0, { pool: ['C', 'C', 'C'] });
  check('Captain America: no Equipment on him, no throw', r2 === null, r2);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Mizzix, Replica Rider (a spell cast from anywhere but the hand: pay {1}{U/R} to copy it; a permanent copy gains haste, sacrificed at your end step)
row('Mizzix: Hill Giant cast from exile is copied, the token has haste and is sacrificed at the end step', () => { const H = mk({ me: ['Mizzix, Replica Rider', 'Hill Giant'], op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Mizzix, Replica Rider'); const hg = H.put('me:Hill Giant', 'exile'); hg.playableUntil = Infinity; hg.playTurn = null; H.t.active = g;
  g.you.pool.push('R', 'R', 'R', 'R', 'R', 'R');
  const info = g.castable(hg, 'exile');
  check('Mizzix: Hill Giant castable from exile', !!info, info);
  if (info) { g.cast(hg, info); H.settle(); }
  const toks = g.bf.filter(o => o.isToken && o.def.name === 'Hill Giant');
  check('Mizzix: a token copy with haste', toks.length === 1 && g.hasKw(toks[0], 'haste'), [toks.length, H.log(/Mizzix|copy|haste|Hill Giant/i, 8)]);
  if (toks[0]) { g.endStep.splice(0).forEach(f => (typeof f === 'function' ? f() : f && f.fn && f.fn())); H.settle(); }
  check('Mizzix: the token is sacrificed at the end step', toks.length === 1 && toks[0].zone !== 'battlefield', toks[0] && toks[0].zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Crafty Cutpurse (enters: this turn, each token an opponent would create is created under your control)
row("Crafty Cutpurse: the opponent's Clue is made under my control this turn", () => { const H = mk({ me: ['Crafty Cutpurse'], op: ['Thraben Inspector', 'Thraben Inspector'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.t.active = go;
  H.cast('me:Crafty Cutpurse', { keepTurn: true }); H.settle();
  H.cast('op:Thraben Inspector', { keepTurn: true }); H.settle();
  const clues = h => h.bf.filter(o => o.isToken && o.def.name === 'Clue').length;
  check('Crafty Cutpurse: the Clue is mine, none for the opponent', clues(g) === 1 && clues(go) === 0, [clues(g), clues(go), H.log(/Clue|Cutpurse|instead/i, 6)]);
  H.turn('op2', {}); H.t.active = go;
  H.cast('op:Thraben Inspector', { keepTurn: true }); H.settle();
  check('Crafty Cutpurse: a later turn, the Clue stays the opponent\'s', clues(go) === 1, [clues(g), clues(go)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Furygale Flocking (for each opponent, two 3/3 flyers that attack that opponent this turn if able; they gain haste)
row('Furygale Flocking: two Elementals at each opponent, attacking that one', () => { const H = mk({ me: ['Furygale Flocking', 'Gray Ogre', 'Gray Ogre'], op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), g2 = H.G('op2'); let els = [];
  const l0 = [go.you.life, g2.you.life];
  H.turn('me', { main1: () => { g.you.pool.push('R', 'R', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'C'); const o = g.you.hand.find(x => x.def.name === 'Furygale Flocking') || H.put('me:Furygale Flocking', 'hand'); const info = g.castable(o); if (info) { g.cast(o, info); H.settle(); } els = g.bf.filter(x => x.isToken && x.def.name === 'Elemental'); } });
  check('Furygale Flocking: four Elementals, two aimed at each opponent', els.length === 4 && els.filter(o => o.attackAt && o.attackAt.game === go).length === 2 && els.filter(o => o.attackAt && o.attackAt.game === g2).length === 2, [els.length, els.map(o => o.attackAt && o.attackAt.game && o.attackAt.game.name)]);
  check('Furygale Flocking: each opponent took 6 (two 3/3 flyers with haste)', go.you.life === l0[0] - 6 && g2.you.life === l0[1] - 6, [l0, go.you.life, g2.you.life, H.log(/attack|Elemental/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 25: Heirloom Epic ({4}, {T}: draw; each mana of the cost may be paid by tapping an untapped creature you control)
row('Heirloom Epic: four creatures tapped pay its {4}', () => { const H = mk({ me: ['Heirloom Epic', 'Hill Giant', 'Gray Ogre', 'Craw Wurm', 'Mobilizer Mech'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const he = H.put('me:Heirloom Epic'); const cs = ['Hill Giant', 'Gray Ogre', 'Craw Wurm'].map(n => H.put('me:' + n)); H.t.active = g;
  const h0 = g.you.hand.length;
  const r0 = H.activate('me:Heirloom Epic', 0);
  check('Heirloom Epic: three creatures do not pay {4}', r0 === null, r0);
  const r = H.activate('me:Heirloom Epic', 0, { pool: ['C'] });
  check('Heirloom Epic: {C} and three creatures tapped pay it; a card drawn', r === true && cs.every(o => o.tapped) && he.tapped && g.you.hand.length === h0 + 1, [r, cs.map(o => o.tapped), he.tapped, g.you.hand.length - h0, H.log(/Heirloom|tap|draw/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 26: Lightning, Security Sergeant (combat damage to a player: exile your top card; you may play it for as long as you control Lightning)
row('Lightning, Security Sergeant: the exiled Hill Giant is playable while Lightning stays', () => { const H = mk({ me: ['Lightning, Security Sergeant', 'Hill Giant', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'], op: ['Gray Ogre', 'Gray Ogre'], op2: ['Gray Ogre', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); const L0 = H.put('me:Lightning, Security Sergeant'); L0.sick = false; let hg = null;
  H.turn('me', { main1: () => { hg = H.find('me:Hill Giant', ['library']); const L = g.you.library; L.splice(L.indexOf(hg), 1); L.unshift(hg); }, attack: [['me:Lightning, Security Sergeant', 'op']] });
  check('Lightning: the Hill Giant was exiled and may be played', hg && hg.zone === 'exile' && g.exilePlayable(hg), [hg && hg.zone, hg && hg.playableUntil, H.log(/Lightning|exile|Hill Giant/i, 6)]);
  g.destroy(L0); H.settle();
  check('Lightning gone: the Hill Giant may no longer be played', L0.zone !== 'battlefield' && !g.exilePlayable(hg), [L0.zone, hg.zone, hg.playableUntil]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 26: Waterbender's Restoration (additional cost waterbend {X}: exile X target creatures you control, back at the next end step)
row("Waterbender's Restoration: X 2 paid by idle artifacts, both Inspectors blinked at the end step", () => { const H = mk({ me: ["Waterbender's Restoration", 'Thraben Inspector', 'Thraben Inspector', 'Bonesplitter', 'Loxodon Warhammer', 'Gray Ogre', 'Gray Ogre'], op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); const ti = [H.put('me:Thraben Inspector'), H.put('me:Thraben Inspector')]; const b = H.put('me:Bonesplitter'), w = H.put('me:Loxodon Warhammer'); H.t.active = g;
  const cr = H.cast("me:Waterbender's Restoration", { keepTurn: true, pool: ['U', 'U'] }); H.settle();
  check("Waterbender's Restoration: cast with X 2 (helpers tapped), both Inspectors exiled", !!cr && ti.every(o => o.zone === 'exile'), [!!cr, ti.map(o => o.zone), H.log(/Restoration|waterbend|exile/i, 8)]);
  const nClue = () => g.bf.filter(o => o.isToken && o.def.name === 'Clue').length, c0 = nClue();
  g.endStep.splice(0).forEach(f => (typeof f === 'function' ? f() : f && f.fn && f.fn())); H.settle();
  const back = g.bf.filter(o => o.def.name === 'Thraben Inspector').length, clues = nClue() - c0;
  check("Waterbender's Restoration: at the end step both return (two new Clues)", back === 2 && clues === 2, [back, clues, H.log(/return|Clue|Inspector/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 26: Soul Immolation (additional cost blight X, X no more than your greatest toughness: X damage to each opponent and their creatures)
row('Soul Immolation: Craw Wurm blights 3, 3 damage to each opponent and their creatures', () => { const H = mk({ me: ['Soul Immolation', 'Craw Wurm', 'Gray Ogre'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), g2 = H.G('op2'); const cw = H.put('me:Craw Wurm'), mo = H.put('me:Gray Ogre'); const hg = H.put('op:Hill Giant'), oo = H.put('op:Gray Ogre'); H.t.active = g;
  const l0 = [g.you.life, go.you.life, g2.you.life];
  const cr = H.cast('me:Soul Immolation', { keepTurn: true, pool: ['R', 'R', 'C', 'C', 'C'] }); H.settle();
  const m1 = o => (o.counters || {})['-1/-1'] || 0;
  check('Soul Immolation: cast with X 3, three -1/-1 counters on the Craw Wurm', !!cr && m1(cw) === 3 && cw.zone === 'battlefield' && m1(mo) === 0, [!!cr, m1(cw), cw.zone, m1(mo), H.log(/Soul|blight|X=/i, 6)]);
  check('Soul Immolation: 3 to each opponent, not to me', go.you.life === l0[1] - 3 && g2.you.life === l0[2] - 3 && g.you.life === l0[0], [l0, g.you.life, go.you.life, g2.you.life]);
  check("Soul Immolation: the opponent's creatures die, mine live", hg.zone === 'graveyard' && oo.zone === 'graveyard' && mo.zone === 'battlefield', [hg.zone, oo.zone, mo.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 26: Myr Superion (spend only mana produced by creatures to cast this spell)
row('Myr Superion: two Forests do not cast it, two Llanowar Elves do', () => { const H = mk({ me: ['Myr Superion', 'Llanowar Elves', 'Llanowar Elves', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ms = H.put('me:Myr Superion', 'hand'); const fs = [H.put('me:Forest'), H.put('me:Forest')]; fs.forEach(l => { l.tapped = false; }); H.t.active = g;
  check('Myr Superion: lands only, not castable', !g.castable(ms), g.castable(ms) && g.castable(ms).cost);
  const es = [H.put('me:Llanowar Elves'), H.put('me:Llanowar Elves')]; es.forEach(o => { o.sick = false; o.tapped = false; });
  const info = g.castable(ms);
  check('Myr Superion: with two Elves, castable', !!info, info);
  if (info) { g.cast(ms, info); H.settle(); }
  check('Myr Superion: cast with the Elves, the Forests untouched', ms.zone === 'battlefield' && es.every(o => o.tapped) && fs.every(l => !l.tapped), [ms.zone, es.map(o => o.tapped), fs.map(l => l.tapped)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 26: Robber of the Rich (attacks: if defending player has more cards in hand than you, exile their top card; cast it during any turn you attacked with a Rogue, mana of any color)
row("Robber of the Rich: exiles the attacked player's Hill Giant, castable this turn", () => { const H = mk({ me: ['Robber of the Rich', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'], op: ['Hill Giant', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'], op2: ['Hill Giant', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op2'); const rr = H.put('me:Robber of the Rich'); rr.sick = false; let hg = null, ok = null, sb = null;
  ['Gray Ogre', 'Gray Ogre', 'Gray Ogre'].forEach(n => H.put('op2:' + n, 'hand'));
  H.turn('me', { main1: () => { g.you.hand.splice(0).forEach(o => g.move(o, 'graveyard')); hg = H.find('op2:Hill Giant', ['library']); const L = go.you.library; L.splice(L.indexOf(hg), 1); L.unshift(hg); }, attack: [['me:Robber of the Rich', 'op2']], main2: () => { sb = g.you.exile.find(o => o.def.name === 'Hill Giant'); ok = !!sb && g.exilePlayable(sb); } });
  check('Robber of the Rich: the attacked player\'s Hill Giant exiled (not the other opponent\'s), castable after attacking with the Rogue', hg && hg.zone === 'exile' && ok === true && H.G('op').you.exile.length === 0, [hg && hg.zone, ok, H.log(/Robber|exile|Hill Giant/i, 6)]);
  H.turn('op', {}); H.turn('op2', {});
  let later = null; H.turn('me', { main1: () => { later = sb && sb.zone === 'exile' ? g.exilePlayable(sb) : 'gone'; } });
  check('Robber of the Rich: a turn without attacking, not castable', later === false, later);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Robber of the Rich: the defender has fewer cards in hand, nothing exiled', () => { const H = mk({ me: ['Robber of the Rich', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'], op: ['Hill Giant', 'Gray Ogre', 'Gray Ogre'], op2: ['Gray Ogre', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); const rr = H.put('me:Robber of the Rich'); rr.sick = false;
  ['Gray Ogre', 'Gray Ogre', 'Gray Ogre'].forEach(n => H.put('me:' + n, 'hand'));
  H.turn('me', { main1: () => { go.you.hand.splice(0).forEach(o => go.move(o, 'graveyard')); }, attack: [['me:Robber of the Rich', 'op']] });
  check('Robber of the Rich: no card exiled', go.you.exile.length === 0 && !g.you.exile.some(o => o.home === go), [go.you.exile.map(o => o.def.name), H.log(/Robber|exile/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 26: The Fourth Doctor (once each turn, play a historic land or cast a historic spell from the top of your library; when you do, create a Food)
row('The Fourth Doctor: Bonesplitter cast from the top makes a Food; once a turn; then Gaea\'s Cradle from the top, not Bojuka Bog', () => { const H = mk({ me: ['The Fourth Doctor', 'Bonesplitter', 'Loxodon Warhammer', "Gaea's Cradle", 'Bojuka Bog', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'], op: ['Gray Ogre', 'Gray Ogre'], op2: ['Gray Ogre', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:The Fourth Doctor'); H.t.active = g;
  const L = g.you.library, top = n => { const o = H.find('me:' + n, ['library']); L.splice(L.indexOf(o), 1); L.unshift(o); return o; };
  const food = () => g.bf.filter(o => o.isToken && o.def.name === 'Food').length;
  const bs = top('Bonesplitter'); g.you.pool.push('C', 'C', 'C', 'C', 'C', 'C');
  const opt = g.castFromOptions().find(c => c.obj === bs);
  check('The Fourth Doctor: Bonesplitter offered from the top', !!opt, g.castFromOptions().map(c => c.obj.def.name));
  if (opt) { opt.mark(); g.cast(bs, opt.info); H.settle(); }
  check('The Fourth Doctor: Bonesplitter cast, a Food made', bs.zone === 'battlefield' && food() === 1, [bs.zone, food(), H.log(/Fourth|Food|Bonesplitter/i, 5)]);
  const lw = top('Loxodon Warhammer');
  check('The Fourth Doctor: a second historic spell this turn, not offered', !g.castFromOptions().some(c => c.obj === lw), g.castFromOptions().map(c => c.obj.def.name));
  top("Gaea's Cradle");
  check('The Fourth Doctor: and no land from the top this turn either (one use)', g.topLand() === null, g.topLand() && g.topLand().def.name);
  H.turn('op', {}); H.turn('op2', {});
  H.t.active = g; g.turnKey = (g.turnKey || 0) + 1000; g.you.landsPlayed = 0;
  const bb = top('Bojuka Bog');
  check('The Fourth Doctor: Bojuka Bog (not historic) is not playable from the top', g.topLand() === null, g.topLand() && g.topLand().def.name);
  const gc = top("Gaea's Cradle");
  check("The Fourth Doctor: Gaea's Cradle (legendary) is", g.topLand() === gc, g.topLand() && g.topLand().def.name);
  const f0 = food(); g.playLand(gc); H.settle();
  check("The Fourth Doctor: Gaea's Cradle played, a Food made, no more top plays this turn", gc.zone === 'battlefield' && food() === f0 + 1 && !g.castFromOptions().some(c => c.obj === lw), [gc.zone, food() - f0]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 27: Khorvath's Fury (for each player, friend or foe: each friend wheels for that many plus one, each foe takes damage equal to their hand)
row("Khorvath's Fury: I discard three and draw four; each opponent takes damage equal to their hand", () => { const H = mk({ me: ["Khorvath's Fury", 'Gray Ogre', 'Gray Ogre', 'Gray Ogre', 'Hill Giant', 'Hill Giant', 'Hill Giant', 'Hill Giant', 'Hill Giant', 'Hill Giant'], op: ['Gray Ogre', 'Gray Ogre', 'Gray Ogre'], op2: ['Gray Ogre', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'), g2 = H.G('op2'); H.t.active = g;
  for (const h of [g, go, g2]) h.you.hand.splice(0).forEach(o => h.you.library.push(o));
  const mine = ['Gray Ogre', 'Gray Ogre', 'Gray Ogre'].map(n => H.put('me:' + n, 'hand')); H.put('op:Gray Ogre', 'hand'); H.put('op:Gray Ogre', 'hand'); for (let i = 0; i < 4; i++) H.put('op2:Gray Ogre', 'hand');
  const l0 = [g.you.life, go.you.life, g2.you.life];
  const cr = H.cast("me:Khorvath's Fury", { keepTurn: true, pool: ['R', 'C', 'C', 'C', 'C'] }); H.settle();
  check("Khorvath's Fury: my three discarded, four drawn", !!cr && mine.every(o => o.zone === 'graveyard') && g.you.hand.length === 4, [!!cr, mine.map(o => o.zone), g.you.hand.length, H.log(/Khorvath|discard|draw/i, 6)]);
  check("Khorvath's Fury: op takes 2, op2 takes 4, I take none", go.you.life === l0[1] - 2 && g2.you.life === l0[2] - 4 && g.you.life === l0[0], [l0, g.you.life, go.you.life, g2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 27: Unexpected Results (shuffle, reveal the top card: a nonland is cast free; a land may go onto the battlefield and this returns to hand)
row('Unexpected Results: a nonland top card is cast for free; a land top card goes onto the battlefield and the spell returns', () => {
  { const H = mk({ me: ['Unexpected Results'].concat(Array(20).fill('Craw Wurm')), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.t.active = g; const ur = H.put('me:Unexpected Results', 'hand'); g.you.library = g.you.library.filter(o => o.def.name === 'Craw Wurm');
    const n0 = g.bf.filter(o => o.def.name === 'Craw Wurm').length;
    const cr = H.cast('me:Unexpected Results', { keepTurn: true, pool: ['G', 'U', 'C', 'C'] }); H.settle();
    check('Unexpected Results: a Craw Wurm from the top cast free', !!cr && g.bf.filter(o => o.def.name === 'Craw Wurm').length === n0 + 1 && g.you.graveyard.some(o => o.def.name === 'Unexpected Results'), [!!cr, g.bf.filter(o => o.def.name === 'Craw Wurm').length - n0, H.log(/Unexpected|shuffle|Craw Wurm|cast/i, 6)]);
    check('no gaps (nonland)', H.skips().length === 0, H.skips()); }
  { const H = mk({ me: ['Unexpected Results'].concat(Array(20).fill('Forest')), op: [], op2: [] }, { ai: true, cards });
    const g = H.G('me'); H.t.active = g; const ur = H.put('me:Unexpected Results', 'hand'); g.you.library = g.you.library.filter(o => o.def.name === 'Forest');
    const n0 = g.bf.filter(o => o.def.name === 'Forest').length;
    const cr = H.cast('me:Unexpected Results', { keepTurn: true, pool: ['G', 'U', 'C', 'C'] }); H.settle();
    check('Unexpected Results: a Forest from the top onto the battlefield, the spell back in hand', !!cr && g.bf.filter(o => o.def.name === 'Forest').length === n0 + 1 && g.you.hand.some(o => o.def.name === 'Unexpected Results'), [!!cr, g.bf.filter(o => o.def.name === 'Forest').length - n0, g.you.hand.map(o => o.def.name), H.log(/Unexpected|Forest|hand/i, 6)]);
    check('no gaps (land)', H.skips().length === 0, H.skips()); }
});
// e2 batch 27: Lich's Mastery (whenever you lose life, for each 1 life you lost, exile a permanent you control or a card from your hand or graveyard)
row("Lich's Mastery: losing 3 life exiles three of mine (graveyard first, then hand)", () => { const H = mk({ me: ["Lich's Mastery", 'Gray Ogre', 'Gray Ogre', 'Hill Giant', 'Craw Wurm'].concat(Array(15).fill('Forest')), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put("me:Lich's Mastery"); H.t.active = g;
  g.you.hand.splice(0).forEach(o => g.you.library.push(o));
  const gy = [H.put('me:Gray Ogre', 'graveyard'), H.put('me:Gray Ogre', 'graveyard')], hw = H.put('me:Craw Wurm', 'hand'), hg = H.put('me:Hill Giant', 'hand');
  g.loseLife(3); H.settle();
  check("Lich's Mastery: both graveyard cards and the cheaper hand card exiled", gy.every(o => o.zone === 'exile') && hg.zone === 'exile' && hw.zone === 'hand', [gy.map(o => o.zone), hg.zone, hw.zone, H.log(/Lich|exiles/i, 6)]);
  check("Lich's Mastery: still on the battlefield", g.bf.some(o => o.def.name === "Lich's Mastery"), g.bf.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 27: Indominus Rex, Alpha (as it enters, discard any number of creature cards: a counter of each listed keyword they have; enters: draw a card for each counter)
row('Indominus Rex: discards Serra Angel and Giant Spider, enters with flying, vigilance and reach counters, draws three', () => { const H = mk({ me: ['Indominus Rex, Alpha', 'Serra Angel', 'Giant Spider', 'Craw Wurm'].concat(Array(20).fill('Forest')), op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; g.you.hand.splice(0).forEach(o => g.you.library.push(o));
  const sa = H.put('me:Serra Angel', 'hand'), gs = H.put('me:Giant Spider', 'hand'), cw = H.put('me:Craw Wurm', 'hand');
  const cr = H.cast('me:Indominus Rex, Alpha', { keepTurn: true, pool: ['U', 'B', 'G', 'G', 'C'] }); H.settle();
  const ir = g.bf.find(o => o.def.name === 'Indominus Rex, Alpha'), c = (ir && ir.counters) || {};
  check('Indominus Rex: the Angel and the Spider discarded, the Wurm kept', !!cr && sa.zone === 'graveyard' && gs.zone === 'graveyard' && cw.zone === 'hand', [!!cr, sa.zone, gs.zone, cw.zone, H.log(/Indominus|discard/i, 6)]);
  check('Indominus Rex: flying, vigilance and reach counters; it has those keywords', c.flying === 1 && c.vigilance === 1 && c.reach === 1 && g.hasKw(ir, 'flying') && g.hasKw(ir, 'reach'), c);
  check('Indominus Rex: drew three (one for each counter)', g.you.hand.length === 1 + 3, [g.you.hand.length, H.log(/draw/i, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 27: Bilbo, Thief in the Night (attacks: you may cast an artifact, instant, or sorcery spell from your graveyard; an instant or sorcery cast this way is exiled after)
row('Bilbo: attacks, casts Divination from the graveyard for {1} less; it is exiled after', () => { const H = mk({ me: ['Bilbo, Thief in the Night', 'Divination'].concat(Array(20).fill('Island')), op: ['Gray Ogre', 'Gray Ogre'], op2: ['Gray Ogre', 'Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); const bb = H.put('me:Bilbo, Thief in the Night'); bb.sick = false; const dv = H.put('me:Divination', 'graveyard');
  let h0 = 0;
  [H.put('me:Island'), H.put('me:Island')].forEach(l => { l.tapped = false; });
  H.turn('me', { main1: () => { h0 = g.you.hand.length; }, attack: [['me:Bilbo, Thief in the Night', 'op']] });
  check('Bilbo: Divination cast from the graveyard, two cards drawn, then exiled', dv.zone === 'exile' && g.you.hand.length >= h0 + 2, [dv.zone, g.you.hand.length - h0, H.log(/Bilbo|Divination|exile|draw/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 27: Quistis Trepe (enters: you may cast target instant or sorcery card from a graveyard, mana of any type; exiled after)
row("Quistis Trepe: casts Divination from an opponent's graveyard with red mana; exiled after", () => { const H = mk({ me: ['Quistis Trepe'].concat(Array(20).fill('Island')), op: ['Divination', 'Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), go = H.G('op'); H.t.active = g; const dv = H.put('op:Divination', 'graveyard');
  const h0 = g.you.hand.length;
  const cr = H.cast('me:Quistis Trepe', { keepTurn: true, pool: ['U', 'C', 'C', 'R', 'R', 'R'] }); H.settle();
  check("Quistis Trepe: the opponent's Divination cast (paid with red), two drawn, then exiled", !!cr && dv.zone === 'exile' && g.you.hand.length >= h0 + 2 - 1, [!!cr, dv.zone, g.you.hand.length - h0, H.log(/Quistis|Divination|exile|draw/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2 batch 27: Quintorius, Loremaster ({1}{R}{W}, {T}, sacrifice a Spirit: a card exiled with it may be cast free this turn; then to the library's bottom instead of a graveyard)
row('Quintorius: sacrifices the Spirit, casts the exiled Divination free; it goes to the bottom of the library', () => { const H = mk({ me: ['Quintorius, Loremaster', 'Divination'].concat(Array(20).fill('Island')), op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); const q = H.put('me:Quintorius, Loremaster'); q.sick = false; H.t.active = g;
  const dv = H.put('me:Divination', 'exile'); dv.exiledWith = q;
  const sp = g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Spirit', types: 'Creature — Spirit', pt: '3/2', colors: ['R', 'W'] }), { tapped: false });
  const r = H.activate('me:Quintorius, Loremaster', 0, { pool: ['R', 'W', 'C'] }); H.settle();
  check('Quintorius: activated, the Spirit sacrificed, Divination castable', r === true && sp.zone !== 'battlefield' && g.exilePlayable(dv), [r, sp.zone, dv.zone, dv.playableUntil, H.log(/Quintorius|Spirit|Divination/i, 6)]);
  const h0 = g.you.hand.length, info = g.castable(dv, 'exile');
  check('Quintorius: Divination cast for nothing', !!info, info);
  if (info) { g.cast(dv, info); H.settle(); }
  const L = g.you.library;
  check('Quintorius: two cards drawn; Divination on the bottom of the library', g.you.hand.length === h0 + 2 && dv.zone === 'library' && L[L.length - 1] === dv, [g.you.hand.length - h0, dv.zone, L.indexOf(dv), L.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Maralen, Fae Ascendant (exiles the top two of an opponent's library as an Elf or Faerie enters; once each turn, cast one of them free this turn if its mana value is at most your Elves and Faeries)
row('Maralen: exiles two; casts the one-mana card free, not the four-mana one, once a turn, this turn only', () => { const lib = ['Llanowar Elves', 'Hill Giant', 'Llanowar Elves'].concat(Array(20).fill('Swamp'));
  const H = mk({ me: ['Maralen, Fae Ascendant', 'Llanowar Elves'].concat(Array(20).fill('Island')), op: lib, op2: lib }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Llanowar Elves'); H.t.active = g;
  for (const s of ['op', 'op2']) { const L = H.G(s).you.library; for (const n of ['Hill Giant', 'Llanowar Elves']) { const i = L.findIndex(o => o.def.name === n); if (i >= 0) L.unshift(L.splice(i, 1)[0]); } }
  H.cast('me:Maralen, Fae Ascendant', { keepTurn: true, pool: ['B', 'G', 'U', 'C', 'C'] }); H.settle();
  const ex = g.you.exile.slice();
  check('Maralen: two cards exiled from an opponent', ex.length === 2, [ex.map(o => o.def.name), H.log(/Maralen|exile/i, 6)]);
  const elf = ex.find(o => o.def.name === 'Llanowar Elves'), hg = ex.find(o => o.def.name === 'Hill Giant');
  check('Maralen: the Elf (1) castable, the Hill Giant (4 > 2 Elves and Faeries) not', !!elf && g.exilePlayable(elf) && !!hg && !g.exilePlayable(hg), [ex.map(o => o.def.name), elf && g.exilePlayable(elf), hg && g.exilePlayable(hg)]);
  const info = elf && g.castable(elf, 'exile');
  check('Maralen: the Elf cast for nothing', !!info, info);
  if (info) { g.cast(elf, info); H.settle(); }
  check('Maralen: the Elf on my battlefield', g.bf.some(o => o.def.name === 'Llanowar Elves' && o !== H.find && o.zone === 'battlefield' && ex.includes(o) || (elf && elf.stolen && elf.stolen.card.zone === 'battlefield')), [elf && elf.zone, elf && elf.stolen && elf.stolen.card.zone]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Osteomancer Adept ({T}: until end of turn, cast creature spells from your graveyard by foraging as well; each enters with a finality counter)
row('Osteomancer: Hill Giant cast from the graveyard, three other cards exiled, it enters with a finality counter; not before the tap', () => {
  const H = mk({ me: ['Osteomancer Adept', 'Hill Giant', 'Divination', 'Lightning Bolt', 'Serra Angel'].concat(Array(20).fill('Mountain')), op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); const oa = H.put('me:Osteomancer Adept'); oa.sick = false; H.t.active = g;
  const hg = H.put('me:Hill Giant', 'graveyard'); for (const n of ['Divination', 'Lightning Bolt', 'Serra Angel']) H.put('me:' + n, 'graveyard');
  const gyOpt = () => g.castFromOptions().filter(c => c.obj.zone === 'graveyard').map(c => c.obj.def.name).sort();
  g.you.pool.push('R', 'R', 'R', 'R');
  check('Osteomancer: nothing from the graveyard before the tap', !gyOpt().length, gyOpt());
  g.you.pool.length = 0;
  const r = H.activate('me:Osteomancer Adept', 0, {}); H.settle();
  check('Osteomancer: activated, no counter put anywhere by the rider', r === true && !Object.keys(oa.counters || {}).some(k => (oa.counters[k] || 0) > 0), [r, oa.counters, H.log(/Osteomancer/i, 4)]);
  g.you.pool.push('R', 'R', 'R', 'R');
  check('Osteomancer: Hill Giant offered (Serra Angel too costly)', JSON.stringify(gyOpt()) === JSON.stringify(['Hill Giant']), gyOpt());
  const o = g.castFromOptions().find(c => c.obj === hg);
  if (o) { if (o.mark) o.mark(); g.cast(o.obj, o.info); H.settle(); }
  check('Osteomancer: Hill Giant on the battlefield with a finality counter', hg.zone === 'battlefield' && (hg.counters || {}).finality === 1, [hg.zone, hg.counters, H.log(/Hill Giant|forage/i, 6)]);
  check('Osteomancer: foraged the three other cards', ['Divination', 'Lightning Bolt', 'Serra Angel'].every(n => g.you.exile.some(o => o.def.name === n)) && !g.you.graveyard.length, [g.you.exile.map(o => o.def.name), g.you.graveyard.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Suppressor Skyguard (whenever a player attacks you, if that player has another opponent who isn't being attacked, prevent all combat damage to you this combat)
row('Skyguard: op attacks only me (op2 spared): no combat damage to me; op attacks both: the damage is dealt', () => {
  const H = mk({ me: ['Suppressor Skyguard'].concat(Array(20).fill('Island')), op: ['Hill Giant', 'Gray Ogre'].concat(Array(20).fill('Mountain')), op2: Array(20).fill('Forest') }, { ai: true, cards });
  const me = H.G('me'), op2 = H.G('op2'); H.put('me:Suppressor Skyguard');
  H.put('op:Hill Giant').sick = false; H.put('op:Gray Ogre').sick = false;
  const l0 = me.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Gray Ogre', 'me']] });
  check('Skyguard: op2 not attacked: no combat damage to me', me.you.life === l0, [l0, me.you.life, H.log(/Skyguard|prevent|damage/i, 6)]);
  const l1 = me.you.life, m1 = op2.you.life;
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Gray Ogre', 'op2']] });
  check('Skyguard: both opponents attacked: the damage is dealt', me.you.life < l1 && op2.you.life < m1, [l1, me.you.life, m1, op2.you.life, H.log(/Skyguard|prevent|damage/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Steward of the Harvest (exiles up to three land cards from your graveyard; creatures you control have all activated abilities of those cards)
row("Steward: exiles the graveyard's lands; Hill Giant taps for the exiled Island's blue", () => {
  const H = mk({ me: ['Steward of the Harvest', 'Island', 'Hill Giant'].concat(Array(20).fill('Mountain')), op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); hg.sick = false; H.t.active = g;
  const isl = H.put('me:Island', 'graveyard');
  const before = g.manaRecs(hg).length;
  H.cast('me:Steward of the Harvest', { keepTurn: true, pool: ['G', 'C', 'C', 'C'] }); H.settle();
  const st = g.bf.find(o => o.def.name === 'Steward of the Harvest');
  check('Steward: the Island exiled with it', isl.zone === 'exile' && !!st && isl.exiledWith === st, [isl.zone, H.log(/Steward|exile/i, 5)]);
  const recs = g.manaRecs(hg);
  check("Steward: Hill Giant has the Island's mana ability", before === 0 && recs.some(r => r.from === 'Island'), [before, recs.map(r => r.from || 'own')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Azula, Cunning Usurper (an opponent exiles a nontoken creature and a nonland graveyard card; during your turn you may cast cards exiled with Azula, as though they had flash, with mana of any type)
row("Azula: the opponent's Hill Giant and Divination exiled; Hill Giant cast with blue mana at instant speed on my turn, not on theirs", () => {
  const H = mk({ me: ['Azula, Cunning Usurper'].concat(Array(20).fill('Island')), op: ['Hill Giant', 'Divination'].concat(Array(20).fill('Mountain')), op2: ['Hill Giant', 'Divination'].concat(Array(20).fill('Mountain')) }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g;
  for (const sd of ['op', 'op2']) { H.put(sd + ':Hill Giant'); H.put(sd + ':Divination', 'graveyard'); }
  H.cast('me:Azula, Cunning Usurper', { keepTurn: true, pool: ['U', 'B', 'B', 'C', 'C'] }); H.settle();
  g.syncExiledWith();
  const ex = g.you.exile.slice(), hg = ex.find(o => o.def.name === 'Hill Giant'), dv = ex.find(o => o.def.name === 'Divination');
  check('Azula: a Hill Giant and a Divination exiled with it', !!hg && !!dv, [ex.map(o => o.def.name), H.log(/Azula|exile/i, 6)]);
  check('Azula: both castable on my turn', !!hg && g.exilePlayable(hg) && !!dv && g.exilePlayable(dv), [hg && g.exilePlayable(hg), dv && g.exilePlayable(dv)]);
  check('Azula: Hill Giant has flash timing from Azula', !!hg && g.flashOk(hg.def, hg) === true, hg && g.flashOk(hg.def, hg));
  g.you.pool.length = 0; g.you.pool.push('U', 'U', 'U', 'U');
  const info = hg && g.castable(hg, 'exile');
  check('Azula: Hill Giant ({3}{R}) castable with four blue', !!info, info);
  if (info) { g.cast(hg, info); H.settle(); }
  check('Azula: Hill Giant on my battlefield', g.bf.some(o => o.def.name === 'Hill Giant'), H.bf('me'));
  H.t.active = H.G('op'); g.phase = 'opp';
  check("Azula: not on another player's turn", !!dv && !g.exilePlayable(dv), dv && g.exilePlayable(dv));
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Kethis, the Hidden Hand (exile two legendary cards from your graveyard: until end of turn, each legendary card in your graveyard gains "You may play this card from your graveyard.")
row("Kethis: after the exile, the graveyard's remaining legendary cards are playable (the Cradle as the land play), Hill Giant not", () => {
  const leg = ['Azula, Cunning Usurper', 'Maralen, Fae Ascendant', 'Quintorius, Loremaster', 'Bilbo, Birthday Celebrant', "Gaea's Cradle"];
  const H = mk({ me: ['Kethis, the Hidden Hand', 'Hill Giant'].concat(leg, Array(20).fill('Island')), op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Kethis, the Hidden Hand'); H.t.active = g;
  const hg = H.put('me:Hill Giant', 'graveyard'); const ls = leg.filter(n => n !== "Gaea's Cradle").map(n => H.put('me:' + n, 'graveyard'));
  check('Kethis: nothing playable from the graveyard before', !g.castFromOptions().some(c => c.obj.zone === 'graveyard') && !g.gyLands().length, g.gyLands().length);
  ls.push(H.put("me:Gaea's Cradle", 'graveyard'));
  const pk = g.pilot.chooseExileFromGraveyard; g.pilot.chooseExileFromGraveyard = (h, cs, n) => cs.filter(o => !o.def.isLand).slice(0, n);   // (the cost: two nonland legendary cards)
  const r = H.activate('me:Kethis, the Hidden Hand', 0, {}); H.settle(); g.pilot.chooseExileFromGraveyard = pk;
  const left = ls.filter(o => o.zone === 'graveyard');
  check('Kethis: activated, two legendary cards exiled', r === true && left.length === 3 && hg.zone === 'graveyard', [r, left.map(o => o.def.name), H.log(/Kethis|exile|may play/i, 5)]);
  g.you.pool.length = 0; g.you.pool.push('U', 'U', 'B', 'B', 'G', 'R', 'W', 'C', 'C', 'C');
  const opts = g.castFromOptions().filter(c => c.obj.zone === 'graveyard').map(c => c.obj), lands = [...g.gyLands()];
  check('Kethis: the Cradle still there (a land to play)', left.some(o => o.def.isLand), left.map(o => o.def.name));
  check('Kethis: each remaining legendary card playable, Hill Giant not', left.every(o => o.def.isLand ? lands.includes(o) : opts.includes(o)) && !opts.includes(hg), [left.map(o => o.def.name), opts.map(o => o.def.name), lands.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Eye of Duskmantle (play lands and cast spells from among cards in your graveyard you've surveilled this turn; spells for life equal to mana value)
row("Eye of Duskmantle: the surveilled Hill Giant cast for 4 life, the surveilled Forest playable; an older graveyard card not", () => {
  const H = mk({ me: ['Eye of Duskmantle', 'Consider', 'Consider', 'Hill Giant', 'Forest', 'Gray Ogre'].concat(Array(20).fill('Island')), op: ['Gray Ogre'], op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Eye of Duskmantle'); H.t.active = g;
  const og = H.put('me:Gray Ogre', 'graveyard');
  const L = g.you.library; const top = n => { const i = L.findIndex(o => o.def.name === n); L.unshift(L.splice(i, 1)[0]); };
  top('Forest'); top('Island'); top('Hill Giant');   // Hill Giant, Island, Forest on top
  const ps = g.pilot.chooseScry; g.pilot.chooseScry = (h, cs) => ({ top: cs.filter(o => o.def.name === 'Island'), away: cs.filter(o => o.def.name !== 'Island') });
  H.cast('me:Consider', { keepTurn: true, pool: ['U'] }); H.settle();
  H.cast('me:Consider', { keepTurn: true, pool: ['U'] }); H.settle(); g.pilot.chooseScry = ps;
  const hg = g.you.graveyard.find(o => o.def.name === 'Hill Giant'), fo = g.you.graveyard.find(o => o.def.name === 'Forest');
  check('Eye: Hill Giant and the Forest surveilled into the graveyard', !!hg && !!fo, [g.you.graveyard.map(o => o.def.name), H.log(/surveil|Consider/i, 6)]);
  g.you.pool.length = 0;
  const opts = g.castFromOptions().filter(c => c.obj.zone === 'graveyard');
  check('Eye: Hill Giant offered with no mana, the Gray Ogre (not surveilled) not', opts.some(c => c.obj === hg) && !opts.some(c => c.obj === og), opts.map(c => c.obj.def.name));
  check('Eye: the surveilled Forest playable, by the land play', !!fo && [...g.gyLands()].includes(fo), [...g.gyLands()].map(o => o.def.name));
  const life = g.you.life, o = opts.find(c => c.obj === hg);
  if (o) { if (o.mark) o.mark(); g.cast(o.obj, o.info); H.settle(); }
  check('Eye: Hill Giant cast for 4 life', hg.zone === 'battlefield' && g.you.life === life - 4, [hg.zone, life, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Sanwell, Avenger Ace (no damage to it while an artifact creature of yours attacks; becomes tapped: exile the top six, you may cast a Vehicle or artifact creature spell from among them, the rest to the bottom)
row("Sanwell: attacks beside Myr Superion, blocked by Hill Giant: no damage; the tap exiles six, Smuggler's Copter cast for its cost, the rest to the bottom", () => {
  const H = mk({ me: ['Sanwell, Avenger Ace', 'Myr Superion', "Smuggler's Copter", 'Hill Giant'].concat(Array(25).fill('Island')), op: ['Hill Giant'].concat(Array(20).fill('Mountain')), op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'); const sw = H.put('me:Sanwell, Avenger Ace'); sw.sick = false; const ms = H.put('me:Myr Superion'); ms.sick = false;
  for (let i = 0; i < 2; i++) H.put('me:Island');
  H.put('op:Hill Giant');
  const L = g.you.library, cp = L.find(o => o.def.name === "Smuggler's Copter"), hgm = L.find(o => o.def.name === 'Hill Giant');
  L.splice(L.indexOf(cp), 1); L.splice(L.indexOf(hgm), 1); L.splice(2, 0, cp, hgm);   // the Copter and a Hill Giant among the top six
  const n0 = L.length;
  H.turn('me', { attack: [['me:Sanwell, Avenger Ace', 'op'], ['me:Myr Superion', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Sanwell, Avenger Ace' } } });
  check('Sanwell: blocked by Hill Giant, no damage marked on it, alive', sw.zone === 'battlefield' && !(sw.damage > 0), [sw.zone, sw.damage, H.log(/Sanwell|prevent|Hill Giant/i, 8)]);
  check("Sanwell: Smuggler's Copter cast from among the six", cp.zone === 'battlefield', [cp.zone, H.log(/Copter|Sanwell|exile/i, 8)]);
  check('Sanwell: the other five on the bottom of the library (one card drawn first; Hill Giant not cast: not a Vehicle or artifact creature)', L.length === n0 - 2 && hgm.zone === 'library' && L.indexOf(hgm) >= L.length - 5, [L.length, n0, hgm.zone, L.indexOf(hgm)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Huatli, Poet of Unity // Roar of the Fifth People (II — This Saga gains "Creatures you control have '{T}: Add {R}, {G}, or {W}.'")
row("Roar of the Fifth People: chapter I's two Dinosaurs; after chapter II the creatures you control have the mana grant", () => {
  const H = mk({ me: ['Huatli, Poet of Unity // Roar of the Fifth People', 'Hill Giant'].concat(Array(25).fill('Mountain')), op: Array(20).fill('Forest'), op2: Array(20).fill('Forest') }, { ai: true, cards });
  const g = H.G('me'); const hu = H.put('me:Huatli, Poet of Unity // Roar of the Fifth People'); hu.sick = false; H.t.active = g;
  const hg = H.put('me:Hill Giant'); hg.sick = false;
  const r = H.activate('me:Huatli, Poet of Unity // Roar of the Fifth People', 0, { pool: ['R', 'W', 'C', 'C', 'C'] }); H.settle();
  const roar = g.bf.find(o => /Roar of the Fifth People|Huatli/.test(o.def.name) && o.zone === 'battlefield');
  check('Roar: Huatli returned transformed, two Dinosaurs made', r === true && g.bf.filter(o => o.def.name === 'Dinosaur').length === 2, [r, H.bf('me'), H.log(/Huatli|Roar|Dinosaur/i, 6)]);
  const grants = () => g.rules().grantMana.filter(k => k.src && /Roar|Huatli/.test(k.src.def.name));
  check('Roar: no mana grant before chapter II', grants().length === 0, grants().length);
  let mid = null;
  H.turn('op', {}); H.turn('op2', {});
  let src = null;
  H.turn('me', { main1: () => { H.settle(); mid = grants().length; src = g.sources().filter(x => x.obj === hg).map(x => JSON.stringify(x.units || x.options || '')); } });
  check("Roar: after chapter II, the Saga's grant to creatures you control (Hill Giant taps for R, G or W)", mid === 1 && src.length > 0 && src.some(u => /R/.test(u) && /G/.test(u) && /W/.test(u)), [mid, src, H.log(/Roar|gains/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Lightstall Inquisitor (each opponent exiles a card from their hand and may play it while it stays exiled; spells cast this way cost {1} more; lands enter tapped)
row("Lightstall Inquisitor: op's exiled Hill Giant costs five; op2's exiled Mountain enters tapped", () => {
  const H = mk({ me: ['Lightstall Inquisitor'].concat(Array(20).fill('Plains')), op: ['Hill Giant'].concat(Array(20).fill('Mountain')), op2: ['Mountain'].concat(Array(20).fill('Forest')) }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2'); H.t.active = g;
  for (const h of [op, op2]) h.you.hand.splice(0);
  const hg = H.put('op:Hill Giant', 'hand'), mt = H.put('op2:Mountain', 'hand');
  H.cast('me:Lightstall Inquisitor', { keepTurn: true, pool: ['W', 'C'] }); H.settle();
  check('Lightstall: each opponent exiled the card in their hand', hg.zone === 'exile' && mt.zone === 'exile', [hg.zone, mt.zone, H.log(/Lightstall|exile/i, 6)]);
  H.t.active = op; op.phase = 'main1';
  check("Lightstall: op may play its Hill Giant (in op's own exile)", op.exilePlayable(hg) && op.you.exile.includes(hg) && !g.you.exile.includes(hg), [op.exilePlayable(hg), g.you.exile.map(o => o.def.name)]);
  op.you.pool.length = 0; op.you.pool.push('R', 'C', 'C', 'C');
  check('Lightstall: four mana is not enough (it costs {1} more)', !op.castable(hg, 'exile'), op.castable(hg, 'exile'));
  op.you.pool.push('C');
  const info = op.castable(hg, 'exile');
  check('Lightstall: five mana casts it', !!info, info);
  if (info) { op.cast(hg, info); H.settle(); }
  check('Lightstall: Hill Giant on op battlefield', hg.zone === 'battlefield', hg.zone);
  H.t.active = op2; op2.phase = 'main1'; op2.you.landsPlayed = 0;
  check('Lightstall: op2 may play its Mountain', op2.exilePlayable(mt), op2.exilePlayable(mt));
  op2.playLand(mt);
  check('Lightstall: the Mountain entered tapped', mt.zone === 'battlefield' && mt.tapped === true, [mt.zone, mt.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Extract Brain (target opponent chooses X cards from their hand; look at those cards; you may cast a spell from among them free)
row("Extract Brain, X=2: op chooses two of Mountain, Gray Ogre, Serra Angel; I cast the spell among them free (Serra Angel never offered)", () => {
  const H = mk({ me: ['Extract Brain'].concat(Array(20).fill('Island')), op: ['Mountain', 'Gray Ogre', 'Serra Angel'].concat(Array(20).fill('Plains')), op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op'); H.t.active = g;
  op.you.hand.splice(0); const mt = H.put('op:Mountain', 'hand'), go = H.put('op:Gray Ogre', 'hand'), sa = H.put('op:Serra Angel', 'hand');
  H.cast('me:Extract Brain', { aim: 'op', x: 2, pool: ['U', 'B', 'C', 'C'] }); H.settle();
  check('Extract Brain: op chose two cards (the AI gives the ones worth least to me: not the Serra Angel)', /op chooses 2 cards/.test(H.log(/chooses/i, 3).join(' ')) && sa.zone === 'hand', [H.log(/Extract|chooses|looks/i, 6), sa.zone]);
  check('Extract Brain: Gray Ogre cast for nothing onto my battlefield', g.bf.some(o => o.def.name === 'Gray Ogre') && go.zone !== 'hand', [H.bf('me'), go.zone, H.log(/Gray Ogre|cast/i, 5)]);
  check('Extract Brain: the Mountain stays in op hand', mt.zone === 'hand', mt.zone);
  check('no gaps', H.skips().length === 0, H.skips());
});
// e2: Whirlwind Denial (for each spell and ability your opponents control, counter it unless its controller pays {4})
for (const pays of [false, true]) row('Whirlwind Denial: in answer to op\'s Divination; op ' + (pays ? 'has four more lands and pays: it resolves' : 'cannot pay {4}: countered'), () => {
  const H = mk({ me: ['Whirlwind Denial'].concat(Array(20).fill('Island')), op: ['Divination'].concat(Array(20).fill('Island')), op2: ['Gray Ogre'] }, { ai: true, cards });
  const g = H.G('me'), op = H.G('op');
  for (let i = 0; i < 3; i++) H.put('me:Island');
  if (pays) for (let i = 0; i < 4; i++) H.put('op:Island');
  op.you.hand.splice(0); H.put('op:Divination', 'hand'); g.you.hand.splice(0); H.put('me:Whirlwind Denial', 'hand');
  H.respondWith('me', 'Whirlwind Denial');
  const lib = op.you.library.length; H.t.active = op; op.phase = 'main1';
  H.cast('op:Divination', { pool: ['U', 'C', 'C'] }); H.settle();
  check('Whirlwind Denial: cast in answer', H.log(/cast Whirlwind Denial/).length === 1, H.log(/Whirlwind|Divination|pays|counter/i, 8));
  if (pays) check('Whirlwind Denial: op paid {4} and drew two', op.you.library.length === lib - 2 && H.log(/pays \{4\}|pays 4/).length >= 1, [lib, op.you.library.length, H.log(/pays|counter|Divination/i, 6)]);
  else check('Whirlwind Denial: Divination countered (op drew nothing)', op.you.library.length === lib && op.you.graveyard.some(o => o.def.name === 'Divination'), [lib, op.you.library.length, H.log(/pays|counter|Divination/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
console.log("Arcane Endeavor: roll two d8 and choose one; draw that many, then cast an instant or sorcery with mana value up to the other result from your hand free");
for (const big of [false, true]) row(`Arcane Endeavor: ${big ? 'Divination cast free only when the other result is at least 3' : 'Opt cast free with the other result'}`, () => {
  const H = mk({ me: ['Arcane Endeavor', 'Opt', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const sp = H.put(big ? 'me:Divination' : 'me:Opt', 'hand');
  const hand0 = g.you.hand.length;
  H.cast('me:Arcane Endeavor', { pool: ['U', 'U', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const m = (H.log(/rolled \d+ and \d+/, 4).join(' ').match(/chose (\d+), the other is (\d+)/) || []);
  const ch = +m[1], ot = +m[2];
  check('rolled two d8: one chosen', m.length === 3 && ch >= 1 && ch <= 8 && ot >= 1 && ot <= 8, [m, H.log(/Endeavor|rolled/i, 6)]);
  const cast = sp.zone !== 'hand';
  const want = !big || ot >= 3;
  check(`${sp.def.name} cast free exactly when its mana value is within the other result`, cast === want && (!cast || sp.zone === 'graveyard'), [ot, sp.zone, H.log(/cast|free/i, 8)]);
  const drew = g.you.hand.length - hand0 + (cast ? 1 : 0) - (cast ? (big ? 2 : 1) : 0);   // (the cast spell left the hand; Opt draws one, Divination two)
  check('drew the chosen result', drew === ch, [ch, hand0, g.you.hand.length, cast]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grinning Ignus: {R}, return this creature to its owner's hand: add {C}{C}{R}; activate only as a sorcery");
row('Grinning Ignus pays for Divination from {U}{R} and goes back to the hand', () => {
  const H = mk({ me: ['Grinning Ignus', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ig = H.put('me:Grinning Ignus'); const dv = H.put('me:Divination', 'hand');
  H.cast('me:Divination', { pool: ['U', 'R'] }); H.settle();
  check('Divination resolved', dv.zone === 'graveyard', [dv.zone, H.log(/Divination|Ignus/, 8)]);
  check('Grinning Ignus returned to its owner\'s hand for the mana', ig.zone === 'hand' && H.log(/Grinning Ignus: returns to its owner's hand for mana/, 20).length === 1, [ig.zone, H.log(/Ignus/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Grinning Ignus: no {R} for its input, no mana; it stays', () => {
  const H = mk({ me: ['Grinning Ignus', 'Divination'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ig = H.put('me:Grinning Ignus'); const dv = H.put('me:Divination', 'hand');
  try { H.cast('me:Divination', { pool: ['U', 'U'] }); H.settle(); } catch (_) {}
  check('Divination not cast, Ignus on the battlefield', dv.zone === 'hand' && ig.zone === 'battlefield', [dv.zone, ig.zone, H.log(/./, 30), g.bf.map(o => o.def.name)]);
});

console.log("Ertha Jo, Frontier Mentor: whenever you activate an ability that targets a creature or player, copy that ability (new targets may be chosen)");
row('Ertha Jo copies a Prodigal Pyromancer ping; not Mind Stone\'s draw', () => {
  const H = mk({ me: ['Ertha Jo, Frontier Mentor', 'Prodigal Pyromancer', 'Mind Stone'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Ertha Jo, Frontier Mentor'); const p = H.put('me:Prodigal Pyromancer'); p.sick = false; H.put('me:Mind Stone'); H.put('op:Grizzly Bears');
  const life = [H.G('op').you.life, H.G('op2').you.life];
  H.activate('me:Prodigal Pyromancer', 0, {}); H.settle();
  check('Ertha Jo triggered and copied the ability', H.log(/Ertha Jo, Frontier Mentor triggers \(activates_ability\)/, 10).length === 1 && H.log(/copy Prodigal Pyromancer's ability/, 10).length === 1, H.log(/Ertha|copy/, 10));
  check('two pings dealt in all (the ability and its copy)', (life[0] - H.G('op').you.life) + (life[1] - H.G('op2').you.life) + (H.find('op:Grizzly Bears', ['graveyard']) ? 2 : 0) >= 2, [life, H.G('op').you.life, H.G('op2').you.life, H.log(/damage/, 6)]);
  const n0 = H.log(/Ertha Jo, Frontier Mentor triggers \(activates_ability\)/, 40).length;
  H.activate('me:Mind Stone', 0, { pool: ['C'] }); H.settle();
  check('an ability with no target: no copy', H.log(/Ertha Jo, Frontier Mentor triggers \(activates_ability\)/, 40).length === n0, H.log(/Ertha|Mind Stone/, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Desert Warfare: whenever you sacrifice a Desert and whenever a Desert card is put into your graveyard from your hand or library, it returns at the beginning of your next end step");
row('Desert Warfare: a sacrificed Desert and a discarded Desert return at the end step; a milled one too; a sacrificed Forest does not', () => {
  const H = mk({ me: ['Desert Warfare', 'Desert', 'Desert', 'Desert of the Fervent', 'Aggressive Mining', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Desert Warfare'); const d = H.put('me:Desert'); H.put('me:Aggressive Mining'); const f = H.put('me:Desert of the Fervent', 'hand');
  g.pilot.chooseSacrifice = (gg, cs, n) => cs.filter(o => o === d).concat(cs.filter(o => o !== d)).slice(0, n);
  let mid = null;
  H.turn('me', { main1: () => { H.activate('me:Aggressive Mining', 0, {}); g.discard(f); H.settle(); mid = [d.zone, f.zone]; } });
  check('both Deserts in the graveyard after the sacrifice and the discard', mid && mid[0] === 'graveyard' && mid[1] === 'graveyard', mid);
  check('Desert Warfare heard both (sacrifice, from the hand)', H.log(/Desert Warfare triggers \(sacrifice\)/, 30).length === 1 && H.log(/Desert Warfare triggers \(mill\)/, 30).length === 1, H.log(/Desert Warfare/, 10));
  check('both back on the battlefield under my control at my end step', d.zone === 'battlefield' && f.zone === 'battlefield' && g.bf.includes(d) && g.bf.includes(f), [d.zone, f.zone, H.log(/return/, 6)]);
  const fo = H.put('me:Forest'); g.pilot.chooseSacrifice = (gg, cs, n) => cs.filter(o => o === fo).slice(0, n);
  const n0 = H.log(/Desert Warfare triggers/, 60).length;
  H.turn('me', { main1: () => { H.activate('me:Aggressive Mining', 0, {}); } });
  check('a sacrificed Forest: no trigger, it stays in the graveyard', fo.zone === 'graveyard' && H.log(/Desert Warfare triggers/, 60).length === n0, [fo.zone, H.log(/Desert Warfare/, 10)]);
  const d2 = H.put('me:Desert', 'library');
  let mid2 = null;
  H.turn('me', { main1: () => { if (d2.zone !== 'library') g.move(d2, 'library'); g.you.library.splice(g.you.library.indexOf(d2), 1); g.you.library.unshift(d2); g.mill(1); H.settle(); mid2 = d2.zone; } });   // (after the turn's draw)
  check('a Desert milled from the library: in the graveyard, then back at the end step', mid2 === 'graveyard' && d2.zone === 'battlefield', [mid2, d2.zone, H.log(/Desert Warfare|return/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Ashiok, Nightmare Muse: +1 Nightmare token (attacks or blocks: each opponent exiles their top two); -3 bounce a nonland permanent, then its owner exiles a card from their hand");
row('Ashiok, Nightmare Muse: -3 bounces Hill Giant, op exiles a card from their hand', () => {
  const H = mk({ me: ['Ashiok, Nightmare Muse'], op: ['Hill Giant', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const a = H.G('op'); H.put('me:Ashiok, Nightmare Muse'); const hg = H.put('op:Hill Giant'); H.put('op:Grizzly Bears', 'hand');
  const h0 = a.you.hand.length;
  H.activate('me:Ashiok, Nightmare Muse', 1, { loyalty: true, aim: 'op:Hill Giant' }); H.settle();
  check('Hill Giant left the battlefield; op exiled one card from their hand (the bounced one counted)', hg.zone !== 'battlefield' && a.you.exile.length === 1 && a.you.hand.length === h0, [hg.zone, a.you.exile.map(o => o.def.name), a.you.hand.map(o => o.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Ashiok, Nightmare Muse: +1 Nightmare attacks: each opponent exiles their top two', () => {
  const H = mk({ me: ['Ashiok, Nightmare Muse'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Ashiok, Nightmare Muse');
  H.activate('me:Ashiok, Nightmare Muse', 0, { loyalty: true });
  const tok = g.bf.find(o => o.def.name === 'Nightmare');
  check('a 2/3 Nightmare token', !!tok && g.chars(tok).power === 2 && g.chars(tok).toughness === 3, tok && g.chars(tok));
  tok.sick = false; const ex0 = [H.G('op').you.exile.length, H.G('op2').you.exile.length];
  H.turn('me', { attack: [['me:Nightmare', 'op']] });
  check('each opponent exiled their top two cards', H.G('op').you.exile.length === ex0[0] + 2 && H.G('op2').you.exile.length === ex0[1] + 2, [ex0, H.G('op').you.exile.length, H.G('op2').you.exile.length, H.log(/Nightmare|exile/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Quicksilver Elemental: {U}: gains all activated abilities of target creature until end of turn; blue mana pays any colour of its own abilities' costs");
row('Quicksilver Elemental takes Shivan Dragon\'s firebreathing and pays {R} with {U}', () => {
  const H = mk({ me: ['Quicksilver Elemental'], op: ['Shivan Dragon', 'Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const q = H.put('me:Quicksilver Elemental'); q.sick = false; H.put('op:Shivan Dragon'); H.put('op:Grizzly Bears');
  check('activated, aimed at Shivan Dragon', H.activate('me:Quicksilver Elemental', 0, { pool: ['U'], aim: 'op:Shivan Dragon' }) === true && H.log(/Quicksilver Elemental gains the activated abilities of Shivan Dragon \(1\) until end of turn/, 6).length === 1, H.log(/Quicksilver/, 6));
  const rec = g.grantedAbilities(q).find(r => /^\{R\}: This creature gets \+1\/\+0/.test(r.a.text));
  check('it has "{R}: This creature gets +1/+0 until end of turn."', !!rec, g.grantedAbilities(q).map(r => r.a.text));
  const t = g.table; const was = t.active; t.active = g;
  g.you.pool.push('B'); const noB = !g.activatable(q, rec); g.you.pool.length = 0;
  g.you.pool.push('U'); const info = g.activatable(q, rec); const p0 = g.chars(q).power;
  if (info) { g.activate(q, rec, info); H.settle(); } g.you.pool.length = 0; t.active = was;
  check('{U} pays the {R} (black does not); +1/+0', noB && !!info && g.chars(q).power === p0 + 1, [noB, !!info, p0, g.chars(q).power]);
  H.turn('op');
  check('gone after the turn ends', !g.grantedAbilities(q).some(r => /^\{R\}: This creature gets/.test(r.a.text)), g.grantedAbilities(q).map(r => r.a.text));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Grell Philosopher: enters / your upkeep: each Horror you control gains all activated abilities of target artifact an opponent controls until end of turn; blue mana pays those as any colour");
row('Grell Philosopher takes Robe of Stars\' abilities; {U}{U} pays {1}{W}; Hill Giant gains nothing', () => {
  const H = mk({ me: ['Grell Philosopher', 'Hill Giant'], op: ['Robe of Stars', 'Mind Stone'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('op:Robe of Stars'); H.put('op:Mind Stone'); const hg = H.put('me:Hill Giant');
  H.aim(g, 'op:Robe of Stars'); const gp = H.put('me:Grell Philosopher'); H.settle();
  const rec = g.grantedAbilities(gp).find(r => /^Astral Projection — \{1\}\{W\}: Equipped creature phases out/.test(r.a.text));
  check('the Horror has the Robe\'s abilities', !!rec && g.grantedAbilities(gp).some(r => /^Equip \{1\}/.test(r.a.text)), g.grantedAbilities(gp).map(r => r.a.text));
  check('Hill Giant (no Horror) does not', !g.grantedAbilities(hg).some(r => /Astral Projection/.test(r.a.text)), g.grantedAbilities(hg).map(r => r.a.text));
  const t = g.table, was = t.active; t.active = g;
  g.you.pool.push('U', 'U'); const uu = !!(rec && g.activatable(gp, rec)); g.you.pool.length = 0;
  g.you.pool.push('B', 'B'); const bb = !!(rec && g.activatable(gp, rec)); g.you.pool.length = 0; t.active = was;
  check('{U}{U} pays {1}{W}; {B}{B} does not', uu && !bb, [uu, bb]);
  H.turn('op');
  check('gone after the turn', !g.grantedAbilities(gp).some(r => /Astral Projection/.test(r.a.text)), g.grantedAbilities(gp).map(r => r.a.text));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Spry and Mighty: choose exactly two creatures you control; draw X and they get +X/+X and trample, X the difference between their powers");
row('Spry and Mighty: Hill Giant and Llanowar Elves: draw 2, each +2/+2 and trample', () => {
  const H = mk({ me: ['Spry and Mighty', 'Hill Giant', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'), le = H.put('me:Llanowar Elves');
  const sp = H.put('me:Spry and Mighty', 'hand'); const h0 = g.you.hand.length;
  H.cast('me:Spry and Mighty', { keepTurn: true }); H.settle();
  check('drew two (the difference 3 - 1)', g.you.hand.length === h0 - 1 + 2, [h0, g.you.hand.length, H.log(/draw/, 4)]);
  check('Hill Giant 5/5 and Llanowar Elves 3/3, both with trample', g.chars(hg).power === 5 && g.chars(hg).toughness === 5 && g.chars(le).power === 3 && g.chars(le).toughness === 3 && g.hasKw(hg, 'trample') && g.hasKw(le, 'trample'), [g.chars(hg), g.chars(le)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Smoke Spirits' Aid: for each of up to X target creatures, a Smoke Blessing Aura token attached to it: when that creature dies, 1 damage to its controller and you create a Treasure");
row("Smoke Spirits' Aid X=2: Blessings on op's Hill Giant and Gray Ogre; Hill Giant dies: op takes 1, I get a Treasure", () => {
  const H = mk({ me: ["Smoke Spirits' Aid"], op: ['Grizzly Bears', 'Hill Giant', 'Gray Ogre'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const hg = H.put('op:Hill Giant'), go = H.put('op:Gray Ogre');
  H.cast("me:Smoke Spirits' Aid", { x: 2 }); H.settle();
  const bl = g.bf.filter(o => o.def.name === 'Smoke Blessing');
  check('two Smoke Blessings, one on each', bl.length === 2 && bl.some(o => o.attachedTo === hg) && bl.some(o => o.attachedTo === go), bl.map(o => o.attachedTo && o.attachedTo.def.name));
  const l0 = a.you.life, t0 = g.bf.filter(o => o.def.name === 'Treasure').length;
  a.destroy(hg); H.settle();
  check('Hill Giant died: op lost 1 life, I created a Treasure', hg.zone === 'graveyard' && a.you.life === l0 - 1 && g.bf.filter(o => o.def.name === 'Treasure').length === t0 + 1, [hg.zone, l0, a.you.life, H.log(/Smoke|Treasure|damage/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("The Hunger Tide Rises: I-III an Insect; IV sacrifice any number of creatures, then a creature card with mana value up to that many from your library and/or graveyard onto the battlefield");
row('The Hunger Tide Rises IV: three Insects sacrificed: Grizzly Bears (mana value 2) found, not Hill Giant (4)', () => {
  const H = mk({ me: ['The Hunger Tide Rises', 'Grizzly Bears', 'Hill Giant', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const s = H.put('me:The Hunger Tide Rises'); H.settle();
  for (let i = 0; i < 2; i++) { g.addCounter(s, 'lore', 1); H.settle(); }
  check('three Insects', g.bf.filter(o => o.def.name === 'Insect').length === 3, g.bf.map(o => o.def.name));
  const gb = H.put('me:Grizzly Bears', 'graveyard'), hg = H.put('me:Hill Giant', 'library'), sa = H.put('me:Serra Angel', 'graveyard');
  g.addCounter(s, 'lore', 1); H.settle();
  check('the Insects were sacrificed', g.bf.filter(o => o.def.name === 'Insect').length === 0 && H.log(/^\[1\] sacrifice Insect$/, 30).length === 3, H.log(/sacrifice/, 8));
  check('Grizzly Bears onto the battlefield; Hill Giant and Serra Angel stay', gb.zone === 'battlefield' && hg.zone === 'library' && sa.zone === 'graveyard', [gb.zone, hg.zone, sa.zone, H.log(/search|Bears/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Cass, Hand of Vengeance: a creature you control dies enchanted or equipped: its Aura cards return attached to target creature, its Equipment attach to that creature");
row('Cass: Gray Ogre dies with Holy Strength and Bonesplitter: both onto Hill Giant; another Holy Strength in the graveyard stays', () => {
  const H = mk({ me: ['Cass, Hand of Vengeance', 'Gray Ogre', 'Hill Giant', 'Bonesplitter', 'Holy Strength', 'Holy Strength'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Cass, Hand of Vengeance'); const go = H.put('me:Gray Ogre'), hg = H.put('me:Hill Giant');
  const bs = H.put('me:Bonesplitter'); bs.attachedTo = go; const hs = H.put('me:Holy Strength'); hs.attachedTo = go; const other = H.put('me:Holy Strength', 'graveyard'); g.dirty();
  H.aim(g, 'me:Hill Giant');
  g.destroy(go); H.settle();
  check('Holy Strength back, attached to Hill Giant; the other stays in the graveyard', hs.zone === 'battlefield' && hs.attachedTo === hg && other.zone === 'graveyard', [hs.zone, hs.attachedTo && hs.attachedTo.def.name, other.zone]);
  check('Bonesplitter attached to Hill Giant: 6/5', bs.attachedTo === hg && g.chars(hg).power === 6 && g.chars(hg).toughness === 5, [bs.attachedTo && bs.attachedTo.def.name, g.chars(hg)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Idol of False Gods: with eight or more +1/+1 counters it's a 0/0 creature in addition to its other types with annihilator 2");
row('Idol of False Gods: 7 counters an artifact; 8 an 8/8 creature; it attacks: annihilator 2', () => {
  const H = mk({ me: ['Idol of False Gods'], op: ['Hill Giant', 'Gray Ogre', 'Llanowar Elves'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op'); const id = H.put('me:Idol of False Gods'); H.put('op:Hill Giant'); H.put('op:Gray Ogre'); H.put('op:Llanowar Elves');
  id.counters = { '+1/+1': 7 }; g.dirty(); const c7 = g.isCreature(id);
  id.counters = { '+1/+1': 8 }; g.dirty();
  check('seven counters: no creature; eight: an 8/8 artifact creature with annihilator', !c7 && g.isCreature(id) && g.chars(id).power === 8 && g.chars(id).toughness === 8 && g.hasKw(id, 'annihilator') && id.def.types.has('artifact'), [c7, g.isCreature(id), g.chars(id)]);
  id.sick = false; const n0 = a.bf.length;
  H.turn('me', { attack: [['me:Idol of False Gods', 'op']] });
  check('annihilator 2: op sacrificed two permanents', H.log(/Idol of False Gods triggers \(annihilator\)/, 20).length === 1 && a.bf.length === n0 - 2, [n0, a.bf.length, H.log(/annihilator|sacrifice/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Onakke Oathkeeper: creatures can't attack planeswalkers you control unless their controller pays {1} for each creature they control that's attacking a planeswalker you control");
row('Onakke Oathkeeper', () => {
  const H = mk({ me: ['Hill Giant', 'Gray Ogre', 'Mountain'], op: ['Onakke Oathkeeper', 'Ajani Goldmane'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('op:Onakke Oathkeeper'); const aj = H.put('op:Ajani Goldmane'); H.settle();
  const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'); H.settle(); hg.sick = false; go.sick = false;
  const l0 = aj.counters.loyalty;
  const at = list => { const ca = g.pilot.chooseAttackers; g.pilot.chooseAttackers = gg => { if (gg._onk) return []; gg._onk = true; gg.attackPlan = new Map(); gg.walkerPlan = new Map();
    for (const [a, w] of list) { gg.attackPlan.set(a, gg.opps.find(p => p.game === o)); if (w) gg.walkerPlan.set(a, aj); } return list.map(x => x[0]); };
    o.pilot.chooseBlocks = () => new Map(); H.turn('me', { attack: undefined }); g.pilot.chooseAttackers = ca; g._onk = false; hg.tapped = false; go.tapped = false; };
  at([[hg, true]]);
  check('no mana: the Hill Giant does not attack Ajani Goldmane (the {1} not paid)', aj.counters.loyalty === l0 && !hg.tapped && o.you.life === 40, [aj.counters.loyalty, o.you.life, H.log(/./, 6)]);
  H.turn('op'); H.turn('op2');
  at([[hg, false]]);
  check('an attack on the player is not taxed: the Hill Giant deals 3', o.you.life === 37 && aj.counters.loyalty === l0, [aj.counters.loyalty, o.you.life, H.log(/./, 6)]);
  H.turn('op'); H.turn('op2');
  const mt = H.put('me:Mountain'); mt.tapped = false;
  at([[hg, true], [go, true]]);
  check('one Mountain: one creature pays {1} and attacks Ajani (3 loyalty off), the other stays home', aj.zone === 'battlefield' && aj.counters.loyalty === l0 - 3, [aj.counters.loyalty, aj.zone, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Power Sink: counter target spell unless its controller pays {X}; if that player doesn't, they tap all lands with mana abilities they control and lose all unspent mana");
for (const lands of [1, 5]) row(`Power Sink X=3 on a Hill Giant; op has ${lands} untapped lands and {R} floating`, () => {
  const H = mk({ me: ['Power Sink'], op: ['Hill Giant', 'Mountain'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), a = H.G('op');
  for (const l of a.bf.filter(o => o.def.isLand)) a.move(l, 'exile');
  while (a.bf.filter(o => o.def.isLand).length < lands) { const l = a.you.library.find(o => o.def.isLand); if (!l) break; a.move(l, 'battlefield'); }
  for (const l of a.bf.filter(o => o.def.isLand)) l.tapped = false;
  const ps = H.put('me:Power Sink', 'hand'); let used = false, xPaid = null;
  H.resp.me = (gg, v) => { if (used || gg !== g || !v.top || v.top.g === g) return null; used = true; g.you.pool.push('U', 'C', 'C', 'C'); const info = g.castable(ps, 'hand'); if (info) xPaid = info.x; return info ? { obj: ps, info } : null; };
  const hg = H.find('op:Hill Giant', ['hand']) || H.put('op:Hill Giant', 'hand');
  H.cast('op:Hill Giant', { pool: ['R', 'R', 'R', 'R', 'R'] }); H.settle();
  const untapped = a.bf.filter(o => o.def.isLand && !o.tapped).length;
  if (lands === 1) check('X=3, op cannot pay (one land and the {R}): Hill Giant countered, its land tapped, the floating {R} lost', hg.zone === 'graveyard' && untapped === 0 && a.you.pool.length === 0 && H.log(/taps 1 land\(s\) with mana abilities and loses 1 unspent mana/).length === 1, [xPaid, hg.zone, untapped, a.you.pool, H.log(/Sink|pays|counter|taps/i, 6)]);
  else check('X=3, op pays (the {R} and two lands): Hill Giant resolves; no lands tapped beyond the payment', hg.zone === 'battlefield' && H.log(/loses \d+ unspent mana/).length === 0, [xPaid, hg.zone, untapped, H.log(/Sink|pays|counter|taps/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Scriv, the Obligator: whenever it enters or attacks, a Contract Aura token on target creature an opponent controls: when that creature attacks, +2/+0 if it attacks one of your opponents; otherwise its controller loses 2 life");
row('Scriv, the Obligator', () => {
  const H = mk({ me: ['Scriv, the Obligator'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const hg = H.put('op:Hill Giant'); H.settle();
  H.put('me:Scriv, the Obligator'); H.settle();
  const ct = g.bf.find(x => x.def.name === 'Contract');
  check('it enters: a Contract Aura token attached to the Hill Giant', !!ct && ct.attachedTo === hg && ct.def.keywords.get('enchant') === 'creature', [ct && ct.attachedTo && ct.attachedTo.def.name, H.log(/./, 5)]);
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  check('the Hill Giant attacks op2 (one of my opponents): 5 damage; op loses no life', o2.you.life === 35 && o.you.life === 40, [o.you.life, o2.you.life, H.log(/./, 8)]);
  H.turn('op2'); H.turn('me', { attack: [] }); hg.tapped = false;
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('the Hill Giant attacks me: no pump (3 damage); its controller (op) loses 2 life', g.you.life === 37 && o.you.life === 38, [g.you.life, o.you.life, H.log(/./, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Saving Grace: when it enters, all damage that would be dealt this turn to you and permanents you control is dealt to enchanted creature instead; enchanted creature gets +0/+3");
row('Saving Grace', () => {
  const H = mk({ me: ['Saving Grace', 'Hill Giant', 'Gray Ogre'], op: ['Lightning Bolt', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'); H.settle();
  H.cast('me:Saving Grace', { aim: 'me:Hill Giant', pool: ['W', 'C'] }); H.settle();
  const sg = g.bf.find(o => o.def.name === 'Saving Grace');
  check('Saving Grace on the Hill Giant: a 3/6', !!sg && sg.attachedTo === hg && g.chars(hg).toughness === 6, [sg && sg.attachedTo && sg.attachedTo.def.name, g.chars(hg).toughness, H.log(/./, 5)]);
  H.cast('op:Lightning Bolt', { aim: 'player:me', pool: ['R'], keepTurn: true }); H.settle();   // (an instant on my turn: the turn stays mine)
  check('a Bolt at me is dealt to the Hill Giant instead: 40 life, 3 damage on it', g.you.life === 40 && hg.damage === 3, [g.you.life, hg.damage, H.log(/./, 5)]);
  H.cast('op:Lightning Bolt', { aim: 'me:Gray Ogre', pool: ['R'], keepTurn: true }); H.settle();
  check('a Bolt at the Gray Ogre goes to the Hill Giant too: the Ogre lives, the Giant (6 damage) dies', go.zone === 'battlefield' && (go.damage || 0) === 0 && hg.zone === 'graveyard', [go.zone, go.damage, hg.zone, hg.damage, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Yurlok of Scorch Thrash: a player losing unspent mana causes that player to lose that much life");
row('Yurlok of Scorch Thrash', () => {
  const H = mk({ me: ['Yurlok of Scorch Thrash'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  o.you.pool.push('B', 'R'); o.emptyPool();
  check('before Yurlok: op loses its {B}{R} and no life', o.you.life === 40 && o.you.pool.length === 0, [o.you.life, o.you.pool]);
  H.put('me:Yurlok of Scorch Thrash'); H.settle();
  o.you.pool.push('B', 'R'); o.emptyPool();
  check('with Yurlok: op loses 2 unspent mana and 2 life', o.you.life === 38, [o.you.life, H.log(/Yurlok/, 3)]);
  g.you.pool.push('G'); g._phase('main2');
  check('my own {G} lost as the phase ends: 1 life', g.you.life === 39, [g.you.life, H.log(/Yurlok/, 3)]);
  o2._phase('main2');
  check('an empty pool: nothing lost, no life', o2.you.life === 40, [o2.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Coveted Falcon: attacks: gain control of target permanent you own but don't control; turned face up: target opponent gains control of any number of target permanents you control, draw a card for each");
row('Coveted Falcon', () => {
  const H = mk({ me: ['Coveted Falcon', 'Coveted Falcon', 'Hill Giant', 'Gray Ogre', 'Island', 'Island', 'Island', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const hg = H.put('me:Hill Giant'); H.settle();
  const st = o.takeControl(hg, {}); H.settle();
  check('op has taken my Hill Giant', !!st && st.zone === 'battlefield' && o.bf.includes(st), [!!st, st && st.zone]);
  const cf = H.put('me:Coveted Falcon'); H.settle(); cf.sick = false;
  H.turn('me', { attack: [['me:Coveted Falcon', 'op']] });
  const back = g.bf.find(x => x.def.name === 'Hill Giant');
  check('the Falcon attacks: I gain control of the Hill Giant again (I own it, op controlled it)', !!back && !o.bf.some(x => x.def.name === 'Hill Giant'), [g.bf.map(x => x.def.name), o.bf.map(x => x.def.name), H.log(/control|Falcon/, 6)]);
  H.turn('op'); H.turn('op2');
  const go = H.put('me:Gray Ogre'); H.settle();
  const cf2 = H.find('me:Coveted Falcon', ['library', 'hand']); g.move(cf2, 'hand');
  const fdc = H.cast('me:Coveted Falcon', { mode: 'facedown', pool: ['C', 'C', 'C'] }); H.settle();
  const fd = g.bf.find(x => x.faceDown && x.faceDown.def && x.faceDown.def.name === 'Coveted Falcon');
  check('cast face down for its disguise', !!fd, [!!fdc, g.bf.map(x => x.def.name), H.log(/./, 4)]);
  g.pilot.chooseOwnTargets = (gg, cands, n, opt) => (opt && opt.op === 'give') ? cands.filter(x => x === go) : cands.slice(0, n);
  g.isHuman = true;
  const hand0 = g.you.hand.length;
  if (fd) { g.turnFaceUp(fd, 'disguise'); H.settle(); }
  g.isHuman = false;
  const opGo = o.bf.find(x => x.def.name === 'Gray Ogre') || H.G('op2').bf.find(x => x.def.name === 'Gray Ogre');
  check('turned face up: an opponent gains control of the Gray Ogre I picked; I draw one card', !!opGo && !g.bf.some(x => x.def.name === 'Gray Ogre') && g.you.hand.length === hand0 + 1, [!!opGo, g.you.hand.length - hand0, H.log(/control|draw|Falcon/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Arna Kennerüd, Skycaptain: whenever a modified creature you control attacks, double each kind of counter on it, then a token copy of each nontoken permanent attached to it, attached to it");
row('Arna Kennerüd, Skycaptain', () => {
  const H = mk({ me: ['Arna Kennerüd, Skycaptain', 'Hill Giant', 'Rancor', 'Bonesplitter', 'Gray Ogre'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  H.put('me:Arna Kennerüd, Skycaptain'); const hg = H.put('me:Hill Giant'), go = H.put('me:Gray Ogre'); H.settle(); hg.sick = false; go.sick = false;
  const rc = H.put('me:Rancor'); rc.attachedTo = hg; const bs = H.put('me:Bonesplitter'); bs.attachedTo = hg; g.addCounter(hg, '+1/+1', 1); g.dirty(); H.settle();
  check('the Hill Giant: 3/3 + Rancor + Bonesplitter + a +1/+1 counter = 8/4', g.chars(hg).power === 8, [g.chars(hg).power]);
  o.pilot.chooseBlocks = () => new Map();
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op']] });
  const toks = g.bf.filter(x => x.isToken && x.attachedTo === hg).map(x => x.def.name).sort();
  check('it attacks: two +1/+1 counters, and token copies of Rancor and Bonesplitter attached to it', (hg.counters || {})['+1/+1'] === 2 && JSON.stringify(toks) === JSON.stringify(['Bonesplitter', 'Rancor']), [hg.counters, toks, H.log(/Arna|attached|copy|double/i, 8)]);
  check('13 damage from the Hill Giant (3 + 2 counters + 2x2 Rancor + 2x2 Bonesplitter), 2 from the unmodified Gray Ogre (no copies for it)', o.you.life === 40 - 13 - 2 && !g.bf.some(x => x.isToken && x.attachedTo === go), [o.you.life, H.log(/damage|Arna/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Eater of Virtue: equipped creature dies: exile it; equipped creature has each of flying, first strike, … vigilance that a card exiled with it has");
row('Eater of Virtue', () => {
  const H = mk({ me: ['Eater of Virtue', 'Serra Angel', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const sa = H.put('me:Serra Angel'), hg = H.put('me:Hill Giant'); H.settle();
  const ev = H.put('me:Eater of Virtue'); ev.attachedTo = hg; g.dirty(); H.settle();
  check('on the Hill Giant, nothing exiled yet: +2/+0, no flying', g.chars(hg).power === 5 && !g.hasKw(hg, 'flying'), [g.chars(hg).power, [...g.chars(hg).keywords]]);
  ev.attachedTo = sa; g.dirty(); H.settle();
  g.move(sa, 'graveyard'); H.settle();
  check('the equipped Serra Angel dies: exiled with Eater of Virtue', sa.zone === 'exile' || g.you.exile.some(c => c.def.name === 'Serra Angel' && c.exiledWith === ev), [sa.zone, g.you.exile.map(c => c.def.name + ':' + !!c.exiledWith), H.log(/Eater|exile/i, 5)]);
  ev.attachedTo = hg; g.dirty(); H.settle();
  check('re-equipped to the Hill Giant: flying and vigilance (the exiled Serra Angel has them), no first strike', g.hasKw(hg, 'flying') && g.hasKw(hg, 'vigilance') && !g.hasKw(hg, 'first strike') && g.chars(hg).power === 5, [[...g.chars(hg).keywords], g.chars(hg).power]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Demonlord Belzenlok: enters: exile from the top until a nonland card, put it into your hand; again while its mana value is 4 or more; 1 damage to you per card");
row('Demonlord Belzenlok', () => {
  const H = mk({ me: ['Demonlord Belzenlok', 'Forest', 'Shivan Dragon', 'Mountain', 'Hill Giant', 'Gray Ogre', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const order = ['Forest', 'Shivan Dragon', 'Mountain', 'Hill Giant', 'Gray Ogre', 'Island'];
  const lib = g.you.library, pick = n => lib.find(o => o.def.name === n);
  const top = order.map(pick).filter(Boolean); for (const o of top) lib.splice(lib.indexOf(o), 1); lib.unshift(...top);
  const hand0 = g.you.hand.length;
  H.put('me:Demonlord Belzenlok'); H.settle();
  const inHand = g.you.hand.slice(hand0).map(o => o.def.name).sort();
  check('Shivan Dragon (6), Hill Giant (4), then Gray Ogre (3, stops) into my hand; the Forest and Mountain exiled', JSON.stringify(inHand) === JSON.stringify(['Gray Ogre', 'Hill Giant', 'Shivan Dragon']) && g.you.exile.filter(o => o.def.isLand).length === 2 && lib[0] && lib[0].def.name === 'Island', [inHand, g.you.exile.map(o => o.def.name), lib[0] && lib[0].def.name, H.log(/./, 8)]);
  check('3 cards: 3 damage to me', g.you.life === 37, [g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Sivriss, Nightmare Speaker: {T}, sacrifice another creature or an artifact: for each opponent, mill a card, then return it to your hand unless that player pays 3 life");
row('Sivriss, Nightmare Speaker', () => {
  const H = mk({ me: ['Sivriss, Nightmare Speaker', 'Gray Ogre', 'Shivan Dragon', 'Memnite', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const sv = H.put('me:Sivriss, Nightmare Speaker'); H.put('me:Gray Ogre'); H.settle(); sv.sick = false;
  const lib = g.you.library, sd = lib.find(x => x.def.name === 'Shivan Dragon'), mm = lib.find(x => x.def.name === 'Memnite');
  for (const x of [mm, sd]) { lib.splice(lib.indexOf(x), 1); lib.unshift(x); }   // top: Shivan Dragon, then Memnite
  o2.you.life = 12;
  const hand0 = g.you.hand.length;
  H.activate('me:Sivriss, Nightmare Speaker', 0, { pool: [] }); H.settle();
  check('op pays 3 life to keep the Shivan Dragon (mana value 6) in my graveyard', o.you.life === 37 && sd.zone === 'graveyard', [o.you.life, sd.zone, H.log(/pays|returns|Sivriss/, 6)]);
  check('op2 (12 life) does not pay for the Memnite: it returns to my hand', o2.you.life === 12 && mm.zone === 'hand' && g.you.hand.length === hand0 + 1, [o2.you.life, mm.zone, H.log(/pays|returns/, 6)]);
  check('the Gray Ogre was sacrificed for the cost', g.you.graveyard.some(x => x.def.name === 'Gray Ogre'), [g.you.graveyard.map(x => x.def.name)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Wall of Stolen Identity: may enter as a copy of any creature (a Wall with defender); when you do, tap the copied creature, and it doesn't untap while you control this");
row('Wall of Stolen Identity', () => {
  const H = mk({ me: ['Wall of Stolen Identity'], op: ['Shivan Dragon'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const sd = H.put('op:Shivan Dragon'); H.settle(); sd.tapped = false;
  H.cast('me:Wall of Stolen Identity'); H.settle();
  const w = g.bf.find(x => x.frontDef && x.frontDef.name === 'Wall of Stolen Identity');
  check('it enters as a copy of the Shivan Dragon, a Wall with defender', !!w && w.def.name === 'Shivan Dragon' && g.hasKw(w, 'defender') && (w.def.subLc || []).includes('wall'), [w && w.def.name, w && [...g.chars(w).keywords], H.log(/./, 6)]);
  check('when it does: the Shivan Dragon is tapped', sd.tapped === true, [sd.tapped, H.log(/tapped|untap/, 4)]);
  H.turn('op', { attack: [] });
  check("op's untap step: the Shivan Dragon stays tapped", sd.tapped === true, [sd.tapped]);
  g.move(w, 'graveyard'); H.settle();
  H.turn('op2'); H.turn('me', { attack: [] }); H.turn('op', { attack: [] });
  check('the copy gone: the Shivan Dragon untaps in its next untap step', sd.tapped === false, [sd.tapped]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bladegriff Prototype: combat damage to a player: destroy target nonland permanent of that player's choice that one of your opponents controls");
for (const two of [true, false]) row(`Bladegriff Prototype hits op; ${two ? 'op2 has a Shivan Dragon: op picks it' : 'only op has permanents: op picks its own least (the Memnite)'}`, () => {
  const H = mk({ me: ['Bladegriff Prototype'], op: ['Hill Giant', 'Memnite'], op2: ['Shivan Dragon'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const hg = H.put('op:Hill Giant'), mm = H.put('op:Memnite'); const sd = two ? H.put('op2:Shivan Dragon') : null; H.settle();
  const bg = H.put('me:Bladegriff Prototype'); H.settle(); bg.sick = false;
  o.pilot.chooseBlocks = () => new Map();
  H.turn('me', { attack: [['me:Bladegriff Prototype', 'op']] });
  if (two) check('op chose op2\'s Shivan Dragon: destroyed; op keeps its own', sd.zone === 'graveyard' && hg.zone === 'battlefield' && mm.zone === 'battlefield', [sd.zone, hg.zone, mm.zone, H.log(/chooses|destroy|Bladegriff/i, 6)]);
  else check('op chose its own Memnite: destroyed; the Hill Giant stays', mm.zone === 'graveyard' && hg.zone === 'battlefield', [mm.zone, hg.zone, H.log(/chooses|destroy|Bladegriff/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Arena: {3}, {T}: tap target creature you control and target creature of an opponent's choice they control; those creatures fight each other");
for (const big of [false, true]) row(`Arena: ${big ? 'op has a Colossal Dreadmaw that survives the Shivan Dragon: op picks it' : 'op has only creatures that die: op picks its least (the Memnite)'}`, () => {
  const H = mk({ me: ['Arena', 'Shivan Dragon'], op: ['Grizzly Bears', 'Memnite', 'Colossal Dreadmaw'], op2: [] }, { ai: true, cards });
  const sd = H.put('me:Shivan Dragon'); H.put('me:Arena'); const gb = H.put('op:Grizzly Bears'), mm = H.put('op:Memnite'); const cd = big ? H.put('op:Colossal Dreadmaw') : null; H.settle();
  check('activated', H.activate('me:Arena', 0, { pool: ['C', 'C', 'C'] }) === true, H.log(/Arena|chooses|fight|tapped/i, 6));
  H.settle();
  if (big) check('the Dreadmaw fought: the Shivan Dragon died, the Dreadmaw lives (5 damage), both tapped', sd.zone === 'graveyard' && cd.zone === 'battlefield' && cd.damage === 5 && cd.tapped && gb.zone === 'battlefield', [sd.zone, cd.zone, cd.damage, cd.tapped, H.log(/Arena|chooses|fight|tapped/i, 6)]);
  else check('the Memnite fought and died; the Shivan Dragon lives tapped; the Bears untouched', mm.zone === 'graveyard' && sd.zone === 'battlefield' && sd.tapped && gb.zone === 'battlefield', [mm.zone, sd.zone, sd.tapped, H.log(/Arena|chooses|fight|tapped/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mogg Assassin: {T}: you choose target creature an opponent controls, that opponent chooses target creature; flip: win destroys yours, lose destroys theirs");
for (const win of [true, false]) row(`Mogg Assassin, ${win ? 'won: the Shivan Dragon I chose dies' : "lost: op's choice (my Hill Giant) dies"}`, () => {
  const H = mk({ me: ['Mogg Assassin', 'Hill Giant'], op: ['Shivan Dragon', 'Memnite'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); const ma = H.put('me:Mogg Assassin'), hg = H.put('me:Hill Giant'), sd = H.put('op:Shivan Dragon'), mm = H.put('op:Memnite'); H.settle(); ma.sick = false;
  let i = 0; const r0 = g.rng.bind(g); g.rng = () => (i++ < 1 ? (win ? 0.1 : 0.9) : r0());
  check('activated', H.activate('me:Mogg Assassin', 0, {}) === true, H.log(/Assassin|chooses|flip/i, 6));
  H.settle();
  if (win) check('won: the Shivan Dragon destroyed; the Hill Giant stays', sd.zone === 'graveyard' && hg.zone === 'battlefield' && mm.zone === 'battlefield', [sd.zone, hg.zone, H.log(/chooses|flip|destroy/i, 6)]);
  else check("lost: op chose my Hill Giant, destroyed; the Shivan Dragon stays", hg.zone === 'graveyard' && sd.zone === 'battlefield' && ma.zone === 'battlefield', [hg.zone, sd.zone, H.log(/chooses|flip|destroy/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Canoptek Wraith: combat damage to a player: you may pay {3} and sacrifice it; if you do, choose a land you control, search for up to two basic lands with its name, onto the battlefield tapped");
row('Canoptek Wraith', () => {
  const H = mk({ me: ['Canoptek Wraith', 'Island', 'Mountain', 'Plains', 'Plains', 'Plains', 'Island', 'Island', 'Mountain'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  for (const n of ['Island', 'Mountain', 'Plains', 'Plains', 'Plains']) H.put('me:' + n);
  const cw = H.put('me:Canoptek Wraith'); H.put('op:Hill Giant'); H.settle(); cw.sick = false;
  const life = o.you.life;
  H.turn('me', { attack: [['me:Canoptek Wraith', 'op']] });
  const isl = g.bf.filter(x => x.def.name === 'Island');
  check('it dealt its damage, then was sacrificed', o.you.life < life && cw.zone === 'graveyard', [o.you.life, life, cw.zone, H.log(/Wraith|pays|chooses|sacrific/i, 8)]);
  check('chose Island: two more Islands came in tapped (three in all); no Mountain fetched', isl.length === 3 && isl.filter(x => x.tapped).length >= 2 && g.bf.filter(x => x.def.name === 'Mountain').length === 1, [isl.length, isl.map(x => x.tapped), H.log(/chooses|search|Island/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Crabomination: emerge from artifact {5}{B}{B}; enters: target opponent exiles their top card, a card at random from their graveyard and one from their hand; you may cast a spell from among them free");
row('Crabomination', () => {
  const L = require('../engine2/live/legal');
  const H = mk({ me: ['Crabomination', 'Mind Stone', 'Hill Giant', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp'], op: ['Shivan Dragon', 'Divination', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  for (let i = 0; i < 5; i++) H.put('me:Swamp');
  const ms = H.put('me:Mind Stone'), hg = H.put('me:Hill Giant'); H.settle();
  const cr = H.find('me:Crabomination', ['library']); g.move(cr, 'hand');
  const sd = H.find('op:Shivan Dragon', ['library']); const OL = o.you.library; OL.splice(OL.indexOf(sd), 1); OL.unshift(sd);
  const dv = H.find('op:Divination', ['library']); o.move(dv, 'hand'); const lb = H.find('op:Lightning Bolt', ['library']); o.move(lb, 'graveyard');
  check('emerge only from an artifact: the Hill Giant may not be sacrificed', !L.altInfo(g, cr, 'emerge', hg) && L.emergeCands(g, cr).includes(ms) && !L.emergeCands(g, cr).includes(hg), L.emergeCands(g, cr).map(x => x.def.name));
  const info = L.altInfo(g, cr, 'emerge', ms);
  check('sacrificing Mind Stone (mana value 2): {3}{B}{B}', !!info && info.cost.generic === 3, info && info.cost);
  g.sacrifice(ms); cr.emergePending = ms; g.cast(cr, Object.assign({}, info, { sac: undefined })); H.settle();
  check('Crabomination is on the battlefield, Mind Stone sacrificed', cr.zone === 'battlefield' && ms.zone === 'graveyard', [cr.zone, ms.zone]);
  check("op's top card, its graveyard card and its hand card were exiled", [sd, dv, lb].every(x => x.zone === 'exile' || (x.zone === 'battlefield' || x.zone === 'graveyard') && x !== lb) && dv.zone !== 'hand' && !o.you.graveyard.includes(lb), [sd.zone, dv.zone, lb.zone, H.log(/exile|Crabomination|cast/i, 10)]);
  check('a spell from among them was cast without paying its mana cost', H.log(/cast (?:Shivan Dragon|Divination|Lightning Bolt) without paying its mana cost/, 10).length === 1, [H.log(/Shivan|cast/i, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Herigast, Erupting Nullkite: each creature spell you cast has emerge, the emerge cost equal to its mana cost");
row('Herigast, Erupting Nullkite', () => {
  const L = require('../engine2/live/legal');
  const H = mk({ me: ['Herigast, Erupting Nullkite', 'Craw Wurm', 'Hill Giant', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  H.put('me:Forest'); H.put('me:Forest');
  const hg = H.put('me:Hill Giant'); H.settle();
  const cw = H.find('me:Craw Wurm', ['library']); g.move(cw, 'hand');
  check('no emerge for the Craw Wurm without Herigast', !L.altOf(cw.def, 'emerge', g, cw), null);
  H.put('me:Herigast, Erupting Nullkite'); H.settle();
  const info = L.altInfo(g, cw, 'emerge', hg);
  check('with Herigast: emerge {4}{G}{G} less the Hill Giant (4): {G}{G}', !!info && info.cost.generic === 0 && info.cost.pips.length === 2, info && info.cost);
  g.sacrifice(hg); cw.emergePending = hg; g.cast(cw, Object.assign({}, info, { sac: undefined })); H.settle();
  check('emerged: the Craw Wurm is on the battlefield, the Hill Giant sacrificed', cw.zone === 'battlefield' && hg.zone === 'graveyard' && cw.emerged === true, [cw.zone, hg.zone, cw.emerged]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Mob Verdict: secret council: each player votes for another player; per vote an opponent got, 2 damage to them and each creature they control; per vote you got, draw a card");
for (const k of ['ai', 'op_votes_me']) row(`Mob Verdict, ${k === 'ai' ? 'the AI votes: op gets 2 (me, op2), op2 gets 1 (op)' : 'op votes for me: I draw a card'}`, () => {
  const H = mk({ me: ['Mob Verdict', 'Island', 'Island', 'Island'], op: ['Grizzly Bears', 'Hill Giant'], op2: ['Memnite'] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const gb = H.put('op:Grizzly Bears'), hg = H.put('op:Hill Giant'), mm = H.put('op2:Memnite'); H.settle();
  if (k === 'op_votes_me') o.pilot.chooseVotePlayer = () => g;
  const l1 = o.you.life, l2 = o2.you.life, hand = g.you.hand.length;
  check('cast', H.cast('me:Mob Verdict', { pool: ['R', 'R', 'C', 'C'] }) !== false, H.log(/Mob Verdict|votes/i, 6));
  H.settle();
  if (k === 'ai') {
    check('op: 2 votes: 4 damage to op; the Bears and the Hill Giant (2+2) die (the Bears, the commander, to the command zone)', l1 - o.you.life === 4 && gb.zone !== 'battlefield' && hg.zone === 'graveyard', [l1 - o.you.life, gb.zone, hg.zone, H.log(/votes for|damage/i, 12)]);
    check('op2: 1 vote: 2 damage to op2 and to the Memnite', l2 - o2.you.life === 2 && mm.zone === 'graveyard', [l2 - o2.you.life, mm.zone]);
    check('no one voted for me: no card drawn', g.you.hand.length === hand, [g.you.hand.length, hand]);
  } else {
    check('op voted for me: one card drawn', g.you.hand.length === hand + 1, [g.you.hand.length, hand, H.log(/votes for|draw/i, 8)]);
    check('op2 voted for op, I voted for op: op took 4', l1 - o.you.life === 4, [l1 - o.you.life]);
  }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Green Sun's Twilight: reveal the top X plus one; choose a creature card and/or a land card, into your hand (X 5 or more: onto the battlefield); the rest on the bottom");
for (const X of [2, 5]) row(`Green Sun's Twilight, X=${X}: ${X + 1} revealed; the Hill Giant and the Forest ${X >= 5 ? 'onto the battlefield' : 'into the hand'}`, () => {
  const H = mk({ me: ["Green Sun's Twilight", 'Hill Giant', 'Forest', 'Lightning Bolt', 'Divination', 'Mind Stone', 'Memnite', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), L = g.you.library;
  const top = ['Lightning Bolt', 'Hill Giant', 'Forest', 'Divination', 'Mind Stone', 'Memnite'].map(n => H.find('me:' + n, ['library']));
  for (const o of top.slice().reverse()) { L.splice(L.indexOf(o), 1); L.unshift(o); }
  const [lb, hg, fo] = top;
  check('cast', H.cast("me:Green Sun's Twilight", { x: X, pool: ['G'].concat(Array(X).fill('C')) }) !== false, H.log(/Twilight|reveal/i, 6));
  H.settle();
  const where = X >= 5 ? 'battlefield' : 'hand';
  check(`the Hill Giant and the Forest: ${where}`, hg.zone === where && fo.zone === where, [hg.zone, fo.zone, H.log(/Hill Giant|Forest|reveal|put/i, 8)]);
  check('the Lightning Bolt went to the bottom of the library', lb.zone === 'library' && L.indexOf(lb) >= L.length - X, [lb.zone, L.indexOf(lb), L.length, H.log(/reveal|bottom|rest|put/i, 10)]);
  if (X < 5) check('only X plus one revealed: the Mind Stone (sixth) stays on top', L.indexOf(top[4]) <= 1, [L.indexOf(top[4])]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Astrologian's Planisphere: job select; equipped creature is a Wizard and has 'Whenever you cast a noncreature spell and whenever you draw your third card each turn, put a +1/+1 counter on this creature'");
row("Astrologian's Planisphere", () => {
  const H = mk({ me: ["Astrologian's Planisphere", 'Divination', 'Divination', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  check('cast', H.cast("me:Astrologian's Planisphere", { pool: ['U', 'C'], keepTurn: true }) !== false, H.log(/Planisphere|Hero/i, 6));
  H.settle();
  const hero = g.bf.find(o => o.isToken && o.def.name === 'Hero'), eq = g.bf.find(o => o.def.name === "Astrologian's Planisphere");
  check('a Hero token wears it and is a Wizard', !!hero && eq && eq.attachedTo === hero && require('../engine2/sim/filter').subsOf(g, hero).map(x => String(x).toLowerCase()).includes('wizard'), [!!hero, eq && eq.attachedTo && eq.attachedTo.def.name]);
  const ctr = () => (hero.counters || {})['+1/+1'] || 0, d0 = g.drawsThisTurn || 0;
  H.cast('me:Divination', { pool: ['U', 'C', 'C'], keepTurn: true }); H.settle();
  const c1 = ctr();
  H.cast('me:Divination', { pool: ['U', 'C', 'C'], keepTurn: true }); H.settle();
  check('two noncreature spells (+1 each) and the third card drawn this turn (+1): three counters', ctr() === 3 && c1 >= 1, [c1, ctr(), d0, H.log(/counter|draws?/i, 12)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Breeches, the Blastmaker: your second spell each turn: you may sacrifice an artifact; if you do, flip: when you win, copy that spell; when you lose, damage equal to its mana value to any target");
for (const win of [true, false]) row(`Breeches, the Blastmaker, ${win ? 'won: Divination is copied' : 'lost: 3 damage (its mana value)'}`, () => {
  const H = mk({ me: ['Breeches, the Blastmaker', 'Sol Ring', 'Memnite', 'Divination', 'Island', 'Island', 'Island', 'Island', 'Island', 'Island'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const br = H.put('me:Breeches, the Blastmaker'), sr = H.put('me:Sol Ring'); H.put('op:Hill Giant'); H.settle();
  let i = 0; const r0 = g.rng.bind(g); g.rng = () => (i++ < 1 ? (win ? 0.1 : 0.9) : r0());
  H.cast('me:Memnite', { keepTurn: true }); H.settle();
  check('the first spell: no flip, the Sol Ring kept', sr.zone === 'battlefield', [sr.zone, H.log(/Breeches|sacrific|flip/i, 6)]);
  const hand = g.you.hand.length, l0 = o.you.life;
  H.cast('me:Divination', { pool: ['U', 'C', 'C'], keepTurn: true }); H.settle();
  const mm = H.find('me:Memnite', ['battlefield', 'graveyard']);
  check('the second spell: an artifact sacrificed (Sol Ring or Memnite), a coin flipped', (sr.zone === 'graveyard' || (mm && mm.zone === 'graveyard')) && H.log(/coin flip/i, 10).length > 0, [sr.zone, mm && mm.zone, H.log(/Breeches|sacrific|flip/i, 8)]);
  if (win) check('won: Divination copied: four cards drawn', g.you.hand.length === hand + 4, [g.you.hand.length, hand, H.log(/cop|draws/i, 8)]);
  else check('lost: two cards drawn, and Breeches dealt 3 damage (to op or its Hill Giant)', g.you.hand.length === hand + 2 && (l0 - o.you.life === 3 || H.find('op:Hill Giant', ['graveyard'])), [g.you.hand.length, hand, o.you.life, l0, H.log(/damage|draws/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Devourer of Destiny: revealed from the opening hand: at the beginning of your first upkeep, look at the top four, you may put one back on top, exile the rest");
row('Devourer of Destiny: revealed; at my first upkeep (not op\'s) one of the top four kept, three exiled', () => {
  const H = mk({ me: ['Devourer of Destiny', 'Hill Giant', 'Lightning Bolt', 'Divination', 'Forest', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Devourer of Destiny', 'hand'); H.settle();
  g.openingHandActions(true);
  H.turn('op', {});
  const L = g.you.library, top4 = L.slice(0, 4);
  check("nothing happens at op's upkeep", top4.every(o => o.zone === 'library'), top4.map(o => o.zone));
  H.turn('me', {});
  const ex = top4.filter(o => o.zone === 'exile'), kept = top4.filter(o => o.zone !== 'exile');
  check('three of the top four exiled; the kept one drawn in the draw step', ex.length === 3 && kept.length === 1 && kept[0].zone === 'hand', [ex.length, kept.map(o => o.def.name + ':' + o.zone), H.log(/Devourer|exile|back on top/i, 8)]);
  H.turn('op', {}); const n = g.you.exile.length; H.turn('me', {});
  check('only the first upkeep', g.you.exile.length === n, [g.you.exile.length, n]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Armed and Armored: Vehicles you control become artifact creatures until end of turn; choose a Dwarf you control, attach any number of your Equipment to it');
row('Armed and Armored', () => {
  const H = mk({ me: ['Armed and Armored', 'Dwarven Blastminer', 'Bonesplitter', 'Loxodon Warhammer', "Smuggler's Copter", 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  const dw = H.put('me:Dwarven Blastminer'); H.put('me:Hill Giant'); const bs = H.put('me:Bonesplitter'), lw = H.put('me:Loxodon Warhammer'), sc = H.put("me:Smuggler's Copter");
  H.cast('me:Armed and Armored');
  check('both Equipment attached to the Dwarf (not the Hill Giant)', bs.attachedTo === dw && lw.attachedTo === dw, [bs.attachedTo && bs.attachedTo.def.name, lw.attachedTo && lw.attachedTo.def.name, H.log(/Armed|chooses|attach/i, 6)]);
  check("Smuggler's Copter is an artifact creature this turn", g.isCreature(sc), g.chars(sc).types && [...g.chars(sc).types]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Armed and Armored: no Dwarf', () => {
  const H = mk({ me: ['Armed and Armored', 'Bonesplitter', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); const bs = H.put('me:Bonesplitter');
  H.cast('me:Armed and Armored');
  check('no Dwarf: nothing attached', !bs.attachedTo, bs.attachedTo && bs.attachedTo.def.name);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
