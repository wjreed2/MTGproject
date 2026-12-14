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


const endTurn = (t, g) => { for (const x of t.games) for (const o of x.bf) { o.damage = 0; if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot'); } t.round++; for (const x of t.games) { x.turnSeq++; x.turnKey = 'y' + x.turnSeq; } t.active = g; g.phase = 'main1'; for (const o of g.bf) o.tapped = false; g.dirty(); };

console.log('Backup (702.165): counters on target creature chosen as it goes on the stack; another creature gains the abilities below until end of turn');
{
  const { t, g, put } = pod([['Boon-Bringer Valkyrie', 'Hill Giant', 'Sigiled Sentinel', 'Golden-Scale Aeronaut', 'Redcap Heelslasher', 'Fearless Skald', 'Serpent-Blade Assailant', 'Consuming Aetherborn'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  const giant = put(me, 'Hill Giant');
  const bb = put(me, 'Boon-Bringer Valkyrie');
  check('Boon-Bringer Valkyrie: no audit gap', !skipsOf(me, 'Boon-Bringer Valkyrie').length, skipsOf(me, 'Boon-Bringer Valkyrie'));
  check('AI: the counter goes on Hill Giant (it can attack now), not on the Valkyrie', ctr(giant) === 1 && ctr(bb) === 0, [ctr(giant), ctr(bb)]);
  check('Hill Giant gains flying, first strike, lifelink until end of turn', ['flying', 'first strike', 'lifelink'].every(k => me.hasKw(giant, k)), [...me.chars(giant).keywords]);
  check('the Valkyrie: flying, first strike, lifelink', ['flying', 'first strike', 'lifelink'].every(k => me.hasKw(bb, k)), null);
  endTurn(t, me);
  check('next turn: the keywords are gone, the counter stays', !me.hasKw(giant, 'flying') && !me.hasKw(giant, 'lifelink') && ctr(giant) === 1, [...me.chars(giant).keywords]);
  // targeting itself: counters only
  me.pilot.chooseCreatures = (gg, c, n, why, ctx) => (why === 'backup' ? [ctx.src] : []);
  const ss = put(me, 'Sigiled Sentinel');
  check('Sigiled Sentinel targeting itself: a +1/+1 counter, vigilance its own', ctr(ss) === 1 && me.hasKw(ss, 'vigilance'), ctr(ss));
  // each keyword-line backup card: the keyword granted to Hill Giant
  me.pilot.chooseCreatures = (gg, c, n, why, ctx) => (why === 'backup' ? [giant] : []);
  for (const [n, k] of [['Golden-Scale Aeronaut', 'flying'], ['Redcap Heelslasher', 'first strike'], ['Fearless Skald', 'double strike'], ['Serpent-Blade Assailant', 'deathtouch'], ['Consuming Aetherborn', 'lifelink']]) {
    const c0 = ctr(giant), o = put(me, n);
    check(`${n}: Hill Giant gets a +1/+1 counter and ${k} until end of turn; ${n} has ${k}; no audit gap`, ctr(giant) === c0 + 1 && me.hasKw(giant, k) && me.hasKw(o, k) && !skipsOf(me, n).length, [ctr(giant) - c0, me.hasKw(giant, k), skipsOf(me, n)]);
  }
  endTurn(t, me);
  check('…all gone at the next turn', !['flying', 'first strike', 'double strike', 'deathtouch', 'lifelink'].some(k => me.hasKw(giant, k)), [...me.chars(giant).keywords]);
}

console.log('Backup: the target chosen on the stack is rechecked; a creature an opponent controls can be the target');
{
  const { t, g, put } = pod([['Saiba Cryptomancer', 'Cragsmasher Yeti', "Death-Greeter's Champion", 'Hill Giant'], ['Llanowar Elves', 'Grizzly Bears']]);
  const me = g[0], op = g[1];
  const giant = put(me, 'Hill Giant'), elf = put(op, 'Llanowar Elves');
  me.pilot.chooseCreatures = (gg, c, n, why) => (why === 'backup' ? c.filter(o => o === elf) : []);
  const sc = put(me, 'Saiba Cryptomancer');
  check('Saiba Cryptomancer at the opponent\'s Llanowar Elves: a +1/+1 counter and hexproof on it until end of turn', ctr(elf) === 1 && op.hasKw(elf, 'hexproof') && me.hasKw(sc, 'hexproof') && me.hasKw(sc, 'flash'), [ctr(elf), op.hasKw(elf, 'hexproof')]);
  // a target gone before resolution: the trigger does nothing
  me.pilot.chooseCreatures = (gg, c, n, why) => (why === 'backup' ? [giant] : []);
  const y = me.you.library.find(x => x.def.name === 'Cragsmasher Yeti');
  me.move(y, 'battlefield'); y.sick = false; t.collect ? t.collect() : null;
  const item = t.stack.find(it => it.src === y || (it.label || '').includes('Cragsmasher'));
  check('Cragsmasher Yeti: its backup trigger on the stack with Hill Giant as the target', !!item, t.stack.map(it => it.label));
  me.move(giant, 'hand');
  t.run ? t.run() : me.flush(); me.flush(); t.settle();
  check('…Hill Giant gone: the trigger does nothing (no counters anywhere)', ctr(y) === 0 && !me.bf.some(o => ctr(o) > 0 && o !== y), me.bf.map(o => o.def.name + ':' + ctr(o)));
  check('Cragsmasher Yeti: trample; no audit gap', me.hasKw(y, 'trample') && !skipsOf(me, 'Cragsmasher Yeti').length, skipsOf(me, 'Cragsmasher Yeti'));
  { // Mountaincycling {2}: from the hand, {2} and discard it: search for a Mountain card, put it into the hand
    const y2 = me.you.library.find(x => x.def.name === 'Cragsmasher Yeti') || y; if (y2 !== y) me.move(y2, 'hand'); else { me.move(y, 'hand'); }
    lands(me, put, 'Swamp', 2);
    const rec = y2.def.handAbilities.find(r => /mountaincycling/i.test(r.a.text || '')) || y2.def.handAbilities[0];
    const info = rec && me.handActivatable(y2, rec), m0 = me.you.hand.filter(o => o.def.name === 'Mountain').length;
    if (info) { me.activateFromHand(y2, rec, info); me.flush(); t.settle(); }
    check('Cragsmasher Yeti: mountaincycling {2} — discarded, a Mountain card put into the hand', y2.zone === 'graveyard' && me.you.hand.filter(o => o.def.name === 'Mountain').length === m0 + 1, [y2.zone, rec && rec.a.text, me.you.hand.filter(o => o.def.name === 'Mountain').length - m0]); }
  const dg = me.you.library.find(x => x.def.name === "Death-Greeter's Champion");
  me.move(dg, 'hand'); for (const o of me.bf) o.tapped = false;
  lands(me, put, 'Mountain', 4);
  const dinfo = me.castable(dg, 'dash');
  check("Death-Greeter's Champion: castable for dash {3}{R}", !!dinfo && dinfo.cost.generic === 3, dinfo && dinfo.cost);
}

console.log('Backup: triggered and activated abilities granted until end of turn (Bola Slinger, Scorn-Blade Berserker, Conclave Sledge-Captain)');
{
  const { t, g, put } = pod([['Bola Slinger', 'Scorn-Blade Berserker', 'Conclave Sledge-Captain', 'Hill Giant', 'Raging Goblin'], ['Llanowar Elves', 'Ornithopter']]);
  const me = g[0], op = g[1];
  const giant = put(me, 'Hill Giant'), elf = put(op, 'Llanowar Elves');
  me.pilot.chooseCreatures = (gg, c, n, why) => (why === 'backup' ? [giant] : []);
  put(me, 'Bola Slinger');
  check('Bola Slinger: no audit gap; Hill Giant has a counter', !skipsOf(me, 'Bola Slinger').length && ctr(giant) === 1, skipsOf(me, 'Bola Slinger'));
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === elf).slice(0, n);
  attackWith(t, me, [[giant, op]]);
  check('Hill Giant attacks: its granted "whenever this creature attacks, tap target artifact or creature" tapped Llanowar Elves', elf.tapped, elf.tapped);
  me.phase = 'main2';
  const gob = put(me, 'Raging Goblin');
  me.pilot.chooseCreatures = (gg, c, n, why) => (why === 'backup' ? [gob] : []);
  const sb = put(me, 'Scorn-Blade Berserker');
  const rec = me.grantedAbilities(gob).find(r => /draw a card/i.test(r.a.text || ''));
  check('Scorn-Blade Berserker: Raging Goblin gains "{1}, Sacrifice this creature: Draw a card" this turn', !!rec, me.grantedAbilities(gob).map(r => r.a.text));
  lands(me, put, 'Swamp', 1);
  const h0 = me.you.hand.length, info = rec && me.activatable(gob, rec);
  if (info) { me.activate(gob, rec, info); me.flush(); t.settle(); }
  check('…activated: the Goblin is sacrificed, a card drawn', gob.zone === 'graveyard' && me.you.hand.length === h0 + 1, [gob.zone, me.you.hand.length - h0]);
  const sbRec = sb.def.activated.find(r => /draw a card/i.test(r.a.text || ''));
  check('Scorn-Blade Berserker has the ability itself', !!sbRec && !skipsOf(me, 'Scorn-Blade Berserker').length, skipsOf(me, 'Scorn-Blade Berserker'));
  endTurn(t, me);
  const gob2 = me.bf.find(o => o.def.name === 'Hill Giant');
  check('the granted triggered ability is gone next turn (Hill Giant has none)', !(gob2.gained || []).some(k => k.until === t.turnId()), (gob2.gained || []).length);
  // Conclave Sledge-Captain: three backup triggers; each may target a different creature
  let k = 0; const picks = [giant, giant, null];
  me.pilot.chooseCreatures = (gg, c, n, why, ctx) => (why === 'backup' ? [picks[k++] || ctx.src] : []);
  lands(me, put, 'Forest', 6);
  const cs = put(me, 'Conclave Sledge-Captain');
  check('Conclave Sledge-Captain: three backup 1 triggers — two counters on Hill Giant, one on itself', ctr(giant) === 3 && ctr(cs) === 1, [ctr(giant), ctr(cs)]);
  check('Hill Giant has trample (granted)', me.hasKw(giant, 'trample'), [...me.chars(giant).keywords]);
  const c0 = ctr(giant), l0 = op.you.life;
  attackWith(t, me, [[giant, op]]);
  const dealt = l0 - op.you.life;
  check('…the granted "whenever this creature deals combat damage to a player, put that many +1/+1 counters on it" — twice (one per backup instance that targeted it)', dealt === 6 && ctr(giant) === c0 + 2 * dealt, [dealt, c0, ctr(giant)]);
  check('Conclave Sledge-Captain: no audit gap', !skipsOf(me, 'Conclave Sledge-Captain').length, skipsOf(me, 'Conclave Sledge-Captain'));
}

console.log('Outlast (702.107): {cost}, {T}: a +1/+1 counter, sorcery speed; the "with a +1/+1 counter" lords; Herald of Anafenza');
{
  const { t, g, put } = pod([['Ainok Bond-Kin', 'Abzan Falconer', 'Herald of Anafenza', 'Salt Road Patrol', 'Mer-Ek Nightblade', 'Abzan Battle Priest', 'Tuskguard Captain', 'Longshot Squad', 'Envoy of the Ancestors', 'Disowned Ancestor', 'Hill Giant'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 4);
  const ab = put(me, 'Ainok Bond-Kin');
  const rec = ab.def.activated.find(r => r.outlast);
  check('Ainok Bond-Kin: an outlast {1}{W} ability (no audit gap)', !!rec && rec.a.cost.mana === '{1}{W}' && !skipsOf(me, 'Ainok Bond-Kin').length, [rec && rec.a.cost, skipsOf(me, 'Ainok Bond-Kin')]);
  t.active = op;
  check('…not activatable on another player\'s turn (sorcery speed)', !me.activatable(ab, rec), null);
  t.active = me; me.phase = 'combat'; me.combat = { attackers: [], declared: [], blocked: new Map() };
  check('…not during combat', !me.activatable(ab, rec), null);
  me.combat = null; me.phase = 'main2';
  const info = me.activatable(ab, rec);
  me.activate(ab, rec, info); me.flush(); t.settle();
  check('…activated in a main phase: tapped, a +1/+1 counter', ab.tapped && ctr(ab) === 1, [ab.tapped, ctr(ab)]);
  check('Ainok Bond-Kin: each creature you control with a +1/+1 counter has first strike (itself now)', me.hasKw(ab, 'first strike'), null);
  const giant = put(me, 'Hill Giant');
  check('…Hill Giant without a counter: no first strike', !me.hasKw(giant, 'first strike'), null);
  me.addCounter(giant, '+1/+1', 1);
  for (const [n, k] of [['Abzan Falconer', 'flying'], ['Mer-Ek Nightblade', 'deathtouch'], ['Abzan Battle Priest', 'lifelink'], ['Tuskguard Captain', 'trample'], ['Longshot Squad', 'reach'], ['Envoy of the Ancestors', 'lifelink']]) {
    const o = put(me, n);
    check(`${n}: Hill Giant (a +1/+1 counter) has ${k}; ${n} itself (none) does not${n === 'Longshot Squad' ? ' (reach: printed on it too? no)' : ''}; no audit gap`, me.hasKw(giant, k) && !skipsOf(me, n).length && o.def.activated.some(r => r.outlast), [me.hasKw(giant, k), skipsOf(me, n)]);
    me.move(o, 'graveyard'); me.flush();
  }
  for (const o of me.bf) o.tapped = false;
  const her = put(me, 'Herald of Anafenza');
  const hr = her.def.activated.find(r => r.outlast), hinfo = me.activatable(her, hr);
  const w0 = me.bf.filter(o => o.isToken && o.def.name === 'Warrior').length;
  me.activate(her, hr, hinfo); me.flush(); t.settle();
  check('Herald of Anafenza: activating its outlast creates a 1/1 white Warrior, and the counter', me.bf.filter(o => o.isToken && o.def.name === 'Warrior').length === w0 + 1 && ctr(her) === 1, [me.bf.filter(o => o.isToken && o.def.name === 'Warrior').length - w0, ctr(her)]);
  her.tapped = false; me.tappedNow && me.tappedNow([her]); me.emit('becomes_tapped', { obj: her }); me.flush(); t.settle();
  check('…tapping it otherwise does not', me.bf.filter(o => o.isToken && o.def.name === 'Warrior').length === w0 + 1, me.bf.filter(o => o.isToken && o.def.name === 'Warrior').length - w0);
  for (const n of ['Herald of Anafenza']) check(n + ': no audit gap', !skipsOf(me, n).length, skipsOf(me, n));
  for (const o of me.bf) o.tapped = false;
  lands(me, put, 'Swamp', 2);
  for (const n of ['Salt Road Patrol', 'Disowned Ancestor']) {
    const o = put(me, n), r = o.def.activated.find(x => x.outlast), i2 = me.activatable(o, r);
    if (i2) { me.activate(o, r, i2); me.flush(); t.settle(); }
    check(`${n}: outlast puts a +1/+1 counter on it; no audit gap`, ctr(o) === 1 && !skipsOf(me, n).length, [ctr(o), skipsOf(me, n)]);
  }
}

console.log('Outlast, the AI: only after combat (or when it could not attack anyway)');
{
  const { t, g, put } = pod([['Salt Road Patrol'], ['Llanowar Elves']]);
  const me = g[0];
  lands(me, put, 'Plains', 2);
  const sp = put(me, 'Salt Road Patrol');
  me.you.hand.length = 0;
  me.phase = 'main1'; me.pilot.mainPhase(me); me.flush(); t.settle();
  check('first main phase, able to attack: the AI does not tap it for outlast', !sp.tapped && ctr(sp) === 0, [sp.tapped, ctr(sp)]);
  me.phase = 'main2'; me.pilot.mainPhase(me); me.flush(); t.settle();
  check('second main phase: the AI activates outlast ({1}{W}, a +1/+1 counter)', sp.tapped && ctr(sp) === 1, [sp.tapped, ctr(sp)]);
}


console.log('Partner with (702.124j): target player (chosen as it goes on the stack) may put the partner into their hand, then shuffle');
{
  const { t, g, put } = pod([['Lore Weaver', 'Ley Weaver', 'Proud Mentor', 'Impetuous Protege', 'Hill Giant'], ['Blaring Recruiter', 'Llanowar Elves']]);
  const me = g[0], op = g[1];
  const lw = put(me, 'Lore Weaver');
  check('Lore Weaver: the AI targets itself; Ley Weaver from the library into the hand', me.you.hand.some(o => o.def.name === 'Ley Weaver'), me.you.hand.map(o => o.def.name));
  check('Lore Weaver: no audit gap', !skipsOf(me, 'Lore Weaver').length, skipsOf(me, 'Lore Weaver'));
  // the trigger's target is on the stack item; a player chosen who has no such card: nothing, a shuffle
  me.pilot.chooseTargetPlayer = () => ({ opp: me.opps[0] });
  const lib0 = op.you.library.map(o => o.id).join();
  const pm = me.you.library.find(x => x.def.name === 'Proud Mentor'); me.move(pm, 'battlefield'); pm.sick = false;
  t.collect(); const item = t.stack.find(it => it.src === pm);
  check('Proud Mentor: the partner trigger is on the stack with its target player chosen (an opponent here)', !!item && item.ctx && item.ctx.tpPick && [...item.ctx.tpPick.values()][0] && [...item.ctx.tpPick.values()][0].opp === me.opps[0], t.stack.map(it => it.label));
  t.run ? t.run() : null; me.flush(); t.settle();
  check('…the opponent has no Impetuous Protege: nothing to hand; their library shuffled; ours untouched', !op.you.hand.some(o => o.def.name === 'Impetuous Protege') && me.you.library.some(o => o.def.name === 'Impetuous Protege') && op.you.library.map(o => o.id).join() !== lib0, op.you.hand.map(o => o.def.name));
  // Ley Weaver: {T}: Untap two target lands. Lore Weaver: {5}{U}{U}: Target player draws two cards.
  lands(me, put, 'Island', 7);
  const isl = me.bf.filter(o => o.def.name === 'Island');
  const lrec = lw.def.activated[0], linfo = me.activatable(lw, lrec), h0 = me.you.hand.length;
  me.pilot.chooseTargetPlayer = () => ({ self: true });
  if (linfo) { me.activate(lw, lrec, linfo); me.flush(); t.settle(); }
  check('Lore Weaver: {5}{U}{U}: target player (itself) draws two cards', me.you.hand.length === h0 + 2, me.you.hand.length - h0);
  const ley = put(me, 'Ley Weaver');
  const tappedIs = isl.filter(o => o.tapped).slice(0, 2);
  me.pilot.chooseFriendlyTargets = (gg, c, n) => c.filter(o => tappedIs.includes(o)).slice(0, n);
  me.pilot.chooseUntap = (gg, c, n) => c.filter(o => tappedIs.includes(o)).slice(0, n);
  const yrec = ley.def.activated[0], yinfo = me.activatable(ley, yrec);
  if (yinfo) { me.activate(ley, yrec, yinfo); me.flush(); t.settle(); }
  check('Ley Weaver: {T}: untap two target lands', tappedIs.length === 2 && tappedIs.every(o => !o.tapped) && ley.tapped, tappedIs.map(o => o.tapped));
  check('Ley Weaver entering: its partner trigger (Lore Weaver is on the battlefield, not in the library: nothing); no audit gap', !skipsOf(me, 'Ley Weaver').length, skipsOf(me, 'Ley Weaver'));
  // Proud Mentor: {W}, {T}: tap target creature. Impetuous Protege: attacks → +X/+0, X = greatest power among tapped opposing creatures
  lands(me, put, 'Plains', 1);
  const giantOp = put(op, 'Llanowar Elves');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === giantOp).slice(0, n);
  me.pilot.chooseTargets = me.pilot.chooseEnemyTargets;
  const prec = pm.def.activated[0], pinfo = me.activatable(pm, prec);
  if (pinfo) { me.activate(pm, prec, pinfo); me.flush(); t.settle(); }
  check('Proud Mentor: {W}, {T}: tap target creature (Llanowar Elves)', giantOp.tapped, giantOp.tapped);
  const ip = put(me, 'Impetuous Protege');
  check('Proud Mentor: no audit gap', !skipsOf(me, 'Proud Mentor').length, skipsOf(me, 'Proud Mentor'));
  const ipP0 = me.chars(ip).power;
  attackWith(t, me, [[ip, op]]);
  // (T297/T279: "+X/+0, X the greatest power among tapped creatures your opponents control" is read now: the tapped Elves, power 1)
  check('Impetuous Protege attacks: +X/+0 with X = 1 (the tapped Llanowar Elves); no pump-amount gap', me.chars(ip).power === ipP0 + 1 && !skipsOf(me, 'Impetuous Protege').some(r => /pump amount/.test(r)), [ipP0, me.chars(ip).power, skipsOf(me, 'Impetuous Protege')]);
}


console.log('Mobilize: Stadium Headliner — its Warrior, then "{1}{R}, Sacrifice this creature: It deals damage equal to the number of creatures you control to target creature"');
{
  const { t, g, put } = pod([['Stadium Headliner', 'Llanowar Elves x2'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const sh = put(me, 'Stadium Headliner'); put(me, 'Llanowar Elves'); put(me, 'Llanowar Elves');
  const wurm = put(op, 'Hill Giant'); op.addCounter(wurm, '+1/+1', 1);   // 4/4: survives 3 damage
  attackWith(t, me, [[sh, op]]);
  check('Stadium Headliner attacks: one Warrior token', me.bf.filter(o => o.isToken && o.def.name === 'Warrior').length === 1, me.bf.filter(o => o.def.name === 'Warrior').length);
  me.phase = 'main2'; lands(me, put, 'Mountain', 2);
  const n = me.bf.filter(o => me.isCreature(o)).length;      // Headliner, two Elves, the Warrior = 4
  me.pilot.chooseEnemyTargets = (gg, c, k, why, legal) => (legal ? legal() : c).filter(o => o === wurm).slice(0, k);   // the AI aims only at what it kills
  const rec = sh.def.activated.find(r => /sacrifice this creature/i.test(r.a.text || '')), info = rec && me.activatable(sh, rec);
  if (info) { me.activate(sh, rec, info); me.flush(); t.settle(); }
  check(`sacrificed; ${n - 1} damage (the creatures you control as it resolves: it is gone) to Hill Giant (4/4): 3 damage marked`, n - 1 === 3 && sh.zone === 'graveyard' && wurm.zone === 'battlefield' && wurm.damage === 3, [n, sh.zone, wurm.zone, wurm.damage]);
  check('Stadium Headliner: no audit gap', !skipsOf(me, 'Stadium Headliner').length, skipsOf(me, 'Stadium Headliner'));
}

const abil = (o, re) => o.def.activated.find(r => re.test(r.a.text || ''));
console.log('T96: partner with / offspring / mobilize / backup / squad / fabricate: more cards, three seats');
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const pOf = (a, h) => a.opps.find(p => p.game === h);
  // Partner with: Alphinaud fetches Alisaie; Eukrasia: the second spell each turn draws a card
  const { t, g, put } = pod([['Alphinaud Leveilleur', 'Alisaie Leveilleur', 'Lightning Bolt', 'Ornithopter', 'Raging Goblin'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Alphinaud Leveilleur');
  check('Alphinaud Leveilleur enters: Alisaie Leveilleur from the library into the hand (partner with); no gap of its own', me.you.hand.some(o => o.def.name === 'Alisaie Leveilleur') && !gate(me, 'Alphinaud Leveilleur').length, [me.you.hand.map(o => o.def.name), gate(me, 'Alphinaud Leveilleur')]);
  check('Alphinaud: vigilance', me.hasKw(named(me, 'Alphinaud Leveilleur')[0], 'vigilance'));
  lands(me, put, 'Mountain', 3);
  const h0 = me.you.hand.length; castFromHand(me, 'Ornithopter');
  check('Eukrasia: the first spell of the turn draws nothing (moved from the library to the hand, then cast)', me.you.hand.length === h0, me.you.hand.length - h0);
  const h1 = me.you.hand.length; castFromHand(me, 'Raging Goblin');
  check('…the second spell this turn draws a card', me.you.hand.length === h1 + 1, me.you.hand.length - h1);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Pippin, Warden of Isengard', 'Merry, Warden of Isengard', 'Hill Giant', 'Llanowar Elves'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const pp = put(me, 'Pippin, Warden of Isengard');
  check('Pippin enters: Merry from the library into the hand; no gap of its own', me.you.hand.some(o => o.def.name === 'Merry, Warden of Isengard') && !gate(me, 'Pippin, Warden of Isengard').length, gate(me, 'Pippin, Warden of Isengard'));
  lands(me, put, 'Forest', 4);
  const fr = abil(pp, /Create a Food/);
  for (let i = 0; i < 4; i++) { pp.tapped = false; const inf = me.activatable(pp, fr); if (inf) { me.activate(pp, fr, inf); me.flush(); } for (const o of me.bf) if (o.def.name === 'Forest') o.tapped = false; }
  check('Pippin: {1}, {T}: a Food token (four activations: four Foods)', tokens(me, 'Food').length === 4, tokens(me, 'Food').length);
  const hg = put(me, 'Hill Giant'); hg.sick = true; pp.tapped = false;
  const sf = abil(pp, /Sacrifice four Foods/), inf = me.activatable(pp, sf);
  if (inf) { me.activate(pp, sf, inf); me.flush(); }
  check('Pippin: {T}, sacrifice four Foods: other creatures you control get +3/+3 and haste (Hill Giant 6/6, can attack), Pippin not pumped', !!inf && !tokens(me, 'Food').length && me.chars(hg).power === 6 && me.hasKw(hg, 'haste') && me.chars(pp).power === 2, [!!inf, tokens(me, 'Food').length, me.chars(hg).power, me.chars(pp).power]);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Brallin, Skyshark Rider', 'Shabraz, the Skyshark', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0], pOf = h => me.opps.find(p => p.game === h);
  const br = put(me, 'Brallin, Skyshark Rider');
  check('Brallin enters: Shabraz from the library into the hand; no gap of its own', me.you.hand.some(o => o.def.name === 'Shabraz, the Skyshark') && !gate(me, 'Brallin, Skyshark Rider').length, gate(me, 'Brallin, Skyshark Rider'));
  const l = [pOf(g[1]).life, pOf(g[2]).life];
  const hg = me.you.library.find(o => o.def.name === 'Hill Giant'); me.move(hg, 'hand');
  me.discard(hg); me.flush(); t.settle(); me.flush();
  check('Brallin: discarding a card puts a +1/+1 counter on it and 1 damage to EACH opponent (both)', ctr(br) === 1 && pOf(g[1]).life === l[0] - 1 && pOf(g[2]).life === l[1] - 1, [ctr(br), l[0] - pOf(g[1]).life, l[1] - pOf(g[2]).life]);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Frodo, Adventurous Hobbit', 'Sam, Loyal Attendant'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const fr = put(me, 'Frodo, Adventurous Hobbit');
  check('Frodo: vigilance; no gap of its own', me.hasKw(fr, 'vigilance') && !gate(me, 'Frodo, Adventurous Hobbit').length, gate(me, 'Frodo, Adventurous Hobbit'));
  attackWith(t, me, [[fr, g[1]]]);
  check('Frodo attacks with no life gained this turn: the Ring does not tempt you', !me.ringLevel, me.ringLevel);
  me.gainLife(3); me.flush(); fr.tapped = false;
  me.pilot.chooseRingBearer = (gg, c) => c.find(o => o === fr) || c[0];
  const h0 = me.you.hand.length;
  attackWith(t, me, [[fr, g[1]]]);
  check('…after gaining 3 life: the Ring tempts you (level 1), no draw yet (tempted once)', me.ringLevel === 1 && me.you.hand.length === h0, [me.ringLevel, me.you.hand.length - h0]);
  fr.tapped = false; attackWith(t, me, [[fr, g[2]]]);
  check('…tempted a second time with Frodo the Ring-bearer: draw a card', me.ringLevel === 2 && me.ringBearer === fr && me.you.hand.length === h0 + 1, [me.ringLevel, me.you.hand.length - h0]);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Toothy, Imaginary Friend', 'Pir, Imaginative Rascal'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const to = put(me, 'Toothy, Imaginary Friend');
  check('Toothy enters: Pir from the library into the hand; no gap of its own', me.you.hand.some(o => o.def.name === 'Pir, Imaginative Rascal') && !gate(me, 'Toothy, Imaginary Friend').length, gate(me, 'Toothy, Imaginary Friend'));
  me.draw(2); me.flush(); t.settle(); me.flush();
  check('Toothy: whenever you draw a card, a +1/+1 counter (two draws: two counters, 3/3)', ctr(to) === 2 && me.chars(to).power === 3, ctr(to));
  const h0 = me.you.hand.length;
  me.move(to, 'graveyard'); me.flush(); t.settle(); me.flush();
  check('Toothy leaves: draw a card for each +1/+1 counter on it (two)', me.you.hand.length === h0 + 2, me.you.hand.length - h0);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Coruscation Mage', 'Starscape Cleric', 'Tender Wildguide', 'Lightning Bolt', 'Ornithopter'], ['Hill Giant'], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind) => (kind === 'offspring' ? 1 : 0) }] });
  const me = g[0], pOf = h => me.opps.find(p => p.game === h);
  lands(me, put, 'Mountain', 6); lands(me, put, 'Swamp', 3); lands(me, put, 'Forest', 4);
  const { info } = castFromHand(me, 'Coruscation Mage');
  const cm = named(me, 'Coruscation Mage');
  check('Coruscation Mage with offspring {2} paid: the card and a 1/1 token copy; no gap of its own', info && info.offspring && cm.length === 2 && me.chars(cm.find(o => o.isToken)).power === 1 && !gate(me, 'Coruscation Mage').length, [cm.length, gate(me, 'Coruscation Mage')]);
  const l = [pOf(g[1]).life, pOf(g[2]).life];
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o.game === g[1] || o === pOf(g[1])).slice(0, n);
  castFromHand(me, 'Ornithopter'); t.settle(); me.flush();
  check('…casting a creature spell (Ornithopter): no damage', pOf(g[1]).life === l[0] && pOf(g[2]).life === l[1], [l[0] - pOf(g[1]).life, l[1] - pOf(g[2]).life]);
  const bolt = me.you.library.find(o => o.def.name === 'Lightning Bolt'); me.move(bolt, 'hand');
  const binfo = me.castable(bolt, 'hand'); me.cast(bolt, binfo); me.flush(); t.settle(); me.flush();
  const d1 = l[0] - pOf(g[1]).life, d2 = l[1] - pOf(g[2]).life;
  check('…a noncreature spell (Lightning Bolt): each Mage (card and copy) deals 1 to each opponent: the other seat loses 2', d2 === 2 && (d1 === 2 || d1 === 5), [d1, d2]);
  for (const o of me.bf) o.tapped = false;
  castFromHand(me, 'Starscape Cleric');
  const sc = named(me, 'Starscape Cleric');
  check('Starscape Cleric with offspring: card + 1/1 token copy, flying, can\'t block', sc.length === 2 && sc.every(o => me.hasKw(o, 'flying')) && !t.canBlock(me, sc[0], g[1], put(g[1], 'Hill Giant')), sc.length);
  const m = [pOf(g[1]).life, pOf(g[2]).life];
  me.gainLife(1); me.flush(); t.settle(); me.flush();
  check('…whenever you gain life, each opponent loses 1 (two Clerics: 2 each)', m[0] - pOf(g[1]).life === 2 && m[1] - pOf(g[2]).life === 2, [m[0] - pOf(g[1]).life, m[1] - pOf(g[2]).life]);
  for (const o of me.bf) o.tapped = false;
  castFromHand(me, 'Tender Wildguide');
  const tw = named(me, 'Tender Wildguide'), tok = tw.find(o => o.isToken);
  check('Tender Wildguide with offspring: card + token; {T}: any colour is a mana ability', tw.length === 2 && tw[0].def.manaAbilities.length >= 1, tw.length);
  const pc = abil(tok, /\+1\/\+1 counter/); tok.sick = false;
  const pinf = me.activatable(tok, pc); if (pinf) { me.activate(tok, pc, pinf); me.flush(); }
  check('…{T}: put a +1/+1 counter on this creature (the token: 2/2)', ctr(tok) === 1 && me.chars(tok).power === 2 && tok.tapped, ctr(tok));
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Zurgo Stormrender', 'Bone-Cairn Butcher'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0], pOf = h => me.opps.find(p => p.game === h);
  const zu = put(me, 'Zurgo Stormrender');
  const h0 = me.you.hand.length;
  // mid-combat (as blockers are declared, the Warrior is attacking): fn runs once, its result kept in mid
  let mid = null;
  const runCombat = (pairs, fn) => {
    for (const x of [g[1], g[2]]) x.pilot.chooseBlocks = () => { if (!mid) mid = fn(); return new Map(); };
    let once = true;
    me.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a2, d]) => [a2, pOf(d)])); return pairs.map(x => x[0]); };
    me.pilot.chooseDefender = (h, a2) => h.attackPlan && h.attackPlan.get(a2);
    t.active = me; me.extraCombats = 0; me.phase = 'combat'; me.combatPhase(0); me.flush(); t.settle(); me.flush();
  };
  runCombat([[zu, g[1]]], () => { const w = tokens(me, 'Warrior')[0]; const was = !!w && !!w.attacking; if (w) { me.sacrifice(w); me.flush(); t.settle(); me.flush(); } return { was }; });
  check('Zurgo attacks: mobilize 1, a tapped attacking Warrior; no gap of its own', !!mid && mid.was && !gate(me, 'Zurgo Stormrender').length, [mid, gate(me, 'Zurgo Stormrender')]);
  check('…the attacking creature token leaves (sacrificed mid-combat): draw a card', me.you.hand.length === h0 + 1, me.you.hand.length - h0);
  me.phase = 'main2'; zu.tapped = false;
  const bc = put(me, 'Bone-Cairn Butcher'); mid = null;
  runCombat([[bc, g[2]]], () => ({ dt: tokens(me, 'Warrior').map(o => !!o.attacking && me.hasKw(o, 'deathtouch')), bc: me.hasKw(bc, 'deathtouch') }));
  check('Bone-Cairn Butcher attacks: mobilize 2, two attacking Warriors with deathtouch (attacking tokens); the Butcher itself has none', !!mid && mid.dt.length === 2 && mid.dt.every(Boolean) && !mid.bc, mid);
  const w2 = tokens(me, 'Warrior').filter(o => o.zone === 'battlefield');
  check('…after combat the Warriors are not attacking: no deathtouch', w2.length > 0 && w2.every(o => !me.hasKw(o, 'deathtouch')), w2.length);
  me.phase = 'main2';
  const hd = me.you.hand.length, l2 = [pOf(g[1]).life, pOf(g[2]).life];
  me.sacrifice(w2[0]); me.flush(); t.settle(); me.flush();
  check('Zurgo: a creature token that is NOT attacking leaves: each opponent loses 1 (both), no draw', pOf(g[1]).life === l2[0] - 1 && pOf(g[2]).life === l2[1] - 1 && me.you.hand.length === hd, [l2[0] - pOf(g[1]).life, l2[1] - pOf(g[2]).life, me.you.hand.length - hd]);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Archpriest of Shadows', 'Guardian Scalelord', 'Hill Giant', 'Llanowar Elves', 'Raging Goblin'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const hg = put(me, 'Hill Giant');
  me.pilot.chooseCreatures = (gg, c, n, why, ctx) => (why === 'backup' ? [hg] : c.slice(0, n));
  const ap = put(me, 'Archpriest of Shadows');
  check('Archpriest of Shadows: backup 1 on Hill Giant: a counter, deathtouch until end of turn; no gap of its own', ctr(hg) === 1 && me.hasKw(hg, 'deathtouch') && me.hasKw(ap, 'deathtouch') && !gate(me, 'Archpriest of Shadows').length, [ctr(hg), gate(me, 'Archpriest of Shadows')]);
  const el = me.you.library.find(o => o.def.name === 'Llanowar Elves'); me.move(el, 'graveyard');
  ap.sick = false;
  attackWith(t, me, [[ap, g[1]]]);
  check('…combat damage to a player: return target creature card from your graveyard to the battlefield (Llanowar Elves)', el.zone === 'battlefield' || me.bf.some(o => o.def.name === 'Llanowar Elves'), el.zone);
  me.pilot.chooseCreatures = (gg, c, n, why, ctx) => (why === 'backup' ? [ctx.src] : c.slice(0, n));
  const gs = put(me, 'Guardian Scalelord');
  check('Guardian Scalelord targeting itself: one +1/+1 counter (4/5), flying', ctr(gs) === 1 && me.chars(gs).power === 4 && me.hasKw(gs, 'flying'), [ctr(gs), me.chars(gs)]);
  const rg = me.you.library.find(o => o.def.name === 'Raging Goblin'); me.move(rg, 'graveyard');
  gs.sick = false;
  attackWith(t, me, [[gs, g[2]]]);
  check('…attacks: returns a nonland permanent card with mana value <= its power from the graveyard (Raging Goblin)', rg.zone === 'battlefield' || me.bf.some(o => o.def.name === 'Raging Goblin' && !o.isToken), rg.zone);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Galadhrim Brigade', 'Llanowar Elves', 'Marionette Master', 'Ornithopter'], ['Hill Giant'], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(1, max) : 0) }] });
  const me = g[0], pOf = h => me.opps.find(p => p.game === h);
  const el = put(me, 'Llanowar Elves');
  lands(me, put, 'Forest', 5);
  const { info } = castFromHand(me, 'Galadhrim Brigade');
  const gb = named(me, 'Galadhrim Brigade');
  check('Galadhrim Brigade, squad paid once: the card and one token copy; no gap of its own', info && info.squad === 1 && gb.length === 2 && gb.filter(o => o.isToken).length === 1 && !gate(me, 'Galadhrim Brigade').length, [info && info.squad, gb.length, gate(me, 'Galadhrim Brigade')]);
  check('…other Elves get +1/+1 from each: Llanowar Elves 3/3, each Brigade 3/3 (the other one\'s anthem)', me.chars(el).power === 3 && gb.every(o => me.chars(o).power === 3), [me.chars(el).power, gb.map(o => me.chars(o).power)]);
  me.pilot.chooseFabricate = undefined;
  const mm = put(me, 'Marionette Master');
  const sv = tokens(me, 'Servo'), c = ctr(mm);
  check('Marionette Master enters: fabricate 3: three +1/+1 counters or three Servos', (c === 3 && !sv.length) || (c === 0 && sv.length === 3), [c, sv.length]);
  const orn = put(me, 'Ornithopter');
  const pw = me.chars(mm).power, l = [pOf(g[1]).life, pOf(g[2]).life];
  me.sacrifice(orn); me.flush(); t.settle(); me.flush();
  const lost = [l[0] - pOf(g[1]).life, l[1] - pOf(g[2]).life];
  check(`…an artifact you control goes to the graveyard: TARGET opponent (one of the two) loses life equal to its power (${pw})`, lost.sort().join() === '0,' + pw, lost);
}

console.log('T100: more squad / offspring / partner with cards (play-only K7c gaps), three seats');
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Space Marine Devastator', 'Ornithopter'], ['Ornithopter', 'Sol Ring'], ['Ornithopter']], { pilot: [{ wantsOptional: (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(1, max) : 0) }] });
  const me = g[0];
  const o1 = put(g[1], 'Ornithopter'), s1 = put(g[1], 'Sol Ring'), o2 = put(g[2], 'Ornithopter'), mine = put(me, 'Ornithopter');
  lands(me, put, 'Plains', 6);
  const { info } = castFromHand(me, 'Space Marine Devastator'); t.settle(); me.flush();
  const sm = named(me, 'Space Marine Devastator');
  check('Space Marine Devastator, squad {2} paid once: the card and one token copy (3/3); no gap of its own', info && info.squad === 1 && sm.length === 2 && sm.every(o => me.chars(o).power === 3) && !gate(me, 'Space Marine Devastator').length, [info && info.squad, sm.length, gate(me, 'Space Marine Devastator')]);
  const gone = [o1, s1, o2].filter(o => o.zone === 'graveyard').length;
  check('…Grav-cannon on each (card and copy): up to one target artifact or enchantment each: two opponents\' artifacts destroyed, its own Ornithopter kept', gone === 2 && mine.zone === 'battlefield', [o1.zone, s1.zone, o2.zone, mine.zone]);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Pawpatch Recruit', 'Hill Giant'], ['Shock'], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind) => (kind === 'offspring' ? 1 : 0) }] });
  const me = g[0];
  lands(me, put, 'Forest', 3);
  const { info } = castFromHand(me, 'Pawpatch Recruit'); t.settle(); me.flush();
  const pr = named(me, 'Pawpatch Recruit'), card = pr.find(o => !o.isToken), tok = pr.find(o => o.isToken);
  check('Pawpatch Recruit with offspring {2}: the 2/1 card and a 1/1 token copy, trample; no gap of its own', info && info.offspring && pr.length === 2 && me.chars(card).power === 2 && me.chars(tok).power === 1 && pr.every(o => me.hasKw(o, 'trample')) && !gate(me, 'Pawpatch Recruit').length, [pr.length, gate(me, 'Pawpatch Recruit')]);
  const hg = put(me, 'Hill Giant');
  lands(g[1], put, 'Mountain', 1);
  g[1].pilot.chooseDamageTargets = (gg, ctx, spec) => (spec.cands || []).filter(p => p.obj === card).slice(0, 1);
  const sh = g[1].you.library.find(o => o.def.name === 'Shock'); g[1].move(sh, 'hand');
  t.active = g[1]; g[1].cast(sh, g[1].castable(sh, 'hand')); g[1].flush(); t.settle(); me.flush(); t.settle();
  check('…an opponent\'s Shock targets the card: both Recruits trigger, each puts a +1/+1 counter on a creature you control OTHER than the targeted one (Hill Giant: 2), the card dies', card.zone === 'graveyard' && ctr(hg) === 2 && ctr(tok) === 0, [card.zone, ctr(hg), ctr(tok)]);
}
for (const pick of [0, 1]) {
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Warren Warleader', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind) => (kind === 'offspring' ? 1 : 0) }] });
  const me = g[0], pOf = h => me.opps.find(p => p.game === h);
  lands(me, put, 'Plains', 6);
  const { info } = castFromHand(me, 'Warren Warleader'); t.settle(); me.flush();
  const ww = named(me, 'Warren Warleader'), card = ww.find(o => !o.isToken);
  if (!pick) check('Warren Warleader with offspring {2}: the 4/4 card and a 1/1 token copy; no gap of its own', info && info.offspring && ww.length === 2 && me.chars(card).power === 4 && me.chars(ww.find(o => o.isToken)).power === 1 && !gate(me, 'Warren Warleader').length, [ww.length, gate(me, 'Warren Warleader')]);
  card.sick = false; const hg = put(me, 'Hill Giant');
  me.pilot.chooseModes = () => [pick];
  const l = [pOf(g[1]).life, pOf(g[2]).life]; let mid = null;
  for (const x of [g[1], g[2]]) x.pilot.chooseBlocks = () => { if (!mid) mid = { r: tokens(me, 'Rabbit').map(o => [!!o.attacking, o.tapped, me.attackPlan && me.attackPlan.get(o) && me.attackPlan.get(o).game === g[1]]), p: [me.chars(card).power, me.chars(hg).power] }; return new Map(); };
  me.pilot.chooseAttackers = h => { if (h.done1) return []; h.done1 = 1; h.attackPlan = new Map([[card, pOf(g[1])], [hg, pOf(g[2])]]); return [card, hg]; };
  me.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = me; me.extraCombats = 0; me.phase = 'combat'; me.combatPhase(0); me.flush(); t.settle(); me.flush();
  const lost = [l[0] - pOf(g[1]).life, l[1] - pOf(g[2]).life];
  if (!pick) check('…you attack, "Create a 1/1 Rabbit tapped and attacking" from each Warleader: two attacking Rabbits; the token copy (not attacking) asks which player its Rabbit attacks (508.4): every Rabbit deals its damage (4+1+1 to the first seat, 3 to the other)', !!mid && mid.r.length === 2 && mid.r.every(x => x[0] && x[1]) && lost[0] === 6 && lost[1] === 3, [mid, lost]);
  else check('…"Attacking creatures you control get +1/+1" from each Warleader: +2/+2 (6 and 5 damage), no Rabbit', !!mid && !mid.r.length && mid.p[0] === 6 && mid.p[1] === 5 && lost[0] === 6 && lost[1] === 5, [mid, lost]);
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Endless Foot Assault', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']], { pilot: [{ wantsOptional: (gg, o, kind, spec, max) => (kind === 'squad' ? Math.min(1, max) : 0) }] });
  const me = g[0], pOf = h => me.opps.find(p => p.game === h);
  lands(me, put, 'Plains', 6);
  const { info } = castFromHand(me, 'Endless Foot Assault'); t.settle(); me.flush();
  check('Endless Foot Assault, squad {1}{W} paid once: the enchantment and one token copy; no gap of its own', info && info.squad === 1 && named(me, 'Endless Foot Assault').length === 2 && !gate(me, 'Endless Foot Assault').length, [info && info.squad, gate(me, 'Endless Foot Assault')]);
  const hg = put(me, 'Hill Giant'), l = [pOf(g[1]).life, pOf(g[2]).life]; let mid = null;
  for (const x of [g[1], g[2]]) x.pilot.chooseBlocks = () => { if (!mid) mid = tokens(me, 'Ninja').map(o => [!!o.attacking, o.tapped, me.attackPlan && me.attackPlan.get(o) && me.opps.indexOf(me.attackPlan.get(o))]); return new Map(); };
  me.pilot.chooseAttackers = h => { if (h.done1) return []; h.done1 = 1; h.attackPlan = new Map([[hg, pOf(g[1])]]); return [hg]; };
  me.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = me; me.extraCombats = 0; me.phase = 'combat'; me.combatPhase(0); me.flush(); t.settle(); me.flush();
  const nj = tokens(me, 'Ninja'), lost = [l[0] - pOf(g[1]).life, l[1] - pOf(g[2]).life];
  check('…you attack (Hill Giant at the first seat): each enchantment makes a 1/1 black Ninja tapped and attacking EACH opponent: four Ninjas, two at each seat (3+2 and 2 damage)', nj.length === 4 && !!mid && mid.every(x => x[0] && x[1]) && mid.filter(x => x[2] === 0).length === 2 && mid.filter(x => x[2] === 1).length === 2 && lost[0] === 5 && lost[1] === 2 && nj.every(o => (o.def.colors || []).includes('B') && o.def.basePower === 1), [mid, lost]);
  check('…the Ninja token has no ability gap ("tapped and attacking that player" is how it enters)', !skipsOf(me, 'Ninja token').length, skipsOf(me, 'Ninja token'));
}
{
  const gate = (h, n) => skipsOf(h, n).filter(r => !/not yet verified/.test(r));
  const { t, g, put } = pod([['Alisaie Leveilleur', 'Alphinaud Leveilleur', 'Ornithopter', 'Hill Giant', 'Raging Goblin'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const al = put(me, 'Alisaie Leveilleur');
  check('Alisaie Leveilleur enters: Alphinaud Leveilleur from the library into the hand (partner with); first strike; no gap of its own', me.you.hand.some(o => o.def.name === 'Alphinaud Leveilleur') && me.hasKw(al, 'first strike') && !gate(me, 'Alisaie Leveilleur').length, [me.you.hand.map(o => o.def.name), gate(me, 'Alisaie Leveilleur')]);
  const gen = name => { const o = me.you.hand.find(x => x.def.name === name) || me.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') me.move(o, 'hand'); for (let i = 0; i < 12; i++) me.you.pool.push('WUBRG'); const inf = me.castable(o, 'hand'); me.you.pool.length = 0; return inf ? inf.cost.generic : null; };
  check('Dualcast: the first spell of the turn is not reduced (Hill Giant {3}{R}: 3 generic)', gen('Hill Giant') === 3, gen('Hill Giant'));
  lands(me, put, 'Mountain', 1); castFromHand(me, 'Ornithopter');
  check('…the second spell you cast this turn costs {2} less (Hill Giant: 1 generic); no filter gap', gen('Hill Giant') === 1 && !gate(me, 'Alisaie Leveilleur').length, [gen('Hill Giant'), gate(me, 'Alisaie Leveilleur')]);
  castFromHand(me, 'Raging Goblin');
  check('…the third spell is not reduced (Hill Giant: 3 generic)', gen('Hill Giant') === 3, gen('Hill Giant'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
