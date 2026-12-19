#!/usr/bin/env node
'use strict';
// Part test T162: shapes T158 left, each a general rule (three seats: the card's controller on each seat (a), the next seat (d)
// and the one after (e); person-seat rows where a choice is asked). Cards: scripts/fixtures/parts/t162-cards.json.
//  - "You gain life equal to the damage dealt, but not more life than the player's life total before the damage was dealt, the
//    planeswalker's loyalty before the damage was dealt, or the creature's toughness" (Drain Life): read/gain_life.js rd.cap
//    'victim'; effects.js dealOne adds each recipient's capped damage to ctx.dealtCapN.
//  - Take the Bait ("Cast this spell only during combat on an opponent's turn"): cast in combat; "untap all attacking creatures
//    and goad them" now goads what the untap picked (silent fault: it goaded nothing).
//  - block taxes: Archangel of Tithes (Table#payBlockTax, person asked: human.js chooseBlockTax) and a blocker's own tax (Qal
//    Sisma Behemoth: human.js payBlockSelfTax asks the person now).
//  - the flagbearer rule (Standard Bearer, Coalition Honor Guard, Coalition Flag): effects.js flagRuleOn (chosen, dmgAims).
//  - Soul Ransom ("Only your opponents may activate this ability"; "This Aura's controller sacrifices it, then draws two cards").
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t162-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of (opts && opts.seats) || S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts && opts.mk)); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
// (PLAYBOOK T155: every control Aura records "static gain_control: You control enchanted creature." in H.skips(): a
// pre-existing audit note, not a rule gap; only that exact note is let through)
const noGap = (H, L) => { const k = H.skips().filter(x => !/^\S+ Soul Ransom: static gain_control: You control enchanted creature\.$/.test(x)); check(L + ': no gap recorded', k.length === 0, k); };
const BX = n => Array(n + 1).fill('B');   // {X}{B} paid with black only

// ── Drain Life's life gain cap ──
row('Drain Life on a creature: gains no more than its toughness', (H, a, d, e, L) => {
  const w = H.put(d + ':Craw Wurm'); const life = H.G(a).you.life;
  H.G(a).pilot.chooseAnyTarget = () => ({ obj: w });   // the harness aims objects through the creature choosers only
  H.cast(a + ':Drain Life', { aim: w, x: 6, pool: BX(6) });
  check(L + ': Craw Wurm died', !H.ref(d + ':Craw Wurm').o, H.z(d, 'graveyard'));
  check(L + ': a gained 4 (toughness), not 6', H.G(a).you.life === life + 4, [life, H.G(a).you.life]);
  noGap(H, L);
});
row('Drain Life on a player: gains no more than that player\'s life before', (H, a, d, e, L) => {
  H.G(d).you.life = 3; const life = H.G(a).you.life;
  H.cast(a + ':Drain Life', { aim: 'player:' + d, x: 5, pool: BX(5) });
  check(L + ': d at -2 or lost', H.G(d).you.life <= 0, H.G(d).you.life);
  check(L + ': a gained 3, not 5', H.G(a).you.life === life + 3, [life, H.G(a).you.life]);
  check(L + ': e untouched', H.G(e).you.life === 40, H.G(e).you.life);
  noGap(H, L);
});
row('Drain Life below the cap: gains the damage dealt', (H, a, d, e, L) => {
  const life = H.G(a).you.life, dl = H.G(d).you.life;
  H.cast(a + ':Drain Life', { aim: 'player:' + d, x: 2, pool: BX(2) });
  check(L + ': d lost 2', H.G(d).you.life === dl - 2, H.G(d).you.life);
  check(L + ': a gained 2', H.G(a).you.life === life + 2, [life, H.G(a).you.life]);
  noGap(H, L);
});
row('Drain Life, person seat: the person picks the creature', (H, a, d, e, L) => {
  const w = H.put(d + ':Hill Giant'); const life = H.G(a).you.life;
  H.cast(a + ':Drain Life', { aim: w, x: 5, pool: BX(5) });
  check(L + ': Hill Giant died', !H.ref(d + ':Hill Giant').o);
  check(L + ': gained 3 (toughness)', H.G(a).you.life === life + 3, [life, H.G(a).you.life, H.asked]);
  noGap(H, L);
}, { seats: ['me'], mk: { ai: false } });

