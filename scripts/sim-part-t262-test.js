#!/usr/bin/env node
'use strict';
// T262: the number of targets a wording allows (601.2c), read by engine2/sim/read/target_count.js: "one or two target" is at
// least one and at most two (not "up to two", and not one when the data kept no count), "one, two, or three" 1..3, "up to N"
// 0..N. And "Put a stun counter on each of them" after a tap: the tapped targets, not a second pick (read/put_counter.js onPrev).
// Real rows and CardIRs from scripts/fixtures/parts/t262-cards.json; three seats; the person's seat (live/human.js) and an AI seat.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const TC = require('../engine2/sim/read/target_count');
const FX = require('./fixtures/parts/t262-cards.json').cards;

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

console.log('read/target_count.js: the words give the count');
check('"one or two target creatures" is 1..2', JSON.stringify(TC.range('One or two target creatures each get +2/+1 until end of turn.')) === '{"min":1,"max":2}');
check('"one, two, or three target creatures" is 1..3', JSON.stringify(TC.range('Distribute three +1/+1 counters among one, two, or three target creatures')) === '{"min":1,"max":3}');
check('"up to two other target" is 0..2', JSON.stringify(TC.range('Tap up to two other target creatures')) === '{"min":0,"max":2}');
check('"target creature" and "up to X target" name no count', TC.range('Target creature gets +1/+1') === null && TC.range('Tap up to X target creatures') === null);

console.log('Hearts on Fire (one or two target creatures, data n_targets 2): the AI pumps two of its own; the person may pick one');
{
  const { me, mine, theirs, third, cast } = pod('Hearts on Fire');
  const ok = cast();
  check('AI: both of its creatures +2/+1, no other seat touched', ok && P(me, mine[0]).power === 4 && P(me, mine[1]).power === 5 && P(me, mine[1]).toughness === 4 && P(me, theirs[0]).power === 2 && P(me, theirs[1]).power === 4 && P(me, third).power === 3,
    mine.concat(theirs, [third]).map(o => P(me, o).power));
}
{
  const { me, mine, theirs, third, cast, asked } = pod('Hearts on Fire', q => q.cands.filter(o => o === q.cands.find(c => c.def.name === 'Hill Giant')));
  const ok = cast(); const q = targetQs(asked)[0];
  check('person: asked once, at least 1 and at most 2, every creature on the table offered', ok && targetQs(asked).length === 1 && q.min === 1 && q.max === 2 && q.cands.length === 5, q && [q.min, q.max, q.cands.length]);
  const hit = [...mine, ...theirs, third].filter(o => P(me, o).power > ({ 'Grizzly Bears': 2, 'Hill Giant': 3, 'Serra Angel': 4 })[o.def.name]);
  check('person: only the one picked gets +2/+1', hit.length === 1 && hit[0].def.name === 'Hill Giant' && P(me, hit[0]).power === 5, hit.map(o => o.def.name));
}

console.log('Wind Sail: the person picks two (one of them an opponent\'s); both gain flying');
{
  const { me, mine, theirs, cast, asked } = pod('Wind Sail', q => q.cands.filter(o => o.def.name === 'Grizzly Bears').slice(0, 2));
  const ok = cast(); const q = targetQs(asked)[0];
  const fly = o => { const k = P(me, o).keywords; return !!(k && (k.has ? k.has('flying') : k.flying)); };
  check('asked 1..2; my Grizzly Bears and P2\'s Grizzly Bears fly, the others do not', ok && q && q.min === 1 && q.max === 2 && fly(mine[0]) && fly(theirs[0]) && !fly(mine[1]), [q && q.min, q && q.max, fly(mine[0]), fly(theirs[0]), fly(mine[1])]);
}

console.log('Terrific Team-Up (one or two target creatures you control; no count in the data): two, not one');
{
  const { me, mine, cast } = pod('Terrific Team-Up');
  const ok = cast();
  check('AI: both of its creatures get +1/+0 (before: one only)', ok && P(me, mine[0]).power === 3 && P(me, mine[1]).power === 4, mine.map(o => P(me, o).power));
}
{
  const { me, mine, cast, asked } = pod('Terrific Team-Up', q => q.what === 'targets' && q.cands.every(o => !o.home || o.home === q.cands[0].home) && q.max === 2 ? q.cands.slice(0, 2) : [].concat(q.dflt || []));
  const ok = cast(); const q = targetQs(asked).find(x => x.max === 2);
  check('person: asked 1..2 among their own creatures; both picked get +1/+0', ok && q && q.min === 1 && q.cands.length === 2 && P(me, mine[0]).power === 3 && P(me, mine[1]).power === 4, [q && q.min, q && q.max, q && q.cands.length, mine.map(o => P(me, o).power)]);
}

console.log('Succumb to the Cold: tap one or two target creatures an opponent controls; a stun counter on each of THEM');
{
  const { me, mine, theirs, third, cast } = pod('Succumb to the Cold');
  const ok = cast();
  check('AI: P2\'s two creatures tapped, a stun counter on each; mine and the third seat untouched', ok && theirs.every(o => o.tapped && stun(o) === 1) && !third.tapped && !stun(third) && mine.every(o => !o.tapped && !stun(o)),
    [...theirs, third, ...mine].map(o => [o.def.name, o.tapped, stun(o)]));
}
{
  const { theirs, third, cast, asked } = pod('Succumb to the Cold', q => q.cands.filter(o => o.def.name === 'Hill Giant'));
  const ok = cast(); const qs = targetQs(asked);
  check('person: one question, at least 1 (not "up to"), at most 2, both opponents\' creatures offered', ok && qs.length === 1 && qs[0].min === 1 && qs[0].max === 2 && qs[0].cands.length === 3, qs.map(q => [q.min, q.max, q.cands.length]));
  check('person: the third seat\'s Hill Giant tapped and stunned; P2\'s untouched (the counter follows the tap, no second pick)', third.tapped && stun(third) === 1 && theirs.every(o => !o.tapped && !stun(o)), [third.tapped, stun(third), theirs.map(o => [o.tapped, stun(o)])]);
}

console.log('Rime Chill (tap UP TO two target creatures, a stun counter on each of them): the counters go where the tap went');
{
  const { theirs, third, cast, asked } = pod('Rime Chill', q => q.cands.filter(o => o.def.name === 'Serra Angel'));
  const ok = cast(); const qs = targetQs(asked);
  check('person: one question, 0..2 (up to)', ok && qs.length === 1 && qs[0].min === 0 && qs[0].max === 2, qs.map(q => [q.min, q.max]));
  check('Serra Angel tapped with one stun counter; nothing else', theirs[1].tapped && stun(theirs[1]) === 1 && !theirs[0].tapped && !stun(theirs[0]) && !third.tapped && !stun(third), [theirs.map(o => [o.tapped, stun(o)]), third.tapped]);
}

console.log('Fancy Footwork: untap one or two target creatures (at least one), then they get +2/+2');
{
  const { me, mine, cast, asked } = pod('Fancy Footwork', q => q.what === 'untap' ? q.cands.filter(o => o === mine[1]) : q.cands.filter(o => o === mine[1]));
  for (const o of mine) o.tapped = true;
  const ok = cast(); const q = asked.find(x => x.what === 'untap');
  check('person: the untap asks for at least 1, at most 2', ok && q && q.min === 1 && q.max === 2, q && [q.min, q.max]);
  check('Hill Giant untapped, Grizzly Bears still tapped', !mine[1].tapped && mine[0].tapped, mine.map(o => o.tapped));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
