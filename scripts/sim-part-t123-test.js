#!/usr/bin/env node
'use strict';
// Part test T123: silent-fault audit of TURN STRUCTURE on verified cards (12 Dec).
//  - "Players can't untap more than N <kind> during their untap steps" (Static Orb, Winter Orb, Smoke, Winter Moon, Mungha
//    Wurm): read/restriction.js rdr.untapCaps, Game#_untapCapHeld (the untapping player chooses: pilot.chooseUntapCapped /
//    human twin). Before, the static was read as 'untap' and did nothing: every permanent untapped.
//  - "exile target creature an opponent controls until an opponent becomes the monarch" (Palace Jailer): read/exile.js until
//    'monarch_opp', Game#becomeMonarch returns it. Before, the exile was permanent.
//  - "Target player skips all combat phases of their next turn" (False Peace) cast during that player's own turn skipped the
//    CURRENT turn's combat (skipNext.allCombatNot).
//  - Paradox Haze enchanting another player gave no additional upkeep (effects.js runList extra_upkeep: the enchanted player's).
//  - An own extra turn (Time Warp on yourself) did not begin as a turn at the table: "until your next turn" (Teferi's Protection)
//    lasted through it, "this turn" (Table#turnId) carried over, other seats' damage stayed (Table#seatTurn, turnId turnN).
// Three seats (me, op, op2); AI seats unless the row says the person. Cards: scripts/fixtures/parts/t123-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t123-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const once = f => { let d = false; return f && (() => { if (!d) { d = true; f(); } }); };
function setup(human) {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: !human, cards });
  H.turns = [];
  for (const g of H.t.games) { const y = g.yourTurn.bind(g); g.yourTurn = ex => { H.turns.push(S[H.t.games.indexOf(g)] + (ex ? '+' : '')); return y(ex); }; }
  H.play = (s, sc) => { const x = Object.assign({}, sc || {}, { main1: once(sc && sc.main1), main2: once(sc && sc.main2) }); if (sc && sc.everyCombat) Object.defineProperty(x, '_atk', { get: () => false, set: () => {} }); H.scripts = { [s]: x }; H.t.round++; H.t.seatTurn(H.G(s)); H.settle(); H.scripts = {}; };
  return H;
}
function row(label, fn, opts) {
  for (const a of (opts && opts.seats) || S) {
    const d = NX[a], e = NX[d];
    try { const H = setup(opts && opts.human); fn(H, a, d, e, `${label} [${a}${opts && opts.human ? ', person on me' : ''}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const tapped = (H, s, names) => names.map(n => { const o = H.put(s + ':' + n); o.tapped = true; H.G(s).dirty(); return o; });
const tappedNames = (H, s) => H.G(s).bf.filter(o => o.tapped).map(o => o.def.name).sort();
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// ── untap caps (502.3) ─────────────────────────────────────────────────────────────────────────────────────────────────
row('Static Orb (a\'s): the next seat untaps only two of its three tapped permanents; a\'s own stay tapped (not its turn)', (H, a, d, e, L) => {
  H.put(a + ':Static Orb'); tapped(H, d, ['Hill Giant', 'Llanowar Elves', 'Forest']); tapped(H, a, ['Hill Giant']);
  H.play(d, {});
  check(L + ': d keeps exactly one tapped', tappedNames(H, d).length === 1, tappedNames(H, d));
  check(L + ': the AI untaps its land first', !tappedNames(H, d).includes('Forest'), tappedNames(H, d));
  check(L + ': a untouched', tappedNames(H, a).join() === 'Hill Giant', tappedNames(H, a));
  noGap(H, L);
});
row('Static Orb tapped: no cap (as long as this artifact is untapped)', (H, a, d, e, L) => {
  const so = H.put(a + ':Static Orb'); so.tapped = true; tapped(H, d, ['Hill Giant', 'Llanowar Elves', 'Forest']);
  H.play(d, {});
  check(L + ': d untaps all three', tappedNames(H, d).length === 0, tappedNames(H, d));
});
row('Static Orb: the person chooses which two untap', (H, a, d, e, L) => {
  H.put(d + ':Static Orb'); tapped(H, 'me', ['Hill Giant', 'Llanowar Elves', 'Forest']);
  H.ans.untap_capped = ['Hill Giant', 'Llanowar Elves'];
  H.play('me', {});
  check(L + ': asked once', H.asked.filter(x => /^untap_capped/.test(x)).length === 1, H.asked);
  check(L + ': the Forest the person left stays tapped', tappedNames(H, 'me').join() === 'Forest', tappedNames(H, 'me'));
}, { human: true, seats: ['op'] });
row('Winter Orb: one land untaps; creatures are not capped', (H, a, d, e, L) => {
  H.put(a + ':Winter Orb'); tapped(H, d, ['Forest', 'Island', 'Swamp', 'Hill Giant']);
  H.play(d, {});
  check(L + ': two lands stay tapped, the creature untaps', tappedNames(H, d).length === 2 && !tappedNames(H, d).includes('Hill Giant'), tappedNames(H, d));
});
row('Smoke: one creature untaps; lands are not capped', (H, a, d, e, L) => {
  H.put(a + ':Smoke'); tapped(H, d, ['Hill Giant', 'Llanowar Elves', 'Forest']);
  H.play(d, {});
  check(L + ': the smaller creature stays tapped', tappedNames(H, d).join() === 'Llanowar Elves', tappedNames(H, d));
});
row('Winter Moon: nonbasic lands capped, basics untap', (H, a, d, e, L) => {
  H.put(a + ':Winter Moon'); tapped(H, d, ['Forest', 'Island', 'Command Tower', 'Exotic Orchard']);
  H.play(d, {});
  check(L + ': one nonbasic stays tapped, no basic', tappedNames(H, d).length === 1 && /Command Tower|Exotic Orchard/.test(tappedNames(H, d)[0]), tappedNames(H, d));
});
row('Mungha Wurm ("You can\'t untap more than one land"): its controller only', (H, a, d, e, L) => {
  H.put(a + ':Mungha Wurm'); tapped(H, a, ['Forest', 'Island']); tapped(H, d, ['Forest', 'Island']);
  H.play(d, {});
  check(L + ': d untaps both', tappedNames(H, d).length === 0, tappedNames(H, d));
  H.play(a, {});
  check(L + ': a untaps one', tappedNames(H, a).length === 1, tappedNames(H, a));
});

// ── the monarch (724) ──────────────────────────────────────────────────────────────────────────────────────────────────
row('Palace Jailer: the exiled creature returns when an opponent of the Jailer\'s controller becomes the monarch', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant');
  H.cast(a + ':Palace Jailer', { aim: d + ':Hill Giant' });
  check(L + ': a is the monarch', !!H.G(a).you.monarch);
  check(L + ': the Giant is exiled', H.z(d, 'exile').includes('Hill Giant'), H.z(d, 'exile'));
  H.G(a).becomeMonarch(); H.settle();
  check(L + ': still exiled while a stays monarch', H.z(d, 'exile').includes('Hill Giant'));
  H.G(e).becomeMonarch(); H.settle();
  check(L + ': back on d\'s battlefield (not the new monarch\'s)', H.G(d).bf.some(o => o.def.name === 'Hill Giant') && !H.G(e).bf.some(o => o.def.name === 'Hill Giant'), H.bf(d));
  noGap(H, L);
});
row('Queen Marchesa: the monarch draws at its own end step only; combat damage takes the crown', (H, a, d, e, L) => {
  H.cast(a + ':Queen Marchesa');
  const h0 = H.G(a).you.hand.length;
  H.play(d, {});
  check(L + ': no draw for a on d\'s turn', H.G(a).you.hand.length === h0);
  H.play(a, {});
  check(L + ': draw step + monarch draw on a\'s turn', H.G(a).you.hand.length === h0 + 2, H.G(a).you.hand.length - h0);
  H.put(d + ':Hill Giant');
  H.play(d, { attack: [[d + ':Hill Giant', a]] });
  check(L + ': d took the crown', !!H.G(d).you.monarch && !H.G(a).you.monarch);
});

// ── skipped steps (500.11) ─────────────────────────────────────────────────────────────────────────────────────────────
row('False Peace cast during the target\'s own turn: this turn\'s combat happens, the next turn\'s does not', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); const L0 = H.G(e).you.life;
  H.play(d, { main1: () => H.cast(a + ':False Peace', { aim: 'player:' + d, keepTurn: true }), attack: [[d + ':Hill Giant', e]] });
  check(L + ': d attacked this turn', L0 - H.G(e).you.life === 3, L0 - H.G(e).you.life);
  H.play(d, { attack: [[d + ':Hill Giant', e]] });
  check(L + ': no combat on d\'s next turn', L0 - H.G(e).you.life === 3, L0 - H.G(e).you.life);
  H.play(d, { attack: [[d + ':Hill Giant', e]] });
  check(L + ': combat again the turn after', L0 - H.G(e).you.life === 6, L0 - H.G(e).you.life);
});
row('False Peace cast on another turn: the target\'s next turn has no combat', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.cast(a + ':False Peace', { aim: 'player:' + d }); const L0 = H.G(e).you.life;
  H.play(d, { attack: [[d + ':Hill Giant', e]] });
  check(L + ': no damage', L0 === H.G(e).you.life, L0 - H.G(e).you.life);
});
row('Paradox Haze on the next seat: that player gets an additional upkeep (Phyrexian Arena twice); others none', (H, a, d, e, L) => {
  H.put(d + ':Phyrexian Arena'); H.put(e + ':Phyrexian Arena');
  H.G(a).pilot.choosePlayerForAura = () => H.G(d);
  H.cast(a + ':Paradox Haze', { aim: 'player:' + d });
  H.play(d, {});
  check(L + ': d lost 2 (two upkeeps)', H.G(d).you.life === 38, H.G(d).you.life);
  check(L + ': e untouched', H.G(e).you.life === 40, H.G(e).you.life);
  H.play(e, {});
  check(L + ': e has one upkeep', H.G(e).you.life === 39, H.G(e).you.life);
  noGap(H, L);
});
row('Paradox Haze on its controller', (H, a, d, e, L) => {
  H.put(a + ':Phyrexian Arena'); H.G(a).pilot.choosePlayerForAura = () => H.G(a);
  H.cast(a + ':Paradox Haze', { aim: 'player:' + a }); H.play(a, {});
  check(L + ': two upkeeps', H.G(a).you.life === 38, H.G(a).you.life);
});
row('Necropotence skips only its controller\'s draw step', (H, a, d, e, L) => {
  H.put(a + ':Necropotence'); H.play(a, {}); H.play(d, {});
  check(L + ': a drew nothing, d drew one', H.G(a).you.hand.length === 0 && H.G(d).you.hand.length === 1, [H.G(a).you.hand.length, H.G(d).you.hand.length]);
});

// ── extra turns (500.7) ────────────────────────────────────────────────────────────────────────────────────────────────
row('Time Warp on the next seat, then Temporal Manipulation: the most recent extra turn first', (H, a, d, e, L) => {
  H.play(a, { main1: () => { H.cast(a + ':Time Warp', { aim: 'player:' + d, keepTurn: true }); H.cast(a + ':Temporal Manipulation', { keepTurn: true }); } });
  check(L + ': turn order', H.turns.join() === [a, a + '+', d + '+'].join(), H.turns);
});
row('Time Warp cast on another player\'s turn: the extra turn follows that turn', (H, a, d, e, L) => {
  H.play(d, { main1: () => H.cast(a + ':Time Warp', { aim: 'player:' + a, keepTurn: true }) });
  check(L + ': turn order', H.turns.join() === [d, a + '+'].join(), H.turns);
});
row('Stranglehold: an opponent\'s extra turn is skipped, its controller\'s is not', (H, a, d, e, L) => {
  H.put(a + ':Stranglehold');
  H.play(d, { main1: () => H.cast(d + ':Time Warp', { aim: 'player:' + d, keepTurn: true }) });
  check(L + ': d took no extra turn', H.turns.join() === d, H.turns);
  H.turns.length = 0;
  H.play(a, { main1: () => H.cast(a + ':Time Warp', { aim: 'player:' + a, keepTurn: true }) });
  check(L + ': a took its extra turn', H.turns.join() === [a, a + '+'].join(), H.turns);
});
row('Own extra turn begins at the table: "until your next turn" ends, "this turn" is new, everyone\'s damage is gone', (H, a, d, e, L) => {
  const dg = H.put(d + ':Hill Giant'); let id1, prot1;
  H.play(a, { main1: () => { H.cast(a + ':Teferi\'s Protection', { keepTurn: true }); H.cast(a + ':Capture of Jingzhou', { keepTurn: true }); dg.damage = 2; id1 = H.t.turnId(); prot1 = !!H.G(a).you.protected; } });
  check(L + ': two turns', H.turns.join() === [a, a + '+'].join(), H.turns);
  check(L + ': protected during the first', prot1);
  check(L + ': protection over after the extra turn began', !H.G(a).you.protected);
  check(L + ': the extra turn has its own turn id', H.t.turnId() !== id1, [id1, H.t.turnId()]);
  check(L + ': d\'s creature lost its damage', (dg.damage || 0) === 0, dg.damage);
});
row('Final Fortune: the loss comes at the extra turn\'s end step, not this one', (H, a, d, e, L) => {
  let afterFirst = null;
  const G = H.G(a), y = G.yourTurn; let n = 0;
  G.yourTurn = function (ex) { n++; if (n === 2) afterFirst = !!G.eliminated; return y.call(this, ex); };
  H.play(a, { main1: () => H.cast(a + ':Final Fortune', { keepTurn: true }) });
  check(L + ': alive when the extra turn begins', afterFirst === false, afterFirst);
  check(L + ': out after it', !!G.eliminated);
});
row('Relentless Assault in the second main phase: one more combat (Hill Giant hits twice)', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); const L0 = H.G(d).you.life;
  H.play(a, { main2: () => H.cast(a + ':Relentless Assault', { keepTurn: true }), attack: [[a + ':Hill Giant', d]], everyCombat: 1 });
  check(L + ': 6 damage', L0 - H.G(d).you.life === 6, L0 - H.G(d).you.life);
});

console.log(`sim-part-t123: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
