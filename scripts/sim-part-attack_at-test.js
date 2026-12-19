#!/usr/bin/env node
'use strict';
// Part test T302: a requirement to attack ONE player (508.1d) with a second target or the damaged player (read/restriction.js
// form attack_at, OPS.restriction, Game#attackAtNow):
//  - "Target creature attacks target opponent this turn if able" (Ravener's enters trigger, Dulcet Sirens' activation): the
//    creature and the opponent are both targets chosen on announcement (the AI: another player's creature at an opponent other
//    than its controller; the person: asked for both);
//  - "Whenever ~ deals combat damage to a player, until the end of your next turn, target creature attacks that player each
//    combat if able" (Silver Surfer, Galactus's Herald): the damaged player, every combat until the end of the controller's
//    next turn.
// Each row: who must attack whom at a four-seat table (the AI's declaration sends it there; another seat's creature has no
// requirement), when it ends, and 101.2 ("can't attack" beats it).
// Cards: scripts/fixtures/parts/t302-cards.json (no DB).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot, HumanGame } = require('../engine2/live/human');
const fx = require('./fixtures/parts/t302-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : 4 })) });
function scene(names) {
  const t = new Table([0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deckOf(names)), name: 's' + i, pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  return t;
}
const put = (G, name) => {
  const ob = ['library', 'hand', 'graveyard'].map(z => G.you[z].find(x => x.def.name === name)).find(Boolean);
  if (!ob) throw new Error('not in deck: ' + name);
  G.move(ob, 'battlefield'); G.flush(); ob.sick = false; ob.tapped = false; G.dirty(); return ob;
};
const lands = (G, n, land) => { for (let i = 0; i < n; i++) { const o = G.you.library.find(x => x.def.name === land); G.move(o, 'battlefield'); G.flush(); o.tapped = false; o.sick = false; } };
const dirty = t => { for (const x of t.games) x.dirty(); t.crossDirty = true; t.epoch = (t.epoch || 0) + 1; };
const go = t => { t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); };
const gaps = g => [...g.skips.values()].flatMap(v => [...v]).filter(x => /restriction|attack/.test(x));

// The person's seat: every question asked is kept; the creature and the opponent are scripted answers.
function person(g, want, oppSeat) {
  const asked = [];
  // (a driver's other questions, asked in combat (ninjutsu, ...): no answer)
  const D0 = { choose: q => { asked.push(q.text); return q.cands.includes(want) ? [want] : []; }, yesno: () => true, priority: () => null, engineGap: () => {},
    chooseOpponent: G => { asked.push('opponent'); return G.opps.find(p => p.game === g.table.games[oppSeat]); }, chooseTargetPlayer: () => null };
  const D = new Proxy(D0, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' ? () => null : undefined) });
  HumanGame.adopt(g, D); g.pilot = makeHumanPilot(D);
  return asked;
}

// Common checks once the requirement is made: `o` (controlled by cg) attacks `at` (a game) if able; nobody else's creature.
function holds(tag, t, o, cg, at) {
  const p = cg.attackAtNow(o);
  check(`${tag}WHO: ${o.def.name} (${cg.name}) must attack ${at.name}`, !!p && p.game === at, p && p.game.name);
  if (!p) return false;
  check(`${tag}AI and person: it must attack (Game#mustAttackNow)`, cg.mustAttackNow(o));
  cg.attackPlan = new Map(); cg.walkerPlan = new Map();
  const out = cg.forceGoaded([]);
  check(`${tag}AI: declared, at ${at.name}`, out.includes(o) && cg.attackPlan.get(o) && cg.attackPlan.get(o).game === at, cg.attackPlan.get(o) && cg.attackPlan.get(o).game.name);
  const other = t.games.find(x => x !== cg && x !== at), elf = put(other, 'Llanowar Elves');
  check(`${tag}WHO: another seat's creature has no requirement`, !other.attackAtNow(elf));
  cg.addMod(o, { kw: 'cant_attack', until: 'eot' }); cg.dirty();
  cg.attackPlan = new Map(); check(`${tag}101.2: "can't attack" beats it (not declared)`, !cg.forceGoaded([]).includes(o));
  o.mods = (o.mods || []).filter(m => m.kw !== 'cant_attack'); cg.dirty();
  return true;
}
// Real combat (as sim-part-keyword-poisonous-test.js): `ag` attacks `d` with `a`; no blocks.
function attackWith(t, ag, a, d) {
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true; const p = ag.opps.find(q => q.game === d);
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[a, p]]); return [a]; };
  ag.pilot.chooseDefender = (h, x) => h.attackPlan && h.attackPlan.get(x);
  a.sick = false; t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush(); t.settle(); ag.flush(); ag.phase = 'main2';
}
const laterTurn = (t, f) => { const real = t.turnId; t.turnId = () => 'later'; try { return f(); } finally { t.turnId = real; } };

