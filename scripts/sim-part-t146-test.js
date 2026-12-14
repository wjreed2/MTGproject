#!/usr/bin/env node
'use strict';
// T146: the owner's problem cards (the card lock's "never saw this work" and K2_WRONG lines), played by name at three
// seats (me, op, op2). Rows: scripts/fixtures/parts/t146-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const legal = require('../engine2/live/legal');
const FX = require('./fixtures/parts/t146-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : null; return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => (typeof x === 'function' ? x(c) : x === c))); },
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null,
  };
}
function pod(lists, opts) {
  opts = opts || {};
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: i === 0 && opts.human ? makeHumanPilot(stubD(opts.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const lands = (g, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
  return { t, g: t.games, put, lands, asked };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const P = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) { a.sick = false; a.tapped = false; }
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0); ag.flush();
}


const putTop = (g, name) => { const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
const resolveAll = t => { t.settle && t.settle(); while (t.stack.length) { const it = t.stack.pop(); it.resolve(); t.settle && t.settle(); } };

/** Cast from hand with every own/enemy/creature choice falling on `aim`. */
function cast(t, g, put, name, aim, opts) {
  const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1));
  g.pilot.chooseOwnTargets = (gg, c) => one(c);
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c);
  g.pilot.chooseCreatures = (gg, c) => one(c);
  if (opts && opts.mode != null) g.pilot.chooseModes = () => [opts.mode];
  const o = put(g, name, 'hand'); t.active = g; const lib = g.you.library.length;
  const info = g.castable(o, 'hand');
  if (info) { if (opts && opts.before) opts.before(); g.cast(o, info); if (opts && opts.mid) opts.mid(); resolveAll(t); }
  return { o, info, drew: () => lib - g.you.library.length };
}
function activate(t, g, o, k, aim, x) {
  const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1));
  g.pilot.chooseOwnTargets = (gg, c) => one(c);
  g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c);
  g.pilot.chooseCreatures = (gg, c) => one(c);
  const rec = o.def.activated[k || 0]; t.active = g;
  const info = g.activatable(o, rec);
  if (info) { if (x != null) info.x = x; g.activate(o, rec, info); resolveAll(t); }
  return info;
}
/** Would an opponent's (or own) spell `spellName` in seat `by` be able to target `x`? (legalTarget with that spell as source) */

