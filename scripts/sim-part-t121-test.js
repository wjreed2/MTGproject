#!/usr/bin/env node
'use strict';
// T121: grant_ability statics that give cards in hand or spells a keyword (cycling, miracle, flash): who benefits, at three
// seats (me, op, op2). Real rows and CardIRs from scripts/fixtures/parts/t121-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const legal = require('../engine2/live/legal');
const FX = require('./fixtures/parts/t121-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : null; return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => (typeof x === 'function' ? x(c) : x === c))); },
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null,
  };
}
function pod(lists, opts) {
  opts = opts || {};
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: i === 0 && opts.human ? makeHumanPilot(stubD(opts.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const lands = (g, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
  return { t, g: t.games, put, lands, asked };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const P = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) { a.sick = false; a.tapped = false; }
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush();
}
module.exports = { pod, check, gaps, P };

const putTop = (g, name) => { const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
const resolveAll = t => { t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };

console.log('Rhet-Tomb Mystic ("Each creature card in your hand has cycling {1}{U}"): only its controller\'s creature cards');
{
  const { t, g, put, lands } = pod([['Rhet-Tomb Mystic', 'Hill Giant', 'Lightning Bolt'], ['Hill Giant'], ['Rhet-Tomb Mystic', 'Wind Drake']]);
  const [me, op, op2] = g;
  put(me, 'Rhet-Tomb Mystic'); lands(me, 'Island', 2);
  const hg = put(me, 'Hill Giant', 'hand'), lb = put(me, 'Lightning Bolt', 'hand'), ohg = put(op, 'Hill Giant', 'hand'), wd = put(op2, 'Wind Drake', 'hand');
  const cyc = me.handAbilitiesOf(hg).filter(r => r.granted);
  check('my Hill Giant in hand has "Cycling {1}{U}"; my Lightning Bolt none', cyc.length === 1 && /Cycling \{1\}\{U\}/.test(cyc[0].a.text) && !me.handAbilitiesOf(lb).some(r => r.granted), cyc.map(r => r.a.text));
  check('op\'s Hill Giant: neither my Mystic nor op2\'s gives it cycling', !op.handAbilitiesOf(ohg).some(r => r.granted));
  check('op2 (no Mystic in play yet): Wind Drake has none', !op2.handAbilitiesOf(wd).some(r => r.granted));
  put(op2, 'Rhet-Tomb Mystic');
  check('op2\'s own Mystic in play: op2\'s Wind Drake gets cycling, op\'s Hill Giant still none', op2.handAbilitiesOf(wd).filter(r => r.granted).length === 1 && !op.handAbilitiesOf(ohg).some(r => r.granted));
  check('my Hill Giant: one instance only (op2\'s Mystic gives mine nothing)', me.handAbilitiesOf(hg).filter(r => r.granted).length === 1);
  const h0 = me.you.hand.length;
  const info = me.handActivatable(hg, cyc[0]);
  check('cycling my Hill Giant is activatable for {1}{U}', !!info);
  me.activateFromHand(hg, cyc[0], info); resolveAll(t); me.flush();
  check('Hill Giant in my graveyard, both Islands tapped, one card drawn', hg.zone === 'graveyard' && me.you.hand.length === h0 && me.bf.filter(o => o.def.name === 'Island' && o.tapped).length === 2, [hg.zone, me.you.hand.length, h0]);
  check('no gap on the Mystic', !gaps(me, 'Rhet-Tomb Mystic').length, gaps(me, 'Rhet-Tomb Mystic'));
}
console.log('Lorehold, the Historian ("Each instant and sorcery card in your hand has miracle {2}"): its controller\'s only');
{
  const { t, g, put, lands } = pod([['Lorehold, the Historian', 'Divination', 'Hill Giant'], ['Divination'], ['Lorehold, the Historian', 'Divination']]);
  const [me, op, op2] = g;
  put(me, 'Lorehold, the Historian'); lands(me, 'Mountain', 2);
  const dvh = put(me, 'Divination', 'hand'); const hg = put(me, 'Hill Giant', 'hand');
  const mg = me.miracleGrant(dvh);
  check('my Divination in hand: miracle {2}; my Hill Giant (a creature) none', mg && mg.cost === '{2}' && !me.miracleGrant(hg), mg);
  const od = put(op, 'Divination', 'hand');
  check('op\'s Divination: my Lorehold gives it none', !op.miracleGrant(od));
  put(op2, 'Lorehold, the Historian'); const o2d = put(op2, 'Divination', 'hand');
  check('op2\'s own Lorehold: op2\'s Divination has it; op\'s still none', !!op2.miracleGrant(o2d) && !op.miracleGrant(od));
  me.move(dvh, 'library'); me.you.library.splice(me.you.library.indexOf(dvh), 1); me.you.library.unshift(dvh);
  me.you.drawnThisTurn = 0; me.turnKey = 'y2'; t.active = op;
  const h0 = me.you.hand.length;
  me.draw(1); me.flush(); resolveAll(t); me.flush();
  check('on op\'s turn, my first draw, Divination, is cast for {2} (two Mountains, no blue): in my graveyard, two cards drawn', dvh.zone === 'graveyard' && me.bf.filter(o => o.def.name === 'Mountain' && o.tapped).length === 2 && me.you.hand.length === h0 + 2, [dvh.zone, me.you.hand.length, h0]);
  check('no gap on Lorehold', !gaps(me, 'Lorehold, the Historian').some(x => /miracle/.test(x)), gaps(me, 'Lorehold, the Historian'));
}
console.log('Molecule Man ("Nonland cards in your hand have miracle {0}"): its controller\'s nonland cards only');
{
  const { t, g, put } = pod([['Molecule Man', 'Craw Wurm', 'Forest'], ['Craw Wurm'], []]);
  const [me, op] = g;
  put(me, 'Molecule Man');
  const fo = put(me, 'Forest', 'hand'); const ocw = put(op, 'Craw Wurm', 'hand');
  check('my Forest in hand: no miracle (a land)', !me.miracleGrant(fo));
  check('op\'s Craw Wurm: my Molecule Man gives it none', !op.miracleGrant(ocw));
  const cw = putTop(me, 'Craw Wurm');
  me.you.drawnThisTurn = 0; me.turnKey = 'y2';
  me.draw(1); me.flush(); resolveAll(t); me.flush();
  check('my first draw, Craw Wurm ({4}{G}{G}), is cast for {0} with no land in play: on my battlefield', cw.zone === 'battlefield' && me.bf.includes(cw), cw.zone);
}
console.log('Renari, Merchant of Marvels ("You may cast Dragon spells and artifact spells as though they had flash"): its controller only');
{
  const { t, g, put } = pod([['Renari, Merchant of Marvels', 'Shivan Dragon', 'Ornithopter', 'Hill Giant'], ['Shivan Dragon', 'Ornithopter'], []]);
  const [me, op] = g;
  put(me, 'Renari, Merchant of Marvels'); t.active = op;
  const sd = put(me, 'Shivan Dragon', 'hand'), orn = put(me, 'Ornithopter', 'hand'), hg = put(me, 'Hill Giant', 'hand');
  check('on op\'s turn: my Shivan Dragon (Dragon) and Ornithopter (artifact) may be cast with flash; my Hill Giant may not', me.flashOk(sd.def, sd) && me.flashOk(orn.def, orn) && !me.flashOk(hg.def, hg));
  const osd = put(op, 'Shivan Dragon', 'hand'), oor = put(op, 'Ornithopter', 'hand');
  t.active = me;
  check('on my turn, op\'s Dragon and artifact: my Renari gives op nothing', !op.flashOk(osd.def, osd) && !op.flashOk(oor.def, oor));
  t.active = op; me.phase = 'main1';
  const info = me.castable(orn, 'hand');
  check('Ornithopter castable by me during op\'s turn', !!info);
  if (info) { me.cast(orn, info); me.flush(); }
  check('it resolves onto my battlefield', me.bf.includes(orn));
  check('no gap on Renari', !gaps(me, 'Renari, Merchant of Marvels').length, gaps(me, 'Renari, Merchant of Marvels'));
}
console.log('Aluren (any player, creature spells with mana value 3 or less, free and as though they had flash)');
{
  const { t, g, put } = pod([['Wind Drake'], ['Aluren', 'Wind Drake', 'Hill Giant'], ['Llanowar Elves']]);
  const [me, op, op2] = g;
  put(op, 'Aluren'); t.active = me;
  const owd = put(op, 'Wind Drake', 'hand'), ohg = put(op, 'Hill Giant', 'hand'), mwd = put(me, 'Wind Drake', 'hand'), le = put(op2, 'Llanowar Elves', 'hand');
  check('op\'s Aluren, my turn: op\'s Wind Drake (mana value 3) may be cast with flash; op\'s Hill Giant (4) may not', op.flashOk(owd.def, owd) && !op.flashOk(ohg.def, ohg));
  check('op2 benefits too ("any player"): Llanowar Elves with flash', op2.flashOk(le.def, le));
  const lib = op.you.library.find(o => o.def.name === 'Wind Drake' && o !== owd);
  check('a creature not in hand or command zone (library) gets no Aluren flash', !lib || !op.flashOk(lib.def, lib));
  const info = op.castable(owd, 'hand');
  check('op casts Wind Drake on my turn with no lands: free and at instant speed', !!info);
  if (info) { op.cast(owd, info); op.flush(); }
  check('it resolves onto op\'s battlefield', op.bf.includes(owd));
  t.active = op;
  check('on op\'s turn, me (not Aluren\'s controller): Wind Drake with flash too', me.flashOk(mwd.def, mwd));
  op.move(op.bf.find(o => o.def.name === 'Aluren'), 'graveyard'); op.flush();
  check('Aluren gone: no flash for anyone', !me.flashOk(mwd.def, mwd) && !op2.flashOk(le.def, le));
}

// Found while playing grant_keyword's twin wording: "You may cast X spells and Y spells as though they had flash" was read as
// one type named "X spells and Y" that fits no card (Gandalf the White, Liberator, Mai and Zuko: verified, gave nothing).
for (const [card, yes, no] of [['Gandalf the White', ['Isamaru, Hound of Konda', 'Sol Ring'], 'Hill Giant'], ["Liberator, Urza's Battlethopter", ['Sol Ring'], 'Hill Giant'], ['Mai and Zuko', ['Sol Ring'], 'Hill Giant']]) {
  console.log(`${card}: flash for each kind named, its controller only`);
  const { t, g, put } = pod([[card, ...yes, no], [...yes], []]);
  const [me, op] = g;
  put(me, card); t.active = op;
  const mine = yes.map(n => put(me, n, 'hand')), other = put(me, no, 'hand');
  check(`on op's turn: ${yes.join(' and ')} with flash; ${no} not`, mine.every(o => me.flashOk(o.def, o)) && !me.flashOk(other.def, other), mine.map(o => me.flashOk(o.def, o)));
  t.active = me;
  const theirs = yes.map(n => put(op, n, 'hand'));
  check('op gets nothing from my card', theirs.every(o => !op.flashOk(o.def, o)));
}
console.log('Jo Grant ("Each historic card in your hand has cycling {2}{W}"): historic matched no card before');
{
  const { g, put } = pod([['Jo Grant', 'Sol Ring', 'Isamaru, Hound of Konda', 'Hill Giant'], ['Sol Ring'], []]);
  const [me, op] = g;
  put(me, 'Jo Grant');
  const sr = put(me, 'Sol Ring', 'hand'), is = put(me, 'Isamaru, Hound of Konda', 'hand'), hg = put(me, 'Hill Giant', 'hand'), osr = put(op, 'Sol Ring', 'hand');
  const n = o => me.handAbilitiesOf(o).filter(r => r.granted && /Cycling \{2\}\{W\}/.test(r.a.text)).length;
  check('my Sol Ring (artifact) and Isamaru (legendary) have cycling {2}{W}; Hill Giant not', n(sr) === 1 && n(is) === 1 && n(hg) === 0, [n(sr), n(is), n(hg)]);
  check('op\'s Sol Ring: none', !op.handAbilitiesOf(osr).some(r => r.granted));
}

if (require.main === module) {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
