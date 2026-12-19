#!/usr/bin/env node
'use strict';
// Part test T188 (the unverified ranks 2501-5000 of the top 5000), each a general rule:
//  - read/cost.js scope 'target' ability: "Abilities your opponents activate that target a Merfolk you control cost {2} more to
//    activate" (602.2b, 601.2f): Game#abilityTargetTax; unpaid, the ability may not target what the tax names (Game#activate
//    obj.abTargetAvoid, filter.js matches); the AI pays only when nothing else is left, the person is asked (driver
//    activateIntent): Kopala, Warden of Waves.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t188-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const CAP = "Executioner's Capsule";
const act = (H, seat, name) => { const g = H.G(seat), ob = g.bf.find(o => o.def.name === name), rec = ob.def.activated[0]; return { g, ob, rec, info: g.activatable(ob, rec) }; };
const settle = H => { const t = H.G('me').table; t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };

// ── Kopala: an opponent's ability that targets a Merfolk of Kopala's controller costs {2} more ──
row('Kopala: only Merfolk to target, an opponent pays {2} more; another target, no tax and no Merfolk targeted', (H, a, d, e, L) => {
  H.put(a + ':Kopala, Warden of Waves'); const cm = H.put(a + ':Coral Merfolk');
  H.put(d + ':' + CAP); for (let i = 0; i < 4; i++) H.put(d + ':Swamp');
  const r1 = act(H, d, CAP);
  check(L + ': d\'s Capsule costs {1}{B} + {2} with only Merfolk to destroy', r1.info && r1.info.cost.generic === 3 && r1.info.extra.abTax.paid, r1.info && r1.info.cost);
  H.put(e + ':' + CAP); for (let i = 0; i < 4; i++) H.put(e + ':Swamp');
  const r2 = act(H, e, CAP);
  check(L + ': e (another opponent) pays it too', r2.info && r2.info.cost.generic === 3);
  H.put(a + ':' + CAP); H.put(a + ':Swamp'); H.put(a + ':Swamp');
  const r3 = act(H, a, CAP);
  check(L + ': Kopala\'s controller pays no tax for its own ability', r3.info && r3.info.cost.generic === 1 && !(r3.info.extra && r3.info.extra.abTax), r3.info && r3.info.cost);
  // the tax paid: the Merfolk may be destroyed
  H.G('me').table.active = r1.g; r1.g.activate(r1.ob, r1.rec, r1.info); settle(H);
  check(L + ': a Merfolk of a\'s was destroyed', cm.zone !== 'battlefield' || H.G(a).bf.every(o => o.def.name !== 'Kopala, Warden of Waves'));
  check(L + ': d tapped four mana sources (the tax paid)', r1.g.bf.filter(o => o.def.name === 'Swamp' && o.tapped).length === 4);
  noGap(H, L);
});
row('Kopala: with a non-Merfolk target, the AI does not pay and does not target a Merfolk', (H, a, d, e, L) => {
  const kp = H.put(a + ':Kopala, Warden of Waves'), cm = H.put(a + ':Coral Merfolk'), hg = H.put(e + ':Hill Giant');
  H.put(d + ':' + CAP); for (let i = 0; i < 4; i++) H.put(d + ':Swamp');
  const r = act(H, d, CAP);
  check(L + ': costs {1}{B}, tax not paid', r.info && r.info.cost.generic === 1 && r.info.extra.abTax && !r.info.extra.abTax.paid, r.info && r.info.cost);
  H.G('me').table.active = r.g; r.g.activate(r.ob, r.rec, r.info); settle(H);
  check(L + ': the Hill Giant was destroyed, both Merfolk remain', hg.zone !== 'battlefield' && kp.zone === 'battlefield' && cm.zone === 'battlefield', [hg.zone, kp.zone, cm.zone]);
  check(L + ': the target filter is cleared after announcing', !r.ob.abTargetAvoid);
  noGap(H, L);
});
row('Kopala: spells an opponent casts that target a Merfolk cost {2} more; a\'s own do not', (H, a, d, e, L) => {
  H.put(a + ':Kopala, Warden of Waves'); H.put(a + ':Coral Merfolk');
  const g = H.G(d), us = H.find(d + ':Unsummon'); g.move(us, 'hand');
  const info = g.castable(us, 'hand');
  check(L + ': d must target a non-Merfolk unless paying in full (tax {2})', !!us.targetIf && us.targetIf.tax && us.targetIfCut.generic === 2, us.targetIfCut);
  const ga = H.G(a), ua = H.find(a + ':Unsummon'); ga.move(ua, 'hand'); ga.castable(ua, 'hand');
  check(L + ': a\'s Unsummon has no tax', !ua.targetIf);
  noGap(H, L);
});
person('Kopala: the person, not paying, is offered no Merfolk; paying, may pick one', (H, L) => {
  H.put('op:Kopala, Warden of Waves'); H.put('op:Coral Merfolk'); const hg = H.put('op2:Hill Giant');
  H.put('me:' + CAP); for (let i = 0; i < 4; i++) H.put('me:Swamp');
  const r = act(H, 'me', CAP);
  check(L + ': offered at {1}{B}, the tax a choice', r.info && r.info.cost.generic === 1 && r.info.extra.abTax.free && !r.info.extra.abTax.paid);
  H.G('me').table.active = r.g; H.asked.length = 0; r.g.activate(r.ob, r.rec, r.info); settle(H);
  check(L + ': no Merfolk is offered as a target (the Hill Giant is the one legal target)', !H.asked.some(s => /Coral Merfolk|Kopala/.test(s)), H.asked);
  check(L + ': Hill Giant destroyed', hg.zone !== 'battlefield');
  noGap(H, L);
});
person('Kopala: the person pays the tax and destroys the Merfolk', (H, L) => {
  H.put('op:Kopala, Warden of Waves'); const cm = H.put('op:Coral Merfolk'); H.put('op2:Hill Giant');
  H.put('me:' + CAP); for (let i = 0; i < 4; i++) H.put('me:Swamp');
  const r = act(H, 'me', CAP);
  // driver activateIntent on a yes: {2} more and abTax.paid
  r.info.cost.generic += r.info.extra.abTax.n; r.info.extra = Object.assign({}, r.info.extra, { abTax: Object.assign({}, r.info.extra.abTax, { paid: true }) });
  r.info.plan = r.g._planLinked(r.info.cost, r.g.sourcesFor({ abilityOf: r.ob, rec: r.rec }), { abilityOf: r.ob, rec: r.rec });
  H.aimObj = cm; H.asked.length = 0;
  H.G('me').table.active = r.g; r.g.activate(r.ob, r.rec, r.info); settle(H);
  const q = H.asked.find(s => /Coral Merfolk/.test(s)) || '';
  check(L + ': the Merfolk is offered', /Coral Merfolk/.test(q), H.asked);
  check(L + ': the Coral Merfolk was destroyed', cm.zone !== 'battlefield');
  check(L + ': four Swamps tapped', r.g.bf.filter(o => o.def.name === 'Swamp' && o.tapped).length === 4);
  noGap(H, L);
});

console.log(`sim-part-t188: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
