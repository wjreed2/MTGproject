#!/usr/bin/env node
'use strict';
// Part test T181 (ranks 2501-5000 of the top 5000, continuing T179 from the bottom of T169's list), each a general rule:
//  - filter.js: "<permanents> you (both) own and control" (Yorion, Sky Nomad): controlled by the source's controller and owned
//    by them; a permanent it has gained control of (o.stolen) and its own permanent another player controls are not offered.
//    read/exile.js youOwn no longer takes "you own and control" (that branch also offered your stolen-away permanents).
//  - read/change_type.js: "If the token isn't a creature, it becomes a 2/2 Robot Villain creature in addition to its other types"
//    (Ultron): the token just made; the set_pt part shares the read condition.
//  - lock useGaps: a read Role is made from roles.js, its spec's words are no token gap (Monstrous Rage, Royal Treatment).
//  - rules.js compileGranted: token triggers "Whenever you draw a card" / "Whenever a land you control enters", "put a loyalty
//    counter on each <Sub> you control", "create fourteen Treasure tokens"; cards.js tokenDef: a token's own name means itself
//    (Smaug), symbols whose braces the data lost restored, a land token's manland ability (Mutable Explorer).
//  - read/put_counter.js next_cast: "When you next cast a creature spell this turn, that creature enters with N additional
//    +1/+1 counters on it" (Yuna's mana ability rider, Summon: Fenrir); read/amount.js "that number of +1/+1 counters" after
//    "if it had one or more counters on it" (Yuna).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const F = require('../engine2/sim/filter');
const cards = require(path.join(__dirname, 'fixtures/parts/t181-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, Object.assign({ ai: true, cards }, opts || {})); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const endStep = H => { for (const g of H.t.games) for (const f of (g.endStep || []).splice(0)) f(); H.settle(); };   // the turn's end-step delayed triggers

// Yorion: only what a both owns and controls is offered; the chosen cards return at the next end step
row('Yorion, Sky Nomad: exile any number of other nonland permanents you own and control; they return at the next end step', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(a + ':Forest');
  const gob = H.put(d + ':Raging Goblin'); H.G(a).takeControl(gob, {});          // a controls d's Raging Goblin
  const ring = H.put(a + ':Sol Ring'); H.G(d).takeControl(ring, {});           // d controls a's Sol Ring
  let offered = null; const P = H.G(a).pilot, was = P.chooseOwnTargets;
  P.chooseOwnTargets = function (g, cands, max, info) { if (info && info.op === 'exile') { offered = cands.map(o => o.def.name); return cands.slice(0, max); } return was.apply(this, arguments); };
  H.put(a + ':Yorion, Sky Nomad');
  check(L + ': offered exactly Hill Giant (owned and controlled; not Yorion, the land, the borrowed Goblin or the lent Sol Ring)', JSON.stringify(offered) === '["Hill Giant"]', offered);
  check(L + ': Hill Giant exiled', H.z(a, 'exile').includes('Hill Giant') && !H.bf(a).includes('Hill Giant'), [H.bf(a), H.z(a, 'exile')]);
  check(L + ': the Goblin stays with a, Sol Ring with d', H.bf(a).includes('Raging Goblin') && H.bf(d).includes('Sol Ring'), [H.bf(a), H.bf(d)]);
  endStep(H);
  check(L + ': Hill Giant back on a\'s battlefield at the end step', H.bf(a).includes('Hill Giant') && !H.z(a, 'exile').includes('Hill Giant'), [H.bf(a), H.z(a, 'exile')]);
  check(L + ': nothing of d or e moved', !H.z(d, 'exile').length && !H.z(e, 'exile').length, [H.z(d, 'exile'), H.z(e, 'exile')]);
  noGap(H, L);
});
// the person chooses which (seat me)
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Yorion [person]';
  try {
    H.put('me:Hill Giant'); H.put('me:Ornithopter'); const gob = H.put('op:Raging Goblin'); H.G('me').takeControl(gob, {});
    H.ans.targets = ['Ornithopter'];
    H.put('me:Yorion, Sky Nomad');
    const q = H.asked.find(x => /Yorion/.test(x)) || '';
    check(L + ': the person was asked', !!q, H.asked);
    check(L + ': the question offers Hill Giant and Ornithopter, not the borrowed Goblin', /Hill Giant/.test(q) && /Ornithopter/.test(q) && !/Raging Goblin/.test(q), q);
    check(L + ': only Ornithopter exiled (my choice)', H.z('me', 'exile').includes('Ornithopter') && H.bf('me').includes('Hill Giant'), [H.bf('me'), H.z('me', 'exile')]);
    endStep(H);
    check(L + ': Ornithopter back at the end step', H.bf('me').includes('Ornithopter'), H.bf('me'));
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

// Ultron: the copy of a noncreature artifact is a 2/2 Robot Villain artifact creature; a creature's copy keeps its own size
row('Ultron, Artificial Malevolence: pay {2}: a token copy of the entering nontoken artifact; if the token is not a creature it becomes a 2/2 Robot Villain creature in addition', (H, a, d, e, L) => {
  for (let i = 0; i < 4; i++) H.put(a + ':Island');
  H.put(a + ':Ultron, Artificial Malevolence'); H.put(d + ':Mind Stone');
  H.put(a + ':Mind Stone');
  const toks = H.G(a).bf.filter(o => o.isToken && o.def.name === 'Mind Stone');
  check(L + ': one token copy of Mind Stone', toks.length === 1, H.bf(a));
  const t0 = toks[0], c = t0 && H.G(a).chars(t0);
  check(L + ': the token is a 2/2 artifact creature, Robot Villain', !!t0 && H.G(a).isCreature(t0) && c.power === 2 && c.toughness === 2 && t0.def.types.has('artifact') && F.hasSub(H.G(a), t0, 'robot') && F.hasSub(H.G(a), t0, 'villain'), t0 && [c.power, c.toughness, [...F.subsOf(H.G(a), t0)]]);
  const real = H.G(a).bf.find(o => !o.isToken && o.def.name === 'Mind Stone');
  check(L + ': the real Mind Stone is not a creature', !!real && !H.G(a).isCreature(real), H.bf(a));
  check(L + ": d's Mind Stone made nothing (not a's artifact)", !H.G(d).bf.some(o => o.isToken) && H.G(a).bf.filter(o => o.isToken).length === 1, [H.bf(a), H.bf(d)]);
  H.put(a + ':Ornithopter');
  const orn = H.G(a).bf.filter(o => o.isToken && o.def.name === 'Ornithopter');
  check(L + ': Ornithopter\'s copy is a creature already: it stays 0/2', orn.length === 1 && H.G(a).chars(orn[0]).power === 0 && H.G(a).chars(orn[0]).toughness === 2, orn.map(o => H.G(a).chars(o)));
  noGap(H, L);
});
// the person decides whether to pay (seat me)
for (const yes of [true, false]) {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Ultron [person, ' + (yes ? 'pays' : 'declines') + ']';
  try {
    for (let i = 0; i < 4; i++) H.put('me:Island');
    H.put('me:Ultron, Artificial Malevolence'); H.ans.may_pay = yes;
    H.put('me:Mind Stone');
    check(L + ': the person was asked', H.asked.some(q => /^may_pay: Ultron.*pay \{2\}/.test(q)), H.asked);
    const toks = H.G('me').bf.filter(o => o.isToken);
    check(L + ': ' + (yes ? 'a 2/2 token copy' : 'no token'), yes ? toks.length === 1 && H.G('me').chars(toks[0]).power === 2 : toks.length === 0, H.bf('me'));
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

// Roles: a read Role (read/create_token.js rd.role) is made from roles.js (the CR's text), so its spec's words are no gap
row('Monstrous Rage: target creature gets +2/+0 until end of turn and a Monster Role (+1/+1, trample) is attached to it', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  check(L + ': cast at a\'s Hill Giant', !!H.cast(a + ':Monstrous Rage', { aim: a + ':Hill Giant' }));
  check(L + ': Hill Giant is 6/4 with trample', H.pt(a + ':Hill Giant') === '6/4' && H.kws(a + ':Hill Giant').includes('trample'), [H.pt(a + ':Hill Giant'), H.kws(a + ':Hill Giant')]);
  check(L + ': a Monster Role on a\'s battlefield, attached to it', H.G(a).bf.some(o => o.isToken && /Monster/.test(o.def.name) && o.attachedTo === H.ref(a + ':Hill Giant').o), H.bf(a));
  check(L + ': d\'s Hill Giant untouched', H.pt(d + ':Hill Giant') === '3/3', H.pt(d + ':Hill Giant'));
  noGap(H, L);
});
row('Royal Treatment: target creature you control gains hexproof until end of turn and a Royal Role (+1/+1, ward {1}) is attached to it', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  check(L + ': cast', !!H.cast(a + ':Royal Treatment', { aim: a + ':Hill Giant' }));
  const k = H.kws(a + ':Hill Giant');
  check(L + ': Hill Giant is 4/4 with hexproof and ward', H.pt(a + ':Hill Giant') === '4/4' && k.includes('hexproof') && k.includes('ward'), [H.pt(a + ':Hill Giant'), k]);
  check(L + ': d\'s Hill Giant untouched', H.pt(d + ':Hill Giant') === '3/3' && !H.kws(d + ':Hill Giant').includes('ward'), H.kws(d + ':Hill Giant'));
  noGap(H, L);
});

// Token abilities in the granted-ability grammar (rules.js compileGranted): the player's draw, a land of theirs entering, a
// token named in its own text (201.5), "each <Subtype> you control"
const tokOf = (H, s, name) => H.G(s).bf.filter(o => o.isToken && o.def.name === name);
row('Chocobo Racetrack: landfall makes a 2/2 Bird with "Whenever a land you control enters, this token gets +1/+0 until end of turn"', (H, a, d, e, L) => {
  H.put(a + ':Chocobo Racetrack'); H.put(a + ':Forest');
  const b = tokOf(H, a, 'Bird');
  check(L + ': one Bird', b.length === 1, H.bf(a));
  H.put(a + ':Island');
  const b2 = tokOf(H, a, 'Bird'), c1 = H.G(a).chars(b[0]);
  check(L + ': a second Bird; the first is 3/2 (its own trigger), the new one 2/2', b2.length === 2 && c1.power === 3 && c1.toughness === 2 && H.G(a).chars(b2.find(o => o !== b[0])).power === 2, b2.map(o => H.G(a).chars(o).power));
  H.put(d + ':Forest');
  check(L + ': d\'s land does not pump a\'s Bird', H.G(a).chars(b[0]).power === 3, H.G(a).chars(b[0]).power);
  noGap(H, L);
});
row('Summon: Fat Chocobo I: a 2/2 Bird with the same landfall pump', (H, a, d, e, L) => {
  H.put(a + ':Summon: Fat Chocobo');
  const b = tokOf(H, a, 'Bird');
  check(L + ': one Bird', b.length === 1, H.bf(a));
  H.put(a + ':Forest');
  check(L + ': Bird 3/2 after a land enters', b.length === 1 && H.G(a).chars(b[0]).power === 3, b.map(o => H.G(a).chars(o).power));
  noGap(H, L);
});
row('Teferi, Temporal Pilgrim -2: a 2/2 Spirit with vigilance and "Whenever you draw a card, put a +1/+1 counter on this token"', (H, a, d, e, L) => {
  const w = H.put(a + ':Teferi, Temporal Pilgrim'); w.counters = Object.assign({}, w.counters, { loyalty: 4 });
  const k = w.def.loyaltyAbilities.findIndex(r => /^\W?2: create/i.test(String(r.a.text || '').replace(/^[−-]/, '-').replace(/^-/, '')) || /create a 2\/2 blue spirit/i.test(String(r.a.text || '')));
  check(L + ': -2 activated', k >= 0 && !!H.activate(a + ':Teferi, Temporal Pilgrim', k, { loyalty: true }));
  const sp = tokOf(H, a, 'Spirit');
  check(L + ': a 2/2 Spirit with vigilance', sp.length === 1 && H.G(a).chars(sp[0]).power === 2 && H.G(a).hasKw(sp[0], 'vigilance'), H.bf(a));
  H.G(a).draw(1); H.settle();
  check(L + ': a draws: one +1/+1 counter on the Spirit', sp.length === 1 && ((sp[0].counters || {})['+1/+1'] || 0) === 1, sp[0] && sp[0].counters);
  H.G(d).draw(1); H.settle();
  check(L + ': d draws: no counter', ((sp[0].counters || {})['+1/+1'] || 0) === 1, sp[0] && sp[0].counters);
  noGap(H, L);
});
row('Garruk, Cursed Huntsman 0: two 2/2 Wolves with "When this token dies, put a loyalty counter on each Garruk you control"', (H, a, d, e, L) => {
  const w = H.put(a + ':Garruk, Cursed Huntsman'); w.counters = Object.assign({}, w.counters, { loyalty: 5 });
  const wd = H.put(d + ':Garruk, Cursed Huntsman'); wd.counters = Object.assign({}, wd.counters, { loyalty: 5 });
  const k = w.def.loyaltyAbilities.findIndex(r => /create two 2\/2/i.test(String(r.a.text || '')));
  check(L + ': 0 activated', k >= 0 && !!H.activate(a + ':Garruk, Cursed Huntsman', k, { loyalty: true }));
  const wolves = tokOf(H, a, 'Wolf');
  check(L + ': two Wolves', wolves.length === 2, H.bf(a));
  H.G(a).move(wolves[0], 'graveyard'); H.settle();
  check(L + ': a Wolf died: a\'s Garruk 6 loyalty, d\'s stays 5', (w.counters.loyalty) === 6 && wd.counters.loyalty === 5, [w.counters, wd.counters]);
  noGap(H, L);
});
row('There and Back Again III: Smaug, a legendary 6/6 flying haste Dragon with "When Smaug dies, create fourteen Treasure tokens"', (H, a, d, e, L) => {
  const tb = H.def('There and Back Again'); const ce = tb.abilities.flatMap(x => x.effects || []).find(x => x.op === 'create_token');
  const spec = (ce.rd && ce.rd.token) || ce.token, td = H.sim.cards.tokenDef(spec);
  const sm = H.G(a).createToken(td, {}); H.settle();
  check(L + ': Smaug 6/6 with flying and haste', !!sm && H.G(a).chars(sm).power === 6 && H.G(a).hasKw(sm, 'flying') && H.G(a).hasKw(sm, 'haste'), H.bf(a));
  H.G(a).move(sm, 'graveyard'); H.settle();
  check(L + ': Smaug died: fourteen Treasures for a, none for d', tokOf(H, a, 'Treasure').length === 14 && !tokOf(H, d, 'Treasure').length, H.bf(a).length);
  noGap(H, L);
});

// a token text with its symbols' braces lost is restored (cards.js tokenDef); a land token's manland ability (as Mutavault's)
row('Mutable Explorer: a tapped Mutavault token: a land with "{T}: Add {C}" and "{1}: becomes a 2/2 creature with all creature types until end of turn"', (H, a, d, e, L) => {
  H.put(a + ':Mutable Explorer');
  const mv = tokOf(H, a, 'Mutavault')[0];
  check(L + ': a tapped Mutavault land token', !!mv && mv.tapped && mv.def.types.has('land') && !H.G(a).isCreature(mv), H.bf(a));
  mv.tapped = false; H.G(a).dirty();
  const src = H.G(a).sources().find(z => z.obj === mv);
  check(L + ': it taps for {C}', !!src && JSON.stringify(src.units) === '[["C"]]' || (src && src.units.length === 1 && String(src.units[0]).includes('C')), src && src.units);
  for (let i = 0; i < 2; i++) H.put(a + ':Island');
  const k = mv.def.activated.findIndex(r => /becomes a 2\/2/i.test(String(r.a.text || '')));
  const was = H.t.active; H.t.active = H.G(a); H.G(a).you.pool.push('C');
  const info = k >= 0 ? H.G(a).activatable(mv, mv.def.activated[k]) : null;
  if (info) { H.G(a).activate(mv, mv.def.activated[k], info); H.settle(); }
  check(L + ': {1}: it is a 2/2 creature, still a land, every creature type', !!info && H.G(a).isCreature(mv) && H.G(a).chars(mv).power === 2 && H.G(a).chars(mv).toughness === 2 && mv.def.types.has('land') && F.hasSub(H.G(a), mv, 'elf') && F.hasSub(H.G(a), mv, 'goblin'), [!!info, H.G(a).isCreature(mv), H.G(a).chars(mv).power]);   // (checked on a's turn: 'until end of turn' is that turn's)
  H.t.active = was;
  noGap(H, L);
});

// "When you next cast a creature spell this turn, that creature enters with N additional +1/+1 counters on it": a delayed
// trigger set up at once (read/put_counter.js next_cast), also as a mana ability's rider (read/add_mana.js)
row('Yuna, Grand Summoner: tapping her for mana makes the next creature spell this turn enter with two additional +1/+1 counters', (H, a, d, e, L) => {
  for (let i = 0; i < 3; i++) H.put(a + ':Island');
  const y = H.put(a + ':Yuna, Grand Summoner'); H.G(a).dirty();
  check(L + ': Hill Giant cast with Yuna\'s red and three Islands', !!H.cast(a + ':Hill Giant', { noMana: true }));
  check(L + ': Yuna tapped', y.tapped, H.bf(a));
  check(L + ': Hill Giant entered with two +1/+1 counters (5/5)', H.ctr(a + ':Hill Giant') === 2 && H.pt(a + ':Hill Giant') === '5/5', [H.ctr(a + ':Hill Giant'), H.pt(a + ':Hill Giant')]);
  H.cast(a + ':Raging Goblin');
  check(L + ': the next creature spell gets none (only the next one)', H.ctr(a + ':Raging Goblin') === 0, H.ctr(a + ':Raging Goblin'));
  noGap(H, L);
});
row('Summon: Fenrir II: the next creature spell this turn enters with an additional +1/+1 counter; another player\'s spell gets none', (H, a, d, e, L) => {
  const s0 = H.put(a + ':Summon: Fenrir'); const rec = s0.def.triggers.find(r => /next cast a creature/i.test(r.a.text || ''));
  const was = H.t.active; H.t.active = H.G(a); require('../engine2/sim/effects').run(H.G(a), rec.a.effects, { src: s0 }); H.settle(); H.t.active = was;
  H.cast(d + ':Raging Goblin');
  check(L + ': d\'s creature spell gets none', H.ctr(d + ':Raging Goblin') === 0, H.ctr(d + ':Raging Goblin'));
  H.cast(a + ':Hill Giant');
  check(L + ': a\'s Hill Giant enters with one +1/+1 counter', H.ctr(a + ':Hill Giant') === 1, H.ctr(a + ':Hill Giant'));
  noGap(H, L);
});
row('Yuna, Grand Summoner: another permanent of hers with counters dies: put that many +1/+1 counters on target creature', (H, a, d, e, L) => {
  H.put(a + ':Yuna, Grand Summoner'); const gi = H.put(a + ':Hill Giant'); gi.counters = { '+1/+1': 2, 'charge': 1 }; H.G(a).dirty();
  const gob = H.put(a + ':Raging Goblin'); H.put(d + ':Ornithopter');
  H.G(a).move(gi, 'graveyard'); H.settle();
  const on = ['Yuna, Grand Summoner', 'Raging Goblin'].map(n => H.ctr(a + ':' + n));
  check(L + ': three +1/+1 counters (it had three counters) on one of a\'s creatures', on[0] + on[1] === 3 && (on[0] === 3 || on[1] === 3), on);
  check(L + ': d\'s Ornithopter got none', H.ctr(d + ':Ornithopter') === 0, H.ctr(d + ':Ornithopter'));
  H.G(a).move(gob, 'graveyard'); H.settle();
  check(L + ': a creature with no counters dies: nothing', H.ctr(a + ':Yuna, Grand Summoner') === on[0], H.ctr(a + ':Yuna, Grand Summoner'));
  noGap(H, L);
});
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Yuna dies-trigger [person]';
  try {
    H.put('me:Yuna, Grand Summoner'); const gi = H.put('me:Hill Giant'); gi.counters = { '+1/+1': 2 }; H.G('me').dirty(); H.put('op:Ornithopter');
    H.ans.targets = ['Ornithopter']; H.ans.may = true;
    H.G('me').move(gi, 'graveyard'); H.settle();
    check(L + ': my choice of target, op\'s Ornithopter, gets two +1/+1 counters', H.ctr('op:Ornithopter') === 2 && H.ctr('me:Yuna, Grand Summoner') === 0, [H.ctr('op:Ornithopter'), H.asked]);
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

// a shape's own quoted mana ability (read/change_type.js sp.mana) is not a second grant (Ultima)
const ultAttack = (H, s) => { const u = H.ref(s + ':Ultima, Origin of Oblivion').o, rec = u.def.triggers.find(r => r.a.trigger && r.a.trigger.event === 'attack');
  const was = H.t.active; H.t.active = H.G(s); require('../engine2/sim/effects').run(H.G(s), rec.a.effects, { src: u, rec, trigger: true }); H.settle(); H.t.active = was; };
const blighted = H => H.t.games.flatMap(g => g.bf.filter(o => ((o.counters || {}).blight || 0) > 0).map(o => ({ g, o })));
row('Ultima, Origin of Oblivion: a blight counter on target land: it loses its land types and abilities and has "{T}: Add {C}"', (H, a, d, e, L) => {
  H.put(a + ':Ultima, Origin of Oblivion'); H.put(a + ':Forest'); H.put(d + ':Island'); H.put(e + ':Swamp');
  ultAttack(H, a);
  const b = blighted(H);
  check(L + ': exactly one land has a blight counter', b.length === 1, H.bf(d));
  const { g, o } = b[0] || {};
  if (o) {
    check(L + ': it has no basic land type left', !['forest', 'island', 'swamp'].some(t => F.hasSub(g, o, t)) && o.def.types.has('land'), [...F.subsOf(g, o)]);
    const src = g.sources().find(z => z.obj === o);
    check(L + ': it taps for {C} only', !!src && src.units.length >= 1 && src.units.every(u => String(u) === 'C' || (Array.isArray(u) && u.join() === 'C')), src && src.units);
  }
  noGap(H, L);
});
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Ultima [person, my own Forest]';
  try {
    H.put('me:Ultima, Origin of Oblivion'); const fo = H.put('me:Forest'); H.put('op:Island');
    H.ans.targets = ['Forest']; ultAttack(H, 'me');
    check(L + ': my Forest has the blight counter', ((fo.counters || {}).blight || 0) === 1, fo.counters);
    const src = H.G('me').sources().find(z => z.obj === fo);
    check(L + ': it makes {C}{C} (its {C} plus Ultima\'s additional {C})', !!src && JSON.stringify(src.units).split('C').length - 1 === 2, src && src.units);
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

// "Whenever an Army you control deals combat damage" is the trigger's subject, not the amass keyword's; "Whenever the Ring
// tempts you" filed under counter_placed is heard as ring_tempts (read/trigger_counter_placed.js, read/trigger_state_trigger.js)
row('Sauron, the Dark Lord: an opponent casts a spell: amass Orcs 1; the Ring tempts him: he may discard his hand and draw four', (H, a, d, e, L) => {
  H.put(a + ':Sauron, the Dark Lord'); H.put(e + ':Hill Giant');
  H.cast(d + ':Raging Goblin');
  const army = H.G(a).bf.filter(o => o.isToken && F.hasSub(H.G(a), o, 'army'));
  check(L + ': d cast a spell: an Orc Army with one +1/+1 counter', army.length === 1 && F.hasSub(H.G(a), army[0], 'orc') && ((army[0].counters || {})['+1/+1'] || 0) === 1, H.bf(a));
  H.cast(a + ':Ornithopter');
  check(L + ': a\'s own spell: no amass', H.G(a).bf.filter(o => o.isToken).length === 1 && ((army[0].counters || {})['+1/+1'] || 0) === 1, army[0] && army[0].counters);
  for (const n of ['Lightning Bolt', 'Sol Ring']) { const o = H.find(a + ':' + n); if (o && o.zone !== 'hand') H.G(a).move(o, 'hand'); }
  const handN = H.G(a).you.hand.length, libN = H.G(a).you.library.length;
  const was = H.t.active; H.t.active = H.G(a); require('../engine2/sim/effects').ringTempts(H.G(a)); H.settle(); H.t.active = was;
  check(L + ': the Ring tempted a: hand discarded, four drawn', H.G(a).you.hand.length === 4 && H.G(a).you.library.length === libN - 4 && H.z(a, 'graveyard').includes('Lightning Bolt'), [handN, H.G(a).you.hand.length, H.z(a, 'graveyard')]);
  noGap(H, L);
});
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const L = 'Sauron [person declines]';
  try {
    H.put('me:Sauron, the Dark Lord'); H.G('me').move(H.find('me:Lightning Bolt'), 'hand');
    const hand0 = H.z('me', 'hand').slice(); H.ans.may = false; H.ans.yesno = false;
    require('../engine2/sim/effects').ringTempts(H.G('me')); H.settle();
    check(L + ': the person was asked and declined: hand kept', H.asked.some(q => /discard your hand/i.test(q)) && JSON.stringify(H.z('me', 'hand')) === JSON.stringify(hand0), [H.asked, H.z('me', 'hand')]);
    noGap(H, L);
  } catch (err) { check(L + ': ran', false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

console.log(`\nsim-part-t181: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
