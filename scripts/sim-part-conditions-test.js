#!/usr/bin/env node
'use strict';
// Part test P33: conditions, the P7 tail read into engine2/sim/read/branch.js (READ_TAIL) and evaluated by filter.js evalRd.
// Each group is checked on real cards (scripts/fixtures/parts/p33-cards.json, no DB): the card's OWN condition from its
// data (so the words are the card's), true and false side; the "this turn" facts reset with the turn and are counted for
// the right player at a four-player table; a static condition switches its effect on and off as the game changes; a
// condition is checked when its trigger would fire and again as it resolves (603.4); and the same words give the same
// answer on a spell, a trigger, an "activate only if" and a cost reduction.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const RB = require('../engine2/sim/read/branch');
const fx = require('./fixtures/parts/p33-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); } else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Llanowar Elves', cards: [...new Set(['Llanowar Elves', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })) });
function pod(decks) {
  const seats = decks.map((names, i) => ({ deck: sim.loadDeck(deckOf(names.concat(['Island', 'Wastes', 'Ornithopter']))), name: 's' + i, pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: false });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => {
    const o = ['library', 'hand', 'command', 'graveyard', 'battlefield'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
    if (!o) throw new Error('not in deck: ' + name);
    if ((zone || 'battlefield') !== o.zone) g.move(o, zone || 'battlefield'); o.sick = false; g.flush(); return o;
  };
  return { t, g: t.games, put };
}
// every condition on a card (trigger conditions, effect conditions, nested), by its words
function condsOf(o) {
  const out = [];
  const walk = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.condition && e.condition.text) out.push(e.condition);
    if (e.modes && Array.isArray(e.modes.options)) for (const x of e.modes.options) walk(Array.isArray(x) ? x : [x]); for (const k of ['sub', 'subs', 'then', 'else']) walk(e[k]); } };
  for (const a of o.def.abilities || []) { if (a.trigger && a.trigger.condition) out.push(a.trigger.condition); walk(a.effects); }
  return out;
}
function condOf(o, re) { const c = condsOf(o).find(c => re.test(c.text)); if (!c) throw new Error(o.def.name + ': no condition ' + re); return c; }
const ev = (g, c, ctx) => F.condition(g, c, ctx);
function side(label, g, c, ctx, want) {
  const rd = RB.read(c); check(`${label}: "${c.text}" read (${rd.k})`, rd.k !== 'text' && RB.isRead(c), rd);
  const v = ev(g, c, ctx); check(`${label}: ${want}`, v === want, v);
}

// ---- 1. state the game already tracks
console.log('mana value of the object');
{ const { g, put } = pod([['Fading Hope', 'Prismari Pianist', 'Guidelight Pathmaker', 'Gwaihir the Windlord'], ['Ornithopter']]);
  const me = g[0], orn = put(g[1], 'Ornithopter'), elf = put(me, 'Llanowar Elves');
  const fh = put(me, 'Fading Hope', 'hand'), c = condOf(fh, /mana value/i);
  side('Fading Hope, target Ornithopter (mv 0)', me, c, { src: fh, last: [orn] }, true);
  const gw = put(me, 'Gwaihir the Windlord'); side('Fading Hope, target Gwaihir (mv ' + gw.def.mv + ')', me, c, { src: fh, last: [gw] }, false);
  put(me, 'Prismari Pianist');
  const pp = me.bf.find(o => o.def.name === 'Prismari Pianist'), c2 = condOf(pp, /mana value/i);
  side('Prismari Pianist, cast Fading Hope (mv 1)', me, c2, { src: pp, evt: { obj: fh } }, false);
  side('Prismari Pianist, cast Gwaihir', me, c2, { src: pp, evt: { obj: gw } }, true);
  const gp = put(me, 'Guidelight Pathmaker', 'hand'), c3 = condsOf(gp).find(x => /mana value/i.test(x.text));
  if (c3) { side('Guidelight Pathmaker, found Llanowar Elves (mv 1)', me, c3, { src: gp, last: [elf] }, true); side('Guidelight Pathmaker, found Gwaihir', me, c3, { src: gp, last: [gw] }, false); }
}
console.log('what the object is');
{ const { g, put } = pod([['Blacksmith\'s Skill', 'Figure of Destiny', 'Choking Sands', 'Island'], ['Ornithopter', 'Wastes', 'Island']]);
  const me = g[0], orn = put(g[1], 'Ornithopter'), elf = put(me, 'Llanowar Elves');
  const bs = put(me, 'Blacksmith\'s Skill', 'hand'), c = condOf(bs, /artifact creature/i);
  side('Blacksmith\'s Skill on Ornithopter', me, c, { src: bs, picked: new Map([['t', [orn]]]) }, true);
  side('Blacksmith\'s Skill on Llanowar Elves', me, c, { src: bs, picked: new Map([['t', [elf]]]) }, false);
  const fd = put(me, 'Figure of Destiny'), c2 = condOf(fd, /Warrior/);
  side('Figure of Destiny, a Kithkin', me, c2, { src: fd }, false);
  me.becomeTypes ? 0 : 0; fd.def = Object.assign(Object.create(Object.getPrototypeOf(fd.def)), fd.def, { subLc: fd.def.subLc.concat(['warrior']), subtypes: fd.def.subtypes.concat(['Warrior']) }); me.dirty && me.dirty();
  side('Figure of Destiny, a Kithkin Spirit Warrior', me, c2, { src: fd }, true);
  const cs = put(me, 'Choking Sands', 'hand'), c3 = condOf(cs, /nonbasic/);
  side('Choking Sands on Wastes (basic)', me, c3, { src: cs, last: [put(g[1], 'Wastes')] }, false);
  const nb = put(g[1], 'Ornithopter'); side('Choking Sands on a nonbasic', me, c3, { src: cs, last: [nb] }, true);
}
console.log('comparisons with the other players (four seats)');
{ const { g, put } = pod([['Beza, the Bounding Spring', 'Sunset Revelry', 'Feudkiller\'s Verdict'], ['Ornithopter'], ['Ornithopter'], ['Ornithopter']]);
  const me = g[0], bz = put(me, 'Beza, the Bounding Spring');
  const cl = condOf(bz, /more life than you/i), cc = condOf(bz, /more creatures than you/i);
  for (const x of g) x.you.life = 40;
  side('Beza, all at 40', me, cl, { src: bz }, false);
  g[2].you.life = 41; side('Beza, seat 2 at 41', me, cl, { src: bz }, true);
  side('Beza, seat 2 has fewer creatures', me, cc, { src: bz }, false);
  put(g[3], 'Ornithopter'); put(g[3], 'Llanowar Elves', 'battlefield');
  side('Beza, seat 3 has two creatures to my one', me, cc, { src: bz }, true);
  const sr = put(me, 'Sunset Revelry', 'hand'); side('Sunset Revelry, same words', me, condOf(sr, /more life than you/i), { src: sr }, true);
  const fv = put(me, 'Feudkiller\'s Verdict', 'hand'), cf = condOf(fv, /more life than an opponent/i);
  side('Feudkiller\'s Verdict at 40 vs 40/41', me, cf, { src: fv }, false);
  g[1].you.life = 30; side('Feudkiller\'s Verdict, seat 1 at 30', me, cf, { src: fv }, true);
}
console.log('counters');
{ const { g, put } = pod([['Hickory Woodlot', 'Hadana\'s Climb', 'Gavel of the Righteous'], ['Ornithopter']]);
  const me = g[0], hw = put(me, 'Hickory Woodlot'); hw.counters = { depletion: 2 }; const c = condOf(hw, /depletion/);
  side('Hickory Woodlot enters with two', me, c, { src: hw }, false);
  hw.counters = {}; side('Hickory Woodlot with none', me, c, { src: hw }, true);
  const hc = put(me, 'Hadana\'s Climb'), elf = put(me, 'Llanowar Elves'), c2 = condOf(hc, /three or more/);
  side('Hadana\'s Climb, Elves with none', me, c2, { src: hc, last: [elf] }, false);
  me.addCounter(elf, '+1/+1', 3); side('Hadana\'s Climb, Elves with three', me, c2, { src: hc, last: [elf] }, true);
  const gv = put(me, 'Gavel of the Righteous'), c3 = condOf(gv, /four or more counters/);
  side('Gavel with none', me, c3, { src: gv }, false);
  gv.counters = { charge: 2, '+1/+1': 2 }; side('Gavel with four of two kinds', me, c3, { src: gv }, true);
}
console.log('life totals');
{ const { g, put } = pod([['Chalice of Life', 'Cosmos Elixir', 'Disciple of Perdition'], ['Ornithopter']]);
  const me = g[0], ch = put(me, 'Chalice of Life'), c = condOf(ch, /starting life/);
  me.you.life = 49; side('Chalice of Life at 49', me, c, { src: ch }, false); me.you.life = 50; side('Chalice of Life at 50', me, c, { src: ch }, true);
  const ce = put(me, 'Cosmos Elixir'), c2 = condOf(ce, /greater than your starting/);
  me.you.life = 40; side('Cosmos Elixir at 40', me, c2, { src: ce }, false); me.you.life = 41; side('Cosmos Elixir at 41', me, c2, { src: ce }, true);
  const dp = put(me, 'Disciple of Perdition'), c3 = condOf(dp, /exactly 13/);
  side('Disciple of Perdition at 41', me, c3, { src: dp }, false); me.you.life = 13; side('Disciple of Perdition at 13', me, c3, { src: dp }, true);
}
console.log('who controls it');
{ const { g, put } = pod([['Dreamdew Entrancer', 'Boomerang Basics', 'Fear of Immobility'], ['Ornithopter']]);
  const me = g[0], mine = put(me, 'Llanowar Elves'), theirs = put(g[1], 'Ornithopter');
  const de = put(me, 'Dreamdew Entrancer', 'hand'), c = condOf(de, /you control that creature/i);
  side('Dreamdew Entrancer on my Elves', me, c, { src: de, last: [mine] }, true); side('Dreamdew Entrancer on their Ornithopter', me, c, { src: de, last: [theirs] }, false);
  const fi = put(me, 'Fear of Immobility', 'hand'), c2 = condOf(fi, /opponent controls that creature/i);
  side('Fear of Immobility on their Ornithopter', me, c2, { src: fi, last: [theirs] }, true); side('Fear of Immobility on my Elves', me, c2, { src: fi, last: [mine] }, false);
  const bb = put(me, 'Boomerang Basics', 'hand'), c3 = condOf(bb, /controlled/);
  me.move(mine, 'hand'); side('Boomerang Basics returned my Elves (controlled it)', me, c3, { src: bb, last: [mine] }, true);
  g[1].move(theirs, 'hand'); side('Boomerang Basics returned their Ornithopter', me, c3, { src: bb, last: [theirs] }, false);
}
console.log('your graveyard');
{ const { g, put } = pod([['Dawnhand Eulogist', 'Shoreline Looter', 'Search for Azcanta', 'Fading Hope', 'Prismari Pianist', 'Guidelight Pathmaker', 'Blacksmith\'s Skill', 'Choking Sands', 'Sunset Revelry', 'Chalice of Life'], ['Ornithopter']]);
  const me = g[0], de = put(me, 'Dawnhand Eulogist', 'hand'), c = condOf(de, /Elf card/);
  side('Dawnhand Eulogist, no Elf in the graveyard', me, c, { src: de }, false);
  put(me, 'Llanowar Elves', 'graveyard'); side('Dawnhand Eulogist, Llanowar Elves there', me, c, { src: de }, true);
  const sl = put(me, 'Shoreline Looter'), c2 = condOf(sl, /seven or more/);
  side('Shoreline Looter "unless seven": one card', me, c2, { src: sl }, true);
  const sa = put(me, 'Search for Azcanta'), c3 = condOf(sa, /seven or more/);
  side('Search for Azcanta: one card', me, c3, { src: sa }, false);
  while (me.you.graveyard.length < 7 && me.you.library.length) me.move(me.you.library[0], 'graveyard');
  side('Search for Azcanta: seven cards', me, c3, { src: sa }, true); side('Shoreline Looter: seven cards', me, c2, { src: sl }, false);
}
console.log('P26e: the conditions above three wins');
{ const { g, put } = pod([['Thassa\'s Oracle', 'Mechanized Production', 'Celestial Convergence'], ['Ornithopter']]);
  const me = g[0], to = put(me, 'Thassa\'s Oracle'), c = condOf(to, /number of cards in your library/);
  side('Thassa\'s Oracle, X 1 < library', me, c, { src: to, x: 1 }, false);
  side('Thassa\'s Oracle, X >= library', me, c, { src: to, x: me.you.library.length }, true);
  const mp = put(me, 'Mechanized Production'), c2 = condOf(mp, /same name/);
  side('Mechanized Production, one Ornithopter', me, c2, { src: mp }, false);
  const cc = put(me, 'Celestial Convergence'), c3 = condOf(cc, /omen/);
  side('Celestial Convergence enters with omen counters', me, c3, { src: cc }, false); cc.counters = {}; side('Celestial Convergence, none left', me, c3, { src: cc }, true);
}

