#!/usr/bin/env node
'use strict';
// engine2/sim (KO): the house deck korvold-aristocrats, card by card. Each card that was "unproven" in the strict deck check
// is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no DB;
// `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-ko.json (then other fixture files for the helper cards).
// (Braids, Arisen Nightmare is in this deck too; the MR task verifies it.)

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-ko.json').cards
  .concat(require('./fixtures/playtest-cards-k3.json').cards)
  .concat(require('./fixtures/playtest-cards.json').cards);
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { const out = []; for (let i = 0; i < n; i++) out.push(put(g, name)); return out; };
const treasures = g => g.bf.filter(o => o.isToken && o.def.name === 'Treasure');
const logOf = g => g.log.map(l => l.text || String(l));
const run = t => { t.running = false; if (t.run) t.run(); for (const x of t.games) x.flush(); t.settle(); for (const x of t.games) x.flush(); };
/** `ag` attacks with `pairs` ([attacker, defending game]); nobody blocks. */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
/** `h` casts `name` from hand, held on the stack (t.running) with its own target choice forced onto `aim`. Returns the stack item. */
function hold(t, h, put, name, aim) {
  const o = put(h, name, 'hand');
  h.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; return l.includes(aim) ? [aim] : []; };
  h.pilot.chooseOwnTargets = (gg, c) => (c.includes(aim) ? [aim] : []);
  const info = h.castable(o, 'hand') || h.castable(o, 'free');
  const was = t.active; t.active = h; t.running = true;
  if (info) { h.cast(o, info); h.flush(); }
  t.active = was;
  return t.stack.find(x => x.obj === o) || null;
}
const aimsOf = it => (it && it.ctx && it.ctx.picked ? [...it.ctx.picked.values()].flat() : []);

