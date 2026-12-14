#!/usr/bin/env node
'use strict';
// Part test T211 (top-10000 conditions and if-branches), each a general rule:
//  - read/reveal.js: a look/reveal pick whose noun phrase the data also files as the effect's condition ("a colorless card",
//    "a noncreature, nonland card" + " from among them"): the pick's own find reads it, the handler owns the condition (rdCond).
//  - read/exile.js poisonMin: "each opponent who has three or more poison counters exiles the top card of their library" (Ixhel):
//    only those opponents; the player qualifier the data files as the condition is the reading's.
//  - read/restriction.js: "Those creatures don't untap during that player's next untap step" (Sleep): the duration the data files
//    as the condition is rd.dur 'next_untap'.
//  - read/branch.js act_timing: "Activate only as a sorcery and only once each turn." filed as an effect's condition (Gaea's Touch)
//    holds; the timing is read/activated.js rd.t, enforced by Game#activatable.
//  - read/pump.js crewBonus: "crews Vehicles as though its power were N greater" also filed as a +N/+0 pump with those words as
//    its condition (Hotshot Mechanic): crew power only, never the creature's power.
//  - read/branch.js saddled: "if this creature isn't saddled" (Caustic Bronco), Game#isSaddled on the source.
//  - read/branch.js pow_vs_self: "if that creature's power is greater than Yorvo's power" / "if its power is less than Shelinda's
//    power": the trigger's object against the source named by its own name.
//  - Game#flashOk: a cast-as-though-flash permission's condition holds it ("During each opponent's end step", read/branch.js
//    opp_step; Final-Word Phantom). Before, such a permission was on at all times.
//  - read/branch.js that_attacked_last ("if that player attacked you during their last turn", O-Kagachi: Game#attackedMeLast of the
//    player dealt damage), attacked_you walkers ("if they attacked you and/or a planeswalker you control", Ever-Watching Threshold).
//  - filter.js lki_att: asked of a creature still on the battlefield, its attachments now; no object: false (Koll).
//  - read/branch.js exw_types: "four or more card types among cards exiled with this creature" (Keen-Eyed Curator, obj.exiledWith).
//  - read/branch.js flip who 'that': "that player flips a coin. If they lose the flip, …" (Planar Chaos): the caster flips.
//  - read/branch.js way died: "If an enchantment was destroyed this way" (Shredder's Technique).
//  - read/branch.js exw_n: "if three or more cards have been exiled with this artifact" (Colfenor's Urn).
//  - read/branch.js lki_pow ("If the creature had power 4 or greater", Anax: as it last existed), greatest_pow ("if it has the
//    greatest power or is tied for greatest power among creatures on the battlefield", Strength-Testing Hammer).
//  - read/branch.js milled: "If the player mills at least one creature card this way" (Anowon, ctx.milled).
//  - read/branch.js rev_mvs: "If cards with at least six different mana values are revealed this way" (Atemsis; the hand reveal
//    records ctx.revealedWay).
//  - read/branch.js mv_lt_sac: "If it has mana value less than the sacrificed permanent's mana value" (Anchor to Reality).
//  - read/branch.js opp_more target: "If target opponent controls more lands than you" (Tithe): the opponent the effect targeted.
//  - read/branch.js parse: "Until end of turn, whenever a creature you control dies, …" (Waltz of Rage): the condition filed
//    without "this turn" is the same delayed trigger (turn_when).
//  - read/exile.js: "until they exile a nonland card" also filed as the condition is rd.untilNonland (Nicol Bolas, God-Pharaoh).
//  - read/branch.js parse: "If it doesn't" after "… if it has seven or more phyresis counters on it" is that state negated
//    (Weatherlight Compleated).
//  - read/branch.js: "if Void's condition is not met" is void negated (Decode Transmissions).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t211-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const stack = (H, s, names) => { const g = H.G(s); for (const nm of names.slice().reverse()) { const o = H.find(s + ':' + nm, ['library', 'hand', 'graveyard']); for (const z of ['library', 'hand', 'graveyard']) { const i = g.you[z].indexOf(o); if (i >= 0) g.you[z].splice(i, 1); } g.you.library.unshift(o); } };
const bottom = (H, s, k) => H.G(s).you.library.slice(-k).map(o => o.def.name);

