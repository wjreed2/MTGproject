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
{
  // Both targets are chosen as it is cast: the Craw Wurm (the bigger) is ours; it is sacrificed before Ram Through
  // resolves, so no creature of ours deals damage — the Hill Giant is not chosen instead.
  const { t, g, put } = pod([['Ram Through', 'Hill Giant', 'Craw Wurm', 'Forest x2'], ['Llanowar Elves']]);
  const me = g[0]; lands(me, put, 'Forest', 2);
  put(me, 'Hill Giant'); const cw = put(me, 'Craw Wurm'); const le = put(g[1], 'Llanowar Elves');
  const o = put(me, 'Ram Through', 'hand'); const info = me.castable(o, 'hand');
  t.running = true; me.cast(o, info); const onStack = t.stack.some(it => it.obj === o);   // held on the stack (as if a player had priority)
  me.sacrifice(cw); t.running = false; t.run(); me.flush();
  check('Ram Through: its own-creature target (the Craw Wurm) is chosen on cast; gone at resolution, the Elves take no damage', onStack && le.zone === 'battlefield' && !le.damage, { onStack, le: le.zone, dmg: le.damage, log: me.log.map(l => l.text).slice(-4) });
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
  me.runAt(t.nextUpkeep);
  check('…at the next upkeep it triggers: a delayed trigger of the Bauble waits to go on the stack (nothing drawn yet)', me.queue.length === 1 && me.queue[0].src === mb && me.you.hand.length === h0, me.queue.length);
  me.flush();
  check('…a card drawn at the beginning of the next upkeep', me.you.hand.length === h0 + 1 && !skipsOf(me, "Mishra's Bauble").length, { d: me.you.hand.length - h0, skips: skipsOf(me, "Mishra's Bauble") });
}
{
  const { t, g, put } = pod([['Ghostway', 'Hill Giant', 'Llanowar Elves', 'Plains x3'], []]);
  const me = g[0]; lands(me, put, 'Plains', 3);
  const hg = put(me, 'Hill Giant'), le = put(me, 'Llanowar Elves');
  castFrom(me, put, 'Ghostway');
  check('Ghostway: each creature you control is exiled', hg.zone === 'exile' && le.zone === 'exile', [hg.zone, le.zone]);
  me.runAt(me.endStep); me.flush();
  check('…and both return at the beginning of the next end step', hg.zone === 'battlefield' && le.zone === 'battlefield' && !skipsOf(me, 'Ghostway').length, { z: [hg.zone, le.zone], skips: skipsOf(me, 'Ghostway') });
}
{
  const { t, g, put } = pod([['Ideas Unbound', 'Island x2'], []]);
  const me = g[0]; lands(me, put, 'Island', 2);
  const h0 = me.you.hand.length;
  castFrom(me, put, 'Ideas Unbound');
  check('Ideas Unbound: three cards drawn now', me.you.hand.length === h0 + 3, me.you.hand.length - h0);
  me.runAt(me.endStep); me.flush();
  check('…three discarded at the beginning of the next end step', me.you.hand.length === h0 && !skipsOf(me, 'Ideas Unbound').length, { d: me.you.hand.length - h0, skips: skipsOf(me, 'Ideas Unbound') });
}
{
  // A delayed trigger uses the stack: at the end step Ideas Unbound's discard goes on it with its source, the opponent
  // responds with Stifle ("counter target activated or triggered ability"), and nothing is discarded.
  const { t, g, put } = pod([['Ideas Unbound', 'Island x2'], ['Stifle', 'Island']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 2); put(op, 'Island');
  const h0 = me.you.hand.length; castFrom(me, put, 'Ideas Unbound');
  const st = put(op, 'Stifle', 'hand');
  me.runAt(me.endStep); t.collect();
  const top = t.stack[t.stack.length - 1];
  check('Ideas Unbound\'s end-step discard is a trigger on the stack, its source named', !!top && top.kind === 'ability' && top.trigger && top.src.def.name === 'Ideas Unbound', top && { kind: top.kind, label: top.label });
  const info = op.castable(st, 'hand'); if (info) op.cast(st, info);
  t.run();
  check('…the opponent counters it with Stifle: the three cards stay in hand', !!info && st.zone === 'graveyard' && me.you.hand.length === h0 + 3, { info: !!info, st: st.zone, hand: me.you.hand.length - h0 });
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

{
  // A targeting trigger chooses its target as it goes on the stack, and fizzles if the target is gone when it resolves:
  // Transcendent Dragon's trigger aims at the Hill Giant spell; that spell is countered by something else first.
  const { t, g, put } = pod([['Transcendent Dragon', 'Island x6'], ['Hill Giant', 'Mountain x4']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 6);
  const td = put(me, 'Transcendent Dragon', 'hand');
  const hg = put(op, 'Hill Giant', 'hand'); t.active = op;
  op.move(hg, 'stack'); const item = { kind: 'spell', g: op, obj: hg, label: 'Hill Giant', ctx: {}, resolve: () => op.move(hg, 'battlefield') }; t.stack.push(item);
  t.running = true;
  const info = me.castable(td, 'hand'); me.cast(td, info);
  t.stack.pop().resolve(); t.collect();                                 // the Dragon resolves; its trigger goes on the stack
  const trig = t.stack[t.stack.length - 1], aimed = trig && trig.ctx && trig.ctx.picked && [...trig.ctx.picked.values()].flat();
  check('Transcendent Dragon: the trigger is on the stack above the Hill Giant, already aimed at it', !!trig && trig.trigger && trig.src === td && !!aimed && aimed.includes(item), { trig: trig && trig.label, aimed: aimed && aimed.map(x => x.label) });
  t.counter(item, op);                                                  // the Hill Giant leaves the stack first
  t.running = false; t.run(); me.flush();
  check('…the Hill Giant was countered by something else: the trigger fizzles (the Giant stays in the graveyard, not exiled, not cast)', hg.zone === 'graveyard' && !me.bf.some(o => o.def.name === 'Hill Giant') && me.log.some(l => /fizzles/.test(l.text || '')), { hg: hg.zone, log: me.log.map(l => l.text).slice(-4) });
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

console.log('Mana spent: recorded as it is paid, one colour per unit; the AI pays to meet its own spell\'s condition');
{
  // Slaying Fire ({2}{R}) with two Islands and three Mountains: paid {R}{R}{R} so adamant is met — 4 damage.
  const { g, put } = pod([['Slaying Fire', 'Mountain x3', 'Island x2'], []]);
  const me = g[0]; lands(me, put, 'Island', 2); lands(me, put, 'Mountain', 3);
  const l0 = g[1].you.life; const { o, info } = castFrom(me, put, 'Slaying Fire');
  check('Slaying Fire with Islands and Mountains: the AI pays three red (adamant), 4 damage; the record says R, R, R', !!info && l0 - g[1].you.life === 4 && JSON.stringify(o.spentAs) === '["R","R","R"]', { lost: l0 - g[1].you.life, spent: o.spentAs });
}
{
  const { g, put } = pod([['Henge Walker', 'Mountain x3', 'Island x2'], []]);
  const me = g[0]; lands(me, put, 'Island', 2); lands(me, put, 'Mountain', 3);
  const { o } = castFrom(me, put, 'Henge Walker');
  check('Henge Walker: three Mountains paid (three of the same colour): it enters with a +1/+1 counter', ((o.counters || {})['+1/+1'] || 0) === 1, { c: o.counters, spent: o.spentAs });
}
for (const [second, want] of [['Island', false], ['Plains', true]]) {
  // Batwing Brume ({1}{W/B}) with a Scrubland: the Scrubland's mana is spent as ONE colour. With an Island it pays the
  // hybrid as white (the Island can't), so no black was spent: nobody loses life. With a Plains, white and black both.
  const { g, put } = pod([['Batwing Brume', 'Scrubland', second, 'Craw Wurm'], []]);
  const me = g[0]; put(me, 'Scrubland'); put(me, second); const cw = put(me, 'Craw Wurm'); cw.attacking = true;
  const { o, info } = castFrom(me, put, 'Batwing Brume');
  const F = require('../engine2/sim/filter'), was = c => F.condition(me, { text: `if {${c}} was spent to cast this spell` }, { src: o });
  check(`Batwing Brume with a Scrubland and a${second === 'Island' ? 'n Island: spent as {W} only — "if {B} was spent" is false' : ' Plains: {W} and {B} both spent'}`, !!info && was('W') === true && was('B') === want, { spent: o.spentAs, W: was('W'), B: was('B') });
}
{
  // Floating mana tapped ahead is spent first, keeps its source, and its colour is the one chosen as it is spent.
  const L = require('../engine2/live/legal');
  const { g, put } = pod([['Slaying Fire', 'Taiga', 'Mountain x3'], []]);
  const me = g[0]; const tg = put(me, 'Taiga'); const ms = [put(me, 'Mountain'), put(me, 'Mountain'), put(me, 'Mountain')];
  L.tapForMana(me, tg); L.tapForMana(me, ms[0]); L.tapForMana(me, ms[1]);
  const pool0 = me.you.pool.slice();
  const l0 = g[1].you.life; const { o, info } = castFrom(me, put, 'Slaying Fire');
  check('tapped ahead (Taiga with no colour named, two Mountains): Slaying Fire is paid from the floating mana, the third Mountain stays untapped', !!info && JSON.stringify(pool0) === '["RG","R","R"]' && !ms[2].tapped && me.you.pool.length === 0, { pool0, untapped: !ms[2].tapped, pool: me.you.pool });
  check('…the Taiga\'s mana is spent as red: three red, 4 damage; the Taiga and the Mountains are named as what paid', l0 - g[1].you.life === 4 && JSON.stringify(o.spentAs) === '["R","R","R"]' && o.paidWith.includes(tg), { lost: l0 - g[1].you.life, spent: o.spentAs, paid: (o.paidWith || []).map(x => x.def.name) });
  L.tapForMana(me, ms[2]); me.emptyPool();
  check('…mana left floating is gone when the step ends (with its source records)', me.you.pool.length === 0 && !(me.you.floatSrc || []).length, { pool: me.you.pool, f: me.you.floatSrc });
}

console.log('"Counter target spell unless its controller pays {X}": the AI weighs the spell against the mana\'s other use');
for (const wurm of [false, true]) {
  // Their Hill Giant (worth about 3.4) is hit by Syncopate X=1 on their turn, six Forests untapped. With nothing else to
  // do with the mana they pay {1}. With a Craw Wurm in hand (worth about 5.1) that six mana casts and five does not, they
  // keep the mana: the Giant is countered.
  const { t, g, put } = pod([['Syncopate', 'Island x6'], ['Hill Giant', 'Craw Wurm', 'Forest x6']]);
  const me = g[0], op = g[1]; lands(me, put, 'Island', 2); lands(op, put, 'Forest', 6);
  if (wurm) put(op, 'Craw Wurm', 'hand');
  const cs = put(me, 'Syncopate', 'hand'); const hg = put(op, 'Hill Giant', 'hand'); t.active = op; for (const x of g) x.phase = 'main1';
  op.move(hg, 'stack'); const item = { kind: 'spell', g: op, obj: hg, label: 'Hill Giant', ctx: {}, resolve: () => op.move(hg, 'battlefield') }; t.stack.push(item);
  const info = me.castable(cs, 'hand'); if (info) { me.cast(cs, info, { aim: item, x: 1 }); me.flush(); }
  t.settle && t.settle(); op.flush(); me.flush();
  check(`Syncopate X=1 on their Hill Giant, ${wurm ? 'Craw Wurm in hand: they keep the mana, the Giant is exiled' : 'nothing else in hand: they pay {1}, the Giant resolves'}`, !!info && hg.zone === (wurm ? 'exile' : 'battlefield'), { hg: hg.zone, log: me.log.map(l => l.text).slice(-3) });
}
{
  // Our own upkeep-type cost: Gateway Plaza "sacrifice it unless you pay {1}" with six Forests out (the Plaza is the
  // seventh land: worth 1.5). Nothing else to cast: pay {1} and keep it. A Craw Wurm in hand (worth about 5.1) that six
  // mana casts and five does not: keep the mana, the Plaza is sacrificed.
  for (const big of [false, true]) {
    const { g, put } = pod([['Gateway Plaza', 'Craw Wurm', 'Forest x6'], []]);
    const me = g[0]; lands(me, put, 'Forest', 6);
    if (big) put(me, 'Craw Wurm', 'hand');
    const gp = put(me, 'Gateway Plaza', 'hand'); me.playLand ? me.playLand(gp) : me.move(gp, 'battlefield'); me.flush();
    const alt = big ? 'Craw Wurm in hand' : 'nothing else';
    check(`Gateway Plaza (AI), ${alt}: ${big ? 'not paid, sacrificed' : 'paid {1}, kept'}`, gp.zone === (big ? 'graveyard' : 'battlefield'), { gp: gp.zone, log: me.log.map(l => l.text).slice(-3) });
  }
}

console.log('Targets chosen as a spell or ability goes on the stack (rule 601.2c), rechecked as it resolves (608.2b)');
{
  const held = (t, me, o) => { const info = me.castable(o, 'hand'); t.running = true; me.cast(o, info); return t.stack.find(it => it.obj === o); };
  const finish = (t, me) => { t.running = false; t.run(); me.flush(); };
  const objs = it => (it && it.ctx.picked ? [...it.ctx.picked.values()].flat() : []);
  const players = it => (it && it.ctx.tpPick ? [...it.ctx.tpPick.values()].filter(Boolean) : []);
  {
    // Target player: chosen on cast; that player gone from the game before it resolves, and the spell does nothing.
    const { t, g, put } = pod([['Mind Rot', 'Swamp x3'], ['Hill Giant', 'Llanowar Elves', 'Island'], ['Craw Wurm']]);
    const me = g[0]; lands(me, put, 'Swamp', 3);
    for (const n of ['Hill Giant', 'Llanowar Elves', 'Island']) put(g[1], n, 'hand');
    put(g[2], 'Craw Wurm', 'hand');
    const it = held(t, me, put(me, 'Mind Rot', 'hand'));
    const p = players(it)[0], aimed = p && p.opp && p.opp.game;
    const k = aimed ? aimed.you.hand.length : -1;
    if (aimed) t.eliminate(aimed, 'conceded');
    const others = g.filter(h => h !== me && h !== aimed).map(h => h.you.hand.length);
    finish(t, me);
    check('Mind Rot: the player is chosen as it is cast (on the stack item)', !!aimed, players(it));
    check('…that player leaves the game in response: no one discards, the spell fizzles', aimed && aimed.you.hand.length === k && g.filter(h => h !== me && h !== aimed).map(h => h.you.hand.length).join() === others.join() && me.log.some(l => /Mind Rot fizzles/.test(l.text || '')), { k, now: aimed && aimed.you.hand.length, log: me.log.map(l => l.text).slice(-3) });
  }
  {
    // "Target player draws two cards and loses 2 life": one target; the second clause is the same player.
    const { t, g, put } = pod([['Sign in Blood', 'Swamp x2', 'Hill Giant', 'Craw Wurm'], []]);
    const me = g[0]; lands(me, put, 'Swamp', 2);
    const it = held(t, me, put(me, 'Sign in Blood', 'hand'));
    const h0 = me.you.hand.length, l0 = me.you.life, n = players(it).length;
    finish(t, me);
    check('Sign in Blood: one target player, chosen on cast (the AI: itself); it draws 2 and loses 2', n === 1 && players(it)[0].self && me.you.hand.length === h0 + 2 && l0 - me.you.life === 2, { n, hand: me.you.hand.length - h0, lost: l0 - me.you.life });
  }
  {
    // A graveyard target: removed in response, nothing else is returned instead.
    const { t, g, put } = pod([['Raise Dead', 'Hill Giant', 'Llanowar Elves', 'Swamp'], []]);
    const me = g[0]; lands(me, put, 'Swamp', 1);
    const hg = put(me, 'Hill Giant', 'graveyard'); const le = put(me, 'Llanowar Elves', 'graveyard');
    const it = held(t, me, put(me, 'Raise Dead', 'hand'));
    const [x] = objs(it), other = x === hg ? le : hg;
    if (x) me.move(x, 'exile');
    finish(t, me);
    check('Raise Dead: the creature card is chosen on cast; exiled in response, Raise Dead fizzles and returns nothing else', !!x && x.zone === 'exile' && other.zone === 'graveyard' && !me.you.hand.some(o => o.def.isCreature), { x: x && x.def.name, other: other.zone });
  }
  {
    // Two targets, one gone: the other still comes back.
    const { t, g, put } = pod([['Morbid Plunder', 'Hill Giant', 'Llanowar Elves', 'Craw Wurm', 'Swamp x3'], []]);
    const me = g[0]; lands(me, put, 'Swamp', 3);
    for (const n of ['Hill Giant', 'Llanowar Elves', 'Craw Wurm']) put(me, n, 'graveyard');
    const it = held(t, me, put(me, 'Morbid Plunder', 'hand'));
    const xs = objs(it);
    if (xs.length === 2) me.move(xs[0], 'exile');
    finish(t, me);
    check('Morbid Plunder: two creature cards chosen on cast; one exiled in response, the other still returns to hand (and no third)', xs.length === 2 && xs[0].zone === 'exile' && xs[1].zone === 'hand' && me.you.hand.filter(o => o.def.isCreature).length === 1, { xs: xs.map(o => o.def.name + ':' + o.zone) });
  }
  {
    // Animate Dead targets a creature card in a graveyard as the Aura spell is cast.
    const { t, g, put } = pod([['Animate Dead', 'Hill Giant', 'Swamp x2'], ['Craw Wurm']]);
    const me = g[0]; lands(me, put, 'Swamp', 2);
    const hg = put(me, 'Hill Giant', 'graveyard'); const cw = put(g[1], 'Craw Wurm', 'graveyard');
    const ad = put(me, 'Animate Dead', 'hand');
    const it = held(t, me, ad);
    const [x] = objs(it);
    if (x) (x === cw ? g[1] : me).move(x, 'exile');
    finish(t, me);
    check('Animate Dead: its target (a creature card in a graveyard) is chosen as it is cast', !!x && (x === cw || x === hg), objs(it).map(o => o.def.name));
    check('…exiled in response: the Aura spell fizzles to the graveyard and nothing is returned', ad.zone === 'graveyard' && !me.bf.some(o => o.def.isCreature) && [hg, cw].filter(o => o !== x).every(o => o.zone === 'graveyard'), { ad: ad.zone, bf: me.bf.map(o => o.def.name) });
  }
  {
    // …and when it resolves, the card it targeted is the one returned (here the opponent's Craw Wurm, the better card).
    const { t, g, put } = pod([['Animate Dead', 'Llanowar Elves', 'Swamp x2'], ['Craw Wurm']]);
    const me = g[0]; lands(me, put, 'Swamp', 2);
    put(me, 'Llanowar Elves', 'graveyard'); put(g[1], 'Craw Wurm', 'graveyard');
    const ad = put(me, 'Animate Dead', 'hand');
    const it = held(t, me, ad); const [x] = objs(it);
    finish(t, me);
    const back = me.bf.find(o => o.def.isCreature);
    check('Animate Dead: the card targeted on cast is the one that returns, with the Aura on it', !!x && !!back && back.def.name === x.def.name && ad.attachedTo === back, { x: x && x.def.name, back: back && back.def.name });
  }
  {
    // Untap target permanent (an activated ability): chosen as it is activated.
    const { t, g, put } = pod([['Ley Druid', 'Forest x2'], []]);
    const me = g[0]; const f1 = put(me, 'Forest'); const ld = put(me, 'Ley Druid');
    f1.tapped = true;
    const rec = ld.def.activated[0];
    t.running = true; me.activate(ld, rec, me.activatable(ld, rec));
    const it = t.stack[t.stack.length - 1];
    const [x] = objs(it);
    finish(t, me);
    check('Ley Druid: the land to untap is chosen as the ability is activated, and untapped', x === f1 && !f1.tapped, { x: x && x.def.name, tapped: f1.tapped });
  }
  {
    // A restriction on one target creature: "Target creature can't be blocked this turn" (Rogue's Passage).
    const { t, g, put } = pod([["Rogue's Passage", 'Hill Giant', 'Llanowar Elves', 'Forest x4'], []]);
    const me = g[0]; lands(me, put, 'Forest', 4); const rp = put(me, "Rogue's Passage"); const hg = put(me, 'Hill Giant'); const le = put(me, 'Llanowar Elves');
    const rec = rp.def.activated.find(r => /blocked/i.test(r.a.text || ''));
    t.running = true; me.activate(rp, rec, me.activatable(rp, rec));
    const it = t.stack[t.stack.length - 1];
    const [x] = objs(it);
    if (x) me.move(x, 'graveyard');
    const other = x === hg ? le : hg;
    finish(t, me);
    check("Rogue's Passage: the creature is chosen as it is activated; gone in response, the other creature gets nothing", !!x && !(me.chars(other).keywords.has('unblockable') || me.chars(other).keywords.has('cant_be_blocked')) && me.log.some(l => /fizzles/.test(l.text || '')), { x: x && x.def.name, log: me.log.map(l => l.text).slice(-3) });
  }
  {
    // Equip: the creature is the ability's target, on the stack item; gone in response, nothing is equipped.
    const { t, g, put } = pod([['Shadowspear', 'Hill Giant', 'Llanowar Elves', 'Forest x2'], []]);
    const me = g[0]; lands(me, put, 'Forest', 2); const bs = put(me, 'Shadowspear'); put(me, 'Hill Giant'); put(me, 'Llanowar Elves');
    const rec = bs.def.activated.find(r => /^equip/i.test(String(r.a.text || '')));
    t.running = true; me.activate(bs, rec, me.activatable(bs, rec));
    const it = t.stack[t.stack.length - 1];
    const [x] = objs(it);
    if (x) me.move(x, 'graveyard');
    finish(t, me);
    check('Shadowspear: the creature to equip is on the stack item; gone in response, Shadowspear stays unattached', !!x && !bs.attachedTo, { x: x && x.def.name, att: bs.attachedTo && bs.attachedTo.def.name });
  }
  {
    // "Target player or planeswalker" damage (Lava Spike): the player is chosen on cast; out of the game, no damage.
    const { t, g, put } = pod([['Lava Spike', 'Mountain'], [], []]);
    const me = g[0]; lands(me, put, 'Mountain', 1);
    const it = held(t, me, put(me, 'Lava Spike', 'hand'));
    const p = players(it)[0], aimed = p && p.opp && p.opp.game, other = g.find(h => h !== me && h !== aimed);
    const l0 = other.you.life;
    if (aimed) t.eliminate(aimed, 'conceded');
    finish(t, me);
    check('Lava Spike: the player is chosen on cast; that player gone, the other opponent takes nothing', !!aimed && other.you.life === l0, { p, l0, now: other.you.life });
  }
  {
    // Vicious Shadows: the player is chosen as the trigger goes on the stack (the AI: the fullest hand then); the damage is
    // that player's hand as it resolves — not another player's.
    const { t, g, put } = pod([['Vicious Shadows', 'Llanowar Elves'], ['Hill Giant', 'Swamp', 'Plains'], ['Forest', 'Island']]);
    const me = g[0]; put(me, 'Vicious Shadows'); const le = put(me, 'Llanowar Elves');
    for (const n of ['Hill Giant', 'Swamp', 'Plains']) put(g[1], n, 'hand');
    for (const n of ['Forest', 'Island']) put(g[2], n, 'hand');
    t.running = true; me.destroy(le); t.collect();
    const it = t.stack.find(x => x.src && x.src.def.name === 'Vicious Shadows');
    const p = players(it)[0];
    for (const o of g[1].you.hand.slice()) g[1].discard(o);          // the fullest hand empties in response
    const l1 = g[1].you.life, l2 = g[2].you.life;
    finish(t, me);
    check('Vicious Shadows: the player (the fullest hand) is chosen as the trigger goes on the stack', !!p && p.opp && p.opp.game === g[1], p);
    check('…their hand emptied in response: they take 0, and the other opponent is not hit instead', g[1].you.life === l1 && g[2].you.life === l2, { l1: l1 - g[1].you.life, l2: l2 - g[2].you.life });
  }
  {
    // Clavileño: "target attacking Vampire that isn't a Demon" is chosen as the attack trigger goes on the stack.
    const { t, g, put } = pod([['Clavileño, First of the Blessed', 'Vampire Nighthawk x2'], []]);
    const me = g[0]; const cl = put(me, 'Clavileño, First of the Blessed');
    const vs = me.you.library.filter(o => o.def.name === 'Vampire Nighthawk').concat(me.you.hand.filter(o => o.def.name === 'Vampire Nighthawk'));
    for (const v of vs) { me.move(v, 'battlefield'); v.sick = false; v.attacking = true; }
    me.flush();
    t.running = true; me.queue.push({ src: cl, rec: cl.def.triggers[0], evt: { obj: vs[0], controller: 'you' } }); t.collect();
    const it = t.stack.find(x => x.src === cl);
    const [x] = objs(it);
    if (x) me.move(x, 'graveyard');
    finish(t, me);
    const F = require('../engine2/sim/filter');
    const other = vs.find(v => v !== x);
    check('Clavileño: the Vampire is chosen as the trigger goes on the stack; gone in response, the other does not become a Demon', !!x && !!other && !F.matches(me, { sub: ['Demon'] }, other, cl), { x: x && x.zone });
  }
  {
    // Deflecting Swat: the spell it targets is chosen as it is cast; that spell gone before it resolves, Swat does nothing.
    const { t, g, put } = pod([['Deflecting Swat', 'Hill Giant', 'Mountain x3'], ['Lightning Bolt', 'Mountain']]);
    const me = g[0], op = g[1]; lands(me, put, 'Mountain', 3); const hg = put(me, 'Hill Giant'); lands(op, put, 'Mountain', 1);
    const bolt = put(op, 'Lightning Bolt', 'hand');
    // The AI's Bolt at our Hill Giant, put on the stack by hand (the AI pilot aims Bolt at a player).
    const k = bolt.def.statics[0].a.effects[0];
    op.move(bolt, 'stack');
    const bi = { kind: 'spell', g: op, obj: bolt, label: 'Lightning Bolt', ctx: { src: bolt, spell: true, picked: new Map([[k, [hg]]]), announced: new Set([k]) }, resolve: () => {} };
    t.running = true; t.stack.push(bi);
    const sw = put(me, 'Deflecting Swat', 'hand'); me.cast(sw, me.castable(sw, 'hand'), { aim: bi });
    const si = t.stack.find(x => x.obj === sw);
    const [x] = objs(si);
    t.stack.splice(t.stack.indexOf(bi), 1); op.move(bolt, 'graveyard');
    finish(t, me);
    check('Deflecting Swat: its target (the Bolt) is on the stack item; the Bolt gone, Swat fizzles', x === bi && me.log.some(l => /Deflecting Swat fizzles/.test(l.text || '')), { x: x && x.label, log: me.log.map(l => l.text).slice(-3) });
  }
  {
    // Volo: "target permanent you control named Volo's Journal" is chosen as the ability is activated; gone, no cards.
    const { t, g, put } = pod([['Volo, Itinerant Scholar', 'Llanowar Elves', 'Forest x6'], []]);
    const me = g[0]; lands(me, put, 'Forest', 6); const vo = put(me, 'Volo, Itinerant Scholar');
    const jr = me.bf.find(o => o.def.name === "Volo's Journal");
    const c = put(me, 'Llanowar Elves', 'hand'); me.cast(c, me.castable(c, 'hand')); me.flush(); vo.sick = false;
    const rec = vo.def.activated[0], h0 = me.you.hand.length;
    t.running = true; me.activate(vo, rec, me.activatable(vo, rec));
    const it = t.stack.find(x => x.src === vo);
    const [x] = objs(it);
    me.move(jr, 'graveyard');
    finish(t, me);
    check("Volo: the Journal is the ability's target on the stack; gone in response, nothing is drawn", x === jr && me.you.hand.length === h0, { x: x && x.def.name, drew: me.you.hand.length - h0 });
  }
  {
    // "Target land you control becomes an X/X Elemental creature …" (Destiny Spinner): the land is chosen as the ability is
    // activated, and becomes a creature of the size the clause beside it gives.
    const { t, g, put } = pod([['Destiny Spinner', 'Forest x5'], []]);
    const me = g[0]; lands(me, put, 'Forest', 5); const ds = put(me, 'Destiny Spinner');
    const rec = ds.def.activated[0];
    t.running = true; me.activate(ds, rec, me.activatable(ds, rec));
    const it = t.stack.find(x => x.src === ds);
    const [x] = objs(it);
    finish(t, me);
    check('Destiny Spinner: the land is chosen on activation and becomes a 1/1 creature (one enchantment)', !!x && x.def.isLand && me.isCreature(x) && me.chars(x).power === 1, { x: x && x.def.name, cr: x && me.isCreature(x), p: x && me.chars(x).power });
  }
  {
    // A token copy of target creature you control (Cackling Counterpart): the creature gone, no token.
    const { t, g, put } = pod([['Cackling Counterpart', 'Hill Giant', 'Island x3'], []]);
    const me = g[0]; lands(me, put, 'Island', 3); const hg = put(me, 'Hill Giant');
    const it = held(t, me, put(me, 'Cackling Counterpart', 'hand'));
    const [x] = objs(it);
    me.move(hg, 'graveyard');
    finish(t, me);
    check('Cackling Counterpart: the creature to copy is chosen on cast; gone in response, no token is made', x === hg && !me.bf.some(o => o.isToken && o.def.name === 'Hill Giant'), { x: x && x.def.name });
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
