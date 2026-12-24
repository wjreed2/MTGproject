#!/usr/bin/env node
'use strict';
// Part test T217 (rank <= 10000 shard: reanimate, destroy, exile, bounce, control, sacrifice, search, reveal), each a general rule:
//  - read/modal.js readChoice + filter.js: "Choose odd or even. <Destroy / Exile / Return> each creature with mana value / power of
//    the chosen quality." filed as two modes, one per quality (Extinction Event, Mutinous Massacre, Zimone's Hypothesis): one
//    choice as it resolves (the person is asked "Odd / Even"), the mode's filter "mana value odd", "power is even (zero is
//    even)" read by filter.js (202.3: zero is even); read/destroy.js and read/bounce.js leave the quality to that filter.
//  - read/bounce.js rd.ctlTax: "Return target creature to its owner's hand unless its controller pays {N}" (Crystal Shard, Erratic
//    Portal): the target's controller (the person is asked; the caster too, for their own creature) may pay as it resolves.
//  - read/reveal.js 'duel' + effects.js duelReveal: "you and target opponent / two target players each reveal the top card of
//    their library, each lose life equal to the mana value of the card revealed by the other player, then each put the card
//    they revealed into their hand" (Keen Duelist, Parker Luck): who is asserted on three seats.
//  - filter.js: "Equipment, instant, or sorcery card" (Thor, God of Thunder): a card of any listed card type or subtype.
//  - read/bounce.js rd.sameName: "Return target nonland permanent and all other permanents with the same name as that
//    permanent to their owners' hands" (Echoing Truth): every seat's copies, each to its owner's hand.
//  - read/bounce.js rd.colorChoice: "Return all permanents of the color of your choice to their owners' hands" (Wash Out): the
//    color chosen as it resolves (the person is asked), every seat's permanents of it.
//  - read/gain_control.js + filter.js: "Gain control of each noncommander creature with mana value 3 or less" (Subjugate the
//    Hobbits): every seat's creature of mana value 3 or less except commanders (903.3).
//  - read/gain_control.js 'give' to 'target_nonowner': "Target player other than this artifact's owner gains control of it"
//    (Crown of Doom): never its owner, even after it changed hands.
//  - read/destroy.js exceptKinds 'commander': "Destroy all creatures and planeswalkers except for commanders" (Slash the Ranks).
//  - read/sacrifice_forced.js: the data's "the greatest power among creatures they control" without "with" (Gix's Command);
//    nounFilter "Zombies" / "Blood tokens" (subtypes.json is lower case); "you may sacrifice up to three Zombies" (Ravenous
//    Rotbelly: rd.upTo, pilot.chooseSacAny max, the person asked "up to 3").
//  - read/exile.js: "exile a card from your graveyard at random" (Advanced Reconstruction).
//  - read/destroy.js: "Destroy those creatures" after an all-creatures effect with no target (Day of Black Sun): the same filter.
//  - read/sacrifice_forced.js rd.whole: "you may sacrifice two Blood tokens. If you do" with only one: nothing (Strefan).
//  - read/sacrifice_forced.js walkAbility: an effect whose own words only end the clause ("a creature of their choice") takes the
//    clause that holds them, not the trigger's head (Savra: "If you do, each other player sacrifices a creature of their choice").
//  - read/bounce.js 'commanders_home' (Leadership Vacuum), 'same_mv' (Mists of Lórien: "each other nonland permanent with the same
//    mana value as that permanent"); read/destroy.js: the clause's ", then remove all fate counters" is the remove_counter after it
//    and a comma-split filter text is the filter's (Oblivion Stone).
//  - read/reveal.js: "until you reveal X <kind> cards, where X is <amount>" (The Ring Goes South, Aurora Awakener: X the data's
//    amount); read/play_from_zone.js rd.anyNum: "Put any number of those permanent cards onto the battlefield" is chosen (the
//    person is asked), it put all of them before.
//  - effects.js gain_control 'all' with no player named: "them" after it is every creature of the kind, yours too (Mutinous
//    Massacre: "Untap them. They gain haste").
// Three seats (me, op, op2). Person rows: `me` casts with scripted answers. AI rows: every seat casts once (ai: true).
const path = require('path');
const C = require('../engine2/sim/cards');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t217-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'];
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
function ai(label, fn) {
  for (const a of S) {
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const where = (H, name) => { for (const s of S) { for (const z of ['battlefield', 'hand', 'graveyard', 'exile']) { const l = z === 'battlefield' ? H.G(s).bf : H.G(s).you[z]; if (l.some(o => o.def.name === name)) return s + ':' + z; } } return '?'; };

// ---- odd or even ----
// Memnite mv 0 power 1, Savannah Lions mv 1 power 2, Silvercoat Lion mv 2 / power 2,
// Centaur Courser mv 3 / power 3, Hill Giant mv 4 / power 3
const BOARD = ['me:Memnite', 'op:Savannah Lions', 'op2:Silvercoat Lion', 'me:Centaur Courser', 'op:Hill Giant'];
const setBoard = H => { for (const c of BOARD) H.put(c); };
const MV = { Memnite: 0, 'Savannah Lions': 1, 'Silvercoat Lion': 2, 'Centaur Courser': 3, 'Hill Giant': 4 };
const HOME = { Memnite: 'me', 'Savannah Lions': 'op', 'Silvercoat Lion': 'op2', 'Centaur Courser': 'me', 'Hill Giant': 'op' };

person('Extinction Event (person chooses Even): every even mana value creature exiled, zero is even; odd ones stay', (H, L) => {
  setBoard(H); H.ans.modes = 1;
  H.cast('me:Extinction Event');
  check(L + ': asked Odd / Even', H.asked.some(x => /Odd \(each creature with odd mana value\) \| Even/.test(x)), H.asked);
  for (const n of Object.keys(MV)) check(L + ': ' + n, where(H, n) === HOME[n] + ':' + (MV[n] % 2 === 0 ? 'exile' : 'battlefield'), where(H, n));
  noGap(H, L);
});
person('Extinction Event (person chooses Odd)', (H, L) => {
  setBoard(H); H.ans.modes = 0;
  H.cast('me:Extinction Event');
  for (const n of Object.keys(MV)) check(L + ': ' + n, where(H, n) === HOME[n] + ':' + (MV[n] % 2 === 1 ? 'exile' : 'battlefield'), where(H, n));
  noGap(H, L);
});
ai('Extinction Event (AI): one quality, all of it and none of the other', (H, a, L) => {
  setBoard(H); H.cast(a + ':Extinction Event');
  const gone = Object.keys(MV).filter(n => /exile/.test(where(H, n))), par = new Set(gone.map(n => MV[n] % 2));
  check(L + ': something exiled, one parity only', gone.length > 0 && par.size === 1, gone);
  check(L + ': every creature of that parity gone', Object.keys(MV).every(n => gone.includes(n) === par.has(MV[n] % 2)), gone);
  noGap(H, L);
});
person('Mutinous Massacre (person chooses Odd): odd ones destroyed; the caster controls the rest until end of turn, untapped, with haste', (H, L) => {
  setBoard(H); H.ans.modes = 1;
  for (const s of S) for (const o of H.G(s).bf) { o.tapped = true; H.G(s).dirty(); }
  H.cast('me:Mutinous Massacre');
  check(L + ': asked Even / Odd', H.asked.some(x => /Even \(each creature with even mana value\) \| Odd/.test(x)), H.asked);
  check(L + ': Savannah Lions destroyed (op graveyard)', where(H, 'Savannah Lions') === 'op:graveyard', where(H, 'Savannah Lions'));
  check(L + ': Centaur Courser destroyed (me graveyard)', where(H, 'Centaur Courser') === 'me:graveyard', where(H, 'Centaur Courser'));
  for (const n of ['Memnite', 'Silvercoat Lion', 'Hill Giant']) {
    const o = H.G('me').bf.find(x => x.def.name === n);
    check(L + ': me controls ' + n + ', untapped, haste', !!o && !o.tapped && H.G('me').chars(o).keywords.has('haste'), o && { t: o.tapped });
  }
  check(L + ': op and op2 control no creature', !H.G('op').bf.some(o => o.def.types.has('creature')) && !H.G('op2').bf.some(o => o.def.types.has('creature')), [H.bf('op'), H.bf('op2')]);
  noGap(H, L);
});
ai('Mutinous Massacre (AI): one parity destroyed, the caster controls every creature left', (H, a, L) => {
  setBoard(H); H.cast(a + ':Mutinous Massacre');
  const gone = Object.keys(MV).filter(n => /graveyard/.test(where(H, n))), par = new Set(gone.map(n => MV[n] % 2));
  check(L + ': one parity destroyed, all of it', gone.length > 0 && par.size === 1 && Object.keys(MV).every(n => gone.includes(n) === par.has(MV[n] % 2)), gone);
  check(L + ': the rest are the caster\'s', Object.keys(MV).filter(n => !gone.includes(n)).every(n => where(H, n) === a + ':battlefield'), Object.keys(MV).map(n => where(H, n)));
  noGap(H, L);
});
person('Zimone\'s Hypothesis (person: no counter, Even power): Silvercoat Lion and Savannah Lions (power 2) to their owners\' hands', (H, L) => {
  setBoard(H); H.ans.may = false; H.ans.modes = 1;
  H.cast('me:Zimone\'s Hypothesis');
  check(L + ': asked Odd / Even power', H.asked.some(x => /Odd \(each creature with odd power\) \| Even/.test(x)), H.asked);
  const PW = n => ({ Memnite: 1, "Savannah Lions": 2, "Silvercoat Lion": 2, "Centaur Courser": 3, "Hill Giant": 3 })[n];
  for (const n of Object.keys(MV)) check(L + ': ' + n + ' (power ' + PW(n) + ')', where(H, n) === HOME[n] + ':' + (+PW(n) % 2 === 0 ? 'hand' : 'battlefield'), where(H, n));
  noGap(H, L);
});
person('Zimone\'s Hypothesis (person: counter on Memnite, Odd power): Memnite is 2/2 and stays; odd power creatures to hand', (H, L) => {
  setBoard(H); H.ans.may = true; H.ans.targets = "Memnite"; H.ans.modes = 0;
  H.cast('me:Zimone\'s Hypothesis');
  const m = H.G('me').bf.find(o => o.def.name === 'Memnite');
  check(L + ': Memnite has the counter and stays', !!m && (m.counters || {})['+1/+1'] === 1, where(H, 'Memnite'));
  for (const n of ['Centaur Courser', 'Hill Giant']) check(L + ': ' + n + ' (power 3) to hand', where(H, n) === HOME[n] + ':hand', where(H, n));
  noGap(H, L);
});

// ---- unless its controller pays ----
for (const card of ['Crystal Shard', 'Erratic Portal']) {
  person(card + ': op activates at the person\'s Hill Giant; the person pays {1}: it stays, an Island tapped', (H, L) => {
    H.put('op:' + card); H.put('me:Hill Giant'); const isl = H.put('me:Island'); H.ans.pay_unless = true;
    check(L + ': activated', H.activate('op:' + card, 0, { aim: 'me:Hill Giant', pool: ['U', 'U', 'U', 'U'] }) === true);
    check(L + ': asked to pay', H.asked.some(x => /pay_unless: .*pay \{1\}/i.test(x)), H.asked);
    check(L + ': Hill Giant stays', where(H, 'Hill Giant') === 'me:battlefield', where(H, 'Hill Giant'));
    check(L + ': the Island paid', isl.tapped === true);
    noGap(H, L);
  });
  person(card + ': the person declines: Hill Giant to the person\'s hand', (H, L) => {
    H.put('op:' + card); H.put('me:Hill Giant'); H.put('me:Island'); H.ans.pay_unless = false;
    H.activate('op:' + card, 0, { aim: 'me:Hill Giant', pool: ['U', 'U', 'U', 'U'] });
    check(L + ': Hill Giant in me\'s hand', where(H, 'Hill Giant') === 'me:hand', where(H, 'Hill Giant'));
    noGap(H, L);
  });
  ai(card + ' (AI): no mana to pay: the target goes to its owner\'s hand, nobody else asked', (H, a, L) => {
    const d = S[(S.indexOf(a) + 1) % 3]; H.put(a + ':' + card); H.put(d + ':Hill Giant');
    check(L + ': activated', H.activate(a + ':' + card, 0, { aim: d + ':Hill Giant', pool: ['U', 'U', 'U', 'U'] }) === true);
    check(L + ': Hill Giant to ' + d + '\'s hand', where(H, 'Hill Giant') === d + ':hand', where(H, 'Hill Giant'));
    noGap(H, L);
  });
  ai(card + ' (AI): its controller with an untapped Island decides; paid means the Island tapped and it stays', (H, a, L) => {
    const d = S[(S.indexOf(a) + 1) % 3]; H.put(a + ':' + card); H.put(d + ':Hill Giant'); const isl = H.put(d + ':Island');
    H.activate(a + ':' + card, 0, { aim: d + ':Hill Giant', pool: ['U', 'U', 'U', 'U'] });
    const w = where(H, 'Hill Giant');
    check(L + ': stays iff paid', (w === d + ':battlefield' && isl.tapped) || (w === d + ':hand' && !isl.tapped), [w, isl.tapped]);
    noGap(H, L);
  });
}

// ---- reveal duel ----
const top = (H, s, name) => { const g = H.G(s), c = g.you.library.find(o => o.def.name === name) || H.find(s + ':' + name); for (const z of ['library', 'hand', 'graveyard', 'exile']) { const i = g.you[z].indexOf(c); if (i >= 0) g.you[z].splice(i, 1); } c.zone = 'library'; g.you.library.unshift(c); return c; };
for (const P of [ai, (label, fn) => person(label + ' (person seat)', (H, L) => fn(H, 'me', L))]) P('Keen Duelist: at its controller\'s upkeep, it and the target opponent each lose the other\'s mana value and take their own card', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3], e = S[(S.indexOf(a) + 2) % 3];
  H.put(a + ':Keen Duelist'); top(H, a, 'Hill Giant'); top(H, d, 'Centaur Courser'); top(H, e, 'Silvercoat Lion');
  const l0 = { [a]: H.G(a).you.life, [d]: H.G(d).you.life, [e]: H.G(e).you.life };
  H.turn(a, {});
  const tgt = H.G(d).you.life !== l0[d] ? d : e, other = tgt === d ? e : d, theirs = tgt === d ? 'Centaur Courser' : 'Silvercoat Lion', mv = tgt === d ? 3 : 2;
  check(L + ': the target lost 4 (Hill Giant)', H.G(tgt).you.life === l0[tgt] - 4, [l0, H.G(a).you.life, H.G(d).you.life, H.G(e).you.life]);
  check(L + ': the controller lost the target\'s card mana value', H.G(a).you.life === l0[a] - mv, [H.G(a).you.life, l0[a], mv]);
  check(L + ': the third seat lost nothing', H.G(other).you.life === l0[other]);
  check(L + ': each took its own revealed card', H.G(a).you.hand.some(o => o.def.name === 'Hill Giant') && H.G(tgt).you.hand.some(o => o.def.name === theirs), [where(H, 'Hill Giant'), where(H, theirs)]);
  noGap(H, L);
});
ai('Parker Luck: at its controller\'s end step, two target players lose the other\'s mana value and take their own card', (H, a, L) => {
  H.put(a + ':Parker Luck');
  const N = { me: 'Hill Giant', op: 'Centaur Courser', op2: 'Silvercoat Lion' }, MVS = { me: 4, op: 3, op2: 2 };
  const l0 = { me: H.G('me').you.life, op: H.G('op').you.life, op2: H.G('op2').you.life };
  H.turn(a, { main1: () => { top(H, 'me', 'Hill Giant'); top(H, 'op', 'Centaur Courser'); top(H, 'op2', 'Silvercoat Lion'); } });
  const took = S.filter(s => H.G(s).you.hand.some(o => o.def.name === N[s]));
  check(L + ': exactly two players took their revealed card', took.length === 2, took);
  if (took.length === 2) {
    const [p, q] = took, r = S.find(s => !took.includes(s));
    check(L + ': each of the two lost the other\'s mana value', H.G(p).you.life === l0[p] - MVS[q] && H.G(q).you.life === l0[q] - MVS[p], [l0, H.G(p).you.life, H.G(q).you.life]);
    check(L + ': the third lost nothing and kept its top card', H.G(r).you.life === l0[r] && H.G(r).you.library[0].def.name === N[r]);
  }
  noGap(H, L);
});