console.log('Two-Handed Axe ("Whenever equipped creature attacks, double its power until end of turn"): the wearer only, whichever opponent it attacks');
for (const target of [1, 2]) {
  const { t, g, put, lands } = pod([['Two-Handed Axe // Sweeping Cleave', 'Hill Giant', 'Raging Goblin'], ['Hill Giant'], ['Hill Giant']]);
  const [me] = g;
  const ax = put(me, 'Two-Handed Axe // Sweeping Cleave'); const hg = put(me, 'Hill Giant'); const rg = put(me, 'Raging Goblin'); lands(me, 'Mountain', 4);
  const eq = ax.def.activated.find(r => /Equip/.test(r.a.text));
  me.pilot.chooseTarget = undefined;
  const info = me.activatable(ax, eq); if (info && info.targets) info.targets = [hg];
  me.activate(ax, eq, Object.assign({}, info, { target: hg, targets: [hg] })); resolveAll(t); me.flush();
  check('Axe attached to Hill Giant', ax.attachedTo === hg, ax.attachedTo && ax.attachedTo.def.name);
  const d = g[target]; const l0 = [g[1].you.life, g[2].you.life];
  attackWith(t, me, [[hg, d], [rg, d]]); resolveAll(t); me.flush();
  check(`attacking op${target === 1 ? '' : '2'}: the Giant hits for 6, the Goblin for 1 (7 in all); the other opponent untouched`, l0[target - 1] - d.you.life === 7 && g[3 - target].you.life === l0[2 - target], [l0, g[1].you.life, g[2].you.life]);
  check('no gap on the Axe', !gaps(me, 'Two-Handed Axe // Sweeping Cleave').length, gaps(me, 'Two-Handed Axe // Sweeping Cleave'));
}
console.log('Super State ("Enchanted creature has base power and toughness 9/9 and has flying, first strike, trample, and haste. Whenever enchanted creature deals combat damage to an opponent, it deals that much damage to each other opponent")');
for (const target of [1, 2]) {
  const { t, g, put, lands } = pod([['Super State', 'Raging Goblin'], ['Hill Giant'], ['Hill Giant']]);
  const [me] = g;
  const rg = put(me, 'Raging Goblin'); lands(me, 'Mountain', 7);
  const ss = put(me, 'Super State', 'hand'); const ci = me.castable(ss, 'hand'); if (ci) { ci.target = rg; ci.targets = [rg]; }
  me.cast(ss, ci); resolveAll(t); me.flush();
  const c = me.chars(rg);
  check('the Goblin is 9/9 with flying, first strike, trample, haste', ss.attachedTo === rg && c.power === 9 && c.toughness === 9 && ['flying', 'first strike', 'trample', 'haste'].every(k => me.hasKw ? me.hasKw(rg, k) : (c.keywords || []).includes(k)), [ss.zone, ss.attachedTo && ss.attachedTo.def.name, c.power, c.toughness, c.keywords]);
  const d = g[target], o = g[3 - target]; const l0 = [d.you.life, o.you.life];
  attackWith(t, me, [[rg, d]]); resolveAll(t); me.flush();
  check(`attacking op${target === 1 ? '' : '2'}: it loses 9 once, the other opponent 9 from the trigger; I lose none`, l0[0] - d.you.life === 9 && l0[1] - o.you.life === 9 && me.you.life === 40, [l0, d.you.life, o.you.life, me.you.life]);
  check('no gap on Super State', !gaps(me, 'Super State').length, gaps(me, 'Super State'));
}
console.log('Stormshriek Feral // Flush Out (Omen: "Discard a card. If you do, draw two cards. (Then shuffle this card into its owner\'s library.)"): back in my library, not in exile; opponents untouched');
for (const seat of [0, 1, 2]) {
  const { t, g, put, lands } = pod([['Stormshriek Feral // Flush Out', 'Opt'], ['Stormshriek Feral // Flush Out', 'Opt'], ['Stormshriek Feral // Flush Out', 'Opt']]);
  const me = g[seat]; t.active = me; for (const x of g) x.phase = 'main1';
  lands(me, 'Mountain', 3); put(me, 'Opt', 'hand');
  const fo = put(me, 'Stormshriek Feral // Flush Out', 'hand');
  const hand0 = me.you.hand.length, lib0 = me.you.library.length, others = g.filter(x => x !== me).map(x => [x.you.hand.length, x.you.library.length]);
  const ci = me.castable(fo, 'back'); me.cast(fo, ci); resolveAll(t); me.flush();
  check(`seat ${seat}: Flush Out resolves: Opt discarded, two drawn (hand ${hand0} -> ${hand0 - 2 + 2}); the card is in my library (library ${lib0} -> ${lib0 - 2 + 1}), not exile`, fo.zone === 'library' && me.you.library.includes(fo) && !fo.onAdventure && me.you.hand.length === hand0 - 2 + 2 && me.you.library.length === lib0 - 1 && me.you.graveyard.some(o => o.def.name === 'Opt'), [fo.zone, me.you.hand.length, me.you.library.length]);
  check(`seat ${seat}: the other seats' hands and libraries unchanged`, g.filter(x => x !== me).every((x, i) => x.you.hand.length === others[i][0] && x.you.library.length === others[i][1]));
  check(`seat ${seat}: no gap on the Feral`, !gaps(me, 'Stormshriek Feral // Flush Out').length, gaps(me, 'Stormshriek Feral // Flush Out'));
}
console.log('Moment of Valor, first mode ("Untap target creature. It gets +1/+0 and gains indestructible until end of turn"): the target only, mine or another seat\'s');
for (const owner of [0, 1, 2]) {
  const { t, g, put, lands } = pod([['Moment of Valor', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']]);
  const [me] = g; lands(me, 'Plains', 3);
  const hgs = g.map(x => put(x, 'Hill Giant')); for (const h of hgs) h.tapped = true;
  const aim = hgs[owner]; if (owner) hgs[0].tapped = false;   // (the AI untaps a tapped creature of its own when it has one)
  me.pilot.chooseUntap = (gg, c, n) => (c.includes(aim) ? [aim] : c.slice(0, n));
  cast(t, me, put, 'Moment of Valor', aim, { mode: 0 }); me.flush();
  const c = g[owner].chars(aim);
  check(`aimed at seat ${owner}'s Giant: it untaps, is 4/3 and indestructible`, !aim.tapped && c.power === 4 && c.toughness === 3 && g[owner].hasKw(aim, 'indestructible'), [aim.tapped, c.power, c.toughness]);
  check(`seat ${owner}: the other Giants stay tapped 3/3 without indestructible`, hgs.filter(h => h !== aim).every((h, i) => (h.tapped || h === hgs[0]) && !h.home.hasKw(h, 'indestructible') && h.home.chars(h).power === 3) , hgs.map(h => [h.tapped, h.home.chars(h).power]));
  aim.damage = 5; g[owner].flush(); for (const x of g) x.flush();
  check(`seat ${owner}: 5 damage marked leaves the indestructible Giant on the battlefield`, aim.zone === 'battlefield', aim.zone);
}
console.log('Reroute Systems, second mode ("Reroute Systems deals 2 damage to target tapped creature"): only a tapped creature, at any seat');
for (const owner of [1, 2]) {
  const { t, g, put, lands } = pod([['Reroute Systems', 'Raging Goblin'], ['Raging Goblin', 'Hill Giant'], ['Raging Goblin', 'Hill Giant']]);
  const [me] = g; lands(me, 'Plains', 3);
  const gob = put(g[owner], 'Raging Goblin'); gob.tapped = true;
  const others = [put(g[3 - owner], 'Raging Goblin')]; // untapped: not a legal target
  cast(t, me, put, 'Reroute Systems', gob, { mode: 1 }); me.flush();
  check(`seat ${owner}'s tapped Goblin dies; the untapped Goblin at seat ${3 - owner} lives`, gob.zone === 'graveyard' && others[0].zone === 'battlefield', [gob.zone, others[0].zone]);
}
console.log('Amy Rose ("Whenever Amy Rose attacks, attach up to one target Equipment to her. Then up to one other target attacking creature gets +X/+0 until end of turn, where X is Amy Rose\'s power")');
for (const target of [1, 2]) {
  const { t, g, put, lands } = pod([['Amy Rose', 'Bonesplitter', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']]);
  const [me] = g;
  const amy = put(me, 'Amy Rose'); const bs = put(me, 'Bonesplitter'); const hg = put(me, 'Hill Giant');
  const d = g[target], o = g[3 - target]; const l0 = [d.you.life, o.you.life];
  attackWith(t, me, [[amy, d], [hg, d]]); resolveAll(t); me.flush();
  check(`attacking op${target === 1 ? '' : '2'}: Bonesplitter is on Amy (5/3)`, bs.attachedTo === amy && me.chars(amy).power === 5, [bs.attachedTo && bs.attachedTo.def.name, me.chars(amy).power]);
  check(`the Giant gets +5/+0: ${target === 1 ? 'op' : 'op2'} loses 5 + 8 = 13, the other opponent none`, l0[0] - d.you.life === 13 && o.you.life === l0[1], [l0, d.you.life, o.you.life]);
  check('no gap on Amy Rose', !gaps(me, 'Amy Rose').length, gaps(me, 'Amy Rose'));
}
console.log('Goro-Goro ("{3}{R}{R}: Create a 5/5 red Dragon Spirit creature token with flying. Activate only if you control an attacking modified creature")');
for (const seat of [0, 1, 2]) {
  const { t, g, put, lands } = pod([['Goro-Goro, Disciple of Ryusei', 'Bonesplitter', 'Hill Giant'], ['Goro-Goro, Disciple of Ryusei', 'Bonesplitter', 'Hill Giant'], ['Goro-Goro, Disciple of Ryusei', 'Bonesplitter', 'Hill Giant']]);
  const me = g[seat]; t.active = me;
  const gg = put(me, 'Goro-Goro, Disciple of Ryusei'); const bs = put(me, 'Bonesplitter'); const hg = put(me, 'Hill Giant'); lands(me, 'Mountain', 6);
  const rec = gg.def.activated.find(r => /Dragon Spirit/.test(r.a.text));
  hg.attacking = true;
  check(`seat ${seat}: an attacking creature that is not modified: not activatable`, !me.activatable(gg, rec));
  hg.attacking = false; { const eq = bs.def.activated.find(r => /Equip/.test(r.a.text)); const ei = me.activatable(bs, eq); me.activate(bs, eq, Object.assign({}, ei, { target: hg, targets: [hg] })); resolveAll(t); me.flush(); }
  check(`seat ${seat}: a modified creature that is not attacking: not activatable`, bs.attachedTo === hg && !me.activatable(gg, rec), bs.attachedTo && bs.attachedTo.def.name);
  hg.attacking = true;
  const info = me.activatable(gg, rec);
  check(`seat ${seat}: the equipped Giant attacking: activatable`, !!info);
  if (info) { me.activate(gg, rec, info); resolveAll(t); me.flush(); }
  const drag = me.bf.filter(o => o.isToken && /Dragon Spirit/i.test(o.def.name));
  check(`seat ${seat}: one 5/5 flying Dragon Spirit on my battlefield, none elsewhere`, drag.length === 1 && me.chars(drag[0]).power === 5 && me.hasKw(drag[0], 'flying') && g.filter(x => x !== me).every(x => !x.bf.some(o => o.isToken)), drag.map(o => o.def.name));
}
console.log('Knuckles the Echidna ("At the beginning of your upkeep, if you control thirty or more artifacts, you win the game")');
for (const n of [29, 30]) {
  const { t, g, put } = pod([['Knuckles the Echidna', 'Ornithopter'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  put(me, 'Knuckles the Echidna'); const orn = put(me, 'Ornithopter');
  for (let i = 1; i < n; i++) me.createToken(orn.def);
  me.flush();
  check(`${n} artifacts on my battlefield`, me.bf.filter(o => o.def.types.has('artifact')).length === n);
  op.emit('upkeep'); op.flush(); resolveAll(t); for (const x of g) x.flush();
  check(`${n} artifacts, op's upkeep: nobody wins`, !me.won && !t.winner && !op.won, [me.won, t.winner && t.winner.name]);
  t.active = me; me.phase = 'upkeep'; me.emit('upkeep'); me.flush(); resolveAll(t); for (const x of g) x.flush();
  const won = !!(me.won || (t.winner === me) || (op.over && op2.over && !me.lost && !me.eliminated));
  check(`${n} artifacts, my upkeep: ${n >= 30 ? 'I win the game' : 'nothing happens'}`, n >= 30 ? won : !won && !me.over, [me.won, me.over, t.winner && t.winner.name, op.eliminated, op2.eliminated]);
  check('no gap on Knuckles', !gaps(me, 'Knuckles the Echidna').length, gaps(me, 'Knuckles the Echidna'));
}
console.log('Lapis Orb of Dragonkind ("{T}: Add {U}. When you spend this mana to cast a Dragon creature spell, scry 2")');
const notesOf = (g, n0) => (g.log || []).slice(n0).map(x => x.text || String(x));
for (const what of ['Shivan Dragon', 'Hill Giant']) {
  const { t, g, put, lands } = pod([['Lapis Orb of Dragonkind', 'Shivan Dragon', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']]);
  const [me, op, op2] = g;
  const orb = put(me, 'Lapis Orb of Dragonkind'); lands(me, 'Mountain', what === 'Hill Giant' ? 3 : 5);
  const n0 = (me.log || []).length, on0 = [(op.log || []).length, (op2.log || []).length];
  const c = put(me, what, 'hand'); me.cast(c, me.castable(c, 'hand')); resolveAll(t); me.flush();
  const ns = notesOf(me, n0);
  check(`${what}: cast with the Orb tapped for it`, c.zone === 'battlefield' && orb.tapped, [c.zone, orb.tapped]);
  check(`${what}: ${what === 'Shivan Dragon' ? 'I scry 2' : 'no scry (not a Dragon)'}`, what === 'Shivan Dragon' ? ns.some(x => /scr(y|ies) 2|scry/i.test(x)) : !ns.some(x => /\bscr(y|ies)\b/i.test(x)), ns.filter(x => /scry|Orb/i.test(x)));
}
console.log('Malcolm, Alluring Scoundrel ("Whenever Malcolm deals combat damage to a player, put a chorus counter on it. Draw a card, then discard a card. If there are four or more chorus counters on Malcolm, you may cast the discarded card without paying its mana cost")');
for (const [c0, target] of [[2, 1], [3, 2]]) {
  const { t, g, put } = pod([['Malcolm, Alluring Scoundrel', 'Divination'], ['Hill Giant'], ['Hill Giant']]);
  const [me] = g;
  const mal = put(me, 'Malcolm, Alluring Scoundrel'); mal.counters = { chorus: c0 };
  for (const o of me.you.hand.slice()) me.move(o, 'library');
  const div = putTop(me, 'Divination');
  const d = g[target], o = g[3 - target]; const l0 = [d.you.life, o.you.life];
  attackWith(t, me, [[mal, d]]); resolveAll(t); me.flush();
  check(`attacking op${target === 1 ? '' : '2'}: it loses 2, the other none; Malcolm has ${c0 + 1} chorus counters`, l0[0] - d.you.life === 2 && o.you.life === l0[1] && (mal.counters.chorus || 0) === c0 + 1, [l0, d.you.life, o.you.life, mal.counters]);
  if (c0 + 1 >= 4) check('four counters: the discarded Divination is cast free (in the graveyard, two cards drawn into my hand)', div.zone === 'graveyard' && me.you.hand.length === 2, [div.zone, me.you.hand.map(x => x.def.name)]);
  else check('three counters: Divination is discarded and not cast (hand empty)', div.zone === 'graveyard' && me.you.hand.length === 0, [div.zone, me.you.hand.map(x => x.def.name)]);
  check('no gap on Malcolm', !gaps(me, 'Malcolm, Alluring Scoundrel').length, gaps(me, 'Malcolm, Alluring Scoundrel'));
}
// T271: "the discarded card" is the card this ability discarded, never another card of the graveyard (the old reading cast the
// graveyard's dearest spell: a Hill Giant already there)
{
  const { t, g, put } = pod([['Malcolm, Alluring Scoundrel', 'Divination', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']]);
  const [me] = g;
  const mal = put(me, 'Malcolm, Alluring Scoundrel'); mal.counters = { chorus: 3 };
  const hg = put(me, 'Hill Giant', 'graveyard');
  for (const o of me.you.hand.slice()) me.move(o, 'library');
  const div = putTop(me, 'Divination');
  attackWith(t, me, [[mal, g[1]]]); resolveAll(t); me.flush();
  check('four counters, Hill Giant already in the graveyard: the discarded Divination is cast (two cards drawn), the Giant stays in the graveyard', div.zone === 'graveyard' && me.you.hand.length === 2 && hg.zone === 'graveyard', [div.zone, hg.zone, me.you.hand.map(x => x.def.name)]);
  check('no gap on Malcolm (Giant in the graveyard)', !gaps(me, 'Malcolm, Alluring Scoundrel').length, gaps(me, 'Malcolm, Alluring Scoundrel'));
}
const endStep = (t, g) => { t.active = g; g._phase && g._phase('end'); g.emit('end_step'); resolveAll(t); g.runAt(g.endStep); resolveAll(t); for (const x of t.games) x.flush(); };
console.log('Phelia, Exuberant Shepherd ("Whenever Phelia attacks, exile up to one other target nonland permanent. At the beginning of the next end step, return that card to the battlefield under its owner\'s control. If it entered under your control, put a +1/+1 counter on Phelia")');
for (const whose of [0, 1, 2]) {
  const { t, g, put } = pod([['Phelia, Exuberant Shepherd', 'Hill Giant', 'Bonesplitter'], ['Hill Giant', 'Bonesplitter'], ['Hill Giant', 'Bonesplitter']]);
  const [me] = g;
  const ph = put(me, 'Phelia, Exuberant Shepherd');
  const bss = g.map((x, i) => (whose === 0 && i ? null : put(x, 'Bonesplitter'))); const aim = bss[whose];   // (the AI exiles an opponent's permanent when there is one: for its own, the opponents have none)
  me.pilot.chooseEnemyTargets = (gg, c) => (c.includes(aim) ? [aim] : []);
  me.pilot.chooseOwnTargets = (gg, c) => (c.includes(aim) ? [aim] : []);
  me.pilot.chooseCreatures = (gg, c) => (c.includes(aim) ? [aim] : []);
  me.pilot.choosePermanents = (gg, c) => (c.includes(aim) ? [aim] : []);
  attackWith(t, me, [[ph, g[whose === 1 ? 2 : 1]]]); resolveAll(t); me.flush();
  const owner = g[whose];
  const gone = !owner.bf.includes(aim) && !owner.bf.some(o => o.def.name === 'Bonesplitter');
  check(`seat ${whose}'s Bonesplitter exiled on the attack`, gone, owner.bf.map(o => o.def.name));
  endStep(t, me);
  const back = owner.bf.filter(o => o.def.name === 'Bonesplitter');
  check(`end step: it returns under seat ${whose}'s control only`, back.length === 1 && g.filter(x => x !== owner).every((x, i) => x.bf.filter(o => o.def.name === 'Bonesplitter').length === (whose === 0 ? 0 : 1)), g.map(x => x.bf.filter(o => o.def.name === 'Bonesplitter').length));
  check(`Phelia ${whose === 0 ? 'gets a +1/+1 counter (it entered under my control)' : 'gets no counter (it entered under an opponent\'s)'}`, ((ph.counters && ph.counters['+1/+1']) || 0) === (whose === 0 ? 1 : 0), ph.counters);
  check('no gap on Phelia', !gaps(me, 'Phelia, Exuberant Shepherd').length, gaps(me, 'Phelia, Exuberant Shepherd'));
}
console.log('Salvation Swan ("Whenever this creature or another Bird you control enters, exile up to one target creature you control without flying. Return it to the battlefield under its owner\'s control with a flying counter on it at the beginning of the next end step")');
for (const seat of [0, 1, 2]) {
  const { t, g, put, lands } = pod([['Salvation Swan', 'Hill Giant', 'Wind Drake'], ['Salvation Swan', 'Hill Giant', 'Wind Drake'], ['Salvation Swan', 'Hill Giant', 'Wind Drake']]);
  const me = g[seat]; t.active = me;
  const hgs = g.map(x => put(x, 'Hill Giant')); const wd = put(me, 'Wind Drake'); lands(me, 'Plains', 4);
  const mine = hgs[seat];
  // (the AI keeps its creatures home when nothing threatens them: the "up to one" is answered for it, as the person would)
  const offered = [];
  for (const k of ['chooseCreatures', 'chooseOwnTargets']) { const f = me.pilot[k]; me.pilot[k] = (gg, c, ...r) => { if (c.includes(mine)) { offered.push(...c); return [mine]; } return f.call(me.pilot, gg, c, ...r); }; }
  const sw = put(me, 'Salvation Swan', 'hand'); me.cast(sw, me.castable(sw, 'hand')); resolveAll(t); me.flush();
  check(`seat ${seat}: my Hill Giant is exiled (not my flying Drake, not an opponent's Giant)`, mine.zone !== 'battlefield' && !me.bf.some(o => o.def.name === 'Hill Giant') && wd.zone === 'battlefield' && g.filter(x => x !== me).every(x => x.bf.some(o => o.def.name === 'Hill Giant')), [mine.zone]);
  check(`seat ${seat}: offered only my Giant (no flyer, no opponent's creature)`, offered.length > 0 && offered.every(o => o === mine), offered.map(o => o.def.name));
  endStep(t, me);
  const back = me.bf.find(o => o.def.name === 'Hill Giant');
  check(`seat ${seat}: at the end step it returns under my control with a flying counter, and flies`, !!back && back.counters && back.counters.flying === 1 && me.hasKw(back, 'flying'), back && back.counters);
  check(`seat ${seat}: no gap on the Swan`, !gaps(me, 'Salvation Swan').length, gaps(me, 'Salvation Swan'));
}
console.log('Tishana\'s Tidebinder ("When this creature enters, counter up to one target activated or triggered ability. If an ability of an artifact, creature, or planeswalker is countered this way, that permanent loses all abilities for as long as this creature remains on the battlefield")');
for (const opSeat of [1, 2]) {
  const { t, g, put, lands } = pod([["Tishana's Tidebinder"], ['Prodigal Pyromancer'], ['Prodigal Pyromancer']]);
  const [me] = g; const op = g[opSeat];
  const pp = put(op, 'Prodigal Pyromancer'); lands(me, 'Island', 3);
  const rec = pp.def.activated[0];
  op.pilot.chooseEnemyTargets = (gg, c) => c.slice(0, 1); op.targetOpp = () => op.opps.find(p => p.game === me);
  const life0 = g.map(x => x.you.life);
  const tb = put(me, "Tishana's Tidebinder", 'hand'); let seen = 0, done = false;
  for (const x of g) x.pilot.respond = null;
  me.pilot.respond = (v, st) => { if (done || !st.top || st.top.kind !== 'ability' || st.top.src !== pp) return null; done = true; seen = st.stack.length; return { obj: tb, info: me.castable(tb, 'hand') }; };
  t.active = op; const ai = op.activatable(pp, rec); op.activate(pp, rec, ai);
  resolveAll(t); for (const x of g) x.flush();
  check(`op${opSeat === 1 ? '' : '2'}'s Pyromancer ability was on the stack when I flashed the Tidebinder in`, done && seen === 1 && tb.zone === 'battlefield', [done, seen, tb.zone]);
  check('the ability is countered: no one loses life', g.every((x, i) => x.you.life === life0[i]), [life0, g.map(x => x.you.life)]);
  t.active = op; pp.tapped = false; const can = op.activatable(pp, rec);
  check('the Pyromancer has lost its abilities (no activation offered) while the Tidebinder stays', !can);
  me.move(tb, 'graveyard'); for (const x of g) x.flush();
  pp.tapped = false; pp.sick = false;
  check('the Tidebinder gone: the Pyromancer can activate again', !!op.activatable(pp, rec));
}
console.log('Velomachus Lorehold ("Whenever Velomachus Lorehold attacks, look at the top seven cards of your library. You may cast an instant or sorcery spell with mana value less than or equal to Velomachus Lorehold\'s power from among them without paying its mana cost. Put the rest on the bottom of your library in a random order")');
for (const target of [1, 2]) {
  const { t, g, put } = pod([['Velomachus Lorehold', 'Divination', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']]);
  const [me] = g;
  const vel = put(me, 'Velomachus Lorehold');
  const div = putTop(me, 'Divination'); const hand0 = me.you.hand.length, lib0 = me.you.library.length;
  const d = g[target], o = g[3 - target]; const l0 = [d.you.life, o.you.life];
  attackWith(t, me, [[vel, d]]); resolveAll(t); me.flush();
  check(`attacking op${target === 1 ? '' : '2'}: Divination (mana value 3) from the top seven is cast free: in my graveyard, two cards drawn`, div.zone === 'graveyard' && me.you.hand.length === hand0 + 2 && me.you.library.length === lib0 - 3, [div.zone, me.you.hand.length - hand0, lib0 - me.you.library.length]);
  check('the defender loses 5, the other opponent none', l0[0] - d.you.life === 5 && o.you.life === l0[1], [l0, d.you.life, o.you.life]);
  check('no gap on Velomachus', !gaps(me, 'Velomachus Lorehold').length, gaps(me, 'Velomachus Lorehold'));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
