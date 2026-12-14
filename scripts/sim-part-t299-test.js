#!/usr/bin/env node
'use strict';
// Part test T299 (14 Dec, silent faults in verified cards that players have in their decks), rows played on the three-seat
// table of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t299-cards.json.
//   drew this way    read/amount.js count 'drewWho': "then you draw a card for each opponent who drew a card this way" (Cut a
//                    Deal) counts the players the draw BEFORE it made draw (effects.js drawOp ctx.drewWhoWay) (before: counted
//                    as permanents, 0: the caster drew nothing, silently)
//   untap them       read/untap.js: "creatures target player controls get +2/+2 … Untap them" (Great Oak Guardian): "them" are
//                    the creatures pumped (effects.js pump sets ctx.those / ctx.last for a one-player group) (before: the
//                    aimed PLAYER was asked for creatures: nothing untapped, silently)
//   that player's    effects.js ownTargets: "creatures target player / opponent controls get +2/+2" pumps the creatures of the
//                    player chosen on announce (ctx.tpPick) (before: an opponent chosen, the controller's own creatures, the
//                    Guardian included, got +2/+2, silently)
//   counters among  effects.js handCountKey ctrAmong + filter.js: "the number of counters among creatures target player controls"
//                    (Ferrafor, Young Yew) counts the chosen player's creatures (a target of its own) (before: always the
//                    controller's: an opponent with counters gave no Saprolings, silently)
//   other target     effects.js chosen: "you may exile up to one other target artifact or enchantment" (Return to Dust; 115.3)
//                    can't choose what an earlier step of the same ability targets (before: the AI chose the same Sol Ring
//                    twice; the second exile did nothing, silently)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const C = require('../engine2/sim/coverage');
const cards = require(path.join(__dirname, 'fixtures/parts/t299-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const cov = (H, name, f) => {
  const g = H.G('me'), o = H.find('me:' + name, ['library', 'hand', 'graveyard']) || H.ref('me:' + name).o, d = o.frontDef || o.def;
  C.reset(); C.begin(d, g);
  try { f(); } finally { C.end(); }
  const recs = C.records(d, C.summarize(d, { hits: C.COV.hits, statics: C.COV.statics, listed: C.COV.listed, attempts: C.COV.notes.attempts }));
  C.reset(); return recs;
};
const hands = H => ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length);

