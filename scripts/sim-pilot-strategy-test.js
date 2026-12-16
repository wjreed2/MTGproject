#!/usr/bin/env node
'use strict';
// Pilot strategy (16 Dec): cards the AI held all game in Will's Thranduil, Helga and Vren lists, judged turn by turn and
// measured in 400-game A/B runs. Card rows + IR in scripts/fixtures/parts/pilot-strategy-cards.json. Each rule has its
// expert switch ('expert-gytutor' … turns it off), as the other judged rules do.
//   gytutor    Buried Alive / Entomb with combo pieces still in the library: ahead of ramp and bodies (Thranduil).
//   spareprot  the end step before our turn: a spare protection instant whose effect lasts, on our best creature (Helga).
//   edictmax   "sacrifices … with the greatest mana value" is worth their best creature, not nothing (Flare of Malice).
//   shrink     "Target creature gets -5/-5" is removal, not a combat trick of our own (Dismember).
//   wrath1     a one-sided sweeper is a sweeper (In Garruk's Wake).
//   undying    "When this creature dies, return it" answers destroy and damage aimed at our creature (Undying Malice).
//   fetchcol   a land searched for brings the colour the hand lacks, counting the lands in hand (Elven Passage, Thranduil).
const path = require('path');
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { handCast } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/pilot-strategy-cards.json')).cards;
console.info = () => {}; console.warn = () => {};

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const rowOf = name => { const c = cards.find(x => x.name === name); if (!c) throw new Error('no card row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = (commander, names) => ({ name: 'T', commander, cards: [commander].concat(BASICS, names).map(n => Object.assign({}, rowOf(n), { qty: BASICS.includes(n) ? 12 : 1 }, n === commander ? { commander: true } : {})) });

/** A three-seat table in round `round`, our main phase; `skill` for our pilot. Returns { t, g, h, h2, P, put, hand }. */
function table(me, op, opts) {
  opts = opts || {};
  const P = sim.makePilot({ interaction: 'fire', skill: opts.skill });
  const t = new Table([{ deck: sim.loadDeck(me), name: 'me', pilot: P }, { deck: sim.loadDeck(op), name: 'op', pilot: sim.makePilot({ interaction: 'fire' }) }, { deck: sim.loadDeck(op), name: 'op2', pilot: sim.makePilot({ interaction: 'fire' }) }], { rng: sim.mulberry32(5), trace: true });
  const [g, h, h2] = t.games;
  const round = opts.round || 4;
  for (const x of t.games) { x.turn = round; x.turnSeq = round; x.turnKey = 'y' + round; x.phase = 'main1'; }
  t.active = g; t.round = round;
  const find = (x, name) => ['library', 'hand', 'command', 'graveyard'].map(z => x.you[z].find(o => o.def.name === name)).find(Boolean);
  const put = (x, name, zone) => { const o = find(x, name); if (!o) throw new Error('not in deck: ' + name); x.move(o, zone || 'battlefield'); o.sick = false; return o; };
  const lands = (x, name, n) => { for (let i = 0; i < n; i++) put(x, name); };
  return { t, g, h, h2, P, put, lands, hand: (x, name) => put(x, name, 'hand') };
}

console.log('gytutor: a spell that puts combo pieces from the library into the graveyard comes first (Thranduil, Buried Alive)');
{
  const elves = ['Devoted Druid', 'Immaculate Magistrate', 'Imperious Perfect', 'Lathril, Blade of the Elves', 'Buried Alive', 'Entomb', 'Llanowar Elves', 'Craw Wurm', 'Hill Giant', 'Gray Ogre', 'Grizzly Bears'];
  const me = deckOf('Thranduil, the Elvenking', elves), op = deckOf('Grizzly Bears', ['Gray Ogre', 'Hill Giant']);
  for (const skill of [undefined, 'expert-gytutor']) row('Buried Alive, ' + (skill || 'expert'), () => {
    const T = table(me, op, { skill });
    T.lands(T.g, 'Swamp', 2); T.lands(T.g, 'Forest', 2);
    const ba = T.hand(T.g, 'Buried Alive'), hg = T.hand(T.g, 'Hill Giant'), en = T.hand(T.g, 'Entomb');
    const pb = T.P.priority(T.g, ba), ph = T.P.priority(T.g, hg), pe = T.P.priority(T.g, en);
    if (!skill) {
      check('Buried Alive (three pieces in the library) ranks above a creature', pb > ph && pb >= 99, [pb, ph]);
      check('Entomb (one piece) ranks above the creature too, below Buried Alive', pe > ph && pe < pb, [pe, ph, pb]);
      for (const n of ['Devoted Druid', 'Immaculate Magistrate', 'Imperious Perfect']) T.put(T.g, n, 'graveyard');
      T.g.epoch = (T.g.epoch || 0) + 1;
      const p1 = T.P.priority(T.g, ba);
      check('one piece left (Lathril): Buried Alive counts one', p1 === 93, p1);
      T.put(T.g, 'Lathril, Blade of the Elves', 'hand'); T.g.epoch++;
      const p0 = T.P.priority(T.g, ba);
      check('the last piece in hand, none in the library: no longer the plan\'s best card', p0 < 90, p0);
    } else check('expert-gytutor: its old value (78 in the judged games, under the 84–85 of the deck\'s creatures)', pb < 90, [pb, ph]);
  });
}

console.log('spareprot: the end step before our turn, a spare protection spell with a lasting effect (Helga\'s Snakeskin Veil)');
{
  const me = deckOf('Grizzly Bears', ['Snakeskin Veil', 'Royal Treatment', 'Blossoming Defense', 'Craw Wurm', 'Hill Giant']), op = deckOf('Grizzly Bears', ['Gray Ogre']);
  for (const skill of [undefined, 'expert-spareprot']) row('two protection spells, ' + (skill || 'expert'), () => {
    const T = table(me, op, { skill });
    T.lands(T.g, 'Forest', 3); T.put(T.g, 'Craw Wurm'); T.put(T.g, 'Hill Giant');
    T.hand(T.g, 'Snakeskin Veil'); T.hand(T.g, 'Royal Treatment');
    T.t.active = T.h2;   // the player before us: our turn is next
    const a = T.P.instantAction(T.g, { kind: 'end', active: T.h2, next: true });
    if (!skill) {
      check('casts one of them', !!a && /Snakeskin Veil|Royal Treatment/.test(a.obj.def.name), a && a.obj.def.name);
      check('…on our best creature (Craw Wurm)', !!a && a.target && a.target.def.name === 'Craw Wurm', a && a.target && a.target.def.name);
      check('…and keeps the other', T.g.you.hand.filter(o => /Snakeskin Veil|Royal Treatment/.test(o.def.name)).length === 2);   // (only chosen here, not yet cast)
      const b = T.P.instantAction(T.g, { kind: 'end', active: T.h, next: false });
      check('not at the end of a turn that is not the one before ours', !b, b && b.obj.def.name);
    } else check('expert-spareprot: held', !a, a && a.obj.def.name);
  });
  row('one protection spell, a small hand: kept for removal', () => {
    const T = table(me, op);
    T.lands(T.g, 'Forest', 3); T.put(T.g, 'Craw Wurm'); T.hand(T.g, 'Snakeskin Veil');
    const a = T.P.instantAction(T.g, { kind: 'end', active: T.h2, next: true });
    check('held', !a, a && a.obj.def.name);
  });
  row('a pump with nothing lasting (Blossoming Defense) is not spent', () => {
    const T = table(me, op);
    T.lands(T.g, 'Forest', 3); T.put(T.g, 'Craw Wurm'); T.hand(T.g, 'Blossoming Defense'); T.hand(T.g, 'Royal Treatment');
    const a = T.P.instantAction(T.g, { kind: 'end', active: T.h2, next: true });
    check('Royal Treatment (its Role lasts), not Blossoming Defense', !!a && a.obj.def.name === 'Royal Treatment', a && a.obj.def.name);
  });
}

console.log('edictmax, shrink, wrath1: Vren\'s removal is removal');
{
  const me = deckOf('Grizzly Bears', ['Flare of Malice', 'Dismember', "In Garruk's Wake", 'Gray Ogre']);
  const op = deckOf('Grizzly Bears', ['Craw Wurm', 'Hill Giant', 'Gray Ogre', 'Llanowar Elves']);
  const board = T => { T.lands(T.g, 'Swamp', 10); T.put(T.g, 'Gray Ogre'); for (const x of [T.h, T.h2]) for (const n of ['Craw Wurm', 'Hill Giant', 'Gray Ogre', 'Llanowar Elves']) T.put(x, n); };
  for (const skill of [undefined, 'expert-edictmax-shrink-wrath1']) row(skill || 'expert', () => {
    const T = table(me, op, { skill }); board(T);
    const fl = T.hand(T.g, 'Flare of Malice'), dm = T.hand(T.g, 'Dismember'), gw = T.hand(T.g, "In Garruk's Wake");
    const pf = T.P.priority(T.g, fl), pd = T.P.priority(T.g, dm), pg = T.P.priority(T.g, gw);
    if (!skill) {
      check('Flare of Malice: worth casting (each opponent loses its Craw Wurm)', pf > 0, pf);
      check('Dismember: worth casting at a Craw Wurm (6/4)', pd > 0, pd);
      check('In Garruk\'s Wake: cast first against two full boards', pg >= 90, pg);
      check('Dismember is not read as a combat trick of ours', !T.P.chooseTrick(T.g, { role: 'attack', ag: T.g, pairs: [], unblocked: [] }));
    } else check('switched off: none of the three is cast', pf <= 0 && pd <= 0 && pg <= 0, [pf, pd, pg]);
  });
  row('Dismember with nothing it can kill: held', () => {
    const op2 = deckOf('Grizzly Bears', ['Craw Wurm']);
    const T = table(me, op2); T.lands(T.g, 'Swamp', 4);
    const dm = T.hand(T.g, 'Dismember');
    check('no creature on the other side: not cast', T.P.priority(T.g, dm) <= 0, T.P.priority(T.g, dm));
  });
  row('Flare of Malice resolves: the greatest mana value goes', () => {
    const T = table(me, op); board(T);
    const fl = T.hand(T.g, 'Flare of Malice');
    T.g.cast(fl, handCast(T.g, fl)); for (let i = 0; i < 4; i++) { for (const x of T.t.games) x.flush(); T.t.settle(); }
    check('each opponent sacrificed Craw Wurm', [T.h, T.h2].every(x => !x.bf.some(o => o.def.name === 'Craw Wurm') && x.bf.some(o => o.def.name === 'Hill Giant')), [T.h, T.h2].map(x => x.bf.filter(o => x.isCreature(o)).map(o => o.def.name)));
  });
}

console.log('undying: "when this creature dies, return it" answers removal aimed at our creature (Undying Malice)');
{
  const me = deckOf('Grizzly Bears', ['Undying Malice', 'Craw Wurm']), op = deckOf('Grizzly Bears', ['Doom Blade']);
  for (const skill of [undefined, 'expert-undying']) row(skill || 'expert', () => {
    const T = table(me, op, { skill });
    T.lands(T.g, 'Swamp', 2); const wurm = T.put(T.g, 'Craw Wurm'); T.hand(T.g, 'Undying Malice');
    const ans = T.P.chooseProtection(T.g, wurm, 'destroy');
    if (!skill) {
      check('Doom Blade at Craw Wurm: Undying Malice answers it', !!ans && ans.obj.def.name === 'Undying Malice', ans && ans.obj.def.name);
      check('…not an exile (it would not come back)', !T.P.chooseProtection(T.g, wurm, 'exile'));
    } else check('expert-undying: no answer', !ans);
  });
}

console.log('fetchcol: a searched-for land brings the colour the hand has no source for (Elven Passage)');
{
  const me = deckOf('Grizzly Bears', ['Elven Passage', 'Evolving Wilds', 'Doom Blade', 'Llanowar Elves']), op = deckOf('Grizzly Bears', ['Gray Ogre']);
  for (const skill of [undefined, 'expert-fetchcol']) for (const land of ['Elven Passage', 'Evolving Wilds']) row(land + ', ' + (skill || 'expert'), () => {
    const T = table(me, op, { skill, round: 1 });
    // two Swamps in hand, a green card waiting (and a green commander): the Forest, not a third Swamp
    T.hand(T.g, 'Swamp'); T.hand(T.g, 'Swamp'); T.hand(T.g, 'Llanowar Elves'); T.hand(T.g, 'Doom Blade');
    // the library offers the Swamps first
    const lib = T.g.you.library; lib.sort((a, b) => (b.def.name === 'Swamp') - (a.def.name === 'Swamp'));
    const src = T.put(T.g, land);
    const rec = src.def.activated[0];
    const info = T.g.activatable(src, rec);
    check(`${land}: activatable`, !!info);
    T.g.activate(src, rec, info); for (let i = 0; i < 4; i++) { for (const x of T.t.games) x.flush(); T.t.settle(); }
    const got = T.g.bf.filter(o => o.def.isLand).map(o => o.def.name);
    if (!skill) check(`${land}: fetched a Forest`, got.includes('Forest') && !got.includes('Swamp'), got);
    else check(`${land}, expert-fetchcol: the first basic it finds (a Swamp)`, got.includes('Swamp'), got);
  });
}

// ── the loops' other wins (combo.js detectExtras, Will 16 Dec: "teach it all the unrecognized ways") ─────────────────
const LOOP = ['Devoted Druid', 'Immaculate Magistrate', 'Imperious Perfect', 'Lathril, Blade of the Elves', 'Llanowar Elves', 'Elvish Mystic', 'Paradise Druid', 'Elvish Archdruid',
  'Flourishing Defenses', 'High Perfect Morcant', 'Vampiric Rites', 'Timberwatch Elf', 'Intruder Alarm', 'Tyvar, the Pummeler', 'Buried Alive', 'Entomb', 'Chronicle of Victory'];
const loopDeck = deckOf('Thranduil, the Elvenking', LOOP), bearDeck = deckOf('Grizzly Bears', ['Gray Ogre', 'Hill Giant', 'Craw Wurm']);
const oppCreatures = T => [T.h, T.h2].reduce((k, x) => k + x.bf.filter(o => x.isCreature(o)).length, 0);
const settle = T => { for (let i = 0; i < 3; i++) { for (const x of T.t.games) x.flush(); T.t.settle(); } };

console.log('flourish: Thranduil\'s loop with its tokens from Flourishing Defenses (no Imperious Perfect)');
for (const skill of [undefined, 'expert-flourish']) row('flourish, ' + (skill || 'expert'), () => {
  const T = table(loopDeck, bearDeck, { skill, round: 6 });
  T.lands(T.g, 'Forest', 3); T.put(T.g, 'Thranduil, the Elvenking'); T.put(T.g, 'Llanowar Elves'); T.put(T.g, 'Flourishing Defenses');
  for (const n of ['Devoted Druid', 'Immaculate Magistrate', 'Lathril, Blade of the Elves']) T.put(T.g, n, 'graveyard');
  T.P.mainPhase(T.g); settle(T);
  const dead = [T.h, T.h2].filter(x => x.you.life <= 0 || x.dead || (T.t.seats || []).length === 0).length;
  const lives = [T.h, T.h2].map(x => x.you.life);
  if (!skill) check('goes off and drains both opponents', T.g.comboKill && lives.every(l => l <= 0), { kill: T.g.comboKill, lives, dead });
  else check('expert-flourish: waits for Imperious Perfect', !T.g.comboKill && lives.every(l => l > 0), { kill: T.g.comboKill, lives });
});

console.log('engine: Devoted Druid + Immaculate Magistrate with no kill piece — the loop runs, floats mana, and the attack is pumped');
for (const skill of [undefined, 'expert-engine']) row('engine, ' + (skill || 'expert'), () => {
  const T = table(loopDeck, bearDeck, { skill, round: 6 });
  T.lands(T.g, 'Forest', 2); T.put(T.g, 'Thranduil, the Elvenking'); T.put(T.g, 'Llanowar Elves'); T.put(T.g, 'Elvish Mystic');
  for (const n of ['Devoted Druid', 'Immaculate Magistrate']) T.put(T.g, n, 'graveyard');
  T.put(T.h, 'Gray Ogre');
  T.P.mainPhase(T.g); settle(T);
  const ran = T.g._loopTurn === T.g.turnKey;
  if (!skill) {
    check('the loop ran once this turn', ran && T.g.comboValue, T.g.comboValue);
    check('…and floated mana', T.g.comboValue && T.g.comboValue.mana > 0, T.g.comboValue);
    T.g.phase = 'combat';
    const att = T.P.chooseAttackers(T.g) || [];
    const big = T.g.bf.filter(o => T.g.isCreature(o) && T.g.combatPower(o) >= 40).length;
    check('at the attack, every creature able to attack is lethal', big >= 3, { big, powers: T.g.bf.filter(o => T.g.isCreature(o)).map(o => o.def.name + ' ' + T.g.combatPower(o)) });
    check('…and they attack', att.length >= 2, att.map(o => o.def.name));
    const who = a => { const p = T.g.attackPlan && T.g.attackPlan.get(a); return p && p.game ? p.game.name : null; };
    check('…at both opponents, not all at one', new Set(att.map(who)).size >= 2, att.map(a => a.def.name + ' → ' + who(a)));
  } else check('expert-engine: no loop without a kill piece', !ran);
});

console.log('engine + High Perfect Morcant: unbounded tokens (Imperious Perfect through Thranduil) blight every opposing creature away');
for (const skill of [undefined, 'expert-engine']) row('wipe, ' + (skill || 'expert'), () => {
  const T = table(loopDeck, bearDeck, { skill, round: 6 });
  T.lands(T.g, 'Forest', 2); T.put(T.g, 'Thranduil, the Elvenking'); T.put(T.g, 'Llanowar Elves'); T.put(T.g, 'High Perfect Morcant');
  for (const n of ['Devoted Druid', 'Immaculate Magistrate', 'Imperious Perfect']) T.put(T.g, n, 'graveyard');
  T.put(T.h, 'Gray Ogre'); T.put(T.h, 'Craw Wurm'); T.put(T.h2, 'Hill Giant');
  T.P.mainPhase(T.g); settle(T);
  if (!skill) check('every opposing creature is gone', oppCreatures(T) === 0 && T.g.comboValue && T.g.comboValue.wiped, { left: oppCreatures(T), v: T.g.comboValue });
  else check('expert-engine: their creatures stay', oppCreatures(T) === 3, oppCreatures(T));
});

console.log('engine + Vampiric Rites: tokens sacrificed to dig, black from an any-colour Elf in the graveyard (Paradise Druid)');
row('rites', () => {
  const T = table(loopDeck, bearDeck, { round: 6 });
  T.lands(T.g, 'Forest', 2); T.put(T.g, 'Thranduil, the Elvenking'); T.put(T.g, 'Llanowar Elves'); T.put(T.g, 'Vampiric Rites');
  for (const n of ['Devoted Druid', 'Immaculate Magistrate', 'Imperious Perfect', 'Paradise Druid']) T.put(T.g, n, 'graveyard');
  const hand0 = T.g.you.hand.length, life0 = T.g.you.life;
  T.P.mainPhase(T.g); settle(T);
  check('drew cards and gained life', T.g.comboValue && T.g.comboValue.drew > 0 && T.g.you.life > life0, { v: T.g.comboValue, hand0, life: [life0, T.g.you.life] });
});

console.log('alarmwide: Intruder Alarm + Imperious Perfect + mana Elves, no Lathril — Morcant wipes, Timberwatch pumps, a lethal attack');
for (const skill of [undefined, 'expert-alarmwide']) row('alarmwide, ' + (skill || 'expert'), () => {
  const T = table(loopDeck, bearDeck, { skill, round: 6 });
  T.lands(T.g, 'Forest', 2);
  // Morcant last: it blights for every Elf that enters after it
  for (const n of ['Intruder Alarm', 'Imperious Perfect', 'Llanowar Elves', 'Elvish Mystic', 'Paradise Druid', 'Timberwatch Elf', 'Elvish Archdruid', 'High Perfect Morcant']) T.put(T.g, n);
  T.put(T.h, 'Gray Ogre'); T.put(T.h2, 'Craw Wurm');
  T.P.mainPhase(T.g); settle(T);
  if (!skill) {
    check('the loop ran and wiped their creatures', T.g._loopTurn === T.g.turnKey && oppCreatures(T) === 0, { left: oppCreatures(T), v: T.g.comboValue });
    T.g.phase = 'combat';
    const att = T.P.chooseAttackers(T.g) || [];
    const victims = new Set(att.filter(a => T.g.combatPower(a) >= 40).map(a => T.g.attackPlan && T.g.attackPlan.get(a)));
    check('lethal attackers at both opponents', victims.size >= 2, att.map(a => a.def.name + ' ' + T.g.combatPower(a) + ' → ' + (((T.g.attackPlan.get(a) || {}).game || {}).name)));
  } else check('expert-alarmwide: no loop shortcut (ordinary play may still make tokens with the Alarm)', T.g._loopTurn !== T.g.turnKey, T.g.comboValue);
});
row('alarmwide, not lethal: held', () => {
  // one attacker able to attack, two opponents with blockers, no Morcant: the Alarm would only lock our own creatures
  const T = table(loopDeck, bearDeck, { round: 6 });
  T.lands(T.g, 'Forest', 2);
  for (const n of ['Intruder Alarm', 'Imperious Perfect', 'Llanowar Elves', 'Elvish Mystic']) T.put(T.g, n);
  T.put(T.h, 'Gray Ogre'); T.put(T.h2, 'Hill Giant');
  T.P.mainPhase(T.g); settle(T);
  check('no loop', T.g._loopTurn !== T.g.turnKey, T.g.comboValue);
});

console.log('trample: Chronicle of Victory (Elf) makes the loop\'s pumped attackers lethal through chump blockers');
for (const skill of [undefined, 'expert-trample']) row('Chronicle cast early, ' + (skill || 'expert'), () => {
  const T = table(loopDeck, bearDeck, { skill, round: 6 });
  T.lands(T.g, 'Forest', 6); T.put(T.g, 'Thranduil, the Elvenking'); T.put(T.g, 'Llanowar Elves');
  T.put(T.g, 'Devoted Druid', 'graveyard');   // the engine one piece (Immaculate Magistrate) away
  const ch = T.hand(T.g, 'Chronicle of Victory'), ag = T.hand(T.g, 'Elvish Archdruid');
  const pc = T.P.priority(T.g, ch), pa = T.P.priority(T.g, ag);
  if (!skill) check('Chronicle ahead of a creature', pc >= 91 && pc > pa, [pc, pa]);
  else check('expert-trample: its plain value', pc < 91, [pc, pa]);
});
row('engine + Chronicle: tramplers through blockers, one per opponent', () => {
  const T = table(loopDeck, bearDeck, { round: 6 });
  T.lands(T.g, 'Forest', 2); T.put(T.g, 'Thranduil, the Elvenking'); T.put(T.g, 'Llanowar Elves'); T.put(T.g, 'Elvish Mystic'); T.put(T.g, 'Chronicle of Victory');
  for (const n of ['Devoted Druid', 'Immaculate Magistrate']) T.put(T.g, n, 'graveyard');
  T.put(T.h, 'Gray Ogre'); T.put(T.h, 'Hill Giant'); T.put(T.h2, 'Craw Wurm');
  T.P.mainPhase(T.g); settle(T);
  check('Chronicle named Elf: our Elves have trample', T.g.bf.filter(o => T.g.isCreature(o) && o.def.subLc.includes('elf')).every(o => T.g.hasKw(o, 'trample')), T.g.chosenType);
  T.g.phase = 'combat';
  const att = T.P.chooseAttackers(T.g) || [];
  const who = a => { const p = T.g.attackPlan && T.g.attackPlan.get(a); return p && p.game ? p.game.name : null; };
  const wall = x => x.bf.filter(o => x.isCreature(o)).reduce((t, o) => t + x.chars(o).toughness, 0);
  check('pumped past life + the blockers\' toughness', att.filter(a => T.g.combatPower(a) >= 40 + Math.min(wall(T.h), wall(T.h2))).length >= 2, att.map(a => a.def.name + ' ' + T.g.combatPower(a)));
  check('…one at each opponent', new Set(att.map(who)).size >= 2, att.map(a => a.def.name + ' → ' + who(a)));
});
for (const chron of [true, false]) row('alarmwide lethal ' + (chron ? 'with' : 'without') + ' Chronicle (blockers, no Morcant)', () => {
  const T = table(loopDeck, bearDeck, { round: 6 });
  T.lands(T.g, 'Forest', 2);
  for (const n of ['Intruder Alarm', 'Imperious Perfect', 'Llanowar Elves', 'Elvish Mystic', 'Paradise Druid', 'Timberwatch Elf'].concat(chron ? ['Chronicle of Victory'] : [])) T.put(T.g, n);
  T.put(T.h, 'Gray Ogre'); T.put(T.h, 'Hill Giant'); T.put(T.h2, 'Craw Wurm'); T.put(T.h2, 'Gray Ogre');
  const plan = require('../engine2/sim/combo').detectExtras(T.g.deckRef).find(p => p.kind === 'alarmwide');
  const st = require('../engine2/sim/combo').extraState(T.g, plan);
  if (chron) check('ready: tramplers need no extra attackers for the blockers', st.ready, st.missing);
  else check('not ready: five attackers, six needed (two blockers each, one more than that per opponent)', !st.ready, { ready: st.ready });
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