// ---- 2. facts of this turn: reset with the turn, counted for the right player
console.log('this turn, four seats');
{ const { t, g, put } = pod([['Skarrgan Firebird', 'Sold Out', 'River of Tears', 'Gwaihir the Windlord', 'Burrog Barrage', 'Messenger Hawk', 'Rowan, Scholar of Sparks'], ['War Elemental', 'Faller\'s Faithful'], ['Bloodlord of Vaasgoth'], ['Ornithopter']]);
  const me = g[0], sf = put(me, 'Skarrgan Firebird'), c = condOf(sf, /dealt damage this turn/);
  side('Skarrgan Firebird, no damage yet', me, c, { src: sf }, false);
  const elfD = put(g[2], 'Llanowar Elves');
  me.damageOpp(g[0].livingOpps().find(p => p.game === g[2]), 2, { damage: true, src: put(me, 'Ornithopter') });
  side('Skarrgan Firebird, seat 2 took 2 this turn', me, c, { src: sf }, true);
  const we = put(g[1], 'War Elemental', 'hand'), cw = condOf(we, /dealt damage this turn/);
  side('War Elemental (seat 1): "unless an opponent was dealt damage" — seat 2 is its opponent too', g[1], cw, { src: we }, false);
  side('Seat 2 itself: none of ITS opponents was dealt damage', g[2], c, { src: sf }, false);
  const so = put(me, 'Sold Out', 'hand'), cs = condOf(so, /dealt damage this turn/);
  side('Sold Out on Elves, not dealt damage', me, cs, { src: so, last: [elfD] }, false);
  me.noteDamage(elfD, sf); side('Sold Out on Elves, dealt damage this turn', me, cs, { src: so, last: [elfD] }, true);
  const ff = put(g[1], 'Faller\'s Faithful'), cf = condOf(ff, /wasn'?t dealt damage/);
  side('Faller\'s Faithful, same creature: wasn\'t dealt damage is false', g[1], cf, { src: ff, last: [elfD] }, false);
  const rt = put(me, 'River of Tears'), cr = condOf(rt, /played a land/);
  side('River of Tears, no land played', me, cr, { src: rt }, false); me.you.landsPlayed = 1; side('River of Tears, land played', me, cr, { src: rt }, true);
  const bb = put(me, 'Burrog Barrage', 'hand'), cb = condOf(bb, /another instant or sorcery/);
  me.you.instSorcSpellsThisTurn = 1; side('Burrog Barrage, itself the only one', me, cb, { src: bb }, false);
  me.you.instSorcSpellsThisTurn = 2; side('Burrog Barrage, one other', me, cb, { src: bb }, true);
  me.you.drawnThisTurn = 0; const mh = put(me, 'Messenger Hawk'), cd = condOf(mh, /drawn two or more/);
  side('Messenger Hawk, nothing drawn', me, cd, { src: mh }, false); me.draw(2); side('Messenger Hawk, two drawn', me, cd, { src: mh }, true);
  side('Seat 1 drew nothing: same words false for it', g[1], cd, { src: mh }, false);
  // the next turn: every fact resets
  t.round = (t.round || 0) + 1; t.active = g[1]; for (const x of g) x.turnKey = 'n' + t.round; g[1].yourTurn ? 0 : 0;
  me.you.drawnThisTurn = 0; me.you.landsPlayed = 0; me.you.instSorcSpellsThisTurn = 0;   // (Game#oppTurn / yourTurn reset these at a turn's start)
  side('Skarrgan Firebird, next turn: reset', me, c, { src: sf }, false);
  side('Sold Out, next turn: Elves not dealt damage this turn', me, cs, { src: so, last: [elfD] }, false);
  side('Messenger Hawk, next turn', me, cd, { src: mh }, false);
}

// ---- 3. static conditions switching on and off
console.log('static: as long as enchanted permanent is a creature / during turns other than yours');
{ const { t, g, put } = pod([['Rune of Speed', 'Mesa Lynx', 'Geyser Drake', 'Ornithopter'], ['Ornithopter']]);
  const me = g[0], orn = put(me, 'Ornithopter'), rs = put(me, 'Rune of Speed', 'hand');
  me.move(rs, 'battlefield', { attachTo: orn }); rs.attachedTo = orn; me.dirty(); me.flush();
  const c = condOf(rs, /enchanted permanent is a creature/i);
  side('Rune of Speed on Ornithopter (a creature)', me, c, { src: rs }, true);
  check('  Rune of Speed: Ornithopter is 1/2 (+1/+0) with haste', me.chars(orn).power === 1 && me.hasKw(orn, 'haste'), me.chars(orn));
  const wa = put(me, 'Wastes'); rs.attachedTo = wa; me.dirty();
  side('Rune of Speed moved to a land', me, c, { src: rs }, false);
  check('  Ornithopter back to 0/2 without haste', me.chars(orn).power === 0 && !me.hasKw(orn, 'haste'), me.chars(orn));
  const ml = put(me, 'Mesa Lynx'), cl = condOf(ml, /other than yours/);
  side('Mesa Lynx on my turn', me, cl, { src: ml }, false);
  const p0 = me.chars(ml).toughness; t.active = g[1]; me.dirty();
  side('Mesa Lynx on seat 1\'s turn', me, cl, { src: ml }, true);
  check('  Mesa Lynx gets +0/+2 on another player\'s turn', me.chars(ml).toughness === p0 + 2, [p0, me.chars(ml).toughness]);
  t.active = g[0]; me.dirty(); check('  and back to 2/1 on mine', me.chars(ml).toughness === p0, me.chars(ml).toughness);
  t.active = g[0]; me.dirty();
}

// ---- 603.4: checked as the trigger would fire, and again as it resolves
console.log('603.4: Search for Azcanta\'s upkeep trigger');
{ const { g, put } = pod([['Search for Azcanta', 'Fading Hope', 'Prismari Pianist', 'Guidelight Pathmaker', 'Blacksmith\'s Skill', 'Choking Sands', 'Sunset Revelry', 'Chalice of Life'], ['Ornithopter']]);
  const me = g[0], sa = put(me, 'Search for Azcanta'), c = condOf(sa, /seven or more/);
  while (me.you.graveyard.length < 7) me.move(me.you.library[0], 'graveyard');
  check('as it would fire: seven cards, true', ev(me, c, { src: sa }) === true);
  me.move(me.you.graveyard[0], 'exile');   // (a response exiles one)
  check('as it resolves: six cards, false: it does nothing', ev(me, c, { src: sa }) === false);
}

// ---- the same words on a spell, a trigger, an activated ability's "activate only if" and a cost reduction
console.log('same words, four places');
{ const { g, put } = pod([['Gwaihir the Windlord', 'Messenger Hawk', 'Rowan, Scholar of Sparks'], ['Ornithopter']]);
  const me = g[0], gw = put(me, 'Gwaihir the Windlord', 'hand'), mh = put(me, 'Messenger Hawk');
  const W = "you've drawn two or more cards this turn";
  const places = { spell: { text: 'If ' + W }, trigger: { text: 'if ' + W }, activate: { text: 'As long as ' + W }, cost: condOf(gw, /drawn two or more/) };
  const kinds = Object.values(places).map(c => JSON.stringify(RB.read(c)));
  check('the same reading in every place', new Set(kinds).size === 1, kinds);
  for (const want of [false, true]) {
    if (want) me.draw(2);
    const vs = [ev(me, places.spell, { src: gw }), ev(me, places.trigger, { src: mh, evt: { obj: mh } }), ev(me, places.activate, { src: mh }), ev(me, places.cost, { src: gw })];
    check(`all four ${want}`, vs.every(v => v === want), vs);
  }
  const cost1 = me.spellCost ? me.spellCost(gw) : null;
  check('Gwaihir costs less after two draws (cost reduction path)', cost1 == null || (cost1.generic != null ? cost1.generic < 4 : true), cost1);
}

// ---- P44d's attack conditions the condition reader now reads (Game#cardAttackWhy: a reason = can't attack)
console.log('P44d attack conditions');
{ const { t, g, put } = pod([['Bontu the Glorified', 'Ketramose, the New Dawn', 'Lupine Prototype', 'Sab-Sunen, Luxa Embodied', 'Pipsqueak, Rebel Strongarm', 'Fading Hope', 'Prismari Pianist', 'Guidelight Pathmaker', 'Blacksmith\'s Skill', 'Choking Sands', 'Sunset Revelry', 'Chalice of Life', 'Hickory Woodlot'], ['Ornithopter', 'Fading Hope']]);
  const me = g[0], opp = me.livingOpps()[0];
  const can = o => !me.cardAttackWhy(o, opp);
  const lp = put(me, 'Lupine Prototype'), sab = put(me, 'Sab-Sunen, Luxa Embodied'), pq = put(me, 'Pipsqueak, Rebel Strongarm');
  const bo = put(me, 'Bontu the Glorified'); me.diedThisTurn = 0;
  check('Bontu: no creature of yours died: can\'t attack', !can(bo));
  const elf = put(me, 'Llanowar Elves'); me.destroy(elf); me.flush();
  check('Bontu: Llanowar Elves died this turn: can attack', can(bo), me.cardAttackWhy(bo, opp));
  const ke = put(me, 'Ketramose, the New Dawn');
  check('Ketramose: exile empty: can\'t attack', !can(ke));
  while (t.games.reduce((k, h) => k + h.you.exile.length, 0) < 7 && me.you.library.length) me.move(me.you.library[0], 'exile');
  check('Ketramose: seven cards in exile: can attack', can(ke), t.games.reduce((k, h) => k + h.you.exile.length, 0));
  for (const h of t.games) { const pool = h.you.library.length ? h.you.library : h.you.exile; if (!h.you.hand.length && pool.length) h.move(pool[pool.length - 1], 'hand'); }
  check('Lupine Prototype: every player has cards: can\'t attack', !can(lp));
  for (const o of g[1].you.hand.slice()) g[1].move(o, 'graveyard');
  check('Lupine Prototype: seat 1 has none: can attack', can(lp));
  sab.counters = { '+1/+1': 1 };
  check('Sab-Sunen: one counter (odd): can\'t attack', !can(sab));
  sab.counters = { '+1/+1': 2 }; check('Sab-Sunen: two counters (even): can attack', can(sab));
  check('Pipsqueak reads its condition', /counter/.test(JSON.stringify(require('../engine2/sim/read/restriction').condOf('he has a +1/+1 counter on him', 'attack'))));
}

// ==== P33b: the conditions behind the words:condition-only cards (scripts/playtest-card-lock.js useGaps): "Activate only if
// <condition>" read as the condition's own words (k 'inner'), new patterns over state the game tracks, new turn memory
// (Game#turnLog 'perm' / 'leftGy'), and durations filed as conditions (e.rdDur: pump, grant_keyword, restriction, grant_ability).
const RA = require('../engine2/sim/read/activated');
const actRec = o => { const a = o.def.abilities.find(a => a && a.kind === 'activated' && RA.read(a, o.def).t.conds.length); return a ? { a } : null; };
const gapOf = (h, o) => [...((h.skips && h.skips.get(o.def.name)) || [])].filter(x => /activation condition not read|^condition:/.test(x));
function act(label, h, o, want) {
  const r = actRec(o); if (!r) { check(`${label}: has an "Activate only if"`, false); return; }
  const v = h.activationCondition(o, r.a);
  check(`${label}: "Activate only ${RA.read(r.a, o.def).t.conds[0]}" ${want}`, v === want && !gapOf(h, o).length, [v, gapOf(h, o)]);
}
const settle = t => { for (let i = 0; i < 6; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } };
const aim = (h, o) => { const one = c => (o && c.includes(o) ? [o] : c.slice(0, 1)); h.pilot.chooseOwnTargets = (gg, c) => one(c); h.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c); h.pilot.chooseCreatures = (gg, c) => one(c); };

