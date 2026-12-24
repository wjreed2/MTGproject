#!/usr/bin/env node
'use strict';
// engine2/sim (VR): the owner's Vraska, Soul of Stone deck, card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-vr.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-vr.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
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

console.log('module: VR (Vraska deck)');

// ───────────────────────────── Surge of Salvation ─────────────────────────────
console.log('Surge of Salvation — "You and permanents you control gain hexproof until end of turn. Prevent all damage that black and/or red sources would deal to creatures you control this turn."');
{
  const { t, g, put } = pod([['Surge of Salvation', 'Hill Giant', 'Sol Ring', 'Memnite', 'Lightning Bolt', 'Ornithopter'], ['Lightning Bolt x3', 'Shock', 'Prodigal Sorcerer', 'Bloodghast', 'Divination'], ['Memnite']]);
  const me = g[0], op = g[1], third = g[2];
  lands(me, put, 'Plains', 3); lands(me, put, 'Mountain', 2); lands(op, put, 'Mountain', 6); lands(op, put, 'Island', 2);
  const giant = put(me, 'Hill Giant'), ring = put(me, 'Sol Ring');
  me.you.life = 5; third.you.life = 30;
  t.active = op;                      // the opponent's turn: Surge is an instant; every cast below keeps the turn
  const K = { keepActive: true };
  const r = cast(t, me, put, 'Surge of Salvation', null, K);
  check('it costs {W} and resolves; nothing skipped', r.info && r.info.cost.mv === 1 && r.o.zone === 'graveyard' && !skipsOf(me, 'Surge of Salvation').length, skipsOf(me, 'Surge of Salvation'));
  check('you gain hexproof until end of turn', me.playerHexproof() === true);
  check('permanents you control gain hexproof (Hill Giant, Sol Ring)', me.hasKw(giant, 'hexproof') && me.hasKw(ring, 'hexproof'));
  const late = put(me, 'Memnite');
  check('a permanent that arrives later this turn did not gain it (611.2c: the set is fixed on resolution)', !me.hasKw(late, 'hexproof'));
  // an opponent targeting a player: you are not a legal choice (the other opponent is, although you have less life)
  check('an opponent\'s "target opponent" choice skips you (you have hexproof): it picks the third player', op.targetableOpps().map(p => p.game).indexOf(me) < 0 && (() => { op.tpTargeting = true; try { return op.targetOpp().game === third; } finally { op.tpTargeting = false; } })());
  let b = cast(t, op, put, 'Lightning Bolt', giant, K);
  check('an opponent cannot aim Lightning Bolt at your Hill Giant (hexproof): no damage reaches it', giant.damage === 0 && !logOf(op).slice(-4).some(l => /damage to [^ ]*'?s? ?Hill Giant/.test(l)), logOf(op).slice(-4));
  // the prevention: red source → your creature that has no hexproof (Memnite arrived later)
  b = cast(t, op, put, 'Lightning Bolt', late, K);
  check('an opponent\'s Lightning Bolt (red) aimed at your later Memnite: the 3 damage is prevented, Memnite lives', late.zone === 'battlefield' && (late.damage || 0) === 0, { z: late.zone, d: late.damage });
  const mine = cast(t, me, put, 'Lightning Bolt', late, K);
  check('your OWN red source is a red source too: your Bolt at your own Memnite is prevented', late.zone === 'battlefield' && (late.damage || 0) === 0 && mine.o.zone === 'graveyard', { z: late.zone, d: late.damage });
  // a blue source is not prevented: Prodigal Sorcerer pings Memnite
  const ps = put(op, 'Prodigal Sorcerer');
  op.pilot.chooseAnyTarget = () => ({ obj: late });           // the opponent aims the ping at Memnite
  activate(t, op, ps); delete op.pilot.chooseAnyTarget; t.settle(); me.flush();
  me.sba(); check('a blue source (Prodigal Sorcerer) is not prevented: Memnite takes 1 and dies', late.zone === 'graveyard', { z: late.zone, d: late.damage, pt: late.zone === 'battlefield' && pt(late) });
  // combat: a black attacker blocked by your creature deals it no damage
  const ghast = put(op, 'Bloodghast'); const orn = put(me, 'Ornithopter'); orn.sick = false;
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  attackWith(t, op, [[ghast, me]], new Map([[ghast, [orn]]]));
  check('a black attacker (Bloodghast 2/1) blocked by your Ornithopter (0/2): its 2 combat damage to Ornithopter is prevented', logOf(me).concat(logOf(op)).some(l => /block Bloodghast with Ornithopter/.test(l)) && orn.zone === 'battlefield' && (orn.damage || 0) === 0, { z: orn.zone, d: orn.damage });
  // damage to YOU from a red source is not prevented (only creatures)
  me.you.life = 5;
  me.damageYou(2, put(op, 'Shock', 'hand'));
  check('damage from a red source to you (not a creature) is not prevented', me.you.life === 3, me.you.life);
  // next turn: both end
  t.turnSeq = (t.turnSeq || 0) + 1; for (const x of t.games) { x.turnKey = 'y2'; x.turnSeq = 2; x.turn = 2; }
  const tid0 = t.turnId(); t.turnId = () => tid0 + '+1';
  check('next turn: you no longer have hexproof', me.playerHexproof() === false);
  const m2 = put(third, 'Memnite');
  check('next turn the prevention is over (the shield is for this turn only)', !require('../engine2/sim/table').colourShield(me, orn, ghast));
}

// ───────────────────────────── Flame of Anor ─────────────────────────────
console.log('Flame of Anor — "Choose one. If you control a Wizard as you cast this spell, you may choose two instead. • Target player draws two cards. • Destroy target artifact. • Flame of Anor deals 5 damage to target creature."');
{
  const { t, g, put } = pod([['Flame of Anor x4', 'Prodigal Sorcerer'], ['Sol Ring', 'Hill Giant', 'Thought Vessel', 'Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 6); lands(me, put, 'Island', 6);
  const ring = put(op, 'Sol Ring'), giant = put(op, 'Hill Giant'), vessel = put(op, 'Thought Vessel'), wurm = put(op, 'Craw Wurm');
  let offered = null;
  const modes = picks => { me.pilot.chooseModes = (gg, e) => { offered = { choose: e.modes.choose, upTo: !!e.modes.upTo }; return picks.slice(0, e.modes.choose); }; };
  me.pilot.chooseTargetPlayer = () => ({ self: true });
  // no Wizard: one mode only
  modes([1, 2]);
  let r = cast(t, me, put, 'Flame of Anor', ring);
  check('it costs {1}{U}{R}', r.info && r.info.cost.mv === 3);
  check('without a Wizard you choose one mode (offered: choose 1)', offered && offered.choose === 1, offered);
  check('mode 2 alone: "Destroy target artifact" — Sol Ring is destroyed', ring.zone === 'graveyard' && giant.damage === 0, { ring: ring.zone, d: giant.damage });
  // with a Wizard: up to two
  const wiz = put(me, 'Prodigal Sorcerer');
  modes([0, 2]);
  r = cast(t, me, put, 'Flame of Anor', giant);
  check('controlling a Wizard (Prodigal Sorcerer) as you cast it: you may choose two (offered: one or two)', offered && offered.choose === 2 && offered.upTo, offered);
  check('mode 1: "Target player draws two cards" (you chose yourself)', r.drew === 2, r.drew);
  check('mode 3: "deals 5 damage to target creature" — Hill Giant dies', giant.zone === 'graveyard', giant.zone);
  check('nothing skipped', !skipsOf(me, 'Flame of Anor').length, skipsOf(me, 'Flame of Anor'));
  // with a Wizard you may still choose one
  modes([2]);
  me.pilot.chooseModes = (gg, e) => { offered = { choose: e.modes.choose, upTo: !!e.modes.upTo }; return [2]; };
  r = cast(t, me, put, 'Flame of Anor', wurm);
  check('with a Wizard you may still choose just one (5 damage to Craw Wurm, 6/4: it dies)', wurm.zone === 'graveyard' && r.drew === 0, { z: wurm.zone, drew: r.drew });
  // the Wizard counts "as you cast": gone before it resolves, two modes still happen (modes are chosen as it is cast)
  me.move(wiz, 'graveyard'); me.flush(); for (const o of me.bf) o.tapped = false; offered = null;
  modes([0, 1]);
  r = cast(t, me, put, 'Flame of Anor', vessel);
  check('with no Wizard any more: back to one mode', offered && offered.choose === 1 && vessel.zone === 'battlefield' && r.drew === 2, { offered, v: vessel.zone, drew: r.drew });
}

// ───────────────────────────── Redirect Lightning ─────────────────────────────
console.log('Redirect Lightning — "As an additional cost to cast this spell, pay 5 life or pay {2}. Change the target of target spell or ability with a single target."');
{
  // Hold the opponent's spell on the stack (t.running), then cast Redirect Lightning at it; resolve everything.
  const hold = (t, g, put, name, pre) => { pre && pre(); const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); t.running = true; g.cast(o, info); g.flush(); const it = t.stack.find(x => x.obj === o); return { o, it }; };
  const redirect = (t, me, put, it, how) => {
    const o = put(me, 'Redirect Lightning', 'hand'); const info = me.castable(o, 'hand');
    if (info) { me.cast(o, info, { aim: it }); me.flush(); }
    t.running = false; t.run(); for (const x of t.games) x.flush();
    return { o, info };
  };
  {
    const { t, g, put } = pod([['Redirect Lightning x3', 'Hill Giant'], ['Lightning Bolt x3', 'Craw Wurm'], ['Memnite']]);
    const me = g[0], op = g[1], third = g[2];
    lands(me, put, 'Mountain', 9); lands(op, put, 'Mountain', 4);
    const giant = put(me, 'Hill Giant'), wurm = put(op, 'Craw Wurm'), mem = put(third, 'Memnite');
    t.active = op;
    // 1. the opponent's Bolt at your Hill Giant
    let h = hold(t, op, put, 'Lightning Bolt', () => { op.pilot.chooseAnyTarget = () => ({ obj: giant }); });
    check('(setup) the opponent\'s Lightning Bolt is on the stack aimed at your Hill Giant', h.it && [...h.it.ctx.picked.values()].flat()[0] === giant);
    const life0 = me.you.life, untapped0 = me.bf.filter(o => o.def.isLand && !o.tapped).length;
    let r = redirect(t, me, put, h.it);
    const paidLife = me.you.life === life0 - 5, paidMana = untapped0 - me.bf.filter(o => o.def.isLand && !o.tapped).length === 3;
    check('it costs {R} plus the additional cost: 5 life or {2} (exactly one of them paid)', r.info && (paidLife !== paidMana), { life: me.you.life, life0, untapped0 });
    check('the Bolt now targets something else: your Hill Giant is not damaged', giant.zone === 'battlefield' && (giant.damage || 0) === 0, giant.damage);
    check('…the AI sent it at the opponent\'s side (their Craw Wurm or the opponent)', (wurm.damage || 0) === 3 || op.you.life === 37, { wd: wurm.damage, life: op.you.life });
    check('nothing skipped', !skipsOf(me, 'Redirect Lightning').length, skipsOf(me, 'Redirect Lightning'));
    for (const o of me.bf) o.tapped = false; for (const o of op.bf) o.tapped = false; wurm.damage = 0;
    // 2. the opponent's Bolt aimed at YOU (a player target)
    me.you.life = 30; const opLife = op.you.life;
    delete op.pilot.chooseAnyTarget;
    op.pilot.chooseTargetPlayer = undefined;
    h = hold(t, op, put, 'Lightning Bolt', () => { op.thatOpp = op.opps.find(p => p.game === me); });
    op.thatOpp = null;
    const tp = h.it && h.it.ctx.tpPick && [...h.it.ctx.tpPick.values()][0];
    check('(setup) the opponent\'s Bolt is aimed at you, a player', tp && tp.opp && tp.opp.game === me, tp && Object.keys(tp));
    const lifeBefore = me.you.life;
    r = redirect(t, me, put, h.it);
    const paid = lifeBefore - me.you.life;      // 5 if life was the additional cost, else 0
    check('a spell aimed at a player can be redirected: you take none of the Bolt\'s 3', paid === 0 || paid === 5, { paid });
    check('…it goes to the opponent or one of their permanents instead', op.you.life === opLife - 3 || (wurm.damage || 0) === 3 || wurm.zone === 'graveyard', { op: op.you.life, opLife, wd: wurm.damage });
    for (const o of me.bf) o.tapped = false; for (const o of op.bf) o.tapped = false;
    // 3. the change is not optional (115.7a): the opponent's Bolt at the third player's Memnite still gets a new target
    h = hold(t, op, put, 'Lightning Bolt', () => { op.pilot.chooseAnyTarget = () => ({ obj: mem }); });
    r = redirect(t, me, put, h.it);
    check('"Change the target" is mandatory: aimed at a Bolt that threatens only the third player\'s Memnite, the Bolt still moves (Memnite lives)', mem.zone === 'battlefield' && logOf(me).some(l => /Lightning Bolt now targets/.test(l) && /was P3's Memnite/.test(l)), logOf(me).filter(l => /now targets/.test(l)));
    delete op.pilot.chooseAnyTarget;
  }
  {
    // 4. "with a single target": Frost Breath aimed at two creatures is not a legal target
    const { t, g, put } = pod([['Redirect Lightning', 'Hill Giant', 'Memnite'], ['Frost Breath', 'Craw Wurm']]);
    const me = g[0], op = g[1];
    lands(me, put, 'Mountain', 3); lands(op, put, 'Island', 3);
    const giant = put(me, 'Hill Giant'), mem = put(me, 'Memnite'); put(op, 'Craw Wurm');
    t.active = op;
    const h = hold(t, op, put, 'Frost Breath', () => { op.pilot.chooseEnemyTargets = (gg, c, n) => [giant, mem].slice(0, n); });
    const two = h.it && [...h.it.ctx.picked.values()].flat().length === 2;
    const o = put(me, 'Redirect Lightning', 'hand');
    const info = me.castable(o, 'hand');
    let aimed = null;
    if (info) { me.pilot.chooseRetargetItem = (gg, opts) => { aimed = opts.map(x => x.it); return null; }; me.cast(o, info, { aim: h.it }); me.flush(); }
    t.running = false; t.run();
    check('a spell with two targets (Frost Breath on Hill Giant and Memnite) is not "a spell with a single target": not offered', two && (!info || !(aimed || []).includes(h.it)), { two, info: !!info, aimed: (aimed || []).length });
    check('…and Frost Breath taps both as cast', giant.tapped && mem.tapped);
  }
  {
    // 5. an ability with a single target (Prodigal Sorcerer's ping at you) can be redirected too
    const { t, g, put } = pod([['Redirect Lightning', 'Hill Giant'], ['Prodigal Sorcerer']]);
    const me = g[0], op = g[1];
    lands(me, put, 'Mountain', 3);
    const ps = put(op, 'Prodigal Sorcerer');
    t.active = op;
    me.you.life = 30;
    t.running = true;
    op.pilot.chooseAnyTarget = () => ({ opp: op.opps.find(p => p.game === me) });
    const rec = ps.def.activated[0]; const ai = op.activatable(ps, rec); op.activate(ps, rec, ai); op.flush();
    const it = t.stack.find(x => x.kind === 'ability');
    check('(setup) Prodigal Sorcerer\'s ability is on the stack aimed at you', !!it);
    const lifeB = me.you.life;
    const r = redirect(t, me, put, it);
    const paid = lifeB - me.you.life;
    check('an ability can be the target: its 1 damage no longer hits you', paid === 0 || paid === 5, { paid });
    check('…it hits the opponent (the only other legal player) or their Sorcerer', op.you.life === 39 || ps.zone === 'graveyard', { op: op.you.life, ps: ps.zone });
  }
}

// ───────────────────────────── Artist's Talent ─────────────────────────────
console.log('Artist\'s Talent — "Whenever you cast a noncreature spell, you may discard a card. If you do, draw a card. / {2}{R}: Level 2 / Noncreature spells you cast cost {1} less to cast. / {2}{R}: Level 3 / If a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, it deals that much damage plus 2 instead."');
{
  const { t, g, put } = pod([["Artist's Talent", 'Lightning Bolt x6', 'Divination x2', 'Hill Giant x2', 'Memnite', 'Prodigal Sorcerer'], ['Craw Wurm', 'Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 12); lands(me, put, 'Island', 6);
  const at = put(me, "Artist's Talent");
  t.active = me; me.phase = 'main1';
  // 1. the loot trigger: "you may discard a card. If you do, draw a card."
  put(me, 'Memnite', 'hand');
  let asked = 0;
  me.pilot.wantsDiscard = () => true;
  me.pilot.chooseDiscard = (gg, n) => { asked++; return gg.you.hand.filter(o => o.def.name === 'Memnite').slice(0, n); };
  const hand0 = () => me.you.hand.map(o => o.def.name).sort().join();
  let lib = me.you.library.length;
  let r = cast(t, me, put, 'Divination');
  check('level 1: casting a noncreature spell (Divination) triggers it: you discard a card (Memnite) and draw one (2 + 1 cards)', me.you.graveyard.some(o => o.def.name === 'Memnite') && r.drew === 3, { gy: names(me.you.graveyard), drew: r.drew });
  check('…Divination still costs its full {2}{U} at level 1 (no reduction yet)', r.info && r.info.cost.mv === 3 && (r.info.cost.generic || 0) === 2, r.info && r.info.cost);
  // "you may": declined → no draw either
  me.pilot.wantsDiscard = () => false; me.pilot.chooseDiscard = () => [];
  const g0 = me.you.graveyard.length; lib = me.you.library.length;
  r = cast(t, me, put, 'Lightning Bolt', op.bf.find(o => o.def.name === 'Craw Wurm') || null);
  check('…"you may": choosing not to discard draws nothing ("If you do")', me.you.graveyard.length === g0 + 1 && r.drew === 0, { gy: names(me.you.graveyard), drew: r.drew });
  // a creature spell does not trigger it
  me.pilot.wantsDiscard = () => true; me.pilot.chooseDiscard = (gg, n) => { asked++; return gg.you.hand.slice(0, n); };
  const a0 = asked, l0 = me.log.length;
  r = cast(t, me, put, 'Hill Giant');
  check('a creature spell (Hill Giant) does not trigger it', asked === a0 && r.drew === 0 && !logOf(me).slice(l0).some(l => /Artist's Talent triggers/.test(l)), { asked: asked - a0, drew: r.drew });
  // 2. Level 2 uses the stack, as a sorcery, only from level 1
  check('Level 3 cannot be activated at level 1', !me.activatable(at, at.def.activated[1]));
  t.running = true;
  const info2 = me.activatable(at, at.def.activated[0]);
  check('Level 2: {2}{R}, activatable at level 1 in your main phase with an empty stack', !!info2 && info2.cost && info2.cost.mv === 3, info2 && info2.cost);
  me.activate(at, at.def.activated[0], info2); me.flush();
  check('…it goes on the stack: still level 1 while it waits (716.2a)', t.stack.length === 1 && (at.level || 1) === 1, { stack: t.stack.length, level: at.level });
  t.running = false; t.run(); me.flush();
  check('…and on resolution the Class is level 2', at.level === 2);
  // sorcery timing: not on an opponent's turn
  t.active = op;
  check('Level 3 cannot be activated on an opponent\'s turn (sorcery timing)', !me.activatable(at, at.def.activated[1]));
  t.active = me; me.phase = 'main1';
  check('Level 2 cannot be activated again at level 2', !me.activatable(at, at.def.activated[0]));
  // 3. level 2: noncreature spells cost {1} less; creature spells don't
  const dv = put(me, 'Divination', 'hand'), dvi = me.castable(dv, 'hand');
  check('level 2: Divination costs {1} less ({1}{U})', dvi && (dvi.cost.generic || 0) === 1, dvi && dvi.cost);
  const hg = put(me, 'Hill Giant', 'hand'), hgi = me.castable(hg, 'hand');
  check('…a creature spell (Hill Giant) is not reduced ({3}{R})', hgi && (hgi.cost.generic || 0) === 3, hgi && hgi.cost);
  me.move(dv, 'library'); me.move(hg, 'library');
  // level 3 damage not active yet
  const wurm = op.bf.find(o => o.def.name === 'Craw Wurm') || put(op, 'Craw Wurm');
  me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] });
  let lifeO = op.you.life;
  r = cast(t, me, put, 'Lightning Bolt', null, { noAny: true });
  check('level 2: a Bolt at the opponent still deals 3 (the +2 is level 3)', lifeO - op.you.life === 3, lifeO - op.you.life);
  // 4. Level 3
  for (const o of me.bf) o.tapped = false;
  t.running = true; const info3 = me.activatable(at, at.def.activated[1]); me.activate(at, at.def.activated[1], info3); me.flush();
  check('Level 3: activatable at level 2; on the stack the Class is still level 2', !!info3 && at.level === 2 && t.stack.length === 1);
  t.running = false; t.run(); me.flush();
  check('…resolved: level 3', at.level === 3);
  // 5. level 3: noncombat damage to an opponent or their permanent +2
  lifeO = op.you.life;
  r = cast(t, me, put, 'Lightning Bolt', null, { noAny: true });
  check('level 3: your Bolt at the opponent deals 3 + 2 = 5', lifeO - op.you.life === 5, lifeO - op.you.life);
  delete me.pilot.chooseAnyTarget;
  const gi = op.bf.find(o => o.def.name === 'Hill Giant') || put(op, 'Hill Giant');
  r = cast(t, me, put, 'Lightning Bolt', wurm);
  check('…at a permanent an opponent controls (Craw Wurm, 6/4): 5 damage, it dies', wurm.zone === 'graveyard', { z: wurm.zone, d: wurm.damage });
  const mine = put(me, 'Hill Giant');
  r = cast(t, me, put, 'Lightning Bolt', mine);
  check('…at your own creature (Hill Giant 3/3): only 3 (not an opponent\'s)', mine.zone === 'graveyard' || (mine.damage || 0) === 3, { z: mine.zone, d: mine.damage });
  const mine2 = put(me, 'Prodigal Sorcerer');
  me.pilot.chooseAnyTarget = () => ({ self: true }); const myLife = me.you.life;
  activate(t, me, mine2); delete me.pilot.chooseAnyTarget;
  check('…your Prodigal Sorcerer pinging yourself: 1 (you are not an opponent)', myLife - me.you.life === 1, myLife - me.you.life);
  // combat damage is not changed
  const atk = put(me, 'Memnite'); const lifeC = op.you.life;
  attackWith(t, me, [[atk, op]]);
  check('…combat damage is not noncombat: an unblocked Memnite deals 1', lifeC - op.you.life === 1, lifeC - op.you.life);
  check('nothing skipped', !skipsOf(me, "Artist's Talent").length, skipsOf(me, "Artist's Talent"));
}

// ───────────────────────────── Urza's Saga ─────────────────────────────
console.log('Urza\'s Saga — "I — This Saga gains \'{T}: Add {C}.\' / II — This Saga gains \'{2}, {T}: Create a 0/0 colorless Construct artifact creature token with \'This token gets +1/+1 for each artifact you control.\'\' / III — Search your library for an artifact card with mana cost {0} or {1}, put it onto the battlefield, then shuffle." (sacrificed after III)');
{
  const { t, g, put } = pod([["Urza's Saga x2", 'Sol Ring', 'Memnite', 'Thought Vessel', 'Gilded Lotus', 'Ornithopter'], ['Craw Wurm']]);
  const me = g[0];
  lands(me, put, 'Island', 3);
  t.active = me; me.phase = 'main1';
  // keep the {0}/{1} artifacts out of the library for the first Saga's chapter III
  const sol = put(me, 'Sol Ring', 'hand'), mem = put(me, 'Memnite', 'hand'), orn = put(me, 'Ornithopter', 'hand');
  const saga = put(me, "Urza's Saga");
  check('it enters with a lore counter: chapter I — it gains "{T}: Add {C}"', (saga.counters || {}).lore === 1 && (saga.gainedMana || []).length === 1 && me.sources().some(s => s.obj === saga && s.units.join() === 'C'), { c: saga.counters });
  check('…not yet the Construct ability', !(saga.gainedActs || []).length);
  me._lore(saga); t.run(); me.flush();
  const acts = saga.gainedActs || [];
  check('chapter II: it gains "{2}, {T}: Create a 0/0 Construct…", and keeps the mana ability', (saga.counters || {}).lore === 2 && acts.length === 1 && (saga.gainedMana || []).length === 1);
  const info = acts[0] && me.activatable(saga, acts[0]);
  check('…the Construct ability costs {2} and taps the Saga', info && (info.cost.generic || 0) === 2);
  if (info) { me.activate(saga, acts[0], info); me.flush(); t.run(); }
  const con = me.bf.find(o => o.def.name === 'Construct');
  check('…it makes a colorless Construct artifact creature token; with only itself as an artifact it is 1/1', con && con.isToken && con.def.types.has('artifact') && me.isCreature(con) && !(con.def.colors || []).length && pt(con) === '1/1', con && pt(con));
  check('…the Saga is tapped by it', saga.tapped === true);
  me.move(sol, 'battlefield'); me.flush();
  check('…"+1/+1 for each artifact you control": with Sol Ring too it is 2/2', pt(con) === '2/2', pt(con));
  saga.tapped = false;
  // chapter III with only {2}+ artifacts in the library: nothing fits
  const lib0 = me.you.library.filter(o => o.def.types.has('artifact')).map(o => o.def.name).sort();
  t.running = true; me._lore(saga); me.flush();
  check('chapter III on the stack: the Saga is still there (it waits for chapter III to leave the stack)', saga.zone === 'battlefield' && t.stack.some(it => it.ctx && it.ctx.sagaChapter === saga));
  me.sba();
  check('…state-based actions do not sacrifice it while chapter III is on the stack (714.4)', saga.zone === 'battlefield');
  t.running = false; t.run(); me.flush(); me.sba();
  check('library holds only Thought Vessel {2} and Gilded Lotus {5} as artifacts: chapter III finds neither ("mana cost {0} or {1}")', lib0.join() === 'Gilded Lotus,Thought Vessel' && !me.bf.some(o => o.def.name === 'Thought Vessel' || o.def.name === 'Gilded Lotus'), lib0);
  check('…and once chapter III has resolved the Saga is sacrificed at once (not at end of turn)', saga.zone === 'graveyard' && me.phase === 'main1');
  check('…its Construct stays', con.zone === 'battlefield');
  // second Saga: Memnite {0} in the library
  me.move(mem, 'library'); me.move(orn, 'graveyard');
  const s2 = put(me, "Urza's Saga");
  me._lore(s2); t.run(); me.flush(); me._lore(s2); t.run(); me.flush(); me.sba();
  check('chapter III with Memnite (mana cost {0}) in the library: Memnite is put onto the battlefield', mem.zone === 'battlefield', mem.zone);
  check('…the Construct grows with it (Construct, Sol Ring, Memnite: 3/3)', pt(con) === '3/3', pt(con));
  check('…and the second Saga is sacrificed too', s2.zone === 'graveyard');
  check('nothing skipped', !skipsOf(me, "Urza's Saga").length, skipsOf(me, "Urza's Saga"));
}

// ───────────────────────────── Path of Ancestry ─────────────────────────────
console.log('Path of Ancestry — "This land enters tapped. {T}: Add one mana of any color in your commander\'s color identity. When that mana is spent to cast a creature spell that shares a creature type with your commander, scry 1." (pod commander: Grizzly Bears, a green Bear)');
{
  const { t, g, put } = pod([['Path of Ancestry', 'Runeclaw Bear x2', 'Hill Giant', 'Universal Automaton', 'Divination'], ['Craw Wurm']]);
  const me = g[0];
  t.active = me; me.phase = 'main1';
  let scry = 0; me.pilot.keepOnTop = () => { scry++; return true; };
  const path = put(me, 'Path of Ancestry');
  check('it enters tapped', path.tapped === true);
  path.tapped = false;
  const src = me.sources().find(s => s.obj === path);
  check('{T}: one mana of a colour in the commander\'s identity (Grizzly Bears: green only)', src && src.units.join() === 'G', src && src.units);
  const others = lands(me, put, 'Forest', 1).concat(lands(me, put, 'Mountain', 4), lands(me, put, 'Island', 3));
  const only = (...keep) => { for (const o of me.bf) if (o.def.isLand) o.tapped = !keep.includes(o); };
  // 1. a Bear paid with Path's mana
  only(path, others[0]);
  let s0 = scry, r = cast(t, me, put, 'Runeclaw Bear');
  check('a creature spell sharing a type with the commander (Runeclaw Bear, a Bear) paid with Path\'s mana: scry 1', r.info && path.tapped && scry - s0 === 1, { tapped: path.tapped, scry: scry - s0 });
  // 2. the same Bear without Path's mana
  only(others[0], others[1]);
  s0 = scry; r = cast(t, me, put, 'Runeclaw Bear');
  check('the same kind of spell paid without Path\'s mana: no scry', r.info && !(r.o.paidWith || []).includes(path) && scry === s0, { info: !!r.info, scry: scry - s0 });
  // 3. a creature that shares no type (Hill Giant) using Path's mana
  only(path, others[1], others[2], others[3]);
  s0 = scry; r = cast(t, me, put, 'Hill Giant');
  check('a creature spell sharing no type (Hill Giant, a Giant) paid partly with Path\'s mana: no scry', r.info && path.tapped && scry === s0, { tapped: path.tapped, scry: scry - s0 });
  // 4. a changeling (every creature type, in every zone: 702.73a)
  only(path);
  s0 = scry; r = cast(t, me, put, 'Universal Automaton');
  check('a changeling (Universal Automaton) paid with Path\'s mana shares the Bear type: scry 1', r.info && path.tapped && scry - s0 === 1, { tapped: path.tapped, scry: scry - s0 });
  // 5. a noncreature spell
  only(path, others[5], others[6]);
  s0 = scry; r = cast(t, me, put, 'Divination');
  check('a noncreature spell (Divination) paid with Path\'s mana: no scry', r.info && path.tapped && scry === s0, { tapped: path.tapped, scry: scry - s0 });
  check('nothing skipped', !skipsOf(me, 'Path of Ancestry').length, skipsOf(me, 'Path of Ancestry'));
}


// ───────────────────────────── Manaform Hellkite ─────────────────────────────
console.log('Manaform Hellkite — "Whenever you cast a noncreature spell, create an X/X red Dragon Illusion creature token with flying and haste, where X is the amount of mana spent to cast that spell. Exile that token at the beginning of the next end step."');
{
  const { t, g, put } = pod([['Manaform Hellkite', 'Divination', 'Lightning Bolt', 'Hill Giant'], ['Lightning Bolt', 'Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 6); lands(me, put, 'Mountain', 6); lands(op, put, 'Mountain', 2);
  t.active = me; me.phase = 'main1';
  put(me, 'Manaform Hellkite');
  const dragons = () => me.bf.filter(o => o.isToken && o.def.name === 'Dragon Illusion');
  cast(t, me, put, 'Divination');
  let d = dragons();
  check('a noncreature spell with 3 mana spent (Divination): ONE 3/3 Dragon Illusion token', d.length === 1 && pt(d[0]) === '3/3', d.map(pt));
  check('…red, flying and haste, a Dragon Illusion creature', d[0] && (d[0].def.colors || []).join() === 'R' && me.hasKw(d[0], 'flying') && me.hasKw(d[0], 'haste') && me.isCreature(d[0]) && F.hasSub(me, d[0], 'dragon') && F.hasSub(me, d[0], 'illusion'));
  me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] });
  cast(t, me, put, 'Lightning Bolt', null, { noAny: true }); delete me.pilot.chooseAnyTarget;
  d = dragons();
  check('a 1-mana spell (Lightning Bolt): a 1/1 one, X counted per spell', d.length === 2 && d.map(pt).sort().join() === '1/1,3/3', d.map(pt));
  cast(t, me, put, 'Hill Giant');
  check('a creature spell (Hill Giant) makes none', dragons().length === 2);
  t.active = op; cast(t, op, put, 'Lightning Bolt', null, { keepActive: true }); t.active = me;
  check('an opponent\'s noncreature spell makes none ("you cast")', dragons().length === 2);
  const made = dragons();
  me.runAt(me.endStep); me.flush(); t.run(); me.flush();
  check('at the beginning of the next end step both tokens are exiled', made.every(o => o.zone !== 'battlefield') && !dragons().length, made.map(o => o.zone));
  check('nothing skipped', !skipsOf(me, 'Manaform Hellkite').length, skipsOf(me, 'Manaform Hellkite'));
}

// ───────────────────────────── Thopter Engineer ─────────────────────────────
console.log('Thopter Engineer — "When this creature enters, create a 1/1 colorless Thopter artifact creature token with flying. / Artifact creatures you control have haste."');
{
  const { t, g, put } = pod([['Thopter Engineer', 'Memnite', 'Hill Giant', 'Sol Ring'], ['Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 3); t.active = me; me.phase = 'main1';
  const mem = put(me, 'Memnite'), hg = put(me, 'Hill Giant'), ring = put(me, 'Sol Ring'), om = put(op, 'Memnite');
  mem.sick = true; hg.sick = true; om.sick = true;
  check('(before) Memnite has no haste', !me.hasKw(mem, 'haste'));
  const r = cast(t, me, put, 'Thopter Engineer');
  const th = me.bf.filter(o => o.isToken && o.def.name === 'Thopter');
  check('it enters: one 1/1 colorless Thopter artifact creature token with flying', th.length === 1 && pt(th[0]) === '1/1' && !(th[0].def.colors || []).length && th[0].def.types.has('artifact') && me.isCreature(th[0]) && me.hasKw(th[0], 'flying'), th.map(pt));
  check('artifact creatures you control have haste: the Thopter and Memnite', me.hasKw(th[0], 'haste') && me.hasKw(mem, 'haste'));
  check('…not a non-artifact creature (Hill Giant), not a noncreature artifact (Sol Ring), not Thopter Engineer itself', !me.hasKw(hg, 'haste') && !me.hasKw(ring, 'haste') && !me.hasKw(r.o, 'haste'));
  check('…not an opponent\'s artifact creature', !op.hasKw(om, 'haste'));
  me.move(r.o, 'graveyard'); me.flush();
  check('Thopter Engineer gone: Memnite loses haste', !me.hasKw(mem, 'haste'));
  check('nothing skipped', !skipsOf(me, 'Thopter Engineer').length, skipsOf(me, 'Thopter Engineer'));
}


console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
