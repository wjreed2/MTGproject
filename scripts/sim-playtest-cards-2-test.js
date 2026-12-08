#!/usr/bin/env node
'use strict';
// engine2/sim: more cards a Playtest vs AI deck check blocked (house decks), made to work (no DB; wired into `npm test`).
// The same pattern as sim-playtest-cards-test.js: real rows and CardIRs from scripts/fixtures/playtest-cards.json, each
// card's real ability through the kernel at a small table, asserting what the card says.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.cards.find(x => x.name === name); if (!c) throw new Error('not in playtest-cards.json: ' + name); return c; };
/** A deck of the named cards (one each, "Name x2" for two, plus filler basics) for one seat. */
const deckOf = (names, commander) => ({ name: 'T', commander: commander || 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });

/** A table of `n` seats, each with its own named cards; nothing shuffled or drawn, turn 1 of seat 0, main phase. */
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
/** Fire `obj`'s k-th triggered ability now, with `evt`, and let everything resolve. */
function fire(g, obj, k, evt) {
  const rec = obj.def.triggers[k || 0];
  const q = { src: obj, rec, evt: Object.assign({ obj, controller: 'you' }, evt || {}) };
  const ctx = g._triggerCtx(q);
  if (ctx) g._resolveTrigger(q, ctx);
  g.flush();
}
const skipsOf = (g, name) => [...(g.skips.get(name) || [])];
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const castFrom = (g, put, name) => { const o = put(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); g.flush(); } return { o, info }; };

console.log('Ral, Storm Conduit — "whenever you cast or copy an instant or sorcery spell"');
{
  const { g, put } = pod([['Ral, Storm Conduit', 'Opt', 'Island x3'], []]);
  const me = g[0]; lands(me, put, 'Island', 3);
  const ral = put(me, 'Ral, Storm Conduit'); ral.counters = { loyalty: 4 };
  const minus = ral.def.loyaltyAbilities.find(r => r.loyalty === -2);
  me.activateLoyalty(ral, minus); me.flush();
  const l0 = g[1].you.life;
  castFrom(me, put, 'Opt');
  check('−2, then Opt: Opt is copied, and Ral deals 1 for the cast and 1 for the copy', l0 - g[1].you.life === 2 && me.log.some(l => /copy Opt/.test(l.text || '')), { lost: l0 - g[1].you.life, log: me.log.map(l => l.text).slice(-10) });
  check('…nothing is skipped', !skipsOf(me, 'Ral, Storm Conduit').length, skipsOf(me, 'Ral, Storm Conduit'));
}
{
  // a plain cast is one trigger, never two
  const { g, put } = pod([['Ral, Storm Conduit', 'Opt', 'Island x3'], []]);
  const me = g[0]; lands(me, put, 'Island', 3); put(me, 'Ral, Storm Conduit');
  const l0 = g[1].you.life; castFrom(me, put, 'Opt');
  check('Ral: Opt cast without a copy is 1 damage', l0 - g[1].you.life === 1, l0 - g[1].you.life);
}

console.log('Veyran, Voice of Duality — magecraft hears copies; its own triggers happen twice');
{
  const { g, put } = pod([['Veyran, Voice of Duality', 'Ral, Storm Conduit', 'Opt', 'Island x3'], []]);
  const me = g[0]; lands(me, put, 'Island', 3);
  const vey = put(me, 'Veyran, Voice of Duality');
  const ral = put(me, 'Ral, Storm Conduit'); ral.counters = { loyalty: 4 };
  me.activateLoyalty(ral, ral.def.loyaltyAbilities.find(r => r.loyalty === -2)); me.flush();
  const p0 = me.chars(vey).power;
  castFrom(me, put, 'Opt');
  check('Opt cast and copied: Veyran gets +1/+1 four times (cast and copy, each twice)', me.chars(vey).power - p0 === 4, { p0, p: me.chars(vey).power });
  check('…nothing is skipped', !skipsOf(me, 'Veyran, Voice of Duality').length, skipsOf(me, 'Veyran, Voice of Duality'));
}
{
  // a copy is not a cast: "whenever you cast a noncreature spell" (Vivi) hears the cast only
  const { g, put } = pod([['Vivi Ornitier', 'Ral, Storm Conduit', 'Opt', 'Island x3'], []]);
  const me = g[0]; lands(me, put, 'Island', 3);
  const vivi = put(me, 'Vivi Ornitier');
  const ral = put(me, 'Ral, Storm Conduit'); ral.counters = { loyalty: 4 };
  me.activateLoyalty(ral, ral.def.loyaltyAbilities.find(r => r.loyalty === -2)); me.flush();
  const c0 = (vivi.counters || {})['+1/+1'] || 0;
  castFrom(me, put, 'Opt');
  check('a copy is not cast: Vivi (whenever you cast a noncreature spell) counts the −2 and Opt only', ((vivi.counters || {})['+1/+1'] || 0) - c0 === 1, vivi.counters);
}