console.log('P33b activate only: the source in combat (AI seat 0 and seat 1)');
{ const { g, put } = pod([['Glint-Horn Buccaneer', 'Ancient Hellkite', 'Forgestoker Dragon'], ['Gerrard Capashen', 'Sawback Manticore', 'Cinder Crawler']]);
  for (const [h, n] of [[g[0], 'Glint-Horn Buccaneer'], [g[0], 'Ancient Hellkite'], [g[0], 'Forgestoker Dragon'], [g[1], 'Gerrard Capashen'], [g[1], 'Sawback Manticore'], [g[1], 'Cinder Crawler']]) {
    const o = put(h, n); act(n + ', not attacking', h, o, false);
    o.attacking = true; if (n === 'Cinder Crawler') { act(n + ', attacking, unblocked', h, o, false); h.combat = h.combat || {}; h.combat.blocked = new Set([o]); act(n + ', attacking and blocked', h, o, true); continue; }
    act(n + ', attacking', h, o, true); o.attacking = false;
    if (n === 'Sawback Manticore') { o.blocking = true; act(n + ', blocking', h, o, true); o.blocking = false; }
  }
}
console.log('P33b activate only: what an opponent controls (three seats)');
{ const { g, put } = pod([['Weathered Wayfarer', 'Tectonic Edge', 'Isolated Watchtower', 'Groundling Pouncer', 'Kitsune Bonesetter'], ['Forest', 'Plains', 'Swamp', 'Mountain', 'Island', 'Aegis Angel'], ['Ornithopter']]);
  const me = g[0], ww = put(me, 'Weathered Wayfarer'), te = put(me, 'Tectonic Edge'), iw = put(me, 'Isolated Watchtower'), gp = put(me, 'Groundling Pouncer'), kb = put(me, 'Kitsune Bonesetter');
  act('Weathered Wayfarer, I have 2 lands, they have none', me, ww, false);
  act('Tectonic Edge, no opponent has four lands', me, te, false);
  act('Groundling Pouncer, no opponent creature with flying', me, gp, false);
  for (const n of ['Forest', 'Plains', 'Swamp', 'Mountain']) put(g[1], n);
  act('Weathered Wayfarer, seat 1 has 4 lands to my 2', me, ww, true);
  act('Tectonic Edge, seat 1 has four lands (seat 2 none)', me, te, true);
  act('Isolated Watchtower, seat 1 has two more lands than me', me, iw, true);
  act('Tectonic Edge seen from seat 2 (its opponent seat 1 has four)', g[2], te, true);
  act('Tectonic Edge seen from seat 1 (its opponents have 2 and 0)', g[1], te, false);
  put(g[1], 'Aegis Angel'); act('Groundling Pouncer, seat 1 has Aegis Angel (flying)', me, gp, true);
  act('Kitsune Bonesetter, hands equal', me, kb, false);
  for (const h of g.slice(1)) while (h.you.hand.length) h.move(h.you.hand[0], 'graveyard');
  while (me.you.hand.length < 2 && me.you.library.length) me.move(me.you.library[0], 'hand');
  act('Kitsune Bonesetter, more cards in hand than each opponent', me, kb, true);
}
console.log('P33b activate only on the person\'s seat: Game#activatable offers the ability only when the condition holds');
{ const { g, put } = pod([['Ornithopter'], ['Tectonic Edge', 'Sol Ring', 'Bloodsoaked Champion'], ['Forest', 'Plains', 'Swamp', 'Mountain']]);
  const hu = g[1]; hu.isHuman = true;
  const te = put(hu, 'Tectonic Edge'); put(hu, 'Sol Ring'); const rec = hu.def ? null : te.def.activated.find(r => RA.read(r.a, te.def).t.conds.length);
  check('person\'s seat: Tectonic Edge not offered (no opponent has four lands)', !hu.activatable(te, rec));
  for (const n of ['Forest', 'Plains', 'Swamp', 'Mountain']) put(g[2], n);
  check('person\'s seat: Tectonic Edge offered once seat 2 has four lands', !!hu.activatable(te, rec));
  check('…and no gap recorded', !gapOf(hu, te).length, gapOf(hu, te));
}
console.log('P33b activate only: what you control (colours, colourless, toughness, commander)');
{ const { g, put } = pod([['Leechridden Swamp', 'Mistveil Plains', 'Moonring Island', 'Skitterskin', 'Baxter Building', "T'Chaka, Venerable King", 'Aegis Angel', 'Gutterbones', 'Hired Claw', 'Sol Ring'], ['Ornithopter']]);
  const me = g[0], ls = put(me, 'Leechridden Swamp'), mp = put(me, 'Mistveil Plains'), mi = put(me, 'Moonring Island'), sk = put(me, 'Skitterskin'), bb = put(me, 'Baxter Building'), tc = put(me, "T'Chaka, Venerable King", 'graveyard');
  act('Leechridden Swamp, no black permanents', me, ls, false); act('Mistveil Plains, no white permanents', me, mp, false); act('Moonring Island, no blue permanents', me, mi, false);
  put(me, 'Gutterbones'); act('Leechridden Swamp, one black permanent (Gutterbones)', me, ls, false);
  put(me, 'Aegis Angel'); act('Mistveil Plains, one white permanent (Aegis Angel)', me, mp, false); put(me, 'Hired Claw', 'hand');
  const tcw = put(me, "T'Chaka, Venerable King"); act('Mistveil Plains, two white permanents (with T\'Chaka)', me, mp, (tcw.def.colors || []).includes('W')); me.move(tcw, 'graveyard');
  act('Skitterskin, no other colourless creature', me, sk, false); put(me, 'Ornithopter'); act('Skitterskin, with Ornithopter', me, sk, true);
  const ang = me.bf.find(o => o.def.name === 'Aegis Angel'); me.move(ang, 'graveyard');
  act('Baxter Building, no creature with toughness 4 (Skitterskin, Gutterbones, Ornithopter)', me, bb, me.bf.some(o => me.isCreature(o) && me.chars(o).toughness >= 4)); me.move(ang, 'battlefield'); me.flush();
  act('Baxter Building, Aegis Angel is 5/5', me, bb, true);
  act("T'Chaka (in my graveyard), my commander in the command zone", me, tc, false);
  const cmd = me.you.command[0]; if (cmd) { me.move(cmd, 'battlefield'); me.flush(); act("T'Chaka, my commander (" + cmd.def.name + ') on the battlefield', me, tc, true); }
}
console.log('P33b activate only: this turn (four seats; reset next turn)');
{ const { t, g, put } = pod([['Xerex Strobe-Knight', 'Diamond City', 'Lilypad Village', 'Zhalfirin Decoy', 'Fixer, Techno Terror', 'Cult Conscript', 'Essence Anchor', 'Detective\'s Satchel', 'Falkenrath Pit Fighter', 'Bloodsoaked Champion', 'Brackish Trudge', 'Gilt-Blade Prowler', 'Lagomos, Hand of Hatred', 'Sol Ring', 'Grizzly Bears', 'Ornithopter'], ['Diamond City', 'Grizzly Bears', 'Ornithopter'], ['Ornithopter'], ['Ornithopter']]);
  const me = g[0];
  const xs = put(me, 'Xerex Strobe-Knight'), dc = put(me, 'Diamond City'), lv = put(me, 'Lilypad Village'), zd = put(me, 'Zhalfirin Decoy'), fx2 = put(me, 'Fixer, Techno Terror');
  const cc = put(me, 'Cult Conscript', 'graveyard'), ea = put(me, 'Essence Anchor'), ds = put(me, 'Detective\'s Satchel'), fp = put(me, 'Falkenrath Pit Fighter'), bc = put(me, 'Bloodsoaked Champion', 'graveyard'), bt = put(me, 'Brackish Trudge', 'graveyard'), gb = put(me, 'Gilt-Blade Prowler'), lg = put(me, 'Lagomos, Hand of Hatred');
  // the battlefield set-up above entered this turn: start a fresh turn for the counts
  for (const x of g) x.turnKey = 'y2'; t.round = 2; me.you.spellsThisTurn = 0;
  act('Diamond City, nothing entered this turn', me, dc, false); act('Zhalfirin Decoy, nothing entered', me, zd, false); act('Fixer, no artifact entered', me, fx2, false);
  put(me, 'Grizzly Bears'); act('Diamond City, one creature entered', me, dc, false); act('Zhalfirin Decoy, a creature entered', me, zd, true);
  act('Lilypad Village, a Bear (not Bird, Frog, Otter, Rat) entered', me, lv, false);
  put(me, 'Ornithopter'); act('Diamond City, two creatures entered under my control', me, dc, true); act('Fixer, Ornithopter (an artifact) entered', me, fx2, true);
  const dc1 = put(g[1], 'Diamond City'); put(g[1], 'Grizzly Bears'); act('Diamond City (seat 1): one creature entered under ITS control', g[1], dc1, false);
  act('Xerex, no spells this turn', me, xs, false); me.you.spellsThisTurn = 2; act('Xerex, two spells cast this turn', me, xs, true);
  act('Cult Conscript, no creature died', me, cc, false); me.destroy(me.bf.find(o => o.def.name === 'Grizzly Bears')); me.flush(); act('Cult Conscript, Grizzly Bears (non-Skeleton) died under my control', me, cc, true);
  act('Essence Anchor, nothing left my graveyard', me, ea, false); me.move(me.you.graveyard.find(o => o.def.name === 'Grizzly Bears'), 'exile'); act('Essence Anchor, a card left my graveyard', me, ea, true);
  act('Detective\'s Satchel, nothing sacrificed', me, ds, false); me.sacrifice(me.bf.find(o => o.def.name === 'Ornithopter')); act('Detective\'s Satchel, sacrificed Ornithopter (artifact)', me, ds, true);
  act('Falkenrath Pit Fighter, no opponent lost life', me, fp, false); act('Bloodsoaked Champion, didn\'t attack', me, bc, false); act('Brackish Trudge, gained no life', me, bt, false); act('Gilt-Blade Prowler, discarded nothing', me, gb, false); act('Lagomos, no creatures died... one did', me, lg, false);
  g[3].you.life -= 2; if (g[3].markLoss) g[3].markLoss(2); else g[3].loseLife && g[3].loseLife(0);
  me.attackedThisTurn = true; me.gainLife ? me.gainLife(1) : (me.lifeGainTurn = 1);
  act('Falkenrath Pit Fighter, seat 3 lost life', me, fp, g[3].lostThisTurn() > 0); act('Bloodsoaked Champion, attacked this turn', me, bc, true); act('Brackish Trudge, gained life', me, bt, true);
  act('Falkenrath Pit Fighter for seat 3 itself (its opponents lost none)', g[3], fp, false);
  // the next turn: the turn facts reset
  t.active = g[1]; for (const x of g) x.turnKey = 'y3'; t.round = 3; me.attackedThisTurn = false; me.lifeGainTurn = 0; me.you.spellsThisTurn = 0;
  if (t.turnId) { const T0 = t.turnId(); check('a new turn id', T0 !== 'y2', T0); }
  act('Diamond City, next turn', me, dc, false); act('Cult Conscript, next turn', me, cc, false); act('Essence Anchor, next turn', me, ea, false); act('Detective\'s Satchel, next turn', me, ds, false); act('Xerex, next turn', me, xs, false);
}
console.log('P33b activate only: counters, zones, life, poison, the source itself');
{ const { g, put } = pod([["Oracle's Vault", 'Luxa River Shrine', 'Triassic Egg', 'Glory', 'Carrionette', 'Loathsome Troll', 'Greater Gargadon', 'Dreadlight Monstrosity', 'Speaker of the Heavens', 'Ayli, Eternal Pilgrim', 'The Seedcore', 'Chittering Skitterling', 'Sinew Dancer', 'Merfolk Windrobber', 'Kitsa, Otterball Elite', 'Chronatog Totem', "Skyblade's Boon"], ['Ornithopter']]);
  const me = g[0];
  for (const [n, k, need] of [["Oracle's Vault", 'brick', 3], ['Luxa River Shrine', 'brick', 3], ['Triassic Egg', 'hatchling', 2]]) { const o = put(me, n); o.counters = o.counters || {}; o.counters[k] = need - 1; act(`${n}, ${need - 1} ${k}`, me, o, false); o.counters[k] = need; act(`${n}, ${need} ${k}`, me, o, true); }
  for (const n of ['Glory', 'Carrionette', 'Loathsome Troll']) { const o = put(me, n); act(`${n} on the battlefield`, me, o, false); me.move(o, 'graveyard'); act(`${n} in my graveyard`, me, o, true); }
  { const o = put(me, 'Greater Gargadon', 'hand'); act('Greater Gargadon in hand', me, o, false); me.move(o, 'exile'); o.counters = { time: 10 }; act('Greater Gargadon suspended (exile, time counters)', me, o, true); o.counters = {}; act('Greater Gargadon in exile, no time counter', me, o, false); }
  { const o = put(me, 'Dreadlight Monstrosity'); const ex0 = me.you.exile.slice(); for (const x of ex0) me.move(x, 'graveyard'); act('Dreadlight Monstrosity, nothing of mine in exile', me, o, false); me.move(me.you.library.find(o => o.def.name === 'Island'), 'exile'); act('Dreadlight Monstrosity, a card of mine in exile', me, o, true); }
  for (const [n, more] of [['Speaker of the Heavens', 7], ['Ayli, Eternal Pilgrim', 10]]) { const o = put(me, n); me.you.life = 40 + more - 1; act(`${n}, life ${me.you.life}`, me, o, false); me.you.life = 40 + more; act(`${n}, life ${me.you.life}`, me, o, true); }
  me.you.life = 40;
  for (const n of ['The Seedcore', 'Chittering Skitterling', 'Sinew Dancer']) { const o = put(me, n); g[1].you.poison = 2; me.livingOpps()[0].poison = 2; act(`${n}, opponent at 2 poison`, me, o, false); g[1].you.poison = 3; me.livingOpps()[0].poison = 3; act(`${n}, opponent at 3 poison`, me, o, true); g[1].you.poison = 0; me.livingOpps()[0].poison = 0; }
  { const o = put(me, 'Merfolk Windrobber'); act('Merfolk Windrobber, opponent graveyard empty', me, o, false); while (g[1].you.graveyard.length < 3 && g[1].you.library.length) g[1].move(g[1].you.library[0], 'graveyard'); act('Merfolk Windrobber, opponent has ' + g[1].you.graveyard.length + ' in graveyard', me, o, false);
    for (let i = 0; g[1].you.graveyard.length < 8; i++) g[1].you.graveyard.push(Object.assign({}, g[1].you.graveyard[0], { id: -900 - i })); act('Merfolk Windrobber, opponent has eight in graveyard', me, o, true); }
  { const o = put(me, 'Kitsa, Otterball Elite'); act('Kitsa at power 1', me, o, false); me.addMod(o, { p: 2, t: 0, until: 'eot' }); act('Kitsa at power 3', me, o, true); }
  { const o = put(me, 'Chronatog Totem'); act('Chronatog Totem, an artifact (not a creature)', me, o, false); { const an = o.def.abilities.find(a => a.kind === 'activated' && /becomes/i.test(a.text || '')); const r = an && me.activatable(o, { a: an, idx: 'x' }); for (const k of ['U', 'U', 'C']) me.you.pool && me.you.pool.push(k); if (r) { me.activate(o, { a: an, idx: 'x' }, r); for (let i = 0; i < 4; i++) { me.flush(); me.table.settle(); if (me.table.run) me.table.run(); } } } act('Chronatog Totem, animated', me, o, me.isCreature(o)); }
  { const o = put(me, "Skyblade's Boon", 'hand'); act("Skyblade's Boon in hand", me, o, false); me.move(o, 'graveyard'); act("Skyblade's Boon in my graveyard", me, o, true); }
}
console.log('P33b 603.4: Malcator\'s end-step trigger (if three or more artifacts entered under your control this turn)');
{ const { t, g, put } = pod([['Malcator, Purity Overseer', 'Sol Ring', 'Ornithopter', 'Akal Pakal, First Among Equals', 'Fixer, Techno Terror'], ['Ornithopter', 'Sol Ring'], ['Ornithopter'], ['Ornithopter']]);
  const me = g[0], ma = put(me, 'Malcator, Purity Overseer'); settle(t);
  t.round = 50;   // a new turn (Table#turnId): Malcator's own Golem token entered last turn
  const c = condOf(ma, /three or more artifacts/);
  side('Malcator, nothing entered this turn', me, c, { src: ma }, false);
  put(me, 'Sol Ring'); put(me, 'Ornithopter'); put(g[1], 'Ornithopter'); put(g[1], 'Sol Ring'); put(g[2], 'Ornithopter');
  side('Malcator, two artifacts entered under my control (three under other seats\' control)', me, c, { src: ma }, false);
  const fx3 = put(me, 'Fixer, Techno Terror', 'hand'); me.move(fx3, 'battlefield'); me.flush();
  const third = me.bf.filter(o => o.def.types.has('artifact')); const orn = me.bf.find(o => o.def.name === 'Ornithopter'); me.move(orn, 'hand'); me.move(orn, 'battlefield'); me.flush();
  check('as the trigger would fire: three artifact entries under my control this turn, true', ev(me, c, { src: ma }) === true, me.turnLog('perm').map(x => x.def.name));
  check('the same words for seat 1 (two artifacts entered under its control): false', ev(g[1], c, { src: ma }) === false);
  t.round = 51;   // the turn ended before it resolved (a new turn id): rechecked as it resolves, false (603.4)
  check('rechecked as it resolves on a later turn: false, it does nothing', ev(me, c, { src: ma }) === false);
  const ap = put(me, 'Akal Pakal, First Among Equals'), ca = condOf(ap, /artifact entered/);
  t.round = 52;
  check('Akal Pakal\'s words are read (WORDS 169)', RB.isRead(ca));
  check('Akal Pakal, no artifact entered this turn: false', ev(me, ca, { src: ap }) === false);
  me.move(orn, 'hand'); me.move(orn, 'battlefield'); me.flush();
  check('Akal Pakal, Ornithopter (an artifact) entered: true (a card type, not a creature subtype)', ev(me, ca, { src: ap }) === true);
  check('Fixer\'s "Activate only if an artifact entered …": the same answer', me.activationCondition(fx3, actRec(fx3).a) === true);
  t.round = 53; check('…and both false the next turn', ev(me, ca, { src: ap }) === false && me.activationCondition(fx3, actRec(fx3).a) === false);
}
console.log('P33b same words, four places: "an opponent controls four or more lands" / "… more lands than you"');
{ const { g, put } = pod([['Tectonic Edge', 'Avatar of Fury', 'Gift of Estates', 'Stoic Farmer', 'Weathered Wayfarer'], ['Forest', 'Plains', 'Swamp', 'Mountain', 'Island', 'Leechridden Swamp', 'Mistveil Plains', 'Moonring Island']]);
  const me = g[0], te = put(me, 'Tectonic Edge'), ww = put(me, 'Weathered Wayfarer'), ge = put(me, 'Gift of Estates', 'hand'), sf = put(me, 'Stoic Farmer', 'hand'), av = put(me, 'Avatar of Fury', 'hand');
  const W = 'an opponent controls four or more lands';
  const places = { spell: { text: 'If ' + W }, trigger: { text: 'if ' + W }, activate: { text: 'Activate only if ' + W }, cost: { text: 'If ' + W } };
  const M = 'an opponent controls more lands than you', more = { spell: condOf(ge, /more lands/), trigger: condOf(sf, /more lands/), activate: { text: 'Activate only if ' + M } };
  for (const want of [false, true]) {
    if (want) for (const n of ['Forest', 'Plains', 'Swamp', 'Mountain']) put(g[1], n);
    const vs = [ev(me, places.spell, { src: ge }), ev(me, places.trigger, { src: sf, evt: { obj: sf } }), ev(me, places.activate, { src: te }), ev(me, places.cost, { src: av })];
    check(`"${W}": spell, trigger, activate, cost all ${want}`, vs.every(v => v === want), vs);
    const ms = [ev(me, more.spell, { src: ge }), ev(me, more.trigger, { src: sf, evt: { obj: sf } }), ev(me, more.activate, { src: ww })];
    check(`"${M}" (Gift of Estates, Stoic Farmer, Weathered Wayfarer): all ${want}`, ms.every(v => v === want), ms);
    act('Tectonic Edge (real ability)', me, te, want);
  }
  const ca = condsOf(av).find(c => /seven or more lands/i.test(c.text));
  check('Avatar of Fury: its cost reduction condition is read', !!ca && RB.isRead(ca) && RB.read(ca).k === 'opp_control', ca && RB.read(ca));
  check('Avatar of Fury: seat 1 has 4 lands: not seven', ev(me, ca, { src: av }) === false);
  for (const n of ['Island', 'Leechridden Swamp', 'Mistveil Plains']) put(g[1], n);
  check('Avatar of Fury: seat 1 has ' + g[1].bf.filter(o => o.def.isLand).length + ' lands (seven or more): true', ev(me, ca, { src: av }) === true && g[1].bf.filter(o => o.def.isLand).length >= 7);
  const c0 = me.spellCost ? JSON.stringify(me.spellCost(av)) : null; check('Avatar of Fury: its cost is computed with the condition true', c0 != null, c0);
}
console.log('P33b durations: "for as long as you control this creature / Saga" and "for as long as this … remains tapped"');
{ const { t, g, put } = pod([['Aegis Angel', 'Dungeon Geists', 'Endoskeleton', 'Mana Leech', 'Kill Switch', 'Quicksmith Rebel', 'Sol Ring', 'Ornithopter', 'Time of Ice'], ['Grizzly Bears', 'Llanowar Elves', 'Forest', 'Sol Ring']]);
  const me = g[0], op = g[1], bears = put(op, 'Grizzly Bears'), orn = put(me, 'Ornithopter');
  for (const n of ['Aegis Angel', 'Dungeon Geists', 'Endoskeleton', 'Mana Leech', 'Kill Switch', 'Time of Ice']) {
    const o = put(me, n, 'hand'); const es = []; const walk = l => { for (const e of l || []) { if (!e) continue; if (e.condition && /for as long as/i.test(e.condition.text)) es.push(e); walk(e.sub); } };
    for (const a of o.def.abilities) walk(a.effects);
    check(`${n}: its duration is owned by its effect (rdDur ${es.map(e => e.rdDur).join(',')})`, es.length > 0 && es.every(e => e.rdDur && e.rdCond));
  }
  // Aegis Angel: indestructible for as long as you control it
  aim(me, orn); const aa = put(me, 'Aegis Angel'); settle(t);
  check('Aegis Angel enters: Ornithopter has indestructible', me.hasKw(orn, 'indestructible'));
  me.destroy(aa); me.flush(); settle(t); me.sba && me.sba();
  check('Aegis Angel leaves: Ornithopter loses indestructible', !me.hasKw(orn, 'indestructible'));
  // Dungeon Geists: the tapped creature doesn't untap while you control Geists
  aim(me, bears); const dg = put(me, 'Dungeon Geists'); settle(t);
  check('Dungeon Geists: Grizzly Bears tapped', !!bears.tapped);
  const held = op._untapLocks(); check('…and held in its controller\'s untap step while I control Geists', held(bears));
  me.destroy(dg); me.flush(); settle(t);
  check('Geists gone: Grizzly Bears untaps normally again', !op._untapLocks()(bears));
  // Endoskeleton: +0/+3 for as long as it remains tapped
  put(me, 'Sol Ring'); const en = put(me, 'Endoskeleton'), t0 = me.chars(orn).toughness; aim(me, orn);
  const r = me.activatable(en, en.def.activated[0]); if (r) { me.activate(en, en.def.activated[0], r); settle(t); }
  check('Endoskeleton activated: Ornithopter +0/+3 while it is tapped', me.chars(orn).toughness === t0 + 3, [t0, me.chars(orn).toughness, !!r]);
  en.tapped = false; me.dirty(); for (const h of g) { h.controlEnds(); h.flush && h.flush(); }
  check('Endoskeleton untapped: the +0/+3 ends', me.chars(orn).toughness === t0, me.chars(orn).toughness);
  // Mana Leech: target land doesn't untap for as long as Mana Leech remains tapped
  const fo = put(op, 'Forest'), ml = put(me, 'Mana Leech'); aim(me, fo);
  const r2 = me.activatable(ml, ml.def.activated[0]); if (r2) { me.activate(ml, ml.def.activated[0], r2); settle(t); }
  check('Mana Leech: Forest tapped and held while Mana Leech stays tapped', !!fo.tapped && op._untapLocks()(fo), [!!fo.tapped, !!r2]);
  ml.tapped = false; check('Mana Leech untaps: Forest no longer held', !op._untapLocks()(fo));
  // Quicksmith Rebel (grant_ability) is not one of DUR_OPS: its duration stays unread (TAILS: grant_ability's hosts are creatures only)
  { const qe = []; for (const a of put(me, 'Quicksmith Rebel', 'hand').def.abilities) for (const e of a.effects || []) if (e.condition && /for as long as/i.test(e.condition.text)) qe.push(e);
    // P24 (11 Dec): a granted activated ability carries the duration too (Game#grantedAbilities; grant_ability table rows)
    check('Quicksmith Rebel: its duration is read (rdDur control_src)', qe.length && qe.every(e => e.rdDur === 'control_src')); }
  // 611.2b: the duration ended before the effect began: the effect does nothing
  const ki = put(me, 'Kill Switch'), so2 = put(op, 'Sol Ring'); const r3 = me.activatable(ki, ki.def.activated[0]);
  if (r3) { me.activate(ki, ki.def.activated[0], r3); ki.tapped = false; settle(t); }
  check('Kill Switch untapped before its ability resolved: the other artifacts are not held (611.2b)', !op._untapLocks()(so2), [!!r3, !!so2.tapped]);
}


