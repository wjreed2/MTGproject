#!/usr/bin/env node
'use strict';
// Part test T158: two shapes T155 left, each a general rule:
//  - "Target unblocked attacking creature becomes blocked" / "Attacking creatures become blocked" with no blocker (Curtain of
//    Light, Trap Runner, Fog Patch; 509.1h): read/restriction.js form 'become_blocked' puts an entry with no blocker in the
//    attacking player's block map; Table#duel then deals no combat damage unless the creature has trample.
//  - "Any player may activate this ability" (cross-seat activation): see the rows below.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the attacker / other player on the next
// seat (d) and the one after (e). Cards: scripts/fixtures/parts/t158-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t158-cards.json')).cards;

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
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const fill = g => { for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C', 'C', 'C'])) g.you.pool.push(m); };
// d attacks a with `atts`; during the declare-blockers step a casts / activates `act` once (the stack is empty then)
function combatWith(H, d, a, atts, act) {
  let done = false;
  H.resp[a] = (g, v) => { if (done || H.t.step !== 'blockers' || (v && v.top)) return null; done = true; return act(g); };
  H.turn(d, { attack: atts.map(o => [d + ':' + o.def.name, a]) });
  return done;
}
const castNow = (H, a, card, aim) => g => { H.aim(g, aim); const ob = H.find(a + ':' + card, ['hand']); fill(g); const info = g.castable(ob, 'hand'); return info ? { obj: ob, info } : null; };

module.exports = { row, check, noGap, fill, combatWith, castNow };
if (require.main === module) {
  row('Curtain of Light: the unblocked attacker becomes blocked and deals no damage', (H, a, d, e, L) => {
    const w = H.put(d + ':Craw Wurm'); H.put(a + ':Curtain of Light', 'hand');
    const life = H.G(a).you.life;
    check(L + ': cast in the blockers step', combatWith(H, d, a, [w], castNow(H, a, 'Curtain of Light', w)));
    check(L + ': Curtain resolved', H.z(a, 'graveyard').includes('Curtain of Light'), H.z(a, 'graveyard'));
    check(L + ': no combat damage to a', H.G(a).you.life === life, H.G(a).you.life);
    check(L + ': e untouched', H.G(e).you.life === 40 || H.G(e).you.life === life, H.G(e).you.life);
    check(L + ': the log says it becomes blocked', H.log(/Craw Wurm becomes blocked/).length === 1, H.log(null, 12));
    noGap(H, L);
  });
  row('Trap Runner: {T} makes the unblocked attacker blocked; a trampler still deals all its damage', (H, a, d, e, L) => {
    const w = H.put(d + ':Craw Wurm'), cd = H.put(d + ':Colossal Dreadmaw'), tr = H.put(a + ':Trap Runner');
    const life = H.G(a).you.life;
    // activate in the blockers step through the game's own path: the respond hook activates Trap Runner on Craw Wurm, then Dreadmaw
    // is left alone (Trap Runner has one {T})
    let done = false;
    H.resp[a] = g => { if (done || H.t.step !== 'blockers') return null; done = true; H.aim(g, w); const rec = tr.def.activated[0]; const info = g.activatable(tr, rec);
      check(L + ': activatable after blockers', !!info); if (info) g.activate(tr, rec, info); return null; };
    H.turn(d, { attack: [[d + ':Craw Wurm', a], [d + ':Colossal Dreadmaw', a]] });
    check(L + ': Trap Runner tapped', tr.tapped);
    check(L + ': only Dreadmaw\'s 6 got through', H.G(a).you.life === life - 6, H.G(a).you.life);
    check(L + ': not activatable before combat', (() => { H.t.active = H.G(d); for (const x of H.t.games) x.phase = 'main1'; tr.tapped = false; return !H.G(a).activatable(tr, tr.def.activated[0]); })());
    noGap(H, L);
  });
  row('Fog Patch: every attacker becomes blocked; trample still goes through', (H, a, d, e, L) => {
    H.put(d + ':Craw Wurm'); H.put(d + ':Hill Giant'); H.put(d + ':Colossal Dreadmaw'); H.put(a + ':Fog Patch', 'hand');
    const life = H.G(a).you.life;
    check(L + ': cast in the blockers step', combatWith(H, d, a, [H.ref(d + ':Craw Wurm').o, H.ref(d + ':Hill Giant').o, H.ref(d + ':Colossal Dreadmaw').o], castNow(H, a, 'Fog Patch')));
    check(L + ': only the trampler\'s 6', H.G(a).you.life === life - 6, H.G(a).you.life);
    check(L + ': three became blocked', H.log(/becomes blocked/).length === 3, H.log(/becomes blocked/));
    noGap(H, L);
  });
  row('Dazzling Beauty: the attacker becomes blocked; the card comes at the next turn\'s upkeep', (H, a, d, e, L) => {
    const w = H.put(d + ':Craw Wurm'); H.put(a + ':Dazzling Beauty', 'hand');
    const life = H.G(a).you.life; let h0 = -1;
    combatWith(H, d, a, [w], g => { const r = castNow(H, a, 'Dazzling Beauty', w)(g); h0 = g.you.hand.length; return r; });
    check(L + ': no combat damage', H.G(a).you.life === life, H.G(a).you.life);
    check(L + ': no card drawn yet', H.G(a).you.hand.length === h0 - 1, [h0, H.G(a).you.hand.length]);
    H.turn(e, {});
    check(L + ': drawn at the next upkeep', H.G(a).you.hand.length === h0, [h0, H.G(a).you.hand.length]);
    noGap(H, L);
  });
  row('Curtain of Light, person seat: the person picks the attacker', (H, a, d, e, L) => {
    const w = H.put(d + ':Craw Wurm'), hg = H.put(d + ':Hill Giant'); H.put(a + ':Curtain of Light', 'hand');
    const life = H.G(a).you.life; H.ans.target = 'Hill Giant';
    combatWith(H, d, a, [w, hg], castNow(H, a, 'Curtain of Light', hg));
    check(L + ': only Craw Wurm\'s 6 got through', H.G(a).you.life === life - 6, [H.G(a).you.life, H.asked]);
    check(L + ': the person was asked for the target', H.asked.some(q => /unblocked attacking|Hill Giant/.test(q)), H.asked);
    noGap(H, L);
  }, { seats: ['me'], mk: { ai: false } });
  // ── "Any player may activate this ability" ──
  // the harness scripts every AI seat's priority (H.resp); these rows let the real pilot answer (Pilot#respond / anyActOption)
  const realAi = H => { for (const g of H.t.games) { if (g.isHuman) continue; const base = H.sim.makePilot({ interaction: 'fire' }); g.pilot.respond = (gg, v) => base.respond.call(g.pilot, gg, v); } };
  const lands = (H, s, n) => { realAi(H); for (let i = 0; i < n; i++) H.put(s + ':Island'); };
  // player `a` activates the ability of `o` (another seat's permanent) with `ms` in its pool
  // (it is a's turn from then on: an "until end of turn" change belongs to the turn it was made in)
  const actOn = (H, a, o, ms, aim) => { const g = H.G(a); H.aim(g, aim); g.you.pool.length = 0; for (const m of ms) g.you.pool.push(m); H.t.active = g;
    const rec = o.def.activated[0], info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); H.settle(); } g.you.pool.length = 0; return !!info; };
  row('Ribbon Snake: the defending player pays {2} so it loses flying, then blocks it', (H, a, d, e, L) => {
    const rs = H.put(d + ':Ribbon Snake'), hg = H.put(a + ':Hill Giant'); lands(H, a, 2); lands(H, d, 2); lands(H, e, 2);
    const life = H.G(a).you.life;
    H.turn(d, { attack: [[d + ':Ribbon Snake', a]] }, { [a]: { blocks: { [a + ':Hill Giant']: d + ':Ribbon Snake' } } });
    check(L + ': it lost flying (paid by a)', H.log(/Ribbon Snake loses flying/).length === 1, H.log(/Ribbon|activate/, 10));
    const tappedIs = s2 => H.G(s2).bf.filter(o => o.def.name === 'Island' && o.tapped).length;
    check(L + ': a\'s two Islands paid', tappedIs(a) === 2, H.bf(a));
    check(L + ': Hill Giant blocked it: no damage to a', H.G(a).you.life === life, H.G(a).you.life);
    check(L + ': Ribbon Snake died', rs.zone !== 'battlefield');
    check(L + ': d and e did not pay', tappedIs(d) === 0 && tappedIs(e) === 0, [H.bf(d), H.bf(e)]);
    check(L + ': only one activation', H.log(/activate Ribbon Snake/).length === 1, H.log(/activate Ribbon Snake/));
    noGap(H, L);
  });
  row('Ribbon Snake: no blocker for it after the loss: nobody pays', (H, a, d, e, L) => {
    H.put(d + ':Ribbon Snake'); lands(H, a, 2);
    H.turn(d, { attack: [[d + ':Ribbon Snake', a]] });
    check(L + ': not activated', H.log(/activate Ribbon Snake/).length === 0, H.log(/activate/));
    noGap(H, L);
  });
  row('Zerapa Minotaur: the blocking player pays {2}, it loses first strike, both die', (H, a, d, e, L) => {
    const z = H.put(d + ':Zerapa Minotaur'), hg = H.put(a + ':Hill Giant'); lands(H, a, 2); lands(H, d, 2);
    H.turn(d, { attack: [[d + ':Zerapa Minotaur', a]] }, { [a]: { blocks: { [a + ':Hill Giant']: d + ':Zerapa Minotaur' } } });
    check(L + ': activated by a', H.log(/activate Zerapa/).length === 1, H.log(/activate|Zerapa/, 10));
    check(L + ': both died', z.zone !== 'battlefield' && hg.zone !== 'battlefield', [z.zone, hg.zone]);
    noGap(H, L);
  });
  row('Zerapa Minotaur blocking: the attacking player pays so its attacker trades', (H, a, d, e, L) => {
    const z = H.put(d + ':Zerapa Minotaur'), hg = H.put(a + ':Hill Giant'); lands(H, a, 2); lands(H, d, 2);
    H.turn(a, { attack: [[a + ':Hill Giant', d]] }, { [d]: { blocks: { [d + ':Zerapa Minotaur']: a + ':Hill Giant' } } });
    check(L + ': activated by a', H.log(/activate Zerapa/).length === 1, H.log(/activate|Zerapa/, 10));
    check(L + ': both died', z.zone !== 'battlefield' && hg.zone !== 'battlefield', [z.zone, hg.zone]);
    noGap(H, L);
  });
  row('Vintara Elephant: blocked, the defender pays {3}: no trample damage', (H, a, d, e, L) => {
    H.put(d + ':Vintara Elephant'); H.put(a + ':Wind Drake'); lands(H, a, 3); lands(H, d, 3);
    const life = H.G(a).you.life;
    H.turn(d, { attack: [[d + ':Vintara Elephant', a]] }, { [a]: { blocks: { [a + ':Wind Drake']: d + ':Vintara Elephant' } } });
    check(L + ': activated', H.log(/activate Vintara/).length === 1, H.log(/activate|Vintara/, 10));
    check(L + ': no damage to a', H.G(a).you.life === life, H.G(a).you.life);
    noGap(H, L);
  });
  row('Glittering Lynx: blocked by Hill Giant, the defender pays {2}: the Lynx dies', (H, a, d, e, L) => {
    const lx = H.put(d + ':Glittering Lynx'); H.put(a + ':Hill Giant'); lands(H, a, 2);
    H.turn(d, { attack: [[d + ':Glittering Lynx', a]] }, { [a]: { blocks: { [a + ':Hill Giant']: d + ':Glittering Lynx' } } });
    check(L + ': activated', H.log(/loses its damage prevention/).length === 1, H.log(/activate|Lynx/, 10));
    check(L + ': the Lynx died', lx.zone !== 'battlefield', lx.zone);
    noGap(H, L);
  });
  row('Glittering Lynx: with no mana the defender cannot pay: it survives', (H, a, d, e, L) => {
    const lx = H.put(d + ':Glittering Lynx'); H.put(a + ':Hill Giant');
    H.turn(d, { attack: [[d + ':Glittering Lynx', a]] }, { [a]: { blocks: { [a + ':Hill Giant']: d + ':Glittering Lynx' } } });
    check(L + ': the Lynx survived', lx.zone === 'battlefield', lx.zone);
    noGap(H, L);
  });
  row('Saproling Cluster / Land\'s Edge / Nullhide Ferox: another player activates, pays and gets the result', (H, a, d, e, L) => {
    const sc = H.put(d + ':Saproling Cluster'), le = H.put(d + ":Land's Edge"), nf = H.put(d + ':Nullhide Ferox');
    H.put(a + ':Shock', 'hand'); H.put(a + ':Forest', 'hand');
    check(L + ': Cluster activated by a', actOn(H, a, sc, ['G']));
    check(L + ': the Saproling is a\'s', H.bf(a).includes('Saproling') && !H.bf(d).includes('Saproling'), [H.bf(a), H.bf(d)]);
    check(L + ': a discarded', H.z(a, 'graveyard').length === 1 && H.z(d, 'graveyard').length === 0, [H.z(a, 'graveyard'), H.z(d, 'graveyard')]);
    const le0 = H.G(e).you.life;
    check(L + ': Land\'s Edge activated by a', actOn(H, a, le, [], 'player:' + e));
    check(L + ': a discarded the Forest: 2 damage to e', H.G(e).you.life === le0 - 2 && H.z(a, 'graveyard').includes('Forest'), [H.life(), H.z(a, 'graveyard')]);
    check(L + ': Ferox activated by a', actOn(H, a, nf, ['U', 'U']));
    check(L + ': Ferox lost hexproof', !H.kws(d + ':Nullhide Ferox').includes('hexproof'), H.kws(d + ':Nullhide Ferox'));
    check(L + ': a cannot activate another player\'s ordinary ability', !actOn(H, a, H.put(d + ':Trap Runner'), ['U']));
    noGap(H, L);
  });
  row('Well of Knowledge: any player in their own draw step, never outside it', (H, a, d, e, L) => {
    const w = H.put(d + ':Well of Knowledge'); lands(H, a, 2); lands(H, d, 2); lands(H, e, 2);
    check(L + ': not in a main phase', !actOn(H, a, w, ['U', 'U']));
    const h0 = H.G(a).you.hand.length, hd = H.G(d).you.hand.length, he = H.G(e).you.hand.length;
    H.turn(a, {});
    check(L + ': a drew 2 (draw step + Well)', H.G(a).you.hand.length >= h0 + 2 && H.log(/activate Well of Knowledge/).length === 1, [h0, H.G(a).you.hand.length, H.log(/Well|draw/i, 6)]);
    check(L + ': d and e drew nothing on a\'s turn', H.G(d).you.hand.length === hd && H.G(e).you.hand.length === he);
    noGap(H, L);
  });
  row('person seat: another player\'s Ribbon Snake ability is offered to the person', (H, a, d, e, L) => {
    const L2 = require('../engine2/live/legal');
    H.put(d + ':Ribbon Snake'); H.put(d + ':Trap Runner'); lands(H, a, 2); H.t.active = H.G(a);
    const acts = L2.legalActions(H.G(a)).filter(x => x.type === 'activate').map(x => x.label);
    check(L + ': Ribbon Snake offered', acts.some(x => /^Ribbon Snake:/.test(x)), acts);
    check(L + ': Trap Runner not offered', !acts.some(x => /^Trap Runner/.test(x)), acts);
  }, { seats: ['me'], mk: { ai: false } });
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
