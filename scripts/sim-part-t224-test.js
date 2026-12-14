#!/usr/bin/env node
'use strict';
// Part test T224 (top-10000 cards, T218's mixed shard continued), each a general rule:
//  - read/extra_turn.js: "For each five counters removed this way, take an extra turn after this one" (Sage of Hours): one
//    turn per whole N of the counters the ability's cost really removed (ctx.removedCounters).
//  - read/branch.js 'self_on_creature': "As long as this Equipment is attached to a creature" (Pact Weapon's can't-lose for 0 life).
//  - SILENT FAULT: "draw a card and reveal it. ... X is that card's mana value" read the trigger's creature (Pact Weapon gave +4/+4
//    for a drawn Giant Growth on a Hill Giant): effects.js draw makes the drawn card ctx.last.
//  - read/scry.js form 'look': "Look at the top X cards of your library, then put them back in any order" filed as a scry is the
//    look-at reader's reorder (no scry: nothing goes to the bottom; Soothsaying).
//  - read/scry.js form 'more' + effects.js scryCards: "You may look at an additional two cards each time you surveil" (Enhanced
//    Surveillance): its controller's surveils look at two more; other players' do not.
//  - read/tap.js + filter.js "that didn't attack this turn"; read/damage.js: "deals damage to the player equal to ..." on an
//    each-player step trigger is the step's player, not every player (Angel's Trumpet).
//  - read/tap.js own_choice n 'ctr' + byActive: "that player taps an untapped artifact, creature, or land they control for each
//    fade counter on this artifact" (Tangle Wire): the upkeep player's choice, as many as they can.
//  - read/damage.js volunteer 'target': "Target opponent may have Risk Factor deal 4 damage to them. If that player doesn't, ..."
//    only the targeted opponent is asked (effects.js chosenPlayer on the stack).
//  - read/reanimate.js form 'commanders': "Put all commanders you own from the command zone and from your graveyard into your
//    hand" (Campfire, one record per zone); then the graveyard is shuffled into the library.
//  - read/remove_counter.js from 'among': "remove up to three stun counters from among all permanents" (Sensational Spider-Man):
//    any permanents', up to three in all; "the number of stun counters removed this way" draws that many.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t224-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const n = (H, s, re) => H.bf(s).filter(x => re.test(x)).length;
const onTop = (H, s, names) => { const g = H.G(s), L = g.you.library; for (const nm of names.slice().reverse()) { const o = H.find(s + ':' + nm); g.move(o, 'library'); L.splice(L.indexOf(o), 1); L.unshift(o); } };

// -- Sage of Hours: "Remove all +1/+1 counters from this creature: For each five counters removed this way, take an extra turn after this one." --
for (const [k, want] of [[11, 2], [4, 0]]) row(`Sage of Hours: ${k} counters removed: ${want} extra turns for a only`, (H, a, d, e, L) => {
  const sg = H.put(a + ':Sage of Hours'); sg.counters = { '+1/+1': k }; H.G(a).dirty();
  const before = S.map(s => H.G(s).you.extraTurns || 0);
  check(L + ': activated', H.activate(a + ':Sage of Hours', 0) === true);
  check(L + ': no counters left', !((sg.counters || {})['+1/+1'] > 0), sg.counters);
  const after = S.map(s => H.G(s).you.extraTurns || 0);
  check(L + `: a gets ${want}`, after[S.indexOf(a)] - before[S.indexOf(a)] === want, after);
  check(L + ': no one else', S.every((s, i) => s === a || after[i] === before[i]), after);
  noGap(H, L);
});

// -- Pact Weapon: "As long as this Equipment is attached to a creature, you don't lose the game for having 0 or less life. Whenever equipped creature attacks, draw a card and reveal it. The creature gets +X/+X until end of turn and you lose X life, where X is that card's mana value." --
for (const on of [true, false]) row(`Pact Weapon ${on ? 'on a creature: a stays at 0 life' : 'unattached: a loses at 0 life'}`, (H, a, d, e, L) => {
  const pw = H.put(a + ':Pact Weapon'); const hg = H.put(a + ':Hill Giant'); if (on) pw.attachedTo = hg;
  H.G(a).you.life = 0; H.G(a).dirty();
  for (const s of S) if (!H.G(s).eliminated) H.G(s).sba(); H.settle();
  check(L + `: a ${on ? 'still in' : 'out'}`, !!H.G(a).eliminated === !on, { life: H.G(a).you.life });
  check(L + ': d still in', !H.G(d).eliminated);
  noGap(H, L);
});
row('Pact Weapon: equipped Giant attacks, the drawn Giant Growth (MV 1) gives +1/+1 and a loses 1', (H, a, d, e, L) => {
  const pw = H.put(a + ':Pact Weapon'); const hg = H.put(a + ':Hill Giant'); pw.attachedTo = hg; hg.sick = false; H.G(a).dirty();
  onTop(H, a, ['Swamp', 'Giant Growth']);   // the draw step takes the Swamp
  const life0 = H.G(a).you.life;
  const d0 = H.G(d).you.life;
  H.turn(a, { attack: [[a + ':Hill Giant', d]] });
  check(L + ': Giant Growth drawn', H.z(a, 'hand').includes('Giant Growth'), H.z(a, 'hand'));
  check(L + ': a lost 1 life', H.G(a).you.life === life0 - 1, H.G(a).you.life);
  check(L + ': d took 4 combat damage', H.G(d).you.life === d0 - 4, H.G(d).you.life);
  noGap(H, L);
});

