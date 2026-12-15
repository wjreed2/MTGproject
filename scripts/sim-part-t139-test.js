#!/usr/bin/env node
'use strict';
// T139: cards whose only missing part was words:quantity, read by shape (three seats: me, op, op2; each row asserts which seat
// got the effect and that the others did not):
//   battery    "Add {W}, then add an additional {W} for each charge counter removed this way" (read/amount.js unwrap: 1 + N)
//   died       "<creature subtype> / creature that died this turn" filed as a count (read/amount.js turnTally from the filter)
//   fixedw     "1 life", "a card", "a tapped Powerstone token" as the data's number (read/amount.js moreFamily: that many)
//   players    "1 life for each player" (filter.js ownAmount: the players still in the game)
//   speed      "your speed" (filter.js ownAmount: Game#speed)
//   rest       discard "the rest" and gain_life "exchange life totals": the part handler counts (the lock's Q_OP_OWN)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t139-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, decks, body, opts) => {
  let H;
  try { H = mk(decks, Object.assign({ ai: true, cards }, opts || {})); body(H, (l, ok, d) => check(label + ': ' + l, ok, d)); const sk = H.skips().filter(x => !((opts && opts.allow) || []).some(a => x.includes(a))); check(label + ': no gaps', sk.length === 0, sk); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 4).join(' ')); }
};
const S = ['me', 'op', 'op2'];
const others = s => S.filter(x => x !== s);

// ---- battery: each seat taps its own Battery; only that seat's pool gets 1 + N ----
for (const [name, col] of [['White Mana Battery', 'W'], ['Blue Mana Battery', 'U'], ['Black Mana Battery', 'B'], ['Red Mana Battery', 'R'], ['Green Mana Battery', 'G']]) {
  for (const s of S) {
    row(`${name} on ${s} — remove 2 of 3 charge counters: 3 {${col}} (1 plus 2) in ${s}'s pool only`, { me: [name], op: [name], op2: [name] }, (H, c) => {
      const o = H.put(s + ':' + name); o.counters = { charge: 3 };
      const g = H.G(s); g.pilot.chooseCountersRemoved = () => 2;
      const rec = o.def.manaAbilities.find(r => /charge counter/i.test(r.a.text || ''));
      const was = H.t.active; H.t.active = g;
      const info = g.activatable(o, rec); c('activatable', !!info);
      if (!info) return;
      const before = g.you.pool.length; g.activate(o, rec, info); H.settle(); H.t.active = was;
      const made = g.you.pool.slice(before).map(u => String(u.c || u.colour || u));
      c(`3 ${col} made`, made.length === 3 && made.every(u => u.includes(col)), made);
      c('1 charge counter left', (o.counters.charge || 0) === 1, o.counters);
      for (const x of others(s)) c(x + ' pool empty', H.G(x).you.pool.length === 0, H.G(x).you.pool);
    }, { allow: ['mana ability with an extra cost (unused)'] });   // (Game#sources does not offer an "any number of counters" source to the auto-payer: the pre-existing note, Mage-Ring Network too)
  }
}
row('White Mana Battery — remove none: 1 {W}', { me: ['White Mana Battery'], op: [], op2: [] }, (H, c) => {
  const o = H.put('me:White Mana Battery'); o.counters = { charge: 2 };
  const g = H.G('me'); g.pilot.chooseCountersRemoved = () => 0;
  const rec = o.def.manaAbilities.find(r => /charge counter/i.test(r.a.text || ''));
  const info = g.activatable(o, rec); if (!info) return c('activatable', false);
  g.activate(o, rec, info); H.settle();
  c('1 W', g.you.pool.length === 1, g.you.pool); c('2 counters left', o.counters.charge === 2, o.counters);
}, { allow: ['mana ability with an extra cost (unused)'] });

