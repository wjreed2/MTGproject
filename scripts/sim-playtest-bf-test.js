#!/usr/bin/env node
'use strict';
// engine2/sim (BF): the owner's Ms. Bumbleflower deck, card by card. Each card that was blocked or only "unproven" in the strict deck check
// is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no DB;
// `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-bf.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F_hasSub = require('../engine2/sim/filter').hasSub;
const fx = require('./fixtures/playtest-cards-bf.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const named = (g, n) => g.bf.filter(o => o.def.name === n || o.def.name.split(' // ')[0] === n);
const tokens = (g, n) => g.bf.filter(o => o.isToken && o.def.name === n);
const logOf = g => g.log.map(l => l.text || String(l));
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
const castFrom = (g, put, name, mode) => { const o = put(g, name, 'hand'); const info = g.castable(o, mode || 'hand'); if (info) { g.cast(o, info); g.flush(); } return { o, info }; };
const activate = (t, g, o, k) => { const rec = o.def.activated[k || 0]; const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); g.flush(); t.run(); } return info; };

console.log("module: BF (Ms. Bumbleflower deck)");
const top = (g, names) => { for (const n of names.slice().reverse()) { const o = g.you.library.find(x => x.def.name === n && !x._topped); if (!o) throw new Error('not in library: ' + n); o._topped = true; g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); } };

const turnOf = (t, h) => { t.round = (t.round || 1) + 1; t._beginTurn(h); };       // a new turn begins at the table for h (no steps run)
const lib = g => g.you.library.length;

// ───────────────────────────── Bilbo's Gambit ─────────────────────────────
console.log('Bilbo\'s Gambit — "Gift a Treasure (…) Return target spell to its owner\'s hand. If the gift was promised, players can\'t cast spells this turn."');
for (const promise of [false, true]) {
  const { t, g, put } = pod([["Bilbo's Gambit", 'Plains x3', 'Opt'], ['Hill Giant', 'Lightning Bolt'], ['Opt']]);
  const me = g[0], op = g[1], p3 = g[2];
  put(me, 'Plains'); put(me, 'Plains'); put(me, 'Island');
  for (let i = 0; i < 8; i++) put(op, 'Mountain');
  put(p3, 'Island');
  check(`(${promise ? 'promised' : 'no gift'}) nothing skipped`, !skipsOf(me, "Bilbo's Gambit").length, skipsOf(me, "Bilbo's Gambit"));
  const giant = put(op, 'Hill Giant', 'hand'), bolt = put(op, 'Lightning Bolt', 'hand'), myOpt = put(me, 'Opt', 'hand'), p3Opt = put(p3, 'Opt', 'hand');
  const gam = put(me, "Bilbo's Gambit", 'hand');
  me.pilot.chooseGift = () => promise;
  me.pilot.respond = (h, v) => v.top && v.top.g !== h && gam.zone === 'hand' ? { obj: gam, info: h.castable(gam, 'hand'), aim: v.top } : null;
  t.active = op;
  op.cast(giant, op.castable(giant, 'hand')); op.flush(); t.run && t.run();
  const log = logOf(me).join('\n'), treasures = op.bf.filter(o => o.def.name === 'Treasure').length;
  check('Hill Giant (the target spell) is returned to its owner\'s hand: not countered, never on the battlefield', giant.zone === 'hand' && op.you.hand.includes(giant) && !named(op, 'Hill Giant').length && !/Hill Giant is countered/.test(log), giant.zone);
  check("Bilbo's Gambit goes to its owner's graveyard", gam.zone === 'graveyard', gam.zone);
  if (!promise) {
    check('no gift: no Treasure for anyone', !treasures && !g.some(h => h.bf.some(o => o.def.name === 'Treasure')));
    check('no gift: players can still cast spells this turn (the opponent can cast Hill Giant again, Lightning Bolt; I can cast Opt)', !!op.castable(giant, 'hand') && !!op.castable(bolt, 'hand') && !!me.castable(myOpt, 'hand'));
  } else {
    check('promised: the promised opponent creates exactly one Treasure (an artifact token with a mana ability)', treasures === 1 && op.bf.find(o => o.def.name === 'Treasure').def.types.has('artifact') && !me.bf.some(o => o.def.name === 'Treasure') && !p3.bf.some(o => o.def.name === 'Treasure'), treasures);
    check('…the gift comes before the spell is returned (702.174j)', log.indexOf('gift:') >= 0 && log.indexOf('gift:') < log.indexOf('returns to its owner\'s hand'), log.split('\n').filter(l => /gift|returns/.test(l)));
    check('…players can\'t cast spells this turn: the opponent (Hill Giant again, Lightning Bolt), me (Opt), the third player (Opt)', !op.castable(giant, 'hand') && !op.castable(bolt, 'hand') && !me.castable(myOpt, 'hand') && !p3.castable(p3Opt, 'hand'));
    turnOf(t, p3);
    check('…next turn spells can be cast again', !!p3.castable(p3Opt, 'hand'));
  }
}
{
  // the AI promises the gift only on another player's turn
  const { t, g, put } = pod([["Bilbo's Gambit", 'Plains x3'], ['Hill Giant']]);
  const me = g[0], gam = put(me, "Bilbo's Gambit", 'hand'), giant = put(g[1], 'Hill Giant', 'hand');
  const aim = { kind: 'spell', obj: giant, g: g[1] };
  t.active = me; check('AI: no gift promised on its own turn (stopping all spells this turn would stop its own)', me.pilot.chooseGift(me, gam, { aim }) === false);
  t.active = g[1]; check('AI: on an opponent\'s turn, at their spell, the gift is promised (their spell can\'t be cast again this turn)', me.pilot.chooseGift(me, gam, { aim }) === true);
}

