#!/usr/bin/env node
'use strict';
// Part table test: trigger:cast_spell (engine2/sim/read/trigger_cast_spell.js): WHEN a cast trigger fires, on real cards at a
// two-seat table. What the triggers then do belongs to other parts; here we assert whether (and how many times) each trigger
// goes on the stack, with the effect's result where it shows the right spell was seen.
// Rows: scripts/fixtures/parts/trigger_cast_spell.json. No DB; CardIRs: scripts/fixtures/parts/trigger_cast_spell-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const effects = require('../engine2/sim/effects');
const CS = require('../engine2/sim/read/trigger_cast_spell');
const fx = require('./fixtures/parts/trigger_cast_spell-cards.json').cards;
const T = require('./fixtures/parts/trigger_cast_spell.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name) || fx.find(x => x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: Math.max(1, names.filter(x => x === n).length) })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 12 }))) };
};
// Cast triggers that really went on the stack (Game#_triggerCtx gave them a context: the "if" held), per source.
const seen = [], order = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && q.rec.a.trigger.event === 'cast_spell') seen.push(q.src); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push('trigger:' + q.src.def.name); return rt0.call(this, q, ctx); };
const rs0 = Game.prototype._resolveSpell;
Game.prototype._resolveSpell = function (obj, info, ctx) { order.push('spell:' + obj.def.name); return rs0.call(this, obj, info, ctx); };
const count = src => seen.filter(s => s === src).length;

const LANDS = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };
function pod(n0, n1, opts) {
  opts = opts || {};
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (opts.pilots || [])[i] || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
  const put = (G, name, zone) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); G.move(ob, zone || 'battlefield'); G.flush(); ob.sick = false; ob.tapped = false; return ob; };
  const lands = (G, spec) => { for (const ch of spec) put(G, LANDS[ch]); G.dirty(); };
  return { t, g: t.games[0], o: t.games[1], find, put, lands };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const LANDS_DEFAULT = 'WWWUUUBBBRRRGGG';
/** Cast `c` from where it is (its zone is where it is cast from: Game#cast castFrom). */
function castObj(t, G, c, cs) {
  const info = G.castable(c, cs.mode || 'hand');
  if (!info) return false;
  if (cs.x != null) info.x = cs.x;
  const opts = {};
  if (cs.target) opts.target = cs.targetObj;
  // an Aura spell's target is its host, chosen by the pilot (chooseAuraHost does not read opts.target): the row's target
  const P = G.pilot, own = Object.prototype.hasOwnProperty.call(P, 'chooseAuraHost'), h0 = P.chooseAuraHost;
  if (cs.target && c.def.isAura) P.chooseAuraHost = () => cs.targetObj;
  try { G.cast(c, info, opts); } finally { if (cs.target && c.def.isAura) { if (own) P.chooseAuraHost = h0; else delete P.chooseAuraHost; } }
  settle(t);
  return true;
}

