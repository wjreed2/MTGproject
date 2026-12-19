#!/usr/bin/env node
'use strict';
// T319: the unverified cards real users have in the most decks, built by general rule (three seats: me, op, op2; rows assert which
// seat paid and got the mana, and that the others did not):
//   storage X   Game#manaVary: "{1}, Remove X storage counters from this land: Add X mana in any combination of {B} and/or {R}"
//               (Molten Slagheap, Dreadship Reef, Saltcrusted Steppe, Fungal Reaches), "{T}, Remove X storage counters …: Add X mana
//               in any combination of colors. Spend this mana only …" (Crucible of the Spirit Dragon), "{T}, Remove X +1/+1 counters
//               from this creature: Add X mana of any one color" (Haruspex): one source option per X (107.3, chosen as the cost is
//               paid), the counters removed as the mana is used (before: 'mana ability with an extra cost (unused)', no mana)
//   Study Hall  read/trigger_cast_spell.js: "When you spend this mana to cast your commander" (the source's mana paid for one of your
//               commanders, rd.commanderSpell); read/scry.js: the trigger's head and its "where X is …" tail left in the clause;
//               read/amount.js: "the number of times it's been cast from the command zone this game" (that commander's casts)
//               (before: words:condition, words:scry; nothing scried)
//   ability tax read/activated.js moreOf: "This ability costs {1} more to activate for each card in your hand" (Loreseeker's Stone;
//               Game#activatable adds it; read/cost.js reads the data's cost_increase effect as the ability's own; the reading check no
//               longer flags it) (before: words:cost_increase, FLAGGED:effect_type; the tax was never charged)
//   aftermath   read/cost.js + read/restriction.js kwLine: the reminder "Cast this spell only from your graveyard. Then exile it." filed
//               as an alternative cost or a cast restriction on the aftermath half is the keyword's own (Heaven // Earth, Struggle //
//               Survive, Farm // Market) (before: words:cost:alternative, words:restriction:cast_timing)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t319-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, decks, body, opts) => {
  let H;
  try { H = mk(decks, Object.assign({ ai: true, cards }, opts || {})); body(H, (l, ok, d) => check(label + ': ' + l, ok, d)); const sk = H.skips().filter(x => !((opts && opts.allow) || []).some(a => x.includes(a))); check(label + ': no gaps', sk.length === 0, sk); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 4).join(' ')); }
};
const S = ['me', 'op', 'op2'];
const others = s => S.filter(x => x !== s);

