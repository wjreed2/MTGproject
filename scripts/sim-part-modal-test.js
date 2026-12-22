#!/usr/bin/env node
'use strict';
// Part table test: modal (700.2), engine2/sim/read/modal.js and what reads it (effects.js announce / pickModes / OPS.modal,
// Game#castable escalate, pilot.chooseModes, live/human.js chooseModes). Real cards at a small table; no DB.
// Table: scripts/fixtures/parts/modal.json (reader rows, the cards that must not be modal); cards: modal-cards.json and
// modal-legal.json. The scenarios below play the cards and check what the rules give.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const E = require('../engine2/sim/effects');
const RM = require('../engine2/sim/read/modal');
const TABLE = require('./fixtures/parts/modal.json');
const fx = require('./fixtures/parts/modal-cards.json').cards.concat(require('./fixtures/parts/modal-legal.json').cards);

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: n === 'Forest' ? 30 : 1 })).concat(names.includes('Forest') ? [] : [Object.assign({}, row('Forest'), { qty: 30 })]) });
const defOf = name => sim.loadDeck(deckOf([name])).unique.find(d => d.name === name || d.name.split(' // ')[0] === name);
const modalsOf = d => { const out = []; const w = l => { for (const e of l || []) { if (!e) continue; if (e.op === 'modal') out.push(e); if (e.sub) w(e.sub); if (e.modes && e.modes.options) for (const o of e.modes.options) w(o); } }; for (const a of d.abilities || []) w(a.effects); return out; };

/** A two-seat table. `asked`: every modal choice put to seat 0's pilot (or the opponent's for "an opponent chooses"): {legal,min,max,repeat,against}. */
function pod(mine, theirs, pick) {
  const asked = [];
  const seats = [mine, theirs || []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const g = t.games[0], op = t.games[1];
  for (const h of [g, op]) {
    const ai = h.pilot.chooseModes.bind(h.pilot);
    h.pilot.chooseModes = (gg, e, ctx) => { const M = e.modes; const q = { seat: h === g ? 0 : 1, legal: (M.legal || M.options.map((_, i) => i)).slice(), min: M.min, max: M.max, repeat: !!M.repeat, against: !!M.against }; asked.push(q); return pick ? pick(q, e) : ai(gg, e, ctx); };
  }
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); h.flush(); ob.sick = false; ob.tapped = false; return ob; };
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  const pool = n => { g.you.pool.length = 0; for (let i = 0; i < (n || 8); i++) g.you.pool.push('WUBRG'); };
  const cast = (name, n) => { pool(n); const o = putIn(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(); } g.you.pool.length = 0; return { o, info }; };
  return { t, g, op, asked, put: (n, z) => putIn(g, n, z), putOp: (n, z) => putIn(op, n, z), settle, cast, pool };
}
/** Announce a spell's effects now and resolve them later by hand (to change the table in between). */
function stage(p, name) {
  const { g } = p; const o = p.put(name, 'hand'); g.move(o, 'stack');
  const effs = o.def.statics.flatMap(r => r.a.effects || []);
  const ctx = { src: o, spell: true, abilityText: o.def.statics.map(r => r.a.text || '').join('\n') };
  E.announce(g, effs, ctx);
  return { o, effs, ctx, resolve: () => { const did = E.fizzles(g, ctx) ? 'fizzled' : E.run(g, effs, ctx); p.settle(); return did; } };
}
const fire = (g, o, k, evt) => { const rec = o.def.triggers[k]; g.queue.push({ src: o, rec, evt: evt || {} }); };

// ── 1. the reader on every row of the table ───────────────────────────────────────────────────────────────────
console.log('reader rows (scripts/fixtures/parts/modal.json)');
for (const r of TABLE.reader) {
  const d = defOf(r.card);
  let e = modalsOf(d)[0];
  if (r.inline) {   // the effect's own words, with no ability text: "Choose one — A. — B." written in one line
    const c = JSON.parse(JSON.stringify(e, (k, v) => (k === 'rd' ? undefined : v)));
    c.text = String(c.text || '').replace(/\s*•\s*/g, ' — ').replace(/^(choose one) — —/i, '$1 —');
    if (!/—/.test(c.text)) c.text = 'Choose one — ' + c.modes.options.map((o, i) => RM.wordsOf(e, i)).join(' — ');
    RM.readModal(c, '', d); e = c;
  }
  const rd = (e && e.rd) || {};
  const got = Object.assign({}, rd, { n: rd.modes ? rd.modes.length : undefined });
  const bad = Object.keys(r.expect).filter(k => JSON.stringify(k === 'more' ? Object.fromEntries(Object.keys(r.expect.more).map(j => [j, (got.more || {})[j]])) : got[k]) !== JSON.stringify(r.expect[k]));
  check(`${r.card} [${r.variation}]: ${JSON.stringify(r.expect)}`, !!e && !bad.length, bad.map(k => k + '=' + JSON.stringify(got[k])).join(' '));
}
console.log('sagas and class levels are not modal');
for (const n of TABLE.notModal) { const d = defOf(n); check(`${n}: no modal effect (chapters / levels are abilities of their own)`, modalsOf(d).length === 0 && (d.triggers.length + d.activated.length + d.statics.length) > 0); }