// ───────────────────────────── Wear Down ─────────────────────────────
console.log('Wear Down — "Gift a card (…they draw a card before its other effects.) Destroy target artifact or enchantment. If the gift was promised, instead destroy two target artifacts and/or enchantments."');
for (const promise of [false, true]) {
  const { t, g, put } = pod([['Wear Down', 'Forest x3'], ['Fellwar Stone', 'Omniscience', 'Sol Ring', 'Hill Giant'], []]);
  const me = g[0], op = g[1]; put(me, 'Forest'); put(me, 'Forest');
  const stone = put(op, 'Fellwar Stone'), omni = put(op, 'Omniscience'), giant = put(op, 'Hill Giant');
  check(`(${promise ? 'promised' : 'no gift'}) nothing skipped`, !skipsOf(me, 'Wear Down').length, skipsOf(me, 'Wear Down'));
  me.pilot.chooseGift = () => promise;
  const lo = lib(op), l2 = lib(g[2]), lm = lib(me);
  const { o } = castFrom(me, put, 'Wear Down'); t.run && t.run();
  const log = logOf(me).join('\n');
  if (!promise) {
    check('no gift: exactly one target artifact or enchantment is destroyed; the creature is untouched', [stone, omni].filter(x => x.zone === 'graveyard').length === 1 && giant.zone === 'battlefield', [stone.zone, omni.zone]);
    check('no gift: nobody draws', lib(op) === lo && lib(g[2]) === l2 && lib(me) === lm - 1);
  } else {
    check('promised: the artifact AND the enchantment (two targets, "and/or") are destroyed; the creature is untouched', stone.zone === 'graveyard' && omni.zone === 'graveyard' && giant.zone === 'battlefield', [stone.zone, omni.zone]);
    check('…the promised opponent draws exactly one card, before the destruction (702.174j)', lo - lib(op) === 1 && log.indexOf('gift:') < log.indexOf('destroy'), lo - lib(op));
    check('…no one else draws', lib(g[2]) === l2 && lib(me) === lm - 1);
  }
  check('Wear Down goes to the graveyard', o.zone === 'graveyard', o.zone);
}
{
  // promised, one of the two targets gone before it resolves: the other is still destroyed (608.2b)
  const { t, g, put } = pod([['Wear Down', 'Forest x3'], ['Fellwar Stone', 'Sol Ring']]);
  const me = g[0], op = g[1]; put(me, 'Forest'); put(me, 'Forest');
  const stone = put(op, 'Fellwar Stone'), ring = put(op, 'Sol Ring');
  me.pilot.chooseGift = () => true;
  const wd = put(me, 'Wear Down', 'hand');
  t.running = true; me.cast(wd, me.castable(wd, 'hand')); me.flush();
  op.move(ring, 'hand'); op.flush();
  t.running = false; t.run();
  check('promised, Sol Ring bounced in response: Fellwar Stone is still destroyed', stone.zone === 'graveyard' && ring.zone === 'hand', [stone.zone, ring.zone]);
}

