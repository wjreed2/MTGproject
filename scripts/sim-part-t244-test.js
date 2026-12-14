#!/usr/bin/env node
'use strict';
// Part test T244: emblems by general rule (CR 114). An emblem's static ability is the same reading a permanent's would get,
// held by an object in its owner's command zone: a keyword for graveyard cards (Wrenn and Six), a standing prevention (Ajani
// Steadfast), a cast ban (Narset Transcendent), a cast trigger that takes control (Dack Fayden), an emblem a granted loyalty
// ability gives (Teferi's Talent), and Mordenkainen's hand/library exchange beside his emblem. Every row runs with the
// emblem's owner on each of three seats (a), the others on d and e: whose emblem it is, that it stays after the planeswalker
// leaves, that nothing removes it, and two of the same.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t244-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Plains x12', 'Island x4']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const life = (H, s) => H.G(s).you.life;
const ems = (H, s) => (H.G(s).emblems || []).length;
// the planeswalker's emblem ability (its last loyalty ability), with loyalty to spare
const ult = (H, s, name) => { const o = H.put(s + ':' + name); o.counters.loyalty = 20; const k = o.def.loyaltyAbilities.length - 1; check(`${s} ${name}: emblem ability resolves`, H.activate(s + ':' + name, k, { loyalty: true }) === true); return o; };
// the planeswalker leaves (to its owner's graveyard)
const leave = (H, s, o) => { if (o.zone === 'battlefield') H.G(s).move(o, 'graveyard'); H.settle(); };

// -- Wrenn and Six: "Instant and sorcery cards in your graveyard have retrace." --
row('Wrenn and Six emblem: a casts Opt from its graveyard by discarding a land, after Wrenn left; d cannot', (H, a, d, e, L) => {
  const w = ult(H, a, 'Wrenn and Six'); leave(H, a, w);
  check(L + ': a has one emblem, d and e none', ems(H, a) === 1 && ems(H, d) === 0 && ems(H, e) === 0);
  const opt = H.put(a + ':Opt', 'graveyard'); H.put(a + ':Island', 'hand');
  const g = H.G(a); H.t.active = g; g.you.pool.push('U');
  const info = g.castable(opt, 'retrace');
  check(L + ': Opt castable with retrace from a\'s graveyard', !!info);
  if (info) { g.cast(opt, info); H.settle(); }
  check(L + ': the Island was discarded, Opt resolved', H.z(a, 'graveyard').includes('Island') && H.z(a, 'graveyard').includes('Opt') && !H.z(a, 'hand').includes('Island'), [H.z(a, 'hand'), H.z(a, 'graveyard')]);
  const dOpt = H.put(d + ':Opt', 'graveyard'); H.put(d + ':Island', 'hand');
  check(L + ': d\'s Opt has no retrace (not d\'s emblem)', !H.G(d).gyKw(dOpt, 'retrace') && !H.G(d).castable(dOpt, 'retrace'));
  noGap(H, L);
});
row('Wrenn and Six emblem: a creature card (Hill Giant) in a\'s graveyard has no retrace; two emblems: still one retrace', (H, a, d, e, L) => {
  ult(H, a, 'Wrenn and Six'); H.G(a).you.hand.push(...[]); const w2 = H.G(a).bf.find(o => o.def.name === 'Wrenn and Six'); w2.counters.loyalty = 20; H.activate(a + ':Wrenn and Six', 2, { loyalty: true });
  check(L + ': a has two emblems', ems(H, a) === 2);
  const hg = H.put(a + ':Hill Giant', 'graveyard'), sh = H.put(a + ':Shock', 'graveyard');
  check(L + ': Hill Giant no retrace, Shock has it', !H.G(a).gyKw(hg, 'retrace') && !!H.G(a).gyKw(sh, 'retrace'));
  noGap(H, L);
});

