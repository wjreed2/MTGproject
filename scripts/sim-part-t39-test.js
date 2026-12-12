#!/usr/bin/env node
'use strict';
// Part test T39 (12 Dec: a whole Commander deck playable, Sephiroth): rows played on the three-seat table of
// scripts/sim-seat-harness.js (person's seat `me`, or every seat an AI with ai: true). Real cards; card rows + IR in
// scripts/fixtures/parts/t39-cards.json. Each block names the part and the reader that reads it.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t39-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const obj = (H, s) => H.ref(s).o;
// "target opponent" on the person's seat: the live seat asks (live/human.js targetOpp); here the answer is scripted
const aimOpp = (H, seat, at) => { const g = H.G(seat); g.targetOpp = () => g.opps.find(p => p.game === H.G(at)); };
const lifeOf = (H, s) => H.G(s).you.life;

// ── Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel (the commander) ────────────────────────────────────────────
console.log('Sephiroth: "If this is the fourth time this ability has resolved this turn, transform"; Super Nova: read/replacement.js as_transform (Game#transform)');
row('Sephiroth: four other creatures die: four drains on the chosen opponent, then it transforms and you get the emblem (WHO: op2 only)', () => {
  const H = mk({ me: ['Sephiroth, Fabled SOLDIER', 'Memnite x4'], op: [], op2: [] }, { cards });
  const S = H.put('me:Sephiroth, Fabled SOLDIER'); aimOpp(H, 'me', 'op2'); H.ans.may = false;
  const ms = [1, 2, 3, 4].map(() => H.put('me:Memnite'));
  const me0 = lifeOf(H, 'me'), op0 = lifeOf(H, 'op'), op20 = lifeOf(H, 'op2');
  ms.slice(0, 3).forEach(m => { H.G('me').move(m, 'graveyard'); H.settle(); });
  check('Sephiroth: after three deaths it has not transformed', !S.frontDef && S.def.name !== 'Sephiroth, One-Winged Angel', S.def.name);
  H.G('me').move(ms[3], 'graveyard'); H.settle();
  check('Sephiroth: the fourth resolution transforms it into One-Winged Angel', S.def.name === 'Sephiroth, One-Winged Angel', S.def.name);
  check('Sephiroth: Super Nova: you got the emblem as it transformed', (H.G('me').emblems || []).some(e => /whenever a creature dies, target opponent loses 1 life/i.test(e.text || '')), (H.G('me').emblems || []).map(e => e.text));
  check('Sephiroth: op2 (the target) lost 4, you gained 4', lifeOf(H, 'op2') === op20 - 4 && lifeOf(H, 'me') === me0 + 4, H.life());
  check('Sephiroth: the other opponent lost nothing', lifeOf(H, 'op') === op0, H.life());
  check('Sephiroth: no gaps (the back face\'s replacement is read)', H.skips().length === 0, H.skips());
});
row('Sephiroth, One-Winged Angel: attacks: sacrifice two creatures, draw two; the emblem drains for each', () => {
  const H = mk({ me: ['Sephiroth, Fabled SOLDIER', 'Memnite x4', 'Ornithopter x2'], op: [], op2: [] }, { cards });
  const S = H.put('me:Sephiroth, Fabled SOLDIER'); aimOpp(H, 'me', 'op'); H.ans.may = false;
  for (let i = 0; i < 4; i++) { const m = H.put('me:Memnite'); H.G('me').move(m, 'graveyard'); H.settle(); }
  H.put('me:Ornithopter'); H.put('me:Ornithopter');
  H.ans.sacrifice = ['Ornithopter'];
  const hand0 = H.G('me').you.hand.length, op0 = lifeOf(H, 'op'), op20 = lifeOf(H, 'op2');
  H.turn('me', { attack: [['me:Sephiroth, One-Winged Angel', 'op2']] });
  check('One-Winged Angel: both Ornithopters sacrificed', H.z('me', 'graveyard').filter(n => n === 'Ornithopter').length === 2, H.z('me', 'graveyard'));
  check('One-Winged Angel: drew that many (2) plus the turn\'s draw', H.G('me').you.hand.length === hand0 + 3, [hand0, H.z('me', 'hand')]);
  check('One-Winged Angel: the emblem drained the chosen opponent once per death (2)', lifeOf(H, 'op') === op0 - 2, H.life());
  check('One-Winged Angel: 5 combat damage (flying) to the attacked player', lifeOf(H, 'op2') === op20 - 5, H.life());
  check('One-Winged Angel: it is still the back face', S.def.name === 'Sephiroth, One-Winged Angel' && S.zone === 'battlefield', [S.def.name, S.zone]);
  check('One-Winged Angel: no gaps', H.skips().length === 0, H.skips());
});
row('Sephiroth: the emblem stays after Sephiroth is gone: any creature dying drains (114.4)', () => {
  const H = mk({ me: ['Sephiroth, Fabled SOLDIER', 'Memnite x4'], op: ['Hill Giant'], op2: [] }, { cards });
  const S = H.put('me:Sephiroth, Fabled SOLDIER'); aimOpp(H, 'me', 'op2'); H.ans.may = false;
  for (let i = 0; i < 4; i++) { const m = H.put('me:Memnite'); H.G('me').move(m, 'graveyard'); H.settle(); }
  H.G('me').move(S, 'graveyard'); H.settle();
  const me0 = lifeOf(H, 'me'), op20 = lifeOf(H, 'op2');
  const hg = H.put('op:Hill Giant'); H.G('op').move(hg, 'graveyard'); H.settle();
  check('Sephiroth emblem: an opponent\'s creature died: op2 lost 1, you gained 1', lifeOf(H, 'op2') === op20 - 1 && lifeOf(H, 'me') === me0 + 1, H.life());
});

