#!/usr/bin/env node
'use strict';
// Part test T218 (top-10000 cards, the mixed shard), each a general rule:
//  - read/modal.js readChoice: an "A or B" choice filed as modes, chosen as it resolves (608.2d):
//    "<cost>: Choose hexproof or indestructible. Creatures you control gain that ability" (the cost prefix of an activated
//    ability no longer hides the choice: Linvala, Shield of Sea Gate); "target creature loses <kw> or <kw> until end of turn"
//    (Urborg: one target, the lost ability chosen on resolution); "Choose <type> or <type>. ... the chosen type" (Winding Way).
//  - read/modal.js: "The owner of target nonland permanent puts it on their choice of the top or bottom of their library"
//    filed as two tucks: one tuck, its owner chooses (Moonsnare Prototype's channel).
//  - read/choose.js 'spared_may' + filter.js "not chosen this way": "You may choose a creature. ~ deals 3 damage to each creature
//    not chosen this way" (Thunderwave; pilot.chooseSparedAny, the person asked). 'deck': Rasaad's cut Background reminder.
//  - read/remove_counter.js 'own_one' ("remove a counter from a creature or planeswalker you control": one chosen, any kind;
//    Sanctuary Warden) and 'own_n' ("a +1/+1 counter from each of two creatures you control": exactly two or none; Dyadrine).
//  - read/activated.js: number words to fifty in a counter cost (Fire Nation Turret); a name's short form in an exile cost
//    ("Exile Balthor"). filter.js: "has a +1/+1 counter on it" with "that" dropped (Slurrk).
//  - read/trigger_leave.js: "<creature> enchanted player controls" (Curse of Clinging Webs), "owned by another player"
//    (Kothophed), "When you cast this spell and when this creature dies" (Eldrazi Repurposer).
//  - effects.js remove_counter: a target keeps its read qualifier ("target nonland permanent", Thrull Parasite: a land was taken).
//  - read/restriction.js byToughnessGt + Game#combatPower: "Each creature you control with toughness greater than its power
//    assigns combat damage equal to its toughness" (Ancient Lumberknot; read/damage.js form 'by').
//  - read/trigger_attack.js: "When this enchantment enters and whenever an Army you control attacks" (March from the Black
//    Gate); a name with "and" in it ("Whenever Aang and Katara enter or attack"). The Tarrasque's fight row: the lock's
//    target detector reads "defending player controls" as a controller word.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t218-cards.json')).cards;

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

// -- Linvala, Shield of Sea Gate: "Sacrifice Linvala: Choose hexproof or indestructible. Creatures you control gain that ability until end of turn." --
for (const [k, kw] of [[0, 'hexproof'], [1, 'indestructible']]) row(`Linvala: sacrificed, ${kw} chosen: a's creatures gain it, d's do not`, (H, a, d, e, L) => {
  H.put(a + ':Linvala, Shield of Sea Gate'); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  H.G(a).pilot.chooseModes = () => [k];
  const rec = H.def('Linvala, Shield of Sea Gate').activated.findIndex(r => /Sacrifice/.test(r.text || (r.a && r.a.text) || ''));
  check(L + ': activated', H.activate(a + ':Linvala, Shield of Sea Gate', rec < 0 ? 0 : rec) === true);
  check(L + ': Linvala in the graveyard', H.z(a, 'graveyard').includes('Linvala, Shield of Sea Gate'), H.z(a, 'graveyard'));
  check(L + `: a's Hill Giant has ${kw}`, H.kws(a + ':Hill Giant').includes(kw), H.kws(a + ':Hill Giant'));
  check(L + ': and not the other one', !H.kws(a + ':Hill Giant').includes(k ? 'hexproof' : 'indestructible'));
  check(L + `: d's Hill Giant does not`, !H.kws(d + ':Hill Giant').includes(kw), H.kws(d + ':Hill Giant'));
  noGap(H, L);
});

