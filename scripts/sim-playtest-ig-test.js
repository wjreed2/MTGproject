#!/usr/bin/env node
'use strict';
// engine2/sim (IG): the owner's Ingris Stingerquill deck, card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-ig.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-ig.json').cards.concat(require('./fixtures/playtest-cards.json').cards, require('./fixtures/playtest-cards-jy.json').cards, require('./fixtures/playtest-cards-h1.json').cards);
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
  const o = put(g, name, 'hand');
  const was = t.active; if (!(o2 && o2.keepActive)) t.active = g;
  const info = g.castable(o, 'hand'), lib = g.you.library.length;
  if (info) { g.cast(o, info); g.flush(); if (t.run) t.run(); for (const x of t.games) x.flush(); }
  t.active = was;
  return { o, info, seen, drew: lib - g.you.library.length };
}
const names = l => (l || []).map(o => o.def.name).sort();
console.log('module: IG (Ingris deck)');
const pushes = t => { const seen = []; const p0 = t.push.bind(t); t.push = it => { seen.push(it); return p0(it); }; return seen; };
const resolveAll = (t, g) => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
const toTop = (g, name) => { const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };

// ───────────────────────────── Aclazotz, Deepest Betrayal // Temple of the Dead ─────────────────────────────
console.log('Aclazotz, Deepest Betrayal // Temple of the Dead');
{
  const { t, g, put } = pod([['Aclazotz, Deepest Betrayal', 'Hill Giant'], ['Craw Wurm', 'Forest x3'], ['Hill Giant']]);
  const me = g[0], op = g[1], op2 = g[2];
  lands(me, put, 'Swamp', 6);
  const a = put(me, 'Aclazotz, Deepest Betrayal');
  check('"Flying, lifelink": a 4/4 with both', pt(a) === '4/4' && me.hasKw(a, 'flying') && me.hasKw(a, 'lifelink'), pt(a));
  for (const x of [op, op2]) for (const o of x.you.hand.slice()) x.move(o, 'library');
  const forest = put(op, 'Forest', 'hand');
  const h0 = me.you.hand.length, l0 = me.you.life;
  attackWith(t, me, [[a, op]]);
  check('"Whenever Aclazotz attacks, each opponent discards a card": the opponent with a card discards it', forest.zone === 'graveyard' && op.you.hand.length === 0, forest.zone);
  check('"For each opponent who can\'t, you draw a card": the opponent with an empty hand could not — one card drawn', me.you.hand.length - h0 === 1, me.you.hand.length - h0);
  check('"Whenever an opponent discards a land card, create a 1/1 black Bat creature token with flying"', tokens(me, 'Bat').length === 1 && pt(tokens(me, 'Bat')[0]) === '1/1' && me.hasKw(tokens(me, 'Bat')[0], 'flying') && (tokens(me, 'Bat')[0].def.colors || []).join() === 'B', tokens(me).map(o => o.def.name));
  check('lifelink: its 4 combat damage gains 4 life', me.you.life === l0 + 4 && op.you.life === 36, [me.you.life, op.you.life]);
  // a nonland discard makes no Bat
  const wurm = put(op, 'Craw Wurm', 'hand'); a.tapped = false;
  attackWith(t, me, [[a, op2]]);
  check('…a nonland card discarded (Craw Wurm): no Bat', wurm.zone === 'graveyard' && tokens(me, 'Bat').length === 1, tokens(me, 'Bat').length);
  me.destroy(a); resolveAll(t, me);
  check('"When Aclazotz dies, return it to the battlefield tapped and transformed": Temple of the Dead, tapped, a land, not a creature', a.zone === 'battlefield' && !!a.frontDef && a.def.name === 'Temple of the Dead' && a.tapped && !me.isCreature(a) && me.isLandObj(a), { z: a.zone, n: a.def.name, t: a.tapped });
  a.tapped = false;
  const mana = a.def.manaAbilities.length;
  check('Temple of the Dead: "{T}: Add {B}"', mana === 1 && /Add \{B\}/.test(a.def.manaAbilities[0].a.text), mana);
  const tr = a.def.activated.find(r => /Transform/.test(r.a.text));
  for (const x of g) while (x.you.hand.length < 2) x.move(x.you.library[0], 'hand');
  t.active = me; me.phase = 'main1';
  check('"Activate only if a player has one or fewer cards in hand": every hand has two — it cannot be activated', !me.activatable(a, tr), g.map(x => x.you.hand.length));
  op2.move(op2.you.hand[0], 'library');
  me.phase = 'main1'; t.active = op;
  check('"…and only as a sorcery": not on an opponent\'s turn', !me.activatable(a, tr));
  t.active = me;
  const info = me.activatable(a, tr);
  check('an opponent has one card: it can be activated in your main phase', !!info);
  if (info) { me.activate(a, tr, info); resolveAll(t, me); }
  check('"{2}{B}, {T}: Transform this land": Aclazotz again (a 4/4 creature)', !a.frontDef && me.isCreature(a) && pt(a) === '4/4', a.def.name);
  check('nothing flagged', !skipsOf(me, a.def.name).length, skipsOf(me, a.def.name));
}

// ───────────────────────────── Blackbloom Rogue // Blackbloom Bog ─────────────────────────────
console.log('Blackbloom Rogue // Blackbloom Bog');
{
  const { t, g, put } = pod([['Blackbloom Rogue', 'Hill Giant'], ['Craw Wurm'], ['Hill Giant']]);
  const me = g[0], op = g[1], op2 = g[2];
  const r = put(me, 'Blackbloom Rogue');
  check('"Menace": a 2/2 with menace', pt(r) === '2/2' && me.hasKw(r, 'menace'), pt(r));
  for (let i = 0; i < 9; i++) me.move(me.you.library[0], 'graveyard');
  for (let i = 0; i < 7; i++) op.move(op.you.library[0], 'graveyard');
  for (let i = 0; i < 7; i++) op2.move(op2.you.library[0], 'graveyard');
  me.dirty();
  check('"+3/+0 as long as an opponent has eight or more cards in their graveyard": your own nine and two opponents with seven each — still 2/2', pt(r) === '2/2', pt(r));
  op2.move(op2.you.library[0], 'graveyard'); me.dirty();
  check('one opponent reaches eight: 5/2', pt(r) === '5/2', pt(r));
  op2.move(op2.you.graveyard[0], 'library'); me.dirty();
  check('back to seven: 2/2 again', pt(r) === '2/2', pt(r));
  const { g: g2, put: put2 } = pod([['Blackbloom Rogue'], ['Craw Wurm']]);
  const bog = put2(g2[0], 'Blackbloom Rogue', 'hand'); const info = g2[0].castable(bog, 'back');
  check('Blackbloom Bog (the back face) can be played as a land', !!info || !!(g2[0].playLand && bog.def.backDef && bog.def.backDef.isLand), !!info);
  const bd = bog.def.backDef; g2[0].phase = 'main1'; g2[0].playLand(bog, { back: true });
  check('played as Blackbloom Bog: it enters tapped', bog.zone === 'battlefield' && bog.def.name === 'Blackbloom Bog' && bog.tapped === true, { z: bog.zone, t: bog.tapped });
  check('Blackbloom Bog: "This land enters tapped. {T}: Add {B}." (the back face\'s printed text and mana ability)', !!bd && /this land enters tapped/i.test((bd.faceText || '') + (bd.text || '')) && bd.manaAbilities.length === 1, bd && bd.faceText);
}

