#!/usr/bin/env node
'use strict';
// engine2/sim: repeated filter wordings the deck check could not read ("those creatures", ...), made to read (no DB; wired into npm test).
// The same pattern as sim-playtest-cards-test.js: real rows and CardIRs from scripts/fixtures/playtest-cards-c.json, each
// card's real ability through the kernel at a small table, asserting what the card says.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-c.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.cards.find(x => x.name === name); if (!c) throw new Error('not in playtest-cards-c.json: ' + name); return c; };
/** A deck of the named cards (one each, "Name x2" for two, plus filler basics) for one seat. */
const deckOf = (names, commander) => ({ name: 'T', commander: commander || 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });

/** A table of `n` seats, each with its own named cards; nothing shuffled or drawn, turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
/** Fire `obj`'s k-th triggered ability now, with `evt`, and let everything resolve. */
function fire(g, obj, k, evt) {
  const rec = obj.def.triggers[k || 0];
  const q = { src: obj, rec, evt: Object.assign({ obj, controller: 'you' }, evt || {}) };
  const ctx = g._triggerCtx(q);
  if (ctx) g._resolveTrigger(q, ctx);
  g.flush();
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const castFrom = (g, put, name) => { const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return { o, info }; };

const frozen = o => !!o.frozen;
console.log('Frost Breath — "Tap up to two target creatures. Those creatures don\'t untap during their controller\'s next untap step."');
{
  const { g, put } = pod([['Frost Breath', 'Island x3'], ['Hill Giant x3']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 3);
  const hg = [put(op, 'Hill Giant'), put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  castFrom(me, put, "Frost Breath");
  const tapped = hg.filter(o => o.tapped), froze = hg.filter(frozen);
  check('two of the three Giants are tapped, and exactly those two are frozen', tapped.length === 2 && froze.length === 2 && tapped.every(frozen), { tapped: tapped.length, froze: froze.length });
  check('…nothing skipped', !skipsOf(me, 'Frost Breath').length, skipsOf(me, 'Frost Breath'));
}
console.log('Icy Blast — the freeze is only with ferocious');
for (const ferocious of [false, true]) {
  const { g, put } = pod([['Icy Blast', 'Island x4', 'Craw Wurm', 'Llanowar Elves'], ['Hill Giant x3']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 4);
  put(me, ferocious ? 'Craw Wurm' : 'Llanowar Elves');
  const hg = [put(op, 'Hill Giant'), put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  castFrom(me, put, 'Icy Blast'); console.log(me.log.map(l=>l.text).slice(-8).join('\n'));
  const tapped = hg.filter(o => o.tapped), froze = hg.filter(frozen);
  check(`Icy Blast ${ferocious ? 'with' : 'without'} a power-4 creature: ${tapped.length} tapped, ${froze.length} frozen`, tapped.length >= 1 && froze.length === (ferocious ? tapped.length : 0) && froze.every(o => o.tapped), { tapped: tapped.length, froze: froze.length });
}
const cantBlock = o => o.home.chars(o).keywords.has('cant_block');
const dmg = o => o.damage || (o.marked) || 0;
console.log('Wrap in Flames — "1 damage to each of up to three target creatures. Those creatures can\'t block this turn."');
{
  const { g, put } = pod([['Wrap in Flames', 'Mountain x4'], ['Hill Giant x4']], { pilot: { chooseEnemyTargets: (g, c, n, why, legal) => (legal ? legal() : c).slice(0, n) } });   // the AI would not spend a card on 1 damage that kills nothing
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 4);
  const hg = [1, 2, 3, 4].map(() => put(op, 'Hill Giant'));
  castFrom(me, put, 'Wrap in Flames');
  const hurt = hg.filter(o => dmg(o) > 0), noblock = hg.filter(cantBlock);
  check('three Giants take 1 damage and exactly those three cannot block; the fourth is untouched', hurt.length === 3 && noblock.length === 3 && hurt.every(cantBlock), { hurt: hurt.length, noblock: noblock.length });
  check('…nothing skipped', !skipsOf(me, 'Wrap in Flames').length, skipsOf(me, 'Wrap in Flames'));
}
console.log('Taunt from the Rampart — "Goad all creatures your opponents control. Until your next turn, those creatures can\'t block."');
{
  const { g, put } = pod([['Taunt from the Rampart', 'Plains x3', 'Mountain x2'], ['Hill Giant x3']]);
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 3); lands(me, put, 'Mountain', 2);
  const hg = [put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  castFrom(me, put, 'Taunt from the Rampart');
  check('both Giants cannot block', hg.every(cantBlock), hg.map(cantBlock));
  const late = put(op, 'Hill Giant');
  check('a Giant that arrives afterwards is not "those creatures" and can block', !cantBlock(late));
}
console.log('Virtue of Loyalty — "put a +1/+1 counter on each creature you control. Untap those creatures."');
{
  const { g, put } = pod([['Virtue of Loyalty', 'Hill Giant x2', 'Plains x5'], ['Hill Giant']]);
  const me = g[0], op = g[1];
  const mine = [put(me, 'Hill Giant'), put(me, 'Hill Giant')], theirs = put(op, 'Hill Giant');
  const v = put(me, 'Virtue of Loyalty');
  for (const o of mine.concat(theirs)) o.tapped = true;
  fire(me, v, 0, {});
  check('my two Giants each got a counter and untapped; the opponent\'s did neither', mine.every(o => !o.tapped && (o.counters['+1/+1'] || 0) === 1) && theirs.tapped && !(theirs.counters && theirs.counters['+1/+1']), { mine: mine.map(o => [o.tapped, o.counters]), theirs: [theirs.tapped, theirs.counters] });
}
console.log('Rally the Ancestors — "Return each creature card with mana value X or less … Exile those creatures at the beginning of your next upkeep."');
{
  const { t, g, put } = pod([['Rally the Ancestors', 'Hill Giant x2', 'Craw Wurm', 'Llanowar Elves', 'Plains x6'], []]);
  const me = g[0]; lands(me, put, 'Plains', 6);
  const hg = put(me, 'Hill Giant', 'graveyard'), cw = put(me, 'Craw Wurm', 'graveyard'), elf = put(me, 'Llanowar Elves', 'graveyard');
  castFrom(me, put, 'Rally the Ancestors');
  const back = [hg, cw, elf].filter(o => o.zone === 'battlefield');
  check('Rally returned the creatures within X, and only those', back.length >= 1 && back.length < 3 && !(cw.zone === 'battlefield' && hg.zone !== 'battlefield'), back.map(o => o.def.name));
  const bystander = put(me, 'Hill Giant', 'battlefield');        // already there before the upkeep: not "those creatures"
  me.runAt(me.atUpkeep || []); me.flush();                       // "your next upkeep": the caster's own upkeep queue
  check('at the next upkeep the returned creatures are exiled, the bystander stays', back.every(o => o.zone === 'exile') && bystander.zone === 'battlefield', { back: back.map(o => o.zone), by: bystander.zone });
}

const aimFirst = { chooseEnemyTargets: (g, c, n, why, legal) => (legal ? legal() : c).slice(0, n) };   // the AI would not spend a card on damage that kills nothing
/** Blood Cultist's ping at the first of the other side's creatures. */
const ping = (me, cult) => { const rec = cult.def.activated[0], info = me.activatable(cult, rec); if (info) { me.activate(cult, rec, info); me.flush(); } return !!info; };
console.log('Fatal Blow — "Destroy target creature that was dealt damage this turn."');
{
  const { g, put } = pod([['Fatal Blow', 'Blood Cultist', 'Swamp x2'], ['Hill Giant x2']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 2);
  const [a, b] = [put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  castFrom(me, put, 'Fatal Blow');
  check('nothing was dealt damage yet: no legal target, both Giants live', a.zone === 'battlefield' && b.zone === 'battlefield');
}
{
  const { g, put } = pod([['Fatal Blow', 'Blood Cultist', 'Swamp x2'], ['Hill Giant x2']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 2);
  const cult = put(me, 'Blood Cultist');
  const [a, b] = [put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  ping(me, cult);
  const hurt = [a, b].filter(o => o.damage > 0), clean = [a, b].filter(o => !o.damage);
  castFrom(me, put, 'Fatal Blow');
  check('one Giant was pinged; Fatal Blow destroys that one and not the other', hurt.length === 1 && hurt[0].zone === 'graveyard' && clean[0].zone === 'battlefield', { hurt: hurt.map(o => o.zone), clean: clean.map(o => o.zone) });
  check('…nothing skipped', !skipsOf(me, 'Fatal Blow').length, skipsOf(me, 'Fatal Blow'));
}
console.log('Inflame — "2 damage to each creature dealt damage this turn."');
{
  const { g, put } = pod([['Inflame', 'Blood Cultist', 'Mountain x3'], ['Hill Giant x2']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 3);
  const cult = put(me, 'Blood Cultist');
  const [a, b] = [put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  ping(me, cult);
  const hurt = [a, b].find(o => o.damage > 0), clean = [a, b].find(o => o !== hurt);
  castFrom(me, put, 'Inflame');
  check('the pinged Giant takes 2 more (3 in all: dies); the untouched one is untouched', !!hurt && hurt.zone === 'graveyard' && clean.zone === 'battlefield' && !clean.damage, { hurt: hurt && hurt.zone, clean: [clean.zone, clean.damage] });
}
console.log('Avenging Arrow — "Destroy target creature that dealt damage this turn."');
{
  const { g, put } = pod([['Avenging Arrow x2', 'Plains x6', 'Hill Giant'], ['Blood Cultist', 'Hill Giant']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Plains', 6);
  const mine = put(me, 'Hill Giant'), cult = put(op, 'Blood Cultist'), idle = put(op, 'Hill Giant');
  castFrom(me, put, 'Avenging Arrow');
  check('nothing dealt damage yet: Arrow has no target', cult.zone === 'battlefield' && idle.zone === 'battlefield');
  ping(op, cult);
  check('Blood Cultist pinged my Giant (it dealt damage)', mine.damage === 1, mine.damage);
  castFrom(me, put, 'Avenging Arrow');
  check('Arrow destroys the Cultist (it dealt damage) and not the idle Giant', cult.zone === 'graveyard' && idle.zone === 'battlefield', { cult: cult.zone, idle: idle.zone });
  check('…nothing skipped', !skipsOf(me, 'Avenging Arrow').length, skipsOf(me, 'Avenging Arrow'));
}
console.log('Blood Cultist — "Whenever a creature dealt damage by this creature this turn dies, put a +1/+1 counter on this creature."');
{
  const { g, put } = pod([['Blood Cultist', 'Flame Slash', 'Mountain x2'], ['Hill Giant x2', 'Llanowar Elves']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 2);
  const cult = put(me, 'Blood Cultist');
  const [hg, hg2] = [put(op, 'Hill Giant'), put(op, 'Hill Giant')];
  const plus = () => (cult.counters && cult.counters['+1/+1']) || 0;
  check('Cultist pings the Giant (3/3): it lives, no counter', ping(me, cult) && hg.damage === 1 && hg.zone === 'battlefield' && plus() === 0, { d: hg.damage, plus: plus() });
  castFrom(me, put, 'Flame Slash');
  check('Flame Slash finishes the Giant the Cultist had damaged: the Cultist gets a counter', hg.zone === 'graveyard' && plus() === 1, { hg: hg.zone, plus: plus() });
  check('…the other Giant is untouched', hg2.zone === 'battlefield');
}
{
  // killed by something else, never damaged by the Cultist: no counter
  const { g, put } = pod([['Blood Cultist', 'Flame Slash', 'Mountain x2'], ['Hill Giant']], { pilot: aimFirst });
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 2);
  const cult = put(me, 'Blood Cultist'), hg = put(op, 'Hill Giant');
  castFrom(me, put, 'Flame Slash');
  check('a Giant Flame Slash killed alone (the Cultist never hit it) gives no counter', hg.zone === 'graveyard' && !(cult.counters && cult.counters['+1/+1']), { hg: hg.zone, c: cult.counters });
}

console.log('Sengir Vampire — combat damage counts as "dealt damage by this creature"');
{
  const { t, g, put } = pod([['Sengir Vampire'], ['Hill Giant x2']]);
  const me = g[0], op = g[1];
  const sv = put(me, 'Sengir Vampire'), blocker = put(op, 'Hill Giant'), bystander = put(op, 'Hill Giant');
  t.duel(me, sv, { dg: op, blockers: [blocker] }, true); me.flush(); op.flush(); t.settle();
  check('the blocked Giant took 4 and died: the Vampire gets one counter', blocker.zone === 'graveyard' && ((sv.counters && sv.counters['+1/+1']) || 0) === 1, { b: blocker.zone, c: sv.counters });
  op.destroy(bystander); op.flush(); t.settle();
  check('a Giant it never touched dying afterwards is not counted', ((sv.counters && sv.counters['+1/+1']) || 0) === 1, sv.counters);
}

function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0;
  for (let c = 0; c <= ag.extraCombats && c < 6; c++) ag.combatPhase(c);
  ag.flush();
}
console.log('Master of Diversion — "tap target creature defending player controls": the player it attacks, not the others');
{
  const { t, g, put } = pod([['Master of Diversion'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0], md = put(me, 'Master of Diversion'), a = put(g[1], 'Hill Giant'), b = put(g[2], 'Hill Giant');
  attackWith(t, me, [[md, g[2]]]);
  check('attacking the third player taps their Giant and leaves the second player\'s alone', b.tapped && !a.tapped, { b: b.tapped, a: a.tapped });
  check('…nothing skipped', !skipsOf(me, 'Master of Diversion').length, skipsOf(me, 'Master of Diversion'));
}
console.log('Captain America\'s Shield — "Whenever equipped creature attacks, tap target creature defending player controls"');
{
  const { t, g, put } = pod([["Captain America's Shield", 'Hill Giant'], ['Hill Giant'], ['Hill Giant']]);
  const me = g[0], sh = put(me, "Captain America's Shield"), hg = put(me, 'Hill Giant'), a = put(g[1], 'Hill Giant'), b = put(g[2], 'Hill Giant');
  sh.attachedTo = hg;
  attackWith(t, me, [[hg, g[1]]]);
  check('the equipped Giant attacks the second player: that player\'s Giant is tapped, the third player\'s is not', a.tapped && !b.tapped, { a: a.tapped, b: b.tapped });
}
console.log('Agents of S.H.I.E.L.D. — "Whenever a creature you control attacks alone, that creature gets +1/+1"');
for (const two of [false, true]) {
  const { t, g, put } = pod([['Agents of S.H.I.E.L.D.', 'Hill Giant', 'Llanowar Elves'], ['Hill Giant']]);
  const me = g[0]; put(me, 'Agents of S.H.I.E.L.D.');
  const hg = put(me, 'Hill Giant'), el = put(me, 'Llanowar Elves');
  attackWith(t, me, two ? [[hg, g[1]], [el, g[1]]] : [[hg, g[1]]]);
  const c = hg.home.chars(hg);
  check(`${two ? 'two attackers: no bonus' : 'a lone attacker: +1/+1'}`, two ? c.power === 3 : c.power === 4, c.power);
}
console.log('Brought Back / Faith\'s Reward / Grim Return — "put there from the battlefield this turn"');
{
  const { t, g, put } = pod([["Faith's Reward", 'Hill Giant x2', 'Plains x4'], []]);
  const me = g[0]; lands(me, put, 'Plains', 4);
  const died = put(me, 'Hill Giant'); const earlier = put(me, 'Hill Giant', 'graveyard');   // one dies this turn, one was already there (from hand/library)
  me.destroy(died); me.flush();
  castFrom(me, put, "Faith's Reward");
  check('only the Giant that died this turn comes back; the one that was never on the battlefield stays', died.zone === 'battlefield' && earlier.zone === 'graveyard', { died: died.zone, earlier: earlier.zone });
  check('…nothing skipped', !skipsOf(me, "Faith's Reward").length, skipsOf(me, "Faith's Reward"));
}
{
  const { t, g, put } = pod([['Grim Return', 'Hill Giant x2', 'Swamp x3'], []]);
  const me = g[0]; lands(me, put, 'Swamp', 3);
  const earlier = put(me, 'Hill Giant', 'graveyard'), died = put(me, 'Hill Giant');
  me.destroy(died); me.flush();
  castFrom(me, put, 'Grim Return');
  check('Grim Return takes the creature that died this turn, not the one already in the graveyard', died.zone === 'battlefield' && earlier.zone === 'graveyard', { died: died.zone, earlier: earlier.zone });
}

console.log('Bolster — "a creature with the least toughness among creatures you control"');
{
  const { g, put } = pod([["Dromoka's Gift", 'Hill Giant', 'Craw Wurm', 'Llanowar Elves', 'Forest x5'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Forest', 5);
  const [hg, cw, el] = [put(me, 'Hill Giant'), put(me, 'Craw Wurm'), put(me, 'Llanowar Elves')], theirs = put(g[1], 'Hill Giant');
  castFrom(me, put, "Dromoka's Gift");
  const c = o => (o.counters && o.counters['+1/+1']) || 0;
  check('Bolster 4: the 1/1 Elves (least toughness) get all four counters; nothing else, and not the opponent\'s Giant', c(el) === 4 && !c(hg) && !c(cw) && !c(theirs), [c(el), c(hg), c(cw), c(theirs)]);
  check('…nothing skipped', !skipsOf(me, "Dromoka's Gift").length, skipsOf(me, "Dromoka's Gift"));
}
{
  // toughness is as it is when the spell resolves; with a tie, one of the tied creatures gets them (not a creature that is bigger)
  const { g, put } = pod([['Sandsteppe Mastodon', 'Hill Giant x2', 'Craw Wurm', 'Forest x7'], []]);
  const me = g[0]; lands(me, put, 'Forest', 7);
  const [h1, h2, cw] = [put(me, 'Hill Giant'), put(me, 'Hill Giant'), put(me, 'Craw Wurm')];
  castFrom(me, put, 'Sandsteppe Mastodon');
  const ms = me.bf.find(o => o.def.name === 'Sandsteppe Mastodon');   // 3/5 itself: the least-toughness creatures are the two 3/3s
  const c = o => (o.counters && o.counters['+1/+1']) || 0;
  check('Bolster 5 when the Mastodon enters: one of the two 3/3 Giants (tied for least toughness 3) gets all five', c(h1) + c(h2) === 5 && (c(h1) === 5 || c(h2) === 5) && !c(cw) && !c(ms), [c(h1), c(h2), c(cw), c(ms)]);
}
console.log('Kicked spell — "Whenever you cast a kicked spell, you gain 2 life"');
for (const kicked of [false, true]) {
  const { g, put } = pod([["Lullmage's Familiar", 'Burst Lightning', 'Mountain x6'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Mountain', kicked ? 6 : 1);
  put(me, "Lullmage's Familiar");
  const life0 = me.you.life, bl = put(me, 'Burst Lightning', 'hand'), info = me.castable(bl, 'hand');
  if (info) { me.cast(bl, info); me.flush(); }
  check(`Burst Lightning cast ${kicked ? 'kicked' : 'unkicked'}: ${kicked ? '+2 life' : 'no life gained'}`, !!info && (kicked ? bl.kicked > 0 : !bl.kicked) && me.you.life - life0 === (kicked ? 2 : 0) && !skipsOf(me, "Lullmage's Familiar").length, { info: !!info, kicked: bl.kicked, life: me.you.life - life0, sk: skipsOf(me, "Lullmage's Familiar") });
}
console.log('Shadowstorm — "2 damage to each creature with shadow"');
{
  const { g, put } = pod([['Shadowstorm', 'Mountain x3'], ['Faceless Devourer', 'Hill Giant']]);
  const me = g[0]; lands(me, put, 'Mountain', 3);
  const fd = put(g[1], 'Faceless Devourer'), hg = put(g[1], 'Hill Giant');
  castFrom(me, put, 'Shadowstorm');
  check('the Devourer (a 2/2 with shadow) takes 2 and dies; the Hill Giant is untouched', fd.zone === 'graveyard' && hg.zone === 'battlefield' && !hg.damage, { fd: fd.damage, fdz: fd.zone, hg: hg.damage });
  check('…nothing skipped', !skipsOf(me, 'Shadowstorm').length, skipsOf(me, 'Shadowstorm'));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