// ───────────────────────────── Perch Protection ─────────────────────────────
console.log('Perch Protection — "Gift an extra turn (…they take an extra turn after this one.) Create four 2/2 blue Bird creature tokens with flying. If the gift was promised, all permanents you control phase out, and until your next turn, your life total can\'t change and you gain protection from everything. Exile Perch Protection."');
{
  const { t, g, put } = pod([['Perch Protection', 'Plains x6', 'Hill Giant'], ['Hill Giant'], []]);
  const me = g[0]; for (let i = 0; i < 6; i++) put(me, 'Plains');
  const hg = put(me, 'Hill Giant');
  me.pilot.chooseGift = () => false;
  check('nothing skipped (no "not modelled" gift record left)', !skipsOf(me, 'Perch Protection').length, skipsOf(me, 'Perch Protection'));
  const { o } = castFrom(me, put, 'Perch Protection'); t.run && t.run();
  const birds = me.bf.filter(x => x.isToken && x.def.name === 'Bird');
  check('no gift: four 2/2 blue Bird creature tokens with flying', birds.length === 4 && birds.every(b => me.chars(b).power === 2 && me.chars(b).toughness === 2 && me.chars(b).keywords.has('flying') && (b.def.colors || []).join('') === 'U'), birds.map(b => [me.chars(b).power, [...me.chars(b).keywords.keys()]]));
  check('…nothing phases out, no extra turn, no protection, life can change', hg.zone === 'battlefield' && !g[1].you.extraTurns && !me.you.protected && !me.lifeFrozen());
  check('…Perch Protection is exiled (not put into the graveyard)', o.zone === 'exile', o.zone);
}
{
  const { t, g, put } = pod([['Perch Protection', 'Plains x6', 'Hill Giant', 'Sol Ring'], ['Hill Giant', 'Lightning Bolt', 'Raging Goblin'], ['Hill Giant']]);
  const me = g[0], op = g[1], p3 = g[2];
  for (let i = 0; i < 6; i++) put(me, 'Plains');
  const hg = put(me, 'Hill Giant'), ring = put(me, 'Sol Ring');
  for (let i = 0; i < 3; i++) put(op, 'Mountain');
  const before = me.bf.slice();
  me.pilot.chooseGift = () => true; me.pilot.chooseGiftOpp = (h, opps) => opps.find(p => p.game === op);
  let perch;
  // the turn of seat 0 at the table: it casts Perch Protection, promising P2; then the extra turn
  const turnSeq = g.map(h => h.turnSeq || 0);
  const yt = me.yourTurn.bind(me);
  me.yourTurn = function (extra) { if (extra) return yt(extra); me.yourTurn = yt; t.active = me; me.phase = 'main1'; perch = castFrom(me, put, 'Perch Protection').o; t.run && t.run();
    const birds = me.you.battlefield.concat(me.phased || []).filter(x => x.isToken && x.def.name === 'Bird');
    check('promised: four Birds are created, then phase out with everything else', birds.length === 4 && birds.every(b => b.zone === 'phased'), birds.map(b => b.zone));
    check('…all permanents you control phase out (the Hill Giant, Sol Ring, the six Plains): none left on the battlefield', !me.bf.length && before.every(x => x.zone === 'phased'), before.map(x => x.zone));
    check('…the promised opponent (P2) will take an extra turn after this one; P3 will not', op.you.extraTurns === 1 && !p3.you.extraTurns, [op.you.extraTurns, p3.you.extraTurns]);
    check('…Perch Protection is exiled', perch.zone === 'exile', perch.zone);
    const l0 = me.you.life;
    me.loseLife(3); me.gainLife(4); op.damageOpp(op.opps.find(p => p.game === me), 5, { damage: true, src: named(op, 'Mountain')[0] });
    check('…your life total can\'t change: no loss, no gain, damage from an opponent\'s source takes none', me.you.life === l0, me.you.life);
    const bolt = put(op, 'Lightning Bolt', 'hand');
    check('…you have protection from everything: you are not a legal target (an opponent\'s Lightning Bolt has no player of yours to aim at)', me.you.protected === true && !op.targetableOpps().some(p => p.game === me));
    check('…the opponent\'s creatures see nothing of yours (phased out: treated as though they don\'t exist)', !op.foreignBf().some(x => x.home === me));
    op.move(bolt, 'library');
  };
  t.seatTurn(me);
  check('after this turn, the promised opponent took the extra turn (P2 had a turn; P3 did not)', (op.turnSeq || 0) === turnSeq[1] + 1 && (p3.turnSeq || 0) === turnSeq[2] && op.you.extraTurns === 0, g.map(h => h.turnSeq));
  check('…through it, your permanents stayed phased out and your life total did not change', !me.bf.length && me.you.life === 40 && me.you.protected === true, { bf: me.bf.length, life: me.you.life });
  t.seatTurn(me);
  check('your next turn: everything phases in (the Birds too); protection and the life lock are over', hg.zone === 'battlefield' && ring.zone === 'battlefield' && me.bf.filter(x => x.def.name === 'Bird').length === 4 && !me.you.protected && !me.lifeFrozen(), { hg: hg.zone, birds: me.bf.filter(x => x.def.name === 'Bird').length, prot: me.you.protected });
}
{
  // Teferi's Protection (same clauses, no gift): the same three, and it is exiled
  const { t, g, put } = pod([["Teferi's Protection", 'Plains x3', 'Hill Giant'], []]);
  const me = g[0]; for (let i = 0; i < 3; i++) put(me, 'Plains');
  const hg = put(me, 'Hill Giant');
  const { o } = castFrom(me, put, "Teferi's Protection"); t.run && t.run();
  const l0 = me.you.life; me.loseLife(2);
  check("Teferi's Protection: everything phases out, life can't change, protection from everything, exiled", hg.zone === 'phased' && me.you.life === l0 && me.you.protected && o.zone === 'exile' && !skipsOf(me, "Teferi's Protection").length, { hg: hg.zone, life: me.you.life, skips: skipsOf(me, "Teferi's Protection") });
}