// -- Soothsaying: "{X}: Look at the top X cards of your library, then put them back in any order." --
row('Soothsaying: X=3: a reorders its top three (reversed), nothing leaves the top; d\'s library untouched', (H, a, d, e, L) => {
  H.put(a + ':Soothsaying'); onTop(H, a, ['Swamp', 'Island', 'Mountain']);
  const dTop = H.G(d).you.library.slice(0, 3).map(o => o.def.name);
  H.G(a).pilot.chooseOrder = (g, cs) => cs.slice().reverse();
  check(L + ': activated', H.activate(a + ':Soothsaying', 1, { x: 3, pool: ['C', 'C', 'C'] }) === true);
  check(L + ': top three reversed', H.G(a).you.library.slice(0, 3).map(o => o.def.name).join() === 'Mountain,Island,Swamp', H.G(a).you.library.slice(0, 4).map(o => o.def.name));
  check(L + ': d untouched', H.G(d).you.library.slice(0, 3).map(o => o.def.name).join() === dTop.join());
  noGap(H, L);
});

// -- Enhanced Surveillance: "You may look at an additional two cards each time you surveil. Exile this enchantment: Shuffle your graveyard into your library." --
row('Enhanced Surveillance: a\'s Consider (surveil 1) looks at 3; d\'s Consider looks at 1; exiling it shuffles a\'s graveyard in', (H, a, d, e, L) => {
  H.put(a + ':Enhanced Surveillance');
  const seen = {};
  for (const s of [a, d]) { const p = H.G(s).pilot, f = p.chooseScry; p.chooseScry = (g, cs, away) => { seen[s] = cs.length; return f ? f.call(p, g, cs, away) : null; }; }
  H.cast(a + ':Consider'); H.cast(d + ':Consider');
  check(L + ': a looked at 3', seen[a] === 3, seen);
  check(L + ': d looked at 1', seen[d] === 1, seen);
  const gy = H.z(a, 'graveyard').length, lib = H.G(a).you.library.length;
  check(L + ': a has cards in its graveyard', gy > 0, H.z(a, 'graveyard'));
  check(L + ': exile activated', H.activate(a + ':Enhanced Surveillance', 0) === true);
  check(L + ': Enhanced Surveillance in exile', H.z(a, 'exile').includes('Enhanced Surveillance'), H.z(a, 'exile'));
  check(L + ': graveyard shuffled into the library', H.z(a, 'graveyard').length === 0 && H.G(a).you.library.length === lib + gy, [H.z(a, 'graveyard'), H.G(a).you.library.length, lib, gy]);
  check(L + ': d\'s graveyard kept', H.z(d, 'graveyard').includes('Consider'));
  noGap(H, L);
});

// -- Angel's Trumpet: "All creatures have vigilance. At the beginning of each player's end step, tap all untapped creatures that player controls that didn't attack this turn. This artifact deals damage to the player equal to the number of creatures tapped this way." --
row('Angel\'s Trumpet: a attacks with its Giant (vigilance), its Bears stays home: Bears tapped at a\'s end step, a takes 1; d and e untouched', (H, a, d, e, L) => {
  H.put(d + ":Angel's Trumpet");
  const hg = H.put(a + ':Hill Giant'), gb = H.put(a + ':Grizzly Bears'), dg = H.put(d + ':Hill Giant'); hg.sick = false; gb.sick = false;
  const l0 = S.map(s => H.G(s).you.life);
  H.turn(a, { attack: [[a + ':Hill Giant', e]] });
  check(L + ': attacking Giant untapped (vigilance)', !hg.tapped);
  check(L + ': Bears tapped', gb.tapped === true);
  check(L + ': d\'s Giant untapped', !dg.tapped);
  check(L + ': a took 1', H.G(a).you.life === l0[S.indexOf(a)] - 1, H.G(a).you.life);
  check(L + ': d took none', H.G(d).you.life === l0[S.indexOf(d)], H.G(d).you.life);
  noGap(H, L);
});

// -- Tangle Wire: "At the beginning of each player's upkeep, that player taps an untapped artifact, creature, or land they control for each fade counter on this artifact." --
for (const [k, mine, want] of [[2, 3, 2], [3, 1, 1]]) row(`Tangle Wire with ${k} fade counters: d (${mine} permanents) taps ${want} in its upkeep; a's stay untapped`, (H, a, d, e, L) => {
  const tw = H.put(a + ':Tangle Wire'); tw.counters = { fade: k };
  const ds = ['Hill Giant', 'Grizzly Bears', 'Forest'].slice(0, mine).map(nm => H.put(d + ':' + nm));
  const ag = H.put(a + ':Hill Giant');
  let tappedNow = null;
  H.turn(d, { main1: () => { tappedNow = ds.filter(o => o.tapped).length; } });
  check(L + `: ${want} of d's tapped in its upkeep`, tappedNow === want, tappedNow);
  check(L + ': a\'s Giant untapped', !ag.tapped);
  check(L + ': fade counters unchanged on d\'s turn', (tw.counters || {}).fade === k, tw.counters);
  noGap(H, L);
});

