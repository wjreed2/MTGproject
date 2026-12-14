#!/usr/bin/env node
'use strict';
// T266: the person's seat and target counts. "Up to N target" pumps and keyword grants allow none (601.2c; effects.js ownTargets
// passes the words' minimum to pilot.chooseCreatures); the prompt's words match its real min and max (live/human.js howMany);
// "then double the number of +1/+1 counters on each of those creatures" doubles on the previous effect's targets (rd.onPrev).
// Real rows and CardIRs from scripts/fixtures/parts/t266-cards.json; three seats; the person's seat (live/human.js) and an AI seat.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t266-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Hill Giant', 'Serra Angel', ...names])].map(n => Object.assign({}, row(n), { qty: 1 }))
  .concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 6 }))) });
// the person answers every choice with `take(q)` (the cards it picks); every question is kept in `asked`
function stubD(take, asked) {
  return {
    ref: o => (o && o.def ? o.def.name : o), priority: () => null, chooseStack: () => null, chooseAnyTarget: () => null,
    yesno: q => !!q.dflt, askNumber: q => q.dflt, pickOne: q => q.dflt || 0, ask: (q, map) => map(q.default),
    choose: q => { asked.push(q); return take(q); },
  };
}
function pod(spell, take) {
  const asked = [];
  const seats = [[spell], [], []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: i === 0 && take ? makeHumanPilot(stubD(take, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  if (take) { t.games[0].isHuman = true; t.games[0].asked = asked; }
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== zone)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const g = t.games, me = g[0];
  for (const l of ['Forest', 'Forest', 'Plains', 'Island', 'Island', 'Swamp', 'Mountain', 'Mountain']) put(me, l);
  const mine = [put(me, 'Grizzly Bears'), put(me, 'Hill Giant')], theirs = [put(g[1], 'Grizzly Bears'), put(g[1], 'Serra Angel')], third = put(g[2], 'Hill Giant');
  const cast = () => { const o = put(me, spell, 'hand'); const info = me.castable(o, 'hand'); if (info) { me.cast(o, info); me.flush(); } return !!info; };
  return { t, g, me, mine, theirs, third, cast, asked };
}
const P = (me, o) => (o.home || me).chars(o);
const stun = o => (o.counters && o.counters.stun) || 0;
const targetQs = asked => asked.filter(q => q.what === 'targets' || q.what === 'untap');


const base = { 'Grizzly Bears': 2, 'Hill Giant': 3, 'Serra Angel': 4 };
const has = (me, o, k) => { const ks = P(me, o).keywords; return !!(ks && (ks.has ? ks.has(k) : ks[k])); };
const pp = o => (o.counters && o.counters['+1/+1']) || 0;

console.log('Dauntless Onslaught (up to two target creatures each get +2/+2): the person may choose none');
{
  const { me, mine, theirs, third, cast, asked } = pod('Dauntless Onslaught', () => []);
  const ok = cast(); const q = targetQs(asked)[0];
  check('person: asked 0..2, the words say "up to 2 creatures"', ok && q && q.min === 0 && q.max === 2 && /hoose up to 2 creatures/.test(q.text), q && [q.min, q.max, q.text]);
  check('person chose none: nobody pumped (no forced pick)', [...mine, ...theirs, third].every(o => P(me, o).power === base[o.def.name]), [...mine, ...theirs, third].map(o => P(me, o).power));
}
{
  const { me, mine, theirs, third, cast, asked } = pod('Dauntless Onslaught', q => q.cands.filter(o => o === q.cands.find(c => c.def.name === 'Serra Angel')));
  const ok = cast();
  check('person: one picked (P2\'s Serra Angel): only it gets +2/+2', ok && P(me, theirs[1]).power === 6 && P(me, theirs[1]).toughness === 6 && [...mine, theirs[0], third].every(o => P(me, o).power === base[o.def.name]), [...mine, ...theirs, third].map(o => P(me, o).power));
}
{
  const { me, mine, theirs, third, cast } = pod('Dauntless Onslaught');
  const ok = cast();
  check('AI: its own two creatures +2/+2; other seats untouched', ok && P(me, mine[0]).power === 4 && P(me, mine[1]).power === 5 && theirs.concat(third).every(o => P(me, o).power === base[o.def.name]), [...mine, ...theirs, third].map(o => P(me, o).power));
}

console.log('Abandon Reason (up to two target creatures each get +1/+0 and gain first strike): none allowed; the grant follows the pump');
{
  const { me, mine, theirs, third, cast, asked } = pod('Abandon Reason', () => []);
  const ok = cast(); const qs = targetQs(asked);
  check('person: one question, 0..2', ok && qs.length === 1 && qs[0].min === 0 && qs[0].max === 2, qs.map(q => [q.min, q.max, q.text]));
  check('chose none: no pump, no first strike anywhere', [...mine, ...theirs, third].every(o => P(me, o).power === base[o.def.name] && !has(me, o, 'first strike')), [...mine, ...theirs, third].map(o => [P(me, o).power, has(me, o, 'first strike')]));
}
{
  const { me, mine, theirs, third, cast, asked } = pod('Abandon Reason', q => q.cands.filter(o => o === mine[0] || o === third));
  const ok = cast();
  check('person: asked once (the first strike follows the pump\'s targets)', targetQs(asked).length === 1, targetQs(asked).map(q => q.text));
  check('person: my Grizzly Bears and the third seat\'s Hill Giant +1/+0 and first strike; the rest untouched', ok && P(me, mine[0]).power === 3 && has(me, mine[0], 'first strike') && P(me, third).power === 4 && has(me, third, 'first strike') && !has(me, mine[1], 'first strike') && theirs.every(o => !has(me, o, 'first strike') && P(me, o).power === base[o.def.name]),
    [...mine, ...theirs, third].map(o => [P(me, o).power, has(me, o, 'first strike')]));
}

console.log('Run for Your Life (one or two target creatures each gain haste): at least one; the words say "1 or 2"');
{
  const { me, mine, cast, asked } = pod('Run for Your Life', q => q.cands.filter(o => o === mine[1]));
  const ok = cast(); const q = targetQs(asked)[0];
  check('person: asked 1..2 and the prompt says "1 or 2 creatures" (not "up to 2")', ok && q && q.min === 1 && q.max === 2 && /hoose 1 or 2 creatures/.test(q.text) && !/up to/.test(q.text), q && [q.min, q.max, q.text]);
  check('Hill Giant gains haste, Grizzly Bears does not', has(me, mine[1], 'haste') && !has(me, mine[0], 'haste'), mine.map(o => has(me, o, 'haste')));
}
{
  const { me, mine, cast, asked } = pod('Hearts on Fire', q => q.cands.slice(0, 1));
  cast(); const q = targetQs(asked)[0];
  check('Hearts on Fire (one or two): the prompt says "1 or 2", min 1', q && q.min === 1 && /1 or 2 creatures/.test(q.text), q && [q.min, q.text]);
}

console.log('Biogenic Upgrade: distribute three +1/+1 counters among one, two, or three target creatures, then double them on each of those');
{
  const { mine, theirs, third, cast } = pod('Biogenic Upgrade');
  const ok = cast(); const tot = mine.reduce((a, o) => a + pp(o), 0);
  check('AI: three counters on its own creatures, then doubled: six in all (before: three, the double did nothing)', ok && tot === 6 && mine.every(o => pp(o) % 2 === 0) && theirs.concat(third).every(o => !pp(o)), [...mine, ...theirs, third].map(o => pp(o)));
}
{
  const { me, mine, theirs, third, cast, asked } = pod('Biogenic Upgrade', q => q.cands.filter(o => o === mine[0] || o === theirs[1]));
  const ok = cast(); const qs = targetQs(asked);
  check('person: one target question, 1..3 (the double asks nothing)', ok && qs.length === 1 && qs[0].min === 1 && qs[0].max === 3 && /1 to 3 creatures/.test(qs[0].text), qs.map(q => [q.min, q.max, q.text]));
  check('person: my Grizzly Bears and P2\'s Serra Angel hold six counters together, each doubled; nothing else', pp(mine[0]) + pp(theirs[1]) === 6 && pp(mine[0]) % 2 === 0 && pp(theirs[1]) % 2 === 0 && pp(mine[0]) > 0 && pp(theirs[1]) > 0 && !pp(mine[1]) && !pp(theirs[0]) && !pp(third), [...mine, ...theirs, third].map(o => pp(o)));
}

console.log('Put a +1/+1 counter on target creature, then double the number on that creature / on it: the same target, asked once');
for (const sp of ['Invigorating Surge', 'Visions of Dominance']) {
  { const { mine, theirs, third, cast } = pod(sp); const ok = cast();
    check(sp + ' AI: one creature of its own ends with two counters (before: one, the double found no target with a counter)', ok && mine.map(pp).sort().join() === '0,2' && theirs.concat(third).every(o => !pp(o)), [...mine, ...theirs, third].map(pp)); }
  { const { mine, theirs, third, cast, asked } = pod(sp, q => q.cands.filter(o => o === (sp === 'Visions of Dominance' ? third : mine[1])));
    const ok = cast(), who = sp === 'Visions of Dominance' ? third : mine[1];
    check(sp + ' person: one target question; the picked creature has two counters, nothing else', ok && targetQs(asked).length === 1 && pp(who) === 2 && [...mine, ...theirs, third].filter(o => o !== who).every(o => !pp(o)), [targetQs(asked).map(q => q.text), [...mine, ...theirs, third].map(pp)]); }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
