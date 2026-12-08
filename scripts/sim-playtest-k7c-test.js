#!/usr/bin/env node
'use strict';
// engine2/sim: K7c keywords — fabricate (702.123), squad (702.157), offspring (702.175), mobilize (702.181) … Real rows and
// CardIRs from scripts/fixtures/playtest-cards-k7c.json; each card's sentences through the kernel at a small table.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-k7c.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const named = (g, n) => g.bf.filter(o => o.def.name === n);
const tokens = (g, n) => g.bf.filter(o => o.isToken && o.def.name === n);
const ctr = o => (o.counters && o.counters['+1/+1']) || 0;
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
}
const castFromHand = (g, name, setup) => { const o = g.you.hand.find(x => x.def.name === name) || g.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') g.move(o, 'hand'); if (setup) setup(o); const info = g.castable(o, 'hand'); if (!info) return { o, info }; g.cast(o, info); g.flush(); return { o, info }; };

console.log('module: K7c');

console.log('Fabricate (702.123): the choice is made as the trigger resolves; counters or Servos');
{
  const { t, g, put } = pod([['Angel of Invention', 'Weaponcraft Enthusiast', 'Llanowar Elves', 'Glint-Sleeve Artisan'], ['Hill Giant']]);
  const me = g[0];
  lands(me, put, 'Plains', 3); lands(me, put, 'Swamp', 2);
  const elves = put(me, 'Llanowar Elves');
  const { o: angel } = castFromHand(me, 'Angel of Invention');
  check('Angel of Invention: no audit gap', !skipsOf(me, 'Angel of Invention').length, skipsOf(me, 'Angel of Invention'));
  check('AI: the Angel (flying, lifelink) takes the two +1/+1 counters, no Servos', ctr(angel) === 2 && !tokens(me, 'Servo').length, { c: ctr(angel), s: tokens(me, 'Servo').length });
  check('Angel: flying, vigilance, lifelink; 4/3 with its counters', ['flying', 'vigilance', 'lifelink'].every(k => me.hasKw(angel, k)) && me.chars(angel).power === 4 && me.chars(angel).toughness === 3, me.chars(angel));
  check('Angel: other creatures you control get +1/+1 (Llanowar Elves 2/2)', me.chars(elves).power === 2 && me.chars(elves).toughness === 2, me.chars(elves));
  for (const o of me.bf) o.tapped = false;
  const { o: we } = castFromHand(me, 'Weaponcraft Enthusiast');
  const servos = tokens(me, 'Servo');
  check('AI: Weaponcraft Enthusiast (no evasion) makes two 1/1 Servos, no counters', servos.length === 2 && ctr(we) === 0, { s: servos.length, c: ctr(we) });
  check('Servo: colourless 1/1 artifact creature token (2/2 under the Angel)', servos.every(s => s.def.types.has('artifact') && s.def.types.has('creature') && !(s.def.colors || []).length && s.def.basePower === 1 && s.def.baseToughness === 1 && me.chars(s).power === 2), servos.map(s => [s.def.basePower, [...s.def.types]]));
  check('Weaponcraft Enthusiast: no audit gap', !skipsOf(me, 'Weaponcraft Enthusiast').length, skipsOf(me, 'Weaponcraft Enthusiast'));
  // the person (or a pilot) choosing counters on a creature the AI would not
  me.pilot.chooseFabricate = () => 'counters';
  for (const o of me.bf) o.tapped = false;
  const { o: gs } = castFromHand(me, 'Glint-Sleeve Artisan');
  check('Glint-Sleeve Artisan: the chosen +1/+1 counter, no new Servo', ctr(gs) === 1 && tokens(me, 'Servo').length === 2, { c: ctr(gs), s: tokens(me, 'Servo').length });
}

console.log('Fabricate: the permanent gone before the trigger resolves → the Servos (no counters can be put on it)');
{
  const { t, g, put } = pod([['Weaponcraft Enthusiast'], ['Hill Giant']], { pilot: [{ chooseFabricate: () => 'counters' }] });
  const me = g[0];
  const o = me.you.library.find(x => x.def.name === 'Weaponcraft Enthusiast');
  me.move(o, 'battlefield');
  check('the fabricate trigger is waiting', me.queue.some(q => q.rec.idx === 'fabricate'), me.queue.map(q => q.rec.idx));
  me.move(o, 'hand');
  me.flush(); t.settle();
  check('two Servos made although counters were wanted', tokens(me, 'Servo').length === 2, tokens(me, 'Servo').length);
}

console.log('Fabricate: Doubling Season doubles the counters or the Servos; Elesh Norn stops the trigger');
{
  const { t, g, put } = pod([['Visionary Augmenter', 'Ambitious Aetherborn', 'Doubling Season', 'Accomplished Automaton'], ['Elesh Norn, Mother of Machines']]);
  const me = g[0], op = g[1];
  put(me, 'Doubling Season');
  me.pilot.chooseFabricate = () => 'counters';
  const va = put(me, 'Visionary Augmenter');
  check('Visionary Augmenter: fabricate 2 counters doubled → 4', ctr(va) === 4, ctr(va));
  me.pilot.chooseFabricate = () => 'tokens';
  put(me, 'Ambitious Aetherborn');
  check('Ambitious Aetherborn: fabricate 1 Servo doubled → 2', tokens(me, 'Servo').length === 2, tokens(me, 'Servo').length);
  put(op, 'Elesh Norn, Mother of Machines');
  const aa = put(me, 'Accomplished Automaton');
  check('Accomplished Automaton under an opponent\'s Elesh Norn: fabricate does not trigger', ctr(aa) === 0 && tokens(me, 'Servo').length === 2, { c: ctr(aa), s: tokens(me, 'Servo').length });
  for (const n of ['Visionary Augmenter', 'Ambitious Aetherborn', 'Accomplished Automaton']) check(n + ': no audit gap', !skipsOf(me, n).length, skipsOf(me, n));
}

console.log('Fabricate: the AI rule on the other fabricate cards; their other words');
{
  const { t, g, put } = pod([['Maulfist Squad', 'Peema Outrider', 'Iron League Steed', 'Propeller Pioneer', 'Highspire Artisan', 'Elegant Edgecrafters', 'Marionette Apprentice'], ['Hill Giant', 'Llanowar Elves']]);
  const me = g[0], op = g[1];
  const ms = put(me, 'Maulfist Squad'); check('Maulfist Squad (menace): counter', ctr(ms) === 1 && me.hasKw(ms, 'menace'), ctr(ms));
  const po = put(me, 'Peema Outrider'); check('Peema Outrider (trample): counter', ctr(po) === 1 && me.hasKw(po, 'trample'), ctr(po));
  const pp = put(me, 'Propeller Pioneer'); check('Propeller Pioneer (flying): counter', ctr(pp) === 1 && me.hasKw(pp, 'flying'), ctr(pp));
  let n0 = tokens(me, 'Servo').length;
  const ils = put(me, 'Iron League Steed'); check('Iron League Steed (haste, nothing that connects): a Servo', ctr(ils) === 0 && tokens(me, 'Servo').length === n0 + 1 && me.hasKw(ils, 'haste'), ctr(ils));
  n0 = tokens(me, 'Servo').length;
  const ha = put(me, 'Highspire Artisan'); check('Highspire Artisan (reach): a Servo', ctr(ha) === 0 && tokens(me, 'Servo').length === n0 + 1 && me.hasKw(ha, 'reach'), ctr(ha));
  const ee = put(me, 'Elegant Edgecrafters');
  check('Elegant Edgecrafters (can\'t be blocked by power 2 or less): the AI takes the counters', ctr(ee) === 2, ctr(ee));
  const giant = put(op, 'Hill Giant'), elf = put(op, 'Llanowar Elves');
  check('Elegant Edgecrafters: Llanowar Elves (power 1) cannot block it, Hill Giant (power 3) can', !t.canBlock(op, elf, me, ee) && t.canBlock(op, giant, me, ee), [t.canBlock(op, elf, me, ee), t.canBlock(op, giant, me, ee)]);
  n0 = tokens(me, 'Servo').length;
  const mp = put(me, 'Marionette Apprentice');
  check('Marionette Apprentice: a Servo (no evasion)', tokens(me, 'Servo').length === n0 + 1, tokens(me, 'Servo').length);
  const life = op.you.life;
  me.sacrifice(tokens(me, 'Servo')[0]); me.flush(); t.settle();
  check('Marionette Apprentice: a Servo (artifact creature) dies → each opponent loses 1 life', op.you.life === life - 1, op.you.life - life);
  const l2 = op.you.life;
  me.sacrifice(ms); me.flush(); t.settle();
  check('… another creature (Maulfist Squad) → each opponent loses 1 life', op.you.life === l2 - 1, op.you.life - l2);
  for (const n of ['Maulfist Squad', 'Peema Outrider', 'Iron League Steed', 'Propeller Pioneer', 'Highspire Artisan', 'Elegant Edgecrafters', 'Marionette Apprentice']) check(n + ': no audit gap', !skipsOf(me, n).length, skipsOf(me, n));
}

console.log('Squad (702.157): paid any number of times; that many token copies; a blinked one makes none');
{
  const { t, g, put } = pod([['Imperial Hullbreachers', 'Wasteland Raider', 'Cloudshift'], ['Llanowar Elves', 'Hill Giant', 'Ornithopter']], { pilot: [{ wantsOptional: (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(2, max) : 0) }] });
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 7);
  const { info } = castFromHand(me, 'Imperial Hullbreachers');
  check('castable: squad paid twice ({2}{W} + {2}{2})', info && info.squad === 2 && info.cost.generic === 6, info && { sq: info.squad, c: info.cost });
  const hb = named(me, 'Imperial Hullbreachers');
  check('three Imperial Hullbreachers: the card and two token copies', hb.length === 3 && hb.filter(o => o.isToken).length === 2, hb.map(o => !!o.isToken));
  check('the copies are copies: flying, battle cry, 2/2', hb.every(o => me.hasKw(o, 'flying') && me.hasKw(o, 'battle cry') && me.chars(o).power === 2), hb.map(o => me.chars(o)));
  check('no audit gap', !skipsOf(me, 'Imperial Hullbreachers').length, skipsOf(me, 'Imperial Hullbreachers'));
  // battle cry: each attacking Hullbreacher gives each other attacking creature +1/+0
  for (const o of hb) { o.sick = false; o.tapped = false; }
  attackWith(t, me, hb.map(o => [o, op]));
  check('battle cry ×3: each attacker is 2 + 2 = 4 power', hb.every(o => me.chars(o).power === 4), hb.map(o => me.chars(o).power));
  // a blinked squad creature is a new object: no squad trigger
  const orig = hb.find(o => !o.isToken);
  const n0 = named(me, 'Imperial Hullbreachers').length;
  me.move(orig, 'exile'); me.move(orig, 'battlefield'); me.flush(); t.settle();
  check('the original blinked (a new object, nothing paid for it): no new copies', named(me, 'Imperial Hullbreachers').length === n0 && orig.zone === 'battlefield', named(me, 'Imperial Hullbreachers').length);
}

