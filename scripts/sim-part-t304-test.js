#!/usr/bin/env node
'use strict';
// Part test T304 (14 Dec, words:create_token cards in real users' decks): rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t304-cards.json.
//   token abilities   rules.js compileGranted / compileEffect: a cost that sacrifices the token itself, "deals N damage to any
//                     target" / "to you", "counter target noncreature spell unless its controller pays {N}", "return target
//                     <type> card from your graveyard to the battlefield [tapped]", "At the beginning of your upkeep, …";
//                     cards.js tokenDef: "This token can't block." before the token's other words, "<Subtype> spells you cast
//                     cost {N} less to cast." (Pink Horror, Triskelavus, Mage's Attendant, Everquill Phoenix, Relic Robber,
//                     Pursued Whale, The Eleventh Hour)
//   amounts           read/amount.js: creatures put into YOUR graveyard from the battlefield this turn (nontoken), the total
//                     power of the creatures sacrificed this way, times you've cast a commander from the command zone, opponents
//                     dealt damage this turn (Fresh Meat, Caller of the Claw, Reign of the Pit, Jirina Kudro, You've Been Caught
//                     Stealing)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t304-cards.json')).cards;
const EF = require('../engine2/sim/effects');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const toks = (H, seat, name) => H.G(seat).bf.filter(o => o.isToken && (!name || o.def.name === name));
const noGaps = (H, label) => check(label + ': no gaps', H.skips().length === 0, H.skips());

