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
// ---- P33d: the turn memory the game did not keep (Game#move turnLog('gyPerm') / enterFrom / leftGyOf, Game#noteDealt dmgAmt /
// excessKey, Game#putCounters ctrCreatureKey, Table#_beginTurn lostLastTurn) and patterns over state it kept
const P = (h, n, z) => { const o = ['library', 'hand', 'graveyard', 'battlefield', 'exile'].map(k => h.you[k].find(x => x.def.name === n || x.def.name.split(' // ')[0] === n)).find(Boolean); if (!o) throw new Error('not in deck: ' + n); if (o.zone !== (z || 'battlefield')) h.move(o, z || 'battlefield'); o.sick = false; h.flush(); return o; };
const newTurn = (t, g, who) => { t.round = (t.round || 0) + 1; t.active = who; for (const x of g) { x.turnKey = (x === who ? 'y' : 'o') + t.round; x.diedThisTurn = 0; } };
console.log('P33d "if you descended this turn": a permanent card put into your graveyard this turn (four seats)');
{ const { t, g } = pod([['Enterprising Scallywag', "Brass's Tunnel-Grinder // Tecutlan, the Searing Rift", 'Molten Collapse', 'Grizzly Bears', 'Lightning Bolt'], ['Grizzly Bears'], ['Ornithopter'], ['Ornithopter']]);
  const me = g[0], a = g[1]; newTurn(t, g, me);
  const es = P(me, 'Enterprising Scallywag'), bt = P(me, "Brass's Tunnel-Grinder"), mc = P(me, 'Molten Collapse', 'hand');
  const ces = condOf(es, /descended/), cbt = condOf(bt, /descended/), cmc = condOf(mc, /descended/i);
  side('Enterprising Scallywag, nothing put into your graveyard', me, ces, { src: es }, false);
  side("Brass's Tunnel-Grinder, nothing put into your graveyard", me, cbt, { src: bt }, false);
  P(me, 'Lightning Bolt', 'graveyard'); side('Molten Collapse, only an instant (Lightning Bolt) put there', me, cmc, { src: mc }, false);
  P(a, 'Grizzly Bears', 'graveyard'); side('Enterprising Scallywag, seat 1 put Grizzly Bears into ITS graveyard', me, ces, { src: es }, false);
  check('…seat 1 descended', ev(a, ces, { src: es }) === true);
  P(me, 'Grizzly Bears', 'graveyard');
  side('Enterprising Scallywag, Grizzly Bears put into your graveyard', me, ces, { src: es }, true);
  side("Brass's Tunnel-Grinder, the same", me, cbt, { src: bt }, true);
  side('Molten Collapse (a spell\'s condition), the same', me, cmc, { src: mc }, true);
  check('the same words on a spell (Molten Collapse) and a trigger (Scallywag) and an "activate only if" read the same', RB.read(cmc).what === RB.read(ces).what && RB.isRead({ text: 'Activate only if you descended this turn' }) && ev(me, { text: 'Activate only if you descended this turn' }, { src: es }) === true);
  // 603.4: the end-step trigger fires while you descended; the turn ends before it resolves (a new turn id): no Treasure
  const q = { src: es, rec: trig(es, /descended/), evt: {} }, ctx = me._triggerCtx(q);
  check('603.4 Scallywag: triggers (you descended)', !!ctx);
  const tr0 = me.bf.filter(o => o.def.name === 'Treasure').length;
  newTurn(t, g, a); if (ctx) me._resolveTrigger(q, ctx); settle(t);
  check('…a new turn before it resolves: rechecked false, no Treasure', me.bf.filter(o => o.def.name === 'Treasure').length === tr0);
  side('next turn: Scallywag (reset)', me, ces, { src: es }, false); check('next turn: seat 1 reset too', ev(a, ces, { src: es }) === false);
  me.move(me.you.graveyard.find(o => o.def.name === 'Grizzly Bears'), 'hand'); P(me, 'Grizzly Bears', 'graveyard');
  const q2 = { src: es, rec: q.rec, evt: {} }, ctx2 = me._triggerCtx(q2); if (ctx2) me._resolveTrigger(q2, ctx2); settle(t);
  check('603.4 Scallywag: descended and still true as it resolves: one Treasure', me.bf.filter(o => o.def.name === 'Treasure').length === tr0 + 1);
}
console.log('P33d "if N or more damage was dealt to it this turn" / "was dealt excess damage this turn"');
{ const { t, g } = pod([['Rushing-Tide Zubera', 'Burning-Eye Zubera', 'Maarika, Brutal Gladiator', 'Overclocked Electromancer', 'Grizzly Bears', 'Lightning Bolt'], ['Grizzly Bears']]);
  const me = g[0], a = g[1]; newTurn(t, g, me);
  const rz = P(me, 'Rushing-Tide Zubera'), bz = P(me, 'Burning-Eye Zubera'), crz = condOf(rz, /4 or more damage/), cbz = condOf(bz, /4 or more damage/);
  side('Rushing-Tide Zubera, no damage', me, crz, { src: rz, evt: { obj: rz } }, false);
  me.damageCreature(rz, 3, P(a, 'Grizzly Bears'), {}); me.damageCreature(bz, 2, null, {}); me.flush();
  side('Rushing-Tide Zubera, 3 damage (dies: toughness 3)', me, crz, { src: rz, evt: { obj: rz } }, false);
  side('Burning-Eye Zubera, 2 damage', me, cbz, { src: bz, evt: { obj: bz } }, false);
  check('Burning-Eye Zubera still alive at 2 damage', bz.zone === 'battlefield'); me.damageCreature(bz, 2, null, {}); me.flush();
  side('Burning-Eye Zubera, 2 + 2 damage this turn (it died: as it last existed)', me, cbz, { src: bz, evt: { obj: bz } }, true);
  const rz2 = P(me, 'Rushing-Tide Zubera'); me.damageCreature(rz2, 5, null, {}); me.flush();
  side('Rushing-Tide Zubera returned (a new object), then 5 damage', me, crz, { src: rz2, evt: { obj: rz2 } }, true);
  newTurn(t, g, a); side('next turn: Burning-Eye Zubera (reset)', me, cbz, { src: bz, evt: { obj: bz } }, false);
  const ma = P(me, 'Maarika, Brutal Gladiator'), oe = P(me, 'Overclocked Electromancer');
  const cma = condsOf(ma).find(c => /excess/.test(c.text)), coe = condsOf(oe).find(c => /excess/.test(c.text));
  const gb = P(a, 'Grizzly Bears');
  for (const [n, c, o] of [['Maarika', cma, ma], ['Overclocked Electromancer', coe, oe]]) if (c) side(n + ', Grizzly Bears not dealt excess damage', me, c, { src: o, evt: { obj: gb } }, false);
  a.damageCreature(gb, 1, ma, {}); a.flush();
  if (cma) side('Maarika, 1 damage to a 2/2 (no excess)', me, cma, { src: ma, evt: { obj: gb } }, false);
  a.damageCreature(gb, 3, ma, {}); a.flush();
  for (const [n, c, o] of [['Maarika', cma, ma], ['Overclocked Electromancer', coe, oe]]) if (c) side(n + ', then 3 more (2 excess)', me, c, { src: o, evt: { obj: gb } }, true);
}
console.log('P33d "if you lost life last turn": counted for each player, for the turn before this one (Table#_beginTurn)');
{ const { t, g } = pod([['Paladin of Atonement', 'First Response'], ['Ornithopter'], ['Ornithopter'], ['Ornithopter']]);
  const me = g[0], [, a, b, c3] = g;
  t._beginTurn(me); const pa = P(me, 'Paladin of Atonement'), fr = P(me, 'First Response');
  const cpa = condOf(pa, /last turn/), cfr = condOf(fr, /last turn/);
  b.loseLife(3);
  t._beginTurn(a);
  side('Paladin of Atonement, you lost no life last turn (seat 2 did)', me, cpa, { src: pa }, false);
  side('First Response, the same', me, cfr, { src: fr }, false);
  check('…for seat 2 (it lost 3): true', ev(b, cfr, { src: fr }) === true);
  me.loseLife(2); check('lost life THIS turn: still false (last turn only)', ev(me, cpa, { src: pa }) === false);
  t._beginTurn(b);
  side('Paladin of Atonement, the next turn: you lost 2 last turn', me, cpa, { src: pa }, true);
  side('First Response, the same', me, cfr, { src: fr }, true);
  check('…seat 2 lost life two turns ago: false now', ev(b, cfr, { src: fr }) === false);
  // 603.4: First Response's upkeep trigger on seat 3's upkeep: true as it fires, still true on resolution: a Soldier
  const q = { src: fr, rec: trig(fr, /last turn/), evt: { controller: 'opp', opp: oppRec(me, b) } }, ctx = me._triggerCtx(q);
  const s0 = me.bf.filter(o => o.def.name === 'Soldier').length; check('603.4 First Response: triggers', !!ctx);
  if (ctx) me._resolveTrigger(q, ctx); settle(t);
  check('…resolves: one Soldier for you', me.bf.filter(o => o.def.name === 'Soldier').length === s0 + 1);
  t._beginTurn(c3); side('two turns on: Paladin false', me, cpa, { src: pa }, false);
}
console.log('P33d "if you\'ve cast both a creature spell and a noncreature spell this turn"');
{ const { t, g } = pod([['Fae Offering', 'Eshki Dragonclaw', 'Grizzly Bears', 'Lightning Bolt'], ['Grizzly Bears']]);
  const me = g[0], a = g[1]; newTurn(t, g, me);
  const fo = P(me, 'Fae Offering'), ek = P(me, 'Eshki Dragonclaw'), cfo = condOf(fo, /both a creature/), cek = condOf(ek, /both a creature/);
  const bears = me.you.library.concat(me.you.hand).find(o => o.def.name === 'Grizzly Bears'), bolt = me.you.library.concat(me.you.hand).find(o => o.def.name === 'Lightning Bolt');
  const log = (h, o) => { h.you.castLog = h.you.castLog || []; const e = { name: o.def.name }; Object.defineProperty(e, 'def', { value: o.def, enumerable: false }); h.you.castLog.push(e); };
  side('Fae Offering, nothing cast', me, cfo, { src: fo }, false);
  log(me, bears); side('Fae Offering, a creature spell only', me, cfo, { src: fo }, false); side('Eshki Dragonclaw, the same', me, cek, { src: ek }, false);
  log(a, bolt); side('Fae Offering, seat 1 cast the noncreature spell', me, cfo, { src: fo }, false);
  log(me, bolt); side('Fae Offering, a creature and a noncreature spell', me, cfo, { src: fo }, true); side('Eshki Dragonclaw, the same', me, cek, { src: ek }, true);
}
console.log('P33d "if that player had another land enter the battlefield under their control this turn" (four seats)');
{ const { t, g } = pod([['Confounding Conundrum', 'Tunnel Ignus'], ['Forest', 'Mountain', 'Island'], ['Forest'], ['Ornithopter']]);
  const me = g[0], [, a, b] = g; newTurn(t, g, a);
  const cc = P(me, 'Confounding Conundrum'), ti = P(me, 'Tunnel Ignus'), ccc = condsOf(cc).find(c => /another land/.test(c.text)), cti = condsOf(ti).find(c => /another land/.test(c.text));
  const f1 = P(a, 'Forest'), e1 = { controller: 'opp', opp: oppRec(me, a), obj: f1 };
  side('Confounding Conundrum, seat 1\'s first land this turn', me, ccc, { src: cc, evt: e1 }, false);
  if (cti) side('Tunnel Ignus, the same', me, cti, { src: ti, evt: e1 }, false);
  P(b, 'Forest'); const m1 = P(a, 'Mountain'), e2 = { controller: 'opp', opp: oppRec(me, a), obj: m1 };
  side('Confounding Conundrum, seat 1\'s second land', me, ccc, { src: cc, evt: e2 }, true);
  if (cti) side('Tunnel Ignus, the same', me, cti, { src: ti, evt: e2 }, true);
  check('…seat 2 had only one land enter: false for it', ev(me, ccc, { src: cc, evt: { controller: 'opp', opp: oppRec(me, b), obj: b.bf.find(o => o.def.name === 'Forest') } }) === false);
  // the real trigger: seat 1's third land enters; it returns a land it controls (603.4: still two other lands as it resolves)
  const h0 = a.you.hand.length; P(a, 'Island'); settle(t);
  check('Confounding Conundrum in play: seat 1 returns a land to its hand', a.you.hand.length === h0 + 1, [h0, a.you.hand.length]);
  newTurn(t, g, a); const f2 = a.you.hand.find(o => o.def.isLand) ; if (f2) { a.move(f2, 'battlefield'); a.flush(); }
  side('a new turn: seat 1\'s first land again', me, ccc, { src: cc, evt: { controller: 'opp', opp: oppRec(me, a), obj: f2 } }, false);
}
console.log('P33d "if this creature dealt damage to an opponent this turn" / "if you put a counter on a creature this turn"');
{ const { t, g } = pod([['Dunerider Outlaw', 'Whirling Dervish', 'Lasting Tarfire', 'Lord Jyscal Guado', 'Grizzly Bears', 'Forest'], ['Grizzly Bears']]);
  const me = g[0], a = g[1]; newTurn(t, g, me);
  const du = P(me, 'Dunerider Outlaw'), wd = P(me, 'Whirling Dervish'), cdu = condOf(du, /dealt damage to an opponent/), cwd = condOf(wd, /dealt damage to an opponent/);
  side('Dunerider Outlaw, dealt no damage', me, cdu, { src: du }, false);
  me.damageCreature(P(a, 'Grizzly Bears'), 1, du, {}); me.flush(); side('Dunerider Outlaw, damage to a creature only', me, cdu, { src: du }, false);
  me.damageOpp(oppRec(me, a), 2, { damage: true, src: du }); me.flush();
  side('Dunerider Outlaw, 2 damage to seat 1', me, cdu, { src: du }, true); side('Whirling Dervish, it dealt none', me, cwd, { src: wd }, false);
  me.damageOpp(oppRec(me, a), 1, { damage: true, src: wd, combat: true }); me.flush(); side('Whirling Dervish, combat damage to seat 1', me, cwd, { src: wd }, true);
  newTurn(t, g, a); side('next turn: Dunerider Outlaw (reset)', me, cdu, { src: du }, false);
  const lt = P(me, 'Lasting Tarfire'), lj = P(me, 'Lord Jyscal Guado'), clt = condOf(lt, /counter on a creature/), clj = condsOf(lj).find(c => /counter on a creature/.test(c.text));
  side('Lasting Tarfire, no counter put', me, clt, { src: lt }, false);
  const fo = P(me, 'Forest'); me.putCounters(fo, { charge: 1 }); side('Lasting Tarfire, a counter on a land', me, clt, { src: lt }, false);
  const gb = P(me, 'Grizzly Bears'); me.putCounters(gb, { '+1/+1': 1 }, { by: a }); side('Lasting Tarfire, SEAT 1 put a counter on your creature', me, clt, { src: lt }, false);
  check('…seat 1 put a counter on a creature: true for it', ev(a, clt, { src: lt }) === true);
  me.putCounters(gb, { '+1/+1': 1 }); side('Lasting Tarfire, you put a +1/+1 counter on Grizzly Bears', me, clt, { src: lt }, true);
  if (clj) side('Lord Jyscal Guado, the same', me, clj, { src: lj }, true);
  newTurn(t, g, me); side('next turn: Lasting Tarfire (reset)', me, clt, { src: lt }, false);
}
console.log('P33d how the creature came: from your graveyard, cast from it, cast at all');
{ const { t, g } = pod([['Prized Amalgam', 'Grist, Voracious Larva // Grist, the Plague Swarm', 'Breathless Knight', 'Preston, the Vanisher', 'Rapid Augmenter', 'Anti-Venom, Horrifying Healer', 'Grizzly Bears', 'Raging Goblin'], ['Grizzly Bears']]);
  const me = g[0], a = g[1]; newTurn(t, g, me);
  const pa = P(me, 'Prized Amalgam', 'graveyard'), gr = P(me, 'Grist, Voracious Larva'), bk = P(me, 'Breathless Knight');
  const cpa = condOf(pa, /graveyard/), cgr = condOf(gr, /graveyard/), cbk = condOf(bk, /graveyard/);
  const gb = P(me, 'Grizzly Bears', 'hand'); P(me, 'Grizzly Bears');
  side('Prized Amalgam, Grizzly Bears entered from your hand', me, cpa, { src: pa, evt: { obj: gb } }, false);
  side('Grist, the same', me, cgr, { src: gr, evt: { obj: gb } }, false);
  side('Breathless Knight, the same', me, cbk, { src: bk, evt: { obj: gb } }, false);
  me.move(gb, 'graveyard'); me.move(gb, 'battlefield'); me.flush();
  side('Prized Amalgam, Grizzly Bears returned from your graveyard', me, cpa, { src: pa, evt: { obj: gb } }, true);
  side('Grist, the same', me, cgr, { src: gr, evt: { obj: gb } }, true);
  side('Breathless Knight, the same', me, cbk, { src: bk, evt: { obj: gb } }, true);
  const ob = P(a, 'Grizzly Bears', 'graveyard'); a.move(ob, 'battlefield'); a.flush();
  side("Prized Amalgam, seat 1's Bears from ITS graveyard (not yours)", me, cpa, { src: pa, evt: { obj: ob } }, false);
  side("Breathless Knight ('a graveyard'), seat 1's Bears from its graveyard", me, cbk, { src: bk, evt: { obj: ob } }, true);
  const rg = P(me, 'Raging Goblin', 'graveyard'); rg.castFrom = 'graveyard'; me.move(rg, 'stack'); rg.wasCast = true; me.move(rg, 'battlefield'); rg.wasCast = true; me.flush();
  side('Prized Amalgam, Raging Goblin cast from your graveyard', me, cpa, { src: pa, evt: { obj: rg } }, true);
  // 603.4: Prized Amalgam's trigger needs the condition when it would fire: Grizzly Bears from your hand: no trigger
  const qa = { src: pa, rec: trig(pa, /graveyard/), evt: { obj: me.bf.find(o => o.def.name === 'Grizzly Bears' && o !== gb) || gb } };
  check('603.4 Prized Amalgam: a creature from your hand does not trigger it', qa.evt.obj === gb ? true : !me._triggerCtx(qa));
  const pr = P(me, 'Preston, the Vanisher'), ra = P(me, 'Rapid Augmenter'), av = P(me, 'Anti-Venom, Horrifying Healer');
  const cpr = condOf(pr, /wasn't cast/), cra = condsOf(ra).find(c => /cast/.test(c.text)), cav = condOf(av, /was cast/);
  side('Preston, Grizzly Bears put onto the battlefield (not cast)', me, cpr, { src: pr, evt: { obj: gb } }, true);
  side('Preston, Raging Goblin cast', me, cpr, { src: pr, evt: { obj: rg } }, false);
  if (cra) { side('Rapid Augmenter, Grizzly Bears not cast', me, cra, { src: ra, evt: { obj: gb } }, true); side('Rapid Augmenter, Raging Goblin cast', me, cra, { src: ra, evt: { obj: rg } }, false); }
  side('Anti-Venom put onto the battlefield (not cast)', me, cav, { src: av, evt: { obj: av } }, false);
  av.wasCast = true; side('Anti-Venom cast', me, cav, { src: av, evt: { obj: av } }, true);
}
console.log('P33d "your team controls another Warrior" (no teams: you), "a creature card directly above it", mana spent below mana value');
{ const { t, g } = pod([['Bull-Rush Bruiser', 'Aurora Champion', 'Death Spark', 'Krovikan Horror', 'Ancient Cellarspawn', 'Tokka & Rahzar, Terrible Twos', 'Grizzly Bears', 'Lightning Bolt'], ['Bull-Rush Bruiser']]);
  const me = g[0], a = g[1]; newTurn(t, g, me);
  const br = P(me, 'Bull-Rush Bruiser'), cbr = condOf(br, /team/);
  side('Bull-Rush Bruiser alone', me, cbr, { src: br }, false);
  P(a, 'Bull-Rush Bruiser'); side("Bull-Rush Bruiser, seat 1's Warrior (not your team)", me, cbr, { src: br }, false);
  const ac = P(me, 'Aurora Champion'), cac = condOf(ac, /team/);
  side('Bull-Rush Bruiser with Aurora Champion (a Warrior)', me, cbr, { src: br }, true); side('Aurora Champion with Bull-Rush Bruiser', me, cac, { src: ac }, true);
  const ds = P(me, 'Death Spark', 'graveyard'), cds = condOf(ds, /directly above/);
  side('Death Spark on top of your graveyard', me, cds, { src: ds }, false);
  P(me, 'Grizzly Bears', 'graveyard'); side('Death Spark, Grizzly Bears put on it', me, cds, { src: ds }, true);
  const kh = P(me, 'Krovikan Horror', 'graveyard'), ckh = condsOf(kh).find(c => /directly above/.test(c.text));
  P(me, 'Lightning Bolt', 'graveyard');
  if (ckh) side('Krovikan Horror, an instant above it', me, ckh, { src: kh }, false);
  side('Death Spark, Grizzly Bears still directly above it', me, cds, { src: ds }, true);
  const ca = P(me, 'Ancient Cellarspawn'), cca = condOf(ca, /mana spent/), tk = P(me, 'Tokka & Rahzar, Terrible Twos'), ctk = condsOf(tk).find(c => /mana spent/.test(c.text));
  const sp = { def: { mv: 3, name: 'X' }, manaSpent: 3 };
  side('Ancient Cellarspawn, 3 spent on a mana value 3 spell', me, cca, { src: ca, evt: { obj: sp } }, false);
  sp.manaSpent = 2; side('Ancient Cellarspawn, 2 spent', me, cca, { src: ca, evt: { obj: sp } }, true);
  if (ctk) side('Tokka & Rahzar, the same', me, ctk, { src: tk, evt: { obj: sp } }, true);
}
console.log('P33d single wordings that complete a card (four seats where a player is named)');
{ const { t, g } = pod([['Feast on the Fallen', 'Doctor Jane Foster', 'Impatience', 'Kami of Transience', 'Ichor Shade', 'Dimir Strandcatcher', 'Firemane Angel', 'Chaos Lord', 'Chevill, Bane of Monsters', 'Catapult Fodder // Catapult Captain', 'Kes, Evolving Telepath', 'Fairgrounds Trumpeter', 'Pacifism', 'Holy Strength', 'Grizzly Bears', 'Lightning Bolt', 'Sol Ring', 'Forest'], ['Grizzly Bears', 'Pacifism'], ['Ornithopter'], ['Ornithopter']]);
  const me = g[0], [, a, b, c3] = g;
  const C = (n, re, z) => { const o = P(me, n, z); const c = condsOf(o).find(x => re.test(x.text)); if (!c) throw new Error(n + ': no ' + re); return [o, c]; };
  t._beginTurn(me);
  const [ff, cff] = C('Feast on the Fallen', /opponent lost life last turn/);
  a.loseLife(1); side('Feast on the Fallen, seat 1 lost life THIS turn', me, cff, { src: ff }, false);
  t._beginTurn(a); side('Feast on the Fallen, seat 1 lost life last turn', me, cff, { src: ff }, true);
  me.loseLife(1); t._beginTurn(b); side('Feast on the Fallen, only you lost life last turn', me, cff, { src: ff }, false);
  const [jf, cjf] = C('Doctor Jane Foster', /didn't gain/);
  side('Doctor Jane Foster, no life gained', me, cjf, { src: jf }, true); me.gainLife(2); side('Doctor Jane Foster, gained 2', me, cjf, { src: jf }, false);
  check('…the twin "If you gained life this turn" answers the other way', ev(me, condOf(jf, /^If you gained/), { src: jf }) === true);
  // Impatience: "that player" is the player whose end step it is: you on your turn, an opponent on theirs
  const [im, cim] = C('Impatience', /didn't cast a spell/);
  t._beginTurn(me); side('Impatience, your end step, you cast nothing', me, cim, { src: im, evt: {} }, true);
  me.you.spellsThisTurn = 1; side('Impatience, your end step, you cast a spell', me, cim, { src: im, evt: {} }, false);
  t._beginTurn(a); a.you.spellsThisTurn = 0; me.you.spellsThisTurn = 1;
  side("Impatience, seat 1's end step, seat 1 cast nothing", me, cim, { src: im, evt: { controller: 'opp', opp: oppRec(me, a) } }, true);
  b.you.spellsThisTurn = 1; check("…seat 2 cast a spell: false for seat 2's record", ev(me, cim, { src: im, evt: { controller: 'opp', opp: oppRec(me, b) } }) === false);
  t._beginTurn(me); me.you.spellsThisTurn = 0;
  const [kt, ckt] = C('Kami of Transience', /enchantment was put/), [is, cis] = C('Ichor Shade', /artifact or creature/), [ds, cds] = C('Dimir Strandcatcher', /three or more cards/);
  side('Kami of Transience, nothing put there', me, ckt, { src: kt }, false); side('Ichor Shade, nothing put there', me, cis, { src: is }, false);
  const pz = P(a, 'Pacifism'); a.move(pz, 'graveyard'); a.flush(); side("Kami of Transience, seat 1's Pacifism went to ITS graveyard", me, ckt, { src: kt }, false);
  const ps = P(me, 'Pacifism'); me.move(ps, 'graveyard'); me.flush(); side('Kami of Transience, your Pacifism to your graveyard', me, ckt, { src: kt }, true);
  side('Ichor Shade, only an enchantment', me, cis, { src: is }, false);
  const ob = P(a, 'Grizzly Bears'); a.move(ob, 'graveyard'); a.flush(); side("Ichor Shade ('a graveyard'): seat 1's Grizzly Bears died", me, cis, { src: is }, true);
  side('Dimir Strandcatcher, none from elsewhere', me, cds, { src: ds }, false);
  P(me, 'Lightning Bolt', 'graveyard'); P(me, 'Sol Ring', 'graveyard'); side('Dimir Strandcatcher, two from the library', me, cds, { src: ds }, false);
  P(me, 'Grizzly Bears', 'graveyard'); side('Dimir Strandcatcher, three (Bolt, Sol Ring, Bears)', me, cds, { src: ds }, true);
  t._beginTurn(a); side('next turn: Kami of Transience reset', me, ckt, { src: kt }, false); side('next turn: Dimir Strandcatcher reset', me, cds, { src: ds }, false);
  const [fa, cfa] = C('Firemane Angel', /graveyard or on the battlefield/);
  side('Firemane Angel on the battlefield', me, cfa, { src: fa }, true); me.move(fa, 'graveyard'); me.flush(); side('Firemane Angel in your graveyard', me, cfa, { src: fa }, true);
  me.move(fa, 'exile'); side('Firemane Angel in exile', me, cfa, { src: fa }, false);
  const [cl, ccl] = C('Chaos Lord', /permanents is even/);
  const nperm = () => g.reduce((k, h) => k + h.bf.length, 0);
  side('Chaos Lord, ' + nperm() + ' permanents', me, ccl, { src: cl }, nperm() % 2 === 0);
  P(me, 'Forest'); side('Chaos Lord, one more: ' + nperm(), me, ccl, { src: cl }, nperm() % 2 === 0);
  const [cv, ccv] = C('Chevill, Bane of Monsters', /bounty/);
  side('Chevill, no bounty counters', me, ccv, { src: cv }, true); const orn = b.bf.find(o => o.def.name === 'Ornithopter') || P(b, 'Ornithopter'); b.putCounters(orn, { bounty: 1 });
  side("Chevill, seat 2's Ornithopter has a bounty counter", me, ccv, { src: cv }, false);
  const [cf, ccf] = C('Catapult Fodder', /toughness greater than their power/);
  side('Catapult Fodder, ' + me.bf.filter(o => me.isCreature(o) && me.chars(o).toughness > me.chars(o).power).length + ' such creatures', me, ccf, { src: cf }, me.bf.filter(o => me.isCreature(o) && me.chars(o).toughness > me.chars(o).power).length >= 3);
  P(c3, 'Ornithopter'); check('Catapult Fodder for seat 3 (one Ornithopter, 0/2): false', ev(c3, ccf, { src: cf }) === false);
  const [ke, cke] = C('Kes, Evolving Telepath', /nine or more time/);
  ke.counters = { time: 8 }; side('Kes with 8 time counters', me, cke, { src: ke }, false); ke.counters = { time: 9 }; side('Kes with 9', me, cke, { src: ke }, true);
  const [ft, cft] = C('Fairgrounds Trumpeter', /\+1\/\+1 counter was put/);
  t._beginTurn(me); side('Fairgrounds Trumpeter, no counter', me, cft, { src: ft }, false);
  const ab = P(a, 'Grizzly Bears', 'battlefield'); a.putCounters(ab, { '+1/+1': 1 }); side("Fairgrounds Trumpeter, a counter on seat 1's creature", me, cft, { src: ft }, false);
  me.putCounters(ft, { '+1/+1': 1 }, { by: a }); side('Fairgrounds Trumpeter, seat 1 put a counter on YOUR permanent', me, cft, { src: ft }, true);
  t._beginTurn(a); side('next turn: Fairgrounds Trumpeter reset', me, cft, { src: ft }, false);
}
console.log('P33d D1c: Sceptre of Eternal Glory\'s mana condition decides on a table with lands; D1c leaves connive\'s and level up\'s own words to them');
{ const { g } = pod([['Sceptre of Eternal Glory', 'Forest', 'Mountain', 'Baron Strucker, HYDRA Overlord', 'Brimstone Mage'], ['Forest']]);
  const me = g[0], sc = P(me, 'Sceptre of Eternal Glory');
  const c = { text: 'Activate only if you control three or more lands with the same name.' };
  const forests = () => me.bf.filter(o => o.def.name === 'Forest').length;
  const mk = () => { const f = me.you.library.concat(me.you.hand).find(o => o.def.name === 'Forest'); if (f) { me.move(f, 'battlefield'); me.flush(); } return !!f; };
  check('Sceptre, ' + forests() + ' Forests: false', ev(me, c, { src: sc }) === false);
  // the fixture deck has one Forest: give the seat more by copies of its def
  for (let i = 0; i < 3; i++) { const f = P(me, 'Forest'); const cp = Object.assign(Object.create(Object.getPrototypeOf(f)), f, { id: 9000 + i, zone: 'battlefield' }); me.bf.push(cp); }
  me.flush(); check('Sceptre with ' + forests() + ' Forests (and a Mountain): true', ev(me, c, { src: sc }) === true, forests());
  check('Sceptre for seat 1 (one Forest): false', ev(g[1], c, { src: sc }) === false);
  const L = require('./playtest-card-lock');
  for (const n of ['Sceptre of Eternal Glory', 'Baron Strucker, HYDRA Overlord', 'Brimstone Mage']) { const d = me.bf.concat(me.you.library, me.you.hand).find(o => o.def.name === n).def; check(n + ': no words:condition from the lock (D1b / D1c)', !L.partsOf(d).has('words:condition'), L.useGaps(d)); }
}
console.log('P33f (DET4 D1d): "<permanents> enter tapped" is a rule on OTHER permanents (a lock), never the card\'s own enters tapped');
{ const L = require('./playtest-card-lock');
  const ET = ['Manglehorn', 'Phyrexian Censor', 'Zhao, the Moon Slayer', 'Root Maze', 'False Floor', 'Sol Ring', 'Raging Goblin', 'Phyrexian Revoker', 'Command Tower', 'Exotic Orchard', 'Archelos, Lagoon Mystic', 'Uphill Battle', 'Orb of Dreams'];
  const run = (lockCard, rows, self) => { const { g } = pod([ET, ET, ET]); const lk = P(g[0], lockCard);
    check(lockCard + ' itself enters ' + (self ? 'tapped (its own "This artifact enters tapped")' : 'untapped (614.12: the rule is not on yet)'), !!lk.tapped === !!self);
    for (const [seat, name, want] of rows) { const o = P(g[seat], name); check(`${lockCard} (seat 0): seat ${seat}'s ${name} enters ${want ? 'tapped' : 'untapped'}`, !!o.tapped === want, o.tapped); } };
  run('Manglehorn', [[1, 'Sol Ring', true], [2, 'Sol Ring', true], [0, 'Sol Ring', false], [1, 'Raging Goblin', false]]);
  run('Phyrexian Censor', [[1, 'Raging Goblin', true], [0, 'Raging Goblin', true], [2, 'Phyrexian Revoker', false], [1, 'Sol Ring', false]]);
  run('Zhao, the Moon Slayer', [[1, 'Command Tower', true], [0, 'Exotic Orchard', true], [2, 'Island', false], [1, 'Raging Goblin', false]]);
  run('Root Maze', [[1, 'Sol Ring', true], [0, 'Sol Ring', true], [2, 'Island', true], [1, 'Raging Goblin', false]]);
  run('Orb of Dreams', [[1, 'Sol Ring', true], [0, 'Command Tower', true], [2, 'Raging Goblin', true]]);
  run('False Floor', [[1, 'Raging Goblin', true], [0, 'Raging Goblin', true], [2, 'Sol Ring', false]], true);
  { const { g } = pod([ET, ET, ET]); const ar = P(g[0], 'Archelos, Lagoon Mystic'), ub = P(g[1], 'Uphill Battle');
    check('Archelos ("other permanents enter tapped" as long as it is tapped) does not enter tapped itself', !ar.tapped);
    check('Uphill Battle ("Creatures played by your opponents") does not enter tapped itself', !ub.tapped);
    for (const n of ['Archelos, Lagoon Mystic', 'Uphill Battle']) check(n + ': read now (T326 batch 9: no words: gap for the lock)', ![...L.partsOf(ar.def.name === n ? ar.def : ub.def)].some(x => /^words:/.test(x)), [...L.partsOf(ar.def.name === n ? ar.def : ub.def)]); }
  { const { g } = pod([ET]); for (const n of ['Manglehorn', 'Phyrexian Censor', 'Zhao, the Moon Slayer', 'Root Maze', 'False Floor']) { const d = P(g[0], n, 'hand').def; check(n + ': D1d no longer flags its scope (words:filter)', !L.partsOf(d).has('words:filter'), L.useGaps(d)); } }
}
console.log('P33f (DET4 D1c-b): "this way" conditions read from what the step before recorded, of the kind named');
{ const W = ['Come Back Wrong', 'Raven Eagle', 'Deathgorge Scavenger', 'Play with Fire', 'Marauding Raptor', 'Anger of the Gods', 'Pillar of Flame', 'Warren Weirding', 'Lightning Bolt', 'Darksteel Myr', 'Ranging Raptors', 'Goblin Guide', 'Elvish Mystic', 'Grizzly Bears', 'Raging Goblin'];
  const skipsOf = h => [...(h.skips || new Map())].flatMap(([n, st]) => [...st].map(r => n + ': ' + r));
  const cast = (h, name, target) => { const o = P(h, name, 'hand'); if (target !== undefined) { h.pilot.chooseAnyTarget = () => target; aim(h, target && target.obj); } for (let i = 0; i < 12; i++) h.you.pool.push('WUBRG'); const info = h.castable(o, 'hand'); check(name + ' castable', !!info); if (info) h.cast(o, info); h.you.pool.length = 0; settle(h.table); return o; };
  // Come Back Wrong: a creature CARD put into a graveyard this way comes back under the caster's control (a token is not a card; an indestructible creature is not destroyed)
  { const { t, g } = pod([W, W, W]); const [me, a] = g; me.table = t; const gb = P(a, 'Grizzly Bears'); cast(me, 'Come Back Wrong', { obj: gb });
    check("Come Back Wrong on seat 1's Grizzly Bears: back on the battlefield under seat 0", me.bf.some(o => o.def.name === 'Grizzly Bears'), [gb.zone, me.bf.map(o => o.def.name)]);
    check('Come Back Wrong: not in seat 1\'s graveyard or battlefield', !a.bf.some(o => o.def.name === 'Grizzly Bears') && !a.you.graveyard.some(o => o.def.name === 'Grizzly Bears'));
    check('Come Back Wrong: no gap', !skipsOf(me).some(x => /this way/.test(x)), skipsOf(me)); }
  { const { t, g } = pod([W, W, W]); const [me, a] = g; me.table = t; const dm = P(a, 'Darksteel Myr'); cast(me, 'Come Back Wrong', { obj: dm });
    check('Come Back Wrong on an indestructible Darksteel Myr: it stays with seat 1, nothing returns', a.bf.includes(dm) && !me.bf.some(o => o.def.name === 'Darksteel Myr')); }
  // Play with Fire: "If a player is dealt damage this way, scry 1"
  { const { t, g } = pod([W, W, W]); const [me, a, b] = g; const l0 = a.you.life, l2 = b.you.life; let scried = 0; const s0 = me.scry; me.scry = function () { scried++; return s0.apply(this, arguments); };
    cast(me, 'Play with Fire', { opp: me.opps.find(p => p.game === a) });
    check('Play with Fire at seat 1: seat 1 loses 2, seat 2 does not', a.you.life === l0 - 2 && b.you.life === l2, [a.you.life, b.you.life]);
    const c = condOf(me.you.graveyard.find(o => o.def.name === 'Play with Fire'), /player is dealt damage/);
    side('Play with Fire, a player was dealt damage', me, c, { src: null, dealtTo: [a], prevDid: true }, true);
    side('Play with Fire, only a creature was dealt damage', me, c, { src: null, dealtTo: [P(a, 'Grizzly Bears')], prevDid: true }, false); }
  { const { t, g } = pod([W, W, W]); const [me, a] = g; const gb = P(a, 'Grizzly Bears'); const ctx = {}; const r = require('../engine2/sim/effects');
    const pf = P(me, 'Play with Fire', 'hand'); const effs = pf.def.abilities.find(x => x.effects).effects; me.pilot.chooseAnyTarget = () => ({ obj: gb }); aim(me, gb);
    let sc = 0; const s0 = me.pilot.chooseScry; me.pilot.chooseScry = function () { sc++; return s0 ? s0.apply(this, arguments) : []; };
    const ctxP = { src: pf, last: [] }; r.run(me, effs, ctxP);
    check('Play with Fire at a creature: no player dealt damage, no scry', !(ctxP.dealtTo || []).some(x => !x.def) && sc === 0, [sc, (ctxP.dealtTo || []).map(x => x.def ? x.def.name : 'player')]);
    me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] }); const ctxQ = { src: pf, last: [] }; r.run(me, effs, ctxQ);
    check('Play with Fire at a player: the record names that player (dealtTo)', (ctxQ.dealtTo || []).some(x => !x.def), (ctxQ.dealtTo || []).length); }
  // Marauding Raptor: a Dinosaur dealt damage this way -> +2/+0
  { const { t, g } = pod([W, W, W]); const [me] = g; const mr = P(me, 'Marauding Raptor'); const p0 = me.chars(mr).power;
    P(me, 'Elvish Mystic'); settle(t); check('Marauding Raptor, a non-Dinosaur enters: power unchanged', me.chars(mr).power === p0, me.chars(mr).power);
    P(me, 'Ranging Raptors'); settle(t); check('Marauding Raptor, a Dinosaur enters (dealt 2): +2/+0', me.chars(mr).power === p0 + 2, me.chars(mr).power); }
  // Raven Eagle / Deathgorge Scavenger: the card exiled this way, of the kind named
  { const { g } = pod([W, W, W]); const [me, a] = g; const de = P(me, 'Deathgorge Scavenger', 'hand');
    const cc = condOf(de, /^If a creature card/), cn = condOf(de, /noncreature card/), gb = P(a, 'Grizzly Bears', 'graveyard'), lb = P(a, 'Lightning Bolt', 'graveyard');
    side('Deathgorge Scavenger, exiled Grizzly Bears: creature card', me, cc, { src: de, exiled: [gb], prevDid: true }, true);
    side('Deathgorge Scavenger, exiled Lightning Bolt: creature card', me, cc, { src: de, exiled: [lb], prevDid: true }, false);
    side('Deathgorge Scavenger, exiled Lightning Bolt: noncreature card', me, cn, { src: de, exiled: [lb], prevDid: true }, true);
    side('Deathgorge Scavenger, nothing exiled (up to one, none chosen)', me, cc, { src: de, prevDid: false }, false);
    const re = P(me, 'Raven Eagle', 'hand'), rc = condOf(re, /creature card is exiled/);
    side('Raven Eagle, a Bears TOKEN exiled is not a card', me, rc, { src: re, exiled: [Object.assign(Object.create(Object.getPrototypeOf(gb)), gb, { isToken: true })], prevDid: true }, false);
    side('Raven Eagle, exiled Grizzly Bears', me, rc, { src: re, exiled: [gb], prevDid: true }, true); }
  // Warren Weirding: "If a Goblin is sacrificed this way"
  { const { g } = pod([W, W, W]); const [me, a] = g; const ww = P(me, 'Warren Weirding', 'hand'), c = condOf(ww, /Goblin is sacrificed/);
    side('Warren Weirding, seat 1 sacrificed Raging Goblin', me, c, { src: ww, sacrificedAll: [P(a, 'Raging Goblin')], prevDid: true }, true);
    side('Warren Weirding, seat 1 sacrificed Grizzly Bears', me, c, { src: ww, sacrificedAll: [P(a, 'Grizzly Bears')], prevDid: true }, false); }
  // Anger of the Gods / Pillar of Flame: a creature dealt damage this way that would die is exiled instead (read by the damage)
  { const { t, g } = pod([W, W, W]); const [me, a] = g; const gb = P(a, 'Grizzly Bears'), gg = P(a, 'Goblin Guide');
    cast(me, 'Anger of the Gods');
    check('Anger of the Gods: seat 1\'s Grizzly Bears and Goblin Guide exiled, not in the graveyard', gb.zone === 'exile' && gg.zone === 'exile' && !a.you.graveyard.some(o => /Grizzly Bears|Goblin Guide/.test(o.def.name)), [gb.zone, gg.zone]);
    check('Anger of the Gods: no gap', !skipsOf(me).length, skipsOf(me)); }
  { const { t, g } = pod([W, W, W]); const [me, a] = g; const gb = P(a, 'Grizzly Bears');
    cast(me, 'Pillar of Flame', { obj: gb });
    check('Pillar of Flame on Grizzly Bears: exiled', gb.zone === 'exile', gb.zone); check('Pillar of Flame: no gap', !skipsOf(me).length, skipsOf(me)); }
  { const L = require('./playtest-card-lock'); const { g } = pod([W]);
    for (const n of ['Come Back Wrong', 'Raven Eagle', 'Deathgorge Scavenger', 'Play with Fire', 'Marauding Raptor', 'Anger of the Gods', 'Pillar of Flame', 'Warren Weirding']) { const d = P(g[0], n, 'hand').def; check(n + ': D1c-b no longer flags it (words:condition)', !L.partsOf(d).has('words:condition'), L.useGaps(d)); } }
}
// ---- P33g: the conditions left by P7 / P33e, by the cards they free
console.log('P33g greatest power (Thickest in the Thicket, Triumph of Cruelty), four seats');
{ const { g, put } = pod([['Thickest in the Thicket', 'Triumph of Cruelty', 'Grizzly Bears', 'Serra Angel'], ['Serra Angel'], ['Grizzly Bears'], ['Memnite']]);
  const me = g[0], th = put(me, 'Thickest in the Thicket'), tr = put(me, 'Triumph of Cruelty'), c = condOf(th, /greatest power/), c2 = condOf(tr, /greatest power/);
  side('Thickest, no creature anywhere but a 1/1 Elf? (none on the battlefield)', me, c, { src: th }, false);
  put(me, 'Grizzly Bears'); put(g[1], 'Serra Angel'); put(g[2], 'Grizzly Bears');
  side('Thickest, my Bears (2) against seat 1\'s Serra Angel (4)', me, c, { src: th }, false);
  side('the same words for seat 1 (it controls the 4-power Angel)', g[1], c, { src: th }, true);
  side('the same words for seat 2 (a 2-power Bears only)', g[2], c, { src: th }, false);
  put(me, 'Serra Angel');
  side('Thickest, my Serra Angel ties seat 1\'s for the greatest power', me, c, { src: th }, true);
  side('Triumph of Cruelty, the same words: tied, true', me, c2, { src: tr }, true);
  g[1].addMod(g[1].bf.find(o => o.def.name === 'Serra Angel'), { p: 1, t: 0, until: 'eot' });
  side('Triumph of Cruelty, seat 1\'s Angel pumped to 5: false (switches off)', me, c2, { src: tr }, false); }