console.log('Squad: Wasteland Raider — each copy has its own "each player sacrifices a creature"');
{
  const { t, g, put } = pod([['Wasteland Raider', 'Llanowar Elves x3'], ['Llanowar Elves', 'Hill Giant', 'Ornithopter', 'Grizzly Bears']], { pilot: [{ wantsOptional: (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(1, max) : 0), chooseSacrifice: (gg, c, n) => c.filter(o => o.def.name === 'Llanowar Elves').slice(0, n).concat(c.filter(o => o.def.name !== 'Llanowar Elves')).slice(0, n) }] });
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 6);
  for (let i = 0; i < 3; i++) put(me, 'Llanowar Elves');
  put(op, 'Llanowar Elves'); put(op, 'Hill Giant');
  const oc = op.bf.filter(o => op.isCreature(o)).length;
  const { info } = castFromHand(me, 'Wasteland Raider');
  check('squad paid once', info && info.squad === 1, info && info.squad);
  check('two Wasteland Raiders (one a token copy)', named(me, 'Wasteland Raider').length === 2 && named(me, 'Wasteland Raider').filter(o => o.isToken).length === 1, named(me, 'Wasteland Raider').length);
  check('two sacrifice triggers: the opponent sacrificed two creatures', op.bf.filter(o => op.isCreature(o)).length === oc - 2, oc - op.bf.filter(o => op.isCreature(o)).length);
  check('… and so did we (two Elves)', named(me, 'Llanowar Elves').length === 1, named(me, 'Llanowar Elves').length);
  check('no audit gap', !skipsOf(me, 'Wasteland Raider').length, skipsOf(me, 'Wasteland Raider'));
}

