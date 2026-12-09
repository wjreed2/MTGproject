#!/usr/bin/env node
'use strict';
// Part table test: modal effects, the LEGAL MODES slice (engine2/sim/read/modal.js, effects.js legalModes). A mode whose
// required target is not there cannot be chosen (601.2c a spell, 602.2b an activated ability, 603.3c a trigger): the
// seat, AI or person, is offered only the modes that can be. Real cards at a small table; no DB.
// Rows + CardIRs: scripts/fixtures/parts/modal-legal.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RD = require('../engine2/sim/read/modal');
const fx = require('./fixtures/parts/modal-legal.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat([Object.assign({}, row('Forest'), { qty: 30 })]) });
/** A two-seat table; every modal choice seat 1 is asked is recorded in `asked` as the list of modes on offer. */
function pod(mine, theirs, pick) {
  const asked = [];
  const seats = [mine, theirs || []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const g = t.games[0], op = t.games[1];
  const ai = g.pilot.chooseModes.bind(g.pilot);
  g.pilot.chooseModes = (gg, e, ctx) => { const on = e.modes.legal ? e.modes.legal.slice() : e.modes.options.map((_, i) => i); asked.push(on); const p = pick ? pick(on) : ai(gg, e, ctx); return p; };
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); h.flush(); ob.sick = false; ob.tapped = false; return ob; };
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  const cast = (name) => { g.you.pool.length = 0; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const o = putIn(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(); } g.you.pool.length = 0; return { o, info }; };
  return { t, g, op, asked, put: (n, z) => putIn(g, n, z), putOp: (n, z) => putIn(op, n, z), settle, cast };
}
const last = a => a[a.length - 1];

console.log('reader: each mode\'s own words');
{
  const modesOf = name => { for (const f of row(name).ir.faces || []) for (const a of f.abilities || []) for (const e of a.effects || []) if (e.op === 'modal') return RD.readModal(JSON.parse(JSON.stringify(e)), a.text); return null; };
  const kind = m => (!m.targets ? 'none' : m.optional ? 'optional' : m.player ? 'player' : 'look');
  const want = {
    'Abrade': 'look look', 'Return to Nature': 'look look look', 'Rakdos Charm': 'player look none', 'Drown in the Loch': 'look look',
    'Hullbreaker Horror': 'look look', 'Ertai Resurrected': 'look look', 'Dawnbringer Cleric': 'none look look', 'Aether Channeler': 'none look none',
    'Callous Bloodmage': 'none none player', 'Glissa Sunslayer': 'none look look', 'Junji, the Midnight Sky': 'none look',
    'Cankerbloom': 'look look none', 'Insidious Fungus': 'look look none', 'Bow of Nylea': 'look look none optional',
  };
  for (const n of Object.keys(want)) { const ms = modesOf(n); check(`${n}: ${want[n]}`, !!ms && ms.map(kind).join(' ') === want[n], ms && ms.map(kind).join(' ')); }
  check('a choice that is not bulleted modes is left unread (Forest has none; "{U} or {R}" lands are read by add_mana)', RD.modeWords('{T}: Add {U} or {R}.', 2) === null);
}

console.log('spells (601.2c)');
{
  const { asked, putOp, cast } = pod(['Abrade'], ['Hill Giant']);
  putOp('Hill Giant');
  const { info } = cast('Abrade');
  check('Abrade with a creature and no artifact on the table: only "3 damage to target creature" is offered', !!info && JSON.stringify(last(asked)) === '[0]', asked);
}
{
  const { asked, putOp, cast, op } = pod(['Abrade'], ['Hill Giant', 'Sol Ring']);
  const giant = putOp('Hill Giant'); putOp('Sol Ring');
  cast('Abrade');
  check('Abrade with a creature and an artifact: both modes are offered', JSON.stringify(last(asked)) === '[0,1]', asked);
  check('…and the mode chosen happens (the Giant takes 3 or the Sol Ring is destroyed)', giant.zone === 'graveyard' || !op.bf.some(o => o.def.name === 'Sol Ring'));
}
{
  const { asked, putOp, cast, op } = pod(['Return to Nature'], ['Sol Ring']);
  const ring = putOp('Sol Ring');
  cast('Return to Nature');
  check('Return to Nature with an artifact, no enchantment and empty graveyards: only "destroy target artifact" is offered, and it does', JSON.stringify(last(asked)) === '[0]' && ring.zone === 'graveyard', { asked, ring: ring.zone });
  void op;
}
{
  const { asked, putOp, cast } = pod(['Return to Nature'], ['Sol Ring', 'Opt']);
  putOp('Sol Ring'); putOp('Opt', 'graveyard');
  cast('Return to Nature');
  check('Return to Nature with an artifact and a card in a graveyard: artifact and graveyard modes, not the enchantment one', JSON.stringify(last(asked)) === '[0,2]', asked);
}
{
  const { asked, cast } = pod(['Rakdos Charm'], []);
  cast('Rakdos Charm');
  check('Rakdos Charm with no artifact: "exile target player\'s graveyard" (a player is always there) and "each creature deals 1 damage" are offered, "destroy target artifact" is not', JSON.stringify(last(asked)) === '[0,2]', asked);
}

