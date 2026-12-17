#!/usr/bin/env node
'use strict';
// T57: three cost shapes, on a three-seat table of real cards (scripts/fixtures/parts/cost-t57.json):
//   1. "This spell costs {N} less to cast if it targets <a qualified permanent>" (read/cost.js aimOf qualifiers: tapped,
//      attacking or tapped, blocking, token / nontoken, a colour, "you don't control", "with flying", "with a +1/+1 counter
//      on it", "with mana value N"): the cut holds only while such a permanent is there, and the spell must then target one.
//   2. Spell taxes by colour / type groups, caster and mana value (read/restriction.js TAX_GROUPS; Table#spellTax /
//      #spellTaxPips): the Leeches' coloured {W} on their controller's own spells only, Dovin / High Seas / Irini / Reidane on
//      the right spells of the right seats.
//   3. "You may cast this card from your graveyard [if / as long as …]" (read/cost.js castSelf; Game#castSelfOk): the condition
//      is asked, and a line the reader cannot run (a cost in addition, "using its blitz ability") no longer casts the card
//      for its mana cost.
const path = require('path');
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RC = require('../engine2/sim/read/cost');
const L = require('../engine2/live/legal');
const FX = require(path.resolve(/\.json$/.test(process.argv[2] || '') ? process.argv[2] : path.join(__dirname, 'fixtures/parts/cost-t57.json')));
const fx = FX.cards;
console.info = () => {}; console.warn = () => {};

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || String(x.name).split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const LANDS = ['Island', 'Swamp', 'Forest', 'Plains', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].filter(n => !LANDS.includes(n)).map(n => Object.assign({}, row(n), { qty: 1 })).concat(LANDS.map(n => Object.assign({}, row(n), { qty: 10 }))) });

/** Three seats: me (seat 0, active, main phase), op, op2. */
function pod(me, op, op2) {
  const seats = [me, op || [], op2 || []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; }
  t.active = t.games[0];
  for (const h of t.games) for (const c of h.you.hand.slice()) h.move(c, 'library');
  const put = (h, name, zone) => {
    const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name || String(x.def.name).split(' // ')[0] === name)).find(Boolean);
    if (!ob) throw new Error('not in deck: ' + name);
    h.move(ob, zone || 'battlefield'); if ((zone || 'battlefield') === 'battlefield') ob.sick = false; h.flush(); h.dirty(); return ob;
  };
  for (const x of t.games) x.flush();
  return { t, g: t.games[0], op: t.games[1], op2: t.games[2], put };
}
const cs = c => (c ? `${c.generic}${(c.pips || []).join('')}` : 'null');
const dirtyAll = t => { t.epoch = (t.epoch || 0) + 1; for (const h of t.games) h.dirty(); };