// ───────────────────────────── Intellectual Offering ─────────────────────────────
console.log('Intellectual Offering — "Choose an opponent. You and that player each draw three cards. Choose an opponent. Untap all nonland permanents you control and all nonland permanents that player controls."');
{
  const { t, g, put } = pod([['Intellectual Offering', 'Island x5', 'Sol Ring', 'Hill Giant'], ['Sol Ring', 'Hill Giant'], ['Fellwar Stone', 'Raging Goblin']]);
  const me = g[0], op = g[1], p3 = g[2];
  for (let i = 0; i < 5; i++) put(me, 'Island');
  const mine = [put(me, 'Sol Ring'), put(me, 'Hill Giant')], myLand = put(me, 'Island');
  const o1 = [put(op, 'Sol Ring'), put(op, 'Hill Giant')], o1l = put(op, 'Forest');
  const o2 = [put(p3, 'Fellwar Stone'), put(p3, 'Raging Goblin')], o2l = put(p3, 'Forest');
  const io = put(me, 'Intellectual Offering', 'hand');
  for (const x of [...mine, myLand, ...o1, o1l, ...o2, o2l]) x.tapped = true;
  op.youHexproof = t.turnId();                                // hexproof: not a target, so it can still be chosen
  const asked = []; me.pilot.chooseNamedOpp = (h, opps) => { asked.push(opps.map(p => p.game.name).join('+')); return opps.find(p => p.game === (asked.length === 1 ? op : p3)); };
  const L = g.map(lib);
  check('nothing skipped', !skipsOf(me, 'Intellectual Offering').length, skipsOf(me, 'Intellectual Offering'));
  me.cast(io, me.castable(io, 'hand')); me.flush(); t.run && t.run();
  check('two separate choices, each among all opponents (P2 has hexproof: it is a choice, not a target)', asked.length === 2 && asked.every(a => a === 'P2+P3'), asked);
  check('you and the first chosen opponent (P2) each draw three cards; P3 draws none', L[0] - lib(me) === 3 && L[1] - lib(op) === 3 && L[2] === lib(p3), g.map((h, i) => L[i] - lib(h)));
  check('your nonland permanents untap; your land stays tapped', mine.every(x => !x.tapped) && myLand.tapped);
  check('the second chosen opponent\'s (P3) nonland permanents untap; their land stays tapped', o2.every(x => !x.tapped) && o2l.tapped);
  check('P2 (chosen only for the draw) keeps its permanents tapped', o1.every(x => x.tapped) && o1l.tapped);
  check('the spell resolved (to the graveyard)', io.zone === 'graveyard', io.zone);
}

// ───────────────────────────── Boromir, Warden of the Tower ─────────────────────────────
console.log('Boromir, Warden of the Tower — "Vigilance / Whenever an opponent casts a spell, if no mana was spent to cast it, counter that spell. / Sacrifice Boromir: Creatures you control gain indestructible until end of turn. The Ring tempts you."');
{
  const { t, g, put } = pod([['Boromir, Warden of the Tower', 'Ornithopter', 'Hill Giant'], ['Ornithopter', 'Hill Giant', 'Omniscience', 'Craw Wurm'], ['Memnite']]);
  const me = g[0], op = g[1];
  const b = put(me, 'Boromir, Warden of the Tower');
  check('nothing skipped; vigilance', !skipsOf(me, 'Boromir, Warden of the Tower').length && me.hasKw(b, 'vigilance'), skipsOf(me, 'Boromir, Warden of the Tower'));
  for (let i = 0; i < 4; i++) put(op, 'Mountain');
  t.active = op;
  const orn = put(op, 'Ornithopter', 'hand'); op.cast(orn, op.castable(orn, 'hand')); op.flush(); t.run && t.run();
  check('an opponent casts Ornithopter ({0}: no mana spent): countered, to its graveyard', orn.zone === 'graveyard', orn.zone);
  const gi = put(op, 'Hill Giant', 'hand'); op.cast(gi, op.castable(gi, 'hand')); op.flush(); t.run && t.run();
  check('an opponent casts Hill Giant paying {3}{R}: not countered', gi.zone === 'battlefield', gi.zone);
  put(op, 'Omniscience');
  const cw = put(op, 'Craw Wurm', 'hand'); const ci = op.castable(cw, 'hand');
  op.cast(cw, ci); op.flush(); t.run && t.run();
  check('an opponent casts Craw Wurm without paying its mana cost (Omniscience): countered', ci && cw.zone === 'graveyard', cw.zone);
  t.active = me; const myo = put(me, 'Ornithopter', 'hand'); me.cast(myo, me.castable(myo, 'hand')); me.flush(); t.run && t.run();
  check('your own free spell (Ornithopter) is not countered', myo.zone === 'battlefield', myo.zone);
  const myg = put(me, 'Hill Giant');
  const rl = me.ringLevel || 0;
  const info = activate(t, me, b, 0);
  check('Sacrifice Boromir: activated, Boromir is sacrificed', !!info && b.zone === 'graveyard', b.zone);
  check('…creatures you control gain indestructible (Hill Giant, Ornithopter); the opponent\'s Hill Giant does not', me.hasKw(myg, 'indestructible') && me.hasKw(myo, 'indestructible') && !op.hasKw(gi, 'indestructible'));
  check('…the Ring tempts you: ring level up by one, a creature of yours is your Ring-bearer', (me.ringLevel || 0) === rl + 1 && !!me.ringBearer && me.bf.includes(me.ringBearer), { level: me.ringLevel, bearer: me.ringBearer && me.ringBearer.def.name });
  t.cleanup();
  check('…until end of turn only', !me.hasKw(myg, 'indestructible'));
}