// ───────────────────────────── Bloodline Recollector // Ancestral Craving ─────────────────────────────
console.log('Bloodline Recollector // Ancestral Craving — prepared');
{
  const { t, g, put } = pod([['Bloodline Recollector', 'Memnite x4', 'Hill Giant'], ['Craw Wurm', 'Memnite x3']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 4);
  const br = put(me, 'Bloodline Recollector');
  const ms = me.you.library.filter(o => o.def.name === 'Memnite'), om = op.you.library.filter(o => o.def.name === 'Memnite');
  for (const m of ms.slice(0, 2)) { me.move(m, 'battlefield'); me.move(m, 'graveyard'); }
  t.active = me; me.emit('end_step'); resolveAll(t, me);
  check('two creatures died this turn: not prepared at the end step', !br.prepared);
  op.move(om[0], 'battlefield'); op.move(om[0], 'graveyard'); op.flush();
  t.active = op; op.emit('end_step'); resolveAll(t, me);
  check('"At the beginning of each end step" (an opponent\'s too), "if three or more creatures died this turn" (any player\'s): it becomes prepared', !!br.prepared, logOf(me).slice(-2));
  const seen = pushes(t), l0 = me.you.life, lib = me.you.library.length;
  let casts = 0; const em = me.emit.bind(me); me.emit = (ev, p) => { if (ev === 'cast_spell') casts++; return em(ev, p); };
  me.pilot.chooseTargetPlayer = () => ({ opp: me.opps[0] });
  const ol = op.you.life, oh = op.you.hand.length, olib = op.you.library.length;
  t.active = me; me.phase = 'main1';
  me.castPrepared(br, me.planPay(br.def.prepDef.cost)); resolveAll(t, me);
  check('"you may cast a copy of its spell": Ancestral Craving is CAST (a spell on the stack, "whenever you cast" sees it)', casts === 1 && seen.some(it => it.kind === 'spell' && it.obj && it.obj.def.name === 'Ancestral Craving'), { casts, kinds: seen.map(i => i.kind) });
  check('"Target player draws three cards and loses 3 life": the one target player (the opponent) does both', op.you.library.length === olib - 3 && op.you.hand.length === oh + 3 && op.you.life === ol - 3 && me.you.life === l0 && me.you.library.length === lib, { ol: ol - op.you.life, od: olib - op.you.library.length, me: me.you.life });
  check('"Doing so unprepares it"; the copy ceases to exist (not in the graveyard)', !br.prepared && !me.you.graveyard.some(o => o.def.name === 'Ancestral Craving'), br.prepared);
  me.pilot.chooseTargetPlayer = () => ({ self: true });
  br.prepared = true; const ml = me.you.life, mh = me.you.hand.length;
  me.castPrepared(br, me.planPay(br.def.prepDef.cost)); resolveAll(t, me);
  check('aimed at yourself: you draw three and lose 3', me.you.hand.length === mh + 3 && me.you.life === ml - 3, [me.you.hand.length - mh, ml - me.you.life]);
  check('nothing flagged', !skipsOf(me, br.def.name).length, skipsOf(me, br.def.name));
}

// ───────────── Apathy: "that player may discard a card at random. If the player does, untap that creature" (38, 12 Dec) ─────────────
console.log('Apathy');
{
  const { t, g, put } = pod([['Apathy'], ['Hill Giant', 'Memnite']]);
  const me = g[0], op = g[1];
  const hg = put(op, 'Hill Giant'); hg.tapped = true; put(op, 'Memnite', 'hand'); const ap = put(me, 'Apathy'); ap.attachedTo = hg; me.dirty(); op.dirty();
  op.pilot.wantsDiscard = () => true; const h0 = op.you.hand.length; t.active = op; op.emit('upkeep'); t.settle(); me.flush(); op.flush(); t.settle();
  check('Apathy: at its controller\'s upkeep that player discards at random and untaps the enchanted creature ("that creature": the Aura\'s host)', !hg.tapped && op.you.hand.length === h0 - 1, [hg.tapped, op.you.hand.length - h0, skipsOf(me, 'Apathy')]);
  hg.tapped = true; op.pilot.wantsDiscard = () => false; const h1 = op.you.hand.length; op.emit('upkeep'); t.settle(); me.flush(); op.flush(); t.settle();
  check('…declines: no discard, it stays tapped', hg.tapped && op.you.hand.length === h1, [hg.tapped, op.you.hand.length - h1]);
  delete op.pilot.wantsDiscard;
}
// ───────────── Curse of Chaos: "that attacking player may discard a card. If the player does, they draw a card" (38, 12 Dec) ─────────────
console.log('Curse of Chaos');
{
  const { t, g, put } = pod([['Curse of Chaos'], ['Craw Wurm', 'Memnite', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1], op2 = g[2];
  const cu = put(me, 'Curse of Chaos'); cu.enchantsPlayer = op2; me.dirty();
  const wurm = put(op, 'Craw Wurm'); put(op, 'Memnite', 'hand');
  op.pilot.wantsDiscard = () => true; op2.pilot.wantsDiscard = () => true;
  const h0 = op.you.hand.length, l0 = op.you.library.length, g0 = op.you.graveyard.length, h2 = op2.you.hand.length, l2 = op2.you.library.length;
  attackWith(t, op, [[wurm, op2]]);
  check('Curse of Chaos: the attacking player (not the enchanted one) discards a card and draws one', op.you.graveyard.length === g0 + 1 && op.you.library.length === l0 - 1 && op.you.hand.length === h0, [op.you.graveyard.length - g0, l0 - op.you.library.length, op.you.hand.length - h0]);
  check('…the enchanted (attacked) player neither discards nor draws', op2.you.hand.length === h2 && op2.you.library.length === l2, [op2.you.hand.length - h2, l2 - op2.you.library.length]);
  check('nothing flagged', !skipsOf(me, 'Curse of Chaos').length, skipsOf(me, 'Curse of Chaos'));
  delete op.pilot.wantsDiscard; delete op2.pilot.wantsDiscard;
}
// ───────────── Overencumbered / Champions of Minas Tirith: "that player may pay {1} for each artifact they control / {X}, where X is the
// number of cards in their hand. If they don't, …" (read/branch.js opp_tax) (38, 11 Dec) ─────────────
console.log('Overencumbered');
for (const nl of [1, 5]) {
  const { t, g, put } = pod([['Overencumbered'], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2); for (let i = 0; i < nl; i++) put(op, 'Island');
  me.pilot.choosePlayerForAura = () => op;
  const r = cast(t, me, put, 'Overencumbered');
  const arts = op.bf.filter(o => o.isToken && o.def.types.has('artifact')).map(o => o.def.name).sort();
  if (nl === 1) check('"enchanted opponent creates a Clue token, a Food token, and a Junk token": on the enchanted opponent\'s side', r.o.enchantsPlayer === op && arts.join() === 'Clue,Food,Junk' && !me.bf.some(o => o.isToken), [arts, me.bf.filter(o => o.isToken).map(o => o.def.name)]);
  const wurm = put(op, 'Craw Wurm'), life = me.you.life;
  attackWith(t, op, [[wurm, me]]);
  if (nl === 1) check('…at the beginning of their combat they cannot pay {1} for each of their three artifacts: creatures can\'t attack', me.you.life === life && !wurm.tapped, [life - me.you.life, wurm.tapped]);
  else check('…with five lands they pay {3}: the attack goes on', me.you.life === life - 6 && op.bf.filter(o => o.def.name === 'Island' && o.tapped).length === 3, [life - me.you.life, op.bf.filter(o => o.def.name === 'Island' && o.tapped).length]);
  check('nothing flagged', !skipsOf(me, 'Overencumbered').length, skipsOf(me, 'Overencumbered'));
}
console.log('Champions of Minas Tirith');
for (const nl of [1, 5]) {
  const { t, g, put } = pod([['Champions of Minas Tirith'], ['Craw Wurm', 'Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 7);
  cast(t, me, put, 'Champions of Minas Tirith');
  for (const o of me.bf.filter(x => x.def.name === 'Champions of Minas Tirith')) o.tapped = true;   // (no block: the attack lands or not)
  for (let i = 0; i < nl; i++) put(op, 'Island');
  put(op, 'Hill Giant', 'hand'); put(op, 'Island', 'hand');
  const wurm = put(op, 'Craw Wurm'), life = me.you.life;
  attackWith(t, op, [[wurm, me]]);
  if (nl === 1) check('the monarch: the opponent cannot pay {X} = the two cards in their hand, so they can\'t attack you this combat', me.you.monarch && me.you.life === life && !wurm.tapped, [me.you.monarch, life - me.you.life]);
  else check('…with five lands they pay {2}: the attack goes on', me.you.life === life - 6 && op.bf.filter(o => o.def.name === 'Island' && o.tapped).length === 2, [life - me.you.life, op.bf.filter(o => o.def.name === 'Island' && o.tapped).length]);
  check('nothing flagged', !skipsOf(me, 'Champions of Minas Tirith').length, skipsOf(me, 'Champions of Minas Tirith'));
}
// ───────────── On Wings of Gold: "Creatures you control that are Zombies and/or tokens get +1/+1 and have flying" (38, 11 Dec) ─────────────
console.log('On Wings of Gold');
{
  const { t, g, put } = pod([['On Wings of Gold', 'Gravecrawler', 'Hill Giant', 'Raise the Alarm'], ['Hill Giant']]);
  const me = g[0];
  lands(me, put, 'Plains', 2);
  const gc = put(me, 'Gravecrawler'), hg = put(me, 'Hill Giant'); put(me, 'On Wings of Gold');
  cast(t, me, put, 'Raise the Alarm');
  const sol = tokens(me, 'Soldier')[0];
  const fl = o => me.hasKw(o, 'flying');
  check('a Zombie gets +1/+1 and flying', pt(gc) === '3/2' && fl(gc), [pt(gc), fl(gc)]);
  check('a token (not a Zombie) too', !!sol && pt(sol) === '2/2' && fl(sol), sol && [pt(sol), fl(sol)]);
  check('a creature that is neither does not', pt(hg) === '3/3' && !fl(hg), [pt(hg), fl(hg)]);
  check('nothing flagged', !skipsOf(me, 'On Wings of Gold').length, skipsOf(me, 'On Wings of Gold'));
}
// ───────────── Concerted Effort: "The same is true for … landwalk, protection, …" (keyword families) (38, 11 Dec) ─────────────
console.log('Concerted Effort');
{
  const { t, g, put } = pod([['Concerted Effort', 'White Knight', 'Zodiac Monkey', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  put(me, 'Concerted Effort'); put(me, 'White Knight'); put(me, 'Zodiac Monkey'); const hg = put(me, 'Hill Giant');
  t.active = me; me.emit('upkeep'); t.settle(); me.flush(); t.settle();
  check('at the upkeep a creature without them gains first strike (the plain keyword), forestwalk (a landwalk) and protection from black', me.hasKw(hg, 'first strike') && me.hasKw(hg, 'forestwalk') && (me.chars(hg).prot || []).includes('from black'), [me.hasKw(hg, 'first strike'), me.hasKw(hg, 'forestwalk'), me.chars(hg).prot]);
  check('…not flying (no creature of yours has it)', !me.hasKw(hg, 'flying'));
  check('nothing flagged', !skipsOf(me, 'Concerted Effort').length, skipsOf(me, 'Concerted Effort'));
}
// ───────────── Bant Sureblade: "as long as you control another multicolored permanent" (38, 11 Dec) ─────────────
console.log('Bant Sureblade');
{
  const { g, put } = pod([['Bant Sureblade', 'Esper Stormblade', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const b = put(me, 'Bant Sureblade'); put(me, 'Hill Giant'); me.dirty();
  check('with only a monocolored creature besides it: 2/1, no first strike', pt(b) === '2/1' && !me.hasKw(b, 'first strike'), [pt(b), me.hasKw(b, 'first strike')]);
  put(me, 'Esper Stormblade'); me.dirty();
  check('with another multicolored permanent: +1/+1 and first strike', pt(b) === '3/2' && me.hasKw(b, 'first strike'), [pt(b), me.hasKw(b, 'first strike')]);
  check('nothing flagged', !skipsOf(me, 'Bant Sureblade').length, skipsOf(me, 'Bant Sureblade'));
}
// ───────────── "as long as no opponent controls a white or blue creature" (Kavu Runner), "as long as you have more cards in hand
// than each opponent" (Descendant of Kiyomaro) (38, 11 Dec) ─────────────
console.log('Kavu Runner / Descendant of Kiyomaro');
{
  const { g, put } = pod([['Kavu Runner', 'Descendant of Kiyomaro', 'Hill Giant'], ['Savannah Lions', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const k = put(me, 'Kavu Runner'), d = put(me, 'Descendant of Kiyomaro'); me.dirty();
  check('Kavu Runner: no opponent controls a white or blue creature: haste', me.hasKw(k, 'haste'));
  put(op, 'Savannah Lions'); me.dirty();
  check('…an opponent controls a white creature: no haste', !me.hasKw(k, 'haste'));
  const pd = pt(d);
  for (let i = 0; i < 3; i++) put(me, 'Hill Giant', 'hand');
  me.dirty();
  check('Descendant of Kiyomaro: more cards in hand than each opponent: +1/+2 (its lifegain trigger aside)', pd === '2/3' && pt(d) === '3/5', [pd, pt(d)]);
  check('nothing flagged', !skipsOf(me, 'Kavu Runner').length && !skipsOf(me, 'Descendant of Kiyomaro').length, [skipsOf(me, 'Kavu Runner'), skipsOf(me, 'Descendant of Kiyomaro')]);
}
// ───────────── Patagia Viper: "sacrifice it unless {U} was spent to cast it" (read/branch.js colour_spent) (38, 11 Dec) ─────────────
console.log('Patagia Viper');
for (const withIsland of [true, false]) {
  const { t, g, put } = pod([['Patagia Viper'], ['Hill Giant']]);
  const me = g[0];
  lands(me, put, 'Forest', withIsland ? 3 : 4); if (withIsland) put(me, 'Island');
  cast(t, me, put, 'Patagia Viper');
  const on = me.bf.some(o => o.def.name === 'Patagia Viper');
  check(withIsland ? 'paid with an Island among the lands: {U} was spent, it stays' : 'paid with Forests only: no {U} spent, it is sacrificed', on === withIsland && tokens(me, 'Snake').length === 2, [on, tokens(me, 'Snake').length]);
  check('nothing flagged', !skipsOf(me, 'Patagia Viper').length, skipsOf(me, 'Patagia Viper'));
}
// ───────────── Zurgo and Ojutai: "has hexproof as long as it entered this turn" (38, 11 Dec) ─────────────
console.log('Zurgo and Ojutai');
{
  const { t, g, put } = pod([['Zurgo and Ojutai'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  t.active = me; const z = put(me, 'Zurgo and Ojutai'); me.dirty();
  check('the turn it entered: hexproof', me.hasKw(z, 'hexproof'));
  t.active = op; me.dirty();
  check('another turn: no hexproof', !me.hasKw(z, 'hexproof'));
  check('nothing flagged', !skipsOf(me, 'Zurgo and Ojutai').length, skipsOf(me, 'Zurgo and Ojutai'));
  t.active = me;
}
// ───────────── Brightspear Zealot: "as long as you've cast two or more spells this turn" (an "as long as" read as its "if") (38, 11 Dec) ─────────────
console.log('Brightspear Zealot');
{
  const { g, put } = pod([['Brightspear Zealot'], ['Hill Giant']]);
  const me = g[0];
  const z = put(me, 'Brightspear Zealot'); me.you.spellsThisTurn = 1; me.dirty();
  const p1 = pt(z); me.you.spellsThisTurn = 2; me.dirty();
  check('one spell this turn: 2/4; two: +2/+0', p1 === '2/4' && pt(z) === '4/4', [p1, pt(z)]);
  check('nothing flagged', !skipsOf(me, 'Brightspear Zealot').length, skipsOf(me, 'Brightspear Zealot'));
}
// ───────────── Bleed Dry / Ob Nixilis's Cruelty: "-X/-X. If that creature would die this turn, exile it instead" (39, 11 Dec) ─────────────
for (const [spell, sw] of [['Bleed Dry', 4], ["Ob Nixilis's Cruelty", 3]]) {
  console.log(spell);
  const { t, g, put } = pod([[spell], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', sw);
  const w = put(op, 'Craw Wurm');
  cast(t, me, put, spell, w); resolveAll(t, me);
  check('the creature it kills goes to exile, not the graveyard', op.you.exile.includes(w) && !op.you.graveyard.includes(w), [names(op.you.exile), names(op.you.graveyard)]);
  check('nothing flagged', !skipsOf(me, spell).length, skipsOf(me, spell));
}
// ───────────── "as long as (you had) another creature enter(ed) the battlefield under your control this turn" (39, 11 Dec) ─────────────
console.log('Saddled Rimestag / Bellowing Elk / Bristlebane Outrider');
{
  const { g, put } = pod([['Saddled Rimestag', 'Bellowing Elk', 'Bristlebane Outrider', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const r = put(me, 'Saddled Rimestag'), e = put(me, 'Bellowing Elk'), b = put(me, 'Bristlebane Outrider');
  me.turnLog('perm').length = 0; me.turnLog('perm').push({ def: r.def, obj: r }); me.dirty();
  check('only the Rimestag entered: it stays 2/2 (not itself), the Elk has trample (another did)', pt(r) === '2/2' && me.hasKw(e, 'trample'), [pt(r), me.hasKw(e, 'trample')]);
  me.turnLog('perm').length = 0; me.dirty();
  check('nothing entered: the Elk has no trample, the Outrider is 3/5', !me.hasKw(e, 'trample') && pt(b) === '3/5', pt(b));
  put(me, 'Hill Giant'); me.dirty();
  check('another creature entered: Rimestag 4/4, Elk trample + indestructible, Outrider 5/5', pt(r) === '4/4' && me.hasKw(e, 'trample') && me.hasKw(e, 'indestructible') && pt(b) === '5/5', [pt(r), pt(b)]);
  for (const n of ['Saddled Rimestag', 'Bellowing Elk', 'Bristlebane Outrider']) check(n + ': nothing flagged', !skipsOf(me, n).length, skipsOf(me, n));
}
// ───────────── "has flying as long as it's modified" (Obstinate Gargoyle, Skyward Spider) (39, 11 Dec) ─────────────
console.log('Obstinate Gargoyle / Skyward Spider');
{
  const { g, put } = pod([['Obstinate Gargoyle', 'Skyward Spider'], ['Hill Giant']]);
  const me = g[0];
  const a = put(me, 'Obstinate Gargoyle'), b = put(me, 'Skyward Spider'); me.dirty();
  check('unmodified: no flying', !me.hasKw(a, 'flying') && !me.hasKw(b, 'flying'));
  a.counters = Object.assign({}, a.counters, { '+1/+1': 1 }); b.counters = Object.assign({}, b.counters, { '+1/+1': 1 }); me.dirty();
  check('with a counter: flying', me.hasKw(a, 'flying') && me.hasKw(b, 'flying'));
  for (const n of ['Obstinate Gargoyle', 'Skyward Spider']) check(n + ': nothing flagged', !skipsOf(me, n).length, skipsOf(me, n));
}
// ───────────── "as long as you've committed a crime this turn" (Omenport Vigilante, Slickshot Vault-Buster) (39, 11 Dec) ─────────────
console.log('Omenport Vigilante / Slickshot Vault-Buster');
{
  const { t, g, put } = pod([['Omenport Vigilante', 'Slickshot Vault-Buster', "Ob Nixilis's Cruelty"], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 3);
  const v = put(me, 'Omenport Vigilante'), s = put(me, 'Slickshot Vault-Buster'), w = put(op, 'Craw Wurm'); me.dirty();
  check('no crime yet: no double strike, 1/4', !me.hasKw(v, 'double strike') && pt(s) === '1/4', pt(s));
  cast(t, me, put, "Ob Nixilis's Cruelty", w); resolveAll(t, me); me.dirty();
  check('after targeting an opponent\'s creature: double strike, 3/4', me.hasKw(v, 'double strike') && pt(s) === '3/4', pt(s));
  t.active = op; me.dirty();
  check('another turn: gone again', !me.hasKw(v, 'double strike') && pt(s) === '1/4', pt(s));
  t.active = me;
  for (const n of ['Omenport Vigilante', 'Slickshot Vault-Buster']) check(n + ': nothing flagged', !skipsOf(me, n).length, skipsOf(me, n));
}
// ───────────── "as long as you control a Desert or there is a Desert card in your graveyard" (Solitary Camel, Sidewinder Naga) (39, 11 Dec) ─────────────
console.log('Solitary Camel / Sidewinder Naga');
{
  const { g, put } = pod([['Solitary Camel', 'Sidewinder Naga', 'Desert'], ['Hill Giant']]);
  const me = g[0];
  const c = put(me, 'Solitary Camel'), n = put(me, 'Sidewinder Naga'); me.dirty();
  check('no Desert: no lifelink, Naga 3/2', !me.hasKw(c, 'lifelink') && pt(n) === '3/2' && !me.hasKw(n, 'trample'), pt(n));
  const d = put(me, 'Desert'); me.dirty();
  check('a Desert on the battlefield: lifelink, Naga 4/2 trample', me.hasKw(c, 'lifelink') && pt(n) === '4/2' && me.hasKw(n, 'trample'), pt(n));
  me.move(d, 'graveyard'); me.flush(); me.dirty();
  check('a Desert card in the graveyard: the same', me.hasKw(c, 'lifelink') && pt(n) === '4/2', pt(n));
  for (const x of ['Solitary Camel', 'Sidewinder Naga']) check(x + ': nothing flagged', !skipsOf(me, x).length, skipsOf(me, x));
}
// ───────────── "has hexproof as long as it hasn't dealt damage yet" (Karakyk Guardian, Palladia-Mors) (39, 11 Dec) ─────────────
console.log('Karakyk Guardian / Palladia-Mors');
{
  const { t, g, put } = pod([['Karakyk Guardian', 'Palladia-Mors, the Ruiner'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const k = put(me, 'Karakyk Guardian'), p = put(me, 'Palladia-Mors, the Ruiner'); me.dirty();
  check('fresh: hexproof', me.hasKw(k, 'hexproof') && me.hasKw(p, 'hexproof'));
  const l0 = op.you.life;
  attackWith(t, me, [[k, op]]); me.dirty();
  check('the Guardian dealt combat damage: no hexproof; Palladia-Mors still has it', op.you.life < l0 && !me.hasKw(k, 'hexproof') && me.hasKw(p, 'hexproof'), [l0, op.you.life]);
  for (const x of ['Karakyk Guardian', 'Palladia-Mors, the Ruiner']) check(x + ': nothing flagged', !skipsOf(me, x).length, skipsOf(me, x));
}
// ───────────── "as long as enchanted land is a basic Mountain" (Goblin Caves, Goblin Shrine) (39, 11 Dec) ─────────────
console.log('Goblin Caves / Goblin Shrine');
{
  const { g, put } = pod([['Goblin Caves', 'Goblin Shrine', 'Goblin Piker'], ['Hill Giant']]);
  const me = g[0];
  const gp = put(me, 'Goblin Piker'), mtn = put(me, 'Mountain'), fst = put(me, 'Forest');
  const c = put(me, 'Goblin Caves', 'battlefield', { attachTo: fst }); c.attachedTo = fst; me.dirty();
  check('Caves on a Forest: the Piker stays 2/1', pt(gp) === '2/1', pt(gp));
  c.attachedTo = mtn; me.dirty();
  check('Caves on a basic Mountain: 2/3', pt(gp) === '2/3', pt(gp));
  const s = put(me, 'Goblin Shrine'); s.attachedTo = mtn; me.dirty();
  check('and the Shrine on it too: 3/3', pt(gp) === '3/3', pt(gp));
  for (const x of ['Goblin Caves', 'Goblin Shrine']) check(x + ': nothing flagged', !skipsOf(me, x).length, skipsOf(me, x));
}
// ───────────── "Attacking Elves you control have deathtouch" / "Attacking non-Human creatures you control get +1/+0 and have trample" (39, 11 Dec) ─────────────
console.log('Elderfang Venom / Ferocity of the Wilds');
{
  const { g, put } = pod([['Elderfang Venom', 'Ferocity of the Wilds', 'Llanowar Elves'], ['Hill Giant']]);
  const me = g[0];
  const e = put(me, 'Llanowar Elves'), h = put(me, 'Grizzly Bears'); put(me, 'Elderfang Venom'); put(me, 'Ferocity of the Wilds'); me.dirty();
  check('not attacking: no deathtouch, no trample, 1/1 and 2/2', !me.hasKw(e, 'deathtouch') && !me.hasKw(h, 'trample') && pt(e) === '1/1' && pt(h) === '2/2', [pt(e), pt(h)]);
  e.attacking = true; h.attacking = true; me.dirty();
  check('attacking: the Elf has deathtouch, the Bear does not; both +1/+0 and trample', me.hasKw(e, 'deathtouch') && !me.hasKw(h, 'deathtouch') && me.hasKw(e, 'trample') && me.hasKw(h, 'trample') && pt(e) === '2/1' && pt(h) === '3/2', [pt(e), pt(h)]);
  e.attacking = h.attacking = false;
  for (const x of ['Elderfang Venom', 'Ferocity of the Wilds']) check(x + ': nothing flagged', !skipsOf(me, x).length, skipsOf(me, x));
}
// ───────────── "if it shares a card type with the exiled card" (Cemetery Protector) (39, 11 Dec) ─────────────
console.log('Cemetery Protector');
{
  const { t, g, put } = pod([['Cemetery Protector', 'Hill Giant', 'Divination', 'Craw Wurm'], ['Hill Giant']]);
  const me = g[0];
  lands(me, put, 'Island', 3); lands(me, put, 'Forest', 7); lands(me, put, 'Plains', 4);
  put(me, 'Hill Giant', 'graveyard');
  const c = cast(t, me, put, 'Cemetery Protector'); resolveAll(t, me);
  const ex = me.you.exile.find(o => o.def.name === 'Hill Giant');
  check('its enters ability exiled the Hill Giant, linked to it', !!ex && ex.exiledWith === c.o, names(me.you.exile));
  const n0 = tokens(me, 'Human').length;
  cast(t, me, put, 'Divination'); resolveAll(t, me);
  check('a sorcery (no shared type): no Human', tokens(me, 'Human').length === n0, tokens(me).length);
  const w = cast(t, me, put, 'Craw Wurm'); resolveAll(t, me);
  check('a creature spell: a 1/1 Human', !!w.info && tokens(me, 'Human').length === n0 + 1, [!!w.info, tokens(me).map(o => o.def.name)]);
  check('nothing flagged', !skipsOf(me, 'Cemetery Protector').length, skipsOf(me, 'Cemetery Protector'));
}
// ───────────── Bloodfire Enforcers / Blood Baron of Vizkopa / Anya: "an X card and a Y card are in your graveyard", "A and B", "less than half their starting life" (39, 11 Dec) ─────────────
console.log('Bloodfire Enforcers / Blood Baron of Vizkopa / Anya');
{
  const { g, put } = pod([['Bloodfire Enforcers', 'Blood Baron of Vizkopa', 'Anya, Merciless Angel', 'Shock', 'Divination'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const e = put(me, 'Bloodfire Enforcers'), b = put(me, 'Blood Baron of Vizkopa'), a = put(me, 'Anya, Merciless Angel');
  put(me, 'Shock', 'graveyard'); me.dirty();
  check('only an instant in the graveyard: no first strike', !me.hasKw(e, 'first strike'));
  put(me, 'Divination', 'graveyard'); me.dirty();
  check('an instant and a sorcery: first strike and trample', me.hasKw(e, 'first strike') && me.hasKw(e, 'trample'));
  me.you.life = 30; op.you.life = 11; me.dirty();
  check('30 life, the opponent at 11: Blood Baron stays 4/4', pt(b) === '4/4', pt(b));
  op.you.life = 10; me.dirty();
  check('30 life, the opponent at 10: 10/10 flying', pt(b) === '10/10' && me.hasKw(b, 'flying'), pt(b));
  me.you.life = 29; me.dirty();
  check('29 life: 4/4 again', pt(b) === '4/4', pt(b));
  op.you.life = 20; me.dirty();
  check('the opponent at 20 (half of 40): Anya not indestructible', !me.hasKw(a, 'indestructible'));
  op.you.life = 19; me.dirty();
  check('the opponent at 19: Anya indestructible', me.hasKw(a, 'indestructible'));
  for (const x of ['Bloodfire Enforcers', 'Blood Baron of Vizkopa', 'Anya, Merciless Angel']) check(x + ': no static condition flagged', !skipsOf(me, x).some(s => /condition/.test(s)), skipsOf(me, x));
}
// ───────────── Angelic Voices: "as long as you control no nonartifact, nonwhite creatures" (39, 11 Dec) ─────────────
console.log('Angelic Voices');
{
  const { g, put } = pod([['Angelic Voices', 'Savannah Lions', 'Ornithopter', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const l = put(me, 'Savannah Lions'), o = put(me, 'Ornithopter'); put(me, 'Angelic Voices'); me.dirty();
  check('a white creature and an artifact creature: +1/+1 (Lions 3/2, Ornithopter 1/3)', pt(l) === '3/2' && pt(o) === '1/3', [pt(l), pt(o)]);
  put(me, 'Hill Giant'); me.dirty();
  check('a red nonartifact creature too: no bonus', pt(l) === '2/1' && pt(o) === '0/2', [pt(l), pt(o)]);
  check('nothing flagged', !skipsOf(me, 'Angelic Voices').length, skipsOf(me, 'Angelic Voices'));
}
// ───────────── Captain America: "as long as Captain America has a shield counter on him" (39, 11 Dec) ─────────────
console.log('Captain America, Super-Soldier');
{
  const { g, put } = pod([['Captain America, Super-Soldier', 'Spider-Man, Brooklyn Visionary'], ['Hill Giant']]);
  const me = g[0];
  const c = put(me, 'Captain America, Super-Soldier'), s = put(me, 'Spider-Man, Brooklyn Visionary'); me.dirty();
  check('he enters with a shield counter: the other Hero has hexproof', ctr(c, 'shield') === 1 && me.hasKw(s, 'hexproof'), [ctr(c, 'shield')]);
  c.counters.shield = 0; me.dirty();
  check('no shield counter: no hexproof', !me.hasKw(s, 'hexproof'));
  check('nothing flagged', !skipsOf(me, 'Captain America, Super-Soldier').some(x => /condition/.test(x)), skipsOf(me, 'Captain America, Super-Soldier'));
}
// ───────────── Butcher's Cleaver: "As long as equipped creature is a Human, it has lifelink" (the data lost the "as long as") (39, 11 Dec) ─────────────
console.log("Butcher's Cleaver");
{
  const { g, put } = pod([["Butcher's Cleaver", 'Spider-Man, Brooklyn Visionary', 'Savannah Lions'], ['Hill Giant']]);
  const me = g[0];
  const h = put(me, 'Spider-Man, Brooklyn Visionary'), l = put(me, 'Savannah Lions'), c = put(me, "Butcher's Cleaver");
  c.attachedTo = l; me.dirty();
  check('on the Lions (a Cat): no lifelink', !me.hasKw(l, 'lifelink'));
  c.attachedTo = h; me.dirty();
  check('on a Human: lifelink', me.hasKw(h, 'lifelink'));
  check('nothing flagged', !skipsOf(me, "Butcher's Cleaver").some(x => /condition/.test(x)), skipsOf(me, "Butcher's Cleaver"));
}
// ───────────── Shardmage's Rescue / Sword of the Paruns / Vadmir / Vampire Nocturnus: static conditions (39, 12 Dec) ─────────────
console.log("Shardmage's Rescue / Sword of the Paruns / Vadmir / Vampire Nocturnus");
{
  const { t, g, put } = pod([["Shardmage's Rescue", 'Sword of the Paruns', 'Vadmir, New Blood', 'Vampire Nocturnus', 'Savannah Lions', 'Hill Giant', 'Bleed Dry'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const l = put(me, 'Savannah Lions');
  const r = put(me, "Shardmage's Rescue"); r.attachedTo = l; me.dirty();
  check('Rescue the turn it entered: hexproof', me.hasKw(l, 'hexproof'));
  t.active = op; me.dirty();
  check('another turn: no hexproof', !me.hasKw(l, 'hexproof'));
  t.active = me; me.move(r, 'graveyard'); me.flush();
  const s = put(me, 'Sword of the Paruns'); s.attachedTo = l; me.dirty();
  check('Sword on an untapped creature: untapped creatures +0/+2 (Lions 2/3)', pt(l) === '2/3', pt(l));
  l.tapped = true; me.dirty();
  check('tapped: tapped creatures +2/+0 (Lions 4/1)', pt(l) === '4/1', pt(l));
  l.tapped = false; me.move(s, 'graveyard'); me.flush();
  const v = put(me, 'Vadmir, New Blood'); v.counters = Object.assign({}, v.counters, { '+1/+1': 3 }); me.dirty();
  check('Vadmir with three counters: no menace', !me.hasKw(v, 'menace'));
  v.counters['+1/+1'] = 4; me.dirty();
  check('four: menace and lifelink', me.hasKw(v, 'menace') && me.hasKw(v, 'lifelink'));
  const n = put(me, 'Vampire Nocturnus');
  toTop(me, 'Hill Giant'); me.dirty();
  check('a red card on top: Nocturnus 3/3', pt(n) === '3/3', pt(n));
  toTop(me, 'Bleed Dry'); me.dirty();
  check('a black card on top: 5/4 flying', pt(n) === '5/4' && me.hasKw(n, 'flying'), [pt(n), me.you.library[0].def.name]);
  for (const x of ["Shardmage's Rescue", 'Sword of the Paruns', 'Vadmir, New Blood', 'Vampire Nocturnus']) check(x + ': no condition flagged', !skipsOf(me, x).some(y => /condition/.test(y)), skipsOf(me, x));
}
// ───────────── Path of Bravery / Ezio / Gimli: static conditions (39, 12 Dec) ─────────────
console.log('Path of Bravery / Ezio, Brash Novice / Gimli, Mournful Avenger');
{
  const { g, put } = pod([['Path of Bravery', 'Ezio, Brash Novice', 'Gimli, Mournful Avenger', 'Savannah Lions', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const l = put(me, 'Savannah Lions'); put(me, 'Path of Bravery'); me.you.life = 40; me.dirty();
  check('40 life (the starting total): Lions 3/2', pt(l) === '3/2', pt(l));
  me.you.life = 39; me.dirty();
  check('39 life: 2/1', pt(l) === '2/1', pt(l));
  me.you.life = 40;
  const e = put(me, 'Ezio, Brash Novice'); e.counters = Object.assign({}, e.counters, { '+1/+1': 1 }); me.dirty();
  check('Ezio with one counter: no first strike', !me.hasKw(e, 'first strike'));
  e.counters['+1/+1'] = 2; me.dirty();
  check('two counters: first strike', me.hasKw(e, 'first strike'));
  const gm = put(me, 'Gimli, Mournful Avenger'), h = put(me, 'Hill Giant'); me.dirty();
  check('no creature died: Gimli not indestructible', !me.hasKw(gm, 'indestructible'));
  me.move(l, 'graveyard'); me.move(h, 'graveyard'); me.flush(); me.dirty();
  check('two of your creatures died this turn: indestructible', me.hasKw(gm, 'indestructible'));
  for (const x of ['Path of Bravery', 'Ezio, Brash Novice', 'Gimli, Mournful Avenger']) check(x + ': no condition flagged', !skipsOf(me, x).some(y => /condition/.test(y)), skipsOf(me, x));
}
// ───────────── Warden of the Inner Sky / Raksha / Knight of Grace / Viridian Betrayers / Manor Gargoyle / Favorable Destiny (39, 12 Dec) ─────────────
console.log('Warden / Raksha / Knight of Grace / Viridian Betrayers / Manor Gargoyle / Favorable Destiny');
{
  const { g, put } = pod([['Warden of the Inner Sky', 'Raksha Golden Cub', 'Knight of Grace', 'Viridian Betrayers', 'Manor Gargoyle', 'Favorable Destiny', 'Bonesplitter', 'Savannah Lions', 'Bleed Dry'], ['Hill Giant', 'Vampire Nocturnus']]);
  const me = g[0], op = g[1];
  const w = put(me, 'Warden of the Inner Sky'); w.counters = Object.assign({}, w.counters, { '+1/+1': 2 }); me.dirty();
  check('Warden with two counters: no flying', !me.hasKw(w, 'flying'));
  w.counters['+1/+1'] = 3; me.dirty();
  check('three: flying and vigilance', me.hasKw(w, 'flying') && me.hasKw(w, 'vigilance'));
  const r = put(me, 'Raksha Golden Cub'), l = put(me, 'Savannah Lions'); me.dirty();
  check('Raksha unequipped: Lions 2/1', pt(l) === '2/1', pt(l));
  const b = put(me, 'Bonesplitter'); b.attachedTo = r; me.dirty();
  check('Raksha equipped: Cats +2/+2 and double strike (Lions 4/3)', pt(l) === '4/3' && me.hasKw(l, 'double strike'), pt(l));
  me.move(b, 'graveyard'); me.flush();
  const k = put(me, 'Knight of Grace'); me.dirty();
  check('no black permanent: Knight 2/2', pt(k) === '2/2', pt(k));
  const vn = put(op, 'Vampire Nocturnus'); me.dirty();
  check('an opponent controls a black permanent: 3/2', pt(k) === '3/2', pt(k));
  op.move(vn, 'graveyard'); op.flush();
  const v = put(me, 'Viridian Betrayers'); me.dirty();
  check('no opponent poisoned: no infect', !me.hasKw(v, 'infect'));
  op.you.poison = 1; me.dirty();
  check('an opponent with a poison counter: infect', me.hasKw(v, 'infect'));
  const mg = put(me, 'Manor Gargoyle'); me.dirty();
  check('Manor Gargoyle with defender: indestructible', me.hasKw(mg, 'indestructible'));
  const f = put(me, 'Favorable Destiny'); f.attachedTo = l; me.dirty();
  check('Favorable Destiny on the Lions, other creatures around: shroud', me.hasKw(l, 'shroud'));
  for (const o of me.bf.filter(o => o !== l && me.isCreature(o))) me.move(o, 'graveyard'); me.flush(); me.dirty();
  check('the Lions alone: no shroud', !me.hasKw(l, 'shroud'));
  for (const x of ['Warden of the Inner Sky', 'Raksha Golden Cub', 'Knight of Grace', 'Viridian Betrayers', 'Manor Gargoyle', 'Favorable Destiny']) check(x + ': no condition flagged', !skipsOf(me, x).some(y => /condition/.test(y)), skipsOf(me, x));
}
// ───────────── Intrepid Ace / Isleback Spawn / Swimmer in Nightmares / Warden of the Beyond / Roc Hatchling / Predator's Gambit / Swordsworn Cavalier (39, 12 Dec) ─────────────
console.log('Intrepid Ace / Isleback Spawn / Swimmer / Warden of the Beyond / Roc Hatchling / Predator\'s Gambit / Swordsworn Cavalier');
{
  const { g, put } = pod([['Intrepid Ace', 'Isleback Spawn', 'Swimmer in Nightmares', 'Warden of the Beyond', 'Roc Hatchling', "Predator's Gambit", 'Swordsworn Cavalier x2', 'Savannah Lions'], ['Hill Giant', 'Craw Wurm']]);
  const me = g[0], op = g[1];
  const a = put(me, 'Intrepid Ace'); me.dirty();
  check('Ace idle: 4/1', pt(a) === '4/1', pt(a));
  a.attacking = true; me.dirty();
  check('Ace attacking: 2/1', pt(a) === '2/1', pt(a)); a.attacking = false;
  const sp = put(me, 'Isleback Spawn'); me.dirty();
  check('every library over 20: Spawn 4/8', pt(sp) === '4/8', pt(sp));
  while (op.you.library.length > 20) op.you.library.pop(); me.dirty();
  check('a library with 20 cards: 8/16', pt(sp) === '8/16', pt(sp));
  const sw = put(me, 'Swimmer in Nightmares'); me.dirty();
  check('no graveyard with ten cards: Swimmer 1/4', pt(sw) === '1/4', pt(sw));
  for (let i = 0; i < 10; i++) op.move(op.you.library[0], 'graveyard'); op.flush(); me.dirty();
  check('an opponent\'s graveyard with ten: 4/4', pt(sw) === '4/4', pt(sw));
  const wb = put(me, 'Warden of the Beyond'); me.dirty();
  check('no opponent card in exile: Warden 2/2', pt(wb) === '2/2', pt(wb));
  op.move(op.you.graveyard[0], 'exile'); op.flush(); me.dirty();
  check('an opponent owns a card in exile: 4/4', pt(wb) === '4/4', pt(wb));
  const rc = put(me, 'Roc Hatchling'); me.dirty();
  check('Roc Hatchling with its shell counters: 0/1', ctr(rc, 'shell') === 4 && pt(rc) === '0/1', [ctr(rc, 'shell'), pt(rc)]);
  rc.counters.shell = 0; me.dirty();
  check('no shell counters: 3/3 flying', pt(rc) === '3/3' && me.hasKw(rc, 'flying'), pt(rc));
  const l = put(me, 'Savannah Lions'), pg = put(me, "Predator's Gambit"); pg.attachedTo = l; me.dirty();
  check('Gambit with other creatures around: no intimidate', !me.hasKw(l, 'intimidate'));
  for (const o of me.bf.filter(o => o !== l && me.isCreature(o))) me.move(o, 'graveyard'); me.flush(); me.dirty();
  check('the Lions alone: intimidate', me.hasKw(l, 'intimidate'));
  me.turnLog('perm').length = 0;
  const c1 = put(me, 'Swordsworn Cavalier'); me.dirty();
  check('one Knight entered (itself): no first strike', !me.hasKw(c1, 'first strike'));
  put(me, 'Swordsworn Cavalier'); me.dirty();
  check('another Knight entered: first strike', me.hasKw(c1, 'first strike'));
  for (const x of ['Intrepid Ace', 'Isleback Spawn', 'Swimmer in Nightmares', 'Warden of the Beyond', 'Roc Hatchling', "Predator's Gambit", 'Swordsworn Cavalier']) check(x + ': no condition flagged', !skipsOf(me, x).some(y => /condition/.test(y)), skipsOf(me, x));
}
// ───────────── Spinoderm / So Tiny / Face of Divinity / Timber Paladin / Snow Devil / Cloud / Earth Rumble Wrestlers (39, 12 Dec) ─────────────
console.log('Evolved Spinoderm / So Tiny / Face of Divinity / Timber Paladin / Snow Devil / Cloud / Earth Rumble Wrestlers');
{
  const { t, g, put } = pod([['Evolved Spinoderm', 'So Tiny', 'Face of Divinity', 'Timber Paladin', 'Snow Devil', "Cloud, Planet's Champion", 'Earth Rumble Wrestlers', 'Bonesplitter', 'Savannah Lions', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const sp = put(me, 'Evolved Spinoderm'); me.dirty();
  check('Spinoderm with four oil counters: hexproof, no trample', ctr(sp, 'oil') === 4 && !me.hasKw(sp, 'trample') && me.hasKw(sp, 'hexproof'), ctr(sp, 'oil'));
  sp.counters.oil = 2; me.dirty();
  check('two: trample', me.hasKw(sp, 'trample'));
  const hg = put(op, 'Hill Giant'), st = put(me, 'So Tiny'); st.attachedTo = hg; me.dirty();
  check('So Tiny on a Giant, its controller\'s graveyard short: 1/3', pt(hg) === '1/3', pt(hg));
  for (let i = 0; i < 7; i++) op.move(op.you.library[0], 'graveyard'); op.flush(); me.dirty();
  check('seven cards in their graveyard: -6/-0 instead of -2/-0 (-3/3)', pt(hg) === '-3/3', pt(hg));
  const tp = put(me, 'Timber Paladin'); me.dirty();
  check('Timber Paladin with no Aura: 1/1', pt(tp) === '1/1', pt(tp));
  const fd = put(me, 'Face of Divinity'); fd.attachedTo = tp; me.dirty();
  check('one Aura (Face of Divinity, +2/+2): base 3/3, so 5/5; no first strike yet', pt(tp) === '5/5' && !me.hasKw(tp, 'first strike'), pt(tp));
  const sd = put(me, 'Snow Devil'); sd.attachedTo = tp; me.dirty();
  check('two Auras: base 5/5 (7/7) and vigilance; Face of Divinity gives first strike and lifelink', pt(tp) === '7/7' && me.hasKw(tp, 'vigilance') && me.hasKw(tp, 'first strike') && me.hasKw(tp, 'lifelink'), pt(tp));
  const c = put(me, "Cloud, Planet's Champion"), bs = put(me, 'Bonesplitter'); me.dirty();
  check('Cloud unequipped: no double strike', !me.hasKw(c, 'double strike'));
  bs.attachedTo = c; me.dirty();
  check('equipped on your turn: double strike', me.hasKw(c, 'double strike'));
  t.active = op; me.dirty();
  check('equipped on another turn: none', !me.hasKw(c, 'double strike'));
  t.active = me;
  me.turnLog('perm').length = 0; me.landEnteredKey = null;
  const ew = put(me, 'Earth Rumble Wrestlers'); me.dirty();
  check('no land creature, no land entered: Wrestlers 3/4', pt(ew) === '3/4', pt(ew));
  put(me, 'Forest'); me.dirty();
  check('a land entered this turn: 4/4 trample', pt(ew) === '4/4' && me.hasKw(ew, 'trample'), pt(ew));
  for (const x of ['Evolved Spinoderm', 'So Tiny', 'Face of Divinity', 'Timber Paladin', "Cloud, Planet's Champion", 'Earth Rumble Wrestlers']) check(x + ': no condition flagged', !skipsOf(me, x).some(y => /condition/.test(y)), skipsOf(me, x));
}
// ───────────── Gray Harbor Merfolk / Hundred-Battle Veteran / Howling Galefang / Bride's Gown + Groom's Finery (39, 12 Dec) ─────────────
console.log("Gray Harbor Merfolk / Hundred-Battle Veteran / Howling Galefang / Bride's Gown");
{
  const { g, put } = pod([['Gray Harbor Merfolk', 'Hundred-Battle Veteran', 'Howling Galefang', "Bride's Gown", "Groom's Finery", 'Bonecrusher Giant', 'Savannah Lions', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  const m = put(me, 'Gray Harbor Merfolk'); me.dirty();
  check('no commander out: Merfolk 0/3', pt(m) === '0/3', pt(m));
  const cmd = put(me, 'Grizzly Bears'); cmd.isCommander = true; me.dirty();
  check('your creature commander out: 2/3', pt(m) === '2/3', pt(m));
  const v = put(me, 'Hundred-Battle Veteran'), l = put(me, 'Savannah Lions'), h = put(me, 'Hill Giant');
  v.counters = { '+1/+1': 1 }; l.counters = { shield: 1 }; me.dirty();
  check('two kinds of counters: Veteran 5/3 (its own counter)', pt(v) === '5/3', pt(v));
  h.counters = { stun: 1 }; me.dirty();
  check('three kinds: +2/+4 (7/7)', pt(v) === '7/7', pt(v));
  const gf = put(me, 'Howling Galefang'); me.dirty();
  check('no Adventure card in exile: no haste', !me.hasKw(gf, 'haste'));
  put(me, 'Bonecrusher Giant', 'exile'); me.dirty();
  check('an Adventure card you own in exile: haste', me.hasKw(gf, 'haste'));
  const bg = put(me, "Bride's Gown"); bg.attachedTo = l; me.dirty();
  check('the Gown alone: Lions 4/1, no first strike', pt(l) === '4/1' && !me.hasKw(l, 'first strike'), pt(l));
  const gr = put(me, "Groom's Finery"); gr.attachedTo = h; me.dirty();
  check('the Finery on another creature: Lions 4/3 first strike, Giant deathtouch', pt(l) === '4/3' && me.hasKw(l, 'first strike') && me.hasKw(h, 'deathtouch'), pt(l));
  for (const x of ['Gray Harbor Merfolk', 'Hundred-Battle Veteran', 'Howling Galefang', "Bride's Gown", "Groom's Finery"]) check(x + ': no condition flagged', !skipsOf(me, x).some(y => /condition/.test(y)), skipsOf(me, x));
}
// ───────────── Vengevine "second creature spell" / Littjara Kinseekers "three or more creatures that share a creature type" (39, 12 Dec) ─────────────
console.log('Vengevine / Littjara Kinseekers');
{
  const { t, g, put } = pod([['Vengevine', 'Littjara Kinseekers', 'Savannah Lions x2', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0];
  me.pilot.yesno = () => true; me.pilot.chooseYesNo = () => true;
  lands(me, put, 'Plains', 4); lands(me, put, 'Island', 4); lands(me, put, 'Mountain', 4);
  const v = put(me, 'Vengevine', 'graveyard');
  cast(t, me, put, 'Savannah Lions'); resolveAll(t, me);
  check('one creature spell: Vengevine stays in the graveyard', v.zone === 'graveyard', v.zone);
  cast(t, me, put, 'Savannah Lions'); resolveAll(t, me);
  check('the second creature spell: Vengevine returns', v.zone === 'battlefield', v.zone);
  const k = cast(t, me, put, 'Littjara Kinseekers'); resolveAll(t, me);
  check('Kinseekers with two Cats (it is every type): a +1/+1 counter', ctr(k.o) === 1, ctr(k.o));
  for (const x of ['Vengevine', 'Littjara Kinseekers']) check(x + ': no condition flagged', !skipsOf(me, x).some(y => /condition/.test(y)), skipsOf(me, x));
}
// ───────────── "if an opponent cast a blue and/or black spell this turn" (Sandstalker Moloch) / "if your team gained life this turn" (Regna) (39, 12 Dec) ─────────────
console.log('Sandstalker Moloch / Regna conditions');
{
  const { t, g, put } = pod([['Hill Giant'], ['Divination', 'Craw Wurm']]);
  const me = g[0], op = g[1];
  const moloch = { text: 'if an opponent cast a blue and/or black spell this turn' }, regna = { text: 'if your team gained life this turn' };
  lands(op, put, 'Island', 6); lands(op, put, 'Forest', 6);
  cast(t, op, put, 'Craw Wurm', null, { keepActive: true }); resolveAll(t, op);
  check('the opponent cast a green spell: no', F.condition(me, moloch, { src: null }) === false, F.condition(me, moloch, { src: null }));
  const dv = cast(t, op, put, 'Divination', null, { keepActive: true }); resolveAll(t, op);
  check('…then a blue one: yes', !!dv.info && F.condition(me, moloch, { src: null }) === true, [!!dv.info, F.condition(me, moloch, { src: null })]);
  check('the older wording "if an opponent has cast a blue or black spell this turn" reads the same record', F.condition(me, { text: 'if an opponent has cast a blue or black spell this turn' }, { src: null }) === true);
  check('Regna: no life gained yet: no', F.condition(me, regna, { src: null }) === false);
  me.gainLife(2); me.flush();
  check('after gaining life: yes', F.condition(me, regna, { src: null }) === true);
}
// ───────────── Sigardian Paladin / Beast / Fractal Tender: counters you put this turn (39, 12 Dec) ─────────────
console.log('Sigardian Paladin / Beast, Erudite Aerialist / Fractal Tender');
{
  const { t, g, put } = pod([['Sigardian Paladin', 'Beast, Erudite Aerialist', 'Fractal Tender', 'Savannah Lions'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const sp = put(me, 'Sigardian Paladin'), b = put(me, 'Beast, Erudite Aerialist'), ft = put(me, 'Fractal Tender'), l = put(me, 'Savannah Lions'); me.dirty();
  const tender = { text: 'if you put a counter on this creature this turn' };
  check('no counters put: Paladin no trample, Beast no flying, Tender condition false', !me.hasKw(sp, 'trample') && !me.hasKw(b, 'flying') && F.condition(me, tender, { src: ft }) === false);
  me.putCounters(l, { '+1/+1': 1 }, { by: me }); me.dirty();
  check('a +1/+1 counter on the Lions: Paladin trample and lifelink; Beast still no flying', me.hasKw(sp, 'trample') && me.hasKw(sp, 'lifelink') && !me.hasKw(b, 'flying'));
  me.putCounters(b, { '+1/+1': 1 }, { by: me }); me.putCounters(ft, { shield: 1 }, { by: me }); me.dirty();
  check('on Beast: flying; a counter on the Tender: its condition true', me.hasKw(b, 'flying') && F.condition(me, tender, { src: ft }) === true);
  t.active = op; me.dirty();
  check('another turn: gone', !me.hasKw(sp, 'trample') && !me.hasKw(b, 'flying') && F.condition(me, tender, { src: ft }) === false);
  t.active = me;
  for (const x of ['Sigardian Paladin', 'Beast, Erudite Aerialist', 'Fractal Tender']) check(x + ': no condition flagged', !skipsOf(me, x).some(y => /condition/.test(y)), skipsOf(me, x));
}
// ───────────── trigger conditions: Oloro, Tolsimir, Wave of Rats, Rhino, Maze's Mantle, Sawblade Skinripper (39, 12 Dec) ─────────────
console.log('Oloro / Tolsimir / Wave of Rats / Rhino / Maze\'s Mantle / Sawblade conditions');
{
  const { t, g, put } = pod([['Oloro, Ageless Ascetic', "Tolsimir, Midnight's Light", 'Wave of Rats', "Maze's Mantle", 'Craw Wurm', 'Savannah Lions'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const C = (text, src) => F.condition(me, { text }, { src });
  const ol = put(me, 'Oloro, Ageless Ascetic', 'command');
  check('Oloro in the command zone: yes', C('if Oloro is in the command zone', ol) === true);
  me.move(ol, 'battlefield'); me.flush();
  check('Oloro on the battlefield: no', C('if Oloro is in the command zone', ol) === false);
  const tm = put(me, "Tolsimir, Midnight's Light"), w = put(me, 'Wave of Rats');
  check('Tolsimir has not attacked: no', C('if Tolsimir attacked this combat', tm) === false);
  check('Wave of Rats dealt no combat damage: no', C('if it dealt combat damage to a player this turn', w) === false);
  attackWith(t, me, [[tm, op], [w, op]]);
  check('both attacked: Tolsimir yes, Wave of Rats hit a player: yes', C('if Tolsimir attacked this combat', tm) === true && C('if it dealt combat damage to a player this turn', w) === true);
  check('no spell of mana value 4+ cast: no', C("if you've cast a spell with mana value 4 or greater this turn", null) === false);
  lands(me, put, 'Forest', 6); cast(t, me, put, 'Craw Wurm'); resolveAll(t, me);
  check('after Craw Wurm (6): yes', C("if you've cast a spell with mana value 4 or greater this turn", null) === true);
  const l = put(me, 'Savannah Lions'), mm = put(me, "Maze's Mantle"); mm.attachedTo = l;
  check('Mantle on a creature without toxic: no', C('if enchanted creature has toxic', mm) === false);
  check('nothing sacrificed: no', C('if you sacrificed one or more permanents this turn', null) === false);
  me.sacrifice ? me.sacrifice(l) : null; me.flush();
  check('after a sacrifice: yes', !me.sacrifice || C('if you sacrificed one or more permanents this turn', null) === true, !!me.sacrifice);
}
// ───────────── Sarevok: "if no permanents left the battlefield this turn" (39, 12 Dec) ─────────────
console.log('Sarevok condition');
{
  const { g, put } = pod([['Hill Giant'], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  const C = () => F.condition(me, { text: 'if no permanents left the battlefield this turn' }, { src: null });
  const f = put(op, 'Forest');
  check('nothing left: yes', C() === true);
  op.move(f, 'graveyard'); op.flush();
  check('an opponent\'s land left the battlefield: no', C() === false);
}
// ───────────── Warrior's Resolve: "if you control a creature with a +1/+1 counter on it that attacked this turn" (39, 12 Dec) ─────────────
console.log("Warrior's Resolve condition");
{
  const { t, g, put } = pod([['Savannah Lions', 'Hill Giant'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const C = () => F.condition(me, { text: 'if you control a creature with a +1/+1 counter on it that attacked this turn' }, { src: null });
  const l = put(me, 'Savannah Lions'), h = put(me, 'Hill Giant');
  me.putCounters(l, { '+1/+1': 1 }, { by: me });
  check('a creature with a counter that has not attacked: no', C() === false);
  attackWith(t, me, [[h, op]]);
  check('the one that attacked has no counter: no', C() === false);
  me.putCounters(h, { '+1/+1': 1 }, { by: me });
  check('it has one now: yes', C() === true);
}
// ───────────── Coalition Victory: "if you control a land of each basic land type and a creature of each color" (39, 12 Dec) ─────────────
console.log('Coalition Victory condition');
{
  const { g, put } = pod([['Savannah Lions', 'Hill Giant', 'Craw Wurm', 'Vampire Nocturnus', 'Isleback Spawn'], ['Hill Giant']]);
  const me = g[0];
  const C = () => F.condition(me, { text: 'if you control a land of each basic land type and a creature of each color' }, { src: null });
  for (const n of ['Plains', 'Island', 'Swamp', 'Mountain']) put(me, n);
  for (const n of ['Savannah Lions', 'Hill Giant', 'Craw Wurm', 'Vampire Nocturnus', 'Isleback Spawn']) put(me, n);
  check('no Forest: no', C() === false);
  const f = put(me, 'Forest');
  check('every basic land type and every colour: yes', C() === true);
  me.move(me.bf.find(o => o.def.name === 'Isleback Spawn'), 'graveyard'); me.flush();
  check('no blue creature: no', C() === false);
}
// ───────────────────────────── Jin Sakai condition ─────────────────────────────
console.log('Jin Sakai, Ghost of Tsushima condition');
{
  const { t, g, put } = pod([['Jin Sakai, Ghost of Tsushima', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  const j = put(me, 'Jin Sakai, Ghost of Tsushima'), h = put(me, 'Hill Giant');
  j.sick = h.sick = false;
  const got = o => me.hasKw(o, 'double_strike') || me.hasKw(o, 'double strike') || !!o.unblockable || me.hasKw(o, 'unblockable') || skipsOf(me, o).length > 0;
  attackWith(t, me, [[j, op], [h, op]]);
  const both = got(j) || got(h);
  check('…two creatures attacking the same player: no mode chosen', !both, [got(j), got(h)]);
}
{
  const { t, g, put } = pod([['Jin Sakai, Ghost of Tsushima', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  const h = put(me, 'Hill Giant'), jn = put(me, 'Jin Sakai, Ghost of Tsushima'); h.sick = false;
  attackWith(t, me, [[h, op]]);
  check('…Hill Giant attacks alone: Standoff or Ghost', me.hasKw(h, 'double_strike') || me.hasKw(h, 'double strike') || !!h.unblockable || me.hasKw(h, 'unblockable') || skipsOf(me, h).length > 0, [me.hasKw(h,'double_strike'), h.unblockable]);
  check('…"It" after the mode\'s name is the attacker, not Jin', !me.hasKw(jn, 'double strike') && !me.hasKw(jn, 'double_strike'));
}

// ───────────────────────────── Wolverine condition ─────────────────────────────
console.log('Wolverine, Best There Is condition');
{
  const { t, g, put } = pod([['Wolverine, Best There Is', 'Craw Wurm', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const w = put(me, 'Wolverine, Best There Is'), wurm = put(me, 'Craw Wurm');
  const c = { text: 'if Wolverine dealt damage to another creature this turn' };
  check('Wolverine: "if Wolverine dealt damage to another creature this turn" — none yet: false', F.condition(me, c, { src: w }) === false);
  me.damageCreature(w, 1, wurm); resolveAll(t, me);
  check('…damage dealt TO him: still false', F.condition(me, c, { src: w }) === false);
  me.damageCreature(wurm, 1, w); resolveAll(t, me);
  check('…he dealt damage to the Wurm: true', F.condition(me, c, { src: w }) === true);
}

// ───────────────────────────── Nature's Chosen condition ─────────────────────────────
console.log("Nature's Chosen condition");
{
  const { t, g, put } = pod([["Nature's Chosen", 'Savannah Lions', 'Grizzly Bears'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const lion = put(me, 'Savannah Lions'), bear = put(me, 'Grizzly Bears'), nc = put(me, "Nature's Chosen");
  const c = { text: 'Activate only if enchanted creature is white and untapped' };
  nc.attachedTo = lion;
  check('Nature\'s Chosen: on an untapped white creature — true', F.condition(me, c, { src: nc }) === true);
  lion.tapped = true;
  check('…tapped: false', F.condition(me, c, { src: nc }) === false);
  nc.attachedTo = bear;
  check('…on an untapped green creature: false', F.condition(me, c, { src: nc }) === false);
}

// ───────────────────────────── Getaway Glamer condition ─────────────────────────────
console.log('Getaway Glamer condition');
{
  const { t, g, put } = pod([['Hill Giant', 'Grizzly Bears'], ['Craw Wurm'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  const hg = put(me, 'Hill Giant'), bear = put(me, 'Grizzly Bears');
  const c = { text: 'if no other creature has greater power' };
  check('Getaway Glamer: "if no other creature has greater power" — Hill Giant, the biggest: true', F.condition(me, c, { last: [hg] }) === true);
  check('…Grizzly Bears, smaller than the Giant: false', F.condition(me, c, { last: [bear] }) === false);
  put(op, 'Craw Wurm');
  check("…an opponent's Craw Wurm (6 power) is bigger than the Giant: false", F.condition(me, c, { last: [hg] }) === false);
}

// ───────────────────────────── Koll condition ─────────────────────────────
console.log('Koll, the Forgemaster condition');
{
  const { t, g, put } = pod([['Koll, the Forgemaster', 'Short Sword', 'Craw Wurm', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  put(me, 'Koll, the Forgemaster');
  const bear = put(me, 'Craw Wurm'), hg = put(me, 'Hill Giant'), sw = put(me, 'Short Sword');
  sw.attachedTo = bear; me.dirty && me.dirty();
  me.destroy(bear); resolveAll(t, me);
  check('Koll: an equipped Craw Wurm dies — "if it was enchanted or equipped": back to its owner\'s hand', bear.zone === 'hand', bear.zone);
  me.destroy(hg); resolveAll(t, me);
  check('…a bare Hill Giant dies: stays in the graveyard', hg.zone === 'graveyard', hg.zone);
}

// ───────────────────────────── Faerie Fencing condition ─────────────────────────────
console.log('Faerie Fencing condition');
{
  const { t, g, put } = pod([['Faerie Fencing', 'Faerie Seer', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const ff = put(me, 'Faerie Fencing', 'hand');
  const c = { text: 'if you controlled a Faerie as you cast this spell' };
  check('Faerie Fencing: no Faerie: false', F.condition(me, c, { src: ff }) === false);
  put(me, 'Hill Giant');
  check('…a Giant is no Faerie: false', F.condition(me, c, { src: ff }) === false);
  put(me, 'Faerie Seer');
  check('…Faerie Seer on the battlefield: true', F.condition(me, c, { src: ff }) === true);
}

// ───────────────────────────── Ephara condition ─────────────────────────────
console.log('Ephara, God of the Polis condition');
{
  const { t, g, put } = pod([['Ephara, God of the Polis', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const c = { text: 'if you had another creature enter the battlefield under your control last turn' };
  const step = x => { x.turnKey = (x.turnKey || 0) + 1; t.turnSeq = (t.turnSeq || 0) + 1; t._beginTurn(x); };
  step(me);
  const eph = put(me, 'Ephara, God of the Polis');
  step(g[1]);
  check('Ephara: only Ephara herself entered last turn: false', F.condition(me, c, { src: eph }) === false, t.turnId && t.turnId());
  step(me); put(me, 'Hill Giant'); step(g[1]);
  check('…Hill Giant entered last turn: true', F.condition(me, c, { src: eph }) === true);
  step(g[2]);
  check('…a turn later, nothing new: false', F.condition(me, c, { src: eph }) === false);
}

// ───────────────────────────── Firkraag condition ─────────────────────────────
console.log('Firkraag, Cunning Instigator condition');
for (const goaded of [true, false]) {
  const { t, g, put } = pod([['Firkraag, Cunning Instigator'], ['Hill Giant', 'Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1], op2 = g[2];
  const fk = put(me, 'Firkraag, Cunning Instigator');
  const hg = put(op, 'Hill Giant'); hg.sick = false;
  if (goaded) hg.goad = { by: me, forever: true };
  const h0 = me.you.hand.length;
  attackWith(t, op, [[hg, op2]]);
  const grew = ctr(fk, 'p1p1') === 1 || ((fk.counters || {})['+1/+1'] || 0) === 1, drew = me.you.hand.length - h0 === 1;
  check(goaded ? 'Firkraag: a goaded Hill Giant hits another opponent — "if that creature had to attack this combat": a counter and a card'
               : '…the Giant attacked of its own accord: nothing', goaded ? grew && drew : !grew && !drew, [fk.counters, me.you.hand.length - h0]);
}

// ───────────────────────────── Bonecache Overseer condition ─────────────────────────────
console.log('Bonecache Overseer condition');
{
  const { t, g, put } = pod([['Bonecache Overseer'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const bo = put(me, 'Bonecache Overseer');
  const c = { text: "Activate only if three or more cards left your graveyard this turn or if you've sacrificed a Food this turn" };
  check('Bonecache Overseer: neither half: false', F.condition(me, c, { src: bo }) === false);
  const food = me.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Food', types: 'Artifact — Food' }), {});
  me.sacrifice(food); me.flush();
  check('…a Food sacrificed this turn ("or if you\'ve sacrificed a Food"): true', F.condition(me, c, { src: bo }) === true);
}

// ───────────────────────────── Oathkeeper / Jason Bright conditions ─────────────────────────────
console.log("Oathkeeper, Takeno's Daisho condition");
{
  const { t, g, put } = pod([["Oathkeeper, Takeno's Daisho", 'Devoted Retainer', 'Hill Giant', 'Craw Wurm'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const ok = put(me, "Oathkeeper, Takeno's Daisho"), sam = put(me, 'Devoted Retainer'), hg = put(me, 'Hill Giant');
  ok.attachedTo = sam; me.destroy(sam); resolveAll(t, me);
  check('Oathkeeper: the equipped Samurai dies — "return that card to the battlefield … if it\'s a Samurai card": back', sam.zone === 'battlefield', sam.zone);
  ok.attachedTo = hg; me.destroy(hg); resolveAll(t, me);
  check('…the equipped Hill Giant (a Giant) dies: stays in the graveyard', hg.zone === 'graveyard', hg.zone);
}
console.log('Jason Bright, Glowing Prophet condition');
{
  const { t, g, put } = pod([['Jason Bright, Glowing Prophet', 'Walking Corpse', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  put(me, 'Jason Bright, Glowing Prophet');
  const gd = put(me, 'Walking Corpse');
  let h0 = me.you.hand.length;
  me.destroy(gd); resolveAll(t, me);
  check('Jason Bright: a 2/2 Zombie at its base power dies — "if its power was different from its base power": no card', me.you.hand.length - h0 === 0 || (me.you.hand.length - h0 === 1 && me.you.hand.some(o => o.def.name !== 'Walking Corpse') && false), me.you.hand.length - h0);
  const gd2 = put(me, 'Walking Corpse'); gd2.counters = Object.assign({}, gd2.counters, { '+1/+1': 1 }); me.dirty && me.dirty();
  h0 = me.you.hand.length;
  me.destroy(gd2); resolveAll(t, me);
  check('…a Zombie with a +1/+1 counter (3 power, base 2) dies: a card', me.you.hand.length - h0 === 1, me.you.hand.length - h0);
}

// ───────────────────────────── Leader's Talent condition ─────────────────────────────
console.log("Leader's Talent condition");
for (const [lvl, ctrd, want] of [[2, true, 2], [2, false, 0], [1, true, 0]]) {
  const { t, g, put } = pod([["Leader's Talent", 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const lt = put(me, "Leader's Talent"); lt.level = lvl;
  const hg = put(me, 'Hill Giant'); if (ctrd) { hg.counters = Object.assign({}, hg.counters, { '+1/+1': 1 }); me.dirty && me.dirty(); }
  const l0 = me.you.life;
  me.destroy(hg); resolveAll(t, me);
  check(`Leader's Talent at level ${lvl}: a creature ${ctrd ? 'with' : 'without'} a counter leaves — "Level 2; if it had a counter on it, you gain 2 life": ${want}`, me.you.life - l0 === want, me.you.life - l0);
}

// ───────────────────────────── played-from conditions ─────────────────────────────
console.log('Visions of Phyrexia / Spider-Man 2099 conditions');
{
  const { t, g, put } = pod([['Forest', 'Island'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const vis = { text: "if you didn't play a card from exile this turn" }, spd = { text: "if you've played a land or cast a spell this turn from anywhere other than your hand" };
  check('nothing played: Visions true, Spider-Man false', F.condition(me, vis, {}) === true && F.condition(me, spd, {}) === false);
  const f = put(me, 'Forest', 'hand'); me.playLand(f); me.flush();
  check('…a land from your hand: still Visions true, Spider-Man false', F.condition(me, vis, {}) === true && F.condition(me, spd, {}) === false);
  const i = put(me, 'Island', 'exile'); me.playLand(i); me.flush();
  check('…a land played from exile: Visions false, Spider-Man true', i.zone === 'battlefield' && F.condition(me, vis, {}) === false && F.condition(me, spd, {}) === true, i.zone);
}

// ───────────────────────────── attacked-with-a-kind conditions ─────────────────────────────
console.log('Avengers Assemble! / Deepway Navigator conditions');
{
  const { t, g, put } = pod([['Hill Giant', 'Coral Merfolk x3', 'Skyward Spider'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  const dn = { text: 'As long as you attacked with three or more Merfolk this turn' };
  const av = { text: 'if you attacked with a Hero this turn or a Hero entered the battlefield under your control this turn' };
  const ms = [put(me, 'Coral Merfolk'), put(me, 'Coral Merfolk'), put(me, 'Coral Merfolk')]; const hg = put(me, 'Hill Giant');
  for (const o of ms.concat(hg)) o.sick = false;
  check('no attack yet: Deepway false', F.condition(me, dn, {}) === false);
  attackWith(t, me, [[ms[0], op], [ms[1], op], [hg, op]]);
  check('…two Merfolk and a Giant attacked: Deepway still false', F.condition(me, dn, {}) === false);
  check('…no Hero attacked or entered: Avengers false', F.condition(me, av, {}) === false);
  put(me, 'Skyward Spider');
  check('…a Hero entered under your control: Avengers true', F.condition(me, av, {}) === true);
}
{
  const { t, g, put } = pod([['Hill Giant', 'Coral Merfolk x3'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  const ms = [put(me, 'Coral Merfolk'), put(me, 'Coral Merfolk'), put(me, 'Coral Merfolk')];
  for (const o of ms) o.sick = false;
  attackWith(t, me, ms.map(o => [o, op]));
  check('…three Merfolk attacked: Deepway true', F.condition(me, { text: 'As long as you attacked with three or more Merfolk this turn' }, {}) === true);
}

// ───────────────────────────── Nemesis Phoenix condition ─────────────────────────────
console.log('Nemesis Phoenix condition');
{
  const { t, g, put } = pod([['Hill Giant', 'Coral Merfolk x2'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1], op2 = g[2];
  const [a, b] = [put(me, 'Coral Merfolk'), put(me, 'Coral Merfolk')];
  const c = { text: "Activate only if you're attacking two or more opponents" };
  check('Nemesis Phoenix: not in combat: false', F.condition(me, c, {}) === false);
  const saved = me.combat;
  a.defending = { game: op }; b.defending = { game: op };
  me.combat = { attackers: [a, b], declared: [a, b] };
  check('…both attackers at one opponent: false', F.condition(me, c, {}) === false);
  b.defending = { game: op2 };
  check('…one at each of two opponents: true', F.condition(me, c, {}) === true);
  me.combat = saved; a.defending = b.defending = null;
}

// ───────────────────────────── Mirkwood Trapper condition ─────────────────────────────
console.log('Mirkwood Trapper condition');
{
  const { t, g, put } = pod([['Mirkwood Trapper'], ['Hill Giant', 'Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1], op2 = g[2];
  const mt = put(me, 'Mirkwood Trapper');
  const hg = put(op, 'Hill Giant');
  const c = { text: "if they aren't attacking you" }, ctx = { src: mt, evt: { opp: { game: op } } };
  const saved = op.combat;
  hg.defending = { game: op2 }; op.combat = { attackers: [hg], declared: [hg] };
  check('Mirkwood Trapper: "if they aren\'t attacking you" — the attacker is at another player: true', F.condition(me, c, ctx) === true);
  hg.defending = { game: me };
  check('…the attacker is at the Trapper\'s controller: false', F.condition(me, c, ctx) === false);
  op.combat = saved; hg.defending = null;
}

// ───────────────────────────── "unless they …" conditions ─────────────────────────────
console.log('Crimson Honor Guard / Skullcage conditions');
{
  const { t, g, put } = pod([['Hill Giant'], ['Grizzly Bears', 'Forest x5'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  const ctx = { evt: { opp: { game: op } } };
  const chg = { text: 'unless they control a commander' }, sk = { text: 'unless they have exactly three or exactly four cards in hand' };
  check('Crimson Honor Guard: the player controls no commander: the damage is dealt (true)', F.condition(me, chg, ctx) === true, op.bf.map(o => o.def.name));
  const cmd = put(op, 'Grizzly Bears');
  check('…their commander on the battlefield: no damage (false)', cmd.isCommander === true && F.condition(me, chg, ctx) === false, cmd.isCommander);
  for (const o of op.you.hand.slice()) op.move(o, 'library');
  for (const [n, want] of [[2, true], [3, false], [4, false], [5, true]]) {
    while (op.you.hand.length < n) op.move(op.you.library[0], 'hand');
    check(`Skullcage: ${n} cards in hand — ${want ? 'damage' : 'none'}`, F.condition(me, sk, ctx) === want, op.you.hand.length);
  }
}

// ───────────────────────────── Laboratory Drudge condition ─────────────────────────────
console.log('Laboratory Drudge condition');
{
  const { t, g, put } = pod([['Hill Giant', 'Forest'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const c = { text: "if you've cast a spell from a graveyard or activated an ability of a card in a graveyard this turn" };
  check('Laboratory Drudge: nothing from a graveyard: false', F.condition(me, c, {}) === false);
  const f = put(me, 'Forest', 'graveyard'); me.playLand(f); me.flush();
  check('…a land played from the graveyard is no spell cast: false', f.zone === 'battlefield' && F.condition(me, c, {}) === false, f.zone);
  me.notePlayFrom('graveyard', true);
  check('…a spell cast from the graveyard: true', F.condition(me, c, {}) === true);
}

// ───────────────────────────── Cavernous Maw condition ─────────────────────────────
console.log('Cavernous Maw condition');
{
  const { t, g, put } = pod([['Hill Giant', 'Cavernous Maw', 'Echoing Deeps x3'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const maw = put(me, 'Cavernous Maw');
  const c = { text: 'Activate only if the number of other Caves you control plus the number of Cave cards in your graveyard is three or greater' };
  check('Cavernous Maw: itself alone (it is not "other"): false', F.condition(me, c, { src: maw }) === false);
  put(me, 'Echoing Deeps'); put(me, 'Echoing Deeps', 'graveyard');
  check('…one other Cave in play and one in the graveyard (2): false', F.condition(me, c, { src: maw }) === false);
  put(me, 'Echoing Deeps', 'graveyard');
  check('…and a second in the graveyard (3): true', F.condition(me, c, { src: maw }) === true);
}

// ───────────────────────────── Undercellar Sweep condition ─────────────────────────────
console.log('Undercellar Sweep condition');
{
  const { t, g, put } = pod([['Hill Giant', 'Coral Merfolk'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1], op2 = g[2];
  const a = put(me, 'Coral Merfolk');
  const c = { text: "if you or a player you're attacking has the initiative" };
  const saved = me.combat;
  t.initiative = op;
  check('Undercellar Sweep: an opponent has the initiative, no combat: false', F.condition(me, c, {}) === false);
  a.defending = { game: op2 }; me.combat = { attackers: [a], declared: [a] };
  check('…attacking a different opponent: false', F.condition(me, c, {}) === false);
  a.defending = { game: op };
  check('…attacking the player with the initiative: true', F.condition(me, c, {}) === true);
  me.combat = saved; a.defending = null; t.initiative = me;
  check('…you have it: true', F.condition(me, c, {}) === true);
  t.initiative = null;
}

// ───────────────────────────── Taeko condition ─────────────────────────────
console.log('Taeko, the Patient Avalanche condition');
{
  const { t, g, put } = pod([['Hill Giant', 'Taeko, the Patient Avalanche', 'Coral Merfolk', 'Craw Wurm'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const tk = put(me, 'Taeko, the Patient Avalanche'), cm = put(me, 'Coral Merfolk'), cw = put(me, 'Craw Wurm');
  me.destroy(cm); resolveAll(t, me);
  check('Taeko: another creature dies — "if it didn\'t die": no counter', ctr(tk) === 0, ctr(tk));
  me.move(cw, 'hand'); me.flush(); resolveAll(t, me);
  check('…another creature is returned to hand: a +1/+1 counter', ctr(tk) === 1, ctr(tk));
}

// ───────────────────────────── Berg Strider condition ─────────────────────────────
console.log('Berg Strider condition');
{
  const { t, g, put } = pod([['Hill Giant', 'Coral Merfolk'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const o = put(me, 'Coral Merfolk');
  const c = { text: 'If {S} was spent to cast this spell' };
  o.spentSnow = [];
  check('Berg Strider: no snow mana spent: false', F.condition(me, c, { src: o }) === false);
  o.spentSnow = ['C'];
  check('…colorless mana from a snow source (any {S}): true', F.condition(me, c, { src: o }) === true);
  check('…Boreal Outrider\'s "of any of its colors" still wants a colour of the spell: false', F.condition(me, { text: "if {S} of any of that spell's colors was spent to cast it" }, { src: o }) === false);
}

// ───────────────────────────── Aradesh condition ─────────────────────────────
console.log('Aradesh, the Founder condition');
for (const doIt of [true, false]) {
  const { t, g, put } = pod([['Craw Wurm', 'Aradesh, the Founder', 'Hill Giant'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0], op = g[1];
  const ar = put(me, 'Aradesh, the Founder'), hg = put(me, 'Hill Giant'); ar.sick = hg.sick = false;
  me.pilot.chooseEnlist = (h, o, cands) => (doIt ? cands[0] : null);
  attackWith(t, me, [[ar, op]]);
  const ds = me.hasKw(ar, 'double strike') || me.hasKw(ar, 'double_strike');
  check(doIt ? 'Aradesh enlists the Hill Giant — "if it enlisted a creature this combat": double strike' : '…no creature enlisted: no double strike', doIt ? ds : !ds, ds);
}

// ───────────────────────────── Leonardo condition ─────────────────────────────
console.log('Leonardo, Leader in Blue condition');
{
  const { t, g, put } = pod([['Craw Wurm', 'Leonardo, Leader in Blue'], ['Grizzly Bears'], ['Grizzly Bears']]);
  const me = g[0];
  const le = put(me, 'Leonardo, Leader in Blue');
  const c = { text: 'if his sneak cost was paid' };
  check('Leonardo: put onto the battlefield (not cast for sneak): false', F.condition(me, c, { src: le }) === false);
  le.sneakPaid = true;
  check('…cast for its sneak cost: true', F.condition(me, c, { src: le }) === true);
  me.move(le, 'hand'); me.move(le, 'battlefield'); me.flush();
  check('…a new object after it left: false again', F.condition(me, c, { src: le }) === false);
}

// ───────────────────────────── Curse of Opulence ─────────────────────────────
console.log('Curse of Opulence');
{
  const { t, g, put } = pod([['Curse of Opulence', 'Hill Giant'], ['Craw Wurm', 'Memnite'], ['Hill Giant']]);
  const me = g[0], op = g[1], op2 = g[2];
  lands(me, put, 'Mountain', 2);
  me.pilot.choosePlayerForAura = () => op2;
  const r = cast(t, me, put, 'Curse of Opulence');
  check('"Enchant player": {R}, it enchants the chosen player', !!r.info && r.info.cost.mv === 1 && r.o.enchantsPlayer === op2, r.o.zone);
  const gold = h => tokens(h, 'Gold').length;
  const wurm = put(op, 'Craw Wurm'), mem = put(op, 'Memnite');
  attackWith(t, op, [[wurm, op2]]);
  check('"Whenever enchanted player is attacked, create a Gold token": the Curse\'s controller gets one', gold(me) === 1, gold(me));
  check('"Each opponent attacking that player does the same": the attacking opponent gets one too; the attacked player none', gold(op) === 1 && gold(op2) === 0, [gold(op), gold(op2)]);
  attackWith(t, op, [[mem, me]]);
  check('another player attacked (you): nothing', gold(me) === 1 && gold(op) === 1, [gold(me), gold(op)]);
  const gh = put(me, 'Hill Giant'); attackWith(t, me, [[gh, op2]]);
  check('you attack the enchanted player: one Gold for you, none for the opponent who did not attack', gold(me) === 2 && gold(op) === 1, [gold(me), gold(op)]);
  const gt = tokens(me, 'Gold')[0];
  check('a Gold token: an artifact with "Sacrifice this token: Add one mana of any color."', [...gt.def.types].join() === 'artifact' && /sacrifice this token: add one mana of any colou?r/i.test(gt.def.text || ''), gt.def.text);
  check('nothing flagged', !skipsOf(me, 'Curse of Opulence').length && !skipsOf(op, 'Curse of Opulence').length);
}

// ───────────────────────────── Darkstar Augur ─────────────────────────────
console.log('Darkstar Augur');
{
  const { t, g, put } = pod([['Darkstar Augur x2', 'Hill Giant', 'Craw Wurm'], ['Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 6);
  const a = put(me, 'Darkstar Augur');
  check('"Flying": a 2/3 flier', pt(a) === '2/3' && me.hasKw(a, 'flying'), pt(a));
  const wurm = toTop(me, 'Craw Wurm'), l0 = me.you.life;
  t.active = me; me.emit('upkeep'); resolveAll(t, me);
  check('"At the beginning of your upkeep, reveal the top card of your library and put that card into your hand"', wurm.zone === 'hand', wurm.zone);
  check('"You lose life equal to its mana value": Craw Wurm, 6', me.you.life === l0 - 6, l0 - me.you.life);
  const sw = toTop(me, 'Swamp'), l1 = me.you.life;
  me.emit('upkeep'); resolveAll(t, me);
  check('a land on top: into your hand, no life lost (mana value 0)', sw.zone === 'hand' && me.you.life === l1, me.you.life - l1);
  const l2 = me.you.life, lib = me.you.library.length;
  t.active = op; op.emit('upkeep'); resolveAll(t, me);
  check('not on an opponent\'s upkeep', me.you.life === l2 && me.you.library.length === lib);
  // Offspring {B}: an additional {B}; a 1/1 token copy when it enters
  t.active = me; me.phase = 'main1';
  me.pilot.wantsOptional = () => 1;
  const r = cast(t, me, put, 'Darkstar Augur');
  const tok = tokens(me, 'Darkstar Augur');
  check('"Offspring {B}": paid ({2}{B}{B} in all), a 1/1 token copy of it enters', !!r.info && tok.length === 1 && pt(tok[0]) === '1/1' && me.hasKw(tok[0], 'flying'), { n: tok.length, pt: tok[0] && pt(tok[0]), mv: r.info && r.info.cost.mv });
  check('nothing flagged', !skipsOf(me, 'Darkstar Augur').length, skipsOf(me, 'Darkstar Augur'));
}

// ───────────────────────────── Full Throttle ─────────────────────────────
console.log('Full Throttle');
{
  const { t, g, put } = pod([['Full Throttle', 'Hill Giant', 'Memnite'], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 6);
  const gi = put(me, 'Hill Giant'), mm = put(me, 'Memnite');
  mm.tapped = true;
  const r = cast(t, me, put, 'Full Throttle');
  check('"After this main phase, there are two additional combat phases": cast in the first main phase, two more combats', !!r.info && me.extraCombats === 2, me.extraCombats);
  const seen = pushes(t);
  attackWith(t, me, [[gi, op]]);
  check('first combat: Hill Giant attacks (tapped after)', op.you.life === 37 && gi.tapped, op.you.life);
  attackWith(t, me, [[gi, op]]);
  check('"At the beginning of each combat this turn, untap all creatures that attacked this turn": a trigger on the stack; Hill Giant untaps and attacks again', op.you.life === 34 && logOf(me).filter(l => /Full Throttle triggers \(delayed\)/.test(l)).length === 2, { life: op.you.life, labels: seen.map(i => i.label) });
  check('a creature that did not attack (tapped Memnite) stays tapped', mm.tapped === true);
  check('nothing flagged', !skipsOf(me, 'Full Throttle').length, skipsOf(me, 'Full Throttle'));
}
{
  // cast in the second main phase: the two combats come after it (the whole turn played by the engine)
  const { t, g, put } = pod([['Full Throttle', 'Hill Giant'], ['Craw Wurm']]);
  const me = g[0];
  lands(me, put, 'Mountain', 6);
  me.phase = 'main2'; t.active = me; me.phaseQ = [];       // the turn's phases still to come (Game#yourTurn): none after main 2
  const r = cast(t, me, put, 'Full Throttle');
  check('cast in the second main phase: two additional combat phases after it', !!r.info && me.phaseQ.join() === 'combat,combat', me.phaseQ);
}

// ───────────────────────────── Ninja Teen ─────────────────────────────
console.log('Ninja Teen — a Class');
{
  const { t, g, put } = pod([['Ninja Teen', 'Hill Giant', 'Craw Wurm', 'Memnite'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 12);
  const nt = put(me, 'Ninja Teen'), gi = put(me, 'Hill Giant');
  const L2 = nt.def.activated.find(r => r.levelUp === 2), L3 = nt.def.activated.find(r => r.levelUp === 3);
  t.active = me; me.phase = 'main1';
  check('level 1: creatures get nothing; Level 3 cannot be gained before level 2', (nt.level || 1) === 1 && pt(gi) === '3/3' && !me.hasKw(gi, 'menace') && !me.activatable(nt, L3), pt(gi));
  const l0 = op.you.life;
  me.destroy(put(me, 'Memnite')); resolveAll(t, me);
  check('"Whenever a creature you control leaves the battlefield, each opponent loses 1 life"', op.you.life === l0 - 1, l0 - op.you.life);
  me.move(gi, 'hand'); resolveAll(t, me);
  check('…bounced to hand counts too (leaves the battlefield)', op.you.life === l0 - 2, l0 - op.you.life);
  const gi2 = put(me, 'Hill Giant');
  t.active = op;
  check('"{1}{B}: Level 2" only as a sorcery (not on an opponent\'s turn)', !me.activatable(nt, L2));
  t.active = me;
  const seen = pushes(t);
  me.activate(nt, L2, me.activatable(nt, L2)); resolveAll(t, me);
  check('"{1}{B}: Level 2": an activated ability that uses the stack (716.2a), level 2 on resolution', nt.level === 2 && seen.some(it => it.kind === 'ability' && it.src === nt), { lvl: nt.level, items: seen.map(i => i.kind + ':' + (i.label || '')) });
  check('"Creatures you control get +1/+0 and have menace" at level 2', pt(gi2) === '4/3' && me.hasKw(gi2, 'menace') && !op.hasKw(op.bf.find(o => o.def.name === 'Hill Giant') || put(op, 'Hill Giant'), 'menace'), pt(gi2));
  check('level 2 cannot be gained again', !me.activatable(nt, L2));
  me.activate(nt, L3, me.activatable(nt, L3)); resolveAll(t, me);
  check('"{B}: Level 3"', nt.level === 3);
  const wurm = put(me, 'Craw Wurm', 'graveyard');
  gi2.sick = false; me.phase = 'combat'; me.combat = { attackers: [gi2], blocked: new Set() }; gi2.attacking = true; me.attackPlan = new Map([[gi2, me.opps[0]]]);
  const opt = me.ninjutsuOptions().find(o => o.obj === wurm);
  check('"Creature cards in your graveyard have sneak {3}{B}"', !!opt && opt.sneak && opt.cost.mv === 4, opt && opt.cost);
  let casts = 0; const em = me.emit.bind(me); me.emit = (ev, p) => { if (ev === 'cast_spell') casts++; return em(ev, p); };
  const seen2 = pushes(t);
  if (opt) { me.ninjutsu(wurm, gi2, opt); resolveAll(t, me); }
  check('"You may cast creature spells from your graveyard using their sneak abilities": Craw Wurm is CAST (a spell on the stack), the unblocked Hill Giant returns to hand', casts === 1 && seen2.some(it => it.kind === 'spell' && it.obj === wurm) && gi2.zone === 'hand', { casts, kinds: seen2.map(i => i.kind), gi: gi2.zone });
  check('…and it enters tapped and attacking', wurm.zone === 'battlefield' && wurm.tapped && wurm.attacking, { z: wurm.zone, t: wurm.tapped, a: wurm.attacking });
  check('nothing flagged', !skipsOf(me, 'Ninja Teen').length, skipsOf(me, 'Ninja Teen'));
}

// ───────────────────────────── Ojer Axonil, Deepest Might // Temple of Power ─────────────────────────────
console.log('Ojer Axonil, Deepest Might // Temple of Power');
{
  const { t, g, put } = pod([['Ojer Axonil, Deepest Might', 'Shock x4', 'Hill Giant'], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 12);
  const oj = put(me, 'Ojer Axonil, Deepest Might'), wurm = put(op, 'Craw Wurm');
  check('"Trample": a 4/4 trampler', pt(oj) === '4/4' && me.hasKw(oj, 'trample'), pt(oj));
  me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] });
  let l = op.you.life; cast(t, me, put, 'Shock');
  check('"If a red source you control would deal noncombat damage less than Ojer Axonil\'s power to an opponent, it deals damage equal to his power instead": Shock deals 4', l - op.you.life === 4, l - op.you.life);
  me.pilot.chooseAnyTarget = () => ({ obj: wurm });
  cast(t, me, put, 'Shock');
  check('…not to a creature: Shock deals 2 to Craw Wurm', wurm.damage === 2, wurm.damage);
  me.destroy(oj); resolveAll(t, me);
  check('"When Ojer Axonil dies, return it to the battlefield tapped and transformed": Temple of Power, tapped', oj.zone === 'battlefield' && oj.def.name === 'Temple of Power' && oj.tapped && !me.isCreature(oj), { n: oj.def.name, t: oj.tapped });
  check('Temple of Power: "{T}: Add {R}"', oj.def.manaAbilities.length === 1 && /Add \{R\}/.test(oj.def.manaAbilities[0].a.text));
}
{
  const { t, g, put } = pod([['Ojer Axonil, Deepest Might', 'Shock x4', 'Darkstar Augur'], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 12);
  const oj = put(me, 'Ojer Axonil, Deepest Might'); me.destroy(oj); resolveAll(t, me);
  oj.tapped = false; t.active = me; me.phase = 'main1';
  const tr = oj.def.activated.find(r => /Transform/.test(r.a.text));
  me.pilot.chooseAnyTarget = () => ({ opp: me.opps[0] });
  check('"Activate only if red sources you controlled dealt 4 or more noncombat damage this turn": none yet — no', !me.activatable(oj, tr));
  cast(t, me, put, 'Shock');
  check('one Shock (2): still no', !me.activatable(oj, tr), me.redNc);
  cast(t, me, put, 'Shock');
  check('two Shocks (4): it can be activated', !!me.activatable(oj, tr), me.redNc);
  t.active = op;
  check('"…and only as a sorcery": not on an opponent\'s turn', !me.activatable(oj, tr));
  t.active = me;
  me.activate(oj, tr, me.activatable(oj, tr)); resolveAll(t, me);
  check('"{2}{R}, {T}: Transform this land": Ojer Axonil again', !oj.frontDef && me.isCreature(oj) && pt(oj) === '4/4', oj.def.name);
  check('nothing flagged', !skipsOf(me, oj.def.name).length, skipsOf(me, oj.def.name));
}

// ───────────────────────────── Postmortem Professor ─────────────────────────────
console.log('Postmortem Professor');
{
  const { t, g, put } = pod([['Postmortem Professor', 'Lightning Bolt', 'Hill Giant', 'Divination'], ['Memnite']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 4);
  const p = put(me, 'Postmortem Professor');
  const mem = put(op, 'Memnite');
  const hg = put(me, 'Hill Giant', 'hand'); me.move(hg, 'battlefield'); hg.sick = false;
  check('"This creature can\'t block" (a Hill Giant beside it can)', !t.canBlock(me, p, op, mem) && !!t.canBlock(me, hg, op, mem));
  me.move(hg, 'graveyard');
  const ol = op.you.life, ml = me.you.life;
  attackWith(t, op, [[mem, me]]);
  check('…it does not block an attacking Memnite (you take 1)', me.you.life === ml - 1, ml - me.you.life);
  const ml2 = me.you.life;
  attackWith(t, me, [[p, op]]);
  check('"Whenever this creature attacks, each opponent loses 1 life and you gain 1 life" (plus its 2 combat damage)', op.you.life === ol - 3 && me.you.life === ml2 + 1, [ol - op.you.life, me.you.life - ml2]);
  me.move(p, 'graveyard'); put(me, 'Hill Giant', 'graveyard');
  const rec = p.def.gyAbilities[0];
  check('the ability works from the graveyard only (not a battlefield ability)', !!rec && !p.def.activated.some(r => /Return this card/.test(r.a.text || '')));
  check('no instant or sorcery card in the graveyard (only a creature card): it cannot be activated', !me.graveyardActivatable(p, rec));
  const bolt = put(me, 'Lightning Bolt', 'graveyard'), div = put(me, 'Divination', 'graveyard');
  let offered = null; me.pilot.chooseExileFromGraveyard = (gg, c, n) => { offered = names(c); return [div]; };
  const info = me.graveyardActivatable(p, rec);
  check('with an instant and a sorcery there: it can be activated', !!info);
  me.activateFromGraveyard(p, rec, info); resolveAll(t, me);
  check('"Exile an instant or sorcery card from your graveyard" (the cost): the chosen one (Divination) is exiled; the Bolt stays', div.zone === 'exile' && bolt.zone === 'graveyard' && offered.join() === ['Divination', 'Lightning Bolt'].join(), { offered, div: div.zone, bolt: bolt.zone });
  check('"Return this card from your graveyard to the battlefield"', p.zone === 'battlefield', p.zone);
  check('nothing flagged', !skipsOf(me, 'Postmortem Professor').length, skipsOf(me, 'Postmortem Professor'));
}

// ───────────────────────────── Rose Room Treasurer ─────────────────────────────
console.log('Rose Room Treasurer');
{
  const { t, g, put } = pod([['Rose Room Treasurer', 'Memnite x5'], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Mountain', 3);
  const rr = put(me, 'Rose Room Treasurer'), wurm = put(op, 'Craw Wurm');
  const ms = me.you.library.filter(o => o.def.name === 'Memnite');
  const enter = m => { me.move(m, 'battlefield'); resolveAll(t, me); };
  enter(ms[0]);
  check('"Whenever another creature you control enters, create a Treasure token if this is the first … time"', tokens(me, 'Treasure').length === 1, tokens(me, 'Treasure').length);
  enter(ms[1]);
  check('"…or second time this ability has resolved this turn": a second Treasure', tokens(me, 'Treasure').length === 2);
  let asked = null; me.pilot.choosePayX = (gg, src, max) => { asked = max; return 4; };
  me.pilot.chooseAnyTarget = () => ({ obj: wurm });
  const seen = pushes(t);
  enter(ms[2]);
  check('"Otherwise, you may pay {X}": the third time, no Treasure; X offered up to all you can pay (3 lands + 2 Treasures = 5)', tokens(me, 'Treasure').length <= 2 && asked === 5, { asked, tr: tokens(me, 'Treasure').length });
  check('"When you do, this creature deals X damage to any target": a reflexive trigger on the stack; 4 damage kills Craw Wurm (6/4)', wurm.zone === 'graveyard' && logOf(me).some(l => /Rose Room Treasurer triggers \(delayed\)/.test(l)), { z: wurm.zone, labels: seen.map(i => i.label) });
  me.pilot.choosePayX = () => 0; const l = op.you.life;
  enter(ms[3]);
  check('declined (X = 0): nothing happens', op.you.life === l && tokens(me, 'Treasure').length <= 2);
  me.turnKey = 'y2'; for (const o of me.bf) o.tapped = false; me.dirty();
  const n0 = tokens(me, 'Treasure').length;
  enter(ms[4]);
  check('a new turn: Treasure again', tokens(me, 'Treasure').length === n0 + 1, tokens(me, 'Treasure').length - n0);
  const n1 = tokens(me, 'Treasure').length; op.move(op.you.library[0], 'hand'); const om = put(op, 'Craw Wurm', 'graveyard'); op.move(om, 'battlefield'); resolveAll(t, me);
  check('an opponent\'s creature entering: no trigger', tokens(me, 'Treasure').length === n1, tokens(me, 'Treasure').length - n1);
  check('nothing flagged', !skipsOf(me, 'Rose Room Treasurer').length, skipsOf(me, 'Rose Room Treasurer'));
}

// ───────────────────────────── Activation conditions (shared; Greenhilt Trainee in Thranduil's deck) ─────────────────────────────
console.log('Greenhilt Trainee — "{T}: Target creature gets +4/+4 until end of turn. Activate only if this creature\'s power is 4 or greater."');
{
  const { t, g, put } = pod([['Greenhilt Trainee', 'Hill Giant'], ['Craw Wurm']]);
  const me = g[0];
  lands(me, put, 'Forest', 4);
  const gt = put(me, 'Greenhilt Trainee'), gi = put(me, 'Hill Giant');
  t.active = me; me.phase = 'main1';
  const r = gt.def.activated[0];
  check('a 2/3: power 2 — it cannot be activated', pt(gt) === '2/3' && !me.activatable(gt, r), pt(gt));
  me.addCounter(gt, '+1/+1', 1); me.dirty();
  check('power 3: still not', !me.activatable(gt, r), pt(gt));
  me.addCounter(gt, '+1/+1', 1); me.dirty();
  const info = me.activatable(gt, r);
  check('power 4 (two +1/+1 counters): it can be activated', !!info, pt(gt));
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(gi) ? [gi] : [];
  me.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => ((legal ? legal() : c).includes(gi) ? [gi] : []);
  if (info) { me.activate(gt, r, info); resolveAll(t, me); }
  check('"{T}: Target creature gets +4/+4 until end of turn": Hill Giant 7/7, the Trainee tapped', pt(gi) === '7/7' && gt.tapped, { gi: pt(gi), tapped: gt.tapped });
  check('nothing flagged', !skipsOf(me, 'Greenhilt Trainee').length, skipsOf(me, 'Greenhilt Trainee'));
}
console.log('An "Activate only if …" condition the engine cannot read: the ability cannot be activated, and the card is flagged');
{
  const { t, g, put } = pod([['Greenhilt Trainee'], ['Craw Wurm']]);
  const me = g[0];
  const gt = put(me, 'Greenhilt Trainee');
  const a = { text: '{T}: Draw a card. Activate only if the moon is full.' };
  check('Game#activationCondition: false (not allowed through), and a gap is recorded for the card', me.activationCondition(gt, a) === false && skipsOf(me, 'Greenhilt Trainee').some(x => /activation condition not read/.test(x)), skipsOf(me, 'Greenhilt Trainee'));
  check('no condition at all: true', me.activationCondition(gt, { text: '{T}: Draw a card.' }) === true);
}

// ───────────────────────────── Tempt with Vengeance ─────────────────────────────
console.log('Tempt with Vengeance — "Tempting offer — Create X 1/1 red Elemental creature tokens with haste. Each opponent may create X 1/1 red Elemental creature tokens with haste. For each opponent who does, create X 1/1 red Elemental creature tokens with haste."');
for (const accept of [[true, false], [true, true], [false, false]]) {
  const { t, g, put } = pod([['Tempt with Vengeance'], ['Craw Wurm'], ['Hill Giant']]);
  const me = g[0], op = g[1], op2 = g[2];
  lands(me, put, 'Mountain', 3);
  const asked = [];
  op.pilot.chooseMay = (h, c, text) => { asked.push(['op', text]); return accept[0]; };
  op2.pilot.chooseMay = (h, c, text) => { asked.push(['op2', text]); return accept[1]; };
  me.pilot.chooseX = () => 2; me.pilot.xFor = () => 2;
  const o = put(me, 'Tempt with Vengeance', 'hand'); t.active = me;
  const info = me.castable(o, 'hand'); if (info) info.x = 2;
  if (info) { me.cast(o, info); resolveAll(t, me); }
  const el = h => tokens(h, 'Elemental');
  const n = accept.filter(Boolean).length;
  const label = accept.map(a => (a ? 'accepts' : 'declines')).join(', ');
  check(`X = 2, opponents ${label}: each opponent is asked`, asked.length === 2 && /create X 1\/1 red Elemental creature tokens with haste/i.test(asked[0][1]), asked);
  check(`…you get 2 + 2 for each who does (${2 + 2 * n}); each accepting opponent gets 2, a declining one none`, el(me).length === 2 + 2 * n && el(op).length === (accept[0] ? 2 : 0) && el(op2).length === (accept[1] ? 2 : 0), [el(me).length, el(op).length, el(op2).length]);
  const tk = el(me)[0];
  check('…1/1 red Elementals with haste', !!tk && pt(tk) === '1/1' && me.hasKw(tk, 'haste') && (tk.def.colors || []).join() === 'R', tk && pt(tk));
  if (!accept[0] && !accept[1]) check('nothing flagged', !skipsOf(me, 'Tempt with Vengeance').length, skipsOf(me, 'Tempt with Vengeance'));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
