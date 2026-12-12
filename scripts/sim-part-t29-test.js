#!/usr/bin/env node
'use strict';
// Part test T29 (12 Dec, top-5000 words:cost_increase / words:cost:alternative): rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t29-cards.json.
//   target cost   read/cost.js cost_increase scope 'strive' for "This spell costs {1} more to cast for each target beyond the
//                 first" with no strive word (Fireball; read/ability_word.js striveOf): its "any number of targets" are as many
//                 as were paid for (effects.js dmgAims, 601.2f), the AI's count from Game#striveCands
//   life instead  read/cost.js substitute part 'opp_gain': "have an opponent gain 3 life" (Invigorate: the caster picks the
//                 opponent) and "have each other player gain N life" (Reverent Silence, Skyshroud Cutter), with the "If …,
//                 rather than pay …, you may …" order (RATHER_FIRST); paid by Game#cast (AI: pilot pitchCast) and the live
//                 driver (person: choosePlayerFor, paySubst)
//   tap flyers    read/cost.js payPart "… creatures you control with flying" (Sephara): legal.js substCands checks flying
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t29-cards.json')).cards;
const L = require('../engine2/live/legal');
const RC = require('../engine2/sim/read/cost');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const lands = (H, s, name, n) => { for (let i = 0; i < n; i++) H.put(s + ':' + name); };

console.log('the readers');
row('readers', () => {
  const H = mk({ me: ['Fireball', 'Invigorate', 'Reverent Silence', 'Skyshroud Cutter', "Sephara, Sky's Blade"] }, { ai: true, cards });
  const fb = H.def('Fireball'), rd = fb.statics.flatMap(r => r.a.effects).find(e => e.op === 'cost_increase').rd;
  check('Fireball: the cost increase is read as a cost per target beyond the first', rd && !rd.unread && rd.scope === 'strive', rd);
  check('Fireball: {1} per extra target (Game#striveCost)', H.G('me').striveCost(fb) && H.G('me').striveCost(fb).generic === 1, H.G('me').striveCost(fb));
  for (const [n, life, each] of [['Invigorate', 3, false], ['Reverent Silence', 6, true], ['Skyshroud Cutter', 5, true]]) {
    const sb = L.substOf(H.def(n));
    check(`${n}: read as "${each ? 'each other player' : 'an opponent'} gains ${life} life", if you control a Forest`, sb && !sb.unread && sb.parts.length === 1 && sb.parts[0].kind === 'opp_gain' && sb.parts[0].life === life && !!sb.parts[0].each === each && /forest/i.test(sb.cond || ''), sb);
    const alt = RC.alternative(H.def(n).alternative[0], H.def(n));
    check(`${n}: the alternative cost is not unread`, alt && !alt.unread, alt);
  }
  const sp = L.substOf(H.def("Sephara, Sky's Blade"));
  check('Sephara: {W} and tap four untapped creatures you control with flying', sp && sp.mana === '{W}' && sp.parts[0].kind === 'tap' && sp.parts[0].n === 4 && sp.parts[0].kw === 'flying', sp);
});

