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
//   self, this turn   "if this card is in your graveyard and it's your turn, you may cast it from your graveyard this turn"
//                     (Skyclave Shade): gy_permit rd.self, heard from the graveyard
//   gy target, power  "you may cast target instant or sorcery card with mana value less than or equal to his power from your
//                     graveyard … If you cast a spell this way, put a +1/+1 counter on ~" (Helmut Zemo): pwCap; the branch is
//                     k 'cast_way' (was text that answered false: the counter never came)
//   exiled top N      "exile the top eight cards of your library. You may cast an Aura spell from among them without paying its
//                     mana cost. Then put the rest on the bottom" (Herald of Amity): pool seen; read/tuck.js 'exiled' (the rest
//                     stayed in exile before)
//   choose exiled     "Choose a nonland card exiled this way. You may cast that card for as long as it remains exiled, and …
//                     any type" (Author of Shadows): permit chooseOne nonland, dur exiled
//   each to owner     "When this creature dies, put each permanent card exiled with it onto the battlefield under the control
//                     of that card's owner" (Trove Warden): put exiled_with rd.each / ownerCtl; read/exile.js links "each
//                     permanent card exiled with it"
//   kinds, hand or gy "You may put an Aura or Equipment card from your hand or graveyard onto the battlefield. If an Equipment
//                     is put onto the battlefield this way, you may attach it" (Vault 101: Birthday Party): rd.kinds
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t301-cards.json')).cards;
const L = require('./playtest-card-lock');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const toTop = (H, s, n) => { const g = H.G(s), Lb = g.you.library, o = H.find(s + ':' + n); const i = Lb.indexOf(o); if (i >= 0) Lb.splice(i, 1); else g.move(o, 'library'); if (Lb.indexOf(o) >= 0) Lb.splice(Lb.indexOf(o), 1); Lb.unshift(o); return o; };

const NAMES = ['Izzet Chemister', 'Epistolary Librarian', 'Sproutback Trudge', "Xander's Pact", 'Djinn of Wishes', 'Storm Cauldron', 'Skyclave Shade', 'Helmut Zemo, Mastermind', 'Herald of Amity', 'Author of Shadows', 'Trove Warden', 'Vault 101: Birthday Party'];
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

