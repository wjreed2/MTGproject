#!/usr/bin/env node
'use strict';
// engine2/sim (XY): the house deck xyris-wheels, card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-xy.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-xy.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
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
const lands = (g, put, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name)); return out; };
const tokens = (g, n) => g.bf.filter(o => o.isToken && (!n || o.def.name === n));
const logOf = g => g.log.map(l => l.text || String(l));
const pt = o => { const c = (o.home).chars(o); return c.power + '/' + c.toughness; };
const ctr = (o, k) => ((o.counters || {})[k || '+1/+1'] || 0);
function attackWith(t, ag, pairs, blocks) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => (x !== ag && blocks ? blocks : new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
/** Cast `name` from hand; `aim` = what its own-target / any-target / Aura choice falls on. Returns { o, info, cands }. */
function cast(t, g, put, name, aim, o2) {
  const seen = { own: null, any: null, copy: null };
  const one = c => (aim && c.includes(aim) ? [aim] : []);
  g.pilot.chooseOwnTargets = (gg, c) => { seen.own = c.slice(); return one(c); };
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; seen.any = l.slice(); return one(l); };
  g.pilot.chooseCreatures = (gg, c) => { seen.copy = c.slice(); return one(c); };
  g.pilot.chooseAuraHost = () => aim || null;
  // "any target" damage: the AI pilot aims it at a player; with an aim, it goes at that permanent (the live any-target hook)
  const hadAny = Object.prototype.hasOwnProperty.call(g.pilot, 'chooseAnyTarget'), any0 = g.pilot.chooseAnyTarget;
  if (aim && !(o2 && o2.noAny)) g.pilot.chooseAnyTarget = (gg, c, w) => { seen.any = (seen.any || []).concat([aim]); return { obj: aim }; };
  const o = put(g, name, 'hand');
  const was = t.active; if (!(o2 && o2.keepActive)) t.active = g;
  const info = g.castable(o, 'hand'), lib = g.you.library.length;
  if (info) { g.cast(o, info); g.flush(); if (t.run) t.run(); for (const x of t.games) x.flush(); }
  t.active = was;
  if (aim && !(o2 && o2.noAny)) { if (hadAny) g.pilot.chooseAnyTarget = any0; else delete g.pilot.chooseAnyTarget; }
  return { o, info, seen, drew: lib - g.you.library.length };
}
const names = l => (l || []).map(o => o.def.name).sort();
const activate = (t, g, o, k) => { const rec = o.def.activated[k || 0]; const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); g.flush(); t.run(); } return info; };

console.log('module: XY (xyris-wheels house deck)');
const resolveAll = (t, g) => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
const sick0 = g => { for (const o of g.bf) o.sick = false; };
const creatures = g => g.bf.filter(o => g.isCreature(o)).map(o => o.def.name).sort();