// ---- a list of card types / subtypes ----
ai('Thor, God of Thunder: enters; exiles an Equipment / instant / sorcery card from its controller\'s graveyard, never a creature card', (H, a, L) => {
  H.put(a + ':Hill Giant', 'graveyard'); H.put(a + ':Bonesplitter', 'graveyard');
  H.cast(a + ':Thor, God of Thunder');
  check(L + ': Bonesplitter exiled', where(H, 'Bonesplitter') === a + ':exile', where(H, 'Bonesplitter'));
  check(L + ': Hill Giant stays in the graveyard', where(H, 'Hill Giant') === a + ':graveyard', where(H, 'Hill Giant'));
  noGap(H, L);
});
ai('Thor, God of Thunder: only a creature card in the graveyard: nothing exiled', (H, a, L) => {
  H.put(a + ':Hill Giant', 'graveyard');
  H.cast(a + ':Thor, God of Thunder');
  check(L + ': Hill Giant stays', where(H, 'Hill Giant') === a + ':graveyard', where(H, 'Hill Giant'));
});
person('Thor, God of Thunder (person): the instant is offered, the creature card is not', (H, L) => {
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Lightning Bolt', 'graveyard'); H.put('op:Bonesplitter', 'graveyard');
  H.cast('me:Thor, God of Thunder');
  const q = H.asked.find(x => /Lightning Bolt/.test(x)) || '';
  check(L + ': asked with Lightning Bolt, without Hill Giant or op\'s Bonesplitter', !!q && !/Hill Giant|Bonesplitter/.test(q), H.asked);
  check(L + ': Lightning Bolt exiled', where(H, 'Lightning Bolt') === 'me:exile', where(H, 'Lightning Bolt'));
});

