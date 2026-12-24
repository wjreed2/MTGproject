#!/usr/bin/env node
'use strict';
// Part test T112: a permanent's grant "[Once during each of your turns,] you may cast a <kind> spell from your graveyard by
// <costs> in addition to paying its other costs [. If a spell cast this way would be put into your graveyard, exile it
// instead.]" (read/play_from_zone.js staticOf st.extra with read/cost.js gyExtraParts; read/cost.js readIncrease claims the
// data's cost_increase half; Game#castFromOptions offers it only when the costs are payable now, Game#cast pays them after
// the mana; pilot.js only when the costs are spare; live/legal.js offers it to the person through castFromOptions).
// Three seats (me = the person unless the row says AI, op, op2): who may cast, who pays, and that the others are untouched.
// Cards: scripts/fixtures/parts/t112-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const legal = require('../engine2/live/legal');
const cards = require(path.join(__dirname, 'fixtures/parts/t112-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const KO = 'Kotis, Sibsig Champion', EB = 'Exploration Broodship', MA = 'Maestros Ascendancy';
const POOL = 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C']);
function row(label, decks, ai, fn) {
  try { const H = mk(decks, { ai, cards }); fn(H, label + (ai ? ' (AI seats)' : ' (person on me)')); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); }
}
const gy = (H, s) => H.put(s, 'graveyard');
const inZone = (H, s, z) => { const [seat, name] = s.split(':'); const g = H.G(seat); return z === 'battlefield' ? g.bf.some(o => o.def.name === name) : g.you[z].some(o => o.def.name === name); };
const withTurn = (H, seat, f) => { const g = H.G(seat), was = H.t.active, ph = g.phase; H.t.active = g; g.phase = 'main1'; try { return f(g); } finally { H.t.active = was; g.phase = ph; } };
// the castFromOptions entry for a graveyard card (mana in the pool: only the grant's own costs can stop it)
const opt = (H, s) => { const [seat, name] = s.split(':'); return withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const r = g.castFromOptions().find(c => c.obj.def.name === name && c.obj.zone === 'graveyard'); g.you.pool.length = 0; return r || null; }); };
const castGy = (H, s) => { const [seat, name] = s.split(':'); return withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const c = g.castFromOptions().find(x => x.obj.def.name === name && x.obj.zone === 'graveyard'); if (!c) { g.you.pool.length = 0; return null; } if (c.mark) c.mark(); g.cast(c.obj, c.info); g.you.pool.length = 0; H.settle(); return c.obj; }); };
const offered = (H, seat, name) => withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const ok = legal.legalActions(g).some(a => a.type === 'cast' && a._ && a._.obj.def.name === name && a._.obj.zone === 'graveyard'); g.you.pool.length = 0; return ok; });
const setCtr = (H, s, n, kind) => { const { g, o } = H.ref(s); o.counters = Object.assign({}, o.counters, { [kind || '+1/+1']: n }); g.dirty(); };
const gyN = (H, seat) => H.G(seat).you.graveyard.length, exN = (H, seat) => H.G(seat).you.exile.length;