console.log('storage X: Remove X storage counters: Add X mana');
for (const [land, n] of [['Molten Slagheap', 3], ['Dreadship Reef', 3], ['Saltcrusted Steppe', 3], ['Fungal Reaches', 3]]) {
  for (const s of S) {
    row(`${land} on ${s} (3 storage counters) + 2 Forests pay Hill Giant {3}{R}`, { me: [land, 'Hill Giant'], op: [land, 'Hill Giant'], op2: [land, 'Hill Giant'] }, (H, c) => {
      const o = H.put(s + ':' + land); o.counters = { storage: n };
      for (const x of S) { H.put(x + ':Forest'); H.put(x + ':Forest'); }
      const red = /Slagheap|Fungal/.test(land);
      const gi = H.cast(s + ':Hill Giant', { noMana: true });
      c(red ? 'Hill Giant cast' : 'Hill Giant not castable (no red)', red ? !!gi && gi.zone === 'battlefield' : !gi, gi && gi.zone);
      c(red ? 'storage counters spent' : 'counters kept', red ? (o.counters.storage || 0) < n : o.counters.storage === n, o.counters);
      for (const x of others(s)) { c(x + ' Hill Giant in hand', !H.ref(x + ':Hill Giant').o, H.bf(x)); c(x + ' Forests untapped', H.G(x).bf.filter(b => b.tapped).length === 0, H.bf(x)); }
    });
  }
}
for (const s of S) {
  row(`Crucible of the Spirit Dragon on ${s} (4 storage) + 2 Mountains: Shivan Dragon yes, Hill Giant no (Dragons only)`, { me: ['Crucible of the Spirit Dragon', 'Shivan Dragon', 'Hill Giant'], op: ['Crucible of the Spirit Dragon', 'Shivan Dragon', 'Hill Giant'], op2: ['Crucible of the Spirit Dragon', 'Shivan Dragon', 'Hill Giant'] }, (H, c) => {
    const o = H.put(s + ':Crucible of the Spirit Dragon'); o.counters = { storage: 4 };
    H.put(s + ':Forest'); H.put(s + ':Forest');
    c('Hill Giant not castable', !H.cast(s + ':Hill Giant', { noMana: true }));
    c('counters kept', o.counters.storage === 4, o.counters);
    o.tapped = false; for (const b of H.G(s).bf) b.tapped = false; H.G(s).dirty();
    H.put(s + ':Mountain'); H.put(s + ':Mountain');
    for (const b of H.G(s).bf.filter(b => b.def.name === 'Forest')) H.G(s).move(b, 'graveyard');
    const sd = H.cast(s + ':Shivan Dragon', { noMana: true });
    c('Shivan Dragon cast', !!sd && sd.zone === 'battlefield', sd && sd.zone);
    c('4 storage counters removed', (o.counters.storage || 0) === 0, o.counters);
    for (const x of others(s)) c(x + ' nothing cast', H.G(x).bf.length === 0, H.bf(x));
  });
  row(`Mage-Ring Network on ${s} (3 storage) + Mountain: Hill Giant {3}{R}`, { me: ['Mage-Ring Network', 'Hill Giant'], op: ['Mage-Ring Network', 'Hill Giant'], op2: ['Mage-Ring Network', 'Hill Giant'] }, (H, c) => {
    const o = H.put(s + ':Mage-Ring Network'); o.counters = { storage: 3 };
    H.put(s + ':Mountain');
    const gi = H.cast(s + ':Hill Giant', { noMana: true });
    c('Hill Giant cast', !!gi && gi.zone === 'battlefield', gi && gi.zone);
    c('3 storage counters removed', (o.counters.storage || 0) === 0, o.counters);
    for (const x of others(s)) c(x + ' nothing cast', H.G(x).bf.length === 0, H.bf(x));
  });
  row(`Haruspex on ${s} (3 +1/+1 counters) + Forest: Hill Giant {3}{R}, X mana of one color`, { me: ['Haruspex', 'Hill Giant'], op: ['Haruspex', 'Hill Giant'], op2: ['Haruspex', 'Hill Giant'] }, (H, c) => {
    const o = H.put(s + ':Haruspex'); o.counters = { '+1/+1': 3 }; H.G(s).dirty();
    H.put(s + ':Forest');
    const gi = H.cast(s + ':Hill Giant', { noMana: true });
    c('Hill Giant cast', !!gi && gi.zone === 'battlefield', gi && gi.zone);
    c('3 counters removed, Haruspex 2/2', (o.counters['+1/+1'] || 0) === 0 && H.pt(s + ':Haruspex') === '2/2', [o.counters, H.pt(s + ':Haruspex')]);
    for (const x of others(s)) c(x + ' nothing cast', H.G(x).bf.length === 0, H.bf(x));
  });
}
row('Molten Slagheap with no storage counters: no X source', { me: ['Molten Slagheap', 'Hill Giant'], op: [], op2: [] }, (H, c) => {
  H.put('me:Molten Slagheap'); H.put('me:Mountain'); H.put('me:Mountain');
  c('Hill Giant not castable', !H.cast('me:Hill Giant', { noMana: true }));
});

