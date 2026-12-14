#!/usr/bin/env node
'use strict';
// T274: amounts T267's lock check found counted as nothing in play (pump / static pump / CDA), read by general wordings
// (engine2/sim/read/amount.js fam274 + moreRead, counted by engine2/sim/filter.js amount274), and played here at three seats
// (me, op, op2): the seat using the card counts the board the words name, not another seat's.
// Rows: scripts/fixtures/parts/t274-cards.json.
const { mk } = require('./sim-seat-harness');
const sim = require('../engine2/sim');
const L = require('./playtest-card-lock.js');
const cards = require('./fixtures/parts/t274-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const SEATS = ['me', 'op', 'op2'];
const defOf = name => sim.loadDeck({ name: 'T', commander: 'Hill Giant', cards: [Object.assign({}, cards.find(c => c.name === 'Hill Giant'), { qty: 1 }), Object.assign({}, cards.find(c => c.name === name), { qty: 1 })] }).unique.find(d => d.name === name);
const qGaps = name => L.useGaps(defOf(name)).filter(u => u.part === 'words:quantity');
const deckFor = (seat, mine, theirs) => { const d = {}; for (const s of SEATS) d[s] = s === seat ? mine : theirs; return d; };
const others = seat => SEATS.filter(s => s !== seat);
const noGap = (H, seat, re) => check(`${seat}: no amount gap`, !H.skips().some(x => (re || /amount|formula|not read/).test(x)), H.skips());
// cards from the library to a zone (hand / graveyard), n of them
const fill = (H, seat, zone, n) => { const g = H.G(seat); for (let i = 0; i < n; i++) { const o = g.you.library.find(x => !x.def.isCommander); if (o) g.move(o, zone); } };
// a full turn of `seat` with attackers / blockers; snapshot(H) is called in its second main phase (until-end-of-turn pumps still on)
// (before(): run in its first main phase, after the untap step)
const combat = (H, seat, attack, blocks, snap, before) => { let out = null; const bl = {}; for (const [b, a] of Object.entries(blocks || {})) { const s = b.split(':')[0]; (bl[s] = bl[s] || { blocks: {} }).blocks[b] = a; }
  H.turn(seat, { attack, main1: before || null, main2: () => { if (!out) out = snap(); } }, bl); return out; };
// an Aura put onto the battlefield attached to another seat's creature (the AI aims its own Auras at its own creatures)
const enchant = (H, aura, host) => { const au = H.put(aura); au.attachedTo = H.ref(host).o; for (const g of H.t.games) g.dirty(); H.settle(); check(`${aura} on ${host}`, au.zone === 'battlefield' && au.attachedTo === H.ref(host).o); };
const MANA = n => Array(n).fill('C');

const ROWS = [
  ['Disturbing Conversion: -X/-0, X the cards in the ENCHANTED creature\'s controller\'s graveyard', seat => {
    const H = mk(deckFor(seat, ['Disturbing Conversion', 'Hill Giant', 'Forest x20'], ['Hill Giant', 'Forest x20']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Hill Giant');
    const vic = others(seat)[0]; fill(H, seat, 'graveyard', 5);
    enchant(H, seat + ':Disturbing Conversion', vic + ':Hill Giant');
    const n = H.G(vic).you.graveyard.length, want = Math.max(0, 3 - n) + '/3';
    check(`${seat}: ${vic}'s Hill Giant is ${want} (${n} cards in ${vic}'s graveyard; ${seat} has ${H.G(seat).you.graveyard.length})`, H.pt(vic + ':Hill Giant') === want, H.pt(vic + ':Hill Giant'));
    check(`${seat}: ${seat}'s own Hill Giant stays 3/3`, H.pt(seat + ':Hill Giant') === '3/3', H.pt(seat + ':Hill Giant'));
    noGap(H, seat); }],
  ['Righteous Authority: +1/+1 for each card in the enchanted creature\'s controller\'s hand', seat => {
    const H = mk(deckFor(seat, ['Righteous Authority', 'Hill Giant', 'Forest x20'], ['Hill Giant', 'Forest x20']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Hill Giant');
    const vic = others(seat)[1]; fill(H, vic, 'hand', 4); fill(H, seat, 'hand', 1);
    enchant(H, seat + ':Righteous Authority', vic + ':Hill Giant');
    const n = H.G(vic).you.hand.length;
    check(`${seat}: ${vic}'s Hill Giant is ${3 + n}/${3 + n} (${n} cards in ${vic}'s hand)`, H.pt(vic + ':Hill Giant') === (3 + n) + '/' + (3 + n), H.pt(vic + ':Hill Giant'));
    noGap(H, seat); }],
  ['Enemy of Enlightenment: -1/-1 for each card in its controller\'s opponents\' hands', seat => {
    const H = mk(deckFor(seat, ['Enemy of Enlightenment', 'Forest x20'], ['Forest x20']), { ai: true, cards });
    H.put(seat + ':Enemy of Enlightenment'); fill(H, seat, 'hand', 3); const [a, b] = others(seat); fill(H, a, 'hand', 1); fill(H, b, 'hand', 2);
    const n = H.G(a).you.hand.length + H.G(b).you.hand.length;
    check(`${seat}: 5/5 with ${n} cards in the opponents' hands is ${5 - n}/${5 - n}`, H.pt(seat + ':Enemy of Enlightenment') === (5 - n) + '/' + (5 - n), H.pt(seat + ':Enemy of Enlightenment'));
    noGap(H, seat); }],
  ['Hedron Matrix: +X/+X, X the EQUIPPED creature\'s mana value', seat => {
    const H = mk(deckFor(seat, ['Hedron Matrix', 'Hill Giant'], ['Hill Giant']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Hill Giant'); H.put(seat + ':Hedron Matrix');
    check(`${seat}: equipped`, H.activate(seat + ':Hedron Matrix', 0, { aim: seat + ':Hill Giant', pool: MANA(4) }) === true);
    check(`${seat}: Hill Giant (mana value 4) is 7/7`, H.pt(seat + ':Hill Giant') === '7/7', H.pt(seat + ':Hill Giant'));
    for (const s of others(seat)) check(`${seat}: ${s}'s Hill Giant stays 3/3`, H.pt(s + ':Hill Giant') === '3/3', H.pt(s + ':Hill Giant'));
    noGap(H, seat); }],
  ['Luxior, Giada\'s Gift: +1/+1 for each counter on the EQUIPPED creature', seat => {
    const H = mk(deckFor(seat, ['Luxior, Giada\'s Gift', 'Hill Giant'], ['Hill Giant']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Hill Giant'); H.put(seat + ':Luxior, Giada\'s Gift');
    const r = H.ref(seat + ':Hill Giant'); r.g.addCounter(r.o, '+1/+1', 2);
    const k = H.ref(seat + ':Luxior, Giada\'s Gift').o.def.activated.findIndex(a => /^Equip \{3\}/.test(a.a ? a.a.text : a.text));
    check(`${seat}: equipped`, H.activate(seat + ':Luxior, Giada\'s Gift', k < 0 ? 0 : k, { aim: seat + ':Hill Giant', pool: MANA(3) }) === true);
    check(`${seat}: Hill Giant with two +1/+1 counters is 7/7`, H.pt(seat + ':Hill Giant') === '7/7', H.pt(seat + ':Hill Giant'));
    noGap(H, seat); }],
  ['Kinbinding: +X/+X, X the creatures that entered under ITS CONTROLLER\'s control this turn', seat => {
    const H = mk(deckFor(seat, ['Kinbinding', 'Hill Giant', 'Grizzly Bears'], ['Hill Giant', 'Grizzly Bears']), { ai: true, cards });
    H.put(seat + ':Kinbinding'); H.put(seat + ':Hill Giant'); H.put(seat + ':Grizzly Bears'); for (const s of others(seat)) H.put(s + ':Hill Giant');
    check(`${seat}: two creatures entered under ${seat}'s control: Hill Giant 5/5`, H.pt(seat + ':Hill Giant') === '5/5', H.pt(seat + ':Hill Giant'));
    for (const s of others(seat)) check(`${seat}: ${s}'s Hill Giant stays 3/3`, H.pt(s + ':Hill Giant') === '3/3', H.pt(s + ':Hill Giant'));
    noGap(H, seat); }],
  ['Master\'s Councillors: +2/+0 for each graveyard with seven or more cards', seat => {
    const H = mk(deckFor(seat, ['Master\'s Councillors', 'Forest x20'], ['Forest x20']), { ai: true, cards });
    H.put(seat + ':Master\'s Councillors'); fill(H, seat, 'graveyard', 6); fill(H, others(seat)[0], 'graveyard', 7); fill(H, others(seat)[1], 'graveyard', 8);
    check(`${seat}: two graveyards of 7+ (its own has 6): 5/3`, H.pt(seat + ':Master\'s Councillors') === '5/3', H.pt(seat + ':Master\'s Councillors'));
    noGap(H, seat); }],
  ['Sword of the Squeak: +1/+1 for each creature ITS CONTROLLER controls with base power or toughness 1', seat => {
    const H = mk(deckFor(seat, ['Sword of the Squeak', 'Hill Giant', 'Savannah Lions', 'Memnite', 'Grizzly Bears'], ['Memnite', 'Savannah Lions']), { ai: true, cards });
    for (const n of ['Hill Giant', 'Savannah Lions', 'Memnite', 'Grizzly Bears', 'Sword of the Squeak']) H.put(seat + ':' + n); for (const s of others(seat)) { H.put(s + ':Memnite'); H.put(s + ':Savannah Lions'); }
    H.ref(seat + ':Sword of the Squeak').o.attachedTo = H.ref(seat + ':Hill Giant').o; for (const g of H.t.games) g.dirty(); H.settle();
    check(`${seat}: Savannah Lions (2/1) and Memnite (1/1) count, Grizzly Bears not: Hill Giant 5/5`, H.pt(seat + ':Hill Giant') === '5/5', H.pt(seat + ':Hill Giant'));
    noGap(H, seat); }],
  ['Coat of Arms: +1/+1 for each other creature on the battlefield sharing a creature type with it', seat => {
    const H = mk(deckFor(seat, ['Coat of Arms', 'Llanowar Elves', 'Hill Giant'], ['Llanowar Elves', 'Grizzly Bears']), { ai: true, cards });
    H.put(seat + ':Coat of Arms'); H.put(seat + ':Llanowar Elves'); H.put(seat + ':Hill Giant'); for (const s of others(seat)) { H.put(s + ':Llanowar Elves'); H.put(s + ':Grizzly Bears'); }
    for (const s of SEATS) check(`${seat}: ${s}'s Llanowar Elves (two other Elves on the battlefield) is 3/3`, H.pt(s + ':Llanowar Elves') === '3/3', H.pt(s + ':Llanowar Elves'));
    check(`${seat}: the Hill Giant (no other Giant) stays 3/3`, H.pt(seat + ':Hill Giant') === '3/3', H.pt(seat + ':Hill Giant'));
    check(`${seat}: a Grizzly Bears (one other Bear) is 3/3`, H.pt(others(seat)[0] + ':Grizzly Bears') === '3/3', H.pt(others(seat)[0] + ':Grizzly Bears'));
    noGap(H, seat); }],
  ['Vishgraz, the Doomhive: +1/+1 for each poison counter its controller\'s opponents have', seat => {
    const H = mk(deckFor(seat, ['Vishgraz, the Doomhive'], []), { ai: true, cards });
    H.put(seat + ':Vishgraz, the Doomhive'); H.G(seat).you.poison = 4; H.G(others(seat)[0]).you.poison = 2; H.G(others(seat)[1]).you.poison = 1; for (const g of H.t.games) g.dirty();
    check(`${seat}: three poison counters among the opponents (its own four not counted): 6/6`, H.pt(seat + ':Vishgraz, the Doomhive') === '6/6', H.pt(seat + ':Vishgraz, the Doomhive'));
    noGap(H, seat); }],
  ['Maraxus of Keld: */* = the untapped artifacts, creatures and lands its controller controls', seat => {
    const H = mk(deckFor(seat, ['Maraxus of Keld', 'Sol Ring', 'Forest x2'], ['Sol Ring', 'Forest']), { ai: true, cards });
    H.put(seat + ':Maraxus of Keld'); H.put(seat + ':Sol Ring'); H.put(seat + ':Forest'); H.put(seat + ':Forest'); for (const s of others(seat)) { H.put(s + ':Sol Ring'); H.put(s + ':Forest'); }
    H.ref(seat + ':Forest').o.tapped = true; for (const g of H.t.games) g.dirty();
    check(`${seat}: Maraxus + Sol Ring + one untapped Forest: 3/3`, H.pt(seat + ':Maraxus of Keld') === '3/3', H.pt(seat + ':Maraxus of Keld'));
    noGap(H, seat); }],
  ['Anya, Merciless Angel: +3/+3 for each opponent below half their starting life', seat => {
    const H = mk(deckFor(seat, ['Anya, Merciless Angel'], []), { ai: true, cards });
    H.put(seat + ':Anya, Merciless Angel'); H.G(seat).you.life = 5; H.G(others(seat)[0]).you.life = 19; H.G(others(seat)[1]).you.life = 20; for (const g of H.t.games) g.dirty();
    check(`${seat}: one opponent at 19 (the other at 20, itself at 5): 7/7`, H.pt(seat + ':Anya, Merciless Angel') === '7/7', H.pt(seat + ':Anya, Merciless Angel'));
    noGap(H, seat); }],
  ['Rampant Frogantua: +10/+10 for each player who has lost the game', seat => {
    const H = mk(deckFor(seat, ['Rampant Frogantua'], []), { ai: true, cards });
    H.put(seat + ':Rampant Frogantua');
    check(`${seat}: nobody lost: 3/3`, H.pt(seat + ':Rampant Frogantua') === '3/3', H.pt(seat + ':Rampant Frogantua'));
    H.t.eliminate(H.G(others(seat)[0]), 'test'); for (const g of H.t.games) g.dirty();
    check(`${seat}: one player lost: 13/13`, H.pt(seat + ':Rampant Frogantua') === '13/13', H.pt(seat + ':Rampant Frogantua'));
    noGap(H, seat); }],
  ['Vanguard of the Restless: Spirits its controller controls get +1/+1 for each time it cast its commander from the command zone', seat => {
    const H = mk(deckFor(seat, ['Vanguard of the Restless'], ['Vanguard of the Restless']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Vanguard of the Restless');
    H.G(seat).you.commanderCasts = 2; H.G(others(seat)[0]).you.commanderCasts = 5; for (const g of H.t.games) g.dirty();
    check(`${seat}: two casts: 4/4`, H.pt(seat + ':Vanguard of the Restless') === '4/4', H.pt(seat + ':Vanguard of the Restless'));
    check(`${seat}: ${others(seat)[1]}'s (no casts) stays 2/2`, H.pt(others(seat)[1] + ':Vanguard of the Restless') === '2/2', H.pt(others(seat)[1] + ':Vanguard of the Restless'));
    noGap(H, seat); }],
  ['Mutagen Connoisseur: +1/+0 for each transformed permanent its controller controls', seat => {
    const H = mk(deckFor(seat, ['Mutagen Connoisseur', 'Delver of Secrets'], ['Delver of Secrets']), { ai: true, cards });
    H.put(seat + ':Mutagen Connoisseur'); for (const s of SEATS) H.put(s + ':Delver of Secrets');
    check(`${seat}: none transformed: 0/5`, H.pt(seat + ':Mutagen Connoisseur') === '0/5', H.pt(seat + ':Mutagen Connoisseur'));
    for (const s of SEATS) { const r = H.ref(s + ':Delver of Secrets'); r.g.transform(r.o); } H.settle();
    check(`${seat}: its Delver transformed (the others' not counted): 1/5`, H.pt(seat + ':Mutagen Connoisseur') === '1/5', [H.pt(seat + ':Mutagen Connoisseur'), H.bf(seat)]);
    noGap(H, seat); }],
  ['Captain Jonathan Archer: +X/+X, X the creature types among non-Borg creatures its controller controls', seat => {
    const H = mk(deckFor(seat, ['Captain Jonathan Archer', 'Llanowar Elves', 'Hill Giant'], ['Llanowar Elves', 'Grizzly Bears']), { ai: true, cards });
    for (const n of ['Captain Jonathan Archer', 'Llanowar Elves', 'Hill Giant']) H.put(seat + ':' + n); for (const s of others(seat)) { H.put(s + ':Grizzly Bears'); }
    const n0 = H.G(seat).bf.filter(o => o.def.name === 'Porthos').length;
    check(`${seat}: activated`, H.activate(seat + ':Captain Jonathan Archer', 0, { aim: seat + ':Hill Giant', pool: ['G'] }) === true);
    const want = 5 + (n0 ? 1 : 0);   // Human Officer, Elf Druid, Giant (+ Porthos the Dog)
    check(`${seat}: Hill Giant gets +${want}/+${want} (the opponents' Bears not counted)`, H.pt(seat + ':Hill Giant') === (3 + want) + '/' + (3 + want), [H.pt(seat + ':Hill Giant'), n0]);
    noGap(H, seat); }],
  ['Bronze Cudgels: +X/+0, X the times this ability has resolved this turn', seat => {
    const H = mk(deckFor(seat, ['Bronze Cudgels', 'Hill Giant'], ['Hill Giant']), { ai: true, cards });
    H.put(seat + ':Hill Giant'); H.put(seat + ':Bronze Cudgels'); H.ref(seat + ':Bronze Cudgels').o.attachedTo = H.ref(seat + ':Hill Giant').o; for (const g of H.t.games) g.dirty();
    check(`${seat}: activated once`, H.activate(seat + ':Bronze Cudgels', 0, { pool: MANA(2) }) === true);
    check(`${seat}: first resolution +1/+0: 4/3`, H.pt(seat + ':Hill Giant') === '4/3', H.pt(seat + ':Hill Giant'));
    check(`${seat}: activated twice`, H.activate(seat + ':Bronze Cudgels', 0, { pool: MANA(2) }) === true);
    check(`${seat}: second resolution +2/+0 more: 6/3`, H.pt(seat + ':Hill Giant') === '6/3', H.pt(seat + ':Hill Giant'));
    noGap(H, seat); }],
  ['Blademane Baku: +2/+0 for each ki counter removed to pay', seat => {
    const H = mk(deckFor(seat, ['Blademane Baku'], ['Blademane Baku']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Blademane Baku'); const r = H.ref(seat + ':Blademane Baku'); r.g.addCounter(r.o, 'ki', 3);
    check(`${seat}: activated with X = 2`, H.activate(seat + ':Blademane Baku', 0, { pool: MANA(1), x: 2 }) === true);
    const gone = 3 - H.ctr(seat + ':Blademane Baku', 'ki');
    check(`${seat}: ${gone} removed: +${2 * gone}/+0`, gone > 0 && H.pt(seat + ':Blademane Baku') === (1 + 2 * gone) + '/1', [H.pt(seat + ':Blademane Baku'), gone]);
    noGap(H, seat); }],
  ['Keldon Battlewagon: +X/+0, X the power of the creature tapped to pay', seat => {
    const H = mk(deckFor(seat, ['Keldon Battlewagon', 'Hill Giant'], ['Hill Giant']), { ai: true, cards });
    H.put(seat + ':Keldon Battlewagon'); H.put(seat + ':Hill Giant'); for (const s of others(seat)) H.put(s + ':Hill Giant');
    check(`${seat}: activated`, H.activate(seat + ':Keldon Battlewagon', 0) === true);
    check(`${seat}: Hill Giant tapped, Battlewagon 3/3`, H.ref(seat + ':Hill Giant').o.tapped && H.pt(seat + ':Keldon Battlewagon') === '3/3', H.pt(seat + ':Keldon Battlewagon'));
    noGap(H, seat); }],
  ['Mindshrieker: +X/+X, X the milled card\'s mana value', seat => {
    const H = mk(deckFor(seat, ['Mindshrieker'], ['Hill Giant', 'Forest x5']), { ai: true, cards });
    H.put(seat + ':Mindshrieker'); const vic = others(seat)[0], gv = H.G(vic), hg = H.find(vic + ':Hill Giant', ['library']);
    gv.you.library.splice(gv.you.library.indexOf(hg), 1); gv.you.library.unshift(hg); gv.you.library.push(hg); gv.you.library.pop();
    check(`${seat}: activated at ${vic}`, H.activate(seat + ':Mindshrieker', 0, { aim: 'player:' + vic, pool: MANA(2) }) === true);
    const top = gv.you.graveyard[gv.you.graveyard.length - 1], mv = top ? top.def.mv || 0 : -1;
    check(`${seat}: ${vic} milled ${top && top.def.name} (mana value ${mv}): ${1 + mv}/${1 + mv}`, mv >= 0 && H.pt(seat + ':Mindshrieker') === (1 + mv) + '/' + (1 + mv), [H.pt(seat + ':Mindshrieker'), H.z(vic, 'graveyard')]);
    noGap(H, seat); }],
  ['Haldir, Lórien Lieutenant: other Elves its controller controls get +1/+1 for each +1/+1 counter on Haldir', seat => {
    const H = mk(deckFor(seat, ['Haldir, Lórien Lieutenant', 'Llanowar Elves'], ['Llanowar Elves']), { ai: true, cards });
    { const g = H.G(seat), ob = H.find(seat + ':Haldir, Lórien Lieutenant'); g.move(ob, 'battlefield'); g.addCounter(ob, '+1/+1', 3); ob.sick = false; H.settle(); }
    const r = H.ref(seat + ':Haldir, Lórien Lieutenant'); for (const s of SEATS) H.put(s + ':Llanowar Elves');
    const k = r.o ? r.o.counters['+1/+1'] : 0;
    check(`${seat}: activated`, H.activate(seat + ':Haldir, Lórien Lieutenant', 0, { pool: ['G'].concat(MANA(5)) }) === true);
    check(`${seat}: its Llanowar Elves gets +${k}/+${k}`, k > 0 && H.pt(seat + ':Llanowar Elves') === (1 + k) + '/' + (1 + k), [H.pt(seat + ':Llanowar Elves'), k]);
    for (const s of others(seat)) check(`${seat}: ${s}'s Llanowar Elves stays 1/1`, H.pt(s + ':Llanowar Elves') === '1/1', H.pt(s + ':Llanowar Elves'));
    noGap(H, seat); }],
  ['Flunk: -X/-X, X = 7 minus the cards in the TARGET creature\'s controller\'s hand', seat => {
    const H = mk(deckFor(seat, ['Flunk', 'Forest x20'], ['Hill Giant', 'Forest x20']), { ai: true, cards });
    const vic = others(seat)[0]; H.put(vic + ':Hill Giant'); fill(H, vic, 'hand', 5); fill(H, seat, 'hand', 1);
    check(`${seat}: cast at ${vic}'s Hill Giant`, !!H.cast(seat + ':Flunk', { aim: vic + ':Hill Giant' }));
    check(`${seat}: ${vic} holds 5 cards: -2/-2, Hill Giant 1/1`, H.pt(vic + ':Hill Giant') === '1/1', H.pt(vic + ':Hill Giant'));
    noGap(H, seat); }],
  ['Embiggen: +1/+1 for each supertype, card type and subtype the target has', seat => {
    const H = mk(deckFor(seat, ['Embiggen', 'Llanowar Elves'], ['Llanowar Elves']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Llanowar Elves');
    check(`${seat}: cast at its Llanowar Elves`, !!H.cast(seat + ':Embiggen', { aim: seat + ':Llanowar Elves' }));
    check(`${seat}: Creature — Elf Druid: +3/+3, 4/4`, H.pt(seat + ':Llanowar Elves') === '4/4', H.pt(seat + ':Llanowar Elves'));
    noGap(H, seat); }],
  ['Strata Scythe: +1/+1 for each land on the battlefield with the same name as the exiled card', seat => {
    const H = mk(deckFor(seat, ['Strata Scythe', 'Hill Giant', 'Island x3'], ['Island x2', 'Forest x2']), { ai: true, cards });
    H.put(seat + ':Hill Giant'); H.put(seat + ':Island'); for (const s of others(seat)) { H.put(s + ':Island'); H.put(s + ':Forest'); }
    H.put(seat + ':Strata Scythe'); const sc = H.ref(seat + ':Strata Scythe').o; sc.attachedTo = H.ref(seat + ':Hill Giant').o; for (const g of H.t.games) g.dirty(); H.settle();
    const ex = H.t.games.flatMap(g => g.you.exile).find(o => o.exiledWith === sc), nm = ex && ex.def.name;
    const n = nm ? H.t.games.reduce((k, g) => k + g.bf.filter(o => o.def.name === nm).length, 0) : 0;
    check(`${seat}: exiled a land (${nm})`, !!ex && ex.def.isLand);
    check(`${seat}: ${n} ${nm} on the battlefield: Hill Giant ${3 + n}/${3 + n}`, H.pt(seat + ':Hill Giant') === (3 + n) + '/' + (3 + n), H.pt(seat + ':Hill Giant'));
    noGap(H, seat); }],
  ['Johtull Wurm: -2/-1 for each creature blocking it beyond the first', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Johtull Wurm'], ['Memnite x3']), { ai: true, cards });
    H.put(seat + ':Johtull Wurm'); for (let i = 0; i < 3; i++) H.put(v + ':Memnite');
    const got = combat(H, seat, [[seat + ':Johtull Wurm', v]], { [v + ':Memnite']: seat + ':Johtull Wurm', [v + ':Memnite#2']: seat + ':Johtull Wurm', [v + ':Memnite#3']: seat + ':Johtull Wurm' }, () => H.pt(seat + ':Johtull Wurm'));
    check(`${seat}: blocked by three Memnites: -4/-2, 2/4 after combat`, got === '2/4', [got, H.log(/Johtull|block/, 6)]);
    noGap(H, seat); }],
  ['Jungle Wurm: -1/-1 for each creature blocking it beyond the first', seat => {
    const v = others(seat)[1], H = mk(deckFor(seat, ['Jungle Wurm'], ['Memnite x2']), { ai: true, cards });
    H.put(seat + ':Jungle Wurm'); for (let i = 0; i < 2; i++) H.put(v + ':Memnite');
    const got = combat(H, seat, [[seat + ':Jungle Wurm', v]], { [v + ':Memnite']: seat + ':Jungle Wurm', [v + ':Memnite#2']: seat + ':Jungle Wurm' }, () => H.pt(seat + ':Jungle Wurm'));
    check(`${seat}: blocked by two Memnites: -1/-1, 4/4`, got === '4/4', [got, H.log(/Jungle|block/, 6)]);
    noGap(H, seat); }],
  ['Márton Stromgald: other attacking creatures get +1/+1 for each attacking creature other than Márton', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Márton Stromgald', 'Savannah Lions x2'], []), { ai: true, cards });
    H.put(seat + ':Márton Stromgald'); H.put(seat + ':Savannah Lions'); H.put(seat + ':Savannah Lions');
    const got = combat(H, seat, [[seat + ':Márton Stromgald', v], [seat + ':Savannah Lions', v], [seat + ':Savannah Lions#2', others(seat)[1]]], {}, () => [H.pt(seat + ':Savannah Lions'), H.pt(seat + ':Savannah Lions#2'), H.pt(seat + ':Márton Stromgald')].join(' '));
    check(`${seat}: two other attackers: each Lions +2/+2, Márton itself not`, got === '4/3 4/3 1/1', got);
    noGap(H, seat); }],
  ['Skyhunter Strike Force: melee, +1/+1 for each opponent attacked this combat', seat => {
    const [a, b] = others(seat), H = mk(deckFor(seat, ['Skyhunter Strike Force', 'Grizzly Bears'], []), { ai: true, cards });
    H.put(seat + ':Skyhunter Strike Force'); H.put(seat + ':Grizzly Bears');
    const got = combat(H, seat, [[seat + ':Skyhunter Strike Force', a], [seat + ':Grizzly Bears', b]], {}, () => H.pt(seat + ':Skyhunter Strike Force'));
    check(`${seat}: attacked two opponents: 4/4`, got === '4/4', got);
    noGap(H, seat); }],
  ['Impetuous Protege: +X/+0, X the greatest power among tapped creatures its controller\'s opponents control', seat => {
    const [a, b] = others(seat), H = mk(deckFor(seat, ['Impetuous Protege', 'Shivan Dragon'], ['Hill Giant', 'Grizzly Bears', 'Shivan Dragon']), { ai: true, cards });
    H.put(seat + ':Impetuous Protege'); H.put(seat + ':Shivan Dragon'); H.put(a + ':Hill Giant'); H.put(b + ':Grizzly Bears'); H.put(b + ':Shivan Dragon');
    const got = combat(H, seat, [[seat + ':Impetuous Protege', a]], {}, () => { return H.pt(seat + ':Impetuous Protege'); });
    void got;
    const H2 = mk(deckFor(seat, ['Impetuous Protege', 'Shivan Dragon'], ['Hill Giant', 'Grizzly Bears', 'Shivan Dragon']), { ai: true, cards });
    H2.put(seat + ':Impetuous Protege'); H2.put(seat + ':Shivan Dragon'); H2.put(a + ':Hill Giant'); H2.put(b + ':Grizzly Bears'); H2.put(b + ':Shivan Dragon');
    const tap = () => { H2.ref(a + ':Hill Giant').o.tapped = true; H2.ref(b + ':Grizzly Bears').o.tapped = true; H2.ref(seat + ':Shivan Dragon').o.tapped = true; for (const g of H2.t.games) g.dirty(); };
    const g2 = combat(H2, seat, [[seat + ':Impetuous Protege', a]], {}, () => H2.pt(seat + ':Impetuous Protege'), tap);
    check(`${seat}: opponents' tapped Hill Giant (3) and Bears (2), its own tapped Shivan and their untapped Shivan not counted: 3/4`, g2 === '3/4', g2);
    noGap(H2, seat); }],
  ['Freelance Muscle: +X/+X, X the greatest power and/or toughness among other creatures its controller controls', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Freelance Muscle', 'Hill Giant', 'Memnite'], ['Shivan Dragon']), { ai: true, cards });
    H.put(seat + ':Freelance Muscle'); H.put(seat + ':Hill Giant'); H.put(seat + ':Memnite'); H.put(v + ':Shivan Dragon');
    const r = H.ref(seat + ':Memnite'); r.g.addCounter(r.o, '+1/+1', 3);   // Memnite 4/4: the greatest
    const got = combat(H, seat, [[seat + ':Freelance Muscle', others(seat)[1]]], {}, () => H.pt(seat + ':Freelance Muscle'));
    check(`${seat}: its Memnite 4/4 the greatest (the opponent's Shivan Dragon not counted): 8/8`, got === '8/8', got);
    noGap(H, seat); }],
  ['Bishop of Binding: target Vampire gets +X/+X, X the power of the card it exiled', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Bishop of Binding'], ['Hill Giant']), { ai: true, cards });
    H.put(v + ':Hill Giant'); H.aim(H.G(seat), v + ':Hill Giant'); H.put(seat + ':Bishop of Binding');
    check(`${seat}: the Bishop exiled ${v}'s Hill Giant`, H.G(v).you.exile.some(o => o.def.name === 'Hill Giant'), H.z(v, 'exile'));
    H.aim(H.G(seat), seat + ':Bishop of Binding');
    const got = combat(H, seat, [[seat + ':Bishop of Binding', others(seat)[1]]], {}, () => H.pt(seat + ':Bishop of Binding'));
    check(`${seat}: the Bishop (a Vampire) gets +3/+3: 4/4`, got === '4/4', got);
    noGap(H, seat); }],
  ['Captain Vargus Wrath: Pirates its controller controls get +1/+1 for each time it cast a commander from the command zone', seat => {
    const H = mk(deckFor(seat, ['Captain Vargus Wrath'], []), { ai: true, cards });
    H.put(seat + ':Captain Vargus Wrath'); H.G(seat).you.commanderCasts = 2; H.G(others(seat)[0]).you.commanderCasts = 4;
    const got = combat(H, seat, [[seat + ':Captain Vargus Wrath', others(seat)[1]]], {}, () => H.pt(seat + ':Captain Vargus Wrath'));
    check(`${seat}: two casts: 3/3`, got === '3/3', got);
    noGap(H, seat); }],
  ['Elturel Survivors: while attacking, +X/+0, X the lands the DEFENDING player controls', seat => {
    const [a, b] = others(seat), H = mk(deckFor(seat, ['Elturel Survivors', 'Forest x2'], ['Forest x3']), { ai: true, cards });
    H.put(seat + ':Elturel Survivors'); H.put(seat + ':Forest'); for (let i = 0; i < 3; i++) H.put(a + ':Forest'); H.put(b + ':Forest');
    let mid = null; const P = H.G(a).pilot, cb = P.chooseBlocks; P.chooseBlocks = (gg, at) => { if (gg === H.G(a) && mid == null) mid = H.pt(seat + ':Elturel Survivors'); return cb(gg, at); };
    combat(H, seat, [[seat + ':Elturel Survivors', a]], {}, () => H.pt(seat + ':Elturel Survivors'));
    check(`${seat}: attacking ${a} (three lands): 3/4 as blockers are declared`, mid === '3/4', mid);
    check(`${seat}: not attacking after combat: 0/4`, H.pt(seat + ':Elturel Survivors') === '0/4', H.pt(seat + ':Elturel Survivors'));
    noGap(H, seat); }],
  ['Perrie, the Pulverizer: +X/+X, X the different kinds of counters among permanents its controller controls', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Perrie, the Pulverizer', 'Hill Giant', 'Sol Ring'], ['Hill Giant']), { ai: true, cards });
    H.put(seat + ':Hill Giant'); H.put(seat + ':Sol Ring'); H.put(v + ':Hill Giant'); H.aim(H.G(seat), seat + ':Hill Giant'); H.put(seat + ':Perrie, the Pulverizer');
    const hg = H.ref(seat + ':Hill Giant'), vg = H.ref(v + ':Hill Giant'); hg.g.addCounter(hg.o, '+1/+1', 1); H.ref(seat + ':Sol Ring').g.addCounter(H.ref(seat + ':Sol Ring').o, 'charge', 2); vg.g.addCounter(vg.o, 'oil', 1);
    const kinds = new Set(H.G(seat).bf.flatMap(o => Object.entries(o.counters || {}).filter(([, n]) => n > 0).map(([k]) => k)));
    const got = combat(H, seat, [[seat + ':Perrie, the Pulverizer', others(seat)[1]]], {}, () => H.pt(seat + ':Hill Giant'));
    const k = kinds.size, want = (4 + k) + '/' + (4 + k);
    check(`${seat}: ${k} kinds on its own permanents (${[...kinds]}; ${v}'s oil not counted): Hill Giant ${want}`, k >= 2 && got === want, got);
    noGap(H, seat); }],
  ['Kate Stewart: attacking creatures get +X/+X, X the time counters among permanents its controller controls', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Kate Stewart', 'Sol Ring', 'Forest x8'], ['Sol Ring']), { ai: true, cards });
    H.put(seat + ':Kate Stewart'); H.put(seat + ':Sol Ring'); for (let i = 0; i < 8; i++) H.put(seat + ':Forest'); H.put(v + ':Sol Ring');
    const sr = H.ref(seat + ':Sol Ring'), vr = H.ref(v + ':Sol Ring'); sr.g.addCounter(sr.o, 'time', 2); vr.g.addCounter(vr.o, 'time', 5);
    H.ans.yesno = true;
    const got = combat(H, seat, [[seat + ':Kate Stewart', others(seat)[1]]], {}, () => H.pt(seat + ':Kate Stewart'));
    check(`${seat}: paid {8}: two time counters of its own (${v}'s five not counted): 5/5`, got === '5/5', [got, H.log(/Kate|pay/, 6)]);
    noGap(H, seat); }],
  ['Hydra Trainer: exerted, target creature gets +X/+X, X the counters on permanents its controller controls', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Hydra Trainer', 'Sol Ring', 'Hill Giant'], ['Sol Ring']), { ai: true, cards });
    H.put(seat + ':Hydra Trainer'); H.put(seat + ':Sol Ring'); H.put(seat + ':Hill Giant'); H.put(v + ':Sol Ring');
    const sr = H.ref(seat + ':Sol Ring'), vr = H.ref(v + ':Sol Ring'); sr.g.addCounter(sr.o, 'charge', 2); vr.g.addCounter(vr.o, 'charge', 5);
    H.aim(H.G(seat), seat + ':Hill Giant');
    const got = combat(H, seat, [[seat + ':Hydra Trainer', others(seat)[1]]], {}, () => [H.pt(seat + ':Hill Giant'), H.pt(seat + ':Hydra Trainer')].join(' '));
    const ex = H.log(/exert/i, 4).length > 0;
    check(`${seat}: exerted, two counters of its own (${v}'s five not counted): Hill Giant 5/5`, ex && /^5\/5 /.test(got), [got, ex, H.log(/exert|Hydra/i, 6)]);
    noGap(H, seat); }],
  ['Paladin Class (level 3): target attacking creature gets +1/+1 for each other attacking creature', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Paladin Class', 'Savannah Lions x2', 'Hill Giant'], []), { ai: true, cards });
    H.put(seat + ':Paladin Class'); H.put(seat + ':Savannah Lions'); H.put(seat + ':Savannah Lions'); H.put(seat + ':Hill Giant');
    const pc = H.ref(seat + ':Paladin Class').o, acts = pc.def.activated.map(a => (a.a || a).text);
    for (const lv of [2, 3]) { const k = acts.findIndex(x => new RegExp('Level ' + lv).test(x)); check(`${seat}: level ${lv}`, k >= 0 && H.activate(seat + ':Paladin Class', k, { pool: ['W'].concat(MANA(4)) }) === true, acts); }
    H.aim(H.G(seat), seat + ':Hill Giant');
    const got = combat(H, seat, [[seat + ':Hill Giant', v], [seat + ':Savannah Lions', v], [seat + ':Savannah Lions#2', others(seat)[1]]], {}, () => [H.pt(seat + ':Hill Giant'), H.pt(seat + ':Savannah Lions')].join(' '));
    check(`${seat}: Hill Giant (+1/+1 level 2, +2/+2 for the two Lions): 6/6, a Lions 3/2`, got === '6/6 3/2', [got, H.log(/Paladin|attacking/, 6)]);
    noGap(H, seat); }],
  ['The Master of Lake-town: dies, draw a card for each graveyard with seven or more cards in it', seat => {
    const H = mk(deckFor(seat, ['The Master of Lake-town', 'Forest x20'], ['Forest x20']), { ai: true, cards });
    H.put(seat + ':The Master of Lake-town'); fill(H, others(seat)[0], 'graveyard', 7); fill(H, others(seat)[1], 'graveyard', 9); fill(H, seat, 'graveyard', 3);
    const h0 = H.G(seat).you.hand.length, r = H.ref(seat + ':The Master of Lake-town'); r.g.destroy ? r.g.destroy(r.o) : r.g.move(r.o, 'graveyard'); H.settle();
    check(`${seat}: it died and its controller drew 2 (two graveyards of 7+)`, H.G(seat).you.hand.length - h0 === 2, [H.G(seat).you.hand.length - h0, H.log(/Master|draw/, 5)]);
    noGap(H, seat); }],
];

for (const [title, fn] of ROWS) for (const seat of SEATS) { console.log(`seat ${seat}: ${title}`); try { fn(seat); } catch (e) { check(`${seat}: ran`, false, String(e && e.stack || e).slice(0, 400)); } }

const NAMES = ROWS.map(r => r[0].split(':')[0]);
console.log('the lock check: no words:quantity left on the cards these rows play');
for (const name of NAMES)
  check(`${name}: no words:quantity`, !qGaps(name).length, qGaps(name));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
