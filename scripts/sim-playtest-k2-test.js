#!/usr/bin/env node
'use strict';
// engine2/sim K2: cast-time extra costs and modes — buyback (702.27), replicate (702.56), entwine (702.42), fuse (702.102),
// awaken (702.113). Real rows and CardIRs from scripts/fixtures/playtest-cards.json; each block runs the card through the
// kernel at a table and asserts every sentence of its Oracle text, including the edge rules.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.cards.find(x => x.name === name); if (!c) throw new Error('not in playtest-cards.json: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (put, g, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name)); return out; };
const logHas = (g, re) => (g.log || []).some(l => re.test(l.text || String(l)));
const ai = sim.makePilot({ interaction: 'fire' });

// ── Buyback ───────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Buyback — Capsize: paid, it returns to hand as it resolves; not paid, or countered, it goes to the graveyard');
{
  const { g, put } = pod([['Capsize'], ['Hill Giant']]);
  const me = g[0]; lands(put, me, 'Island', 6);
  const hg = put(g[1], 'Hill Giant');
  const cap = put(me, 'Capsize', 'hand');
  const info = me.castable(cap, 'hand');
  check('six Islands: the AI pays buyback ({1}{U}{U} + {3} = 6 mana)', info && info.buyback && info.cost.generic + info.cost.pips.length === 6, info && [info.buyback, info.cost]);
  me.cast(cap, info); me.flush();
  check('"Return target permanent to its owner\'s hand": the Hill Giant is in its owner\'s hand', hg.zone === 'hand' && g[1].you.hand.includes(hg), hg.zone);
  check('buyback paid: Capsize is back in its owner\'s hand, not the graveyard', cap.zone === 'hand' && me.you.hand.includes(cap), cap.zone);
  check('the table says what was paid', logHas(me, /cast Capsize with buyback \(\{3\}\)/), (me.log || []).slice(-6).map(l => l.text));
  check('…nothing is skipped', !skipsOf(me, 'Capsize').length, skipsOf(me, 'Capsize'));
}
{
  const { g, put } = pod([['Capsize'], ['Hill Giant']]);
  const me = g[0]; lands(put, me, 'Island', 5);
  const hg = put(g[1], 'Hill Giant');
  const cap = put(me, 'Capsize', 'hand');
  const info = me.castable(cap, 'hand');
  check('five Islands: no buyback (it is optional and the mana is short)', info && !info.buyback && info.cost.generic + info.cost.pips.length === 3, info && info.cost);
  me.cast(cap, info); me.flush();
  check('…the Giant is bounced and Capsize goes to the graveyard', hg.zone === 'hand' && cap.zone === 'graveyard', [hg.zone, cap.zone]);
}
{
  const { t, g, put } = pod([['Capsize'], ['Hill Giant', 'Counterspell']]);
  const me = g[0], op = g[1]; lands(put, me, 'Island', 6); lands(put, op, 'Island', 2);
  const hg = put(op, 'Hill Giant'); const cs = put(op, 'Counterspell', 'hand');
  const cap = put(me, 'Capsize', 'hand');
  const info = me.castable(cap, 'hand');
  t.running = true; me.cast(cap, info);
  const item = t.stack.find(x => x.obj === cap);
  t.counter(item, op); t.running = false; t.run(); me.flush();
  check('buyback paid but Capsize is countered: it goes to the graveyard (702.27a: only as it resolves)', cap.zone === 'graveyard' && hg.zone === 'battlefield', [cap.zone, hg.zone]);
}
{
  const { t, g, put } = pod([['Capsize'], ['Hill Giant']]);
  const me = g[0]; lands(put, me, 'Island', 6);
  const hg = put(g[1], 'Hill Giant');
  const cap = put(me, 'Capsize', 'hand');
  const info = me.castable(cap, 'hand');
  t.running = true; me.cast(cap, info);
  g[1].move(hg, 'graveyard'); t.running = false; t.run(); me.flush();
  check('buyback paid, its only target gone: it fizzles and goes to the graveyard', cap.zone === 'graveyard', cap.zone);
}
console.log('Buyback — costs that are not mana: Walk the Aeons (sacrifice three Islands), Slaughter (pay 4 life), Forbid (discard two cards)');
{
  const { t, g, put } = pod([['Walk the Aeons'], []]);
  const me = g[0]; const isl = lands(put, me, 'Island', 10);
  const wa = put(me, 'Walk the Aeons', 'hand');
  const info = me.castable(wa, 'hand');
  check('Walk the Aeons is castable without the buyback (the sacrifice is optional, not required)', !!info, info);
  check('ten Islands: the AI pays buyback (seven lands stay)', info && info.buyback, info && info.buyback);
  const extra0 = me.you.extraTurns || 0;
  me.cast(wa, info); me.flush();
  check('…three Islands are sacrificed as the cost', isl.filter(o => o.zone === 'graveyard').length === 3, isl.map(o => o.zone));
  check('"Target player takes an extra turn after this one" (itself)', me.you.extraTurns === extra0 + 1, me.you.extraTurns);
  check('…and the card returns to hand', wa.zone === 'hand', wa.zone);
  check('…nothing is skipped', !skipsOf(me, 'Walk the Aeons').length, skipsOf(me, 'Walk the Aeons'));
}
{
  const { g, put } = pod([['Walk the Aeons'], []]);
  const me = g[0]; lands(put, me, 'Island', 6);
  const wa = put(me, 'Walk the Aeons', 'hand');
  const info = me.castable(wa, 'hand');
  check('six Islands: castable, no buyback (would leave three lands)', info && !info.buyback, info && info.buyback);
}
{
  const { g, put } = pod([['Slaughter'], ['Hill Giant']]);
  const me = g[0]; lands(put, me, 'Swamp', 4);
  const hg = put(g[1], 'Hill Giant'); const sl = put(me, 'Slaughter', 'hand');
  const info = me.castable(sl, 'hand');
  check('Slaughter at 40 life: buyback (pay 4 life) taken', info && info.buyback && info.cost.generic + info.cost.pips.length === 4, info && [info.buyback, info.cost]);
  me.cast(sl, info); me.flush();
  check('"Destroy target nonblack creature": the Giant dies; 4 life paid; Slaughter back in hand', hg.zone === 'graveyard' && me.you.life === 36 && sl.zone === 'hand', [hg.zone, me.you.life, sl.zone]);
  me.you.life = 4;
  const i2 = me.castable(sl, 'hand');
  check('at 4 life the AI does not pay 4 life for buyback', i2 === null || !i2.buyback, i2 && i2.buyback);
  check('…but the rules allow paying it (119.4: life total at least the payment)', me.optPartsOk(sl.def.opt.buyback, sl), null);
}
{
  const { t, g, put } = pod([['Forbid', 'Hill Giant', 'Llanowar Elves', 'Sol Ring', 'Lightning Bolt'], ['Grizzly Bears', 'Hill Giant']]);
  const me = g[0], op = g[1]; lands(put, me, 'Island', 3);
  const fb = put(me, 'Forbid', 'hand'); const hand = ['Hill Giant', 'Llanowar Elves', 'Sol Ring', 'Lightning Bolt'].map(n => put(me, n, 'hand'));
  lands(put, op, 'Mountain', 4);
  const giant = put(op, 'Hill Giant', 'hand');
  t.running = true; op.cast(giant, op.castable(giant, 'hand'));
  const item = t.stack.find(x => x.obj === giant);
  const info = me.castable(fb, 'hand');
  check('Forbid with four other cards: buyback (discard two) taken', info && info.buyback, info && info.buyback);
  me.cast(fb, info, { aim: item }); t.running = false; t.run(); me.flush();
  check('"Counter target spell": the Hill Giant is countered', giant.zone === 'graveyard', giant.zone);
  check('…two cards discarded, Forbid returns to hand', hand.filter(o => o.zone === 'graveyard').length === 2 && fb.zone === 'hand', [hand.map(o => o.zone), fb.zone]);
}
console.log('Buyback — Blast from the Past: cast with flashback and buyback, it is exiled (702.34a beats buyback)');
{
  const { g, put } = pod([['Blast from the Past'], ['Hill Giant']]);
  const me = g[0]; lands(put, me, 'Mountain', 9);
  const bl = put(me, 'Blast from the Past', 'graveyard');
  const info = me.castable(bl, 'flashback');
  check('from the graveyard with flashback: buyback is offered and paid ({3}{R} + {4}{R})', info && info.buyback, info && info.buyback);
  me.cast(bl, info); me.flush();
  check('…it resolves and is exiled, not returned', bl.zone === 'exile', bl.zone);
}