// ── Kotis: a creature spell, once during each of your turns, exiling three other cards from your graveyard ──────────────
row('Kotis WHO (3 seats): op casts Hill Giant from op\'s graveyard exiling three other cards of op\'s; me\'s and op2\'s graveyards untouched; Kotis gets two counters', { me: ['Shock', 'Opt'], op: [KO, 'Hill Giant', 'Shock', 'Opt', 'Lightning Bolt'], op2: ['Shock', 'Opt'] }, true, (H, L) => {
  H.put('op:' + KO); for (const s of ['op:Hill Giant', 'op:Shock', 'op:Opt', 'op:Lightning Bolt', 'me:Shock', 'me:Opt', 'op2:Shock', 'op2:Opt']) gy(H, s);
  check(L + ': op offered Hill Giant', !!opt(H, 'op:Hill Giant'));
  check(L + ': me and op2 offered nothing from op\'s Kotis', !H.G('me').castFromOptions().length && !H.G('op2').castFromOptions().length);
  const ob = castGy(H, 'op:Hill Giant');
  check(L + ': cast', !!ob && inZone(H, 'op:Hill Giant', 'battlefield'));
  check(L + ': op\'s graveyard emptied, three exiled', gyN(H, 'op') === 0 && exN(H, 'op') === 3, [H.z('op', 'graveyard'), H.z('op', 'exile')]);
  check(L + ': me and op2 keep their graveyards', gyN(H, 'me') === 2 && gyN(H, 'op2') === 2 && exN(H, 'me') === 0 && exN(H, 'op2') === 0);
  check(L + ': Kotis +2 counters (cast from a graveyard)', H.ctr('op:' + KO) === 2, H.ctr('op:' + KO));
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Kotis: two other cards are not enough; the creature itself never counts', { op: [KO, 'Hill Giant', 'Shock', 'Opt'] }, true, (H, L) => {
  H.put('op:' + KO); for (const s of ['op:Hill Giant', 'op:Shock', 'op:Opt']) gy(H, s);
  check(L + ': not offered', !opt(H, 'op:Hill Giant'));
  check(L + ': graveyard untouched', gyN(H, 'op') === 3);
});
row('Kotis: a noncreature spell is not offered; once each turn; not on another player\'s turn', { op: [KO, 'Hill Giant', 'Llanowar Elves', 'Shock', 'Opt', 'Lightning Bolt', 'Divination', 'Raise the Alarm', 'Gray Merchant of Asphodel'] }, true, (H, L) => {
  H.put('op:' + KO); for (const s of ['op:Hill Giant', 'op:Llanowar Elves', 'op:Shock', 'op:Opt', 'op:Lightning Bolt', 'op:Divination', 'op:Raise the Alarm', 'op:Gray Merchant of Asphodel']) gy(H, s);
  check(L + ': Shock not offered', !opt(H, 'op:Shock'));
  const g = H.G('op'); g.phase = 'opp';
  check(L + ': not on another player\'s turn', !g.castFromOptions().some(c => c.obj.def.name === 'Hill Giant'));
  g.phase = 'main1';
  check(L + ': first cast', !!castGy(H, 'op:Hill Giant'));
  check(L + ': second creature the same turn not offered', !opt(H, 'op:Llanowar Elves'));
  g.turnKey = 'y2';
  check(L + ': offered again next turn', !!opt(H, 'op:Llanowar Elves'));
});
row('Kotis, the person\'s seat: offered, the person picks the three cards to exile', { me: [KO, 'Hill Giant', 'Shock', 'Opt', 'Lightning Bolt', 'Divination'], op: ['Shock'], op2: ['Shock'] }, false, (H, L) => {
  H.put('me:' + KO); for (const s of ['me:Hill Giant', 'me:Shock', 'me:Opt', 'me:Lightning Bolt', 'me:Divination', 'op:Shock', 'op2:Shock']) gy(H, s);
  check(L + ': offered to the person', offered(H, 'me', 'Hill Giant'));
  H.ans.exile_graveyard = ['Shock', 'Opt', 'Divination'];
  const ob = castGy(H, 'me:Hill Giant');
  check(L + ': cast', !!ob && inZone(H, 'me:Hill Giant', 'battlefield'));
  check(L + ': the three chosen exiled, Lightning Bolt stays', H.z('me', 'graveyard').join() === 'Lightning Bolt' && ['Shock', 'Opt', 'Divination'].every(n => inZone(H, 'me:' + n, 'exile')), [H.z('me', 'graveyard'), H.z('me', 'exile')]);
  check(L + ': asked', H.asked.some(q => /^exile_graveyard: /.test(q)), H.asked);
  check(L + ': op and op2 untouched', gyN(H, 'op') === 1 && gyN(H, 'op2') === 1);
});

// ── Exploration Broodship: 8+ charge counters, a permanent spell, sacrificing a land ─────────────────────────────────────
row('Exploration Broodship WHO (3 seats): op at 8 charge casts Hill Giant from the graveyard sacrificing one of op\'s lands; me\'s and op2\'s lands stay', { me: ['Forest'], op: [EB, 'Hill Giant'], op2: ['Forest'] }, true, (H, L) => {
  H.put('op:' + EB); H.put('op:Forest'); H.put('op:Island'); H.put('me:Forest'); H.put('op2:Forest'); gy(H, 'op:Hill Giant');
  setCtr(H, 'op:' + EB, 7, 'charge');
  check(L + ': 7 charge: not offered', !opt(H, 'op:Hill Giant'));
  setCtr(H, 'op:' + EB, 8, 'charge');
  check(L + ': 8 charge: offered', !!opt(H, 'op:Hill Giant'));
  const lands = s => H.G(s).bf.filter(o => o.def.isLand).length, l0 = lands('op');
  const ob = castGy(H, 'op:Hill Giant');
  check(L + ': cast', !!ob && inZone(H, 'op:Hill Giant', 'battlefield'));
  check(L + ': op sacrificed one land', lands('op') === l0 - 1, [l0, lands('op')]);
  check(L + ': me and op2 keep their lands', lands('me') === 1 && lands('op2') === 1);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Exploration Broodship: no land, no cast; an instant is not a permanent spell', { op: [EB, 'Hill Giant', 'Shock'] }, true, (H, L) => {
  H.put('op:' + EB); setCtr(H, 'op:' + EB, 8, 'charge'); gy(H, 'op:Hill Giant'); gy(H, 'op:Shock');
  check(L + ': no land: not offered', !opt(H, 'op:Hill Giant'));
  H.put('op:Forest');
  check(L + ': a land: offered', !!opt(H, 'op:Hill Giant'));
  check(L + ': Shock not offered', !opt(H, 'op:Shock'));
});
row('Exploration Broodship, the person\'s seat: picks which land to sacrifice', { me: [EB, 'Hill Giant'], op: ['Forest'] }, false, (H, L) => {
  H.put('me:' + EB); setCtr(H, 'me:' + EB, 8, 'charge'); H.put('me:Forest'); H.put('me:Island'); H.put('op:Forest'); gy(H, 'me:Hill Giant');
  check(L + ': offered', offered(H, 'me', 'Hill Giant'));
  H.ans.sacrifice = ['Island'];
  check(L + ': cast', !!castGy(H, 'me:Hill Giant') && inZone(H, 'me:Hill Giant', 'battlefield'));
  check(L + ': Island sacrificed, Forest stays', inZone(H, 'me:Island', 'graveyard') && inZone(H, 'me:Forest', 'battlefield'), H.bf('me'));
  check(L + ': op keeps its Forest', inZone(H, 'op:Forest', 'battlefield'));
});

