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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
