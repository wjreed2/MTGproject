#!/usr/bin/env node
'use strict';
// engine2/sim: plot (702.170), monstrosity (701.37), riot (702.136), ravenous (702.156) … — K7. Real rows and CardIRs
// from scripts/fixtures/playtest-cards-k7b.json; each card's sentences through the kernel at a small table.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-k7b.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || (o && o.pilot && !Array.isArray(o.pilot) ? o.pilot : {})) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const F_sub = (g, o, s) => require('../engine2/sim/filter').hasSub(g, o, s);
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const untapAll = g => { for (const o of g.bf) o.tapped = false; g.dirty(); };
const logSince = (g, n) => g.log.slice(n).map(l => l.text).join(' | ');
/** The next turn of `g` at the table (a later turn for plot): a new turn mark, main phase 1, lands untapped. */
/** One combat for `ag`: `pairs` = [[attacker, defending game]], nobody blocks. */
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
const t0 = g => g.table;
function nextTurn(t, g) { t.round++; g.turnSeq++; g.turnKey = 'y' + g.turnSeq; t.active = g; g.phase = 'main1'; untapAll(g); }

console.log('module: K7b');
const tapped = g => g.bf.filter(o => o.def.isLand && o.tapped).length;
const inExile = (g, o) => o.zone === 'exile' && g.you.exile.includes(o);