console.log('triggered abilities (603.3c)');
{
  const { asked, put, cast, g } = pod(['Hullbreaker Horror', 'Opt', 'Sol Ring'], []);
  put('Hullbreaker Horror'); const ring = put('Sol Ring');
  g.pilot.chooseCreatures = (h, c) => (c.includes(ring) ? [ring] : c.slice(0, 1));
  cast('Opt');
  check('Hullbreaker Horror, you cast a spell and nobody else has one on the stack: only "return target nonland permanent" is offered', asked.length >= 1 && JSON.stringify(asked[0]) === '[1]', asked);
}
{
  const { asked, put, putOp, t, g, op } = pod(['Hullbreaker Horror', 'Opt'], ['Opt'], on => on.slice(0, 1));
  put('Hullbreaker Horror');
  const theirs = putOp('Opt', 'hand'); op.you.pool.push('U'); t.running = true; t.active = op; const i2 = op.castable(theirs, 'hand'); if (i2) op.cast(theirs, i2);
  const mine = put('Opt', 'hand'); g.you.pool.push('U'); const i1 = g.castable(mine, 'hand'); if (i1) g.cast(mine, i1); t.running = false; t.collect();
  check('Hullbreaker Horror with an opponent\'s spell on the stack: both modes are offered', !!i1 && !!i2 && asked.length >= 1 && JSON.stringify(asked[0]) === '[0,1]', { asked, i1: !!i1, i2: !!i2 });
}
{
  const { asked, put, settle } = pod(['Dawnbringer Cleric'], []);
  put('Dawnbringer Cleric'); settle();
  check('Dawnbringer Cleric enters with no enchantment and empty graveyards: only "you gain 2 life" is offered', JSON.stringify(last(asked)) === '[0]', asked);
}
{
  const { asked, put, putOp, settle } = pod(['Dawnbringer Cleric'], ['Opt']);
  putOp('Opt', 'graveyard'); put('Dawnbringer Cleric'); settle();
  check('Dawnbringer Cleric with a card in a graveyard: life and "exile target card from a graveyard" are offered', JSON.stringify(last(asked)) === '[0,2]', asked);
}
{
  const { asked, put, settle } = pod(['Aether Channeler'], []);
  put('Aether Channeler'); settle();
  check('Aether Channeler alone: "return another target nonland permanent" cannot aim at itself, so only the Bird and the card are offered', JSON.stringify(last(asked)) === '[0,2]', asked);
}
{
  const { asked, put, putOp, settle } = pod(['Aether Channeler'], ['Sol Ring']);
  putOp('Sol Ring'); put('Aether Channeler'); settle();
  check('Aether Channeler with another nonland permanent out: all three modes', JSON.stringify(last(asked)) === '[0,1,2]', asked);
}
{
  const { asked, put, settle } = pod(['Callous Bloodmage'], []);
  put('Callous Bloodmage'); settle();
  check('Callous Bloodmage: "exile target player\'s graveyard" targets a player, so all three modes are offered with empty graveyards', JSON.stringify(last(asked)) === '[0,1,2]', asked);
}
{
  const { asked, put, settle, g } = pod(['Ertai Resurrected'], []);
  for (const o of g.bf.slice()) if (g.isCreature(o)) g.move(o, 'exile');
  const log0 = g.log.length; put('Ertai Resurrected'); settle();
  check('Ertai Resurrected enters with no spell on the stack and no other creature or planeswalker: no mode can be chosen, the seat is not asked', asked.length === 0 && g.log.slice(log0).some(l => /no mode has a legal target/.test(l.text || String(l))), { asked });
}
{
  const { asked, put, putOp, settle } = pod(['Ertai Resurrected'], ['Hill Giant']);
  putOp('Hill Giant'); put('Ertai Resurrected'); settle();
  check('Ertai Resurrected with an opponent\'s creature: only "destroy another target creature or planeswalker" is offered', JSON.stringify(last(asked)) === '[1]', asked);
}

console.log('activated abilities (602.2b)');
const act = (p, o) => { const { g, settle } = p; g.you.pool.length = 0; for (let i = 0; i < 6; i++) g.you.pool.push('WUBRG'); const rec = o.def.activated.find(r => (r.a.effects || []).some(e => e.op === 'modal')); const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); settle(); } g.you.pool.length = 0; return !!info; };
for (const name of ['Cankerbloom', 'Insidious Fungus']) {
  const p = pod([name], []);
  const ok = act(p, p.put(name));
  check(`${name} with no artifact and no enchantment: only its third mode is offered`, ok && JSON.stringify(last(p.asked)) === '[2]', { ok, asked: p.asked });
  const q = pod([name], ['Sol Ring']);
  const ring = q.putOp('Sol Ring'); const ok2 = act(q, q.put(name));
  check(`${name} with an opponent's artifact: "destroy target artifact" and the third mode`, ok2 && JSON.stringify(last(q.asked)) === '[0,2]', { ok2, asked: q.asked });
  void ring;
}
{
  const p = pod(['Bow of Nylea'], ['Hill Giant']);
  p.putOp('Hill Giant'); const ok = act(p, p.put('Bow of Nylea'));
  check('Bow of Nylea with a creature without flying out: the counter, the life and "up to four target cards from your graveyard" (needs none) are offered; "2 damage to target creature with flying" is not', ok && JSON.stringify(last(p.asked)) === '[0,2,3]', { ok, asked: p.asked });
}

