#!/usr/bin/env node
'use strict';
// engine2/sim (VN): the owner's Vren, the Relentless deck, card by card. Each card that was "unproven" in the strict deck
// check is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no
// DB; `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-vn.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F = require('../engine2/sim/filter');
const fx = require('./fixtures/playtest-cards-vn.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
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

console.log('module: VN (Vren deck)');
const resolveAll = (t, g) => { for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); };
const sick0 = g => { for (const o of g.bf) o.sick = false; };
const creatures = g => g.bf.filter(o => g.isCreature(o)).map(o => o.def.name).sort();

// ───────────────────────────── Akroan Horse ─────────────────────────────
console.log('Akroan Horse — "Defender / When this creature enters, an opponent gains control of it. / At the beginning of your upkeep, each opponent creates a 1/1 white Soldier creature token."');
{
  const { t, g, put } = pod([['Akroan Horse'], ['Memnite'], ['Ornithopter']]);
  const [me, op, th] = g; lands(me, put, 'Plains', 4);
  me.pilot.focusOpp = undefined;
  const r = cast(t, me, put, 'Akroan Horse'); resolveAll(t, me);
  check('it costs {4} and resolves; nothing skipped', r.info && r.info.cost.mv === 4 && !skipsOf(me, 'Akroan Horse').length, skipsOf(me, 'Akroan Horse'));
  const hold = [op, th].find(x => x.bf.some(o => o.def.name === 'Akroan Horse')), horse = hold && hold.bf.find(o => o.def.name === 'Akroan Horse');
  check('"When this creature enters, an opponent gains control of it": an opponent controls it now; you do not', !!horse && !me.bf.some(o => o.def.name === 'Akroan Horse'), [names(me.bf), names(op.bf), names(th.bf)]);
  check('defender: it has defender under its new controller', horse && hold.hasKw(horse, 'defender'));
  check('an artifact creature 0/4', horse && hold.isCreature(horse) && horse.def.types.has('artifact') && pt(horse) === '0/4', horse && pt(horse));
  const other = hold === op ? th : op;
  // "your upkeep" is its controller's: each of THEIR opponents (you and the third player) gets a Soldier
  t.active = hold; hold.emit('upkeep'); resolveAll(t, hold);
  const soldier = tokens(me, 'Soldier')[0];
  check('at the beginning of its controller\'s upkeep, each opponent of that player creates a Soldier: you and the other player, not its controller', tokens(me, 'Soldier').length === 1 && tokens(other, 'Soldier').length === 1 && tokens(hold, 'Soldier').length === 0, [tokens(me).length, tokens(other).length, tokens(hold).length]);
  check('the Soldier is a 1/1 white Soldier creature token', soldier && soldier.isToken && me.isCreature(soldier) && pt(soldier) === '1/1' && (soldier.def.colors || []).join('') === 'W' && soldier.def.subLc.includes('soldier'), soldier && [pt(soldier), soldier.def.colors]);
  t.active = me; me.emit('upkeep'); resolveAll(t, me);
  t.active = other; other.emit('upkeep'); resolveAll(t, other);
  check('not at the beginning of your (its owner\'s) upkeep, nor the other opponent\'s', tokens(me, 'Soldier').length === 1 && tokens(other, 'Soldier').length === 1 && tokens(hold, 'Soldier').length === 0);
  // its owner is still you: when it dies it goes to your graveyard
  hold.destroy(horse); resolveAll(t, hold);
  check('when it dies under the opponent it goes to its owner\'s graveyard (yours)', me.you.graveyard.some(o => o.def.name === 'Akroan Horse') && !hold.you.graveyard.some(o => o.def.name === 'Akroan Horse'), [names(me.you.graveyard), names(hold.you.graveyard)]);
}