console.log('Study Hall: when you spend this mana to cast your commander, scry X (X = its casts from the command zone)');
const scries = (H, s) => H.log(/scry \d+:/).length;
for (const s of S) {
  row(`Study Hall on ${s} pays for ${s}'s commander from the command zone twice: scry 1, then scry 2; no other seat scries`, { me: ['Study Hall'], op: ['Study Hall'], op2: ['Study Hall'] }, (H, c) => {
    for (const x of S) { H.put(x + ':Study Hall'); H.put(x + ':Plains'); H.put(x + ':Plains'); }
    const b = H.cast(s + ':Grizzly Bears', { from: 'command', mode: 'command', noMana: true });
    c('commander cast with Study Hall', !!b && b.zone === 'battlefield' && H.ref(s + ':Study Hall').o.tapped, [b && b.zone, H.bf(s)]);
    const l1 = H.log(/scry \d+:/); c('scry 1 once', l1.length === 1 && /scry 1:/.test(l1[0]), l1);
    for (const x of others(s)) c(x + ' lands untapped', H.G(x).bf.every(o => !o.tapped), H.bf(x));
    // back to the command zone (903.9a), every land untapped; one more Plains for the {2} tax
    H.G(s).move(b, 'command'); for (const o of H.G(s).bf) o.tapped = false; H.G(s).dirty(); H.put(s + ':Plains'); H.put(s + ':Plains');
    const b2 = H.cast(s + ':Grizzly Bears', { from: 'command', mode: 'command', noMana: true });
    const l2 = H.log(/scry \d+:/); c('second cast: scry 2', !!b2 && b2.zone === 'battlefield' && l2.length === 2 && /scry 2:/.test(l2[1]), [b2 && b2.zone, l2]);
  });
}
row('Study Hall: the commander paid with other mana sets off nothing', { me: ['Study Hall'], op: [], op2: [] }, (H, c) => {
  H.put('me:Study Hall');
  const b = H.cast('me:Grizzly Bears', { from: 'command', mode: 'command', pool: ['G', 'G'] });
  c('cast with floating mana', !!b && b.zone === 'battlefield' && !H.ref('me:Study Hall').o.tapped, H.bf('me'));
  c('no scry', scries(H, 'me') === 0 && !H.log(/Study Hall triggers/).length, H.log(/scr|Study/));
});
row('Study Hall: its mana spent on a spell that is not a commander sets off nothing', { me: ['Study Hall', 'Hill Giant'], op: [], op2: [] }, (H, c) => {
  H.put('me:Study Hall'); for (let i = 0; i < 4; i++) H.put('me:Plains');
  const gi = H.cast('me:Hill Giant', { noMana: true });
  c('Hill Giant cast with Study Hall\'s red', !!gi && gi.zone === 'battlefield' && H.ref('me:Study Hall').o.tapped, H.bf('me'));
  c('no scry', scries(H, 'me') === 0 && !H.log(/Study Hall triggers/).length, H.log(/scr|Study/));
});
row('Study Hall on the person\'s seat: the scry is the person\'s to make', { me: ['Study Hall'], op: [], op2: [] }, (H, c) => {
  H.put('me:Study Hall'); H.put('me:Plains'); H.put('me:Plains');
  const top = H.G('me').you.library[0];
  H.ans.scry = () => ({ choose: [] });
  const b = H.cast('me:Grizzly Bears', { from: 'command', mode: 'command', noMana: true });
  c('cast', !!b && b.zone === 'battlefield', H.bf('me'));
  c('the person was asked to scry 1', H.asked.some(q => /scry/i.test(JSON.stringify(q))), H.asked.map(q => JSON.stringify(q).slice(0, 120)));
  c('one scry', scries(H, 'me') === 1, H.log(/scr/));
}, { ai: false });

console.log("Loreseeker's Stone: this ability costs {1} more to activate for each card in your hand");
for (const s of S) {
  row(`Loreseeker's Stone on ${s}: two cards in hand make it {5}; four mana is not enough, five draws three`, { me: ["Loreseeker's Stone", 'Hill Giant', 'Raging Goblin'], op: ["Loreseeker's Stone", 'Hill Giant', 'Raging Goblin'], op2: ["Loreseeker's Stone", 'Hill Giant', 'Raging Goblin'] }, (H, c) => {
    const g = H.G(s); for (const x of S) H.put(x + ":Loreseeker's Stone");
    g.you.hand.length = 0; H.put(s + ':Hill Giant', 'hand'); H.put(s + ':Raging Goblin', 'hand');
    const hands = Object.fromEntries(S.map(x => [x, H.G(x).you.hand.length]));
    c('{4} is not enough', H.activate(s + ":Loreseeker's Stone", 0, { pool: ['C', 'C', 'C', 'C'] }) === null);
    c('{5} activates', H.activate(s + ":Loreseeker's Stone", 0, { pool: ['C', 'C', 'C', 'C', 'C'] }) === true);
    c('drew three', g.you.hand.length === 5, H.z(s, 'hand'));
    for (const x of others(s)) c(x + ' drew nothing', H.G(x).you.hand.length === hands[x], H.z(x, 'hand'));
  });
}
row("Loreseeker's Stone with an empty hand: {3}", { me: ["Loreseeker's Stone"], op: [], op2: [] }, (H, c) => {
  H.put("me:Loreseeker's Stone"); H.G('me').you.hand.length = 0;
  c('{3} activates', H.activate("me:Loreseeker's Stone", 0, { pool: ['C', 'C', 'C'] }) === true);
  c('drew three', H.G('me').you.hand.length === 3, H.z('me', 'hand'));
});