// ── Replicate ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Replicate — Pyromatics: two copies by a trigger on the stack, each with its own target; the copies are not cast');
{
  const { t, g, put } = pod([['Pyromatics', 'Young Pyromancer'], ['Llanowar Elves', 'Grizzly Bears']], { pilot: { chooseEnemyTargets: (g, c, n, why, legal) => (legal ? legal() : c).slice(0, n) } });
  const me = g[0], op = g[1]; lands(put, me, 'Mountain', 6);
  const yp = put(me, 'Young Pyromancer');
  const elves = put(op, 'Llanowar Elves');
  const py = put(me, 'Pyromatics', 'hand');
  const info = me.castable(py, 'hand');
  check('six Mountains: replicate paid twice ({1}{R} ×3 = 6 mana)', info && info.replicate === 2 && info.cost.generic + info.cost.pips.length === 6, info && [info.replicate, info.cost]);
  const tok0 = me.bf.filter(o => o.isToken).length, life0 = g.map(x => x.you.life);
  t.running = true; me.cast(py, info); t.collect();
  const top = t.stack[t.stack.length - 1];
  check('a replicate trigger is on the stack above the spell', top && top.kind === 'ability' && top.src === py && t.stack.some(x => x.obj === py), t.stack.map(x => [x.kind, x.label]));
  t.running = false; t.run(); me.flush();
  check('three spells resolved: three 1 damage hits in all', logHas(me, /copy Pyromatics ×2 \(replicate\)/), (me.log || []).slice(-15).map(l => l.text));
  check('"deals 1 damage to any target", three times: 3 damage dealt in all (the AI\'s targets)', (40 - op.you.life) + (elves.zone === 'graveyard' ? 1 : 0) === 3, [op.you.life, elves.zone]);
  check('Young Pyromancer saw ONE cast (the copies are not cast): one Elemental', me.bf.filter(o => o.isToken).length === tok0 + 1, me.bf.filter(o => o.isToken).length - tok0);
  check('…Pyromatics goes to the graveyard; the copies cease to exist', py.zone === 'graveyard', py.zone);
  check('…nothing is skipped', !skipsOf(me, 'Pyromatics').length, skipsOf(me, 'Pyromatics'));
}
{
  const { t, g, put } = pod([['Train of Thought'], []]);
  const me = g[0]; lands(put, me, 'Island', 6);
  const tt = put(me, 'Train of Thought', 'hand');
  const info = me.castable(tt, 'hand');
  const h0 = me.you.hand.length;
  me.cast(tt, info); me.flush();
  check('Train of Thought, replicated ' + (info && info.replicate) + '×: draws 1 + that many', info && info.replicate === 2 && me.you.hand.length === h0 - 1 + 3, [info && info.replicate, me.you.hand.length - h0]);
}
{
  const { t, g, put } = pod([['Train of Thought'], ['Counterspell']]);
  const me = g[0], op = g[1]; lands(put, me, 'Island', 4);
  const tt = put(me, 'Train of Thought', 'hand');
  const info = me.castable(tt, 'hand');
  const h0 = me.you.hand.length;
  t.running = true; me.cast(tt, info); me.flush();
  // the original is countered while the replicate trigger is still on the stack: the copies are still made (last known information)
  const item = t.stack.find(x => x.obj === tt);
  t.counter(item, op); t.running = false; t.run(); me.flush();
  check('original countered before the replicate trigger resolves: its copy still resolves (one card drawn)', info && info.replicate === 1 && me.you.hand.length === h0 - 1 + 1 && tt.zone === 'graveyard', [info && info.replicate, me.you.hand.length - h0, tt.zone]);
}
{
  const { t, g, put } = pod([['Reiterating Bolt'], ['Hill Giant', 'Llanowar Elves']]);
  const me = g[0], op = g[1]; lands(put, me, 'Mountain', 2);
  const hg = put(op, 'Hill Giant'), el = put(op, 'Llanowar Elves');
  (me.you.pcounters = me.you.pcounters || {}).energy = 7;
  const rb = put(me, 'Reiterating Bolt', 'hand');
  const info = me.castable(rb, 'hand');
  check('Reiterating Bolt with 7 energy: replicate (pay {E}{E}{E}) twice', info && info.replicate === 2, info && info.replicate);
  me.cast(rb, info); me.flush();
  check('…6 energy paid; "3 damage to target creature or planeswalker" three times: both opposing creatures die', me.you.pcounters.energy === 1 && hg.zone === 'graveyard' && el.zone === 'graveyard', [me.you.pcounters.energy, hg.zone, el.zone]);
}
console.log('Replicate — Hatchery Sliver: copies of a creature spell become tokens; a Sliver spell gets replicate from it');
{
  const { t, g, put } = pod([['Hatchery Sliver x2'], []]);
  const me = g[0]; lands(put, me, 'Forest', 6);
  const hs = me.you.library.filter(o => o.def.name === 'Hatchery Sliver');
  me.move(hs[0], 'hand'); me.move(hs[1], 'hand');
  const info = me.castable(hs[0], 'hand');
  check('Hatchery Sliver ({1}{G}, replicate {1}{G}): paid twice with six Forests', info && info.replicate === 2, info && info.replicate);
  me.cast(hs[0], info); me.flush();
  const slivers = me.bf.filter(o => o.def.name === 'Hatchery Sliver');
  check('…three Hatchery Slivers: the card and two token copies', slivers.length === 3 && slivers.filter(o => o.isToken).length === 2, slivers.map(o => o.isToken));
  check('"Each Sliver spell you cast has replicate … equal to its mana cost": the second card offers replicate', me.replicateSpec(hs[1]) && me.replicateSpec(hs[1]).mana.generic === 1, me.replicateSpec(hs[1]));
  check('…nothing is skipped', !skipsOf(me, 'Hatchery Sliver').length, skipsOf(me, 'Hatchery Sliver'));
}

