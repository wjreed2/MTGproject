#!/usr/bin/env node
'use strict';
// P51: the keywords devoid (702.114), changeling (702.73), crew N (702.122), echo (702.30) and cumulative upkeep (702.24),
// read once by engine2/sim/read/keyword.js into def.rdKw and run from those fields (cards.js finishDef / keywordTriggers,
// Game#crew). Real cards at a small table; no DB. CardIRs: scripts/fixtures/parts/p51-cards.json; table:
// scripts/fixtures/parts/keyword-p51.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const K = require('../engine2/sim/read/keyword');
const F = require('../engine2/sim/filter');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/p51-cards.json').cards;
const table = require('./fixtures/parts/keyword-p51.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const deckOf = names => ({ name: 'T', commander: 'Raging Goblin', cards: [...new Set(['Raging Goblin', ...names])].map(n => Object.assign({}, row(n), { qty: 1, commander: n === 'Raging Goblin' }))
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) });
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(x => x.name === name);

function stubD(answer, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q.what); const a = answer(q); return a == null ? !!q.dflt : !!a; },
    askNumber: q => { asked.push(q.what); return q.dflt; },
    ask: (q, map) => { asked.push(q.what); return map(q.default); },
    choose: q => { asked.push(q.what); const a = answer(q); if (a == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(a).includes(c.def ? c.def.name : c)); },
    chooseTargetPlayer: () => ({ self: true }),
    chooseStack: () => null,
    priority: () => null,
  };
}
function pod(mine, theirs, o) {
  const asked = [];
  const seats = [mine, theirs].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1),
    pilot: i === 0 && o && o.human ? makeHumanPilot(stubD(o.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  const [g, op] = t.games;
  if (o && o.human) g.isHuman = true;
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); ob.sick = false; h.flush(); return ob; };
  return { t, g, op, put, asked };
}
const resolveAll = t => { for (let i = 0; i < 3; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const upkeep = (t, g) => { t.active = g; g.turnSeq++; g.turnKey = 'y' + g.turnSeq; g._phase('upkeep'); g.emit('upkeep'); resolveAll(t); g.phase = 'main1'; };
const lands = (g, put, name, n) => { const out = []; for (let i = 0; i < n; i++) { const l = put(g, name); l.tapped = false; out.push(l); } return out; };

console.log('the reader: plain devoid / changeling, crew N, echo {cost}, cumulative upkeep {cost} or "pay N life"');
for (const r of table.devoid) { const d = defOf(r.card); check(`${r.card}: devoid read`, d.rdKw.devoid && !d.rdKw.devoid.unread, d.rdKw.devoid); }
for (const r of table.changeling) { const d = defOf(r.card); check(`${r.card}: changeling read`, d.rdKw.changeling && !d.rdKw.changeling.unread, d.rdKw.changeling); }
for (const r of table.crew) { const d = defOf(r.card); check(`${r.card}: crew ${r.n} read`, d.rdKw.crew && d.rdKw.crew.param === r.n && d.crew === r.n, d.rdKw.crew); }
// T54: the data's own spelled-out "Crew N (Tap any number of creatures …)" activated record goes (Game#crew runs the keyword)
for (const n of ['Thundersteel Colossus', 'Mighty Servant of Leuk-o']) { const d = defOf(n); check(`${n}: the data's own "Crew ${d.crew}" activated copy is dropped (no activated record, no words:activated)`, !(d.activated || []).some(r => /^crew\b/i.test(String(r.a.text || ''))), (d.activated || []).map(r => r.a.text)); }
for (const r of table.echo) { const d = defOf(r.card); check(`${r.card}: echo ${r.cost} read`, d.rdKw.echo && d.rdKw.echo.cost === r.cost, d.rdKw.echo); }
for (const r of table['cumulative upkeep']) { const d = defOf(r.card), v = d.rdKw['cumulative upkeep']; check(`${r.card}: cumulative upkeep ${r.cost || r.life + ' life'} read`, v && (r.cost ? v.cost === r.cost : v.life === r.life), v); }
for (const r of table.unread) { const d = defOf(r.card); check(`${r.card}: a ${r.keyword} payment that is not mana is unread (a tail)`, !!(d.rdKw[r.keyword] && d.rdKw[r.keyword].unread) && K.unreadOf(d).some(([k]) => k === r.keyword), d.rdKw[r.keyword]); }
{ const d = defOf('Luxurious Locomotive'); check('Luxurious Locomotive: "Crew 1. Activate only once each turn." is read as once', d.rdKw.crew.param === 1 && d.rdKw.crew.once === true, d.rdKw.crew); }
for (const r of table.echo_discard || []) { const d = defOf(r.card); const e = d.rdKw.echo; check(`${r.card}: echo paid by discarding a card is read`, !!e && !e.unread && e.discard === 1 && !K.unreadOf(d).some(([k]) => k === 'echo'), e); }
{ const d = { keywords: new Map([['echo', null]]), text: 'Echo\u2014Pay 3 life.' }; K.parse(d); check('an echo payment that is not mana or a discard (a made-up one) is still unread (a tail)', !!(d.rdKw.echo && d.rdKw.echo.unread), d.rdKw.echo); }
for (const r of table.cu_act || []) { const d = defOf(r.card); const c = d.rdKw['cumulative upkeep']; check(`${r.card}: cumulative upkeep paid by an action is read (act ${r.act}${r.kind ? ' ' + r.kind : ''})`, !!c && !c.unread && c.act === r.act && (!r.kind || c.kind === r.kind) && !K.unreadOf(d).some(([k]) => k === 'cumulative upkeep'), c); }
// T194: "Flip a coin" is read now (act 'coin', played in sim-part-t194-test.js); a payment with no reading stays the tail
{ const d = { keywords: new Map([['cumulative upkeep', null]]), text: 'Cumulative upkeep\u2014Flip a coin.' }; K.parse(d); const r = d.rdKw['cumulative upkeep']; check('cumulative upkeep\u2014flip a coin: act coin, one flip per age counter', !!r && !r.unread && r.act === 'coin', r); }
{ const d = { keywords: new Map([['cumulative upkeep', null]]), text: "Cumulative upkeep\u2014Return a land you control to its owner's hand." }; K.parse(d); check('a cumulative upkeep action with no reading (T326: Jötun Grunt\'s is read now; a made-up one) is still unread (a tail)', !!(d.rdKw['cumulative upkeep'] && d.rdKw['cumulative upkeep'].unread), d.rdKw['cumulative upkeep']); }
{ const d = { keywords: new Map([['crew', '3']]), text: 'Crew 3 for each opponent.' }; K.parse(d); check('a crew wording that is not "Crew N" is unread', !!d.rdKw.crew.unread, d.rdKw.crew); }

console.log('devoid: colourless in every zone, whatever its mana cost (702.114a)');
for (const r of table.devoid) {
  const { g, put } = pod([r.card], []);
  const o = put(g, r.card, r.zone);
  check(`${r.card} (${o.def.cost && o.def.cost.pips.join('')} in its cost) is colourless in the ${r.zone}`, o.def.colors.length === 0 && o.zone === r.zone, [o.def.colors, o.zone]);
}

console.log('changeling: every creature type, in every zone (702.73a)');
for (const r of table.changeling) {
  for (const zone of ['hand', 'battlefield', 'graveyard']) {
    const { g, put } = pod([r.card], []);
    const o = put(g, r.card, zone);
    const has = r.types.every(s => (zone === 'battlefield' ? F.hasSub(g, o, s) : o.def.subLc.includes(s)));
    check(`${r.card} in the ${zone} is ${r.types.join(', ')}`, has && o.def.changeling, o.def.subLc.slice(0, 6));
  }
}

console.log('crew N: tap untapped creatures you control with total power N or more; an artifact creature until end of turn (702.122a)');
for (const r of table.crew) {
  const { t, g, put } = pod([r.card, ...new Set([...r.crewers, ...r.short])], []);
  const v = put(g, r.card);
  const crewers = r.crewers.map(n => put(g, n)), short = r.short.map(n => crewers.find(c => c.def.name === n) || put(g, n));
  for (const c of crewers) c.sick = true;   // summoning-sick creatures may crew (the cost is not a {T} of their own)
  check(`${r.card}: not a creature before it is crewed`, !g.isCreature(v), g.isCreature(v));
  if (short.length) check(`${r.card}: crewing with total power below ${r.n} is refused, nothing tapped`, !g.crew(v, short) && short.every(c => !c.tapped) && !g.isCreature(v));
  let onStack = false; const run0 = t.run.bind(t); t.run = function () { if (t.stack.some(it => it.src === v && /crew/.test(it.label))) onStack = true; return run0(); };
  const ok = g.crew(v, crewers);
  t.run = run0;
  check(`${r.card}: crewed by summoning-sick ${r.crewers.join(' + ')} (the ability goes on the stack)`, ok && onStack && crewers.every(c => c.tapped), { ok, onStack });
  const c = g.chars(v);
  check(`${r.card}: an artifact creature now`, g.isCreature(v) && v.def.types.has('artifact') && c.power > 0, [g.isCreature(v), c.power]);
  check(`${r.card}: a tapped creature cannot crew again`, !g.crew(v, crewers));
  upkeep(t, g);
  check(`${r.card}: next turn it is not a creature any more (until end of turn)`, !g.isCreature(v));
}
{
  const { g, put } = pod(['Smuggler\'s Copter', 'Llanowar Elves'], ['Hill Giant']);
  const v = put(g, 'Smuggler\'s Copter'); const theirs = put(g.table.games[1], 'Hill Giant');
  check('a creature another player controls cannot crew your Vehicle', !g.crew(v, [theirs]) && !theirs.tapped);
}
{
  const { g, put } = pod(['Smuggler\'s Copter', 'Llanowar Elves', 'Hill Giant'], []);
  const v = put(g, 'Smuggler\'s Copter'), a = put(g, 'Llanowar Elves'), b = put(g, 'Hill Giant');
  check('a Vehicle may be crewed again while crewed (Smuggler\'s Copter, twice in a turn)', g.crew(v, [a]) && g.crew(v, [b]) && a.tapped && b.tapped && g.isCreature(v));
}
{
  const { g, put } = pod(['Luxurious Locomotive', 'Llanowar Elves', 'Hill Giant'], []);
  const v = put(g, 'Luxurious Locomotive'), a = put(g, 'Llanowar Elves'), b = put(g, 'Hill Giant');
  check('Luxurious Locomotive: "Activate only once each turn": a second crew this turn is refused', g.crew(v, [a]) && !g.crew(v, [b]) && !b.tapped);
}
console.log('"Whenever this Vehicle becomes crewed" triggers as the crew ability resolves');
{
  const { g, put } = pod(['Mobilizer Mech', 'Smuggler\'s Copter', 'Hill Giant'], []);
  const m = put(g, 'Mobilizer Mech'), cop = put(g, 'Smuggler\'s Copter'), h = put(g, 'Hill Giant');
  check('Mobilizer Mech: its trigger is read as becomes_crewed', m.def.triggers.some(r => r.a.trigger.event === 'becomes_crewed'), m.def.triggers.map(r => r.a.trigger.event));
  const ran = () => [...((g.skips && g.skips.get('Mobilizer Mech')) || [])].some(x => /becomes crewed/.test(x));
  const before = ran();
  g.crew(m, [h]);
  // (e2: its effect, "up to one other target Vehicle you control becomes an artifact creature", is read now: read/change_type.js
  // veh_target; the trigger resolving makes the Copter a creature this turn, with no gap)
  check('Mobilizer Mech crewed: its "becomes crewed" trigger resolves (once, as the crew ability resolves)', !before && !ran() && g.isCreature(m) && g.isCreature(cop), [before, ran(), g.isCreature(m), g.isCreature(cop)]);
}
{
  const d = defOf('Ghost Ark');
  check('Ghost Ark ("Repair Barge — Whenever this Vehicle becomes crewed"): read as becomes_crewed', d.triggers.some(r => r.a.trigger.event === 'becomes_crewed'), d.triggers.map(r => r.a.trigger.event));
}

console.log('echo: at your next upkeep, pay the echo cost or sacrifice it (702.30a)');
for (const r of table.echo) {
  for (const pay of [true, false]) {
    const { t, g, put } = pod([r.card, 'Plains', 'Mountain', 'Swamp'], []);
    const o = put(g, r.card);
    if (pay) { const pips = (r.cost.match(/\{([WUBRG])\}/g) || []).map(x => x[1]); const gen = +(/\{(\d+)\}/.exec(r.cost) || [0, 0])[1];
      const LAND = { W: 'Plains', R: 'Mountain', B: 'Swamp' }; for (const p of pips) lands(g, put, LAND[p], 1); lands(g, put, 'Plains', gen); }
    upkeep(t, g);
    check(`${r.card}: ${pay ? 'echo ' + r.cost + ' paid at the first upkeep: it stays' : 'no mana for echo: sacrificed'}`, pay ? o.zone === 'battlefield' : o.zone === 'graveyard', o.zone);
    if (pay) { upkeep(t, g); check(`${r.card}: no echo at the upkeep after that`, o.zone === 'battlefield', o.zone); }
  }
}
{
  const { t, g, put, asked } = pod(['Mogg War Marshal', 'Mountain'], [], { human: q => (q.what === 'may_pay' ? false : null) });
  const o = put(g, 'Mogg War Marshal'); lands(g, put, 'Mountain', 2);
  upkeep(t, g);
  check('person\'s seat: asked whether to pay echo; declines: sacrificed', asked.includes('may_pay') && o.zone === 'graveyard', [asked, o.zone]);
}

console.log('cumulative upkeep: an age counter, then pay the cost for each age counter or sacrifice it (702.24a)');
for (const r of table['cumulative upkeep']) {
  const { t, g, put } = pod([r.card, 'Island'], [], { human: () => true });
  lands(g, put, 'Island', 6); const o = put(g, r.card);   // (Glacial Chasm sacrifices a land as it enters: an Island)
  for (const l of g.bf) if (l.def.isLand) l.tapped = false;
  const life0 = g.you.life;
  upkeep(t, g);
  check(`${r.card}: first upkeep: 1 age counter, ${r.cost ? r.cost + ' paid' : r.life + ' life paid'}`, o.zone === 'battlefield' && o.counters.age === 1 && (r.life ? g.you.life === life0 - r.life : true), [o.zone, o.counters, g.you.life]);
  for (const l of g.bf) if (l.def.isLand) l.tapped = false;
  upkeep(t, g);
  check(`${r.card}: second upkeep: 2 age counters, paid twice over`, o.zone === 'battlefield' && o.counters.age === 2 && (r.life ? g.you.life === life0 - 3 * r.life : true), [o.zone, o.counters, g.you.life]);
}
{
  const { t, g, put, asked } = pod(['Mystic Remora', 'Island'], [], { human: q => (q.what === 'may_pay' ? false : null) });
  const o = put(g, 'Mystic Remora'); lands(g, put, 'Island', 3);
  upkeep(t, g);
  check('person\'s seat: asked whether to pay cumulative upkeep; declines: sacrificed', asked.includes('may_pay') && o.zone === 'graveyard', [asked, o.zone]);
}
{
  const { t, g, put } = pod(['Mystic Remora'], []);
  const o = put(g, 'Mystic Remora');
  upkeep(t, g);
  check('Mystic Remora with no mana: the age counter goes on, nothing paid, sacrificed', o.zone === 'graveyard', o.zone);
}
{
  const { t, g, put } = pod(['Mystic Remora', 'Doubling Season', 'Island'], [], { human: () => true });
  const o = put(g, 'Mystic Remora'); put(g, 'Doubling Season'); lands(g, put, 'Island', 3);
  upkeep(t, g);
  check('Mystic Remora with Doubling Season: two age counters, {2} paid', o.zone === 'battlefield' && o.counters.age === 2, [o.zone, o.counters]);
}


// ---- P51 (2): bestow, prototype, emerge, evoke. Their play is also asserted at length in sim-playtest-forms-test.js (bestow:
// Boon Satyr, Hopeful Eidolon, Celestial Archon, Eidolon of Countless Battles, Kestia, Everflame Eidolon, Nighthowler,
// Nyxborn Hydra; prototype: Steel Seraph, Boulderbranch Golem, Skitterbeam Battalion, Phyrexian Fleshgorger) and
// sim-part-cost-plays.js (evoke: Mulldrifter, Shriekmaw, the MH2 pitch Elementals).
console.log('the reader: bestow / emerge / evoke {cost}, evoke pitch, prototype {cost} — P/T');
for (const r of table.bestow) { const d = defOf(r.card); check(`${r.card}: bestow ${r.cost} read`, d.rdKw.bestow && d.rdKw.bestow.cost === r.cost && !!d.bestowDef, d.rdKw.bestow); }
for (const r of table.prototype) { const d = defOf(r.card), v = d.rdKw.prototype; check(`${r.card}: prototype ${r.cost} — ${r.pt} read, and its prototyped form is built from it`, v && v.cost === r.cost && `${v.power}/${v.toughness}` === r.pt && d.protoDef && d.protoDef.mv === v.cost.replace(/\{(\d+)\}/g, (x, n) => 'N'.repeat(+n)).replace(/[{}]/g, '').length && `${d.protoDef.basePower}/${d.protoDef.baseToughness}` === r.pt, v); }
for (const r of table.emerge) { const d = defOf(r.card); check(`${r.card}: emerge ${r.cost} read`, d.rdKw.emerge && d.rdKw.emerge.cost === r.cost, d.rdKw.emerge); }
for (const r of table.evoke) { const d = defOf(r.card), v = d.rdKw.evoke; check(`${r.card}: evoke ${r.cost || 'exile a ' + r.pitch + ' card'} read`, v && (r.cost ? v.cost === r.cost : v.pitch === r.pitch), v); }
for (const r of table.unread2) { const d = defOf(r.card); check(`${r.card}: "${r.why}" is unread (a tail)`, !!(d.rdKw[r.keyword] && d.rdKw[r.keyword].unread), d.rdKw[r.keyword]); }

console.log('bestow: cast as an Aura on a creature; when the creature leaves it is an enchantment creature again (702.103e-f)');
for (const r of table.bestow) {
  const { g, put } = pod([r.card, 'Hill Giant', 'Forest', 'Plains'], []);
  const hg = put(g, 'Hill Giant'); lands(g, put, 'Forest', 4); lands(g, put, 'Plains', 4);
  const o = g.you.library.find(x => x.def.name === r.card); g.move(o, 'hand');
  const info = g.castable(o, 'bestow');
  g.pilot.chooseAuraHost = () => hg;
  g.cast(o, info); resolveAll(g.table);
  check(`${r.card}: bestowed on Hill Giant: an Aura, not a creature`, o.zone === 'battlefield' && o.attachedTo === hg && !g.isCreature(o), [o.zone, o.attachedTo && o.attachedTo.def.name, g.isCreature(o)]);
  g.destroy ? g.destroy(hg) : g.move(hg, 'graveyard'); resolveAll(g.table);
  check(`${r.card}: Hill Giant gone: it stays as an enchantment creature (not into the graveyard)`, o.zone === 'battlefield' && g.isCreature(o) && !o.attachedTo && !o.def.bestowed, [o.zone, g.isCreature(o)]);
}

console.log('prototype: cast for the prototype cost, it has that mana value, colour and size; elsewhere the card (702.160, 718)');
for (const r of table.prototype) {
  const { g, put } = pod([r.card, 'Plains', 'Island', 'Mountain'], []);
  const LAND = { W: 'Plains', U: 'Island', R: 'Mountain' };
  for (const c of r.cost.match(/\{([WUR])\}/g).map(x => x[1])) lands(g, put, LAND[c], 1);
  lands(g, put, 'Plains', +(/\{(\d+)\}/.exec(r.cost) || [0, 0])[1]);
  const o = g.you.library.find(x => x.def.name === r.card); g.move(o, 'hand');
  check(`${r.card}: not castable for its own cost with these lands`, !g.castable(o, 'hand'));
  const info = g.castable(o, 'prototype'); g.cast(o, info); resolveAll(g.table);
  const c = g.chars(o);
  check(`${r.card}: prototyped, a ${r.pt} with the prototype's colour`, o.zone === 'battlefield' && `${c.power}/${c.toughness}` === r.pt && o.def.colors.length === 1, [o.zone, c.power, c.toughness, o.def.colors]);
  g.move(o, 'hand');
  check(`${r.card}: back in hand it is the card again (colourless, its own mana value)`, !o.def.prototyped && o.def.colors.length === 0, o.def.colors);
}

console.log('emerge: cast by sacrificing a creature, the emerge cost reduced by its mana value (702.119a)');
{
  const L = require('../engine2/live/legal');
  for (const r of table.emerge) {
    const { g, put } = pod([r.card, 'Craw Wurm', 'Hill Giant', 'Island', 'Forest', 'Mountain'], []);
    const wurm = put(g, 'Craw Wurm'), giant = put(g, 'Hill Giant');
    const C = { U: 'Island', G: 'Forest', R: 'Mountain' }, pips = r.cost.match(/\{([UGR])\}/g).map(x => x[1]);
    for (const c of pips) lands(g, put, C[c], 1);
    const gen = +(/\{(\d+)\}/.exec(r.cost) || [0, 0])[1];
    lands(g, put, C[pips[0]], Math.max(0, gen - 6));   // Craw Wurm's mana value 6 covers the rest
    const o = g.you.library.find(x => x.def.name === r.card); g.move(o, 'hand');
    const withGiant = L.altInfo(g, o, 'emerge', giant), withWurm = L.altInfo(g, o, 'emerge', wurm);
    check(`${r.card}: sacrificing Craw Wurm (mana value 6) it costs ${r.cost} less {6}; Hill Giant (4) is not enough mana`, !!withWurm && withWurm.cost.generic === Math.max(0, gen - 6) && !withGiant, [withWurm && withWurm.cost, !!withGiant]);
    if (!withWurm) continue;
    g.sacrifice(wurm); g.cast(o, withWurm); resolveAll(g.table);
    check(`${r.card}: emerged: Craw Wurm sacrificed, it is on the battlefield`, o.zone === 'battlefield' && wurm.zone === 'graveyard', [o.zone, wurm.zone]);
  }
}

console.log('evoke: cast for its evoke cost, it is sacrificed when it enters, by a trigger of its own beside its enters trigger (702.74a)');
for (const r of table.evoke.filter(x => x.cost)) {
  const { t, g, op, put } = pod([r.card, 'Island', 'Swamp'], ['Hill Giant']);
  const foe = put(op, 'Hill Giant');
  const C = { U: 'Island', B: 'Swamp' };
  for (const c of r.cost.match(/\{([UB])\}/g).map(x => x[1])) lands(g, put, C[c], 1);
  lands(g, put, 'Island', +(/\{(\d+)\}/.exec(r.cost) || [0, 0])[1]);
  const o = g.you.library.find(x => x.def.name === r.card); g.move(o, 'hand');
  const h0 = g.you.hand.length, info = g.castable(o, 'evoke');
  const isEvk = it => it && it.src === o && it.trigger && /evoked/.test(String(it.q && it.q.rec && it.q.rec.a && it.q.rec.a.text));
  let sawBoth = false;
  g.pilot.respond = (h, w) => { if (h === g && w.stack.some(isEvk) && w.stack.filter(it => it.src === o && it.trigger).length >= 2) sawBoth = true; return null; };
  g.cast(o, info); resolveAll(t);
  const did = r.card === 'Mulldrifter' ? g.you.hand.length === h0 - 1 + 2 : foe.zone !== 'battlefield';
  check(`${r.card} evoked for ${r.cost}: its enters trigger and the evoke sacrifice both on the stack; it did its thing and is in the graveyard`, sawBoth && did && o.zone === 'graveyard', { sawBoth, did, zone: o.zone });
}
{
  const { t, g, put } = pod(['Mulldrifter', 'Ephemerate', 'Island', 'Plains'], []);
  lands(g, put, 'Island', 3); lands(g, put, 'Plains', 1);
  const o = g.you.library.find(x => x.def.name === 'Mulldrifter'); g.move(o, 'hand');
  const eph = g.you.library.find(x => x.def.name === 'Ephemerate'); g.move(eph, 'hand');
  let done = false;
  g.pilot.chooseCards = (h, cands) => cands.filter(x => x === o);
  g.pilot.respond = (h, w) => {
    const top = w.top;
    if (done || h !== g || !(top && top.src === o && top.trigger && /evoked/.test(String(top.q && top.q.rec && top.q.rec.a && top.q.rec.a.text)))) return null;
    done = true; const info = g.castable(eph, 'hand'); return info ? { obj: eph, info } : null;
  };
  g.cast(o, g.castable(o, 'evoke')); resolveAll(t);
  check('Mulldrifter evoked, Ephemerate in response to the evoke trigger: it comes back as a new object and stays', done && o.zone === 'battlefield', [done, o.zone]);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