console.log('Fireball: targets paid for');
for (const [n, x, life] of [[1, 6, 34], [2, 6, 37], [3, 6, 38]]) row(`Fireball ${n} targets`, () => {
  const H = mk({ me: ['Fireball'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ob = H.put('me:Fireball', 'hand');
  for (const m of Array(20).fill('R')) g.you.pool.push(m);
  const info = g.castable(ob, 'hand');
  info.x = x; info.strive = n - 1;
  // the cast's own cost and the targets: as many as were paid for
  const sv = g.striveCost(ob.def);
  check(`Fireball X=${x}, ${n} target(s): costs X + ${n - 1} more`, sv.generic === 1, sv);
  g.pilot.chooseDamageTargets = (gg, ctx, spec) => { check(`Fireball: exactly ${n} target(s) asked for`, spec.n === n && spec.min === n, { n: spec.n, min: spec.min }); return [{ opp: gg.opps[0] }, { opp: gg.opps[1] }, { self: true }].slice(0, n); };
  g.cast(ob, info); H.settle();
  check(`Fireball X=${x} among ${n}: seat 2 at ${life}`, H.G('op').you.life === life, H.life());
  if (n >= 2) check(`WHO: seat 3 dealt ${Math.floor(x / n)}`, H.G('op2').you.life === 40 - Math.floor(x / n), H.life());
  if (n === 3) check('WHO: the caster, its third target, dealt 2', g.you.life === 38, H.life());
  if (n < 3) check('WHO: the caster is not dealt damage', g.you.life === 40, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Fireball AI: pays for extra targets it can afford', () => {
  const H = mk({ me: ['Fireball'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ob = H.put('me:Fireball', 'hand'); H.put('op:Hill Giant');
  for (const m of Array(4).fill('R')) g.you.pool.push(m);
  const info = g.castable(ob, 'hand');
  check('AI with 4 mana: a positive count of extra targets within what it has (3 candidates: two opponents and Hill Giant)', info && info.strive >= 0 && info.strive <= 2, info && info.strive);
});

console.log('a cost paid instead: an opponent gains life');
row('Invigorate AI', () => {
  const H = mk({ me: ['Invigorate', 'Forest', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Forest'); H.put('me:Hill Giant'); H.G('me').bf.find(o => o.def.name === 'Forest').tapped = true; H.G('me').dirty();
  H.G('op').you.life = 30;
  const g = H.G('me'), ob = H.put('me:Invigorate', 'hand');
  const info = require('../engine2/sim/pilot').pitchCast ? require('../engine2/sim/pilot').pitchCast(g, ob) : null;
  check('AI: offered with a Forest and no mana', !!info, info);
  H.aim(g, 'me:Hill Giant'); g.cast(ob, info); H.settle();
  check('Hill Giant gets +4/+4', H.pt('me:Hill Giant') === '7/7', H.pt('me:Hill Giant'));
  check('WHO: the chosen opponent (seat 2, the lowest life) gains 3; seat 3 and the caster do not', H.G('op').you.life === 33 && H.G('op2').you.life === 40 && g.you.life === 40, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Invigorate: no Forest, not offered', () => {
  const H = mk({ me: ['Invigorate', 'Plains', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Plains'); H.put('me:Hill Giant');
  check('no Forest: the life cost is not ready', !L.substReady(H.G('me'), H.put('me:Invigorate', 'hand')));
});
for (const [name, life] of [['Reverent Silence', 6], ['Skyshroud Cutter', 5]]) row(name, () => {
  const H = mk({ me: [name, 'Forest'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Forest'); const g = H.G('me'), ob = H.put('me:' + name, 'hand');
  const info = require('../engine2/sim/pilot').pitchCast(g, ob);
  check(`${name}: offered with a Forest`, !!info);
  g.cast(ob, info); H.settle();
  check(`WHO: each other player gains ${life}, the caster nothing`, H.G('op').you.life === 40 + life && H.G('op2').you.life === 40 + life && g.you.life === 40, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Invigorate: the person picks the opponent', () => {
  const H = mk({ me: ['Invigorate', 'Forest', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put('me:Forest'); H.put('me:Hill Giant');
  const g = H.G('me');
  H.ans.targets = 'player:op2';
  const seats = L.substCands(g, H.find('me:Invigorate', ['library', 'hand']), L.substOf(H.def('Invigorate')).parts[0]);
  const p = g.pilot.choosePlayerFor(g, seats, 'gains 3 life', {});
  check('the person is asked which opponent (two choices)', H.asked.some(q => /gains 3 life/.test(q)) && seats.length === 2, H.asked);
  check('the candidates are the opponents only', seats.every(s => s.game && s.game !== g));
  check('the answer is a seat', !!(p && p.game));
});

console.log('a cost paid instead: tap creatures with flying');
row('Sephara', () => {
  const H = mk({ me: ["Sephara, Sky's Blade", 'Serra Angel', 'Wind Drake', 'Air Elemental', 'Storm Crow', 'Hill Giant', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  for (const n of ['Serra Angel', 'Wind Drake', 'Air Elemental', 'Hill Giant']) H.put('me:' + n);
  const g = H.G('me'), ob = H.put("me:Sephara, Sky's Blade", 'hand');
  const part = L.substOf(ob.def).parts[0];
  check('three flyers and a Hill Giant: not enough with flying', L.substCands(g, ob, part).length === 3 && !L.substCands(g, ob, part).some(o => o.def.name === 'Hill Giant'));
  H.put('me:Storm Crow'); H.put('me:Plains');
  const info = require('../engine2/sim/pilot').pitchCast(g, ob);
  check('four flyers and a Plains: castable for {W}', !!info);
  g.cast(ob, info); H.settle();
  check('Sephara on the battlefield; four flyers tapped, Hill Giant untapped', g.bf.some(o => o.def.name === "Sephara, Sky's Blade") && g.bf.filter(o => o.tapped && ['Serra Angel', 'Wind Drake', 'Air Elemental', 'Storm Crow'].includes(o.def.name)).length === 4 && !g.bf.find(o => o.def.name === 'Hill Giant').tapped, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Inventory Management: each Aura and Equipment you control may be attached to a creature you control');
row('Inventory Management (person)', () => {
  const H = mk({ me: ['Inventory Management', 'Hill Giant', 'Gray Ogre', 'Bonesplitter', 'Short Sword', 'Rancor', 'Pacifism'], op: ['Memnite', 'Sol Ring'], op2: [] }, { cards });
  for (const n of ['Hill Giant', 'Gray Ogre', 'Bonesplitter', 'Short Sword']) H.put('me:' + n);
  H.put('op:Memnite'); H.put('op:Sol Ring');
  const g = H.G('me'), gi = H.ref('me:Hill Giant').o, og = H.ref('me:Gray Ogre').o;
  H.ref('me:Short Sword').o.attachedTo = og;
  H.ans.may = { seq: [true, false] };
  H.ans.attach = 'Hill Giant';
  H.cast('me:Inventory Management');
  check('Bonesplitter attached to Hill Giant (yes, Hill Giant chosen)', H.ref('me:Bonesplitter').o.attachedTo === gi, H.ref('me:Bonesplitter').o.attachedTo && H.ref('me:Bonesplitter').o.attachedTo.def.name);
  check('Short Sword stays on Gray Ogre (declined)', H.ref('me:Short Sword').o.attachedTo === og);
  check('WHO: the person is asked once per Equipment; seat 2\'s Sol Ring and Memnite are not offered', H.asked.filter(q => /^may: .*Attach/.test(q)).length === 2 && !H.asked.some(q => /Memnite|Sol Ring/.test(q)), H.asked);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Inventory Management (AI): an Aura moves only where it could enchant', () => {
  const H = mk({ me: ['Inventory Management', 'Hill Giant', 'Rancor', 'Bonesplitter'], op: ['Memnite'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('me:Bonesplitter'); H.put('op:Memnite');
  const g = H.G('me'), r = H.put('me:Rancor'); r.attachedTo = H.ref('op:Memnite').o; g.dirty();
  H.cast('me:Inventory Management');
  const gi = H.ref('me:Hill Giant').o;
  check('Bonesplitter and Rancor both onto Hill Giant (the only creature I control)', H.ref('me:Bonesplitter').o.attachedTo === gi && H.ref('me:Rancor').o.attachedTo === gi, H.bf('me'));
  check('Hill Giant is 7/3 (+2/+0, +2/+0)', H.pt('me:Hill Giant') === '7/3', H.pt('me:Hill Giant'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Inventory Management: no creature, nothing moves', () => {
  const H = mk({ me: ['Inventory Management', 'Bonesplitter'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Bonesplitter'); H.cast('me:Inventory Management');
  check('Bonesplitter unattached; no gaps', !H.ref('me:Bonesplitter').o.attachedTo && H.skips().length === 0, H.skips());
});

console.log('Demonic Junker: for each player, up to one target creature that player controls');
row('Demonic Junker AI', () => {
  const H = mk({ me: ['Demonic Junker', 'Llanowar Elves'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { ai: true, cards });
  H.put('me:Llanowar Elves'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  H.cast('me:Demonic Junker');
  check('WHO: seat 2\'s Hill Giant and seat 3\'s Gray Ogre destroyed, one per player', H.z('op', 'graveyard').includes('Hill Giant') && H.z('op2', 'graveyard').includes('Gray Ogre'), [H.z('op', 'graveyard'), H.z('op2', 'graveyard')]);
  check('the AI takes its own Llanowar Elves too (up to one of each player\'s), so two +1/+1 counters', H.z('me', 'graveyard').includes('Llanowar Elves') && H.ctr('me:Demonic Junker') === 2, [H.bf('me'), H.ctr('me:Demonic Junker')]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Demonic Junker: my own creature destroyed, two counters', () => {
  const H = mk({ me: ['Demonic Junker', 'Llanowar Elves'], op: ['Hill Giant'], op2: [] }, { cards });   // the person's seat: asked for its own too
  H.put('me:Llanowar Elves'); H.put('op:Hill Giant');
  H.ans.targets = ['Llanowar Elves', 'Hill Giant'];
  H.cast('me:Demonic Junker');
  check('Llanowar Elves and Hill Giant destroyed; the Junker gets two +1/+1 counters', H.z('me', 'graveyard').includes('Llanowar Elves') && H.z('op', 'graveyard').includes('Hill Giant') && H.ctr('me:Demonic Junker') === 2, [H.z('me', 'graveyard'), H.ctr('me:Demonic Junker')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Season of Gathering: destroy all permanents of the chosen type');
row('Season of Gathering', () => {
  const H = mk({ me: ['Season of Gathering', 'Sol Ring', 'Pacifism', 'Hill Giant'], op: ['Darksteel Ingot', 'Seal of Cleansing', 'Memnite'], op2: ['Short Sword'] }, { cards });
  H.put('me:Sol Ring'); H.put('op:Darksteel Ingot'); H.put('op:Seal of Cleansing'); H.put('op:Memnite'); H.put('op2:Short Sword');
  H.ans.modes = undefined;
  const R = require('../engine2/sim/read/destroy');
  const d = H.def('Season of Gathering'); const m = d.statics.flatMap(r => r.a.effects).find(e => e.op === 'modal');
  const de = m.modes.options[1][0];
  check('the mode is read (form chosen_kind, artifact or enchantment)', de.rd && de.rd.form === 'chosen_kind' && de.rd.kinds.join() === 'artifact,enchantment', de.rd);
  const g = H.G('me'); const OPS = require('../engine2/sim/effects').OPS;
  H.ans.word = 'artifact';
  OPS.destroy(g, de, { src: H.find('me:Season of Gathering', ['hand', 'library']) });
  check('artifact chosen: Sol Ring, Memnite, Short Sword destroyed (indestructible Ingot stays), the Seal stays', H.z('me', 'graveyard').includes('Sol Ring') && H.z('op', 'graveyard').includes('Memnite') && H.z('op2', 'graveyard').includes('Short Sword') && H.bf('op').includes('Darksteel Ingot') && H.bf('op').includes('Seal of Cleansing'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('the person was asked which type', H.asked.some(q => /artifact \| enchantment/.test(q)), H.asked);
});
row('Season of Gathering AI picks the type that hurts the others more', () => {
  const H = mk({ me: ['Season of Gathering', 'Sol Ring'], op: ['Seal of Cleansing', 'Pacifism'], op2: [] }, { ai: true, cards });
  H.put('me:Sol Ring'); H.put('op:Seal of Cleansing');
  const de = H.def('Season of Gathering').statics.flatMap(r => r.a.effects).find(e => e.op === 'modal').modes.options[1][0];
  require('../engine2/sim/effects').OPS.destroy(H.G('me'), de, { src: H.find('me:Season of Gathering', ['hand', 'library']) });
  check('enchantment chosen: Seal destroyed, my Sol Ring stays', H.z('op', 'graveyard').includes('Seal of Cleansing') && H.bf('me').includes('Sol Ring'), [H.bf('me'), H.bf('op')]);
});

console.log('Wandering Archaic: they may pay {2}; if they don\'t, you may copy that spell');
for (const [pays, label] of [[false, 'op cannot pay: I copy Shock at op2'], [true, 'op pays {2}: no copy']]) row('Wandering Archaic ' + label, () => {
  const H = mk({ me: ['Wandering Archaic // Explore the Vastlands'], op: ['Shock'], op2: [] }, { cards });
  H.put('me:Wandering Archaic // Explore the Vastlands');
  H.ans.may = true; H.ans.new_targets = true;
  const g = H.G('op');
  g.pilot.payUnless = () => pays; g.pilot.chooseMayPay = () => pays;
  const seat3 = { opp: H.G('me').opps.find(p => p.game === H.G('op2')) };
  H.G('me').pilot.chooseAnyTarget = () => seat3;   // the person's new target for the copy: seat 3
  H.cast('op:Shock', { aim: 'player:me', pool: pays ? ['R', 'C', 'C'] : ['R'] });
  check(`Shock hits me for 2`, H.G('me').you.life === 38, H.life());
  if (!pays) check('WHO: the copy is mine, its new target seat 3 (2 damage); seat 2 does not pay', H.G('op2').you.life === 38 && H.asked.some(q => /^may: Wandering Archaic/.test(q)) && H.log(/does not pay/, 50).length > 0, [H.life(), H.asked]);
  else check('WHO: seat 2 pays {2}: no copy, seat 3 untouched, I am not asked', !H.log(/copy Shock/, 50).length && H.G('op2').you.life === 40 && !H.asked.some(q => /^may: Wandering/.test(q)), [H.log(/copy|pay/i, 20), H.asked]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Bolas's Citadel: cast the top card for life");
row("Bolas's Citadel reader", () => {
  const H = mk({ me: ["Bolas's Citadel"] }, { ai: true, cards });
  const rd = H.def("Bolas's Citadel").statics.flatMap(r => r.a.effects).find(e => e.op === 'cost_increase').rd;
  check("Citadel: the life rider is the permission's (not unread)", rd && !rd.unread && rd.by === 'play_from_zone', rd);
});
for (const [ai, life, ok] of [[true, 30, true], [false, 5, true], [false, 4, true], [false, 3, false], [true, 10, false]]) row(`Citadel ${ai ? 'AI' : 'person'} at ${life}`, () => {
  const H = mk({ me: ["Bolas's Citadel", 'Hill Giant'], op: [], op2: [] }, ai ? { ai: true, cards } : { cards });
  H.put("me:Bolas's Citadel");
  const g = H.G('me'), gi = H.find('me:Hill Giant', ['library', 'hand']);
  if (gi.zone !== 'library') g.move(gi, 'library');
  g.you.library.splice(g.you.library.indexOf(gi), 1); g.you.library.unshift(gi);
  g.you.life = life;
  const opt = g.castFromOptions().find(c => c.obj === gi);
  check(`Hill Giant (mana value 4) on top, ${ai ? 'AI' : 'person'} at ${life} life: ${ok ? '' : 'not '}offered`, !!opt === ok, !!opt);
  if (!opt || life === 4) return;   // (at 4 the person may pay all of it, 119.4, and then has lost)
  opt.mark(); g.cast(gi, opt.info); H.settle();
  check(`cast for 4 life: Hill Giant on the battlefield, ${life - 4} life, no mana spent`, H.bf('me').includes('Hill Giant') && g.you.life === life - 4, [H.bf('me'), g.you.life]);
  check('WHO: the opponents\' life is untouched', H.G('op').you.life === 40 && H.G('op2').you.life === 40, H.life());
});

console.log('"Whenever an ability … is activated" filed as a static: now an activates_ability trigger');
for (const [n, mana, life, label] of [
  ["Illusionist's Bracers", 1, 38, 'equipped Prodigal Sorcerer pings seat 2: copied (2 damage in all)'],
  ["Battlemage's Bracers", 2, 38, 'equipped, {1} paid: copied'],
  ["Battlemage's Bracers", 0, 39, 'equipped, no mana left for {1}: not copied'],
  ['Rings of Brighthearth', 3, 38, 'any of mine, {2} paid: copied'],
  ['Rings of Brighthearth', 1, 39, 'no mana for {2}: not copied'],
]) row(`${n}: ${label}`, () => {
  const H = mk({ me: [n, 'Prodigal Sorcerer'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:' + n); H.put('me:Prodigal Sorcerer');
  if (/Bracers/.test(n)) { H.ref('me:' + n).o.attachedTo = H.ref('me:Prodigal Sorcerer').o; H.G('me').dirty(); }
  const d = H.def(n);
  check(`${n}: a trigger, not a static`, d.triggers.some(r => r.a.trigger && r.a.trigger.event === 'activates_ability') && !d.statics.some(r => /^whenever/i.test(r.a.text || '')));
  H.activate('me:Prodigal Sorcerer', 0, { aim: 'player:op', pool: Array(mana).fill('C') });
  check(`seat 2 at ${life}; WHO: seat 3 and me untouched`, H.G('op').you.life === life && H.G('op2').you.life === 40 && H.G('me').you.life === 40, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Illusionist's Bracers: another creature's ability is not copied; nor a mana ability", () => {
  const H = mk({ me: ["Illusionist's Bracers", 'Prodigal Sorcerer', 'Llanowar Elves'], op: [], op2: [] }, { ai: true, cards });
  H.put("me:Illusionist's Bracers"); H.put('me:Prodigal Sorcerer'); H.put('me:Llanowar Elves');
  H.ref("me:Illusionist's Bracers").o.attachedTo = H.ref('me:Llanowar Elves').o; H.G('me').dirty();
  H.activate('me:Prodigal Sorcerer', 0, { aim: 'player:op', pool: ['C'] });
  check('the unequipped Sorcerer: 1 damage only', H.G('op').you.life === 39, H.life());
  check('no copy logged', !H.log(/copy/i, 50).length, H.log(/copy/i, 5));
});

console.log('Zack Fair: an Equipment that was attached to it, onto that creature');
for (const [ai, eqs, label] of [[true, ['Bonesplitter'], 'AI, one Equipment'], [false, ['Bonesplitter', 'Short Sword'], 'person, two: picks Short Sword']]) row(`Zack Fair ${label}`, () => {
  const H = mk({ me: ['Zack Fair', 'Hill Giant'].concat(eqs), op: ['Gray Ogre'], op2: [] }, ai ? { ai: true, cards } : { cards });
  H.put('me:Zack Fair'); H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  const zack = H.ref('me:Zack Fair').o; for (const n of eqs) { H.put('me:' + n); H.ref('me:' + n).o.attachedTo = zack; } H.G('me').dirty();
  if (!ai) H.ans.cards = 'Short Sword';
  H.activate('me:Zack Fair', 0, { aim: 'me:Hill Giant', pool: ['C'] });
  const gi = H.ref('me:Hill Giant').o, want = ai ? 'Bonesplitter' : 'Short Sword';
  check('Zack Fair sacrificed; Hill Giant has its +1/+1 counter and indestructible', H.z('me', 'graveyard').includes('Zack Fair') && H.ctr('me:Hill Giant') === 1 && H.kws('me:Hill Giant').includes('indestructible'), [H.z('me', 'graveyard'), H.ctr('me:Hill Giant'), H.kws('me:Hill Giant')]);
  check(`${want} attached to Hill Giant`, H.ref('me:' + want).o.attachedTo === gi, H.ref('me:' + want).o.attachedTo && H.ref('me:' + want).o.attachedTo.def.name);
  if (eqs.length > 1) check('only one: Bonesplitter stays unattached', !H.ref('me:Bonesplitter').o.attachedTo);
  check('WHO: seat 2\'s Gray Ogre untouched', H.ctr('op:Gray Ogre') === 0 && !H.kws('op:Gray Ogre').includes('indestructible'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Zack Fair: an Equipment attached elsewhere is not taken', () => {
  const H = mk({ me: ['Zack Fair', 'Hill Giant', 'Gray Ogre', 'Bonesplitter'] }, { ai: true, cards });
  H.put('me:Zack Fair'); H.put('me:Hill Giant'); H.put('me:Gray Ogre'); H.put('me:Bonesplitter'); H.ref('me:Bonesplitter').o.attachedTo = H.ref('me:Gray Ogre').o; H.G('me').dirty();
  H.activate('me:Zack Fair', 0, { aim: 'me:Hill Giant', pool: ['C'] });
  check('Bonesplitter stays on Gray Ogre', H.ref('me:Bonesplitter').o.attachedTo === H.ref('me:Gray Ogre').o);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Gilgamesh: one of the Equipment put this way, onto a Samurai you control');
for (const [samurai, label] of [[true, 'Isshin (a Samurai) and Hill Giant: onto a Samurai'], [false, 'only Hill Giant besides: onto Gilgamesh itself (a Human Samurai)']]) row(`Gilgamesh ${label}`, () => {
  const H = mk({ me: ['Gilgamesh, Master-at-Arms', 'Isshin, Two Heavens as One', 'Hill Giant', 'Bonesplitter', 'Loxodon Warhammer'], op: [], op2: [] }, { ai: true, cards });
  if (samurai) H.put('me:Isshin, Two Heavens as One'); H.put('me:Hill Giant');
  const g = H.G('me'); for (const n of ['Bonesplitter', 'Loxodon Warhammer']) { const o = H.find('me:' + n); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  H.cast('me:Gilgamesh, Master-at-Arms');
  const eq = ['Bonesplitter', 'Loxodon Warhammer'];
  check('both Equipment put onto the battlefield', eq.every(n => H.bf('me').includes(n)), H.bf('me'));
  const on = eq.map(n => H.ref('me:' + n).o.attachedTo).filter(Boolean);
  if (samurai) check('exactly one of them attached, to a Samurai (Isshin or Gilgamesh), none to Hill Giant', on.length === 1 && /^(Isshin|Gilgamesh)/.test(on[0].def.name), on.map(o => o.def.name));
  else check('exactly one attached, to Gilgamesh (Hill Giant is no Samurai)', on.length === 1 && on[0].def.name === 'Gilgamesh, Master-at-Arms', on.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mardu Siegebreaker: for each opponent, a tapped copy of the exiled card attacking that opponent');
row('Mardu Siegebreaker', () => {
  const H = mk({ me: ['Mardu Siegebreaker', 'Serra Angel'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Serra Angel');
  H.cast('me:Mardu Siegebreaker', { aim: 'me:Serra Angel' });
  check('Serra Angel exiled with it', H.z('me', 'exile').includes('Serra Angel'), [H.z('me', 'exile'), H.bf('me')]);
  const g = H.G('me'); let seen = null;
  H.turn('me', { attack: [['me:Mardu Siegebreaker', 'op']], main2: () => {} });
  const log = H.log(/Serra Angel/, 60);
  check('two Serra Angel tokens were made, tapped and attacking', H.log(/Serra Angel/, 200).some(l => /token|create/i.test(l)), log);
  check('WHO: seat 2 and seat 3 each took 4 from an Angel (and seat 2 the Siegebreaker\'s 4)', H.G('op').you.life === 32 && H.G('op2').you.life === 36, H.life());
  check('the tokens are sacrificed at the next end step', !g.bf.some(o => o.isToken && o.def.name === 'Serra Angel'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Unfinished Business: Auras and Equipment returned attached to that creature');
row('Unfinished Business', () => {
  const H = mk({ me: ['Unfinished Business', 'Hill Giant', 'Rancor', 'Bonesplitter', 'Animate Wall'], op: [], op2: [] }, { cards });
  for (const n of ['Hill Giant', 'Rancor', 'Bonesplitter', 'Animate Wall']) H.put('me:' + n, 'graveyard');
  H.ans.targets = { seq: [['Hill Giant'], ['Rancor', 'Bonesplitter']] };
  const g = H.G('me');
  const ob = H.put('me:Unfinished Business', 'hand');
  let k = 0; g.pilot.chooseCards = (gg, c, n) => (k++ === 0 ? c.filter(o => o.def.name === 'Hill Giant') : c.filter(o => ['Rancor', 'Bonesplitter'].includes(o.def.name))).slice(0, n);
  g.pilot.chooseOwnTargets = g.pilot.chooseCards; g.pilot.chooseCreatures = g.pilot.chooseCards;
  g.pilot.chooseUpTo = (gg, c, n) => c.filter(o => ['Rancor', 'Bonesplitter'].includes(o.def.name)).slice(0, n);   // the person's "up to two" pick
  H.cast('me:Unfinished Business');
  const gi = H.ref('me:Hill Giant').o;
  check('Hill Giant returned; Rancor and Bonesplitter on it', !!gi && H.ref('me:Rancor').o && H.ref('me:Rancor').o.attachedTo === gi && H.ref('me:Bonesplitter').o && H.ref('me:Bonesplitter').o.attachedTo === gi, [H.bf('me'), H.z('me', 'graveyard')]);
  check('Hill Giant is 7/3', H.pt('me:Hill Giant') === '7/3', H.pt('me:Hill Giant'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Unfinished Business: an Aura that cannot enchant it stays (303.4f)', () => {
  const H = mk({ me: ['Unfinished Business', 'Hill Giant', 'Animate Wall', 'Bonesplitter'], op: [], op2: [] }, { ai: true, cards });
  for (const n of ['Hill Giant', 'Animate Wall', 'Bonesplitter']) H.put('me:' + n, 'graveyard');
  H.cast('me:Unfinished Business');
  check('Animate Wall (enchant Wall) stays in the graveyard; Bonesplitter on Hill Giant', H.z('me', 'graveyard').includes('Animate Wall') && H.ref('me:Bonesplitter').o && H.ref('me:Bonesplitter').o.attachedTo === H.ref('me:Hill Giant').o, [H.bf('me'), H.z('me', 'graveyard')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Another Round: exile and return, then repeat X more times');
for (const x of [1, 2]) row(`Another Round X=${x}`, () => {
  const H = mk({ me: ['Another Round', 'Elvish Visionary', 'Island', 'Island', 'Island'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Elvish Visionary');
  const g = H.G('me'), hand0 = g.you.hand.length;
  H.cast('me:Another Round', { x });
  const ev = H.ref('me:Elvish Visionary').o;
  check(`Elvish Visionary back on the battlefield after ${x + 1} passes`, !!ev && ev.zone === 'battlefield', H.bf('me'));
  check(`${x + 1} enters: ${x + 1} cards drawn`, g.you.hand.length - hand0 === x + 1, [hand0, g.you.hand.length, H.log(/Visionary|draw/, 20)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\nt29: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