// -- Ajani Steadfast: "If a source would deal damage to you or a planeswalker you control, prevent all but 1 of that damage." --
row('Ajani Steadfast emblem: d bolts a: a loses 1; d bolts e: e loses 3', (H, a, d, e, L) => {
  const aj = ult(H, a, 'Ajani Steadfast'); leave(H, a, aj);
  const a0 = life(H, a), e0 = life(H, e);
  H.cast(d + ':Lightning Bolt', { aim: 'player:' + a });
  check(L + ': a lost 1 (all but 1 prevented), after Ajani left', life(H, a) === a0 - 1, H.life());
  H.cast(d + ':Shock', { aim: 'player:' + e });
  check(L + ': e lost 2 (not e\'s emblem)', life(H, e) === e0 - 2, H.life());
  noGap(H, L);
});
row('Ajani Steadfast emblem: a planeswalker a controls (Jace) takes 1 of 3; two emblems still let 1 through', (H, a, d, e, L) => {
  const aj = ult(H, a, 'Ajani Steadfast'); aj.counters.loyalty = 20; H.activate(a + ':Ajani Steadfast', 2, { loyalty: true });
  check(L + ': a has two emblems', ems(H, a) === 2);
  const j = H.put(a + ':Jace Beleren'); j.counters.loyalty = 5;
  H.cast(d + ':Lightning Bolt', { aim: a + ':Jace Beleren' });
  check(L + ': Jace lost 1 loyalty', j.counters.loyalty === 4, j.counters);
  H.G(a).move(j, 'graveyard'); H.settle();   // (Jace gone, so the Shock can only aim at a)
  const a0 = life(H, a); H.cast(d + ':Shock', { aim: 'player:' + a });
  check(L + ': a lost 1', life(H, a) === a0 - 1, H.life());
  noGap(H, L);
});
row('Ajani Steadfast emblem: nothing removes it: a\'s board destroyed, the emblem still prevents', (H, a, d, e, L) => {
  const aj = ult(H, a, 'Ajani Steadfast');
  for (const o of H.G(a).bf.slice()) H.G(a).move(o, 'graveyard'); H.settle();
  check(L + ': Ajani gone, emblem in a\'s command zone', aj.zone !== 'battlefield' && ems(H, a) === 1 && H.G(a).emblems[0].obj.zone === 'command');
  const a0 = life(H, a); H.cast(e + ':Lightning Bolt', { aim: 'player:' + a });
  check(L + ': a lost 1', life(H, a) === a0 - 1, H.life());
  noGap(H, L);
});

// -- Narset Transcendent: "Your opponents can't cast noncreature spells." and "When you next cast an instant or sorcery spell
//    from your hand this turn, it gains rebound." --
row('Narset emblem: d and e cannot cast Divination, can cast Hill Giant; a can cast Divination', (H, a, d, e, L) => {
  const n = ult(H, a, 'Narset Transcendent'); leave(H, a, n);
  check(L + ': d no Divination', H.cast(d + ':Divination') === null);
  check(L + ': e no Shock', H.cast(e + ':Shock', { aim: 'player:' + a }) === null);
  check(L + ': d casts Hill Giant', !!H.cast(d + ':Hill Giant') && H.bf(d).includes('Hill Giant'), H.bf(d));
  check(L + ': a casts Divination (its own emblem binds only its opponents)', !!H.cast(a + ':Divination'));
  noGap(H, L);
});
row('Narset emblem twice: d still cannot cast Disenchant; one leaves nothing to remove', (H, a, d, e, L) => {
  const n = ult(H, a, 'Narset Transcendent'); n.counters.loyalty = 20; H.activate(a + ':Narset Transcendent', 2, { loyalty: true });
  check(L + ': a has two emblems', ems(H, a) === 2);
  check(L + ': d no Disenchant', H.cast(d + ':Disenchant', { aim: a + ':Narset Transcendent' }) === null);
  noGap(H, L);
});
row('Narset -2: a\'s next instant or sorcery from hand gains rebound (Divination exiled); the one after does not', (H, a, d, e, L) => {
  const n = H.put(a + ':Narset Transcendent'); n.counters.loyalty = 6; H.activate(a + ':Narset Transcendent', 1, { loyalty: true });
  H.cast(a + ':Divination');
  check(L + ': Divination exiled by rebound', H.z(a, 'exile').includes('Divination') && !H.z(a, 'graveyard').includes('Divination'), [H.z(a, 'exile'), H.z(a, 'graveyard')]);
  H.cast(a + ':Opt');
  check(L + ': Opt to the graveyard (used up)', H.z(a, 'graveyard').includes('Opt'), H.z(a, 'graveyard'));
  H.cast(d + ':Shock', { aim: 'player:' + e });
  check(L + ': d\'s Shock not exiled', H.z(d, 'graveyard').includes('Shock'), H.z(d, 'graveyard'));
  noGap(H, L);
});
row('Narset -2: a spell cast from the graveyard (retrace) does not take it; the next from hand does', (H, a, d, e, L) => {
  ult(H, a, 'Wrenn and Six');
  const n = H.put(a + ':Narset Transcendent'); n.counters.loyalty = 6; H.activate(a + ':Narset Transcendent', 1, { loyalty: true });
  const g = H.G(a); const opt = H.put(a + ':Opt', 'graveyard'); H.put(a + ':Island', 'hand'); H.t.active = g; g.you.pool.push('U');
  const info = g.castable(opt, 'retrace'); if (info) { g.cast(opt, info); H.settle(); }
  check(L + ': Opt (from the graveyard) back in the graveyard, not exiled', H.z(a, 'graveyard').includes('Opt') && !H.z(a, 'exile').includes('Opt'), [H.z(a, 'exile'), H.z(a, 'graveyard')]);
  H.cast(a + ':Divination');
  check(L + ': Divination (from hand) exiled by rebound', H.z(a, 'exile').includes('Divination'), H.z(a, 'exile'));
  noGap(H, L);
});

