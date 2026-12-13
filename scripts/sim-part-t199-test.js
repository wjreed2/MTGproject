#!/usr/bin/env node
'use strict';
// Part test T199 (ranks 5001-10000 of the most played, after T194), each a general rule:
//  - read/grant_keyword.js spell_kw spell.sub: "Lesson spells you control have lifelink" (Lo and Li, Twin Tutors: the data splits
//    "Noble creatures you control and Lesson spells you control have lifelink" into two grants; the spell half was 'plain', which
//    gives keywords to permanents only, so the Lesson never had lifelink: a silent fault on a counted-verified card).
//  - filter.js "<permanents> you control but don't own" (Staff of Eden, The Horus Heresy chapter II): on your battlefield, owned by
//    another player.
//  - cards.js tokenAbilities: an Equipment token's "Equipped creature gets +N/+N and has <keywords>" (Mabel's Cragflame, Nahiri's
//    Stoneforged Blade): the pump and keyword statics an Equipment card holds; the granted keywords are not the token's own.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t199-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts || {})); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function human(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, 'me', 'op', 'op2', `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const fire = (H, s, src, re) => { const g = H.G(s), t = src.def.triggers.find(r => re.test(r.a.text || '')); g.queue.push({ src, rec: t, evt: {} }); H.settle(); };
const upkeep = (H, s) => { const g = H.G(s), o = g.bf.find(x => x.def.keywords.has('cumulative upkeep')); fire(H, s, o, /^Cumulative upkeep$/); return o; };
const lib = (H, s) => H.G(s).you.library.length;

// "<subtype> spells you control have lifelink"
row('Lo and Li: a Lesson spell you control has lifelink: Overwhelming Victory deals 5 to the creature of d and a gains 5', (H, a, d, e, L) => {
  H.put(a + ':Lo and Li, Twin Tutors'); const w = H.put(d + ':Hill Giant');
  const l0 = H.G(a).you.life, ld = H.G(d).you.life, le = H.G(e).you.life;
  check(L + ': cast', !!H.cast(a + ':Overwhelming Victory', { aim: d + ':Hill Giant' }));
  check(L + ': Hill Giant of d died', w.zone !== 'battlefield', H.bf(d));
  check(L + ': a gained 5, d and e unchanged', H.G(a).you.life === l0 + 5 && H.G(d).you.life === ld && H.G(e).you.life === le, H.life());
});
row('Lo and Li: a non-Lesson instant gets no lifelink, nor a Lesson cast by another player', (H, a, d, e, L) => {
  H.put(a + ':Lo and Li, Twin Tutors'); H.put(d + ':Hill Giant'); H.put(a + ':Craw Wurm');
  const l0 = H.G(a).you.life, le = H.G(e).you.life;
  H.cast(a + ':Lightning Bolt', { aim: d + ':Hill Giant' });
  check(L + ': no life for a from Lightning Bolt', H.G(a).you.life === l0, H.life());
  H.cast(e + ':Overwhelming Victory', { aim: a + ':Craw Wurm' });
  check(L + ': no life for e from its own Lesson', H.G(e).you.life === le, H.life());
});
row('Lo and Li: the Noble creatures half gives permanents only, and Lo and Li (Human Advisor) is not a Noble', (H, a, d, e, L) => {
  const lo = H.put(a + ':Lo and Li, Twin Tutors');
  check(L + ': Lo and Li has no lifelink', !H.G(a).chars(lo).keywords.has('lifelink'), [...H.G(a).chars(lo).keywords.keys()]);
});

