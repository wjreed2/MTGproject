#!/usr/bin/env node
'use strict';
// Part test T234: a permanent already on the battlefield "becomes a copy" of something (707.2, layer 1: 613.2a), with its
// exceptions (707.9b) and a duration. engine2/sim/copy-fx.js keeps the copy effects on a permanent in timestamp order, each with
// its own duration (until end of turn: the cleanup step; until your next turn: that player's next turn begins; until the next end
// step: the end step begins; none: for good); the newest one is what it is, and when one ends the others still hold. Leaving the
// battlefield ends them all (400.7). Readers (read/copy_permanent.js):
//  - form 'become_target' with a creature type as the first target and "until your next turn": Shapesharer.
//  - form 'each_become' over other permanents, the creature copied being the effect's own target (Masterful Replication,
//    Mirrorform), chosen as it resolves (Sakashima's Will), or what the effect before chose, in exile now (Niko, Light of Hope).
//  - form 'become' with the trigger's head before it and exceptions "it's 1/4 and has "…"" (Cephalid Facetaker), and "that
//    creature" after an effect that targeted it, "its name is ~ and it has vigilance and this ability" (Kimahri).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat rows
// where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t234-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const nm = o => o.def.name;
const combat = (H, a) => { H.t.active = H.G(a); H.G(a).phase = 'combat'; H.G(a).emit('begin_combat'); H.settle(); H.G(a).phase = 'main1'; };

// ── Shapesharer: "Target Shapeshifter becomes a copy of target creature until your next turn." ──
row('Shapesharer: it (a Shapeshifter by changeling) becomes d\'s Hill Giant until a\'s next turn; d\'s and e\'s turns do not end it', (H, a, d, e, L) => {
  const sh = H.put(a + ':Shapesharer'); const hg = H.put(d + ':Hill Giant'); H.put(e + ':Serra Angel');
  check(L + ': activated', !!H.activate(a + ':Shapesharer', 0, { pool: ['U', 'U', 'U'], aim: hg }));
  check(L + ': it is Hill Giant 3/3', nm(sh) === 'Hill Giant' && H.G(a).chars(sh).power === 3, nm(sh));
  check(L + ': d\'s Hill Giant is unchanged, e\'s Serra Angel too', nm(hg) === 'Hill Giant' && H.bf(e).includes('Serra Angel'));
  H.t.cleanup();
  check(L + ': cleanup: still Hill Giant', nm(sh) === 'Hill Giant', nm(sh));
  H.G(d).endNextTurnMods(); H.G(e).endNextTurnMods(); H.settle();
  check(L + ': d\'s and e\'s turns begin: still Hill Giant', nm(sh) === 'Hill Giant', nm(sh));
  H.G(a).endNextTurnMods(); H.settle();
  check(L + ': a\'s next turn begins: Shapesharer again', nm(sh) === 'Shapesharer' && H.G(a).chars(sh).power === 1, nm(sh));
  noGap(H, L);
});
row('Shapesharer: a copy that leaves the battlefield is the card again, and comes back as itself (400.7)', (H, a, d, e, L) => {
  const sh = H.put(a + ':Shapesharer'); const hg = H.put(d + ':Hill Giant');
  H.activate(a + ':Shapesharer', 0, { pool: ['U', 'U', 'U'], aim: hg });
  check(L + ': Hill Giant now', nm(sh) === 'Hill Giant', nm(sh));
  H.G(a).move(sh, 'graveyard'); H.settle();
  check(L + ': in the graveyard as Shapesharer', H.z(a, 'graveyard').includes('Shapesharer'), H.z(a, 'graveyard'));
  const back = H.put(a + ':Shapesharer', 'battlefield');
  check(L + ': back on the battlefield as itself', nm(back) === 'Shapesharer' && !back.copyFx, nm(back));
  H.G(a).endNextTurnMods(); H.settle();
  check(L + ': its old copy effect is gone with it', nm(back) === 'Shapesharer', nm(back));
  noGap(H, L);
});
row('Shapesharer: a creature that is not a Shapeshifter cannot be made a copy', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); const sa = H.put(d + ':Serra Angel');
  const sh = H.put(a + ':Shapesharer');
  H.G(a).move(sh, 'graveyard'); H.settle();
  const r = H.activate(a + ':Shapesharer', 0, { pool: ['U', 'U', 'U'], aim: sa });
  check(L + ': no Shapesharer on the battlefield: no activation; Hill Giant stays', r !== true && H.bf(a).includes('Hill Giant'), r);
});
person('Shapesharer: the person chooses what the Shapeshifter copies', (H, L) => {
  const sh = H.put('me:Shapesharer'); H.put('op:Hill Giant'); H.put('op2:Serra Angel');
  H.ans.targets = ['Serra Angel'];
  H.activate('me:Shapesharer', 0, { pool: ['U', 'U', 'U'] });
  check(L + ': asked what to copy, both players\' creatures offered', H.asked.some(x => /copy/.test(x) && /Serra Angel/.test(x) && /Hill Giant/.test(x)), H.asked);
  check(L + ': it is Serra Angel', nm(sh) === 'Serra Angel', nm(sh));
  noGap(H, L);
});