console.log('reader: every cast trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (r.a.trigger.event === 'cast_spell' && !r.keyword) { const rd = CS.read(r, dd); if (rd.unread) un.push(d.name + ': ' + rd.unread); }
  check(`${fx.length} cards, no cast trigger unread`, !un.length, un);
}
console.log('reader: wordings');
{
  const R = (text, name, cond) => CS.read({ a: { text, trigger: { event: 'cast_spell', condition: cond ? { text: cond } : null } } }, { name: name || 'Test Card', types: new Set(['creature']) });
  const t1 = R('Whenever you cast a multicolored instant or sorcery spell, draw a card.');
  check('"a multicolored instant or sorcery spell" → instant or sorcery, both multicoloured', t1.alts.map(a => a.noun).join() === 'instant,sorcery' && t1.adj.multicolour, t1);
  const t2 = R('Whenever an opponent casts a white or blue instant or sorcery spell, draw.');
  check('"a white or blue instant or sorcery spell" → white or blue, on both', t2.who === 'opp' && t2.adj.colours.join() === 'W,U' && t2.alts.length === 2, t2);
  const t3 = R('Whenever you cast a Beast or Bird creature spell, draw.');
  check('"a Beast or Bird creature spell" → a Beast creature or a Bird creature', t3.alts.length === 2 && t3.alts.every(a => [a.noun].concat(a.all).includes('creature')) && t3.alts.some(a => [a.noun].concat(a.all).includes('beast')) && t3.alts.some(a => [a.noun].concat(a.all).includes('bird')), t3);
  const t4 = R('Whenever you cast your first spell during each opponent\'s turn, draw.', null, 'your first spell during each opponent\'s turn');
  check('"your first spell during each opponent\'s turn" → 1st, during an opponent\'s turn, the condition read here', t4.nth.n === 1 && t4.during === 'opp_turn' && t4.condRead, t4);
  const t5 = R('Whenever you cast a spell that targets only a single creature you control, draw.');
  check('"that targets only a single creature you control" → own creature, only, single', t5.targets.k === 'own' && t5.targets.only && t5.targets.single, t5);
  const t6 = R('Magecraft — Whenever you cast or copy an instant or sorcery spell, draw.');
  check('"cast or copy" → copies hear it', t6.copy === true, t6);
  const t7 = R('When you cast this spell from anywhere other than exile, draw.');
  check('"this spell from anywhere other than exile" → self, not from exile', t7.self && t7.from === 'not_exile', t7);
  const t8 = R('Whenever you cast a spell with mana value 4 or greater, draw.');
  check('"with mana value 4 or greater" → mv >= 4', t8.adj.mv.op === '>=' && t8.adj.mv.n === 4, t8);
  const t9 = R('Whenever you expend 4, draw a card.');
  check('"whenever you expend 4" → read: rd.expend 4, your own spells only (fires on the spell that spends the 4th mana: table rows)', !t9.unread && t9.expend === 4 && t9.who === 'you', t9);
  check('Veyran: "If you casting or copying an instant or sorcery spell causes …" → doubling static', !!CS.extraOf('If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.'));
}

