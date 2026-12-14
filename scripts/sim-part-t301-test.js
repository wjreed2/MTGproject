#!/usr/bin/env node
'use strict';
// Part test T301 (14 Dec, words:play_from_zone of the cards in real users' decks): rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t301-cards.json.
//   exiled_with any   "Cast any number of cards exiled with this creature without paying their mana costs" (Izzet Chemister):
//                     cast_now pool exiled_with, max any, after the source was sacrificed as a cost
//   hand, X is <amt>  "with mana value X or less from your hand …, where X is <amount>" (Epistolary Librarian): mvCap amt
//   self from gy      "you may cast this creature from your graveyard" in a trigger (Sproutback Trudge): pool self_gy, the
//                     trigger heard from the graveyard (cards.js rec.gy)
//   pay life permit   "You may cast spells from among those cards this turn. If you cast a spell this way, pay life equal to
//                     that spell's mana value rather than pay its mana cost" (Xander's Pact): permit, o.playLife (119.4)
//   top, play         "Reveal the top card … You may play that card without paying its mana cost. If you don't, exile it"
//                     (Djinn of Wishes): pool top_play (a land with a land play left on your own turn, 305.1)
//   each player land  "Each player may play an additional land during each of their turns" (Storm Cauldron): Game#landPlays
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t301-cards.json')).cards;
const L = require('./playtest-card-lock');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const toTop = (H, s, n) => { const g = H.G(s), Lb = g.you.library, o = H.find(s + ':' + n); const i = Lb.indexOf(o); if (i >= 0) Lb.splice(i, 1); else g.move(o, 'library'); if (Lb.indexOf(o) >= 0) Lb.splice(Lb.indexOf(o), 1); Lb.unshift(o); return o; };

const NAMES = ['Izzet Chemister', 'Epistolary Librarian', 'Sproutback Trudge', "Xander's Pact", 'Djinn of Wishes', 'Storm Cauldron'];
console.log('the readers');
row('readers', () => {
  const H = mk({ me: NAMES }, { ai: true, cards });
  for (const n of NAMES) { const parts = [...L.partsOf(H.def(n))].filter(p => p === 'words:play_from_zone'); check(`${n}: no words:play_from_zone`, parts.length === 0, parts); }
});