// ---- died: Floating-Dream Zubera (Zubera that died this turn, any seat's); Death-Rattle Oni ({2} less per creature that died) ----
for (const s of S) {
  row(`Floating-Dream Zubera on ${s} — it and op's Zubera died this turn (a Hill Giant did too): ${s} draws 2, the others draw none`, { me: ['Floating-Dream Zubera', 'Hill Giant'], op: ['Floating-Dream Zubera', 'Hill Giant'], op2: ['Floating-Dream Zubera', 'Hill Giant'] }, (H, c) => {
    const o2 = others(s)[0];
    H.put(o2 + ':Hill Giant'); H.put(o2 + ':Floating-Dream Zubera'); H.put(s + ':Floating-Dream Zubera');
    const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length]));
    // the other seat's Zubera dies first (its own trigger draws 1 for its controller), then a Hill Giant, then this one
    H.G(o2).move(H.ref(o2 + ':Floating-Dream Zubera').o, 'graveyard'); H.settle();
    H.G(o2).move(H.ref(o2 + ':Hill Giant').o, 'graveyard'); H.settle();
    const mid = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length]));
    H.G(s).move(H.ref(s + ':Floating-Dream Zubera').o, 'graveyard'); H.settle();
    c(s + ' drew 2', H.G(s).you.hand.length - mid[s] === 2, [hand, mid, H.G(s).you.hand.length]);
    for (const x of others(s)) c(x + ' drew nothing more', H.G(x).you.hand.length === mid[x], [mid[x], H.G(x).you.hand.length]);
    c(o2 + "'s own Zubera drew 1 for " + o2, mid[o2] - hand[o2] === 1, [hand[o2], mid[o2]]);
  });
}
for (const s of S) {
  row(`Death-Rattle Oni on ${s} — two creatures died this turn (one each on two other seats): costs {2}{B} ({6}{B} less 4)`, { me: ['Death-Rattle Oni', 'Hill Giant'], op: ['Death-Rattle Oni', 'Hill Giant'], op2: ['Death-Rattle Oni', 'Hill Giant'] }, (H, c) => {
    const [a, b] = others(s);
    H.put(a + ':Hill Giant'); H.put(b + ':Hill Giant');
    const g = H.G(s), o = H.find(s + ':Death-Rattle Oni'); g.move(o, 'hand');
    const try2 = pool => { const was = H.t.active; H.t.active = g; for (const m of pool) g.you.pool.push(m); const ok = !!g.castable(o, 'hand'); g.you.pool.length = 0; H.t.active = was; return ok; };
    c('none died: {2}{B} is not enough', !try2(['B', 'C', 'C']));
    H.G(a).move(H.ref(a + ':Hill Giant').o, 'graveyard'); H.G(b).move(H.ref(b + ':Hill Giant').o, 'graveyard'); H.settle();
    c('two died: {2}{B} casts it', try2(['B', 'C', 'C']));
    c('two died: {1}{B} does not', !try2(['B', 'C']));
    for (const x of others(s)) { const og = H.G(x), oo = H.find(x + ':Death-Rattle Oni'); og.move(oo, 'hand'); const was = H.t.active; H.t.active = og; og.you.pool.push('B', 'C', 'C'); const ok = !!og.castable(oo, 'hand'); og.you.pool.length = 0; H.t.active = was; c(x + "'s Oni costs the same (every player's creatures count)", ok); }
  });
}

