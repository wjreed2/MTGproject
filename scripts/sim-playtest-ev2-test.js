#!/usr/bin/env node
'use strict';
// engine2/sim: blocks as trigger events (task EV2, engine2/sim/block-events.js): "whenever ~ blocks [a creature]", "becomes
// blocked [by a creature]", "blocks or becomes blocked by", per creature and per blocker as CR 509.3 says; flanking (702.25),
// bushido (702.45), rampage (702.23). Every card named here is in block-events.js VERIFIED: each sentence of its Oracle
// text is played below. Real rows and CardIRs from scripts/fixtures (playtest-cards-ev2.json first).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-ev2.json'), require('./fixtures/playtest-cards-ev1.json'), require('./fixtures/playtest-cards-f1.json'), require('./fixtures/playtest-cards-c.json'), require('./fixtures/playtest-cards.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
/** A table of seats, each with its own named cards; turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const castFrom = (g, put, name, opts) => { const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info, opts); g.flush(); } return { o, info }; };
const plus = o => (o.counters && o.counters['+1/+1']) || 0;
const aimFirst = { chooseEnemyTargets: (g, c, n, why, legal) => (legal ? legal() : c).slice(0, n) };
/** One combat for `ag`: `pairs` = [[attacker, defending game]]; blocks from each pilot's `_blocks` (none by default). */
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

const aimAt = (g, want) => { g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; const w = l.filter(x => x === want || (x && x.game === want)); return (w.length ? w : l).slice(0, n); }; g.pilot.chooseOwnTargets = (gg, c, n) => { const w = (c || []).filter(x => x === want); return (w.length ? w : c).slice(0, n || 1); };
  g.pilot.chooseAnyTarget = (gg) => (want && want.you ? (want === gg ? { self: true } : { opp: gg.opps.find(p => p.game === want) }) : { obj: want }); };
const resolves = (o, rec) => Object.entries(o.used || {}).filter(([k]) => k.startsWith('r' + rec.idx + ':')).reduce((n, [, v]) => n + v, 0);
const trig = (o, ev) => o.def.triggers.find(r => r.a.trigger && r.a.trigger.event === ev);
const handN = g => g.you.hand.length;

/** Blocks for the defending seat: `map` = [[attacker, [blockers]]]. */
const blocksBy = (dg, pairs) => { dg.pilot._blocks = () => new Map(pairs); };
const pt = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
const en = g => (g.you.pcounters || {}).energy || 0;
const SK = (g, n) => skipsOf(g, n).filter(r => !/not yet verified/.test(r));