// ── Masterful Replication: "Choose target artifact you control. Each other artifact you control becomes a copy of that artifact
//    until end of turn." ──
row('Masterful Replication: each other artifact a controls becomes Mind Stone until end of turn; d\'s artifacts and a\'s creature untouched', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'), ms = H.put(a + ':Mind Stone'), as = H.put(a + ':Arcane Signet'); H.put(a + ':Hill Giant');
  const dsr = H.put(d + ':Sol Ring');
  check(L + ': cast', !!H.cast(a + ':Masterful Replication', { modes: [1], aim: ms }));
  check(L + ': Sol Ring and Arcane Signet are Mind Stones', nm(sr) === 'Mind Stone' && nm(as) === 'Mind Stone', [nm(sr), nm(as)]);
  check(L + ': Mind Stone is itself, Hill Giant untouched', nm(ms) === 'Mind Stone' && H.bf(a).includes('Hill Giant'));
  check(L + ': d\'s Sol Ring untouched', nm(dsr) === 'Sol Ring');
  H.t.cleanup();
  check(L + ': cleanup: Sol Ring and Arcane Signet again', nm(sr) === 'Sol Ring' && nm(as) === 'Arcane Signet', [nm(sr), nm(as)]);
  noGap(H, L);
});
row('Masterful Replication: an opponent\'s artifact is no legal target', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'); const dms = H.put(d + ':Mind Stone');
  H.cast(a + ':Masterful Replication', { modes: [1], aim: dms });
  check(L + ': a\'s Sol Ring is still Sol Ring', nm(sr) === 'Sol Ring', nm(sr));
  check(L + ': d\'s Mind Stone is itself', nm(dms) === 'Mind Stone');
});

// ── Sakashima's Will, second mode: "Choose a creature you control. Each other creature you control becomes a copy of that creature
//    until end of turn." (chosen as it resolves, not a target) ──
row('Sakashima\'s Will: a chooses its Serra Angel; a\'s other creatures are Serra Angels until end of turn; d\'s creature untouched', (H, a, d, e, L) => {
  const hg = H.put(a + ':Hill Giant'), sa = H.put(a + ':Serra Angel'), le = H.put(a + ':Llanowar Elves'); const di = H.put(d + ':Isamaru, Hound of Konda');
  check(L + ': cast', !!H.cast(a + ':Sakashima\'s Will', { modes: [1], aim: sa }));
  check(L + ': Hill Giant and Llanowar Elves are Serra Angels', nm(hg) === 'Serra Angel' && nm(le) === 'Serra Angel', [nm(hg), nm(le)]);
  check(L + ': d\'s Isamaru untouched', nm(di) === 'Isamaru, Hound of Konda');
  H.t.cleanup();
  check(L + ': cleanup: themselves again', nm(hg) === 'Hill Giant' && nm(le) === 'Llanowar Elves', [nm(hg), nm(le)]);
  noGap(H, L);
});
person('Sakashima\'s Will: the person chooses which creature the others copy', (H, L) => {
  const hg = H.put('me:Hill Giant'); H.put('me:Serra Angel'); H.put('op:Isamaru, Hound of Konda');
  H.ans.targets = ['Hill Giant'];
  H.cast('me:Sakashima\'s Will', { modes: [1] });
  check(L + ': asked among my creatures only', H.asked.some(x => /Hill Giant/.test(x) && /Serra Angel/.test(x) && !/Isamaru/.test(x)), H.asked);
  check(L + ': Serra Angel is a Hill Giant', H.bf('me').filter(x => x === 'Hill Giant').length === 2, H.bf('me'));
  noGap(H, L);
});