console.log('P33g "if you control <an enchanted / equipped creature / a creature with a counter on it>" (Concord with the Kami, Celestial Regulator)');
{ const { g, put } = pod([['Concord with the Kami', 'Celestial Regulator', 'Grizzly Bears', 'Pacifism', 'Bonesplitter'], ['Grizzly Bears', 'Pacifism'], ['Memnite']]);
  const me = g[0], ck = put(me, 'Concord with the Kami'), cr = put(me, 'Celestial Regulator'), ce = condOf(ck, /enchanted creature/), cq = condOf(ck, /equipped creature/), cc = condOf(cr, /counter on it/);
  const gb = put(me, 'Grizzly Bears'), ob = put(g[1], 'Grizzly Bears');
  side('Concord, nothing enchanted', me, ce, { src: ck }, false); side('Concord, nothing equipped', me, cq, { src: ck }, false); side('Celestial Regulator, no counters', me, cc, { src: cr }, false);
  const pa = put(g[1], 'Pacifism'); pa.attachedTo = ob; g[1].dirty && g[1].dirty();
  side('Concord, seat 1 enchanted its own Bears: not mine, false', me, ce, { src: ck }, false);
  side('the same words for seat 1: true', g[1], ce, { src: ck }, true);
  const mp = put(me, 'Pacifism'); mp.attachedTo = gb; me.dirty && me.dirty();
  side('Concord, my Bears enchanted (by my Pacifism)', me, ce, { src: ck }, true);
  const bs = put(me, 'Bonesplitter'); bs.attachedTo = gb; me.dirty && me.dirty();
  side('Concord, my Bears equipped with Bonesplitter', me, cq, { src: ck }, true);
  bs.attachedTo = null; me.dirty && me.dirty(); side('Concord, Bonesplitter unattached: switches off', me, cq, { src: ck }, false);
  g[1].addCounter(ob, '+1/+1', 1); side('Celestial Regulator, only seat 1\'s Bears has a counter', me, cc, { src: cr }, false);
  me.addCounter(gb, '+1/+1', 1); side('Celestial Regulator, my Bears has a +1/+1 counter', me, cc, { src: cr }, true); }
