#!/usr/bin/env node
'use strict';
// Part test T220 (rank <= 10000: the one-off token / attach / type / P/T wordings T216 left), each a general rule:
//  - read/attach.js any_to: "attach all Equipment you control to ~" (no choice), the card itself as host for any ability,
//    a spell's "it" when its one earlier target is that creature; equip_to's target creature named by its creature type;
//    eq_to_host onto the card itself ("attach an Equipment you control to ~", chosen as it resolves).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t220-cards.json')).cards;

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
// the person's seat on 'me' (asked every question; scripted answers in H.ans), the AI on op and op2
function personRow(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, 'me', 'op', 'op2', `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const on = (H, s, host) => H.G(s).bf.filter(o => o.attachedTo === host).map(o => o.def.name).sort();

// -- Balan, Wandering Knight: "{1}{W}: Attach all Equipment you control to Balan." + double strike with two or more --
row('Balan: every Equipment a controls moves onto Balan, none of d\'s; then double strike', (H, a, d, e, L) => {
  const b = H.put(a + ':Balan, Wandering Knight'), gi = H.put(a + ':Hill Giant');
  H.put(a + ':Bonesplitter', 'battlefield', { attachTo: gi }); H.put(a + ':Short Sword');
  const dg = H.put(d + ':Hill Giant'); H.put(d + ':Bonesplitter', 'battlefield', { attachTo: dg });
  check(L + ': no double strike before', !H.kws(a + ':Balan, Wandering Knight').includes('double strike'));
  const r = H.activate(a + ':Balan, Wandering Knight', 0, { pool: ['W', 'C'] });
  check(L + ': activated', r === true, r);
  check(L + ': both a\'s Equipment are on Balan', JSON.stringify(on(H, a, b)) === JSON.stringify(['Bonesplitter', 'Short Sword']), on(H, a, b));
  check(L + ': d\'s Bonesplitter stays on d\'s Giant', on(H, d, dg).length === 1);
  check(L + ': Balan now has double strike and is 5/4', H.kws(a + ':Balan, Wandering Knight').includes('double strike') && H.pt(a + ':Balan, Wandering Knight') === '6/4', [H.kws(a + ':Balan, Wandering Knight'), H.pt(a + ':Balan, Wandering Knight')]);
  noGap(H, L);
});
// -- Barret: "At the beginning of combat on your turn, attach up to one target Equipment you control to target Rebel you control." --
row('Barret: in a\'s combat the Equipment goes onto a Rebel a controls (Barret is a Human Rebel; never the Hill Giant)', (H, a, d, e, L) => {
  H.put(a + ':Barret, Avalanche Leader'); H.put(a + ':Hill Giant');
  const eq = H.put(a + ':Bonesplitter');   // "Whenever an Equipment you control enters, create a 2/2 red Rebel"
  const rebel = H.G(a).bf.find(o => o.isToken && o.def.name === 'Rebel');
  check(L + ': a 2/2 Rebel was made', !!rebel, H.bf(a));
  check(L + ': no Rebel for d or e', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  H.turn(a, {});
  const host = eq.attachedTo;
  check(L + ': Bonesplitter is on a Rebel of a\'s', !!host && H.G(a).bf.includes(host) && host.def.subLc.includes('rebel') && host.def.name !== 'Hill Giant', host && host.def.name);
  noGap(H, L);
});
row('Barret: only Rebels are offered as the target (the Giant never is)', (H, a, d, e, L) => {
  H.put(a + ':Barret, Avalanche Leader'); const gi = H.put(a + ':Hill Giant');
  const eq = H.put(a + ':Bonesplitter');
  H.G(a).bf.filter(o => o.isToken).forEach(o => H.G(a).move(o, 'graveyard')); H.settle();
  H.turn(a, {});
  check(L + ': not on the Giant', eq.attachedTo !== gi, eq.attachedTo && eq.attachedTo.def.name);
});
personRow('Barret: the person picks the Rebel token as the target', (H, a, d, e, L) => {
  H.put(a + ':Barret, Avalanche Leader'); H.put(a + ':Hill Giant');
  const eq = H.put(a + ':Bonesplitter');
  const rebel = H.G(a).bf.find(o => o.isToken && o.def.name === 'Rebel');
  H.aim(H.G(a), rebel);
  H.turn(a, {});
  check(L + ': Bonesplitter on the token', !!rebel && eq.attachedTo === rebel, [eq.attachedTo && eq.attachedTo.def.name, H.asked]);
  check(L + ': the Giant was never offered', !H.asked.some(q => /Hill Giant/.test(q) && /Rebel/.test(q)), H.asked);
});
// -- Battlefield Improvisation: "Target creature gets +2/+2 until end of turn. If that creature is attacking, you may attach any
//    number of Equipment you control to it." --
row('Battlefield Improvisation: attacking target gets +2/+2 and a\'s Equipment', (H, a, d, e, L) => {
  const gi = H.put(a + ':Hill Giant'); H.put(a + ':Bonesplitter'); H.put(a + ':Short Sword');
  gi.attacking = true; H.G(a).dirty();
  H.cast(a + ':Battlefield Improvisation', { aim: gi });
  check(L + ': both Equipment on the Giant', on(H, a, gi).length === 2, on(H, a, gi));
  check(L + ': 3/3 +2/+2 +2/+0 +1/+1 = 8/6', H.pt(a + ':Hill Giant') === '8/6', H.pt(a + ':Hill Giant'));
  noGap(H, L);
});
row('Battlefield Improvisation: a target that is not attacking only gets +2/+2', (H, a, d, e, L) => {
  const gi = H.put(a + ':Hill Giant'); H.put(a + ':Bonesplitter');
  H.cast(a + ':Battlefield Improvisation', { aim: gi });
  check(L + ': no Equipment moved', on(H, a, gi).length === 0, on(H, a, gi));
  check(L + ': 5/5', H.pt(a + ':Hill Giant') === '5/5', H.pt(a + ':Hill Giant'));
  noGap(H, L);
});
personRow('Battlefield Improvisation: the person targets an opponent\'s attacking creature: their Equipment goes onto it', (H, a, d, e, L) => {
  const dg = H.put(d + ':Hill Giant'); H.put(a + ':Bonesplitter');
  dg.attacking = true; H.G(d).dirty(); H.ans.targets = 'Bonesplitter';
  H.cast(a + ':Battlefield Improvisation', { aim: dg });
  check(L + ': a\'s Bonesplitter on d\'s Giant', H.G(a).bf.some(o => o.def.name === 'Bonesplitter' && o.attachedTo === dg), [H.bf(a), H.asked]);
  check(L + ': d\'s Giant 7/5', H.pt(d + ':Hill Giant') === '7/5', H.pt(d + ':Hill Giant'));
  noGap(H, L);
});
// -- Yuffie: "When Yuffie enters, gain control of target noncreature artifact for as long as you control Yuffie. Then you may
//    attach an Equipment you control to Yuffie." --
row('Yuffie: takes d\'s Bonesplitter, then may attach an Equipment a controls (the taken one) to Yuffie', (H, a, d, e, L) => {
  const eq = H.put(d + ':Bonesplitter');
  H.cast(a + ':Yuffie, Materia Hunter', { aim: eq });
  const y = H.G(a).bf.find(o => o.def.name === 'Yuffie, Materia Hunter');
  const bs = H.G(a).bf.find(o => o.def.name === 'Bonesplitter');
  check(L + ': a controls the Bonesplitter', !!bs && !H.G(d).bf.some(o => o.def.name === 'Bonesplitter'), [H.bf(a), H.bf(d)]);
  check(L + ': it is on Yuffie', !!y && !!bs && bs.attachedTo === y, bs && bs.attachedTo && bs.attachedTo.def.name);
  check(L + ': Yuffie 3/3 is 5/3 with it', H.pt(a + ':Yuffie, Materia Hunter') === '5/3', H.pt(a + ':Yuffie, Materia Hunter'));
  noGap(H, L);
});
personRow('Yuffie: the person chooses which Equipment', (H, a, d, e, L) => {
  const ss = H.put(a + ':Short Sword'); H.put(a + ':Bonesplitter'); const sr = H.put(d + ':Sol Ring');
  H.ans.attach = 'Short Sword';
  H.cast(a + ':Yuffie, Materia Hunter', { aim: sr });
  const y = H.G(a).bf.find(o => o.def.name === 'Yuffie, Materia Hunter');
  check(L + ': Short Sword chosen and attached', !!y && ss.attachedTo === y, H.asked);
  check(L + ': Sol Ring taken', H.G(a).bf.some(o => o.def.name === 'Sol Ring'), H.bf(a));
});

// -- Katilda, Dawnhart Martyr: "Katilda's power and toughness are each equal to the number of permanents you control that are
//    Spirits and/or enchantments." (read/amount.js ppFamily: the alternatives are the noun; an enchantment Spirit counts once) --
row('Katilda: counts a\'s Spirits and enchantments (herself, a Spirit, an enchantment, an enchantment creature), not d\'s', (H, a, d, e, L) => {
  H.put(a + ':Katilda, Dawnhart Martyr');
  check(L + ': alone (a Spirit) 1/1', H.pt(a + ':Katilda, Dawnhart Martyr') === '1/1', H.pt(a + ':Katilda, Dawnhart Martyr'));
  H.put(a + ':Rhystic Study'); H.put(a + ':Spectral Sailor'); H.put(a + ':Destiny Spinner'); H.put(a + ':Hill Giant');
  H.put(d + ':Rhystic Study'); H.put(e + ':Spectral Sailor');
  check(L + ': 4/4 (the Giant and d\'s, e\'s permanents not counted)', H.pt(a + ':Katilda, Dawnhart Martyr') === '4/4', H.pt(a + ':Katilda, Dawnhart Martyr'));
  H.G(a).move(H.G(a).bf.find(o => o.def.name === 'Rhystic Study'), 'graveyard'); H.settle();
  check(L + ': 3/3 once the Study is gone', H.pt(a + ':Katilda, Dawnhart Martyr') === '3/3', H.pt(a + ':Katilda, Dawnhart Martyr'));
  noGap(H, L);
});

// -- The Prydwen, Steel Flagship: "Whenever another nontoken artifact you control enters, create a 2/2 white Human Knight creature
//    token with "This token gets +2/+2 as long as an artifact entered the battlefield under your control this turn."" (cards.js
//    token text: the static with its condition) --
row('The Prydwen: a\'s Knight is 4/4 the turn a\'s artifact entered, 2/2 on d\'s turn even when d\'s artifact enters', (H, a, d, e, L) => {
  H.put(a + ':The Prydwen, Steel Flagship');
  let k = null, mainPt = null;
  H.turn(a, { main1() { H.put(a + ':Sol Ring'); k = H.G(a).bf.find(o => o.isToken && o.def.name === 'Human Knight'); mainPt = k && H.G(a).chars(k).power + '/' + H.G(a).chars(k).toughness; } });
  check(L + ': a white Human Knight token, 4/4 that turn', !!k && k.def.subLc.includes('knight') && k.def.subLc.includes('human') && (k.def.colors || []).includes('W') && mainPt === '4/4', [H.bf(a), mainPt]);
  check(L + ': no Knight for d or e', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  let dPt = null;
  H.turn(d, { main1() { H.put(d + ':Ornithopter'); dPt = H.G(a).chars(k).power + '/' + H.G(a).chars(k).toughness; } });
  check(L + ': 2/2 on d\'s turn (d\'s artifact is not a\'s)', dPt === '2/2', dPt);
  let p0 = null, p1 = null;
  H.turn(a, { main1() { p0 = H.G(a).chars(k).power; H.put(a + ':Ornithopter'); p1 = H.G(a).chars(k).power; } });
  check(L + ': 2 before a\'s artifact enters, 4 after (an artifact creature too)', p0 === 2 && p1 === 4, [p0, p1]);
  check(L + ': the Ornithopter (an artifact) made a second Knight', H.G(a).bf.filter(o => o.isToken && o.def.name === 'Human Knight').length === 2, H.bf(a));
  noGap(H, L);
});

// -- Wake the Dragon: a 6/6 Dragon token with flying, menace and "Whenever this token deals combat damage to a player, gain control
//    of target artifact that player controls." (rules.js compileEffect: read/gain_control.js whose 'that' = the damaged player) --
row('Wake the Dragon: the Dragon hits d and a takes d\'s artifact (never e\'s)', (H, a, d, e, L) => {
  H.cast(a + ':Wake the Dragon');
  const dr = H.G(a).bf.find(o => o.isToken && o.def.name === 'Dragon');
  check(L + ': a 6/6 flying menace Dragon', !!dr && H.pt(a + ':Dragon') === '6/6' && H.kws(a + ':Dragon').includes('flying') && H.kws(a + ':Dragon').includes('menace'), H.bf(a));
  H.put(d + ':Sol Ring'); H.put(e + ':Bonesplitter');
  const life0 = H.G(d).you.life;
  H.turn(a, { attack: [[a + ':Dragon', d]] });
  check(L + ': d took 6', H.G(d).you.life === life0 - 6, H.life());
  check(L + ': a controls d\'s Sol Ring', H.G(a).bf.some(o => o.def.name === 'Sol Ring') && !H.G(d).bf.some(o => o.def.name === 'Sol Ring'), [H.bf(a), H.bf(d)]);
  check(L + ': e keeps the Bonesplitter', H.G(e).bf.some(o => o.def.name === 'Bonesplitter'), H.bf(e));
  noGap(H, L);
});
row('Wake the Dragon: d controls no artifact: nothing of e\'s is taken', (H, a, d, e, L) => {
  H.cast(a + ':Wake the Dragon');
  H.put(e + ':Bonesplitter');
  H.turn(a, { attack: [[a + ':Dragon', d]] });
  check(L + ': e keeps the Bonesplitter, a took nothing', H.G(e).bf.some(o => o.def.name === 'Bonesplitter') && !H.G(a).bf.some(o => o.def.name === 'Bonesplitter'), [H.bf(a), H.bf(e)]);
});
personRow('Wake the Dragon: the person picks which of d\'s artifacts', (H, a, d, e, L) => {
  H.cast(a + ':Wake the Dragon');
  H.put(d + ':Sol Ring'); const bs = H.put(d + ':Bonesplitter');
  H.aim(H.G(a), bs);
  H.turn(a, { attack: [[a + ':Dragon', d]] });
  check(L + ': a took the Bonesplitter, d keeps the Sol Ring', H.G(a).bf.some(o => o.def.name === 'Bonesplitter') && H.G(d).bf.some(o => o.def.name === 'Sol Ring'), [H.bf(a), H.bf(d), H.asked]);
});

// -- Energybending: "Lands you control gain all basic land types until end of turn. Draw a card." (read/change_type.js: "gain all
//    basic land types" adds the five, 305.7: each one's mana ability with it) --
row('Energybending: a\'s Forest taps for any colour this turn (pays {U} for Spectral Sailor), d\'s does not; back to {G} after', (H, a, d, e, L) => {
  const f = H.put(a + ':Forest'); H.put(d + ':Forest');
  let inTurn = null, dIn = null, hand0 = null, hand1 = null, sailor = null;
  H.turn(a, { main1() {
    hand0 = H.G(a).you.hand.length;
    H.cast(a + ':Energybending', { keepTurn: true });
    hand1 = H.G(a).you.hand.length;
    inTurn = H.src(a); dIn = H.src(d);
    sailor = H.cast(a + ':Spectral Sailor', { noMana: true, keepTurn: true });
  } });
  check(L + ': drew a card', hand1 === hand0 + 1, [hand0, hand1]);
  check(L + ': the Forest made any of the five', JSON.stringify(inTurn) === JSON.stringify(['Forest:["GWUBR"]']), inTurn);
  check(L + ': d\'s Forest unchanged', JSON.stringify(dIn) === JSON.stringify(['Forest:["G"]']), dIn);
  check(L + ': Spectral Sailor cast with the Forest\'s {U}', !!sailor && H.G(a).bf.some(o => o.def.name === 'Spectral Sailor') && f.tapped, [H.bf(a)]);
  H.turn(d, {});
  check(L + ': next turn the Forest is a Forest only', JSON.stringify(f.def.intrinsicMana) === JSON.stringify(['G']) && JSON.stringify(f.def.subLc) === JSON.stringify(['forest']), [f.def.intrinsicMana, f.def.subLc]);
  noGap(H, L);
});

// -- Belligerent Yearling: "Whenever another Dinosaur you control enters, you may have this creature's base power become equal to
//    that creature's power until end of turn." (read/change_type.js; filter.js quantity: "that creature" is the trigger's) --
row('Belligerent Yearling: a\'s Ghalta enters: Yearling 12/2 this turn, 3/2 after; d\'s Dinosaur does nothing', (H, a, d, e, L) => {
  H.put(a + ':Belligerent Yearling');
  let pIn = null, pD = null;
  H.turn(a, { main1() { H.put(d + ':Ghalta, Primal Hunger'); pD = H.pt(a + ':Belligerent Yearling'); H.put(a + ':Ghalta, Primal Hunger'); pIn = H.pt(a + ':Belligerent Yearling'); } });
  check(L + ': d\'s Ghalta: no change', pD === '3/2', pD);
  check(L + ': a\'s Ghalta: base power 12', pIn === '12/2', pIn);
  check(L + ': back to 3/2 after the turn', H.pt(a + ':Belligerent Yearling') === '3/2', H.pt(a + ':Belligerent Yearling'));
  check(L + ': d\'s Ghalta unchanged', H.pt(d + ':Ghalta, Primal Hunger') === '12/12', H.pt(d + ':Ghalta, Primal Hunger'));
  noGap(H, L);
});
row('Belligerent Yearling: a non-Dinosaur entering does nothing', (H, a, d, e, L) => {
  H.put(a + ':Belligerent Yearling');
  let p = null;
  H.turn(a, { main1() { H.put(a + ':Hill Giant'); p = H.pt(a + ':Belligerent Yearling'); } });
  check(L + ': still 3/2', p === '3/2', p);
});
personRow('Belligerent Yearling: the person says no: no change; asked once', (H, a, d, e, L) => {
  H.put(a + ':Belligerent Yearling'); H.ans.may = false; H.ans.yesno = false;
  let p = null;
  H.turn(a, { main1() { H.put(a + ':Ghalta, Primal Hunger'); p = H.pt(a + ':Belligerent Yearling'); } });
  check(L + ': still 3/2', p === '3/2', [p, H.asked]);
  check(L + ': one question about it', H.asked.filter(q => /Belligerent|base power/i.test(q)).length === 1, H.asked);
});
// -- Tanazir Quandrix: "Whenever Tanazir Quandrix attacks, you may have the base power and toughness of other creatures you control
//    become equal to Tanazir Quandrix's power and toughness until end of turn." (locked as it resolves, 608.2h) --
row('Tanazir Quandrix: attacks: a\'s other creatures are base 4/4 this turn (counters still on top), d\'s are not', (H, a, d, e, L) => {
  H.put(a + ':Tanazir Quandrix'); const el = H.put(a + ':Llanowar Elves'); H.put(d + ':Hill Giant');
  el.counters = { '+1/+1': 1 }; H.G(a).dirty();
  let pe = null, pt = null, pd = null;
  H.turn(a, { attack: [[a + ':Tanazir Quandrix', d]], main2() { pe = H.pt(a + ':Llanowar Elves'); pt = H.pt(a + ':Tanazir Quandrix'); pd = H.pt(d + ':Hill Giant'); } });
  check(L + ': Elves 4/4 base + a counter = 5/5', pe === '5/5', pe);
  check(L + ': Tanazir itself 4/4', pt === '4/4', pt);
  check(L + ': d\'s Giant 3/3', pd === '3/3', pd);
  check(L + ': Elves back to 2/2 after', H.pt(a + ':Llanowar Elves') === '2/2', H.pt(a + ':Llanowar Elves'));
  noGap(H, L);
});

// -- Raised by Giants: "Commander creatures you own have base power and toughness 10/10 and are Giants in addition to their other
//    types." (read/change_type.js scope: its owner's commanders, 903.3) --
row('Raised by Giants: a\'s commander is a 10/10 Giant (a counter on top), d\'s commander and a\'s other creature are not', (H, a, d, e, L) => {
  const c = H.put(a + ':Llanowar Elves'); c.isCommander = true; H.G(a).commander = c;
  const dc = H.put(d + ':Llanowar Elves'); dc.isCommander = true; H.G(d).commander = dc;
  const gi = H.put(a + ':Hill Giant');
  H.put(a + ':Raised by Giants'); c.counters = { '+1/+1': 1 }; H.G(a).dirty();
  const ch = H.G(a).chars(c);
  check(L + ': a\'s commander 11/11 (10/10 base + a counter)', ch.power === 11 && ch.toughness === 11, [ch.power, ch.toughness]);
  check(L + ': and a Giant still an Elf', c.def.subLc.includes('giant') && c.def.subLc.includes('elf'), c.def.subLc);
  check(L + ': d\'s commander 1/1, not a Giant', H.G(d).chars(dc).power === 1 && !dc.def.subLc.includes('giant'), [H.G(d).chars(dc).power, dc.def.subLc]);
  check(L + ': a\'s Hill Giant 3/3', H.G(a).chars(gi).power === 3, H.G(a).chars(gi).power);
  H.G(a).move(H.G(a).bf.find(o => o.def.name === 'Raised by Giants'), 'graveyard'); H.settle();
  check(L + ': gone: the commander is 2/2 again', H.G(a).chars(c).power === 2 && !c.def.subLc.includes('giant'), [H.G(a).chars(c).power, c.def.subLc]);
  noGap(H, L);
});

// -- One Last Job (spree): "+ {1} — Return target Aura or Equipment card from your graveyard to the battlefield attached to a creature
//    you control." (effects.js putBack0: one of its controller's creatures, chosen as it enters; read/attach.js: the rider is the return's) --
row('One Last Job: a\'s Bonesplitter returns attached to a\'s creature, never d\'s', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); const dg = H.put(d + ':Hill Giant'); const bs = H.put(a + ':Bonesplitter', 'graveyard');
  H.cast(a + ':One Last Job', { modes: [2], aim: bs });
  check(L + ': on a\'s Giant', bs.zone === 'battlefield' && !!bs.attachedTo && bs.attachedTo.def.name === 'Hill Giant' && bs.attachedTo !== dg && H.pt(a + ':Hill Giant') === '5/3', [bs.zone, bs.attachedTo && bs.attachedTo.def.name, H.pt(a + ':Hill Giant')]);
  noGap(H, L);
});
row('One Last Job: an Aura with no creature of a\'s to go on stays in the graveyard (303.4f); with one, it enchants it', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); const rc = H.put(a + ':Rancor', 'graveyard');
  H.cast(a + ':One Last Job', { modes: [2], aim: rc });
  check(L + ': Rancor still in the graveyard', rc.zone === 'graveyard', rc.zone);
  const gi = H.put(a + ':Hill Giant');
  H.cast(a + ':One Last Job', { modes: [2], aim: rc });
  const r = H.G(a).bf.find(o => o.def.name === 'Rancor');
  check(L + ': Rancor on a\'s Giant: 5/3 trample', !!r && r.attachedTo === gi && H.pt(a + ':Hill Giant') === '5/3' && H.kws(a + ':Hill Giant').includes('trample'), [H.bf(a), H.pt(a + ':Hill Giant')]);
});
personRow('One Last Job: the person picks which of their creatures gets the Equipment', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); const el = H.put(a + ':Llanowar Elves'); const bs = H.put(a + ':Bonesplitter', 'graveyard');
  H.ans.targets = 'Llanowar Elves';
  H.cast(a + ':One Last Job', { modes: [2], aim: bs });
  check(L + ': on the Elves', bs.attachedTo === el, [bs.attachedTo && bs.attachedTo.def.name, H.asked]);
});

// -- Subtypes the data files as card types (T216's open fault, swept: filter.js matches reads such a word as the subtype) --
// Thran Power Suit: "Equipped creature gets +1/+1 for each Aura and Equipment attached to it and has ward {2}." (read/amount.js: "it"
// is the equipped creature; the Suit itself counts)
row('Thran Power Suit: +1/+1 for each Aura and Equipment on the equipped creature (itself included), not d\'s', (H, a, d, e, L) => {
  const gi = H.put(a + ':Hill Giant'); H.put(a + ':Thran Power Suit', 'battlefield', { attachTo: gi });
  check(L + ': the Suit alone: 4/4', H.pt(a + ':Hill Giant') === '4/4', H.pt(a + ':Hill Giant'));
  H.put(a + ':Bonesplitter', 'battlefield', { attachTo: gi }); H.put(a + ':Rancor', 'battlefield', { attachTo: gi });
  check(L + ': Suit, Bonesplitter, Rancor: 3/3 +3/+3 +2/+0 +2/+0 = 10/6', H.pt(a + ':Hill Giant') === '10/6', H.pt(a + ':Hill Giant'));
  const dg = H.put(d + ':Hill Giant'); H.put(d + ':Bonesplitter', 'battlefield', { attachTo: dg });
  check(L + ': d\'s Equipment on d\'s creature does not count', H.pt(a + ':Hill Giant') === '10/6' && H.pt(d + ':Hill Giant') === '5/3', [H.pt(a + ':Hill Giant'), H.pt(d + ':Hill Giant')]);
  check(L + ': ward {2}', H.kws(a + ':Hill Giant').includes('ward'), H.kws(a + ':Hill Giant'));
  noGap(H, L);
});
// Prodigy's Prototype: "Whenever one or more Vehicles you control attack, create a 1/1 colorless Pilot creature token …"
row('Prodigy\'s Prototype: two of a\'s Vehicles attack: one Pilot; a creature attacking alone: none', (H, a, d, e, L) => {
  const pp = H.put(a + ':Prodigy\'s Prototype'), cp = H.put(a + ':Smuggler\'s Copter'), gi = H.put(a + ':Hill Giant'), g2 = H.put(a + ':Ghalta, Primal Hunger');
  H.turn(a, { main1() { H.G(a).crew(cp, [gi]); H.G(a).crew(pp, [g2]); }, attack: [[a + ':Smuggler\'s Copter', d], [a + ':Prodigy\'s Prototype', d]] });
  const pilots = s0 => H.G(s0).bf.filter(o => o.isToken && o.def.name === 'Pilot').length;
  check(L + ': one Pilot for a', pilots(a) === 1, H.bf(a));
  check(L + ': none for d or e', pilots(d) === 0 && pilots(e) === 0);
  noGap(H, L);
});
row('Prodigy\'s Prototype: only a non-Vehicle attacks: no Pilot', (H, a, d, e, L) => {
  H.put(a + ':Prodigy\'s Prototype'); H.put(a + ':Hill Giant');
  H.turn(a, { attack: [[a + ':Hill Giant', d]] });
  check(L + ': no Pilot', !H.G(a).bf.some(o => o.isToken && o.def.name === 'Pilot'), H.bf(a));
});

// -- Tangled Colony: "When this creature dies, create X 1/1 black Rat creature tokens with "This creature can't block," where X is the
//    amount of damage dealt to it this turn." (read/amount.js dmgTurn: its own record, Game#noteDealt) --
row('Tangled Colony: Lightning Bolt from d deals 3 to the 3/2: a gets three 1/1 Rats that can\'t block; d and e none', (H, a, d, e, L) => {
  const tc = H.put(a + ':Tangled Colony');
  H.turn(d, { main1() { H.cast(d + ':Lightning Bolt', { aim: tc, keepTurn: true }); } });
  const rats = H.G(a).bf.filter(o => o.isToken && o.def.name === 'Rat');
  check(L + ': died', tc.zone === 'graveyard', tc.zone);
  check(L + ': three black 1/1 Rats', rats.length === 3 && rats.every(o => H.G(a).chars(o).power === 1 && (o.def.colors || []).includes('B')), H.bf(a));
  check(L + ': none for d or e', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  noGap(H, L);
});
row('Tangled Colony: dies with no damage dealt to it this turn: no Rat', (H, a, d, e, L) => {
  const tc = H.put(a + ':Tangled Colony');
  H.G(a).move(tc, 'graveyard'); H.settle();
  check(L + ': no Rat', !H.G(a).bf.some(o => o.isToken), H.bf(a));
});

// -- Circuits Act: "Roll three six-sided dice. For each different result, create a 1/1 white Clown Robot artifact creature token."
//    (read/amount.js diceDistinct: the distinct values of the dice just rolled) --
row('Circuits Act: one Clown Robot per different result of the three dice, for a only', (H, a, d, e, L) => {
  for (let k = 0; k < 4; k++) {
    const before = H.G(a).bf.filter(o => o.isToken).length;
    H.G(a).move(H.find(a + ':Circuits Act', ['graveyard', 'hand', 'library', 'exile']) || H.find(a + ':Circuits Act'), 'hand');
    H.cast(a + ':Circuits Act');
    const line = H.log(/rolled /).pop() || '', dice = (/rolled ([\d, ]+) \(d6\)/.exec(line) || [])[1];
    const vals = dice ? dice.split(/,\s*/).map(Number) : [];
    const made = H.G(a).bf.filter(o => o.isToken && o.def.name === 'Clown Robot').length - before;
    check(L + ` #${k}: three d6 rolled, ${new Set(vals).size} different: that many Robots`, vals.length === 3 && made === new Set(vals).size, [line, made]);
  }
  check(L + ': Robots are 1/1 white artifact creatures', H.G(a).bf.filter(o => o.isToken).every(o => o.def.types.has('artifact') && H.G(a).isCreature(o) && (o.def.colors || []).includes('W')));
  check(L + ': none for d or e', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  noGap(H, L);
});

console.log(`sim-part-t220: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