// ── Emeritus of Woe // Demonic Tutor: a prepare card ───────────────────────────────────────────────────────────────────
console.log('Emeritus of Woe: "This creature enters prepared" (data: a transform_flip holding the reminder): read/transform_flip.js by keyword');
row('Emeritus of Woe: enters prepared; casting its Demonic Tutor copy searches a card into your hand and unprepares it', () => {
  const H = mk({ me: ['Emeritus of Woe // Demonic Tutor', 'Hill Giant'], op: [], op2: [] }, { cards });
  const E = H.put('me:Emeritus of Woe');
  check('Emeritus of Woe: enters prepared', E.prepared === true, E.prepared);
  const g = H.G('me'); H.t.active = g; g.phase = 'main1'; g.you.pool.push('B', 'B');
  H.ans.search = ['Hill Giant'];
  const r = g.castPrepared(E); H.settle();
  check('Demonic Tutor (prepared): cast', !!r, r);
  check('Demonic Tutor (prepared): Hill Giant searched into your hand', H.z('me', 'hand').includes('Hill Giant'), H.z('me', 'hand'));
  check('Demonic Tutor (prepared): Emeritus is no longer prepared and stays on the battlefield', !E.prepared && E.zone === 'battlefield', [E.prepared, E.zone]);
  check('Demonic Tutor (prepared): the copy left nothing in the graveyard or exile', !H.z('me', 'graveyard').length && !H.z('me', 'exile').length, [H.z('me', 'graveyard'), H.z('me', 'exile')]);
  check('Emeritus of Woe: no gaps', H.skips().length === 0, H.skips());
});
row('Emeritus of Woe: end step, two creatures died this turn: it becomes prepared; one died: it does not', () => {
  const H = mk({ me: ['Emeritus of Woe // Demonic Tutor', 'Memnite x3'], op: [], op2: [] }, { cards });
  const E = H.put('me:Emeritus of Woe'); E.prepared = false; const g = H.G('me');
  H.turn('me', { main1: () => { const a = H.put('me:Memnite'), b = H.put('me:Memnite'); g.move(a, 'graveyard'); g.move(b, 'graveyard'); H.settle(); } });
  check('Emeritus of Woe: two died: prepared at the end step', E.prepared === true, E.prepared);
  E.prepared = false;
  H.turn('me', { main1: () => { const a = H.put('me:Memnite'); g.move(a, 'graveyard'); H.settle(); } });
  check('Emeritus of Woe: one died: not prepared', E.prepared === false, E.prepared);
  check('Emeritus of Woe: no gaps', H.skips().length === 0, H.skips());
});

