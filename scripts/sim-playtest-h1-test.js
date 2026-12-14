#!/usr/bin/env node
'use strict';
// engine2/sim (H1): the owner's Helga, Skittish Seer deck, card by card. Each card that was blocked or only "unproven" in the strict deck check
// is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no DB;
// `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-h1.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const F_hasSub = require('../engine2/sim/filter').hasSub;
const fx = require('./fixtures/playtest-cards-h1.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const named = (g, n) => g.bf.filter(o => o.def.name === n || o.def.name.split(' // ')[0] === n);
const tokens = (g, n) => g.bf.filter(o => o.isToken && o.def.name === n);
const logOf = g => g.log.map(l => l.text || String(l));
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
const castFrom = (g, put, name, mode) => { const o = put(g, name, 'hand'); const info = g.castable(o, mode || 'hand'); if (info) { g.cast(o, info); g.flush(); } return { o, info }; };
const activate = (t, g, o, k) => { const rec = o.def.activated[k || 0]; const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); g.flush(); t.run(); } return info; };

console.log("module: H1 (Helga deck)");
const top = (g, names) => { for (const n of names.slice().reverse()) { const o = g.you.library.find(x => x.def.name === n && !x._topped); if (!o) throw new Error('not in library: ' + n); o._topped = true; g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); } };

// ───────────────────────────── Deep Space 9 ─────────────────────────────
console.log('Deep Space 9 — "When Deep Space 9 enters and at the beginning of your upkeep, exile the top four cards of your library. Put all permanent cards exiled this way onto the battlefield." / Station / "9+ | Creatures you control get +3/+3."');
{
  const { t, g, put } = pod([['Deep Space 9', 'Hill Giant', 'Craw Wurm', 'Divination', 'Sol Ring', 'Lightning Bolt', 'Memnite', 'Brainstorm', 'Wall of Wood', 'Llanowar Elves', 'Serra Angel'], ['Raging Goblin', 'Memnite']]);
  const me = g[0], op = g[1];
  const old = put(me, 'Serra Angel', 'exile');
  top(me, ['Hill Giant', 'Divination', 'Sol Ring', 'Forest', 'Llanowar Elves']);
  me.move(me.you.library.find(o => o.def.name === 'Deep Space 9'), 'hand');
  const lib0 = me.you.library.length;
  const ds = put(me, 'Deep Space 9');
  const z = n => (me.you.exile.concat(me.bf, me.you.hand, me.you.graveyard, me.you.library).find(o => o.def.name === n) || {}).zone;
  check('enters: the top four cards are exiled (library 4 smaller)', me.you.library.length === lib0 - 4, lib0 - me.you.library.length);
  check('…the permanent cards among them (Hill Giant, Sol Ring, Forest) are put onto the battlefield', ['Hill Giant', 'Sol Ring'].every(n => z(n) === 'battlefield') && me.bf.filter(o => o.def.name === 'Forest' && o._topped).length === 1, ['Hill Giant', 'Sol Ring'].map(z));
  check('…the nonpermanent card (Divination) stays in exile', z('Divination') === 'exile');
  check('…the fifth card (Llanowar Elves) is untouched, now on top', me.you.library[0].def.name === 'Llanowar Elves', me.you.library[0].def.name);
  check('…a permanent card that was already in exile (Serra Angel) stays there', old.zone === 'exile', old.zone);
  // at the beginning of your upkeep
  top(me, ['Craw Wurm', 'Lightning Bolt', 'Memnite', 'Brainstorm']);
  const l1 = me.you.library.length;
  t.active = op; op.emit('upkeep'); op.flush(); t.settle(); me.flush();
  check('not at the beginning of an opponent\'s upkeep', me.you.library.length === l1, l1 - me.you.library.length);
  t.active = me; me.emit('upkeep'); me.flush();
  check('at the beginning of your upkeep: four more exiled; Craw Wurm and Memnite onto the battlefield, Lightning Bolt and Brainstorm stay exiled', me.you.library.length === l1 - 4 && z('Craw Wurm') === 'battlefield' && z('Memnite') === 'battlefield' && z('Lightning Bolt') === 'exile' && z('Brainstorm') === 'exile', ['Craw Wurm', 'Memnite', 'Lightning Bolt', 'Brainstorm'].map(z));
  check('…Divination (exiled earlier) is still in exile', z('Divination') === 'exile');
  check('nothing skipped but the verification gate', skipsOf(me, 'Deep Space 9').every(r => /not yet verified/.test(r)), skipsOf(me, 'Deep Space 9'));
  // station and 9+
  const giant = me.bf.find(o => o.def.name === 'Hill Giant'), wurm = me.bf.find(o => o.def.name === 'Craw Wurm'), mem = me.bf.find(o => o.def.name === 'Memnite');
  const opGob = put(op, 'Raging Goblin');
  check('below 9 counters: no pump (Hill Giant 3/3), and Deep Space 9 is never a creature (no P/T box)', me.chars(giant).power === 3 && !me.isCreature(ds));
  const st = ds.def.activated.find(r => r.station);
  wurm.sick = true;
  const info = me.activatable(ds, st);
  check('station: activatable as a sorcery by tapping another creature (a summoning-sick one too)', !!info);
  t.active = op; check('…not on another player\'s turn', !me.activatable(ds, st)); t.active = me;
  me.activate(ds, st, Object.assign({}, info, { tapOther: wurm })); me.flush(); t.run && t.run();
  check('tapping Craw Wurm (power 6): six charge counters, Craw Wurm tapped', (ds.counters || {}).charge === 6 && wurm.tapped, ds.counters);
  check('6 counters: still no pump', me.chars(giant).power === 3);
  giant.sick = true;
  check('the AI stations once a turn per permanent (its policy, so it keeps blockers)', !me.activatable(ds, st));
  me.isHuman = true; const info2 = me.activatable(ds, st); me.isHuman = false;
  check('…but the rules allow it again: the person may station a second time this turn', !!info2);
  me.activate(ds, st, Object.assign({}, info2, { tapOther: giant })); me.flush(); t.run && t.run();
  check('tapping Hill Giant (power 3): nine counters', (ds.counters || {}).charge === 9, ds.counters);
  check('9+: creatures you control get +3/+3 (Hill Giant 6/6, Memnite 4/4, Craw Wurm 9/7)', me.chars(giant).power === 6 && me.chars(giant).toughness === 6 && me.chars(mem).power === 4 && me.chars(wurm).toughness === 7, [me.chars(giant), me.chars(mem), me.chars(wurm)]);
  check('…not an opponent\'s creature (Raging Goblin 1/1)', op.chars(opGob).power === 1, op.chars(opGob));
  check('…Deep Space 9 is still not a creature', !me.isCreature(ds));
}

