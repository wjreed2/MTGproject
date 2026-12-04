#!/usr/bin/env node
'use strict';
// engine2/sim kernel tests (no DB/network; wired into `npm test`).
// Real CardIRs come from the committed sim fixtures (scripts/sim-snapshot-deck.js).

const fs = require('fs');
const path = require('path');
const sim = require('../engine2/sim');
const { Game } = require('../engine2/sim/game');
const { parseCost, parseProduced, planPayment } = require('../engine2/sim/mana');
const F = require('../engine2/sim/filter');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const fixture = slug => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'engine2', 'sim', 'fixtures', slug + '.json'), 'utf8'));
const krenko = fixture('krenko-goblins');

// A game with nothing shuffled or drawn, plus helpers to put named cards where a test wants them.
function table(fx, pilotOverrides) {
  const deck = sim.loadDeck(fx);
  const pilot = Object.assign(sim.makePilot({}), pilotOverrides);
  const g = new Game(deck, { pilot, rng: sim.mulberry32(1), trace: true });
  g.turn = 1; g.turnSeq = 1; g.turnKey = 'y1'; g.phase = 'main1'; g.turnDamage = 0; g.turnCasts = 0; g.turnMana = 0;
  const find = name => g.you.library.find(o => o.def.name === name) || g.you.command.find(o => o.def.name === name);
  const put = (name, zone, ready) => { const o = find(name); if (!o) throw new Error('not in deck: ' + name); g.move(o, zone || 'battlefield'); if (ready !== false) o.sick = false; g.flush(); return o; };
  return { g, put, find, lands: n => { const out = []; for (let i = 0; i < n; i++) out.push(put('Mountain')); return out; } };
}
const goblins = g => g.bf.filter(o => o.def.subLc.includes('goblin'));
const tokens = g => g.bf.filter(o => o.isToken);

console.log('mana — costs, produced mana, payment');
{
  const c = parseCost('{2}{R}{R}');
  check('parseCost {2}{R}{R}', c.generic === 2 && c.pips.join('') === 'RR' && c.mv === 4, c);
  check('hybrid + phyrexian', parseCost('{W/U}{U/P}').pips[0] === 'WU' && parseCost('{W/U}{U/P}').life === 2);
  check('produced "{R}{R}"', parseProduced('{R}{R}', 1, 'R').join() === 'R,R');
  check('produced bare "C" ×2 (Sol Ring)', parseProduced('C', 2, 'R').join() === 'C,C');
  check('produced "any color…" clamps to identity', parseProduced("any color in your commander's color identity", 1, 'UB').join() === 'UB');
  check('produced "W, U, or B" is one flexible unit', parseProduced('W, U, or B', 1, 'WUBG').join() === 'WUB');
  check('unreadable mana is null, not guessed', parseProduced('mana equal to its power', 1, 'R') === null);
  const src = (id, ...units) => ({ id, units });
  check('colour matching uses the dual for the off-colour pip', !!planPayment(parseCost('{U}{B}'), [], [src(1, 'U'), src(2, 'UB')]));
  check('cannot pay {U}{U} from U + B', planPayment(parseCost('{U}{U}'), [], [src(1, 'U'), src(2, 'B')]) === null);
  const p = planPayment(parseCost('{1}'), [], [src(1, 'C', 'C'), src(2, 'R')]);
  check('generic {1} prefers the single land over wasting Sol Ring', p && p.tap.join() === '2', p);
  const p2 = planPayment(parseCost('{1}{R}'), [], [src(1, 'C', 'C'), src(2, 'R')]);
  check('{1}{R}: Mountain for R, Sol Ring floats one', p2 && p2.tap.length === 2 && p2.poolAfter.join() === 'C', p2);
}

console.log('kernel — Krenko doubles, lords pump, ETB damage');
{
  const { g, put, lands } = table(krenko);
  lands(4);
  const kr = put('Krenko, Mob Boss');
  put('Goblin Chieftain'); put('Rundvelt Hordemaster');
  const rec = kr.def.activated[0];
  g.activate(kr, rec, g.activatable(kr, rec));
  check('Krenko makes one token per Goblin (3)', tokens(g).length === 3, tokens(g).length);
  check('Krenko is tapped', kr.tapped === true);
  const tok = tokens(g)[0];
  check('token is 3/3 with haste under two lords', g.chars(tok).power === 3 && g.chars(tok).toughness === 3 && g.hasKw(tok, 'haste'), g.chars(tok));
  check('Chieftain does not pump itself', g.chars(g.bf.find(o => o.def.name === 'Goblin Chieftain')).power === 3);
  put('Impact Tremors');
  const before = g.opps.map(o => o.life).join();
  kr.tapped = false; g.dirty();
  g.activate(kr, rec, g.activatable(kr, rec));
  check('second activation doubles again (6 more)', tokens(g).length === 9, tokens(g).length);
  check('Impact Tremors pings each opponent per token', g.opps.every(o => o.life === 40 - 6), before + ' → ' + g.opps.map(o => o.life).join());
}

