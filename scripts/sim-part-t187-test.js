#!/usr/bin/env node
'use strict';
// T187: the March cycle's optional additional cost ("As an additional cost to cast this spell, you may exile any number of
// <colour> cards from your hand. This spell costs {2} less to cast for each card exiled this way."; read/cost.js sac_any
// exileHand, Game#sacAnyCands / sacAnyPicks / cast / spellCost), and Goblin Welder's two-target simultaneous swap. Three seats
// (me, op, op2: each seat the caster once; the AI's picks scripted through its pilot) and person rows where the choice is asked.
// Rows: scripts/fixtures/parts/t187-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t187-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = cards.map(c => c.name).filter(n => !/^(?:Grizzly Bears|Island|Swamp|Forest|Mountain|Plains)$/.test(n));
const life = H => S.map(s => s + '=' + H.G(s).you.life).join(' ');
const wantLife = vals => S.map(s => s + '=' + (vals[s] != null ? vals[s] : 40)).join(' ');
// the AI seat exiles the named hand cards for the March's cost (its pilot's own choice keeps them: Game#sacAnyPicks asks it)
const aiExiles = (H, s, names) => { H.G(s).pilot.chooseExileHandAny = (g, cands) => cands.filter(o => names.includes(o.def.name)); };
const ex = (H, s) => H.z(s, 'exile').join('/') || '-';
const ROWS = [
  // March of Wretched Sorrow {X}{B}: X damage to target creature or planeswalker and you gain X life. Pool {B}{B}: with Duress and
  // Thoughtseize exiled (a blue Counterspell in hand is no candidate) X is 1 + 2 + 2 = 5: the next player's Serra Angel (4/4)
  // dies and only the caster gains 5.
  ['March of Wretched Sorrow, pool BB, two black cards exiled: X=5, the next player\'s Serra Angel dies, the caster gains 5', (H, a, d) => {
    H.put(a + ':Duress', 'hand'); H.put(a + ':Thoughtseize', 'hand'); H.put(a + ':Counterspell', 'hand'); H.put(d + ':Serra Angel');
    aiExiles(H, a, ['Duress', 'Thoughtseize', 'Counterspell']);
    const o = H.cast(a + ':March of Wretched Sorrow', { pool: ['B', 'B'], aim: d + ':Serra Angel' });
    return (o ? 'cast' : 'not cast') + ' | exiled ' + ex(H, a) + ' hand ' + H.z(a, 'hand').join('/') + ' | angel ' + (H.bf(d).includes('Serra Angel') ? 'alive' : 'dead') + ' | life ' + life(H); },
    (a, d) => 'cast | exiled Duress/Thoughtseize hand Counterspell | angel dead | life ' + wantLife({ [a]: 45 })],
  ['March of Wretched Sorrow, pool BB, the caster exiles nothing: X=1, the Serra Angel lives, the caster gains 1', (H, a, d) => {
    H.put(a + ':Duress', 'hand'); H.put(d + ':Serra Angel'); aiExiles(H, a, []);
    const o = H.cast(a + ':March of Wretched Sorrow', { pool: ['B', 'B'], aim: d + ':Serra Angel' });
    return (o ? 'cast' : 'not cast') + ' | exiled ' + ex(H, a) + ' | angel ' + (H.bf(d).includes('Serra Angel') ? 'alive' : 'dead') + ' | life ' + life(H); },
    (a) => 'cast | exiled - | angel alive | life ' + wantLife({ [a]: 41 })],
  // March of Swirling Mist {X}{U}: up to X target creatures phase out (its cut is a static of the data's own). Pool {U}, Counterspell
  // exiled (Duress is black: no candidate): X can be 2, and the Counterspell is exiled as it is cast (AI seats choose targets)
  ['March of Swirling Mist, pool U, Counterspell exiled: castable for X=2; Counterspell exiled, Duress kept', (H, a, d) => {
    H.put(a + ':Counterspell', 'hand'); H.put(a + ':Duress', 'hand'); H.put(d + ':Hill Giant'); H.put(d + ':Serra Angel');
    aiExiles(H, a, ['Counterspell', 'Duress']);
    const g = H.G(a), ob = H.put(a + ':March of Swirling Mist', 'hand'); g.you.pool.push('U'); const info = g.castable(ob, 'hand'); g.you.pool.length = 0;
    const o = H.cast(a + ':March of Swirling Mist', { pool: ['U'] });
    return 'x ' + (info && info.x) + ' ' + (o ? 'cast' : 'not cast') + ' | exiled ' + ex(H, a) + ' hand ' + H.z(a, 'hand').join('/'); },
    () => 'x 2 cast | exiled Counterspell hand Duress'],
  // Goblin Welder "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both
  // targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact
  // card to the battlefield." AI on its own side: Mind Stone (mv 2) out, Wurmcoil Engine (mv 6) back; nobody else touched
  ['Goblin Welder, own side: sacrifices my Mind Stone and returns my Wurmcoil Engine; the others\' artifacts untouched', (H, a, d, e) => {
    H.put(a + ':Goblin Welder'); H.put(a + ':Mind Stone'); H.put(a + ':Wurmcoil Engine', 'graveyard'); H.put(d + ':Sol Ring'); H.put(e + ':Ornithopter', 'graveyard');
    const r = H.activate(a + ':Goblin Welder');
    return (r ? 'activated' : 'not') + ' | bf ' + S.map(s => s + '=' + H.bf(s).filter(n => /Mind Stone|Wurmcoil|Sol Ring|Ornithopter/.test(n)).join('/')).join(' ') + ' | gy ' + S.map(s => s + '=' + H.z(s, 'graveyard').filter(n => /Mind Stone|Wurmcoil|Sol Ring|Ornithopter/.test(n)).join('/')).join(' '); },
    (a, d, e) => 'activated | bf ' + S.map(s => s + '=' + (s === a ? 'Wurmcoil Engine' : s === d ? 'Sol Ring' : '')).join(' ') + ' | gy ' + S.map(s => s + '=' + (s === a ? 'Mind Stone' : s === e ? 'Ornithopter' : '')).join(' ')],
  // AI on an opponent's side (nothing of its own to gain): the next player's Wurmcoil Engine out, their Ornithopter back
  ['Goblin Welder, an opponent\'s side: the next player sacrifices Wurmcoil Engine and gets back Ornithopter (their own graveyard)', (H, a, d) => {
    H.put(a + ':Goblin Welder'); H.put(d + ':Wurmcoil Engine'); H.put(d + ':Ornithopter', 'graveyard');
    H.activate(a + ':Goblin Welder');
    return 'bf ' + H.bf(d).filter(n => /Wurmcoil|Ornithopter/.test(n)).join('/') + ' | gy ' + H.z(d, 'graveyard').filter(n => /Wurmcoil|Ornithopter/.test(n)).join('/') + ' | mine ' + H.bf(a).filter(n => /Wurmcoil|Ornithopter|Wurm/.test(n)).length; },
    () => 'bf Ornithopter | gy Wurmcoil Engine | mine 0'],
  // the graveyard card leaves before the ability resolves: one target illegal, nothing happens (the Mind Stone stays)
  ['Goblin Welder, the Wurmcoil Engine leaves the graveyard in response: nothing is sacrificed, nothing returns', (H, a) => {
    H.put(a + ':Goblin Welder'); H.put(a + ':Mind Stone'); const w = H.put(a + ':Wurmcoil Engine', 'graveyard');
    H.t.running = true; H.activate(a + ':Goblin Welder', 0, { hold: true }); H.t.running = false; const st = H.t.stack.length; H.G(a).move(w, 'exile'); H.settle();
    return 'stack ' + st + ' bf ' + H.bf(a).filter(n => /Mind Stone|Wurmcoil/.test(n)).join('/') + ' | exile ' + H.z(a, 'exile').join('/'); },
    () => 'stack 1 bf Mind Stone | exile Wurmcoil Engine'],
  ['Goblin Welder, the Mind Stone is sacrificed in response: nothing returns', (H, a) => {
    H.put(a + ':Goblin Welder'); const m = H.put(a + ':Mind Stone'); H.put(a + ':Wurmcoil Engine', 'graveyard');
    H.t.running = true; H.activate(a + ':Goblin Welder', 0, { hold: true }); H.t.running = false; const st = H.t.stack.length; H.G(a).sacrifice(m); H.settle();
    return 'stack ' + st + ' bf ' + H.bf(a).filter(n => /Mind Stone|Wurmcoil/.test(n)).join('/') + ' | gy ' + H.z(a, 'graveyard').filter(n => /Mind Stone|Wurmcoil/.test(n)).join('/'); },
    () => 'stack 1 bf  | gy Wurmcoil Engine/Mind Stone'],
  // Plumb the Forbidden {1}{B}: "As an additional cost to cast this spell, you may sacrifice one or more creatures. When you do,
  // copy this spell for each creature sacrificed this way. You draw a card and lose 1 life." Two creatures sacrificed: the spell
  // and two copies resolve: the caster draws 3 and loses 3; nobody else does
  ['Plumb the Forbidden, two creatures sacrificed: three resolutions (draw 3, lose 3) for the caster only', (H, a) => {
    H.put(a + ':Memnite'); H.put(a + ':Ornithopter'); H.put(a + ':Hill Giant');
    H.G(a).pilot.chooseSacAny = (g, cands) => cands.filter(o => /Memnite|Ornithopter/.test(o.def.name));
    const hands = S.map(s => H.G(s).you.hand.length);
    H.cast(a + ':Plumb the Forbidden', { pool: ['B', 'C'] });
    return 'drew ' + S.map((s, i) => s + '=' + (H.G(s).you.hand.length - hands[i])).join(' ') + ' | life ' + life(H) + ' | bf ' + H.bf(a).filter(n => /Memnite|Ornithopter|Hill Giant/.test(n)).join('/'); },
    a => 'drew ' + S.map(s => s + '=' + (s === a ? 3 : 0)).join(' ') + ' | life ' + wantLife({ [a]: 37 }) + ' | bf Hill Giant'],
  ['Plumb the Forbidden, nothing sacrificed: one resolution, no copy', (H, a) => {
    H.put(a + ':Memnite'); H.G(a).pilot.chooseSacAny = () => [];
    const h0 = H.G(a).you.hand.length;
    H.cast(a + ':Plumb the Forbidden', { pool: ['B', 'C'] });
    return 'drew ' + (H.G(a).you.hand.length - h0) + ' life ' + H.G(a).you.life + ' memnite ' + H.bf(a).includes('Memnite'); },
    () => 'drew 1 life 39 memnite true'],
];
const PERSON = [
  ['Plumb the Forbidden (person): asked, sacrifices Memnite only: draws 2, loses 2', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('me:Memnite'); H.put('me:Ornithopter'); H.ans.sacrifice = ['Memnite'];
    const h0 = H.G('me').you.hand.length;
    H.cast('me:Plumb the Forbidden', { pool: ['B', 'C'] });
    return 'drew ' + (H.G('me').you.hand.length - h0) + ' life ' + H.G('me').you.life + ' bf ' + H.bf('me').filter(n => /Memnite|Ornithopter/.test(n)).join('/') + ' asked ' + H.asked.filter(x => /^sacrifice: /.test(x)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'drew 2 life 38 bf Ornithopter asked 1'],
  ['Goblin Welder (person): picks op2\'s Sol Ring, then is offered only op2\'s graveyard (Ornithopter, Wurmcoil; not op\'s Mind Stone), returns Wurmcoil Engine to op2', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('me:Goblin Welder'); H.put('op2:Sol Ring'); H.put('op2:Ornithopter', 'graveyard'); H.put('op2:Wurmcoil Engine', 'graveyard'); H.put('op:Solemn Simulacrum'); H.put('op:Mind Stone', 'graveyard');
    H.ans.targets = ['Sol Ring']; H.ans.swap_card = ['Wurmcoil Engine'];
    H.activate('me:Goblin Welder');
    const q = H.asked.find(x => /^swap_card/.test(x)) || '';
    return 'op2 bf ' + H.bf('op2').filter(n => /Sol Ring|Wurmcoil|Ornithopter/.test(n)).join('/') + ' gy ' + H.z('op2', 'graveyard').join('/') + ' | op ' + H.bf('op').filter(n => !/Forest/.test(n)).join('/') + ' | offered ' + q.replace(/^.*\[/, '[') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'op2 bf Wurmcoil Engine gy Ornithopter/Sol Ring | op Solemn Simulacrum | offered [Ornithopter, Wurmcoil Engine]'],
  ['March of Swirling Mist (person), pool U: exiles Counterspell and Brainstorm (X=4 allowed), targets op\'s Hill Giant and op2\'s Serra Angel: both phase out, mine stays', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('me:Counterspell', 'hand'); H.put('me:Brainstorm', 'hand'); H.put('op:Hill Giant'); H.put('op2:Serra Angel'); H.put('me:Llanowar Elves');
    H.ans.exile = ['Counterspell', 'Brainstorm']; H.ans.targets = ['Hill Giant', 'Serra Angel'];
    const o = H.cast('me:March of Swirling Mist', { pool: ['U'] });
    return (o ? 'cast' : 'not cast') + ' | exiled ' + ex(H, 'me') + ' | phased ' + S.map(s => s + '=' + (H.G(s).phased || []).map(x => x.def.name).join('/')).join(' ') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'cast | exiled Counterspell/Brainstorm | phased me= op=Hill Giant op2=Serra Angel'],
  ['March of Otherworldly Light (person), pool W: asked with only the white cards offered, exiles Swords to Plowshares: X=2, exiles op\'s Llanowar Elves', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('me:Swords to Plowshares', 'hand'); H.put('me:Path to Exile', 'hand'); H.put('me:Lightning Bolt', 'hand'); H.put('op:Llanowar Elves');
    H.ans.exile = ['Swords to Plowshares'];
    const o = H.cast('me:March of Otherworldly Light', { pool: ['W'], aim: 'op:Llanowar Elves' });
    const q = H.asked.filter(x => /^exile: /.test(x));
    return (o ? 'cast' : 'not cast') + ' | my exile ' + ex(H, 'me') + ' op exile ' + ex(H, 'op') + ' | asked ' + q.length + ' offered ' + (q[0] || '').replace(/^.*\[/, '[') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : ''); },
    'cast | my exile Swords to Plowshares op exile Llanowar Elves | asked 1 offered [Swords to Plowshares, Path to Exile]'],
  ['March of Otherworldly Light (person), pool W, exiles nothing: X=0, op\'s Hill Giant (mv 4) cannot be exiled', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('me:Swords to Plowshares', 'hand'); H.put('op:Hill Giant');
    H.ans.exile = [];
    const o = H.cast('me:March of Otherworldly Light', { pool: ['W'], aim: 'op:Hill Giant' });
    return 'my exile ' + ex(H, 'me') + ' giant ' + (H.bf('op').includes('Hill Giant') ? 'there' : 'gone') + ' hand ' + H.z('me', 'hand').filter(n => /Swords/.test(n)).length; },
    'my exile - giant there hand 1'],
];
const only = process.env.ROW;
let fails = 0, n = 0;
for (const [name, act, w0] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got; n++;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a], N3[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.stack; }
    const w = w0(a, NX[a], N3[a]);
    if (got !== w) { fails++; console.log(`FAIL ${name} [controller ${a}]\n  want: ${w}\n  got:  ${got}`); }
  }
}
for (const [name, act, w] of PERSON) {
  if (only && !name.includes(only)) continue;
  let got; n++;
  try { got = String(act()); } catch (e) { got = 'ERR ' + e.stack; }
  if (got !== w) { fails++; console.log(`FAIL ${name}\n  want: ${w}\n  got:  ${got}`); }
}
console.log(`sim-part-t187: ${n} checks, ${fails} failures`);
process.exit(fails ? 1 : 0);