// ── 2. choose one / two / one or both / one or more / up to ─────────────────────────────────────────────────────
console.log('how many modes: the seat is asked for exactly the count the card gives');
{
  const p = pod(['Abrade'], ['Hill Giant', 'Sol Ring']); const giant = p.putOp('Hill Giant'); p.putOp('Sol Ring');
  p.cast('Abrade');
  const q = p.asked[p.asked.length - 1];
  check('Abrade (choose one): asked for 1 of modes [0,1]; the creature mode kills the Hill Giant', q && q.min === 1 && q.max === 1 && JSON.stringify(q.legal) === '[0,1]' && (giant.zone === 'graveyard' || !p.op.bf.some(o => o.def.name === 'Sol Ring')), q);
}
{
  const p = pod(['Boros Charm'], [], () => [0]);
  const life0 = p.op.you.life; p.cast('Boros Charm');
  check('Boros Charm (choose one, mode 1): 4 damage to target player', p.op.you.life === life0 - 4, { was: life0, now: p.op.you.life });
}
{
  const p = pod(['Rakdos Charm'], ['Hill Giant'], () => [2]);
  p.putOp('Hill Giant'); const life0 = p.op.you.life; p.cast('Rakdos Charm');
  check('Rakdos Charm (choose one, mode 3): each creature deals 1 damage to its controller', p.op.you.life === life0 - 1, { was: life0, now: p.op.you.life });
}
{
  const p = pod(['Kolaghan\'s Command'], ['Hill Giant', 'Sol Ring'], () => [3, 2]);
  p.putOp('Sol Ring'); const life0 = p.op.you.life;
  p.cast('Kolaghan\'s Command');
  const q = p.asked[p.asked.length - 1];
  check('Kolaghan\'s Command (choose two): asked for exactly 2; modes 3 and 4 both happen (Sol Ring destroyed, 2 damage)', q && q.min === 2 && q.max === 2 && !p.op.bf.some(o => o.def.name === 'Sol Ring') && p.op.you.life === life0 - 2, { q, life: p.op.you.life });
}
{
  const p = pod(['Cryptic Command'], ['Hill Giant'], () => [2, 3]);
  const giant = p.putOp('Hill Giant'); const hand0 = p.g.you.hand.length;
  p.cast('Cryptic Command');
  check('Cryptic Command (choose two, modes 3 and 4): the opponents\' creatures are tapped and a card is drawn', giant.tapped && p.g.you.hand.length === hand0 + 1, { tapped: giant.tapped, hand: p.g.you.hand.length - hand0 });
}
{
  const p = pod(['Austere Command'], ['Hill Giant', 'Sol Ring'], () => [0, 3]);
  const giant = p.putOp('Hill Giant'); const ring = p.putOp('Sol Ring');
  p.cast('Austere Command');
  check('Austere Command (choose two, modes 1 and 4): artifacts and creatures with mana value 4 or greater are destroyed (Sol Ring, Hill Giant)', ring.zone === 'graveyard' && giant.zone === 'graveyard', { ring: ring.zone, giant: giant.zone });
}
{
  const p = pod(['Crush Contraband'], ['Sol Ring', 'Pacifism'], () => [0, 1]);
  const ring = p.putOp('Sol Ring'); const pac = p.putOp('Pacifism');
  p.cast('Crush Contraband');
  const q = p.asked[p.asked.length - 1];
  check('Crush Contraband (choose one or both): asked for 1 to 2; both chosen, the artifact and the enchantment are exiled', q && q.min === 1 && q.max === 2 && ring.zone === 'exile' && pac.zone === 'exile', { q, ring: ring.zone, pac: pac.zone });
}
{
  const p = pod(['Deafening Clarion'], ['Hill Giant'], () => [0]);
  const giant = p.putOp('Hill Giant');
  p.cast('Deafening Clarion');
  const q = p.asked[p.asked.length - 1];
  check('Deafening Clarion (choose one or both): one chosen, 3 damage to each creature only', q && q.min === 1 && q.max === 2 && giant.zone === 'graveyard', { q, giant: giant.zone });
}
{
  const p = pod(['Artistic Refusal'], [], q => [q.legal[q.legal.length - 1]]);
  p.cast('Artistic Refusal');
  const q = p.asked[p.asked.length - 1];
  check('Artistic Refusal (choose one or both) with no spell to counter: only the draw mode is offered (1 to 1)', q && JSON.stringify(q.legal) === '[1]' && q.max === 1, q);
}
{
  const p = pod(['Farewell'], ['Hill Giant', 'Sol Ring', 'Pacifism'], () => [0, 1]);
  const giant = p.putOp('Hill Giant'); const ring = p.putOp('Sol Ring'); const pac = p.putOp('Pacifism');
  p.cast('Farewell');
  const q = p.asked[p.asked.length - 1];
  check('Farewell (choose one or more): asked for 1 to 4; artifacts and creatures exiled, the enchantment stays', q && q.min === 1 && q.max === 4 && giant.zone === 'exile' && ring.zone === 'exile' && pac.zone === 'battlefield', { q, giant: giant.zone, ring: ring.zone, pac: pac.zone });
}
{
  const p = pod(['Casualties of War'], ['Hill Giant', 'Sol Ring'], q => q.legal);
  p.putOp('Hill Giant'); p.putOp('Sol Ring');
  p.cast('Casualties of War');
  const q = p.asked[p.asked.length - 1];
  check('Casualties of War (choose one or more): only the modes with a target on the table are offered (artifact, creature), and at most that many', q && q.min === 1 && q.max === 2 && JSON.stringify(q.legal) === '[0,1]' && !p.op.bf.some(o => o.def.name === 'Sol Ring' || o.def.name === 'Hill Giant'), q);
}
{
  const p = pod(['Sublime Epiphany', 'Hill Giant'], [], () => [4]);
  p.put('Hill Giant'); const hand0 = p.g.you.hand.length;
  p.cast('Sublime Epiphany', 10);
  const q = p.asked[p.asked.length - 1];
  check('Sublime Epiphany (choose one or more): the counter modes (no spell or ability on the stack) are not offered; "target player draws a card" draws', q && q.min === 1 && q.legal.includes(4) && !q.legal.includes(0) && !q.legal.includes(1) && p.g.you.hand.length === hand0 + 1, { q, drew: p.g.you.hand.length - hand0 });
}
for (const name of ['Ertai Resurrected', 'Sawblade Slinger', 'Dreamshackle Geist']) {
  const p = pod([name], ['Hill Giant', 'Sol Ring'], () => []);
  p.putOp('Hill Giant'); p.putOp('Sol Ring');
  const o = p.put(name); const k = o.def.triggers.findIndex(r => (r.a.effects || []).some(e => e.op === 'modal'));
  if (k >= 0) { fire(p.g, o, k, {}); p.settle(); }
  const q = p.asked.filter(x => x.seat === 0).pop();
  check(`${name} (choose up to one): asked with min 0; choosing none is legal and nothing happens`, !!q && q.min === 0 && q.max === 1 && p.op.bf.some(x => x.def.name === 'Hill Giant'), q);
}
{
  // any number: Rankle's combat damage trigger, through the chooser
  const d = defOf('Rankle, Master of Pranks'); const e = modalsOf(d)[0];
  const p = pod(['Rankle, Master of Pranks'], ['Hill Giant'], () => []);
  const o = p.put('Rankle, Master of Pranks');
  const picks = E.pickModes(p.g, e, { src: o, abilityText: o.def.triggers.find(r => (r.a.effects || []).some(x => x.op === 'modal')).a.text });
  const q = p.asked.pop();
  check('Rankle, Master of Pranks (choose any number): asked for 0 to 3; none is a legal answer', q && q.min === 0 && q.max === 3 && picks.length === 0, { q, picks });
  const p2 = pod(['Rankle and Torbran'], [], q2 => q2.legal);
  const o2 = p2.put('Rankle and Torbran'); const e2 = modalsOf(o2.def)[0];
  const picks2 = E.pickModes(p2.g, e2, { src: o2, abilityText: o2.def.triggers.find(r => (r.a.effects || []).some(x => x.op === 'modal')).a.text });
  check('Rankle and Torbran (choose any number): all three may be chosen', JSON.stringify(picks2) === '[0,1,2]', picks2);
}
{
  // "If this spell was kicked, choose any number instead"
  const d = defOf('Inscription of Abundance'); const e = modalsOf(d)[0];
  const p = pod(['Inscription of Abundance'], [], q => q.legal);
  const o = p.put('Inscription of Abundance', 'hand');
  const c1 = E.modeCount(p.g, e, { src: o, spell: true });
  o.kicked = 1;
  const c2 = E.modeCount(p.g, e, { src: o, spell: true, kicked: 1 });
  check('Inscription of Abundance: one mode unkicked; any number (0 to 3) kicked', c1.min === 1 && c1.max === 1 && c2.max === 3 && c2.min === 0, { c1, c2 });
}

