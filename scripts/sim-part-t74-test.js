#!/usr/bin/env node
'use strict';
// T74 (12 Dec): top-5000 single-card shapes played on the three-seat harness (scripts/sim-seat-harness.js).
//   Currency Converter  read/mill.js 'exiled' one: ONE card exiled with this artifact into its owner's graveyard, its controller
//                       choosing; "If it's a land card … If it's a nonland card …" ask about THAT card (ctx.cardIt), not the
//                       Treasure made in between.
//   Old Stickfingers    read/mill.js 'looked' hits: "Put all creature cards revealed this way into your graveyard" after a
//                       reveal-until X creature cards; the rest to the bottom.
// The Strixhaven Stadium row (remove them all and that player loses the game) is in fixtures/parts/t74.json (the
// reflexive runner). Card rows: fixtures/parts/t74-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t74-cards.json').cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const names = xs => xs.map(o => o.def.name);
const stack = (H, seat, list) => { const g = H.G(seat); const top = list.map(n => H.find(seat + ':' + n, ['library', 'hand'])); for (const o of top) if (o.zone !== 'library') g.move(o, 'library'); g.you.library = top.concat(g.you.library.filter(o => !top.includes(o))); };

// Currency Converter: {T}: one exiled card back to its owner's graveyard; a land card: a Treasure, else a 2/2 black Rogue
for (const [ai, pick, want, notWant] of [[false, 'Forest', 'Treasure', 'Rogue'], [false, 'Lightning Bolt', 'Rogue', 'Treasure'], [true, null, null, null]]) {
  const label = `Currency Converter (${ai ? 'AI seat' : 'person picks ' + pick})`;
  try {
    const H = mk({ me: ['Currency Converter', 'Lightning Bolt', 'Forest'], op: [], op2: [] }, { cards, ai });
    H.put('me:Currency Converter');
    const g = H.G('me'), cc = H.ref('me:Currency Converter').o;
    for (const n of ['Lightning Bolt', 'Forest']) { const o = H.find('me:' + n, ['library', 'hand']); g.move(o, 'exile'); o.exiledWith = cc; }
    if (pick) H.ans.cards = [pick];
    H.activate('me:Currency Converter', 1, {});
    const gy = names(g.you.graveyard), ex = names(g.you.exile), bf = names(g.bf);
    check(`${label}: exactly one of the two exiled cards went to the graveyard`, gy.length === 1 && ex.length === 1 && ['Forest', 'Lightning Bolt'].includes(gy[0]), { gy, ex });
    const land = gy[0] === 'Forest';
    check(`${label}: ${land ? 'a land card: one Treasure, no Rogue' : 'a nonland card: one Rogue, no Treasure'}`, bf.filter(n => n === (land ? 'Treasure' : 'Rogue')).length === 1 && !bf.includes(land ? 'Rogue' : 'Treasure'), bf);
    if (pick) { check(`${label}: the chosen card went`, gy[0] === pick, gy); check(`${label}: asked which card`, H.asked.some(q => q.startsWith('cards:')), H.asked); check(`${label}: ${want} only`, bf.includes(want) && !bf.includes(notWant), bf); }
    check(`${label}: no gaps`, !H.skips().length, H.skips());
    for (const s of ['op', 'op2']) check(`${label}: ${s} untouched`, !H.G(s).you.graveyard.length && !H.G(s).bf.some(o => /Treasure|Rogue/.test(o.def.name)), names(H.G(s).bf));
  } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); }
}
// nothing exiled with it: nothing happens, no token
try {
  const H = mk({ me: ['Currency Converter'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Currency Converter'); H.activate('me:Currency Converter', 1, {});
  check('Currency Converter with nothing exiled with it: no card, no token', !H.G('me').bf.some(o => /Treasure|Rogue/.test(o.def.name)), names(H.G('me').bf));
} catch (e) { check('Currency Converter empty: ran', false, e.stack.split('\n').slice(0, 3).join(' ')); }

// Old Stickfingers: cast for X = 2 → reveal until two creature cards; those two to the graveyard, the rest on the bottom
for (const ai of [true, false]) {
  const label = `Old Stickfingers X=2 (${ai ? 'AI seat' : 'person'})`;
  try {
    const H = mk({ me: ['Old Stickfingers', 'Savannah Lions', 'Hill Giant', 'Currency Converter', 'Island'], op: [], op2: [] }, { cards, ai });
    stack(H, 'me', ['Island', 'Savannah Lions', 'Currency Converter', 'Hill Giant']);
    H.cast('me:Old Stickfingers', { x: 2, pool: ['B', 'G', 'C', 'C'] });
    const g = H.G('me'), L = names(g.you.library);
    check(`${label}: the two creature cards revealed are in the graveyard`, JSON.stringify(names(g.you.graveyard).sort()) === JSON.stringify(['Hill Giant', 'Savannah Lions']), names(g.you.graveyard));
    check(`${label}: the other revealed cards are on the bottom`, L.slice(-2).sort().join() === 'Currency Converter,Island' && !L.slice(0, -2).includes('Currency Converter'), L.slice(-3));
    check(`${label}: Old Stickfingers is 2/2 (creature cards in your graveyard)`, H.pt('me:Old Stickfingers') === '2/2', H.pt('me:Old Stickfingers'));
    check(`${label}: no gaps`, !H.skips().length, H.skips());
  } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); }
}

console.log(`\nsim-part-t74: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