// ───────────────────────────── Curse of the Swine ─────────────────────────────
console.log('Curse of the Swine — "Exile X target creatures. For each creature exiled this way, its controller creates a 2/2 green Boar creature token."');
{
  const { t, g, put } = pod([['Curse of the Swine', 'Hill Giant'], ['Memnite', 'Craw Wurm'], ['Ornithopter', 'Vampire Nighthawk']]);
  const [me, op, th] = g; const isl = lands(me, put, 'Island', 5);
  const gi = put(me, 'Hill Giant'), m = put(op, 'Memnite'), w = put(op, 'Craw Wurm'), o2 = put(th, 'Ornithopter'), vn = put(th, 'Vampire Nighthawk');
  let seenC = null;
  me.pilot.chooseX = () => 3;
  me.pilot.chooseEnemyTargets = (gg, c, n) => { seenC = { c: c.slice(), n }; return [m, w, o2].filter(x => c.includes(x)).slice(0, n); };
  const o = put(me, 'Curse of the Swine', 'hand'); const info = me.castable(o, 'hand');
  check('it costs {X}{U}{U}', info && /\{X\}\{U\}\{U\}/.test(info.cost.raw || ''), info && info.cost);
  if (info) { info.x = 3; me.cast(o, info); resolveAll(t, me); }
  check('X = 3 is paid: five lands tapped', isl.filter(l => l.tapped).length === 5, isl.filter(l => l.tapped).length);
  check('"Exile X target creatures": the three targets are exiled; the creature not targeted stays', m.zone === 'exile' && w.zone === 'exile' && o2.zone === 'exile' && vn.zone === 'battlefield' && gi.zone === 'battlefield', [m, w, o2, vn, gi].map(x => x.zone));
  const boar = tokens(op, 'Boar')[0];
  check('"For each creature exiled this way, its controller creates a 2/2 green Boar": two for the player who lost two, one for the player who lost one, none for you', tokens(op, 'Boar').length === 2 && tokens(th, 'Boar').length === 1 && tokens(me, 'Boar').length === 0, [tokens(op).length, tokens(th).length, tokens(me).length]);
  check('the Boar is a 2/2 green Boar creature token', boar && op.isCreature(boar) && pt(boar) === '2/2' && (boar.def.colors || []).join('') === 'G' && boar.def.subLc.includes('boar'), boar && [pt(boar), boar.def.colors]);
  check('nothing skipped', !skipsOf(me, 'Curse of the Swine').length, skipsOf(me, 'Curse of the Swine'));
}
{
  // X = 0: no targets, nothing exiled, no Boars
  const { t, g, put } = pod([['Curse of the Swine'], ['Memnite'], ['Ornithopter']]);
  const [me, op, th] = g; lands(me, put, 'Island', 2); const m = put(op, 'Memnite'); me.xMin = 0;   // (as the person's seat: the AI never casts X = 0)
  me.pilot.chooseX = () => 0;
  const o = put(me, 'Curse of the Swine', 'hand'); const info = me.castable(o, 'hand');
  if (info) { info.x = 0; me.cast(o, info); resolveAll(t, me); }
  check('X = 0: it is cast for {U}{U}, nothing is exiled and no Boar is made', !!info && o.zone === 'graveyard' && m.zone === 'battlefield' && !tokens(op).length && !tokens(th).length && !tokens(me).length, [!!info, o.zone, m.zone, tokens(op).length, tokens(me).length, info && info.x]);
}
{
  // a token creature exiled this way still gives its controller a Boar
  const { t, g, put } = pod([['Curse of the Swine'], ['Memnite'], ['Ornithopter']]);
  const [me, op, th] = g; lands(me, put, 'Island', 3); me.xMin = 0;   // (as the person's seat: any creatures may be aimed at)
  const soldier = op.createToken(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1', colors: ['W'] })); op.flush();
  let seenT = null; me.pilot.chooseEnemyTargets = (gg, c, n) => { seenT = c.map(x => x.def.name); return c.filter(x => x === soldier).slice(0, n); };
  me.pilot.chooseOwnTargets = (gg, c) => { seenT = (seenT || []).concat(['own:' + c.length]); return []; };
  me.pilot.chooseX = () => 1;
  const o = put(me, 'Curse of the Swine', 'hand'); const info = me.castable(o, 'hand');
  if (info) { info.x = 1; me.cast(o, info); resolveAll(t, me); }
  check('a token creature exiled this way: its controller still creates a Boar', soldier.zone !== 'battlefield' && tokens(op, 'Boar').length === 1, [soldier.zone, tokens(op).map(x => x.def.name), seenT, logOf(me).slice(-4)]);
}

// ───────────────────────────── Flare of Malice ─────────────────────────────
console.log('Flare of Malice — "You may sacrifice a nontoken black creature rather than pay this spell\'s mana cost. / Each opponent sacrifices a creature or planeswalker with the greatest mana value among creatures and planeswalkers they control."');
{
  const { t, g, put } = pod([['Flare of Malice', 'Vampire Nighthawk'], ['Memnite', 'Hill Giant', 'Liliana of the Veil'], ['Ornithopter', 'Liliana of the Veil', 'Craw Wurm']]);
  const [me, op, th] = g; lands(me, put, 'Swamp', 4);
  const vnh = put(me, 'Vampire Nighthawk'), m = put(op, 'Memnite'), gi = put(op, 'Hill Giant'), l1 = put(op, 'Liliana of the Veil'), orn = put(th, 'Ornithopter'), l2 = put(th, 'Liliana of the Veil');
  l1.counters = { loyalty: 3 }; l2.counters = { loyalty: 3 };
  t.active = op;
  const r = cast(t, me, put, 'Flare of Malice', null, { keepActive: true });
  check('it costs {2}{B}{B} (an instant: cast on an opponent\'s turn)', r.info && r.info.cost.mv === 4 && r.o.zone === 'graveyard', r.info && r.info.cost);
  check('an opponent with Hill Giant (4), Liliana (3) and Memnite (0) sacrifices Hill Giant, the greatest mana value', gi.zone === 'graveyard' && l1.zone === 'battlefield' && m.zone === 'battlefield', [gi.zone, l1.zone, m.zone]);
  check('an opponent with Liliana (3) and Ornithopter (0) sacrifices the planeswalker', l2.zone === 'graveyard' && orn.zone === 'battlefield', [l2.zone, orn.zone]);
  check('you sacrifice nothing', vnh.zone === 'battlefield');
  check('nothing skipped', !skipsOf(me, 'Flare of Malice').length, skipsOf(me, 'Flare of Malice'));
}
{
  // a tie for the greatest: the player chooses one of the tied (and only one); something smaller is never taken
  const { t, g, put } = pod([['Flare of Malice'], ['Hill Giant', 'Vampire Nighthawk', 'Memnite'], ['Ornithopter']]);
  const [me, op, th] = g; lands(me, put, 'Swamp', 4);
  const gi = put(op, 'Hill Giant'), vnh = put(op, 'Vampire Nighthawk'), m = put(op, 'Memnite');
  let offered = null; op.pilot.chooseSacrifice = (gg, c, n) => { offered = c.map(x => x.def.name).sort(); return c.slice(0, n); };
  cast(t, me, put, 'Flare of Malice');
  check('Hill Giant (4) is the greatest (Nighthawk 3, Memnite 0): only Hill Giant is offered', JSON.stringify(offered) === JSON.stringify(['Hill Giant']), offered);
  check('Hill Giant is sacrificed; Memnite and Nighthawk stay', gi.zone === 'graveyard' && vnh.zone === 'battlefield' && m.zone === 'battlefield');
}
{
  const { t, g, put } = pod([['Flare of Malice'], ['Vampire Nighthawk', 'Liliana of the Veil', 'Memnite'], ['Ornithopter']]);
  const [me, op, th] = g; lands(me, put, 'Swamp', 4);
  const vnh = put(op, 'Vampire Nighthawk'), lil = put(op, 'Liliana of the Veil'), m = put(op, 'Memnite'); lil.counters = { loyalty: 3 };
  let offered = null; op.pilot.chooseSacrifice = (gg, c, n) => { offered = c.map(x => x.def.name).sort(); return [c.find(x => x === lil)].filter(Boolean); };
  cast(t, me, put, 'Flare of Malice');
  check('a creature and a planeswalker tied at mana value 3: both offered, the player\'s choice is sacrificed, one only', JSON.stringify(offered) === JSON.stringify(['Liliana of the Veil', 'Vampire Nighthawk']) && lil.zone === 'graveyard' && vnh.zone === 'battlefield' && m.zone === 'battlefield', [offered, lil.zone, vnh.zone]);
}

// ───────────────────────────── Kaya's Ghostform ─────────────────────────────
console.log('Kaya\'s Ghostform — "Enchant creature or planeswalker you control / When enchanted permanent dies or is put into exile, return that card to the battlefield under your control."');
{
  const { t, g, put } = pod([["Kaya's Ghostform", 'Hill Giant'], ['Memnite'], ['Ornithopter']]);
  const [me, op] = g; lands(me, put, 'Swamp', 1);
  const gi = put(me, 'Hill Giant'); gi.counters = { '+1/+1': 2 };
  const r = cast(t, me, put, "Kaya's Ghostform", gi);
  check('it costs {B} and enchants your creature', r.info && r.info.cost.mv === 1 && r.o.zone === 'battlefield' && r.o.attachedTo === gi, r.o.attachedTo && r.o.attachedTo.def.name);
  me.destroy(gi); resolveAll(t, me);
  const back = me.bf.find(o => o.def.name === 'Hill Giant');
  check('"When enchanted permanent dies … return that card to the battlefield under your control": it is back', !!back && !me.you.graveyard.includes(gi), names(me.bf));
  check('it comes back as a new object (its +1/+1 counters are gone); the Aura went to the graveyard', back && !ctr(back) && r.o.zone === 'graveyard', back && back.counters);
  check('nothing skipped', !skipsOf(me, "Kaya's Ghostform").length, skipsOf(me, "Kaya's Ghostform"));
}
{
  const { t, g, put } = pod([["Kaya's Ghostform", 'Hill Giant'], ['Memnite'], ['Ornithopter']]);
  const [me] = g; lands(me, put, 'Swamp', 1);
  const gi = put(me, 'Hill Giant');
  const r = cast(t, me, put, "Kaya's Ghostform", gi);
  me.move(gi, 'exile'); resolveAll(t, me);
  check('"… or is put into exile, return that card": an exiled creature comes back under your control', me.bf.some(o => o.def.name === 'Hill Giant') && !me.you.exile.some(o => o.def.name === 'Hill Giant') && r.o.zone === 'graveyard', [names(me.bf), names(me.you.exile)]);
}
{
  // returned to hand: neither dies nor exile — nothing
  const { t, g, put } = pod([["Kaya's Ghostform", 'Hill Giant'], ['Memnite'], ['Ornithopter']]);
  const [me] = g; lands(me, put, 'Swamp', 1);
  const gi = put(me, 'Hill Giant');
  const r = cast(t, me, put, "Kaya's Ghostform", gi);
  me.move(gi, 'hand'); resolveAll(t, me);
  check('returned to its owner\'s hand: no trigger; it stays in hand', gi.zone === 'hand' && !me.bf.some(o => o.def.name === 'Hill Giant'));
}
{
  // another card exiled (not the enchanted one): nothing
  const { t, g, put } = pod([["Kaya's Ghostform", 'Hill Giant', 'Memnite'], ['Ornithopter'], ['Ornithopter']]);
  const [me] = g; lands(me, put, 'Swamp', 1);
  const gi = put(me, 'Hill Giant'), mm = put(me, 'Memnite');
  const r = cast(t, me, put, "Kaya's Ghostform", gi);
  me.move(mm, 'exile'); resolveAll(t, me);
  check('another permanent exiled: no trigger (the Aura stays on Hill Giant)', mm.zone === 'exile' && r.o.zone === 'battlefield' && r.o.attachedTo === gi);
}
{
  // a planeswalker: "creature or planeswalker you control"
  const { t, g, put } = pod([["Kaya's Ghostform", 'Liliana of the Veil'], ['Memnite'], ['Ornithopter']]);
  const [me] = g; lands(me, put, 'Swamp', 1);
  const lil = put(me, 'Liliana of the Veil'); lil.counters = { loyalty: 1 };
  const r = cast(t, me, put, "Kaya's Ghostform", lil);
  check('it can enchant a planeswalker you control', r.o.attachedTo === lil);
  lil.counters = { loyalty: 0 }; me.dirty(); me.sba(); resolveAll(t, me);
  const back = me.bf.find(o => o.def.name === 'Liliana of the Veil');
  check('the planeswalker put into the graveyard (0 loyalty) comes back with its printed loyalty', !!back && (back.counters || {}).loyalty === 3, back && back.counters);
}
{
  // you may not enchant an opponent's creature
  const { t, g, put } = pod([["Kaya's Ghostform"], ['Hill Giant'], ['Ornithopter']]);
  const [me, op] = g; lands(me, put, 'Swamp', 1);
  const gi = put(op, 'Hill Giant');
  let hosts = null; me.pilot.chooseAuraHost = (gg, c) => { hosts = c; return null; };
  const o = put(me, "Kaya's Ghostform", 'hand');
  const info = me.castable(o, 'hand');
  check('with only an opponent\'s creature on the battlefield it has no legal object to enchant: not castable', !info, info && info.cost);
}

// ───────────────────────────── Myrkul's Edict ─────────────────────────────
console.log('Myrkul\'s Edict — "Roll a d20. / 1—9 | Choose an opponent. That player sacrifices a creature of their choice. / 10—19 | Each opponent sacrifices a creature of their choice. / 20 | Each opponent sacrifices a creature with the greatest power among creatures that player controls."');
const edict = (roll, chosen) => {
  const { t, g, put } = pod([["Myrkul's Edict"], ['Memnite', 'Craw Wurm'], ['Ornithopter', 'Hill Giant']]);
  const [me, op, th] = g; lands(me, put, 'Swamp', 2);
  const c = { m: put(op, 'Memnite'), w: put(op, 'Craw Wurm'), o: put(th, 'Ornithopter'), h: put(th, 'Hill Giant') };
  me.rng = () => (roll - 0.5) / 20;
  if (chosen) me.thatOpp = me.opps.find(p => p.game === (chosen === 'th' ? th : op));
  const r = cast(t, me, put, "Myrkul's Edict");
  return { me, op, th, c, r, z: k => c[k].zone };
};
{
  const x = edict(5);
  check('it costs {1}{B}; the d20 is rolled (5)', x.r.info && x.r.info.cost.mv === 2 && logOf(x.me).some(l => /rolled 5\b/.test(l)), logOf(x.me).filter(l => /roll/.test(l)));
  const gone = ['m', 'w', 'o', 'h'].filter(k => x.z(k) === 'graveyard');
  check('1—9: one opponent sacrifices one creature (of their choice: the AI gives up its smallest); the other opponent nothing', gone.length === 1 && ((gone[0] === 'm' && x.z('o') === 'battlefield' && x.z('h') === 'battlefield') || (gone[0] === 'o' && x.z('m') === 'battlefield' && x.z('w') === 'battlefield')), gone);
  check('nothing skipped', !skipsOf(x.me, "Myrkul's Edict").length, skipsOf(x.me, "Myrkul's Edict"));
}
{
  const x = edict(9);
  check('9 is still 1—9: exactly one creature sacrificed', ['m', 'w', 'o', 'h'].filter(k => x.z(k) === 'graveyard').length === 1);
}
{
  const x = edict(10);
  check('10—19 (10): each opponent sacrifices a creature of their choice (each gives up its smallest)', x.z('m') === 'graveyard' && x.z('o') === 'graveyard' && x.z('w') === 'battlefield' && x.z('h') === 'battlefield', ['m', 'w', 'o', 'h'].map(x.z));
}
{
  const x = edict(19);
  check('19 is still 10—19: one creature from each opponent', ['m', 'w'].filter(k => x.z(k) === 'graveyard').length === 1 && ['o', 'h'].filter(k => x.z(k) === 'graveyard').length === 1);
}
{
  const x = edict(20);
  check('20: each opponent sacrifices the creature with the greatest power they control (Craw Wurm 6, Hill Giant 3), not the one they would pick', x.z('w') === 'graveyard' && x.z('h') === 'graveyard' && x.z('m') === 'battlefield' && x.z('o') === 'battlefield', ['m', 'w', 'o', 'h'].map(x.z));
}

// ───────────────────────────── Tribute to Horobi // Echo of Death's Wail ─────────────────────────────
console.log('Tribute to Horobi — "I, II — Each opponent creates a 1/1 black Rat Rogue creature token. / III — Exile this Saga, then return it to the battlefield transformed under your control." // Echo of Death\'s Wail — "Flying, haste / When this creature enters, gain control of all Rat tokens. / Whenever this creature attacks, you may sacrifice another creature. If you do, draw a card."');
{
  const { t, g, put } = pod([['Tribute to Horobi', 'Memnite'], ['Ornithopter'], ['Ornithopter']]);
  const [me, op, th] = g; lands(me, put, 'Swamp', 2);
  const mm = put(me, 'Memnite');
  const r = cast(t, me, put, 'Tribute to Horobi'); resolveAll(t, me);
  check('it costs {1}{B} and enters with a lore counter', r.info && r.info.cost.mv === 2 && r.o.zone === 'battlefield' && (r.o.counters || {}).lore === 1, r.o.counters);
  const rat = tokens(op, 'Rat Rogue')[0];
  check('chapter I: each opponent creates a Rat Rogue; you do not', tokens(op, 'Rat Rogue').length === 1 && tokens(th, 'Rat Rogue').length === 1 && !tokens(me).length);
  check('the Rat Rogue is a 1/1 black Rat Rogue creature token', rat && op.isCreature(rat) && pt(rat) === '1/1' && (rat.def.colors || []).join('') === 'B' && rat.def.subLc.includes('rat') && rat.def.subLc.includes('rogue'), rat && [pt(rat), rat.def.colors, rat.def.subLc]);
  me.addCounter(r.o, 'lore', 1); resolveAll(t, me);
  check('chapter II: another Rat Rogue each', tokens(op, 'Rat Rogue').length === 2 && tokens(th, 'Rat Rogue').length === 2 && !tokens(me).length && r.o.zone === 'battlefield');
  // a non-token Rat and a non-Rat token stay where they are
  const tk = th.createToken(sim.cards.tokenDef({ name: 'Soldier', types: 'Creature — Soldier', pt: '1/1', colors: ['W'] })); th.flush();
  me.addCounter(r.o, 'lore', 1); resolveAll(t, me);
  const echo = me.bf.find(o => o.def.name === "Echo of Death's Wail");
  check('chapter III: the Saga is exiled, then returns to the battlefield transformed under your control: Echo of Death\'s Wail', !!echo && echo === r.o && !me.you.exile.includes(r.o), [r.o.zone, r.o.def.name]);
  check('Echo of Death\'s Wail is a 3/3 Spirit with flying and haste', echo && pt(echo) === '3/3' && me.hasKw(echo, 'flying') && me.hasKw(echo, 'haste') && echo.def.subLc.includes('spirit'), echo && pt(echo));
  check('"When this creature enters, gain control of all Rat tokens": all four Rats are yours; the other tokens are not', tokens(me, 'Rat Rogue').length === 4 && !tokens(op, 'Rat Rogue').length && !tokens(th, 'Rat Rogue').length && tk.zone === 'battlefield' && th.bf.includes(tk), [tokens(me).length, tokens(op).length, tokens(th).length]);
  check('nothing skipped', !skipsOf(me, "Tribute to Horobi // Echo of Death's Wail").length, skipsOf(me, "Tribute to Horobi // Echo of Death's Wail"));
  // the attack: you may sacrifice another creature; if you do, draw a card
  let asked = 0, offered = null;
  me.pilot.chooseMay = () => { asked++; return true; };
  me.pilot.chooseSacrifice = (gg, c, n) => { offered = c.slice(); return [c.find(o => o.def.name === 'Rat Rogue')].filter(Boolean); };
  const h0 = me.you.hand.length, rats0 = tokens(me, 'Rat Rogue').length;
  attackWith(t, me, [[echo, op]]);
  check('"Whenever this creature attacks, you may sacrifice another creature": asked; Echo itself is not offered', asked === 1 && offered && !offered.includes(echo) && offered.includes(mm), [asked, offered && names(offered)]);
  check('"If you do, draw a card": a Rat sacrificed and one card drawn', tokens(me, 'Rat Rogue').length === rats0 - 1 && me.you.hand.length === h0 + 1, [tokens(me, 'Rat Rogue').length, me.you.hand.length - h0]);
  // decline: nothing sacrificed, no card
  echo.tapped = false; for (const x of g) x.flush();
  me.pilot.chooseMay = () => false;
  const h1 = me.you.hand.length, bf1 = me.bf.length;
  attackWith(t, me, [[echo, op]]);
  check('decline: nothing sacrificed and no card drawn', me.you.hand.length === h1 && me.bf.length === bf1, [me.you.hand.length - h1, me.bf.length - bf1]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