// ───────────────────────────── Chasm Skulker ─────────────────────────────
console.log('Chasm Skulker — "Whenever you draw a card, put a +1/+1 counter on this creature. / When this creature dies, create X 1/1 blue Squid creature tokens with islandwalk, where X is the number of +1/+1 counters on this creature."');
{
  const { t, g, put } = pod([['Chasm Skulker', 'Island x3'], ['Hill Giant', 'Island']]);
  const me = g[0], op = g[1];
  const s = put(me, 'Chasm Skulker');
  check('nothing skipped', !skipsOf(me, 'Chasm Skulker').length, skipsOf(me, 'Chasm Skulker'));
  const c = () => (s.counters || {})['+1/+1'] || 0;
  me.draw(1); me.flush(); t.run && t.run();
  check('you draw a card: one +1/+1 counter (2/2)', c() === 1 && me.chars(s).power === 2, c());
  me.draw(2); me.flush(); t.run && t.run();
  check('you draw two cards: two more counters (one per card)', c() === 3, c());
  op.draw(1); op.flush(); t.settle(); me.flush();
  check('an opponent draws: no counter', c() === 3, c());
  me.destroy(s); me.flush(); t.settle(); me.flush(); t.run && t.run();
  const sq = me.bf.filter(o => o.isToken && o.def.name === 'Squid');
  check('dies with three counters: three 1/1 blue Squid creature tokens with islandwalk (counted as it last existed)', s.zone === 'graveyard' && sq.length === 3 && sq.every(o => me.chars(o).power === 1 && me.chars(o).toughness === 1 && me.hasKw(o, 'islandwalk') && (o.def.colors || []).join('') === 'U' && o.def.types.has('creature')), sq.map(o => [me.chars(o).power, [...me.chars(o).keywords.keys()], o.def.colors]));
  const giant = put(op, 'Hill Giant'), isl = put(op, 'Island');
  check('…islandwalk: a Squid can\'t be blocked while the defending player controls an Island', !t.canBlock(op, giant, me, sq[0]));
  op.move(isl, 'hand'); op.dirty();
  check('…and can be blocked when they control none', !!t.canBlock(op, giant, me, sq[0]));
}
{
  const { t, g, put } = pod([['Chasm Skulker'], []]);
  const me = g[0], s = put(me, 'Chasm Skulker');
  me.destroy(s); me.flush(); t.settle(); me.flush();
  check('dies with no counters: no Squids', s.zone === 'graveyard' && !me.bf.some(o => o.def.name === 'Squid'));
}

// ───────────────────────────── Ghirapur Orrery ─────────────────────────────
console.log('Ghirapur Orrery — "Each player may play an additional land on each of their turns. / At the beginning of each player\'s upkeep, if that player has no cards in hand, that player draws three cards."');
{
  const { t, g, put } = pod([['Ghirapur Orrery', 'Hill Giant'], ['Hill Giant', 'Opt'], ['Memnite']]);
  const me = g[0], op = g[1];
  const lp = g.map(h => h.landPlays());
  put(me, 'Ghirapur Orrery');
  check('nothing skipped', !skipsOf(me, 'Ghirapur Orrery').length, skipsOf(me, 'Ghirapur Orrery'));
  check('each player may play an additional land (its controller and both opponents)', g.every((h, i) => h.landPlays() === lp[i] + 1), g.map((h, i) => [lp[i], h.landPlays()]));
  for (const h of g) for (const c of h.you.hand.slice()) h.move(c, 'library');
  put(op, 'Opt', 'hand');
  let L = g.map(lib);
  t.active = op; op.emit('upkeep'); op.flush(); t.settle(); me.flush(); t.run && t.run();
  check('an opponent\'s upkeep with a card in hand: nobody draws', g.every((h, i) => lib(h) === L[i]), g.map((h, i) => L[i] - lib(h)));
  for (const c of op.you.hand.slice()) op.move(c, 'library');
  L = g.map(lib);
  op.emit('upkeep'); op.flush(); t.settle(); me.flush(); t.run && t.run();
  check('an opponent\'s upkeep with no cards in hand: that player draws three, no one else', L[1] - lib(op) === 3 && L[0] === lib(me) && L[2] === lib(g[2]), g.map((h, i) => L[i] - lib(h)));
  L = g.map(lib);
  t.active = me; me.emit('upkeep'); me.flush(); t.run && t.run();
  check('your upkeep with no cards in hand: you draw three', L[0] - lib(me) === 3 && L[1] === lib(op), g.map((h, i) => L[i] - lib(h)));
}