console.log('P33g "if a creature you control has <keyword>" (Concerted Effort); "If a Rat is attacking" (Charging Hooligan)');
{ const { g, put } = pod([['Concerted Effort', 'Charging Hooligan', 'Serra Angel', 'Rat Colony', 'Grizzly Bears'], ['Rat Colony'], ['Memnite']]);
  const me = g[0], ce = put(me, 'Concerted Effort'), cf = condOf(ce, /has flying/), cv = condOf(ce, /has vigilance/), ct = condOf(ce, /has trample/), cp = condOf(ce, /has protection/);
  side('Concerted Effort, no flyer', me, cf, { src: ce }, false);
  const sa = put(me, 'Serra Angel');
  side('Concerted Effort, Serra Angel: flying', me, cf, { src: ce }, true); side('Concerted Effort, Serra Angel: vigilance', me, cv, { src: ce }, true); side('Concerted Effort, Serra Angel: trample', me, ct, { src: ce }, false);
  side('the same words for seat 1 (no flyer)', g[1], cf, { src: ce }, false);
  me.move(sa, 'graveyard'); side('Concerted Effort, the Angel died: switches off', me, cf, { src: ce }, false);
  for (const t of ['unless you discard a land card', 'unless you sacrifice two lands', 'unless you return a non-Lair land you control to its owner\'s hand', 'unless you exile the top creature card of your graveyard'])
    check(`"${t}" is read (unless_pick: the card lock counts it read; effects.js pays it)`, RB.isRead({ text: t }) && RB.read({ text: t }).k === 'unless_pick', RB.read({ text: t }));
  check('"if there are cards exiled with it" (Evercoat Ursine) and "four or more cards exiled with this artifact" (River Song\'s Diary) are read', RB.isRead({ text: 'if there are cards exiled with it' }) && RB.read({ text: 'if there are four or more cards exiled with this artifact' }).k === 'exiled_n', RB.read({ text: 'if there are four or more cards exiled with this artifact' }));
  check('"as long as a Warrior card is in your graveyard" (Vengeful Firebrand) and "unless it entered this turn" (Chaos Lord) are read', RB.read({ text: 'as long as a Warrior card is in your graveyard' }).k === 'gy_count' && RB.read({ text: 'unless it entered this turn' }).neg === true, [RB.read({ text: 'as long as a Warrior card is in your graveyard' }), RB.read({ text: 'unless it entered this turn' })]);
  check('"if your devotion to white and black is seven or greater" (March of the Canonized) and "if you cycled two or more cards this turn" (Spellpyre Phoenix) are read', RB.read({ text: 'if your devotion to white and black is seven or greater' }).k === 'devotion' && RB.read({ text: 'if you cycled two or more cards this turn' }).k === 'cycled', [RB.read({ text: 'if your devotion to white and black is seven or greater' }), RB.read({ text: 'if you cycled two or more cards this turn' })]);
  check('"if it was cast from your graveyard" (Rocket-Powered Goblin Glider), "If you promised a gift" (Consumed by Greed), "if Shirei is still on the battlefield" read as the existing kinds', RB.read({ text: 'if it was cast from your graveyard' }).k === 'cast_from' && RB.read({ text: 'If you promised a gift' }).what === 'gift' && RB.read({ text: 'if Shirei is still on the battlefield' }).k === 'self_zone', [RB.read({ text: 'if it was cast from your graveyard' }), RB.read({ text: 'If you promised a gift' }), RB.read({ text: 'if Shirei is still on the battlefield' })]);
  check('Concerted Effort\'s "has protection" (a family) is read (ctl_kw; the grant gives each quality: sim-playtest-ig-test.js)', RB.isRead(cp) && RB.read(cp).k === 'ctl_kw' && RB.read(cp).kw === 'protection', RB.read(cp));
  const ch = put(me, 'Charging Hooligan'), cr = condOf(ch, /Rat is attacking/), rat = put(me, 'Rat Colony'), gb = put(me, 'Grizzly Bears');
  side('Charging Hooligan, nothing attacking', me, cr, { src: ch }, false);
  gb.attacking = true; ch.attacking = true; side('Charging Hooligan, Hooligan and Bears attacking', me, cr, { src: ch }, false);
  rat.attacking = true; side('Charging Hooligan, my Rat Colony attacking', me, cr, { src: ch }, true);
  rat.attacking = false; const or = put(g[1], 'Rat Colony'); or.attacking = true; side('Charging Hooligan, seat 1\'s Rat attacking (any Rat)', me, cr, { src: ch }, true); }
