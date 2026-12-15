#!/usr/bin/env node
'use strict';
// Part test T128 (12 Dec): condition wordings that were the ONLY thing between a card and "verified" (words:condition),
// each now read by one general rule and played on the three-seat table of scripts/sim-seat-harness.js: every row three
// times (the actor on me, op, op2; "d" is the next seat, "e" the third) with the same exact outcome; rows name which seat's
// card moved where, and the seat that must not be touched.
// Card rows + IR: scripts/fixtures/parts/t128-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t128-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const z = (H, a, zn) => H.G(a).you[zn].map(o => o.def.name).sort().join('/') || 'none';
const where = (H, s, n) => { for (const zn of ['battlefield', 'graveyard', 'exile', 'hand']) { const o = H.find(s + ':' + n, [zn]); if (o) return zn; } return 'gone'; };
const giants = (H, a, d) => { const e = NX[d]; return 'giant ' + [a, d, e].map(s => s + '=' + where(H, s, 'Hill Giant')).join(','); };
const tokens = (H, s) => H.G(s).bf.filter(o => o.isToken).map(o => o.def.name).sort().join('/') || 'none';
const life0 = H => ({ me: H.G('me').you.life, op: H.G('op').you.life, op2: H.G('op2').you.life });
const lifeD = (H, a, L0) => { const d = NX[a], e = NX[d]; return 'dl ' + [a, d, e].map(s => H.G(s).you.life - L0[s]).join(','); };
const hands = (H, a, d) => [a, d, NX[d]].map(s => H.G(s).you.hand.length);
const handD = (H, a, d, h0) => [a, d, NX[d]].map((s, i) => H.G(s).you.hand.length - h0[i]).join(',');
const top = (H, s, n) => { const g = H.G(s); let o = H.find(s + ':' + n, ['library']); if (!o) { H.put(s + ':' + n, 'hand'); o = H.find(s + ':' + n, ['hand']); g.move(o, 'library'); } const L = g.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); };
// Isperia attacks d; d holds Hill Giant; a names nm; what joined a's hand between main 1 and main 2 (a creature card with flying)
const isperia = (H, a, d, nm, holder) => { H.put(a + ':Isperia the Inscrutable'); H.put((holder || d) + ':Hill Giant', 'hand'); H.G(a).pilot.chooseCardName = () => nm; let h1 = [];
  H.turn(a, { main1: () => { h1 = H.G(a).you.hand.map(o => o.def.name); }, attack: [[a + ':Isperia the Inscrutable', d]], main2: () => { const now = H.G(a).you.hand.map(o => o.def.name); for (const x of h1) { const i = now.indexOf(x); if (i >= 0) now.splice(i, 1); } h1 = now; } });
  const fly = n => { const o = H.find(a + ':' + n, ['hand']); return !!o && o.def.isCreature && o.def.keywords && o.def.keywords.has('flying'); };
  const f = h1.filter(fly); return 'fetched ' + (f.length === 1 ? 'a flier' : f.length ? f.length + ' fliers' : 'none') + (h1.length - f.length ? ' other ' + h1.filter(n => !fly(n)).join('/') : ''); };
const emptyH = (H, s) => { const g = H.G(s); for (const o of g.you.hand.slice()) g.move(o, 'library'); };
const kang = (H, a, d, n) => { const o = H.find(a + ':' + n, ['exile']); const ex = s => H.G(s).you.exile.map(x => x.def.name).join('/') || 'none';
  return n + ' ' + (o ? 'exile time ' + ((o.counters || {}).time || 0) + ' suspended ' + H.G(a).hasSuspend(o) : where(H, a, n)) + '; others ' + ex(d) + ',' + ex(NX[d]); };
const three = (H, a, d) => { for (const s of [a, d, NX[d]]) H.put(s + ':Hill Giant'); };