// ───────────────────────────── Illusionist's Gambit ─────────────────────────────
console.log('Illusionist\'s Gambit — "Cast this spell only during the declare blockers step on an opponent\'s turn. Remove all attacking creatures from combat and untap them. After this phase, there is an additional combat phase. Each of those creatures attacks that combat if able. They can\'t attack you or planeswalkers you control that combat."');
{
  const { t, g, put } = pod([["Illusionist's Gambit", 'Island x4'], ['Hill Giant', 'Craw Wurm'], []]);
  const me = g[0], op = g[1], p3 = g[2];
  for (let i = 0; i < 4; i++) put(me, 'Island');
  const gam = put(me, "Illusionist's Gambit", 'hand');
  check('nothing skipped', !skipsOf(me, "Illusionist's Gambit").length, skipsOf(me, "Illusionist's Gambit"));
  t.active = me; me.phase = 'main1';
  check('not castable in your own main phase', !me.castable(gam, 'hand'));
  t.active = op; t.step = 'main1';
  check('not castable on an opponent\'s turn outside the declare blockers step', !me.castable(gam, 'hand'));
  const a = put(op, 'Hill Giant'), b = put(op, 'Craw Wurm'), l0 = me.you.life, l3 = p3.you.life;
  let untappedAtCast = null;
  me.pilot.respond = (h, v) => { if (gam.zone !== 'hand' || !v || v.step !== 'blockers' || !v.fights || v.fights.ag === h) return null; const info = h.castable(gam, 'hand'); return info ? { obj: gam, info } : null; };
  const rs0 = op.resolveSpell;
  op.turnKey = 'o2'; op.extraCombats = 0;
  // P2 attacks me with both; my blockers step: the Gambit
  const pOf = x => op.opps.find(p => p.game === x);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let first = true;
  op.pilot.chooseAttackers = h => { if (first) { first = false; h.attackPlan = new Map([[a, pOf(me)], [b, pOf(me)]]); return [a, b]; } const l = [a, b].filter(o => o.zone === 'battlefield' && !o.tapped); h.attackPlan = new Map(l.map(o => [o, pOf(me)])); return l; };
  op.pilot.chooseDefender = (h, o) => h.attackPlan && h.attackPlan.get(o);
  op.phase = 'combat'; op.combatPhase(0); op.flush(); t.settle();
  const log = logOf(me).concat(logOf(op)).join('\n');
  check('cast in the declare blockers step of the opponent\'s combat', gam.zone === 'graveyard' && /removed from combat/.test(log), gam.zone);
  check('…the attacking creatures were removed from combat and untapped: no damage to you', me.you.life === l0 && !a.tapped && !b.tapped && !a.attacking && !b.attacking, { life: me.you.life, tapped: [a.tapped, b.tapped] });
  check('…there is an additional combat phase for them', (op.extraCombats || 0) >= 1, op.extraCombats);
  // the additional combat: its controller declares no attackers and would send them at me — the Gambit's rules overrule both
  op.pilot.chooseAttackers = h => { h.attackPlan = new Map([[a, pOf(me)], [b, pOf(me)]]); return []; };   // (chooseDefender reads the declared attackPlan, as the real pilots do)
  op.combatPhase(1); op.flush(); t.settle();
  check('…in it, each of those creatures attacks although its controller chose none (Hill Giant 3 + Craw Wurm 6), at P3, not you', me.you.life === l0 && l3 - p3.you.life === 9, { me: l0 - me.you.life, p3: l3 - p3.you.life });
}