console.log('table rows');
for (const r of T.rows) {
  const n0 = (r.s0 || []).slice(), n1 = (r.s1 || []).slice();
  for (const c of r.casts) ((c.seat || 0) === 0 ? n0 : n1).push(c.name);
  if (!(r.s0 || []).includes(r.card) && !(r.s1 || []).includes(r.card) && !r.casts.some(c => c.name === r.card)) n0.push(r.card);
  const { t, g, o, find, put, lands } = pod(n0, n1);
  lands(g, r.lands0 || LANDS_DEFAULT); lands(o, r.lands1 || LANDS_DEFAULT);
  for (const n of r.s0 || []) put(g, n);
  for (const n of r.s1 || []) put(o, n);
  if (r.enchant) { const cu = g.bf.find(x => x.def.name === r.card); if (cu) cu.enchantsPlayer = r.enchant === 1 ? o : g; }
  if (r.active === 1) { t.active = o; for (const x of t.games) x.turnKey = 'o1'; }
  settle(t);
  const srcG = (r.srcSeat || 0) === 0 ? g : o;
  const isCard = x => x.def.name === r.card || x.def.name.split(' // ')[0] === r.card;
  let src = srcG.bf.find(isCard);
  if (src && r.tapSrc) src.tapped = true;
  if (src && r.srcCounters) { src.counters = Object.assign({}, src.counters, r.srcCounters); srcG.dirty(); }   // T73: a station striation's charge counters
  seen.length = 0;
  // every spell of the row is taken into its zone first (a trigger that exiles or mills the library must not take it)
  const objs = r.casts.map(cs => { const G = (cs.seat || 0) === 0 ? g : o; const c = find(G, cs.name, ['library']); if (c) G.move(c, cs.from === 'graveyard' || cs.from === 'exile' ? cs.from : 'hand'); return c; });
  settle(t); seen.length = 0;
  const hand0 = g.you.hand.length, life0 = o.you.life;
  const done = [];
  for (const [i, cs] of r.casts.entries()) {
    const G = (cs.seat || 0) === 0 ? g : o;
    const c = objs[i];
    if (!c) { done.push('no ' + cs.name); continue; }
    if (cs.target) cs.targetObj = cs.target === 'src' ? src : (cs.targetSeat === 1 ? o : g).bf.find(x => x.def.name === cs.target);
    if (!src && cs.name === r.card) src = c;
    done.push(castObj(t, G, c, cs) ? cs.name : 'NOT CASTABLE ' + cs.name);
  }
  if (!src) src = srcG.bf.find(isCard);
  const what = r.casts.map(c => (c.seat ? 'opponent casts ' : '') + c.name + (c.from ? ' from ' + c.from : '') + (c.mode === 'free' ? ' for free' : '') + (c.x != null ? ' X=' + c.x : '') + (c.target ? ' at ' + (c.target === 'src' ? 'it' : c.target) : '')).join(', ');
  check(`[${r.v}] ${r.card}${r.srcSeat ? ' (opponent\'s)' : ''}: ${what}${r.active === 1 ? ' (opponent\'s turn)' : ''} → ${r.n} trigger${r.n === 1 ? '' : 's'}`, count(src) === r.n && !done.some(x => /^NOT|^no /.test(x)), { got: count(src), done });
  if (r.hand != null) check(`  … ${r.card}: hand +${r.hand}`, g.you.hand.length - hand0 === r.hand, { got: g.you.hand.length - hand0 });
  if (r.oppLife != null) check(`  … ${r.card}: opponent life ${r.oppLife}`, o.you.life - life0 === r.oppLife, { got: o.you.life - life0 });
  if (r.srcCountersAfter) for (const [k, v] of Object.entries(r.srcCountersAfter)) check(`  … ${r.card}: ${v} ${k} counter(s)`, ((src && src.counters) || {})[k] === v, { got: src && src.counters });
  if (r.tokens != null) check(`  … ${r.card}: ${r.tokens} token(s)`, g.bf.filter(x => x.isToken).length === r.tokens, { got: g.bf.filter(x => x.isToken).map(x => x.def.name) });
}

console.log('"when you cast this spell": on the stack above the spell, resolves first, and still resolves when the spell is countered');
for (const [card, look, want] of [['Kozilek, Butcher of Truth', g => g.you.hand.length, 4], ['Desolation Twin', g => g.bf.filter(x => x.isToken).length, 1], ['Artisan of Kozilek', g => g.bf.filter(x => x.def.name === 'Hill Giant').length, 1]]) {
  const { t, g, find, lands } = pod([card, 'Hill Giant'], []);
  lands(g, 'WWWUUUBBBRRRGGG');
  if (card === 'Artisan of Kozilek') g.move(find(g, 'Hill Giant', ['library']), 'graveyard');
  const c = find(g, card, ['library']); g.move(c, 'hand'); settle(t);
  seen.length = 0;
  const info = g.castable(c, 'hand');
  t.running = true; g.cast(c, info); t.collect(); t.running = false;
  const before = look(g);
  const top = t.stack[t.stack.length - 1], spellAt = t.stack.findIndex(it => it.kind === 'spell' && it.obj === c);
  check(`${card}: its cast trigger is on the stack above the spell (601.2i, 603.3)`, spellAt >= 0 && top && top.trigger && top.src === c && count(c) === 1, { spellAt, top: top && top.label, n: count(c) });
  // counter the spell (701.6a): it leaves the stack; the trigger is independent of it (603.2) and still resolves
  t.stack.splice(spellAt, 1); g.move(c, 'graveyard');
  t.run(); settle(t);
  check(`${card}: the spell is countered, its cast trigger still resolves`, look(g) - before === want, { before, after: look(g) });
}
{
  const { t, g, find, lands } = pod(['Kozilek, Butcher of Truth'], []);
  lands(g, 'WWWUUUBBBRRRGGG');
  const c = find(g, 'Kozilek, Butcher of Truth', ['library']); g.move(c, 'hand'); settle(t);
  order.length = 0; castObj(t, g, c, {});
  check('Kozilek: the trigger resolves (draw four) before the creature spell does', order.indexOf('trigger:Kozilek, Butcher of Truth') >= 0 && order.indexOf('trigger:Kozilek, Butcher of Truth') < order.indexOf('spell:Kozilek, Butcher of Truth'), order);
  const q = pod(['Kozilek, Butcher of Truth'], []); const c2 = q.find(q.g, 'Kozilek, Butcher of Truth', ['library']); seen.length = 0; q.g.move(c2, 'battlefield'); settle(q.t);
  check('Kozilek put onto the battlefield (not cast) → no cast trigger', count(c2) === 0, { got: count(c2) });
}

