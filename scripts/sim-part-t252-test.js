#!/usr/bin/env node
'use strict';
// Part test T252 (T248's silent Urianger fault, swept), each a general rule:
//  - read/play_from_zone.js: "You may cast a[n] <types> spell from among cards exiled with <this / ~ / its name> without paying its
//    mana cost" (Jeleva, Nephalia's Scourge; Shell of the Last Kappa; Skyway Robber; "any number of spells": Forger's Foundry) is
//    cast_now from the cards exiled with the source (pool 'exiled_with', free, of those types). Read as pool 'last' it played the
//    cards an earlier effect of the ability named; there is none, so it cast nothing and recorded no gap.
//  - scripts/playtest-card-lock.js lastPoolGaps: a play permission over ctx.last ('permit', 'permit_one', cast_now 'last') in an
//    ability that names no card before it (and exiles none as a cost) is the reading gap words:play_from_zone (Kayla's Music Box).
const path = require('path');
const { mk } = require('./sim-seat-harness');
const E = require('../engine2/sim/effects');
const L = require('./playtest-card-lock.js');
const cards = require(path.join(__dirname, 'fixtures/parts/t252-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = ["Jeleva, Nephalia's Scourge", 'Shell of the Last Kappa', "Kayla's Music Box", 'Hill Giant', 'Divination', 'Grizzly Bears'];
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
// cards exiled with src: moved to exile and marked as exiled with it
const exileWith = (H, s, names, src) => names.map(n => { const o = H.find(s + ':' + n, ['library', 'hand']); H.G(s).move(o, 'exile'); o.exiledWith = src; return o; });
const abilityWith = (def, re) => (def.abilities || []).find(a => re.test(String(a.text || '')));

row('Jeleva: the attack trigger casts an instant or sorcery exiled with her, free; a creature exiled with her stays', (H, a, d, e, L0) => {
  const g = H.G(a), jel = H.put(a + ":Jeleva, Nephalia's Scourge");
  exileWith(H, a, ['Hill Giant', 'Divination'], jel);
  const ab = abilityWith(jel.def, /^Whenever Jeleva attacks/);
  check(L0 + ': the attack trigger reads cast_now from the cards exiled with Jeleva, free, instant or sorcery', (() => { const pz = ab.effects.find(x => x.op === 'play_from_zone'); return pz.rd.form === 'cast_now' && pz.rd.pool === 'exiled_with' && pz.rd.free && pz.rd.types.join() === 'instant,sorcery'; })(), ab.effects.map(x => x.rd));
  const hand0 = g.you.hand.length, skip0 = H.skips().length;
  H.t.active = g; E.run(g, ab.effects, { src: jel, ctrl: g, rec: { a: ab }, abilityText: ab.text, trigger: true }); H.settle();
  check(L0 + ': Divination cast (into the graveyard, two cards drawn)', H.z(a, 'graveyard').includes('Divination') && g.you.hand.length === hand0 + 2, [H.z(a, 'graveyard'), g.you.hand.length - hand0]);
  check(L0 + ': Hill Giant (a creature) stays exiled', H.z(a, 'exile').includes('Hill Giant') && !H.bf(a).includes('Hill Giant'), H.z(a, 'exile'));
  check(L0 + ': no gap recorded by the cast', H.skips().length === skip0, H.skips());
  check(L0 + ': ' + d + ' cast nothing', !H.z(d, 'graveyard').includes('Divination'), H.z(d, 'graveyard'));
});

row('Shell of the Last Kappa: {3}, {T}, sacrifice: one spell from among cards exiled with it, free (the best one)', (H, a, d, e, L0) => {
  const g = H.G(a), sh = H.put(a + ':Shell of the Last Kappa');
  exileWith(H, a, ['Hill Giant', 'Divination'], sh);
  const ab = abilityWith(sh.def, /Sacrifice Shell of the Last Kappa: You may cast/);
  H.t.active = g; E.run(g, ab.effects, { src: sh, ctrl: g, rec: { a: ab }, abilityText: ab.text }); H.settle();
  check(L0 + ': Hill Giant cast onto the battlefield for nothing', H.bf(a).includes('Hill Giant'), H.bf(a));
  check(L0 + ': only one spell: Divination still exiled', H.z(a, 'exile').includes('Divination'), H.z(a, 'exile'));
  check(L0 + ': ' + e + ' unchanged', !H.bf(e).includes('Hill Giant'), H.bf(e));
});

row('the reading check: a play permission over cards no earlier effect named is words:play_from_zone; the exiled_with reading is not', (H, a, d, e, L0) => {
  const gap = n => L.useGaps(H.def ? H.def(n) : H.find(a + ':' + n).def).some(x => x.part === 'words:play_from_zone');
  // (T257: Kayla's Music Box is now read as a permission on its own exiled cards, played in sim-part-t257-test.js; the detector's
  // still-flagged case there is Quintorius, Loremaster)
  { const k = (H.def("Kayla's Music Box").abilities || []).flatMap(x => x.effects || []).find(x => x.op === 'play_from_zone');
    check(L0 + ": Kayla's Music Box ({T}: play cards you own exiled with it) reads exiled_with, own cards, this turn, and is not flagged", k && k.rd.form === 'exiled_with' && k.rd.ownOnly && k.rd.dur === 'turn' && !gap("Kayla's Music Box"), k && k.rd); }
  check(L0 + ': Jeleva is not flagged', !gap("Jeleva, Nephalia's Scourge"), null);
  check(L0 + ': Shell of the Last Kappa is not flagged', !gap('Shell of the Last Kappa'), null);
  check(L0 + ': Divination (no permission) is not flagged', !gap('Divination'), null);
});

console.log(`sim-part-t252: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
