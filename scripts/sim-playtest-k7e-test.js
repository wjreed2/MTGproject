#!/usr/bin/env node
'use strict';
// engine2/sim: K7e — keyword list 2: level up … Real rows and
// CardIRs from scripts/fixtures/playtest-cards-k7e.json; each card's sentences through the kernel at a small table.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = [require('./fixtures/playtest-cards-k7e.json')];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { for (const fx of FX) { const c = fx.cards.find(x => x.name === name); if (c) return c; } throw new Error('not in the fixtures: ' + name); };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot && o.pilot[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const named = (g, n) => g.bf.filter(o => o.def.name === n);
const tokens = (g, n) => g.bf.filter(o => o.isToken && o.def.name === n);
const ctr = o => (o.counters && o.counters['+1/+1']) || 0;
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
const castFromHand = (g, name, setup) => { const o = g.you.hand.find(x => x.def.name === name) || g.you.library.find(x => x.def.name === name); if (o.zone !== 'hand') g.move(o, 'hand'); if (setup) setup(o); const info = g.castable(o, 'hand'); if (!info) return { o, info }; g.cast(o, info); g.flush(); return { o, info }; };
const abil = (o, re) => o.def.activated.find(r => re.test(r.a.text || ''));


console.log('module: K7e');
const lv = o => (o.counters && o.counters.level) || 0;
const setLv = (g, o, n) => { o.counters = Object.assign({}, o.counters || {}, { level: n }); g.dirty(); };
const pt = (g, o) => { const c = g.chars(o); return c.power + '/' + c.toughness; };
const hasAct = (g, o, re) => o.def.activated.some(r => re.test(r.a.text || '') && g.active(o, r));
/** One leveler through its bands: [level, 'P/T', [keywords had], [keywords not had]]. */
function bands(name, rows, extra) {
  const { t, g, put } = pod([[name, 'Raging Goblin', 'Hill Giant'], ['Raging Goblin']]);
  const me = g[0], o = put(me, name); me.audit(o);
  check(name + ': no audit gap but "not yet verified"', skipsOf(me, name).every(r => /not yet verified/.test(r)), skipsOf(me, name));
  for (const [n, p, has, not] of rows) {
    setLv(me, o, n);
    const ks = me.chars(o).keywords;
    check(`${name} at level ${n}: ${p}${has.length ? ', ' + has.join(', ') : ''}${not.length ? '; not ' + not.join(', ') : ''}`, pt(me, o) === p && has.every(k => ks.has(k)) && not.every(k => !ks.has(k)), { pt: pt(me, o), kws: [...ks] });
    if (extra) extra(me, o, n, t, g);
  }
  return { t, g, put, o };
}