console.log('a trigger resolves before the spell that caused it (603.3, 405.5)');
for (const [card, spell] of [['Guttersnipe', 'Lightning Bolt'], ['Young Pyromancer', 'Opt'], ['Beast Whisperer', 'Llanowar Elves']]) {
  const { t, g, find, put, lands } = pod([card, spell], []);
  lands(g, 'WWWUUUBBBRRRGGG'); put(g, card);
  const c = find(g, spell, ['library']); g.move(c, 'hand'); settle(t);
  order.length = 0; castObj(t, g, c, {});
  const a = order.indexOf('trigger:' + card), b = order.indexOf('spell:' + spell);
  check(`${card}: its trigger from ${spell} resolves before ${spell}`, a >= 0 && b >= 0 && a < b, order);
}

console.log('copies are not cast (707.10); "cast or copy" hears them; a doubler (Veyran) doubles the cast triggers');
{
  const mk = (names, cards) => {
    const p = pod(names, []); p.lands(p.g, 'WWWUUUBBBRRRGGG'); for (const n of cards) p.put(p.g, n); settle(p.t); return p;
  };
  const copyBolt = (p, n) => {
    const c = p.find(p.g, 'Lightning Bolt', ['library']); p.g.move(c, 'hand'); settle(p.t);
    seen.length = 0;
    const info = p.g.castable(c, 'hand'); p.t.running = true; p.g.cast(c, info); p.t.collect();
    const item = p.t.stack.find(it => it.kind === 'spell' && it.obj === c);
    if (n) effects.copyStackSpell(p.g, item, n, 'test');
    p.t.collect(); p.t.running = false; p.t.run(); settle(p.t);
  };
  for (const card of ['Archmage Emeritus', 'Storm-Kiln Artist', 'Guttersnipe', 'Young Pyromancer', 'Talrand, Sky Summoner']) {
    const p = mk([card, 'Lightning Bolt'], [card]); const s = p.g.bf.find(x => x.def.name === card);
    copyBolt(p, 1);
    const copyHears = /Archmage|Storm-Kiln/.test(card);
    check(`${card}: Lightning Bolt cast and copied once → ${copyHears ? 2 : 1} trigger${copyHears ? 's' : ''} (${copyHears ? 'cast or copy' : 'the copy is not cast'})`, count(s) === (copyHears ? 2 : 1), { got: count(s) });
  }
  for (const [card, spell, want] of [['Guttersnipe', 'Lightning Bolt', 2], ['Archmage Emeritus', 'Lightning Bolt', 2], ['Beast Whisperer', 'Llanowar Elves', 1], ['Young Pyromancer', 'Opt', 2]]) {
    const p = mk([card, 'Veyran, Voice of Duality', spell], [card, 'Veyran, Voice of Duality']); const s = p.g.bf.find(x => x.def.name === card);
    const c = p.find(p.g, spell, ['library']); p.g.move(c, 'hand'); settle(p.t); seen.length = 0;
    castObj(p.t, p.g, c, {});
    check(`Veyran + ${card}: cast ${spell} → ${want} trigger${want > 1 ? 's' : ''}${want === 1 ? ' (not an instant or sorcery: no extra)' : ''}`, count(s) === want, { got: count(s) });
  }
  { const p = mk(['Archmage Emeritus', 'Veyran, Voice of Duality', 'Lightning Bolt'], ['Archmage Emeritus', 'Veyran, Voice of Duality']); const s = p.g.bf.find(x => x.def.name === 'Archmage Emeritus');
    copyBolt(p, 1);
    check('Veyran + Archmage Emeritus: Lightning Bolt cast and copied → 4 triggers (casting or copying, each twice)', count(s) === 4, { got: count(s) }); }
}