// ───────────────────────────── Tamiyo, Field Researcher ─────────────────────────────
console.log('Tamiyo, Field Researcher — "+1: Choose up to two target creatures. Until your next turn, whenever either of those creatures deals combat damage, you draw a card. / −2: Tap up to two target nonland permanents. They don\'t untap during their controller\'s next untap step. / −7: Draw three cards. You get an emblem with "You may cast spells from your hand without paying their mana costs.""');
{
  const { t, g, put } = pod([['Tamiyo, Field Researcher', 'Hill Giant', 'Serra Angel', 'Craw Wurm'], ['Hill Giant', 'Craw Wurm', 'Raging Goblin']]);
  const me = g[0], op = g[1];
  const ta = put(me, 'Tamiyo, Field Researcher');
  check('nothing skipped; loyalty 4', !skipsOf(me, 'Tamiyo, Field Researcher').length && ta.counters.loyalty === 4, skipsOf(me, 'Tamiyo, Field Researcher'));
  const cw = put(me, 'Craw Wurm', 'hand');
  check('on the battlefield, Tamiyo alone does not make spells free (the emblem\'s words are the emblem\'s): Craw Wurm with no lands is not castable', !me.castable(cw, 'hand'));
  me.move(cw, 'library');
  const hg = put(me, 'Hill Giant'), sa = put(me, 'Serra Angel'), ogi = put(op, 'Hill Giant'), gob = put(op, 'Raging Goblin');
  // +1 aimed at one creature of mine and one of the opponent's (any creatures are legal targets)
  me.pilot.chooseCreatures = (h, cands, n, why) => why === 'draw_watch' ? [hg, ogi].filter(x => cands.includes(x)) : [];
  me.activateLoyalty(ta, ta.def.loyaltyAbilities[0]); me.flush(); t.run && t.run();
  check('+1: loyalty 5; the two creatures are targets chosen as it is activated', ta.counters.loyalty === 5 && /targeting Hill Giant, P2's Hill Giant/.test(logOf(me).join('\n')), logOf(me).slice(-3));
  let L = lib(me), Lo = lib(op);
  attackWith(t, me, [[hg, op], [sa, op]]);
  check('your Hill Giant deals combat damage: you draw one card (Serra Angel, not chosen, draws nothing)', L - lib(me) === 1 && Lo === lib(op), [L - lib(me), Lo - lib(op)]);
  L = lib(me); Lo = lib(op);
  t.active = op; op.turnKey = 'o2'; me.turnKey = 'o2';
  attackWith(t, op, [[ogi, me]]);
  check('the opponent\'s chosen Hill Giant deals combat damage (to you): YOU draw a card, not its controller', L - lib(me) === 1 && Lo === lib(op), [L - lib(me), Lo - lib(op)]);
  // blocked: combat damage to a creature counts too
  L = lib(me); ogi.tapped = false;
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  me.pilot.chooseBlocks = (h, atts) => new Map([[ogi, [sa]]]);
  { const pOf = x => op.opps.find(p => p.game === x); let once = true; op.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[ogi, pOf(me)]]); return [ogi]; }; op.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a); sa.tapped = false; op.phase = 'combat'; op.combatPhase(0); op.flush(); t.settle(); }
  check('…blocked by Serra Angel, its combat damage to the Angel also draws you a card', L - lib(me) === 1, L - lib(me));
  // until your next turn
  t.active = me; me.turnSeq = (me.turnSeq || 1) + 1; me.turnKey = 'y3';
  L = lib(me); hg.tapped = false;
  attackWith(t, me, [[hg, op]]);
  check('…from your next turn on, no more cards', L === lib(me), L - lib(me));
}
{
  const { t, g, put } = pod([['Tamiyo, Field Researcher', 'Hill Giant'], ['Craw Wurm', 'Sol Ring', 'Memnite', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const ta = put(me, 'Tamiyo, Field Researcher');
  const cw = put(op, 'Craw Wurm'), sr = put(op, 'Sol Ring'), mm = put(op, 'Memnite'), f = put(op, 'Forest');
  me.activateLoyalty(ta, ta.def.loyaltyAbilities[1]); me.flush(); t.run && t.run();
  check('−2: loyalty 2; up to two target nonland permanents tapped (Craw Wurm, Sol Ring); the land is not a legal target', ta.counters.loyalty === 2 && cw.tapped && sr.tapped && !f.tapped && !mm.tapped, [cw.tapped, sr.tapped, mm.tapped, f.tapped]);
  mm.tapped = true;
  // what is tapped at the opponent's upkeep (right after their untap step)
  const seen = []; const em0 = op.emit.bind(op); op.emit = (ev, x) => { if (ev === 'upkeep') seen.push([cw.tapped, sr.tapped, mm.tapped]); return em0(ev, x); };
  t.seatTurn(op);
  check('…during their controller\'s next untap step they don\'t untap (Memnite, tapped otherwise, does)', seen.length === 1 && seen[0][0] && seen[0][1] && !seen[0][2], seen);
  t.seatTurn(op);
  check('…the untap step after that, they untap', seen.length === 2 && !seen[1][0] && !seen[1][1], seen);
}
{
  const { t, g, put } = pod([['Tamiyo, Field Researcher', 'Craw Wurm', 'Serra Angel'], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  const ta = put(me, 'Tamiyo, Field Researcher'); ta.counters.loyalty = 7;
  const L = lib(me);
  check('−7 offered at 7 loyalty', me.loyaltyOptions(ta).includes(ta.def.loyaltyAbilities[2]));
  me.activateLoyalty(ta, ta.def.loyaltyAbilities[2]); me.flush(); t.run && t.run();
  check('−7: you draw three cards; Tamiyo (0 loyalty) is put into the graveyard', L - lib(me) === 3 && ta.zone === 'graveyard', [L - lib(me), ta.zone]);
  check('…you get the emblem', (me.emblems || []).some(e => /^you may cast spells from your hand without paying their mana costs/i.test(e.text)));
  const cw = put(me, 'Craw Wurm', 'hand'), info = me.castable(cw, 'hand');
  check('…with no permanents and no mana, Craw Wurm ({4}{G}{G}) is cast from your hand without paying its mana cost', !!info && (me.cast(cw, info), me.flush(), cw.zone === 'battlefield') && cw.manaSpent === 0, cw.zone);
  const ocw = put(op, 'Craw Wurm', 'hand');
  check('…the opponent has no such emblem: their Craw Wurm is not free', !op.castable(ocw, 'hand'));
  const sa = put(me, 'Serra Angel', 'exile');
  check('…only spells from your hand (a card in exile is not castable by it)', !me.castable(sa, 'exile'));
}

// ───────────────────────────── Tenuous Truce ─────────────────────────────
console.log('Tenuous Truce — "Enchant opponent / At the beginning of enchanted opponent\'s end step, you and that player each draw a card. / When you attack enchanted opponent or a planeswalker they control or when they attack you or a planeswalker you control, sacrifice this Aura."');
const truce = (enc) => {
  const { t, g, put } = pod([['Tenuous Truce', 'Plains x3', 'Hill Giant', 'Tamiyo, Field Researcher'], ['Hill Giant', 'Tamiyo, Field Researcher'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Plains'); put(me, 'Plains');
  me.pilot.choosePlayerForAura = (h, a) => enc != null ? g[enc] : h;          // even asked for itself, it must enchant an opponent
  const { o } = castFrom(me, put, 'Tenuous Truce'); t.run && t.run();
  return { t, g, put, me, o };
};
{
  const { t, g, put, me, o } = truce(null);
  check('Enchant opponent: never its controller — asked for itself, it enchants an opponent', o.zone === 'battlefield' && o.enchantsPlayer && o.enchantsPlayer !== me, o.enchantsPlayer && o.enchantsPlayer.name);
  check('nothing skipped', !skipsOf(me, 'Tenuous Truce').length, skipsOf(me, 'Tenuous Truce'));
}
{
  const { t, g, put, me, o } = truce(1);
  const op = g[1], p3 = g[2];
  check('enchants P2', o.enchantsPlayer === op);
  let L = g.map(lib);
  t.active = p3; p3.emit('end_step'); p3.flush(); t.settle(); me.flush(); t.run && t.run();
  check('another opponent\'s end step: nobody draws', g.every((h, i) => lib(h) === L[i]), g.map((h, i) => L[i] - lib(h)));
  t.active = me; me.emit('end_step'); me.flush(); t.run && t.run();
  check('your end step: nobody draws', g.every((h, i) => lib(h) === L[i]), g.map((h, i) => L[i] - lib(h)));
  t.active = op; op.emit('end_step'); op.flush(); t.settle(); me.flush(); t.run && t.run();
  check('the enchanted opponent\'s end step: you and that player each draw a card; P3 does not', L[0] - lib(me) === 1 && L[1] - lib(op) === 1 && L[2] === lib(p3), g.map((h, i) => L[i] - lib(h)));
  const p3g = put(p3, 'Hill Giant'); attackWith(t, p3, [[p3g, me]]);
  check('another opponent attacks you: it stays', o.zone === 'battlefield', o.zone);
  const og = put(op, 'Hill Giant'); attackWith(t, op, [[og, p3]]);
  check('the enchanted opponent attacks another player: it stays', o.zone === 'battlefield', o.zone);
  const mg = put(me, 'Hill Giant'); attackWith(t, me, [[mg, p3]]);
  check('you attack another opponent: it stays', o.zone === 'battlefield', o.zone);
  og.tapped = false; attackWith(t, op, [[og, me]]);
  check('the enchanted opponent attacks you: sacrificed', o.zone === 'graveyard', o.zone);
}
{
  const { t, g, put, me, o } = truce(1);
  const mg = put(me, 'Hill Giant'); attackWith(t, me, [[mg, g[1]]]);
  check('you attack the enchanted opponent: sacrificed', o.zone === 'graveyard', o.zone);
}
{
  const { t, g, put, me, o } = truce(1);
  const op = g[1], tw = put(me, 'Tamiyo, Field Researcher'), og = put(op, 'Hill Giant');
  const pOf = x => op.opps.find(p => p.game === x);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true; op.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[og, pOf(me)]]); h.walkerPlan = new Map([[og, tw]]); return [og]; };
  op.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = op; op.phase = 'combat'; op.combatPhase(0); op.flush(); t.settle(); me.flush();
  check('the enchanted opponent attacks a planeswalker you control (Tamiyo): sacrificed', o.zone === 'graveyard' && (tw.counters.loyalty < 4 || tw.zone !== 'battlefield'), { truce: o.zone, loyalty: tw.counters.loyalty });
}
{
  const { t, g, put, me, o } = truce(1);
  const op = g[1], tw = put(op, 'Tamiyo, Field Researcher'), mg = put(me, 'Hill Giant');
  const pOf = x => me.opps.find(p => p.game === x);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true; me.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map([[mg, pOf(op)]]); h.walkerPlan = new Map([[mg, tw]]); return [mg]; };
  me.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = me; me.phase = 'combat'; me.combatPhase(0); me.flush(); t.settle();
  check('you attack a planeswalker the enchanted opponent controls: sacrificed', o.zone === 'graveyard', o.zone);
}
{
  // no opponent to enchant (every opponent has hexproof): not castable
  const { t, g, put } = pod([['Tenuous Truce', 'Plains x3'], []]);
  const me = g[0]; put(me, 'Plains'); put(me, 'Plains');
  g[1].youHexproof = t.turnId();
  const tt = put(me, 'Tenuous Truce', 'hand');
  check('with no opponent it can target (hexproof), Tenuous Truce can\'t be cast', !me.castable(tt, 'hand'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