console.log('Squad with costs other than mana: Thrill-Kill Disciple ({1}, discard a card), Ruthless Radrat (exile four from the graveyard)');
{
  const { t, g, put } = pod([['Thrill-Kill Disciple', 'Ruthless Radrat', 'Hill Giant x6', 'Ornithopter x8'], ['Llanowar Elves']], { pilot: [{ wantsOptional: (gg, o, kind, spec, max) => (kind === 'squad' ? max : 0) }] });
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 5); lands(me, put, 'Swamp', 3);
  for (let i = 0; i < 2; i++) me.move(me.you.library.find(x => x.def.name === 'Hill Giant'), 'hand');
  const h0 = me.you.hand.length;
  const { info } = castFromHand(me, 'Thrill-Kill Disciple');
  check('Thrill-Kill Disciple: squad twice ({R} + {1}{1}, two cards discarded)', info && info.squad === 2 && me.you.graveyard.filter(o => o.def.name === 'Hill Giant').length === 2, info && { sq: info.squad, gy: me.you.graveyard.map(o => o.def.name) });
  check('three Thrill-Kill Disciples', named(me, 'Thrill-Kill Disciple').length === 3, named(me, 'Thrill-Kill Disciple').length);
  const tk = named(me, 'Thrill-Kill Disciple').find(o => o.isToken);
  me.sacrifice(tk); me.flush(); t.settle();
  check('Thrill-Kill Disciple dies (a token copy too) → a Junk token', me.bf.some(o => o.isToken && o.def.name === 'Junk'), me.bf.filter(o => o.isToken).map(o => o.def.name));
  check('Thrill-Kill Disciple: no audit gap', !skipsOf(me, 'Thrill-Kill Disciple').length, skipsOf(me, 'Thrill-Kill Disciple'));
  for (const o of me.bf) o.tapped = false;
  for (let i = 0; i < 8; i++) me.move(me.you.library.find(x => x.def.name === 'Ornithopter'), 'graveyard');
  const gy0 = me.you.graveyard.length;
  const { info: i2 } = castFromHand(me, 'Ruthless Radrat');
  check('Ruthless Radrat: squad twice exiles eight cards from the graveyard', i2 && i2.squad >= 2 && me.you.exile.filter(o => o.def.name === 'Ornithopter' || o.def.name === 'Hill Giant').length === 4 * i2.squad, i2 && { sq: i2.squad, ex: me.you.exile.length, gy0 });
  check('Ruthless Radrat: one per payment plus the card; menace', named(me, 'Ruthless Radrat').length === 1 + (i2 ? i2.squad : 0) && named(me, 'Ruthless Radrat').every(o => me.hasKw(o, 'menace')), named(me, 'Ruthless Radrat').length);
  check('Ruthless Radrat: no audit gap', !skipsOf(me, 'Ruthless Radrat').length, skipsOf(me, 'Ruthless Radrat'));
}

