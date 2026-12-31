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
function table(fx, pilotOverrides, gameOpts) {
  const deck = sim.loadDeck(fx);
  const pilot = Object.assign(sim.makePilot({}), pilotOverrides);
  const g = new Game(deck, Object.assign({ pilot, rng: sim.mulberry32(1), trace: true }, gameOpts));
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
  check('"{B}{R}" with n = 2 (the symbol count, as some IR writes it) is two mana, not four', parseProduced('{B}{R}', 2, 'BR').join() === 'B,R' && parseProduced('{G}', 2, 'G').join() === 'G,G');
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
  check('unknown filter text does not match', F.matches(g, { types: ['creature'], text: 'that was frobnicated by a Wizard this turn' }, lackey, lackey) === false);
  check('…and is logged against the card', [...(g.skips.get('Goblin Lackey') || [])].some(r => r.startsWith('filter:')));
  check('unknown condition is null (not true)', F.condition(g, { text: 'if an opponent cast two or more spells last turn' }, { src: lackey }) === null);
  check('a bare "this card" filter matches nothing else', F.matches(g, { or_self: true }, put('Goblin King'), lackey) === false);
  const counted = put('Goblin Chieftain'); counted.counters = { '+1/+1': 1 };
  check('"with +1/+1 counters on them" (no article, v7 Herald of Secret Streams) reads the counters', F.matches(g, { types: ['creature'], text: 'with +1/+1 counters on them' }, counted, null) === true && F.matches(g, { types: ['creature'], text: 'with +1/+1 counters on them' }, lackey, null) === false);
  const bc = put('Battle Cry Goblin');
  bc.attacking = true; g.emit('attack', { obj: bc }); g.flush();
  check('a trigger whose condition is not met does nothing ("attacked with total power 6 or greater")', tokens(g).length === 0);
  check('…and a condition that is understood is not logged as skipped', ![...(g.skips.get('Battle Cry Goblin') || [])].some(r => r.startsWith('trigger condition')));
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

// ── Synthetic cards (hand-written IR in the shapes the extractor emits) for mechanics the
//    three fixture decks do not contain.
const face = (o) => Object.assign({ mana_cost: null, types: { super: [], card: [], sub: [] }, colors: [], keywords: [], abilities: [], restrictions: [], costs: { additional: [], alternative: [] }, loyalty: null, pt: null }, o);
const card = (name, f, extra) => Object.assign({ name, qty: 1, row: {}, ir: { layout: 'normal', roles: [], provides: [], faces: [face(f)] } }, extra);
const T = (card_, sub, sup) => ({ super: sup || [], card: card_, sub: sub || [] });
const bear = { name: 'Bear', types: 'Creature — Bear', pt: '2/2', colors: ['G'] };
const synth = {
  name: 'Synthetic', commander: 'Eminent One',
  cards: [
    card('Eminent One', { mana_cost: '{4}{U}{B}', types: T(['Creature'], ['Wizard'], ['Legendary']), colors: ['U', 'B'], pt: { power: '4', toughness: '4' }, abilities: [
      { kind: 'triggered', trigger: { event: 'cast_spell', subject: { sub: ['Ninja'], types: ['spell'] }, controller_scope: 'you', condition: { text: 'if Eminent One is in the command zone or on the battlefield' } },
        effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: bear, target: { who: 'you' } }], text: 'Eminence — Whenever you cast a Ninja spell, if Eminent One is in the command zone or on the battlefield, create a 2/2 Bear.' }] },
      { commander: true, row: { color_identity_json: ['U', 'B', 'G', 'W'] } }),
    card('Island', { types: T(['Land'], ['Island'], ['Basic']) }, { qty: 6 }),
    card('Swamp', { types: T(['Land'], ['Swamp'], ['Basic']) }, { qty: 6 }),
    card('Test Signet', { mana_cost: '{2}', types: T(['Artifact']), abilities: [
      { kind: 'mana', cost: { mana: '{1}', tap: true }, effects: [{ op: 'add_mana', mana: '{U}{B}', target: { who: 'you' } }], text: '{1}, {T}: Add {U}{B}.' }] }),
    card('Test Walker', { mana_cost: '{2}{U}', types: T(['Planeswalker'], ['Tester'], ['Legendary']), colors: ['U'], loyalty: 3, abilities: [
      { kind: 'activated', cost: { other: '+1' }, activation_limit: 'sorcery_only', effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: bear, target: { who: 'you' } }], text: '+1: Create a 2/2 Bear.' },
      { kind: 'activated', cost: { other: '−4' }, activation_limit: 'sorcery_only', effects: [{ op: 'draw', n: { kind: 'fixed', value: 3 }, target: { who: 'you' } }], text: '−4: Draw three cards.' }] }),
    card('Test Ninja', { mana_cost: '{3}{U}', types: T(['Creature'], ['Human', 'Ninja']), colors: ['U'], pt: { power: '3', toughness: '2' }, keywords: [{ name: 'Ninjutsu', param: '{U}' }], abilities: [
      { kind: 'activated', cost: { mana: '{U}', other: 'Return an unblocked attacker you control to hand' }, effects: [{ op: 'play_from_zone', zone_from: 'hand', zone_to: 'battlefield' }], text: 'Ninjutsu {U}' },
      { kind: 'triggered', trigger: { event: 'deal_combat_damage', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Whenever this creature deals combat damage to a player, draw a card.' }] }),
    card('Test Scout', { mana_cost: '{U}', types: T(['Creature'], ['Human', 'Scout']), colors: ['U'], pt: { power: '1', toughness: '1' } }),
    card('Test Doubler', { mana_cost: '{4}{G}', types: T(['Enchantment']), colors: ['G'], abilities: [
      { kind: 'replacement', replaces: { event: 'token_created', scope: { controller: 'you' } }, effects: [{ op: 'create_token', n: { kind: 'variable', formula: 'twice that many' } }], text: 'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.' }] }),
    card('Test Elf', { mana_cost: '{1}{G}', types: T(['Creature'], ['Elf']), colors: ['G'], pt: { power: '1', toughness: '1' }, abilities: [
      { kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: bear, target: { who: 'you' } }], text: 'When this creature enters, create a 2/2 Bear.' }] }),
    card('Test Lion', { mana_cost: '{1}{W}', types: T(['Creature'], ['Cat']), colors: ['W'], pt: { power: '2', toughness: '2' }, abilities: [
      { kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'bounce', target: { who: 'you', object: { types: ['creature'], controller: 'you' } }, zone_to: 'hand', text: "return a creature you control to its owner's hand" }], text: "When this creature enters, return a creature you control to its owner's hand." }] }),
    card('Test Class', { mana_cost: '{G}', types: T(['Enchantment'], ['Class']), colors: ['G'], abilities: [
      { kind: 'activated', cost: { mana: '{1}{U}', other: 'Level 2' }, activation_limit: 'sorcery_only', effects: [{ op: 'grant_ability', text: 'Creatures you control get +1/+1.' }], text: '{1}{U}: Level 2' },
      { kind: 'static', applies_to: { types: ['creature'], controller: 'you', all: true }, effects: [{ op: 'pump', pump: { p: 1, t: 1 }, duration: 'permanent' }], text: 'Creatures you control get +1/+1.' }] }, null),
    card('Test Wagon', { mana_cost: '{2}', types: T(['Artifact'], ['Vehicle']), pt: { power: '5', toughness: '5' }, keywords: [{ name: 'Crew', param: '1' }] }),
    card('Test Oracle', { mana_cost: '{G}{U}', types: T(['Creature'], ['Snake']), colors: ['G', 'U'], pt: { power: '1', toughness: '1' }, abilities: [
      { kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [
        { op: 'reveal', target: { who: 'you' }, n: { kind: 'fixed', value: 1 }, zone_from: 'library', text: 'reveal the top card of your library' },
        { op: 'branch', condition: { text: "If it's a land card" }, sub: [{ op: 'play_from_zone', zone_from: 'library', zone_to: 'battlefield', text: 'put it onto the battlefield' }] },
        { op: 'branch', condition: { text: 'Otherwise' }, sub: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, zone_from: 'library', zone_to: 'hand', text: 'put it into your hand' }] }], text: 'When this creature enters, reveal the top card of your library. If it\'s a land card, put it onto the battlefield. Otherwise, put that card into your hand.' }] }),
  ],
};
synth.cards.find(c => c.name === 'Test Class').ir.layout = 'class';
synth.cards.push({ name: 'Test Pathway', qty: 1, row: {}, ir: { layout: 'modal_dfc', roles: [], provides: [], faces: [
  face({ mana_cost: '{5}{B}{B}', types: T(['Sorcery']), colors: ['B'], abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'Draw two cards.' }] }),
  face({ types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'B' }], text: '{T}: Add {B}.' }] })] } });

function synthTable() {
  const t = table(synth);
  t.lands = n => { const out = []; for (let i = 0; i < n; i++) out.push(t.put(i % 2 ? 'Swamp' : 'Island')); return out; };
  return t;
}

console.log('mana — sources with an input cost (Signets)');
{
  const land = { id: 1, units: ['G'] }, signet = { id: 2, units: ['U', 'B'], input: 1, inputPips: [] };
  check('land + Signet pays {U}{B}', !!planPayment(parseCost('{U}{B}'), [], [land, signet]));
  check('a Signet cannot pay for itself', planPayment(parseCost('{1}'), [], [signet]) === null);
  check('land + Signet is two mana, not three', !!planPayment(parseCost('{2}'), [], [land, signet]) && planPayment(parseCost('{3}'), [], [land, signet]) === null);
  const { g, put, lands } = synthTable();
  lands(1); put('Test Signet');
  check('kernel counts land + Signet as 2 available', g.available() === 2, g.available());
  check('nothing logged as skipped for the Signet', !g.skips.has('Test Signet'), [...g.skips]);
}

console.log('planeswalkers');
{
  const { g, put } = synthTable();
  const pw = put('Test Walker');
  check('enters with its loyalty', pw.counters.loyalty === 3, pw.counters);
  check('the −4 is not offered at 3 loyalty', g.loyaltyOptions(pw).length === 1);
  g.activateLoyalty(pw, g.loyaltyOptions(pw)[0]);
  check('+1 adds loyalty and makes the token', pw.counters.loyalty === 4 && tokens(g).length === 1, pw.counters);
  check('one loyalty ability a turn', g.loyaltyOptions(pw).length === 0);
  g.turnKey = 'y2';
  const minus = g.loyaltyOptions(pw).find(r => r.loyalty === -4);
  const hand = g.you.hand.length;
  g.activateLoyalty(pw, minus);
  check('−4 draws three and the walker dies at 0', g.you.hand.length === hand + 3 && pw.zone === 'graveyard', pw.zone);
  check('no planeswalker skip logged', !g.skips.has('Test Walker'), [...g.skips]);
}

console.log('ninjutsu, crew, eminence');
{
  const { g, put, lands, find } = synthTable();
  lands(2);
  const scout = put('Test Scout');
  const ninja = put('Test Ninja', 'hand');
  const hand = g.you.hand.length;
  g.combatPhase(0);
  check('the ninja swapped in for the attacker', ninja.zone === 'battlefield' && scout.zone === 'hand', ninja.zone + '/' + scout.zone);
  check('it connected and drew a card', g.you.hand.length === hand + 1 && g.opps.some(o => o.life === 37), g.opps.map(o => o.life));
  check('ninjutsu is not a cast: no eminence trigger', tokens(g).length === 0);
  g.move(ninja, 'hand'); lands(4); for (const o of g.bf) o.tapped = false; g.dirty();
  g.cast(ninja, g.castable(ninja, 'hand'));
  check('eminence triggers from the command zone on a real cast', tokens(g).length === 1 && g.commander.zone === 'command', tokens(g).length);
  const wagon = put('Test Wagon');
  check('an uncrewed Vehicle is not a creature', !g.isCreature(wagon));
  g.turnKey = 'y2'; for (const o of g.bf) { o.tapped = false; o.sick = false; } g.dirty();
  const before = g.opps.reduce((s, o) => s + o.life, 0);
  g.combatPhase(0);
  check('the pilot crews it with the weakest body and attacks for more', wagon.crewedKey === 'y2' && before - g.opps.reduce((s, o) => s + o.life, 0) >= 8, before - g.opps.reduce((s, o) => s + o.life, 0));
}

console.log('doublers, blink, class levels, double-faced lands, "otherwise"');
{
  const { g, put, lands, find } = synthTable();
  lands(4);
  put('Test Doubler');
  const elf = put('Test Elf');
  check('token doubler: one Bear becomes two', tokens(g).length === 2, tokens(g).length);
  put('Test Lion');
  check('self-bounce picks the creature with the enters-trigger', elf.zone === 'hand', elf.zone);
  const cls = put('Test Class');
  check('a Class ability behind level 2 is off at level 1', g.chars(tokens(g)[0]).power === 2, g.chars(tokens(g)[0]));
  const up = cls.def.activated.find(r => r.levelUp === 2);
  g.activate(cls, up, g.activatable(cls, up));
  check('…and on after levelling up', cls.level === 2 && g.chars(tokens(g)[0]).power === 3, g.chars(tokens(g)[0]));
  const path = put('Test Pathway', 'hand');
  const n = g.bf.filter(o => o.def.isLand).length;
  g.you.landsPlayed = 0;
  g.playLand(path, { back: true });
  check('a modal double-faced card can be played as its land face', g.bf.filter(o => o.def.isLand).length === n + 1 && path.def.isLand);
  g.move(path, 'hand');
  check('…and is its front face again in hand', !path.def.isLand && path.def.name === 'Test Pathway');
  // Oracle: top card a land → battlefield; otherwise → hand.
  const top = g.you.library[0];
  const handBefore = g.you.hand.length, landsBefore = g.bf.filter(o => o.def.isLand).length;
  put('Test Oracle');
  const wentRight = top.def.isLand ? g.bf.filter(o => o.def.isLand).length === landsBefore + 1 && top.zone === 'battlefield' : top.zone === 'hand' && g.you.hand.length === handBefore + 1;
  check('"if it\'s a land card … otherwise …" sends the revealed card the right way', wentRight, top.def.name + ' → ' + top.zone);
  check('none of these cards logged a skip', ['Test Doubler', 'Test Lion', 'Test Class', 'Test Pathway', 'Test Oracle'].every(nm => !g.skips.has(nm)), [...g.skips].map(([k, v]) => k + ': ' + [...v].join('|')));
}

console.log('conditions — "you control …" and friends');
{
  const { g, put, lands } = synthTable();
  lands(6);
  const c = text => F.condition(g, { text }, { src: null });
  check('six or more lands', c('If you control six or more lands') === true && c('if you control seven or more lands') === false);
  check('a Swamp or a Mountain', c('Activate only if you control a Swamp or a Mountain.') === true);
  check('named cards', c("If you control an Island and a Test Signet") === false);
  check('creature with power 4 or greater', c('if you control a creature with power 4 or greater') === false);
  check('a phrase it cannot parse stays unreadable, not guessed', c('if you control more creatures than each opponent') === null);
  check('hand size', c('if you have no cards in hand') === (g.you.hand.length === 0));
}

console.log('opponents — a typical table makes its own choices');
{
  const tithe = card('Test Tithe', { mana_cost: '{3}{W}', types: T(['Enchantment']), colors: ['W'], abilities: [
    { kind: 'triggered', trigger: { event: 'draw', subject: { controller: 'opp' }, controller_scope: 'opponent' }, effects: [
      { op: 'branch', condition: { text: "that player may pay {2}. If the player doesn't" }, sub: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Treasure', types: 'Artifact — Treasure' }, target: { who: 'you' } }] }],
      text: "Whenever an opponent draws a card, that player may pay {2}. If the player doesn't, you create a Treasure token." }] });
  const study = card('Test Study', { mana_cost: '{2}{U}', types: T(['Enchantment']), colors: ['U'], abilities: [
    { kind: 'triggered', trigger: { event: 'cast_spell', subject: { controller: 'opp' }, controller_scope: 'opponent' }, effects: [
      { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'you may draw a card unless that player pays {1}' }],
      text: 'Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.' }] });
  const rack = card('Test Rack', { mana_cost: '{B}', types: T(['Sorcery']), colors: ['B'], abilities: [
    { kind: 'static', effects: [{ op: 'lose_life', n: { kind: 'fixed', value: 3 }, target: { who: 'each_opponent' }, text: 'Each opponent loses 3 life unless they discard a card.' }], text: 'Each opponent loses 3 life unless they discard a card.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([tithe, study, rack]) });
  const mk = (opponents, opponent) => { const t = table(deck, null, opponent ? { opponents, opponent } : { opponents }); return t; };
  const treasures = g => g.you.battlefield.filter(o => o.def.name === 'Treasure').length;

  // Tithe: the opponent's own policy decides.
  let { g, put } = mk('typical', { payTax: () => true, discardInstead: () => false, playsLand: () => false, nextSpell: () => null });
  put('Test Tithe');
  g.opps[0].mana = 5; g.oppDraw(g.opps[0], 1); g.flush();
  check('an opponent who pays {2} for the Tithe gives no Treasure', treasures(g) === 0 && g.opps[0].mana === 3, [treasures(g), g.opps[0].mana]);
  ({ g, put } = mk('typical', { payTax: () => false, discardInstead: () => false, playsLand: () => false, nextSpell: () => null }));
  put('Test Tithe');
  g.opps[0].mana = 5; g.oppDraw(g.opps[0], 2); g.flush();
  check('one who does not pay gives a Treasure per card drawn', treasures(g) === 2 && g.opps[0].mana === 5, treasures(g));
  check('their hand and library move', g.opps[0].hand === 9 && g.opps[0].library === 90, [g.opps[0].hand, g.opps[0].library]);

  // The default policy.
  ({ g, put } = mk('typical'));
  put('Test Tithe');
  g.opps[0].mana = 1; g.oppDraw(g.opps[0], 1); g.flush();
  check('the default opponent cannot pay with one mana', treasures(g) === 1, treasures(g));
  g.opps[1].mana = 6; g.oppDraw(g.opps[1], 1); g.flush();
  check('…and pays when flush with mana', treasures(g) === 1 && g.opps[1].mana === 4, [treasures(g), g.opps[1].mana]);
  g.actingOpp = g.opps[2]; g.opps[2].mana = 3; g.opps[2].spellsTurn = 0; g.oppDraw(g.opps[2], 1); g.flush(); g.actingOpp = null;
  check('…but keeps its mana to develop on its own turn', treasures(g) === 2 && g.opps[2].mana === 3, [treasures(g), g.opps[2].mana]);
  check('your own draws never trigger it', (() => { const n = treasures(g); g.draw(1); g.flush(); return treasures(g) === n; })());
  check('no skip logged for the Tithe', !g.skips.has('Test Tithe'), [...g.skips]);

  // Rhystic Study on a whole opponent turn.
  ({ g, put } = mk('typical', { payTax: () => false, discardInstead: () => false, playsLand: () => true, nextSpell: (gg, o) => (o.spellsTurn < 2 && o.mana >= 1 ? { cost: 1, type: 'instant' } : null) }));
  put('Test Study');
  const h0 = g.you.hand.length;
  g.opps[0].lands = 3; g.oppTurn(g.opps[0]);
  check('an unpaid Study draws a card per opponent spell', g.you.hand.length === h0 + 2, g.you.hand.length - h0);
  check('the opponent played a land and spent mana on spells', g.opps[0].lands === 4 && g.opps[0].mana === 2 && g.opps[0].hand === 5, [g.opps[0].lands, g.opps[0].mana, g.opps[0].hand]);
  ({ g, put } = mk('typical', { payTax: () => true, discardInstead: () => false, playsLand: () => true, nextSpell: (gg, o) => (o.spellsTurn < 1 ? { cost: 1, type: 'instant' } : null) }));
  put('Test Study');
  const h1 = g.you.hand.length;
  g.opps[0].lands = 3; g.oppTurn(g.opps[0]);
  check('a paid Study draws nothing', g.you.hand.length === h1 && g.opps[0].mana === 2, [g.you.hand.length - h1, g.opps[0].mana]);
  check('no skip logged for the Study', !g.skips.has('Test Study'), [...g.skips]);

  // Discard or lose life.
  ({ g, put } = mk('typical'));
  g.opps[0].hand = 7; g.opps[1].hand = 0; g.opps[2].hand = 2;
  { const rackObj = g.you.library.find(o => o.def.name === 'Test Rack'); for (const rec of rackObj.def.statics) require('../engine2/sim/effects').run(g, rec.a.effects, { src: rackObj, spell: true }); }
  check('a full hand discards; an empty or thin one takes the 3', g.opps[0].life === 40 && g.opps[0].hand === 6 && g.opps[1].life === 37 && g.opps[2].life === 37, g.opps.map(o => [o.life, o.hand]));

  // Silent opponents do nothing, pay nothing.
  ({ g, put } = mk('silent'));
  put('Test Tithe'); put('Test Study');
  const h2 = g.you.hand.length;
  for (const o of g.opps) g.oppTurn(o);
  check('silent opponents trigger nothing', treasures(g) === 0 && g.you.hand.length === h2 && g.opps[0].library === 91, [treasures(g), g.opps[0].library]);
}

console.log('counters, draw replacements and not decking yourself');
{
  const cr = (name, cost, p, t, abilities, kw) => card(name, { mana_cost: cost, types: T(['Creature'], ['Beast']), colors: ['G'], pt: { power: String(p), toughness: String(t) }, abilities: abilities || [], keywords: kw || [] });
  const moth = cr('Test Moth', '{2}{W}{W}', 3, 4, [
    { kind: 'triggered', trigger: { event: 'dies', subject: { types: ['creature'], controller: 'you', text: 'without flying' }, controller_scope: 'you' }, effects: [
      { op: 'reanimate', zone_from: 'graveyard', zone_to: 'battlefield', target: { who: 'owner' }, text: "return it to the battlefield under its owner's control" },
      { op: 'put_counter', counter_kind: 'flying', n: { kind: 'fixed', value: 1 }, target: { who: 'owner' }, text: 'with a flying counter on it' }],
      text: 'Whenever a creature you control without flying dies, return it to the battlefield under its owner\'s control with a flying counter on it.' }], [{ name: 'Flying', param: null }]);
  const husk = cr('Test Husk', '{G}', 0, 0);
  const doubler = cr('Test Sower', '{1}{G}', 2, 2, [
    { kind: 'activated', cost: { mana: '{G}' }, effects: [{ op: 'put_counter', n: { kind: 'variable', formula: 'double the number of +1/+1 counters on each creature you control' }, counter_kind: '+1/+1', target: { who: 'you', object: { types: ['creature'], controller: 'you', all: true } } }], text: '{G}: Double the number of +1/+1 counters on each creature you control.' }]);
  const king = cr('Test King', '{4}{G}{G}', 4, 4, [
    { kind: 'replacement', replaces: { event: 'draw', scope: { controller: 'you' } }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' }, condition: { text: 'except the first one you draw in each of your draw steps' } }], text: 'If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead.' }]);
  const augur = cr('Test Augur', '{3}{G}{G}', 5, 4, [
    { kind: 'triggered', trigger: { event: 'end_step', controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 7 }, target: { who: 'you' } }], text: 'At the beginning of your end step, draw seven cards.' }]);
  const squirrel = cr('Test Squirrel', '{3}{G}', 1, 1, [
    { kind: 'triggered', trigger: { event: 'deal_combat_damage', subject: { types: ['creature'], controller: 'you' }, controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Whenever a creature you control deals combat damage to a player, draw a card.' }]);
  const sprawl = card('Test Sprawl', { mana_cost: '{G}', types: T(['Enchantment'], ['Aura']), colors: ['G'], keywords: [{ name: 'Enchant', param: 'Forest' }], abilities: [
    { kind: 'static', effects: [{ op: 'attach', target: { who: 'any', object: { types: ['land'], sub: ['Forest'] }, n_targets: 1 }, text: 'Enchant Forest' }], text: 'Enchant Forest' },
    { kind: 'triggered', trigger: { event: 'tapped_for_mana', subject: { sub: ['Forest'], text: 'enchanted Forest' }, controller_scope: 'any' }, effects: [{ op: 'add_mana', n: { kind: 'fixed', value: 1 }, mana: 'one mana of the chosen color', target: { who: 'controller' } }], text: 'Whenever enchanted Forest is tapped for mana, its controller adds an additional one mana of the chosen color.' }] });
  const forest = card('Forest', { types: T(['Land'], ['Forest'], ['Basic']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G' }], text: '{T}: Add {G}.' }] }, { qty: 30 });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([moth, husk, doubler, king, augur, squirrel, sprawl, forest]) });
  const mk = () => table(deck, null, { opponents: 'silent' });

  let { g, put, find } = mk();
  put('Test Moth');
  const h = put('Test Husk');
  check('a 0/0 returned with a flying counter is not returned again (no loop)', h.zone === 'graveyard' && !g.skips.has('(kernel)'), [h.zone, [...g.skips.keys()]]);
  const b = put('Test Scout'); g.addCounter(b, '-1/-1', 1); g.sba(); g.flush();
  check('a creature that dies comes back with flying', b.zone === 'battlefield' && g.hasKw(b, 'flying'), [b.zone, b.counters]);

  ({ g, put, find } = mk());
  const sw = put('Test Sower'), sc = put('Test Scout'); put('Forest');
  g.addCounter(sw, '+1/+1', 3); g.addCounter(sc, '+1/+1', 1);
  const rec = sw.def.activated[0]; const can = g.activatable(sw, rec);
  g.activate(sw, rec, can);
  check('doubling +1/+1 counters on each creature', sw.counters['+1/+1'] === 6 && sc.counters['+1/+1'] === 2, [sw.counters, sc.counters]);
  check('no skip logged for the doubler', !g.skips.has('Test Sower'), [...g.skips]);

  ({ g, put, find } = mk());
  put('Test King');
  let hand = g.you.hand.length; g.draw(1, { drawStep: true });
  check('the draw-step draw is not doubled', g.you.hand.length === hand + 1, g.you.hand.length - hand);
  hand = g.you.hand.length; g.draw(2);
  check('other draws are two cards each', g.you.hand.length === hand + 4, g.you.hand.length - hand);
  check('no skip logged for the draw replacement', !g.skips.has('Test King'), [...g.skips]);

  ({ g, put, find } = mk());
  const fo = put('Forest'); const aura = put('Test Sprawl');
  check('a land Aura that enchants nothing adds nothing (it is not a mana source of its own)', g.available() === 1 && !g.sources().some(s => s.obj === aura), g.available());
  aura.attachedTo = fo; g.dirty();
  check('a land Aura counts as one more mana while it enchants its land', g.available() === 2 && !g.skips.has('Test Sprawl'), [g.available(), [...g.skips]]);

  // The pilot and forced draws.
  ({ g, put, find } = mk());
  for (let i = 0; i < 8; i++) put('Forest');
  const aug = find('Test Augur'); g.move(aug, 'hand');
  while (g.you.library.length > 12) g.move(g.you.library[0], 'exile');
  g.pilot.mainPhase(g);
  check('the pilot will not cast a draw-seven-every-turn engine into a 12-card library', aug.zone === 'hand', aug.zone);
  ({ g, put, find } = mk());
  for (let i = 0; i < 8; i++) put('Forest');
  const aug2 = find('Test Augur'); g.move(aug2, 'hand');
  g.pilot.mainPhase(g);
  check('…but does cast it with a full library', aug2.zone === 'battlefield', aug2.zone);
  ({ g, put, find } = mk());
  put('Test Squirrel'); const pack = ['Test Scout', 'Test Husk', 'Test Sower', 'Test King', 'Test Moth'].map(n => { const o = put(n); if (n === 'Test Husk') g.addCounter(o, '+1/+1', 1); return o; });
  while (g.you.library.length > 5) g.move(g.you.library[0], 'exile');
  const atk = g.pilot.chooseAttackers(g).length;
  check('with five cards left it attacks with fewer creatures than would draw them all', atk >= 1 && atk <= 3, atk);
}

console.log('keyword abilities that are triggers');
{
  const kc = (name, cost, p, t, kws, abilities) => card(name, { mana_cost: cost, types: T(['Creature'], ['Beast']), colors: ['G'], pt: { power: String(p), toughness: String(t) }, keywords: kws.map(([n, param]) => ({ name: n, param: param || null })), abilities: abilities || [] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([
    kc('Test Evolver', '{G}', 1, 1, [['Evolve']]), kc('Test Big', '{2}{G}', 3, 3, []), kc('Test Small', '{G}', 1, 1, []),
    kc('Test Echoer', '{1}{U}', 2, 2, [['Echo', '{1}{U}']]), Object.assign(kc('Test Vanisher', '{U}', 2, 2, [['Vanishing', '2']]), { row: { oracle_text: 'Vanishing 2' } }),   // K5: the printed line read/keyword.js reads
    kc('Test Remora', '{U}', 0, 3, [['Cumulative upkeep', '{1}']], [{ kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'you' }, effects: [{ op: 'put_counter', counter_kind: 'age', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { or_self: true } } }], text: 'Cumulative upkeep {1}' }]),
    kc('Test Extorter', '{1}{B}', 1, 1, [['Extort']]) ]) });
  const t = table(deck), g = t.g;
  const lands = n => { for (let i = 0; i < n; i++) t.put(i % 2 ? 'Swamp' : 'Island'); };
  const ev = t.put('Test Evolver'); t.put('Test Small');
  check('evolve does nothing for a creature that is not bigger', !(ev.counters && ev.counters['+1/+1']));
  t.put('Test Big');
  check('evolve adds a counter when a bigger creature enters', ev.counters && ev.counters['+1/+1'] === 1, JSON.stringify(ev.counters));
  const ech = t.put('Test Echoer');
  g.emit('upkeep'); g.flush();
  check('echo unpaid: the creature is sacrificed', ech.zone === 'graveyard', ech.zone);
  lands(4);
  const ech2 = t.find('Test Echoer') || ech; g.move(ech2, 'hand'); g.move(ech2, 'battlefield'); g.flush();
  g.emit('upkeep'); g.flush();
  check('echo paid once', ech2.zone === 'battlefield' && g.bf.filter(o => o.def.isLand && o.tapped).length === 2, [ech2.zone, g.bf.filter(o => o.def.isLand && o.tapped).length]);
  g.emit('upkeep'); g.flush();
  check('…and not asked for again', g.bf.filter(o => o.def.isLand && o.tapped).length === 2);
  const van = t.put('Test Vanisher');
  check('vanishing 2 enters with two time counters', van.counters && van.counters.time === 2, JSON.stringify(van.counters));
  g.emit('upkeep'); g.flush(); const mid = van.zone;
  g.emit('upkeep'); g.flush();
  check('…and is sacrificed when the last one comes off', mid === 'battlefield' && van.zone === 'graveyard', [mid, van.zone]);
  for (const o of g.bf) o.tapped = false; g.dirty();
  const rem = t.put('Test Remora');
  check('a keyword trigger replaces the same trigger spelled out in the card data', rem.def.triggers.length === 1 && rem.def.triggers[0].keyword);
  g.emit('upkeep'); g.flush(); const a1 = rem.counters.age, tapped1 = g.bf.filter(o => o.def.isLand && o.tapped).length;
  for (const o of g.bf) o.tapped = false; g.dirty();
  g.emit('upkeep'); g.flush(); g.emit('upkeep'); g.flush();
  check('cumulative upkeep costs one more each turn and is dropped when it gets dear', a1 === 1 && tapped1 === 1 && rem.zone === 'graveyard', [a1, tapped1, rem.zone]);
  for (const o of g.bf) o.tapped = false; g.dirty();
  for (const o of g.you.hand.slice()) g.move(o, 'exile');
  t.put('Test Extorter');
  const before = g.opps.map(o => o.life), mine = g.you.life;
  const sm = t.find('Test Small') || g.you.graveyard.find(o => o.def.name === 'Test Small');
  g.emit('cast_spell', { obj: ev, index: 1 }); g.flush();
  check('extort drains each opponent for 1 when the mana is spare', g.opps.every((o, i) => o.life === before[i] - 1) && g.you.life === mine + 3, [g.opps.map(o => o.life), g.you.life]);
}

console.log('rules found wrong by the sampled-turn audit');
{
  const bearTok = { name: 'Bear', types: 'Creature — Bear', pt: '2/2', colors: ['G'] };
  const cre = (name, cost, p, t, extra) => card(name, Object.assign({ mana_cost: cost, types: T(['Creature'], ['Beast']), colors: ['G'], pt: { power: String(p), toughness: String(t) } }, extra));
  const pain = card('Test Painland', { types: T(['Land']), abilities: [
    { kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'C' }], text: '{T}: Add {C}.' },
    { kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G or W' }, { op: 'damage', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'This land deals 1 damage to you.' }], text: '{T}: Add {G} or {W}. This land deals 1 damage to you.' }] });
  const seer = cre('Test Seer', '{G}', 1, 3, { abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', n: { kind: 'fixed', value: 3 }, mana: 'any one color' }, { op: 'restriction', text: 'Spend this mana only to cast creature spells with mana value 4 or greater or creature spells with {X} in their mana costs.' }], text: '{T}: Add three mana of any one color. Spend this mana only to cast creature spells with mana value 4 or greater or creature spells with {X} in their mana costs.' }] });
  const tutor = card('Test Tutor', { mana_cost: '{U}', types: T(['Instant']), colors: ['U'], abilities: [{ kind: 'static', effects: [{ op: 'search_library', target: { who: 'you', object: { types: ['creature'], zone: 'library' } }, library_position: 'top', text: 'Search your library for a creature card, reveal it, then shuffle and put the card on top.' }], text: 'Search your library for a creature card, reveal it, then shuffle and put the card on top.' }] });
  const reach = card('Test Reach', { mana_cost: '{2}{U}', types: T(['Sorcery']), colors: ['U'], abilities: [{ kind: 'static', effects: [{ op: 'search_library', n: { kind: 'fixed', value: 2 }, target: { who: 'you', up_to: true, object: { types: ['land'], text: 'basic land card' } }, zone_from: 'library', text: 'Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.' }], text: 'Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.' }] });
  const swarm = cre('Test Swarm', '{2}{G}', 1, 1, { abilities: [{ kind: 'triggered', trigger: { event: 'landfall', subject: { types: ['land'], controller: 'you' }, controller_scope: 'you' }, effects: [
    { op: 'create_token', token: bearTok, target: { who: 'you' }, text: 'create a 2/2 Bear' },
    { op: 'branch', condition: { text: 'If you control six or more lands', metric: 'lands_count>=6' }, sub: [{ op: 'create_token', token: { name: 'Test Swarm', types: 'Creature — Beast', pt: '1/1' }, target: { who: 'you' } }], text: "create a token that's a copy of this creature instead" }],
    text: "Landfall — Whenever a land you control enters, create a 2/2 Bear. If you control six or more lands, create a token that's a copy of this creature instead." }] });
  const payer = cre('Test Payer', '{1}{G}', 2, 2, { abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' }, text: 'draw two cards' }], text: 'When this creature enters, you may pay {3}. If you do, draw two cards.' }] });
  const revenant = cre('Test Revenant', '{B}', 1, 1, { abilities: [{ kind: 'activated', cost: { mana: '{B}' }, effects: [{ op: 'return_from_gy', zone_from: 'graveyard', zone_to: 'hand', target: { who: 'you', object: { or_self: true } } }], text: '{B}: Return this card from your graveyard to your hand.' }] });
  const weaver = card('Test Weaver', { mana_cost: '{1}{G}', types: T(['Enchantment', 'Creature'], ['Druid']), colors: ['G'], pt: { power: '2', toughness: '2' }, abilities: [{ kind: 'static', applies_to: { types: ['enchantment', 'creature'], controller: 'you', other: true }, effects: [{ op: 'pump', pump: { p: 1, t: 1 }, duration: 'while_condition' }], text: 'Other enchantment creatures you control get +1/+1.' }] });
  const nymph = card('Test Nymph', { mana_cost: '{G}', types: T(['Enchantment', 'Creature'], ['Nymph']), colors: ['G'], pt: { power: '1', toughness: '1' } });
  const blade = card('Test Blade', { mana_cost: '{1}', types: T(['Artifact'], ['Equipment']), abilities: [{ kind: 'static', applies_to: { text: 'equipped creature' }, effects: [{ op: 'pump', pump: { p: 1, t: 1 }, duration: 'permanent' }], text: 'Equipped creature gets +1/+1.' },
    { kind: 'triggered', trigger: { event: 'dies', subject: { text: 'equipped creature' }, controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'Whenever equipped creature dies, draw two cards.' }] });
  const aid = card('Test Aid', { mana_cost: '{W}', types: T(['Enchantment']), colors: ['W'], abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { sub: ['Equipment'], controller: 'you' }, controller_scope: 'you' }, effects: [{ op: 'attach', target: { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 }, text: 'you may attach it to target creature you control' }], text: 'Whenever an Equipment you control enters, you may attach it to target creature you control.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([pain, seer, tutor, reach, swarm, payer, revenant, weaver, nymph, blade, aid, cre('Test Giant', '{2}{G}{G}', 5, 5), cre('Test Cub', '{G}', 1, 1)]) });
  let t = table(deck), g = t.g;
  t.put('Test Painland');
  check('a painland is one mana, not two', g.available() === 1 && g.sources()[0].units.length === 1, [g.available(), JSON.stringify(g.sources().map(x => x.units))]);
  { // Found by the judge: a temple written as a choice of modes made no mana, and a tri-land written {U}/{B}/{R} made three.
    const temple = card('Test Temple', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'modal', modes: { choose: 1, options: [[{ op: 'add_mana', mana: 'B' }], [{ op: 'add_mana', mana: 'G' }]] } }], text: '{T}: Add {B} or {G}.' }] });
    const tri = card('Test Triome', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: '{U}/{B}/{R}' }], text: '{T}: Add {U}, {B}, or {R}.' }] });
    const t2 = table(Object.assign({}, synth, { cards: synth.cards.concat([temple, tri]) })), g2 = t2.g;
    t2.put('Test Temple');
    check('a land that adds one colour or another makes one mana', g2.available() === 1 && g2.sources()[0].units.length === 1 && /B/.test(g2.sources()[0].units[0]) && /G/.test(g2.sources()[0].units[0]), [g2.available(), JSON.stringify(g2.sources().map(x => x.units))]);
    t2.put('Test Triome');
    check('a tri-land makes one mana, not three', g2.available() === 2, [g2.available(), JSON.stringify(g2.sources().map(x => x.units))]);
  }
  t.put('Test Seer');
  const giant = t.find('Test Giant'), cub = t.find('Test Cub'); g.move(giant, 'hand'); g.move(cub, 'hand');
  check('restricted mana is not counted for general use', g.available() === 1, g.available());
  check('…it pays for the spells it names, and only those', g.available(giant) === 4 && g.available(cub) === 1 && !!g.castable(giant, 'hand'), [g.available(giant), g.available(cub)]);
  const seerObj = g.bf.find(o => o.def.name === 'Test Seer');
  g.cast(giant, g.castable(giant, 'hand'));
  check('…and its source is tapped when it does', seerObj.tapped && giant.zone === 'battlefield', [seerObj.tapped, giant.zone]);
  t = table(deck); g = t.g;
  for (let i = 0; i < 4; i++) t.put('Island');
  const tu = t.find('Test Tutor'); g.move(tu, 'hand'); const h0 = g.you.hand.length;
  g.cast(tu, g.castable(tu, 'hand'));
  check('a tutor that says "put the card on top" does not put it in hand', g.you.library[0].def.isCreature && g.you.hand.length === h0 - 1, [g.you.library[0].def.name, g.you.hand.length, h0]);
  const re = t.find('Test Reach'); g.move(re, 'hand'); const l0 = g.bf.filter(o => o.def.isLand).length, h1 = g.you.hand.length;
  g.cast(re, g.castable(re, 'hand'));
  const fetched = g.bf.filter(o => o.def.isLand).slice(l0);
  check('"one onto the battlefield tapped and the other into your hand"', fetched.length === 1 && fetched[0].tapped && g.you.hand.length === h1, [fetched.length, g.you.hand.length, h1]);
  t = table(deck); g = t.g;
  t.put('Test Swarm');
  for (let i = 0; i < 5; i++) t.put('Island');
  const bears5 = g.bf.filter(o => o.def.name === 'Bear').length;
  t.put('Swamp');
  check('"…instead" replaces the first effect once its condition holds', bears5 === 5 && g.bf.filter(o => o.def.name === 'Bear').length === 5 && g.bf.filter(o => o.def.name === 'Test Swarm').length === 2, [bears5, g.bf.filter(o => o.def.name === 'Bear').length, g.bf.filter(o => o.def.name === 'Test Swarm').length]);
  t.put('Swamp');
  check('a token copy of the creature has its abilities too', g.bf.filter(o => o.def.name === 'Test Swarm').length === 4, g.bf.filter(o => o.def.name === 'Test Swarm').length);
  t = table(deck); g = t.g;
  let hb = g.you.hand.length; t.put('Test Payer');
  check('"you may pay {3}. If you do…" gives nothing when the cost cannot be paid', g.you.hand.length === hb, [hb, g.you.hand.length]);
  t = table(deck); g = t.g;
  for (let i = 0; i < 3; i++) t.put('Island');
  hb = g.you.hand.length; t.put('Test Payer');
  check('…and is paid for when it can', g.you.hand.length === hb + 2 && g.bf.filter(o => o.def.isLand && o.tapped).length === 3, [g.you.hand.length - hb, g.bf.filter(o => o.def.isLand && o.tapped).length]);
  const rv = t.find('Test Revenant');
  check('an ability that returns the card from the graveyard is not usable on the battlefield', rv.def.activated.length === 0 && rv.def.gyAbilities.length === 1 && rv.def.gyAbilities[0].gyKeep);
  t = table(deck); g = t.g;
  const cubB = t.put('Test Cub'), nym = t.put('Test Nymph'); t.put('Test Weaver');
  check('"enchantment creatures" means both types, not either', g.chars(cubB).power === 1 && g.chars(nym).power === 2, [g.chars(cubB).power, g.chars(nym).power]);
  const aidO = t.put('Test Aid'), bl = t.put('Test Blade');
  check('"attach it" attaches the Equipment, not the card with the ability', !!bl.attachedTo && !aidO.attachedTo, [!!bl.attachedTo, !!aidO.attachedTo]);
  const host = bl.attachedTo; hb = g.you.hand.length;
  g.destroy(host); g.flush();
  check('"whenever equipped creature dies" sees the creature it was on', g.you.hand.length === hb + 2, [hb, g.you.hand.length]);
  // The same card back on the battlefield is a new object: it dying again is not "equipped creature dies"
  // (Kaya's Ghostform returned a creature that kept dying to a -1/-1 static, 20,000 times in one turn).
  g.move(host, 'battlefield'); g.flush(); hb = g.you.hand.length;
  g.destroy(host); g.flush();
  check('…but not again once the card has returned and died unequipped', g.you.hand.length === hb, [hb, g.you.hand.length]);
}

{
  const tomb = card('Test Tomb', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: '{C}{C}' }, { op: 'damage', n: { kind: 'fixed', value: 2 }, target: { who: 'you' }, text: 'This land deals 2 damage to you.' }], text: '{T}: Add {C}{C}. This land deals 2 damage to you.' }] });
  const relic = card('Test Relic', { mana_cost: '{2}', types: T(['Artifact']) });
  const cell = card('Test Cell', { mana_cost: '{W}', types: T(['Enchantment']), colors: ['W'], abilities: [
    { kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'you' }, effects: [{ op: 'sacrifice_forced', target: { who: 'you', object: { or_self: true } }, condition: { text: 'unless you discard a card' }, text: 'sacrifice this enchantment unless you discard a card' }], text: 'At the beginning of your upkeep, sacrifice this enchantment unless you discard a card.' },
    { kind: 'static', effects: [{ op: 'skip_step', target: { who: 'you' }, text: 'Skip your draw step.' }], text: 'Skip your draw step.' }] });
  const shrine = card('Test Shrine', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: '{C}' }], text: '{T}: Add {C}.' },
    { kind: 'triggered', trigger: { event: 'cast_spell', controller_scope: 'you', subject: { types: ['artifact'] } }, effects: [{ op: 'branch', condition: { text: 'you may sacrifice this land' }, sub: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }] }], text: 'Whenever you cast an artifact spell, you may sacrifice this land. If you do, draw two cards.' }] });
  const haunt = card('Test Haunt', { mana_cost: '{W}', types: T(['Enchantment']), colors: ['W'], abilities: [{ kind: 'triggered', trigger: { event: 'landfall', subject: { types: ['land'], controller: 'you' }, controller_scope: 'you' }, effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Spirit', types: 'Creature — Spirit', pt: '*/*', colors: ['W'], abilities_text: "This token's power and toughness are each equal to the number of Spirits you control." }, target: { who: 'you' } }], text: 'Landfall — Whenever a land you control enters, create a Spirit.' }] });
  const sash = card('Test Sash', { mana_cost: '{1}', types: T(['Artifact', 'Creature'], ['Equipment', 'Cat']), pt: { power: '1', toughness: '1' }, keywords: [{ name: 'Reconfigure', param: '{2}' }] });
  const karoo = card('Test Karoo', { types: T(['Land']), restrictions: [{ kind: 'enters_tapped', text: 'This land enters tapped.' }], abilities: [
    { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you', subject: { or_self: true } }, effects: [{ op: 'bounce', target: { who: 'you', object: { types: ['land'], controller: 'you' }, n_targets: 1 }, zone_to: 'hand' }], text: "When this land enters, return a land you control to its owner's hand." },
    { kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: '{U}{B}' }], text: '{T}: Add {U}{B}.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([tomb, relic, cell, shrine, haunt, sash, karoo]) });
  let t = table(deck), g = t.g;
  t.put('Test Tomb'); const rl = t.find('Test Relic'); g.move(rl, 'hand'); const life0 = g.you.life;
  g.cast(rl, g.castable(rl, 'hand'));
  check('a land that deals damage when tapped for mana does', g.you.life === life0 - 2, [life0, g.you.life]);
  t = table(deck); g = t.g;
  const cl = t.put('Test Cell'); g.move(t.find('Island'), 'hand'); g.move(t.find('Island'), 'hand'); const hand0 = g.you.hand.length;
  g.emit('upkeep'); g.flush();
  check('"sacrifice this unless you discard a card" takes the discard', cl.zone === 'battlefield' && g.you.hand.length === hand0 - 1, [cl.zone, hand0, g.you.hand.length]);
  const lib0 = g.you.library.length; g.yourTurn();
  check('"skip your draw step" skips it', cl.zone === 'battlefield' && g.you.library.length === lib0 && g.you.hand.length === 0, [cl.zone, lib0 - g.you.library.length, g.you.hand.length]);
  g.yourTurn();
  check('…and with nothing to discard it is sacrificed', cl.zone === 'graveyard', cl.zone);
  t = table(deck); g = t.g;
  const sh = t.put('Test Shrine'); for (let i = 0; i < 2; i++) t.put('Island');
  const r2 = t.find('Test Relic'); g.move(r2, 'hand'); const h2 = g.you.hand.length;
  g.cast(r2, g.castable(r2, 'hand'));
  check('"you may sacrifice this land. If you do…" costs the land', sh.zone === 'graveyard' && g.you.hand.length === h2 - 1 + 2, [sh.zone, g.you.hand.length - h2]);
  t = table(deck); g = t.g;
  t.put('Test Haunt'); t.put('Island'); t.put('Island');
  const sp = g.bf.filter(o => o.def.name === 'Spirit');
  check('a */* token is as big as its text says, and survives', sp.length === 2 && sp.every(o => g.chars(o).power === 2 && g.chars(o).toughness === 2), sp.map(o => g.chars(o).power));
  const sa = t.put('Test Sash'), wasCreature = g.isCreature(sa); sa.attachedTo = sp[0]; g.dirty();
  check('a reconfigure Equipment is not a creature while attached', wasCreature && !g.isCreature(sa));
  t = table(deck); g = t.g;
  g.move(t.find('Test Karoo'), 'hand'); g.move(t.find('Island'), 'hand'); g.you.landsPlayed = 0;
  g.pilot.mainPhase(g);
  check('a bounce land is not the first land played', g.bf.some(o => o.def.name === 'Island') && !g.bf.some(o => o.def.name === 'Test Karoo'), g.bf.map(o => o.def.name));
}

console.log('a four-player table');
{
  const { Table } = require('../engine2/sim/table');
  const cr = (name, cost, p, t, kw, abilities) => card(name, { mana_cost: cost, types: T(['Creature'], ['Beast']), colors: ['G'], pt: { power: String(p), toughness: String(t) }, keywords: (kw || []).map(k => ({ name: k, param: null })), abilities: abilities || [] });
  const murder = card('Test Murder', { mana_cost: '{1}{B}{B}', types: T(['Instant']), colors: ['B'], abilities: [
    { kind: 'static', effects: [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'Destroy target creature.' }], text: 'Destroy target creature.' }] });
  const edict = card('Test Edict', { mana_cost: '{1}{B}', types: T(['Sorcery']), colors: ['B'], abilities: [
    { kind: 'static', effects: [{ op: 'sacrifice_forced', n: { kind: 'fixed', value: 1 }, target: { who: 'each_opponent', object: { types: ['creature'] } }, text: 'Each opponent sacrifices a creature.' }], text: 'Each opponent sacrifices a creature.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([cr('Test Ogre', '{2}{G}', 3, 3), cr('Test Wall', '{1}{G}', 0, 4), cr('Test Hawk', '{1}{G}', 2, 1, ['Flying']), cr('Test Asp', '{G}', 1, 1, ['Deathtouch']), cr('Test Rhino', '{4}{G}', 6, 6, ['Trample']), murder, edict]) });
  const mk = () => {
    const seats = [0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
    const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
    for (const g of t.games) { g.turn = 1; g.turnSeq = 1; g.turnKey = 'y1'; g.phase = 'main1'; }
    const put = (g, name, ready) => { const o = g.you.library.find(x => x.def.name === name); g.move(o, 'battlefield'); if (ready !== false) o.sick = false; g.flush(); return o; };
    return { t, g: t.games, put };
  };
  let { t, g, put } = mk();
  check('each seat sees the other three, with their real life', g[0].opps.length === 3 && g[0].opps[0].game === g[1] && g[0].opps[0].life === 40);
  g[0].damageOpp(g[0].opps[0], 5, null);
  check("damage to an opponent comes off that player's own life", g[1].you.life === 35, g[1].you.life);
  const ogre = put(g[0], 'Test Ogre'), wall = put(g[1], 'Test Wall');
  check("another player's creature is seen as an opponent's", g[0].isForeign(wall) && !g[1].isForeign(wall) && F.matches(g[0], { types: ['creature'], controller: 'opp' }, wall, null) && !F.matches(g[0], { types: ['creature'], controller: 'you' }, wall, null));
  let blocks = t.declareBlocks(g[0], [[ogre, g[0].opps[0]]]);
  check('a 0/4 wall blocks a 3/3', blocks.has(ogre) && blocks.get(ogre).blockers[0] === wall, [...blocks.keys()].length);
  const through = t.fight(g[0], ogre, blocks.get(ogre)); t.settle();
  check('…and both survive, with no damage getting through', through === 0 && wall.zone === 'battlefield' && ogre.zone === 'battlefield' && wall.damage === 3, [through, wall.zone, wall.damage]);
  const hawk = put(g[0], 'Test Hawk');
  check('a ground creature cannot block a flyer', !t.canBlock(g[1], wall, g[0], hawk) && t.canBlock(g[1], wall, g[0], ogre));
  ({ t, g, put } = mk());
  const rhino = put(g[0], 'Test Rhino'), asp = put(g[1], 'Test Asp');
  const over = t.fight(g[0], rhino, { dg: g[1], blockers: [asp] }); t.settle();
  check('trample carries over a chump; deathtouch kills the attacker', over === 5 && asp.zone === 'graveyard' && rhino.zone === 'graveyard', [over, asp.zone, rhino.zone]);

  ({ t, g, put } = mk());
  const victim = put(g[2], 'Test Rhino'); put(g[1], 'Test Asp'); const mine = put(g[0], 'Test Ogre');
  const m = g[0].you.library.find(x => x.def.name === 'Test Murder');
  for (const rec of m.def.statics) require('../engine2/sim/effects').run(g[0], rec.a.effects, { src: m, spell: true });
  check("removal kills the most dangerous creature an opponent controls, not your own", victim.zone === 'graveyard' && mine.zone === 'battlefield', [victim.zone, mine.zone]);
  const e2 = g[0].you.library.find(x => x.def.name === 'Test Edict');
  put(g[3], 'Test Wall');
  for (const rec of e2.def.statics) require('../engine2/sim/effects').run(g[0], rec.a.effects, { src: e2, spell: true });
  check('each opponent sacrifices a creature of their own', g[1].bf.length === 0 && g[3].bf.length === 0 && mine.zone === 'battlefield', [g[1].bf.length, g[3].bf.length]);
  g[0].damageOpp(g[0].opps[0], 40, null); t.settle();      // 704.5a: out at the next state-based check (P14)
  check('a player at 0 life is out, and the others play on', g[1].eliminated && !t.over && g[0].livingOpps().length === 2);

  // Responses: counterspells, a counter-war, a tax counter, protection.
  {
    const instant = (name, cost, effects, text) => card(name, { mana_cost: cost, types: T(['Instant']), colors: ['U'], abilities: [{ kind: 'static', effects, text }] });
    const cs = instant('Test Counter', '{U}{U}', [{ op: 'counter_spell', target: { who: 'any', object: { types: ['spell'] }, n_targets: 1 } }], 'Counter target spell.');
    const leak = instant('Test Leak', '{1}{U}', [{ op: 'counter_spell', target: { who: 'any', object: { types: ['spell'] }, n_targets: 1 }, condition: { text: 'unless its controller pays {3}' }, text: 'Counter target spell unless its controller pays {3}.' }], 'Counter target spell unless its controller pays {3}.');
    const veil = instant('Test Veil', '{U}', [{ op: 'grant_keyword', keyword: 'Hexproof', duration: 'eot', target: { who: 'any', object: { types: ['creature'], controller: 'you' }, n_targets: 1 }, text: 'Target creature you control gains hexproof until end of turn.' }], 'Target creature you control gains hexproof until end of turn.');
    const titan = card('Test Titan', { mana_cost: '{4}{B}{B}', types: T(['Creature'], ['Giant']), colors: ['B'], pt: { power: '6', toughness: '6' } });
    const deck2 = Object.assign({}, synth, { cards: synth.cards.concat([cs, leak, veil, titan, murder]) });
    const mk2 = () => {
      const seats = [0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck2), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
      const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
      for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
      const toHand = (x, name) => { const o = x.you.library.find(c => c.def.name === name) || x.you.graveyard.find(c => c.def.name === name); x.move(o, 'hand'); return o; };
      const lands = (x, n) => { for (let i = 0; i < n; i++) { const o = x.you.library.find(c => c.def.name === 'Island') || x.you.library.find(c => c.def.name === 'Swamp'); x.move(o, 'battlefield'); } x.flush(); };
      return { t, g: t.games, toHand, lands };
    };
    let { t, g, toHand, lands } = mk2();
    lands(g[0], 8); lands(g[1], 2);
    let big = toHand(g[0], 'Test Titan'); const c1 = toHand(g[1], 'Test Counter');
    g[0].cast(big, g[0].castable(big, 'hand'));
    check('an opponent with a counterspell and the mana counters a six-drop', big.zone === 'graveyard' && c1.zone === 'graveyard' && g[1].bf.filter(o => o.tapped).length === 2, [big.zone, c1.zone]);
    ({ t, g, toHand, lands } = mk2());
    lands(g[0], 8); lands(g[1], 2);
    big = toHand(g[0], 'Test Titan'); toHand(g[1], 'Test Counter'); const back = toHand(g[0], 'Test Counter');
    g[0].cast(big, g[0].castable(big, 'hand'));
    check('…unless its owner counters the counterspell', big.zone === 'battlefield' && back.zone === 'graveyard', [big.zone, back.zone]);
    ({ t, g, toHand, lands } = mk2());
    lands(g[0], 11); lands(g[1], 2);
    big = toHand(g[0], 'Test Titan'); const lk = toHand(g[1], 'Test Leak');
    g[0].cast(big, g[0].castable(big, 'hand'));
    // (since 30 Dec, pilot chooseCounter: a fixed "unless its controller pays {N}" counter is not spent on a caster with the mana for it)
    check('a tax counter is kept when the caster has the mana to pay it', big.zone === 'battlefield' && lk.zone === 'hand' && g[0].bf.filter(o => o.tapped).length === 6, [big.zone, lk.zone, g[0].bf.filter(o => o.tapped).length]);
    {
      // Mental Misstep counters only mana value 1; Mindbreak Trap exiles spells (a counter, never a permanent).
      const miss = instant('Test Misstep', '{U}', [{ op: 'counter_spell', target: { who: 'any', object: { types: ['spell'], mv_cmp: { op: '=', n: 1 } }, n_targets: 1 } }], 'Counter target spell with mana value 1.');
      const trap = instant('Test Trap', '{2}{U}', [{ op: 'exile', n: { kind: 'variable', formula: 'any number' }, target: { who: 'any', object: { types: ['spell'] }, n_targets: null, up_to: true } }], 'Exile any number of target spells.');
      const deck3 = Object.assign({}, synth, { cards: synth.cards.concat([miss, trap, titan]) });
      const mk3 = () => { const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck3), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })); const t3 = new Table(seats, { rng: sim.mulberry32(5), trace: true }); for (const x of t3.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; } return t3.games; };
      const th = (x, name) => { const o = x.you.library.find(c => c.def.name === name); x.move(o, 'hand'); return o; };
      const ld = (x, n) => { for (let i = 0; i < n; i++) x.move(x.you.library.find(c => c.def.name === 'Island') || x.you.library.find(c => c.def.name === 'Swamp'), 'battlefield'); x.flush(); };
      let g3 = mk3(); ld(g3[0], 8); ld(g3[1], 3);
      let tt = th(g3[0], 'Test Titan'); const ms = th(g3[1], 'Test Misstep');
      g3[0].cast(tt, g3[0].castable(tt, 'hand'));
      check('"counter target spell with mana value 1" does not counter a six-drop', tt.zone === 'battlefield' && ms.zone === 'hand', [tt.zone, ms.zone]);
      g3 = mk3(); ld(g3[0], 8); ld(g3[1], 3);
      tt = th(g3[0], 'Test Titan'); const tp = th(g3[1], 'Test Trap');
      g3[0].cast(tt, g3[0].castable(tt, 'hand'));
      check('"exile any number of target spells": stops the spell, leaves the permanent', tp.zone === 'graveyard' && tt.zone !== 'battlefield' && g3[0].bf.length === 8, [tp.zone, tt.zone, g3[0].bf.length]);
    }
    ({ t, g, toHand, lands } = mk2());
    lands(g[0], 8); lands(g[1], 2);
    big = toHand(g[0], 'Test Titan'); toHand(g[1], 'Test Leak');
    g[0].cast(big, g[0].castable(big, 'hand'));
    check('…and counters when it is not', big.zone === 'graveyard', big.zone);
    ({ t, g, toHand, lands } = mk2());
    lands(g[0], 6); lands(g[1], 6);
    const small = toHand(g[0], 'Test Scout');
    toHand(g[1], 'Test Counter');
    g[0].cast(small, g[0].castable(small, 'hand'));
    check('nobody wastes a counterspell on a one-drop', small.zone === 'battlefield', small.zone);
    // Protection.
    ({ t, g, toHand, lands } = mk2());
    lands(g[1], 1); t.active = g[0];
    const titan2 = g[1].you.library.find(c => c.def.name === 'Test Titan'); g[1].move(titan2, 'battlefield'); g[1].flush();
    const v1 = toHand(g[1], 'Test Veil');
    for (let i = 0; i < 3; i++) g[0].move(g[0].you.library.find(c => c.def.name === 'Swamp'), 'battlefield');
    const m2 = toHand(g[0], 'Test Murder');
    g[0].cast(m2, g[0].castable(m2, 'hand'));
    check('removal aimed at a big creature is answered with a protection spell', titan2.zone === 'battlefield' && v1.zone === 'graveyard', [titan2.zone, v1.zone]);
    check('…and the removal spell fizzles', m2.zone === 'graveyard' && t.stack.length === 0 && t.log.some(l => /Test Murder fizzles/.test(l.text)), m2.zone);
    // The stack itself.
    ({ t, g, toHand, lands } = mk2());
    lands(g[0], 8); lands(g[1], 2); t.active = g[0];
    big = toHand(g[0], 'Test Titan'); toHand(g[1], 'Test Counter');
    const seen = [];
    const realRespond = g[2].pilot.respond;
    for (const x of g) { const r = x.pilot.respond; x.pilot.respond = function (gg, v) { seen.push([gg.seat, v.top ? (v.top.kind === 'spell' ? v.top.obj.def.name : v.top.label) : null]); return r.call(this, gg, v); }; }
    g[0].cast(big, g[0].castable(big, 'hand'));
    const firstRound = seen.slice(0, 2).map(x => x.join(':'));
    check('the caster gets priority first, then the next player in turn order', firstRound[0] === '0:Test Titan' && firstRound[1] === '1:Test Titan', firstRound);
    check('after a response its caster holds priority, then it passes on around the table', seen.slice(2, 6).map(x => x.join(':')).join(' ') === '1:Test Counter 2:Test Counter 3:Test Counter 0:Test Counter', seen.slice(2, 6).map(x => x.join(':')).join(' '));
    check('every player is asked again on the empty stack before the step ends', seen.slice(-4).every(x => x[1] === null) && new Set(seen.slice(-4).map(x => x[0])).size === 4, seen.slice(-4));
    ({ t, g, toHand, lands } = mk2());
    t.active = g[1];
    const elfA = g[0].you.library.find(c => c.def.name === 'Test Elf'), elfB = g[1].you.library.find(c => c.def.name === 'Test Elf');
    t.running = true; g[0].move(elfA, 'battlefield'); g[1].move(elfB, 'battlefield'); t.running = false;
    t.collect();
    check("triggers go on the stack in turn order from the active player, so the active player's resolves last", t.stack.length === 2 && t.stack[0].g === g[1] && t.stack[1].g === g[0], t.stack.map(x => x.g.seat));
    t.run();
    check('…and both resolve', t.stack.length === 0 && g[0].bf.some(o => o.def.name === 'Bear') && g[1].bf.some(o => o.def.name === 'Bear'));
    check('response spells are not cast in the main phase', (() => { const x = mk2(); x.lands(x.g[0], 6); const c = x.toHand(x.g[0], 'Test Counter'); x.g[0].pilot.mainPhase(x.g[0]); return c.zone === 'hand'; })());
  }

  // Instant speed on other players' turns, combat tricks, flash, and rules that cross the table.
  {
    const FX = require('../engine2/sim/effects');
    const instant = (name, cost, effects, text) => card(name, { mana_cost: cost, types: T(['Instant']), colors: ['U'], abilities: [{ kind: 'static', effects, text }] });
    const perm = (name, cost, type, ability, extra) => card(name, Object.assign({ mana_cost: cost, types: T([type]), colors: ['U'], abilities: [ability] }, extra));
    const growth = instant('Test Growth', '{U}', [{ op: 'pump', pump: { p: 3, t: 3 }, duration: 'eot', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'Target creature gets +3/+3 until end of turn.' }], 'Target creature gets +3/+3 until end of turn.');
    const snipe = instant('Test Snipe', '{1}{U}', [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'Destroy target creature.' }], 'Destroy target creature.');
    const bolt = card('Test Shock', { mana_cost: '{B}', types: T(['Sorcery']), colors: ['B'], abilities: [{ kind: 'static', effects: [{ op: 'damage', n: { kind: 'fixed', value: 4 }, target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, text: "Test Shock deals 4 damage to target creature you don't control." }], text: "Test Shock deals 4 damage to target creature you don't control." }] });
    const taxText = "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.";
    const tax = perm('Test Prison', '{2}{U}', 'Enchantment', { kind: 'static', effects: [{ op: 'cost_increase', text: taxText }], text: taxText });
    const hushText = "Your opponents can't cast spells during your turn.";
    const hush = perm('Test Abolisher', '{U}{U}', 'Creature', { kind: 'static', effects: [{ op: 'restriction', text: hushText }], text: hushText }, { pt: { power: '2', toughness: '2' } });
    const levyText = 'Artifact and enchantment spells your opponents cast cost {2} more to cast.';
    const levy = perm('Test Levy', '{1}{U}', 'Enchantment', { kind: 'static', effects: [{ op: 'cost_increase', text: levyText }], text: levyText });
    const banner = perm('Test Banner', '{3}', 'Artifact', { kind: 'static', applies_to: { types: ['creature'], controller: 'any', all: true }, effects: [{ op: 'pump', pump: { p: 1, t: 1 }, duration: 'permanent' }], text: 'All creatures get +1/+1.' });
    const plague = perm('Test Plague', '{2}{B}', 'Enchantment', { kind: 'static', applies_to: { types: ['creature'], controller: 'opp', all: true }, effects: [{ op: 'pump', pump: { p: -1, t: -1 }, duration: 'permanent' }], text: 'Creatures your opponents control get -1/-1.' });
    const ambush = card('Test Ambusher', { mana_cost: '{1}{U}{U}', types: T(['Creature'], ['Beast']), colors: ['U'], pt: { power: '4', toughness: '5' }, keywords: [{ name: 'Flash', param: null }] });
    const knight = cr('Test Knight', '{1}{G}', 2, 2, ['First strike']);
    const titan = card('Test Titan', { mana_cost: '{4}{B}{B}', types: T(['Creature'], ['Giant']), colors: ['B'], pt: { power: '6', toughness: '6' } });
    const deck3 = Object.assign({}, synth, { cards: synth.cards.concat([growth, snipe, bolt, tax, hush, levy, banner, plague, ambush, knight, titan, cr('Test Ogre', '{2}{G}', 3, 3), cr('Test Wall', '{1}{G}', 0, 4)]) });
    const mk3 = () => {
      const seats = [0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck3), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
      const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
      for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
      t.active = t.games[0];
      const lib = (x, name) => x.you.library.find(c => c.def.name === name);
      const toHand = (x, name) => { const o = lib(x, name); x.move(o, 'hand'); return o; };
      const put = (x, name) => { const o = lib(x, name); x.move(o, 'battlefield'); o.sick = false; x.flush(); return o; };
      const lands = (x, n) => { for (let i = 0; i < n; i++) x.move(lib(x, 'Island') || lib(x, 'Swamp'), 'battlefield'); x.flush(); };
      const emptyHand = x => { for (const o of x.you.hand.slice()) x.move(o, 'exile'); };
      return { t, g: t.games, toHand, put, lands, emptyHand };
    };
    // First strike.
    let { t, g, toHand, put, lands, emptyHand } = mk3();
    let ogre = put(g[0], 'Test Ogre'), kn = put(g[1], 'Test Knight');
    let r = t.duel(g[0], ogre, { dg: g[1], blockers: [kn] }, false);
    check('a 2/2 first striker does not kill a 3/3 and dies to it', !r.attDies && r.killed.length === 1 && kn.damage === 0 && ogre.damage === 0, [r.attDies, r.killed.length]);
    const sc = put(g[0], 'Test Scout');
    r = t.duel(g[0], sc, { dg: g[1], blockers: [kn] }, true); t.settle();
    check('a first striker kills a 1/1 before it deals damage', sc.zone === 'graveyard' && kn.damage === 0 && kn.zone === 'battlefield', [sc.zone, kn.damage]);
    // Combat tricks.
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    ogre = put(g[0], 'Test Ogre'); const wall = put(g[1], 'Test Wall'); lands(g[0], 1);
    const gr = toHand(g[0], 'Test Growth');
    let blocks = new Map([[ogre, { dg: g[1], blockers: [wall] }]]);
    const blockStep = (ag, assign, bl) => { t.active = ag; t.fights = { ag, assign, blocks: bl }; t.step = 'blockers'; t.run(); t.fights = null; };
    const step = (ag, name) => { t.active = ag; t.step = name; t.run(); };
    blockStep(g[0], [[ogre, g[0].opps[0]]], blocks);
    check('the attacker pumps a blocked creature to win the fight', gr.zone === 'graveyard' && g[0].chars(ogre).power === 6, [gr.zone, g[0].chars(ogre).power]);
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    ogre = put(g[0], 'Test Ogre'); const scout = put(g[1], 'Test Scout'); lands(g[1], 1); emptyHand(g[1]);
    const gr2 = toHand(g[1], 'Test Growth');
    blockStep(g[0], [[ogre, g[0].opps[0]]], new Map([[ogre, { dg: g[1], blockers: [scout] }]]));
    check('the defender pumps a blocker to kill the attacker and live', gr2.zone === 'graveyard' && g[1].chars(scout).toughness === 4, [gr2.zone]);
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    lands(g[0], 6); const heldTrick = toHand(g[0], 'Test Growth'); put(g[0], 'Test Ogre');
    g[0].pilot.mainPhase(g[0]);
    check('a combat trick is not cast in the main phase', heldTrick.zone === 'hand', heldTrick.zone);
    // Pump in response to damage.
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    const tn = put(g[1], 'Test Titan'); lands(g[1], 1); emptyHand(g[1]); const gr3 = toHand(g[1], 'Test Growth');
    g[0].move(g[0].you.library.find(c => c.def.name === 'Swamp'), 'battlefield'); t.active = g[0]; t.step = 'main1';
    const sh = toHand(g[0], 'Test Shock');
    tn.damage = 3;
    g[0].cast(sh, g[0].castable(sh, 'hand'));
    check('a pump spell answers damage that would kill', tn.zone === 'battlefield' && gr3.zone === 'graveyard' && tn.damage === 7, [tn.zone, gr3.zone, tn.damage]);
    // Removal held for an attack.
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    const att = put(g[0], 'Test Titan'); lands(g[1], 2); emptyHand(g[1]); const sn = toHand(g[1], 'Test Snipe');
    g[0].combat = { attackers: [att], index: 0 }; g[0].attackPlan = new Map([[att, g[0].opps[0]]]);
    step(g[0], 'attackers');
    check('removal held in hand kills a big attacker before blocks', att.zone === 'graveyard' && sn.zone === 'graveyard', [att.zone, sn.zone]);
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    const att2 = put(g[0], 'Test Ogre'); lands(g[2], 2); emptyHand(g[2]); const sn2 = toHand(g[2], 'Test Snipe');
    g[0].combat = { attackers: [att2], index: 0 }; g[0].attackPlan = new Map([[att2, g[0].opps[0]]]);
    step(g[0], 'attackers');
    check('…but not by a player it is not attacking', att2.zone === 'battlefield' && sn2.zone === 'hand', [att2.zone, sn2.zone]);
    g[0].combat = null;
    step(g[0], 'end');
    check('at the end of that turn a player two seats on keeps it for something bigger', sn2.zone === 'hand', sn2.zone);
    step(g[1], 'end');
    check('the player who is next uses it at the end step', att2.zone === 'graveyard' && sn2.zone === 'graveyard', [att2.zone, sn2.zone]);
    // Flash blocker.
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    const att3 = put(g[0], 'Test Ogre'); lands(g[1], 3); emptyHand(g[1]); const am = toHand(g[1], 'Test Ambusher');
    g[0].combat = { attackers: [att3], index: 0 }; g[0].attackPlan = new Map([[att3, g[0].opps[0]]]);
    step(g[0], 'attackers');
    blocks = t.declareBlocks(g[0], [[att3, g[0].opps[0]]]);
    check('a flash creature is cast as a surprise blocker', am.zone === 'battlefield' && blocks.has(att3) && blocks.get(att3).blockers[0] === am, [am.zone, blocks.size]);
    // Rules that cross the table.
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    put(g[1], 'Test Prison'); const a1 = put(g[0], 'Test Ogre'), a2 = put(g[0], 'Test Titan'); lands(g[0], 2);
    check('an attack tax is read from the defending player', t.attackTax(g[0], g[1]) === 2 && t.attackTax(g[0], g[2]) === 0 && t.attackTax(g[1], g[1]) === 0);
    g[0].attackPlan = new Map([[a2, g[0].opps[0]], [a1, g[0].opps[0]]]);
    const paid = t.payAttackTax(g[0], [a2, a1]);
    check('…and paid per creature, until the mana runs out', paid.length === 1 && paid[0] === a2 && g[0].bf.filter(o => o.def.isLand && o.tapped).length === 2, [paid.length]);
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    put(g[0], 'Test Abolisher'); lands(g[0], 8); lands(g[1], 2);
    const big3 = toHand(g[0], 'Test Titan'); emptyHand(g[1]); const c3 = toHand(g[1], 'Test Snipe');
    check('"your opponents can\'t cast spells during your turn" stops them', g[1].castable(c3, 'hand') === null && !!g[0].castable(big3, 'hand'));
    t.active = g[1];
    check('…and only during that turn', !!g[1].castable(c3, 'hand'));
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    put(g[1], 'Test Levy'); lands(g[0], 6); lands(g[1], 6);
    const bn = toHand(g[0], 'Test Banner'), bn1 = toHand(g[1], 'Test Banner'), og = toHand(g[0], 'Test Ogre');
    check('a spell tax raises the opponents\' cost for the named types only', g[0].spellCost(bn, 'hand').generic === 5 && g[1].spellCost(bn1, 'hand').generic === 3 && g[0].spellCost(og, 'hand').generic === 2, [g[0].spellCost(bn, 'hand').generic, g[1].spellCost(bn1, 'hand').generic]);
    ({ t, g, toHand, put, lands, emptyHand } = mk3());
    const mineC = put(g[0], 'Test Ogre'), theirs = put(g[2], 'Test Ogre'); put(g[0], 'Test Banner');
    check('"all creatures get +1/+1" reaches the other players\' creatures', g[0].chars(mineC).power === 4 && g[2].chars(theirs).power === 4 && g[1].chars(theirs).toughness === 4, [g[0].chars(mineC).power, g[2].chars(theirs).power]);
    const weak = put(g[3], 'Test Scout');
    put(g[0], 'Test Plague');
    check('"creatures your opponents control get -1/-1" shrinks theirs, not yours', g[2].chars(theirs).power === 3 && g[0].chars(mineC).power === 4, [g[2].chars(theirs).power, g[0].chars(mineC).power]);
    const weak2 = put(g[1], 'Test Scout');
    check('…and a creature that entered at 1/1 under +1/+1 and -1/-1 lives', weak.zone === 'battlefield' && weak2.zone === 'battlefield', [weak.zone, weak2.zone]);
    g[0].move(g[0].bf.find(o => o.def.name === 'Test Banner'), 'graveyard'); g[0].flush();
    check('…until the +1/+1 goes away', weak.zone === 'gone' || weak.zone === 'graveyard', weak.zone);
  }

  {
    const instant = (name, cost, effects, text) => card(name, { mana_cost: cost, types: T(['Instant']), colors: ['U'], abilities: [{ kind: 'static', effects, text }] });
    const warp = instant('Test Warp', '{U}', [{ op: 'tuck', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: "Put target creature on the bottom of its owner's library." }], "Put target creature on the bottom of its owner's library.");
    const cs = instant('Test Counter', '{U}{U}', [{ op: 'counter_spell', target: { who: 'any', object: { types: ['spell'] }, n_targets: 1 } }], 'Counter target spell.');
    const spinText = "Creature and enchantment spells you control can't be countered.";
    const spinner = card('Test Spinner', { mana_cost: '{1}{G}', types: T(['Enchantment']), colors: ['G'], abilities: [{ kind: 'static', effects: [{ op: 'restriction', text: spinText }], text: spinText }] });
    const consulText = 'Creatures your opponents control enter tapped.';
    const consuls = card('Test Consuls', { mana_cost: '{W}', types: T(['Enchantment']), colors: ['W'], abilities: [{ kind: 'static', effects: [{ op: 'restriction', text: consulText }], text: consulText }] });
    const titan = card('Test Titan', { mana_cost: '{4}{B}{B}', types: T(['Creature'], ['Giant']), colors: ['B'], pt: { power: '6', toughness: '6' } });
    const deck4 = Object.assign({}, synth, { cards: synth.cards.concat([warp, cs, spinner, consuls, titan]) });
    const seats = () => { const tt = new Table([0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck4), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5), trace: true }); for (const x of tt.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; } tt.active = tt.games[0]; return tt; };
    const lib = (x, name) => x.you.library.find(c => c.def.name === name);
    let tt = seats(), gg = tt.games;
    for (let i = 0; i < 2; i++) gg[0].move(lib(gg[0], 'Island'), 'battlefield');
    const victim = lib(gg[1], 'Test Titan'); gg[1].move(victim, 'battlefield'); tt.run();
    const w = lib(gg[0], 'Test Warp'); gg[0].move(w, 'hand'); const n0 = gg[0].you.library.length, n1 = gg[1].you.library.length;
    gg[0].cast(w, gg[0].castable(w, 'hand'));
    check("a creature put into its owner's library goes to the owner's, not the caster's", victim.zone === 'library' && gg[1].you.library.includes(victim) && gg[1].you.library.length === n1 + 1 && gg[0].you.library.length === n0, [victim.zone, gg[1].you.library.length - n1, gg[0].you.library.length - n0]);
    tt = seats(); gg = tt.games;
    for (let i = 0; i < 6; i++) gg[0].move(lib(gg[0], 'Swamp') || lib(gg[0], 'Island'), 'battlefield');
    for (let i = 0; i < 2; i++) gg[1].move(lib(gg[1], 'Island'), 'battlefield');
    gg[0].move(lib(gg[0], 'Test Spinner'), 'battlefield'); tt.run();
    const big4 = lib(gg[0], 'Test Titan'); gg[0].move(big4, 'hand'); const c4 = lib(gg[1], 'Test Counter'); gg[1].move(c4, 'hand');
    gg[0].cast(big4, gg[0].castable(big4, 'hand'));
    check('"creature spells you control can\'t be countered" is respected', big4.zone === 'battlefield' && c4.zone === 'hand', [big4.zone, c4.zone]);
    gg[2].move(lib(gg[2], 'Test Consuls'), 'battlefield'); tt.run();
    const e1 = lib(gg[1], 'Test Titan'), e2 = lib(gg[2], 'Test Titan'); gg[1].move(e1, 'battlefield'); gg[2].move(e2, 'battlefield'); tt.run();
    check('"creatures your opponents control enter tapped"', e1.tapped && !e2.tapped, [e1.tapped, e2.tapped]);
  }

  {
    const plateText = "Equipped creature gets +3/+3 and has protection from each color that's not in your commander's color identity.";
    const plate = card('Test Plate', { mana_cost: '{1}', types: T(['Artifact'], ['Equipment']), abilities: [{ kind: 'static', applies_to: { text: 'equipped creature' }, effects: [{ op: 'pump', pump: { p: 3, t: 3 }, duration: 'permanent' }], text: plateText }] });
    const mk = (name, col) => card(name, { mana_cost: '{1}', types: T(['Creature'], ['Bear']), colors: col, pt: { power: '2', toughness: '2' } });
    const wrath = card('Test Act', { mana_cost: '{8}{U}', types: T(['Sorcery']), colors: ['U'], abilities: [
      { kind: 'static', effects: [{ op: 'cost_reduction', n: { kind: 'count', of: { types: ['creature'], all: true } }, text: 'This spell costs {1} less to cast for each creature on the battlefield.' }], text: 'This spell costs {1} less to cast for each creature on the battlefield.' },
      { kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Draw a card.' }] });
    const deck5 = Object.assign({}, synth, { cards: synth.cards.concat([plate, mk('Test Red Bear', ['R']), mk('Test Blue Bear', ['U']), wrath]) });
    const tt = new Table([0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck5), name: 'P' + (i + 1), pilot: sim.makePilot({}) })), { rng: sim.mulberry32(5), trace: true });
    for (const x of tt.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; } tt.active = tt.games[0];
    const gg = tt.games, lib = (x, name) => x.you.library.find(c => c.def.name === name);
    const att = lib(gg[0], 'Test Blue Bear'), pl = lib(gg[0], 'Test Plate'); gg[0].move(att, 'battlefield'); gg[0].move(pl, 'battlefield'); pl.attachedTo = att; gg[0].dirty();
    const rb = lib(gg[1], 'Test Red Bear'), ub = lib(gg[1], 'Test Blue Bear'); gg[1].move(rb, 'battlefield'); gg[1].move(ub, 'battlefield'); tt.run();
    const inId = gg[0].identity.includes('U') && !gg[0].identity.includes('R');
    check('protection from a colour stops creatures of that colour blocking', inId && !tt.canBlock(gg[1], rb, gg[0], att) && tt.canBlock(gg[1], ub, gg[0], att), [gg[0].identity, tt.canBlock(gg[1], rb, gg[0], att), tt.canBlock(gg[1], ub, gg[0], att)]);
    const act = lib(gg[0], 'Test Act'); gg[0].move(act, 'hand');
    const c9 = gg[0].spellCost(act); 
    check('"for each creature on the battlefield" counts every player\'s', c9.generic === 5, c9.generic);
  }

  {
    const tp = "Until your next turn, your life total can't change and you gain protection from everything. All permanents you control phase out.";
    const prot = card('Test Phase', { mana_cost: '{W}', types: T(['Instant']), colors: ['W'], abilities: [{ kind: 'static', effects: [{ op: 'restriction', target: { who: 'you' }, duration: 'until_your_next_turn', text: "Until your next turn, your life total can't change" }, { op: 'phase_out', target: { who: 'you', object: { types: ['permanent'], controller: 'you', all: true } }, text: 'All permanents you control phase out.' }], text: tp }] });
    const titan = card('Test Eater', { mana_cost: '{4}', types: T(['Creature'], ['Eldrazi']), pt: { power: '7', toughness: '7' }, keywords: [{ name: 'Annihilator', param: '2' }] });
    const brText = 'If an opponent would mill one or more cards, they mill twice that many cards instead.';
    const bru = card('Test Mill Doubler', { mana_cost: '{2}', types: T(['Artifact']), abilities: [{ kind: 'static', effects: [{ op: 'restriction', text: brText }], text: brText }] });
    const deck6 = Object.assign({}, synth, { cards: synth.cards.concat([prot, titan, bru]) });
    const tt = new Table([0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck6), name: 'P' + (i + 1), pilot: sim.makePilot({}) })), { rng: sim.mulberry32(5), trace: true });
    for (const x of tt.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; } tt.active = tt.games[0];
    const gg = tt.games, lib = (x, name) => x.you.library.find(c => c.def.name === name);
    gg[1].move(lib(gg[1], 'Test Mill Doubler'), 'battlefield'); tt.run();
    const l0 = gg[0].you.library.length, l1 = gg[1].you.library.length; gg[0].mill(3); gg[1].mill(3);
    check('"an opponent would mill… twice that many" doubles the others\' mills only', l0 - gg[0].you.library.length === 6 && l1 - gg[1].you.library.length === 3, [l0 - gg[0].you.library.length, l1 - gg[1].you.library.length]);
    for (let i = 0; i < 3; i++) gg[1].move(lib(gg[1], 'Island'), 'battlefield');
    const eater = lib(gg[0], 'Test Eater'); gg[0].move(eater, 'battlefield'); eater.sick = false; tt.run();
    gg[0].attackPlan = new Map([[eater, gg[0].opps.find(p => p.game === gg[1])]]);
    const before = gg[1].bf.length; gg[0].emit('attack', { obj: eater }); tt.run();
    check('annihilator 2 makes the defending player sacrifice two permanents', before - gg[1].bf.length === 2, [before, gg[1].bf.length]);
    gg[2].move(lib(gg[2], 'Island'), 'battlefield'); const ph = lib(gg[2], 'Test Phase'); gg[2].move(ph, 'hand'); gg[2].move(lib(gg[2], 'Plains') || lib(gg[2], 'Island'), 'battlefield'); tt.run();
    const seen0 = gg[0].foreignBf().filter(o => o.home === gg[2] || gg[2].bf.includes(o)).length;
    require('../engine2/sim/effects').run(gg[2], ph.def.statics[0].a.effects, { src: ph, spell: true, abilityText: tp }); 
    const life2 = gg[2].you.life; gg[2].loseLife(5); gg[0].opps.find(p => p.game === gg[2]).life = 1;
    check('phased-out permanents and a locked life total are out of reach', (gg[2].phased || []).length > 0 && gg[2].you.life === life2 && seen0 > 0 && gg[0].foreignBf().filter(o => gg[2].bf.includes(o)).length === 0, [(gg[2].phased || []).length, gg[2].you.life, life2, seen0]);
    tt.active = gg[2]; gg[2].yourTurn(false);
    check('…until that player\'s next turn', !(gg[2].phased || []).length && gg[0].foreignBf().some(o => gg[2].bf.includes(o)));
  }

  {
    // Expert play, and the keywords that come back from the graveyard or off the top.
    const dude = (name, p, t, mv, extra) => card(name, Object.assign({ mana_cost: '{' + mv + '}', types: T(['Creature'], ['Bear']), pt: { power: String(p), toughness: String(t) } }, extra));
    const mir = card('Test Miracle', { mana_cost: '{5}{U}{U}', types: T(['Sorcery']), colors: ['U'], keywords: [{ name: 'Miracle', param: '{U}' }], costs: { additional: [], alternative: [{ name: 'miracle', cost: '{U}', text: 'Miracle {U}' }] },
      abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'Draw two cards.' }] });
    const deck7 = Object.assign({}, synth, { cards: synth.cards.concat([dude('Test Three', 3, 3, 3, {}), dude('Test Three B', 3, 3, 3, {}), dude('Test Three C', 3, 3, 3, {}), dude('Test Ogre', 5, 5, 6, {}),
      dude('Test Digger', 2, 2, 3, { keywords: [{ name: 'Unearth', param: '{U}' }] }), dude('Test Echoer', 2, 2, 3, { keywords: [{ name: 'Encore', param: '{U}' }] }),
      card('Test Loam', { mana_cost: '{U}', types: T(['Sorcery']), colors: ['U'], keywords: [{ name: 'Dredge', param: '2' }], abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Draw a card.' }] }), mir]) });
    const seat = skill => [0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck7), name: 'P' + (i + 1), pilot: sim.makePilot({ skill }) }));
    const fresh = skill => { const tt = new Table(seat(skill), { rng: sim.mulberry32(5), trace: true }); for (const x of tt.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; } tt.active = tt.games[0]; return tt; };
    const lib = (x, name) => x.you.library.find(c => c.def.name === name);
    const out = (x, name) => { const o = lib(x, name); x.move(o, 'battlefield'); o.sick = false; return o; };
    {
      const tt = fresh(), gg = tt.games;
      for (const n of ['Test Three', 'Test Three B', 'Test Three C']) out(gg[0], n);
      tt.run();
      const victim = gg[0].opps.find(p => p.game === gg[1]); victim.life = 6; gg[1].you.life = 6;
      const atts = gg[0].pilot.chooseAttackers(gg[0]);
      const atVictim = atts.filter(a => gg[0].attackPlan.get(a) === victim).length;
      check('an expert sends exactly what kills a player and the rest elsewhere', atts.length === 3 && atVictim === 2, [atts.length, atVictim]);
    }
    {
      const tt = fresh(), gg = tt.games;
      out(gg[0], 'Test Three'); out(gg[0], 'Test Three B');
      out(gg[1], 'Test Ogre'); out(gg[1], 'Test Three'); out(gg[1], 'Test Three B'); out(gg[1], 'Test Three C');
      tt.run();
      gg[0].you.life = 9; for (const x of gg) for (const p of x.opps) if (p.game === gg[0]) p.life = 9;
      const atts = gg[0].pilot.chooseAttackers(gg[0]);
      check('…and keeps blockers home when the swing back would kill', atts.length < 2, atts.map(a => a.def.name));
      const ogre = gg[1].bf.find(o => o.def.name === 'Test Ogre');
      const bl = gg[0].pilot.chooseBlocks(gg[0], [ogre], { attacker: gg[1], table: tt, cmdDmg: new Map() });
      check('two smaller creatures double-block a big attacker to kill it', bl.has(ogre) && bl.get(ogre).length === 2, bl.has(ogre) ? bl.get(ogre).length : 0);
      const basic = fresh('basic'), bg = basic.games;
      out(bg[0], 'Test Three'); out(bg[0], 'Test Three B'); const og2 = out(bg[1], 'Test Ogre'); basic.run();
      const bl2 = bg[0].pilot.chooseBlocks(bg[0], [og2], { attacker: bg[1], table: basic, cmdDmg: new Map() });
      check('…which the basic pilot does not', !bl2.has(og2));
    }
    {
      const tt = fresh(), g0 = tt.games[0], P = g0.pilot;
      const pick = (names) => names.map(n => g0.you.library.filter(c => c.def.name === n)).map((xs, i, all) => xs[all.slice(0, i).filter(y => y === xs).length] || xs[0]);
      const islands = g0.you.library.filter(c => c.def.name === 'Island'), ogre = lib(g0, 'Test Ogre'), scout = lib(g0, 'Test Scout'), three = lib(g0, 'Test Three');
      check('an expert mulligans two lands and nothing to do', P.keepHand(g0, [islands[0], islands[1], ogre, ogre, ogre, ogre, ogre], 0) === false);
      check('…and keeps three lands with early plays', P.keepHand(g0, [islands[0], islands[1], islands[2], scout, three, ogre, ogre], 0) === true);
    }
    {
      const tt = fresh(), g0 = tt.games[0];
      out(g0, 'Island'); tt.run();
      const m = lib(g0, 'Test Miracle'); g0.you.library.splice(g0.you.library.indexOf(m), 1); g0.you.library.unshift(m);
      g0.you.drawnThisTurn = 0; const hand0 = g0.you.hand.length;
      g0.draw(1); tt.run();
      check('miracle: the first card drawn in a turn is cast for its miracle cost', g0.log.some(l => /^miracle: Test Miracle/.test(l.text) || /miracle: Test Miracle/.test(l.text)) && m.zone === 'graveyard' && g0.you.hand.length === hand0 + 2, [m.zone, g0.you.hand.length - hand0]);
    }
    {
      const tt = fresh(), g0 = tt.games[0];
      out(g0, 'Island'); out(g0, 'Island');
      const dig = lib(g0, 'Test Digger'), ech = lib(g0, 'Test Echoer'); g0.move(dig, 'graveyard'); g0.move(ech, 'graveyard'); tt.run();
      const opts = g0.graveyardKeywordOptions();
      check('unearth and encore are offered from the graveyard', opts.length === 2, opts.map(o => o.kind));
      g0.useGraveyardKeyword(opts.find(o => o.kind === 'unearth')); tt.run();
      check('unearth returns the creature with haste', dig.zone === 'battlefield' && g0.chars(dig).keywords.has('haste'));   // (P50: haste granted, 702.84a)
      g0.useGraveyardKeyword(g0.graveyardKeywordOptions().find(o => o.kind === 'encore')); tt.run();
      const copies = g0.bf.filter(o => o.isToken && o.def.name === 'Test Echoer');
      check('encore makes a hasty token copy for each opponent and exiles the card', copies.length === 3 && copies.every(o => !o.sick) && ech.zone === 'exile', [copies.length, ech.zone]);
      for (const fn of g0.endStep.splice(0)) fn(); tt.run();
      check('…and at the end step the unearthed creature is exiled and the copies are sacrificed', dig.zone === 'exile' && !g0.bf.some(o => o.isToken && o.def.name === 'Test Echoer'), dig.zone);
    }
    {
      const tt = fresh(), g0 = tt.games[0];
      out(g0, 'Island');
      const loam = lib(g0, 'Test Loam'); g0.move(loam, 'graveyard'); tt.run();
      const n0 = g0.you.library.length, h0 = g0.you.hand.length;
      g0.draw(1); tt.run();
      check('dredge replaces a draw: mill two, the card returns to hand', loam.zone === 'hand' && n0 - g0.you.library.length === 2 && g0.you.hand.length === h0 + 1, [loam.zone, n0 - g0.you.library.length]);
    }
  }

  {
    // Sagas, two-half cards, and the things players do to each other's permanents.
    const E = require('../engine2/sim/effects');
    const dude = (name, p, t, mv, extra) => card(name, Object.assign({ mana_cost: '{' + mv + '}', types: T(['Creature'], ['Bear']), pt: { power: String(p), toughness: String(t) } }, extra));
    const chapter = (at, effects, text) => ({ kind: 'triggered', trigger: { event: 'saga_chapter', controller_scope: 'you', condition: { text: at } }, effects, text });
    const draw1 = { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } };
    const saga = card('Test Saga', { mana_cost: '{1}', types: T(['Enchantment'], ['Saga']), abilities: [chapter('I, II', [draw1], 'I, II — Draw a card.'), chapter('III', [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: bear, target: { who: 'you' } }], 'III — Create a 2/2 Bear.')] }, { ir: null });
    saga.ir = { layout: 'saga', roles: [], provides: [], faces: [face({ mana_cost: '{1}', types: T(['Enchantment'], ['Saga']), abilities: [chapter('I, II', [draw1], 'I, II — Draw a card.'), chapter('III', [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: bear, target: { who: 'you' } }], 'III — Create a 2/2 Bear.')] })] };
    const split = { name: 'Test Here // Test There', qty: 1, row: {}, ir: { layout: 'split', roles: [], provides: [], faces: [
      face({ face_name: 'Test Here', mana_cost: '{U}', types: T(['Instant']), colors: ['U'], abilities: [{ kind: 'static', effects: [draw1], text: 'Draw a card.' }] }),
      face({ face_name: 'Test There', mana_cost: '{3}{U}', types: T(['Sorcery']), colors: ['U'], abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 3 }, target: { who: 'you' } }], text: 'Draw three cards.' }] })] } };
    const adv = { name: 'Test Wanderer', qty: 1, row: {}, ir: { layout: 'adventure', roles: [], provides: [], faces: [
      face({ face_name: 'Test Wanderer', mana_cost: '{1}{U}', types: T(['Creature'], ['Bear']), colors: ['U'], pt: { power: '2', toughness: '2' } }),
      face({ face_name: 'Test Detour', mana_cost: '{U}', types: T(['Instant'], ['Adventure']), colors: ['U'], abilities: [{ kind: 'static', effects: [draw1], text: 'Draw a card.' }] })] } };
    const one = (op, extra, text) => ({ kind: 'static', effects: [Object.assign({ op, target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, text }, extra)], text });
    const sp = (name, ab) => card(name, { mana_cost: '{U}', types: T(['Sorcery']), colors: ['U'], abilities: [ab] });
    const altar = card('Test Altar', { mana_cost: '{1}', types: T(['Artifact']), abilities: [{ kind: 'mana', cost: { sacrifice: { types: ['creature'], text: 'a creature' } }, effects: [{ op: 'add_mana', mana: '{C}{C}', target: { who: 'you' } }], text: 'Sacrifice a creature: Add {C}{C}.' }] });
    const artist = card('Test Artist', { mana_cost: '{1}{B}', types: T(['Creature'], ['Vampire']), colors: ['B'], pt: { power: '0', toughness: '1' }, abilities: [{ kind: 'triggered', trigger: { event: 'dies', subject: { types: ['creature'], or_self: true }, controller_scope: 'you' }, effects: [{ op: 'lose_life', n: { kind: 'fixed', value: 1 }, target: { who: 'each_opponent' } }], text: 'Whenever this creature or another creature you control dies, each opponent loses 1 life.' }] });
    const stayer = dude('Test Stayer', 1, 1, 2, { keywords: [{ name: 'Persist', param: null }] });
    const pacify = card('Test Pacify', { mana_cost: '{1}{U}', types: T(['Enchantment'], ['Aura']), colors: ['U'], keywords: [{ name: 'Enchant', param: 'creature' }], abilities: [{ kind: 'static', applies_to: { text: 'enchanted creature' }, effects: [{ op: 'restriction', text: "Enchanted creature can't attack or block." }], text: "Enchanted creature can't attack or block." }] });
    const pick = card('Test Pick', { mana_cost: '{1}', types: T(['Artifact'], ['Equipment']), abilities: [{ kind: 'static', applies_to: { text: 'equipped creature' }, effects: [{ op: 'grant_ability', text: 'has "Whenever this creature attacks, draw a card."', sub: [draw1] }], text: 'Equipped creature has "Whenever this creature attacks, draw a card."' }] });
    const deck8 = Object.assign({}, synth, { cards: synth.cards.concat([saga, split, adv, altar, artist, stayer, pacify, pick, dude('Test Big', 5, 5, 5, {}), dude('Test Small', 2, 2, 2, {}),
      sp('Test Steal', one('gain_control', {}, 'Gain control of target creature.')), sp('Test Threaten', one('gain_control', { duration: 'eot' }, 'Gain control of target creature until end of turn. Untap it. It gains haste.')),
      sp('Test Fight', { kind: 'static', effects: [{ op: 'fight', target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, text: "Target creature you control fights target creature you don't control." }], text: "Target creature you control fights target creature you don't control." }),
      sp('Test Frost', one('tap', {}, "Tap target creature. It doesn't untap during its controller's next untap step.")),
      sp('Test Crypt', { kind: 'static', effects: [{ op: 'exile', zone_from: 'graveyard', target: { who: 'target_player', object: { all: true } }, text: "Exile target player's graveyard." }], text: "Exile target player's graveyard." }),
      sp('Test Blink Out', one('phase_out', {}, 'Target creature an opponent controls phases out.'))]) });
    const fresh = () => { const tt = new Table([0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck8), name: 'P' + (i + 1), pilot: sim.makePilot({}) })), { rng: sim.mulberry32(5), trace: true }); for (const x of tt.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; } tt.active = tt.games[0]; return tt; };
    const lib = (x, name) => x.you.library.find(c => c.def.name === name);
    const out = (x, name) => { const o = lib(x, name); x.move(o, 'battlefield'); o.sick = false; return o; };
    const fire = (g, name, tt) => { const c = lib(g, name); const ctx = { src: c, spell: true, abilityText: c.def.statics[0].a.text }; E.announce(g, c.def.statics[0].a.effects, ctx); const r = E.run(g, c.def.statics[0].a.effects, ctx); tt.run(); return r; };
    {
      const tt = fresh(), g0 = tt.games[0];
      const h0 = g0.you.hand.length, sg = out(g0, 'Test Saga'); tt.run();
      check('a Saga gets a lore counter as it enters and chapter I happens', sg.counters.lore === 1 && g0.you.hand.length === h0 + 1, [sg.counters, g0.you.hand.length - h0]);
      g0._lore(sg); tt.run(); g0._lore(sg); tt.run();
      check('chapters II and III follow, one a turn', g0.you.hand.length === h0 + 2 && tokens(g0).length === 1, [g0.you.hand.length - h0, tokens(g0).length]);
      for (const fn of g0.endStep.splice(0)) fn(); tt.run();
      check('…and the Saga is sacrificed after its last chapter', sg.zone === 'graveyard', sg.zone);
    }
    {
      const tt = fresh(), g0 = tt.games[0];
      const sc = lib(g0, 'Test Here // Test There'), ad = lib(g0, 'Test Wanderer');
      check('a split card carries its second half, an adventurer its adventure', !!sc.def.backDef && sc.def.backDef.name === 'Test There' && !!ad.def.backDef && ad.def.backDef.name === 'Test Detour', [sc.def.backDef && sc.def.backDef.name, ad.def.backDef && ad.def.backDef.name]);
      for (let i = 0; i < 4; i++) out(g0, 'Island');
      g0.move(sc, 'hand'); g0.move(ad, 'hand'); tt.run();
      const h0 = g0.you.hand.length;
      g0.cast(sc, g0.castable(sc, 'back')); tt.run();
      check('the second half of a split card can be cast instead', g0.you.hand.length === h0 - 1 + 3 && sc.zone === 'graveyard' && sc.def.name === 'Test Here // Test There', [g0.you.hand.length - h0, sc.zone, sc.def.name]);
      for (const o of g0.bf) o.tapped = false; g0.dirty();
      g0.cast(ad, g0.castable(ad, 'back')); tt.run();
      check('an adventure resolves and the card waits in exile', ad.zone === 'exile' && ad.onAdventure === true, [ad.zone, ad.onAdventure]);
      g0.cast(ad, g0.castable(ad, 'hand')); tt.run();
      check('…from where its creature half is cast', ad.zone === 'battlefield' && !ad.onAdventure, ad.zone);
    }
    {
      const tt = fresh(), gg = tt.games, g0 = gg[0];
      const big = out(gg[1], 'Test Big'); tt.run();
      check('"gain control of target creature" takes an opponent\'s creature', fire(g0, 'Test Steal', tt) === true && !gg[1].bf.includes(big) && g0.bf.some(o => o.def.name === 'Test Big' && o.stolen), [gg[1].bf.length, g0.bf.map(o => o.def.name)]);
      const mineNow = g0.bf.find(o => o.def.name === 'Test Big'); g0.destroy(mineNow); tt.run();
      check('…and when it dies it goes to its owner\'s graveyard', big.zone === 'graveyard' && gg[1].you.graveyard.includes(big) && !g0.you.graveyard.some(o => o.def.name === 'Test Big'), big.zone);
      const small = out(gg[2], 'Test Small'); tt.run();
      fire(g0, 'Test Threaten', tt);
      const lent = g0.bf.find(o => o.def.name === 'Test Small');
      check('a "until end of turn" steal arrives untapped and able to attack', !!lent && !lent.sick && !lent.tapped);
      for (const fn of g0.endStep.splice(0)) fn(); tt.run();
      check('…and goes back at end of turn', gg[2].bf.includes(small) && !g0.bf.some(o => o.def.name === 'Test Small'));
    }
    {
      const tt = fresh(), gg = tt.games, g0 = gg[0];
      out(g0, 'Test Big'); const sm = out(gg[1], 'Test Small'); const sm2 = out(gg[2], 'Test Small'); tt.run();
      fire(g0, 'Test Fight', tt);
      const b3 = out(gg[3], 'Test Big'); tt.run();
      check('a fight kills the smaller creature', [sm, sm2].some(o => o.zone === 'graveyard') && g0.bf.some(o => o.def.name === 'Test Big'), [sm.zone, sm2.zone]);
      fire(g0, 'Test Frost', tt);
      const frozen = [sm, sm2, b3].find(o => o.zone === 'battlefield' && o.tapped);
      check('tap-down taps an opponent\'s creature', !!frozen && frozen.frozen === true);
      const gy = gg[1].you.graveyard.length + gg[2].you.graveyard.length;
      fire(g0, 'Test Crypt', tt);
      check('graveyard hate empties an opponent\'s graveyard', gy > 0 && gg[1].you.graveyard.length + gg[2].you.graveyard.length < gy, [gy, gg[1].you.graveyard.length, gg[2].you.graveyard.length]);
      fire(g0, 'Test Blink Out', tt);
      const gone = [sm, sm2, b3].find(o => o.zone === 'phased');
      check('phasing out an opponent\'s creature removes it without it leaving play', !!gone && !gone.home.bf.includes(gone) && gone.home.phased.includes(gone), [sm.zone, sm2.zone, b3.zone]);
      for (const x of gg) if (x.phased) x.phased.splice(0).forEach(o => { o.zone = 'battlefield'; x.you.battlefield.push(o); x.dirty(); });
      const au = lib(g0, 'Test Pacify'); for (let i = 0; i < 2; i++) out(g0, 'Island'); g0.move(au, 'hand'); tt.run();
      g0.cast(au, g0.castable(au, 'hand')); tt.run();
      check('a removal Aura goes on an opponent\'s creature, which can no longer block', au.zone === 'battlefield' && !!au.pacifies && au.pacifies.pacified === au && !tt.canBlock(au.pacifies.home, au.pacifies, g0, g0.bf.find(o => g0.isCreature(o))), [au.zone, !!au.pacifies]);
      const host = au.pacifies; g0.destroy(au); tt.run();
      check('…until the Aura leaves', !host.pacified);
    }
    {
      const tt = fresh(), g0 = tt.games[0];
      out(g0, 'Test Altar'); out(g0, 'Test Artist'); const st = out(g0, 'Test Stayer'); tt.run();
      const lifeBefore = g0.opps.reduce((n, p) => n + p.life, 0);
      g0.phase = 'main2'; g0.pilot.mainPhase(g0); tt.run();
      check('a sacrifice outlet is fed a creature that comes back, and deaths are paid for', g0.log.some(l => /Test Altar, sacrificing Test Stayer/.test(l.text)) && g0.opps.reduce((n, p) => n + p.life, 0) <= lifeBefore - 6, [lifeBefore - g0.opps.reduce((n, p) => n + p.life, 0)]);
      check('…and it stops when the creature no longer returns (persist once)', st.zone === 'graveyard' || (st.counters || {})['-1/-1'] > 0, [st.zone, st.counters]);
    }
    {
      const tt = fresh(), g0 = tt.games[0];
      const b = out(g0, 'Test Big'), px = out(g0, 'Test Pick'); px.attachedTo = b; g0.dirty(); tt.run();
      const h0 = g0.you.hand.length; b.attacking = true; g0.emit('attack', { obj: b }); g0.flush(); tt.run();
      check('a trigger an Equipment grants in quotation marks belongs to the creature and fires', g0.you.hand.length === h0 + 1, g0.you.hand.length - h0);
    }
  }

  {
    // Casting other players' cards, standing permissions to cast from other zones, and amounts given by a formula.
    const dude = (name, p, t, mv, extra) => card(name, Object.assign({ mana_cost: '{' + mv + '}', types: T(['Creature'], ['Bear']), pt: { power: String(p), toughness: String(t) } }, extra));
    const raider = dude('Test Raider', 4, 4, 4, { abilities: [{ kind: 'triggered', trigger: { event: 'attack', subject: { or_self: true }, controller_scope: 'you' }, effects: [
      { op: 'exile', zone_from: 'library', zone_to: 'exile', n: { kind: 'fixed', value: 1 }, target: { who: 'each_player', object: { zone: 'library' } }, text: "exile the top card of each player's library" },
      { op: 'play_from_zone', zone_from: 'exile', n: { kind: 'variable', formula: 'any number of spells' }, target: { who: 'you' }, text: 'then you may cast any number of spells from among those cards without paying their mana costs.' }],
      text: "Whenever this creature attacks, exile the top card of each player's library, then you may cast any number of spells from among those cards without paying their mana costs." }] });
    const snoop = dude('Test Snoop', 1, 1, 2, { abilities: [{ kind: 'static', effects: [{ op: 'play_from_zone', zone_from: 'library', text: 'You may cast Bear spells from the top of your library.' }], text: 'You may cast Bear spells from the top of your library.' }] });
    const deck9 = Object.assign({}, synth, { cards: synth.cards.concat([raider, snoop, dude('Test Big', 5, 5, 5, {}), dude('Test Small', 2, 2, 2, {}), dude('Test Devotee', 1, 1, 1, { mana_cost: '{U}{U}{B}', colors: ['U', 'B'] })]) });
    const tt = new Table([0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck9), name: 'P' + (i + 1), pilot: sim.makePilot({}) })), { rng: sim.mulberry32(5), trace: true });
    for (const x of tt.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main1'; } tt.active = tt.games[0];
    const gg = tt.games, g0 = gg[0], lib = (x, name) => x.you.library.find(c => c.def.name === name);
    const toTop = (x, name) => { const c = lib(x, name); x.you.library.splice(x.you.library.indexOf(c), 1); x.you.library.unshift(c); return c; };
    const theirs = toTop(gg[1], 'Test Big'); toTop(g0, 'Island'); toTop(gg[2], 'Island'); toTop(gg[3], 'Island');
    const r = lib(g0, 'Test Raider'); g0.move(r, 'battlefield'); r.sick = false; tt.run();
    r.attacking = true; g0.emit('attack', { obj: r }); g0.flush(); tt.run();
    const mine = g0.bf.find(o => o.def.name === 'Test Big');
    check('a card exiled from another player\'s library is cast without paying and enters under the caster', !!mine && !!mine.stolen && !gg[1].you.library.includes(theirs) && !gg[1].bf.includes(theirs), [!!mine, theirs.zone]);
    if (mine) { g0.destroy(mine); tt.run(); }
    check('…and goes to its owner\'s graveyard when it dies', gg[1].you.graveyard.includes(theirs), theirs.zone);
    check('the lands exiled the same way stay exiled with their owners', gg[2].you.exile.some(o => o.def.name === 'Island'));
    const sn = lib(g0, 'Test Snoop'); g0.move(sn, 'battlefield'); for (let i = 0; i < 3; i++) g0.move(lib(g0, 'Island'), 'battlefield'); for (const o of g0.bf) o.tapped = false; g0.dirty();
    toTop(g0, 'Test Small'); tt.run();
    const opts = g0.castFromOptions();
    check('"you may cast Bear spells from the top of your library" offers the top card when it is one', opts.length === 1 && opts[0].obj.def.name === 'Test Small', opts.map(o => o.obj.def.name));
    toTop(g0, 'Test Signet');
    check('…and not when it is something else', g0.castFromOptions().length === 0);
    const dv = lib(g0, 'Test Devotee'); g0.move(dv, 'battlefield'); (dv.counters = dv.counters || {}).charge = 3; g0.dirty();
    const Q = (formula, ctx) => F.quantity(g0, { kind: 'variable', formula }, Object.assign({ src: dv }, ctx), null);
    check('devotion counts mana symbols among your permanents', Q('your devotion to blue') === 2 && Q('your devotion to black') === 1, [Q('your devotion to blue'), Q('your devotion to black')]);
    check('"the number of charge counters on this artifact" reads the counters', Q('the number of charge counters on this artifact') === 3);
    check('"for each opponent" counts the players still in', Q('for each opponent') === 3);
    check('"the sacrificed creature\'s power" reads what was sacrificed', Q("the sacrificed creature's power", { sacrificed: { def: { mv: 5, basePower: 5 }, lastPower: 5 } }) === 5);
    check('"B and R" is two mana, one of each', parseProduced('B and R', 1, 'BR').join() === 'B,R');
  }

  {
    // Learned pilot settings.
    check('the pilot exposes its judgment calls with a default and candidates for each', Object.keys(sim.PARAM_CANDIDATES).every(k => sim.PARAM_DEFAULTS[k] != null) && Object.keys(sim.PARAM_DEFAULTS).length >= 10);
    const four4 = [krenko, fixture('talrand-spellslinger'), fixture('sythis-enchantress'), krenko];
    const base = sim.simulatePod(four4, { games: 16, seed: 9 }), same = sim.simulatePod(four4, { games: 16, seed: 9, params: [Object.assign({}, sim.PARAM_DEFAULTS), null, null, null] });
    check('explicit default settings play exactly like no settings', JSON.stringify(base.decks.map(d => d.winTurns)) === JSON.stringify(same.decks.map(d => d.winTurns)));
    const byName = sim.simulatePod(four4, { games: 16, seed: 9, learned: { [fixture('talrand-spellslinger').commander]: { guard: 0, lead: 15, mull: 0 } } });
    const byIdx = sim.simulatePod(four4, { games: 16, seed: 9, params: [null, { guard: 0, lead: 15, mull: 0 }, null, null] });
    check('settings learned for a commander apply to that deck wherever it sits', JSON.stringify(byName.decks.map(d => d.winTurns)) === JSON.stringify(byIdx.decks.map(d => d.winTurns)));
  }

  const four = [krenko, fixture('talrand-spellslinger'), fixture('sythis-enchantress'), krenko];
  const a = sim.simulatePod(four, { games: 24, seed: 3 }), b = sim.simulatePod(four, { games: 24, seed: 3 });
  check('pods are deterministic for a seed', JSON.stringify(a.decks.map(d => d.wins)) === JSON.stringify(b.decks.map(d => d.wins)));
  check('every game has one winner or none', a.decks.reduce((n, d) => n + d.wins, 0) + a.draws === 24, [a.decks.map(d => d.wins), a.draws]);
  check('every deck sits in every seat equally often', a.decks.every(d => d.bySeat.every(s => s.games === 6)), a.decks.map(d => d.bySeat.map(s => s.games)));
  check('most games finish', a.draws <= 6, a.draws);
  const tr = sim.tracePod(four, { seed: 2 });
  check('a traced game names its winner', !!tr.winner && tr.lines.some(l => /wins on turn/.test(l)), tr.winner);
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

// ── Found by the judge (scripts/sim-judge.js).
{
  const { buildDef } = require('../engine2/sim/cards');
  const spell = (name, text, alt) => buildDef(card(name, { face_name: name, mana_cost: '{R}', types: T(['Sorcery']), costs: { additional: [], alternative: alt || [] },
    abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text }] }));
  const fb = spell('Looting', 'Draw two cards. Flashback {2}{R} (You may cast this card from your graveyard for its flashback cost. Then exile it.)',
    [{ name: 'flashback', cost: '{2}{R}', zone_cast_from: 'graveyard' }]);
  check('flashback reminder text is not a licence to recast from the graveyard', !fb.castSelfFrom, fb.castSelfFrom);
  const squee = spell('Returner', 'You may cast this card from your graveyard or from exile.');
  check('a real "cast this from your graveyard" is still read', Array.isArray(squee.castSelfFrom) && squee.castSelfFrom.includes('exile'), squee.castSelfFrom);
  const E = require('../engine2/sim/effects');
  const g = { you: { graveyard: [] } };
  const ret = [{ op: 'reanimate', target: { who: 'you', object: { types: ['creature'], zone: 'graveyard' }, n_targets: 1 }, text: 'Return target creature card from your graveyard to the battlefield.' }];
  check('a reanimation effect with an empty graveyard is not ready', E.graveyardReady(g, ret, {}) === false);
  check('…but an effect list with other value is', E.graveyardReady(g, ret.concat([{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }]), {}) === true);
  const FQ = require('../engine2/sim/filter');
  const gy = { you: { graveyard: [{ def: { types: new Set(['creature']) } }, { def: { types: new Set(['creature']) } }, { def: { types: new Set(['instant']) } }], hand: [] } };
  check('"card types among cards in your graveyard" counts types, not cards', FQ.quantity(gy, { kind: 'variable', formula: 'the number of card types among cards in your graveyard' }, {}, null) === 2);
}

console.log('bending — earthbend, airbend, firebend');
{
  const E = require('../engine2/sim/effects');
  const quake = card('Test Earth Lesson', { mana_cost: '{G}', types: T(['Sorcery'], ['Lesson']), keywords: [{ name: 'Earthbend', param: '4' }], abilities: [] });
  const gust = card('Test Glider', { mana_cost: '{2}', types: T(['Artifact']), abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'exile', target: { who: 'any', object: { controller: 'you', other: true, types: ['creature'] }, up_to: true, n_targets: 1 }, zone_to: 'exile', text: 'airbend up to one other target creature you control' }], text: 'When this enters, airbend up to one other target creature you control.' }] });
  const etb = card('Test Greeter', { mana_cost: '{4}{R}', types: T(['Creature'], ['Ally']), pt: { power: '2', toughness: '2' }, abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'When this enters, draw a card.' }] });
  const tb = table(Object.assign({}, synth, { cards: synth.cards.concat([quake, gust, etb, card('Test Field', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G' }], text: '{T}: Add {G}.' }] })]) })), g = tb.g;
  const land = tb.put('Test Field');
  const les = tb.find('Test Earth Lesson');
  check('"Earthbend 4." as a whole spell has an effect', les.def.abilities.length === 1);
  E.run(g, les.def.abilities[0].effects, { src: les, spell: true });
  check('an earthbent land is a 4/4 creature with haste, still a land', g.isCreature(land) && g.chars(land).power === 4 && g.hasKw(land, 'haste') && land.def.isLand, [g.isCreature(land), g.chars(land).power]);
  check('earthbending counts as bending this turn', g.bends && g.bends.has('earth'));
  g.move(land, 'graveyard'); g.flush();
  check('it returns tapped, a plain land, when it dies', land.zone === 'battlefield' && land.tapped && !g.isCreature(land), [land.zone, land.tapped]);
  const gr = tb.put('Test Greeter');
  tb.put('Test Glider');
  check('airbend exiles it and its owner may cast it for {2}', gr.zone === 'exile' && gr.airbent && g.spellCost(gr, 'exile').generic === 2 && g.spellCost(gr, 'exile').pips.length === 0, [gr.zone, gr.airbent]);
  check('an airbent card costs its usual price from anywhere else', g.spellCost(gr, 'hand').generic === 4);
}

console.log('found by the sixth judge round');
{
  const cup = card('Test Chalice', { mana_cost: '{0}', types: T(['Artifact']), keywords: [{ name: 'Multikicker', param: '{2}' }], abilities: [
    { kind: 'replacement', replaces: { event: 'etb', scope: { controller: 'you' } }, effects: [{ op: 'put_counter', counter_kind: 'charge', n: { kind: 'variable', formula: 'for each time it was kicked' }, target: { who: 'you' } }], text: 'This artifact enters with a charge counter on it for each time it was kicked.' },
    { kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'C', n: { kind: 'variable', formula: 'for each charge counter on this artifact' }, target: { who: 'you' } }], text: '{T}: Add {C} for each charge counter on this artifact.' }] });
  const wreck = card('Test Wreckage', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'C' }], text: '{T}: Add {C}.' },
    { kind: 'activated', cost: { mana: '{1}', tap: true }, activation_limit: 'any_time', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: '{1}, {T}: Draw a card. Activate only if you have no cards in hand.' }] });
  const tb = table(Object.assign({}, synth, { cards: synth.cards.concat([cup, wreck, Object.assign(card('Test Waste', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'C' }], text: '{T}: Add {C}.' }] }), { qty: 2 }), card('Test Filler', { mana_cost: '{9}', types: T(['Artifact']), abilities: [] })]) })), g = tb.g;
  const c = tb.put('Test Chalice', 'hand');
  check('a multikicker card that does nothing unkicked is not cast for nothing', g.castable(c, 'hand') === null);
  tb.put('Test Waste'); tb.put('Test Waste');
  const info = g.castable(c, 'hand');
  check('with two mana it is kicked once', !!info && info.kicks === 1 && info.cost.generic === 2, [info && info.kicks]);
  g.cast(c, info); g.flush();
  check('and enters with one charge counter', c.zone === 'battlefield' && (c.counters || {}).charge === 1, [c.zone, JSON.stringify(c.counters)]);
  const w = tb.put('Test Wreckage');
  const rec = w.def.activated[0];
  for (const o of g.bf) o.tapped = false; g.dirty();
  tb.put('Test Filler', 'hand');
  check('"activate only if you have no cards in hand" stops the ability with a card in hand', g.activatable(w, rec) === null);
  for (const o of g.you.hand.slice()) g.move(o, 'graveyard');
  check('…and allows it with none', g.activatable(w, rec) !== null);
}

{
  const { tokenDef } = require('../engine2/sim/game');
  const tb = table(synth), g = tb.g;
  const td = tokenDef({ name: 'Rat', types: 'Creature — Rat', colors: ['B'], pt: '1/1', abilities_text: 'This token gets +1/+1 for each other Rat you control.' });
  const rats = [0, 1, 2].map(() => g.createToken(td));
  check('a token that "gets +1/+1 for each other Rat you control" grows with the pack', rats.every(r => g.chars(r).power === 3 && g.chars(r).toughness === 3), rats.map(r => g.chars(r).power));
}

console.log('double-faced cards — per-face stats from the catalog (faces_json)');
{
  const { buildDef } = require('../engine2/sim/cards');
  const { mergeFaceStats } = require('./backfill-face-stats');
  // The importer's merge: stats are added to the stored faces by name, and a second pass changes nothing.
  const stored = [{ name: 'Front Walker', type_line: 'Legendary Creature — God', oracle_text: '' }, { name: 'Back Lantern', type_line: 'Legendary Artifact', oracle_text: '' }];
  const scry = { card_faces: [{ name: 'Front Walker', power: '4', toughness: '5' }, { name: 'Back Lantern' }] };
  const merged = mergeFaceStats(stored, scry);
  check('backfill merges a face\'s power/toughness into faces_json', merged && merged[0].power === '4' && merged[0].toughness === '5' && merged[1].power === undefined && merged[0].type_line === stored[0].type_line, merged);
  check('backfill run twice changes nothing the second time', mergeFaceStats(merged, scry) === null);
  check('a battle\'s defense and a walker\'s loyalty are carried too', (mergeFaceStats([{ name: 'B' }, { name: 'W' }], { card_faces: [{ name: 'B', defense: 5 }, { name: 'W', loyalty: '3' }] }) || [])[0].defense === '5');
  // A transforming creature whose IR faces carry no P/T: both faces read it from faces_json, not the hand list.
  const dfc = { name: 'Test Front // Test Back', qty: 1, row: { faces_json: [{ name: 'Test Front', power: '2', toughness: '3' }, { name: 'Test Back', power: '6', toughness: '6' }] },
    ir: { layout: 'transform', roles: [], provides: [], faces: [face({ face_name: 'Test Front', mana_cost: '{2}{G}', types: T(['Creature'], ['Elf']) }), face({ face_name: 'Test Back', types: T(['Creature'], ['Avatar']) })] } };
  const d = buildDef(dfc);
  check('front face P/T comes from faces_json', d.basePower === 2 && d.baseToughness === 3 && !d.ptUnknown && !d.ptFallback, [d.basePower, d.baseToughness]);
  check('back face P/T comes from faces_json', d.backDef && d.backDef.basePower === 6 && d.backDef.baseToughness === 6 && !d.backDef.ptFallback, d.backDef && [d.backDef.basePower, d.backDef.baseToughness]);
  const walker = buildDef({ name: 'Test Saga // Test Walker', qty: 1, row: { faces_json: [{ name: 'Test Saga' }, { name: 'Test Walker', loyalty: '4' }] },
    ir: { layout: 'transform', roles: [], provides: [], faces: [face({ face_name: 'Test Saga', mana_cost: '{3}', types: T(['Enchantment'], ['Saga']) }), face({ face_name: 'Test Walker', types: T(['Planeswalker']) })] } });
  check('a back-face planeswalker\'s loyalty comes from faces_json', walker.backDef && String(walker.backDef.loyalty) === '4', walker.backDef && walker.backDef.loyalty);
  // The hand-kept list is a fallback only, and its use is recorded.
  const tergrid = buildDef({ name: 'Tergrid, God of Fright', qty: 1, row: { faces_json: [{ name: 'Tergrid, God of Fright' }, { name: "Tergrid's Lantern" }] },
    ir: { layout: 'modal_dfc', roles: [], provides: [], faces: [face({ face_name: 'Tergrid, God of Fright', mana_cost: '{3}{B}{B}', types: T(['Creature'], ['God'], ['Legendary']) }), face({ face_name: "Tergrid's Lantern", mana_cost: '{4}{B}', types: T(['Artifact'], [], ['Legendary']) })] } });
  check('with no catalog stats the fallback list still supplies P/T, flagged', tergrid.basePower === 4 && tergrid.ptFallback === true);
  const withStats = buildDef({ name: 'Tergrid, God of Fright', qty: 1, row: { faces_json: [{ name: 'Tergrid, God of Fright', power: '4', toughness: '5' }, { name: "Tergrid's Lantern" }] }, ir: tergrid.ir });
  check('with catalog stats the fallback is not used', withStats.basePower === 4 && withStats.baseToughness === 5 && !withStats.ptFallback);
}

console.log('keyword mechanics closed in the tenth round');
{
  const { Table } = require('../engine2/sim/table');
  const tokenDefK = require('../engine2/sim/game').tokenDef;
  const kw = (name, param) => ({ name, param: param == null ? null : String(param) });
  const cr = (name, cost, p, t, kws, extra) => card(name, Object.assign({ mana_cost: cost, types: T(['Creature'], ['Beast']), colors: ['G'], pt: { power: String(p), toughness: String(t) }, keywords: kws || [] }, extra || {}));
  const shape = card('Test Shapeshifter', { mana_cost: '{1}{U}', types: T(['Creature'], ['Shapeshifter']), colors: ['U'], pt: { power: '1', toughness: '1' }, keywords: [kw('Changeling')] });
  const glutton = cr('Test Glutton', '{3}{G}', 2, 2, [kw('Devour', 2)]);
  const swampwalker = card('Test Bog Lurker', { mana_cost: '{1}{B}', types: T(['Creature'], ['Horror']), colors: ['B'], pt: { power: '2', toughness: '2' }, keywords: [kw('Swampwalk')] });
  const scary = card('Test Wraith', { mana_cost: '{1}{B}', types: T(['Creature'], ['Wraith']), colors: ['B'], pt: { power: '2', toughness: '2' }, keywords: [kw('Fear')] });
  const draw2 = { kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'Draw two cards.' };
  const retr = card('Test Retrace', { mana_cost: '{1}{U}', types: T(['Sorcery']), colors: ['U'], keywords: [kw('Retrace')], abilities: [draw2] });
  const jump = card('Test Jumper', { mana_cost: '{1}{U}', types: T(['Instant']), colors: ['U'], keywords: [kw('Jump-start')], abilities: [draw2] }, { row: { oracle_text: 'Draw two cards.\nJump-start' } });   // K5: the printed line read/keyword.js reads
  const rebound = card('Test Rebound', { mana_cost: '{1}{U}', types: T(['Instant']), colors: ['U'], keywords: [kw('Rebound')], abilities: [draw2] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([shape, glutton, swampwalker, scary, retr, jump, rebound, cr('Test Ox', '{G}', 1, 1)]) });
  const tb = table(deck), g = tb.g;
  const sh = tb.put('Test Shapeshifter');
  check('changeling: every creature type, not a land or artifact type', sh.def.subLc.includes('goblin') && sh.def.subLc.includes('elf') && !sh.def.subLc.includes('island') && !sh.def.subLc.includes('equipment'));
  check('changeling: a filtered copy of the subtypes is a plain array', Array.isArray(sh.def.subLc.filter(() => true)) && !sh.def.subLc.filter(() => true).includes('goblin'));
  check('changeling is not logged as unmodelled', !g.skips.has('Test Shapeshifter'), [...g.skips]);
  const bears = [0, 1].map(() => g.createToken(tokenDefK({ name: 'Bear', types: 'Creature — Bear', pt: '1/1', colors: ['G'] })));
  const gl = tb.put('Test Glutton');
  check('devour 2: eats the small creature tokens, two +1/+1 counters each', bears.every(b => b.zone !== 'battlefield') && (gl.counters || {})['+1/+1'] === 4, [bears.map(b => b.zone), JSON.stringify(gl.counters)]);
  for (let i = 0; i < 4; i++) tb.put(i % 2 ? 'Swamp' : 'Island');
  const r = tb.put('Test Retrace', 'graveyard');
  check('retrace: not castable from the graveyard without a land in hand', g.castable(r, 'retrace') === null);
  const isl = g.you.library.find(o => o.def.name === 'Island'); g.move(isl, 'hand');
  const ri = g.castable(r, 'retrace');
  check('retrace: castable from the graveyard with a land to discard', !!ri, ri);
  if (ri) { const hand = g.you.hand.length; g.cast(r, ri); g.flush(); check('retrace discards the land, draws two, and the card goes back to the graveyard', isl.zone === 'graveyard' && g.you.hand.length === hand - 1 + 2 && r.zone === 'graveyard', [isl.zone, g.you.hand.length - hand, r.zone]); }
  for (const o of g.bf) o.tapped = false; g.dirty();
  const j = tb.put('Test Jumper', 'graveyard');
  const ji = g.castable(j, 'jumpstart');
  check('jump-start: castable from the graveyard by discarding a card', !!ji);
  if (ji) { g.cast(j, ji); g.flush(); check('jump-start: exiled afterwards', j.zone === 'exile', j.zone); }
  for (const o of g.bf) o.tapped = false; g.dirty();
  const rb = tb.put('Test Rebound', 'hand');
  const rbi = g.castable(rb, 'hand');
  g.cast(rb, rbi); g.flush();
  check('rebound: cast from hand, it is exiled and waits for the next upkeep', rb.zone === 'exile' && (g.atUpkeep || []).length > 0, rb.zone);
  // Landwalk and fear, on a four-player table.
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [a, d] = t.games;
  const putIn = (gg, name) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, 'battlefield'); o.sick = false; gg.flush(); return o; };
  const walker = putIn(a, 'Test Bog Lurker'), wraith = putIn(a, 'Test Wraith'), ox = putIn(d, 'Test Ox');
  check('swampwalk: blockable while the defender has no Swamp', t.canBlock(d, ox, a, walker));
  putIn(d, 'Swamp');
  check('swampwalk: unblockable once the defender controls a Swamp', !t.canBlock(d, ox, a, walker));
  check('fear: a green creature cannot block it', !t.canBlock(d, ox, a, wraith));
}

{
  // Emblems belong to a player, not the battlefield.
  const E = require('../engine2/sim/effects');
  const tb = table(synth), g = tb.g;
  const before = g.bf.length;
  E.run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Emblem', types: 'Emblem', abilities_text: 'At the beginning of your upkeep, this emblem deals 1 damage to you.' }, target: { who: 'you' } }], { src: { def: { name: 'Test Walker' } } });
  check('an emblem goes to the player, not onto the battlefield', g.bf.length === before && (g.emblems || []).length === 1, [g.bf.length - before, (g.emblems || []).length]);
}

console.log('additional costs, spree, speed, mana abilities with extra costs');
{
  const kw = (name, param) => ({ name, param: param == null ? null : String(param) });
  const destroyArt = { op: 'destroy', target: { who: 'any', object: { types: ['artifact'] }, n_targets: 1 }, text: '+ {1} — Destroy target artifact.' };
  const drawOne = { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: '+ {2} — Draw a card.' };
  const raid = card('Test Raid', { mana_cost: '{W}', types: T(['Sorcery']), colors: ['W'], keywords: [kw('Spree')], costs: { additional: [{ kind: 'other', text: 'Spree (Choose one or more additional costs.)' }], alternative: [] },
    abilities: [{ kind: 'static', effects: [{ op: 'modal', modes: { choose: 2, options: [[destroyArt], [drawOne]] } }], text: 'Spree' }] });
  const migrate = card('Test Migration', { mana_cost: '{1}{G}', types: T(['Sorcery']), colors: ['G'], costs: { additional: [{ kind: 'other', text: 'reveal a Dinosaur card from your hand or pay {1}' }], alternative: [] },
    abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Draw a card.' }] });
  const dino = card('Test Dino', { mana_cost: '{5}{G}', types: T(['Creature'], ['Dinosaur']), colors: ['G'], pt: { power: '6', toughness: '6' } });
  const blood = card('Test Blood', { mana_cost: '{1}{B}', types: T(['Sorcery']), colors: ['B'], costs: { additional: [{ kind: 'tap_untapped', n: 1, what: { types: ['creature'], sub: ['Vampire'], controller: 'you', tapped: false }, text: 'tap an untapped Vampire you control' }], alternative: [] },
    abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Draw a card.' }] });
  const vamp = card('Test Vampire', { mana_cost: '{B}', types: T(['Creature'], ['Vampire']), colors: ['B'], pt: { power: '1', toughness: '1' } });
  const kin = card('Test Steam-Kin', { mana_cost: '{1}{R}', types: T(['Creature'], ['Elemental']), colors: ['R'], pt: { power: '1', toughness: '1' }, abilities: [
    { kind: 'mana', cost: { remove_counter: 'three +1/+1 counters' }, effects: [{ op: 'add_mana', mana: '{R}{R}{R}' }], text: 'Remove three +1/+1 counters from this creature: Add {R}{R}{R}.' }] });
  const sentinel = card('Test Sentinel', { mana_cost: '{G}', types: T(['Creature'], ['Elf']), colors: ['G'], pt: { power: '1', toughness: '2' }, abilities: [
    { kind: 'mana', cost: { tap: true, other: 'Tap an untapped creature you control' }, effects: [{ op: 'add_mana', mana: 'one mana of any color' }], text: '{T}, Tap an untapped creature you control: Add one mana of any color.' }] });
  const racer = card('Test Racer', { mana_cost: '{2}{R}', types: T(['Creature'], ['Goblin']), colors: ['R'], pt: { power: '2', toughness: '2' }, keywords: [kw('Start your engines!'), kw('Max speed')], abilities: [
    { kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'R', n: { kind: 'fixed', value: 3 }, condition: { text: 'Max speed' } }], text: 'Max speed — {T}: Add {R}{R}{R}.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([raid, migrate, dino, blood, vamp, kin, sentinel, racer, card('Test Ox', { mana_cost: '{G}', types: T(['Creature'], ['Ox']), pt: { power: '1', toughness: '1' } }),
    card('Test Relic', { mana_cost: '{3}', types: T(['Artifact']) }),
    Object.assign(card('Test Prism', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'one mana of any color' }], text: '{T}: Add one mana of any color.' }] }), { qty: 4 })]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const { Table } = require('../engine2/sim/table');
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  const put = (gg, name, zone) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, zone || 'battlefield'); o.sick = false; gg.flush(); return o; };
  const untapAll = () => { for (const o of g.bf) o.tapped = false; g.dirty(); };
  put(g, 'Test Prism'); put(g, 'Test Prism'); put(g, 'Test Prism');
  put(h, 'Test Relic');
  const r = put(g, 'Test Raid', 'hand');
  const ri = g.castable(r, 'hand');
  check('spree: with {W}+2 spare it buys the mode worth paying for', !!ri && ri.spree && ri.spree.picks.length >= 1 && ri.cost.generic >= 1, ri && ri.spree);
  const mig = put(g, 'Test Migration', 'hand');
  const mi = g.castable(mig, 'hand');
  check('reveal a Dinosaur or pay {1}: with no Dinosaur in hand it costs {1} more', !!mi && mi.cost.generic === 2, mi && mi.cost);
  put(g, 'Test Dino', 'hand');
  const mi2 = g.castable(mig, 'hand');
  check('…and its printed cost with one to reveal', !!mi2 && mi2.cost.generic === 1, mi2 && mi2.cost);
  const bl = put(g, 'Test Blood', 'hand');
  check('tap an untapped Vampire: not castable without one', g.castable(bl, 'hand') === null);
  const v = put(g, 'Test Vampire');
  const bi = g.castable(bl, 'hand');
  check('…castable with one', !!bi);
  if (bi) { g.cast(bl, bi); g.flush(); check('…and the Vampire is tapped to cast it', v.tapped === true); }
  untapAll();
  const k = put(g, 'Test Steam-Kin');
  const before = g.available();
  k.counters = { '+1/+1': 3 }; g.dirty();
  check('remove three +1/+1 counters: {R}{R}{R} counts as mana', g.available() === before + 3, [before, g.available()]);
  const sen = put(g, 'Test Sentinel');
  const ox = put(g, 'Test Ox');
  check('a mana ability that taps another untapped creature is used', g.sources().some(s => s.obj === sen));
  const plan7 = g.planPay(parseCost('{7}'), null);
  g.pay(plan7);
  check('paying with them removes the counters and taps the helper', (k.counters['+1/+1'] || 0) === 0 && (ox.tapped || v.tapped) && sen.tapped && !k.tapped, [JSON.stringify(k.counters), ox.tapped, v.tapped, k.tapped]);
  // Speed: starts at 1, rises once a turn when an opponent loses life on your turn, max 4.
  untapAll();
  const rc = put(g, 'Test Racer');
  check('start your engines! sets speed 1', g.speed === 1);
  t.active = g;
  for (let i = 2; i <= 6; i++) { g.turnKey = 'y' + i; g.damageOpp(g.opps[0], 1, { damage: true, src: rc }); g.damageOpp(g.opps[0], 1, { damage: true, src: rc }); }
  check('speed rises once a turn and stops at 4', g.speed === 4, g.speed);
  g.dirty();
  check('a max speed mana ability works at speed 4', g.sources().some(s => s.obj === rc && s.units.length === 3), g.sources().filter(s => s.obj === rc).map(s => s.units));
}

console.log('mutate, cascade, day and night, inherited abilities');
{
  const kw = (name, param) => ({ name, param: param == null ? null : String(param) });
  const { Table } = require('../engine2/sim/table');
  const draw1 = { kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Draw a card.' };
  const mut = card('Test Mutant', { mana_cost: '{3}{G}', types: T(['Creature'], ['Beast']), colors: ['G'], pt: { power: '5', toughness: '5' }, keywords: [kw('Mutate', '{1}{G}')],
    costs: { additional: [], alternative: [{ name: 'mutate', cost: '{1}{G}', text: 'Mutate {1}{G}' }] },
    abilities: [{ kind: 'triggered', trigger: { event: 'transforms', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Whenever this creature mutates, draw a card.' }] });
  const base = card('Test Pup', { mana_cost: '{G}', types: T(['Creature'], ['Dog']), colors: ['G'], pt: { power: '1', toughness: '1' }, keywords: [kw('Vigilance')] });
  const human = card('Test Farmer', { mana_cost: '{G}', types: T(['Creature'], ['Human']), colors: ['G'], pt: { power: '1', toughness: '1' } });
  const casc = card('Test Cascader', { mana_cost: '{4}{G}', types: T(['Creature'], ['Elemental']), colors: ['G'], pt: { power: '4', toughness: '4' }, keywords: [kw('Cascade')] });
  const cheap = card('Test Cantrip', { mana_cost: '{1}{G}', types: T(['Sorcery']), colors: ['G'], abilities: [draw1] });
  const wolf = { name: 'Test Wolfling', qty: 1, row: {}, ir: { layout: 'transform', roles: [], provides: [], faces: [
    face({ face_name: 'Test Wolfling', mana_cost: '{1}{G}', types: T(['Creature'], ['Human', 'Werewolf']), colors: ['G'], pt: { power: '2', toughness: '2' }, keywords: [kw('Daybound')] }),
    face({ face_name: 'Test Nightwolf', types: T(['Creature'], ['Werewolf']), colors: ['G'], pt: { power: '4', toughness: '4' }, keywords: [kw('Nightbound')] })] } };
  const elfA = card('Test Elf Mystic', { mana_cost: '{1}{G}', types: T(['Creature'], ['Elf']), colors: ['G'], pt: { power: '1', toughness: '1' }, abilities: [
    { kind: 'activated', cost: { mana: '{1}' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: '{1}: Draw a card.' }] });
  const king = card('Test Elf King', { mana_cost: '{2}{G}', types: T(['Creature'], ['Elf']), colors: ['G'], pt: { power: '3', toughness: '3' }, abilities: [
    { kind: 'static', effects: [{ op: 'grant_ability', text: 'Test Elf King has all activated abilities of all Elf cards in your graveyard.' }], text: 'Test Elf King has all activated abilities of all Elf cards in your graveyard.' }] });
  const forest = Object.assign(card('Forest', { types: T(['Land'], ['Forest'], ['Basic']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G' }], text: '{T}: Add {G}.' }] }), { qty: 8 });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([mut, base, human, casc, cheap, wolf, elfA, king, forest]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (gg, name, zone) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, zone || 'battlefield'); o.sick = false; gg.flush(); return o; };
  for (let i = 0; i < 5; i++) put(g, 'Forest');
  const fm = put(g, 'Test Farmer');
  const m = put(g, 'Test Mutant', 'hand');
  check('mutate: no non-Human creature, no mutate cast', g.castable(m, 'mutate') === null);
  const pup = put(g, 'Test Pup');
  const mi = g.castable(m, 'mutate');
  check('mutate: castable for its mutate cost onto a non-Human', !!mi && mi.cost.generic + mi.cost.pips.length === 2, mi && mi.cost);
  const hand0 = g.you.hand.length;
  g.cast(m, mi); t.resolveStack ? t.resolveStack() : null; g.flush();
  while (t.stack && t.stack.length) { const it = t.stack.pop(); it.resolve(); g.flush(); }
  check('mutate: one permanent, the bigger card on top, abilities of both', pup.zone === 'battlefield' && m.zone === 'merged' && g.chars(pup).power === 5 && g.hasKw(pup, 'vigilance'), [m.zone, g.chars(pup).power]);
  check('"whenever this creature mutates" fires', g.you.hand.length === hand0 - 1 + 1, [hand0, g.you.hand.length]);
  g.move(pup, 'graveyard'); g.flush();
  check('when it leaves, both cards go to the graveyard, each its own card again', pup.zone === 'graveyard' && m.zone === 'graveyard' && pup.def.name === 'Test Pup', [pup.zone, m.zone, pup.def.name]);
  check('the Human was never a mutate target', fm.zone === 'battlefield');
  // Cascade: the first nonland card with lesser mana value is cast free; the rest go to the bottom.
  for (const o of g.bf) o.tapped = false; g.dirty();
  const cs = put(g, 'Test Cascader', 'hand');
  const tip = g.you.library.find(x => x.def.name === 'Test Cantrip');
  const lib = g.you.library; lib.splice(lib.indexOf(tip), 1); const fx = lib.find(x => x.def.name === 'Forest'); lib.splice(lib.indexOf(fx), 1); lib.unshift(fx, tip);
  const ci = g.castable(cs, 'hand');
  g.cast(cs, ci); g.flush();
  while (t.stack && t.stack.length) { const it = t.stack.pop(); it.resolve(); g.flush(); }
  check('cascade: exiles past the land, casts the cheaper spell for free', tip.zone === 'graveyard' && fx.zone === 'library' && g.you.library[g.you.library.length - 1] === fx, [tip.zone, fx.zone]);
  // Day and night.
  const w = put(g, 'Test Wolfling');
  check('a daybound permanent makes it day', t.dayNight === 'day');
  g.you.spellsThisTurn = 0; t.dayNightStep(g);
  check('a turn with no spells makes it night, and daybound transforms', t.dayNight === 'night' && w.def.name === 'Test Nightwolf' && g.chars(w).power === 4, [t.dayNight, w.def.name]);
  g.you.spellsThisTurn = 2; t.dayNightStep(g);
  check('two spells in a turn make it day again', t.dayNight === 'day' && w.def.name === 'Test Wolfling');
  // Inherited activated abilities.
  const k = put(g, 'Test Elf King');
  check('no Elf in the graveyard, no borrowed abilities', g.grantedAbilities(k).length === 0);
  put(g, 'Test Elf Mystic', 'graveyard');
  check('an Elf card in the graveyard lends its activated ability', g.grantedAbilities(k).some(r => /draw a card/i.test(r.a.text)));
}

console.log('kicker, offspring, buyback, goad, milled this way');
{
  const { Table } = require('../engine2/sim/table');
  const E = require('../engine2/sim/effects');
  const F = require('../engine2/sim/filter');
  const kick = card('Test Kicked Bolt', { mana_cost: '{U}', types: T(['Instant']), colors: ['U'], keywords: [{ name: 'Kicker', param: '{2}' }], costs: { additional: [{ kind: 'kicker', text: 'Kicker {2}' }], alternative: [] },
    abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, condition: { text: 'if this spell was kicked' } }], text: 'If this spell was kicked, draw a card.' }] });
  const off = card('Test Offspring', { mana_cost: '{1}{U}', types: T(['Creature'], ['Lizard']), colors: ['U'], pt: { power: '3', toughness: '2' }, costs: { additional: [{ kind: 'kicker', text: 'Offspring {1}' }], alternative: [] },
    abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you', condition: { text: 'If you paid the offspring cost' } },
      effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Test Offspring', types: 'Creature — Lizard', pt: '1/1', abilities_text: 'Token copy of this creature.' }, target: { who: 'you' } }], text: 'Offspring {1}' }] });
  const buy = card('Test Buyback', { mana_cost: '{U}', types: T(['Instant']), colors: ['U'], costs: { additional: [{ kind: 'other', text: 'Buyback {3}' }], alternative: [] },
    abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Draw a card.' }] });
  const prism = Object.assign(card('Test Prism', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'one mana of any color' }], text: '{T}: Add one mana of any color.' }] }), { qty: 6 });
  const bird = card('Test Ox', { mana_cost: '{G}', types: T(['Creature'], ['Ox']), pt: { power: '2', toughness: '2' } });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([kick, off, buy, prism, bird]) });
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h, k] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (gg, name, zone) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, zone || 'battlefield'); o.sick = false; gg.flush(); return o; };
  const drain = () => { while (t.stack && t.stack.length) { const it = t.stack.pop(); it.resolve(); g.flush(); } };
  const untap = () => { for (const o of g.bf) o.tapped = false; g.dirty(); };
  put(g, 'Test Prism');
  const kb = put(g, 'Test Kicked Bolt', 'hand');
  check('kicker: with one mana it is cast unkicked', (g.castable(kb, 'hand') || {}).kicks === 0);
  put(g, 'Test Prism'); put(g, 'Test Prism');
  const ki = g.castable(kb, 'hand');
  check('kicker: with three it is kicked', ki && ki.kicks === 1 && ki.cost.generic === 2, ki && ki.cost);
  const hand = g.you.hand.length; g.cast(kb, ki); g.flush(); drain();
  check('"if this spell was kicked" reads the kick', g.you.hand.length === hand - 1 + 1, [hand, g.you.hand.length]);
  untap();
  const os = put(g, 'Test Offspring', 'hand'); g.cast(os, g.castable(os, 'hand')); g.flush(); drain();
  const kids = g.bf.filter(o => o.isToken && o.def.name === 'Test Offspring');
  check('offspring paid: a 1/1 token copy', kids.length === 1 && g.chars(kids[0]).power === 1, kids.map(o => g.chars(o).power));
  untap(); put(g, 'Test Prism');
  const bb = put(g, 'Test Buyback', 'hand'); const bi = g.castable(bb, 'hand');
  check('buyback paid when the mana allows', bi && bi.buyback === true && bi.cost.generic === 3, bi && bi.cost);
  g.cast(bb, bi); g.flush(); drain();
  check('…and the spell returns to hand', bb.zone === 'hand', bb.zone);
  // Goad: h's creature must attack, and not the player who goaded it.
  const ox = put(h, 'Test Ox');
  h.goad(ox, g, true);
  t.active = h;
  const atk = h.forceGoaded([]);
  check('goad: the goaded creature is made to attack', atk.includes(ox));
  check('…a player other than the goader', h.attackPlan.get(ox) && h.attackPlan.get(ox).game === k, h.attackPlan.get(ox) && h.attackPlan.get(ox).game.name);
  // Milled this way.
  const mk = n => ({ def: { types: new Set(n), colors: [], isLand: n.includes('land') } });
  const c1 = F.condition(g, { text: 'If two cards that share all their card types were milled this way' }, { milled: [mk(['creature']), mk(['instant']), mk(['creature'])] });
  const c2 = F.condition(g, { text: 'If two cards that share all their card types were milled this way' }, { milled: [mk(['creature']), mk(['artifact', 'creature'])] });
  check('"two cards that share all their card types were milled this way"', c1 === true && c2 === false, [c1, c2]);
}

console.log('face-down permanents: morph, megamorph, disguise, manifest, cloak');
{
  const kw = (name, param) => ({ name, param: param == null ? null : String(param) });
  const { Table } = require('../engine2/sim/table');
  const drawOnUp = { kind: 'triggered', trigger: { event: 'transforms', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'When this creature is turned face up, draw a card.' };
  const morph = card('Test Morpher', { mana_cost: '{5}{G}', types: T(['Creature'], ['Beast']), colors: ['G'], pt: { power: '5', toughness: '5' }, keywords: [kw('Morph', '{2}{G}')], abilities: [drawOnUp] });
  const mega = card('Test Megamorpher', { mana_cost: '{1}{G}', types: T(['Creature'], ['Elf']), colors: ['G'], pt: { power: '2', toughness: '1' }, keywords: [kw('Megamorph', '{G}')] });
  const hydra = card('Test Hooded', { mana_cost: '{X}{G}{G}', types: T(['Creature'], ['Hydra']), colors: ['G'], pt: { power: '0', toughness: '0' }, keywords: [kw('Morph', '{3}')],
    abilities: [{ kind: 'replacement', replaces: { event: 'transforms' }, effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 5 }, target: { who: 'you', object: { or_self: true } } }], text: 'As this creature is turned face up, put five +1/+1 counters on it.' }] });
  const watcher = card('Test Mastery', { mana_cost: '{1}{W}', types: T(['Enchantment']), colors: ['W'], abilities: [
    { kind: 'triggered', trigger: { event: 'transforms', subject: { types: ['permanent'], controller: 'you' }, controller_scope: 'you' }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 3 }, target: { who: 'you' } }], text: 'Whenever a permanent you control is turned face up, you gain 3 life.' },
    { kind: 'activated', cost: { mana: '{1}' }, effects: [{ op: 'play_from_zone', zone_from: 'library', zone_to: 'battlefield', target: { who: 'you' }, text: 'Manifest the top card of your library.' }], text: '{1}: Manifest the top card of your library.' }] });
  const flipper = card('Test Kaust', { mana_cost: '{G}', types: T(['Creature'], ['Dryad']), colors: ['G'], pt: { power: '1', toughness: '1' }, abilities: [
    { kind: 'activated', cost: { tap: true }, effects: [{ op: 'transform_flip', target: { who: 'you', object: { controller: 'you', types: ['creature'], text: 'face-down attacking creature' }, n_targets: 1 } }], text: '{T}: Turn target face-down attacking creature you control face up.' }] });
  const rock = card('Test Rock', { mana_cost: '{3}', types: T(['Artifact']) });
  const forest = Object.assign(card('Forest', { types: T(['Land'], ['Forest'], ['Basic']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G' }], text: '{T}: Add {G}.' }] }), { qty: 10 });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([Object.assign(morph, { qty: 2 }), Object.assign(mega, { qty: 3 }), hydra, watcher, flipper, rock, forest]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (name, zone) => { const o = g.you.library.find(x => x.def.name === name); g.move(o, zone || 'battlefield'); o.sick = false; g.flush(); return o; };
  const drain = () => { while (t.stack && t.stack.length) { const it = t.stack.pop(); it.resolve(); g.flush(); } };
  const untap = () => { for (const o of g.bf) o.tapped = false; g.dirty(); };
  for (let i = 0; i < 6; i++) put('Forest');
  const m = put('Test Morpher', 'hand');
  const fi = g.castable(m, 'facedown');
  check('morph: castable face down for {3}', !!fi && fi.cost.generic === 3 && fi.cost.pips.length === 0, fi && fi.cost);
  g.cast(m, fi); g.flush(); drain();
  check('…it is a nameless colourless 2/2 with no abilities', m.zone === 'battlefield' && m.def.faceDown && g.chars(m).power === 2 && g.chars(m).toughness === 2 && !m.def.colors.length && !m.def.triggers.length, [m.zone, m.def.name, g.chars(m).power]);
  const mi = put('Test Mastery');
  const life = g.you.life, hand = g.you.hand.length;
  const up = g.faceUpOptions().find(o => o.obj === m);
  check('morph: turning it up costs its morph cost', !!up && up.cost.generic === 2 && up.cost.pips.join() === 'G', up && up.cost);
  g.cast(m, { mode: 'faceup', opt: up }); drain();
  check('…it is the real card again, with its own size', !m.faceDown && m.def.name === 'Test Morpher' && g.chars(m).power === 5, [m.def.name, g.chars(m).power]);
  check('"when this creature is turned face up" fires (draw), and so does "whenever a permanent you control is turned face up"', g.you.hand.length === hand + 1 && g.you.life === life + 3, [hand, g.you.hand.length, life, g.you.life]);
  untap();
  const mg = put('Test Megamorpher', 'hand'); g.cast(mg, g.castable(mg, 'facedown')); g.flush(); drain();
  const hy = put('Test Hooded', 'hand'); g.cast(hy, g.castable(hy, 'facedown')); g.flush(); drain();
  untap();
  g.turnFaceUp(mg, 'megamorph'); g.turnFaceUp(hy, 'morph'); drain();
  check('megamorph: a +1/+1 counter as it turns up', g.chars(mg).power === 3 && (mg.counters || {})['+1/+1'] === 1, g.chars(mg));
  check('"as this creature is turned face up, put five +1/+1 counters on it"', g.chars(hy).power === 5, g.chars(hy));
  // A face-down permanent leaving the battlefield is the real card again.
  const m2 = put('Test Megamorpher');
  g.putFaceDown(m2, 'manifest'); g.move(m2, 'graveyard'); g.flush();
  check('a face-down permanent goes to the graveyard as itself', m2.zone === 'graveyard' && m2.def.name === 'Test Megamorpher' && !m2.faceDown);
  // Manifest: the top card, face down; a creature card can be turned up for its mana cost, anything else cannot.
  const lib = g.you.library, rk = lib.find(x => x.def.name === 'Test Rock'); lib.splice(lib.indexOf(rk), 1); lib.unshift(rk);
  const mrec = mi.def.activated[0];
  g.activate(mi, mrec, g.activatable(mi, mrec)); drain();
  check('manifest: the top card enters face down as a 2/2', rk.zone === 'battlefield' && rk.faceDown && g.isCreature(rk), [rk.zone, !!rk.faceDown]);
  check('…a manifested noncreature card cannot be turned face up', g.faceUpCost(rk) === null);
  const m3 = put('Test Megamorpher', 'library'); lib.splice(lib.indexOf(m3), 1); lib.unshift(m3);
  untap(); g.activate(mi, mrec, g.activatable(mi, mrec)); drain();
  const u3 = g.faceUpCost(m3);
  check('…a manifested creature card with megamorph turns up for its megamorph cost', !!u3 && u3.kind === 'megamorph', u3);
  // Kaust: a free flip of a face-down attacker.
  const k = put('Test Kaust');
  const fd = put('Test Morpher'); g.putFaceDown(fd, 'morph'); fd.attacking = true;
  g.activate(k, k.def.activated[0], g.activatable(k, k.def.activated[0])); drain();
  check('"turn target face-down attacking creature you control face up" (Kaust)', !fd.faceDown && fd.def.name === 'Test Morpher' && fd.turnedUpKey === g.turnKey);
  check('"that was turned face up this turn" reads it', F.matches(g, { types: ['creature'], text: 'that was turned face up this turn' }, fd, k) && !F.matches(g, { types: ['creature'], text: 'that was turned face up this turn' }, k, k));
}

console.log('enchant player: curses and Paradox Haze');
{
  const kw = (name, param) => ({ name, param: param == null ? null : String(param) });
  const { Table } = require('../engine2/sim/table');
  const gold = { name: 'Gold', types: 'Artifact', abilities_text: 'Sacrifice this token: Add one mana of any color.', predefined: true };
  const opul = card('Test Opulence', { mana_cost: '{R}', types: T(['Enchantment'], ['Aura', 'Curse']), colors: ['R'], keywords: [kw('Enchant', 'player')], abilities: [
    { kind: 'static', effects: [{ op: 'attach', target: { who: 'any' }, text: 'Enchant player' }], text: 'Enchant player' },
    { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'any' }, effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, target: { who: 'any' }, token: gold, text: 'create a Gold token' }], text: 'Whenever enchanted player is attacked, create a Gold token.' },
    { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'opponent' }, effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, target: { who: 'any' }, token: gold, text: 'does the same' }], text: 'Each opponent attacking that player does the same.' }] });
  const fool = card('Test Fool', { mana_cost: '{4}{B}{B}', types: T(['Enchantment'], ['Aura', 'Curse']), colors: ['B'], keywords: [kw('Enchant', 'player')], abilities: [
    { kind: 'triggered', trigger: { event: 'draw', subject: { text: 'enchanted player' }, controller_scope: 'any' }, effects: [{ op: 'drain', n: { kind: 'fixed', value: 2 }, target: { who: 'target_player', object: { text: 'enchanted player' } } }], text: 'Whenever enchanted player draws a card, they lose 2 life and you gain 2 life.' }] });
  const haze = card('Test Haze', { mana_cost: '{2}{U}', types: T(['Enchantment'], ['Aura']), colors: ['U'], keywords: [kw('Enchant', 'player')], abilities: [
    { kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'any', condition: { text: "enchanted player's first upkeep each turn" }, once_each_turn: true }, effects: [{ op: 'skip_step', target: { who: 'target_player' }, text: 'that player gets an additional upkeep step after this step.' }], text: "At the beginning of enchanted player's first upkeep each turn, that player gets an additional upkeep step after this step." }] });
  const ping = card('Test Upkeeper', { mana_cost: '{1}', types: T(['Artifact']), abilities: [
    { kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'you' }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'At the beginning of your upkeep, you gain 1 life.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([opul, fool, haze, ping]) });
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h, k] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const drain = () => { while (t.stack && t.stack.length) { const it = t.stack.pop(); it.resolve(); g.flush(); } };
  const resolveAura = (gg, name, who) => { const o = gg.you.library.find(x => x.def.name === name); gg.pilot.choosePlayerForAura = () => who; gg.move(o, 'stack'); gg._resolveSpell(o, { mode: 'hand' }, { src: o }); gg.flush(); drain(); return o; };
  const op = resolveAura(g, 'Test Opulence', h);
  check('a curse enchants the chosen player', op.zone === 'battlefield' && op.enchantsPlayer === h);
  const golds = x => x.bf.filter(o => o.def.name === 'Gold').length;
  g.emit('player_attacked', { opp: g.opps.find(p => p.game === h), controller: 'you' }); g.flush(); drain();
  check('"whenever enchanted player is attacked": the curse\'s controller attacking them gets a Gold', golds(g) === 1 && golds(k) === 0, [golds(g), golds(k)]);
  t.active = k;
  k.emit('player_attacked', { opp: k.opps.find(p => p.game === h), controller: 'you' }); k.flush(); g.flush(); drain();
  check('…an opponent attacking that player: both get a Gold', golds(g) === 2 && golds(k) === 1, [golds(g), golds(k)]);
  k.emit('player_attacked', { opp: k.opps.find(p => p.game === g), controller: 'you' }); k.flush(); g.flush(); drain();
  check('…attacking someone else does nothing', golds(g) === 2 && golds(k) === 1, [golds(g), golds(k)]);
  t.active = g;
  resolveAura(g, 'Test Fool', k);
  const lk = k.you.life, lg = g.you.life;
  h.draw(1); h.flush(); g.flush(); drain();
  check('"whenever enchanted player draws": another player drawing does nothing', k.you.life === lk && g.you.life === lg);
  k.draw(1); k.flush(); g.flush(); drain();
  check('…the enchanted player drawing: they lose 2, you gain 2', k.you.life === lk - 2 && g.you.life === lg + 2, [k.you.life, g.you.life]);
  resolveAura(g, 'Test Haze', g);
  const pu = g.you.library.find(x => x.def.name === 'Test Upkeeper'); g.move(pu, 'battlefield'); g.flush();
  const l0 = g.you.life;
  g.turnSeq = 2; g.turnKey = 'y2'; g.emit('upkeep'); g.flush(); drain(); g.flush(); drain();
  check('Paradox Haze on yourself: an additional upkeep, so upkeep triggers twice', g.you.life === l0 + 2, [l0, g.you.life]);
  t.eliminate(k, 'test');
  g.sba();
  check('a curse on a player who leaves the game goes to the graveyard', g.you.graveyard.some(o => o.def.name === 'Test Fool'));
}

console.log('Ashaya: nontoken creatures are Forest lands');
{
  const ash = card('Test Ashaya', { mana_cost: '{3}{G}{G}', types: T(['Creature'], ['Elemental']), colors: ['G'], pt: { power: '*', toughness: '*' }, abilities: [
    { kind: 'static', applies_to: { or_self: true }, effects: [{ op: 'set_pt', n: { kind: 'count', of: { types: ['land'], controller: 'you' } }, text: "Ashaya's power and toughness are each equal to the number of lands you control." }], text: "Ashaya's power and toughness are each equal to the number of lands you control." },
    { kind: 'static', applies_to: { types: ['creature'], controller: 'you', token: false }, effects: [{ op: 'grant_ability', text: 'Nontoken creatures you control are Forest lands in addition to their other types.' }], text: 'Nontoken creatures you control are Forest lands in addition to their other types.' }] });
  const bear = card('Test Bear', { mana_cost: '{1}{G}', types: T(['Creature'], ['Bear']), colors: ['G'], pt: { power: '2', toughness: '2' } });
  const lf = card('Test Landfall', { mana_cost: '{1}', types: T(['Artifact']), abilities: [
    { kind: 'triggered', trigger: { event: 'landfall', controller_scope: 'you' }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Whenever a land you control enters, you gain 1 life.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([ash, bear, lf]) });
  const { g, put: put0 } = table(deck);
  const put = (name, ready) => put0(name, 'battlefield', ready);
  put('Test Landfall');
  const lands0 = g.landCount();
  const a = put('Test Ashaya');
  check('Ashaya counts itself as a land', g.landCount() === lands0 + 1 && g.chars(a).power === lands0 + 1, [lands0, g.landCount(), g.chars(a).power]);
  const l0 = g.you.life;
  const b = put('Test Bear', false);
  check('a nontoken creature entering is a land entering (landfall)', g.you.life === l0 + 1, [l0, g.you.life]);
  const src = id => g.sources().find(s => s.id === id);
  check('a summoning-sick creature-land cannot tap for mana', !src(b.id));
  b.sick = false; g.dirty();
  const sb = src(b.id);
  check('…once it is not sick it taps for G', !!sb && JSON.stringify(sb.options || sb.units).includes('"G"'), sb && JSON.stringify(sb.options || sb.units));
}

console.log('combat damage prevention: Fog Bank, Dolmen Gate, fogs, protection');
{
  const { Table } = require('../engine2/sim/table');
  const run = require('../engine2/sim/effects').run;
  const cr = (name, p, t, sub, extra) => card(name, Object.assign({ mana_cost: '{1}', types: T(['Creature'], sub || ['Bear']), colors: ['G'], pt: { power: String(p), toughness: String(t) } }, extra || {}));
  const bank = cr('Test Fog Bank', 0, 2, ['Wall'], { abilities: [{ kind: 'replacement', replaces: { event: 'combat_damage', scope: { or_self: true } }, effects: [{ op: 'restriction', text: 'Prevent all combat damage that would be dealt to and dealt by this creature.' }], text: 'Prevent all combat damage that would be dealt to and dealt by this creature.' }] });
  const ox = cr('Test Ox', 3, 3), wolf = cr('Test Wolf', 3, 3, ['Wolf']);
  const knight = cr('Test White Knight', 2, 2, ['Knight'], { colors: ['W'], keywords: [{ name: 'Protection', param: 'from green' }] });
  knight.row = { oracle_text: 'Protection from green' };
  const gate = card('Test Gate', { mana_cost: '{2}', types: T(['Artifact']), abilities: [{ kind: 'replacement', replaces: { event: 'deal_combat_damage', scope: { controller: 'you', types: ['creature'] } }, effects: [{ op: 'damage', n: { kind: 'fixed', value: 0 } }], text: 'Prevent all combat damage that would be dealt to attacking creatures you control.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([bank, ox, wolf, knight, gate].map(c => Object.assign(c, { qty: 2 }))) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (gg, name) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, 'battlefield'); o.sick = false; gg.flush(); return o; };
  const a = put(g, 'Test Ox'); a.attacking = true;
  const fb = put(h, 'Test Fog Bank');
  let r = t.duel(g, a, { dg: h, blockers: [fb] }, false);
  check('Fog Bank blocks a 3/3: neither dies', !r.attDies && !r.killed.length, [r.attDies, r.killed.map(x => x.def.name), r.through]);
  const w = put(h, 'Test White Knight');
  r = t.duel(g, a, { dg: h, blockers: [w] }, false);
  check('protection from green: the green attacker deals it no damage', !r.killed.includes(w), [r.attDies, r.killed.map(x => x.def.name), r.through]);
  const ox2 = put(h, 'Test Ox');
  r = t.duel(g, a, { dg: h, blockers: [ox2] }, false);
  check('without prevention two 3/3s trade', r.attDies && r.killed.includes(ox2), [r.attDies, r.killed.map(x => x.def.name), r.through]);
  put(g, 'Test Gate');
  r = t.duel(g, a, { dg: h, blockers: [ox2] }, false);
  check('Dolmen Gate: the attacker survives, the blocker still dies', !r.attDies && r.killed.includes(ox2), [r.attDies, r.killed.map(x => x.def.name), r.through]);
  check('no fog yet: an unblocked attacker\'s damage is not prevented', !t.prevents(g, a, h, null));
  run(h, [{ op: 'restriction', text: 'Prevent all combat damage that would be dealt this turn by creatures other than Werewolves and Wolves.' }], { src: fb, spell: true });
  const wf = put(g, 'Test Wolf');
  check('Moonmist: a non-Wolf\'s combat damage is prevented this turn', t.prevents(g, a, h, null));
  check('…a Wolf\'s is not', !t.prevents(g, wf, h, null));
  t.active = h;
  check('…and the fog ends with the turn', !t.prevents(g, a, h, null));
  t.active = g;
  const hp = g.opps.find(p => p.game === h);
  const half = put(h, 'Test Gate'); half.def = Object.assign({}, half.def, { rdPrev: [require('../engine2/sim/read/prevent_damage').readLine('If a source would deal damage to you or a permanent you control, prevent half that damage, rounded up.', null)] });
  const l0 = h.you.life; g.damageOpp(hp, 5, { damage: true, src: a });
  check('Gisela: half of 5 damage, rounded up, is prevented', h.you.life === l0 - 2, [l0, h.you.life]);
  const l1 = h.you.life; g.damageOpp(hp, 3, null);
  check('…loss of life is not damage', h.you.life === l1 - 3, [l1, h.you.life]);
  const skin = put(g, 'Test Gate'); skin.def = Object.assign({}, skin.def, { rdPrev: [require('../engine2/sim/read/prevent_damage').readLine('If a source you control would deal damage to an opponent, prevent that damage and each opponent mills that many cards.', null)] });
  const l2 = h.you.life, lib = h.you.library.length; g.damageOpp(hp, 4, { damage: true, src: a });
  check('The Mindskinner: no damage, the opponent mills (half of 4 after Gisela) instead', h.you.life === l2 && h.you.library.length === lib - 2, [l2, h.you.life, lib, h.you.library.length]);
}

console.log('choose a color: Flickering Ward, Heraldic Banner');
{
  const { Table } = require('../engine2/sim/table');
  const ox = card('Test Ox', { mana_cost: '{2}{G}', types: T(['Creature'], ['Ox']), colors: ['G'], pt: { power: '3', toughness: '3' } }, { qty: 3 });
  const wall = card('Test Wall', { mana_cost: '{W}', types: T(['Creature'], ['Wall']), colors: ['W'], pt: { power: '0', toughness: '2' } }, { qty: 2 });
  const ward = card('Test Ward', { mana_cost: '{W}', types: T(['Enchantment'], ['Aura']), colors: ['W'], keywords: [{ name: 'Enchant', param: 'creature' }] }, { row: { oracle_text: "Enchant creature\nAs this Aura enters, choose a color.\nEnchanted creature has protection from the chosen color. This effect doesn't remove this Aura." } });
  const banner = card('Test Banner', { mana_cost: '{3}', types: T(['Artifact']), abilities: [{ kind: 'static', applies_to: { types: ['creature'], controller: 'you', text: 'of the chosen color' }, effects: [{ op: 'pump', p: 1, t: 0 }], text: 'Creatures you control of the chosen color get +1/+0.' }] }, { row: { oracle_text: 'As this artifact enters, choose a color.\nCreatures you control of the chosen color get +1/+0.' } });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([ox, wall, ward, banner]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (gg, name) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, 'battlefield'); o.sick = false; gg.flush(); return o; };
  const a = put(g, 'Test Ox'); put(g, 'Test Ox'); a.attacking = true;
  const w = put(h, 'Test Wall');
  const wd = h.you.library.find(x => x.def.name === 'Test Ward'); h.move(wd, 'battlefield', { attachTo: w }); h.flush();
  check('Flickering Ward chooses the colour the other players\' permanents are', wd.chosenColor === 'G', wd.chosenColor);
  const r = t.duel(g, a, { dg: h, blockers: [w] }, false);
  check('…so the green attacker deals the warded creature no damage', !r.killed.includes(w), [r.attDies, r.killed.map(x => x.def.name)]);
  const b = put(g, 'Test Banner');
  check('Heraldic Banner chooses the deck\'s own main colour', b.chosenColor === 'G', b.chosenColor);
}

console.log('venture into the dungeon, the initiative');
{
  const { Table } = require('../engine2/sim/table');
  const E = require('../engine2/sim/effects'), Fm = require('../engine2/sim/filter');
  const map = card('Test Map', { mana_cost: '{3}', types: T(['Artifact']), abilities: [{ kind: 'activated', cost: { mana: '{3}', tap: true }, effects: [{ op: 'modal', modes: { choose: 1, options: [] }, text: 'Venture into the dungeon.' }], text: '{3}, {T}: Venture into the dungeon.' }] });
  const hama = card('Test Hama', { mana_cost: '{2}{W}', types: T(['Creature'], ['Human']), colors: ['W'], pt: { power: '2', toughness: '3' } }, { row: { oracle_text: 'Room abilities of dungeons you own trigger an additional time.' } });
  const ox = card('Test Ox', { mana_cost: '{2}{G}', types: T(['Creature'], ['Ox']), colors: ['G'], pt: { power: '3', toughness: '3' } });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([map, hama, ox]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (gg, name) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, 'battlefield'); o.sick = false; gg.flush(); return o; };
  const m = put(g, 'Test Map');
  // P26f: the real dungeon cards (engine2/sim/dungeons.js); room abilities go on the stack; the AI's choices set here
  g.pilot.chooseDungeon = (gg, names) => names.indexOf('Lost Mine of Phandelver'); g.pilot.chooseRoom = (gg, rooms) => Math.max(0, rooms.findIndex(r => r.name === 'Mine Tunnels' || r.name === 'Dark Pool'));
  const ven = () => { E.run(g, m.def.activated[0].a.effects, { src: m, activated: true }); for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } };
  ven();
  check('venture: into Lost Mine of Phandelver, its topmost room', g.dungeon && g.dungeon.name === 'Lost Mine of Phandelver' && g.dungeon.room === 0, g.dungeon && [g.dungeon.name, g.dungeon.room]);
  check('"if you\'ve completed a dungeon": not yet', Fm.condition(g, { text: "If you've completed a dungeon" }, { src: m }) === false);
  const lh = h.you.life, lg = g.you.life;
  ven(); put(g, 'Test Hama'); ven();
  check('Hama Pashar: the Dark Pool room triggers twice (each opponent loses 2, you gain 2)', h.you.life === lh - 2 && g.you.life === lg + 2, [lh, h.you.life, lg, g.you.life]);
  const hand = g.you.hand.length; ven();
  check('the last room draws (twice) and completes the dungeon', g.you.hand.length === hand + 2 && !g.dungeon && g.dungeonsDone === 1, [hand, g.you.hand.length, g.dungeonsDone]);
  check('…"if you\'ve completed a dungeon" now holds', Fm.condition(g, { text: "If you've completed a dungeon" }, { src: m }) === true);
  E.run(h, [{ op: 'grant_ability', target: { who: 'you' }, text: 'you take the initiative' }], { src: h.you.command[0], trigger: true });
  check('taking the initiative ventures into Undercity', t.initiative === h && h.dungeon && h.dungeon.name === 'Undercity' && h.dungeon.room === 0, h.dungeon && [h.dungeon.name, h.dungeon.room]);
  const a = put(g, 'Test Ox');
  g.damageOpp(g.opps.find(p => p.game === h), 3, { combat: true, damage: true, src: a });
  check('combat damage to the player with the initiative takes it', t.initiative === g && !!g.dungeon, [t.initiative && t.initiative.name]);
}

console.log('foretell, eternalize, embalm');
{
  const kw = (name, param) => ({ name, param: param == null ? null : String(param) });
  const sorc = card('Test Tales', { mana_cost: '{4}{U}', types: T(['Sorcery']), colors: ['U'], keywords: [kw('Foretell', '{1}{U}')], costs: { additional: [], alternative: [{ name: 'foretell', cost: '{1}{U}', text: 'Foretell {1}{U}', zone_cast_from: 'exile' }] }, abilities: [{ kind: 'spell', effects: [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'Draw two cards.' }] });
  const ranar = card('Test Ranar', { mana_cost: '{2}{W}{U}', types: T(['Creature'], ['Spirit']), colors: ['W', 'U'], pt: { power: '2', toughness: '3' } }, { row: { oracle_text: 'The first card you foretell each turn costs {0} to foretell.' } });
  const champ = card('Test Champion', { mana_cost: '{2}{U}', types: T(['Creature'], ['Snake']), colors: ['U'], pt: { power: '2', toughness: '1' }, keywords: [kw('Eternalize', '{5}')] });
  const angel = card('Test Angel', { mana_cost: '{3}{W}', types: T(['Creature'], ['Angel']), colors: ['W'], pt: { power: '3', toughness: '4' }, keywords: [kw('Embalm', '{2}')] });
  const { g, put, lands } = table(Object.assign({}, synth, { cards: synth.cards.concat([sorc, ranar, champ, angel, card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']), abilities: [] }, { qty: 12 })]) }));
  lands(8); put('Island'); put('Island');
  const tl = put('Test Tales', 'hand');
  let info = g.castable(tl, 'foretell_exile');
  check('foretell costs {2} from hand', info && info.cost.generic === 2, info && info.cost);
  put('Test Ranar');
  info = g.castable(tl, 'foretell_exile');
  check('…{0} for the first each turn with Ranar', info && info.cost.generic === 0, info && info.cost);
  g.cast(tl, info);
  check('a foretold card is exiled face down', tl.zone === 'exile' && tl.foretold === g.turnKey);
  check('…and cannot be cast the turn it was foretold', !g.castable(tl, 'foretell'));
  g.turnKey = 'y2';
  const fi = g.castable(tl, 'foretell');
  check('…on a later turn it is cast from exile for its foretell cost', fi && fi.cost.generic + fi.cost.pips.length === 2, fi && fi.cost);
  for (const o of g.bf) o.tapped = false; g.dirty();
  const c = put('Test Champion', 'graveyard'), an = put('Test Angel', 'graveyard');
  const ko = g.graveyardKeywordOptions();
  check('eternalize and embalm are offered from the graveyard', ko.some(o => o.obj === c && o.kind === 'eternalize') && ko.some(o => o.obj === an && o.kind === 'embalm'));
  g.useGraveyardKeyword(ko.find(o => o.kind === 'eternalize'));
  const z = g.bf.find(o => o.isToken && o.def.name === 'Test Champion');
  check('eternalize: a 4/4 black Zombie token copy, the card exiled', z && g.chars(z).power === 4 && z.def.colors[0] === 'B' && z.def.subLc.includes('zombie') && c.zone === 'exile', z && [g.chars(z).power, z.def.colors]);
  g.useGraveyardKeyword(g.graveyardKeywordOptions().find(o => o.kind === 'embalm'));
  const za = g.bf.find(o => o.isToken && o.def.name === 'Test Angel');
  check('embalm: a white Zombie copy with the card\'s own size', za && g.chars(za).power === 3 && za.def.colors[0] === 'W' && za.def.subLc.includes('zombie'), za && [g.chars(za).power, za.def.colors]);
}

console.log('the Ring tempts you');
{
  const { Table } = require('../engine2/sim/table');
  const E = require('../engine2/sim/effects');
  const hob = card('Test Hobbit', { mana_cost: '{G}', types: T(['Creature'], ['Halfling']), colors: ['G'], pt: { power: '1', toughness: '1' } }, { qty: 2 });
  const big = card('Test Giant', { mana_cost: '{4}', types: T(['Creature'], ['Giant']), colors: ['G'], pt: { power: '5', toughness: '5' } }, { qty: 2 });
  const watcher = card('Test Watcher', { mana_cost: '{2}', types: T(['Creature'], ['Wraith']), colors: ['B'], pt: { power: '1', toughness: '1' }, abilities: [{ kind: 'triggered', trigger: { event: 'other', controller_scope: 'you' }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'Whenever the Ring tempts you, you gain 2 life.' }] });
  const keeper = card('Test Keeper', { mana_cost: '{4}', types: T(['Creature'], ['Avatar'], ['Legendary']), colors: ['B'], pt: { power: '5', toughness: '5' }, abilities: [{ kind: 'static', effects: [], text: 'Test Keeper has menace as long as Test Keeper is your Ring-bearer.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([hob, big, watcher, keeper]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (gg, name) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, 'battlefield'); o.sick = false; gg.flush(); return o; };
  const hb = put(g, 'Test Hobbit'); put(g, 'Test Watcher');
  const l0 = g.you.life;
  E.run(g, [{ op: 'grant_ability', target: { who: 'you' }, text: 'The Ring tempts you.' }], { src: hb, spell: true }); g.flush();
  check('the Ring tempts you: level 1 and a Ring-bearer chosen', g.ringLevel === 1 && !!g.ringBearer, [g.ringLevel, g.ringBearer && g.ringBearer.def.name]);
  check('"whenever the Ring tempts you" triggers', g.you.life === l0 + 2, [l0, g.you.life]);
  g.ringBearer = hb;
  const gi = put(h, 'Test Giant');
  check('level 1: the Ring-bearer can\'t be blocked by a creature with greater power', !t.canBlock(h, gi, g, hb));
  for (let i = 0; i < 4; i++) E.run(g, [{ op: 'grant_ability', target: { who: 'you' }, text: 'the Ring tempts you' }], { src: hb, spell: true });
  check('the Ring stops at level 4', g.ringLevel === 4, g.ringLevel);
  // The Ring-bearer is the creature the Ring helps: the small one the big blocker cannot block, not our own biggest.
  const mine = put(g, 'Test Giant');
  check('Ring-bearer: the small creature that slips past their big blocker, not our 5/5', g.pilot.chooseRingBearer(g, [mine, hb]) === hb, g.pilot.chooseRingBearer(g, [mine, hb]).def.name);
  // A creature whose text rewards being the Ring-bearer carries the Ring when it is out.
  const kp = put(g, 'Test Keeper');
  check('Ring-bearer: the creature that says "is your Ring-bearer", ahead of the rest', g.pilot.chooseRingBearer(g, [hb, mine, kp]) === kp, g.pilot.chooseRingBearer(g, [hb, mine, kp]).def.name);
}

console.log('myriad equipment picks its host');
{
  const { Table } = require('../engine2/sim/table');
  const blade = card('Test Blade', { mana_cost: '{2}', types: T(['Artifact'], ['Equipment']), abilities: [{ kind: 'static', effects: [{ op: 'grant_keyword', keyword: 'Myriad', target: { who: 'any', object: { types: ['creature'], text: 'equipped creature' } } }], text: 'Equipped creature has myriad.' }] });
  const lord = card('Test Lord', { mana_cost: '{5}', types: T(['Creature'], ['Avatar'], ['Legendary']), colors: ['B'], pt: { power: '7', toughness: '6' } });
  const rider = card('Test Rider', { mana_cost: '{2}', types: T(['Creature'], ['Wraith']), colors: ['B'], pt: { power: '1', toughness: '2' }, abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'When this creature enters, draw a card.' }] });
  const blaze = card('Test Blaze', { mana_cost: '{X}{R}', types: T(['Enchantment']), colors: ['R'], abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'damage', n: { kind: 'x' }, target: { who: 'any', object: { types: ['creature'], all: true } } }], text: 'When this enchantment enters, it deals X damage to each creature.' }] });
  const purge = card('Test Purge', { mana_cost: '{X}{R}', types: T(['Sorcery']), colors: ['R'], abilities: [{ kind: 'static', effects: [{ op: 'choose', choice: 'color', target: { who: 'you' } }, { op: 'damage', n: { kind: 'x' }, target: { who: 'any', object: { types: ['creature'], all: true, text: 'of the chosen color' } } }], text: 'Choose a color. Test Purge deals X damage to each creature of the chosen color.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([blade, lord, rider, blaze, purge]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const g = t.games[0];
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = name => { const o = g.you.library.find(x => x.def.name === name); g.move(o, 'battlefield'); o.sick = false; g.flush(); return o; };
  const b = put('Test Blade'), l = put('Test Lord'), r = put('Test Rider');
  const pick = g.pilot.chooseCreatures(g, [l, r], 1, 'attach', { src: b })[0];
  check('myriad goes on the nonlegendary creature with an enters-trigger, not the 7/6 legend', pick === r, pick && pick.def.name);
  // "Deals X damage to each creature": X is sized to what it kills on each side, and the card waits when it only hurts us.
  const h = t.games[1], bz = g.you.library.find(x => x.def.name === 'Test Blaze');
  const theirs = h.you.library.find(x => x.def.name === 'Test Rider'); h.move(theirs, 'battlefield'); h.flush();
  check('X sweeper that would kill our small creature for theirs: not cast (X = 0)', g.pilot.chooseCastX(g, bz, 6) === 0, g.pilot.chooseCastX(g, bz, 6));
  g.move(r, 'graveyard'); g.flush();
  check('…with our 7/6 alone against their 1/2: X = 2, not all six', g.pilot.chooseCastX(g, bz, 6) === 2, g.pilot.chooseCastX(g, bz, 6));
  // Sudden Demise ("X damage to each creature of the chosen color"): what it hits is chosen as it resolves, so X is not sized.
  const pg = g.you.library.find(x => x.def.name === 'Test Purge');
  check('…an X sweep over "the chosen color" is left alone: all of X', g.pilot.chooseCastX(g, pg, 6) === 6, g.pilot.chooseCastX(g, pg, 6));
}

console.log('prowl');
{
  const rap = card('Test Raptor', { mana_cost: '{2}{R}', types: T(['Creature'], ['Dinosaur']), colors: ['R'], pt: { power: '3', toughness: '2' } }, { row: { oracle_text: 'Dinosaur spells you cast have prowl {2}{R}.' } });
  const rex = card('Test Rex', { mana_cost: '{5}{R}{R}', types: T(['Creature'], ['Dinosaur']), colors: ['R'], pt: { power: '7', toughness: '7' } });
  const elf = card('Test Elf', { mana_cost: '{3}{R}', types: T(['Creature'], ['Elf']), colors: ['R'], pt: { power: '2', toughness: '2' } });
  const { g, put, lands } = table(Object.assign({}, synth, { cards: synth.cards.concat([rap, rex, elf, card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']), abilities: [] }, { qty: 8 })]) }));
  lands(4);
  const r = put('Test Raptor'); const x = put('Test Rex', 'hand'), e = put('Test Elf', 'hand');
  check('no prowl before combat damage', !g.castable(x, 'prowl'));
  g.prowlKey = g.turnKey; g.prowlSubs = new Set(r.def.subLc);
  const pi = g.castable(x, 'prowl');
  check('a Dinosaur dealt combat damage: a Dinosaur spell may be cast for its granted prowl cost', pi && pi.cost.generic === 2 && pi.cost.pips.length === 1, pi && pi.cost);
  check('…not a spell that shares no creature type', !g.castable(e, 'prowl'));
}

console.log('choose a creature type, per permanent');
{
  const gob = card('Test Goblin', { mana_cost: '{R}', types: T(['Creature'], ['Goblin']), colors: ['R'], pt: { power: '1', toughness: '1' } }, { qty: 6 });
  const elf = card('Test Elf', { mana_cost: '{G}', types: T(['Creature'], ['Elf']), colors: ['G'], pt: { power: '1', toughness: '1' } }, { qty: 2 });
  const horn = card('Test Horn', { mana_cost: '{3}', types: T(['Artifact']), abilities: [{ kind: 'static', applies_to: { types: ['creature'], controller: 'you', text: 'of the chosen type' }, effects: [{ op: 'pump', pump: { p: 1, t: 1 } }], text: 'Creatures you control of the chosen type get +1/+1.' }] }, { row: { oracle_text: 'As this artifact enters, choose a creature type.\nCreatures you control of the chosen type get +1/+1.' } });
  const { g, put } = table(Object.assign({}, synth, { cards: synth.cards.concat([gob, elf, horn]) }));
  const e = put('Test Elf'), gb = put('Test Goblin');
  const h = put('Test Horn');
  check('the creature type chosen is the one most of the deck\'s creatures share', h.chosenType === 'goblin', h.chosenType);
  check('…and "of the chosen type" reads that permanent\'s choice', g.chars(gb).power === 2 && g.chars(e).power === 1, [g.chars(gb).power, g.chars(e).power]);
}

console.log('conditional enters-tapped');
{
  const base = card('Test Base', { types: T(['Land']), abilities: [{ kind: 'replacement', replaces: { event: 'etb', scope: { or_self: true } }, effects: [{ op: 'put_counter', counter_kind: 'rad', n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }], text: 'You may have this land enter tapped. If you do, you get two rad counters.' }] });
  const { g, put } = table(Object.assign({}, synth, { cards: synth.cards.concat([base]) }));
  const b = put('Test Base');
  check('"you may have this land enter tapped": it enters untapped (no bonus)', !b.tapped, b.tapped);
}

console.log('eleventh-round conditions: life lost this turn, cast from hand, gain life plus one');
{
  const { Table } = require('../engine2/sim/table');
  const Fm = require('../engine2/sim/filter');
  const angel = card('Test Vitality', { mana_cost: '{2}{W}', types: T(['Creature'], ['Angel']), colors: ['W'], pt: { power: '2', toughness: '2' }, abilities: [{ kind: 'replacement', replaces: { event: 'lifegain', scope: { controller: 'you' } }, effects: [{ op: 'gain_life', n: { kind: 'variable', formula: 'that much life plus 1' }, target: { who: 'you' } }], text: 'If you would gain life, you gain that much life plus 1 instead.' }] }, { row: { oracle_text: 'Flying\nIf you would gain life, you gain that much life plus 1 instead.' } });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([angel]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const c = (text, ctx) => Fm.condition(g, { text }, ctx || {});
  check('"if you didn\'t lose life this turn": true before any loss', c("if you didn't lose life this turn") === true);
  check('"if an opponent lost 2 or more life this turn": false at first', c('if an opponent lost 2 or more life this turn') === false);
  g.loseLifeOpp(g.opps.find(p => p.game === h), 2);
  check('…true once an opponent lost 2', c('if an opponent lost 2 or more life this turn') === true);
  h.loseLifeOpp(h.opps.find(p => p.game === g), 1);
  check('"if you didn\'t lose life this turn": false after losing 1', c("if you didn't lose life this turn") === false);
  t.active = h;
  check('…true again on the next turn', c("if you didn't lose life this turn") === true);
  t.active = g;
  check('"if this spell was cast from your hand"', c('If this spell was cast from your hand', { src: { castFrom: 'hand' } }) === true && c('If this spell was cast from your hand', { src: { castFrom: 'graveyard' } }) === false);
  const o = g.you.library.find(x => x.def.name === 'Test Vitality'); g.move(o, 'battlefield'); g.flush();
  const l0 = g.you.life; g.gainLife(3);
  check('Angel of Vitality: gain 3 becomes gain 4', g.you.life === l0 + 4, [l0, g.you.life]);
}

console.log('rad counters');
{
  const { Table } = require('../engine2/sim/table');
  const E = require('../engine2/sim/effects');
  const spell = card('Test Spell', { mana_cost: '{1}', types: T(['Artifact']) }, { qty: 30 });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([spell]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  E.run(g, [{ op: 'put_counter', counter_kind: 'rad', n: { kind: 'fixed', value: 2 }, target: { who: 'each_opponent' } }], { src: g.you.library[0], spell: true });
  check('"each opponent gets two rad counters": on the opponent, not on you', (h.you.pcounters || {}).rad === 2 && !((g.you.pcounters || {}).rad), [h.you.pcounters, g.you.pcounters]);
  h.you.library.sort((a, b) => (a.def.isLand ? 1 : 0) - (b.def.isLand ? 1 : 0));   // nonland cards on top
  const l0 = h.you.life, gy = h.you.graveyard.length;
  h.turnKey = 'h1'; t.active = h; h.phase = 'beginning'; h.flush();
  // The precombat main phase start: rad mills, nonland cards cost life and a counter each.
  const pc = h.you.pcounters; h.radStep();
  check('rad: mill that many, lose 1 life and a counter per nonland card', h.you.graveyard.length === gy + 2 && h.you.life === l0 - 2 && pc.rad === 0, [h.you.graveyard.length - gy, l0 - h.you.life, pc.rad]);
}

console.log('graveyard to library, mutate counts');
{
  const mire = card('Test Mire', { types: T(['Land']), abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'tuck', target: { who: 'you', object: { types: ['creature'], zone: 'graveyard' }, n_targets: 1 }, zone_from: 'graveyard', zone_to: 'library', library_position: 'top', text: 'you may put target creature card from your graveyard on top of your library' }], text: 'When this land enters, you may put target creature card from your graveyard on top of your library.' }] });
  const big = card('Test Big', { mana_cost: '{5}{G}', types: T(['Creature'], ['Beast']), colors: ['G'], pt: { power: '6', toughness: '6' } });
  const { g, put } = table(Object.assign({}, synth, { cards: synth.cards.concat([mire, big]) }));
  const b = put('Test Big', 'graveyard');
  put('Test Mire');
  check('Mortuary Mire: the creature card goes from the graveyard to the top of the library', g.you.library[0] === b, g.you.library[0] && g.you.library[0].def.name);
  const Fm = require('../engine2/sim/filter');
  check('"the number of times this creature has mutated" counts the merged cards', Fm.quantity(g, { kind: 'variable', formula: 'the number of times this creature has mutated' }, { src: { merged: [1, 2] } }, null) === 2);
}

console.log('behold, blight');
{
  const { Table } = require('../engine2/sim/table');
  const E = require('../engine2/sim/effects');
  const champ = card('Test Champions', { mana_cost: '{3}{G}', types: T(['Creature'], ['Elf', 'Warrior']), colors: ['G'], pt: { power: '6', toughness: '6' }, keywords: [{ name: 'Behold', param: null }],
    costs: { additional: [{ kind: 'other', text: 'As an additional cost to cast this spell, behold an Elf and exile it.' }], alternative: [] },
    abilities: [{ kind: 'triggered', trigger: { event: 'ltb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'bounce', zone_from: 'exile', zone_to: 'hand', target: { who: 'owner', object: { zone: 'exile' }, n_targets: 1 }, text: "return the exiled card to its owner's hand" }], text: "When this creature leaves the battlefield, return the exiled card to its owner's hand." }] });
  const elf = card('Test Elf', { mana_cost: '{G}', types: T(['Creature'], ['Elf']), colors: ['G'], pt: { power: '1', toughness: '1' } }, { qty: 2 });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([champ, elf, card('Forest', { types: T(['Land'], ['Forest'], ['Basic']) }, { qty: 6 })]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (gg, name, zone) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, zone || 'battlefield'); o.sick = false; gg.flush(); return o; };
  for (let i = 0; i < 4; i++) put(g, 'Forest');
  const c = put(g, 'Test Champions', 'hand');
  check('behold: no Elf to behold, no cast', !g.castable(c, 'hand'));
  const e1 = put(g, 'Test Elf', 'hand');
  const info = g.castable(c, 'hand');
  check('…an Elf card in hand: castable', !!info);
  g.cast(c, info); g.flush(); while (t.stack.length) { t.stack.pop().resolve(); g.flush(); }
  check('…the beheld Elf is exiled with it', e1.zone === 'exile' && c.beheld === e1, [e1.zone]);
  g.destroy(c); g.flush(); while (t.stack.length) { t.stack.pop().resolve(); g.flush(); }
  check('…and returns to hand when it leaves', e1.zone === 'hand', e1.zone);
  const victim = put(h, 'Test Elf');
  E.run(g, [{ op: 'put_counter', counter_kind: '-1/-1', n: { kind: 'fixed', value: 1 }, target: { who: 'each_opponent' }, text: 'each opponent blights 1' }], { src: c, trigger: true }); h.flush();
  const bl = h.bf.filter(o => h.isCreature(o) && (o.counters || {})['-1/-1'] === 1).length + h.you.graveyard.filter(o => o.def.isCreature).length;
  check('"each opponent blights 1": a -1/-1 counter on one of their creatures', bl === 1, bl);
}

console.log('exile until this leaves the battlefield');
{
  const { Table } = require('../engine2/sim/table');
  const aur = card('Test Auracite', { mana_cost: '{2}{W}', types: T(['Artifact']), abilities: [{ kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'exile', target: { who: 'any', object: { types: ['permanent'], controller: 'opp', text: 'nonland permanent' }, n_targets: 1 }, duration: 'while_condition', condition: { text: 'until this artifact leaves the battlefield' }, text: 'exile target nonland permanent an opponent controls until this artifact leaves the battlefield' }], text: 'When this artifact enters, exile target nonland permanent an opponent controls until this artifact leaves the battlefield.' }] });
  const ox = card('Test Ox', { mana_cost: '{2}{G}', types: T(['Creature'], ['Ox']), colors: ['G'], pt: { power: '3', toughness: '3' } });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([aur, ox]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const put = (gg, name) => { const o = gg.you.library.find(x => x.def.name === name); gg.move(o, 'battlefield'); o.sick = false; gg.flush(); return o; };
  const v = put(h, 'Test Ox');
  const a = put(g, 'Test Auracite');
  check('"exile … until this artifact leaves": the opponent\'s permanent is exiled', v.zone === 'exile', v.zone);
  g.destroy(a); g.flush();
  check('…and returns to its owner\'s battlefield when the artifact leaves', v.zone === 'battlefield' && h.bf.includes(v), v.zone);
}

console.log('judge pods balanced for coverage (lib/sim-cover)');
{
  const { coverPods } = require('../lib/sim-cover');
  const pool = Array.from({ length: 59 }, (_, i) => 'd' + i);
  const pods = coverPods(pool, 36, sim.mulberry32(9));
  const n = new Map(pool.map(d => [d, 0])); for (const p of pods) for (const d of p) n.set(d, n.get(d) + 1);
  const counts = [...n.values()];
  check('36 pods over 59 decks: every deck seated at least twice, at most three times', Math.min(...counts) >= 2 && Math.max(...counts) <= 3, [Math.min(...counts), Math.max(...counts)]);
  check('…no deck twice in one pod', pods.every(p => new Set(p).size === 4));
}

console.log('Cataclysmic Gearhulk: each player keeps one of each type');
{
  const E = require('../engine2/sim/effects');
  const art = card('Test Rock', { mana_cost: '{2}', types: T(['Artifact']) }, { qty: 2 });
  const ench = card('Test Aura Field', { mana_cost: '{2}', types: T(['Enchantment']) }, { qty: 2 });
  const cr = card('Test Ox', { mana_cost: '{2}{G}', types: T(['Creature'], ['Ox']), colors: ['G'], pt: { power: '3', toughness: '3' } }, { qty: 2 });
  const { g, put } = table(Object.assign({}, synth, { cards: synth.cards.concat([art, ench, cr]) }));
  for (const n of ['Test Rock', 'Test Rock', 'Test Aura Field', 'Test Aura Field', 'Test Ox', 'Test Ox']) put(n);
  E.run(g, [{ op: 'sacrifice_forced', target: { who: 'each_player' }, text: 'each player chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest.' }], { src: g.bf[0], trigger: true });
  const left = g.bf.filter(o => !o.def.isLand).map(o => o.def.name).sort();
  check('one artifact, one creature, one enchantment kept; the rest sacrificed', JSON.stringify(left) === JSON.stringify(['Test Aura Field', 'Test Ox', 'Test Rock']), left);
}

console.log('Single Combat; Reconnaissance needs an attacker; equip commander');
{
  const E = require('../engine2/sim/effects');
  const cr = card('Test Ox', { mana_cost: '{2}{G}', types: T(['Creature'], ['Ox']), colors: ['G'], pt: { power: '3', toughness: '3' } }, { qty: 3 });
  const rec = card('Test Recon', { mana_cost: '{W}', types: T(['Enchantment']), oracle_text: '{0}: Remove target attacking creature you control from combat and untap it.',
    abilities: [{ kind: 'activated', cost: { mana: '{0}' }, activation_limit: 'any_time', effects: [{ op: 'untap', target: { who: 'any', object: { types: ['creature'], controller: 'you' }, n_targets: 1 }, text: 'untap it' }], text: '{0}: Remove target attacking creature you control from combat and untap it.' }] });
  const plate = card('Test Plate', { mana_cost: '{1}', types: T(['Artifact'], ['Equipment']), oracle_text: 'Equip commander {3}',
    abilities: [{ kind: 'activated', cost: { mana: '{3}' }, activation_limit: 'sorcery_only', effects: [{ op: 'attach', target: { who: 'any', object: { types: ['creature'], controller: 'you' } }, text: 'Equip commander {3}' }], text: 'Equip commander {3}' }] });
  const { g, put } = table(Object.assign({}, synth, { cards: synth.cards.concat([cr, rec, plate]) }));
  const oxen = ['Test Ox', 'Test Ox', 'Test Ox'].map(n => put(n));
  const r = put('Test Recon'), pl = put('Test Plate');
  check('Reconnaissance: no attacking creature, so it cannot be activated', g.activatable(r, r.def.activated[0]) === null);
  oxen[0].attacking = true;
  check('…and can with one attacking', g.activatable(r, r.def.activated[0]) !== null);
  oxen[0].attacking = false;
  E.run(g, [{ op: 'attach', target: { who: 'any', object: { types: ['creature'], controller: 'you' } }, text: 'Equip commander {3}' }], { src: pl });
  check('equip commander: not attached to a creature that is not the commander', !pl.attachedTo || pl.attachedTo.isCommander, pl.attachedTo && pl.attachedTo.def.name);
  check('…and cannot be activated with no commander on the battlefield', g.bf.some(o => o.isCommander) || g.activatable(pl, pl.def.activated[0]) === null);
  E.run(g, [{ op: 'sacrifice_forced', target: { who: 'each_player', object: { types: ['creature', 'planeswalker'], all: true } }, text: 'Each player chooses a creature or planeswalker they control, then sacrifices the rest.' }], { src: g.bf[0], trigger: true });
  check('Single Combat: one creature kept', g.bf.filter(o => g.isCreature(o)).length === 1, g.bf.filter(o => g.isCreature(o)).map(o => o.def.name));
}

console.log('granted abilities compiled from their text');
{
  const R = require('../engine2/sim/rules');
  const cg = R.compileGranted('has "Whenever you gain life, put that many +1/+1 counters on this creature."');
  check('"whenever you gain life, put that many +1/+1 counters": a lifegain trigger for the creature that has it', cg && cg.holder && cg.trigger.event === 'lifegain' && cg.effects[0].op === 'put_counter', cg);
  const tr = R.compileGranted('"Whenever this creature deals combat damage to a player or planeswalker, create that many Treasure tokens."');
  check('"…deals combat damage…, create that many Treasure tokens"', tr && tr.trigger.event === 'deal_combat_damage' && tr.effects[0].op === 'create_token' && tr.effects[0].n.formula === 'that many', tr);
  const al = R.compileGranted('Whenever this creature attacks alone, it gets +X/+X until end of turn, where X is the number of nonland permanents you control.');
  check('"attacks alone": an attack trigger with a check', al && al.trigger.event === 'attack' && typeof al.check === 'function' && al.effects[0].op === 'pump');
  const fh = R.compileGranted('Whenever you cast a spell that shares a creature type with this creature, draw a card. This ability triggers only once each turn.');
  check('"…shares a creature type…, draw a card. This ability triggers only once each turn."', fh && fh.trigger.event === 'cast_spell' && fh.trigger.once_each_turn && fh.effects[0].op === 'draw');
  check('an effect outside the grammar is not guessed', R.compileGranted('"Whenever this creature attacks, it deals 7 damage to target creature defending player controls."') === null);
  const act = R.compileGranted('"{T}: Create a Treasure token."');
  check('"{T}: Create a Treasure token." is an activated ability', act && act.cost.tap && act.effects[0].op === 'create_token');
  const wiz = require('../engine2/sim/cards').tokenDef({ name: 'Test Wizard', types: 'Creature — Wizard', pt: '0/1', colors: ['B'], abilities_text: 'Whenever you cast a noncreature spell, this token deals 1 damage to each opponent.' });
  check('a token\'s "whenever you cast a noncreature spell, this token deals 1 damage to each opponent" is a real trigger', !wiz.unmodelledText && wiz.triggers.length === 1 && wiz.triggers[0].a.trigger.event === 'cast_spell');
  // In play: an Aura granting the lifegain trigger.
  const promise = card('Test Promise', { mana_cost: '{2}{W}', types: T(['Enchantment'], ['Aura']), colors: ['W'], abilities: [
    { kind: 'static', effects: [{ op: 'attach', target: { who: 'any' }, text: 'Enchant creature' }], text: 'Enchant creature' },
    { kind: 'static', applies_to: { types: ['creature'], text: 'enchanted creature' }, effects: [{ op: 'grant_ability', duration: 'while_condition', target: { who: 'any', object: { types: ['creature'], text: 'enchanted creature' } }, granted: { kind: 'triggered', event: 'lifegain' },
      sub: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'variable', formula: 'that many' }, target: { who: 'you', object: { or_self: true } } }], text: 'Whenever you gain life, put that many +1/+1 counters on this creature.' }], text: 'Enchanted creature has "Whenever you gain life, put that many +1/+1 counters on this creature."' }] });   // the shape the card data gives Light of Promise
  const ox = card('Test Ox', { mana_cost: '{2}{G}', types: T(['Creature'], ['Ox']), colors: ['G'], pt: { power: '3', toughness: '3' } });
  const { g, put } = table(Object.assign({}, synth, { cards: synth.cards.concat([promise, ox]) }));
  const o = put('Test Ox'), a = put('Test Promise');
  a.attachedTo = o; g.dirty();
  g.gainLife(3); g.flush();
  check('enchanted creature gets that many counters when you gain life', ((o.counters || {})['+1/+1'] || 0) === 3, o.counters);
}

console.log('suspect, goad all suspected; Single Combat\'s cast ban');
{
  const E = require('../engine2/sim/effects');
  const { Table } = require('../engine2/sim/table');
  const ox = card('Test Ox', { mana_cost: '{2}{G}', types: T(['Creature'], ['Ox']), colors: ['G'], pt: { power: '3', toughness: '3' } }, { qty: 2 });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([ox]) });
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g; t.round = 1;
  const big = h.you.library.find(x => x.def.name === 'Test Ox'); h.move(big, 'battlefield'); big.sick = false;
  E.run(g, [{ op: 'grant_ability', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'suspect target creature' },
    { op: 'grant_ability', target: { who: 'any', object: { all: true, text: 'suspected creatures' } }, text: 'Then goad all suspected creatures.' }], { src: g.commander, trigger: true });
  check('suspect: another player\'s creature is suspected and has menace', big.suspected && h.chars(big).keywords.has('menace'));
  check('…and can\'t block', t.canBlock(h, big, g, g.commander) === false);
  check('goad all suspected creatures: it is goaded by the suspecting player', big.goad && big.goad.by === g);
  E.run(g, [{ op: 'restriction', target: { who: 'each_player' }, duration: 'until_your_next_turn', text: "Players can't cast creature or planeswalker spells until the end of your next turn." }], { src: g.commander, trigger: true });
  const spell = h.you.library.find(x => x.def.name === 'Test Ox');
  check('Single Combat: no player can cast a creature spell', t.cantCast(h, spell) && t.cantCast(g, spell));
  check('…but other spells are fine', !t.cantCast(h, h.you.library.find(x => x.def.name === 'Test Signet')));
  t.castBans = t.castBans.filter(b => !(b.by === g && 3 >= b.round + 2));
  check('the ban ends after the caster\'s next turn', !t.castBans.length);
}

console.log('trigger doubling: Veyran, Harmonic Prodigy; Marchesa; Light-Paws');
{
  const R = require('../engine2/sim/rules');
  const vey = { a: { text: 'If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.' } };
  check('Veyran reads as spell_trigger_extra', (R.classifyStatic(vey, { op: 'branch', condition: { text: 'If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger' } }) || {}).kind === 'spell_trigger_extra');
  const pro = { a: { applies_to: { sub: ['Shaman', 'Wizard'], controller: 'you' }, text: 'If a triggered ability of a Shaman or another Wizard you control triggers, that ability triggers an additional time.' } };
  const k = R.classifyStatic(pro, { op: 'grant_ability', text: pro.a.text });
  check('Harmonic Prodigy: Shamans and other Wizards', k && k.kind === 'src_trigger_extra' && k.another && k.filter.sub.includes('Wizard'), k);
  const caster = card('Test Mage', { mana_cost: '{1}{U}', types: T(['Creature'], ['Human', 'Wizard']), colors: ['U'], pt: { power: '1', toughness: '1' }, abilities: [
    { kind: 'triggered', trigger: { event: 'cast_spell', controller_scope: 'you', subject: { types: ['instant', 'sorcery'] } }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Whenever you cast an instant or sorcery spell, you gain 1 life.' }] });
  const veyran = card('Test Veyran', { mana_cost: '{1}{U}{R}', types: T(['Creature'], ['Efreet']), colors: ['U', 'R'], pt: { power: '2', toughness: '2' }, abilities: [
    { kind: 'static', effects: [{ op: 'branch', condition: { text: 'If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger' }, sub: [{ op: 'copy_spell', text: 'that ability triggers an additional time.' }] }], text: vey.a.text }] });
  const bolt = card('Test Shock', { mana_cost: '{R}', types: T(['Instant']), colors: ['R'], abilities: [{ kind: 'static', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Draw a card.' }] });
  const mon = card('Test Marchesa', { mana_cost: '{1}{R}{W}{B}', types: T(['Creature'], ['Human']), colors: ['R', 'W', 'B'], pt: { power: '3', toughness: '3' }, abilities: [
    { kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'you', condition: { text: 'if an opponent is the monarch' } }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'At the beginning of your upkeep, if an opponent is the monarch, draw a card.' }] });
  const { g, put } = table(Object.assign({}, synth, { cards: synth.cards.concat([caster, veyran, bolt, mon]) }));
  put('Test Mage'); const life = g.you.life;
  const sp = g.you.library.find(x => x.def.name === 'Test Shock');
  g.emit('cast_spell', { obj: sp }); g.flush();
  check('without Veyran: one trigger', g.you.life === life + 1, g.you.life - life);
  put('Test Veyran');
  g.emit('cast_spell', { obj: sp }); g.flush();
  check('with Veyran: the trigger happens twice', g.you.life === life + 3, g.you.life - life);
  const F = require('../engine2/sim/filter');
  check('"if an opponent is the monarch": false while nobody is', F.condition(g, { text: 'if an opponent is the monarch' }, { src: g.bf[0] }) === false);
  const lp = g.bf.find(o => o.def.name === 'Test Veyran'), entered = g.bf.find(o => o.def.name === 'Test Mage');
  lp.wasCast = true; entered.wasCast = false;
  check('Light-Paws\' "whenever an Aura enters, if you cast it": "it" is what entered, not the source', F.condition(g, { text: 'if you cast it' }, { src: lp, evt: { event: 'etb', obj: entered } }) === false);
  entered.wasCast = true;
  check('…and true when that one was cast', F.condition(g, { text: 'if you cast it' }, { src: lp, evt: { event: 'etb', obj: entered } }) === true);
}

console.log('copy it: the spell meant, not the one below it on the stack');
{
  const { OPS } = require('../engine2/sim/effects');
  const g = { note() {}, skip() {}, table: { stack: [] } };
  const mastery = { def: { name: 'Mastery', isPermanent: false }, zone: 'stack' };
  g.table.stack.push({ kind: 'spell', g, obj: mastery });
  const brainstorm = { def: { name: 'Brainstorm', isPermanent: false }, zone: 'exile' };
  check('Mizzix\'s Mastery: "copy it" of a card exiled from the graveyard copies no spell (the next clause casts it)', OPS.copy_spell(g, { op: 'copy_spell', text: 'copy it' }, { src: { def: mastery.def }, spell: true, last: [brainstorm] }) === false);
  const gone = { def: { name: 'Probe', isPermanent: false }, zone: 'graveyard' };
  check('Thousand-Year Storm: a cast spell that already resolved is not replaced by the spell under it', OPS.copy_spell(g, { op: 'copy_spell', text: 'copy it' }, { src: { def: { name: 'Storm' } }, trigger: true, evt: { event: 'cast_spell', obj: gone } }) === false);
}

console.log('Sigurd: a lore counter, not any counter; boast only after attacking');
{
  const sig = card('Test Sigurd', { mana_cost: '{1}{R}{W}', types: T(['Creature'], ['Human', 'Warrior'], ['Legendary']), colors: ['R', 'W'], pt: { power: '3', toughness: '3' }, abilities: [
    { kind: 'triggered', trigger: { event: 'counter_placed', subject: { sub: ['Saga'], controller: 'you' }, controller_scope: 'you' }, effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 1 }, target: { who: 'any', up_to: true, object: { types: ['creature'], other: true }, n_targets: 1 } }], text: 'Whenever you put a lore counter on a Saga you control, put a +1/+1 counter on up to one other target creature.' },
    { kind: 'activated', cost: { mana: '{1}' }, activation_limit: 'once_each_turn', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Boast — {1}: Draw a card. (Activate only if this creature attacked this turn and only once each turn.)' }] });
  const saga = card('Test Saga Creature', { mana_cost: '{2}{W}', types: T(['Enchantment', 'Creature'], ['Saga', 'Spirit']), colors: ['W'], pt: { power: '2', toughness: '2' }, abilities: [] });
  const { g, put, lands } = table(Object.assign({}, synth, { cards: synth.cards.concat([sig, saga]) }));
  for (let i = 0; i < 2; i++) put('Island');
  const s1 = put('Test Sigurd'), sc = put('Test Saga Creature');
  g.addCounter(sc, '+1/+1', 1); g.flush();
  check('a +1/+1 counter on a Saga does not trigger it (its own counter used to set it off without end)', (sc.counters['+1/+1'] || 0) === 1, sc.counters);
  g.addCounter(sc, 'lore', 1); g.flush();
  check('a lore counter does', (sc.counters['+1/+1'] || 0) === 2, sc.counters);
  const boast = s1.def.activated[0];
  check('boast is not offered before it attacked', !g.activatable(s1, boast));
  s1.attackedKey = g.turnKey;
  check('…and is once it has', !!g.activatable(s1, boast));
}

console.log('a fetch land whose search names the land only in its text (Escape Tunnel)');
{
  const tun = card('Test Tunnel', { types: T(['Land']), abilities: [
    { kind: 'activated', cost: { tap: true, sacrifice: { types: ['land'], or_self: true } }, activation_limit: 'any_time', effects: [{ op: 'search_library', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, zone_from: 'library', zone_to: 'battlefield', text: 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.' }], text: '{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.' }] });
  const { g, put } = table(Object.assign({}, synth, { cards: synth.cards.concat([tun]) }));
  const t1 = put('Test Tunnel');
  const lands0 = g.bf.filter(o => o.def.isLand).length;
  g.pilot.mainPhase(g);
  check('the pilot cracks it for a basic land', t1.zone === 'graveyard' && g.bf.filter(o => o.def.isLand && o.def.types.has('land')).length === lands0, [t1.zone, g.bf.map(o => o.def.name)]);
}

console.log('combo plans: a loop found in the deck\'s semantics, run once and shortcut');
{
  const COMBO = require('../engine2/sim/combo');
  const { Table } = require('../engine2/sim/table');
  const elf = (name, mana, pt, abilities, extra) => card(name, { mana_cost: mana, types: T(['Creature'], ['Elf', 'Druid']), colors: ['G'], pt: { power: String(pt[0]), toughness: String(pt[1]) }, abilities }, extra);
  const host = card('Test Elvenking', { mana_cost: '{2}{B}{G}{U}', types: T(['Creature'], ['Elf', 'Noble'], ['Legendary']), colors: ['B', 'G', 'U'], pt: { power: '5', toughness: '6' }, abilities: [
    // as the real card's data has it (read/grant_ability.js inheritOf, P24b)
    { kind: 'static', applies_to: { or_self: true }, effects: [{ op: 'grant_ability', target: { who: 'you', object: { or_self: true } }, duration: 'while_condition', granted: { kind: 'activated' }, text: 'all activated abilities of all Elf cards in your graveyard' }], text: 'Test Elvenking has all activated abilities of all Elf cards in your graveyard.' }] },
    { commander: true, row: { oracle_text: 'Test Elvenking has all activated abilities of all Elf cards in your graveyard.', color_identity_json: ['B', 'G', 'U'] } });
  const druid = elf('Test Druid', '{1}{G}', [0, 2], [
    { kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G' }], text: '{T}: Add {G}.' },
    { kind: 'activated', cost: { tap: false, other: 'Put a -1/-1 counter on this creature' }, activation_limit: 'any_time', effects: [{ op: 'untap', target: { who: 'you', object: { or_self: true } } }], text: 'Put a -1/-1 counter on this creature: Untap this creature.' }]);
  const mag = elf('Test Magistrate', '{3}{G}', [2, 2], [
    { kind: 'activated', cost: { tap: true }, effects: [{ op: 'put_counter', n: { kind: 'count', of: { types: ['creature'], sub: ['Elf'], controller: 'you' } }, counter_kind: '+1/+1', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 } }], text: '{T}: Put a +1/+1 counter on target creature for each Elf you control.' }]);
  const perfect = elf('Test Perfect', '{2}{G}', [2, 2], [
    { kind: 'activated', cost: { mana: '{G}', tap: true }, activation_limit: 'any_time', effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Elf Warrior', types: 'Creature', pt: '1/1', colors: ['G'] }, target: { who: 'you' } }], text: '{G}, {T}: Create a 1/1 green Elf Warrior creature token.' }]);
  const lath = elf('Test Lathril', '{2}{B}{G}', [2, 3], [
    { kind: 'activated', cost: { tap: true, other: 'Tap ten untapped Elves you control' }, effects: [{ op: 'drain', n: { kind: 'fixed', value: 10 }, target: { who: 'each_opponent' } }], text: '{T}, Tap ten untapped Elves you control: Each opponent loses 10 life and you gain 10 life.' }]);
  const forest = card('Forest', { types: T(['Land'], ['Forest'], ['Basic']) }, { qty: 20 });
  const fx = { name: 'Test Elves', commander: 'Test Elvenking', cards: [host, druid, mag, perfect, lath, forest] };
  const deck = sim.loadDeck(fx);
  const plans = COMBO.detectCombos(deck);
  check('found: the Elvenking with the Druid (untap), the Magistrate (counters), the Perfect (tokens), Lathril (kill) in the graveyard', plans.length === 1 && plans[0].need.join() === 'untap,counters,tokens,kill', plans[0] && plans[0].need);
  check('…with two Elves in play (the Magistrate\'s +2 pays the Druid\'s -1 with one to spare)', plans[0] && plans[0].elvesNeeded === 2, plans[0] && plans[0].elvesNeeded);
  const noKill = sim.loadDeck({ name: 'x', commander: 'Test Elvenking', cards: [host, druid, mag, perfect, forest] });
  check('no kill in the deck: no plan', COMBO.detectCombos(noKill).length === 0);
  const noCtr = sim.loadDeck({ name: 'y', commander: 'Test Elvenking', cards: [host, druid, perfect, lath, forest] });
  check('no counter engine: the Druid\'s untap runs out, no plan', COMBO.detectCombos(noCtr).length === 0);
  // At a table: pieces in the graveyard, the host ready, one more Elf — it goes off and wins.
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(i ? Object.assign({}, synth) : fx), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  for (const n of ['Test Druid', 'Test Magistrate', 'Test Perfect', 'Test Lathril']) g.move(g.you.library.find(o => o.def.name === n), 'graveyard');
  for (let i = 0; i < 3; i++) { const f = g.you.library.find(o => o.def.name === 'Forest'); g.move(f, 'battlefield'); }
  g.move(g.commander, 'battlefield'); g.commander.sick = false;
  check('the host has the inherited mana ability (the Druid\'s {T}: Add {G})', g.manaRecs(g.commander).some(r => r.from === 'Test Druid'));
  const plan = COMBO.detectCombos(g.deckRef)[0];
  const st = COMBO.planState(g, plan);
  check('ready: pieces in the graveyard, the host can tap, a token can make the second Elf', st.ready, st);
  const lifeBefore = h.you.life;
  // +1/+1 and -1/-1 counters annihilate (704.5q), so what was put on the host is counted as it happens
  // (every counter put goes through Game#putCounters, one counter event: count what it put)
  const put = { '+1/+1': 0, '-1/-1': 0 }, pc = g.putCounters;
  g.putCounters = function (o, b, opts) { const r = pc.call(this, o, b, opts); if (o === g.commander) for (const k of Object.keys(r || {})) if (k in put) put[k] += r[k]; return r; };
  const went = COMBO.goOff(g, plan);
  g.putCounters = pc;
  check('goes off: one real cycle (counters, untap, a token, untap), then the kill repeated', went && put['+1/+1'] >= 1 && g.bf.some(o => o.isToken), put);
  check('…and the opponent is out', h.eliminated || h.you.life <= 0, [lifeBefore, h.you.life]);
  check('the paid untap (a -1/-1 counter) can be used more than once a turn', put['-1/-1'] >= 2, put);
  const c = g.commander.counters || {};
  check('…and the host\'s +1/+1 and -1/-1 counters have annihilated (704.5q)', !((c['+1/+1'] || 0) > 0 && (c['-1/-1'] || 0) > 0), c);
}

console.log('a trigger loop that drains (Sanguine Bond and Exquisite Blood) is shortcut as a kill');
{
  const { Table } = require('../engine2/sim/table');
  const bond = card('Test Bond', { mana_cost: '{3}{B}{B}', types: T(['Enchantment']), colors: ['B'], abilities: [
    { kind: 'triggered', trigger: { event: 'lifegain', controller_scope: 'you' }, effects: [{ op: 'lose_life', n: { kind: 'variable', formula: 'that much' }, target: { who: 'target_opponent' } }], text: 'Whenever you gain life, target opponent loses that much life.' }] });
  const blood = card('Test Blood', { mana_cost: '{4}{B}', types: T(['Enchantment']), colors: ['B'], abilities: [
    { kind: 'triggered', trigger: { event: 'lifeloss', controller_scope: 'opponent' }, effects: [{ op: 'gain_life', n: { kind: 'variable', formula: 'that much' }, target: { who: 'you' } }], text: 'Whenever an opponent loses life, you gain that much life.' }] });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([bond, blood]) });
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  for (const n of ['Test Bond', 'Test Blood']) g.move(g.you.library.find(o => o.def.name === n), 'battlefield');
  g.gainLife(1); g.flush(); t.settle();
  check('the loop ends with every opponent out, as a shortcut', t.games.slice(1).every(x => x.eliminated), t.games.map(x => x.you.life));
  check('…well under the trigger cap', !g.skips.has('(kernel)'), [...g.skips.keys()]);
}

console.log('untap locks: "doesn\'t untap during your untap step", Intruder Alarm across the table, and its untap-all trigger');
{
  const { Table } = require('../engine2/sim/table');
  const vault = card('Test Vault', { mana_cost: '{1}', types: T(['Artifact']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: '{C}{C}{C}' }], text: '{T}: Add {C}{C}{C}.' }] },
    { row: { oracle_text: 'This artifact doesn\'t untap during your untap step.\n{T}: Add {C}{C}{C}.' } });
  const alarm = card('Test Alarm', { mana_cost: '{2}{U}', types: T(['Enchantment']), colors: ['U'], abilities: [
    { kind: 'static', effects: [{ op: 'restriction', target: { who: 'any', object: { types: ['creature'], all: true } }, text: 'Creatures don\'t untap during their controllers\' untap steps.' }], text: 'Creatures don\'t untap during their controllers\' untap steps.' },
    { kind: 'triggered', trigger: { event: 'etb', subject: { types: ['creature'], controller: 'any' }, controller_scope: 'any' }, effects: [{ op: 'untap', target: { who: 'any', object: { types: ['creature'], all: true } }, text: 'untap all creatures' }], text: 'Whenever a creature enters, untap all creatures.' }] },
    { row: { oracle_text: 'Creatures don\'t untap during their controllers\' untap steps.\nWhenever a creature enters, untap all creatures.' } });
  const bear = card('Test Bear', { mana_cost: '{1}{G}', types: T(['Creature'], ['Bear']), colors: ['G'], pt: { power: '2', toughness: '2' }, abilities: [] }, { qty: 4 });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([vault, alarm, bear]) });
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  const put = (x, n) => { const o = x.you.library.find(c => c.def.name === n); x.move(o, 'battlefield'); o.sick = false; return o; };
  const v = put(g, 'Test Vault'), b1 = put(g, 'Test Bear'), b2 = put(h, 'Test Bear');
  v.tapped = true; b1.tapped = true; b2.tapped = true;
  let held = g._untapLocks();
  check('a "doesn\'t untap during your untap step" artifact stays tapped', held(v) === true);
  check('…while a creature untaps as usual', held(b1) === false);
  const al = put(h, 'Test Alarm');
  held = g._untapLocks();
  check('Intruder Alarm (another seat\'s) keeps my creatures tapped in my untap step', held(b1) === true && held(v) === true);
  check('…and its controller\'s creatures too', h._untapLocks()(b2) === true);
  t.active = g; g.phase = 'main1';
  const b3 = g.you.library.find(c => c.def.name === 'Test Bear'); g.move(b3, 'battlefield'); g.flush(); h.flush(); if (t.settle) t.settle(); g.flush(); h.flush();
  check('a creature entering untaps all creatures, every player\'s', b1.tapped === false && b2.tapped === false, [b1.tapped, b2.tapped]);
  void al;
}

console.log('combo plans: the Intruder Alarm route (a token untaps everything; token maker and kill on two creatures)');
{
  const COMBO = require('../engine2/sim/combo');
  const { Table } = require('../engine2/sim/table');
  const elf = (name, mana, pt, abilities, extra) => card(name, { mana_cost: mana, types: T(['Creature'], ['Elf', 'Druid']), colors: ['G'], pt: { power: String(pt[0]), toughness: String(pt[1]) }, abilities }, extra);
  const host = card('Test Elvenking', { mana_cost: '{2}{B}{G}{U}', types: T(['Creature'], ['Elf', 'Noble'], ['Legendary']), colors: ['B', 'G', 'U'], pt: { power: '5', toughness: '6' }, abilities: [
    // as the real card's data has it (read/grant_ability.js inheritOf, P24b)
    { kind: 'static', applies_to: { or_self: true }, effects: [{ op: 'grant_ability', target: { who: 'you', object: { or_self: true } }, duration: 'while_condition', granted: { kind: 'activated' }, text: 'all activated abilities of all Elf cards in your graveyard' }], text: 'Test Elvenking has all activated abilities of all Elf cards in your graveyard.' }] },
    { commander: true, row: { oracle_text: 'Test Elvenking has all activated abilities of all Elf cards in your graveyard.', color_identity_json: ['B', 'G', 'U'] } });
  const dork = elf('Test Dork', '{G}', [1, 1], [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G' }], text: '{T}: Add {G}.' }]);
  const perfect = elf('Test Perfect', '{2}{G}', [2, 2], [
    { kind: 'activated', cost: { mana: '{G}', tap: true }, activation_limit: 'any_time', effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Elf Warrior', types: 'Creature', pt: '1/1', colors: ['G'] }, target: { who: 'you' } }], text: '{G}, {T}: Create a 1/1 green Elf Warrior creature token.' }]);
  const lath = elf('Test Lathril', '{2}{B}{G}', [2, 3], [
    { kind: 'activated', cost: { tap: true, other: 'Tap ten untapped Elves you control' }, effects: [{ op: 'drain', n: { kind: 'fixed', value: 10 }, target: { who: 'each_opponent' } }], text: '{T}, Tap ten untapped Elves you control: Each opponent loses 10 life and you gain 10 life.' }]);
  const alarm = card('Test Alarm', { mana_cost: '{2}{U}', types: T(['Enchantment']), colors: ['U'], abilities: [
    { kind: 'triggered', trigger: { event: 'etb', subject: { types: ['creature'], controller: 'any' }, controller_scope: 'any' }, effects: [{ op: 'untap', target: { who: 'any', object: { types: ['creature'], all: true } }, text: 'untap all creatures' }], text: 'Whenever a creature enters, untap all creatures.' }] },
    { row: { oracle_text: 'Creatures don\'t untap during their controllers\' untap steps.\nWhenever a creature enters, untap all creatures.' } });
  const forest = card('Forest', { types: T(['Land'], ['Forest'], ['Basic']) }, { qty: 20 });
  const island = card('Island', { types: T(['Land'], ['Island'], ['Basic']) }, { qty: 5 });
  const fx = { name: 'Test Alarm Elves', commander: 'Test Elvenking', cards: [host, dork, perfect, lath, alarm, forest, island] };
  const plans = COMBO.detectCombos(sim.loadDeck(fx));
  const ap = plans.find(p => p.kind === 'alarm');
  check('found from semantics: the Alarm, the Perfect (tokens), Lathril (kill), with no Druid or Magistrate', !!ap && ap.alarm[0].name === 'Test Alarm' && ap.tokens.some(m => m.from.name === 'Test Perfect') && ap.kills.some(m => m.from.name === 'Test Lathril'), plans.map(p => p.kind || 'inherit'));
  check('…and the Alarm counts as an "untap all creatures on entering" card', COMBO.isAlarm(sim.loadDeck(fx).unique.find(d => d.name === 'Test Alarm')));
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(fx), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  const plan = COMBO.detectCombos(g.deckRef).find(p => p.kind === 'alarm');
  g.move(g.you.library.find(o => o.def.name === 'Test Perfect'), 'graveyard');
  for (let i = 0; i < 4; i++) g.move(g.you.library.find(o => o.def.name === (i ? 'Forest' : 'Island')), 'battlefield');
  g.move(g.commander, 'battlefield'); g.commander.sick = false;
  const la = g.you.library.find(o => o.def.name === 'Test Lathril'); g.move(la, 'battlefield'); la.sick = false;
  let st = COMBO.planState(g, plan);
  check('not ready without a mana creature for the token\'s {G} each lap, nor the Alarm', !st.ready && st.missing.some(m => m.role === 'alarm'), st.missing);
  const dk = g.you.library.find(o => o.def.name === 'Test Dork'); g.move(dk, 'battlefield'); dk.sick = false;
  g.move(g.you.library.find(o => o.def.name === 'Test Alarm'), 'hand');
  st = COMBO.planState(g, plan);
  check('ready: the Alarm in hand with mana to cast it and pay a lap, the Perfect in the graveyard, Lathril in play, a dork', st.ready, st.missing);
  const life0 = h.you.life;
  const went = COMBO.goOff(g, plan);
  check('goes off: casts the Alarm, one real token untaps everything, the kill repeats', went && g.bf.some(o => o.def.name === 'Test Alarm') && g.bf.some(o => o.isToken), g.bf.map(o => o.def.name));
  check('…and the opponent is out, not a loop run to a cap', (h.eliminated || h.you.life <= 0) && !g.skips.has('(kernel)'), [life0, h.you.life]);
}

console.log('night batch 1: coin flips, Krark, copies of copiers, Sisay, Jyoti, encore grants, enters-with counters, strife, Mirror Box, haste activations');
{
  const { Table } = require('../engine2/sim/table');
  const F = require('../engine2/sim/filter');
  const E = require('../engine2/sim/effects');
  const cr = (name, mana, sub, pt, abilities, extra) => card(name, { mana_cost: mana, types: T(['Creature'], sub, (extra && extra.sup) || []), colors: (extra && extra.colors) || ['R'], pt: { power: String(pt[0]), toughness: String(pt[1]) }, abilities }, extra && extra.more);
  const krark = cr('Test Krark', '{1}{R}', ['Goblin'], [2, 2], [{ kind: 'triggered', trigger: { event: 'cast_spell', subject: { types: ['instant', 'sorcery'] }, controller_scope: 'you' }, effects: [
    { op: 'branch', condition: { text: 'If you lose the flip' }, sub: [{ op: 'bounce', zone_to: 'hand', target: { who: 'any', object: { types: ['spell'] }, n_targets: 1 }, text: 'return that spell to its owner\'s hand' }], text: 'If you lose the flip, return that spell to its owner\'s hand.' },
    { op: 'branch', condition: { text: 'If you win the flip' }, sub: [{ op: 'copy_spell', target: { who: 'you' }, text: 'copy that spell' }], text: 'If you win the flip, copy that spell.' }], text: 'Whenever you cast an instant or sorcery spell, flip a coin. If you lose the flip, return that spell to its owner\'s hand. If you win the flip, copy that spell.' }]);
  const bolt = card('Test Shock', { mana_cost: '{R}', types: T(['Instant']), colors: ['R'], abilities: [{ kind: 'static', effects: [{ op: 'damage', n: { kind: 'fixed', value: 2 }, target: { who: 'each_opponent' } }], text: 'Test Shock deals 2 damage to each opponent.' }] }, { qty: 4 });
  const rev = card('Test Reverberate', { mana_cost: '{R}{R}', types: T(['Instant']), colors: ['R'], abilities: [{ kind: 'static', effects: [{ op: 'copy_spell', target: { who: 'any', object: { types: ['instant', 'sorcery'] }, n_targets: 1 }, text: 'Copy target instant or sorcery spell. You may choose new targets for the copy.' }], text: 'Copy target instant or sorcery spell.' }] });
  const mtn = card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']) }, { qty: 30 });
  const fx = { name: 'Flips', commander: 'Test Krark', cards: [Object.assign(krark, { commander: true }), bolt, rev, mtn] };
  const mk = (seed) => { const seats = [0, 1].map(i => ({ deck: sim.loadDeck(fx), name: 'P' + (i + 1), pilot: sim.makePilot({}) })); const t = new Table(seats, { rng: sim.mulberry32(seed), trace: true }); for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; } t.active = t.games[0]; return t; };
  let lost = 0, won = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const t = mk(seed), [g, h] = t.games;
    for (let i = 0; i < 3; i++) g.move(g.you.library.find(o => o.def.name === 'Mountain'), 'battlefield');
    g.move(g.commander, 'battlefield');
    const sp = g.you.library.find(o => o.def.name === 'Test Shock'); g.move(sp, 'hand');
    const life0 = h.you.life;
    g.cast(sp, g.castable(sp, 'hand')); t.settle && t.settle(); g.flush();
    const txt = t.log.map(l => l.text).join('\n');
    if (/coin flip: lost/.test(txt)) { lost++; if (sp.zone !== 'hand' || h.you.life !== life0) { check('a lost flip returns the spell to its owner\'s hand, unresolved', false, [sp.zone, life0, h.you.life]); break; } }
    if (/coin flip: won/.test(txt)) { won++; if (h.you.life !== life0 - 4) { check('a won flip copies the spell (2 + 2 damage)', false, [life0, h.you.life]); break; } }
  }
  check('Krark: lost flips bounce the spell itself (never an opponent\'s creature), won flips copy it — both seen in 12 seeds', lost > 0 && won > 0, [lost, won]);
  const t2 = mk(3), [g2, h2] = t2.games;
  for (let i = 0; i < 5; i++) g2.move(g2.you.library.find(o => o.def.name === 'Mountain'), 'battlefield');
  const s2 = g2.you.library.find(o => o.def.name === 'Test Shock'); g2.move(s2, 'hand');
  const r2 = g2.you.library.find(o => o.def.name === 'Test Reverberate'); g2.move(r2, 'hand');
  // On the stack: the Shock, then Reverberate. A copy of Reverberate resolving (no trigger names its target) must copy the Shock.
  g2.move(s2, 'stack'); g2.move(r2, 'stack');
  t2.stack.push({ kind: 'spell', g: g2, obj: s2, effs: s2.def.statics.flatMap(r => r.a.effects), ctx: {} });
  t2.stack.push({ kind: 'spell', g: g2, obj: r2, effs: r2.def.statics.flatMap(r => r.a.effects), ctx: {} });
  const shadow = g2.newObj(r2.def, 'gone'); shadow.isCopy = true;
  E.OPS.copy_spell(g2, r2.def.statics[0].a.effects[0], { src: shadow, spell: true });
  const top = t2.stack[t2.stack.length - 1];
  check('a copy of a spell-copier copies the spell below, never the copier itself (that chain never ends)', top.copy && top.obj.def.name === 'Test Shock', top.obj.def.name);

  // Sisay: colours among other legendary permanents; "mana value less than Sisay's power".
  const sisay = cr('Test Sisay', '{2}{W}', ['Human'], [2, 2], [], { colors: ['W'], sup: ['Legendary'] });
  const legU = cr('Test Legend U', '{U}', ['Wizard'], [1, 1], [], { colors: ['U'], sup: ['Legendary'] });
  const legBG = cr('Test Legend BG', '{B}{G}', ['Elf'], [1, 1], [], { colors: ['B', 'G'], sup: ['Legendary'] });
  const plain = cr('Test Plain', '{1}', ['Bear'], [1, 1], [], { colors: ['U'] });
  const { g: gs, put: ps } = table({ name: 'S', commander: 'Test Sisay', cards: [Object.assign(sisay, { commander: true }), legU, legBG, plain, mtn] });
  const so = ps('Test Sisay'); ps('Test Legend U'); ps('Test Legend BG'); ps('Test Plain');
  check('Sisay counts colours among other legendary permanents (U, B, G = 3; a nonlegendary blue one adds nothing)', F.quantity(gs, { kind: 'count', of: { types: ['permanent'], controller: 'you', other: true, text: 'legendary, counted by color' } }, { src: so }) === 3);
  check('"with mana value less than Sisay\'s power"', F.matches(gs, { text: "legendary permanent card with mana value less than Test Sisay's power" }, gs.bf.find(o => o.def.name === 'Test Legend U'), so) === (1 < gs.chars(so).power));

  // Jyoti's count; half X.
  gs.you.commanderCasts = 3;
  check('"for each time you\'ve cast your commander from the command zone this game"', F.quantity(gs, { kind: 'variable', formula: "for each time you've cast your commander from the command zone this game" }, { src: so }) === 3);
  check('"half X, rounded down"', F.quantity(gs, { kind: 'variable', formula: 'half X, rounded down' }, { src: so, x: 5 }) === 2);

  // Encore granted to Slivers in the graveyard; enters-with counters for others.
  // (T305: its grant as the card data holds it, read by read/grant_ability.js gy_encore)
  const mother = cr('Test Gravemother', '{W}{U}{B}{R}{G}', ['Sliver'], [6, 6], [{ kind: 'static', effects: [{ op: 'grant_ability', keyword: 'Encore', keyword_param: '{X}, where X is its mana value', target: { who: 'you', object: { types: ['creature'], zone: 'graveyard', controller: 'you', sub: ['Sliver'] } }, text: 'has encore {X}, where X is its mana value' }], text: 'Each Sliver creature card in your graveyard has encore {X}, where X is its mana value.' }], { sup: ['Legendary'], more: { row: { oracle_text: 'Each Sliver creature card in your graveyard has encore {X}, where X is its mana value.' } } });
  const sliver = cr('Test Sliver', '{2}', ['Sliver'], [2, 2], [], { more: { qty: 2 } });
  // (its data as the card data holds it: a replacement put_counter, read by read/put_counter.js)
  const mimic = cr('Test Mimic', '{2}', ['Shapeshifter'], [2, 1], [{ kind: 'replacement', effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { types: ['creature'], sub: ['Sliver'], controller: 'you', other: true } } }], text: 'Each other Sliver creature you control enters with an additional +1/+1 counter on it.' }], { more: { row: { oracle_text: 'Each other Sliver creature you control enters with an additional +1/+1 counter on it.' } } });
  const { g: ge, put: pe } = table({ name: 'E', commander: 'Test Gravemother', cards: [Object.assign(mother, { commander: true }), sliver, mimic, mtn] });
  pe('Test Gravemother'); for (let i = 0; i < 3; i++) pe('Mountain');
  pe('Test Sliver', 'graveyard');
  check('Sliver Gravemother: a Sliver card in the graveyard has encore {its mana value}', ge.graveyardKeywordOptions().some(o => o.kind === 'encore' && o.obj.def.name === 'Test Sliver' && o.cost.generic === 2));
  pe('Test Mimic');
  const sl2 = pe('Test Sliver');
  check('"each other Sliver creature you control enters with an additional +1/+1 counter"', (sl2.counters || {})['+1/+1'] === 1, sl2.counters);

  // Crescendo of War counts strife counters on itself, not on the creature it pumps; Mirror Box names.
  const cres = card('Test Crescendo', { mana_cost: '{3}{W}', types: T(['Enchantment']), colors: ['W'], abilities: [{ kind: 'static', applies_to: { types: ['creature'], text: 'attacking', all: true }, effects: [{ op: 'pump', pump: { p: 1, t: 0 }, n: { kind: 'count', of: { text: 'strife counter on this enchantment' } }, duration: 'while_condition' }], text: 'Attacking creatures get +1/+0 for each strife counter on this enchantment.' }] });
  const bear = cr('Test Bear', '{1}{G}', ['Bear'], [2, 2], [], { more: { qty: 3 } });
  const { g: gc, put: pc } = table({ name: 'C', cards: [cres, bear, mtn] });
  const cz = pc('Test Crescendo'); cz.counters = { strife: 3 }; const b1 = gc.bf.find(o => o.def.name === 'Test Bear') || pc('Test Bear');
  b1.attacking = true; gc.dirty();
  check('Crescendo of War: +1/+0 per strife counter on the enchantment (3)', gc.chars(b1).power === 5, gc.chars(b1));
  const b2 = gc.you.library.find(o => o.def.name === 'Test Bear'); gc.move(b2, 'battlefield'); gc.flush();
  check('"with the same name as that creature" (Mirror Box): matches a namesake, not another creature', F.matches(gc, { text: 'with the same name as that creature' }, b2, b1) && !F.matches(gc, { text: 'with the same name as that creature' }, cz, b1));

  // "Target land you control becomes a 3/3 creature with haste until end of turn. It's still a land."
  {
    const { g: gl, put: pl } = table({ name: 'L', cards: [bear, mtn] });
    const land = pl('Mountain');
    const ctx = { src: land };
    check('a plain land is not a creature', !gl.isCreature(land));
    const eff = { op: 'set_pt', pump: { p: 3, t: 3 }, target: { who: 'you', object: { types: ['land'], controller: 'you' }, n_targets: 1 }, text: 'Target land you control becomes a 3/3 Elemental creature with haste until end of turn. It\'s still a land.' };
    E.shapeOp(gl, eff, ctx);
    check('"target land you control becomes a 3/3 … with haste": the land is a 3/3 haste creature', gl.isCreature(land) && gl.chars(land).power === 3 && gl.chars(land).toughness === 3 && gl.chars(land).keywords.has('haste'));
    gl.turnKey = 'later'; if (gl.table) gl.table.round += 1; gl.dirty();
    check('…and only until end of turn', !gl.isCreature(land));
  }
  // Starnheim Aspirant: "Angel spells you cast cost {2} less to cast if you had another Angel enter … this turn" — the condition the extraction drops.
  {
    const asp = cr('Test Aspirant', '{2}{W}', ['Human', 'Cleric'], [2, 2], [{ kind: 'static', effects: [{ op: 'cost_reduction', n: { kind: 'fixed', value: 2 }, target: { who: 'you' }, text: 'Angel spells you cast cost {2} less to cast.' }], applies_to: { sub: ['Angel'] }, text: 'Angel spells you cast cost {2} less to cast.' }],
      { colors: ['W'], more: { row: { oracle_text: 'Angel spells you cast cost {2} less to cast if you had another Angel enter the battlefield under your control this turn.' } } });
    const angel = cr('Test Angel', '{3}{W}', ['Angel'], [3, 3], [], { colors: ['W'], more: { qty: 2 } });
    const { g: ga, put: pa, find: fa } = table({ name: 'A', cards: [asp, angel, mtn] });
    pa('Test Aspirant');
    const a1 = fa('Test Angel');
    check('Aspirant: no Angel entered this turn — full price', ga.spellCost(a1, 'hand').generic === 3);
    const a2 = pa('Test Angel'); void a2;
    check('…another Angel entered this turn — {2} less', ga.spellCost(fa('Test Angel'), 'hand').generic === 1);
  }
  // Magda: "Whenever a Dwarf you control becomes tapped, create a Treasure token." — tapped to attack or for a {T} cost.
  {
    const magda = cr('Test Magda', '{1}{R}', ['Dwarf'], [2, 1], [{ kind: 'triggered', trigger: { event: 'becomes_tapped', subject: { sub: ['Dwarf'], controller: 'you' }, controller_scope: 'you' }, effects: [{ op: 'create_token', token: { name: 'Treasure', types: 'Artifact — Treasure', predefined: true, abilities_text: '{T}, Sacrifice this artifact: Add one mana of any color.' }, target: { who: 'you' } }], text: 'Whenever a Dwarf you control becomes tapped, create a Treasure token.' }]);
    const { g: gm, put: pm } = table({ name: 'M', cards: [magda, bear, mtn] });
    const m = pm('Test Magda'); pm('Test Bear');
    const treas = () => gm.bf.filter(o => o.isToken && /Treasure/.test(o.def.name)).length;
    m.tapped = true; gm.tappedNow([m]); gm.flush();
    check('Magda: a Dwarf becoming tapped makes a Treasure', treas() === 1);
    const b = gm.bf.find(o => o.def.name === 'Test Bear'); b.tapped = true; gm.tappedNow([b]); gm.flush();
    check('…a non-Dwarf does not', treas() === 1);
  }
  // A blink of your own commander (Displacer Kitten, Planar Incision): it goes to exile and comes back, not to the command zone.
  {
    const { g: gk, put: pk } = table({ name: 'K', cards: [bear, mtn] });
    const cmd = pk('Test Bear'); cmd.isCommander = true;
    E.run(gk, [{ op: 'exile', target: { who: 'you', object: { controller: 'you', types: ['permanent'] }, n_targets: 1 }, zone_to: 'exile', text: 'exile up to one target nonland permanent you control' },
      { op: 'reanimate', zone_from: 'exile', zone_to: 'battlefield', target: { who: 'you', object: { zone: 'exile', text: 'that card' }, n_targets: 1 }, text: 'then return that card to the battlefield under its owner\'s control' }], { src: cmd });
    check('blinking your commander: back on the battlefield, not in the command zone', cmd.zone === 'battlefield');
    E.run(gk, [{ op: 'exile', target: { who: 'you', object: { controller: 'you', types: ['permanent'] }, n_targets: 1 }, zone_to: 'exile', text: 'exile target permanent you control' }], { src: cmd });
    gk.sba();      // 903.9a: in exile until the state-based check, then its owner may put it into the command zone
    check('…a plain exile: its owner then puts it to the command zone', cmd.zone === 'command');
  }
  // Mox Amber: mana only of colours among your legendary creatures and planeswalkers.
  {
    const amber = card('Test Amber', { mana_cost: '{0}', types: T(['Artifact'], [], ['Legendary']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'any color among legendary creatures and planeswalkers you control', target: { who: 'you' } }], text: '{T}: Add one mana of any color among legendary creatures and planeswalkers you control.' }] });
    const leg = cr('Test Legend', '{1}{G}', ['Elf'], [2, 2], [], { colors: ['G'], sup: ['Legendary'] });
    const { g: gx, put: px } = table({ name: 'X', cards: [amber, leg, mtn] });
    px('Test Amber');
    const amberMana = () => gx.sources().filter(s => s.obj.def.name === 'Test Amber').flatMap(s => s.units).join('');
    check('Mox Amber with no legendary creature: no mana', amberMana() === '');
    px('Test Legend');
    check('…with a green legend: green', amberMana() === 'G');
  }
  // "Amass Slivers 2" split by the extraction into "if you don't control an Army, create a 0/0" + two counters (Lazotep Sliver).
  {
    const { g: ga2, put: pa2 } = table({ name: 'AM', cards: [bear, mtn] });
    const src = pa2('Test Bear');
    E.run(ga2, [{ op: 'branch', condition: { text: "If you don't control an Army" }, sub: [{ op: 'create_token', token: { name: 'Sliver Army', types: 'Creature — Army Sliver', pt: '0/0', colors: ['B'] }, text: 'create a 0/0 black Sliver Army creature token first' }], text: 'amass Slivers 2' },
      { op: 'put_counter', n: { kind: 'fixed', value: 2 }, counter_kind: '+1/+1', target: { who: 'you', object: { sub: ['Army'] } }, text: 'put two +1/+1 counters on an Army you control' }], { src, trigger: true });
    ga2.flush();
    const army = ga2.bf.find(o => o.def.subLc.includes('army'));
    check('amass Slivers 2 (split): a 2/2 Sliver Army survives', !!army && ga2.chars(army).power === 2 && army.def.subLc.includes('sliver'), army && ga2.chars(army));
  }
  // Towering Titan: "X is the total toughness of other creatures you control".
  {
    const { g: gt, put: pt2 } = table({ name: 'TT', cards: [bear, mtn] });
    const b1 = pt2('Test Bear');
    check('"the total toughness of other creatures you control"', F.quantity(gt, { kind: 'variable', formula: 'the total toughness of other creatures you control' }, { src: null }) === gt.chars(b1).toughness);
  }
  // Rite of Replication: "create a token that's a copy of target creature" written as a token named "Copy".
  {
    const { g: gr, put: pr } = table({ name: 'RR', cards: [bear, mtn] });
    pr('Test Bear');
    E.run(gr, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Copy', types: 'Creature', predefined: false }, target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: "Create a token that's a copy of target creature." }], { src: null, spell: true });
    gr.flush();
    check('a "Copy" token is a copy of the creature, not a 0/0 that dies', gr.bf.filter(o => o.isToken && o.def.name === 'Test Bear').length === 1);
  }
  // The Enduring cycle: back from the graveyard as an enchantment, not a creature; not again when it dies as one.
  {
    const endur = cr('Test Enduring', '{1}{G}{G}', ['Elk', 'Glimmer'], [3, 3], [{ kind: 'triggered', trigger: { event: 'dies', subject: { or_self: true }, controller_scope: 'you', condition: { text: 'if it was a creature' } }, effects: [{ op: 'reanimate', target: { who: 'you', object: { or_self: true, zone: 'graveyard' } }, zone_from: 'graveyard', zone_to: 'battlefield', text: "return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)" }], text: "When this dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment." }], { colors: ['G'] });
    const { g: ge, put: pe } = table({ name: 'EN', cards: [endur, mtn] });
    const en = pe('Test Enduring');
    ge.destroy ? ge.destroy(en) : ge.move(en, 'graveyard'); ge.flush();
    check('Enduring: dies, comes back as a non-creature enchantment', en.zone === 'battlefield' && !ge.isCreature(en), en.zone);
    ge.move(en, 'graveyard'); ge.flush();
    check('…and stays in the graveyard when it dies as the enchantment', en.zone === 'graveyard', en.zone);
  }
  // Shang-Chi: a summoning-sick creature can pay {T}.
  const shang = cr('Test Shang', '{1}{G}', ['Human'], [2, 2], [], { more: { row: { oracle_text: 'You may activate abilities of creatures you control as though those creatures had haste.' } } });
  const { g: gh, put: ph } = table({ name: 'H', cards: [shang, bear, mtn] });
  const fresh = ph('Test Bear', 'battlefield', false);
  check('a summoning-sick creature cannot pay {T}…', !gh.canTapForCost(fresh));
  ph('Test Shang');
  check('…but can with "activate abilities … as though those creatures had haste"', gh.canTapForCost(fresh));
}

console.log('night batch 2: this-turn logs, incubate, suspend, dice, second card');
{
  const F = require('../engine2/sim/filter');
  const E = require('../engine2/sim/effects');
  const bear = card('Test Bear', { mana_cost: '{1}{G}', types: T(['Creature'], ['Bear']), colors: ['G'], pt: { power: '2', toughness: '2' } }, { qty: 3 });
  const mtn = card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']) }, { qty: 10 });
  const { g, put } = table({ name: 'B2', cards: [bear, mtn] });
  const b1 = put('Test Bear');
  const c = text => F.condition(g, { text }, { src: b1 });
  check('"if another Bear entered the battlefield under your control this turn": not for itself', c('if another Bear entered the battlefield under your control this turn') === false);
  const b2 = put('Test Bear');
  check('…true once a second Bear entered', c('if another Bear entered the battlefield under your control this turn') === true);
  check('"if a Bear died under your control this turn": not yet', c('if a Bear died under your control this turn') === false);
  g.move(b2, 'graveyard'); g.flush();
  check('…true after one died', c('if a Bear died under your control this turn') === true);
  // Incubate: "{2}: Transform this artifact" makes a 0/0 Phyrexian artifact creature with its counters; its death counts as a Phyrexian's.
  const inc = g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Incubator', types: 'Artifact — Incubator', abilities_text: '{2}: Transform this artifact. It transforms into a 0/0 Phyrexian artifact creature.' }), {});
  g.addCounter(inc, '+1/+1', 3);
  check('an Incubator token is not a creature, and its transform is read', !g.isCreature(inc) && inc.def.abilities.some(a => (a.effects || []).some(e => e.op === 'incubate_flip')));
  E.run(g, [{ op: 'incubate_flip' }], { src: inc });
  check('…transformed: a 3/3 creature', g.isCreature(inc) && g.chars(inc).power === 3);
  g.move(inc, 'graveyard'); g.flush();
  check('…and when it dies, "if a Phyrexian died under your control this turn"', c('if a Phyrexian died under your control this turn') === true);
  // Jhoira: "{2}, Exile a nonland card from your hand: Put four time counters on the exiled card. If it doesn't have suspend, it gains suspend."
  {
    const jh = card('Test Jhoira', { mana_cost: '{1}{U}{R}', types: T(['Creature'], ['Human', 'Wizard'], ['Legendary']), colors: ['U', 'R'], pt: { power: '3', toughness: '3' }, abilities: [{ kind: 'activated', cost: { mana: '{2}', other: 'Exile a nonland card from your hand' }, effects: [
      { op: 'put_counter', counter_kind: 'time', n: { kind: 'fixed', value: 4 }, target: { who: 'you', object: { zone: 'exile' } }, text: 'Put four time counters on the exiled card.' },
      { op: 'branch', condition: { text: "If it doesn't have suspend" }, sub: [{ op: 'grant_ability', keyword: 'suspend' }], text: "If it doesn't have suspend, it gains suspend." }], text: "{2}, Exile a nonland card from your hand: Put four time counters on the exiled card. If it doesn't have suspend, it gains suspend." }] });
    const big = card('Test Colossus', { mana_cost: '{9}', types: T(['Creature'], ['Golem']), pt: { power: '9', toughness: '9' } });
    const { g: gj, put: pj, find: fj } = table({ name: 'JH', cards: [jh, big, mtn] });
    pj('Mountain'); pj('Mountain');
    const j = pj('Test Jhoira'); const col = fj('Test Colossus'); gj.move(col, 'hand');
    const rec = j.def.activated[0], info = gj.activatable(j, rec);
    check('Jhoira: a nine-drop in hand can be suspended', !!info);
    if (info) gj.activate(j, rec, info);
    check('…exiled with four time counters, waiting to be cast free', col.zone === 'exile' && (col.counters || {}).time === 4 && gj.suspendedNow(col), [col.zone, col.counters]);
  }
  // Dice: "{4}, {T}: Roll a six-sided die" with "whenever you roll a 4 or higher, create a 3/3 Robot" (Mr. House).
  {
    const house = card('Test House', { mana_cost: '{3}{R}{W}{B}', types: T(['Creature'], ['Human'], ['Legendary']), colors: ['R', 'W', 'B'], pt: { power: '0', toughness: '4' }, abilities: [
      { kind: 'triggered', trigger: { event: 'counter_placed', controller_scope: 'you', condition: { text: 'Whenever you roll a 4 or higher' } }, effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Robot', types: 'Artifact Creature', pt: '3/3' }, target: { who: 'you' } }], text: 'Whenever you roll a 4 or higher, create a 3/3 colorless Robot artifact creature token.' }] });
    const { g: gd, put: pd } = table({ name: 'DI', cards: [house, mtn] });
    pd('Test House');
    let robots = 0, rolls = [];
    for (let i = 0; i < 12; i++) { const ctx = { src: null }; E.run(gd, [{ op: 'reveal', target: { who: 'you' }, text: 'Roll a six-sided die.' }], ctx); gd.flush(); rolls = rolls.concat(ctx.dice || []); }
    robots = gd.bf.filter(o => o.def.name === 'Robot').length;
    check('rolling a d6: one die each time; a Robot for each 4 or higher', rolls.length === 12 && robots === rolls.filter(r => r >= 4).length, [rolls.join(','), robots]);
    const ctx2 = { src: null, dice: [1, 2, 3, 6, 6] };
    check('"for each even result" counts the even dice', F.quantity(gd, { kind: 'variable', formula: 'for each even result' }, ctx2) === 3);
  }
  // Millikin: "{T}, Mill a card: Add {C}." — a mana source that mills when used.
  {
    const mk = card('Test Millikin', { mana_cost: '{2}', types: T(['Artifact', 'Creature'], ['Construct']), pt: { power: '0', toughness: '1' }, abilities: [{ kind: 'mana', cost: { tap: true, other: 'Mill a card' }, effects: [{ op: 'add_mana', mana: '{C}' }], text: '{T}, Mill a card: Add {C}.' }] });
    const { g: gm, put: pm } = table({ name: 'MK', cards: [mk, card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']) }, { qty: 30 })] });
    pm('Test Millikin');
    const src = gm.sources().find(x => x.obj.def.name === 'Test Millikin');
    check('Millikin is a mana source', !!src);
    const gy0 = gm.you.graveyard.length; if (src && src.extra) src.extra();
    check('…that mills a card when used', gm.you.graveyard.length === gy0 + 1);
  }
  // Heroic and Feather: only a spell that targets the creature (or a creature you control) triggers them;
  // Feather's spells go to exile as they resolve and come back to hand at the end step.
  {
    const { Table } = require('../engine2/sim/table');
    const fe = card('Test Feather', { mana_cost: '{R}{W}{U}', types: T(['Creature'], ['Sphinx'], ['Legendary']), colors: ['R', 'W', 'U'], pt: { power: '3', toughness: '4' }, abilities: [{ kind: 'triggered', trigger: { event: 'cast_spell', subject: { types: ['instant', 'sorcery'], controller: 'you', text: 'that targets a creature you control' }, controller_scope: 'you' }, effects: [
      { op: 'exile', zone_from: 'stack', zone_to: 'exile', text: 'exile that card instead of putting it into your graveyard as it resolves' },
      { op: 'bounce', zone_from: 'exile', zone_to: 'hand', duration: 'eot', text: 'If you do, return it to your hand at the beginning of the next end step.' }],
      text: 'Whenever you cast an instant or sorcery spell that targets a creature you control, exile that card instead of putting it into your graveyard as it resolves. If you do, return it to your hand at the beginning of the next end step.' }] });
    const hero = card('Test Phalanx', { mana_cost: '{W}{W}', types: T(['Creature'], ['Human', 'Soldier']), colors: ['W'], pt: { power: '1', toughness: '1' }, abilities: [{ kind: 'triggered', keyword: null, trigger: { event: 'cast_spell', controller_scope: 'you' }, effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { types: ['creature'], controller: 'you', all: true } } }], text: 'Heroic — Whenever you cast a spell that targets Test Phalanx, put a +1/+1 counter on each creature you control.' }] });
    const pump = card('Test Pump', { mana_cost: '{W}', types: T(['Instant']), colors: ['W'], abilities: [{ kind: 'static', effects: [{ op: 'pump', pump: { p: 2, t: 2 }, duration: 'eot', target: { who: 'you', object: { types: ['creature'], controller: 'you' }, n_targets: 1 } }], text: 'Target creature you control gets +2/+2 until end of turn.' }] });
    const shock = card('Test Ping', { mana_cost: '{R}', types: T(['Instant']), colors: ['R'], abilities: [{ kind: 'static', effects: [{ op: 'damage', n: { kind: 'fixed', value: 1 }, target: { who: 'each_opponent' } }], text: 'Test Ping deals 1 damage to each opponent.' }] });
    const plains = card('Plains', { types: T(['Land'], ['Plains'], ['Basic']) }, { qty: 20 });
    const fx = { name: 'FH', cards: [fe, hero, pump, shock, plains, card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']) }, { qty: 10 })] };
    const seats = [0, 1].map(i => ({ deck: sim.loadDeck(fx), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
    const t = new Table(seats, { rng: sim.mulberry32(4), trace: true });
    for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
    t.active = t.games[0];
    const g = t.games[0];
    const take = n => g.you.library.find(o => o.def.name === n);
    for (let i = 0; i < 3; i++) g.move(take('Plains'), 'battlefield'); g.move(take('Mountain'), 'battlefield');
    const ph = take('Test Phalanx'); g.move(ph, 'battlefield'); g.move(take('Test Feather'), 'battlefield'); g.flush();
    const sp = take('Test Ping'); g.move(sp, 'hand'); g.cast(sp, g.castable(sp, 'hand')); t.settle(); g.flush();
    check('heroic: a spell that targets nothing does not trigger it', !(ph.counters && ph.counters['+1/+1']));
    check('Feather: a spell that targets no creature goes to the graveyard', sp.zone === 'graveyard', sp.zone);
    const pu = take('Test Pump'); g.move(pu, 'hand'); g.cast(pu, g.castable(pu, 'hand')); t.settle(); g.flush();
    check('Feather: a spell that targets your creature is exiled as it resolves', pu.zone === 'exile', pu.zone);
    for (const f of g.endStep.splice(0)) f();
    check('…and is back in hand at the end step', pu.zone === 'hand', pu.zone);
  }
  // Omniscience: spells from hand cost nothing.
  {
    const om = card('Test Omni', { mana_cost: '{7}{U}{U}{U}', types: T(['Enchantment']), colors: ['U'] }, { row: { oracle_text: 'You may cast spells from your hand without paying their mana costs.' } });
    const big = card('Test Colossus', { mana_cost: '{9}', types: T(['Creature'], ['Golem']), pt: { power: '9', toughness: '9' } });
    const { g: gw, put: pw, find: fw } = table({ name: 'OM', cards: [om, big, mtn] });
    const c = fw('Test Colossus'); gw.move(c, 'hand');
    check('without Omniscience a nine-drop costs 9', gw.spellCost(c, 'hand').generic === 9);
    pw('Test Omni');
    check('…with it, nothing', gw.spellCost(c, 'hand').generic === 0 && gw.spellCost(c, 'hand').pips.length === 0);
  }
  // Mirari's Wake: lands make double.
  {
    const wake = card('Test Wake', { mana_cost: '{3}{G}{W}', types: T(['Enchantment']), colors: ['G', 'W'] }, { row: { oracle_text: 'Creatures you control get +1/+1.\nWhenever you tap a land for mana, add one mana of any type that land produced.' } });
    const { g: gk, put: pk } = table({ name: 'WK', cards: [wake, mtn] });
    pk('Mountain'); pk('Mountain');
    check('two Mountains: 2 mana', gk.available() === 2);
    pk('Test Wake');
    check('…with Mirari\'s Wake: 4', gk.available() === 4, gk.available());
  }
  // Land Auras and "tapped for mana" rules (Utopia Sprawl, Wild Growth, Fertile Ground, Mirari's Wake, Mana Reflection):
  // the Aura is cast onto a land and stays there, never taps, and its mana comes with the land's.
  {
    const sy = fixture('sythis-enchantress');
    const { g: gu, put: pu, find: fu } = table(sy, { chooseColor: () => 'U' });
    const f1 = pu('Forest'); pu('Plains');
    const sprawl = fu('Utopia Sprawl'); gu.move(sprawl, 'hand');
    const info = gu.castable(sprawl, 'hand');
    check('Utopia Sprawl with a Forest in play: castable', !!info);
    gu.cast(sprawl, info); gu.flush();
    check('…enters attached to the Forest, the colour chosen as it enters (blue)', sprawl.zone === 'battlefield' && sprawl.attachedTo === f1 && sprawl.chosenColor === 'U', { zone: sprawl.zone, on: sprawl.attachedTo && sprawl.attachedTo.def.name, c: sprawl.chosenColor });
    check('…the Aura is not a mana source of its own (it never taps)', !gu.sources().some(x => x.obj === sprawl) && !sprawl.tapped);
    f1.tapped = false; gu.bf.forEach(o => { if (o.def.isLand) o.tapped = false; }); gu.you.pool = []; gu.dirty();
    const sF = gu.sources().find(x => x.obj === f1);
    check('…the enchanted Forest makes {G} plus one blue', !!sF && sF.units.join() === 'G,U', sF && sF.units);
    const plan = gu.planPay(parseCost('{G}')); gu.pay(Object.assign({}, plan, { tap: [f1.id], poolAfter: ['U'] }));
    check('…tapped to pay {G}: the blue floats in the pool at once, the Aura stays untapped', f1.tapped && !sprawl.tapped && gu.you.pool.join() === 'U', { pool: gu.you.pool, aura: sprawl.tapped });
    f1.tapped = false; gu.you.pool = []; gu.dirty();
    check('…untapped (an Arbor Elf) and tapped again: the bonus again', (gu.sources().find(x => x.obj === f1) || { units: [] }).units.join() === 'G,U');
    gu.move(f1, 'graveyard'); gu.flush();
    check('…the Forest leaves: the Aura enchants nothing and adds nothing', !sprawl.attachedTo && gu.available() === 1, { on: !!sprawl.attachedTo, avail: gu.available() });
  }
  {
    const sy = fixture('sythis-enchantress');
    const { g: gw, put: pw, find: fw } = table(sy);
    const pl = pw('Plains'); pw('Forest');
    const wg = fw('Wild Growth'); gw.move(wg, 'hand'); gw.cast(wg, gw.castable(wg, 'hand')); gw.flush();
    gw.bf.forEach(o => { if (o.def.isLand) o.tapped = false; }); gw.you.pool = []; gw.dirty();
    check('Wild Growth on a Plains (Enchant land): {W} plus {G}', wg.attachedTo === pl && (gw.sources().find(x => x.obj === pl) || { units: [] }).units.join() === 'W,G', gw.sources().map(x => x.units));
    const fg = fw('Fertile Ground'); gw.move(fg, 'battlefield'); fg.attachedTo = pl; gw.dirty();
    const u = (gw.sources().find(x => x.obj === pl) || { units: [] }).units;
    check('Fertile Ground as well: one more mana of any colour (the payer picks)', u.length === 3 && u[2].length > 1 && u[2].includes('G') && u[2].includes('W'), u);
  }
  {
    const sy = fixture('sythis-enchantress');
    const { g: gm, put: pm } = table(sy);
    pm('Forest'); pm('Plains');
    check('two lands: 2 mana', gm.available() === 2);
    pm("Mirari's Wake");
    check("Mirari's Wake (the card's own rule): each land makes one more of a type it made → 4", gm.available() === 4, gm.available());
    const refl = card('Test Reflection', { mana_cost: '{4}{G}{G}', types: T(['Enchantment']), colors: ['G'], abilities: [{ kind: 'replacement', effects: [{ op: 'add_mana', n: { kind: 'variable', formula: 'twice as much of that mana' } }], text: 'If you tap a permanent for mana, it produces twice as much of that mana instead.' }] });
    const fo2 = card('Forest', { types: T(['Land'], ['Forest'], ['Basic']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G' }], text: '{T}: Add {G}.' }] }, { qty: 5 });
    const { g: gr, put: pr } = table({ name: 'MR', cards: [refl, fo2] });
    const f = pr('Forest');
    check('one Forest: {G}', gr.sources().find(x => x.obj === f).units.join() === 'G');
    pr('Test Reflection');
    check('Mana Reflection: the Forest makes {G}{G}', gr.sources().find(x => x.obj === f).units.join() === 'G,G', gr.sources().find(x => x.obj === f).units);
  }
  // "One mana of any type that land produced" is the type it made on that tap: a {W}-or-{U} land makes {W}{W} or {U}{U}, never {W}{U}.
  {
    const dual = card('Test Dual', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: '{W} or {U}' }], text: '{T}: Add {W} or {U}.' }] });
    const wake = card('Test Wake', { mana_cost: '{3}{G}{W}', types: T(['Enchantment']), colors: ['G', 'W'] }, { row: { oracle_text: 'Whenever you tap a land for mana, add one mana of any type that land produced.' } });
    const { g: gd, put: pd } = table({ name: 'DU', cards: [dual, wake] });
    const d = pd('Test Dual'); pd('Test Wake');
    const u = gd.sources().find(x => x.obj === d).units;
    check("Mirari's Wake on a {W}/{U} land: two of one colour", u.length === 2 && u[0] === u[1] && /^[WU]$/.test(u[0]), u);
    check('…pays {W}{W}, and pays {U}{U}', !!gd.planPay(parseCost('{W}{W}')) && !!gd.planPay(parseCost('{U}{U}')));
    check('…but not {W}{U} (one tap is one type)', !gd.planPay(parseCost('{W}{U}')));
    const refl = card('Test Reflection', { mana_cost: '{4}{G}{G}', types: T(['Enchantment']), colors: ['G'] }, { row: { oracle_text: 'If you tap a permanent for mana, it produces twice as much of that mana instead.' } });
    const { g: gr, put: pr } = table({ name: 'DR', cards: [dual, refl] });
    pr('Test Dual'); pr('Test Reflection');
    check('Mana Reflection on a {W}/{U} land: {W}{W} or {U}{U}, not {W}{U}', !!gr.planPay(parseCost('{U}{U}')) && !gr.planPay(parseCost('{W}{U}')));
  }
  // Extraplanar Lens: imprint a land; lands with that name make one more of the type they made.
  {
    const lens = card('Test Lens', { mana_cost: '{3}', types: T(['Artifact']), abilities: [
      { kind: 'triggered', trigger: { event: 'etb', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'exile', target: { who: 'you', object: { types: ['land'], controller: 'you' }, n_targets: 1 }, text: 'you may exile target land you control' }], text: 'Imprint — When this artifact enters, you may exile target land you control.' },
      { kind: 'triggered', trigger: { event: 'tapped_for_mana', subject: { types: ['land'], text: 'land with the same name as the exiled card' }, controller_scope: 'any' }, effects: [{ op: 'add_mana', target: { who: 'controller' }, text: 'its controller adds one mana of any type that land produced' }], text: 'Whenever a land with the same name as the exiled card is tapped for mana, its controller adds one mana of any type that land produced.' }] });
    const fo = card('Forest', { types: T(['Land'], ['Forest'], ['Basic']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'G' }], text: '{T}: Add {G}.' }] }, { qty: 20 });
    const pl = card('Plains', { types: T(['Land'], ['Plains'], ['Basic']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'W' }], text: '{T}: Add {W}.' }] }, { qty: 3 });
    const { g: gl, put: pl2 } = table({ name: 'LE', cards: [lens, fo, pl] });
    const f1 = pl2('Forest'); pl2('Forest'); const p1 = pl2('Plains');
    pl2('Test Lens'); gl.flush();
    const lensObj = gl.bf.find(o => o.def.name === 'Test Lens');
    check('Extraplanar Lens imprints a Forest (the name it has most of) as it enters', lensObj.imprinted && lensObj.imprinted.def.name === 'Forest' && lensObj.imprinted.zone === 'exile', lensObj.imprinted && lensObj.imprinted.def.name);
    const left = gl.bf.find(o => o.def.name === 'Forest');
    check('…a Forest then makes {G}{G}; a Plains still {W}', gl.sources().find(x => x.obj === left).units.join() === 'G,G' && gl.sources().find(x => x.obj === p1).units.join() === 'W', gl.sources().map(x => x.obj.def.name + ':' + x.units.join('')));
  }
  // "Sacrifice a creature or discard a card" (Bone Shards): one of the two, never both; the cheaper one.
  {
    const shards = card('Test Shards', { mana_cost: '{B}', types: T(['Sorcery']), colors: ['B'], costs: { additional: [{ kind: 'sacrifice', n: null, what: { types: ['creature'], controller: 'you' }, text: 'sacrifice a creature or discard a card' }, { kind: 'discard', n: 1, text: 'sacrifice a creature or discard a card' }], alternative: [] },
      abilities: [{ kind: 'static', effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'You gain 1 life.' }] });
    const sw = card('Swamp', { types: T(['Land'], ['Swamp'], ['Basic']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: 'B' }], text: '{T}: Add {B}.' }] }, { qty: 20 });
    const ogre = card('Test Ogre', { mana_cost: '{4}{B}', types: T(['Creature'], ['Ogre']), colors: ['B'], pt: { power: '5', toughness: '5' } });
    const run = (bf, hand) => {
      const { g, put, find } = table({ name: 'BS', cards: [shards, sw, ogre] });
      for (const n of bf) put(n);
      for (const n of hand) { const o = find(n); g.move(o, 'hand'); }
      const o = find('Test Shards'); g.move(o, 'hand');
      const info = g.castable(o, 'hand');
      if (info) { g.cast(o, info); g.flush(); }
      return { g, info, ogre: g.bf.concat(g.you.graveyard, g.you.hand).find(x => x.def.name === 'Test Ogre'), hand: g.you.hand.length };
    };
    const a = run(['Swamp', 'Test Ogre'], []);
    check('Bone Shards with a creature and an empty hand: castable, the creature is sacrificed', !!a.info && a.ogre.zone === 'graveyard');
    const b = run(['Swamp'], ['Swamp']);
    check('…with no creature and a card in hand: castable, the card is discarded (not both)', !!b.info && b.hand === 0 && b.g.you.graveyard.some(x => x.def.name === 'Swamp'));
    const c = run(['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Test Ogre'], ['Swamp']);
    check('…with both: one is paid, the cheaper (a spare land, the Ogre stays)', !!c.info && c.ogre.zone === 'battlefield' && c.hand === 0, { ogre: c.ogre.zone, hand: c.hand });
    const d = run(['Swamp'], []);
    check('…with neither: not castable', !d.info);
  }
  // "As long as you've completed a dungeon, this creature has double strike" (Gloom Stalker).
  {
    const gs = card('Test Stalker', { mana_cost: '{2}{W}', types: T(['Creature'], ['Dwarf', 'Ranger']), colors: ['W'], pt: { power: '2', toughness: '3' }, abilities: [{ kind: 'static', effects: [{ op: 'grant_keyword', keyword: 'double strike', duration: 'while_condition', condition: { text: "As long as you've completed a dungeon" } }], text: "As long as you've completed a dungeon, this creature has double strike." }] });
    const { g, put } = table({ name: 'GS', cards: [gs, mtn] });
    const o = put('Test Stalker');
    check('Gloom Stalker: no double strike before a dungeon is completed', !g.hasKw(o, 'double strike'));
    g.dungeonsDone = 1; g.dirty();
    check('…double strike once one is', g.hasKw(o, 'double strike'));
  }
  // Shared Animosity: +1/+0 for each other attacker sharing a creature type.
  {
    const kn = card('Test Knight', { mana_cost: '{1}{W}', types: T(['Creature'], ['Human', 'Knight']), colors: ['W'], pt: { power: '2', toughness: '2' } }, { qty: 3 });
    const { g: ga, put: pa } = table({ name: 'SA', cards: [kn, mtn] });
    const k1 = pa('Test Knight'), k2 = pa('Test Knight'), k3 = pa('Test Knight');
    ga.combat = { attackers: [k1, k2, k3] };
    E.run(ga, [{ op: 'repeat_for_each', n: { kind: 'count', of: { types: ['creature'], controller: 'you', other: true, text: 'other attacking creature that shares a creature type with it' } }, sub: [{ op: 'pump', pump: { p: 1, t: 0 }, duration: 'eot' }] }], { src: null, trigger: true, evt: { obj: k1 } });
    check('Shared Animosity: an attacking Knight with two other Knights gets +2/+0', ga.chars(k1).power === 4, ga.chars(k1).power);
    ga.combat = null;
  }
  // Ojer Taq: "three times that many of those tokens are created instead".
  {
    const oj = card('Test Ojer', { mana_cost: '{4}{W}{W}', types: T(['Creature'], ['God'], ['Legendary']), colors: ['W'], pt: { power: '6', toughness: '6' }, abilities: [{ kind: 'replacement', replaces: { event: 'token_created', scope: { controller: 'you', types: ['creature'] } }, effects: [{ op: 'create_token', n: { kind: 'variable', formula: 'three times that many' } }], text: 'If one or more creature tokens would be created under your control, three times that many of those tokens are created instead.' }] });
    const { g: go, put: po } = table({ name: 'OJ', cards: [oj, mtn] });
    po('Test Ojer');
    { const ct = require('../engine2/sim').cards.tokenDef, cr = go.tokenMultFor(ct({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1' })), tr = go.tokenMultFor(ct({ name: 'Treasure', types: 'Artifact — Treasure' }));
      check('Ojer Taq: creature tokens tripled, a Treasure not ("creature tokens")', cr === 3 && tr === 1, [cr, tr]); }
  }
  // Squad {2}: paid from spare mana; that many token copies enter with it.
  {
    const sq = card('Test Ganger', { mana_cost: '{2}{R}', types: T(['Creature'], ['Human']), colors: ['R'], pt: { power: '2', toughness: '2' }, costs: { additional: [{ kind: 'other', text: 'Squad {2}' }], alternative: [] },
      abilities: [{ kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you', subject: { or_self: true } }, effects: [{ op: 'create_token', n: { kind: 'variable', formula: 'that many' }, target: { who: 'you' }, token: { name: 'Test Ganger', types: 'Creature', pt: '2/2' }, text: 'create that many tokens that are copies of it' }], text: 'When this creature enters, create that many tokens that are copies of it.' }] });
    const { g: gs, put: ps, find: fs2 } = table({ name: 'SQ', cards: [sq, mtn] });
    for (let i = 0; i < 7; i++) ps('Mountain');
    const o = fs2('Test Ganger'); gs.move(o, 'hand');
    const info = gs.castable(o, 'hand');
    check('Squad {2} with seven lands: castable, paid twice', !!info && info.squad === 2, info && info.squad);
    gs.cast(o, info); gs.flush();
    check('…two token copies enter with it', gs.bf.filter(x => x.def.name === 'Test Ganger').length === 3);
  }
}

console.log('p13 trigger events: exiled, put_into_graveyard, leaves_graveyard, main_phase');
{
  const mk = (name, ev, sub, head) => card(name, { mana_cost: '{2}', types: T(['Enchantment']), abilities: [{ kind: 'triggered', trigger: Object.assign({ event: ev, controller_scope: 'you' }, sub ? { subject: sub } : {}), effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: (head || 'Whenever ' + ev) + ', you gain 1 life.' }] });   // (P27: a leaving head is read from its words)
  const bear = card('Test Bear', { mana_cost: '{1}{G}', types: T(['Creature'], ['Bear']), colors: ['G'], pt: { power: '2', toughness: '2' } }, { qty: 4 });
  const mtn = card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']) }, { qty: 10 });
  const { g, put } = table({ name: 'EV', cards: [mk('Test Exiled', 'exiled', { controller: 'you' }), mk('Test Gy', 'put_into_graveyard', { controller: 'you' }, 'Whenever a card is put into your graveyard from anywhere'), mk('Test Leaves', 'leaves_graveyard', null, 'Whenever one or more cards leave your graveyard'), mk('Test Main', 'main_phase', null, 'At the beginning of your first main phase'), bear, mtn] });
  ['Test Exiled', 'Test Gy', 'Test Leaves', 'Test Main'].forEach(n => put(n));
  const life = () => g.you.life;
  let l0 = life(); const b = put('Test Bear'); g.move(b, 'graveyard'); g.flush();
  check('put_into_graveyard fires (as to_graveyard)', life() > l0);
  l0 = life(); g.move(b, 'exile'); g.flush();
  check('exiled fires; leaves_graveyard fires', life() >= l0 + 2, life() - l0);
  l0 = life(); g.emit('precombat_main'); g.flush();
  check('main_phase fires on the first main phase', life() === l0 + 1);
}

console.log('night batch 3: party, Swarmlord, counters and mana multipliers, Volo, day/night');
{
  const F = require('../engine2/sim/filter');
  const E = require('../engine2/sim/effects');
  const mk = (n, sub) => card('Test ' + n, { mana_cost: '{1}{W}', types: T(['Creature'], sub), colors: ['W'], pt: { power: '1', toughness: '1' } });
  const scales = card('Test Scales', { mana_cost: '{G}', types: T(['Enchantment']), colors: ['G'], abilities: [{ kind: 'replacement', replaces: { event: 'counter_placed', scope: { types: ['creature'], controller: 'you' } }, effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'variable', formula: 'that many plus one' }, target: { who: 'you', object: { types: ['creature'], controller: 'you' } } }], text: 'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.' }] });
  const nyx = card('Test Nyx', { mana_cost: '{4}{G}{G}{G}', types: T(['Creature'], ['Avatar']), colors: ['G'], pt: { power: '5', toughness: '5' } }, { row: { oracle_text: 'Trample\nIf you tap a permanent for mana, it produces three times as much of that mana instead.' } });
  const mtn = card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']) }, { qty: 10 });
  const { g, put } = table({ name: 'B3', cards: [mk('Cleric', ['Human', 'Cleric']), mk('Rogue', ['Elf', 'Rogue']), mk('Warrior', ['Orc', 'Warrior']), mk('Wizard', ['Human', 'Wizard']), mk('Both', ['Human', 'Cleric', 'Wizard']), scales, nyx, mtn] });
  put('Test Cleric'); put('Test Both'); put('Test Rogue');
  check('party: Cleric, Cleric-Wizard, Rogue → 3 (the Cleric-Wizard fills Wizard)', F.partySize(g) === 3, F.partySize(g));
  check('…not a full party yet', F.condition(g, { text: 'if you have a full party' }, {}) === false);
  put('Test Warrior');
  check('…with a Warrior: a full party', F.condition(g, { text: 'if you have a full party' }, {}) === true);
  g.you.commanderCasts = 3;
  check('The Swarmlord: two counters for each commander cast (3 casts → 6)', F.quantity(g, { kind: 'variable', formula: "two +1/+1 counters for each time you've cast your commander from the command zone this game" }, {}) === 6);
  const w = g.bf.find(o => o.def.name === 'Test Warrior');
  put('Test Scales'); g.addCounter(w, '+1/+1', 1);
  check('Hardened Scales: one counter becomes two', w.counters['+1/+1'] === 2, w.counters);
  put('Mountain'); const m0 = g.available();
  put('Test Nyx');
  check('Nyxbloom Ancient: a Mountain makes three', g.available() === m0 * 3, [m0, g.available()]);
  // A lore counter from an effect (Satsuki) reaches the Saga's next chapter.
  {
    const ch = (roman, n) => ({ kind: 'triggered', trigger: { event: 'saga_chapter', condition: { text: roman } }, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: n }, target: { who: 'you' } }], text: roman + ' — You gain ' + n + ' life.' });
    const saga = card('Test Saga', { mana_cost: '{1}{G}', types: T(['Enchantment'], ['Saga']), colors: ['G'], abilities: [ch('I', 1), ch('II', 10), ch('III', 100)] });
    const { g: gs, put: ps } = table({ name: 'SG', cards: [saga, card('Forest', { types: T(['Land'], ['Forest'], ['Basic']) }, { qty: 10 })] });
    const l0 = gs.you.life; const sg = ps('Test Saga');
    const l1 = gs.you.life;
    gs.addCounter(sg, 'lore', 1); gs.flush();
    check('a lore counter from an effect triggers chapter II', gs.you.life === l1 + 10 && sg.counters.lore === 2, [l0, l1, gs.you.life]);
  }
  // Greasefang: "return target Vehicle card … It gains haste. Return it to its owner's hand at the beginning of your next end step."
  {
    const gf = card('Test Greasefang', { mana_cost: '{1}{W}{B}', types: T(['Creature'], ['Rat', 'Pilot'], ['Legendary']), colors: ['W', 'B'], pt: { power: '4', toughness: '3' } });
    const veh = card('Test Vehicle', { mana_cost: '{4}', types: T(['Artifact'], ['Vehicle']), pt: { power: '6', toughness: '6' } });
    const effs = [{ op: 'reanimate', target: { who: 'you', object: { types: ['artifact'], sub: ['Vehicle'], controller: 'you', zone: 'graveyard' }, n_targets: 1 }, zone_from: 'graveyard', zone_to: 'battlefield', text: 'return target Vehicle card from your graveyard to the battlefield' },
      { op: 'grant_keyword', keyword: 'Haste', duration: 'permanent', text: 'It gains haste.' },
      { op: 'bounce', zone_from: 'battlefield', zone_to: 'hand', text: "Return it to its owner's hand at the beginning of your next end step." }];
    const { g: gg, put: pg, find: fg } = table({ name: 'GF', cards: [gf, veh, mtn] });
    const boss = pg('Test Greasefang', 'battlefield', false);
    E.run(gg, effs, { src: boss, trigger: true, abilityText: 'At the beginning of combat on your turn, return target Vehicle card from your graveyard to the battlefield. It gains haste. Return it to its owner\'s hand at the beginning of your next end step.' });
    check('Greasefang with no Vehicle in the graveyard: it neither gains haste nor goes to hand', boss.sick && boss.zone === 'battlefield' && !gg.endStep.length);
    const v = fg('Test Vehicle'); gg.move(v, 'graveyard');
    E.run(gg, effs, { src: boss, trigger: true });
    check('…with one: the Vehicle returns with haste', v.zone === 'battlefield' && gg.hasKw(v, 'haste'));   // a haste grant (P1: a mod, not a cleared summoning-sickness flag)
    for (const f of gg.endStep.splice(0)) f();
    check('…and goes to hand at the end step', v.zone === 'hand' && boss.zone === 'battlefield', [v.zone, boss.zone]);
  }
  // Saheeli's ultimate: a token copy of each artifact you control (never an opponent's permanent), exiled at the end step.
  {
    const rock = card('Test Rock', { mana_cost: '{2}', types: T(['Artifact']) }, { qty: 2 });
    const { g: gh, put: ph } = table({ name: 'SH', cards: [rock, mtn] });
    ph('Test Rock'); ph('Test Rock');
    E.run(gh, [{ op: 'copy_permanent', target: { who: 'you', object: { types: ['artifact'], controller: 'you' } }, text: "For each artifact you control, create a token that's a copy of it. Those tokens gain haste. Exile those tokens at the beginning of the next end step." }], { src: null });
    check("Saheeli's ultimate: one copy of each artifact you control", gh.bf.filter(o => o.isToken && o.def.name === 'Test Rock').length === 2);
    for (const f of gh.endStep.splice(0)) f();
    check('…exiled at the end step', gh.bf.filter(o => o.isToken).length === 0);
  }
  // Volo: the cast creature spell shares no type with your creatures or creature cards in your graveyard.
  const sp = { def: { subLc: ['dragon'], isCreature: true } }, sp2 = { def: { subLc: ['human'], isCreature: true } };
  check('Volo: a Dragon shares no type with these Humans/Elves/Orcs', F.condition(g, { text: "that doesn't share a creature type with a creature you control or a creature card in your graveyard" }, { evt: { obj: sp } }) === true);
  check('…a Human does', F.condition(g, { text: "that doesn't share a creature type with a creature you control or a creature card in your graveyard" }, { evt: { obj: sp2 } }) === false);
}

console.log('two-card loops: detected from semantics (Sanguine Bond + Exquisite Blood; Gravecrawler + Phyrexian Altar + a death drain), the altar loop run as a kill');
{
  const COMBO = require('../engine2/sim/combo');
  const { Table } = require('../engine2/sim/table');
  const bond = card('Test Bond', { mana_cost: '{3}{B}{B}', types: T(['Enchantment']), colors: ['B'], abilities: [
    { kind: 'triggered', trigger: { event: 'lifegain', controller_scope: 'you' }, effects: [{ op: 'lose_life', n: { kind: 'variable', formula: 'that much' }, target: { who: 'target_opponent' } }], text: 'Whenever you gain life, target opponent loses that much life.' }] });
  const blood = card('Test Blood', { mana_cost: '{4}{B}', types: T(['Enchantment']), colors: ['B'], abilities: [
    { kind: 'triggered', trigger: { event: 'lifeloss', controller_scope: 'opponent' }, effects: [{ op: 'gain_life', n: { kind: 'variable', formula: 'that much' }, target: { who: 'you' } }], text: 'Whenever an opponent loses life, you gain that much life.' }] });
  const crawler = card('Test Crawler', { mana_cost: '{B}', types: T(['Creature'], ['Zombie']), colors: ['B'], pt: { power: '2', toughness: '1' }, abilities: [
    { kind: 'static', effects: [{ op: 'play_from_zone', zone_from: 'graveyard', condition: { text: 'as long as you control a Zombie' }, text: 'You may cast this card from your graveyard as long as you control a Zombie.' }], text: 'You may cast this card from your graveyard as long as you control a Zombie.' }] },
    { row: { oracle_text: 'You may cast this card from your graveyard as long as you control a Zombie.' } });
  const altar = card('Test Altar', { mana_cost: '{3}', types: T(['Artifact']), abilities: [{ kind: 'mana', cost: { sacrifice: { types: ['creature'] } }, effects: [{ op: 'add_mana', mana: 'one mana of any color' }], text: 'Sacrifice a creature: Add one mana of any color.' }] });
  const captain = card('Test Captain', { mana_cost: '{1}{U}{B}', types: T(['Creature'], ['Zombie', 'Soldier']), colors: ['U', 'B'], pt: { power: '2', toughness: '2' }, abilities: [
    { kind: 'triggered', trigger: { event: 'dies', subject: { sub: ['Zombie'], controller: 'you', other: true }, controller_scope: 'you' }, effects: [{ op: 'lose_life', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent' } }], text: 'Whenever another Zombie you control dies, target opponent loses 1 life.' }] });
  const sw = card('Swamp', { types: T(['Land'], ['Swamp'], ['Basic']) }, { qty: 20 });
  const both = sim.loadDeck({ name: 'P', cards: [bond, blood, sw] });
  check('Sanguine Bond + Exquisite Blood: a pair plan', COMBO.detectPairs(both).some(p => p.kind === 'pair'));
  check('…but not with only one half', COMBO.detectPairs(sim.loadDeck({ name: 'Q', cards: [bond, sw] })).length === 0);
  const fx = { name: 'Z', cards: [crawler, altar, captain, sw] };
  const pl = COMBO.detectPairs(sim.loadDeck(fx)).find(p => p.kind === 'altar');
  check('Gravecrawler + Phyrexian Altar + a Zombie-death drain: an altar plan', !!pl && pl.recur.name === 'Test Crawler');
  check('…not with an outlet that makes only colourless for a {B} creature', COMBO.detectPairs(sim.loadDeck({ name: 'Z2', cards: [crawler, captain, sw, card('Test Ashnod', { mana_cost: '{3}', types: T(['Artifact']), abilities: [{ kind: 'mana', cost: { sacrifice: { types: ['creature'] } }, effects: [{ op: 'add_mana', mana: 'CC' }], text: 'Sacrifice a creature: Add {C}{C}.' }] })] })).length === 0);
  const seats = [0, 1].map(i => ({ deck: sim.loadDeck(fx), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  const [g, h] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g;
  for (const n of ['Test Altar', 'Test Captain', 'Test Crawler']) { const o = g.you.library.find(c => c.def.name === n); g.move(o, 'battlefield'); o.sick = false; }
  g.move(g.you.library.find(c => c.def.name === 'Swamp'), 'battlefield');
  const plan = COMBO.detectPairs(g.deckRef).find(p => p.kind === 'altar');
  check('ready: the Crawler, the Altar, the Captain (and so a Zombie) in play', COMBO.pairState(g, plan).ready);
  const went = COMBO.goOffAltar(g, plan);
  check('goes off: one real sacrifice drains, then the loop is shortcut to a kill', went && (h.eliminated || h.you.life <= 0), [h.you.life]);
  // online mix 24 Dec: three seats, the first opponent low: each lap's drain resolves before the next is aimed, so once that
  // player is out the rest go to the other (piled up, every one was aimed at the first and fizzled)
  const seats3 = [0, 1, 2].map(i => ({ deck: sim.loadDeck(fx), name: 'Q' + (i + 1), pilot: sim.makePilot({}) }));
  const t3 = new Table(seats3, { rng: sim.mulberry32(5), trace: true });
  const [g3, h3, k3] = t3.games;
  for (const x of t3.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t3.active = g3; h3.you.life = 3;
  for (const n of ['Test Altar', 'Test Captain', 'Test Crawler']) { const o = g3.you.library.find(c => c.def.name === n); g3.move(o, 'battlefield'); o.sick = false; }
  g3.move(g3.you.library.find(c => c.def.name === 'Swamp'), 'battlefield');
  const went3 = COMBO.goOffAltar(g3, COMBO.detectPairs(g3.deckRef).find(p => p.kind === 'altar'));
  check('three seats: the loop kills both opponents, the low one first', went3 && (h3.eliminated || h3.you.life <= 0) && (k3.eliminated || k3.you.life <= 0), [h3.you.life, k3.you.life]);
}

console.log('vocab v7 structured effects: restriction kinds, prevent_damage, change_type, goad, monarch/initiative/venture, regenerate, extra_trigger, choose, dice/coins, granted abilities, mana riders');
{
  const { Table } = require('../engine2/sim/table');
  const E = require('../engine2/sim/effects');
  const R = require('../engine2/sim/rules');
  const cr = (name, p, t, sub, extra) => card(name, Object.assign({ mana_cost: '{1}', types: T(['Creature'], sub || ['Bear']), colors: ['G'], pt: { power: String(p), toughness: String(t) } }, extra || {}), { qty: 3 });
  const st = (effects, text, extra) => Object.assign({ kind: 'static', effects, text }, extra || {});
  // New-form statics carry no effect text: the structure alone has to do the work.
  const sneak = cr('Test Sneak', 2, 1, ['Rogue'], { abilities: [st([{ op: 'restriction', restriction_kind: 'cant_be_blocked', duration: 'while_condition' }], "This creature can't be blocked.", { applies_to: { or_self: true } })] });
  const sneakOld = cr('Test Old Sneak', 2, 1, ['Rogue'], { abilities: [st([{ op: 'restriction', text: "This creature can't be blocked." }], "This creature can't be blocked.")] });
  sneakOld.row = { oracle_text: "This creature can't be blocked." };
  const partial = cr('Test Wall Dodger', 2, 2, ['Rogue'], { abilities: [st([{ op: 'restriction', restriction_kind: 'cant_be_blocked', text: "can't be blocked by Walls" }], "This creature can't be blocked by Walls.", { applies_to: { or_self: true } })] });
  const coward = cr('Test Coward', 3, 3, ['Goblin'], { abilities: [st([{ op: 'restriction', restriction_kind: 'cant_block', duration: 'while_condition' }], "This creature can't block.", { applies_to: { or_self: true } })] });
  const pacifist = cr('Test Pacifist', 4, 4, ['Monk'], { abilities: [st([{ op: 'restriction', restriction_kind: 'cant_attack_or_block' }], "This creature can't attack or block.", { applies_to: { or_self: true } })] });
  const lord = card('Test Shadow Lord', { mana_cost: '{2}', types: T(['Enchantment']), abilities: [st([{ op: 'restriction', restriction_kind: 'cant_be_blocked', target: { who: 'any', object: { types: ['creature'], controller: 'you', all: true, power_cmp: { op: '<=', n: 2 } } } }], "Creatures you control with power 2 or less can't be blocked.")] }, { qty: 2 });
  const ox = Object.assign(cr('Test Ox', 3, 3, ['Ox']), { qty: 12 });
  const tunnel = card('Test Tunnel', { types: T(['Land']), abilities: [{ kind: 'activated', cost: { tap: true, other: 'Sacrifice this land' }, effects: [{ op: 'restriction', restriction_kind: 'cant_be_blocked', target: { who: 'any', n_targets: 1, object: { types: ['creature'], power_cmp: { op: '<=', n: 2 } } }, duration: 'eot' }], text: "{T}, Sacrifice this land: Target creature with power 2 or less can't be blocked this turn." }] }, { qty: 2 });
  const hush = card('Test Hush', { mana_cost: '{W}', types: T(['Enchantment']), abilities: [st([{ op: 'restriction', restriction_kind: 'cant_gain_life', target: { who: 'each_opponent' } }], "Your opponents can't gain life.")] }, { qty: 2 });
  const plat = card('Test Platinum', { mana_cost: '{8}', types: T(['Artifact']), abilities: [st([{ op: 'restriction', restriction_kind: 'cant_lose_life', target: { who: 'you' } }], "Your life total can't change.")] }, { qty: 2 });
  const knot = card('Test Waterknot', { mana_cost: '{1}{U}{U}', types: T(['Enchantment'], ['Aura']), keywords: [{ name: 'Enchant', param: 'creature' }], abilities: [st([{ op: 'restriction', restriction_kind: 'cant_untap', duration: 'while_condition' }], "Enchanted creature doesn't untap during its controller's untap step.", { applies_to: { text: 'enchanted creature' } })] }, { qty: 2 });
  const orb = card('Test Orb', { mana_cost: '{3}', types: T(['Artifact']), abilities: [st([{ op: 'restriction', restriction_kind: 'cant_untap', n: { kind: 'fixed', value: 2 }, duration: 'while_condition', condition: { text: 'As long as this artifact is untapped' } }], "As long as this artifact is untapped, players can't untap more than two permanents during their untap steps.")] }, { qty: 2 });
  const mutation = card('Test Mutation', { mana_cost: '{1}{W}', types: T(['Enchantment'], ['Aura']), keywords: [{ name: 'Enchant', param: 'creature' }], abilities: [st([{ op: 'change_type', becomes: { types: ['artifact', 'creature'], sub: ['Insect'], loses_abilities: true }, duration: 'while_condition' }, { op: 'set_pt', pump: { p: 0, t: 1 }, duration: 'while_condition' }], 'Enchanted creature is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other abilities, card types, and creature types.', { applies_to: { text: 'enchanted creature' } })] }, { qty: 2 });
  const vault = card('Test Vault', { types: T(['Land']), abilities: [{ kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: '{C}' }], text: '{T}: Add {C}.' },
    { kind: 'activated', cost: { mana: '{1}' }, effects: [{ op: 'change_type', becomes: { types: ['creature'], sub: ['all'], in_addition: true }, target: { who: 'you', object: { or_self: true } }, duration: 'eot' }, { op: 'set_pt', pump: { p: 2, t: 2 }, target: { who: 'you', object: { or_self: true } }, duration: 'eot' }], text: "{1}: This land becomes a 2/2 creature with all creature types until end of turn. It's still a land." }] }, { qty: 2 });
  const sedge = cr('Test Sedge Sliver', 2, 2, ['Sliver'], { abilities: [
    st([{ op: 'grant_ability', target: { who: 'any', object: { types: ['creature'], sub: ['Sliver'], all: true } }, granted: { kind: 'static' }, duration: 'while_condition', sub: [{ op: 'pump', pump: { p: 1, t: 1 }, condition: { text: 'as long as you control a Swamp' } }], text: 'This creature gets +1/+1 as long as you control a Swamp.' }], 'All Sliver creatures have "This creature gets +1/+1 as long as you control a Swamp."', { applies_to: { types: ['creature'], sub: ['Sliver'], all: true } }),
    st([{ op: 'grant_ability', target: { who: 'any', object: { types: ['permanent'], sub: ['Sliver'], all: true } }, granted: { kind: 'activated', cost_mana: '{B}' }, sub: [{ op: 'regenerate', target: { who: 'controller', object: { or_self: true } } }], text: '{B}: Regenerate this permanent.' }], 'All Slivers have "{B}: Regenerate this permanent."', { applies_to: { sub: ['Sliver'], types: ['permanent'], all: true } })] });
  const helm = card('Test Helm', { mana_cost: '{1}', types: T(['Artifact'], ['Equipment']), abilities: [st([{ op: 'grant_ability', granted: { kind: 'triggered', event: 'deals_damage' }, sub: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: 'Whenever this creature deals damage to an opponent, draw a card.' }], 'Equipped creature has "Whenever this creature deals damage to an opponent, draw a card."', { applies_to: { text: 'equipped creature' } })] }, { qty: 2 });
  const fangorn = card('Test Fangorn', { mana_cost: '{4}{G}', types: T(['Enchantment']), abilities: [st([{ op: 'restriction', restriction_kind: 'mana_persists', duration: 'while_condition' }], "You don't lose unspent green mana as steps and phases end.")] }, { qty: 2 });
  const panh = card('Test Panharmonicon', { mana_cost: '{4}', types: T(['Artifact']), abilities: [st([{ op: 'extra_trigger', target: { who: 'you', object: { types: ['artifact', 'creature'] } }, condition: { text: 'entering the battlefield causes a triggered ability of a permanent you control to trigger' } }], 'If an artifact or creature entering the battlefield causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.')] }, { qty: 2 });
  const kindred = card('Test Kindred', { mana_cost: '{3}{U}', types: T(['Enchantment']), abilities: [{ kind: 'replacement', replaces: { event: 'etb', scope: { or_self: true } }, effects: [{ op: 'choose', choice: 'creature_type' }], text: 'As this enchantment enters, choose a creature type.' }] }, { qty: 2 });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([sneak, sneakOld, partial, coward, pacifist, lord, ox, tunnel, hush, plat, knot, orb, mutation, vault, sedge, helm, fangorn, panh, kindred]) });
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({}) }));
  const t = new Table(seats, { rng: sim.mulberry32(9), trace: true });
  const [g, h, k] = t.games;
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = g; t.round = 1;
  const put = (gg, name) => { const o = gg.you.library.concat(gg.you.hand).find(x => x.def.name === name); gg.move(o, 'battlefield'); o.sick = false; gg.flush(); return o; };
  const blocker = put(h, 'Test Ox');
  // ── restriction kinds as keywords ──
  const sn = put(g, 'Test Sneak');
  check('cant_be_blocked (new form, no effect text): no blocker can block it', !t.canBlock(h, blocker, g, sn));
  const so = put(g, 'Test Old Sneak');
  check('…old form (text only): still unblockable from the card text', !t.canBlock(h, blocker, g, so));
  const pd = put(g, 'Test Wall Dodger');
  check('…"can\'t be blocked by Walls" is partial: an Ox may block it', t.canBlock(h, blocker, g, pd));
  // P8: the partial kind is read (read/restriction.js blockLimit) and enforced by Table#canBlock: a Wall may not block it.
  check('…and that partial kind is read as "no Walls"', JSON.stringify(require('../engine2/sim/read/restriction').kwsFor(pd.def.statics[0].a.effects[0], pd.def.statics[0].a)) === '["blim:no_walls"]' && (R.classifyStatic(pd.def.statics[0], pd.def.statics[0].a.effects[0]) || {}).kind === 'kw_restriction');
  { const sl = blocker.def.subLc, st = blocker.def.subtypes; blocker.def.subLc = (sl || []).concat('wall'); blocker.def.subtypes = (st || []).concat('Wall'); h.dirty(); g.dirty();
    check('…a Wall may not block it', !t.canBlock(h, blocker, g, pd)); blocker.def.subLc = sl; blocker.def.subtypes = st; h.dirty(); g.dirty(); }
  const cw = put(h, 'Test Coward');
  check('cant_block (new form): it may not block', !t.canBlock(h, cw, g, put(g, 'Test Ox')));
  const pc = put(g, 'Test Pacifist');
  check('cant_attack_or_block: it can neither attack nor block', g.hasKw(pc, 'cant_attack') && !t.canBlock(g, pc, h, blocker));
  const ox1 = g.bf.find(o => o.def.name === 'Test Ox');
  check('…a creature without it still can block', t.canBlock(g, ox1, h, blocker));
  put(g, 'Test Shadow Lord');
  const ox2 = put(g, 'Test Ox'); g.dirty();
  check('lord form: "creatures you control with power 2 or less can\'t be blocked" — the 2/2 Dodger now is', !t.canBlock(h, blocker, g, pd));
  check('…the 3/3 Ox is not', t.canBlock(h, blocker, g, ox2));
  const tun = put(g, 'Test Tunnel');
  const scout = put(g, 'Test Scout');
  const ok = E.run(g, tun.def.activated[0].a.effects, { src: tun, activated: true, abilityText: tun.def.activated[0].a.text });
  check('one-shot cant_be_blocked (Escape Tunnel IR, no effect text): a creature of yours is unblockable this turn', ok && g.bf.filter(o => g.hasKw(o, 'unblockable')).length >= 1);
  const marked = g.bf.filter(o => (o.mods || []).some(m => m.kw === 'unblockable'));
  t.active = h; for (const v of t.games) for (const o of v.bf) if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot'); for (const v of t.games) v.dirty();
  check('…until end of turn', marked.length === 1 && !(marked[0].mods || []).some(m => m.kw === 'unblockable'));
  t.active = g;
  E.run(g, [{ op: 'restriction', restriction_kind: 'cant_block', target: { who: 'any', n_targets: 1, object: { types: ['creature'] } }, duration: 'eot', text: "Target creature can't block this turn." }], { src: scout, spell: true });
  check('one-shot cant_block aims at another player\'s creature', [blocker, cw].concat(k.bf).some(o => o.home && o.home !== g && (o.mods || []).some(m => m.kw === 'cant_block')));
  // ── static player restrictions: read by the table's locks, or logged ──
  const hs = put(g, 'Test Hush');
  check('cant_gain_life ("your opponents can\'t gain life") is read by the table lock', (R.classifyStatic(hs.def.statics[0], hs.def.statics[0].a.effects[0]) || {}).kind === 'read_elsewhere');
  const pl = put(g, 'Test Platinum'); g.audit(pl);
  // P14: "Your life total can't change" is read (restriction.js printed lifeFixed; Game#lifeFrozen): no skip, no loss, no gain
  { const lp = g.you.life; g.loseLife(3); g.gainLife(3);
    check("cant_lose_life (\"your life total can't change\"): read, and the life total does not move", ![...(g.skips.get('Test Platinum') || [])].length && g.you.life === lp, [lp, g.you.life, [...(g.skips.get('Test Platinum') || [])]]); }
  g.move(pl, 'graveyard'); g.flush();
  const knot0 = put(g, 'Test Waterknot'); const orb0 = put(g, 'Test Orb');
  check('cant_untap on an Aura ("enchanted creature doesn\'t untap") is read by the untap step', (R.classifyStatic(knot0.def.statics[0], knot0.def.statics[0].a.effects[0]) || {}).kind === 'read_elsewhere');
  check('Static Orb\'s "can\'t untap more than two" is a logged skip', R.classifyStatic(orb0.def.statics[0], orb0.def.statics[0].a.effects[0]) === null);
  const mu = put(g, 'Test Mutation');
  check('change_type on an Aura that blanks its host is read where the Aura enchants', (R.classifyStatic(mu.def.statics[0], mu.def.statics[0].a.effects[0]) || {}).kind === 'read_elsewhere');
  // ── one-shot untap lock, countering, cast bans ──
  const victim = put(h, 'Test Ox'); victim.tapped = true;
  E.run(g, [{ op: 'restriction', restriction_kind: 'cant_untap', target: { who: 'any', n_targets: 1, object: { types: ['creature'] } }, text: "Target creature doesn't untap during its controller's next untap step." }], { src: scout, spell: true, abilityText: "Target creature doesn't untap during its controller's next untap step." });
  check('one-shot cant_untap: another player\'s creature is frozen through its next untap', t.games.some(v => v !== g && v.bf.some(o => o.frozen)));
  E.run(g, [{ op: 'restriction', restriction_kind: 'cant_be_countered', target: { who: 'you', object: { types: ['spell'], controller: 'you', all: true } }, duration: 'eot' }], { src: scout, spell: true, abilityText: "Spells you control can't be countered this turn." });
  const myOx = g.you.library.find(o => o.def.name === 'Test Ox');
  check('one-shot cant_be_countered: your spells this turn can\'t be countered', t.uncounterable({ obj: myOx, g }));
  E.run(g, [{ op: 'restriction', restriction_kind: 'cant_cast', target: { who: 'each_opponent', object: { types: ['creature', 'spell'] } }, duration: 'eot' }], { src: scout, spell: true, abilityText: "Your opponents can't cast creature spells this turn." });
  const hOx = h.you.library.find(o => o.def.name === 'Test Ox');
  check('one-shot cant_cast (new form): opponents can\'t cast creature spells this turn', t.cantCast(h, hOx) && !t.cantCast(g, myOx));
  check('…other spells are fine', !t.cantCast(h, h.you.library.find(o => o.def.name === 'Test Signet')));
  t.active = h;
  check('…and the ban ends with the turn', !t.cantCast(h, hOx));
  t.active = g;
  // ── prevent_damage ──
  const runner = put(h, 'Test Ox'); runner.attacking = true;
  E.run(g, [{ op: 'prevent_damage', combat_only: true, duration: 'eot' }], { src: scout, spell: true, abilityText: 'Prevent all combat damage that would be dealt this turn.' });
  check('prevent_damage with no protected target (new form) is a fog', t.prevents(h, runner, g, null));
  t.fog = null;
  E.run(g, [{ op: 'restriction', text: 'Prevent all combat damage that would be dealt this turn.' }], { src: scout, spell: true });
  check('…the old text-only form still is', t.prevents(h, runner, g, null));
  t.fog = null;
  E.run(g, [{ op: 'prevent_damage', target: { who: 'you' }, duration: 'eot' }], { src: scout, spell: true, abilityText: 'Prevent all damage that would be dealt to you this turn.' });
  const gp = h.opps.find(p => p.game === g), l0 = g.you.life;
  h.damageOpp(gp, 5, { damage: true, combat: true, src: runner });
  check('prevent_damage to you: no damage reaches you this turn', g.you.life === l0, [l0, g.you.life]);
  const l1 = g.you.life; h.damageOpp(gp, 2, null);
  check('…loss of life is not damage', g.you.life === l1 - 2);
  t.fog = null;
  E.run(g, [{ op: 'prevent_damage', n: { kind: 'fixed', value: 3 }, target: { who: 'any', n_targets: 1 } }], { src: scout, spell: true, abilityText: 'Prevent the next 3 damage that would be dealt to any target this turn.' });
  { const l3 = g.you.life; h.damageOpp(gp, 5, { damage: true, src: runner }); h.damageOpp(gp, 2, { damage: true, src: runner });
    check('…"prevent the next 3 damage" is a shield of 3 that is used up (615.7): 5 deals 2, then 2 deals 2', g.you.life === l3 - 4, [l3, g.you.life]); }
  // ── change_type: a manland ──
  const vt = put(g, 'Test Vault');
  E.run(g, vt.def.activated[0].a.effects, { src: vt, activated: true, abilityText: vt.def.activated[0].a.text });
  check('change_type + set_pt on a land (manland, v7 form): it is a 2/2 creature this turn', g.isCreature(vt) && g.chars(vt).power === 2 && g.chars(vt).toughness === 2, [g.chars(vt), vt.animated, t.turnId(), vt.mods]);
  // ── goad ──
  const big = put(k, 'Test Ox'); big.addedPower = 0;
  E.run(g, [{ op: 'goad', target: { who: 'any', n_targets: 1, object: { types: ['creature'] } } }], { src: scout, trigger: true });
  check('goad (v7 op): another player\'s creature is goaded by you', t.games.some(v => v !== g && v.bf.some(o => o.goad && o.goad.by === g)));
  for (const v of t.games) for (const o of v.bf) o.goad = null;
  E.run(g, [{ op: 'goad', target: { who: 'any', object: { types: ['creature'], all: true, text: "creatures you don't control" } }, duration: 'until_your_next_turn' }], { src: scout, spell: true });
  const others = t.games.filter(v => v !== g).flatMap(v => v.bf.filter(o => v.isCreature(o)));
  check('goad all creatures you don\'t control: every one of them, none of yours', others.length > 1 && others.every(o => o.goad && o.goad.by === g) && !g.bf.some(o => o.goad));
  for (const v of t.games) for (const o of v.bf) o.goad = null;
  E.run(g, [{ op: 'grant_keyword', keyword: 'Goad', target: { who: 'any', n_targets: 1, object: { types: ['creature'] } }, text: 'goad target creature' }], { src: scout, trigger: true });
  check('…the pre-v7 form (goad as a keyword grant) goads too', t.games.some(v => v !== g && v.bf.some(o => o.goad && o.goad.by === g)));
  // ── monarch / initiative / venture ──
  E.run(g, [{ op: 'become_monarch', target: { who: 'you' } }], { src: scout, trigger: true });
  check('become_monarch: you are the monarch', g.you.monarch === true);
  const lib0 = g.you.hand.length;
  E.run(g, [{ op: 'take_initiative', target: { who: 'you' } }], { src: scout, trigger: true });
  check('take_initiative: you have it and venture into Undercity', t.initiative === g && g.dungeon && /Undercity/.test(g.dungeon.name || ''), [t.initiative && t.initiative.name, g.dungeon && g.dungeon.name]);
  const room0 = g.dungeon ? g.dungeon.room : -1;
  E.run(g, [{ op: 'venture' }], { src: scout, trigger: true });
  check('venture: one room further (Forge or Lost Well)', g.dungeon && (g.dungeon.room === room0 + 1 || g.dungeon.room === room0 + 2), [room0, g.dungeon && g.dungeon.room]);
  void lib0;
  // ── regenerate ──
  const reg = put(g, 'Test Ox');
  E.run(g, [{ op: 'regenerate', target: { who: 'you', object: { or_self: true } } }], { src: reg, activated: true });
  check('regenerate: a shield this turn', reg.regen && reg.regen.n === 1);
  check('…destroy is replaced: it stays, tapped', g.destroy(reg) === false && reg.zone === 'battlefield' && reg.tapped);
  check('…one shield, one regeneration', g.destroy(reg) === true && reg.zone !== 'battlefield');
  const reg2 = put(g, 'Test Ox');
  E.run(g, [{ op: 'regenerate' }], { src: reg2, activated: true });
  reg2.damage = 5; g.dirty(); g.sba();
  check('…lethal damage too: the shield removes the damage', reg2.zone === 'battlefield' && !reg2.damage);
  // ── extra_trigger, choose ──
  const ph = put(g, 'Test Panharmonicon');
  const kph = R.classifyStatic(ph.def.statics[0], ph.def.statics[0].a.effects[0]);
  check('extra_trigger (v7) with the entering types structured: Panharmonicon', kph && kph.kind === 'trigger_extra' && kph.types.join() === 'artifact,creature', kph);
  const kd = put(g, 'Test Kindred'); const s0 = g.skips.size; g.audit(kd);
  check('choose a creature type as it enters (op choose): moot, nothing skipped', g.skips.size === s0, [...g.skips.keys()].slice(-3));
  const skipped = (gg, re) => [...gg.skips.values()].some(set => [...set].some(r => re.test(r)));
  check('choose a card name on resolution is a logged skip', E.run(g, [{ op: 'choose', choice: 'card_name' }], { src: scout, spell: true }) === false && skipped(g, /choice not (?:modelled \(card_name\)|read)/));
  // ── dice and coins ──
  const cone = [{ op: 'roll_die', sides: 20, modes: { choose: 1, options: [
    [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: '1—9 | You gain 1 life.' }],
    [{ op: 'gain_life', n: { kind: 'fixed', value: 10 }, target: { who: 'you' }, text: '10—19 | You gain 10 life.' }],
    [{ op: 'gain_life', n: { kind: 'fixed', value: 100 }, target: { who: 'you' }, text: '20 | You gain 100 life.' }]] } }];
  const seen = new Set();
  for (let i = 0; i < 40; i++) { const lf = g.you.life, cx = { src: scout, spell: true }; E.run(g, cone, cx); const d = g.you.life - lf; seen.add(d); if (!(cx.d20 >= 1 && cx.d20 <= 20) || d !== (cx.d20 <= 9 ? 1 : cx.d20 <= 19 ? 10 : 100)) { seen.add('bad'); break; } }
  check('roll_die d20 with a result table: the row for the roll, every time', !seen.has('bad') && seen.has(1) && seen.has(10), [...seen]);
  let won = 0, lost = 0;
  for (let i = 0; i < 40; i++) { const cx = { src: scout, spell: true }; const before = g.you.hand.length;
    E.run(g, [{ op: 'flip_coin', sub: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }] }, { op: 'branch', condition: { text: 'If you lose the flip' }, sub: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }] }], cx);
    if (cx.coin && !cx.coin.lost && g.you.hand.length === before + 1) won++; else if (cx.coin && cx.coin.lost && g.you.hand.length === before) lost++; }
  check('flip_coin: the win effects in sub on a win; the "if you lose the flip" branch reads the same flip', won > 5 && lost > 5 && won + lost === 40, [won, lost]);
  // ── granted abilities (structured) ──
  const sl = put(g, 'Test Sedge Sliver');
  const p0 = g.chars(sl).power;
  put(g, 'Swamp'); g.dirty();
  check('granted static (Sedge Sliver): Slivers get +1/+1 once you control a Swamp', g.chars(sl).power === p0 + 1, [p0, g.chars(sl).power]);
  check('granted activated ability ({B}: Regenerate) is on every Sliver', g.grantedAbilities(sl).some(x => (x.a.effects || []).some(e => e.op === 'regenerate')));
  const hm = put(g, 'Test Helm'); const holder = put(g, 'Test Ox'); hm.attachedTo = holder; g.dirty();
  const k0 = g.rules().grantTriggers.find(x => x.src === hm);
  check('granted trigger (Helm, deals_damage): read as damage (combat or not) the equipped creature deals', k0 && k0.attached && k0.event === 'deals_damage', k0 && k0.event);
  const hand0 = g.you.hand.length;
  g.damageOpp(g.opps[0], 3, { damage: true, combat: true, src: holder }); g.flush();
  check('…and it draws when the creature connects', g.you.hand.length === hand0 + 1, [hand0, g.you.hand.length]);
  // ── mana riders ──
  put(g, 'Test Fangorn');
  g.you.pool = ['G', 'R']; g._phase('combat');
  check('mana_persists (Fangorn): unspent green mana survives the phase, red does not', g.you.pool.join() === 'G', g.you.pool);
  g._phase('main1'); g.you.pool = [];
  E.run(g, [{ op: 'add_mana', mana: '{R}' }, { op: 'restriction', restriction_kind: 'mana_persists', duration: 'eot' }], { src: scout, trigger: true, abilityText: "Whenever you cast a spell, add {R}. Until end of turn, you don't lose this mana as steps and phases end." });
  g.you.pool = ['R', 'U']; g._phase('combat');
  check('one-shot mana_persists (Birgi): the red mana floats this turn', g.you.pool.includes('R') && !g.you.pool.includes('U'), g.you.pool);
  g.you.pool = [];
}
{
  // read/change_type.js reads it (every basic land type added to each land you control); layers.js applies it; the static
  // classifier only says it is read elsewhere
  const R = require('../engine2/sim/rules'), CT = require('../engine2/sim/read/change_type');
  const le = { op: 'change_type', target: { who: 'you', object: { types: ['land'], all: true, controller: 'you' } }, becomes: { types: ['land'], sub: ['plains', 'island', 'swamp', 'mountain', 'forest'], in_addition: true }, text: 'Each land you control is every basic land type in addition to its other types.' };
  const ley = { a: { kind: 'static', text: le.text, effects: [le] } };
  const lrd = CT.read(le, ley.a, { name: 'Test Leyline', isPermanent: true, types: new Set(['enchantment']) }), lk = R.classifyStatic(ley, le) || {};
  check('change_type to several basic land types (Leyline of the Guildpact): read as every basic land type added to each land you control', lrd.form === 'shape' && lrd.scope.k === 'each' && lrd.scope.whose === 'you' && lrd.dur.k === 'static' && lrd.sp.subs.add.join() === 'plains,island,swamp,mountain,forest' && lk.kind === 'read_elsewhere', { lrd, lk });
  const mim = { a: { kind: 'static', text: 'Metallic Mimic is the chosen type in addition to its other types.' } };
  check('"is the chosen type" (Metallic Mimic) stays a logged skip', R.classifyStatic(mim, { op: 'change_type', target: { who: 'self' }, becomes: { sub: ['chosen type'], in_addition: true }, text: mim.a.text }) === null);
}

console.log('playtest reports — fast lands, Riot Control, "it" after a targeted counter');
{
  const { Table } = require('../engine2/sim/table');
  const E = require('../engine2/sim/effects');
  const land = (name, text, abilities) => card(name, { types: T(['Land']), abilities: abilities || [] }, { row: { oracle_text: text } });
  const fast = land('Test Coast', 'This land enters tapped unless you control two or fewer other lands.\n{T}: Add {W} or {U}.', [
    { kind: 'replacement', effects: [{ op: 'restriction', restriction_kind: 'enters_tapped', target: { who: 'you', object: { or_self: true } }, condition: { text: 'unless you control two or fewer other lands' } }], text: 'This land enters tapped unless you control two or fewer other lands.' },
    { kind: 'mana', cost: { tap: true }, effects: [{ op: 'add_mana', mana: '{W} or {U}' }], text: '{T}: Add {W} or {U}.' }]);
  const riot = card('Test Riot', { mana_cost: '{2}{W}', types: T(['Instant']), colors: ['W'], abilities: [{ kind: 'static', effects: [
    { op: 'gain_life', n: { kind: 'count', of: { types: ['creature'], controller: 'opp' } }, target: { who: 'you' } },
    { op: 'prevent_damage', target: { who: 'you' }, duration: 'eot' }], text: 'You gain 1 life for each creature your opponents control. Prevent all damage that would be dealt to you this turn.' }] });
  const bumble = card('Test Bumble', { mana_cost: '{1}{G}{W}{U}', types: T(['Creature'], ['Rabbit']), colors: ['G', 'W', 'U'], pt: { power: '1', toughness: '5' }, abilities: [
    { kind: 'triggered', trigger: { event: 'cast_spell', subject: { types: ['spell'], controller: 'you' }, controller_scope: 'you' }, effects: [
      { op: 'put_counter', n: { kind: 'fixed', value: 1 }, counter_kind: '+1/+1', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'Put a +1/+1 counter on target creature.' },
      { op: 'grant_keyword', keyword: 'Flying', duration: 'eot', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'It gains flying until end of turn.' }],
      text: 'Whenever you cast a spell, put a +1/+1 counter on target creature. It gains flying until end of turn.' }] });
  const bear = card('Test Bear', { mana_cost: '{1}{G}', types: T(['Creature'], ['Bear']), colors: ['G'], pt: { power: '2', toughness: '2' } });
  const deck = Object.assign({}, synth, { cards: synth.cards.concat([fast, riot, bumble, Object.assign({}, bear, { qty: 2 })]) });
  const mk = () => {
    const seats = [0, 1, 2, 3].map(i => ({ deck: sim.loadDeck(deck), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
    const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
    for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
    const put = (h, name) => { const o = h.you.library.find(x => x.def.name === name); h.move(o, 'battlefield'); o.sick = false; h.flush(); return o; };
    return { g: t.games, put };
  };
  let { g, put } = mk();
  put(g[0], 'Island');
  check('a fast land with one other land enters untapped', put(g[0], 'Test Coast').tapped === false);
  ({ g, put } = mk());
  put(g[0], 'Island'); put(g[0], 'Swamp'); put(g[0], 'Island');
  check('…and with three other lands, tapped', put(g[0], 'Test Coast').tapped === true);
  ({ g, put } = mk());
  put(g[1], 'Test Bear'); put(g[2], 'Test Bear'); put(g[3], 'Test Bear'); put(g[0], 'Test Bear');
  const rc = g[0].you.library.find(x => x.def.name === 'Test Riot'), life0 = g[0].you.life;
  for (const rec of rc.def.statics) E.run(g[0], rec.a.effects, { src: rc, spell: true });
  check("Riot Control gains 1 life for each creature the other players control (not your own)", g[0].you.life - life0 === 3, g[0].you.life - life0);
  // Tokens remember the card that made them (the table shows that card's own token), the other players' too.
  ({ g, put } = mk());
  const mint = g[2].you.library.find(x => x.def.name === 'Test Bumble');
  E.run(g[2], [{ op: 'create_token', target: { who: 'each_player' }, token: { name: 'Treasure', types: 'Artifact — Treasure', abilities_text: '{T}, Sacrifice this artifact: Add one mana of any color.' }, text: 'Each player creates a Treasure token.' }], { src: mint, trigger: true });
  const tr0 = g[0].bf.find(o => o.isToken), tr2 = g[2].bf.find(o => o.isToken);
  check('a token made by a card remembers it, on every player\'s battlefield', tr0 && tr2 && tr0.madeBy === 'Test Bumble' && tr2.madeBy === 'Test Bumble', [tr0 && tr0.madeBy, tr2 && tr2.madeBy]);
  // An opponent's "each player sacrifices a creature": each player is asked, and the question names the card.
  ({ g, put } = mk());
  put(g[0], 'Test Bear'); put(g[0], 'Test Bumble');
  const asker = g[2].you.library.find(x => x.def.name === 'Test Bumble');
  let seen = null; const sac0 = g[0].pilot.chooseSacrifice; g[0].pilot.chooseSacrifice = function (h, c, n, src) { seen = src; return sac0.apply(this, arguments); };
  E.run(g[2], [{ op: 'sacrifice_forced', target: { who: 'each_player', object: { types: ['creature'] } }, text: 'Each player sacrifices a creature of their choice.' }], { src: asker, trigger: true });
  check("each player's own choice of sacrifice is told which card asks", seen === asker);
  ({ g, put } = mk());
  const b1 = put(g[0], 'Test Bear'), bu = put(g[0], 'Test Bumble');
  let asked = 0;
  g[0].pilot.chooseCreatures = (h, cands) => { asked++; return [cands.includes(b1) ? b1 : cands[0]]; };
  const ctx = { src: bu, trigger: true };
  E.announce(g[0], bu.def.triggers[0].a.effects, ctx); E.run(g[0], bu.def.triggers[0].a.effects, ctx);
  check('"Put a +1/+1 counter on target creature. It gains flying": one target, and it gets both', asked === 1 && (b1.counters || {})['+1/+1'] === 1 && g[0].hasKw(b1, 'flying') && !g[0].hasKw(bu, 'flying'), { asked, counters: b1.counters });
}

{
  // A board-only static condition is worked out once per epoch (Game#_staticCond); it must still follow the board.
  const cond = { text: 'As long as you control three or more enchantments', metric: 'enchantment_count>=3' };
  const haunt = card('Test Haunting', { mana_cost: '{2}{W}', types: T(['Enchantment']), colors: ['W'], abilities: [{ kind: 'static', applies_to: { types: ['creature'], controller: 'you', all: true },
    effects: [{ op: 'grant_keyword', keyword: 'Flying', duration: 'while_condition', condition: cond }], text: 'As long as you control three or more enchantments, creatures you control have flying.' }] });
  const glyph = card('Test Glyph', { mana_cost: '{W}', types: T(['Enchantment']), colors: ['W'] }, { qty: 3 });
  const ox = card('Test Ox', { mana_cost: '{1}{W}', types: T(['Creature'], ['Ox']), colors: ['W'], pt: { power: '2', toughness: '2' } }, { qty: 3 });
  const plains = card('Plains', { types: T(['Land'], ['Plains'], ['Basic']) }, { qty: 20 });
  const { g, put } = table({ name: 'H', cards: [haunt, glyph, ox, plains] });
  const [o1, o2] = [put('Test Ox'), put('Test Ox')]; put('Test Haunting'); put('Test Glyph');
  const fly = () => [o1, o2].map(o => g.chars(o).keywords.has('flying')).join();
  check('board-only static condition, two enchantments: no flying on either creature', fly() === 'false,false', fly());
  put('Test Glyph');
  check('…a third enchantment: both fly (the cached answer follows the board)', fly() === 'true,true', fly());
  g.destroy(g.bf.find(o => o.def.name === 'Test Glyph')); g.flush();
  check('…and lose it again when one leaves', fly() === 'false,false', fly());
  // A clone of a Room (Clever Impersonator copying Moldering Gym // Weight Room) keeps its own card in frontDef:
  // it is not offered as a door to unlock (unlocking it read the clone's card as a Room half and crashed).
  for (let i = 0; i < 3; i++) put('Plains');
  const [d1, d2] = [put('Test Glyph'), put('Test Ox')];
  const door = Object.assign({}, d1.def, { name: 'Test Door', cost: { generic: 1, pips: [] }, isRoom: true });
  const room = Object.assign({}, d1.def, { name: 'Test Room', isRoom: true, backDef: door, bothDef: Object.assign({}, d1.def, { name: 'Test Room (both)' }) });
  d1.def = room; d2.frontDef = d2.def; d2.def = room;
  const opts = g.unlockOptions();
  check('a Room offers its locked door; a clone of the Room does not', opts.length === 1 && opts[0].obj === d1, opts.map(o => o.obj.def.name + '/' + (o.obj === d2 ? 'clone' : 'room')));
}
{
  const E = require('../engine2/sim/effects');
  const curio = card('Test Curiosity', { mana_cost: '{2}{U}{U}', types: T(['Enchantment', 'Creature'], ['Cat']), colors: ['U'], pt: { power: '4', toughness: '3' } });
  const big = card('Test Big', { mana_cost: '{5}{B}', types: T(['Creature'], ['Horror']), colors: ['B'], pt: { power: '6', toughness: '6' } });
  const small = card('Test Small', { mana_cost: '{B}', types: T(['Creature'], ['Rat']), colors: ['B'], pt: { power: '1', toughness: '1' } });
  const swamp = card('Swamp', { types: T(['Land'], ['Swamp'], ['Basic']) }, { qty: 20 });
  const { g, put } = table({ name: 'R', cards: [curio, big, small, swamp] });
  // The Enduring cycle filed as return_from_gy (Enduring Curiosity's row): back as an enchantment, so an edict cannot take it
  // again and again (with Fleshbag Marauder and Tergrid that was 20,000 triggers in one turn).
  const cu = put('Test Curiosity'); g.move(cu, 'graveyard');
  E.run(g, [{ op: 'return_from_gy', zone_from: 'graveyard', zone_to: 'battlefield', target: { who: 'owner' }, text: "return it to the battlefield under its owner's control. It's an enchantment." }], { src: cu, trigger: true, evt: { obj: cu } });
  check('Enduring (return_from_gy form): back on the battlefield, not a creature', cu.zone === 'battlefield' && !g.isCreature(cu), [cu.zone, g.isCreature(cu)]);
  // "Put that card from a graveyard onto the battlefield" (Tergrid), with no effect text: that card, not the best one in your graveyard.
  const tergrid = [{ op: 'reanimate', zone_from: 'graveyard', zone_to: 'battlefield', target: { who: 'any', object: { text: 'that card' }, n_targets: 1 } }];
  const bg = put('Test Big', 'graveyard'), sm = put('Test Small', 'graveyard');
  E.run(g, tergrid, { src: cu, trigger: true, evt: { obj: sm } });
  check('reanimate "that card" (target text only) returns the event card', sm.zone === 'battlefield' && bg.zone === 'graveyard', [sm.zone, bg.zone]);
  // …and when that card is another player's (an opponent sacrificed it), not a card of your own instead.
  const { Table } = require('../engine2/sim/table');
  const fx = { name: 'R2', cards: [big, small, swamp] };
  const t2 = new Table([0, 1].map(i => ({ deck: sim.loadDeck(fx), name: 'P' + (i + 1), pilot: sim.makePilot({}) })), { rng: sim.mulberry32(5), trace: true });
  const [ga, gb] = t2.games;
  const mine = ga.you.library.find(c => c.def.name === 'Test Big'); ga.move(mine, 'graveyard');
  const theirs = gb.you.library.find(c => c.def.name === 'Test Small'); gb.move(theirs, 'graveyard');
  E.run(ga, tergrid, { src: ga.you.library.find(c => c.def.name === 'Test Small'), trigger: true, evt: { obj: theirs } });
  check("…an opponent's card: a logged skip, and none of your own comes back", mine.zone === 'graveyard' && theirs.zone === 'graveyard', [mine.zone, theirs.zone]);
}
{
  // Thousand-Year Storm: one copy per other instant or sorcery you cast before it this turn (the stack count copied 300 times).
  const E = require('../engine2/sim/effects');
  const shock = card('Test Shock', { mana_cost: '{R}', types: T(['Instant']), colors: ['R'], abilities: [{ kind: 'static', effects: [{ op: 'damage', n: { kind: 'fixed', value: 2 }, target: { who: 'any_target', n_targets: 1 } }], text: 'Test Shock deals 2 damage to any target.' }] }, { qty: 4 });
  const mtn = card('Mountain', { types: T(['Land'], ['Mountain'], ['Basic']) }, { qty: 20 });
  const { g } = table({ name: 'S', cards: [shock, mtn] });
  const storm = [{ op: 'copy_spell', n: { kind: 'count', of: { controller: 'you', types: ['instant', 'sorcery'], zone: 'stack', text: "other instant and sorcery spell you've cast before it this turn" } }, text: "copy it for each other instant and sorcery spell you've cast before it this turn. You may choose new targets for the copies." }];
  const copies = n => { const sp = g.you.library.find(o => o.def.name === 'Test Shock'); sp.zone = 'stack'; g.you.instSorcSpellsThisTurn = n; const l0 = g.log.length;
    E.run(g, storm, { src: null, trigger: true, abilityText: "Whenever you cast an instant or sorcery spell, copy it for each other instant and sorcery spell you've cast before it this turn.", evt: { obj: sp, event: 'cast_spell' } });
    const line = g.log.slice(l0).map(x => x.text).find(t => /copy Test Shock/.test(t)); sp.zone = 'library'; return line ? (/×(\d+)/.exec(line) || [0, 1])[1] * 1 : 0; };
  check('Thousand-Year Storm: the first spell of the turn is not copied', copies(1) === 0);
  const c3 = copies(3);
  check('…the third is copied twice', c3 === 2, c3);
}
{
  // Yedora, Grave Gardener: "return it to the battlefield face down … It's a Forest land" — a land, not the creature again
  // (Sakura-Tribe Elder came back as itself and was sacrificed 13,000 times in one turn).
  const E = require('../engine2/sim/effects');
  const elder = card('Test Elder', { mana_cost: '{1}{G}', types: T(['Creature'], ['Snake', 'Shaman']), colors: ['G'], pt: { power: '1', toughness: '1' } });
  const fst = card('Forest', { types: T(['Land'], ['Forest'], ['Basic']) }, { qty: 20 });
  const { g, put } = table({ name: 'Y', cards: [elder, fst] });
  const el = put('Test Elder'); g.move(el, 'graveyard');
  E.run(g, [{ op: 'reanimate', n: { kind: 'fixed', value: 1 }, target: { who: 'owner', object: { types: ['creature'], controller: 'you', other: true, token: false, zone: 'graveyard' } }, zone_from: 'graveyard', zone_to: 'battlefield', text: "you may return it to the battlefield face down under its owner's control. It's a Forest land." }], { src: null, trigger: true, evt: { obj: el } });
  check('Yedora: the card comes back face down as a Forest land that taps for {G}', el.zone === 'battlefield' && el.def.isLand && !g.isCreature(el) && el.def.intrinsicMana.join() === 'G', [el.zone, el.def.name, g.isCreature(el)]);
  g.move(el, 'graveyard');
  check('…and is itself again once it leaves', el.def.name === 'Test Elder' && !el.faceDown, el.def.name);
}
{
  // Braids, Cabal Minion: "At the beginning of each player's upkeep, that player sacrifices …" — the player whose upkeep it is.
  const E = require('../engine2/sim/effects');
  const { Table } = require('../engine2/sim/table');
  const fst = card('Forest', { types: T(['Land'], ['Forest'], ['Basic']) }, { qty: 20 });
  const t3 = new Table([0, 1, 2].map(i => ({ deck: sim.loadDeck({ name: 'B', cards: [fst] }), name: 'P' + (i + 1), pilot: sim.makePilot({}) })), { rng: sim.mulberry32(9), trace: true });
  for (const x of t3.games) for (let i = 0; i < 2; i++) x.move(x.you.library[0], 'battlefield');
  const [ba, bb, bc] = t3.games; t3.active = bb;
  const braids = [{ op: 'sacrifice_forced', target: { who: 'target_player', object: { types: ['artifact', 'creature', 'land'], text: 'of their choice' }, n_targets: 1 }, text: 'that player sacrifices an artifact, creature, or land of their choice.' }];
  const lands = () => t3.games.map(x => x.bf.length).join();
  E.run(ba, braids, { src: null, trigger: true, evt: { event: 'upkeep', controller: 'opp', opp: ba.opps.find(p => p.game === bb) } });
  check("Braids on an opponent's upkeep: that opponent sacrifices, no one else", lands() === '2,1,2', lands());
  E.run(ba, braids, { src: null, trigger: true, evt: { event: 'upkeep', controller: 'you' } });
  check('…on its controller\'s own upkeep: its controller sacrifices', lands() === '1,1,2', lands());
  // An "instead" branch filed before the effect it replaces (Composer of Spring): one or the other, not both.
  const gain = n => ({ op: 'gain_life', n: { kind: 'fixed', value: n }, target: { who: 'you' } });
  const insteadFirst = c => [{ op: 'branch', condition: { text: c }, sub: [gain(5)], text: c + ', instead you gain 5 life.' }, gain(1)];
  let l0 = ba.you.life; E.run(ba, insteadFirst('If you control a Forest'), { src: null, trigger: true });
  check('"instead" branch first, condition true: only the branch', ba.you.life === l0 + 5, ba.you.life - l0);
  l0 = ba.you.life; E.run(ba, insteadFirst('If you control a Mountain'), { src: null, trigger: true });
  check('…condition false: only the plain effect', ba.you.life === l0 + 1, ba.you.life - l0);
}
{
  // Conditions on the source itself: "as long as it's equipped" (Merry), "if Jor Kadeen's power is 4 or greater".
  const F = require('../engine2/sim/filter');
  const jor = card('Test Kadeen, Goldwarden', { mana_cost: '{R}{W}', types: T(['Creature'], ['Human'], ['Legendary']), colors: ['R', 'W'], pt: { power: '2', toughness: '2' } });
  const axe = card('Test Axe', { mana_cost: '{1}', types: T(['Artifact'], ['Equipment']) });
  const pl = card('Plains', { types: T(['Land'], ['Plains'], ['Basic']) }, { qty: 20 });
  const { g, put } = table({ name: 'J', cards: [jor, axe, pl] });
  const k = put('Test Kadeen, Goldwarden'), ax = put('Test Axe');
  const eq = () => F.condition(g, { text: "as long as it's equipped" }, { src: k });
  check("\"as long as it's equipped\": false bare", eq() === false);
  ax.attachedTo = k; g.dirty();
  check('…true with an Equipment on it', eq() === true);
  const pw = n => F.condition(g, { text: `if Test Kadeen's power is ${n} or greater` }, { src: k });
  check('"if <name>\'s power is N or greater" reads the source\'s power', pw('two') === true && pw(4) === false, [pw('two'), pw(4)]);
}

console.log(`\nsim kernel: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