console.log('Level up (702.87a): "[Cost]: Put a level counter on this permanent. Activate only as a sorcery."');
{
  const { t, g, put } = pod([['Student of Warfare', 'Lightning Bolt'], ['Raging Goblin']]);
  const me = g[0]; lands(me, put, 'Plains', 3);
  const o = put(me, 'Student of Warfare');
  const rec = o.def.activated.find(r => r.levelUpKw);
  check('Student of Warfare: one level up ability, cost {W}', rec && me.activatable(o, rec) && me.activatable(o, rec).cost.pips.length === 1, rec && rec.a.cost);
  me.activate(o, rec, me.activatable(o, rec)); me.flush();
  check('activating it puts one level counter on it (via the stack) and taps a Plains', lv(o) === 1 && me.bf.filter(x => x.def.name === 'Plains' && x.tapped).length === 1, { lv: lv(o) });
  check('level 1 (below LEVEL 2-6): its printed 1/1, no first strike (711.5)', pt(me, o) === '1/1' && !me.hasKw(o, 'first strike'), pt(me, o));
  me.activate(o, rec, me.activatable(o, rec)); me.flush();
  check('level 2: 3/3 first strike', pt(me, o) === '3/3' && me.hasKw(o, 'first strike') && !me.hasKw(o, 'double strike'), pt(me, o));
  me.phase = 'combat';
  check('only as a sorcery: not in combat', !me.activatable(o, rec));
  me.phase = 'main1'; t.active = g[1];
  check("only as a sorcery: not on an opponent's turn", !me.activatable(o, rec));
  t.active = me;
  me.pilot.mainPhase(me); me.flush();
  check('AI main phase: levels it up with the spare Plains (level 3), nothing else to cast', lv(o) === 3, lv(o));
  setLv(me, o, 7); me.dirty();
  check('level 7: 4/4 double strike, no first strike printed of its own', pt(me, o) === '4/4' && me.hasKw(o, 'double strike'), [...me.chars(o).keywords]);
  me.move(o, 'hand');
  check('in the hand (711.6): printed 1/1, and the level counters are gone', pt(me, o) === '1/1' && !lv(o), pt(me, o));
}
bands('Zulaport Enforcer', [[0, '1/1', [], ['blocked_only_by_black']], [1, '3/3', [], ['blocked_only_by_black']], [2, '3/3', [], []], [3, '5/5', ['blocked_only_by_black'], []]], (me, o, n, t, g) => {
  if (n !== 3) return;
  const op = g[1]; const gob = op.bf.find(x => x.def.name === 'Raging Goblin') || (() => { const x = op.you.library.find(y => y.def.name === 'Raging Goblin'); op.move(x, 'battlefield'); return x; })();
  check("Zulaport Enforcer at level 3 can't be blocked by a red creature", !t.canBlock(op, gob, me, o));
});
bands('Student of Warfare', [[0, '1/1', [], ['first strike', 'double strike']], [2, '3/3', ['first strike'], ['double strike']], [6, '3/3', ['first strike'], []], [7, '4/4', ['double strike'], ['first strike']], [20, '4/4', ['double strike'], []]]);
bands('Coralhelm Commander', [[0, '2/2', [], ['flying']], [2, '3/3', ['flying'], []], [4, '4/4', ['flying'], []]], (me, o, n, t, g) => {
  const mer = me.bf.find(x => x.def.name === 'Merfolk of the Pearl Trident');
  void mer;
});
bands('Transcendent Master', [[0, '3/3', [], ['lifelink', 'indestructible']], [6, '6/6', ['lifelink'], ['indestructible']], [11, '6/6', ['lifelink'], []], [12, '9/9', ['lifelink', 'indestructible'], []]]);
bands('Halimar Wavewatch', [[0, '0/3', [], ['islandwalk']], [1, '0/6', [], ['islandwalk']], [5, '6/6', ['islandwalk'], []]]);
bands('Ikiral Outrider', [[0, '1/2', [], ['vigilance']], [1, '2/6', ['vigilance'], []], [4, '3/10', ['vigilance'], []]]);
bands('Knight of Cliffhaven', [[0, '2/2', [], ['flying', 'vigilance']], [1, '2/3', ['flying'], ['vigilance']], [4, '4/4', ['flying', 'vigilance'], []]]);
bands('Nirkana Cutthroat', [[0, '3/2', [], ['deathtouch', 'first strike']], [1, '4/3', ['deathtouch'], ['first strike']], [3, '5/4', ['deathtouch', 'first strike'], []]]);
bands('Beastbreaker of Bala Ged', [[0, '2/2', [], ['trample']], [1, '4/4', [], ['trample']], [4, '6/6', ['trample'], []]]);
bands('Hada Spy Patrol', [[0, '1/1', [], ['unblockable', 'shroud']], [1, '2/2', ['unblockable'], ['shroud']], [3, '3/3', ['unblockable', 'shroud'], []]], (me, o, n, t, g) => {
  const op = g[1]; const gob = op.bf.find(x => x.def.name === 'Raging Goblin') || (() => { const x = op.you.library.find(y => y.def.name === 'Raging Goblin'); op.move(x, 'battlefield'); x.sick = false; return x; })();
  check(`Hada Spy Patrol at level ${n}: ${n ? "can't be blocked" : 'can be blocked'}`, t.canBlock(op, gob, me, o) === !n);
});
bands('Caravan Escort', [[0, '1/1', [], ['first strike']], [1, '2/2', [], ['first strike']], [5, '5/5', ['first strike'], []]]);
bands('Skywatcher Adept', [[0, '1/1', [], ['flying']], [1, '2/2', ['flying'], []], [3, '4/2', ['flying'], []]]);
bands('Kargan Dragonlord', [[0, '2/2', [], ['flying', 'trample']], [4, '4/4', ['flying'], ['trample']], [7, '4/4', ['flying'], []], [8, '8/8', ['flying', 'trample'], []]], (me, o, n) => {
  check(`Kargan Dragonlord at level ${n}: {R}: +1/+0 ${n >= 8 ? 'active' : 'not had'}`, hasAct(me, o, /^\{R\}: This creature gets \+1\/\+0/) === (n >= 8));
});

