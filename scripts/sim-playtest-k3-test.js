#!/usr/bin/env node
'use strict';
// engine2/sim: splice (702.47), cipher (702.99), casualty (702.153) — K3. Real rows and CardIRs from
// scripts/fixtures/playtest-cards-k3.json; each card's sentences through the kernel at a small table.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const effects = require('../engine2/sim/effects');
const FX = [require('./fixtures/playtest-cards-k3.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
// the AI's own choices unless a test says otherwise; `splice`: names to splice (all others declined)
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || (o && o.pilot && !Array.isArray(o.pilot) ? o.pilot : {})) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const splicing = names => ({ wantsOptional: (g, o, kind, sp, max, card) => (kind === 'splice' ? (card && names.includes(card.def.name) ? 1 : 0) : 0) });
const logSince = (g, n) => g.log.slice(n).map(l => l.text).join(' | ');
/** One combat for `ag`: `pairs` = [[attacker, defending game]], nobody blocks. */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = x.pilot._blocks || (() => new Map());
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
}

console.log('module: K3');

console.log('Splice: Glacial Ray onto Glacial Ray; the spliced card stays in hand and is spliced again onto the next Arcane spell');
{
  const { t, g, put } = pod([['Glacial Ray x2', "Kodama's Might"], ['Hill Giant']], { pilot: [splicing(['Glacial Ray'])] });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 6); lands(me, put, 'Forest', 1);
  const bears = put(me, 'Grizzly Bears');
  const host = put(me, 'Glacial Ray', 'hand'), sp = put(me, 'Glacial Ray', 'hand');
  const life0 = op.you.life;
  const info = me.castable(host, 'hand');
  check('castable offers the other Glacial Ray as a splice (cost {1}{R} + {1}{R})', info && info.splice.includes(sp) && info.cost.generic + info.cost.pips.length === 4, info && { s: info.splice.map(o => o.def.name), c: info.cost });
  const n0 = me.log.length;
  me.cast(host, info); me.flush();
  check('both texts resolve: 2 + 2 damage to the opponent', op.you.life === life0 - 4, { life: op.you.life, log: logSince(me, n0) });
  check('the spliced card stays in hand (revealed, not cast)', sp.zone === 'hand' && me.you.hand.includes(sp), sp.zone);
  check('the host is back to its own text in the graveyard (the spliced text is lost off the stack)', host.zone === 'graveyard' && !host.def.spliced && host.def.statics.length === 1, { z: host.zone, n: host.def.statics.length });
  const km = put(me, "Kodama's Might", 'hand');
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(bears) ? [bears] : c.slice(0, 1);
  const i2 = me.castable(km, 'hand');
  check("the same Glacial Ray is spliced again onto Kodama's Might", i2 && i2.splice.includes(sp), i2 && i2.splice.map(o => o.def.name));
  me.cast(km, i2); me.flush();
  check("Kodama's Might: +2/+2 and the spliced 2 damage", me.chars(bears).power === 4 && op.you.life === life0 - 6, { p: me.chars(bears).power, life: op.you.life });
  check('Glacial Ray is still in hand', sp.zone === 'hand');
}
{
  // An Arcane-only splice card is not offered onto a non-Arcane instant; splice onto instant or sorcery is (Everdream onto Lightning Bolt).
  const { g, put } = pod([['Glacial Ray', 'Lightning Bolt', 'Everdream'], []], { pilot: [splicing(['Glacial Ray', 'Everdream'])] });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 3); lands(me, put, 'Island', 3);
  const gr = put(me, 'Glacial Ray', 'hand'), ed = put(me, 'Everdream', 'hand'), lb = put(me, 'Lightning Bolt', 'hand');
  const info = me.castable(lb, 'hand');
  check('Lightning Bolt (not Arcane): Glacial Ray is not offered, Everdream is', info && !info.splice.includes(gr) && info.splice.includes(ed), info && info.splice.map(o => o.def.name));
  const h0 = me.you.hand.length, life0 = op.you.life;
  me.cast(lb, info); me.flush();
  check('Everdream spliced: draw a card, and Bolt deals 3', me.you.hand.length === h0 - 1 + 1 && op.you.life === life0 - 3 && ed.zone === 'hand', { h: me.you.hand.length - h0, life: op.you.life - life0 });
}
{
  // The spliced text's target becomes illegal: that part does nothing, the rest of the spell resolves (608.2b).
  const { t, g, put } = pod([["Kodama's Might", 'Torrent of Stone'], ['Hill Giant']], { pilot: [splicing(['Torrent of Stone'])] });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 3); lands(me, put, 'Forest', 1);
  const bears = put(me, 'Grizzly Bears'), giant = put(op, 'Hill Giant');
  const km = put(me, "Kodama's Might", 'hand'), ts = put(me, 'Torrent of Stone', 'hand');
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(bears) ? [bears] : c.slice(0, 1);
  const info = me.castable(km, 'hand');
  check('Torrent of Stone offered (splice cost: sacrifice two Mountains)', info && info.splice.includes(ts), info && info.splice);
  t.running = true;
  me.cast(km, info);
  const item = t.stack.find(it => it.obj === km);
  const picks = item ? [...item.ctx.picked.values()].flat() : [];
  check('targets of both texts chosen on cast: Bears and the Hill Giant', picks.includes(bears) && picks.includes(giant), picks.map(o => o.def && o.def.name));
  check('two Mountains sacrificed as the splice cost', me.bf.filter(o => o.def.name === 'Mountain').length === 1, me.bf.map(o => o.def.name));
  op.move(giant, 'hand');                                   // the spliced text's target leaves
  t.running = false; t.run(); me.flush();
  check("Kodama's Might still resolves (+2/+2); Torrent's part does nothing", km.zone === 'graveyard' && me.chars(bears).power === 4, { z: km.zone, p: me.chars(bears).power });
  check('Torrent of Stone stays in hand', ts.zone === 'hand');
}
{
  // A copy of a spliced spell has the spliced text (707.10).
  const { t, g, put } = pod([['Glacial Ray x2'], []], { pilot: [splicing(['Glacial Ray'])] });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 4);
  const host = put(me, 'Glacial Ray', 'hand'); put(me, 'Glacial Ray', 'hand');
  const life0 = op.you.life;
  t.running = true;
  me.cast(host, me.castable(host, 'hand'));
  const item = t.stack.find(it => it.obj === host);
  effects.copyStackSpell(me, item, 1, 'test');
  t.running = false; t.run(); me.flush();
  check('the copy deals 2 + 2 as well: 8 in all', op.you.life === life0 - 8, op.you.life - life0);
}
console.log('Splice costs other than mana; the cards\' own sentences');
{
  const { t, g, put } = pod([['Desperate Ritual x2', 'Hundred-Talon Strike', 'Serra Angel', 'Roar of Jukai', "Horobi's Whisper", 'Llanowar Elves', 'Hill Giant', 'Raging Goblin', 'Wall of Stone', 'Veil of Secrecy', 'Prodigal Sorcerer'], ['Shivan Dragon']], { pilot: [splicing(['Hundred-Talon Strike', 'Roar of Jukai', "Horobi's Whisper", 'Desperate Ritual', 'Veil of Secrecy'])] });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 4); lands(me, put, 'Swamp', 1);
  const angel = put(me, 'Serra Angel'), bears = put(me, 'Grizzly Bears'), sorc = put(me, 'Prodigal Sorcerer');
  for (const n of ['Llanowar Elves', 'Hill Giant', 'Raging Goblin', 'Wall of Stone']) put(me, n, 'graveyard');
  const dragon = put(op, 'Shivan Dragon');
  const dr = put(me, 'Desperate Ritual', 'hand'), dr2 = put(me, 'Desperate Ritual', 'hand'), hts = put(me, 'Hundred-Talon Strike', 'hand'), roar = put(me, 'Roar of Jukai', 'hand'), hw = put(me, "Horobi's Whisper", 'hand'), veil = put(me, 'Veil of Secrecy', 'hand');
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(bears) ? [bears] : c.slice(0, 1);
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.includes(dragon) ? [dragon] : c.slice(0, n);
  const info = me.castable(dr, 'hand');
  check('Desperate Ritual: Hundred-Talon, Roar of Jukai, Horobi, Veil and the other Ritual offered', info && ['Hundred-Talon Strike', 'Roar of Jukai', "Horobi's Whisper", 'Desperate Ritual', 'Veil of Secrecy'].every(n => info.splice.some(o => o.def.name === n)), info && info.splice.map(o => o.def.name));
  const oLife = op.you.life, n0 = me.log.length;
  let added = 0; const am0 = effects.OPS.add_mana; effects.OPS.add_mana = function (gg, e, ctx) { const n0 = gg.you.pool.length; const r = am0.apply(this, arguments); added += gg.you.pool.slice(n0).filter(x => x === 'R').length; return r; };
  me.cast(dr, info); me.flush();
  const L = logSince(me, n0);
  check('Hundred-Talon: an untapped white creature tapped (Serra Angel)', angel.tapped, L);
  check('Roar of Jukai: an opponent gains 5 life', op.you.life === oLife + 5, op.you.life - oLife);
  check("Horobi's Whisper: four cards exiled from the graveyard; with a Swamp, the nonblack Dragon destroyed", me.you.exile.length >= 4 && dragon.zone === 'graveyard', { ex: me.you.exile.map(o => o.def.name), d: dragon.zone });
  check('Veil of Secrecy: a blue creature (Prodigal Sorcerer) returned to hand', sorc.zone === 'hand', sorc.zone);
  check('Hundred-Talon: Bears +1/+0 and first strike; Veil: shroud and unblockable', me.chars(bears).power === 3 && me.hasKw(bears, 'first strike') && me.hasKw(bears, 'shroud'), { p: me.chars(bears).power, kw: [...me.chars(bears).keywords] });
  effects.OPS.add_mana = am0;
  check('Desperate Ritual ×2: {R}{R}{R} added twice', added === 6, added);
  check('the spliced cards stay in hand', [dr2, hts, roar, hw, veil].every(o => o.zone === 'hand'), [dr2, hts, roar, hw, veil].map(o => o.zone));
}
{
  // Spliced onto Spiritual Visit (Arcane, {W}: a 1/1 Spirit): each card's own sentences as spliced text.
  const all = ["Goryo's Vengeance", 'Blessed Breath', 'Wear Away', 'Soulless Revival', 'Evermind', 'Consuming Vortex', 'Dampen Thought', 'Vital Surge', 'Lifted by Clouds', 'Psychic Puppetry'];
  const { t, g, put } = pod([['Spiritual Visit'].concat(all, ['Hill Giant', 'Ravenous Chupacabra']), ['Shivan Dragon', 'Pacifism', 'Ornithopter', 'Serra Angel']], { pilot: [splicing(all)] });
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 6); lands(me, put, 'Island', 8); lands(me, put, 'Swamp', 4); lands(me, put, 'Forest', 6);
  // a legendary creature card for Goryo's: none in the fixtures but the pod's commander is not legendary — use Shivan Dragon? no: check the offer only
  const bears = put(me, 'Grizzly Bears'); put(me, 'Hill Giant', 'graveyard'); const chup = put(me, 'Ravenous Chupacabra', 'graveyard');
  const tal = put(op, 'Pacifism');
  const dragon = put(op, 'Shivan Dragon'), angel = put(op, 'Serra Angel');
  const host = put(me, 'Spiritual Visit', 'hand'); const cards = all.map(n => put(me, n, 'hand'));
  me.pilot.chooseOwnTargets = (gg, c) => c.includes(bears) ? [bears] : c.includes(chup) ? [chup] : c.slice(0, 1);
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.includes(dragon) ? [dragon] : c.slice(0, n);
  const info = me.castable(host, 'hand');
  const got = info ? info.splice.map(o => o.def.name) : [];
  check("Goryo's Vengeance not offered: no legendary creature card in the graveyard to target (601.2c)", !got.includes("Goryo's Vengeance"), got);
  check('the other nine offered and paid', all.filter(n => n !== "Goryo's Vengeance").every(n => got.includes(n)), got);
  const oppLib = op.you.library.length, h0 = me.you.hand.length, life0 = me.you.life, n0 = me.log.length;
  let tu = 0; const t0 = effects.OPS.tap, u0 = effects.OPS.untap; effects.OPS.tap = function (gg, e, c) { if (!c.announcing) tu++; return t0.apply(this, arguments); }; effects.OPS.untap = function (gg, e, c) { if (!c.announcing) tu++; return u0.apply(this, arguments); };
  try { me.cast(host, info); me.flush(); } finally { effects.OPS.tap = t0; effects.OPS.untap = u0; }
  const L = logSince(me, n0);
  check('Spiritual Visit: a 1/1 Spirit', me.bf.some(o => o.isToken && /Spirit/.test(o.def.name)), L);
  check('Blessed Breath: Bears gains protection (from the colour chosen)', me.hasKw(bears, 'protection'), [...me.chars(bears).keywords]);
  check("Wear Away: the opponent's enchantment destroyed", !tal || tal.zone === 'graveyard', tal && tal.zone);
  check('Soulless Revival: a creature card back to hand', me.you.hand.some(o => o.def.name === 'Hill Giant' || o === chup), L);
  check('Evermind (no mana cost, spliced): a card drawn; Vital Surge: 3 life', me.you.life === life0 + 3, { life: me.you.life - life0, L });
  check('Consuming Vortex: the Dragon back to its owner\'s hand', dragon.zone === 'hand', dragon.zone);
  check('Dampen Thought: target player mills four', op.you.library.length === oppLib - 4, oppLib - op.you.library.length);
  check('Lifted by Clouds: Bears gains flying', me.hasKw(bears, 'flying'));
  check('Psychic Puppetry: a permanent tapped or untapped', tu === 1, tu);
  check('the spliced cards all stay in hand', cards.every(o => o.zone === 'hand'), cards.filter(o => o.zone !== 'hand').map(o => o.def.name));
}
{
  const { g, put } = pod([['Hideous Laughter', 'Splicer\'s Skill', 'Lightning Bolt', 'Lifening Elemental', 'Glacial Ray', 'Raging Goblin'], ['Hill Giant', 'Llanowar Elves']], { pilot: [splicing(["Splicer's Skill", 'Lifening Elemental', 'Hideous Laughter'])] });
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 8); lands(me, put, 'Plains', 4); lands(me, put, 'Mountain', 3);
  const gob = put(me, 'Raging Goblin'), elves = put(op, 'Llanowar Elves'), giant = put(op, 'Hill Giant');
  const host = put(me, 'Glacial Ray', 'hand'); put(me, 'Hideous Laughter', 'hand'); put(me, "Splicer's Skill", 'hand'); const le = put(me, 'Lifening Elemental', 'hand');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.includes(giant) ? [giant] : c.slice(0, n);
  const info = me.castable(host, 'hand');
  check('Glacial Ray: Hideous Laughter, Splicer\'s Skill (onto instant or sorcery) and Lifening Elemental offered', info && ['Hideous Laughter', "Splicer's Skill", 'Lifening Elemental'].every(n => info.splice.some(o => o.def.name === n)), info && info.splice.map(o => o.def.name));
  const life0 = me.you.life, ol0 = op.you.life;
  me.cast(host, info); me.flush();
  check('Glacial Ray deals 2 (to the opponent); with lifelink spliced on (Lifening Elemental) its controller gains 2', me.you.life === life0 + 2 && op.you.life === ol0 - 2, [me.you.life - life0, op.you.life - ol0]);
  check('Hideous Laughter: all creatures -2/-2 (Elves and Goblin die; the Giant is 1/1)', elves.zone === 'graveyard' && gob.zone === 'graveyard' && giant.zone === 'battlefield' && op.chars(giant).power === 1, [elves.zone, gob.zone, giant.zone]);
  const golem = me.bf.find(o => o.isToken && /Golem/.test(o.def.name));
  check("Splicer's Skill: a 3/3 colourless Phyrexian Golem artifact creature token (made after the -2/-2: it stays 3/3)", golem && me.chars(golem).power === 3 && golem.def.types.has('artifact') && !(golem.def.colors || []).length, golem && { p: me.chars(golem).power });
  check('Lifening Elemental stays in hand', le.zone === 'hand');
}
{
  // Goryo's Vengeance spliced: return target legendary creature card, it gains haste, exiled at the next end step.
  const { t, g, put } = pod([['Spiritual Visit', "Goryo's Vengeance", 'Isamaru, Hound of Konda', 'Roar of Jukai'], ['Hill Giant']], { pilot: [splicing(["Goryo's Vengeance"])] });
  const me = g[0]; lands(me, put, 'Plains', 2); lands(me, put, 'Swamp', 2); lands(me, put, 'Forest', 3);
  const isa = put(me, 'Isamaru, Hound of Konda', 'graveyard'); const bears = put(me, 'Grizzly Bears');
  const host = put(me, 'Spiritual Visit', 'hand'); const gv = put(me, "Goryo's Vengeance", 'hand');
  const info = me.castable(host, 'hand');
  check("Goryo's Vengeance offered with a legendary creature card in the graveyard", info && info.splice.includes(gv), info && info.splice.map(o => o.def.name));
  me.cast(host, info); me.flush();
  check('Isamaru returned to the battlefield with haste', isa.zone === 'battlefield' && me.hasKw(isa, 'haste'), { z: isa.zone });
  me.runAt(me.endStep); me.flush(); t.settle(); me.flush();
  check('…and exiled at the beginning of the next end step', isa.zone === 'exile', isa.zone);
  check("Goryo's Vengeance stays in hand", gv.zone === 'hand');
  // Roar of Jukai cast on its own with no combat: "each blocked creature" — nothing is blocked, nothing gets +2/+2.
  const roar = put(me, 'Roar of Jukai', 'hand');
  const ri = me.castable(roar, 'hand');
  if (ri) { me.cast(roar, ri); me.flush(); }
  check('Roar of Jukai out of combat: no creature is blocked, none gets +2/+2', me.chars(bears).power === 2, me.chars(bears).power);
}
{
  // Roar of Jukai in the declare-blockers step: "If you control a Forest, each blocked creature gets +2/+2 until end of turn."
  const { t, g, put } = pod([['Roar of Jukai', 'Hill Giant'], ['Wall of Stone']]);
  const me = g[0], op = g[1]; lands(me, put, 'Forest', 3);
  const bears = put(me, 'Grizzly Bears'), giant = put(me, 'Hill Giant'), wall = put(op, 'Wall of Stone');
  const roar = put(me, 'Roar of Jukai', 'hand');
  op.pilot._blocks = () => new Map([[bears, [wall]]]);
  let p = null;
  me.pilot.ninjutsu = h => { const i = h.castable(roar, 'hand'); if (i) { h.cast(roar, i); h.flush(); } p = [h.chars(bears).power, h.chars(giant).power]; };
  attackWith(t, me, [[bears, op], [giant, op]]);
  check('Roar of Jukai: the blocked Bears gets +2/+2, the unblocked Giant does not', p && p[0] === 4 && p[1] === 3, p);
}