// ---- same name ----
ai('Echoing Truth: the target and every other permanent with its name, each to its owner\'s hand; other names stay', (H, a, L) => {
  for (const s of S) H.put(s + ':Hill Giant'); H.put(a + ':Memnite');
  const d = S[(S.indexOf(a) + 1) % 3];
  H.cast(a + ':Echoing Truth', { aim: d + ':Hill Giant' });
  for (const s of S) check(L + ': ' + s + '\'s Hill Giant in ' + s + '\'s hand', H.G(s).you.hand.some(o => o.def.name === 'Hill Giant') && !H.G(s).bf.some(o => o.def.name === 'Hill Giant'), H.bf(s));
  check(L + ': Memnite stays', where(H, 'Memnite') === a + ':battlefield');
  noGap(H, L);
});
person('Echoing Truth (person seat): the target returns, the land beside it stays', (H, L) => {
  H.put('op:Hill Giant'); H.put('op:Island');
  H.cast('me:Echoing Truth', { aim: 'op:Hill Giant' });
  check(L + ': Hill Giant to op\'s hand, the Island stays', where(H, 'Hill Giant') === 'op:hand' && H.G('op').bf.some(o => o.def.name === 'Island'));
  noGap(H, L);
});

// ---- color of your choice ----
const COL = { 'Llanowar Elves': 'G', 'Prodigal Sorcerer': 'U', 'Hill Giant': 'R', Memnite: '' };
const washBoard = H => { H.put('me:Llanowar Elves'); H.put('op2:Llanowar Elves'); H.put('op:Prodigal Sorcerer'); H.put('op:Hill Giant'); H.put('me:Memnite'); };
person('Wash Out (person chooses green): both Llanowar Elves to their owners\' hands; blue, red and colorless stay', (H, L) => {
  washBoard(H); H.ans.word = 'green';
  H.cast('me:Wash Out');
  check(L + ': asked a colour', H.asked.some(x => /Wash Out: choose a colou?r/.test(x)), H.asked);
  check(L + ': me and op2 Elves in hand', H.G('me').you.hand.some(o => o.def.name === 'Llanowar Elves') && H.G('op2').you.hand.some(o => o.def.name === 'Llanowar Elves'), [H.bf('me'), H.bf('op2')]);
  check(L + ': the rest stay', where(H, 'Prodigal Sorcerer') === 'op:battlefield' && where(H, 'Hill Giant') === 'op:battlefield' && where(H, 'Memnite') === 'me:battlefield');
  noGap(H, L);
});
ai('Wash Out (AI): exactly one color returned, all of it', (H, a, L) => {
  washBoard(H); H.cast(a + ':Wash Out');
  const gone = []; for (const s of S) for (const o of H.G(s).you.hand) if (o.def.name in COL && !H.G(s).bf.includes(o)) gone.push(o.def.name);
  const cols = new Set(gone.map(n => COL[n]));
  check(L + ': one color', gone.length > 0 && cols.size === 1 && !cols.has(''), gone);
  const c = [...cols][0];
  check(L + ': none of that color left on the battlefield', !S.some(s => H.G(s).bf.some(o => (o.def.colors || []).includes(c))), S.map(s => H.bf(s)));
  noGap(H, L);
});