console.log('Izzet Chemister: cast any number of the cards exiled with it, free, after it was sacrificed');
row('Izzet Chemister', () => {
  const H = mk({ me: ['Izzet Chemister', 'Lightning Bolt', 'Opt'], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  H.put('me:Izzet Chemister'); H.put('me:Lightning Bolt', 'graveyard'); H.put('me:Opt', 'graveyard');
  const opBolt = H.put('op:Lightning Bolt', 'exile');
  check('exile ability resolves', H.activate('me:Izzet Chemister', 0, { pool: ['R'], aim: 'me:Lightning Bolt' }) === true);
  const bolt = H.find('me:Lightning Bolt');
  check('Lightning Bolt exiled with the Chemister', bolt.zone === 'exile' && bolt.exiledWith && bolt.exiledWith.def.name === 'Izzet Chemister');
  H.ref('me:Izzet Chemister').o.tapped = false; H.G('me').dirty();
  const before = H.life();
  check('sacrifice ability resolves', H.activate('me:Izzet Chemister', 1, { pool: ['R', 'R'] }) === true);
  check('the Chemister was sacrificed', H.z('me', 'graveyard').includes('Izzet Chemister'));
  check('Lightning Bolt was cast (now in the graveyard)', H.z('me', 'graveyard').includes('Lightning Bolt') && !H.z('me', 'exile').includes('Lightning Bolt'), { gy: H.z('me', 'graveyard'), ex: H.z('me', 'exile') });
  check('free (log)', H.log(/cast Lightning Bolt without paying/).length === 1, H.log(null, 8));
  check('3 damage dealt to an opponent', H.life() !== before && /me=40/.test(H.life()), H.life());
  check('Opt was not exiled with it: still in the graveyard, not cast', H.z('me', 'graveyard').includes('Opt') && H.log(/cast Opt/).length === 0);
  check('WHO: another player\'s exiled card (not exiled with it) is not cast', opBolt.zone === 'exile');
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Epistolary Librarian: mana value X or less from your hand, X = attacking creatures');
for (const [label, extra, want, not] of [['two attackers', true, 'Opt', 'Divination'], ['one attacker', false, null, 'Divination']]) row('Librarian ' + label, () => {
  const H = mk({ me: ['Epistolary Librarian', 'Walking Corpse', 'Divination', 'Opt'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Epistolary Librarian'); H.put('me:Walking Corpse'); H.put('me:Divination', 'hand');
  if (want) H.put('me:Opt', 'hand'); else H.put('me:Opt', 'exile');
  const attack = [['me:Epistolary Librarian', 'op']].concat(extra ? [['me:Walking Corpse', 'op']] : []);
  H.turn('me', { attack });
  if (want) check(`${label}: ${want} (mana value 1) cast free`, H.log(new RegExp('cast ' + want + ' without paying')).length === 1, H.log(null, 10));
  check(`${label}: ${not} (mana value 3) not cast`, H.z('me', 'hand').includes(not) && H.log(new RegExp('cast ' + not)).length === 0, H.z('me', 'hand'));
  check(`${label}: no gaps`, H.skips().length === 0, H.skips());
});

console.log('Sproutback Trudge: cast it from the graveyard at your end step if you gained life');
for (const gain of [true, false]) row('Trudge gain=' + gain, () => {
  const H = mk({ me: ['Sproutback Trudge', 'Revitalize', 'Forest x8'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Sproutback Trudge', 'graveyard'); H.put('me:Revitalize', 'hand');
  for (let i = 0; i < 8; i++) H.put('me:Forest');
  H.turn('me', { main1: () => { if (gain) H.cast('me:Revitalize', { keepTurn: true }); } });
  if (gain) {
    check('gained life: the trigger fired from the graveyard', H.log(/Sproutback Trudge triggers/).length === 1, H.log(null, 8));
    check('gained life: Trudge cast (paid) and on the battlefield', H.bf('me').some(x => /^Sproutback Trudge/.test(x)) && H.log(/cast Sproutback Trudge for 6/).length === 1, H.log(null, 8));
  } else {
    check('no life gained: no trigger, Trudge stays in the graveyard', H.z('me', 'graveyard').includes('Sproutback Trudge') && H.log(/Sproutback Trudge triggers/).length === 0);
  }
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Trudge on the battlefield: no trigger', () => {
  const H = mk({ me: ['Sproutback Trudge', 'Revitalize'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Sproutback Trudge'); H.put('me:Revitalize', 'hand');
  H.turn('me', { main1: () => H.cast('me:Revitalize', { keepTurn: true }) });
  check('on the battlefield it does not trigger', H.log(/Sproutback Trudge triggers/).length === 0, H.log(null, 6));
});

console.log("Xander's Pact: cast spells from among the opponents' exiled cards this turn, paid with life");
row("Xander's Pact", () => {
  const H = mk({ me: ["Xander's Pact"], op: ['Hill Giant', 'Opt'], op2: ['Divination'] }, { ai: true, cards });
  toTop(H, 'op', 'Hill Giant'); toTop(H, 'op2', 'Divination');
  H.cast("me:Xander's Pact");
  const g = H.G('me');
  check('WHO: each opponent exiled their top card', H.z('op', 'exile').includes('Hill Giant') && H.z('op2', 'exile').includes('Divination'), [H.z('op', 'exile'), H.z('op2', 'exile')]);
  check('WHO: the caster exiled nothing of their own', !H.G('me').you.exile.some(o => !o.stolen && o.home === undefined && o.def.name !== 'Hill Giant' && o.def.name !== 'Divination'));
  const hg = g.you.exile.find(o => o.def.name === 'Hill Giant'), dv = g.you.exile.find(o => o.def.name === 'Divination');
  check('both are castable by the caster this turn', !!hg && !!dv && g.exilePlayable(hg) && g.exilePlayable(dv));
  check('WHO: op cannot cast its own exiled Hill Giant', !H.G('op').exilePlayable(H.find('op:Hill Giant', ['exile'])));
  g.you.pool.length = 0;
  const info = g.castable(hg, 'exile');
  check('Hill Giant castable with no mana (life instead)', !!info);
  if (info) { g.cast(hg, info); H.settle(); }
  check('paid 4 life (its mana value), no mana', /me=36 /.test(H.life() + ' '), H.life());
  check('Hill Giant is on the caster\'s battlefield', H.bf('me').some(x => /^Hill Giant/.test(x)), H.bf('me'));
  check('Divination still castable this turn (any of them, not one)', g.exilePlayable(dv));
  g.you.life = 2;
  check('119.4: with 2 life, Divination (mana value 3) is not castable', !g.exilePlayable(dv));
  g.you.life = 36;
  g.turnSeq += 1; H.t.round++;
  check('next turn: the permission has ended', !g.exilePlayable(dv));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Djinn of Wishes: play the revealed top card free; if you don\'t, exile it');
for (const [top, lands, active, want] of [['Hill Giant', 0, 'me', 'cast'], ['Lightning Bolt', 0, 'me', 'cast'], ['Forest', 0, 'me', 'land'], ['Forest', 1, 'me', 'exile'], ['Forest', 0, 'op', 'exile']]) row(`Djinn ${top} ${lands} ${active}`, () => {
  const H = mk({ me: ['Djinn of Wishes', 'Hill Giant', 'Lightning Bolt'], op: [], op2: [] }, { ai: true, cards });
  const d = H.put('me:Djinn of Wishes'); d.counters = { wish: 3 };
  toTop(H, 'me', top);
  H.G('me').you.landsPlayed = lands;
  if (active === 'op') H.t.active = H.G('op');
  const r = H.activate('me:Djinn of Wishes', 0, { pool: ['U', 'U', 'U', 'U'], keepTurn: active === 'op' });
  const tag = `${top} (lands played ${lands}, ${active}'s turn)`;
  check(tag + ': activated, one wish counter removed', r === true && d.counters.wish === 2, d.counters);
  if (want === 'cast') check(tag + ': cast free', H.log(new RegExp('cast ' + top + ' without paying')).length === 1 && !H.z('me', 'exile').includes(top), H.log(null, 6));
  if (want === 'land') check(tag + ': played as the land play', H.bf('me').includes(top) && H.G('me').you.landsPlayed === 1, H.bf('me'));
  if (want === 'exile') check(tag + ': not played, exiled', H.z('me', 'exile').includes(top) && !H.bf('me').includes(top), { ex: H.z('me', 'exile'), bf: H.bf('me') });
  check(tag + ': no gaps', H.skips().length === 0, H.skips());
});

console.log('Storm Cauldron: each player may play an additional land during each of their turns');
row('Storm Cauldron', () => {
  const H = mk({ me: ['Storm Cauldron'], op: [], op2: [] }, { ai: true, cards });
  const base = ['me', 'op', 'op2'].map(s => H.G(s).landPlays());
  H.put('me:Storm Cauldron');
  const now = ['me', 'op', 'op2'].map(s => H.G(s).landPlays());
  check('WHO: every player gets one more land play', now.every((n, i) => n === base[i] + 1), { base, now });
  H.G('me').move(H.ref('me:Storm Cauldron').o, 'graveyard');
  check('gone: back to one', ['me', 'op', 'op2'].every((s, i) => H.G(s).landPlays() === base[i]));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