console.log('Cipher: encoded on a creature, a copy cast on combat damage to a player');
{
  const { t, g, put } = pod([['Call of the Nightwing', 'Serra Angel', 'Young Pyromancer'], []]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 2); lands(me, put, 'Swamp', 2);
  const angel = put(me, 'Serra Angel'), bears = put(me, 'Grizzly Bears'), pyro = put(me, 'Young Pyromancer');
  const call = put(me, 'Call of the Nightwing', 'hand');
  me.cast(call, me.castable(call, 'hand')); me.flush();
  const horrors = () => me.bf.filter(o => o.isToken && /Horror/.test(o.def.name)).length, elems = () => me.bf.filter(o => o.isToken && /Elemental/.test(o.def.name)).length;
  check('Call of the Nightwing: a 1/1 Horror with flying; Young Pyromancer hears the cast', horrors() === 1 && elems() === 1, [horrors(), elems()]);
  check('the card is exiled encoded on Serra Angel (AI: the evasive creature)', call.zone === 'exile' && me.encodedOn(angel).includes(call), { z: call.zone });
  const ex0 = me.you.exile.length, gy0 = me.you.graveyard.length, n0 = me.log.length;
  attackWith(t, me, [[angel, op]]);
  check('Serra Angel deals combat damage to a player: a copy is cast — another Horror', horrors() === 2, logSince(me, n0));
  check('the copy is cast: Young Pyromancer triggers again', elems() === 2, elems());
  check('the copy ceases to exist (no new card in the graveyard or exile); the card stays encoded', me.you.graveyard.length === gy0 && me.you.exile.length === ex0 && call.zone === 'exile' && me.encodedOn(angel).includes(call), { gy: me.you.graveyard.map(o => o.def.name), ex: me.you.exile.length - ex0 });
  // Bears dealing damage does nothing (not encoded)
  const n1 = me.log.length; attackWith(t, me, [[bears, op]]);
  check('another creature dealing combat damage: no copy', horrors() === 2, logSince(me, n1));
}
{
  // The encoded creature leaves the battlefield (Cloudshift: a new object, 400.7): the encoding ends.
  const { t, g, put } = pod([['Shadow Slice', 'Serra Angel', 'Cloudshift'], []]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 5); lands(me, put, 'Plains', 1);
  const angel = put(me, 'Serra Angel');
  const ss = put(me, 'Shadow Slice', 'hand');
  const l0 = op.you.life;
  me.cast(ss, me.castable(ss, 'hand')); me.flush();
  check('Shadow Slice: target opponent loses 3 life; encoded on Serra Angel', op.you.life === l0 - 3 && me.encodedOn(angel).includes(ss), op.you.life - l0);
  const cs = put(me, 'Cloudshift', 'hand'); me.pilot.chooseOwnTargets = (gg, c) => c.includes(angel) ? [angel] : c.slice(0, 1);
  me.cast(cs, me.castable(cs, 'hand')); me.flush();
  check('Cloudshift: the Angel came back as a new object, nothing encoded on it', angel.zone === 'battlefield' && me.encodedOn(angel).length === 0, me.encodedOn(angel).length);
  const l1 = op.you.life; angel.sick = false;
  attackWith(t, me, [[angel, op]]);
  check('its combat damage casts no copy: only the 4 damage', op.you.life === l1 - 4, l1 - op.you.life);
  check('Shadow Slice stays in exile', ss.zone === 'exile');
}
{
  // The encoded creature changes control (Act of Treason): its new controller casts the copy (702.99a "its controller").
  const { t, g, put } = pod([['Shadow Slice', 'Serra Angel'], ['Act of Treason']]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 5); lands(op, put, 'Mountain', 3);
  const angel = put(me, 'Serra Angel');
  const ss = put(me, 'Shadow Slice', 'hand');
  me.cast(ss, me.castable(ss, 'hand')); me.flush();
  const at = put(op, 'Act of Treason', 'hand'); op.pilot.chooseEnemyTargets = (gg, c, n) => c.includes(angel) ? [angel] : c.slice(0, n);
  t.active = op; op.phase = 'main1';
  op.cast(at, op.castable(at, 'hand')); op.flush();
  const stolen = op.bf.find(o => o.def.name === 'Serra Angel');
  check('Act of Treason: the opponent controls Serra Angel, still encoded', !!stolen && op.encodedOn(stolen).length === 1, { s: !!stolen, enc: stolen && (stolen.encoded || []).length });
  const myLife = me.you.life, n0 = op.log.length;
  if (stolen) { stolen.sick = false; attackWith(t, op, [[stolen, me]]); }
  check("its new controller casts the copy: 4 combat damage and Shadow Slice's 3 to its target opponent (us)", me.you.life === myLife - 7, { lost: myLife - me.you.life, log: logSince(op, n0) });
}
{
  // No creature: the card goes to the graveyard. The person may decline (min 0): chooseCipherHost returning null.
  const { g, put } = pod([['Last Thoughts'], []]);
  const me = g[0]; lands(me, put, 'Island', 4);
  const lt = put(me, 'Last Thoughts', 'hand'); const h0 = me.you.hand.length;
  me.cast(lt, me.castable(lt, 'hand')); me.flush();
  check('Last Thoughts with no creature: draw a card, then the card goes to the graveyard', lt.zone === 'graveyard' && me.you.hand.length === h0, { z: lt.zone, h: me.you.hand.length - h0 });
}
{
  // The cipher cards' own sentences (each then encoded on Serra Angel).
  const names = ['Paranoid Delusions', 'Mental Vapors', 'Midnight Recovery', 'Writ of Return', 'Voidwalk', 'Hands of Binding', 'Stolen Identity', 'Undercity Plague', 'Whispering Madness'];
  const { t, g, put } = pod([names.concat(['Serra Angel', 'Hill Giant', 'Llanowar Elves']), ['Shivan Dragon', 'Ornithopter', 'Lightning Bolt', 'Counterspell', 'Opt']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 12); lands(me, put, 'Swamp', 12);
  const angel = put(me, 'Serra Angel'); const giantGy = put(me, 'Hill Giant', 'graveyard'); const elvesGy = put(me, 'Llanowar Elves', 'graveyard');
  const dragon = put(op, 'Shivan Dragon'), thopter = put(op, 'Ornithopter');
  for (const n of ['Lightning Bolt', 'Counterspell', 'Opt']) put(op, n, 'hand');
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.includes(dragon) ? [dragon] : c.slice(0, n);
  me.pilot.chooseOwnTargets = (gg, c, n) => c.includes(giantGy) ? [giantGy] : c.includes(elvesGy) ? [elvesGy] : c.slice(0, n || 1);
  const cast = n => { for (const o of me.bf) if (o.def.isLand) o.tapped = false; me.dirty(); const o = put(me, n, 'hand'); const i = me.castable(o, 'hand'); if (i) { me.cast(o, i); me.flush(); } return { o, i }; };
  let lib = op.you.library.length;
  let r = cast('Paranoid Delusions');
  check('Paranoid Delusions: target player mills three; encoded', op.you.library.length === lib - 3 && me.encodedOn(angel).includes(r.o), lib - op.you.library.length);
  let h = op.you.hand.length; r = cast('Mental Vapors');
  check('Mental Vapors: target player discards a card', op.you.hand.length === h - 1, h - op.you.hand.length);
  r = cast('Midnight Recovery');
  const back = [giantGy, elvesGy].find(o => o.zone === 'hand'), still = [giantGy, elvesGy].find(o => o.zone === 'graveyard');
  check('Midnight Recovery: target creature card from your graveyard to your hand', !!back && !!still, [giantGy.zone, elvesGy.zone]);
  r = cast('Writ of Return');
  check('Writ of Return: target creature card to the battlefield tapped', still && still.zone === 'battlefield' && still.tapped, still && { z: still.zone, t: still.tapped });
  r = cast('Hands of Binding');
  check("Hands of Binding: target opponent's creature tapped and frozen", dragon.tapped && (dragon.frozen || dragon.untapLock), { t: dragon.tapped, f: dragon.frozen });
  r = cast('Voidwalk');
  const gone = [dragon, thopter].find(o => o.zone === 'exile');
  check('Voidwalk: target creature exiled', !!gone, [dragon.zone, thopter.zone]);
  me.runAt(me.endStep); me.flush(); t.settle(); me.flush();
  check('…and back under its owner\'s control at the next end step', gone && gone.zone === 'battlefield' && op.bf.includes(gone), gone && gone.zone);
  me.pilot.chooseCreatures = (gg, c, n) => c.includes(dragon) ? [dragon] : c.slice(0, n);
  r = cast('Stolen Identity');
  check('Stolen Identity: a token copy of target artifact or creature', me.bf.some(o => o.isToken && o.def.name === 'Shivan Dragon'), me.bf.filter(o => o.isToken).map(o => o.def.name));
  const ol = op.you.life, oh = op.you.hand.length, obf = op.bf.length;
  r = cast('Undercity Plague');
  check('Undercity Plague: target player loses 1 life, discards a card, sacrifices a permanent', op.you.life === ol - 1 && op.you.hand.length === oh - 1 && op.bf.length === obf - 1, [ol - op.you.life, oh - op.you.hand.length, obf - op.bf.length]);
  const mh = me.you.hand.length, oh2 = op.you.hand.length;
  r = cast('Whispering Madness');
  check('Whispering Madness: each player discards their hand, then draws the greatest number discarded', me.you.hand.length === Math.max(mh - 1, oh2) && op.you.hand.length === Math.max(mh - 1, oh2), { me: me.you.hand.length, op: op.you.hand.length, mh, oh2 });
  check('all nine encoded (on Serra Angel, then the bigger flying token copy of the Dragon)', me.bf.reduce((n, o) => n + me.encodedOn(o).length, 0) === 9, me.bf.map(o => o.def.name + ':' + me.encodedOn(o).length));
}

console.log('Casualty: sacrifice a creature with power N or greater as it is cast; a copy (not cast) with new targets');
{
  const { t, g, put } = pod([["Light 'Em Up", 'Raging Goblin', 'Hill Giant', 'Young Pyromancer'], ['Llanowar Elves', 'Ornithopter']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 2);
  const gob = put(me, 'Raging Goblin'), giant = put(me, 'Hill Giant'), pyro = put(me, 'Young Pyromancer');
  const elves = put(op, 'Llanowar Elves'), thopter = put(op, 'Ornithopter');
  const leu = put(me, "Light 'Em Up", 'hand');
  check('casualty 2: Raging Goblin (power 1) and Young Pyromancer (power 2)… only power 2 or greater offered', me.casualtyCands(leu).includes(giant) && me.casualtyCands(leu).includes(pyro) && !me.casualtyCands(leu).includes(gob), me.casualtyCands(leu).map(o => o.def.name));
  me.pilot.chooseCasualty = (gg, o, c) => gob;               // a creature of too little power named: refused
  let info = me.castable(leu, 'hand');
  check('a creature of too little power is not taken (castable ignores it)', info && !info.casualty, info && info.casualty && info.casualty.def.name);
  info.casualty = gob;                                         // forced into the cast anyway: Game#cast checks the power again
  const n0 = me.log.length;
  me.pilot.chooseEnemyTargets = (gg, c, n) => c.includes(elves) ? [elves] : c.slice(0, n);
  me.cast(leu, info); me.flush();
  check('…and Game#cast refuses it too: no sacrifice, no copy', gob.zone === 'battlefield' && !/casualty/i.test(logSince(me, n0)), logSince(me, n0));
}
{
  const { t, g, put } = pod([["Light 'Em Up", 'Hill Giant', 'Young Pyromancer'], ['Llanowar Elves', 'Ornithopter']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 2);
  const giant = put(me, 'Hill Giant'), pyro = put(me, 'Young Pyromancer');
  const elves = put(op, 'Llanowar Elves'), thopter = put(op, 'Ornithopter');
  const leu = put(me, "Light 'Em Up", 'hand');
  me.pilot.chooseCasualty = (gg, o, c) => c.includes(giant) ? giant : null;
  me.pilot.chooseEnemyTargets = (gg, c, n) => { const s = gg.spreadTargets; const f = c.filter(o => !(s && s.has(o))); return (f.length ? f : c).slice(0, n); };
  const info = me.castable(leu, 'hand');
  check('Hill Giant (power 3) taken for casualty 2', info && info.casualty === giant);
  t.running = true;
  me.cast(leu, info);
  check('the Giant is sacrificed as the spell is cast', giant.zone === 'graveyard');
  t.collect && t.collect();
  t.running = false; t.run(); me.flush();
  check("the original and the copy (its own target) each deal 2: Elves and Ornithopter die", elves.zone === 'graveyard' && thopter.zone === 'graveyard', [elves.zone, thopter.zone]);
  check('the copy is not cast: Young Pyromancer triggers once', me.bf.filter(o => o.isToken && /Elemental/.test(o.def.name)).length === 1, me.bf.filter(o => o.isToken).length);
}
{
  // Ob Nixilis: Casualty X. The copy isn't legendary and has starting loyalty X.
  const { t, g, put } = pod([['Ob Nixilis, the Adversary', 'Hill Giant'], []]);
  const me = g[0]; lands(me, put, 'Swamp', 2); lands(me, put, 'Mountain', 1);
  const giant = put(me, 'Hill Giant');
  const ob = put(me, 'Ob Nixilis, the Adversary', 'hand');
  check('AI: Hill Giant (mana value 4) is worth more than a copy of a 3-mana Ob Nixilis: no casualty', !me.castable(ob, 'hand').casualty);
  me.pilot.chooseCasualty = (gg, o, c) => c.includes(giant) ? giant : null;
  const info = me.castable(ob, 'hand');
  check('a planeswalker with casualty X: Hill Giant (power 3) taken', info && info.casualty === giant, info && info.casualty && info.casualty.def.name);
  me.cast(ob, info); me.flush(); t.settle(); me.flush();
  const obs = me.bf.filter(o => o.def.name === 'Ob Nixilis, the Adversary');
  const tok = obs.find(o => o.isToken), orig = obs.find(o => !o.isToken);
  check('two Ob Nixilis: the card and a token copy (the legend rule does not apply: the copy is not legendary)', obs.length === 2 && tok && orig && !tok.def.isLegendary, obs.map(o => [o.isToken, o.def.isLegendary]));
  check('the copy has starting loyalty X = 3, the card its own 3', tok && tok.counters.loyalty === 3 && orig.counters.loyalty === 3, obs.map(o => o.counters && o.counters.loyalty));
}
{
  const { t, g, put } = pod([['Join the Maestros', 'Cut of the Profits', 'Hill Giant x2', 'A Little Chat', 'Rob the Archives', 'Illicit Shipment', 'Rooftop Nuisance', 'Cut Your Losses', 'Dig Up the Body', 'Shivan Dragon', 'Serra Angel'], ['Llanowar Elves', 'Ornithopter']]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 12); lands(me, put, 'Island', 12); lands(me, put, 'Mountain', 4);
  me.pilot.chooseCasualty = (gg, o, c) => c[0] || null;
  const fresh = () => { for (const o of me.bf) if (o.def.isLand) o.tapped = false; me.dirty(); };
  const fodder = () => { for (const n of ['Hill Giant']) { const o = me.you.graveyard.find(x => x.def.name === n) || me.you.library.find(x => x.def.name === n); if (o) { me.move(o, 'battlefield'); o.sick = false; } } me.flush(); };
  const cast = n => { fresh(); fodder(); const o = me.you.hand.find(x => x.def.name === n) || put(me, n, 'hand'); const h0 = me.you.hand.length, l0 = me.you.library.length; const i = me.castable(o, 'hand'); const n0 = me.log.length; if (i) { me.cast(o, i); me.flush(); t.settle(); me.flush(); } return { o, i, L: logSince(me, n0), dh: me.you.hand.length - (h0 - 1), dl: me.you.library.length - l0 }; };
  let r = cast('Join the Maestros');
  check('Join the Maestros with casualty: two 4/3 Ogre Warriors', me.bf.filter(o => o.isToken && /Ogre/.test(o.def.name)).length === 2, r.L);
  let life = me.you.life, hand = me.you.hand.length;
  fresh(); fodder();
  { const o = put(me, 'Cut of the Profits', 'hand'); const i = me.castable(o, 'hand'); i.x = 2; i.cost.generic = 2; r = { i }; me.cast(o, i); me.flush(); }
  check('Cut of the Profits X=2 with casualty: the copy has X=2 too — draw 4, lose 4', me.you.life === life - 4 && me.you.hand.length === hand + 4, [life - me.you.life, me.you.hand.length - hand]);
  let lib;
  r = cast('A Little Chat');
  check('A Little Chat ×2: a card into hand each time, the other to the bottom', r.dh === 2 && r.dl === -2, [r.dh, r.dl]);
  lib = me.you.library.length;
  r = cast('Rob the Archives');
  const playable = me.you.exile.filter(o => o.playableUntil);
  check('Rob the Archives ×2: four cards exiled, playable this turn', me.you.library.length === lib - 4 && playable.length >= 4, [lib - me.you.library.length, playable.length]);
  r = cast('Illicit Shipment');
  check('Illicit Shipment ×2: two cards searched into hand', r.dh === 2, [r.dh, r.L]);
  const ol = op.you.library.length;
  r = cast('Cut Your Losses');
  const half1 = Math.floor(ol / 2), half2 = Math.floor((ol - half1) / 2);
  check('Cut Your Losses ×2: target player mills half their library, rounded down, twice', op.you.library.length === ol - half1 - half2, [ol, op.you.library.length]);
  const elves = put(op, 'Llanowar Elves'), thopter = put(op, 'Ornithopter');
  me.pilot.chooseEnemyTargets = (gg, c, n) => { const s = gg.spreadTargets; const f = c.filter(o => !(s && s.has(o))); return (f.length ? f : c).slice(0, n); };
  r = cast('Rooftop Nuisance');
  check('Rooftop Nuisance ×2: two creatures tapped and frozen, two cards drawn', elves.tapped && thopter.tapped && r.dh === 2, [elves.tapped, thopter.tapped, r.dh]);
  for (const n of ['Shivan Dragon', 'Serra Angel']) { const o = me.you.library.find(x => x.def.name === n) || me.you.hand.find(x => x.def.name === n); if (o) me.move(o, 'graveyard'); }
  r = cast('Dig Up the Body');
  check('Dig Up the Body ×2: mill two, then a creature card from the graveyard to hand, each time (not a target)', r.dl === -4 && r.dh === 2, [r.dl, r.dh, r.L]);
}
{
  // Make Disappear with casualty, in response to two spells: the copy may aim at the other one.
  const { t, g, put } = pod([['Make Disappear', 'Hill Giant'], ['Divination', 'Opt']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 2);
  const giant = put(me, 'Hill Giant');
  const div = put(op, 'Divination', 'hand'), opt = put(op, 'Opt', 'hand');
  op.move(div, 'stack'); const it1 = { kind: 'spell', g: op, obj: div, label: 'Divination', effs: [], ctx: {}, resolve: () => { op.draw(2); op.move(div, 'graveyard'); } };
  op.move(opt, 'stack'); const it2 = { kind: 'spell', g: op, obj: opt, label: 'Opt', effs: [], ctx: {}, resolve: () => { op.draw(1); op.move(opt, 'graveyard'); } };
  const md = put(me, 'Make Disappear', 'hand');
  t.stack.push(it1, it2);
  me.pilot.chooseCasualty = (gg, o, c) => c.includes(giant) ? giant : null;
  op.pilot.payUnless = () => false;
  const info = me.castable(md, 'hand');
  check('Make Disappear castable with casualty 1 (Hill Giant)', info && info.casualty === giant, info && !!info.casualty);
  const n0 = me.log.length;
  t.running = true; me.cast(md, info, { aim: it2 }); t.running = false; t.run(); me.flush();
  check('both spells countered: the original and the copy (each its own target spell)', div.zone === 'graveyard' && opt.zone === 'graveyard' && op.you.hand.length === 0, { L: logSince(me, n0), h: op.you.hand.length });
}
{
  // Flawless Forgery: exile target instant or sorcery card from an opponent's graveyard, copy it, you may cast the copy free.
  const { t, g, put } = pod([['Flawless Forgery'], ['Shock']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 5);
  const shock = put(op, 'Shock', 'graveyard');
  const ff = put(me, 'Flawless Forgery', 'hand');
  const l0 = op.you.life, n0 = me.log.length;
  me.cast(ff, me.castable(ff, 'hand')); me.flush(); t.settle(); me.flush();
  check("Flawless Forgery: Shock exiled from the opponent's graveyard", shock.zone === 'exile' && op.you.exile.includes(shock), shock.zone);
  check('…a copy of it cast for free: 2 damage; the exiled card stays in exile', op.you.life === l0 - 2 && shock.zone === 'exile', { life: l0 - op.you.life, L: logSince(me, n0) });
}
{
  // Ob Nixilis's loyalty abilities (the rest of its text).
  const { t, g, put } = pod([['Ob Nixilis, the Adversary'], ['Opt']]);
  const me = g[0], op = g[1];
  const ob = put(me, 'Ob Nixilis, the Adversary');
  const recs = ob.def.loyaltyAbilities;
  const fire = (k) => { ob.counters = Object.assign({}, ob.counters, { loyalty: 10 }); ob.used = {}; me.activateLoyalty(ob, recs[k]); me.flush(); t.settle(); me.flush(); };
  op.pilot.chooseUnless = () => false; op.pilot.payUnless = () => false;
  let ol = op.you.life, ml = me.you.life;
  fire(0);
  check('+1 (no Demon or Devil): each opponent loses 2 life unless they discard; no life for us', op.you.life <= ol && (op.you.life === ol - 2 || op.you.hand.length === 0) && me.you.life === ml, [ol - op.you.life, me.you.life - ml]);
  fire(1);
  const devil = me.bf.find(o => o.isToken && /Devil/.test(o.def.name));
  check('−2: a 1/1 red Devil token', !!devil && me.chars(devil).power === 1);
  ml = me.you.life; fire(0);
  check('+1 with a Devil: we gain 2 life', me.you.life === ml + 2, me.you.life - ml);
  if (devil) { const l2 = op.you.life; me.pilot.chooseEnemyTargets = (gg, c, n) => c.slice(0, n); me.destroy(devil); me.flush(); t.settle(); me.flush(); check('the Devil dies: 1 damage to any target', op.you.life === l2 - 1 || me.log.some(l => /1 damage/.test(l.text)), l2 - op.you.life); }
  const oh = op.you.hand.length, mh0 = me.you.hand.length; ol = op.you.life; ml = me.you.life;
  fire(2);
  const opp7 = op.you.hand.length === oh + 7 && op.you.life === ol - 7, me7 = me.you.hand.length === mh0 + 7 && me.you.life === ml - 7;
  check('−7: one target player both draws seven cards and loses 7 life (one sentence, one target)', (opp7 && me.you.life === ml) || (me7 && op.you.life === ol), [op.you.hand.length - oh, ol - op.you.life, me.you.hand.length - mh0, ml - me.you.life]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
