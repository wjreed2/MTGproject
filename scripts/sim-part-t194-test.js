#!/usr/bin/env node
'use strict';
// Part test T194 (ranks 5001-10000 of the most played, after T192), each a general rule:
//  - read/play_from_zone.js wayExileRider: "If a spell cast this way would be put into your graveyard, exile it instead" filed as
//    its own effect beside the permission it qualifies is that permission's (rd.exileAfter / st.exileAfter; a permit on the cards
//    just exiled marks each card, effects.js grant o.playExileAfter, Game#cast). Radiant Scrollwielder, Jaya Ballard's emblem.
//  - read/grant_keyword.js card_suspend: "If it doesn't have suspend, it gains suspend" is the grant's own condition (The Eleventh Doctor).
//  - filter.js: "creatures enchanted player controls" (Curse of Death's Hold): the player the source Aura enchants.
//  - Game restatedCond: a delayed damage head's own "this turn" (read/trigger_damage.js sp.later) is the head (Captain Howler).
//  - cards.js tokenDef + read/restriction.js: "This token can't block or be blocked by non-Spirit creatures." (Realm of Koh).
//  - read/keyword.js + cards.js cumulative upkeep: "{W} or {U}" (a hybrid pip each), "Draw a card", "Add {R}", "Exile the top
//    card of your library", "Flip a coin", once for each age counter.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; the person-seat
// rows put the choice on me (human pilot) and check what was asked.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t194-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts || {})); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function human(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, 'me', 'op', 'op2', `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const fire = (H, s, src, re) => { const g = H.G(s), t = src.def.triggers.find(r => re.test(r.a.text || '')); g.queue.push({ src, rec: t, evt: {} }); H.settle(); };
const upkeep = (H, s) => { const g = H.G(s), o = g.bf.find(x => x.def.keywords.has('cumulative upkeep')); fire(H, s, o, /^Cumulative upkeep$/); return o; };
const lib = (H, s) => H.G(s).you.library.length;