console.log('a spell cast without paying its mana cost is still cast');
for (const [card, spell] of [['Guttersnipe', 'Lightning Bolt'], ['Beast Whisperer', 'Hill Giant'], ['Runaway Steam-Kin', 'Lightning Bolt']]) {
  const { t, g, find, put } = pod([card, spell], []);
  put(g, card); const s = g.bf.find(x => x.def.name === card);
  const c = find(g, spell, ['library']); g.move(c, 'hand'); settle(t); seen.length = 0;
  const ok = castObj(t, g, c, { mode: 'free' });
  check(`${card}: ${spell} cast for free (no lands) → 1 trigger`, ok && count(s) === 1, { ok, got: count(s) });
}

console.log('simultaneous triggers: the AI keeps the engine\'s order; the person\'s seat orders its own (pilot.orderTriggers, 603.3b)');
{
  for (const human of [false, true]) {
    let asked = null;
    const pilots = human ? [{ orderTriggers(G, q) { asked = q.map(x => x.src.def.name); q.reverse(); } }] : [];
    const { t, g, find, put, lands } = pod(['Guttersnipe', 'Young Pyromancer', 'Lightning Bolt'], [], { pilots });
    lands(g, 'RRRUUU'); put(g, 'Guttersnipe'); put(g, 'Young Pyromancer');
    const c = find(g, 'Lightning Bolt', ['library']); g.move(c, 'hand'); settle(t); order.length = 0;
    castObj(t, g, c, {});
    const a = order.indexOf('trigger:Guttersnipe'), b = order.indexOf('trigger:Young Pyromancer');
    if (!human) check('AI seat: Guttersnipe and Young Pyromancer both trigger and both resolve before the Bolt', a >= 0 && b >= 0 && Math.max(a, b) < order.indexOf('spell:Lightning Bolt'), order);
    else check('the person\'s seat is asked to order both and its order is the stack (the last put on resolves first)', asked && asked.length === 2 && (asked[0] === 'Guttersnipe' ? a < b : b < a), { asked, order });
  }
}

