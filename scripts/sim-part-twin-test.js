#!/usr/bin/env node
'use strict';
// Real public Commander decks (Archidekt, 24 Dec 2026) played at four-player tables: what their logs showed the engine misread or
// the AI misplay. Each row sets a board on the three-seat table of scripts/sim-seat-harness.js and checks the outcome the rules
// give. Card rows + IR: scripts/fixtures/parts/twin-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { makePilot } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/twin-cards.json')).cards.filter(c => c && c.row);

let passed = 0, failed = 0;
const F = require('../engine2/sim/filter');
const ER = require('../engine2/sim/effects');
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const table = (me, op, op2) => mk({ me, op: op || ['Plains x8'], op2: op2 || ['Plains x8'] }, { ai: true, cards });
const puts = (H, seat, name, n) => { for (let i = 0; i < n; i++) H.put(seat + ':' + name); };
const did = (log, re) => log.some(s => re.test(s));
/** One turn of seat `me` played by the real pilot. Returns { H, g, log } (log: the lines of that turn). */
function turn(me, op, setup, op2) {
  const H = table(me, op, op2); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));   // (no opening hand, no commander: only what the row sets)
  setup(H, g);
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  return { H, g, log };
}

console.log('"dies while you\'re the monarch"; "with the greatest power among creatures your opponents control" (a1)');
row('Padishah Emperor Shaddam IV', () => {
  for (const monarch of [true, false]) {
    const H = table(['Padishah Emperor Shaddam IV', 'Grizzly Bears', 'Swamp x20'], ['Hill Giant', 'Savannah Lions', 'Plains x20'], ['Craw Wurm', 'Forest x20']);
    puts(H, 'me', 'Swamp', 7); H.put('op:Hill Giant'); H.put('op:Savannah Lions'); H.put('op2:Craw Wurm'); H.put('me:Grizzly Bears');
    H.cast('me:Padishah Emperor Shaddam IV');
    if (!monarch) { H.G('me').you.monarch = false; if (H.t.monarch !== undefined) H.t.monarch = null; }
    const life = H.G('me').you.life;
    H.turn('me', {});
    check(`monarch ${monarch}: the end step destroys the greatest power among the opponents' creatures (Craw Wurm)`, !H.bf('op2').includes('Craw Wurm') && H.bf('op').includes('Hill Giant') && H.bf('me').includes('Grizzly Bears'), [H.bf('op'), H.bf('op2')]);
    check(`monarch ${monarch}: a Treasure for 1 life only while the monarch`, H.bf('me').includes('Treasure') === monarch && H.G('me').you.life === life - (monarch ? 1 : 0), [H.bf('me'), H.G('me').you.life]);
    check(`monarch ${monarch}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('A discard cost whose card kind only the printed cost says (a1 game 1: Trade Routes discarded Lethal Scheme)');
row('Trade Routes', () => {
  for (const land of [false, true]) {
    const H = table(['Trade Routes', 'Lightning Bolt', 'Hill Giant', 'Island x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Island', 4); H.put('me:Trade Routes'); H.put('me:Lightning Bolt', 'hand'); H.put('me:Hill Giant', 'hand'); if (land) H.put('me:Island', 'hand');
    let err = null; try { H.activate('me:Trade Routes', 1); } catch (e) { err = e.message; }
    const gy = H.z('me', 'graveyard');
    check(`land in hand ${land}: only a land card pays "Discard a land card"`, land ? gy.join() === 'Island' && H.z('me', 'hand').length === 3 : gy.length === 0 && H.z('me', 'hand').length === 2, [err, gy, H.z('me', 'hand')]);
  }
});

console.log('"Sacrifice X creatures" is no one-fodder sacrifice outlet (a2 game 19: the pilot asked a filter of the cost words)');
row('Krav, the Unredeemed', () => {
  const { H, g } = turn(['Krav, the Unredeemed', 'Savannah Lions x3', 'Swamp x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Swamp', 4); H.put('me:Krav, the Unredeemed'); puts(H, 'me', 'Savannah Lions', 3); });
  check('the pilot\'s turn records no gap', H.skips().length === 0, H.skips());
  const life = g.you.life, hand = g.you.hand.length;
  H.activate('me:Krav, the Unredeemed', 0, { x: 3 });
  const krav = g.bf.find(o => o.def.name === 'Krav, the Unredeemed');
  check('X = 3: three creatures sacrificed, three cards, 3 life, three +1/+1 counters', !H.bf('me').some(n => /Savannah Lions/.test(n)) && g.you.hand.length === hand + 3 && g.you.life === life + 3 && krav && (krav.counters || {})['+1/+1'] === 3, [H.bf('me'), g.you.hand.length - hand, g.you.life - life, krav && krav.counters]);
});

console.log('"If that card is snow / legendary": a supertype of the card just handled (a3)');
row('Scrying Sheets', () => {
  for (const [top, want] of [['Snow-Covered Island', true], ['Hill Giant', false]]) {
    const H = table(['Scrying Sheets', 'Snow-Covered Island x3', 'Hill Giant', 'Savannah Lions']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Scrying Sheets'); H.put('me:Snow-Covered Island'); H.put('me:Snow-Covered Island');
    const o = g.you.library.find(x => x.def.name === top); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o);
    H.activate('me:Scrying Sheets', 0);
    check(`top ${top}: ${want ? 'put into hand' : 'stays on top'}`, want ? H.z('me', 'hand').join() === top : H.z('me', 'hand').length === 0 && g.you.library[0] === o, H.z('me', 'hand'));
    check(`top ${top}: no gap`, H.skips().length === 0, H.skips());
  }
});
row('Instrument of the Bards', () => {
  for (const [n, card, treasure] of [[1, 'Isamaru, Hound of Konda', true], [4, 'Hill Giant', false], [5, null, false]]) {
    const H = table(['Instrument of the Bards', 'Forest x6', 'Isamaru, Hound of Konda', 'Hill Giant']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Forest', 4); const I = H.put('me:Instrument of the Bards'); I.counters = { harmony: n };
    H.activate('me:Instrument of the Bards', 0);
    check(`${n} harmony counters: ${card || 'nothing'} found, ${treasure ? 'a' : 'no'} Treasure`, H.z('me', 'hand').join() === (card || '') && H.bf('me').includes('Treasure') === treasure && H.skips().length === 0, [H.z('me', 'hand'), H.bf('me'), H.skips()]);
  }
});

console.log('"At the beginning of your upkeep, if this creature isn\'t prepared, it becomes prepared." (a3)');
row('Stingerquill Voxmancer', () => {
  const H = table(['Stingerquill Voxmancer', 'Swamp x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const S = H.put('me:Stingerquill Voxmancer'); let at = null;
  H.turn('me', { main1: () => { at = !!S.prepared; } });
  check('prepared by its upkeep trigger, no gap', at === true && H.skips().length === 0, [at, H.skips()]);
  const n = H.log(/becomes prepared/, 99).length;
  H.turn('me', {});
  check('already prepared: the trigger does not fire again', H.log(/becomes prepared/, 99).length === n && S.prepared === true, H.log(/prepared/, 9));
});

console.log('A clone that enters with the copied permanent\'s counters (a3: Dominion Saboteur)');
row('Dominion Saboteur', () => {
  const H = table(['Dominion Saboteur', 'Island x20'], ['Isamaru, Hound of Konda', 'Plains x20']); const g = H.G('me');
  puts(H, 'me', 'Island', 5); const I = H.put('op:Isamaru, Hound of Konda'); I.counters = { '+1/+1': 2, shield: 1 };
  H.cast('me:Dominion Saboteur');
  const c = g.bf.find(o => o.def.name === 'Isamaru, Hound of Konda');
  check('a nonlegendary Isamaru with two +1/+1 counters and a shield counter', !!c && !c.def.isLegendary && (c.counters || {})['+1/+1'] === 2 && c.counters.shield === 1 && g.chars(c).power === 4 && H.skips().length === 0, [c && c.counters, H.skips()]);
});

console.log('"For each player who controlled a permanent destroyed this way, search your library for a basic land card or a Desert card" (a3)');
row('Shai-Hulud', () => {
  const H = table(['Shai-Hulud', 'Forest x12', 'Sol Ring'], ['Glorious Anthem', 'Sol Ring', 'Plains x20'], ['Darksteel Ingot', 'Forest x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Forest', 9); H.put('me:Sol Ring'); H.put('op:Glorious Anthem'); H.put('op:Sol Ring'); H.put('op2:Darksteel Ingot');
  H.cast('me:Shai-Hulud');
  check('artifacts and enchantments destroyed, the indestructible one stays', H.bf('op').length === 0 && H.bf('op2').join() === 'Darksteel Ingot' && !H.bf('me').some(n => /Sol Ring/.test(n)), [H.bf('op'), H.bf('op2')]);
  check('two players had a permanent destroyed: two lands enter tapped', H.bf('me').filter(n => n === 'Forest(T)').length === 2 && H.bf('me').filter(n => /^Forest/.test(n)).length === 11 && H.skips().length === 0, [H.bf('me'), H.skips()]);
});

console.log('"For each opponent, create two … tokens … They gain haste": the tokens made (a3 game 66)');
row('Furygale Flocking', () => {
  const H = table(['Furygale Flocking', 'Mountain x12', 'Savannah Lions']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Mountain', 10); const L = H.put('me:Savannah Lions'); L.sick = true;
  H.cast('me:Furygale Flocking');
  const els = g.bf.filter(o => o.def.name === 'Elemental');
  check('two Elementals for each of the two opponents, each with haste; the Lions get none', els.length === 4 && els.every(o => g.hasKw(o, 'haste')) && !g.hasKw(L, 'haste') && H.skips().length === 0, [els.length, H.skips()]);
});

console.log('"for each opponent, put X -1/-1 counters on up to one target creature that player controls" (a4: Hapatra, the Desert Fang)');
row('Hapatra, the Desert Fang', () => {
  for (const gy of [true, false]) {
    const H = table(['Hapatra, the Desert Fang', 'Hill Giant', 'Savannah Lions', 'Swamp x12'], ['Savannah Lions', 'Craw Wurm', 'Plains x20'], ['Hill Giant', 'Forest x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Swamp', 5); H.put('me:Savannah Lions'); if (gy) H.put('me:Hill Giant', 'graveyard'); H.put('op:Savannah Lions'); H.put('op:Craw Wurm'); H.put('op2:Hill Giant');
    H.cast('me:Hapatra, the Desert Fang');
    if (gy) check('X = 4: each opponent\'s best creature gets four -1/-1 counters and dies; its own creature gets none', H.bf('op').join() === 'Savannah Lions' && H.bf('op2').length === 0 && H.bf('me').includes('Savannah Lions') && H.skips().length === 0, [H.bf('op'), H.bf('op2'), H.skips()]);
    else check('an empty graveyard: X = 0, no counter', H.bf('op').length === 2 && H.bf('op2').length === 1 && H.G('op').bf.every(o => !o.counters || !o.counters['-1/-1']) && H.skips().length === 0, [H.bf('op'), H.skips()]);
  }
});

console.log('A granted "sacrifice this creature unless it attacked this turn" (a4: Instill Furor)');
row('Instill Furor', () => {
  for (const attacks of [false, true]) {
    const H = table(['Instill Furor', 'Mountain x12'], ['Savannah Lions', 'Plains x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Mountain', 3); H.put('op:Savannah Lions');
    H.cast('me:Instill Furor', { aim: 'op:Savannah Lions' });
    H.turn('op', attacks ? { attack: [['op:Savannah Lions', 'me']] } : {});
    check(`attacked ${attacks}: ${attacks ? 'kept' : 'sacrificed at its controller\'s end step'}`, H.bf('op').some(n => /Savannah Lions/.test(n)) === attacks && H.skips().length === 0, [H.bf('op'), H.skips()]);
  }
});

console.log('"the number of cards that were put into target player\'s graveyard from their library this turn" (a4: Cruel Calculations)');
row('Cruel Calculations', () => {
  const H = table(['Cruel Calculations', 'Glimpse the Unthinkable', 'Island x30'], ['Plains x30'], ['Forest x30']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Island', 6); H.put('me:Glimpse the Unthinkable', 'hand'); H.put('me:Cruel Calculations', 'hand');
  H.cast('me:Glimpse the Unthinkable');
  const milled = Math.max(H.z('op', 'graveyard').length, H.z('op2', 'graveyard').length);
  H.cast('me:Cruel Calculations');
  check('ten cards milled from one opponent: ten cards drawn, counting that player', milled === 10 && g.you.hand.length === 10 && H.skips().length === 0, [milled, g.you.hand.length, H.skips()]);
});

console.log('"Add two mana of any one color and two mana of any other color. Spend this mana only to cast creature or enchantment spells." (a4)');
row('Open the Omenpaths', () => {
  const H = table(['Open the Omenpaths', 'Mountain x30']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Mountain', 3); H.put('me:Open the Omenpaths', 'hand');
  H.cast('me:Open the Omenpaths', { keepPool: true, modes: [0] });
  const us = g.you.pool.slice(-4), cols = [...new Set(us.map(String))];
  check('four mana of two colours, two of each, every unit restricted', H.log(/mana of another colour/, 3).length === 1 && us.length === 4 && cols.length === 2 && cols.every(c => us.filter(u => String(u) === c).length === 2) && us.every(u => typeof u === 'object' && typeof u.only === 'function') && H.skips().length === 0, [us.map(String), H.skips()]);
});

console.log('"that player adds one mana of any type that land produced, and this enchantment deals 1 damage to the player" (online mix23: Overabundance)');
row('Overabundance', () => {
  const H = table(['Overabundance', 'Hill Giant', 'Mountain x30'], ['Savannah Lions', 'Plains x30']); const g = H.G('me'), o = H.G('op');
  g.you.hand.slice().forEach(x => g.move(x, 'library'));
  puts(H, 'me', 'Mountain', 2); H.put('me:Overabundance'); H.put('me:Hill Giant', 'hand');
  H.cast('me:Hill Giant', { noMana: true });
  check('two Mountains pay for a four-mana spell; 1 damage for each land tapped', H.bf('me').includes('Hill Giant') && g.you.life === 38 && H.skips().length === 0, [H.bf('me'), g.you.life, H.skips()]);
  H.put('op:Plains'); H.put('op:Savannah Lions', 'hand'); H.cast('op:Savannah Lions', { noMana: true });
  check('another player\'s land: that player takes the damage', H.bf('op').includes('Savannah Lions') && o.you.life === 39 && g.you.life === 38, [o.you.life, g.you.life]);
});

console.log('AI no-ops: a counted draw/edict of zero; a protective modal spell on its own turn (a2-a4)');
row('Shamanic Revelation', () => {
  let r = turn(['Shamanic Revelation', 'Forest x20'], null, (H, g) => { puts(H, 'me', 'Forest', 6); H.put('me:Shamanic Revelation', 'hand'); });
  check('no creature: not cast', !did(r.log, /cast Shamanic Revelation/), r.log);
  r = turn(['Shamanic Revelation', 'Hill Giant', 'Forest x20'], null, (H, g) => { puts(H, 'me', 'Forest', 6); H.put('me:Hill Giant'); H.put('me:Shamanic Revelation', 'hand'); });
  check('a creature: cast', did(r.log, /cast Shamanic Revelation/), r.log);
});
row('Urborg Justice', () => {
  const r = turn(['Urborg Justice', 'Swamp x20'], ['Hill Giant', 'Plains x8'], (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('op:Hill Giant'); H.put('me:Urborg Justice', 'hand'); });
  check('no creature of ours died this turn: not cast', !did(r.log, /cast Urborg Justice/), r.log);
});
row('Restoration Magic', () => {
  const r = turn(['Restoration Magic', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Plains', 3); H.put('me:Restoration Magic', 'hand'); });
  check('not cast on its own turn at a land', !did(r.log, /cast Restoration Magic/), r.log);
  const H = mk({ me: ['Restoration Magic', 'Hill Giant', 'Plains x8'], op: ['Murder', 'Swamp x8'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  puts(H, 'me', 'Plains', 3); const y = H.put('me:Hill Giant'); H.put('me:Restoration Magic', 'hand'); H.put('op:Murder', 'hand');
  H.cast('op:Murder', { pool: ['B', 'B', 'C'], aim: y }); H.settle();
  check('cast in answer to Murder: the Giant lives', y.zone === 'battlefield' && g.you.graveyard.some(x => x.def.name === 'Restoration Magic'), [y.zone, H.log(/./, 99).slice(-6)]);
});

console.log('"Whenever one or more Elves you control attack, they gain deathtouch"; "mana value equal to that spell\'s mana value" (a5)');
row('Tyvar the Bellicose', () => {
  const H = table(['Tyvar the Bellicose', 'Elvish Warrior x2', 'Savannah Lions', 'Forest x20']); const g = H.G('me');
  H.put('me:Tyvar the Bellicose'); const a = H.put('me:Elvish Warrior'), b = H.put('me:Elvish Warrior'), l = H.put('me:Savannah Lions');
  H.turn('me', { attack: [['me:Elvish Warrior', 'op'], ['me:Savannah Lions', 'op']] });
  check('the attacking Elf has deathtouch, the staying Elf and the attacking Lions do not', H.log(/gains? deathtouch/).length === 1 && H.log(/Elvish Warrior gains deathtouch/).length === 1 && H.skips().filter(s => /Tyvar/.test(s)).length === 0, [H.log(/deathtouch|Tyvar/), H.skips()]);
});
row('Krile Baldesion', () => {
  const H = table(['Krile Baldesion', 'Divination', 'Savannah Lions', 'Hill Giant', 'Island x20']); const g = H.G('me');
  H.put('me:Krile Baldesion'); H.put('me:Savannah Lions', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Divination', 'hand');
  H.cast('me:Divination'); H.settle();
  check('a 3-mana spell returns no creature card of another mana value; no gap', H.z('me', 'graveyard').includes('Savannah Lions') && H.z('me', 'graveyard').includes('Hill Giant') && !H.skips().some(s => /Krile/.test(s)), [H.z('me', 'graveyard'), H.skips()]);
  const H2 = table(['Krile Baldesion', 'Divination', 'Centaur Courser', 'Hill Giant', 'Island x20']); const g2 = H2.G('me');
  H2.put('me:Krile Baldesion'); H2.put('me:Centaur Courser', 'graveyard'); H2.put('me:Hill Giant', 'graveyard'); H2.put('me:Divination', 'hand');
  H2.cast('me:Divination'); H2.settle();
  check('the 3-mana creature card comes back, the 4-mana one stays', H2.z('me', 'hand').includes('Centaur Courser') && H2.z('me', 'graveyard').includes('Hill Giant'), [H2.z('me', 'hand'), H2.z('me', 'graveyard'), H2.log(/Krile|return/)]);
});

row('Ruric Thar, Magecrusher: "hexproof as long as they haven\'t dealt combat damage yet"', () => {
  const H = table(['Ruric Thar, Magecrusher', 'Forest x20']); const g = H.G('me');
  const r = H.put('me:Ruric Thar, Magecrusher'); H.settle(); r.sick = false;
  const before = g.hasKw(r, 'hexproof');
  H.turn('me', { attack: [['me:Ruric Thar, Magecrusher', 'op']] });
  check('hexproof until it hits, then not; no gap', before && !g.hasKw(r, 'hexproof') && !H.skips().length, [before, g.hasKw(r, 'hexproof'), H.skips()]);
});

row('Stinging Vitriol: "You choose a nonland card from it. They discard that card."', () => {
  const H = table(['Stinging Vitriol', 'Swamp x20'], ['Hill Giant', 'Savannah Lions', 'Plains x8']); const o = H.G('op');
  o.you.hand.slice().forEach(x => o.move(x, 'library')); H.put('op:Plains', 'hand'); H.put('op:Hill Giant', 'hand'); H.put('op:Savannah Lions', 'hand');
  H.put('me:Stinging Vitriol', 'hand'); H.cast('me:Stinging Vitriol', { aim: 'op' }); H.settle();
  check('2 damage and a nonland card discarded; the land stays; no gap', o.you.life === 38 && H.z('op', 'hand').length === 2 && H.z('op', 'hand').includes('Plains') && !H.skips().length, [o.you.life, H.z('op', 'hand'), H.skips()]);
});
row('Indulge // Excess: "each creature you controlled that dealt combat damage to a player this turn"', () => {
  const H = table(['Savannah Lions', 'Grizzly Bears', 'Plains x20']); const g = H.G('me');
  const l = H.put('me:Savannah Lions'), b = H.put('me:Grizzly Bears'); l.sick = b.sick = false;
  const f = { kind: 'count', of: { controller: 'you', types: ['creature'], text: 'that dealt combat damage to a player this turn' } };
  let n = null; H.turn('me', { attack: [['me:Savannah Lions', 'op']], main2: () => { n = F.quantity(g, f, { src: l }, 0); } });
  check('the attacker that hit counts, the one that stayed home does not', n === 1, [n]);
});

row('Grisly Sigil: "Choose target creature or planeswalker. If it was dealt noncombat damage this turn, … 3 damage to it … Otherwise, … 1"', () => {
  let H = table(['Grisly Sigil', 'Swamp x20'], ['Savannah Lions', 'Plains x8']);
  const l = H.put('op:Savannah Lions'); H.put('me:Grisly Sigil', 'hand'); H.cast('me:Grisly Sigil'); H.settle();
  check('an unhurt target: 1 damage, 1 life; no gap', l.zone === 'graveyard' && H.G('me').you.life === 41 && !H.skips().length, [l.zone, H.G('me').you.life, H.skips()]);
  H = table(['Grisly Sigil', 'Swamp x20'], ['Savannah Lions', 'Hill Giant', 'Plains x8']); const o = H.G('op');
  H.put('op:Savannah Lions'); const h = H.put('op:Hill Giant'); o.damageCreature(h, 1, null, {});
  H.put('me:Grisly Sigil', 'hand'); H.cast('me:Grisly Sigil'); H.settle();
  check('a creature dealt noncombat damage this turn: 3 damage, 3 life', h.zone === 'graveyard' && H.G('me').you.life === 43 && !H.skips().length, [h.zone, H.G('me').you.life, H.skips()]);
});

row('Violent Echoes: "If excess damage was dealt to that permanent this way, empower Jace X"', () => {
  const H = table(['Violent Echoes', 'Mountain x20'], ['Savannah Lions', 'Plains x8']);
  const l = H.put('op:Savannah Lions'); H.put('me:Violent Echoes', 'hand'); H.cast('me:Violent Echoes', { aim: l }); H.settle();
  const j = H.G('me').bf.find(o => o.def.name === 'Jace');
  check('6 damage to a 2/1: a Jace token with 5 loyalty; no gap', l.zone === 'graveyard' && !!j && j.counters.loyalty === 5 && !H.skips().length, [l.zone, j && j.counters, H.skips()]);
});

row('AI no-ops (a6): Protection Magic with no creature; Tip the Scales with nothing to sacrifice', () => {
  let r = turn(['Protection Magic', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Plains', 3); H.put('me:Protection Magic', 'hand'); });
  check('Protection Magic: no creature, not cast', !did(r.log, /cast Protection Magic/), r.log);
  r = turn(['Protection Magic', 'Savannah Lions', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Plains', 3); H.put('me:Savannah Lions'); H.put('me:Protection Magic', 'hand'); });
  check('Protection Magic: a creature of ours, cast', did(r.log, /cast Protection Magic/), r.log);
  r = turn(['Tip the Scales', 'Swamp x20'], ['Hill Giant', 'Plains x8'], (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('op:Hill Giant'); H.put('me:Tip the Scales', 'hand'); });
  check('Tip the Scales: no creature to sacrifice, not cast', !did(r.log, /cast Tip the Scales/), r.log);
});

row('Everquill Phoenix mutated over Neriv: "Whenever Neriv attacks" still triggers (a6)', () => {
  const H = table(['Neriv, Crackling Vanguard', 'Everquill Phoenix', 'Mountain x20']); const g = H.G('me');
  const n = H.put('me:Neriv, Crackling Vanguard'); H.settle(); n.sick = false; const p = H.put('me:Everquill Phoenix', 'hand');
  g.pilot.chooseMutateOnTop = () => true; p.mutateOnto = n; g.mutate(p); H.settle();
  H.turn('me', { attack: [['me:Everquill Phoenix', 'op']] });
  check('the attack trigger exiles two cards (Goblin and Feather tokens); no gap', H.log(/exile \w+, \w+$/).length === 1 && !H.skips().length, [H.log(/exile|Neriv/), H.skips()]);
});

console.log('"prepared spell", "each creature you control becomes prepared", "that attacked this turn becomes prepared", "it becomes unprepared" (a5)');
row('Codie, Ravenous Codex', () => {
  const H = mk({ me: ['Codie, Ravenous Codex', 'Joined Researchers', 'Plains x30'], op: ['Plains x30'], op2: ['Plains x30'] }, { ai: true, cards }); const g = H.G('me');
  const c = H.put('me:Codie, Ravenous Codex'); const j = H.put('me:Joined Researchers'); H.settle(); c.sick = false;
  H.activate('me:Codie, Ravenous Codex', 0, { pool: ['W', 'U', 'B', 'R', 'G'] }); H.settle();
  check('"{W}{U}{B}{R}{G}, {T}: Each creature you control becomes prepared"', j.prepared === true && !H.skips().length, [j.prepared, H.skips()]);
  const h0 = g.you.hand.length; H.t.active = g; g.phase = 'main1'; g.you.pool.push('W', 'W', 'W', 'C'); g.castPrepared(j); H.settle();
  check('the prepared spell is copied: Secret Rendezvous twice', g.you.hand.length - h0 === 6 && H.log(/copy Joined Researchers/).length === 1, [g.you.hand.length - h0, H.log(/copy|draws/)]);
});
row('Hexhaven Dueling Arena', () => {
  const H = mk({ me: ['Hexhaven Dueling Arena', 'Joined Researchers', 'Plains x30'], op: ['Plains x30'], op2: ['Plains x30'] }, { ai: true, cards }); const g = H.G('me');
  const j = H.put('me:Joined Researchers'); const a = H.put('me:Hexhaven Dueling Arena'); H.settle(); H.t.active = g; g.phase = 'main1';
  H.activate('me:Hexhaven Dueling Arena', 1, { pool: ['C', 'C', 'C', 'C'] }); H.settle();
  check('"{4}, {T}: Target creature becomes prepared"; no gap', j.prepared === true && !H.skips().length, [j.prepared, H.skips()]);
  const H2 = mk({ me: ['Hexhaven Dueling Arena', 'Joined Researchers', 'Plains x30'], op: ['Plains x30'], op2: ['Plains x30'] }, { ai: true, cards }); const g2 = H2.G('me');
  const j2 = H2.put('me:Joined Researchers'); H2.put('me:Hexhaven Dueling Arena'); H2.settle();
  check('"target creature that attacked this turn": none attacked, the AI does not use it', ER.estimate(g2, g2.bf.find(o => o.def.name === 'Hexhaven Dueling Arena').def.activated[0].a.effects, {}) < 0, null);
});
row('Infinite Coursework', () => {
  const H = mk({ me: ['Infinite Coursework', 'Joined Researchers', 'Plains x30'], op: ['Plains x30'], op2: ['Plains x30'] }, { ai: true, cards }); const g = H.G('me');
  const j = H.put('me:Joined Researchers'); H.settle(); j.prepared = true;
  H.put('me:Infinite Coursework', 'hand'); H.aim(g, 'me:Joined Researchers'); H.cast('me:Infinite Coursework'); H.settle();
  check('"tap enchanted creature. It becomes unprepared."; no gap', j.tapped && j.prepared === false && !H.skips().length, [j.tapped, j.prepared, H.skips()]);
});

row('AI (a7): Final Fortune only with lethal on board; Toxic Deluge not for X=0', () => {
  let r = turn(['Final Fortune', 'Mountain x20'], null, (H, g) => { puts(H, 'me', 'Mountain', 3); H.put('me:Final Fortune', 'hand'); });
  check('Final Fortune with no creature: not cast (it would lose the game)', !did(r.log, /cast Final Fortune/), r.log);
  r = turn(['Toxic Deluge', 'Swamp x20'], null, (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('me:Toxic Deluge', 'hand'); });
  check('Toxic Deluge with no opposing creature: not cast', !did(r.log, /cast Toxic Deluge/), r.log);
  r = turn(['Toxic Deluge', 'Swamp x20'], ['Hill Giant x2', 'Savannah Lions', 'Plains x8'], (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('op:Hill Giant'); H.put('op:Hill Giant'); H.put('op:Savannah Lions'); H.put('me:Toxic Deluge', 'hand'); }, ['Hill Giant', 'Grizzly Bears', 'Plains x8']);
  check('Toxic Deluge into a board: cast, X paid', did(r.log, /cast Toxic Deluge/) && did(r.log, /pays \d+ life/), r.log.filter(s => /Deluge|pays/.test(s)));
});

row('Nearby Planet: "Rangeling (This card is every land type …)" (a7)', () => {
  const H = table(['Nearby Planet', 'Plains x30']); const g = H.G('me');
  H.put('me:Plains'); const n = H.put('me:Nearby Planet'); H.settle(); n.tapped = false;
  const u = g.sources().filter(s => s.obj === n).map(s => JSON.stringify(s.units || s.u || s.mana)).join();
  check('every basic land type: one mana of any colour; no gap', n.zone === 'battlefield' && /W/.test(u) && /U/.test(u) && /B/.test(u) && /R/.test(u) && /G/.test(u) && !H.skips().length, [n.zone, u, H.skips()]);
});

row('Rupture: "Sacrifice a creature. … damage equal to that creature\'s power to each creature without flying and each player." (a8)', () => {
  const H = table(['Rupture', 'Hill Giant', 'Mountain x30'], ['Savannah Lions', 'Serra Angel', 'Plains x30']); const g = H.G('me');
  H.put('me:Hill Giant'); const l = H.put('op:Savannah Lions'), a = H.put('op:Serra Angel'); H.settle(); H.put('me:Rupture', 'hand'); H.cast('me:Rupture'); H.settle();
  check('3 (the Giant\'s power) to the Lions and to each player; the Angel flies; no gap', l.zone === 'graveyard' && a.zone === 'battlefield' && g.you.life === 37 && H.G('op').you.life === 37 && H.G('op2').you.life === 37 && !H.skips().length, [l.zone, a.zone, g.you.life, H.G('op').you.life, H.G('op2').you.life, H.skips()]);
});

row('Anax and Cymede & Kynaios and Tiro: "… then each opponent who didn\'t draws a card" (a8)', () => {
  const H = table(['Anax and Cymede & Kynaios and Tiro', 'Giant Growth', 'Forest x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  const a = H.put('me:Anax and Cymede & Kynaios and Tiro'); H.settle(); H.t.active = g; g.phase = 'main1';
  o.you.hand.slice().forEach(x => o.move(x, 'library')); o2.you.hand.slice().forEach(x => o2.move(x, 'library')); g.you.hand.slice().forEach(x => g.move(x, 'library')); H.put('op:Plains', 'hand');
  H.put('me:Giant Growth', 'hand'); H.aim(g, a); H.cast('me:Giant Growth', { pool: ['G'] }); H.settle();
  check('op put its land down and drew nothing; op2 (no land) drew; no gap', o.you.hand.length === 0 && o2.you.hand.length === 1 && !H.skips().length, [g.you.hand.length, o.you.hand.length, o2.you.hand.length, H.skips()]);
});

row('Increasing Confusion: "If this spell was cast from a graveyard, that player mills twice that many cards instead." (a8)', () => {
  const got = [];
  for (const fromGy of [false, true]) {
    const H = table(['Increasing Confusion', 'Island x30'], ['Plains x30']); const g = H.G('me'), o = H.G('op');
    H.t.active = g; g.phase = 'main1'; H.put('me:Increasing Confusion', fromGy ? 'graveyard' : 'hand'); const l0 = o.you.library.length;
    H.cast('me:Increasing Confusion', { aim: 'op', x: 3, pool: ['U', 'C', 'C', 'C', 'U', 'C', 'C', 'C'], from: fromGy ? 'graveyard' : undefined, mode: fromGy ? 'flashback' : undefined }); H.settle();
    got.push(l0 - o.you.library.length, H.skips().length);
  }
  check('X=3: 3 from hand, 6 by flashback; no gap', got.join() === '3,0,6,0', got);
});

row('estimate: a sacrifice step with no target object, then "if you do" (a9 crash)', () => {
  const H = table(['Plains x30']); const g = H.G('me');
  let v = null; try { v = ER.estimate(g, [{ op: 'sacrifice_forced', n: { kind: 'fixed', value: 1 } }, { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, condition: { text: 'If you do' } }], {}); } catch (err) { v = err.message; }
  check('no crash', typeof v === 'number', v);
});

row('Lethal Throwdown: "If the modified creature was sacrificed, draw a card" (a9: a commander sacrificed)', () => {
  const got = [];
  for (const mod of [false, true]) {
    const H = table(['Lethal Throwdown', 'Savannah Lions', 'Swamp x30'], ['Hill Giant', 'Plains x30']); const g = H.G('me');
    const l = H.put('me:Savannah Lions'); if (mod) l.counters = { '+1/+1': 1 }; const h = H.put('op:Hill Giant'); H.settle(); H.t.active = g; g.phase = 'main1';
    g.you.hand.slice().forEach(x => g.move(x, 'library')); H.put('me:Lethal Throwdown', 'hand'); H.aim(g, h); H.cast('me:Lethal Throwdown', { pool: ['B'] }); H.settle();
    got.push(h.zone, g.you.hand.length, H.skips().length);
  }
  check('unmodified: no card; with a counter: a card', got.join() === 'graveyard,0,0,graveyard,1,0', got);
  const H = table(['Lethal Throwdown', 'Swamp x30'], ['Hill Giant', 'Plains x30']); const g = H.G('me');
  const cmd = g.you.command[0]; g.move(cmd, 'battlefield'); cmd.counters = { '+1/+1': 1 }; const h = H.put('op:Hill Giant'); H.settle(); H.t.active = g; g.phase = 'main1';
  g.you.hand.slice().forEach(x => g.move(x, 'library')); H.put('me:Lethal Throwdown', 'hand'); H.aim(g, h); H.cast('me:Lethal Throwdown', { pool: ['B'] }); H.settle();
  check('a modified commander sacrificed, then to the command zone: a card; no gap', cmd.zone === 'command' && g.you.hand.length === 1 && !H.skips().length, [cmd.zone, g.you.hand.length, H.skips()]);
});

row('Naya Soulbeast: "… X +1/+1 counters, where X is the total mana value of all cards revealed this way" (a9: reanimated, never cast)', () => {
  let H = table(['Naya Soulbeast', 'Reanimate', 'Forest x30'], ['Hill Giant x30'], ['Hill Giant x30']); let g = H.G('me');
  const n = H.put('me:Naya Soulbeast', 'graveyard'); H.put('me:Reanimate', 'hand'); H.t.active = g; g.phase = 'main1'; H.aim(g, n); H.cast('me:Reanimate', { pool: ['B'] }); H.settle();
  check('not cast: nothing revealed, X is 0 (it dies); no gap', n.zone === 'graveyard' && !H.skips().length, [n.zone, H.skips()]);
  H = table(['Naya Soulbeast', 'Forest x30'], ['Hill Giant x30'], ['Hill Giant x30']); g = H.G('me');
  for (const s of ['op', 'op2']) { const h = H.G(s); const i = h.you.library.findIndex(o => o.def.name === 'Hill Giant'); h.you.library.unshift(h.you.library.splice(i, 1)[0]); }
  const m = H.put('me:Naya Soulbeast', 'hand'); H.t.active = g; g.phase = 'main1'; H.cast('me:Naya Soulbeast', { pool: ['G', 'G', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('cast: a Forest and two Hill Giants revealed, 8 counters', m.zone === 'battlefield' && m.counters['+1/+1'] === 8, [m.zone, m.counters]);
});

row('Intrude on the Mind: "… a +1/+1 counter on it for each card put into your graveyard this way" (a9: a 0/0 Thopter)', () => {
  const H = table(['Intrude on the Mind', 'Island x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; H.put('me:Intrude on the Mind', 'hand'); const y0 = g.you.graveyard.length;
  H.cast('me:Intrude on the Mind', { pool: ['U', 'U', 'C', 'C', 'C'] }); H.settle();
  const t = g.bf.find(o => /Thopter/.test(o.def.name)), n = g.you.graveyard.length - y0 - 1;
  check('the Thopter lives with one counter per card of the other pile; no gap', t && n > 0 && t.counters['+1/+1'] === n && !H.skips().length, [t && t.counters, n, H.skips()]);
});

row('Tomb of Annihilation, Sandfall Cell: "Each player loses 2 life unless they sacrifice a creature, artifact, or land of their choice" (a9)', () => {
  const DG = require('../engine2/sim/dungeons.js');
  const H = table(['Island x30'], ['Plains x30', 'Savannah Lions'], ['Plains x30']); const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  H.t.active = g; g.phase = 'main1'; for (let i = 0; i < 4; i++) { H.put('op:Plains'); H.put('me:Island'); H.put('op2:Plains'); }
  const tk = H.put('op:Savannah Lions'); tk.isToken = true; H.settle();
  const D = DG.defs(), rooms = D['Tomb of Annihilation'].rooms;
  g.dungeon = { name: 'Tomb of Annihilation', room: rooms.findIndex(r => r.name === 'Veils of Fear'), obj: g.newObj(D['Tomb of Annihilation'].def, 'command') };
  DG.venture(g, null, { src: null }); H.settle();
  const lands = h => h.bf.filter(x => x.def.types.has('land')).length;
  check('the token creature is sacrificed, no land; the others lose 2; no gap', tk.zone !== 'battlefield' && o.you.life === 40 && g.you.life === 38 && o2.you.life === 38 && lands(g) === 4 && lands(o) === 4 && !H.skips().length, [tk.zone, g.you.life, o.you.life, o2.you.life, lands(g), lands(o), H.skips()]);
});

row('Agility Bobblehead: "Up to X target creatures … each gain haste … and can\'t be blocked this turn except by creatures with haste" (a9: "the same target creatures")', () => {
  const H = table(['Agility Bobblehead', 'Savannah Lions', 'Island x30'], ['Grizzly Bears', 'Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; H.put('me:Agility Bobblehead'); const l = H.put('me:Savannah Lions'); H.put('op:Grizzly Bears'); H.settle();
  H.aim(g, l); H.activate('me:Agility Bobblehead', 0, { pool: ['C', 'C', 'C'] }); H.settle();
  check('the same creature gets the block limit; no gap', did(H.log(/./, 20), /Savannah Lions: blim:except haste/) && !H.skips().length, [H.log(/./, 6), H.skips()]);
});

row('Reverend Mother Jessica: "for each opponent, tap up to one target creature that player controls with lesser power and goad it" (a10)', () => {
  const H = table(['Reverend Mother Jessica', 'Island x30'], ['Savannah Lions', 'Craw Wurm', 'Plains x30'], ['Grizzly Bears', 'Plains x30']); const g = H.G('me');
  H.put('me:Reverend Mother Jessica').counters = { '+1/+1': 1 }; const l = H.put('op:Savannah Lions'), w = H.put('op:Craw Wurm'), b = H.put('op2:Grizzly Bears'); H.settle();
  H.turn('me', { attack: [['me:Reverend Mother Jessica', 'op']] });
  const gd = o => !!(o.goadedBy || o.goad);
  check('one of each opponent\'s, lesser power only, tapped and goaded; no gap', l.tapped && b.tapped && !w.tapped && gd(l) && gd(b) && !gd(w) && !H.skips().length, [l.tapped, w.tapped, b.tapped, gd(l), gd(b), H.skips()]);
});

row('Uldaros Theorix: "When ~ enters, if you cast him, …" (a10: the condition read; reanimated, no trigger)', () => {
  const H = table(['Uldaros Theorix', 'Reanimate', 'Swamp x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; const u = H.put('me:Uldaros Theorix', 'graveyard'); H.put('me:Reanimate', 'hand'); H.aim(g, u); H.cast('me:Reanimate', { pool: ['B'] }); H.settle();
  check('not cast: it does not trigger; no "trigger condition" gap', u.zone === 'battlefield' && !did(H.log(/./, 20), /Uldaros Theorix triggers/) && !H.skips().some(x => /trigger condition/.test(x)), [u.zone, H.skips()]);
});

row('Morlun, Devourer of Spiders: a token copy\'s "When ~ enters, he deals X damage to target opponent" (a10: X 0, 107.3m)', () => {
  const H = table(['Morlun, Devourer of Spiders', 'Cackling Counterpart', 'Swamp x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; const m = H.put('me:Morlun, Devourer of Spiders'); H.settle(); H.put('me:Cackling Counterpart', 'hand'); H.aim(g, m);
  H.cast('me:Cackling Counterpart', { pool: ['U', 'U', 'C'] }); H.settle();
  check('the copy was not cast: X is 0, no damage; no gap', H.G('op').you.life === 40 && H.G('op2').you.life === 40 && !H.skips().length, [H.G('op').you.life, H.skips()]);
});

row('Dack Fayden, Helping Hand: reveal until X creature cards, onto the battlefield, goaded for the rest of the game, one to each opponent (a10)', () => {
  const H = table(['Dack Fayden, Helping Hand', 'Plains', 'Savannah Lions', 'Plains', 'Hill Giant', 'Craw Wurm', 'Plains x20'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; H.put('me:Dack Fayden, Helping Hand', 'hand'); H.cast('me:Dack Fayden, Helping Hand', { pool: ['W', 'W', 'C', 'C', 'C', 'C'] }); H.settle();
  const cr = s => H.G(s).bf.filter(o => !o.def.isLand && o.def.types.has('creature'));
  const a = cr('op'), b = cr('op2'), gd = o => !!(o.goadedBy || o.goad);
  check('two creatures put, one to each opponent, both goaded; Dack keeps none; no gap', a.length === 1 && b.length === 1 && gd(a[0]) && gd(b[0]) && cr('me').length === 1 && !H.skips().length, [a.map(o => o.def.name), b.map(o => o.def.name), cr('me').map(o => o.def.name), H.skips()]);
});

row('Ebondeath, Dracolich: "You may cast this card from your graveyard if a creature not named Ebondeath, Dracolich died this turn" (a11)', () => {
  const got = [];
  for (const kill of [false, true]) {
    const H = table(['Ebondeath, Dracolich', 'Murder', 'Swamp x30'], ['Grizzly Bears', 'Plains x30'], ['Plains x30']); const g = H.G('me');
    H.t.active = g; g.phase = 'main1'; const e = H.put('me:Ebondeath, Dracolich', 'graveyard'); const b = H.put('op:Grizzly Bears'); H.settle();
    if (kill) { H.put('me:Murder', 'hand'); H.aim(g, b); H.cast('me:Murder', { pool: ['B', 'B', 'C'] }); H.settle(); }
    got.push(g.castSelfOk(e), H.skips().length);
  }
  check('no creature died: not castable; a Grizzly Bears died: castable; no gap', got.join() === 'false,0,true,0', got);
});

row('Call the Coppercoats copied by Aziza, Mage Tower Captain: the copy keeps strive\'s target opponents (a11)', () => {
  const H = table(['Call the Coppercoats', 'Aziza, Mage Tower Captain', 'Savannah Lions', 'Grizzly Bears', 'Craw Wurm', 'Plains x30'], ['Hill Giant', 'Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; for (const c of ['Aziza, Mage Tower Captain', 'Savannah Lions', 'Grizzly Bears', 'Craw Wurm']) H.put('me:' + c); H.put('op:Hill Giant'); H.settle();
  H.put('me:Call the Coppercoats', 'hand'); H.aim(g, 'op'); H.cast('me:Call the Coppercoats', { pool: ['W', 'C', 'C'] }); H.settle();
  const n = g.bf.filter(o => o.isToken).length;
  check('copied: a token from the copy and one from the spell; no gap', did(H.log(/./, 20), /copy Call the Coppercoats/) && n === 2 && !H.skips().length, [n, H.skips()]);
});

row('Silver Surfer, Cosmic Voyager: "Return those cards … at the beginning of the next end step. If a land enters this way, it enters tapped." (a11)', () => {
  const H = table(['Silver Surfer, Cosmic Voyager', 'Island x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; const isl = H.put('me:Island'); H.settle();
  H.put('me:Silver Surfer, Cosmic Voyager', 'hand'); H.aim(g, isl); H.cast('me:Silver Surfer, Cosmic Voyager', { pool: ['U', 'U', 'C', 'C', 'C', 'C'] }); H.settle();
  const z0 = isl.zone; H.turn('me', {});
  const I = g.bf.filter(o => o.def.name === 'Island');
  check('the Island exiled, back at the end step tapped; no gap', z0 === 'exile' && I.length === 1 && I[0].tapped && !H.skips().length, [z0, I.map(o => o.tapped), H.skips()]);
});

row('Summary Dismissal: "Exile all other spells and counter all abilities" is no sweeper (a11: cast in its own main phase, nothing on the stack)', () => {
  const { H, log } = turn(['Summary Dismissal', 'Island x30'], ['Hill Giant', 'Craw Wurm', 'Colossal Dreadmaw', 'Serra Angel', 'Plains x30'], (H) => {
    for (let i = 0; i < 4; i++) H.put('me:Island');
    for (const c of ['Hill Giant', 'Craw Wurm', 'Colossal Dreadmaw', 'Serra Angel']) H.put('op:' + c);
    H.put('me:Summary Dismissal', 'hand');
  });
  check('held, not cast with an empty stack', !did(log, /cast Summary Dismissal/) && H.z('me', 'hand').includes('Summary Dismissal'), log.slice(0, 8));
});

row('Proctor of Potential: "Activate only if you\'ve scried or surveilled this turn" (a12)', () => {
  const got = [];
  for (const scry of [false, true]) {
    const H = table(['Proctor of Potential', 'Opt', 'Island x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
    H.t.active = g; g.phase = 'main1'; const p = H.put('me:Proctor of Potential', 'graveyard'); H.settle();
    if (scry) { H.put('me:Opt', 'hand'); H.cast('me:Opt', { pool: ['U'] }); H.settle(); }
    const ga = p.def.gyAbilities[0]; got.push(g.activationCondition(p, ga.a || ga), H.skips().length);
  }
  check('no scry: not allowed; after Opt\'s scry: allowed; no gap', got.join() === 'false,0,true,0', got);
});

row('Predator\'s Rapport: "Choose target creature you control. You gain life equal to that creature\'s power plus its toughness." (a12)', () => {
  const H = table(["Predator's Rapport", 'Craw Wurm', 'Forest x30'], ['Colossal Dreadmaw', 'Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; H.put('me:Craw Wurm'); H.put('op:Colossal Dreadmaw'); H.settle(); H.put("me:Predator's Rapport", 'hand');
  H.cast("me:Predator's Rapport", { pool: ['G', 'C', 'C'] }); H.settle();
  check('its own Craw Wurm (6/4): 10 life, not the opponent\'s Dreadmaw; no gap', g.you.life === 50 && !H.skips().length, [g.you.life, H.skips()]);
});

row('Hullbreacher: "If an opponent would draw a card except the first one they draw in each of their draw steps, instead you create a Treasure token" (a13)', () => {
  const H = table(['Hullbreacher', 'Island x30'], ['Divination', 'Island x30'], ['Plains x30']); const g = H.G('me'), o = H.G('op');
  H.put('me:Hullbreacher'); H.settle(); H.t.active = o; o.phase = 'main1'; H.put('op:Divination', 'hand'); const h0 = o.you.hand.length;
  H.cast('op:Divination', { pool: ['U', 'C', 'C'] }); H.settle();
  check('Divination: no card drawn, two Treasures for Hullbreacher\'s controller; no gap', o.you.hand.length === h0 - 1 && g.bf.filter(x => x.def.name === 'Treasure').length === 2 && !H.skips().length, [o.you.hand.length - h0, H.skips()]);
});

row('Nether Void: "Whenever a player casts a spell, counter it unless that player pays {3}" on its controller\'s own spell (a12)', () => {
  const got = [];
  for (const lands of [1, 4]) {
    const H = table(['Nether Void', 'Savannah Lions', 'Plains x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
    H.t.active = g; g.phase = 'main1'; H.put('me:Nether Void'); for (let i = 0; i < lands; i++) H.put('me:Plains'); H.settle(); const l = H.put('me:Savannah Lions', 'hand');
    H.cast('me:Savannah Lions', { pool: ['W'] }); H.settle(); got.push(l.zone, H.skips().length);
  }
  check('one spare land: countered; four: pays {3}, the Lions resolves; no gap', got.join() === 'graveyard,0,battlefield,0', got);
});

row('Circular Logic discarded by madness with no opponent\'s spell on the stack: not cast (a11: it countered its own Archmage\'s Charm)', () => {
  const H = table(['Circular Logic', 'Faithless Looting', 'Island x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.t.active = g; g.phase = 'main1'; for (let i = 0; i < 3; i++) H.put('me:Island'); H.settle(); g.you.hand.slice().forEach(x => g.move(x, 'library'));
  const c = H.put('me:Circular Logic', 'hand'); H.put('me:Faithless Looting', 'hand'); H.cast('me:Faithless Looting', { pool: ['R'] }); H.settle();
  check('to the graveyard, not cast; no gap', c.zone === 'graveyard' && !did(H.log(/./, 20), /cast Circular Logic/) && !H.skips().length, [c.zone, H.skips()]);
});

row('Dúnedain Rangers: "Whenever a land you control enters, if you don\'t control a Ring-bearer, the Ring tempts you" (a14)', () => {
  const H = table(['Dúnedain Rangers', 'Forest x30'], ['Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; H.put('me:Dúnedain Rangers'); H.settle();
  H.put('me:Forest'); H.settle(); const t1 = H.log(/the Ring tempts you/, 9).length;
  H.put('me:Forest'); H.settle(); const t2 = H.log(/the Ring tempts you/, 9).length;
  check('first land: tempted (a Ring-bearer now); second: not again; no gap', t1 === 1 && t2 === 1 && !!g.ringBearer && !H.skips().length, [t1, t2, H.skips()]);
});

row('Yotia Declares War II: "Tap any number of untapped artifacts you control. When you do, this Saga deals that much damage …" (a10, a14)', () => {
  const H = table(['Yotia Declares War', 'Ornithopter', 'Mind Stone', 'Mountain x30'], ['Hill Giant', 'Plains x30'], ['Plains x30']); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; H.put('me:Ornithopter'); H.put('me:Mind Stone'); const h = H.put('op:Hill Giant'); H.settle();
  const y = H.put('me:Yotia Declares War'); const rec = y.def.triggers[1];
  ER.run(g, rec.a.effects, { src: y, trigger: true, rec, abilityText: rec.a.text }); H.settle();
  check('three artifacts tapped: 3 damage, the Hill Giant dies; no gap', did(H.log(/./, 20), /3 damage to op's Hill Giant/) && h.zone === 'graveyard' && !H.skips().length, [h.zone, H.skips()]);
});

row('Cleansing Meditation: "Destroy all enchantments" with none on the battlefield is not cast (a13: the creature boards were its sweep toll)', () => {
  const { H, log } = turn(['Cleansing Meditation', 'Plains x30'], ['Hill Giant', 'Craw Wurm', 'Colossal Dreadmaw', 'Serra Angel', 'Plains x30'], (H) => {
    for (let i = 0; i < 4; i++) H.put('me:Plains');
    for (const c of ['Hill Giant', 'Craw Wurm', 'Colossal Dreadmaw', 'Serra Angel']) H.put('op:' + c);
    H.put('me:Cleansing Meditation', 'hand');
  });
  check('held: no enchantment to destroy', !did(log, /cast Cleansing Meditation/) && H.z('me', 'hand').includes('Cleansing Meditation'), log.slice(0, 8));
});

console.log('A mandatory loop cut off twice in one turn is a draw (104.4b); the AI stops acting after a cut-off loop (a15 game 165 hung: Titania\'s Song made the Treasures 0/0, Pitiless Plunderer made another, each Kibo activation)');
row('Pitiless Plunderer + Titania\'s Song loop', () => {
  const H = table(['Kibo, Uktabi Prince', "Titania's Song", 'Forest x20'], ['Pitiless Plunderer', 'Swamp x20']); const g = H.G('me');
  puts(H, 'me', 'Forest', 4); H.put("me:Titania's Song"); H.put('me:Kibo, Uktabi Prince'); H.put('op:Pitiless Plunderer');
  const kibo = () => g.bf.find(o => o.def.name === 'Kibo, Uktabi Prince');
  H.activate('me:Kibo, Uktabi Prince', 0); H.settle();
  check('first time: cut off with a gap, the game goes on', !H.t.over && H.skips().some(s => /trigger cap/.test(JSON.stringify(s))), [H.t.over, H.skips()]);
  const real = makePilot(); const n0 = H.log(/./, 99999).length; kibo().tapped = false; real.mainPhase(g);
  check('the AI acts no more that turn', !H.log(/./, 99999).slice(n0).some(s => /activate|cast /.test(s)), H.log(/./, 99999).slice(n0, n0 + 5));
  H.activate('me:Kibo, Uktabi Prince', 0); H.settle();
  check('again the same turn: a draw', H.t.over && H.t.winner === null && /104\.4b/.test(H.t.reason || ''), [H.t.over, H.t.reason]);
});

console.log('"another double-faced artifact you control enters" (a15: Tetzin, Gnome Champion\'s filter was a gap); a type-changed copy no longer marks the printed card\'s keywords unread');
row('Tetzin, Gnome Champion', () => {
  for (const dfc of [true, false]) {
    const T = 'Tetzin, Gnome Champion // The Golden-Gear Colossus', A = dfc ? 'Thaumatic Compass // Spires of Orazca' : 'Sol Ring';
    const H = table([T, A, 'Island x30']); const g = H.G('me');
    puts(H, 'me', 'Island', 4); H.put('me:' + T); H.settle(); const gy0 = H.z('me', 'graveyard').length + H.z('me', 'hand').length;
    H.put('me:' + A, 'hand'); H.cast('me:' + A); H.settle();
    const moved = H.z('me', 'graveyard').length + H.z('me', 'hand').length - gy0;
    check(`${A}: ${dfc ? 'mills three' : 'no trigger'}`, moved === (dfc ? 3 : 0), [moved, H.log(/./, 12)]);   // (counted before the spell was put in hand: three milled or none)
    check(`${A}: no gap`, H.skips().length === 0, H.skips());
    // the back face's "transform up to one other target double-faced artifact you control" (a15 game 17: the filter was the gap)
    const src = g.bf.find(o => /^Tetzin/.test(o.def.name)), o = g.bf.find(x => x.def.name === A);
    check(`${A}: ${dfc ? 'is' : 'is not'} a "double-faced artifact"`, F.matches(g, { types: ['artifact'], controller: 'you', text: 'double-faced artifact' }, o, src) === dfc && H.skips().length === 0, H.skips());
  }
});

row('a derived def does not write into the printed card\'s keyword readings (a15 game 92: Artisan of Kozilek, "keyword: haste (wording not read: (no printed line))")', () => {
  const H = table(['Hill Giant', 'Mountain x20']); H.put('me:Hill Giant'); const base = H.G('me').bf.find(o => o.def.name === 'Hill Giant').def;
  const K = require('../engine2/sim/read/keyword'); K.unreadOf(base);
  const derived = Object.assign({}, base, { keywords: new Map([...base.keywords, ['haste', true], ['dethrone', true]]) });   // as layers.js derive: the same rdKw object
  K.kw(derived, 'haste'); K.kw(derived, 'dethrone');
  check('the printed card has no unread keyword', K.unreadOf(base).length === 0, K.unreadOf(base));
});

console.log('"you may pay {1} and exile it. If you do, create …" (a15 game 200: Timothar, Baron of Bats: the exile was a filter gap, the {1} never paid)');
row('Timothar, Baron of Bats', () => {
  for (const lands of [3, 0]) {
    const H = table(['Timothar, Baron of Bats', 'Vampire Nighthawk', 'Swamp x30']); const g = H.G('me');
    puts(H, 'me', 'Swamp', lands); H.put('me:Timothar, Baron of Bats'); H.put('me:Vampire Nighthawk'); H.settle();
    g.sacrifice(g.bf.find(o => o.def.name === 'Vampire Nighthawk')); H.settle();
    const paid = lands > 0;
    check(`${lands} lands: ${paid ? 'pays {1}, exiles the Vampire, makes a Bat' : 'no payment: the Vampire stays in the graveyard, no Bat'}`,
      paid ? H.z('me', 'exile').includes('Vampire Nighthawk') && H.bf('me').includes('Bat') && H.bf('me').filter(x => x === 'Swamp(T)').length === 1
           : H.z('me', 'graveyard').includes('Vampire Nighthawk') && !H.bf('me').includes('Bat'), [H.bf('me'), H.z('me', 'exile'), H.z('me', 'graveyard')]);
    check(`${lands} lands: no exile gap`, !H.skips().some(s => /creature that died/.test(s)), H.skips());
  }
});

console.log('A granted "−X" keeps its X; "Put X +1/+1 counters on [the created token]" (a16 game 56: Kasmina, Enigma Sage\'s −X on every other planeswalker was "loyalty ability with an X cost"; its Fractal died 0/0)');
row('Kasmina, Enigma Sage', () => {
  const H = table(['Kasmina, Enigma Sage', 'Nahiri, the Harbinger', 'Island x30']); const g = H.G('me');
  H.put('me:Kasmina, Enigma Sage'); H.put('me:Nahiri, the Harbinger');
  const nah = g.bf.find(o => o.def.name === 'Nahiri, the Harbinger'), kas = g.bf.find(o => o.def.name === 'Kasmina, Enigma Sage');
  const opts = g.loyaltyOptions(nah), rec = opts.find(r => r.granted && /Fractal/.test(r.a.text || ''));
  check('Nahiri is offered Kasmina\'s −X, no gap', !!rec && H.skips().length === 0, [opts.map(r => r.a.text), H.skips()]);
  if (rec) { g.activateLoyalty(nah, rec, { x: 2 }); H.settle(); }
  const fr = () => g.bf.filter(o => o.def.name === 'Fractal').map(o => (o.counters || {})['+1/+1'] || 0);
  check('X = 2: Nahiri loses two loyalty, a Fractal with two +1/+1 counters', nah.counters.loyalty === 2 && fr().join() === '2', [nah.counters, fr(), H.log(/./, 8)]);
  const own = g.loyaltyOptions(kas).find(r => !r.granted && /Fractal/.test(r.a.text || ''));
  g.activateLoyalty(kas, own, { x: 1 }); H.settle();
  check('Kasmina\'s own −X (X = 1): a 1/1 Fractal', fr().sort().join() === '1,2', fr());
});

row('a copy\'s keyword with no printed line is no audit gap (a16 game 27: myriad token copies of Breya, Etherium Shaper)', () => {
  const H = table(['Mountain x20'], ['Hill Giant', 'Plains x8']); const g = H.G('op');
  H.put('op:Hill Giant'); const o = g.bf.find(x => x.def.name === 'Hill Giant');
  const base = o.def; o.def = Object.assign({}, base, { keywords: new Map([...base.keywords, ['myriad', null]]), rdKw: { myriad: { unread: '(no printed line)' } } }); o.cloneOf = base;
  g.audited.delete('Hill Giant'); g.audit(o);
  check('no "keyword: myriad" gap for the copy', !H.skips().some(s => /myriad/.test(s)), H.skips());
  o.cloneOf = null; g.audited.delete('Hill Giant'); g.audit(o);
  check('a printed card\'s unread keyword still is one', H.skips().some(s => /myriad/.test(s)), H.skips());
});

console.log('An ability whose one effect\'s condition is false now is not activated (a16 game 63: Incubation Druid\'s "Adapt 3" with +1/+1 counters on it, six times a turn)');
row('Incubation Druid', () => {
  for (const ctr of [true, false]) {
    const { log } = turn(['Incubation Druid', 'Llanowar Elves x6', 'Forest x30'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 5); puts(H, 'me', 'Llanowar Elves', 6); H.put('me:Incubation Druid');
      if (ctr) g.addCounter(g.bf.find(o => o.def.name === 'Incubation Druid'), '+1/+1', 3);
    });
    const n = log.filter(s => /activate Incubation Druid: \{3\}/.test(s)).length;
    check(`counters ${ctr}: ${ctr ? 'never adapts' : 'adapts once'}`, n === (ctr ? 0 : 1), n);
  }
});

console.log('"enter as a copy …, except its name is ~": the copied words that name the copied card are its own (a17 game 80: Sakashima the Impostor as Eluge, "attack trigger not read: whenever eluge attacks")');
row('Sakashima the Impostor', () => {
  const H = table(['Sakashima the Impostor', 'Island x30'], ['Eluge, the Shoreless Sea', 'Island x30']); const g = H.G('me');   // (an opponent's: the AI copies no legendary creature of its own)
  puts(H, 'me', 'Island', 5); puts(H, 'op', 'Island', 3); H.put('op:Eluge, the Shoreless Sea'); H.put('me:Sakashima the Impostor', 'hand');
  const cc = g.pilot.chooseCreatures; g.pilot.chooseCreatures = (gg, cands, n, why, o) => why === 'copy' ? cands.filter(x => x.def.name === 'Eluge, the Shoreless Sea').slice(0, 1) : cc.call(g.pilot, gg, cands, n, why, o);   // (the copy the game made)
  H.cast('me:Sakashima the Impostor'); H.settle();
  const sak = g.bf.find(o => o.def.name === 'Sakashima the Impostor');
  const TATK = require('../engine2/sim/read/trigger_attack');
  const recs = sak ? (sak.def.triggers || []).filter(r => /attacks/.test(r.a.text || '')) : [];
  check('a copy of Eluge named Sakashima', !!sak && !!sak.cloneOf && recs.length > 0, [H.bf('me'), H.log(/copy/, 3)]);
  check('its "Whenever Eluge enters or attacks" is read', recs.length > 0 && recs.every(r => !TATK.read(r, sak.def).unread), recs.map(r => TATK.read(r, sak.def)));
});

console.log('"Destroy target creature or enchantment. If an enchantment was destroyed this way, you lose 2 life." on an opponent\'s permanent (a17 game 12: an indestructible target left the condition a gap)');
row("Shredder's Technique", () => {
  for (const t of ['Darksteel Myr', 'Pacifism', 'Grizzly Bears']) {
    const H = table(["Shredder's Technique", 'Swamp x20'], [t, 'Plains x8']); const g = H.G('me');
    puts(H, 'me', 'Swamp', 3); H.put('op:' + t); H.put("me:Shredder's Technique", 'hand');
    const o = H.G('op').bf.find(x => x.def.name === t); H.aim(g, o); const life = g.you.life;
    H.cast("me:Shredder's Technique"); H.settle();
    const gone = !H.bf('op').includes(t), lost = life - g.you.life;
    check(`${t}: ${t === 'Darksteel Myr' ? 'survives, no life lost' : t === 'Pacifism' ? 'destroyed, 2 life lost' : 'destroyed, no life lost'}`, gone === (t !== 'Darksteel Myr') && lost === (t === 'Pacifism' ? 2 : 0), [H.bf('op'), lost]);
    check(`${t}: no gap`, H.skips().length === 0, H.skips());
  }
});
row("Shredder's Technique on its caster's own indestructible creature (a17 game 12: Deflecting Swat's new target)", () => {
  const H = table(["Shredder's Technique", 'Darksteel Myr', 'Swamp x20']); const g = H.G('me');
  puts(H, 'me', 'Swamp', 3); H.put('me:Darksteel Myr'); H.put("me:Shredder's Technique", 'hand');
  H.aim(g, g.bf.find(x => x.def.name === 'Darksteel Myr')); const life = g.you.life;
  H.cast("me:Shredder's Technique"); H.settle();
  check('it survives, no life lost, no gap', H.bf('me').includes('Darksteel Myr') && g.you.life === life && H.skips().length === 0, [H.bf('me'), life - g.you.life, H.skips()]);
});

row('a token copy\'s given myriad is one instance (a18 game 6: the myriad tokens of Auton Soldier as Iron Man, "myriad not read: (no printed line)")', () => {
  const H = table(['Mountain x20'], ['Hill Giant', 'Plains x8']); const g = H.G('op');
  H.put('op:Hill Giant'); const o = g.bf.find(x => x.def.name === 'Hill Giant'), base = o.def;
  o.def = Object.assign({}, base, { keywords: new Map([...base.keywords, ['myriad', null]]), rdKw: { myriad: { unread: '(no printed line)' } } }); o.isToken = true; g.dirty();
  const n = g.kwInstances(o, 'myriad');
  check('one instance, no gap', n === 1 && !H.skips().some(s => /myriad/.test(s)), [n, H.skips()]);
});

console.log('"At the beginning of each upkeep, if an opponent was dealt noncombat damage last turn, return this card from your graveyard to your hand." (a19: Command the Stage, a trigger condition gap)');
row('Command the Stage', () => {
  for (const bolt of [true, false]) {
    const H = table(['Command the Stage', 'Lightning Bolt', 'Mountain x20']); const g = H.G('me');
    puts(H, 'me', 'Mountain', 2); H.put('me:Command the Stage', 'graveyard');
    if (bolt) H.put('me:Lightning Bolt', 'hand');
    H.turn('me', { main1: () => { if (bolt) { H.aim(g, 'op'); H.cast('me:Lightning Bolt'); H.settle(); } } });   // (a turn of its own: "last turn" is the turn before)
    H.turn('op', {});
    check(`bolt ${bolt}: ${bolt ? 'back to hand at the next upkeep' : 'stays in the graveyard'}`, H.z('me', 'hand').includes('Command the Stage') === bolt, [H.z('me', 'hand'), H.z('me', 'graveyard'), H.log(/Command the Stage/, 4)]);
    check(`bolt ${bolt}: no gap`, !H.skips().some(s => /Command the Stage/.test(s)), H.skips());
  }
});

row("Tamiyo's Journal: \"{T}, Sacrifice three Clues: Search your library for a card, put that card into your hand\" played by name (card lock, push 6: the deck check stopped reaching it)", () => {
  const H = table(["Tamiyo's Journal", 'Island x30']); const g = H.G('me');
  H.put("me:Tamiyo's Journal"); H.settle();
  const C = require('../engine2/sim/cards');
  for (let i = 0; i < 3; i++) g.createToken(C.tokenDef({ name: 'Clue', types: 'Artifact — Clue', predefined: true }));
  const hand0 = H.z('me', 'hand').length, lib0 = H.z('me', 'library').length;
  H.activate("me:Tamiyo's Journal", 0); H.settle();
  check('three Clues sacrificed, one card searched into the hand', !H.bf('me').some(n => /^Clue/.test(n)) && H.z('me', 'hand').length === hand0 + 1 && H.z('me', 'library').length === lib0 - 1 && H.bf('me').includes("Tamiyo's Journal(T)"), [H.bf('me'), H.z('me', 'hand').length - hand0, H.log(/./, 6)]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A spell taken by Perplexing Chimera keeps what its caster sacrificed to cast it (a21 game 155: Momentous Fall, "draw amount: equal to the sacrificed creature\'s power")');
row('Momentous Fall + Perplexing Chimera', () => {
  const H = table(['Momentous Fall', 'Hill Giant', 'Forest x20'], ['Perplexing Chimera', 'Plains x20']); const g = H.G('me'), op = H.G('op');
  puts(H, 'me', 'Forest', 4); H.put('me:Hill Giant'); H.put('op:Perplexing Chimera'); H.put('me:Momentous Fall', 'hand');
  op.pilot.chooseMay = () => true;   // (the Chimera's controller exchanges)
  const opHand = H.z('op', 'hand').length, opLife = op.you.life;
  H.t.active = g; g.phase = 'main1'; H.cast('me:Momentous Fall'); H.settle();
  const took = H.log(/gains control of Momentous Fall/, 3).length > 0;
  check('the Chimera\'s controller took it', took, H.log(/./, 10));
  if (took) check('it draws 3 and gains 3 (Hill Giant 3/3, sacrificed by its caster)', H.z('op', 'hand').length - opHand === 3 && op.you.life - opLife === 3, [H.z('op', 'hand').length - opHand, op.you.life - opLife]);
  check('no gap', !H.skips().some(s => /Momentous Fall/.test(s)), H.skips());
});

console.log('A free cast of a graveyard counterspell needs an opponent\'s spell to counter (a22 game 57: Gale, Waterdeep Prodigy cast Mana Leak at its own spell)');
row('Gale, Waterdeep Prodigy + Mana Leak', () => {
  const H = table(['Gale, Waterdeep Prodigy', 'Divination', 'Mana Leak', 'Island x20']); const g = H.G('me');
  puts(H, 'me', 'Island', 4); H.put('me:Gale, Waterdeep Prodigy'); H.put('me:Mana Leak', 'graveyard'); H.put('me:Divination', 'hand');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Divination'); H.settle();
  check('Mana Leak stays in the graveyard, Divination resolves', !H.log(/cast Mana Leak/, 5).length && H.z('me', 'graveyard').includes('Mana Leak') && H.z('me', 'graveyard').includes('Divination'), [H.z('me', 'graveyard'), H.log(/./, 8)]);
});

console.log('A modal spell\'s counter mode is not chosen with no opponent\'s spell on the stack (a23 game 118: a free copy of Temur Charm countered its caster\'s own Farseek)');
row('Temur Charm', () => {
  const H = table(['Temur Charm', 'Divination', 'Forest x20']); const g = H.G('me');   // (no creature: the pump-and-fight mode has no legal target)
  H.put('me:Divination', 'hand'); H.put('me:Temur Charm', 'hand');
  const dv = g.you.hand.find(o => o.def.name === 'Divination'); g.move(dv, 'stack'); H.t.stack.push({ kind: 'spell', g, obj: dv, label: 'Divination', resolve() {} });   // (its own spell on the stack, as Farseek was)
  const card = g.you.hand.find(o => o.def.name === 'Temur Charm');
  const e = card.def.statics.flatMap(r => r.a.effects || []).find(x => x && x.op === 'modal');
  const opts = e ? e.modes.options.map(o => [].concat(o).map(x => x.op).join()) : [];
  const picks = e ? makePilot().chooseModes(g, Object.assign({}, e, { modes: Object.assign({}, e.modes, { legal: [1, 2] }) }), { src: card }) : null;
  check('the counter mode is not picked against its own spell', !!picks && picks.length > 0 && picks.every(i => !/counter_spell/.test(opts[i])), [picks, opts]);
  H.t.stack.length = 0;
});

console.log('"Whenever you cast a spell with mana value equal to the number of doom counters ..., this enchantment deals that much damage" is that spell\'s mana value (a23: Imminent Doom, "damage amount: that much")');
row('Imminent Doom', () => {
  const H = table(['Imminent Doom', 'Hill Giant', 'Mountain x20']); const g = H.G('me'), op = H.G('op');
  puts(H, 'me', 'Mountain', 4); H.put('me:Imminent Doom'); H.put('me:Hill Giant', 'hand');
  const d = g.bf.find(o => o.def.name === 'Imminent Doom'); d.counters = Object.assign({}, d.counters, { doom: 4 });
  const seats = [g, op, H.G('op2')], life0 = seats.map(x => x.you.life);
  H.t.active = g; g.phase = 'main1'; H.cast('me:Hill Giant'); H.settle();
  const fired = H.log(/Imminent Doom triggers/, 3).length > 0;
  check('it triggers on the mana value 4 spell', fired, H.log(/./, 10));
  if (fired) check('it deals 4 to an opponent', seats.reduce((n, x, i) => n + life0[i] - x.you.life, 0) === 4 && g.you.life === life0[0], seats.map(x => x.you.life));
  check('no gap', !H.skips().some(s => /Imminent Doom/.test(s)), H.skips());
});

console.log('Converge counts no colors for a permanent that was not cast (a24 game 59: a token copy of Crystalline Crawler, "counter amount: a +1/+1 counter for each color of mana spent to cast it")');
row('Crystalline Crawler, not cast', () => {
  const H = table(['Crystalline Crawler', 'Island x20']);
  H.put('me:Crystalline Crawler');
  check('it enters with no counters, no gap', H.bf('me').includes('Crystalline Crawler') && !H.skips().some(s => /Crystalline Crawler/.test(s)), [H.bf('me'), H.skips()]);
});

console.log('"If a source you control would deal noncombat damage to a creature an opponent controls, put that many -1/-1 counters on that creature instead." (a24 game 54: Soul-Scar Mage, "counter amount: that many")');
row('Soul-Scar Mage', () => {
  const H = table(['Soul-Scar Mage', 'Lightning Bolt', 'Mountain x20'], ['Serra Angel', 'Plains x8']); const g = H.G('me');
  H.put('me:Mountain'); H.put('op:Serra Angel'); H.put('me:Soul-Scar Mage'); H.put('me:Lightning Bolt', 'hand');
  const a = H.G('op').bf.find(o => o.def.name === 'Serra Angel');
  H.t.active = g; g.phase = 'main1'; H.aim(g, a); H.cast('me:Lightning Bolt'); H.settle();
  check('Serra Angel gets three -1/-1 counters and no damage', ((a.counters || {})['-1/-1'] || 0) === 3 && !(a.damage > 0) && a.zone === 'battlefield', [a.counters, a.damage, a.zone, H.log(/./, 6)]);
  check('no gap', !H.skips().some(s => /Soul-Scar Mage/.test(s)), H.skips());
});

console.log('A draw of "the greatest power among creatures you control" with none, and no spell to cast free, is not cast (a24 game 97: Rishkar\'s Expertise cast on an empty board)');
for (const [label, extra, want] of [['no creature, nothing else in hand', null, false], ['a Hill Giant out', 'bf', true], ['no creature, Hill Giant in hand', 'hand', true]]) row('Rishkar\'s Expertise: ' + label, () => {
  const { log } = turn(["Rishkar's Expertise", 'Hill Giant', 'Forest x20'], null, (H) => { puts(H, 'me', 'Forest', 6); H.put("me:Rishkar's Expertise", 'hand'); if (extra) H.put('me:Hill Giant', extra === 'bf' ? undefined : extra); });
  check(`${label}: ${want ? 'cast' : 'kept'}`, did(log, /cast Rishkar's Expertise/) === want, log.filter(l => /cast|play/.test(l)));
});

console.log('"Sacrifice a creature. Rupture deals damage equal to that creature\'s power …" with no creature to sacrifice deals none, and the AI does not cast it (a25 game 161: Rupture, "damage amount: that creature\'s power")');
row('Rupture, nothing to sacrifice', () => {
  const H = table(['Rupture', 'Mountain x20'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
  puts(H, 'me', 'Mountain', 3); H.put('me:Rupture', 'hand'); H.put('op:Hill Giant');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Rupture'); H.settle();
  check('no damage, no gap', g.you.life === 40 && H.G('op').you.life === 40 && H.bf('op').includes('Hill Giant') && !H.skips().some(s => /Rupture/.test(s)), [g.you.life, H.G('op').you.life, H.bf('op'), H.skips()]);
});
row('Rupture: the AI with no creature', () => {
  const { log } = turn(['Rupture', 'Mountain x20'], ['Hill Giant x6', 'Plains x8'], (H) => { puts(H, 'me', 'Mountain', 4); H.put('me:Rupture', 'hand'); puts(H, 'op', 'Hill Giant', 6); puts(H, 'op2', 'Hill Giant', 4); }, ['Hill Giant x4', 'Plains x8']);
  check('kept', !did(log, /cast Rupture/), log.filter(l => /cast|play/.test(l)));
});

console.log('Give // Take is no longer flagged: Take removes every +1/+1 counter and draws that many (a25: "removes one and draws none", a stale entry)');
row('Give // Take', () => {
  const H = table(['Give // Take', 'Hill Giant', 'Island x20']); const g = H.G('me');
  puts(H, 'me', 'Island', 3); H.put('me:Give // Take', 'hand'); H.put('me:Hill Giant');
  const hg = g.bf.find(o => o.def.name === 'Hill Giant'); hg.counters = { '+1/+1': 4 }; const lib0 = g.you.library.length;
  H.t.active = g; g.phase = 'main1'; H.aim(g, hg); H.cast('me:Give // Take', { mode: 'back' }); H.settle();
  check('four counters off, four cards drawn', !((hg.counters || {})['+1/+1'] > 0) && lib0 - g.you.library.length === 4, [hg.counters, lib0 - g.you.library.length]);
  const card = g.you.graveyard.find(o => o.def.name === 'Give // Take'); g.audited.delete('Give // Take'); if (card) g.audit(card);   // (the card's audit, as a game's draw runs it)
  check('no gap', !!card && !H.skips().some(s => /Give \/\/ Take|Take/.test(s)), [!!card, H.skips()]);
});

console.log('Fling is cast for a kill, not to throw away the only creature for 2 damage at 40 life (a25 game 161: Grenzo, Havoc Raiser flung on turn 3)');
for (const [label, me, setup, want] of [
  ['only creature its commander, 40 life', 'Grenzo, Havoc Raiser', null, false],
  ['a Hill Giant, 40 life', 'Hill Giant', null, false],
  ['a Hill Giant, an opponent at 3', 'Hill Giant', H => { H.G('op').you.life = 3; }, true],
  ['a Hill Giant, a damaged Serra Angel', 'Hill Giant', H => { H.put('op:Serra Angel'); H.G('op').bf.find(o => o.def.name === 'Serra Angel').damage = 1; }, true]]) row('Fling: ' + label, () => {
  const { log } = turn(['Fling', me, 'Mountain x20'], ['Serra Angel', 'Plains x8'], (H) => { puts(H, 'me', 'Mountain', 3); H.put('me:Fling', 'hand'); H.put('me:' + me); if (me === 'Grenzo, Havoc Raiser') H.G('me').bf.find(o => o.def.name === me).isCommander = true; if (setup) setup(H); });
  check(`${label}: ${want ? 'cast' : 'kept'}`, did(log, /cast Fling/) === want, log.filter(l => /cast|sacrifice|damage/.test(l)));
});

console.log('A ritual is cast for what the lands alone cannot pay for (a25 game 21: Dark Ritual on one Swamp for Putrid Imp)');
for (const [label, hand, want] of [['Putrid Imp', ['Putrid Imp'], false], ['Phyrexian Arena', ['Phyrexian Arena'], true], ['two Putrid Imps', ['Putrid Imp', 'Putrid Imp'], true]]) row('Dark Ritual: ' + label, () => {
  const { log } = turn(['Dark Ritual', 'Putrid Imp x2', 'Phyrexian Arena', 'Swamp x20'], null, (H, g) => { H.put('me:Swamp'); H.put('me:Dark Ritual', 'hand'); for (const c of hand) H.put('me:' + c, 'hand'); g.you.landPlays = 0; });
  check(`${label}: ${want ? 'ritual' : 'no ritual'}`, did(log, /cast Dark Ritual/) === want, log.filter(l => /cast|play/.test(l)));
});

console.log('"Choose any number of target lands you control and put an awakening counter on each of them. Each of those lands is an 8/8 green Elemental creature for as long as it has an awakening counter on it." (a26: Liege of the Tangle)');
row('Liege of the Tangle', () => {
  const H = table(['Liege of the Tangle', 'Forest x20']); const g = H.G('me');
  puts(H, 'me', 'Forest', 3); H.put('me:Liege of the Tangle'); g.bf.forEach(o => { o.sick = false; });
  H.turn('me', { attack: [['me:Liege of the Tangle', 'op']] });
  const woke = g.bf.filter(o => o.def.name === 'Forest' && ((o.counters || {}).awakening || 0) > 0);
  check('a Forest with an awakening counter is an 8/8 green Elemental land creature', woke.length > 0 && woke.every(o => g.isCreature(o) && g.chars(o).power === 8 && g.chars(o).toughness === 8 && g.isLandObj(o)), woke.map(o => [o.counters, g.isCreature(o), g.isCreature(o) && g.chars(o).power]));
  check('a Forest without one is not a creature', g.bf.filter(o => o.def.name === 'Forest' && !((o.counters || {}).awakening > 0)).every(o => !g.isCreature(o)));
  if (woke[0]) { woke[0].counters = Object.assign({}, woke[0].counters, { awakening: 0 }); g.dirty && g.dirty(); check('the counter gone, it is a land again', !g.isCreature(woke[0])); }
  check('no gap', !H.skips().some(s => /Liege of the Tangle/.test(s)), H.skips());
});

console.log('Chaos Warp does not choose Emrakul, the Promised End (protection from instants), and is not cast when that is the only target (a25 game 39)');
row('Chaos Warp: a Hill Giant beside Emrakul', () => {
  const H = table(['Chaos Warp', 'Mountain x20'], ['Emrakul, the Promised End', 'Hill Giant', 'Plains x8']); const g = H.G('me');
  puts(H, 'me', 'Mountain', 3); H.put('me:Chaos Warp', 'hand'); H.put('op:Emrakul, the Promised End'); H.put('op:Hill Giant');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Chaos Warp'); H.settle();
  check('Hill Giant goes, Emrakul stays', !H.bf('op').includes('Hill Giant') && H.bf('op').includes('Emrakul, the Promised End') && !H.log(/can't be the target of Chaos Warp/, 9).length, [H.bf('op'), H.log(/./, 6)]);
});
row('Chaos Warp: only Emrakul', () => {
  const { log } = turn(['Chaos Warp', 'Mountain x20'], ['Emrakul, the Promised End', 'Plains x8'], (H) => { puts(H, 'me', 'Mountain', 4); H.put('me:Chaos Warp', 'hand'); H.put('op:Emrakul, the Promised End'); });
  check('kept', !did(log, /cast Chaos Warp/), log.filter(l => /cast|tuck|target/.test(l)));
});

console.log('"Take an extra turn after this one if an opponent cast a blue spell this turn" is not cast when no opponent did (a26 game 67: Seedtime)');
for (const [label, blue, want] of [['no blue spell', false, false], ['an opponent cast a blue spell', true, true]]) row('Seedtime: ' + label, () => {
  const { log } = turn(['Seedtime', 'Forest x20'], null, (H) => { puts(H, 'me', 'Forest', 2); H.put('me:Seedtime', 'hand'); if (blue) H.G('op').castKinds = new Proxy({}, { get: (t, k) => (/^colour:U:/.test(String(k)) ? 1 : undefined) }); });   // (a blue spell this turn, whatever the turn's id)
  check(`${label}: ${want ? 'cast' : 'kept'}`, did(log, /cast Seedtime/) === want, log.filter(l => /cast|extra/.test(l)));
});

console.log('"The next time damage would be dealt to this creature and/or you this turn, that damage is dealt to any target instead." (a26 game 76: Glarecaster, "damage amount: that damage")');
for (const at of ['Glarecaster', 'me']) row('Glarecaster: a Bolt at ' + at, () => {
  const H = table(['Glarecaster', 'Plains x20'], ['Lightning Bolt', 'Mountain x8']); const g = H.G('me'), op = H.G('op');
  puts(H, 'me', 'Plains', 6); H.put('me:Glarecaster'); H.put('op:Mountain'); H.put('op:Lightning Bolt', 'hand');
  const gc = g.bf.find(o => o.def.name === 'Glarecaster'), seats = [g, op, H.G('op2')], life0 = seats.map(x => x.you.life);
  H.turn('me', { main1: () => { H.activate('me:Glarecaster', 0, { keepTurn: true }); H.aim(op, at === 'me' ? 'me' : gc); H.cast('op:Lightning Bolt', { keepTurn: true }); } });
  const lost = seats.map((x, i) => life0[i] - x.you.life);
  check(`${at}: the 3 damage goes to an opponent instead`, gc.zone === 'battlefield' && !(gc.damage > 0) && lost[0] === 0 && lost[1] + lost[2] === 3, [gc.zone, gc.damage, lost, H.log(/./, 5)]);
  check('no gap', !H.skips().some(s => /Glarecaster/.test(s)), H.skips());
});

console.log('"Exile target card that\'s an instant or sorcery from your graveyard. …" can\'t be cast with none there (601.2c) (a26 game 8: Mizzix\'s Mastery cast on turn 3 with an empty graveyard)');
for (const [label, gy, want] of [['an empty graveyard', false, false], ['a Lightning Bolt there', true, true]]) row("Mizzix's Mastery: " + label, () => {
  const H = table(["Mizzix's Mastery", 'Lightning Bolt', 'Mountain x20']); const g = H.G('me');
  puts(H, 'me', 'Mountain', 4); H.put("me:Mizzix's Mastery", 'hand'); if (gy) H.put('me:Lightning Bolt', 'graveyard');
  const o = g.you.hand.find(x => x.def.name === "Mizzix's Mastery"); H.t.active = g; g.phase = 'main1';
  check(`${label}: ${want ? 'castable' : 'not castable'}`, !!g.castable(o, 'hand') === want, g.you.graveyard.map(x => x.def.name));
});

console.log('"As Iona enters, choose a color. Your opponents can\'t cast spells of the chosen color." (a27: Iona, Shield of Emeria, "static restriction (cant_cast): cast ban: of the chosen color")');
row('Iona, Shield of Emeria', () => {
  const H = table(['Iona, Shield of Emeria', 'Lightning Bolt', 'Mountain', 'Plains x20'], ['Lightning Bolt', 'Hill Giant', 'Mountain x8']); const g = H.G('me'), op = H.G('op');
  puts(H, 'me', 'Plains', 7); H.put('me:Mountain'); H.put('me:Iona, Shield of Emeria', 'hand'); H.put('me:Lightning Bolt', 'hand');
  puts(H, 'op', 'Mountain', 3); H.put('op:Hill Giant'); H.put('op:Lightning Bolt', 'hand');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Iona, Shield of Emeria'); H.settle();
  const io = g.bf.find(o => o.def.name === 'Iona, Shield of Emeria');
  check('it names red, the opponent\'s colour', !!io && io.chosenColor === 'R', io && io.chosenColor);
  check('the opponent can\'t cast Lightning Bolt', !op.castable(op.you.hand.find(o => o.def.name === 'Lightning Bolt'), 'hand'));
  check('its controller still can', !!g.castable(g.you.hand.find(o => o.def.name === 'Lightning Bolt'), 'hand'));
  check('no gap', !H.skips().some(s => /Iona/.test(s)), H.skips());
});

console.log('A permanent another player gains control of keeps what was chosen as it entered (a28 game 28: Saskia the Unyielding handed over by Assault Suit, "damage: no player for \'chosen\' here")');
row('Saskia the Unyielding, control changed', () => {
  const H = table(['Saskia the Unyielding', 'Plains x20'], ['Hill Giant', 'Mountain x8']); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  H.put('me:Saskia the Unyielding'); const sk = g.bf.find(o => o.def.name === 'Saskia the Unyielding');
  sk.chosenPlayer = g.opps.find(p => p.game === op2);
  op.takeControl(sk, { temp: true }); H.settle();
  const n = op.bf.find(o => o.def.name === 'Saskia the Unyielding');
  check('the new controller\'s Saskia still names op2', !!n && !!n.chosenPlayer && (n.chosenPlayer.game || n.chosenPlayer) === op2, n && n.chosenPlayer && (n.chosenPlayer.game || n.chosenPlayer).name);
});

row('Saskia the Unyielding, the chosen player gone', () => {
  const H = table(['Saskia the Unyielding', 'Plains x20']); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  H.put('me:Saskia the Unyielding'); const sk = g.bf.find(o => o.def.name === 'Saskia the Unyielding'); sk.sick = false;
  sk.chosenPlayer = g.opps.find(p => p.game === op2); H.t.eliminate ? H.t.eliminate(op2, 'test') : (op2.eliminated = true);
  const life0 = op.you.life;
  H.turn('me', { attack: [['me:Saskia the Unyielding', 'op']] });
  check('the attack lands, nothing more is dealt, no gap', op.you.life === life0 - 3 && !H.skips().some(s => /Saskia/.test(s)), [life0 - op.you.life, H.skips(), H.log(/Saskia|chosen/, 5)]);
});

console.log('"When this creature dies, return it to the battlefield transformed under your control." with the data\'s split rider (a28: Harvest Hand, "transform_flip: the card came back with its front face up")');
row('Harvest Hand // Scrounged Scythe', () => {
  const H = table(['Harvest Hand // Scrounged Scythe', 'Plains x20'], ['Lightning Bolt', 'Mountain x8']); const g = H.G('me'), op = H.G('op');
  H.put('me:Harvest Hand // Scrounged Scythe'); H.put('op:Mountain'); H.put('op:Lightning Bolt', 'hand');
  H.aim(op, g.bf.find(o => /Harvest Hand/.test(o.def.name))); H.t.active = op; op.phase = 'main1'; H.cast('op:Lightning Bolt'); H.settle();
  const o = g.bf.find(x => x.def.name === 'Scrounged Scythe');
  check('it comes back as Scrounged Scythe', !!o && !!o.frontDef, g.bf.map(x => x.def.name));
  check('no gap', !H.skips().some(s => /Harvest/.test(s)), H.skips());
});

console.log('An optional loop ends when its player likes (732.2a) (a28 game 18: two Enduring Scalelords feeding each other 20,000 times, "trigger cap reached", a drawn game)');
row('Enduring Scalelord x2', () => {
  const H = table(['Enduring Scalelord x2', 'Battlegrowth', 'Forest x20']); const g = H.G('me');
  H.put('me:Enduring Scalelord'); H.put('me:Enduring Scalelord'); H.put('me:Forest'); H.put('me:Battlegrowth', 'hand');
  const s = g.bf.filter(o => /Scalelord/.test(o.def.name)); H.aim(g, s[0]); H.t.active = g; g.phase = 'main1'; H.cast('me:Battlegrowth'); H.settle();
  const n = s.map(o => (o.counters || {})['+1/+1'] || 0);
  check('the loop stops on its own, no trigger cap, no draw', !H.skips().some(x => /trigger cap/.test(x)) && !H.t.over && n[0] > 5 && n[0] < 200, [n, H.skips()]);
});

console.log('Toxic Deluge at low life by the sweep path (a28 game 107: cast at 7 life, "9 creatures get +0/+0")');
row('AI: Toxic Deluge, sweep path, 7 life', () => {
  const opB = ['Hill Giant x6', 'Plains x8'];
  const setup = life => (H, g) => { puts(H, 'me', 'Swamp', 3); for (let i = 0; i < 6; i++) H.put('op:Hill Giant'); H.put('me:Toxic Deluge', 'hand'); g.you.life = life; };
  let r = turn(['Toxic Deluge', 'Swamp x20'], opB, setup(7), ['Hill Giant x6', 'Plains x8']);
  check('at 7 life: not cast', !did(r.log, /cast Toxic Deluge/), r.log.filter(s => /Deluge|pays|creatures get/.test(s)));
  r = turn(['Toxic Deluge', 'Swamp x20'], opB, setup(30), ['Hill Giant x6', 'Plains x8']);
  check('at 30 life: cast, X paid', did(r.log, /cast Toxic Deluge/) && did(r.log, /pays \d+ life/), r.log.filter(s => /Deluge|pays/.test(s)));
});

console.log('A spell that doubles our damage this turn needs a creature to attack with (a28 game 113: Insult // Injury cast on turn 3 with no creature)');
row('AI: Insult // Injury', () => {
  let r = turn(['Insult // Injury', 'Mountain x20'], null, (H, g) => { puts(H, 'me', 'Mountain', 3); H.put('me:Insult // Injury', 'hand'); });
  check('no creature: not cast', !did(r.log, /cast Insult/), r.log.filter(s => /Insult|double/.test(s)));
  r = turn(['Insult // Injury', 'Hill Giant x2', 'Mountain x20'], null, (H, g) => { puts(H, 'me', 'Mountain', 3); H.put('me:Hill Giant'); H.put('me:Hill Giant'); g.bf.forEach(o => { o.sick = false; }); H.put('me:Insult // Injury', 'hand'); });
  check('two Hill Giants to attack with: cast', did(r.log, /cast Insult/), r.log.filter(s => /Insult|attack/.test(s)));
});

console.log('"Untap all nonland permanents you control" with nothing of ours tapped and no mana permanent (a28 game 10: Dramatic Reversal cast first thing on turn 6, untapping nothing)');
row('AI: Dramatic Reversal, nothing to untap', () => {
  const r = turn(['Dramatic Reversal', 'Thrasios, Triton Hero', 'Horizon Chimera', 'Ivy Lane Denizen', 'Island x20'], null, (H, g) => { puts(H, 'me', 'Island', 5); H.put('me:Thrasios, Triton Hero'); H.put('me:Horizon Chimera'); H.put('me:Ivy Lane Denizen'); H.put('me:Dramatic Reversal', 'hand'); });
  check('not cast', !did(r.log, /cast Dramatic Reversal/), r.log.filter(s => /cast|untap/.test(s)));
});

console.log('"Choose one: sacrifice any number of creatures …; or pay any amount of life, then look at that many cards …" at low life (a29 game 30: Plunge into Darkness at 5 life, "pays no life")');
row('AI: Plunge into Darkness', () => {
  const setup = life => (H, g) => { puts(H, 'me', 'Swamp', 2); H.put('me:Zulaport Cutthroat'); H.put('me:Plunge into Darkness', 'hand'); g.you.life = life; g.you.landPlays = 0; };
  let r = turn(['Plunge into Darkness', 'Zulaport Cutthroat', 'Swamp x30'], null, setup(5));
  check('at 5 life: not cast for nothing', !did(r.log, /pays no life/), r.log.filter(s => /Plunge|pays|mode/.test(s)));
  r = turn(['Plunge into Darkness', 'Zulaport Cutthroat', 'Swamp x30'], null, setup(30));
  check('at 30 life: cast, life paid', did(r.log, /cast Plunge into Darkness/) && did(r.log, /pays \d+ life/), r.log.filter(s => /Plunge|pays|mode/.test(s)));
});

console.log('"As an additional cost to cast creature spells, you may pay any amount of mana. If you do, that creature enters with that many additional +1/+1 counters on it." (a29: Chorus of the Conclave, "counter amount: that many additional")');
row('Chorus of the Conclave', () => {
  let r = turn(['Chorus of the Conclave', 'Grizzly Bears', 'Forest x20'], null, (H, g) => { H.put('me:Chorus of the Conclave'); puts(H, 'me', 'Forest', 5); g.you.landPlays = 0; H.put('me:Grizzly Bears', 'hand'); });
  const b = r.g.bf.find(o => o.def.name === 'Grizzly Bears');
  check('Grizzly Bears cast paying 3 more: three +1/+1 counters', !!b && ((b.counters || {})['+1/+1'] || 0) === 3, [b && b.counters, r.log.filter(s => /Bears/.test(s))]);
  check('no gap', !r.H.skips().some(s => /Chorus/.test(s)), r.H.skips());
  r = turn(['Chorus of the Conclave', 'Forest x20', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Forest', 4); puts(H, 'me', 'Plains', 4); g.you.landPlays = 0; H.put('me:Chorus of the Conclave', 'hand'); });
  check('Chorus cast itself: no counters, no gap', did(r.log, /cast Chorus/) && !r.H.skips().some(s => /Chorus/.test(s)), [r.H.skips(), r.log.filter(s => /Chorus/.test(s))]);
});

console.log('"Draw cards equal to the number of cards target opponent discarded this turn" with no discard yet (a30 game 5: Dream Salvage cast on turn 2 for nothing)');
row('AI: Dream Salvage', () => {
  const r = turn(['Dream Salvage', 'Island x20'], null, (H, g) => { puts(H, 'me', 'Island', 2); H.put('me:Dream Salvage', 'hand'); });
  check('no discard this turn: not cast', !did(r.log, /cast Dream Salvage/), r.log.filter(s => /Dream|draws/.test(s)));
});

console.log('"Until your next turn, all lands you control become 2/2 Elemental creatures with reach, indestructible, and haste. They\'re still lands." (a30 game 11: Sylvan Awakening did nothing, no gap)');
row('Sylvan Awakening', () => {
  const H = table(['Sylvan Awakening', 'Forest x20']); const g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('me:Forest'); H.put('me:Sylvan Awakening', 'hand');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Sylvan Awakening'); H.settle();
  const fs = () => g.bf.filter(o => o.def.name === 'Forest');
  check('each Forest is a 2/2 creature with reach, indestructible, haste', fs().every(o => g.isCreature(o) && g.chars(o).power === 2 && g.chars(o).toughness === 2 && g.hasKw(o, 'indestructible') && g.hasKw(o, 'reach')), fs().map(o => [g.isCreature(o), g.chars(o).power]));
  H.turn('op', {}); check('still creatures on the opponent\'s turn', fs().every(o => g.isCreature(o)));
  H.turn('me', {}); check('not creatures from our next turn', fs().every(o => !g.isCreature(o)), fs().map(o => g.isCreature(o)));
  check('no gap', !H.skips().length, H.skips());
});

console.log('A self-animation filed as a pump (Stuffed Bear: "{2}: This artifact becomes a 4/4 green Bear artifact creature until end of turn.", did nothing)');
row('Stuffed Bear', () => {
  const H = table(['Stuffed Bear', 'Forest x20']); const g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('me:Forest'); H.put('me:Stuffed Bear');
  H.t.active = g; g.phase = 'main1'; H.activate('me:Stuffed Bear', 0); H.settle();
  const b = g.bf.find(o => o.def.name === 'Stuffed Bear');
  check('a 4/4 creature this turn', g.isCreature(b) && g.chars(b).power === 4 && g.chars(b).toughness === 4, [g.isCreature(b), g.chars(b).power]);
});

console.log('"Untap up to six target lands. They become 6/6 Elemental creatures. They\'re still lands." (Nissa, Sage Animist: one land, or none, animated)');
row('Nissa, Sage Animist -7', () => {
  const H = table(['Nissa, Vastwood Seer // Nissa, Sage Animist', 'Forest x20']); const g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('me:Forest'); H.put('me:Nissa, Vastwood Seer // Nissa, Sage Animist');
  const n = g.bf.find(o => /Nissa/.test(o.def.name)); n.frontDef = n.def; n.def = n.def.backDef; n.counters = { loyalty: 8 };
  g.bf.forEach(o => { if (o.def.isLand) o.tapped = true; });
  H.t.active = g; g.phase = 'main1'; H.activate('me:' + n.def.name, n.def.loyaltyAbilities.findIndex(r => /6\/6/.test(r.a.text)), { loyalty: true }); H.settle();
  const ls = g.bf.filter(o => o.def.isLand);
  check('every land untapped and a 6/6 creature', ls.length >= 3 && ls.every(o => !o.tapped && g.isCreature(o) && g.chars(o).power === 6), ls.map(o => [o.tapped, g.isCreature(o), g.chars(o).power]));
});

console.log('A copy of an enchantment that became an Aura copies the card, not the Aura it became (707.2) (a31 game 51: Clever Impersonator copying Necromancy, "keyword: enchant (wording not read …)")');
row('Clever Impersonator copying Necromancy', () => {
  const H = table(['Clever Impersonator', 'Hill Giant', 'Island x20'], ['Necromancy', 'Craw Wurm', 'Swamp x8']); const g = H.G('me'), op = H.G('op');
  puts(H, 'op', 'Swamp', 3); H.put('op:Craw Wurm', 'graveyard'); H.put('op:Necromancy', 'hand');
  H.t.active = op; op.phase = 'main1'; H.cast('op:Necromancy'); H.settle();
  check('op\'s Necromancy is on Craw Wurm', op.bf.some(o => o.def.name === 'Necromancy' && o.attachedTo && o.attachedTo.def.name === 'Craw Wurm'), op.bf.map(o => o.def.name));
  puts(H, 'me', 'Island', 4); H.put('me:Hill Giant', 'graveyard'); H.put('me:Clever Impersonator', 'hand');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Clever Impersonator'); H.settle();
  check('the copy brings back a creature and goes on it', g.bf.some(o => o.def.name === 'Necromancy' && o.attachedTo), g.bf.map(o => o.def.name + (o.attachedTo ? '@' + o.attachedTo.def.name : '')));
  check('no gap', !H.skips().some(s => /enchant/.test(s)), H.skips());
});

console.log('"Each player returns each creature card from their graveyard to the battlefield with an additional -1/-1 counter on it." (a31: Pyrrhic Revival, "filter: each creature returned this way")');
row('Pyrrhic Revival', () => {
  const H = table(['Pyrrhic Revival', 'Hill Giant', 'Grizzly Bears', 'Swamp x20'], ['Craw Wurm', 'Mountain x8']); const g = H.G('me'), op = H.G('op');
  puts(H, 'me', 'Swamp', 6); H.put('me:Hill Giant', 'graveyard'); H.put('me:Grizzly Bears', 'graveyard'); H.put('op:Craw Wurm', 'graveyard'); H.put('me:Pyrrhic Revival', 'hand');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Pyrrhic Revival'); H.settle();
  const back = g.bf.concat(op.bf).filter(o => !o.def.isLand);
  check('all three back, each with one -1/-1 counter', back.length === 3 && back.every(o => ((o.counters || {})['-1/-1'] || 0) === 1), back.map(o => o.def.name + JSON.stringify(o.counters || {})));
  check('no gap', !H.skips().length, H.skips());
});

console.log('Spells that would do nothing now (a32: Flash with no creature in hand, Foul-Tongue Shriek with no attacker, Crypt Incursion with no creature card in a graveyard)');
row('AI: Flash, Foul-Tongue Shriek, Crypt Incursion', () => {
  let r = turn(['Flash', 'Reanimate', 'Island x20'], null, (H, g) => { puts(H, 'me', 'Island', 2); H.put('me:Flash', 'hand'); H.put('me:Reanimate', 'hand'); });
  check('Flash, no creature card in hand: not cast', !did(r.log, /cast Flash/), r.log.filter(s => /Flash/.test(s)));
  r = turn(['Flash', 'Craw Wurm', 'Island x20'], null, (H, g) => { puts(H, 'me', 'Island', 2); H.put('me:Flash', 'hand'); H.put('me:Craw Wurm', 'hand'); });
  check('Flash with Craw Wurm in hand: cast', did(r.log, /cast Flash/), r.log.filter(s => /Flash|Wurm/.test(s)));
  r = turn(['Foul-Tongue Shriek', 'Swamp x20'], null, (H, g) => { puts(H, 'me', 'Swamp', 1); H.put('me:Foul-Tongue Shriek', 'hand'); });
  check('Foul-Tongue Shriek, nothing attacking: not cast', !did(r.log, /cast Foul-Tongue/), r.log.filter(s => /Shriek/.test(s)));
  r = turn(['Crypt Incursion', 'Swamp x20'], null, (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('me:Crypt Incursion', 'hand'); });
  check('Crypt Incursion, no creature card in any graveyard: not cast', !did(r.log, /cast Crypt Incursion/), r.log.filter(s => /Incursion/.test(s)));
  r = turn(['Crypt Incursion', 'Swamp x20'], ['Hill Giant x2', 'Mountain x8'], (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('op:Hill Giant', 'graveyard'); H.put('op:Hill Giant', 'graveyard'); H.put('me:Crypt Incursion', 'hand'); });
  check('Crypt Incursion with two in a graveyard: cast', did(r.log, /cast Crypt Incursion/), r.log.filter(s => /Incursion|gain/.test(s)));
});

console.log('First strike in the attack choice (a32 game 32: Karlov of the Ghost Council, 2/2, attacked into Knight of the White Orchid, 2/2 first strike, and died for nothing)');
row('AI: attacking into first strike', () => {
  const opB = ['Knight of the White Orchid', 'Plains x8'];
  let r = turn(['Karlov of the Ghost Council', 'Plains x20'], opB, (H, g) => { puts(H, 'me', 'Plains', 2); H.put('me:Karlov of the Ghost Council').sick = false; H.put('op:Knight of the White Orchid'); H.put('op2:Knight of the White Orchid'); }, opB);
  check('Karlov stays home', !did(r.log, /attack with .*Karlov/), r.log.filter(s => /attack|block/.test(s)));
  r = turn(['White Knight', 'Plains x20'], ['Grizzly Bears', 'Forest x8'], (H, g) => { puts(H, 'me', 'Plains', 2); H.put('me:White Knight').sick = false; H.put('op:Grizzly Bears'); H.put('op2:Grizzly Bears'); }, ['Grizzly Bears', 'Forest x8']);
  check('White Knight (2/2 first strike) attacks past 2/2 Bears', did(r.log, /attack with .*White Knight/), r.log.filter(s => /attack|block/.test(s)));
});

console.log('"When this creature dies during combat, it deals 6 damage to each creature it blocked this combat." (a33: Cathedral Membrane, "damage not read: qualifier: each creature it blocked this combat")');
row('Cathedral Membrane', () => {
  const H = table(['Craw Wurm', 'Forest x20'], ['Cathedral Membrane', 'Plains x8']); const g = H.G('me');
  const w = H.put('me:Craw Wurm'); w.sick = false; const m = H.put('op:Cathedral Membrane');
  H.turn('me', { attack: [['me:Craw Wurm', 'op']] }, { op: { blocks: { 'op:Cathedral Membrane': 'me:Craw Wurm' } } });
  check('Membrane dies, Craw Wurm (6/4) takes 6 and dies', m.zone === 'graveyard' && w.zone === 'graveyard', [m.zone, w.zone, H.log(/Membrane|damage/, 4)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('"Whenever one or more creatures deal combat damage to you while you\'re the monarch, tap those creatures and put a stun counter on each of them." (a33: Tamiyo, Upriser Crowned, "damage trigger not read")');
row('Tamiyo, Upriser Crowned', () => {
  const H = table(['Tamiyo, Upriser Crowned', 'Island x20'], ['Hill Giant x2', 'Mountain x8']); const g = H.G('me');
  H.put('me:Tamiyo, Upriser Crowned'); g.you.monarch = true; const a = H.put('op:Hill Giant'), b = H.put('op:Hill Giant'); a.sick = b.sick = false;
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Hill Giant#2', 'me']] }, { me: { blocks: {} } });
  check('it triggers though the hit takes the crown (724.2)', did(H.log(/./, 99), /Tamiyo, Upriser Crowned triggers \(deal_combat_damage\)/), H.log(/Tamiyo|monarch/, 6));
  check('each attacker has a stun counter', [a, b].every(o => ((o.counters || {}).stun || 0) === 1), [a, b].map(o => o.counters));
  check('no gap', !H.skips().length, H.skips());
});

console.log('"Descend 8 — {T}, Exile this artifact: Add three mana of any one color. Activate only if there are eight or more permanent cards in your graveyard." (a33: Abyssal Lotus, "mana ability with an extra cost (unused)")');
row('Abyssal Lotus', () => {
  for (const gy of [3, 8]) {
    const H = table(['Abyssal Lotus', 'Craw Wurm', 'Forest x30']); const g = H.G('me');
    H.put('me:Abyssal Lotus').tapped = false; puts(H, 'me', 'Forest', 3); for (let i = 0; i < gy; i++) H.put('me:Forest', 'graveyard');
    const w = H.put('me:Craw Wurm', 'hand'); H.t.active = g; g.phase = 'main1';
    check(`${gy} permanent cards in the graveyard: ${gy >= 8 ? 'three more mana' : 'not usable'}`, g.available() === (gy >= 8 ? 6 : 3) && !!g.castable(w, 'hand') === gy >= 8, [g.available()]);
    check('no gap', !H.skips().length, H.skips());
  }
});

console.log('"Counter target spell. You may cast a spell with equal or lesser mana value from your hand without paying its mana cost." (a34 game 7: Reinterpret, "free cast: mana value cap not known (last_mv)")');
row('Reinterpret', () => {
  const H = table(['Reinterpret', 'Craw Wurm', 'Hill Giant', 'Island x15', 'Mountain x15'], ['Hill Giant', 'Mountain x8']); const g = H.G('me'), op = H.G('op');
  puts(H, 'me', 'Island', 2); puts(H, 'me', 'Mountain', 2); H.put('me:Reinterpret', 'hand'); H.put('me:Craw Wurm', 'hand'); H.put('me:Hill Giant', 'hand');
  const sp = H.put('op:Hill Giant', 'hand'); op.move(sp, 'stack'); H.t.stack.push({ kind: 'spell', g: op, obj: sp, label: 'Hill Giant', ctx: {}, resolve: () => op.move(sp, 'battlefield') });
  H.cast('me:Reinterpret'); H.settle();
  check('the opposing Hill Giant (4) is countered; our Hill Giant (4) is cast free, Craw Wurm (6) is not', sp.zone === 'graveyard' && H.bf('me').some(n => /^Hill Giant/.test(n)) && H.z('me', 'hand').includes('Craw Wurm'), [sp.zone, H.bf('me'), H.z('me', 'hand'), H.log(/./, 5)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('"Whenever Jhoira enters or attacks, target opponent reveals cards from the top of their library until they reveal a historic permanent card. You put that card onto the battlefield under your control and lose life equal to that permanent\'s mana value. That player puts the rest … on the bottom …" (a34 game 46: Jhoira, Weatherlight Corsair, "reveal not read")');
row('Jhoira, Weatherlight Corsair', () => {
  for (const how of ['enters', 'attacks']) {
    const H = table(['Jhoira, Weatherlight Corsair', 'Swamp x30'], ['Hill Giant x3', 'Sol Ring', 'Mountain x8']); const g = H.G('me'), op = H.G('op');
    const lib = op.you.library, sr = lib.find(o => o.def.name === 'Sol Ring'), gs = lib.filter(o => o.def.name === 'Hill Giant');
    if (how === 'attacks') { lib.splice(lib.indexOf(sr), 1); H.put('me:Jhoira, Weatherlight Corsair').sick = false; H.settle(); }   // (its enters trigger first, with no historic card to find)
    const lifeE = g.you.life;
    for (const x of [sr, ...gs]) if (lib.includes(x)) lib.splice(lib.indexOf(x), 1); lib.unshift(...gs, sr);
    const life0 = g.you.life;
    if (how === 'enters') { H.put('me:Jhoira, Weatherlight Corsair', 'hand'); puts(H, 'me', 'Swamp', 6); H.t.active = g; g.phase = 'main1'; H.cast('me:Jhoira, Weatherlight Corsair'); H.settle(); }
    else { check('no historic permanent card: nothing put, no life lost (not Jhoira\'s own mana value)', lifeE === 40 && !H.bf('me').includes('Sol Ring'), [lifeE, H.log(/reveals|life/, 4)]); H.turn('me', { attack: [['me:Jhoira, Weatherlight Corsair', 'op']] }, { op: { blocks: {} } }); }
    check(`${how}: Sol Ring (the first historic permanent) is ours, 1 life lost, the three Hill Giants on the bottom`, H.bf('me').includes('Sol Ring') && !lib.includes(sr) && g.you.life === life0 - 1 && lib.slice(-3).every(o => o.def.name === 'Hill Giant'), [H.bf('me'), g.you.life - life0, lib.slice(-3).map(o => o.def.name), H.log(/./, 6)]);
    check('no gap', !H.skips().length, H.skips());
  }
});

console.log('A counter on each creature of ours that none can get is not paid for (a34 game 169: Shalai, Voice of Plenty\'s {4}{G}{G} activated under Solemnity, every counter refused)');
row('AI: Shalai, Voice of Plenty under Solemnity', () => {
  for (const sol of [true, false]) {
    const opB = sol ? ['Solemnity', 'Plains x8'] : ['Plains x8'];
    const r = turn(['Shalai, Voice of Plenty', 'Grizzly Bears', 'Forest x30'], opB, (H, g) => { puts(H, 'me', 'Forest', 6); H.put('me:Shalai, Voice of Plenty').sick = false; H.put('me:Grizzly Bears').sick = false; g.you.landPlays = 0; if (sol) H.put('op:Solemnity'); }, ['Plains x8']);
    check(sol ? 'Solemnity: not activated' : 'no Solemnity: activated', did(r.log, /activate Shalai, Voice of Plenty/) === !sol, r.log.filter(s => /Shalai|counter/.test(s)).slice(0, 4));
  }
});

console.log('A sacrifice for mana never takes the permanent whose ability it pays for (a35 game 150: Krark-Clan Ironworks sacrificed Argent Dais to pay Argent Dais\'s "{2}, {T}, Remove two oil counters": crash)');
row('Krark-Clan Ironworks + Argent Dais', () => {
  for (const thopter of [false, true]) {
    const H = table(['Krark-Clan Ironworks', 'Argent Dais', 'Ornithopter', 'Plains x20'], ['Hill Giant', 'Mountain x8']); const g = H.G('me');
    H.put('me:Krark-Clan Ironworks'); const dais = H.put('me:Argent Dais'); dais.tapped = false; dais.counters = { oil: 2 }; if (thopter) H.put('me:Ornithopter'); H.put('op:Hill Giant');
    const rec = dais.def.activated.find(r => /oil counters/.test(r.a.text || ''));
    const info = g.activatable(dais, rec);
    if (!thopter) { check('only Argent Dais to sacrifice: not activatable', !info, info && info.plan); continue; }
    check('an Ornithopter to sacrifice: activatable', !!info, null);
    if (info) { g.activate(dais, rec, info); H.settle(); }
    check('Ornithopter sacrificed, Argent Dais stays, Hill Giant exiled', !H.bf('me').includes('Ornithopter') && H.bf('me').some(n => /^Argent Dais/.test(n)) && H.z('op', 'exile').includes('Hill Giant'), [H.bf('me'), H.z('op', 'exile'), H.log(/./, 6)]);
    check('no gap', !H.skips().length, H.skips());
  }
});

console.log('An optional loop of new sources ends (a35 game 93: Ondu Spiritdancer as an enchantment under Secret Arcade copied itself, each copy a new "only once each turn", until the kernel stopped at 20000 triggers)');
row('AI: Ondu Spiritdancer under Enchanted Evening', () => {
  const H = table(['Ondu Spiritdancer', 'Enchanted Evening', 'Plains x30']); const g = H.G('me');
  puts(H, 'me', 'Plains', 5); H.put('me:Enchanted Evening'); H.put('me:Ondu Spiritdancer', 'hand'); H.t.active = g; g.phase = 'main1';
  const t0 = Date.now(); H.cast('me:Ondu Spiritdancer'); H.settle();
  const n = H.bf('me').filter(s => /^Ondu Spiritdancer/.test(s)).reduce((k, s) => k + (+(/^(\d+)× /.exec(s) || [0, 1])[1]), 0);
  check('it copies itself, then stops (at most 51 Spiritdancers, the loop not cut by the kernel)', n > 1 && n <= 51 && !H.log(/more than 20000 triggers/, 1).length, [n, Date.now() - t0]);
});

console.log('"If this spell was cast from a graveyard, put a +1/+1 counter on each of them for every three cards in your graveyard." (a35: Recursive Recruitment, "filter: each of the created Cadet tokens"; "for every three" counted every card)');
row('Recursive Recruitment (flashback)', () => {
  const H = table(['Recursive Recruitment', 'Island x30']); const g = H.G('me');
  for (let i = 0; i < 7; i++) H.put('me:Island', 'graveyard'); H.put('me:Recursive Recruitment', 'graveyard'); H.t.active = g; g.phase = 'main1';
  const n0 = g.you.graveyard.length - 1;
  H.cast('me:Recursive Recruitment', { from: 'graveyard', mode: 'flashback' });
  const cs = g.bf.filter(o => o.def.name === 'Cadet');
  check(`two Cadets, each with ${Math.floor(n0 / 3)} +1/+1 counters (${n0} other cards in the graveyard)`, n0 >= 6 && cs.length === 2 && cs.every(o => ((o.counters || {})['+1/+1'] || 0) === Math.floor(n0 / 3)), [n0, cs.map(o => o.counters), H.log(/./, 4)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('"Whenever you discard one or more land cards, you may exile one of them from your graveyard. If you do, put that card onto the battlefield tapped at the beginning of the next end step." (a35: Goramou the Coral-Taken, "permission with no duration")');
row('Goramou the Coral-Taken', () => {
  const H = table(['Goramou the Coral-Taken', 'Forest x30']); const g = H.G('me');
  H.put('me:Goramou the Coral-Taken'); H.settle(); const f = H.put('me:Forest', 'hand'); H.t.active = g; g.phase = 'main1';
  g.discard(f); H.settle();
  check('the discarded Forest is exiled', f.zone === 'exile', [f.zone, H.log(/./, 4)]);
  H.turn('me', {}, {});
  check('…and is on the battlefield, tapped, after the end step', f.zone === 'battlefield' && f.tapped, [f.zone, f.tapped, H.log(/Goramou/, 4)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('"Threshold — As long as there are seven or more cards in your graveyard, you may cast the exiled card, and mana of any type can be spent to cast that spell." (a35: Null Summoner, "static play_from_zone")');
row('Null Summoner', () => {
  const H = table(['Null Summoner', 'Swamp x30', 'Island x10'], ['Hill Giant', 'Mountain x8']); const g = H.G('me'), op = H.G('op');
  puts(H, 'me', 'Swamp', 9); H.put('op:Hill Giant', 'hand'); H.put('me:Null Summoner', 'hand'); H.t.active = g; g.phase = 'main1';
  H.cast('me:Null Summoner'); H.settle();
  const hg = op.you.exile.find(o => o.def.name === 'Hill Giant');
  check('the opponent\'s Hill Giant is exiled with it', !!hg && !!hg.exiledWith && hg.exiledWith.def.name === 'Null Summoner', [hg && hg.zone, H.log(/./, 5)]);
  check('six cards in the graveyard: not castable', !!hg && !g.exilePlayable(hg), null);
  for (let i = 0; i < 7; i++) H.put('me:Island', 'graveyard');
  const info = hg && g.exilePlayable(hg) && g.castable(hg, 'exile');
  check('seven: castable with black mana (mana of any type)', !!info, null);
  if (info) { g.cast(hg, info); H.settle(); }
  check('…and it resolves under our control', H.bf('me').includes('Hill Giant'), [H.bf('me'), H.log(/Hill Giant/, 4)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('A blocker that deals damage by its toughness is a killer (r2 game 29: Viscera Seer, 1/1, attacked into Axebane Guardian, 0/3, under Doran, the Siege Tower)');
row('AI: attacking into toughness damage', () => {
  const opB = ['Axebane Guardian', 'Doran, the Siege Tower', 'Forest x8'];
  const r = turn(['Viscera Seer', 'Swamp x20'], opB, (H, g) => { puts(H, 'me', 'Swamp', 2); H.put('me:Viscera Seer').sick = false; H.put('op:Axebane Guardian'); H.put('op:Doran, the Siege Tower').tapped = true; H.put('op2:Axebane Guardian'); H.put('op2:Doran, the Siege Tower').tapped = true; }, opB);
  check('Doran out: Viscera Seer stays home', !did(r.log, /attack with .*Viscera Seer/), r.log.filter(s => /attack|block/.test(s)));
});

console.log('"When Dermoplasm is turned face up, you may put a creature card with a morph ability from your hand onto the battlefield face up. If you do, return Dermoplasm to its owner\'s hand." (r2: "filter: with a morph ability")');
row('Dermoplasm', () => {
  const H = table(['Dermoplasm', 'Exalted Angel', 'Island x30']); const g = H.G('me');
  const d = H.put('me:Dermoplasm'); g.putFaceDown(d, 'morph'); H.put('me:Exalted Angel', 'hand'); H.t.active = g; g.phase = 'main1';
  g.turnFaceUp(d, 'morph'); H.settle();
  check('Exalted Angel (morph) onto the battlefield face up, Dermoplasm back in hand', H.bf('me').includes('Exalted Angel') && d.zone === 'hand', [H.bf('me'), d.zone, H.log(/./, 4)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('"Morph {X}{B}{B}. When Bane of the Living is turned face up, all creatures get -X/-X" turned up by an effect: X is 0 (107.3; mix160 g25, Ugin\'s Mastery: "pump amount" gap)');
row('Bane of the Living', () => {
  for (const paid of [false, true]) {
    const H = table(['Bane of the Living', 'Swamp x30'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
    const b = H.put('me:Bane of the Living'); g.putFaceDown(b, 'morph'); H.put('op:Grizzly Bears'); H.t.active = g; g.phase = 'main1';
    if (paid) { puts(H, 'me', 'Swamp', 4); const opt = g.faceUpOptions().find(o => o.obj === b); g.payFaceUp(opt); } else g.turnFaceUp(b, "Ugin's Mastery");
    H.settle();
    check(`paid ${paid}: Grizzly Bears ${paid ? 'dies to -2/-2 (X 2 paid)' : 'lives (X 0)'}`, H.bf('op').includes('Grizzly Bears') === !paid && !b.faceDown, [H.bf('op'), H.log(/./, 6)]);
    check(`paid ${paid}: no gap`, !H.skips().length, H.skips());
  }
});

console.log('"All artifacts and creatures phase out. Create a 0/1 white Human creature token with "Permanents can\'t phase in."" (mix155: The City on the Edge of Forever\'s chapter I was a gap)');
row('The City on the Edge of Forever', () => {
  const H = table(['The City on the Edge of Forever', 'Grizzly Bears', 'Plains x20'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
  H.put('me:Grizzly Bears'); H.put('op:Hill Giant'); H.put('me:The City on the Edge of Forever'); H.settle();
  check('chapter I: Grizzly Bears and Hill Giant phase out, a Human token made', !H.bf('me').includes('Grizzly Bears') && !H.bf('op').includes('Hill Giant') && H.bf('me').includes('Human'), [H.bf('me'), H.bf('op')]);
  H.turn('op', {});
  check("the Human's \"Permanents can't phase in\": Hill Giant stays out through its controller's untap step", !H.bf('op').includes('Hill Giant'), H.bf('op'));
  check('no gap', !H.skips().length, H.skips());
  const hu = g.bf.find(o => o.def.name === 'Human'); g.move(hu, 'graveyard'); H.turn('op', {});
  check('the Human gone: Hill Giant phases in at the next untap step', H.bf('op').includes('Hill Giant'), H.bf('op'));
});

console.log('A card\'s trigger about other cards does not hear its own move off the stack / out of a hand (mix180 g38: Syr Konrad, the Grim countered by Mana Drain dealt 1 to each opponent and killed one at 1 life)');
row('Syr Konrad, the Grim off the battlefield', () => {
  const H = table(['Syr Konrad, the Grim', 'Hill Giant', 'Swamp x20']); const g = H.G('me');
  const k = H.put('me:Syr Konrad, the Grim', 'hand'); g.move(k, 'graveyard'); H.settle();
  check('Syr Konrad put into the graveyard from a hand: no damage', H.G('op').you.life === 40 && H.G('op2').you.life === 40, [H.G('op').you.life, H.log(/./, 4)]);
  const H2 = table(['Syr Konrad, the Grim', 'Hill Giant', 'Swamp x20']); const g2 = H2.G('me');
  H2.put('me:Syr Konrad, the Grim'); const hg = H2.put('me:Hill Giant', 'hand'); g2.move(hg, 'graveyard'); H2.settle();
  check('on the battlefield it still hears a creature card discarded: 1 to each opponent', H2.G('op').you.life === 39 && H2.G('op2').you.life === 39, [H2.G('op').you.life, H2.log(/./, 4)]);
});

console.log('"if a source you controlled dealt 5 or more damage this turn" (mix180 g30: Dragon Cultist\'s granted end-step trigger was a gap)');
row('Dragon Cultist', () => {
  for (const atk of [true, false]) {
    const H = table(['Dragon Cultist', 'Craw Wurm', 'Mountain x20']); H.put('me:Dragon Cultist'); const w = H.put('me:Craw Wurm'); w.isCommander = true; w.sick = false; H.G('me').commander = w;
    H.turn('me', atk ? { attack: [['me:Craw Wurm', 'op']] } : {});
    check(`Craw Wurm (commander) ${atk ? 'dealt 6' : 'dealt nothing'}: ${atk ? 'a' : 'no'} Dragon at the end step`, H.bf('me').includes('Dragon') === atk, [H.bf('me'), H.G('op').you.life]);
    check(`attack ${atk}: no gap`, !H.skips().length, H.skips());
  }
});

console.log('What attacking grants, as the attack taps it (mix181 g30: Valeron Wardens under Aragorn\'s "attacking creatures you control have … renown 1", asked as a becomes-tapped listener heard the attack: a gap)');
row('Valeron Wardens attacking under Aragorn, Hornburg Hero', () => {
  const H = table(['Aragorn, Hornburg Hero', 'Valeron Wardens', 'Armored Scrapgorger', 'Plains x20']); const g = H.G('me');
  H.put('me:Aragorn, Hornburg Hero'); const v = H.put('me:Valeron Wardens'); v.sick = false; H.put('me:Armored Scrapgorger');
  const tl = g.turnLog.bind(g); g.turnLog = (k, ...r) => { if (k === 'attackedWith') g.chars(v); return tl(k, ...r); };   // what it is, read as it is declared
  H.turn('me', { attack: [['me:Valeron Wardens', 'op']] });
  check('no gap: its renown 1 has its number', !H.skips().length, H.skips());
  // (the same game: the granted renown 1 resolved first, so the printed renown 2 found it renowned: one counter, not two)
  check('renown 2 resolves first: two +1/+1 counters', (v.counters || {})['+1/+1'] === 2 && v.renowned, [v.counters, H.log(/renown/, 6)]);
});

console.log('An optional price whose reflexive "when you do" has no legal target is not paid (mix188 g22: Spider-Man, To the Rescue tapped himself with no other creature)');
row('Spider-Man, To the Rescue', () => {
  for (const bear of [false, true]) {
    const H = table(['Spider-Man, To the Rescue', 'Grizzly Bears', 'Plains x8']); const g = H.G('me');
    const b = bear ? H.put('me:Grizzly Bears') : null; const s = H.put('me:Spider-Man, To the Rescue'); H.settle();
    check(`${bear ? 'with' : 'without'} Grizzly Bears: ${bear ? 'taps, the Bears indestructible' : 'stays untapped'}`, bear ? s.tapped && g.hasKw(b, 'indestructible') : !s.tapped, [s.tapped, H.log(/Spider|indestructible|declines/, 6)]);
  }
});

console.log('A target player our stacked losses already kill is passed over (mix201 g44: Blood Artist\'s batch of triggers all aimed at an opponent at 1 life, the rest fizzled)');
row('Blood Artist', () => {
  const H = table(['Blood Artist', 'Grizzly Bears', 'Hill Giant', 'Memnite', 'Plains x8']); const g = H.G('me');
  H.put('me:Blood Artist'); const bs = ['Grizzly Bears', 'Hill Giant', 'Memnite'].map(n => H.put('me:' + n)); H.G('op').you.life = 1; const life = g.you.life;
  for (const b of bs) g.destroy(b); H.settle();
  check('op out, op2 loses 2, we gain 3', H.G('op').you.life <= 0 && H.G('op2').you.life === 38 && g.you.life === life + 3, [H.G('op').you.life, H.G('op2').you.life, g.you.life - life, H.log(/Blood Artist|fizzle/, 8)]);
});
row('Blood Artist beside Zulaport Cutthroat (mix208 g32: Bastion of Remembrance\'s drains on the stack already killed the opponent Blood Artist aimed at)', () => {
  const H = table(['Blood Artist', 'Zulaport Cutthroat', 'Grizzly Bears', 'Hill Giant', 'Memnite', 'Plains x8']); const g = H.G('me');
  H.put('me:Blood Artist'); H.put('me:Zulaport Cutthroat'); const bs = ['Grizzly Bears', 'Hill Giant', 'Memnite'].map(n => H.put('me:' + n)); H.G('op').you.life = 3; const l2 = H.G('op2').you.life;
  for (const b of bs) g.destroy(b); H.settle();
  check('op out, op2 loses 6, nothing fizzles', H.G('op').you.life <= 0 && H.G('op2').you.life === l2 - 6 && !H.log(/fizzle|no legal target/, 99).length, [H.G('op').you.life, l2 - H.G('op2').you.life, H.log(/Blood Artist|Zulaport|fizzle/, 12)]);
});

console.log('A player who leaves the game takes their permanents with them (800.4a) (r3 game 108: the Stasis of a player who was out kept every untap step skipped to round 25)');
row('Stasis of a player who left', () => {
  const H = table(['Grizzly Bears', 'Forest x20'], ['Stasis', 'Island x8']); const g = H.G('me'), op = H.G('op');
  const b = H.put('me:Grizzly Bears'); b.tapped = true; H.put('op:Stasis');
  H.t.eliminate(op, 'test'); H.settle();
  check('Stasis has left with its owner', !op.bf.some(o => o.def.name === 'Stasis'), op.bf.map(o => o.def.name));
  H.turn('me', {}, {});
  check('our untap step happens: Grizzly Bears untapped', !b.tapped && !H.log(/^\[1\] untap step skipped/, 99).length, [b.tapped, H.log(/untap/, 3)]);
});

console.log('A pact is not cast in response without the lands to pay its upkeep (r3 game 33: Pact of Negation on turn 2 with one land, the game lost at the next upkeep)');
row('AI: Pact of Negation', () => {
  for (const [land, n, want] of [['Island', 1, false], ['Mountain', 5, false], ['Island', 5, true]]) {
    const H = table(['Pact of Negation', 'Island x30', 'Mountain x10'], ['Craw Wurm', 'Forest x8']); const g = H.G('me'), op = H.G('op');
    puts(H, 'me', land, n); H.put('me:Pact of Negation', 'hand');
    const sp = H.put('op:Craw Wurm', 'hand'); op.move(sp, 'stack'); const top = { kind: 'spell', g: op, obj: sp, label: 'Craw Wurm', ctx: {}, resolve() {} }; H.t.stack.push(top);
    const c = makePilot().chooseCounter(g, top);
    check(`${n} ${land}${n > 1 ? 's' : ''}: ${want ? 'countered with Pact' : 'no Pact ({3}{U}{U} next upkeep)'}`, !!(c && c.obj.def.name === 'Pact of Negation') === want, c && c.obj.def.name);
    H.t.stack.length = 0;
  }
});

console.log('A pact does not count a mana creature among the sources for its upkeep payment (mix1130 g023: Pact of Negation cast with four lands and H.E.R.B.I.E., which died before the upkeep: the game lost)');
row('AI: Pact of Negation with a mana creature', () => {
  for (const [elf, n, want] of [[true, 4, false], [false, 5, true]]) {
    const H = table(['Pact of Negation', 'Llanowar Elves', 'Island x30'], ['Craw Wurm', 'Forest x8']); const g = H.G('me'), op = H.G('op');
    puts(H, 'me', 'Island', n); if (elf) { const e = H.put('me:Llanowar Elves'); e.sick = false; } H.put('me:Pact of Negation', 'hand');
    const sp = H.put('op:Craw Wurm', 'hand'); op.move(sp, 'stack'); const top = { kind: 'spell', g: op, obj: sp, label: 'Craw Wurm', ctx: {}, resolve() {} }; H.t.stack.push(top);
    const c = makePilot().chooseCounter(g, top);
    check(`${n} Islands${elf ? ' and Llanowar Elves' : ''}: ${want ? 'countered with Pact' : 'no Pact'}`, !!(c && c.obj.def.name === 'Pact of Negation') === want, c && c.obj.def.name);
    H.t.stack.length = 0;
  }
});

console.log('"Untap all nonland permanents you control" cast for less mana than it gives back (r3 game 33: Dramatic Reversal for 2 to untap one Mox Diamond)');
row('AI: Dramatic Reversal for one mana rock', () => {
  for (const n of [1, 3]) {
    const r = turn(['Dramatic Reversal', 'Mind Stone x3', 'Island x20'], null, (H, g) => { puts(H, 'me', 'Island', 2); for (let i = 0; i < n; i++) H.put('me:Mind Stone'); H.put('me:Dramatic Reversal', 'hand'); g.you.landPlays = 0; });
    check(n === 1 ? 'one Mind Stone: not cast (2 mana for 1)' : 'three Mind Stones: cast (2 mana for 3)', did(r.log, /cast Dramatic Reversal/) === (n === 3), r.log.filter(s => /cast|untap/.test(s)));
  }
});

console.log('Pyrrhic Revival weighed in hand (r4 game 62: the mulligan check\'s graveyardReady read "each creature returned this way" and recorded a gap 120 times)');
row('Pyrrhic Revival in hand', () => {
  const H = table(['Pyrrhic Revival', 'Hill Giant x2', 'Swamp x20']); const g = H.G('me');
  H.put('me:Hill Giant'); H.put('me:Hill Giant', 'graveyard'); const pr = H.put('me:Pyrrhic Revival', 'hand');
  const effs = pr.def.statics.flatMap(r => r.a.effects || []);
  require('../engine2/sim/effects').graveyardReady(g, effs, { src: pr });
  check('no gap', !H.skips().length, H.skips());
});

console.log('"When this creature enters, if it was kicked, return target card with a kicker ability from your graveyard to your hand." (r4: Murasa Sproutling, "filter: card with a kicker ability")');
row('Murasa Sproutling', () => {
  const H = table(['Murasa Sproutling', 'Burst Lightning', 'Kor Skyfisher', 'Forest x20']); const g = H.G('me');
  H.put('me:Burst Lightning', 'graveyard'); H.put('me:Kor Skyfisher', 'graveyard'); H.t.active = g; g.phase = 'main1';
  H.cast('me:Murasa Sproutling', { kicked: true });
  check('Burst Lightning (kicker) back to hand, not Kor Skyfisher', H.z('me', 'hand').includes('Burst Lightning') && H.z('me', 'graveyard').includes('Kor Skyfisher'), [H.z('me', 'hand'), H.z('me', 'graveyard'), H.log(/./, 5)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('Teferi\'s Puzzle Box\'s draw-step trigger for a player who has left the game does nothing (r4 game 88: Nekusar\'s draw damage killed the active player in the draw step)');
row("Teferi's Puzzle Box, the draw step's player gone", () => {
  const H = table(["Teferi's Puzzle Box", 'Island x30'], ['Mountain x30']); const g = H.G('me'), op = H.G('op');
  H.put("me:Teferi's Puzzle Box");
  const e0 = op.emit.bind(op); op.emit = function (ev, d) { const r = e0(ev, d); if (ev === 'draw_step' && !op.eliminated) H.t.eliminate(op, 'test'); return r; };
  H.turn('op', {}, {});
  check('the trigger did nothing, no gap', did(H.log(/./, 99), /Teferi's Puzzle Box triggers/) && !H.skips().length, H.skips());
});

console.log('"Return target creature card from your graveyard to the battlefield. You lose life equal to its mana value." with the return stopped (r4 game 165: Death under Grafdigger\'s Cage, "life amount: its mana value")');
row("Death under Grafdigger's Cage", () => {
  const H = table(['Life // Death', 'Hill Giant', 'Swamp x30'], ["Grafdigger's Cage", 'Mountain x8']); const g = H.G('me');
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Life // Death', 'hand'); puts(H, 'me', 'Swamp', 3); H.put("op:Grafdigger's Cage"); H.t.active = g; g.phase = 'main1';
  const o = g.you.hand.find(x => x.def.name === 'Life // Death'), info = g.castable(o, 'back'), l0 = g.you.life;
  if (info) { g.cast(o, info); H.settle(); }
  check('Hill Giant stays in the graveyard, 4 life lost', !!info && H.z('me', 'graveyard').includes('Hill Giant') && g.you.life === l0 - 4, [!!info, H.z('me', 'graveyard'), l0 - g.you.life, H.log(/./, 4)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('A mass grant to creatures only is no answer to removal aimed at an artifact (r6 game 25: Flawless Maneuver cast for a Vandalblast on Helm of the Host)');
row('Flawless Maneuver, aimed at an artifact', () => {
  const H = table(['Flawless Maneuver', 'Helm of the Host', 'Craw Wurm', 'Plains x30']); const g = H.G('me');
  puts(H, 'me', 'Plains', 3); const helm = H.put('me:Helm of the Host'), wurm = H.put('me:Craw Wurm'); H.put('me:Flawless Maneuver', 'hand'); H.settle();
  const P = makePilot({}), onHelm = P.chooseProtection(g, helm, 'destroy'), onWurm = P.chooseProtection(g, wurm, 'destroy');
  check('kept for the artifact, cast for the Wurm', !onHelm && !!onWurm && onWurm.obj.def.name === 'Flawless Maneuver', [onHelm && onHelm.obj.def.name, onWurm && onWurm.obj.def.name]);
});

console.log('An opponent at 0 or less life who can\'t lose the game is not attacked (r6 game 49: Haughty Djinn and Gandalf into Avacyn and Platinum Angel, their player at -57)');
row('Platinum Angel, its player at -5', () => {
  const { H, log } = turn(['Craw Wurm', 'Forest x20'], ['Platinum Angel', 'Plains x20'], (H, g) => { H.put('me:Craw Wurm').sick = false; H.put('op:Platinum Angel'); H.G('op').you.life = -5; H.G('op2').you.life = 7; }, ['Island x20']);
  check('the Wurm hits the player who can lose', H.G('op2').you.life === 1, [H.G('op2').you.life, log.filter(x => /attack|block/.test(x))]);
});

console.log('Hexproof is no answer to a sweeper that bounces (r7 game 85: Heroic Intervention cast for a Desynchronization)');
row('Heroic Intervention, a mass bounce', () => {
  const H = table(['Heroic Intervention', 'Craw Wurm', 'Hill Giant', 'Forest x30']); const g = H.G('me');
  puts(H, 'me', 'Forest', 2); H.put('me:Craw Wurm'); H.put('me:Hill Giant'); H.put('me:Heroic Intervention', 'hand'); H.settle();
  const P = makePilot({}), bounce = P.chooseProtection(g, null, 'bounce'), wipe = P.chooseProtection(g, null, 'destroy');
  check('kept for the bounce, cast for a destroy-all', !bounce && !!wipe && wipe.obj.def.name === 'Heroic Intervention', [bounce && bounce.obj.def.name, wipe && wipe.obj.def.name]);
});

console.log('A mana ability whose cost exiles from the graveyard is not activated first for a spell paid with delve (r7 game 15: Sunken Palace\'s copy for a delved Profane Transfusion, "delve: fewer cards in the graveyard than chosen")');
row('Sunken Palace and Treasure Cruise', () => {
  const H = table(['Treasure Cruise', 'Sunken Palace', 'Island x40']); const g = H.G('me');
  puts(H, 'me', 'Island', 3); const sp = H.put('me:Sunken Palace'); sp.tapped = false; for (let i = 0; i < 8; i++) g.move(g.you.library[0], 'graveyard');
  H.put('me:Treasure Cruise', 'hand'); H.t.active = g; g.phase = 'main1';
  H.cast('me:Treasure Cruise'); H.settle();
  check('cast, delve paid in full, no gap', H.z('me', 'graveyard').includes('Treasure Cruise') && !H.skips().length, [H.skips(), H.log(/Sunken|delve|cast|exile/i, 6)]);
});

console.log('A spell whose return finds nothing does nothing in the steps about what it returned (r8 game 292: Corpse Dance with only lands in the graveyard)');
row('Corpse Dance, no creature card', () => {
  const none = turn(['Corpse Dance', 'Hill Giant', 'Swamp x20'], ['Mountain x20'], (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('me:Corpse Dance', 'hand'); });
  const one = turn(['Corpse Dance', 'Hill Giant', 'Swamp x20'], ['Mountain x20'], (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('me:Corpse Dance', 'hand'); H.put('me:Hill Giant', 'graveyard'); });
  check('kept with none, cast with Hill Giant there', !did(none.log, /cast Corpse Dance/) && did(one.log, /cast Corpse Dance/), [none.log.filter(x => /cast/.test(x)), one.log.filter(x => /cast/.test(x))]);
});
row('Shallow Grave, no creature card ("top creature card of your graveyard", no article: r10 game 9)', () => {
  const none = turn(['Shallow Grave', 'Hill Giant', 'Swamp x20'], ['Mountain x20'], (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('me:Shallow Grave', 'hand'); g.move(g.you.library.find(o => o.def.name === 'Swamp'), 'graveyard'); });
  check('kept with none', !did(none.log, /cast Shallow Grave/), none.log.filter(x => /cast/.test(x)));
});

console.log('An untap-all spell counts what its mana permanents make after their own mana costs (r8 game 316: Dramatic Reversal cast for 2 to untap one Izzet Signet)');
row('Dramatic Reversal and Izzet Signet', () => {
  const sig = turn(['Dramatic Reversal', 'Izzet Signet', 'Island x20'], ['Mountain x20'], (H, g) => { puts(H, 'me', 'Island', 3); const s = H.put('me:Izzet Signet'); s.tapped = true; H.put('me:Dramatic Reversal', 'hand'); });
  check('kept for one tapped Signet', !did(sig.log, /cast Dramatic Reversal/), sig.log.filter(x => /cast|untap/.test(x)));
});

console.log('"Whenever a creature dies, if an Aura you controlled was attached to it, …" for a creature that has moved on since (r9 game 70: Dawn Evangel, the dead creature returned to hand by an earlier trigger; here a commander gone to the command zone)');
row('Dawn Evangel, the creature moved on', () => {
  const H = table(['Dawn Evangel', 'Pacifism', 'Grizzly Bears x2', 'Hill Giant', 'Memnite', 'Plains x20']); const g = H.G('me');
  H.put('me:Dawn Evangel'); const b = H.put('me:Grizzly Bears'); H.put('me:Hill Giant'); H.put('me:Pacifism', 'battlefield', { attachTo: b }); H.put('me:Memnite', 'graveyard'); H.settle();
  require('../engine2/sim/effects').run(g, [{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], all: true } }, text: 'Destroy all creatures.' }], { src: g.bf[0] }); H.settle();
  check('Memnite back to hand, no gap', H.z('me', 'hand').includes('Memnite') && !H.skips().length, [H.z('me', 'hand'), H.skips(), b.zone]);
});

console.log('"{1}{R}: Creatures you control gain haste until end of turn." is not activated with every creature already hasty (r9 game 176: Goro-Goro and Satoru activated twice in a row)');
row('Goro-Goro and Satoru, all hasty', () => {
  const { log } = turn(['Goro-Goro and Satoru', 'Hill Giant', 'Mountain x20'], ['Plains x20'], (H, g) => { puts(H, 'me', 'Mountain', 6); const gs = H.put('me:Goro-Goro and Satoru'); gs.sick = false; const hg = H.put('me:Hill Giant'); hg.sick = true; });
  const n = log.filter(x => /activate Goro-Goro and Satoru: \{1\}\{R\}/.test(x)).length;
  check('activated once at most', n <= 1, log.filter(x => /activate|haste/.test(x)));
});

console.log('"If X is 5 or more, it enters with an additional X +1/+1 counters" for a creature put onto the battlefield, not cast: X is 0 (r10 game 94: Apocalypse Hydra by The First Tyrannic War)');
row('Apocalypse Hydra, put and cast', () => {
  const H = table(['The First Tyrannic War', 'Apocalypse Hydra', 'Mountain x20']); const g = H.G('me'); H.t.active = g; g.phase = 'main1';
  puts(H, 'me', 'Mountain', 6); H.put('me:Apocalypse Hydra', 'hand'); H.put('me:The First Tyrannic War'); H.settle();
  const h = g.bf.find(o => o.def.name === 'Apocalypse Hydra');
  check('put: one counter for each land, no gap', !!h && (h.counters || {})['+1/+1'] === 6 && !H.skips().length, [h && h.counters, H.skips()]);
  const H2 = table(['Apocalypse Hydra', 'Mountain x20']); const g2 = H2.G('me'); H2.t.active = g2; g2.phase = 'main1';
  H2.put('me:Apocalypse Hydra', 'hand'); H2.cast('me:Apocalypse Hydra', { x: 5 }); H2.settle();
  const h2 = g2.bf.find(o => o.def.name === 'Apocalypse Hydra');
  check('cast for X=5: ten counters', !!h2 && (h2.counters || {})['+1/+1'] === 10, [h2 && h2.counters, H2.skips()]);
});

console.log('A spare protection spell at the end of the turn before ours is not one that does nothing now (r11 game 3: Inspiring Call, "Draw a card for each creature you control with a +1/+1 counter on it", with none)');
row('Inspiring Call, spare at end of turn', () => {
  const pick = ctr => { const H = table(['Inspiring Call', 'Hill Giant', 'Forest x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Forest', 3); const h = H.put('me:Hill Giant'); if (ctr) h.counters = { '+1/+1': 1 }; H.put('me:Inspiring Call', 'hand');
    for (let i = 0; i < 7; i++) g.move(g.you.library.find(o => o.def.name === 'Forest'), 'hand');
    H.t.active = H.G('op'); const r = makePilot({}).instantAction(g, { kind: 'end', active: H.G('op'), next: true }); return r && r.obj && r.obj.def.name; };
  const none = pick(false), one = pick(true);
  check('kept with no counter, cast with one', !none && one === 'Inspiring Call', [none, one]);
});

console.log('"Target opponent sacrifices a creature with the greatest power …" is aimed at an opponent who has a creature (r11 game 59: Consumed by Greed at the one opponent with none)');
row('Consumed by Greed, one opponent creatureless', () => {
  for (const seat of ['op', 'op2']) {
    const H = table(['Consumed by Greed', 'Swamp x20'], ['Hill Giant', 'Mountain x20'], ['Hill Giant', 'Forest x20']); const g = H.G('me');
    const hg = H.put(seat + ':Hill Giant'); H.t.active = g; g.phase = 'main1';
    H.cast('me:Consumed by Greed'); H.settle();
    check('the creature of ' + seat + ' is sacrificed', hg.zone !== 'battlefield' && !H.skips().length, [hg.zone, H.log(/sacrific|target|Consumed/i, 5), H.skips()]);
  }
});

console.log('A cast trigger on what a spell targets is no payoff for a spell with no target (r12 game 13: Zada, Hedron Grinder beside Mana Geyser and Battle Hymn, nothing to spend the mana on)');
row('Zada and Battle Hymn', () => {
  const { log } = turn(['Battle Hymn', 'Zada, Hedron Grinder', 'Hill Giant', 'Mountain x20'], ['Plains x20'], (H, g) => { puts(H, 'me', 'Mountain', 3); H.put('me:Zada, Hedron Grinder').sick = false; H.put('me:Hill Giant').sick = false; H.put('me:Battle Hymn', 'hand'); });
  check('Battle Hymn kept, nothing to buy', !did(log, /cast Battle Hymn/), log.filter(x => /cast/.test(x)));
});

console.log('A card one player cast from another player\'s library can be taken (r12 game 129: Dragonlord Silumgar on the Palladium Myr Gonti cast from Jhoira\'s library)');
row('Dragonlord Silumgar takes a card cast from another library', () => {
  const H = table(['Dragonlord Silumgar', 'Swamp x20'], ['Palladium Myr', 'Mountain x20'], ['Forest x20']); const g = H.G('me');
  const myr = H.put('op:Palladium Myr'); const real = H.put('op2:Forest', 'library'); myr.stolen = { from: H.G('op2'), card: real, held: false };
  H.t.active = g; g.phase = 'main1'; H.put('me:Dragonlord Silumgar', 'hand'); H.cast('me:Dragonlord Silumgar'); H.settle();
  check('the Myr is under me', g.bf.some(o => o.def.name === 'Palladium Myr') && !H.G('op').bf.some(o => o.def.name === 'Palladium Myr'), [H.log(/control|Silumgar|target/i, 6), H.skips()]);
});

console.log('A goaded creature attacks where nothing blocks it, not into a blocker that kills it for free (r13 game 25: Laboratory Maniac into Sharuum the Hegemon past an open player)');
row('Goaded Laboratory Maniac', () => {
  const H = table(['Laboratory Maniac', 'Island x20'], ['Sharuum the Hegemon', 'Island x20'], ['Island x20']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  H.t.active = g; const m = H.put('me:Laboratory Maniac'); m.sick = false; H.put('op:Sharuum the Hegemon').sick = false; H.G('op').you.life = 30;
  const goader = { name: 'gone' }; m.goad = { by: goader }; g.attackPlan = new Map([[m, { game: goader, life: 40 }]]);
  g.forceGoaded([m]); const p = g.attackPlan.get(m);
  check('it attacks the open player', !!p && p.game === H.G('op2'), [p && (p.game.name || p.game)]);
});

console.log('Deathtouch kills no indestructible blocker: a small deathtouch creature does not attack into one (r14 game 108: Grave Titan into Darksteel Colossus)');
row('Typhoid Rats and Darksteel Colossus', () => {
  const { log } = turn(['Typhoid Rats', 'Swamp x20'], ['Darksteel Colossus', 'Plains x20'], (H, g) => { H.put('me:Typhoid Rats').sick = false; H.put('op:Darksteel Colossus').sick = false; H.put('op2:Darksteel Colossus').sick = false; }, ['Darksteel Colossus', 'Plains x20']);
  check('the Rats stay home', !did(log, /attack with Typhoid Rats/), log.filter(x => /attack|block/.test(x)));
});

console.log('Under "each opponent who cast a spell this turn can\'t attack with creatures", a worthwhile attack goes before any spell (r14 game 50: Angelic Arbiter, three players locked out of combat for eight turns)');
row('Angelic Arbiter: attack first', () => {
  const { log } = turn(['Hill Giant', 'Grizzly Bears', 'Forest x20'], ['Angelic Arbiter', 'Plains x20'], (H, g) => { puts(H, 'me', 'Forest', 3); H.put('me:Hill Giant').sick = false; H.put('me:Grizzly Bears', 'hand'); H.put('op:Angelic Arbiter'); }, ['Plains x20']);
  check('Hill Giant attacks', did(log, /attack with Hill Giant/), log.filter(x => /cast|attack/.test(x)));
});

console.log('A damage sweeper kills no indestructible creature: one that would hit only those is kept (r13 game 40: Blasphemous Act into Lyra Dawnbringer and Avacyn, Angel of Hope)');
row('Blasphemous Act and Darksteel Colossus', () => {
  const { log } = turn(['Blasphemous Act', 'Mountain x20'], ['Darksteel Colossus', 'Plains x20'], (H, g) => { puts(H, 'me', 'Mountain', 9); H.put('op:Darksteel Colossus'); H.put('op2:Darksteel Colossus'); H.put('me:Blasphemous Act', 'hand'); }, ['Darksteel Colossus', 'Plains x20']);
  check('Blasphemous Act kept', !did(log, /cast Blasphemous Act/), log.filter(x => /cast/.test(x)));
});

console.log('"Destroy target artifact if its mana value is 2 or less" (kicked: 5 or less) is not aimed at a bigger artifact unkicked (r14 game 42: Overload cast for {R} at a Staff of Domination)');
row('Overload and Staff of Domination', () => {
  const pick = n => { const H = table(['Overload', 'Mountain x20'], ['Staff of Domination', 'Plains x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    puts(H, 'me', 'Mountain', n); H.put('op:Staff of Domination'); H.put('me:Overload', 'hand');
    H.t.active = H.G('op'); const r = real.instantAction(g, { kind: 'end', active: H.G('op'), next: true }); return r ? (r.info.kicks ? 'kicked' : 'plain') : null; };
  const one = pick(1), three = pick(3);
  check('kept with one Mountain, kicked with three', one === null && three === 'kicked', [one, three]);
});

console.log('An exile its next step returns ("then return it to the battlefield") is no removal at the end of a turn (r14 game 72: Flicker of Fate on an opponent\'s Pharika, God of Affliction)');
row('Flicker of Fate at end of turn', () => {
  const pick = () => { const H = table(['Flicker of Fate', 'Plains x20'], ['Serra Angel', 'Plains x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    puts(H, 'me', 'Plains', 2); H.put('op:Serra Angel'); H.put('me:Flicker of Fate', 'hand');
    H.t.active = H.G('op'); const r = real.instantAction(g, { kind: 'end', active: H.G('op'), next: true }); return r && r.obj && r.obj.def.name; };
  const card = pick(false);
  check('kept: the Angel comes right back', !card, [card]);
});

console.log('"Choose a Dwarf you control. Attach any number of Equipment you control to it." with no Dwarf, Equipment or Vehicle does nothing (r15 game 74: Armed and Armored on turn 2)');
row('Armed and Armored with nothing', () => {
  const { log } = turn(['Armed and Armored', 'Plains x20'], ['Plains x20'], (H, g) => { puts(H, 'me', 'Plains', 2); H.put('me:Armed and Armored', 'hand'); });
  check('kept', !did(log, /cast Armed and Armored/), log.filter(x => /cast/.test(x)));
});

console.log('"Untap target creature. Until end of turn, it gains reach, hexproof, and …": one target, and "it" is that creature (r15 game 7: Legolas\'s Quick Reflexes gave Ghalta the grants and untapped Llanowar Elves)');
row("Legolas's Quick Reflexes", () => {
  const H = table(["Legolas's Quick Reflexes", 'Llanowar Elves', 'Hill Giant', 'Forest x20']); const g = H.G('me'); H.t.active = g; g.phase = 'main1';
  puts(H, 'me', 'Forest', 1); const el = H.put('me:Llanowar Elves'); el.tapped = true; const hg = H.put('me:Hill Giant');
  H.put("me:Legolas's Quick Reflexes", 'hand'); H.cast("me:Legolas's Quick Reflexes", { target: el }); H.settle();
  check('the Elves untapped with reach and hexproof and the trigger; the Giant nothing', !el.tapped && g.hasKw(el, 'reach') && g.hasKw(el, 'hexproof') && (el.gained || []).length === 1 && !g.hasKw(hg, 'reach') && !(hg.gained || []).length, H.log(/target|gains|untap/i, 8));
});

console.log('"{T}: Add {W} or {U}" makes one mana: Dramatic Reversal is not cast for 2 to untap one Talisman (a37 game 9: Talisman of Progress)');
row('Dramatic Reversal and one Talisman', () => {
  const { log } = turn(['Dramatic Reversal', 'Talisman of Progress', 'Island x20'], ['Plains x20'], (H, g) => { puts(H, 'me', 'Island', 2); H.put('me:Talisman of Progress').tapped = true; H.put('me:Dramatic Reversal', 'hand'); });
  check('kept', !did(log, /cast Dramatic Reversal/), log.filter(x => /cast|untap/.test(x)));
});

console.log('A token copy of a permanent with {X} in its cost was not cast: "Then draw half X cards, rounded down" draws none and is no gap (a38 game 20: Venser, Fervent Forger\'s copies of Wan Shi Tong, Librarian)');
row('Venser copies Wan Shi Tong', () => {
  const H = table(['Venser, Fervent Forger', 'Island x30'], ['Wan Shi Tong, Librarian', 'Island x30']); const g = H.G('me'), o = H.G('op');
  H.t.active = o; o.phase = 'main1'; H.put('op:Wan Shi Tong, Librarian', 'hand'); const h0 = o.you.hand.length; H.cast('op:Wan Shi Tong, Librarian', { x: 2 }); H.settle();
  check('cast for X=2: one card', o.you.hand.length - h0 === 0, [o.you.hand.length - h0]);
  H.t.active = g; g.phase = 'main1'; H.put('me:Venser, Fervent Forger', 'hand'); const m0 = g.you.hand.length; H.cast('me:Venser, Fervent Forger', { mode: 1 }); H.settle();
  check('the copies draw nothing, no gap', g.you.hand.length - m0 === -1 && !H.skips().length, [g.you.hand.length - m0, H.skips()]);
});

console.log('"Copy target instant or sorcery spell you control" / "Copy target creature spell you control" with no such spell on the stack: not castable (a38 game 26: Choreographed Sparks cast on its own)');
row('Choreographed Sparks needs a spell', () => {
  const H = table(['Choreographed Sparks', 'Lightning Bolt', 'Mountain x20']); const g = H.G('me'); H.t.active = g; g.phase = 'main1';
  puts(H, 'me', 'Mountain', 3); const sp = H.put('me:Choreographed Sparks', 'hand'); const b = H.put('me:Lightning Bolt', 'hand');
  const empty = !!g.castable(sp); b.zone = 'stack'; H.t.stack.push({ kind: 'spell', g, obj: b }); const withBolt = !!g.castable(sp);
  check('not with an empty stack, yes with my Bolt on it', !empty && withBolt, [empty, withBolt]);
});

console.log('A mode that only damages a player is not chosen when every opponent prevents all damage dealt to them (a39 game 7: Boros Charm\'s 4 damage at a Glacial Chasm player)');
row('Boros Charm and Glacial Chasm', () => {
  const H = table(['Boros Charm', 'Mountain x20'], ['Glacial Chasm', 'Plains x20'], ['Glacial Chasm', 'Plains x20']); const g = H.G('me'); H.t.active = g; g.phase = 'main1';
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  puts(H, 'me', 'Mountain', 2); puts(H, 'op', 'Plains', 2); puts(H, 'op2', 'Plains', 2); H.put('op:Glacial Chasm'); H.put('op2:Glacial Chasm');
  H.put('me:Boros Charm', 'hand'); H.cast('me:Boros Charm'); H.settle();
  check('not the damage mode', !H.log(/choosing mode 1 of 3|is prevented/, 6).length, H.log(/mode|prevent/i, 4));
});

console.log('"Whenever you cast a creature spell this turn, draw a card" goes before the creature, and waits when none fits after it (a40 game 4: Glimpse of Nature cast last)');
row('Glimpse of Nature first', () => {
  const run = n => turn(['Glimpse of Nature', 'Llanowar Elves', 'Forest x20'], ['Plains x20'], (H, g) => { puts(H, 'me', 'Forest', n); H.put('me:Glimpse of Nature', 'hand'); H.put('me:Llanowar Elves', 'hand'); }).log.filter(x => /^\[1\] cast /.test(x));
  const one = run(0), two = run(1);
  check('one mana: Elves, Glimpse kept; two: Glimpse then Elves', one.length === 1 && /Llanowar/.test(one[0]) && two.length === 2 && /Glimpse/.test(two[0]) && /Llanowar/.test(two[1]), [one, two]);
});

console.log('Two triggers that each exile a target card from a graveyard aim at two different cards when there are two (a37 game 37: four Uchuulon triggers at one Bane of Progress, three fizzled)');
row('Two Uchuulons, two cards', () => {
  const { H, log } = turn(['Uchuulon x2', 'Island x20'], ['Hill Giant', 'Serra Angel', 'Plains x20'], (H, g) => { H.put('me:Uchuulon').sick = true; H.put('me:Uchuulon').sick = true; H.put('op:Hill Giant', 'graveyard'); H.put('op:Serra Angel', 'graveyard'); });
  check('both exiled, nothing fizzles', !H.G('op').you.graveyard.length && !did(log, /fizzles/), log.filter(x => /target|exile|fizzle/.test(x)));
});

console.log('"If target creature has toughness 5 or greater, it gets +4/-4 … Otherwise, it gets +4/-X …" is a combat trick: not cast in a main phase on a wall (a44 game 11: Blood Lust on its own Wall of Wood, turn 2)');
row('Blood Lust', () => {
  const run = mine => turn(['Blood Lust', mine, 'Mountain x20'], null, (H, g) => { puts(H, 'me', 'Mountain', 2); H.put('me:' + mine); g.move(g.you.library.find(o => o.def.name === 'Blood Lust'), 'hand'); }).log;
  const wall = run('Wall of Wood'), bears = run('Grizzly Bears'), at = bears.findIndex(x => /attack with/.test(x)), cast = bears.findIndex(x => /cast Blood Lust/.test(x));
  check('kept with only a wall; cast on the attacking Bears in combat', !did(wall, /cast Blood Lust/) && at >= 0 && cast > at, [wall, bears]);
});

console.log('Storm copies of a damage spell pass over a player the copies already on the stack will kill (a45 game 11: 25 Grapeshot copies at one opponent on 8 life, 17 fizzled)');
row('Grapeshot storm, 3 life and 10 life', () => {
  const H = table(['Grapeshot', 'Ornithopter x5', 'Mountain x20']);
  puts(H, 'me', 'Mountain', 3); for (let i = 0; i < 5; i++) H.cast('me:Ornithopter');
  H.G('op').you.life = 3; H.G('op2').you.life = 10;
  H.cast('me:Grapeshot');
  check('three at the 3-life player, three at the other, none fizzles', H.G('op').you.life === 0 && H.G('op2').you.life === 7 && !H.log(/fizzles/, 40).length, [H.G('op').you.life, H.G('op2').you.life]);
});

console.log('"Target player reveals a card at random from their hand. ~ deals damage to that player equal to that card\'s mana value." aims at an opponent (a45 game 11: 14 Ignite Memories copies at their own caster, empty hand)');
row('Ignite Memories', () => {
  const H = table(['Ignite Memories', 'Mountain x20'], ['Craw Wurm x3', 'Plains x20'], ['Craw Wurm x3', 'Plains x20']);
  puts(H, 'me', 'Mountain', 5);
  for (const s of ['op', 'op2']) { const h = H.G(s); h.you.hand.slice().forEach(o => h.move(o, 'library')); h.move(h.you.library.find(o => o.def.name === 'Craw Wurm'), 'hand'); }
  H.cast('me:Ignite Memories');
  check('an opponent takes 6 (Craw Wurm), the caster none', H.G('me').you.life === 40 && H.G('op').you.life + H.G('op2').you.life === 74, [H.G('me').you.life, H.G('op').you.life, H.G('op2').you.life]);
});

console.log('"you may collect evidence X. When you do, this creature deals X damage to each creature and planeswalker that player controls" (a48 game: Incinerator of the Guilty, gap "damage amount: x")');
row('Incinerator of the Guilty', () => {
  const opB = ['Hill Giant', 'Serra Angel', 'Plains x20'];
  const { H, log } = turn(['Incinerator of the Guilty', 'Craw Wurm x3', 'Mountain x20'], opB, (H, g) => {
    H.put('me:Incinerator of the Guilty'); for (let i = 0; i < 2; i++) g.move(g.you.library.find(o => o.def.name === 'Craw Wurm'), 'graveyard');
    for (const s of ['op', 'op2']) { H.put(s + ':Hill Giant'); H.put(s + ':Serra Angel'); }
  }, opB);
  const hit = H.G('op').you.life < 40 ? 'op' : 'op2', other = hit === 'op' ? 'op2' : 'op';
  check('X = 4: one Craw Wurm exiled, both creatures of the player it hit die, the other player\'s stay', did(log, /collects evidence 4/) && !H.bf(hit).length && H.bf(other).length === 2 && H.G('me').you.graveyard.length === 1, [H.bf(hit), H.bf(other), log.filter(x => /evidence|damage/.test(x))]);
});

console.log('"exile a permanent card from your graveyard at random, then create a tapped token that\'s a copy of that card. If the exiled card is a land card, repeat this process." ends when the graveyard is empty (r18 game 82: Sin, Spira\'s Punishment copied its last land until the stack overflowed)');
row("Sin, Spira's Punishment", () => {
  const H = table(["Sin, Spira's Punishment", 'Forest x3', 'Swamp x20']);
  const g = H.G('me'); puts(H, 'me', 'Swamp', 9);
  for (let i = 0; i < 3; i++) g.move(g.you.library.find(o => o.def.name === 'Forest'), 'graveyard');
  H.cast("me:Sin, Spira's Punishment");
  const toks = g.bf.filter(o => o.isToken).map(o => o.def.name);
  check('three Forest tokens, the three Forests exiled', toks.length === 3 && toks.every(n => n === 'Forest') && g.you.exile.length === 3 && !g.you.graveyard.length, [toks, g.you.exile.length]);
});

console.log('"… create a tapped token that\'s a copy of that card" with nothing exiled copies nothing, not the token that entered (r19 game 41: a Sin token the legend rule put away copied itself without end)');
row("Sin token and the legend rule", () => {
  const H = table(["Sin, Spira's Punishment", 'Swamp x20']);
  const g = H.G('me'); puts(H, 'me', 'Swamp', 9);
  H.put("me:Sin, Spira's Punishment");
  let n0 = 0; const t0 = g.note; g.note = function (t) { if (++n0 > 300) throw new Error('loop: ' + t); return t0.call(this, t); };
  const sin = g.bf.find(o => o.def.name === "Sin, Spira's Punishment");
  let err = null; try { g.createToken(sin.def, {}); H.put('me:Swamp'); } catch (e) { err = e.message.slice(0, 80); }
  check('no loop: one Sin left, nothing copied', !err && g.bf.filter(o => /Sin/.test(o.def.name)).length === 1, [err]);
});

console.log('A token\'s "Whenever this token blocks, it gets +2/+2 until end of turn." (a53 game 29: Greensleeves, Maro-Sorcerer\'s Giant Badger, gap "token ability")');
row('Giant Badger token', () => {
  const H = table(['Hill Giant', 'Mountain x20']);
  H.put('me:Hill Giant').sick = false;
  const C = require('../engine2/sim/cards');
  H.G('op').createToken(C.tokenDef({ name: 'Giant Badger', types: 'Creature — Badger', pt: '2/2', colors: ['G'], abilities_text: 'Whenever this token blocks, it gets +2/+2 until end of turn.' }));
  H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Giant Badger': 'me:Hill Giant' } } });
  check('the 4/4 Badger kills the Hill Giant and lives', !H.bf('me').includes('Hill Giant') && H.bf('op').includes('Giant Badger'), [H.bf('me'), H.bf('op')]);
});

console.log('"Whenever one or more creature cards are put into your graveyard from anywhere, put that many +1/+1 counters on this creature." (r20: Voracious Brood, gap "counter amount: that many")');
row('Voracious Brood', () => {
  const H = table(['Voracious Brood', 'Hill Giant x3', 'Forest x20']);
  const g = H.G('me'); const b = H.put('me:Voracious Brood');
  const top = g.you.library.filter(o => o.def.name === 'Hill Giant').slice(0, 2).concat(g.you.library.find(o => o.def.name === 'Forest'));
  for (const c of top.reverse()) { g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); }
  g.mill(3); H.put('me:Forest');
  check('two Hill Giants and a Forest milled: two counters', ((b.counters || {})['+1/+1'] || 0) === 2, [b.counters, g.you.graveyard.map(o => o.def.name)]);
});

console.log('"Untap all creatures you control" for {G} beside one mana Elf is break-even, a card for nothing (a58 game 2: Vitalize, Mobilize and Legolas\'s Quick Reflexes on one Llanowar Elves, turn 2)');
row('Mobilize beside one Elf', () => {
  const { log } = turn(['Mobilize', 'Llanowar Elves', 'Forest x8'], null, (H, g) => { puts(H, 'me', 'Forest', 1); H.put('me:Llanowar Elves').sick = false; g.move(g.you.library.find(o => o.def.name === 'Mobilize'), 'hand'); });
  check('kept', !did(log, /cast Mobilize/), log.filter(x => /cast/.test(x)));
});

console.log('"Exile target creature or enchantment, then return it to the battlefield under its owner\'s control" is not cast at an opponent\'s ordinary creature, which comes straight back; it is at a token (a61 game 23: Flicker of Fate on an opponent\'s Niv-Mizzet)');
row('Flicker of Fate, main phase', () => {
  const run = tok => turn(['Flicker of Fate', 'Plains x20'], ['Serra Angel', 'Plains x20'], (H, g) => { puts(H, 'me', 'Plains', 3); const a = H.put('op:Serra Angel'); if (tok) H.G('op').createToken(a.def); g.move(g.you.library.find(o => o.def.name === 'Flicker of Fate'), 'hand'); }).log;
  const plain = run(false), tok = run(true);
  check('kept against the Angel; cast at the token copy', !did(plain, /cast Flicker of Fate/) && did(tok, /cast Flicker of Fate/), [plain.filter(x => /cast|target/.test(x)), tok.filter(x => /cast|target/.test(x))]);
});

console.log('"Whenever you draw a card, target opponent loses 1 life and you gain 1 life" triggers of one big draw pass over a player the earlier ones already kill (a62: 28 Queza triggers at one opponent on 2 life fizzled)');
row('Queza, Augur of Agonies, five draws', () => {
  const H = table(['Queza, Augur of Agonies', 'Island x30']);
  const g = H.G('me'); H.put('me:Queza, Augur of Agonies');
  H.G('op').you.life = 2; H.G('op2').you.life = 10;
  for (let i = 0; i < 5; i++) g.draw(1);
  H.put('me:Island');
  check('two at the 2-life player, three at the other, none fizzles', H.G('op').you.life === 0 && H.G('op2').you.life === 7 && !H.log(/fizzle/, 40).length, [H.G('op').you.life, H.G('op2').you.life]);
});

console.log('A blink spell takes the creature whose enters-trigger it re-uses, and is held when no creature it can take has one (a68 game 26: Ephemerate on Entity Tracker)');
row('Ephemerate targets', () => {
  const go = extra => turn(['Ephemerate', 'Entity Tracker', 'Plains x20', extra], null, (H, g) => { puts(H, 'me', 'Plains', 5); H.put('me:Entity Tracker'); H.put('me:' + extra); g.move(g.you.library.find(o => o.def.name === 'Ephemerate'), 'hand'); }).log;
  const a = go('Hei Bai, Forest Guardian');
  check('Hei Bai, Forest Guardian (an enters-trigger) is the one blinked, not Entity Tracker', did(a, /targeting Hei Bai/) && !did(a, /targeting Entity Tracker/), a.filter(s => /Ephemerate|target/.test(s)));
  const b = go('Omen of the Sea');
  check('only an enchantment has an enters-trigger: Ephemerate (creatures only) is not cast', !did(b, /cast Ephemerate/), b.filter(s => /Ephemerate|target/.test(s)));
});

console.log('An opening "The Ring tempts you." the card data drops is put back (a69 game 19: Ringsight)');
row('Ringsight', () => {
  const H = table(['Ringsight', 'Saruman of Many Colors', 'Hei Bai, Forest Guardian', 'Omen of the Sea', 'Island x20']); const g = H.G('me'); puts(H, 'me', 'Island', 3); H.put('me:Saruman of Many Colors');
  const n0 = H.log(/./, 99999).length; H.cast('me:Ringsight'); const log = H.log(/./, 99999).slice(n0);
  check('the Ring tempts you: Saruman of Many Colors is the Ring-bearer', did(log, /the Ring tempts you \(level 1\): Saruman of Many Colors is your Ring-bearer/), log);
  check('the search finds the blue card (Omen of the Sea), not the green one', g.you.hand.map(o => o.def.name).join() === 'Omen of the Sea', g.you.hand.map(o => o.def.name));
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A draw of "the number of cards that were put into target player\'s graveyard from their library this turn" is worth nothing while none were (a69 game 17: Cruel Calculations on turn two)');
row('Cruel Calculations held', () => {
  const { log } = turn(['Cruel Calculations', 'Island x20'], null, (H, g) => { puts(H, 'me', 'Island', 4); g.move(g.you.library.find(o => o.def.name === 'Cruel Calculations'), 'hand'); });
  check('nothing milled this turn: not cast', !did(log, /cast Cruel Calculations/), log);
  const H = table(['Cruel Calculations', 'Glimpse the Unthinkable', 'Island x30'], ['Plains x30'], ['Forest x30']); const g = H.G('me'); g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Island', 6); H.put('me:Glimpse the Unthinkable', 'hand'); H.put('me:Cruel Calculations', 'hand');
  const effs = g.you.hand.find(o => o.def.name === 'Cruel Calculations').def.statics[0].a.effects, v0 = ER.estimate(g, effs, {});
  H.cast('me:Glimpse the Unthinkable'); const v1 = ER.estimate(g, effs, {});
  check('worth nothing before the mill, something after it', v0 <= 0 && v1 > 0, [v0, v1]);
});

console.log('"its controller may pay 1 life. If they do, they draw a card": the creature\'s controller pays and draws (a70 game 9: Gix, Yawgmoth Praetor)');
row('Gix, Yawgmoth Praetor', () => {
  const H = table(['Gix, Yawgmoth Praetor', 'Hill Giant', 'Swamp x30'], ['Hill Giant', 'Plains x30'], ['Forest x30']); H.put('me:Gix, Yawgmoth Praetor'); H.put('op:Hill Giant');
  const L = () => ['me', 'op', 'op2'].map(s => [H.G(s).you.life, H.G(s).you.library.length]); const a = L();
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] }); const b = L();
  check("an opponent's Hill Giant hits the other opponent: its controller pays 1 life and draws (one card for its turn, one for Gix)", b[0][0] === a[0][0] && b[0][1] === a[0][1] && b[1][0] === a[1][0] - 1 && b[1][1] === a[1][1] - 2 && b[2][1] === a[2][1], [a, b]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A blink mode is taken only for a creature with an enters-trigger to re-use (house mix65 game 41: Test of Priorities on a commander with none)');
row('Test of Priorities modes', () => {
  const go = c => turn(['Test of Priorities', c, 'Island x20'], null, (H, g) => { puts(H, 'me', 'Island', 4); H.put('me:' + c); g.move(g.you.library.find(o => o.def.name === 'Test of Priorities'), 'hand'); }).log;
  const a = go('Hill Giant');
  check('Hill Giant (no enters-trigger): "Surveil 2, then draw a card"', did(a, /choosing mode 1 of 2/) && !did(a, /exile Hill Giant/), a.filter(s => /Test|mode|exile|surveil/i.test(s)));
  const b = go('Hei Bai, Forest Guardian');
  check('Hei Bai, Forest Guardian (an enters-trigger): the blink', did(b, /exile Hei Bai/), b.filter(s => /Test|mode|exile|surveil/i.test(s)));
});

console.log('"If it\'s a combat phase, you may end the combat phase" does nothing in a main phase (a71 game 37: Merciful Mandate cast with no creature)');
row('Merciful Mandate held', () => {
  const { log } = turn(['Merciful Mandate', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Plains', 2); g.move(g.you.library.find(o => o.def.name === 'Merciful Mandate'), 'hand'); });
  check('no creature to untap, no combat: not cast', !did(log, /cast Merciful Mandate/), log);
});

console.log('"~ enters tapped with five slumber counters on it" puts the counters on too (a74 game 6: Arixmethes, Slumbering Isle came in a 12/12 creature)');
row('Arixmethes, Slumbering Isle', () => {
  const H = table(['Arixmethes, Slumbering Isle', 'Hill Giant', 'Forest x20']); const g = H.G('me'); puts(H, 'me', 'Forest', 9); H.put('me:Arixmethes, Slumbering Isle', 'hand'); H.cast('me:Arixmethes, Slumbering Isle');
  const a = g.bf.find(o => o.def.name === 'Arixmethes, Slumbering Isle');
  check('it enters tapped, with five slumber counters, a land and not a creature', a && a.tapped && (a.counters || {}).slumber === 5 && g.isLandObj(a) && !g.isCreature(a), a && [a.tapped, a.counters, g.isCreature(a)]);
  H.put('me:Hill Giant', 'hand'); H.cast('me:Hill Giant');
  check('a spell cast: one slumber counter comes off', (a.counters || {}).slumber === 4 && H.skips().length === 0, [a.counters, H.skips()]);
});

console.log('"You and target spell\'s controller bid life" needs a spell on the stack to be cast (a76 game 9: Mages\' Contest cast in a main phase)');
row("Mages' Contest", () => {
  const { log } = turn(["Mages' Contest", 'Mountain x20'], null, (H, g) => { puts(H, 'me', 'Mountain', 4); g.move(g.you.library.find(o => o.def.name === "Mages' Contest"), 'hand'); });
  check('no spell on the stack: not cast', !did(log, /cast Mages' Contest/), log);
});

console.log('"Choose target creature card in your graveyard": an opponent\'s graveyard does not count (a78 game 28: Too Evil to Stay Dead cast with none of its own)');
row('Too Evil to Stay Dead', () => {
  const go = mine => turn(['Too Evil to Stay Dead', 'Savannah Lions', 'Swamp x20'], ['Hill Giant', 'Plains x20'], (H, g) => { puts(H, 'me', 'Swamp', 4); H.put('op:Hill Giant', 'graveyard'); if (mine) H.put('me:Savannah Lions', 'graveyard'); g.move(g.you.library.find(o => o.def.name === 'Too Evil to Stay Dead'), 'hand'); });
  const a = go(false);
  check("only an opponent's graveyard holds a creature card: not cast", !did(a.log, /cast Too Evil to Stay Dead/), a.log);
  const b = go(true);
  check('a creature card in its own graveyard: cast, and it returns', did(b.log, /cast Too Evil to Stay Dead/) && b.H.bf('me').includes('Savannah Lions'), [b.log, b.H.bf('me')]);
});

console.log('"If it\'s not your turn, untap those creatures" does nothing in your own turn (a78 game 25: Zealous Display cast with no creature)');
row('Zealous Display held', () => {
  const { log } = turn(['Zealous Display', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Plains', 3); g.move(g.you.library.find(o => o.def.name === 'Zealous Display'), 'hand'); });
  check('no creature: not cast', !did(log, /cast Zealous Display/), log);
});

console.log('"Goad all creatures you don\'t control" with no opposing creature does nothing (r22 game 50: Disrupt Decorum)');
row('Disrupt Decorum held', () => {
  const go = opp => turn(['Disrupt Decorum', 'Mountain x20'], ['Hill Giant', 'Plains x20'], (H, g) => { puts(H, 'me', 'Mountain', 4); if (opp) H.put('op:Hill Giant'); g.move(g.you.library.find(o => o.def.name === 'Disrupt Decorum'), 'hand'); }).log;
  const a = go(false), b = go(true);
  check('no opposing creature: not cast', !did(a, /cast Disrupt Decorum/), a);
  check("an opponent's Hill Giant: cast, and it is goaded", did(b, /goads op's Hill Giant/), b);
});

console.log('"The next time a source of your choice would deal damage to you this turn, prevent that damage" guards nothing in your own main phase (a81 game 15: Intervention Pact)');
row('Intervention Pact held', () => {
  const { log } = turn(['Intervention Pact', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Plains', 5); g.move(g.you.library.find(o => o.def.name === 'Intervention Pact'), 'hand'); });
  check('our own turn, nothing coming: not cast', !did(log, /cast Intervention Pact/), log);
});

console.log('"For each creature target player controls, create a token that\'s a copy of that creature, except it has haste and \"…sacrifice this creature\"" (a82 game 5: Face Yourself did nothing)');
row('Face Yourself', () => {
  const H = table(['Face Yourself', 'Savannah Lions', 'Mountain x20'], ['Craw Wurm', 'Serra Angel', 'Plains x20'], ['Hill Giant', 'Forest x20']); const g = H.G('me');
  puts(H, 'me', 'Mountain', 7); H.put('me:Savannah Lions'); H.put('op:Craw Wurm'); H.put('op:Serra Angel'); H.put('op2:Hill Giant'); H.put('me:Face Yourself', 'hand');
  H.cast('me:Face Yourself');
  const toks = g.bf.filter(o => o.isToken).map(o => o.def.name).sort();
  check("the player with the best creatures (op): a copy of each, under my control", toks.join() === 'Craw Wurm,Serra Angel', toks);
  const t = g.bf.find(o => o.isToken && o.def.name === 'Serra Angel');
  check('the copies have haste; no gap', !!t && g.hasKw(t, 'haste') && H.skips().length === 0, H.skips());
  H.turn('me', {});
  check('no planeswalker: sacrificed at the end step', !g.bf.some(o => o.isToken && /Craw Wurm|Serra Angel/.test(o.def.name)), H.bf('me'));
});

console.log('"sacrifice him unless you sacrifice three creatures, pay 3 life, and have target opponent draw three cards" (a84 game 9: Tresserhorn\'s Lord, Returned stayed for nothing)');
row("Tresserhorn's Lord, Returned", () => {
  const go = n => { const H = table(["Tresserhorn's Lord, Returned", 'Swamp x20'], ['Plains x30'], ['Forest x30']); const g = H.G('me'); puts(H, 'me', 'Swamp', 5);
    for (let i = 0; i < n; i++) g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Zombie', types: 'Creature Zombie', pt: '2/2', colors: ['B'] }));
    H.put("me:Tresserhorn's Lord, Returned", 'hand'); H.cast("me:Tresserhorn's Lord, Returned"); return { H, g }; };
  const a = go(0);
  check('no three other creatures: he is sacrificed', !a.H.bf('me').includes("Tresserhorn's Lord, Returned") && a.H.skips().length === 0, [a.H.bf('me'), a.H.skips()]);
  const b = go(3), hands = ['op', 'op2'].map(s => b.H.G(s).you.hand.length).sort();
  check('three Zombie tokens: they are sacrificed, 3 life paid, an opponent draws three, he stays', b.H.bf('me').includes("Tresserhorn's Lord, Returned") && !b.H.bf('me').includes('Zombie') && b.g.you.life === 37 && hands.join() === '0,3' && b.H.skips().length === 0, [b.H.bf('me'), b.g.you.life, hands, b.H.skips()]);
});

console.log('"Return each creature card with mana value X or less from your graveyard to the battlefield. Exile those creatures at the beginning of your next upkeep." (tw a87: not a blink)');
row('Rally the Ancestors', () => {
  const { H, log } = turn(['Rally the Ancestors', 'Savannah Lions', 'Hill Giant', 'Plains x30'], ['Plains x30'], (H, g) => {
    puts(H, 'me', 'Plains', 8); H.put('me:Savannah Lions', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Rally the Ancestors', 'hand'); });
  check('cast with creatures to return; no filter gap', H.bf('me').includes('Hill Giant') && H.skips().length === 0, [H.bf('me'), H.skips(), log.filter(s => /Rally/.test(s)).slice(0, 3)]);
});

console.log('"You look at the top two cards of their library, then exile them face down. … the player who exiled it may play it" (tw a88 game 5, Vulcan Mind-Meld: the borrowed creature bounced crashed)');
row('Unsummon', () => {
  const H = table(['Hill Giant', 'Plains x30'], ['Unsummon', 'Island x30']); const g = H.G('me'), og = H.G('op');
  const c = H.find('me:Hill Giant', ['library']);
  const n = og.borrow(g, c, 'quiet'); c.faceDown = true;
  og.move(n, 'battlefield'); H.settle();
  H.cast('op:Unsummon', { aim: n });
  check('a borrowed face-down-exiled card bounced goes to its owner\'s hand, face up', H.z('me', 'hand').includes('Hill Giant') && !H.bf('op').includes('Hill Giant') && c.def && !c.faceDown, [H.z('me', 'hand'), H.bf('op')]);
});

console.log('"{T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type, and that spell can\'t be countered." (tw a91 game 1: Zacama paid with Cavern of Souls was Rewound)');
row('Cavern of Souls', () => {
  const { H } = turn(['Zacama, Primal Calamity', 'Cavern of Souls', 'Mountain x3', 'Forest x3', 'Plains x2', 'Hill Giant x20'], ['Island x30'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); puts(H, 'me', 'Forest', 2); puts(H, 'me', 'Plains', 2);
    const c = H.put('me:Cavern of Souls'); c.chosenType = 'dinosaur'; H.put('me:Zacama, Primal Calamity', 'hand'); });
  check('the Dinosaur paid with its mana can\'t be countered', H.bf('me').includes('Zacama, Primal Calamity') && H.log(/Zacama, Primal Calamity can't be countered \(Cavern of Souls/, 999).length === 1, [H.bf('me'), H.log(/countered/, 9)]);
});

console.log('"Whenever you attack, you may pay {1} and discard a card. If you do, draw a card." (tw a91 game 2: Banon looted into an empty library and lost)');
row('Banon, the Returners\' Leader', () => {
  for (const empty of [true, false]) {
    const H = table(['Banon, the Returners\' Leader', 'Hill Giant x3', 'Mountain x10'], ['Plains x30']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Mountain', 6); H.put('me:Banon, the Returners\' Leader'); H.put('me:Hill Giant', 'hand'); H.put('me:Hill Giant', 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    H.turn('me', { main1: () => { if (empty) g.you.library.slice().forEach(o => g.move(o, 'exile')); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const paid = H.log(/pays \{1\}/, 999).length > 0;
    check(empty ? 'empty library: declined, still in the game' : 'cards in library: it still loots', empty ? !paid && !g.eliminated : paid && !g.eliminated, [paid, !!g.eliminated]);
  }
});

console.log('"As Deadpool enters, you may exchange his text box and another creature\'s." (tw a97 game 4: with Henzie "Toolbox" Torre, a name with quotes, it crashed)');
row('Deadpool, Trading Card', () => {
  const H = table(['Deadpool, Trading Card', 'Henzie "Toolbox" Torre', 'Plains x30'], ['Plains x30']); const g = H.G('me');
  const d = H.put('me:Deadpool, Trading Card'), h = H.put('me:Henzie "Toolbox" Torre');
  const ok = require('../engine2/sim/text-fx').boxSwap(g, d, h, null);
  check('the text boxes are exchanged: Henzie has the upkeep life loss', ok && /lose 3 life/i.test(h.def.text || '') && /Deadpool/.test(String(h.def.text || '')) === false, [ok, h.def.text]);
});

console.log('"Put a land card from their graveyard onto the battlefield tapped under your control. It gains …" (tw a98 game 2: Realmbreaker under Soulless Jailer, "filter: the land put onto the battlefield")');
row('Realmbreaker, the Invasion Tree', () => {
  for (const jailer of [true, false]) {
    const H = table(['Realmbreaker, the Invasion Tree', 'Plains x30'], ['Soulless Jailer', 'Forest x30']); const g = H.G('me');
    H.put('me:Realmbreaker, the Invasion Tree'); puts(H, 'me', 'Plains', 2); if (jailer) H.put('op:Soulless Jailer');
    H.activate('me:Realmbreaker, the Invasion Tree', 0, { aim: 'player:op' });
    const f = g.bf.find(o => o.def.name === 'Forest');
    check(jailer ? 'the land can\'t enter: nothing gains the ability, no gap' : 'the land enters and gains "exile it instead"', H.skips().length === 0 && (jailer ? !f : !!(f && f.exileInstead)), [H.bf('me'), H.skips()]);
  }
});

console.log('"Return target exiled card with flashback you own to your hand." (tw a99: Runic Repetition, "filter: with flashback you own")');
row('Runic Repetition', () => {
  const H = table(['Runic Repetition', 'Think Twice', 'Hill Giant', 'Island x30'], ['Plains x30']); const g = H.G('me');
  const t = H.put('me:Think Twice', 'exile'), hg = H.put('me:Hill Giant', 'exile');
  H.cast('me:Runic Repetition');
  check('the exiled flashback card comes back, not the other one; no gap', t.zone === 'hand' && hg.zone === 'exile' && H.skips().length === 0, [t.zone, hg.zone, H.skips()]);
  const r2 = turn(['Runic Repetition', 'Think Twice', 'Island x30'], ['Plains x30'], (H, g) => { puts(H, 'me', 'Island', 3); H.put('me:Think Twice', 'exile'); H.put('me:Runic Repetition', 'hand'); });
  check('the AI judges it (not as a blink spell): no filter gap', r2.H.skips().length === 0, [r2.H.skips()]);
});

console.log('"… The first player may reveal cards from the top of their library until they reveal a creature card. …" (tw a100 game 36: Oath of Druids with no creature card in the library revealed the whole library and lost)');
row('Oath of Druids', () => {
  for (const crit of [false, true]) {
    const H = table(['Oath of Druids', 'Island x30'].concat(crit ? ['Hill Giant'] : []), ['Hill Giant', 'Plains x30']); const g = H.G('me');
    H.put('me:Oath of Druids'); H.put('op:Hill Giant');
    if (crit) { const L = g.you.library, i = L.findIndex(o => o.def.name === 'Hill Giant'); L.unshift(L.splice(i, 1)[0]); }
    H.turn('me', {});
    check(crit ? 'a creature card in the library: it reveals and puts it onto the battlefield' : 'no creature card in the library: declined, still in the game', crit ? H.bf('me').includes('Hill Giant') : !g.eliminated && g.you.library.length > 20, [H.log(/Oath|reveal/, 5), g.you.library.length]);
  }
});

console.log('"Exile target card that\'s an instant or sorcery from your graveyard. …" (tw a99 game 22: Mizzix\'s Mastery cast with only an opponent\'s instant in a graveyard)');
row('Mizzix\'s Mastery', () => {
  const H = table(['Mizzix\'s Mastery', 'Mountain x30'], ['Think Twice', 'Plains x30']); const g = H.G('me'); H.t.active = g; g.phase = 'main1';
  puts(H, 'me', 'Mountain', 4); const o = H.put('me:Mizzix\'s Mastery', 'hand'); H.put('op:Think Twice', 'graveyard');
  check('not castable: no instant or sorcery in its caster\'s graveyard', !g.castable(o, 'hand'));
});

console.log('"… Then return a creature or planeswalker card with mana value X or less from your graveyard to the battlefield, where X is the amount of {S} spent to cast this spell." (tw a103: Blood on the Snow, "filter: , where X is …")');
row('Blood on the Snow', () => {
  const { H } = turn(['Blood on the Snow', 'Hill Giant', 'Snow-Covered Forest x30'], ['Hill Giant', 'Plains x30'], (H, g) => {
    puts(H, 'me', 'Snow-Covered Forest', 6); H.put('me:Hill Giant', 'graveyard'); H.put('op:Hill Giant'); H.put('me:Blood on the Snow', 'hand'); });
  check('the AI judges the return without a filter gap', H.skips().length === 0, [H.skips()]);
});

console.log('"As Deadpool enters, you may exchange his text box and another creature\'s." (tw a104: with Carth the Lion, "whenever carth enters" was left unread; with no other creature, a gap)');
row('Carth the Lion', () => {
  const H = table(['Deadpool, Trading Card', 'Carth the Lion', 'Plains x30'], ['Plains x30']); const g = H.G('me');
  const d = H.put('me:Deadpool, Trading Card'), c = H.put('me:Carth the Lion');
  require('../engine2/sim/text-fx').boxSwap(g, d, c, null);
  check('Deadpool\'s new text names Deadpool, not Carth', !/\bCarth\b/.test(String(d.def.text || '')) && /\bDeadpool\b/.test(String(d.def.text || '')), [d.def.text]);
  const H2 = table(['Deadpool, Trading Card', 'Plains x30'], ['Plains x30']);
  H2.cast('me:Deadpool, Trading Card');
  check('alone: it enters and nothing is exchanged; no gap', H2.bf('me').includes('Deadpool, Trading Card') && H2.skips().length === 0, [H2.skips()]);
});

console.log('"Will of the council — … each player votes for war or peace. For each war vote, put a +1/+1 counter on Felothar. For each peace vote, you draw a card and lose 1 life." (tw a115: the two per-vote repeats were left unread)');
row('Felothar, Rights and Wrongs', () => {
  const H = table(['Felothar, Rights and Wrongs', 'Plains x30'], ['Hill Giant', 'Plains x30'], ['Craw Wurm', 'Forest x20']);
  const f = H.put('me:Felothar, Rights and Wrongs'), g = H.G('me'), life = g.you.life, hand = H.z('me', 'hand').length;
  H.turn('me', {});
  const votes = H.log(/ votes for (?:war|peace)$/, 10), war = votes.filter(l => /war$/.test(l)).length, peace = votes.length - war;
  check('three votes; a +1/+1 counter for each war vote', votes.length === 3 && ((f.counters || {})['+1/+1'] || 0) === war, [votes, f.counters]);
  check('a card and 1 life for each peace vote (beside the draw step)', H.z('me', 'hand').length === hand + 1 + peace && g.you.life === life - peace, [H.z('me', 'hand').length, g.you.life]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"At the beginning of each player\'s first main phase, that player adds {G}{G}." (tw a118: the controller got the mana on every player\'s turn)');
row("Eladamri's Vineyard", () => {
  const H = table(['Plains x30'], ["Eladamri's Vineyard", 'Plains x30']);
  H.put("op:Eladamri's Vineyard"); const g = H.G('me'), o = H.G('op'), seen = [];
  H.turn('me', { main1: () => seen.push([g.you.pool.join(''), o.you.pool.join('')]) });
  H.turn('op', { main1: () => seen.push([g.you.pool.join(''), o.you.pool.join('')]) });
  check('on my turn I add {G}{G}, not its controller', seen[0] && seen[0][0] === 'GG' && seen[0][1] === '', seen);
  check('on its controller\'s turn, they add it', seen[1] && seen[1][0] === '' && seen[1][1] === 'GG', seen);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"{B}{R}: Return this card from your graveyard to the battlefield with a finality counter on it. Activate only if an opponent has been dealt noncombat damage this turn." (tw a122: the condition was unread)');
row('Grim Repriser', () => {
  for (const shock of [false, true]) {
    const H = table(['Grim Repriser', 'Shock', 'Mountain x15', 'Swamp x15'], ['Hill Giant', 'Plains x30']); const g = H.G('me');
    puts(H, 'me', 'Mountain', 3); puts(H, 'me', 'Swamp', 2); const gr = H.put('me:Grim Repriser', 'graveyard');
    if (shock) H.cast('me:Shock', { aim: 'player:op' });
    const rec = gr.def.gyAbilities[0], info = g.graveyardActivatable(gr, rec);
    if (info) { g.activateFromGraveyard(gr, rec, info); H.settle(); }
    check(`after ${shock ? 'a Shock to an opponent' : 'no damage'}: ${shock ? 'it returns with a finality counter' : 'it cannot be activated'}`, !!info === shock && H.bf('me').includes('Grim Repriser') === shock && (!shock || (gr.counters || {}).finality === 1), [!!info, H.bf('me'), gr.counters]);
    check(`after ${shock ? 'a Shock' : 'no damage'}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('"When Wan Shi Tong enters, put X +1/+1 counters on him. Then draw half X cards, rounded down." (tw a127: the AI cast it for X=58 and drew its library out)');
row('Wan Shi Tong, Librarian', () => {
  const { H } = turn(['Wan Shi Tong, Librarian', 'Island x40'], ['Plains x30'], (H, g) => {
    H.put('me:Wan Shi Tong, Librarian', 'hand');
    let n = 0; for (const o of g.you.library.slice()) if (/^(Island|Forest|Plains|Swamp|Mountain)$/.test(o.def.name) && n < 30) { g.move(o, 'battlefield'); o.sick = false; n++; }
    while (g.you.library.length > 16) g.move(g.you.library[0], 'exile');
    H.settle(); });
  check('the AI casts it with no more X than keeps ten cards in its library', H.bf('me').includes('Wan Shi Tong, Librarian') && H.z('me', 'library').length >= 10, [H.log(/Wan Shi Tong|draws/, 4), H.z('me', 'library').length]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"{T}: Put a card exiled with this artifact into its owner\'s graveyard. If it\'s a land card, create a Treasure token. If it\'s a nonland card, create a 2/2 black Rogue creature token." (tw a128: activated turn after turn with nothing exiled with it, its loot unused)');
row('Currency Converter', () => {
  const { H } = turn(['Currency Converter', 'Swamp x20', 'Hill Giant', 'Lightning Bolt'], ['Plains x30'], (H, g) => {
    puts(H, 'me', 'Swamp', 3); H.put('me:Currency Converter'); H.put('me:Lightning Bolt', 'hand'); });
  const acts = H.log(/activate Currency Converter/, 4);
  check('nothing exiled with it: the AI loots ({2}, {T}) rather than tap it for nothing', acts.length === 1 && /Draw a card, then discard a card/.test(acts[0]), acts);
  const bolt = H.G('me').you.exile.find(o => o.def.name === 'Lightning Bolt');
  check('the discarded card may be exiled with it', !!bolt && bolt.exiledWith === H.G('me').you.battlefield.find(o => o.def.name === 'Currency Converter'), [H.z('me', 'exile'), H.z('me', 'graveyard')]);
  const { H: H2 } = turn(['Currency Converter', 'Swamp x20', 'Hill Giant'], ['Plains x30'], (H, g) => {
    puts(H, 'me', 'Swamp', 3); const cc = H.put('me:Currency Converter'); const hg = H.put('me:Hill Giant', 'exile'); hg.exiledWith = cc; });
  check('a nonland card exiled with it: to the graveyard, and a 2/2 Rogue', H2.bf('me').includes('Rogue') && H2.z('me', 'graveyard').includes('Hill Giant'), [H2.bf('me'), H2.z('me', 'graveyard')]);
  check('no gap', H.skips().length === 0 && H2.skips().length === 0, [H.skips(), H2.skips()]);
});

console.log('Ripple 4 (Thrumming Stone, Hare Apparent): "reveal the top four cards … cast any revealed cards with the same name as this spell … put the rest on the bottom" (tw a129: the first card cast rippled at once and revealed the same four again)');
row('Thrumming Stone', () => {
  const H = table(['Hare Apparent x4', 'Thrumming Stone', 'Hill Giant', 'Craw Wurm', 'Plains x30'], ['Plains x30']); const g = H.G('me');
  puts(H, 'me', 'Plains', 3); H.put('me:Thrumming Stone');
  const hares = g.you.library.filter(o => o.def.name === 'Hare Apparent'), hg = g.you.library.find(o => o.def.name === 'Hill Giant'), cw = g.you.library.find(o => o.def.name === 'Craw Wurm');
  g.move(hares[0], 'hand');
  const rest = g.you.library.filter(o => !hares.includes(o) && o !== hg && o !== cw);
  g.you.library.length = 0; g.you.library.push(hg, hares[1], hares[2], cw, ...rest.slice(0, 4), hares[3], ...rest.slice(4));
  H.cast('me:Hare Apparent');
  const reveals = H.log(/ripple 4: reveals/, 10);
  check('no ripple reveals the same cards twice; Hill Giant and Craw Wurm go to the bottom', reveals.filter(l => /Hill Giant/.test(l)).length === 1 && g.you.library.slice(0, 8).every(o => o !== hg && o !== cw), reveals);
  check('all four Hare Apparents are cast', H.bf('me').filter(n => n === 'Hare Apparent').length === 4, H.bf('me'));
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"Choose a card name. Exile the top six cards of your library, then reveal cards from the top of your library until you reveal a card with the chosen name. …" (tw a129: the AI named an opponent\'s commander and exiled its whole library on turn 1)');
row('Demonic Consultation', () => {
  const H = table(['Demonic Consultation', 'Craw Wurm', 'Swamp x30'], ['Hill Giant', 'Plains x30'], ['Savannah Lions', 'Forest x30']); const g = H.G('me');
  puts(H, 'me', 'Swamp', 1); H.put('op:Hill Giant'); H.put('op2:Savannah Lions');
  const cw = g.you.library.find(o => o.def.name === 'Craw Wurm'); g.you.library.splice(g.you.library.indexOf(cw), 1); g.you.library.splice(20, 0, cw);
  H.cast('me:Demonic Consultation');
  check('it names a card in its own library and finds it; the rest of the library stays', H.log(/chooses the name Craw Wurm/, 2).length === 1 && H.z('me', 'hand').includes('Craw Wurm') && g.you.library.length > 30, [H.log(/chooses the name/, 2), H.z('me', 'hand'), g.you.library.length]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"When you cast this spell, you gain half X life and draw half X cards. Round down each time." (tw a120: the AI cast Hydroid Krasis for X=157 and drew 78, its library out)');
row('Hydroid Krasis', () => {
  const { H } = turn(['Hydroid Krasis', 'Island x40'], ['Plains x30'], (H, g) => {
    H.put('me:Hydroid Krasis', 'hand');
    let n = 0; for (const o of g.you.library.slice()) if (/^(Island|Forest|Plains|Swamp|Mountain)$/.test(o.def.name) && n < 30) { g.move(o, 'battlefield'); o.sick = false; n++; }
    while (g.you.library.length > 16) g.move(g.you.library[0], 'exile');
    H.settle(); });
  check('the AI casts it with no more X than keeps ten cards in its library', H.bf('me').includes('Hydroid Krasis') && H.z('me', 'library').length >= 10, [H.log(/Hydroid Krasis|draws/, 4), H.z('me', 'library').length]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"Reveal the top X cards of your library. … Then put all cards revealed this way that weren\'t put onto the battlefield into your graveyard." (tw a121: the AI cast Genesis Wave for X=49 into a library of 40 and decked)');
row('Genesis Wave', () => {
  const { H } = turn(['Genesis Wave', 'Forest x40'], ['Plains x30'], (H, g) => {
    H.put('me:Genesis Wave', 'hand');
    let n = 0; for (const o of g.you.library.slice()) if (/^(Island|Forest|Plains|Swamp|Mountain)$/.test(o.def.name) && n < 30) { g.move(o, 'battlefield'); o.sick = false; n++; }
    while (g.you.library.length > 21) g.move(g.you.library[0], 'exile');
    H.settle(); });
  check('the AI casts it with no more X than keeps ten cards in its library', H.log(/cast Genesis Wave/, 2).length === 1 && H.z('me', 'library').length >= 10, [H.log(/Genesis Wave|reveals/, 4), H.z('me', 'library').length]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"Whenever Memnarch attacks, draw a card for each artifact you control." (tw a116: it attacked and drew 36 of a shorter library)');
row('Memnarch, the Warden', () => {
  for (const libN of [3, 30]) {
    const { H } = turn(['Memnarch, the Warden', 'Sol Ring x1', 'Island x40'], ['Plains x30'], (H, g) => {
      H.put('me:Memnarch, the Warden'); H.put('me:Sol Ring');
      while (g.you.library.length > libN + 1) g.move(g.you.library[0], 'exile'); H.settle(); });
    const atk = H.log(/attack with/, 2).join(' ');
    check(`library ${libN}: ${libN < 4 ? 'it stays home (four artifacts would draw it out)' : 'it attacks and draws four'}`, /Memnarch/.test(atk) === (libN >= 4) && H.z('me', 'library').length > 0, [atk, H.z('me', 'library').length]);
    check(`library ${libN}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('"Choose up to four target cards in your graveyard. If you control a Bolas planeswalker, return those cards to your hand. Otherwise, an opponent chooses two of them. …" (tw r132: the AI cast Deliver Unto Evil with an empty graveyard)');
row('Deliver Unto Evil', () => {
  for (const [n, bolas] of [[0, false], [2, false], [3, false], [1, true]]) {
    const { H } = turn(['Deliver Unto Evil', 'Hill Giant', 'Craw Wurm', 'Savannah Lions', 'Nicol Bolas, Dragon-God', 'Swamp x30'], ['Plains x30'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Deliver Unto Evil', 'hand'); if (bolas) H.put('me:Nicol Bolas, Dragon-God');
      for (const c of ['Hill Giant', 'Craw Wurm', 'Savannah Lions'].slice(0, n)) H.put('me:' + c, 'graveyard'); });
    const cast = H.log(/cast Deliver Unto Evil/, 2).length === 1, want = bolas || n >= 3;
    check(`${n} in the graveyard${bolas ? ', a Bolas planeswalker' : ''}: ${want ? 'cast' : 'held'}`, cast === want, H.log(/Deliver|chooses|returns|Bolas/, 4));
    check(`${n}${bolas ? ' + Bolas' : ''}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('"As an additional cost to cast this spell, sacrifice a creature. Creatures you control gain indestructible until end of turn. Put a +1/+1 counter on each creature you control." (tw a132: cast at an end step sacrificing the only creature)');
row('Duty Beyond Death', () => {
  for (const n of [1, 3]) {
    const H = table(['Duty Beyond Death', 'Hill Giant', 'Savannah Lions', 'Craw Wurm', 'Plains x30'], ['Plains x30']); const g = H.G('me');
    puts(H, 'me', 'Plains', 3); H.put('me:Duty Beyond Death', 'hand'); for (const c of ['Hill Giant', 'Savannah Lions', 'Craw Wurm'].slice(0, n)) H.put('me:' + c);
    while (g.you.hand.length < 7) H.put('me:Plains', 'hand');
    H.t.active = H.G('op');
    const r = makePilot().spareGuard(g), got = !!(r && r.obj && r.obj.def.name === 'Duty Beyond Death');
    check(`${n} creature${n > 1 ? 's' : ''}: the spare cast at an opponent's end step ${n > 1 ? 'is' : 'is not'} Duty Beyond Death`, got === (n > 1), [r && r.obj && r.obj.def.name]);
  }
});

// online a134 g8: Eerie Interlude ("exile any number of target creatures you control", no n_targets) took its own Pantlaza, shrouded by
// Lightning Greaves, and fizzled: shroud is no target of its controller's spells either (702.18a)
row('Eerie Interlude: no shrouded creature of our own as its target', () => {
  const { H, log } = turn(['Craw Wurm', 'Eerie Interlude', 'Lightning Greaves', 'Pantlaza, Sun-Favored', 'Plains x30'], ['Plains x30'], (H, g) => {
    H.put('me:Eerie Interlude', 'hand'); const lg = H.put('me:Lightning Greaves'); const p = H.put('me:Pantlaza, Sun-Favored');
    lg.attachedTo = p; g.dirty(); g.flush(); for (let i = 0; i < 3; i++) H.put('me:Plains');
  });
  check('Eerie Interlude: Pantlaza has shroud', H.G('me').hasKw(H.G('me').bf.find(o => o.def.name === 'Pantlaza, Sun-Favored') || {}, 'shroud'));
  check('Eerie Interlude: not cast at a shrouded Pantlaza', !did(log, /targeting Pantlaza/) && !did(log, /Eerie Interlude fizzles/), log.filter(s => /Eerie|Pantlaza/.test(s)));
});

// tw a142 g8: Mega Flare ("damage equal to the greatest power among creatures you control") cast unkicked with no creature of ours: no damage
row('Mega Flare: not cast with no creature of ours to give it power', () => {
  const run = withWurm => turn(['Hill Giant', 'Mega Flare', 'Craw Wurm', 'Mountain x30'], ['Hill Giant', 'Plains x30'], (H, g) => {
    H.put('me:Mega Flare', 'hand'); if (withWurm) H.put('me:Craw Wurm'); for (let i = 0; i < 3; i++) H.put('me:Mountain'); H.put('op:Hill Giant');
  }).log;
  const none = run(false), wurm = run(true);
  check('Mega Flare: held with no creature', !did(none, /cast Mega Flare/), none.filter(s => /Mega Flare/.test(s)));
  check('Mega Flare: cast with a 6-power Wurm', did(wurm, /cast Mega Flare/), wurm.slice(0, 12));
});
// tw a142 g8: Invoke Calamity ("cast up to two instant and/or sorcery spells ... from your graveyard and/or hand") cast with none of them there
row('Invoke Calamity: not cast with no instant or sorcery to cast', () => {
  const run = bolt => turn(['Hill Giant', 'Invoke Calamity', 'Lightning Bolt', 'Craw Wurm', 'Mountain x30'], ['Hill Giant', 'Plains x30'], (H, g) => {
    H.put('me:Invoke Calamity', 'hand'); H.put('me:Craw Wurm', 'hand'); if (bolt) H.put('me:Lightning Bolt', 'graveyard'); for (let i = 0; i < 5; i++) H.put('me:Mountain'); H.put('op:Hill Giant');
  }).log;
  const none = run(false), bolt = run(true);
  check('Invoke Calamity: held with nothing to cast', !did(none, /cast Invoke Calamity/), none.filter(s => /Invoke/.test(s)));
  check('Invoke Calamity: cast with a Lightning Bolt in the graveyard', did(bolt, /cast Invoke Calamity/), bolt.slice(0, 12));
});

// tw a145: Ezio Auditore da Firenze ("you may pay {W}{U}{B}{R}{G} if that player has 10 or less life. When you do, that player loses the
// game") was read as a bare "may": six players lost at 28 to 37 life, nothing paid
row('Ezio Auditore: the loss only at 10 or less life, and paid for', () => {
  const run = (life, lands) => { const r = turn(['Hill Giant', 'Ezio Auditore da Firenze', 'Plains x10', 'Island x10', 'Swamp x10', 'Mountain x10', 'Forest x10'], ['Hill Giant', 'Plains x30'], (H, g) => {
    H.put('me:Ezio Auditore da Firenze'); for (const l of lands) H.put('me:' + l); H.G('op').you.life = life; H.G('op2').you.life = life;
  }); return { log: r.log, out: () => r.H.G('op').eliminated || r.H.G('op2').eliminated, H: r.H }; };
  const five = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
  const hi = run(37, five), lo = run(8, five), poor = run(8, five.slice(0, 3));
  check('Ezio: no loss at 37 life', !hi.out() && !did(hi.log, /loses the game/), hi.log.filter(s => /Ezio|loses/.test(s)));
  check('Ezio: the loss at 8 life, {W}{U}{B}{R}{G} paid', lo.out() && did(lo.log, /pays/), lo.log.filter(s => /Ezio|loses|pays/.test(s)));
  check('Ezio: no loss at 8 life with four lands (a fifth land drop at most)', !poor.out(), poor.log.filter(s => /Ezio|loses|pays/.test(s)));
});
// tw a144 g16: Jace, Multiverse Architect's "+1: Draw two cards, then put a card from your hand on the bottom of your library" used into a
// library of 5, its controller decked at the next draw
row('Jace, Multiverse Architect: no +1 draw into a nearly empty library', () => {
  const run = keep => { const r = turn(['Hill Giant', 'Jace, Multiverse Architect', 'Island x40'], ['Plains x30'], (H, g) => {
    const j = H.put('me:Jace, Multiverse Architect'); j.counters = Object.assign({}, j.counters, { loyalty: 20 }); for (let i = 0; i < 4; i++) H.put('me:Island');
    g.you.library.slice(keep).forEach(o => g.move(o, 'exile'));
  }); return r.log; };
  const low = run(5), high = run(30);
  check('Jace: no draw-two with 5 cards left', !did(low, /Jace, Multiverse Architect \(loyalty \d+\): \+1/), low.filter(s => /Jace/.test(s)));
  check('Jace: the draw-two with 30 cards left', did(high, /Jace, Multiverse Architect \(loyalty \d+\): \+1/), high.filter(s => /Jace/.test(s)));
});

// tw a155 g6: Leveler ("When this creature enters, exile all cards from your library") cast into a library of 51, decked at the next draw
row('Leveler: not cast into our own library', () => {
  const { log } = turn(['Hill Giant', 'Leveler', 'Island x40'], ['Plains x30'], (H, g) => {
    H.put('me:Leveler', 'hand'); for (let i = 0; i < 5; i++) H.put('me:Island');
  });
  check('Leveler: held', !did(log, /cast Leveler/), log.filter(s => /Leveler/.test(s)));
});

// tw a158 g3: Rishkar's Expertise cast with no creature of ours (draws 0) and only Snake Umbra (no creature of ours to enchant) to cast free
row("Rishkar's Expertise: not cast with no creature and nothing to cast", () => {
  const run = wurm => turn(['Hill Giant', "Rishkar's Expertise", 'Craw Wurm', 'Snake Umbra', 'Forest x40'], ['Hill Giant', 'Plains x30'], (H, g) => {
    H.put("me:Rishkar's Expertise", 'hand'); if (!wurm) H.put('me:Snake Umbra', 'hand'); H.put('op:Hill Giant'); if (wurm) H.put('me:Craw Wurm'); for (let i = 0; i < 6; i++) H.put('me:Forest');
  }).log;
  const none = run(false), wurm = run(true);
  check("Rishkar's Expertise: held with no creature", !did(none, /cast Rishkar's Expertise/), none.filter(s => /Rishkar/.test(s)));
  check("Rishkar's Expertise: cast with a 6-power Wurm", did(wurm, /cast Rishkar's Expertise/), wurm.slice(0, 10));
});

// tw r173 g22: Trial of Agony ("two target creatures controlled by the same opponent") cast with no targets: the pilot's two picks were two
// opponents' creatures, and the pair came back empty ("no target is still legal")
row('Trial of Agony: a pair of one opponent\'s creatures when the best two are two players\'', () => {
  // (the pilot's picks stubbed to that game's: one creature of each of two opponents)
  const H = table(['Hill Giant', 'Trial of Agony', 'Mountain x40'], ['Plains x30', 'Craw Wurm x3', 'Savannah Lions x3'], ['Plains x30', 'Hill Giant x3']);
  const w = H.put('op:Craw Wurm'); H.put('op:Savannah Lions'); const hg = H.put('op2:Hill Giant');
  H.G('me').pilot.chooseEnemyTargets = () => [w, hg];
  const n0 = H.log(/./, 99999).length; H.cast('me:Trial of Agony'); H.settle(); const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('Trial of Agony: two targets of one opponent', did(log, /targeting op's [^,]+, op's /) && !did(log, /no target is still legal/), log);
});

// tw r174 g25: Breaking of the Fellowship ("Target creature an opponent controls deals damage equal to its power to another target creature
// that player controls. The Ring tempts you.") cast on turn 2 against one creature: no legal pair, no cast (601.2c)
row('Breaking of the Fellowship: castable only with two creatures of one opponent', () => {
  const run = n => turn(['Hill Giant', 'Breaking of the Fellowship', 'Swamp x20', 'Mountain x20'], ['Plains x30', 'Savannah Lions x3', 'Craw Wurm x3'], (H, g) => {
    H.put('me:Breaking of the Fellowship', 'hand'); H.put('me:Swamp'); H.put('me:Mountain');
    if (n >= 1) H.put('op:Craw Wurm'); if (n >= 2) H.put('op:Savannah Lions');
  }).log;
  const one = run(1), two = run(2);
  check('Breaking of the Fellowship: not cast at one creature', !did(one, /cast Breaking of the Fellowship/), one.filter(s => /Breaking|damage/.test(s)));
  check('Breaking of the Fellowship: cast at two, the Wurm dealing 6', did(two, /Craw Wurm deals 6 damage to op's Savannah Lions/), two.filter(s => /Breaking|damage/.test(s)));
});

// tw r178 g64: Brilliant Wings ("Whenever a creature you control enters, you may pay {1}. If you do, attach this Aura to that creature")
// paid {1} for each of six Ninja tokens, moving off the commander onto a 1/1: moved only onto a creature worth more
row('Brilliant Wings: moved only onto a better creature', () => {
  const run = (host, enter, cmd) => {
    const H = table(['Hill Giant', 'Brilliant Wings', 'Savannah Lions', 'Craw Wurm x2', 'Plains x30'], ['Plains x30'], ['Plains x30']);
    const g = H.G('me'); for (let i = 0; i < 4; i++) H.put('me:Plains');
    const h = H.put('me:' + host); if (cmd) h.isCommander = true;
    const w = H.put('me:Brilliant Wings'); w.attachedTo = h; g.dirty(); g.flush();
    const n0 = H.log(/./, 99999).length; H.put('me:' + enter); H.settle();
    return { log: H.log(/./, 99999).slice(n0).map(s => s.trim()), on: w.attachedTo && w.attachedTo.def.name };
  };
  const a = run('Hill Giant', 'Craw Wurm', true), b = run('Savannah Lions', 'Craw Wurm'), c = run('Craw Wurm', 'Savannah Lions');
  check('Brilliant Wings: stays on the commander', a.on === 'Hill Giant' && !did(a.log, /pays \{1\}/), a.log);
  check('Brilliant Wings: Lions to the entering Wurm', b.on === 'Craw Wurm' && did(b.log, /pays \{1\}/), b.log);
  check('Brilliant Wings: stays on the Wurm', c.on === 'Craw Wurm' && !did(c.log, /pays \{1\}/), c.log);
});

// tw a179 g32 / g16: Walking Atlas ("{T}: You may put a land card from your hand onto the battlefield") tapped with no land in hand;
// Lady Octopus ("{T}: You may cast an artifact spell from your hand with mana value … ingenuity counters …") tapped with no artifact
row('Walking Atlas / Lady Octopus: not tapped with no card in hand to put or cast', () => {
  const atlas = land => turn(['Hill Giant', 'Walking Atlas', 'Forest', 'Craw Wurm x40'], ['Plains x30'], (H, g) => {
    H.put('me:Walking Atlas'); if (land) H.put('me:Forest', 'hand'); }).log;
  const oct = () => turn(['Hill Giant', 'Lady Octopus, Inspired Inventor', 'Craw Wurm x40'], ['Plains x30'], (H, g) => {
    H.put('me:Lady Octopus, Inspired Inventor'); }).log;
  const a0 = atlas(false), a1 = atlas(true), o0 = oct();
  check('Walking Atlas: not tapped with no land left in hand', !did(a0, /activate Walking Atlas/), a0.filter(s => /Atlas|Forest/.test(s)));
  check('Walking Atlas: puts the second land', did(a1, /put Forest onto the battlefield from hand/), a1.filter(s => /Atlas|Forest/.test(s)));
  check('Lady Octopus: not tapped with no artifact in hand', !did(o0, /activate Lady Octopus/), o0.filter(s => /Octopus/.test(s)));
});

// tw a184 g32: Gemcutter Buccaneer ("Treasures you control are Equipment … equip Pirate {1}"): seven equips each paid by sacrificing a
// Treasure (the Equipment), one +2/+0 left of seven Treasures: an equip is not paid by sacrificing an Equipment
row('Gemcutter Buccaneer: Treasure equips not paid by sacrificing Treasures', () => {
  const r = turn(['Hill Giant', 'Gemcutter Buccaneer x2', 'Craw Wurm x40'], ['Plains x30'], (H, g) => {
    H.put('me:Gemcutter Buccaneer'); H.put('me:Gemcutter Buccaneer'); H.settle();
    g.bf.filter(o => o.def.name === 'Treasure').forEach(o => { o.tapped = false; });
  });
  const ts = r.g.bf.filter(o => o.def.name === 'Treasure');
  check('Gemcutter Buccaneer: no Treasure sacrificed for an equip; three Treasures left', !did(r.log, /sacrifice Treasure/) && ts.length === 3, r.log.filter(s => /equip|sacrifice|attach/.test(s)));
});

// tw a185 g4: The Noble Serpent, a commander the list carries with no card data, cast from the command zone for 0, 2, 4 and 6, back
// each time, doing nothing: a card with no card type is not cast (205.2a)
row('A commander with no card data is not cast', () => {
  const { buildDef } = require('../engine2/sim/cards');
  const r = turn(['Hill Giant', 'Craw Wurm x40', 'Mountain x5'], ['Plains x30'], (H, g) => {
    for (let i = 0; i < 3; i++) H.put('me:Mountain');
    const c = g.commander; c.def = buildDef({ name: 'Nameless One', qty: 1, row: null, ir: null }); g.move(c, 'command');
  });
  check('Nameless One: never cast', !did(r.log, /cast Nameless One/), r.log.filter(s => /Nameless|cast/.test(s)));
});

// tw a186 g2: Yue, the Moon Spirit ("Waterbend {5}, {T}: You may cast a noncreature spell from your hand without paying its mana cost")
// activated with only Fierce Guardianship (nothing to counter) and Mox Diamond (no land to discard): nothing cast, {5} spent
row('Yue, the Moon Spirit: no free-cast activation with nothing worth casting', () => {
  const run = hand => turn(['Hill Giant', 'Yue, the Moon Spirit', 'Fierce Guardianship', 'Mox Diamond', 'Divination', 'Craw Wurm x40', 'Island x6'], ['Plains x30'], (H, g) => {
    H.put('me:Yue, the Moon Spirit'); for (let i = 0; i < 5; i++) H.put('me:Island');
    for (const c of hand) H.put('me:' + c, 'hand');
  }).log;
  const l = run(['Fierce Guardianship', 'Mox Diamond']);
  check('Yue: not activated', !did(l, /activate Yue/), l.filter(s => /Yue|cast/.test(s)));
});

// tw a187 g8: Eventide's Shadow ("Remove any number of counters from among permanents on the battlefield. You draw cards and lose life
// equal to the number of counters removed this way") cast for 5 with only our own +1/+1 counters and an opponent's -1/-1: none removed
row("Eventide's Shadow: cast only with counters worth removing", () => {
  const run = good => turn(['Hill Giant', "Eventide's Shadow", 'Craw Wurm x40', 'Swamp x6'], ['Plains x30', 'Savannah Lions x3'], (H, g) => {
    for (let i = 0; i < 5; i++) H.put('me:Swamp'); H.put("me:Eventide's Shadow", 'hand');
    const w = H.put('me:Craw Wurm'); g.addCounter(w, '+1/+1', 3);
    const l = H.put('op:Savannah Lions'); l.home.addCounter(l, good ? '+1/+1' : '-1/-1', good ? 3 : 1);
  }).log;
  const none = run(false), some = run(true);
  check("Eventide's Shadow: held with nothing worth removing", !did(none, /cast Eventide's Shadow/), none.filter(s => /Eventide|removes/.test(s)));
  check("Eventide's Shadow: takes an opponent's three +1/+1 counters", did(some, /removes 3 \+1\/\+1 counters from Savannah Lions/), some.filter(s => /Eventide|removes/.test(s)));
});

// tw r188 g73: Quantum Misalignment ("Create a token that's a copy of target creature you control, except it isn't legendary") cast with
// only a creature under Lightning Greaves: no legal target (601.2c); the data keeps the words on the ability, not on its one effect
row('Quantum Misalignment: not castable with only a shrouded creature of our own', () => {
  const run = shroud => { const H = table(['Hill Giant', 'Quantum Misalignment', 'Lightning Greaves', 'Island x10'], ['Plains x30'], ['Plains x30']);
    const g = H.G('me'); for (let i = 0; i < 5; i++) H.put('me:Island');
    const p = H.put('me:Hill Giant'); if (shroud) { const lg = H.put('me:Lightning Greaves'); lg.attachedTo = p; g.dirty(); g.flush(); }
    return !!g.castable(H.put('me:Quantum Misalignment', 'hand')); };
  check('Quantum Misalignment: not castable under Greaves', run(true) === false, []);
  check('Quantum Misalignment: castable at a creature', run(false) === true, []);
});

// tw r188 g35: Path to Exile cast at the end of a turn at Mister Negative under Sword of Hearth and Home (protection from green and from
// white): no legal target, the spell did nothing (702.16b)
row('Path to Exile: not aimed at a creature with protection from white', () => {
  const run = sword => { const H = table(['Hill Giant', 'Path to Exile', 'Craw Wurm', 'Plains x10'], ['Plains x30', 'Craw Wurm', 'Sword of Hearth and Home'], ['Plains x30']);
    const g = H.G('me'); for (let i = 0; i < 2; i++) H.put('me:Plains'); H.put('me:Craw Wurm');
    const w = H.put('op:Craw Wurm'); if (sword) { const sw = H.put('op:Sword of Hearth and Home'); sw.attachedTo = w; w.home.dirty(); w.home.flush(); }
    H.put('me:Path to Exile', 'hand');
    return g.pilot.instantAction(g, { kind: 'end', active: H.G('op'), next: true }); };
  const a = run(true), b = run(false);
  check('Path to Exile: held at the end of the turn under the Sword', !a, [a && a.target && a.target.def.name]);
  check("Path to Exile: aimed at op's Craw Wurm without it", !!(b && b.target && b.target.def.name === 'Craw Wurm'), [b && b.obj && b.obj.def.name]);
});

// tw a191 g28: Crypt Incursion ("Exile all creature cards from target player's graveyard. You gain 3 life for each card exiled this way")
// aimed at the opponent it fights, whose graveyard held no creature card, while another's held two: nothing exiled, no life
row("Crypt Incursion: at the graveyard with creature cards", () => {
  const r = turn(['Hill Giant', 'Crypt Incursion', 'Craw Wurm x40', 'Swamp x5'], ['Plains x30', 'Savannah Lions x3'], (H, g) => {
    for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('me:Crypt Incursion', 'hand');
    for (let i = 0; i < 6; i++) { const p = H.put('op:Plains'); p.home.move(p, 'graveyard'); }
    const l = H.put('op2:Hill Giant'); l.home.move(l, 'graveyard'); }, ['Plains x30', 'Hill Giant x3']);
  check("Crypt Incursion: exiles op2's Hill Giant", did(r.log, /exile Hill Giant from op2's graveyard/), r.log.filter(s => /Crypt|exile/.test(s)));
});

// tw a192 g17: Arcum Dagsson ("{T}: Target artifact creature's controller sacrifices it. That player may search …") tapped with only our
// own Silver Myr: the AI aims it at opponents' artifact creatures only, so nothing was aimed and nothing happened
row('Arcum Dagsson: tapped only with an opponent\'s artifact creature to aim at', () => {
  const run = foe => turn(['Hill Giant', 'Arcum Dagsson', 'Silver Myr', 'Craw Wurm x40', 'Island x5'], ['Plains x30', 'Silver Myr'], (H, g) => {
    const a = H.put('me:Arcum Dagsson'); a.sick = false; H.put('me:Silver Myr'); for (let i = 0; i < 3; i++) H.put('me:Island');
    if (foe) H.put('op:Silver Myr'); }).log;
  const none = run(false), one = run(true);
  check('Arcum Dagsson: not tapped with only our own Myr', !did(none, /activate Arcum Dagsson/), none.filter(s => /Arcum/.test(s)));
  check("Arcum Dagsson: op's Silver Myr sacrificed", did(one, /targeting op's Silver Myr/) && did(one, /sacrifice Silver Myr/), one.filter(s => /Arcum|sacrifice|target/.test(s)));
});

// tw a193 g8: Chrome Dome ("{5}: Create a token that's a copy of another target artifact you control. That token gains haste. Sacrifice
// it at the beginning of the next end step"): two delayed triggers per token (the copy's own leave and the sacrifice effect's)
row('Chrome Dome: one delayed sacrifice per token copy', () => {
  const r = turn(['Hill Giant', 'Chrome Dome', 'Silver Myr', 'Craw Wurm x40', 'Island x8'], ['Plains x30'], (H, g) => {
    H.put('me:Chrome Dome'); H.put('me:Silver Myr'); for (let i = 0; i < 6; i++) H.put('me:Island'); });
  const n = r.log.filter(s => /Chrome Dome triggers \(delayed\)/.test(s)).length;
  check('Chrome Dome: the copy made, one delayed trigger, the token sacrificed', did(r.log, /create a token copy of Silver Myr/) && n === 1 && did(r.log, /sacrifice Silver Myr/), r.log.filter(s => /Chrome Dome|sacrifice/.test(s)));
});

// D4e audit (27 Dec): Ghost Vacuum ("{6}, {T}, Sacrifice this artifact: Put each creature card exiled with this artifact onto the
// battlefield under your control with a flying counter on it. Each of them is a 1/1 Spirit …") put back only the cards we own
row('Ghost Vacuum: every creature card it exiled comes back under our control', () => {
  const H = table(['Ghost Vacuum', 'Serra Angel'], ['Serra Angel', 'Plains x8']); const g = H.G('me');
  H.put('me:Ghost Vacuum'); H.put('op:Serra Angel', 'graveyard'); H.put('me:Serra Angel', 'graveyard'); g.phase = 'main1';
  for (const s of ['op:Serra Angel', 'me:Serra Angel']) { H.activate('me:Ghost Vacuum', 0, { aim: s }); H.ref('me:Ghost Vacuum').o.tapped = false; }
  H.activate('me:Ghost Vacuum', 1, { pool: ['C', 'C', 'C', 'C', 'C', 'C'] });
  const mine = g.bf.filter(o => o.def.name === 'Serra Angel');
  check('Ghost Vacuum: both Angels ours, 1/1 with a flying counter', mine.length === 2 && mine.every(o => { const c = g.chars(o); return c.power === 1 && c.toughness === 1 && (o.counters || {}).flying === 1; }) && !H.G('op').you.exile.length, [H.bf('me'), H.G('op').you.exile.map(o => o.def.name)]);
});

// D4e audit: Death Kiss ("Whenever a creature an opponent controls attacks one of your opponents, double its power until end of turn"):
// the trigger fired, the pump found no creature
row("Death Kiss: an opponent's attacker at another opponent has its power doubled", () => {
  const run = at => { const H = table(['Death Kiss'], ['Hill Giant', 'Plains x8']); H.put('me:Death Kiss'); H.put('op:Hill Giant'); H.turn('op', { attack: [['op:Hill Giant', at]] }); return [H.G('me').you.life, H.G('op2').you.life]; };
  const [, op2] = run('op2'), [me] = run('me');
  check('Death Kiss: 6 to op2, 3 to us', op2 === 34 && me === 37, [op2, me]);
});

// D4e audit: Shanid, Sleepers' Scourge ("Whenever you play a legendary land or cast a legendary spell, you draw a card and you lose 1
// life"): the land half was cut from the head
row("Shanid: playing a legendary land draws and loses 1 life", () => {
  const H = table(["Shanid, Sleepers' Scourge", 'Trenzalore Clocktower', 'Forest']); const g = H.G('me');
  H.put("me:Shanid, Sleepers' Scourge"); const n = g.you.hand.length, life = g.you.life;
  for (const nm of ['Trenzalore Clocktower', 'Forest']) { const o = H.put('me:' + nm, 'hand'); g.you.landsPlayed = 0; g.playLand(o); H.settle(); }
  check('Shanid: one draw, 1 life, for the Clocktower only', g.you.hand.length - n === 1 && g.you.life === life - 1, [g.you.hand.length - n, life - g.you.life]);
});

// mix172/174 (a1): "Whenever one or more creatures you control deal combat damage to a player" (Tadeas, Juniper Ascendant; Captain
// Janeway, Endgame's Officers): the subject's ", to a player" tail was unread, so every look at the subject (the pilot's attack
// weighing among them) was a gap and no creature fit
row('Tadeas / Captain Janeway: "one or more … you control, to a player" reads as the creature words alone', () => {
  for (const [nm, fit] of [['Tadeas, Juniper Ascendant', 'Grizzly Bears'], ['Captain Janeway, Endgame', 'Captain Janeway, Endgame'], ['Kaito, Cunning Infiltrator', 'Grizzly Bears']]) {
    const { H, g } = turn(['Savannah Lions', nm, 'Grizzly Bears', 'Forest x20'], ['Plains x8'], (H, g) => { H.put('me:' + nm); H.put('me:Grizzly Bears'); });
    const src = g.bf.find(o => o.def.name === nm), a = src.def.abilities.find(x => x.trigger && x.trigger.event === 'deal_combat_damage');
    const ok = F.matches(g, a.trigger.subject, g.bf.find(o => o.def.name === fit), src) !== false;
    check(`${nm}: its own kind of creature fits the subject, no gap`, ok && !H.skips().length, [ok, H.skips()]);
  }
});

// mix17x (a1): Glimpse of Tomorrow ("Shuffle all permanents you own into your library, then reveal that many cards from the top of your
// library. Put all non-Aura permanent cards revealed this way onto the battlefield …"): "that many" had no count, the reveal was a gap
row('Glimpse of Tomorrow: "that many" is the number of permanents shuffled in', () => {
  const H = table(['Grizzly Bears', 'Glimpse of Tomorrow', 'Hill Giant x3', 'Forest x20'], ['Plains x8']); const g = H.G('me');
  g.you.library.filter(o => !o.def.isPermanent).forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Forest', 3); H.put('me:Hill Giant'); const lib = g.you.library.length;
  H.cast('me:Glimpse of Tomorrow', { mode: 'free' });
  check('Glimpse: four in, four revealed and back, no gap', g.bf.length === 4 && g.you.library.length === lib && did(H.log(/./, 40), /reveals 4 cards/) && !H.skips().length, [H.bf('me'), g.you.library.length - lib, H.skips()]);
});

// mix17x (a1): Rubble Rouser ("{T}, Exile a card from your graveyard: Add {R}. When you do, this creature deals 1 damage to each
// opponent."): a mana ability with a reflexive trigger (605.1a, 603.12) was blocked as unmodelled; it now pays a spell and pings
row('Rubble Rouser: its mana pays a spell, exiles the graveyard card, and its reflexive trigger hits each opponent', () => {
  const H = table(['Savannah Lions', 'Rubble Rouser', 'Hill Giant', 'Mountain x20']); const g = H.G('me');
  const r = H.put('me:Rubble Rouser'); puts(H, 'me', 'Mountain', 3); const gb = H.put('me:Mountain', 'graveyard');
  const l0 = [H.G('op').you.life, H.G('op2').you.life];
  H.cast('me:Hill Giant', { noMana: true });
  check('Rubble Rouser: Hill Giant cast off three Mountains and the Rouser, the graveyard Mountain exiled, 1 to each opponent, no gap',
    H.bf('me').includes('Hill Giant') && r.tapped && gb.zone === 'exile' && H.G('op').you.life === l0[0] - 1 && H.G('op2').you.life === l0[1] - 1 && !H.skips().length,
    [H.bf('me'), gb.zone, H.G('op').you.life - l0[0], H.G('op2').you.life - l0[1], H.skips()]);
});

// mix190 g44 (a1): a game of 300 Scute Swarms stalled for half an hour asking Brawn's graveyard condition ("As long as this card is in
// your graveyard and you control a Forest, creatures you control have trample") once for each creature at each look; it is the same
// for all of them, worked out once per epoch (Game#_staticCond _boardOnly, marked in cards.js)
row('Brawn: its graveyard condition is asked once for all the creatures it covers, and still follows the Forest', () => {
  const ns = ['Centaur Courser', 'Craw Wurm', 'Elvish Warrior', 'Grizzly Bears', 'Hill Giant', 'Memnite', 'Goblin Piker'];
  const H = table(['Savannah Lions', 'Brawn'].concat(ns, ['Forest x20'])); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); const fo = H.put('me:Forest'); const b = H.put('me:Brawn', 'graveyard'); const cs = ns.map(x => H.put('me:' + x));
  const orig = F.condition; let n = 0; F.condition = function (gg, c, ctx) { if (ctx && ctx.src === b) n++; return orig.apply(this, arguments); };
  let tr = 0; try { if (g.dirty) g.dirty(); tr = cs.filter(o => g.chars(o).keywords.has('trample')).length; } finally { F.condition = orig; }
  g.move(fo, 'graveyard'); if (g.dirty) g.dirty(); const after = cs.filter(o => g.chars(o).keywords.has('trample')).length;
  check('Brawn: seven creatures trample, one condition asked; none once the Forest is gone', tr === 7 && n === 1 && after === 0, [tr, n, after]);
});

// ── D4f audit (27 Dec): five 50-card audits, 25 cards that played wrong, every one silent ──
const seat = (decks, ai) => mk(Object.assign({ op: ['Plains x8'], op2: ['Plains x8'] }, decks), { ai: !!ai, cards });
const topOf = (H, s) => { const [st] = s.split(':'); const g = H.G(st); const o = H.find(s, ['library']); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
const tapped = (H, s) => !!(H.ref(s).o && H.ref(s).o.tapped);

row("D4f K't'inga: a Spacecraft that is a creature stations with the tapped creature's power", () => {
  const k = "me:K't'inga-Class Battle Cruiser"; const H = seat({ me: ["K't'inga-Class Battle Cruiser", 'Hill Giant'] }); H.put('me:Hill Giant'); H.put(k); H.ref(k).o.counters = { charge: 4 }; const g = H.G('me'); g.phase = 'main1'; g.dirty();
  H.activate(k, 0, {}); check("K't'inga: 4 + 3 charge", H.ctr(k, 'charge') === 7, H.ctr(k, 'charge'));
});
row("D4f This Town Ain't Big Enough: an opponent's permanent can be aimed at; the AI's {3} cut needs its own target", () => {
  const H = seat({ me: ["This Town Ain't Big Enough", 'Hill Giant'], op: ['Serra Angel', 'Hill Giant'] }); H.put('me:Hill Giant'); H.put('op:Serra Angel'); H.put('op:Hill Giant');
  H.ans = { targets: ['Serra Angel'] }; H.cast("me:This Town Ain't Big Enough");
  check('This Town: the Angel returned', !H.bf('op').includes('Serra Angel') && H.bf('me').includes('Hill Giant'), [H.bf('me'), H.bf('op')]);
  const H2 = seat({ me: ["This Town Ain't Big Enough", 'Hill Giant'], op: ['Serra Angel'] }, true); H2.put('me:Hill Giant'); H2.put('op:Serra Angel'); const g = H2.G('me'); const ob = H2.put("me:This Town Ain't Big Enough", 'hand'); g.you.pool.push('U', 'C');
  const i = g.castable(ob, 'hand'); if (i) { g.cast(ob, i); H2.settle(); }
  const cut = H2.bf('op').includes('Serra Angel') ? 0 : 1, ownGone = !H2.bf('me').includes('Hill Giant');
  check('This Town: for 2, the Angel goes only with our own Giant', !cut || ownGone, [H2.bf('me'), H2.bf('op')]);
});
row('D4f Cone of Flame: the AI deals 1, 2 and 3 to three different targets', () => {
  const H = seat({ me: ['Cone of Flame'], op: ['Hill Giant', 'Grizzly Bears'] }, true); H.put('op:Hill Giant'); H.put('op:Grizzly Bears'); const l0 = H.G('op').you.life; H.cast('me:Cone of Flame');
  check('Cone of Flame: op lost at most 3', l0 - H.G('op').you.life <= 3, [H.life(), H.bf('op')]);
});
row("D4f Phantom Wings: sacrificing the Aura returns the creature it enchanted", () => {
  const H = seat({ me: ['Phantom Wings'], op: ['Hill Giant'] }); H.put('op:Hill Giant'); H.cast('me:Phantom Wings', { aim: 'op:Hill Giant' }); H.activate('me:Phantom Wings', 0, {});
  check('Phantom Wings: the Giant in its owner\'s hand', H.z('op', 'hand').includes('Hill Giant') && !H.bf('op').includes('Hill Giant'), [H.bf('op'), H.z('op', 'hand')]);
});
row('D4f Everybody Lives!: every creature and every player gains hexproof', () => {
  const H = seat({ me: ['Hill Giant'], op: ['Everybody Lives!', 'Serra Angel'] }, true); H.put('me:Hill Giant'); H.put('op:Serra Angel');
  let k1, k2, p1; H.turn('me', { main1: () => { H.cast('op:Everybody Lives!', { keepTurn: true }); k1 = H.kws('me:Hill Giant'); k2 = H.kws('op:Serra Angel'); p1 = H.G('me').playerHexproof(H.G('op2')); } });
  check('Everybody Lives!: both creatures hexproof, we hexproof', [k1, k2].every(k => (k || []).includes('hexproof')) && p1, [k1, k2, p1]);
});
row("D4f Zealous Display: cast on another player's turn, our creatures untap", () => {
  const H = seat({ me: ['Zealous Display', 'Hill Giant'] }); H.put('me:Hill Giant'); H.ref('me:Hill Giant').o.tapped = true; H.G('me').dirty();
  let t; H.turn('op', { main1: () => { H.cast('me:Zealous Display', { keepTurn: true }); t = tapped(H, 'me:Hill Giant'); } });
  check('Zealous Display: the Giant untapped', t === false, t);
});
row('D4f Oath of Scholars: the oath draws three for its controller only', () => {
  const H = seat({ me: ['Oath of Scholars'], op: ['Opt x4'] }, true); H.put('me:Oath of Scholars'); for (let i = 0; i < 4; i++) H.put('op:Opt', 'hand');
  const g = H.G('me'); g.you.hand.slice().forEach(o => g.move(o, 'library')); H.turn('me', {});
  check('Oath of Scholars: we hold 4, op 4, op2 none', g.you.hand.length === 4 && H.z('op', 'hand').length === 4 && H.z('op2', 'hand').length === 0, [g.you.hand.length, H.z('op', 'hand').length, H.z('op2', 'hand').length]);
});
row("D4f Rosecot Knight: no counter when a card was put into the hand", () => {
  const H = seat({ me: ['Rosecot Knight', 'Sol Ring'] }); topOf(H, 'me:Sol Ring'); H.cast('me:Rosecot Knight');
  check('Rosecot Knight: Sol Ring taken, no counter', H.z('me', 'hand').includes('Sol Ring') && !H.ctr('me:Rosecot Knight'), [H.z('me', 'hand'), H.ctr('me:Rosecot Knight')]);
});
row('D4f Venat: the printed 3/3', () => {
  const H = seat({ me: ['Venat, Heart of Hydaelyn // Hydaelyn, the Mothercrystal'] }); H.put('me:Venat, Heart of Hydaelyn');
  check('Venat: 3/3', H.pt('me:Venat, Heart of Hydaelyn') === '3/3', H.pt('me:Venat, Heart of Hydaelyn'));
});
row('D4f Jeska: with no commander casts she dies to 0 loyalty', () => {
  const H = seat({ me: ['Jeska, Thrice Reborn'] }, true); H.G('me').you.commanderCasts = 0; H.cast('me:Jeska, Thrice Reborn');
  check('Jeska: in the graveyard', !H.bf('me').includes('Jeska, Thrice Reborn'), H.bf('me'));
});
row('D4f Cryptbreaker: "Tap three untapped Zombies you control" pays with Zombies', () => {
  const H = seat({ me: ['Cryptbreaker', 'Opt'] }); H.put('me:Cryptbreaker'); const g = H.G('me'); g.phase = 'main1';
  for (let i = 0; i < 2; i++) { H.put('me:Opt', 'hand'); for (const o of g.bf) { o.tapped = false; o.sick = false; } g.dirty(); H.activate('me:Cryptbreaker', 0, { pool: ['C', 'B'] }); }
  for (const o of g.bf) { o.tapped = false; o.sick = false; } g.dirty(); const h = g.you.hand.length; const r = H.activate('me:Cryptbreaker', 1, {});
  check('Cryptbreaker: the draw ability activated', !!r && g.you.hand.length === h + 1, [r, g.you.hand.length - h, H.bf('me')]);
});
row('D4f Silkguard: one +1/+1 counter on each of up to X targets', () => {
  const H = seat({ me: ['Silkguard', 'Hill Giant', 'Goblin Piker'] }); H.put('me:Hill Giant'); H.put('me:Goblin Piker');
  H.ans = { targets: ['Hill Giant', 'Goblin Piker'] }; H.cast('me:Silkguard', { x: 2 });
  check('Silkguard: one counter each, hexproof', H.ctr('me:Hill Giant') === 1 && H.ctr('me:Goblin Piker') === 1 && H.kws('me:Hill Giant').includes('hexproof'), [H.ctr('me:Hill Giant'), H.ctr('me:Goblin Piker'), H.kws('me:Hill Giant')]);
});
row('D4f Selfless Squire: prevented combat damage gives it counters', () => {
  const H = seat({ me: ['Selfless Squire'], op: ['Hill Giant'] }); H.put('op:Hill Giant');
  H.turn('op', { main1: () => H.cast('me:Selfless Squire', { keepTurn: true }), attack: [['op:Hill Giant', 'me']] });
  check('Selfless Squire: 3 counters, no damage', H.ctr('me:Selfless Squire') === 3 && H.G('me').you.life === 40, [H.ctr('me:Selfless Squire'), H.G('me').you.life]);
});
row('D4f Stay Hidden, Stay Silent: one manifest dread; the creature keeps attacking', () => {
  const H = seat({ me: ['Stay Hidden, Stay Silent'], op: ['Serra Angel'] }); H.put('op:Serra Angel'); H.cast('me:Stay Hidden, Stay Silent', { aim: 'op:Serra Angel' });
  const g = H.G('me'); g.phase = 'main1'; const n = g.bf.length; H.activate('me:Stay Hidden, Stay Silent', 0, { pool: ['U', 'U', 'C', 'C', 'C', 'C'] });
  check('Stay Hidden: one card manifested', g.bf.length - n <= 1, [H.bf('me')]);
});
row('D4f Slumbering Trudge: enters with three minus X stun counters', () => {
  const H = seat({ me: ['Slumbering Trudge'] }); H.cast('me:Slumbering Trudge', { x: 1 });
  check('Slumbering Trudge: 2 stun, tapped', H.ctr('me:Slumbering Trudge', 'stun') === 2 && tapped(H, 'me:Slumbering Trudge'), H.ctr('me:Slumbering Trudge', 'stun'));
});
row("D4f Zahur: \"Max speed\" needs speed 4", () => {
  const H = seat({ me: ["Zahur, Glory's Past", 'Hill Giant'] }, true); H.put("me:Zahur, Glory's Past"); H.put('me:Hill Giant'); const g = H.G('me'); g.you.speed = 1;
  g.destroy(H.ref('me:Hill Giant').o); H.settle();
  check('Zahur: no Zombie at speed 1', !H.bf('me').some(n => /Zombie/.test(n)), H.bf('me'));
});
row("D4f Assault Suit: the equipped creature can't be sacrificed", () => {
  const H = seat({ me: ['Assault Suit', 'Hill Giant'], op: ["Chainer's Edict"] }, true); H.put('me:Assault Suit'); H.put('me:Hill Giant'); H.G('me').phase = 'main1';
  H.activate('me:Assault Suit', 0, { pool: ['C', 'C', 'C'], aim: 'me:Hill Giant' }); H.cast("op:Chainer's Edict", { aim: 'player:me' });
  check('Assault Suit: the Giant stays', H.bf('me').includes('Hill Giant'), H.bf('me'));
});
row('D4f Triple Triad: the others only below our own card\'s mana value', () => {
  const H = seat({ me: ['Triple Triad', 'Hill Giant'], op: ['Goblin Piker'], op2: ['Angel of Serenity'] }, true); H.put('me:Triple Triad'); ['me:Hill Giant', 'op:Goblin Piker', 'op2:Angel of Serenity'].forEach(t => topOf(H, t));
  const ok = {}; H.turn('me', { main1: () => { const g = H.G('me'); for (const n of ['Angel of Serenity', 'Goblin Piker']) { const o = g.you.exile.find(x => x.def.name === n); ok[n] = !!(o && g.castable(o, 'exile')); } } });
  check('Triple Triad: Piker yes, Angel no', ok['Goblin Piker'] && !ok['Angel of Serenity'], ok);
});
row('D4f Birthing Ritual: a creature with mana value up to 1 plus the sacrificed one\'s', () => {
  const H = seat({ me: ['Birthing Ritual', 'Hill Giant', 'Serra Angel', 'Angel of Serenity'] }); H.ans = { yesno: true, choose: ['Hill Giant', 'Serra Angel'] }; H.put('me:Birthing Ritual'); H.put('me:Hill Giant');
  ['me:Serra Angel', 'me:Angel of Serenity'].forEach(s => topOf(H, s)); H.turn('me', {});
  check('Birthing Ritual: Serra Angel put in, not Serenity', H.bf('me').includes('Serra Angel') && !H.bf('me').includes('Angel of Serenity'), H.bf('me'));
});
row('D4f Retreat to Coralhelm: "tap or untap" can untap', () => {
  const H = seat({ me: ['Retreat to Coralhelm', 'Hill Giant'] }); H.put('me:Retreat to Coralhelm'); H.put('me:Hill Giant'); H.ref('me:Hill Giant').o.tapped = true;
  H.ans = { modes: 0, mode: 0, yesno: true }; H.aim(H.G('me'), 'me:Hill Giant'); H.put('me:Island');
  check('Retreat to Coralhelm: the Giant untapped', !tapped(H, 'me:Hill Giant'), H.asked.slice(-3));
});
row('D4f Cryoclasm: a Plains alone is a target', () => {
  const H = seat({ me: ['Cryoclasm'], op: [] }); H.put('op:Plains'); H.put('op:Forest'); H.cast('me:Cryoclasm', { aim: 'op:Plains' });
  check('Cryoclasm: the Plains destroyed, 3 to op', !H.bf('op').includes('Plains') && H.G('op').you.life === 37, [H.bf('op'), H.G('op').you.life]);
});
row("D4f Mycosynth Golem: granted affinity is {1} per artifact", () => {
  const H = seat({ me: ['Mycosynth Golem', 'Ornithopter', 'Juggernaut', 'Memnite', "Tormod's Crypt", 'Steel Wall'] }); for (const c of ['Ornithopter', 'Memnite', "Tormod's Crypt", 'Steel Wall', 'Mycosynth Golem']) H.put('me:' + c);
  const g = H.G('me'); const j = H.put('me:Juggernaut', 'hand'); g.you.pool.length = 0;
  check('Mycosynth Golem: Juggernaut for 0 with five artifacts', !!g.castable(j, 'hand'), g.bf.map(o => o.def.name));
});
row('D4f Athreos: a creature with a coin counter exiled comes back', () => {
  const H = seat({ me: ['Athreos, Shroud-Veiled', 'Hill Giant'], op: ['Swords to Plowshares'] }); H.put('me:Athreos, Shroud-Veiled'); H.put('me:Hill Giant');
  H.ref('me:Hill Giant').o.counters = { coin: 1 }; H.cast('op:Swords to Plowshares', { aim: 'me:Hill Giant' });
  check('Athreos: the Giant back', H.bf('me').includes('Hill Giant'), [H.bf('me'), H.z('me', 'exile')]);
});
row("D4f Jace's Mindseeker: a milled instant of an opponent's can be cast", () => {
  const H = seat({ me: ["Jace's Mindseeker"], op: ['Lightning Bolt x5'] }); const g = H.G('op'); for (const b of g.you.library.filter(o => /Bolt/.test(o.def.name))) { g.you.library.splice(g.you.library.indexOf(b), 1); g.you.library.unshift(b); }
  H.ans = { yesno: true }; const l = H.life(); H.cast("me:Jace's Mindseeker", { aim: 'player:op' });
  check("Jace's Mindseeker: a Bolt cast", H.log(/cast Lightning Bolt/, 20).length > 0, [l, H.life(), H.log(/Mindseeker|Bolt/, 6)]);
});
row('D4f Mystical Dispute: {2} less against a blue spell', () => {
  const H = seat({ me: ['Air Elemental'], op: ['Mystical Dispute'] }); H.respondWith('op', 'Mystical Dispute'); H.cast('me:Air Elemental', { pool: ['U', 'U', 'C', 'C', 'C'] });
  check('Mystical Dispute: cast for 1 against Air Elemental', H.log(/cast Mystical Dispute for 1/, 20).length > 0, H.log(/Dispute/, 4));
});

// card lock (27 Dec, edhrec-wilhelt-zombies): Crowded Crypt ("Whenever a creature you control dies, put a corpse counter on this
// artifact. {4}{B}{B}, {T}, Sacrifice this artifact: Create a 2/2 black Zombie creature token with decayed for each corpse counter"):
// the deck check stopped reaching it once "Tap three untapped Zombies" costs were read (D4f Cryptbreaker)
row("Crowded Crypt: a corpse counter per death, then a decayed Zombie for each", () => {
  const H = seat({ me: ["Crowded Crypt", "Hill Giant", "Goblin Piker"] }, true); H.put("me:Crowded Crypt"); const g = H.G("me"); g.phase = "main1";
  for (const n of ["Hill Giant", "Goblin Piker"]) { H.put("me:" + n); g.destroy(H.ref("me:" + n).o); H.settle(); }
  const c = H.ctr("me:Crowded Crypt", "corpse"); H.activate("me:Crowded Crypt", 0, { pool: ["B", "B", "C", "C", "C", "C"] });
  const z = g.bf.filter(o => o.def.name === "Zombie");
  check("Crowded Crypt: 2 corpse counters, 2 Zombie tokens with decayed, the Crypt gone", c === 2 && z.length === 2 && z.every(o => g.hasKw(o, "decayed")) && !H.bf("me").includes("Crowded Crypt"), [c, H.bf("me")]);
});

console.log('"Whenever one or more creatures you control deal combat damage to one or more players"; "If you don\'t have a full party" (a1)');
row('The Destined Thief (mix211 g40)', () => {
  const r = turn(['Savannah Lions', 'The Destined Thief', 'Island x30'], null, (H, g) => { H.put('me:The Destined Thief').sick = false; });
  check('the unblockable Thief hits: its trigger draws a card and discards a card, no gap', did(r.log, /The Destined Thief triggers \(deal_combat_damage\)/) && r.g.you.graveyard.length === 1 && r.H.skips().length === 0, [r.H.skips(), r.g.you.graveyard.map(o => o.def.name), r.log.filter(s => /attack|Thief|discard/.test(s))]);
});

// a4 (unread text): "One or two target creatures you control each deal damage equal to their power to target creature an opponent
// controls" (Common Goal) was "damage not read: source: one or two target creatures you control each" and did nothing
row('Common Goal: one or two of mine each deal their power', () => {
  for (const two of [false, true]) {
    const H = seat({ me: ['Common Goal', 'Hill Giant', 'Grizzly Bears'], op: ['Craw Wurm'] }, true);
    H.put('me:Hill Giant'); if (two) H.put('me:Grizzly Bears'); H.put('op:Craw Wurm');
    H.cast('me:Common Goal');
    const w = H.ref('op:Craw Wurm').o;
    check(`two sources ${two}: ${two ? 'the Wurm (6/4) dies to 3 + 2' : 'the Giant deals 3 to the Wurm'}, no gap`, (two ? !w : !!w && w.damage === 3) && H.skips().length === 0, [H.bf('op'), w && w.damage, H.skips()]);
  }
});

// a4 (mix208 g43: Zimone turned face up under Trail of Mystery, no +2/+2): "Whenever a permanent you control is turned face up, if it's a
// creature, it gets +2/+2 until end of turn": the intervening "if" hid that "it" is the permanent turned up (read/pump.js evtIt)
row('Trail of Mystery: the creature turned face up gets +2/+2', () => {
  const H = seat({ me: ['Trail of Mystery', 'Ainok Tracker'] }, true); const g = H.G('me');
  H.put('me:Trail of Mystery'); const at = H.put('me:Ainok Tracker'); g.putFaceDown(at, 'morph'); H.settle();
  g.turnFaceUp(at, 'morph'); H.settle();
  check('Ainok Tracker (3/3) is 5/5, no gap', H.pt('me:Ainok Tracker') === '5/5' && H.skips().length === 0, [H.pt('me:Ainok Tracker'), H.skips()]);
});

// a4 (mix207 g10: Urabrask's Forge's Horror "dies: its toughness is 0"): a token printed "X/1" (one side X, the other a number) was
// read as no size at all and made 0/0; read/create_token.js reads the printed side (rd.pt.p / rd.pt.t) and X for the other
row("Urabrask's Forge / Purphoros's Intervention: an X/1 token is X/1", () => {
  { const H = seat({ me: ["Urabrask's Forge"] }, true); const g = H.G('me'); H.put("me:Urabrask's Forge");
    let pt = null; H.turn('me', { main2: () => { const t = g.bf.find(o => o.def.name === 'Phyrexian Horror'); pt = t ? g.chars(t).power + '/' + g.chars(t).toughness : null; } });
    check("Urabrask's Forge: a 1/1 Horror after combat (one oil counter), sacrificed at the end step, no gap", pt === '1/1' && !H.bf('me').includes('Phyrexian Horror') && H.ctr("me:Urabrask's Forge", 'oil') === 1 && H.skips().length === 0, [pt, H.bf('me'), H.skips()]); }
  { const H = seat({ me: ["Purphoros's Intervention"] }, true); const g = H.G('me');
    H.cast("me:Purphoros's Intervention", { x: 4, modes: [0] }); const t = g.bf.find(o => o.def.name === 'Elemental');
    check("Purphoros's Intervention X=4: a 4/1 Elemental", !!t && g.chars(t).power === 4 && g.chars(t).toughness === 1, [H.bf('me'), t && g.chars(t).power]); }
});

// a4 (mix204 g8: Iron Spider's "{T}: Put a +1/+1 counter on each artifact creature and/or Vehicle you control" put none on its own artifact
// creatures): "<card type> and/or <subtype>" was matched as the subtype only (filter.js interpretText); Born to Drive's "for each
// creature and/or Vehicle you control" counted only the Vehicles
row('Iron Spider / Born to Drive: "artifact creature and/or Vehicle", "creature and/or Vehicle" is either one', () => {
  { const H = seat({ me: ['Iron Spider, Stark Upgrade', 'Ornithopter', "Smuggler's Copter", 'Hill Giant'] }, true);
    for (const n of ['Iron Spider, Stark Upgrade', 'Ornithopter', "Smuggler's Copter", 'Hill Giant']) H.put('me:' + n);
    H.activate('me:Iron Spider, Stark Upgrade', 0);
    const c = ['Iron Spider, Stark Upgrade', 'Ornithopter', "Smuggler's Copter", 'Hill Giant'].map(n => H.ctr('me:' + n));
    check('Iron Spider: a counter on itself, Ornithopter and the Copter, none on Hill Giant', c.join() === '1,1,1,0', c); }
  { const H = seat({ me: ['Born to Drive', "Smuggler's Copter", 'Hill Giant', 'Silvercoat Lion'] }, true);
    for (const n of ["Smuggler's Copter", 'Hill Giant', 'Silvercoat Lion']) H.put('me:' + n);
    H.cast('me:Born to Drive', { aim: 'me:Hill Giant' });
    check('Born to Drive on Hill Giant: +3/+3 (two creatures and a Vehicle)', H.pt('me:Hill Giant') === '6/6', [H.pt('me:Hill Giant'), H.skips()]); }
});

// a4 (noop scan: Ritual of the Returned's and Broken Visage's Zombie / Spirit, Mordenkainen's Dog Illusion died as 0/0): a */* token
// sized "equal to that card's / that creature's power and toughness" (the effect's words or the token's) and "each equal to twice
// the number of": cards.js tokenDef ptOfThat / starPT, read/create_token.js rd.ptOfThat, effects.js makeTokens
row("Ritual of the Returned / Broken Visage / Mordenkainen: a */* token's size is read", () => {
  { const H = seat({ me: ['Ritual of the Returned', 'Hill Giant'] }, true); const g = H.G('me'); g.move(H.find('me:Hill Giant'), 'graveyard');
    H.cast('me:Ritual of the Returned'); const t = g.bf.find(o => o.isToken && o.def.name === 'Zombie');
    check('Ritual of the Returned: a 3/3 Zombie for the exiled Hill Giant', !!t && g.chars(t).power === 3 && g.chars(t).toughness === 3 && H.skips().length === 0, [H.bf('me'), H.skips()]); }
  { const H = seat({ me: ['Broken Visage'], op: ['Hill Giant'] }, true); const g = H.G('me'); H.put('op:Hill Giant'); H.ref('op:Hill Giant').o.attacking = true;
    H.cast('me:Broken Visage', { aim: 'op:Hill Giant' }); const t = g.bf.find(o => o.isToken && o.def.name === 'Spirit');
    check('Broken Visage: Hill Giant destroyed, a 3/3 Spirit', !!t && g.chars(t).power === 3 && g.chars(t).toughness === 3 && !H.bf('op').includes('Hill Giant'), [H.bf('me'), H.bf('op'), H.skips()]); }
  { const H = seat({ me: ['Mordenkainen', 'Plains', 'Plains', 'Plains'] }, true); const g = H.G('me'); H.put('me:Mordenkainen'); H.ref('me:Mordenkainen').o.counters = { loyalty: 5 };
    for (let i = 0; i < 3; i++) H.put('me:Plains', 'hand'); const h = g.you.hand.length;
    H.activate('me:Mordenkainen', 1, { loyalty: true }); const t = g.bf.find(o => o.isToken && o.def.name === 'Dog Illusion');
    check('Mordenkainen +1: a Dog Illusion twice the hand size', h > 0 && !!t && g.chars(t).power === 2 * g.you.hand.length, [h, H.bf('me'), t && g.chars(t).power]); }
});

// a4 (noop scan: Soul Separator made two copies of the card and no Zombie): a create_token with no words of its own beside a
// copy_permanent was read as the copy sentence again (read/create_token.js copyBeside)
row("Soul Separator: a 1/1 flying Spirit copy and a Zombie the card's size", () => {
  const H = seat({ me: ['Soul Separator', 'Hill Giant'] }, true); const g = H.G('me'); H.put('me:Soul Separator'); g.move(H.find('me:Hill Giant'), 'graveyard');
  H.activate('me:Soul Separator', 0, { pool: ['C', 'C', 'C', 'C', 'C'] });
  const cp = g.bf.find(o => o.isToken && o.def.name === 'Hill Giant'), z = g.bf.find(o => o.isToken && o.def.name === 'Zombie');
  check('a Hill Giant copy 1/1 with flying and a 3/3 Zombie', !!cp && g.chars(cp).power === 1 && g.chars(cp).keywords.has('flying') && !!z && g.chars(z).power === 3 && g.chars(z).toughness === 3 && g.bf.filter(o => o.isToken).length === 2, [H.bf('me'), H.skips()]);
});

// a4 (mix241 g24: Nemata, Primeval Warden triggered eleven times and made no Saproling): a die-to-exile replacement's "When you do, create
// …" rider (read/replacement.js riderEffects) kept the reflexive mark of its ability (rdReflex) and waited for a "did" that never came
row('Nemata, Primeval Warden: an opponent\'s creature that would die is exiled, and we get a Saproling', () => {
  const H = seat({ me: ['Nemata, Primeval Warden', 'Lightning Bolt'], op: ['Grizzly Bears', 'Hill Giant'] }, true); const g = H.G('me');
  H.put('me:Nemata, Primeval Warden'); H.put('op:Hill Giant'); H.cast('me:Lightning Bolt', { aim: 'op:Hill Giant' }); H.settle();
  check('Hill Giant exiled, one 1/1 Saproling', H.G('op').you.exile.some(o => o.def.name === 'Hill Giant') && g.bf.filter(o => o.isToken && o.def.name === 'Saproling').length === 1 && H.skips().length === 0, [H.bf('me'), H.skips()]);
});

// a4 (mix192 g2: Hikari, Twilight Guardian exiled itself as a commander, went to the command zone and never came back): a return "at the
// beginning of the next end step" filed with the condition "If you do" or "at the beginning of the next end step" leaves the AI's
// commander in exile for it (read/exile.js backLater, 903.9a)
row('Hikari / Glimmerpoint Stag: a commander exiled to come back at the end step stays in exile and comes back', () => {
  { const H = seat({ me: ['Hikari, Twilight Guardian', 'Karlov of the Ghost Council'] }, true); const g = H.G('me'), hk = H.find('me:Hikari, Twilight Guardian');
    H.put('me:Hikari, Twilight Guardian'); hk.isCommander = true; g.commander = hk; H.cast('me:Karlov of the Ghost Council', { pool: ['W', 'B'] });
    const z1 = hk.zone; H.turn('me', {});
    check('Hikari: in exile after the Spirit spell, back on the battlefield after the end step', z1 === 'exile' && hk.zone === 'battlefield', [z1, hk.zone]); }
  { const H = seat({ me: ['Glimmerpoint Stag'] }, true); const g = H.G('me'), cmd = g.commander;
    g.move(cmd, 'battlefield'); H.aim(g, cmd); H.put('me:Glimmerpoint Stag'); const z1 = cmd.zone; H.turn('me', {});
    check('Glimmerpoint Stag on our commander: in exile, then back', z1 === 'exile' && cmd.zone === 'battlefield', [cmd.def.name, z1, cmd.zone]); }
});

row('a two-faced card a deck names by its front face is verified by its full name: Lodestone Needle crafted into Guidestone Compass (mix191 g30)', () => {
  const H = mk({ me: ['Lodestone Needle', 'Plains x8'], op: ['Plains x8'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const o = g.you.library.concat(g.you.hand).find(x => x.def.name === 'Lodestone Needle');
  g.audit(o); g.audit({ def: o.def.backDef });
  check('no "not yet verified" gap for the Compass', !H.skips().some(s => /not yet verified/.test(s)), H.skips());
});
// a3 (rules scan, 27 Dec): fight damage skipped the damage replacements (Game#modDamage) that a damage effect and combat damage get:
// Hill Giant fighting under Fiery Emancipation dealt 3, not 9; Torbran fighting dealt 2, not 4 (all creature-to-creature hits outside
// combat: fights, a pack's bite, Ezuri's Predation tokens)
row('Prey Upon under Fiery Emancipation / Torbran: the fight damage is replaced', () => {
  for (const mod of ['Fiery Emancipation', 'Torbran, Thane of Red Fell', null]) {
    const H = seat({ me: ['Prey Upon', 'Hill Giant'].concat(mod ? [mod] : []), op: ['Craw Wurm'] });
    if (mod) H.put('me:' + mod); H.put('me:Hill Giant'); H.put('op:Craw Wurm');
    H.cast('me:Prey Upon');
    const w = H.ref('op:Craw Wurm').o;
    check(`${mod || 'no replacement'}: Craw Wurm ${mod ? 'dies' : 'survives with 3 damage'}`, mod ? !H.bf('op').includes('Craw Wurm') : !!w && w.damage === 3, [H.bf('op'), w && w.damage, H.log(/fights/, 2)]);
  }
});

// a3 (rules scan, 27 Dec): the monarch or the player with the initiative going out kept it, so no one was the monarch for the rest of
// the game (724.4, 725.4: the active player takes it; the next player in turn order when the one leaving is the active player)
row('the monarch and the initiative pass on when their player leaves the game', () => {
  for (const own of [false, true]) {
    const H = seat({ me: ['Lightning Bolt'] }); const t = H.G('me').table, leaver = own ? H.G('me') : H.G('op'), heir = own ? H.G('op') : H.G('me');
    t.active = H.G('me'); leaver.becomeMonarch(); t.initiative = leaver;
    leaver.you.life = 0; H.settle();
    check(`${own ? 'the active player' : 'another player'} leaves: ${heir.name} is the monarch and has the initiative`, leaver.eliminated && !!heir.you.monarch && t.initiative === heir && t.games.filter(g => g.you.monarch).length === 1, [t.games.map(g => g.name + ':' + !!g.you.monarch + ':' + g.eliminated), t.initiative && t.initiative.name]);
  }
});

// a3 (rules scan, 27 Dec): a creature that regenerated stayed in the attackers / the blocks, so after a first-strike step it still dealt
// its regular combat damage (701.19c: regenerating removes it from combat)
row('River Boa regenerating from first-strike damage deals no regular damage', () => {
  for (const side of ['attacker', 'blocker']) {
    const H = seat(side === 'attacker' ? { me: ['River Boa'], op: ['White Knight'] } : { me: ['White Knight'], op: ['River Boa'] });
    const boa = side === 'attacker' ? 'me:River Boa' : 'op:River Boa', wk = side === 'attacker' ? 'op:White Knight' : 'me:White Knight';
    H.put(boa); H.put(wk);
    const act = () => H.activate(boa, 0, { pool: ['G'], keepTurn: true });
    if (side === 'attacker') H.turn('me', { main1: act, attack: [['me:River Boa', 'op']] }, { op: { blocks: { 'op:White Knight': 'me:River Boa' } } });
    else H.turn('me', { main1: act, attack: [['me:White Knight', 'op']] }, { op: { blocks: { 'op:River Boa': 'me:White Knight' } } });
    check(`${side}: River Boa regenerates and White Knight lives`, H.bf(boa.split(':')[0]).some(x => /River Boa/.test(x)) && H.bf(wk.split(':')[0]).some(x => /White Knight/.test(x)), [H.bf('me'), H.bf('op'), H.log(/regenerat|removed from combat/, 3)]);
  }
});

// a3 (rules scan, 27 Dec; mix232 g2): a commander destroyed while Rest in Peace / The Darkness Crystal / Kalitas exiled it instead stayed in
// exile for the rest of the game (903.9a: its owner may move it to the command zone)
row('a destroyed commander exiled instead goes back to the command zone', () => {
  for (const rep of ['Rest in Peace', 'Kalitas, Traitor of Ghet', null]) {
    const mine = rep === 'Kalitas, Traitor of Ghet';
    const H = seat({ me: ['Murder'].concat(mine ? [rep] : []), op: ['Hill Giant'].concat(rep && !mine ? [rep] : []) });
    H.find('op:Hill Giant').isCommander = true;
    if (rep) H.put((mine ? 'me:' : 'op:') + rep); H.put('op:Hill Giant');
    H.cast('me:Murder', { aim: 'op:Hill Giant' });
    check(`${rep || 'no replacement'}: Hill Giant in the command zone`, H.z('op', 'command').includes('Hill Giant') && !H.z('op', 'exile').includes('Hill Giant'), [H.z('op', 'command'), H.z('op', 'exile'), H.z('op', 'graveyard')]);
  }
});

// a3 (rules scan, 27 Dec): a commander killed by damage went straight to the command zone: Kalitas' "exile it instead" (and Rest in Peace)
// never applied, and "whenever a creature dies" triggers heard a death that the replacement turns into an exile (903.9a: into the graveyard
// first, as a destroyed one already went)
row('a commander dying to damage under Kalitas is exiled instead: a Zombie, no death', () => {
  for (const how of ['Lightning Bolt', 'Murder']) {
    const H = seat({ me: ['Kalitas, Traitor of Ghet', 'Blood Artist', how], op: ['Hill Giant'] });
    H.find('op:Hill Giant').isCommander = true; H.put('me:Kalitas, Traitor of Ghet'); H.put('me:Blood Artist'); H.put('op:Hill Giant');
    H.cast('me:' + how, { aim: 'op:Hill Giant' });
    check(`${how}: a Zombie, Hill Giant in the command zone, Blood Artist silent`, H.bf('me').includes('Zombie') && H.z('op', 'command').includes('Hill Giant') && H.G('op').you.life === 40, [H.bf('me'), H.z('op', 'command'), H.life()]);
  }
});

// a3 (rules scan, 27 Dec; mix201 g35): an Aura on a creature of a player who left the game stayed on the battlefield attached to nothing
// (Darksteel Mutation for the rest of the game; 704.5m: into its owner's graveyard)
row('an Aura on a permanent that left with its player goes to the graveyard', () => {
  const H = seat({ me: ['Darksteel Mutation'], op: ['Hill Giant'] }); H.put('op:Hill Giant'); H.cast('me:Darksteel Mutation', { aim: 'op:Hill Giant' });
  const on = H.bf('me').includes('Darksteel Mutation'); H.G('op').you.life = 0; H.settle();
  check('Darksteel Mutation: on the Giant, then in the graveyard once op is out', on && H.G('op').eliminated && !H.bf('me').includes('Darksteel Mutation') && H.z('me', 'graveyard').includes('Darksteel Mutation'), [on, H.bf('me'), H.z('me', 'graveyard')]);
});

// a3 (rules scan, 27 Dec; mix209 g20, mix230 g15, mix222 g17): an Aura put onto the battlefield by a reveal or a look (Armored Skyhunter,
// Songbirds' Blessing) entered attached to nothing and did nothing for the rest of the game (303.4f: its controller attaches it as it
// enters, to something its enchant line allows; a curse to a player)
row("Armored Skyhunter's Aura is attached as it enters", () => {
  for (const au of ['Rancor', 'Curse of Opulence']) {
    const H = seat({ me: ['Armored Skyhunter', au, 'Plains x10'] }, true); H.put('me:Armored Skyhunter'); const g = H.G('me');
    const c = H.find('me:' + au); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c);
    const p = g.you.library.find(x => x.def.name === 'Plains'); g.you.library.splice(g.you.library.indexOf(p), 1); g.you.library.unshift(p);   // (the draw step takes the Plains)
    H.ans = { yesno: true }; H.turn('me', { attack: [['me:Armored Skyhunter', 'op']] });
    const o = g.bf.find(x => x.def.name === au);
    check(`${au}: on the battlefield and attached`, !!o && (au === 'Rancor' ? !!o.attachedTo && o.attachedTo.def.name === 'Armored Skyhunter' && H.G('op').you.life === 35 : !!o.enchantsPlayer && o.enchantsPlayer !== g), [o && (o.attachedTo ? o.attachedTo.def.name : o.enchantsPlayer && o.enchantsPlayer.name), H.life()]);
  }
});

// a3 (rules scan, 27 Dec; trip3 Volrath's Curse row under the 303.4f fix): an Aura cast at an opponent's creature whose player may pay to
// ignore it this turn (Volrath's Curse: sacrifice a permanent; Lost in Thought: exile three cards from the graveyard) put a pacify mark on
// the creature that the payment never lifted: paid, and it still could not attack
row('a cast "ignore this effect until end of turn" Aura can be paid off and the creature attacks', () => {
  for (const au of ["Volrath's Curse", 'Lost in Thought']) {
    const H = seat({ me: ['Hill Giant', 'Mountain x6', 'Island x5'], op: [au, 'Island x4'] }, true); const g = H.G('me'), go = H.G('op');
    const hg = H.put('me:Hill Giant'); hg.summoningSick = false; hg.enteredTurn = -1;
    for (let i = 0; i < 6; i++) H.put('me:Mountain'); for (let i = 0; i < 5; i++) H.put('me:Island', 'graveyard');
    H.cast('op:' + au, { aim: 'me:Hill Giant' }); const cant0 = !!g.cantAttackWhy(hg); const l0 = go.you.life; H.ans = { yesno: true };
    H.turn('me', { main1: () => {}, attack: [['me:Hill Giant', 'op']] }, {});
    check(`${au}: it could not attack, then paid off and hit for 3`, cant0 && l0 - go.you.life === 3, [cant0, l0 - go.you.life, H.log(/ignore|attack/i, 4)]);
  }
});

// a3 (rules scan, 27 Dec; mix232 g12): "Artifacts, creatures, and lands your opponents control enter tapped" (Frozen Aether, Kismet,
// Loxodon Gatekeeper) was read as its last words only, lands: every opposing creature and artifact entered untapped
row('Frozen Aether: opposing artifacts, creatures and lands enter tapped, its controller\'s do not', () => {
  for (const lk of ['Frozen Aether', 'Loxodon Gatekeeper']) {
    const H = seat({ me: [lk, 'Grizzly Bears'], op: ['Sol Ring', 'Grizzly Bears', 'Forest'] }); H.put('me:' + lk);
    const a = H.put('op:Sol Ring'), c = H.put('op:Grizzly Bears'), l = H.put('op:Forest'), m = H.put('me:Grizzly Bears');
    check(`${lk}: op's Sol Ring, Bears and Forest tapped, my Bears untapped`, a.tapped && c.tapped && l.tapped && !m.tapped, [a.tapped, c.tapped, l.tapped, m.tapped]);
  }
});

// a3 (rules scan, 27 Dec): a permanent that exiled a card "until it leaves the battlefield" (Banisher Priest, Banishing Light) left the
// game with its player, and the card stayed in exile for good (610.3c: it comes back as the permanent leaves; no ability of the one who
// left does it)
row('a card exiled until a permanent leaves comes back when that permanent leaves with its player', () => {
  for (const ex of ['Banisher Priest', 'Banishing Light']) {
    const H = seat({ me: ['Hill Giant'], op: [ex] }); H.put('me:Hill Giant'); H.cast('op:' + ex, { aim: 'me:Hill Giant' });
    const gone = H.z('me', 'exile').includes('Hill Giant'); H.G('op').you.life = 0; H.settle();
    check(`${ex}: the Giant exiled, back on the battlefield once op is out`, gone && H.G('op').eliminated && H.bf('me').includes('Hill Giant') && !H.z('me', 'exile').includes('Hill Giant'), [gone, H.bf('me'), H.z('me', 'exile')]);
  }
});

// a3 (rules scan, 27 Dec): a card of a player who left the game that another player could play from exile (Hostage Taker, Gonti,
// Praetor's Grasp: the borrowed stand-in) stayed playable; 800.4a: every object that player owns leaves the game with them
row('a card a player may play from exile leaves the game with its owner', () => {
  const H = seat({ me: ['Hostage Taker'], op: ['Hill Giant'] }); H.put('op:Hill Giant'); H.cast('me:Hostage Taker', { aim: 'op:Hill Giant' });
  const g = H.G('me'), may = () => g.you.exile.filter(x => x.def.name === 'Hill Giant' && g.exilePlayable(x)).length;
  const m0 = may(); H.G('op').you.life = 0; H.settle();
  check('Hill Giant playable from exile, then gone once op is out', m0 === 1 && H.G('op').eliminated && may() === 0 && !g.you.exile.some(x => x.def.name === 'Hill Giant'), [m0, may(), g.you.exile.map(x => x.def.name)]);
});

// a3 (rules scan, 27 Dec): what a player who left still controlled that another player owns (a card cast through Hostage Taker) stayed on
// that player's battlefield list for good; 800.4a: it is exiled. (It is a new object in exile: Hostage Taker leaving does not bring it back.)
row("a card a leaving player cast from another player's exile is exiled", () => {
  const H = seat({ op: ['Hostage Taker'], me: ['Hill Giant'] }); H.put('me:Hill Giant'); H.cast('op:Hostage Taker', { aim: 'me:Hill Giant' });
  const go = H.G('op'), x = go.you.exile.find(o => o.def.name === 'Hill Giant'); go.you.pool.push(...'RRRRRRCCCC'.split('')); const info = x && go.castable(x, 'exile'); if (info) { go.cast(x, info); H.settle(); }
  const cast = go.bf.some(o => o.def.name === 'Hill Giant'); go.you.life = 0; H.settle();
  check("op cast my Giant; once op is out it is in my exile, not on any battlefield", cast && go.eliminated && H.z('me', 'exile').includes('Hill Giant') && !go.bf.length && !H.bf('me').includes('Hill Giant'), [cast, H.z('me', 'exile'), go.bf.map(o => o.def.name), H.bf('me')]);
});
// a4 (mix242 g3: Necrosynthesis's granted "Whenever another creature dies, put a +1/+1 counter on this creature." on Bebop put the
// counter on Blood Artist): the data's or_self object with the words "this creature" was a target pick among all our creatures
// (effects.js ownTargets bare)
row('Necrosynthesis: the granted "put a +1/+1 counter on this creature" goes on the enchanted creature, not another of ours', () => {
  const H = seat({ me: ['Necrosynthesis', 'Ornithopter', 'Hill Giant'], op: ['Grizzly Bears', 'Silvercoat Lion'] }, true); const g = H.G('me');
  H.put('me:Hill Giant'); const orn = H.put('me:Ornithopter'); H.cast('me:Necrosynthesis', { aim: 'me:Ornithopter', pool: ['B', 'B', 'B'] });   // (the Aura goes on Hill Giant; the aim is the harness's pick for any later choice)
  const on = (g.bf.find(o => o.def.name === 'Necrosynthesis') || {}).attachedTo;
  const sl = H.put('op:Silvercoat Lion'); H.G('op').destroy(sl); H.settle();
  const other = on === orn ? 'me:Hill Giant' : 'me:Ornithopter';
  check('the enchanted creature gets the counter, the other none', !!on && (on.counters || {})['+1/+1'] === 1 && H.ctr(other) === 0, [on && on.def.name, H.ctr('me:Ornithopter'), H.ctr('me:Hill Giant')]);
});

// r (rules scan, 27 Dec; mix215 g41): Wildfire's 4 damage to each creature killed Ascendant Evincar and a 2/4 it shrank, but the second
// seat's state-based check looked after the first seat's Evincar had left and the creature, 3/5 again, lived. 704.3: one check, all at once
row('lethal damage is looked at once for every seat, before any of them dies', () => {
  for (const lord of [true, false]) {
    const H = table(['Wildfire', 'Mountain x20'], ['Ascendant Evincar', 'Plains x8'], ['Exalted Angel', 'Plains x8']);
    puts(H, 'me', 'Mountain', 10); if (lord) H.put('op:Ascendant Evincar'); H.put('op2:Exalted Angel');
    H.cast('me:Wildfire');
    check(`Evincar ${lord}: Exalted Angel (4/5, 4/4 under Evincar) ${lord ? 'dies with Evincar' : 'lives'}`, H.bf('op2').includes('Exalted Angel') === !lord && !H.bf('op').includes('Ascendant Evincar'), [H.bf('op'), H.bf('op2')]);
  }
});
// u (mix224 g37: Agent Phil Coulson "{T}: Put a +1/+1 counter on each other Hero you control." put one counter on one Hero it
// targeted; the data's object had no "all" and no words, the effect's words say each: cards.js load walk. Finneas, Ace Archer's
// "on each other creature you control that's a token or a Rabbit": the same, and the singular "that's a token or a Rabbit" was
// unread in filter.js, so it matched nothing)
row('Agent Phil Coulson / Finneas: "put a +1/+1 counter on each other <kind> you control" is every one, no target', () => {
  { const H = seat({ me: ['Agent Phil Coulson', 'Spider-UK', 'Iron Spider, Stark Upgrade', 'Hill Giant'] }); const g = H.G('me'); g.phase = 'main1';
    for (const n of ['Agent Phil Coulson', 'Spider-UK', 'Iron Spider, Stark Upgrade', 'Hill Giant']) H.put('me:' + n);
    H.activate('me:Agent Phil Coulson', 0); H.settle();
    check('Coulson: both other Heroes get a counter; itself and the Giant none', H.ctr('me:Spider-UK') === 1 && H.ctr('me:Iron Spider, Stark Upgrade') === 1 && H.ctr('me:Agent Phil Coulson') === 0 && H.ctr('me:Hill Giant') === 0,
      ['Agent Phil Coulson', 'Spider-UK', 'Iron Spider, Stark Upgrade', 'Hill Giant'].map(n => H.ctr('me:' + n))); }
  { const H = seat({ me: ['Finneas, Ace Archer', 'Hill Giant', 'Plains x8'] }); const g = H.G('me'); g.you.hand.slice().forEach(o => g.move(o, 'library'));
    const fi = H.put('me:Finneas, Ace Archer'); fi.sick = false; fi.summoningSick = false; H.put('me:Hill Giant');
    const C = require('../engine2/sim/cards'); const tk = [0, 1].map(() => g.createToken(C.tokenDef({ name: 'Rebel', types: 'Creature — Rebel', pt: '2/2', colors: ['R'] }), {}));
    H.turn('me', { attack: [['me:Finneas, Ace Archer', 'op']] });
    check('Finneas attacks: each token gets a counter, the Giant and Finneas none', tk.every(t => (t.counters || {})['+1/+1'] === 1) && H.ctr('me:Hill Giant') === 0 && H.ctr('me:Finneas, Ace Archer') === 0,
      [tk.map(t => (t.counters || {})['+1/+1']), H.ctr('me:Hill Giant')]); }
});

// u (mix200 g28: The Darkness Crystal's "Put target creature card exiled with The Darkness Crystal onto the battlefield" picked the card
// exiled from a player who had since left the game, and put nothing, with another one in a living player's exile): what a player who
// leaves owns in exile has left the game, no longer "exiled with" anything (800.4a; table.js eliminate)
row('The Darkness Crystal: a card exiled with it from a player who left is no longer exiled with it; the one in a living player\'s exile comes back', () => {
  const H = seat({ me: ['The Darkness Crystal'], op: ['Savannah Lions'], op2: ['Hill Giant'] }, true); const g = H.G('me'); g.phase = 'main1';
  H.put('me:The Darkness Crystal'); const hg = H.put('op2:Hill Giant'), sl = H.put('op:Savannah Lions');
  H.G('op2').destroy(hg); H.G('op').destroy(sl); H.settle(); H.G('op2').you.life = 0; H.settle();
  H.activate('me:The Darkness Crystal', 0, { pool: ['B', 'B', 'B', 'B', 'B', 'B'] }); H.settle();
  check('Savannah Lions back under us; Hill Giant not', H.bf('me').some(x => /^Savannah Lions/.test(x)) && !H.bf('me').some(x => /^Hill Giant/.test(x)), [H.bf('me'), H.z('op2', 'exile')]);
});

// r (rules scan, 27 Dec; mix180 g2, mix214 g43): Panglacial Wurm cast while searching said "cast Panglacial Wurm from undefined", and the
// cast had no mode, so it counted as one from hand (castMode)
row('a card cast from the library while searching is cast from the library', () => {
  const H = mk({ me: ['Rampant Growth', 'Panglacial Wurm', 'Forest x6'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const pw = H.put('me:Panglacial Wurm', 'library'); g.you.library.splice(g.you.library.indexOf(pw), 1); g.you.library.splice(3, 0, pw);
  const rg = H.find('me:Rampant Growth') || H.put('me:Rampant Growth', 'hand'); if (rg.zone !== 'hand') g.move(rg, 'hand');
  H.t.active = g; g.phase = 'main1'; g.you.pool.length = 0; g.you.pool.push('G', 'C', 'G', 'G', 'C', 'C', 'C', 'C', 'C');
  const info = g.castable(rg); if (info) g.cast(rg, info); H.settle();
  const line = H.log(/cast Panglacial Wurm/, 3);
  check('the Wurm is cast from the library, and its line says so', pw.zone === 'battlefield' && pw.castMode === 'library' && line.length && !line.some(s => /undefined/.test(s)), [pw.zone, pw.castMode, line]);
});

// r (rules scan, 27 Dec): the same for toughness 0 or less (704.5f): Toxic Deluge X=4 killed Ascendant Evincar and left the 3/4 it shrank at
// 0, but the next seat's pass looked after Evincar had left and the creature, 4/1 again, lived
row('toughness 0 or less is looked at once for every seat, before any of them dies', () => {
  for (const lord of [true, false]) {
    const H = table(['Toxic Deluge', 'Swamp x20'], ['Ascendant Evincar', 'Plains x8'], ['Exalted Angel', 'Plains x8']);
    puts(H, 'me', 'Swamp', 3); if (lord) H.put('op:Ascendant Evincar'); H.put('op2:Exalted Angel');
    H.cast('me:Toxic Deluge', { x: 4 });
    check(`Evincar ${lord}: Exalted Angel (4/5, 3/4 under Evincar) ${lord ? 'dies at 0 toughness with Evincar' : 'lives at 0/1'}`, H.bf('op2').includes('Exalted Angel') === !lord && !H.bf('op').includes('Ascendant Evincar'), [H.bf('op'), H.bf('op2')]);
  }
});

// r (rules scan, 27 Dec): commander damage was counted per attacking seat: a commander another player took (Act of Treason) began a
// second count. 903.10a: 21 combat damage from the same commander, whoever controls it
row('combat damage from one commander counts together whoever controls it', () => {
  for (const stolen of [true, false]) {
    const H = table(['Act of Treason', 'Mountain x20'], ['Hill Giant', 'Plains x8'], ['Plains x8']);
    puts(H, 'me', 'Mountain', 3); const cmd = H.put('op:Hill Giant'); cmd.isCommander = true;
    const gm = H.G('me'), go = H.G('op'), g2 = H.G('op2'), rec = (g, d) => g.opps.find(p => p.game === d);
    go.damageOpp(rec(go, g2), 11, { combat: true, damage: true, src: cmd, commander: true }); H.settle();
    if (stolen) H.cast('me:Act of Treason', { aim: 'op:Hill Giant' });
    const by = stolen ? gm : go;
    check(`stolen ${stolen}: Hill Giant is ${stolen ? 'mine' : "op's"}`, (stolen ? H.bf('me') : H.bf('op')).includes('Hill Giant'), [H.bf('me'), H.bf('op')]);
    by.damageOpp(rec(by, g2), 10, { combat: true, damage: true, src: cmd, commander: true }); H.settle();
    check(`stolen ${stolen}: 11 + 10 from the same commander is 21: op2 is out`, g2.eliminated, [g2.eliminated, rec(gm, g2).cmdDmg, rec(go, g2).cmdDmg]);
  }
});

// r (rules scan, 27 Dec): after a resolution each seat's state-based pass was its own batch, so creatures dying at two seats in one check
// were two events: "Whenever one or more creatures die" (Chainsaw) triggered twice (603.10a, 704.3)
row('creatures dying at several seats in one check are one event', () => {
  const H = table(['Wildfire', 'Chainsaw', 'Mountain x20'], ['Hill Giant', 'Plains x8'], ['Craw Wurm', 'Plains x8']);
  puts(H, 'me', 'Mountain', 10); const cs = H.put('me:Chainsaw'); H.put('op:Hill Giant'); H.put('op2:Craw Wurm');
  const rev0 = (cs.counters || {}).rev || 0;
  H.cast('me:Wildfire');
  check('both die; Chainsaw gets one rev counter', !H.bf('op').includes('Hill Giant') && !H.bf('op2').includes('Craw Wurm') && ((cs.counters || {}).rev || 0) - rev0 === 1, [H.bf('op'), H.bf('op2'), cs.counters, rev0]);
});

// u (mix242 g21: Kindred Boon's "{1}{W}: Put a divinity counter on target creature you control of the chosen type" activated, and paid
// for, with no creature of the chosen type): a "target <type> you control" the data files under who 'you' has no activation without
// one (601.2c, 602.2b; Game#activatable)
row('Kindred Boon: no activation with no creature of the chosen type; one with a Giant chosen', () => {
  for (const t of ['dragon', 'giant']) {
    const H = seat({ me: ['Kindred Boon', 'Hill Giant'] }); const g = H.G('me'); g.phase = 'main1';
    H.put('me:Plains'); H.put('me:Plains'); const kb = H.put('me:Kindred Boon'); H.put('me:Hill Giant'); kb.chosenType = t;
    const rec = kb.def.activated.find(r => /divinity/.test(String(r.a.text || ''))); const ok = !!g.activatable(kb, rec);
    check(`chosen ${t}: ${t === 'giant' ? 'activatable' : 'not activatable'}`, t === 'giant' ? ok : !ok, ok);
  }
});
// r (rules scan, 27 Dec): players put out by one state-based check were put out one at a time, and the last one looked at won as the
// last player standing at 0 life. 104.4a: every player still in the game losing at once is a draw
row('every remaining player losing at once is a draw', () => {
  for (const all of [true, false]) {
    const H = table(['Earthquake', 'Mountain x20']); puts(H, 'me', 'Mountain', 6);
    for (const s of ['me', 'op', 'op2']) H.G(s).you.life = 3; if (!all) H.G('op2').you.life = 4;
    H.cast('me:Earthquake', { x: 3 });
    const out = ['me', 'op', 'op2'].map(s => H.G(s).eliminated);
    check(all ? 'all three at 0: a draw, no winner' : 'op2 at 1: op2 wins', all ? H.t.over && !H.t.winner && out.every(Boolean) : H.t.winner === H.G('op2') && !out[2], [out, H.t.winner && H.t.winner.name, H.t.reason]);
  }
  { // the same for an empty library's draw (704.5b), put out in each seat's own pass
    const H = table(['Mountain x20']);
    for (const s of ['me', 'op', 'op2']) { const g = H.G(s); g.you.library.slice().forEach(o => g.move(o, 'exile')); g.draw(1); }
    H.settle();
    const out = ['me', 'op', 'op2'].map(s => H.G(s).eliminated);
    check('all three drew from an empty library: a draw', H.t.over && !H.t.winner && out.every(Boolean), [out, H.t.winner && H.t.winner.name, H.t.reason]);
  }
});

// r (rules scan, mix200 g20): "Put all creature cards from all graveyards onto the battlefield under your control" (Rise of the Dark
// Realms) returned every permanent card from every graveyard, lands and artifacts too: the kind sat only in the count, not a target
row('returning all creature cards from all graveyards returns only the creature cards', () => {
  const H = table(['Rise of the Dark Realms', 'Hill Giant', 'Swamp x20'], ['Craw Wurm', 'Chainsaw', 'Plains x8']);
  puts(H, 'me', 'Swamp', 9);
  H.put('me:Hill Giant', 'graveyard'); H.put('me:Swamp', 'graveyard'); H.put('op:Craw Wurm', 'graveyard'); H.put('op:Chainsaw', 'graveyard'); H.put('op:Plains', 'graveyard');
  H.cast('me:Rise of the Dark Realms');
  const bf = H.bf('me');
  check('both creatures come back; the land and the artifact stay', bf.includes('Hill Giant') && bf.includes('Craw Wurm') && !bf.includes('Chainsaw') && !bf.includes('Plains') && H.z('me', 'graveyard').includes('Swamp') && H.z('op', 'graveyard').includes('Plains'), [bf.filter(n => n !== 'Swamp'), H.z('me', 'graveyard'), H.z('op', 'graveyard')]);
});

// u (mix255 g2, mix206 g11: Yuriko, Hope from the Shadows' "Target creature gets -X/-0 until end of turn, where X is the number of cards
// in your graveyard" chosen over "Surveil 2" with the graveyard empty, aimed at a creature of ours): a shrink read as an amount is worth
// nothing while that amount counts 0, or with no opponent's creature to aim at (effects.estimate pump, read/pump.js rd.p / rd.t)
row('Yuriko, Hope from the Shadows: surveils with an empty graveyard or no opponent\'s creature; shrinks theirs with three cards in it', () => {
  for (const [gy, theirs] of [[0, 0], [3, 0], [0, 1], [3, 1]]) {
    const { log } = turn(['Yuriko, Hope from the Shadows', 'Island x20'], ['Plains x8', 'Hill Giant'], (H, g) => {
      for (let i = 0; i < gy; i++) g.move(g.you.library.find(o => /^Island/.test(o.def.name)), 'graveyard');
      puts(H, 'me', 'Island', 3); H.put('me:Grizzly Bears'); if (theirs) H.put('op:Hill Giant');
      g.move(g.you.library.find(o => /^Yuriko/.test(o.def.name)), 'hand'); });
    const shrink = gy && theirs;
    check(`graveyard ${gy}, their creature ${theirs}: ${shrink ? 'mode 1 at the Hill Giant' : 'surveil 2'}`, shrink ? did(log, /^\[1\]\s+targeting op's Hill Giant/) : did(log, /^\[1\]\s+surveil 2/) && !did(log, /^\[1\]\s+targeting/),
      log.filter(s => /mode|targeting|surveil/.test(s)));
  }
});

// u (mix230 g8 / g12: Elven Raft-Steerer's landfall "choose one — Tap target creature an opponent controls. / Untap target creature you
// control." took the untap at an untapped creature of ours, with an opponent's creature to tap): untapping one target permanent of ours
// with none of ours it could aim at tapped is worth nothing (effects.estimate untap)
row('Elven Raft-Steerer: taps their creature with none of ours tapped; untaps ours when it is tapped', () => {
  for (const tapped of [false, true]) {
    const H = seat({ me: ['Elven Raft-Steerer', 'Forest x10'], op: ['Plains x8', 'Hill Giant'] }, true); const g = H.G('me'); g.phase = 'main1';
    H.put('me:Elven Raft-Steerer'); const b = H.put('me:Grizzly Bears'); b.tapped = tapped; const hg = H.put('op:Hill Giant');
    H.put('me:Forest'); H.settle();
    check(tapped ? 'ours tapped: Grizzly Bears untapped, Hill Giant not tapped' : 'none of ours tapped: Hill Giant tapped', tapped ? !b.tapped && !hg.tapped : !!hg.tapped, [!!b.tapped, !!hg.tapped]);
  }
});

// u (mix222 g3: Vannifar, Evolved Enigma's "Put a +1/+1 counter on each colorless creature you control" chosen over "Cloak a card from your
// hand" with no colorless creature of ours, an opponent's face-down creatures counted as ours): a group of "you control" is the
// chooser's, each opponent's board is not matched as its own (effects.estimate pump / put_counter on a group)
row('Vannifar, Evolved Enigma: cloaks with no colorless creature of ours, an opponent\'s face-down creature notwithstanding', () => {
  const { log } = turn(['Vannifar, Evolved Enigma', 'Island x10', 'Prime Speaker Zegana'], ['Plains x8', 'Willbender'], (H, g) => {
    const v = H.put('me:Vannifar, Evolved Enigma'); v.sick = false; H.put('me:Grizzly Bears').sick = false; puts(H, 'me', 'Island', 2);
    g.move(g.you.library.find(x => x.def.name === 'Prime Speaker Zegana'), 'hand');
    const w = H.put('op:Willbender'); H.G('op').turnFaceDown(w); });
  check('mode 1: a card cloaked', did(log, /^\[1\]\s+cloak a card/), log.filter(s => /mode|cloak/.test(s)));
});

// u (mix57 g14 and two more: Federation Field Medic's "Draw a card if you control a permanent with a counter on it" chosen over "Put a
// +1/+1 counter on target creature" with no counter on anything of ours): a step that only happens "if you control <X>" is worth nothing
// while that does not hold (effects.estimate)
row('Federation Field Medic: a counter with no permanent of ours that has one; the draw with one', () => {
  for (const ctr of [0, 1]) {
    const H = seat({ me: ['Federation Field Medic', 'Plains x10'] }, true); const g = H.G('me'); g.phase = 'main1';
    const b = H.put('me:Grizzly Bears'); if (ctr) b.counters = { '+1/+1': 1 }; const hand = g.you.hand.length;
    H.put('me:Federation Field Medic'); H.settle();
    check(ctr ? 'with a counter: draws' : 'none: a counter on a creature, no draw', ctr ? g.you.hand.length === hand + 1 : (b.counters || {})['+1/+1'] === 1 || H.ctr('me:Federation Field Medic') === 1, [g.you.hand.length - hand, b.counters]);
  }
});

// u (mix217 g14 / mix220: Flash Thompson, Spider-Fan's "choose one or both — Tap target creature. / Untap target creature." tapped a
// creature of ours with no opponent's creature to tap): a tap of one target creature any player controls, with no untapped one of an
// opponent's, is worse than nothing (effects.estimate tap)
row('Flash Thompson, Spider-Fan: never taps our own creature; taps theirs when there is one', () => {
  for (const theirs of [false, true]) {
    const H = seat({ me: ['Flash Thompson, Spider-Fan', 'Forest x10'], op: ['Plains x8', 'Hill Giant'] }, true); const g = H.G('me'); g.phase = 'main1';
    const b = H.put('me:Grizzly Bears'); const hg = theirs ? H.put('op:Hill Giant') : null;
    H.put('me:Flash Thompson, Spider-Fan'); H.settle();
    check(theirs ? 'Hill Giant tapped, Grizzly Bears not' : 'no creature of theirs: Grizzly Bears stays untapped', !b.tapped && (!theirs || !!hg.tapped), [!!b.tapped, hg && !!hg.tapped]);
  }
});
// r (rules scan, mix106 g6 and 14 more games): combat damage to a battle took its defense counters below zero ("{defense:4} ⇒
// {defense:-1}", and planeswalkers' loyalty the same); a number of counters is never negative (122.1, 120.3h), as noncombat damage had it
row('combat damage past a battle\'s defense leaves it with no counters, not fewer than none', () => {
  const H = table(['Craw Wurm', 'Forest x20'], ['Invasion of Zendikar // Awakened Skyclave', 'Forest x20'], ['Forest x20']);
  const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  op.pilot.chooseProtector = (gg, o, opps) => opps.find(q => q.game === op2);
  H.t.active = op; H.cast('op:Invasion of Zendikar', { pool: ['G', 'C', 'C', 'C'], keepTurn: true }); H.settle(); H.t.active = g;
  const iz = op.bf.find(o => /^Invasion of Zendikar/.test(o.def.name));
  const w = H.put('me:Craw Wurm'); w.sick = false; H.settle();
  const seen = []; const sba0 = op.sba.bind(op); op.sba = (...a) => { if (iz.counters && iz.counters.defense != null) seen.push(iz.counters.defense); return sba0(...a); };
  g.pilot.chooseAttackers = gg => { if (gg._r) return []; gg._r = true; gg.attackPlan = new Map(); gg.walkerPlan = new Map(); const pick = gg.battlesToAttack().find(x => x.b === iz); if (!pick) return []; gg.attackPlan.set(w, pick.p); gg.walkerPlan.set(w, iz); return [w]; };
  H.turn('me');
  check('6 damage to 3 defense: the battle is at 0, defeated', !!iz && seen.length > 0 && seen.every(n => n >= 0) && seen.includes(0) && H.log(/no defense counters left/, 2).length > 0, [!!iz, seen, H.log(/Invasion|hits/, 4)]);
});

// u (mix243 g7, mix242 g29: Mosswort Bridge's "{G}, {T}: You may play the exiled card …" activated again after its hidden card was played:
// "no card exiled with it — nothing to play"): a hideaway play with no card hidden is worth nothing (effects.estimate)
row('Mosswort Bridge: not activated with no card hidden; activated with one', () => {
  for (const hidden of [false, true]) {
    const { log } = turn(['Mosswort Bridge', 'Forest x20', 'Hill Giant x5'], null, (H, g) => {
      puts(H, 'me', 'Forest', 4); const mb = H.put('me:Mosswort Bridge'); mb.hidden = null; puts(H, 'me', 'Hill Giant', 4);
      if (hidden) { const c = g.you.library.find(o => o.def.name === 'Hill Giant'); g.move(c, 'exile'); mb.hidden = c; } });
    const act = did(log, /^\[1\] activate Mosswort Bridge/);
    check(hidden ? 'hidden Hill Giant: activated' : 'nothing hidden: not activated', hidden ? act : !act, log.filter(s => /Mosswort|hideaway/.test(s)));
  }
});

// card lock (28 Dec, edhrec-sauron-ring): Sauron, Lord of the Rings' "Whenever a commander an opponent controls dies, the Ring tempts
// you", played by name at a table: an opponent's commander destroyed, and one dealt lethal damage (into the graveyard first, then the
// command zone, 903.9a); the deck check game no longer had an opponent's commander die while Sauron was out
row('Sauron, Lord of the Rings: an opponent\'s commander dying tempts you with the Ring', () => {
  for (const how of ['Murder', 'damage']) {
    const H = table(['Sauron, Lord of the Rings', 'Murder', 'Swamp x20'], ['Craw Wurm', 'Plains x8']); puts(H, 'me', 'Swamp', 3);
    H.put('me:Sauron, Lord of the Rings'); const cw = H.put('op:Craw Wurm'); cw.isCommander = true;
    if (how === 'Murder') H.cast('me:Murder', { aim: 'op:Craw Wurm' }); else { cw.damage = 6; H.settle(); }
    check(`${how}: the commander is in the command zone and the Ring tempted me`, H.z('op', 'command').includes('Craw Wurm') && H.log(/the Ring tempts you/, 3).length > 0, [H.z('op', 'command'), H.log(/Sauron|Ring/, 4)]);
  }
});

// card lock (28 Dec, precon-saheeli-artifacts): Coveted Jewel's "Whenever one or more creatures an opponent controls attack you and
// aren't blocked, that player draws three cards and gains control of this artifact. Untap it.", played by name at a table
row('Coveted Jewel: an unblocked attacker takes it, untapped, and its controller draws three', () => {
  const H = table(['Craw Wurm', 'Plains x20'], ['Coveted Jewel', 'Plains x8']);
  const cw = H.put('me:Craw Wurm'); cw.sick = false; const j = H.put('op:Coveted Jewel'); j.tapped = true;
  const hand0 = H.G('me').you.hand.length;
  H.turn('me', { attack: [['me:Craw Wurm', 'op']] }, {});
  const nj = H.G('me').bf.find(o => o.def.name === 'Coveted Jewel');
  check('mine now, untapped; I drew three (and my draw step\'s one)', !!nj && !nj.tapped && !H.bf('op').includes('Coveted Jewel') && H.G('me').you.hand.length - hand0 === 4, [!!nj, nj && nj.tapped, H.bf('op'), H.G('me').you.hand.length - hand0]);
});
// u (mix274 g12: Mob Rule's "Gain control of all creatures with power 4 or greater until end of turn. Untap those creatures. They gain
// haste …" chosen with no creature of power 4 or more on the table, over the "power 3 or less" mode): an untap, keyword or control change
// for every permanent of a kind with none on the battlefield is worth nothing (effects.estimate)
row('Mob Rule: takes the small creatures when none has power 4 or more; the big one when there is', () => {
  for (const big of [false, true]) {
    const { log } = turn(['Mob Rule', 'Mountain x20'], ['Plains x8', 'Savannah Lions', 'Hill Giant'], (H, g) => {
      puts(H, 'me', 'Mountain', 6); H.put('op:Savannah Lions'); if (big) H.put('op:Hill Giant').counters = { '+1/+1': 1 };
      g.move(g.you.library.find(o => o.def.name === 'Mob Rule'), 'hand'); });
    const took = n => did(log, new RegExp("^\\[1\\]\\s+gain control of op's " + n));
    check(big ? 'Hill Giant (4/4) taken' : 'Savannah Lions taken', big ? took('Hill Giant') : took('Savannah Lions'), log.filter(s => /Mob Rule|mode|control/.test(s)));
  }
});

// u (mix207 g1, mix203 g27: Return of the Wildspeaker cast, mode "Draw cards equal to the greatest power among non-Human creatures you
// control", with only a Human creature: it drew nothing): a draw of "the greatest <stat> among <permanents>" that reads 0 now is worth
// nothing (effects.estimate draw, read/amount 'among')
row('Return of the Wildspeaker: not cast with only a Human; draws two with a Grizzly Bears', () => {
  for (const bear of [false, true]) {
    const { log } = turn(['Return of the Wildspeaker', 'Serpent Specialist', 'Forest x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 5); H.put('me:Serpent Specialist'); if (bear) H.put('me:Grizzly Bears');
      g.move(g.you.library.find(o => o.def.name === 'Return of the Wildspeaker'), 'hand'); });
    const cast = did(log, /^\[1\] cast Return of the Wildspeaker/);
    check(bear ? 'Grizzly Bears: cast, draws 2' : 'only a Human: not cast', bear ? cast && did(log, /draws 2/) : !cast, log.filter(s => /Wildspeaker|mode|draws/.test(s)));
  }
});
// r (rules scan, 28 Dec): a player dealt 21 combat damage by one commander was put out in the middle of the combat damage step, so their
// blockers left before dealing theirs (510.2: combat damage is dealt at once); and when "can't lose the game" (Platinum Angel) stopped it,
// the loss was never looked at again once the Angel left. 704.5u is a state-based action, as 0 life is
row('21 commander damage is a state-based loss: the blockers still deal their damage, and it waits out "can\'t lose"', () => {
  const rec = (g, d) => g.opps.find(p => p.game === d);
  for (const first of [true, false]) {
    const H = table(['Craw Wurm', 'Hill Giant', 'Mountain x20'], ['Plains x8'], ['Craw Wurm', 'Plains x8']);
    const gm = H.G('me'), g2 = H.G('op2');
    const cmd = H.put('me:Craw Wurm'); cmd.isCommander = true; const hg = H.put('me:Hill Giant'); H.put('op2:Craw Wurm'); cmd.sick = false; hg.sick = false;
    gm.damageOpp(rec(gm, g2), 15, { combat: true, damage: true, src: cmd, commander: true }); H.settle();
    const att = first ? [['me:Craw Wurm', 'op2'], ['me:Hill Giant', 'op2']] : [['me:Hill Giant', 'op2'], ['me:Craw Wurm', 'op2']];
    H.turn('me', { attack: att }, { op2: { blocks: { 'op2:Craw Wurm': 'me:Hill Giant' } } });
    check(`commander ${first ? 'first' : 'last'}: op2 is out, and its blocker killed the Hill Giant`, g2.eliminated && hg.zone === 'graveyard', [g2.eliminated, hg.zone, H.log(/out|block/, 4)]);
  }
  { const H = table(['Craw Wurm', 'Murder', 'Swamp x20'], ['Plains x8'], ['Platinum Angel', 'Plains x8']);
    const gm = H.G('me'), g2 = H.G('op2'); puts(H, 'me', 'Swamp', 3);
    const cmd = H.put('me:Craw Wurm'); cmd.isCommander = true; H.put('op2:Platinum Angel');
    gm.damageOpp(rec(gm, g2), 21, { combat: true, damage: true, src: cmd, commander: true }); H.settle();
    const kept = !g2.eliminated;
    H.cast('me:Murder', { aim: 'op2:Platinum Angel' });
    check('Platinum Angel keeps op2 in at 21; once it is gone op2 is out', kept && g2.eliminated, [kept, g2.eliminated, H.bf('op2')]); }
});

// u (mix80 g21, mix108 g18 and four more: You've Been Caught Stealing cast before combat on "You create a Treasure token for each opponent
// who was dealt damage this turn", none yet: it made nothing): tokens counted off a tally of this turn that reads 0 now are worth nothing
// (effects.estimate create_token, read/amount count 'turn' / '…Turn')
row('You\'ve Been Caught Stealing: not cast before any damage; after the attack, a Treasure', () => {
  const { log, g } = turn(["You've Been Caught Stealing", 'Mountain x20'], null, (H, g) => {
    puts(H, 'me', 'Mountain', 2); const b = H.put('me:Grizzly Bears'); b.sick = false;
    g.move(g.you.library.find(o => o.def.name === "You've Been Caught Stealing"), 'hand'); });
  const iCast = log.findIndex(s => /^\[1\] cast You've Been Caught Stealing/.test(s)), iAtk = log.findIndex(s => /^\[1\] attack with/.test(s));
  check('cast after the attack, one Treasure', iAtk >= 0 && iCast > iAtk && g.bf.filter(o => /^Treasure/.test(o.def.name)).length === 1, [iCast, iAtk, log.filter(s => /Caught|attack|Treasure/.test(s))]);
});
// r (rules scan, 28 Dec): a player given their tenth poison counter by an effect (Game#givePlayerCounter) was put out at once, in the
// middle of the resolution: Ichor Rats ("each player gets a poison counter") with every player at 9 put them out one by one and the
// last won. Ten poison counters is a state-based loss (704.5c), every player's at once: a draw (104.4a)
row('ten poison counters from one effect is a loss for every player at once', () => {
  for (const all of [true, false]) {
    const H = table(['Ichor Rats', 'Swamp x20']); puts(H, 'me', 'Swamp', 3);
    for (const s of ['me', 'op', 'op2']) H.G(s).you.poison = 9; if (!all) H.G('op2').you.poison = 8;
    H.cast('me:Ichor Rats');
    const out = ['me', 'op', 'op2'].map(s => H.G(s).eliminated);
    check(all ? 'all three at 10: a draw' : 'op2 at 9: op2 wins', all ? H.t.over && !H.t.winner && out.every(Boolean) : H.t.winner === H.G('op2') && !out[2] && out[0] && out[1], [out, H.t.winner && H.t.winner.name, H.t.reason]);
  }
});

// u (mix242 g43, mix171 g47 and four more: Inscription of Abundance cast on turn two with no creature, mode "Target player gains X life,
// where X is the greatest power among creatures they control": 0 life): the amount of a life gain for a target player the AI names
// itself is read for us (effects.estimate gain_life, tpNow self)
row('Inscription of Abundance: not cast with no creature of ours; counters on Grizzly Bears with one', () => {
  for (const bear of [false, true]) {
    const { log } = turn(['Inscription of Abundance', 'Forest x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 2); if (bear) H.put('me:Grizzly Bears');
      g.move(g.you.library.find(o => o.def.name === 'Inscription of Abundance'), 'hand'); });
    const cast = did(log, /^\[1\] cast Inscription of Abundance/);
    check(bear ? 'Grizzly Bears: cast' : 'no creature: not cast', bear ? cast : !cast, log.filter(s => /Inscription|mode|target/.test(s)));
  }
});
// m (mix285 g15): Game#available counted Uthros, Titanic Godcore's "{U}, {T}: Add {U} for each artifact you control" as 59 mana with
// nothing else untapped to put in its {U}
row('a mana ability that needs mana put in counts in what is available only when something else can start it: Uthros, Titanic Godcore', () => {
  for (const island of [false, true]) {
    const H = seat({ me: ['Uthros, Titanic Godcore', 'Mind Stone x6', 'Island'] }, true), g = H.G('me');
    const u = H.put('me:Uthros, Titanic Godcore'); u.tapped = false; u.counters = Object.assign(u.counters || {}, { charge: 12 });
    for (let i = 0; i < 6; i++) H.put('me:Mind Stone').tapped = true;
    if (island) H.put('me:Island');
    const want = island ? 6 : 1;
    check(`${island ? 'with' : 'without'} an Island: ${want} available`, g.available() === want, g.available());
  }
});

// u (mix243 g25, mix181 g7 and 8 more: Aetheric Amplifier's "Choose one — Double the number of each kind of counter on target permanent. /
// Double the number of each kind of counter you have." took the permanent with no counter on any, over 7 energy): a doubling with
// nothing to double is worth nothing (effects.estimate put_counter rd.form 'double')
row('Aetheric Amplifier: doubles our energy with no counter on a permanent; a creature\'s counters with no energy; not activated with neither', () => {
  for (const [en, ctr, want] of [[5, 0, 'energy'], [0, 3, 'bears'], [0, 0, 'none']]) {
    const { log, g } = turn(['Aetheric Amplifier', 'Island x20'], null, (H, g) => {
      puts(H, 'me', 'Island', 5); H.put('me:Aetheric Amplifier'); const b = H.put('me:Grizzly Bears'); if (ctr) b.counters = { '+1/+1': ctr }; g.you.pcounters = { energy: en }; });
    const act = did(log, /^\[1\] activate Aetheric Amplifier/), b = g.bf.find(o => o.def.name === 'Grizzly Bears');
    const ok = want === 'energy' ? act && g.you.pcounters.energy === 10 : want === 'bears' ? act && (b.counters || {})['+1/+1'] === 6 : !act;
    check(`energy ${en}, counters ${ctr}: ${want}`, ok, [act, g.you.pcounters, b.counters]);
  }
});

// u (mix287 g7: Golgari Charm cast for "All creatures get -1/-1 until end of turn"'s estimate of 1 with no opponent's creature out and
// our Llanowar Elves the one it would kill): a shrink of a group is worth nothing unless it hits more of the opponents' creatures
// than of ours (effects.estimate pump on an 'all' group)
row('Golgari Charm: not cast with only our Llanowar Elves to shrink; -1/-1 cast at two of the opponent\'s', () => {
  for (const theirs of [false, true]) {
    const { log } = turn(['Golgari Charm', 'Llanowar Elves', 'Swamp x20'], ['Plains x8', 'Nine Lives', 'Llanowar Elves x2'], (H, g) => {
      puts(H, 'me', 'Swamp', 2); H.put('me:Llanowar Elves'); H.put('op:Nine Lives');
      if (theirs) { H.put('op:Llanowar Elves'); H.put('op:Llanowar Elves'); }
      g.move(g.you.library.find(o => o.def.name === 'Golgari Charm'), 'hand'); });
    const cast = did(log, /^\[1\] cast Golgari Charm/), m1 = log.some(s => /choosing mode 1 of 3/.test(s));
    check(theirs ? 'two Elves of theirs: -1/-1 cast' : 'only ours: not cast', theirs ? cast && m1 : !cast, log.filter(s => /Golgari|mode|target/.test(s)));
  }
});

// u (mix294 g9: Retreat to Valakut's landfall "Target creature gets +2/+0 until end of turn" chosen with no creature of ours, over "Target
// creature can't block this turn", and aimed at an opponent's Metallic Mimic): a pump that must take a target, with only an opponent's
// creature to take, is worth less than nothing (effects.estimate pump)
row('Retreat to Valakut: with no creature of ours, the landfall mode is "can\'t block" on their Llanowar Elves, not +2/+0 to it', () => {
  const { log } = turn(['Retreat to Valakut', 'Mountain x20'], ['Plains x8', 'Llanowar Elves'], (H, g) => {
    puts(H, 'me', 'Mountain', 2); H.put('me:Retreat to Valakut'); H.put('op:Llanowar Elves');
    g.move(g.you.library.find(o => o.def.name === 'Mountain'), 'hand'); });
  const m = log.find(s => /choosing mode \d of 2/.test(s)) || '';
  check('mode 2 of 2', /mode 2 of 2/.test(m), log.filter(s => /Retreat|mode|target|Mountain/.test(s)));
});

// u (mix285 g15: Renowned Weaponsmith's "Search your library for a card named Heart-Piercer Bow or Vial of Dragonfire" found nothing
// with Vial of Dragonfire in the library; Dragonstorm Forecaster and Bogbrew Witch read the same): "named X or Y" is either name
// (read/search_library.js fits)
row('Renowned Weaponsmith: "a card named Heart-Piercer Bow or Vial of Dragonfire" finds the Vial', () => {
  const { log, g } = turn(['Renowned Weaponsmith', 'Vial of Dragonfire', 'Island x20'], null, (H, g) => {
    puts(H, 'me', 'Island', 1); H.put('me:Renowned Weaponsmith');
    H.activate('me:Renowned Weaponsmith', 0); H.settle(); });
  const got = g.you.hand.concat(g.bf, g.you.graveyard).some(o => o.def.name === 'Vial of Dragonfire');
  check('Vial of Dragonfire found', got, log.filter(s => /Weaponsmith|search|Vial/.test(s)));
});
// r (rules scan, 28 Dec; online mix204-232: The One Ring, Darkstar Augur): an active player put out in their own upkeep still drew
// a card in a draw step after it. The turn goes on without an active player (800.4i): no draw step is theirs to draw in
row('a player who leaves the game in their upkeep draws no card in that turn', () => {
  const H = table(['Herald of Torment', 'Swamp x20']); const g = H.G('me');
  H.put('me:Herald of Torment'); g.you.life = 1; const lib = g.you.library.length, hand = g.you.hand.length;
  H.turn('me', {}, {});
  check('me is out at its upkeep and its library and hand are as they were', g.eliminated && g.you.library.length === lib && g.you.hand.length === hand, [g.eliminated, lib, g.you.library.length, hand, g.you.hand.length]);
  check('the turn still goes on to its end step', H.log(/left the game: the turn goes on/, 2).length === 1, H.log(/out|left/, 4));
});

// u (mix281 g15: Imp's Mischief moved Swords to Plowshares onto Gosta Dirk, protected from white by Sword of War and Peace, and it
// fizzled): a new target is one the spell itself may target, protection included (effects.js retargetAims)
row('Imp\'s Mischief: Swords to Plowshares is not moved onto a creature with protection from white; it is moved onto one without', () => {
  for (const sw of [false, true]) {
    const H = mk({ me: ["Imp's Mischief", 'Swamp x20', 'Savannah Lions'], op: ['Swords to Plowshares', 'Sword of War and Peace', 'Plains x8', 'Savannah Lions'] }, { ai: true, cards });
    const mine = H.put('me:Savannah Lions'), theirs = H.put('op:Savannah Lions');
    if (sw) { const s = H.put('op:Sword of War and Peace'); s.attachedTo = theirs; H.settle(); }
    H.respondWith('me', "Imp's Mischief", { aim: null });
    H.cast('op:Swords to Plowshares', { aim: mine });
    const log = H.log(/./, 30), moved = log.some(l => /now targets op's Savannah Lions/.test(l)), fizz = log.some(l => /Swords to Plowshares fizzles/.test(l));
    check(sw ? 'protected: not moved, no fizzle, ours exiled' : 'unprotected: moved, theirs exiled', sw ? !moved && !fizz && mine.zone !== 'battlefield' : moved && theirs.zone !== 'battlefield', log.filter(l => /Swords|Mischief|exile|fizzle|targets/.test(l)).slice(-6));
  }
});

// u (mix296 g2, mix211 g16 and four more: Cathartic Pyre's "Discard up to two cards, then draw that many cards" chosen, with a hand the
// AI keeps whole, discarding none): a discard of up to N the AI would make none of is worth nothing, and its "draw that many" too
// (effects.estimate discard rd.upTo, pilot chooseDiscardUpTo)
row('Cathartic Pyre: not cast to discard nothing with only Hill Giant in hand; loots two spare Mountains with six lands out', () => {
  for (const spare of [false, true]) {
    const { log } = turn(['Cathartic Pyre', 'Hill Giant', 'Mountain x20'], null, (H, g) => {
      puts(H, 'me', 'Mountain', spare ? 6 : 2); g.move(g.you.library.find(o => o.def.name === 'Cathartic Pyre'), 'hand'); g.move(g.you.library.find(o => o.def.name === 'Hill Giant'), 'hand');
      if (spare) for (let i = 0; i < 2; i++) g.move(g.you.library.find(o => o.def.name === 'Mountain'), 'hand'); });
    const cast = did(log, /^\[1\] cast Cathartic Pyre/), disc = log.some(s => /discards/.test(s));
    check(spare ? 'spare Mountains: cast, discards' : 'only Hill Giant: not cast', spare ? cast && disc : !cast, log.filter(s => /Pyre|mode|discard|draws/.test(s)));
  }
});
// r (rules scan, 28 Dec; online mix220 g46, mix242 g48: Mistmeadow Vanisher; mix201 g1: Skyclave Apparition): a card of a player who
// had left came back onto their battlefield at the next end step, and a token was made for them. What a player owns leaves the game
// with them (800.4a): nothing enters or is created under them after that
row('nothing enters or is created for a player who has left the game', () => {
  { const H = table(['Flickerwisp', 'Plains x20'], ['Hill Giant', 'Plains x8']); const og = H.G('op'); puts(H, 'me', 'Plains', 3);
    const hg = H.put('op:Hill Giant'); H.put('me:Flickerwisp', 'hand'); H.cast('me:Flickerwisp', { aim: hg }); H.settle();
    const ex = og.you.exile.some(o => o.def.name === 'Hill Giant');
    H.t.eliminate(og, 'test'); H.settle(); H.turn('me', {}, {});
    check('Flickerwisp\'s exiled card does not return to the battlefield of a player who left', ex && !H.t.games.some(x => x.bf.some(o => o.def.name === 'Hill Giant')), [ex, H.t.games.map(x => x.bf.map(o => o.def.name))]); }
  { const H = table(['Skyclave Apparition', 'Murder', 'Plains x10', 'Swamp x10'], ['Hill Giant', 'Plains x8']); const og = H.G('op'); puts(H, 'me', 'Plains', 3); puts(H, 'me', 'Swamp', 3);
    const hg = H.put('op:Hill Giant'); H.put('me:Skyclave Apparition', 'hand'); H.cast('me:Skyclave Apparition', { aim: hg }); H.settle();
    const ex = og.you.exile.some(o => o.def.name === 'Hill Giant');
    H.t.eliminate(og, 'test'); H.settle(); H.cast('me:Murder', { aim: 'me:Skyclave Apparition' }); H.settle();
    check('Skyclave Apparition leaving makes no Illusion for the exiled card\'s owner who left', ex && !og.bf.some(o => o.isToken), [ex, og.bf.map(o => o.def.name), H.log(/Illusion|Apparition/, 4)]); }
});

// u (mix205 g6 and two more: Rustler Rampage's spree mode "Untap all creatures target player controls" taken before combat with every
// creature of ours untapped): an untap of all of a kind of ours (or of the player the AI names, itself) with none tapped is worth nothing
// (effects.estimate untap on an 'all' group)
row('Rustler Rampage: "untap all creatures target player controls" is worth nothing with none of ours tapped, something with one', () => {
  for (const tapped of [false, true]) {
    const H = mk({ me: ['Rustler Rampage', 'Mountain x20'], op: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const c = H.put('me:Rustler Rampage', 'hand'); const b = H.put('me:Grizzly Bears'); b.tapped = tapped;
    const m = c.def.statics.flatMap(r => r.a.effects || []).find(e => e.op === 'modal'), o = [].concat(m.modes.options[0]);
    const v = ER.estimate(g, o, { src: c, spell: true });
    check(tapped ? 'Grizzly Bears tapped: worth something' : 'none tapped: 0', tapped ? v > 0 : v === 0, [o.map(x => x.op), v]);
  }
});

// u (mix328 g24: Azula, Ruthless Firebender's "{2}{B}: Until end of turn, Azula gets +1/+1 for each experience counter you have and
// gains menace" activated twice before combat with no experience counter): a pump for each of a count, nothing fixed in it, is worth
// nothing while the count is 0 (effects.estimate pump rd.p / rd.t)
row('Azula, Ruthless Firebender: its pump is not activated with no experience counter; is with two', () => {
  for (const exp of [0, 2]) {
    const { log } = turn(['Azula, Ruthless Firebender', 'Swamp x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 6); H.put('me:Azula, Ruthless Firebender'); if (exp) g.givePlayerCounter('experience', exp); });
    const act = did(log, /^\[1\] activate Azula/);
    check(exp ? 'two experience: activated' : 'none: not activated', exp ? act : !act, log.filter(s => /Azula/.test(s)).slice(0, 4));
  }
});

// u (mix309 g24: Kenrith, the Returned King's "{2}{W}: Target player gains 5 life" activated under an opponent's Quakebringer, "Your
// opponents can't gain life"): life for us is worth nothing while we can't gain life (effects.estimate gain_life, Game#noGain)
row('Kenrith, the Returned King: "Target player gains 5 life" is worth nothing under an opponent\'s Quakebringer, something without', () => {
  for (const quake of [false, true]) {
    const H = mk({ me: ['Kenrith, the Returned King', 'Plains x20'], op: ['Quakebringer', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const k = H.put('me:Kenrith, the Returned King'); if (quake) H.put('op:Quakebringer'); H.settle();
    const r = k.def.activated.find(x => (x.a.effects || []).some(e => e.op === 'gain_life')), v = ER.estimate(g, r.a.effects, { src: k });
    check(quake ? 'Quakebringer: 0' : 'none: worth something', quake ? v === 0 : v > 0, v);
  }
});

// u (mix326 g2: Grab the Reins' "Sacrifice a creature. Grab the Reins deals damage equal to that creature's power to any target." chosen
// with no creature of ours): a sacrifice of one of ours with none there, and the damage off its power, are worth nothing
// (effects.estimate sacrifice_forced, sacNone)
row('Grab the Reins: not cast with no creature anywhere; takes the opponent\'s Grizzly Bears when it is there', () => {
  for (const bears of [false, true]) {
    const { log } = turn(['Grab the Reins', 'Mountain x20'], bears ? ['Grizzly Bears', 'Plains x8'] : null, (H, g) => {
      puts(H, 'me', 'Mountain', 4); if (bears) H.put('op:Grizzly Bears'); g.move(g.you.library.find(o => o.def.name === 'Grab the Reins'), 'hand'); });
    const cast = did(log, /^\[1\] cast Grab the Reins/), m1 = did(log, /choosing mode 1 of 2/);
    check(bears ? 'Grizzly Bears: mode 1' : 'nothing: not cast', bears ? cast && m1 : !cast, log.filter(s => /Grab|mode|gain control|sacrifice/.test(s)));
  }
});

// u (mix306 g22: Gnostro, Voice of the Crags' "{T}: Choose one. X is the number of spells you've cast this turn. • Scry X." taken with
// no spell cast that turn, Gnostro tapped instead of attacking): a scry, surveil or mill counted off something that counts 0 now is
// worth nothing (effects.estimate scry; an X the words define, not one chosen)
row('Gnostro, Voice of the Crags: "Scry X" is worth nothing with no spell cast this turn, something after Soul-Scar Mage', () => {
  for (const cast of [false, true]) {
    const H = mk({ me: ['Gnostro, Voice of the Crags', 'Soul-Scar Mage', 'Mountain x20'], op: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    puts(H, 'me', 'Mountain', 2); const gn = H.put('me:Gnostro, Voice of the Crags');
    if (cast) { H.put('me:Soul-Scar Mage', 'hand'); H.cast('me:Soul-Scar Mage'); H.settle(); }
    const o = gn.def.activated[0].a.effects[0].modes.options.find(x => x[0].op === 'scry'), v = ER.estimate(g, o, { src: gn });
    check(cast ? 'one spell cast: worth something' : 'none cast: 0', cast ? v > 0 : v === 0, v);
  }
});

// u (mix349 g19: Lost in the Maze cast for X=5, "When this enchantment enters, tap X target creatures. Put a stun counter on each of
// those creatures you don't control", tapping none of five opposing creatures): the X of a permanent's own enters trigger is the X paid
// for it (107.3m; OPS.tap rd.x reads ctx.src.xPaid as dmgAims does)
row('Lost in the Maze: cast for X=2, taps and stuns the opponent\'s Hill Giant and Savannah Lions', () => {
  const { g, log } = turn(['Lost in the Maze', 'Island x20'], ['Hill Giant', 'Savannah Lions', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 4); H.put('op:Hill Giant'); H.put('op:Savannah Lions'); g.move(g.you.library.find(o => o.def.name === 'Lost in the Maze'), 'hand'); });
  const foes = g.table.games.filter(h => h !== g).flatMap(h => h.bf).filter(o => /Hill Giant|Savannah Lions/.test(o.def.name));
  check('both tapped, each stunned', foes.length === 2 && foes.every(o => o.tapped && (o.counters || {}).stun > 0), [log.filter(s => /Maze|tap/.test(s)), foes.map(o => [o.tapped, o.counters])]);
});

// u (mix322 g13: a Clue cracked for {2} under an opponent's Narset, Parter of Veils, "Each opponent can't draw more than one card each
// turn", the turn's card already drawn): a draw for us that a draw lock stops draws nothing, so it is worth nothing (effects.estimate
// draw, Table locks no_draw / one_draw)
row('Clue: not cracked under an opponent\'s Narset, Parter of Veils after the draw step; cracked without her', () => {
  const C = require('../engine2/sim/cards');
  for (const nar of [false, true]) {
    const { log } = turn(['Island x20'], nar ? ['Narset, Parter of Veils', 'Plains x8'] : null, (H, g) => {
      puts(H, 'me', 'Island', 4); g.createToken(C.tokenDef({ name: 'Clue', types: 'Artifact — Clue', predefined: true })); if (nar) H.put('op:Narset, Parter of Veils'); });
    const act = did(log, /^\[1\] activate Clue/);
    check(nar ? 'Narset: not cracked' : 'no Narset: cracked', nar ? !act : act, log.filter(s => /Clue|Narset/.test(s)));
  }
});

// u (mix313 g2: Magda, Brazen Outlaw's "Sacrifice five Treasures: Search your library for an artifact or Dragon card, put that card onto
// the battlefield" activated twenty times beside Quark, Humble Proprietor's "You can't sacrifice Treasure tokens", each search made with
// no Treasure sacrificed): a permanent we can't sacrifice pays no sacrifice cost (118.3; Game#activatable sac_n, cantSacYours)
row('Magda, Brazen Outlaw: "Sacrifice five Treasures" can\'t be activated beside Quark, Humble Proprietor; can without him', () => {
  const C = require('../engine2/sim/cards');
  for (const quark of [false, true]) {
    const H = mk({ me: ['Magda, Brazen Outlaw', 'Quark, Humble Proprietor', 'Mountain x20'], op: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const m = H.put('me:Magda, Brazen Outlaw'); if (quark) H.put('me:Quark, Humble Proprietor');
    for (let i = 0; i < 5; i++) g.createToken(C.tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }));
    const r = m.def.activated.find(x => /\bsacrifice five treasures\b/i.test(x.a.text || '')), ok = !!(r && g.activatable(m, r));
    check(quark ? 'Quark: not activatable' : 'no Quark: activatable', quark ? !ok : ok, [!!r, ok]);
  }
});

// u (mix370 g4: Soulshriek's "Target creature you control gets +X/+0 until end of turn, where X is the number of creature cards in your
// graveyard. Sacrifice that creature at the beginning of the next end step" cast with none there: +0, then its creature sacrificed): a
// pump for each of a count an X the words define, at 0, is worth nothing (effects.estimate pump rd.p / rd.t)
row('Soulshriek: its pump is worth nothing with no creature card in the graveyard, something with two', () => {
  for (const gy of [0, 2]) {
    const H = mk({ me: ['Soulshriek', 'Hill Giant x2', 'Swamp x20'], op: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const c = H.put('me:Soulshriek', 'hand'); H.put('me:Grizzly Bears');
    for (let i = 0; i < gy; i++) g.move(g.you.library.find(o => o.def.name === 'Hill Giant'), 'graveyard');
    const pump = c.def.statics.flatMap(r => r.a.effects || []).filter(e => e.op === 'pump'), v = ER.estimate(g, pump, { src: c, spell: true });
    check(gy ? 'two in the graveyard: worth something' : 'none: 0', gy ? v > 0 : v === 0, v);
  }
});

// u (mix373 g15 and five more: Pyre-Sledge Arsonist's "{1}, {T}: This creature deals X damage to any target, where X is the number of
// permanents you've sacrificed this turn" activated with none sacrificed, dealing none): damage counted off a count at 0 is worth nothing
// (effects.estimate damage)
row('Pyre-Sledge Arsonist: its damage is worth nothing with nothing sacrificed this turn, something after a Mountain is', () => {
  for (const sac of [false, true]) {
    const H = mk({ me: ['Pyre-Sledge Arsonist', 'Mountain x20'], op: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    puts(H, 'me', 'Mountain', 3); const p = H.put('me:Pyre-Sledge Arsonist');
    if (sac) { g.sacrifice(g.bf.find(o => o.def.name === 'Mountain')); H.settle(); }
    const v = ER.estimate(g, p.def.activated[0].a.effects, { src: p });
    check(sac ? 'one sacrificed: worth something' : 'none: 0', sac ? v > 0 : v === 0, v);
  }
});

// u (mix368 g5 and seven more: Witherbloom Charm's "You may sacrifice a permanent. If you do, draw two cards." chosen on turn two with
// only lands, the AI then sacrificing none): a "may" sacrifice the AI would decline (no spare permanent: a token, or mana value 1 or less
// making no mana) is worth nothing, nor its "if you do" (effects.estimate sacrifice_forced rd.may, sacNone)
row('Witherbloom Charm: mode 1 is not taken with only lands; taken, sacrificing a Clue, with one', () => {
  const C = require('../engine2/sim/cards');
  for (const clue of [false, true]) {
    const { log } = turn(['Witherbloom Charm', 'Swamp x10', 'Forest x10'], null, (H, g) => {
      H.put('me:Swamp'); H.put('me:Forest'); if (clue) g.createToken(C.tokenDef({ name: 'Clue', types: 'Artifact — Clue', predefined: true }));
      g.move(g.you.library.find(o => o.def.name === 'Witherbloom Charm'), 'hand'); });
    const m1 = did(log, /choosing mode 1 of 3/), sac = did(log, /^\[1\] sacrifice Clue/);
    check(clue ? 'Clue: mode 1, Clue sacrificed' : 'lands only: not mode 1', clue ? m1 && sac : !m1, log.filter(s => /Charm|mode|sacrifice|draws/.test(s)));
  }
});


// card lock (30 Dec, twin push: the deck games no longer showed these work; each played by name at a table)
const opTurnL = (H) => { H.t.active = H.G('op'); for (const g of H.t.games) g.phase = g === H.G('op') ? 'main1' : 'opp'; };
row('Misdirection: the opponent\'s Lightning Bolt at me is moved to another target', () => {
  const H = table(['Misdirection', 'Island x20'], ['Lightning Bolt', 'Mountain x20'], ['Forest x20']); const g = H.G('me');
  H.respondWith('me', 'Misdirection', {});
  opTurnL(H); H.put('op:Lightning Bolt', 'hand'); H.cast('op:Lightning Bolt', { pool: ['R'], aim: 'player:me', keepTurn: true }); H.settle();
  check('I took no damage; the Bolt was retargeted', g.you.life === 40 && did(H.log(/./, 99999), /Lightning Bolt now targets/), [g.you.life, H.log(/Misdir|Bolt|target/i, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Satoru, the Infiltrator: it and a creature put onto the battlefield (not cast) each draw a card', () => {
  const H = table(['Satoru, the Infiltrator', 'Grizzly Bears', 'Swamp x20']); const g = H.G('me'); const h0 = g.you.hand.length;
  H.put('me:Satoru, the Infiltrator'); H.put('me:Grizzly Bears');
  check('two cards drawn', g.you.hand.length - h0 === 2, [g.you.hand.length - h0, H.log(/./, 6)]);
});
row('Song of Freyalise: chapter I gives our creatures "{T}: Add one mana of any color."', () => {
  for (const song of [false, true]) {
    const H = table(['Song of Freyalise', 'Grizzly Bears', 'Forest x20', 'Hill Giant']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Grizzly Bears').sick = false; if (song) H.put('me:Song of Freyalise');
    H.put('me:Hill Giant', 'hand'); puts(H, 'me', 'Forest', 3);
    check(`Song ${song}: Hill Giant ({3}{R}) castable from three Forests and the Bears only with the Song`, !!g.castable(H.find('me:Hill Giant', ['hand']), 'hand') === song);
  }
});

// u (mix389 g12: Tifa's Limit Break, tiered, cast with no creature on the battlefield, "Target creature gets +2/+2" going to the
// graveyard): a target the data filed with no object takes the kind of its one "target <kind>" in the words (cards.js noObjectTarget),
// so no creature is no legal target (601.2c)
row("Tifa's Limit Break: not cast with no creature; cast on our Grizzly Bears", () => {
  for (const bear of [false, true]) {
    const { log } = turn(["Tifa's Limit Break", 'Grizzly Bears', 'Forest x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 3); if (bear) H.put('me:Grizzly Bears'); g.move(g.you.library.find(o => o.def.name === "Tifa's Limit Break"), 'hand'); });
    const cast = did(log, /cast Tifa's Limit Break/);
    check(bear ? 'a creature: cast at it' : 'no creature: not cast', bear ? cast && did(log, /targeting Grizzly Bears/) : !cast, log.filter(s => /Tifa|target/.test(s)));
  }
});

// u (mix401 g11: Miss Highwater's "Whenever ~ deals combat damage to a player who doesn't have a contract counter, they may discard
// their hand. If they do, they draw seven cards and get a contract counter" never fired): the damaged player read by the counters they
// have (read/trigger_damage.js), and "get a contract counter" is that player's (read/put_counter.js PLAYER_KINDS, rd.players 'that')
row('Miss Highwater: the hit player wheels and gets a contract counter, once', () => {
  const H = table(['Miss Highwater', 'Swamp x20']); const g = H.G('me'), d = H.G('op');
  const m = H.put('me:Miss Highwater'); m.sick = false; m.summoningSick = false;
  d.you.hand.slice(1).forEach(x => d.move(x, 'library')); while (d.you.hand.length < 1) d.draw(1);   // (a hand of one: worth the wheel)
  H.turn('me', { attack: [['me:Miss Highwater', 'op']] });
  const pc = () => (d.contracts || []).length + ((d.you.pcounters || {}).contract || 0);   // (the contract lives on Game#contracts: effects.js contract_wheel)
  check('first hit: 7 cards, 1 contract counter, none on Miss Highwater', d.you.hand.length === 7 && pc() === 1 && !((m.counters || {}).contract), [d.you.hand.length, pc(), m.counters]);
  d.move(d.you.hand[0], 'graveyard');
  H.turn('me', { attack: [['me:Miss Highwater', 'op']] });
  check('second hit (10 damage dealt in all): no trigger (6 cards, still 1 counter)', d.you.life === 30 && d.you.hand.length === 6 && pc() === 1, [d.you.life, d.you.hand.length, pc()]);
});
// m (Suspend Aggression held in mix322 g21, mix331 g21, mix349 g21, mix387 g24; when cast, only its own top card exiled): "Exile target
// nonland permanent and the top card of your library", filed as two effects with the whole sentence each, was read twice as the
// library's top card (read/exile.js); "For each of those cards, its owner may play it" covers both (read/play_from_zone.js eachThose)
row('Suspend Aggression: the target and the top card are exiled, each playable by its owner', () => {
  const { H, log } = turn(['Suspend Aggression', 'Mountain x10', 'Plains x10'], ['Craw Wurm', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 2); puts(H, 'me', 'Plains', 2); H.put('op:Craw Wurm'); g.move(g.you.library.find(o => o.def.name === 'Suspend Aggression'), 'hand'); });
  const og = H.G('op'), cw = og.you.exile.find(o => o.def.name === 'Craw Wurm');
  check('Craw Wurm exiled, playable by its owner, and a card of ours exiled', !!cw && cw.playableUntil != null && did(log, /Craw Wurm: its owner may play it/) && did(log, /^\[1\]\s+exile (?!op's)/), log.filter(s => /exile|play it|cast/.test(s)));
});

// u (mix331 g17: Fear of Sleep Paralysis's "tap up to one target creature and put a stun counter on it" tapped Junk Diver and put the
// counter on the commander beside it): the data gave the counter a target of its own; "it" is the creature the tap chose
// (read/put_counter.js rd.onPrev)
row('Fear of Sleep Paralysis: the stun counter goes on the creature it tapped', () => {
  const H = table(['Fear of Sleep Paralysis', 'Swamp x20'], ['Plains x8', 'Grizzly Bears', 'Hill Giant']);
  puts(H, 'me', 'Swamp', 6); const gb = H.put('op:Grizzly Bears'), hg = H.put('op:Hill Giant'); hg.tapped = true; hg.isCommander = true;
  H.cast('me:Fear of Sleep Paralysis'); H.settle();
  const st = o => ((o.counters || {}).stun || 0);
  check('Grizzly Bears tapped with the stun counter; none on the Hill Giant', gb.tapped && st(gb) === 1 && st(hg) === 0, [gb.tapped, st(gb), st(hg)]);
});

// u (mix401 g12, mix372 g13: Drown in the Loch's "Destroy target creature with mana value less than or equal to the number of cards in
// its controller's graveyard" cast with no creature that low, resolving as nothing): the limit the data dropped (read/destroy.js
// rd.mvMax) is part of the target's legality as it is cast (Game#targetsAvailable)
row('Drown in the Loch: not cast at a mana value 2 creature over a 1-card graveyard; cast with 2 cards', () => {
  for (const gy of [1, 2]) {
    const { log } = turn(['Drown in the Loch', 'Island x10', 'Swamp x10'], ['Plains x8', 'Grizzly Bears'], (H, g) => {
      H.put('me:Island'); H.put('me:Swamp'); H.put('op:Grizzly Bears'); const d = H.G('op'); for (let i = 0; i < gy; i++) d.move(d.you.library[0], 'graveyard');
      g.move(g.you.library.find(o => o.def.name === 'Drown in the Loch'), 'hand'); });
    const cast = did(log, /cast Drown in the Loch/);
    check(gy === 1 ? '1 card: not cast' : '2 cards: Grizzly Bears destroyed', gy === 1 ? !cast : did(log, /destroy op's Grizzly Bears/), log.filter(s => /Drown|destroy|target/.test(s)));
  }
});
// u (mix303 g12, mix309 g9, mix373 g18: Obscura Charm's "Return target multicolored permanent card with mana value 3 or less from your
// graveyard to the battlefield tapped" chosen with no such card): the data's target has no count; "Return target … card from your
// graveyard" is one target (cards.js noCountTarget), so with none the mode is not legal and the removal mode is taken
row('Obscura Charm: with an empty graveyard the destroy mode is chosen, not the return', () => {
  const { log } = turn(['Obscura Charm', 'Island x10', 'Swamp x10', 'Plains x5'], ['Plains x8', 'Grizzly Bears'], (H, g) => {
    H.put('me:Island'); H.put('me:Swamp'); H.put('me:Plains'); H.put('op:Grizzly Bears'); g.move(g.you.library.find(o => o.def.name === 'Obscura Charm'), 'hand'); });
  check('mode 3 at Grizzly Bears', did(log, /choosing mode 3 of 3/) && did(log, /destroy op's Grizzly Bears/), log.filter(s => /Obscura|mode|destroy|target/.test(s)));
});

// u / m (mix326 g21: Rite of Harmony's "Whenever a creature or enchantment you control enters this turn, draw a card" was made with the
// placeholder subject {or_self}, its kinds lost to whatever reads the trigger's subject): the head's kinds are the subject
// (read/branch.js turnWhen subject; effects.js turnWhen)
row('Rite of Harmony: the delayed trigger\'s subject is creatures and enchantments you control; a Sol Ring draws nothing, a Grizzly Bears one', () => {
  const H = table(['Rite of Harmony', 'Grizzly Bears', 'Sol Ring', 'Forest x20', 'Plains x5']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Forest', 3); puts(H, 'me', 'Plains', 3);
  for (const n of ['Rite of Harmony', 'Grizzly Bears', 'Sol Ring']) g.move(g.you.library.concat(g.you.exile).find(o => o.def.name === n), 'hand');
  H.cast('me:Rite of Harmony');
  const sub = ((g.emblems || []).find(e => e.obj) || { obj: { def: { triggers: [{ a: { trigger: {} } }] } } }).obj.def.triggers[0].a.trigger.subject || {};
  const l0 = g.you.library.length; H.cast('me:Sol Ring'); const l1 = g.you.library.length; H.cast('me:Grizzly Bears'); const l2 = g.you.library.length;
  check('subject creature + enchantment, yours; draws 0 then 1', JSON.stringify(sub.types) === '["creature","enchantment"]' && sub.controller === 'you' && l0 - l1 === 0 && l1 - l2 === 1, [sub, l0 - l1, l1 - l2]);
});

// u (mix350 g15: Oviya, Automech Artisan's "You may put a creature or Vehicle card from your hand onto the battlefield" put a Forest): the
// data's put from hand has no object, its kinds only in the words; they are the object (cards.js handPutKinds)
row('Oviya, Automech Artisan: its put from hand is of creature or Vehicle cards', () => {
  const H = table(['Oviya, Automech Artisan', 'Forest x20']); const o = H.put('me:Oviya, Automech Artisan');
  const t = o.def.activated[0].a.effects[0].target || {};
  check('object types creature, vehicle', JSON.stringify((t.object || {}).types) === '["creature","vehicle"]', t);
});
// m (mix405: Waking Nightmare and Three Tragedies held all game, "Target player discards two / three cards", estimate 0): a discard an
// opponent makes is worth the cards it takes (effects.estimate discard), nothing with their hands empty
row('Waking Nightmare: worth the cards an opponent discards', () => {
  for (const cardsIn of [0, 3]) {
    const H = mk({ me: ['Waking Nightmare', 'Swamp x20'], op: ['Island x20'] }, { ai: true, cards }); const g = H.G('me');
    const op = H.G('op'); op.you.hand.slice().forEach(o => op.move(o, 'library')); for (let i = 0; i < cardsIn; i++) H.put('op:Island', 'hand');
    const o = g.you.hand.concat(g.you.library).find(x => x.def.name === 'Waking Nightmare');
    const v = ER.estimate(g, o.def.statics.flatMap(r => r.a.effects || []), { src: o });
    check(cardsIn ? 'three cards in an opponent\'s hand: worth 2' : 'empty hands: 0', cardsIn ? v >= 2 : v === 0, v);
  }
});

row('a mode whose name holds a comma is read: Dathon and Picard at El-Adrel\'s "Shaka, When the Walls Fell" makes each opponent sacrifice (mix409 g6, nothing sacrificed)', () => {
  const H = mk({ me: ['Dathon and Picard at El-Adrel', 'Plains x8'], op: ['Sol Ring', 'Plains x8'], op2: ['Arcane Signet', 'Plains x8'] }, { ai: true, cards });
  H.put('op:Sol Ring'); H.put('op2:Arcane Signet');
  H.cast('me:Dathon and Picard at El-Adrel', { modes: [1] });
  check('both opponents\' artifacts sacrificed', !H.G('op').bf.some(o => o.def.name === 'Sol Ring') && !H.G('op2').bf.some(o => o.def.name === 'Arcane Signet'), H.log(/sacrific|Dathon/, 10));
});

row('a mode\'s or chapter\'s name holding a comma is one name to every reader (read/mode_name.js): Test of Loyalty\'s "Plain, Simple Garak", Balance of Terror\'s "II, III"; a rules sentence before its dash is kept', () => {
  const MN = require('../engine2/sim/read/mode_name'), { buildDef } = require('../engine2/sim/cards'), RX = require('../engine2/sim/read/exile');
  const cases = [['• shaka, when the walls fell — each opponent sacrifices', 'each opponent sacrifices'], ['plain, simple garak — exile target card', 'exile target card'], ['ii, iii — exile up to one', 'exile up to one'],
    ['coven — whenever', 'whenever'], ['whenever this creature attacks, choose one — x', null], ['at the beginning of combat on your turn, each opponent faces a villainous choice — x', null], ["target creature's owner shuffles it into their library, then faces a villainous choice — x", null]];
  for (const [t, want] of cases) check('strip: ' + t, MN.strip(t) === (want == null ? t : want), MN.strip(t));
  const words = name => { const d = buildDef(cards.find(c => c.name === name)), out = [];
    const walk = (l, a) => { for (const e of [].concat(l || [])) { if (!e) continue; if (e.op === 'exile') { const r = RX.read(e, a, d); if (r) out.push(r.words); } if (e.sub) walk(e.sub, a); if (e.modes && e.modes.options) e.modes.options.forEach(o => walk(o, a)); } };
    for (const k of ['statics', 'triggers']) for (const r of d[k] || []) walk((r.a || r).effects, r.a || r); return out; };
  const tl = words('Test of Loyalty'), bt = words('Balance of Terror');
  check('Test of Loyalty: its exile\'s words without the mode\'s name', tl.includes('exile target card from a graveyard'), tl);
  check('Balance of Terror: its chapter II, III exile\'s words without the chapters', bt.includes('exile up to one other target permanent you control'), bt);
});

row('a creature given to a target opponent is never that opponent\'s own, nor ours while an opponent\'s is there: Wrong Turn (mix402 g1, Chira\'s Elephant "given" to Chira)', () => {
  const H = mk({ me: ['Wrong Turn', 'Grizzly Bears', 'Island x8'], op: ['Hill Giant', 'Plains x8'], op2: ['Serra Angel', 'Plains x8'] }, { ai: true, cards });
  const b = H.put('me:Grizzly Bears'), hg = H.put('op:Hill Giant'), sa = H.put('op2:Serra Angel');
  const was = new Map([b, hg, sa].map(o => [o.def.name, o.home || H.G('me')]));
  H.cast('me:Wrong Turn');
  const now = nmz => [H.G('me'), H.G('op'), H.G('op2')].find(h => h.bf.some(o => o.def.name === nmz && (o.home || h) === h));
  check('Grizzly Bears still ours', now('Grizzly Bears') === H.G('me'), H.log(/Wrong Turn|gain control|targeting/, 6));
  check('a creature changed hands', ['Hill Giant', 'Serra Angel'].some(x => now(x) && now(x) !== was.get(x)), H.log(/Wrong Turn|gain control|targeting/, 6));
});
row('an edict whose subject the data files as the target\'s who is still that player\'s choice: Blot Out exiles the opponent\'s creature of greatest mana value, not the caster\'s pick (census, mix414-416 lead)', () => {
  const H = mk({ me: ['Blot Out', 'Swamp x8'], op: ['Grizzly Bears', 'Serra Angel', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  H.put('op:Grizzly Bears'); H.put('op:Serra Angel');
  H.cast('me:Blot Out');
  const op = H.G('op'), has = n => op.bf.some(o => o.def.name === n && (o.home || op) === op);
  check('Serra Angel exiled, Grizzly Bears kept', !has('Serra Angel') && has('Grizzly Bears'), H.log(/Blot Out|exile/, 6));
});

row('a "with the greatest/least <stat> among <kinds> they control" qualifier is read against each permanent\'s own controller (read/filter census: Riveteers Charm mix416 g2, Soul Shatter, Witch-king, End of the Hunt...); "you don\'t control" is left alone', () => {
  const RF = require('../engine2/sim/read/filter');
  const H = mk({ me: ['Swamp x8'], op: ['Grizzly Bears', 'Serra Angel', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const b = H.put('op:Grizzly Bears'), s = H.put('op:Serra Angel');
  const f = { types: ['creature', 'planeswalker'], controller: 'opp', text: 'with the greatest mana value among creatures and planeswalkers they control' };
  check('read', RF.qualifierUnread(f) == null, RF.qualifierUnread(f));
  check('Serra Angel is the greatest, Grizzly Bears is not', F.matches(g, f, s, null) && !F.matches(g, f, b, null));
  const l = Object.assign({}, f, { text: 'with the least power among creatures they control' });
  check('least power: Grizzly Bears, not Serra Angel', F.matches(g, l, b, null) && !F.matches(g, l, s, null));
  const u = { types: ['creature'], text: 'with the greatest mana value among creatures you don\'t control' };
  check('"you don\'t control" is not taken by this reading', RF.qualifierUnread(u) != null, RF.qualifierUnread(u));
});

row('the greatest-among qualifier is read the same in the data\'s shorter and longer words: Gix\'s Command\'s "the greatest power among creatures they control" (no "with"), Crackling Doom\'s "a creature with the greatest power among creatures that player controls" (mix39x-41x gap lists)', () => {
  const RF = require('../engine2/sim/read/filter');
  const H = mk({ me: ['Swamp x8'], op: ['Grizzly Bears', 'Serra Angel', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const b = H.put('op:Grizzly Bears'), s = H.put('op:Serra Angel');
  for (const text of ['the greatest power among creatures they control', 'a creature with the greatest power among creatures that player controls']) {
    const f = { types: ['creature'], text };
    check('read: ' + text, RF.qualifierUnread(f) == null, RF.qualifierUnread(f));
    check('Serra Angel, not Grizzly Bears: ' + text, F.matches(g, f, s, null) && !F.matches(g, f, b, null));
  }
});
row('a goad of every creature our opponents control is worth those creatures: Fast Forward with three opposing Hill Giants, and with one (mix417 g20)', () => {
  for (const n of [3, 1]) {
    const H = mk({ me: ['Fast Forward', 'Mountain x20'], op: ['Hill Giant x3', 'Island x20'] }, { ai: true, cards }); const g = H.G('me');
    for (let i = 0; i < n; i++) H.put('op:Hill Giant');
    const o = g.you.hand.concat(g.you.library).find(x => x.def.name === 'Fast Forward');
    const v = ER.estimate(g, o.def.statics.flatMap(r => r.a.effects || []), { src: o });
    check(n === 3 ? 'three opposing creatures: worth 2 or more' : 'one: nothing', n === 3 ? v >= 2 : v <= 0, v);
  }
});

row('card lock (u 30 Dec): Ioreth of the Healing House\'s "{T}: Untap two other target legendary creatures." untaps two tapped legendary creatures of ours, played by name', () => {
  const H = mk({ me: ['Ioreth of the Healing House', 'Aragorn, Hornburg Hero', 'Carth the Lion', 'Plains x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const io = H.put('me:Ioreth of the Healing House'); io.sick = false;
  const a = H.put('me:Aragorn, Hornburg Hero'), c = H.put('me:Carth the Lion'); a.tapped = true; c.tapped = true;
  const k = io.def.activated.findIndex(r => /two other target legendary/i.test((r.a && r.a.text) || ''));
  const r = H.activate('me:Ioreth of the Healing House', k);
  check('activated, Ioreth tapped, both legends untapped', r === true && io.tapped && !a.tapped && !c.tapped, H.log(/Ioreth|untap/, 6));
});

row('card lock (u 30 Dec): Conduit of Worlds casts a nonland permanent card from our graveyard when no spell was cast this turn, then no other spell is castable this turn, played by name', () => {
  const H = mk({ me: ['Conduit of Worlds', 'Craw Wurm', 'Grizzly Bears', 'Forest x12'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (let i = 0; i < 12; i++) H.put('me:Forest');
  H.put('me:Conduit of Worlds');
  const w = g.you.library.concat(g.you.exile, g.you.hand).find(o => o.def.name === 'Craw Wurm'); g.move(w, 'graveyard');
  const b = g.you.library.concat(g.you.exile, g.you.hand, g.you.command).find(o => o.def.name === 'Grizzly Bears'); if (b.zone !== 'hand') g.move(b, 'hand');
  const pre = !!g.castable(b, 'hand');
  const r = H.activate('me:Conduit of Worlds', 0, { aim: w, keepPool: true }); H.settle();
  check('Grizzly Bears castable before', pre);
  check('Craw Wurm cast from the graveyard onto the battlefield', r === true && g.bf.includes(w), H.log(/Conduit|Craw Wurm|cast/, 8));
  check('then Grizzly Bears is not castable this turn, with Forests left', g.bf.filter(o => o.def.name === 'Forest' && !o.tapped).length >= 2 && !g.castable(b, 'hand'), H.log(/can't cast/, 3));
});

row('card lock (u 30 Dec): Balor\'s "Target opponent sacrifices a nontoken artifact of their choice" mode, chosen on its attack, takes an opponent\'s artifact, played by name', () => {
  const H = mk({ me: ['Balor', 'Swamp x12'], op: ['Plains x8', 'Arcane Signet'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (let i = 0; i < 4; i++) H.put('me:Swamp');
  const b = H.put('me:Balor'); b.sick = false; b.enteredTurn = -5;
  const s = H.put('op:Arcane Signet');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => {} });
  check('Balor attacked, the sacrifice mode chosen, Arcane Signet gone', H.log(/attack with Balor/, 3).length > 0 && s.zone !== 'battlefield', H.log(/Balor|mode|sacrific/, 8));
});
row('"that creature" after an up-to target left empty is that absent target, not the creature the trigger is about: Abigale, Eloquent First-Year alone keeps no counters; with Grizzly Bears they go on the Bears (mix418 g3)', () => {
  for (const bears of [false, true]) {
    const H = mk({ me: ['Abigale, Eloquent First-Year', 'Grizzly Bears', 'Plains x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
    for (let i = 0; i < 3; i++) H.put('me:Plains');
    const b = bears ? H.put('me:Grizzly Bears') : null;
    H.cast('me:Abigale, Eloquent First-Year', bears ? { aim: 'me:Grizzly Bears' } : {}); H.settle();
    const g = H.G('me'), a = g.bf.find(o => o.def.name === 'Abigale, Eloquent First-Year'), n = o => Object.values((o && o.counters) || {}).reduce((x, y) => x + y, 0);
    check(bears ? 'counters on Grizzly Bears, none on Abigale' : 'alone: no counters on Abigale', !!a && n(a) === 0 && (!bears || n(b) === 3), H.log(/Abigale|counter|loses/, 8));
  }
});

row('the data\'s gloss "it — the <kind> that dealt the damage" is the creature the trigger is about: Gorbag of Minas Morgul\'s "you may sacrifice it" (mix422 g13, a gap each time)', () => {
  const RF = require('../engine2/sim/read/filter');
  const H = mk({ me: ['Goblin Piker', 'Goblin Rabblemaster', 'Mountain x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const p = H.put('me:Goblin Piker'), r = H.put('me:Goblin Rabblemaster');
  const f = { types: ['creature'], sub: ['Goblin', 'Orc'], controller: 'you', text: 'it — the Goblin or Orc that dealt the damage' };
  check('read', RF.qualifierUnread(f) == null, RF.qualifierUnread(f));
  check('the one that dealt the damage, not the other', F.matches(g, f, p, null, p) && !F.matches(g, f, r, null, p));
});

row('"for each opponent, up to one target <kind> that player controls" as a filter is an opponent\'s permanent of that kind: King Solomon\'s Frogs exiles one of each opponent\'s (mix441-444, a gap 27 to 42 times a game)', () => {
  const RF = require('../engine2/sim/read/filter');
  for (const t of ['for each opponent, up to one target permanent that player controls', 'for each opponent, up to one target creature or planeswalker that player controls', 'for each opponent, target creature that player controls'])
    check('read: ' + t, RF.qualifierUnread({ types: ['creature'], text: t }) == null, RF.qualifierUnread({ types: ['creature'], text: t }));
  const H = mk({ me: ["King Solomon's Frogs", 'Serra Angel', 'Island x8'], op: ['Serra Angel', 'Plains x8'], op2: ['Hill Giant', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const mine = H.put('me:Serra Angel'), a = H.put('op:Serra Angel'), b = H.put('op2:Hill Giant');
  const f = { types: ['permanent'], controller: 'opp', mv_cmp: { op: '>=', n: 3 }, text: 'for each opponent, up to one target permanent that player controls' };
  check('an opponent\'s Serra Angel matches, ours does not', F.matches(g, f, a, null) && !F.matches(g, f, mine, null));
  H.cast("me:King Solomon's Frogs"); H.settle();
  check('each opponent\'s permanent exiled', a.zone === 'exile' && b.zone === 'exile' && mine.zone === 'battlefield', H.log(/Frogs|exile|draws/, 8));
});

row('"that creature\'s controller may have target creature of their choice get -N/-N": the entering creature\'s controller chooses, among the others\' creatures: Death Match (mix444 g22, its controller shrank every creature an opponent played)', () => {
  const PUMP = require('../engine2/sim/read/pump');
  const dm = cards.find(c => c.name === 'Death Match'), e = dm.ir.faces[0].abilities[0].effects[0];
  check('read: chooser evt_ctl', PUMP.of(e, dm.ir.faces[0].abilities[0].text).chooser === 'evt_ctl');
  const H = mk({ me: ['Death Match', 'Hill Giant', 'Swamp x8'], op: ['Grizzly Bears', 'Forest x8'], op2: ['Llanowar Elves', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  H.put('me:Death Match'); const hg = H.put('me:Hill Giant'); hg.enteredTurn = -5;
  for (let i = 0; i < 2; i++) H.put('op:Forest');
  const b = o.you.library.concat(o.you.hand, o.you.command).find(x => x.def.name === 'Grizzly Bears'); if (b.zone !== 'hand') o.move(b, 'hand');
  H.cast('op:Grizzly Bears'); H.settle();
  check('the Bears\' controller aimed it at Hill Giant, not at its own Bears', hg.zone !== 'battlefield' && b.zone === 'battlefield', H.log(/Death Match|targeting|gets/, 8));
});

row('a step whose own words begin "When you discard a card this way," after the discard is that discard\'s reflexive trigger: Talion\'s Messenger\'s loot is not lost when every Faerie has shroud (two Scions of Oona, mix452), and with one Scion the counter goes on it after the discard', () => {
  for (const scions of [2, 1]) {
    const H = mk({ me: ["Talion's Messenger", 'Scion of Oona x2', 'Mountain x5'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 5; i++) H.put('me:Island');
    const t = H.put("me:Talion's Messenger"); t.enteredTurn = -5; const sc = []; for (let i = 0; i < scions; i++) { const o = H.put('me:Scion of Oona'); o.enteredTurn = -5; sc.push(o); }
    for (let i = 0; i < 2; i++) g.move(g.you.library.find(o => o.def.name === 'Mountain'), 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => {}, main2: () => {} });
    const log = H.log(/./, 99999).slice(n0);
    check(scions + ' Scion(s): attacked with Talion\'s Messenger', did(log, /attack with Talion's Messenger/), log.slice(0, 8));
    check(scions + ' Scion(s): the loot was done', did(log, /me discards/), log.filter(s => /Talion|discard|draws|legal target/.test(s)));
    if (scions === 1) check('one Scion: the counter on the Scion, the one Faerie without shroud', ((sc[0].counters || {})['+1/+1'] || 0) === 1, log.filter(s => /Talion|targeting|counter/.test(s)));
  }
});

row('a copy of a spell countered has the mana value of what it copies: Reinterpret countering a copy of Hill Giant casts our Hill Giant free, with no gap (mix454: a demonstrate copy of Creative Technique countered, "free cast: mana value cap not known (last_mv)")', () => {
  const H = table(['Reinterpret', 'Craw Wurm', 'Hill Giant', 'Island x15', 'Mountain x15'], ['Hill Giant', 'Mountain x8']); const g = H.G('me'), op = H.G('op');
  puts(H, 'me', 'Island', 2); puts(H, 'me', 'Mountain', 2); H.put('me:Reinterpret', 'hand'); H.put('me:Craw Wurm', 'hand'); H.put('me:Hill Giant', 'hand');
  const sp = H.put('op:Hill Giant', 'hand'); op.move(sp, 'stack'); H.t.stack.push({ kind: 'spell', copy: true, g: op, obj: sp, label: 'Hill Giant', ctx: {}, resolve: () => op.move(sp, 'battlefield') });
  H.cast('me:Reinterpret'); H.settle();
  check('our Hill Giant (4) is cast free, Craw Wurm (6) is not', H.bf('me').some(n => /^Hill Giant/.test(n)) && H.z('me', 'hand').includes('Craw Wurm'), [H.bf('me'), H.z('me', 'hand'), H.log(/./, 6)]);
  check('no gap', !H.skips().length, H.skips());
});

row('a pick from our library into our hand ("look at the top five … reveal … and put it into your hand") is worth a card: There\'s Coffee in that Nebula and Commune with Nature are cast with mana to spare (mix462 g15)', () => {
  for (const [card, land] of [["There's Coffee in that Nebula", 'Plains'], ['Commune with Nature', 'Forest']]) {
    const { g, log } = turn([card, land + ' x20', 'Grizzly Bears x10'], null, (H, g) => { puts(H, 'me', land, 6); g.move(g.you.library.find(o => o.def.name === card), 'hand'); });
    const o = g.you.graveyard.concat(g.you.hand).find(x => x.def.name === card) || null;
    check(card + ': estimate above 0', o && ER.estimate(g, o.def.statics.flatMap(r => r.a.effects || []), { src: o }) > 0);
    check(card + ': cast', did(log, new RegExp('cast ' + card.replace(/'/g, '.'))), log.filter(s => /cast/.test(s)));
  }
});

// card lock (30 Dec evening, twin push: the deck games no longer showed these work; each played by name at a table)
row('The Gaffer: a card at the end step only after 3 life gained this turn', () => {
  for (const gain of [0, 3]) {
    const H = table(['The Gaffer', 'Plains x20']); const g = H.G('me');
    H.put('me:The Gaffer'); const h0 = g.you.hand.length;
    H.turn('me', { main1: () => { if (gain) g.gainLife(gain); } });
    check(`gained ${gain}: ${gain ? 'draw step and end step' : 'the draw step only'}`, g.you.hand.length - h0 === (gain ? 2 : 1), [g.you.hand.length - h0, H.log(/Gaffer/, 4)]);
  }
});
row('Kirri, Talented Sprout: other Plants and Treefolk of ours get +2/+0', () => {
  const H = table(['Kirri, Talented Sprout', 'Ironroot Treefolk', 'Grizzly Bears', 'Forest x20']); const g = H.G('me');
  const t = H.put('me:Ironroot Treefolk'), b = H.put('me:Grizzly Bears'); const p0 = g.chars(t).power;
  H.put('me:Kirri, Talented Sprout');
  check('the Treefolk +2, the Bears not', g.chars(t).power === p0 + 2 && g.chars(b).power === 2, [p0, g.chars(t).power, g.chars(b).power]);
});

row('"for each opponent who didn\'t discard two nonland cards this way, you draw a card" draws once per such opponent: Garruk, Veiled Butcher\'s -3 with one opponent holding two Hill Giants and the other one Plains draws one (u mix481 g5)', () => {
  const H = table(['Garruk, Veiled Butcher', 'Plains x20'], ['Hill Giant x2', 'Plains x8'], ['Plains x8']); const g = H.G('me');
  for (const s of ['op', 'op2']) { const h = H.G(s); h.you.hand.slice().forEach(o => h.move(o, 'library')); }
  H.G('op').you.library.filter(o => o.def.name === 'Hill Giant').forEach(o => H.G('op').move(o, 'hand'));
  H.G('op2').move(H.G('op2').you.library.find(o => o.def.name === 'Plains'), 'hand');
  const gk = H.put('me:Garruk, Veiled Butcher'); const ix = gk.def.loyaltyAbilities.findIndex(r => /^.?3:/.test(String((r.a || r).text || '')) || /discards two cards/.test(String((r.a || r).text || '')));
  const h0 = g.you.hand.length; H.activate('me:Garruk, Veiled Butcher', ix, { loyalty: true });
  check('both opponents discarded', !H.G('op').you.hand.length && !H.G('op2').you.hand.length, [H.z('op', 'hand'), H.z('op2', 'hand')]);
  check('one card drawn', g.you.hand.length - h0 === 1, [g.you.hand.length - h0, H.log(/./, 10)]);
  check('no gap', !H.skips().length, H.skips());
});

row('an {X} activation whose target must have mana value X takes the X of a legal target, and none without one: Geth, Lord of the Vault takes the Grizzly Bears (X=2) or Hill Giant (X=4) from an opponent\'s graveyard with six Swamps, and is not activated with no such card; Linessa, Zephyr Mage\'s X is the Hill Giant\'s 4 (u mix498 g18)', () => {
  for (const gy of [['Grizzly Bears'], ['Hill Giant'], []]) {
    const { H, log } = turn(['Geth, Lord of the Vault', 'Swamp x20'], ['Plains x8', 'Grizzly Bears', 'Hill Giant'], (H, g) => { puts(H, 'me', 'Swamp', 6); H.put('me:Geth, Lord of the Vault');
      const o = H.G('op'); for (const n of gy) o.move(o.you.library.concat(o.you.hand, o.you.command).find(x => x.def.name === n), 'graveyard'); });
    const got = gy.length ? H.bf('me').some(x => x.replace('(T)', '') === gy[0]) : !did(log, /activate Geth/);
    check(gy.length ? 'Geth takes ' + gy[0] : 'Geth not activated with an empty graveyard', got, log.filter(s => /activate|targeting|return|mills/.test(s)));
  }
  const H = table(['Linessa, Zephyr Mage', 'Island x20'], ['Plains x8', 'Hill Giant']); const g = H.G('me');
  const L = H.put('me:Linessa, Zephyr Mage'); puts(H, 'me', 'Island', 8); const o = H.G('op'); o.move(o.you.library.concat(o.you.hand, o.you.command).find(x => x.def.name === 'Hill Giant'), 'battlefield');
  const rec = L.def.activated.find(r => /\{X\}/.test(String(r.a.cost && r.a.cost.mana || ''))); const info = rec && g.activatable(L, rec);
  check('Linessa: X is 4', !!info && info.x === 4, info && info.x);
  for (const giant of [true, false]) {   // (the spell the same: Entrancing Melody, "Gain control of target creature with mana value X")
    const H2 = table(['Entrancing Melody', 'Island x20'], ['Plains x8', 'Hill Giant']); const g2 = H2.G('me'); puts(H2, 'me', 'Island', 8);
    const o2 = H2.G('op'); if (giant) o2.move(o2.you.library.concat(o2.you.hand, o2.you.command).find(x => x.def.name === 'Hill Giant'), 'battlefield');
    const em = g2.you.library.concat(g2.you.hand, g2.you.command).find(x => x.def.name === 'Entrancing Melody'); g2.move(em, 'hand');
    g2._xCapAsk = true; const ci = g2.castable(em, 'hand'); g2._xCapAsk = false;   // (the AI's own cast: pilot.js ownCast)
    check(giant ? 'Entrancing Melody: X is the Hill Giant\'s 4' : 'Entrancing Melody: not castable with no creature', giant ? !!ci && ci.x === 4 : !ci, ci && ci.x);
  }
});

row('a token copy of a creature that died face down is the face-down 2/2\'s copy, never the card\'s; a copy of an instant card is no token: Nightmare Shepherd and a manifested Lightning Bolt that dies makes a 1/1 creature token, a manifested Grizzly Bears no Grizzly Bears token (u mix504 g6: Corrupted Conviction)', () => {
  for (const card of ['Lightning Bolt', 'Grizzly Bears']) {
    const H = table(['Nightmare Shepherd', card, 'Swamp x20']); const g = H.G('me');
    H.put('me:Nightmare Shepherd'); const c = H.find('me:' + card); if (c.zone !== 'library') g.move(c, 'library'); const fd = g.manifest(c); H.settle();
    check(card + ': manifested', !!fd && fd.zone === 'battlefield', fd && fd.zone);
    g.move(fd, 'graveyard'); H.settle();
    const toks = g.bf.filter(o => o.isToken);
    check(card + ': no token copy of the card', !toks.some(o => o.def.name === card), H.bf('me'));
    if (card === 'Lightning Bolt') check(card + ': one 1/1 token, a creature', toks.length === 1 && g.isCreature(toks[0]) && g.chars(toks[0]).power === 1 && g.chars(toks[0]).toughness === 1, toks.map(o => o.def.name + ' ' + [...(o.def.types || [])].join('/')));
  }
});

row('a count of the creatures a creature blocks, or of those blocking it, counts the other side\'s creatures: Guardian of the Gateless blocking a Hill Giant gets +1/+1 and lives; General Marhault Elsdragon blocked by two Hill Giants gets +6/+6 and lives (u mix497 g10)', () => {
  { const H = table(['Plains x8', 'Hill Giant'], ['Plains x8', 'Guardian of the Gateless']);
    H.put('me:Hill Giant'); H.put('op:Guardian of the Gateless');
    H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Guardian of the Gateless': 'me:Hill Giant' } } });
    check('Guardian of the Gateless lives, the Hill Giant dies', H.bf('op').includes('Guardian of the Gateless') && H.z('me', 'graveyard').includes('Hill Giant'), [H.bf('op'), H.z('me', 'graveyard')]); }
  { const H = table(['Plains x8', 'General Marhault Elsdragon'], ['Plains x8', 'Hill Giant x2']);
    H.put('me:General Marhault Elsdragon'); H.put('op:Hill Giant'); H.put('op:Hill Giant');
    H.turn('me', { attack: [['me:General Marhault Elsdragon', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:General Marhault Elsdragon', 'op:Hill Giant#2': 'me:General Marhault Elsdragon' } } });
    check('General Marhault Elsdragon lives, both Hill Giants die', H.bf('me').some(x => /^General Marhault/.test(x)) && H.z('op', 'graveyard').filter(x => x === 'Hill Giant').length === 2, [H.bf('me'), H.z('op', 'graveyard')]); }
});

row('a count of "<noun> on the battlefield" filed with no controller counts every player\'s: Pride of the Clouds +1/+1 for an opponent\'s Serra Angel too, Rimefeather Owl counts their snow lands, Ancestral Mask their Pacifism', () => {
  const H = table(['Plains x8', 'Pride of the Clouds', 'Rimefeather Owl', 'Snow-Covered Forest', 'Grizzly Bears', 'Ancestral Mask'], ['Plains x8', 'Serra Angel', 'Snow-Covered Forest x2', 'Pacifism']);
  H.put('me:Pride of the Clouds'); H.put('me:Rimefeather Owl'); H.put('me:Snow-Covered Forest'); const b = H.put('me:Grizzly Bears');
  const op = H.G('op'), sa = H.put('op:Serra Angel'); H.put('op:Snow-Covered Forest'); H.put('op:Snow-Covered Forest');
  const pc = H.find('op:Pacifism'); op.move(pc, 'battlefield', { attachTo: sa }); const mk2 = H.find('me:Ancestral Mask'); H.G('me').move(mk2, 'battlefield', { attachTo: b }); H.settle();
  check('Pride of the Clouds 3/3 (Rimefeather Owl, Serra Angel)', H.pt('me:Pride of the Clouds') === '3/3', H.pt('me:Pride of the Clouds'));
  check('Rimefeather Owl 4/4 (itself, three snow lands)', H.pt('me:Rimefeather Owl') === '4/4', H.pt('me:Rimefeather Owl'));
  check('Grizzly Bears 4/4 under Ancestral Mask (their Pacifism)', H.pt('me:Grizzly Bears') === '4/4', H.pt('me:Grizzly Bears'));
});

row('a count of "attacking / blocking <noun>" with nobody named counts any player\'s attackers: Keep Watch and Flurry of Wings, cast as an opponent attacks with two creatures', () => {
  const H = table(['Plains x8', 'Keep Watch', 'Flurry of Wings'], ['Plains x8', 'Serra Angel', 'Hill Giant']);
  const me = H.G('me'); for (const s of ['op:Serra Angel', 'op:Hill Giant']) H.put(s).attacking = true;
  H.put('me:Keep Watch', 'hand'); const h0 = me.you.hand.length; H.cast('me:Keep Watch', { keepTurn: true });
  check('Keep Watch draws 2', me.you.hand.length === h0 + 1, [h0, me.you.hand.length, H.skips()]);
  H.cast('me:Flurry of Wings', { keepTurn: true }); const toks = me.bf.filter(o => o.isToken && o.def.name === 'Bird Soldier');
  check('Flurry of Wings makes two Bird Soldiers', toks.length === 2, [H.bf('me'), H.skips()]);
});

// card lock (31 Dec, twin push: the deck games no longer showed these work; each played by name at a table)
row('Battered Golem: untapped when an artifact enters', () => {
  const H = table(['Battered Golem', 'Ornithopter', 'Island x20']);
  const b = H.put('me:Battered Golem'); b.tapped = true; H.put('me:Ornithopter');
  check('untapped by the Ornithopter entering', !b.tapped, H.log(/Golem|untap/, 4));
});
row('Tide of War: a block flips a coin; won, the blocker is sacrificed; lost, the blocked attacker', () => {
  const seen = new Set();
  for (let s = 0; s < 6 && seen.size < 2; s++) {
    const H = table(['Tide of War', 'Craw Wurm', 'Forest x20'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
    H.put('me:Tide of War'); const w = H.put('me:Craw Wurm'); w.sick = false; const gb = H.put('op:Grizzly Bears');
    for (let i = 0; i < s; i++) g.rng();
    H.turn('me', { attack: [['me:Craw Wurm', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Craw Wurm' } } });
    const log = H.log(/./, 99999), won = did(log, /coin flip: won/), lost = did(log, /coin flip: lost/);
    if (won) { seen.add('won'); check(`seed ${s} won: the Bears sacrificed, the Wurm kept`, gb.zone !== 'battlefield' && w.zone === 'battlefield', [gb.zone, w.zone]); }
    if (lost) { seen.add('lost'); check(`seed ${s} lost: the Wurm sacrificed`, w.zone !== 'battlefield', w.zone); }
    if (!won && !lost) check(`seed ${s}: the block flips a coin`, false, H.log(/Tide|flip|block/i, 6));
  }
  check('both outcomes seen', seen.size === 2, [...seen]);
});

// (v, mix520 g15) a mode returning "target creature card ... from your graveyard" (data who 'any', no controller) needs a card in OUR
// graveyard (read/reanimate.js from 'you'): an opponent's 2-drop there does not make it legal
row('Daily Bugle Reporters: "from your graveyard" mode legal only with a fitting card in our own graveyard', () => {
  for (const mine of [false, true]) {
    const H = table(['Daily Bugle Reporters', 'Grizzly Bears', 'Plains x20'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
    H.put('op:Grizzly Bears', 'graveyard'); if (mine) H.put('me:Grizzly Bears', 'graveyard');
    const d = H.put('me:Daily Bugle Reporters', 'hand'); const e = d.def.triggers[0].a.effects[0];
    check(mine ? 'legal with our own Grizzly Bears there' : 'not legal with only the opponent\'s', !!g.targetsAvailable(e.modes.options[1], d, { words: e.modes.options[1][0].text }) === mine, H.bf('me'));
  }
});

row('a target card moved out of exile is one in an exile: Sentinel of Lost Lore\'s Adventure modes legal only with such a card in the right exile (v, mix578 g17)', () => {
  for (const [where, m1, m2] of [[null, false, false], ['me', true, false], ['op', false, true]]) {
    const H = table(['Sentinel of Lost Lore', 'Bonecrusher Giant', 'Forest x20'], ['Bonecrusher Giant', 'Plains x8']); const g = H.G('me');
    if (where) H.put(where + ':Bonecrusher Giant', 'exile');
    const d = H.put('me:Sentinel of Lost Lore', 'hand'); const e = d.def.triggers[0].a.effects[0];
    const ok = i => !!g.targetsAvailable(e.modes.options[i], d, { words: e.modes.options[i][0].text });
    check(`return-to-hand mode with ${where || 'no'} Bonecrusher Giant in exile: ${m1}`, ok(0) === m1, g.you.exile.map(o => o.def.name));
    check(`bottom-of-library mode with ${where || 'no'} Bonecrusher Giant in exile: ${m2}`, ok(1) === m2, g.you.exile.map(o => o.def.name));
    check('exile-a-graveyard mode always legal', ok(2));
  }
});

row('a choice made as it resolves whose every option is on one target needs that target: Sigurd, Jarl of Ravensthorpe\'s boast only with a Saga of ours (v, mix587 g4)', () => {
  for (const saga of [false, true]) {
    const H = table(['Sigurd, Jarl of Ravensthorpe', 'Elspeth Conquers Death', 'Mountain x10']); const g = H.G('me');
    const s = H.put('me:Sigurd, Jarl of Ravensthorpe'); if (saga) H.put('me:Elspeth Conquers Death');
    const a = s.def.activated[0].a || s.def.activated[0];
    check(saga ? 'Elspeth Conquers Death out: startable' : 'no Saga: not startable', g.modesStartable(a.effects, s, a.text) === saga, H.bf('me'));
  }
});

row('an activated ability whose target card is moved out of exile needs one in an exile: Shelob, Dread Weaver\'s {X} return only with a creature exiled with it (v, mix578 g15)', () => {
  for (const ex of [false, true]) {
    const H = table(['Shelob, Dread Weaver', 'Gifted Aetherborn', 'Swamp x10']); const g = H.G('me');
    const s = H.put('me:Shelob, Dread Weaver'); for (let i = 0; i < 4; i++) H.put('me:Swamp');
    if (ex) { const c = H.put('me:Gifted Aetherborn', 'exile'); c.exiledWith = s; }
    const rec = s.def.activated.find(r => /\{X\}/.test((r.a || r).text || ''));
    check(ex ? 'Gifted Aetherborn exiled with it: activatable' : 'nothing in exile: not activatable', !!g.activatable(s, rec) === ex, g.you.exile.map(o => o.def.name));
  }
});

row('"becomes a copy of a second target" needs two different permanents that fit: Shuri, Wakandan Inventor activatable only with two artifacts of ours (v, mix621 g2)', () => {
  for (const two of [false, true]) {
    const H = table(['Shuri, Wakandan Inventor', 'Sol Ring', 'Mind Stone', 'Island x10']); const g = H.G('me');
    const s = H.put('me:Shuri, Wakandan Inventor'); for (let i = 0; i < 3; i++) H.put('me:Island'); H.put('me:Sol Ring'); if (two) H.put('me:Mind Stone');
    check(two ? 'Sol Ring and Mind Stone: activatable' : 'only Sol Ring: not activatable', !!g.activatable(s, s.def.activated[0]) === two, H.bf('me'));
  }
});

row('an {X} ability\'s "with mana value X" on a card in an opponent\'s zone reads the X being paid, not the X the source was cast with: Geth, Lord of the Vault (cast for X=0) takes the Hill Giant (X=4) from an opponent\'s graveyard (v, mix727 g19)', () => {
  const { H, log } = turn(['Geth, Lord of the Vault', 'Swamp x20'], ['Plains x8', 'Hill Giant'], (H, g) => { puts(H, 'me', 'Swamp', 6); const s = H.put('me:Geth, Lord of the Vault'); s.xPaid = 0;
    const o = H.G('op'); o.move(o.you.library.concat(o.you.hand, o.you.command).find(x => x.def.name === 'Hill Giant'), 'graveyard'); });
  check('Geth takes Hill Giant', H.bf('me').some(x => x.replace('(T)', '') === 'Hill Giant'), log.filter(s => /activate|targeting|return|mills/.test(s)));
});

row('a return of "all exiled cards with <kind> counters on them" takes every card in exile with that counter, and is not worth activating with none: Livio, Oathsworn Sentinel (v, mix731 g5)', () => {
  for (const ex of [false, true]) {
    const H = table(['Livio, Oathsworn Sentinel', 'Hill Giant', 'Plains x10']); const g = H.G('me');
    const L = H.put('me:Livio, Oathsworn Sentinel'); L.sick = false; for (let i = 0; i < 4; i++) H.put('me:Plains');
    { const c = H.put('me:Hill Giant'); g.move(c, 'exile'); if (ex) c.counters = { aegis: 1 }; }
    const a = L.def.activated[1].a, v = ER.estimate(g, a.effects, { src: L, rec: L.def.activated[1] });
    check(ex ? 'Hill Giant with an aegis counter in exile: worth something' : 'Hill Giant in exile with no counter: worth nothing', ex ? v > 0 : v <= 0, v);
    if (ex) { H.activate('me:Livio, Oathsworn Sentinel', 1); check('Hill Giant returned', H.bf('me').some(x => x.replace('(T)', '') === 'Hill Giant'), [H.bf('me'), H.z('me', 'exile')]); }
  }
});

row('a station ability the data gives as its reminder words only ("… Station only as a sorcery.") is station: U.S.S. Enterprise-D, Galaxy-Class stations with the sick Grizzly Bears, never with a 0-power Ornithopter (v, mix737 g8)', () => {
  const H = table(['U.S.S. Enterprise-D, Galaxy-Class', 'Grizzly Bears', 'Ornithopter', 'Mountain x10']); const g = H.G('me');
  const s = H.put('me:U.S.S. Enterprise-D, Galaxy-Class'); s.sick = false; const b = H.put('me:Grizzly Bears'); b.sick = true; const o = H.put('me:Ornithopter'); o.sick = true;
  const rec = s.def.activated.find(r => /charge counters equal to its power/.test((r.a || r).text || '')); g.phase = 'main1';
  const p = g.activatable(s, rec);
  check('first: taps Grizzly Bears', !!p && [].concat(p.tapOther || []).includes(b), p && [].concat(p.tapOther || []).map(x => x.def.name));
  b.tapped = true;
  check('with only the 0-power Ornithopter left: not activatable', !g.activatable(s, rec), (g.activatable(s, rec) || {}).tapOther);
});

console.log('"for each other creature on the battlefield that shares a creature type with it" counted by groups (Coat of Arms, a3688 g94)');
row('Coat of Arms', () => {
  const H = table(['Coat of Arms', 'Savannah Lions x2', 'Changeling Outcast', 'Ornithopter', 'Plains x20'], ['Savannah Lions', 'Plains x20']);
  H.put('me:Coat of Arms'); H.put('me:Savannah Lions'); H.put('me:Savannah Lions'); H.put('me:Changeling Outcast'); H.put('me:Ornithopter'); H.put('op:Savannah Lions');
  const pts = () => { const g = H.G('me'), o = H.G('op'), at = (h, n) => h.bf.filter(x => x.def.name === n).map(x => h.chars(x).power + '/' + h.chars(x).toughness);
    return { mine: at(g, 'Savannah Lions'), out: at(g, 'Changeling Outcast')[0], orn: at(g, 'Ornithopter')[0], op: at(o, 'Savannah Lions')[0] }; };
  const a = pts(), b = pts();   // (the second read comes from the kept answer)
  const ok = x => x.mine.join() === '5/4,5/4' && x.out === '5/5' && x.orn === '1/3' && x.op === '5/4';
  check('each Lion gets +1/+1 for the two other Lions and the changeling; the changeling for the three Lions and the Thopter; Ornithopter (a Thopter) for the changeling', ok(a) && ok(b), [a, b]);
  H.G('op').move(H.G('op').bf.find(x => x.def.name === 'Savannah Lions'), 'graveyard'); H.settle();
  const c = pts();
  check('the opponent\'s Lion dies: my Lions are 4/3, the changeling 4/4', c.mine.join() === '4/3,4/3' && c.out === '4/4' && c.orn === '1/3', c);
});

console.log('"You may sacrifice a Mountain rather than pay …", "where X is the number of Mountains you control" (a839 g34)');
row('Downhill Charge', () => {
  const { pitchCast } = require('../engine2/sim/pilot');
  for (const n of [1, 2]) {
    const H = table(['Downhill Charge', 'Hill Giant', 'Mountain x20']); const g = H.G('me');
    puts(H, 'me', 'Mountain', n); H.put('me:Hill Giant'); const dc = H.find('me:Downhill Charge'); g.move(dc, 'hand');
    const pc = pitchCast(g, dc);
    check(n === 1 ? 'the one Mountain is not sacrificed for +0/+0' : 'with two Mountains it may be paid by sacrificing one (+1/+0)', n === 1 ? !pc : !!pc, pc && pc.substPay && pc.substPay.map(p => p.objs.map(o => o.def.name)));
  }
});

row('a targeted card in exile with no exile before it is the target itself, not a blink\'s second half: Sentinel of Lost Lore\'s "Return target card you own in exile that has an Adventure to your hand" returns our exiled Bonecrusher Giant; Hill Giant (no Adventure) stays in exile (p, v\'s open item)', () => {
  const { g, log } = turn(['Sentinel of Lost Lore', 'Bonecrusher Giant', 'Hill Giant', 'Forest x10'], null, (H, g) => { puts(H, 'me', 'Forest', 5);
    for (const n of ['Bonecrusher Giant', 'Hill Giant']) g.move(g.you.library.find(o => o.def.name === n), 'exile');
    g.move(g.you.library.find(o => o.def.name === 'Sentinel of Lost Lore'), 'hand'); });
  check('Bonecrusher Giant in hand, Hill Giant still in exile', g.you.hand.some(o => o.def.name === 'Bonecrusher Giant') && g.you.exile.some(o => o.def.name === 'Hill Giant'), log.filter(s => /Sentinel|mode|targeting|returns|exile/.test(s)));
});

row('a "target player draws" aimed at ourselves counts what the draws cost us at our end step: Peer into the Abyss at 13 life beside our own Vislor Turlough ("… you lose life equal to the number of cards in your hand") goes to an opponent; with no Vislor it is still ours (q, mix807 g21: 39 cards drawn, dead at the end step)', () => {
  for (const vis of [true, false]) {
    const H = table(['Peer into the Abyss', 'Vislor Turlough', 'Island x40'], ['Plains x40'], ['Plains x40']); const g = H.G('me'); g.you.life = 13;
    g.you.command.slice().forEach(o => g.move(o, 'exile')); if (vis) { const co = g.pilot.chooseOptional; g.pilot.chooseOptional = () => false; H.put('me:Vislor Turlough'); g.pilot.chooseOptional = co; }   // (kept: not given away as it enters)
    const lib0 = g.you.library.length - 1, op = H.G('op'), olib0 = op.you.library.length;
    H.cast('me:Peer into the Abyss');
    const mine = g.you.library.length < lib0 - 5, theirs = op.you.library.length < olib0 - 1;
    check(vis ? 'Vislor out: an opponent draws, not us' : 'no Vislor: we draw', vis ? theirs && !mine : mine && !theirs, [lib0, g.you.library.length, olib0, op.you.library.length, g.you.life]);
  }
});

row('a harmless choice vote goes with the vote of a player whose "each opponent who voted for a choice you didn\'t vote for loses N life" trigger would kill us: at 2 life we vote evidence after the opponent\'s Tivit, Seller of Secrets voted evidence beside its Grudge Keeper (at 20 life, as before); (q, mix826 g20: voted bribery at 1 life, dead)', () => {
  for (const life of [2, 20]) {
    const H = table(['Island x10'], ['Tivit, Seller of Secrets', 'Grudge Keeper', 'Plains x8']); const g = H.G('me'), op = H.G('op'); g.you.life = life;
    op.you.command.slice().forEach(o => op.move(o, 'exile')); op.pilot.chooseVote = () => 'evidence'; op.pilot.chooseVoteExtra = () => false;
    H.put('op:Grudge Keeper'); H.put('op:Tivit, Seller of Secrets');
    const mine = H.log(/votes for/, 99).filter(s => /^\s*\[\d\]\s+me votes for/.test(s) || / me votes for/.test(s));
    check(life === 2 ? 'at 2 life: we vote evidence and live' : 'at 20 life: the vote as before (bribery)', life === 2 ? mine.length > 0 && mine.every(s => /evidence/.test(s)) && g.you.life === 2 : mine.some(s => /bribery/.test(s)), [mine, g.you.life]);
  }
});

row('a trigger on another player\'s attack deals its damage to the defending player, not the attacking one: Squall, Gunblade Duelist (number 3) as the opponent\'s Hill Giant attacks the other opponent: 3 damage to that opponent beside the Giant\'s 3, none to the attacker (mix736 g8, mix55 g26: the attacker took it, out)', () => {
  const H = table(['Squall, Gunblade Duelist'], ['Hill Giant'], []); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  const sq = H.put('me:Squall, Gunblade Duelist'); sq.chosenNumber = 3; const hg = H.put('op:Hill Giant'); hg.sick = false;
  const L = [g.you.life, op.you.life, op2.you.life];
  H.turn('op', { attack: [['op:Hill Giant', 'op2']] });
  check('the defending opponent takes 6, the attacker none', op2.you.life === L[2] - 6 && op.you.life === L[1] && g.you.life === L[0], [L, g.you.life, op.you.life, op2.you.life]);
});

row('a Treasure sacrificed for mana pays what an opponent\'s sacrifice trigger can deal us: at 1 life, Llanowar Elves with only a Treasure to pay, under the opponent\'s Mayhem Devil ("Whenever a player sacrifices a permanent, this creature deals 1 damage to any target"): not cast, alive; with no Devil, cast (mix825 g2, mix146 g32: Treasures sacrificed at low life into Mayhem Devil, out)', () => {
  const { tokenDef } = require('../engine2/sim/cards');
  for (const dev of [true, false]) {
    const r = turn(['Llanowar Elves', 'Hill Giant x10'], [dev ? 'Mayhem Devil' : 'Island', 'Plains x8'], (H, g) => { g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      H.put('me:Llanowar Elves', 'hand'); g.createToken(tokenDef({ name: 'Treasure', types: 'Artifact', predefined: true })); if (dev) H.put('op:Mayhem Devil'); H.G('op2').eliminated = true; g.you.life = 1; });
    check(dev ? 'Mayhem Devil: the Treasure kept, alive' : 'no Devil: Llanowar Elves cast with the Treasure', dev ? !did(r.log, /cast Llanowar Elves/) && r.g.you.life === 1 : did(r.log, /cast Llanowar Elves/), r.log.filter(x => /cast|sacrifice|trigger|out/.test(x)));
  }
});

row('a morph cost of mana alone, filed as an activated ability, is the face-up cost only: Ashcloud Phoenix ("Morph {4}{R}{R}") face up with seven Mountains is not activated; face down it is turned face up (q, mix842 g3: activated face up for nothing)', () => {
  for (const down of [false, true]) {
    const r = turn(['Ashcloud Phoenix', 'Mountain x30'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Mountain', 7); const p = H.put('me:Ashcloud Phoenix'); p.sick = false; p.enteredTurn = -5; if (down) g.putFaceDown(p, 'morph'); });
    const act = did(r.log, /activate Ashcloud Phoenix: Morph/), up = did(r.log, /turn Ashcloud Phoenix face up/);
    check(down ? 'face down: turned face up' : 'face up: the morph line not activated', down ? up && !act : !act, r.log.filter(x => /Phoenix|face/.test(x)).slice(0, 5));
  }
});

row('storm copies of a "target player loses N life" spell count the copies already aimed: Tendrils of Agony after three Ornithoppers with one opponent on 4 life and one on 10 sends two drains at each, none fizzles (r, mix853 g16: six copies at the opponent on 3 life, four fizzled)', () => {
  const H = table(['Tendrils of Agony', 'Ornithopter x5', 'Swamp x20']);
  puts(H, 'me', 'Swamp', 4); for (let i = 0; i < 3; i++) H.cast('me:Ornithopter');
  H.G('op').you.life = 4; H.G('op2').you.life = 10;
  H.cast('me:Tendrils of Agony');
  check('the 4-life opponent at 0, the other at 6, no fizzle', H.G('op').you.life <= 0 && H.G('op2').you.life === 6 && !H.log(/fizzles/, 40).length, [H.G('op').you.life, H.G('op2').you.life, H.log(/fizzles|targeting|copy/, 20)]);
});

// r (mix875 g20: Mausoleum Wanderer, "Sacrifice this creature: Counter target instant or sorcery spell unless its controller pays {X},
// where X is this creature's power", sacrificed as a 1/1 at a Blasphemous Act, whose controller paid {0}): the power of a source the
// cost sacrificed is its power as it last existed (608.2h)
row('a sacrificed source\'s "unless its controller pays {X}, where X is this creature\'s power" counts its last power: Mausoleum Wanderer (1/1) counters a Divination whose controller has no mana open; with one Island open, they pay {1}', () => {
  for (const open of [0, 1]) {
    const H = table(['Mausoleum Wanderer', 'Plains x8'], ['Divination', 'Island x10']);
    const w = H.put('me:Mausoleum Wanderer'); w.sick = false; w.enteredTurn = -5; puts(H, 'op', 'Island', open);
    const g = H.G('me'), op = H.G('op'), d = op.you.library.concat(op.you.hand).find(x => x.def.name === 'Divination'); op.move(d, 'hand');
    const n0 = H.log(/./, 9999).length; H.t.active = op; H.t.running = true; op.you.pool.push('U', 'U', 'C'); op.cast(d, op.castable(d, 'hand'), {}); op.you.pool.length = 0;
    const rec = w.def.activated[0]; g.activate(w, rec, g.activatable(w, rec)); H.t.running = false; H.t.run(); H.settle();
    const log = H.log(/./, 9999).slice(n0);
    check(open ? 'one Island open: pays {1}, Divination resolves' : 'none open: Divination countered', open ? log.some(s => /pays \{1\}/.test(s)) && H.G('op').you.graveyard.includes(d) && log.some(s => /draws 2|draws a card/.test(s)) : log.some(s => /Divination is countered/.test(s)), log.filter(s => /pays|counter|draws|Divination/.test(s)));
  }
});
row('Crush Underfoot ("Choose a Giant creature you control. It deals damage equal to its power to target creature."): the Giant deals it; with no Giant, nothing (p, mix809 g13: the spell read as the source, no damage)', () => {
  for (const giant of [true, false]) {
    const H = table(['Crush Underfoot', giant ? 'Hill Giant' : 'Craw Wurm', 'Mountain x10'], ['Grizzly Bears']); const g = H.G('me');
    H.put('me:' + (giant ? 'Hill Giant' : 'Craw Wurm')); const b = H.put('op:Grizzly Bears');
    H.cast('me:Crush Underfoot', { aim: b });
    check(giant ? 'Hill Giant deals 3: the Bears die' : 'no Giant: the Bears live', giant ? b.zone !== 'battlefield' && did(H.log(/./, 30), /Hill Giant deals 3 damage/) : b.zone === 'battlefield' && b.damage === 0, [b.zone, b.damage, H.log(/Crush|deals|damage/, 4)]);
  }
});

// s (mix800-882: Sheoldred // The True Scriptures' "{4}{B}: Exile Sheoldred, then return it to the battlefield transformed …
// Activate only as a sorcery and only if an opponent has eight or more cards in their graveyard" on the battlefield 10 games, never
// activated; Elesh Norn and Jin-Gitaxias the same): a restriction's "only if <condition>" (the data's branch condition) reads as "if"
row('an activation restriction\'s "only if an opponent has eight or more cards in their graveyard" is read: Sheoldred turns into The True Scriptures with nine there, is left with seven', () => {
  for (const n of [9, 7]) {
    const { log, g } = turn(['Sheoldred', 'Swamp x10'], ['Hill Giant', 'Plains x12'], (H, g) => { puts(H, 'me', 'Swamp', 6); const s = H.put('me:Sheoldred'); s.enteredTurn = -5; H.put('op:Hill Giant'); puts(H, 'op', 'Plains', 0); const op = H.G('op'); for (let i = 0; i < n; i++) op.move(op.you.library.find(x => x.def.name === 'Plains'), 'graveyard'); });
    const act = did(log, /^\[1\] activate Sheoldred/);
    check(n + ' cards in their graveyard: ' + (n >= 8 ? 'transformed' : 'left'), n >= 8 ? act && g.bf.some(o => o.def.name === 'The True Scriptures') : !act, log.filter(s => /Sheoldred|Scriptures|attack/.test(s)).slice(0, 4));
  }
  const H = table(['Sheoldred', 'Swamp x10'], ['Plains x12']); const op = H.G('op'); for (let i = 0; i < 8; i++) op.move(op.you.library.find(x => x.def.name === 'Plains'), 'graveyard');
  check('F.condition "only if an opponent has eight or more cards in their graveyard" with eight: true', F.condition(H.G('me'), { text: 'only if an opponent has eight or more cards in their graveyard' }, {}) === true);
});

// s (mix800-882: Maze of Ith on the battlefield 17 games, never activated; once activated it prevented nothing): the prevention's
// "that creature" (the data gives it no words of its own) is the creature the untap targeted, untapped or not
row('Maze of Ith ("Untap target attacking creature. Prevent all combat damage that would be dealt to and dealt by that creature this turn") aimed at an attacking Craw Wurm: its combat damage to us is prevented', () => {
  const H = table(['Maze of Ith', 'Plains x8'], ['Craw Wurm', 'Plains x8']); const g = H.G('me'), op = H.G('op');
  H.put('me:Maze of Ith'); const w = H.put('op:Craw Wurm'); w.enteredTurn = -5; H.G('op2').eliminated = true;
  H.resp.me = (gg, v) => { if (gg !== g || v.step !== 'blockers' || H._mz) return null; H._mz = true; const m = g.bf.find(o => o.def.name === 'Maze of Ith'); H.aim(g, w); g.pilot.chooseEnemyTargets = () => [w]; g.pilot.chooseCreatures = () => [w]; const rec = m.def.activated[0]; return { obj: m, rec, info: g.activatable(m, rec) }; };
  const L0 = g.you.life; H.turn('op', { attack: [['op:Craw Wurm', 'me']] });
  check('Craw Wurm deals no combat damage (life ' + L0 + ')', g.you.life === L0 && did(H.log(/./, 40), /activate Maze of Ith/), [g.you.life, H.log(/Maze|prevent|Wurm/, 8)]);
});

// s (mix800-894: Icon of Ancestry on the battlefield 10 games, never activated: the data gives its "You may reveal a creature card of
// the chosen type from among them and put it into your hand" no zones, so the pick was estimated as nothing): a pick read/reveal.js
// reads from among the cards a look at our library showed, into our hand, is worth a card
row('a look at the top of our library with a pick from among them into our hand is worth a card: Icon of Ancestry (chosen type Cat) finds a Savannah Lions', () => {
  const { log, g } = turn(['Icon of Ancestry', 'Savannah Lions x30', 'Plains x8'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Plains', 6); const ic = H.put('me:Icon of Ancestry'); ic.enteredTurn = -5; ic.chosenType = 'cat'; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
  const lions = g.you.library.filter(o => o.def.name === 'Savannah Lions').length;
  check('Icon of Ancestry activated; a Lions taken (28 left of 30 after the draw)', did(log, /^\[1\] activate Icon of Ancestry/) && lions === 28, [lions, log.filter(s => /Icon|Lions/.test(s)).slice(0, 5)]);
});

// x (push card lock 31 Dec: the deck games shifted when a sparring deck's Arbor Elf began untapping a Forest for one more mana, and
// three cards' lines no longer came up there): each played by name here
row('Combustible Gearhulk ("target opponent may have you draw three cards. If the player doesn\'t, you mill three cards, then this creature deals damage to that player equal to the total mana value of those cards"): let draw, three cards drawn; refused, three milled and their total mana value dealt', () => {
  for (const lets of [true, false]) {
    const H = table(['Combustible Gearhulk', 'Craw Wurm x6', 'Mountain x10'], ['Plains x12']); const g = H.G('me'), op = H.G('op');
    H.G('op2').eliminated = true; puts(H, 'me', 'Mountain', 6); op.pilot.letOppDraw = () => lets;
    const L = g.you.library; for (const w of L.filter(o => o.def.name === 'Craw Wurm')) { L.splice(L.indexOf(w), 1); L.unshift(w); }
    const hand0 = g.you.hand.length, gy0 = g.you.graveyard.length, life0 = op.you.life;
    H.cast('me:Combustible Gearhulk', { aim: op });
    const drawn = g.you.hand.length - hand0, milled = g.you.graveyard.length - gy0, dealt = life0 - op.you.life;
    check(lets ? 'let: three drawn, no damage' : 'refused: three Craw Wurms milled, 18 damage', lets ? drawn === 3 && dealt === 0 : milled === 3 && dealt === 18 && drawn === 0, [drawn, milled, dealt, H.log(/Gearhulk|draw|mill|damage|lets/, 6)]);
  }
});
row('Rift Elemental ("{1}{R}, Remove a time counter from a permanent you control or suspended card you own: This creature gets +2/+0 until end of turn"): with a suspended Sol Talisman (3 time counters) it gets +2/+0 and the Talisman has 2 left; with no time counter anywhere it cannot be activated', () => {
  for (const susp of [true, false]) {
    const H = table(['Rift Elemental', 'Sol Talisman', 'Mountain x10'], ['Plains x8']); const g = H.G('me');
    puts(H, 'me', 'Mountain', 2); const r = H.put('me:Rift Elemental'); r.enteredTurn = -5;
    let st = null; if (susp) { st = H.put('me:Sol Talisman', 'exile'); st.counters = Object.assign({}, st.counters, { time: 3 }); }
    const p0 = g.combatPower(r); g.phase = 'main1';
    const ok = H.activate('me:Rift Elemental', 0, { pool: ['R', 'C'] });
    const p1 = g.combatPower(r);
    check(susp ? 'activated: power ' + p0 + ' -> ' + (p0 + 2) + ', 2 time counters left' : 'no time counter: not activatable', susp ? ok === true && p1 === p0 + 2 && st.counters.time === 2 && g.suspendedNow(st) : ok == null && p1 === p0, [ok, p0, p1, st && st.counters, H.log(/Rift|time counter/, 4)]);
  }
});
row('Summon: Fenrir chapter III ("Draw a card if you control the creature with the greatest power or tied for the greatest power"): our Craw Wurm against their Hill Giant, a card; their Craw Wurm against our Grizzly Bears, none', () => {
  for (const mine of [true, false]) {
    const H = table(['Summon: Fenrir', 'Craw Wurm', 'Grizzly Bears', 'Forest x20'], ['Hill Giant', 'Craw Wurm', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Forest', 4); H.put(mine ? 'me:Craw Wurm' : 'me:Grizzly Bears'); H.put(mine ? 'op:Hill Giant' : 'op:Craw Wurm');
    const f = H.put('me:Summon: Fenrir'); f.counters = Object.assign({}, f.counters, { lore: 2 });
    const lib0 = g.you.library.length;
    H.turn('me', {});
    const drawn = lib0 - g.you.library.length;   // (the draw step's card, and chapter III's)
    check((mine ? 'greatest power ours: ' : 'greatest power theirs: ') + (mine ? 2 : 1) + ' cards drawn this turn, the Saga gone', drawn === (mine ? 2 : 1) && f.zone !== 'battlefield' && did(H.log(/./, 200), /Summon: Fenrir — chapter III/), [drawn, f.zone, H.log(/Fenrir|draw/, 6)]);
  }
});

// t (reading exile returns for the commander-blink lead: Otherworldly Journey and Long Road Home exiled a creature for good): "Exile
// target creature. At the beginning of the next end step, return that card to the battlefield under its owner's control with a +1/+1
// counter on it": the return's timing filed as its condition too was delayed again at the end step (Journey); the return with a
// rider after it was taken for a spell's trailing sentence and run then without its card (Long Road Home)
row('an exiled card returned at the next end step with a rider comes back with it: Otherworldly Journey and Long Road Home on our Wall of Omens', () => {
  for (const sp of ['Otherworldly Journey', 'Long Road Home']) {
    const H = table([sp, 'Wall of Omens', 'Plains x8', 'Island x20']); const g = H.G('me');
    g.you.command.slice().forEach(o => { g.move(o, 'exile'); o.isCommander = false; });
    const o = H.put('me:Wall of Omens');
    H.turn('me', { main1: () => H.cast('me:' + sp, { aim: o, keepTurn: true, pool: ['W', 'W', 'C', 'C'] }) });
    const w = g.bf.find(x => x.def.name === 'Wall of Omens');
    check(sp + ': back with a +1/+1 counter', !!w && !!w.counters && w.counters['+1/+1'] === 1, [o.zone, w && w.counters, H.log(/Wall|Journey|Road|return/, 8)]);
  }
});

// t (mix871-911: Charming Prince's "Exile another target creature you own. Return it to the battlefield under your control at the
// beginning of the next end step" sent its own commander to the command zone 9 times): read/exile.js backLater reads a return at the
// next end step under our control, or with its timing first ("At the beginning of the next end step, return that card …"), so the
// AI owner leaves the commander in exile to come back (903.9a)
row('a commander we blink until the next end step stays in exile and comes back: Charming Prince and Otherworldly Journey on our commander Wall of Omens', () => {
  for (const sp of ['Charming Prince', 'Otherworldly Journey']) {
    const H = table([sp, 'Wall of Omens', 'Plains x8', 'Island x20']); const g = H.G('me');
    g.you.command.slice().forEach(o => { g.move(o, 'exile'); o.isCommander = false; });
    const o = H.put('me:Wall of Omens'); o.isCommander = true; g.commander = o;
    const cm = g.pilot.chooseModes; g.pilot.chooseModes = function (gg, m) { if (gg === g && m && m.modes && m.modes.options && m.modes.options.length === 3) return [2]; return cm.apply(this, arguments); };
    H.turn('me', { main1: () => H.cast('me:' + sp, sp === 'Charming Prince' ? { keepTurn: true, pool: ['W', 'W'] } : { aim: o, keepTurn: true, pool: ['W', 'W'] }) });
    check(sp + ': the commander back on the battlefield, not in the command zone', o.zone === 'battlefield' && !g.you.command.includes(o), [o.zone, H.log(/Wall|Prince|Journey/, 8)]);
  }
});
// t (mix898 g15: Collective Resistance's "Target creature gains hexproof and indestructible until end of turn" at an opponent's
// Clackbridge Troll gave it hexproof only: the second step checked the target again and found it hexproof): the targets are checked
// once as the spell starts to resolve (608.2b); one legal then stays legal for the rest of that resolution
row('a target legal as the spell resolves stays legal for its later steps: Collective Resistance gives an opponent\'s Clackbridge Troll hexproof and indestructible', () => {
  const H = table(['Collective Resistance', 'Forest x8'], ['Clackbridge Troll', 'Swamp x8']); const g = H.G('me'), op = H.G('op');
  const tr = H.put('op:Clackbridge Troll');
  H.cast('me:Collective Resistance', { modes: [2], aim: tr, pool: ['G', 'C', 'C', 'C'] });
  check('hexproof and indestructible', op.hasKw(tr, 'hexproof') && op.hasKw(tr, 'indestructible'), [op.hasKw(tr, 'hexproof'), op.hasKw(tr, 'indestructible'), H.log(/Collective|gains|Troll/, 6)]);
});

// t (mix922 g21: Gonti, Night Minister's "Whenever a creature deals combat damage to one of your opponents, its controller looks at the
// top card of that opponent's library and exiles it face down": each hit exiled the top of Gonti's own library): read/exile.js reads
// "exiles it" after a look at another player's library as that card, from that player's library
row('"looks at the top card of that opponent\'s library and exiles it" exiles from that opponent\'s library: Gonti, Night Minister and a Grizzly Bears hit op', () => {
  const { H, g, log } = turn(['Gonti, Night Minister', 'Grizzly Bears', 'Island x20'], ['Plains x30'], (H, g) => {
    for (const x of g.table.games) x.you.hand.slice().forEach(o => x.move(o, 'library'));
    H.put('me:Gonti, Night Minister').enteredTurn = -5; const b = H.put('me:Grizzly Bears'); b.sick = false; b.enteredTurn = -5; });
  const hits = log.filter(s => /Gonti, Night Minister triggers \(deal_combat_damage\)/.test(s)).length, op = H.G('op');
  check('op\'s library down by the hits, ours by the draw only', hits > 0 && op.you.library.length === 60 - hits && g.you.library.length === 59, [hits, op.you.library.length, g.you.library.length]);
});

console.log('A filter bound to "that creature\'s power" reads the trigger\'s creature as it last existed, not the source (mix932 g14: Minn, Wily Illusionist put nothing from hand as its 3/3 Illusions died)');
row('a dies trigger that puts a permanent with mana value up to that creature\'s power: Minn, Wily Illusionist and a dying Jace\'s Projection', () => {
  for (const [name, ctr, want] of [['Sky Diamond', 0, 'battlefield'], ['Chromatic Lantern', 0, 'hand'], ['Chromatic Lantern', 1, 'battlefield']]) {
    const H = table(['Minn, Wily Illusionist', name, "Jace's Projection", 'Island x8'], ['Murder', 'Swamp x8']); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Minn, Wily Illusionist'); const jp = H.put("me:Jace's Projection"); if (ctr) jp.counters = { '+1/+1': ctr };
    const c = g.you.library.find(o => o.def.name === name); g.move(c, 'hand');
    H.cast('op:Murder', { aim: "me:Jace's Projection" });
    check(`${name} (MV ${c.def.mv}) after a ${2 + ctr}-power Illusion dies: ${want}`, c.zone === want && jp.zone === 'graveyard', [c.zone, jp.zone]);
  }
});

console.log('A return that another replaces with "return that card to the battlefield instead" moves the card the first one targeted (mix940 g2: Doctor Jane Foster returned nothing in each of four turns with life gained)');
row('Doctor Jane Foster enters with Voice of the Blessed in our graveyard: to our hand, or to the battlefield once we gained life this turn', () => {
  for (const [gain, want] of [[0, 'hand'], [2, 'battlefield']]) {
    const H = table(['Doctor Jane Foster', 'Voice of the Blessed', 'Plains x8']); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const v = g.you.library.find(o => o.def.name === 'Voice of the Blessed'); g.move(v, 'graveyard');
    if (gain) g.gainLife(gain);
    puts(H, 'me', 'Plains', 4); g.move(g.you.library.find(o => o.def.name === 'Doctor Jane Foster'), 'hand');
    H.cast('me:Doctor Jane Foster');
    check(`gained ${gain}: Voice of the Blessed to the ${want}`, v.zone === want || (want === 'battlefield' && g.bf.some(o => o.def.name === 'Voice of the Blessed')), v.zone);
  }
});

console.log('A card another player may cast from exile has one stand-in per player, never a stand-in of a stand-in, and once cast it ends in its owner\'s graveyard (mix948 g11: Ian Malcolm, Chaotician exiled a Dark Ritual cast 16,000 times)');
row('Ian Malcolm exiles op\'s Dark Ritual; op2 casts it, then nobody can again', () => {
  const H = table(['Ian Malcolm, Chaotician', 'Swamp x8'], ['Dark Ritual x60']); const g = H.G('me'), op = H.G('op'), o2 = H.G('op2');
  for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
  H.put('me:Ian Malcolm, Chaotician');
  { const L = op.you.library, rs = L.filter(o => o.def.name === 'Dark Ritual'); for (const r of rs.slice(0, 4)) { L.splice(L.indexOf(r), 1); L.unshift(r); } }
  op.draw(1); H.settle(); op.draw(1); H.settle();
  for (const h of g.table.games) h.syncExiledWith();
  const rit = h => h.you.exile.filter(o => o.def.name === 'Dark Ritual');
  check('one card in op\'s exile, one stand-in each for me and op2, none of a stand-in', rit(op).length === 1 && !rit(op)[0].stolen && rit(g).length === 1 && rit(o2).length === 1 && [...rit(g), ...rit(o2)].every(o => o.stolen && !o.stolen.card.stolen), [rit(op).length, rit(g).length, rit(o2).length]);
  g.table.active = o2; const x = rit(o2)[0]; for (const m of 'BBB') o2.you.pool.push(m);
  const info = x && o2.castable(x, 'exile'); if (info) { o2.cast(x, info); H.settle(); } o2.you.pool.length = 0;
  for (const h of g.table.games) h.syncExiledWith();
  check('cast once: in op\'s graveyard, no stand-in left', !!info && op.you.graveyard.filter(o => o.def.name === 'Dark Ritual').length === 1 && !g.table.games.some(h => rit(h).length), [op.you.graveyard.length, g.table.games.map(h => rit(h).length)]);
});

console.log('"Whenever this or another Goblin you control dies, exile the top card of your library. If it\'s a Goblin creature card, you may cast that card until the end of your next turn" (card lock: krenko-goblins never reached it)');
row('Rundvelt Hordemaster', () => {
  for (const top of ['Goblin Piker', 'Hill Giant']) {
    const H = table(['Rundvelt Hordemaster', 'Goblin Piker x2', 'Hill Giant', 'Mountain x20']); const g = H.G('me');
    puts(H, 'me', 'Mountain', 4); H.put('me:Rundvelt Hordemaster'); const gp = H.put('me:Goblin Piker');
    const t = g.you.library.find(o => o.def.name === top && o !== gp); g.you.library.splice(g.you.library.indexOf(t), 1); g.you.library.unshift(t);
    H.t.active = g; g.phase = 'main1';
    g.destroy(gp); H.settle();
    const x = g.you.exile.find(o => o.def.name === top), info = x && g.exilePlayable(x) && g.castable(x, 'exile');
    if (top === 'Goblin Piker') { check('a Goblin dies: the top card, Goblin Piker, is exiled and may be cast', !!x && !!info, [x && x.zone, H.log(/./, 6)]);
      if (info) { g.cast(x, info); H.settle(); } check('…and it resolves', H.bf('me').filter(n => n === 'Goblin Piker').length === 1, H.bf('me')); }
    else check('the top card is Hill Giant (no Goblin): exiled, not castable', !!x && !info, [x && x.zone, !!info]);
    check(top + ': no gap', !H.skips().length, H.skips());
  }
});

console.log('"create a token … Sacrifice / Exile that token at <time>": one delayed trigger, not one from the token\'s words and one from the step (mix975 g004, mix97 g023)');
row("Urabrask's Forge, Kari Zev", () => {
  const dl = log => log.filter(s => / triggers \(delayed\)$/.test(s)).length;
  const a = turn(["Urabrask's Forge", 'Mountain x20'], null, H => { H.put("me:Urabrask's Forge"); });
  check("Forge: one delayed trigger, the Horror sacrificed", dl(a.log) === 1 && did(a.log, /sacrifice Phyrexian Horror/) && !a.H.bf('me').includes('Phyrexian Horror'), a.log);
  const b = turn(['Kari Zev, Skyship Raider', 'Mountain x20'], null, H => { H.put('me:Kari Zev, Skyship Raider'); });
  check('Kari Zev: one delayed trigger, Ragavan exiled', did(b.log, /create Ragavan/) && dl(b.log) === 1 && did(b.log, /exile Ragavan/) && !b.H.bf('me').includes('Ragavan'), b.log);
});

console.log('A loop shortcut that takes every opponent to 0 life: state-based actions before anyone gets priority (704.3; mix980 g001)');
row('Sanguine Bond + Exquisite Blood off Lightning Bolt, op2 already out', () => {
  const H = table(['Sanguine Bond', 'Exquisite Blood', 'Lightning Bolt', 'Mountain'], ['Giant Growth', 'Forest x8'], ['Plains x8']);
  H.G('op2').you.life = 0; H.settle();
  H.put('me:Sanguine Bond'); H.put('me:Exquisite Blood'); H.put('me:Mountain'); H.put('op:Forest'); H.put('op:Giant Growth', 'hand');
  const h = H.G('op'), r0 = h.pilot.respond, bad = [];
  h.pilot.respond = function (g, ...a) { if (g.you.life <= 0 && !g.eliminated) bad.push(g.you.life); return r0 ? r0.apply(this, [g, ...a]) : null; };
  H.cast('me:Lightning Bolt', { aim: 'op' }); H.settle();
  check('op out, never asked for a response at 0 life', h.eliminated && !bad.length, [bad, H.life(), H.log(/loop:|responds|out/, 6)]);
});

console.log('"At the beginning of each player\'s upkeep, that player …" filed as each player: only the player whose upkeep it is (mix1034 g005: Havoc Festival halved every seat on one upkeep)');
row('Havoc Festival, Sulfuric Vortex on our side, the opponent\'s upkeep', () => {
  const H = table(['Havoc Festival', 'Sulfuric Vortex', 'Mountain x10'], ['Plains x10'], ['Plains x10']);
  H.put('me:Havoc Festival'); H.put('me:Sulfuric Vortex'); for (const s of ['me', 'op', 'op2']) H.G(s).you.life = 20;
  H.turn('op', {});
  const L = s => H.G(s).you.life;
  check('only op loses: half its life and the Vortex 2; me and op2 at 20', L('me') === 20 && L('op2') === 20 && L('op') < 20 && L('op') >= 8, H.life());
});
row('Howling Mine on our side, the opponent\'s draw step: only op draws the extra card', () => {
  const H = table(['Howling Mine', 'Mountain x10'], ['Plains x10'], ['Plains x10']);
  H.put('me:Howling Mine');
  const lib = s => H.G(s).you.library.length, b = { me: lib('me'), op: lib('op'), op2: lib('op2') };
  H.turn('op', {});
  check('op draws two, me and op2 none', b.op - lib('op') === 2 && b.me === lib('me') && b.op2 === lib('op2'), [b.me - lib('me'), b.op - lib('op'), b.op2 - lib('op2')]);
});

console.log('"Nonbasic lands don\'t untap during their controllers\' untap steps" holds only nonbasic lands (mix1044 g002: with Back to Basics out no permanent on the table untapped, every seat idle for 20 rounds)');
row('Back to Basics: our untap step', () => {
  const H = table(['Grizzly Bears', 'Mosswort Bridge', 'Forest x20'], ['Back to Basics', 'Island x8']);
  H.put('op:Back to Basics'); const b = H.put('me:Grizzly Bears'), f = H.put('me:Forest'), m = H.put('me:Mosswort Bridge');
  const held = H.G('me')._untapLocks();
  check('Grizzly Bears and Forest untap, Mosswort Bridge stays tapped', !held(b) && !held(f) && held(m), [held(b), held(f), held(m)]);
});

console.log('A sacrifice cost of "another nontoken creature" the data filed without "nontoken" takes only a nontoken creature (q2-2: Geralf, Visionary Stitcher fed its own Zombie token back in)');
row('Geralf, Visionary Stitcher with a Zombie token of its own and no other creature', () => {
  const H = table(['Geralf, Visionary Stitcher', 'Craw Wurm', 'Island x10']); const g = H.G('me');
  puts(H, 'me', 'Island', 4); const s = H.put('me:Geralf, Visionary Stitcher'); s.enteredTurn = -5; H.put('me:Craw Wurm').enteredTurn = -5;
  const rec = s.def.activated[0]; let first = null, second = null;
  H.turn('me', { main1: () => { first = g.activatable(s, rec); if (first) g.activate(s, rec, first, {}); s.tapped = false; second = g.activatable(s, rec); }, attack: [] });
  const toks = g.bf.filter(o => o.isToken && o.def.name === 'Zombie');
  check('the Craw Wurm pays for a 4/4 Zombie; then with only that token, no activation', !!first && toks.length === 1 && !second, [!!first, toks.length, !!second, H.log(/activate|sacrifice|create/, 6)]);
});

console.log('"Whenever a creature dies or a creature card is put into a graveyard from a library": both halves heard, and the library half priced by the pilot (mix1018 g014: Dreadhound)');
row('Dreadhound: a creature card milled from our library, a land milled, a creature dying', () => {
  const H = table(['Hill Giant x3', 'Forest x10'], ['Dreadhound', 'Swamp x8']); const g = H.G('me');
  const d = H.put('op:Dreadhound'); H.settle();
  const b1 = H.put('me:Hill Giant', 'library'); { const L = g.you.library; L.splice(L.indexOf(b1), 1); L.unshift(b1); const f = L.find(o => o.def.isLand); L.splice(L.indexOf(f), 1); L.splice(1, 0, f); }
  for (const s of ['me', 'op', 'op2']) H.G(s).you.life = 20;
  g.mill(2); H.settle();
  const L = s => H.G(s).you.life;
  check('a Hill Giant and a land milled: me and op2 lose 1 each, op none', L('me') === 19 && L('op2') === 19 && L('op') === 20, H.life());
  const hg = H.put('me:Hill Giant'); g.destroy ? g.destroy(hg) : g.move(hg, 'graveyard'); H.settle();
  check('a creature dying: me and op2 lose 1 more', L('me') === 18 && L('op2') === 18 && L('op') === 20, H.life());
});
row('Syr Konrad\'s "{1}{B}: Each player mills a card" under an opponent\'s Dreadhound: not activated at 2 life, activated at 20', () => {
  for (const [life, act] of [[2, false], [20, true]]) {
    const r = turn(['Syr Konrad, the Grim', 'Swamp x20'], ['Dreadhound', 'Swamp x8'], (H, g) => { puts(H, 'me', 'Swamp', 2); H.put('me:Syr Konrad, the Grim'); H.put('op:Dreadhound'); H.settle(); g.you.life = life; });
    check(`at ${life} life: ${act ? 'activated' : 'not activated'}, alive`, did(r.log, /activate Syr Konrad/) === act && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /Konrad|Dreadhound|mills|life/.test(x)).slice(0, 8)]);
  }
});
console.log('A draw of a vast number of cards from an empty library is one attempted draw, done at once (a424 game 81: Prismari, the Inspiration drew 34359738368 and the game ran for hours)');
row('a draw of 1e9 cards: the library drawn out, then one attempted draw, in well under a second', () => {
  const H = table(['Hill Giant x3', 'Island x5']); const g = H.G('me');
  const n0 = g.you.library.length, t0 = Date.now();
  g.draw(1e9); const ms = Date.now() - t0;
  check('library emptied into hand, the empty draw marked, fast', g.you.library.length === 0 && g.you.hand.length >= n0 && g.drewEmpty === true && ms < 1000, [g.you.library.length, g.you.hand.length, n0, g.drewEmpty, ms]);
});
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