// ── 1. cost cuts that follow a qualified target ─────────────────────────────────────────────────────────────────────
console.log('1. "This spell costs {N} less to cast if it targets <qualified permanent>"');
{
  // Ride's End {4}{W}: {3} less if it targets a tapped permanent
  const { t, g, op, op2, put } = pod(["Ride's End"], ['Serra Angel'], ['Grizzly Bears']);
  const angel = put(op, 'Serra Angel'); const bears = put(op2, 'Grizzly Bears');
  const re = put(g, "Ride's End", 'hand');
  check("Ride's End: no tapped permanent, full cost {4}{W}", cs(g.spellCost(re, 'hand')) === '4W', cs(g.spellCost(re, 'hand')));
  angel.tapped = true; dirtyAll(t);
  check("Ride's End: an opponent's tapped Serra Angel, {1}{W}", cs(g.spellCost(re, 'hand')) === '1W', cs(g.spellCost(re, 'hand')));
  check("Ride's End: cast for less, it may target only the tapped creature", !!re.targetIf && re.targetIf.fits(angel) && !re.targetIf.fits(bears));
}
{
  // Dire Downdraft {3}{U}: attacking or tapped creature
  const { t, g, op, put } = pod(['Dire Downdraft'], ['Serra Angel', 'Grizzly Bears']);
  const angel = put(op, 'Serra Angel'); const bears = put(op, 'Grizzly Bears');
  const dd = put(g, 'Dire Downdraft', 'hand');
  check('Dire Downdraft: nothing attacking or tapped, {3}{U}', cs(g.spellCost(dd, 'hand')) === '3U', cs(g.spellCost(dd, 'hand')));
  angel.attacking = true; dirtyAll(t);
  check('Dire Downdraft: an attacking creature, {2}{U}', cs(g.spellCost(dd, 'hand')) === '2U', cs(g.spellCost(dd, 'hand')));
  check('Dire Downdraft: the attacker fits, the untapped non-attacker does not', dd.targetIf.fits(angel) && !dd.targetIf.fits(bears));
  angel.attacking = false; bears.tapped = true; dirtyAll(t);
  check('Dire Downdraft: a tapped creature (either word), {2}{U}, the tapped one fits', cs(g.spellCost(dd, 'hand')) === '2U' && dd.targetIf.fits(bears) && !dd.targetIf.fits(angel));
}
{
  // Whack {3}{B}: white creature; Torch Breath {X}{R}: blue permanent
  const { t, g, op, op2, put } = pod(['Whack', 'Torch Breath'], ['Grizzly Bears'], ['Savannah Lions', 'Phantom Warrior']);
  const bears = put(op, 'Grizzly Bears');
  const w = put(g, 'Whack', 'hand'), tb = put(g, 'Torch Breath', 'hand');
  check('Whack: no white creature, {3}{B}', cs(g.spellCost(w, 'hand')) === '3B', cs(g.spellCost(w, 'hand')));
  check('Torch Breath: no blue permanent, X + {R}', cs(g.spellCost(tb, 'hand')) === '0R', cs(g.spellCost(tb, 'hand')));
  const lions = put(op2, 'Savannah Lions'), pw = put(op2, 'Phantom Warrior');
  dirtyAll(t);
  check('Whack: Savannah Lions (white) on the table, {B}; only the white creature fits', cs(g.spellCost(w, 'hand')) === '0B' && w.targetIf.fits(lions) && !w.targetIf.fits(bears) && !w.targetIf.fits(pw));
  const tc = g.spellCost(tb, 'hand');
  check('Torch Breath: Phantom Warrior (blue), the cut {2} comes off X (-2 generic left for X); only the blue one fits', tc && tc.generic === -2 && tb.targetIf.fits(pw) && !tb.targetIf.fits(lions), cs(tc));
}
{
  // Roadside Blowout {2}{U}: a permanent with mana value 1; Uneasy Partings {3}{U}: an attacking nontoken creature
  const { t, g, op, put } = pod(['Roadside Blowout', 'Uneasy Partings'], ['Llanowar Elves', 'Serra Angel']);
  const angel = put(op, 'Serra Angel');
  const rb = put(g, 'Roadside Blowout', 'hand'), up = put(g, 'Uneasy Partings', 'hand');
  check('Roadside Blowout: no mana value 1 permanent, {2}{U}', cs(g.spellCost(rb, 'hand')) === '2U', cs(g.spellCost(rb, 'hand')));
  const elves = put(op, 'Llanowar Elves'); dirtyAll(t);
  check('Roadside Blowout: Llanowar Elves (mana value 1), {U}; the Angel (5) does not fit', cs(g.spellCost(rb, 'hand')) === '0U' && rb.targetIf.fits(elves) && !rb.targetIf.fits(angel));
  angel.attacking = true; dirtyAll(t);
  check('Uneasy Partings: an attacking nontoken Angel, {2}{U}', cs(g.spellCost(up, 'hand')) === '2U' && up.targetIf.fits(angel) && !up.targetIf.fits(elves), cs(g.spellCost(up, 'hand')));
  angel.isToken = true; dirtyAll(t);
  check('Uneasy Partings: the attacker is a token, no cut', cs(g.spellCost(up, 'hand')) === '3U', cs(g.spellCost(up, 'hand')));
}
{
  // Hunter's Mark {3}{G}: a blue permanent you don't control (WHO: the blue permanent must be another player's)
  const { t, g, op, put } = pod(["Hunter's Mark", 'Phantom Warrior'], ['Phantom Warrior']);
  const mine = put(g, 'Phantom Warrior'); const hm = put(g, "Hunter's Mark", 'hand');
  check("Hunter's Mark: only my own blue creature, no cut ({3}{G})", cs(g.spellCost(hm, 'hand')) === '3G', cs(g.spellCost(hm, 'hand')));
  const theirs = put(op, 'Phantom Warrior'); dirtyAll(t);
  check("Hunter's Mark: an opponent's blue creature, {G}; mine does not fit, theirs does", cs(g.spellCost(hm, 'hand')) === '0G' && hm.targetIf.fits(theirs) && !hm.targetIf.fits(mine));
}
{
  // Titanic Brawl {1}{G}: a creature you control with a +1/+1 counter on it
  const { t, g, op, put } = pod(['Titanic Brawl', 'Grizzly Bears'], ['Grizzly Bears']);
  const mine = put(g, 'Grizzly Bears'), theirs = put(op, 'Grizzly Bears'); const tbw = put(g, 'Titanic Brawl', 'hand');
  theirs.counters = { '+1/+1': 1 }; dirtyAll(t);
  check("Titanic Brawl: only an opponent's creature has a counter, {1}{G}", cs(g.spellCost(tbw, 'hand')) === '1G', cs(g.spellCost(tbw, 'hand')));
  mine.counters = { '+1/+1': 1 }; dirtyAll(t);
  check('Titanic Brawl: my creature with a +1/+1 counter, {G}; it fits, theirs does not', cs(g.spellCost(tbw, 'hand')) === '0G' && tbw.targetIf.fits(mine) && !tbw.targetIf.fits(theirs));
}
{
  // the reader: words it reads and words it leaves unread
  const R = (w) => RC.aimOf(w, { name: 'x' });
  check('aimOf: "a creature or Vehicle" (an or across kinds) is not read', R('a creature or Vehicle') === null);
  check('aimOf: "a Mount or Vehicle you control" reads both subtypes, mine', JSON.stringify(R('a Mount or Vehicle you control').subs) === '["mount","vehicle"]' && R('a Mount or Vehicle you control').ctl === 'you');
  check('aimOf: "a blocking creature"', JSON.stringify(R('a blocking creature').states) === '["blocking"]');
  check('aimOf: "a creature token"', R('a creature token').token === true);
  { const h = R('a creature that was dealt damage this turn');   // T312: read (Bitter Downfall; played in scripts/sim-part-t312-test.js)
    check('aimOf: "a creature that was dealt damage this turn" reads creature, hurt', !!h && h.hurt === true && JSON.stringify(h.types) === '["creature"]' && h.ctl === null, h); }
  check('aimOf: "a creature that attacked this turn" is not read', R('a creature that attacked this turn') === null);
}

