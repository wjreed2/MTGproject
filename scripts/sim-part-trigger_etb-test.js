#!/usr/bin/env node
'use strict';
// Part table test: trigger:etb (engine2/sim/read/trigger_etb.js): WHEN an enters-the-battlefield trigger fires, on real
// cards at a two-seat table. What the triggers then do belongs to other parts; here we assert whether (and how many times)
// each trigger goes on the stack, with the effect's result where it shows the right permanent was seen.
// Rows: scripts/fixtures/parts/trigger_etb.json. No DB; CardIRs: scripts/fixtures/parts/trigger_etb-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const { tokenDef } = require('../engine2/sim/cards');
const TE = require('../engine2/sim/read/trigger_etb');
const fx = require('./fixtures/parts/trigger_etb-cards.json').cards;
const T = require('./fixtures/parts/trigger_etb.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: names.filter(x => x === n).length > 1 ? names.filter(x => x === n).length : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 12 }))) };
};
// Triggers that really went on the stack (Game#_triggerCtx gave them a context: the "if" held), per source.
const seen = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && q.rec.a.trigger.event === 'etb') seen.push(q.src); return c; };
const count = src => seen.filter(s => s === src).length;

function pod(n0, n1, opts) {
  opts = opts || {};
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (opts.pilots || [])[i] || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
  const put = (G, name, zone) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); G.move(ob, zone || 'battlefield'); G.flush(); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], find, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const hand = g => g.you.hand.length;

console.log('reader: every enters trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (r.a.trigger.event === 'etb' && !r.keyword) { const rd = TE.read(r, dd); if (rd.unread) un.push(d.name + ': ' + rd.unread); }
  check(`${fx.length} cards, no enters trigger unread`, !un.length, un);
}
console.log('reader: wordings');
{
  const R = (text, name, cond) => TE.read({ a: { text, trigger: { event: 'etb', condition: cond ? { text: cond } : null } } }, { name: name || 'Test Card', types: new Set(['creature']) });
  const r1 = R('Whenever another nontoken Elf you control enters, draw a card.');
  check('"another nontoken Elf you control" → other, whose you, Elf, nontoken', r1.other && r1.whose === 'you' && r1.alts[0].noun === 'elf' && r1.adj.token === false, r1);
  const r2 = R('Whenever one or more artifacts you control enter, scry 1.');
  check('"one or more artifacts you control" → once per group', r2.n === 'some' && r2.alts[0].noun === 'artifact', r2);
  const r3 = R('Whenever two or more other creatures you control enter, draw a card.');
  check('"two or more other creatures" → n 2, other', r3.n === 2 && r3.other, r3);
  const r4 = R('When Captain Archer enters, draw a card.', 'Captain Jonathan Archer');
  check('"When Captain Archer enters" (a short name) → self', r4.self === true, r4);
  const r5 = R('As this creature enters, choose a color.');
  check('"As this creature enters" → not a trigger (614.12): unread', !!r5.unread, r5);
  // e2 (Sower of Discord): the player choice Game#_entered makes (read/damage.js def.choosePlayer) is read, never fires
  const r5b = R('As this creature enters, choose two players.');
  check('"As this creature enters, choose two players" → the as-enters choice (asEnters)', r5b.asEnters === 'choose_player' && !r5b.unread, r5b);
  const r6 = R('When you unlock this door, draw a card.');
  check('"When you unlock this door" → its own door (709.5h)', r6.door === true && r6.self, r6);
  const r7 = R('Whenever a creature an opponent controls enters, you gain 1 life.');
  check('"a creature an opponent controls" → whose opp', r7.whose === 'opp', r7);
  const r8 = R('When this land enters untapped, draw a card.', null, 'enters untapped');
  check('"enters untapped" with the data condition restating it → untapped, condition read here', r8.untapped && r8.condRead, r8);
  const r9 = R('Whenever another creature you control with power 2 or less enters, you may pay {1}.');
  check('"with power 2 or less" → power <= 2', r9.adj.power && r9.adj.power.op === '<=' && r9.adj.power.n === 2, r9);
  const r10 = R('Whenever this creature or another Dinosaur you control with flying enters, draw.');
  check('"this creature or another Dinosaur you control with flying" → orSelf, Dinosaur, flying', r10.orSelf && r10.alts[0].noun === 'dinosaur' && r10.adj.kws[0] === 'flying', r10);
  const r11 = R('Whenever a nonblack creature enters, its controller loses 1 life.');
  check('"a nonblack creature" → not black, anyone\'s', r11.adj.notColours[0] === 'B' && r11.whose === 'any', r11);
  check('Panharmonicon: "an artifact or creature entering" → doubling for artifacts and creatures', (x => x && x.types.join() === 'artifact,creature')(TE.extraOf('If an artifact or creature entering the battlefield causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.')));
  check('Torpor Orb: "Creatures entering the battlefield don\'t cause abilities to trigger" → everyone, creatures', (x => x && !x.oppsOnly && x.f.alts[0].noun === 'creature')(TE.lockOf("Creatures entering the battlefield don't cause abilities to trigger.")));
  check('Hushbringer: "… entering the battlefield or dying …" → also dying', (x => x && x.dies)(TE.lockOf("Creatures entering the battlefield or dying don't cause abilities to trigger.")));
}