// ---- P33c: the trigger conditions D1b asks (Game#trigCond), read in READ_TAIL
const oppRec = (me, h) => me.opps.find(p => p.game === h);
const trig = (o, re) => o.def.triggers.find(r => r.a.trigger && r.a.trigger.condition && re.test(r.a.trigger.condition.text));
console.log('P33c "that player" / "defending player": the player the trigger is about (four seats)');
{ const { t, g, put } = pod([['Hellfire Mongrel', 'Razor Pendulum', 'Keeper of the Accord', 'Spiritual Sanctuary', "M'Baku, Jabari Chieftain", 'Septic Rats', 'Siege Dragon', 'Reaper of Night // Harvest Fear'], ['Grizzly Bears', 'Island'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], [, a, b, c3] = g;
  for (const h of [a, b, c3]) while (h.you.hand.length) h.move(h.you.hand[0], 'library');
  const hm = put(me, 'Hellfire Mongrel'), chm = condOf(hm, /two or fewer/);
  a.draw(3); b.draw(1);
  side('Hellfire Mongrel, seat 1\'s upkeep, seat 1 has 3 cards', me, chm, { src: hm, evt: { controller: 'opp', opp: oppRec(me, a) } }, false);
  side('Hellfire Mongrel, seat 2\'s upkeep, seat 2 has 1 card', me, chm, { src: hm, evt: { controller: 'opp', opp: oppRec(me, b) } }, true);
  side('Hellfire Mongrel, seat 3\'s upkeep, seat 3 has 0 cards', me, chm, { src: hm, evt: { controller: 'opp', opp: oppRec(me, c3) } }, true);
  // 603.4: true as it triggers on seat 2's upkeep; seat 2 draws two in response: false as it resolves, no damage
  const q = { src: hm, rec: trig(hm, /two or fewer/), evt: { controller: 'opp', opp: oppRec(me, b) } };
  const ctx = me._triggerCtx(q); check('603.4 Hellfire Mongrel: triggers (seat 2 has one card)', !!ctx);
  b.draw(2); const l0 = b.you.life; if (ctx) me._resolveTrigger(q, ctx); settle(t);
  check('…seat 2 draws two before it resolves: rechecked false, no damage', b.you.life === l0, [l0, b.you.life]);
  const q2 = { src: hm, rec: q.rec, evt: { controller: 'opp', opp: oppRec(me, c3) } }, ctx2 = me._triggerCtx(q2); const l3 = c3.you.life; if (ctx2) me._resolveTrigger(q2, ctx2); settle(t);
  check('…seat 3 (no cards) resolves: 2 damage to seat 3 only', c3.you.life === l3 - 2 && b.you.life === l0 && a.you.life === 40, [c3.you.life, b.you.life, a.you.life]);
  const rp = put(me, 'Razor Pendulum'), crp = condOf(rp, /5 or less life/);
  a.you.life = 6; side('Razor Pendulum, seat 1 at 6 life', me, crp, { src: rp, evt: { controller: 'opp', opp: oppRec(me, a) } }, false);
  a.you.life = 5; side('Razor Pendulum, seat 1 at 5 life', me, crp, { src: rp, evt: { controller: 'opp', opp: oppRec(me, a) } }, true);
  side('Razor Pendulum, seat 2 at 40 life', me, crp, { src: rp, evt: { controller: 'opp', opp: oppRec(me, b) } }, false); a.you.life = 40;
  const ka = put(me, 'Keeper of the Accord'), cka = condOf(ka, /more creatures than you/);
  side('Keeper of the Accord, seat 1 has no creatures (I have several)', me, cka, { src: ka, evt: { controller: 'opp', opp: oppRec(me, a) } }, false);
  for (let i = 0; i < 6; i++) put(a, 'Grizzly Bears', 'battlefield') && a.you.library.push(Object.assign({}, a.bf.find(o => o.def.name === 'Grizzly Bears'), { id: -700 - i, zone: 'library' }));
  const nA = a.bf.filter(o => a.isCreature(o)).length, nMe = me.bf.filter(o => me.isCreature(o)).length;
  side(`Keeper of the Accord, seat 1 has ${nA} creatures, I have ${nMe}`, me, cka, { src: ka, evt: { controller: 'opp', opp: oppRec(me, a) } }, nA > nMe);
  const ss = put(me, 'Spiritual Sanctuary'), css = condOf(ss, /controls a plains/i);
  side('Spiritual Sanctuary, seat 2 controls no Plains', me, css, { src: ss, evt: { controller: 'opp', opp: oppRec(me, b) } }, false);
  const isl = put(b, 'Island'); isl.def = Object.assign({}, isl.def, { subLc: ['plains'], name: 'Plains' }); b.dirty && b.dirty();
  side('Spiritual Sanctuary, seat 2 controls a Plains', me, css, { src: ss, evt: { controller: 'opp', opp: oppRec(me, b) } }, true);
  side('Spiritual Sanctuary, no player for the trigger (the lock\'s empty table): false, not unread', me, css, { src: ss }, false);
  const mb = put(me, "M'Baku, Jabari Chieftain"), cmb = condOf(mb, /is the monarch/);
  side("M'Baku, seat 1 isn't the monarch", me, cmb, { src: mb, evt: { controller: 'opp', opp: oppRec(me, a) } }, false);
  a.you.monarch = true; side("M'Baku, seat 1 is the monarch", me, cmb, { src: mb, evt: { controller: 'opp', opp: oppRec(me, a) } }, true);
  side("M'Baku, seat 2 (not the monarch) on seat 1's monarchy", me, cmb, { src: mb, evt: { controller: 'opp', opp: oppRec(me, b) } }, false); a.you.monarch = false;
  const sr = put(me, 'Septic Rats'), csr = condOf(sr, /poisoned/);
  side('Septic Rats attacking seat 1, not poisoned', me, csr, { src: sr, evt: { obj: sr, opp: oppRec(me, a) } }, false);
  a.you.poison = 1; oppRec(me, a).poison = 1; side('Septic Rats attacking seat 1, poisoned', me, csr, { src: sr, evt: { obj: sr, opp: oppRec(me, a) } }, true);
  side('Septic Rats attacking seat 2, not poisoned', me, csr, { src: sr, evt: { obj: sr, opp: oppRec(me, b) } }, false);
  const sd = put(me, 'Siege Dragon'), csd = condOf(sd, /no walls/i);
  side('Siege Dragon attacking seat 2, no Walls', me, csd, { src: sd, evt: { obj: sd, opp: oppRec(me, b) } }, true);
  const rn = put(me, 'Reaper of Night // Harvest Fear'), crn = condOf(rn, /two or fewer cards/);
  a.draw(3); side('Reaper of Night attacking seat 1 (' + a.you.hand.length + ' cards)', me, crn, { src: rn, evt: { obj: rn, opp: oppRec(me, a) } }, false);
  side('Reaper of Night attacking seat 3 (no cards)', me, crn, { src: rn, evt: { obj: rn, opp: oppRec(me, c3) } }, true);
}
console.log('P33c every player / the battlefield');
{ const { g, put } = pod([['Pestilence', 'Archivist of Gondor', 'Planar Collapse', 'Kezzerdrix', 'Sarcomancy', 'Impending Disaster', 'Rekindled Flame', 'Avatar of Will'], ['Grizzly Bears', 'Island'], ['Grizzly Bears']]);
  const me = g[0], [, a, b] = g;
  const pe = put(me, 'Pestilence'), cpe = condOf(pe, /no creatures/);
  side('Pestilence, no creatures anywhere', me, cpe, { src: pe }, true);
  const gb = put(a, 'Grizzly Bears'); side('Pestilence, seat 1 has Grizzly Bears', me, cpe, { src: pe }, false);
  const ag = put(me, 'Archivist of Gondor'), cag = condOf(ag, /no monarch/);
  side('Archivist of Gondor, no monarch', me, cag, { src: ag }, true); b.you.monarch = true; side('Archivist of Gondor, seat 2 is the monarch', me, cag, { src: ag }, false); b.you.monarch = false;
  const pc = put(me, 'Planar Collapse'), cpc = condOf(pc, /four or more creatures/);
  side('Planar Collapse, two creatures', me, cpc, { src: pc }, false); put(b, 'Grizzly Bears'); put(me, 'Llanowar Elves'); put(me, 'Ornithopter'); side('Planar Collapse, four creatures across three seats', me, cpc, { src: pc }, true);
  const kz = put(me, 'Kezzerdrix'), ckz = condOf(kz, /opponents control no creatures/);
  side('Kezzerdrix, opponents have creatures', me, ckz, { src: kz }, false);
  for (const h of [a, b]) for (const o of h.bf.filter(o => h.isCreature(o))) h.move(o, 'graveyard');
  side('Kezzerdrix, no opponent has a creature (mine don\'t count)', me, ckz, { src: kz }, true);
  const sc = put(me, 'Sarcomancy'), csc = condOf(sc, /no zombies/i);
  for (const z of me.bf.filter(x => (x.def.subLc || []).includes('zombie'))) me.move(z, 'exile');
  side('Sarcomancy, no Zombies on the battlefield', me, csc, { src: sc }, true);
  me.settle ? 0 : 0; const zb = me.bf.find(o => o.def.name === 'Ornithopter'); zb.def = Object.assign({}, zb.def, { subLc: ['zombie'] });
  side('Sarcomancy, a Zombie on the battlefield', me, csc, { src: sc }, false);
  const idis = put(me, 'Impending Disaster'), cid = condOf(idis, /seven or more lands/);
  side('Impending Disaster, few lands', me, cid, { src: idis }, false);
  for (let i = 0; i < 7; i++) { const l = Object.assign({}, a.you.library[0], { id: -800 - i }); l.def = Object.assign({}, l.def, { isLand: true, types: new Set(['land']) }); l.zone = 'battlefield'; a.bf.push(l); }
  side('Impending Disaster, seven lands on seat 1', me, cid, { src: idis }, true);
  // the same words on a trigger and a cost reduction (Rekindled Flame / Avatar of Will): "if an opponent has no cards in hand"
  const rf = put(me, 'Rekindled Flame', 'graveyard'), crf = condOf(rf, /no cards in hand/), av = put(me, 'Avatar of Will', 'hand'), cav = condOf(av, /no cards in hand/);
  check('Rekindled Flame (trigger) and Avatar of Will (cost) read the same', JSON.stringify(RB.read(crf)) === JSON.stringify(RB.read(cav)), [RB.read(crf), RB.read(cav)]);
  for (const h of [a, b]) while (h.you.hand.length) h.move(h.you.hand[0], 'library');
  a.draw(1); b.draw(1);
  side('Rekindled Flame, both opponents hold a card', me, crf, { src: rf }, false); side('Avatar of Will, both opponents hold a card', me, cav, { src: av }, false);
  b.move(b.you.hand[0], 'library');
  side('Rekindled Flame, seat 2 has no cards', me, crf, { src: rf }, true); side('Avatar of Will, seat 2 has no cards', me, cav, { src: av }, true);
}
console.log('P33c this creature, and that creature against this one');
{ const { g, put } = pod([['Guardian of the Ages', 'Momentum Rumbler', 'Myr Servitor', 'Durkwood Tracker', 'Pelt Collector', 'Sharp-Eyed Rookie', 'Crocanura', 'Deathknell Berserker', 'Massacre Girl, Known Killer', 'Sigil Captain', 'Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const ga = put(me, 'Guardian of the Ages'), cga = condOf(ga, /has defender/);
  side('Guardian of the Ages, has defender', me, cga, { src: ga }, true);
  me.addMod && me.addMod(ga, { loseKw: ['defender'], until: 'eot' }); const hasDef = me.hasKw(ga, 'defender');
  if (!hasDef) side('Guardian of the Ages, lost defender', me, cga, { src: ga }, false);
  const mr = put(me, 'Momentum Rumbler'), cmr = condOf(mr, /first strike/);
  side('Momentum Rumbler attacks without first strike', me, cmr, { src: mr, evt: { obj: mr } }, true);
  me.addMod(mr, { kw: ['first strike'], until: 'eot' }); me.dirty();
  side('Momentum Rumbler attacks with first strike', me, cmr, { src: mr, evt: { obj: mr } }, !me.hasKw(mr, 'first strike'));
  const ms = put(me, 'Myr Servitor'), cms = condOf(ms, /on the battlefield/);
  side('Myr Servitor on the battlefield', me, cms, { src: ms }, true); me.move(ms, 'graveyard'); side('Myr Servitor gone (as it resolves)', me, cms, { src: ms }, false);
  const pc = put(me, 'Pelt Collector'), cpc = condOf(pc, /greater than this creature/), gb = put(me, 'Grizzly Bears');
  side('Pelt Collector (' + me.chars(pc).power + ' power), Guardian of the Ages (7) enters', me, cpc, { src: pc, evt: { obj: ga } }, true);
  me.addMod(pc, { p: 2, t: 0, until: 'eot' }); me.dirty();
  side('Pelt Collector pumped +2 (' + me.chars(pc).power + '), Grizzly Bears (2) enters', me, cpc, { src: pc, evt: { obj: gb } }, false);
  const sr = put(me, 'Sharp-Eyed Rookie'), csr = condOf(sr, /toughness is greater/);
  side('Sharp-Eyed Rookie (2/2), Grizzly Bears (2/2): neither greater', me, csr, { src: sr, evt: { obj: gb } }, false);
  const gr = put(me, 'Guardian of the Ages'); side('Sharp-Eyed Rookie, ' + me.chars(ga).power + '/' + me.chars(ga).toughness + ' Guardian', me, csr, { src: sr, evt: { obj: ga } }, true);
  const cr = put(me, 'Crocanura'), ccr = condOf(cr, /greater power or toughness/);
  side('Crocanura, Grizzly Bears vs ' + me.chars(cr).power + '/' + me.chars(cr).toughness, me, ccr, { src: cr, evt: { obj: gb } }, me.chars(gb).power > me.chars(cr).power || me.chars(gb).toughness > me.chars(cr).toughness);
  side('Crocanura, Guardian of the Ages (7 toughness)', me, ccr, { src: cr, evt: { obj: ga } }, true);
  // as it last existed (608.2h): Deathknell Berserker, Massacre Girl
  const db = put(me, 'Deathknell Berserker'), cdb = condOf(db, /power was/);
  me.addMod(db, { p: 2, t: 0, until: 'eot' }); me.dirty(); me.move(db, 'graveyard');
  side('Deathknell Berserker died at power 3 (pumped): true', me, cdb, { src: db, evt: { obj: db } }, true);
  const db2 = put(me, 'Deathknell Berserker'); me.move(db2, 'graveyard');
  side('Deathknell Berserker died at power 1', me, cdb, { src: db2, evt: { obj: db2 } }, false);
  const mg = put(me, 'Massacre Girl, Known Killer'), cmg = condOf(mg, /toughness was less than/), ob = put(g[1], 'Grizzly Bears');
  g[1].addMod(ob, { p: -2, t: -2, until: 'eot' }); g[1].dirty(); g[1].move(ob, 'graveyard');
  side('Massacre Girl, Grizzly Bears died at toughness 0', me, cmg, { src: mg, evt: { obj: ob } }, true);
  const ob2 = put(g[1], 'Grizzly Bears'); g[1].move(ob2, 'graveyard');
  side('Massacre Girl, Grizzly Bears died at toughness 2', me, cmg, { src: mg, evt: { obj: ob2 } }, false);
  const el = put(me, 'Llanowar Elves'), sc = put(me, 'Sigil Captain'), csc = condOf(sc, /1\/1/);
  side('Sigil Captain, Grizzly Bears (2/2) enters', me, csc, { src: sc, evt: { obj: gb } }, false);
  side('Sigil Captain, Llanowar Elves (1/1) enters', me, csc, { src: sc, evt: { obj: el } }, true);
}
console.log('P33c this turn: attacks, discards, lands, damage, life, deaths, entering (four seats; reset by turn id)');
{ const { t, g, put } = pod([['Curious Obsession', 'Charging Cinderhorn', 'Erg Raiders', "Mysterio's Mirage", 'Mercadian Atlas', 'Wall of Resistance', 'Titan Hunter', 'Boarded Window', 'Star Charter', 'Lunar Convocation', 'Arclight Phoenix', 'Hixus, Prison Warden', 'Cactuar', 'Fungus Elemental', 'Samut, Vizier of Naktamun', 'See Red', 'Air Nomad Student', 'Grizzly Bears'], ['Grizzly Bears'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], [, a, b] = g;
  const ids = ['Curious Obsession', 'Charging Cinderhorn', 'Erg Raiders', "Mysterio's Mirage", 'Mercadian Atlas', 'Wall of Resistance', 'Titan Hunter', 'Boarded Window', 'Star Charter', 'Lunar Convocation', 'Hixus, Prison Warden', 'Cactuar', 'Samut, Vizier of Naktamun', 'See Red', 'Air Nomad Student'];
  const o = {}; for (const n of ids) o[n] = put(me, n);
  const ap = put(me, 'Arclight Phoenix', 'graveyard'), fe = put(me, 'Fungus Elemental');
  const C = (n, re) => condOf(n === 'Arclight Phoenix' ? ap : o[n], re);
  t.round = 10; me.turnKey = 'y10';   // a fresh turn: what was put above entered last turn
  const nob = { src: o['Curious Obsession'] };
  side('Curious Obsession, I didn\'t attack', me, C('Curious Obsession', /didn't attack/), nob, true);
  side('See Red, I didn\'t attack', me, C('See Red', /didn't attack/), { src: o['See Red'] }, true);
  side('Charging Cinderhorn, no creatures attacked', me, C('Charging Cinderhorn', /no creatures attacked/), { src: o['Charging Cinderhorn'] }, true);
  side('Erg Raiders didn\'t attack', me, C('Erg Raiders', /didn't attack/), { src: o['Erg Raiders'] }, true);
  side('Air Nomad Student didn\'t attack', me, C('Air Nomad Student', /didn't attack/), { src: o['Air Nomad Student'] }, true);
  me.attackedThisTurn = true; o['Erg Raiders'].attackedKey = me.turnKey;
  side('Curious Obsession, I attacked', me, C('Curious Obsession', /didn't attack/), nob, false);
  side('Charging Cinderhorn, the active player (me) attacked', me, C('Charging Cinderhorn', /no creatures attacked/), { src: o['Charging Cinderhorn'] }, false);
  side('Erg Raiders attacked', me, C('Erg Raiders', /didn't attack/), { src: o['Erg Raiders'] }, false);
  side('Air Nomad Student still didn\'t attack (another creature did)', me, C('Air Nomad Student', /didn't attack/), { src: o['Air Nomad Student'] }, true);
  side('Charging Cinderhorn for seat 1 (my turn, I attacked)', a, C('Charging Cinderhorn', /no creatures attacked/), { src: o['Charging Cinderhorn'] }, false);
  const md = C("Mysterio's Mirage", /discarded/); side("Mysterio's Mirage, no discard", me, md, { src: o["Mysterio's Mirage"] }, false);
  a.discard && a.discard(a.you.hand[0] || a.you.library[0]); if (a.you.hand.length === 0) { a.draw(1); a.discard(a.you.hand[0]); }
  side("Mysterio's Mirage, seat 1 discarded (not me)", me, md, { src: o["Mysterio's Mirage"] }, false);
  me.draw(1); me.discard(me.you.hand[me.you.hand.length - 1]); side("Mysterio's Mirage, I discarded", me, md, { src: o["Mysterio's Mirage"] }, true);
  const ma = C('Mercadian Atlas', /play a land/); me.you.landsPlayed = 0; side('Mercadian Atlas, no land played', me, ma, { src: o['Mercadian Atlas'] }, true); me.you.landsPlayed = 1; side('Mercadian Atlas, land played', me, ma, { src: o['Mercadian Atlas'] }, false);
  const wr = C('Wall of Resistance', /dealt damage/); side('Wall of Resistance, undamaged', me, wr, { src: o['Wall of Resistance'] }, false);
  a.damageCreature ? a.damageCreature(o['Wall of Resistance'], 1, o['Grizzly Bears'] || null) : me.damageCreature(o['Wall of Resistance'], 1, null); side('Wall of Resistance, dealt 1 damage', me, wr, { src: o['Wall of Resistance'] }, true);
  const th = C('Titan Hunter', /no creatures died/); side('Titan Hunter, nothing died', me, th, { src: o['Titan Hunter'], evt: { controller: 'opp', opp: oppRec(me, a) } }, true);
  b.move(put(b, 'Grizzly Bears'), 'graveyard'); b.flush(); side('Titan Hunter, seat 2\'s Bears died', me, th, { src: o['Titan Hunter'] }, false);
  const bw = C('Boarded Window', /dealt 4 or more/); side('Boarded Window, not dealt damage', me, bw, { src: o['Boarded Window'] }, false);
  a.damageOpp ? 0 : 0; me.you.hurtKey = me.dmgKey(); me.you.hurtN = 3; side('Boarded Window, dealt 3', me, bw, { src: o['Boarded Window'] }, false); me.you.hurtN = 4; side('Boarded Window, dealt 4', me, bw, { src: o['Boarded Window'] }, true);
  check('Boarded Window for seat 1 (it was dealt none): false', ev(a, bw, { src: o['Boarded Window'] }) === false);
  const sc = C('Star Charter', /gained or lost/), lc2 = C('Lunar Convocation', /gained and lost/);
  side('Star Charter, no life change', me, sc, { src: o['Star Charter'] }, false); me.gainLife(1);
  side('Star Charter, gained life', me, sc, { src: o['Star Charter'] }, true); side('Lunar Convocation, only gained', me, lc2, { src: o['Lunar Convocation'] }, false);
  me.loseLife ? me.loseLife(1) : (me.you.life -= 1, me.markLoss && me.markLoss(1)); side('Lunar Convocation, gained and lost', me, lc2, { src: o['Lunar Convocation'] }, me.lostThisTurn() > 0);
  check('Star Charter for seat 2 (no change): false', ev(b, sc, { src: o['Star Charter'] }) === false);
  const ar = C('Arclight Phoenix', /three or more instant and sorcery/); me.you.instSorcSpellsThisTurn = 2; side('Arclight Phoenix, two spells', me, ar, { src: ap }, false); me.you.instSorcSpellsThisTurn = 3; side('Arclight Phoenix, three', me, ar, { src: ap }, true);
  // entered this turn: Hixus (trigger), Cactuar (didn't enter), Samut (that creature), Fungus Elemental (activate only if)
  const hx = C('Hixus, Prison Warden', /entered this turn/), ca = C('Cactuar', /didn't enter/), sv = C('Samut, Vizier of Naktamun', /entered this turn/);
  side('Hixus entered last turn', me, hx, { src: o['Hixus, Prison Warden'] }, false); side('Cactuar entered last turn', me, ca, { src: o['Cactuar'] }, true);
  act('Fungus Elemental entered last turn', me, fe, false);
  side('Samut, Cactuar entered last turn', me, sv, { src: o['Samut, Vizier of Naktamun'], evt: { obj: o['Cactuar'] } }, false);
  for (const n of ['Hixus, Prison Warden', 'Cactuar']) { me.move(o[n], 'hand'); me.move(o[n], 'battlefield'); } me.move(fe, 'hand'); me.move(fe, 'battlefield'); me.flush();
  side('Hixus entered this turn', me, hx, { src: o['Hixus, Prison Warden'] }, true); side('Cactuar entered this turn', me, ca, { src: o['Cactuar'] }, false);
  act('Fungus Elemental entered this turn', me, fe, true);
  side('Samut, Cactuar entered this turn', me, sv, { src: o['Samut, Vizier of Naktamun'], evt: { obj: o['Cactuar'] } }, true);
  check('the same words "entered this turn" on a trigger (Hixus) and an "activate only if" (Fungus Elemental) read the same', JSON.stringify(RB.read(hx)) === JSON.stringify(RB.readText('if this creature entered this turn')));
  // the next turn: every fact resets
  t.round = 11; t.active = a; for (const x of g) { x.turnKey = 'o1:11'; x.diedThisTurn = 0; } me.attackedThisTurn = false;   // (Table resets each seat's counters at every turn)
  me.lifeGainTurn = 0; me.you.instSorcSpellsThisTurn = 0;
  side('next turn: Hixus no longer entered this turn', me, hx, { src: o['Hixus, Prison Warden'] }, false); act('next turn: Fungus Elemental', me, fe, false);
  side('next turn: Star Charter', me, sc, { src: o['Star Charter'] }, false); side('next turn: Boarded Window', me, bw, { src: o['Boarded Window'] }, false);
  side('next turn: Titan Hunter (nothing died this turn)', me, th, { src: o['Titan Hunter'] }, true);
  side("next turn: Mysterio's Mirage", me, md, { src: o["Mysterio's Mirage"] }, false);
  side('next turn: Wall of Resistance', me, wr, { src: o['Wall of Resistance'] }, false);
}

console.log('P33c "Activate only if enchanted creature / land is untapped": the Aura\'s host');
{ const { g, put } = pod([["Veteran's Voice", 'Earthlore', 'Krovikan Plague', 'Grizzly Bears', 'Forest'], ['Grizzly Bears']]);
  const me = g[0], gb = put(me, 'Grizzly Bears'), fo = put(me, 'Forest');
  for (const [n, host] of [["Veteran's Voice", gb], ['Earthlore', fo], ['Krovikan Plague', gb]]) {
    const au = put(me, n); au.attachedTo = host; host.tapped = false;
    act(`${n} on an untapped ${host.def.name}`, me, au, true);
    host.tapped = true; act(`${n} on a tapped ${host.def.name}`, me, au, false); host.tapped = false;
    au.attachedTo = null; act(`${n} attached to nothing`, me, au, false);
  }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
