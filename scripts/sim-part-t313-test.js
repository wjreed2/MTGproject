#!/usr/bin/env node
'use strict';
// Part test T313 (14 Dec): the words:reanimate batch of cards in real users' decks. Rows played on the three-seat table of
// scripts/sim-seat-harness.js (person's seat `me`, or every seat an AI with ai: true). Real cards; card rows + IR in
// scripts/fixtures/parts/t313-cards.json. Reader: engine2/sim/read/reanimate.js (and read/exile.js for Body Snatcher's exile);
// handler: effects.js gyReturn / putBack0.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const F = require('../engine2/sim/filter');
const cards = require(path.join(__dirname, 'fixtures/parts/t313-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
// a creature on the battlefield without its enters trigger (Body Snatcher's own "exile it unless you discard" is another row's)
const putQuiet = (H, s) => { const o = H.find(s); const d = o.def; o.def = Object.assign(Object.create(d), { triggers: d.triggers.filter(r => r.a.trigger.event !== 'etb') }); const p = H.put(s); return { o: p, d }; };

console.log('Body Snatcher: "When this creature dies, exile it and return target creature card from your graveyard to the battlefield" (read/exile.js: "exile it"; read/reanimate.js: the return)');
row('Body Snatcher: dies: it is exiled, the targeted creature card returns', () => {
  const H = mk({ me: ['Body Snatcher', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard');
  const { o: B } = putQuiet(H, 'me:Body Snatcher');
  H.G('me').pilot.chooseCards = (g, cs, n) => cs.filter(o => o.def.name === 'Gray Ogre').slice(0, n);
  H.G('me').move(B, 'graveyard'); H.settle();
  check('Body Snatcher: it is in exile', H.z('me', 'exile').includes('Body Snatcher') && !H.z('me', 'graveyard').includes('Body Snatcher'), [H.z('me', 'exile'), H.z('me', 'graveyard')]);
  check('Body Snatcher: Gray Ogre (the target) returned; Hill Giant stays', H.bf('me').includes('Gray Ogre') && H.z('me', 'graveyard').includes('Hill Giant'), [H.bf('me'), H.z('me', 'graveyard')]);
  check('Body Snatcher: no gaps', H.skips().length === 0, H.skips());
});

console.log('Heart-Shaped Herb: "You may sacrifice a creature. If you do, return that card to the battlefield under its owner\'s control with three +1/+1 counters on it and you become the monarch"');
row('Heart-Shaped Herb: the sacrificed creature comes back with three +1/+1 counters; you become the monarch', () => {
  const H = mk({ me: ['Heart-Shaped Herb', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Heart-Shaped Herb'); H.put('me:Hill Giant');
  const r = H.activate('me:Heart-Shaped Herb', 0, { pool: ['C', 'C'] });
  check('Heart-Shaped Herb: activated', r === true, r);
  check('Heart-Shaped Herb: Hill Giant is back on the battlefield (a new object) with three +1/+1 counters', H.bf('me').includes('Hill Giant') && H.ctr('me:Hill Giant') === 3, [H.bf('me'), H.ctr('me:Hill Giant')]);
  check('Heart-Shaped Herb: the Herb itself is in the graveyard', H.z('me', 'graveyard').includes('Heart-Shaped Herb'), H.z('me', 'graveyard'));
  check('Heart-Shaped Herb: you became the monarch', H.log(/become the monarch/).length > 0, H.log(null, 8));
  check('Heart-Shaped Herb: no gaps', H.skips().length === 0, H.skips());
});

console.log('Forum Filibuster: "create a 2/1 Inkling … When you do, return up to one target Aura or Equipment card from your graveyard to the battlefield attached to that token"');
row('Forum Filibuster: upkeep: an Inkling, and the Equipment returns attached to it', () => {
  const H = mk({ me: ['Forum Filibuster', 'Bonesplitter'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Forum Filibuster'); H.put('me:Bonesplitter', 'graveyard');
  H.turn('me', {});
  const b = H.ref('me:Bonesplitter').o;
  check('Forum Filibuster: Bonesplitter is on the battlefield attached to the Inkling token', !!b && !!b.attachedTo && b.attachedTo.isToken && b.attachedTo.def.name === 'Inkling', b && b.attachedTo && b.attachedTo.def.name);
  check('Forum Filibuster: no gaps', H.skips().length === 0, H.skips());
});
row('Forum Filibuster: an Aura returns enchanting the Inkling token', () => {
  const H = mk({ me: ['Forum Filibuster', 'Pacifism'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Forum Filibuster'); H.put('me:Pacifism', 'graveyard');
  H.turn('me', {});
  const p = H.ref('me:Pacifism').o;
  check('Forum Filibuster: Pacifism enchants the Inkling token', !!p && !!p.attachedTo && p.attachedTo.def.name === 'Inkling', p && p.attachedTo && p.attachedTo.def.name);
  check('Forum Filibuster (Aura): no gaps', H.skips().length === 0, H.skips());
});

console.log('Tariel, Reckoner of Souls: "Choose a creature card at random from target opponent\'s graveyard. Put that card onto the battlefield under your control" (rd.from \'tp\')');
row('Tariel: from the TARGET opponent\'s graveyard only (WHO: op2 targeted; op\'s cards stay)', () => {
  const H = mk({ me: ['Tariel, Reckoner of Souls'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Memnite'] }, { cards, ai: true });
  H.put('me:Tariel, Reckoner of Souls'); H.put('op:Hill Giant', 'graveyard'); H.put('op:Gray Ogre', 'graveyard'); H.put('op2:Memnite', 'graveyard');
  check('Tariel: activated', H.activate('me:Tariel, Reckoner of Souls', 0, { aim: 'player:op2' }) === true);
  check('Tariel: op2\'s Memnite is on your battlefield, under your control', H.bf('me').includes('Memnite') && !H.z('op2', 'graveyard').length, [H.bf('me'), H.z('op2', 'graveyard')]);
  check('Tariel: op\'s graveyard untouched', H.z('op', 'graveyard').length === 2, H.z('op', 'graveyard'));
  check('Tariel: no gaps', H.skips().length === 0, H.skips());
});
row('Tariel: target op: one of op\'s two creature cards, at random; op2\'s stays', () => {
  const H = mk({ me: ['Tariel, Reckoner of Souls'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Memnite'] }, { cards, ai: true });
  H.put('me:Tariel, Reckoner of Souls'); H.put('op:Hill Giant', 'graveyard'); H.put('op:Gray Ogre', 'graveyard'); H.put('op2:Memnite', 'graveyard');
  H.activate('me:Tariel, Reckoner of Souls', 0, { aim: 'player:op' });
  const got = H.bf('me').filter(n => n === 'Hill Giant' || n === 'Gray Ogre');
  check('Tariel: exactly one of op\'s cards came over', got.length === 1 && H.z('op', 'graveyard').length === 1, [H.bf('me'), H.z('op', 'graveyard')]);
  check('Tariel: op2\'s Memnite stays in op2\'s graveyard', H.z('op2', 'graveyard').includes('Memnite'), H.z('op2', 'graveyard'));
});

console.log('Dredge the Mire: "Each opponent chooses a creature card in their graveyard. Put those cards onto the battlefield under your control" (rd.oppChoose \'own\')');
row('Dredge the Mire: one card from each opponent\'s own graveyard, under your control (WHO: op and op2 each lose one; your own stays)', () => {
  const H = mk({ me: ['Dredge the Mire', 'Memnite'], op: ['Hill Giant', 'Memnite'], op2: ['Gray Ogre'] }, { cards, ai: true });
  H.put('op:Hill Giant', 'graveyard'); H.put('op:Memnite', 'graveyard'); H.put('op2:Gray Ogre', 'graveyard'); H.put('me:Memnite', 'graveyard');
  H.cast('me:Dredge the Mire');
  check('Dredge the Mire: op chose one of its two (one left), op2 its only one', H.z('op', 'graveyard').length === 1 && H.z('op2', 'graveyard').length === 0, [H.z('op', 'graveyard'), H.z('op2', 'graveyard')]);
  check('Dredge the Mire: both are on YOUR battlefield', H.bf('me').length === 2 && H.bf('me').includes('Gray Ogre') && !H.bf('op').length && !H.bf('op2').length, [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Dredge the Mire: your own Memnite stays in your graveyard', H.z('me', 'graveyard').includes('Memnite'), H.z('me', 'graveyard'));
  check('Dredge the Mire: no gaps', H.skips().length === 0, H.skips());
});

console.log('Ghouls\' Night Out: "For each player, choose a creature card in that player\'s graveyard. Put those cards onto the battlefield under your control. They\'re black Zombies … and they gain decayed"');
row('Ghouls\' Night Out: one from every graveyard (yours too), under your control, black Zombies with decayed', () => {
  const H = mk({ me: ["Ghouls' Night Out", 'Memnite'], op: ['Hill Giant', 'Gray Ogre'], op2: ['Llanowar Elves'] }, { cards, ai: true });
  H.put('op:Hill Giant', 'graveyard'); H.put('op:Gray Ogre', 'graveyard'); H.put('me:Memnite', 'graveyard'); H.put('op2:Llanowar Elves', 'graveyard');
  H.cast("me:Ghouls' Night Out");
  check('Ghouls\' Night Out: three came over (one each), one of op\'s two stays', H.bf('me').length === 3 && H.z('op', 'graveyard').length === 1 && !H.z('op2', 'graveyard').length && !H.z('me', 'graveyard').includes('Memnite'), [H.bf('me'), H.z('op', 'graveyard'), H.z('op2', 'graveyard')]);
  const g = H.G('me'), objs = g.bf.slice();
  check('Ghouls\' Night Out: each is black, a Zombie, and has decayed', objs.length === 3 && objs.every(o => (o.def.colors || []).includes('B') && F.hasSub(g, o, 'zombie') && g.chars(o).keywords.has('decayed')), objs.map(o => [o.def.name, o.def.colors, F.hasSub(g, o, 'zombie'), [...g.chars(o).keywords]]));
  check('Ghouls\' Night Out: no gaps', H.skips().length === 0, H.skips());
});

console.log('Tempt with Immortality: "For each opponent who does, return a creature card from your graveyard to the battlefield" (ctx.tempted from the opponents\' returns)');
row('Tempt with Immortality: op takes the offer (op2 has nothing): you return two, op one', () => {
  const H = mk({ me: ['Tempt with Immortality', 'Memnite', 'Hill Giant', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { cards, ai: true });
  H.put('op:Hill Giant', 'graveyard'); H.put('me:Memnite', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard');
  H.cast('me:Tempt with Immortality');
  check('Tempt with Immortality: op returned its Hill Giant to ITS battlefield', H.bf('op').includes('Hill Giant') && !H.z('op', 'graveyard').length, [H.bf('op'), H.z('op', 'graveyard')]);
  check('Tempt with Immortality: you returned two (one + one for op), one left', H.bf('me').length === 2 && H.z('me', 'graveyard').filter(n => n !== 'Tempt with Immortality').length === 1, [H.bf('me'), H.z('me', 'graveyard')]);
  check('Tempt with Immortality: no gaps', H.skips().length === 0, H.skips());
});
row('Tempt with Immortality: no opponent can take it: you return one only', () => {
  const H = mk({ me: ['Tempt with Immortality', 'Memnite', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Memnite', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Gray Ogre', 'graveyard');
  H.cast('me:Tempt with Immortality');
  check('Tempt with Immortality: one returned, two left', H.bf('me').length === 1 && H.z('me', 'graveyard').filter(n => n !== 'Tempt with Immortality').length === 2, [H.bf('me'), H.z('me', 'graveyard')]);
});

console.log('Reincarnation: "When that creature dies this turn, return a creature card from its owner\'s graveyard to the battlefield under the control of that creature\'s owner" (rd.from / control \'evtOwner\')');
row('Reincarnation on op\'s creature: a card from OP\'s graveyard returns under OP\'s control (WHO: op; not yours)', () => {
  const H = mk({ me: ['Reincarnation', 'Memnite'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { cards, ai: true });
  const hg = H.put('op:Hill Giant'); H.put('op:Gray Ogre', 'graveyard'); H.put('me:Memnite', 'graveyard');
  H.cast('me:Reincarnation', { aim: 'op:Hill Giant' }); H.G('op').move(hg, 'graveyard'); H.settle();
  check('Reincarnation: a creature card from op\'s graveyard is on OP\'s battlefield', H.bf('op').length === 1 && !H.bf('me').length, [H.bf('op'), H.bf('me')]);
  check('Reincarnation: your Memnite stays in your graveyard', H.z('me', 'graveyard').includes('Memnite'), H.z('me', 'graveyard'));
  check('Reincarnation: no gaps', H.skips().length === 0, H.skips());
});
row('Reincarnation on your own creature: from your graveyard, under your control', () => {
  const H = mk({ me: ['Reincarnation', 'Memnite', 'Hill Giant'], op: ['Gray Ogre'], op2: [] }, { cards, ai: true });
  const hg = H.put('me:Hill Giant'); H.put('me:Memnite', 'graveyard'); H.put('op:Gray Ogre', 'graveyard');
  H.cast('me:Reincarnation', { aim: 'me:Hill Giant' }); H.G('me').move(hg, 'graveyard'); H.settle();
  check('Reincarnation (own): one of your creature cards returned to your battlefield; op\'s Gray Ogre stays', H.bf('me').length === 1 && H.z('op', 'graveyard').includes('Gray Ogre') && !H.bf('op').length, [H.bf('me'), H.z('op', 'graveyard')]);
});
row('Reincarnation: the creature does not die this turn: nothing returns', () => {
  const H = mk({ me: ['Reincarnation', 'Memnite'], op: ['Hill Giant', 'Gray Ogre'], op2: [] }, { cards, ai: true });
  H.put('op:Hill Giant'); H.put('op:Gray Ogre', 'graveyard');
  H.cast('me:Reincarnation', { aim: 'op:Hill Giant' });
  check('Reincarnation (no death): op\'s Gray Ogre stays in the graveyard', H.z('op', 'graveyard').includes('Gray Ogre'), H.z('op', 'graveyard'));
});

console.log('Deathmist Raptor: "Whenever a permanent you control is turned face up, you may return this card from your graveyard to the battlefield face up or face down" (graveyard trigger; rd.faceUpOrDown, rd.mayLost)');
const raptor = (ans) => {
  const H = mk({ me: ['Deathmist Raptor', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put('me:Deathmist Raptor', 'graveyard'); Object.assign(H.ans, ans);
  const g = H.G('me'), hg = H.put('me:Hill Giant'); g.putFaceDown(hg, 'morph'); g.turnFaceUp(hg); H.settle();
  return H;
};
row('Deathmist Raptor (person): yes, face up', () => {
  const H = raptor({ may: true, named_mode: 0 }), r = H.ref('me:Deathmist Raptor').o;
  check('Deathmist Raptor: asked "you may", then face up or face down', H.asked.some(q => /^may: Deathmist Raptor/.test(q)) && H.asked.some(q => /^named_mode: Deathmist Raptor: choose Face up or Face down/.test(q)), H.asked);
  check('Deathmist Raptor: on the battlefield face up', !!r && r.zone === 'battlefield' && !r.faceDown, r && [r.zone, !!r.faceDown]);
  check('Deathmist Raptor: no gaps', H.skips().length === 0, H.skips());
});
row('Deathmist Raptor (person): yes, face down (megamorph can turn it up)', () => {
  const H = raptor({ may: true, named_mode: 1 }), r = H.ref('me:Deathmist Raptor').o;
  check('Deathmist Raptor: on the battlefield face down as a 2/2', !!r && r.zone === 'battlefield' && !!r.faceDown && H.G('me').chars(r).power === 2, r && [r.zone, !!r.faceDown]);
  check('Deathmist Raptor: its face-up cost is megamorph', !!r && (H.G('me').faceUpCost(r) || {}).kind === 'megamorph', r && H.G('me').faceUpCost(r));
});
row('Deathmist Raptor (person): no: it stays in the graveyard', () => {
  const H = raptor({ may: false });
  check('Deathmist Raptor: declined: still in the graveyard', H.z('me', 'graveyard').includes('Deathmist Raptor'), H.z('me', 'graveyard'));
});

console.log('Sinister Waltz: "Choose three target creature cards in your graveyard. Return two of them at random to the battlefield and put the other on the bottom of your library" (rd.randomOf, restBottom)');
row('Sinister Waltz: two of the three targets return, the third goes to the bottom of the library', () => {
  const H = mk({ me: ['Sinister Waltz', 'Memnite', 'Hill Giant', 'Gray Ogre'], op: [], op2: [] }, { cards, ai: true });
  for (const n of ['Memnite', 'Hill Giant', 'Gray Ogre']) H.put('me:' + n, 'graveyard');
  H.cast('me:Sinister Waltz');
  const three = ['Memnite', 'Hill Giant', 'Gray Ogre'], back = H.bf('me').filter(n => three.includes(n)), bottom = H.G('me').you.library.slice(-1)[0];
  check('Sinister Waltz: two returned', back.length === 2, H.bf('me'));
  check('Sinister Waltz: the other is the bottom card of the library', !!bottom && three.includes(bottom.def.name) && !back.includes(bottom.def.name), bottom && bottom.def.name);
  check('Sinister Waltz: none of the three left in the graveyard', !H.z('me', 'graveyard').some(n => three.includes(n)), H.z('me', 'graveyard'));
  check('Sinister Waltz: no gaps', H.skips().length === 0, H.skips());
});

console.log('Nim Deathmantle: "Whenever a nontoken creature is put into your graveyard from the battlefield, you may pay {4}. If you do, return that card to the battlefield and attach this Equipment to it" (rd.attachSelf; the data\'s attach is the return\'s)');
row('Nim Deathmantle (AI): pays {4}: the creature returns with the Equipment on it (+2/+2, black Zombie, intimidate)', () => {
  const H = mk({ me: ['Nim Deathmantle', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  const N = H.put('me:Nim Deathmantle'), hg = H.put('me:Hill Giant'), g = H.G('me');
  for (let i = 0; i < 4; i++) g.you.pool.push('C');
  g.move(hg, 'graveyard'); H.settle();
  const h2 = H.ref('me:Hill Giant').o;
  check('Nim Deathmantle: Hill Giant is back with Nim Deathmantle attached', !!h2 && h2.zone === 'battlefield' && N.attachedTo === h2, [H.bf('me'), N.attachedTo && N.attachedTo.def.name]);
  check('Nim Deathmantle: 5/5 with intimidate', H.pt('me:Hill Giant') === '5/5' && H.kws('me:Hill Giant').includes('intimidate'), [H.pt('me:Hill Giant'), H.kws('me:Hill Giant')]);
  check('Nim Deathmantle: the {4} was paid', g.you.pool.length === 0, g.you.pool);
  check('Nim Deathmantle: no gaps', H.skips().length === 0, H.skips());
});
row('Nim Deathmantle (person): declines: the creature stays in the graveyard, the Equipment stays unattached', () => {
  const H = mk({ me: ['Nim Deathmantle', 'Hill Giant'], op: [], op2: [] }, { cards });
  const N = H.put('me:Nim Deathmantle'), hg = H.put('me:Hill Giant'), g = H.G('me');
  for (let i = 0; i < 4; i++) g.you.pool.push('C');
  H.ans.may = false; H.ans.may_pay = false; H.ans.pay = false;
  g.move(hg, 'graveyard'); H.settle();
  check('Nim Deathmantle (declined): Hill Giant still in the graveyard, Equipment unattached', H.z('me', 'graveyard').includes('Hill Giant') && !N.attachedTo, [H.z('me', 'graveyard'), H.asked]);
});
row('Nim Deathmantle: an opponent\'s creature dying does not trigger it', () => {
  const H = mk({ me: ['Nim Deathmantle'], op: ['Hill Giant'], op2: [] }, { cards, ai: true });
  const N = H.put('me:Nim Deathmantle'), hg = H.put('op:Hill Giant'), g = H.G('me');
  for (let i = 0; i < 4; i++) g.you.pool.push('C');
  H.G('op').move(hg, 'graveyard'); H.settle();
  check('Nim Deathmantle (opponent\'s creature): nothing returns, nothing paid', H.z('op', 'graveyard').includes('Hill Giant') && !N.attachedTo && g.you.pool.length === 4, [H.z('op', 'graveyard'), g.you.pool]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