// ── Entwine ───────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Entwine — Barbed Lightning: both modes, both targets chosen as it is cast');
{
  const { t, g, put } = pod([['Barbed Lightning'], ['Hill Giant']]);
  const me = g[0], op = g[1]; lands(put, me, 'Mountain', 5);
  const hg = put(op, 'Hill Giant'); const bl = put(me, 'Barbed Lightning', 'hand');
  const info = me.castable(bl, 'hand');
  check('five Mountains: entwine paid ({2}{R} + {2})', info && info.entwine && info.cost.generic + info.cost.pips.length === 5, info && [info.entwine, info.cost]);
  t.running = true; me.cast(bl, info);
  const item = t.stack.find(x => x.obj === bl), picked = item && item.ctx.picked ? [...item.ctx.picked.values()].flat() : [];
  check('…on the stack with both modes chosen and the creature target picked', item && item.ctx.modePicks && [...item.ctx.modePicks.values()][0].length === 2 && picked.includes(hg), item && [[...(item.ctx.modePicks || new Map()).values()], picked.map(x => x.def ? x.def.name : x)]);
  t.running = false; t.run(); me.flush();
  check('"3 damage to target creature": the Giant dies; "3 damage to target player or planeswalker": the opponent is at 37', hg.zone === 'graveyard' && op.you.life === 37, [hg.zone, op.you.life]);
  check('the table says it was entwined', logHas(me, /cast Barbed Lightning entwined \(\{2\}: all modes\)/), (me.log || []).slice(-6).map(l => l.text));
  check('…nothing is skipped', !skipsOf(me, 'Barbed Lightning').length, skipsOf(me, 'Barbed Lightning'));
}
{
  const { g, put } = pod([['Barbed Lightning'], []]);
  const me = g[0]; lands(put, me, 'Mountain', 4);
  const bl = put(me, 'Barbed Lightning', 'hand');
  const info = me.castable(bl, 'hand');
  check('four Mountains: no entwine (one mode)', info && !info.entwine, info && info.entwine);
}
console.log('Entwine — Rain of Rust: a mode with no legal target cannot be chosen, so no entwine (601.2c)');
{
  const { g, put } = pod([['Rain of Rust', 'Sol Ring'], ['Sol Ring']]);
  const me = g[0], op = g[1]; lands(put, me, 'Mountain', 9);
  const rr = put(me, 'Rain of Rust', 'hand');
  check('no artifact anywhere: entwine is not possible', !me.entwineTargetsOk(rr) && !me.castable(rr, 'hand').entwine, me.entwineTargetsOk(rr));
  const sr = put(op, 'Sol Ring'), land = put(op, 'Mountain');
  const info = me.castable(rr, 'hand');
  check('an opposing Sol Ring and Mountain: entwined', info && info.entwine, info && info.entwine);
  me.cast(rr, info); me.flush();
  check('"Destroy target artifact" and "Destroy target land": both destroyed', sr.zone === 'graveyard' && (land.zone === 'graveyard' || op.you.graveyard.some(o => o.def.name === 'Mountain')), [sr.zone, land.zone]);
}
console.log('Entwine — Tooth and Nail: search for two creatures, then put two from hand onto the battlefield');
{
  const { g, put } = pod([['Tooth and Nail', 'Hill Giant', 'Llanowar Elves'], []]);
  const me = g[0]; lands(put, me, 'Forest', 9);
  const tn = put(me, 'Tooth and Nail', 'hand');
  const info = me.castable(tn, 'hand');
  check('nine Forests: entwined ({5}{G}{G} + {2})', info && info.entwine, info && info.entwine);
  me.cast(tn, info); me.flush();
  const onBf = ['Hill Giant', 'Llanowar Elves'].filter(n => me.bf.some(o => o.def.name === n));
  check('both creatures searched to hand and then put onto the battlefield', onBf.length === 2, onBf);
}
console.log('Entwine — Solar Tide: entwine by sacrificing two lands; both sweeps');
{
  // (the AI's own estimate calls both sweeps bad, so it would not entwine: the payment is what is tested here)
  const { g, put } = pod([['Solar Tide'], ['Hill Giant', 'Llanowar Elves']], { pilot: { wantsOptional: () => 1 } });
  const me = g[0], op = g[1]; const pl = lands(put, me, 'Plains', 10);
  const hg = put(op, 'Hill Giant'), el = put(op, 'Llanowar Elves');
  const st = put(me, 'Solar Tide', 'hand');
  const info = me.castable(st, 'hand');
  check('ten Plains: entwine (sacrifice two lands) can be paid', info && info.entwine, info && info.entwine);
  me.cast(st, info); me.flush();
  check('two Plains sacrificed; power 2 or less (Elves) and power 3 or greater (Giant) both destroyed', pl.filter(o => o.zone === 'graveyard').length === 2 && hg.zone === 'graveyard' && el.zone === 'graveyard', [pl.filter(o => o.zone === 'graveyard').length, hg.zone, el.zone]);
}
console.log("Entwine — Kaya's Guile: \"choose two\", entwined: all four modes");
{
  const { g, put } = pod([["Kaya's Guile"], ['Hill Giant', 'Llanowar Elves']]);
  const me = g[0], op = g[1]; lands(put, me, 'Plains', 3); lands(put, me, 'Swamp', 3);
  const hg = put(op, 'Hill Giant'); put(op, 'Llanowar Elves', 'graveyard');
  const kg = put(me, "Kaya's Guile", 'hand');
  const info = me.castable(kg, 'hand');
  const life0 = me.you.life;
  me.cast(kg, info); me.flush();
  check('entwined, in printed order: the opponent sacrifices (the Giant), then their graveyard is exiled (the Giant with it), a Spirit is made, 4 life gained', info.entwine && hg.zone === 'exile' && !op.you.graveyard.some(o => o.def.name === 'Llanowar Elves') && me.bf.some(o => o.isToken && /spirit/i.test(o.def.name)) && me.you.life === life0 + 4,
    [info.entwine, hg.zone, op.you.graveyard.map(o => o.def.name), me.you.life - life0]);
}

