#!/usr/bin/env node
'use strict';
// P38b: the evergreen and combat keywords printed on a card (parts keyword:<name>), read once by engine2/sim/read/keyword.js
// into def.rdKw, and what each does in the game: trample, first strike, double strike, deathtouch, lifelink, menace,
// vigilance, haste, defender, hexproof (and hexproof from), indestructible, flash. Real cards at a small table; no DB.
// CardIRs: scripts/fixtures/parts/keyword-p38b-cards.json; table: scripts/fixtures/parts/keyword-p38b.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const K = require('../engine2/sim/read/keyword');
const E = require('../engine2/sim/effects');
const legal = require('../engine2/live/legal');
const fx = require('./fixtures/parts/keyword-p38b-cards.json').cards;
const table = require('./fixtures/parts/keyword-p38b.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1, commander: n === 'Grizzly Bears' }))
  .concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) });
function pod(mine, theirs) {
  const seats = [mine, theirs].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.pilot.respond = () => null; }
  t.active = t.games[0];
  const [g, op] = t.games;
  const put = (h, name, zone, sick) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); ob.sick = !!sick; h.flush(); if (ob.zone === 'battlefield') ob.tapped = false; return ob; };   // (Thalia makes an opponent's creature enter tapped)
  return { t, g, op, put };
}
const resolveAll = t => { for (let i = 0; i < 3; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
/**
 * One combat: `ag` attacks with `atts` (each at the other seat, or at `walker`), the other seat blocks as `blocks` says
 * (Map attacker -> blockers). `at[step]` runs once when the table reaches that step (a player's instant in that window):
 * 'blockers' (after blocks), 'damage' (after the first combat damage step).
 */
function combat(t, ag, atts, blocks, o) {
  o = o || {};
  const dg = t.games.find(x => x !== ag), p = ag.opps.find(q => q.game === dg);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map(blocks || []);
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(atts.map(a => [a, p])); if (o.walker) h.walkerPlan = new Map(atts.map(a => [a, o.walker])); return atts; };
  ag.pilot.chooseDefender = (h, x) => h.attackPlan && h.attackPlan.get(x);
  for (const a of atts) { a.sick = false; a.tapped = false; }
  const at = Object.assign({}, o.at), settle0 = t.settle.bind(t);
  t.settle = function () { const f = at[t.step]; if (f) { delete at[t.step]; f(); } return settle0.apply(this, arguments); };
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  try { ag.combatPhase(0); resolveAll(t); } finally { t.settle = settle0; }
  ag.phase = 'main2';
}
const gains = h => { const n = { k: 0, amounts: [] }; const e0 = h.emit.bind(h); h.emit = (ev, x) => { if (ev === 'lifegain') { n.k++; n.amounts.push(x && x.amount); } return e0(ev, x); }; return n; };
const dead = o => o.zone !== 'battlefield';

console.log('the reader: each keyword printed plainly, and hexproof from <qualities>');
for (const r of table.reader) {
  const d = sim.loadDeck(deckOf([r.card])).unique.find(x => x.name === r.card), v = d.rdKw && d.rdKw[r.keyword];
  if (r.from) check(`${r.card}: hexproof from ${r.from.join(', ')}; its data's plain hexproof is not printed`, v && !v.unread && JSON.stringify(v.from) === JSON.stringify(r.from) && d.rdKw.hexproof && d.rdKw.hexproof.notPrinted, d.rdKw);
  else check(`${r.card}: ${r.keyword} read plainly`, v && !v.unread && v.n >= 1, v);
}
for (const [k, text] of [['trample', 'Enchanted creature has base power and toughness 9/9 and has flying, first strike, trample, and haste.'],
  ['indestructible', 'Until your next turn, all lands you control become 2/2 Elemental creatures with reach, indestructible, and haste. They\'re still lands.'],
  ['hexproof', 'When this creature enters, search your library for a creature card with deathtouch, hexproof, reach, or trample and reveal it.']]) {
  const d = { keywords: new Map([[k, null]]), text }; K.parse(d);
  check(`a ${k} the data lists but the card only names in a sentence is not the card's own ("${text.slice(0, 40)}…")`, d.rdKw[k].notPrinted && !d.rdKw[k].unread, d.rdKw);
}
for (const [k, text] of [['lifelink', '{TK}{TK} — Lifelink'], ['menace', 'Choose one or more —\n• 2 — menace']]) {
  const d = { keywords: new Map([[k, null]]), text }; K.parse(d);
  check(`a ${k} behind a sticker cost or a mode is unread ("${text.replace(/\n/g, ' ')}")`, !!d.rdKw[k].unread, d.rdKw);
}
for (const [card, ks] of [['Angelic Skirmisher', ['first strike', 'vigilance', 'lifelink']], ['Commander Mustard', ['trample', 'haste']]]) {
  const { g, put } = pod([card], []); const x = put(g, card);
  check(`${card} itself has none of ${ks.join(', ')} (its data listed them from a sentence)`, ks.every(k => !g.hasKw(x, k)), [...g.chars(x).keywords]);
  if (card === 'Commander Mustard') check('…and keeps its printed vigilance', g.hasKw(x, 'vigilance'));
}
{ const d = { keywords: new Map([['hexproof from', null], ['hexproof', null]]), text: 'Hexproof from everything but Tuesdays' }; K.parse(d);
  check('a hexproof-from quality it does not know is unread', !!d.rdKw['hexproof from'].unread, d.rdKw); }

console.log('trample (702.19): lethal damage to each blocker first, the rest to the player or planeswalker it attacks');
for (const r of table.trample) {
  const { t, g, op, put } = pod([r.attacker], r.blockers.concat(r.walker ? [r.walker] : []));
  const a = put(g, r.attacker), bs = r.blockers.map(n => put(op, n));
  for (const [n, k] of Object.entries(r.counters || {})) a.counters = Object.assign(a.counters || {}, { [n]: k });
  for (const b of bs) if (r.damaged && r.damaged[b.def.name]) b.damage = r.damaged[b.def.name];
  const w = r.walker ? put(op, r.walker) : null;
  g.dirty(); op.dirty();
  if (r.removeBlockers) g.pilot.ninjutsu = () => { for (const b of bs) if (b.zone === 'battlefield') op.move(b, 'hand'); };   // after blocks (the ninjutsu window)
  combat(t, g, [a], [[a, bs]], { walker: w });
  const deadNow = [a, ...bs].concat(w ? [w] : []).filter(dead).map(x => x.def.name);
  check(`${r.attacker} vs ${r.blockers.join(' + ')}${r.walker ? ' (at ' + r.walker + ')' : ''}: player at ${r.life}; dead ${r.dead.join(', ') || 'none'} — ${r.why}`,
    op.you.life === r.life && deadNow.sort().join('|') === r.dead.slice().sort().join('|'), { life: op.you.life, dead: deadNow, loyalty: w && w.counters });
}

console.log('first strike and double strike (510.4, 702.7, 702.4): two combat damage steps');
{ // first strike: the first step kills before the other deals damage
  for (const [att, blk, attDies, blkDies] of [['Knight of the White Orchid', 'Elvish Mystic', false, true], ['Thalia, Heretic Cathar', 'Hill Giant', false, true], ['Glissa Sunslayer', 'Craw Wurm', false, true], ['Hill Giant', 'Thalia, Heretic Cathar', true, false]]) {
    const atMine = att !== 'Hill Giant';
    const { t, g, op, put } = pod([att], [blk]);
    const a = put(g, att), b = put(op, blk);
    combat(t, g, [a], [[a, [b]]]);
    check(`${att} blocked by ${blk}: ${attDies ? att + ' dies' : att + ' survives undamaged'}, ${blkDies ? blk + ' dies' : blk + ' survives'}`, dead(a) === attDies && dead(b) === blkDies && (attDies || !(a.damage > 0)), { a: a.zone, ad: a.damage, b: b.zone, bd: b.damage, atMine });
  }
  // double strike unblocked: damage twice, each step its own event (two deal_combat_damage)
  for (const [att, p] of [['God-Eternal Oketra', 3], ['Shadrix Silverquill', 2], ['Angel of Destiny', 2]]) {
    const { t, g, op, put } = pod([att], []);
    const a = put(g, att); let hits = 0; const e0 = g.emit.bind(g); g.emit = (ev, x) => { if (ev === 'deal_combat_damage' && x.obj === a) hits++; return e0(ev, x); };
    combat(t, g, [a], []);
    // (rf1) Angel of Destiny: "you and that player each gain that much life": the damaged player gains it back each step
    const want = att === 'Angel of Destiny' ? 40 : 40 - 2 * p;
    check(`${att} unblocked: ${2 * p} damage in two steps (two "deals combat damage" events)${att === 'Angel of Destiny' ? ', each regained by that player' : ''}`, op.you.life === want && hits === 2, { life: op.you.life, hits });
  }
  { const { t, g, op, put } = pod(['God-Eternal Oketra'], ['Hill Giant']);
    const a = put(g, 'God-Eternal Oketra'), b = put(op, 'Hill Giant');
    combat(t, g, [a], [[a, [b]]]);
    check('God-Eternal Oketra blocked by Hill Giant: the Giant dies in the first step and deals nothing; no damage to the player', dead(b) && !(a.damage > 0) && op.you.life === 40, { a: a.damage, life: op.you.life }); }
  // between the steps (a player's instant after first-strike damage)
  { const { t, g, op, put } = pod(['Thalia, Heretic Cathar'], ['Craw Wurm']);
    const a = put(g, 'Thalia, Heretic Cathar'), b = put(op, 'Craw Wurm');
    combat(t, g, [a], [[a, [b]]], { at: { damage: () => { g.addMod(a, { loseKw: ['first strike'], until: 'eot' }); g.dirty(); } } });
    check('Thalia loses first strike after the first step: she does not deal damage again (702.7c); the Wurm kills her', b.damage === 3 && !dead(b) && dead(a), { bd: b.damage, b: b.zone, a: a.zone }); }
  { const { t, g, op, put } = pod(['Knight of the White Orchid'], ['Craw Wurm']);
    const a = put(g, 'Knight of the White Orchid'), b = put(op, 'Craw Wurm');
    combat(t, g, [a], [[a, [b]]], { at: { damage: () => { g.addMod(a, { kw: 'double strike', until: 'eot' }); g.dirty(); } } });
    check('Knight of the White Orchid gains double strike after the first step: it deals damage again (2 + 2 kills the 6/4 Wurm)', dead(b), { bd: b.damage, b: b.zone }); }
  { const { t, g, op, put } = pod(['Hill Giant'], ['Knight of the White Orchid']);
    const a = put(g, 'Hill Giant'), b = put(op, 'Knight of the White Orchid');
    combat(t, g, [a], [[a, [b]]], { at: { damage: () => { g.addMod(a, { kw: 'first strike', until: 'eot' }); g.dirty(); } } });
    check('Hill Giant gains first strike after the first step: it still deals its damage in the second (702.7c); the Knight dies', dead(b) && a.damage === 2, { ad: a.damage, b: b.zone }); }
  { const { t, g, op, put } = pod(['Angel of Destiny'], []);
    const a = put(g, 'Angel of Destiny');
    combat(t, g, [a], [], { at: { damage: () => { g.addMod(a, { loseKw: ['double strike'], until: 'eot' }); g.dirty(); } } });
    // (rf1) the first step's 2 damage is regained by that player (its trigger); no second step: 40, not 38 - 2 + 2 - 2
    check('Angel of Destiny loses double strike after the first step: no second damage (702.4d)', op.you.life === 40 && g.you.life === 42, { op: op.you.life, me: g.you.life }); }
}

console.log('deathtouch (702.2): any damage from it is lethal, combat or not; indestructible survives it');
for (const [dt, victim] of [['Baleful Strix', 'Craw Wurm'], ['Sheoldred, the Apocalypse', 'Ghalta, Primal Hunger'], ['The Gitrog Monster', 'Rampaging Baloths']]) {
  { const { t, g, op, put } = pod([dt], [victim]);
    const d = put(g, dt), v = put(op, victim);
    combat(t, op, [v], [[v, [d]]]);
    check(`${dt} blocks ${victim}: ${victim} dies`, dead(v), { v: v.zone, vd: v.damage }); }
  { const { t, g, op, put } = pod([dt], [victim]);
    const d = put(g, dt), v = put(op, victim);
    op.damageCreature(v, 1, d); op.sba(); resolveAll(t);
    check(`1 noncombat damage from ${dt} destroys ${victim}`, dead(v), { v: v.zone, vd: v.damage }); }
}
{ const { t, g, op, put } = pod(['The Gitrog Monster'], ['Brash Taunter']);
  const d = put(g, 'The Gitrog Monster'), v = put(op, 'Brash Taunter');
  op.damageCreature(v, 1, d); op.sba(); resolveAll(t);
  check('deathtouch damage to an indestructible creature (Brash Taunter): it stays', !dead(v), v.zone); }

console.log('lifelink (702.15): its controller gains that much life, once per damage event');
for (const [ll, life] of [['Wurmcoil Engine', 6], ['Serra Ascendant', 6], ["K'rrik, Son of Yawgmoth", 2]]) {
  const { t, g, op, put } = pod([ll], []);
  const a = put(g, ll), n = gains(g), l0 = g.you.life;
  combat(t, g, [a], []);
  check(`${ll} unblocked: +${life} life, one gain`, g.you.life - l0 === life && n.k === 1, { gained: g.you.life - l0, events: n.amounts });
}
{ const { t, g, op, put } = pod(['Primeval Spawn'], ['Hill Giant']);
  // (T326 batch 10: a Primeval Spawn that wasn't cast is exiled as it enters: this one enters from the stack with mana spent, as cast)
  const a = (() => { const ob = g.you.library.find(x => x.def.name === 'Primeval Spawn'); g.move(ob, 'stack'); ob.manaSpent = 10; g.move(ob, 'battlefield'); ob.sick = false; return ob; })();
  const b = put(op, 'Hill Giant'), n = gains(g), l0 = g.you.life;
  combat(t, g, [a], [[a, [b]]]);
  check('Primeval Spawn (trample, lifelink) blocked by Hill Giant: 3 to it and 7 to the player is ONE gain of 10', g.you.life - l0 === 10 && n.k === 1 && op.you.life === 33, { gained: g.you.life - l0, events: n.amounts, opLife: op.you.life }); }
{ const { t, g, op, put } = pod(['Danitha, New Benalia\'s Light'], ['Elvish Mystic']);
  const a = put(g, 'Danitha, New Benalia\'s Light'), b = put(op, 'Elvish Mystic'), n = gains(g), l0 = g.you.life;
  combat(t, g, [a], [[a, [b]]]);
  check('Danitha, New Benalia\'s Light (trample, lifelink) blocked by a 1/1: one gain of 2', g.you.life - l0 === 2 && n.k === 1, { gained: g.you.life - l0, events: n.amounts }); }
{ const { t, g, op, put } = pod(['Wurmcoil Engine'], []);
  const a = put(g, 'Wurmcoil Engine'); g.addMod(a, { kw: 'double strike', until: 'eot' }); g.dirty();
  const n = gains(g), l0 = g.you.life;
  combat(t, g, [a], []);
  check('Wurmcoil Engine with double strike: two damage steps, two gains of 6', g.you.life - l0 === 12 && n.k === 2, { gained: g.you.life - l0, events: n.amounts }); }
{ const { t, g, op, put } = pod(['Hill Giant'], ['Wurmcoil Engine']);
  const a = put(g, 'Hill Giant'), b = put(op, 'Wurmcoil Engine'), n = gains(op), l0 = op.you.life;
  combat(t, g, [a], [[a, [b]]]);
  check('Wurmcoil Engine blocking: its controller gains 6', op.you.life - l0 === 6 && n.k === 1, { gained: op.you.life - l0, events: n.amounts }); }
{ const { t, g, op, put } = pod(['Wurmcoil Engine'], ['Hill Giant', 'Craw Wurm']);
  const a = put(g, 'Wurmcoil Engine'), b1 = put(op, 'Hill Giant'), b2 = put(op, 'Craw Wurm'), n = gains(g), l0 = g.you.life;
  g.dmgBatch(() => { op.damageCreature(b1, 1, a); op.damageCreature(b2, 1, a); }); resolveAll(t);
  check('noncombat: Wurmcoil Engine deals 1 to two creatures in one event: one gain of 2', g.you.life - l0 === 2 && n.k === 1, { gained: g.you.life - l0, events: n.amounts }); }

console.log('menace (702.111): only two or more creatures can block it; the AI and the person\'s seat are refused one');
for (const m of ['Professional Face-Breaker', 'Stormfist Crusader', 'Tergrid, God of Fright // Tergrid\'s Lantern']) {
  const { t, g, op, put } = pod([m], ['Hill Giant', 'Craw Wurm']);
  const a = put(g, m), b1 = put(op, 'Hill Giant'), b2 = put(op, 'Craw Wurm'), p = g.opps.find(x => x.game === op);
  const name = a.def.name;
  check(`${name}: each blocker alone can block it (canBlock)`, t.canBlock(op, b1, g, a) && t.canBlock(op, b2, g, a));
  op.pilot.chooseBlocks = () => new Map([[a, [b1]]]);
  let out = t.declareBlocks(g, new Map([[a, p]]));
  check(`…the AI seat's one-creature block is refused`, !out.get(a), [...out.keys()].map(x => x.def.name));
  b1.blocking = null;
  op.pilot.chooseBlocks = () => new Map([[a, [b1, b2]]]);
  out = t.declareBlocks(g, new Map([[a, p]]));
  check(`…a two-creature block is kept`, out.get(a) && out.get(a).blockers.length === 2);
  check(`…the person's seat is told why: "${name} has menace: block it with two or more creatures"`, t.blockSetWhy(g, a, [b1]) === `${name} has menace: block it with two or more creatures` && t.blockSetWhy(g, a, [b1, b2]) === '', t.blockSetWhy(g, a, [b1]));
}

console.log('vigilance (702.20): attacking does not tap it');
for (const v of ['Faeburrow Elder', 'Enduring Vitality', 'Sun Titan']) {
  const { t, g, op, put } = pod([v, 'Hill Giant'], []);
  const a = put(g, v), h = put(g, 'Hill Giant');
  combat(t, g, [a, h], []);
  check(`${v} attacks and stays untapped; Hill Giant beside it is tapped`, !a.tapped && h.tapped, { a: a.tapped, h: h.tapped });
}

console.log('haste (702.10): attacks and uses {T} abilities the turn it comes under control');
for (const hs of ['Kiki-Jiki, Mirror Breaker', 'Ruby, Daring Tracker', 'Beastcaller Savant']) {
  const { t, g, op, put } = pod([hs, 'Hill Giant'], []);
  const a = put(g, hs, 'battlefield', true), h = put(g, 'Hill Giant', 'battlefield', true);
  check(`${hs} (just arrived) may attack; Hill Giant is summoning sick`, a.sick && g.cantAttackWhy(a) === null && g.cantAttackWhy(h) === 'summoning sick', [g.cantAttackWhy(a), g.cantAttackWhy(h)]);
  check(`…and may pay {T}`, g.canTapForCost(a) && !g.canTapForCost(h));
}
{ const { t, g, op, put } = pod(['Elvish Mystic'], []);
  const a = put(g, 'Elvish Mystic', 'battlefield', true);
  check('Elvish Mystic just arrived (no haste): its {T} mana ability waits', !g.canTapForCost(a)); }

console.log('defender (702.3): can\'t attack; can block');
for (const d of ['Wall of Omens', 'Sylvan Caryatid', 'Tree of Perdition']) {
  const { t, g, op, put } = pod([d], ['Hill Giant']);
  const a = put(g, d), h = put(op, 'Hill Giant');
  check(`${d}: "it has defender" when asked to attack, and can block Hill Giant`, g.cantAttackWhy(a) === 'it has defender' && t.canBlock(g, a, op, h), g.cantAttackWhy(a));
}

console.log('hexproof (702.11): no opponent\'s spell or ability may target it; its controller\'s may. Hexproof from <quality> (702.11d)');
{ // [card, a source an opponent controls that may NOT target it, one that may]
  const rows = [
    ['Invisible Stalker', 'Doom Blade', null], ['Sylvan Caryatid', 'Lightning Bolt', null], ['Slippery Bogbonder', 'Walking Ballista', null],
    ['Knight of Grace', 'Doom Blade', 'Lightning Bolt'], ['Garruk\'s Harbinger', 'Terror', 'Swords to Plowshares'], ['Sporeweb Weaver', 'Unsummon', 'Lightning Bolt'],
    ['General Ferrous Rokiric', 'Lightning Bolt', 'Putrefy'], ['Niv-Mizzet, Supreme', 'Doom Blade', 'Putrefy'],
    ['Breaker of Creation', 'Swords to Plowshares', 'Walking Ballista'], ['Elenda, Saint of Dusk', 'Doom Blade', 'Feed the Swarm'],
    ['Eradicator Valkyrie', 'Liliana of the Veil', 'Doom Blade'], ['Nevinyrral, Urborg Tyrant', 'Walking Ballista', 'Doom Blade'],
    ['Volatile Stormdrake', 'Oblivion Ring', 'Unsummon'],
    // POOLB (keyword:hexproof from): white, monocolored, multicolored
    ['Knight of Malice', 'Swords to Plowshares', 'Lightning Bolt'], ['Sphinx of the Guildpact', 'Lightning Bolt', 'Putrefy'], ['Niv-Mizzet, Guildpact', 'Putrefy', 'Lightning Bolt'],
  ];
  const BF = new Set(['Walking Ballista', 'Liliana of the Veil', 'Oblivion Ring']);   // abilities of a permanent; the rest are spells on the stack
  for (const [card, no, yes] of rows) {
    const { t, g, op, put } = pod([card], [no].concat(yes ? [yes] : []).concat(['Swords to Plowshares']));
    const x = put(g, card);
    const srcOf = n => { const s = op.you.library.concat(op.you.hand).find(c => c.def.name === n); if (BF.has(n)) { op.move(s, 'battlefield'); op.flush(); } else s.zone = 'stack'; return s; };
    const s1 = srcOf(no);
    check(`${card}: an opponent's ${no}${BF.has(no) ? ' (its ability)' : ''} can't target it`, !E.legalTarget(op, x, { src: s1 }), no);
    if (yes) { const s2 = srcOf(yes); check(`…an opponent's ${yes}${BF.has(yes) ? ' (its ability)' : ''} can`, E.legalTarget(op, x, { src: s2 }), yes); }
    const own = g.you.library.concat(g.you.hand).find(c => c.def.name === 'Swords to Plowshares') || null;
    if (!own) { const { t: t2, g: g2, put: put2 } = pod([card, 'Swords to Plowshares'], []); const x2 = put2(g2, card), s = g2.you.library.find(c => c.def.name === 'Swords to Plowshares'); s.zone = 'stack';
      check(`…its controller's own Swords to Plowshares can target it`, E.legalTarget(g2, x2, { src: s }), card); }
  }
}

console.log('indestructible (702.12): not destroyed by destroy or lethal damage; sacrifice, exile and 0 toughness still work');
for (const c of ['Brash Taunter', 'Toski, Bearer of Secrets', 'Avacyn, Angel of Hope']) {
  { const { t, g, op, put } = pod([c], []); const x = put(g, c);
    g.destroy(x); g.sba(); check(`${c}: destroy does nothing`, !dead(x), x.zone);
    x.damage = 99; g.dirty(); g.sba(); check(`…lethal damage marked: stays`, !dead(x), x.zone);
    x.damage = 0; g.addMod(x, { p: 0, t: -20, until: 'eot' }); g.dirty(); g.sba(); resolveAll(t); check(`…0 or less toughness: put into the graveyard (704.5f)`, x.zone === 'graveyard' || x.zone === 'command', x.zone); }
  { const { t, g, op, put } = pod([c], []); const x = put(g, c); g.sacrifice(x); resolveAll(t); check(`…sacrificed: gone`, dead(x), x.zone); }
  { const { t, g, op, put } = pod([c], []); const x = put(g, c); g.move(x, 'exile'); resolveAll(t); check(`…exiled: gone`, x.zone === 'exile', x.zone); }
}

console.log('flash (702.8): cast any time it could cast an instant');
for (const c of ['Orcish Bowmasters', 'Hullbreaker Horror', 'Faerie Mastermind', 'Opposition Agent']) {
  const { t, g, op, put } = pod([c, 'Hill Giant'], []);
  const x = put(g, c, 'hand'), h = put(g, 'Hill Giant', 'hand');
  t.active = op; op.phase = 'combat'; g.phase = 'main1';
  const why = o => { const w = legal.whyNotCast(g, o, 'hand'); return w && /sorcery-speed/.test(w) ? w : null; };
  check(`${c}: on an opponent's turn, no timing refusal; Hill Giant is told "sorcery-speed"`, why(x) === null && !!why(h), [why(x), why(h)]);
  check(`…legal.instantSpell reads the printed flash`, legal.instantSpell(g, x.def, x) && !legal.instantSpell(g, h.def, h));
}

console.log('ward (702.21): an opponent\'s spell or ability that targets it is countered unless that player pays the cost');
{
  const W = require('../engine2/sim/ward');
  // [warded card, rdKw cost text, the cost's kind, the opponent's spell]
  const rows = [
    ['Adrix and Nev, Twincasters', '{2}', 'mana', 'Swords to Plowshares'], ['Miirym, Sentinel Wyrm', '{2}', 'mana', 'Swords to Plowshares'], ['Kitesail Larcenist', '{1}', 'mana', 'Swords to Plowshares'],
    ['Hexing Squelcher', 'Pay 2 life', 'life', 'Swords to Plowshares'], ['Valgavoth, Harrower of Souls', 'Pay 2 life', 'life', 'Swords to Plowshares'], ['Sedgemoor Witch', 'Pay 3 life', 'life', 'Swords to Plowshares'],
    ['Maha, Its Feathers Night', 'Discard a card', 'discard', 'Swords to Plowshares'], ['Vein Ripper', 'Sacrifice a creature', 'sacrifice', 'Swords to Plowshares'], ['Gisa, the Hellraiser', '{2}, Pay 2 life', 'mana+life', 'Swords to Plowshares'],
    ['The Unagi of Kyoshi Island', 'Waterbend {4}', 'waterbend', 'Swords to Plowshares'],
  ];
  for (const [card, text, kind] of rows) {
    const d = sim.loadDeck(deckOf([card])).unique.find(x => x.name === card), v = d.rdKw && d.rdKw.ward;
    check(`${card}: ward read, cost "${text}" (${kind})`, v && !v.unread && v.costs && v.costs[0].text === text, v);
  }
  /** `op` (the payer) casts Swords to Plowshares at `x`; `payer` answers the ward question. */
  const castAt = (t, me, op, x, answer, extra) => {
    const sp = op.you.library.concat(op.you.hand).find(c => c.def.name === 'Swords to Plowshares');
    op.move(sp, 'hand');
    for (const n of extra || []) { const c = op.you.library.find(q => q.def.name === n); if (c) { op.move(c, 'battlefield'); c.sick = false; c.tapped = false; } }
    for (let i = 0; i < 4; i++) { const l = op.you.library.find(q => q.def.isLand); if (l) { op.move(l, 'battlefield'); l.tapped = false; } }
    op.flush(); op.dirty();
    const asked = [];
    op.pilot.payWard = (h, payable, info) => { asked.push(W.words(payable[0])); return answer ? payable[0] : null; };
    op.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === x).slice(0, n);
    op.pilot.chooseTargets = op.pilot.chooseEnemyTargets; op.pilot.chooseCreatures = op.pilot.chooseEnemyTargets; op.pilot.chooseOwnTargets = op.pilot.chooseEnemyTargets;
    t.active = op; op.phase = 'main1';
    const info = op.castable(sp, 'hand'); if (!info) return { asked, cast: false };
    op.cast(sp, info, { target: x }); resolveAll(t);
    return { asked, cast: true };
  };
  for (const [card, text, kind] of rows) {
    for (const pays of [true, false]) {
      const { t, g, op, put } = pod([card], ['Swords to Plowshares', 'Hill Giant', 'Elvish Mystic']);
      const x = put(g, card);
      const life0 = op.you.life, hand0 = op.you.hand.length;
      if (kind === 'discard') { const c = op.you.library.find(q => q.def.name === 'Elvish Mystic'); op.move(c, 'hand'); }   // a card to discard
      const r = castAt(t, g, op, x, pays, kind === 'sacrifice' ? ['Hill Giant'] : kind === 'waterbend' ? ['Elvish Mystic'] : null);
      const paid = kind === 'life' || kind === 'mana+life' ? op.you.life < life0 : kind === 'sacrifice' ? !op.bf.some(o => o.def.name === 'Hill Giant') : true;
      check(`${card}: the opponent is asked to pay ${text}; ${pays ? 'pays: the spell resolves (exiled)' : 'refuses: the spell is countered'}`,
        r.cast && r.asked.length === 1 && (pays ? x.zone === 'exile' && paid : x.zone === 'battlefield' && op.you.graveyard.some(c => c.def.name === 'Swords to Plowshares')), { cast: r.cast, asked: r.asked, zone: x.zone, life: op.you.life });
    }
  }
  { // its controller's own spell or ability: no ward trigger (an opponent's only); an opponent's: one
    const { t, g, op, put } = pod(['Kitesail Larcenist'], []);
    const x = put(g, 'Kitesail Larcenist'); const q0 = g.queue.length;
    W.trigger(g, [x], {}); const own = g.queue.length - q0;
    W.trigger(op, [x], {}); const theirs = g.queue.length - q0 - own;
    check('Kitesail Larcenist targeted by its own controller: no ward trigger; by an opponent: one', own === 0 && theirs === 1, { own, theirs });
  }
  { // the person's seat is asked (live/human.js payWard): refuses
    const { makeHumanPilot } = require('../engine2/live/human');
    const asked = [];
    const D = { ref: o => (o && o.def ? o.def.name : o), yesno: q => { asked.push(q.what + ':' + q.text); return false; }, pickOne: q => { asked.push(q.what); return q.options.length - 1; },
      ask: (q, m) => m(q.default), choose: q => [].concat(q.dflt || []), chooseTargetPlayer: () => ({ self: true }), chooseStack: () => null, priority: () => null, askNumber: q => q.dflt };
    const { t, g, op, put } = pod(['Hexing Squelcher'], ['Swords to Plowshares']);
    const x = put(g, 'Hexing Squelcher');
    const hp = makeHumanPilot(D); op.pilot.payWard = hp.payWard.bind(hp);
    const sp = op.you.library.find(c => c.def.name === 'Swords to Plowshares'); op.move(sp, 'hand');
    for (let i = 0; i < 2; i++) { const l = op.you.library.find(q => q.def.isLand); op.move(l, 'battlefield'); l.tapped = false; }
    op.flush(); op.dirty();
    op.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === x).slice(0, n); op.pilot.chooseTargets = op.pilot.chooseEnemyTargets; op.pilot.chooseCreatures = op.pilot.chooseEnemyTargets;
    t.active = op; const info = op.castable(sp, 'hand'); op.cast(sp, info, { target: x }); resolveAll(t);
    check('the person\'s seat is asked "Hexing Squelcher has ward. Pay 2 life?" and, refusing, the spell is countered', asked.some(a => /^ward:.*Hexing Squelcher has ward\. Pay 2 life\?/.test(a)) && x.zone === 'battlefield', { asked, zone: x.zone });
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
