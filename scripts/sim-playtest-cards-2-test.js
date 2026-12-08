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

console.log('"…unless you pay {…}": any mana cost, "for each …" counts, and energy');
{
  const { g, put } = pod([['Gateway Plaza', 'Plains x2'], []]);
  const me = g[0]; put(me, 'Plains');
  const gp = put(me, 'Gateway Plaza');
  check('Gateway Plaza with an untapped Plains: {1} is paid, it stays', gp.zone === 'battlefield' && me.bf.some(o => o.def.name === 'Plains' && o.tapped) && !skipsOf(me, 'Gateway Plaza').length, { zone: gp.zone, skips: skipsOf(me, 'Gateway Plaza') });
}
{
  const { g, put } = pod([['Gateway Plaza'], []]);
  const gp = put(g[0], 'Gateway Plaza');
  check('…with no mana: sacrificed', gp.zone === 'graveyard', gp.zone);
}
{
  const { g, put } = pod([['Krosan Cloudscraper', 'Forest x2'], []]);
  const me = g[0]; const kc = put(me, 'Krosan Cloudscraper');
  fire(me, kc, 0, { event: 'upkeep' });
  check('Krosan Cloudscraper, upkeep, no {G}{G}: sacrificed', kc.zone === 'graveyard' && !skipsOf(me, 'Krosan Cloudscraper').length, { zone: kc.zone, skips: skipsOf(me, 'Krosan Cloudscraper') });
}
{
  const { g, put } = pod([['Krosan Cloudscraper', 'Forest x2'], []]);
  const me = g[0]; lands(me, put, 'Forest', 2); const kc = put(me, 'Krosan Cloudscraper');
  fire(me, kc, 0, { event: 'upkeep' });
  check('…with {G}{G}: paid, it stays', kc.zone === 'battlefield' && me.bf.filter(o => o.def.name === 'Forest' && o.tapped).length === 2, kc.zone);
}
{
  const { g, put } = pod([['Megatherium', 'Opt', 'Shock', 'Forest x3'], []]);
  const me = g[0]; lands(me, put, 'Forest', 3); put(me, 'Opt', 'hand'); put(me, 'Shock', 'hand');
  const mg = put(me, 'Megatherium');
  check('Megatherium with two cards in hand: {1} for each — two lands tapped, it stays', mg.zone === 'battlefield' && me.bf.filter(o => o.def.name === 'Forest' && o.tapped).length === 2 && !skipsOf(me, 'Megatherium').length, { zone: mg.zone, skips: skipsOf(me, 'Megatherium') });
}
{
  const { g, put } = pod([['Static Prison'], []]);
  const me = g[0]; const sp = put(me, 'Static Prison');
  me.you.pcounters = { energy: 1 };
  fire(me, sp, 1, { event: 'turn_begins' });
  check('Static Prison with 1 energy: {E} is paid (energy 0), it stays', sp.zone === 'battlefield' && me.you.pcounters.energy === 0 && !skipsOf(me, 'Static Prison').length, { zone: sp.zone, e: me.you.pcounters, skips: skipsOf(me, 'Static Prison') });
  fire(me, sp, 1, { event: 'turn_begins' });
  check('…with none: sacrificed', sp.zone === 'graveyard', sp.zone);
}

