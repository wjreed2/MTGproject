#!/usr/bin/env node
'use strict';
// Part test T117 (12 Dec): "if a/an …" conditions the WORDS 108 catch-all of read/branch.js ("if a …") counted as read while
// filter.js condition answered null (a gap in play that the card lock never saw: trigger conditions and branch conditions are not
// asked once isRead says yes). Each wording is now read (read/branch.js READ) and evaluated (filter.js evalRd), played on the
// three-seat table of scripts/sim-seat-harness.js: every row three times (the actor on me, op, op2; "d" is the next seat, "e" the
// third) with the same exact outcome, and the seat that must NOT count (an opponent's permanent, an opponent's graveyard, your own
// life loss) has its own row.
// Card rows + IR: scripts/fixtures/parts/t117-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t117-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const hand = (H, s, n) => H.find(s + ':' + n, ['hand']) || H.put(s + ':' + n, 'hand');
const emptyHand = (H, a) => { const g = H.G(a); for (const o of g.you.hand.slice()) g.move(o, 'library'); };
const life0 = H => ({ me: H.G('me').you.life, op: H.G('op').you.life, op2: H.G('op2').you.life });
const lifeD = (H, a, L0) => { const d = NX[a], e = NX[d]; return 'dl ' + [a, d, e].map(s => H.G(s).you.life - L0[s]).join(','); };
const z = (H, a, zn) => H.G(a).you[zn].map(o => o.def.name).sort().join('/');
const leave = (H, s, a) => { const { g, o } = H.ref(s); if (a) H.t.active = H.G(a); g.move(o, 'graveyard'); H.settle(); };   // a permanent of that seat leaves the battlefield
const tokens = (H, a) => H.G(a).bf.filter(o => o.isToken).map(o => o.def.name).join('/') || 'none';
const toGy = (H, s, n) => { const g = H.G(s); for (const o of g.you.library.slice(0, n)) g.move(o, 'graveyard'); };