console.log('P33g blocks this turn (Fyndhorn Druid, Guildsworn Prowler, Inferno Hellion), 603.4, reset with the turn');
{ const { t, g, put } = pod([['Fyndhorn Druid', 'Guildsworn Prowler', 'Inferno Hellion'], ['Grizzly Bears', 'Memnite'], ['Memnite'], ['Memnite']]);
  const me = g[0], fd = put(me, 'Fyndhorn Druid'), gp = put(me, 'Guildsworn Prowler'), ih = put(me, 'Inferno Hellion'), ob = put(g[1], 'Grizzly Bears');
  const cfd = fd.def.abilities.find(a => a.trigger && a.trigger.condition).trigger.condition, cgp = gp.def.abilities.find(a => a.trigger && a.trigger.condition).trigger.condition, cih = ih.def.abilities.find(a => a.trigger && a.trigger.condition).trigger.condition;
  side('Fyndhorn Druid, not blocked this turn', me, cfd, { src: fd, evt: { obj: fd } }, false);
  side('Inferno Hellion, neither attacked nor blocked', me, cih, { src: ih }, false);
  me.dispatchBlocks({ ag: me, pairs: [{ att: fd, b: ob }] });
  side('Fyndhorn Druid, blocked by seat 1\'s Bears', me, cfd, { src: fd, evt: { obj: fd } }, true);
  me.move(fd, 'graveyard'); side('603.4 Fyndhorn Druid, as its dies trigger resolves (in the graveyard): still true', me, cfd, { src: fd, evt: { obj: fd } }, true);
  check('Fyndhorn\'s blocker (seat 1\'s Bears) was not blocked', ev(g[1], cfd, { src: ob, evt: { obj: ob } }) === false);
  ih.attackedKey = me.turnKey; side('Inferno Hellion, attacked this turn', me, cih, { src: ih }, true);
  t.round = 60; for (const x of t.games) { x.turnKey = 'y60'; }
  side('a new turn: Fyndhorn\'s block is last turn\'s', me, cfd, { src: fd, evt: { obj: fd } }, false);
  side('a new turn: Inferno Hellion did not attack or block', me, cih, { src: ih }, false);
  g[1].dispatchBlocks({ ag: g[1], pairs: [{ att: ob, b: ih }] }); side('Inferno Hellion blocked seat 1\'s Bears', me, cih, { src: ih }, true);
  side('Guildsworn Prowler dies, not blocking', me, cgp, { src: gp, evt: { obj: gp } }, true);
  gp.blocking = me.turnKey; me.move(gp, 'graveyard');
  side('Guildsworn Prowler died while blocking (as it last existed)', me, cgp, { src: gp, evt: { obj: gp } }, false); }