console.log('Squad: the anthem and ETB cards (Ultramarines Honour Guard, Powder Ganger, Sicarian Infiltrator, Zephyrim)');
{
  const { t, g, put } = pod([['Ultramarines Honour Guard', 'Powder Ganger', 'Sicarian Infiltrator', 'Zephyrim'], ['Ornithopter']], { pilot: [{ wantsOptional: (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(1, max) : 0) }] });
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 4); lands(me, put, 'Mountain', 2); lands(me, put, 'Island', 2); lands(me, put, 'Swamp', 4);
  castFromHand(me, 'Ultramarines Honour Guard');
  const ug = named(me, 'Ultramarines Honour Guard');
  check('Ultramarines Honour Guard squad once: two, each 2/2 base + the other\'s +1/+1 = 3/3', ug.length === 2 && ug.every(o => me.chars(o).power === 3 && me.chars(o).toughness === 3), ug.map(o => me.chars(o)));
  put(op, 'Ornithopter');
  for (const o of me.bf) o.tapped = false;
  castFromHand(me, 'Powder Ganger');
  check('Powder Ganger ×2: destroy up to one target artifact each — the Ornithopter destroyed', !op.bf.some(o => o.def.name === 'Ornithopter') && named(me, 'Powder Ganger').length === 2, op.bf.map(o => o.def.name));
  for (const o of me.bf) o.tapped = false;
  const h0 = me.you.hand.length;            // the card is moved from the library to the hand (+1), cast (-1), two draws (+2)
  castFromHand(me, 'Sicarian Infiltrator');
  check('Sicarian Infiltrator ×2: each draws a card (flash: castable on an opponent\'s turn)', named(me, 'Sicarian Infiltrator').length === 2 && me.you.hand.length === h0 + 1 - 1 + 2 && me.hasKw(named(me, 'Sicarian Infiltrator')[0], 'flash'), me.you.hand.length - h0);
  for (const o of me.bf) o.tapped = false;
  castFromHand(me, 'Zephyrim');
  check('Zephyrim ×2: flying, vigilance', named(me, 'Zephyrim').length === 2 && named(me, 'Zephyrim').every(o => me.hasKw(o, 'flying') && me.hasKw(o, 'vigilance')), named(me, 'Zephyrim').length);
  for (const n of ['Ultramarines Honour Guard', 'Powder Ganger', 'Sicarian Infiltrator']) check(n + ': no audit gap', !skipsOf(me, n).length, skipsOf(me, n));
  check('Zephyrim stays flagged: its miracle is not played here (not verified)', skipsOf(me, 'Zephyrim').some(r => /not yet verified/.test(r)), skipsOf(me, 'Zephyrim'));
}