// ── 3. choose one that hasn't been chosen ───────────────────────────────────────────────────────────────────────
console.log('"choose one that hasn\'t been chosen" (this object) and "... this turn"');
{
  const p = pod(['Demonic Pact'], [], q => [q.legal[0]]);
  const o = p.put('Demonic Pact');
  const offered = [];
  for (let i = 0; i < 3; i++) { fire(p.g, o, 0, {}); p.settle(); offered.push(p.asked.filter(x => x.seat === 0).pop().legal); p.g.turnKey = 'y' + (2 + i); if (p.t.turnId) p.t._turnN = (p.t._turnN || 0) + 1; }
  check('Demonic Pact: each upkeep offers only the modes not chosen before (4, then 3, then 2: "you lose the game" is left for last)', offered.length === 3 && offered[0].length >= 3 && offered[1].length === offered[0].length - 1 && offered[2].length === offered[1].length - 1, offered);
  p.g.move(o, 'exile'); p.g.move(o, 'battlefield'); p.g.flush();
  fire(p.g, o, 0, {}); p.settle();
  check('…a new object (it left and came back, 400.7) starts again with every mode', p.asked.filter(x => x.seat === 0).pop().legal.length >= offered[0].length, p.asked[p.asked.length - 1]);
}
for (const name of ['Captive Audience', 'Three Bowls of Porridge', 'Gandalf the Grey']) {
  const d = defOf(name); const e = modalsOf(d)[0];
  const p = pod([name, 'Hill Giant'], ['Hill Giant'], q => [q.legal[q.legal.length - 1]]);
  p.put('Hill Giant'); p.putOp('Hill Giant');
  const o = p.put(name);
  const ab = d.triggers.concat(d.activated).find(r => (r.a.effects || []).some(x => x === e || (x.modes && x === e)));
  const ctx1 = { src: o, abilityText: ab ? ab.a.text : '' };
  const a = E.pickModes(p.g, e, ctx1), b = E.pickModes(p.g, e, { src: o, abilityText: ctx1.abilityText });
  check(`${name}: the mode chosen once is not offered again for this object`, a.length === 1 && b.length === 1 && a[0] !== b[0] && !p.asked[p.asked.length - 1].legal.includes(a[0]), { a, b });
}
for (const name of ['Monument to Endurance', 'Gala Greeters', 'Breeches, Eager Pillager']) {
  const d = defOf(name); const e = modalsOf(d)[0];
  const p = pod([name], [], q => [q.legal[0]]);
  const o = p.put(name);
  const ab = d.triggers.find(r => (r.a.effects || []).includes(e));
  const tx = ab ? ab.a.text : '';
  const a = E.pickModes(p.g, e, { src: o, abilityText: tx });
  const b = E.pickModes(p.g, e, { src: o, abilityText: tx });
  const tid = p.t.turnId; p.t.turnId = () => 'next-turn';
  const c = E.pickModes(p.g, e, { src: o, abilityText: tx });
  p.t.turnId = tid;
  check(`${name}: not the same mode twice in a turn; the next turn every mode again`, a[0] !== b[0] && c[0] === a[0], { a, b, c });
}

// ── 4. who chooses ──────────────────────────────────────────────────────────────────────────────────────────────
console.log('an opponent chooses; at random');
{
  const p = pod(['Library of Lat-Nam'], []);
  const hand0 = p.g.you.hand.length;
  p.cast('Library of Lat-Nam');
  const q = p.asked.filter(x => x.against).pop();
  check('Library of Lat-Nam: the opponent\'s seat is asked (not the caster\'s), for one mode of the caster\'s spell', !!q && q.seat === 1 && q.min === 1 && q.max === 1 && !p.asked.some(x => x.seat === 0), p.asked);
  check('…the AI opponent picks the mode worth least to the caster (the delayed draw over the tutor, or the tutor)', p.g.you.hand.length >= hand0, p.g.you.hand.length - hand0);
}
{
  const p = pod(['Fatal Lore'], ['Hill Giant'], q => [1]);
  p.putOp('Hill Giant');
  const st = stage(p, 'Fatal Lore');
  check('Fatal Lore: "that player" is the opponent who chose', st.ctx.modeChooser && st.ctx.modeChooser.game === p.op, !!st.ctx.modeChooser);
  const hand0 = p.op.you.hand.length; st.resolve();
  check('…"That player draws up to three cards": the opponent who chose draws (the destroy half is the destroy reader\'s tail: "that player controls")', p.op.you.hand.length === hand0 + 3, p.op.you.hand.length - hand0);
}
{
  const p = pod(['Misfortune'], ['Hill Giant'], q => [0]);
  p.putOp('Hill Giant'); const st = stage(p, 'Misfortune');
  check('Misfortune: chosen by the opponent (against), "that player" is that opponent', p.asked.some(x => x.against && x.seat === 1) && st.ctx.modeChooser && st.ctx.modeChooser.game === p.op);
}
for (const name of ['Summon: Magus Sisters', 'Cult of Skaro', 'Umaro, Raging Yeti']) {
  const d = defOf(name); const e = modalsOf(d)[0];
  const p = pod([name, 'Hill Giant'], ['Hill Giant']);
  p.put('Hill Giant'); p.putOp('Hill Giant');
  const o = p.put(name); const ab = d.triggers.find(r => (r.a.effects || []).includes(e));
  const n0 = p.asked.length;
  const picks = E.pickModes(p.g, e, { src: o, abilityText: ab ? ab.a.text : '' });
  check(`${name} (choose one at random): no seat is asked; one mode of the ${e.modes.options.length}`, p.asked.length === n0 && picks.length === 1 && picks[0] >= 0 && picks[0] < e.modes.options.length, picks);
}

// ── 5. chosen as cast / as the trigger goes on the stack, never changed (700.2a) ─────────────────────────────────
console.log('modes chosen once, as it is put on the stack (700.2a), and kept');
{
  const p = pod(['Kolaghan\'s Command'], ['Hill Giant', 'Sol Ring'], () => [2, 3]);
  const ring = p.putOp('Sol Ring');
  const st = stage(p, 'Kolaghan\'s Command');
  const n = p.asked.length; const picks = st.ctx.modePicks && [...st.ctx.modePicks.values()][0];
  const giant = p.putOp('Hill Giant');     // the table changes before it resolves
  st.resolve();
  check('Kolaghan\'s Command: modes 3 and 4 chosen on announcement; not asked again on resolution', JSON.stringify(picks) === '[2,3]' && p.asked.length === n && n === 1 && ring.zone === 'graveyard', { picks, asked: p.asked.length });
  void giant;
}
{
  for (const name of ['Gala Greeters', 'Monument to Endurance', 'Hullbreaker Horror']) {
    const p = pod([name, 'Hill Giant'], ['Hill Giant'], q => [q.legal[0]]);
    p.putOp('Hill Giant');
    const o = p.put(name); p.settle();
    const k = o.def.triggers.findIndex(r => (r.a.effects || []).some(e => e.op === 'modal'));
    const seen = [];
    const m0 = E.OPS.modal; E.OPS.modal = function (g, e, ctx) { if (!ctx.announcing) seen.push(!!(ctx.modePicks && ctx.modePicks.has(e))); return m0.apply(this, arguments); };
    const n0 = p.asked.length;
    try { fire(p.g, o, k, { obj: p.put('Hill Giant') }); p.settle(); } finally { E.OPS.modal = m0; }
    check(`${name}'s trigger: its mode is chosen as it goes on the stack (603.3c), not as it resolves`, seen.length >= 1 && seen.every(Boolean) && p.asked.length > n0, { seen, asked: p.asked.length - n0 });
  }
}