console.log('table rows');
for (const r of T.rows) {
  const n0 = (r.s0 || []).concat(r.g0 || []), n1 = (r.s1 || []).slice();
  for (const e of r.enter || []) ((e.seat || 0) === 0 ? n0 : n1).push(e.name);
  if (!(r.s0 || []).includes(r.card) && !(r.s1 || []).includes(r.card) && !(r.enter || []).some(e => e.name === r.card)) n0.push(r.card);
  const { t, g, o, find, put } = pod(n0, n1);
  for (const n of r.s0 || []) put(g, n);
  for (const n of r.s1 || []) put(o, n);
  for (const n of r.g0 || []) { const c = find(g, n, ['library']); g.move(c, 'graveyard'); }
  const srcG = (r.srcSeat || 0) === 0 ? g : o;
  let src = srcG.bf.find(x => x.def.name === r.card);
  const ents = (r.enter || []).map(e => { const G = (e.seat || 0) === 0 ? g : o; const c = find(G, e.name, ['library', 'hand']); if (e.from === 'graveyard') { G.move(c, 'graveyard'); G.flush(); } return { G, c }; });
  settle(t);
  seen.length = 0;
  const life0 = g.you.life, hand0 = hand(g);
  const go = () => {
    for (const { G, c } of ents) G.move(c, 'battlefield', c.zone === 'graveyard' ? { from: 'graveyard' } : undefined);
    if (r.token) for (let i = 0; i < (r.tokens || 1); i++) g.createToken(tokenDef(r.token === 'Dragon' ? { name: 'Dragon', types: 'Creature — Dragon', pt: '4/4', colors: ['R'] } : { name: 'Soldier', types: 'Creature — Soldier', pt: '1/1', colors: ['W'] }), {});
  };
  if (r.together || (r.token && r.tokens > 1)) g.enterTogether(go); else go();
  if (!src) src = srcG.bf.find(x => x.def.name === r.card) || ents.map(x => x.c).find(c => c.def.name === r.card);
  settle(t);
  const who = (r.enter || []).map(e => e.name + (e.seat ? ' (opponent)' : '') + (e.from ? ' from ' + e.from : '')).join(' + ') || (r.tokens || 1) + ' ' + r.token + ' token' + ((r.tokens || 1) > 1 ? 's' : '');
  const extra = [r.s0 && r.s0.filter(x => x !== r.card).length ? 'with ' + r.s0.filter(x => x !== r.card).join(', ') : '', r.s1 && r.s1.length ? 'opponent has ' + r.s1.join(', ') : '', r.together ? 'together' : ''].filter(Boolean).join('; ');
  check(`[${r.v}] ${r.card}${r.srcSeat ? ' (opponent\'s)' : ''}: ${who}${extra ? ' (' + extra + ')' : ''} → ${r.n} trigger${r.n === 1 ? '' : 's'}`, count(src) === r.n, { got: count(src) });
  if (r.life != null) check(`  … ${r.card}: life ${r.life >= 0 ? '+' : ''}${r.life}`, g.you.life - life0 === r.life, { got: g.you.life - life0 });
  if (r.hand != null) check(`  … ${r.card}: hand +${r.hand}`, hand(g) - hand0 >= r.hand, { got: hand(g) - hand0 });
}