// -- Urborg: "{T}: Target creature loses first strike or swampwalk until end of turn." --
row('Urborg: d\'s first striker targeted, first strike chosen: it loses first strike; e\'s keeps it', (H, a, d, e, L) => {
  H.put(a + ':Urborg'); const yk = H.put(d + ':Youthful Knight'); H.put(e + ':Youthful Knight');
  H.G(a).pilot.chooseModes = () => [0];
  const rec = H.def('Urborg').activated.findIndex(r => /loses/.test(r.text || ''));
  check(L + ': activated', H.activate(a + ':Urborg', rec < 0 ? 0 : rec, { aim: yk }) === true);
  check(L + ': d\'s Knight lost first strike', !H.kws(d + ':Youthful Knight').includes('first strike'), H.kws(d + ':Youthful Knight'));
  check(L + ': e\'s Knight kept it', H.kws(e + ':Youthful Knight').includes('first strike'), H.kws(e + ':Youthful Knight'));
  noGap(H, L);
});
row('Urborg: swampwalk chosen: the first striker keeps first strike', (H, a, d, e, L) => {
  H.put(a + ':Urborg'); const yk = H.put(d + ':Youthful Knight');
  H.G(a).pilot.chooseModes = () => [1];
  const rec = H.def('Urborg').activated.findIndex(r => /loses/.test(r.text || ''));
  check(L + ': activated', H.activate(a + ':Urborg', rec < 0 ? 0 : rec, { aim: yk }) === true);
  check(L + ': d\'s Knight still has first strike', H.kws(d + ':Youthful Knight').includes('first strike'), H.kws(d + ':Youthful Knight'));
  noGap(H, L);
});

// -- Moonsnare Prototype: "Channel — {4}{U}, Discard this card: The owner of target nonland permanent puts it on their choice of the top or bottom of their library." --
for (const top of [true, false]) row(`Moonsnare Prototype channel: d's permanent; its owner d chooses ${top ? 'top' : 'bottom'}`, (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant'); const g = H.G(a), o = H.find(a + ':Moonsnare Prototype'); g.move(o, 'hand');
  let asked = null; H.G(d).pilot.tuckOnTop = (gg) => { asked = gg; return top; };
  H.G(a).pilot.tuckOnTop = () => { asked = 'a'; return !top; };
  H.aim(g, hg); const rec = o.def.handAbilities[0], was = H.t.active; H.t.active = g;
  for (const m of ['U', 'U', 'U', 'U', 'U']) g.you.pool.push(m);
  const info = g.handActivatable(o, rec); check(L + ': activatable from the hand', !!info);
  if (info) g.activateFromHand(o, rec, info); g.you.pool.length = 0; H.settle(); H.t.active = was;
  check(L + ': Moonsnare discarded', H.z(a, 'graveyard').includes('Moonsnare Prototype'), H.z(a, 'graveyard'));
  check(L + ': d was the one asked', asked === H.G(d), asked && asked.name);
  const Lb = H.G(d).you.library;
  check(L + `: Hill Giant on the ${top ? 'top' : 'bottom'} of d's library`, (top ? Lb[0] : Lb[Lb.length - 1]) === hg, Lb.indexOf(hg));
  check(L + ': not in a\'s library', !H.G(a).you.library.includes(hg));
  noGap(H, L);
});

// -- Winding Way: "Choose creature or land. Reveal the top four cards of your library. Put all cards of the chosen type revealed this way into your hand and the rest into your graveyard." --
for (const [k, want] of [[0, ['Hill Giant', 'Youthful Knight']], [1, ['Forest', 'Island']]]) row(`Winding Way: ${k ? 'land' : 'creature'} chosen`, (H, a, d, e, L) => {
  onTop(H, a, ['Hill Giant', 'Forest', 'Youthful Knight', 'Island']);
  if (!H.find(a + ':Winding Way', ['hand'])) H.put(a + ':Winding Way', 'hand');
  const hand0 = H.z(a, 'hand').length; H.G(a).pilot.chooseModes = () => [k];
  H.cast(a + ':Winding Way');
  const hand = H.z(a, 'hand'), gy = H.z(a, 'graveyard');
  check(L + ': the two of the chosen type to hand', want.every(x => hand.includes(x)) && hand.length === hand0 + 1, hand);
  const rest = ['Hill Giant', 'Forest', 'Youthful Knight', 'Island'].filter(x => !want.includes(x));
  check(L + ': the other two to the graveyard', rest.every(x => gy.includes(x)), gy);
  check(L + ': d\'s library untouched', H.G(d).you.library.length === H.G(e).you.library.length);
  noGap(H, L);
});