// ── 2. spell taxes by group ────────────────────────────────────────────────────────────────────────────────────────
console.log('2. spell taxes by colour / type group, caster and mana value');
{
  // Ruby Leech: "Red spells you cast cost {R} more" (its controller's red spells only)
  const { t, g, op, put } = pod(['Ruby Leech', 'Lightning Bolt', 'Grizzly Bears'], ['Lightning Bolt']);
  put(g, 'Ruby Leech'); const bolt = put(g, 'Lightning Bolt', 'hand'), bears = put(g, 'Grizzly Bears', 'hand'), obolt = put(op, 'Lightning Bolt', 'hand'); dirtyAll(t);
  check('Ruby Leech: my Lightning Bolt costs {R}{R}', cs(g.spellCost(bolt, 'hand')) === '0RR', cs(g.spellCost(bolt, 'hand')));
  check('Ruby Leech: my green Grizzly Bears is untaxed', cs(g.spellCost(bears, 'hand')) === '1G', cs(g.spellCost(bears, 'hand')));
  check("Ruby Leech: an opponent's Lightning Bolt is untaxed (WHO: you cast)", cs(op.spellCost(obolt, 'hand')) === '0R', cs(op.spellCost(obolt, 'hand')));
}
{
  // Dovin: "Artifact, instant, and sorcery spells your opponents cast cost {1} more" (both opponents, not Dovin's controller)
  const { t, g, op, op2, put } = pod(['Dovin, Hand of Control', 'Lightning Bolt'], ['Lightning Bolt', 'Sol Ring', 'Grizzly Bears'], ['Lightning Bolt']);
  put(g, 'Dovin, Hand of Control'); dirtyAll(t);
  const mine = put(g, 'Lightning Bolt', 'hand'), ob = put(op, 'Lightning Bolt', 'hand'), ring = put(op, 'Sol Ring', 'hand'), ogb = put(op, 'Grizzly Bears', 'hand'), o2b = put(op2, 'Lightning Bolt', 'hand');
  check("Dovin: op's instant +{1}", cs(op.spellCost(ob, 'hand')) === '1R', cs(op.spellCost(ob, 'hand')));
  check("Dovin: op2's instant +{1} too", cs(op2.spellCost(o2b, 'hand')) === '1R', cs(op2.spellCost(o2b, 'hand')));
  check("Dovin: op's artifact +{1}, op's creature untaxed", cs(op.spellCost(ring, 'hand')) === '2' && cs(op.spellCost(ogb, 'hand')) === '1G', cs(op.spellCost(ring, 'hand')) + ' ' + cs(op.spellCost(ogb, 'hand')));
  check("Dovin: its controller's own instant untaxed", cs(g.spellCost(mine, 'hand')) === '0R', cs(g.spellCost(mine, 'hand')));
}
{
  // High Seas: "Red creature spells and green creature spells cost {1} more" (everyone, its controller too)
  const { t, g, op, put } = pod(['High Seas', 'Grizzly Bears', 'Lightning Bolt'], ['Raging Goblin', 'Savannah Lions']);
  put(g, 'High Seas'); dirtyAll(t);
  const gb = put(g, 'Grizzly Bears', 'hand'), lb = put(g, 'Lightning Bolt', 'hand'), rg = put(op, 'Raging Goblin', 'hand'), sl = put(op, 'Savannah Lions', 'hand');
  check('High Seas: my green creature +{1} (its controller too)', cs(g.spellCost(gb, 'hand')) === '2G', cs(g.spellCost(gb, 'hand')));
  check("High Seas: op's red creature +{1}", cs(op.spellCost(rg, 'hand')) === '1R', cs(op.spellCost(rg, 'hand')));
  check('High Seas: a red instant and a white creature untaxed', cs(g.spellCost(lb, 'hand')) === '0R' && cs(op.spellCost(sl, 'hand')) === '0W');
}
{
  // Irini Sengir: green / white enchantment spells +{2}
  const { t, g, op, put } = pod(['Irini Sengir'], ['Wild Growth', 'Pacifism', 'Giant Growth']);
  put(g, 'Irini Sengir'); dirtyAll(t);
  const wg = put(op, 'Wild Growth', 'hand'), pf = put(op, 'Pacifism', 'hand'), gg = put(op, 'Giant Growth', 'hand');
  check('Irini Sengir: Wild Growth (green enchantment) +{2}, Pacifism (white enchantment) +{2}, Giant Growth (green instant) untaxed',
    cs(op.spellCost(wg, 'hand')) === '2G' && cs(op.spellCost(pf, 'hand')) === '3W' && cs(op.spellCost(gg, 'hand')) === '0G', [wg, pf, gg].map(o => cs(op.spellCost(o, 'hand'))));
}
{
  // Reidane: "Noncreature spells your opponents cast with mana value 4 or greater cost {2} more"
  const { t, g, op, put } = pod(['Reidane, God of the Worthy // Valkmira, Protector\'s Shield'], ['Serra Angel', 'Lightning Bolt', 'Their Number Is Legion']);
  put(g, 'Reidane, God of the Worthy'); dirtyAll(t);
  const sa = put(op, 'Serra Angel', 'hand'), lb = put(op, 'Lightning Bolt', 'hand'), tn = put(op, 'Their Number Is Legion', 'hand');
  check('Reidane: a mana value 4 sorcery +{2}; a creature and a mana value 1 instant untaxed', cs(op.spellCost(tn, 'hand')) === '2BBBB' && cs(op.spellCost(sa, 'hand')) === '3WW' && cs(op.spellCost(lb, 'hand')) === '0R', [tn, sa, lb].map(o => cs(op.spellCost(o, 'hand'))));
}
{
  // Geist-Fueled Scarecrow: "Creature spells you cast cost {1} more"
  const { t, g, op, put } = pod(['Geist-Fueled Scarecrow', 'Grizzly Bears'], ['Grizzly Bears']);
  put(g, 'Geist-Fueled Scarecrow'); dirtyAll(t);
  const mb = put(g, 'Grizzly Bears', 'hand'), ob = put(op, 'Grizzly Bears', 'hand');
  check("Geist-Fueled Scarecrow: my creature +{1}, the opponent's untaxed", cs(g.spellCost(mb, 'hand')) === '2G' && cs(op.spellCost(ob, 'hand')) === '1G');
}