console.log('Cut a Deal: you draw one card for each opponent who drew this way');
row('Cut a Deal', () => {
  const H = mk({ me: ['Cut a Deal'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Cut a Deal', 'hand');
  const recs = cov(H, 'Cut a Deal', () => check('Cut a Deal: cast', !!H.cast('me:Cut a Deal')));
  check('Cut a Deal: each opponent drew 1, the caster drew 2 (one per opponent)', JSON.stringify(hands(H)) === '[2,1,1]', hands(H));
  check('Cut a Deal: no gap, every part seen working', !H.skips().length && !recs.length, { skips: H.skips(), recs });
});
row('Cut a Deal, one opponent left', () => {
  const H = mk({ me: ['Cut a Deal'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Cut a Deal', 'hand'); H.G('op2').eliminated = true; H.G('op2').you.life = 0;
  const T = H.t; if (T && T.eliminate) T.eliminate(H.G('op2'));
  check('Cut a Deal (2): cast', !!H.cast('me:Cut a Deal'));
  const h = hands(H);
  check('Cut a Deal (2): the opponent left drew 1, the caster 1, the gone seat none', h[0] === 1 && h[1] === 1 && h[2] === 0, h);
});

console.log('Great Oak Guardian: creatures target player controls get +2/+2, untap them');
row('Great Oak Guardian, your own creatures', () => {
  const H = mk({ me: ['Great Oak Guardian', 'Walking Corpse'], op: ['Walking Corpse'], op2: ['Walking Corpse'] }, { ai: true, cards });
  H.put('me:Walking Corpse'); H.put('op:Walking Corpse'); H.put('op2:Walking Corpse');
  for (const s of ['me', 'op', 'op2']) H.ref(s + ':Walking Corpse').o.tapped = true;
  H.put('me:Great Oak Guardian', 'hand');
  const recs = cov(H, 'Great Oak Guardian', () => check('Guardian: cast', !!H.cast('me:Great Oak Guardian', { aim: 'player:me' })));
  check('Guardian: my Corpse 4/4 and untapped', H.pt('me:Walking Corpse') === '4/4' && !H.ref('me:Walking Corpse').o.tapped, [H.pt('me:Walking Corpse'), H.ref('me:Walking Corpse').o.tapped]);
  check('Guardian: the opponents\' Corpses unchanged and still tapped', H.pt('op:Walking Corpse') === '2/2' && H.ref('op:Walking Corpse').o.tapped && H.pt('op2:Walking Corpse') === '2/2' && H.ref('op2:Walking Corpse').o.tapped);
  check('Guardian: every part seen working', !recs.length && !H.skips().length, { recs, skips: H.skips() });
});
row('Great Oak Guardian, an opponent\'s creatures', () => {
  const H = mk({ me: ['Great Oak Guardian', 'Walking Corpse'], op: ['Walking Corpse'], op2: ['Walking Corpse'] }, { ai: true, cards });
  H.put('me:Walking Corpse'); H.put('op:Walking Corpse'); H.put('op2:Walking Corpse');
  for (const s of ['me', 'op', 'op2']) H.ref(s + ':Walking Corpse').o.tapped = true;
  H.put('me:Great Oak Guardian', 'hand');
  check('Guardian (op2): cast', !!H.cast('me:Great Oak Guardian', { aim: 'player:op2' }));
  check('Guardian (op2): op2\'s Corpse 4/4 and untapped', H.pt('op2:Walking Corpse') === '4/4' && !H.ref('op2:Walking Corpse').o.tapped, [H.pt('op2:Walking Corpse'), H.ref('op2:Walking Corpse').o.tapped]);
  check('Guardian (op2): mine and op\'s unchanged, still tapped', H.pt('me:Walking Corpse') === '2/2' && H.ref('me:Walking Corpse').o.tapped && H.pt('op:Walking Corpse') === '2/2' && H.ref('op:Walking Corpse').o.tapped);
});

row('Great Oak Guardian, the person chooses an opponent', () => {
  const H = mk({ me: ['Great Oak Guardian', 'Walking Corpse'], op: ['Walking Corpse'], op2: ['Walking Corpse'] }, { ai: false, cards });
  H.put('me:Walking Corpse'); H.put('op:Walking Corpse'); H.put('op2:Walking Corpse');
  for (const s of ['me', 'op', 'op2']) H.ref(s + ':Walking Corpse').o.tapped = true;
  H.ans.target_player = 'op'; H.put('me:Great Oak Guardian', 'hand');
  check('Guardian (person, op): cast', !!H.cast('me:Great Oak Guardian'));
  check('Guardian (person, op): asked for the player', H.asked.some(q => /^target_player/.test(q)), H.asked);
  check('Guardian (person, op): op\'s Corpse 4/4 and untapped; mine and op2\'s unchanged and tapped', H.pt('op:Walking Corpse') === '4/4' && !H.ref('op:Walking Corpse').o.tapped && H.pt('me:Walking Corpse') === '2/2' && H.ref('me:Walking Corpse').o.tapped && H.pt('op2:Walking Corpse') === '2/2' && H.ref('op2:Walking Corpse').o.tapped, ['me', 'op', 'op2'].map(s => H.pt(s + ':Walking Corpse')));
});

console.log('Return to Dust: the second target is another artifact or enchantment');
row('Return to Dust', () => {
  const H = mk({ me: ['Return to Dust'], op: ['Sol Ring'], op2: ['Sol Ring'] }, { ai: true, cards });
  H.put('op:Sol Ring'); H.put('op2:Sol Ring'); H.put('me:Return to Dust', 'hand'); H.G('me').phase = 'main1';
  const recs = cov(H, 'Return to Dust', () => check('Return to Dust: cast', !!H.cast('me:Return to Dust', { pool: ['W', 'W', 'C', 'C'] })));
  check('Return to Dust: both Sol Rings exiled (two different targets)', !H.bf('op').length && !H.bf('op2').length && H.z('op', 'exile').length === 1 && H.z('op2', 'exile').length === 1, [H.bf('op'), H.bf('op2')]);
  check('Return to Dust: every part seen working', !recs.length && !H.skips().length, { recs, skips: H.skips() });
});
row('Return to Dust, only one target there', () => {
  const H = mk({ me: ['Return to Dust'], op: ['Sol Ring'], op2: [] }, { ai: true, cards });
  H.put('op:Sol Ring'); H.put('me:Return to Dust', 'hand'); H.G('me').phase = 'main1';
  check('Return to Dust (1): cast', !!H.cast('me:Return to Dust', { pool: ['W', 'W', 'C', 'C'] }));
  check('Return to Dust (1): the one Sol Ring exiled, nothing else', !H.bf('op').length && H.z('op', 'exile').length === 1 && !H.z('me', 'exile').length && !H.z('op2', 'exile').length);
});

console.log('Ferrafor, Young Yew: Saprolings equal to the counters among creatures target player controls');
row('Ferrafor, the AI', () => {
  const H = mk({ me: ['Ferrafor, Young Yew', 'Walking Corpse'], op: ['Walking Corpse'], op2: ['Walking Corpse'] }, { ai: true, cards });
  H.put('me:Walking Corpse'); H.G('me').addCounter(H.ref('me:Walking Corpse').o, '+1/+1', 1);
  H.put('op:Walking Corpse'); H.G('op').addCounter(H.ref('op:Walking Corpse').o, '+1/+1', 3);
  H.put('op2:Walking Corpse'); H.G('op2').addCounter(H.ref('op2:Walking Corpse').o, '+1/+1', 2);
  H.put('me:Ferrafor, Young Yew', 'hand');
  check('Ferrafor (AI): cast', !!H.cast('me:Ferrafor, Young Yew'));
  const sap = H.bf('me').filter(n => n === 'Saproling').length;
  check('Ferrafor (AI): 3 Saprolings (op has the most counters), none for the others', sap === 3 && !H.bf('op').includes('Saproling') && !H.bf('op2').includes('Saproling'), H.bf('me'));
});
row('Ferrafor, the person chooses', () => {
  const H = mk({ me: ['Ferrafor, Young Yew', 'Walking Corpse'], op: ['Walking Corpse'], op2: ['Walking Corpse'] }, { ai: false, cards });
  H.put('me:Walking Corpse'); H.G('me').addCounter(H.ref('me:Walking Corpse').o, '+1/+1', 1);
  H.put('op:Walking Corpse'); H.G('op').addCounter(H.ref('op:Walking Corpse').o, '+1/+1', 3);
  H.put('op2:Walking Corpse'); H.G('op2').addCounter(H.ref('op2:Walking Corpse').o, '+1/+1', 2);
  H.ans.target_player = 'op2'; H.put('me:Ferrafor, Young Yew', 'hand');
  check('Ferrafor (person): cast', !!H.cast('me:Ferrafor, Young Yew'));
  const sap = H.bf('me').filter(n => n === 'Saproling').length;
  check('Ferrafor (person, op2): 2 Saprolings (op2\'s counters, not mine or op\'s)', sap === 2, [H.bf('me'), H.asked]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