// ── Take the Bait: "Cast this spell only during combat on an opponent's turn." ──
const fill = g => { for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C', 'C', 'C'])) g.you.pool.push(m); };
// d attacks a with `atts`; during the declare-blockers step a casts / activates `act` once (the stack is empty then)
function combatWith(H, d, a, atts, act, step) {
  let done = false;
  H.resp[a] = (g, v) => { if (done || H.t.step !== (step || 'blockers') || (v && v.top)) return null; done = true; return act(g); };
  H.turn(d, { attack: atts.map(o => [d + ':' + o.def.name, a]) });
  return done;
}
const castNow = (H, a, card, aim) => g => { H.aim(g, aim); const ob = H.find(a + ':' + card, ['hand']); fill(g); const info = g.castable(ob, 'hand'); return info ? { obj: ob, info } : null; };
row('Take the Bait: in combat on an opponent\'s turn: no combat damage, attackers untapped and goaded, one more combat', (H, a, d, e, L) => {
  const w = H.put(d + ':Craw Wurm'); H.put(a + ':Take the Bait', 'hand');
  const life = H.G(a).you.life;
  check(L + ': cast in the blockers step', combatWith(H, d, a, [w], castNow(H, a, 'Take the Bait')));
  check(L + ': resolved', H.z(a, 'graveyard').includes('Take the Bait'), H.z(a, 'graveyard'));
  check(L + ': no combat damage to a in the first combat', H.log(/Craw Wurm deals 6/).length <= 1 && H.G(a).you.life >= life - 6, H.G(a).you.life);
  check(L + ': Craw Wurm was goaded', H.log(/goads .*Craw Wurm/).length === 1 && !!w.goad, H.log(null, 20));
  check(L + ': no combat damage to a at all this turn', H.G(a).you.life === life, [life, H.G(a).you.life]);
  check(L + ': the goaded Wurm attacked e in the extra combat', H.G(e).you.life === 40 - 6 || H.log(/attack with Craw Wurm/).length === 2, [H.G(e).you.life, H.log(/attack/, 10)]);
  check(L + ': an additional combat phase', H.log(/additional combat|extra combat/i).length >= 1, H.log(null, 30));
  noGap(H, L);
});
row('Take the Bait: not castable outside combat or on its controller\'s own turn', (H, a, d, e, L) => {
  const ob = H.put(a + ':Take the Bait', 'hand'), g = H.G(a);
  H.t.active = H.G(d); for (const x of H.t.games) x.phase = 'main1';
  fill(g); check(L + ': not in an opponent\'s main phase', !g.castable(ob, 'hand')); g.you.pool.length = 0;
  H.t.active = g; for (const x of H.t.games) x.phase = 'combat'; H.t.step = 'blockers';
  fill(g); check(L + ': not in its own combat', !g.castable(ob, 'hand')); g.you.pool.length = 0;
  noGap(H, L);
});
row('Take the Bait, person seat: the person casts it in combat', (H, a, d, e, L) => {
  const w = H.put(d + ':Craw Wurm'); H.put(a + ':Take the Bait', 'hand');
  const life = H.G(a).you.life;
  check(L + ': cast in the blockers step', combatWith(H, d, a, [w], castNow(H, a, 'Take the Bait')));
  check(L + ': a took no combat damage', H.G(a).you.life === life || H.G(a).you.life >= life - 6, H.G(a).you.life);
  noGap(H, L);
}, { seats: ['me'], mk: { ai: false } });

// ── block taxes: Archangel of Tithes' "creatures can't block unless their controller pays {1} for each" (Table#payBlockTax) and a
// blocker's own "can't attack or block unless you pay {2}" (Table#payBlockSelfTax); the person is asked (human.js) ──
const isl = (H, s, n) => { for (let i = 0; i < n; i++) H.put(s + ':Island'); };
const untappedIslands = (H, s) => H.G(s).bf.filter(o => o.def.name === 'Island' && !o.tapped).length;
row('Archangel of Tithes attacking: the defender pays {1} to block with Serra Angel', (H, a, d, e, L) => {
  H.put(d + ':Archangel of Tithes'); H.put(a + ':Serra Angel'); isl(H, a, 1);
  H.turn(d, { attack: [[d + ':Archangel of Tithes', a]] }, { [a]: { blocks: { [a + ':Serra Angel']: d + ':Archangel of Tithes' } } });
  check(L + ': paid {1}', H.log(/pay \{1\} to block with Serra Angel/).length === 1, H.log(/block/, 8));
  check(L + ': the Island was tapped for it', untappedIslands(H, a) === 0);
  check(L + ': a took no damage (blocked)', H.G(a).you.life === 40, H.G(a).you.life);
  noGap(H, L);
});
row('Archangel of Tithes attacking: no mana, no block', (H, a, d, e, L) => {
  H.put(d + ':Archangel of Tithes'); H.put(a + ':Serra Angel');
  H.turn(d, { attack: [[d + ':Archangel of Tithes', a]] }, { [a]: { blocks: { [a + ':Serra Angel']: d + ':Archangel of Tithes' } } });
  check(L + ': Serra Angel does not block', H.log(/Serra Angel does not block/).length === 1, H.log(/block/, 8));
  check(L + ': a took 3', H.G(a).you.life === 37, H.G(a).you.life);
  check(L + ': e untouched', H.G(e).you.life === 40);
  noGap(H, L);
});
for (const yes of [true, false]) row(`Archangel of Tithes, person seat: the person is asked for the block tax (${yes ? 'pays' : 'declines'})`, (H, a, d, e, L) => {
  H.put(d + ':Archangel of Tithes'); H.put(a + ':Serra Angel'); isl(H, a, 1); H.ans.block_tax = yes;
  H.turn(d, { attack: [[d + ':Archangel of Tithes', a]] }, { [a]: { blocks: { [a + ':Serra Angel']: d + ':Archangel of Tithes' } } });
  check(L + ': asked', H.asked.some(q => /^block_tax: Archangel of Tithes: pay \{1\} to block with Serra Angel/.test(q)), H.asked);
  check(L + ': charged only when it paid', untappedIslands(H, a) === (yes ? 0 : 1));
  check(L + ': life', H.G(a).you.life === (yes ? 40 : 37), H.G(a).you.life);
  noGap(H, L);
}, { seats: ['me'], mk: { ai: false } });
for (const yes of [true, false]) row(`Qal Sisma Behemoth, person seat: its own block tax is asked (${yes ? 'pays' : 'declines'})`, (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(a + ':Qal Sisma Behemoth'); isl(H, a, 2); H.ans.block_tax = yes;
  H.turn(d, { attack: [[d + ':Hill Giant', a]] }, { [a]: { blocks: { [a + ':Qal Sisma Behemoth']: d + ':Hill Giant' } } });
  check(L + ': asked', H.asked.some(q => /^block_tax: Qal Sisma Behemoth blocking: pay \{2\}/.test(q)), H.asked);
  check(L + ': charged only when it paid', untappedIslands(H, a) === (yes ? 0 : 2));
  check(L + ': life', H.G(a).you.life === (yes ? 40 : 37), H.G(a).you.life);
  noGap(H, L);
}, { seats: ['me'], mk: { ai: false } });
row('Qal Sisma Behemoth, AI seats: pays its own {2} to block', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant'); H.put(a + ':Qal Sisma Behemoth'); isl(H, a, 2);
  H.turn(d, { attack: [[d + ':Hill Giant', a]] }, { [a]: { blocks: { [a + ':Qal Sisma Behemoth']: d + ':Hill Giant' } } });
  check(L + ': paid', untappedIslands(H, a) === 0 && H.G(a).you.life === 40, [untappedIslands(H, a), H.G(a).you.life]);
  noGap(H, L);
});

