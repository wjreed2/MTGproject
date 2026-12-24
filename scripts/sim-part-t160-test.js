#!/usr/bin/env node
'use strict';
// T160: house-deck cards the card lock held as "never saw this work" (the sparring games rarely reach the line), played by
// name at three seats (me, op, op2: each seat the caster once), plus the silent faults found while playing them.
// Rows: scripts/fixtures/parts/t160-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t160-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = ['Windbrisk Heights', 'Steel Hellkite', 'Orzhov Advokist', 'Reconnaissance', 'Thieving Skydiver', 'Kellogg, Dangerous Mind', 'Kozilek, the Great Distortion', 'Single Combat', 'Take the Bait', 'Court of Vantress', 'Hill Giant', 'Raging Goblin', 'Sol Ring', 'Wind Drake', 'Lightning Bolt', 'Divination', 'Bonesplitter', 'Ornithopter', 'Llanowar Elves', 'Shock', 'Serra Angel', 'Plains x4', 'Grizzly Bears x2'];
const upkeep = (H, a) => { const g = H.G(a); H.t.active = g; g.phase = 'upkeep'; g.emit('upkeep'); H.settle(); g.phase = 'main1'; };
// a response on another player's turn (priority hook): activate `name`'s ability k, or cast `name` from hand, once `when` holds
const actResp = (H, a, name, k, when) => { let used = false; H.resp[a] = (gg, v) => { if (used || (when && !when(gg, v))) return null; const ob = H.ref(a + ':' + name).o; const rec = ob.def.activated[k || 0]; const info = gg.activatable(ob, rec); if (!info) return null; used = true; return { obj: ob, rec, info, ability: true }; }; };
const castResp = (H, a, name, when) => { let used = false; H.resp[a] = (gg, v) => { if (used || !when(gg, v)) return null; const ob = H.find(a + ':' + name, ['hand']); for (const m of 'WUBRG'.split('').flatMap(c => Array(4).fill(c))) gg.you.pool.push(m); const info = gg.castable(ob, 'hand'); if (!info) { gg.you.pool.length = 0; return null; } used = true; return { obj: ob, info }; }; };
const topN = (H, a, name) => { const g = H.G(a); const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
// Windbrisk Heights with Serra Angel hidden (the only nonland in the top four), then a turn attacking with n creatures and
// the {W}, {T} ability in main 2
const windbrisk = (H, a, d, n) => {
  const g = H.G(a); topN(H, a, 'Serra Angel');
  for (let i = 1; i < 4; i++) { const o = g.you.library.find((x, j) => j >= i && x.def.isLand); if (o) { g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.splice(i, 0, o); } }
  const w = H.put(a + ':Windbrisk Heights', 'hand'); H.t.active = g; g.playLand(w); H.settle();
  const ats = ['Hill Giant', 'Raging Goblin', 'Grizzly Bears'].slice(0, n).map(x => { H.put(a + ':' + x); return [a + ':' + x, d]; });
  let r; H.turn(a, { attack: ats, main2: () => { H.ref(a + ':Windbrisk Heights').o.tapped = false; r = H.activate(a + ':Windbrisk Heights', 0, { pool: ['W'], keepTurn: true }); } });
  return 'hidden ' + H.z(a, 'exile') + ' act ' + r + ' bf ' + H.bf(a).filter(x => /Angel|Windbrisk/.test(x));
};
const kellogg = (H, a, d, attacks, after) => {
  H.put(a + ':Kellogg, Dangerous Mind'); const v = H.put(d + ':Serra Angel');
  for (let i = 0; i < attacks; i++) H.turn(a, { attack: [[a + ':Kellogg, Dangerous Mind', d]] });
  let r; H.turn(a, { main1: () => { r = H.activate(a + ':Kellogg, Dangerous Mind', 0, { aim: v, keepTurn: true }); } });
  let out = 'act ' + r + ' ' + H.bf(a) + ' | ' + H.bf(d);
  if (after) { H.G(a).sacrifice(H.ref(a + ':Kellogg, Dangerous Mind').o); H.settle(); out += ' | Kellogg gone: ' + H.bf(a) + ' | ' + H.bf(d); }
  return out;
};
const ROWS = [
  // Single Combat: "Each player chooses a creature or planeswalker they control, then sacrifices the rest. Players can't cast creature or planeswalker spells until the end of your next turn."
  // Fixed on the way (pilot.js keepValue): the AI kept its WORST creature, a permanent in play being marked down as "cannot be cast soon".
  ['Single Combat: each player keeps its best creature, the rest die, a noncreature stays', (H, a, d) => { H.put(a + ':Hill Giant'); H.put(a + ':Raging Goblin'); H.put(a + ':Serra Angel'); H.put(d + ':Wind Drake'); H.put(d + ':Raging Goblin'); H.put(d + ':Sol Ring'); H.cast(a + ':Single Combat'); return H.bf(a) + ' | ' + H.bf(d); }, 'Serra Angel | Wind Drake,Sol Ring'],
  ['Single Combat: no creature spells for anyone until the end of my next turn, other spells fine', (H, a, d) => { H.cast(a + ':Single Combat'); const r = ['now me ' + !!H.cast(a + ':Grizzly Bears') + ' opp ' + !!H.cast(d + ':Raging Goblin') + ' sorcery ' + !!H.cast(d + ':Divination')]; H.turn(d, {}); H.turn(a, { main1: () => { r.push('my next turn opp ' + !!H.cast(d + ':Wind Drake', { keepTurn: true }) + ' me ' + !!H.cast(a + ':Hill Giant', { keepTurn: true })); } }); H.turn(d, { main1: () => r.push('after ' + !!H.cast(d + ':Ornithopter', { keepTurn: true })) }); return r.join(' '); }, 'now me false opp false sorcery true my next turn opp false me false after true'],
  // Kozilek, the Great Distortion: "Discard a card with mana value X: Counter target spell with mana value X."
  ['Kozilek: discards a one-drop to counter a one-mana spell', (H, a, d) => { const k = H.put(a + ':Kozilek, the Great Distortion'); H.put(a + ':Shock', 'hand'); H.put(a + ':Divination', 'hand'); actResp(H, a, 'Kozilek, the Great Distortion', 0, (gg, v) => !!v.top && v.top.g !== gg); H.cast(d + ':Lightning Bolt', { aim: k }); return 'my gy ' + H.z(a, 'graveyard') + ' hand ' + H.z(a, 'hand') + ' | opp gy ' + H.z(d, 'graveyard') + ' | ' + H.bf(a); }, 'my gy Shock hand Divination | opp gy Lightning Bolt | Kozilek, the Great Distortion'],
  // Kellogg, Dangerous Mind: "Whenever Kellogg attacks, create a Treasure token. Sacrifice five Treasures: Gain control of target creature for as long as you control Kellogg. Activate only as a sorcery."
  ['Kellogg: five attacks, five Treasures, sacrificed for the opponent\'s creature; it goes back when Kellogg leaves', (H, a, d) => kellogg(H, a, d, 5, true), 'act true Kellogg, Dangerous Mind,Serra Angel |  | Kellogg gone:  | Serra Angel'],
  ['Kellogg: three Treasures cannot pay', (H, a, d) => kellogg(H, a, d, 3, false), 'act null Kellogg, Dangerous Mind,Treasure,Treasure,Treasure | Serra Angel'],
  // Steel Hellkite: "{X}: Destroy each nonland permanent with mana value X whose controller was dealt combat damage by this creature this turn."
  ['Steel Hellkite: X=1 after hitting a player: that player\'s one-drops die, not its four-drop, not another player\'s one-drop', (H, a, d) => { H.put(a + ':Steel Hellkite'); H.put(d + ':Sol Ring'); H.put(d + ':Llanowar Elves'); H.put(d + ':Hill Giant'); H.put(N3[a] + ':Sol Ring'); H.turn(a, { attack: [[a + ':Steel Hellkite', d]], main2: () => { H.activate(a + ':Steel Hellkite', 1, { x: 1, pool: ['C'], keepTurn: true }); } }); return H.bf(d) + ' | ' + H.bf(N3[a]) + ' | hit ' + (40 - H.G(d).you.life); }, 'Hill Giant | Sol Ring | hit 5'],
  // Thieving Skydiver: "Kicker {X}. When this creature enters, if it was kicked, gain control of target artifact with mana value X or less. If that artifact is an Equipment, attach it to this creature."
  // Fixed on the way (filter.js W(48)): "If that artifact is an Equipment" asked about the Skydiver itself (its own enters trigger's object), so nothing was attached.
  ['Thieving Skydiver: kicked X=1 takes an Equipment and wears it', (H, a, d) => { H.put(d + ':Bonesplitter'); H.cast(a + ':Thieving Skydiver', { kicked: true, x: 1 }); const b = H.ref(a + ':Bonesplitter').o; return H.bf(a) + ' | ' + H.bf(d) + ' | ' + H.pt(a + ':Thieving Skydiver') + ' on ' + (b && b.attachedTo ? b.attachedTo.def.name : '-'); }, 'Thieving Skydiver,Bonesplitter |  | 4/1 on Thieving Skydiver'],
  ['Thieving Skydiver: kicked X=1 takes Sol Ring (not an Equipment: nothing attached), not a five-drop', (H, a, d) => { H.put(d + ':Sol Ring'); H.put(d + ':Serra Angel'); H.cast(a + ':Thieving Skydiver', { kicked: true, x: 1 }); return H.bf(a) + ' | ' + H.bf(d) + ' | ' + H.pt(a + ':Thieving Skydiver'); }, 'Thieving Skydiver,Sol Ring | Serra Angel | 2/1'],
  ['Thieving Skydiver: not kicked: nothing taken', (H, a, d) => { H.put(d + ':Bonesplitter'); H.cast(a + ':Thieving Skydiver', { pool: ['U', 'C'] }); return H.bf(a) + ' | ' + H.bf(d); }, 'Thieving Skydiver | Bonesplitter'],
  // Orzhov Advokist: "At the beginning of your upkeep, each player may put two +1/+1 counters on a creature they control. If a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn."
  // Fixed on the way (effects.js restriction 'vow' + Game#mayAttackAt vowBar): the attack ban was a silent no-op.
  ['Orzhov Advokist: a player who took the counters cannot attack me until my next turn', (H, a, d) => { H.put(a + ':Orzhov Advokist'); H.put(d + ':Hill Giant'); upkeep(H, a); const r = H.pt(a + ':Orzhov Advokist') + ' ' + H.pt(d + ':Hill Giant'); H.turn(d, { attack: [[d + ':Hill Giant', a]] }); return r + ' me hit ' + (40 - H.G(a).you.life); }, '3/6 5/5 me hit 0'],
  ['Orzhov Advokist: a player with no creature at my upkeep can attack me; the ban covers a creature that entered later; it ends at my next turn', (H, a, d) => { H.put(a + ':Orzhov Advokist'); H.put(d + ':Hill Giant'); upkeep(H, a); const o3 = N3[a]; H.put(o3 + ':Grizzly Bears'); H.put(d + ':Raging Goblin'); H.turn(o3, { attack: [[o3 + ':Grizzly Bears', a]] }); const l1 = H.G(a).you.life; H.turn(d, { attack: [[d + ':Raging Goblin', a]] }); const l2 = H.G(a).you.life; H.G(a).move(H.ref(a + ':Orzhov Advokist').o, 'graveyard'); H.turn(a, {}); H.turn(d, { attack: [[d + ':Hill Giant', a]] }); return 'bears ' + (40 - l1) + ' goblin ' + (l1 - l2) + ' after my turn ' + (l2 - H.G(a).you.life); }, 'bears 2 goblin 0 after my turn 5'],
  // Reconnaissance: "{0}: Remove target attacking creature you control from combat and untap it."
  ['Reconnaissance: after blocks my attacker leaves combat untapped and deals no damage', (H, a, d) => { H.put(a + ':Reconnaissance'); H.put(a + ':Hill Giant'); actResp(H, a, 'Reconnaissance', 0, gg => gg.table.step === 'blockers'); H.turn(a, { attack: [[a + ':Hill Giant', d]] }); return 'hit ' + (40 - H.G(d).you.life) + ' ' + H.bf(a); }, 'hit 0 Reconnaissance,Hill Giant'],
  // Take the Bait: "Cast this spell only during combat on an opponent's turn. Prevent all combat damage that would be dealt to you and planeswalkers you control this turn. Untap all attacking creatures and goad them. After this phase, there is an additional combat phase."
  // Fixed on the way (effects.js tapUntap): "untap all attacking creatures and goad them" goaded nothing.
  ['Take the Bait: no damage to me, the attackers are goaded and attack the other player in the extra combat', (H, a, d) => { H.put(d + ':Hill Giant'); H.put(d + ':Raging Goblin'); H.put(a + ':Take the Bait', 'hand'); castResp(H, a, 'Take the Bait', gg => gg.table.step === 'attackers'); H.turn(d, { attack: [[d + ':Hill Giant', a], [d + ':Raging Goblin', a]] }); const o = H.ref(d + ':Hill Giant').o; return 'me hit ' + (40 - H.G(a).you.life) + ' other hit ' + (40 - H.G(N3[a]).you.life) + ' goaded by me ' + !!(o.goad && o.goad.by === H.G(a)) + ' gy ' + H.z(a, 'graveyard'); }, 'me hit 0 other hit 4 goaded by me true gy Take the Bait'],
  ['Take the Bait: not castable in my own main phase', (H, a) => String(!!H.cast(a + ':Take the Bait')), 'false'],
  // Windbrisk Heights: "Hideaway 4 ... {W}, {T}: You may play the exiled card without paying its mana cost if you attacked with three or more creatures this turn."
  ['Windbrisk Heights: three attackers: the hidden card is played free', (H, a, d) => windbrisk(H, a, d, 3), 'hidden  act true bf Windbrisk Heights(T),Serra Angel'],
  ['Windbrisk Heights: two attackers: it stays hidden', (H, a, d) => windbrisk(H, a, d, 2), 'hidden Serra Angel act true bf Windbrisk Heights(T)'],
  // Court of Vantress: "At the beginning of your upkeep, choose up to one other target enchantment or artifact. If you're the monarch, you may create a token that's a copy of it. If you're not the monarch, you may have this enchantment become a copy of it, except it has this ability."
  ['Court of Vantress: the monarch gets a token copy', (H, a, d) => { H.put(a + ':Court of Vantress'); H.put(d + ':Bonesplitter'); upkeep(H, a); return H.G(a).you.monarch + ' ' + H.bf(a) + ' | ' + H.bf(d); }, 'true Court of Vantress,Bonesplitter | Bonesplitter'],
  ['Court of Vantress: not the monarch it becomes a copy and keeps the ability (next upkeep as monarch: a token copy)', (H, a, d) => { H.put(a + ':Court of Vantress'); H.put(d + ':Sol Ring'); H.G(a).you.monarch = false; H.G(d).you.monarch = true; upkeep(H, a); const r = H.bf(a) + ''; H.G(d).you.monarch = false; H.G(a).you.monarch = true; H.put(d + ':Bonesplitter'); H.G(d).move(H.ref(d + ':Sol Ring').o, 'graveyard'); upkeep(H, a); return r + ' then ' + H.bf(a) + ' | ' + H.bf(d); }, 'Sol Ring then Sol Ring,Bonesplitter | Bonesplitter'],
];
const only = process.env.ROW;
let fails = 0;
for (const [name, act, want] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    if (got !== want) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
console.log(`sim-part-t160: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
