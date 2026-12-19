#!/usr/bin/env node
'use strict';
// Part test T257 (T252's flagged class: play permissions over cards no earlier effect of the ability named), each a general rule
// in read/play_from_zone.js exiledWithRead, played by effects.js:
//  (a) "[Until end of turn, ]you may play cards you own / a card exiled with <this>", "… a <type> spell from among cards exiled
//      with <this> …" with a duration: a permission for the turn on the cards exiled with the source (Kayla's Music Box: own cards
//      only; Raphael, Lobelia: one of them; Idol of Endurance: one creature spell, free); "Choose a card exiled with <this>. You
//      may play that card this turn." (Muse Vessel): one, chosen as it resolves; "you may cast a card exiled with <this> without
//      paying its mana cost" (Krang & Shredder): now, free.
//  (b) "… a [<type>] spell from among cards [you own] in exile with <kind> counters on them …" (Goliath Daydreamer, Tasha, The
//      Dragon-Kami Reborn): now, free, from the cards with that counter (only this player's own for "you own").
//  (c) "the exiled card" / "one of them" / "choose one of them at random" in an ability that named nothing before, on a card whose
//      exiles are linked to it (Smirking Spelljacker, Smuggler's Buggy, Evercoat Ursine: a land is played; River Song's Diary).
//  (d) Cosmium Catalyst: the cards its craft exiled (craftedWith), one at random. (e) Ashiok's −7: face-up cards opponents own.
//  The T252 detector (lastPoolGaps) no longer flags these, nor Quintorius, Loremaster since e2 batch 27 read its put-on-the-bottom rider.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const E = require('../engine2/sim/effects');
const L = require('./playtest-card-lock.js');
const cards = require(path.join(__dirname, 'fixtures/parts/t257-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Forest']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L0) => check(L0 + ': no gap recorded', H.skips().length === 0, H.skips());
// cards moved to their owner's exile as exiled with src (and counters)
const exWith = (H, s, names, src, ctr) => names.map(n => { const o = H.find(s + ':' + n, ['library', 'hand', 'graveyard', 'exile']); H.G(s).move(o, 'exile'); if (src) o.exiledWith = src; if (ctr) o.counters = Object.assign({}, o.counters, { [ctr]: 1 }); return o; });
const abil = (def, re) => [].concat(def.abilities || [], (def.backDef && def.backDef.abilities) || []).find(a => re.test(String(a.text || '')));
const run = (H, g, src, ab, effs) => { H.t.active = g; g.phase = 'main1'; const r = E.run(g, effs || ab.effects, { src, ctrl: g, rec: { a: ab }, abilityText: ab.text, trigger: ab.kind === 'triggered' }); H.settle(); return r; };
const exOf = (H, s, n) => H.G(s).you.exile.find(o => o.def.name === n);
const castEx = (H, g, o) => { const info = g.castable(o, 'exile'); if (!info) return false; g.cast(o, info); H.settle(); return true; };
const fill = g => { for (const m of 'WUBRG'.split('').flatMap(c => Array(4).fill(c)).concat(['C', 'C', 'C'])) g.you.pool.push(m); };