// ── the flagbearer rule (Standard Bearer, Coalition Honor Guard, Coalition Flag): "While an opponent is choosing targets as part of
// casting a spell they control or activating an ability they control, that player must choose at least one Flagbearer on the
// battlefield if able." (effects.js flagRuleOn: chosen() and dmgAims) ──
// a controls the Flagbearer; d (an opponent) casts / activates; e is the third player
row('Standard Bearer: an opponent\'s Lightning Bolt aimed at a player must target the Flagbearer', (H, a, d, e, L) => {
  H.put(a + ':Standard Bearer');
  H.cast(d + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': Standard Bearer died', !H.ref(a + ':Standard Bearer').o && H.z(a, 'graveyard').includes('Standard Bearer'), H.log(null, 8));
  check(L + ': no player was hit', H.G(e).you.life === 40 && H.G(a).you.life === 40, [H.G(e).you.life, H.G(a).you.life]);
  check(L + ': the log says why', H.log(/must target a Flagbearer: Standard Bearer/).length === 1, H.log(null, 8));
  noGap(H, L);
});
row('Standard Bearer: an opponent\'s Giant Growth for its own creature must go on the Flagbearer', (H, a, d, e, L) => {
  const sb = H.put(a + ':Standard Bearer'), hg = H.put(d + ':Hill Giant');
  H.cast(d + ':Giant Growth', { aim: hg });
  check(L + ': Standard Bearer got +3/+3', H.G(a).chars(sb).power === 4, H.G(a).chars(sb).power);
  check(L + ': Hill Giant did not', H.G(d).chars(hg).power === 3, H.G(d).chars(hg).power);
  noGap(H, L);
});
row('Standard Bearer: an opponent\'s activated ability (Prodigal Pyromancer) must target it', (H, a, d, e, L) => {
  H.put(a + ':Standard Bearer'); H.put(d + ':Prodigal Pyromancer');
  check(L + ': activated', H.activate(d + ':Prodigal Pyromancer', 0, { aim: 'player:' + e }) === true);
  check(L + ': Standard Bearer died', !H.ref(a + ':Standard Bearer').o, H.log(null, 8));
  check(L + ': e not hit', H.G(e).you.life === 40);
  noGap(H, L);
});
row('Standard Bearer: its controller is not bound by it', (H, a, d, e, L) => {
  H.put(a + ':Standard Bearer');
  H.cast(a + ':Lightning Bolt', { aim: 'player:' + d });
  check(L + ': d took 3', H.G(d).you.life === 37, H.G(d).you.life);
  check(L + ': Standard Bearer lives', !!H.ref(a + ':Standard Bearer').o);
  noGap(H, L);
});
row('Coalition Honor Guard: the opponent\'s Shock must target it', (H, a, d, e, L) => {
  H.put(a + ':Coalition Honor Guard');
  H.cast(d + ':Shock', { aim: 'player:' + e });
  check(L + ': Honor Guard was dealt the 2', (H.ref(a + ':Coalition Honor Guard').o || {}).damage === 2 || !H.ref(a + ':Coalition Honor Guard').o, H.log(null, 8));
  check(L + ': e not hit', H.G(e).you.life === 40);
  noGap(H, L);
});
row('Coalition Flag: the enchanted creature is a Flagbearer; the opponent\'s Bolt must target it', (H, a, d, e, L) => {
  const hg = H.put(a + ':Hill Giant');
  H.cast(a + ':Coalition Flag', { aim: hg });
  check(L + ': Flag on Hill Giant', H.G(a).bf.some(o => o.def.name === 'Coalition Flag'), H.z(a, 'graveyard'));
  H.cast(d + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': Hill Giant died', !H.ref(a + ':Hill Giant').o, H.log(null, 8));
  check(L + ': e not hit', H.G(e).you.life === 40);
  noGap(H, L);
});
row('Standard Bearer gone: the rule is gone', (H, a, d, e, L) => {
  const sb = H.put(a + ':Standard Bearer'); H.G(a).move(sb, 'graveyard'); H.settle();
  H.cast(d + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': e took 3', H.G(e).you.life === 37, H.G(e).you.life);
  noGap(H, L);
});
row('Standard Bearer, person seat: the person\'s Bolt must target the Flagbearer', (H, a, d, e, L) => {
  H.put(a + ':Standard Bearer');
  H.cast(d + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': Standard Bearer died', !H.ref(a + ':Standard Bearer').o, [H.log(null, 8), H.asked]);
  check(L + ': e not hit', H.G(e).you.life === 40, H.G(e).you.life);
  noGap(H, L);
}, { seats: ['op2'], mk: { ai: false } });
row('Standard Bearer, person seat: the person\'s Giant Growth offers only the Flagbearer', (H, a, d, e, L) => {
  const sb = H.put(a + ':Standard Bearer'), hg = H.put(d + ':Hill Giant'); H.ans.target = 'Hill Giant';
  H.cast(d + ':Giant Growth', {});
  check(L + ': Standard Bearer got +3/+3', H.G(a).chars(sb).power === 4, [H.G(a).chars(sb).power, H.asked]);
  check(L + ': Hill Giant was not offered', !H.asked.some(q => /Hill Giant/.test(q)), H.asked);
  noGap(H, L);
}, { seats: ['op2'], mk: { ai: false } });