// -- Dack Fayden: "Whenever you cast a spell that targets one or more permanents, gain control of those permanents." --
row('Dack emblem: a Shocks d\'s Hill Giant: a controls it; a bolts e: nothing taken; Dack gone', (H, a, d, e, L) => {
  const dk = ult(H, a, 'Dack Fayden'); leave(H, a, dk);
  H.put(d + ':Hill Giant'); H.put(e + ':Sol Ring');
  H.cast(a + ':Shock', { aim: d + ':Hill Giant' });
  check(L + ': Hill Giant on a\'s battlefield, damaged', H.bf(a).some(x => /^Hill Giant/.test(x)) && !H.bf(d).some(x => /^Hill Giant/.test(x)), [H.bf(a), H.bf(d)]);
  H.cast(a + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': e keeps Sol Ring', H.bf(e).includes('Sol Ring') && !H.bf(a).includes('Sol Ring'), [H.bf(a), H.bf(e)]);
  noGap(H, L);
});
row('Dack emblem: d Shocks a\'s creature: d takes nothing (a\'s emblem, a\'s spells only)', (H, a, d, e, L) => {
  ult(H, a, 'Dack Fayden'); H.put(a + ':Hill Giant');
  H.cast(d + ':Shock', { aim: a + ':Hill Giant' });
  check(L + ': Hill Giant stays a\'s', H.bf(a).some(x => /^Hill Giant/.test(x)) && !H.bf(d).some(x => /^Hill Giant/.test(x)), [H.bf(a), H.bf(d)]);
  noGap(H, L);
});
row('Dack emblem twice: a\'s Murder on e\'s Hill Giant: both trigger, a takes it, the Murder still destroys it (a\'s graveyard? no: e owns it)', (H, a, d, e, L) => {
  const dk = ult(H, a, 'Dack Fayden'); dk.counters.loyalty = 20; H.activate(a + ':Dack Fayden', 2, { loyalty: true });
  check(L + ': a has two emblems', ems(H, a) === 2);
  H.put(e + ':Hill Giant');
  H.cast(a + ':Murder', { aim: e + ':Hill Giant' });
  check(L + ': Hill Giant destroyed into its owner e\'s graveyard', H.z(e, 'graveyard').includes('Hill Giant') && !H.bf(a).some(x => /^Hill Giant/.test(x)), [H.bf(a), H.z(e, 'graveyard')]);
  check(L + ': both emblems triggered', H.log(/Emblem \(Dack Fayden\) triggers/).length === 2, H.log(/Dack/));
  noGap(H, L);
});
// -- Tiller of Flesh: "Whenever you cast a spell that targets one or more permanents, incubate 2." (the same head) --
row('Tiller of Flesh: a Shocks d\'s Hill Giant: a incubates 2; a casts Divination (no target): nothing', (H, a, d, e, L) => {
  H.put(a + ':Tiller of Flesh'); H.put(d + ':Hill Giant');
  H.cast(a + ':Shock', { aim: d + ':Hill Giant' });
  const inc = () => H.G(a).bf.filter(o => /Incubator/.test(o.def.name));
  check(L + ': one Incubator with two +1/+1 counters on a\'s side', inc().length === 1 && (inc()[0].counters['+1/+1'] || 0) === 2, H.bf(a));
  H.cast(a + ':Divination');
  check(L + ': still one Incubator', inc().length === 1, H.bf(a));
  check(L + ': d and e made none', !H.bf(d).concat(H.bf(e)).some(x => /Incubator/.test(x)));
  noGap(H, L);
});

