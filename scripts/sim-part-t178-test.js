#!/usr/bin/env node
'use strict';
// Part test T178 (ranks 2501-5000 of the top 5000, after T169), each a general rule:
//  - read/copy_permanent.js: "enter [tapped] as a copy of any <type> card in a graveyard" (rd.gy; Game#_entered offers the cards
//    of every graveyard, or your own for "in your graveyard"); read/restriction.js: the "you may have this land enter tapped as
//    a copy" sentence is tapped only as the copy (form 'by' clone): Echoing Deeps.
//  - read/copy_permanent.js except kwIfNot: "except it has vanishing 3 if that creature doesn't have vanishing" (Game#_entered: the
//    keyword's triggers and time counters only when the copy lacks vanishing): Flesh Duplicate.
//  - read/copy_permanent.js form 'next_enter': "Choose target nonlegendary creature. The next time one or more creatures or planeswalkers
//    enter this turn, they enter as copies of the chosen creature" (Table#nextEnterCopy; Game#_entered, one Table#settleSeq batch):
//    Mystic Reflection.
//  - read/copy_permanent.js form 'become_target': "Target artifact you control becomes a copy of another target artifact or creature you
//    control until end of turn, except ..." (two targets on the stack): Saheeli, Sublime Artificer.
//  - read/copy_spell.js cast_copy of 'carried': a spell's delayed "whenever ... this turn, copy the exiled card. You may cast the copy
//    without paying its mana cost" (Game#armLater carries what the spell exiled): Surge to Victory.
//  - read/copy_spell.js form 'turn_watch' / copier 'caster': "Until end of turn, whenever a player casts an instant or sorcery spell, that
//    player copies it and may choose new targets for the copy" (a turn-long trigger source, effects.js): Bonus Round.
//  - read/exile.js form 'evt_spell': "copy it, then exile the spell you cast with four time counters on it" (the cast trigger's spell
//    leaves the stack; read/copy_spell.js reads the copy as 'copy it'): Taigam, Master Opportunist.
//  - read/trigger_attack.js watch 'own_attack_trigger' + read/copy_spell.js: "Whenever a creature you control attacking causes a
//    triggered ability of that creature to trigger, put a quest counter ... you may copy that ability" (Game#_emit queues the watcher
//    beside each such trigger instance; evt.watch names the trigger on the stack): Firebender Ascension.
//  - read/play_from_zone.js form 'top_turn': "until end of turn, you may look at the top card ... and you may play cards from the top of
//    your library. If you cast a spell this way, pay life equal to its mana value" (Game#rules castFrom via g.topTurn): Gwenom.
//  - a trigger that works from exile ("if this card is exiled": read/branch.js self_in_exile, cards.js rec.ex, Game#_refresh) and
//    read/play_from_zone.js pool 'self_exile' ("put it onto the battlefield attacking"): Senu, Keen-Eyed Protector.
//  - rules.js compileGranted (token text: landfall / draw holders, a loyalty counter on each <Sub> you control); lock useGaps:
//    a read Role is roles.js's; read/trigger_tap.js 'one or more nontoken <X> become tapped' (once per batch).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t178-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// ── Echoing Deeps: a copy of a land CARD in any graveyard, tapped, a Cave in addition ──
row('Echoing Deeps: enters tapped as a copy of a land card in another player\'s graveyard, a Cave too', (H, a, d, e, L) => {
  H.G(d).move(H.find(d + ':Ancient Tomb'), 'graveyard');
  const o = H.put(a + ':Echoing Deeps');
  check(L + ': it is Ancient Tomb', o.def.name === 'Ancient Tomb', o.def.name);
  check(L + ': a Cave in addition', (o.def.subLc || []).includes('cave'), o.def.subLc);
  check(L + ': tapped', !!o.tapped);
  check(L + ': the Tomb card stays in d\'s graveyard', H.G(d).you.graveyard.some(x => x.def.name === 'Ancient Tomb'));
  check(L + ': e has no copy', !H.G(e).bf.some(x => x.def.name === 'Ancient Tomb'));
  noGap(H, L);
});
row('Echoing Deeps: with no land card in any graveyard it enters untapped as itself', (H, a, d, e, L) => {
  H.G(d).move(H.find(d + ':Hill Giant'), 'graveyard');
  const o = H.put(a + ':Echoing Deeps');
  check(L + ': itself, untapped', o.def.name === 'Echoing Deeps' && !o.tapped, [o.def.name, o.tapped]);
  noGap(H, L);
});
row('Body Double: enters as a copy of a creature card in any graveyard (not a land card)', (H, a, d, e, L) => {
  H.G(e).move(H.find(e + ':Hill Giant'), 'graveyard'); H.G(d).move(H.find(d + ':Ancient Tomb'), 'graveyard');
  const o = H.put(a + ':Body Double');
  check(L + ': it is Hill Giant 3/3', o.def.name === 'Hill Giant' && H.G(a).chars(o).power === 3, o.def.name);
  check(L + ': the card stays in e\'s graveyard', H.G(e).you.graveyard.some(x => x.def.name === 'Hill Giant'));
  noGap(H, L);
});
// ── Flesh Duplicate: "except it has vanishing 3 if that creature doesn't have vanishing" ──
const tc = o => (o.counters || {}).time || 0;
row('Flesh Duplicate: a copy of a creature without vanishing has vanishing 3: three time counters, one off each upkeep, sacrificed at the last', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant');
  const o = H.put(a + ':Flesh Duplicate');
  check(L + ': Hill Giant with vanishing', o.def.name === 'Hill Giant' && o.def.keywords.has('vanishing'), o.def.name);
  check(L + ': three time counters', tc(o) === 3, o.counters);
  H.G(a).emit('upkeep', {}); H.settle();
  check(L + ': my upkeep: two left', tc(o) === 2, o.counters);
  H.G(d).emit('upkeep', {}); H.settle();
  check(L + ': d\'s upkeep: still two', tc(o) === 2, o.counters);
  H.G(a).emit('upkeep', {}); H.settle(); H.G(a).emit('upkeep', {}); H.settle();
  check(L + ': last counter gone: sacrificed', o.zone !== 'battlefield' && H.G(a).you.graveyard.some(x => x.def.name === 'Flesh Duplicate'), o.zone);
  check(L + ': d\'s Hill Giant untouched', H.bf(d).includes('Hill Giant') && !H.G(d).bf.find(x => x.def.name === 'Hill Giant').def.keywords.has('vanishing'));
  noGap(H, L);
});
row('Flesh Duplicate: a copy of a creature with vanishing gets no second vanishing', (H, a, d, e, L) => {
  H.put(e + ':Aven Riftwatcher');
  const o = H.put(a + ':Flesh Duplicate');
  check(L + ': Aven Riftwatcher', o.def.name === 'Aven Riftwatcher', o.def.name);
  check(L + ': its own three time counters only', tc(o) === 3, o.counters);
  H.G(a).emit('upkeep', {}); H.settle();
  check(L + ': one upkeep removes one', tc(o) === 2, o.counters);
});
// ── Mystic Reflection: the next creatures or planeswalkers to enter this turn (one event) enter as copies of the target ──
row('Mystic Reflection: the next entering event this turn (both Raise the Alarm tokens, any player\'s) are copies; later entries and next turn are not', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant'); H.t.active = H.G(a);
  check(L + ': cast at d\'s Hill Giant', !!H.cast(a + ':Mystic Reflection', { aim: hg, keepTurn: true }));
  check(L + ': resolved', H.G(a).you.graveyard.some(x => x.def.name === 'Mystic Reflection'));
  check(L + ': e\'s Raise the Alarm', !!H.cast(e + ':Raise the Alarm', { keepTurn: true }));
  const tk = H.G(e).bf.filter(o => o.isToken);
  check(L + ': both e tokens are Hill Giants 3/3', tk.length === 2 && tk.every(o => o.def.name === 'Hill Giant' && H.G(e).chars(o).power === 3), tk.map(o => o.def.name));
  const ib = H.put(a + ':Isamaru, Hound of Konda');
  check(L + ': a later entry is itself', ib.def.name === 'Isamaru, Hound of Konda', ib.def.name);
  noGap(H, L);
});
row('Mystic Reflection: it lasts only this turn; a target gone before entry still gives its last copiable values', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant'); H.t.active = H.G(a);
  H.cast(a + ':Mystic Reflection', { aim: hg, keepTurn: true });
  H.G(d).move(hg, 'graveyard'); H.settle();
  const ib = H.put(e + ':Isamaru, Hound of Konda');
  check(L + ': Isamaru enters as Hill Giant', ib.def.name === 'Hill Giant', ib.def.name);
  const H2 = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
  const hg2 = H2.put(d + ':Hill Giant'); H2.t.active = H2.G(a);
  H2.cast(a + ':Mystic Reflection', { aim: hg2, keepTurn: true });
  H2.t.round++;
  const ib2 = H2.put(e + ':Isamaru, Hound of Konda');
  check(L + ': next turn: Isamaru is itself', ib2.def.name === 'Isamaru, Hound of Konda', ib2.def.name);
  noGap(H, L); noGap(H2, L + ' (next turn)');
});
person('Mystic Reflection: the person chooses the target nonlegendary creature (a legendary one is not offered)', (H, L) => {
  H.put('op:Hill Giant'); H.put('op2:Isamaru, Hound of Konda'); H.put('op2:Aven Riftwatcher');
  H.ans.targets = ['Hill Giant'];
  H.cast('me:Mystic Reflection', { keepTurn: true });
  const q = H.asked.find(x => /Hill Giant/.test(x));
  check(L + ': asked; Isamaru (legendary) not offered', !!q && /Aven/.test(q) && !/Isamaru/.test(q), H.asked);
  const tk = (H.cast('op:Raise the Alarm', { keepTurn: true }), H.G('op').bf.filter(o => o.isToken));
  check(L + ': op\'s tokens are Hill Giants', tk.length === 2 && tk.every(o => o.def.name === 'Hill Giant'), tk.map(o => o.def.name));
  noGap(H, L);
});
// ── Saheeli, Sublime Artificer -2: target artifact you control becomes a copy of another target artifact or creature you control ──
row('Saheeli, Sublime Artificer -2: my Sol Ring becomes a copy of my Hill Giant (an artifact too) until end of turn; others untouched', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'); H.put(a + ':Hill Giant'); H.put(d + ':Sol Ring'); H.put(d + ':Isamaru, Hound of Konda');
  H.put(a + ':Saheeli, Sublime Artificer');
  check(L + ': -2 activated', !!H.activate(a + ':Saheeli, Sublime Artificer', 0, { loyalty: true }));
  check(L + ': Sol Ring is a Hill Giant 3/3 artifact creature', sr.def.name === 'Hill Giant' && H.G(a).chars(sr).power === 3 && sr.def.types.has('artifact') && sr.def.types.has('creature'), [sr.def.name, [...sr.def.types]]);
  check(L + ': my Hill Giant is unchanged (not an artifact)', !H.G(a).bf.find(o => o !== sr && o.def.name === 'Hill Giant').def.types.has('artifact'));
  check(L + ': d\'s Sol Ring untouched', H.bf(d).includes('Sol Ring'));
  H.t.cleanup();
  check(L + ': cleanup: Sol Ring again', sr.def.name === 'Sol Ring', sr.def.name);
  noGap(H, L);
});
row('Saheeli, Sublime Artificer -2: an opponent\'s creature is no legal second target', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'); H.put(d + ':Hill Giant'); H.put(e + ':Isamaru, Hound of Konda');
  H.put(a + ':Saheeli, Sublime Artificer');
  H.activate(a + ':Saheeli, Sublime Artificer', 0, { loyalty: true });
  check(L + ': Sol Ring stays itself', sr.def.name === 'Sol Ring', sr.def.name);
});
person('Saheeli, Sublime Artificer -2: the person chooses which artifact becomes a copy and of what', (H, L) => {
  const ms = H.put('me:Mind Stone'); H.put('me:Sol Ring'); H.put('me:Hill Giant'); H.put('me:Saheeli, Sublime Artificer');
  H.ans.targets = { seq: [['Mind Stone'], ['Sol Ring']] };
  H.activate('me:Saheeli, Sublime Artificer', 0, { loyalty: true });
  const qs = H.asked.filter(x => /Saheeli/.test(x));
  check(L + ': asked twice', qs.length >= 2, H.asked);
  check(L + ': Mind Stone is a Sol Ring', ms.def.name === 'Sol Ring', ms.def.name);
  noGap(H, L);
});
// ── Surge to Victory: the delayed "whenever a creature you control deals combat damage to a player this turn" copies the exiled card ──
row('Surge to Victory: exiles Divination, +3/+0, and each creature of mine that hits a player casts a free copy of it', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Isamaru, Hound of Konda'); H.G(a).move(H.find(a + ':Divination'), 'graveyard');
  const lib0 = () => H.G(a).you.library.length, hand = () => H.G(a).you.hand.length;
  let h0, l0, pt;
  H.turn(a, { main1: () => { H.cast(a + ':Surge to Victory', { keepTurn: true }); pt = H.pt(a + ':Hill Giant'); h0 = hand(); l0 = lib0(); }, attack: [[a + ':Hill Giant', d], [a + ':Isamaru, Hound of Konda', e]] });
  check(L + ': Divination exiled', H.G(a).you.exile.some(o => o.def.name === 'Divination'), H.z(a, 'exile'));
  check(L + ': Hill Giant 6/3 after the spell', pt === '6/3', pt);
  check(L + ': d took 6, e took 5', H.G(d).you.life === 34 && H.G(e).you.life === 35, [H.G(d).you.life, H.G(e).you.life]);
  check(L + ': two free copies: four cards drawn', l0 - lib0() >= 4, [l0, lib0()]);
  check(L + ': Divination still in exile (the copies cease to exist)', H.G(a).you.exile.some(o => o.def.name === 'Divination'));
  check(L + ': d and e drew nothing extra', H.G(d).you.hand.length <= 8 && H.G(e).you.hand.length <= 8);
  noGap(H, L);
});
// ── Bonus Round: until end of turn each instant or sorcery a player casts is copied by that player ──
row('Bonus Round: d\'s and e\'s Divinations are each copied by their caster this turn; next turn not', (H, a, d, e, L) => {
  H.t.active = H.G(a);
  check(L + ': cast', !!H.cast(a + ':Bonus Round', { keepTurn: true }));
  for (const s of [d, e]) H.G(s).move(H.find(s + ':Divination'), 'hand');
  const lib = s => H.G(s).you.library.length, la = lib(a), ld = lib(d), le = lib(e);
  H.cast(d + ':Divination', { keepTurn: true });
  check(L + ': d drew four (spell + its copy)', ld - lib(d) === 4, ld - lib(d));
  check(L + ': a and e drew none from it', lib(a) === la && lib(e) === le);
  H.cast(e + ':Divination', { keepTurn: true });
  check(L + ': e drew four', le - lib(e) === 4, le - lib(e));
  H.t.round++; for (const x of H.t.games) x.dirty(); const ld2 = lib(d); H.G(d).move(H.find(d + ':Divination', ['graveyard']), 'hand');
  H.cast(d + ':Divination', { keepTurn: true });
  check(L + ': next turn: two only', ld2 - lib(d) === 2, ld2 - lib(d));
  noGap(H, L);
});
person('Bonus Round: the person\'s own instant is copied for the person (an AI cast Bonus Round)', (H, L) => {
  H.t.active = H.G('op'); H.cast('op:Bonus Round', { keepTurn: true });
  H.G('me').move(H.find('me:Divination'), 'hand');
  const l0 = H.G('me').you.library.length, lo = H.G('op').you.library.length;
  H.cast('me:Divination', { keepTurn: true });
  check(L + ': the person drew four', l0 - H.G('me').you.library.length === 4, l0 - H.G('me').you.library.length);
  check(L + ': op drew none', H.G('op').you.library.length === lo);
  noGap(H, L);
});
// ── Taigam, Master Opportunist: the second spell each turn is copied, then exiled from the stack with four time counters and suspend ──
row('Taigam: my second spell is copied, the spell itself exiled with four time counters and suspend; a counter comes off in my upkeep', (H, a, d, e, L) => {
  H.put(a + ':Taigam, Master Opportunist'); H.t.active = H.G(a);
  for (const n of ['Divination', 'Raise the Alarm']) H.G(a).move(H.find(a + ':' + n), 'hand');
  H.G(a).you.spellsThisTurn = 0;
  H.cast(a + ':Raise the Alarm', { keepTurn: true });
  const l0 = H.G(a).you.library.length;
  H.cast(a + ':Divination', { keepTurn: true });
  const dv = H.G(a).you.exile.find(o => o.def.name === 'Divination');
  check(L + ': the copy resolved: two cards drawn', l0 - H.G(a).you.library.length === 2, l0 - H.G(a).you.library.length);
  check(L + ': Divination exiled, not in the graveyard', !!dv && !H.G(a).you.graveyard.some(o => o.def.name === 'Divination'), H.z(a, 'exile'));
  check(L + ': four time counters, suspend', !!dv && (dv.counters || {}).time === 4 && !!dv.gainedSuspend, dv && [dv.counters, dv.gainedSuspend]);
  check(L + ': the first spell was not copied (two Soldiers)', H.G(a).bf.filter(o => o.isToken).length === 2);
  H.turn(a, {});
  check(L + ': my upkeep: three left', !!dv && (dv.counters || {}).time === 3, dv && dv.counters);
  noGap(H, L);
});
row('Taigam: another player\'s second spell is not copied', (H, a, d, e, L) => {
  H.put(a + ':Taigam, Master Opportunist'); H.t.active = H.G(d);
  for (const n of ['Divination', 'Raise the Alarm']) H.G(d).move(H.find(d + ':' + n), 'hand');
  H.G(d).you.spellsThisTurn = 0;
  H.cast(d + ':Raise the Alarm', { keepTurn: true }); H.cast(d + ':Divination', { keepTurn: true });
  check(L + ': Divination resolved to d\'s graveyard', H.G(d).you.graveyard.some(o => o.def.name === 'Divination') && !H.G(d).you.exile.some(o => o.def.name === 'Divination'));
  noGap(H, L);
});
// ── Firebender Ascension: a trigger my attacking creature's attack caused adds a quest counter; at four or more, it is copied ──
row('Firebender Ascension: with three quest counters, Hellrider attacking: the fourth counter and a copy of Hellrider\'s trigger (5 to d)', (H, a, d, e, L) => {
  const fa = H.put(a + ':Firebender Ascension'); fa.counters = { quest: 3 };
  H.put(a + ':Hellrider');
  H.turn(a, { attack: [[a + ':Hellrider', d]] });
  check(L + ': four quest counters', fa.counters.quest === 4, fa.counters);
  check(L + ': d took 3 combat + 1 + 1 (the copy)', H.G(d).you.life === 35, H.G(d).you.life);
  check(L + ': e untouched', H.G(e).you.life === 40);
  noGap(H, L);
});
row('Firebender Ascension: with no counters, one counter and no copy; another player\'s attacker adds none', (H, a, d, e, L) => {
  const fa = H.put(a + ':Firebender Ascension');
  H.put(a + ':Hellrider');
  H.turn(a, { attack: [[a + ':Hellrider', d]] });
  check(L + ': one quest counter', (fa.counters || {}).quest === 1, fa.counters);
  check(L + ': d took 3 + 1', H.G(d).you.life === 36, H.G(d).you.life);
  H.put(d + ':Hellrider');
  H.turn(d, { attack: [[d + ':Hellrider', e]] });
  check(L + ': d\'s attack: still one counter', (fa.counters || {}).quest === 1, fa.counters);
  noGap(H, L);
});
person('Firebender Ascension: the person may decline the copy', (H, L) => {
  const fa = H.put('me:Firebender Ascension'); fa.counters = { quest: 3 };
  H.put('me:Hellrider');
  H.ans.may = false; H.ans.may_copy = false;
  H.turn('me', { attack: [['me:Hellrider', 'op']] });
  const q = H.asked.find(x => /copy/i.test(x) && /Hellrider|ability/i.test(x));
  check(L + ': asked whether to copy', !!q, H.asked);
  check(L + ': declined: op took 3 + 1', H.G('op').you.life === 36, H.G('op').you.life);
});
// ── Gwenom, Remorseless: after it attacks, cards on top of my library are playable this turn, spells paid with life ──
row('Gwenom: after attacking, the top card (Hill Giant) is cast for 4 life, not mana; not before, not by others, not next turn', (H, a, d, e, L) => {
  H.put(a + ':Gwenom, Remorseless');
  const g = H.G(a), top = n => { const c = H.find(a + ':' + n, ['library', 'hand']); g.move(c, 'library'); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); return c; };
  top('Hill Giant'); g.dirty();
  check(L + ': before attacking: not offered', !g.castFromOptions().some(o => o.obj.def.name === 'Hill Giant'));
  let opt = null, life0 = null, cast = false, otherOpt = null;
  H.turn(a, { attack: [[a + ':Gwenom, Remorseless', d]], main2: () => {
    top('Hill Giant'); g.dirty(); g.you.pool.length = 0; opt = g.castFromOptions().find(o => o.obj.def.name === 'Hill Giant');
    const dd = H.G(d), c2 = H.find(d + ':Hill Giant', ['library', 'hand']); dd.move(c2, 'library'); dd.you.library.splice(dd.you.library.indexOf(c2), 1); dd.you.library.unshift(c2); dd.dirty(); otherOpt = dd.castFromOptions().some(o => o.obj.def.name === 'Hill Giant');
    if (opt) { life0 = g.you.life; opt.mark(); g.cast(opt.obj, opt.info); H.settle(); cast = true; }
  } });
  check(L + ': offered after the attack trigger', !!opt);
  check(L + ': cast: Hill Giant on the battlefield', cast && H.bf(a).some(n => /^Hill Giant/.test(n)), H.bf(a));
  check(L + ': paid 4 life', life0 != null && life0 - g.you.life === 4, [life0, g.you.life]);
  check(L + ': d gets no such permission', otherOpt === false);
  top('Isamaru, Hound of Konda'); H.t.round++; for (const x of H.t.games) x.dirty();
  check(L + ': next turn: not offered', !g.castFromOptions().some(o => o.obj.def.name === 'Isamaru, Hound of Konda'));
  noGap(H, L);
});
// ── Senu, Keen-Eyed Protector: from exile, when my legendary creature attacks unblocked, it returns attacking ──
row('Senu: exiled by its own cost, it comes back attacking beside my unblocked legendary Isamaru (d takes 4)', (H, a, d, e, L) => {
  const sn = H.put(a + ':Senu, Keen-Eyed Protector'); H.put(a + ':Isamaru, Hound of Konda');
  check(L + ': {T}, exile: gain 2', !!H.activate(a + ':Senu, Keen-Eyed Protector', 0) && sn.zone === 'exile' && H.G(a).you.life === 42, [sn.zone, H.G(a).you.life]);
  H.turn(a, { attack: [[a + ':Isamaru, Hound of Konda', d]] });
  check(L + ': Senu on the battlefield', sn.zone === 'battlefield' && H.G(a).bf.includes(sn), sn.zone);
  check(L + ': d took 2 + 2', H.G(d).you.life === 36, H.G(d).you.life);
  check(L + ': e untouched', H.G(e).you.life === 40);
  noGap(H, L);
});
row('Senu: not for a nonlegendary attacker, not while on the battlefield, not for another player\'s legendary attacker', (H, a, d, e, L) => {
  const sn = H.put(a + ':Senu, Keen-Eyed Protector'); H.put(a + ':Hill Giant');
  H.activate(a + ':Senu, Keen-Eyed Protector', 0);
  H.turn(a, { attack: [[a + ':Hill Giant', d]] });
  check(L + ': Hill Giant attacking: Senu stays exiled', sn.zone === 'exile', sn.zone);
  H.put(d + ':Isamaru, Hound of Konda');
  H.turn(d, { attack: [[d + ':Isamaru, Hound of Konda', e]] });
  check(L + ': d\'s Isamaru attacking: Senu stays exiled', sn.zone === 'exile', sn.zone);
  const H2 = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
  const s2 = H2.put(a + ':Senu, Keen-Eyed Protector'); H2.put(a + ':Isamaru, Hound of Konda');
  H2.turn(a, { attack: [[a + ':Isamaru, Hound of Konda', d]] });
  check(L + ': on the battlefield (not exiled): nothing', s2.zone === 'battlefield' && !s2.attacking && H2.G(d).you.life === 38, [s2.attacking, H2.G(d).you.life]);
  noGap(H, L); noGap(H2, L + ' (on the battlefield)');
});
// ── token abilities in the granted grammar (rules.js compileGranted): landfall / draw holders, "each Garruk you control"; Roles ──
row('Token abilities: Chocobo Racetrack Bird, Teferi Spirit, Garruk Wolf; Monstrous Rage Role; only my own seat', (H, a, d, e, L) => {
  H.put(a + ':Chocobo Racetrack'); H.put(a + ':Forest');
  check(L + ': Bird 2/2 made', H.pt(a + ':Bird') === '2/2', H.pt(a + ':Bird'));
  H.put(a + ':Plains');
  check(L + ': my land: Bird 3/2 (and a second Bird)', H.pt(a + ':Bird') === '3/2' && H.G(a).bf.filter(o => o.isToken && o.def.name === 'Bird').length === 2, H.pt(a + ':Bird'));
  H.put(d + ':Forest');
  check(L + ': d\'s land: no Bird for d, mine unchanged', !H.G(d).bf.some(o => o.def.name === 'Bird') && H.pt(a + ':Bird') === '3/2');
  H.put(a + ':Teferi, Temporal Pilgrim'); H.activate(a + ':Teferi, Temporal Pilgrim', 1, { loyalty: true });
  const sp = H.G(a).bf.find(o => o.def.name === 'Spirit'); H.G(a).draw(1); H.settle();
  check(L + ': I draw: Spirit gets a +1/+1 counter', !!sp && (sp.counters || {})['+1/+1'] === 1, sp && sp.counters);
  H.G(d).draw(1); H.settle();
  check(L + ': d draws: no counter', !!sp && (sp.counters || {})['+1/+1'] === 1);
  H.put(a + ':Garruk, Cursed Huntsman'); const gk = H.ref(a + ':Garruk, Cursed Huntsman').o;
  H.activate(a + ':Garruk, Cursed Huntsman', 0, { loyalty: true }); const l0 = gk.counters.loyalty;
  H.G(a).destroy(H.G(a).bf.find(o => o.def.name === 'Wolf')); H.settle();
  check(L + ': a Wolf dies: Garruk +1 loyalty', gk.counters.loyalty === l0 + 1, [l0, gk.counters.loyalty]);
  const hg = H.put(a + ':Hill Giant'); H.cast(a + ':Monstrous Rage', { aim: hg });
  check(L + ': Monstrous Rage: 6/4 trample', H.pt(a + ':Hill Giant') === '6/4' && H.kws(a + ':Hill Giant').includes('trample'), H.pt(a + ':Hill Giant'));
  noGap(H, L);
});
row('Deeproot Pilgrimage: two nontoken Merfolk tapped together make one Merfolk; a token Merfolk or d\'s Merfolk make none', (H, a, d, e, L) => {
  H.put(a + ':Deeproot Pilgrimage'); H.put(a + ':Merfolk Looter'); H.put(a + ':Silvergill Adept');
  const toks = () => H.G(a).bf.filter(o => o.isToken && o.def.name === 'Merfolk');
  const ms = H.G(a).bf.filter(o => /Looter|Adept/.test(o.def.name)); for (const o of ms) o.tapped = true; H.G(a).tappedNow(ms); H.settle();
  check(L + ': one token', toks().length === 1, toks().length);
  const t1 = toks()[0]; if (t1) { t1.tapped = true; H.G(a).tappedNow([t1]); H.settle(); }
  check(L + ': token tapped: none', toks().length === 1);
  H.put(d + ':Merfolk Looter'); const dm = H.ref(d + ':Merfolk Looter').o; dm.tapped = true; H.G(d).tappedNow([dm]); H.settle();
  check(L + ': d\'s Merfolk: none', toks().length === 1 && !H.G(d).bf.some(o => o.isToken));
  noGap(H, L);
});
person('Echoing Deeps: the person is offered the land cards of every graveyard and may decline', (H, L) => {
  H.G('op').move(H.find('op:Ancient Tomb'), 'graveyard'); H.G('op2').move(H.find('op2:Hill Giant'), 'graveyard');
  H.ans.targets = [];
  const o = H.put('me:Echoing Deeps');
  const q = H.asked.find(x => /Echoing Deeps/.test(x));
  check(L + ': asked, Ancient Tomb offered, Hill Giant not', !!q && /Ancient Tomb/.test(q) && !/Hill Giant/.test(q), H.asked);
  check(L + ': declined: itself, untapped', o.def.name === 'Echoing Deeps' && !o.tapped, [o.def.name, o.tapped]);
  const H2 = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
  H2.G('op2').move(H2.find('op2:Ancient Tomb'), 'graveyard'); H2.ans.targets = ['Ancient Tomb'];
  const o2 = H2.put('me:Echoing Deeps');
  check(L + ': chosen: Ancient Tomb, tapped', o2.def.name === 'Ancient Tomb' && !!o2.tapped, [o2.def.name, o2.tapped]);
  noGap(H, L); noGap(H2, L + ' (chosen)');
});

console.log(`sim-part-t178: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