console.log('509.3a/b: "blocks" once a combat, "blocks a creature" once for each attacker it blocks');
{
  // Wall of Frost: "Defender. Whenever this creature blocks a creature, that creature doesn't untap during its controller's next untap step."
  const { t, g, put } = pod([['Wall of Frost'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const wall = put(me, 'Wall of Frost'), hg = put(op, 'Hill Giant');
  blocksBy(me, [[hg, [wall]]]);
  attackWith(t, op, [[hg, me]]);
  check('Wall of Frost blocks Hill Giant: Hill Giant will not untap in its controller\'s next untap step', hg.frozen === true && !wall.frozen, { f: hg.frozen, sk: SK(me, 'Wall of Frost') });
  check('Wall of Frost: defender (it cannot attack)', me.hasKw(wall, 'defender'));
}
{
  // Jareth: "Whenever Jareth blocks, it gets +7/+7 until end of turn." (once, however many it blocks: it blocks one)
  const { t, g, put } = pod([['Jareth, Leonine Titan'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const j = put(me, 'Jareth, Leonine Titan'), hg = put(op, 'Hill Giant');
  blocksBy(me, [[hg, [j]]]);
  attackWith(t, op, [[hg, me]]);
  check('Jareth blocks: +7/+7 until end of turn (4/7 → 11/14), Hill Giant dies', pt(me, j) === '11/14' && hg.zone !== 'battlefield', { pt: pt(me, j), z: hg.zone, sk: SK(me, 'Jareth, Leonine Titan') });
}

const recOf = (o, text) => { const r = o.def.activated.find(x => String(x.a.text || '').includes(text)); if (!r) throw new Error('no ability: ' + text); return r; };
const act = (me, o, text) => { const rec = recOf(o, text); const info = me.activatable(o, rec); if (!info) return false; me.activate(o, rec, info); me.flush(); return true; };
{
  // Jareth: "{W}: Jareth gains protection from the color of your choice until end of turn."
  const { t, g, put } = pod([['Jareth, Leonine Titan'], []]);
  const me = g[0];
  const j = put(me, 'Jareth, Leonine Titan'); lands(me, put, 'Plains', 1);
  const ok = act(me, j, 'protection');
  const kws = [...me.chars(j).keywords.keys()];
  check('Jareth: {W} gives it protection from a colour until end of turn', ok && kws.some(k => /^protection/.test(k)), { ok, kws, sk: SK(me, 'Jareth, Leonine Titan') });
}

console.log('509.3c/d: "becomes blocked" once a combat, "becomes blocked by a creature" once for each blocker');
{
  // Ichorclaw Myr: "Infect. Whenever this creature becomes blocked, it gets +2/+2 until end of turn."
  const { t, g, put } = pod([['Ichorclaw Myr'], ['Raging Goblin', 'Memnite']]);
  const me = g[0], op = g[1];
  const myr = put(me, 'Ichorclaw Myr'), rg = put(op, 'Raging Goblin'), mm = put(op, 'Memnite');
  blocksBy(op, [[myr, [rg, mm]]]);
  const mods = []; const am = me.addMod.bind(me); me.addMod = (o, m) => { if (o === myr) mods.push(m); return am(o, m); };
  attackWith(t, me, [[myr, op]]);
  check('Ichorclaw Myr blocked by two creatures: one trigger, +2/+2 once', mods.filter(m => m.p === 2 && m.t === 2).length === 1 && pt(me, myr) === '3/3', { mods, pt: pt(me, myr) });
  check('Ichorclaw Myr (infect): its damage to the blockers is -1/-1 counters (both die), it survives', rg.zone !== 'battlefield' && mm.zone !== 'battlefield' && myr.zone === 'battlefield', { rg: rg.zone, mm: mm.zone, myr: myr.zone });
}
{
  // Engulfing Slagwurm: "Whenever this creature blocks or becomes blocked by a creature, destroy that creature. You gain life
  // equal to that creature's toughness." (one trigger per creature, each with its own "that creature")
  const { t, g, put } = pod([['Engulfing Slagwurm'], ['Hill Giant', 'Raging Goblin']]);
  const me = g[0], op = g[1];
  const w = put(me, 'Engulfing Slagwurm'), hg = put(op, 'Hill Giant'), rg = put(op, 'Raging Goblin');
  blocksBy(op, [[w, [hg, rg]]]);
  const l0 = me.you.life;
  attackWith(t, me, [[w, op]]);
  check('Engulfing Slagwurm becomes blocked by Hill Giant and Raging Goblin: both destroyed, 3 + 1 life', hg.zone === 'graveyard' && rg.zone === 'graveyard' && me.you.life === l0 + 4, { hg: hg.zone, rg: rg.zone, life: me.you.life - l0, sk: SK(me, 'Engulfing Slagwurm') });
}
{
  const { t, g, put } = pod([['Engulfing Slagwurm'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const w = put(me, 'Engulfing Slagwurm'), hg = put(op, 'Hill Giant');
  blocksBy(me, [[hg, [w]]]);
  const l0 = me.you.life;
  attackWith(t, op, [[hg, me]]);
  check('Engulfing Slagwurm blocks Hill Giant: it is destroyed, its controller gains 3', hg.zone === 'graveyard' && me.you.life === l0 + 3, { hg: hg.zone, life: me.you.life - l0 });
}
{
  // Infiltration Lens: "Whenever equipped creature becomes blocked by a creature, you may draw two cards. Equip {1}"
  const { t, g, put } = pod([['Infiltration Lens', 'Hill Giant', 'Island x8'], ['Raging Goblin', 'Memnite']]);
  const me = g[0], op = g[1];
  const lens = put(me, 'Infiltration Lens'), hg = put(me, 'Hill Giant'); lands(me, put, 'Island', 1);
  const eq = act(me, lens, 'Equip');
  check('Infiltration Lens: Equip {1} attaches it', eq && lens.attachedTo === hg, { eq, at: lens.attachedTo && lens.attachedTo.def.name });
  const rg = put(op, 'Raging Goblin'), mm = put(op, 'Memnite');
  blocksBy(op, [[hg, [rg, mm]]]);
  const h0 = handN(me);
  attackWith(t, me, [[hg, op]]);
  check('Infiltration Lens: equipped creature blocked by two creatures: two triggers, 4 cards drawn', handN(me) === h0 + 4, { d: handN(me) - h0, sk: SK(me, 'Infiltration Lens') });
}
{
  const { t, g, put } = pod([['Infiltration Lens', 'Hill Giant', 'Raging Goblin'], ['Memnite']]);
  const me = g[0], op = g[1];
  const lens = put(me, 'Infiltration Lens'), hg = put(me, 'Hill Giant'), rg = put(me, 'Raging Goblin');
  lens.attachedTo = hg; me.dirty();
  const mm = put(op, 'Memnite');
  blocksBy(op, [[rg, [mm]]]);
  me.pilot.chooseMay = () => true;
  const h0 = handN(me);
  attackWith(t, me, [[hg, op], [rg, op]]);
  check('Infiltration Lens: only the equipped creature counts (another attacker blocked: no draw)', handN(me) === h0, { d: handN(me) - h0 });
}

console.log('deck cards');
{
  // Grazilaxx: "Whenever a creature you control becomes blocked, you may return it to its owner's hand. Whenever one or more
  // creatures you control deal combat damage to a player, draw a card."
  const { t, g, put } = pod([['Grazilaxx, Illithid Scholar', 'Hill Giant', 'Raging Goblin', 'Gray Ogre'], ['Memnite']]);
  const me = g[0], op = g[1];
  const gz = put(me, 'Grazilaxx, Illithid Scholar'), hg = put(me, 'Hill Giant'), rg = put(me, 'Raging Goblin'), go = put(me, 'Gray Ogre');
  const mm = put(op, 'Memnite');
  blocksBy(op, [[hg, [mm]]]);
  const asked = []; me.pilot.chooseMay = (h, ctx) => { asked.push(ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj.def.name); return true; };
  const h0 = handN(me), l0 = op.you.life;
  attackWith(t, me, [[hg, op], [rg, op], [go, op]]);
  check('Grazilaxx: the blocked Hill Giant may return to its owner\'s hand (asked, returned); Memnite survives', hg.zone === 'hand' && mm.zone === 'battlefield', { hg: hg.zone, asked, sk: SK(me, 'Grazilaxx, Illithid Scholar') });
  check('Grazilaxx: two unblocked creatures deal combat damage to the player: one card drawn', op.you.life === l0 - 3 && handN(me) === h0 + 1 + 1, { life: l0 - op.you.life, d: handN(me) - h0 });
}
{
  const { t, g, put } = pod([['Grazilaxx, Illithid Scholar', 'Hill Giant'], ['Memnite']]);
  const me = g[0], op = g[1];
  put(me, 'Grazilaxx, Illithid Scholar'); const hg = put(me, 'Hill Giant'); const mm = put(op, 'Memnite');
  blocksBy(op, [[hg, [mm]]]);
  me.pilot.chooseMay = () => false;
  attackWith(t, me, [[hg, op]]);
  check('Grazilaxx: declined, the blocked creature stays and fights (Memnite dies)', hg.zone === 'battlefield' && mm.zone === 'graveyard', { hg: hg.zone, mm: mm.zone });
}
{
  // Goblin Cadets: "Whenever this creature blocks or becomes blocked, target opponent gains control of it. (This removes this
  // creature from combat.)"
  const { t, g, put } = pod([['Goblin Cadets'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const gc = put(me, 'Goblin Cadets'), hg = put(op, 'Hill Giant');
  blocksBy(me, [[hg, [gc]]]);
  const l0 = me.you.life;
  attackWith(t, op, [[hg, me]]);
  const theirs = op.bf.find(o => o.def.name === 'Goblin Cadets');
  check('Goblin Cadets blocks: the attacking player (the only opponent) gains control of it; it deals and takes no combat damage', !!theirs && !me.bf.includes(gc) && (theirs.damage || 0) === 0 && hg.zone === 'battlefield' && (hg.damage || 0) === 0 && me.you.life === l0, { theirs: !!theirs, hgd: hg.damage, life: l0 - me.you.life, sk: SK(me, 'Goblin Cadets') });
}
{
  const { t, g, put } = pod([['Goblin Cadets'], ['Memnite']]);
  const me = g[0], op = g[1];
  const gc = put(me, 'Goblin Cadets'), mm = put(op, 'Memnite');
  blocksBy(op, [[gc, [mm]]]);
  const l0 = op.you.life;
  attackWith(t, me, [[gc, op]]);
  const theirs = op.bf.find(o => o.def.name === 'Goblin Cadets');
  check('Goblin Cadets becomes blocked: the defending player gains control of it; removed from combat (Memnite undamaged, no damage to the player)', !!theirs && (mm.damage || 0) === 0 && op.you.life === l0, { theirs: !!theirs, mm: mm.damage, life: l0 - op.you.life });
}
{
  // Gorgon Recluse: "Whenever this creature blocks or becomes blocked by a nonblack creature, destroy that creature at end of
  // combat. Madness {B}{B}"
  const { t, g, put } = pod([['Gorgon Recluse'], ['Hill Giant', 'Zombie Goliath']]);
  const me = g[0], op = g[1];
  const gr = put(me, 'Gorgon Recluse'), hg = put(op, 'Hill Giant');
  blocksBy(me, [[hg, [gr]]]);
  let atBlockers = null; const fl = op.flush.bind(op);
  attackWith(t, op, [[hg, me]]);
  check('Gorgon Recluse blocks nonblack Hill Giant: it is destroyed at end of combat', hg.zone === 'graveyard', { hg: hg.zone, sk: SK(me, 'Gorgon Recluse') });
}
{
  const { t, g, put } = pod([['Gorgon Recluse'], ['Zombie Goliath']]);
  const me = g[0], op = g[1];
  const gr = put(me, 'Gorgon Recluse'), zg = put(op, 'Zombie Goliath');
  blocksBy(op, [[gr, [zg]]]);
  attackWith(t, me, [[gr, op]]);
  check('Gorgon Recluse blocked by black Zombie Goliath: no trigger (Goliath survives combat: 2 damage of 3)', zg.zone === 'battlefield', { zg: zg.zone });
}
{
  // Gorgon Recluse becomes blocked by a nonblack creature: the destruction waits for the end of combat (the blocker is still
  // there after the damage step even if it survived).
  const { t, g, put } = pod([['Gorgon Recluse'], ['Wall of Stone']]);
  const me = g[0], op = g[1];
  const gr = put(me, 'Gorgon Recluse'), ws = put(op, 'Wall of Stone');
  blocksBy(op, [[gr, [ws]]]);
  let mid = null; const pa = me.runAt.bind(me);
  me.runAt = list => { if (list === me.afterCombat && mid == null) mid = ws.zone; return pa(list); };
  attackWith(t, me, [[gr, op]]);
  check('Gorgon Recluse blocked by Wall of Stone (0/8): alive after damage, destroyed at end of combat', mid === 'battlefield' && ws.zone === 'graveyard', { mid, z: ws.zone });
}

{
  const { t, g, put } = pod([['Gorgon Recluse', 'Swamp x4'], []]);
  const me = g[0];
  lands(me, put, 'Swamp', 2);
  const gr = put(me, 'Gorgon Recluse', 'hand');
  me.discard(gr); me.flush();
  check('Gorgon Recluse: madness {B}{B}: discarded, it is cast for {B}{B} and enters', gr.zone === 'battlefield' && me.bf.filter(o => o.def.isLand && o.tapped).length === 2, { z: gr.zone, sk: SK(me, 'Gorgon Recluse') });
}
{
  // Elder Gargaroth: "Reach, vigilance, trample. Whenever this creature attacks or blocks, choose one — • Create a 3/3 green
  // Beast creature token. • You gain 3 life. • Draw a card."
  for (const [mode, what] of [[0, 'a 3/3 Beast'], [1, '3 life'], [2, 'a card']]) {
    const { t, g, put } = pod([['Elder Gargaroth'], ['Hill Giant']]);
    const me = g[0], op = g[1];
    const eg = put(me, 'Elder Gargaroth'), hg = put(op, 'Hill Giant');
    me.pilot.chooseModes = (h, opts, n) => [mode];
    blocksBy(me, [[hg, [eg]]]);
    const l0 = me.you.life, h0 = handN(me), b0 = me.bf.filter(o => /beast/i.test(o.def.name)).length;
    attackWith(t, op, [[hg, me]]);
    const got = [me.bf.filter(o => /beast/i.test(o.def.name)).length - b0, me.you.life - l0, handN(me) - h0];
    check('Elder Gargaroth blocks, mode ' + (mode + 1) + ': ' + what, got[mode] === (mode === 1 ? 3 : 1) && got.filter((x, i) => i !== mode).every(x => x === 0), { got, sk: SK(me, 'Elder Gargaroth') });
  }
  const { t, g, put } = pod([['Elder Gargaroth'], ['Memnite']]);
  const me = g[0], op = g[1];
  const eg = put(me, 'Elder Gargaroth'), mm = put(op, 'Memnite');
  me.pilot.chooseModes = () => [1];
  blocksBy(op, [[eg, [mm]]]);
  const l0 = me.you.life, o0 = op.you.life;
  attackWith(t, me, [[eg, op]]);
  check('Elder Gargaroth attacks: one trigger (3 life); vigilance (untapped); trample (5 of 6 to the player over Memnite)', me.you.life === l0 + 3 && !eg.tapped && op.you.life === o0 - 5, { life: me.you.life - l0, tapped: eg.tapped, o: o0 - op.you.life });
  check('Elder Gargaroth: reach', me.hasKw(eg, 'reach'));
}
{
  // Liberty Prime, Recharged: "Vigilance, trample, haste. Whenever Liberty Prime attacks or blocks, sacrifice it unless you pay
  // {E}{E}. {2}, {T}, Sacrifice an artifact: You get {E}{E} and draw a card."
  const { t, g, put } = pod([['Liberty Prime, Recharged', 'Sol Ring', 'Island x4'], ['Hill Giant', 'Gray Ogre']]);
  const me = g[0], op = g[1];
  const lp = put(me, 'Liberty Prime, Recharged'), sr = put(me, 'Sol Ring'); lands(me, put, 'Island', 2);
  const h0 = handN(me);
  const ok = act(me, lp, 'Sacrifice an artifact');
  check('Liberty Prime: {2}, {T}, sacrifice an artifact: {E}{E} and a card', ok && sr.zone === 'graveyard' && en(me) === 2 && handN(me) === h0 + 1 && lp.tapped, { ok, sr: sr.zone, e: en(me), d: handN(me) - h0 });
  lp.tapped = false;
  const hg = put(op, 'Hill Giant');
  blocksBy(me, [[hg, [lp]]]);
  attackWith(t, op, [[hg, me]]);
  check('Liberty Prime blocks with {E}{E}: pays them, stays', lp.zone === 'battlefield' && en(me) === 0, { z: lp.zone, e: en(me), sk: SK(me, 'Liberty Prime, Recharged') });
  const hg2 = put(op, 'Gray Ogre');
  blocksBy(me, [[hg2, [lp]]]);
  attackWith(t, op, [[hg2, me]]);
  check('Liberty Prime blocks with no energy: sacrificed', lp.zone === 'graveyard', { z: lp.zone });
}
{
  const { t, g, put } = pod([['Liberty Prime, Recharged'], ['Memnite']]);
  const me = g[0], op = g[1];
  const lp = put(me, 'Liberty Prime, Recharged'); lp.sick = true; me.you.pcounters = { energy: 2 };
  const mm = put(op, 'Memnite');
  blocksBy(op, [[lp, [mm]]]);
  const o0 = op.you.life;
  attackWith(t, me, [[lp, op]]);
  check('Liberty Prime attacks the turn it arrives (haste), pays {E}{E}, untapped (vigilance), tramples over Memnite', lp.zone === 'battlefield' && !lp.tapped && en(me) === 0 && op.you.life < o0 && me.hasKw(lp, 'haste'), { z: lp.zone, e: en(me), t: lp.tapped, o: o0 - op.you.life });
}

{
  // Wand of Orcus: "Whenever equipped creature attacks or blocks, it and Zombies you control gain deathtouch until end of turn.
  // Whenever equipped creature deals combat damage to a player, create that many 2/2 black Zombie creature tokens. Equip {3}"
  const { t, g, put } = pod([['Wand of Orcus', 'Gray Ogre', 'Walking Corpse', 'Swamp x4'], ['Engulfing Slagwurm']]);
  const me = g[0], op = g[1];
  const w = put(me, 'Wand of Orcus'), ws = put(me, 'Gray Ogre'), wc = put(me, 'Walking Corpse'); lands(me, put, 'Swamp', 3);
  me.pilot.chooseCreatures = (h, c, n) => (c.includes(ws) ? [ws] : c.slice(0, n || 1));
  const eq = act(me, w, 'Equip');
  check('Wand of Orcus: Equip {3}', eq && w.attachedTo === ws, { eq });
  const sw = put(op, 'Engulfing Slagwurm');
  // the Slagwurm's own trigger would destroy the Wall: it is not there in this scenario
  sw.def = Object.assign(Object.create(sw.def), { triggers: [] });
  blocksBy(me, [[sw, [ws]]]);
  attackWith(t, op, [[sw, me]]);
  check('Wand of Orcus: equipped Gray Ogre blocks: it and the Zombie gain deathtouch; the 7/7 it blocks dies (2 deathtouch damage)', sw.zone === 'graveyard' && me.hasKw(wc, 'deathtouch'), { sw: sw.zone, kw: [me.hasKw(ws, 'deathtouch'), me.hasKw(wc, 'deathtouch')], sk: SK(me, 'Wand of Orcus') });
}
{
  const { t, g, put } = pod([['Wand of Orcus', 'Hill Giant'], []]);
  const me = g[0], op = g[1];
  const w = put(me, 'Wand of Orcus'), hg = put(me, 'Hill Giant');
  w.attachedTo = hg; me.dirty();
  attackWith(t, me, [[hg, op]]);
  const z = me.bf.filter(o => o.isToken && /zombie/i.test(o.def.name));
  check('Wand of Orcus: equipped Hill Giant attacks (deathtouch) and deals 3 combat damage: three 2/2 black Zombies', z.length === 3 && me.hasKw(hg, 'deathtouch') && z.every(o => pt(me, o) === '2/2' && (o.def.colors || []).join('') === 'B'), { n: z.length, life: op.you.life, dt: me.hasKw(hg, 'deathtouch'), sk: [...me.skips].map(([k, v]) => k + ': ' + [...v].join(' / ')) });
}
{
  // Smuggler's Copter: "Flying. Whenever this Vehicle attacks or blocks, you may draw a card. If you do, discard a card. Crew 1"
  const { t, g, put } = pod([["Smuggler's Copter", 'Memnite', 'Island x3'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const sc = put(me, "Smuggler's Copter"), mm = put(me, 'Memnite');
  for (let i = 0; i < 2; i++) put(me, 'Island', 'hand');
  me.crew(sc, [mm]);
  check("Smuggler's Copter: crew 1 (Memnite taps): it is a 3/3 flying creature", me.isCreature(sc) && mm.tapped && me.hasKw(sc, 'flying') && pt(me, sc) === '3/3');
  const hg = put(op, 'Hill Giant');
  blocksBy(me, [[hg, [sc]]]);
  me.pilot.declineDraw = () => false;
  const h0 = handN(me), gy0 = me.you.graveyard.length, lib0 = me.you.library.length;
  attackWith(t, op, [[hg, me]]);
  check("Smuggler's Copter blocks: may draw a card, then discards one", me.you.library.length === lib0 - 1 && handN(me) === h0 && me.you.graveyard.length >= gy0 + 1, { lib: lib0 - me.you.library.length, h: handN(me) - h0, sk: SK(me, "Smuggler's Copter") });
}
{
  const { t, g, put } = pod([["Smuggler's Copter", 'Memnite', 'Island x3'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const sc = put(me, "Smuggler's Copter"), mm = put(me, 'Memnite');
  me.crew(sc, [mm]);
  const hg = put(op, 'Hill Giant');
  blocksBy(me, [[hg, [sc]]]);
  me.pilot.declineDraw = () => true;
  const lib0 = me.you.library.length, gy0 = me.you.graveyard.length;
  attackWith(t, op, [[hg, me]]);
  check("Smuggler's Copter blocks, the draw declined: no draw, no discard", me.you.library.length === lib0 && me.you.graveyard.length === gy0 + (sc.zone === 'graveyard' ? 1 : 0), { lib: lib0 - me.you.library.length });
}

{
  // Nascent Metamorph: "Whenever this creature attacks or blocks, target opponent reveals cards from the top of their library
  // until they reveal a creature card. This creature becomes a copy of that card until end of turn. Then that player puts
  // all cards revealed this way on the bottom of their library in a random order."
  const { t, g, put } = pod([['Nascent Metamorph'], ['Memnite', 'Engulfing Slagwurm', 'Island x3']]);
  const me = g[0], op = g[1];
  const nm = put(me, 'Nascent Metamorph'), mm = put(op, 'Memnite');
  // the opponent's library: two Islands, then the Slagwurm, then the rest
  const lib = op.you.library, isl = lib.filter(o => o.def.name === 'Island').slice(0, 2), sw = lib.find(o => o.def.name === 'Engulfing Slagwurm');
  for (const o of isl.concat(sw)) lib.splice(lib.indexOf(o), 1);
  lib.unshift(...isl, sw);
  const n0 = lib.length;
  op.pilot._blocks = (dg, atts) => new Map(atts.map(a => [a, [mm]]));
  attackWith(t, me, [[nm, op]]);
  // T326: read (read/reveal.js until + read/copy_permanent.js of 'revealHit' + read/tuck.js all revealed to the bottom)
  const was = t.log.map(l => l.text).filter(x => /becomes a copy of Engulfing Slagwurm until end of turn/.test(x)).length;
  check('Nascent Metamorph: on attack it becomes a copy of the Slagwurm the opponent revealed', was === 1, t.log.map(l => l.text).filter(x => /Metamorph|Slagwurm|reveal/.test(x)).slice(-6));
  check('Nascent Metamorph: the three revealed cards go to the bottom of that library', lib.length === n0 && isl.concat(sw).every(o => o.zone === 'library' && lib.indexOf(o) >= n0 - 3), isl.concat(sw).map(o => lib.indexOf(o)));
  check('Nascent Metamorph: no gaps', SK(me, 'Nascent Metamorph').length === 0, SK(me, 'Nascent Metamorph'));
}

{
  // Tide of War: "Whenever one or more creatures block, flip a coin. If you win the flip, each blocking creature is sacrificed
  // by its controller. If you lose the flip, each blocked creature is sacrificed by its controller." (once per declaration)
  for (const win of [true, false]) {
    const { t, g, put } = pod([['Tide of War', 'Hill Giant', 'Gray Ogre', 'Raging Goblin'], ['Wall of Stone x2']]);
    const me = g[0], op = g[1];
    put(me, 'Tide of War'); const hg = put(me, 'Hill Giant'), go = put(me, 'Gray Ogre'), rg = put(me, 'Raging Goblin');
    const mm = put(op, 'Wall of Stone'), ws = put(op, 'Wall of Stone');
    blocksBy(op, [[hg, [mm]], [go, [ws]]]);
    let flips = 0; me.rng = () => { flips++; return win ? 0 : 0.99; };
    attackWith(t, me, [[hg, op], [go, op], [rg, op]]);
    const gone = o => o.zone === 'graveyard';
    if (win) check('Tide of War, flip won: each blocking creature (two Walls of Stone) is sacrificed; one flip for the declaration; the attackers live', flips === 1 && gone(mm) && gone(ws) && !gone(hg) && !gone(go) && !gone(rg), { flips, z: [mm, ws, hg, go, rg].map(o => o.zone), sk: SK(me, 'Tide of War') });
    else check('Tide of War, flip lost: each blocked creature (Hill Giant, Gray Ogre) is sacrificed, not the unblocked Raging Goblin', flips === 1 && gone(hg) && gone(go) && !gone(rg) && ws.zone === 'battlefield', { flips, z: [mm, ws, hg, go, rg].map(o => o.zone) });
  }
}
{
  // Mana-Charged Dragon: "Flying, trample. Join forces — Whenever this creature attacks or blocks, each player starting with you
  // may pay any amount of mana. This creature gets +X/+0 until end of turn, where X is the total amount of mana paid this way."
  const { t, g, put } = pod([['Mana-Charged Dragon', 'Mountain x6'], ['Hill Giant', 'Mountain x6']]);
  const me = g[0], op = g[1];
  const d = put(me, 'Mana-Charged Dragon'); lands(me, put, 'Mountain', 3); lands(op, put, 'Mountain', 2);
  const hg = put(op, 'Hill Giant');
  me.pilot.chooseJoinForces = (h, src, max) => 3; op.pilot.chooseJoinForces = (h, src, max) => 2;
  blocksBy(me, [[hg, [d]]]);
  attackWith(t, op, [[hg, me]]);
  check('Mana-Charged Dragon blocks: the defending player pays 3, the attacker 2: +5/+0 (5/5 → 10/5)', pt(me, d) === '10/5' && me.bf.filter(o => o.def.isLand && o.tapped).length === 3 && op.bf.filter(o => o.def.isLand && o.tapped).length === 2, { pt: pt(me, d), sk: SK(me, 'Mana-Charged Dragon') });
  check('Mana-Charged Dragon: flying, trample', me.hasKw(d, 'flying') && me.hasKw(d, 'trample'));
}

console.log('keywords: flanking (702.25), bushido (702.45), rampage (702.23); the vanilla cards, every keyword of each');
const VANILLA = { // name: [keyword triggers, other keywords]
  'Benalish Cavalry': [['flanking'], []], 'Mtenda Herder': [['flanking'], []],
  'Shadow Rider': [['flanking'], []], "Suq'Ata Lancer": [['flanking'], ['haste']],
  'Nezumi Ronin': [['bushido', 1], []], 'Jade Avenger': [['bushido', 2], []], 'Kitsune Blademaster': [['bushido', 1], ['first strike']],
  'Mothrider Samurai': [['bushido', 1], ['flying']], 'Devoted Retainer': [['bushido', 1], []], 'Ronin Cavekeeper': [['bushido', 2], []],
  'Ronin Houndmaster': [['bushido', 1], ['haste']], 'Samurai Enforcers': [['bushido', 2], []], 'Araba Mothrider': [['bushido', 1], ['flying']],
  'Hand of Cruelty': [['bushido', 1], ['protection']], 'Inner-Chamber Guard': [['bushido', 2], []], 'Hand of Honor': [['bushido', 1], ['protection']],
  'Craw Giant': [['rampage', 2], ['trample']], 'Balduvian War-Makers': [['rampage', 1], ['haste']], 'Frost Giant': [['rampage', 2], []],
  'Aerathi Berserker': [['rampage', 3], []], 'Horrible Hordes': [['rampage', 1], []], 'Marhault Elsdragon': [['rampage', 1], []],
  'Wolverine Pack': [['rampage', 2], []], 'Hunding Gjornersen': [['rampage', 1], []],
};
const modsOn = (g, o) => { const out = []; for (const h of g) { const am = h.addMod.bind(h); h.addMod = (x, m) => { if (x === o) out.push(m); return am(x, m); }; } return out; };
for (const [name, [[kw, n], others]] of Object.entries(VANILLA)) {
  const { t, g, put } = pod([[name], ['Raging Goblin', 'Memnite', 'Wall of Stone', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const c = put(me, name);
  const sk = SK(me, name);
  check(name + ': every other keyword is read (' + (others.join(', ') || 'none') + ')', others.every(k => [...me.chars(c).keywords.keys()].some(x => x === k || x.startsWith(k))) && !sk.length, { kws: [...me.chars(c).keywords.keys()], sk });
  if (kw === 'flanking') {
    const rg = put(op, 'Raging Goblin'), mm = put(op, 'Memnite');
    blocksBy(op, [[c, [rg, mm]]]);
    const m1 = modsOn(g, rg), m2 = modsOn(g, mm);
    attackWith(t, me, [[c, op]]);
    check(name + ': flanking — each blocker without flanking gets -1/-1 (both 1/1s die before damage)', m1.length === 1 && m1[0].p === -1 && m2.length === 1 && rg.zone === 'graveyard' && mm.zone === 'graveyard', { m1, m2, z: [rg.zone, mm.zone] });
  } else if (kw === 'bushido') {
    const hg = put(op, 'Hill Giant');
    blocksBy(me, [[hg, [c]]]);
    const m = modsOn(g, c);
    attackWith(t, op, [[hg, me]]);
    check(name + ': bushido ' + n + ' — it blocks: +' + n + '/+' + n + ' once', m.length === 1 && m[0].p === n && m[0].t === n, m);
    if (others.includes('flying')) continue;          // nothing here can block a flier: its block above is the scenario
    const { t: t2, g: g2, put: put2 } = pod([[name], ['Raging Goblin', 'Memnite']]);
    const c2 = put2(g2[0], name), b1 = put2(g2[1], 'Raging Goblin'), b2 = put2(g2[1], 'Memnite');
    blocksBy(g2[1], [[c2, [b1, b2]]]);
    const m2 = modsOn(g2, c2);
    attackWith(t2, g2[0], [[c2, g2[1]]]);
    check(name + ': bushido ' + n + ' — it becomes blocked by two creatures: +' + n + '/+' + n + ' once', m2.length === 1 && m2[0].p === n, m2);
  } else {
    const bl = [put(op, 'Raging Goblin'), put(op, 'Memnite'), put(op, 'Wall of Stone')];
    blocksBy(op, [[c, bl]]);
    const m = modsOn(g, c);
    attackWith(t, me, [[c, op]]);
    check(name + ': rampage ' + n + ' — blocked by three creatures: +' + 2 * n + '/+' + 2 * n + ' (two beyond the first)', m.length === 1 && m[0].p === 2 * n && m[0].t === 2 * n, m);
    const { t: t2, g: g2, put: put2 } = pod([[name], ['Wall of Stone']]);
    const c2 = put2(g2[0], name), b1 = put2(g2[1], 'Wall of Stone');
    blocksBy(g2[1], [[c2, [b1]]]);
    const m2 = modsOn(g2, c2);
    attackWith(t2, g2[0], [[c2, g2[1]]]);
    check(name + ': rampage ' + n + ' — blocked by one creature: nothing', m2.length === 0, m2);
  }
}
{
  // flanking vs a blocker with flanking: no trigger (702.25a "a creature without flanking")
  const { t, g, put } = pod([['Benalish Cavalry'], ['Shadow Rider']]);
  const me = g[0], op = g[1];
  const c = put(me, 'Benalish Cavalry'), sr = put(op, 'Shadow Rider');
  blocksBy(op, [[c, [sr]]]);
  const m = modsOn(g, sr);
  attackWith(t, me, [[c, op]]);
  check('flanking: blocked by a creature with flanking (Shadow Rider): no -1/-1', m.length === 0, m);
}
{
  // rampage is counted as the trigger resolves (702.23b): a blocker gone before then does not count
  const { t, g, put } = pod([['Craw Giant'], ['Raging Goblin', 'Memnite', 'Wall of Stone']]);
  const me = g[0], op = g[1];
  const c = put(me, 'Craw Giant'), bl = [put(op, 'Raging Goblin'), put(op, 'Memnite'), put(op, 'Wall of Stone')];
  blocksBy(op, [[c, bl]]);
  const m = modsOn(g, c);
  // before the rampage trigger resolves, the Memnite leaves
  const q0 = me.flush.bind(me); let once = false;
  me.flush = function () { if (!once && me.queue.some(q => q.rec && q.rec.idx === 'rampage')) { once = true; op.sacrifice(bl[1]); } return q0(); };
  attackWith(t, me, [[c, op]]);
  check('rampage 2: one of three blockers gone before it resolves: +2/+2 (one beyond the first)', m.length === 1 && m[0].p === 2, m);
}

console.log('603.8 state triggers: trigger when the state holds, not again while waiting or on the stack');
{
  // Emperor Crocodile: "When you control no other creatures, sacrifice this creature."
  const { t, g, put } = pod([['Emperor Crocodile', 'Raging Goblin'], []]);
  const me = g[0];
  const rg = put(me, 'Raging Goblin'), ec = put(me, 'Emperor Crocodile');
  check('Emperor Crocodile: with another creature, nothing triggers', ec.zone === 'battlefield' && !me.queue.length);
  // the Goblin goes; hold the trigger on the stack and check again: it does not trigger a second time
  t.running = true; me.sacrifice(rg); me.sba(); t.collect();
  const onStack = t.stack.filter(it => it.q && it.q.src === ec).length;
  me.sba(); t.settle();
  const again = me.queue.filter(q => q.src === ec).length + t.stack.filter(it => it.q && it.q.src === ec).length;
  check('Emperor Crocodile: the state holds: one trigger on the stack, no second one while it waits (603.8)', onStack === 1 && again === 1, { onStack, again });
  // the trigger leaves the stack without resolving (countered): the state still holds, so it triggers again
  t.stack.splice(t.stack.findIndex(it => it.q && it.q.src === ec), 1);
  me.sba();
  check('Emperor Crocodile: its trigger countered, the state still holds: it triggers again', me.queue.filter(q => q.src === ec).length === 1);
  t.running = false; t.run();
  check('Emperor Crocodile: the trigger resolves: it is sacrificed', ec.zone === 'graveyard', ec.zone);
}
for (const [name, other, what, keep] of [['Covetous Dragon', 'Ornithopter', 'artifacts', 'flying'], ['Synod Centurion', 'Ornithopter', 'other artifacts', null], ['Tethered Griffin', 'Pacifism', 'enchantments', 'flying']]) {
  const { t, g, put } = pod([[name, other, 'Hill Giant'], []]);
  const me = g[0];
  const o = put(me, other, 'battlefield', other === 'Pacifism' ? { attachTo: put(me, 'Hill Giant') } : undefined), c = put(me, name);
  me.sba(); me.flush();
  check(name + ': with ' + other + ', it stays' + (keep ? ' (' + keep + ')' : ''), c.zone === 'battlefield' && (!keep || me.hasKw(c, keep)), { z: c.zone, sk: SK(me, name) });
  me.move(o, 'graveyard'); me.sba(); me.flush();
  check(name + ': you control no ' + what + ': it is sacrificed', c.zone === 'graveyard', c.zone);
}
{
  // Phyrexian Devourer: "When this creature's power is 7 or greater, sacrifice it. Exile the top card of your library: Put X
  // +1/+1 counters on this creature, where X is the exiled card's mana value."
  const { t, g, put } = pod([['Phyrexian Devourer', 'Engulfing Slagwurm', 'Hill Giant'], []]);
  const me = g[0];
  const pd = put(me, 'Phyrexian Devourer');
  const lib = me.you.library, hg = lib.find(o => o.def.name === 'Hill Giant'), sw = lib.find(o => o.def.name === 'Engulfing Slagwurm');
  lib.splice(lib.indexOf(hg), 1); lib.splice(lib.indexOf(sw), 1); lib.unshift(hg, sw);
  // The cost "Exile the top card of your library" is read since P11 (read/activated.js exile_top): the ability can be activated.
  check('Phyrexian Devourer: its activated ability (cost "exile the top card of your library") can be activated (P11)', !!me.activatable(pd, recOf(pd, 'Exile the top card')));
  me.addCounter(pd, '+1/+1', 5); me.sba(); me.flush();
  check('Phyrexian Devourer (state trigger only): 6/6: nothing', pd.zone === 'battlefield', pd.zone);
  me.addCounter(pd, '+1/+1', 1); me.sba(); me.flush();
  check('Phyrexian Devourer: power 7: the state trigger sacrifices it', pd.zone === 'graveyard', pd.zone);
}

{
  // Barbarian Outcast: "When you control no Swamps, sacrifice this creature."
  const { t, g, put } = pod([['Barbarian Outcast', 'Swamp x2'], []]);
  const me = g[0];
  const sw = put(me, 'Swamp'), bo = put(me, 'Barbarian Outcast');
  check('Barbarian Outcast: with a Swamp it stays', bo.zone === 'battlefield' && !SK(me, 'Barbarian Outcast').length, SK(me, 'Barbarian Outcast'));
  me.move(sw, 'graveyard'); me.sba(); me.flush();
  check('Barbarian Outcast: no Swamps: sacrificed', bo.zone === 'graveyard', bo.zone);
}
console.log('side-freed by this task (verified here)');
for (const win of [true, false]) {
  // Boompile: "{T}: Flip a coin. If you win the flip, destroy all nonland permanents."
  const { t, g, put } = pod([['Boompile', 'Hill Giant', 'Ornithopter'], ['Memnite', 'Pacifism']]);
  const me = g[0], op = g[1];
  const hg = put(me, 'Hill Giant'), orn = put(me, 'Ornithopter'), mm = put(op, 'Memnite'), bp = put(me, 'Boompile');
  lands(me, put, 'Island', 1);
  me.rng = () => (win ? 0 : 0.99);
  act(me, bp, 'Flip a coin');
  const gone = [hg, orn, mm, bp].map(o => o.zone);
  if (win) check('Boompile, flip won: every nonland permanent (its own, the opponent\'s, Boompile) destroyed; lands stay', gone.every(z => z === 'graveyard') && me.bf.some(o => o.def.isLand), { gone, sk: SK(me, 'Boompile') });
  else check('Boompile, flip lost: nothing destroyed; it is tapped', gone.every(z => z === 'battlefield') && bp.tapped, gone);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