console.log('kernel — costs');
{
  const { g, put, find, lands } = table(krenko);
  lands(3);
  const matron = find('Goblin Matron');
  g.move(matron, 'hand');
  check('Goblin Matron costs 3', g.spellCost(matron, 'hand').generic === 2);
  put('Goblin Warchief');
  check('Goblin Warchief makes Goblin spells cost 1 less', g.spellCost(matron, 'hand').generic === 1);
  const bolt = find('Lightning Bolt'); g.move(bolt, 'hand');
  check('…but not non-Goblin spells', g.spellCost(bolt, 'hand').generic === 0 && g.spellCost(bolt, 'hand').pips.length === 1);
  const untaxed = g.spellCost(g.commander, 'command').generic;
  g.you.commanderCasts = 2;
  check('commander tax is +2 per earlier cast', g.spellCost(g.commander, 'command').generic === untaxed + 4);
  const act = find('Blasphemous Act'); g.move(act, 'hand');
  check('Blasphemous Act costs 1 less per creature', g.spellCost(act, 'hand').generic === 8 - g.bf.filter(o => o.def.isCreature).length);
}

console.log('kernel — conservative when it cannot read something');
{
  const { g, put } = table(krenko);
  const lackey = put('Goblin Lackey');
  check('unknown filter text does not match', F.matches(g, { types: ['creature'], text: 'that was dealt damage by a Wizard this turn' }, lackey, lackey) === false);
  check('…and is logged against the card', [...(g.skips.get('Goblin Lackey') || [])].some(r => r.startsWith('filter:')));
  check('unknown condition is null (not true)', F.condition(g, { text: 'if an opponent cast two or more spells last turn' }, { src: lackey }) === null);
  check('a bare "this card" filter matches nothing else', F.matches(g, { or_self: true }, put('Goblin King'), lackey) === false);
  const bc = put('Battle Cry Goblin');
  bc.attacking = true; g.emit('attack', { obj: bc }); g.flush();
  check('trigger with an unreadable condition is skipped', tokens(g).length === 0);
  check('…and logged', [...(g.skips.get('Battle Cry Goblin') || [])].some(r => r.startsWith('trigger condition')));
}
{
  const { g, put } = table(krenko);
  const pur = put('Purphoros, God of the Forge');
  check('Purphoros is not a creature below devotion 5', g.isCreature(pur) === false);
  check('…so it cannot attack', g.pilot.chooseAttackers(g).length === 0);
  put('Goblin Chieftain'); put('Goblin King');
  check('…and becomes one at devotion 5', g.isCreature(pur) === true);
}

console.log('kernel — combat triggers');
{
  const { g, put, find } = table(krenko);
  put('Goblin Lackey');
  const boss = find('Siege-Gang Commander'); g.move(boss, 'hand');
  g.combatPhase(0);
  check('Goblin Lackey connects and puts a Goblin from hand onto the battlefield', boss.zone === 'battlefield');
  check('…whose own ETB then fires (3 tokens)', tokens(g).length === 3, tokens(g).length);
  check('combat damage reached an opponent', g.opps.some(o => o.life === 39));
}

console.log('pilot — goldfish policy');
{
  const { g, put, find } = table(krenko);
  for (let i = 0; i < 9; i++) put('Mountain');
  put('Goblin Chieftain');
  const pilot = g.pilot;
  const act = find('Blasphemous Act'); g.move(act, 'hand');
  check('never casts a sweeper into its own board', pilot.priority(g, act) < 0);
  const bolt = find('Lightning Bolt'); g.move(bolt, 'hand');
  check('burn goes face', pilot.priority(g, bolt) > 0);
  const vb = find('Vandalblast'); g.move(vb, 'hand');
  check('removal with nothing to hit is a dead card', pilot.priority(g, vb) < 0);
  check('the commander outranks ordinary spells', pilot.priority(g, g.commander) > pilot.priority(g, bolt));
}
{
  const tal = fixture('talrand-spellslinger');
  const { g, find } = table(tal);
  const cs = find('Counterspell'); g.move(cs, 'hand');
  check('a counterspell is dead in strict goldfish', g.pilot.priority(g, cs) < 0);
  const opt = find('Opt'); g.move(opt, 'hand');
  check('a cantrip is not', g.pilot.priority(g, opt) > 0);
}