// ---- fixed words ----
for (const s of S) {
  row(`Exemplar of Strength on ${s} — attacks: a -1/-1 counter removed, ${s} gains 1 life, the others nothing`, { me: ['Exemplar of Strength'], op: ['Exemplar of Strength'], op2: ['Exemplar of Strength'] }, (H, c) => {
    const o = H.put(s + ':Exemplar of Strength'); o.counters = { '-1/-1': 2 }; H.G(s).dirty();
    const life = Object.fromEntries(S.map(x => [x, H.G(x).you.life]));
    const def = others(s)[0];
    H.turn(s, { attack: [[s + ':Exemplar of Strength', def]] });
    c('one counter removed', H.ctr(s + ':Exemplar of Strength', '-1/-1') === 1, H.ctr(s + ':Exemplar of Strength', '-1/-1'));
    c(s + ' gained 1', H.G(s).you.life === life[s] + 1, H.life());
    const pw = +String(H.pt(s + ':Exemplar of Strength')).split('/')[0];
    c(def + ' took its power (' + pw + ')', H.G(def).you.life === life[def] - pw, H.life());
    c(others(s)[1] + ' unchanged', H.G(others(s)[1]).you.life === life[others(s)[1]], H.life());
  });
}
for (const s of S) {
  row(`Bard's Company on ${s} — enters: recruit, ${s} discards a card and the others do not`, { me: ["Bard's Company", 'Hill Giant'], op: ["Bard's Company", 'Hill Giant'], op2: ["Bard's Company", 'Hill Giant'] }, (H, c) => {
    for (const x of S) H.G(x).move(H.find(x + ':Hill Giant'), 'hand');
    const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length])), gy = Object.fromEntries(S.map(x => [x, H.G(x).you.graveyard.length]));
    H.cast(s + ":Bard's Company");
    c(s + ' drew one and discarded one (hand size the same, one card more in the graveyard)', H.G(s).you.graveyard.length === gy[s] + 1 && H.G(s).you.hand.length === hand[s], [gy[s], H.z(s, 'graveyard'), hand[s], H.G(s).you.hand.length]);
    const nonland = H.G(s).you.graveyard.some(o => !o.def.isLand), sold = x => H.G(x).bf.filter(o => o.def.name === 'Human Soldier').length;
    c(s + (nonland ? ' discarded a nonland card: one Human Soldier' : ' discarded a land: no token'), sold(s) === (nonland ? 1 : 0), H.bf(s));
    for (const x of others(s)) c(x + ' untouched, no token', H.G(x).you.graveyard.length === gy[x] && H.G(x).you.hand.length === hand[x] && sold(x) === 0);
  });
}
for (const s of S) {
  row(`Gix's Caress on ${s} — the target opponent discards the nonland card ${s} chooses; ${s} gets one tapped Powerstone`, { me: ["Gix's Caress", 'Hill Giant'], op: ["Gix's Caress", 'Hill Giant'], op2: ["Gix's Caress", 'Hill Giant'] }, (H, c) => {
    const tgt = others(s)[0], oth = others(s)[1];
    for (const x of S) H.G(x).move(H.find(x + ':Hill Giant'), 'hand');
    H.cast(s + ":Gix's Caress", { aim: 'player:' + tgt });
    const ps = x => H.G(x).bf.filter(o => o.def.name === 'Powerstone');
    c(s + ' has one Powerstone, tapped', ps(s).length === 1 && ps(s)[0].tapped, H.bf(s));
    for (const x of others(s)) c(x + ' has no Powerstone', ps(x).length === 0);
    c(tgt + ' discarded the Hill Giant', H.z(tgt, 'graveyard').includes('Hill Giant'), H.z(tgt, 'graveyard'));
    c(oth + ' kept its Hill Giant', H.z(oth, 'hand').includes('Hill Giant'), H.z(oth, 'hand'));
  });
}

// ---- players: Benediction of Moons gains 1 per player still in the game ----
for (const s of S) {
  row(`Benediction of Moons on ${s} — three players: ${s} gains 3, the others nothing`, { me: ['Benediction of Moons'], op: ['Benediction of Moons'], op2: ['Benediction of Moons'] }, (H, c) => {
    const life = Object.fromEntries(S.map(x => [x, H.G(x).you.life]));
    H.cast(s + ':Benediction of Moons');
    c(s + ' gained 3', H.G(s).you.life === life[s] + 3, H.life());
    for (const x of others(s)) c(x + ' unchanged', H.G(x).you.life === life[x], H.life());
  });
}

// ---- speed: Momentum Breaker ----
for (const s of S) {
  row(`Momentum Breaker on ${s} — speed 3: {2}, sacrifice it: ${s} gains 3, the others nothing`, { me: ['Momentum Breaker'], op: ['Momentum Breaker'], op2: ['Momentum Breaker'] }, (H, c) => {
    const o = H.put(s + ':Momentum Breaker'); H.G(s).speed = 3;
    const life = Object.fromEntries(S.map(x => [x, H.G(x).you.life]));
    const r = H.activate(s + ':Momentum Breaker', 0, { pool: ['C', 'C'] });
    c('activated', r === true, r);
    c(s + ' gained 3', H.G(s).you.life === life[s] + 3, H.life());
    for (const x of others(s)) c(x + ' unchanged', H.G(x).you.life === life[x], H.life());
    c('sacrificed', o.zone === 'graveyard', o.zone);
  });
}