console.log('cast it / kicked / cast from where (an "if" checked by read/branch.js; here: the trigger happens only then)');
{
  const castRow = (card, land, nLands, expectCast, label) => {
    const { t, g, put, find } = pod([card], []);
    for (const l of [].concat(land)) put(g, l);
    for (let i = [].concat(land).length; i < nLands; i++) put(g, [].concat(land)[0]);
    const c = find(g, card, ['library']); g.move(c, 'hand'); settle(t);
    seen.length = 0;
    const info = g.castable(c, 'hand');
    if (!info) { check(`${card}: castable with ${nLands} ${land}`, false); return; }
    g.cast(c, info); settle(t);
    check(`[${label}] ${card} cast from hand → its trigger happens`, count(c) === expectCast, { got: count(c) });
    const q = pod([card], []), c2 = q.find(q.g, card, ['library']);
    seen.length = 0; q.g.move(c2, 'battlefield'); settle(q.t);
    check(`[${label}] ${card} put onto the battlefield (not cast) → no trigger`, count(c2) === 0, { got: count(c2) });
  };
  castRow('The One Ring', 'Forest', 4, 1, 'if you cast it');
  castRow('Bringer of the Last Gift', 'Swamp', 8, 1, 'if you cast it');
  castRow('Zacama, Primal Calamity', ['Forest', 'Mountain', 'Plains'], 9, 1, 'if you cast it');
  castRow('Wakening Sun\'s Avatar', 'Plains', 8, 1, 'if you cast it from your hand');
  castRow('Cyclone Summoner', 'Island', 7, 1, 'if you cast it from your hand');
  castRow('Angel of the Dire Hour', 'Plains', 7, 1, 'if you cast it from your hand');
  // kicked: cast once with the kicker paid, once without
  const kickRow = (card, land, nLands) => {
    for (const kick of [true, false]) {
      const { t, g, put, find } = pod([card], [], { pilots: [{ wantsOptional: () => kick, wantsKicker: () => kick }] });
      for (let i = 0; i < nLands; i++) put(g, land);
      const c = find(g, card, ['library']); g.move(c, 'hand'); settle(t);
      seen.length = 0;
      const info = g.castable(c, 'hand');
      if (info && kick && !info.kicks) info.kicks = 1;
      if (info && !kick) info.kicks = 0;
      if (!info) { check(`${card} castable`, false); continue; }
      g.cast(c, info); settle(t);
      check(`[if it was kicked] ${card} ${kick ? 'kicked' : 'not kicked'} → ${kick ? 1 : 0} trigger`, count(c) === (kick ? 1 : 0), { got: count(c), kicked: c.kicked });
    }
  };
  kickRow('Skyclave Relic', 'Island', 7);
  kickRow('Nullpriest of Oblivion', 'Swamp', 7);
  kickRow('Sprouting Goblin', 'Mountain', 5);
}

console.log('intervening "if" (603.4): checked as it triggers and again as it resolves');
for (const card of ['Claim Jumper', 'Knight of the White Orchid', 'Loyal Warhound']) {
  // the opponent has more lands: it triggers; we get lands before it resolves: it does nothing
  {
    const { t, g, o, put, find } = pod([card, 'Plains', 'Plains'], ['Forest', 'Forest', 'Forest']);
    put(o, 'Forest'); put(o, 'Forest');
    const c = find(g, card, ['library']); seen.length = 0;
    t.running = true; g.move(c, 'battlefield'); g.flush(); t.collect(); t.running = false;
    const onStack = t.stack.some(it => it.trigger && (it.src === c || (it.q && it.q.src === c)) || (it.ctx && it.ctx.src === c));
    check(`${card}: the opponent controls more lands → it triggers`, count(c) === 1 && onStack, { got: count(c), onStack });
    put(g, 'Plains'); put(g, 'Plains'); put(g, 'Plains');
    const lands0 = g.bf.filter(x => x.def.isLand).length, lib0 = g.you.library.length;
    t.run(); settle(t);
    check(`${card}: we have as many lands when it resolves → it does nothing`, g.bf.filter(x => x.def.isLand).length === lands0 && g.you.library.length === lib0, { lands: g.bf.filter(x => x.def.isLand).length, lands0 });
  }
  {
    const { t, g, put, find } = pod([card, 'Plains'], []);
    put(g, 'Plains');
    const c = find(g, card, ['library']); seen.length = 0;
    g.move(c, 'battlefield'); settle(t);
    check(`${card}: no opponent has more lands → it does not trigger`, count(c) === 0, { got: count(c) });
  }
}

