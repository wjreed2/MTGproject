#!/usr/bin/env node
'use strict';
// Part test T94 (12 Dec): keyword abilities and combat rules of verified cards, played on the three-seat table of
// scripts/sim-seat-harness.js. Each row is played three times (the attacker / caster on me, op, op2; the defender is the next
// seat) and must give the same exact outcome every time: deathtouch + trample assignment (702.19c, lethal is 1), first strike and
// double strike (two damage steps, lifelink and combat damage triggers each step), infect / wither / toxic / poisonous (counters,
// not damage), menace, flying / reach, defender, vigilance, protection (DEBT), indestructible vs lethal damage / destroy / 0
// toughness / -1/-1 counters, ward, hexproof / shroud, prowess, storm counting every player's spells, flashback, delve, evoke,
// multikicker, buyback, escape, embalm, unearth, dash, blitz, bestow, disturb, prototype, morph, proliferate, convoke.
// Card rows + IR: scripts/fixtures/parts/t94-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t94-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, NX2 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const alive = (H, s) => (H.ref(s).o ? 'alive' : 'dead');
const dmg = (H, s) => { const o = H.ref(s).o; return o ? 'dmg' + (o.damage || 0) : 'dead'; };
const pz = (H, s) => 'poison' + (H.G(s).you.poison || 0);
const hand = (H, s) => H.G(s).you.hand.length;
const attach = (H, s, aura, host) => { H.ref(s + ':' + aura).o.attachedTo = H.ref(s + ':' + host).o; H.settle(); };
let fails = 0, n = 0;
function play(row) {
  const out = [];
  for (const a of S) {
    const d = NX[a];
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      for (const c of row.mine || []) H.put(a + ':' + c);
      for (const c of row.theirs || []) H.put(d + ':' + c);
      if (row.pre) row.pre(H, a, d);
      const L0 = S.map(s => H.G(s).you.life);
      let r;
      if (row.combat) {
        const bl = {}; for (const [b, x] of row.blocks || []) bl[d + ':' + b] = a + ':' + x;
        H.turn(a, { attack: [[a + ':' + row.combat, d]] }, { [d]: { blocks: bl } });
      } else r = row.act(H, a, d);
      const dl = S.map((s, i) => H.G(s).you.life - L0[i]);
      got = row.check(H, a, d, dl[S.indexOf(a)], dl[S.indexOf(d)], r);
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    out.push(got);
  }
  n++;
  const bad = out.map((g, i) => (g === row.want ? null : `${S[i]}: got "${g}"`)).filter(Boolean);
  if (bad.length) { fails++; console.log(`FAIL ${row.name}: want "${row.want}"; ${bad.join('; ')}`); }
}
const rows = [
  // combat damage
  { name: 'deathtouch attacker blocked by two: both blockers die, it dies', mine: ['Questing Beast'], theirs: ['Hill Giant', 'Craw Wurm'], combat: 'Questing Beast', blocks: [['Hill Giant', 'Questing Beast'], ['Craw Wurm', 'Questing Beast']], check: (H, a, d) => `${alive(H, d + ':Hill Giant')} ${alive(H, d + ':Craw Wurm')} ${alive(H, a + ':Questing Beast')}`, want: 'dead dead dead' },
  { name: 'deathtouch + trample: 1 to the blocker, the rest tramples over (702.19c)', mine: ['Questing Beast', 'Rancor'], theirs: ['Craw Wurm'], pre: (H, a) => attach(H, a, 'Rancor', 'Questing Beast'), combat: 'Questing Beast', blocks: [['Craw Wurm', 'Questing Beast']], check: (H, a, d, la, ld) => `${alive(H, d + ':Craw Wurm')} ${ld}`, want: 'dead -5' },
  { name: 'deathtouch + trample over a damaged blocker', mine: ['Questing Beast', 'Rancor'], theirs: ['Craw Wurm'], pre: (H, a, d) => { attach(H, a, 'Rancor', 'Questing Beast'); H.ref(d + ':Craw Wurm').o.damage = 3; }, combat: 'Questing Beast', blocks: [['Craw Wurm', 'Questing Beast']], check: (H, a, d, la, ld) => `${ld}`, want: '-5' },
  { name: 'trample over a 1-toughness chump blocker', mine: ['Craw Wurm', 'Rancor'], theirs: ['Savannah Lions'], pre: (H, a) => attach(H, a, 'Rancor', 'Craw Wurm'), combat: 'Craw Wurm', blocks: [['Savannah Lions', 'Craw Wurm']], check: (H, a, d, la, ld) => `${ld}`, want: '-7' },
  { name: 'first strike kills the blocker before it deals damage', mine: ['Fencing Ace'], theirs: ['Savannah Lions'], combat: 'Fencing Ace', blocks: [['Savannah Lions', 'Fencing Ace']], check: (H, a, d) => `${dmg(H, a + ':Fencing Ace')} ${alive(H, d + ':Savannah Lions')}`, want: 'dmg0 dead' },
  { name: 'double strike unblocked deals damage twice', mine: ['Fencing Ace'], combat: 'Fencing Ace', check: (H, a, d, la, ld) => `${ld}`, want: '-2' },
  { name: 'double strike blocked: both steps hit the blocker, no trample = no player damage', mine: ['Fencing Ace'], theirs: ['Ornithopter'], combat: 'Fencing Ace', blocks: [['Ornithopter', 'Fencing Ace']], check: (H, a, d, la, ld) => `${ld} ${alive(H, d + ':Ornithopter')}`, want: '0 dead' },
  { name: 'double strike + trample: the blocker died in the first step, the second step all to the player', mine: ['Fencing Ace', 'Rancor'], theirs: ['Savannah Lions'], pre: (H, a) => attach(H, a, 'Rancor', 'Fencing Ace'), combat: 'Fencing Ace', blocks: [['Savannah Lions', 'Fencing Ace']], check: (H, a, d, la, ld) => `${ld} ${alive(H, a + ':Fencing Ace')}`, want: '-5 alive' },
  { name: 'double strike + lifelink gains life each step', mine: ['Hill Giant', 'True Conviction'], combat: 'Hill Giant', check: (H, a, d, la, ld) => `${ld} ${la}`, want: '-6 6' },
  { name: 'first strike + lifelink', mine: ['Lyra Dawnbringer'], combat: 'Lyra Dawnbringer', check: (H, a, d, la, ld) => `${ld} ${la}`, want: '-5 5' },
  { name: 'double strike: a combat damage trigger fires in each step', mine: ['Ninja of the Deep Hours', 'True Conviction'], combat: 'Ninja of the Deep Hours', check: (H, a, d, la, ld) => `${ld} ${hand(H, a)}`, want: '-4 3' },
  { name: 'lifelink is damage dealt: a 2-power lifelinker blocked by a 0/2 gains 2', mine: ['Vampire Nighthawk'], theirs: ['Ornithopter'], combat: 'Vampire Nighthawk', blocks: [['Ornithopter', 'Vampire Nighthawk']], check: (H, a, d, la) => `${la} ${alive(H, d + ':Ornithopter')}`, want: '2 dead' },
  { name: 'infect to a player is poison, not life loss', mine: ['Glistener Elf'], combat: 'Glistener Elf', check: (H, a, d, la, ld) => `${ld} ${pz(H, d)}`, want: '0 poison1' },
  { name: 'infect to a creature is -1/-1 counters', mine: ['Glistener Elf'], theirs: ['Hill Giant'], combat: 'Glistener Elf', blocks: [['Hill Giant', 'Glistener Elf']], check: (H, a, d) => `${H.pt(d + ':Hill Giant')} ${H.ctr(d + ':Hill Giant', '-1/-1')}`, want: '2/2 1' },
  { name: 'infect + double strike + lifelink: two poison, life gained', mine: ['Glistener Elf', 'True Conviction'], combat: 'Glistener Elf', check: (H, a, d, la, ld) => `${ld} ${pz(H, d)} ${la}`, want: '0 poison2 2' },
  { name: 'wither: -1/-1 counters, no marked damage', mine: ['Boggart Ram-Gang'], theirs: ['Craw Wurm'], combat: 'Boggart Ram-Gang', blocks: [['Craw Wurm', 'Boggart Ram-Gang']], check: (H, a, d) => `${H.pt(d + ':Craw Wurm')} ${dmg(H, d + ':Craw Wurm')}`, want: '3/1 dmg0' },
  { name: 'wither kills an indestructible creature (0 toughness)', mine: ['Boggart Ram-Gang'], theirs: ['Darksteel Myr'], combat: 'Boggart Ram-Gang', blocks: [['Darksteel Myr', 'Boggart Ram-Gang']], check: (H, a, d) => alive(H, d + ':Darksteel Myr'), want: 'dead' },
  { name: 'toxic: damage and a poison counter', mine: ['Bilious Skulldweller'], combat: 'Bilious Skulldweller', check: (H, a, d, la, ld) => `${ld} ${pz(H, d)}`, want: '-1 poison1' },
  { name: 'toxic blocked: no poison', mine: ['Bilious Skulldweller'], theirs: ['Hill Giant'], combat: 'Bilious Skulldweller', blocks: [['Hill Giant', 'Bilious Skulldweller']], check: (H, a, d) => `${pz(H, d)} ${alive(H, d + ':Hill Giant')}`, want: 'poison0 dead' },
  { name: 'poisonous: damage and a poison counter', mine: ['Pit Scorpion'], combat: 'Pit Scorpion', check: (H, a, d, la, ld) => `${ld} ${pz(H, d)}`, want: '-1 poison1' },
  { name: 'menace: one blocker is not allowed', mine: ['Goblin Heelcutter'], theirs: ['Hill Giant'], combat: 'Goblin Heelcutter', blocks: [['Hill Giant', 'Goblin Heelcutter']], check: (H, a, d, la, ld) => `${ld} ${dmg(H, d + ':Hill Giant')}`, want: '-3 dmg0' },
  { name: 'menace: two blockers are', mine: ['Goblin Heelcutter'], theirs: ['Hill Giant', 'Savannah Lions'], combat: 'Goblin Heelcutter', blocks: [['Hill Giant', 'Goblin Heelcutter'], ['Savannah Lions', 'Goblin Heelcutter']], check: (H, a, d, la, ld) => `${ld} ${alive(H, a + ':Goblin Heelcutter')}`, want: '0 dead' },
  { name: 'flying: a ground creature cannot block it', mine: ['Wind Drake'], theirs: ['Hill Giant'], combat: 'Wind Drake', blocks: [['Hill Giant', 'Wind Drake']], check: (H, a, d, la, ld) => `${ld}`, want: '-2' },
  { name: 'reach blocks flying', mine: ['Wind Drake'], theirs: ['Giant Spider'], combat: 'Wind Drake', blocks: [['Giant Spider', 'Wind Drake']], check: (H, a, d, la, ld) => `${ld} ${alive(H, a + ':Wind Drake')}`, want: '0 dead' },
  { name: 'defender cannot attack', mine: ['Wall of Omens'], combat: 'Wall of Omens', check: (H, a, d, la, ld) => `${ld}`, want: '0' },
  { name: 'vigilance: attacks untapped', mine: ['Serra Angel'], combat: 'Serra Angel', check: (H, a, d, la, ld) => `${ld} ${!!H.ref(a + ':Serra Angel').o.tapped}`, want: '-4 false' },
  { name: 'protection from black: a black creature cannot block it', mine: ['White Knight'], theirs: ['Typhoid Rats'], combat: 'White Knight', blocks: [['Typhoid Rats', 'White Knight']], check: (H, a, d, la, ld) => `${ld} ${alive(H, d + ':Typhoid Rats')}`, want: '-2 alive' },
  { name: 'protection from white: damage from a white attacker is prevented', mine: ['Savannah Lions'], theirs: ['Black Knight'], combat: 'Savannah Lions', blocks: [['Black Knight', 'Savannah Lions']], check: (H, a, d) => `${dmg(H, d + ':Black Knight')} ${alive(H, a + ':Savannah Lions')}`, want: 'dmg0 dead' },
  { name: 'indestructible survives lethal damage', mine: ['Craw Wurm'], theirs: ['Darksteel Myr'], combat: 'Craw Wurm', blocks: [['Darksteel Myr', 'Craw Wurm']], check: (H, a, d) => alive(H, d + ':Darksteel Myr'), want: 'alive' },
  { name: 'indestructible survives deathtouch', mine: ['Questing Beast'], theirs: ['Darksteel Myr'], combat: 'Questing Beast', blocks: [['Darksteel Myr', 'Questing Beast']], check: (H, a, d) => alive(H, d + ':Darksteel Myr'), want: 'alive' },
  // casts and targets
  { name: 'ward {2} unpaid counters the spell', theirs: ['Waterfall Aerialist'], act: (H, a, d) => H.cast(a + ':Shock', { aim: d + ':Waterfall Aerialist', pool: ['R'] }), check: (H, a, d) => `${alive(H, d + ':Waterfall Aerialist')} ${H.z(a, 'graveyard')}`, want: 'alive Shock' },
  { name: 'hexproof: its controller may target it', mine: ['Slippery Bogle'], act: (H, a) => H.cast(a + ':Giant Growth', { aim: a + ':Slippery Bogle' }), check: (H, a) => H.pt(a + ':Slippery Bogle'), want: '4/4' },
  { name: 'shroud: not even its controller', mine: ['Argothian Enchantress'], act: (H, a) => H.cast(a + ':Giant Growth', { aim: a + ':Argothian Enchantress' }), check: (H, a) => H.pt(a + ':Argothian Enchantress'), want: '0/1' },
  { name: 'protection from black: not the target of a black spell', theirs: ['White Knight'], act: (H, a, d) => H.cast(a + ':Murder', { aim: d + ':White Knight' }), check: (H, a, d) => alive(H, d + ':White Knight'), want: 'alive' },
  { name: 'protection from white: a white Aura cannot enchant it', theirs: ['Black Knight'], act: (H, a, d) => !!H.cast(a + ':Pacifism', { aim: d + ':Black Knight' }), check: (H, a, d, la, ld, r) => `${r}`, want: 'false' },
  { name: 'protection gained later: the Aura falls off (704.5m)', mine: ['Hill Giant'], act: (H, a, d) => { H.cast(d + ':Pacifism', { aim: a + ':Hill Giant' }); H.G(a).pilot.chooseColor = () => 'W'; H.cast(a + ':Gods Willing', { aim: a + ':Hill Giant' }); }, check: (H, a, d) => `${H.z(d, 'graveyard')}`, want: 'Pacifism' },
  { name: 'indestructible vs destroy', theirs: ['Darksteel Myr'], act: (H, a, d) => H.cast(a + ':Murder', { aim: d + ':Darksteel Myr' }), check: (H, a, d) => alive(H, d + ':Darksteel Myr'), want: 'alive' },
  { name: 'indestructible at 0 toughness dies', theirs: ['Darksteel Myr'], act: (H, a, d) => H.cast(a + ':Grasp of Darkness', { aim: d + ':Darksteel Myr' }), check: (H, a, d) => alive(H, d + ':Darksteel Myr'), want: 'dead' },
  { name: 'prowess: your noncreature spell only', mine: ['Monastery Swiftspear'], act: (H, a, d) => { H.cast(a + ':Opt'); const p1 = H.pt(a + ':Monastery Swiftspear'); H.cast(d + ':Opt'); return p1 + ' ' + H.pt(a + ':Monastery Swiftspear'); }, check: (H, a, d, la, ld, r) => r, want: '2/3 2/3' },
  { name: 'storm counts the spells every player cast this turn', act: (H, a, d) => { H.cast(d + ':Opt'); H.cast(NX2[a] + ':Opt'); H.cast(a + ':Grapeshot', { aim: 'player:' + d }); }, check: (H, a, d, la, ld) => `${ld}`, want: '-3' },
  { name: 'flashback: cast from the graveyard, then exiled', act: (H, a) => { H.put(a + ':Think Twice', 'graveyard'); const h0 = hand(H, a); H.cast(a + ':Think Twice', { from: 'graveyard', mode: 'flashback' }); return hand(H, a) - h0; }, check: (H, a, d, la, ld, r) => `${r} ${H.z(a, 'exile')} ${H.z(a, 'graveyard').length}`, want: '1 Think Twice 0' },
  { name: 'delve exiles five cards for {5}', act: (H, a) => { for (const c of ['Opt', 'Shock', 'Murder', 'Unsummon', 'Terror']) H.put(a + ':' + c, 'graveyard'); return !!H.cast(a + ':Gurmag Angler', { pool: ['B', 'C'] }); }, check: (H, a, d, la, ld, r) => `${r} ${H.bf(a).includes('Gurmag Angler')} ${H.z(a, 'exile').length}`, want: 'true true 5' },
  { name: 'evoke: enters, draws two, is sacrificed', act: (H, a) => { const h0 = hand(H, a); H.cast(a + ':Mulldrifter', { mode: 'evoke', pool: ['U', 'C', 'C'] }); return hand(H, a) - h0; }, check: (H, a, d, la, ld, r) => `${r} ${H.z(a, 'graveyard')}`, want: '2 Mulldrifter' },
  { name: 'multikicker twice: two charge counters', act: (H, a) => { const g = H.G(a); const ob = H.put(a + ':Everflowing Chalice', 'hand'); for (let i = 0; i < 6; i++) g.you.pool.push('C'); const info = g.castable(ob, 'hand'); info.kicks = 2; g.cast(ob, info); g.you.pool.length = 0; H.settle(); return H.ctr(a + ':Everflowing Chalice', 'charge'); }, check: (H, a, d, la, ld, r) => `${r}`, want: '2' },
  { name: 'buyback: the spell returns to its owner\'s hand', theirs: ['Hill Giant'], act: (H, a, d) => { const g = H.G(a); const ob = H.put(a + ':Capsize', 'hand'); for (let i = 0; i < 6; i++) g.you.pool.push('U'); const info = g.castable(ob, 'hand'); info.buyback = true; info.kicks = 1; H.aim(g, d + ':Hill Giant'); g.cast(ob, info); g.you.pool.length = 0; H.settle(); }, check: (H, a, d) => `${H.z(a, 'hand').includes('Capsize')} ${H.z(d, 'hand').includes('Hill Giant')}`, want: 'true true' },
  { name: 'escape: exile five others, it stays (escaped)', act: (H, a) => { for (const c of ['Opt', 'Shock', 'Murder', 'Unsummon', 'Terror', 'Think Twice']) H.put(a + ':' + c, 'graveyard'); H.put(a + ':Uro, Titan of Nature\'s Wrath', 'graveyard'); return !!H.cast(a + ':Uro, Titan of Nature\'s Wrath', { from: 'graveyard', mode: 'escape' }); }, check: (H, a, d, la, ld, r) => `${r} ${H.bf(a).some(x => /Uro/.test(x))} ${H.z(a, 'exile').length} ${la}`, want: 'true true 5 3' },
  { name: 'embalm: card exiled, a white Zombie token copy with no mana value', act: (H, a) => { H.put(a + ':Sacred Cat', 'graveyard'); const g = H.G(a); g.you.pool.push('W'); const o = g.graveyardKeywordOptions().find(x => x.kind === 'embalm'); g.useGraveyardKeyword(o); H.settle(); }, check: (H, a) => { const o = H.G(a).bf.find(x => /Cat/.test(x.def.name)); return `${H.z(a, 'exile')} ${!!o.isToken} ${o.def.colors} ${o.def.subtypes.includes('Zombie')} ${o.def.mv} ${H.G(a).chars(o).keywords.has('lifelink')}`; }, want: 'Sacred Cat true W true 0 true' },
  { name: 'unearth: returns, exiled at the end step', act: (H, a) => { H.put(a + ':Hellspark Elemental', 'graveyard'); const g = H.G(a); g.you.pool.push('R', 'R'); const o = g.graveyardKeywordOptions().find(x => x.kind === 'unearth'); g.useGraveyardKeyword(o); H.settle(); const on = H.bf(a).join(); H.turn(a, {}); return on; }, check: (H, a, d, la, ld, r) => `${r} ${H.z(a, 'exile')} ${H.z(a, 'graveyard').length}`, want: 'Hellspark Elemental Hellspark Elemental 0' },
  { name: 'dash: back to hand at the end step', act: (H, a) => { H.cast(a + ':Goblin Heelcutter', { mode: 'dash' }); H.turn(a, {}); }, check: (H, a) => `${H.z(a, 'hand').includes('Goblin Heelcutter')} ${H.bf(a).includes('Goblin Heelcutter')}`, want: 'true false' },
  { name: 'blitz: haste, sacrificed at the end step, its dies trigger', act: (H, a) => { H.cast(a + ':Riveteers Requisitioner', { mode: 'blitz' }); const o = H.ref(a + ':Riveteers Requisitioner').o; const hs = H.G(a).chars(o).keywords.has('haste'); H.turn(a, {}); return hs; }, check: (H, a, d, la, ld, r) => `${r} ${H.z(a, 'graveyard').includes('Riveteers Requisitioner')} ${H.bf(a).includes('Treasure')}`, want: 'true true true' },
  { name: 'bestow: an Aura; when the host dies it is a creature', mine: ['Hill Giant'], act: (H, a) => { H.cast(a + ':Boon Satyr', { mode: 'bestow', aim: a + ':Hill Giant' }); const p = H.pt(a + ':Hill Giant'); H.G(a).destroy(H.ref(a + ':Hill Giant').o); H.settle(); return p + ' ' + H.pt(a + ':Boon Satyr'); }, check: (H, a, d, la, ld, r) => r, want: '7/5 4/2' },
  { name: 'disturb: back face; exiled when it would go to the graveyard', act: (H, a) => { H.put(a + ':Lunarch Veteran', 'graveyard'); H.cast(a + ':Lunarch Veteran', { from: 'graveyard', mode: 'disturb' }); const n = H.bf(a).join(); H.G(a).destroy(H.G(a).bf[0]); H.settle(); return n; }, check: (H, a, d, la, ld, r) => `${r} ${H.z(a, 'exile')} ${H.z(a, 'graveyard').length}`, want: 'Luminous Phantom Lunarch Veteran 0' },
  { name: 'prototype: the smaller P/T', act: (H, a) => { H.cast(a + ':Phyrexian Fleshgorger', { mode: 'prototype' }); return H.pt(a + ':Phyrexian Fleshgorger'); }, check: (H, a, d, la, ld, r) => r, want: '3/3' },
  { name: 'morph: a face-down 2/2 for {3}', act: (H, a) => { H.cast(a + ':Exalted Angel', { mode: 'facedown', pool: ['C', 'C', 'C'] }); const o = H.G(a).bf[0]; const c = H.G(a).chars(o); return `${c.power}/${c.toughness} ${!!o.faceDown}`; }, check: (H, a, d, la, ld, r) => r, want: '2/2 true' },
  { name: 'proliferate: poison and a permanent\'s counter', mine: ['Thrummingbird', 'Everflowing Chalice'], pre: (H, a, d) => { H.ref(a + ':Everflowing Chalice').o.counters = { charge: 1 }; H.G(d).you.poison = 2; }, combat: 'Thrummingbird', check: (H, a, d) => `${pz(H, d)} ${H.ctr(a + ':Everflowing Chalice', 'charge')}`, want: 'poison3 2' },
  // T94 fix: an AI convoke payment put the only creature of a needed colour on {1} while a mana creature could pay that {1}
  { name: 'convoke (AI): a red creature pays {R}, the mana elf pays {1}', mine: ['Llanowar Elves', 'Savannah Lions', 'Hill Giant'], act: (H, a, d) => { H.G(a).phase = 'main2'; return !!H.cast(a + ':Stoke the Flames', { aim: 'player:' + d, pool: ['R'] }); }, check: (H, a, d, la, ld, r) => `${r} ${H.G(a).bf.filter(o => o.tapped).length} ${ld}`, want: 'true 3 -4' },
  { name: 'convoke (AI): not castable with one red creature and no red mana', mine: ['Llanowar Elves', 'Savannah Lions', 'Hill Giant', 'Elvish Mystic'], act: (H, a, d) => { H.G(a).phase = 'main2'; return !!H.cast(a + ':Stoke the Flames', { aim: 'player:' + d, pool: [] }); }, check: (H, a, d, la, ld, r) => `${r} ${ld}`, want: 'false 0' },
];
const F = process.argv[2];
for (const r of rows) if (!F || r.name.includes(F)) play(r);
console.log(`T94 keyword/combat rows: ${n - fails}/${n} pass (each on three seats)`);
process.exit(fails ? 1 : 0);