// ───────────────────────────── Evendo, Waking Haven ─────────────────────────────
console.log('Evendo, Waking Haven — "This land enters tapped. {T}: Add {G}. Station … 12+ | {G}, {T}: Add {G} for each creature you control."');
{
  const { t, g, put } = pod([['Evendo, Waking Haven', 'Hill Giant', 'Llanowar Elves x2', 'Memnite', 'Craw Wurm x2', 'Kraken Hatchling'], ['Raging Goblin']]);
  const me = g[0], op = g[1];
  const ev = me.you.library.find(o => o.def.name === 'Evendo, Waking Haven'); me.move(ev, 'hand');
  me.playLand(ev); me.flush();
  check('played from the hand, it enters tapped', ev.zone === 'battlefield' && ev.tapped, [ev.zone, ev.tapped]);
  check('nothing skipped but the verification gate', skipsOf(me, 'Evendo, Waking Haven').every(r => /not yet verified/.test(r)), skipsOf(me, 'Evendo, Waking Haven'));
  check('tapped: no mana from it', !me.sources().some(x => x.obj === ev));
  ev.tapped = false; me.dirty();
  const src = () => me.sources().filter(x => x.obj === ev);
  check('{T}: Add {G} — one green, and only that below 12 counters', src().length === 1 && JSON.stringify(src()[0].options ? src()[0].options.map(o => o.units) : src()[0].units) === JSON.stringify(src()[0].options ? [['G']] : ['G']), src().map(x => x.options || x.units));
  check('Evendo is a land, not a creature (no P/T box)', !me.isCreature(ev));
  const wurm = put(me, 'Craw Wurm'), giant = put(me, 'Hill Giant'), elf = put(me, 'Llanowar Elves'), mem = put(me, 'Memnite');
  wurm.sick = true; giant.sick = true;
  const st = ev.def.activated.find(r => r.station);
  const i1 = me.activatable(ev, st);
  check('station: tap another creature, as a sorcery', !!i1);
  me.activate(ev, st, Object.assign({}, i1, { tapOther: wurm })); me.flush();
  me.isHuman = true; const i2 = me.activatable(ev, st); me.isHuman = false;
  check('…a second time the same turn with another creature (the person: no once-a-turn limit)', !!i2);
  me.activate(ev, st, Object.assign({}, i2, { tapOther: giant })); me.flush();
  check('Craw Wurm (6) + Hill Giant (3): nine charge counters; Evendo itself stays untapped', (ev.counters || {}).charge === 9 && !ev.tapped, [ev.counters, ev.tapped]);
  check('at 9: still only {T}: Add {G}', src().length === 1);
  ev.counters.charge = 12; me.dirty();
  const big = src()[0];
  check('at 12+: {G}, {T}: Add {G} for each creature you control (4: Craw Wurm, Hill Giant, Llanowar Elves, Memnite) — pays {G}, makes GGGG', !!big && big.inputPips.join('') === 'G' && !big.input && big.units.join('') === 'GGGG', big && [big.inputPips, big.input, big.units]);
  check('…and the 12+ ability is read whole: no gap recorded for it (its "12+" is the striation, not a mana condition)', skipsOf(me, 'Evendo, Waking Haven').every(r => /not yet verified/.test(r)), skipsOf(me, 'Evendo, Waking Haven'));
  // the same card data loaded again (a second table from the same snapshot, as the deck check's games do): the mana
  // ability's reading cached on the data must not be the one made before the striation's condition came off
  { const p2 = pod([['Evendo, Waking Haven', 'Hill Giant', 'Llanowar Elves x2'], ['Raging Goblin']]), me2 = p2.g[0];
    const ev2 = p2.put(me2, 'Evendo, Waking Haven'); p2.put(me2, 'Hill Giant'); p2.put(me2, 'Llanowar Elves'); p2.put(me2, 'Llanowar Elves'); ev2.tapped = false; ev2.counters = { charge: 12 }; me2.dirty();
    const b2 = [].concat(...me2.sources().filter(x => x.obj === ev2).map(x => x.options || [x])).find(x => (x.inputPips || []).length);
    check('…a second load of the same card data: 12+ still makes {G} per creature (three: GGG) and records no gap', !!b2 && b2.units.join('') === 'GGG' && skipsOf(me2, 'Evendo, Waking Haven').every(r => /not yet verified/.test(r)), [b2 && b2.units, skipsOf(me2, 'Evendo, Waking Haven')]); }
  const elf2 = put(me, 'Kraken Hatchling'); me.dirty();
  check('…a fifth creature: five', src()[0].units.length === 5, src()[0].units);
  // nothing else makes {G}: the plain {T}: Add {G} still pays for a green spell
  for (const o of me.bf) if (o !== ev) o.tapped = true;
  me.dirty();
  const elves2 = me.you.library.find(o => o.def.name === 'Llanowar Elves'); me.move(elves2, 'hand');
  check('only Evendo untapped (12+): it still pays {G} for Llanowar Elves with its {T}: Add {G}', !!me.castable(elves2, 'hand'), me.sources().map(x => [x.obj.def.name, x.units, x.inputPips]));
  const wurm2 = me.you.library.find(o => o.def.name === 'Craw Wurm'); me.move(wurm2, 'hand');
  check('…but alone it cannot pay Craw Wurm ({4}{G}{G}): its 12+ ability needs {G} from elsewhere', !me.castable(wurm2, 'hand'));
  put(me, 'Forest'); me.dirty();
  check('one Forest: its {G} into Evendo makes five {G} — still one short of six', !me.castable(wurm2, 'hand'));
  put(me, 'Forest'); me.dirty();
  check('two Forests: {G} into Evendo (five {G}) + the other Forest = six: Craw Wurm castable (without the 12+ ability: three mana)', !!me.castable(wurm2, 'hand'));
  const l0 = me.you.life; me.cast(wurm2, me.castable(wurm2, 'hand')); me.flush(); t.run && t.run();
  check('…cast: Craw Wurm resolves, Evendo and both Forests are tapped', wurm2.zone === 'battlefield' && ev.tapped && me.bf.filter(o => o.def.name === 'Forest').every(o => o.tapped), [wurm2.zone, ev.tapped]);
}

