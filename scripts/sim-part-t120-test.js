#!/usr/bin/env node
'use strict';
// Part test T120 (12 Dec): CHOICES of verified cards (modes, named choices, who chooses), played on the three-seat table of
// scripts/sim-seat-harness.js. Each row is played three times (the caster on me, op, op2; "D" is the next seat, "E" the third)
// and must give the same exact outcome every time; outputs name seats by role (A caster, D next, E third). Rows marked
// human are played with the person on seat "me" (live/human.js; the harness records every question in H.asked), so on one
// of the three runs the person is the caster, on one the next seat, on one the third.
// Faults fixed here (all silent):
//   Gilded Drake / exchange-control targets were picked for the person (no question; "up to one" never offered none);
//   Run Away Together: "two target creatures" (no "up to") chose ONE target (601.2c: exactly two; the person could pick one);
//   Casualties of War / spree (Requisition Raid): targeted removal modes scored 0 and were left out with targets in front of them;
//   Single Combat / Divine Reckoning: the AI kept its WORST creature (chooseKeepN ranked battlefield permanents by a hand value);
//   Patriarch's Bidding: each player chose a type with nothing in their graveyard (the deck's tribe);
//   Karn, Scion of Urza: "An opponent chooses one of them" was chosen by Karn's controller (the person was asked for their own pick).
// Card rows + IR: scripts/fixtures/parts/t120-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t120-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
const LANDS = /^(Island|Forest|Swamp|Mountain|Plains)$/;
const roles = a => { const d = NX[a], e = NX[d]; return [[a, 'A'], [d, 'D'], [e, 'E']]; };
const bfR = (H, a) => roles(a).map(([s, r]) => r + '=' + H.bf(s).filter(n => !LANDS.test(n)).map(n => n.replace(/\(T\)$/, '')).sort().join('/')).join(' ');
const handR = (H, a) => 'h ' + roles(a).map(([s]) => H.G(s).you.hand.length).join(',');
const lifeR = (H, a) => 'L ' + roles(a).map(([s]) => H.G(s).you.life).join(',');
const roleOf = (a, seat) => (roles(a).find(([s]) => s === seat) || [null, '?'])[1];
const asked = (H, re) => H.asked.filter(x => re.test(x)).length;
const top = (H, a, names) => { const g = H.G(a); for (const n of names.slice().reverse()) { const c = H.find(a + ':' + n, ['library']); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); } };