// ---- noncommander ----
ai('Subjugate the Hobbits: the caster gains every noncommander creature with mana value 3 or less; commanders and bigger ones stay', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3], e = S[(S.indexOf(a) + 2) % 3];
  H.put(d + ':Silvercoat Lion'); H.put(e + ':Memnite'); H.put(d + ':Hill Giant');
  const cmd = H.G(d).commander; H.G(d).move(cmd, 'battlefield'); cmd.sick = false;
  H.cast(a + ':Subjugate the Hobbits');
  check(L + ': Silvercoat Lion and Memnite now the caster\'s', H.G(a).bf.some(o => o.def.name === 'Silvercoat Lion') && H.G(a).bf.some(o => o.def.name === 'Memnite'), H.bf(a));
  check(L + ': Hill Giant (mana value 4) stays with ' + d, H.G(d).bf.some(o => o.def.name === 'Hill Giant'));
  check(L + ': ' + d + '\'s commander (mana value 2) stays with ' + d, H.G(d).bf.includes(cmd) && !H.G(a).bf.some(o => o.def.name === cmd.def.name), [H.bf(a), H.bf(d)]);
  noGap(H, L);
});

// ---- give to a player other than the owner ----
const crown = H => { for (const s of S) { const o = H.G(s).bf.find(x => x.def.name === 'Crown of Doom' && x.zone === 'battlefield'); if (o) return [s, o]; } return [null, null]; };
ai('Crown of Doom: its owner gives it away; the new controller activates it: never back to the owner', (H, a, L) => {
  H.put(a + ':Crown of Doom');
  check(L + ': activated', H.activate(a + ':Crown of Doom', 0, { pool: ['C', 'C'] }) === true);
  const [s1] = crown(H);
  check(L + ': now another seat controls it', !!s1 && s1 !== a, s1);
  if (s1 && s1 !== a) {
    H.activate(s1 + ':Crown of Doom', 0, { pool: ['C', 'C'] });
    const [s2] = crown(H);
    check(L + ': after the second activation it is not ' + a + '\'s (its owner)', !!s2 && s2 !== a, s2);
  }
  noGap(H, L);
});
person('Crown of Doom (person): the person is not offered as the player while owning it', (H, L) => {
  H.put('me:Crown of Doom'); H.ans.target_player = 'me';
  H.activate('me:Crown of Doom', 0, { pool: ['C', 'C'] });
  const [s1] = crown(H);
  check(L + ': an opponent controls it', s1 === 'op' || s1 === 'op2', [s1, H.asked]);
});