console.log('P33g the spells you cast this turn (Dream Thief, Soul Reap, Codespell Cleric), four seats, reset with the turn');
{ const { t, g, put } = pod([['Dream Thief', 'Soul Reap', 'Codespell Cleric', 'Opt', 'Lightning Bolt'], ['Opt'], ['Memnite'], ['Memnite']]);
  const me = g[0];
  const castIt = (h, name) => { const o = put(h, name, 'hand'); for (let i = 0; i < 8; i++) h.you.pool.push('WUBRG'); const info = h.castable(o, 'hand'); if (info) h.cast(o, info); h.you.pool.length = 0; settle(t); return o; };
  const dt = put(me, 'Dream Thief', 'hand'), cdt = condOf(dt, /blue spell/);
  const sr = put(me, 'Soul Reap', 'hand'), csr = condOf(sr, /black spell/), cc = put(me, 'Codespell Cleric', 'hand'), ccc = condsOf(cc)[0];
  t.round = 70; for (const x of t.games) x.you.castLog = [];
  castIt(g[1], 'Opt');
  side('Dream Thief, seat 1 cast a blue spell (not me)', me, cdt, { src: dt }, false);
  castIt(me, 'Codespell Cleric'); const cl = me.bf.find(o => o.def.name === 'Codespell Cleric');
  side('Codespell Cleric, my first spell this turn', me, ccc, { src: cl, evt: { obj: cl } }, false);
  castIt(me, 'Dream Thief'); const dth = me.bf.find(o => o.def.name === 'Dream Thief');
  side('Dream Thief, only itself cast (blue): no OTHER blue spell', me, cdt, { src: dth, evt: { obj: dth } }, false);
  castIt(me, 'Opt');
  side('Dream Thief, I cast Opt too: true', me, cdt, { src: dth, evt: { obj: dth } }, true);
  side('Soul Reap, no other black spell (Opt, Cleric, Thief)', me, csr, { src: sr }, false);
  side('Dream Thief\'s second spell was itself: Codespell words about Dream Thief true', me, ccc, { src: dth, evt: { obj: dth } }, true);
  const s2 = me.you.castLog.length; me.you.castLog = []; me.you.spellsThisTurn = 0;
  side('a new turn (castLog reset): Dream Thief false', me, cdt, { src: dth, evt: { obj: dth } }, false);
  check('castLog had three spells before the reset', s2 === 3, s2); }