console.log('cast history in an "if": "if you\'ve cast another / a noncreature spell this turn", "if a player cast two or more spells last turn" (read/branch.js)');
{
  const F = require('../engine2/sim/filter');
  const condOf = (G, name) => { const o = G.bf.find(x => x.def.name.split(' // ')[0] === name) || G.you.hand.concat(G.you.library).find(x => x.def.name.split(' // ')[0] === name);
    const walk = (es, f) => { for (const e of es || []) { f(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), f); } };
    let c = null; for (const a of o.def.abilities || []) { if (a.trigger && a.trigger.condition) c = c || a.trigger.condition; walk(a.effects, e => { if (e.condition && e.condition.text && /cast/i.test(e.condition.text)) c = c || e.condition; }); }
    return { o, c }; };
  for (const [name, spell, want0, want1] of [['Sage of the Skies', 'Opt', false, true], ['Slick Sequence', 'Opt', false, true], ['Seeker of Insight', 'Opt', false, true], ['Tapestry of the Ages', 'Opt', false, true], ['Seeker of Insight', 'Llanowar Elves', false, false]]) {
    const { t, g, find, lands } = pod([name, spell], []);
    lands(g, 'WWWUUUBBBRRRGGG');
    const { o, c } = condOf(g, name);
    // the card being cast is itself a spell cast this turn: count it as Game#cast does
    const self = name === 'Sage of the Skies' || name === 'Slick Sequence';
    if (self) g.you.spellsThisTurn = 1;
    const v0 = F.condition(g, c, { src: o });
    const sp = find(g, spell, ['library']); g.move(sp, 'hand'); castObj(t, g, sp, {});
    if (self) g.you.spellsThisTurn++;
    const v1 = F.condition(g, c, { src: o });
    check(`${name}: "${c && c.text}" → ${want0} before, ${want1} after casting ${spell}`, v0 === want0 && v1 === want1, { v0, v1 });
  }
  for (const [name, back] of [['Huntmaster of the Fells', 'Ravager of the Fells'], ['Instigator Gang', 'Wildblood Pack'], ['Breakneck Rider', 'Neck Breaker']]) {
    const fr = sim.loadDeck(deckOf([name])).unique.find(d => d.name.split(' // ')[0] === name), bk = fr.backDef || sim.loadDeck(deckOf([back])).unique.find(d => d.name === back);
    const cf = fr.triggers.map(r => r.a.trigger.condition).find(Boolean), cb = (bk.triggers || []).map(r => r.a.trigger.condition).find(Boolean);
    for (const [mine, theirs, none, two] of [[0, 0, true, false], [1, 1, false, false], [2, 0, false, true], [0, 3, false, true]]) {
      const { t, g, o } = pod(['Opt'], []);
      g.you.spellsThisTurn = mine; o.you.spellsThisTurn = theirs; t.dayNightStep(g);
      const a = F.condition(g, cf, { src: null }), b = cb ? F.condition(g, cb, { src: null }) : null;
      check(`${name}: last turn I cast ${mine}, the opponent ${theirs} → "${cf && cf.text}" ${none}; ${back}: "${cb && cb.text}" ${two}`, a === none && b === two, { a, b });
    }
  }
}