// -- Thunderwave: "Roll a d20. 1-9 | 3 damage to each creature. 10-19 | You may choose a creature. Thunderwave deals 3 damage to each creature not chosen this way. 20 | ..." --
const rig = (H, s, r) => { const g = H.G(s), q = [r], r0 = g.rng; g.rng = () => (q.length ? q.shift() : r0()); };
row('Thunderwave rolls 11: a\'s chosen Hill Giant survives; every other creature is dealt 3', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Youthful Knight'); H.put(d + ':Hill Giant'); H.put(e + ':Youthful Knight');
  let cands = null; H.G(a).pilot.chooseSparedAny = (g, c) => { cands = c; return c.find(o => o.def.name === 'Hill Giant' && (o.home || g) === H.G(a)); };
  rig(H, a, 0.5); H.cast(a + ':Thunderwave');
  check(L + ': a chose among every creature (4)', cands && cands.length === 4, cands && cands.length);
  check(L + ': a\'s Hill Giant survives, undamaged', n(H, a, /Hill Giant/) === 1 && !(H.ref(a + ':Hill Giant').o.damage), H.bf(a));
  check(L + ': a\'s Knight, d\'s Giant, e\'s Knight die', n(H, a, /Knight/) + n(H, d, /Giant/) + n(H, e, /Knight/) === 0, [H.bf(a), H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Thunderwave rolls 11, no creature chosen: all are dealt 3; rolls 1: all are dealt 3 and nobody is asked', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  H.G(a).pilot.chooseSparedAny = () => null;
  rig(H, a, 0.5); H.cast(a + ':Thunderwave');
  check(L + ': both Giants die', n(H, a, /Giant/) + n(H, d, /Giant/) === 0, [H.bf(a), H.bf(d)]);
  noGap(H, L);
  H.put(a + ':Youthful Knight'); let asked = false; H.G(a).pilot.chooseSparedAny = () => { asked = true; return null; };
  H.G(a).move(H.find(a + ':Thunderwave', ['graveyard']), 'hand'); rig(H, a, 0); H.cast(a + ':Thunderwave');
  check(L + ': roll 1: the Knight dies, no choice asked', n(H, a, /Knight/) === 0 && !asked, H.bf(a));
});
{ const L = 'Thunderwave rolls 11 on the person\'s seat: asked to choose (may choose none), the choice spared';
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
    H.put('me:Youthful Knight'); H.put('op:Hill Giant'); H.ans.keep = 'Youthful Knight';
    rig(H, 'me', 0.5); H.cast('me:Thunderwave');
    check(L + ': asked', H.asked.some(q => /^keep: .*may choose a creature/.test(q)), H.asked);
    check(L + ': my Knight survives, op\'s Giant dies', n(H, 'me', /Knight/) === 1 && n(H, 'op', /Giant/) === 0, [H.bf('me'), H.bf('op')]);
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); } }

// -- Rasaad yn Bashir: "Choose a Background" (702.124k, deck building; the data cuts its reminder): nothing to do in play --
row('Rasaad yn Bashir: the Background reminder is read as deck building, no gap', (H, a, d, e, L) => {
  H.cast(a + ':Rasaad yn Bashir');
  check(L + ': on the battlefield', n(H, a, /Rasaad/) === 1, H.bf(a));
  const ch = H.def('Rasaad yn Bashir').abilities.flatMap(x => x.effects || []).filter(x => x.op === 'choose');
  check(L + ': the choose step is read as deck building', ch.length === 1 && ch[0].rd && ch[0].rd.form === 'deck', ch.map(x => x.rd));
  noGap(H, L);
});