// ---- except commanders / greatest power / up to N / at random ----
ai('Slash the Ranks: every creature and planeswalker but the commanders is destroyed', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3]; H.put(a + ':Hill Giant'); H.put(d + ':Memnite');
  const c = H.G(d).commander; H.G(d).move(c, 'battlefield');
  H.cast(a + ':Slash the Ranks');
  check(L + ': Hill Giant and Memnite destroyed', where(H, 'Hill Giant') === a + ':graveyard' && where(H, 'Memnite') === d + ':graveyard', [where(H, 'Hill Giant'), where(H, 'Memnite')]);
  check(L + ': ' + d + '\'s commander stays', H.G(d).bf.includes(c));
  noGap(H, L);
});
ai('Gix\'s Command (destroy power 2 or less + edict of the greatest power): each opponent loses its biggest creature', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3], e = S[(S.indexOf(a) + 2) % 3];
  H.put(d + ':Hill Giant'); H.put(d + ':Memnite'); H.put(e + ':Savannah Lions'); H.put(e + ':Centaur Courser'); H.put(a + ':Vampire Nighthawk');
  H.cast(a + ':Gix\'s Command', { modes: [1, 3] });
  check(L + ': power 2 or less destroyed (Memnite, Savannah Lions, the caster\'s Nighthawk)', where(H, 'Memnite') === d + ':graveyard' && where(H, 'Savannah Lions') === e + ':graveyard' && where(H, 'Vampire Nighthawk') === a + ':graveyard');
  check(L + ': each opponent sacrificed its greatest power creature (Hill Giant, Centaur Courser)', where(H, 'Hill Giant') === d + ':graveyard' && where(H, 'Centaur Courser') === e + ':graveyard', [where(H, 'Hill Giant'), where(H, 'Centaur Courser')]);
  noGap(H, L);
});
person('Gix\'s Command (person, edict only): op keeps Memnite, loses Hill Giant; the person loses nothing', (H, L) => {
  H.put('op:Hill Giant'); H.put('op:Memnite'); H.put('me:Centaur Courser');
  H.cast('me:Gix\'s Command', { modes: [3, 0] });
  check(L + ': Hill Giant sacrificed, Memnite stays', where(H, 'Hill Giant') === 'op:graveyard' && where(H, 'Memnite') === 'op:battlefield', [where(H, 'Hill Giant'), where(H, 'Memnite')]);
  check(L + ': the person\'s Courser stays', where(H, 'Centaur Courser') === 'me:battlefield');
});
person('Ravenous Rotbelly (person): asked up to 3 among its Zombies; sacrifices 2; each opponent sacrifices 2 creatures', (H, L) => {
  H.put('me:Walking Corpse'); H.put('me:Gravecrawler'); H.put('me:Diregraf Ghoul'); H.put('me:Hill Giant');
  H.put('op:Memnite'); H.put('op:Savannah Lions'); H.put('op:Centaur Courser'); H.put('op2:Silvercoat Lion');
  H.ans.sacrifice = { seq: [['Walking Corpse', 'Gravecrawler']] };
  H.cast('me:Ravenous Rotbelly');
  const q = H.asked.find(x => /Ravenous Rotbelly: sacrifice up to 3/i.test(x)) || '';
  check(L + ': asked up to 3, only Zombies offered', !!q && /Diregraf Ghoul/.test(q) && /Walking Corpse/.test(q) && /Gravecrawler/.test(q) && /Ravenous Rotbelly/.test(q) && !/Hill Giant/.test(q), H.asked);
  check(L + ': the two Zombies gone, Rotbelly and Hill Giant stay', where(H, 'Walking Corpse') === 'me:graveyard' && where(H, 'Gravecrawler') === 'me:graveyard' && where(H, 'Ravenous Rotbelly') === 'me:battlefield' && where(H, 'Hill Giant') === 'me:battlefield');
  check(L + ': op sacrificed 2 of 3, op2 its only creature', H.G('op').bf.filter(o => o.def.types.has('creature')).length === 1 && where(H, 'Silvercoat Lion') === 'op2:graveyard', [H.bf('op'), H.bf('op2')]);
  noGap(H, L);
});
ai('Ravenous Rotbelly: never more than three Zombies sacrificed', (H, a, L) => {
  for (const n of ['Walking Corpse', 'Gravecrawler', 'Diregraf Ghoul']) H.put(a + ':' + n);
  H.G(a).pilot.chooseSacAny = (g, c) => c.slice();   // a pilot that would give them all: capped at three
  H.cast(a + ':Ravenous Rotbelly');
  const gone = ['Walking Corpse', 'Gravecrawler', 'Diregraf Ghoul', 'Ravenous Rotbelly'].filter(n => where(H, n) === a + ':graveyard');
  check(L + ': three of the four Zombies sacrificed, not four', gone.length === 3, gone);
  noGap(H, L);
});
person('Advanced Reconstruction: at the first main phase, mill one, then one card of the graveyard exiled at random, playable this turn', (H, L) => {
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Memnite', 'graveyard'); H.put('me:Advanced Reconstruction');
  let seen = null;
  H.turn('me', { main1: () => { const g = H.G('me'); seen = { gy: g.you.graveyard.length, ex: g.you.exile.slice(), x: g.you.exile.filter(o => o.playableUntil === g.turnSeq).map(o => o.def.name) }; } });
  check(L + ': three cards went to the graveyard side (two + the milled one), two remain', !!seen && seen.gy === 2, seen && seen.gy);
  check(L + ': one card exiled, and it may be played this turn', !!seen && seen.ex.length === 1 && seen.x.length === 1, seen && { ex: seen.ex.map(o => o.def.name), x: seen.x });
  noGap(H, L);
});