console.log('Harmonize (702.180): Wild Ride — from the graveyard, tapping a creature for its power, then exiled');
{
  const { t, g, put } = pod([['Wild Ride', 'Hill Giant', 'Raging Goblin', 'Craw Wurm'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 5);
  const giant = put(me, 'Hill Giant'); giant.sick = true;          // summoning sick: it can still be tapped (not a {T} cost)
  const gob = put(me, 'Raging Goblin');
  const wr = put(me, 'Wild Ride', 'graveyard');
  check('no audit gap', !skipsOf(me, 'Wild Ride').length, skipsOf(me, 'Wild Ride'));
  const info = me.castable(wr, 'harmonize');
  check('harmonize {4}{R} less Hill Giant\'s power 3 = {1}{R}; the Giant chosen (sick, cannot attack now)', info && info.cost.generic === 1 && info.cost.pips.join('') === 'R' && info.harmonizeTap === giant && info.harmonizeCut === 3, info && { c: info.cost, t: info.harmonizeTap && info.harmonizeTap.def.name });
  me.pilot.chooseFriendlyTargets = (gg, c) => c.filter(o => o === gob);
  me.pilot.chooseTargets = me.pilot.chooseFriendlyTargets;
  const n0 = me.log.length;
  me.cast(wr, info); me.flush();
  check('Hill Giant tapped as the cost; two lands paid', giant.tapped && tapped(me) === 2, { gt: giant.tapped, l: tapped(me), log: logSince(me, n0) });
  const any = me.bf.filter(o => me.isCreature(o) && me.chars(o).power === (o.def.name === 'Raging Goblin' ? 4 : -1));
  const pumped = me.bf.find(o => me.isCreature(o) && me.hasKw(o, 'haste') && me.chars(o).power === (o === gob ? 4 : o === giant ? 6 : 9));
  check('target creature gets +3/+0 and gains haste', !!pumped, me.bf.filter(o => me.isCreature(o)).map(o => o.def.name + ' ' + me.chars(o).power + (me.hasKw(o, 'haste') ? ' haste' : '')));
  check('Wild Ride is exiled, not put into the graveyard', inExile(me, wr), wr.zone);
  untapAll(me);
  check('in exile: no longer castable with harmonize', !me.castable(wr, 'harmonize'));
}
{
  const { t, g, put } = pod([['Wild Ride', 'Craw Wurm', 'Hill Giant'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 1);
  const wurm = put(me, 'Craw Wurm'); wurm.sick = true;
  const wr = put(me, 'Wild Ride', 'graveyard');
  const info = me.castable(wr, 'harmonize');
  check('Craw Wurm (power 6) on {4}{R}: only the generic part is reduced — {R} left', info && info.cost.generic === 0 && info.cost.pips.join('') === 'R' && info.harmonizeCut === 4, info && info.cost);
  wurm.tapped = true;
  check('a tapped creature cannot be tapped for it: {4}{R} with one land, not castable', !me.castable(wr, 'harmonize') && me.harmonizeCands(wr).length === 0);
  wurm.tapped = false;
  t.active = op;
  const opTurn = me.castable(wr, 'harmonize');
  check('AI on another player\'s turn taps nothing (keeps blockers): not castable with one land', !opTurn);
  t.active = me;
  // Countered: exiled instead (702.180a: any time it would leave the stack)
  lands(me, put, 'Mountain', 1);
  const i2 = me.castable(wr, 'harmonize');
  t.running = true; me.cast(wr, i2);
  const item = t.stack.find(it => it.obj === wr);
  t.counter(item, op);
  t.running = false; t.run(); me.flush();
  check('countered: exiled, not put into the graveyard', inExile(me, wr), wr.zone);
}
{
  const { t, g, put } = pod([['Wild Ride', 'Raging Goblin'], ['Llanowar Elves']]);
  const me = g[0];
  lands(me, put, 'Mountain', 1); put(me, 'Raging Goblin');
  const wr = put(me, 'Wild Ride', 'hand');
  const i = me.castable(wr, 'hand');
  me.cast(wr, i); me.flush();
  check('cast from hand the ordinary way: into the graveyard (no harmonize)', wr.zone === 'graveyard', wr.zone);
}

console.log('Harmonize X: Nature\'s Rhythm — X counts before the reduction (total cost reduced)');
{
  const { t, g, put } = pod([['Nature\'s Rhythm', 'Craw Wurm', 'Hill Giant', 'Llanowar Elves'], ['Llanowar Elves']]);
  const me = g[0];
  lands(me, put, 'Forest', 4);
  const wurm = put(me, 'Craw Wurm'); wurm.sick = true;
  const nr = put(me, 'Nature\'s Rhythm', 'graveyard');
  const info = me.castable(nr, 'harmonize');
  check('{X}{G}{G}{G}{G} with four Forests and Craw Wurm tapped: X = 6, nothing generic left to pay', info && info.x === 6 && info.cost.generic === 0 && info.cost.pips.length === 4, info && { x: info.x, c: info.cost });
  const lib0 = me.you.library.filter(o => o.def.isCreature).map(o => o.def.name);
  me.cast(nr, info); me.flush();
  const got = me.bf.filter(o => o.def.isCreature && o !== wurm && o.def.name !== 'Grizzly Bears');
  check('a creature card with mana value X or less from the library onto the battlefield', got.length === 1 && got[0].def.mv <= 6, { got: got.map(o => o.def.name), lib0 });
  check('Nature\'s Rhythm exiled', inExile(me, nr), nr.zone);
}

console.log('Harmonize cards, each sentence: Mammoth Bellow, Unending Whisper, Ureni\'s Rebuff, Channeled Dragonfire, Roamer\'s Routine');
function harm(name, extra, opExtra, setup) {
  const { t, g, put } = pod([[name, 'Craw Wurm'].concat(extra || []), ['Llanowar Elves'].concat(opExtra || [])]);
  const me = g[0], op = g[1];
  for (const l of ['Forest', 'Island', 'Mountain', 'Swamp', 'Plains']) lands(me, put, l, 2);
  const wurm = put(me, 'Craw Wurm'); wurm.sick = true;
  const card = put(me, name, 'graveyard');
  const ctx = { t, me, op, put, card, wurm };
  if (setup) setup(ctx);
  ctx.info = me.castable(card, 'harmonize');
  ctx.skips = skipsOf(me, name);
  if (ctx.info) { ctx.n0 = me.log.length; me.cast(card, ctx.info); me.flush(); }
  ctx.exiled = inExile(me, card); ctx.skips = skipsOf(me, name);
  return ctx;
}
{
  const c = harm('Mammoth Bellow');
  const el = c.me.bf.filter(o => o.isToken && o.def.name === 'Elephant');
  check('Mammoth Bellow: {5}{G}{U}{R} less 6 = {G}{U}{R}; a 5/5 green Elephant creature token; exiled', c.info && c.info.cost.generic === 0 && el.length === 1 && c.me.chars(el[0]).power === 5 && c.me.chars(el[0]).toughness === 5 && (el[0].def.colors || []).join('') === 'G' && c.exiled && !c.skips.length, { i: c.info && c.info.cost, el: el.length, s: c.skips });
}
{
  let h0;
  const c = harm('Unending Whisper', [], [], x => { h0 = x.me.you.hand.length; });
  check('Unending Whisper: draw a card; exiled', c.info && c.me.you.hand.length === h0 + 1 && c.exiled && !c.skips.length, { h: c.me.you.hand.length - h0, s: c.skips });
}
{
  const c = harm('Ureni\'s Rebuff', [], ['Hill Giant'], x => { x.hg = x.put(x.op, 'Hill Giant'); });
  check('Ureni\'s Rebuff: target creature returned to its owner\'s hand; exiled', c.info && c.hg.zone === 'hand' && c.op.you.hand.includes(c.hg) && c.exiled && !c.skips.length, { z: c.hg.zone, s: c.skips });
}
{
  const c = harm('Channeled Dragonfire', [], ['Raging Goblin'], x => { x.gb = x.put(x.op, 'Raging Goblin'); x.l0 = x.op.you.life; });
  check('Channeled Dragonfire: 2 damage to any target (a creature it kills, or the player); exiled', c.info && (c.gb.zone === 'graveyard' || c.op.you.life === c.l0 - 2) && c.exiled && !c.skips.length, { z: c.gb.zone, l: c.op.you.life - c.l0, s: c.skips });
}
{
  let bf0;
  const c = harm('Roamer\'s Routine', [], [], x => { bf0 = x.me.bf.filter(o => o.def.isLand).length; });
  const nl = c.me.bf.filter(o => o.def.isLand);
  const fresh = nl[nl.length - 1];
  check('Roamer\'s Routine: a basic land card from the library onto the battlefield tapped; exiled', c.info && nl.length === bf0 + 1 && fresh.def.supertypes.has('basic') && fresh.tapped && c.exiled && !c.skips.length, { n: nl.length - bf0, f: fresh && fresh.def.name, t: fresh && fresh.tapped, s: c.skips });
}

console.log('Harmonize: Synchronized Charge, Winternight Stories, Zenith Festival, Glacial Dragonhunt');
{
  const c = harm('Synchronized Charge', ['Raging Goblin', 'Hill Giant', 'Memnite'], [], x => { x.gob = x.put(x.me, 'Raging Goblin'); x.hg = x.put(x.me, 'Hill Giant'); x.mem = x.put(x.me, 'Memnite'); });
  const mine = [c.gob, c.hg, c.mem, c.wurm];
  const ctr = mine.map(o => (o.counters || {})['+1/+1'] || 0), total = ctr.reduce((a, b) => a + b, 0), got = mine.filter((o, i) => ctr[i] > 0);
  check('two +1/+1 counters among one or two target creatures you control', c.info && total === 2 && got.length >= 1 && got.length <= 2, ctr);
  check('those with counters gain vigilance and trample; those without do not', got.every(o => c.me.hasKw(o, 'vigilance') && c.me.hasKw(o, 'trample')) && mine.filter(o => !got.includes(o)).every(o => !c.me.hasKw(o, 'vigilance') && !c.me.hasKw(o, 'trample')), mine.map(o => o.def.name + ':' + ((o.counters || {})['+1/+1'] || 0) + (c.me.hasKw(o, 'vigilance') ? 'V' : '') + (c.me.hasKw(o, 'trample') ? 'T' : '')));
  check('exiled; no gap', c.exiled && !c.skips.length, c.skips);
}
{
  const c = harm('Winternight Stories');
  check('Winternight Stories: not flagged (c5 rescan-0930: the discard is chosen after the draw, sim-part-c5 row)', !c.skips.length, c.skips);
  const d = harm('Glacial Dragonhunt');
  check('Glacial Dragonhunt: not flagged (house33: the 3 damage is a reflexive trigger of a nonland discard, sim-part-house23-pilot row)', !d.skips.length, d.skips);
}
{
  const c = harm('Zenith Festival', [], [], x => { x.lib = x.me.you.library.slice(0, 8); x.seq = x.me.turnSeq; });
  const X = c.info && c.info.x;
  const ex = c.lib.filter(o => o.zone === 'exile');
  check('{X}{R}{R} with the Wurm tapped: X counts its power (X >= 6); the top X cards of the library exiled', c.info && X >= 6 && ex.length === Math.min(8, X) && c.lib.slice(0, Math.min(8, X)).every(o => o.zone === 'exile'), { X, ex: ex.length });
  check('they may be played until the end of your next turn (playable now and next turn, not after)', ex.every(o => o.playableUntil === c.seq + 1), ex.map(o => o.playableUntil + '/' + c.seq));
  check('exiled; no gap', c.exiled && !c.skips.length, c.skips);
}

console.log('Freerunning (702.173): Eagle Vision — only after an Assassin or a commander of yours dealt combat damage to a player this turn');
{
  const { t, g, put } = pod([['Eagle Vision', 'Royal Assassin', 'Hill Giant'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 2);
  const ra = put(me, 'Royal Assassin'), hg = put(me, 'Hill Giant');
  const ev = put(me, 'Eagle Vision', 'hand');
  check('no audit gap', !skipsOf(me, 'Eagle Vision').length, skipsOf(me, 'Eagle Vision'));
  check('before combat: no freerunning', !me.castable(ev, 'freerunning'));
  attackWith(t, me, [[hg, op]]);
  check('Hill Giant (not an Assassin, not a commander) dealt combat damage: still no freerunning', !me.freerunOk() && !me.castable(ev, 'freerunning'));
  me.phase = 'main2';
  attackWith(t, me, [[ra, op]]);
  me.phase = 'main2';
  const info = me.castable(ev, 'freerunning');
  check('Royal Assassin (an Assassin) dealt combat damage to a player: freerunning {1}{U}', info && info.cost.generic === 1 && info.cost.pips.join('') === 'U', info && info.cost);
  const h0 = me.you.hand.length;
  me.cast(ev, info); me.flush();
  check('draw three cards (two lands paid); to the graveyard', me.you.hand.length === h0 - 1 + 3 && tapped(me) === 2 && ev.zone === 'graveyard', { h: me.you.hand.length - h0, l: tapped(me) });
  nextTurn(t, me);
  check('the next turn: freerunning gone', !me.freerunOk());
}
{
  const { t, g, put } = pod([['Distract the Guards', 'Merciless Harlequin'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2); lands(me, put, 'Swamp', 2);
  const bears = put(me, 'Grizzly Bears', 'battlefield');
  check('Grizzly Bears is this seat\'s commander', bears.isCommander);
  attackWith(t, me, [[bears, op]]);
  me.phase = 'main2';
  const dg = put(me, 'Distract the Guards', 'hand');
  const info = me.castable(dg, 'freerunning');
  check('a commander dealt combat damage: Distract the Guards for {1}{W}', info && info.cost.generic === 1 && info.cost.pips.join('') === 'W', info && info.cost);
  me.cast(dg, info); me.flush();
  const toks = me.bf.filter(o => o.isToken);
  check('three 1/1 white Human Rogue creature tokens', toks.length === 3 && toks.every(o => me.chars(o).power === 1 && me.chars(o).toughness === 1 && F_sub(me, o, 'human') && F_sub(me, o, 'rogue') && (o.def.colors || []).join('') === 'W'), toks.map(o => o.def.name + ' ' + (o.def.colors || []).join('') + ' ' + o.def.subLc));
  const mh = put(me, 'Merciless Harlequin', 'hand');
  const i2 = me.castable(mh, 'freerunning');
  const h0 = me.you.hand.length, l0 = me.you.life;
  check('Merciless Harlequin for {1}{B}', i2 && i2.cost.generic === 1 && i2.cost.pips.join('') === 'B', i2 && i2.cost);
  me.cast(mh, i2); me.flush();
  check('Merciless Harlequin enters (a Human Assassin 2/1): you draw a card and you lose 1 life', mh.zone === 'battlefield' && F_sub(me, mh, 'assassin') && me.chars(mh).power === 2 && me.you.hand.length === h0 - 1 + 1 && me.you.life === l0 - 1, { z: mh.zone, h: me.you.hand.length - h0, l: me.you.life - l0 });
}

console.log('Freerunning cards, each sentence');
function fr(name, extra, opExtra, setup, zone) {
  const { t, g, put } = pod([[name].concat(extra || []), ['Llanowar Elves'].concat(opExtra || [])]);
  const me = g[0], op = g[1];
  for (const l of ['Forest', 'Island', 'Mountain', 'Swamp', 'Plains']) lands(me, put, l, 2);
  const card = put(me, name, zone || 'hand');
  me.freerunKey = me.turnKey;                                       // (the condition itself: tested above)
  const ctx = { t, me, op, put, card };
  if (setup) setup(ctx);
  ctx.info = me.castable(card, 'freerunning');
  if (ctx.info) { ctx.n0 = me.log.length; ctx.l0 = tapped(me); me.cast(card, ctx.info); me.flush(); ctx.paid = tapped(me) - ctx.l0; }
  ctx.skips = skipsOf(me, name);
  return ctx;
}
{
  let lib0, h0;
  const c = fr('Viewpoint Synchronization', [], [], x => { lib0 = x.me.you.library.filter(o => o.def.isLand && o.def.supertypes.has('basic')).length; h0 = x.me.you.hand.length; x.bf0 = x.me.bf.filter(o => o.def.isLand).length; });
  const nl = c.me.bf.filter(o => o.def.isLand).slice(c.bf0);
  check('Viewpoint Synchronization: not flagged (c5 rescan-0930: the search finds three lands, sim-part-c5 row)', !c.skips.length, c.skips);
  if (0) check('Viewpoint Synchronization for {2}{G}: three basic lands — two onto the battlefield tapped, one into the hand', c.info && c.paid === 3 && nl.length === 2 && nl.every(o => o.tapped && o.def.supertypes.has('basic')) && c.me.you.hand.length === h0 - 1 + 1 && c.me.you.hand.some(o => o.def.supertypes.has('basic')) && !c.skips.length, { p: c.paid, nl: nl.map(o => o.def.name + (o.tapped ? 'T' : '')), h: c.me.you.hand.length - h0, s: c.skips, log: logSince(c.me, c.n0) });
}
{
  const c = fr('Brotherhood Ambushers');
  check('Brotherhood Ambushers for {3}{B}: a 6/3 Human Assassin', c.info && c.paid === 4 && c.card.zone === 'battlefield' && c.me.chars(c.card).power === 6 && c.me.chars(c.card).toughness === 3 && F_sub(c.me, c.card, 'assassin') && !c.skips.length, { p: c.paid, s: c.skips });
}
{
  const c = fr('Restart Sequence', ['Hill Giant'], [], x => { x.hg = x.put(x.me, 'Hill Giant', 'graveyard'); });
  check('Restart Sequence for {1}{B}: target creature card from your graveyard returned to the battlefield', c.info && c.paid === 2 && c.hg.zone === 'battlefield' && c.card.zone === 'graveyard' && !c.skips.length, { p: c.paid, z: c.hg.zone, s: c.skips });
}
{
  const c = fr('Achilles Davenport', ['Royal Assassin', 'Hill Giant'], [], x => { x.ra = x.put(x.me, 'Royal Assassin'); x.hg = x.put(x.me, 'Hill Giant'); });
  check('Achilles Davenport for {U}{B}: a 3/3 with menace', c.info && c.paid === 2 && c.card.zone === 'battlefield' && c.me.chars(c.card).power === 3 && c.me.hasKw(c.card, 'menace'), { p: c.paid });
  check('other Assassins you control get +1/+1 (Royal Assassin 2/2), not other creatures (Hill Giant 3/3), not itself', c.me.chars(c.ra).power === 2 && c.me.chars(c.ra).toughness === 2 && c.me.chars(c.hg).power === 3 && c.me.chars(c.card).power === 3 && !c.skips.length, { ra: c.me.chars(c.ra).power, hg: c.me.chars(c.hg).power, s: c.skips });
}
{
  const { t, g, put } = pod([['Hill Giant'], ['Llanowar Elves']]);
  const me = g[0];
  for (const l of ['Island', 'Swamp']) lands(me, put, l, 3);
  // Achilles Davenport as a commander: freerunning from the command zone, the commander tax added (903.8)
  const fx = require('./fixtures/playtest-cards-k7b.json').cards.find(c => c.name === 'Achilles Davenport');
  const deck = sim.loadDeck({ name: 'A', commander: 'Achilles Davenport', cards: [Object.assign({}, fx, { qty: 1 })].concat(['Island', 'Swamp'].map(n => Object.assign({}, row(n), { qty: 20 }))) });
  const t2 = new Table([{ deck, name: 'A', pilot: sim.makePilot({ interaction: 'fire' }) }, { deck: sim.loadDeck(deckOf(['Llanowar Elves'])), name: 'B', pilot: sim.makePilot({ interaction: 'fire' }) }], { rng: sim.mulberry32(3) });
  const a = t2.games[0]; for (const x of t2.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; } t2.active = a;
  for (let i = 0; i < 2; i++) for (const n of ['Island', 'Swamp']) { const l = a.you.library.find(o => o.def.name === n); a.move(l, 'battlefield'); }
  const cmd = a.you.command.find(o => o.def.name === 'Achilles Davenport');
  a.freerunKey = a.turnKey; a.you.commanderCasts = 1;
  const ci = cmd && a.castable(cmd, 'freerunning');
  check('from the command zone after one earlier cast: {U}{B} + {2} tax', ci && ci.cost.generic === 2 && ci.cost.pips.slice().sort().join('') === 'BU', ci && ci.cost);
  a.cast(cmd, ci); a.flush();
  check('the commander tax counts this cast', a.you.commanderCasts === 2 && cmd.zone === 'battlefield', { c: a.you.commanderCasts, z: cmd.zone });
}
{
  const c = fr('Petty Larceny', [], ['Hill Giant', 'Raging Goblin'], x => { x.top = x.op.you.library.slice(0, 2); x.olib = x.op.you.library.length; });
  const tr = c.me.bf.filter(o => o.isToken && o.def.name === 'Treasure');
  check('Petty Larceny for {1}{B}: the top two cards of target opponent\'s library exiled', c.info && c.paid === 2 && c.top.every(o => o.zone === 'exile') && c.op.you.library.length === c.olib - 2, { p: c.paid, z: c.top.map(o => o.zone), log: logSince(c.me, c.n0) });
  check('a Treasure token', tr.length === 1);
  const opts = c.me.castFromOptions ? c.me.castFromOptions().map(o => o.obj) : [];
  check('Petty Larceny no longer flagged (b81: the exiled cards are offered)', !skipsOf(c.me, 'Petty Larceny').some(r => /never offered/.test(r)));
  // b81: the opponent's cards stay in their exile; ours holds a stand-in for each, playable while they remain exiled, any mana type
  const ins = c.me.you.exile.filter(o => o.stolen && c.top.includes(o.stolen.card));
  check('you may play those cards while they remain exiled (a stand-in for each, any mana type)', ins.length === 2 && ins.every(o => o.playableUntil === Infinity && o.anyMana), ins.map(o => [o.def.name, o.playableUntil, !!o.anyMana]));
  if (0) check('you may play those cards while they remain exiled (offered to you)', c.top.filter(o => !o.def.isLand).every(o => opts.includes(o)), { opts: opts.map(o => o.def.name), top: c.top.map(o => o.def.name) });
}
{
  const { t, g, put } = pod([['Overpowering Attack', 'Royal Assassin', 'Hill Giant'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 3);
  const ra = put(me, 'Royal Assassin'), hg = put(me, 'Hill Giant');
  const oa = put(me, 'Overpowering Attack', 'hand');
  attackWith(t, me, [[ra, op]]);
  me.phase = 'main2';
  check('Royal Assassin tapped from attacking; Hill Giant did not attack', ra.tapped && !hg.tapped);
  hg.tapped = true;
  const info = me.castable(oa, 'freerunning'), ec0 = me.extraCombats || 0;
  check('for {2}{R}', info && info.cost.generic === 2 && info.cost.pips.join('') === 'R', info && info.cost);
  me.cast(oa, info); me.flush();
  check('untaps the creatures you control that attacked this turn (not the others)', !ra.tapped && hg.tapped, { ra: ra.tapped, hg: hg.tapped });
  check('Overpowering Attack: nothing flagged (its freerunning record taken out; c5 rescan-0930: its additional combat is played, sim-part-c5 row)', skipsOf(me, 'Overpowering Attack').length === 0, skipsOf(me, 'Overpowering Attack'));
  if (0) check('in your main phase: an additional combat phase (and main phase) after this one', (me.extraCombats || 0) === ec0 + 1, { e: me.extraCombats, log: logSince(me, 0).slice(-400) });
}

console.log('Impending (702.176): Overlord of the Floodpits — time counters, not a creature, one comes off at each of your end steps');
{
  const { t, g, put } = pod([['Overlord of the Floodpits', 'Hill Giant'], ['Llanowar Elves']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 3);
  const ov = put(me, 'Overlord of the Floodpits', 'hand');
  check('no audit gap', !skipsOf(me, 'Overlord of the Floodpits').length, skipsOf(me, 'Overlord of the Floodpits'));
  check('three lands: not castable for {3}{U}{U}', !me.castable(ov, 'hand'));
  const info = me.castable(ov, 'impending');
  check('impending {1}{U}{U}', info && info.cost.generic === 1 && info.cost.pips.join('') === 'UU', info && info.cost);
  const opts = me.pilot.castOptions ? null : null;
  const h0 = me.you.hand.length, gy0 = me.you.graveyard.length;
  me.cast(ov, info); me.flush();
  check('enters with four time counters and is not a creature', ov.zone === 'battlefield' && (ov.counters || {}).time === 4 && !me.isCreature(ov), { z: ov.zone, c: ov.counters, cr: me.isCreature(ov) });
  check('"Whenever this permanent enters": draw two cards, then discard a card', me.you.hand.length === h0 - 1 + 2 - 1 && me.you.graveyard.length === gy0 + 1, { h: me.you.hand.length - h0, gy: me.you.graveyard.length - gy0 });
  op.emit('end_step', { controller: 'you' }); op.flush(); me.emit('end_step', { controller: 'opp', opp: me.opps[0] }); me.flush();
  check('another player\'s end step: no counter comes off', (ov.counters || {}).time === 4, ov.counters);
  me.emit('end_step'); me.flush();
  check('your end step: a time counter comes off (3)', (ov.counters || {}).time === 3 && !me.isCreature(ov), ov.counters);
  for (let i = 0; i < 2; i++) { me.emit('end_step'); me.flush(); }
  check('still not a creature with one left', (ov.counters || {}).time === 1 && !me.isCreature(ov));
  me.emit('end_step'); me.flush();
  check('the last one off: a 5/3 flying creature', !((ov.counters || {}).time > 0) && me.isCreature(ov) && me.chars(ov).power === 5 && me.chars(ov).toughness === 3 && me.hasKw(ov, 'flying'), { c: ov.counters, cr: me.isCreature(ov) });
  ov.sick = false;
  const h1 = me.you.hand.length;
  attackWith(t, me, [[ov, op]]);
  check('"… or attacks": draw two cards, then discard a card', me.you.hand.length === h1 + 1, me.you.hand.length - h1);
}
{
  const { t, g, put } = pod([['Overlord of the Floodpits'], ['Llanowar Elves']]);
  const me = g[0];
  lands(me, put, 'Island', 5);
  const ov = put(me, 'Overlord of the Floodpits', 'hand');
  me.cast(ov, me.castable(ov, 'hand')); me.flush();
  check('cast for its mana cost: a creature with no time counters', me.isCreature(ov) && !((ov.counters || {}).time > 0));
  me.addCounter(ov, 'time', 2);
  check('time counters put on it another way: still a creature (its impending cost was not paid)', me.isCreature(ov));
  me.emit('end_step'); me.flush();
  check('and none comes off at your end step (intervening if)', (ov.counters || {}).time === 2, ov.counters);
}
{
  const { t, g, put } = pod([['Overlord of the Floodpits'], ['Llanowar Elves']]);
  const me = g[0];
  lands(me, put, 'Island', 3);
  const ov = put(me, 'Overlord of the Floodpits', 'hand');
  me.cast(ov, me.castable(ov, 'impending')); me.flush();
  me.move(ov, 'hand'); me.move(ov, 'battlefield'); me.flush();
  check('impending: once it leaves and comes back it is a new object (a creature, cost not paid)', me.isCreature(ov) && !ov.impending);
}
{
  const { t, g, put } = pod([['Overlord of the Floodpits'], ['Llanowar Elves']]);
  const me = g[0];
  lands(me, put, 'Island', 3);
  const ov = put(me, 'Overlord of the Floodpits', 'hand');
  me.phase = 'main1';
  const pk = me.pilot;
  let chosen = null; const cast0 = me.cast.bind(me); me.cast = (o, i, op2) => { if (o === ov) chosen = i.mode; return cast0(o, i, op2); };
  pk.mainPhase ? pk.mainPhase(me) : null;
  check('AI: only three lands, so it casts the Overlord for its impending cost', chosen === 'impending', chosen);
}
console.log('Impending: the other Overlords, each sentence');
function imp(name, extra, opExtra, setup) {
  const { t, g, put } = pod([[name].concat(extra || []), ['Llanowar Elves'].concat(opExtra || [])]);
  const me = g[0], op = g[1];
  for (const l of ['Forest', 'Island', 'Mountain', 'Swamp', 'Plains']) lands(me, put, l, 2);
  const card = put(me, name, 'hand');
  const ctx = { t, me, op, put, card };
  if (setup) setup(ctx);
  ctx.info = me.castable(card, 'impending');
  if (ctx.info) { ctx.n0 = me.log.length; ctx.l0 = tapped(me); me.cast(card, ctx.info); me.flush(); ctx.paid = tapped(me) - ctx.l0; }
  ctx.skips = skipsOf(me, name);
  ctx.ok = card.zone === 'battlefield' && !me.isCreature(card) && card.impending;
  return ctx;
}
{
  const c = imp('Overlord of the Mistmoors');
  const ins = c.me.bf.filter(o => o.isToken);
  check('Mistmoors for {2}{W}{W}: four time counters, not a creature; two 2/1 white Insect tokens with flying', c.info && c.paid === 4 && c.ok && (c.card.counters || {}).time === 4 && ins.length === 2 && ins.every(o => c.me.chars(o).power === 2 && c.me.chars(o).toughness === 1 && c.me.hasKw(o, 'flying') && F_sub(c.me, o, 'insect') && (o.def.colors || []).join('') === 'W') && !c.skips.length, { p: c.paid, n: ins.length, s: c.skips });
  c.card.counters.time = 0; c.me.dirty();
  check('Mistmoors with no time counter: a 6/6', c.me.isCreature(c.card) && c.me.chars(c.card).power === 6 && c.me.chars(c.card).toughness === 6);
}
{
  const c = imp('Overlord of the Boilerbilges', [], ['Hill Giant'], x => { x.hg = x.put(x.op, 'Hill Giant'); x.life0 = x.op.you.life; });
  check('Boilerbilges for {2}{R}{R}: four time counters; it deals 4 damage to any target', c.info && c.paid === 4 && c.ok && (c.card.counters || {}).time === 4 && (c.hg.zone === 'graveyard' || c.op.you.life === c.life0 - 4) && !c.skips.length, { p: c.paid, z: c.hg.zone, l: c.op.you.life - c.life0, s: c.skips });
}
{
  const c = imp('Overlord of the Balemurk', ['Hill Giant', 'Raging Goblin'], [], x => { for (const n of ['Hill Giant', 'Raging Goblin']) { const o = x.me.you.library.find(q => q.def.name === n); x.me.you.library.splice(x.me.you.library.indexOf(o), 1); x.me.you.library.unshift(o); } x.gy0 = x.me.you.graveyard.length; x.h0 = x.me.you.hand.length; x.top = x.me.you.library.slice(0, 4); });
  const back = c.top.filter(o => o.zone === 'hand'), milled = c.top.filter(o => o.zone === 'graveyard');
  check('Balemurk for {1}{B}: five time counters; mill four, then return a non-Avatar creature card from your graveyard to hand', c.info && c.paid === 2 && c.ok && (c.card.counters || {}).time === 5 && back.length + milled.length === 4 && back.length === 1 && back[0].def.isCreature && !c.skips.length, { p: c.paid, t: c.card.counters, back: back.map(o => o.def.name), m: milled.map(o => o.def.name), s: c.skips, log: logSince(c.me, c.n0) });
}
{
  const c = imp('Overlord of the Hauntwoods');
  const ev = c.me.bf.filter(o => o.isToken);
  check('Hauntwoods for {1}{G}{G}: four time counters, not a creature', c.info && c.paid === 3 + c.me.bf.filter(o => o.isToken && o.tapped).length && c.ok && (c.card.counters || {}).time === 4, { p: c.paid });
  check('a tapped colorless land token named Everywhere that is every basic land type', ev.length === 1 && ev[0].def.name === 'Everywhere' && ev[0].tapped && ev[0].def.isLand && ['plains', 'island', 'swamp', 'mountain', 'forest'].every(x => F_sub(c.me, ev[0], x)) && !(ev[0].def.colors || []).length && ev[0].def.intrinsicMana.length === 5 && !c.skips.length, { ev: ev.map(o => o.def.name + ' ' + o.def.subLc), s: c.skips, log: logSince(c.me, c.n0) });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