// -- Sanctuary Warden: enters with two shield counters; "Whenever this creature enters or attacks, you may remove a counter from a creature or planeswalker you control. If you do, draw a card and create a 1/1 Citizen." --
for (const yes of [true, false]) row(`Sanctuary Warden enters, ${yes ? 'removes' : 'declines'}`, (H, a, d, e, L) => {
  H.G(a).pilot.chooseMay = () => yes; H.put(a + ':Sanctuary Warden', 'hand');
  const lib0 = H.G(a).you.library.length; H.cast(a + ':Sanctuary Warden');
  check(L + `: Warden has ${yes ? 1 : 2} shield counter(s)`, H.ctr(a + ':Sanctuary Warden', 'shield') === (yes ? 1 : 2), H.ctr(a + ':Sanctuary Warden', 'shield'));
  check(L + `: ${yes ? 'one card drawn' : 'no card drawn'}`, H.G(a).you.library.length === lib0 - (yes ? 1 : 0));
  check(L + `: ${yes ? 'a Citizen for a' : 'no Citizen'}`, n(H, a, /Citizen/) === (yes ? 1 : 0), H.bf(a));
  check(L + ': none for d or e', n(H, d, /Citizen/) + n(H, e, /Citizen/) === 0);
  noGap(H, L);
});
row('Sanctuary Warden: a counter of d\'s creature is never taken', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant'); H.G(d).addCounter(hg, '+1/+1', 1);
  const w = H.put(a + ':Sanctuary Warden'); for (const k of Object.keys(w.counters || {})) w.counters[k] = 0;
  H.G(a).pilot.chooseMay = () => true; H.G(a).move(w, 'hand'); H.G(a).move(w, 'battlefield'); H.settle();
  check(L + ': d\'s Hill Giant keeps its counter', H.ctr(d + ':Hill Giant') === 1);
  noGap(H, L);
});

// -- Dyadrine: "Whenever you attack, you may remove a +1/+1 counter from each of two creatures you control. If you do, draw a card and create a 2/2 Robot." --
for (const [two, yes] of [[true, true], [true, false], [false, true]]) row(`Dyadrine: ${two ? 'two' : 'one'} creature(s) with a counter, ${yes ? 'yes' : 'no'}`, (H, a, d, e, L) => {
  H.cast(a + ':Dyadrine, Synthesis Amalgam', { x: 0 }); const dy = H.ref(a + ':Dyadrine, Synthesis Amalgam').o, hg = H.put(a + ':Hill Giant'); dy.sick = false;
  dy.counters = {}; H.G(a).addCounter(dy, '+1/+1', 2); if (two) H.G(a).addCounter(hg, '+1/+1', 1);
  H.G(a).pilot.chooseMay = () => yes;
  const lib0 = H.G(a).you.library.length;
  H.turn(a, { attack: [[a + ':Hill Giant', d]] });
  const did = two && yes;
  check(L + `: counters ${did ? 'removed (1 and 0 left)' : 'kept'}`, H.ctr(a + ':Dyadrine, Synthesis Amalgam') === (did ? 1 : 2) && H.ctr(a + ':Hill Giant') === (did ? 0 : two ? 1 : 0), [H.ctr(a + ':Dyadrine, Synthesis Amalgam'), H.ctr(a + ':Hill Giant')]);
  check(L + `: ${did ? 'a Robot' : 'no Robot'}`, n(H, a, /Robot/) === (did ? 1 : 0), H.bf(a));
  check(L + `: draws ${did ? 2 : 1} in the turn (draw step${did ? ' + Dyadrine' : ''})`, lib0 - H.G(a).you.library.length === (did ? 2 : 1), lib0 - H.G(a).you.library.length);
  noGap(H, L);
});