// ---- rest: Monomania (target player keeps one), Breakthrough (keep X) ----
for (const s of S) {
  row(`Monomania from ${s} — the target player keeps one card and discards the rest; the third seat keeps its hand`, { me: ['Monomania', 'Hill Giant', 'Elite Vanguard', 'Shock'], op: ['Monomania', 'Hill Giant', 'Elite Vanguard', 'Shock'], op2: ['Monomania', 'Hill Giant', 'Elite Vanguard', 'Shock'] }, (H, c) => {
    const tgt = others(s)[1], oth = others(s)[0];
    for (const x of S) for (const n of ['Hill Giant', 'Elite Vanguard', 'Shock']) H.G(x).move(H.find(x + ':' + n), 'hand');
    const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length]));
    H.cast(s + ':Monomania', { aim: 'player:' + tgt });
    c(tgt + ' has one card', H.G(tgt).you.hand.length === 1, H.z(tgt, 'hand'));
    c(oth + ' keeps its hand', H.G(oth).you.hand.length === hand[oth], H.z(oth, 'hand'));
    c(s + ' keeps its hand (only the Monomania left it)', H.G(s).you.hand.length === hand[s], [hand[s], H.z(s, 'hand')]);
  });
}
for (const s of S) {
  row(`Breakthrough from ${s} (X=1) — ${s} draws four, keeps one; the others keep their hands`, { me: ['Breakthrough', 'Hill Giant'], op: ['Breakthrough', 'Hill Giant'], op2: ['Breakthrough', 'Hill Giant'] }, (H, c) => {
    for (const x of S) H.G(x).move(H.find(x + ':Hill Giant'), 'hand');
    const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length]));
    H.cast(s + ':Breakthrough', { x: 1 });
    c(s + ' has one card', H.G(s).you.hand.length === 1, H.z(s, 'hand'));
    for (const x of others(s)) c(x + ' keeps its hand', H.G(x).you.hand.length === hand[x], H.z(x, 'hand'));
  });
}

// ---- exchange: Mirror Universe (upkeep, sacrifice), Mister Negative (enters; draw the life lost) ----
for (const s of S) {
  row(`Mirror Universe on ${s} — ${s} at 10 exchanges with the targeted opponent at 30; the third seat keeps its 40`, { me: ['Mirror Universe'], op: ['Mirror Universe'], op2: ['Mirror Universe'] }, (H, c) => {
    const tgt = others(s)[0], oth = others(s)[1];
    H.put(s + ':Mirror Universe'); H.G(s).you.life = 10; H.G(tgt).you.life = 30;
    const g = H.G(s); g.phase = 'upkeep'; H.t.step = 'upkeep'; H.t.active = g;
    const r = H.activate(s + ':Mirror Universe', 0, { aim: 'player:' + tgt });
    c('activated', r === true, r);
    c(s + ' is at 30', g.you.life === 30, H.life()); c(tgt + ' is at 10', H.G(tgt).you.life === 10, H.life()); c(oth + ' still 40', H.G(oth).you.life === 40, H.life());
  });
}
for (const s of S) {
  row(`Mister Negative on ${s} — ${s} at 20 gains in the exchange with the targeted opponent at 25: nobody draws`, { me: ['Mister Negative'], op: ['Mister Negative'], op2: ['Mister Negative'] }, (H, c) => {
    const tgt = others(s)[0], oth = others(s)[1];
    H.G(s).you.life = 20; H.G(tgt).you.life = 25; H.G(oth).you.life = 30;
    const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length]));
    H.cast(s + ':Mister Negative', { aim: 'player:' + tgt });
    c(s + ' is at 25', H.G(s).you.life === 25, H.life()); c(tgt + ' is at 20', H.G(tgt).you.life === 20, H.life()); c(oth + ' still 30', H.G(oth).you.life === 30, H.life());
    for (const x of S) c(x + ' drew none', H.G(x).you.hand.length === hand[x], [hand[x], H.G(x).you.hand.length]);
  });
}