const ROWS = [
  // ── "If that creature would die this turn, exile it instead" after effects that name no creature (read/damage.js
  //    dieExileNext), in the branch form, and after a pump / a fight (read/pump.js, read/fight.js) ──
  ["Narset's Rebuke: 5 damage, mana between, the dead target is exiled", (H, a, d) => { three(H, a, d); H.cast(a + ":Narset's Rebuke", { aim: d + ':Hill Giant' }); return giants(H, a, d) + ' exile ' + z(H, d, 'exile'); }, x => 'giant ' + x],
  ['Fiery Annihilation: the target and its Equipment exiled', (H, a, d) => { three(H, a, d); H.put(d + ':Bonesplitter'); const { o: eq } = H.ref(d + ':Bonesplitter'); const { o: gi } = H.ref(d + ':Hill Giant'); H.G(d).attach ? H.G(d).attach(eq, gi) : (eq.attachedTo = gi); H.cast(a + ':Fiery Annihilation', { aim: d + ':Hill Giant' }); return giants(H, a, d) + ' exile ' + z(H, d, 'exile'); }, x => 'giant ' + x],
  ['Necrotic Wound: -2/-2 does not kill, stays', (H, a, d) => { three(H, a, d); H.put(a + ':Ornithopter', 'graveyard'); H.put(a + ':Savannah Lions', 'graveyard'); H.cast(a + ':Necrotic Wound', { aim: d + ':Hill Giant' }); return giants(H, a, d); }, () => 'giant all bf'],
  ['Necrotic Wound: -3/-3 kills, exiled', (H, a, d) => { three(H, a, d); for (const n of ['Ornithopter', 'Savannah Lions', 'Mawloc']) H.put(a + ':' + n, 'graveyard'); H.cast(a + ':Necrotic Wound', { aim: d + ':Hill Giant' }); return giants(H, a, d) + ' exile ' + z(H, d, 'exile'); }, x => 'giant ' + x],
  ['Mawloc: fights the target, which dies and is exiled', (H, a, d) => { three(H, a, d); H.cast(a + ':Mawloc', { aim: d + ':Hill Giant' }); return giants(H, a, d) + ' exile ' + z(H, d, 'exile'); }, x => 'giant ' + x],
  // ── "If excess damage was dealt [to that creature / a creature] this way" (read/branch.js excess_way, effects.js ctx.excessCr) ──
  ['Orbital Plunge: 6 to a 3/3, excess, a Lander for the caster only', (H, a, d) => { H.put(d + ':Hill Giant'); H.cast(a + ':Orbital Plunge', { aim: d + ':Hill Giant' }); return 'tok ' + [a, d, NX[d]].map(s => tokens(H, s)).join(','); }, (a) => 'tok Lander,none,none'],
  ['Orbital Plunge: 6 to a 6/6, no excess, no token', (H, a, d) => { H.put(d + ':Colossal Dreadmaw'); H.cast(a + ':Orbital Plunge', { aim: d + ':Colossal Dreadmaw' }); return 'tok ' + [a, d, NX[d]].map(s => tokens(H, s)).join(','); }, (a) => 'tok none,none,none'],
  ['Torch the Witness X=1: 2 to a 3/3, no Clue', (H, a, d) => { H.put(d + ':Hill Giant'); H.cast(a + ':Torch the Witness', { aim: d + ':Hill Giant', x: 1 }); return 'tok ' + [a, d, NX[d]].map(s => tokens(H, s)).join(','); }, (a) => 'tok none,none,none'],
  ['Torch the Witness X=2: 4 to a 3/3, a Clue for the caster', (H, a, d) => { H.put(d + ':Hill Giant'); H.cast(a + ':Torch the Witness', { aim: d + ':Hill Giant', x: 2 }); return 'tok ' + [a, d, NX[d]].map(s => tokens(H, s)).join(','); }, (a) => 'tok Clue,none,none'],
  // ── "If that creature was <colour> or <colour>" (read/branch.js 'is' of colours) and "If that creature has infect" (has_kw) ──
  ['Gloomlance: a green creature, its controller discards', (H, a, d) => { H.put(d + ':Llanowar Elves'); H.put(d + ':Opt', 'hand'); const h0 = hands(H, a, d); H.cast(a + ':Gloomlance', { aim: d + ':Llanowar Elves' }); return 'elves ' + where(H, d, 'Llanowar Elves') + ' dh ' + handD(H, a, d, h0); }, (a) => 'elves graveyard dh 0,-1,0'],
  ['Gloomlance: a red creature, nobody discards', (H, a, d) => { H.put(d + ':Hill Giant'); H.put(d + ':Opt', 'hand'); const h0 = hands(H, a, d); H.cast(a + ':Gloomlance', { aim: d + ':Hill Giant' }); return 'giant ' + where(H, d, 'Hill Giant') + ' dh ' + handD(H, a, d, h0); }, (a) => 'giant graveyard dh 0,0,0'],
  ["Gloomwidow's Feast: a blue flier, a Spider for the caster", (H, a, d) => { H.put(d + ':Wind Drake'); H.cast(a + ":Gloomwidow's Feast", { aim: d + ':Wind Drake' }); return 'tok ' + [a, d, NX[d]].map(s => tokens(H, s)).join(','); }, (a) => 'tok Spider,none,none'],
  ["Gloomwidow's Feast: a white flier, no token", (H, a, d) => { H.put(d + ':Serra Angel'); H.cast(a + ":Gloomwidow's Feast", { aim: d + ':Serra Angel' }); return 'angel ' + where(H, d, 'Serra Angel') + ' tok ' + [a, d, NX[d]].map(s => tokens(H, s)).join(','); }, (a) => 'angel graveyard tok none,none,none'],
  ['Burn the Impure: an infect creature, 3 to its controller', (H, a, d) => { H.put(d + ':Glistener Elf'); const L0 = life0(H); H.cast(a + ':Burn the Impure', { aim: d + ':Glistener Elf' }); return lifeD(H, a, L0); }, (a) => 'dl 0,-3,0'],
  ['Burn the Impure: no infect, no damage to a player', (H, a, d) => { H.put(d + ':Hill Giant'); const L0 = life0(H); H.cast(a + ':Burn the Impure', { aim: d + ':Hill Giant' }); return lifeD(H, a, L0); }, (a) => 'dl 0,0,0'],
  // ── "If a card with the chosen name was milled / is revealed this way" (read/branch.js named_way) ──
  ['Foreshadow: the named card milled, the caster draws', (H, a, d) => { top(H, d, 'Hill Giant'); H.G(a).pilot.chooseCardName = () => 'Hill Giant'; const h0 = hands(H, a, d); H.cast(a + ':Foreshadow', { aim: 'player:' + d }); return 'milled ' + where(H, d, 'Hill Giant') + ' dh ' + handD(H, a, d, h0); }, (a) => 'milled graveyard dh 1,0,0'],
  ['Foreshadow: another card milled, no draw', (H, a, d) => { top(H, d, 'Hill Giant'); H.G(a).pilot.chooseCardName = () => 'Opt'; const h0 = hands(H, a, d); H.cast(a + ':Foreshadow', { aim: 'player:' + d }); return 'milled ' + where(H, d, 'Hill Giant') + ' dh ' + handD(H, a, d, h0); }, (a) => 'milled graveyard dh 0,0,0'],
  ['Predict: the named card milled, draws two', (H, a, d) => { top(H, d, 'Hill Giant'); H.G(a).pilot.chooseCardName = () => 'Hill Giant'; const h0 = hands(H, a, d); H.cast(a + ':Predict', { aim: 'player:' + d }); return 'dh ' + handD(H, a, d, h0); }, (a) => 'dh 2,0,0'],
  ['Predict: another card milled, draws one', (H, a, d) => { top(H, d, 'Hill Giant'); H.G(a).pilot.chooseCardName = () => 'Opt'; const h0 = hands(H, a, d); H.cast(a + ':Predict', { aim: 'player:' + d }); return 'dh ' + handD(H, a, d, h0); }, (a) => 'dh 1,0,0'],
  ["Isperia: the named card in the damaged player's hand, a flier fetched", (H, a, d) => isperia(H, a, d, 'Hill Giant'), (a) => 'fetched a flier'],
  ["Isperia: the name not in that hand, nothing fetched", (H, a, d) => isperia(H, a, d, 'Opt'), (a) => 'fetched none'],
  ["Isperia: the named card in the THIRD player's hand only, nothing fetched", (H, a, d) => isperia(H, a, d, 'Hill Giant', NX[d]), (a) => 'fetched none'],
  // ── "If it doesn't have suspend" (read/branch.js no_suspend: the card the exile just took; the lock asks it only from that step) ──
  ['Kang Prime: exiles a card without suspend, two time counters, it gains suspend', (H, a, d) => { top(H, a, 'Opt'); H.cast(a + ':Kang Prime'); return kang(H, a, d, 'Opt'); }, (a) => 'Opt exile time 2 suspended true; others none,none'],
  ['Kang Prime: exiles a card with suspend, two time counters', (H, a, d) => { top(H, a, 'Rift Bolt'); H.cast(a + ':Kang Prime'); return kang(H, a, d, 'Rift Bolt'); }, (a) => 'Rift Bolt exile time 2 suspended true; others none,none'],
  // ── "If it doesn't have rampage" (has_kw negated) ──
  ['Rapid Fire: first strike and rampage 2 on the target only', (H, a, d) => { H.put(d + ':Hill Giant'); H.put(a + ':Hill Giant'); H.cast(a + ':Rapid Fire', { aim: a + ':Hill Giant' }); const k = s => H.kws(s + ':Hill Giant').filter(x => x === 'first strike' || x === 'rampage').sort().join('/') || 'none'; return 'mine ' + k(a) + ' theirs ' + k(d); }, (a) => 'mine first strike/rampage theirs none'],
  // ── "Then if that player has more cards in hand than you" (that_pl of the spell's target player) ──
  ['Pulse of the Dross: the target keeps more cards than you, back to your hand', (H, a, d) => { emptyH(H, a); emptyH(H, d); for (const n of ['Opt', 'Hill Giant', 'Wind Drake', 'Serra Angel', 'Llanowar Elves']) H.put(d + ':' + n, 'hand'); H.cast(a + ':Pulse of the Dross', { aim: 'player:' + d }); return 'pulse ' + where(H, a, 'Pulse of the Dross') + ' theirHand ' + H.G(d).you.hand.length; }, (a) => 'pulse hand theirHand 4'],
  ['Pulse of the Dross: the target has fewer cards, to the graveyard', (H, a, d) => { emptyH(H, a); emptyH(H, d); H.put(a + ':Opt', 'hand'); H.put(a + ':Ornithopter', 'hand'); for (const n of ['Hill Giant', 'Wind Drake']) H.put(d + ':' + n, 'hand'); H.cast(a + ':Pulse of the Dross', { aim: 'player:' + d }); return 'pulse ' + where(H, a, 'Pulse of the Dross') + ' theirHand ' + H.G(d).you.hand.length; }, (a) => 'pulse graveyard theirHand 1'],
  ['Pulse of the Dross: the THIRD player has more cards, not the target: to the graveyard', (H, a, d) => { const e = NX[d]; emptyH(H, a); emptyH(H, d); H.put(a + ':Opt', 'hand'); for (const n of ['Hill Giant', 'Wind Drake']) H.put(d + ':' + n, 'hand'); for (const n of ['Serra Angel', 'Llanowar Elves', 'Ornithopter', 'Savannah Lions']) H.put(e + ':' + n, 'hand'); H.cast(a + ':Pulse of the Dross', { aim: 'player:' + d }); return 'pulse ' + where(H, a, 'Pulse of the Dross'); }, (a) => 'pulse graveyard'],
];
const WANT = {
  "Narset's Rebuke: 5 damage, mana between, the dead target is exiled": 1, 'Fiery Annihilation: the target and its Equipment exiled': 2,
  'Necrotic Wound: -3/-3 kills, exiled': 1, 'Mawloc: fights the target, which dies and is exiled': 1,
};
let fails = 0;
for (const [name, act, wantF] of ROWS) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    let want;
    if (wantF.length === 0) want = 'giant ' + [a, d, e].map(s => s + '=battlefield').join(',');
    else if (WANT[name] == null) want = null;
    else want = [a, d, e].map(s => s + '=' + (s === d ? 'exile' : 'battlefield')).join(',') + ' exile ' + (WANT[name] === 2 ? 'Bonesplitter/Hill Giant' : 'Hill Giant');
    want = wantF.length === 0 ? want : WANT[name] == null ? wantF(a) : wantF(want);
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, d));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (err) { got = 'ERR ' + err.message; }
    if (got !== want) { fails++; console.log(`FAIL ${name} [actor ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
console.log(`sim-part-t128: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