// -- Fire Nation Turret: "Remove fifty charge counters from this artifact: It deals 50 damage to any target." --
for (const k of [50, 49]) row(`Fire Nation Turret with ${k} charge counters`, (H, a, d, e, L) => {
  const t = H.put(a + ':Fire Nation Turret'); t.counters = { charge: k }; const hg = H.put(d + ':Hill Giant');
  const rec = t.def.activated.findIndex(r => /fifty/i.test((r.a || r).text || ''));
  const r = H.activate(a + ':Fire Nation Turret', rec, { aim: hg });
  if (k === 50) {
    check(L + ': activated', r === true);
    check(L + ': all fifty removed', (t.counters.charge || 0) === 0, t.counters);
    check(L + ': d\'s Hill Giant dealt 50 and dies', n(H, d, /Hill Giant/) === 0, H.bf(d));
  } else check(L + ': cannot be activated', r === null && t.counters.charge === 49);
  noGap(H, L);
});

// -- Balthor the Defiled: "{B}{B}{B}, Exile Balthor: Each player returns all black and all red creature cards from their graveyard to the battlefield." --
row('Balthor the Defiled: exiled as the cost; red creature cards of every player return, others stay', (H, a, d, e, L) => {
  H.put(a + ':Balthor the Defiled'); H.put(a + ':Goblin Piker', 'graveyard'); H.put(d + ':Hill Giant', 'graveyard'); H.put(e + ':Wall of Omens', 'graveyard'); H.put(d + ':Lightning Bolt', 'graveyard');
  const r = H.activate(a + ':Balthor the Defiled', 0, { pool: ['B', 'B', 'B'] });
  check(L + ': activated', r === true);
  check(L + ': Balthor in exile', H.z(a, 'exile').includes('Balthor the Defiled'), H.z(a, 'exile'));
  check(L + ': a\'s Piker and d\'s Giant return', n(H, a, /Goblin Piker/) === 1 && n(H, d, /Hill Giant/) === 1, [H.bf(a), H.bf(d)]);
  check(L + ': e\'s white Wall and d\'s Bolt stay', H.z(e, 'graveyard').includes('Wall of Omens') && H.z(d, 'graveyard').includes('Lightning Bolt'));
  noGap(H, L);
});

// -- Slurrk: "Whenever Slurrk or another creature you control dies, if it had a +1/+1 counter on it, put a +1/+1 counter on each creature you control that has a +1/+1 counter on it." --
row('Slurrk: a creature with a counter dies: each of a\'s creatures with a counter gets one; others do not', (H, a, d, e, L) => {
  const sl = H.put(a + ':Slurrk, All-Ingesting'); sl.counters = { '+1/+1': 5 }; const hg = H.put(a + ':Hill Giant'), gp = H.put(a + ':Goblin Piker'), w = H.put(a + ':Wall of Omens'), dg = H.put(d + ':Hill Giant');
  H.G(a).addCounter(hg, '+1/+1', 1); H.G(a).addCounter(gp, '+1/+1', 1); H.G(d).addCounter(dg, '+1/+1', 1);
  H.G(a).destroy(gp); H.settle();
  check(L + ': Slurrk 6, Hill Giant 2', H.ctr(a + ':Slurrk, All-Ingesting') === 6 && H.ctr(a + ':Hill Giant') === 2, [H.ctr(a + ':Slurrk, All-Ingesting'), H.ctr(a + ':Hill Giant')]);
  check(L + ': Wall (no counter) none, d\'s Giant still 1', H.ctr(a + ':Wall of Omens') === 0 && H.ctr(d + ':Hill Giant') === 1);
  H.G(a).destroy(w); H.settle();
  check(L + ': a creature without a counter dies: nothing', H.ctr(a + ':Hill Giant') === 2);
  noGap(H, L);
});