// "If a spell cast this way would be put into your graveyard, exile it instead"
row('Radiant Scrollwielder: the instant exiled at random is cast from exile and exiled, not put into the graveyard', (H, a, d, e, L) => {
  const g = H.G(a), r = H.put(a + ':Radiant Scrollwielder'); H.put(a + ':Lightning Bolt', 'graveyard');
  fire(H, a, r, /^At the beginning of your upkeep/);
  const bolt = g.you.exile.find(o => o.def.name === 'Lightning Bolt');
  check(L + ': Lightning Bolt exiled from the graveyard, castable from exile this turn', !!bolt && g.exilePlayable(bolt), H.z(a, 'exile'));
  const hill = H.put(d + ':Hill Giant'); H.aim(g, d + ':Hill Giant');
  const l0 = H.G(a).you.life, le = H.G(e).you.life; const was = H.t.active; H.t.active = g; g.you.pool.push('R');
  const info = g.castable(bolt, 'exile'); g.cast(bolt, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check(L + ': Hill Giant of d took 3 and died', hill.zone !== 'battlefield' && H.z(d, 'graveyard').includes('Hill Giant'), H.bf(d));
  check(L + ': Lightning Bolt exiled after it resolved, not in the graveyard', H.z(a, 'exile').includes('Lightning Bolt') && !H.z(a, 'graveyard').includes('Lightning Bolt'), [H.z(a, 'exile'), H.z(a, 'graveyard')]);
  check(L + ': lifelink from Radiant Scrollwielder: a gains 3, d and e do not', H.G(a).you.life === l0 + 3 && H.G(e).you.life === le, H.life());
  noGap(H, L);
});
row('Radiant Scrollwielder: a card cast another way from exile still goes to the graveyard (the rider is that permission\'s only)', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Radiant Scrollwielder');
  const div = H.find(a + ':Divination'); g.move(div, 'exile'); div.playableUntil = g.turnSeq; div.playVerb = 'cast';
  const was = H.t.active; H.t.active = g; g.phase = 'main1'; g.you.pool.push('U', 'U', 'C');
  const info = g.castable(div, 'exile'); check(L + ': castable from exile', !!info); if (info) g.cast(div, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check(L + ': Divination in the graveyard', H.z(a, 'graveyard').includes('Divination'), [H.z(a, 'graveyard'), H.z(a, 'exile')]);
});
row('Jaya Ballard -8: the emblem lets an instant or sorcery be cast from the graveyard, and it is exiled after', (H, a, d, e, L) => {
  const g = H.G(a), j = H.put(a + ':Jaya Ballard'); j.counters = Object.assign(j.counters || {}, { loyalty: 8 });
  const div = H.put(a + ':Divination', 'graveyard');
  const was = H.t.active; H.t.active = g; g.phase = 'main1';
  check(L + ': -8 activated', H.activate(a + ':Jaya Ballard', 2, { loyalty: true, keepTurn: true }) === true);
  g.you.pool.push('U', 'U', 'C');
  const opt = g.castFromOptions().find(x => x.obj === div);
  check(L + ': Divination castable from the graveyard, exiled after', !!opt && !!opt.info.exileAfter, opt && opt.info);
  check(L + ': d and e cannot cast their graveyard cards', !H.G(d).castFromOptions().length && !H.G(e).castFromOptions().length);
  const n0 = g.you.hand.length;
  if (opt) { if (opt.mark) opt.mark(); g.cast(div, opt.info); g.you.pool.length = 0; H.settle(); }
  H.t.active = was;
  check(L + ': drew 2, Divination exiled, not in the graveyard', g.you.hand.length === n0 + 2 && H.z(a, 'exile').includes('Divination') && !H.z(a, 'graveyard').includes('Divination'), [g.you.hand.length - n0, H.z(a, 'exile')]);
  noGap(H, L);
});

// spells' damage keywords from a static
row('Pestilent Spirit: an instant you control has deathtouch: Lightning Bolt destroys a 6/4', (H, a, d, e, L) => {
  H.put(a + ':Pestilent Spirit'); const w = H.put(d + ':Craw Wurm'), w2 = H.put(e + ':Craw Wurm');
  check(L + ': cast', !!H.cast(a + ':Lightning Bolt', { aim: d + ':Craw Wurm' }));
  check(L + ': d\'s Craw Wurm destroyed, e\'s untouched', w.zone !== 'battlefield' && w2.zone === 'battlefield', [H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Lightning Bolt without Pestilent Spirit (or cast by another player) leaves a 6/4 alive', (H, a, d, e, L) => {
  H.put(e + ':Pestilent Spirit'); const w = H.put(d + ':Craw Wurm');
  H.cast(a + ':Lightning Bolt', { aim: d + ':Craw Wurm' });
  check(L + ': Craw Wurm survives with 3 damage', w.zone === 'battlefield' && w.damage === 3, [H.bf(d), w.damage]);
});

// "If it doesn't have suspend, it gains suspend"
row('The Eleventh Doctor: the card exiled from hand gets time counters equal to its mana value and gains suspend', (H, a, d, e, L) => {
  const g = H.G(a), doc = H.put(a + ':The Eleventh Doctor'); H.put(a + ':Hill Giant', 'hand');
  for (const o of g.you.hand.slice()) if (o.def.name !== 'Hill Giant') g.move(o, 'library');
  fire(H, a, doc, /^I\. AM\. TALKING!/);
  const hg = g.you.exile.find(o => o.def.name === 'Hill Giant');
  check(L + ': Hill Giant exiled with 4 time counters and suspend', !!hg && (hg.counters || {}).time === 4 && g.hasSuspend(hg), hg && [hg.counters, g.hasSuspend(hg)]);
  check(L + ': nothing of d or e exiled', !H.z(d, 'exile').length && !H.z(e, 'exile').length);
  noGap(H, L);
});
human('The Eleventh Doctor: the person is asked whether to exile, and which card', (H, a, d, e, L) => {
  const g = H.G(a), doc = H.put(a + ':The Eleventh Doctor'); H.put(a + ':Hill Giant', 'hand'); H.put(a + ':Raging Goblin', 'hand');
  for (const o of g.you.hand.slice()) if (!['Hill Giant', 'Raging Goblin'].includes(o.def.name)) g.move(o, 'library');
  H.ans = { may: true, exile_hand: 'Raging Goblin' };
  fire(H, a, doc, /^I\. AM\. TALKING!/);
  const rg = g.you.exile.find(o => o.def.name === 'Raging Goblin');
  check(L + ': asked whether to exile, then which card', H.asked.some(q => /^may: /.test(q)) && H.asked.some(q => /^exile_hand: .*Hill Giant, Raging Goblin/.test(q)), H.asked);
  check(L + ': Raging Goblin exiled with 1 time counter and suspend, Hill Giant still in hand', !!rg && (rg.counters || {}).time === 1 && g.hasSuspend(rg) && H.z(a, 'hand').includes('Hill Giant'), [H.z(a, 'exile'), H.z(a, 'hand'), H.asked]);
  noGap(H, L);
});

// "creatures enchanted player controls"
row("Curse of Death's Hold: only the enchanted player's creatures get -1/-1", (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant'); H.put(e + ':Hill Giant'); H.put(d + ':Llanowar Elves');
  check(L + ': cast on d', !!H.cast(a + ":Curse of Death's Hold", { aim: 'player:' + d }));
  const c = H.G(a).bf.find(o => o.def.name === "Curse of Death's Hold");
  check(L + ': the Curse enchants d', !!c && c.enchantsPlayer === H.G(d), c && c.enchantsPlayer && c.enchantsPlayer.name);
  check(L + ': d\'s Hill Giant 2/2, Llanowar Elves died; a\'s and e\'s Hill Giants 3/3', H.pt(d + ':Hill Giant') === '2/2' && H.z(d, 'graveyard').includes('Llanowar Elves') && H.pt(a + ':Hill Giant') === '3/3' && H.pt(e + ':Hill Giant') === '3/3', [H.pt(a + ':Hill Giant'), H.pt(d + ':Hill Giant'), H.pt(e + ':Hill Giant'), H.z(d, 'graveyard')]);
  noGap(H, L);
});

// a delayed damage trigger's own "this turn"
row('Captain Howler: discard pumps the target +2/+0, and when it deals combat damage to a player this turn, you draw', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Captain Howler, Sea Scourge'); const hill = H.put(a + ':Hill Giant'); H.put(a + ':Raging Goblin', 'hand');
  H.aim(g, a + ':Hill Giant');
  const l0 = lib(H, a), ld0 = H.G(d).you.life, le0 = H.G(e).you.life;
  H.turn(a, { main1: () => { const rg = g.you.hand.find(o => o.def.name === 'Raging Goblin'); if (rg) g.discard(rg); H.settle(); }, attack: [[a + ':Hill Giant', d]] });
  check(L + ': d took 5 (3 +2), e none', H.G(d).you.life === ld0 - 5 && H.G(e).you.life === le0, H.life());
  check(L + ': a drew 2 this turn (the draw step and Howler)', l0 - lib(H, a) === 2, l0 - lib(H, a));
  check(L + ': d and e drew nothing', lib(H, d) === lib(H, e));
  noGap(H, L);
});
row('Captain Howler: no combat damage to a player, no card', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Captain Howler, Sea Scourge'); H.put(a + ':Hill Giant'); H.put(a + ':Raging Goblin', 'hand');
  H.aim(g, a + ':Hill Giant');
  const l0 = lib(H, a);
  H.turn(a, { main1: () => { const rg = g.you.hand.find(o => o.def.name === 'Raging Goblin'); if (rg) g.discard(rg); H.settle(); } });
  check(L + ': a drew only for its draw step', l0 - lib(H, a) === 1, l0 - lib(H, a));
});

// "This token can't block or be blocked by non-Spirit creatures."
row('Realm of Koh: the Spirit token blocks and is blocked only by Spirits', (H, a, d, e, L) => {
  const g = H.G(a); const rk = H.put(a + ':Realm of Koh'); rk.tapped = false; g.dirty();
  check(L + ': activated', H.activate(a + ':Realm of Koh', 0, { pool: ['B', 'C', 'C', 'C'] }) === true);
  const tok = g.bf.find(o => o.def.isToken && o.def.name === 'Spirit'); if (tok) tok.sick = false;
  check(L + ': a 1/1 Spirit token on a, none on d or e', !!tok && H.pt(a + ':Spirit') === '1/1' && !H.G(d).bf.some(o => o.def.isToken) && !H.G(e).bf.some(o => o.def.isToken));
  const hill = H.put(d + ':Hill Giant'), kami = H.put(d + ':Kami of Ancient Law'), dg = H.G(d), T = H.t;
  check(L + ': Hill Giant (not a Spirit) cannot block the token', !T.canBlock(dg, hill, g, tok));
  check(L + ': Kami of Ancient Law (a Spirit) can block it', !!T.canBlock(dg, kami, g, tok));
  check(L + ': the token cannot block Hill Giant, can block the Kami', !T.canBlock(g, tok, dg, hill) && !!T.canBlock(g, tok, dg, kami));
  noGap(H, L);
});

// "Attacking <creatures> you control have <keyword>"
row('Elderfang Venom: attacking Elves you control have deathtouch, the others do not', (H, a, d, e, L) => {
  H.put(a + ':Elderfang Venom'); const elf = H.put(a + ':Llanowar Elves'), elf2 = H.put(d + ':Llanowar Elves'), g = H.G(a);
  check(L + ': not attacking: no deathtouch', !H.kws(a + ':Llanowar Elves').includes('deathtouch'), H.kws(a + ':Llanowar Elves'));
  elf.attacking = true; elf2.attacking = true; g.dirty(); H.G(d).dirty();
  check(L + ': attacking: deathtouch; d\'s attacking Elf none', H.kws(a + ':Llanowar Elves').includes('deathtouch') && !H.kws(d + ':Llanowar Elves').includes('deathtouch'), [H.kws(a + ':Llanowar Elves'), H.kws(d + ':Llanowar Elves')]);
  noGap(H, L);
});
row('Starry-Eyed Skyrider: attacking tokens you control have flying, not nontokens or tokens not attacking', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Starry-Eyed Skyrider'); const rk = H.put(a + ':Realm of Koh'); rk.tapped = false; g.dirty();
  H.activate(a + ':Realm of Koh', 0, { pool: ['B', 'C', 'C', 'C'] });
  const tok = g.bf.find(o => o.def.isToken), hill = H.put(a + ':Hill Giant');
  check(L + ': a token, not attacking: no flying', !!tok && !g.chars(tok).keywords.has('flying'));
  tok.attacking = true; hill.attacking = true; g.dirty();
  check(L + ': attacking token flies, attacking Hill Giant does not', g.chars(tok).keywords.has('flying') && !g.chars(hill).keywords.has('flying'), [[...g.chars(tok).keywords], [...g.chars(hill).keywords]]);
  noGap(H, L);
});