// ── 6. the same mode more than once, only where the card says so (700.2d) ─────────────────────────────────────────
console.log('the same mode more than once');
{
  const p = pod(['Fiery Confluence'], [], () => [1, 1, 1]);
  const life0 = p.op.you.life; p.cast('Fiery Confluence');
  check('Fiery Confluence: mode 2 three times: 6 damage to each opponent', p.op.you.life === life0 - 6, { was: life0, now: p.op.you.life });
}
{
  const p = pod(['Mystic Confluence'], [], () => [2, 2, 2]);
  const hand0 = p.g.you.hand.length; p.cast('Mystic Confluence', 10);
  check('Mystic Confluence: "draw a card" three times draws three', p.g.you.hand.length === hand0 + 3, p.g.you.hand.length - hand0);
}
{
  const p = pod(['Planewide Celebration'], [], () => [3, 3, 3, 3]);
  const life0 = p.g.you.life; p.cast('Planewide Celebration', 10);
  check('Planewide Celebration (choose four, the same mode more than once): "you gain 4 life" four times is 16 life', p.g.you.life === life0 + 16, p.g.you.life - life0);
}
{
  const p = pod(['Cryptic Command'], ['Hill Giant'], () => [3, 3]);
  p.putOp('Hill Giant');
  const st = stage(p, 'Cryptic Command');
  const picks = [...st.ctx.modePicks.values()][0];
  check('Cryptic Command (no "same mode" sentence): asking for mode 4 twice gives two different modes', picks.length === 2 && picks[0] !== picks[1], picks);
}
{
  const p = pod(['Fiery Confluence'], ['Hill Giant', 'Sol Ring', 'Serra Angel'], () => [2, 2]);
  p.putOp('Sol Ring'); p.putOp('Hill Giant');
  const st = stage(p, 'Fiery Confluence');
  const lists = [...st.ctx.modeLists.values()][0];
  check('Fiery Confluence with "destroy target artifact" twice: each instance is its own effect with a target of its own', lists.length === 3 || lists.length === 2 && lists[0] !== lists[1], lists && lists.length);
}

// ── 7. costs with the cast: escalate, entwine, spree ──────────────────────────────────────────────────────────────
console.log('escalate, entwine, spree: paid as it is cast');
{
  const p = pod(['Collective Defiance'], ['Hill Giant', 'Serra Angel'], q => q.legal);
  p.putOp('Hill Giant'); p.putOp('Serra Angel');
  p.pool(10); const o = p.put('Collective Defiance', 'hand');
  const info = p.g.castable(o, 'hand');
  check('Collective Defiance (escalate {1}): the AI pays for its extra modes: cost 1RR + {1} each', !!info && info.escalate >= 1 && info.cost.generic >= 1 + info.escalate, info && { esc: info.escalate, cost: info.cost });
  if (info) { p.g.cast(o, info); p.settle(); }
  const q = p.asked[p.asked.length - 1];
  check('…and chooses exactly 1 + escalate modes', q && q.min === 1 + info.escalate && q.max === 1 + info.escalate, q);
}
{
  const p = pod(['Collective Brutality', 'Opt', 'Lightning Bolt', 'Divination', 'Island'], ['Hill Giant'], q => q.legal.slice(0, q.max));
  p.putOp('Hill Giant');
  for (const n of ['Opt', 'Lightning Bolt', 'Divination', 'Island']) p.put(n, 'hand');
  p.pool(4); const o = p.put('Collective Brutality', 'hand');
  const info = p.g.castable(o, 'hand');
  const hand0 = p.g.you.hand.length;
  if (info) { p.g.cast(o, info); p.settle(); }
  check('Collective Brutality (escalate: discard a card): one card discarded per extra mode', !!info && info.escalate >= 1 && p.g.you.hand.length === hand0 - 1 - info.escalate, info && { esc: info.escalate, handLost: hand0 - p.g.you.hand.length });
  const p2 = pod(['Collective Brutality'], []);
  p2.pool(4); const o2 = p2.put('Collective Brutality', 'hand'); const i2 = p2.g.castable(o2, 'hand');
  check('…with no other card in hand it is cast for one mode (escalate 0), not refused', !!i2 && i2.escalate === 0, i2 && i2.escalate);
}
{
  const p = pod(['Collective Resistance', 'Collective Effort'], ['Sol Ring', 'Pacifism'], q => q.legal.slice(0, q.max));
  p.putOp('Sol Ring');
  p.pool(8); const o = p.put('Collective Resistance', 'hand'); const info = p.g.castable(o, 'hand');
  check('Collective Resistance (escalate {G}): castable, escalate counted', !!info && info.escalate >= 0, info && info.escalate);
  const o2 = p.put('Collective Effort', 'hand'); p.pool(8); const i2 = p.g.castable(o2, 'hand');
  check('Collective Effort (escalate: tap an untapped creature you control): castable', !!i2, !!i2);
}
for (const name of ['Tooth and Nail', 'Savage Beating', 'Kaya\'s Guile']) {
  const d = defOf(name); const e = modalsOf(d)[0];
  const p = pod([name], []);
  const o = p.put(name, 'hand'); o.entwined = true;
  const picks = E.pickModes(p.g, e, { src: o, spell: true });
  check(`${name} entwined: every mode, in printed order, no seat asked`, JSON.stringify(picks) === JSON.stringify(e.modes.options.map((_, i) => i)) && p.asked.length === 0, picks);
}
for (const name of ['Three Steps Ahead', 'Requisition Raid', 'Explosive Derailment']) {
  const d = defOf(name); const e = modalsOf(d)[0];
  const p = pod([name], []);
  const o = p.put(name, 'hand'); o.spreePicks = [e.modes.options.length - 1, 0];
  const picks = E.pickModes(p.g, e, { src: o, spell: true });
  check(`${name} (spree): the modes paid for as it was cast, in printed order; no seat asked again`, JSON.stringify(picks) === JSON.stringify([0, e.modes.options.length - 1]) && p.asked.length === 0, picks);
}
{
  const d = defOf('Jeska\'s Will'); const e = modalsOf(d)[0];
  const p = pod(['Jeska\'s Will'], []);
  const o = p.put('Jeska\'s Will', 'hand');
  const c0 = E.modeCount(p.g, e, { src: o, spell: true });
  const cmd = p.g.you.command.find(x => x.def.name === 'Grizzly Bears'); if (cmd) { p.g.move(cmd, 'battlefield'); p.g.flush(); }
  const c1 = E.modeCount(p.g, e, { src: o, spell: true });
  check('Jeska\'s Will: one mode; one or both while you control a commander as you cast it', c0.max === 1 && c1.max === 2 && c1.min === 1 && c1.free, { c0, c1 });
}