// -- Curse of Clinging Webs: "Whenever a nontoken creature enchanted player controls dies, exile it and you create a 1/2 Spider with reach." --
row('Curse of Clinging Webs on d: d\'s creature dies: exiled, a gets a Spider; e\'s and a\'s do not count', (H, a, d, e, L) => {
  H.cast(a + ':Curse of Clinging Webs', { aim: 'player:' + d });
  const cu = H.ref(a + ':Curse of Clinging Webs').o;
  check(L + ': the Curse enchants d', cu && cu.enchantsPlayer === H.G(d), cu && cu.enchantsPlayer && cu.enchantsPlayer.name);
  const dg = H.put(d + ':Hill Giant'), eg = H.put(e + ':Hill Giant'), ag = H.put(a + ':Goblin Piker');
  H.G(e).destroy(eg); H.G(a).destroy(ag); H.settle();
  check(L + ': no Spider yet', n(H, a, /Spider/) === 0, H.bf(a));
  H.G(d).destroy(dg); H.settle();
  check(L + ': d\'s Giant exiled', H.z(d, 'exile').includes('Hill Giant') && !H.z(d, 'graveyard').includes('Hill Giant'), [H.z(d, 'exile'), H.z(d, 'graveyard'), H.z(a, 'exile'), H.log(/Curse|exile/, 8)]);
  check(L + ': one Spider for a, none for d', n(H, a, /Spider/) === 1 && n(H, d, /Spider/) === 0, H.bf(a));
  noGap(H, L);
});

// -- Kothophed, Soul Hoarder: "Whenever a permanent owned by another player is put into a graveyard from the battlefield, you draw a card and you lose 1 life." --
row('Kothophed: d\'s permanent to the graveyard: a draws and loses 1; a\'s own does nothing', (H, a, d, e, L) => {
  H.put(a + ':Kothophed, Soul Hoarder'); const dg = H.put(d + ':Hill Giant'), ag = H.put(a + ':Goblin Piker');
  const g = H.G(a), lib0 = g.you.library.length, l0 = g.you.life;
  H.G(a).destroy(ag); H.settle();
  check(L + ': own creature: nothing', g.you.library.length === lib0 && g.you.life === l0);
  H.G(d).destroy(dg); H.settle();
  check(L + ': d\'s: a draws one, loses 1', g.you.library.length === lib0 - 1 && g.you.life === l0 - 1, [lib0 - g.you.library.length, l0 - g.you.life]);
  check(L + ': d did not draw or lose', H.G(d).you.life === 40 || H.G(d).you.life === H.G(e).you.life);
  noGap(H, L);
});

// -- Eldrazi Repurposer: "When you cast this spell and when this creature dies, create a 0/1 Eldrazi Spawn." --
row('Eldrazi Repurposer: a Spawn on cast and another when it dies', (H, a, d, e, L) => {
  H.cast(a + ':Eldrazi Repurposer');
  check(L + ': one Spawn after the cast', n(H, a, /Spawn/) === 1, H.bf(a));
  H.G(a).destroy(H.ref(a + ':Eldrazi Repurposer').o); H.settle();
  check(L + ': two Spawns after it dies', n(H, a, /Spawn/) === 2, H.bf(a));
  check(L + ': none for d', n(H, d, /Spawn/) === 0);
  noGap(H, L);
});

// -- Thrull Parasite: "{T}, Pay 2 life: Remove a counter from target nonland permanent." --
row('Thrull Parasite: a land with a counter is never the target', (H, a, d, e, L) => {
  H.put(a + ':Thrull Parasite'); const f = H.put(d + ':Forest'); f.counters = { charge: 1 }; const dg = H.put(d + ':Hill Giant'); H.G(d).addCounter(dg, '+1/+1', 1);
  const r = H.activate(a + ':Thrull Parasite', 0);
  check(L + ': activated', r === true);
  check(L + ': the Forest keeps its counter', f.counters.charge === 1, f.counters);
  check(L + ': the Giant lost its counter', H.ctr(d + ':Hill Giant') === 0, H.ctr(d + ':Hill Giant'));
  check(L + ': a paid 2 life', H.G(a).you.life === 38, H.G(a).you.life);
  noGap(H, L);
});

