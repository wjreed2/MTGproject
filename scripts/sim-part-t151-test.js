#!/usr/bin/env node
'use strict';
// Part test T151: cards whose only unread part was words:attach, words:copy_spell or words:counter_spell, three seats (me, op,
// op2; scripts/sim-seat-harness.js). Shapes read:
//  - "you may return this card from your graveyard to the battlefield attached to that creature" (Dragon Breath, Dragon Fangs,
//    Dragon Shadow, Smoke Shroud): the attach rider is the return's (read/reanimate.js attachedTo; read/attach.js 'role'); with
//    no creature returned before it, "that creature" of a trigger is the trigger's creature (effects.js putBack0).
//  - counter "unless you sacrifice a <type>" (Blood Funnel, Mana Vortex: the counter's controller pays, runList's unlessPick);
//    "unless its controller discards a card / exiles all cards from their graveyard" (Reality Smasher, Grip of Amnesia: Table#unlessAct);
//    "twice {X}" (Thassa's Intervention); "{X}, where X is your devotion to blue" (Thassa's Rebuff); a granted "{T}: Counter
//    target spell …" read without its grant's words (Sunken Field, Psychic Trance).
//  - copy: "exile target instant or sorcery card from a graveyard and copy it. You may cast the copy …" (Psionic Ritual,
//    Renegade Bull, Narset); "copy the next [instant or sorcery] spell you cast this turn when you cast it" / "When you next
//    cast an instant or sorcery spell this turn, copy it" (Flamehold Grappler, Tzaangor Shaman, Rimefire Torque: a once-only
//    delayed trigger for the turn).
//  - filter.js phraseObjs reads colour words ("for each blue permanent you control").
// Card rows + IR: scripts/fixtures/parts/t151-cards.json (no DB).
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t151-cards.json').cards;
console.info = () => {};
const BASIC = ['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASIC.includes(n));
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
let passed = 0, failed = 0;
const check = (label, cond, detail) => { if (cond) { passed++; console.log('  ok ' + label); } else { failed++; console.log('  FAIL ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };
const fresh = () => mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
const gy = (H, s, n) => H.G(s).you.graveyard.some(o => o.def.name === n);
const onBf = (H, s, n) => H.G(s).bf.find(o => o.def.name === n);
const toGy = (H, s, n) => { const o = H.find(s + ':' + n); H.G(s).move(o, 'graveyard'); return o; };
const lands = (H, s, n, k) => { for (let i = 0; i < k; i++) H.put(s + ':' + n); };
const F = require('../engine2/sim/filter');

for (const a of S) {
  const d = NX[a], e = NX[d];
  console.log('seat ' + a);
  // ── attach: return from the graveyard attached to the trigger's creature ──
  for (const n of ['Dragon Breath', 'Dragon Fangs', 'Dragon Shadow']) {
    const H = fresh(); H.t.active = H.G(a); toGy(H, a, n); H.put(a + ':Grizzly Bears'); const w = H.put(a + ':Craw Wurm'); H.settle();
    const au = onBf(H, a, n);
    check(n + ': Craw Wurm (mv 6) enters, ' + n + ' returns from ' + a + "'s graveyard attached to it (not to Grizzly Bears)", !!au && au.attachedTo === w && !gy(H, a, n), [au && au.attachedTo && au.attachedTo.def.name, H.log(new RegExp(n + '|Wurm'), 6)]);
  }
  { const H = fresh(); toGy(H, a, 'Dragon Breath'); H.put(a + ':Grizzly Bears'); H.settle();
    check('Dragon Breath: Grizzly Bears (mv 2) enters: it stays in the graveyard', gy(H, a, 'Dragon Breath')); }
  { const H = fresh(); toGy(H, a, 'Dragon Fangs'); H.put(d + ':Craw Wurm'); H.settle();
    const au = onBf(H, a, 'Dragon Fangs');
    check("Dragon Fangs: " + d + "'s Craw Wurm enters (\"a creature\": anyone's): it returns under " + a + "'s control on that Wurm", !!au && au.attachedTo && au.attachedTo.def.name === 'Craw Wurm' && au.attachedTo.home === H.G(d), [au && au.attachedTo && au.attachedTo.def.name, H.log(/Fangs|Wurm/, 6)]); }
  { const H = fresh(); toGy(H, a, 'Smoke Shroud'); H.put(a + ':Grizzly Bears'); const nj = H.put(a + ':Ninja of the Deep Hours'); H.settle();
    const au = onBf(H, a, 'Smoke Shroud');
    check('Smoke Shroud: a Ninja of ' + a + "'s enters: it returns attached to the Ninja (+1/+1, flying)", !!au && au.attachedTo === nj && H.pt(a + ':Ninja of the Deep Hours') === '3/3', [au && au.attachedTo && au.attachedTo.def.name, H.pt(a + ':Ninja of the Deep Hours')]); }
  { const H = fresh(); toGy(H, a, 'Smoke Shroud'); H.put(d + ':Ninja of the Deep Hours'); H.settle();
    check('Smoke Shroud: ' + d + "'s Ninja (\"a Ninja you control\": not " + a + "'s) does not bring it back", gy(H, a, 'Smoke Shroud')); }

  // ── counter: the counter's controller pays ──
  { const H = fresh(); H.put(a + ':Blood Funnel'); H.put(a + ':Grizzly Bears');
    H.cast(a + ':Lightning Bolt', { aim: 'player:' + d, pool: ['R'] });
    check('Blood Funnel: ' + a + "'s Lightning Bolt: " + a + ' sacrifices Grizzly Bears and the Bolt resolves (3 to ' + d + ')', !onBf(H, a, 'Grizzly Bears') && H.G(d).you.life === 37, [H.life(), H.log(/Funnel|Bolt|sacrific/i, 6)]); }
  { const H = fresh(); H.put(a + ':Blood Funnel');
    H.cast(a + ':Lightning Bolt', { aim: 'player:' + d, pool: ['R'] });
    check('Blood Funnel: with no creature to sacrifice the Bolt is countered', H.G(d).you.life === 40 && gy(H, a, 'Lightning Bolt'), [H.life(), H.log(/Funnel|Bolt|counter/i, 6)]); }
  { const H = fresh(); H.put(a + ':Blood Funnel'); H.put(a + ':Grizzly Bears');
    H.cast(a + ':Hill Giant', { pool: ['R', 'R', 'R', 'R'] });
    check('Blood Funnel: a creature spell (Hill Giant) is not countered and nothing is sacrificed', !!onBf(H, a, 'Hill Giant') && !!onBf(H, a, 'Grizzly Bears')); }
  { const H = fresh(); lands(H, a, 'Forest', 2);
    H.cast(a + ':Mana Vortex', { pool: ['U', 'U', 'U'] });
    check('Mana Vortex: ' + a + ' sacrifices a land as it is cast; it resolves', !!onBf(H, a, 'Mana Vortex') && H.G(a).bf.filter(o => o.def.isLand).length <= 1, [H.bf(a), H.log(/Vortex|sacrific/i, 6)]); }
  { const H = fresh();
    H.cast(a + ':Mana Vortex', { pool: ['U', 'U', 'U'] });
    check('Mana Vortex: with no land to sacrifice it is countered', !onBf(H, a, 'Mana Vortex') && gy(H, a, 'Mana Vortex'), [H.bf(a), H.log(/Vortex/i, 6)]); }

  // ── counter: the spell's controller does something instead ──
  { const H = fresh(); H.put(a + ':Reality Smasher'); H.put(d + ':Opt', 'hand'); const sm = onBf(H, a, 'Reality Smasher');
    H.cast(d + ':Disfigure', { aim: sm, pool: ['B'] });
    check('Reality Smasher: ' + d + "'s Disfigure at it: " + d + ' discards a card (Opt) and Disfigure resolves (3/3)', gy(H, d, 'Opt') && H.pt(a + ':Reality Smasher') === '3/3', [H.z(d, 'hand'), H.pt(a + ':Reality Smasher'), H.log(/Smasher|Disfigure|discard/i, 8)]); }
  { const H = fresh(); H.put(a + ':Reality Smasher'); const sm = onBf(H, a, 'Reality Smasher'); H.G(d).you.hand.slice().forEach(o => H.G(d).move(o, 'library'));
    H.cast(d + ':Disfigure', { aim: sm, pool: ['B'] });
    check('Reality Smasher: with an empty hand ' + d + "'s Disfigure is countered", gy(H, d, 'Disfigure') && H.pt(a + ':Reality Smasher') === '5/5', [H.pt(a + ':Reality Smasher'), H.log(/Smasher|Disfigure|counter/i, 8)]); }
  { const H = fresh(); const sm = H.put(a + ':Reality Smasher'); H.put(a + ':Grizzly Bears'); H.put(d + ':Opt', 'hand');
    H.cast(a + ':Giant Growth', { aim: sm, pool: ['G'] });
    check("Reality Smasher: its controller's own Giant Growth (\"a spell an opponent controls\") is not countered and nobody discards", H.pt(a + ':Reality Smasher') === '8/8' && !gy(H, d, 'Opt')); }
  { const H = fresh(); toGy(H, d, 'Divination'); toGy(H, d, 'Opt');
    H.respondWith(a, 'Grip of Amnesia'); H.cast(d + ':Hill Giant', { hold: true, pool: ['R', 'R', 'R', 'R'] }); H.settle();
    check('Grip of Amnesia: ' + d + ' exiles its graveyard (Divination, Opt) and Hill Giant resolves', !!onBf(H, d, 'Hill Giant') && H.G(d).you.exile.some(o => o.def.name === 'Divination') && !gy(H, d, 'Opt'), [H.z(d, 'graveyard'), H.log(/Grip|Giant|exile/i, 8)]); }
  { const H = fresh(); lands(H, d, 'Mountain', 4); H.put(a + ':Wind Drake'); H.put(a + ':Prodigal Sorcerer');
    H.respondWith(a, "Thassa's Rebuff"); H.cast(d + ':Hill Giant', { hold: true, pool: ['R', 'R', 'R', 'R'] }); H.settle();
    check("Thassa's Rebuff: " + a + "'s devotion to blue is 2 (Wind Drake {3}{U}, Prodigal Sorcerer {2}{U}, Thassa's Rebuff in the stack not counted): " + d + ' pays {2}', !!onBf(H, d, 'Hill Giant') && H.G(d).bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 2, [H.bf(d), H.log(/Rebuff|Giant|pay/i, 8)]); }
  { const H = fresh(); lands(H, d, 'Mountain', 3); H.put(a + ':Wind Drake'); H.put(a + ':Prodigal Sorcerer'); H.put(e + ':Wind Drake'); H.put(e + ':Prodigal Sorcerer');
    H.G(d).bf.filter(o => o.def.name === 'Mountain').slice(0, 2).forEach(o => { o.tapped = true; });
    H.respondWith(a, "Thassa's Rebuff"); H.cast(d + ':Hill Giant', { hold: true, pool: ['R', 'R', 'R', 'R'] }); H.settle();
    check("Thassa's Rebuff: devotion 2 (" + e + "'s blue permanents not counted); " + d + ' with one untapped land cannot pay', gy(H, d, 'Hill Giant'), [H.bf(d), H.log(/Rebuff|Giant|pay/i, 8)]); }
  { const H = fresh(); lands(H, d, 'Mountain', 5);
    H.respondWith(a, "Thassa's Intervention"); H.G(a).pilot.chooseModes = () => [1];
    H.cast(d + ':Hill Giant', { hold: true, pool: ['R', 'R', 'R', 'R'] }); H.settle();
    const xs = H.log(/Thassa's Intervention \(X=(\d+)\)/, 4).map(l => +/X=(\d+)/.exec(l)[1]), x = xs[xs.length - 1];
    check("Thassa's Intervention (counter mode): the tax " + d + ' is asked for is twice {X} (X=' + x + ')', x != null && H.log(new RegExp('(?:pay|pays) \\{' + 2 * x + '\\}'), 8).length > 0, H.log(/Intervention|Giant|pay/i, 8)); }
  { const H = fresh(); lands(H, d, 'Mountain', 4);
    H.respondWith(a, "Thassa's Intervention"); H.G(a).pilot.chooseModes = () => [1]; H.G(a).pilot.chooseX = () => 2;
    const T = require('../engine2/sim/effects');
    H.cast(d + ':Hill Giant', { hold: true, pool: ['R', 'R', 'R', 'R'] }); H.settle();
    const xs = H.log(/Thassa's Intervention \(X=(\d+)\)/, 4).map(l => +/X=(\d+)/.exec(l)[1]), x = xs[xs.length - 1];
    check("Thassa's Intervention: " + d + ' with four lands pays only when twice X (X=' + x + ') is 4 or less', x == null ? false : (2 * x <= 4 ? !!onBf(H, d, 'Hill Giant') : gy(H, d, 'Hill Giant')), H.log(/Intervention|Giant|pay/i, 8)); }
  for (const pay of [true, false]) {
    const H = fresh(); H.put(a + ':Island'); H.cast(a + ':Sunken Field', { pool: ['U', 'U'] });
    const sf = onBf(H, a, 'Sunken Field'), land = sf && sf.attachedTo;
    if (pay) H.put(d + ':Mountain');
    let used = false;
    H.resp[a] = (g, v) => { if (used || !land || !v.top || v.top.g === g) return null; used = true; const rec = g.grantedAbilities(land)[0]; const info = rec && g.activatable(land, rec); return info ? { obj: land, rec, info } : null; };
    H.cast(d + ':Hill Giant', { pool: ['R', 'R', 'R', 'R'] });
    check('Sunken Field: ' + a + "'s enchanted land taps to counter " + d + "'s Hill Giant unless it pays {1}: " + (pay ? 'with an untapped Mountain it pays and the Giant resolves' : 'with no mana left it is countered'), !!land && used && (pay ? !!onBf(H, d, 'Hill Giant') && H.log(/pays \{1\}/, 6).length > 0 : gy(H, d, 'Hill Giant')), [H.bf(a), H.bf(d), H.log(/Sunken|Island|Giant|pay/i, 8)]);
  }
  // ── copy: exile from a graveyard and copy it ──
  { const H = fresh(); toGy(H, d, 'Lightning Bolt'); H.cast(a + ':Psionic Ritual', { aim: H.find(d + ':Lightning Bolt', ['graveyard']), pool: ['U', 'U', 'U', 'U', 'U', 'U'] });
    check('Psionic Ritual: exiles ' + d + "'s Lightning Bolt from its graveyard, the copy is cast (3 damage dealt somewhere) and Psionic Ritual is exiled", H.G(d).you.exile.some(o => o.def.name === 'Lightning Bolt') && /Lightning Bolt/.test(H.log(null, 40).join('|')) && H.G(a).you.exile.some(o => o.def.name === 'Psionic Ritual'), [H.life(), H.log(/Bolt|Psionic|copy|cast/i, 10)]); }
  // ── copy on an attack: exile from a graveyard, copy, cast the copy ──
  { const H = fresh(); H.put(a + ':Renegade Bull'); toGy(H, a, 'Lightning Bolt'); toGy(H, d, 'Shock');
    H.turn(a, { attack: [[a + ':Renegade Bull', d]] });
    check("Renegade Bull attacks: exiles Lightning Bolt from " + a + "'s own graveyard (\"your graveyard\": not " + d + "'s Shock) and casts a copy", H.G(a).you.exile.some(o => o.def.name === 'Lightning Bolt') && gy(H, d, 'Shock') && H.log(/cast Lightning Bolt without paying/, 30).length > 0, [H.life(), H.log(/Bull|Bolt|exile/i, 10)]); }
  { const H = fresh(); H.put(a + ':Narset, Enlightened Exile'); toGy(H, d, 'Divination'); toGy(H, d, 'Shock');
    H.turn(a, { attack: [[a + ':Narset, Enlightened Exile', d]] });
    check('Narset attacks (power 3): exiles ' + d + "'s Shock (mv 1) and casts a copy; Divination (mv 3, not less than 3) stays", H.G(d).you.exile.some(o => o.def.name === 'Shock') && gy(H, d, 'Divination') && H.log(/cast Shock without paying/, 30).length > 0, [H.z(d, 'graveyard'), H.log(/Narset|Shock|Divination|exile/i, 10)]); }
  { const H = fresh(); H.put(a + ':Narset, Enlightened Exile'); toGy(H, d, 'Divination');
    H.turn(a, { attack: [[a + ':Narset, Enlightened Exile', d]] });
    check('Narset: with only Divination (mv 3) in graveyards nothing is exiled', gy(H, d, 'Divination') && !H.G(d).you.exile.length, H.log(/Narset|Divination|exile/i, 10)); }
  { const H = fresh(); H.put(a + ':Tzaangor Shaman'); const pw = +H.pt(a + ':Tzaangor Shaman').split('/')[0];
    H.turn(a, { attack: [[a + ':Tzaangor Shaman', d]], main2: () => { H.cast(a + ':Hill Giant', { pool: ['R', 'R', 'R', 'R'], keepTurn: true }); H.cast(a + ':Lightning Bolt', { aim: 'player:' + d, pool: ['R'], keepTurn: true }); H.cast(a + ':Shock', { aim: 'player:' + d, pool: ['R'], keepTurn: true }); } });
    check('Tzaangor Shaman deals combat damage: the next instant or sorcery (Lightning Bolt, after a Hill Giant that is not one) is copied once, Shock after it is not (' + d + ' 40 - ' + pw + ' combat - 6 - 2)', H.G(d).you.life === 40 - pw - 8 && H.G(a).bf.filter(o => o.def.name === 'Hill Giant').length === 1, [H.life(), H.log(/Tzaangor|Bolt|Shock|copy|Giant/i, 12)]); }
  { const H = fresh(); H.t.active = H.G(a); const rt = H.put(a + ':Rimefire Torque'); rt.counters = Object.assign({}, rt.counters || {}, { charge: 3 });
    const r = H.activate(a + ':Rimefire Torque', 0, { keepTurn: true });
    H.cast(a + ':Lightning Bolt', { aim: 'player:' + d, pool: ['R'], keepTurn: true });
    check('Rimefire Torque (three charge counters removed): the next instant (Lightning Bolt at ' + d + ') is copied: 6 damage', !!r && H.G(d).you.life === 34 && ((rt.counters && rt.counters.charge) || 0) === 0, [r, H.life(), rt.counters, H.log(/Torque|Bolt|copy/i, 10)]); }
  // ── Psychic Trance ──
  { const H = fresh(); H.t.active = H.G(a); const ps = H.put(a + ':Prodigal Sorcerer'); H.put(a + ':Grizzly Bears');
    H.cast(a + ':Psychic Trance', { pool: ['U', 'U', 'U', 'U'], keepTurn: true });
    let used = false;
    H.resp[a] = (g, v) => { if (used || !v.top || v.top.g === g) return null; used = true; const rec = g.grantedAbilities(ps).find(x => /Counter target spell/.test(x.a.text || '')); const info = rec && g.activatable(ps, rec); return info ? { obj: ps, rec, info } : null; };
    H.cast(d + ':Lightning Bolt', { aim: 'player:' + a, pool: ['R'], keepTurn: true });
    const bears = onBf(H, a, 'Grizzly Bears');
    check('Psychic Trance: ' + a + "'s Wizard (Prodigal Sorcerer) taps to counter " + d + "'s Lightning Bolt; the non-Wizard Grizzly Bears has no such ability", used && gy(H, d, 'Lightning Bolt') && H.G(a).you.life === 40 && !H.G(a).grantedAbilities(bears).some(x => /Counter/.test(x.a.text || '')), [H.life(), H.log(/Trance|Sorcerer|Bolt|counter/i, 8)]); }
  // ── copy the next spell ──
  { const H = fresh(); H.t.active = H.G(a); H.put(a + ':Flamehold Grappler'); H.settle();
    H.cast(a + ':Lightning Bolt', { aim: 'player:' + d, pool: ['R'], keepTurn: true });
    check('Flamehold Grappler enters; the next spell (Lightning Bolt at ' + d + ') is copied: 6 damage', H.G(d).you.life === 34, [H.life(), H.log(/Grappler|Bolt|copy/i, 10)]);
    H.cast(a + ':Shock', { aim: 'player:' + d, pool: ['R'], keepTurn: true });
    check('… once only: Shock after it is not copied (2 more)', H.G(d).you.life === 32, [H.life()]); }
}
// ── the person's seat: asked whether to discard / exile instead ──
console.log('person');
for (const yes of [true, false]) {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); H.put('op:Reality Smasher'); H.put('me:Opt', 'hand'); const sm = onBf(H, 'op', 'Reality Smasher');
  H.ans.unless_act = yes; H.aimObj = sm;
  H.cast('me:Disfigure', { aim: sm, pool: ['B'] });
  check('Reality Smasher: the person is asked (' + (yes ? 'discards Opt: Disfigure resolves' : 'declines: Disfigure is countered') + ')', H.asked.some(q => /^unless_act:/.test(q)) && (yes ? gy(H, 'me', 'Opt') && H.pt('op:Reality Smasher') === '3/3' : !gy(H, 'me', 'Opt') && H.pt('op:Reality Smasher') === '5/5'), [H.asked.slice(-4), H.pt('op:Reality Smasher')]);
}
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
