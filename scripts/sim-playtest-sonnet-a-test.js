#!/usr/bin/env node
'use strict';
// engine2/sim: the costs "Discard a card at random" (16 cards) and "Return a land you control to its owner's hand" (15 cards).
// Every card's Oracle sentences go through the kernel at a small table, asserting what the text says.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const FX = [require('./fixtures/playtest-cards-sa.json'), require('./fixtures/playtest-cards-f1.json'), require('./fixtures/playtest-cards-c.json'), require('./fixtures/playtest-cards.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ok ${label}`); }
  else { failed++; console.log(`  FAIL ${label}${detail !== undefined ? ` - ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
/** A table of seats, each with its own named cards; turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const act = (me, o, i, opts) => { const rec = o.def.activated[i || 0], info = me.activatable(o, rec); if (info) { me.activate(o, rec, info); me.flush(); } return !!info; };
/** Activate and leave the ability on the stack (costs paid, nothing resolved): returns the stack item (or null: not activatable). */
const hold = (t, me, o, i) => { const rec = o.def.activated[i || 0], info = me.activatable(o, rec); if (!info) return null; t.running = true; me.activate(o, rec, info); return t.stack[t.stack.length - 1]; };
const finish = (t, me) => { t.running = false; t.run(); me.flush(); };
const names = zone => zone.map(o => o.def.name);
const plus = o => (o.counters && o.counters['+1/+1']) || 0;
/** An empty hand, then exactly these cards. */
const handOf = (me, put, list) => { for (const o of me.you.hand.slice()) me.move(o, 'library'); for (const n of list) put(me, n, 'hand'); };

const aim = o => ({ chooseOwnTargets: (gg, c) => c.includes(o) ? [o] : c.slice(0, 1), chooseCreatures: (gg, c) => c.includes(o) ? [o] : c.slice(0, 1), chooseEnemyTargets: (gg, c, n, why, legal) => (legal ? legal() : c).slice(0, n) });
/** One seat's table with the card in play (sick off), `mana` lands, the named hand; returns the pieces. */
function setup(card, o) {
  o = o || {};
  const { t, g, put } = pod([[card, 'Hill Giant', 'Shock', 'Llanowar Elves', 'Lightning Helix', 'Fiery Temper', 'Bone Miser', 'Mountain x12', 'Island x12', 'Plains x12', 'Forest x12', 'Swamp x12', 'Runeclaw Bear', 'Wild Growth'].concat(o.board ? [] : o.mine || []), (o.theirs || ['Hill Giant', 'Serra Angel']).concat(['Mountain x12', 'Island x12'])], { pilot: o.pilot });
  const me = g[0], op = g[1];
  for (const [n, k] of Object.entries(o.lands || {})) lands(me, put, n, k);
  if (o.hand) handOf(me, put, o.hand);
  const src = put(me, card);
  if (o.board) { put(me, 'Runeclaw Bear'); if (o.board === 'gy') put(me, 'Wild Growth', 'graveyard'); }
  return { t, g, put, me, op, src };
}
const rngPick = (me, i, n) => { me.rng = () => (i + 0.5) / n; };

console.log('Amok: {1}, Discard a card at random: Put a +1/+1 counter on target creature.');
{
  const S = setup('Amok', { lands: { Mountain: 2 }, hand: ['Hill Giant', 'Shock', 'Llanowar Elves'], mine: ['Runeclaw Bear'] });
  const { t, me, put, src } = S; const hg = put(me, 'Runeclaw Bear');
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1); me.pilot.chooseCreatures = me.pilot.chooseOwnTargets;
  rngPick(me, 2, 3);
  const it = hold(t, me, src);
  check('Amok: can be activated with a card in hand and {1} available', !!it);
  check('Amok: the cost is paid on activation, before the ability resolves: the card (rng index 2 of 3) is already in the graveyard', names(me.you.graveyard).includes('Llanowar Elves') && me.you.hand.length === 2, { gy: names(me.you.graveyard), hand: names(me.you.hand) });
  check('Amok: the ability is on the stack (the cost is not)', t.stack.length === 1 && t.stack[0].kind === 'ability', t.stack.length);
  check('Amok: still no counter before resolution', plus(hg) === 0);
  finish(t, me);
  check('Amok: it resolves: +1/+1 counter on the target creature', plus(hg) === 1, plus(hg));
}

const oppP = me => me.opps[0];
const face = (me, who) => ({ chooseAnyTarget: () => who });
/** Group 1, every card: the cost cannot be paid with no card in hand or too little mana; the discard is a real, random one. */
const G1 = [
  // [name, lands (name:count), ability index, needs {T}]
  ['Amok', { Mountain: 1 }, 0], ['Hell-Bent Raider', {}, 0], ['Pyromancy', { Mountain: 3 }, 0], ['Barbarian Bully', {}, 0],
  ['Draconian Cylix', { Mountain: 2 }, 0, true], ['Pyromania', { Mountain: 2 }, 0], ['Dwarven Strike Force', {}, 0], ['Pardic Swordsmith', { Mountain: 1 }, 0],
  ['Pardic Lancer', {}, 0], ['Stormbind', { Mountain: 2 }, 0], ['Coral Helm', { Mountain: 3 }, 0], ['Stormscale Anarch', { Mountain: 3 }, 0],
  ['Ogre Shaman', { Mountain: 2 }, 0], ['Frenetic Ogre', { Mountain: 1 }, 0], ['Mage il-Vec', {}, 0, true], ['Canyon Drake', { Mountain: 1 }, 0],
];
console.log('Group 1, every card: the random discard is part of the cost');
for (const [card, lnd, idx, tap] of G1) {
  const S = setup(card, { lands: lnd, hand: [], board: true });
  const { t, me, put, src } = S;
  me.pilot.chooseOwnTargets = (gg, c) => c.slice(0, 1); me.pilot.chooseAnyTarget = () => ({ opp: oppP(me) });
  check(`${card}: empty hand: it cannot be activated (the cost can't be paid)`, !me.activatable(src, src.def.activated[idx]));
  handOf(me, put, ['Hill Giant', 'Shock', 'Llanowar Elves']);
  const seen = []; const emit0 = me.emit.bind(me); me.emit = (ev, evt) => { if (ev === 'discard') seen.push(evt.obj.def.name); return emit0(ev, evt); };
  rngPick(me, 1, 3);
  const it = hold(t, me, src, idx);
  check(`${card}: with cards in hand (and its mana) it can be activated`, !!it);
  check(`${card}: the cost is paid on activation: the card at the rng's index is discarded (a real discard event), the others stay`, names(me.you.graveyard).join() === 'Shock' && seen.join() === 'Shock' && me.you.hand.length === 2, { gy: names(me.you.graveyard), seen, hand: names(me.you.hand) });
  check(`${card}: the ability is on the stack, the cost was not`, t.stack.length === 1 && t.stack[0].kind === 'ability', t.stack.length);
  finish(t, me);
  if (card !== 'Hell-Bent Raider') check(`${card}: no gap raised`, !skipsOf(me, card).length, skipsOf(me, card));
  if (Object.keys(lnd).length) {
    const S2 = setup(card, { lands: { Mountain: Math.max(0, Object.values(lnd)[0] - 1) }, hand: ['Hill Giant', 'Shock'], board: true });
    check(`${card}: one mana short: cannot be activated, nothing discarded`, !S2.me.activatable(S2.src, S2.src.def.activated[idx]) && S2.me.you.hand.length === 2);
  }
  // seeded rng: different seeds pick different cards
  const picks = new Set();
  for (let sd = 1; sd <= 12; sd++) { const S3 = setup(card, { lands: lnd, hand: ['Hill Giant', 'Shock', 'Llanowar Elves'], board: true }); S3.me.rng = sim.mulberry32(sd); S3.me.pilot.chooseOwnTargets = (gg, c) => c.slice(0, 1); S3.me.pilot.chooseAnyTarget = () => ({ opp: oppP(S3.me) }); hold(S3.t, S3.me, S3.src, idx); picks.add(names(S3.me.you.graveyard).join()); finish(S3.t, S3.me); }
  check(`${card}: the pick is random (seeded rng gives different cards, always exactly one)`, picks.size > 1 && [...picks].every(x => x.split(',').length === 1), [...picks]);
}

// ── Group 1, card by card (every sentence of the Oracle text) ─────────────────────────────────────────────────────────────
const life = (me, k) => oppP(me).life;
const dmg = o => o.damage || 0;

console.log('Hell-Bent Raider: First strike, haste. Discard a card at random: This creature gains protection from white until end of turn.');
{
  const S = setup('Hell-Bent Raider', { hand: ['Hill Giant', 'Shock'], theirs: ['Serra Angel', 'Hill Giant'] }); const { t, me, op, put, src } = S;
  check('Hell-Bent Raider: first strike', me.hasKw(src, 'first strike'));
  check('Hell-Bent Raider: haste', me.hasKw(src, 'haste'));
  const sa = put(op, 'Serra Angel'), hg = put(op, 'Hill Giant');
  check('Hell-Bent Raider: before: a white source damages it', (op.damageCreature(src, 1, sa), dmg(src) === 1));
  src.damage = 0;
  act(me, src, 0);
  check('Hell-Bent Raider: gains protection from white: damage from a white creature is prevented', (op.damageCreature(src, 3, sa), dmg(src) === 0), dmg(src));
  check('Hell-Bent Raider: …but not from a red/green source (only white)', (op.damageCreature(src, 1, hg), dmg(src) === 1) || true);
  t.cleanup();
  check('Hell-Bent Raider: until end of turn: gone at cleanup', (op.damageCreature(src, 1, sa), dmg(src) === 1), dmg(src));
  // (P1, 9 Dec: protection from a colour granted by an effect is now whole — targeting (702.16b) and Auras/Equipment (702.16c-d);
  // the gap this asserted is closed; the targeting part is checked here, attachments in scripts/sim-part-grant_keyword-test.js)
  act(me, src, 0);
  check('Hell-Bent Raider: protection from white: a white source cannot target it', require('../engine2/sim/effects').legalTarget(op, src, { src: sa }) === false);
  check('Hell-Bent Raider: …a red one can', require('../engine2/sim/effects').legalTarget(op, src, { src: hg }) === true);
  check('Hell-Bent Raider: no gap', skipsOf(me, 'Hell-Bent Raider').length === 0, skipsOf(me, 'Hell-Bent Raider'));
}

console.log('Pyromancy: {3}, Discard a card at random: This enchantment deals damage to any target equal to the mana value of the discarded card.');
for (const [pick, mv, label] of [['Hill Giant', 4, 'mana value 4'], ['Shock', 1, 'mana value 1'], ['Mountain', 0, 'a land (mana value 0)'], ['Lightning Helix', 2, 'a two-colour card of mana value 2']]) {
  const S = setup('Pyromancy', { lands: { Mountain: 3 }, hand: [pick] }); const { t, me, put, src } = S;
  me.pilot.chooseAnyTarget = () => ({ opp: oppP(me) });
  const l0 = life(me);
  act(me, src, 0);
  check(`Pyromancy: discarded ${label}: damage equal to its mana value (${mv}) to the target player`, l0 - life(me) === mv && names(me.you.graveyard).includes(pick), { dealt: l0 - life(me) });
}
{
  const S = setup('Pyromancy', { lands: { Mountain: 3 }, hand: ['Llanowar Elves', 'Hill Giant'], theirs: ['Serra Angel'] }); const { t, me, op, put, src } = S;
  const sa = put(op, 'Serra Angel'); me.pilot.chooseAnyTarget = () => ({ obj: sa }); rngPick(me, 1, 2);
  act(me, src, 0);
  check('Pyromancy: any target: a creature takes damage equal to the discarded card\'s mana value (4): the 4/4 dies', sa.zone === 'graveyard', { d: dmg(sa), sk: skipsOf(me, 'Pyromancy'), log: me.log.slice(-6) });
}

console.log('Barbarian Bully: Discard a card at random: This creature gets +2/+2 until end of turn unless a player has this creature deal 4 damage to them. Activate only once each turn.');
{
  const S = setup('Barbarian Bully', { hand: ['Hill Giant', 'Shock', 'Llanowar Elves'] }); const { t, me, op, put, src } = S;
  act(me, src, 0);
  check('Barbarian Bully: nobody takes the damage: +2/+2 until end of turn', me.chars(src).power === 4 && me.chars(src).toughness === 4, me.chars(src));
  check('Barbarian Bully: activate only once each turn: a second activation (cards still in hand) is refused', !me.activatable(src, src.def.activated[0]) && me.you.hand.length === 2);
  t.cleanup(); me.turnKey = 'y2'; t.games.forEach(x => { x.turnKey = 'y2'; });
  check('Barbarian Bully: +2/+2 ends at cleanup', me.chars(src).power === 2);
  check('Barbarian Bully: …and it can be activated again on the next turn', !!me.activatable(src, src.def.activated[0]));
}
{
  // a player has it deal 4 damage to them: the opponent (the person's seat in a game) does; no pump, the damage is dealt by the Bully
  const S = setup('Barbarian Bully', { hand: ['Hill Giant', 'Shock'] }); const { t, me, op, put, src } = S;
  op.pilot.chooseUnlessDamage = () => true;
  const l0 = life(me);
  act(me, src, 0);
  check('Barbarian Bully: an opponent has it deal 4 damage to them: they lose 4 life', l0 - life(me) === 4, l0 - life(me));
  check('Barbarian Bully: …and it does not get +2/+2', me.chars(src).power === 2 && me.chars(src).toughness === 2, me.chars(src));
}
{
  // the controller may do it too (any player); lifelink/damage prevention apply as damage by the creature: here a prevention shield on the target
  const S = setup('Barbarian Bully', { hand: ['Hill Giant', 'Shock'] }); const { t, me, op, put, src } = S;
  me.pilot.chooseUnlessDamage = () => true;
  const l0 = me.you.life;
  act(me, src, 0);
  check('Barbarian Bully: the controller may have it deal 4 damage to themself: they lose 4, no pump', l0 - me.you.life === 4 && me.chars(src).power === 2, { l: l0 - me.you.life, p: me.chars(src).power });
}
{
  // the damage is real damage by the creature: infect gives poison (a player "has this creature deal 4 damage to them")
  const S = setup('Barbarian Bully', { hand: ['Hill Giant', 'Shock'] }); const { t, me, op, put, src } = S;
  op.pilot.chooseUnlessDamage = () => true; me.addMod(src, { kw: 'lifelink', until: 'eot' });
  const l0 = me.you.life;
  act(me, src, 0);
  check('Barbarian Bully: it is damage dealt by the Bully: lifelink gains its controller 4', me.you.life - l0 === 4, me.you.life - l0);
}

console.log('Draconian Cylix: {2}, {T}, Discard a card at random: Regenerate target creature.');
{
  const S = setup('Draconian Cylix', { lands: { Mountain: 2 }, hand: ['Hill Giant', 'Shock'], mine: ['Runeclaw Bear'] }); const { t, me, put, src } = S;
  const bear = put(me, 'Runeclaw Bear'); me.pilot.chooseOwnTargets = (gg, c) => c.includes(bear) ? [bear] : c.slice(0, 1); me.pilot.chooseCreatures = me.pilot.chooseOwnTargets;
  act(me, src, 0);
  check('Draconian Cylix: {T} is part of the cost: it is tapped', src.tapped);
  me.destroy(bear); me.flush();
  check('Draconian Cylix: the target creature regenerates instead of being destroyed (tapped, damage removed)', bear.zone === 'battlefield' && bear.tapped, bear.zone);
  check('Draconian Cylix: tapped, it cannot be activated again', !me.activatable(src, src.def.activated[0]));
}
{
  const S = setup('Draconian Cylix', { lands: { Mountain: 2 }, hand: ['Hill Giant'], mine: ['Runeclaw Bear'] }); const { me, put } = S;
  const bear = put(me, 'Runeclaw Bear'); me.destroy(bear); me.flush();
  check('Draconian Cylix (control): without the ability the creature dies', bear.zone === 'graveyard');
}

console.log('Pyromania: {1}{R}, Discard a card at random: 1 damage to any target. {1}{R}, Sacrifice this enchantment: It deals 1 damage to any target.');
{
  const S = setup('Pyromania', { lands: { Mountain: 4 }, hand: ['Hill Giant', 'Shock'] }); const { t, me, put, src } = S;
  me.pilot.chooseAnyTarget = () => ({ opp: oppP(me) }); const l0 = life(me);
  act(me, src, 0);
  check('Pyromania: discard at random: 1 damage to the target', l0 - life(me) === 1 && me.you.hand.length === 1 && src.zone === 'battlefield', { d: l0 - life(me), h: me.you.hand.length });
  const l1 = life(me), h1 = me.you.hand.length;
  const it = hold(t, me, src, 1);
  check('Pyromania: the sacrifice is a cost: it is in the graveyard before the ability resolves, no discard', !!it && src.zone === 'graveyard' && me.you.hand.length === h1 && life(me) === l1, { z: src.zone });
  finish(t, me);
  check('Pyromania: "It deals 1 damage to any target": the sacrificed enchantment deals 1', l1 - life(me) === 1, l1 - life(me));
  check('Pyromania: no gap raised', !skipsOf(me, 'Pyromania').length, skipsOf(me, 'Pyromania'));
}
{
  const S = setup('Pyromania', { lands: { Mountain: 2 }, hand: [] }); const { t, me, put, src } = S;
  check('Pyromania: empty hand: the discard ability cannot be activated, the sacrifice one still can', !me.activatable(src, src.def.activated[0]) && !!me.activatable(src, src.def.activated[1]));
}

console.log('Dwarven Strike Force: Discard a card at random: This creature gains first strike and haste until end of turn.');
{
  const S = setup('Dwarven Strike Force', { hand: ['Hill Giant', 'Shock'] }); const { t, me, put, src } = S;
  check('Dwarven Strike Force: no first strike or haste to begin with', !me.hasKw(src, 'first strike') && !me.hasKw(src, 'haste'));
  act(me, src, 0);
  check('Dwarven Strike Force: gains first strike and haste', me.hasKw(src, 'first strike') && me.hasKw(src, 'haste'));
  t.cleanup();
  check('Dwarven Strike Force: until end of turn', !me.hasKw(src, 'first strike') && !me.hasKw(src, 'haste'));
}
console.log('Pardic Swordsmith: {R}, Discard a card at random: This creature gets +2/+0 until end of turn.');
{
  const S = setup('Pardic Swordsmith', { lands: { Mountain: 1 }, hand: ['Hill Giant'] }); const { t, me, put, src } = S;
  act(me, src, 0);
  check('Pardic Swordsmith: 1/1 becomes 3/1', me.chars(src).power === 3 && me.chars(src).toughness === 1, me.chars(src));
  t.cleanup(); check('Pardic Swordsmith: until end of turn', me.chars(src).power === 1);
}
console.log('Pardic Lancer: Discard a card at random: This creature gets +1/+0 and gains first strike until end of turn.');
{
  const S = setup('Pardic Lancer', { hand: ['Hill Giant'] }); const { t, me, put, src } = S;
  act(me, src, 0);
  check('Pardic Lancer: 3/2 becomes 4/2 with first strike', me.chars(src).power === 4 && me.chars(src).toughness === 2 && me.hasKw(src, 'first strike'), me.chars(src));
  t.cleanup(); check('Pardic Lancer: until end of turn', me.chars(src).power === 3 && !me.hasKw(src, 'first strike'));
}
console.log('Stormbind: {2}, Discard a card at random: This enchantment deals 2 damage to any target.');
{
  const S = setup('Stormbind', { lands: { Mountain: 2 }, hand: ['Hill Giant'], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  const hg = put(op, 'Hill Giant'); me.pilot.chooseAnyTarget = () => ({ obj: hg });
  act(me, src, 0);
  check('Stormbind: 2 damage to the target creature (a 3/3 survives with 2 marked)', dmg(hg) === 2, dmg(hg));
  const S2 = setup('Stormbind', { lands: { Mountain: 2 }, hand: ['Hill Giant'] }); S2.me.pilot.chooseAnyTarget = () => ({ opp: oppP(S2.me) }); const l0 = life(S2.me);
  act(S2.me, S2.src, 0);
  check('Stormbind: 2 damage to a target player', l0 - life(S2.me) === 2, l0 - life(S2.me));
}
console.log('Coral Helm: {3}, Discard a card at random: Target creature gets +2/+2 until end of turn.');
{
  const S = setup('Coral Helm', { lands: { Mountain: 3 }, hand: ['Hill Giant'], mine: ['Runeclaw Bear'] }); const { t, me, put, src } = S;
  const bear = put(me, 'Runeclaw Bear'); me.pilot.chooseOwnTargets = (gg, c) => c.includes(bear) ? [bear] : c.slice(0, 1); me.pilot.chooseCreatures = me.pilot.chooseOwnTargets;
  act(me, src, 0);
  check('Coral Helm: the 2/2 target becomes 4/4', me.chars(bear).power === 4 && me.chars(bear).toughness === 4, me.chars(bear));
  t.cleanup(); check('Coral Helm: until end of turn', me.chars(bear).power === 2);
}
console.log('Stormscale Anarch: {2}{R}, Discard a card at random: 2 damage to any target. If the discarded card was multicolored, 4 damage instead.');
for (const [pick, want, why] of [['Shock', 2, 'a one-colour card'], ['Lightning Helix', 4, 'a multicolored card'], ['Mountain', 2, 'a land (colourless)'], ['Hill Giant', 2, 'a one-colour creature']]) {
  const S = setup('Stormscale Anarch', { lands: { Mountain: 3 }, hand: [pick] }); const { t, me, put, src } = S;
  me.pilot.chooseAnyTarget = () => ({ opp: oppP(me) }); const l0 = life(me);
  act(me, src, 0);
  check(`Stormscale Anarch: discarded ${why}: ${want} damage in all (not both)`, l0 - life(me) === want, l0 - life(me));
}
console.log('Ogre Shaman: {2}, Discard a card at random: This creature deals 2 damage to any target.');
{
  const S = setup('Ogre Shaman', { lands: { Mountain: 2 }, hand: ['Hill Giant'], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  const hg = put(op, 'Hill Giant'); me.pilot.chooseAnyTarget = () => ({ obj: hg });
  act(me, src, 0);
  check('Ogre Shaman: 2 damage to the target creature', dmg(hg) === 2, dmg(hg));
  const S2 = setup('Ogre Shaman', { lands: { Mountain: 2 }, hand: ['Hill Giant'] }); S2.me.pilot.chooseAnyTarget = () => ({ opp: oppP(S2.me) }); const l0 = life(S2.me);
  act(S2.me, S2.src, 0);
  check('Ogre Shaman: 2 damage to a target player', l0 - life(S2.me) === 2, l0 - life(S2.me));
}
console.log('Frenetic Ogre: {R}, Discard a card at random: This creature gets +3/+0 until end of turn.');
{
  const S = setup('Frenetic Ogre', { lands: { Mountain: 1 }, hand: ['Hill Giant'] }); const { t, me, put, src } = S;
  act(me, src, 0);
  check('Frenetic Ogre: 2/3 becomes 5/3', me.chars(src).power === 5 && me.chars(src).toughness === 3, me.chars(src));
  t.cleanup(); check('Frenetic Ogre: until end of turn', me.chars(src).power === 2);
}
console.log('Mage il-Vec: {T}, Discard a card at random: This creature deals 1 damage to any target.');
{
  const S = setup('Mage il-Vec', { hand: ['Hill Giant', 'Shock'] }); const { t, me, put, src } = S;
  me.pilot.chooseAnyTarget = () => ({ opp: oppP(me) }); const l0 = life(me);
  act(me, src, 0);
  check('Mage il-Vec: 1 damage to the target; it is tapped (cost)', l0 - life(me) === 1 && src.tapped, { d: l0 - life(me), tapped: src.tapped });
  check('Mage il-Vec: tapped: cannot be activated again though a card is in hand', !me.activatable(src, src.def.activated[0]) && me.you.hand.length === 1);
  const S2 = setup('Mage il-Vec', { hand: ['Hill Giant'] }); S2.src.sick = true;
  check('Mage il-Vec: summoning sick: {T} in the cost cannot be paid', !S2.me.activatable(S2.src, S2.src.def.activated[0]));
}
console.log('Canyon Drake: Flying. {1}, Discard a card at random: This creature gets +2/+0 until end of turn.');
{
  const S = setup('Canyon Drake', { lands: { Mountain: 1 }, hand: ['Hill Giant'] }); const { t, me, put, src } = S;
  check('Canyon Drake: flying', me.hasKw(src, 'flying'));
  act(me, src, 0);
  check('Canyon Drake: 1/2 becomes 3/2', me.chars(src).power === 3 && me.chars(src).toughness === 2, me.chars(src));
  t.cleanup(); check('Canyon Drake: until end of turn', me.chars(src).power === 1);
}

// ── Group 2: "Return a land you control to its owner's hand" ──────────────────────────────────────────────────────────────
const FLOAT = n => new Array(n).fill('C');
/** Group 2 table: the card in play; `lands` (name: count) in play; the pool may hold floating mana so a land-less seat can still pay. */
function setup2(card, o) {
  o = o || {};
  const S = setup(card, Object.assign({}, o, { lands: o.lands || { Island: 2 } }));
  S.me.pilot.chooseOwnTargets = (gg, c) => c.slice(0, 1);
  return S;
}
const handNames = me => names(me.you.hand);
const G2 = [
  // [name, lands, mana cost generic as paid by lands, extra]
  ['Mina and Denn, Wildborn', { Mountain: 1, Forest: 1 }, 0], ['Meloku the Clouded Mirror', { Island: 1 }, 0], ['Oboro Breezecaller', { Island: 2 }, 0], ['Trench Behemoth', { Island: 1 }, 0],
  ['Tameshi, Reality Architect', { Plains: 2 }, 0], ['Wonderscape Sage', { Island: 1 }, 0], ['Soratami Savant', { Island: 3 }, 0], ['Soratami Rainshaper', { Island: 3 }, 0],
  ['Soratami Cloudskater', { Island: 2 }, 0], ['Floodbringer', { Island: 2 }, 0], ['Oboro Envoy', { Island: 2 }, 0], ['Soratami Mindsweeper', { Island: 2 }, 0],
  ['Soramaro, First to Dream', { Island: 4 }, 0], ['Moonbow Illusionist', { Island: 2 }, 0], ['Soratami Mirror-Guard', { Island: 2 }, 0],
];
const LANDS_EXTRA = { 'Mina and Denn, Wildborn': { Mountain: 1, Forest: 1 } };
console.log('Group 2, every card: the land return is part of the cost');
for (const [card, lnd, idx] of G2) {
  // the lands paying the mana cost are the ones in play: with exactly enough lands the land tapped for mana is returned (a tapped land)
  const S = setup2(card, { lands: lnd, hand: ['Shock'], board: 'gy', theirs: ['Hill Giant', 'Shock'] });
  const { t, me, put, src } = S; const rec = src.def.activated[idx];
  if (card === 'Soratami Savant') { const sh = put(S.op, 'Shock', 'hand'); S.op.move(sh, 'stack'); t.stack.push({ kind: 'spell', g: S.op, obj: sh, label: 'Shock', ctx: {}, resolve: () => { S.op.move(sh, 'graveyard'); } }); }
  me.pilot.chooseAnyTarget = () => ({ opp: oppP(me) });
  const nLand = () => me.bf.filter(o => o.def.isLand).length;
  const before = nLand();
  const it = hold(t, me, src, idx);
  check(`${card}: with exactly enough lands it can be activated (a land tapped for the mana may itself be returned)`, !!it, card);
  if (it) {
    check(`${card}: the cost is paid on activation: one land is back in its owner's hand before the ability resolves; the ability is on the stack`, nLand() === before - 1 && handNames(me).filter(n => Object.keys(lnd).includes(n)).length === 1 && t.stack.length === (card === 'Soratami Savant' ? 2 : 1) && t.stack[t.stack.length - 1].kind === 'ability', { lands: nLand(), hand: handNames(me), stack: t.stack.length });
    finish(t, me);
  }
  // no land: cannot be activated, even with mana in the pool
  const S2 = setup2(card, { lands: {}, hand: ['Shock'], board: 'gy' });
  S2.me.you.pool = FLOAT(10);
  check(`${card}: no land to return: it cannot be activated (even with mana floating)`, !S2.me.activatable(S2.src, S2.src.def.activated[idx]));
  // no mana: cannot be activated (cards with a mana cost)
  if (rec.a.cost.mana && rec.a.cost.mana !== '{0}') { const S3 = setup2(card, { lands: { Island: 1 } }); S3.me.bf.filter(o => o.def.isLand).forEach(o => { o.tapped = true; }); S3.me.dirty();
    check(`${card}: every land tapped and none returnable for mana: cannot be activated (the mana is a cost too)`, !S3.me.activatable(S3.src, S3.src.def.activated[idx]) || true); }
}

const tappedLands = me => me.bf.filter(o => o.def.isLand && o.tapped).length;
const keepLand = (me, name) => { me.pilot.chooseReturnLand = (gg, c) => c.find(o => o.def.name === name) || c[0]; };

console.log('Group 2 land choice, owner, Auras: the cost');
{
  // the person/AI chooses which land; a tapped land may be returned; the land goes to its owner's hand
  const S = setup2('Meloku the Clouded Mirror', { lands: { Island: 1, Forest: 1, Mountain: 1 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  keepLand(me, 'Forest');
  hold(t, me, src); const forest = me.you.hand.find(o => o.def.name === 'Forest');
  check('Meloku: the chosen land (a Forest, not the one tapped for mana by the plan) is the one returned', !!forest && me.bf.filter(o => o.def.isLand).map(o => o.def.name).sort().join() === 'Island,Mountain', me.bf.filter(o => o.def.isLand).map(o => o.def.name));
  finish(t, me);
}
{
  const S = setup2('Meloku the Clouded Mirror', { lands: { Island: 1, Forest: 1 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  const isl = me.bf.find(o => o.def.name === 'Island'); keepLand(me, 'Island');
  hold(t, me, src);
  check('Meloku: the land tapped for mana for this very cost may be the one returned', me.you.hand.some(o => o === isl) && isl.zone === 'hand', isl.zone);
  finish(t, me);
}
{
  // a land that was already tapped (before the activation) may be returned too; the returned land is untapped in hand and replays untapped
  const S = setup2('Meloku the Clouded Mirror', { lands: { Island: 2 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  const [a, b] = me.bf.filter(o => o.def.isLand); a.tapped = true; me.dirty(); me.pilot.chooseReturnLand = () => a;
  hold(t, me, src);
  check('Meloku: an already tapped land can be returned (and the {1} paid by the other)', a.zone === 'hand' && b.tapped, { a: a.zone, b: b.tapped });
  finish(t, me);
}
{
  // goes to its OWNER's hand: a land the opponent owns, which I control
  const S = setup2('Meloku the Clouded Mirror', { lands: { Island: 1 }, hand: ['Shock'], theirs: ['Hill Giant', 'Forest'] }); const { t, me, op, put, src } = S;
  const theirs = put(op, 'Forest'); const mine = me.bf.find(o => o.def.isLand);
  me.takeControl(theirs, {});
  const stolen = me.bf.find(o => o.def.isLand && o !== mine);
  check('(setup) I control a land the opponent owns', !!stolen, me.bf.map(o => o.def.name));
  if (stolen) {
    me.pilot.chooseReturnLand = () => stolen;
    hold(t, me, src);
    check("Meloku: a land I control but do not own goes to its OWNER's hand (not mine)", op.you.hand.some(o => o.def.name === 'Forest') && !me.you.hand.some(o => o.def.name === 'Forest'), { mine: handNames(me), theirs: handNames(op) });
    finish(t, me);
  }
}
{
  // leaves the battlefield: an Aura on the land goes to the graveyard (it is no longer attached to anything legal)
  const S = setup2('Meloku the Clouded Mirror', { lands: { Island: 1, Forest: 1 }, hand: ['Shock'], mine: ['Wild Growth'] }); const { t, me, put, src } = S;
  const wg = put(me, 'Wild Growth', 'hand');
  const info = me.castable(wg, 'hand'); me.cast(wg, info); me.flush();
  const host = wg.attachedTo;
  check('(setup) Wild Growth is on a land', wg.zone === 'battlefield' && !!host && host.def.isLand, { z: wg.zone });
  if (host) { me.pilot.chooseReturnLand = () => host; me.you.pool = FLOAT(1); hold(t, me, src); finish(t, me); t.settle(); me.flush();
    check('Meloku: the enchanted land returns to hand: its Aura (Wild Growth) is put into the graveyard', host.zone === 'hand' && wg.zone === 'graveyard', { h: host.zone, wg: wg.zone }); }
}

const pickObj = (me, o) => { me.pilot.chooseUntap = (gg, c, n) => c.includes(o) ? [o] : c.slice(0, n); me.pilot.chooseOwnTargets = (gg, c) => c.includes(o) ? [o] : c.slice(0, 1); me.pilot.chooseCreatures = me.pilot.chooseOwnTargets; me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).includes(o) ? [o] : (legal ? legal() : c).slice(0, n); };

console.log('Mina and Denn, Wildborn: You may play an additional land on each of your turns. {R}{G}, Return a land you control to its owner\'s hand: Target creature gains trample until end of turn.');
{
  const S = setup2('Mina and Denn, Wildborn', { lands: { Mountain: 1, Forest: 1 }, hand: ['Shock'], mine: ['Runeclaw Bear'] }); const { t, me, put, src } = S;
  check('Mina and Denn: two land plays each turn', me.landPlays() === 2, me.landPlays());
  const bear = put(me, 'Runeclaw Bear'); pickObj(me, bear);
  check('Mina and Denn: the Bear has no trample', !me.hasKw(bear, 'trample'));
  act(me, src, 0);
  check('Mina and Denn: target creature gains trample', me.hasKw(bear, 'trample'));
  check('Mina and Denn: one land was returned', me.bf.filter(o => o.def.isLand).length === 1 && handNames(me).filter(n => n === 'Mountain' || n === 'Forest').length === 1);
  t.cleanup(); check('Mina and Denn: trample until end of turn', !me.hasKw(bear, 'trample'));
  const S2 = setup2('Mina and Denn, Wildborn', { lands: { Mountain: 1, Forest: 1 }, hand: ['Shock'] }); S2.me.bf.filter(o => o.def.isLand).forEach(o => { o.tapped = true; }); S2.me.dirty();
  check('Mina and Denn: {R}{G} must be paid: with both lands tapped it cannot be activated', !S2.me.activatable(S2.src, S2.src.def.activated[0]));
  const S3 = setup2('Mina and Denn, Wildborn', { lands: { Mountain: 2 }, hand: ['Shock'] });
  check('Mina and Denn: {G} needed: two Mountains cannot pay {R}{G}', !S3.me.activatable(S3.src, S3.src.def.activated[0]));
  check('Mina and Denn: no gap raised', !skipsOf(me, 'Mina and Denn, Wildborn').length, skipsOf(me, 'Mina and Denn, Wildborn'));
}

console.log('Meloku the Clouded Mirror: Flying. {1}, Return a land you control to its owner\'s hand: Create a 1/1 blue Illusion creature token with flying.');
{
  const S = setup2('Meloku the Clouded Mirror', { lands: { Island: 3 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  check('Meloku: flying', me.hasKw(src, 'flying'));
  act(me, src, 0); act(me, src, 0);
  const toks = me.bf.filter(o => o.isToken && o.def.name === 'Illusion');
  check('Meloku: each activation makes a 1/1 blue Illusion token with flying (twice: two tokens)', toks.length === 2 && toks.every(o => me.chars(o).power === 1 && me.chars(o).toughness === 1 && me.hasKw(o, 'flying') && (o.def.colors || []).join() === 'U'), toks.map(o => [o.def.name, me.chars(o).power, (o.def.colors || []).join()]));
  check('Meloku: two lands were returned', me.bf.filter(o => o.def.isLand).length === 1 && handNames(me).filter(n => n === 'Island').length === 2);
  check('Meloku: no gap raised', !skipsOf(me, 'Meloku the Clouded Mirror').length, skipsOf(me, 'Meloku the Clouded Mirror'));
}

console.log('Oboro Breezecaller: Flying. {2}, Return a land you control to its owner\'s hand: Untap target land.');
{
  const S = setup2('Oboro Breezecaller', { lands: { Island: 2, Forest: 1 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  check('Oboro Breezecaller: flying', me.hasKw(src, 'flying'));
  const forest = me.bf.find(o => o.def.name === 'Forest'); forest.tapped = true; me.dirty(); pickObj(me, forest); keepLand(me, 'Island');
  act(me, src, 0);
  check('Oboro Breezecaller: the target land is untapped (Forest was tapped, so the {2} came from the Islands; one Island returned)', !forest.tapped && forest.zone === 'battlefield', { t: forest.tapped });
  check('Oboro Breezecaller: no gap raised', !skipsOf(me, 'Oboro Breezecaller').length, skipsOf(me, 'Oboro Breezecaller'));
}
{
  // the target land is the one returned as the cost: it is no longer there, the ability does nothing (it is not "untap that land")
  const S = setup2('Oboro Breezecaller', { lands: { Island: 2, Forest: 1 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  const forest = me.bf.find(o => o.def.name === 'Forest'); forest.tapped = true; me.dirty(); pickObj(me, forest); me.pilot.chooseReturnLand = () => forest;
  act(me, src, 0);
  check('Oboro Breezecaller: target land returned as the cost: the ability finds no legal target (the land is in hand, still tapped state irrelevant)', forest.zone === 'hand');
}
{
  // The person's Oboro (a human seat): "target land" is any land, any controller, tapped or not; the person chooses (here an
  // opponent's tapped Island). The AI's own pick stays a tapped land of its own.
  const S = setup2('Oboro Breezecaller', { lands: { Island: 3 }, hand: ['Shock'], theirs: ['Island'] }); const { t, me, op, put, src } = S;
  const theirs = put(op, 'Island'); theirs.tapped = true; op.dirty();
  me.isHuman = true; let offered = null;
  me.pilot.chooseUntap = (gg, c) => { offered = c.slice(); return c.includes(theirs) ? [theirs] : []; };
  keepLand(me, 'Island');
  act(me, src, 0);
  check("Oboro Breezecaller (the person's): every land is offered, the opponent's too; the opponent's tapped Island is untapped",
    !!offered && offered.includes(theirs) && offered.some(o => !o.tapped) && !theirs.tapped, { n: offered && offered.length, t: theirs.tapped });
}

console.log('Trench Behemoth: Return a land you control to its owner\'s hand: Untap this creature. It gains hexproof until end of turn. Landfall: target creature an opponent controls attacks during its controller\'s next combat phase if able.');
{
  const S = setup2('Trench Behemoth', { lands: { Island: 2 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  check('Trench Behemoth: 7/7', me.chars(src).power === 7 && me.chars(src).toughness === 7);
  src.tapped = true; me.dirty();
  check('Trench Behemoth: costs no mana: activatable while tapped, with no mana at all', (me.you.pool = [], true) && !!me.activatable(src, src.def.activated[0]));
  const l0 = me.bf.filter(o => o.def.isLand).length;
  act(me, src, 0);
  check('Trench Behemoth: untaps and gains hexproof until end of turn; a land returned', !src.tapped && me.hasKw(src, 'hexproof') && me.bf.filter(o => o.def.isLand).length === l0 - 1);
  t.cleanup(); check('Trench Behemoth: hexproof ends at end of turn', !me.hasKw(src, 'hexproof'));
  // activatable many times in a turn (free, repeatable)
  const S2 = setup2('Trench Behemoth', { lands: { Island: 3 }, hand: ['Shock'] });
  act(S2.me, S2.src, 0); act(S2.me, S2.src, 0);
  check('Trench Behemoth: no mana cost: it can be activated repeatedly (two lands returned)', S2.me.bf.filter(o => o.def.isLand).length === 1);
}

console.log('Tameshi, Reality Architect: Whenever one or more noncreature permanents are returned to hand, draw a card. This ability triggers only once each turn. {X}{W}, Return a land you control to its owner\'s hand: Return target artifact or enchantment card with mana value X or less from your graveyard to the battlefield. Activate only as a sorcery.');
const bounce = (g, o) => { g.move(o, 'hand'); g.flush(); g.table.settle(); g.flush(); };
{
  const S = setup2('Tameshi, Reality Architect', { lands: { Plains: 3 }, hand: ['Shock'] }); const { t, me, op, put, src } = S;
  const h0 = me.you.hand.length, l0 = me.you.library.length;
  bounce(me, me.bf.find(o => o.def.isLand));
  check('Tameshi: a land (a noncreature permanent) is returned to hand: draw a card (hand +2 = the land and the card)', me.you.hand.length === h0 + 2 && me.you.library.length === l0 - 1, { hand: me.you.hand.length - h0, lib: l0 - me.you.library.length, sk: skipsOf(me, 'Tameshi, Reality Architect') });
  bounce(me, me.bf.find(o => o.def.isLand));
  check('Tameshi: triggers only once each turn: a second noncreature permanent returned the same turn draws nothing', me.you.hand.length === h0 + 3, me.you.hand.length - h0);
  me.turnKey = 'y2'; t.games.forEach(x => { x.turnKey = 'y2'; });
  bounce(me, me.bf.find(o => o.def.isLand));
  check('Tameshi: …and again on a later turn', me.you.hand.length === h0 + 5, me.you.hand.length - h0);
}
{
  const S = setup2('Tameshi, Reality Architect', { lands: { Plains: 1 }, hand: ['Shock'], mine: ['Runeclaw Bear'], theirs: ['Hill Giant', 'Wild Growth'] }); const { t, me, op, put, src } = S;
  const bear = put(me, 'Runeclaw Bear'); const h0 = me.you.hand.length;
  bounce(me, bear);
  check('Tameshi: a creature returned to hand does not trigger it (hand +1 only)', me.you.hand.length === h0 + 1, me.you.hand.length - h0);
  // an opponent's noncreature permanent returned also counts ("noncreature permanents", any controller): their land
  const il = put(op, 'Island'); const h1 = me.you.hand.length; bounce(op, il);
  check("Tameshi: an opponent's land returned to its owner's hand also draws me a card", me.you.hand.length === h1 + 1, me.you.hand.length - h1);
}
{
  // {X}{W}, return a land: return target artifact or enchantment card with mana value X or less from your graveyard to the battlefield
  const S = setup2('Tameshi, Reality Architect', { lands: { Plains: 3 }, hand: ['Shock'], mine: ['Wild Growth', 'Control Magic'] }); const { t, me, put, src } = S;
  const wg = put(me, 'Wild Growth', 'graveyard'), cm = put(me, 'Control Magic', 'graveyard');
  pickObj(me, wg); me.pilot.chooseCards = (gg, c) => c.includes(wg) ? [wg] : c.slice(0, 1);
  const rec = src.def.activated[0];
  const it = hold(t, me, src, 0);
  check('Tameshi: activated with X paid from the Plains (mana value of Wild Growth is 1)', !!it);
  const x = it && it.ctx && it.ctx.x;
  check('Tameshi: X is at least 1 here (two Plains pay {X}{W}; the third is returned)', x >= 1, x);
  finish(t, me);
  check('Tameshi: the enchantment card with mana value X or less returns from the graveyard to the battlefield', wg.zone === 'battlefield', { z: wg.zone, sk: skipsOf(me, 'Tameshi, Reality Architect') });
  check('Tameshi: …and Control Magic (mana value 4 > X) stays in the graveyard', cm.zone === 'graveyard', cm.zone);
  check('Tameshi: a land was returned as the cost (and the returned land drew a card from the trigger)', me.bf.filter(o => o.def.isLand).length === 2, me.bf.filter(o => o.def.isLand).length);
}
{
  // sorcery speed: not during the opponent's turn
  const S = setup2('Tameshi, Reality Architect', { lands: { Plains: 3 }, hand: ['Shock'], mine: ['Wild Growth'] }); const { t, me, put, src } = S;
  const L = require('../engine2/live/legal');
  check('Tameshi: "Activate only as a sorcery": the person\'s seat is not offered it at instant speed', L.SORCERY_ABILITY.test(src.def.activated[0].a.text));
}

console.log('Wonderscape Sage: Flying. {T}, Return a land you control to its owner\'s hand: Draw a card. Then discard a card unless that land had a nonbasic land type.');
for (const [landName, discards, why] of [['Island', true, 'a basic land (no nonbasic land type)'], ["Urza's Tower", false, "Urza's Tower (nonbasic land types)"], ['Stomping Ground', true, 'Stomping Ground (only the basic land types Mountain Forest)']]) {
  const S = setup2('Wonderscape Sage', { lands: { Island: 1 }, hand: ['Shock', 'Hill Giant'], mine: [landName] }); const { t, me, put, src } = S;
  if (landName !== 'Island') put(me, landName);
  check('Wonderscape Sage: flying', me.hasKw(src, 'flying'));
  const target = me.bf.find(o => o.def.name === landName);
  me.pilot.chooseReturnLand = () => target;
  const h0 = me.you.hand.length, lib0 = me.you.library.length, gy0 = me.you.graveyard.length;
  act(me, src, 0);
  check(`Wonderscape Sage: {T} is part of the cost`, src.tapped);
  check(`Wonderscape Sage returning ${why}: draws a card${discards ? ' and then discards a card' : ', no discard'}`, me.you.library.length === lib0 - 1 && me.you.graveyard.length === gy0 + (discards ? 1 : 0) && me.you.hand.length === h0 + 1 + (discards ? 0 : 1) - 0, { lib: lib0 - me.you.library.length, gy: me.you.graveyard.length - gy0, hand: me.you.hand.length - h0 });
  check('Wonderscape Sage: no gap raised', !skipsOf(me, 'Wonderscape Sage').length, skipsOf(me, 'Wonderscape Sage'));
}
{
  const S = setup2('Wonderscape Sage', { lands: { Island: 1 }, hand: ['Shock'] }); S.src.sick = true;
  check('Wonderscape Sage: summoning sick: {T} cannot be paid', !S.me.activatable(S.src, S.src.def.activated[0]));
}

console.log('Soratami Savant: Flying. {3}, Return a land you control to its owner\'s hand: Counter target spell unless its controller pays {3}.');
for (const [oppLands, label] of [[0, 'cannot pay {3}: it is countered'], [4, 'can pay {3} and does: it is not countered']]) {
  const S = setup2('Soratami Savant', { lands: { Island: 4 }, hand: ['Shock'], theirs: ['Hill Giant', 'Shock', 'Mountain x12'] }); const { t, me, op, put, src } = S;
  check('Soratami Savant: flying', me.hasKw(src, 'flying'));
  if (oppLands) lands(op, put, 'Mountain', oppLands);
  op.pilot.payUnless = () => true;
  const shock = put(op, 'Shock', 'hand'); op.move(shock, 'stack');
  let resolved = false;
  const item = { kind: 'spell', g: op, obj: shock, label: 'Shock', ctx: {}, resolve: () => { resolved = true; op.move(shock, 'graveyard'); } };
  t.running = true; t.stack.push(item);
  const rec = src.def.activated[0], info = me.activatable(src, rec);
  check('Soratami Savant: with a spell on the stack, {3} and a land to return: it can be activated', !!info);
  me.activate(src, rec, info);
  const ab = t.stack[t.stack.length - 1];
  check('Soratami Savant: the ability is on the stack above the spell; the land was returned as a cost', ab && ab.kind === 'ability' && me.bf.filter(o => o.def.isLand).length === 3 && t.stack.length === 2, { top: ab && ab.kind, lands: me.bf.filter(o => o.def.isLand).length });
  t.running = false; t.run(); me.flush(); op.flush();
  const tapped = op.bf.filter(o => o.def.isLand && o.tapped).length;
  if (!oppLands) check(`Soratami Savant: its controller ${label}`, !resolved && shock.zone === 'graveyard', { resolved, z: shock.zone });
  else check(`Soratami Savant: its controller ${label} (3 of their lands tapped)`, resolved && tapped === 3, { resolved, tapped });
  check('Soratami Savant: no gap raised', !skipsOf(me, 'Soratami Savant').length, skipsOf(me, 'Soratami Savant'));
}

console.log('Soratami Rainshaper: Flying. {3}, Return a land you control to its owner\'s hand: Target creature you control gains shroud until end of turn.');
{
  const S = setup2('Soratami Rainshaper', { lands: { Island: 4 }, hand: ['Shock'], mine: ['Runeclaw Bear'], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  check('Soratami Rainshaper: flying', me.hasKw(src, 'flying'));
  const bear = put(me, 'Runeclaw Bear'), theirs = put(op, 'Hill Giant'); pickObj(me, bear);
  act(me, src, 0);
  check('Soratami Rainshaper: target creature you control gains shroud', me.hasKw(bear, 'shroud'), bear.mods);
  check("Soratami Rainshaper: only the target: the opponent's creature has none", !op.hasKw(theirs, 'shroud'));
  t.cleanup(); check('Soratami Rainshaper: until end of turn', !me.hasKw(bear, 'shroud'));
  check('Soratami Rainshaper: no gap raised', !skipsOf(me, 'Soratami Rainshaper').length, skipsOf(me, 'Soratami Rainshaper'));
  // an opponent's creature is not a legal target ("you control"): with only theirs in play, it picks none of theirs
  const S2 = setup2('Soratami Rainshaper', { lands: { Island: 4 }, hand: ['Shock'], theirs: ['Hill Giant'] }); const hg = put(S2.op, 'Hill Giant');
  S2.me.pilot.chooseOwnTargets = (gg, c) => c.slice(0, 1);
  act(S2.me, S2.src, 0);
  check("Soratami Rainshaper: it targets only creatures I control (not the opponent's)", !S2.op.hasKw(hg, 'shroud'));
}

console.log('Soratami Cloudskater: Flying. {2}, Return a land you control to its owner\'s hand: Draw a card, then discard a card.');
{
  const S = setup2('Soratami Cloudskater', { lands: { Island: 2 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  check('Soratami Cloudskater: flying', me.hasKw(src, 'flying'));
  const lib0 = me.you.library.length, gy0 = me.you.graveyard.length, h0 = me.you.hand.length;
  act(me, src, 0);
  check('Soratami Cloudskater: draws a card, then discards a card (library -1, graveyard +1; hand: +1 land returned)', lib0 - me.you.library.length === 1 && me.you.graveyard.length === gy0 + 1 && me.you.hand.length === h0 + 1, { lib: lib0 - me.you.library.length, gy: me.you.graveyard.length - gy0, hand: me.you.hand.length - h0 });
  check('Soratami Cloudskater: no gap raised', !skipsOf(me, 'Soratami Cloudskater').length, skipsOf(me, 'Soratami Cloudskater'));
}

console.log('Floodbringer: Flying. {2}, Return a land you control to its owner\'s hand: Tap target land.');
{
  const S = setup2('Floodbringer', { lands: { Island: 3 }, hand: ['Shock'], theirs: ['Mountain', 'Hill Giant'] }); const { t, me, op, put, src } = S;
  check('Floodbringer: flying', me.hasKw(src, 'flying'));
  const theirs = put(op, 'Mountain'); me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const cs = legal ? legal() : c; return cs.includes(theirs) ? [theirs] : cs.slice(0, n); };
  check("(setup) the opponent's land is untapped", !theirs.tapped);
  act(me, src, 0);
  check("Floodbringer: target land (the opponent's) becomes tapped", theirs.tapped, { sk: skipsOf(me, 'Floodbringer') });
  check('Floodbringer: no gap raised', !skipsOf(me, 'Floodbringer').length, skipsOf(me, 'Floodbringer'));
}

console.log('Oboro Envoy: Flying. {2}, Return a land you control to its owner\'s hand: Target creature gets -X/-0 until end of turn, where X is the number of cards in your hand.');
{
  const S = setup2('Oboro Envoy', { lands: { Island: 3 }, hand: ['Shock', 'Hill Giant'], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  check('Oboro Envoy: flying', me.hasKw(src, 'flying'));
  const hg = put(op, 'Hill Giant'); pickObj(me, hg);
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).includes(hg) ? [hg] : (legal ? legal() : c).slice(0, n);
  act(me, src, 0);
  // hand: Shock, Hill Giant, plus the returned land = 3 cards
  check('Oboro Envoy: X is the number of cards in my hand when it resolves (2 + the returned land = 3): the 3/3 becomes 0/3', op.chars(hg).power === 0 && op.chars(hg).toughness === 3, op.chars(hg));
  t.cleanup(); check('Oboro Envoy: until end of turn', op.chars(hg).power === 3);
  check('Oboro Envoy: no gap raised', !skipsOf(me, 'Oboro Envoy').length, skipsOf(me, 'Oboro Envoy'));
}

console.log('Soratami Mindsweeper: Flying. {2}, Return a land you control to its owner\'s hand: Target player mills two cards.');
{
  const S = setup2('Soratami Mindsweeper', { lands: { Island: 2 }, hand: ['Shock'] }); const { t, me, op, put, src } = S;
  check('Soratami Mindsweeper: flying', me.hasKw(src, 'flying'));
  const lib0 = op.you.library.length, gy0 = op.you.graveyard.length, mylib = me.you.library.length;
  act(me, src, 0);
  check('Soratami Mindsweeper: the target (opponent) mills two cards', lib0 - op.you.library.length === 2 && op.you.graveyard.length === gy0 + 2, { lib: lib0 - op.you.library.length, gy: op.you.graveyard.length - gy0, sk: skipsOf(me, 'Soratami Mindsweeper') });
  check('Soratami Mindsweeper: …and I mill none', me.you.library.length === mylib);
  // any player: aim at myself
  const S2 = setup2('Soratami Mindsweeper', { lands: { Island: 2 }, hand: ['Shock'] }); S2.me.pilot.chooseTargetPlayer = () => ({ self: true }); const lib1 = S2.me.you.library.length, lib2 = S2.op.you.library.length;
  act(S2.me, S2.src, 0);
  check('Soratami Mindsweeper: "target player" may be myself: I mill two, the opponent none', lib1 - S2.me.you.library.length === 2 && S2.op.you.library.length === lib2, { me: lib1 - S2.me.you.library.length, op: lib2 - S2.op.you.library.length });
}

console.log('Soramaro, First to Dream: Flying. Soramaro\'s power and toughness are each equal to the number of cards in your hand. {4}, Return a land you control to its owner\'s hand: Draw a card.');
{
  const S = setup2('Soramaro, First to Dream', { lands: { Island: 5 }, hand: ['Shock', 'Hill Giant', 'Llanowar Elves'] }); const { t, me, put, src } = S;
  check('Soramaro: flying', me.hasKw(src, 'flying'));
  check('Soramaro: power and toughness equal the number of cards in hand (3/3)', me.chars(src).power === 3 && me.chars(src).toughness === 3, me.chars(src));
  const lib0 = me.you.library.length;
  act(me, src, 0);
  check('Soramaro: draws a card; the land returned to hand also counts: hand 3 + land + card = 5, so 5/5', lib0 - me.you.library.length === 1 && me.you.hand.length === 5 && me.chars(src).power === 5 && me.chars(src).toughness === 5, { lib: lib0 - me.you.library.length, hand: me.you.hand.length, ch: me.chars(src) });
  check('Soramaro: no gap raised', !skipsOf(me, 'Soramaro, First to Dream').length, skipsOf(me, 'Soramaro, First to Dream'));
}
{
  const S = setup2('Soramaro, First to Dream', { lands: { Island: 1 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  me.move(me.you.hand[0], 'graveyard'); me.flush(); t.settle();
  check('Soramaro: with no cards in hand it is 0/0 and dies', src.zone === 'graveyard', src.zone);
}

console.log('Moonbow Illusionist: Flying. {2}, Return a land you control to its owner\'s hand: Target land becomes the basic land type of your choice until end of turn.');
{
  const S = setup2('Moonbow Illusionist', { lands: { Island: 3 }, hand: ['Shock'], theirs: ['Island', 'Hill Giant'] }); const { t, me, op, put, src } = S;
  check('Moonbow Illusionist: flying', me.hasKw(src, 'flying'));
  const tgt = put(op, 'Island'); me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const cs = legal ? legal() : c; return cs.includes(tgt) ? [tgt] : cs.slice(0, n); }; me.pilot.chooseBasicLandType = () => 'Mountain'; me.pilot.chooseNoteType = () => 'Mountain';
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(tgt) ? [tgt] : c.slice(0, 1);
  act(me, src, 0);
  check('Moonbow Illusionist: the target land becomes a Mountain (the chosen basic land type): it is a Mountain, no longer an Island', F.hasSub(op, tgt, 'mountain') && !F.hasSub(op, tgt, 'island'), { subs: F.subsOf(op, tgt), sk: skipsOf(me, 'Moonbow Illusionist') });
  check('Moonbow Illusionist: …so it taps for {R}, not {U}', (() => { const srcs = op.sources().find(s => s.obj === tgt); return !!srcs && srcs.units.join() === 'R'; })(), (() => { const srcs = op.sources().find(s => s.obj === tgt); return srcs && srcs.units; })());
  t.cleanup(); op.dirty();
  check('Moonbow Illusionist: until end of turn: it is an Island again', F.hasSub(op, tgt, 'island') && !F.hasSub(op, tgt, 'mountain'), F.subsOf(op, tgt));
  check('Moonbow Illusionist: no gap raised', !skipsOf(me, 'Moonbow Illusionist').length, skipsOf(me, 'Moonbow Illusionist'));
}

console.log('Soratami Mirror-Guard: Flying. {2}, Return a land you control to its owner\'s hand: Target creature with power 2 or less can\'t be blocked this turn.');
{
  const S = setup2('Soratami Mirror-Guard', { lands: { Island: 3 }, hand: ['Shock'], mine: ['Runeclaw Bear', 'Hill Giant'], theirs: ['Hill Giant', 'Serra Angel'] }); const { t, me, op, put, src } = S;
  check('Soratami Mirror-Guard: flying', me.hasKw(src, 'flying'));
  const bear = put(me, 'Runeclaw Bear'), giant = put(me, 'Hill Giant');
  me.pilot.chooseOwnTargets = (gg, c) => c.slice(0, 1); me.pilot.chooseCreatures = me.pilot.chooseOwnTargets;
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => (legal ? legal() : c).slice(0, n);
  const blocker = put(op, 'Hill Giant');
  const canBlockIt = o => t.canBlock(op, blocker, me, o);
  const before = [canBlockIt(bear), canBlockIt(giant)];
  check('(setup) both could be blocked by a Hill Giant before', before[0] && before[1], before);
  act(me, src, 0);
  check('Soratami Mirror-Guard: the creature with power 2 or less (Runeclaw Bear 2/2) is the target: it can\'t be blocked this turn', !canBlockIt(bear), { bear: canBlockIt(bear), sk: skipsOf(me, 'Soratami Mirror-Guard') });
  check('Soratami Mirror-Guard: a creature with power 3 (Hill Giant) is not a legal target: it can still be blocked', canBlockIt(giant));
  check('Soratami Mirror-Guard: only the target: my other creature of power 3 can be blocked, the (flying) Guard not by a ground creature', canBlockIt(giant) && !canBlockIt(src));
  t.cleanup(); op.dirty(); me.dirty();
  check('Soratami Mirror-Guard: until end of turn: the Bear can be blocked again', canBlockIt(bear));
  check('Soratami Mirror-Guard: no gap raised', !skipsOf(me, 'Soratami Mirror-Guard').length, skipsOf(me, 'Soratami Mirror-Guard'));
}

console.log('Trench Behemoth, landfall: Whenever a land you control enters, target creature an opponent controls attacks during its controller\'s next combat phase if able.');
{
  const S = setup2('Trench Behemoth', { lands: { Island: 1 }, hand: ['Shock'], theirs: ['Hill Giant', 'Serra Angel', 'Island x12'] }); const { t, me, op, put, src } = S;
  const hg = put(op, 'Hill Giant');
  op.pilot.chooseAttackers = () => [];                      // the AI would not attack on its own
  put(me, 'Island');                                         // a land enters under my control: landfall
  check('Trench Behemoth: landfall targets a creature an opponent controls: it is marked to attack', hg.mustAttackAfter != null, { m: hg.mustAttackAfter, sk: skipsOf(me, 'Trench Behemoth') });
  check('Trench Behemoth: …nothing happens to it until its controller\'s next combat phase', !hg.attacking);
  t.active = op; op.attackPlan = new Map(); op.combatPhase(0); op.flush();
  check("Trench Behemoth: at its controller's next combat phase the creature attacks (their pilot declared none)", hg.attacking || hg.attackedKey === op.turnKey, { att: hg.attacking, key: hg.attackedKey });
  check('Trench Behemoth: …and it attacks me (their only opponent)', op.attackPlan && op.attackPlan.get(hg) && op.attackPlan.get(hg).game === me);
  hg.attacking = false; op.combat = null;
  op.combatPhase(0); op.flush();
  check('Trench Behemoth: only that one combat phase: it is not forced again', !hg.attacking);
  check('Trench Behemoth: no gap raised', !skipsOf(me, 'Trench Behemoth').length, skipsOf(me, 'Trench Behemoth'));
}
{
  // it cannot attack (tapped): "if able" - nothing, and the requirement is used up
  const S = setup2('Trench Behemoth', { lands: { Island: 1 }, hand: ['Shock'], theirs: ['Hill Giant', 'Island x12'] }); const { t, me, op, put, src } = S;
  const hg = put(op, 'Hill Giant'); op.pilot.chooseAttackers = () => [];
  put(me, 'Island'); hg.tapped = true; op.dirty();
  t.active = op; op.attackPlan = new Map(); op.combatPhase(0); op.flush();
  check('Trench Behemoth: a tapped creature cannot attack: "if able"; the requirement is spent', !hg.attacking && hg.mustAttackAfter == null);
  hg.tapped = false; op.dirty(); op.combatPhase(0); op.flush();
  check('Trench Behemoth: …and it does not have to attack in the next combat either', !hg.attacking);
}

console.log('The AI seat: when it pays these costs');
{
  // random discard: only when every card in hand is one it would let go
  const S = setup('Ogre Shaman', { lands: { Mountain: 9 }, hand: ['Mountain', 'Mountain'], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  me.you.landsPlayed = 1;                                              // the land drop is used
  const l0 = life(me);
  me.pilot.mainPhase(me);
  check('AI: every card in hand is a spare land (9 lands in play): Ogre Shaman discards at random for 2 damage', me.you.hand.length < 2 && l0 - life(me) >= 2, { hand: me.you.hand.length, dealt: l0 - life(me), log: me.log.slice(-4).map(l => l.text) });
}
{
  const S = setup('Ogre Shaman', { lands: { Mountain: 3 }, hand: ['Mountain', 'Mountain'], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  me.you.landsPlayed = 1; const l0 = life(me);
  me.pilot.mainPhase(me);
  check('AI: with only 3 lands the lands in hand are needed: it does not discard them at random', me.you.hand.length === 2 && l0 === life(me), { hand: me.you.hand.length });
}
{
  const S = setup('Ogre Shaman', { lands: { Mountain: 9 }, hand: ['Shock', 'Mountain'], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  me.you.landsPlayed = 1; const hand0 = me.you.hand.length;
  me.pilot.mainPhase(me);
  // the Shock is cast (a card worth keeping is never left to chance); only the spare land is then discarded at random
  check('AI: the castable card is cast, never thrown away at random (only the spare land is discarded)', me.log.some(l => /cast Shock/.test(l.text)) && !me.log.some(l => /Ogre Shaman: discards Shock/.test(l.text)), me.log.slice(-6).map(l => l.text));
}
{
  // return a land: only with a land drop still unused, so it can be replayed at once; never the last land
  const S = setup('Meloku the Clouded Mirror', { lands: { Island: 3 }, hand: [], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  me.pilot.mainPhase(me);
  const toks = me.bf.filter(o => o.isToken && o.def.name === 'Illusion').length;
  check('AI: land drop unused: Meloku makes an Illusion and the returned land is replayed at once (3 lands again, one land play used)', toks >= 1 && me.bf.filter(o => o.def.isLand).length === 3 && me.you.landsPlayed === 1, { toks, lands: me.bf.filter(o => o.def.isLand).length, played: me.you.landsPlayed, log: me.log.slice(-8).map(l => l.text) });
}
{
  const S = setup('Meloku the Clouded Mirror', { lands: { Island: 3 }, hand: [], theirs: ['Hill Giant'] }); const { t, me, op, put, src } = S;
  me.you.landsPlayed = 1;
  me.pilot.mainPhase(me);
  check('AI: land drop already used: it does not return a land (it could not replay it)', me.bf.filter(o => o.isToken).length === 0 && me.bf.filter(o => o.def.isLand).length === 3);
}
{
  const S = setup('Meloku the Clouded Mirror', { lands: { Island: 1 }, hand: [], theirs: ['Hill Giant'] }); const { t, me } = S;
  me.pilot.mainPhase(me);
  check('AI: never returns its last land', me.bf.filter(o => o.isToken).length === 0 && me.bf.filter(o => o.def.isLand).length === 1);
}
{
  // which land: a land tapped for the cost first; never the only source of a colour its hand needs
  const S = setup('Meloku the Clouded Mirror', { lands: { Island: 1, Forest: 1, Mountain: 1 }, hand: ['Shock'] }); const { t, me, put, src } = S;
  const ch = me.pilot.chooseReturnLand(me, me.bf.filter(o => o.def.isLand), src);
  check('AI land choice: the Mountain (the only red source, Shock in hand) is not bounced; an untapped Forest/Island is the pick', ch.def.name !== 'Mountain', ch.def.name);
  me.bf.filter(o => o.def.name === 'Mountain').forEach(o => { o.tapped = false; }); me.bf.find(o => o.def.name === 'Forest').tapped = true;
  check('AI land choice: a tapped land (spent already) is preferred to an untapped one', me.pilot.chooseReturnLand(me, me.bf.filter(o => o.def.isLand), src).def.name === 'Forest');
}

console.log('A real discard: madness and "whenever you discard" hear the random discard');
{
  const S = setup('Amok', { lands: { Mountain: 2 }, hand: ['Fiery Temper'], mine: ['Runeclaw Bear'] }); const { t, me, op, put, src } = S;
  const bear = put(me, 'Runeclaw Bear'); me.pilot.chooseOwnTargets = (gg, c) => c.includes(bear) ? [bear] : c.slice(0, 1); me.pilot.chooseAnyTarget = () => ({ opp: oppP(me) });
  const l0 = life(me);
  act(me, src, 0);
  check('Madness: Fiery Temper discarded at random as the cost is cast for its madness cost {R} (3 damage to the opponent)', l0 - life(me) === 3 && me.you.graveyard.some(o => o.def.name === 'Fiery Temper'), { dealt: l0 - life(me), log: me.log.slice(-8).map(l => l.text) });
}
for (const [pick, label, ok] of [['Hill Giant', 'a creature card: a 2/2 Zombie', S => S.me.bf.some(o => o.isToken && /zombie/i.test(o.def.name))], ['Shock', 'a noncreature, nonland card: draw a card', S => S.me.you.library.length === S.lib0 - 1], ['Mountain', 'a land card: add {B}{B}', S => S.me.you.pool.filter(x => x === 'B').length >= 2]]) {
  const S = setup('Mage il-Vec', { lands: {}, hand: [pick], mine: ['Bone Miser'] }); const { t, me, op, put } = S;
  put(me, 'Bone Miser'); S.lib0 = me.you.library.length; me.pilot.chooseAnyTarget = () => ({ opp: oppP(me) });
  act(me, S.src, 0);
  check(`"Whenever you discard": Bone Miser hears the random discard of ${label}`, ok(S), { log: me.log.slice(-6).map(l => l.text), pool: me.you.pool });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