// "the greatest mana value of a commander you / they own on the battlefield or in the command zone"
row('Visions of Dominance: flashback costs {X} less, X the greatest mana value of your commander (once, not twice)', (H, a, d, e, L) => {
  const g = H.G(a), v = H.put(a + ':Visions of Dominance', 'graveyard'); const was = H.t.active; H.t.active = g; g.phase = 'main1';
  H.put(e + ':Hill Giant');   // (T323: a creature to target, 601.2c: with none it is not castable at all)
  for (let i = 0; i < 6; i++) g.you.pool.push('G');
  check(L + ': commander Grizzly Bears (2): {6}{G}{G} is more than six mana', !g.castable(v, 'flashback'));
  const hg = H.find(a + ':Hill Giant'); g.move(hg, 'command'); g.commander = hg;
  const info = g.castable(v, 'flashback');
  check(L + ': commander Hill Giant (4): {4}{G}{G}', !!info && info.cost.generic === 4 && info.cost.pips.join('') === 'GG', info && info.cost);
  const dhg = H.find(d + ':Hill Giant'); H.G(d).move(dhg, 'command'); H.G(d).commander = dhg;
  g.you.pool.length = 0; H.t.active = was; noGap(H, L);
});
row('Imposing Grandeur: each player who discards draws the greatest mana value of a commander THEY own', (H, a, d, e, L) => {
  const hg = H.find(e + ':Hill Giant'); H.G(e).move(hg, 'command'); H.G(e).commander = hg;
  for (const s of [a, d, e]) { const g = H.G(s); for (const o of g.you.hand.slice()) g.move(o, 'library'); H.put(s + ':Raging Goblin', 'hand'); }
  check(L + ': cast', !!H.cast(a + ':Imposing Grandeur'));
  for (const [s, mv] of [[a, 2], [d, 2], [e, 4]]) { const hand = H.z(s, 'hand');
    check(L + ': ' + s + ' kept its hand, or discarded it and drew ' + mv, (hand.length === 1 && hand[0] === 'Raging Goblin') || (hand.length === mv && H.z(s, 'graveyard').includes('Raging Goblin')), [hand, H.z(s, 'graveyard')]); }
  noGap(H, L);
});
human('Imposing Grandeur: the person may discard and draw two (their commander Grizzly Bears)', (H, a, d, e, L) => {
  const g = H.G(a); for (const o of g.you.hand.slice()) g.move(o, 'library'); H.put(a + ':Raging Goblin', 'hand');
  H.ans = { may: true, may_discard: true, yesno: true };
  check(L + ': cast', !!H.cast(a + ':Imposing Grandeur'));
  check(L + ': asked', H.asked.length > 0, H.asked);
  check(L + ': discarded Raging Goblin, drew 2', H.z(a, 'hand').length === 2 && H.z(a, 'graveyard').includes('Raging Goblin'), [H.z(a, 'hand'), H.asked]);
});