console.log('Vivi Ornitier — {0}: X mana of {U}/{R}, X its power, on your turn, once each turn');
{
  const { t, g, put } = pod([['Vivi Ornitier', 'Opt', 'Shock'], []]);
  const me = g[0];
  const vivi = put(me, 'Vivi Ornitier', 'battlefield', { withCounters: { '+1/+1': 2 } });
  check('power 2: two mana available, no land on the battlefield', me.available() === 2, { avail: me.available(), p: me.chars(vivi).power });
  const { o: shock, info } = castFrom(me, put, 'Shock');
  check('…Shock is cast with it, Vivi stays untapped', !!info && shock.zone !== 'hand' && !vivi.tapped, { info: !!info, zone: shock.zone });
  const fromVivi = () => me.sources().filter(x => x.obj === vivi).reduce((n, x) => n + x.units.length, 0);
  check('…and it is spent for this turn (the other mana floats)', fromVivi() === 0 && me.you.pool.length === 1, { vivi: fromVivi(), pool: me.you.pool });
  me.you.pool = [];
  check('…nothing is skipped', !skipsOf(me, 'Vivi Ornitier').length, skipsOf(me, 'Vivi Ornitier'));
  me.turnKey = 'y2'; me.dirty();
  t.active = g[1]; me.dirty();
  check('on an opponent\'s turn it makes nothing', fromVivi() === 0, fromVivi());
  t.active = g[0]; me.dirty();
  check('on your next turn it is back (power 3: Shock put a counter on it)', fromVivi() === 3, fromVivi());
}

console.log('Tomb Tyrant — three Zombie creature cards in the graveyard, during your turn; one at random');
{
  const { t, g, put } = pod([['Tomb Tyrant', 'Headless Rider', 'Vengeful Dead', 'Champion of the Perished', 'Gray Merchant of Asphodel', 'Swamp x4'], []]);
  const me = g[0]; lands(me, put, 'Swamp', 4);
  const tt = put(me, 'Tomb Tyrant'); put(me, 'Grizzly Bears');
  put(me, 'Headless Rider', 'graveyard'); put(me, 'Vengeful Dead', 'graveyard');
  const rec = tt.def.activated[0];
  check('two Zombie creature cards in the graveyard: it can\'t be activated', !me.activatable(tt, rec));
  put(me, 'Champion of the Perished', 'graveyard');
  t.active = g[1]; me.dirty();
  check('three, on an opponent\'s turn: not then either', !me.activatable(tt, rec));
  t.active = g[0]; me.dirty();
  const info = me.activatable(tt, rec);
  check('three, on your turn: it can', !!info);
  if (info) { me.activate(tt, rec, info); me.flush(); }
  const back = me.bf.filter(o => ['Headless Rider', 'Vengeful Dead', 'Champion of the Perished'].includes(o.def.name));
  check('…a creature is sacrificed and one Zombie card comes back', back.length === 1 && !skipsOf(me, 'Tomb Tyrant').length, { back: back.map(o => o.def.name), skips: skipsOf(me, 'Tomb Tyrant') });
  // at random: over many seeds, more than one of the three comes back
  const seen = new Set();
  for (let s = 1; s <= 12; s++) {
    const p2 = pod([['Tomb Tyrant', 'Headless Rider', 'Vengeful Dead', 'Champion of the Perished', 'Gray Merchant of Asphodel', 'Swamp x4'], []]);
    p2.t.games.forEach(x => { x.rng = sim.mulberry32(s); });
    const m2 = p2.g[0]; lands(m2, p2.put, 'Swamp', 4);
    const t2 = p2.put(m2, 'Tomb Tyrant'); p2.put(m2, 'Grizzly Bears');
    for (const n of ['Headless Rider', 'Vengeful Dead', 'Gray Merchant of Asphodel']) p2.put(m2, n, 'graveyard');
    const i2 = m2.activatable(t2, t2.def.activated[0]); if (i2) { m2.activate(t2, t2.def.activated[0], i2); m2.flush(); }
    for (const o of m2.bf) if (['Headless Rider', 'Vengeful Dead', 'Gray Merchant of Asphodel'].includes(o.def.name)) seen.add(o.def.name);
  }
  check('…chosen at random, not always the best (Gray Merchant)', seen.size >= 2, [...seen]);
}