console.log('Delayed effects: "at the beginning of the next end step / the next turn\'s upkeep"');
{
  const { t, g, put } = pod([["Mishra's Bauble"], []]);
  const me = g[0]; const mb = put(me, "Mishra's Bauble");
  const h0 = me.you.hand.length, rec = mb.def.activated[0], info = me.activatable(mb, rec);
  if (info) { me.activate(mb, rec, info); me.flush(); }
  check("Mishra's Bauble: nothing drawn now", !!info && me.you.hand.length === h0 && mb.zone === 'graveyard', { info: !!info, d: me.you.hand.length - h0 });
  for (const fn of t.nextUpkeep.splice(0)) fn();
  check('…a card drawn at the beginning of the next upkeep', me.you.hand.length === h0 + 1 && !skipsOf(me, "Mishra's Bauble").length, { d: me.you.hand.length - h0, skips: skipsOf(me, "Mishra's Bauble") });
}
{
  const { t, g, put } = pod([['Ghostway', 'Hill Giant', 'Llanowar Elves', 'Plains x3'], []]);
  const me = g[0]; lands(me, put, 'Plains', 3);
  const hg = put(me, 'Hill Giant'), le = put(me, 'Llanowar Elves');
  castFrom(me, put, 'Ghostway');
  check('Ghostway: each creature you control is exiled', hg.zone === 'exile' && le.zone === 'exile', [hg.zone, le.zone]);
  for (const fn of t.active.endStep.splice(0)) fn();
  check('…and both return at the beginning of the next end step', hg.zone === 'battlefield' && le.zone === 'battlefield' && !skipsOf(me, 'Ghostway').length, { z: [hg.zone, le.zone], skips: skipsOf(me, 'Ghostway') });
}
{
  const { t, g, put } = pod([['Ideas Unbound', 'Island x2'], []]);
  const me = g[0]; lands(me, put, 'Island', 2);
  const h0 = me.you.hand.length;
  castFrom(me, put, 'Ideas Unbound');
  check('Ideas Unbound: three cards drawn now', me.you.hand.length === h0 + 3, me.you.hand.length - h0);
  for (const fn of t.active.endStep.splice(0)) fn();
  check('…three discarded at the beginning of the next end step', me.you.hand.length === h0 && !skipsOf(me, 'Ideas Unbound').length, { d: me.you.hand.length - h0, skips: skipsOf(me, 'Ideas Unbound') });
}
{
  // cast on another player's turn, "the next end step" is that turn's (the active player's)
  const { t, g, put } = pod([['Ideas Unbound', 'Island x2'], []]);
  const me = g[0]; lands(me, put, 'Island', 2); t.active = g[1];
  const o = put(me, 'Ideas Unbound', 'hand'); me.cast(o, me.castable(o, 'free')); me.flush();
  check('…cast during an opponent\'s turn: the discard waits for that turn\'s end step', g[1].endStep.length === 1 && !me.endStep.length, [g[1].endStep.length, me.endStep.length]);
}

console.log('"If that spell is countered this way, … instead of into that player\'s graveyard"');
/** Their Hill Giant on the stack; we cast `name` at it with Islands enough. Returns the giant and what we saw. */
function counterIt(name, islands, opMountains, pilot) {
  const { t, g, put } = pod([[name, 'Island x6'], ['Hill Giant', 'Mountain x4']], pilot ? { pilot } : undefined);
  const me = g[0], op = g[1]; lands(me, put, 'Island', islands); lands(op, put, 'Mountain', opMountains || 0);
  const cs = put(me, name, 'hand');
  const hg = put(op, 'Hill Giant', 'hand'); t.active = op;
  op.move(hg, 'stack'); const item = { kind: 'spell', g: op, obj: hg, label: 'Hill Giant', ctx: {}, resolve: () => op.move(hg, 'battlefield') }; t.stack.push(item);
  const info = me.castable(cs, 'hand'); if (info) { me.cast(cs, info, { aim: item, x: 1 }); me.flush(); }
  t.settle && t.settle(); op.flush(); me.flush();
  return { me, op, hg, info, skips: skipsOf(me, name) };
}
{
  const r = counterIt('Memory Lapse', 2);
  check('Memory Lapse: the Hill Giant goes on top of its owner\'s library, not the graveyard', !!r.info && r.hg.zone === 'library' && r.op.you.library[0] === r.hg && !r.skips.length, { zone: r.hg.zone, skips: r.skips });
}
{
  const r = counterIt('Dissipate', 3);
  check('Dissipate: the Hill Giant is exiled instead', !!r.info && r.hg.zone === 'exile' && !r.skips.length, { zone: r.hg.zone, skips: r.skips });
}
{
  const r = counterIt('Remand', 2);
  check('Remand: the Hill Giant returns to its owner\'s hand, and Remand draws a card', !!r.info && r.hg.zone === 'hand' && r.op.you.hand.includes(r.hg) && r.me.you.hand.length === 1 && !r.skips.length, { zone: r.hg.zone, skips: r.skips, hand: r.me.you.hand.length });
}
{
  const r = counterIt('Hinder', 3);
  check('Hinder: an opponent\'s spell goes to the bottom of their library (our choice of top or bottom)', !!r.info && r.hg.zone === 'library' && r.op.you.library[r.op.you.library.length - 1] === r.hg && !r.skips.length, { zone: r.hg.zone, skips: r.skips });
}
{
  // Syncopate X=1 — they have no mana to pay: countered and exiled. With mana to pay, they pay: nothing is moved.
  const r = counterIt('Syncopate', 2, 0);
  check('Syncopate X=1, unpaid: the Hill Giant is exiled', !!r.info && r.hg.zone === 'exile' && !r.skips.length, { zone: r.hg.zone, skips: r.skips });
  const r2 = counterIt('Syncopate', 2, 4);
  check('Syncopate X=1, paid: the Hill Giant is not countered, so it is not exiled', r2.hg.zone !== 'exile' && r2.hg.zone !== 'graveyard', { zone: r2.hg.zone, skips: r2.skips });
}