const ROWS = [
  // ── "if a permanent you controlled left the battlefield this turn" (left_yours) ──
  ['Vrock: nothing left, nobody loses life', (H, a) => { H.put(a + ':Vrock'); const L0 = life0(H); H.turn(a, {}); return lifeD(H, a, L0); }, 'dl 0,0,0'],
  ['Vrock: your permanent left, each opponent loses 3', (H, a) => { H.put(a + ':Vrock'); H.put(a + ':Ornithopter'); const L0 = life0(H); H.turn(a, { main1: () => leave(H, a + ':Ornithopter') }); return lifeD(H, a, L0); }, 'dl 0,-3,-3'],
  ["Vrock: an opponent's permanent left, nobody loses life", (H, a, d) => { H.put(a + ':Vrock'); H.put(d + ':Ornithopter'); const L0 = life0(H); H.turn(a, { main1: () => leave(H, d + ':Ornithopter') }); return lifeD(H, a, L0); }, 'dl 0,0,0'],
  ['Lulu: your permanent left, a counter on each tapped creature, untapped', (H, a) => { H.put(a + ':Lulu, Loyal Hollyphant'); H.put(a + ':Ornithopter'); H.turn(a, { main1: () => { leave(H, a + ':Ornithopter'); H.ref(a + ':Hill Giant').o || H.put(a + ':Hill Giant'); H.ref(a + ':Hill Giant').o.tapped = true; } }); return 'giant ' + H.ctr(a + ':Hill Giant') + ' tapped ' + H.ref(a + ':Hill Giant').o.tapped; }, 'giant 1 tapped false'],
  ["Lulu: an opponent's permanent left, no counter", (H, a, d) => { H.put(a + ':Lulu, Loyal Hollyphant'); H.put(d + ':Ornithopter'); H.turn(a, { main1: () => { leave(H, d + ':Ornithopter'); H.put(a + ':Hill Giant'); H.ref(a + ':Hill Giant').o.tapped = true; } }); return 'giant ' + H.ctr(a + ':Hill Giant') + ' tapped ' + H.ref(a + ':Hill Giant').o.tapped; }, 'giant 0 tapped true'],
  // ── "if a creature left the battlefield under your control this turn" (left_yours of a kind: Game#move turnLog('left')) ──
  ["That's Rough Buddy: your creature left, two counters", (H, a) => { H.put(a + ':Hill Giant'); H.put(a + ':Ornithopter'); leave(H, a + ':Ornithopter', a); H.cast(a + ":That's Rough Buddy", { aim: a + ':Hill Giant' }); return 'giant ' + H.ctr(a + ':Hill Giant'); }, 'giant 2'],
  ["That's Rough Buddy: only a land of yours left, one counter", (H, a) => { H.put(a + ':Hill Giant'); H.put(a + ':Mountain'); leave(H, a + ':Mountain', a); H.cast(a + ":That's Rough Buddy", { aim: a + ':Hill Giant' }); return 'giant ' + H.ctr(a + ':Hill Giant'); }, 'giant 1'],
  ["That's Rough Buddy: an opponent's creature left, one counter", (H, a, d) => { H.put(a + ':Hill Giant'); H.put(d + ':Ornithopter'); leave(H, d + ':Ornithopter', a); H.cast(a + ":That's Rough Buddy", { aim: a + ':Hill Giant' }); return 'giant ' + H.ctr(a + ':Hill Giant'); }, 'giant 1'],
  // ── "if a graveyard has twenty or more cards in it" (zone_any: any player's graveyard) ──
  ['Visions of Beyond: no graveyard of 20, draws 1', (H, a, d) => { toGy(H, d, 19); emptyHand(H, a); H.cast(a + ':Visions of Beyond'); return 'hand ' + H.G(a).you.hand.length; }, 'hand 1'],
  ["Visions of Beyond: an opponent's graveyard of 20, draws 3", (H, a, d) => { toGy(H, d, 20); emptyHand(H, a); H.cast(a + ':Visions of Beyond'); return 'hand ' + H.G(a).you.hand.length; }, 'hand 3'],
  ['Visions of Beyond: your own graveyard of 20, draws 3', (H, a) => { toGy(H, a, 20); emptyHand(H, a); H.cast(a + ':Visions of Beyond'); return 'hand ' + H.G(a).you.hand.length; }, 'hand 3'],
  // ── "if a player controls no creatures" (any_none: any living player, you included) ──
  ['Sothera: every player has a creature, stays', (H, a, d) => { const e = NX[d]; H.put(a + ':Sothera, the Supervoid'); for (const s of [a, d, e]) H.put(s + ':Hill Giant'); H.turn(a, {}); return 'sothera ' + (H.ref(a + ':Sothera, the Supervoid').o ? 'bf' : z(H, a, 'graveyard')); }, 'sothera bf'],
  ['Sothera: the third seat has no creature, sacrificed', (H, a, d) => { H.put(a + ':Sothera, the Supervoid'); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant'); H.turn(a, {}); return 'sothera ' + (H.ref(a + ':Sothera, the Supervoid').o ? 'bf' : z(H, a, 'graveyard')); }, 'sothera Sothera, the Supervoid'],
  // ── "if a creature entered the battlefield under an opponent's control this turn" (entered_opp) ──
  ["Lictor: an opponent's creature entered, a Tyranid Warrior", (H, a, d) => { H.put(d + ':Hill Giant'); H.put(a + ':Lictor'); return 'tokens ' + tokens(H, a); }, 'tokens Tyranid Warrior'],
  ['Lictor: only your own creatures entered, no token', (H, a) => { H.put(a + ':Hill Giant'); H.put(a + ':Lictor'); return 'tokens ' + tokens(H, a); }, 'tokens none'],
  // ── "if a player other than you lost life this turn" (opp_lost): Ludevic's controller's end step, the player may draw ──
  ['Ludevic: an opponent lost life, the active player draws', (H, a, d) => { H.put(a + ':Ludevic, Necro-Alchemist'); let n0 = 0; H.turn(a, { main2: () => { H.G(d).loseLife ? H.G(d).loseLife(2) : (H.G(d).you.life -= 2); n0 = H.G(a).you.hand.length; } }); return 'drew ' + (H.G(a).you.hand.length - n0); }, 'drew 1'],
  ['Ludevic: only you lost life, no draw', (H, a) => { H.put(a + ':Ludevic, Necro-Alchemist'); let n0 = 0; H.turn(a, { main2: () => { H.G(a).loseLife ? H.G(a).loseLife(2) : (H.G(a).you.life -= 2); n0 = H.G(a).you.hand.length; } }); return 'drew ' + (H.G(a).you.hand.length - n0); }, 'drew 0'],
  // ── "if a creature card in your graveyard has <keyword>" (gy_kw) ──
  ['Bleeding Effect: Serra Angel in your graveyard, flying and vigilance at combat', (H, a) => { H.put(a + ':Bleeding Effect'); H.put(a + ':Savannah Lions'); H.put(a + ':Serra Angel', 'graveyard'); let k = ''; H.turn(a, { main2: () => { k = H.kws(a + ':Savannah Lions').filter(x => x !== 'banding').sort().join('/'); } }); return 'lions ' + k; }, 'lions flying/vigilance'],
  ["Bleeding Effect: Serra Angel in an opponent's graveyard, nothing", (H, a, d) => { H.put(a + ':Bleeding Effect'); H.put(a + ':Savannah Lions'); H.put(d + ':Serra Angel', 'graveyard'); let k = ''; H.turn(a, { main2: () => { k = H.kws(a + ':Savannah Lions').join('/'); } }); return 'lions ' + (k || 'none'); }, 'lions none'],
  // ── "If a land card is discarded this way" (the discard just before it) ──
  ['Lord Windgrace +2: discards a land, draws two', (H, a) => { emptyHand(H, a); hand(H, a, 'Mountain'); H.put(a + ':Lord Windgrace'); H.activate(a + ':Lord Windgrace', 0, { loyalty: true }); return 'hand ' + H.G(a).you.hand.length + ' gy ' + z(H, a, 'graveyard'); }, 'hand 2 gy Mountain'],
  ['Lord Windgrace +2: discards a nonland, draws one', (H, a) => { emptyHand(H, a); hand(H, a, 'Opt'); H.put(a + ':Lord Windgrace'); H.activate(a + ':Lord Windgrace', 0, { loyalty: true }); return 'hand ' + H.G(a).you.hand.length + ' gy ' + z(H, a, 'graveyard'); }, 'hand 1 gy Opt'],
  ["Psychic Miasma: the target discards a land, back to its owner's hand", (H, a, d) => { emptyHand(H, a); emptyHand(H, d); hand(H, d, 'Mountain'); H.cast(a + ':Psychic Miasma', { aim: 'player:' + d }); return 'hand ' + z(H, a, 'hand') + ' theirGy ' + z(H, d, 'graveyard'); }, 'hand Psychic Miasma theirGy Mountain'],
  ['Psychic Miasma: the target discards a nonland, to the graveyard', (H, a, d) => { emptyHand(H, a); emptyHand(H, d); hand(H, d, 'Opt'); H.cast(a + ':Psychic Miasma', { aim: 'player:' + d }); return 'hand ' + (z(H, a, 'hand') || 'none') + ' gy ' + z(H, a, 'graveyard') + ' theirGy ' + z(H, d, 'graveyard'); }, 'hand none gy Psychic Miasma theirGy Opt'],
];

let fails = 0;
for (const [name, act, want] of ROWS) {
  for (const a of S) {
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    if (got !== want) { fails++; console.log(`FAIL ${name} [actor ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
console.log(`sim-part-t117: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