// ── 8. targets per mode, an illegal target, printed order, copies ─────────────────────────────────────────────────
console.log('targets of each mode on announcement; an illegal target; printed order; a copy keeps its modes');
{
  const p = pod(['Kolaghan\'s Command'], ['Hill Giant', 'Sol Ring'], () => [2, 3]);
  const ring = p.putOp('Sol Ring'); const giant = p.putOp('Hill Giant');
  p.g.pilot.chooseAnyTarget = () => ({ obj: giant });
  const st = stage(p, 'Kolaghan\'s Command');
  const picked = [...(st.ctx.picked || new Map()).values()].flat().map(x => (x && (x.obj || x).def ? (x.obj || x).def.name : x && x.opp ? 'opponent' : String(x)));
  check('Kolaghan\'s Command: both modes\' targets are chosen on announcement (the Sol Ring and a damage target)', picked.includes('Sol Ring') && picked.length >= 2, picked);
  p.op.move(ring, 'exile');      // the artifact mode's target is gone
  const life0 = p.op.you.life;
  const r = st.resolve();
  check('…the Sol Ring leaves before it resolves: that mode does nothing, the damage mode still happens (not fizzled, 608.2b)', r !== 'fizzled' && (giant.damage >= 2 || giant.zone === 'graveyard' || p.op.you.life === life0 - 2), { r, dmg: giant.damage, life: p.op.you.life - life0 });
}
{
  const p = pod(['Kolaghan\'s Command'], ['Hill Giant', 'Sol Ring'], () => [3, 2]);
  const ring = p.putOp('Sol Ring');
  const order = [];
  const ops0 = { destroy: E.OPS.destroy, damage: E.OPS.damage };
  E.OPS.destroy = function (g, e, ctx) { if (!ctx.announcing) order.push('destroy'); return ops0.destroy.apply(this, arguments); };
  E.OPS.damage = function (g, e, ctx) { if (!ctx.announcing) order.push('damage'); return ops0.damage.apply(this, arguments); };
  try { const st = stage(p, 'Kolaghan\'s Command'); st.resolve(); } finally { Object.assign(E.OPS, ops0); }
  check('Kolaghan\'s Command, modes picked as [4, 3]: they resolve in printed order (destroy, then damage)', order.indexOf('destroy') >= 0 && order.indexOf('destroy') < order.indexOf('damage') && ring.zone === 'graveyard', order);
}
{
  const p = pod(['Boros Charm', 'Twincast'], [], () => [0]);
  const st = stage(p, 'Boros Charm');
  const life0 = p.op.you.life;
  const cast = p.put('Twincast', 'hand'); p.pool(8);
  const item = { kind: 'spell', g: p.g, obj: st.o, label: 'Boros Charm', ctx: st.ctx, effs: st.effs, resolve: () => st.resolve() };
  p.t.stack.push(item);
  const n0 = p.asked.length;
  const info = p.g.castable(cast, 'hand');
  if (info) { p.g.cast(cast, info, { aim: item }); p.settle(); }
  check('Boros Charm copied by Twincast: the copy keeps mode 1 (707.10), nobody is asked again, and both deal 4 to the opponent', !!info && p.asked.length === n0 && p.op.you.life === life0 - 8, { info: !!info, asked: p.asked.length - n0, life: p.op.you.life - life0 });
}