const actRec = (g, o, re) => o.def.activated.find(r => re.test(r.a.text || '') && g.active(o, r));
const units = (g, o) => { const s = g.sources().find(x => x.obj === o); return s ? JSON.stringify(s.options ? s.options.map(x => x.units) : s.units) : null; };
console.log('Levelers with abilities in a striation: each ability only at its levels, and it does what it says');
{
  const { t, g, put } = pod([['Brimstone Mage', 'Hill Giant'], ['Hill Giant', 'Raging Goblin']]);
  const me = g[0], op = g[1], o = put(me, 'Brimstone Mage'), hg = put(op, 'Hill Giant');
  me.pilot.chooseAnyTarget = () => ({ obj: hg });
  check('Brimstone Mage at level 0: 2/2, no {T} damage ability', pt(me, o) === '2/2' && !actRec(me, o, /^\{T\}/));
  setLv(me, o, 1);
  const r1 = actRec(me, o, /^\{T\}/);
  check('level 1: 2/3, "{T}: 1 damage to any target"', pt(me, o) === '2/3' && r1 && /1 damage/.test(r1.a.text), r1 && r1.a.text);
  me.activate(o, r1, me.activatable(o, r1)); me.flush();
  check('level 1: deals 1 damage to the targeted Hill Giant and taps', hg.damage === 1 && o.tapped, { dmg: hg.damage, tapped: o.tapped });
  o.tapped = false; setLv(me, o, 3);
  const r3 = actRec(me, o, /^\{T\}/);
  check('level 3: 2/4, only "{T}: 3 damage to any target"', pt(me, o) === '2/4' && r3 && /3 damage/.test(r3.a.text) && o.def.activated.filter(r => /^\{T\}/.test(r.a.text) && me.active(o, r)).length === 1);
  me.activate(o, r3, me.activatable(o, r3)); me.flush();
  check('level 3: deals 3 damage, Hill Giant (3/3) dies', hg.zone === 'graveyard', hg.zone);
}
{
  const { t, g, put } = pod([['Enclave Cryptologist', 'Hill Giant', 'Raging Goblin'], ['Raging Goblin']]);
  const me = g[0], o = put(me, 'Enclave Cryptologist');
  check('Enclave Cryptologist at level 0: 0/1, no {T} ability', pt(me, o) === '0/1' && !actRec(me, o, /^\{T\}/));
  setLv(me, o, 1); const h0 = me.you.hand.length, gy0 = me.you.graveyard.length;
  const r1 = actRec(me, o, /^\{T\}/);
  me.activate(o, r1, me.activatable(o, r1)); me.flush();
  check('level 1: {T}: draw a card, then discard a card (hand same size, one card to the graveyard)', me.you.hand.length === h0 && me.you.graveyard.length === gy0 + 1 && o.tapped, { h: [h0, me.you.hand.length], gy: [gy0, me.you.graveyard.length] });
  o.tapped = false; setLv(me, o, 3); const h1 = me.you.hand.length;
  const r3 = actRec(me, o, /^\{T\}/);
  check('level 3: only "{T}: Draw a card."', r3 && /^\{T\}: Draw a card\.$/.test(r3.a.text) && !actRec(me, o, /discard/), r3 && r3.a.text);
  me.activate(o, r3, me.activatable(o, r3)); me.flush();
  check('level 3: draws one card, discards none', me.you.hand.length === h1 + 1, [h1, me.you.hand.length]);
}
{
  const { t, g, put } = pod([['Guul Draz Assassin', 'Hill Giant'], ['Hill Giant', 'Raging Goblin']]);
  const me = g[0], op = g[1]; lands(me, put, 'Swamp', 2);
  const o = put(me, 'Guul Draz Assassin'), hg = put(op, 'Hill Giant');
  me.pilot.chooseEnemyTargets = (h, c, n, why, legal) => (legal ? legal() : c).filter(x => x === hg).slice(0, 1);
  me.pilot.chooseCreatures = (h, c) => c.filter(x => x === hg).slice(0, 1);
  check('Guul Draz Assassin at level 1: 1/1, no {B},{T} ability', (setLv(me, o, 1), pt(me, o) === '1/1') && !actRec(me, o, /^\{B\}, \{T\}/));
  setLv(me, o, 2); const r2 = actRec(me, o, /^\{B\}, \{T\}/);
  me.activate(o, r2, me.activatable(o, r2)); me.flush();
  check('level 2: 2/2; {B},{T}: target creature gets -2/-2 (Hill Giant 1/1)', pt(me, o) === '2/2' && pt(op, hg) === '1/1', pt(op, hg));
  o.tapped = false; setLv(me, o, 4); const r4 = actRec(me, o, /^\{B\}, \{T\}/);
  check('level 4: 4/4, the -4/-4 ability only', pt(me, o) === '4/4' && /-4\/-4/.test(r4.a.text));
  me.activate(o, r4, me.activatable(o, r4)); me.flush();
  check('level 4: -4/-4 kills Hill Giant', hg.zone === 'graveyard', hg.zone);
}
{
  const { t, g, put } = pod([['Kazandu Tuskcaller'], ['Raging Goblin']]);
  const me = g[0], o = put(me, 'Kazandu Tuskcaller');
  setLv(me, o, 1);
  check('Kazandu Tuskcaller at level 1: 1/1, no {T} ability', pt(me, o) === '1/1' && !actRec(me, o, /^\{T\}/));
  setLv(me, o, 2); let r = actRec(me, o, /^\{T\}/);
  me.activate(o, r, me.activatable(o, r)); me.flush();
  const el = () => me.bf.filter(x => x.isToken && /Elephant/.test(x.def.name));
  check('level 2: {T}: one 3/3 green Elephant', el().length === 1 && pt(me, el()[0]) === '3/3' && (el()[0].def.colors || []).join('') === 'G', el().map(x => x.def.name));
  o.tapped = false; setLv(me, o, 6); r = actRec(me, o, /^\{T\}/);
  me.activate(o, r, me.activatable(o, r)); me.flush();
  check('level 6: {T}: two more Elephants', el().length === 3, el().length);
}
{
  const { t, g, put } = pod([['Joraga Treespeaker', 'Llanowar Elves', 'Hill Giant'], ['Raging Goblin']]);
  const me = g[0], o = put(me, 'Joraga Treespeaker'), le = put(me, 'Llanowar Elves');
  check('Joraga Treespeaker at level 0: 1/1, makes no mana of its own', pt(me, o) === '1/1' && !me.sources().some(s => s.obj === o));
  setLv(me, o, 1);
  const s1 = me.sources().find(s => s.obj === o);
  check('level 1: 1/2, "{T}: Add {G}{G}."', pt(me, o) === '1/2' && s1 && /G.*G/.test(units(me, o)), units(me, o));
  const leBefore = units(me, le);
  setLv(me, o, 5);
  const s5 = me.sources().find(s => s.obj === o), sle = me.sources().find(s => s.obj === le);
  check('level 5: 1/4, and Elves it controls (itself, Llanowar Elves) have "{T}: Add {G}{G}."', pt(me, o) === '1/4' && s5 && /G.*G/.test(units(me, o)) && /G[^\]]*G/.test(units(me, le)), { s5: units(me, o), le: units(me, le), leBefore });
}
{
  const { t, g, put } = pod([['Under-Construction Skyscraper'], ['Raging Goblin']]);
  const me = g[0], o = put(me, 'Under-Construction Skyscraper');
  const recs = () => o.def.manaAbilities.filter(r => me.active(o, r)).map(r => r.a.text);
  check('Under-Construction Skyscraper at level 0: only "{T}: Add {C}."', JSON.stringify(recs()) === '["{T}: Add {C}."]', recs());
  setLv(me, o, 1);
  check('level 1: also {T}: Add {W}, {B}, {G}, or {C}', recs().length === 2 && recs().some(x => /\{W\}, \{B\}, \{G\}, or \{C\}\.$/.test(x)), recs());
  setLv(me, o, 8);
  check('level 8: the one that also scries 1', recs().length === 2 && recs().some(x => /Scry 1/.test(x)), recs());
}
{
  const { t, g, put } = pod([['Kabira Vindicator', 'Hill Giant'], ['Raging Goblin']]);
  const me = g[0], op = g[1], o = put(me, 'Kabira Vindicator'), hg = put(me, 'Hill Giant'), gob = put(op, 'Raging Goblin');
  setLv(me, o, 1);
  check('Kabira Vindicator at level 1: 2/4, Hill Giant 3/3', pt(me, o) === '2/4' && pt(me, hg) === '3/3');
  setLv(me, o, 2);
  check('level 2: 3/6, other creatures you control +1/+1 (Hill Giant 4/4; itself not; the opponent\'s not)', pt(me, o) === '3/6' && pt(me, hg) === '4/4' && pt(op, gob) === '1/1', [pt(me, o), pt(me, hg), pt(op, gob)]);
  setLv(me, o, 5);
  check('level 5: 4/8, +2/+2 only (Hill Giant 5/5)', pt(me, o) === '4/8' && pt(me, hg) === '5/5', [pt(me, o), pt(me, hg)]);
}
{
  const { t, g, put } = pod([['Coralhelm Commander', 'Merfolk of the Pearl Trident', 'Hill Giant'], ['Raging Goblin']]);
  const me = g[0], o = put(me, 'Coralhelm Commander'), mf = put(me, 'Merfolk of the Pearl Trident'), hg = put(me, 'Hill Giant');
  setLv(me, o, 3);
  check('Coralhelm Commander at level 3: other Merfolk not pumped', pt(me, mf) === '1/1');
  setLv(me, o, 4);
  check('level 4: other Merfolk you control get +1/+1 (not Hill Giant, not itself: 4/4)', pt(me, mf) === '2/2' && pt(me, hg) === '3/3' && pt(me, o) === '4/4', [pt(me, mf), pt(me, hg), pt(me, o)]);
}
{
  const { t, g, put } = pod([['Null Champion'], ['Raging Goblin']]);
  const me = g[0], o = put(me, 'Null Champion'); lands(me, put, 'Swamp', 1);
  setLv(me, o, 3);
  check('Null Champion at level 3: 4/2, no regenerate ability', pt(me, o) === '4/2' && !actRec(me, o, /Regenerate/));
  setLv(me, o, 4); const r = actRec(me, o, /Regenerate/);
  check('level 4: 7/3, {B}: Regenerate this creature', pt(me, o) === '7/3' && !!r);
  me.activate(o, r, me.activatable(o, r)); me.flush();
  me.destroy ? me.destroy(o) : null; me.flush();
  check('regeneration shield used: destroyed → stays, tapped', o.zone === 'battlefield' && o.tapped, { zone: o.zone, tapped: o.tapped });
}
{
  const { t, g, put } = pod([['Lord of Shatterskull Pass', 'Hill Giant'], ['Hill Giant', 'Raging Goblin']]);
  const me = g[0], op = g[1], o = put(me, 'Lord of Shatterskull Pass'), hg = put(op, 'Hill Giant'), gob = put(op, 'Raging Goblin');
  setLv(me, o, 5);
  attackWith(t, me, [[o, op]]);
  check('Lord of Shatterskull Pass at level 5 (6/6) attacks: no 6 damage to the defending creatures', hg.zone === 'battlefield' && !(hg.damage > 0), hg.damage);
  const life0 = op.you.life;
  // Level 6+'s "deals 6 damage to each creature defending player controls" resolves with no damage (kernel damage-op gap,
  // not level up): Lord of Shatterskull Pass stays out of VERIFIED.
  check('Lord of Shatterskull Pass stays flagged (its level-6 attack trigger deals no damage in the kernel)', !require('../engine2/sim/k7e').VERIFIED.has('Lord of Shatterskull Pass'));
  void life0;
}
{
  const { t, g, put } = pod([['Hedron-Field Purists'], ['Raging Goblin']]);
  const me = g[0], o = put(me, 'Hedron-Field Purists'); me.audit(o);
  check('Hedron-Field Purists stays flagged (its "prevent N of that damage" is not applied by the kernel)', !require('../engine2/sim/k7e').VERIFIED.has('Hedron-Field Purists'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