// A new turn for seat `a` at the pod (as Table#seatTurn does it), straight into its first main phase.
let turnNo = 1;
function turnOf(t, a) {
  turnNo++; t.round = turnNo; t.active = a;
  for (const v of t.games) {
    v.turn = turnNo; v.you.drawnThisTurn = 0; v.you.spellsThisTurn = 0; v.you.creatureSpellsThisTurn = 0;
    if (v === a) { v.turnKey = 'y' + turnNo; v.turnSeq = (v.turnSeq || 0) + 1; v.actingOpp = null; v._phase('main1'); }
    else { v.turnKey = 'o' + a.seat + ':' + turnNo; v._phase('opp'); v.actingOpp = v.opps.find(p => p.game === a); }
  }
}

// ───────────────────────────── The Council of Four ─────────────────────────────
console.log('The Council of Four — "Whenever a player draws their second card during their turn, you draw a card. Whenever a player casts their second spell during their turn, you create a 2/2 white Knight creature token."');
{
  const { t, g, put } = pod([['The Council of Four', 'Memnite x3', 'Ornithopter x2'], ['Memnite x3', 'Ornithopter x2'], ['Memnite x2']]);
  const me = g[0], op = g[1], op2 = g[2];
  const cf = put(me, 'The Council of Four');
  check('nothing skipped', !skipsOf(me, 'The Council of Four').length, skipsOf(me, 'The Council of Four'));
  const knights = () => me.bf.filter(o => o.isToken && /Knight/.test(o.def.name)).length;
  const hand = () => me.you.hand.length;
  // an opponent's turn: their draws
  turnOf(t, op);
  let h0 = hand(); op.draw(1); op.flush(); t.settle(); me.flush();
  check('an opponent draws their first card during their turn: nothing', hand() === h0, hand() - h0);
  op.draw(1); op.flush(); t.settle(); me.flush();
  check('…their second card: you draw a card', hand() === h0 + 1, hand() - h0);
  op.draw(1); op.flush(); t.settle(); me.flush();
  check('…their third: nothing more', hand() === h0 + 1, hand() - h0);
  h0 = hand(); op2.draw(2); op2.flush(); t.settle(); me.flush();
  check('another opponent draws two cards during the first opponent\'s turn (not their turn): nothing', hand() === h0, hand() - h0);
  h0 = hand(); me.draw(2); me.flush(); t.settle();
  check('you draw two during an opponent\'s turn (not your turn): only those two', hand() === h0 + 2, hand() - h0);
  // their spells
  const cast = (h, n) => { const o = h.you.library.find(x => x.def.name === n) || h.you.hand.find(x => x.def.name === n); if (o.zone !== 'hand') h.move(o, 'hand'); const i = h.castable(o, 'hand'); h.cast(o, i); h.flush(); t.settle(); for (const v of t.games) v.flush(); return o; };
  let k0 = knights();
  cast(op, 'Memnite');
  check('an opponent casts their first spell during their turn: no Knight', knights() === k0, knights() - k0);
  cast(op, 'Ornithopter');
  check('…their second spell: you create a 2/2 white Knight', knights() === k0 + 1, knights() - k0);
  const kn = me.bf.find(o => o.isToken && /Knight/.test(o.def.name));
  check('…the token is a 2/2 white Knight creature', !!kn && me.isCreature(kn) && me.chars(kn).power === 2 && me.chars(kn).toughness === 2 && (kn.def.colors || []).join('') === 'W' && F_hasSub(me, kn, 'knight'), kn && [me.chars(kn), kn.def.colors, kn.def.subLc]);
  cast(op, 'Memnite');
  check('…their third: no more', knights() === k0 + 1, knights() - k0);
  // your turn
  turnOf(t, me);
  k0 = knights(); h0 = hand();
  me.draw(1); me.flush();
  check('your turn, your first draw: nothing', hand() === h0 + 1, hand() - h0);
  me.draw(1); me.flush(); t.settle(); me.flush();
  check('…your second card: you draw a card (that third draw triggers nothing)', hand() === h0 + 3, hand() - h0);
  cast(me, 'Memnite');
  check('your first spell: no Knight', knights() === k0);
  cast(me, 'Ornithopter');
  check('your second spell during your turn: a Knight', knights() === k0 + 1, knights() - k0);
  op.draw(2); op.flush(); t.settle(); me.flush();
  check('an opponent draws two during your turn: nothing', hand() === h0 + 3 - 2, hand() - h0);
}

