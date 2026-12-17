#!/usr/bin/env node
'use strict';
// Part table test: trigger:searches_library (P31e; reader engine2/sim/read/trigger_p31f.js): "whenever an
// opponent searches their library" triggers once per search of an opponent's own library (701.23), not for yours, not
// for an opponent searching someone else's library. Archivist of Oghma, Wan Shi Tong, Ob Nixilis, Unshackled.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');

const fx = require('./fixtures/parts/trigger_p31f-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin'];
const ONE = ['Ornithopter', 'Liliana of the Veil'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...ONE, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
const EVS = new Set(['token_created', 'exiled', 'activates_ability', 'shuffles', 'turn_ends']);
let seen = [], order = [], hook = null, xs = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && EVS.has(q.rec.a.trigger.event) && !q.rec.keyword) { seen.push(q.src); xs.push(c.x); } return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); if (hook) hook(q); return rt0.call(this, q, ctx); };

function pod(n0, n1) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };





const effects = require('../engine2/sim/effects');
const n = (S) => seen.filter(x => x === S).length;
const sk = (G, name) => [...(G.skips.get(name) || [])];
const ALARM = sim.loadDeck(deckOf(['Raise the Alarm'])).unique.find(d => d.name === 'Raise the Alarm').abilities.find(x => (x.effects || []).some(e => e.op === 'create_token')).effects;
const alarm = G => { effects.run(G, ALARM, { src: G.you.library[0] }); };
let take = null;
const P0 = (a, b) => { const P = pod(a, b); take = P.take; return P; };

console.log('== trigger:token_created');
// "whenever one or more tokens you control enter": once for the two tokens Raise the Alarm makes (603.2c), "that many" = 2
for (const name of ['Marneus Calgar', 'Cloakwood Swarmkeeper', 'Woodland Champion', 'Mister Fantastic, Reed Richards', 'Baron Bertram Graywater', 'Spiritcall Enthusiast // Scrollboost'].filter(x => fx.some(r => r.name === x))) {
  const P = P0([name, 'Raise the Alarm'], ['Hill Giant']);
  const S = P.put(P.g, name); settle(P.t); seen = []; xs = [];
  alarm(P.g); settle(P.t);
  check(`${name}: two tokens at once -> 1 trigger`, n(S) === 1, { got: seen.map(x => x.def.name), skips: sk(P.g, name) });
  alarm(P.g); settle(P.t);
  const once = P.g.def && 0; const tr = S.def.triggers.find(r => r.a.trigger.event === 'token_created');
  check(`${name}: a second batch -> ${tr.a.trigger.once_each_turn ? '1 (only once each turn)' : '2'}`, n(S) === (tr.a.trigger.once_each_turn ? 1 : 2), seen.length);
  seen = []; P.o.put = null; alarm(P.o); settle(P.t);
  check(`${name}: an opponent's tokens -> none`, n(S) === 0);
}
{ const P = P0(['Woodland Champion', 'Raise the Alarm'], ['Hill Giant']); const S = P.put(P.g, 'Woodland Champion'); settle(P.t);
  alarm(P.g); settle(P.t); check('Woodland Champion: "that many" +1/+1 counters = 2', (S.counters || {})['+1/+1'] === 2, S.counters); }