// ── 9. choices that are not modes; tails ───────────────────────────────────────────────────────────────────────
console.log('"A or B" choices: chosen as they resolve; tails');
{
  const p = pod(['Tireless Provisioner'], []);
  const o = p.put('Tireless Provisioner');
  const n0 = p.asked.length;
  p.t.running = true; fire(p.g, o, 0, { obj: o }); p.t.settle && p.t.settle();
  const item = p.t.stack[p.t.stack.length - 1];
  const onStack = item && item.ctx && item.ctx.modePicks ? [...item.ctx.modePicks.values()] : [];
  check('Tireless Provisioner: "a Food token or a Treasure token" is not chosen as the trigger goes on the stack', p.asked.length === n0 && onStack.length === 0, { asked: p.asked.length - n0, onStack });
  p.t.running = false; p.settle();
  check('…it is chosen as it resolves (one token, a Food or a Treasure)', p.g.bf.filter(x => x.isToken).length === 1, p.g.bf.filter(x => x.isToken).map(x => x.def.name));
}
{
  // Derevi: "you may tap or untap target permanent": the target as it goes on the stack, tap or untap on resolution
  const p = pod(['Derevi, Empyrial Tactician'], ['Hill Giant'], q => [1]);
  const giant = p.putOp('Hill Giant');
  const o = p.put('Derevi, Empyrial Tactician'); p.settle(); giant.tapped = true; p.asked.length = 0;
  const k = o.def.triggers.findIndex(r => (r.a.effects || []).some(e => e.op === 'modal'));
  p.g.pilot.chooseEnemyTargets = (gg, c) => (c.includes(giant) ? [giant] : c.slice(0, 1));
  fire(p.g, o, k, { obj: o }); p.settle();
  const q = p.asked.filter(x => x.seat === 0);
  check('Derevi: tap or untap is asked as it resolves (once), and untaps the tapped target', q.length === 1 && !giant.tapped, { asked: q.length, tapped: giant.tapped });
}
for (const name of ['Cinder Pyromancer', 'Nullify']) { const d = defOf(name); const e = modalsOf(d)[0]; check(`${name}: "target X or Y" is one target chosen as it is put on the stack (form target)`, e.rd.form === 'target' && e.rd.at === 'cast'); }
for (const name of ['Season of Weaving', 'Season of Gathering', 'Season of the Burrow']) {
  const d = defOf(name); const e = modalsOf(d)[0];
  const p = pod([name, 'Hill Giant'], ['Hill Giant', 'Sol Ring'], q => [q.legal[0]]);
  p.put('Hill Giant'); p.putOp('Hill Giant'); p.putOp('Sol Ring');
  const o = p.put(name, 'hand');
  const picks = E.pickModes(p.g, e, { src: o, spell: true });
  const spent = picks.reduce((k, i) => k + e.rd.paw[i], 0);
  check(`${name}: modes picked one at a time until five {P} are spent (the same mode again allowed), never more`, spent === 5 && picks.length === 5 && p.asked.every(q => q.max === 1), { picks, spent });
}
{
  const p = pod(['Pick Your Poison'], ['Hill Giant'], q => q.legal);
  p.putOp('Hill Giant');
  const o = p.put('Pick Your Poison', 'hand'); p.pool(8);
  const info = p.g.castable(o, 'hand'); if (info) { p.g.cast(o, info); p.settle(); }
  // T326: read now ("[1] …", "[2] …", "[4] …" costs, total exactly 4): the person picks one mode at a time, no gap
  const gap = [...p.g.skips.entries()].some(([k, v]) => /Pick Your Poison/.test(k) && [...v].some(r => /modal wording not read/.test(r)));
  check('Pick Your Poison ("modes that total exactly 4"): read, no gap; modes asked one at a time', !gap && p.asked.length > 0 && p.asked.every(q => q.max === 1), { gap, asked: p.asked.length });
}
// The card lock's owner decks (card-lock-proven.json): each card's modes played by name, end to end.
{
  // Requisition Raid (spree): cast with every mode paid; the artifact and the enchantment are destroyed
  const p = pod(['Requisition Raid'], ['Sol Ring', 'Glorious Anthem', 'Hill Giant']);
  const ring = p.putOp('Sol Ring'), anthem = p.putOp('Glorious Anthem');
  const o = p.put('Requisition Raid', 'hand'); p.pool(10);
  p.g.pilot.chooseSpree = (gg, ob, e) => ({ picks: [0, 1], cost: { generic: 2, pips: [] } });
  const info = p.g.castable(o, 'hand'); if (info) { p.pool(10); p.g.cast(o, info); p.settle(); }
  check('Requisition Raid (spree +{1} +{1}): target artifact and target enchantment destroyed', !!info && !p.op.bf.includes(ring) && !p.op.bf.includes(anthem), { info: !!info, ring: p.op.bf.includes(ring), anthem: p.op.bf.includes(anthem) });
}
{
  // Smuggler's Surprise (spree): the hexproof-and-indestructible mode on a creature with power 4 or greater
  const p = pod(['Smuggler\'s Surprise', 'Craterhoof Behemoth'], ['Hill Giant']);
  const hoof = p.put('Craterhoof Behemoth'); p.settle();
  const o = p.put('Smuggler\'s Surprise', 'hand'); p.pool(10);
  p.g.pilot.chooseSpree = () => ({ picks: [2], cost: { generic: 1, pips: [] } });
  const info = p.g.castable(o, 'hand'); if (info) { p.pool(10); p.g.cast(o, info); p.settle(); }
  const kw = k => p.g.hasKw(hoof, k);
  check('Smuggler\'s Surprise (spree +{1}): creatures with power 4 or greater gain hexproof and indestructible', !!info && kw('hexproof') && kw('indestructible'), { info: !!info });
}
{
  // Merrow Reejerey: "you may tap or untap target permanent" whenever you cast a Merfolk spell: chosen as it resolves
  const p = pod(['Merrow Reejerey'], ['Hill Giant'], q => [0]);
  const giant = p.putOp('Hill Giant');
  const o = p.put('Merrow Reejerey'); p.settle(); p.asked.length = 0;
  const k = o.def.triggers.findIndex(r => (r.a.effects || []).some(e => e.op === 'modal'));
  p.g.pilot.chooseEnemyTargets = (gg, c) => (c.includes(giant) ? [giant] : c.slice(0, 1));
  fire(p.g, o, k, {}); p.settle();
  check('Merrow Reejerey: tap or untap asked as it resolves, and taps the untapped target', p.asked.filter(x => x.seat === 0).length === 1 && giant.tapped, { tapped: giant.tapped });
}
// ── 9b. "Each mode must target a different player" (P43b): three seats, each chosen mode's player is another seat ────
/** A three-seat table (seat 0 the caster; seats 1, 2 opponents with a Hill Giant and three cards in hand each). */
function pod3(name, all) {
  const seats = [[name], ['Hill Giant'], ['Hill Giant']].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0]; const g = t.games[0];
  for (const x of t.games.slice(1)) { const c = x.you.library.find(y => y.def.name === 'Hill Giant'); x.move(c, 'battlefield'); for (let i = 0; i < 3; i++) x.move(x.you.library[0], 'hand'); x.flush(); }
  if (all) g.pilot.chooseModes = (gg, e) => (e.modes.legal || []).slice(0, e.modes.max);
  const o = g.you.library.find(x => x.def.name === name); g.move(o, 'battlefield'); g.flush(); o.sick = false;
  const k = o.def.triggers.findIndex(r => (r.a.effects || []).some(e => e.op === 'modal'));
  const e = o.def.triggers[k].a.effects.find(x => x.op === 'modal');
  // announce as the trigger goes on the stack: the players each mode targets
  const ctx = { src: o, trigger: true, rec: o.def.triggers[k], abilityText: o.def.triggers[k].a.text || '', evt: {} };
  E.announce(g, o.def.triggers[k].a.effects, ctx);
  const seatOf = pk => (!pk ? null : pk.self ? 0 : t.games.indexOf(pk.opp.game));
  const perMode = (ctx.modeLists.get(e) || []).map(l => [...new Set(l.map(x => ctx.tpPick && ctx.tpPick.get(x)).filter(Boolean).map(seatOf))]);
  return { t, g, o, e, ctx, picks: ctx.modePicks.get(e), perMode, resolve: () => { E.run(g, o.def.triggers[k].a.effects, ctx); for (const x of t.games) x.flush(); t.settle(); } };
}
console.log('"each mode must target a different player": the reader, and three seats');
for (const [name, n] of [['Balor', 3], ['Vindictive Lich', 3], ['Shadrix Silverquill', 3], ['Donnie & April, Adorkable Duo', 2], ['Casey & Raph, Hotheads', 2], ['Mikey & Mona, Mutant Sitters', 2], ['Splinter & Leo, Father & Son', 2]]) {
  const d = defOf(name); const e = modalsOf(d)[0];
  check(`${name}: read (modes, diffPlayer), not unread`, e.rd.form === 'modes' && e.rd.diffPlayer === true && e.rd.modes.length === n && !RM.blocked(e), e.rd.unread || e.rd.form);
}
{
  const d = defOf('Shadrix Silverquill'); const e = modalsOf(d)[0];
  check('Shadrix Silverquill: "you may choose two" = none or exactly two (rd.may, min 2 max 2)', e.rd.may === true && e.rd.min === 2 && e.rd.max === 2, e.rd);
}
{
  // two opponents: Balor's / Vindictive Lich's modes target opponents only, so at most two modes, each a different opponent
  for (const name of ['Balor', 'Vindictive Lich']) {
    const p = pod3(name, true);
    const seats = p.perMode.map(s => s[0]);
    check(`${name} (opponents only, two opponents): two modes chosen, never three; each targets a different opponent (seats ${JSON.stringify(seats)})`, p.picks.length === 2 && seats.length === 2 && new Set(seats).size === 2 && !seats.includes(0) && p.perMode.every(s => s.length === 1), { picks: p.picks, perMode: p.perMode });
  }
  // Vindictive Lich resolved: modes 1 and 2: one opponent sacrifices the Giant, the OTHER discards two; the caster is untouched
  const p = pod3('Vindictive Lich', true); const [s1, s2] = p.perMode.map(s => s[0]);
  const h1 = p.t.games[s2].you.hand.length; p.resolve();
  check(`Vindictive Lich resolves: seat ${s1} sacrifices its Hill Giant, seat ${s2} discards two (hand ${h1} -> ${p.t.games[s2].you.hand.length}); seat ${s2}'s Giant stays, seat ${s1}'s hand stays`, !p.t.games[s1].bf.some(o => o.def.name === 'Hill Giant') && p.t.games[s2].bf.some(o => o.def.name === 'Hill Giant') && p.t.games[s2].you.hand.length === h1 - 2 && p.t.games[s1].you.hand.length === 3 && p.g.you.life === 40);
}
for (const name of ['Shadrix Silverquill', 'Donnie & April, Adorkable Duo', 'Casey & Raph, Hotheads', 'Mikey & Mona, Mutant Sitters']) {
  // "target player": you are one of the players; every chosen mode targets another one
  const p = pod3(name, true); const seats = p.perMode.map(s => s[0]);
  check(`${name} (target player, three seats): modes ${JSON.stringify(p.picks.map(i => i + 1))} target seats ${JSON.stringify(seats)}: all different`, p.picks.length >= 2 && seats.length === p.picks.length && new Set(seats).size === seats.length && p.perMode.every(s => s.length === 1), p.perMode);
}
{
  // Shadrix resolved: three different seats get the token / the draw and life loss
  const p = pod3('Shadrix Silverquill', true); const seats = p.perMode.map(s => s[0]);
  const life = p.t.games.map(x => x.you.life), hand = p.t.games.map(x => x.you.hand.length);
  p.resolve();
  const tok = p.t.games.map(x => x.bf.filter(o => o.def.name === 'Inkling').length);
  check(`Shadrix Silverquill resolves (modes 1, 2): seat ${seats[0]} gets the Inkling, seat ${seats[1]} draws one and loses 1 life; the third seat nothing`, tok[seats[0]] === 1 && tok.reduce((a, b) => a + b, 0) === 1 && p.t.games[seats[1]].you.hand.length === hand[seats[1]] + 1 && p.t.games[seats[1]].you.life === life[seats[1]] - 1 && p.t.games.every((x, i) => i === seats[1] || x.you.life === life[i]), { tok, seats });
}
{
  // the person's seat: the player prompt for the second mode does not offer the player the first mode targets
  const seen = [];
  const p = (() => { const seats = [['Donnie & April, Adorkable Duo'], ['Hill Giant'], ['Hill Giant']].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
    const t = new Table(seats, { rng: sim.mulberry32(5) }); for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; } t.active = t.games[0]; return { t, g: t.games[0] }; })();
  p.g.pilot.chooseModes = () => [0, 1];
  p.g.pilot.chooseTargetPlayer = (gg, ctx, e, hint) => { const ex = (hint && hint.exclude) || []; seen.push(ex.map(x => (x.self ? 0 : p.t.games.indexOf(x.opp.game)))); return ex.some(x => x.self) ? { opp: gg.livingOpps()[0] } : { self: true }; };
  // its enters trigger goes on the stack as it enters (announced then: 603.3c)
  const o = p.g.you.library.find(x => x.def.name === 'Donnie & April, Adorkable Duo'); p.g.move(o, 'battlefield'); p.g.flush(); p.t.settle();
  check('Donnie & April on the person\'s seat: asked for mode 1\'s player with nothing excluded, then mode 2\'s with that player (you) excluded', JSON.stringify(seen) === '[[],[0]]', seen);
}
{
  const LOCK = require('./playtest-card-lock.js');
  const tail = defOf('Gnostro, Voice of the Crags'), plain = defOf('Kolaghan\'s Command'), round = defOf('Master of Ceremonies');
  const pt = LOCK.partsOf ? LOCK.partsOf(tail) : null, pp = LOCK.partsOf ? LOCK.partsOf(plain) : null, pr = LOCK.partsOf ? LOCK.partsOf(round) : null;
  // (T326: Gnostro's "X is the number of spells you've cast this turn." is read now: read/modal.js xIs; played in sim-part-t326-test.js)
  check('the card lock: a tail card read (Gnostro, Voice of the Crags, X counted by the spells cast) and a plain one (Kolaghan\'s Command) do not use words:modal', !pt || (!pt.has('words:modal') && !pp.has('words:modal')), pt && [...pt]);
  check('the card lock: a choice round over the modes (Master of Ceremonies, e2) does not use words:modal', !pr || !pr.has('words:modal'), pr && [...pr]);
}

