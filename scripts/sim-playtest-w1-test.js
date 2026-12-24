#!/usr/bin/env node
'use strict';
// engine2/sim: ward (702.21) — W1. Real rows and CardIRs from scripts/fixtures/playtest-cards-w1.json; each card's
// sentences through the kernel at a small table.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-w1.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || (o && o.pilot && !Array.isArray(o.pilot) ? o.pilot : {})) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const F_sub = (g, o, s) => require('../engine2/sim/filter').hasSub(g, o, s);
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const untapAll = g => { for (const o of g.bf) o.tapped = false; g.dirty(); };
const logSince = (g, n) => g.log.slice(n).map(l => l.text).join(' | ');
/** The next turn of `g` at the table (a later turn for plot): a new turn mark, main phase 1, lands untapped. */
/** One combat for `ag`: `pairs` = [[attacker, defending game]], nobody blocks. */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
}
const t0 = g => g.table;
function nextTurn(t, g) { t.round++; g.turnSeq++; g.turnKey = 'y' + g.turnSeq; t.active = g; g.phase = 'main1'; untapAll(g); }

console.log('module: W1');
const W = require('../engine2/sim/ward');
/** `me` casts `name` from hand at `target` (an opponent's permanent); the whole stack resolves. */
function castAt(me, put, name, target, n0) {
  const sp = put(me, name, 'hand');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === target).concat(c.filter(o => o !== target)).slice(0, n);
  me.pilot.chooseTargets = me.pilot.chooseEnemyTargets;
  me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === target).slice(0, n);
  me.pilot.chooseOwnTargets = (gg, c, n) => c.filter(o => o === target).slice(0, n);
  const info = me.castable(sp, 'hand');
  if (!info) throw new Error('not castable: ' + name);
  me.cast(sp, info, { target }); me.flush(); me.table.settle(); me.flush();
  return sp;
}
const alive = o => o.zone === 'battlefield';
const tapped = g => g.bf.filter(o => o.def.isLand && o.tapped).length;

console.log('Ward {2} (Cactusfolk Sureshot): Doom Blade from an opponent who cannot pay — countered');
{
  const { t, g, put } = pod([['Doom Blade'], ['Cactusfolk Sureshot']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 2);
  const s = put(op, 'Cactusfolk Sureshot');
  const n0 = me.log.length;
  const db = castAt(me, put, 'Doom Blade', s);
  check('Sureshot is still on the battlefield (the ward trigger countered Doom Blade)', alive(s), logSince(me, n0) + ' || ' + logSince(op, 0));
  check('Doom Blade went to the graveyard as a countered spell', db.zone === 'graveyard');
}

console.log('Ward {2}: the trigger goes on the stack above Swords (controlled by the warded permanent\'s controller); paid when the caster can');
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Cactusfolk Sureshot']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 3);
  const s = put(op, 'Cactusfolk Sureshot');
  const db = put(me, 'Swords to Plowshares', 'hand');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === s).slice(0, n);
  t.running = true;
  me.cast(db, me.castable(db, 'hand')); t.collect();
  const top = t.stack[t.stack.length - 1];
  check('stack: Swords, then the ward trigger on top', t.stack.length === 2 && t.stack[0].obj === db && top.trigger && top.g === op && top.src === s, t.stack.map(x => x.label || (x.obj && x.obj.def.name)));
  t.running = false; t.run(); me.flush(); t.settle();
  check('the caster paid {2} (3 lands tapped in all) and Swords resolved', !alive(s) && tapped(me) === 3, { s: s.zone, tapped: tapped(me) });
}