for (const s of S) {
  row(`Mister Negative on ${s} — ${s} at 30 exchanges with the targeted opponent at 22: ${s} lost 8 and draws 8; the others draw none`, { me: ['Mister Negative'], op: ['Mister Negative'], op2: ['Mister Negative'] }, (H, c) => {
    const tgt = others(s)[1], oth = others(s)[0];
    H.G(s).you.life = 30; H.G(tgt).you.life = 22; H.G(oth).you.life = 25;
    const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length]));
    H.cast(s + ':Mister Negative', { aim: 'player:' + tgt });
    c(s + ' is at 22', H.G(s).you.life === 22, H.life()); c(tgt + ' is at 30', H.G(tgt).you.life === 30, H.life()); c(oth + ' still 25', H.G(oth).you.life === 25, H.life());
    c(s + ' drew 8', H.G(s).you.hand.length === hand[s] + 8, [hand[s], H.G(s).you.hand.length]);
    for (const x of others(s)) c(x + ' drew none', H.G(x).you.hand.length === hand[x], [hand[x], H.G(x).you.hand.length]);
  });
}

// the person's seat (me): asked for the target opponent and the card
for (const tgt of ['op', 'op2']) {
  row(`Gix's Caress cast by the person — target ${tgt} (asked), the person picks the Hill Giant over the Shock; one tapped Powerstone for the person`, { me: ["Gix's Caress"], op: ['Hill Giant', 'Shock'], op2: ['Hill Giant', 'Shock'] }, (H, c) => {
    for (const x of ['op', 'op2']) for (const n of ['Hill Giant', 'Shock']) H.G(x).move(H.find(x + ':' + n), 'hand');
    H.ans.target_player = tgt; H.G(tgt).you.life = 30;   // (no live driver: the person's "target opponent" is Game#targetOpp's default, the lowest life)
    H.cast("me:Gix's Caress", { aim: 'player:' + tgt });
    const oth = tgt === 'op' ? 'op2' : 'op';
    const ps = x => H.G(x).bf.filter(o => o.def.name === 'Powerstone');
    c('me has one tapped Powerstone', ps('me').length === 1 && ps('me')[0].tapped, H.bf('me'));
    c(tgt + ' discarded exactly one card', H.G(tgt).you.graveyard.length === 1, H.z(tgt, 'graveyard'));
    c(oth + ' keeps both', H.G(oth).you.hand.length === 2 && H.G(oth).you.graveyard.length === 0, H.z(oth, 'hand'));
  }, { ai: false });
}
row('Mirror Universe activated by the person — exchanges with op2 (the target; no live driver: the lowest life), op keeps its life', { me: ['Mirror Universe'], op: [], op2: [] }, (H, c) => {
  H.put('me:Mirror Universe'); H.G('me').you.life = 7; H.G('op2').you.life = 15; H.G('op').you.life = 20;
  const g = H.G('me'); g.phase = 'upkeep'; H.t.step = 'upkeep'; H.t.active = g; H.ans.target_player = 'op2';
  const r = H.activate('me:Mirror Universe', 0, { aim: 'player:op2' });
  c('activated', r === true, r); c('me 15, op2 7, op 20', g.you.life === 15 && H.G('op2').you.life === 7 && H.G('op').you.life === 20, H.life());
}, { ai: false });

// ---- batch 2 ----
// Truce / Temporary Truce: each player draws up to two (their choice); 2 life for each card fewer than two (the draw's own
// shortfall; the data's gain_life is the draw's, rdBy)
for (const name of ['Truce', 'Temporary Truce']) for (const s of S) {
  row(`${name} from ${s} — every seat: life gained = 2 x (2 - cards it drew)`, { me: [name], op: [name], op2: [name] }, (H, c) => {
    const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length])), life = Object.fromEntries(S.map(x => [x, H.G(x).you.life]));
    H.cast(s + ':' + name);
    for (const x of S) { const d = H.G(x).you.hand.length - hand[x], gl = H.G(x).you.life - life[x]; c(x + ' drew ' + d + ', gained ' + gl, d >= 0 && d <= 2 && gl === 2 * (2 - d), [d, gl]); }
  });
}
row('Truce cast by the person — the person draws none (asked: 0) and gains 4; the AI seats each follow the rule', { me: ['Truce'], op: [], op2: [] }, (H, c) => {
  H.ans.draw_up_to = 0; H.ans.number = 0; H.ans.yesno = false;
  const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length])), life = Object.fromEntries(S.map(x => [x, H.G(x).you.life]));
  H.cast('me:Truce');
  for (const x of S) { const d = H.G(x).you.hand.length - hand[x], gl = H.G(x).you.life - life[x]; c(x + ' drew ' + d + ', gained ' + gl, d >= 0 && d <= 2 && gl === 2 * (2 - d), [d, gl, H.asked]); }
}, { ai: false });