// ---- Strefan: "you may sacrifice two Blood tokens. If you do, …" ----
const bloods = (H, s, n) => { const bd = C.tokenDef({ name: 'Blood', types: 'Artifact', predefined: true }); for (let i = 0; i < n; i++) H.G(s).createToken(bd); };
for (const P of [ai, (label, fn) => person(label + ' (person seat)', (H, L) => { H.ans.may = true; fn(H, 'me', L); })]) P('Strefan: attacks with two Blood tokens: both sacrificed, a Vampire from hand enters tapped and attacking, the defender takes its damage', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3]; bloods(H, a, 2);
  H.put(a + ':Strefan, Maurer Progenitor'); H.put(a + ':Vampire Nighthawk', 'hand');
  const l0 = H.G(d).you.life;
  let mid = null;
  H.turn(a, { attack: [[a + ':Strefan, Maurer Progenitor', d]], main2: () => { mid = { blood: H.G(a).bf.filter(o => o.def.name === 'Blood').length, hawk: H.G(a).bf.find(o => o.def.name === 'Vampire Nighthawk') }; } });
  check(L + ': both Blood tokens sacrificed before the end step', !!mid && mid.blood === 0, mid && mid.blood);
  check(L + ': Vampire Nighthawk on the battlefield, tapped', !!mid && !!mid.hawk && mid.hawk.tapped, mid && !!mid.hawk);
  check(L + ': ' + d + ' took 3 (Strefan) + 2 (Nighthawk)', H.G(d).you.life === l0 - 5, [l0, H.G(d).you.life]);
  noGap(H, L);
});
ai('Strefan: only one Blood token: nothing sacrificed, the Vampire stays in hand', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3]; bloods(H, a, 1);
  H.put(a + ':Strefan, Maurer Progenitor'); H.put(a + ':Vampire Nighthawk', 'hand');
  let mid = null;
  H.turn(a, { attack: [[a + ':Strefan, Maurer Progenitor', d]], main2: () => { mid = H.G(a).bf.filter(o => o.def.name === 'Blood').length; } });
  check(L + ': the Blood token stays', mid === 1, mid);
  check(L + ': Nighthawk still in hand', where(H, 'Vampire Nighthawk') === a + ':hand', where(H, 'Vampire Nighthawk'));
});