// -- Ancient Lumberknot (1/4): "Each creature you control with toughness greater than its power assigns combat damage equal to its toughness rather than its power." --
row('Ancient Lumberknot: it deals 4 unblocked; a 2/1 deals 2', (H, a, d, e, L) => {
  H.put(a + ':Ancient Lumberknot'); H.put(a + ':Goblin Piker');
  const l0 = H.G(d).you.life;
  H.turn(a, { attack: [[a + ':Ancient Lumberknot', d], [a + ':Goblin Piker', d]] });
  check(L + ': d lost 6 (4 + 2)', l0 - H.G(d).you.life === 6, l0 - H.G(d).you.life);
  noGap(H, L);
});
row('Ancient Lumberknot is d\'s: a\'s attackers deal their power', (H, a, d, e, L) => {
  H.put(d + ':Ancient Lumberknot'); H.put(a + ':Goblin Piker');
  const l0 = H.G(e).you.life;
  H.turn(a, { attack: [[a + ':Goblin Piker', e]] });
  check(L + ': e lost 2', l0 - H.G(e).you.life === 2, l0 - H.G(e).you.life);
  noGap(H, L);
});

// -- The Tarrasque: "Whenever The Tarrasque attacks, it fights target creature defending player controls." --
row('The Tarrasque attacks d: fights d\'s creature, never e\'s', (H, a, d, e, L) => {
  H.put(a + ':The Tarrasque'); H.put(d + ':Hill Giant'); H.put(e + ':Hill Giant');
  H.turn(a, { attack: [[a + ':The Tarrasque', d]] });
  check(L + ': d\'s Giant died', n(H, d, /Hill Giant/) === 0, H.bf(d));
  check(L + ': e\'s Giant lives', n(H, e, /Hill Giant/) === 1, H.bf(e));
  noGap(H, L);
});

// -- March from the Black Gate: "When this enchantment enters and whenever an Army you control attacks, amass Orcs 1." --
row('March from the Black Gate: amass on entering, again when the Army attacks', (H, a, d, e, L) => {
  H.cast(a + ':March from the Black Gate');
  const army = H.G(a).bf.find(o => o.isToken && /Army/.test(o.def.name));
  check(L + ': an Army with one counter', !!army && (army.counters || {})['+1/+1'] === 1, H.bf(a));
  if (army) army.sick = false;
  H.turn(a, { attack: [[a + ':Orc Army', d]] });
  check(L + ': two counters after it attacks', army && (army.counters || {})['+1/+1'] === 2, army && army.counters);
  check(L + ': still one Army', H.G(a).bf.filter(o => /Army/.test(o.def.name)).length === 1);
  noGap(H, L);
});

// -- Aang and Katara: "Whenever Aang and Katara enter or attack, create X 1/1 Allies, where X is the number of tapped artifacts and/or creatures you control." --
row('Aang and Katara: none on entering (nothing tapped); on attacking, one per tapped creature of a (itself + a tapped Giant)', (H, a, d, e, L) => {
  H.cast(a + ':Aang and Katara');
  check(L + ': no Ally on entering', n(H, a, /^Ally/) === 0, H.bf(a));
  const ak = H.ref(a + ':Aang and Katara').o; ak.sick = false;
  const hg = H.put(a + ':Hill Giant'), dg = H.put(d + ':Hill Giant'); dg.tapped = true; H.G(d).dirty();
  H.turn(a, { main1: () => { hg.tapped = true; H.G(a).dirty(); }, attack: [[a + ':Aang and Katara', d]] });
  check(L + ': two Allies', n(H, a, /^Ally/) === 2, H.bf(a));
  noGap(H, L);
});

console.log(`sim-part-t218: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