// Spell Contortion: draw a card for each time it was kicked (multikicker): cast in response to another seat's Divination
const contort = (H, s, kicks) => { let used = false; H.resp[s] = (g, v) => { if (used || !v.top || v.top.g === g) return null; used = true;
  const ob = H.find(s + ':Spell Contortion', ['hand', 'library']); if (ob.zone !== 'hand') g.move(ob, 'hand');
  for (const m of 'UUUUUUUUCCCCCCCC'.split('')) g.you.pool.push(m); const info = g.castable(ob, 'hand'); if (!info) return null; info.kicks = kicks; return { obj: ob, info }; }; };
for (const [s, kicks] of [['me', 1], ['op', 2], ['op2', 1], ['me', 0]]) {
  const tgt = others(s)[0], oth = others(s)[1];
  row(`Spell Contortion from ${s}, kicked ${kicks} time(s), counters ${tgt}'s Divination (no mana to pay {2}): ${s} draws ${kicks}, nobody else draws`, { me: ['Spell Contortion', 'Divination'], op: ['Spell Contortion', 'Divination'], op2: ['Spell Contortion', 'Divination'] }, (H, c) => {
    const hand = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length]));
    contort(H, s, kicks);
    H.cast(tgt + ':Divination', { pool: ['U', 'C', 'C'] });   // (exactly its cost: nothing left to pay {2})
    const ob = H.find(s + ':Spell Contortion', ['graveyard']);
    c('Spell Contortion resolved (graveyard), kicked ' + kicks, !!ob && (ob.kicked || 0) === kicks, ob && ob.kicked);
    c('Divination countered: ' + tgt + ' drew nothing', H.G(tgt).you.hand.length === hand[tgt], [hand[tgt], H.G(tgt).you.hand.length]);
    c(s + ' drew ' + kicks, H.G(s).you.hand.length === hand[s] + kicks, [hand[s], H.G(s).you.hand.length]);
    c(oth + ' drew none', H.G(oth).you.hand.length === hand[oth]);
  });
}

// Varina: "the number of attacking Zombies"
for (const s of S) {
  row(`Varina, Lich Queen on ${s} — attacks with two Zombies (Varina stays home): ${s} draws 2, discards 2, gains 2; the others nothing`, { me: ['Varina, Lich Queen', 'Walking Corpse', 'Gravecrawler', 'Divination', 'Shock'], op: ['Varina, Lich Queen', 'Walking Corpse', 'Gravecrawler'], op2: ['Varina, Lich Queen', 'Walking Corpse', 'Gravecrawler'] }, (H, c) => {
    const def = others(s)[0], oth = others(s)[1];
    for (const n of ['Varina, Lich Queen', 'Walking Corpse', 'Gravecrawler']) H.put(s + ':' + n);
    H.put(oth + ':Walking Corpse');
    const life0 = Object.fromEntries(S.map(x => [x, H.G(x).you.life]));
    let hand1 = null, gy1 = null;
    H.turn(s, { main1: () => { hand1 = H.G(s).you.hand.length; gy1 = H.G(s).you.graveyard.length; }, attack: [[s + ':Walking Corpse', def], [s + ':Gravecrawler', def]] });
    c(s + ' discarded 2 (graveyard +2)', H.G(s).you.graveyard.length === gy1 + 2, [gy1, H.z(s, 'graveyard')]);
    c(s + ' hand the same (drew 2, discarded 2)', H.G(s).you.hand.length === hand1, [hand1, H.G(s).you.hand.length]);
    c(s + ' gained 2', H.G(s).you.life === life0[s] + 2, H.life());
    c(def + ' took 4', H.G(def).you.life === life0[def] - 4, H.life());
    c(oth + ' unchanged (its Zombie did not attack)', H.G(oth).you.life === life0[oth], H.life());
  });
}

console.log(`sim-part-t139: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