console.log('Ward—Pay 3 life (Sedgemoor Witch): paid with life to spare; not paid when it would leave the caster at 0');
{
  const { t, g, put } = pod([['Swords to Plowshares x2'], ['Sedgemoor Witch']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 4);
  const s = put(op, 'Sedgemoor Witch');
  castAt(me, put, 'Swords to Plowshares', s);
  check('life 40 → 37 and the Witch is destroyed', me.you.life === 37 && !alive(s), { life: me.you.life, s: s.zone, log: logSince(me, 0).slice(-400), ol: logSince(op, 0).slice(-400) });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Sedgemoor Witch']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  me.you.life = 3;
  const s = put(op, 'Sedgemoor Witch');
  castAt(me, put, 'Swords to Plowshares', s);
  check('at 3 life the AI does not pay 3 (it would lose): countered', me.you.life === 3 && alive(s), { life: me.you.life, s: s.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Sedgemoor Witch']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  me.you.life = 2;
  const s = put(op, 'Sedgemoor Witch');
  me.pilot.payWard = (gg, payable) => payable[0];          // would pay if it could
  castAt(me, put, 'Swords to Plowshares', s);
  check('at 2 life the cost cannot be paid at all (119.4): countered', me.you.life === 2 && alive(s), { life: me.you.life, s: s.zone });
}

console.log('Ward—Discard a card (Forum Necroscribe): discards when it has a card; countered when its hand is empty');
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant'], ['Forum Necroscribe']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const s = put(op, 'Forum Necroscribe');
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  const hg = put(me, 'Hill Giant', 'hand');
  castAt(me, put, 'Swords to Plowshares', s);
  check('Hill Giant discarded, Necroscribe destroyed', hg.zone === 'graveyard' && !alive(s), { hg: hg.zone, s: s.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Forum Necroscribe']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const s = put(op, 'Forum Necroscribe');
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  castAt(me, put, 'Swords to Plowshares', s);
  check('empty hand: countered', alive(s), s.zone);
}

console.log('An ability is countered too (Prodigal Sorcerer at a ward {2} creature, no mana)');
{
  const { t, g, put } = pod([['Prodigal Sorcerer'], ['Kitesail Larcenist']]);
  const me = g[0], op = g[1];
  // (the Larcenist first: its enters trigger would make the Sorcerer a Treasure, cd068d070)
  const k = put(op, 'Kitesail Larcenist');
  const ps = put(me, 'Prodigal Sorcerer');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === k).slice(0, n);
  me.pilot.chooseTargets = me.pilot.chooseEnemyTargets;
  const rec = ps.def.activated[0];
  const n0 = me.log.length;
  me.activate(ps, rec, me.activatable(ps, rec)); me.flush(); t.settle(); me.flush();
  check('Larcenist (ward {1}) has no damage; the ability was countered', alive(k) && !(k.damage > 0), logSince(me, n0) + ' || ' + logSince(op, 0).slice(-300));
}

console.log('"This spell can\'t be countered" (Abrupt Decay): ward triggers, the AI does not pay, the spell still resolves');
{
  const { t, g, put } = pod([['Abrupt Decay'], ['Kitesail Larcenist']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Swamp', 1); lands(me, put, 'Forest', 2);
  const k = put(op, 'Kitesail Larcenist');
  const n0 = op.log.length;
  castAt(me, put, 'Abrupt Decay', k);
  check('Larcenist destroyed; one land left untapped (ward {1} not paid)', !alive(k) && tapped(me) === 2, { k: k.zone, tapped: tapped(me) });
  check('the ward trigger resolved', /ward/i.test(logSince(op, n0)), logSince(op, n0));
}

console.log('Several instances trigger separately (Storvald gives ward {3} to Cactusfolk Sureshot, which has ward {2})');
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Cactusfolk Sureshot', 'Storvald, Frost Giant Jarl']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 6);
  put(op, 'Storvald, Frost Giant Jarl');
  const s = put(op, 'Cactusfolk Sureshot');
  check('two instances: {2} printed and {3} from Storvald', W.instances(op, s).map(w => w.cost.text).sort().join(',') === '{2},{3}', W.instances(op, s).map(w => w.cost && w.cost.text));
  const db = put(me, 'Swords to Plowshares', 'hand');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === s).slice(0, n);
  t.running = true; me.cast(db, me.castable(db, 'hand')); t.collect();
  check('two ward triggers on the stack', t.stack.filter(x => x.trigger && x.src === s).length === 2, t.stack.map(x => x.label));
  t.running = false; t.run(); me.flush(); t.settle();
  check('6 lands: {2} + {3} + Swords paid, Sureshot exiled', !alive(s) && tapped(me) === 6, { s: s.zone, t: tapped(me) });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Cactusfolk Sureshot', 'Storvald, Frost Giant Jarl']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 5);
  put(op, 'Storvald, Frost Giant Jarl');
  const s = put(op, 'Cactusfolk Sureshot');
  castAt(me, put, 'Swords to Plowshares', s);
  check('5 lands: one instance paid, the other not: countered', alive(s), s.zone);
}

console.log('Granted ward: Star Whale (other creatures you control), Plate Armor (equipped), Chains of Custody (enchanted), Cathedral Acolyte (with a counter)');
{
  const { t, g, put } = pod([['Swords to Plowshares x2'], ['Star Whale', 'Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const wh = put(op, 'Star Whale'), hg = put(op, 'Hill Giant');
  check('Hill Giant has ward {2}; Star Whale has none', W.instances(op, hg).map(w => w.cost.text).join() === '{2}' && !op.hasKw(wh, 'ward'));
  castAt(me, put, 'Swords to Plowshares', hg);
  check('Swords on the Giant countered (no mana left)', alive(hg), hg.zone);
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Plate Armor', 'Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 1);
  const hg = put(op, 'Hill Giant');
  const pa = put(op, 'Plate Armor'); pa.attachedTo = hg; op.dirty();
  check('equipped Hill Giant: 6/6 with ward {1}', op.chars(hg).power === 6 && W.instances(op, hg).map(w => w.cost.text).join() === '{1}', { p: op.chars(hg).power, w: W.instances(op, hg).map(w => w.cost && w.cost.text) });
  castAt(me, put, 'Swords to Plowshares', hg);
  check('Swords countered', alive(hg), hg.zone);
  check('Plate Armor itself has no ward', !op.hasKw(pa, 'ward'));
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Chains of Custody', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const hg = put(op, 'Hill Giant');
  const cc = put(op, 'Chains of Custody'); cc.attachedTo = hg; op.dirty();
  check('enchanted creature has ward {2}', W.instances(op, hg).map(w => w.cost.text).join() === '{2}', W.instances(op, hg).map(w => w.cost && w.cost.text));
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Cathedral Acolyte', 'Hill Giant']]);
  const me = g[0], op = g[1];
  const hg = put(op, 'Hill Giant'); put(op, 'Cathedral Acolyte');
  check('no counter: no ward', !op.hasKw(hg, 'ward'));
  op.addCounter(hg, '+1/+1', 1);
  check('a +1/+1 counter: ward {1}', W.instances(op, hg).map(w => w.cost.text).join() === '{1}', W.instances(op, hg).map(w => w.cost && w.cost.text));
}

console.log('Granted with a quoted cost: Hexing Squelcher ("Ward—Pay 2 life."), Mishra ("Ward—Sacrifice a permanent."), Winter (artifacts)');
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Hexing Squelcher', 'Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const hq = put(op, 'Hexing Squelcher'), hg = put(op, 'Hill Giant');
  check('Squelcher has its own Ward—Pay 2 life; the Giant has the granted one', W.instances(op, hq).map(w => w.cost.text).join() === 'Pay 2 life' && W.instances(op, hg).map(w => w.cost.text).join() === 'Pay 2 life', [W.instances(op, hq).map(w => w.cost && w.cost.text), W.instances(op, hg).map(w => w.cost && w.cost.text)]);
  castAt(me, put, 'Swords to Plowshares', hg);
  check('the caster pays 2 life; the Giant is destroyed', me.you.life === 38 && !alive(hg), { life: me.you.life, hg: hg.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Raging Goblin', 'Llanowar Elves'], ['Mishra, Tamer of Mak Fawa', 'Hill Giant']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const rg = put(me, 'Raging Goblin');
  put(op, 'Mishra, Tamer of Mak Fawa'); const hg = put(op, 'Hill Giant');
  check('Hill Giant has "Ward—Sacrifice a permanent."', W.instances(op, hg).map(w => w.cost.text).join() === 'Sacrifice a permanent', W.instances(op, hg).map(w => w.cost && w.cost.text));
  me.pilot.chooseSacrifice = (gg, c, n) => c.filter(o => o === rg).slice(0, n);
  castAt(me, put, 'Swords to Plowshares', hg);
  check('the caster sacrificed Raging Goblin; the Giant is destroyed', rg.zone === 'graveyard' && !alive(hg), { rg: rg.zone, hg: hg.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Winter, Cursed Rider', 'Sol Ring']]);
  const me = g[0], op = g[1];
  const w = put(op, 'Winter, Cursed Rider'), sr = put(op, 'Sol Ring');
  check('Winter: its own Ward—Pay 2 life; Sol Ring (an artifact) has the granted one', W.instances(op, w).length === 1 && W.instances(op, sr).map(x => x.cost.text).join() === 'Pay 2 life', [W.instances(op, w).length, W.instances(op, sr).map(x => x.cost && x.cost.text)]);
}

console.log('Conditional and variable ward: Iymrith (while untapped), Minthara ({X} = experience counters), Phyrexian Fleshgorger (life = power)');
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Iymrith, Desert Doom']]);
  const me = g[0], op = g[1];
  const iy = put(op, 'Iymrith, Desert Doom');
  check('untapped: ward {4}', W.instances(op, iy).map(w => w.cost.text).join() === '{4}');
  iy.tapped = true; op.dirty();
  check('tapped: no ward', !op.hasKw(iy, 'ward') && !W.instances(op, iy).length);
  lands(me, put, 'Plains', 2);
  castAt(me, put, 'Swords to Plowshares', iy);
  check('tapped Iymrith is destroyed by Swords (no ward trigger)', !alive(iy), iy.zone);
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Minthara, Merciless Soul']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 3);
  const mi = put(op, 'Minthara, Merciless Soul');
  op.you.pcounters = { experience: 3 };
  castAt(me, put, 'Swords to Plowshares', mi);
  check('X = 3 experience counters: {3} more than 2 left: countered', alive(mi), mi.zone);
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Minthara, Merciless Soul']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 3);
  const mi = put(op, 'Minthara, Merciless Soul');
  op.you.pcounters = { experience: 2 };
  castAt(me, put, 'Swords to Plowshares', mi);
  check('X = 2: paid, Minthara destroyed', !alive(mi) && tapped(me) === 3, { m: mi.zone, t: tapped(me) });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Phyrexian Fleshgorger']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const fg = put(op, 'Phyrexian Fleshgorger');
  castAt(me, put, 'Swords to Plowshares', fg);
  check('pays life equal to its power (7): 40 → 33, destroyed', me.you.life === 33 && !alive(fg), { life: me.you.life, f: fg.zone });
}

console.log('Other costs: {2} and 2 life (Captain Howler), discard or {2} (Titania), five poison (Serpent Society), collect evidence 4 (Axebane Ferox), blight 2 (Auntie Ool), discard at random (Alpharael)');
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Captain Howler, Sea Scourge']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 4);
  const ch = put(op, 'Captain Howler, Sea Scourge');
  castAt(me, put, 'Swords to Plowshares', ch);
  check('{2} and 2 life paid', me.you.life === 38 && tapped(me) === 3 && !alive(ch), { life: me.you.life, t: tapped(me), c: ch.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Captain Howler, Sea Scourge']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const ch = put(op, 'Captain Howler, Sea Scourge');
  castAt(me, put, 'Swords to Plowshares', ch);
  check('life but only {1} left: the whole cost cannot be paid: countered, no life paid', me.you.life === 40 && alive(ch), { life: me.you.life, c: ch.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant'], ['Titania, Rugged Rumbler']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  const hg = put(me, 'Hill Giant', 'hand');
  const ti = put(op, 'Titania, Rugged Rumbler');
  castAt(me, put, 'Swords to Plowshares', ti);
  check('no mana left: discards Hill Giant instead of paying {2}', hg.zone === 'graveyard' && !alive(ti), { hg: hg.zone, ti: ti.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Titania, Rugged Rumbler']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 4);
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  const ti = put(op, 'Titania, Rugged Rumbler');
  castAt(me, put, 'Swords to Plowshares', ti);
  check('empty hand: pays {2}', tapped(me) === 3 && !alive(ti), { t: tapped(me), ti: ti.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['The Serpent Society']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const ss = put(op, 'The Serpent Society');
  castAt(me, put, 'Swords to Plowshares', ss);
  check('gets five poison counters; destroyed', (me.you.poison || 0) === 5 && !alive(ss), { p: me.you.poison, s: ss.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['The Serpent Society']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  me.you.poison = 5;
  const ss = put(op, 'The Serpent Society');
  castAt(me, put, 'Swords to Plowshares', ss);
  check('at 5 poison it does not take five more: countered', (me.you.poison || 0) === 5 && alive(ss), { p: me.you.poison, s: ss.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Craw Wurm', 'Raging Goblin'], ['Axebane Ferox']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const cw = put(me, 'Craw Wurm', 'graveyard'), rg = put(me, 'Raging Goblin', 'graveyard');
  const af = put(op, 'Axebane Ferox');
  castAt(me, put, 'Swords to Plowshares', af);
  check('collects evidence 4: Craw Wurm (6) exiled, Raging Goblin kept; destroyed', cw.zone === 'exile' && rg.zone === 'graveyard' && !alive(af), { cw: cw.zone, rg: rg.zone, af: af.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Raging Goblin'], ['Axebane Ferox']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  put(me, 'Raging Goblin', 'graveyard');
  const af = put(op, 'Axebane Ferox');
  castAt(me, put, 'Swords to Plowshares', af);
  check('graveyard mana value 1 < 4: cannot collect evidence (701.59b): countered', alive(af), af.zone);
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Craw Wurm', 'Raging Goblin'], ['Auntie Ool, Cursewretch']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const cw = put(me, 'Craw Wurm'), rg = put(me, 'Raging Goblin');
  const ao = put(op, 'Auntie Ool, Cursewretch');
  castAt(me, put, 'Swords to Plowshares', ao);
  check('blight 2: two -1/-1 counters on Craw Wurm (it survives), Auntie Ool destroyed', (cw.counters && cw.counters['-1/-1']) === 2 && alive(cw) && alive(rg) && !alive(ao), { cw: cw.counters, ao: ao.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Auntie Ool, Cursewretch']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const ao = put(op, 'Auntie Ool, Cursewretch');
  castAt(me, put, 'Swords to Plowshares', ao);
  check('no creature to blight (701.68b): countered', alive(ao), ao.zone);
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant', 'Craw Wurm'], ['Alpharael, Stonechosen']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  put(me, 'Hill Giant', 'hand'); put(me, 'Craw Wurm', 'hand');
  const al = put(op, 'Alpharael, Stonechosen');
  me.pilot.chooseDiscard = () => { throw new Error('a random discard is not a choice'); };
  castAt(me, put, 'Swords to Plowshares', al);
  check('discards one card at random (no choice asked); destroyed', me.you.hand.length === 1 && me.you.graveyard.some(c => /Hill Giant|Craw Wurm/.test(c.def.name)) && !alive(al), { h: me.you.hand.map(c => c.def.name), a: al.zone });
}

console.log('Typed costs: Saruman (discard an enchantment, instant, or sorcery card), Ygra (sacrifice a Food), Sauron (legendary artifact or creature), Ulamog\'s Dreadsire (mana value 1+), Ulamog (two permanents), Valgavoth (three nonland), Evin (a creature)');
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant', 'Opt'], ['Saruman of Many Colors']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  const hg = put(me, 'Hill Giant', 'hand');
  const sa = put(op, 'Saruman of Many Colors');
  castAt(me, put, 'Swords to Plowshares', sa);
  check('only a creature card in hand: cannot pay: countered, Hill Giant kept', alive(sa) && hg.zone === 'hand', { s: sa.zone, hg: hg.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant', 'Opt'], ['Saruman of Many Colors']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  for (const c of me.you.hand.slice()) me.move(c, 'library');
  const hg = put(me, 'Hill Giant', 'hand'), opt = put(me, 'Opt', 'hand');
  const sa = put(op, 'Saruman of Many Colors');
  castAt(me, put, 'Swords to Plowshares', sa);
  check('discards Opt (an instant), not Hill Giant; destroyed', opt.zone === 'graveyard' && hg.zone === 'hand' && !alive(sa), { opt: opt.zone, hg: hg.zone, s: sa.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares x2', 'Hill Giant'], ['Ygra, Eater of All']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const yg = put(op, 'Ygra, Eater of All');
  // "Other creatures are Food artifacts in addition to their other types" (read/change_type.js, layers.js): anyone's, not Ygra
  { const hg0 = put(me, 'Hill Giant'); me.dirty();
    check('Ygra: other creatures are Food artifacts in addition to their other types (still Giant creatures); Ygra is not', hg0.def.types.has('artifact') && hg0.def.types.has('creature') && hg0.def.subLc.includes('food') && hg0.def.subLc.includes('giant') && !yg.def.types.has('artifact') && !skipsOf(op, 'Ygra, Eater of All').length, { types: [...hg0.def.types], subs: hg0.def.subLc, skips: skipsOf(op, 'Ygra, Eater of All') });
    me.move(hg0, 'library'); me.flush(); }
  castAt(me, put, 'Swords to Plowshares', yg);
  check('no Food: Swords countered', alive(yg), yg.zone);
  const { tokenDef } = require('../engine2/sim/cards');
  me.createToken(tokenDef({ name: 'Food', types: 'Artifact — Food', abilities_text: '{2}, {T}, Sacrifice this artifact: You gain 3 life.', predefined: true }), {});
  const food = me.bf.find(o => o.def.name === 'Food');
  untapAll(me);
  castAt(me, put, 'Swords to Plowshares', yg);
  check('with a Food token: the Food is sacrificed; Ygra exiled', food.zone !== 'battlefield' && !alive(yg), { f: food.zone, y: yg.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Tormod\'s Crypt', 'Raging Goblin'], ['Ulamog\'s Dreadsire']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const tc = put(me, 'Tormod\'s Crypt');
  const ud = put(op, 'Ulamog\'s Dreadsire');
  castAt(me, put, 'Swords to Plowshares', ud);
  check('only a 0-mana-value permanent besides lands: lands are mana value 0 too: countered', alive(ud) && tc.zone === 'battlefield', { u: ud.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant'], ['Ulamog\'s Dreadsire']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const hg = put(me, 'Hill Giant');
  const ud = put(op, 'Ulamog\'s Dreadsire');
  castAt(me, put, 'Swords to Plowshares', ud);
  check('Hill Giant (mana value 4) sacrificed; Dreadsire destroyed', hg.zone === 'graveyard' && !alive(ud), { hg: hg.zone, u: ud.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant'], ['Sauron, the Dark Lord']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  put(me, 'Hill Giant');
  const sa = put(op, 'Sauron, the Dark Lord');
  castAt(me, put, 'Swords to Plowshares', sa);
  check('no legendary artifact or creature: countered', alive(sa), sa.zone);
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant', 'Raging Goblin'], ['Ulamog, the Defiler']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const hg = put(me, 'Hill Giant'), rg = put(me, 'Raging Goblin');
  const ul = put(op, 'Ulamog, the Defiler');
  castAt(me, put, 'Swords to Plowshares', ul);
  check('sacrifices two permanents; Ulamog destroyed', me.you.graveyard.filter(c => c.def.isPermanent).length >= 2 && !alive(ul), { gy: me.you.graveyard.map(c => c.def.name), u: ul.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Hill Giant', 'Raging Goblin'], ['Valgavoth, Terror Eater']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  put(me, 'Hill Giant'); put(me, 'Raging Goblin');
  const va = put(op, 'Valgavoth, Terror Eater');
  castAt(me, put, 'Swords to Plowshares', va);
  check('two nonland permanents (lands don\'t count): cannot sacrifice three: countered', alive(va) && me.bf.filter(o => !o.def.isLand).length === 2, { v: va.zone });
}
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Raging Goblin'], ['Evin, Waterdeep Opportunist']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const rg = put(me, 'Raging Goblin');
  const ev = put(op, 'Evin, Waterdeep Opportunist');
  castAt(me, put, 'Swords to Plowshares', ev);
  check('sacrifices Raging Goblin; Evin destroyed', rg.zone === 'graveyard' && !alive(ev), { rg: rg.zone, e: ev.zone });
}

console.log('No ward trigger for your own spell; an Aura spell is a target (Pacifism)');
{
  const { t, g, put } = pod([['Swords to Plowshares', 'Cactusfolk Sureshot'], ['Hill Giant', 'Kitesail Larcenist']]);
  const me = g[0], op = g[1];
  const s = put(me, 'Cactusfolk Sureshot'), k = put(op, 'Kitesail Larcenist');
  me.queue.length = 0; op.queue.length = 0;
  me.becameTargets([s], null, { picked: new Map() });
  check('your own spell or ability targeting your warded creature: no ward trigger', !me.queue.length && !op.queue.length);
  op.becameTargets([k], null, { picked: new Map() });
  check('…and an opponent\'s own permanent for them: none either', !me.queue.length && !op.queue.length);
  me.becameTargets([k], null, { picked: new Map() });
  check('an opponent\'s warded permanent: one ward trigger on its controller', op.queue.length === 1 && op.queue[0].src === k);
  op.queue.length = 0;
}
{
  const { t, g, put } = pod([['Pacifism'], ['Cactusfolk Sureshot']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const s = put(op, 'Cactusfolk Sureshot');
  const pc = castAt(me, put, 'Pacifism', s);
  check('Pacifism countered by ward (graveyard), not attached', pc.zone === 'graveyard' && !s.attachedBy, pc.zone);
}

console.log('Printed on a back face (Moonrage Brute: Ward—Pay 3 life); the deck check records what is not read');
{
  const { buildDef } = require('../engine2/sim/cards');
  const d = buildDef(row('Brutal Cathar // Moonrage Brute'));
  check('front: no ward; back: Ward—Pay 3 life', !W.printed(d).length && d.backDef && W.printed(d.backDef).map(w => w.text).join() === 'Pay 3 life');
  check('Nowhere to Run: "Ward abilities of those creatures don\'t trigger" read (no_ward, ward.js trigger; c5 rescan-0930 row)', !W.audit(buildDef(row('Nowhere to Run'))).length, W.audit(buildDef(row('Nowhere to Run'))));
  check('Shay Cormac: losing ward read (lose:ward, instances() finds none; c5 rescan-0930 row)', !W.audit(buildDef(row('Shay Cormac'))).length, W.audit(buildDef(row('Shay Cormac'))));
}

console.log('The AI weighs ward when it chooses a target');
{
  const { t, g, put } = pod([['Swords to Plowshares'], ['Cactusfolk Sureshot', 'Hill Giant', 'Craw Wurm']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 2);
  const s = put(op, 'Cactusfolk Sureshot'), cw = put(op, 'Craw Wurm');
  const db = put(me, 'Swords to Plowshares', 'hand');
  const pick = sim.makePilot({ interaction: 'fire' }).chooseEnemyTargets;
  me.casting = { obj: db };
  const got = pick.call(me.pilot, me, [s, cw], 1, 'destroy');
  me.casting = null;
  check('with no mana to spare for ward {2}, Swords goes at Craw Wurm, not Cactusfolk Sureshot', got[0] === cw, got.map(o => o.def.name));
}

console.log('Ward granted by an ability: Hall of Storm Giants (until end of turn), Dancing Sword (verified); a token with ward (Fugitive of the Judoon); a face-down creature (disguise: ward {2})');
{
  const { t, g, put } = pod([['Hall of Storm Giants', 'Island'], ['Swords to Plowshares']]);
  const me = g[0], op = g[1];
  const hall = put(me, 'Hall of Storm Giants');
  lands(me, put, 'Island', 6);
  const rec = hall.def.activated.find(r => /7\/7/.test(r.a.text || ''));
  me.activate(hall, rec, me.activatable(hall, rec)); me.flush(); t.settle(); me.flush();
  check('Hall is a 7/7 creature with ward {3}', me.isCreature(hall) && me.chars(hall).power === 7 && W.instances(me, hall).map(w => w.cost && w.cost.text).join() === '{3}', { c: me.isCreature(hall), w: W.instances(me, hall).map(w => w.cost && w.cost.text) });
  lands(op, put, 'Plains', 3);
  castAt(op, put, 'Swords to Plowshares', hall);
  check('Swords from an opponent with {2} left: countered', alive(hall), hall.zone);
}
{
  const { t, g, put } = pod([['Dancing Sword', 'Hill Giant'], ['Swords to Plowshares']]);
  const me = g[0], op = g[1];
  const hg = put(me, 'Hill Giant'), ds = put(me, 'Dancing Sword'); ds.attachedTo = hg; me.dirty();
  me.pilot.chooseMay = () => true;
  me.destroy(hg); me.flush(); t.settle(); me.flush();
  // e3e415 (band71): the trigger makes the Sword a 1/1 Construct creature with ward {1} that is no longer an Equipment; the grant is verified (ward.js GRANT_VERIFIED)
  check('Dancing Sword: a creature with ward after the trigger, and its ward grant verified', me.isCreature(ds) && me.hasKw(ds, 'ward') && !W.audit(ds.def).some(r => /not verified/.test(r)), [me.isCreature(ds), me.hasKw(ds, 'ward'), W.audit(ds.def)]);
}
{
  const { tokenDef } = require('../engine2/sim/cards');
  const d = tokenDef({ name: 'Human', types: 'Creature', colors: ['W'], pt: '1/1', abilities_text: 'Ward {2}' });
  check('Fugitive of the Judoon\'s Human token: ward {2}, nothing unread', W.printed(d).map(w => w.text).join() === '{2}' && d.keywords.has('ward') && !d.unmodelledText);
}
{
  const { t, g, put } = pod([['Mistway Spy'], ['Swords to Plowshares']]);
  const me = g[0], op = g[1];
  const ms = put(me, 'Mistway Spy'); me.putFaceDown(ms, 'disguise'); me.dirty();
  check('face down (disguise): a 2/2 with ward {2}', me.chars(ms).power === 2 && W.instances(me, ms).map(w => w.cost && w.cost.text).join() === '{2}', W.instances(me, ms).map(w => w.cost && w.cost.text));
  lands(op, put, 'Plains', 2);
  castAt(op, put, 'Swords to Plowshares', ms);
  check('Swords with {1} left: countered', alive(ms), ms.zone);
}


// ── Role tokens (111.10j–r, 303.4i, 704.5y): roles.js ────────────────────────────────────────────────────────────────
console.log('\nRole tokens');
const ROLESM = require('../engine2/sim/roles');
const rolesOf = g => g.bf.filter(o => o.def.role);
const roleOn = (g, host) => rolesOf(g).filter(r => r.attachedTo === host).map(r => r.def.role);
const ch = o => o.home.chars(o);
const settleAll = (t, me) => { me.flush(); t.settle(); me.flush(); };
{
  const { t, g: [me, op], put } = pod([['Monstrous Rage', 'Cursed Courtier', "Witch's Mark", 'Charmed Clothier', 'Ellivere of the Wild Court', 'Gylwain, Casting Director', 'Shatter the Oath'], ['Grizzly Bears', 'Swords to Plowshares']]);
  lands(me, put, 'Mountain', 6); lands(me, put, 'Plains', 6); lands(me, put, 'Swamp', 6); lands(me, put, 'Forest', 6); lands(op, put, 'Plains', 3);
  const bear = put(me, 'Grizzly Bears');
  // Monstrous Rage: "Target creature gets +2/+0 until end of turn. Create a Monster Role token attached to it."
  castAt(me, put, 'Monstrous Rage', bear);
  check('Monstrous Rage: a Monster Role attached to the target; 2/2 +2/+0 +1/+1 = 5/3 with trample', roleOn(me, bear).join() === 'monster' && ch(bear).power === 5 && ch(bear).toughness === 3 && ch(bear).keywords.has('trample'), [roleOn(me, bear), ch(bear).power, ch(bear).toughness]);
  const monster = rolesOf(me)[0];
  check('…the Role is a token Enchantment — Aura Role', monster.isToken && monster.def.isAura && monster.def.types.has('enchantment') && F_sub(me, monster, 'role'));
  // Cursed Courtier: "When this creature enters, create a Cursed Role token attached to it." (base 1/1)
  const cc = put(me, 'Cursed Courtier');
  check('Cursed Courtier: a Cursed Role on itself: base power and toughness 1/1', roleOn(me, cc).join() === 'cursed' && ch(cc).power === 1 && ch(cc).toughness === 1, [ch(cc).power, ch(cc).toughness]);
  // Witch's Mark on the bear: 704.5y — the Monster Role goes; only the newest (Wicked) stays.
  const sp = put(me, "Witch's Mark", 'hand'); me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === bear).slice(0, n);
  me.cast(sp, me.castable(sp, 'hand'), {}); settleAll(t, me);
  check("Witch's Mark on the bear: 704.5y — only the newest Role (Wicked) stays; the Monster Role is gone", roleOn(me, bear).join() === 'wicked' && monster.zone !== 'battlefield' && ch(bear).power === 5 && !ch(bear).keywords.has('trample'), [roleOn(me, bear), monster.zone, ch(bear).power]);
  // Charmed Clothier: Royal Role on another target creature you control: +1/+1 and ward {1}.
  me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === cc).slice(0, n);
  put(me, 'Charmed Clothier');
  check('Charmed Clothier: a Royal Role on Cursed Courtier replaces its Cursed Role (704.5y): printed size +1/+1, ward {1}', roleOn(me, cc).join() === 'royal' && ch(cc).power === cc.def.basePower + 1 && W.instances(me, cc).some(i => i.cost && i.cost.text === '{1}'), [roleOn(me, cc), ch(cc).power]);
  // …the Royal Role's ward: the opponent's Swords to Plowshares with no mana left over is countered.
  untapAll(op); for (const l of op.bf.filter(o => o.def.isLand).slice(1)) l.tapped = true; op.dirty();
  castAt(op, put, 'Swords to Plowshares', cc);
  check("…Royal Role's ward {1}: the opponent's Swords with nothing left to pay is countered", alive(cc), cc.zone);
  // Ellivere: Virtuous Role (+1/+1 for each enchantment you control).
  me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === bear).slice(0, n);
  const el = put(me, 'Ellivere of the Wild Court');
  const ench = me.bf.filter(o => o.def.types.has('enchantment')).length;
  check(`Ellivere: a Virtuous Role on the bear (newest; Wicked goes): +1/+1 for each of ${ench} enchantments`, roleOn(me, bear).join() === 'virtuous' && ch(bear).power === 2 + 2 + ench, [roleOn(me, bear), ch(bear).power, ench]);
  // Gylwain: the mode's "attached to that creature": the creature that entered (Gylwain itself).
  me.pilot.chooseModes = () => [2];
  const gy = put(me, 'Gylwain, Casting Director');
  check('Gylwain enters: mode 3 — a Monster Role attached to "that creature" (Gylwain)', roleOn(me, gy).join() === 'monster', roleOn(me, gy));
  check('No Role sentence of these cards flagged', ['Monstrous Rage', 'Cursed Courtier', "Witch's Mark", 'Charmed Clothier', 'Ellivere of the Wild Court', 'Gylwain, Casting Director'].every(n => !skipsOf(me, n).some(x => /role/i.test(x))), ['Monstrous Rage', 'Gylwain, Casting Director'].map(n => skipsOf(me, n)));
}
{
  // Wicked: "When this token is put into a graveyard from the battlefield, each opponent loses 1 life." Shatter the Oath.
  const { t, g: [me, op], put } = pod([['Shatter the Oath', 'Hill Giant'], ['Grizzly Bears']]);
  lands(me, put, 'Swamp', 6); lands(me, put, 'Plains', 4);
  const hg = put(me, 'Hill Giant'), ob = put(op, 'Grizzly Bears');
  const sp = put(me, 'Shatter the Oath', 'hand');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.filter(o => o === ob).slice(0, n); me.pilot.chooseTargets = me.pilot.chooseEnemyTargets;
  me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === hg).slice(0, n);
  me.cast(sp, me.castable(sp, 'hand'), {}); settleAll(t, me);
  check('Shatter the Oath: destroys the target; a Wicked Role on Hill Giant (+1/+1)', ob.zone !== 'battlefield' && roleOn(me, hg).join() === 'wicked' && ch(hg).power === 4, [ob.zone, roleOn(me, hg)]);
  const l0 = op.you.life, wk = rolesOf(me)[0];
  me.move(hg, 'graveyard'); settleAll(t, me);
  check('…Hill Giant dies: the Wicked Role goes to the graveyard (704.5m) and the opponent loses 1 life', wk.zone !== 'battlefield' && op.you.life === l0 - 1, [wk.zone, l0, op.you.life]);
}
{
  // Embereth Veteran: "{1}, Sacrifice this creature: Create a Young Hero Role token attached to another target creature."
  // — on the opponent's creature (any creature); its controller's attack triggers the Young Hero's counter (toughness ≤ 3).
  const { t, g: [me, op], put } = pod([['Embereth Veteran', 'Living Lectern'], ['Grizzly Bears', 'Hill Giant']]);
  lands(me, put, 'Mountain', 4); lands(me, put, 'Island', 4);
  const ob = put(op, 'Grizzly Bears'), bear = put(me, 'Grizzly Bears');
  const ev = put(me, 'Embereth Veteran');
  me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === ob).slice(0, n);
  const pick = []; const cc0 = me.pilot.chooseCreatures; me.pilot.chooseCreatures = (gg, c, n, p, x) => { pick.push(c.map(o => o.home.name + ':' + o.def.name)); return cc0(gg, c, n, p, x); };
  me.isHuman = true;        // the person's choice: every legal creature is offered (another target creature: not the Veteran)
  me.activate(ev, ev.def.activated[0], me.activatable(ev, ev.def.activated[0])); settleAll(t, me);
  me.isHuman = false;
  check("Embereth Veteran: a Young Hero Role on the opponent's Grizzly Bears (the Veteran is not offered: it is sacrificed / \"another\")", roleOn(me, ob).join() === 'young hero' && pick.length === 1 && pick[0].length === 2 && !pick[0].some(x => /Veteran/.test(x)), pick);
  attackWith(t, op, [[ob, me]]);
  check("…the opponent's Bears attack: Young Hero's trigger (its controller's) puts a +1/+1 counter (toughness 2 ≤ 3)", (ob.counters || {})['+1/+1'] === 1, ob.counters);
  // Living Lectern: Sorcerer Role on up to one other target creature you control; attacks: scry 1.
  nextTurn(t, me); me.combat = null;
  const ll = put(me, 'Living Lectern'); me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === bear).slice(0, n);
  me.activate(ll, ll.def.activated[0], me.activatable(ll, ll.def.activated[0])); settleAll(t, me);
  check('Living Lectern: a Sorcerer Role on the Bears (3/3)', roleOn(me, bear).join() === 'sorcerer' && ch(bear).power === 3, roleOn(me, bear));
  const n0 = me.log.length; attackWith(t, me, [[bear, op]]);
  check('…the Bears attack: the Sorcerer Role\'s "whenever this creature attacks, scry 1" triggers', /Grizzly Bears triggers \(attack\)/.test(logSince(me, n0)), logSince(me, n0).slice(0, 200));
}
{
  // Return Triumphant: "Return target creature card … to the battlefield. Create a Young Hero Role token attached to it."
  // Spiteful Hexmage: "create a Cursed Role token attached to target creature you control" (the AI: its weakest).
  const { t, g: [me, op], put } = pod([['Return Triumphant', 'Spiteful Hexmage', 'Hill Giant'], ['Grizzly Bears']]);
  lands(me, put, 'Plains', 4); lands(me, put, 'Swamp', 4);
  const hg = put(me, 'Hill Giant');
  const hx = put(me, 'Spiteful Hexmage', 'graveyard');
  castAt(me, put, 'Return Triumphant', hx);
  check('Return Triumphant: the Hexmage returns to the battlefield with a Young Hero Role attached to it', hx.zone === 'battlefield' && rolesOf(me).length >= 1 && rolesOf(me).some(r => r.def.role === 'young hero' && r.attachedTo === hx), rolesOf(me).map(r => r.def.role + '->' + r.attachedTo.def.name));
}
{
  // 303.4i: no creature to attach it to — the token is not created. Royal Treatment's target gone before it resolves.
  const { t, g: [me, op], put } = pod([['Royal Treatment'], ['Swords to Plowshares']]);
  lands(me, put, 'Forest', 2); lands(op, put, 'Plains', 2);
  const bear = put(me, 'Grizzly Bears');
  const sp = put(me, 'Royal Treatment', 'hand');
  me.pilot.chooseOwnTargets = me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === bear).slice(0, n);
  me.cast(sp, me.castable(sp, 'hand'), {});
  me.move(bear, 'exile');            // the target leaves before Royal Treatment resolves
  settleAll(t, me);
  check('Royal Treatment with its target gone: no Royal Role is created (303.4i / the spell has no legal target)', rolesOf(me).length === 0 && !me.bf.some(o => o.def.name === 'Royal'), rolesOf(me).length);
}
{
  // Not Dead After All: the creature gains "When this creature dies, return it to the battlefield tapped …, then create a
  // Wicked Role token attached to it." — it dies, returns tapped, and the Wicked Role is attached to it.
  const { t, g: [me], put } = pod([['Not Dead After All', 'Hill Giant'], ['Grizzly Bears']]);
  lands(me, put, 'Swamp', 3);
  const hg = put(me, 'Hill Giant');
  castAt(me, put, 'Not Dead After All', hg);
  me.move(hg, 'graveyard'); settleAll(t, me);
  check('Not Dead After All: the Giant dies, returns tapped with a Wicked Role attached (4/4); nothing flagged', hg.zone === 'battlefield' && hg.tapped && roleOn(me, hg).join() === 'wicked' && ch(hg).power === 4 && !skipsOf(me, 'Not Dead After All').length, [hg.zone, roleOn(me, hg), skipsOf(me, 'Not Dead After All')]);
}
{
  // The deck check: the Role sentences the kernel does not read are recorded, not passed.
  const aud = n => require('../engine2/sim/read/keyword').unreadOf(require('../engine2/sim/cards').buildDef(row(n))), flagged = n => aud(n).some(x => x[0] === 'role token');   // P40b: read/keyword.js rdKw['role token']
  check('Role audit: Become Brutes\' "for each of those creatures" Roles are read (T326; played in sim-part-t326-test.js)', !flagged('Become Brutes'), aud('Become Brutes'));
  check('…Giant Inheritance\'s Role on target attacking creature is read (e2; played in sim-part-e2-test.js)', !flagged('Giant Inheritance'), aud('Giant Inheritance'));
  check('…Asinine Antics\' "for each creature your opponents control" Roles are read (e2; played in sim-part-e2-test.js)', !flagged('Asinine Antics'), aud('Asinine Antics'));
  check('…Twisted Sewer-Witch\'s "for each Rat you control" Roles are read (T222; played at three seats in sim-part-t222-test.js)', !flagged('Twisted Sewer-Witch'), aud('Twisted Sewer-Witch'));
  check('…Unassuming Sage ("If you do, create … attached to it") and Curse of the Werefox are read', !flagged('Unassuming Sage') && !flagged('Curse of the Werefox'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