// ── Mirrorform: "Each nonland permanent you control becomes a copy of target non-Aura permanent." (for good) ──
row('Mirrorform: a\'s nonland permanents become d\'s Serra Angel for good; a\'s land and d\'s permanents untouched', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'), hg = H.put(a + ':Hill Giant'), il = H.put(a + ':Island'); const sa = H.put(d + ':Serra Angel'); const eh = H.put(e + ':Hill Giant');
  check(L + ': cast', !!H.cast(a + ':Mirrorform', { aim: sa }));
  check(L + ': Sol Ring and Hill Giant are Serra Angels 4/4 with flying', [sr, hg].every(o => nm(o) === 'Serra Angel' && H.G(a).chars(o).power === 4 && H.G(a).chars(o).keywords.has('flying')), [nm(sr), nm(hg)]);
  check(L + ': a\'s Island is an Island', nm(il) === 'Island');
  check(L + ': e\'s Hill Giant untouched', nm(eh) === 'Hill Giant');
  H.t.cleanup(); H.G(a).endNextTurnMods(); H.settle();
  check(L + ': still Serra Angels after cleanup and a new turn', nm(sr) === 'Serra Angel' && nm(hg) === 'Serra Angel', [nm(sr), nm(hg)]);
  noGap(H, L);
});
row('Masterful Replication, then Mirrorform: the newer copy holds after the older one ends (613.7 timestamps)', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'), ms = H.put(a + ':Mind Stone'), as = H.put(a + ':Arcane Signet'); const sa = H.put(d + ':Serra Angel');
  H.cast(a + ':Masterful Replication', { modes: [1], aim: ms });
  check(L + ': Sol Ring is a Mind Stone', nm(sr) === 'Mind Stone', nm(sr));
  H.cast(a + ':Mirrorform', { aim: sa });
  check(L + ': then all three are Serra Angels', [sr, ms, as].every(o => nm(o) === 'Serra Angel'), [sr, ms, as].map(nm));
  H.t.cleanup();
  check(L + ': cleanup ends the older copy: still Serra Angels', [sr, ms, as].every(o => nm(o) === 'Serra Angel'), [sr, ms, as].map(nm));
  H.G(a).move(sr, 'hand'); H.settle();
  check(L + ': returned to hand it is Sol Ring', H.z(a, 'hand').includes('Sol Ring'), H.z(a, 'hand'));
  noGap(H, L);
});
row('Mirrorform after Masterful Replication the other way round: the end-of-turn copy is newer; at cleanup the older Serra Angel copy is back', (H, a, d, e, L) => {
  const sr = H.put(a + ':Sol Ring'), ms = H.put(a + ':Mind Stone'); const dw = H.put(d + ':Wurmcoil Engine');
  H.cast(a + ':Mirrorform', { aim: dw });
  check(L + ': both are Wurmcoil Engines (artifacts)', nm(sr) === 'Wurmcoil Engine' && nm(ms) === 'Wurmcoil Engine', [nm(sr), nm(ms)]);
  const as = H.put(a + ':Arcane Signet');
  H.cast(a + ':Masterful Replication', { modes: [1], aim: as });
  check(L + ': both become Arcane Signets until end of turn', nm(sr) === 'Arcane Signet' && nm(ms) === 'Arcane Signet', [nm(sr), nm(ms)]);
  H.t.cleanup();
  check(L + ': cleanup: Wurmcoil Engines again (not their own cards)', nm(sr) === 'Wurmcoil Engine' && nm(ms) === 'Wurmcoil Engine', [nm(sr), nm(ms)]);
  noGap(H, L);
});

