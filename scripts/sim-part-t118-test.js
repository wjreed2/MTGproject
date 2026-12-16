#!/usr/bin/env node
'use strict';
// Part test T118 (12 Dec): AMOUNTS AND CONDITIONS THAT NAME ONE PLAYER on verified cards ("target opponent", "target player",
// "that player", "defending player", "they", "each opponent" per player, "the chosen player"), played on the three-seat table
// of scripts/sim-seat-harness.js. Each row is played three times (the card's controller on me, op, op2; "d" is the next seat,
// "e" the third) with DIFFERENT boards for the two opponents, so a count of the wrong player or of every opponent shows.
// Life is given as the change for (controller, d, e). Faults fixed here (by rule):
//   Cavern-Hoard Dragon / Mana Cache: "for each artifact that player controls" filed as every opponent's: read/amount.js parse
//     reads "that player / defending player / they" counts per player (the event's player, 109.5);
//   Emissary of Hope: "you gain 1 life for each artifact that player controls" counted the gainer's (effects.js lifeAmount);
//   Borrowing 100,000 Arrows / Sting: "for each <noun> target opponent controls" counted every opponent's with no target chosen
//     (effects.js handCountKey makes that player a target, 115.1; filter.js counts that player's battlefield);
//   Recurring Insight: "Draw cards equal to the number of cards in target opponent's hand": the TARGET drew (read/draw.js: an
//     imperative "Draw" is the controller's) and nobody was chosen for the count;
//   Bandit's Talent: "at the beginning of each opponent's upkeep, if that player has …, they lose 2 life": every opponent lost
//     (read/lose_life.js: "they" is that player).
// Detector (playtest-card-lock.js whoAmountGap, words:quantity): a count naming a chosen player with no player chosen for it
// (Reap "as you cast this spell", Spoils of Evil's graveyard, Nyxathid's chosen player), or "that player" read as a sum.
const { mk } = require('./sim-seat-harness');
const L = require('./playtest-card-lock');
const sim = require('../engine2/sim');
const cards = require('./fixtures/parts/t118-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASE = ['Gravedigger x3', 'Hill Giant x3', 'Memnite', 'Craw Wurm', 'Command Tower', 'Opt x3', 'Sol Ring', 'Ornithopter x3', 'Lightning Bolt'];
const put = (H, s, n, k) => { for (let i = 0; i < (k || 1); i++) H.put(s + ':' + n); };
const gy = (H, s, n) => H.G(s).move(H.find(s + ':' + n), 'graveyard');
const hand = (H, s, k) => { const g = H.G(s); for (const o of g.you.hand.slice()) g.move(o, 'library'); for (const o of g.you.library.filter(o => /^(Opt|Memnite|Craw Wurm)$/.test(o.def.name)).slice(0, k)) g.move(o, 'hand'); };
const hl = (H, s) => H.G(s).you.hand.length;
const L0 = H => ({ me: H.G('me').you.life, op: H.G('op').you.life, op2: H.G('op2').you.life });
const dl = (H, a, l0) => { const d = NX[a], e = NX[d]; return 'dl ' + [a, d, e].map(s => H.G(s).you.life - l0[s]).join(','); };
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const defOf = name => { const c = cards.find(x => x.name === name); return sim.loadDeck({ name: 'T', commander: name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === name); };
const gapOf = name => { const p = L.partsOf(defOf(name)); return p.has('words:quantity') ? 'gap' : 'read'; };

const ROWS = [
  // ── fixed: one player's count ──
  ['Cavern-Hoard Dragon: a Treasure per artifact THAT player controls', 'Cavern-Hoard Dragon', (H, a, d, e) => { put(H, a, 'Cavern-Hoard Dragon'); put(H, d, 'Sol Ring'); put(H, e, 'Ornithopter', 3); H.turn(a, { attack: [[a + ':Cavern-Hoard Dragon', d]] }); return 'treasures ' + n(H, a, /Treasure/); }, 'treasures 1'],
  ['Cavern-Hoard Dragon: the other opponent hit', 'Cavern-Hoard Dragon', (H, a, d, e) => { put(H, a, 'Cavern-Hoard Dragon'); put(H, d, 'Sol Ring'); put(H, e, 'Ornithopter', 3); H.turn(a, { attack: [[a + ':Cavern-Hoard Dragon', e]] }); return 'treasures ' + n(H, a, /Treasure/); }, 'treasures 3'],
  ['Emissary of Hope: you gain 1 per artifact the damaged player controls', 'Emissary of Hope', (H, a, d, e) => { put(H, a, 'Emissary of Hope'); put(H, d, 'Sol Ring'); put(H, e, 'Ornithopter', 3); const l = L0(H); H.turn(a, { attack: [[a + ':Emissary of Hope', d]] }); return dl(H, a, l); }, 'dl 1,-2,0'],
  ['Mana Cache: charge counters for THAT player\'s untapped lands', 'Mana Cache', (H, a, d, e) => { put(H, a, 'Mana Cache'); put(H, d, 'Island'); put(H, e, 'Island', 3); H.turn(d); return 'charge ' + H.ctr(a + ':Mana Cache', 'charge'); }, 'charge 1'],
  ['Borrowing 100,000 Arrows: tapped creatures of the TARGET opponent', 'Borrowing 100,000 Arrows', (H, a, d, e) => { put(H, d, 'Hill Giant'); H.ref(d + ':Hill Giant').o.tapped = true; put(H, e, 'Ornithopter', 3); for (const o of H.G(e).bf) o.tapped = true; hand(H, a, 0); H.ans.target_player = d; H.cast(a + ':Borrowing 100,000 Arrows', { aim: 'player:' + d }); return 'drew ' + hl(H, a); }, 'drew 1'],
  // (the person's seat has no live driver here: Game#targetOpp's default is the lowest life, so the other opponent is lowered)
  ['Borrowing 100,000 Arrows: aimed at the other opponent', 'Borrowing 100,000 Arrows', (H, a, d, e) => { put(H, d, 'Hill Giant'); H.ref(d + ':Hill Giant').o.tapped = true; put(H, e, 'Ornithopter', 3); for (const o of H.G(e).bf) o.tapped = true; hand(H, a, 0); H.G(e).you.life = 35; H.ans.target_player = e; H.cast(a + ':Borrowing 100,000 Arrows', { aim: 'player:' + e }); return 'drew ' + hl(H, a); }, 'drew 3'],
  ['Sting: hone counters for the target opponent\'s creatures', 'Sting, Bilbo\'s Sword', (H, a, d, e) => { put(H, d, 'Hill Giant'); put(H, e, 'Memnite'); put(H, e, 'Craw Wurm'); H.ans.target_player = d; H.cast(a + ':Sting, Bilbo\'s Sword', { aim: 'player:' + d }); return 'hone ' + H.ctr(a + ':Sting, Bilbo\'s Sword', 'hone'); }, 'hone 1'],
  ['Recurring Insight: YOU draw, as many as the target opponent\'s hand', 'Recurring Insight', (H, a, d, e) => { hand(H, a, 0); hand(H, d, 1); hand(H, e, 3); H.ans.target_player = d; H.cast(a + ':Recurring Insight', { aim: 'player:' + d }); return 'hands ' + [a, d, e].map(s => hl(H, s)).join(','); }, 'hands 1,1,3'],
  ['Borrowed Knowledge: draw as many as the target opponent\'s hand', 'Borrowed Knowledge', (H, a, d, e) => { hand(H, a, 0); hand(H, d, 1); hand(H, e, 3); H.ans.target_player = d; H.cast(a + ':Borrowed Knowledge', { aim: 'player:' + d, modes: [0] }); return 'hands ' + [a, d, e].map(s => hl(H, s)).join(','); }, 'hands 1,1,3'],
  ['Bandit\'s Talent level 2: only the opponent whose upkeep it is loses 2', 'Bandit\'s Talent', (H, a, d, e) => { const o = H.put(a + ':Bandit\'s Talent'); o.level = 2; H.G(a).dirty(); hand(H, d, 0); hand(H, e, 3); const l = L0(H); H.turn(e); const r1 = dl(H, a, l); H.turn(d); return r1 + ' / ' + dl(H, a, l); }, 'dl 0,0,0 / dl 0,-2,0'],
  // ── detector: no player chosen for the count (words:quantity) ──
  // (T326: read since; its X is its own number of targets, counted as it is cast with the target opponent's permanents: effects.js
  // asCastTargets; played in sim-part-t326-test.js)
  ['Reap: X counted for the target opponent as it is cast: read', 'Reap', () => gapOf('Reap'), 'read'],
  // (T326: read since: read/amount.js counts the one target opponent's graveyard (filter.js pp, the ability's target player);
  // play rows in sim-part-t326-test.js)
  ['Spoils of Evil: the target opponent\'s graveyard: read', 'Spoils of Evil', () => gapOf('Spoils of Evil'), 'read'],
  // (T326: read since: read/amount.js 'chosenCards' counts the one player Nyxathid chose; play rows in sim-part-t326-test.js)
  ['Nyxathid: the chosen player\'s hand: read (the one chosen player)', 'Nyxathid', () => gapOf('Nyxathid'), 'read'],
  ['Jeska\'s Will: the hand count has its own target: read', 'Jeska\'s Will', () => gapOf('Jeska\'s Will'), 'read'],
  ['Clone Legion: the effect\'s own target player: read', 'Clone Legion', () => gapOf('Clone Legion'), 'read'],
  // ── sound (asserted, unchanged) ──
  ['Jeska\'s Will: {R} per card in the target opponent\'s hand', 'Jeska\'s Will', (H, a, d, e) => { const g = H.G(a); hand(H, d, 1); hand(H, e, 3); H.ans.target_player = d; H.cast(a + ':Jeska\'s Will', { aim: 'player:' + d, modes: [0], keepPool: true, pool: 'RCC' }); const p = g.you.pool.join(''); g.you.pool.length = 0; return 'pool ' + p; }, 'pool R'],
  ['Villainous Wrath: target loses one per creature IT controls', 'Villainous Wrath', (H, a, d, e) => { put(H, d, 'Hill Giant'); put(H, e, 'Hill Giant', 3); const l = L0(H); H.ans.target_player = d; H.cast(a + ':Villainous Wrath', { aim: 'player:' + d }); return dl(H, a, l); }, 'dl 0,-1,0'],
  ['Will of the Mardu: Warriors per creature the target controls', 'Will of the Mardu', (H, a, d, e) => { put(H, d, 'Hill Giant'); put(H, e, 'Hill Giant', 3); H.ans.target_player = d; H.cast(a + ':Will of the Mardu', { aim: 'player:' + d, modes: [0] }); return 'warriors ' + n(H, a, /Warrior/); }, 'warriors 1'],
  ['Clone Legion: copies of the target player\'s creatures only', 'Clone Legion', (H, a, d, e) => { put(H, d, 'Hill Giant'); put(H, e, 'Hill Giant', 3); H.ans.target_player = d; H.cast(a + ':Clone Legion', { aim: 'player:' + d }); return 'giants ' + n(H, a, /Hill Giant/); }, 'giants 1'],
  ['Peer into the Abyss: the target draws half its library, loses half its life', 'Peer into the Abyss', (H, a, d, e) => { const l = L0(H); H.ans.target_player = d; H.cast(a + ':Peer into the Abyss', { aim: 'player:' + d }); return dl(H, a, l) + ' hand ' + hl(H, d) + ' other ' + hl(H, e); }, 'dl 0,-20,0 hand 40 other 0'],
  ['Price of Progress: each player by their own nonbasic lands', 'Price of Progress', (H, a, d, e) => { put(H, d, 'Command Tower'); const l = L0(H); H.cast(a + ':Price of Progress'); return dl(H, a, l); }, 'dl 0,-2,0'],
  ['Sunspine Lynx: each player by their own nonbasic lands', 'Sunspine Lynx', (H, a, d, e) => { put(H, d, 'Command Tower'); const l = L0(H); H.cast(a + ':Sunspine Lynx'); return dl(H, a, l); }, 'dl 0,-1,0'],
  ['Crackling Doom: each opponent sacrifices its OWN greatest power', 'Crackling Doom', (H, a, d, e) => { put(H, d, 'Hill Giant'); put(H, d, 'Craw Wurm'); put(H, e, 'Memnite'); put(H, e, 'Hill Giant'); H.cast(a + ':Crackling Doom'); return H.bf(d).join('/') + ' ; ' + H.bf(e).join('/'); }, 'Hill Giant ; Memnite'],
  ['Generous Plunderer: damage = artifacts the defending player controls', 'Generous Plunderer', (H, a, d, e) => { put(H, a, 'Generous Plunderer'); put(H, d, 'Sol Ring'); put(H, e, 'Ornithopter', 3); const l = L0(H); H.ans.yesno = false; H.turn(a, { attack: [[a + ':Generous Plunderer', d]] }); return dl(H, a, l); }, 'dl 0,-4,0'],
  ['Sword of War and Peace: damage = cards in THAT player\'s hand', 'Sword of War and Peace', (H, a, d, e) => { put(H, a, 'Hill Giant'); put(H, a, 'Sword of War and Peace'); const { g, o } = H.ref(a + ':Sword of War and Peace'); o.attachedTo = H.ref(a + ':Hill Giant').o; g.dirty(); hand(H, d, 1); hand(H, e, 3); hand(H, a, 0); const l = L0(H); H.turn(a, { attack: [[a + ':Hill Giant', d]] }); return dl(H, a, l).replace(/^dl -?\d+,/, 'dl _,'); }, 'dl _,-6,0'],
  ['Keeper of the Accord: only the opponent with more creatures', 'Keeper of the Accord', (H, a, d, e) => { put(H, a, 'Keeper of the Accord'); put(H, d, 'Hill Giant', 3); put(H, e, 'Memnite'); H.turn(e); const n1 = n(H, a, /Soldier/); H.turn(d); return 'soldiers ' + n1 + ' then ' + n(H, a, /Soldier/); }, 'soldiers 0 then 1'],
  ['Folio of Fancies: each opponent mills its OWN hand size', 'Folio of Fancies', (H, a, d, e) => { put(H, a, 'Folio of Fancies'); hand(H, d, 1); hand(H, e, 3); hand(H, a, 0); H.activate(a + ':Folio of Fancies', 1, { pool: 'UCCCCC'.split('') }); return 'gy ' + [a, d, e].map(s => H.G(s).you.graveyard.length).join(','); }, 'gy 0,1,3'],
  ['Heartless Hidetsugu: half of each player\'s own life', 'Heartless Hidetsugu', (H, a, d, e) => { put(H, a, 'Heartless Hidetsugu'); H.G(d).you.life = 10; H.G(e).you.life = 21; H.activate(a + ':Heartless Hidetsugu', 0); return [a, d, e].map(s => H.G(s).you.life).join(','); }, '20,5,11'],
  ['Molten Psyche: damage = cards THAT player drew this turn', 'Molten Psyche', (H, a, d, e) => { put(H, a, 'Sol Ring'); put(H, a, 'Ornithopter', 2); H.G(d).you.drawnThisTurn = 1; H.G(e).you.drawnThisTurn = 3; hand(H, a, 0); const l = L0(H); H.cast(a + ':Molten Psyche'); return dl(H, a, l); }, 'dl 0,-1,-3'],
  ['Soul Shatter: each opponent its own greatest mana value', 'Soul Shatter', (H, a, d, e) => { put(H, d, 'Hill Giant'); put(H, d, 'Craw Wurm'); put(H, e, 'Memnite'); put(H, e, 'Hill Giant'); H.cast(a + ':Soul Shatter'); return H.bf(d).join('/') + ' ; ' + H.bf(e).join('/'); }, 'Hill Giant ; Memnite'],
  ['Lavinia: mana value against THAT player\'s lands', 'Lavinia, Azorius Renegade', (H, a, d, e) => { put(H, a, 'Lavinia, Azorius Renegade'); put(H, d, 'Island'); put(H, e, 'Island', 4); const can = (s, nm) => { const g = H.G(s); const o = H.find(s + ':' + nm, ['hand']) || H.put(s + ':' + nm, 'hand'); for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); H.t.active = g; const r = !!g.castable(o, 'hand') && !(H.t.cantCast && H.t.cantCast(g, o)); g.you.pool.length = 0; return r ? 'yes' : 'no'; }; return [can(d, 'Sol Ring'), can(d, 'Price of Progress'), can(e, 'Price of Progress')].join(','); }, 'yes,no,yes'],
  ['Wojek Investigator: one Clue per opponent with more cards than you', 'Wojek Investigator', (H, a, d, e) => { put(H, a, 'Wojek Investigator'); hand(H, a, 1); hand(H, d, 3); hand(H, e, 0); H.turn(a); return 'clues ' + n(H, a, /Clue/); }, 'clues 1'],
  ['Ghirapur Orrery: THAT player draws three only with an empty hand', 'Ghirapur Orrery', (H, a, d, e) => { put(H, a, 'Ghirapur Orrery'); hand(H, d, 0); hand(H, e, 2); H.turn(d); const k = hl(H, d); H.turn(e); return k + ',' + hl(H, e); }, '4,3'],
  ['Sandstone Oracle: draw the difference with the chosen opponent', 'Sandstone Oracle', (H, a, d, e) => { hand(H, a, 0); hand(H, d, 3); hand(H, e, 1); H.ans.targets = d; H.G(a).pilot.chooseOpponent = () => H.G(a).opps.find(p => p.game === H.G(d)); H.cast(a + ':Sandstone Oracle', { aim: 'player:' + d }); return 'drew ' + hl(H, a); }, 'drew 3'],
  ['Gaze of Adamaro: cards in THAT player\'s hand', 'Gaze of Adamaro', (H, a, d, e) => { hand(H, d, 1); hand(H, e, 3); const l = L0(H); H.ans.target_player = d; H.cast(a + ':Gaze of Adamaro', { aim: 'player:' + d }); return dl(H, a, l); }, 'dl 0,-1,0'],
  ['Karma: Swamps the upkeep player controls', 'Karma', (H, a, d, e) => { put(H, a, 'Karma'); put(H, d, 'Swamp'); put(H, e, 'Swamp', 3); const l = L0(H); H.turn(d); return dl(H, a, l); }, 'dl 0,-1,0'],
  ['Archaeomancer\'s Map: no land when that player has fewer lands than you', 'Archaeomancer\'s Map', (H, a, d, e) => { put(H, a, 'Archaeomancer\'s Map'); put(H, a, 'Forest', 2); put(H, e, 'Island', 5); hand(H, a, 0); H.put(a + ':Forest', 'hand'); H.t.active = H.G(d); H.put(d + ':Island'); return 'forests ' + n(H, a, /^Forest$/); }, 'forests 2'],
];

let pass = 0, fail = 0;
const only = process.argv[2];
for (const [label, card, fn, want] of ROWS) {
  if (only && !label.includes(only)) continue;
  for (const a of S) {
    const d = NX[a], e = NX[d];
    const H = mk({ me: BASE.concat([card, 'Sol Ring', 'Price of Progress']), op: BASE.concat([card, 'Sol Ring', 'Price of Progress']), op2: BASE.concat([card, 'Sol Ring', 'Price of Progress']) }, { ai: a !== 'me', cards });
    let got; try { got = String(fn(H, a, d, e)); } catch (err) { got = 'THROW ' + err.message; }
    const sk = H.skips().filter(x => new RegExp(card.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(x));
    if (got === want && !sk.length) pass++; else { fail++; console.log('FAIL', label, '[' + a + ']', 'got', JSON.stringify(got), 'want', JSON.stringify(want), sk.join(' ; ')); }
  }
}
console.log('sim-part-t118: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