row("Kayla's Music Box: {W},{T} exiles the top card face down with it; {T}: this turn, play own cards exiled with it, lands too", (H, a, d, e, L0) => {
  const g = H.G(a), box = H.put(a + ":Kayla's Music Box");
  const top = H.find(a + ':Hill Giant'); g.move(top, 'library'); g.you.library.splice(g.you.library.indexOf(top), 1); g.you.library.unshift(top);
  H.activate(a + ":Kayla's Music Box", 0, { pool: ['W'] });
  check(L0 + ': Hill Giant exiled face down with the box', top.zone === 'exile' && top.exiledWith === box && top.exiledFaceDown, [top.zone, !!top.exiledWith, top.exiledFaceDown]);
  exWith(H, a, ['Forest'], box); const theirs = exWith(H, d, ['Divination'], box)[0];
  box.tapped = false; H.activate(a + ":Kayla's Music Box", 1); H.t.active = g; g.phase = 'main1';
  check(L0 + ': Hill Giant and the Forest are playable from exile', g.exilePlayable(top) && g.exilePlayable(exOf(H, a, 'Forest')), [g.exilePlayable(top), g.exilePlayable(exOf(H, a, 'Forest'))]);
  check(L0 + ": " + d + "'s Divination exiled with it is not (cards you own)", theirs.zone === 'exile' && !H.G(a).you.exile.includes(theirs) && !g.you.exile.some(o => o.def.name === 'Divination' && g.exilePlayable(o)), H.z(a, 'exile'));
  fill(g); check(L0 + ': Hill Giant cast from exile for its cost', castEx(H, g, top) && H.bf(a).includes('Hill Giant'), H.bf(a)); g.you.pool.length = 0;
  noGap(H, L0);
});
row('Raphael: attacking, play one card exiled with him this turn; playing one ends the rest', (H, a, d, e, L0) => {
  const g = H.G(a), r = H.put(a + ':Raphael, Most Attitude'); exWith(H, a, ['Hill Giant', 'Divination'], r);
  run(H, g, r, abil(r.def, /^Whenever Raphael attacks/));
  check(L0 + ': both playable', g.exilePlayable(exOf(H, a, 'Hill Giant')) && g.exilePlayable(exOf(H, a, 'Divination')), null);
  fill(g); castEx(H, g, exOf(H, a, 'Divination')); g.you.pool.length = 0;
  check(L0 + ': Divination cast; Hill Giant no longer playable (one card)', H.z(a, 'graveyard').includes('Divination') && !g.exilePlayable(exOf(H, a, 'Hill Giant')), H.z(a, 'graveyard'));
  noGap(H, L0);
});
row("Lobelia: enters, exiles each opponent's top card face down with her; mode one: play one of them this turn free", (H, a, d, e, L0) => {
  const g = H.G(a), lo = H.put(a + ':Lobelia, Defender of Bag End');
  const etb = abil(lo.def, /^When Lobelia enters/); run(H, g, lo, etb);
  const got = [d, e].map(s => H.G(s).you.exile.find(o => o.exiledWith === lo));
  check(L0 + ': one card of each opponent exiled with Lobelia', got.every(Boolean), [H.z(d, 'exile'), H.z(e, 'exile')]);
  for (const s of [d, e]) for (const o of H.G(s).you.exile) o.exiledWith = null;
  const gi = exWith(H, d, ['Hill Giant'], lo)[0];
  const ab = abil(lo.def, /Sacrifice an artifact: Choose one/), modal = ab.effects.find(x => x.op === 'modal' || (x.modes && x.modes.options));
  const opt = [].concat(modal.modes.options[0]);
  run(H, g, lo, ab, opt);
  const st = g.you.exile.find(o => o.def.name === 'Hill Giant');
  check(L0 + ": " + d + "'s Hill Giant playable by " + a + ', free', !!st && g.exilePlayable(st) && st.playFree, H.z(a, 'exile'));
  check(L0 + ': cast for nothing onto ' + a + "'s battlefield", !!st && castEx(H, g, st) && H.bf(a).includes('Hill Giant') && gi.zone !== 'exile', H.bf(a));
  noGap(H, L0);
});
row('Idol of Endurance: enters, exiles creature cards mana value 3 or less from the graveyard; activated: one of them this turn, free', (H, a, d, e, L0) => {
  const g = H.G(a); for (const n of ['Dauthi Voidwalker', 'Hill Giant', 'Divination']) g.move(H.find(a + ':' + n), 'graveyard');
  const idol = H.put(a + ':Idol of Endurance'); run(H, g, idol, abil(idol.def, /^When this artifact enters/));
  check(L0 + ': Dauthi Voidwalker exiled with the Idol; Hill Giant (4) and Divination stay', exOf(H, a, 'Dauthi Voidwalker') && exOf(H, a, 'Dauthi Voidwalker').exiledWith === idol && H.z(a, 'graveyard').includes('Hill Giant') && H.z(a, 'graveyard').includes('Divination'), [H.z(a, 'exile'), H.z(a, 'graveyard')]);
  run(H, g, idol, abil(idol.def, /Until end of turn, you may cast a creature spell/));
  const b = exOf(H, a, 'Dauthi Voidwalker');
  check(L0 + ': Dauthi Voidwalker castable, free', g.exilePlayable(b) && b.playFree, null);
  check(L0 + ': cast for nothing', castEx(H, g, b) && H.bf(a).includes('Dauthi Voidwalker'), H.bf(a));
  noGap(H, L0);
});
row('Muse Vessel: {1}: choose one card exiled with it; that card only may be played this turn', (H, a, d, e, L0) => {
  const g = H.G(a), mv = H.put(a + ':Muse Vessel'); exWith(H, d, ['Hill Giant', 'Opt'], mv);
  run(H, g, mv, abil(mv.def, /^\{1\}: Choose a card exiled/));
  const pl = g.you.exile.filter(o => g.exilePlayable(o)).map(o => o.def.name);
  check(L0 + ': exactly one of them playable (the bigger: Hill Giant)', pl.length === 1 && pl[0] === 'Hill Giant', pl);
  noGap(H, L0);
});
row('Krang & Shredder: end step, cast a card exiled with it free', (H, a, d, e, L0) => {
  const g = H.G(a), k = H.put(a + ':Krang & Shredder'); exWith(H, d, ['Hill Giant'], k); exWith(H, e, ['Forest'], k);
  const ab = abil(k.def, /^Disappear/); run(H, g, k, ab, ab.effects.filter(x => x.op === 'play_from_zone'));
  check(L0 + ": " + d + "'s Hill Giant cast onto " + a + "'s battlefield", H.bf(a).includes('Hill Giant') && !H.z(d, 'exile').includes('Hill Giant'), [H.bf(a), H.z(d, 'exile')]);
  check(L0 + ': the Forest stays exiled (cast: not a land)', H.z(e, 'exile').includes('Forest'), H.z(e, 'exile'));
  noGap(H, L0);
});
row('Goliath Daydreamer: attacking, cast one own exiled card with a dream counter free; another player\'s dream card is not', (H, a, d, e, L0) => {
  const g = H.G(a), gd = H.put(a + ':Goliath Daydreamer'); exWith(H, a, ['Divination'], null, 'dream'); exWith(H, d, ['Hill Giant'], null, 'dream'); exWith(H, a, ['Opt']);
  const hand0 = g.you.hand.length; run(H, g, gd, abil(gd.def, /^Whenever this creature attacks/));
  check(L0 + ': Divination cast (two cards drawn)', H.z(a, 'graveyard').includes('Divination') && g.you.hand.length === hand0 + 2, [H.z(a, 'graveyard'), g.you.hand.length - hand0]);
  check(L0 + ": Opt (no counter) and " + d + "'s Hill Giant stay", H.z(a, 'exile').includes('Opt') && H.z(d, 'exile').includes('Hill Giant') && !H.bf(a).includes('Hill Giant'), [H.z(a, 'exile'), H.z(d, 'exile')]);
  noGap(H, L0);
});
row("Tasha, the Witch Queen: −3: cast one spell from among cards in exile with page counters (an opponent's) free", (H, a, d, e, L0) => {
  const g = H.G(a), ta = H.put(a + ':Tasha, the Witch Queen'); exWith(H, d, ['Hill Giant'], null, 'page'); exWith(H, e, ['Divination']);
  run(H, g, ta, abil(ta.def, /^−3:/));
  check(L0 + ": " + d + "'s Hill Giant (page) cast onto " + a + "'s battlefield", H.bf(a).includes('Hill Giant'), H.bf(a));
  check(L0 + ": " + e + "'s Divination (no counter) stays", H.z(e, 'exile').includes('Divination'), H.z(e, 'exile'));
  noGap(H, L0);
});
row("The Dragon-Kami Reborn's back face: a creature spell from among own cards with hatching counters, free", (H, a, d, e, L0) => {
  const g = H.G(a), dk = H.put(a + ":The Dragon-Kami Reborn // Dragon-Kami's Egg"); exWith(H, a, ['Hill Giant', 'Divination'], null, 'hatching');
  run(H, g, dk, abil(dk.def, /^Whenever this creature or a Dragon you control dies/));
  check(L0 + ': Hill Giant cast; Divination (not a creature) stays', H.bf(a).includes('Hill Giant') && H.z(a, 'exile').includes('Divination'), [H.bf(a), H.z(a, 'exile')]);
  noGap(H, L0);
});
row("River Song's Diary: upkeep, one of the cards exiled with it at random, cast free", (H, a, d, e, L0) => {
  const g = H.G(a), rs = H.put(a + ":River Song's Diary"); exWith(H, a, ['Hill Giant', 'Divination', 'Opt', 'Lightning Bolt'], rs);
  run(H, g, rs, abil(rs.def, /^At the beginning of your upkeep/));
  check(L0 + ': exactly one of the four left exile, cast', H.z(a, 'exile').filter(n => ['Hill Giant', 'Divination', 'Opt', 'Lightning Bolt'].includes(n)).length === 3, H.z(a, 'exile'));
  noGap(H, L0);
});
row('Smirking Spelljacker: its enters exile marks the spell; attacking, cast the exiled card free', (H, a, d, e, L0) => {
  const g = H.G(a), sj = H.put(a + ':Smirking Spelljacker'); exWith(H, d, ['Hill Giant'], sj);
  check(L0 + ': its exiles are linked (read/exile.js marks)', require('../engine2/sim/read/exile').cardFacts(sj.def).marks, null);
  run(H, g, sj, abil(sj.def, /^Whenever this creature attacks/));
  check(L0 + ": " + d + "'s Hill Giant cast onto " + a + "'s battlefield", H.bf(a).includes('Hill Giant'), H.bf(a));
  noGap(H, L0);
});
row("Smuggler's Buggy: combat damage, cast the hidden card free, then the Vehicle returns to hand", (H, a, d, e, L0) => {
  const g = H.G(a), sb = H.put(a + ":Smuggler's Buggy"); exWith(H, a, ['Divination'], sb); exWith(H, a, ['Opt']);
  run(H, g, sb, abil(sb.def, /^Whenever this Vehicle deals combat damage/));
  check(L0 + ': Divination cast; Opt (not exiled with it) stays', H.z(a, 'graveyard').includes('Divination') && H.z(a, 'exile').includes('Opt'), [H.z(a, 'graveyard'), H.z(a, 'exile')]);
  check(L0 + ': the Buggy returned to hand', H.z(a, 'hand').includes("Smuggler's Buggy"), H.bf(a));
  noGap(H, L0);
});
row('Evercoat Ursine: combat damage, play one card exiled with it free: a spell, or (none) a land as the land play', (H, a, d, e, L0) => {
  const g = H.G(a), u = H.put(a + ':Evercoat Ursine'); exWith(H, a, ['Hill Giant', 'Forest'], u);
  const ab = abil(u.def, /^Whenever this creature deals combat damage/);
  run(H, g, u, ab);
  check(L0 + ': Hill Giant cast; the Forest stays', H.bf(a).includes('Hill Giant') && H.z(a, 'exile').includes('Forest'), [H.bf(a), H.z(a, 'exile')]);
  g.you.landsPlayed = 0; run(H, g, u, ab);
  check(L0 + ': next time only the Forest: played as the land play', H.bf(a).includes('Forest') && g.you.landsPlayed === 1, [H.bf(a), g.you.landsPlayed]);
  noGap(H, L0);
});
row('Cosmium Catalyst: one card its craft exiled, at random, cast free', (H, a, d, e, L0) => {
  const g = H.G(a), cc = H.put(a + ':Ore-Rich Stalactite // Cosmium Catalyst'); const mats = exWith(H, a, ['Divination']); exWith(H, a, ['Opt']);
  cc.craftedWith = mats;
  const ab = abil(cc.def, /^\{1\}\{R\}, \{T\}: Choose an exiled card used to craft/); run(H, g, cc, ab);
  check(L0 + ': Divination (a material) cast; Opt stays', H.z(a, 'graveyard').includes('Divination') && H.z(a, 'exile').includes('Opt'), [H.z(a, 'graveyard'), H.z(a, 'exile')]);
  noGap(H, L0);
});
row("Ashiok, Nightmare Muse: −7: up to three spells from face-up cards opponents own in exile, free; face-down and own stay", (H, a, d, e, L0) => {
  const g = H.G(a), as = H.put(a + ':Ashiok, Nightmare Muse'); exWith(H, d, ['Hill Giant', 'Divination']); exWith(H, e, ['Dauthi Voidwalker', 'Opt']); exWith(H, a, ['Lightning Bolt']);
  H.G(e).you.exile.find(o => o.def.name === 'Opt').exiledFaceDown = true;
  run(H, g, as, abil(as.def, /^−7:/));
  check(L0 + ': Hill Giant and Dauthi Voidwalker on ' + a + "'s battlefield, Divination cast (three)", H.bf(a).includes('Hill Giant') && H.bf(a).includes('Dauthi Voidwalker') && !H.z(d, 'exile').includes('Divination'), [H.bf(a), H.z(d, 'exile')]);
  check(L0 + ": face-down Opt and " + a + "'s own Lightning Bolt stay", H.z(e, 'exile').includes('Opt') && H.z(a, 'exile').includes('Lightning Bolt'), [H.z(e, 'exile'), H.z(a, 'exile')]);
  noGap(H, L0);
});
row('the reading check: these are no longer flagged, Quintorius too (its put-on-the-bottom rider read: e2 batch 27)', (H, a, d, e, L0) => {
  const gap = n => L.useGaps(H.def(n)).some(x => x.part === 'words:play_from_zone' && /no earlier effect/.test(x.reason));
  for (const n of ["Kayla's Music Box", 'Raphael, Most Attitude', 'Lobelia, Defender of Bag End', 'Idol of Endurance', 'Muse Vessel', 'Krang & Shredder', 'Goliath Daydreamer', 'Tasha, the Witch Queen', "River Song's Diary", 'Smirking Spelljacker', "Smuggler's Buggy", 'Evercoat Ursine', 'Ashiok, Nightmare Muse'])
    check(L0 + ': ' + n + ' not flagged', !gap(n), null);
  check(L0 + ': Quintorius, Loremaster not flagged', !gap('Quintorius, Loremaster'), null);
});

console.log(`sim-part-t257: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