// "for each permanent you control but don't own"
row("Staff of Eden: draws one card for each permanent a controls that d or e owns, not its own", (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Staff of Eden, Vault\'s Key'); H.put(a + ':Craw Wurm');
  const hg = H.put(d + ':Hill Giant'), gb = H.put(e + ':Grizzly Bears'); H.put(d + ':Craw Wurm');
  g.takeControl(hg, {}); g.takeControl(gb, {}); H.settle();
  const l0 = lib(H, a), ld = lib(H, d), le = lib(H, e);
  check(L + ': activated', !!H.activate(a + ':Staff of Eden, Vault\'s Key', 0, {}));
  check(L + ': a drew 2, d and e none', l0 - lib(H, a) === 2 && lib(H, d) === ld && lib(H, e) === le, [l0 - lib(H, a), ld - lib(H, d), le - lib(H, e)]);
  noGap(H, L);
});
row("Staff of Eden: nothing stolen: draws none", (H, a, d, e, L) => {
  H.put(a + ':Staff of Eden, Vault\'s Key'); H.put(a + ':Craw Wurm'); H.put(d + ':Hill Giant');
  const l0 = lib(H, a); H.activate(a + ':Staff of Eden, Vault\'s Key', 0, {});
  check(L + ': a drew 0', lib(H, a) === l0, l0 - lib(H, a));
});
row("The Horus Heresy II: draws one card per creature a controls but does not own", (H, a, d, e, L) => {
  const g = H.G(a), s = H.put(a + ':The Horus Heresy'); const hg = H.put(e + ':Hill Giant'); H.put(a + ':Craw Wurm');
  H.settle(); g.takeControl(hg, {}); H.settle(); const l0 = lib(H, a), le = lib(H, e);
  g.addCounter(s, 'lore', 1); H.settle();
  check(L + ': a drew 1, e none', l0 - lib(H, a) === 1 && lib(H, e) === le, [l0 - lib(H, a), le - lib(H, e)]);
});

// Equipment tokens
const tok = (H, s, n) => H.G(s).bf.find(o => o.isToken && o.def.name === n);
const kws = (H, s, o) => [...H.G(s).chars(o).keywords.keys()];
row("Mabel: Cragflame is made; equipped (equip {2}) a creature gets +1/+1 and vigilance, trample, haste; the token has none", (H, a, d, e, L) => {
  const g = H.G(a), m = H.put(a + ':Mabel, Heir to Cragflame'); const hg = H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  fire(H, a, m, /^When Mabel enters/);
  const c = tok(H, a, 'Cragflame');
  check(L + ': Cragflame on a\'s battlefield, legendary Equipment, none for d/e', !!c && c.def.isEquipment && c.def.isLegendary && !tok(H, d, 'Cragflame') && !tok(H, e, 'Cragflame'), H.bf(a));
  if (!c) return;
  check(L + ': the token itself has no haste/vigilance/trample', !kws(H, a, c).some(k => /haste|vigilance|trample/.test(k)), kws(H, a, c));
  H.aim(g, a + ':Hill Giant'); const rec = c.def.activated[0], was = H.t.active; H.t.active = g; g.phase = 'main1'; g.you.pool.push('C', 'C');
  const info = g.activatable(c, rec); check(L + ': equip activatable for {2}', !!info); if (info) g.activate(c, rec, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  const ch = g.chars(hg);
  check(L + ': Hill Giant 4/4 with vigilance, trample, haste', c.attachedTo === hg && ch.power === 4 && ch.toughness === 4 && ['vigilance', 'trample', 'haste'].every(k => ch.keywords.has(k)), [ch.power, ch.toughness, [...ch.keywords.keys()]]);
  const dg = H.G(d).bf.find(o => o.def.name === 'Hill Giant'); check(L + ': d\'s Hill Giant unchanged', H.G(d).chars(dg).power === 3 && !H.G(d).chars(dg).keywords.has('haste'));
  noGap(H, L);
});
row("Nahiri -10: Stoneforged Blade is indestructible; equipped for {0} a creature gets +5/+5 and double strike", (H, a, d, e, L) => {
  const g = H.G(a), n = H.put(a + ':Nahiri, the Lithomancer'); n.counters = Object.assign({}, n.counters, { loyalty: 10 }); const hg = H.put(a + ':Hill Giant');
  check(L + ': -10 activated', !!H.activate(a + ':Nahiri, the Lithomancer', 2, { loyalty: true }));
  const b = tok(H, a, 'Stoneforged Blade');
  check(L + ': Stoneforged Blade made for a only, indestructible, no double strike of its own', !!b && kws(H, a, b).includes('indestructible') && !kws(H, a, b).includes('double strike') && !tok(H, d, 'Stoneforged Blade'), b && kws(H, a, b));
  if (!b) return;
  H.aim(g, a + ':Hill Giant'); const rec = b.def.activated[0], was = H.t.active; H.t.active = g; g.phase = 'main1';
  const info = g.activatable(b, rec); check(L + ': equip {0} activatable', !!info); if (info) g.activate(b, rec, info); H.settle(); H.t.active = was;
  const ch = g.chars(hg);
  check(L + ': Hill Giant 8/8 double strike', b.attachedTo === hg && ch.power === 8 && ch.toughness === 8 && ch.keywords.has('double strike'), [ch.power, ch.toughness, [...ch.keywords.keys()]]);
  noGap(H, L);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
