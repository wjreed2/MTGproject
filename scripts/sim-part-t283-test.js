#!/usr/bin/env node
'use strict';
// Part test T283 (rank <= 10000 batch words:replacement), played on three seats: every row runs with the card's controller on
// each seat (a), its opponents on d and e. Read by read/replacement.js; applied by Game#gyReplace / Game#move / Game#drawReplaced.
//   gy notCtl  "If a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead": not a card
//              its controller controlled last (a stolen permanent goes to its owner's graveyard); the exiled cards are linked to the
//              permanent ("cards exiled with ~", 607.2a).
//   gy rider pay  "If a nontoken creature an opponent controls would die, exile it instead. When you do, you may pay {2}. If you do,
//              create …": the reflexive trigger asks for the payment (603.12).
//   draw tutor "As long as ~ has six or more quest counters on it, if you would draw a card, you may instead search your library for a
//              card, put that card into your hand, then shuffle" (614.6: not a draw), the counters checked at each draw.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t283-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Plains x12']);
function row(label, fn, human) {
  for (const a of human ? ['me'] : S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: !human, cards }); fn(H, a, d, e, `${label} [${a}${human ? ', person' : ''}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const VAL = 'Valgavoth, Terror Eater', VTN = 'Valentin, Dean of the Vein', ARC = 'Archmage Ascension';
const die = (H, s) => { const { g, o } = H.ref(s); g.move(o, 'graveyard'); H.settle(); };
const pests = (H, s) => H.G(s).bf.filter(o => o.isToken && /Pest/.test(o.def.name)).length;

// -- Valgavoth: an opponent's creature, discarded card and milled card are exiled with it; its own and a stolen one are not --
row('Valgavoth: d\'s and e\'s dying creatures are exiled with Valgavoth; a\'s own goes to a\'s graveyard', (H, a, d, e, L) => {
  const v = H.put(a + ':' + VAL); H.put(d + ':Hill Giant'); H.put(e + ':Llanowar Elves'); H.put(a + ':Hill Giant');
  die(H, d + ':Hill Giant'); die(H, e + ':Llanowar Elves'); die(H, a + ':Hill Giant');
  const hg = H.G(d).you.exile.find(o => o.def.name === 'Hill Giant'), le = H.G(e).you.exile.find(o => o.def.name === 'Llanowar Elves');
  check(L + ': d\'s Hill Giant exiled, not in d\'s graveyard', !!hg && !H.z(d, 'graveyard').includes('Hill Giant'), H.z(d, 'graveyard'));
  check(L + ': e\'s Llanowar Elves exiled', !!le && !H.z(e, 'graveyard').includes('Llanowar Elves'), H.z(e, 'graveyard'));
  check(L + ': both linked to Valgavoth', !!hg && hg.exiledWith === v && !!le && le.exiledWith === v);
  check(L + ': a\'s own Hill Giant in a\'s graveyard', H.z(a, 'graveyard').includes('Hill Giant') && !H.z(a, 'exile').includes('Hill Giant'), H.z(a, 'exile'));
  H.G(a).syncExiledWith();
  check(L + ': a may play the exiled Hill Giant (a stand-in in a\'s exile)', H.G(a).you.exile.some(o => o.stolen && o.stolen.card === hg));
  check(L + ': d may not', !H.G(d).you.exile.some(o => o.stolen));
  // during a's turn a casts it for 4 life (its mana value) instead of its mana cost
  const n = H.G(a).you.exile.find(o => o.stolen && o.stolen.card === hg), life0 = H.G(a).you.life;
  H.t.active = H.G(a); H.G(a).phase = 'main1';
  const info = n && H.G(a).exilePlayable(n) && H.G(a).castable(n, 'exile');   // (the legal-actions path asks exilePlayable first)
  check(L + ': castable from exile on a\'s turn', !!info);
  if (info) { H.G(a).cast(n, info); H.settle(); }
  check(L + ': Hill Giant on a\'s battlefield, a paid 4 life', H.bf(a).some(x => /^Hill Giant/.test(x)) && H.G(a).you.life === life0 - 4, { bf: H.bf(a), life: H.G(a).you.life, life0 });
  noGap(H, L);
});
row('Valgavoth: a card d discards or mills is exiled; with Valgavoth gone it is not', (H, a, d, e, L) => {
  const v = H.put(a + ':' + VAL); const c = H.put(d + ':Lightning Bolt', 'hand'); H.put(d + ':Divination', 'library');
  H.G(d).move(c, 'graveyard'); H.G(d).move(H.find(d + ':Divination', ['library']), 'graveyard'); H.settle();
  check(L + ': Bolt (from hand) and Divination (from library) exiled', H.z(d, 'exile').includes('Lightning Bolt') && H.z(d, 'exile').includes('Divination') && !H.z(d, 'graveyard').length, H.z(d, 'graveyard'));
  H.G(a).move(v, 'graveyard'); H.settle(); H.put(e + ':Hill Giant'); die(H, e + ':Hill Giant');
  check(L + ': without Valgavoth e\'s Hill Giant goes to e\'s graveyard', H.z(e, 'graveyard').includes('Hill Giant'), H.z(e, 'exile'));
  noGap(H, L);
});
row('Valgavoth: a creature a stole from d dies: into d\'s graveyard (a controlled it); a token is not a card', (H, a, d, e, L) => {
  H.put(a + ':' + VAL); const hg = H.put(d + ':Hill Giant');
  const st = H.G(a).takeControl(hg, {}); H.settle();
  check(L + ': a controls it', !!st && H.bf(a).some(x => /^Hill Giant/.test(x)), H.bf(a));
  die(H, a + ':Hill Giant');
  check(L + ': Hill Giant in d\'s graveyard, not exiled', H.z(d, 'graveyard').includes('Hill Giant') && !H.z(d, 'exile').includes('Hill Giant'), { gy: H.z(d, 'graveyard'), ex: H.z(d, 'exile') });
  H.cast(d + ':Raise the Alarm'); const tk = H.G(d).bf.filter(o => o.isToken).length;
  for (const o of H.G(d).bf.filter(o => o.isToken)) H.G(d).move(o, 'graveyard'); H.settle();
  check(L + ': d\'s two Soldier tokens died, none in exile', tk === 2 && !H.G(d).you.exile.some(o => o.isToken), tk);
  noGap(H, L);
});

// -- Valentin: an opponent's nontoken creature is exiled; when it is, a may pay {2} for a Pest --
row('Valentin: d\'s Hill Giant dies, a has {2}: exiled, a pays, one Pest for a only', (H, a, d, e, L) => {
  H.put(a + ':' + VTN); H.put(a + ':Plains'); H.put(a + ':Plains'); H.put(d + ':Hill Giant');
  die(H, d + ':Hill Giant');
  check(L + ': Hill Giant exiled', H.z(d, 'exile').includes('Hill Giant') && !H.z(d, 'graveyard').includes('Hill Giant'), H.z(d, 'graveyard'));
  check(L + ': one Pest for a', pests(H, a) === 1, H.bf(a));
  check(L + ': two Plains tapped to pay', H.G(a).bf.filter(o => o.def.name === 'Plains' && o.tapped).length === 2, H.bf(a));
  check(L + ': no Pest for d / e', pests(H, d) + pests(H, e) === 0);
  noGap(H, L);
});
row('Valentin: no mana: exiled, no Pest; a token and a\'s own creature are not exiled', (H, a, d, e, L) => {
  H.put(a + ':' + VTN); H.put(e + ':Hill Giant'); H.put(a + ':Llanowar Elves');
  die(H, e + ':Hill Giant');
  check(L + ': e\'s Hill Giant exiled', H.z(e, 'exile').includes('Hill Giant'), H.z(e, 'graveyard'));
  check(L + ': no Pest', pests(H, a) === 0, H.bf(a));
  die(H, a + ':Llanowar Elves');
  check(L + ': a\'s own Elves in a\'s graveyard', H.z(a, 'graveyard').includes('Llanowar Elves'), H.z(a, 'exile'));
  H.cast(d + ':Raise the Alarm'); for (const o of H.G(d).bf.filter(o => o.isToken)) H.G(d).move(o, 'graveyard'); H.settle();
  check(L + ': d\'s tokens not exiled, no Pest', !H.G(d).you.exile.some(o => o.isToken) && pests(H, a) === 0);
  noGap(H, L);
});
row('Valentin: the person declines the {2}: exiled, no Pest, lands untapped', (H, a, d, e, L) => {
  H.ans.may_pay = false;
  H.put(a + ':' + VTN); H.put(a + ':Plains'); H.put(a + ':Plains'); H.put(d + ':Hill Giant'); die(H, d + ':Hill Giant');
  check(L + ': exiled', H.z(d, 'exile').includes('Hill Giant'));
  check(L + ': asked to pay', H.asked.some(q => /may_pay/.test(q)), H.asked);
  check(L + ': no Pest, no Plains tapped', pests(H, a) === 0 && !H.G(a).bf.some(o => o.tapped), H.bf(a));
  noGap(H, L);
}, true);
row('Valentin: the person pays the {2}: one Pest', (H, a, d, e, L) => {
  H.ans.may_pay = true;
  H.put(a + ':' + VTN); H.put(a + ':Plains'); H.put(a + ':Plains'); H.put(e + ':Hill Giant'); die(H, e + ':Hill Giant');
  check(L + ': exiled, one Pest for the person', H.z(e, 'exile').includes('Hill Giant') && pests(H, a) === 1, H.bf(a));
  noGap(H, L);
}, true);

// -- Archmage Ascension: six quest counters: a's draws are searches; five: plain draws; opponents' draws untouched --
const tutorNotes = H => H.log(/searches their library/).length;
row('Archmage Ascension with six quest counters: a\'s draw is a search; d\'s and e\'s draws are draws', (H, a, d, e, L) => {
  const o = H.put(a + ':' + ARC); o.counters = Object.assign({}, o.counters, { quest: 6 });
  const h0 = H.G(a).you.hand.length, l0 = H.G(a).you.library.length, dr0 = H.G(a).drawnThisTurn || 0;
  H.G(a).draw(1); H.settle();
  check(L + ': one card more in hand, one less in library', H.G(a).you.hand.length === h0 + 1 && H.G(a).you.library.length === l0 - 1);
  check(L + ': searched, not drawn', tutorNotes(H) === 1 && (H.G(a).drawnThisTurn || 0) === dr0, H.log(/Archmage|draw/));
  H.G(d).draw(1); H.G(e).draw(1); H.settle();
  check(L + ': d and e draw normally', tutorNotes(H) === 1);
  noGap(H, L);
});
row('Archmage Ascension with five quest counters: a draws', (H, a, d, e, L) => {
  const o = H.put(a + ':' + ARC); o.counters = Object.assign({}, o.counters, { quest: 5 });
  const h0 = H.G(a).you.hand.length; H.G(a).draw(1); H.settle();
  check(L + ': a drew one card, no search', H.G(a).you.hand.length === h0 + 1 && tutorNotes(H) === 0);
  noGap(H, L);
});
row('Archmage Ascension: the person searches for Lightning Bolt from the bottom of the library', (H, a, d, e, L) => {
  const o = H.put(a + ':' + ARC); o.counters = Object.assign({}, o.counters, { quest: 6 });
  const lib = H.G(a).you.library, b = lib.find(c => c.def.name === 'Lightning Bolt'); lib.splice(lib.indexOf(b), 1); lib.push(b);
  H.ans.replacement = 1; H.ans.cards = 'Lightning Bolt';
  H.G(a).draw(1); H.settle();
  check(L + ': Lightning Bolt in hand', H.z(a, 'hand').includes('Lightning Bolt'), H.z(a, 'hand'));
  check(L + ': asked whether to search', H.asked.some(q => /replacement/.test(q) && /Search your library/.test(q)), H.asked);
  noGap(H, L);
}, true);
row('Archmage Ascension: the person declines: a plain draw (the top card)', (H, a, d, e, L) => {
  const o = H.put(a + ':' + ARC); o.counters = Object.assign({}, o.counters, { quest: 6 });
  H.ans.replacement = 0; const top = H.G(a).you.library[0];
  H.G(a).draw(1); H.settle();
  check(L + ': drew the top card, no search', top.zone === 'hand' && tutorNotes(H) === 0, top.zone);
  noGap(H, L);
}, true);

console.log(`sim-part-t283: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
