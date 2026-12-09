#!/usr/bin/env node
'use strict';
// Talrand strict follow-up: exercise both Hullbreaker Horror triggered abilities through the kernel.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-tl.json').cards.concat(require('./fixtures/playtest-cards-tl-shared.json').cards);
let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  PASS ${label}`); }
  else { failed++; console.log(`  FAIL ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('missing fixture: ' + name); return c; };
const deck = names => ({ name: 'T', commander: 'Talrand, Sky Summoner', cards: [...new Set(['Talrand, Sky Summoner', ...names])].map(name => Object.assign({}, row(name), { qty: 1 })) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deck(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(73), trace: true });
  for (const g of t.games) { g.turn = 1; g.turnSeq = 1; g.turnKey = 'y1'; g.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone = 'battlefield') => {
    const o = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean);
    if (!o) throw new Error(`missing ${name} in ${g.name}`);
    g.move(o, zone); o.sick = false; g.flush(); return o;
  };
  return { t, g: t.games, put };
}
const stackSpell = (t, g, o) => {
  g.move(o, 'stack');
  const item = { kind: 'spell', g, obj: o, label: o.def.name, ctx: {}, resolve: () => g.move(o, 'graveyard') };
  t.stack.push(item); return item;
};
const triggerText = item => item.q && item.q.rec && item.q.rec.a.text || '';

console.log('Hullbreaker Horror — cast-triggered spell and permanent returns');
{
  const { t, g, put } = pod([['Hullbreaker Horror', 'Opt'], ['Opt']]);
  const me = g[0], op = g[1];
  const horror = put(me, 'Hullbreaker Horror');
  me.pilot.chooseModes = () => [0];
  const opposingOpt = put(op, 'Opt', 'hand');
  const myOpt = put(me, 'Opt', 'hand');
  const aimed = stackSpell(t, op, opposingOpt);
  me.you.pool = new Array(20).fill('U');
  t.running = true;
  const myInfo = me.castable(myOpt, 'hand');
  if (myInfo) me.cast(myOpt, myInfo);
  t.running = false;
  t.collect();
  const ability = t.stack.find(x => x.kind === 'ability' && x.src === horror && /Whenever you cast a spell/i.test(triggerText(x)));
  const chosen = ability && ability.ctx.picked && [...ability.ctx.picked.values()].flat();
  check('Casting a spell triggers Hullbreaker Horror and chooses the spell an opponent controls, not my spell', !!ability && chosen.includes(aimed) && !chosen.some(x => x.obj === myOpt), chosen && chosen.map(x => x.obj && x.obj.def.name));
  if (ability) ability.resolve();
  check('The chosen spell returns to its owner’s hand and is not countered', opposingOpt.zone === 'hand' && !t.stack.includes(aimed), { zone: opposingOpt.zone, onStack: t.stack.includes(aimed) });
}
{
  const { t, g, put } = pod([['Hullbreaker Horror', 'Sol Ring', 'Opt'], ['Opt']]);
  const me = g[0], op = g[1];
  const horror = put(me, 'Hullbreaker Horror'), ring = put(me, 'Sol Ring');
  me.pilot.chooseModes = () => [1];
  me.pilot.chooseCreatures = (h, cands) => cands.includes(ring) ? [ring] : cands.slice(0, 1);
  const myOpt = put(me, 'Opt', 'hand');
  me.you.pool = new Array(20).fill('U');
  t.running = true;
  const myInfo = me.castable(myOpt, 'hand');
  if (myInfo) me.cast(myOpt, myInfo);
  t.running = false;
  t.collect();
  const ability = t.stack.find(x => x.kind === 'ability' && x.src === horror && /Whenever you cast a spell/i.test(triggerText(x)));
  check('The same trigger can choose its nonland permanent mode', !!ability, t.stack.map(x => x.label));
  if (ability) ability.resolve();
  check('The nonland permanent mode returns my Sol Ring to my hand', ring.zone === 'hand' && me.you.hand.includes(ring), { zone: ring.zone, picked: ability && [...ability.ctx.picked.values()].flat().map(o => o.def.name) });
}
console.log('Choose-up-to-one modes: Hullbreaker Horror, Ertai Resurrected, Satsuki');
{
  const { t, g, put } = pod([['Hullbreaker Horror', 'Opt'], ['Opt']]);
  const me = g[0], horror = put(me, 'Hullbreaker Horror');
  me.pilot.chooseModes = () => [];
  const opt = put(me, 'Opt', 'hand');
  me.you.pool = new Array(20).fill('U');
  t.running = true;
  const info = me.castable(opt, 'hand');
  if (info) me.cast(opt, info);
  t.running = false;
  t.collect();
  const ability = t.stack.find(x => x.kind === 'ability' && x.src === horror);
  if (ability) ability.resolve();
  check('Hullbreaker Horror: may choose zero modes; the target spell remains on the stack', !!ability && opt.zone === 'stack' && t.stack.some(x => x.kind === 'spell' && x.obj === opt), { opt: opt.zone, stack: t.stack.map(x => x.obj && x.obj.def.name) });
}
{
  const { t, g, put } = pod([['Ertai Resurrected', 'Hill Giant', 'Opt'], ['Opt']]);
  const me = g[0], foe = g[1];
  let offered = '';
  me.pilot.chooseModes = (_g, e) => { offered = e.text || ''; return []; };
  const giant = put(me, 'Hill Giant');
  const opposingOpt = put(foe, 'Opt', 'hand');
  const spell = stackSpell(t, foe, opposingOpt);
  t.running = true;
  const ertai = put(me, 'Ertai Resurrected');
  t.running = false;
  const hand = me.you.hand.length;
  t.collect();
  const ability = t.stack.find(x => x.kind === 'ability' && x.src === ertai);
  if (ability) ability.resolve();
  check('Ertai Resurrected: with legal spell and creature targets, its ETB may choose zero modes', !!ability && /choose up to one/i.test(offered) && me.you.hand.length === hand && giant.zone === 'battlefield' && opposingOpt.zone === 'stack' && t.stack.includes(spell), { offered, ability: !!ability, before: hand, after: me.you.hand.length, giant: giant.zone, spell: opposingOpt.zone });
}
{
  const { t, g, put } = pod([['Satsuki, the Living Lore', 'The First Iroan Games'], ['Opt']]);
  const me = g[0];
  let offered = '';
  me.pilot.chooseModes = (_g, e) => { offered = e.text || ''; return []; };
  const satsuki = put(me, 'Satsuki, the Living Lore');
  const saga = put(me, 'The First Iroan Games', 'graveyard');
  me.move(satsuki, 'graveyard');
  t.collect();
  const ability = t.stack.find(x => x.kind === 'ability' && x.src === satsuki);
  if (ability) ability.resolve();
  check('Satsuki: its death trigger may choose zero modes and leave the Saga in the graveyard', !!ability && /choose up to one/i.test(offered) && saga.zone === 'graveyard', { offered, saga: saga.zone });
}
console.log(`${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
