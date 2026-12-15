#!/usr/bin/env node
'use strict';
// Part test T127 (12 Dec): words:quantity shapes, one general reader per shape (read/amount.js, filter.js), played on the
// three-seat table of scripts/sim-seat-harness.js. Each row is played three times (the card's controller on me, op, op2; "d" is
// the next seat, "e" the third) with DIFFERENT boards for the two opponents, so a count of the wrong player or of every
// opponent shows. Life is given as the change for (controller, d, e).
// Shapes:
//   S1 "<N> life for each <noun> target opponent / target player controls" (Starlight, Renewing Dawn, Honorable Scout, Kithkin
//      Zealot, Divine Congregation): read/amount.js ppFamily who 'tp'; the player is a target of its own (115.1), chosen as the
//      spell or ability goes on the stack (effects.js handCountKey -> ctx.tpPick); filter.js counts that player's permanents.
//      Fault fixed: Divine Congregation ("You gain ..." filed as target_player) gave the life to the TARGET (read/gain_life.js
//      saysYou: the words' "you" is not rewritten to the chosen player, effects.js lifeSeats).
//   S2 "for each creature it devoured" (Marrow Chomper, Skullmulcher, Tar Fiend): the permanents the source devoured as it
//      entered (702.82b, Game#_entered obj.devoured), counted by filter.js ownAmount.
//   S3 "X/X ..., where X is the sacrificed creature's toughness / power" with the sacrifice in the activation COST (Geralf,
//      Visionary Stitcher; Ooze Garden): read and played (Game#activate ctx.sacrificed); the lock's amount probe now gives a
//      sacrifice-cost ability the sacrificed permanent, as play does (playtest-card-lock.js qtyGaps).
//   S4 "for each time you've / they've cast a commander from the command zone this game" (Font of Magic, Commander's
//      Insight "X plus an additional card for each ..."): that player's Game#cast you.commanderCasts (903.8's count).
//   S5 "the greatest mana value of a commander you / they own on the battlefield or in the command zone" (Visions of Dominance,
//      Imposing Grandeur): that player's own commanders in those zones; none there: 0. (Pod commanders: Grizzly Bears, mv 2.)
const { mk } = require('./sim-seat-harness');
const L = require('./playtest-card-lock');
const sim = require('../engine2/sim');
const cards = require('./fixtures/parts/t127-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASE = ['Gravedigger x3', 'Hill Giant x3', 'Memnite', 'Craw Wurm', 'Command Tower', 'Opt x3', 'Sol Ring', 'Ornithopter x3', 'Lightning Bolt', 'Goblin Piker x3', 'Divination x2'];
const put = (H, s, n, k) => { for (let i = 0; i < (k || 1); i++) H.put(s + ':' + n); };
const L0 = H => ({ me: H.G('me').you.life, op: H.G('op').you.life, op2: H.G('op2').you.life });
const dl = (H, a, l0) => { const d = NX[a], e = NX[d]; return 'dl ' + [a, d, e].map(s => H.G(s).you.life - l0[s]).join(','); };
const defOf = name => { const c = cards.find(x => x.name === name); return sim.loadDeck({ name: 'T', commander: name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === name); };
const gapOf = name => { const p = L.partsOf(defOf(name)); return p.has('words:quantity') ? 'gap' : 'read'; };
// d: 1 black creature + 1 red creature, e: 3 black creatures + 2 red creatures + 2 Mountains
const board = (H, d, e) => { put(H, d, 'Gravedigger'); put(H, d, 'Goblin Piker'); put(H, e, 'Gravedigger', 3); put(H, e, 'Goblin Piker', 2); put(H, e, 'Mountain', 2); };
const hand = (H, s, k) => { const g = H.G(s); for (const o of g.you.hand.slice()) g.move(o, 'library'); for (const o of g.you.library.filter(o => /^(Opt|Craw Wurm)$/.test(o.def.name)).slice(0, k)) g.move(o, 'hand'); };
const devour = (H, a, k) => { put(H, a, 'Ornithopter', k); H.G(a).pilot.chooseDevour = (g, c) => c.filter(o => o.def.name === 'Ornithopter'); };
const aimAt = (H, a, who) => { H.ans.target_player = who; H.ans.targets = who; };

const ROWS = [
  // ── S1: one target player's permanents ──
  ['Starlight: 3 life per black creature of the TARGET opponent', 'Starlight', (H, a, d, e) => { board(H, d, e); const l = L0(H); aimAt(H, a, d); H.cast(a + ':Starlight', { aim: 'player:' + d }); return dl(H, a, l); }, 'dl 3,0,0'],
  ['Starlight: aimed at the other opponent', 'Starlight', (H, a, d, e) => { board(H, d, e); H.G(e).you.life = 15; const l = L0(H); aimAt(H, a, e); H.cast(a + ':Starlight', { aim: 'player:' + e }); return dl(H, a, l); }, 'dl 9,0,0'],
  ['Renewing Dawn: 2 life per Mountain of the target opponent', 'Renewing Dawn', (H, a, d, e) => { board(H, d, e); H.G(e).you.life = 15; const l = L0(H); aimAt(H, a, e); H.cast(a + ':Renewing Dawn', { aim: 'player:' + e }); return dl(H, a, l); }, 'dl 4,0,0'],
  ['Renewing Dawn: a target with no Mountain gives nothing', 'Renewing Dawn', (H, a, d, e) => { board(H, d, e); H.G(d).you.life = 15; const l = L0(H); aimAt(H, a, d); H.cast(a + ':Renewing Dawn', { aim: 'player:' + d }); return dl(H, a, l); }, 'dl 0,0,0'],
  ['Honorable Scout: 2 life per black and/or red creature of the target opponent (ETB trigger)', 'Honorable Scout', (H, a, d, e) => { board(H, d, e); H.G(d).you.life = 15; const l = L0(H); aimAt(H, a, d); H.cast(a + ':Honorable Scout', { aim: 'player:' + d }); return dl(H, a, l); }, 'dl 4,0,0'],
  ['Kithkin Zealot: 1 life per black and/or red permanent of the target opponent', 'Kithkin Zealot', (H, a, d, e) => { board(H, d, e); H.G(e).you.life = 15; const l = L0(H); aimAt(H, a, e); H.cast(a + ':Kithkin Zealot', { aim: 'player:' + e }); return dl(H, a, l); }, 'dl 5,0,0'],
  ['Divine Congregation: YOU gain 2 per creature the target player controls', 'Divine Congregation', (H, a, d, e) => { board(H, d, e); H.G(d).you.life = 15; const l = L0(H); aimAt(H, a, d); H.cast(a + ':Divine Congregation', { aim: 'player:' + d }); return dl(H, a, l); }, 'dl 4,0,0'],
  ['Gideon, Champion of Justice +1: a loyalty counter per creature the TARGET opponent controls', 'Gideon, Champion of Justice', (H, a, d, e) => { board(H, d, e); H.G(e).you.life = 15; H.put(a + ':Gideon, Champion of Justice'); const l0 = H.ctr(a + ':Gideon, Champion of Justice', 'loyalty'); aimAt(H, a, e); H.activate(a + ':Gideon, Champion of Justice', 0, { loyalty: true, aim: 'player:' + e }); return 'loyalty +' + (H.ctr(a + ':Gideon, Champion of Justice', 'loyalty') - l0); }, 'loyalty +6'],
  // ── S2: what the source devoured ──
  ['Marrow Chomper: 2 life per creature it devoured', 'Marrow Chomper', (H, a, d, e) => { devour(H, a, 2); const l = L0(H); H.cast(a + ':Marrow Chomper'); return dl(H, a, l) + ' p11 ' + H.ctr(a + ':Marrow Chomper', '+1/+1'); }, 'dl 4,0,0 p11 4'],
  ['Marrow Chomper: devoured none, gains none', 'Marrow Chomper', (H, a, d, e) => { H.G(a).pilot.chooseDevour = () => []; put(H, a, 'Ornithopter'); const l = L0(H); H.cast(a + ':Marrow Chomper'); return dl(H, a, l); }, 'dl 0,0,0'],
  ['Skullmulcher: a card per creature it devoured', 'Skullmulcher', (H, a, d, e) => { devour(H, a, 3); hand(H, a, 0); H.cast(a + ':Skullmulcher'); return 'drew ' + H.G(a).you.hand.length; }, 'drew 3'],
  ['Tar Fiend: the TARGET player discards one per creature it devoured', 'Tar Fiend', (H, a, d, e) => { devour(H, a, 2); hand(H, d, 3); hand(H, e, 3); aimAt(H, a, d); H.cast(a + ':Tar Fiend', { aim: 'player:' + d }); return 'hands ' + [d, e].map(s => H.G(s).you.hand.length).join(','); }, 'hands 1,3'],
  // ── S3: the permanent sacrificed to pay the cost ──
  ['Geralf: an X/X Zombie, X = the sacrificed creature\'s toughness', 'Geralf, Visionary Stitcher', (H, a, d, e) => { put(H, a, 'Geralf, Visionary Stitcher'); put(H, a, 'Craw Wurm'); H.ans.sacrifice = ['Craw Wurm']; H.G(a).pilot.chooseSacrifice = (g, c) => c.filter(o => o.def.name === 'Craw Wurm').slice(0, 1); const r = H.activate(a + ':Geralf, Visionary Stitcher', 0, { pool: ['U'] }); const z = H.G(a).bf.find(o => o.isToken); return r + ' ' + (z ? H.G(a).chars(z).power + '/' + H.G(a).chars(z).toughness : 'no token') + ' wurm ' + (H.G(a).you.graveyard.some(o => o.def.name === 'Craw Wurm') ? 'gy' : 'bf'); }, 'true 4/4 wurm gy'],
  ['Ooze Garden: an X/X Ooze, X = the sacrificed creature\'s power', 'Ooze Garden', (H, a, d, e) => { put(H, a, 'Ooze Garden'); put(H, a, 'Craw Wurm'); H.ans.sacrifice = ['Craw Wurm']; H.G(a).pilot.chooseSacrifice = (g, c) => c.filter(o => o.def.name === 'Craw Wurm').slice(0, 1); H.G(a).phase = 'main1'; const r = H.activate(a + ':Ooze Garden', 0, { pool: ['G', 'C'] }); const z = H.G(a).bf.find(o => o.isToken); return r + ' ' + (z ? H.G(a).chars(z).power + '/' + H.G(a).chars(z).toughness : 'no token'); }, 'true 6/6'],
  ['Geralf: read', 'Geralf, Visionary Stitcher', () => gapOf('Geralf, Visionary Stitcher'), 'read'],
  ['Ooze Garden: read', 'Ooze Garden', () => gapOf('Ooze Garden'), 'read'],
  ['Font of Magic: read', 'Font of Magic', () => gapOf('Font of Magic'), 'read'],
  ['Imposing Grandeur: read', 'Imposing Grandeur', () => gapOf('Imposing Grandeur'), 'read'],
  ['Marrow Chomper: read', 'Marrow Chomper', () => gapOf('Marrow Chomper'), 'read'],
  // ── S4: commander casts from the command zone ──
  ['Font of Magic: {1} less per commander cast of ITS CONTROLLER', 'Font of Magic', (H, a, d, e) => { put(H, a, 'Font of Magic'); H.G(a).you.commanderCasts = 2; H.G(d).you.commanderCasts = 0; const can = s => { const g = H.G(s); const o = H.put(s + ':Divination', 'hand'); g.you.pool.push('U'); H.t.active = g; g.phase = 'main1'; const r = !!g.castable(o, 'hand'); g.you.pool.length = 0; return r ? 'yes' : 'no'; }; return can(a) + ',' + can(d); }, 'yes,no'],
  ['Font of Magic: one cast is not enough for {2}', 'Font of Magic', (H, a, d, e) => { put(H, a, 'Font of Magic'); H.G(a).you.commanderCasts = 1; const g = H.G(a); const o = H.put(a + ':Divination', 'hand'); g.you.pool.push('U'); H.t.active = g; g.phase = 'main1'; const r = !!g.castable(o, 'hand'); g.you.pool.length = 0; return r ? 'yes' : 'no'; }, 'no'],
  ['Commander\'s Insight: the TARGET draws X plus its own commander casts', 'Commander\'s Insight', (H, a, d, e) => { hand(H, a, 0); hand(H, d, 0); hand(H, e, 0); H.G(a).you.commanderCasts = 4; H.G(d).you.commanderCasts = 2; H.G(e).you.commanderCasts = 5; aimAt(H, a, d); H.cast(a + ':Commander\'s Insight', { aim: 'player:' + d, x: 1 }); return 'hands ' + [a, d, e].map(s => H.G(s).you.hand.length).join(','); }, 'hands 0,3,0'],
  ['Jirina Kudro: a Soldier per commander cast of its controller', 'Jirina Kudro', (H, a, d, e) => { H.G(a).you.commanderCasts = 3; H.G(d).you.commanderCasts = 1; H.cast(a + ':Jirina Kudro'); return 'soldiers ' + H.bf(a).filter(x => /Soldier/.test(x)).length; }, 'soldiers 3'],
  // ── S5: greatest mana value of a commander you own ──
  ['Imposing Grandeur: each player draws by THEIR OWN commander (d\'s is in the graveyard)', 'Imposing Grandeur', (H, a, d, e) => { for (const s of [a, d, e]) hand(H, s, 1); H.G(d).move(H.G(d).commander, 'graveyard'); H.ans.yesno = true; for (const s of [a, d, e]) if (s !== 'me') H.G(s).pilot.chooseMay = () => true; H.cast(a + ':Imposing Grandeur'); return 'hands ' + [a, d, e].map(s => H.G(s).you.hand.length).join(','); }, 'hands 2,0,2'],
  ['Visions of Dominance: flashback {X} less, X = your commander\'s mana value', 'Visions of Dominance', (H, a, d, e) => { H.G(e).move(H.G(e).commander, 'battlefield');   /* (T323: a creature to target, 601.2c) */ const can = (s, gone) => { const g = H.G(s); if (gone) g.move(g.commander, 'graveyard'); const o = H.put(s + ':Visions of Dominance', 'graveyard'); for (const m of 'GGCCCCCC') g.you.pool.push(m); H.t.active = g; g.phase = 'main1'; const r = !!g.castable(o, 'flashback'); g.you.pool.length = 0; return r ? 'yes' : 'no'; }; return can(a, false) + ',' + can(d, true); }, 'yes,no'],
  ['Starlight: read', 'Starlight', () => gapOf('Starlight'), 'read'],
  ['Kithkin Zealot: read', 'Kithkin Zealot', () => gapOf('Kithkin Zealot'), 'read'],
];

let pass = 0, fail = 0;
const only = process.argv[2];
for (const [label, card, fn, want] of ROWS) {
  if (only && !label.includes(only)) continue;
  for (const a of S) {
    const d = NX[a], e = NX[d];
    const H = mk({ me: BASE.concat([card]), op: BASE.concat([card]), op2: BASE.concat([card]) }, { ai: a !== 'me', cards });
    let got; try { got = String(fn(H, a, d, e)); } catch (err) { got = 'THROW ' + err.message; }
    const sk = H.skips().filter(x => new RegExp(card.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(x));
    if (got === want && !sk.length) pass++; else { fail++; console.log('FAIL', label, '[' + a + ']', 'got', JSON.stringify(got), 'want', JSON.stringify(want), sk.join(' ; ')); }
  }
}
console.log('sim-part-t127: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