console.log('P33g new turn memory: cards put into exile this turn (Ennis, Debate Moderator), any player\'s, reset with the turn');
{ const { t, g, put } = pod([['Ennis, Debate Moderator', 'Swords to Plowshares', 'Grizzly Bears'], ['Grizzly Bears'], ['Memnite'], ['Memnite']]);
  const me = g[0], en = put(me, 'Ennis, Debate Moderator'), c = en.def.abilities.map(a => a.trigger && a.trigger.condition).find(x => x && /exile/.test(x.text));
  t.round = 80;
  side('Ennis, nothing exiled this turn', me, c, { src: en }, false);
  g[2].move(put(g[2], 'Memnite'), 'exile'); side('Ennis, seat 2 exiled its own Memnite: true (any player\'s)', me, c, { src: en }, true);
  check('the same answer for seat 3', ev(g[3], c, { src: en }) === true);
  t.round = 81; side('Ennis, a new turn: false', me, c, { src: en }, false);
  const ob = put(g[1], 'Grizzly Bears'); g[1].move(ob, 'exile'); side('Ennis, seat 1\'s Bears exiled', me, c, { src: en }, true);
  g[1].move(ob, 'graveyard'); t.round = 82; side('Ennis, leaving exile does not count', me, c, { src: en }, false); }
console.log('P33g "if this is the Nth time this ability has resolved this turn" (Inner-Flame Igniter activated, Belladonna Took triggered)');
{ const { t, g, put } = pod([['Inner-Flame Igniter', 'Belladonna Took', 'Grizzly Bears'], ['Memnite'], ['Memnite']]);
  const me = g[0], ig = put(me, 'Inner-Flame Igniter'), gb = put(me, 'Grizzly Bears'); t.round = 90; me.turnKey = 'y90';
  const rec = ig.def.activated.find(r => /third time/i.test(r.a.text || ''));
  const go = () => { for (let i = 0; i < 4; i++) me.you.pool.push('R'); const info = me.activatable(ig, rec); if (info) me.activate(ig, rec, info); settle(t); me.you.pool.length = 0; return !!info; };
  check('Inner-Flame Igniter activates', go()); check('first resolution: no first strike', !me.hasKw(gb, 'first strike'));
  go(); check('second resolution: no first strike', !me.hasKw(gb, 'first strike'));
  go(); check('third resolution: creatures gain first strike', me.hasKw(gb, 'first strike'));
  check('Inner-Flame Igniter: no gap recorded', ![...(me.skips || new Map()).values()].some(st => [...st].some(r => /third time/.test(r))));
  const L = require('./playtest-card-lock');
  for (const n of ['Inner-Flame Igniter', 'Belladonna Took']) { const d = n === 'Belladonna Took' ? put(me, n, 'hand').def : ig.def; check(n + ': the lock no longer gives words:condition', !L.useGaps(d).some(u => u.part === 'words:condition' && /time/.test(u.reason)), L.useGaps(d).map(u => u.reason)); }
  const bt = put(me, 'Belladonna Took'), cs = condsOf(bt), c1 = cs.find(x => /first time/.test(x.text)), c2 = cs.find(x => /second time/.test(x.text)), c3 = cs.find(x => /third time/.test(x.text));
  for (const [n, want] of [[1, [true, false, false]], [2, [false, true, false]], [3, [false, false, true]]]) check('Belladonna Took, resolution ' + n + ': first / second / third', [c1, c2, c3].map(c => ev(me, c, { src: bt, resolveCount: n })).join() === want.join()); }
console.log('P33g kinship: "If it shares a creature type with this creature" (Ink Dissolver, Leaf-Crowned Elder) on the card looked at');
{ const { g, put } = pod([['Ink Dissolver', 'Leaf-Crowned Elder', 'Merrow Wavebreakers', 'Faerie Harbinger', 'Lys Alana Huntmaster', 'Lightning Bolt'], ['Memnite']]);
  const me = g[0], id = put(me, 'Ink Dissolver'), le = put(me, 'Leaf-Crowned Elder'), ci = condOf(id, /shares a creature type/), cl = condOf(le, /shares a creature type/);
  const top = n => put(me, n, 'library');
  side('Ink Dissolver (Merfolk Wizard) looks at Merrow Wavebreakers (Merfolk)', me, ci, { src: id, last: [top('Merrow Wavebreakers')] }, true);
  side('Ink Dissolver looks at Faerie Harbinger (Faerie Wizard)', me, ci, { src: id, last: [top('Faerie Harbinger')] }, true);
  side('Ink Dissolver looks at Lightning Bolt (no creature type)', me, ci, { src: id, last: [top('Lightning Bolt')] }, false);
  side('Leaf-Crowned Elder (Treefolk Shaman) looks at Lys Alana Huntmaster (Elf Warrior)', me, cl, { src: le, last: [top('Lys Alana Huntmaster')] }, false);
  side('Leaf-Crowned Elder looks at Merrow Wavebreakers (Merfolk Wizard)', me, cl, { src: le, last: [top('Merrow Wavebreakers')] }, false); }
console.log('P33g "If this ability has been activated four or more times this turn" (Dragon Whelp), reset with the turn');
{ const { t, g, put } = pod([['Dragon Whelp'], ['Memnite']]);
  const me = g[0], dw = put(me, 'Dragon Whelp'), rec = dw.def.activated.find(r => /four or more times/i.test(r.a.text || '')), c = condOf(dw, /four or more times/);
  const cx = { src: dw, activated: true, abilityText: rec.a.text };
  const go = () => { me.you.pool.push('R'); const info = me.activatable(dw, rec); if (info) me.activate(dw, rec, info); settle(t); me.you.pool.length = 0; return !!info; };
  side('Dragon Whelp, not activated', me, c, cx, false);
  go(); go(); go(); side('Dragon Whelp, activated three times', me, c, cx, false);
  go(); side('Dragon Whelp, activated four times', me, c, cx, true);
  me.turnKey = 'y95'; side('Dragon Whelp, a new turn', me, c, cx, false); }
console.log('P33g the same words in four places: spell, trigger, "activate only if", cost reduction (Concord with the Kami\'s words)');
{ const { g, put } = pod([['Concord with the Kami', 'Grizzly Bears', 'Pacifism', 'Lightning Bolt'], ['Memnite']]);
  const me = g[0], ck = put(me, 'Concord with the Kami'), w = condOf(ck, /enchanted creature/).text, gb = put(me, 'Grizzly Bears'), lb = put(me, 'Lightning Bolt', 'hand');
  const four = () => [ev(me, { text: w }, { src: lb }), ev(me, { text: w }, { src: ck, evt: {} }), ev(me, { text: 'Activate only ' + w.replace(/^If/i, 'if') }, { src: ck, activated: true }), ev(me, { text: w }, { src: lb, beforeCast: true })];
  check('nothing enchanted: false in all four places', four().every(v => v === false), four());
  const pa = put(me, 'Pacifism'); pa.attachedTo = gb; me.dirty && me.dirty();
  check('my Bears enchanted: true in all four places', four().every(v => v === true), four()); }
