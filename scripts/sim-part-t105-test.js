#!/usr/bin/env node
'use strict';
// Part test T105 (12 Dec): COSTS of verified cards, played on the three-seat table of scripts/sim-seat-harness.js. Each row is
// played three times (the caster on me, op, op2; "d" is the next seat) and must give the same exact outcome every time:
// additional costs (sacrifice, discard, pay X life, pay N life or {2}), alternative costs paid instead of the mana cost (pitch a
// card, return an Island, sacrifice a coloured creature, an opponent gains life, tap four flyers, "if it's not your turn", Trap
// conditions), cost reductions and taxes by scope and seat (Medallions, Thalia, Augustin, Defense Grid, God-Pharaoh's Statue,
// Charix's target tax, Goreclaw, Herald's Horn / Urza's Incubator chosen type, Cloud Key, Danitha, Baral, affinity, delve,
// convoke colours, Blasphemous Act / Vanquish / Ghalta counts), Darksteel Monolith once a turn, Fist of Suns, Bolas's Citadel,
// Phyrexian mana, activation costs ({T}, pay 1 life, sacrifice), and two faults fixed here:
//   K'rrik: "For each {B} in a cost, you may pay 2 life rather than pay that mana" was read as a spell-cost reduction with an
//     unreadable filter and did nothing (read/cost.js by 'life_pip', Game#lifePips: spells and abilities);
//   Jhoira's Familiar: "historic spells (artifacts, legendaries, and Sagas)" never matched (filter.js eats the reminder).
// Card rows + IR: scripts/fixtures/parts/t105-cards.json.
const { mk } = require('./sim-seat-harness');
const PL = require('../engine2/sim/pilot.js');
const cards = require('./fixtures/parts/t105-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const pool = (g, s) => { for (const m of s) g.you.pool.push(m); };
const hand = (H, s, n) => H.find(s + ':' + n, ['hand']) || H.put(s + ':' + n, 'hand');
const can = (H, a, n, p, mode) => { const g = H.G(a); H.t.active = g; const o = hand(H, a, n); g.you.pool.length = 0; pool(g, p); const i = g.castable(o, mode || 'hand'); g.you.pool.length = 0; return i ? 'can' : 'cannot'; };
const emptyHand = (H, a) => { const g = H.G(a); for (const o of g.you.hand.slice()) g.move(o, 'library'); };
const z = (H, a, zn) => H.G(a).you[zn].map(o => o.def.name).sort().join('/');
const bfn = (H, a) => H.G(a).bf.map(o => o.def.name).sort().join('/');
const alive = (H, s) => (H.ref(s).o ? 'alive' : 'dead');
// life changes by role: caster / next seat / the third seat
const lifeD = (H, a, L0) => { const d = NX[a], e = NX[d]; return 'dl ' + [a, d, e].map(s => H.G(s).you.life - L0[s]).join(','); };
const life0 = H => ({ me: H.G('me').you.life, op: H.G('op').you.life, op2: H.G('op2').you.life });
const oppTurn = (H, a, d) => { H.t.active = H.G(d); H.G(d).phase = 'main1'; H.G(a).phase = 'opp'; };
// an AI response cast for its alternative cost (pilot.pitchCast) when the next seat casts `spell`
const pitch = (H, a, d, card, extra, opts) => {
  const g = H.G(a); emptyHand(H, a); emptyHand(H, d); for (const n of extra) hand(H, a, n); if (opts && opts.pre) opts.pre(H, a, d);
  const o = hand(H, a, card); const l0 = g.you.life; let got = 'noresp', used = false;
  H.resp[a] = (gg, v) => { if (used || !v.top || v.top.g === gg) return null; used = true; const i = PL.pitchCast(gg, o); got = i ? 'pitched' : 'nopitch'; return i ? { obj: o, info: i } : null; };
  H.cast(d + ':' + ((opts && opts.spell) || 'Divination'));
  return got + ' life' + (g.you.life - l0) + ' hand ' + z(H, a, 'hand') + ' exile ' + z(H, a, 'exile') + ' oppHand' + H.G(d).you.hand.length + ' oppGy ' + z(H, d, 'graveyard') + ' oppBf ' + bfn(H, d);
};

const ROWS = [
  // ── additional costs ──
  ['Deadly Dispute: no artifact or creature, not castable', (H, a) => { emptyHand(H, a); return can(H, a, 'Deadly Dispute', 'BBCC'); }, 'cannot'],
  ['Deadly Dispute: sacrifices the artifact, draws 2, Treasure', (H, a) => { emptyHand(H, a); H.put(a + ':Ornithopter'); H.cast(a + ':Deadly Dispute', { pool: 'BC' }); return 'hand' + H.G(a).you.hand.length + ' gy ' + z(H, a, 'graveyard') + ' bf ' + bfn(H, a); }, 'hand2 gy Deadly Dispute/Ornithopter bf Treasure'],
  ['Village Rites: an artifact is no creature', (H, a) => { emptyHand(H, a); H.put(a + ':Sol Ring'); return can(H, a, 'Village Rites', 'B'); }, 'cannot'],
  ['Village Rites: sacrifice a creature', (H, a) => { emptyHand(H, a); H.put(a + ':Savannah Lions'); H.cast(a + ':Village Rites', { pool: 'B' }); return 'hand' + H.G(a).you.hand.length + ' gy ' + z(H, a, 'graveyard'); }, 'hand2 gy Savannah Lions/Village Rites'],
  ['Thrill of Possibility: nothing to discard', (H, a) => { emptyHand(H, a); return can(H, a, 'Thrill of Possibility', 'RC'); }, 'cannot'],
  ['Thrill of Possibility: discard, draw 2', (H, a) => { emptyHand(H, a); hand(H, a, 'Opt'); H.cast(a + ':Thrill of Possibility', { pool: 'RC' }); return 'hand' + H.G(a).you.hand.length + ' gy ' + z(H, a, 'graveyard'); }, 'hand2 gy Opt/Thrill of Possibility'],
  ['Toxic Deluge X=3: 3 life, every seat -3/-3', (H, a) => { for (const s of S) { H.put(s + ':Hill Giant'); H.put(s + ':Craw Wurm'); } H.G(a).pilot.chooseX = () => 3; const L0 = life0(H); H.cast(a + ':Toxic Deluge', { pool: 'BCC', x: 3 }); return lifeD(H, a, L0) + ' ' + S.map(s => bfn(H, s)).join(';'); }, 'dl -3,0,0 Craw Wurm;Craw Wurm;Craw Wurm'],
  ['Fire Covenant: pay X=7 life, 7 damage divided', (H, a, d) => { H.put(d + ':Hill Giant'); H.put(d + ':Craw Wurm'); const g = H.G(a); const l0 = g.you.life; g.pilot.chooseX = () => 7; H.cast(a + ':Fire Covenant', { pool: 'BRC', x: 7 }); return 'life' + (g.you.life - l0) + ' theirs ' + bfn(H, d); }, 'life-7 theirs '],
  ['Fling: sacrifice, damage = its power', (H, a, d) => { emptyHand(H, a); H.put(a + ':Hill Giant'); const L0 = life0(H); H.G(a).pilot.chooseAnyTarget = (gg) => ({ opp: gg.opps.find(p => p.game === H.G(d)) }); H.cast(a + ':Fling', { pool: 'RC', aim: 'player:' + d }); return lifeD(H, a, L0) + ' gy ' + z(H, a, 'graveyard'); }, 'dl 0,-3,0 gy Fling/Hill Giant'],
  ['Natural Order: a white creature is not green', (H, a) => { emptyHand(H, a); H.put(a + ':Savannah Lions'); return can(H, a, 'Natural Order', 'GGCC'); }, 'cannot'],
  ['Natural Order: sacrifice the green creature', (H, a) => { emptyHand(H, a); H.put(a + ':Savannah Lions'); H.put(a + ':Llanowar Elves'); H.cast(a + ':Natural Order', { pool: 'GGCC' }); const got = H.G(a).bf.filter(o => o.def.name !== 'Savannah Lions'); return 'gy ' + z(H, a, 'graveyard') + ' found ' + got.length + ' green creature ' + got.every(o => o.def.isCreature && (o.def.colors || []).includes('G')); }, 'gy Llanowar Elves/Natural Order found 1 green creature true'],
  ['Eldritch Evolution: mana value up to sacrificed + 2, exiled', (H, a) => { emptyHand(H, a); H.put(a + ':Llanowar Elves'); H.cast(a + ':Eldritch Evolution', { pool: 'GGC' }); const got = H.G(a).bf; return 'gy ' + z(H, a, 'graveyard') + ' exile ' + z(H, a, 'exile') + ' found ' + got.length + ' creature mv<=3 ' + got.every(o => o.def.isCreature && o.def.mv <= 3); }, 'gy Llanowar Elves exile Eldritch Evolution found 1 creature mv<=3 true'],
  ['Bone Shards: needs a creature or a card to discard', (H, a, d) => { emptyHand(H, a); H.put(d + ':Hill Giant'); const c0 = can(H, a, 'Bone Shards', 'B'); hand(H, a, 'Opt'); H.cast(a + ':Bone Shards', { pool: 'B', aim: d + ':Hill Giant' }); return c0 + ' giant ' + alive(H, d + ':Hill Giant') + ' gy ' + z(H, a, 'graveyard'); }, 'cannot giant dead gy Bone Shards/Opt'],
  ['Culling the Weak: sacrifice, BBBB', (H, a) => { const g = H.G(a); emptyHand(H, a); H.put(a + ':Llanowar Elves'); H.cast(a + ':Culling the Weak', { pool: 'B', keepPool: true }); const p = g.you.pool.join(''); g.you.pool.length = 0; return 'pool ' + p + ' gy ' + z(H, a, 'graveyard'); }, 'pool BBBB gy Culling the Weak/Llanowar Elves'],
  ['Redirect Lightning: pay 5 life (or {2}) and redirect', (H, a, d) => { const g = H.G(a); emptyHand(H, a); emptyHand(H, d); const o = hand(H, a, 'Redirect Lightning'); H.put(NX[d] + ':Hill Giant'); const l0 = g.you.life; let used = false, got = 'noresp';
    H.resp[a] = (gg, v) => { if (used || !v.top || v.top.g === gg) return null; used = true; pool(gg, 'R'); const i = gg.castable(o, 'hand'); got = i ? 'cast' : 'cannot'; return i ? { obj: o, info: i } : null; };
    H.cast(d + ':Lightning Bolt', { aim: 'player:' + a }); return got + ' life' + (g.you.life - l0) + ' gy ' + z(H, a, 'graveyard'); }, 'cast life-5 gy Redirect Lightning'],
  ['Gitaxian Probe: Phyrexian mana paid with 2 life', (H, a) => { const g = H.G(a); const l0 = g.you.life; const r = H.cast(a + ':Gitaxian Probe', { noMana: true }); return 'cast ' + !!r + ' life' + (g.you.life - l0); }, 'cast true life-2'],
  ['Dismember: {1} and 4 life', (H, a, d) => { const g = H.G(a); H.put(d + ':Craw Wurm'); const l0 = g.you.life; const r = H.cast(a + ':Dismember', { pool: 'C', aim: d + ':Craw Wurm' }); return 'cast ' + !!r + ' life' + (g.you.life - l0) + ' wurm ' + alive(H, d + ':Craw Wurm'); }, 'cast true life-4 wurm dead'],
  ['Thieving Skydiver: unkicked steals nothing', (H, a, d) => { H.put(d + ':Sol Ring'); H.G(a).pilot.wantsOptional = () => 0; H.cast(a + ':Thieving Skydiver', { pool: 'UC' }); return 'mine ' + bfn(H, a) + ' theirs ' + bfn(H, d); }, 'mine Thieving Skydiver theirs Sol Ring'],
  ['Thieving Skydiver: kicked X=1 steals the 1-drop', (H, a, d) => { H.put(d + ':Sol Ring'); H.G(a).pilot.wantsOptional = (gg, o, k, spec, max) => max; H.cast(a + ':Thieving Skydiver', { pool: 'UCC' }); return 'mine ' + bfn(H, a) + ' theirs ' + bfn(H, d); }, 'mine Sol Ring/Thieving Skydiver theirs '],
  // ── alternative costs ──
  ['Force of Will: 1 life + a blue card exiled', (H, a, d) => pitch(H, a, d, 'Force of Will', ['Brainstorm']), 'pitched life-1 hand  exile Brainstorm oppHand0 oppGy Divination oppBf '],
  ['Force of Will: no blue card, no pitch', (H, a, d) => pitch(H, a, d, 'Force of Will', ['Lightning Bolt']), 'nopitch life0 hand Force of Will/Lightning Bolt exile  oppHand2 oppGy Divination oppBf '],
  ['Daze: return an Island (tapped too); counter unless {1}', (H, a, d) => pitch(H, a, d, 'Daze', [], { pre: () => { H.put(a + ':Island').tapped = true; } }), 'pitched life0 hand Island exile  oppHand2 oppGy Divination oppBf '],
  ['Commandeer: two blue cards', (H, a, d) => pitch(H, a, d, 'Commandeer', ['Brainstorm', 'Counterspell']) + ' myHand' + H.G(a).you.hand.length, 'pitched life0 hand Forest/Forest exile Brainstorm/Counterspell oppHand0 oppGy Divination oppBf  myHand2'],
  ['Commandeer: one blue card is not enough', (H, a, d) => pitch(H, a, d, 'Commandeer', ['Brainstorm']), 'nopitch life0 hand Brainstorm/Commandeer exile  oppHand2 oppGy Divination oppBf '],
  ['Snuff Out: 4 life with a Swamp', (H, a, d) => pitch(H, a, d, 'Snuff Out', [], { pre: () => { H.put(a + ':Swamp'); H.put(d + ':Hill Giant'); }, spell: 'Opt' }), 'pitched life-4 hand  exile  oppHand1 oppGy Hill Giant/Opt oppBf '],
  ['Snuff Out: no Swamp, no pitch', (H, a) => { const g = H.G(a); emptyHand(H, a); return 'pitch ' + !!PL.pitchCast(g, hand(H, a, 'Snuff Out')); }, 'pitch false'],
  ['Foil: discard an Island and another card', (H, a, d) => pitch(H, a, d, 'Foil', ['Island', 'Opt']) + ' gy ' + z(H, a, 'graveyard'), 'pitched life0 hand  exile  oppHand0 oppGy Divination oppBf  gy Foil/Island/Opt'],
  ['Foil: no Island card', (H, a) => { const g = H.G(a); emptyHand(H, a); hand(H, a, 'Swamp'); hand(H, a, 'Opt'); return 'pitch ' + !!PL.pitchCast(g, hand(H, a, 'Foil')); }, 'pitch false'],
  ['Force of Vigor: not on your own turn', (H, a, d) => { const g = H.G(a); emptyHand(H, a); hand(H, a, 'Llanowar Elves'); H.put(d + ':Sol Ring'); const o = hand(H, a, 'Force of Vigor'); H.t.active = g; return 'own ' + !!PL.pitchCast(g, o); }, 'own false'],
  ['Force of Vigor: exile a green card on their turn', (H, a, d) => { const g = H.G(a); emptyHand(H, a); hand(H, a, 'Llanowar Elves'); H.put(d + ':Sol Ring'); const o = hand(H, a, 'Force of Vigor'); oppTurn(H, a, d); const i = PL.pitchCast(g, o); if (!i) return 'nopitch'; g.cast(o, i); H.settle(); return 'theirs ' + bfn(H, d) + ' exile ' + z(H, a, 'exile'); }, 'theirs  exile Llanowar Elves'],
  ['Flare of Fortitude: a nontoken WHITE creature', (H, a) => { const g = H.G(a); emptyHand(H, a); const o = hand(H, a, 'Flare of Fortitude'); const n0 = !!PL.pitchCast(g, o); H.put(a + ':Llanowar Elves'); const n1 = !!PL.pitchCast(g, o); H.put(a + ':Savannah Lions'); const i = PL.pitchCast(g, o); return 'none ' + n0 + ' green ' + n1 + ' white ' + !!i + (i ? ' pays ' + i.substPay.map(p => p.objs.map(x => x.def.name)).join(',') : ''); }, 'none false green false white true pays Savannah Lions'],
  ['Invigorate: with a Forest an opponent gains 3', (H, a, d) => { const g = H.G(a); emptyHand(H, a); H.put(a + ':Savannah Lions'); const o = hand(H, a, 'Invigorate'); const n0 = !!PL.pitchCast(g, o); H.put(a + ':Forest'); const L0 = life0(H); const i = PL.pitchCast(g, o); if (!i) return 'nopitch'; H.aim(g, a + ':Savannah Lions'); H.t.active = g; g.cast(o, i); H.settle(); const gain = S.filter(s => s !== a).map(s => H.G(s).you.life - L0[s]).sort().join(','); return 'noForest ' + n0 + ' opp gains ' + gain + ' mine ' + (H.G(a).you.life - L0[a]) + ' lions ' + H.pt(a + ':Savannah Lions'); }, 'noForest false opp gains 0,3 mine 0 lions 6/5'],
  ['Sephara: {W} + tap four flyers (three is not enough)', (H, a) => { const g = H.G(a); emptyHand(H, a); for (const n of ['Serra Angel', 'Wind Drake', 'Birds of Paradise']) H.put(a + ':' + n); const o = hand(H, a, "Sephara, Sky's Blade"); const three = !!PL.pitchCast(g, o); H.put(a + ':Ornithopter'); H.t.active = g; pool(g, 'W'); const i = PL.pitchCast(g, o); if (!i) { g.you.pool.length = 0; return 'three ' + three + ' four nopitch'; } g.cast(o, i); H.settle(); g.you.pool.length = 0; return 'three ' + three + ' bf ' + H.bf(a).join('/'); }, "three false bf Serra Angel(T)/Wind Drake(T)/Birds of Paradise(T)/Ornithopter(T)/Sephara, Sky's Blade"],
  ['Darksteel Monolith: one colourless spell for {0} each turn', (H, a) => { emptyHand(H, a); H.put(a + ':Darksteel Monolith'); const c1 = can(H, a, 'Wurmcoil Engine', ''); H.cast(a + ':Wurmcoil Engine', { noMana: true }); const c2 = can(H, a, 'Sol Ring', ''); return 'first ' + c1 + ' bf ' + bfn(H, a) + ' second ' + c2; }, 'first can bf Darksteel Monolith/Wurmcoil Engine second cannot'],
  ['Fist of Suns: WUBRG instead, its controller only', (H, a, d) => { H.put(a + ':Fist of Suns'); return 'wurm ' + can(H, a, 'Wurmcoil Engine', 'WUBRG', 'granted') + ' short ' + can(H, a, 'Wurmcoil Engine', 'WUBR', 'granted') + ' opp ' + can(H, d, 'Wurmcoil Engine', 'WUBRG', 'granted'); }, 'wurm can short cannot opp cannot'],
  ["Bolas's Citadel: the top card for life = its mana value", (H, a) => { const g = H.G(a); H.put(a + ":Bolas's Citadel"); const lib = g.you.library; const j = lib.findIndex(o => o.def.name === 'Hill Giant'); const [hg] = lib.splice(j, 1); lib.unshift(hg); const l0 = g.you.life; H.t.active = g; g.phase = 'main1'; const c = g.castFromOptions().find(x => x.obj === hg); if (!c) return 'no option'; g.cast(hg, c.info); c.mark(); H.settle(); return 'life' + (g.you.life - l0) + ' giant ' + hg.zone; }, 'life-4 giant battlefield'],
  ["K'rrik: {1}{B} paid with {1} and 2 life, its own seat only", (H, a, d) => { const g = H.G(a); H.put(a + ":K'rrik, Son of Yawgmoth"); H.put(d + ':Hill Giant'); const l0 = g.you.life; const r = H.cast(a + ':Doom Blade', { pool: 'C', aim: d + ':Hill Giant' }); return 'cast ' + !!r + ' life' + (g.you.life - l0) + ' giant ' + alive(H, d + ':Hill Giant') + ' ctr ' + H.ctr(a + ":K'rrik, Son of Yawgmoth") + ' oppC ' + can(H, d, 'Doom Blade', 'C'); }, 'cast true life-2 giant dead ctr 1 oppC cannot'],
  ["K'rrik: an ability's {B} for 2 life", (H, a) => { const g = H.G(a); H.put(a + ":K'rrik, Son of Yawgmoth"); H.put(a + ':Nantuko Shade'); const l0 = g.you.life; const r = H.activate(a + ':Nantuko Shade', 0); return 'act ' + !!r + ' life' + (g.you.life - l0) + ' shade ' + H.pt(a + ':Nantuko Shade'); }, 'act true life-2 shade 3/2'],
  ['Nantuko Shade without mana or K\'rrik: no activation', (H, a) => { H.put(a + ':Nantuko Shade'); return 'act ' + !!H.activate(a + ':Nantuko Shade', 0); }, 'act false'],
  // ── reductions and taxes ──
  ['Blasphemous Act: {1} less per creature on the battlefield (5)', (H, a, d) => { for (const s of S) H.put(s + ':Hill Giant'); H.put(d + ':Savannah Lions'); H.put(NX[d] + ':Llanowar Elves'); return ['RCCC', 'RCC'].map(p => can(H, a, 'Blasphemous Act', p)).join(','); }, 'can,cannot'],
  ['Vanquish the Horde: 3 creatures', (H, a) => { for (const s of S) H.put(s + ':Hill Giant'); return can(H, a, 'Vanquish the Horde', 'WWCCC') + '/' + can(H, a, 'Vanquish the Horde', 'WWCC'); }, 'can/cannot'],
  ['Ghalta: X = total power of YOUR creatures (5)', (H, a, d) => { H.put(a + ':Hill Giant'); H.put(a + ':Savannah Lions'); for (const s of [d, NX[d]]) H.put(s + ':Craw Wurm'); return ['GGCCCC', 'GGCCCCC'].map(p => can(H, a, 'Ghalta, Primal Hunger', p)).join(','); }, 'cannot,can'],
  ['Jet Medallion: generic only, its controller only', (H, a, d) => { H.put(a + ':Jet Medallion'); return 'own ' + can(H, a, 'Deadly Dispute', 'B') + '/' + can(H, a, 'Village Rites', '') + ' opp ' + can(H, d, 'Divination', 'UC'); }, 'own can/cannot opp cannot'],
  ['Thalia: noncreature spells {1} more, every seat', (H, a, d) => { H.put(a + ':Thalia, Guardian of Thraben'); return 'own ' + can(H, a, 'Opt', 'U') + '/' + can(H, a, 'Opt', 'UC') + ' opp ' + can(H, d, 'Opt', 'U') + '/' + can(H, d, 'Opt', 'UC') + ' oppCreature ' + can(H, d, 'Savannah Lions', 'W'); }, 'own cannot/can opp cannot/can oppCreature can'],
  ['Grand Arbiter: own W/U {1} less (generic), opponents {1} more', (H, a, d) => { H.put(a + ':Grand Arbiter Augustin IV'); return 'ownW ' + can(H, a, 'Savannah Lions', '') + ' ownU ' + can(H, a, 'Divination', 'U') + '/' + can(H, a, 'Divination', 'UC') + ' ownR ' + can(H, a, 'Shock', '') + ' opp ' + can(H, d, 'Opt', 'U') + '/' + can(H, d, 'Opt', 'UC'); }, 'ownW cannot ownU cannot/can ownR cannot opp cannot/can'],
  ["Defense Grid: {3} more except on its controller's turn", (H, a, d) => { H.put(a + ':Defense Grid'); const g = H.G(a), D = H.G(d); const own = can(H, a, 'Opt', 'U'); H.t.active = g; D.phase = 'opp'; const o = hand(H, d, 'Opt'); pool(D, 'UCCC'); const i = D.castable(o, 'hand'); D.you.pool.length = 0; pool(D, 'UCC'); const j = D.castable(o, 'hand'); D.you.pool.length = 0; return 'ownTurn ' + own + ' oppOffTurn ' + (i ? 'can' : 'cannot') + '/' + (j ? 'can' : 'cannot'); }, 'ownTurn can oppOffTurn can/cannot'],
  ["God-Pharaoh's Statue: opponents {2} more", (H, a, d) => { H.put(a + ":God-Pharaoh's Statue"); return 'own ' + can(H, a, 'Opt', 'U') + ' opp ' + can(H, d, 'Opt', 'UC') + '/' + can(H, d, 'Opt', 'UCC') + ' third ' + can(H, NX[d], 'Opt', 'UCC'); }, 'own can opp cannot/can third can'],
  ['Charix: a spell that targets it pays {2} more or aims elsewhere', (H, a, d) => { H.put(a + ':Charix, the Raging Isle'); H.put(a + ':Hill Giant'); H.cast(d + ':Doom Blade', { pool: 'BC', aim: a + ':Charix, the Raging Isle' }); const one = bfn(H, a); H.cast(d + ':Swords to Plowshares', { pool: 'WCC', aim: a + ':Charix, the Raging Isle' }); return 'BC ' + one + ' | WCC ' + bfn(H, a); }, 'BC Charix, the Raging Isle | WCC '],
  ["Herald's Horn: the chosen type, its controller", (H, a, d) => { H.G(a).pilot.chooseCreatureType = () => 'giant'; H.cast(a + ":Herald's Horn"); return 'giant ' + can(H, a, 'Hill Giant', 'RCC') + ' lions ' + can(H, a, 'Savannah Lions', '') + ' oppGiant ' + can(H, d, 'Hill Giant', 'RCC'); }, 'giant can lions cannot oppGiant cannot'],
  ["Urza's Incubator: the chosen type {2} less", (H, a, d) => { H.G(a).pilot.chooseCreatureType = () => 'dragon'; H.cast(a + ":Urza's Incubator"); return 'dragon ' + can(H, a, 'Shivan Dragon', 'RRCC') + '/' + can(H, a, 'Shivan Dragon', 'RRC') + ' oppDragon ' + can(H, d, 'Shivan Dragon', 'RRCC'); }, 'dragon can/cannot oppDragon cannot'],
  ['Goreclaw: power 4 or greater only', (H, a, d) => { H.put(a + ':Goreclaw, Terror of Qal Sisma'); return 'shivan ' + can(H, a, 'Shivan Dragon', 'RRCC') + ' giant ' + can(H, a, 'Hill Giant', 'RC') + ' opp ' + can(H, d, 'Shivan Dragon', 'RRCC'); }, 'shivan can giant cannot opp cannot'],
  ['Foundry Inspector: artifacts, down to {0}', (H, a, d) => { H.put(a + ':Foundry Inspector'); return 'own ' + can(H, a, 'Mind Stone', 'C') + '/' + can(H, a, 'Sol Ring', '') + ' opp ' + can(H, d, 'Mind Stone', 'C'); }, 'own can/can opp cannot'],
  ["Jhoira's Familiar: historic spells (artifacts, legendaries, Sagas)", (H, a, d) => { H.put(a + ":Jhoira's Familiar"); return 'artifact ' + can(H, a, 'Mind Stone', 'C') + ' legendary ' + can(H, a, 'Thalia, Guardian of Thraben', 'W') + ' div ' + can(H, a, 'Divination', 'UC') + ' opp ' + can(H, d, 'Mind Stone', 'C'); }, 'artifact can legendary can div cannot opp cannot'],
  ['Aura of Silence: opponents artifacts {2} more', (H, a, d) => { H.put(a + ':Aura of Silence'); return 'own ' + can(H, a, 'Mind Stone', 'CC') + ' opp ' + can(H, d, 'Mind Stone', 'CCC') + '/' + can(H, d, 'Mind Stone', 'CCCC'); }, 'own can opp cannot/can'],
  ['Baral: instants and sorceries', (H, a, d) => { H.put(a + ':Baral, Chief of Compliance'); return 'div ' + can(H, a, 'Divination', 'UC') + ' giant ' + can(H, a, 'Hill Giant', 'RCC') + ' opp ' + can(H, d, 'Divination', 'UC'); }, 'div can giant cannot opp cannot'],
  ['Dragonspeaker Shaman: Dragons {2} less', (H, a, d) => { H.put(a + ':Dragonspeaker Shaman'); return 'shivan ' + can(H, a, 'Shivan Dragon', 'RRCC') + '/' + can(H, a, 'Shivan Dragon', 'RRC') + ' opp ' + can(H, d, 'Shivan Dragon', 'RRCC'); }, 'shivan can/cannot opp cannot'],
  ['Danitha: Auras and Equipment', (H, a, d) => { H.put(a + ':Danitha Capashen, Paragon'); return 'pacifism ' + can(H, a, 'Pacifism', 'W') + ' bonesplitter ' + can(H, a, 'Bonesplitter', '') + ' opp ' + can(H, d, 'Pacifism', 'W'); }, 'pacifism can bonesplitter can opp cannot'],
  ['Cloud Key: the chosen card type', (H, a, d) => { H.G(a).pilot.chooseCardType = () => 'instant'; H.cast(a + ':Cloud Key'); return 'opt ' + can(H, a, 'Opt', 'U') + ' div ' + can(H, a, 'Divination', 'UC') + ' opp ' + can(H, d, 'Divination', 'UC'); }, 'opt can div cannot opp cannot'],
  ['Longshot: noncreature spells', (H, a, d) => { H.put(a + ':Longshot, Rebel Bowman'); return 'div ' + can(H, a, 'Divination', 'UC') + ' giant ' + can(H, a, 'Hill Giant', 'RCC') + ' opp ' + can(H, d, 'Divination', 'UC'); }, 'div can giant cannot opp cannot'],
  ['Treasure Cruise: delve 5', (H, a) => { const g = H.G(a); for (const n of ['Opt', 'Brainstorm', 'Shock', 'Lightning Bolt', 'Divination']) g.move(H.find(a + ':' + n), 'graveyard'); return can(H, a, 'Treasure Cruise', 'UCCC') + '/' + can(H, a, 'Treasure Cruise', 'UC'); }, 'can/cannot'],
  ['Chord of Calling: convoke pays {G} only with green creatures', (H, a) => { const g = H.G(a); emptyHand(H, a); g.phase = 'main2'; for (const n of ['Llanowar Elves', 'Savannah Lions', 'Hill Giant']) H.put(a + ':' + n); return can(H, a, 'Chord of Calling', 'G'); }, 'cannot'],
  // ── the reading check: a cut scope filter.js cannot read is unread (it was a cut that skipped or silently missed in play) ──
  ['cut scopes: Inquisitive Glimmer\'s unlock cut read (scope unlock, {1}); Mana Matrix unread; Spectacle Mage, Eluge read (T326, trip3)', (H, a) => { const RC = require('../engine2/sim/read/cost.js'); return ['Inquisitive Glimmer', 'Mana Matrix', 'Spectacle Mage', 'Eluge, the Shoreless Sea'].map(n => { const d = H.def(n); const rs = d.statics.flatMap(r => (r.a.effects || []).filter(e => e.op === 'cost_reduction').map(e => RC.read(e, r.a, d))); const ul = rs.find(r => r.scope === 'unlock'); return n.split(/[ ,]/)[0] + ':' + (ul ? 'unlock' + ul.generic + (rs.some(r => r.unread) ? '+unread' : '') : rs.some(r => r.unread)); }).join(' '); }, 'Inquisitive:unlock1 Mana:true Spectacle:false Eluge:false'],   // trip3: Spectacle Mage's "instant and/or sorcery spells" is read (read/cost.js);   // T326: Eluge's {U} (or {1}) for each flooded land is read (read/cost.js cutEach, orOne; rows in scripts/sim-part-t326-test.js);   // T200: Glimmer's "Unlock costs you pay cost {1} less" is read (scope 'unlock', played in scripts/sim-part-t200-test.js); its spell cut stays read
  // ── activation costs ──
  ['Polluted Delta: {T}, pay 1 life, sacrifice', (H, a) => { const g = H.G(a); H.put(a + ':Polluted Delta'); const l0 = g.you.life; H.activate(a + ':Polluted Delta', 0); return 'life' + (g.you.life - l0) + ' bf ' + bfn(H, a) + ' gy ' + z(H, a, 'graveyard'); }, 'life-1 bf Island gy Polluted Delta'],
  ['Evolving Wilds: tapped, no activation', (H, a) => { H.put(a + ':Evolving Wilds').tapped = true; return 'act ' + H.activate(a + ':Evolving Wilds', 0); }, 'act null'],
  ['Mystic Forge: {T}, pay 1 life: exile the top card', (H, a) => { const g = H.G(a); H.put(a + ':Mystic Forge'); const l0 = g.you.life; const top = g.you.library[0].def.name; const r = H.activate(a + ':Mystic Forge', 0); return 'act ' + r + ' life' + (g.you.life - l0) + ' ' + (g.you.exile.map(o => o.def.name).includes(top) ? 'topExiled' : 'top kept'); }, 'act true life-1 topExiled'],
  ['Necropotence: pay 1 life', (H, a) => { const g = H.G(a); H.put(a + ':Necropotence'); const l0 = g.you.life; const r = H.activate(a + ':Necropotence', 0); return 'act ' + r + ' life' + (g.you.life - l0) + ' exiled ' + g.you.exile.length; }, 'act true life-1 exiled 1'],
  ['Viscera Seer: sacrifices itself when alone', (H, a) => { H.put(a + ':Viscera Seer'); return 'act ' + H.activate(a + ':Viscera Seer', 0) + ' bf ' + bfn(H, a); }, 'act true bf '],
  ['Goblin Bombardment: sacrifice a creature, 1 damage', (H, a, d) => { H.put(a + ':Goblin Bombardment'); H.put(a + ':Savannah Lions'); const L0 = life0(H); const r = H.activate(a + ':Goblin Bombardment', 0, { aim: 'player:' + d }); return 'act ' + r + ' ' + lifeD(H, a, L0) + ' gy ' + z(H, a, 'graveyard'); }, 'act true dl 0,-1,0 gy Savannah Lions'],
];

let fails = 0;
for (const [name, act, want] of ROWS) {
  const out = [];
  for (const a of S) {
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    out.push(got);
    if (got !== want) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
console.log(`sim-part-t105: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