// ── Fuse ──────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Fuse — Wear // Tear: both halves from hand; one spell with both costs, colours and mana values');
{
  const { t, g, put } = pod([['Wear // Tear'], ['Sol Ring', "Artist's Talent"]]);
  const me = g[0], op = g[1]; put(me, 'Mountain'); put(me, 'Mountain'); put(me, 'Plains');
  const sr = put(op, 'Sol Ring'), at = put(op, "Artist's Talent");
  const wt = put(me, 'Wear // Tear', 'hand');
  const info = me.castable(wt, 'fuse');
  check('fused cost {1}{R} + {W} = 3 mana', info && info.mode === 'fuse' && info.cost.generic + info.cost.pips.length === 3, info && info.cost);
  t.running = true; me.cast(wt, info);
  check('on the stack the fused spell has mana value 3 and is red and white (702.102c)', wt.zone === 'stack' && wt.def.mv === 3 && wt.def.colors.includes('R') && wt.def.colors.includes('W'), [wt.def.mv, wt.def.colors]);
  t.running = false; t.run(); me.flush();
  check('"Destroy target artifact" and "Destroy target enchantment": both gone', sr.zone === 'graveyard' && at.zone === 'graveyard', [sr.zone, at.zone]);
  check('…the card is in the graveyard as itself (not fused)', wt.zone === 'graveyard' && !wt.def.fused, [wt.zone, wt.def.name]);
  check('…the table says it was fused', logHas(me, /cast Wear \/\/ Tear fused \(both halves\)/), (me.log || []).slice(-6).map(l => l.text));
  check('…nothing is skipped', !skipsOf(me, 'Wear // Tear').length, skipsOf(me, 'Wear // Tear'));
  put(me, 'Mountain'); put(me, 'Mountain'); put(me, 'Plains');
  check('from the graveyard it cannot be fused (702.102a: from hand)', me.castable(wt, 'fuse') === null, null);
}
{
  const { t, g, put } = pod([['Wear // Tear'], ['Sol Ring', "Artist's Talent"]]);
  const me = g[0], op = g[1]; put(me, 'Mountain'); put(me, 'Mountain'); put(me, 'Plains');
  const sr = put(op, 'Sol Ring'), at = put(op, "Artist's Talent");
  const wt = put(me, 'Wear // Tear', 'hand');
  t.running = true; me.cast(wt, me.castable(wt, 'fuse'));
  op.move(sr, 'hand'); t.running = false; t.run(); me.flush();
  check('one target gone before it resolves: the other half still resolves (608.2b)', at.zone === 'graveyard', at.zone);
}
console.log('Fuse — Far // Away: bounce a creature, then its controller sacrifices a creature (left half first)');
{
  const { g, put } = pod([['Far // Away'], ['Hill Giant', 'Llanowar Elves']]);
  const me = g[0], op = g[1]; lands(put, me, 'Island', 2); lands(put, me, 'Swamp', 3);
  const hg = put(op, 'Hill Giant'), el = put(op, 'Llanowar Elves');
  const fa = put(me, 'Far // Away', 'hand');
  const info = me.castable(fa, 'fuse');
  me.cast(fa, info); me.flush();
  check('fused for 5: one creature returned to hand, the other sacrificed', info && [hg, el].some(o => o.zone === 'hand') && [hg, el].some(o => o.zone === 'graveyard'), [hg.zone, el.zone]);
}
console.log('Fuse — Toil // Trouble: target player draws two and loses 2, then Trouble counts that player\'s hand');
{
  const { g, put } = pod([['Toil // Trouble'], []], { pilot: { chooseTargetPlayer: (gg, ctx, e) => ({ opp: gg.livingOpps()[0] }) } });
  const me = g[0], op = g[1]; lands(put, me, 'Swamp', 3); lands(put, me, 'Mountain', 3);
  for (let i = 0; i < 3; i++) op.draw(1);
  const tt = put(me, 'Toil // Trouble', 'hand');
  const info = me.castable(tt, 'fuse');
  const life0 = op.you.life;
  me.cast(tt, info); me.flush();
  check('opponent drew 2 (hand 5), lost 2, then took 5 from Trouble', info && op.you.hand.length === 5 && op.you.life === life0 - 7, [op.you.hand.length, life0 - op.you.life]);
}