// ── Maestros Ascendancy: an instant or sorcery spell, sacrificing a creature, exiled instead of the graveyard ────────────
row('Maestros Ascendancy WHO (3 seats): op casts Divination from the graveyard sacrificing op\'s creature; it is exiled after; op draws, me and op2 do not', { me: ['Hill Giant'], op: [MA, 'Divination', 'Llanowar Elves'], op2: ['Hill Giant'] }, true, (H, L) => {
  H.put('op:' + MA); H.put('op:Llanowar Elves'); H.put('me:Hill Giant'); H.put('op2:Hill Giant'); gy(H, 'op:Divination');
  const h = s => H.G(s).you.hand.length, h0 = { me: h('me'), op: h('op'), op2: h('op2') };
  const ob = castGy(H, 'op:Divination');
  check(L + ': cast', !!ob);
  check(L + ': op drew two', h('op') === h0.op + 2, [h0.op, h('op')]);
  check(L + ': me and op2 drew nothing', h('me') === h0.me && h('op2') === h0.op2);
  check(L + ': Llanowar Elves sacrificed', inZone(H, 'op:Llanowar Elves', 'graveyard'));
  check(L + ': Divination exiled, not in the graveyard', inZone(H, 'op:Divination', 'exile') && !inZone(H, 'op:Divination', 'graveyard'), [H.z('op', 'graveyard'), H.z('op', 'exile')]);
  check(L + ': me\'s and op2\'s creatures stay', inZone(H, 'me:Hill Giant', 'battlefield') && inZone(H, 'op2:Hill Giant', 'battlefield'));
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Maestros Ascendancy: no creature, no cast; a creature spell is not offered; once each turn', { op: [MA, 'Divination', 'Raise the Alarm', 'Hill Giant', 'Llanowar Elves', 'Gray Merchant of Asphodel'] }, true, (H, L) => {
  H.put('op:' + MA); gy(H, 'op:Divination'); gy(H, 'op:Raise the Alarm'); gy(H, 'op:Hill Giant');
  check(L + ': no creature: not offered', !opt(H, 'op:Divination'));
  H.put('op:Llanowar Elves'); H.put('op:Gray Merchant of Asphodel');
  check(L + ': Hill Giant not offered', !opt(H, 'op:Hill Giant'));
  check(L + ': first cast', !!castGy(H, 'op:Divination'));
  check(L + ': second the same turn not offered', !opt(H, 'op:Raise the Alarm'));
});
row('Maestros Ascendancy, the person\'s seat: picks the creature; Lightning Bolt at op; exiled after', { me: [MA, 'Lightning Bolt', 'Llanowar Elves', 'Hill Giant'], op: ['Hill Giant'], op2: ['Hill Giant'] }, false, (H, L) => {
  H.put('me:' + MA); H.put('me:Llanowar Elves'); H.put('me:Hill Giant'); gy(H, 'me:Lightning Bolt');
  check(L + ': offered', offered(H, 'me', 'Lightning Bolt'));
  H.ans.sacrifice = ['Llanowar Elves']; H.aimPlayer = null;
  const life0 = H.G('op').you.life, life2 = H.G('op2').you.life;
  H.aim(H.G('me'), 'player:op');
  check(L + ': cast', !!castGy(H, 'me:Lightning Bolt'));
  check(L + ': Elves sacrificed, Hill Giant stays', inZone(H, 'me:Llanowar Elves', 'graveyard') && inZone(H, 'me:Hill Giant', 'battlefield'));
  check(L + ': op took 3, op2 none', H.G('op').you.life === life0 - 3 && H.G('op2').you.life === life2, H.life());
  check(L + ': Bolt exiled', inZone(H, 'me:Lightning Bolt', 'exile'));
});

