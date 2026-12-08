#!/usr/bin/env node
'use strict';
// engine2/sim: ability costs "Exile N cards from your graveyard" (N, X, a kind of card, "and this creature"), "Discard your
// hand", and "Sacrifice this creature" (and a second named creature), for the cards that use them. Each card's every
// sentence through the kernel at a small table, asserting what its Oracle text says (real rows and CardIRs from
// scripts/fixtures/playtest-cards-sb.json).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-sb.json'), require('./fixtures/playtest-cards.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 14 }))).concat(['Hill Giant', 'Elvish Mystic', 'Lightning Bolt', 'Murder'].filter(n => !names.includes(n)).map(n => Object.assign({}, row(n), { qty: 3 }))) });
/** A table of seats, each with its own named cards; turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== (zone || 'battlefield'))).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name)); return out; };
const fill = (g, put, n, name) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name || 'Island', 'graveyard')); return out; };
const plus = o => (o.counters && o.counters['+1/+1']) || 0;
const names = xs => xs.map(o => o.def.name);
const gyN = g => g.you.graveyard.length;
const exN = g => g.you.exile.length;
const recOf = (o, text) => { const r = o.def.activated.find(x => String(x.a.text || '').includes(text)); if (!r) throw new Error('no ability: ' + text); return r; };
/**
 * Activate `rec` of `obj`: returns { info, seen } where `seen` is the state when the ability reached the stack (the cost
 * was paid by then), or { info: null } if it cannot be activated. opts.counter: the ability is countered on the stack
 * (it does nothing when it would resolve); opts.respond(item): something done in response, before it resolves.
 */
function act(me, t, obj, rec, opts) {
  opts = opts || {};
  const info = me.activatable(obj, rec);
  if (!info) return { info: null };
  if (opts.x != null) info.x = opts.x;
  const push0 = t.push; let seen = null;
  t.push = function (item) {
    if (item.kind === 'ability' && item.src === obj && !seen) {
      seen = { gy: gyN(me), ex: exN(me), hand: me.you.hand.length, zone: obj.zone, tapped: obj.tapped, stack: t.stack.length };
      if (opts.respond) opts.respond(item);
      if (opts.counter) item.resolve = () => {};
    }
    return push0.apply(this, arguments);
  };
  try { me.activate(obj, rec, info); me.flush(); } finally { delete t.push; }
  return { info, seen };
}
const manaFor = (g, put, spec) => { for (const [n, c] of Object.entries(spec)) lands(g, put, n, c); };