console.log('scripted three-turn goldfish from IR only (engine2-plan §8, S1 gate)');
{
  const deck = sim.loadDeck(krenko);
  const script = { 1: ['Mountain', 'Goblin Chirurgeon'], 2: ['Mountain', 'Goblin Instigator'], 3: ['Mountain', 'Goblin Chieftain'] };
  const pilot = Object.assign(sim.makePilot({}), {
    mainPhase(g) {
      if (g.phase !== 'main1') return;
      for (const name of script[g.turn] || []) {
        const o = g.you.hand.find(c => c.def.name === name);
        if (!o) throw new Error(`turn ${g.turn}: ${name} not in hand (${g.you.hand.map(c => c.def.name).join(', ')})`);
        if (o.def.isLand) g.playLand(o); else g.cast(o, g.castable(o, 'hand'));
      }
    },
  });
  const g = new Game(deck, { pilot, rng: sim.mulberry32(1), trace: true });
  const want = ['Mountain', 'Goblin Chirurgeon', 'Mountain', 'Goblin Instigator', 'Mountain', 'Goblin Chieftain', 'Sol Ring'];
  const hand = want.map(n => g.you.library.find(o => o.def.name === n && o.zone === 'library' && !o._taken && (o._taken = true)));
  for (const o of hand) g.move(o, 'hand');
  for (g.turn = 1; g.turn <= 3; g.turn++) g.yourTurn(false);
  const lifeLost = g.opps.reduce((s, o) => s + (40 - o.life), 0);
  // T2: Chirurgeon (0/2) attacks for 0. T3: Chieftain (haste, 2) + Chirurgeon 1 + Instigator 2 + its token 2 = 7.
  check('three turns of land, spell, attack deal 0 + 7 damage', lifeLost === 7, lifeLost);
  check('board is 3 lands, 3 Goblin cards, 1 token', g.bf.filter(o => o.def.isLand).length === 3 && goblins(g).length === 4 && tokens(g).length === 1,
    g.bf.map(o => o.def.name).join(', '));
  check('one card drawn per turn', g.you.hand.length === 7 - 6 + 3, g.you.hand.length);
  check('nothing skipped on a fully structured line', g.skips.size === 0, [...g.skips.keys()]);
}

console.log('Monte Carlo — determinism and sanity bands');
{
  const a = sim.simulate(krenko, { games: 150, seed: 5 }), b = sim.simulate(krenko, { games: 150, seed: 5 });
  delete a.ms; delete b.ms;
  check('same seed, same result', JSON.stringify(a) === JSON.stringify(b));
  const c = sim.simulate(krenko, { games: 150, seed: 6 }); delete c.ms;
  check('different seed, different games', JSON.stringify(a) !== JSON.stringify(c));
  check('Krenko wins nearly every goldfish game', a.winRate >= 0.95, a.winRate);
  check('Krenko median clock is turn 6–9', a.medianAll >= 6 && a.medianAll <= 9, a.medianAll);
  check('no win before turn 4', a.fastest >= 4, a.fastest);
  check('no kernel caps hit', a.kernelNotes.length === 0, a.kernelNotes);
  check('unmodelled list names only deck cards', a.unmodelled.length > 0 && a.unmodelled.length < 25, a.unmodelled.length);
  const t = sim.simulate(fixture('talrand-spellslinger'), { games: 150, seed: 5 });
  check('Talrand is slower than Krenko', t.medianAll > a.medianAll, [t.medianAll, a.medianAll]);
  const fire = sim.simulate(fixture('talrand-spellslinger'), { games: 150, seed: 5, interaction: 'fire' });
  check('letting interaction fire never slows a deck', fire.winByTurn[11] >= t.winByTurn[11] - 0.05, [fire.winByTurn[11], t.winByTurn[11]]);
  const s = sim.simulate(fixture('sythis-enchantress'), { games: 100, seed: 5 });
  check('Sythis runs clean (no caps, some wins)', s.kernelNotes.length === 0 && s.winRate > 0.5, [s.winRate, s.kernelNotes]);
  const tr = sim.traceGame(krenko, { seed: 3 });
  check('trace narrates turns', tr.lines.some(l => /── Turn 1 ──/.test(l)) && tr.lines.some(l => /^cast /.test(l)));
}

console.log(`\nsim kernel: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