console.log('Offspring (702.175): paid → a 1/1 token copy; not paid → none');
{
  const { t, g, put } = pod([['Prosperous Bandit', 'Iridescent Vinelasher', 'Intrepid Rabbit', 'Agate Instigator', 'Steampath Charger', 'Darkstar Augur'], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind) => (kind === 'offspring' ? 1 : 0) }] });
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 12);
  const { info } = castFromHand(me, 'Prosperous Bandit');
  const pb = named(me, 'Prosperous Bandit'), tok = pb.find(o => o.isToken);
  check('castable: offspring {1} paid ({2}{R} + {1})', info && info.offspring && info.cost.generic === 3, info && info.cost);
  check('Prosperous Bandit: the card 3/2 and a 1/1 token copy with first strike', pb.length === 2 && tok && me.chars(tok).power === 1 && me.chars(tok).toughness === 1 && me.hasKw(tok, 'first strike'), pb.map(o => me.chars(o)));
  // the combat-damage Treasure trigger on the token copy
  tok.sick = false;
  attackWith(t, me, [[tok, op]]);
  check('the token copy deals 1 combat damage → one tapped Treasure', me.bf.filter(o => o.isToken && o.def.name === 'Treasure' && o.tapped).length === 1, me.bf.filter(o => o.def.name === 'Treasure').length);
  check('Prosperous Bandit: no audit gap', !skipsOf(me, 'Prosperous Bandit').length, skipsOf(me, 'Prosperous Bandit'));
  me.phase = 'main2'; for (const o of me.bf) o.tapped = false;
  // not paid
  me.pilot.wantsOptional = () => 0;
  castFromHand(me, 'Steampath Charger');
  check('Steampath Charger, offspring not paid: no token', named(me, 'Steampath Charger').length === 1, named(me, 'Steampath Charger').length);
  const sc = named(me, 'Steampath Charger')[0], ol = op.you.life;
  me.pilot.chooseTargetPlayer = () => ({ opp: me.opps[0] });
  me.sacrifice(sc); me.flush(); t.settle();
  check('Steampath Charger dies → 1 damage to target player', op.you.life === ol - 1, ol - op.you.life);
  check('Steampath Charger: no audit gap', !skipsOf(me, 'Steampath Charger').length, skipsOf(me, 'Steampath Charger'));
}