const ROWS = [
  // ── modes ──
  ['Casualties of War: one or more, every removal mode with a target is taken', (H, a, d) => { for (const n of ['Savannah Lions', 'Rhystic Study', 'Sol Ring', 'Liliana of the Veil']) H.put(d + ':' + n); H.put(a + ':Llanowar Elves'); H.cast(a + ':Casualties of War'); return bfR(H, a); }, 'A=Llanowar Elves D= E='],
  ['Requisition Raid (spree): the artifact and enchantment modes are bought', (H, a, d) => { H.put(d + ':Sol Ring'); H.put(d + ':Rhystic Study'); H.put(a + ':Llanowar Elves'); H.cast(a + ':Requisition Raid'); return bfR(H, a); }, 'A=Llanowar Elves D= E='],
  ['Kolaghan\'s Command: two modes, own creature back, artifact or face', (H, a, d) => { H.put(d + ':Sol Ring'); H.G(a).move(H.find(a + ':Llanowar Elves'), 'graveyard'); H.cast(a + ':Kolaghan\'s Command'); return 'hand ' + H.z(a, 'hand').join('/'); }, 'hand Llanowar Elves'],
  ['Collective Effort: escalate by tapping, both removal modes', (H, a, d) => { H.put(d + ':Serra Angel'); H.put(d + ':Rhystic Study'); H.put(a + ':Llanowar Elves'); H.put(a + ':Savannah Lions'); H.cast(a + ':Collective Effort'); return bfR(H, a); }, 'A=Llanowar Elves/Savannah Lions D= E='],
  ['Run Away Together: exactly two targets, one of each player', (H, a, d) => { H.put(d + ':Serra Angel'); H.put(a + ':Llanowar Elves'); H.cast(a + ':Run Away Together'); return bfR(H, a) + ' hand ' + H.z(a, 'hand').join('/') + ' | ' + H.z(d, 'hand').join('/'); }, 'A= D= E= hand Llanowar Elves | Serra Angel'],
  ['Run Away Together (person): asked for exactly two', (H, a, d) => { H.put(d + ':Serra Angel'); H.put(a + ':Llanowar Elves'); H.put(a + ':Savannah Lions'); H.ans.targets = ['Serra Angel', 'Llanowar Elves']; H.cast(a + ':Run Away Together'); return bfR(H, a) + (a === 'me' ? ' asked ' + asked(H, /Choose 2 targets/) : ''); }, { me: 'A=Savannah Lions D= E= asked 1', op: 'A=Savannah Lions D= E=', op2: 'A=Savannah Lions D= E=' }, { human: true }],
  // ── exchange of control: the person chooses ──
  ['Gilded Drake: exchanges with an opponent\'s creature', (H, a, d) => { H.put(d + ':Savannah Lions'); H.cast(a + ':Gilded Drake'); return bfR(H, a); }, 'A=Savannah Lions D=Gilded Drake E='],
  ['Gilded Drake (person): asked, up to one; none: the Drake is sacrificed', (H, a, d) => { H.put(d + ':Savannah Lions'); H.put(NX[d] + ':Llanowar Elves'); if (a === 'me') H.ans.targets = []; H.cast(a + ':Gilded Drake'); return bfR(H, a) + (a === 'me' ? ' asked ' + asked(H, /up to 1 target to gain control/) : ''); },
    { me: 'A= D=Savannah Lions E=Llanowar Elves asked 1', op: 'A=Savannah Lions D=Gilded Drake E=Llanowar Elves', op2: 'A=Savannah Lions D=Gilded Drake E=Llanowar Elves' }, { human: true }],
  // ── keep one, lose the rest ──
  ['Single Combat: each player keeps their best', (H, a, d) => { for (const n of ['Savannah Lions', 'Serra Angel']) H.put(d + ':' + n); H.put(a + ':Llanowar Elves'); H.put(a + ':Shivan Dragon'); H.cast(a + ':Single Combat'); return bfR(H, a); }, 'A=Shivan Dragon D=Serra Angel E='],
  ['Divine Reckoning: each player keeps their best', (H, a, d) => { for (const n of ['Savannah Lions', 'Serra Angel']) H.put(d + ':' + n); H.put(a + ':Llanowar Elves'); H.put(a + ':Shivan Dragon'); H.cast(a + ':Divine Reckoning'); return bfR(H, a); }, 'A=Shivan Dragon D=Serra Angel E='],
  ['Archfiend of Depravity: that player keeps two, at their end step', (H, a, d) => { for (const n of ['Hill Giant', 'Goblin Guide', 'Ornithopter']) H.put(d + ':' + n); H.put(a + ':Archfiend of Depravity'); H.turn(d, {}); return bfR(H, a); }, 'A=Archfiend of Depravity D=Goblin Guide/Hill Giant E='],
  ['Liliana, Dreadhorde General -4: each player sacrifices two', (H, a, d) => { for (const n of ['Savannah Lions', 'Hill Giant', 'Serra Angel']) H.put(d + ':' + n); H.put(a + ':Llanowar Elves'); H.put(a + ':Liliana, Dreadhorde General').counters = { loyalty: 9 }; H.activate(a + ':Liliana, Dreadhorde General', 1, { loyalty: true }); return bfR(H, a); }, 'A=Liliana, Dreadhorde General D=Serra Angel E='],
  ['Single Combat (person): the person keeps their own pick', (H, a, d) => { for (const n of ['Savannah Lions', 'Serra Angel']) H.put(d + ':' + n); H.put(a + ':Shivan Dragon'); H.ans.keep = 'Savannah Lions'; H.cast(a + ':Single Combat'); return bfR(H, a); },
    { me: 'A=Shivan Dragon D=Serra Angel E=', op: 'A=Shivan Dragon D=Serra Angel E=', op2: 'A=Shivan Dragon D=Savannah Lions E=' }, { human: true }],
  // ── named choices ──
  ['Patriarch\'s Bidding: each player names what their graveyard holds', (H, a, d) => { H.G(a).move(H.find(a + ':Llanowar Elves'), 'graveyard'); H.G(d).move(H.find(d + ':Savannah Lions'), 'graveyard'); H.cast(a + ':Patriarch\'s Bidding'); return bfR(H, a); }, 'A=Llanowar Elves D=Savannah Lions E='],
  ['Pithing Needle: names the opponents\' card with an ability', (H, a, d) => { H.put(d + ':Sol Ring'); H.cast(a + ':Pithing Needle'); return H.ref(a + ':Pithing Needle').o.chosenName; }, 'Sol Ring'],
  ['Kindred Dominance: keeps its own tribe', (H, a, d) => { for (const n of ['Savannah Lions', 'Serra Angel']) H.put(d + ':' + n); H.put(a + ':Llanowar Elves'); H.put(a + ':Elvish Archdruid'); H.cast(a + ':Kindred Dominance'); return bfR(H, a); }, 'A=Elvish Archdruid/Llanowar Elves D= E='],
  ['Expel the Interlopers: a number that spares its own creature', (H, a, d) => { for (const n of ['Savannah Lions', 'Serra Angel', 'Hill Giant']) H.put(d + ':' + n); H.put(a + ':Llanowar Elves'); H.cast(a + ':Expel the Interlopers'); return bfR(H, a); }, 'A=Llanowar Elves D= E='],
  ['Caged Sun (person): the person is asked the colour', (H, a) => { H.cast(a + ':Caged Sun'); return a === 'me' ? 'asked ' + asked(H, /choose a colour/) : 'asked ' + asked(H, /./); }, 'asked 1', { human: true, seats: ['me'] }],
  // ── who chooses ──
  ['Karn, Scion of Urza +1: an opponent chooses (the worse card for Karn\'s controller)', (H, a) => { top(H, a, ['Sol Ring', 'Hill Giant']); H.put(a + ':Karn, Scion of Urza'); H.activate(a + ':Karn, Scion of Urza', 0, { loyalty: true }); return 'hand ' + H.z(a, 'hand').join('/') + ' exile ' + H.z(a, 'exile').join('/'); }, 'hand Hill Giant exile Sol Ring'],
  ['Karn, Scion of Urza +1 (person): the person chooses only as the opponent', (H, a) => { top(H, a, ['Sol Ring', 'Hill Giant']); H.put(a + ':Karn, Scion of Urza'); H.ans.cards = 'Sol Ring'; H.activate(a + ':Karn, Scion of Urza', 0, { loyalty: true }); return 'hand ' + H.z(a, 'hand').join('/') + ' askedOwn ' + asked(H, /to your hand/) + ' askedFor ' + asked(H, /puts into their hand/); },
    { me: 'hand Hill Giant askedOwn 0 askedFor 0', op: 'hand Hill Giant askedOwn 0 askedFor 0', op2: 'hand Sol Ring askedOwn 0 askedFor 1' }, { human: true }],
  ['Fact or Fiction: an opponent separates, the caster takes a pile', (H, a) => { top(H, a, ['Sol Ring', 'Hill Giant', 'Serra Angel', 'Island', 'Forest']); H.cast(a + ':Fact or Fiction'); const L = H.log(/separates/, 1)[0] || ''; return roleOf(a, (/(\S+) separates/.exec(L) || [])[1]) + ' separates; hand ' + H.G(a).you.hand.length; }, 'D separates; hand 2'],
  ['Council\'s Judgment: every player votes, the most votes is exiled', (H, a, d) => { H.put(d + ':Sol Ring'); H.put(NX[d] + ':Llanowar Elves'); H.put(a + ':Elvish Mystic'); H.cast(a + ':Council\'s Judgment'); return 'votes ' + H.log(/votes for/, 3).length + ' exiled ' + roles(a).reduce((n, [x]) => n + H.z(x, 'exile').length, 0); }, 'votes 3 exiled 1'],
  ['Liliana of the Veil -2: the target player sacrifices their own', (H, a, d) => { H.put(d + ':Savannah Lions'); H.put(d + ':Llanowar Elves'); H.put(a + ':Liliana of the Veil'); H.activate(a + ':Liliana of the Veil', 1, { loyalty: true, aim: 'player:' + d }); return bfR(H, a); }, 'A=Liliana of the Veil D=Savannah Lions E='],
  ['Liliana of the Veil -6 (person): the target player chooses the pile', (H, a, d) => { for (const n of ['Savannah Lions', 'Serra Angel', 'Sol Ring', 'Rhystic Study']) H.put(d + ':' + n); H.put(a + ':Liliana of the Veil').counters = { loyalty: 7 }; H.activate(a + ':Liliana of the Veil', 2, { loyalty: true, aim: 'player:' + d }); return (d === 'me' ? 'asked ' + asked(H, /sacrifice which pile/) : a === 'me' ? 'asked ' + asked(H, /separate these cards/) : 'asked ' + asked(H, /pile/)); },
    { me: 'asked 1', op: 'asked 0', op2: 'asked 1' }, { human: true }],
];

let fails = 0;
for (const [name, act, want, opts] of ROWS) {
  const outs = [];
  for (const a of (opts && opts.seats) || S) {
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: !(opts && opts.human), cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    outs.push(got);
    const w = want && typeof want === 'object' ? want[a] : want;
    if (w != null && got !== w) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${w}\n  got:  ${got}`); }
  }
  // a null want: the same outcome on every seat
  if (want == null && new Set(outs).size !== 1) { fails++; console.log(`FAIL ${name}: differs by seat\n  ${outs.join('\n  ')}`); }
}
console.log(`sim-part-t120: ${ROWS.length} rows, ${fails} failures`);
process.exit(fails ? 1 : 0);