// ── Skycoach Waypoint: "Target creature becomes prepared" ──────────────────────────────────────────────────────────────
console.log('Skycoach Waypoint: target creature becomes prepared: read/grant_keyword.js prepared rd.target (effects.js), read/keyword.js SPECIAL.prepared');
row('Skycoach Waypoint: the person targets an opponent\'s prepare creature: that one becomes prepared, yours does not (WHO)', () => {
  const H = mk({ me: ['Skycoach Waypoint', 'Emeritus of Woe // Demonic Tutor'], op: ['Emeritus of Woe // Demonic Tutor'], op2: [] }, { cards });
  H.put('me:Skycoach Waypoint'); const E = H.put('me:Emeritus of Woe'), OE = H.put('op:Emeritus of Woe'); E.prepared = false; OE.prepared = false;
  const r = H.activate('me:Skycoach Waypoint', 0, { aim: 'op:Emeritus of Woe', pool: ['C', 'C', 'C'] });
  check('Skycoach Waypoint: activated', r === true, r);
  check('Skycoach Waypoint: the opponent\'s Emeritus is prepared', OE.prepared === true, OE.prepared);
  check('Skycoach Waypoint: your Emeritus is not', E.prepared === false, E.prepared);
  check('Skycoach Waypoint: the person was asked for the target', H.asked.some(q => /Skycoach Waypoint/.test(q)), H.asked);
  check('Skycoach Waypoint: no gaps', H.skips().length === 0, H.skips());
});
row('Skycoach Waypoint: a creature with no prepare spell cannot become prepared (722.3a): nothing happens', () => {
  const H = mk({ me: ['Skycoach Waypoint', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put('me:Skycoach Waypoint'); const hg = H.put('me:Hill Giant');
  H.activate('me:Skycoach Waypoint', 0, { aim: 'me:Hill Giant', pool: ['C', 'C', 'C'] });
  check('Skycoach Waypoint: Hill Giant is not prepared', !hg.prepared, hg.prepared);
  check('Skycoach Waypoint: no gaps', H.skips().length === 0, H.skips());
});
row('Skycoach Waypoint (AI): prepares its own unprepared prepare creature, not a vanilla one', () => {
  const H = mk({ me: ['Skycoach Waypoint', 'Emeritus of Woe // Demonic Tutor', 'Hill Giant'], op: [], op2: [] }, { cards, ai: true });
  H.put('me:Skycoach Waypoint'); H.put('me:Hill Giant'); const E = H.put('me:Emeritus of Woe'); E.prepared = false;
  H.activate('me:Skycoach Waypoint', 0, { pool: ['C', 'C', 'C'] });
  check('Skycoach Waypoint (AI): Emeritus is prepared', E.prepared === true, H.log(/prepared/, 4));
});

// ── Arnyn, Deathbloom Botanist: "with power or toughness 1 or less" ────────────────────────────────────────────────────
console.log('Arnyn: "a creature you control with power or toughness 1 or less dies": read/trigger_etb.js powOrTough (read/trigger_leave.js lkiFits)');
row('Arnyn: a 0/1, a 2/1 (toughness) of yours dying drain the chosen opponent; a 3/3 or an opponent\'s 1/1 does not (WHO)', () => {
  const H = mk({ me: ['Arnyn, Deathbloom Botanist', 'Memnite', 'Jackal Pup', 'Hill Giant'], op: ['Raging Goblin'], op2: [] }, { cards });
  H.put('me:Arnyn, Deathbloom Botanist'); aimOpp(H, 'me', 'op2');
  const die = n => { const o = H.put(n); const l = [lifeOf(H, 'me'), lifeOf(H, 'op'), lifeOf(H, 'op2')]; H.G(n.split(':')[0]).move(o, 'graveyard'); H.settle(); return [lifeOf(H, 'me') - l[0], lifeOf(H, 'op') - l[1], lifeOf(H, 'op2') - l[2]]; };
  const a = die('me:Memnite'); check('Arnyn: Memnite (0/1): op2 -2, you +2, op untouched', a.join() === '2,0,-2', a);
  const b = die('me:Jackal Pup'); check('Arnyn: Jackal Pup (2/1, by toughness): op2 -2, you +2', b.join() === '2,0,-2', b);
  const c = die('me:Hill Giant'); check('Arnyn: Hill Giant (3/3): nothing', c.join() === '0,0,0', c);
  const d = die('op:Raging Goblin'); check('Arnyn: an opponent\'s Raging Goblin (1/1): nothing (only yours)', d.join() === '0,0,0', d);
  check('Arnyn: no gaps', H.skips().length === 0, H.skips());
});

// ── Nine-Lives Familiar: revival counters ──────────────────────────────────────────────────────────────────────────────
console.log('Nine-Lives Familiar: "enters with … if you cast it" read/put_counter.js ifCast; "with one fewer revival counter" read/reanimate.js fewer, effects.js withCountersOf');
row('Nine-Lives Familiar: cast: 8 revival counters; it dies: back at the next end step with 7', () => {
  const H = mk({ me: ['Nine-Lives Familiar'], op: [], op2: [] }, { cards });
  H.cast('me:Nine-Lives Familiar'); const N = obj(H, 'me:Nine-Lives Familiar');
  check('Nine-Lives Familiar: cast: enters with eight revival counters', N && (N.counters || {}).revival === 8, N && N.counters);
  let mid = null;
  H.turn('me', { main1: () => { H.G('me').move(N, 'graveyard'); H.settle(); mid = N.zone; } });
  check('Nine-Lives Familiar: died: in the graveyard until the end step', mid === 'graveyard', mid);
  const N2 = obj(H, 'me:Nine-Lives Familiar');
  check('Nine-Lives Familiar: returned at the end step with one fewer (7)', !!N2 && (N2.counters || {}).revival === 7, N2 && N2.counters);
  check('Nine-Lives Familiar: no gaps', H.skips().length === 0, H.skips());
});
row('Nine-Lives Familiar: put onto the battlefield without being cast: no counters; it dies and stays dead', () => {
  const H = mk({ me: ['Nine-Lives Familiar'], op: [], op2: [] }, { cards });
  const M = H.put('me:Nine-Lives Familiar');
  check('Nine-Lives Familiar: not cast: no revival counters', !((M.counters || {}).revival), M.counters);
  H.turn('me', { main1: () => { H.G('me').move(M, 'graveyard'); H.settle(); } });
  check('Nine-Lives Familiar: no counter: stays in the graveyard', M.zone === 'graveyard' && !H.bf('me').includes('Nine-Lives Familiar'), H.bf('me'));
  check('Nine-Lives Familiar: no gaps', H.skips().length === 0, H.skips());
});
row('Nine-Lives Familiar: dies with one counter: returns with none; dies again: stays', () => {
  const H = mk({ me: ['Nine-Lives Familiar'], op: [], op2: [] }, { cards });
  const Q = H.put('me:Nine-Lives Familiar'); Q.counters = { revival: 1 };
  H.turn('me', { main1: () => { H.G('me').move(Q, 'graveyard'); H.settle(); } });
  const Q2 = obj(H, 'me:Nine-Lives Familiar');
  check('Nine-Lives Familiar: back with no revival counter', !!Q2 && !((Q2.counters || {}).revival), Q2 && Q2.counters);
  H.turn('me', { main1: () => { H.G('me').move(Q2, 'graveyard'); H.settle(); } });
  check('Nine-Lives Familiar: died with none: stays dead', !obj(H, 'me:Nine-Lives Familiar'), H.bf('me'));
  check('Nine-Lives Familiar: no gaps', H.skips().length === 0, H.skips());
});
row('Myojin of Night\'s Reach: "enters with a divinity counter on it if you cast it from your hand": cast: one; put: none', () => {
  const H = mk({ me: ["Myojin of Night's Reach"], op: [], op2: [] }, { cards });
  H.cast("me:Myojin of Night's Reach"); const M = obj(H, "me:Myojin of Night's Reach");
  check("Myojin of Night's Reach: cast from hand: a divinity counter", M && (M.counters || {}).divinity === 1, M && M.counters);
  const H2 = mk({ me: ["Myojin of Night's Reach"], op: [], op2: [] }, { cards });
  const M2 = H2.put("me:Myojin of Night's Reach");
  check("Myojin of Night's Reach: put onto the battlefield: no counter", !((M2.counters || {}).divinity), M2.counters);
});

// ── Rottenmouth Viper: optional sacrifice with a cut per sacrifice; a repeat over blight counters ──────────────────────
console.log('Rottenmouth Viper: read/cost.js sac_any + cost_reduction sacWay (Game#castable sacAnyPicks, Game#cast); read/repeat_for_each.js eachUnless');
row('Rottenmouth Viper: the person sacrifices three nonland permanents: {5}{B} costs {2}{B}; each opponent loses 4 unless they pay (WHO: each opponent decides for themselves)', () => {
  const H = mk({ me: ['Rottenmouth Viper', 'Memnite x2', 'Sol Ring', 'Forest'], op: ['Hill Giant', 'Divination'], op2: [] }, { cards });
  H.put('me:Memnite'); H.put('me:Memnite'); H.put('me:Sol Ring'); H.put('me:Forest');
  H.ans.sacrifice = ['Memnite', 'Sol Ring'];
  H.put('op:Hill Giant'); H.put('op:Divination', 'hand'); H.G('op').you.life = 3;
  const op20 = lifeOf(H, 'op2'), me0 = lifeOf(H, 'me');
  const V = H.cast('me:Rottenmouth Viper', { pool: ['B', 'C', 'C'] });
  check('Rottenmouth Viper: cast with three mana after three sacrificed ({5}{B} minus 3)', !!V && !!obj(H, 'me:Rottenmouth Viper'), H.bf('me'));
  check('Rottenmouth Viper: the two Memnites and Sol Ring were sacrificed; the land was not offered', ['Memnite', 'Memnite', 'Sol Ring'].every(n => H.z('me', 'graveyard').includes(n)) && H.bf('me').includes('Forest') && !H.asked.some(q => /Forest/.test(q)), [H.z('me', 'graveyard'), H.asked]);
  check('Rottenmouth Viper: one blight counter', H.ctr('me:Rottenmouth Viper', 'blight') === 1, H.ctr('me:Rottenmouth Viper', 'blight'));
  check('Rottenmouth Viper: op (at 3 life) discarded instead of losing 4', lifeOf(H, 'op') === 3 && H.z('op', 'graveyard').includes('Divination'), [H.life(), H.z('op', 'graveyard')]);
  check('Rottenmouth Viper: op2 lost 4; you lost nothing', lifeOf(H, 'op2') === op20 - 4 && lifeOf(H, 'me') === me0, H.life());
  check('Rottenmouth Viper: no gaps', H.skips().length === 0, H.skips());
});
row('Rottenmouth Viper: with no sacrifice it costs its full {5}{B}', () => {
  const H = mk({ me: ['Rottenmouth Viper'], op: [], op2: [] }, { cards });
  H.ans.sacrifice = [];
  const g = H.G('me'), V = H.put('me:Rottenmouth Viper', 'hand');
  g.you.pool.push('B', 'C', 'C', 'C', 'C');
  check('Rottenmouth Viper: five mana is not enough', !g.castable(V, 'hand'), g.you.pool);
  g.you.pool.push('C'); const info = g.castable(V, 'hand');
  check('Rottenmouth Viper: six mana is', !!info && info.cost.generic === 5, info && info.cost);
  g.you.pool.length = 0;
});
row('Rottenmouth Viper attacks with one blight counter: two counters, so each opponent twice', () => {
  const H = mk({ me: ['Rottenmouth Viper'], op: [], op2: [] }, { cards, ai: true });
  const V = H.put('me:Rottenmouth Viper'); V.counters = { blight: 1 };
  const op0 = lifeOf(H, 'op'), op20 = lifeOf(H, 'op2');
  H.turn('me', { attack: [['me:Rottenmouth Viper', 'op2']] });
  check('Rottenmouth Viper: two blight counters after the attack trigger', H.ctr('me:Rottenmouth Viper', 'blight') === 2, H.ctr('me:Rottenmouth Viper', 'blight'));
  check('Rottenmouth Viper: op (nothing to sacrifice or discard) lost 4 twice', lifeOf(H, 'op') === op0 - 8, [H.life(), H.z('op', 'hand'), H.bf('op')]);
  check('Rottenmouth Viper: op2 lost 4 twice and 6 combat damage', lifeOf(H, 'op2') === op20 - 14, H.life());
  check('Rottenmouth Viper: no gaps', H.skips().length === 0, H.skips());
});
row('Torgaar, Famine Incarnate: two creatures sacrificed: {2} less each ({6}{B}{B} -> {2}{B}{B}); its enters trigger halves a player\'s life', () => {
  const H = mk({ me: ['Torgaar, Famine Incarnate', 'Memnite x2', 'Hill Giant'], op: [], op2: [] }, { cards });
  H.put('me:Memnite'); H.put('me:Memnite'); H.put('me:Hill Giant');
  H.ans.sacrifice = ['Memnite'];
  const T = H.cast('me:Torgaar, Famine Incarnate', { pool: ['B', 'B', 'C', 'C'] });
  check('Torgaar: cast for four mana with two Memnites sacrificed', !!T && !!obj(H, 'me:Torgaar, Famine Incarnate') && H.z('me', 'graveyard').filter(n => n === 'Memnite').length === 2, [H.bf('me'), H.z('me', 'graveyard')]);
  check('Torgaar: Hill Giant was kept', H.bf('me').includes('Hill Giant'), H.bf('me'));
});

// ── Beseech the Mirror: bargain, a free cast with a fixed cap, the card to hand if not cast ────────────────────────────
console.log('Beseech the Mirror: read/play_from_zone.js cast_now mvCap fixed; read/bounce.js exiled (effects.js search_library ctx.exiled)');
const beseech = (target, bargain, cast) => {
  const H = mk({ me: ['Beseech the Mirror', 'Sol Ring', 'Hill Giant', 'Wurmcoil Engine'], op: [], op2: [] }, { cards });
  H.put('me:Sol Ring'); H.ans.search = [target]; H.ans.may_cast = cast;
  const P = H.G('me').pilot, wo = P.wantsOptional; P.wantsOptional = (g, o, k, ...r) => (k === 'bargain' ? bargain : wo ? wo.call(P, g, o, k, ...r) : false);
  H.cast('me:Beseech the Mirror');
  return H;
};
row('Beseech the Mirror: bargained, a mana value 4 card: the person casts it free', () => {
  const H = beseech('Hill Giant', true, true);
  check('Beseech: bargained by sacrificing Sol Ring', H.z('me', 'graveyard').includes('Sol Ring'), H.z('me', 'graveyard'));
  check('Beseech: Hill Giant cast without paying: on the battlefield', H.bf('me').includes('Hill Giant') && !H.z('me', 'hand').includes('Hill Giant'), [H.bf('me'), H.z('me', 'hand')]);
  check('Beseech: the person was asked to cast it', H.asked.some(q => /^may_cast: Cast Hill Giant/.test(q)), H.asked);
  check('Beseech: no gaps', H.skips().length === 0, H.skips());
});
row('Beseech the Mirror: bargained, the person declines: the card goes to hand', () => {
  const H = beseech('Hill Giant', true, false);
  check('Beseech (declined): Hill Giant in hand, not in exile', H.z('me', 'hand').includes('Hill Giant') && !H.z('me', 'exile').length, [H.z('me', 'hand'), H.z('me', 'exile')]);
});
row('Beseech the Mirror: not bargained: no cast offered, the card goes to hand', () => {
  const H = beseech('Hill Giant', false, true);
  check('Beseech (not bargained): Sol Ring kept', H.bf('me').includes('Sol Ring'), H.bf('me'));
  check('Beseech (not bargained): Hill Giant in hand', H.z('me', 'hand').includes('Hill Giant') && !H.z('me', 'exile').length, [H.z('me', 'hand'), H.z('me', 'exile')]);
  check('Beseech (not bargained): never asked to cast', !H.asked.some(q => /^may_cast/.test(q)), H.asked);
});
row('Beseech the Mirror: bargained, mana value 6 (Wurmcoil Engine): over the cap, not castable; to hand', () => {
  const H = beseech('Wurmcoil Engine', true, true);
  check('Beseech (mv 6): Wurmcoil Engine in hand, not on the battlefield', H.z('me', 'hand').includes('Wurmcoil Engine') && !H.bf('me').includes('Wurmcoil Engine'), [H.z('me', 'hand'), H.bf('me')]);
  check('Beseech (mv 6): no gaps', H.skips().length === 0, H.skips());
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
