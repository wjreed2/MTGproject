#!/usr/bin/env node
'use strict';
// Part test T323 (14 Dec): faults earlier agents found and left. Rows played on the three-seat table of
// scripts/sim-seat-harness.js (person's seat `me`, or every seat an AI with ai: true). Real cards; rows + IR in
// scripts/fixtures/parts/t323-cards.json.
//   601.2c        Game#castable: an instant or sorcery with a target it must choose is not cast with no legal one (Assassinate)
//   gy_target     read/exile.js rd.bfToo: "target creatures from the battlefield and/or creature cards from graveyards" (Angel of Serenity)
//   host_auras    read/exile.js: "Exile enchanted creature and all Auras attached to it" (Flickerform)
//   kws           read/grant_ability.js: 'have haste and "{T}: …"': haste a static grant, not an effect of the tap (Arlinn's emblem)
//   tap or untap  effects.js modal (at resolve): the AI picks by the target's state (Elder Druid)
//   ctlMay        read/exile.js: "Its controller may exile it with an aegis counter on it" asks the target's controller (Livio)
//   lock          scripts/playtest-card-lock.js filterWordGaps: objects the effect's own reader takes whole (Kang Dynasty, Triangle of War)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const L = require('./playtest-card-lock');
const cards = require(path.join(__dirname, 'fixtures/parts/t323-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

console.log('Assassinate: "Destroy target tapped creature" (601.2c: no legal target, not cast)');
row('Assassinate: nothing tapped anywhere: not castable, stays in hand', () => {
  const H = mk({ me: ['Assassinate'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards, ai: true });
  H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  check('Assassinate (none tapped): not cast', H.cast('me:Assassinate') === null);
  check('Assassinate (none tapped): in hand, creatures untouched', H.z('me', 'hand').includes('Assassinate') && H.bf('op').includes('Hill Giant') && H.bf('op2').includes('Gray Ogre'), [H.z('me', 'hand'), H.bf('op'), H.bf('op2')]);
});
row('Assassinate: op2\'s tapped creature is the only target (WHO: op\'s untapped one stays)', () => {
  const H = mk({ me: ['Assassinate'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards, ai: true });
  H.put('op:Hill Giant'); H.put('op2:Gray Ogre'); H.ref('op2:Gray Ogre').o.tapped = true;
  check('Assassinate (one tapped): cast', !!H.cast('me:Assassinate'));
  check('Assassinate: Gray Ogre destroyed, Hill Giant stays', H.z('op2', 'graveyard').includes('Gray Ogre') && H.bf('op').includes('Hill Giant'), [H.bf('op'), H.z('op2', 'graveyard')]);
  check('Assassinate: no gaps', H.skips().length === 0, H.skips());
});
row('Assassinate: the person cannot cast it with nothing tapped either', () => {
  const H = mk({ me: ['Assassinate', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { cards });
  H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  check('Assassinate (person, none tapped): not castable', H.cast('me:Assassinate') === null);
});

console.log('Angel of Serenity: "exile up to three other target creatures from the battlefield and/or creature cards from graveyards" (rd.bfToo)');
row('Angel of Serenity: two opponents\' creatures and a graveyard card exiled; they return to their owners\' hands when it leaves', () => {
  const H = mk({ me: ['Angel of Serenity', 'Memnite'], op: ['Hill Giant'], op2: ['Gray Ogre', 'Memnite'] }, { cards, ai: true });
  H.put('me:Memnite'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre'); H.put('op2:Memnite', 'graveyard');
  H.cast('me:Angel of Serenity');
  check('Angel: op\'s Hill Giant and op2\'s Gray Ogre left the battlefield for exile', !H.bf('op').includes('Hill Giant') && H.z('op', 'exile').includes('Hill Giant') && H.z('op2', 'exile').includes('Gray Ogre'), [H.bf('op'), H.bf('op2'), H.z('op', 'exile'), H.z('op2', 'exile')]);
  check('Angel: op2\'s Memnite card exiled from the graveyard', H.z('op2', 'exile').includes('Memnite') && !H.z('op2', 'graveyard').includes('Memnite'), [H.z('op2', 'exile'), H.z('op2', 'graveyard')]);
  check('Angel: the AI does not exile its own Memnite', H.bf('me').includes('Memnite'), H.bf('me'));
  H.G('me').move(H.ref('me:Angel of Serenity').o, 'graveyard'); H.settle();
  check('Angel leaves: the exiled cards go to their OWNERS\' hands', H.z('op', 'hand').includes('Hill Giant') && H.z('op2', 'hand').includes('Gray Ogre') && H.z('op2', 'hand').includes('Memnite'), [H.z('op', 'hand'), H.z('op2', 'hand')]);
  check('Angel: no gaps', H.skips().length === 0, H.skips());
});
row('Angel of Serenity: a hexproof creature is no target', () => {
  const H = mk({ me: ['Angel of Serenity'], op: ['Gladecover Scout'], op2: [] }, { cards, ai: true });
  H.put('op:Gladecover Scout');
  H.cast('me:Angel of Serenity');
  check('Angel: Gladecover Scout (hexproof) stays', H.bf('op').includes('Gladecover Scout'), H.bf('op'));
});

console.log('Flickerform: "Exile enchanted creature and all Auras attached to it. At the beginning of the next end step, return that card …"');
row('Flickerform: the host and every Aura on it are exiled; the host returns at the end step, then the Auras attached to it', () => {
  const H = mk({ me: ['Flickerform', 'Hill Giant', 'Pacifism'], op: ['Gray Ogre'], op2: [] }, { cards, ai: true });
  const G = H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  const FF = H.find('me:Flickerform'), PC = H.find('me:Pacifism');
  H.G('me').move(FF, 'battlefield', { attachTo: G }); H.G('me').move(PC, 'battlefield', { attachTo: G }); H.settle();
  check('Flickerform: activated', H.activate('me:Flickerform', 0, { pool: ['W', 'W', 'W', 'W'] }) === true);
  check('Flickerform: Hill Giant, Flickerform and Pacifism are in exile', ['Hill Giant', 'Flickerform', 'Pacifism'].every(n => H.z('me', 'exile').includes(n)) && !H.bf('me').length, [H.z('me', 'exile'), H.bf('me')]);
  check('Flickerform: Gray Ogre untouched', H.bf('op').includes('Gray Ogre'), H.bf('op'));
  H.turn('me', {});
  check('Flickerform: Hill Giant returned at the end step', H.bf('me').includes('Hill Giant'), H.bf('me'));
  const HG = G;
  check('Flickerform: Flickerform and Pacifism returned attached to Hill Giant', FF.zone === 'battlefield' && PC.zone === 'battlefield' && FF.attachedTo === HG && PC.attachedTo === HG, [FF.zone, PC.zone, FF.attachedTo && FF.attachedTo.def.name, PC.attachedTo && PC.attachedTo.def.name, H.log(/Flickerform|Pacifism|Hill Giant/, 8)]);
  check('Flickerform: no gaps', H.skips().length === 0, H.skips());
});

console.log('Arlinn, Embraced by the Moon −6: emblem "Creatures you control have haste and \'{T}: This creature deals damage equal to its power to any target.\'"');
row('Arlinn emblem: a summoning-sick creature has haste and its tap deals its power to op (op2 untouched)', () => {
  const H = mk({ me: ['Arlinn Kord', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { cards, ai: true });
  const A = H.put('me:Arlinn Kord'); const g = H.G('me'); g.transform(A); A.counters = Object.assign(A.counters || {}, { loyalty: 7 }); A.loyalty = 7;
  const HG = H.put('me:Hill Giant'); HG.sick = true; H.put('op:Gray Ogre');
  check('Arlinn: −6 activated', H.activate('me:Arlinn, Embraced by the Moon', 2, { loyalty: true }) === true);
  check('Arlinn emblem: Hill Giant has haste', H.kws('me:Hill Giant').includes('haste'), H.kws('me:Hill Giant'));
  check('Arlinn emblem: Gray Ogre (op\'s) has no haste', !H.kws('op:Gray Ogre').includes('haste'), H.kws('op:Gray Ogre'));
  const ga = g.grantedAbilities(HG);
  check('Arlinn emblem: the granted tap ability\'s only effect is the damage', ga.length === 1 && ga[0].a.effects.map(e => e.op).join() === 'damage', ga.map(x => x.a.effects.map(e => e.op)));
  H.aim(g, 'player:op'); const inf = g.activatable(HG, ga[0]);
  check('Arlinn emblem: tap usable while summoning sick (haste)', !!inf);
  if (inf) { g.activate(HG, ga[0], inf); H.settle(); }
  check('Arlinn emblem: op took 3 (Hill Giant\'s power), op2 none', H.G('op').you.life === 37 && H.G('op2').you.life === 40, H.life());
  check('Arlinn emblem: no gaps', H.skips().length === 0, H.skips());
});

console.log('Elder Druid: "{3}{G}, {T}: You may tap or untap target artifact, creature, or land."');
row('Elder Druid (AI): an opponent\'s untapped creature is tapped, not "untapped"', () => {
  const H = mk({ me: ['Elder Druid'], op: ['Gray Ogre'], op2: ['Hill Giant'] }, { cards, ai: true });
  H.put('me:Elder Druid'); H.put('op:Gray Ogre'); H.put('op2:Hill Giant');
  check('Elder Druid: activated', H.activate('me:Elder Druid', 0, { pool: ['G', 'G', 'G', 'G'], aim: 'op:Gray Ogre' }) === true);
  check('Elder Druid: Gray Ogre tapped, op2\'s Hill Giant not', H.bf('op').includes('Gray Ogre(T)') && H.bf('op2').includes('Hill Giant'), [H.bf('op'), H.bf('op2')]);
});
row('Elder Druid (AI): its own tapped creature is untapped', () => {
  const H = mk({ me: ['Elder Druid', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Elder Druid'); H.put('me:Hill Giant'); H.ref('me:Hill Giant').o.tapped = true;
  check('Elder Druid: activated', H.activate('me:Elder Druid', 0, { pool: ['G', 'G', 'G', 'G'], aim: 'me:Hill Giant' }) === true);
  check('Elder Druid: Hill Giant untapped', H.bf('me').includes('Hill Giant'), H.bf('me'));
});

console.log('Livio, Oathsworn Sentinel: "Choose another target creature. Its controller may exile it with an aegis counter on it." (rd.ctlMay)');
row('Livio: the AI exiles its own creature (it chose to), with an aegis counter; the second ability returns it', () => {
  const H = mk({ me: ['Livio, Oathsworn Sentinel', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { cards, ai: true });
  H.put('me:Livio, Oathsworn Sentinel'); H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  check('Livio: activated', H.activate('me:Livio, Oathsworn Sentinel', 0, { pool: ['W', 'W'], aim: 'me:Hill Giant' }) === true);
  const hg = H.G('me').you.exile.find(o => o.def.name === 'Hill Giant');
  check('Livio: Hill Giant exiled with an aegis counter', !!hg && (hg.counters || {}).aegis === 1, hg && hg.counters);
  check('Livio: no gaps', H.skips().length === 0, H.skips());
});
row('Livio: the target\'s controller (the person) is asked; no keeps the creature', () => {
  const H = mk({ me: ['Hill Giant'], op: ['Livio, Oathsworn Sentinel'], op2: [] }, { cards });
  H.put('me:Hill Giant'); H.put('op:Livio, Oathsworn Sentinel');
  H.ans.may = false; H.ans.yesno = false;
  check('Livio (op): activated on the person\'s Hill Giant', H.activate('op:Livio, Oathsworn Sentinel', 0, { pool: ['W', 'W'], aim: 'me:Hill Giant' }) === true);
  check('Livio: the person was asked', H.asked.some(q => /Hill Giant/.test(q) && /aegis/.test(q)), H.asked);
  check('Livio: declined: Hill Giant stays', H.bf('me').includes('Hill Giant'), H.bf('me'));
});
row('Livio: the person says yes: exiled with an aegis counter', () => {
  const H = mk({ me: ['Hill Giant'], op: ['Livio, Oathsworn Sentinel'], op2: [] }, { cards });
  H.put('me:Hill Giant'); H.put('op:Livio, Oathsworn Sentinel');
  H.ans.may = true; H.ans.yesno = true;
  H.activate('op:Livio, Oathsworn Sentinel', 0, { pool: ['W', 'W'], aim: 'me:Hill Giant' });
  const hg = H.G('me').you.exile.find(o => o.def.name === 'Hill Giant');
  check('Livio (yes): Hill Giant in its owner\'s exile with an aegis counter', !!hg && (hg.counters || {}).aegis === 1, [H.bf('me'), H.z('me', 'exile')]);
});
row('Livio: an AI opponent declines to exile its own creature for someone else\'s ability', () => {
  const H = mk({ me: ['Livio, Oathsworn Sentinel'], op: ['Gray Ogre'], op2: [] }, { cards, ai: true });
  H.put('me:Livio, Oathsworn Sentinel'); H.put('op:Gray Ogre');
  H.activate('me:Livio, Oathsworn Sentinel', 0, { pool: ['W', 'W'], aim: 'op:Gray Ogre' });
  check('Livio: Gray Ogre stays (op declined)', H.bf('op').includes('Gray Ogre'), H.bf('op'));
});

console.log('Lock: filterWordGaps leaves objects the effect\'s own reader takes whole');
row('Kang Dynasty I: one creature of EACH opponent tapped and goaded (rd.eachOpp); no filter gap', () => {
  const H = mk({ me: ['Kang Dynasty', 'Memnite'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards, ai: true });
  H.put('me:Memnite'); H.put('op:Hill Giant'); H.put('op2:Gray Ogre');
  H.put('me:Kang Dynasty');
  check('Kang Dynasty: op\'s Hill Giant and op2\'s Gray Ogre tapped; your Memnite not', H.bf('op').includes('Hill Giant(T)') && H.bf('op2').includes('Gray Ogre(T)') && H.bf('me').includes('Memnite'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Kang Dynasty: both goaded', !!H.ref('op:Hill Giant').o.goad && !!H.ref('op2:Gray Ogre').o.goad, [H.ref('op:Hill Giant').o.goad, H.ref('op2:Gray Ogre').o.goad]);
  check('Kang Dynasty: no gaps', H.skips().length === 0, H.skips());
  const u = L.useGaps(H.def('Kang Dynasty'));
  check('Kang Dynasty: no words:filter', !u.some(x => x.part === 'words:filter'), u);
});
row('Triangle of War: your creature fights op\'s (ownWords / vs read by read/fight.js); no filter gap', () => {
  const H = mk({ me: ['Triangle of War', 'Hill Giant'], op: ['Memnite'], op2: ['Gray Ogre'] }, { cards, ai: true });
  H.put('me:Triangle of War'); H.put('me:Hill Giant'); H.put('op:Memnite'); H.put('op2:Gray Ogre');
  const g = H.G('me'); const P = g.pilot;
  P.chooseOwnTargets = (gg, c) => c.filter(o => o.def.name === 'Hill Giant').slice(0, 1); P.chooseEnemyTargets = (gg, c) => c.filter(o => o.def.name === 'Memnite').slice(0, 1);
  const T = H.ref('me:Triangle of War').o, rec = T.def.activated[0];
  const inf = g.activatable(T, rec); for (const m of ['C', 'C']) g.you.pool.push(m);
  const inf2 = g.activatable(T, rec);
  check('Triangle of War: activatable', !!(inf || inf2));
  g.activate(T, rec, inf2 || inf); H.settle();
  check('Triangle of War: Memnite died (3 damage), Hill Giant took 1 and lives; op2 untouched', H.z('op', 'graveyard').includes('Memnite') && H.bf('me').includes('Hill Giant') && H.bf('op2').includes('Gray Ogre'), [H.bf('me'), H.z('op', 'graveyard'), H.bf('op2')]);
  check('Triangle of War: no gaps', H.skips().length === 0, H.skips());
  const u = L.useGaps(H.def('Triangle of War'));
  check('Triangle of War: no words:filter', !u.some(x => x.part === 'words:filter'), u);
});
// (T326: read/exile.js now reads the Frogs' per-opponent target (rd.eachOpp; played in sim-part-t326-test.js): its object is the
// exile reader's, as the tap reader's is the Kang Dynasty's)
row('King Solomon\'s Frogs: no words:filter (read/exile.js eachOpp splits its per-opponent target)', () => {
  const H = mk({ me: ["King Solomon's Frogs"], op: [], op2: [] }, { cards, ai: true });
  const u = L.useGaps(H.def("King Solomon's Frogs"));
  check("King Solomon's Frogs: no words:filter", !u.some(x => x.part === 'words:filter'), u);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