console.log('Zul Ashur, Lich Lord — {T}: you may cast target Zombie creature card from your graveyard this turn');
{
  const { t, g, put } = pod([['Zul Ashur, Lich Lord', 'Headless Rider', 'Hill Giant', 'Swamp x4'], []]);
  const me = g[0]; lands(me, put, 'Swamp', 4);
  const zul = put(me, 'Zul Ashur, Lich Lord');
  const hr = put(me, 'Headless Rider', 'graveyard'); const hg = put(me, 'Hill Giant', 'graveyard');
  const opts0 = me.castFromOptions().map(c => c.obj.def.name);
  check('before: nothing in the graveyard may be cast', !opts0.length, opts0);
  const rec = zul.def.activated[0], info = me.activatable(zul, rec);
  if (info) { me.activate(zul, rec, info); me.flush(); }
  const opts = me.castFromOptions().map(c => c.obj.def.name);
  check('after: the Zombie (Headless Rider) may be cast from the graveyard, never the Hill Giant', opts.includes('Headless Rider') && !opts.includes('Hill Giant'), opts);
  check('…nothing is skipped', !skipsOf(me, 'Zul Ashur, Lich Lord').length, skipsOf(me, 'Zul Ashur, Lich Lord'));
  const c = me.castFromOptions().find(x => x.obj === hr);
  if (c) { if (c.mark) c.mark(); me.cast(hr, c.info); me.flush(); }
  check('…cast, for its mana cost: it is on the battlefield', hr.zone === 'battlefield', hr.zone);
  me.move(hr, 'graveyard'); me.flush();
  check('once cast, the permission is used', !me.castFromOptions().some(x => x.obj === hr));
  void t; void hg;
}
{
  const { t, g, put } = pod([['Zul Ashur, Lich Lord', 'Headless Rider', 'Swamp x4'], []]);
  const me = g[0]; lands(me, put, 'Swamp', 4);
  const zul = put(me, 'Zul Ashur, Lich Lord'); put(me, 'Headless Rider', 'graveyard');
  const rec = zul.def.activated[0], info = me.activatable(zul, rec); me.activate(zul, rec, info); me.flush();
  me.turnSeq += 1;
  check('Zul Ashur: the permission ends with the turn', !me.castFromOptions().length);
  void t;
}

console.log('Ram Through — a one-way bite; with trample the excess goes to that creature\'s controller');
{
  const { g, put } = pod([['Ram Through', 'Hill Giant', 'Forest x2'], ['Llanowar Elves']]);
  const me = g[0]; lands(me, put, 'Forest', 2);
  const hg = put(me, 'Hill Giant'); const gb = put(g[1], 'Llanowar Elves');
  const l0 = g[1].you.life;
  castFrom(me, put, 'Ram Through');
  check('Hill Giant (3 power, no trample) kills their Llanowar Elves, takes no damage back, no damage to the player', gb.zone === 'graveyard' && !hg.damage && g[1].you.life === l0, { gb: gb.zone, hg: hg.damage, life: l0 - g[1].you.life });
  check('…nothing is skipped', !skipsOf(me, 'Ram Through').length, skipsOf(me, 'Ram Through'));
}
{
  const { g, put } = pod([['Ram Through', 'Nyxbloom Ancient', 'Forest x2'], ['Hill Giant']]);
  const me = g[0]; lands(me, put, 'Forest', 2);
  put(me, 'Nyxbloom Ancient'); const gb = put(g[1], 'Hill Giant');
  const l0 = g[1].you.life;
  castFrom(me, put, 'Ram Through');
  check('Nyxbloom Ancient (5, trample): 3 to their Hill Giant, the excess 2 to its controller', gb.zone === 'graveyard' && l0 - g[1].you.life === 2, { gb: gb.zone, lost: l0 - g[1].you.life });
}

console.log('Tempt with Discovery — each opponent may search too; you search again for each who did');
{
  const { g, put } = pod([['Tempt with Discovery', 'Forest x4'], [], []]);
  const me = g[0]; lands(me, put, 'Forest', 4);
  for (let i = 0; i < 9; i++) put(g[2], 'Island');        // a seat with nine lands declines
  const n = h => h.bf.filter(o => o.def.isLand).length;
  const b0 = [n(g[0]), n(g[1]), n(g[2])];
  castFrom(me, put, 'Tempt with Discovery');
  check('the short opponent takes a land, the other declines; you get one plus one for the opponent who searched', n(g[1]) - b0[1] === 1 && n(g[2]) === b0[2] && n(g[0]) - b0[0] === 2, { before: b0, after: [n(g[0]), n(g[1]), n(g[2])] });
  check('…only lands come out (never another card type)', me.bf.every(o => o.def.isLand || o.def.name === 'Grizzly Bears'), me.bf.map(o => o.def.name));
  check('…nothing is skipped', !skipsOf(me, 'Tempt with Discovery').length, skipsOf(me, 'Tempt with Discovery'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
