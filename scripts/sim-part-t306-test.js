#!/usr/bin/env node
'use strict';
// Part test T306 (14 Dec, batch words:destroy of the cards in real users' decks), rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t306-cards.json.
//   per_player     read/destroy.js: "For each opponent, destroy up to one target nonartifact creature that player controls"
//                  (Age of Ultron: a qualifier the filter reads) and the data's copy of the whole clause as the filter's text
//                  (The Curse of Fenric)
//   opp_choose     "For each opponent, choose a creature with the greatest power among creatures that player controls. Destroy
//                  those creatures." (Highcliff Felidar), "… choose an artifact or land that player controls. Destroy the chosen
//                  permanents." (Ultimate Magic: Meteor, only when cast from exile): no target, chosen as it resolves
//   each_chooses   "[Starting with you / the next opponent in turn order,] each player chooses a creature [you don't control].
//                  Destroy the chosen creatures." (The Horus Heresy, Sadistic Shell Game); "Choose a nonland permanent you don't
//                  control, then each other player chooses … that hasn't been chosen this way. Destroy all other nonland
//                  permanents." (Fortunate Few)
//   all colors     filter.js "that isn't all colors" (Iridian Maelstrom)
//   umbra armor    a replacement that holds only the keyword's name (Mammoth Umbra): Game#umbraSave's
//   mode block req read/restriction.js: a block requirement inside a mode ("Each creature blocks this turn if able", You've Been
//                  Caught Stealing) is the mode's must_block grant (Table#mustBlockNow), no "block requirement not modelled"
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t306-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { console.log(label); try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const noGap = H => check('no gaps', H.skips().length === 0, H.skips());
const lore = (H, s, n) => { const { g, o } = H.ref(s); g.addCounter(o, 'lore', n); H.settle(); };

row('Highcliff Felidar (AI): each opponent\'s greatest-power creature dies; the rest and its controller\'s stay', () => {
  const H = mk({ me: ['Highcliff Felidar', 'Gray Ogre'], op: ['Craw Wurm', 'Hill Giant'], op2: ['Serra Angel', 'Wind Drake'] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('op:Craw Wurm'); H.put('op:Hill Giant'); H.put('op2:Serra Angel'); H.put('op2:Wind Drake');
  H.cast('me:Highcliff Felidar');
  check('op: Craw Wurm (6 power) died, Hill Giant stays', H.bf('op').join() === 'Hill Giant' && H.z('op', 'graveyard').includes('Craw Wurm'), H.bf('op'));
  check('op2: Serra Angel (4 power) died, Wind Drake stays', H.bf('op2').join() === 'Wind Drake', H.bf('op2'));
  check('WHO: its controller\'s creatures stay', H.bf('me').includes('Gray Ogre') && H.bf('me').includes('Highcliff Felidar'), H.bf('me'));
  noGap(H);
});

row('Highcliff Felidar (person): a tie for greatest power is the person\'s choice; a lone greatest needs no question', () => {
  const H = mk({ me: ['Highcliff Felidar'], op: ['Hill Giant', 'Gray Ogre', 'Wind Drake'], op2: ['Serra Angel', 'Llanowar Elves'] }, { cards });
  H.put('op:Hill Giant'); H.put('op:Gray Ogre'); H.put('op:Wind Drake'); H.put('op2:Serra Angel'); H.put('op2:Llanowar Elves');
  H.G('op').addCounter(H.G('op').bf.find(o => o.def.name === 'Gray Ogre'), '+1/+1', 1); H.settle();   // Gray Ogre 3/3 ties Hill Giant
  H.ans.targets = 'Gray Ogre';
  H.cast('me:Highcliff Felidar');
  check('op: the chosen Gray Ogre died, Hill Giant (same power) and Wind Drake stay', H.bf('op').join() === 'Hill Giant,Wind Drake', H.bf('op'));
  check('op2: Serra Angel died, Llanowar Elves stays', H.bf('op2').join() === 'Llanowar Elves', H.bf('op2'));
  check('the person was asked once, among the two 3-power creatures', H.asked.filter(q => /^targets/.test(q)).length === 1 && /Hill Giant, Gray Ogre|Gray Ogre, Hill Giant/.test(H.asked.find(q => /^targets/.test(q)) || ''), H.asked);
  noGap(H);
});

row('Ultimate Magic: Meteor: from hand only the 7 damage; foretold and cast from exile, one artifact or land per opponent is destroyed', () => {
  const H = mk({ me: ['Ultimate Magic: Meteor', 'Mind Stone'], op: ['Sol Ring', 'Craw Wurm'], op2: ['Mind Stone', 'Phyrexian Walker'] }, { ai: true, cards });
  H.put('me:Mind Stone'); H.put('op:Sol Ring'); H.put('op:Craw Wurm'); H.put('op2:Mind Stone');
  H.cast('me:Ultimate Magic: Meteor');
  check('from hand: Craw Wurm died (7 damage)', !H.bf('op').includes('Craw Wurm'), H.bf('op'));
  check('from hand: no artifact destroyed', H.bf('op').includes('Sol Ring') && H.bf('op2').includes('Mind Stone') && H.bf('me').includes('Mind Stone'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  const g = H.G('me'), m = H.find('me:Ultimate Magic: Meteor', ['graveyard']); g.move(m, 'hand');
  H.t.active = g; g.you.pool.push('C', 'C');
  const fi = g.castable(m, 'foretell_exile'); check('foretold', !!fi, null); if (!fi) return;
  g.cast(m, fi); g.you.pool.length = 0; H.settle();
  check('it is in exile', H.z('me', 'exile').includes('Ultimate Magic: Meteor'), H.z('me', 'exile'));
  H.t.round++; if (g.turnKey != null) g.turnKey++;
  const ob = H.cast('me:Ultimate Magic: Meteor', { from: 'exile', mode: 'foretell' });
  check('cast from exile (foretell)', !!ob, H.z('me', 'exile'));
  check('op: Sol Ring destroyed', !H.bf('op').includes('Sol Ring'), H.bf('op'));
  check('op2: one of its artifacts or lands destroyed', H.z('op2', 'graveyard').some(n => /Mind Stone|Island|Forest|Plains|Swamp|Mountain/.test(n)), H.z('op2', 'graveyard'));
  check('WHO: the caster\'s Mind Stone stays', H.bf('me').includes('Mind Stone'), H.bf('me'));
  noGap(H);
});

row('The Horus Heresy III (AI seats): each player chooses a creature; each chosen one is destroyed', () => {
  const H = mk({ me: ['The Horus Heresy', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Serra Angel', 'Wind Drake'] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.put('op2:Serra Angel'); H.put('op2:Wind Drake');
  H.put('me:The Horus Heresy');
  const stolen = H.G('me').bf.filter(o => o.def.isCreature && o.def.name !== 'Gray Ogre').map(o => o.def.name);
  const before = ['me', 'op', 'op2'].reduce((s, x) => s + H.G(x).bf.filter(o => (o.home || H.G(x)).isCreature(o)).length, 0);
  lore(H, 'me:The Horus Heresy', 2);
  const after = ['me', 'op', 'op2'].reduce((s, x) => s + H.G(x).bf.filter(o => (o.home || H.G(x)).isCreature(o)).length, 0);
  const ch = H.log(/ chooses /), picked = new Set(ch.map(l => l.replace(/^.* chooses /, '').trim()));
  check('each player chose once, in turn order from its controller', ch.length === 3 && /me chooses/.test(ch[0]) && /op chooses/.test(ch[1]) && /op2 chooses/.test(ch[2]), ch);
  check('every creature chosen (the same one may be chosen twice) is destroyed, no other', before - after === picked.size && [...picked].every(n => !['me', 'op', 'op2'].some(x => H.bf(x).includes(n))), [before, after, ch, stolen, H.bf('me'), H.bf('op'), H.bf('op2')]);
  noGap(H);
});

row('The Horus Heresy III (person): the person may choose their own creature', () => {
  const H = mk({ me: ['The Horus Heresy', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Wind Drake'] }, { cards });
  H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.put('op2:Wind Drake');
  H.ans.targets = []; H.put('me:The Horus Heresy'); H.ans.targets = 'Gray Ogre';
  lore(H, 'me:The Horus Heresy', 2);
  check('the person\'s Gray Ogre died (their choice)', H.z('me', 'graveyard').includes('Gray Ogre'), [H.bf('me'), H.z('me', 'graveyard')]);
  noGap(H);
});

row('Age of Ultron I: up to one nonartifact creature per opponent; artifact creatures and the controller\'s are not candidates', () => {
  const H = mk({ me: ['Age of Ultron', 'Gray Ogre'], op: ['Ornithopter', 'Hill Giant'], op2: ['Serra Angel'] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('op:Ornithopter'); H.put('op:Hill Giant'); H.put('op2:Serra Angel');
  H.cast('me:Age of Ultron');
  check('op: Hill Giant destroyed, Ornithopter (artifact) stays', H.bf('op').join() === 'Ornithopter', H.bf('op'));
  check('op2: Serra Angel destroyed', !H.bf('op2').includes('Serra Angel'), H.bf('op2'));
  check('WHO: Gray Ogre stays', H.bf('me').includes('Gray Ogre'), H.bf('me'));
  noGap(H);
});

row('Sadistic Shell Game: starting with the next opponent, each player chooses a creature its caster doesn\'t control', () => {
  const H = mk({ me: ['Sadistic Shell Game', 'Craw Wurm'], op: ['Hill Giant'], op2: ['Serra Angel', 'Wind Drake'] }, { ai: true, cards });
  H.put('me:Craw Wurm'); H.put('op:Hill Giant'); H.put('op2:Serra Angel'); H.put('op2:Wind Drake');
  H.cast('me:Sadistic Shell Game');
  check('WHO: the caster\'s Craw Wurm is never a choice and stays', H.bf('me').includes('Craw Wurm'), H.bf('me'));
  check('the opponents\' creatures chosen are destroyed (Hill Giant chosen by op2)', !H.bf('op').includes('Hill Giant'), H.bf('op'));
  const ch = H.log(/ chooses /);
  check('op chose first, then op2, then the caster', ch.length === 3 && /op chooses/.test(ch[0]) && /op2 chooses/.test(ch[1]) && /me chooses/.test(ch[2]), ch);
  noGap(H);
});

row('Iridian Maelstrom: every creature that isn\'t all five colors is destroyed', () => {
  const H = mk({ me: ['Iridian Maelstrom', 'Sliver Queen'], op: ['Hill Giant'], op2: ['Serra Angel'] }, { ai: true, cards });
  H.put('me:Sliver Queen'); H.put('op:Hill Giant'); H.put('op2:Serra Angel');
  H.cast('me:Iridian Maelstrom');
  check('Sliver Queen (all colors) stays', H.bf('me').includes('Sliver Queen'), H.bf('me'));
  check('Hill Giant and Serra Angel destroyed', !H.bf('op').includes('Hill Giant') && !H.bf('op2').includes('Serra Angel'), [H.bf('op'), H.bf('op2')]);
  noGap(H);
});

row('Mammoth Umbra: +3/+3 and vigilance; destroyed instead of the creature it enchants (umbra armor)', () => {
  const H = mk({ me: ['Mammoth Umbra', 'Hill Giant'], op: ['Doom Blade'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant');
  H.cast('me:Mammoth Umbra', { aim: 'me:Hill Giant' });
  check('Hill Giant 6/6 with vigilance', H.pt('me:Hill Giant') === '6/6' && H.kws('me:Hill Giant').includes('vigilance'), [H.pt('me:Hill Giant'), H.kws('me:Hill Giant')]);
  H.cast('op:Doom Blade', { aim: 'me:Hill Giant' });
  check('Hill Giant survives, the Umbra is destroyed', H.bf('me').includes('Hill Giant') && H.z('me', 'graveyard').includes('Mammoth Umbra'), [H.bf('me'), H.z('me', 'graveyard')]);
  noGap(H);
});

row('Fortunate Few: each player protects one nonland permanent it doesn\'t control (never one already chosen); the rest go', () => {
  const H = mk({ me: ['Fortunate Few', 'Sol Ring', 'Hill Giant'], op: ['Mind Stone', 'Serra Angel'], op2: ['Craw Wurm'] }, { ai: true, cards });
  H.put('me:Sol Ring'); H.put('me:Hill Giant'); H.put('op:Mind Stone'); H.put('op:Serra Angel'); H.put('op2:Craw Wurm'); H.put('op2:Forest');
  H.cast('me:Fortunate Few');
  const nl = ['me', 'op', 'op2'].flatMap(s => H.G(s).bf.filter(o => !o.def.isLand).map(o => s + ':' + o.def.name));
  const ch = H.log(/ chooses /);
  check('three chosen, three nonland permanents left', ch.length === 3 && nl.length === 3, [ch, nl]);
  check('WHO: no player kept one of its own', nl.every(x => !ch.some(c => c.trim().startsWith(x.split(':')[0] + ' chooses ' + x.split(':')[1]))), [ch, nl]);
  check('lands stay', H.bf('op2').includes('Forest'), H.bf('op2'));
  noGap(H);
});

row('You\'ve Been Caught Stealing, Threaten the Merchant: an opponent\'s creature that would not block must block', () => {
  const H = mk({ me: ["You've Been Caught Stealing", 'Craw Wurm'], op: ['Llanowar Elves'], op2: ['Wind Drake'] }, { cards });
  H.put('me:Craw Wurm'); H.put('op:Llanowar Elves'); H.put('op2:Wind Drake');
  H.ans.modes = 0;
  H.turn('me', { main1: () => H.cast("me:You've Been Caught Stealing", { modes: [0], keepTurn: true }), attack: [['me:Craw Wurm', 'op']] });
  check('Llanowar Elves blocked the Craw Wurm and died', H.z('op', 'graveyard').includes('Llanowar Elves'), [H.bf('op'), H.z('op', 'graveyard'), H.life()]);
  check('op took no combat damage', H.G('op').you.life === 40, H.life());
  check('no "block requirement not modelled" gap', !H.skips().some(s => /block requirement/.test(s)), H.skips());
});
row('Control: without the spell the Elves do not block', () => {
  const H = mk({ me: ['Craw Wurm'], op: ['Llanowar Elves'], op2: [] }, { cards });
  H.put('me:Craw Wurm'); H.put('op:Llanowar Elves');
  H.turn('me', { attack: [['me:Craw Wurm', 'op']] });
  check('the Elves live, op took 6', H.bf('op').includes('Llanowar Elves') && H.G('op').you.life === 34, [H.bf('op'), H.life()]);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