// cumulative upkeep payments
row('Braid of Fire: cumulative upkeep adds {R} once for each age counter', (H, a, d, e, L) => {
  const g = H.G(a); g.you.pool.length = 0; const b = H.put(a + ':Braid of Fire');
  upkeep(H, a);
  check(L + ': 1 age counter, {R} in the pool, Braid stays', b.zone === 'battlefield' && b.counters.age === 1 && g.you.pool.join('') === 'R', [b.counters, g.you.pool]);
  g.you.pool.length = 0; upkeep(H, a);
  check(L + ': 2 age counters, {R}{R}', b.zone === 'battlefield' && b.counters.age === 2 && g.you.pool.join('') === 'RR', [b.counters, g.you.pool]);
  check(L + ': d and e get no mana', !H.G(d).you.pool.length && !H.G(e).you.pool.length);
  g.you.pool.length = 0; noGap(H, L);
});
row('Psychic Vortex: cumulative upkeep draws once for each age counter', (H, a, d, e, L) => {
  const g = H.G(a), v = H.put(a + ':Psychic Vortex'), l0 = lib(H, a), ld = lib(H, d);
  upkeep(H, a);
  check(L + ': drew 1', l0 - lib(H, a) === 1 && v.zone === 'battlefield', l0 - lib(H, a));
  upkeep(H, a);
  check(L + ': drew 2 more, d drew none', l0 - lib(H, a) === 3 && lib(H, d) === ld && v.zone === 'battlefield', [l0 - lib(H, a), ld - lib(H, d)]);
  noGap(H, L);
});
row('Thought Lash: cumulative upkeep exiles the top card of your library once for each age counter', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Thought Lash'); const top = g.you.library[0];
  upkeep(H, a);
  check(L + ': the top card exiled', top.zone === 'exile' && H.z(a, 'exile').length === 1, H.z(a, 'exile'));
  upkeep(H, a);
  check(L + ': two more exiled, none of d\'s', H.z(a, 'exile').length === 3 && !H.z(d, 'exile').length, H.z(a, 'exile'));
});
row('Jötun Owl Keeper: cumulative upkeep {W} or {U}, paid with either', (H, a, d, e, L) => {
  const g = H.G(a), o = H.put(a + ':Jötun Owl Keeper'); H.put(a + ':Island');
  upkeep(H, a);
  check(L + ': paid with the Island, Owl Keeper stays', o.zone === 'battlefield' && o.counters.age === 1 && g.bf.find(x => x.def.name === 'Island').tapped, [o.zone, o.counters]);
  H.put(a + ':Plains'); for (const x of g.bf) x.tapped = false; g.dirty();
  upkeep(H, a);
  check(L + ': 2 age counters, paid with Island and Plains', o.zone === 'battlefield' && o.counters.age === 2 && g.bf.filter(x => x.def.isLand && x.tapped).length === 2, [o.zone, H.bf(a)]);
  for (const x of g.bf) x.tapped = true; g.dirty();
  upkeep(H, a);
  check(L + ': no mana for 3: sacrificed, 3 Bird tokens for its age counters', o.zone !== 'battlefield' && g.bf.filter(x => x.def.isToken && x.def.name === 'Bird').length === 3, H.bf(a));
});
row('Karplusan Minotaur: cumulative upkeep flips a coin once for each age counter', (H, a, d, e, L) => {
  const g = H.G(a), m = H.put(a + ':Karplusan Minotaur');
  upkeep(H, a); upkeep(H, a);
  const flips = H.log(/coin flip:/).length;
  check(L + ': 1 + 2 coins flipped, the Minotaur stays', flips === 3 && m.zone === 'battlefield' && m.counters.age === 2, [flips, m.zone]);
});
human('Psychic Vortex: the person may decline to pay: sacrificed, nothing drawn', (H, a, d, e, L) => {
  const g = H.G(a), v = H.put(a + ':Psychic Vortex'), l0 = lib(H, a);
  H.ans = { yesno: false, unless: false };
  upkeep(H, a);
  check(L + ': asked', H.asked.length > 0, H.asked);
  check(L + ': declined: sacrificed, nothing drawn', v.zone !== 'battlefield' && lib(H, a) === l0, [v.zone, l0 - lib(H, a), H.asked]);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
