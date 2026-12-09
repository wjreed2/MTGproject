#!/usr/bin/env node
'use strict';
// Omnath house deck (omnath-landfall): strict-gate cards, asserted sentence by sentence in the kernel.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-om.json').cards;
let passed = 0, failed = 0;
const check = (s, ok, detail) => { if (ok) { passed++; console.log('  ✓ ' + s); } else { failed++; console.log('  ✗ ' + s + (detail === undefined ? '' : ' — ' + JSON.stringify(detail))); } };
const row = n => { const x = fx.find(c => c.name === n); if (!x) throw new Error('missing fixture: ' + n); return x; };
function pod(names, opt = {}) {
  const mk = ns => { const m = new Map(); for (const raw of ['Grizzly Bears', ...ns]) { const k = /^(.*) x(\d+)$/.exec(raw); const n = k ? k[1] : raw; m.set(n, (m.get(n) || 0) + (k ? +k[2] : 1)); } return { name: 'scenario', commander: 'Grizzly Bears', cards: [...m].map(([n, q]) => Object.assign({}, row(n), { qty: q })).concat(opt.noBasics ? [] : ['Forest','Island','Plains','Swamp','Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) }; };
  const seats = names.map((ns, i) => ({ name: 'P' + i, deck: sim.loadDeck(mk(ns)), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(41), trace: true });
  for (const g of t.games) { g.turn = 1; g.turnSeq = 1; g.turnKey = 'y1'; g.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, n, z = 'battlefield') => { const o = ['library','hand','graveyard','command'].map(k => g.you[k].find(x => x.def.name === n)).find(Boolean); if (!o) throw new Error('not in zone: ' + n); g.move(o,z); o.sick = false; g.flush(); return o; };
  return { t, g: t.games, put };
}
const mana = (g, n = 20) => { g.you.pool = g.you.pool.concat(new Array(n).fill('WUBRGC')); };
const settle = (t, g) => { g.flush(); t.settle(); g.flush(); };
const top = (g, o) => { const L = g.you.library; L.splice(L.indexOf(o), 1); L.unshift(o); };
function activate(t, g, o, rec) { mana(g); if (rec.loyalty != null) { if (!g.loyaltyOptions(o).includes(rec)) throw new Error('not a loyalty option: ' + rec.a.text); g.activateLoyalty(o,rec); } else { const info = g.activatable(o, rec); if (!info) throw new Error('not activatable: ' + rec.a.text); g.activate(o, rec, info); } settle(t,g); t.run(); g.flush(); }
function enter(t, g, o) { g.move(o, 'battlefield'); settle(t, g); t.run(); g.flush(); }
const lib = (g, n) => g.you.library.find(o => o.def.name === n);

console.log('Risen Reef');
for (const [what, accept] of [['land', true], ['land', false], ['nonland', true]]) {
  const { t, g, put } = pod([['Risen Reef','Hill Giant'],['Forest']]); const me = g[0];
  const c = lib(me, what === 'land' ? 'Island' : 'Hill Giant'); top(me, c);
  let asked = 0; me.pilot.chooseMay = () => { asked++; return accept; };
  enter(t, me, put(me, 'Risen Reef', 'hand'));
  if (what === 'nonland') check('top card not a land: no choice, it is put into the hand', c.zone === 'hand' && asked === 0, { zone: c.zone, asked });
  else if (accept) check('top card a land, accepted: onto the battlefield tapped', c.zone === 'battlefield' && c.tapped, { zone: c.zone, tapped: c.tapped });
  else check('top card a land, declined: put into the hand', c.zone === 'hand' && asked === 1, { zone: c.zone, asked });
}
{
  const { t, g, put } = pod([['Risen Reef','Omnath, Locus of Creation','Hill Giant'],['Risen Reef','Omnath, Locus of Creation']]); const me = g[0], foe = g[1];
  put(me, 'Risen Reef'); const c = lib(me, 'Hill Giant'); top(me, c);
  enter(t, me, put(me, 'Omnath, Locus of Creation', 'hand'));
  check('another Elemental you control entering triggers it (looks at the top card)', c.zone === 'hand', c.zone);
  const h0 = me.you.hand.length; enter(t, foe, put(foe, 'Omnath, Locus of Creation', 'hand'));
  check("an opponent's Elemental entering does not trigger it", me.you.hand.length === h0, { h0, now: me.you.hand.length });
  const hg = put(me, 'Hill Giant', 'hand'), l1 = me.you.library.length; enter(t, me, hg);
  check('a non-Elemental creature entering does not trigger it', me.you.library.length === l1, { l1, now: me.you.library.length });
}

console.log('Valakut Exploration');
{
  const { t, g, put } = pod([['Valakut Exploration','Hill Giant','Llanowar Elves'],['Forest','Hill Giant'],['Forest']]); const me = g[0], a = g[1], b = g[2];
  put(me, 'Valakut Exploration'); const hill = lib(me, 'Hill Giant'); top(me, hill);
  enter(t, me, put(me, 'Forest', 'hand'));
  check('landfall: the top card of your library is exiled', hill.zone === 'exile' && me.you.exile.includes(hill), hill.zone);
  check('you may play that card for as long as it remains exiled (not only this turn)', hill.playableUntil === Infinity, hill.playableUntil);
  const isl = lib(me, 'Island'); top(me, isl); enter(t, me, put(me, 'Mountain', 'hand'));
  me.turnSeq += 2;
  check('two turns later both are still playable (a land too)', isl.zone === 'exile' && hill.playableUntil >= me.turnSeq && isl.playableUntil >= me.turnSeq);
  const ex0 = me.you.exile.length; enter(t, a, put(a, 'Forest', 'hand'));
  check("an opponent's land entering does not trigger it", me.you.exile.length === ex0, { ex0, now: me.you.exile.length });
  mana(me); const info = me.castable(hill, 'exile');
  check('the exiled creature can be cast from exile', !!info);
  me.cast(hill, info); settle(t, me); t.run();
  check('cast from exile: it resolves, and it is no longer exiled with the enchantment (400.7)', hill.zone === 'battlefield' && !hill.exiledWith, { zone: hill.zone });
  const other = lib(me, 'Llanowar Elves'); me.move(other, 'exile');
  const la = a.you.life, lb = b.you.life;
  t.active = me; me.emit('end_step'); settle(t, me); t.run();
  check("end step: the cards exiled with it are put into their owner's graveyard", isl.zone === 'graveyard', isl.zone);
  check('a card exiled by something else stays in exile', other.zone === 'exile');
  check('it deals that much damage (1, the cards moved) to each opponent', a.you.life === la - 1 && b.you.life === lb - 1, { a: [la, a.you.life], b: [lb, b.you.life] });
  const la2 = a.you.life; t.active = me; me.emit('end_step'); settle(t, me); t.run();
  check('end step with no cards exiled with it: nothing happens', a.you.life === la2);
}

console.log('Wrenn and Seven');
{
  const { t, g, put } = pod([['Wrenn and Seven','Hill Giant','Llanowar Elves','Lightning Bolt','Sol Ring','Reliquary Tower'],['Forest']]); const me = g[0];
  const w = put(me, 'Wrenn and Seven'); w.counters = { loyalty: 20 };
  const four = ['Forest','Hill Giant','Island','Lightning Bolt'].map(n => lib(me, n)); for (const o of four.slice().reverse()) top(me, o);
  activate(t, me, w, w.def.loyaltyAbilities[0]);
  check('+1: the top four are revealed; the land cards go to your hand', four[0].zone === 'hand' && four[2].zone === 'hand', four.map(o => o.zone));
  check('+1: the rest go to your graveyard', four[1].zone === 'graveyard' && four[3].zone === 'graveyard');
  check('+1: loyalty goes up by one', w.counters.loyalty === 21, w.counters.loyalty);
  check('Wrenn itself does not give you no maximum hand size (the emblem is quoted)', !me.noMaxHand());
  me.turnKey = 'y2'; const lands = me.you.hand.filter(o => o.def.isLand); put(me, 'Hill Giant', 'hand');
  activate(t, me, w, w.def.loyaltyAbilities[1]);
  check('0: any number of land cards from your hand onto the battlefield tapped (every land, not the creature)', lands.every(o => o.zone === 'battlefield' && o.tapped) && me.you.hand.some(o => o.def.name === 'Hill Giant'), lands.map(o => o.zone + (o.tapped ? ' tapped' : '')));
  check('0: that is not a land play', me.you.landsPlayed === 0, me.you.landsPlayed);
  me.turnKey = 'y3'; put(me, 'Mountain');
  activate(t, me, w, w.def.loyaltyAbilities[2]);
  const tf = me.bf.find(o => o.isToken && /treefolk/i.test(o.def.name));
  const nl = me.bf.filter(o => o.def.isLand).length;
  check('−3: a green Treefolk token with reach whose P/T equal the lands you control', !!tf && me.hasKw(tf, 'reach') && me.chars(tf).power === nl && me.chars(tf).toughness === nl && (tf.def.colors || []).join('') === 'G', tf && { pt: me.chars(tf), nl, colors: tf.def.colors });
  put(me, 'Plains'); check('−3: the token grows with another land', me.chars(tf).power === nl + 1);
  put(me, 'Sol Ring', 'graveyard'); put(me, 'Llanowar Elves', 'graveyard'); me.turnKey = 'y4';
  activate(t, me, w, w.def.loyaltyAbilities[3]);
  check('−8: every permanent card in your graveyard returns to your hand', ['Sol Ring','Llanowar Elves','Hill Giant'].every(n => me.you.hand.some(o => o.def.name === n)), me.you.graveyard.map(o => o.def.name));
  check('−8: a nonpermanent card stays', me.you.graveyard.some(o => o.def.name === 'Lightning Bolt'));
  check('−8: you get an emblem: you have no maximum hand size', me.noMaxHand() && (me.emblems || []).length === 1);
  check('nothing about the card was skipped', !me.skips.has('Wrenn and Seven'), [...(me.skips.get('Wrenn and Seven') || [])]);
}
{
  const { t, g, put } = pod([['Reliquary Tower'],['Forest']]); const me = g[0];
  const rt = put(me, 'Reliquary Tower');
  check('a permanent that says "You have no maximum hand size" gives it', me.noMaxHand());
  me.move(rt, 'graveyard'); me.flush();
  check('…and stops when it leaves (it used to stay for the rest of the game)', !me.noMaxHand());
}

console.log('Entish Restoration');
for (const big of [false, true]) {
  const { t, g, put } = pod([['Entish Restoration','Hill Giant','Craterhoof Behemoth','Reliquary Tower'],['Forest']]); const me = g[0];
  const f1 = put(me, 'Forest'); put(me, big ? 'Craterhoof Behemoth' : 'Hill Giant');
  me.pilot.chooseSacrifice = (gg, cs) => cs.includes(f1) ? [f1] : cs.slice(0, 1);
  const sp = put(me, 'Entish Restoration', 'hand'); mana(me);
  const before = new Set(me.bf); me.cast(sp, me.castable(sp, 'hand')); settle(t, me); t.run();
  const got = me.bf.filter(o => !before.has(o));
  check(`${big ? 'power 4+: instead' : 'no power 4+ creature:'} sacrifice a land, then up to ${big ? 3 : 2} basic lands onto the battlefield tapped`, f1.zone === 'graveyard' && got.length === (big ? 3 : 2) && got.every(o => o.def.isLand && o.tapped && o.def.supertypes.has('basic')), { sac: f1.zone, got: got.map(o => o.def.name + (o.tapped ? ' T' : '')) });
  check('only basics: the nonbasic stays in the library', me.you.library.some(o => o.def.name === 'Reliquary Tower'));
}

console.log('Conduit of Worlds');
{
  const { t, g, put } = pod([['Conduit of Worlds','Hill Giant','Llanowar Elves'],['Forest']]); const me = g[0];
  put(me, 'Conduit of Worlds'); const gf = put(me, 'Forest', 'graveyard');
  check('you may play lands from your graveyard', me.gyLands().includes(gf));
  me.playLand(gf); me.flush();
  check('a land played from the graveyard is the land play', gf.zone === 'battlefield' && me.you.landsPlayed === 1, { zone: gf.zone, lp: me.you.landsPlayed });
}
for (const castFirst of [false, true]) {
  const { t, g, put } = pod([['Conduit of Worlds','Hill Giant','Llanowar Elves','Sol Ring','Lightning Bolt'],['Forest']]); const me = g[0];
  const c = put(me, 'Conduit of Worlds'); const giant = put(me, 'Hill Giant', 'graveyard'); put(me, 'Lightning Bolt', 'graveyard'); put(me, 'Forest', 'graveyard');
  if (castFirst) { const sr = put(me, 'Sol Ring', 'hand'); mana(me); me.cast(sr, me.castable(sr, 'hand')); settle(t, me); t.run(); }
  let offered = null; me.pilot.chooseCards = (gg, cs, n, to) => { offered = cs.map(o => o.def.name); return cs.filter(o => o === giant); };
  activate(t, me, c, c.def.activated[0]);
  if (!castFirst) {
    check('target: only a nonland permanent card in your graveyard (no land, no instant)', offered && offered.join() === 'Hill Giant', offered);
    check("no spell cast this turn: you may cast that card (from the graveyard, it resolves)", giant.zone === 'battlefield' && me.you.spellsThisTurn === 1, { zone: giant.zone });
    const el = put(me, 'Llanowar Elves', 'hand'); mana(me);
    check("if you do, you can't cast additional spells this turn", !me.castable(el, 'hand'));
  } else {
    check('a spell already cast this turn: the card stays in the graveyard', giant.zone === 'graveyard');
    const el = put(me, 'Llanowar Elves', 'hand'); mana(me);
    check('…and no lock on further spells', !!me.castable(el, 'hand'));
  }
}
{
  const { t, g, put } = pod([['Conduit of Worlds','Hill Giant'],['Forest']]); const me = g[0];
  const c = put(me, 'Conduit of Worlds'); const giant = put(me, 'Hill Giant', 'graveyard'); mana(me);
  me.pilot.chooseMay = () => false;
  activate(t, me, c, c.def.activated[0]);
  check('you may decline: the card stays, and no lock', giant.zone === 'graveyard' && !!me.castable(put(me, 'Forest', 'hand'), 'hand') !== undefined && me.you.spellsThisTurn === 0);
  me.phase = 'combat'; c.tapped = false;
  check('activate only as a sorcery', !me.activatable(c, c.def.activated[0]), me.phase);
}
{
  // The target is chosen as the ability goes on the stack: gone before it resolves, nothing is cast.
  const { t, g, put } = pod([['Conduit of Worlds','Hill Giant'],['Forest']]); const me = g[0];
  const c = put(me, 'Conduit of Worlds'); const giant = put(me, 'Hill Giant', 'graveyard'); mana(me);
  const run0 = t.run; t.run = () => {};
  const rec = c.def.activated[0]; me.activate(c, rec, me.activatable(c, rec));
  const item = t.stack[t.stack.length - 1];
  check('the target is chosen when the ability is put on the stack', !!item && item.ctx && item.ctx.picked && [...item.ctx.picked.values()].some(v => v.includes(giant)));
  me.move(giant, 'exile'); t.run = run0; t.run(); me.flush();
  check('target gone on resolution: nothing is cast, no lock', giant.zone === 'exile' && me.you.spellsThisTurn === 0);
}

console.log('Traveling Botanist (same "If you don\'t" fix as Risen Reef)');
for (const what of ['land', 'nonland']) {
  const { t, g, put } = pod([['Traveling Botanist','Hill Giant'],['Forest']]); const me = g[0];
  const tb = put(me, 'Traveling Botanist'); const c = lib(me, what === 'land' ? 'Island' : 'Hill Giant'); top(me, c);
  me.pilot.chooseMay = () => true;
  me.tap ? me.tap(tb) : (tb.tapped = true, me.emit('becomes_tapped', { obj: tb })); settle(t, me); t.run();
  check(`${what} on top: ${what === 'land' ? 'revealed and put into your hand' : 'you may put it into your graveyard'}`, c.zone === (what === 'land' ? 'hand' : 'graveyard'), c.zone);
}

console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