console.log('aftermath reminder filed as an alternative cost / a cast restriction: the half only from the graveyard, then exiled');
for (const s of S) {
  row(`Struggle // Survive on ${s}: Survive not from the hand; from the graveyard every player shuffles their graveyard in, Survive exiled`, { me: ['Struggle // Survive', 'Hill Giant'], op: ['Struggle // Survive', 'Hill Giant'], op2: ['Struggle // Survive', 'Hill Giant'] }, (H, c) => {
    const g = H.G(s), ob = H.put(s + ':Struggle // Survive', 'hand');
    for (const m of 'GGGG') g.you.pool.push(m);
    c('Survive not castable from the hand', !g.castable(ob, 'back')); g.you.pool.length = 0;
    g.move(ob, 'graveyard'); for (const x of S) H.put(x + ':Hill Giant', 'graveyard');
    const libs = Object.fromEntries(S.map(x => [x, H.G(x).you.library.length]));
    for (const m of 'GGGG') g.you.pool.push(m);
    const info = g.castable(ob, 'back'); c('Survive castable from the graveyard', !!info);
    if (!info) return;
    g.cast(ob, info); g.you.pool.length = 0; H.settle();
    c('Struggle // Survive exiled', ob.zone === 'exile', ob.zone);
    for (const x of S) c(x + ' graveyard shuffled into the library', H.G(x).you.graveyard.length === 0 && H.G(x).you.library.length === libs[x] + 1, [H.z(x, 'graveyard'), H.G(x).you.library.length - libs[x]]);
  });
}
row('Farm // Market: Market from the graveyard draws two, discards two, then is exiled', { me: ['Farm // Market'], op: [], op2: [] }, (H, c) => {
  const g = H.G('me'), ob = H.put('me:Farm // Market', 'graveyard');
  const lib = g.you.library.length;
  for (const m of 'UUUU') g.you.pool.push(m);
  const info = g.castable(ob, 'back'); c('Market castable from the graveyard', !!info); if (!info) return;
  g.cast(ob, info); g.you.pool.length = 0; H.settle();
  c('drew two', g.you.library.length === lib - 2, lib - g.you.library.length);
  c('two discarded', g.you.graveyard.length === 2, H.z('me', 'graveyard'));
  c('Farm // Market exiled', ob.zone === 'exile', ob.zone);
});
row('Heaven // Earth: Earth from the graveyard deals X to each creature without flying only, then is exiled', { me: ['Heaven // Earth', 'Hill Giant'], op: ['Serra Angel', 'Raging Goblin'], op2: ['Hill Giant'] }, (H, c) => {
  const g = H.G('me'), ob = H.put('me:Heaven // Earth', 'graveyard');
  H.put('me:Hill Giant'); H.put('op:Serra Angel'); H.put('op:Raging Goblin'); H.put('op2:Hill Giant');
  for (const m of 'RRCCC') g.you.pool.push(m);
  const info = g.castable(ob, 'back'); c('Earth castable from the graveyard', !!info); if (!info) return;
  info.x = 3; g.cast(ob, info); g.you.pool.length = 0; H.settle();
  c('my Hill Giant died', !H.ref('me:Hill Giant').o, H.bf('me'));
  c("op's Raging Goblin died, Serra Angel lives", !H.ref('op:Raging Goblin').o && !!H.ref('op:Serra Angel').o, H.bf('op'));
  c("op2's Hill Giant died", !H.ref('op2:Hill Giant').o, H.bf('op2'));
  c('Heaven // Earth exiled', ob.zone === 'exile', ob.zone);
});
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