// ---- those creatures ----
ai('Day of Black Sun (X=2): every creature with mana value 2 or less destroyed, the rest stay', (H, a, L) => {
  setBoard(H);
  H.cast(a + ':Day of Black Sun', { x: 2 });
  for (const n of Object.keys(MV)) check(L + ': ' + n, where(H, n) === HOME[n] + ':' + (MV[n] <= 2 ? 'graveyard' : 'battlefield'), where(H, n));
  noGap(H, L);
});

// ---- Savra ----
const settle = H => { const t = H.G('me').table; if (t && t.settle) t.settle(); if (t && t.run) t.run(); };
for (const P of [ai, (label, fn) => person(label + ' (person seat)', (H, L) => { H.ans.may = true; H.ans.pay_life = true; fn(H, 'me', L); })]) P('Savra: its controller sacrifices a black creature and pays 2 life: each other player sacrifices a creature', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3], e = S[(S.indexOf(a) + 2) % 3];
  H.put(a + ':Savra, Queen of the Golgari'); const nh = H.put(a + ':Vampire Nighthawk'); H.put(d + ':Hill Giant'); H.put(e + ':Memnite'); H.put(a + ':Centaur Courser');
  H.G(a).pilot.chooseMay = () => true;
  const l0 = H.G(a).you.life;
  H.G(a).sacrifice(nh); settle(H);
  check(L + ': ' + a + ' paid 2 life', H.G(a).you.life === l0 - 2, [l0, H.G(a).you.life]);
  check(L + ': ' + d + ' and ' + e + ' each sacrificed their creature', where(H, 'Hill Giant') === d + ':graveyard' && where(H, 'Memnite') === e + ':graveyard', [where(H, 'Hill Giant'), where(H, 'Memnite')]);
  check(L + ': ' + a + '\'s own Courser stays', where(H, 'Centaur Courser') === a + ':battlefield');
});

// ---- commanders home / same mana value / fate counters ----
ai('Leadership Vacuum: the target player\'s commander goes to the command zone; the caster draws', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3], e = S[(S.indexOf(a) + 2) % 3];
  for (const s of [d, e]) { const c = H.G(s).commander; H.G(s).move(c, 'battlefield'); }
  const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Leadership Vacuum');
  const home = [d, e].filter(s => H.G(s).you.command.includes(H.G(s).commander));
  check(L + ': exactly one opponent\'s commander back in its command zone', home.length === 1, home);
  check(L + ': the caster drew a card', H.G(a).you.hand.length === h0 + 1, [h0, H.G(a).you.hand.length]);
  noGap(H, L);
});
person('Leadership Vacuum (person targets op2): op2\'s commander home, op\'s stays', (H, L) => {
  for (const s of ['op', 'op2']) { const c = H.G(s).commander; H.G(s).move(c, 'battlefield'); }
  H.ans.target_player = 'op2';
  H.cast('me:Leadership Vacuum');
  check(L + ': asked which player', H.asked.some(x => /target_player/.test(x)), H.asked);
  check(L + ': op2\'s commander in the command zone, op\'s on the battlefield', H.G('op2').you.command.includes(H.G('op2').commander) && H.G('op').bf.includes(H.G('op').commander));
});
ai('Oblivion Stone: destroys every nonland permanent without a fate counter, then all fate counters are removed', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3];
  H.put(a + ':Oblivion Stone'); const hg = H.put(d + ':Hill Giant'); H.put(d + ':Memnite'); H.put(a + ':Centaur Courser'); H.put(d + ':Island');
  H.G(d).addCounter(hg, 'fate', 1);
  H.activate(a + ':Oblivion Stone', 1, { pool: ['C', 'C', 'C', 'C', 'C'] });
  check(L + ': Hill Giant (fate counter) stays, with no fate counter now', where(H, 'Hill Giant') === d + ':battlefield' && !((hg.counters || {}).fate), [where(H, 'Hill Giant'), hg.counters]);
  check(L + ': Memnite and Centaur Courser destroyed, the Island stays', where(H, 'Memnite') === d + ':graveyard' && where(H, 'Centaur Courser') === a + ':graveyard' && H.G(d).bf.some(o => o.def.name === 'Island'));
  check(L + ': the Stone itself was sacrificed', where(H, 'Oblivion Stone') === a + ':graveyard');
  noGap(H, L);
});
ai('Mists of Lórien: the target and every other nonland permanent with its mana value return; lands and other values stay', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3], e = S[(S.indexOf(a) + 2) % 3];
  H.put(d + ':Silvercoat Lion'); H.put(e + ':Prodigal Sorcerer'); H.put(a + ':Hill Giant'); H.put(e + ':Island');
  H.cast(a + ':Mists of Lórien', { aim: d + ':Silvercoat Lion' });
  check(L + ': Silvercoat Lion (mv 2) to ' + d + '\'s hand', where(H, 'Silvercoat Lion') === d + ':hand', where(H, 'Silvercoat Lion'));
  check(L + ': Prodigal Sorcerer (mv 3) stays', where(H, 'Prodigal Sorcerer') === e + ':battlefield');
  check(L + ': Hill Giant (mv 4) and the Island stay', where(H, 'Hill Giant') === a + ':battlefield' && H.G(e).bf.some(o => o.def.name === 'Island'));
  noGap(H, L);
});
ai('Mists of Lórien: same mana value elsewhere: Savannah Lions (mv 1) aimed, Llanowar Elves (mv 1) returns too', (H, a, L) => {
  const d = S[(S.indexOf(a) + 1) % 3], e = S[(S.indexOf(a) + 2) % 3];
  H.put(d + ':Savannah Lions'); H.put(e + ':Llanowar Elves'); H.put(a + ':Memnite');
  H.cast(a + ':Mists of Lórien', { aim: d + ':Savannah Lions' });
  check(L + ': both mana value 1 creatures returned, Memnite (0) stays', where(H, 'Savannah Lions') === d + ':hand' && where(H, 'Llanowar Elves') === e + ':hand' && where(H, 'Memnite') === a + ':battlefield', [where(H, 'Savannah Lions'), where(H, 'Llanowar Elves'), where(H, 'Memnite')]);
  noGap(H, L);
});