// -- Risk Factor: "Target opponent may have Risk Factor deal 4 damage to them. If that player doesn't, you draw three cards." --
for (const yes of [true, false]) row(`Risk Factor: the targeted opponent ${yes ? 'takes 4 (a draws none)' : 'declines (a draws 3)'}; the other opponent is never asked`, (H, a, d, e, L) => {
  const asked = [];
  for (const s of [a, d, e]) H.G(s).pilot.chooseUnlessDamage = (h) => { asked.push(s); return yes; };
  const l0 = S.map(s => H.G(s).you.life), h0 = H.G(a).you.hand.length;
  H.cast(a + ':Risk Factor');
  const hit = [d, e].filter(s => H.G(s).you.life === l0[S.indexOf(s)] - 4);
  check(L + ': one opponent asked', asked.length === 1 && asked[0] !== a, asked);
  check(L + `: ${yes ? 'that opponent took 4' : 'no one took damage'}`, yes ? hit.length === 1 && hit[0] === asked[0] : hit.length === 0, S.map(s => H.G(s).you.life));
  check(L + `: a drew ${yes ? 0 : 3}`, H.G(a).you.hand.length === h0 + (yes ? 0 : 3), [h0, H.G(a).you.hand.length]);
  noGap(H, L);
});

// -- Campfire: "{2}, {T}, Exile this artifact: Put all commanders you own from the command zone and from your graveyard into your hand. Then shuffle your graveyard into your library." --
row('Campfire: a\'s commanders in the command zone and graveyard go to its hand; its graveyard is shuffled in; d\'s commander stays', (H, a, d, e, L) => {
  H.put(a + ':Campfire');
  const c1 = H.put(a + ':Hill Giant', 'graveyard'); c1.isCommander = true;
  const c2 = H.put(a + ':Grizzly Bears', 'graveyard'); H.G(a).move(c2, 'command', { commanderChoice: true }); c2.isCommander = true;
  H.put(a + ':Swamp', 'graveyard');
  const dc = H.put(d + ':Hill Giant', 'graveyard'); dc.isCommander = true;
  check(L + ': setup', H.G(a).you.command.includes(c2) && c1.zone === 'graveyard', [c2.zone, c1.zone]);
  const lib = H.G(a).you.library.length;
  check(L + ': activated', H.activate(a + ':Campfire', 1, { pool: ['C', 'C'] }) === true);
  check(L + ': both commanders in a\'s hand', c1.zone === 'hand' && c2.zone === 'hand', [c1.zone, c2.zone]);
  check(L + ': Swamp shuffled into the library', H.z(a, 'graveyard').length === 0 && H.G(a).you.library.length === lib + 1, [H.z(a, 'graveyard'), H.G(a).you.library.length - lib]);
  check(L + ': Campfire exiled', H.z(a, 'exile').includes('Campfire'));
  check(L + ': d\'s commander stays in its graveyard', dc.zone === 'graveyard', dc.zone);
  noGap(H, L);
});

// -- Sensational Spider-Man: "Whenever ~ attacks, tap target creature defending player controls and put a stun counter on it. Then you may remove up to three stun counters from among all permanents. Draw cards equal to the number of stun counters removed this way." --
row('Sensational Spider-Man: d\'s Giant tapped + stunned; a removes its Bears\' two stun counters and one more (3 in all) and draws 3', (H, a, d, e, L) => {
  const sm = H.put(a + ':Sensational Spider-Man'); sm.sick = false;
  const gb = H.put(a + ':Grizzly Bears'); gb.counters = { stun: 2 };
  const dg = H.put(d + ':Hill Giant'); const eg = H.put(e + ':Hill Giant'); eg.counters = { stun: 1 };
  H.G(a).pilot.chooseMay = () => true;
  const h0 = H.G(a).you.hand.length;
  H.turn(a, { attack: [[a + ':Sensational Spider-Man', d]] });
  const left = [gb, dg, eg].reduce((k, o) => k + ((o.counters || {}).stun || 0), 0);
  check(L + ': d\'s Giant tapped', dg.tapped === true);
  check(L + ': 4 stun counters made/held, 3 removed: 1 left', left === 1, [gb.counters, dg.counters, eg.counters]);
  check(L + ': Bears has none left', !((gb.counters || {}).stun > 0), gb.counters);
  check(L + ': a drew 3 (and 1 in its draw step)', H.G(a).you.hand.length === h0 + 4, [h0, H.G(a).you.hand.length]);
  noGap(H, L);
});

console.log(`sim-part-t224: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