// ── Awaken ────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Awaken — Ruinous Path: destroy, and a land of yours becomes a 4/4 Elemental creature with haste, still a land');
{
  const { t, g, put } = pod([['Ruinous Path'], ['Hill Giant']]);
  const me = g[0], op = g[1]; const sw = lands(put, me, 'Swamp', 7);
  const hg = put(op, 'Hill Giant'); const rp = put(me, 'Ruinous Path', 'hand');
  check('without a land to target it cannot be awakened (none here would be wrong: seven Swamps → yes)', !!me.castable(rp, 'awaken'), null);
  const info = me.castable(rp, 'awaken');
  check('awaken cost {5}{B}{B}', info && info.mode === 'awaken' && info.cost.generic === 5 && info.cost.pips.length === 2, info && info.cost);
  t.running = true; me.cast(rp, info);
  const item = t.stack.find(x => x.obj === rp), picks = item ? [...item.ctx.picked.values()].flat() : [];
  check('both targets chosen as it is cast: the Giant and a Swamp of yours', picks.includes(hg) && picks.some(o => sw.includes(o)), picks.map(o => o.def && o.def.name));
  t.running = false; t.run(); me.flush();
  const land = picks.find(o => sw.includes(o));
  const ch = land && me.chars(land);
  check('"Destroy target creature or planeswalker": the Giant is destroyed', hg.zone === 'graveyard', hg.zone);
  check('the Swamp: four +1/+1 counters, a 4/4 creature with haste', land && (land.counters || {})['+1/+1'] === 4 && me.isCreature(land) && ch.power === 4 && ch.toughness === 4 && ch.keywords.has('haste'), land && [land.counters, ch]);
  if (land) land.tapped = false;
  check('…an Elemental, and still a land (taps for mana)', land && me.isLandObj(land) && require('../engine2/sim/filter').hasSub(me, land, 'elemental') && me.sources().some(s => s.obj === land), land && [me.isLandObj(land)]);
  check('…the table says it was cast for its awaken cost', logHas(me, /cast Ruinous Path for its awaken cost/), (me.log || []).slice(-6).map(l => l.text));
  check('…nothing is skipped', !skipsOf(me, 'Ruinous Path').length, skipsOf(me, 'Ruinous Path'));
  me.damageCreature(land, 4, hg); me.sba(); t.settle();
  check('an awakened land dealt lethal damage dies like a creature', land.zone === 'graveyard', land.zone);
}
{
  const { g, put } = pod([['Ruinous Path'], ['Hill Giant']]);
  const me = g[0], op = g[1]; lands(put, me, 'Swamp', 3);
  const hg = put(op, 'Hill Giant'); const rp = put(me, 'Ruinous Path', 'hand');
  const info = me.castable(rp, 'hand');
  me.cast(rp, info); me.flush();
  check('cast normally: no land is touched (the land target exists only for the awaken cost)', hg.zone === 'graveyard' && !me.bf.some(o => o.counters && o.counters['+1/+1']), hg.zone);
}
console.log('Awaken — Coastal Discovery: its only target is the land, so with the land gone it does nothing at all (608.2b)');
{
  const { t, g, put } = pod([['Coastal Discovery'], []]);
  const me = g[0]; lands(put, me, 'Island', 6);
  const cd = put(me, 'Coastal Discovery', 'hand');
  const info = me.castable(cd, 'awaken');
  const h0 = me.you.hand.length;
  t.running = true; me.cast(cd, info);
  const item = t.stack.find(x => x.obj === cd), land = [...item.ctx.picked.values()].flat()[0];
  me.move(land, 'graveyard'); t.running = false; t.run(); me.flush();
  check('the awakened land target left: the spell fizzles, no cards drawn', me.you.hand.length === h0 - 1 && cd.zone === 'graveyard', [me.you.hand.length - h0, cd.zone]);
  const cd2 = cd; me.move(cd2, 'hand');
  const h1 = me.you.hand.length;
  for (const o of me.bf) o.tapped = false;
  me.cast(cd2, me.castable(cd2, 'hand')); me.flush();
  check('cast normally: "Draw two cards"', me.you.hand.length === h1 - 1 + 2, me.you.hand.length - h1);
}
console.log('Awaken — Planar Outburst: "Destroy all nonland creatures" spares the awakened land');
{
  const { g, put } = pod([['Planar Outburst'], ['Hill Giant']]);
  const me = g[0], op = g[1]; lands(put, me, 'Plains', 8);
  const hg = put(op, 'Hill Giant'); const po = put(me, 'Planar Outburst', 'hand');
  me.cast(po, me.castable(po, 'awaken')); me.flush();
  const aw = me.bf.find(o => o.counters && o.counters['+1/+1'] === 4);
  check('the Giant is destroyed; the awakened Plains is a 4/4 creature land', hg.zone === 'graveyard' && aw && me.isCreature(aw), [hg.zone, !!aw]);
  const po2 = po; me.move(po2, 'hand'); for (const o of me.bf) o.tapped = false;
  me.cast(po2, me.castable(po2, 'hand')); me.flush();
  check('a second Planar Outburst: the awakened land (a land creature) survives', aw && aw.zone === 'battlefield', aw && aw.zone);
}