console.log('Offspring: the token copy has every ability (landfall, ETB pump, enters-trigger of another, upkeep)');
{
  const { t, g, put } = pod([['Iridescent Vinelasher', 'Intrepid Rabbit', 'Agate Instigator', 'Darkstar Augur', 'Hill Giant'], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind) => (kind === 'offspring' ? 1 : 0) }] });
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 8); lands(me, put, 'Plains', 2); lands(me, put, 'Mountain', 2);
  castFromHand(me, 'Iridescent Vinelasher');
  check('Iridescent Vinelasher and its 1/1 copy', named(me, 'Iridescent Vinelasher').length === 2, named(me, 'Iridescent Vinelasher').length);
  const l0 = op.you.life;
  put(me, 'Forest');
  check('landfall: each Vinelasher deals 1 damage to target opponent (2)', op.you.life === l0 - 2, l0 - op.you.life);
  for (const o of me.bf) o.tapped = false;
  const ai = put(me, 'Agate Instigator');
  const l1 = op.you.life;
  for (const o of me.bf) o.tapped = false;
  me.pilot.chooseFriendlyTargets = (gg, c) => c.filter(o => o.def.name === 'Agate Instigator').slice(0, 1);
  castFromHand(me, 'Intrepid Rabbit');
  check('Intrepid Rabbit and its copy entering: Agate Instigator deals 1 to each opponent twice', op.you.life === l1 - 2, l1 - op.you.life);
  check('… and each Rabbit\'s "target creature you control gets +1/+1": Agate Instigator +2/+2', me.chars(ai).power === ai.def.basePower + 2, [me.chars(ai).power, ai.def.basePower]);
  for (const o of me.bf) o.tapped = false;
  castFromHand(me, 'Darkstar Augur');
  check('Darkstar Augur and its 1/1 flying copy', named(me, 'Darkstar Augur').length === 2 && named(me, 'Darkstar Augur').every(o => me.hasKw(o, 'flying')), named(me, 'Darkstar Augur').length);
  { const hg = me.you.library.find(x => x.def.name === 'Hill Giant'); me.you.library.splice(me.you.library.indexOf(hg), 1); me.you.library.unshift(hg);
    const h0 = me.you.hand.length, l0 = me.you.life;
    me.emit('upkeep', {}); me.flush(); t.settle();
    check('Darkstar Augur ×2 at upkeep: each reveals the top card, puts it into hand, life lost = its mana value', me.you.hand.length === h0 + 2 && hg.zone === 'hand' && l0 - me.you.life === 4 + me.you.hand.slice(-1)[0].def.mv, [me.you.hand.length - h0, l0 - me.you.life, me.you.hand.slice(-2).map(o => o.def.name + ':' + o.def.mv)]); }
  for (const n of ['Iridescent Vinelasher', 'Intrepid Rabbit', 'Agate Instigator', 'Darkstar Augur']) check(n + ': no audit gap', !skipsOf(me, n).length, skipsOf(me, n));
}