console.log('Skyclave Shade: landfall from the graveyard on your turn: you may cast it this turn');
for (const turn of ['me', 'op']) row('Skyclave Shade on ' + turn, () => {
  const H = mk({ me: ['Skyclave Shade', 'Forest x2', 'Swamp x3'], op: [], op2: [] }, { ai: true, cards });
  for (let i = 0; i < 3; i++) H.put('me:Swamp');
  const sh = H.put('me:Skyclave Shade', 'graveyard'); const g = H.G('me');
  H.t.active = H.G(turn);
  H.put('me:Forest');
  const opts = () => g.castFromOptions().map(x => x.obj.def.name);
  if (turn === 'me') {
    check('your turn: the landfall trigger fired from the graveyard', H.log(/Skyclave Shade triggers/).length === 1, H.log(null, 6));
    check('your turn: it may be cast from the graveyard', opts().includes('Skyclave Shade'), opts());
    const o = g.castFromOptions().find(x => x.obj === sh);
    if (o) { if (o.mark) o.mark(); g.cast(sh, o.info); H.settle(); }
    check('cast (paid {1}{B}) and on the battlefield', H.bf('me').some(x => /^Skyclave Shade/.test(x)) && H.log(/cast Skyclave Shade for 2/).length === 1, H.log(null, 6));
    g.move(sh, 'graveyard');
    check('back in the graveyard: no permission left (it was for that card there)', !opts().includes('Skyclave Shade'));
  } else {
    check('another player\'s turn: no trigger and no permission', H.log(/Skyclave Shade triggers/).length === 0 && !opts().includes('Skyclave Shade'), opts());
  }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Helmut Zemo: on attack, cast an instant or sorcery with mana value <= his power from your graveyard; counter if you did');
for (const [label, gy, want] of [['Lightning Bolt (1)', ['Lightning Bolt', 'Divination'], 'Lightning Bolt'], ['only Divination (3 > power 2)', ['Divination'], null]]) row('Helmut ' + label, () => {
  const H = mk({ me: ['Helmut Zemo, Mastermind', 'Lightning Bolt', 'Divination', 'Mountain x4'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Helmut Zemo, Mastermind'); for (const n of gy) H.put('me:' + n, 'graveyard');
  for (let i = 0; i < 4; i++) H.put('me:Mountain');
  H.turn('me', { attack: [['me:Helmut Zemo, Mastermind', 'op']] });
  if (want) {
    check(label + ': cast (paid) from the graveyard', H.log(/cast Lightning Bolt for 1/).length === 1, H.log(null, 8));
    check(label + ': exiled instead of the graveyard', H.z('me', 'exile').includes('Lightning Bolt') && !H.z('me', 'graveyard').includes('Lightning Bolt'), H.z('me', 'exile'));
    check(label + ': a +1/+1 counter on Helmut', H.ctr('me:Helmut Zemo, Mastermind') === 1, H.ctr('me:Helmut Zemo, Mastermind'));
    check('WHO: the damage went to an opponent (3 + 3 combat)', /me=40/.test(H.life()) && /op=34|op2=37/.test(H.life()), H.life());
  } else {
    check(label + ': nothing cast, no counter', H.log(/cast Divination/).length === 0 && H.ctr('me:Helmut Zemo, Mastermind') === 0 && H.z('me', 'graveyard').includes('Divination'));
  }
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Herald of Amity: exile the top eight, cast an Aura among them free, the rest to the bottom');
for (const [label, top, ai] of [['AI: Holy Strength', 'Holy Strength', true], ['person: Pacifism on op\'s creature', 'Pacifism', false]]) row('Herald ' + label, () => {
  const H = mk({ me: ['Herald of Amity', 'Pacifism', 'Holy Strength', 'Hill Giant', 'Lightning Bolt'], op: ['Walking Corpse'], op2: [] }, { ai, cards });
  H.put('op:Walking Corpse');
  const other = top === 'Pacifism' ? 'Holy Strength' : 'Pacifism';
  const g = H.G('me'); H.G('me').move(H.find('me:' + other), 'hand');
  for (const n of [top, 'Hill Giant', 'Lightning Bolt']) toTop(H, 'me', n);
  H.put('me:Herald of Amity', 'hand');
  const n0 = g.you.library.length;
  if (!ai) { H.ans = { may_cast: true }; H.aimObj = null; }
  if (!ai) { const was = H.t.active; H.t.active = g; for (const m of 'WWWWW') g.you.pool.push(m); g.cast(H.find('me:Herald of Amity'), g.castable(H.find('me:Herald of Amity'), 'hand')); H.settle(); H.t.active = was; }
  else H.cast('me:Herald of Amity');
  const onTo = top === 'Pacifism' ? H.bf('op').concat(H.bf('me')) : H.bf('me');
  check(label + ': the Aura was cast free', H.log(new RegExp('cast ' + top + ' without paying')).length === 1, { log: H.log(null, 8), asked: H.asked });
  check(label + ': on the battlefield', H.bf('me').includes(top), H.bf('me'));
  check(label + ': Hill Giant / Lightning Bolt (not Auras) not cast', H.log(/cast (Hill Giant|Lightning Bolt)/).length === 0);
  check(label + ': nothing left in exile; the other seven at the bottom', g.you.exile.length === 0 && g.you.library.length === n0 - 1 && g.you.library.slice(-7).some(o => o.def.name === 'Hill Giant'), { ex: H.z('me', 'exile'), n0, n: g.you.library.length });
  if (top === 'Pacifism') check('Pacifism is attached to a creature', !!H.ref('me:Pacifism').o && !!H.ref('me:Pacifism').o.attachedTo, onTo);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Author of Shadows: exile all opponents\' graveyards; one nonland card exiled this way may be cast while exiled, any mana');
row('Author of Shadows', () => {
  const H = mk({ me: ['Author of Shadows', 'Grizzly Bears'], op: ['Hill Giant', 'Forest'], op2: ['Lightning Bolt'] }, { ai: true, cards });
  H.put('op:Hill Giant', 'graveyard'); H.put('op:Forest', 'graveyard'); H.put('op2:Lightning Bolt', 'graveyard');
  H.put('me:Grizzly Bears', 'graveyard');
  H.cast('me:Author of Shadows');
  const g = H.G('me');
  check('WHO: both opponents\' graveyards exiled', H.z('op', 'graveyard').length === 0 && H.z('op2', 'graveyard').length === 0 && H.z('op', 'exile').length === 2 && H.z('op2', 'exile').includes('Lightning Bolt'));
  check('WHO: the caster\'s own graveyard untouched', H.z('me', 'graveyard').includes('Grizzly Bears'));
  const ok = g.you.exile.filter(o => g.exilePlayable(o));
  check('exactly one card may be cast, and it is not the land', ok.length === 1 && !ok[0].def.isLand, ok.map(o => o.def.name));
  const hg = ok[0];
  if (hg) {
    g.you.pool.length = 0; for (const m of 'UUUU') g.you.pool.push(m);
    const info = g.castable(hg, 'exile');
    check(hg.def.name + ' castable with blue mana only (any type)', !!info);
    if (info) { g.cast(hg, info); H.settle(); }
    check(hg.def.name + ' resolved for the caster', H.bf('me').some(x => x.startsWith('Hill Giant')) || H.log(/cast Lightning Bolt/).length === 1, H.bf('me'));
  }
  g.turnSeq += 3; H.t.round += 3;
  check('WHO: op cannot cast its own exiled cards', H.G('op').you.exile.every(o => !H.G('op').exilePlayable(o)));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Trove Warden: landfall exiles a permanent card (mana value 3 or less) from your graveyard; dies: each comes back');
row('Trove Warden', () => {
  const H = mk({ me: ['Trove Warden', 'Forest x3', 'Llanowar Elves', 'Hill Giant', 'Bonesplitter', 'Lightning Bolt'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('op:Walking Corpse');
  const w = H.put('me:Trove Warden'); for (const n of ['Llanowar Elves', 'Hill Giant', 'Bonesplitter', 'Lightning Bolt']) H.put('me:' + n, 'graveyard');
  H.aim(H.G('me'), H.find('me:Llanowar Elves')); H.put('me:Forest');
  H.aim(H.G('me'), H.find('me:Bonesplitter')); H.put('me:Forest');
  H.aim(H.G('me'), null);
  const ex = H.z('me', 'exile');
  check('Llanowar Elves and Bonesplitter exiled with it; Hill Giant (4) not', ex.includes('Llanowar Elves') && ex.includes('Bonesplitter') && !ex.includes('Hill Giant') && ex.every(n => H.find('me:' + n, ['exile']).exiledWith === w), ex);
  const other = H.put('me:Lightning Bolt', 'exile');
  H.G('me').move(w, 'graveyard'); H.settle();
  check('dies: both on the battlefield', H.bf('me').includes('Llanowar Elves') && H.bf('me').includes('Bonesplitter'), H.bf('me'));
  check('WHO: under their owner\'s (this seat\'s) control; the opponents got nothing', H.bf('op').join() === 'Walking Corpse' && H.bf('op2').length === 0, [H.bf('op'), H.bf('op2')]);
  check('a card not exiled with it stays in exile', other.zone === 'exile');
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Vault 101: Birthday Party: chapter II puts an Aura or Equipment from hand or graveyard; an Equipment may be attached');
for (const [label, card, zone, attach] of [['Equipment from the graveyard', 'Bonesplitter', 'graveyard', true], ['Aura from hand', 'Holy Strength', 'hand', false]]) row('Vault 101 ' + label, () => {
  const H = mk({ me: ['Vault 101: Birthday Party', 'Bonesplitter', 'Holy Strength', 'Walking Corpse', 'Hill Giant'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Walking Corpse'); H.put('me:' + card, zone); H.put('me:Hill Giant', zone);
  const v = H.put('me:Vault 101: Birthday Party');
  H.turn('me', {});
  check(label + ': chapter II', v.counters.lore === 2 && H.log(/chapter II$/).length === 1, v.counters);
  check(label + ': ' + card + ' on the battlefield', H.bf('me').includes(card), H.bf('me'));
  check(label + ': Hill Giant (neither) stays in the ' + zone, H.z('me', zone).includes('Hill Giant'));
  const o = H.ref('me:' + card).o, host = o && o.attachedTo;
  check(label + ': attached to a creature of this seat', !!host && H.G('me').bf.includes(host), { host: host && host.def.name, log: H.log(null, 10), pt: H.pt('me:Walking Corpse') });
  check(label + (attach ? ': attached by the Saga (attach)' : ': attached as it entered (303.4f), not by the Saga'), attach ? H.log(/attach Bonesplitter to/).length === 1 : H.log(/attach Holy Strength to/).length === 0, H.log(null, 8));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