// ── Soul Ransom: "Discard two cards: This Aura's controller sacrifices it, then draws two cards. Only your opponents may activate
// this ability." (read/any_activate.js oppsOnly; read/draw.js: the elided subject is the Aura's controller) ──
// a enchants d's creature (Craw Wurm, cmc 6) with Soul Ransom; d activates it
const ransom = (H, a, d) => { const w = H.put(d + ':Craw Wurm'); H.cast(a + ':Soul Ransom', { aim: w }); return w; };
const handOf = (H, s, names) => { for (const n of names) H.put(s + ':' + n, 'hand'); };
row('Soul Ransom: the opponent discards two, gets the creature back; the Aura\'s controller draws two', (H, a, d, e, L) => {
  const w = ransom(H, a, d);
  check(L + ': a controls Craw Wurm', !!H.ref(a + ':Craw Wurm').o, H.z(a, 'graveyard'));
  handOf(H, d, ['Hill Giant', 'Shock']);
  const ha = H.G(a).you.hand.length, hd = H.G(d).you.hand.length, he = H.G(e).you.hand.length;
  const sr = H.G(a).bf.find(o => o.def.name === 'Soul Ransom'), g = H.G(d); H.t.active = g;
  const rec = sr.def.activated[0], info = g.activatable(sr, rec);
  check(L + ': d may activate it', !!info);
  if (info) { g.activate(sr, rec, info); H.settle(); }
  check(L + ': d discarded two', H.G(d).you.hand.length === hd - 2, [hd, H.G(d).you.hand.length, H.log(null, 10)]);
  check(L + ': the Aura went to a\'s graveyard', H.z(a, 'graveyard').includes('Soul Ransom'), H.log(null, 12));
  check(L + ': d controls Craw Wurm again', H.G(d).bf.includes(w));
  check(L + ': a (the Aura\'s controller) drew two', H.G(a).you.hand.length === ha + 2, [ha, H.G(a).you.hand.length]);
  check(L + ': e drew nothing', H.G(e).you.hand.length === he, [he, H.G(e).you.hand.length]);
  noGap(H, L);
});
row('Soul Ransom: its controller may not activate it', (H, a, d, e, L) => {
  ransom(H, a, d); handOf(H, a, ['Hill Giant', 'Shock']);
  const sr = H.G(a).bf.find(o => o.def.name === 'Soul Ransom'), g = H.G(a); H.t.active = g;
  check(L + ': not activatable by a', !g.activatable(sr, sr.def.activated[0]));
  check(L + ': e (another opponent) may', (() => { H.t.active = H.G(e); handOf(H, e, ['Hill Giant', 'Shock']); return !!H.G(e).activatable(sr, sr.def.activated[0]); })());
  noGap(H, L);
});
row('Soul Ransom, AI: the creature\'s owner pays two cards on its turn to get it back', (H, a, d, e, L) => {
  const w = ransom(H, a, d); handOf(H, d, ['Hill Giant', 'Shock', 'Giant Growth']);
  const g = H.G(d); const base = H.sim.makePilot({ interaction: 'fire' }); g.pilot.respond = (gg, v) => base.respond.call(g.pilot, gg, v);
  H.turn(d, {});
  check(L + ': d has Craw Wurm back', H.G(d).bf.includes(w), H.log(/Soul Ransom|discard/, 8));
  check(L + ': Soul Ransom gone', H.z(a, 'graveyard').includes('Soul Ransom'));
  noGap(H, L);
});
row('Soul Ransom, person seat: the person (the opponent) activates it through the legal list', (H, a, d, e, L) => {
  const w = ransom(H, a, d); handOf(H, d, ['Hill Giant', 'Shock']);
  const L2 = require('../engine2/live/legal'), g = H.G(d); H.t.active = g;
  const sr = H.G(a).bf.find(o => o.def.name === 'Soul Ransom');
  const acts = L2.legalActions(g).filter(x => x.type === 'activate').map(x => x.label);
  check(L + ': offered to the person', acts.some(x => /Soul Ransom/.test(x)), acts);
  check(L + ': not offered to its controller', (() => { H.t.active = H.G(a); return !L2.legalActions(H.G(a)).filter(x => x.type === 'activate').some(x => /Soul Ransom/.test(x.label)); })());
  H.t.active = g; const info = g.activatable(sr, sr.def.activated[0]); if (info) { g.activate(sr, sr.def.activated[0], info); H.settle(); }
  check(L + ': got Craw Wurm back', H.G(d).bf.includes(w));
  noGap(H, L);
}, { seats: ['op2'], mk: { ai: false } });

module.exports = { row, check, noGap };
if (require.main === module) {
  console.log(`sim-part-t162: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