// ── 3. "You may cast this card from your graveyard …" ─────────────────────────────────────────────────────────────
console.log('3. cast this card from your graveyard: the condition, and lines the reader cannot run');
{
  const { t, g, put } = pod(['Gravecrawler', 'Diregraf Ghoul', 'Squee, the Immortal']);
  const gc = put(g, 'Gravecrawler', 'graveyard');
  check('Gravecrawler: no Zombie, not castable from the graveyard', !g.castSelfOk(gc) && !L.legalActions(g).some(a => a.card === gc || (a.obj === gc)));
  put(g, 'Diregraf Ghoul'); dirtyAll(t);
  check('Gravecrawler: with a Zombie (Diregraf Ghoul), castable from the graveyard', g.castSelfOk(gc));
  const sq = put(g, 'Squee, the Immortal', 'graveyard');
  check('Squee, the Immortal: plain line, castable from the graveyard', g.castSelfOk(sq));
  g.move(sq, 'exile'); check('Squee, the Immortal: and from exile', g.castSelfOk(sq));
}
{
  const { t, g, op, put } = pod(['Oathsworn Vampire', 'Undead Sprinter']);
  const ov = put(g, 'Oathsworn Vampire', 'graveyard'), us = put(g, 'Undead Sprinter', 'graveyard');
  check('Oathsworn Vampire: no life gained this turn, not castable', !g.castSelfOk(ov));
  g.gainLife ? g.gainLife(2) : (g.you.life += 2, g.you.lifeGainedTurn = (g.you.lifeGainedTurn || 0) + 2); dirtyAll(t);
  check('Oathsworn Vampire: after gaining life, castable', g.castSelfOk(ov), g.skips && [...g.skips]);
  check('Undead Sprinter: no creature died, not castable', !g.castSelfOk(us));
  check('Undead Sprinter: alternative line read (cast_self)', (us.def.alternative || []).some(a => RC.alternative(a, us.def).kind === 'cast_self'));
}
{
  const { g, put } = pod(['Quilled Greatwurm', 'Sabin, Master Monk', 'Their Number Is Legion']);
  const qg = put(g, 'Quilled Greatwurm', 'graveyard'), sb = put(g, 'Sabin, Master Monk', 'graveyard'), tn = put(g, 'Their Number Is Legion', 'graveyard');
  // T108: the line is read now (castSelf extra; mode 'gyextra', rows in scripts/sim-part-t108-test.js): still never cast from
  // the graveyard for its mana cost alone, and with no counters to remove not castable from there at all
  check('Quilled Greatwurm: "by removing six counters … in addition" is read: not castable from the graveyard for its mana cost alone, nor with no counters to remove', !g.castSelfOk(qg) && !RC.unreadAlternative(qg.def) && !!qg.def.castSelfExtra && !g.gyExtraOk(qg));
  // (T326: "using its blitz ability" is read now: castSelfVia 'blitz', rows in scripts/sim-part-t326-test.js)
  check('Sabin, Master Monk: "using its blitz ability" is read: not cast from the graveyard for its mana cost', !g.castSelfOk(sb) && !RC.unreadAlternative(sb.def));
  check('Their Number Is Legion: plain line read and castable', g.castSelfOk(tn) && !RC.unreadAlternative(tn.def));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