// -- Ancient Stirrings: "Look at the top five cards of your library. You may reveal a colorless card from among them and put it
//    into your hand. Then put the rest on the bottom of your library in any order." --
const T5 = ['Lightning Bolt', 'Llanowar Elves', 'Ornithopter', 'Giant Growth', 'Counterspell'];
row('Ancient Stirrings: the colorless card (Ornithopter) of the top five goes to hand, the other four to the bottom', (H, a, d, e, L) => {
  stack(H, a, T5); const h0 = H.z(a, 'hand').length;
  H.cast(a + ':Ancient Stirrings');
  check(L + ': Ornithopter in hand', H.z(a, 'hand').includes('Ornithopter'), H.z(a, 'hand'));
  check(L + ': only Ornithopter taken', H.z(a, 'hand').length === h0 + 1, H.z(a, 'hand'));
  check(L + ': the four coloured cards on the bottom', bottom(H, a, 4).slice().sort().join() === T5.filter(x => x !== 'Ornithopter').sort().join(), bottom(H, a, 6));
  check(L + ': d and e untouched', !H.z(d, 'hand').includes('Ornithopter') && !H.z(e, 'hand').includes('Ornithopter'));
  noGap(H, L);
});
row('Ancient Stirrings: no colorless card among the five: nothing to hand, all five to the bottom', (H, a, d, e, L) => {
  const T = ['Lightning Bolt', 'Llanowar Elves', 'Hill Giant', 'Giant Growth', 'Counterspell']; stack(H, a, T); const h0 = H.z(a, 'hand').length;
  H.cast(a + ':Ancient Stirrings');
  check(L + ': nothing taken', H.z(a, 'hand').length === h0, H.z(a, 'hand'));
  check(L + ': all five on the bottom', bottom(H, a, 5).slice().sort().join() === T.slice().sort().join(), bottom(H, a, 6));
  noGap(H, L);
});
// -- Thundertrap Trainer: "When this creature enters, look at the top four cards of your library. You may reveal a noncreature,
//    nonland card from among them and put it into your hand. Put the rest on the bottom of your library in a random order." --
row('Thundertrap Trainer: of creature, land, instant: only the instant (Lightning Bolt) may be taken', (H, a, d, e, L) => {
  H.G(a).pilot.wantsOptional = () => 0;
  const T = ['Hill Giant', 'Llanowar Elves', 'Lightning Bolt', 'Ornithopter']; stack(H, a, T);
  H.cast(a + ':Thundertrap Trainer');
  check(L + ': Lightning Bolt in hand', H.z(a, 'hand').includes('Lightning Bolt'), H.z(a, 'hand'));
  check(L + ': no creature taken', !T.filter(x => x !== 'Lightning Bolt').some(x => H.z(a, 'hand').includes(x)), H.z(a, 'hand'));
  check(L + ': the other three on the bottom', bottom(H, a, 3).slice().sort().join() === T.filter(x => x !== 'Lightning Bolt').sort().join(), bottom(H, a, 5));
  noGap(H, L);
});
row('Thundertrap Trainer: only creatures among the four: nothing taken', (H, a, d, e, L) => {
  H.G(a).pilot.wantsOptional = () => 0;
  const T = ['Hill Giant', 'Llanowar Elves', 'Ornithopter']; stack(H, a, T); const h0 = H.z(a, 'hand').length;
  H.cast(a + ':Thundertrap Trainer');
  check(L + ': nothing taken', H.z(a, 'hand').length === h0, H.z(a, 'hand'));
  noGap(H, L);
});
row('Thundertrap Trainer: offspring paid: a 1/1 token copy, whose own enters trigger looks at the next four', (H, a, d, e, L) => {
  H.G(a).pilot.wantsOptional = (gg, o, kind, spec, max) => (kind === 'offspring' ? Math.min(1, max) : 0);
  const T = ['Hill Giant', 'Llanowar Elves', 'Lightning Bolt', 'Ornithopter', 'Counterspell', 'Giant Growth', 'Ancient Stirrings']; stack(H, a, T);
  H.cast(a + ':Thundertrap Trainer');
  const tt = H.G(a).bf.filter(o => o.def.name === 'Thundertrap Trainer');
  check(L + ': the card and one token', tt.length === 2 && tt.filter(o => o.isToken).length === 1, H.bf(a));
  const tk = tt.find(o => o.isToken), c = tk && H.G(a).chars(tk);
  check(L + ': the token is 1/1', c && c.power === 1 && c.toughness === 1, c && [c.power, c.toughness]);
  check(L + ': two noncreature nonland cards taken (one per trigger)', ['Lightning Bolt', 'Counterspell', 'Giant Growth', 'Ancient Stirrings'].filter(x => H.z(a, 'hand').includes(x)).length === 2, H.z(a, 'hand'));
  check(L + ': no token for d or e', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  noGap(H, L);
});
// -- Ixhel, Scion of Atraxa: "Corrupted — At the beginning of your end step, each opponent who has three or more poison counters
//    exiles the top card of their library face down. You may look at and play those cards for as long as they remain exiled, ..." --
row('Ixhel: only the opponent with three poison counters exiles its top card; the one with two does not; a may play it', (H, a, d, e, L) => {
  H.put(a + ':Ixhel, Scion of Atraxa'); H.G(d).you.poison = 3; H.G(e).you.poison = 2;
  stack(H, d, ['Lightning Bolt']); stack(H, e, ['Counterspell']);
  const ex0 = [H.z(d, 'exile').length, H.z(e, 'exile').length, H.z(a, 'exile').length];
  H.turn(a, {});
  check(L + ': d exiled Lightning Bolt', H.z(d, 'exile').includes('Lightning Bolt') && H.z(d, 'exile').length === ex0[0] + 1, H.z(d, 'exile'));
  check(L + ': e exiled nothing (two poison)', H.z(e, 'exile').length === ex0[1] && H.G(e).you.library[0].def.name === 'Counterspell', H.z(e, 'exile'));
  const sb = H.G(a).you.exile.find(o => o.def.name === 'Lightning Bolt');
  check(L + ': a holds the play permission for it (the stand-in in its exile, playable while exiled)', sb && sb.stolen && sb.playWhile !== undefined, sb && Object.keys(sb));
  check(L + ': a has no other card exiled', H.z(a, 'exile').length === ex0[2] + 1, H.z(a, 'exile'));
  const bolt = H.G(d).you.exile.find(o => o.def.name === 'Lightning Bolt');
  check(L + ': the card is face down', bolt && !!bolt.exiledFaceDown, bolt && bolt.exiledFaceDown);
  noGap(H, L);
});
row('Ixhel: no opponent at three poison: nobody exiles', (H, a, d, e, L) => {
  H.put(a + ':Ixhel, Scion of Atraxa'); H.G(d).you.poison = 2;
  const ex0 = [H.z(d, 'exile').length, H.z(e, 'exile').length];
  H.turn(a, {});
  check(L + ': no exile', H.z(d, 'exile').length === ex0[0] && H.z(e, 'exile').length === ex0[1], [H.z(d, 'exile'), H.z(e, 'exile')]);
  noGap(H, L);
});
// -- Sleep: "Tap all creatures target player controls. Those creatures don't untap during that player's next untap step." --
row('Sleep: d\'s creatures tapped and stay tapped through d\'s next untap step, untap the one after; e and a untouched', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(d + ':Ornithopter'); H.put(e + ':Hill Giant'); H.put(a + ':Ornithopter');
  H.cast(a + ':Sleep', { aim: 'player:' + d });
  const tp = s => H.G(s).bf.filter(o => o.def.isCreature || /Giant|Ornithopter/.test(o.def.name)).filter(o => /Hill Giant|Ornithopter/.test(o.def.name)).map(o => !!o.tapped);
  check(L + ': d\'s two creatures tapped', tp(d).length === 2 && tp(d).every(Boolean), tp(d));
  check(L + ': e\'s and a\'s creatures untapped', tp(e).every(x => !x) && tp(a).every(x => !x), [tp(e), tp(a)]);
  H.turn(d, {});
  check(L + ': still tapped after d\'s next turn', tp(d).every(Boolean), tp(d));
  H.turn(d, {});
  check(L + ': untapped in the untap step after that', tp(d).every(x => !x), tp(d));
  noGap(H, L);
});
// -- Gaea's Touch: "{0}: You may put a basic Forest card from your hand onto the battlefield. Activate only as a sorcery and only
//    once each turn." --
row('Gaea\'s Touch: a basic Forest from hand onto the battlefield once in a main phase; not twice; not on another seat\'s turn', (H, a, d, e, L) => {
  H.put(a + ':Gaea\'s Touch'); const g = H.G(a);
  for (const nm of ['Forest']) { const o = H.find(a + ':' + nm, ['library']); if (o) { g.you.library.splice(g.you.library.indexOf(o), 1); g.you.hand.push(o); o.zone = 'hand'; } }
  const f0 = g.bf.filter(o => o.def.name === 'Forest').length, inHand = () => g.you.hand.filter(o => o.def.name === 'Forest').length;
  check(L + ': a Forest in hand', inHand() >= 1, H.z(a, 'hand'));
  H.G(d).phase = 'main1'; H.t.active = H.G(d); H.t.stack.length = 0;
  check(L + ': not activatable on d\'s turn', H.activate(a + ':Gaea\'s Touch', 0, { keepTurn: true }) === null);
  g.phase = 'main1';
  check(L + ': activated in a\'s main phase', H.activate(a + ':Gaea\'s Touch', 0) === true);
  check(L + ': one Forest more on the battlefield', g.bf.filter(o => o.def.name === 'Forest').length === f0 + 1, H.bf(a));
  check(L + ': not a second time this turn', H.activate(a + ':Gaea\'s Touch', 0) === null);
  noGap(H, L);
});
// -- Hotshot Mechanic (2/1): "This creature crews Vehicles as though its power were 2 greater." --
row('Hotshot Mechanic: power stays 2; crews 4, so it crews Skysovereign (crew 3) alone; d\'s Mechanic does not help a', (H, a, d, e, L) => {
  H.put(a + ':Hotshot Mechanic'); H.put(a + ':Skysovereign, Consul Flagship'); H.put(d + ':Hotshot Mechanic');
  const g = H.G(a), m = g.bf.find(o => o.def.name === 'Hotshot Mechanic'), v = g.bf.find(o => o.def.name === 'Skysovereign, Consul Flagship');
  check(L + ': its power is 2 (no pump)', g.chars(m).power === 2, g.chars(m).power);
  check(L + ': crew power 4', g.crewPower(m) === 4, g.crewPower(m));
  const dm = H.G(d).bf.find(o => o.def.name === 'Hotshot Mechanic');
  check(L + ': d\'s Mechanic power 2 too', H.G(d).chars(dm).power === 2);
  check(L + ': it crews the Vehicle alone', !!g.crew(v, [m]) && g.isCreature(v), g.isCreature(v));
  check(L + ': the Mechanic is tapped', !!m.tapped);
  noGap(H, L);
});
// -- Caustic Bronco: "Whenever this creature attacks, reveal the top card of your library and put it into your hand. You lose life
//    equal to that card's mana value if this creature isn't saddled. Otherwise, each opponent loses that much life." Saddle 3 --
const topTo = (H, s, nm) => { const g = H.G(s), o = H.find(s + ':' + nm, ['library', 'hand', 'graveyard']); for (const z of ['library', 'hand', 'graveyard']) { const i = g.you[z].indexOf(o); if (i >= 0) g.you[z].splice(i, 1); } g.you.library.unshift(o); o.zone = 'library'; };
row('Caustic Bronco: not saddled: Hill Giant (MV 4) to hand, a loses 4, nobody else loses life', (H, a, d, e, L) => {
  H.put(a + ':Caustic Bronco'); const g = H.G(a);
  const l0 = [g.you.life, H.G(d).you.life, H.G(e).you.life];
  H.turn(a, { main1: () => topTo(H, a, 'Hill Giant'), attack: [[a + ':Caustic Bronco', d]] });
  check(L + ': Hill Giant in hand', H.z(a, 'hand').includes('Hill Giant'), H.z(a, 'hand'));
  check(L + ': a lost 4 (plus nothing else)', g.you.life === l0[0] - 4, H.life());
  check(L + ': e lost nothing', H.G(e).you.life === l0[2], H.life());
  check(L + ': d lost only the 2 combat damage at most', H.G(d).you.life >= l0[1] - 2, H.life());
  noGap(H, L);
});
row('Caustic Bronco: saddled (Craw Wurm taps): each opponent loses 4, a loses none', (H, a, d, e, L) => {
  H.put(a + ':Caustic Bronco'); H.put(a + ':Craw Wurm'); const g = H.G(a);
  const l0 = [g.you.life, H.G(d).you.life, H.G(e).you.life]; let sad = null;
  H.turn(a, { main1: () => { topTo(H, a, 'Hill Giant'); const b = g.bf.find(o => o.def.name === 'Caustic Bronco'), w = g.bf.find(o => o.def.name === 'Craw Wurm'); sad = g.saddle(b, [w]); }, attack: [[a + ':Caustic Bronco', d]] });
  check(L + ': saddled', !!sad);
  check(L + ': Hill Giant in hand', H.z(a, 'hand').includes('Hill Giant'), H.z(a, 'hand'));
  check(L + ': a lost nothing', g.you.life === l0[0], H.life());
  check(L + ': e lost 4', H.G(e).you.life === l0[2] - 4, H.life());
  check(L + ': d lost 4 (and at most 2 combat damage)', H.G(d).you.life <= l0[1] - 4 && H.G(d).you.life >= l0[1] - 6, H.life());
  noGap(H, L);
});
// -- Yorvo, Lord of Garenbrig (0/0, enters with four +1/+1 counters): "Whenever another green creature you control enters, put a
//    +1/+1 counter on Yorvo. Then if that creature's power is greater than Yorvo's power, put another +1/+1 counter on Yorvo." --
row('Yorvo: Craw Wurm (6) after Yorvo grows to 5: one more (6); Llanowar Elves (1): only one; d\'s green creature: none', (H, a, d, e, L) => {
  H.put(a + ':Yorvo, Lord of Garenbrig');
  check(L + ': Yorvo 4/4', H.pt(a + ':Yorvo, Lord of Garenbrig') === '4/4', H.pt(a + ':Yorvo, Lord of Garenbrig'));
  H.put(a + ':Craw Wurm');
  check(L + ': Yorvo 6/6 after Craw Wurm', H.pt(a + ':Yorvo, Lord of Garenbrig') === '6/6', H.pt(a + ':Yorvo, Lord of Garenbrig'));
  H.put(a + ':Llanowar Elves');
  check(L + ': Yorvo 7/7 after Llanowar Elves', H.pt(a + ':Yorvo, Lord of Garenbrig') === '7/7', H.pt(a + ':Yorvo, Lord of Garenbrig'));
  H.put(d + ':Craw Wurm');
  check(L + ': d\'s Craw Wurm does not count', H.pt(a + ':Yorvo, Lord of Garenbrig') === '7/7', H.pt(a + ':Yorvo, Lord of Garenbrig'));
  noGap(H, L);
});
// -- Shelinda, Yevon Acolyte (2/2): "Whenever another creature you control enters, put a +1/+1 counter on that creature if its
//    power is less than Shelinda's power. Otherwise, put a +1/+1 counter on Shelinda." --
row('Shelinda: Llanowar Elves (1 < 2) gets the counter; Hill Giant (3) does not, Shelinda does', (H, a, d, e, L) => {
  H.put(a + ':Shelinda, Yevon Acolyte');
  H.put(a + ':Llanowar Elves');
  check(L + ': Elves 2/2', H.pt(a + ':Llanowar Elves') === '2/2', H.pt(a + ':Llanowar Elves'));
  check(L + ': Shelinda still 2/2', H.pt(a + ':Shelinda, Yevon Acolyte') === '2/2', H.pt(a + ':Shelinda, Yevon Acolyte'));
  H.put(a + ':Hill Giant');
  check(L + ': Hill Giant 3/3', H.pt(a + ':Hill Giant') === '3/3', H.pt(a + ':Hill Giant'));
  check(L + ': Shelinda 3/3', H.pt(a + ':Shelinda, Yevon Acolyte') === '3/3', H.pt(a + ':Shelinda, Yevon Acolyte'));
  H.put(d + ':Llanowar Elves');
  check(L + ': d\'s Elves untouched, Shelinda unchanged', H.pt(d + ':Llanowar Elves') === '1/1' && H.pt(a + ':Shelinda, Yevon Acolyte') === '3/3', [H.pt(d + ':Llanowar Elves'), H.pt(a + ':Shelinda, Yevon Acolyte')]);
  noGap(H, L);
});
// -- Final-Word Phantom: "During each opponent's end step, you may cast spells as though they had flash." --
row('Final-Word Phantom: a may cast a sorcery as though it had flash in d\'s end step only; d gets nothing from it', (H, a, d, e, L) => {
  H.put(a + ':Final-Word Phantom'); const g = H.G(a), dg = H.G(d);
  const st = H.find(a + ':Ancient Stirrings'), dst = H.find(d + ':Ancient Stirrings');
  H.t.active = dg; dg.phase = 'end';
  check(L + ': in d\'s end step: flash for a', g.flashOk(st.def, st) === true);
  check(L + ': in d\'s end step: none for d', dg.flashOk(dst.def, dst) === false);
  dg.phase = 'main1';
  check(L + ': in d\'s main phase: none', g.flashOk(st.def, st) === false);
  H.t.active = g; g.phase = 'end';
  check(L + ': in a\'s own end step: none', g.flashOk(st.def, st) === false);
  noGap(H, L);
});
// -- O-Kagachi, Vengeful Kami: "Whenever O-Kagachi deals combat damage to a player, if that player attacked you during their last
//    turn, exile target nonland permanent that player controls." --
row('O-Kagachi: d attacked a last turn: hitting d exiles d\'s nonland permanent; hitting e (who did not) exiles nothing', (H, a, d, e, L) => {
  H.put(a + ':O-Kagachi, Vengeful Kami'); H.put(d + ':Ornithopter'); H.put(e + ':Ornithopter'); H.put(d + ':Llanowar Elves');
  H.turn(d, { attack: [[d + ':Llanowar Elves', a]] }, { [a]: { blocks: [] } });
  H.turn(e, {});
  H.turn(a, { attack: [[a + ':O-Kagachi, Vengeful Kami', d]] }, { [d]: { blocks: [] } });
  const dn = H.G(d).bf.filter(o => !o.def.isLand).length;
  check(L + ': d lost one nonland permanent to exile', H.z(d, 'exile').some(x => /Ornithopter|Llanowar Elves/.test(x)), [H.z(d, 'exile'), H.bf(d)]);
  H.turn(d, {}); H.turn(e, {});
  const e0 = H.G(e).bf.length;
  H.turn(a, { attack: [[a + ':O-Kagachi, Vengeful Kami', e]] }, { [e]: { blocks: [] } });
  check(L + ': e (who did not attack a) keeps everything', H.z(e, 'exile').length === 0 && H.G(e).bf.length >= e0, [H.z(e, 'exile'), H.bf(e)]);
  noGap(H, L); void dn;
});
// -- Ever-Watching Threshold: "Whenever an opponent attacks, if they attacked you and/or a planeswalker you control, draw a card." --
row('Ever-Watching Threshold: d attacks a: a draws one; d attacks e: a draws none', (H, a, d, e, L) => {
  H.put(a + ':Ever-Watching Threshold'); H.put(d + ':Hill Giant');
  const h0 = H.z(a, 'hand').length;
  H.turn(d, { attack: [[d + ':Hill Giant', a]] }, { [a]: { blocks: [] } });
  check(L + ': a drew one', H.z(a, 'hand').length === h0 + 1, H.z(a, 'hand'));
  const h1 = H.z(a, 'hand').length;
  H.turn(d, { attack: [[d + ':Hill Giant', e]] }, { [e]: { blocks: [] } });
  check(L + ': a drew none when e was attacked', H.z(a, 'hand').length === h1, H.z(a, 'hand'));
  noGap(H, L);
});
// -- Koll, the Forgemaster: "Whenever another nontoken creature you control dies, if it was enchanted or equipped, return it to its
//    owner's hand." --
row('Koll: the equipped Hill Giant dies: back to hand; the bare Llanowar Elves dies: stays in the graveyard', (H, a, d, e, L) => {
  H.put(a + ':Koll, the Forgemaster'); H.put(a + ':Hill Giant'); H.put(a + ':Llanowar Elves'); H.put(a + ':Bonesplitter');
  const g = H.G(a); g.phase = 'main1';
  check(L + ': equipped', H.activate(a + ':Bonesplitter', 0, { aim: a + ':Hill Giant' }) === true && g.bf.find(o => o.def.name === 'Bonesplitter').attachedTo === g.bf.find(o => o.def.name === 'Hill Giant'));
  g.move(g.bf.find(o => o.def.name === 'Hill Giant'), 'graveyard'); H.settle();
  check(L + ': Hill Giant returned to hand', H.z(a, 'hand').includes('Hill Giant') && !H.z(a, 'graveyard').includes('Hill Giant'), [H.z(a, 'hand'), H.z(a, 'graveyard')]);
  g.move(g.bf.find(o => o.def.name === 'Llanowar Elves'), 'graveyard'); H.settle();
  check(L + ': Llanowar Elves stays in the graveyard', H.z(a, 'graveyard').includes('Llanowar Elves') && !H.z(a, 'hand').includes('Llanowar Elves'), [H.z(a, 'hand'), H.z(a, 'graveyard')]);
  noGap(H, L);
});
// -- Keen-Eyed Curator (3/3): "As long as there are four or more card types among cards exiled with this creature, it gets +4/+4 and
//    has trample. {1}: Exile target card from a graveyard." --
row('Keen-Eyed Curator: three card types exiled: 3/3; the fourth (land): 7/7 trample; d\'s Curator stays 3/3', (H, a, d, e, L) => {
  H.put(a + ':Keen-Eyed Curator'); H.put(d + ':Keen-Eyed Curator'); const g = H.G(a); g.phase = 'main1';
  for (const nm of ['Hill Giant', 'Lightning Bolt', 'Bonesplitter', 'Forest']) H.put(d + ':' + nm, 'graveyard');
  for (const nm of ['Hill Giant', 'Lightning Bolt', 'Bonesplitter']) { const o = H.G(d).you.graveyard.find(x => x.def.name === nm); H.activate(a + ':Keen-Eyed Curator', 0, { aim: o, pool: ['C'] }); }
  check(L + ': three exiled', ['Hill Giant', 'Lightning Bolt', 'Bonesplitter'].every(x => H.z(d, 'exile').includes(x)), H.z(d, 'exile'));
  check(L + ': still 3/3, no trample', H.pt(a + ':Keen-Eyed Curator') === '3/3' && !H.kws(a + ':Keen-Eyed Curator').includes('trample'), [H.pt(a + ':Keen-Eyed Curator'), H.kws(a + ':Keen-Eyed Curator')]);
  H.activate(a + ':Keen-Eyed Curator', 0, { aim: H.G(d).you.graveyard.find(x => x.def.name === 'Forest'), pool: ['C'] });
  check(L + ': 7/7 with trample', H.pt(a + ':Keen-Eyed Curator') === '7/7' && H.kws(a + ':Keen-Eyed Curator').includes('trample'), [H.pt(a + ':Keen-Eyed Curator'), H.kws(a + ':Keen-Eyed Curator')]);
  check(L + ': d\'s Curator 3/3', H.pt(d + ':Keen-Eyed Curator') === '3/3', H.pt(d + ':Keen-Eyed Curator'));
  noGap(H, L);
});
// -- Planar Chaos: "Whenever a player casts a spell, that player flips a coin. If they lose the flip, counter that spell." --
row('Planar Chaos: d casts Lightning Bolt at e and loses the flip (d\'s coin): countered; wins: e takes 3', (H, a, d, e, L) => {
  H.put(a + ':Planar Chaos'); const g = H.G(a), dg = H.G(d);
  const ar = g.rng; let aFlips = 0; g.rng = () => { aFlips++; return ar.call(g); };
  dg.rng = () => 0.99;
  const l0 = H.G(e).you.life;
  H.cast(d + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': countered: e still at ' + l0, H.G(e).you.life === l0, H.life());
  check(L + ': Bolt in d\'s graveyard', H.z(d, 'graveyard').includes('Lightning Bolt'), H.z(d, 'graveyard'));
  check(L + ': a flipped nothing', aFlips === 0, aFlips);
  dg.rng = () => 0;
  H.put(d + ':Lightning Bolt', 'hand'); H.cast(d + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': won: e lost 3', H.G(e).you.life === l0 - 3, H.life());
  noGap(H, L);
});
// -- Shredder's Technique: "Destroy target creature or enchantment. If an enchantment was destroyed this way, you lose 2 life." --
row('Shredder\'s Technique: destroying d\'s enchantment: a loses 2; destroying d\'s creature: no life lost', (H, a, d, e, L) => {
  H.put(d + ':Planar Chaos'); H.put(d + ':Hill Giant'); const g = H.G(a);
  g.rng = () => 0;   // a wins Planar Chaos's flips
  const l0 = g.you.life;
  H.cast(a + ':Shredder\'s Technique', { aim: d + ':Hill Giant' });
  check(L + ': Hill Giant destroyed', H.z(d, 'graveyard').includes('Hill Giant'), H.bf(d));
  check(L + ': no life lost', g.you.life === l0, H.life());
  H.put(a + ':Shredder\'s Technique', 'hand');
  H.cast(a + ':Shredder\'s Technique', { aim: d + ':Planar Chaos' });
  check(L + ': Planar Chaos destroyed', H.z(d, 'graveyard').includes('Planar Chaos'), H.bf(d));
  check(L + ': a lost 2', g.you.life === l0 - 2, H.life());
  check(L + ': d and e lost nothing', H.G(d).you.life === 40 && H.G(e).you.life === 40, H.life());
  noGap(H, L);
});
// -- Colfenor's Urn: "Whenever a creature with toughness 4 or greater is put into your graveyard from the battlefield, you may exile
//    it. At the beginning of the end step, if three or more cards have been exiled with this artifact, sacrifice it. If you do,
//    return those cards to the battlefield under their owner's control." --
row('Colfenor\'s Urn: two exiled: stays at end step; the third: sacrificed, all three return', (H, a, d, e, L) => {
  H.put(a + ':Colfenor\'s Urn'); const g = H.G(a);
  for (const nm of ['Craw Wurm', 'Siege Mastodon', 'Colossal Dreadmaw', 'Hill Giant']) H.put(a + ':' + nm);
  const die = nm => { g.move(g.bf.find(o => o.def.name === nm), 'graveyard'); H.settle(); };
  die('Craw Wurm'); die('Siege Mastodon'); die('Hill Giant');
  check(L + ': Craw Wurm and Siege Mastodon exiled, Hill Giant (toughness 3) not', H.z(a, 'exile').includes('Craw Wurm') && H.z(a, 'exile').includes('Siege Mastodon') && H.z(a, 'graveyard').includes('Hill Giant'), [H.z(a, 'exile'), H.z(a, 'graveyard')]);
  H.turn(d, {});
  check(L + ': two exiled: the Urn stays', H.bf(a).some(x => /Colfenor/.test(x)), H.bf(a));
  die('Colossal Dreadmaw');
  H.turn(d, {});
  check(L + ': the Urn sacrificed', !H.bf(a).some(x => /Colfenor/.test(x)) && H.z(a, 'graveyard').includes('Colfenor\'s Urn'), H.bf(a));
  check(L + ': all three back on a\'s battlefield', ['Craw Wurm', 'Siege Mastodon', 'Colossal Dreadmaw'].every(x => H.bf(a).some(y => y.startsWith(x))), H.bf(a));
  check(L + ': none left in exile', !H.z(a, 'exile').length, H.z(a, 'exile'));
  noGap(H, L);
});
// -- Anax, Hardened in the Forge: "Whenever Anax or another nontoken creature you control dies, create a 1/1 red Satyr creature token
//    with "This token can't block." If the creature had power 4 or greater, create two of those tokens instead." --
row('Anax: Hill Giant (3) dies: one Satyr; Craw Wurm (6) dies: two more (not three); d\'s Craw Wurm dying: none', (H, a, d, e, L) => {
  H.put(a + ':Anax, Hardened in the Forge'); H.put(a + ':Hill Giant'); H.put(a + ':Craw Wurm'); H.put(d + ':Craw Wurm'); const g = H.G(a);
  const sat = () => g.bf.filter(o => o.isToken).length;
  g.move(g.bf.find(o => o.def.name === 'Hill Giant'), 'graveyard'); H.settle();
  check(L + ': one Satyr', sat() === 1, H.bf(a));
  g.move(g.bf.find(o => o.def.name === 'Craw Wurm'), 'graveyard'); H.settle();
  check(L + ': three Satyrs in all', sat() === 3, H.bf(a));
  const dg = H.G(d); dg.move(dg.bf.find(o => o.def.name === 'Craw Wurm'), 'graveyard'); H.settle();
  check(L + ': d\'s creature makes none', sat() === 3 && !dg.bf.some(o => o.isToken), [H.bf(a), H.bf(d)]);
  noGap(H, L);
});
// -- Strength-Testing Hammer: "Whenever equipped creature attacks, roll a six-sided die. That creature gets +X/+0 until end of turn,
//    where X is the result. Then if it has the greatest power or is tied for greatest power among creatures on the battlefield,
//    draw a card." Equip {3} --
row('Strength-Testing Hammer: Llanowar Elves rolls 1 (2 power) vs d\'s Dreadmaw (6): no card; Craw Wurm rolls 1 (7): a card', (H, a, d, e, L) => {
  H.put(a + ':Strength-Testing Hammer'); H.put(a + ':Llanowar Elves'); H.put(a + ':Craw Wurm'); H.put(d + ':Colossal Dreadmaw'); const g = H.G(a);
  g.rng = () => 0; g.phase = 'main1';
  check(L + ': equipped to Elves', H.activate(a + ':Strength-Testing Hammer', 0, { aim: a + ':Llanowar Elves', pool: ['C', 'C', 'C'] }) === true);
  const h0 = H.z(a, 'hand').length;
  H.turn(a, { attack: [[a + ':Llanowar Elves', d]] }, { [d]: { blocks: [] } });
  check(L + ': no card for the Elves (drew only the turn\'s card)', H.z(a, 'hand').length === h0 + 1, H.z(a, 'hand'));
  const h1 = H.z(a, 'hand').length;
  H.turn(a, { main1: () => { H.activate(a + ':Strength-Testing Hammer', 0, { aim: a + ':Craw Wurm', pool: ['C', 'C', 'C'], keepTurn: true }); }, attack: [[a + ':Craw Wurm', d]] }, { [d]: { blocks: [] } });
  check(L + ': a card for Craw Wurm (and the turn\'s card)', H.z(a, 'hand').length === h1 + 2, H.z(a, 'hand'));
  noGap(H, L);
});
// -- Anowon, the Ruin Thief (2/4 Rogue): "Whenever one or more Rogues you control deal combat damage to a player, that player mills
//    a card for each 1 damage dealt to them. If the player mills at least one creature card this way, you draw a card." --
row('Anowon: d mills Hill Giant and Bolt: a draws one; next time Bolt and Counterspell: no card', (H, a, d, e, L) => {
  H.put(a + ':Anowon, the Ruin Thief');
  const h0 = H.z(a, 'hand').length;
  H.turn(a, { main1: () => stack(H, d, ['Hill Giant', 'Lightning Bolt']), attack: [[a + ':Anowon, the Ruin Thief', d]] }, { [d]: { blocks: [] } });
  check(L + ': d milled Hill Giant and Lightning Bolt', ['Hill Giant', 'Lightning Bolt'].every(x => H.z(d, 'graveyard').includes(x)), H.z(d, 'graveyard'));
  check(L + ': a drew one (plus the turn\'s card)', H.z(a, 'hand').length === h0 + 2, H.z(a, 'hand'));
  check(L + ': e milled nothing', H.z(e, 'graveyard').length === 0, H.z(e, 'graveyard'));
  const h1 = H.z(a, 'hand').length;
  H.turn(a, { main1: () => stack(H, d, ['Counterspell', 'Giant Growth']), attack: [[a + ':Anowon, the Ruin Thief', d]] }, { [d]: { blocks: [] } });
  check(L + ': d milled two noncreature cards', ['Counterspell', 'Giant Growth'].every(x => H.z(d, 'graveyard').includes(x)), H.z(d, 'graveyard'));
  check(L + ': a drew only the turn\'s card', H.z(a, 'hand').length === h1 + 1, H.z(a, 'hand'));
  noGap(H, L);
});
// -- Atemsis, All-Seeing: "Whenever Atemsis deals damage to an opponent, you may reveal your hand. If cards with at least six
//    different mana values are revealed this way, that player loses the game." --
const handOf = (H, s, names) => { const g = H.G(s); for (const o of g.you.hand.splice(0)) { o.zone = 'library'; g.you.library.push(o); } for (const nm of names) { const o = H.find(s + ':' + nm, ['library', 'graveyard']); for (const z of ['library', 'graveyard']) { const i = g.you[z].indexOf(o); if (i >= 0) g.you[z].splice(i, 1); } g.you.hand.push(o); o.zone = 'hand'; } };
row('Atemsis: mana values 0-5 in hand: the opponent dealt damage (d) loses; e does not', (H, a, d, e, L) => {
  H.put(a + ':Atemsis, All-Seeing'); H.G(a).pilot.wantsOptional = () => 1;
  handOf(H, a, ['Ornithopter', 'Lightning Bolt', 'Counterspell', 'Yorvo, Lord of Garenbrig', 'Hill Giant', 'Siege Mastodon']); stack(H, a, ['Forest']);
  H.turn(a, { attack: [[a + ':Atemsis, All-Seeing', d]] }, { [d]: { blocks: [] } });
  check(L + ': d lost the game', !!H.G(d).eliminated || !!H.G(d).dead, [H.G(d).eliminated, H.life()]);
  check(L + ': e and a still in', !H.G(e).eliminated && !H.G(a).eliminated);
  noGap(H, L);
});
row('Atemsis: five mana values (no 5): nobody loses', (H, a, d, e, L) => {
  H.put(a + ':Atemsis, All-Seeing'); H.G(a).pilot.wantsOptional = () => 1;
  handOf(H, a, ['Ornithopter', 'Lightning Bolt', 'Counterspell', 'Yorvo, Lord of Garenbrig', 'Hill Giant', 'Llanowar Elves']); stack(H, a, ['Forest']);
  H.turn(a, { attack: [[a + ':Atemsis, All-Seeing', d]] }, { [d]: { blocks: [] } });
  check(L + ': d still in', !H.G(d).eliminated, H.life());
  noGap(H, L);
});
// -- Anchor to Reality: "As an additional cost to cast this spell, sacrifice an artifact or creature. Search your library for an
//    Equipment or Vehicle card, put that card onto the battlefield, then shuffle. If it has mana value less than the sacrificed
//    permanent's mana value, scry 2." --
row('Anchor to Reality: Craw Wurm (6) sacrificed, Bonesplitter (1) found: scry 2; Ornithopter (0) sacrificed: no scry', (H, a, d, e, L) => {
  H.put(a + ':Craw Wurm'); const g = H.G(a); H.put(a + ':Weatherlight Compleated', 'graveyard');   // (a crewless Vehicle: Game#audit's gap, not this row's)
  const n0 = H.log(/scry/i, 200).length;
  H.cast(a + ':Anchor to Reality');
  check(L + ': Craw Wurm sacrificed', H.z(a, 'graveyard').includes('Craw Wurm'), H.z(a, 'graveyard'));
  check(L + ': an Equipment or Vehicle put onto the battlefield', g.bf.some(o => /Bonesplitter|Strength-Testing Hammer|Skysovereign/.test(o.def.name)), H.bf(a));
  const put = g.bf.find(o => /Bonesplitter|Strength-Testing Hammer|Skysovereign/.test(o.def.name));
  check(L + ': scried (its mana value ' + (put && put.def.mv) + ' < 6)', H.log(/scry/i, 200).length > n0, H.log(/scry/i, 5));
  noGap(H, L);
});
row('Anchor to Reality: Ornithopter (0) sacrificed: nothing has lesser mana value: no scry', (H, a, d, e, L) => {
  H.put(a + ':Ornithopter'); const g = H.G(a); H.put(a + ':Weatherlight Compleated', 'graveyard');
  const n0 = H.log(/scry/i, 200).length;
  H.cast(a + ':Anchor to Reality');
  check(L + ': Ornithopter sacrificed', H.z(a, 'graveyard').includes('Ornithopter'), H.z(a, 'graveyard'));
  check(L + ': no scry', H.log(/scry/i, 200).length === n0, H.log(/scry/i, 5));
  noGap(H, L); void g;
});
// -- Tithe: "Search your library for a Plains card. If target opponent controls more lands than you, you may search your library
//    for an additional Plains card. Reveal those cards, put them into your hand, then shuffle." --
function rowP(label, fn) {   // decks with three Plains
  for (const a of S) { const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL.concat(['Plains x3']), op: ALL.concat(['Plains x3']), op2: ALL.concat(['Plains x3']) }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); } }
}
const plainsIn = (H, s) => H.z(s, 'hand').filter(x => x === 'Plains').length;
rowP('Tithe: the targeted opponent (d) has more lands: two Plains; with e (fewer lands) targeted: one', (H, a, d, e, L) => {
  H.put(d + ':Forest'); H.put(d + ':Island'); H.put(a + ':Swamp');
  H.G(a).pilot.wantsOptional = () => 1;
  const p0 = plainsIn(H, a);
  H.cast(a + ':Tithe', { aim: 'player:' + d });
  check(L + ': two Plains to hand', plainsIn(H, a) === p0 + 2, H.z(a, 'hand'));
  noGap(H, L);
});
rowP('Tithe: the targeted opponent (e) has no more lands than a: one Plains', (H, a, d, e, L) => {
  H.put(d + ':Forest'); H.put(d + ':Island'); H.put(a + ':Swamp');
  H.G(a).pilot.wantsOptional = () => 1;
  const p0 = plainsIn(H, a);
  H.cast(a + ':Tithe', { aim: 'player:' + e });
  check(L + ': one Plains to hand', plainsIn(H, a) === p0 + 1, H.z(a, 'hand'));
  noGap(H, L);
});
// -- Waltz of Rage: "Target creature you control deals damage equal to its power to each other creature. Until end of turn,
//    whenever a creature you control dies, exile the top card of your library. You may play it until the end of your next turn." --
row('Waltz of Rage: Craw Wurm deals 6: a\'s Elves and d\'s Giant die: one card exiled for a (Elves); none next turn', (H, a, d, e, L) => {
  H.put(a + ':Craw Wurm'); H.put(a + ':Llanowar Elves'); H.put(d + ':Hill Giant'); const g = H.G(a);
  H.t.active = g;   // a's turn (H.cast makes a active only while it casts)
  stack(H, a, ['Counterspell', 'Giant Growth']);
  const x0 = H.z(a, 'exile').length;
  H.cast(a + ':Waltz of Rage', { aim: a + ':Craw Wurm' });
  check(L + ': Elves and Hill Giant died; Craw Wurm lives', H.z(a, 'graveyard').includes('Llanowar Elves') && H.z(d, 'graveyard').includes('Hill Giant') && H.bf(a).some(x => /Craw Wurm/.test(x)), [H.bf(a), H.z(d, 'graveyard')]);
  check(L + ': one card exiled (Counterspell)', H.z(a, 'exile').length === x0 + 1 && H.z(a, 'exile').includes('Counterspell'), H.z(a, 'exile'));
  check(L + ': d exiled nothing', !H.z(d, 'exile').length, H.z(d, 'exile'));
  g.move(g.bf.find(o => o.def.name === 'Craw Wurm'), 'graveyard'); H.settle();
  check(L + ': Craw Wurm dying this turn: a second card (Giant Growth)', H.z(a, 'exile').includes('Giant Growth'), H.z(a, 'exile'));
  H.turn(d, {});
  H.put(a + ':Hill Giant'); const n1 = H.z(a, 'exile').length;
  g.move(g.bf.find(o => o.def.name === 'Hill Giant'), 'graveyard'); H.settle();
  check(L + ': next turn: no more', H.z(a, 'exile').length === n1, H.z(a, 'exile'));
  noGap(H, L);
});
// -- Nicol Bolas, God-Pharaoh +2: "Target opponent exiles cards from the top of their library until they exile a nonland card. Until
//    end of turn, you may cast that card without paying its mana cost." --
row('Nicol Bolas +2: d exiles Forest, Island, Hill Giant (stops at the nonland); e untouched; a may cast the Giant', (H, a, d, e, L) => {
  H.put(a + ':Nicol Bolas, God-Pharaoh'); const g = H.G(a); g.phase = 'main1'; H.t.active = g;
  stack(H, d, ['Forest', 'Island', 'Hill Giant', 'Lightning Bolt']);
  H.activate(a + ':Nicol Bolas, God-Pharaoh', 0, { loyalty: true, aim: 'player:' + d });
  check(L + ': d exiled Forest, Island, Hill Giant', ['Forest', 'Island', 'Hill Giant'].every(x => H.z(d, 'exile').includes(x)) && !H.z(d, 'exile').includes('Lightning Bolt'), H.z(d, 'exile'));
  check(L + ': Lightning Bolt still on top of d\'s library', H.G(d).you.library[0] && H.G(d).you.library[0].def.name === 'Lightning Bolt');
  check(L + ': e exiled nothing', !H.z(e, 'exile').length, H.z(e, 'exile'));
  const sb = g.you.exile.find(o => o.def.name === 'Hill Giant');
  check(L + ': a holds a cast permission for Hill Giant', !!sb, H.z(a, 'exile'));
  noGap(H, L);
});
// -- Weatherlight Compleated: "Whenever a creature you control dies, put a phyresis counter on Weatherlight Compleated. Then draw a
//    card if it has seven or more phyresis counters on it. If it doesn't, scry 1." --
row('Weatherlight Compleated: first counter: scry 1, no card; the seventh: a card, no scry; d\'s creature dying: nothing', (H, a, d, e, L) => {
  H.put(a + ':Weatherlight Compleated'); H.put(a + ':Hill Giant'); H.put(a + ':Llanowar Elves'); H.put(d + ':Craw Wurm'); const g = H.G(a);
  const wc = g.bf.find(o => o.def.name === 'Weatherlight Compleated');
  const h0 = H.z(a, 'hand').length, s0 = H.log(/scry/i, 300).length;
  g.move(g.bf.find(o => o.def.name === 'Hill Giant'), 'graveyard'); H.settle();
  check(L + ': one counter', (wc.counters || {}).phyresis === 1, wc.counters);
  check(L + ': no card', H.z(a, 'hand').length === h0, H.z(a, 'hand'));
  check(L + ': scried', H.log(/scry/i, 300).length > s0, H.log(/scry/i, 3));
  wc.counters.phyresis = 6; const s1 = H.log(/scry/i, 300).length;
  g.move(g.bf.find(o => o.def.name === 'Llanowar Elves'), 'graveyard'); H.settle();
  check(L + ': seven counters', wc.counters.phyresis === 7, wc.counters);
  check(L + ': a card', H.z(a, 'hand').length === h0 + 1, H.z(a, 'hand'));
  check(L + ': no scry', H.log(/scry/i, 300).length === s1, H.log(/scry/i, 3));
  const dg = H.G(d); dg.move(dg.bf.find(o => o.def.name === 'Craw Wurm'), 'graveyard'); H.settle();
  check(L + ': d\'s creature: no counter', wc.counters.phyresis === 7, wc.counters);
  // (Game#audit calls a Vehicle with no crew ability a gap: Weatherlight stays unverified for that, see tools/t211/left.txt)
  check(L + ': no gap but the crewless-Vehicle audit', H.skips().filter(x => !/vehicle with no readable crew cost/.test(x)).length === 0, H.skips());
});
// -- Decode Transmissions: "You draw two cards and lose 2 life. Void — If a nonland permanent left the battlefield this turn or a
//    spell was warped this turn, instead you draw two cards and each opponent loses 2 life." --
row('Decode Transmissions: no void: a draws 2, loses 2; void (d\'s Ornithopter left): a draws 2, d and e lose 2, a none', (H, a, d, e, L) => {
  const g = H.G(a); H.t.active = g; H.put(d + ':Ornithopter');
  const h0 = H.z(a, 'hand').length, l0 = [g.you.life, H.G(d).you.life, H.G(e).you.life];
  H.cast(a + ':Decode Transmissions');
  check(L + ': drew 2', H.z(a, 'hand').length === h0 + 2, H.z(a, 'hand'));
  check(L + ': a lost 2, d and e none', g.you.life === l0[0] - 2 && H.G(d).you.life === l0[1] && H.G(e).you.life === l0[2], H.life());
  const dg = H.G(d); dg.move(dg.bf.find(o => o.def.name === 'Ornithopter'), 'graveyard'); H.settle();
  H.put(a + ':Decode Transmissions', 'hand'); const h1 = H.z(a, 'hand').length;
  H.cast(a + ':Decode Transmissions');
  check(L + ': void: drew 2', H.z(a, 'hand').length === h1 + 1, H.z(a, 'hand'));
  check(L + ': void: a lost nothing more, d and e lost 2', g.you.life === l0[0] - 2 && H.G(d).you.life === l0[1] - 2 && H.G(e).you.life === l0[2] - 2, H.life());
  noGap(H, L);
});

console.log(`sim-part-t211: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