{
  // Transcendent Dragon (flash): cast in response to their Hill Giant; as it enters it counters the giant, exiles it, and we
  // may cast it without paying its mana cost.
  const { t, g, put } = pod([['Transcendent Dragon', 'Island x6'], ['Hill Giant', 'Mountain x4']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 6);
  const td = put(me, 'Transcendent Dragon', 'hand');
  const hg = put(op, 'Hill Giant', 'hand'); t.active = op;
  op.move(hg, 'stack'); const item = { kind: 'spell', g: op, obj: hg, label: 'Hill Giant', ctx: {}, resolve: () => op.move(hg, 'battlefield') }; t.stack.push(item);
  const info = me.castable(td, 'hand'); if (info) { me.cast(td, info); me.flush(); }
  t.settle && t.settle(); op.flush(); me.flush();
  check('Transcendent Dragon: the Hill Giant is countered and exiled, then cast by us for free', !!info && td.zone === 'battlefield' && me.bf.some(o => o.def.name === 'Hill Giant') && !skipsOf(me, 'Transcendent Dragon').length,
    { td: td.zone, hg: hg.zone, mine: me.bf.map(o => o.def.name), skips: skipsOf(me, 'Transcendent Dragon'), log: me.log.map(l => l.text).slice(-8) });
}

console.log('Threshold and descend — "as long as there are N or more (permanent) cards in your graveyard"');
{
  const { g, put } = pod([['Werebear', 'Dreadwing Scavenger', 'Island x7'], []]);
  const me = g[0], wb = put(me, 'Werebear'), ds = put(me, 'Dreadwing Scavenger');
  const before = [me.chars(wb).power, me.chars(wb).toughness, me.chars(ds).power, me.hasKw(ds, 'deathtouch')];
  while (me.you.graveyard.length < 6) put(me, 'Island', 'graveyard');
  me.dirty(); const six = me.chars(wb).power;
  put(me, 'Island', 'graveyard'); me.dirty();
  check('Werebear: 1/1 with six cards in the graveyard, 4/4 with seven', before[0] === 1 && six === 1 && me.chars(wb).power === 4 && me.chars(wb).toughness === 4, { before, six, gy: me.you.graveyard.length, now: [me.chars(wb).power, me.chars(wb).toughness] });
  check('Dreadwing Scavenger: +1/+1 and deathtouch at seven', before[2] === 2 && !before[3] && me.chars(ds).power === 3 && me.hasKw(ds, 'deathtouch'), { before, now: [me.chars(ds).power, me.hasKw(ds, 'deathtouch')] });
  check('…nothing is skipped', !skipsOf(me, 'Werebear').length && !skipsOf(me, 'Dreadwing Scavenger').length, [skipsOf(me, 'Werebear'), skipsOf(me, 'Dreadwing Scavenger')]);
}
{
  // Descend 4 counts permanent cards only: four Shocks don't, four Islands do.
  const { g, put } = pod([['Basking Capybara', 'Echo of Dusk', 'Shock x4', 'Island x4'], []]);
  const me = g[0], bc = put(me, 'Basking Capybara'), ed = put(me, 'Echo of Dusk');
  for (let i = 0; i < 4; i++) put(me, 'Shock', 'graveyard');
  me.dirty(); const spells = [me.chars(bc).power, me.hasKw(ed, 'lifelink')];
  for (let i = 0; i < 4; i++) put(me, 'Island', 'graveyard');
  me.dirty();
  check('Basking Capybara: four Shocks in the graveyard are not permanent cards (1 power); four Islands are (4 power)', spells[0] === 1 && me.chars(bc).power === 4, { spells, now: me.chars(bc).power });
  check('Echo of Dusk: +1/+1 and lifelink with four permanent cards', !spells[1] && me.hasKw(ed, 'lifelink') && me.chars(ed).power === 3, { spells, now: [me.chars(ed).power, me.hasKw(ed, 'lifelink')] });
}
{
  const { g, put } = pod([['Mindwhisker', 'Island x7'], ['Hill Giant']]);
  const me = g[0], op = g[1]; put(me, 'Mindwhisker'); const hg = put(op, 'Hill Giant');
  for (let i = 0; i < 7; i++) put(me, 'Island', 'graveyard');
  me.dirty(); op.dirty();
  check("Mindwhisker at seven: the opponents' Hill Giant gets -1/-0", op.chars(hg).power === 2, op.chars(hg).power);
}

console.log('"If {R} / at least three red mana / five or more mana was spent to cast this spell"');
for (const [lands3, want] of [[['Mountain', 'Mountain', 'Mountain'], 4], [['Island', 'Island', 'Mountain'], 3]]) {
  const { g, put } = pod([['Slaying Fire', 'Mountain x3', 'Island x2'], []]);
  const me = g[0]; for (const l of lands3) put(me, l);
  const l0 = g[1].you.life; const { info } = castFrom(me, put, 'Slaying Fire');
  check(`Slaying Fire paid with ${lands3.join(', ')}: ${want} damage`, !!info && l0 - g[1].you.life === want && !skipsOf(me, 'Slaying Fire').length, { lost: l0 - g[1].you.life, skips: skipsOf(me, 'Slaying Fire') });
}
for (const [spell, n] of [['Fell the Mighty', 10], ['Opt', 3]]) {
  const { g, put } = pod([['Exhibition Tidecaller', spell, 'Plains x5', 'Island x2'], ['Island x14']]);
  const me = g[0]; put(me, 'Exhibition Tidecaller'); lands(me, put, 'Plains', 5); put(me, 'Island');
  const gy = () => g.reduce((k, x) => k + x.you.graveyard.filter(o => o.def.name === 'Island').length, 0), b = gy();
  castFrom(me, put, spell);
  check(`Exhibition Tidecaller: casting ${spell} (${n === 10 ? 'five mana' : 'one mana'}) mills ${n}`, gy() - b === n && !skipsOf(me, 'Exhibition Tidecaller').length, { milled: gy() - b, skips: skipsOf(me, 'Exhibition Tidecaller') });
}

console.log('"When that creature dies this turn, …"');
{
  const { g, put } = pod([['Searing Blood', 'Mountain x2'], ['Llanowar Elves']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 2); const el = put(op, 'Llanowar Elves');
  const l0 = op.you.life; const { info } = castFrom(me, put, 'Searing Blood');
  check('Searing Blood kills the Llanowar Elves: 3 damage to its controller', !!info && el.zone === 'graveyard' && l0 - op.you.life === 3 && !skipsOf(me, 'Searing Blood').length, { el: el.zone, lost: l0 - op.you.life, skips: skipsOf(me, 'Searing Blood'), log: me.log.map(l => l.text).slice(-6) });
}
{
  const { g, put } = pod([['Searing Blood', 'Mountain x2'], ['Hill Giant']]);
  const me = g[0], op = g[1]; lands(me, put, 'Mountain', 2); const hg = put(op, 'Hill Giant');
  const l0 = op.you.life; castFrom(me, put, 'Searing Blood');
  check('Searing Blood on a Hill Giant that lives: no damage to its controller', hg.zone === 'battlefield' && op.you.life === l0, { hg: hg.zone, life: op.you.life - l0 });
}
{
  const { t, g, put } = pod([['Felonious Rage', 'Craw Wurm', 'Mountain x2'], []]);
  const me = g[0]; lands(me, put, 'Mountain', 2); const cw = put(me, 'Craw Wurm');
  castFrom(me, put, 'Felonious Rage');
  const pumped = me.chars(cw).power;
  me.sacrifice(cw); me.flush();
  check('Felonious Rage: +2/+0 now; when the Craw Wurm dies this turn, a 2/2 Detective', pumped === 8 && me.bf.some(o => o.isToken && /Detective/.test(o.def.name + ' ' + [...(o.def.subLc || [])].join(' '))) && !skipsOf(me, 'Felonious Rage').length,
    { pumped, bf: me.bf.map(o => o.def.name), skips: skipsOf(me, 'Felonious Rage') });
  // a later turn: nothing more
  const { g: g2, put: put2 } = pod([['Felonious Rage', 'Craw Wurm', 'Mountain x2'], []]);
  const m2 = g2[0]; lands(m2, put2, 'Mountain', 2); const cw2 = put2(m2, 'Craw Wurm'); castFrom(m2, put2, 'Felonious Rage');
  m2.table.round++;
  m2.sacrifice(cw2); m2.flush();
  check('…dying on a later turn makes no Detective', !m2.bf.some(o => o.isToken), m2.bf.map(o => o.def.name));
}
{
  // Rushed Rebirth: chooses our Craw Wurm; when it dies, a creature card with lesser mana value (Llanowar Elves) enters tapped.
  const { g, put } = pod([['Rushed Rebirth', 'Craw Wurm', 'Llanowar Elves', 'Swamp', 'Forest'], []]);
  const me = g[0]; put(me, 'Swamp'); put(me, 'Forest'); const cw = put(me, 'Craw Wurm');
  castFrom(me, put, 'Rushed Rebirth');
  me.sacrifice(cw); me.flush();
  const el = me.bf.find(o => o.def.name === 'Llanowar Elves');
  check('Rushed Rebirth: the Craw Wurm dies; Llanowar Elves comes from the library tapped', !!el && el.tapped && !skipsOf(me, 'Rushed Rebirth').length, { bf: me.bf.map(o => o.def.name), skips: skipsOf(me, 'Rushed Rebirth') });
}

console.log('Backup — "If that\'s another creature, it gains …"');
{
  const { g, put } = pod([['Cragsmasher Yeti', 'Craw Wurm'], []]);
  const me = g[0], cw = put(me, 'Craw Wurm'); cw.summoningSick = false; const y = put(me, 'Cragsmasher Yeti');
  me.flush();
  const on = [cw, y].find(o => ((o.counters || {})['+1/+1'] || 0) === 2);
  check('Cragsmasher Yeti backup 2 on the Craw Wurm: two counters, and the Wurm gains trample this turn', on === cw && me.hasKw(cw, 'trample') && !skipsOf(me, 'Cragsmasher Yeti').length, { on: on && on.def.name, trample: me.hasKw(cw, 'trample'), skips: skipsOf(me, 'Cragsmasher Yeti') });
}
{
  const { g, put } = pod([['Consuming Aetherborn'], []]);
  const me = g[0], ca = put(me, 'Consuming Aetherborn');
  me.flush();
  check('Consuming Aetherborn alone: the counter goes on itself, and "if that\'s another creature" grants nothing extra (no skip)', ((ca.counters || {})['+1/+1'] || 0) === 1 && !skipsOf(me, 'Consuming Aetherborn').length, { c: ca.counters, skips: skipsOf(me, 'Consuming Aetherborn') });
}
{
  const { g, put } = pod([['Consuming Aetherborn', 'Craw Wurm'], []]);
  const me = g[0], cw = put(me, 'Craw Wurm'); const ca = put(me, 'Consuming Aetherborn');
  me.flush();
  check('Consuming Aetherborn backup on the Craw Wurm: it gains lifelink', ((cw.counters || {})['+1/+1'] || 0) === 1 && me.hasKw(cw, 'lifelink'), { c: cw.counters, ll: me.hasKw(cw, 'lifelink') });
}

console.log('Addendum — "If you cast this spell during your main phase"');
for (const main of [true, false]) {
  const { t, g, put } = pod([['Might of Old Krosa', 'Craw Wurm', 'Forest'], []]);
  const me = g[0]; put(me, 'Forest'); const cw = put(me, 'Craw Wurm');
  if (!main) { t.active = g[1]; for (const x of g) x.dirty(); }
  const { info } = castFrom(me, put, 'Might of Old Krosa');
  check(`Might of Old Krosa ${main ? 'in our main phase: +4/+4 instead' : "on an opponent's turn: +2/+2"}`, !!info && me.chars(cw).power === (main ? 10 : 8) && !skipsOf(me, 'Might of Old Krosa').length, { p: me.chars(cw).power, skips: skipsOf(me, 'Might of Old Krosa') });
}
{
  const { g, put } = pod([["Arrester's Zeal", 'Craw Wurm', 'Plains'], []]);
  const me = g[0]; put(me, 'Plains'); const cw = put(me, 'Craw Wurm');
  castFrom(me, put, "Arrester's Zeal");
  check("Arrester's Zeal in our main phase: +2/+2 and flying", me.chars(cw).power === 8 && me.hasKw(cw, 'flying'), { p: me.chars(cw).power, fl: me.hasKw(cw, 'flying') });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