// ───────────────────────────── Jeska's Will ─────────────────────────────
console.log('Jeska\'s Will — "Choose one. If you control a commander as you cast this spell, you may choose both instead. • Add {R} for each card in target opponent\'s hand. • Exile the top three cards of your library. You may play them this turn."');
const fillHand = (h, n) => { while (h.you.hand.length < n && h.you.library.length) h.move(h.you.library[0], 'hand'); h.flush(); };
{ // no commander on the battlefield: one mode only; the mana mode counts the TARGETED opponent's hand
  const { t, g, put } = pod([["Jeska's Will"], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, th] = g; lands(me, put, 'Mountain', 3);
  fillHand(op, 2); fillHand(th, 5);
  const seen = []; me.pilot.chooseModes = function (gg, e) { seen.push({ choose: e.modes.choose || 1, upTo: !!e.modes.upTo }); return [0]; };
  const o = put(me, "Jeska's Will", 'hand'); t.active = me;
  me.cast(o, me.castable(o, 'hand')); me.flush();
  check('with no commander on the battlefield only one mode may be chosen', seen.length === 1 && seen[0].choose === 1 && !seen[0].upTo, seen);
  check('"Add {R} for each card in target opponent\'s hand": the AI targets the fuller hand (5) and gets RRRRR', me.you.pool.filter(x => x === 'R').length === 5, me.you.pool);
  check('nothing skipped', !skipsOf(me, "Jeska's Will").length, skipsOf(me, "Jeska's Will"));
}
{ // the target is chosen on the stack: the other opponent is chosen when told to, its hand is what counts
  const { t, g, put } = pod([["Jeska's Will"], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, th] = g; lands(me, put, 'Mountain', 3);
  fillHand(op, 2); fillHand(th, 5);
  me.pilot.chooseModes = () => [0];
  const o = put(me, "Jeska's Will", 'hand'); t.active = me;
  const E = require('../engine2/sim/effects');
  const ctx = { src: o, spell: true }; const effs = o.def.statics[0].a.effects;
  me.targetOpp = function () { return this.opps.find(p => p.game === op); }; me.pilot.chooseTargetPlayer = () => null;
  E.announce(me, effs, ctx);
  const pick = [...(ctx.tpPick || new Map()).values()][0];
  check('the opponent is chosen as a target when the spell is cast (601.2c)', !!pick && pick.opp && pick.opp.game === op, pick && pick.opp && pick.opp.game.name);
  fillHand(op, 4);   // the hand grows before it resolves: counted as it resolves
  E.run(me, effs, ctx);
  check('it counts that player\'s hand as it resolves (4): RRRR', me.you.pool.filter(x => x === 'R').length === 4, me.you.pool);
  me.you.pool.length = 0;
  op.youHexproof = op.turnKey;  op.playerHexproof = () => true;
  check('the only target has become illegal (hexproof): the spell does not resolve', E.fizzles(me, ctx) === true);
}
{ // a commander on the battlefield: "you may choose both instead"; both modes happen
  const { t, g, put } = pod([["Jeska's Will", 'Opt', 'Hill Giant', 'Llanowar Elves'], ['Hill Giant']]);
  const [me, op] = g; lands(me, put, 'Mountain', 3); lands(me, put, 'Forest', 2); lands(me, put, 'Island', 1);
  fillHand(op, 3);
  me.move(me.commander, 'battlefield'); me.flush();
  const seen = []; const cm = me.pilot.chooseModes;
  me.pilot.chooseModes = function (gg, e, ctx) { seen.push({ choose: e.modes.choose || 1, upTo: !!e.modes.upTo }); return cm.call(this, gg, e, ctx); };
  const o = put(me, "Jeska's Will", 'hand');
  // the top three cards of the library: known ones
  for (const nm of ['Opt', 'Hill Giant', 'Llanowar Elves']) { const c = me.you.library.find(x => x.def.name === nm); me.you.library.splice(me.you.library.indexOf(c), 1); me.you.library.unshift(c); }
  const top3 = me.you.library.slice(0, 3);
  t.active = me; me.cast(o, me.castable(o, 'hand')); me.flush();
  check('with a commander on the battlefield the choice is one or both (choose 2, up to)', seen.length === 1 && seen[0].choose === 2 && seen[0].upTo, seen);
  check('both modes: RRR for the opponent\'s 3 cards', me.you.pool.filter(x => x === 'R').length === 3, me.you.pool);
  check('"Exile the top three cards of your library": those three are in exile', top3.every(c => c.zone === 'exile'), top3.map(c => c.zone));
  check('"You may play them this turn": each may be played from exile now, and can be paid for', top3.every(c => me.exilePlayable(c) && !!me.castable(c, 'exile')), top3.map(c => [c.def.name, me.exilePlayable(c), !!me.castable(c, 'exile')]));
  const sp = top3.find(c => c.def.name === 'Llanowar Elves'); me.cast(sp, me.castable(sp, 'exile')); me.flush(); t.run();
  check('one of them is really cast from exile and resolves', sp.zone === 'battlefield', sp.zone);
  const op1 = top3.find(c => c.def.name === 'Opt');
  t.active = op;      // the next player's turn
  check('…only this turn: on the next player\'s turn the exiled Opt can no longer be played', !me.exilePlayable(op1));
}
{ // cast on an opponent's turn (an instant): playable for the rest of THAT turn only, not through the turns after it
  const { t, g, put } = pod([["Jeska's Will", 'Opt'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, th] = g; lands(me, put, 'Mountain', 3); lands(me, put, 'Island', 1);
  me.pilot.chooseModes = () => [1];
  const o = put(me, "Jeska's Will", 'hand');
  const c = me.you.library.find(x => x.def.name === 'Opt'); me.you.library.splice(me.you.library.indexOf(c), 1); me.you.library.unshift(c);
  t.active = op; op.phase = 'main1';
  me.cast(o, me.castable(o, 'hand')); me.flush(); t.run();
  check('on P2\'s turn: Opt was exiled and may be played during this turn', c.zone === 'exile' && me.exilePlayable(c));
  t.active = th;
  check('on P3\'s turn after it: no longer (it was "this turn")', !me.exilePlayable(c));
}
{ // a commander you control that is not yours counts too; your own commander in the command zone does not
  const F2 = require('../engine2/sim/filter');
  const { t, g, put } = pod([["Jeska's Will"], ['Hill Giant']]);
  const [me, op] = g;
  check('"you control a commander": not with yours in the command zone', !F2.controlsCommander(me));
  op.move(op.commander, 'battlefield'); op.flush();
  check('not with an opponent\'s commander under their control', !F2.controlsCommander(me));
}

// ───────────────────────────── Twinferno ─────────────────────────────
console.log('Twinferno — "Choose one — • When you cast your next instant or sorcery spell this turn, copy that spell. You may choose new targets for the copy. • Target creature you control gains double strike until end of turn."');
{ // mode 1: a creature spell does not use it up; the next instant is copied once, the copy may take a new target; the one after is not
  const { t, g, put } = pod([['Twinferno', 'Lightning Bolt', 'Llanowar Elves', 'Opt'], ['Hill Giant', 'Llanowar Elves']]);
  const [me, op] = g; lands(me, put, 'Mountain', 4); lands(me, put, 'Forest', 1); lands(me, put, 'Island', 1);
  const hg = put(op, 'Hill Giant'), el = put(op, 'Llanowar Elves');
  me.pilot.chooseModes = () => [0]; t.active = me;
  const o = put(me, 'Twinferno', 'hand'); me.cast(o, me.castable(o, 'hand')); me.flush(); t.run();
  check('mode 1 sets up the delayed trigger; nothing skipped', (me.delayedCast || []).length === 1 && !skipsOf(me, 'Twinferno').length, skipsOf(me, 'Twinferno'));
  const e1 = put(me, 'Llanowar Elves', 'hand'); me.cast(e1, me.castable(e1, 'hand')); me.flush(); t.run();
  check('a creature spell is not an instant or sorcery: still waiting', (me.delayedCast || []).length === 1);
  // the Bolt at the Hill Giant; the copy's new target: the Elves (the AI spreads a copy to another target)
  let calls = 0; me.pilot.chooseAnyTarget = (gg, c) => (calls++ === 0 ? { obj: hg } : { obj: el });
  const b = put(me, 'Lightning Bolt', 'hand'); me.cast(b, me.castable(b, 'hand')); me.flush(); t.run(); me.flush();
  check('"copy that spell": Lightning Bolt is copied once (a triggered ability on the stack)', logOf(me).filter(l => /copy Lightning Bolt/.test(l)).length === 1, logOf(me).slice(-8));
  check('"You may choose new targets for the copy": the copy hit the Elves, the spell hit the Hill Giant', el.zone === 'graveyard' && hg.zone === 'graveyard', [el.zone, hg.zone]);
  check('the delayed trigger is used up', !(me.delayedCast || []).length);
  const n0 = logOf(me).length; const op2 = put(me, 'Opt', 'hand'); me.cast(op2, me.castable(op2, 'hand')); me.flush(); t.run();
  check('the next instant after it is not copied', !logOf(me).slice(n0).some(l => /copy Opt/.test(l)));
}
{ // "this turn": a spell next turn is not copied; an opponent's spell does not trigger it
  const { t, g, put } = pod([['Twinferno', 'Opt'], ['Opt']]);
  const [me, op] = g; lands(me, put, 'Mountain', 2); lands(me, put, 'Island', 1); lands(op, put, 'Island', 1);
  me.pilot.chooseModes = () => [0]; t.active = me;
  const o = put(me, 'Twinferno', 'hand'); me.cast(o, me.castable(o, 'hand')); me.flush(); t.run();
  const q = put(op, 'Opt', 'hand'); op.cast(q, op.castable(q, 'hand')); op.flush(); t.run();
  check('an opponent\'s instant does not trigger it', !logOf(me).some(l => /copy Opt/.test(l)) && (me.delayedCast || []).length === 1);
  t.active = op;   // the turn has passed
  const m = put(me, 'Opt', 'hand'); me.cast(m, me.castable(m, 'hand')); me.flush(); t.run();
  check('on a later turn your instant is not copied', !logOf(me).some(l => /copy Opt/.test(l)));
}
{ // mode 2: target creature you control gains double strike until end of turn (chosen on the stack)
  const { t, g, put } = pod([['Twinferno', 'Hill Giant', 'Llanowar Elves'], ['Llanowar Elves']]);
  const [me, op] = g; lands(me, put, 'Mountain', 2);
  const hg = put(me, 'Hill Giant'); const mine = put(me, 'Llanowar Elves'); const el = put(op, 'Llanowar Elves');
  { const E = require('../engine2/sim/effects'); const o = put(me, 'Twinferno', 'hand'); const ctx = { src: o, spell: true }; let c0 = null;
    const p0 = me.pilot.chooseOwnTargets; me.pilot.chooseOwnTargets = (gg, c, n) => { c0 = c0 || c.slice(); return [mine]; }; me.pilot.chooseModes = () => [1]; t.active = me;
    E.announce(me, o.def.statics[0].a.effects, ctx); me.pilot.chooseOwnTargets = p0;
    const picked = [...ctx.picked.values()].flat();
    check('the target is chosen as it is cast: one creature you control (the AI takes the Hill Giant)', picked.length === 1 && picked[0] === hg, names(picked));
    me.move(o, 'library'); }
  me.pilot.chooseModes = () => [1];
  const offered = []; const r = cast(t, me, put, 'Twinferno', hg);
  check('nothing skipped', !skipsOf(me, 'Twinferno').length, skipsOf(me, 'Twinferno'));
  check('"Target creature you control gains double strike"', me.hasKw(hg, 'double strike') || me.hasKw(hg, 'double_strike'), [...(me.chars(hg).keywords || [])]);
  const lf = op.you.life; attackWith(t, me, [[hg, op]]);
  check('it deals combat damage twice (3 + 3)', lf - op.you.life === 6, lf - op.you.life);
  for (const x of t.games) { for (const o of x.bf) if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot'); x.dirty(); }
  t.cleanup && t.cleanup();
  check('"until end of turn": gone after cleanup', !(me.hasKw(hg, 'double strike') || me.hasKw(hg, 'double_strike')));
}

// ───────────────────────────── Chaos Warp ─────────────────────────────
console.log('Chaos Warp — "The owner of target permanent shuffles it into their library, then reveals the top card of their library. If it\'s a permanent card, they put it onto the battlefield."');
for (const top of ['Hill Giant', 'Opt']) {
  const { t, g, put } = pod([['Chaos Warp'], ['Llanowar Elves', 'Hill Giant', 'Opt', 'Sol Ring']]);
  const [me, op] = g; lands(me, put, 'Mountain', 3);
  const el = put(op, 'Llanowar Elves');
  const keep = op.you.library.find(x => x.def.name === top), ring = op.you.library.find(x => x.def.name === 'Sol Ring');
  op.you.library = [keep, ring];
  let shuffled = 0; const sh0 = op.shuffle; op.shuffle = function (l) { shuffled++; l.sort((a, b) => (a === keep ? -1 : b === keep ? 1 : 0)); };   // a shuffle that leaves `keep` on top
  const r = cast(t, me, put, 'Chaos Warp', el); op.shuffle = sh0;
  check(`[top: ${top}] the target permanent is shuffled into its owner's library (not put on the bottom)`, el.zone === 'library' && shuffled === 1 && op.you.library.includes(el), [el.zone, shuffled]);
  if (top === 'Hill Giant') {
    check('"reveals the top card … If it\'s a permanent card, they put it onto the battlefield": Hill Giant is on its owner\'s battlefield', keep.zone === 'battlefield' && op.bf.includes(keep) && !me.bf.includes(keep), keep.zone);
    check('the revealed card is seen by everyone (log)', logOf(op).some(l => /reveals Hill Giant/.test(l)));
  } else {
    check('a nonpermanent card (Opt) is revealed and stays on top of the library', keep.zone === 'library' && op.you.library[0] === keep && logOf(op).some(l => /reveals Opt/.test(l)), [keep.zone, op.you.library.indexOf(keep)]);
  }
  check('nothing skipped', !skipsOf(me, 'Chaos Warp').length, skipsOf(me, 'Chaos Warp'));
}
{ // any permanent: your own land; you are its owner, so YOU reveal and put the permanent onto your battlefield
  const { t, g, put } = pod([['Chaos Warp', 'Sol Ring'], ['Hill Giant']]);
  const [me, op] = g; const ls = lands(me, put, 'Mountain', 4);
  const ring = me.you.library.find(x => x.def.name === 'Sol Ring');
  const sh0 = me.shuffle; me.shuffle = function (l) { l.sort((a, b) => (a === ring ? -1 : b === ring ? 1 : 0)); };
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => [ls[3]];
  me.pilot.chooseOwnTargets = () => [ls[3]];
  const o = put(me, 'Chaos Warp', 'hand'); t.active = me;
  const E = require('../engine2/sim/effects'); const ctx = { src: o, spell: true };
  E.announce(me, o.def.statics[0].a.effects, ctx); ctx.picked.set([...ctx.picked.keys()][0], [ls[3]]);
  me.move(o, 'stack'); E.run(me, o.def.statics[0].a.effects, ctx); me.flush(); me.shuffle = sh0;
  check('your own land is shuffled into your library; you reveal Sol Ring and put it onto your battlefield', ls[3].zone === 'library' && ring.zone === 'battlefield' && me.bf.includes(ring), [ls[3].zone, ring.zone]);
}
{ // a permanent you control but an opponent owns (borrowed): ITS OWNER shuffles it in, reveals, and gets the permanent
  const { t, g, put } = pod([['Chaos Warp'], ['Hill Giant', 'Sol Ring']]);
  const [me, op] = g; lands(me, put, 'Mountain', 3);
  const hg = put(op, 'Hill Giant'); const st = me.takeControl ? me.takeControl(hg, {}) : null; me.flush(); op.flush();
  if (st) {
    const ring = op.you.library.find(x => x.def.name === 'Sol Ring');
    const sh0 = op.shuffle; op.shuffle = function (l) { l.sort((a, b) => (a === ring ? -1 : b === ring ? 1 : 0)); };
    const o = put(me, 'Chaos Warp', 'hand'); t.active = me;
    const E = require('../engine2/sim/effects'); const ctx = { src: o, spell: true };
    me.pilot.chooseEnemyTargets = (gg, c) => [st]; me.pilot.chooseOwnTargets = () => [st];
    E.announce(me, o.def.statics[0].a.effects, ctx); ctx.picked.set([...ctx.picked.keys()][0], [st]);
    me.move(o, 'stack'); E.run(me, o.def.statics[0].a.effects, ctx); me.flush(); op.flush(); op.shuffle = sh0;
    check('the borrowed Hill Giant goes into its OWNER\'s library; the owner reveals Sol Ring and puts it onto their battlefield', hg.zone === 'library' && op.you.library.includes(hg) && ring.zone === 'battlefield' && op.bf.includes(ring) && !me.bf.includes(ring), [hg.zone, ring.zone]);
  } else check('takeControl exists', false);
}

// ───────────────────────────── Beastmaster Ascension ─────────────────────────────
console.log('Beastmaster Ascension — "Whenever a creature you control attacks, you may put a quest counter on this enchantment. / As long as this enchantment has seven or more quest counters on it, creatures you control get +5/+5."');
{
  const { t, g, put } = pod([['Beastmaster Ascension', 'Hill Giant', 'Llanowar Elves'], ['Hill Giant x2']]);
  const [me, op] = g;
  const ba = put(me, 'Beastmaster Ascension'); const hg = put(me, 'Hill Giant'); const el = put(me, 'Llanowar Elves'); const ohg = put(op, 'Hill Giant');
  ba.counters = { quest: 4 }; me.dirty();
  const asks = []; me.pilot.chooseMay = (gg, ctx, text) => { asks.push(text); return true; };
  attackWith(t, me, [[hg, op], [el, op]]);
  check('"Whenever a creature you control attacks": one trigger per attacking creature (two), each a "you may"', logOf(me).filter(l => /Beastmaster Ascension triggers/.test(l)).length === 2 && asks.filter(a => /quest counter/i.test(a)).length === 2, [asks]);
  check('…each puts a quest counter on it (4 → 6)', ba.counters.quest === 6, ba.counters);
  check('six counters: no bonus yet', pt(hg) === '3/3' && pt(el) === '1/1', [pt(hg), pt(el)]);
  me.addCounter(ba, 'quest', 1); me.dirty();
  check('"seven or more quest counters": creatures you control get +5/+5', pt(hg) === '8/8' && pt(el) === '6/6', [pt(hg), pt(el)]);
  check('…not the opponents\' creatures', pt(ohg) === '3/3', pt(ohg));
  me.pilot.chooseMay = () => false;
  for (const o of me.bf) { o.tapped = false; o.sick = false; }
  attackWith(t, me, [[hg, op]]);
  check('declining the "may": no counter added', ba.counters.quest === 7, ba.counters);
  const o2 = put(op, 'Hill Giant'); o2.sick = false;
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  const n0 = ba.counters.quest; attackWith(t, op, [[o2, me]]);
  check('an opponent\'s attacking creature does not trigger it', ba.counters.quest === n0, ba.counters);
  me.move(ba, 'graveyard'); me.dirty();
  check('when it leaves, the bonus ends', pt(hg) === '3/3', pt(hg));
  check('nothing skipped', !skipsOf(me, 'Beastmaster Ascension').length, skipsOf(me, 'Beastmaster Ascension'));
}

// ───────────────────────────── Triskaidekaphile ─────────────────────────────
console.log('Triskaidekaphile — "You have no maximum hand size. / At the beginning of your upkeep, if you have exactly thirteen cards in your hand, you win the game. / {3}{U}: Draw a card."');
for (const n of [12, 13, 14]) {
  const { t, g, put } = pod([['Triskaidekaphile'], ['Hill Giant']]);
  const [me, op] = g; put(me, 'Triskaidekaphile');
  while (me.you.hand.length < n) me.move(me.you.library[0], 'hand'); me.flush();
  t.active = me; me.emit('upkeep'); t.settle(); t.run(); me.flush();
  check(`${n} cards in hand at your upkeep: ${n === 13 ? 'you win the game' : 'nothing'}`, n === 13 ? (t.over && t.winner === me) : !t.over, [t.over, t.winner && t.winner.name]);
}
{ // intervening "if" (603.4): 13 as it triggers, 14 as it resolves: no win
  const { t, g, put } = pod([['Triskaidekaphile'], ['Hill Giant']]);
  const [me] = g; put(me, 'Triskaidekaphile');
  while (me.you.hand.length < 13) me.move(me.you.library[0], 'hand'); me.flush();
  t.active = me; me.emit('upkeep'); t.collect();
  const onStack = t.stack.some(it => it.trigger || (it.src && it.src.def.name === 'Triskaidekaphile'));
  me.move(me.you.library[0], 'hand'); me.flush();
  t.run(); me.flush();
  check('it triggers with 13; a card drawn in response (14 on resolution): no win', onStack && !t.over, [onStack, t.over]);
}
{ // an opponent's upkeep: not yours
  const { t, g, put } = pod([['Triskaidekaphile'], ['Hill Giant']]);
  const [me, op] = g; put(me, 'Triskaidekaphile');
  while (me.you.hand.length < 13) me.move(me.you.library[0], 'hand'); me.flush();
  t.active = op; op.emit('upkeep'); t.settle(); t.run();
  check('on an opponent\'s upkeep it does not trigger', !t.over);
}
{ // no maximum hand size; {3}{U}: draw a card
  const { t, g, put } = pod([['Triskaidekaphile'], ['Hill Giant']]);
  const [me] = g; const tk = put(me, 'Triskaidekaphile'); lands(me, put, 'Island', 4);
  while (me.you.hand.length < 10) me.move(me.you.library[0], 'hand'); me.flush();
  check('"You have no maximum hand size"', !!me.you.noMaxHand);
  const h0 = me.you.hand.length, l0 = me.you.library.length; t.active = me;
  const info = activate(t, me, tk, 0);
  check('"{3}{U}: Draw a card": costs {3}{U}, draws one', !!info && l0 - me.you.library.length === 1 && me.bf.filter(o => o.def.isLand && o.tapped).length === 4, [!!info, l0 - me.you.library.length]);
  me.move(tk, 'graveyard'); me.dirty(); me.flush(); me.chars(me.bf[0]);
  check('without it, the maximum hand size is back', !me.you.noMaxHand, [me.you.noMaxHand, me.maxHandSize()]);
}

// ───────────────────────────── Wayward Swordtooth ─────────────────────────────
console.log('Wayward Swordtooth — "Ascend / You may play an additional land on each of your turns. / This creature can\'t attack or block unless you have the city\'s blessing."');
{
  const { t, g, put } = pod([['Wayward Swordtooth'], ['Hill Giant']]);
  const [me, op] = g;
  const base = me.landPlays();
  const ws = put(me, 'Wayward Swordtooth'); const hg = put(op, 'Hill Giant');
  check('"You may play an additional land on each of your turns": two land plays', me.landPlays() === base + 1, [base, me.landPlays()]);
  t.active = me; me.phase = 'main1';
  const ls = me.you.library.filter(o => o.def.isLand).slice(0, 3); for (const l of ls) me.move(l, 'hand'); me.flush();
  me.you.landsPlayed = 0; let played = 0;
  for (const l of ls) if (me.you.landsPlayed < me.landPlays()) { me.playLand(l); played++; }
  check('…two lands are played this turn, not a third', played === 2 && ls[2].zone === 'hand', ls.map(l => l.zone));
  check('no city\'s blessing (fewer than ten permanents): it can\'t attack', me.hasKw(ws, 'cant_attack') && !me.you.blessing);
  check('…and can\'t block', !t.canBlock(me, ws, op, hg));
  // the AI never declares it; the person is not offered it (the attack prompt's reason)
  const lf = op.you.life; delete me.pilot.chooseAttackers; delete me.pilot.chooseDefender;
  const pilot = sim.makePilot({ interaction: 'fire' }); me.pilot = pilot; t.active = me; me.phase = 'combat'; me.combatPhase(0); me.flush(); t.settle(); me.phase = 'main2';
  check('the AI does not attack with it', op.you.life === lf && !ws.tapped, [op.you.life, ws.tapped]);
  while (me.bf.length < 10) { const l = me.you.library.find(o => o.def.isLand); me.move(l, 'battlefield'); me.flush(); }
  me.sba(); me.flush();
  check('ten permanents with an ascend permanent: you get the city\'s blessing', me.you.blessing === true);
  check('now it can attack and block', !me.hasKw(ws, 'cant_attack') && t.canBlock(me, ws, op, hg));
  me.move(me.bf.find(o => o.def.isLand), 'graveyard'); me.move(me.bf.find(o => o.def.isLand), 'graveyard'); me.sba(); me.flush();
  check('"for the rest of the game": the blessing stays at fewer than ten', me.you.blessing === true && !me.hasKw(ws, 'cant_attack'));
  me.move(ws, 'graveyard'); me.flush();
  check('when it leaves, one land play again', me.landPlays() === base, me.landPlays());
}
{ // no ascend permanent: ten permanents give no blessing
  const { t, g, put } = pod([['Hill Giant'], ['Hill Giant']]);
  const [me] = g; put(me, 'Hill Giant');
  while (me.bf.length < 11) { const l = me.you.library.find(o => o.def.isLand); me.move(l, 'battlefield'); me.flush(); }
  me.sba(); me.flush(); const F2 = require('../engine2/sim/filter');
  check('without a permanent with ascend, eleven permanents give no city\'s blessing', !me.you.blessing && F2.condition(me, { text: "if you have the city's blessing" }, { src: me.bf[0] }) === false);
}

// ───────────────────────────── Roar of Resistance ─────────────────────────────
console.log('Roar of Resistance — "Creature tokens you control have haste. / Whenever one or more creatures attack, you may pay {1}{R}. If you do, creatures attacking your opponents and/or planeswalkers they control get +2/+0 until end of turn."');
{ // your attack: one trigger for the combat; every creature you attack an opponent with gets +2/+0
  const { t, g, put } = pod([['Roar of Resistance', 'Hill Giant', 'Llanowar Elves'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, th] = g; lands(me, put, 'Mountain', 2);
  put(me, 'Roar of Resistance'); const hg = put(me, 'Hill Giant'); const el = put(me, 'Llanowar Elves');
  const l1 = op.you.life, l2 = th.you.life;
  attackWith(t, me, [[hg, op], [el, th]]);
  check('"Whenever one or more creatures attack": it triggers once for two attackers', logOf(me).filter(l => /Roar of Resistance triggers/.test(l)).length === 1);
  check('"you may pay {1}{R}": paid (two Mountains tapped)', me.bf.filter(o => o.def.isLand && o.tapped).length === 2);
  check('"creatures attacking your opponents … get +2/+0": Hill Giant 5 to P2, Elves 3 to P3', l1 - op.you.life === 5 && l2 - th.you.life === 3, [l1 - op.you.life, l2 - th.you.life]);
  check('nothing skipped', !skipsOf(me, 'Roar of Resistance').length, skipsOf(me, 'Roar of Resistance'));
  for (const x of t.games) for (const o of x.bf) if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot');
  for (const x of t.games) x.dirty();
  check('"until end of turn": gone after cleanup', pt(hg) === '3/3', pt(hg));
}
{ // an opponent attacks ANOTHER opponent: it triggers, and their attacker gets +2/+0; an opponent attacking YOU: no bonus for it
  const { t, g, put } = pod([['Roar of Resistance'], ['Hill Giant x2'], ['Hill Giant']]);
  const [me, op, th] = g; lands(me, put, 'Mountain', 4);
  put(me, 'Roar of Resistance');
  const a1 = put(op, 'Hill Giant'), a2 = put(op, 'Hill Giant'); a1.sick = a2.sick = false;
  const lt = th.you.life, lm = me.you.life;
  attackWith(t, op, [[a1, th], [a2, me]]);
  check('an opponent\'s attack triggers it (once)', logOf(me).filter(l => /Roar of Resistance triggers/.test(l)).length === 1, logOf(me).slice(-6));
  check('their creature attacking your opponent P3 gets +2/+0 (5); the one attacking you does not (3)', lt - th.you.life === 5 && lm - me.you.life === 3, [lt - th.you.life, lm - me.you.life]);
  // a second opponent's combat later in the same round triggers it again
  for (const o of me.bf) o.tapped = false;
  const b1 = put(th, 'Hill Giant'); b1.sick = false; const lo = op.you.life;
  attackWith(t, th, [[b1, op]]);
  check('another player\'s combat: it triggers again (+2/+0: 5 damage)', logOf(me).filter(l => /Roar of Resistance triggers/.test(l)).length === 2 && lo - op.you.life === 5, [logOf(me).filter(l => /Roar of Resistance triggers/.test(l)).length, lo - op.you.life]);
}
{ // declining (or unable) to pay: no bonus
  const { t, g, put } = pod([['Roar of Resistance', 'Hill Giant'], ['Hill Giant']]);
  const [me, op] = g;  // no lands: can't pay {1}{R}
  put(me, 'Roar of Resistance'); const hg = put(me, 'Hill Giant');
  const l1 = op.you.life; attackWith(t, me, [[hg, op]]);
  check('it can\'t be paid: no bonus (3 damage)', l1 - op.you.life === 3, l1 - op.you.life);
}
{ // "Creature tokens you control have haste"
  const { t, g, put } = pod([['Roar of Resistance', 'Raise the Alarm', 'Hill Giant'], ['Hill Giant']]);
  const [me, op] = g; lands(me, put, 'Plains', 2);
  put(me, 'Roar of Resistance'); const hg = put(me, 'Hill Giant', 'hand'); me.move(hg, 'battlefield'); hg.sick = true; me.flush();
  cast(t, me, put, 'Raise the Alarm'); me.flush();
  const toks = me.bf.filter(o => o.isToken && me.isCreature(o));
  check('creature tokens you control have haste', toks.length === 2 && toks.every(o => me.hasKw(o, 'haste')), toks.map(o => me.hasKw(o, 'haste')));
  check('a nontoken creature does not', !me.hasKw(hg, 'haste'));
  const ot = op.createToken ? (op.createToken(toks[0].def, {}), op.bf.find(o => o.isToken)) : null;
  check('an opponent\'s token does not', !!ot && !op.hasKw(ot, 'haste'));
}

// ───────────────────── other cards the XY patterns reach (catalogue rule, PROCESS.md) ─────────────────────
console.log('Shared wordings — "choose both instead" (Will of the Abzan, Drown in Dreams), "for each card in target opponent\'s hand" (Rousing Refrain, Gerrard Capashen), "shuffles it into their library" (Oblation, Deglamer), "You have no maximum hand size" (Reliquary Tower, Thought Vessel)');
for (const nm of ['Will of the Abzan', 'Drown in Dreams']) for (const cmdOut of [false, true]) {
  const { t, g, put } = pod([[nm, 'Hill Giant'], ['Hill Giant x2']]);
  const [me, op] = g; lands(me, put, 'Swamp', 3); lands(me, put, 'Island', 3); lands(me, put, 'Forest', 2); lands(me, put, 'Plains', 2);
  put(op, 'Hill Giant');
  put(me, 'Hill Giant', 'graveyard');       // a creature card for Will of the Abzan's second mode: without one that mode cannot be chosen (601.2c)
  if (cmdOut) { me.move(me.commander, 'battlefield'); me.flush(); }
  const seen = []; const cm = me.pilot.chooseModes;
  me.pilot.chooseModes = function (gg, e, ctx) { seen.push({ choose: e.modes.choose || 1, upTo: !!e.modes.upTo }); return cmdOut ? [0, 1] : [0]; };
  const r = cast(t, me, put, nm); me.flush();
  check(`${nm} ${cmdOut ? 'with' : 'without'} a commander on the battlefield: ${cmdOut ? 'one or both modes' : 'one mode'}; it resolves${cmdOut ? ' with both' : ''}`, !!r.info && seen.length >= 1 && seen[0].choose === (cmdOut ? 2 : 1) && !!seen[0].upTo === cmdOut && r.o.zone === 'graveyard', [seen, r.o.zone, skipsOf(me, nm)]);
}
{ // Rousing Refrain: Add {R} for each card in target opponent's hand
  const { t, g, put } = pod([['Rousing Refrain'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, th] = g; lands(me, put, 'Mountain', 5);
  fillHand(op, 6); fillHand(th, 2);
  const o = put(me, 'Rousing Refrain', 'hand'); t.active = me; me.cast(o, me.castable(o, 'hand')); me.flush();
  check('Rousing Refrain: the targeted opponent (the fuller hand, 6) counts: six {R}', me.you.pool.filter(x => x === 'R').length === 6, me.you.pool);
}
{ // Gerrard Capashen: at your upkeep, gain 1 life for each card in target opponent's hand (target chosen as the trigger goes on the stack)
  const { t, g, put } = pod([['Gerrard Capashen'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, th] = g; put(me, 'Gerrard Capashen'); fillHand(op, 3); fillHand(th, 5);
  const l0 = me.you.life; t.active = me; me.emit('upkeep'); t.settle(); t.run(); me.flush();
  check('Gerrard Capashen: gains 1 life for each card in the targeted opponent\'s hand (5)', me.you.life - l0 === 5, me.you.life - l0);
}
for (const nm of ['Oblation', 'Deglamer']) { // the owner shuffles the permanent into their library (not the bottom)
  const { t, g, put } = pod([[nm], ['Sol Ring', 'Hill Giant']]);
  const [me, op] = g; lands(me, put, 'Plains', 2); lands(me, put, 'Forest', 2);
  const ring = put(op, 'Sol Ring'); let sh = 0; const s0 = op.shuffle; op.shuffle = function (l) { sh++; return s0.call(this, l); };
  const h0 = op.you.hand.length;
  me.pilot.chooseEnemyTargets = (gg, c) => (c.includes(ring) ? [ring] : c.slice(0, 1));
  cast(t, me, put, nm, ring); op.shuffle = s0;
  check(`${nm}: Sol Ring is shuffled into its owner's library`, ring.zone === 'library' && sh >= 1, [ring.zone, sh]);
  if (nm === 'Oblation') check('Oblation: …then its owner draws two cards', op.you.hand.length - h0 === 2, op.you.hand.length - h0);
}
for (const nm of ['Reliquary Tower', 'Thought Vessel']) {
  const { t, g, put } = pod([[nm], ['Hill Giant']]);
  const [me] = g; check(`${nm}: no maximum hand size before it is out? no`, !me.you.noMaxHand);
  const o = put(me, nm); check(`${nm}: "You have no maximum hand size" while you control it`, !!me.you.noMaxHand);
  me.move(o, 'graveyard'); me.flush(); check(`${nm}: …not after it leaves`, !me.you.noMaxHand);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