// ── 9c. tiered (702.183, P43b): exactly one mode, its cost added to the spell's as it is cast ─────────────────────
console.log('tiered: one mode, its cost paid with the cast');
for (const [name, costs] of [['Fire Magic', '{0} {2} {5}'], ['Thunder Magic', '{0} {3} {5}{R}'], ['Ice Magic', '{0} {2} {5}{U}'], ['Restoration Magic', '{0} {1} {3}{W}'], ["Tifa's Limit Break", '{0} {2} {6}{G}'], ["Cloud's Limit Break", '{0} {1} {3}{W}']]) {
  const d = defOf(name); const e = modalsOf(d)[0];
  const p = pod([name], []); const o = p.put(name, 'hand');
  const cs = p.g.spreeCosts(o.def, e).map(c => c && c.raw).join(' ');
  check(`${name}: read as tiered (one mode, cost 'tiered'); mode costs ${cs}; the mode words without the name and cost`, e.rd.form === 'modes' && e.rd.cost === 'tiered' && e.rd.min === 1 && e.rd.max === 1 && cs === costs && !/—/.test(e.rd.modes[0].words), { rd: e.rd.form, cs });
}
{
  const d = defOf("Vincent's Limit Break"); const e = modalsOf(d)[0];
  // c5c34c: each tier is only a size, the mode's set_pt (read/set_pt.js tierPt: the head's target, until end of turn; played in scripts/sim-part-c5-test.js)
  check('Vincent\'s Limit Break (tiered, modes are sizes: "the chosen base power and toughness"): read as tiered; each mode a base size until end of turn', e.rd.form === 'modes' && e.rd.cost === 'tiered' && e.rd.modes.length === 3 && !RM.blocked(e), e.rd.form);
}
{
  // Thunder Magic {R}: with 4 mana the AI pays {3} more for 4 damage (the Hill Giant dies); with 1 mana only the {0} tier (2 damage)
  for (const [mana, tier, dies] of [[4, 1, true], [1, 0, false]]) {
    const p = pod(['Thunder Magic'], ['Hill Giant']); const giant = p.putOp('Hill Giant');
    const o = p.put('Thunder Magic', 'hand'); p.pool(mana);
    const info = p.g.castable(o, 'hand');
    if (info) { p.g.cast(o, info); p.settle(); }
    check(`Thunder Magic with ${mana} mana: one tier chosen as cast (${tier + 1}), its cost added; the Hill Giant ${dies ? 'dies' : 'survives with 2 damage'}; no mode asked on resolution`, !!info && JSON.stringify(info.spree.picks) === JSON.stringify([tier]) && info.cost.generic === [0, 3][tier] && (giant.zone === 'graveyard') === dies && !p.asked.length, { picks: info && info.spree.picks, gen: info && info.cost.generic, zone: giant.zone, asked: p.asked.length });
  }
}
{
  // Fire Magic {R} with {2}: 2 damage to EACH creature, the caster's too
  const p = pod(['Fire Magic', 'Llanowar Elves'], ['Hill Giant']); const giant = p.putOp('Hill Giant'); const elf = p.put('Llanowar Elves');
  const o = p.put('Fire Magic', 'hand'); p.pool(3);
  const info = p.g.castable(o, 'hand'); if (info) { p.g.cast(o, info); p.settle(); }
  check('Fire Magic with 3 mana: tier 2 ({2}): 2 damage to each creature (the Giant survives with 2 damage, the caster\'s Elves die)', !!info && JSON.stringify(info.spree.picks) === '[1]' && giant.zone === 'battlefield' && giant.damage === 2 && elf.zone === 'graveyard', { picks: info && info.spree.picks, g: giant.damage, elf: elf.zone });
}
{
  // Cloud's Limit Break {1}{W}: only a tapped creature is a legal target for tier 1; the tier is fixed as cast
  const p = pod(["Cloud's Limit Break"], ['Hill Giant']); const giant = p.putOp('Hill Giant'); giant.tapped = true;
  const o = p.put("Cloud's Limit Break", 'hand'); p.pool(2);
  const info = p.g.castable(o, 'hand'); if (info) { p.g.cast(o, info); p.settle(); }
  check('Cloud\'s Limit Break with 2 mana: tier 1 ({0}): destroys the tapped Hill Giant', !!info && JSON.stringify(info.spree.picks) === '[0]' && giant.zone === 'graveyard', { info: !!info, zone: giant.zone });
}
{
  // T74: Tifa's Limit Break {G}: the data's own copies of the tier costs ("Somersault — {0}", filed as kickers) are the tiers'
  // costs (read/cost.js kind 'tiered'), not unread kickers. Each tier forced by its index: the cost added once, its words done.
  for (const [tier, mana, pt, generic] of [[0, 1, '5/5', 0], [1, 3, '6/6', 2], [2, 8, '9/9', 6]]) {
    const p = pod(["Tifa's Limit Break", 'Hill Giant'], []); const giant = p.put('Hill Giant');
    p.g.pilot.chooseSpree = (gg, o, e) => { const c = gg.spreeCosts(o.def, e)[tier]; return { picks: [tier], cost: { generic: c.generic, pips: c.pips.slice() } }; };
    const o = p.put("Tifa's Limit Break", 'hand'); p.pool(mana);
    const add = o.def.additional.map(r => require('../engine2/sim/read/cost').additional(r.a || r, o.def)).map(r => r.kind || r.unread);
    const info = p.g.castable(o, 'hand'); if (info) { p.g.cast(o, info); p.settle(); }
    const c = p.g.chars(giant);
    check(`Tifa's Limit Break tier ${tier + 1} with ${mana} mana: its records read as tiered (${add}); +${generic} generic; the Hill Giant ${pt}`, add.every(k => k === 'tiered') && !!info && JSON.stringify(info.spree.picks) === JSON.stringify([tier]) && info.cost.generic === generic && c.power + '/' + c.toughness === pt && !(p.g.skips.get("Tifa's Limit Break") || new Set()).size, { add, info: !!info, g: info && info.cost.generic, pt: c.power + '/' + c.toughness });
  }
  { const p = pod(["Tifa's Limit Break", 'Hill Giant'], []); p.put('Hill Giant');
    p.g.pilot.chooseSpree = (gg, o, e) => { const c = gg.spreeCosts(o.def, e)[2]; return { picks: [2], cost: { generic: c.generic, pips: c.pips.slice() } }; };
    const o = p.put("Tifa's Limit Break", 'hand'); p.pool(7);
    check("Tifa's Limit Break: Final Heaven ({6}{G} more) with only 7 mana cannot be cast", !p.g.castable(o, 'hand')); }
}
{
  // the person's seat: the tier asked once, as it is cast (one pick); the AI's pick is the default
  const H = require('../engine2/live/human');
  const P = H.makeHumanPilot({ opt: o => ({ name: o.def.name }), ask: (q, done) => done({}) });
  const p = pod(['Restoration Magic'], []); const o = p.put('Restoration Magic', 'hand');
  const e = modalsOf(o.def)[0];
  const r = P.chooseSpree(p.g, o, e, 4, { one: true });
  check('Restoration Magic on the person\'s seat (chooseSpree, tiered): exactly one tier', !!r && r.picks.length === 1, r);
}
// ── 10. the person's seat ──────────────────────────────────────────────────────────────────────────────────────────
console.log('the person\'s seat: a menu of exactly the legal modes, numbered as on the card');
{
  const H = require('../engine2/live/human');
  const shown = [];
  const D = { opt: o => ({ name: o.def.name }), ask: (q, done) => { shown.push(q); return done({ modes: q.options.slice(0, q.max).map(o => o.index) }); } };
  const P = H.makeHumanPilot(D);
  const p = pod(['Kolaghan\'s Command'], ['Hill Giant', 'Sol Ring']);
  p.putOp('Hill Giant'); p.putOp('Sol Ring');
  p.g.pilot.chooseModes = (gg, e, ctx) => P.chooseModes(gg, e, ctx);
  p.cast('Kolaghan\'s Command');
  const q = shown.find(x => x.kind === 'modes');
  check('Kolaghan\'s Command with no creature card in our graveyard: a menu of modes 2, 3 and 4 only, numbered as on the card, choose exactly 2', !!q && JSON.stringify(q.options.map(o => o.index)) === '[1,2,3]' && q.min === 2 && q.max === 2 && /discards/i.test(q.options[0].text), q && { o: q.options, min: q.min, max: q.max });
  const p2 = pod(['Kolaghan\'s Command'], ['Hill Giant']);
  p2.putOp('Hill Giant'); const n0 = shown.length;
  p2.g.pilot.chooseModes = (gg, e, ctx) => P.chooseModes(gg, e, ctx);
  p2.cast('Kolaghan\'s Command');
  check('…with only two modes choosable (no artifact either), both are taken without a menu (nothing to choose)', shown.length === n0);
}
{
  const H = require('../engine2/live/human');
  const shown = [];
  const D = { opt: o => ({ name: o.def.name }), ask: (q, done) => { shown.push(q); return done({ modes: [1] }); } };
  const P = H.makeHumanPilot(D);
  const p = pod(['Fiery Confluence'], []);
  p.g.pilot.chooseModes = (gg, e, ctx) => P.chooseModes(gg, e, ctx);
  const life0 = p.op.you.life; p.cast('Fiery Confluence');
  const qs = shown.filter(x => x.kind === 'modes');
  check('Fiery Confluence on the person\'s seat: three picks, one at a time (the same mode may be chosen again); 2 each time = 6', qs.length === 3 && qs.every(x => x.max === 1) && p.op.you.life === life0 - 6, { asked: qs.length, life: p.op.you.life - life0 });
}
{
  const H = require('../engine2/live/human');
  const shown = [];
  const D = { opt: o => ({ name: o.def.name }), ask: (q, done) => { shown.push(q); return done({ modes: [] }); } };
  const P = H.makeHumanPilot(D);
  const p = pod(['Ertai Resurrected'], ['Hill Giant']);
  p.putOp('Hill Giant');
  p.g.pilot.chooseModes = (gg, e, ctx) => P.chooseModes(gg, e, ctx);
  const o = p.put('Ertai Resurrected'); fire(p.g, o, 0, {}); p.settle();
  const q = shown.find(x => x.kind === 'modes');
  check('Ertai Resurrected on the person\'s seat: "up to one" menu (min 0) of the one legal mode (2); choosing none leaves the Giant', !!q && q.min === 0 && q.max === 1 && JSON.stringify(q.options.map(o => o.index)) === '[1]' && p.op.bf.some(x => x.def.name === 'Hill Giant'), q && { min: q.min, o: q.options });
}
{
  const H = require('../engine2/live/human');
  const shown = [];
  const D = { opt: o => ({ name: o.def.name }), ask: (q, done) => { shown.push(q); return done({ modes: [0] }); } };
  const P = H.makeHumanPilot(D);
  const p = pod(['Library of Lat-Nam'], []);
  p.op.pilot.chooseModes = (gg, e, ctx) => P.chooseModes(gg, e, ctx);
  p.cast('Library of Lat-Nam');
  const q = shown.find(x => x.kind === 'modes');
  check('Library of Lat-Nam cast by the AI at the person: the person is asked to choose its mode ("an opponent chooses")', !!q && /opponent chooses/i.test(q.text) && q.options.length === 2, q && q.text);
}

console.log(`\nmodal: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