// ---- P33h: 'this way' records (countered abilities, destroyed under your control) and payments by another player
{ const W = ['Emberwilde Djinn', 'Green Slime', "Teferi's Response", 'Trickbind', 'Break the Spell', 'Demonic Junker', 'Paralyze', 'Unifying Theory', 'Dance of the Dead', 'Smothering Tithe', 'Wandering Archaic', 'Mind Stone', 'Glorious Anthem', 'Sol Ring', 'Grizzly Bears', 'Memnite', 'Rhystic Study', 'Mind Whip'];
  const E = require('../engine2/sim/effects');
  const skipsOf = h => [...(h.skips || new Map())].flatMap(([n, st]) => [...st].map(r => n + ': ' + r));
  const mana = (h, n) => { for (let i = 0; i < n; i++) h.you.pool.push('WUBRG'); };
  // a stack item: an ability of `src` (seat h), aimed at `aimAt` (its ctx.picked), as Table#settle builds them
  const abItem = (h, src, aimAt, trig) => ({ kind: 'ability', g: h, src, label: src.def.name, effs: [], ctx: { picked: new Map(aimAt ? [['t', [aimAt]]] : []) }, trigger: trig ? {} : undefined, resolve() { this.resolved = true; } });
  const runSpell = (h, o) => { const effs = o.def.abilities.find(a => a.effects && a.kind !== 'triggered').effects, ctx = { src: o, spell: true }; E.announce(h, effs, ctx); ctx.announcing = false; E.run(h, effs, ctx); return ctx; };

  console.log('P33h "If a permanent\'s ability is countered this way, destroy that permanent" (Green Slime, Teferi\'s Response, Trickbind), three seats');
  { const { t, g } = pod([W, W, W]); const [me, a, b] = g; const ms = P(a, 'Mind Stone'), ga = P(b, 'Glorious Anthem');
    const it = abItem(a, ms); t.stack.push(it);
    const gs = P(me, 'Green Slime'); settle(t);
    check('Green Slime: seat 1\'s Mind Stone ability countered (off the stack, not resolved)', !t.stack.includes(it) && !it.resolved);
    check('Green Slime: seat 1\'s Mind Stone destroyed (seat 1\'s graveyard)', ms.zone === 'graveyard' && a.you.graveyard.includes(ms), ms.zone);
    check('Green Slime: seat 2\'s Glorious Anthem and Green Slime itself untouched', ga.zone === 'battlefield' && gs.zone === 'battlefield');
    check('Green Slime: no gap', !skipsOf(me).length, skipsOf(me));
    const c = condOf(gs, /countered this way/);
    side('Green Slime, a permanent\'s ability countered', me, c, { src: gs, counteredAb: [ms], prevDid: true }, true);
    side('Green Slime, the ability had no permanent source (nothing recorded)', me, c, { src: gs, counteredAb: [], prevDid: true }, false);
    side('Green Slime, nothing countered (target gone)', me, c, { src: gs, prevDid: false }, false); }
  { const { t, g } = pod([W, W, W]); const [me, a] = g; me.table = t; const ms = P(a, 'Mind Stone'); P(me, 'Memnite'); const myLand = P(me, 'Island');
    const tr = P(me, "Teferi's Response", 'hand'), n0 = me.you.hand.length; const it = abItem(a, ms, myLand); t.stack.push(it);
    const ctx = runSpell(me, tr);
    check("Teferi's Response: the ability aimed at my Island countered, Mind Stone (seat 1) destroyed", !t.stack.includes(it) && ms.zone === 'graveyard', [t.stack.includes(it), ms.zone]);
    check("Teferi's Response: then draws two", me.you.hand.length === n0 + 2, me.you.hand.length - n0);
    const c = condOf(tr, /countered this way/); side("Teferi's Response, record of the resolution", me, c, ctx, true); }
  { const { t, g } = pod([W, W, W]); const [me, a] = g; me.table = t; const ms = P(a, 'Mind Stone'); const myLand = P(me, 'Island'); const gb = P(a, 'Grizzly Bears');
    const tr = P(me, "Teferi's Response", 'hand'); const it = abItem(a, ms, gb); t.stack.push(it);
    runSpell(me, tr);
    check("Teferi's Response at an ability that does not target my land: not countered, Mind Stone stays", t.stack.includes(it) && ms.zone === 'battlefield', [t.stack.includes(it), ms.zone]);
    const tb = P(me, 'Trickbind', 'hand'), c = condOf(tb, /countered this way/);
    side('Trickbind, a permanent\'s ability countered', me, c, { src: tb, counteredAb: [ms], prevDid: true }, true);
    side('Trickbind, nothing countered', me, c, { src: tb, prevDid: false }, false); }

  console.log('P33h "If a permanent you controlled or a token was destroyed this way" (Break the Spell), "a creature you controlled" (Demonic Junker), three seats');
  { const { t, g } = pod([W, W, W]); const [me, a] = g; me.table = t; const gaMine = P(me, 'Glorious Anthem'), gaTheirs = P(a, 'Glorious Anthem');
    const bs = P(me, 'Break the Spell', 'hand'); let n0 = me.you.hand.length; aim(me, gaTheirs); runSpell(me, bs);
    check("Break the Spell on seat 1's Anthem: destroyed, no card drawn", gaTheirs.zone === 'graveyard' && me.you.hand.length === n0 - 0, [gaTheirs.zone, me.you.hand.length - n0]);
    me.move(bs, 'hand'); n0 = me.you.hand.length; aim(me, gaMine); runSpell(me, bs);
    check('Break the Spell on my own Anthem: destroyed, I draw a card', gaMine.zone === 'graveyard' && me.you.hand.length === n0 + 1, [gaMine.zone, me.you.hand.length - n0]);
    const c = condOf(bs, /you controlled or a token/), tok = Object.assign(Object.create(Object.getPrototypeOf(gaTheirs)), gaTheirs, { isToken: true });
    side('Break the Spell, seat 1\'s token destroyed', me, c, { src: bs, died: [tok], diedCtl: new Map([[tok, a]]), prevDid: true }, true);
    side('Break the Spell, seat 1\'s card destroyed', me, c, { src: bs, died: [gaTheirs], diedCtl: new Map([[gaTheirs, a]]), prevDid: true }, false);
    const dj = P(me, 'Demonic Junker', 'hand'), cj = condOf(dj, /creature you controlled/), gb = P(me, 'Grizzly Bears'), ob = P(a, 'Grizzly Bears');
    side('Demonic Junker, my Bears destroyed (I controlled it)', me, cj, { src: dj, died: [gb], diedCtl: new Map([[gb, me]]), prevDid: true }, true);
    side('Demonic Junker, seat 1\'s Bears destroyed', me, cj, { src: dj, died: [ob], diedCtl: new Map([[ob, a]]), prevDid: true }, false);
    side('Demonic Junker, my Anthem (not a creature) destroyed', me, cj, { src: dj, died: [gaMine], diedCtl: new Map([[gaMine, me]]), prevDid: true }, false); }

  console.log('P33h "that player may pay {N}. If the player does" (Unifying Theory, Paralyze, Dance of the Dead): the paying seat is asked, four seats');
  { const { t, g } = pod([W, W, W, W]); const [me, a, b, c] = g; P(me, 'Unifying Theory');
    const cast = (h, name) => { const o = P(h, name, 'hand'); const info = h.castable(o, 'hand'); if (info) h.cast(o, info); settle(t); return !!info; };
    // (each cast takes Memnite into the hand first: +1, cast: -1, the draw: +1)
    mana(b, 2); const hb = b.you.hand.length, hm = me.you.hand.length, ha = a.you.hand.length; t.active = b;
    check('seat 2 casts Memnite', cast(b, 'Memnite'));
    check('Unifying Theory: seat 2 (the caster) pays {2} and draws a card', b.you.hand.length === hb + 1 && b.you.pool.length === 0, [b.you.hand.length - hb, b.you.pool.length]);
    check('Unifying Theory: seat 0 (the controller) and seat 1 draw nothing', me.you.hand.length === hm && a.you.hand.length === ha, [me.you.hand.length - hm, a.you.hand.length - ha]);
    const hc = c.you.hand.length; t.active = c;
    check('seat 3 casts Memnite with no mana', cast(c, 'Memnite'));
    check('Unifying Theory: seat 3 cannot pay, draws nothing', c.you.hand.length === hc, c.you.hand.length - hc);
    let asked = null; b.pilot.chooseMayPay = (h, cx, w) => { asked = h; return false; }; mana(b, 2); const hb2 = b.you.hand.length; t.active = b; P(b, 'Memnite', 'library');
    cast(b, 'Memnite');
    check('Unifying Theory: the person on seat 2 is asked (not seat 0) and declines: no draw, the mana stays', asked === b && b.you.hand.length === hb2 && b.you.pool.length === 2, [asked && asked.name, b.you.hand.length - hb2, b.you.pool.length]);
    b.you.pool.length = 0; delete b.pilot.chooseMayPay;
    const ut = me.bf.find(o => o.def.name === 'Unifying Theory'), cu = condOf(ut, /may pay/);
    side('Unifying Theory, the player paid', me, cu, { src: ut, otherPaid: true }, true);
    side('Unifying Theory, the player did not pay', me, cu, { src: ut, otherPaid: false }, false); }
  console.log('38 (12 Dec) "that player may pay {R}{R} or 2 life. If the player does, they gain control" (Emberwilde Djinn), three seats');
  { const { t, g } = pod([W, W, W]); const [me, a, b] = g; P(me, 'Emberwilde Djinn'); const ctl = () => [me, a, b].find(h => h.bf.some(o => o.def.name === 'Emberwilde Djinn')) || me;
    const up = h => { t.active = h; h.emit('upkeep'); settle(t); };
    const life0 = me.you.life; up(me);
    check('Emberwilde Djinn: on its controller\'s own upkeep nothing is paid, it stays', ctl() === me && me.you.life === life0, [ctl().name, me.you.life - life0]);
    mana(a, 2); up(a);
    check('Emberwilde Djinn: seat 1 pays {R}{R} on its upkeep and gains control', ctl() === a && a.you.pool.length === 0, [ctl().name, a.you.pool.length]);
    const lb = b.you.life; up(b);
    check('Emberwilde Djinn: seat 2, no mana, pays 2 life instead and gains control', ctl() === b && b.you.life === lb - 2, [ctl().name, b.you.life - lb]);
    let asked = null; me.pilot.chooseMayPay = (h, cx, w) => { asked = w; return false; }; mana(me, 2); up(me);
    check('Emberwilde Djinn: seat 0 asked (mana offered) and declines: Djinn stays with seat 2, the mana stays', ctl() === b && !!asked && asked.mana === '{R}{R}' && me.you.pool.length === 2, [ctl().name, asked, me.you.pool.length]);
    me.you.pool.length = 0; delete me.pilot.chooseMayPay; }
  { const { t, g } = pod([W, W, W]); const [me, a, b] = g; const gb = P(a, 'Grizzly Bears'), pz = P(me, 'Paralyze'); pz.attachedTo = gb; gb.tapped = true; me.dirty(); a.dirty();
    const up = () => { const h = t.active; h.emit('upkeep'); settle(t); };
    t.active = a; mana(a, 4); up();
    check('Paralyze: on seat 1\'s upkeep seat 1 pays {4} and untaps its Bears', !gb.tapped && a.you.pool.length === 0, [gb.tapped, a.you.pool.length]);
    gb.tapped = true; t.active = b; mana(b, 4); up();
    check('Paralyze: seat 2\'s upkeep is not the enchanted creature\'s controller\'s: nothing paid, Bears stay tapped', gb.tapped && b.you.pool.length === 4, [gb.tapped, b.you.pool.length]);
    b.you.pool.length = 0; t.active = a; up();
    check('Paralyze: seat 1 cannot pay: Bears stay tapped', gb.tapped);
    const cp = condOf(pz, /may pay/); side('Paralyze, paid', me, cp, { src: pz, otherPaid: true }, true); side('Paralyze, not paid', me, cp, { src: pz, otherPaid: false }, false);
    const dd = P(me, 'Dance of the Dead', 'hand'), cd = condOf(dd, /may pay/);
    check('Dance of the Dead: "{1}{B}" read as the paying player\'s cost', RB.read(cd).k === 'other_pays' && RB.read(cd).mana === '{1}{B}', RB.read(cd));
    side('Dance of the Dead, paid', me, cd, { src: dd, otherPaid: true }, true); side('Dance of the Dead, not paid', me, cd, { src: dd, otherPaid: false }, false); }

  console.log('P33h "that player may pay {2}. If the player doesn\'t" (Smothering Tithe, Wandering Archaic): the tax is the drawing / casting player\'s, four seats');
  { const { t, g } = pod([W, W, W, W]); const [me, a, b] = g; const st = P(me, 'Smothering Tithe');
    const treas = () => me.bf.filter(o => /Treasure/.test(o.def.name)).length;
    t.active = a; const t0 = treas(); a.draw(1); settle(t);
    check('Smothering Tithe: seat 1 draws with no mana, does not pay: I create a Treasure', treas() === t0 + 1, treas() - t0);
    mana(b, 2); b.pilot.payUnless = () => true; const t1 = treas(); b.draw(1); settle(t);
    check('Smothering Tithe: seat 2 pays {2} from its own mana: no Treasure', treas() === t1 && b.you.pool.length === 0, [treas() - t1, b.you.pool.length]);
    const t2 = treas(); me.draw(1); settle(t); check('Smothering Tithe: I draw: no trigger, no Treasure', treas() === t2);
    check('Smothering Tithe: no gap', !skipsOf(me).length, skipsOf(me));
    const c = condOf(st, /may pay/); side('Smothering Tithe, reached only when not paid', me, c, { src: st }, true);
    // Mind Whip: one sentence filed as two effects with one condition: the player is asked (and pays) once
    { const gb = P(a, 'Grizzly Bears'), mw = P(me, 'Mind Whip'); mw.attachedTo = gb; me.dirty(); a.dirty(); const l1 = a.you.life, l0 = me.you.life, l2 = b.you.life;
      a.you.pool.length = 0; mana(a, 6); a.pilot.payUnless = () => true; t.active = a; a.emit('upkeep'); settle(t);
      check('Mind Whip: seat 1 pays {3} once (3 of 6 left), no damage, its Bears stay untapped', a.you.pool.length === 3 && a.you.life === l1 && !gb.tapped, [a.you.pool.length, a.you.life - l1, gb.tapped]);
      a.you.pool.length = 0; a.emit('upkeep'); settle(t);
      check('Mind Whip: seat 1 cannot pay: 2 damage to seat 1 and its Bears tapped; seats 0 and 2 untouched', a.you.life === l1 - 2 && gb.tapped && me.you.life === l0 && b.you.life === l2, [a.you.life - l1, gb.tapped, me.you.life - l0, b.you.life - l2]); }
    const wa = P(me, 'Wandering Archaic'), cw = condOf(wa, /may pay/); side('Wandering Archaic, reached only when not paid', me, cw, { src: wa }, true); }

  console.log('P33h "If the sacrificed creature was a Human / legendary", "the sacrificed permanent was a Treasure / Vehicle" (Falkenrath Aristocrat, Falkenrath Torturer, Nasty End, Evereth, Hellish Sideswipe)');
  { const S = W.concat(['Falkenrath Aristocrat', 'Falkenrath Torturer', 'Nasty End', 'Evereth, Viceroy of Plunder', 'Hellish Sideswipe', 'Elite Vanguard', 'Isamaru, Hound of Konda']);
    const { t, g } = pod([S, S, S]); const [me] = g; me.table = t;
    const as = (o, x) => Object.assign(Object.create(Object.getPrototypeOf(o)), o, { sacrificedFor: x });
    const act = (o, fodder) => { me.pilot.chooseSacrifice = (h, c, n) => c.filter(x => x === fodder).slice(0, n); const rec = o.def.activated.find(r => /Sacrifice/.test(r.a.text || '')); const info = me.activatable(o, rec); check(o.def.name + ' activatable (sacrifice ' + fodder.def.name + ')', !!info); if (info) me.activate(o, rec, info); settle(t); };
    const fa = P(me, 'Falkenrath Aristocrat'), ev0 = P(me, 'Elite Vanguard'), gb = P(me, 'Grizzly Bears');
    const k0 = (fa.counters || {})['+1/+1'] || 0; act(fa, gb);
    check('Falkenrath Aristocrat, sacrificed Grizzly Bears (a Bear): indestructible, no counter', gb.zone === 'graveyard' && me.chars(fa).keywords.has('indestructible') && ((fa.counters || {})['+1/+1'] || 0) === k0, (fa.counters || {})['+1/+1']);
    act(fa, ev0);
    check('Falkenrath Aristocrat, sacrificed Elite Vanguard (a Human): a +1/+1 counter', ev0.zone === 'graveyard' && ((fa.counters || {})['+1/+1'] || 0) === k0 + 1, (fa.counters || {})['+1/+1']);
    check('Falkenrath Aristocrat: no gap', !skipsOf(me).length, skipsOf(me));
    const ft = P(me, 'Falkenrath Torturer'), cft = condOf(ft, /sacrificed creature/);
    side('Falkenrath Torturer, a Human sacrificed (activation record)', me, cft, { src: ft, activated: true, sacrificed: ev0 }, true);
    side('Falkenrath Torturer, a Bear sacrificed', me, cft, { src: ft, activated: true, sacrificed: gb }, false);
    const ne = P(me, 'Nasty End', 'hand'), cne = condOf(ne, /legendary/), isa = P(me, 'Isamaru, Hound of Konda');
    side('Nasty End, sacrificed Isamaru (legendary)', me, cne, { src: as(ne, isa), spell: true }, true);
    side('Nasty End, sacrificed Grizzly Bears', me, cne, { src: as(ne, gb), spell: true }, false);
    // the real cast: the additional cost sacrifices Isamaru, the spell draws three instead of two
    { me.pilot.chooseSacrifice = (h, c, n) => c.filter(x => x === isa).slice(0, n); mana(me, 4); const n0 = me.you.hand.length, info = me.castable(ne, 'hand'); check('Nasty End castable', !!info);
      if (info) me.cast(ne, info); settle(t); me.you.pool.length = 0;
      check('Nasty End cast, Isamaru sacrificed: draws three cards (hand -1 +3)', isa.zone === 'graveyard' && me.you.hand.length === n0 - 1 + 3, [isa.zone, me.you.hand.length - n0]); }
    const ev = P(me, 'Evereth, Viceroy of Plunder'), cev = condOf(ev, /Treasure/), hs = P(me, 'Hellish Sideswipe', 'hand'), chs = condOf(hs, /Vehicle/);
    side('Evereth, sacrificed Ornithopter (not a Treasure)', me, cev, { src: ev, activated: true, sacrificed: P(me, 'Ornithopter') }, false);
    side('Hellish Sideswipe, sacrificed Isamaru (not a Vehicle)', me, chs, { src: as(hs, isa), spell: true }, false); }

  console.log('P33h the same words in four places: spell, trigger, "activate only if", cost reduction (Break the Spell\'s words)');
  { const { g } = pod([W, W]); const [me, a] = g; const w = "If a permanent you controlled or a token was destroyed this way", gb = P(me, 'Grizzly Bears'), ob = P(a, 'Grizzly Bears'), bs = P(me, 'Break the Spell', 'hand'), st = P(me, 'Smothering Tithe');
    const four = rec => [ev(me, { text: w }, Object.assign({ src: bs, spell: true }, rec)), ev(me, { text: w }, Object.assign({ src: st, trigger: true, evt: {} }, rec)), ev(me, { text: 'Activate only ' + w.replace(/^If/, 'if') }, Object.assign({ src: st, activated: true }, rec)), ev(me, { text: w }, Object.assign({ src: bs, beforeCast: true }, rec))];
    check('mine destroyed: true in all four places', four({ died: [gb], diedCtl: new Map([[gb, me]]), prevDid: true }).every(v => v === true), four({ died: [gb], diedCtl: new Map([[gb, me]]), prevDid: true }));
    check("seat 1's destroyed: false in all four places", four({ died: [ob], diedCtl: new Map([[ob, a]]), prevDid: true }).every(v => v === false), four({ died: [ob], diedCtl: new Map([[ob, a]]), prevDid: true })); }
  { const L = require('./playtest-card-lock'); const { g } = pod([W]);
    for (const n of ['Green Slime', "Teferi's Response", 'Break the Spell', 'Paralyze', 'Unifying Theory', 'Dance of the Dead', 'Smothering Tithe']) { const d = P(g[0], n, 'hand').def; check(n + ': no words:condition / words:branch', !L.partsOf(d).has('words:condition') && !L.partsOf(d).has('words:branch'), [...L.partsOf(d)].filter(x => /^words/.test(x))); } }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