console.log('the mana spent on the spell that set it off: colours (Magmablood Archaic, Wildgrowth Archaic), converge, snow {S} (Boreal Outrider)');
{
  const LAND = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest', g: 'Snow-Covered Forest', r: 'Snow-Covered Mountain', w: 'Snow-Covered Plains' };
  const run = (src, spell, landSpec, x) => {
    const p = pod([src, spell, 'Hill Giant'].concat(['Snow-Covered Forest', 'Snow-Covered Mountain', 'Snow-Covered Plains'].flatMap(n => [n, n, n, n])), []);
    for (const ch of landSpec) p.put(p.g, LAND[ch]);
    { const so = p.find(p.g, src, ['library']); p.g.move(so, 'battlefield'); so.counters = Object.assign({}, so.counters, { '+1/+1': 2 }); p.g.flush(); so.sick = false; }   // Wildgrowth Archaic is a 0/0 that enters with counters when cast
    p.put(p.g, 'Hill Giant'); p.g.dirty();
    const c = p.find(p.g, spell, ['library']); p.g.move(c, 'hand'); settle(p.t); seen.length = 0;
    const hg = p.g.bf.find(o => o.def.name === 'Hill Giant'), pw0 = p.g.chars(hg).power, h0 = p.g.you.hand.length;
    const ok = castObj(p.t, p.g, c, x != null ? { x } : {});
    return { p, c, ok, dPow: p.g.chars(hg).power - pw0, dHand: p.g.you.hand.length - h0, s: p.g.bf.find(o => o.def.name === src) };
  };
  { const r = run('Magmablood Archaic', 'Lightning Helix', 'RW'); check(`Magmablood Archaic: Lightning Helix paid with {R}{W} (two colours) → creatures +2/+0`, r.ok && count(r.s) === 1 && r.dPow === 2, { ok: r.ok, n: count(r.s), dPow: r.dPow, spent: r.c.spentAs }); }
  { const r = run('Magmablood Archaic', 'Lightning Bolt', 'R'); check(`Magmablood Archaic: Lightning Bolt paid with {R} → +1/+0`, r.ok && r.dPow === 1, { dPow: r.dPow }); }
  { const r = run('Magmablood Archaic', 'Opt', 'G'); check(`Magmablood Archaic: Opt (blue) cannot be paid with {G}: not cast, nothing`, !r.ok || r.dPow === 0, { ok: r.ok, dPow: r.dPow }); }
  // Wildgrowth Archaic's and Boreal Outrider's "that creature enters with … counters" is put_counter's work (an effect on a spell
  // that is still on the stack): here, that the trigger goes on the stack only when its "if" holds, and the amount it reads.
  const F = require('../engine2/sim/filter');
  for (const [spec, want] of [['RRGWUB', 5], ['RRRRRR', 1]]) {
    const r = run('Wildgrowth Archaic', 'Shivan Dragon', spec);
    const rec = r.s.def.triggers.find(x => x.a.trigger.event === 'cast_spell'), e = rec.a.effects[0];
    const n = F.quantity(r.p.g, e.n, { src: r.s, evt: { obj: r.c }, trigger: true });
    check(`Wildgrowth Archaic: Shivan Dragon paid with ${spec} → its cast trigger, X = ${want} colours of mana spent`, r.ok && count(r.s) === 1 && n === want, { ok: r.ok, trig: count(r.s), n, spent: r.c.spentAs });
  }
  for (const [spell, spec, want, why] of [['Llanowar Elves', 'g', 1, 'a Snow-Covered Forest: {S} of its colour'], ['Llanowar Elves', 'G', 0, 'a plain Forest: no {S}'], ['Hill Giant', 'grrr', 1, 'snow green and snow red: {S} of its colour (red)'], ['Hill Giant', 'gggR', 0, 'snow green on the generic, a plain Mountain for {R}: no {S} of its colour']]) {
    const r = run('Boreal Outrider', spell, spec);
    check(`Boreal Outrider: ${spell} paid with ${why} → ${want} trigger`, r.ok && count(r.s) === want, { ok: r.ok, trig: count(r.s), snow: r.c.spentSnow, spent: r.c.spentAs });
  }
  for (const [spell, spec, want] of [['Painful Truths', 'UBR', 3], ['Painful Truths', 'BBB', 1]]) {
    const r = run('Guttersnipe', spell, spec);
    check(`converge: ${spell} paid with ${spec} → draws ${want} (and Guttersnipe's cast trigger sees it)`, r.ok && r.dHand === want - 1 + 0 && count(r.s) === 1, { ok: r.ok, dHand: r.dHand, n: count(r.s) });
  }
}

console.log('"a spell they don\'t own": an opponent\'s card cast through a stand-in (Game#borrow, play_from_zone)');
for (const [card, want] of [['Gonti, Night Minister', 1], ['Guttersnipe', 1]]) {
  const { t, g, o, find, put, lands } = pod([card], ['Lightning Bolt']);
  lands(g, 'RRRBBB'); put(g, card); const s0 = g.bf.find(x => x.def.name === card);
  const theirs = find(o, 'Lightning Bolt', ['library']); const n = g.borrow(o, theirs); settle(t); seen.length = 0;
  const t0 = g.bf.filter(x => x.isToken).length;
  const ok = castObj(t, g, n, {});
  check(`${card}: we cast the opponent's Lightning Bolt from exile → ${want} trigger${card.startsWith('Gonti') ? ' and a Treasure for us' : ''}`, ok && count(s0) === want && (!card.startsWith('Gonti') || g.bf.filter(x => x.isToken).length === t0 + 1), { ok, n: count(s0), tokens: g.bf.filter(x => x.isToken).length - t0 });
}
{ const { t, g, find, put, lands } = pod(['Gonti, Night Minister', 'Lightning Bolt'], []); lands(g, 'RRRBBB'); put(g, 'Gonti, Night Minister'); const s0 = g.bf.find(x => x.def.name.startsWith('Gonti'));
  const c = find(g, 'Lightning Bolt', ['library']); g.move(c, 'hand'); settle(t); seen.length = 0; castObj(t, g, c, {});
  check('Gonti, Night Minister: our own Lightning Bolt → no trigger', count(s0) === 0, { n: count(s0) }); }

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