/** One combat for `ag`: `pairs` = [[attacker, defending game]]; no blocks. */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = x.pilot._blocks || (() => new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0;
  for (let c = 0; c <= ag.extraCombats && c < 6; c++) ag.combatPhase(c);
  ag.flush();
}
/** The end of the turn: "until end of turn" effects wear off. */
const endTurn = (t, g) => { for (const x of t.games) { for (const o of x.bf) { o.damage = 0; if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot'); } x.dirty(); } };

// ───────────────────────── Group 1: Exile N cards from your graveyard ─────────────────────────

console.log('Grim Lavamancer: {R}, {T}, Exile two cards from your graveyard: 2 damage to any target');
{
  const { t, g, put } = pod([['Grim Lavamancer'], []]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 1 });
  const gl = put(me, 'Grim Lavamancer');
  const rec = gl.def.activated[0];
  const fl = fill(me, put, 1);
  check('one card in the graveyard: it cannot be activated', !me.activatable(gl, rec));
  const two = fill(me, put, 1, 'Swamp');
  const life0 = op.you.life;
  const r = act(me, t, gl, rec);
  check('with two it can; both are exiled (a real zone move); the Lavamancer is tapped', !!r.info && fl[0].zone === 'exile' && two[0].zone === 'exile' && gl.tapped && gyN(me) === 0, { gy: gyN(me) });
  check('the cost was paid by the time the ability went on the stack', r.seen && r.seen.gy === 0 && r.seen.ex === 2 && r.seen.tapped, r.seen);
  check('it deals 2 damage to the target (the only one: the opponent)', op.you.life === life0 - 2, op.you.life);
}
{
  const { t, g, put } = pod([['Grim Lavamancer', 'Elvish Mystic'], ['Elvish Mystic']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 1 });
  const gl = put(me, 'Grim Lavamancer'); const bk = put(op, 'Elvish Mystic');
  const keep = put(me, 'Hill Giant', 'graveyard'), a = put(me, 'Island', 'graveyard'), b = put(me, 'Swamp', 'graveyard');
  me.pilot.chooseExileFromGraveyard = (gg, c, n) => c.filter(o => o !== keep).slice(0, n);
  const r = act(me, t, gl, gl.def.activated[0], { counter: true });
  check('the ability is countered: the two cards the player chose were exiled anyway (the third stayed), nothing was damaged', a.zone === 'exile' && b.zone === 'exile' && keep.zone === 'graveyard' && !bk.damage && bk.zone === 'battlefield', { a: a.zone, b: b.zone, keep: keep.zone, dmg: bk.damage });
}
{
  const { t, g, put } = pod([['Grim Lavamancer', 'Hill Giant', 'Murder'], ['Elvish Mystic']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 1 });
  const gl = put(me, 'Grim Lavamancer'); const bk = put(op, 'Elvish Mystic');
  fill(me, put, 2);
  me.pilot.chooseAnyTarget = () => ({ obj: bk });
  act(me, t, gl, gl.def.activated[0]);
  check('2 damage kills an opposing creature it is aimed at', bk.zone === 'graveyard', bk.zone);
}
{
  // the AI exiles what it can spare, not a card it can cast from the graveyard (flashback)
  const { t, g, put } = pod([['Grim Lavamancer', 'Hill Giant', 'Dread Return'], ['Hill Giant']]);
  const me = g[0]; manaFor(me, put, { Mountain: 1 });
  const gl = put(me, 'Grim Lavamancer');
  const fb = put(me, 'Dread Return', 'graveyard'), a = put(me, 'Island', 'graveyard'), b = put(me, 'Swamp', 'graveyard');
  const pick = me.pilot.chooseExileFromGraveyard(me, [fb, a, b], 2);
  check('AI: it exiles the two spare cards, not the card with flashback', !pick.includes(fb) && pick.length === 2, names(pick));
}

console.log('Psychic Frog: combat damage draw; Discard a card: +1/+1 counter; Exile three cards from your graveyard: flying until end of turn');
{
  const { t, g, put } = pod([['Psychic Frog'], []]);
  const me = g[0], op = g[1];
  const pf = put(me, 'Psychic Frog'); const rec = recOf(pf, 'Exile three cards');
  fill(me, put, 2);
  check('two cards: the flying ability cannot be activated', !me.activatable(pf, rec));
  fill(me, put, 1, 'Swamp');
  check('before: no flying', !me.hasKw(pf, 'flying'));
  const r = act(me, t, pf, rec);
  check('three: activated; all three exiled; the Frog has flying', !!r.info && gyN(me) === 0 && exN(me) === 3 && me.hasKw(pf, 'flying'), { gy: gyN(me), fly: me.hasKw(pf, 'flying') });
  endTurn(t, g);
  check('until end of turn: gone at the next turn', !me.hasKw(pf, 'flying'));
}
{
  const { t, g, put } = pod([['Psychic Frog', 'Hill Giant'], []]);
  const me = g[0], op = g[1];
  const pf = put(me, 'Psychic Frog'); const rec = recOf(pf, 'Discard a card');
  check('no card in hand: the discard cost cannot be paid', !me.activatable(pf, rec));
  const hg = put(me, 'Hill Giant', 'hand');
  const r = act(me, t, pf, rec);
  check('Discard a card: a real discard, then a +1/+1 counter on the Frog', !!r.info && hg.zone === 'graveyard' && plus(pf) === 1, { z: hg.zone, c: plus(pf) });
  check('the cost was paid before the ability was on the stack', r.seen && r.seen.hand === 0, r.seen);
}
{
  const { t, g, put } = pod([['Psychic Frog', 'Hill Giant'], []]);
  const me = g[0], op = g[1];
  const pf = put(me, 'Psychic Frog');   const hand0 = me.you.hand.length, lib0 = me.you.library.length, life0 = op.you.life;
  attackWith(t, me, [[pf, op]]);
  check('combat damage to a player: draw a card', me.you.hand.length === hand0 + 1 && me.you.library.length === lib0 - 1 && op.you.life === life0 - 1, { hand: me.you.hand.length - hand0, life: op.you.life });
}


console.log('Mines of Moria: enters tapped unless you control a legendary creature; {T}: Add {R}; {3}{R}, {T}, Exile three cards from your graveyard: two Treasure tokens');
{
  const { t, g, put } = pod([['Mines of Moria', 'Sigarda, Heron\'s Grace'], []]);
  const me = g[0];
  const mm = put(me, 'Mines of Moria');
  check('no legendary creature: it enters tapped', mm.tapped === true, mm.tapped);
  const sig = put(me, 'Sigarda, Heron\'s Grace');
  const mm2 = (() => { const p2 = pod([['Mines of Moria', 'Sigarda, Heron\'s Grace'], []]); const m = p2.g[0]; p2.put(m, 'Sigarda, Heron\'s Grace'); return p2.put(m, 'Mines of Moria'); })();
  check('with a legendary creature (Sigarda): it enters untapped', mm2.tapped === false, mm2.tapped);
  mm.tapped = false; me.dirty();
  manaFor(me, put, { Mountain: 4 });
  const rec = recOf(mm, 'Exile three cards');
  fill(me, put, 2);
  check('two cards in the graveyard: no activation', !me.activatable(mm, rec));
  fill(me, put, 1, 'Swamp');
  const r = act(me, t, mm, rec);
  const tr = me.bf.filter(o => o.def.name === 'Treasure');
  check('three: {3}{R}, tap, exile all three: two Treasure tokens', !!r.info && gyN(me) === 0 && exN(me) === 3 && tr.length === 2 && mm.tapped, { info: !!r.info, gy: gyN(me), tr: tr.length, sk: skipsOf(me, 'Mines of Moria') });
}

{
  // to a planeswalker: the card is not drawn (FLAGGED sentence)
  const { t, g, put } = pod([['Psychic Frog'], ['Rowan, Fearless Sparkmage']]);
  const me = g[0], op = g[1];
  const pf = put(me, 'Psychic Frog'); const rw = put(op, 'Rowan, Fearless Sparkmage'); rw.counters = { loyalty: 5 };
  me.walkerPlan = new Map([[pf, rw]]);
  const hand0 = me.you.hand.length;
  attackWith(t, me, [[pf, op]]);
  check('combat damage to a planeswalker: loyalty drops (4) but no card is drawn: the sentence is wrong, so the card is FLAGGED', rw.counters.loyalty === 4 && me.you.hand.length === hand0 && skipsOf(me, 'Psychic Frog').some(x => /planeswalker/.test(x)), { loy: rw.counters.loyalty, hand: me.you.hand.length - hand0, sk: skipsOf(me, 'Psychic Frog') });
}

console.log('Sigarda, Heron\'s Grace: {2}, Exile a card from your graveyard: a 1/1 white Human Soldier token');
{
  const { t, g, put } = pod([['Sigarda, Heron\'s Grace'], []]);
  const me = g[0]; manaFor(me, put, { Plains: 2 });
  const sg = put(me, 'Sigarda, Heron\'s Grace'); const rec = recOf(sg, 'Exile a card');
  check('flying', me.hasKw(sg, 'flying'));
  check('no card in the graveyard: the ability cannot be activated', !me.activatable(sg, rec));
  const c0 = fill(me, put, 1)[0];
  const r = act(me, t, sg, rec);
  const tok = me.bf.filter(o => o.isToken);
  check('the card is exiled, two mana paid, and a token appears', !!r.info && c0.zone === 'exile' && tok.length === 1, { tok: tok.length });
  const k = tok[0], ch = k && me.chars(k);
  check('…a 1/1 white Human Soldier creature', !!k && ch.power === 1 && ch.toughness === 1 && me.isCreature(k) && k.def.subLc.includes('human') && k.def.subLc.includes('soldier') && (k.def.colors || []).join('') === 'W', k && { subs: k.def.subLc, colors: k.def.colors });
}

console.log('Bearscape: {1}{G}, Exile two cards from your graveyard: a 2/2 green Bear token');
{
  const { t, g, put } = pod([['Bearscape'], []]);
  const me = g[0]; manaFor(me, put, { Forest: 2 });
  const bs = put(me, 'Bearscape'); const rec = bs.def.activated[0];
  fill(me, put, 1);
  check('one card: cannot be activated', !me.activatable(bs, rec));
  const x = fill(me, put, 1, 'Swamp');
  const r = act(me, t, bs, rec);
  const tok = me.bf.filter(o => o.isToken);
  const ch = tok[0] && me.chars(tok[0]);
  check('two cards exiled; one token: a 2/2 green Bear creature', !!r.info && exN(me) === 2 && tok.length === 1 && ch.power === 2 && ch.toughness === 2 && tok[0].def.subLc.includes('bear') && (tok[0].def.colors || []).join('') === 'G', { n: tok.length, subs: tok[0] && tok[0].def.subLc, c: tok[0] && tok[0].def.colors });
}

console.log('Psychatog: Discard a card: +1/+1 until end of turn; Exile two cards from your graveyard: +1/+1 until end of turn');
{
  const { t, g, put } = pod([['Psychatog', 'Hill Giant'], []]);
  const me = g[0];
  const pt = put(me, 'Psychatog'); const d = recOf(pt, 'Discard a card'), e = recOf(pt, 'Exile two');
  check('empty hand, empty graveyard: neither can be activated', !me.activatable(pt, d) && !me.activatable(pt, e));
  const hg = put(me, 'Hill Giant', 'hand');
  const r1 = act(me, t, pt, d);
  check('Discard a card: it is discarded, Psychatog is 2/3', !!r1.info && hg.zone === 'graveyard' && me.chars(pt).power === 2 && me.chars(pt).toughness === 3, me.chars(pt));
  const r2 = act(me, t, pt, e);   // graveyard now: Hill Giant (1 card)
  check('one card in the graveyard: the exile ability still cannot be activated', !r2.info);
  fill(me, put, 1);
  const r3 = act(me, t, pt, e);
  check('Exile two: both exiled; again +1/+1 (3/4); can be activated again and again (no once-a-turn limit)', !!r3.info && gyN(me) === 0 && me.chars(pt).power === 3, me.chars(pt));
  fill(me, put, 2);
  const r4 = act(me, t, pt, e);
  check('…a second time the same turn', !!r4.info && me.chars(pt).power === 4, me.chars(pt));
  endTurn(t, g);
  check('until end of turn: back to 1/2', me.chars(pt).power === 1 && me.chars(pt).toughness === 2, me.chars(pt));
}

console.log('Sarcatog: Exile two cards from your graveyard: +1/+1 until end of turn; Sacrifice an artifact: +1/+1 until end of turn');
{
  const { t, g, put } = pod([['Sarcatog', 'Ornithopter'], []]);
  const me = g[0];
  const st = put(me, 'Sarcatog'); const e = recOf(st, 'Exile two'), s = recOf(st, 'Sacrifice an artifact');
  check('no artifact, no graveyard: neither', !me.activatable(st, e) && !me.activatable(st, s));
  fill(me, put, 2);
  const r1 = act(me, t, st, e);
  check('Exile two: exiled, 2/3', !!r1.info && exN(me) === 2 && me.chars(st).power === 2, me.chars(st));
  const op = put(me, 'Ornithopter');
  const r2 = act(me, t, st, s);
  check('Sacrifice an artifact: Ornithopter is sacrificed, 3/4', !!r2.info && op.zone === 'graveyard' && me.chars(st).power === 3, { z: op.zone, p: me.chars(st) });
}

console.log('Kessig Wolfrider: menace; {2}{R}, {T}, Exile three cards from your graveyard: a 3/2 red Wolf token');
{
  const { t, g, put } = pod([['Kessig Wolfrider'], []]);
  const me = g[0]; manaFor(me, put, { Mountain: 3 });
  const kw = put(me, 'Kessig Wolfrider'); const rec = kw.def.activated[0];
  check('menace', me.hasKw(kw, 'menace'));
  fill(me, put, 2);
  check('two cards: cannot be activated', !me.activatable(kw, rec));
  fill(me, put, 1, 'Swamp');
  const r = act(me, t, kw, rec);
  const tok = me.bf.filter(o => o.isToken), ch = tok[0] && me.chars(tok[0]);
  check('three exiled, Wolfrider tapped, a 3/2 red Wolf', !!r.info && exN(me) === 3 && kw.tapped && tok.length === 1 && ch.power === 3 && ch.toughness === 2 && tok[0].def.subLc.includes('wolf') && (tok[0].def.colors || []).join('') === 'R', { n: tok.length, ch });
}

console.log('Fleeting Spirit: {W}, Exile three cards from your graveyard: first strike; Discard a card: exile it, return it at the beginning of the next end step');
{
  const { t, g, put } = pod([['Fleeting Spirit', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Plains: 1 });
  const fs = put(me, 'Fleeting Spirit'); const f = recOf(fs, 'first strike'), d = recOf(fs, 'Discard a card');
  fill(me, put, 2);
  check('two cards: no first strike ability', !me.activatable(fs, f));
  fill(me, put, 1, 'Swamp');
  const r = act(me, t, fs, f);
  check('three: exiled, first strike', !!r.info && exN(me) === 3 && me.hasKw(fs, 'first strike'), { ex: exN(me) });
  endTurn(t, g);
  check('…until end of turn', !me.hasKw(fs, 'first strike'));
}
{
  const { t, g, put } = pod([['Fleeting Spirit', 'Hill Giant'], []]);
  const me = g[0];
  const fs = put(me, 'Fleeting Spirit'); const d = recOf(fs, 'Discard a card');
  check('empty hand: cannot be activated', !me.activatable(fs, d));
  const hg = put(me, 'Hill Giant', 'hand');
  me.addCounter(fs, '+1/+1', 1);
  const r = act(me, t, fs, d);
  check('Discard: the card is discarded and the Spirit is exiled', !!r.info && hg.zone === 'graveyard' && fs.zone === 'exile', { hg: hg.zone, fs: fs.zone });
  // the beginning of the next end step
  me.emit('end_step', {}); me.runAt(me.endStep); me.flush(); t.settle(); me.flush();
  check('at the beginning of the next end step it returns to the battlefield under its owner\'s control (a new object: no counter)', fs.zone === 'battlefield' && !plus(fs) && fs.home === me, { z: fs.zone });
}

console.log('Stonerise Spirit: flying; {4}, Exile a card from your graveyard: target creature gains flying until end of turn');
{
  const { t, g, put } = pod([['Stonerise Spirit', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Plains: 4 });
  const ss = put(me, 'Stonerise Spirit'), hg = put(me, 'Hill Giant'); const rec = ss.def.activated[0];
  check('flying', me.hasKw(ss, 'flying'));
  check('empty graveyard: cannot be activated', !me.activatable(ss, rec));
  const c0 = fill(me, put, 1)[0];
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1); me.pilot.chooseCreatures = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1);
  const r = act(me, t, ss, rec);
  check('the card is exiled; a target creature gains flying', !!r.info && c0.zone === 'exile' && me.hasKw(hg, 'flying'), { ss: me.hasKw(ss, 'flying'), hg: me.hasKw(hg, 'flying'), sk: skipsOf(me, 'Stonerise Spirit') });
  endTurn(t, g);
  check('until end of turn', !me.hasKw(hg, 'flying'));
}

console.log('Cabal Surgeon: {2}{B}{B}, {T}, Exile two cards from your graveyard: return target creature card from your graveyard to your hand');
{
  const { t, g, put } = pod([['Cabal Surgeon', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Swamp: 4 });
  const cs = put(me, 'Cabal Surgeon'); const rec = cs.def.activated[0];
  const hg = put(me, 'Hill Giant', 'graveyard');
  check('only one card in the graveyard: cannot be activated (the target is not enough)', !me.activatable(cs, rec));
  const c0 = fill(me, put, 1)[0];
  const c1 = fill(me, put, 1, 'Swamp')[0];
  const r = act(me, t, cs, rec);
  check('activated with three cards: two exiled; the Giant (a creature card) returned to hand', !!r.info && hg.zone === 'hand' && exN(me) === 2, { hg: hg.zone, ex: exN(me), gy: names(me.you.graveyard) });
}
{
  // the person's/AI's choice of the cards to exile leaves the target a creature card
  const { t, g, put } = pod([['Cabal Surgeon', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Swamp: 4 });
  const cs = put(me, 'Cabal Surgeon');
  const hg = put(me, 'Hill Giant', 'graveyard'); fill(me, put, 2);
  const r = act(me, t, cs, cs.def.activated[0]);
  check('AI: exiles the two lands (spare), keeping the creature card to return it', !!r.info && hg.zone === 'hand' && exN(me) === 2, { hg: hg.zone });
}

console.log('Cabal Inquisitor: Threshold - {1}{B}, {T}, Exile two cards from your graveyard: target player discards a card (sorcery speed, seven or more cards in your graveyard)');
{
  const { t, g, put } = pod([['Cabal Inquisitor'], ['Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Swamp: 2 });
  const ci = put(me, 'Cabal Inquisitor'); const rec = ci.def.activated[0];
  const hg = put(op, 'Hill Giant', 'hand'); const h0 = op.you.hand.length;
  fill(me, put, 6);
  check('six cards in the graveyard: no threshold, cannot be activated', !me.activatable(ci, rec));
  fill(me, put, 1, 'Swamp');
  t.active = g[1]; me.dirty();
  check('seven, but on an opponent\'s turn: not at sorcery speed', !me.activatable(ci, rec));
  t.active = g[0]; me.dirty(); me.phase = 'main1';
  const r = act(me, t, ci, rec);
  check('seven on your turn: it can; two exiled; the target player discards a card', !!r.info && exN(me) === 2 && gyN(me) === 5 && op.you.hand.length === h0 - 1, { ex: exN(me), gy: gyN(me), h: op.you.hand.length - h0 });
}

console.log('Organ Grinder: {T}, Exile three cards from your graveyard: target player loses 3 life');
{
  const { t, g, put } = pod([['Organ Grinder'], []]);
  const me = g[0], op = g[1];
  const og = put(me, 'Organ Grinder'); const rec = og.def.activated[0];
  fill(me, put, 2);
  check('two cards: cannot be activated', !me.activatable(og, rec));
  fill(me, put, 1, 'Swamp');
  const l0 = op.you.life;
  const r = act(me, t, og, rec);
  check('three exiled, tapped, the opponent loses 3 life', !!r.info && exN(me) === 3 && og.tapped && op.you.life === l0 - 3, { life: op.you.life });
}

console.log('Screams of the Damned: {1}{B}, Exile a card from your graveyard: 1 damage to each creature and each player');
{
  const { t, g, put } = pod([['Screams of the Damned', 'Hill Giant'], ['Hill Giant', 'Elvish Mystic']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Swamp: 4 });
  const sd = put(me, 'Screams of the Damned'); const a = put(me, 'Hill Giant'), b = put(op, 'Hill Giant'), m = put(op, 'Elvish Mystic');
  const rec = sd.def.activated[0];
  check('empty graveyard: cannot be activated', !me.activatable(sd, rec));
  fill(me, put, 2);
  const l0 = me.you.life, o0 = op.you.life;
  const r = act(me, t, sd, rec);
  check('one card exiled; 1 damage to each creature (both Giants, the Mystic dies) and each player', !!r.info && exN(me) === 1 && a.damage === 1 && b.damage === 1 && m.zone === 'graveyard' && me.you.life === l0 - 1 && op.you.life === o0 - 1, { exN: exN(me), a: a.damage, b: b.damage, m: m.zone, l: me.you.life, o: op.you.life });
  const r2 = act(me, t, sd, rec);
  check('no once-a-turn limit: again with the second card', !!r2.info && a.damage === 2 && exN(me) >= 1, { a: a.damage });
}

console.log('Zombie Assassin: {T}, Exile two cards from your graveyard and this creature: destroy target nonblack creature; it can\'t be regenerated');
{
  const { t, g, put } = pod([['Zombie Assassin'], ['Hill Giant', 'Black Knight']]);
  const me = g[0], op = g[1];
  const za = put(me, 'Zombie Assassin'); const hg = put(op, 'Hill Giant'); const rec = za.def.activated[0];
  fill(me, put, 1);
  check('one card: cannot be activated', !me.activatable(za, rec));
  fill(me, put, 1, 'Swamp');
  me.pilot.chooseEnemyTargets = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1);
  const r = act(me, t, za, rec);
  check('the Assassin itself is exiled as part of the cost (before the ability resolved), with two cards', !!r.info && za.zone === 'exile' && exN(me) === 3 && r.seen && r.seen.zone === 'exile', { z: za.zone, ex: exN(me), seen: r.seen });
  check('…and the target nonblack creature is destroyed', hg.zone === 'graveyard', hg.zone);
}
{
  // "It can't be regenerated": a creature with a regeneration shield is destroyed anyway
  const { t, g, put } = pod([['Zombie Assassin'], ['River Boa']]);
  const me = g[0], op = g[1]; manaFor(op, put, { Forest: 1 });
  const za = put(me, 'Zombie Assassin'); const ds = put(op, 'River Boa'); const rec = za.def.activated[0];
  const rg = op.activatable(ds, ds.def.activated[0]); if (rg) { op.activate(ds, ds.def.activated[0], rg); op.flush(); }
  check('setup: the Boa has a regeneration shield (an ordinary destroy would not kill them)', !!rg && !!ds.regen, { rg: !!rg });
  fill(me, put, 2);
  me.pilot.chooseEnemyTargets = (gg, c) => c.includes(ds) ? [ds] : c.slice(0, 1);
  act(me, t, za, rec);
  check('target with a regeneration shield is destroyed anyway (it can\'t be regenerated)', ds.zone === 'graveyard', ds.zone);
}
{
  // black creatures are not legal targets ("nonblack")
  const { t, g, put } = pod([['Zombie Assassin'], ['Black Knight']]);
  const me = g[0], op = g[1];
  const za = put(me, 'Zombie Assassin'); const bk = put(op, 'Black Knight'); fill(me, put, 2);
  act(me, t, za, za.def.activated[0]);
  check('a black creature is not a legal target: it survives', bk.zone === 'battlefield', bk.zone);
}
{
  const { t, g, put } = pod([[], ['River Boa']]);
  const op = g[1]; manaFor(op, put, { Forest: 1 });
  const ds = put(op, 'River Boa'); const rg = op.activatable(ds, ds.def.activated[0]); if (rg) { op.activate(ds, ds.def.activated[0], rg); op.flush(); }
  op.destroy(ds); op.flush();
  check('control: an ordinary destroy of a creature with a regeneration shield does not kill it', ds.zone === 'battlefield', ds.zone);
}

console.log('Taigam, Sidisi\'s Hand: skip your draw step; upkeep: look at the top three, one to hand, the rest to the graveyard; {B}, {T}, Exile X cards from your graveyard: target creature gets -X/-X');
{
  const { t, g, put } = pod([['Taigam, Sidisi\'s Hand'], []]);
  const me = g[0];
  put(me, 'Taigam, Sidisi\'s Hand');
  me.you.hand.slice().forEach(o => me.move(o, 'library'));
  const top3 = me.you.library.slice(0, 3), lib0 = me.you.library.length;
  t.active = me; me.turnKey = 'y1';
  try { me.yourTurn(); } catch (e) { console.log('turn threw', e.message); }
  const inGy = top3.filter(o => o.zone === 'graveyard').length, taken = top3.filter(o => o.zone === 'hand' || o.zone === 'battlefield').length;
  check('upkeep: of the top three, one went to hand (or was then played) and the other two to the graveyard', inGy === 2 && taken === 1, { inGy, taken, z: top3.map(o => o.zone) });
  check('the draw step was skipped: nothing was drawn, and the library lost exactly those three cards', me.you.drawnThisTurn === 0 && me.you.library.length === lib0 - 3, { drawn: me.you.drawnThisTurn, lib: lib0 - me.you.library.length });
}
{
  const { t, g, put } = pod([['Taigam, Sidisi\'s Hand'], ['Hill Giant', 'Elvish Mystic']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Swamp: 1 });
  const tg = put(me, 'Taigam, Sidisi\'s Hand'); const rec = recOf(tg, 'Exile X cards');
  const hg = put(op, 'Hill Giant');
  fill(me, put, 2);
  check('AI: a Giant with toughness 3 and only two spare cards: the ability is not used (X cannot reach it)', !me.activatable(tg, rec));
  fill(me, put, 2);                      // four cards
  const info = me.activatable(tg, rec);
  check('AI: with four it chooses X = 3, the toughness of the Giant', !!info && info.x === 3, info && info.x);
  const r = act(me, t, tg, rec);
  check('X = 3 cards exiled (one left), Taigam tapped, the Giant gets -3/-3 and dies', !!r.info && exN(me) === 3 && gyN(me) === 1 && tg.tapped && hg.zone === 'graveyard', { ex: exN(me), gy: gyN(me), hg: hg.zone });
}
{
  // X is chosen as the ability is activated (the person: any number up to the graveyard), and feeds the effect: -X/-X
  const { t, g, put } = pod([['Taigam, Sidisi\'s Hand', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Swamp: 1 });
  const tg = put(me, 'Taigam, Sidisi\'s Hand'); const rec = recOf(tg, 'Exile X cards'); const hg = put(op, 'Hill Giant');
  fill(me, put, 5);
  delete me.pilot.chooseGyX;                      // the person's seat has no chooser: any X up to the graveyard is offered
  const info = me.activatable(tg, rec);
  check('person: X may be anything up to 5', !!info && info.x === 5, info && info.x);
  const r = act(me, t, tg, rec, { x: 2 });
  const ch = op.chars(hg);
  check('X = 2: two exiled (three stay), the Giant is 1/1 until end of turn and lives', !!r.info && exN(me) === 2 && gyN(me) === 3 && ch.power === 1 && ch.toughness === 1 && hg.zone === 'battlefield', { ex: exN(me), ch });
  endTurn(t, g);
  check('…back to 3/3 at end of turn', op.chars(hg).power === 3);
}
{
  // X = 0: the cost is paid with no cards, -0/-0
  const { t, g, put } = pod([['Taigam, Sidisi\'s Hand', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Swamp: 1 });
  const tg = put(me, 'Taigam, Sidisi\'s Hand'); const rec = recOf(tg, 'Exile X cards'); const hg = put(op, 'Hill Giant');
  delete me.pilot.chooseGyX;
  const r = act(me, t, tg, rec, { x: 0 });
  check('person: X = 0 with an empty graveyard can be paid (nothing exiled, no change)', !!r.info && exN(me) === 0 && op.chars(hg).power === 3, { info: !!r.info });
}

console.log('Necropolis Fiend: delve; flying; {X}, {T}, Exile X cards from your graveyard: target creature gets -X/-X until end of turn');
{
  const { t, g, put } = pod([['Necropolis Fiend'], []]);
  const me = g[0]; manaFor(me, put, { Swamp: 2 });
  const nf = put(me, 'Necropolis Fiend', 'hand');
  fill(me, put, 6);
  check('{7}{B}{B} with two Swamps and six cards to delve: not castable (it pays for six of the seven generic)', !me.castable(nf, 'hand'));
  fill(me, put, 1, 'Swamp');
  const info = me.castable(nf, 'hand');
  check('seven cards to delve: castable with just the two Swamps', !!info, !!info);
  if (info) { me.cast(nf, info); me.flush(); }
  check('cast: the Fiend is on the battlefield, seven cards were exiled (delve is an exile from the graveyard)', nf.zone === 'battlefield' && exN(me) === 7 && gyN(me) === 0, { z: nf.zone, ex: exN(me), gy: gyN(me) });
  check('flying', me.hasKw(nf, 'flying'));
}
{
  const { t, g, put } = pod([['Necropolis Fiend', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Swamp: 4 });
  const nf = put(me, 'Necropolis Fiend'); const rec = recOf(nf, 'Exile X cards'); const hg = put(op, 'Hill Giant');
  fill(me, put, 2);
  check('AI: the Giant has toughness 3: two cards are not enough: it does not activate', !me.activatable(nf, rec));
  fill(me, put, 3);
  const info = me.activatable(nf, rec);
  check('AI with five cards and four Swamps: X = 3 (the Giant\'s toughness; {3} of mana paid, plus tapping the Fiend)', !!info && info.x === 3, info && info.x);
  const r = act(me, t, nf, rec);
  check('X = 3: three exiled, {3} paid (one Swamp left untapped), the Fiend tapped, the Giant dies', !!r.info && exN(me) === 3 && gyN(me) === 2 && nf.tapped && hg.zone === 'graveyard' && me.bf.filter(o => o.def.isLand && !o.tapped).length === 1, { ex: exN(me), hg: hg.zone, free: me.bf.filter(o => o.def.isLand && !o.tapped).length });
}
{
  const { t, g, put } = pod([['Necropolis Fiend', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Swamp: 2 });
  const nf = put(me, 'Necropolis Fiend'); const rec = recOf(nf, 'Exile X cards'); const hg = put(op, 'Hill Giant');
  fill(me, put, 5); delete me.pilot.chooseGyX;
  const info = me.activatable(nf, rec);
  check('person: X is limited by the mana (two) as well as the graveyard (five)', !!info && info.x === 2, info && info.x);
  const r = act(me, t, nf, rec, { x: 1 });
  check('X = 1 (chosen by the person): one card exiled, the Giant is 2/2 (the mana for a chosen X is checked in the live test)', !!r.info && exN(me) === 1 && op.chars(hg).toughness === 2, { ex: exN(me), t: op.chars(hg).toughness });
}

console.log('Immortal Coil: {T}, Exile two cards from your graveyard: draw a card; damage prevention exiling cards; (state trigger: still flagged)');
{
  const { t, g, put } = pod([['Immortal Coil', 'Lightning Bolt'], ['Lightning Bolt']]);
  const me = g[0], op = g[1];
  const ic = put(me, 'Immortal Coil'); const rec = recOf(ic, 'Exile two');
  fill(me, put, 1);
  check('one card: the draw ability cannot be activated', !me.activatable(ic, rec));
  fill(me, put, 2);
  const h0 = me.you.hand.length;
  const r = act(me, t, ic, rec);
  check('two exiled, tapped, one card drawn', !!r.info && exN(me) === 2 && gyN(me) === 1 && ic.tapped && me.you.hand.length === h0 + 1, { ex: exN(me), h: me.you.hand.length - h0 });
}
{
  const { t, g, put } = pod([['Immortal Coil'], ['Lightning Bolt']]);
  const me = g[0], op = g[1]; manaFor(op, put, { Mountain: 1 });
  put(me, 'Immortal Coil'); fill(me, put, 4);
  const sk = skipsOf(me, 'Immortal Coil');
  check('FLAGGED (blocks the deck check): the damage replacement and the state trigger are not modelled, so the card is reported', sk.some(x => /replacement effect/.test(x)) && sk.some(x => /state_trigger/.test(x)), sk);
}

console.log('Rubble Rouser: ETB you may discard a card, if you do draw; {T}, Exile a card from your graveyard: Add {R}, and when you do 1 damage to each opponent (FLAGGED)');
{
  const { t, g, put } = pod([['Rubble Rouser', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Mountain: 3 });
  me.you.hand.slice().forEach(o => me.move(o, 'library'));
  const rr = put(me, 'Rubble Rouser', 'hand'); const sp = put(me, 'Island', 'hand');
  const lib0 = me.you.library.length, info = me.castable(rr, 'hand');
  me.pilot.wantsDiscard = () => true;                  // the player says yes to "you may discard a card"
  me.cast(rr, info); me.flush();
  check('ETB: it may discard a card (the spare Island), and if it does draws a card', sp.zone === 'graveyard' && me.you.hand.length === 1 && me.you.library.length === lib0 - 1, { sp: sp.zone, hand: me.you.hand.length });
}
{
  const { t, g, put } = pod([['Rubble Rouser'], []]);
  const me = g[0], op = g[1];
  me.you.hand.slice().forEach(o => me.move(o, 'library'));
  const rr = put(me, 'Rubble Rouser', 'hand'); const info = me.castable(rr, 'hand');
  manaFor(me, put, { Mountain: 3 });
  const lib0 = me.you.library.length;
  me.pilot.wantsDiscard = () => true;
  me.cast(rr, me.castable(rr, 'hand')); me.flush();
  check('ETB with an empty hand: nothing to discard, so nothing is drawn', me.you.library.length === lib0 && me.you.hand.length === 0, { lib: lib0 - me.you.library.length });
}
{
  const { t, g, put } = pod([['Rubble Rouser'], []]);
  const me = g[0], op = g[1];
  const rr = put(me, 'Rubble Rouser'); const rec = recOf(rr, 'Exile a card');
  check('empty graveyard: cannot be activated', !me.activatable(rr, rec));
  const c0 = fill(me, put, 1)[0]; const l0 = op.you.life;
  const r = act(me, t, rr, rec);
  check('cost: tapped, the card exiled; effect: {R} added and 1 damage to the opponent', !!r.info && rr.tapped && c0.zone === 'exile' && op.you.life === l0 - 1 && me.you.pool.includes('R'), { pool: me.you.pool, life: op.you.life });
  const sk = skipsOf(me, 'Rubble Rouser');
  check('FLAGGED: it is a mana ability with a reflexive trigger (not modelled as one): the deck check reports it', sk.some(x => /mana ability/.test(x)), sk);
}

console.log('Matoc, Lavamancer: {R}, {T}, Exile two cards from your graveyard: 2 damage to any other target (its trigger is not modelled: FLAGGED)');
{
  const { t, g, put } = pod([['Matoc, Lavamancer'], ['Elvish Mystic']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 1 });
  const mt = put(me, 'Matoc, Lavamancer'); const rec = recOf(mt, 'Exile two'); const em = put(op, 'Elvish Mystic');
  fill(me, put, 1);
  check('one card: cannot be activated', !me.activatable(mt, rec));
  fill(me, put, 1, 'Swamp');
  const l0 = op.you.life;
  const r = act(me, t, mt, rec);
  check('two exiled, Matoc tapped, 2 damage dealt to another target (the opponent here)', !!r.info && exN(me) === 2 && mt.tapped && (op.you.life === l0 - 2 || em.zone === 'graveyard') && mt.damage !== 2, { ex: exN(me), em: em.zone, life: op.you.life });
  check('FLAGGED: "Whenever a source you control deals damage, if at least one permanent or player was dealt exactly 2 of that damage" is not read', skipsOf(me, 'Matoc, Lavamancer').some(x => /exactly 2/.test(x)), skipsOf(me, 'Matoc, Lavamancer'));
}

// ───────────────────────── Group 2: Discard your hand ─────────────────────────

const handOf = (g, put, ns) => ns.map(n => put(g, n, 'hand'));
const emptyHand = (g) => g.you.hand.slice().forEach(o => g.move(o, 'library'));

console.log('Slate of Ancestry: {4}, {T}, Discard your hand: draw a card for each creature you control');
{
  const { t, g, put } = pod([['Slate of Ancestry', 'Hill Giant', 'Elvish Mystic'], []]);
  const me = g[0]; manaFor(me, put, { Plains: 4 });
  emptyHand(me);
  const sl = put(me, 'Slate of Ancestry'); const rec = sl.def.activated[0];
  put(me, 'Hill Giant'); put(me, 'Elvish Mystic');
  const hand = handOf(me, put, ['Island', 'Swamp', 'Forest']);
  const r = act(me, t, sl, rec);
  check('the hand (3 cards) is discarded as a cost: all three in the graveyard before the ability resolves', !!r.info && hand.every(o => o.zone === 'graveyard') && r.seen && r.seen.hand === 0, { z: names(hand), seen: r.seen });
  check('the Slate is tapped; one card is drawn for each creature you control (the Giant, the Mystic: and the commander Bears is in the command zone): 2', sl.tapped && me.you.hand.length === 2, { hand: me.you.hand.length });
}
{
  // an empty hand can pay it
  const { t, g, put } = pod([['Slate of Ancestry', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Plains: 4 });
  emptyHand(me);
  const sl = put(me, 'Slate of Ancestry'); put(me, 'Hill Giant');
  const r = act(me, t, sl, sl.def.activated[0]);
  check('an empty hand: the cost is paid (nothing to discard) and the ability works: one card drawn', !!r.info && me.you.hand.length === 1, { info: !!r.info, hand: me.you.hand.length });
}
{
  // the cost is paid even when the ability is countered; real discards (madness)
  const { t, g, put } = pod([['Slate of Ancestry', 'Hill Giant', 'Fiery Temper'], []]);
  const me = g[0]; manaFor(me, put, { Plains: 4, Mountain: 1 });
  emptyHand(me);
  const sl = put(me, 'Slate of Ancestry'); put(me, 'Hill Giant');
  const ft = put(me, 'Fiery Temper', 'hand'), h2 = put(me, 'Island', 'hand');
  const r = act(me, t, sl, sl.def.activated[0], { counter: true });
  check('the ability is countered: the hand was discarded anyway and nothing was drawn', !!r.info && h2.zone === 'graveyard' && me.you.hand.length === 0, { z: h2.zone, hand: me.you.hand.length });
  check('a real discard: Fiery Temper (madness {R}) is cast from the discard, not left in the graveyard', ft.zone !== 'hand' && ft.zone !== 'library', ft.zone);
}
{
  // not on the battlefield after being responded to: the ability is activated on the battlefield only
  const { t, g, put } = pod([['Slate of Ancestry'], []]);
  const me = g[0]; manaFor(me, put, { Plains: 4 });
  const sl = put(me, 'Slate of Ancestry'); me.move(sl, 'hand');
  check('a Slate in hand cannot be activated', !me.activatable(sl, sl.def.activated[0]));
}
{
  // AI rule: it uses the ability only when nothing in its hand is worth keeping
  const play = hand => {
    const { t, g, put } = pod([['Slate of Ancestry', 'Hill Giant', 'Elvish Mystic', 'Shivan Dragon'], []]);
    const me = g[0]; manaFor(me, put, { Plains: 7 });
    emptyHand(me);
    const sl = put(me, 'Slate of Ancestry'); put(me, 'Hill Giant'); put(me, 'Elvish Mystic');
    for (const n of hand) put(me, n, 'hand');
    t.active = me; me.phase = 'main1';
    me.pilot.mainPhase(me); me.flush();
    return { me, sl, t };
  };
  const a = play(['Shivan Dragon']);
  check('AI: with a Shivan Dragon in hand it keeps its hand (the Slate is not used)', !a.sl.tapped && a.me.you.hand.some(o => o.def.name === 'Shivan Dragon'), { tapped: a.sl.tapped, hand: names(a.me.you.hand) });
  const b = play([]);
  check('AI: with an empty hand (nothing to lose) it activates the Slate and draws two cards', b.sl.tapped && b.me.you.hand.length >= 1, { tapped: b.sl.tapped, hand: b.me.you.hand.length });
}

console.log('Null Brooch: {2}, {T}, Discard your hand: counter target noncreature spell');
{
  const run = (spellName, counter) => {
    const { t, g, put } = pod([['Null Brooch', 'Island x4'], [spellName, 'Mountain x4']]);
    const me = g[0], op = g[1]; manaFor(me, put, { Island: 2 }); emptyHand(me);
    const nb = put(me, 'Null Brooch'); const rec = nb.def.activated[0];
    const h = handOf(me, put, ['Island', 'Swamp']);
    const sp = put(op, spellName, 'hand'); t.active = op;
    op.move(sp, 'stack'); let resolved = 0;
    const item = { kind: 'spell', g: op, obj: sp, label: spellName, ctx: {}, resolve: () => { resolved++; op.move(sp, spellName === 'Lightning Bolt' ? 'graveyard' : 'battlefield'); } }; t.stack.push(item);
    const r = act(me, t, nb, rec, { counter: !!counter });
    return { me, op, nb, h, sp, item, r, resolved, t };
  };
  const a = run('Lightning Bolt');
  check('Lightning Bolt on the stack: the hand (two cards) is discarded as the cost and the Brooch tapped', !!a.r.info && a.h.every(o => o.zone === 'graveyard') && a.nb.tapped && a.r.seen && a.r.seen.hand === 0, { info: !!a.r.info, z: names(a.h) });
  check('…the Bolt is countered (never resolves, goes to its owner\'s graveyard)', a.resolved === 0 && a.sp.zone === 'graveyard' && !a.t.stack.includes(a.item), { resolved: a.resolved, z: a.sp.zone });
  const b = run('Hill Giant');
  check('a creature spell (Hill Giant) is not a legal target: the ability cannot be activated, the hand is untouched', !b.r.info && b.h.every(o => o.zone === 'hand') && b.sp.zone === 'stack' && b.resolved === 0, { info: !!b.r.info, z: b.h.map(o => o.zone), resolved: b.resolved });
  const c = run('Lightning Bolt', true);
  check('the Brooch\'s own ability countered in response: the cost stays paid (hand discarded, Brooch tapped) and the Bolt resolves', !!c.r.info && c.h.every(o => o.zone === 'graveyard') && c.nb.tapped && c.resolved === 1, { resolved: c.resolved });
}

console.log('Connecting the Dots / Bomat Courier / Kyren Archive: cards exiled with it; Discard your hand + Sacrifice this: put all cards exiled with it into their owners\' hands');
{
  const { t, g, put } = pod([['Connecting the Dots', 'Hill Giant', 'Elvish Mystic'], ['Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 2 }); emptyHand(me);
  const cd = put(me, 'Connecting the Dots'); const hg = put(me, 'Hill Giant'); const rec = cd.def.activated[0];
  const top = me.you.library.slice(0, 2);
  attackWith(t, me, [[hg, op]]);
  check('whenever a creature you control attacks: the top card of your library is exiled (face down)', top[0].zone === 'exile' && top[1].zone === 'library' && exN(me) === 1, { z: top.map(o => o.zone) });
  me.you.library.length && me.move(me.you.library[0], 'exile') && 0;   // (a second exiled card, by hand, to stand for a second attack)
  const h = handOf(me, put, ['Island', 'Swamp']);
  me.dirty();
  const r = act(me, t, cd, rec);
  check('the hand is discarded and the enchantment sacrificed as the cost, before the ability resolves', !!r.info && h.every(o => o.zone === 'graveyard') && cd.zone === 'graveyard' && r.seen && r.seen.zone === 'graveyard' && r.seen.hand === 0, { seen: r.seen });
  check('…all cards exiled with it come into their owner\'s hand (the one it exiled; not the one exiled some other way)', top[0].zone === 'hand' && me.you.hand.includes(top[0]) && exN(me) === 1, { z: top[0].zone, ex: exN(me) });
}
{
  const { t, g, put } = pod([['Connecting the Dots', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Mountain: 1 });
  const cd = put(me, 'Connecting the Dots');
  check('{1}{R} needs two mana: one Mountain is not enough', !me.activatable(cd, cd.def.activated[0]));
}
{
  const { t, g, put } = pod([['Bomat Courier', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 1 }); emptyHand(me);
  const bc = put(me, 'Bomat Courier'); const rec = recOf(bc, 'Discard your hand');
  check('haste; an artifact creature 1/1', me.hasKw(bc, 'haste') && me.isCreature(bc) && bc.def.types.has('artifact') && me.chars(bc).power === 1);
  const top = me.you.library.slice(0, 2);
  attackWith(t, me, [[bc, op]]);
  check('whenever it attacks: the top card of your library is exiled (face down)', top[0].zone === 'exile' && top[1].zone === 'library', { z: top.map(o => o.zone) });
  bc.tapped = false; me.dirty();
  const h = handOf(me, put, ['Island', 'Swamp']);
  const r = act(me, t, bc, rec);
  check('{R}, discard hand, sacrifice it: hand discarded, Courier sacrificed (a real sacrifice: in the graveyard)', !!r.info && h.every(o => o.zone === 'graveyard') && bc.zone === 'graveyard' && r.seen && r.seen.zone === 'graveyard', { seen: r.seen });
  check('all the cards exiled with it go to their owner\'s hand', top[0].zone === 'hand', top[0].zone);
}
{
  const { t, g, put } = pod([['Kyren Archive'], []]);
  const me = g[0]; manaFor(me, put, { Mountain: 5 }); emptyHand(me);
  const ka = put(me, 'Kyren Archive'); const rec = ka.def.activated[0];
  const top = me.you.library.slice(0, 2);
  me.pilot.wantsMay = () => true;
  me.emit('upkeep', {}); me.flush(); t.settle(); me.flush();
  check('at the beginning of your upkeep you may exile the top card face down: it is exiled', top[0].zone === 'exile', { z: top.map(o => o.zone), sk: skipsOf(me, 'Kyren Archive') });
  const h = handOf(me, put, ['Island']);
  const r = act(me, t, ka, rec);
  check('{5}, discard your hand, sacrifice it: Island discarded, the Archive sacrificed, the exiled card into hand', !!r.info && h[0].zone === 'graveyard' && ka.zone === 'graveyard' && top[0].zone === 'hand', { z: top[0].zone, seen: r.seen });
}

console.log('Subira, Tulzidi Caravanner: haste; {1}: another target creature with power 2 or less can\'t be blocked; {1}{R}, {T}, Discard your hand: until end of turn, whenever a creature you control with power 2 or less deals combat damage to a player, draw a card');
{
  const { t, g, put } = pod([['Subira, Tulzidi Caravanner', 'Hill Giant', 'Elvish Mystic'], ['Elvish Mystic', 'Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 4 });
  const sb = put(me, 'Subira, Tulzidi Caravanner'); const hg = put(me, 'Hill Giant'), em = put(me, 'Elvish Mystic'), blk = put(op, 'Elvish Mystic');
  const unb = recOf(sb, "can't be blocked");
  check('haste', me.hasKw(sb, 'haste'));
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(em) ? [em] : c.slice(0, 1); me.pilot.chooseCreatures = (gg, c) => c.includes(em) ? [em] : c.slice(0, 1);
  check('before: the Mystic can be blocked', t.canBlock(op, blk, me, em));
  act(me, t, sb, unb);
  check('{1}: the target (power 1, another creature) can\'t be blocked this turn', !t.canBlock(op, blk, me, em) && t.canBlock(op, blk, me, hg), { em: t.canBlock(op, blk, me, em), hg: t.canBlock(op, blk, me, hg) });
  endTurn(t, g);
}
{
  const { t, g, put } = pod([['Subira, Tulzidi Caravanner', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Mountain: 2 });
  const sb = put(me, 'Subira, Tulzidi Caravanner'); put(me, 'Hill Giant');
  check('only Subira (not "another") and a power-3 Giant: no legal target, so it cannot be activated', !me.activatable(sb, recOf(sb, "can't be blocked")));
}
{
  const { t, g, put } = pod([['Subira, Tulzidi Caravanner', 'Hill Giant', 'Elvish Mystic'], ['Hill Giant']]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 4 }); emptyHand(me);
  const sb = put(me, 'Subira, Tulzidi Caravanner'); const hg = put(me, 'Hill Giant'), em = put(me, 'Elvish Mystic');
  const rec = recOf(sb, 'Discard your hand');
  const h = handOf(me, put, ['Island', 'Swamp']);
  const r = act(me, t, sb, rec);
  check('hand discarded as the cost, Subira tapped', !!r.info && h.every(o => o.zone === 'graveyard') && sb.tapped && r.seen && r.seen.hand === 0, r.seen);
  const hand0 = me.you.hand.length;
  attackWith(t, me, [[em, op], [hg, op]]);
  check('the Mystic (power 1) dealt combat damage to a player: one card drawn; the Giant (power 3): none', me.you.hand.length === hand0 + 1, { drew: me.you.hand.length - hand0 });
  endTurn(t, g);
}
{
  // it lasts until end of turn only
  const { t, g, put } = pod([['Subira, Tulzidi Caravanner', 'Elvish Mystic'], []]);
  const me = g[0], op = g[1]; manaFor(me, put, { Mountain: 4 }); emptyHand(me);
  const sb = put(me, 'Subira, Tulzidi Caravanner'); const em = put(me, 'Elvish Mystic');
  act(me, t, sb, recOf(sb, 'Discard your hand'));
  t.round += 1; endTurn(t, g);
  const hand0 = me.you.hand.length;
  attackWith(t, me, [[em, op]]);
  check('on a later turn the Mystic\'s damage draws nothing', me.you.hand.length === hand0, me.you.hand.length - hand0);
}

console.log('Reverberating Summons: {1}{R}, Discard your hand, Sacrifice this enchantment: draw two cards (its combat trigger is not read: FLAGGED)');
{
  const { t, g, put } = pod([['Reverberating Summons'], []]);
  const me = g[0]; manaFor(me, put, { Mountain: 2 }); emptyHand(me);
  const rs = put(me, 'Reverberating Summons'); const rec = rs.def.activated[0];
  const h = handOf(me, put, ['Island', 'Swamp', 'Forest']);
  const r = act(me, t, rs, rec);
  check('hand (3) discarded and the enchantment sacrificed as the cost (before it resolves); then two cards drawn', !!r.info && h.every(o => o.zone === 'graveyard') && rs.zone === 'graveyard' && r.seen && r.seen.hand === 0 && r.seen.zone === 'graveyard' && me.you.hand.length === 2, { hand: me.you.hand.length, seen: r.seen });
}

// ───────────────────────── Group 3: Sacrifice this creature ─────────────────────────

console.log('Kami of False Hope: Sacrifice this creature: prevent all combat damage that would be dealt this turn');
{
  const { t, g, put } = pod([['Kami of False Hope', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const kf = put(me, 'Kami of False Hope'); const hg = put(op, 'Hill Giant'); const rec = kf.def.activated[0];
  t.active = op; me.dirty();                                  // during the opponent's turn
  const r = act(me, t, kf, rec);
  check('sacrificed as the cost (in the graveyard before the ability resolved): a real sacrifice', !!r.info && kf.zone === 'graveyard' && r.seen && r.seen.zone === 'graveyard', r.seen);
  const l0 = me.you.life;
  op.pilot.chooseAttackers = h => { h.attackPlan = new Map([[hg, op.opps.find(p => p.game === me)]]); return [hg]; };
  op.pilot.chooseDefender = (h, a) => h.attackPlan.get(a);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  op.extraCombats = 0; op.combatPhase(0); op.flush();
  check('this turn: the Hill Giant attacks and its combat damage is prevented (no life lost)', me.you.life === l0, { life: me.you.life, l0 });
}
{
  const { t, g, put } = pod([['Kami of False Hope'], []]);
  const me = g[0];
  const kf = put(me, 'Kami of False Hope'); me.move(kf, 'graveyard');
  check('a Kami that is no longer on the battlefield cannot be sacrificed (cannot be activated)', !me.activatable(kf, kf.def.activated[0]));
}
{
  // "dies" triggers see the sacrifice
  const { t, g, put } = pod([['Kami of False Hope', 'Blood Artist'], []]);
  const me = g[0], op = g[1];
  const kf = put(me, 'Kami of False Hope'); put(me, 'Blood Artist');
  const l0 = op.you.life;
  act(me, t, kf, kf.def.activated[0]); t.settle(); me.flush();
  check('a real sacrifice: Blood Artist ("whenever a creature dies") drains the opponent for 1', op.you.life === l0 - 1, { life: op.you.life, l0 });
}
{
  // only this turn
  const { t, g, put } = pod([['Kami of False Hope', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const kf = put(me, 'Kami of False Hope'); const hg = put(op, 'Hill Giant');
  t.active = op; me.dirty(); act(me, t, kf, kf.def.activated[0]);
  t.round += 1; t.active = op;
  const l0 = me.you.life;
  op.pilot.chooseAttackers = h => { h.attackPlan = new Map([[hg, op.opps.find(p => p.game === me)]]); return [hg]; };
  op.pilot.chooseDefender = (h, a) => h.attackPlan.get(a);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  op.extraCombats = 0; op.combatPhase(0); op.flush();
  check('the next turn it is over: the Giant\'s combat damage is dealt (3)', me.you.life === l0 - 3, { life: me.you.life, l0 });
}

console.log('Shard Phoenix: flying; Sacrifice this creature: 2 damage to each creature without flying; {R}{R}{R}: return this card from your graveyard to your hand (only during your upkeep)');
{
  const { t, g, put } = pod([['Shard Phoenix', 'Hill Giant', 'Elvish Mystic', 'Serra Angel'], ['Hill Giant', 'Elvish Mystic', 'Serra Angel']]);
  const me = g[0], op = g[1];
  const sp = put(me, 'Shard Phoenix'); const rec = sp.def.activated[0];
  const a = put(me, 'Hill Giant'), b = put(me, 'Elvish Mystic'), c = put(op, 'Hill Giant'), d = put(op, 'Elvish Mystic'), e = put(op, 'Serra Angel'), f = put(me, 'Serra Angel');
  check('flying', me.hasKw(sp, 'flying'));
  const r = act(me, t, sp, rec);
  check('sacrificed as the cost', !!r.info && sp.zone === 'graveyard' && r.seen && r.seen.zone === 'graveyard', r.seen);
  check('2 damage to each creature without flying (every Giant, every Mystic: the Mystics die), none to the flying Angels', a.damage === 2 && c.damage === 2 && b.zone === 'graveyard' && d.zone === 'graveyard' && !e.damage && !f.damage, { a: a.damage, c: c.damage, b: b.zone, d: d.zone, e: e.damage, f: f.damage });
}
{
  const { t, g, put } = pod([['Shard Phoenix'], []]);
  const me = g[0]; manaFor(me, put, { Mountain: 3 });
  const sp = put(me, 'Shard Phoenix', 'graveyard');
  const rec = sp.def.gyAbilities[0];
  t.step = 'main1';
  check('in the graveyard, outside your upkeep: cannot be activated', !me.graveyardActivatable(sp, rec));
  t.step = 'upkeep'; t.active = g[1]; me.dirty();
  check('during the opponent\'s upkeep: not then either', !me.graveyardActivatable(sp, rec));
  t.active = me; me.dirty();
  const info = me.graveyardActivatable(sp, rec);
  check('during your upkeep with {R}{R}{R}: it can', !!info, !!info);
  if (info) { me.activateFromGraveyard(sp, rec, info); me.flush(); }
  check('it returns to your hand', sp.zone === 'hand', sp.zone);
}

console.log('Daraja Griffin: flying; Sacrifice this creature: destroy target black creature');
{
  const { t, g, put } = pod([['Daraja Griffin'], ['Drudge Skeletons', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const dg = put(me, 'Daraja Griffin'); const hg = put(op, 'Hill Giant'); const rec = dg.def.activated[0];
  check('flying', me.hasKw(dg, 'flying'));
  check('no black creature on the battlefield: it cannot be activated (no legal target)', !me.activatable(dg, rec));
  const ds = put(op, 'Drudge Skeletons');
  me.pilot.chooseEnemyTargets = (gg, c) => c.includes(hg) ? [hg] : c.slice(0, 1);
  const r = act(me, t, dg, rec);
  check('with a black creature: the Griffin is sacrificed as the cost, and the black creature (not the Giant) is destroyed', !!r.info && dg.zone === 'graveyard' && r.seen && r.seen.zone === 'graveyard' && ds.zone === 'graveyard' && hg.zone === 'battlefield', { ds: ds.zone, hg: hg.zone });
}
{
  // the cost is paid even if the ability is countered
  const { t, g, put } = pod([['Daraja Griffin'], ['Drudge Skeletons']]);
  const me = g[0], op = g[1];
  const dg = put(me, 'Daraja Griffin'); const ds = put(op, 'Drudge Skeletons');
  const r = act(me, t, dg, dg.def.activated[0], { counter: true });
  check('the ability is countered: the Griffin stays sacrificed, the Skeletons live', !!r.info && dg.zone === 'graveyard' && ds.zone === 'battlefield');
}
{
  // the target illegal when it resolves: black creature gone => the ability does nothing, cost stays paid
  const { t, g, put } = pod([['Daraja Griffin'], ['Drudge Skeletons']]);
  const me = g[0], op = g[1];
  const dg = put(me, 'Daraja Griffin'); const ds = put(op, 'Drudge Skeletons');
  const r = act(me, t, dg, dg.def.activated[0], { respond: () => { op.move(ds, 'exile'); } });
  check('the target removed in response: the Griffin stays sacrificed (cost paid), nothing else happens', !!r.info && dg.zone === 'graveyard' && ds.zone === 'exile');
}

console.log('Unyaro Griffin: flying; Sacrifice this creature: counter target red instant or sorcery spell');
{
  const run = (spellName, opts) => {
    const { t, g, put } = pod([['Unyaro Griffin'], [spellName, 'Mountain x4']]);
    const me = g[0], op = g[1];
    const ug = put(me, 'Unyaro Griffin'); const rec = ug.def.activated[0];
    const noSpell = !me.activatable(ug, rec);
    const sp = put(op, spellName, 'hand'); t.active = op;
    op.move(sp, 'stack'); let resolved = 0;
    const item = { kind: 'spell', g: op, obj: sp, label: spellName, ctx: {}, resolve: () => { resolved++; op.move(sp, 'graveyard'); } }; t.stack.push(item);
    const r = act(me, t, ug, rec, opts);
    return { me, ug, sp, r, resolved, noSpell };
  };
  const a = run('Lightning Bolt');
  check('flying; with no spell on the stack it cannot be activated', a.noSpell && a.me.hasKw(a.ug, 'flying'));
  check('a red instant (Lightning Bolt) is countered: the Griffin is sacrificed as the cost', !!a.r.info && a.ug.zone === 'graveyard' && a.resolved === 0 && a.sp.zone === 'graveyard', { resolved: a.resolved, z: a.ug.zone });
  const b = run('Murder');
  check('a black instant (Murder) is not a legal target: it cannot be activated, the Griffin stays', !b.r.info && b.ug.zone === 'battlefield' && b.resolved === 0);
  const c = run('Lightning Bolt', { counter: true });
  check('its ability countered: the Griffin is still sacrificed and the Bolt resolves', !!c.r.info && c.ug.zone === 'graveyard' && c.resolved === 1);
}

console.log('Goblin Firestarter: Sacrifice this creature: it deals 1 damage to any target; activate only during your turn, before attackers are declared');
{
  const { t, g, put } = pod([['Goblin Firestarter'], ['Elvish Mystic']]);
  const me = g[0], op = g[1];
  const gf = put(me, 'Goblin Firestarter'); const em = put(op, 'Elvish Mystic'); const rec = gf.def.activated[0];
  me.phase = 'main1';
  me.pilot.chooseAnyTarget = () => ({ obj: em });
  const r = act(me, t, gf, rec);
  check('on your turn before attackers: sacrificed as the cost; 1 damage kills the Mystic', !!r.info && gf.zone === 'graveyard' && r.seen && r.seen.zone === 'graveyard' && em.zone === 'graveyard', { em: em.zone });
}
{
  const { t, g, put } = pod([['Goblin Firestarter'], []]);
  const me = g[0], op = g[1];
  const gf = put(me, 'Goblin Firestarter'); const rec = gf.def.activated[0];
  t.active = op; me.dirty();
  check("during an opponent's turn: it cannot be activated", !me.activatable(gf, rec));
  t.active = me; me.dirty(); me.phase = 'combat'; me.combat = { attackers: [], declared: [], index: 1 };
  const ok = me.activatable(gf, rec);
  check('after attackers are declared: it cannot be activated', !ok, !!ok);
  me.phase = 'main1'; me.combat = null;
  const l0 = op.you.life; 
  act(me, t, gf, rec);
  check('with no creature to hit it can still hit the opponent (any target): 1 damage', op.you.life === l0 - 1, op.you.life);
}

console.log('Embereth Veteran: {1}, Sacrifice this creature: a Young Hero Role token attached to another target creature');
{
  const { t, g, put } = pod([['Embereth Veteran', 'Hill Giant'], []]);
  const me = g[0]; manaFor(me, put, { Mountain: 1 });
  const ev = put(me, 'Embereth Veteran'); const hg = put(me, 'Hill Giant'); const rec = ev.def.activated[0];
  const r = act(me, t, ev, rec);
  const role = me.bf.find(o => o.isToken && /Young Hero/.test(o.def.name));
  check('cost: {1} paid and the Veteran sacrificed (a real sacrifice, before the ability resolves)', !!r.info && ev.zone === 'graveyard' && r.seen && r.seen.zone === 'graveyard');
  // W1 (roles.js): the Role is attached to the target and grants its trigger; the card is no longer flagged.
  check('the Young Hero Role is attached to the Hill Giant (the only other creature); not flagged', !!role && role.attachedTo === hg && !skipsOf(me, 'Embereth Veteran').some(x => /Role/.test(x)), { to: role && role.attachedTo && role.attachedTo.def.name, sk: skipsOf(me, 'Embereth Veteran') });
}

console.log('Kyscu Drake: flying; {G}: +0/+1 until end of turn (once each turn); Sacrifice this creature and a creature named Spitting Drake: search your library for Viashivan Dragon onto the battlefield, then shuffle');
{
  const { t, g, put } = pod([['Kyscu Drake', 'Spitting Drake', 'Viashivan Dragon'], []]);
  const me = g[0]; manaFor(me, put, { Forest: 2 });
  const kd = put(me, 'Kyscu Drake'); const pump = recOf(kd, '+0/+1'), tut = recOf(kd, 'Spitting Drake');
  check('flying; 2/2', me.hasKw(kd, 'flying') && me.chars(kd).power === 2 && me.chars(kd).toughness === 2);
  act(me, t, kd, pump);
  check('{G}: +0/+1 until end of turn (2/3)', me.chars(kd).toughness === 3, me.chars(kd));
  check('…only once each turn', !me.activatable(kd, pump));
  endTurn(t, g);
  check('…it wears off at end of turn', me.chars(kd).toughness === 2);
  check('no Spitting Drake: the sacrifice cost cannot be paid', !me.activatable(kd, tut));
  const sd = put(me, 'Spitting Drake'); const vd = me.you.library.find(o => o.def.name === 'Viashivan Dragon');
  let shuffles = 0; const sh0 = me.shuffle; me.shuffle = function () { shuffles++; return sh0.apply(this, arguments); };
  const r = act(me, t, kd, tut);
  check('both the Kyscu Drake and the Spitting Drake are sacrificed as the cost (before the ability resolves)', !!r.info && kd.zone === 'graveyard' && sd.zone === 'graveyard' && r.seen && r.seen.zone === 'graveyard', { kd: kd.zone, sd: sd.zone });
  check('Viashivan Dragon is put onto the battlefield from the library, then the library is shuffled', vd && vd.zone === 'battlefield' && shuffles >= 1, { z: vd && vd.zone, shuffles });
}
{
  // a Spitting Drake is not enough without the Kyscu Drake itself: only this creature on the battlefield can pay
  const { t, g, put } = pod([['Kyscu Drake', 'Spitting Drake', 'Viashivan Dragon'], []]);
  const me = g[0];
  const kd = put(me, 'Kyscu Drake'); put(me, 'Spitting Drake'); me.move(kd, 'graveyard');
  check('a Kyscu Drake that left the battlefield cannot be sacrificed', !me.activatable(kd, kd.def.activated[1]));
}

console.log("Tarrian's Journal // The Tomb of Aclazotz: {T}, Sacrifice another artifact or creature: draw a card (sorcery speed); {2}, {T}, Discard your hand: transform; (the back face's cast-from-graveyard ability is FLAGGED)");
{
  const { t, g, put } = pod([["Tarrian's Journal", 'Hill Giant', 'Ornithopter'], []]);
  const me = g[0]; manaFor(me, put, { Swamp: 2 }); emptyHand(me);
  const tj = put(me, "Tarrian's Journal"); const sac = tj.def.activated[0], tf = tj.def.activated[1];
  const h = handOf(me, put, ['Island', 'Hill Giant']);
  const r = act(me, t, tj, tf);
  check('the hand (two cards) is discarded as the cost, {2} paid, tapped; the Journal transforms into The Tomb of Aclazotz (a land)', !!r.info && h.every(o => o.zone === 'graveyard') && tj.def.name === 'The Tomb of Aclazotz' && tj.def.isLand && r.seen && r.seen.hand === 0, { name: tj.def.name, seen: r.seen });
}
{
  const { t, g, put } = pod([["Tarrian's Journal", 'Hill Giant', 'Ornithopter'], []]);
  const me = g[0]; emptyHand(me);
  const tj = put(me, "Tarrian's Journal"); const sac = tj.def.activated[0];
  check('nothing else to sacrifice: cannot be activated', !me.activatable(tj, sac));
  const op = put(me, 'Ornithopter'); me.phase = 'main1'; t.step = 'main1'; t.active = me;
  const r = act(me, t, tj, sac);
  check('Sacrifice another artifact: the Ornithopter is sacrificed, a card drawn', !!r.info && op.zone === 'graveyard' && me.you.hand.length === 1, { z: op.zone, hand: me.you.hand.length });
  t.active = g[1]; me.dirty(); tj.tapped = false; put(me, 'Hill Giant');
  check('on an opponent\'s turn (not a sorcery): cannot be activated', !me.activatable(tj, sac));
}