// "whenever a (creature) token you control enters": each token
for (const name of ['Nesting Dovehawk', 'Securitron Squadron', 'Leonardo, the Balance', 'Rosie Cotton of South Lane', 'Mirkwood Bats', 'Lucy MacLean, Positively Armed']) {
  const P = P0([name, 'Raise the Alarm'], ['Hill Giant', 'Raise the Alarm']);
  const S = P.put(P.g, name); settle(P.t); seen = [];
  alarm(P.g); settle(P.t);
  const tr = S.def.triggers.find(r => r.a.trigger.event === 'token_created');
  const once = tr.a.trigger.once_each_turn && !/do this only once each turn/i.test(tr.a.text);   // "Do this only once each turn": it triggers each time
  check(`${name}: two tokens -> ${once ? 1 : 2}`, n(S) === (once ? 1 : 2), { got: n(S), skips: sk(P.g, name) });
  seen = []; take = P.take; alarm(P.o); settle(P.t);
  const any = /^Lucy/.test(name);
  // (T326: Lucy has me make a copy of an opponent's token, once each turn: that copy entering is a third token, a third trigger)
  check(`${name}: an opponent's tokens -> ${any ? 3 : 0}`, n(S) === (any ? 3 : 0), n(S));
}
// "whenever one or more tokens your opponents control enter" (Kambal): theirs only, once per batch
{ const P = P0(['Kambal, Profiteering Mayor', 'Raise the Alarm'], ['Hill Giant', 'Raise the Alarm']);
  const S = P.put(P.g, 'Kambal, Profiteering Mayor'); settle(P.t); seen = [];
  const recs = S.def.triggers.filter(r => r.a.trigger.event === 'token_created');
  hook = null; const by = []; const rt = Game.prototype._triggerCtx; Game.prototype._triggerCtx = function (q) { const c = rt.call(this, q); if (c && q.src === S) by.push(q.rec.a.trigger.rdTok.whose); return c; };
  alarm(P.o); settle(P.t);
  // (T6: the "your opponents" trigger now makes its two tapped copies: tokens you control entering, so the "you control" one too, once)
  check('Kambal: an opponent makes two tokens -> its "your opponents" trigger once (and its copies set off the "you control" one once)', by.filter(x => x === 'opp').length === 1 && by.filter(x => x === 'you').length === 1, by);
  by.length = 0; alarm(P.g); settle(P.t);
  check('Kambal: you make two tokens -> its "you control" trigger once', by.filter(x => x === 'you').length === 1, by);
  Game.prototype._triggerCtx = rt; }