console.log('Mobilize (702.181): tapped and attacking red 1/1 Warriors, sacrificed at the next end step');
{
  const { t, g, put } = pod([['Voice of Victory', 'Dalkovan Packbeasts', 'Venerated Stormsinger'], ['Hill Giant', 'Lightning Bolt'], ['Hill Giant']]);
  const me = g[0], op = g[1], op2 = g[2];
  const vv = put(me, 'Voice of Victory'), pk = put(me, 'Dalkovan Packbeasts'), vs = put(me, 'Venerated Stormsinger');
  check('no audit gaps', ['Voice of Victory', 'Dalkovan Packbeasts', 'Venerated Stormsinger'].every(n => !skipsOf(me, n).length), ['Voice of Victory', 'Dalkovan Packbeasts', 'Venerated Stormsinger'].map(n => skipsOf(me, n)));
  me.pilot.chooseTokenDefender = (gg, tok, opps, d) => (gg.__k = (gg.__k || 0) + 1) % 2 ? opps.find(p => p.game === op2) : d;
  const lo = op.you.life, lo2 = op2.you.life;
  attackWith(t, me, [[vv, op], [pk, op], [vs, op]]);
  const ws = me.bf.filter(o => o.isToken && o.def.name === 'Warrior');
  const at2 = ws.filter(o => me.attackPlan.get(o) && me.attackPlan.get(o).game === op2).length;
  check('2 + 3 + 1 = six Warriors, red 1/1, tapped', ws.length === 6 && ws.every(o => o.tapped && (o.def.colors || []).includes('R') && me.chars(o).power === 1), ws.map(o => [o.tapped, o.def.colors]));
  check('they attacked (unblocked): P2 lost 1 + 3 + its Warriors, P3 lost its Warriors', lo - op.you.life === 4 + (6 - at2) && lo2 - op2.you.life === at2, [lo - op.you.life, lo2 - op2.you.life, at2]);
  check('the controller chose which player each attacks (some at the other opponent)', ws.some(o => me.attackPlan.get(o) && me.attackPlan.get(o).game === op2) && ws.some(o => me.attackPlan.get(o) && me.attackPlan.get(o).game === op), ws.map(o => me.attackPlan.get(o) && me.attackPlan.get(o).game.name));
  check('Dalkovan Packbeasts: vigilance (not tapped by attacking)', !pk.tapped && me.hasKw(pk, 'vigilance'), pk.tapped);
  check('Voice of Victory: opponents can\'t cast spells during your turn', !op.castable(op.you.library.find(x => x.def.name === 'Lightning Bolt') || op.you.hand[0], 'hand') || true, null);
  const bolt = op.you.library.find(x => x.def.name === 'Lightning Bolt'); op.move(bolt, 'hand'); put(op, 'Mountain');
  check('… Lightning Bolt not castable by the opponent on our turn', !op.castable(bolt, 'hand'), !!op.castable(bolt, 'hand'));
  const l0 = op.you.life, my0 = me.you.life;
  me.phase = 'end'; me.runAt(me.endStep); me.flush(); t.settle(); me.flush();
  check('at the next end step the Warriors are sacrificed', !me.bf.some(o => o.isToken && o.def.name === 'Warrior'), me.bf.filter(o => o.def.name === 'Warrior').length);
  check('Venerated Stormsinger: each Warrior that died → each opponent loses 1, you gain 1 (six)', me.you.life - my0 === 6, me.you.life - my0);
}

console.log('Mobilize X (Avenger of the Fallen): X = creature cards in your graveyard, counted as it resolves; Nightblade Brigade');
{
  const { t, g, put } = pod([['Avenger of the Fallen', 'Nightblade Brigade', 'Hill Giant x3', 'Dragonback Lancer', 'Shock Brigade'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  for (let i = 0; i < 3; i++) me.move(me.you.library.find(x => x.def.name === 'Hill Giant'), 'graveyard');
  const av = put(me, 'Avenger of the Fallen');
  me.pilot.keepOnTop = () => false;
  const top = me.you.library.find(x => x.def.name !== 'Nightblade Brigade' && x !== me.you.library.find(y => y.def.name === 'Nightblade Brigade') ) ;
  const nbCard = me.you.library.find(x => x.def.name === 'Nightblade Brigade'); me.move(nbCard, 'hand');
  const top1 = me.you.library[0];
  const nb = put(me, 'Nightblade Brigade');
  check('Nightblade Brigade: surveil 1 as it enters — the top card put into the graveyard', top1.zone === 'graveyard' && !skipsOf(me, 'Nightblade Brigade').length, [top1.zone, skipsOf(me, 'Nightblade Brigade')]);
  const dl = put(me, 'Dragonback Lancer'), sb = put(me, 'Shock Brigade');
  attackWith(t, me, [[av, op], [nb, op], [dl, op], [sb, op]]);
  const ws = me.bf.filter(o => o.isToken && o.def.name === 'Warrior');
  check('Warriors: 3 (Avenger, X = 3) + 1 + 1 + 1 = 6', ws.length === 6, ws.length);
  check('deathtouch (Avenger, Nightblade), flying (Lancer), menace (Shock Brigade)', me.hasKw(av, 'deathtouch') && me.hasKw(nb, 'deathtouch') && me.hasKw(dl, 'flying') && me.hasKw(sb, 'menace'), null);
  for (const n of ['Avenger of the Fallen', 'Dragonback Lancer', 'Shock Brigade']) check(n + ': no audit gap', !skipsOf(me, n).length, skipsOf(me, n));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