console.log('a trigger whose source leaves before it resolves still resolves');
for (const [card, look] of [['Solemn Simulacrum', g => g.bf.filter(x => x.def.isLand).length], ['Eternal Witness', g => g.you.hand.length], ['Mogg War Marshal', g => g.bf.filter(x => x.isToken).length]]) {
  const { t, g, find } = pod([card, 'Lightning Bolt'], []);
  if (card === 'Eternal Witness') g.move(find(g, 'Lightning Bolt', ['library']), 'graveyard');
  const c = find(g, card, ['library']);
  const before = look(g);
  t.running = true; g.move(c, 'battlefield'); g.flush(); t.collect(); t.running = false;
  g.move(c, card === 'Eternal Witness' ? 'library' : 'graveyard');
  t.run(); settle(t);
  check(`${card} left the battlefield with its trigger on the stack → the trigger still resolves`, look(g) > before - (card === 'Eternal Witness' ? 0 : 0) && look(g) >= before + 1, { before, after: look(g) });
}

console.log('"enters tapped" and "enters with" are replacements (614.1c), not triggers: what triggers sees them already');
{
  { const { t, g, put, find } = pod(['Amulet of Vigor', 'Temple of Epiphany'], []); put(g, 'Amulet of Vigor'); const am = g.bf.find(x => x.def.name === 'Amulet of Vigor'); const c = find(g, 'Temple of Epiphany', ['library']); seen.length = 0; g.move(c, 'battlefield'); const tappedOnEntry = c.tapped; settle(t);
    check('Temple of Epiphany enters tapped (no trigger for that); Amulet of Vigor sees it tapped and untaps it', tappedOnEntry && count(am) === 1 && !c.tapped && count(c) === 1, { tappedOnEntry, amulet: count(am), temple: count(c), tapped: c.tapped }); }
  { const { t, g, find } = pod(['Bojuka Bog'], []); const c = find(g, 'Bojuka Bog', ['library']); seen.length = 0; g.move(c, 'battlefield'); const tp = c.tapped; settle(t);
    check('Bojuka Bog enters tapped and its own trigger is its only one', tp && count(c) === 1, { tapped: tp, n: count(c) }); }
  { const { t, g, put, find } = pod(['Garruk\'s Uprising', 'Kalonian Hydra'], []); put(g, 'Garruk\'s Uprising'); const gu = g.bf.find(x => x.def.name === 'Garruk\'s Uprising'); const c = find(g, 'Kalonian Hydra', ['library']); seen.length = 0; g.move(c, 'battlefield');
    const ctr = (c.counters || {})['+1/+1']; settle(t);
    check('Kalonian Hydra enters with four +1/+1 counters: Garruk\'s Uprising sees a 4/4 enter', ctr === 4 && count(gu) === 1 && count(c) === 0, { ctr, uprising: count(gu), hydra: count(c) }); }
}