// ---- reveal until X ----
const stack = (H, s, names) => { const g = H.G(s); for (const n of names.slice().reverse()) { const c = g.you.library.find(o => o.def.name === n) || H.find(s + ':' + n); for (const z of ['library', 'hand', 'graveyard']) { const i = g.you[z].indexOf(c); if (i >= 0) g.you[z].splice(i, 1); } c.zone = 'library'; g.you.library.unshift(c); } };
ai('The Ring Goes South (two legendary creatures): reveals until two lands; both onto the battlefield tapped; the rest to the bottom', (H, a, L) => {
  H.put(a + ':Isamaru, Hound of Konda'); H.put(a + ':Thalia, Guardian of Thraben');
  stack(H, a, ['Lightning Bolt', 'Island', 'Hill Giant', 'Forest', 'Mountain']);
  H.cast(a + ':The Ring Goes South');
  const g = H.G(a), isl = g.bf.find(o => o.def.name === 'Island'), fo = g.bf.find(o => o.def.name === 'Forest');
  check(L + ': Island and Forest on the battlefield tapped', !!isl && !!fo && isl.tapped && fo.tapped, H.bf(a));
  check(L + ': Mountain still on top', g.you.library[0] && g.you.library[0].def.name === 'Mountain', g.you.library[0] && g.you.library[0].def.name);
  check(L + ': Lightning Bolt and Hill Giant on the bottom', g.you.library.slice(-2).map(o => o.def.name).sort().join() === 'Hill Giant,Lightning Bolt', g.you.library.slice(-2).map(o => o.def.name));
  noGap(H, L);
});
ai('The Ring Goes South (no legendary creature): X is 0: nothing revealed, nothing moves', (H, a, L) => {
  stack(H, a, ['Island', 'Hill Giant']);
  H.cast(a + ':The Ring Goes South');
  check(L + ': Island still on top', H.G(a).you.library[0].def.name === 'Island');
  check(L + ': no land entered', !H.G(a).bf.some(o => o.def.isLand));
});
person('Aurora Awakener (two colors): reveals until two permanent cards; the person puts only Island; Hill Giant and Bolt to the bottom', (H, L) => {
  H.put('me:Llanowar Elves'); H.put('me:Prodigal Sorcerer');
  stack(H, 'me', ['Lightning Bolt', 'Hill Giant', 'Island', 'Memnite']);
  H.ans.cards = ['Island'];
  H.cast('me:Aurora Awakener');
  const g = H.G('me');
  check(L + ': asked up to 2 among Hill Giant and Island', H.asked.some(x => /up to 2/.test(x) && /Hill Giant/.test(x) && /Island/.test(x) && !/Lightning Bolt|Memnite/.test(x)), H.asked);
  check(L + ': Island on the battlefield, Hill Giant not', g.bf.some(o => o.def.name === 'Island') && !g.bf.some(o => o.def.name === 'Hill Giant'));
  check(L + ': Memnite still on top; Bolt and Hill Giant on the bottom', g.you.library[0].def.name === 'Memnite' && g.you.library.slice(-2).map(o => o.def.name).sort().join() === 'Hill Giant,Lightning Bolt', [g.you.library[0].def.name, g.you.library.slice(-2).map(o => o.def.name)]);
  noGap(H, L);
});

console.log(`sim-part-t217: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