// -- Mordenkainen: "Exchange your hand and library, then shuffle. You get an emblem with "You have no maximum hand size."" --
row('Mordenkainen -10: a\'s hand and library change places; a has no maximum hand size for good, d does not', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Opt', 'hand'); H.put(a + ':Shock', 'hand');
  const m = H.put(a + ':Mordenkainen'); m.counters.loyalty = 20;
  const lib0 = g.you.library.length, dHand = H.G(d).you.hand.length;
  check(L + ': -10 resolves', H.activate(a + ':Mordenkainen', 2, { loyalty: true }) === true);
  check(L + ': a\'s hand is the old library, the library the old hand', g.you.hand.length === lib0 && g.you.library.length === 2 && H.z(a, 'library').includes('Opt') && H.z(a, 'library').includes('Shock'), [g.you.hand.length, H.z(a, 'library')]);
  check(L + ': d\'s hand untouched', H.G(d).you.hand.length === dHand);
  leave(H, a, m);
  check(L + ': a no maximum hand size after Mordenkainen left; d and e have one', g.noMaxHand() && !H.G(d).noMaxHand() && !H.G(e).noMaxHand());
  noGap(H, L);
});

// -- Teferi's Talent: 'Enchanted planeswalker has "[−12]: You get an emblem with 'You may activate loyalty abilities of
//    planeswalkers you control on any player's turn any time you could cast an instant.'"' --
row('Teferi\'s Talent on Jace: the granted -12 gives a the emblem; it stays after Jace dies; d has no such emblem', (H, a, d, e, L) => {
  const g = H.G(a); const j = H.put(a + ':Jace Beleren'); const t = H.put(a + ":Teferi's Talent"); t.attachedTo = j; g.dirty();
  j.counters.loyalty = 12; H.t.active = g; g.phase = 'main1';
  const rec = g.loyaltyOptions(j).find(r => /\[[−-]12\]/.test(r.a.text || ''));
  check(L + ': the -12 is offered', !!rec);
  if (rec) { g.activateLoyalty(j, rec); H.settle(); }
  check(L + ': a has the emblem; Jace died (0 loyalty)', ems(H, a) === 1 && j.zone !== 'battlefield');
  const j2 = H.put(a + ':Jace Beleren'); const dj = H.put(d + ':Jace Beleren');
  check(L + ': a\'s planeswalkers act at instant speed, d\'s not', g.instantLoyalty(j2) && !H.G(d).instantLoyalty(dj));
  noGap(H, L);
});
row('Teferi\'s Talent: a draws a card: Jace gets a loyalty counter; d draws: nothing', (H, a, d, e, L) => {
  const g = H.G(a); const j = H.put(a + ':Jace Beleren'); const t = H.put(a + ":Teferi's Talent"); t.attachedTo = j; g.dirty();
  const l0 = j.counters.loyalty || 0; g.draw(1); H.settle();
  check(L + ': Jace +1 loyalty', (j.counters.loyalty || 0) === l0 + 1, j.counters);
  H.G(d).draw(1); H.settle();
  check(L + ': unchanged on d\'s draw', (j.counters.loyalty || 0) === l0 + 1, j.counters);
  noGap(H, L);
});

console.log(`sim-part-t244: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