console.log('tokens and blinked permanents trigger again, as new objects');
{
  { const { t, g, put, find } = pod(['Soul Warden', 'Raise the Alarm', 'Plains', 'Plains'], []); put(g, 'Soul Warden'); put(g, 'Plains'); put(g, 'Plains'); const sw = g.bf.find(x => x.def.name === 'Soul Warden'); const ra = find(g, 'Raise the Alarm', ['library']); g.move(ra, 'hand'); settle(t);
    seen.length = 0; const l0 = g.you.life; g.cast(ra, g.castable(ra, 'hand')); settle(t);
    check('Soul Warden: Raise the Alarm makes two Soldier tokens together → two triggers, 2 life', count(sw) === 2 && g.you.life - l0 === 2, { n: count(sw), life: g.you.life - l0 }); }
  for (const card of ['Solemn Simulacrum', 'Eternal Witness', 'Mogg War Marshal']) {
    const { t, g, put, find } = pod([card, 'Ephemerate', 'Plains', 'Lightning Bolt'], []); put(g, 'Plains');
    g.move(find(g, 'Lightning Bolt', ['library']), 'graveyard');
    const c = put(g, card); const ep = find(g, 'Ephemerate', ['library']); g.move(ep, 'hand'); settle(t);
    seen.length = 0;
    const info = g.castable(ep, 'hand'); g.cast(ep, info); settle(t);
    check(`${card} blinked by Ephemerate → its enters trigger again (a new object)`, count(c) === 1 && c.zone === 'battlefield', { n: count(c), zone: c.zone });
  }
}

console.log('603.6a through a real effect: Living Death returns creatures together, each sees the others');
for (const [card, others, n] of [['Soul Warden', ['Llanowar Elves', 'Elvish Mystic'], 2], ["Soul's Attendant", ['Soul Warden'], 1], ['Champion of Lambholt', ['Llanowar Elves'], 1]]) for (const last of [false, true]) {
  const { t, g, put, find } = pod([card, ...others, 'Living Death'], []);
  for (let i = 0; i < 5; i++) put(g, 'Swamp');
  for (const n of last ? [...others, card] : [card, ...others]) g.move(find(g, n, ['library']), 'graveyard');
  const ld = find(g, 'Living Death', ['library']); g.move(ld, 'hand'); settle(t);
  seen.length = 0;
  g.cast(ld, g.castable(ld, 'hand')); settle(t);
  const c = g.bf.find(x => x.def.name === card);
  check(`${card} returned by Living Death with ${others.join(', ')} → ${n} trigger${n === 1 ? '' : 's'} (it sees the others enter with it; ${last ? 'it went to the graveyard last' : 'first'})`, !!c && count(c) === n, { n: c && count(c) });
}

console.log('Gandalf the White: a legendary permanent or an artifact entering or leaving makes your triggers happen again');
{
  { const { t, g, put, find } = pod(['Gandalf the White', 'Soul Warden', 'Elas il-Kor, Sadistic Pilgrim'], []); put(g, 'Gandalf the White'); const sw = put(g, 'Soul Warden'); seen.length = 0;
    g.move(find(g, 'Elas il-Kor, Sadistic Pilgrim', ['library']), 'battlefield'); settle(t);
    check('Soul Warden: Elas il-Kor (legendary) enters → 2 triggers', count(sw) === 2, { n: count(sw) }); }
  { const { t, g, put, find } = pod(['Gandalf the White', 'Soul Warden', 'Llanowar Elves'], []); put(g, 'Gandalf the White'); const sw = put(g, 'Soul Warden'); seen.length = 0;
    g.move(find(g, 'Llanowar Elves', ['library']), 'battlefield'); settle(t);
    check('Soul Warden: Llanowar Elves (neither legendary nor an artifact) enters → 1 trigger', count(sw) === 1, { n: count(sw) }); }
  { const { t, g, put, find } = pod(['Gandalf the White', 'Ichor Wellspring'], []); put(g, 'Gandalf the White'); const c = find(g, 'Ichor Wellspring', ['library']); seen.length = 0;
    const h0 = hand(g); g.move(c, 'battlefield'); settle(t);
    check('Ichor Wellspring (an artifact) enters → its trigger twice, two cards', count(c) === 2 && hand(g) - h0 === 2, { n: count(c), drew: hand(g) - h0 });
    const h1 = hand(g); g.move(c, 'graveyard'); settle(t);
    check('Ichor Wellspring leaves (put into the graveyard) → its "or is put into a graveyard" trigger twice too', hand(g) - h1 === 2, { drew: hand(g) - h1 }); }
}