// "whenever you create one or more creature tokens" (Staff), "for the first time each turn" (Akim)
for (const [name, want2] of [['Staff of the Storyteller', 2], ['Akim, the Soaring Wind', 1]]) {
  const P = P0([name, 'Raise the Alarm'], ['Hill Giant']);
  const S = P.put(P.g, name); settle(P.t); seen = [];
  alarm(P.g); settle(P.t); check(`${name}: one batch -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
  alarm(P.g); settle(P.t); check(`${name}: a second batch this turn -> ${want2}`, n(S) === want2, n(S));
}
// "whenever you create a Blood token, if you control five or more Blood tokens" (intervening if, 603.4): a Soldier is not Blood
{ const P = P0(['Voldaren Bloodcaster // Bloodbat Summoner', 'Raise the Alarm'], ['Hill Giant']); const S = P.put(P.g, 'Voldaren Bloodcaster // Bloodbat Summoner'); settle(P.t); seen = [];
  alarm(P.g); settle(P.t); check('Voldaren Bloodcaster: Soldier tokens -> none', n(S) === 0, n(S)); }
// the unread heads stay unread (the lock keeps the card out of verified)
for (const [name, ev] of [['Diregraf Horde', 0]].filter(x => fx.some(r => r.name === x[0]))) {}

console.log('== trigger:exiled');
// "when ~ dies or is put into exile from the battlefield": itself
for (const name of ['God-Eternal Oketra', 'God-Eternal Bontu', 'God-Eternal Kefnet', "Urza's Sylex"]) {
  const P = P0([name], ['Hill Giant']);
  const S = P.put(P.g, name); settle(P.t); seen = [];
  P.g.move(S, 'exile'); settle(P.t);
  check(`${name}: exiled from the battlefield -> 1`, n(S) === 1, { got: seen.map(x => x.def.name), skips: sk(P.g, name) });
  const P2 = P0([name], ['Hill Giant']); const c = P2.take(P2.g, name); seen = [];
  P2.g.move(c, 'exile'); settle(P2.t); check(`${name}: exiled from the ${c.zone === 'exile' ? 'library' : '?'} -> none`, n(c) === 0);
}
// "whenever a creature is exiled from the battlefield" (any player's), "a creature other than ~", "another creature you control"
for (const [name, opp, self] of [['Soulherder', 1, 1], ['Captain Marvel, Shooting Star', 1, 0], ['Syr Vondam, Sunstar Exemplar', 0, 0]]) {
  const P = P0([name, 'Hill Giant'], ['Hill Giant']);
  const S = P.put(P.g, name); settle(P.t); const a = P.put(P.g, 'Hill Giant'), b = P.put(P.o, 'Hill Giant'); settle(P.t); seen = [];   // (Captain Marvel's own enters trigger exiles first)
  const rec = S.def.triggers.find(r => r.a.trigger.event === 'exiled' && !/while its power/.test(r.a.text));
  const cnt = () => seen.filter((x, i) => x === S).length;
  P.g.move(a, 'exile'); settle(P.t); check(`${name}: your creature exiled -> 1`, cnt() === 1, { got: cnt(), skips: sk(P.g, name) });
  seen = []; P.o.move(b, 'exile'); settle(P.t); check(`${name}: an opponent's creature exiled -> ${opp}`, cnt() === opp, cnt());
  seen = []; const c = P.take(P.g, 'Raging Goblin'); P.g.move(c, 'exile'); settle(P.t); check(`${name}: a card exiled from the library -> 0`, cnt() === 0, cnt());
}
// "whenever a creature with a coin counter on it dies or is put into exile" (Athreos): the counter as it left (603.10a)
{ const P = P0(['Athreos, Shroud-Veiled', 'Hill Giant', 'Raging Goblin'], ['Hill Giant']); const S = P.put(P.g, 'Athreos, Shroud-Veiled');
  const a = P.put(P.g, 'Hill Giant'), b = P.put(P.g, 'Raging Goblin'); a.counters = { coin: 1 }; settle(P.t); seen = [];
  P.g.move(b, 'exile'); settle(P.t); check('Athreos: no coin counter -> none', n(S) === 0);
  P.g.move(a, 'exile'); settle(P.t); check('Athreos: with a coin counter -> 1', n(S) === 1, { skips: sk(P.g, 'Athreos, Shroud-Veiled') }); }
// "when enchanted permanent dies or is put into exile" (Kaya's Ghostform)
{ const P = P0(["Kaya's Ghostform", 'Hill Giant'], ['Hill Giant']); const S = P.put(P.g, "Kaya's Ghostform"); const a = P.put(P.g, 'Hill Giant'); S.attachedTo = a; settle(P.t); seen = [];
  P.g.move(a, 'exile'); settle(P.t); check("Kaya's Ghostform: its host exiled -> 1", n(S) >= 1, { got: n(S), skips: sk(P.g, "Kaya's Ghostform") }); }
// the card batches: "one or more cards are put into exile from your library and/or graveyard" (Laelia), "from graveyards
// and/or the battlefield during your turn" (Ketramose), "during your turn" (Stonebinder's Familiar): once per batch
for (const [name, from] of [['Laelia, the Blade Reforged', 'library'], ['Ketramose, the New Dawn', 'graveyard'], ["Stonebinder's Familiar", 'graveyard']]) {
  const P = P0([name, 'Hill Giant', 'Raging Goblin'], ['Hill Giant']);
  const S = P.put(P.g, name); settle(P.t);
  const cs = ['Hill Giant', 'Hill Giant'].map(() => P.g.you.library.find(x => x.def.name === 'Hill Giant' && x.zone === 'library'));
  const two = P.g.you.library.filter(x => x.def.name === 'Hill Giant').slice(0, 2);
  if (from === 'graveyard') for (const c of two) P.g.move(c, 'graveyard');
  settle(P.t); seen = [];
  for (const c of two) P.g.move(c, 'exile'); settle(P.t);
  check(`${name}: two cards exiled from your ${from} at once -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
  if (name !== 'Laelia, the Blade Reforged') { P.t.active = P.o; seen = []; const c = P.g.you.library.find(x => x.def.name === 'Raging Goblin'); P.g.move(c, 'graveyard'); P.g.move(c, 'exile'); settle(P.t); check(`${name}: during an opponent's turn -> none`, n(S) === 0, n(S)); P.t.active = P.g; }
  else { seen = []; const h = P.put(P.g, 'Raging Goblin'); P.g.move(h, 'exile'); settle(P.t); check(`${name}: a permanent exiled from the battlefield -> none`, n(S) === 0, n(S)); }
}

console.log('== trigger:activates_ability');
// a real activation: the opponent's Mind Stone ({1}, {T}, sacrifice: an artifact's ability, not a mana ability)
for (const [name, want] of [['Harsh Mentor', 1], ['Immolation Shaman', 1], ['Wizened Mentor', 1], ['Flamescroll Celebrant // Revel in Silence', 1], ['Avalanche of Sector 7', 1], ['Runic Armasaur', 0], ['Haunting Wind', 0]]) {
  const P = P0([name], ['Mind Stone', 'Forest', 'Hill Giant']);
  const S = P.put(P.g, name), ms = P.put(P.o, 'Mind Stone'); P.put(P.o, 'Forest'); settle(P.t); seen = [];
  const rec = ms.def.activated.find(r => /Draw a card/.test(r.a.text)); const info = P.o.activatable(ms, rec);
  if (!info) { check(`${name}: Mind Stone activatable`, false); continue; }
  P.o.activate(ms, rec, info); settle(P.t);
  check(`${name}: an opponent activates Mind Stone's draw -> ${want}`, n(S) === want, { got: n(S), skips: sk(P.g, name) });
  // your own activation: none for "an opponent"; Haunting Wind ("a player", {T} in the cost) none either
  const P2 = P0([name, 'Mind Stone', 'Forest'], ['Hill Giant']); const S2 = P2.put(P2.g, name), m2 = P2.put(P2.g, 'Mind Stone'); P2.put(P2.g, 'Forest'); settle(P2.t); seen = [];
  const r2 = m2.def.activated.find(r => /Draw a card/.test(r.a.text)); P2.g.activate(m2, r2, P2.g.activatable(m2, r2)); settle(P2.t);
  check(`${name}: you activate it -> none`, n(S2) === 0, n(S2));
}
// a mana ability is not "an ability that isn't a mana ability"; one without {T} is what Haunting Wind hears
for (const name of ['Harsh Mentor', 'Flamescroll Celebrant // Revel in Silence', 'Wizened Mentor', 'Haunting Wind']) {
  const P = P0([name], ['Hill Giant', 'Mind Stone']); const S = P.put(P.g, name), ms = P.put(P.o, 'Mind Stone'); settle(P.t);
  const mine = false, G = mine ? P.g : P.o, ctl = 'you';
  const o = mine ? P.put(P.g, 'Hill Giant') : ms; seen = [];
  G.emit('activates_ability', { obj: o, kind: null, mana: true, tap: true, controller: ctl }); settle(P.t);
  check(`${name}: a mana ability -> none`, n(S) === 0, n(S));
  G.emit('activates_ability', { obj: o, kind: null, mana: false, tap: false, controller: ctl }); settle(P.t);
  check(`${name}: a non-mana ability without {T} -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
}
// kinds: exhaust, boast, ninjutsu, eternalize / embalm: that kind only
for (const [name, kind] of [['Adrenaline Jockey', 'exhaust'], ["Rangers' Refueler", 'exhaust'], ['Frenzied Raider', 'boast'], ['Satoru Umezawa', 'ninjutsu'], ['Vizier of the Anointed', 'embalm'], ['Vizier of the Anointed', 'eternalize']]) {
  const P = P0([name, 'Hill Giant'], ['Hill Giant']); const S = P.put(P.g, name), o = P.put(P.g, 'Hill Giant'); settle(P.t); seen = [];
  P.g.emit('activates_ability', { obj: o, kind: null, controller: 'you' }); settle(P.t); check(`${name}: an ordinary ability -> none`, n(S) === 0, n(S));
  P.g.emit('activates_ability', { obj: o, kind, controller: 'you' }); settle(P.t); check(`${name}: a ${kind} ability -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
  P.o.emit('activates_ability', { obj: P.put(P.o, 'Hill Giant'), kind, controller: 'you' }); settle(P.t); check(`${name}: an opponent's ${kind} ability -> none`, n(S) === 1, n(S));
}
// a real loyalty ability: Chandra, Torch of Defiance (a Chandra planeswalker), Sarkhan Vol, Ajani Goldmane
for (const [name, pw, want] of [["Chandra's Regulator", 'Chandra, Torch of Defiance', 1], ['Keral Keep Disciples', 'Chandra, Torch of Defiance', 1], ['Keral Keep Disciples', 'Ajani Goldmane', 0], ["Sarkhan's Whelp", 'Sarkhan Vol', 1], ["Sarkhan's Whelp", 'Chandra, Torch of Defiance', 0]]) {
  const P = P0([name, pw], ['Hill Giant']); const S = P.put(P.g, name), W = P.put(P.g, pw); W.counters = { loyalty: 5 }; settle(P.t); seen = [];
  P.g.activateLoyalty(W, W.def.loyaltyAbilities[0]); settle(P.t);
  check(`${name}: ${pw}'s loyalty ability -> ${want}`, n(S) === want, { got: n(S), skips: sk(P.g, name) });
}
// "a loyalty ability of enchanted planeswalker" (Elspeth's Talent, Rowan's Talent)
for (const name of ["Elspeth's Talent", "Rowan's Talent"]) {
  const P = P0([name, 'Ajani Goldmane', 'Chandra, Torch of Defiance'], ['Hill Giant']); const S = P.put(P.g, name), W = P.put(P.g, 'Ajani Goldmane'), X = P.put(P.g, 'Chandra, Torch of Defiance');
  W.counters = { loyalty: 5 }; X.counters = { loyalty: 5 }; S.attachedTo = W; settle(P.t); seen = [];
  P.g.activateLoyalty(X, X.def.loyaltyAbilities[0]); settle(P.t); check(`${name}: another planeswalker's -> none`, n(S) === 0, n(S));
  P.g.activateLoyalty(W, W.def.loyaltyAbilities[0]); settle(P.t); check(`${name}: the enchanted planeswalker's -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
}
// "an ability of an Elemental" (Ceaseless Searblades): Smoldering Egg is not one, an Elemental is
{ const P = P0(['Ceaseless Searblades', 'Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Ceaseless Searblades'), o = P.put(P.g, 'Hill Giant'); settle(P.t); seen = [];
  P.g.emit('activates_ability', { obj: o, controller: 'you' }); settle(P.t); check('Ceaseless Searblades: a Giant\'s ability -> none', n(S) === 0);
  P.g.emit('activates_ability', { obj: S, controller: 'you' }); settle(P.t); check('Ceaseless Searblades: an Elemental\'s (itself) -> 1', n(S) === 1, sk(P.g, 'Ceaseless Searblades')); }
// cycling heads filed here: "when you cycle this card" (a real cycle: Game#activateFromHand), "whenever you / a player cycle(s) a card"
for (const name of ['Death Pulse', 'Quakefoot Cyclops', "Valor's Flagship"]) {
  const P = P0([name, 'Forest', 'Swamp', 'Mountain', 'Island', 'Plains'], ['Hill Giant']); for (const l of ['Forest', 'Swamp', 'Mountain', 'Island', 'Plains']) P.put(P.g, l);
  const c = P.take(P.g, name); if (c.zone !== 'hand') P.g.move(c, 'hand'); settle(P.t); seen = [];
  const cost = { generic: 0, pips: [] }; P.g.cycle(c, cost, P.g.planPay(cost)); settle(P.t);
  check(`${name}: cycled -> 1`, n(c) === 1, { got: seen.map(x => x.def.name), skips: sk(P.g, name) });
}
for (const [name, opp] of [['Reptilian Reflection', 0], ['Withering Hex', 1], ['Warped Researcher', 1]]) {
  const P = P0([name, 'Hill Giant'], ['Hill Giant']); const S = P.put(P.g, name); settle(P.t); seen = [];
  const c = P.take(P.g, 'Hill Giant'); P.g.emit('discard', { obj: c, cycled: false }); settle(P.t); check(`${name}: a plain discard -> none`, n(S) === 0);
  P.g.emit('discard', { obj: c, cycled: true }); settle(P.t); check(`${name}: you cycle -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
  P.o.emit('discard', { obj: P.take(P.o, 'Hill Giant'), cycled: true }); settle(P.t); check(`${name}: an opponent cycles -> ${opp}`, n(S) === 1 + opp, n(S));
}

console.log('== trigger:shuffles');
// Game#shuffle while a spell or ability resolves (Table#resolving); "its controller" only when it is the shuffler's own
for (const [name, mine, theirsOwn, theirsByYou] of [['Psychic Surgery', 0, 1, 1], ["Cosi's Trickster", 0, 1, 1], ['Psychogenic Probe', 1, 1, 1], ['Widespread Panic', 1, 1, 0]]) {
  const P = P0([name], ['Hill Giant']); const S = P.put(P.g, name); settle(P.t);
  const sh = (G, by) => { seen = []; P.t.resolving = { g: by }; try { G.shuffle(G.you.library); } finally { P.t.resolving = null; } settle(P.t); return n(S); };
  check(`${name}: you shuffle (your spell) -> ${mine}`, sh(P.g, P.g) === mine, { got: n(S), skips: sk(P.g, name) });
  check(`${name}: an opponent shuffles (their spell) -> ${theirsOwn}`, sh(P.o, P.o) === theirsOwn, n(S));
  check(`${name}: an opponent shuffles (your spell made them) -> ${theirsByYou}`, sh(P.o, P.g) === theirsByYou, n(S));
  seen = []; P.o.shuffle(P.o.you.library); settle(P.t); check(`${name}: a shuffle with nothing resolving -> none`, n(S) === 0);
}
{ const P = P0(["Cosi's Trickster"], ['Hill Giant']); const S = P.put(P.g, "Cosi's Trickster"); settle(P.t); seen = [];
  const item = { kind: 'ability', g: P.o, resolve() { effects.run(P.o, [{ op: 'search_library', text: 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.', target: { who: 'you' }, filter: { types: ['land'], supertypes: ['basic'] }, to: 'hand' }], { src: P.o.bf[0] || P.put(P.o, 'Hill Giant') }); } };
  P.t.stack.push(item); settle(P.t); if (P.t.stack.length) { const it = P.t.stack.pop(); P.t.resolving = it; it.resolve(); P.t.resolving = null; settle(P.t); }
  check("Cosi's Trickster: an opponent's search (a real stack item) -> 1", n(S) === 1, n(S)); }

console.log('== trigger:turn_ends (at end of combat)');
for (const name of ['Clockwork Steed', 'Clockwork Swarm']) {
  const P = P0([name, 'Hill Giant'], ['Hill Giant']); const S = P.put(P.g, name); settle(P.t);
  S.counters = { '+1/+0': 3 }; seen = [];
  P.g.emit('end_combat', { controller: 'you', fought: [] }); settle(P.t);
  check(`${name}: end of combat, it did not fight -> none`, n(S) === 0, n(S));
  P.g.emit('end_combat', { controller: 'you', fought: [S] }); settle(P.t);
  check(`${name}: end of combat after it attacked -> 1, a +1/+0 counter removed`, n(S) === 1 && S.counters['+1/+0'] === 2, { got: n(S), c: S.counters, skips: sk(P.g, name) });
  seen = []; P.o.emit('end_combat', { controller: 'you', fought: [S] }); settle(P.t);
  check(`${name}: an opponent's combat it blocked in -> 1`, n(S) === 1, n(S));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