// ── "Any number of target players each lose 2 life and sacrifice a creature of their choice" (Priest of Forgotten Gods):
// the sacrifice is by the players the lose_life chose on announcement (read/sacrifice_forced.js target_players_of) ──────
const PR = 'Priest of Forgotten Gods';
const nCre = (H, seat) => H.G(seat).bf.filter(o => o.def.isCreature).length;
row('Priest of Forgotten Gods WHO (3 seats): op targets only op2: op2 loses 2 and sacrifices; me untouched; op adds BB and draws', { me: ['Hill Giant'], op: [PR, 'Llanowar Elves', 'Savannah Lions'], op2: ['Hill Giant', 'Grizzly Bears'] }, true, (H, L) => {
  for (const s of ['op:' + PR, 'op:Llanowar Elves', 'op:Savannah Lions', 'me:Hill Giant', 'op2:Hill Giant']) H.put(s);
  const op = H.G('op'), op2 = H.G('op2');
  op.pilot.chooseTargetPlayers = (g, legal) => legal.filter(p => p.opp && p.opp.game === op2);
  op.pilot.chooseSacrifice = (g, c, n) => c.filter(o => o.def.name !== PR).slice(0, n);
  const life = { me: H.G('me').you.life, op: op.you.life, op2: op2.you.life }, hand = op.you.hand.length, meC = nCre(H, 'me');
  const r = H.activate('op:' + PR, 0);
  check(L + ': activated', r === true);
  check(L + ': op paid two other creatures', inZone(H, 'op:Llanowar Elves', 'graveyard') && inZone(H, 'op:Savannah Lions', 'graveyard'));
  check(L + ': op2 lost 2 and sacrificed Hill Giant', op2.you.life === life.op2 - 2 && inZone(H, 'op2:Hill Giant', 'graveyard'), [op2.you.life, H.bf('op2')]);
  check(L + ': me untouched', H.G('me').you.life === life.me && nCre(H, 'me') === meC);
  check(L + ': op lost no life and drew one', op.you.life === life.op && op.you.hand.length === hand + 1);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Priest of Forgotten Gods: targets me and op2: both lose 2 and each sacrifices; nobody chosen, nobody sacrifices', { me: ['Hill Giant'], op: [PR, 'Llanowar Elves', 'Savannah Lions', 'Grizzly Bears'], op2: ['Hill Giant'] }, true, (H, L) => {
  for (const s of ['op:' + PR, 'op:Llanowar Elves', 'op:Savannah Lions', 'me:Hill Giant', 'op2:Hill Giant']) H.put(s);
  const op = H.G('op'); op.pilot.chooseSacrifice = (g, c, n) => c.filter(o => o.def.name !== PR).slice(0, n);
  op.pilot.chooseTargetPlayers = (g, legal) => legal.filter(p => p.opp);
  const l0 = H.G('me').you.life, l2 = H.G('op2').you.life;
  check(L + ': activated', H.activate('op:' + PR, 0) === true);
  check(L + ': me and op2 lost 2 and sacrificed', H.G('me').you.life === l0 - 2 && H.G('op2').you.life === l2 - 2 && inZone(H, 'me:Hill Giant', 'graveyard') && inZone(H, 'op2:Hill Giant', 'graveyard'));
});
row('Priest of Forgotten Gods, the person\'s seat: picks only op; op sacrifices, op2 does not', { me: [PR, 'Llanowar Elves', 'Savannah Lions'], op: ['Hill Giant'], op2: ['Hill Giant'] }, false, (H, L) => {
  for (const s of ['me:' + PR, 'me:Llanowar Elves', 'me:Savannah Lions', 'op:Hill Giant', 'op2:Hill Giant']) H.put(s);
  H.ans.sacrifice = ['Llanowar Elves', 'Savannah Lions'];
  H.ans.targets = { seq: [['player:' + H.G('op').seat]] };
  const l1 = H.G('op').you.life, l2 = H.G('op2').you.life;
  check(L + ': activated', H.activate('me:' + PR, 0) === true);
  check(L + ': op lost 2 and sacrificed', H.G('op').you.life === l1 - 2 && inZone(H, 'op:Hill Giant', 'graveyard'), [H.life(), H.asked.filter(q => /target/.test(q))]);
  check(L + ': op2 untouched', H.G('op2').you.life === l2 && inZone(H, 'op2:Hill Giant', 'battlefield'));
});

console.log(`sim-part-t112: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