console.log('the person\'s seat: the menu shows only the modes that can be chosen, numbered as on the card');
{
  const H = require('../engine2/live/human');
  const shown = [];
  const D = { opt: o => ({ name: o.def.name }), ask: (q, done) => { shown.push(q); return done({ modes: [q.options[q.options.length - 1].index] }); } };
  const P = H.makeHumanPilot(D);
  const p = pod(['Cankerbloom'], ['Sol Ring']);
  const ring = p.putOp('Sol Ring');
  p.g.pilot.chooseModes = (gg, e, ctx) => P.chooseModes(gg, e, ctx);
  const ok = act(p, p.put('Cankerbloom'));
  const q = shown.find(x => x.kind === 'modes');
  check('Cankerbloom, an artifact and no enchantment: the menu lists modes 1 and 3 only', ok && !!q && JSON.stringify(q.options.map(o => o.index)) === '[0,2]' && /Destroy target artifact/i.test(q.options[0].text) && /Proliferate/i.test(q.options[1].text), q && q.options);
  check('…and the mode picked from it is the one that happens (proliferate: the Sol Ring stays)', ring.zone === 'battlefield');
}
{
  const H = require('../engine2/live/human');
  const shown = [];
  const D = { opt: o => ({ name: o.def.name }), ask: (q, done) => { shown.push(q); return done({ modes: [0] }); } };
  const P = H.makeHumanPilot(D);
  const p = pod(['Cankerbloom'], ['Sol Ring']);
  const ring = p.putOp('Sol Ring');
  p.g.pilot.chooseModes = (gg, e, ctx) => P.chooseModes(gg, e, ctx);
  p.g.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => { const l = legal ? legal() : c; return l.includes(ring) ? [ring] : l.slice(0, 1); };
  act(p, p.put('Cankerbloom'));
  check('picking "destroy target artifact" from that menu destroys the Sol Ring', ring.zone === 'graveyard', ring.zone);
}

console.log('no mode can be chosen: the spell cannot be cast, the ability cannot be activated (601.2c, 602.2b)');
const pool8 = g => { g.you.pool.length = 0; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); };
for (const [name, target, where] of [['Abrade', 'Hill Giant', 'battlefield'], ['Return to Nature', 'Opt', 'graveyard'], ['Rip Apart', 'Sol Ring', 'battlefield'], ['Hull Breach', 'Sol Ring', 'battlefield']]) {
  const p = pod([name], [target]);
  for (const o of p.g.bf.concat(p.op.bf)) (o.home || p.g).move(o, 'exile');
  const o = p.put(name, 'hand'); pool8(p.g);
  const none = p.g.castable(o, 'hand');
  p.putOp(target, where); pool8(p.g);
  const some = p.g.castable(o, 'hand');
  check(`${name}: not castable while no mode has a target; castable once ${target} is ${where === 'graveyard' ? 'in a graveyard' : 'on the battlefield'}`, !none && !!some, { none: !!none, some: !!some });
}
{
  const p = pod(['Phoenix Down', 'Hill Giant'], []);
  const pd = p.put('Phoenix Down'); const rec = pd.def.activated.find(r => (r.a.effects || []).some(e => e.op === 'modal'));
  pool8(p.g); const none = p.g.activatable(pd, rec);
  p.put('Hill Giant', 'graveyard'); pool8(p.g); const some = p.g.activatable(pd, rec);
  check('Phoenix Down: not activatable with no creature card in your graveyard and no attacker; activatable once Hill Giant (mana value 4) is in your graveyard', !!rec && !none && !!some, { rec: !!rec, none: !!none, some: !!some });
}
{
  const p = pod(['Goblin Cratermaker'], []);
  const gc = p.put('Goblin Cratermaker'); const rec = gc.def.activated.find(r => (r.a.effects || []).some(e => e.op === 'modal'));
  pool8(p.g);
  check('Goblin Cratermaker alone is still activatable: it is itself a creature for "2 damage to target creature"', !!rec && !!p.g.activatable(gc, rec));
}
{
  const p = pod(['Hullbreaker Horror', 'Opt'], []);
  for (const o of p.g.bf.slice()) p.g.move(o, 'exile');
  const o = p.put('Opt', 'hand'); pool8(p.g);
  check('a spell that is not modal is untouched (Opt is castable on an empty table)', !!p.g.castable(o, 'hand'));
}

console.log(`\nmodal legal modes: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