// ───────────────────────────── Primal Empathy ─────────────────────────────
console.log('Primal Empathy — "At the beginning of your upkeep, draw a card if you control a creature with the greatest power among creatures on the battlefield. Otherwise, put a +1/+1 counter on a creature you control."');
{
  const { t, g, put } = pod([['Primal Empathy', 'Hill Giant', 'Llanowar Elves', 'Craw Wurm'], ['Craw Wurm', 'Hill Giant'], ['Memnite']]);
  const me = g[0], op = g[1];
  const pe = put(me, 'Primal Empathy');
  const giant = put(me, 'Hill Giant'), elf = put(me, 'Llanowar Elves');
  const opWurm = put(op, 'Craw Wurm');
  const ctr = o => (o.counters || {})['+1/+1'] || 0;
  let h0 = me.you.hand.length;
  me.emit('upkeep'); t.collect && t.collect();
  const item = t.stack[t.stack.length - 1];
  check('your upkeep: the trigger goes on the stack with no target chosen ("a creature you control" is not a target)', !!item && (!item.ctx.picked || ![...item.ctx.picked.values()].some(v => v && v.length)), item && item.ctx.picked && [...item.ctx.picked.values()].map(v => (v || []).map(o => o.def.name)));
  me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === elf).slice(0, n);
  t.run(); me.flush();
  check('an opponent\'s Craw Wurm (6) is bigger than your Hill Giant (3): no card drawn', me.you.hand.length === h0, me.you.hand.length - h0);
  check('…otherwise: a +1/+1 counter on a creature you control, chosen as it resolves (Llanowar Elves, the controller\'s pick)', ctr(elf) === 1 && ctr(giant) === 0, [ctr(elf), ctr(giant)]);
  check('…nothing skipped', !skipsOf(me, 'Primal Empathy').length, skipsOf(me, 'Primal Empathy'));
  // a tie for the greatest power counts
  const opGiant = put(op, 'Hill Giant'); op.move(opWurm, 'graveyard'); op.flush();
  h0 = me.you.hand.length; me.emit('upkeep'); me.flush(); t.run && t.run();
  check('tie: your Hill Giant (3) and the opponent\'s Hill Giant (3): you control a creature with the greatest power — draw a card, no counter', me.you.hand.length === h0 + 1 && ctr(elf) === 1 && ctr(giant) === 0, [me.you.hand.length - h0, ctr(elf), ctr(giant)]);
  // the biggest is yours
  const wurm = put(me, 'Craw Wurm');
  h0 = me.you.hand.length; me.emit('upkeep'); me.flush();
  check('your Craw Wurm (6) is the biggest: draw a card', me.you.hand.length === h0 + 1, me.you.hand.length - h0);
  // not on an opponent's upkeep
  h0 = me.you.hand.length; turnOf(t, op); op.emit('upkeep'); op.flush(); t.settle(); me.flush();
  check('an opponent\'s upkeep: nothing', me.you.hand.length === h0 && ctr(elf) === 1, me.you.hand.length - h0);
  turnOf(t, me);
  // no creature of yours: no draw, and no creature to put a counter on
  for (const o of me.bf.filter(o => me.isCreature(o))) me.move(o, 'graveyard'); me.flush();
  h0 = me.you.hand.length; me.emit('upkeep'); me.flush();
  check('you control no creature: no card, no counter anywhere', me.you.hand.length === h0 && op.bf.every(o => !ctr(o)), me.you.hand.length - h0);
}