// Ravener (enters trigger) and Dulcet Sirens (activation): the AI's choice, then the person's.
function tgtOpp(card, how) {
  for (const seat of ['AI', 'person']) {
    const tag = `[target opponent] ${card} (${seat}): `;
    const t = scene([card, 'Llanowar Elves', 'Serra Angel']), [g, h] = t.games;
    const angel = put(h, 'Serra Angel');
    const asked = seat === 'person' ? person(g, angel, 3) : null;
    if (seat === 'person') put(g, 'Llanowar Elves');   // a creature of its own: the person chooses between two
    if (how === 'enters') { put(g, card); go(t); }
    else {
      lands(g, 1, 'Island'); const s0 = put(g, card), rec = s0.def.activated[0], info = g.activatable(s0, rec);
      check(`${tag}activatable`, !!info); if (!info) continue;
      g.activate(s0, rec, info); go(t);
    }
    dirty(t);
    check(`${tag}no gap recorded`, !gaps(g).length, gaps(g));
    if (seat === 'person') check(`${tag}the person was asked for the creature and the opponent`, asked.some(x => /attacks target opponent this turn/.test(x)) && asked.includes('opponent'), asked);
    // the AI: another player's creature, at an opponent other than its controller (the lowest life); the person: seat 3
    const at = seat === 'person' ? t.games[3] : (angel.attackAt && angel.attackAt.game);
    check(`${tag}the opponent is not the creature's controller nor the caster`, !!at && at !== h && at !== g, at && at.name);
    if (!at || !holds(tag, t, angel, h, at)) continue;
    check(`${tag}"this turn": no requirement on a later turn`, !laterTurn(t, () => h.attackAtNow(angel)));
  }
  // the opponent targeted is the creature's own controller: no requirement (it can't attack itself), no gap
  const t = scene([card, 'Llanowar Elves', 'Serra Angel']), [g, h] = t.games, angel = put(h, 'Serra Angel');
  const asked = person(g, angel, 1);
  if (how === 'enters') { put(g, card); go(t); } else { lands(g, 1, 'Island'); const s0 = put(g, card), rec = s0.def.activated[0]; g.activate(s0, rec, g.activatable(s0, rec)); go(t); }
  dirty(t);
  check(`[target opponent] ${card}: its controller targeted: no requirement, no gap`, asked.includes('opponent') && !h.attackAtNow(angel) && !gaps(g).length, gaps(g));
}

// Silver Surfer: the damaged player (seat 2); seat 1's creature attacks seat 2 each combat until the end of seat 0's next turn.
function surfer() {
  const card = "Silver Surfer, Galactus's Herald", tag = '[that player] Silver Surfer: ';
  const t = scene([card, 'Llanowar Elves', 'Serra Angel']), [g, h, v] = t.games;
  const s = put(g, card), angel = put(h, 'Serra Angel');
  attackWith(t, g, s, v); go(t); dirty(t);
  check(`${tag}it dealt combat damage to ${v.name}`, g.opps.find(p => p.game === v).life < 40, g.opps.find(p => p.game === v).life);
  check(`${tag}no gap recorded`, !gaps(g).length, gaps(g));
  if (!holds(tag, t, angel, h, v)) return;
  check(`${tag}still on a later turn of another player (each combat)`, !!laterTurn(t, () => (t.active = h, h.attackAtNow(angel))));
  g.turnSeq = 6; t.active = g;
  check(`${tag}still during the controller's next turn`, !!h.attackAtNow(angel));
  t.active = h;
  check(`${tag}ends with the controller's next turn`, !h.attackAtNow(angel));
  // the damaged player's own creature: no requirement (it can't attack itself)
  const t2 = scene([card, 'Llanowar Elves', 'Serra Angel']), [g2, , v2] = t2.games, s2 = put(g2, card), a2 = put(v2, 'Serra Angel');
  const asked = person(g2, a2, 2);
  attackWith(t2, g2, s2, v2); go(t2); dirty(t2);
  check(`${tag}person: asked for the creature; the damaged player's own creature: no requirement, no gap`, asked.some(x => /attacks that player each combat/.test(x)) && !v2.attackAtNow(a2) && !gaps(g2).length, { asked, gaps: gaps(g2) });
}

for (const [f, ...a] of [[tgtOpp, 'Ravener', 'enters'], [tgtOpp, 'Dulcet Sirens', 'activated'], [surfer]]) {
  try { f(...a); } catch (e) { check(`${a[0] || f.name}: row runs`, false, e.stack.split('\n').slice(0, 3).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
