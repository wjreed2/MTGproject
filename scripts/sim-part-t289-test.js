#!/usr/bin/env node
'use strict';
// Part test T289 (14 Dec, T270 coverage triage: statically verified top-10000 cards with a part "not seen working" for the reasons
// T284 / T287 did not take), rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows + IR in scripts/fixtures/parts/t289-cards.json.
//   spells gain     read/grant_keyword.js: "you may copy it. If you do, those spells gain wither" is the spell cast and its copy
//                   (effects spellGains `both`, copyStackSpell shadow.copyOf); Game#srcKw gives a spell the damage keyword it
//                   gained (before: "those spells" was a filter word nothing reads, a gap; the damage was ordinary)
//   pilot targets   pilot.js castTriggers: "… spell with a single target" is the cast reader's, not a filter word (before:
//                   filter.js logged "filter: with a single target" as a gap each time the AI weighed a spell)
//   player target   read/trigger_cast_spell.js fits: "with a single target" counts a player target (115.7a; Game#cast
//                   evt.nTargets) (before: only objects counted, so a Bolt at a player never set the trigger off)
//   amass after     effects.js runList: Amass's reminder "If you don't control an Army, create a 0/0 …" filed as a branch after
//                   an effect that did something (Saruman's Trickery's counter) is the amass action's own (before: read as
//                   "if you didn't do that", false after the counter, so no Army and no counter)
//   reveal credit   the deck check credits what one action did for the lines after it: Proteus Staff's "The player puts that
//                   card onto the battlefield …" (done by the reveal), Chaos Mutation's steps on another seat, Goblin
//                   Dark-Dwellers' "If that spell would be put into your graveyard, exile it instead" (the cast carries it)
const path = require('path');
const { mk, sim } = require('./sim-seat-harness');
const C = require('../engine2/sim/coverage');
const cards = require(path.join(__dirname, 'fixtures/parts/t289-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
// the deck check's coverage records for one card of seat `me`, over what `f` does
const cov = (H, name, f) => {
  const g = H.G('me'), o = H.find('me:' + name, ['library', 'hand', 'graveyard']) || H.ref('me:' + name).o, d = o.frontDef || o.def;
  C.reset(); C.begin(d, g);
  try { f(); } finally { C.end(); }
  const recs = C.records(d, C.summarize(d, { hits: C.COV.hits, statics: C.COV.statics, listed: C.COV.listed, attempts: C.COV.notes.attempts }));
  C.reset(); return recs;
};

console.log('Spinerock Tyrant: the spell and its copy gain wither');
row('Spinerock', () => {
  const H = mk({ me: ['Spinerock Tyrant', 'Lightning Bolt'], op: ['Craw Wurm'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Spinerock Tyrant'); H.put('op:Craw Wurm'); H.put('op2:Hill Giant');
  const recs = cov(H, 'Spinerock Tyrant', () => H.cast('me:Lightning Bolt', { aim: 'op:Craw Wurm' }));
  check('both spells gained wither', H.log(/gains wither/, 4).length === 2, H.log(/./, 10));
  check('the Craw Wurm got -1/-1 counters and died of them (6 damage as counters, toughness -2)', H.log(/Craw Wurm dies: its toughness is -2/, 2).length === 1, H.log(/./, 10));
  check('WHO: the other opponent\'s creature is untouched', H.pt('op2:Hill Giant') === '3/3' && !(H.ref('op2:Hill Giant').o.counters || {})['-1/-1'], H.pt('op2:Hill Giant'));
  check('WHO: the opponents lost no life', H.G('op').you.life === 40 && H.G('op2').you.life === 40, [H.G('op').you.life, H.G('op2').you.life]);
  check('the deck check sees every part working', recs.length === 0, recs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spinerock Tyrant: a spell with no target does not trigger it; the AI casts a Bolt at a player, which does; no gap');
row('Spinerock no target', () => {
  const H = mk({ me: ['Spinerock Tyrant', 'Divination', 'Lightning Bolt'], op: ['Walking Corpse', 'Divination'], op2: [] }, { ai: true, cards });
  H.put('me:Spinerock Tyrant'); H.put('op:Walking Corpse');
  H.cast('me:Divination');
  check('no trigger for Divination', H.log(/Spinerock Tyrant triggers/, 4).length === 0, H.log(/./, 8));
  check('WHO: the opponent\'s creature is untouched', H.pt('op:Walking Corpse') === '2/2', H.pt('op:Walking Corpse'));
  H.put('me:Lightning Bolt', 'hand'); for (const z of H.G('me').you.library.filter(c => c.def.name === 'Mountain')) { H.G('me').move(z, 'battlefield'); z.sick = false; }
  { const g = H.G('me'), was = H.t.active, ph = g.phase; H.t.active = g; g.phase = 'main1';   // an AI main phase: it weighs the Bolt (pilot.js castTriggers)
    try { sim.makePilot({}).mainPhase(g); H.settle(); } finally { H.t.active = was; g.phase = ph; } }
  check('the AI cast the Bolt and Spinerock copied it (a player target is a single target)', H.log(/cast Lightning Bolt/, 4).length === 1 && H.log(/Spinerock Tyrant triggers/, 4).length === 1, H.log(/./, 16));
  check('WHO: Bolt and its copy hit one opponent only (6 life), the other untouched', H.G('op').you.life + H.G('op2').you.life === 74 && Math.min(H.G('op').you.life, H.G('op2').you.life) === 34, [H.G('op').you.life, H.G('op2').you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Saruman's Trickery: counter target spell, then amass Orcs 1");
row('Saruman', () => {
  const H = mk({ me: ["Saruman's Trickery"], op: ['Divination'], op2: ['Walking Corpse'] }, { ai: true, cards });
  H.put('op2:Walking Corpse');
  H.put("me:Saruman's Trickery", 'hand');
  const op = H.G('op'), dv = H.find('op:Divination'); op.move(dv, 'stack');
  H.t.stack.push({ kind: 'spell', g: op, obj: dv, label: 'Divination', ctx: {}, resolve: () => { op.move(dv, 'graveyard'); op.draw(2); } });
  const hand0 = op.you.hand.length;
  const recs = cov(H, "Saruman's Trickery", () => H.cast("me:Saruman's Trickery", { aim: 'op:Divination' }));
  check('Divination countered (no cards drawn)', dv.zone === 'graveyard' && op.you.hand.length === hand0, [dv.zone, op.you.hand.length, hand0]);
  check('an Orc Army 1/1 with one +1/+1 counter', H.bf('me').includes('Orc Army') && H.pt('me:Orc Army') === '1/1' && H.ctr('me:Orc Army') === 1, [H.bf('me'), H.pt('me:Orc Army')]);
  check('WHO: no Army for the opponents', !H.bf('op').includes('Orc Army') && !H.bf('op2').includes('Orc Army'), [H.bf('op'), H.bf('op2')]);
  check('the deck check sees every part working', recs.length === 0, recs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Proteus Staff: tuck, reveal until a creature, onto that player\'s battlefield');
row('Proteus', () => {
  const H = mk({ me: ['Proteus Staff'], op: ['Walking Corpse', 'Hill Giant'], op2: ['Ornithopter'] }, { ai: true, cards });
  H.put('me:Proteus Staff'); H.put('op:Walking Corpse'); H.put('op2:Ornithopter');
  let r = null;
  const recs = cov(H, 'Proteus Staff', () => { r = H.activate('me:Proteus Staff', 0, { pool: ['U', 'C', 'C'], aim: 'op:Walking Corpse' }); });
  check('activated', r === true, r);
  check('the opponent has Hill Giant instead of Walking Corpse', H.bf('op').includes('Hill Giant') && !H.bf('op').includes('Walking Corpse'), H.bf('op'));
  check('WHO: the other opponent and I are untouched', H.bf('op2').join() === 'Ornithopter' && /^Proteus Staff/.test(H.bf('me').join()) && H.bf('me').length === 1, [H.bf('op2'), H.bf('me')]);
  check('the deck check sees every part working', recs.length === 0, recs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Chaos Mutation: each exiled creature's controller reveals until a creature");
row('Chaos Mutation', () => {
  const H = mk({ me: ['Chaos Mutation'], op: ['Walking Corpse', 'Hill Giant'], op2: ['Ornithopter'] }, { ai: true, cards });
  H.put('op:Walking Corpse'); H.put('op2:Ornithopter');
  const recs = cov(H, 'Chaos Mutation', () => H.cast('me:Chaos Mutation', { aim: 'op:Walking Corpse' }));
  check('Walking Corpse exiled, Hill Giant onto its controller\'s battlefield', H.bf('op').join() === 'Hill Giant' && !!H.find('op:Walking Corpse', ['exile']), H.bf('op'));
  check('WHO: the other opponent and I are untouched', H.bf('op2').join() === 'Ornithopter' && H.bf('me').length === 0, [H.bf('op2'), H.bf('me')]);
  check('the deck check sees every part working', recs.length === 0, recs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Goblin Dark-Dwellers: the spell cast from the graveyard is exiled');
row('Goblin Dark-Dwellers', () => {
  const H = mk({ me: ['Goblin Dark-Dwellers', 'Lightning Bolt'], op: ['Walking Corpse'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('me:Lightning Bolt', 'graveyard'); H.put('op:Walking Corpse'); H.put('op2:Hill Giant');
  const recs = cov(H, 'Goblin Dark-Dwellers', () => H.cast('me:Goblin Dark-Dwellers'));
  check('Lightning Bolt cast free and exiled', H.log(/cast Lightning Bolt without paying/, 4).length === 1 && !!H.find('me:Lightning Bolt', ['exile']), H.log(/./, 8));
  check('WHO: the other opponent is untouched', H.pt('op2:Hill Giant') === '3/3' && H.G('op2').you.life === 40, [H.pt('op2:Hill Giant'), H.G('op2').you.life]);
  check('the deck check sees every part working', recs.length === 0, recs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
