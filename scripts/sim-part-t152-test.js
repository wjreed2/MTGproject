#!/usr/bin/env node
'use strict';
// T152: house-deck cards the card lock held as "never saw this work" (the sparring games rarely reach the line), played by
// name at three seats (me, op, op2: each seat the caster once), plus the silent faults found while playing them.
// Rows: scripts/fixtures/parts/t152-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t152-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = ['Birgi, God of Storytelling // Harnfel, Horn of Bounty', 'Windcrag Siege', "Elspeth, Sun's Champion", 'Lightning Bolt', "Herald's Horn", 'Goblin Piker', 'Hill Giant', 'Raging Goblin', 'Dispatch', 'Sol Ring', 'Memnite', 'Ornithopter', 'Anger', 'Castle Embereth', 'Court of Ire', 'Mana Vault', 'Wind Drake', 'Grizzly Bears x2'];
const upkeep = (H, a) => { const g = H.G(a); H.t.active = g; g.phase = 'upkeep'; g.emit('upkeep'); H.settle(); g.phase = 'main1'; };
const top = (H, a, name) => { const g = H.G(a); const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
const ROWS = [
  // Herald's Horn: "At the beginning of your upkeep, look at the top card of your library. If it's a creature card of the chosen
  // type, you may reveal it and put it into your hand." The condition was WORDS 186 ("if it's a creature card") only: a Goblin
  // went to hand with Bear chosen (read/branch.js READ last_chosen creature).
  ["Herald's Horn: top card of the chosen type goes to hand", (H, a) => { H.put(a + ":Herald's Horn").chosenType = 'goblin'; top(H, a, 'Goblin Piker'); upkeep(H, a); return 'hand ' + H.z(a, 'hand'); }, 'hand Goblin Piker'],
  ["Herald's Horn: top card of another type stays", (H, a) => { H.put(a + ":Herald's Horn").chosenType = 'bear'; top(H, a, 'Goblin Piker'); upkeep(H, a); return 'hand ' + H.z(a, 'hand') + ' top ' + H.G(a).you.library[0].def.name; }, 'hand  top Goblin Piker'],
  ["Herald's Horn: a noncreature card of no type stays", (H, a) => { H.put(a + ":Herald's Horn").chosenType = 'goblin'; top(H, a, 'Sol Ring'); upkeep(H, a); return 'hand ' + H.z(a, 'hand') + ' top ' + H.G(a).you.library[0].def.name; }, 'hand  top Sol Ring'],
  ["Herald's Horn: another player's upkeep does nothing", (H, a, d) => { H.put(a + ":Herald's Horn").chosenType = 'goblin'; top(H, a, 'Goblin Piker'); upkeep(H, d); return 'hand ' + H.z(a, 'hand'); }, 'hand '],
  // Dispatch: "Tap target creature. Metalcraft — If you control three or more artifacts, exile that creature."
  ['Dispatch: no metalcraft: the creature is tapped, not exiled', (H, a, d) => { const hg = H.put(d + ':Hill Giant'); const r = H.cast(a + ':Dispatch', { aim: hg }); return 'cast ' + !!r + ' ' + hg.zone + (hg.tapped ? ' tapped' : ''); }, 'cast true battlefield tapped'],
  ['Dispatch: metalcraft (three artifacts): exiled', (H, a, d) => { H.put(a + ':Sol Ring'); H.put(a + ':Memnite'); H.put(a + ':Ornithopter'); const hg = H.put(d + ':Hill Giant'); const r = H.cast(a + ':Dispatch', { aim: hg }); return 'cast ' + !!r + ' ' + hg.zone + ' ' + H.z(d, 'exile'); }, 'cast true exile Hill Giant'],
  // Anger: "As long as this card is in your graveyard and you control a Mountain, creatures you control have haste."
  ['Anger: haste only with a Mountain, only my creatures', (H, a, d) => { const hg = H.put(a + ':Hill Giant'); hg.sick = true; H.put(a + ':Anger', 'graveyard'); const k0 = H.kws(a + ':Hill Giant').includes('haste'); H.put(a + ':Mountain'); const k1 = H.kws(a + ':Hill Giant').includes('haste'); H.put(d + ':Wind Drake'); return k0 + ' ' + k1 + ' opp ' + H.kws(d + ':Wind Drake').includes('haste'); }, 'false true opp false'],
  // Castle Embereth: "{1}{R}{R}, {T}: Creatures you control get +1/+0 until end of turn." The data gives the pump no object:
  // it pumped the source (a land), so nothing (effects.js ownTargets "creatures you control" with no object).
  ['Castle Embereth: my creatures get +1/+0, not the opponent\'s', (H, a, d) => { H.put(a + ':Castle Embereth').tapped = false; H.put(a + ':Hill Giant'); H.put(a + ':Raging Goblin'); H.put(d + ':Hill Giant'); const r = H.activate(a + ':Castle Embereth', 0, { pool: ['R', 'R', 'C'] }); return r + ' ' + H.pt(a + ':Hill Giant') + ' ' + H.pt(a + ':Raging Goblin') + ' opp ' + H.pt(d + ':Hill Giant'); }, 'true 4/3 2/1 opp 3/3'],
  // Court of Ire: "When this enters, you become the monarch. At the beginning of your upkeep, this deals 2 damage to any target. If
  // you're the monarch, it deals 7 damage instead."
  ['Court of Ire: monarch: 7 to an opponent at my upkeep', (H, a) => { H.put(a + ':Court of Ire'); const L = S.map(s => H.G(s).you.life); upkeep(H, a); const dl = S.map((s, i) => H.G(s).you.life - L[i]); return 'monarch ' + H.G(a).you.monarch + ' mine ' + dl[S.indexOf(a)] + ' opps ' + dl.reduce((x, y) => x + y, 0); }, 'monarch true mine 0 opps -7'],
  ['Court of Ire: not the monarch: 2', (H, a, d) => { H.put(a + ':Court of Ire'); H.G(a).you.monarch = false; H.G(d).you.monarch = true; const L = S.map(s => H.G(s).you.life); upkeep(H, a); const dl = S.map((s, i) => H.G(s).you.life - L[i]); return 'mine ' + dl[S.indexOf(a)] + ' opps ' + dl.reduce((x, y) => x + y, 0); }, 'mine 0 opps -2'],
  ["Court of Ire: another player's upkeep: nothing", (H, a, d) => { H.put(a + ':Court of Ire'); const L = S.map(s => H.G(s).you.life); upkeep(H, d); return 'lost ' + S.map((s, i) => H.G(s).you.life - L[i]).reduce((x, y) => x + y, 0); }, 'lost 0'],
  // Mana Vault: "At the beginning of your upkeep, you may pay {4}. If you do, untap this artifact. At the beginning of your draw
  // step, if this artifact is tapped, it deals 1 damage to you." (The AI does not pay {4} to untap a {C}{C}{C} source.)
  ['Mana Vault: tapped at my draw step: 1 damage to me only', (H, a) => { H.put(a + ':Mana Vault').tapped = true; const g = H.G(a); H.t.active = g; g.phase = 'draw'; g.emit('draw_step'); H.settle(); return H.life(); }, null],
  ['Mana Vault: untapped at my draw step: no damage', (H, a) => { H.put(a + ':Mana Vault'); const g = H.G(a); H.t.active = g; g.phase = 'draw'; g.emit('draw_step'); H.settle(); return H.life(); }, 'me=40 op=40 op2=40'],
  // Birgi // Harnfel, Horn of Bounty (back face): "Discard a card: Exile the top two cards of your library. You may play those cards this turn."
  ['Harnfel: discard a card, exile the top two, may cast them this turn', (H, a) => { H.cast(a + ':Harnfel, Horn of Bounty', { mode: 'back' }); H.put(a + ':Lightning Bolt', 'hand'); top(H, a, 'Hill Giant'); top(H, a, 'Raging Goblin'); const r = H.activate(a + ':Harnfel, Horn of Bounty', 0); const g = H.G(a); const rg = g.you.exile.find(o => o.def.name === 'Raging Goblin'); for (const m of ['R']) g.you.pool.push(m); const ok = !!(rg && g.castable(rg, 'exile')); g.you.pool.length = 0; return r + ' gy ' + H.z(a, 'graveyard') + ' exile ' + H.z(a, 'exile').sort() + ' castable ' + ok; }, 'true gy Lightning Bolt exile Hill Giant,Raging Goblin castable true'],
  // Windcrag Siege, Jeskai: "At the beginning of your upkeep, create a 1/1 red Goblin creature token. It gains lifelink and haste until end of turn."
  ['Windcrag Siege (Jeskai): a Goblin with lifelink and haste at my upkeep', (H, a, d) => { H.put(a + ':Windcrag Siege').chosenMode = 'jeskai'; upkeep(H, d); const n0 = H.bf(a).filter(x => x === 'Goblin').length; upkeep(H, a); const k = H.kws(a + ':Goblin'); return n0 + ' ' + H.bf(a).filter(x => x === 'Goblin').length + ' ' + H.pt(a + ':Goblin') + ' ' + ['lifelink', 'haste'].filter(x => k.includes(x)); }, '0 1 1/1 lifelink,haste'],
  // Elspeth, Sun's Champion: "−7: You get an emblem with "Creatures you control get +2/+2 and have flying.""
  ["Elspeth, Sun's Champion -7: my creatures +2/+2 and flying, the opponent's not", (H, a, d) => { H.put(a + ":Elspeth, Sun's Champion").counters.loyalty = 8; H.put(a + ':Raging Goblin'); H.put(d + ':Hill Giant'); const r = H.activate(a + ":Elspeth, Sun's Champion", 2, { loyalty: true }); H.put(a + ':Hill Giant'); return r + ' ' + H.pt(a + ':Raging Goblin') + ' ' + H.kws(a + ':Raging Goblin').includes('flying') + ' later ' + H.pt(a + ':Hill Giant') + ' opp ' + H.pt(d + ':Hill Giant') + ' ' + H.kws(d + ':Hill Giant').includes('flying'); }, 'true 3/3 true later 5/5 opp 3/3 false'],
];
const only = process.env.ROW;
let fails = 0;
for (const [name, act, want0] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got, want = want0;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    if (want === null) want = { me: 'me=39 op=40 op2=40', op: 'me=40 op=39 op2=40', op2: 'me=40 op=40 op2=39' }[a];
    if (got !== want) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
// the person's seat (me): asked, answers
const PROWS = [
  ['Mana Vault: the person pays {4} at upkeep: untapped', H => { const mv = H.put('me:Mana Vault'); mv.tapped = true; for (let i = 0; i < 4; i++) H.put('me:Swamp'); H.ans.may_pay = true; upkeep(H, 'me'); return (mv.tapped ? 'tapped' : 'untapped') + ' ' + H.bf('me').filter(x => /Swamp\(T\)/.test(x)).length + ' ' + H.asked.filter(x => /^may_pay/.test(x)).length; }, 'untapped 4 1'],
  ['Mana Vault: the person declines: stays tapped', H => { const mv = H.put('me:Mana Vault'); mv.tapped = true; for (let i = 0; i < 4; i++) H.put('me:Swamp'); H.ans.may_pay = false; upkeep(H, 'me'); return (mv.tapped ? 'tapped' : 'untapped') + ' ' + H.bf('me').filter(x => /Swamp\(T\)/.test(x)).length; }, 'tapped 0'],
];
for (const [name, act, want] of PROWS) {
  if (only && !name.includes(only)) continue;
  let got; try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); got = String(act(H)); if (H.skips().length) got += ' SKIP ' + H.skips().join('; '); } catch (e) { got = 'ERR ' + e.message; }
  if (got !== want) { fails++; console.log(`FAIL ${name}\n  want: ${want}\n  got:  ${got}`); }
}
console.log(`sim-part-t152: ${ROWS.length} rows x 3 seats + ${PROWS.length} person rows, ${fails} failures`);
process.exit(fails ? 1 : 0);