// ── Other sentences of these cards, seen wrong when every mode / both halves / the buyback were run (fixed here) ──
console.log('Buyback cards, every sentence: Corpse Dance, Wurmcalling, Evincar\'s Justice');
{
  const { t, g, put } = pod([['Corpse Dance', 'Llanowar Elves', 'Hill Giant'], []]);
  const me = g[0]; lands(put, me, 'Swamp', 5);
  const el = put(me, 'Llanowar Elves', 'graveyard'), hg = put(me, 'Hill Giant', 'graveyard');
  const cd = put(me, 'Corpse Dance', 'hand');
  me.cast(cd, me.castable(cd, 'hand')); me.flush();
  check('Corpse Dance: "the top creature card of your graveyard" (the last one put there, Hill Giant) returns; buyback paid', hg.zone === 'battlefield' && el.zone === 'graveyard' && cd.zone === 'hand', [hg.zone, el.zone, cd.zone]);
  check('…"That creature gains haste until end of turn"', me.hasKw(hg, 'haste'), [...me.chars(hg).keywords]);
  me.runAt(me.endStep); t.run(); me.flush();
  check('…"Exile it at the beginning of the next end step"', hg.zone === 'exile', hg.zone);
}
{
  const { g, put } = pod([['Wurmcalling'], []]);
  const me = g[0]; lands(put, me, 'Forest', 8);
  const wc = put(me, 'Wurmcalling', 'hand');
  const info = me.castable(wc, 'hand');
  me.cast(wc, info); me.flush();
  const wurms = me.bf.filter(o => o.isToken && /wurm/i.test(o.def.name));
  check('Wurmcalling (X=' + info.x + ', buyback ' + info.buyback + '): ONE X/X Wurm, not X tokens', wurms.length === 1 && me.chars(wurms[0]).power === info.x && info.x >= 1, wurms.map(o => me.chars(o).power));
}
{
  const { g, put } = pod([["Evincar's Justice", 'Llanowar Elves'], ['Hill Giant']]);
  const me = g[0], op = g[1]; lands(put, me, 'Swamp', 4);
  const el = put(me, 'Llanowar Elves'), hg = put(op, 'Hill Giant');
  const ej = put(me, "Evincar's Justice", 'hand');
  me.cast(ej, me.castable(ej, 'hand')); me.flush();
  check('Evincar\'s Justice: 2 damage to each creature (Elves die, the Giant has 2) and each player', el.zone === 'graveyard' && hg.damage === 2 && me.you.life === 38 && op.you.life === 38, [el.zone, hg.damage, me.you.life, op.you.life]);
}
console.log('Entwine cards, every mode: Rude Awakening, Dream\'s Grip, Promise of Power, Mirage Mockery');
{
  const { g, put } = pod([['Rude Awakening'], []], { pilot: { wantsOptional: () => 1 } });
  const me = g[0]; const fs = lands(put, me, 'Forest', 8);
  const ra = put(me, 'Rude Awakening', 'hand');
  me.cast(ra, me.castable(ra, 'hand')); me.flush();
  check('Rude Awakening entwined: every land untapped, and every land a 2/2 creature', fs.every(o => !o.tapped && me.isCreature(o) && me.chars(o).power === 2), fs.map(o => [o.tapped, me.isCreature(o)]));
}
{
  const { g, put } = pod([["Dream's Grip"], ['Hill Giant']]);
  const me = g[0], op = g[1]; lands(put, me, 'Island', 2);
  const hg = put(op, 'Hill Giant'); const dg = put(me, "Dream's Grip", 'hand');
  me.cast(dg, me.castable(dg, 'hand')); me.flush();
  check('Dream\'s Grip entwined: "Tap target permanent" taps the Giant; "Untap target permanent" untaps a land of ours', hg.tapped && me.bf.some(o => o.def.isLand && !o.tapped), [hg.tapped]);
}
{
  const { g, put } = pod([['Promise of Power'], []]);
  const me = g[0]; lands(put, me, 'Swamp', 9);
  const pp = put(me, 'Promise of Power', 'hand');
  const info = me.castable(pp, 'hand');
  me.cast(pp, info); me.flush();
  const dm = me.bf.find(o => o.isToken && /demon/i.test(o.def.name));
  check('Promise of Power entwined: draw five, lose 5, then an X/X Demon with flying, X = cards in hand (5)', info.entwine && me.you.life === 35 && dm && me.chars(dm).power === me.you.hand.length && me.hasKw(dm, 'flying'), [info.entwine, me.you.life, dm && me.chars(dm).power, me.you.hand.length]);
}
{
  const { g, put } = pod([['Mirage Mockery', 'Llanowar Elves'], []]);
  const me = g[0]; lands(put, me, 'Island', 6);
  const el = put(me, 'Llanowar Elves'); const mm = put(me, 'Mirage Mockery', 'hand');
  const info = me.castable(mm, 'hand');
  check('Mirage Mockery: no artifact creature, so no entwine (a mode with no target)', info && !info.entwine && !me.entwineTargetsOk(mm), info && info.entwine);
  me.cast(mm, info); me.flush();
  check('…and the mode chosen is the one with a target: a token copy of the Elves', me.bf.filter(o => o.isToken && o.def.name === 'Llanowar Elves').length === 1, me.bf.map(o => o.def.name));
}
console.log('Awaken: Part the Waterveil exiles itself; Twisted Reflection stays blocked');
{
  const { g, put } = pod([['Part the Waterveil', 'Twisted Reflection'], []]);
  const me = g[0]; lands(put, me, 'Island', 9);
  const pw = put(me, 'Part the Waterveil', 'hand');
  me.cast(pw, me.castable(pw, 'awaken')); me.flush();
  check('"Take an extra turn after this one. Exile Part the Waterveil." (awakened 6): extra turn, exiled, a 6/6 land', me.you.extraTurns === 1 && pw.zone === 'exile' && me.bf.some(o => o.counters && o.counters['+1/+1'] === 6 && me.isCreature(o)), [me.you.extraTurns, pw.zone]);
  const tr = put(me, 'Twisted Reflection', 'hand'); me.audit(tr);
  check('Twisted Reflection: entwine works, but switching power and toughness is not: blocked with that reason', skipsOf(me, 'Twisted Reflection').some(r => /switching/.test(r)), skipsOf(me, 'Twisted Reflection'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