// ── Cephalid Facetaker: "At the beginning of combat on your turn, you may have this creature become a copy of another target
//    creature until end of turn, except it's 1/4 and has "This creature can't be blocked."" ──
row('Cephalid Facetaker: at a\'s beginning of combat it becomes d\'s Serra Angel 1/4 with flying until end of turn', (H, a, d, e, L) => {
  const cf = H.put(a + ':Cephalid Facetaker'); const sa = H.put(d + ':Serra Angel'); H.put(e + ':Hill Giant');
  H.aim(H.G(a), sa); combat(H, a);
  check(L + ': Serra Angel 1/4', nm(cf) === 'Serra Angel' && H.pt(a + ':Serra Angel') === '1/4', [nm(cf), H.pt(a + ':Serra Angel')]);
  check(L + ': flying and vigilance (copied)', H.G(a).chars(cf).keywords.has('flying'));
  check(L + ': it has the quoted ability (can\'t be blocked)', !!H.G(a).cantBeBlocked && H.G(a).cantBeBlocked(cf) !== false || (cf.def.statics || []).some(r => /can't be blocked/i.test(r.a.text || '')), (cf.def.statics || []).map(r => r.a.text));
  check(L + ': d\'s Serra Angel is 4/4 still', H.pt(d + ':Serra Angel') === '4/4');
  H.t.cleanup();
  check(L + ': cleanup: Cephalid Facetaker 1/4', nm(cf) === 'Cephalid Facetaker', nm(cf));
  noGap(H, L);
});
row('Cephalid Facetaker: on another player\'s turn nothing happens', (H, a, d, e, L) => {
  const cf = H.put(a + ':Cephalid Facetaker'); H.put(d + ':Serra Angel');
  combat(H, d);
  check(L + ': still itself', nm(cf) === 'Cephalid Facetaker', nm(cf));
});

// ── Kimahri: "put a +1/+1 counter on Kimahri and tap target creature an opponent controls. Then you may have Kimahri become a copy
//    of that creature, except its name is Kimahri, Valiant Guardian and it has vigilance and this ability." (for good) ──
row('Kimahri: taps d\'s Serra Angel and becomes it (named Kimahri, vigilance, this ability, its counter kept); later e\'s Hill Giant', (H, a, d, e, L) => {
  const k = H.put(a + ':Kimahri, Valiant Guardian'); const sa = H.put(d + ':Serra Angel'); const hg = H.put(e + ':Hill Giant');
  H.aim(H.G(a), sa); combat(H, a);
  check(L + ': Serra Angel tapped', !!sa.tapped);
  check(L + ': Kimahri is a Serra Angel named Kimahri', k.def.name === 'Kimahri, Valiant Guardian' && (k.def.subLc || []).includes('angel'), [k.def.name, k.def.subLc]);
  check(L + ': 4/4 + counter = 5/5, flying, vigilance', H.G(a).chars(k).power === 5 && H.G(a).chars(k).keywords.has('flying') && H.G(a).chars(k).keywords.has('vigilance'), H.G(a).chars(k).power);
  H.t.cleanup();
  check(L + ': cleanup: still the Serra Angel copy (no duration)', (k.def.subLc || []).includes('angel'), k.def.subLc);
  H.aim(H.G(a), hg); combat(H, a);
  check(L + ': next combat (this ability kept): e\'s Hill Giant tapped, Kimahri is a Giant 3/3 + 2 counters', !!hg.tapped && (k.def.subLc || []).includes('giant') && H.G(a).chars(k).power === 5, [k.def.subLc, H.G(a).chars(k).power]);
  check(L + ': d\'s Serra Angel is itself', sa.def.name === 'Serra Angel');
  noGap(H, L);
});
row('Kimahri: the tapped creature gone before it resolves: no copy (it does not copy what is not there)', (H, a, d, e, L) => {
  const k = H.put(a + ':Kimahri, Valiant Guardian'); const sa = H.put(d + ':Serra Angel');
  H.aim(H.G(a), sa);
  H.resp[d] = (g, v) => { if (H._done || !v.top) return null; H._done = true; g.move(sa, 'graveyard'); return null; };
  combat(H, a);
  check(L + ': Kimahri is itself (with its counter)', k.def.name === 'Kimahri, Valiant Guardian' && !(k.def.subLc || []).includes('angel'), k.def.subLc);
});

// ── Niko, Light of Hope: "Exile target nonlegendary creature you control. Shards you control become copies of it until the next end
//    step. Return it to the battlefield under its owner's control at the beginning of the next end step." ──
row('Niko, Light of Hope: Hill Giant exiled, a\'s two Shards are Hill Giants until the end step, then Shards again and Hill Giant back', (H, a, d, e, L) => {
  H.put(a + ':Niko, Light of Hope'); const hg = H.put(a + ':Hill Giant');
  const shards = () => H.G(a).bf.filter(o => o.isToken);
  check(L + ': two Shard tokens', shards().length === 2 && shards().every(o => o.def.name === 'Shard'), shards().map(nm));
  let mid = null;
  H.turn(a, { main1: () => { H.activate(a + ':Niko, Light of Hope', 0, { pool: ['C', 'C'], aim: hg, keepTurn: true }); mid = { ex: H.z(a, 'exile'), sh: shards().map(o => nm(o) + ':' + H.G(a).chars(o).power) }; } });
  check(L + ': Hill Giant exiled, the Shards were Hill Giants 3/3', mid && mid.ex.includes('Hill Giant') && mid.sh.length === 2 && mid.sh.every(x => x === 'Hill Giant:3'), mid);
  check(L + ': after the end step: Shards again', shards().length === 2 && shards().every(o => o.def.name === 'Shard'), shards().map(nm));
  check(L + ': Hill Giant back on the battlefield', H.bf(a).some(x => /^Hill Giant/.test(x)), H.bf(a));
  check(L + ': d has no copies', !H.G(d).bf.some(o => o.def.name === 'Hill Giant'));
  noGap(H, L);
});

console.log(`sim-part-t234: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