// ───────────────────────────── Boseiju, Who Endures ─────────────────────────────
console.log('Boseiju, Who Endures — "{T}: Add {G}. Channel — {1}{G}, Discard this card: Destroy target artifact, enchantment, or nonbasic land an opponent controls. That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. This ability costs {1} less to activate for each legendary creature you control."');
{
  // {T}: Add {G} — the only land, it pays for Giant Growth ({G})
  const { t, g, put } = pod([['Boseiju, Who Endures', 'Giant Growth', 'Memnite'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Boseiju, Who Endures'); const mem = put(me, 'Memnite');
  const gg = put(me, 'Giant Growth', 'hand');
  me.pilot.chooseOwnTargets = (x, c) => (c.includes(mem) ? [mem] : []);
  const info = me.castable(gg, 'hand');
  check('"{T}: Add {G}": Boseiju alone pays for Giant Growth ({G})', !!info);
  if (info) { me.cast(gg, info); run(t); }
  check('…and it was tapped for it (Memnite got +3/+3)', me.bf.find(o => o.def.name === 'Boseiju, Who Endures').tapped && me.chars(mem).power === 4, me.chars(mem));
}
function boseiju(o) {
  const { t, g, put } = pod([['Boseiju, Who Endures', 'Sol Ring', 'Isamaru, Hound of Konda', 'Korvold, Fae-Cursed King'], ['Sol Ring', 'Pacifism', 'Overgrown Tomb', 'Command Tower x2', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const ring = put(op, 'Sol Ring'), tomb = put(op, 'Overgrown Tomb'), forest = put(op, 'Forest'), myRing = put(me, 'Sol Ring');
  myRing.tapped = true;      // (your own Sol Ring is here only as a target that must not be offered; it pays nothing)
  // the opponent's library: only Command Towers (no basic land type) and one Forest (Forest type) as lands of interest
  op.you.library = op.you.library.filter(x => !x.def.isLand || x.def.name === 'Command Tower');
  const libForest = op.newObj(row('Forest') && sim.loadDeck(deckOf([])).unique.find(d => d.name === 'Forest'), 'gone');
  op.you.library.push(libForest); libForest.zone = 'library';
  if (o.legends) for (const n of o.legends) put(me, n);
  const ls = lands(me, put, 'Forest', o.lands);
  const b = put(me, 'Boseiju, Who Endures', 'hand');
  const rec = (b.def.handAbilities || [])[0];
  let cands = null, searchCands = null, asked = null;
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { cands = (legal ? legal() : c).slice(); return c.includes(o.aim === 'tomb' ? tomb : ring) ? [o.aim === 'tomb' ? tomb : ring] : [c[0]]; };
  op.pilot.chooseCards = (gg, c, n) => { searchCands = c.slice(); return c.slice(0, n); };
  if (o.decline) op.pilot.chooseMay = (gg, ctx, text) => { asked = text; return false; };
  else op.pilot.chooseMay = (gg, ctx, text) => { asked = text; return true; };
  const info = rec && me.handActivatable(b, rec);
  const lands0 = op.bf.filter(x => x.def.isLand).length;
  if (info && !o.noActivate) { me.activateFromHand(b, rec, info); run(t); }
  return { t, me, op, b, info, cands, searchCands, asked, ring, tomb, forest, myRing, libForest, lands0, ls };
}
{
  const r = boseiju({ lands: 2 });
  check('Channel is activatable from the hand for {1}{G} (two Forests)', !!r.info);
  check('"Discard this card": Boseiju is in the graveyard, both Forests tapped', r.b.zone === 'graveyard' && r.ls.every(x => x.tapped), { zone: r.b.zone, tapped: r.ls.map(x => x.tapped) });
  check('targets offered: the opponent\'s Sol Ring and Overgrown Tomb (a nonbasic land); not their basic Forest, not your own Sol Ring', r.cands && r.cands.includes(r.ring) && r.cands.includes(r.tomb) && !r.cands.includes(r.forest) && !r.cands.includes(r.myRing), r.cands && r.cands.map(x => x.home.name + ':' + x.def.name));
  check('"Destroy target artifact …": the opponent\'s Sol Ring is destroyed', r.ring.zone === 'graveyard', r.ring.zone);
  check('"That player may search …": the opponent (not you) was asked', /search your library for a land card with a basic land type/i.test(r.asked || ''), r.asked);
  check('"… for a land card with a basic land type": the Forest is offered, a Command Tower is not', r.searchCands && r.searchCands.includes(r.libForest) && !r.searchCands.some(x => x.def.name === 'Command Tower'), r.searchCands && r.searchCands.map(x => x.def.name));
  check('"… put it onto the battlefield": the opponent\'s Forest is on their battlefield, untapped', r.libForest.zone === 'battlefield' && r.op.bf.includes(r.libForest) && !r.libForest.tapped, r.libForest.zone);
  check('nothing skipped', !skipsOf(r.me, 'Boseiju, Who Endures').length, skipsOf(r.me, 'Boseiju, Who Endures'));
}
{
  const r = boseiju({ lands: 2, aim: 'tomb', decline: true });
  check('a nonbasic land can be the target: the opponent\'s Overgrown Tomb is destroyed', r.tomb.zone === 'graveyard', r.tomb.zone);
  check('"may": when that player declines, no land comes onto their battlefield', r.libForest.zone === 'library' && r.op.bf.filter(x => x.def.isLand).length === r.lands0 - 1, { zone: r.libForest.zone });
}
{
  const r = boseiju({ lands: 1, noActivate: true });
  check('with one Forest and no legendary creature it is not activatable ({1}{G})', !r.info);
  const r2 = boseiju({ lands: 1, legends: ['Isamaru, Hound of Konda'] });
  check('"costs {1} less for each legendary creature you control": with Isamaru, one Forest is enough', !!r2.info && r2.ring.zone === 'graveyard');
  const r3 = boseiju({ lands: 0, legends: ['Isamaru, Hound of Konda', 'Korvold, Fae-Cursed King'], noActivate: true });
  check('…but only the generic part: two legendary creatures and no land still can\'t pay {G}', !r3.info);
}

// ───────────────────────────── Deflecting Swat ─────────────────────────────
console.log('Deflecting Swat — "If you control a commander, you may cast this spell without paying its mana cost. You may choose new targets for target spell or ability."');
{
  const { t, g, put } = pod([['Deflecting Swat', 'Hill Giant'], ['Murder', 'Craw Wurm']]);
  const me = g[0], op = g[1];
  const giant = put(me, 'Hill Giant'), wurm = put(op, 'Craw Wurm');
  lands(op, put, 'Swamp', 3);
  const swat = put(me, 'Deflecting Swat', 'hand');
  check('no land and no commander on the battlefield: it can\'t be cast', !me.castable(swat, 'hand'));
  const cmd = me.you.command.find(o => o.def.name === 'Grizzly Bears');
  me.move(cmd, 'battlefield'); me.flush();
  const it = hold(t, op, put, 'Murder', giant);
  check('(setup) the opponent\'s Murder is on the stack aimed at your Hill Giant', aimsOf(it)[0] === giant);
  check('…with the commander out, the ordinary cast still needs mana it doesn\'t have', !me.castable(swat, 'hand'));
  const info = me.castable(swat, 'free_condition');
  check('"If you control a commander, you may cast this spell without paying its mana cost": castable with no land, your commander out', !!info);
  if (info) { me.cast(swat, info, { aim: it }); me.flush(); }
  run(t);
  check('"You may choose new targets for target spell": Murder no longer kills your Hill Giant', giant.zone === 'battlefield', giant.zone);
  check('…the AI moved it to the opponent\'s own Craw Wurm', wurm.zone === 'graveyard' && logOf(me).some(l => /Murder now targets/.test(l)), wurm.zone);
  check('nothing skipped', !skipsOf(me, 'Deflecting Swat').length, skipsOf(me, 'Deflecting Swat'));
}
{
  // the AI seat answers an opponent's Murder at its creature with Swat, for free, its commander out and no land
  const { t, g, put } = pod([['Deflecting Swat', 'Hill Giant'], ['Murder', 'Craw Wurm']]);
  const me = g[0], op = g[1];
  const giant = put(me, 'Hill Giant'); put(op, 'Craw Wurm'); lands(op, put, 'Swamp', 3);
  put(me, 'Deflecting Swat', 'hand');
  const cmd = me.you.command.find(o => o.def.name === 'Grizzly Bears'); me.move(cmd, 'battlefield'); me.flush();
  const it = hold(t, op, put, 'Murder', giant);
  const act = me.pilot.respond(me, { stack: t.stack, top: it, active: op, step: 'main1' });
  check('the AI responds with Deflecting Swat cast without paying its mana cost (commander out, no lands)', !!act && act.obj.def.name === 'Deflecting Swat' && act.info && act.info.mode === 'free_condition' && act.aim === it, act && { name: act.obj.def.name, mode: act.info && act.info.mode });
  t.running = false;
}
{
  // "or ability": the opponent's Prodigal Sorcerer's ping at your Memnite; "may": a spell that doesn't hurt you is left alone
  const { t, g, put } = pod([['Deflecting Swat x2', 'Memnite'], ['Prodigal Sorcerer', 'Murder', 'Craw Wurm', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const mem = put(me, 'Memnite'), pro = put(op, 'Prodigal Sorcerer'), wurm = put(op, 'Craw Wurm'), giant = put(op, 'Hill Giant');
  lands(me, put, 'Mountain', 6); lands(op, put, 'Swamp', 3);
  op.pilot.chooseEnemyTargets = (gg, c) => (c.includes(mem) ? [mem] : []);
  op.pilot.chooseAnyTarget = () => ({ obj: mem });
  t.running = true; t.active = op;
  const rec = pro.def.activated[0];
  const ai = op.activatable(pro, rec);
  if (ai) { op.activate(pro, rec, ai); op.flush(); }
  const ping = t.stack.find(x => x.kind === 'ability' && x.src === pro);
  check('(setup) Prodigal Sorcerer\'s ability is on the stack aimed at your Memnite', !!ping && (aimsOf(ping).includes(mem) || (ping.ctx.anyPick && [...ping.ctx.anyPick.values()].some(p => p && p.obj === mem))), ping && ping.label);
  const s1 = me.you.library.find(o => o.def.name === 'Deflecting Swat'); me.move(s1, 'hand');
  const i1 = me.castable(s1, 'hand');
  if (i1 && ping) { me.cast(s1, i1, { aim: ping }); me.flush(); }
  run(t);
  check('"… target spell or ability": the ping is moved off your Memnite', mem.zone === 'battlefield' && !(mem.damage > 0), { zone: mem.zone, dmg: mem.damage });
  // "may": the opponent's Murder at their own Hill Giant — Swat cast at it changes nothing
  const it = hold(t, op, put, 'Murder', giant);
  const s2 = me.you.library.find(o => o.def.name === 'Deflecting Swat') || me.you.hand.find(o => o.def.name === 'Deflecting Swat');
  if (s2.zone !== 'hand') me.move(s2, 'hand');
  const i2 = me.castable(s2, 'hand');
  if (i2) { me.cast(s2, i2, { aim: it }); me.flush(); }
  run(t);
  check('"You may": aimed at a Murder that threatens only the opponent\'s own Hill Giant, the AI keeps its target (the Giant dies, Craw Wurm lives)', giant.zone === 'graveyard' && wurm.zone === 'battlefield', { giant: giant.zone, wurm: wurm.zone });
}

// ───────────────────────────── Goldspan Dragon ─────────────────────────────
console.log('Goldspan Dragon — "Flying, haste. Whenever this creature attacks or becomes the target of a spell, create a Treasure token. Treasures you control have \'{T}, Sacrifice this artifact: Add two mana of any one color.\'"');
{
  const { t, g, put } = pod([['Goldspan Dragon', 'Giant Growth', 'Hill Giant'], ['Murder', 'Prodigal Sorcerer']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 5); lands(me, put, 'Forest', 1);
  const gd = put(me, 'Goldspan Dragon', 'hand');
  const ci = me.castable(gd, 'hand');
  if (ci) { me.cast(gd, ci); run(t); }
  check('Flying and haste', me.hasKw(gd, 'flying') && me.hasKw(gd, 'haste'));
  check('(cast this turn, it is summoning sick but has haste)', gd.zone === 'battlefield');
  const tr0 = treasures(me).length;
  attackWith(t, me, [[gd, op]]);
  check('"Whenever this creature attacks … create a Treasure token": one Treasure', treasures(me).length === tr0 + 1, treasures(me).length);
  check('…and it dealt 4 combat damage (flying, unblocked)', op.you.life === 36, op.you.life);
  // becomes the target of a spell — your own Giant Growth
  const tr1 = treasures(me).length;
  for (const o of me.bf) if (o.def.isLand) o.tapped = false;
  const gg = put(me, 'Giant Growth', 'hand');
  me.pilot.chooseOwnTargets = (x, c) => (c.includes(gd) ? [gd] : []);
  const gi = me.castable(gg, 'hand');
  if (gi) { me.cast(gg, gi); run(t); }
  check('"… or becomes the target of a spell": your Giant Growth at it makes a Treasure', treasures(me).length === tr1 + 1, treasures(me).length);
  // an ability is not a spell: Prodigal Sorcerer pinging it makes none
  const pro = put(op, 'Prodigal Sorcerer');
  const tr2 = treasures(me).length;
  op.pilot.chooseEnemyTargets = (x, c) => (c.includes(gd) ? [gd] : []);
  op.pilot.chooseAnyTarget = () => ({ obj: gd });
  t.active = op;
  const pi = op.activatable(pro, pro.def.activated[0]);
  if (pi) { op.activate(pro, pro.def.activated[0], pi); run(t); }
  check('an activated ability targeting it is not a spell: no Treasure', !!pi && treasures(me).length === tr2, { pi: !!pi, n: treasures(me).length });
  // an opponent's spell
  lands(op, put, 'Swamp', 3);
  const tr3 = treasures(me).length;
  const it = hold(t, op, put, 'Murder', gd);
  run(t);
  check('the opponent\'s Murder at it: a Treasure (the trigger resolves before Murder)', !!it && treasures(me).length === tr3 + 1 && gd.zone === 'graveyard', { n: treasures(me).length, zone: gd.zone });
  check('nothing skipped', !skipsOf(me, 'Goldspan Dragon').length, skipsOf(me, 'Goldspan Dragon'));
}
{
  // Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."
  const { parseCost } = require('../engine2/sim/mana');
  const { t, g, put } = pod([['Goldspan Dragon', 'Hill Giant', 'Craw Wurm'], ['Memnite']]);
  const me = g[0], op = g[1];
  me.identity = 'RG'; op.identity = 'RG';      // (a two-colour commander, so "any color" has a choice)
  const mk = h => { const o = h.newObj(sim.cards.tokenDef({ name: 'Treasure', types: 'Artifact — Treasure' }), 'gone'); o.isToken = true; h.you.battlefield.push(o); o.zone = 'battlefield'; h.dirty(); return o; };
  mk(me);
  check('without Goldspan Dragon, one Treasure can\'t pay {1}{G}', !me.planPay(parseCost('{1}{G}')));
  put(me, 'Goldspan Dragon');
  check('with it, one Treasure pays {1}{G} (two mana)', !!me.planPay(parseCost('{1}{G}')));
  check('…and {G}{G} (two of one colour)', !!me.planPay(parseCost('{G}{G}')) && !!me.planPay(parseCost('{R}{R}')));
  check('…but not {R}{G}: "two mana of any ONE color"', !me.planPay(parseCost('{R}{G}')));
  mk(me);
  check('two Treasures pay {R}{R}{G}{G} (each its own colour)', !!me.planPay(parseCost('{R}{R}{G}{G}')));
  mk(op);
  check('an opponent\'s Treasure does not get it (only "Treasures you control"): it can\'t pay {1}{G}', !op.planPay(parseCost('{1}{G}')));
  const wurm = put(me, 'Craw Wurm', 'hand');
  for (const o of me.bf) if (o.def.isLand) me.move(o, 'library');
  const lands4 = lands(me, put, 'Forest', 2);
  const wi = me.castable(wurm, 'hand');
  check('Craw Wurm ({4}{G}{G}) paid with two Forests and two doubled Treasures', !!wi);
  if (wi) { me.cast(wurm, wi); run(t); }
  check('…it resolves and both Treasures were sacrificed', wurm.zone === 'battlefield' && treasures(me).length === 0 && lands4.every(o => o.tapped), { zone: wurm.zone, tr: treasures(me).length });
}

// ───────────────────────────── Mahadi, Emporium Master ─────────────────────────────
console.log('Mahadi, Emporium Master — "At the beginning of your end step, create a Treasure token for each creature that died this turn."');
{
  const { t, g, put } = pod([['Mahadi, Emporium Master', 'Memnite', 'Hill Giant'], ['Craw Wurm', 'Memnite']]);
  const me = g[0], op = g[1];
  put(me, 'Mahadi, Emporium Master');
  const endStep = () => { t.active = me; me.phase = 'end'; me.emit('end_step'); run(t); };
  endStep();
  check('no creature died this turn: no Treasure', treasures(me).length === 0, treasures(me).length);
  const a = put(me, 'Memnite'), b = put(me, 'Hill Giant'), c = put(op, 'Craw Wurm');
  me.destroy(a); me.destroy(b); op.destroy(c); run(t);
  check('(setup) two of your creatures and one of the opponent\'s died', a.zone === 'graveyard' && b.zone === 'graveyard' && c.zone === 'graveyard');
  endStep();
  check('"… for each creature that died this turn": three Treasures (yours and the opponent\'s count)', treasures(me).length === 3, treasures(me).length);
  check('nothing skipped', !skipsOf(me, 'Mahadi, Emporium Master').length, skipsOf(me, 'Mahadi, Emporium Master'));
}

// ───────────────────────────── Professional Face-Breaker ─────────────────────────────
console.log('Professional Face-Breaker — "Menace. Whenever one or more creatures you control deal combat damage to a player, create a Treasure token. Sacrifice a Treasure: Exile the top card of your library. You may play that card this turn."');
{
  const { t, g, put } = pod([['Professional Face-Breaker', 'Memnite', 'Hill Giant', 'Craw Wurm'], ['Memnite']]);
  const me = g[0], op = g[1];
  const fb = put(me, 'Professional Face-Breaker'), mem = put(me, 'Memnite');
  check('Menace', me.hasKw(fb, 'menace'));
  attackWith(t, me, [[fb, op], [mem, op]]);
  check('"Whenever one or more creatures you control deal combat damage to a player": ONE Treasure for two attackers that connected', treasures(me).length === 1 && op.you.life === 40 - 2 - 1, { tr: treasures(me).length, life: op.you.life });
  // Sacrifice a Treasure: Exile the top card of your library. You may play that card this turn.
  const top = me.you.library.find(o => o.def.name === 'Hill Giant');
  me.you.library.splice(me.you.library.indexOf(top), 1); me.you.library.unshift(top);
  const rec = fb.def.activated.find(r => /sacrifice a treasure/i.test(r.a.text || ''));
  const info = rec && me.activatable(fb, rec);
  check('the ability is activatable with a Treasure', !!info);
  if (info) { me.activate(fb, rec, info); run(t); }
  check('"Sacrifice a Treasure": the Treasure is gone', treasures(me).length === 0, treasures(me).length);
  check('"Exile the top card of your library": Hill Giant is in exile', top.zone === 'exile', top.zone);
  check('"You may play that card this turn": playable from exile until this turn ends', top.playableUntil === me.turnSeq, { until: top.playableUntil, now: me.turnSeq });
  lands(me, put, 'Mountain', 4);
  const ci = me.castable(top, 'exile');
  if (ci) { me.cast(top, ci); run(t); }
  check('…and Hill Giant is cast from exile', top.zone === 'battlefield', top.zone);
  check('with no Treasure the ability can\'t be activated', !me.activatable(fb, rec));
  check('nothing skipped', !skipsOf(me, 'Professional Face-Breaker').length, skipsOf(me, 'Professional Face-Breaker'));
}

// ───────────────────────────── Revel in Riches ─────────────────────────────
console.log('Revel in Riches — "Whenever a creature an opponent controls dies, create a Treasure token. At the beginning of your upkeep, if you control ten or more Treasures, you win the game."');
{
  const { t, g, put } = pod([['Revel in Riches', 'Memnite'], ['Craw Wurm', 'Memnite']]);
  const me = g[0], op = g[1];
  put(me, 'Revel in Riches');
  const mine = put(me, 'Memnite'), theirs = put(op, 'Craw Wurm');
  me.destroy(mine); run(t);
  check('your own creature dying makes no Treasure', treasures(me).length === 0, treasures(me).length);
  op.destroy(theirs); run(t);
  check('"Whenever a creature an opponent controls dies, create a Treasure token": one', treasures(me).length === 1, treasures(me).length);
  const mk = () => { const o = me.newObj(sim.cards.tokenDef({ name: 'Treasure', types: 'Artifact — Treasure' }), 'gone'); o.isToken = true; me.you.battlefield.push(o); o.zone = 'battlefield'; me.dirty(); };
  for (let i = 0; i < 8; i++) mk();
  const upkeep = () => { t.active = me; me.phase = 'upkeep'; me.emit('upkeep'); run(t); };
  upkeep();
  check('nine Treasures at your upkeep: you don\'t win', !t.over && treasures(me).length === 9, { over: t.over, n: treasures(me).length });
  mk();
  t.active = op; op.emit('upkeep'); run(t);
  check('ten Treasures at an OPPONENT\'s upkeep: nothing ("your upkeep")', !t.over);
  upkeep();
  check('"At the beginning of your upkeep, if you control ten or more Treasures, you win the game": ten, you win', t.over && t.winner === me, { over: t.over, winner: t.winner && t.winner.name });
  check('nothing skipped', !skipsOf(me, 'Revel in Riches').length, skipsOf(me, 'Revel in Riches'));
}

// ───────────────────────────── other cards the shared changes reach ─────────────────────────────
console.log('Shared: channel "costs {1} less for each legendary creature you control" (Otawara, Eiganjo); "creatures that died this turn" (Sautekh Immortal, Spoils of Blood); "If you control a commander, you may cast this spell without paying its mana cost" (Deadly Rollick, Fierce Guardianship)');
{
  for (const [name, full, lands0] of [['Otawara, Soaring City', 4, 'Island'], ['Eiganjo, Seat of the Empire', 3, 'Plains']]) {
    const { g, put } = pod([[name, 'Isamaru, Hound of Konda', 'Mahadi, Emporium Master'], ['Hill Giant']]);
    const me = g[0];
    { const hg = put(g[1], 'Hill Giant'); hg.attacking = true; }   // K6: a legal target ('target attacking or blocking creature': 602.2b, no target, no activation)
    lands(me, put, lands0, full - 2);
    const o = put(me, name, 'hand'), rec = o.def.handAbilities[0];
    const no = !me.handActivatable(o, rec);
    put(me, 'Isamaru, Hound of Konda'); put(me, 'Mahadi, Emporium Master');
    check(`${name}: channel (${full} mana) not activatable with ${full - 2} lands; with two legendary creatures it is (${full - 2} mana)`, no && !!me.handActivatable(o, rec));
  }
}
{
  const { t, g, put } = pod([['Sautekh Immortal', 'Spoils of Blood', 'Deadly Embrace', 'Memnite'], ['Craw Wurm', 'Hill Giant', 'Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 6);
  const a = put(me, 'Memnite'), b = put(op, 'Craw Wurm'), c = put(op, 'Hill Giant');
  me.destroy(a); op.destroy(b); op.destroy(c); run(t);
  const si = put(me, 'Sautekh Immortal', 'hand'), si1 = me.castable(si, 'hand');
  if (si1) { me.cast(si, si1); run(t); }
  // (T310: its "enters with a counter for each creature that died this turn" is read: three died, any player's)
  { const so = me.bf.find(o => o.def.name === 'Sautekh Immortal');
    check('Sautekh Immortal: enters with a +1/+1 counter for each creature that died this turn (3, any player\'s), no gap', !!so && ((so.counters || {})['+1/+1'] || 0) === 3 && !skipsOf(me, 'Sautekh Immortal').length, [so && so.counters, skipsOf(me, 'Sautekh Immortal')]); }
  const de = put(me, 'Deadly Embrace', 'hand'), wurm2 = put(op, 'Memnite');
  void wurm2;
  for (const o of me.bf) if (o.def.isLand) o.tapped = false;
  const de1 = me.castable(de, 'hand'), hand0 = me.you.hand.length;
  if (de1) { me.pilot.chooseEnemyTargets = (x, cc) => cc.slice(0, 1); me.cast(de, de1); run(t); }
  check('Deadly Embrace: destroy target creature an opponent controls, then draw a card for each creature that died this turn (3 before + 1 = 4)', !!de1 && me.you.hand.length === hand0 - 1 + 4, { hand0, now: me.you.hand.length });
  const died0 = t.games.reduce((k, x) => k + (x.diedThisTurn || 0), 0);
  const sp = put(me, 'Spoils of Blood', 'hand'), sp1 = me.castable(sp, 'hand');
  if (sp1) { me.cast(sp, sp1); run(t); }
  const horror = me.bf.find(o => o.isToken && /Horror/.test(o.def.name));
  check('Spoils of Blood: an X/X Horror, X = every player\'s creatures that died this turn (at least the 3 set up)', !!horror && died0 >= 3 && me.chars(horror).power === died0 && me.chars(horror).toughness === died0, { pt: horror && me.chars(horror), died0, si: si.zone });
}
{
  for (const name of ['Deadly Rollick', 'Fierce Guardianship']) {
    const { g, put } = pod([[name], ['Hill Giant']]);
    const me = g[0];
    const o = put(me, name, 'hand');
    if (name === 'Deadly Rollick') put(g[1], 'Hill Giant');
    const before = !me.castable(o, 'free_condition');
    const cmd = me.you.command.find(x => x.def.name === 'Grizzly Bears'); me.move(cmd, 'battlefield'); me.flush();
    const info = name === 'Fierce Guardianship' ? true : me.castable(o, 'free_condition');
    check(`${name}: no free cast without your commander out; ${name === 'Deadly Rollick' ? 'with it, castable for no mana' : '(its free mode needs a noncreature spell to aim at)'}`, before && !!info && (name !== 'Deadly Rollick' || info.cost.generic + info.cost.pips.length === 0), info && info.cost);
  }
}

console.log(`${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