// ───────────────────────────── Shore Up ─────────────────────────────
console.log('Shore Up — "Target creature you control gets +1/+1 and gains hexproof until end of turn. Untap it."');
{
  const { t, g, put } = pod([['Shore Up', 'Hill Giant', 'Llanowar Elves'], ['Lightning Bolt']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Island', 1);
  const giant = put(me, 'Hill Giant'), elf = put(me, 'Llanowar Elves');
  giant.tapped = true; me.dirty();
  me.pilot.chooseOwnTargets = (gg, c, n) => c.filter(o => o === giant).slice(0, n);
  me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === giant).slice(0, n);
  const so = put(me, 'Shore Up', 'hand');
  const info = me.castable(so, 'hand');
  check('castable for {U}', !!info);
  me.cast(so, info); me.flush(); t.run && t.run();
  check('one target only: "targeting Hill Giant" once', logOf(me).filter(l => /targeting/.test(l)).length === 1, logOf(me).filter(l => /targeting/.test(l)));
  check('Hill Giant gets +1/+1 (4/4)', me.chars(giant).power === 4 && me.chars(giant).toughness === 4, me.chars(giant));
  check('…gains hexproof', me.hasKw(giant, 'hexproof'));
  check('…untap it: the same creature is untapped', !giant.tapped);
  check('…the other creature is untouched', me.chars(elf).power === 1 && !me.hasKw(elf, 'hexproof'));
  check('…nothing skipped', !skipsOf(me, 'Shore Up').length, skipsOf(me, 'Shore Up'));
  t.cleanup && t.cleanup();
  check('until end of turn: after the cleanup 3/3 without hexproof', me.chars(giant).power === 3 && !me.hasKw(giant, 'hexproof'), me.chars(giant));
}

{
  // aimed at the untapped Elves: "untap it" is the Elves, not another tapped creature
  const { t, g, put } = pod([['Shore Up', 'Hill Giant', 'Llanowar Elves'], ['Lightning Bolt']]);
  const me = g[0];
  lands(me, put, 'Island', 1);
  const giant = put(me, 'Hill Giant'), elf = put(me, 'Llanowar Elves');
  giant.tapped = true; me.dirty();
  me.pilot.chooseOwnTargets = (gg, c, n) => c.filter(o => o === elf).slice(0, n);
  me.pilot.chooseCreatures = (gg, c, n) => c.filter(o => o === elf).slice(0, n);
  castFrom(me, put, 'Shore Up'); t.run && t.run();
  check('aimed at Llanowar Elves: the Elves are 2/2 with hexproof; the tapped Hill Giant stays tapped', me.chars(elf).power === 2 && me.hasKw(elf, 'hexproof') && giant.tapped, [me.chars(elf), giant.tapped]);
}

// ───────────────────────────── Starfall Invocation ─────────────────────────────
console.log('Starfall Invocation — "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.) Destroy all creatures. If the gift was promised, return a creature card put into your graveyard this way to the battlefield under your control."');
for (const promise of [false, true]) {
  const { t, g, put } = pod([['Starfall Invocation', 'Craw Wurm', 'Hill Giant', 'Llanowar Elves', 'Grizzly Bears'], ['Serra Angel', 'Hill Giant'], ['Memnite']]);
  const me = g[0], op = g[1], op2 = g[2];
  lands(me, put, 'Plains', 5);
  const wurm = put(me, 'Craw Wurm'), giant = put(me, 'Hill Giant');
  const oldElf = put(me, 'Llanowar Elves', 'graveyard');
  const angel = put(op, 'Serra Angel'), mem = put(op2, 'Memnite');
  check('nothing skipped (Starfall Invocation, gift read)', !skipsOf(me, 'Starfall Invocation').length, skipsOf(me, 'Starfall Invocation'));
  me.pilot.chooseGift = () => promise;
  me.pilot.chooseGiftOpp = (gg, opps) => opps.find(p => p.game === op2);
  me.pilot.chooseCards = (gg, c, n) => { const w = c.filter(o => o === giant); return (w.length ? w : c).slice(0, n); };
  me.pilot.chooseReanimate = me.pilot.chooseCards;
  const h1 = op.you.hand.length, h2 = op2.you.hand.length, hm = me.you.hand.length;
  const L0 = me.log.length;
  const { o: sf, info } = castFrom(me, put, 'Starfall Invocation'); t.run && t.run();
  const log = me.log.slice(L0).map(l => l.text || String(l));
  check(`castable for {3}{W}{W} (${promise ? 'gift promised' : 'no gift'})`, !!info);
  check('Destroy all creatures: Serra Angel, Memnite, Craw Wurm are destroyed', angel.zone === 'graveyard' && mem.zone === 'graveyard' && wurm.zone === 'graveyard', [angel.zone, mem.zone, wurm.zone]);
  if (!promise) {
    check('no gift: no opponent draws; nothing comes back (Hill Giant stays in the graveyard)', op.you.hand.length === h1 && op2.you.hand.length === h2 && giant.zone === 'graveyard', [op.you.hand.length - h1, op2.you.hand.length - h2, giant.zone]);
  } else {
    check('gift promised to the opponent chosen as it was cast: that player (P3) draws a card, the other (P2) does not', op2.you.hand.length === h2 + 1 && op.you.hand.length === h1, [op.you.hand.length - h1, op2.you.hand.length - h2]);
    check('…before its other effects (the gift is in the log before the destroy)', log.findIndex(l => /gift: /.test(l)) >= 0 && log.findIndex(l => /gift: /.test(l)) < log.findIndex(l => /destroy|Serra Angel dies|dies/i.test(l)), log);
    check('return a creature card put into your graveyard this way: Hill Giant (the caster\'s choice) is back on the battlefield under your control', giant.zone === 'battlefield' && me.bf.includes(giant), giant.zone);
    check('…only one card (Craw Wurm stays in the graveyard)', wurm.zone === 'graveyard', wurm.zone);
    check('…never a card that was already in your graveyard (Llanowar Elves)', oldElf.zone === 'graveyard');
    check('…never an opponent\'s creature card (Serra Angel stays in its owner\'s graveyard)', angel.zone === 'graveyard' && !me.bf.some(o => o.def.name === 'Serra Angel'));
  }
  check('you draw nothing', me.you.hand.length === hm, me.you.hand.length - hm);
  check('Starfall Invocation goes to the graveyard', sf.zone === 'graveyard', sf.zone);
}
{
  // a choice only among the creature cards that went to your graveyard this way: Craw Wurm wanted, it is returned
  const { t, g, put } = pod([['Starfall Invocation', 'Craw Wurm', 'Hill Giant'], ['Serra Angel']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 5);
  const wurm = put(me, 'Craw Wurm'), giant = put(me, 'Hill Giant'), angel = put(op, 'Serra Angel');
  check('AI: promises the gift when a nontoken creature of its own with mana value 3+ would die (Craw Wurm)', me.pilot.chooseGift(me, me.you.library.concat(me.you.hand).find(o => o.def.name === 'Starfall Invocation'), {}) === true);
  me.pilot.chooseCards = (gg, c, n) => { const w = c.filter(o => o === wurm); return (w.length ? w : c).slice(0, n); };
  me.pilot.chooseReanimate = me.pilot.chooseCards;
  const h1 = op.you.hand.length;
  castFrom(me, put, 'Starfall Invocation'); t.run && t.run();
  check('one opponent: the gift goes to it (draws a card); Craw Wurm returns, Hill Giant and Serra Angel stay dead', op.you.hand.length === h1 + 1 && wurm.zone === 'battlefield' && giant.zone === 'graveyard' && angel.zone === 'graveyard', [op.you.hand.length - h1, wurm.zone, giant.zone, angel.zone]);
}
{
  const { t, g, put } = pod([['Starfall Invocation', 'Llanowar Elves'], ['Serra Angel']]);
  const me = g[0];
  put(me, 'Llanowar Elves');
  check('AI: no gift when only a small creature of its own would die', me.pilot.chooseGift(me, me.you.library.find(o => o.def.name === 'Starfall Invocation'), {}) === false);
}

{
  // the chooser would take Llanowar Elves (in the graveyard before) or the opponent's Serra Angel if they were offered
  const { t, g, put } = pod([['Starfall Invocation', 'Hill Giant', 'Llanowar Elves'], ['Serra Angel']]);
  const me = g[0], op = g[1];
  lands(me, put, 'Plains', 5);
  const giant = put(me, 'Hill Giant'), oldElf = put(me, 'Llanowar Elves', 'graveyard'), angel = put(op, 'Serra Angel');
  me.pilot.chooseGift = () => true;
  let offered = null;
  me.pilot.chooseCards = me.pilot.chooseReanimate = (gg, c, n) => { offered = c.slice(); const w = c.filter(o => o === oldElf || o === angel); return (w.length ? w : c).slice(0, n); };
  castFrom(me, put, 'Starfall Invocation'); t.run && t.run();
  check('the choice offered is only Hill Giant (put into your graveyard this way); it returns, the Elves and the Angel do not', !!offered && offered.length === 1 && offered[0] === giant && giant.zone === 'battlefield' && oldElf.zone === 'graveyard' && angel.zone === 'graveyard', [offered && offered.map(o => o.def.name), giant.zone, oldElf.zone, angel.zone]);
}

// ───────────────────────────── Vaultborn Tyrant ─────────────────────────────
console.log('Vaultborn Tyrant — "Trample. Whenever this creature or another creature you control with power 4 or greater enters, you gain 3 life and draw a card. When this creature dies, if it\'s not a token, create a token that\'s a copy of it, except it\'s an artifact in addition to its other types."');
{
  const { t, g, put } = pod([['Vaultborn Tyrant', 'Hill Giant', 'Craw Wurm', 'Serra Angel'], ['Craw Wurm']]);
  const me = g[0], op = g[1];
  for (const n of ['Vaultborn Tyrant', 'Hill Giant', 'Craw Wurm', 'Serra Angel']) me.move(me.you.library.find(o => o.def.name === n), 'graveyard');
  op.move(op.you.library.find(o => o.def.name === 'Craw Wurm'), 'graveyard');
  const drawn = () => -me.you.library.length;
  let l0 = me.you.life, h0 = drawn();
  const vt = put(me, 'Vaultborn Tyrant');
  check('trample; a 6/6', me.hasKw(vt, 'trample') && me.chars(vt).power === 6, me.chars(vt));
  check('it enters: gain 3 life and draw a card', me.you.life === l0 + 3 && drawn() === h0 + 1, [me.you.life - l0, drawn() - h0]);
  check('…nothing skipped', !skipsOf(me, 'Vaultborn Tyrant').length, skipsOf(me, 'Vaultborn Tyrant'));
  l0 = me.you.life; h0 = drawn(); put(me, 'Hill Giant');
  check('another creature you control with power 3 enters: nothing', me.you.life === l0 && drawn() === h0);
  put(me, 'Serra Angel');
  check('power 4 (Serra Angel) enters: gain 3 and draw a card', me.you.life === l0 + 3 && drawn() === h0 + 1, [me.you.life - l0, drawn() - h0]);
  l0 = me.you.life; h0 = drawn(); put(op, 'Craw Wurm');
  check('an opponent\'s power-6 creature enters: nothing', me.you.life === l0 && drawn() === h0);
  // dies: a token copy that is also an artifact
  l0 = me.you.life; h0 = drawn();
  me.destroy(vt); me.flush(); t.run && t.run(); me.flush();
  const tok = me.bf.find(o => o.isToken && o.def.name === 'Vaultborn Tyrant');
  check('it dies (not a token): a token copy of it', vt.zone === 'graveyard' && !!tok, [vt.zone, me.bf.map(o => o.def.name)]);
  check('…the copy is an artifact in addition to its other types: an artifact creature Dinosaur 6/6 with trample', !!tok && tok.def.types.has('artifact') && tok.def.types.has('creature') && F_hasSub(me, tok, 'dinosaur') && me.chars(tok).power === 6 && me.hasKw(tok, 'trample'), tok && [[...tok.def.types], tok.def.subLc, me.chars(tok)]);
  check('…the token entering is "this creature enters" for it: gain 3 and draw a card', me.you.life === l0 + 3 && drawn() === h0 + 1, [me.you.life - l0, drawn() - h0]);
  const n0 = me.bf.filter(o => o.def.name === 'Vaultborn Tyrant').length;
  me.destroy(tok); me.flush(); t.run && t.run(); me.flush();
  check('the token dies: it is a token, so no new copy', tok.zone !== 'battlefield' && !me.bf.some(o => o.def.name === 'Vaultborn Tyrant'), [n0, me.bf.filter(o => o.def.name === 'Vaultborn Tyrant').length]);
}

// ───────────────────────────── Fecund Greenshell ─────────────────────────────
console.log('Fecund Greenshell — "Reach. As long as you control ten or more lands, creatures you control get +2/+2. Whenever this creature or another creature you control with toughness greater than its power enters, look at the top card of your library. If it\'s a land card, you may put it onto the battlefield tapped. Otherwise, put it into your hand."');
{
  const { t, g, put } = pod([['Fecund Greenshell', 'Wall of Wood', 'Hill Giant', 'Divination', 'Llanowar Elves'], ['Wall of Wood']]);
  const me = g[0], op = g[1];
  for (const n of ['Fecund Greenshell', 'Wall of Wood', 'Hill Giant', 'Llanowar Elves']) me.move(me.you.library.find(o => o.def.name === n), 'graveyard');
  op.move(op.you.library.find(o => o.def.name === 'Wall of Wood'), 'graveyard');
  lands(me, put, 'Forest', 8);
  top(me, ['Forest']);
  const topLand = me.you.library[0];
  const fg = put(me, 'Fecund Greenshell');
  check('reach; a 4/6 with eight lands', me.hasKw(fg, 'reach') && me.chars(fg).power === 4 && me.chars(fg).toughness === 6, me.chars(fg));
  check('it enters (toughness 6 > power 4): the top card is a land (Forest) — put onto the battlefield tapped (you may: the AI does)', topLand.zone === 'battlefield' && topLand.tapped, [topLand.zone, topLand.tapped]);
  check('…nothing skipped', !skipsOf(me, 'Fecund Greenshell').length, skipsOf(me, 'Fecund Greenshell'));
  check('nine lands: no +2/+2 yet (Fecund 4/6)', me.bf.filter(o => o.def.isLand).length === 9 && me.chars(fg).power === 4, me.bf.filter(o => o.def.isLand).length);
  // another creature with toughness greater than its power: Wall of Wood (0/3); the top card a nonland (Divination) → hand
  top(me, ['Divination']);
  const div = me.you.library[0];
  const wall = put(me, 'Wall of Wood');
  check('Wall of Wood (0/3) enters: the top card (Divination, not a land) is put into your hand', div.zone === 'hand', div.zone);
  // power 3, toughness 3 (Hill Giant): not greater — nothing looked at
  top(me, ['Forest']);
  const t2 = me.you.library[0];
  put(me, 'Hill Giant');
  check('Hill Giant (3/3: toughness not greater) enters: nothing (the Forest stays on top)', t2.zone === 'library' && me.you.library[0] === t2, t2.zone);
  // an opponent's creature: not "you control"
  put(op, 'Wall of Wood');
  check('an opponent\'s Wall of Wood enters: nothing', t2.zone === 'library' && me.you.library[0] === t2);
  // a land you decline to put onto the battlefield: it stays on top (not into the hand)
  me.pilot.chooseMay = () => false; me.pilot.mayPlay = () => false;
  const elves = put(me, 'Llanowar Elves');
  check('Llanowar Elves (1/1: toughness not greater) enters: nothing', t2.zone === 'library');
  // ten lands: creatures you control get +2/+2
  put(me, 'Forest');
  check('ten lands: creatures you control get +2/+2 (Fecund 6/8, Wall of Wood 2/5, Llanowar Elves 3/3); an opponent\'s Wall stays 0/3', me.bf.filter(o => o.def.isLand).length === 10 && me.chars(fg).power === 6 && me.chars(fg).toughness === 8 && me.chars(wall).power === 2 && me.chars(elves).power === 3 && op.chars(op.bf.find(o => o.def.name === 'Wall of Wood')).power === 0, [me.bf.filter(o => o.def.isLand).length, me.chars(fg), me.chars(wall)]);
}
{
  // a land on top, the controller declines: "you may put it onto the battlefield tapped" — it stays on top of the library
  const { t, g, put } = pod([['Fecund Greenshell'], ['Memnite']]);
  const me = g[0];
  me.move(me.you.library.find(o => o.def.name === 'Fecund Greenshell'), 'graveyard');
  top(me, ['Forest']); const f0 = me.you.library[0];
  me.pilot.chooseMay = () => false;
  put(me, 'Fecund Greenshell');
  check('declined: the Forest stays on top of the library (not put into the hand)', f0.zone === 'library' && me.you.library[0] === f0, f0.zone);
}

// ───────────────────────────── Curious Colossus (sentences not in sim-playtest-cards-test.js) ─────────────────────────────
console.log('Curious Colossus — "…each creature target opponent controls loses all abilities, becomes a Coward in addition to its other types, and has base power and toughness 1/1."');
{
  const { t, g, put } = pod([['Curious Colossus'], ['Hill Giant', 'Serra Angel'], ['Craw Wurm']], { pilot: { chooseTargetPlayer: (gg, opps) => opps.find(p => p.game === gg.table.games[1]) } });
  const me = g[0], op = g[1], op2 = g[2];
  const giant = put(op, 'Hill Giant'), angel = put(op, 'Serra Angel'), wurm = put(op2, 'Craw Wurm');
  me.pilot.chooseOpponent = me.pilot.chooseTargetOpp = (gg, opps) => opps.find(p => p.game === op) || opps[0];
  const cc = put(me, 'Curious Colossus');
  const hit = [giant, angel].every(o => o.blank) ? op : wurm.blank ? op2 : null;
  check('one target opponent: only that player\'s creatures are changed', !!hit && (hit === op ? !wurm.blank : ![giant, angel].some(o => o.blank)), [giant.neutered && 1, angel.neutered && 1, wurm.neutered && 1]);
  const h = hit || op, mine = h === op ? [giant, angel] : [wurm];
  check('…each becomes a Coward in addition to its other types (still a Giant / Angel)', mine.every(o => F_hasSub(h, o, 'coward') && o.def.subLc.some(x => x !== 'coward' && F_hasSub(h, o, x))), mine.map(o => [o.def.name, F_hasSub(h, o, 'coward')]));
  check('…loses all abilities: Serra Angel has no flying or vigilance', h !== op || (!op.hasKw(angel, 'flying') && !op.hasKw(angel, 'vigilance')));
  check('…base power and toughness 1/1', mine.every(o => h.chars(o).power === 1 && h.chars(o).toughness === 1), mine.map(o => h.chars(o)));
  h.addCounter(mine[0], '+1/+1', 2); h.dirty();
  check('…a base P/T: a +1/+1 counter still counts (3/3 with two)', h.chars(mine[0]).power === 3, h.chars(mine[0]));
}

// ───────────────────────────── Long River's Pull ─────────────────────────────
console.log('Long River\'s Pull — "Gift a card (…they draw a card before its other effects.) Counter target creature spell. If the gift was promised, instead counter target spell."');
for (const promise of [false, true]) {
  // no gift: a creature spell is countered and nobody draws; promised: the opponent draws first, then any spell is countered
  const { t, g, put } = pod([["Long River's Pull", 'Island x3'], ['Hill Giant', 'Opt'], ['Memnite']]);
  const me = g[0], op = g[1]; put(me, 'Island'); put(me, 'Island'); put(me, 'Island');
  for (let i = 0; i < 4; i++) put(op, promise ? 'Island' : 'Mountain');
  check("nothing skipped (Long River's Pull)", !skipsOf(me, "Long River's Pull").length, skipsOf(me, "Long River's Pull"));
  const target = put(op, promise ? 'Opt' : 'Hill Giant', 'hand');
  const pull = put(me, "Long River's Pull", 'hand');
  me.pilot.chooseGift = () => promise;
  me.pilot.respond = (h, v) => v.top && v.top.g !== h && pull.zone === 'hand' ? { obj: pull, info: h.castable(pull, 'hand'), aim: v.top } : null;
  const lo = op.you.library.length, l2 = g[2].you.library.length, lm = me.you.library.length; t.active = op;
  op.cast(target, op.castable(target, 'hand')); op.flush(); t.run && t.run();
  const log = logOf(me).join('\n');
  if (!promise) {
    check('no gift: the creature spell (Hill Giant) is countered — to the graveyard, never on the battlefield', target.zone === 'graveyard' && !named(op, 'Hill Giant').length, target.zone);
    check('…no gift given: nobody draws', op.you.library.length === lo && g[2].you.library.length === l2 && me.you.library.length === lm && !/gift:/.test(log));
  } else {
    check('promised: Opt (not a creature spell) is countered', pull.gift === true && target.zone === 'graveyard', { gift: pull.gift, zone: target.zone });
    check('…the promised opponent draws exactly one card (Opt\'s own scry/draw never happens)', lo - op.you.library.length === 1, lo - op.you.library.length);
    check('…the gift comes before the counter (702.174j)', log.indexOf('gift:') >= 0 && log.indexOf('gift:') < log.search(/counter/i), log.split('\n').filter(l => /gift|counter/i.test(l)));
    check('…no one else draws', g[2].you.library.length === l2 && me.you.library.length === lm);
  }
  check("Long River's Pull goes to the graveyard", pull.zone === 'graveyard', pull.zone);
}
{
  // without the gift, a noncreature spell is not a legal target: the AI does not cast it at Opt unpromised
  const { g, put } = pod([["Long River's Pull", 'Island x3'], ['Opt']]);
  const me = g[0], pull = put(me, "Long River's Pull", 'hand');
  const opt = { obj: { def: { types: new Set(['instant']), isCreature: false } }, kind: 'spell', g: g[1] };
  check("AI: at a noncreature spell, the gift is promised (the only way to counter it)", me.pilot.chooseGift(me, pull, { aim: opt }) === true);
}
{
  // no gift promised: Opt is not a legal target ("Counter target creature spell") — Opt resolves
  const { t, g, put } = pod([["Long River's Pull", 'Island x3'], ['Opt']]);
  const me = g[0], op = g[1]; put(me, 'Island'); put(me, 'Island');
  put(op, 'Island');
  const o = put(op, 'Opt', 'hand'), pull = put(me, "Long River's Pull", 'hand');
  me.pilot.chooseGift = () => false;
  // forced aim (the real pilot never picks it: pilot.js spellFits): unpromised, Opt is no legal target, so the Pull does nothing
  me.pilot.respond = (h, v) => v.top && v.top.g !== h && pull.zone === 'hand' ? { obj: pull, info: h.castable(pull, 'hand'), aim: v.top } : null;
  const lo = op.you.library.length; t.active = op; op.cast(o, op.castable(o, 'hand')); op.flush(); t.run && t.run();
  check('no gift: Opt (a noncreature spell) cannot be countered — it resolves and its controller draws', o.zone === 'graveyard' && pull.gift !== true && lo - op.you.library.length === 1, { opt: o.zone, pull: pull.zone, drew: lo - op.you.library.length });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