console.log('token abilities');
row('Pink Horror: its Blue Horrors each deal 1 damage to any target when their controller casts an instant', () => {
  const H = mk({ me: ['Pink Horror', 'Opt'], op: ['Opt'], op2: [] }, { ai: true, cards });
  const ph = H.put('me:Pink Horror'); H.G('me').move(ph, 'graveyard'); H.settle();
  check('two Blue Horrors on the dying creature\'s controller\'s seat', toks(H, 'me', 'Blue Horror').length === 2 && !toks(H, 'op').length && !toks(H, 'op2').length, [H.bf('me'), H.bf('op'), H.bf('op2')]);
  H.cast('op:Opt');
  check('an opponent\'s instant: the Horrors do not trigger', H.life() === 'me=40 op=40 op2=40', H.life());
  H.cast('me:Opt');
  const lost = 120 - ['me', 'op', 'op2'].reduce((a, s) => a + H.G(s).you.life, 0);
  check('their controller\'s instant: two triggers, 1 damage each (2 in all), not to their controller', lost === 2 && H.G('me').you.life === 40, H.life());
  noGaps(H, 'Pink Horror');
});
row('Triskelavus: the Triskelavite sacrifices itself to deal 1 damage to any target', () => {
  const H = mk({ me: ['Triskelavus'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  H.put('me:Triskelavus'); H.put('op:Grizzly Bears');
  check('{1}, remove a counter: a Triskelavite', H.activate('me:Triskelavus', 0, { pool: ['C'] }) && toks(H, 'me', 'Triskelavite').length === 1 && H.ctr('me:Triskelavus') === 2, [H.bf('me'), H.ctr('me:Triskelavus')]);
  check('its ability costs only sacrificing itself', JSON.stringify(toks(H, 'me', 'Triskelavite')[0].def.activated[0].a.cost) === JSON.stringify({ tap: false, mana: null, sacrifice: { or_self: true } }));
  check('activated at op: op loses 1, the token is gone', H.activate('me:Triskelavite', 0, { aim: 'player:op' }) && H.life() === 'me=40 op=39 op2=40' && !toks(H, 'me').length, [H.life(), H.bf('me')]);
  H.activate('me:Triskelavus', 0, { pool: ['C'] });
  H.activate('me:Triskelavite', 0, { aim: 'op:Grizzly Bears' });
  check('a second one aimed at op\'s Grizzly Bears: 1 damage on it', H.ref('op:Grizzly Bears').o && H.ref('op:Grizzly Bears').o.damage === 1 && H.life() === 'me=40 op=39 op2=40', [H.bf('op'), H.life()]);
  noGaps(H, 'Triskelavus');
});
for (const pay of [false, true]) row(`Mage's Attendant: the Wizard counters a noncreature spell unless its controller pays {1} (${pay ? 'paid' : 'not paid'})`, () => {
  const H = mk({ me: ["Mage's Attendant"], op: ['Divination', 'Island'], op2: [] }, { ai: true, cards });
  H.put("me:Mage's Attendant"); const tok = toks(H, 'me', 'Wizard')[0];
  check('the Wizard is its controller\'s', !!tok && !toks(H, 'op').length);
  if (pay) H.put('op:Island');
  let used = false;
  H.resp.me = (g, v) => { if (used || !v.top || v.top.g === g) return null; used = true; g.you.pool.push('C'); const rec = tok.def.activated[0]; const info = g.activatable(tok, rec); return info ? { obj: tok, rec, info } : null; };
  H.cast('op:Divination', { pool: ['U', 'U', 'U'] });
  check('the Wizard was sacrificed', !toks(H, 'me', 'Wizard').length, H.bf('me'));
  if (pay) check('op paid {1} with its Island: Divination resolved (2 cards drawn)', H.z('op', 'hand').length === 2 && H.ref('op:Island').o.tapped, [H.z('op', 'hand'), H.bf('op')]);
  else check('op could not pay: Divination countered, nothing drawn', H.z('op', 'graveyard').includes('Divination') && H.z('op', 'hand').length === 0, [H.z('op', 'graveyard'), H.z('op', 'hand')]);
  noGaps(H, "Mage's Attendant");
});
row("Mage's Attendant: the Wizard cannot counter a creature spell", () => {
  const H = mk({ me: ["Mage's Attendant"], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put("me:Mage's Attendant"); const tok = toks(H, 'me', 'Wizard')[0];
  let offered = null;
  H.resp.me = (g, v) => { if (offered !== null || !v.top || v.top.g === g) return null; g.you.pool.push('C'); const rec = tok.def.activated[0]; const info = g.activatable(tok, rec); offered = !!info; if (info) return { obj: tok, rec, info }; g.you.pool.length = 0; return null; };
  H.cast('op:Hill Giant', { pool: ['R', 'R', 'R', 'R'] });
  check('Hill Giant resolved', H.bf('op').includes('Hill Giant'), [H.bf('op'), H.bf('me'), offered]);
});
row('Everquill Phoenix: the Feather returns a Phoenix card from its controller\'s graveyard, tapped', () => {
  const H = mk({ me: ['Everquill Phoenix', 'Hill Giant'], op: ['Everquill Phoenix'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), d = H.def('Everquill Phoenix'); let e = null;
  for (const a of d.abilities) for (const x of a.effects || []) if (x && x.op === 'create_token') e = e || x;
  EF.run(g, [e], { src: H.find('me:Everquill Phoenix') }); H.settle();
  check('a Feather (an artifact, not a creature)', toks(H, 'me', 'Feather').length === 1 && !toks(H, 'me', 'Feather')[0].def.types.has('creature'), H.bf('me'));
  g.move(H.find('me:Hill Giant'), 'graveyard'); g.move(H.find('me:Everquill Phoenix'), 'graveyard'); H.G('op').move(H.find('op:Everquill Phoenix'), 'graveyard');
  check('{1}, sacrifice the Feather: activated', H.activate('me:Feather', 0, { pool: ['C'] }) === true);
  check('its controller\'s Everquill Phoenix returns tapped; Hill Giant (not a Phoenix) stays', H.bf('me').includes('Everquill Phoenix(T)') && H.z('me', 'graveyard').includes('Hill Giant') && !toks(H, 'me', 'Feather').length, [H.bf('me'), H.z('me', 'graveyard')]);
  check('WHO: op\'s Everquill Phoenix stays in op\'s graveyard', H.z('op', 'graveyard').includes('Everquill Phoenix') && !H.bf('op').length, [H.z('op', 'graveyard'), H.bf('op')]);
  noGaps(H, 'Everquill Phoenix');
});
row('Relic Robber: the Goblin Construct is the damaged player\'s; it can\'t block and deals 1 damage to its controller each of their upkeeps', () => {
  const H = mk({ me: ['Relic Robber', 'Grizzly Bears'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Relic Robber'); H.turn('me', { attack: [['me:Relic Robber', 'op']] });
  const gc = toks(H, 'op', 'Goblin Construct')[0];
  check('op (dealt combat damage) gets the Goblin Construct; no one else', !!gc && !toks(H, 'me').length && !toks(H, 'op2').length, [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('the Construct can\'t block', !!gc && (gc.def.restrictions || []).some(r => r.kind === 'cant_block'));
  const b0 = H.put('me:Grizzly Bears');
  check('Table#canBlock: the Construct cannot block Grizzly Bears', !!gc && !H.t.canBlock(H.G('op'), gc, H.G('me'), b0));
  const life0 = H.G('op').you.life;
  H.turn('op2', {}); H.turn('me', {});
  check('no damage on other players\' upkeeps', H.G('op').you.life === life0 && H.G('me').you.life === 40 && H.G('op2').you.life === 40, H.life());
  H.turn('op', {});
  check('op\'s upkeep: the Construct deals 1 damage to op', H.G('op').you.life === life0 - 1 && H.G('me').you.life === 40 && H.G('op2').you.life === 40, H.life());
  noGaps(H, 'Relic Robber');
});
row('Pursued Whale: each opponent gets a Pirate that can\'t block; its controller\'s creatures attack each combat', () => {
  const H = mk({ me: ['Pursued Whale'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Pursued Whale');
  check('op and op2 each get one Pirate; its controller none', toks(H, 'op', 'Pirate').length === 1 && toks(H, 'op2', 'Pirate').length === 1 && !toks(H, 'me').length, [H.bf('me'), H.bf('op'), H.bf('op2')]);
  const pir = toks(H, 'op', 'Pirate')[0];
  check('the Pirate can\'t block', (pir.def.restrictions || []).some(r => r.kind === 'cant_block'));
  H.put('op:Hill Giant');
  H.turn('op', {});
  check('op\'s Pirate and Hill Giant both attacked', H.log(/attack with/).some(l => /Pirate/.test(l) && /Hill Giant/.test(l)), H.log(/attack/));
  noGaps(H, 'Pursued Whale');
});
row('The Eleventh Hour: the Human makes its controller\'s Doctor spells cost {1} less', () => {
  const H = mk({ me: ['The Eleventh Hour', 'The Fifth Doctor', 'Hill Giant'], op: ['The Fifth Doctor'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), ab = H.def('The Eleventh Hour').abilities.find(a => /^II\b/.test(a.text));
  EF.run(g, ab.effects, { src: H.find('me:The Eleventh Hour'), abilityText: ab.text }); H.settle();
  check('chapter II: a Food and a Human', toks(H, 'me', 'Human').length === 1 && toks(H, 'me', 'Food').length === 1, H.bf('me'));
  const cost = (seat, n) => { const gg = H.G(seat), o = H.find(seat + ':' + n); gg.move(o, 'hand'); return gg.spellCost(o).generic; };
  check('The Fifth Doctor ({2}{W}{U}) costs {1}{W}{U}', cost('me', 'The Fifth Doctor') === 1);
  check('Hill Giant (not a Doctor) costs {3}{R}', cost('me', 'Hill Giant') === 3);
  check('WHO: op\'s Doctor still costs {2}{W}{U}', cost('op', 'The Fifth Doctor') === 2);
});

console.log('amounts');
for (const [card, want] of [['Fresh Meat', 2], ['Caller of the Claw', 1]]) row(`${card}: counts creatures put into its controller's graveyard from the battlefield this turn`, () => {
  const H = mk({ me: [card, 'Hill Giant', 'Raise the Alarm'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.cast('me:Raise the Alarm'); H.put('op:Hill Giant');
  const me = H.G('me'), op = H.G('op');
  me.move(me.bf.find(o => o.def.name === 'Hill Giant'), 'graveyard'); me.move(me.bf.find(o => o.isToken), 'graveyard'); op.move(op.bf.find(o => o.def.name === 'Hill Giant'), 'graveyard'); H.settle();
  H.cast('me:' + card);
  const name = card === 'Fresh Meat' ? 'Beast' : 'Bear';
  check(`${want} ${name}(s): ${card === 'Fresh Meat' ? 'Hill Giant and the Soldier token' : 'Hill Giant only (nontoken)'}; op's Hill Giant not counted`, toks(H, 'me', name).length === want, H.bf('me'));
  check('WHO: no token for the opponents', !toks(H, 'op').length && !toks(H, 'op2').length);
  noGaps(H, card);
});
row('Reign of the Pit: the Demon is X/X, X = the total power of the creatures sacrificed this way', () => {
  const H = mk({ me: ['Reign of the Pit', 'Hill Giant'], op: ['Craw Wurm'], op2: ['Llanowar Elves'] }, { ai: true, cards });
  H.put('me:Hill Giant'); H.put('op:Craw Wurm'); H.put('op2:Llanowar Elves');
  H.cast('me:Reign of the Pit');
  check('every player sacrificed their creature', !H.bf('op').length && !H.bf('op2').length && !H.bf('me').includes('Hill Giant'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('a 10/10 flying Demon (3 + 6 + 1) for the caster only', H.pt('me:Demon') === '10/10' && H.kws('me:Demon').includes('flying') && !toks(H, 'op').length && !toks(H, 'op2').length, [H.pt('me:Demon'), H.kws('me:Demon')]);
  noGaps(H, 'Reign of the Pit');
});
row('Jirina Kudro: one Human Soldier for each time its controller cast a commander from the command zone', () => {
  const H = mk({ me: ['Jirina Kudro'], op: [], op2: [] }, { ai: true, cards });
  H.G('me').you.commanderCasts = 2; H.G('op').you.commanderCasts = 5;
  H.put('me:Jirina Kudro');
  check('2 Human Soldiers (its controller\'s 2 casts, not op\'s 5)', toks(H, 'me', 'Human Soldier').length === 2 && !toks(H, 'op').length, H.bf('me'));
  noGaps(H, 'Jirina Kudro');
});
for (const hit of [0, 1, 2]) row(`You've Been Caught Stealing (Bribe the Guards): a Treasure for each opponent dealt damage this turn (${hit})`, () => {
  const H = mk({ me: ["You've Been Caught Stealing", 'Lightning Bolt', 'Shock'], op: [], op2: [] }, { ai: true, cards });
  if (hit >= 1) H.cast('me:Lightning Bolt', { aim: 'player:op' });
  if (hit >= 2) H.cast('me:Shock', { aim: 'player:op2' });
  H.cast("me:You've Been Caught Stealing", { modes: [1] });
  check(`${hit} Treasure(s) for the caster`, toks(H, 'me', 'Treasure').length === hit && !toks(H, 'op').length && !toks(H, 'op2').length, [H.bf('me'), H.life()]);
});
row("You've Been Caught Stealing: damage to its caster is not an opponent's", () => {
  const H = mk({ me: ["You've Been Caught Stealing"], op: ['Lightning Bolt'], op2: [] }, { ai: true, cards });
  H.cast('op:Lightning Bolt', { aim: 'player:me' });
  H.cast("me:You've Been Caught Stealing", { modes: [1] });
  check('no Treasure', !toks(H, 'me', 'Treasure').length, [H.bf('me'), H.life()]);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
