#!/usr/bin/env node
'use strict';
// Part table test (P31j, D14): triggers that work from their own card's graveyard because their intervening if says so
// ("if this card is in your graveyard", read/branch.js k 'self_in_gy'). engine2/sim/cards.js marks every such trigger rec.gy,
// whatever its event (upkeep, dies, counters put) or effect, so Game keeps the card as a trigger source there; rec.gy also
// keeps it from firing on the battlefield or in hand (603.4: the if is checked on trigger and on resolution). "Return it" in
// such a trigger is this card (read/reanimate.js form 'self'). Person's seat chooses to pay or not; an AI seat; WHO on 3 seats.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');

const fx = require('./fixtures/parts/trigger_gy-cards.json').cards;
let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin', 'Llanowar Elves'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', 'Lightning Bolt', ...EXTRA, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
function stubD(answer, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q.what + ': ' + (q.text || '')); return !!answer; },
    askNumber: q => q.dflt || q.min, pickOne: q => q.dflt || 0, ask: (q, map) => map(q.default), choose: q => [].concat(q.dflt || []),
    chooseStack: () => null, priority: () => null,
  };
}
function pod(n, person) {
  const asked = [];
  const seats = Array.from({ length: n }, (_, i) => ({ deck: sim.loadDeck(deckOf(fx.map(c => c.name).filter(x => !BASICS.includes(x)))), name: 'P' + (i + 1),
    pilot: i === 0 && person != null ? makeHumanPilot(stubD(person, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command', 'exile', 'battlefield'].map(z => G.you[z].find(x => x.def.name === name && x.zone !== 'battlefield')).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const to = (G, name, zone) => { const ob = take(G, name); G.move(ob, zone); if (zone === 'battlefield') { ob.sick = false; ob.tapped = false; } G.flush(); return ob; };
  return { t, g: t.games[0], o: t.games[1], o2: t.games[2], to, asked };
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } for (const x of t.games) x.flush(); };
let tk = 3;
function upkeep(P, G) { P.t.active = G; tk++; for (const x of P.t.games) x.turnKey = 'y' + tk; G.turnSeq = (G.turnSeq || 0) + 1; G.phase = 'upkeep'; G.emit('upkeep'); settle(P.t); }
const lands = (P, G, names) => names.forEach(n => P.to(G, n, 'battlefield'));

console.log('== the reading: every self_in_gy trigger is a graveyard trigger');
{
  const U = sim.loadDeck(deckOf(fx.map(c => c.name).filter(x => !BASICS.includes(x)))).unique;
  for (const n of ['Master of Death', 'Pyre Zombie', 'Genesis', 'Bridge from Below', 'Moss-Pit Skeleton']) {
    const d = U.find(x => x.name === n); const gyT = (d.triggers || []).filter(r => r.gy);
    check(`${n}: graveyard trigger marked (rec.gy, def.hasGyTrigger)`, d.hasGyTrigger && gyT.length >= 1, (d.triggers || []).map(r => [r.a.trigger.event, !!r.gy]));
  }
  const pz = U.find(x => x.name === 'Pyre Zombie').triggers.find(r => r.gy).a.effects.find(e => e.op === 'return_from_gy');
  check('Pyre Zombie: "return it" is this card (form self)', pz && pz.rd.form === 'self', pz && pz.rd);
}

console.log('== Master of Death (upkeep, pay 1 life): the person chooses');
for (const yes of [true, false]) {
  const P = pod(2, yes); const md = P.to(P.g, 'Master of Death', 'graveyard'); const life = P.g.you.life;
  upkeep(P, P.g);
  check(`person ${yes ? 'pays' : 'declines'}: Master of Death ${yes ? 'returns to hand' : 'stays in the graveyard'}`, md.zone === (yes ? 'hand' : 'graveyard'), md.zone);
  check(`person ${yes ? 'pays' : 'declines'}: life ${yes ? '-1' : 'unchanged'}`, P.g.you.life === life - (yes ? 1 : 0), [life, P.g.you.life]);
  check('the person was asked', P.asked.some(q => /Master of Death/.test(q)), P.asked);
}
{
  const P = pod(2, true); const md = P.to(P.g, 'Master of Death', 'battlefield'); const life = P.g.you.life;
  upkeep(P, P.g);
  check('Master of Death on the battlefield: nothing at upkeep (not asked, no life paid)', md.zone === 'battlefield' && P.g.you.life === life && !P.asked.some(q => /pay 1 life/.test(q)), [md.zone, P.asked]);
  const P2 = pod(2, true); const mh = P2.to(P2.g, 'Master of Death', 'hand');
  upkeep(P2, P2.g);
  check('Master of Death in hand: nothing at upkeep', mh.zone === 'hand' && !P2.asked.some(q => /pay 1 life/.test(q)), P2.asked);
}
console.log('== WHO (3 seats): only its owner\'s upkeep, only its owner pays');
{
  const P = pod(3, true); const md = P.to(P.o, 'Master of Death', 'graveyard'); const L = P.t.games.map(x => x.you.life);
  upkeep(P, P.g);
  check('my upkeep: the opponent\'s Master of Death does nothing', md.zone === 'graveyard' && P.t.games.every((x, i) => x.you.life === L[i]), P.t.games.map(x => x.you.life));
  upkeep(P, P.o);
  check('its owner\'s upkeep: it returns to its owner\'s hand', md.zone === 'hand' && P.o.you.hand.includes(md), md.zone);
  check('its owner paid 1 life, the other seats nothing', P.o.you.life === L[1] - 1 && P.g.you.life === L[0] && P.o2.you.life === L[2], P.t.games.map(x => x.you.life));
}
console.log('== Pyre Zombie (AI seat, pay {1}{B}{B}) / Genesis (pay {2}{G}, target creature card)');
{
  const P = pod(2); const pz = P.to(P.o, 'Pyre Zombie', 'graveyard'); lands(P, P.o, ['Swamp', 'Swamp', 'Swamp']);
  upkeep(P, P.o);
  check('Pyre Zombie: the AI pays and it returns to hand', pz.zone === 'hand' && P.o.you.battlefield.filter(x => x.def.name === 'Swamp' && x.tapped).length === 3, [pz.zone, P.o.you.battlefield.filter(x => x.tapped).map(x => x.def.name)]);
  const P2 = pod(2); const pz2 = P2.to(P2.o, 'Pyre Zombie', 'graveyard');
  upkeep(P2, P2.o);
  check('Pyre Zombie with no mana: stays in the graveyard', pz2.zone === 'graveyard', pz2.zone);
  const P3 = pod(2, true); const pb = P3.to(P3.g, 'Pyre Zombie', 'battlefield'); lands(P3, P3.g, ['Swamp', 'Swamp', 'Swamp']);
  upkeep(P3, P3.g);
  check('Pyre Zombie on the battlefield: nothing', pb.zone === 'battlefield' && !P3.asked.some(q => /Pyre Zombie/.test(q)), P3.asked);
}
{
  const P = pod(2, true); const ge = P.to(P.g, 'Genesis', 'graveyard'); const hg = P.to(P.g, 'Hill Giant', 'graveyard'); lands(P, P.g, ['Forest', 'Forest', 'Forest']);
  upkeep(P, P.g);
  check('Genesis: the person pays, Hill Giant returns to hand, Genesis stays in the graveyard', hg.zone === 'hand' && ge.zone === 'graveyard', [hg.zone, ge.zone]);
  const P2 = pod(2, true); const gb = P2.to(P2.g, 'Genesis', 'battlefield'); const hg2 = P2.to(P2.g, 'Hill Giant', 'graveyard'); lands(P2, P2.g, ['Forest', 'Forest', 'Forest']);
  upkeep(P2, P2.g);
  check('Genesis on the battlefield: nothing', hg2.zone === 'graveyard' && gb.zone === 'battlefield', [hg2.zone]);
}
console.log('== Bridge from Below (a creature put into a graveyard) / Moss-Pit Skeleton (counters put)');
{
  const P = pod(2); P.to(P.g, 'Bridge from Below', 'graveyard'); const hg = P.to(P.g, 'Hill Giant', 'battlefield');
  P.g.move(hg, 'graveyard'); settle(P.t);
  const z = P.g.you.battlefield.filter(x => /Zombie/.test(x.def.name));
  check('Bridge from Below in the graveyard: my Hill Giant dies, one Zombie for me', z.length === 1, P.g.you.battlefield.map(x => x.def.name));
  const P2 = pod(2); P2.to(P2.g, 'Bridge from Below', 'hand'); const hg2 = P2.to(P2.g, 'Hill Giant', 'battlefield');
  P2.g.move(hg2, 'graveyard'); settle(P2.t);
  check('Bridge from Below in hand: no Zombie', !P2.g.you.battlefield.some(x => /Zombie/.test(x.def.name)), P2.g.you.battlefield.map(x => x.def.name));
  const P3 = pod(2); const br = P3.to(P3.g, 'Bridge from Below', 'graveyard'); const og = P3.to(P3.o, 'Hill Giant', 'battlefield');
  P3.o.move(og, 'graveyard'); settle(P3.t);
  check('Bridge from Below: an opponent\'s creature dies, Bridge is exiled', br.zone === 'exile', br.zone);
}
{
  const P = pod(2, true); const ms = P.to(P.g, 'Moss-Pit Skeleton', 'graveyard'); const hg = P.to(P.g, 'Hill Giant', 'battlefield');
  P.g.addCounter(hg, '+1/+1', 1); settle(P.t);
  check('Moss-Pit Skeleton: a +1/+1 counter on my creature, the person puts it on top of the library', ms.zone === 'library' && P.g.you.library[0] === ms, [ms.zone, P.g.you.library.indexOf(ms)]);
  const P2 = pod(2, true); const mb = P2.to(P2.g, 'Moss-Pit Skeleton', 'battlefield'); const hg2 = P2.to(P2.g, 'Hill Giant', 'battlefield');
  P2.g.addCounter(hg2, '+1/+1', 1); settle(P2.t);
  check('Moss-Pit Skeleton on the battlefield: nothing', mb.zone === 'battlefield', mb.zone);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