console.log('a permanent put onto the battlefield by an activated ability (Loot): it enters, and what enters triggers');
{
  const { t, g, put, find } = pod(['Loot, Exuberant Explorer', 'Soul Warden', 'Hill Giant'], []);
  for (let i = 0; i < 7; i++) put(g, 'Forest');
  const loot = put(g, 'Loot, Exuberant Explorer'); const sw = put(g, 'Soul Warden');
  const hg = find(g, 'Hill Giant', ['library']); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.library.unshift(hg);
  settle(t); seen.length = 0; const l0 = g.you.life;
  const rec = loot.def.activated[0], info = g.activatable(loot, rec);
  if (info) { g.activate(loot, rec, info); settle(t); }
  check('Loot, Exuberant Explorer: {4}{G}{G}, {T} with 7 lands → Hill Giant (mana value 4) onto the battlefield', !!info && hg.zone === 'battlefield', { info: !!info, zone: hg.zone });
  check('  … and Soul Warden sees it enter (1 trigger, 1 life)', count(sw) === 1 && g.you.life - l0 === 1, { n: count(sw), life: g.you.life - l0 });
}

console.log('your own simultaneous triggers: their order is asked of their controller');
{
  const asked = [];
  const { t, g, put, find } = pod(['Soul Warden', 'Soul\'s Attendant', 'Essence Warden', 'Llanowar Elves'], [], { pilots: [{ orderTriggers: (G, q) => { asked.push(q.map(x => x.src.def.name)); q.reverse(); } }] });
  put(g, 'Soul Warden'); put(g, 'Soul\'s Attendant'); put(g, 'Essence Warden'); asked.length = 0;
  g.move(find(g, 'Llanowar Elves', ['library']), 'battlefield'); settle(t);
  check('three of your triggers at once → the seat is asked to order them, all three', asked.length === 1 && asked[0].length === 3, asked);
  const human = require('../engine2/live/human');
  const src = require('fs').readFileSync(require.resolve('../engine2/live/human'), 'utf8');
  check('the person\'s seat (engine2/live/human.js) answers orderTriggers with a prompt', /orderTriggers\(g, queue\)\s*\{\s*D\.orderTriggers/.test(src) && !!human, 'human.js orderTriggers');
}

console.log('Molten Echoes: the "As this enchantment enters, choose a creature type." line glued onto its trigger (three seats)');
{
  const mk = l => sim.loadDeck(deckOf(l));
  const pil = () => Object.assign(sim.makePilot({ interaction: 'fire' }), { chooseCreatureType: () => 'Elf' });
  const t = new Table([['Molten Echoes', 'Llanowar Elves', 'Grizzly Bears'], ['Llanowar Elves'], ['Llanowar Elves']].map((l, i) => ({ deck: mk(l), name: 'P' + (i + 1), pilot: pil() })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const [g, o, o2] = t.games;
  const find = (G, n) => ['library', 'hand', 'command'].map(z => G.you[z].find(x => x.def.name === n)).find(Boolean);
  const me = find(g, 'Molten Echoes'); g.move(me, 'battlefield'); settle(t);
  check('it chose a creature type as it entered (Elf)', me.chosenType === 'Elf', me.chosenType);
  const elves = () => g.bf.filter(x => x.def.name === 'Llanowar Elves');
  seen.length = 0; g.move(find(g, 'Llanowar Elves'), 'battlefield'); settle(t);
  const tok = elves().find(x => x.isToken);
  check('its controller\'s nontoken Elf enters: 1 trigger, a token copy of it with haste', count(me) === 1 && elves().length === 2 && !!tok && g.hasKw(tok, 'haste'), { n: count(me), elves: elves().length });
  seen.length = 0; o.move(find(o, 'Llanowar Elves'), 'battlefield'); o2.move(find(o2, 'Llanowar Elves'), 'battlefield'); settle(t);
  check('an opponent\'s Elf enters (op, op2): no trigger, no token for anyone', count(me) === 0 && o.bf.filter(x => x.isToken).length === 0 && o2.bf.filter(x => x.isToken).length === 0 && elves().length === 2, { n: count(me) });
  seen.length = 0; g.move(find(g, 'Grizzly Bears'), 'battlefield'); settle(t);
  check('its controller\'s Bear (not the chosen type) enters: no trigger', count(me) === 0, { n: count(me) });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
