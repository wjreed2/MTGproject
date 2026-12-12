#!/usr/bin/env node
'use strict';
// Part table test: trigger:state_trigger (P31g; reader engine2/sim/read/trigger_state_trigger.js). The data files under
// "state_trigger" the 603.8 state triggers ("When you control no Islands, sacrifice this creature": they trigger as soon as
// the state holds, not again while the ability waits or is on the stack) and three event heads read here: "At end of combat
// [, if this creature attacked or blocked this combat]" (end_combat), "whenever day becomes night or night becomes day"
// (daynight; a record split per direction hears its own change only) and Eerie's "whenever you fully unlock a Room".
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const RD = require('../engine2/sim/read/trigger_state_trigger');

const fx = require('./fixtures/parts/trigger_state_trigger-cards.json').cards;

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
let seen = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && q.rec.a.trigger.event === 'state_trigger' && !q.rec.keyword) seen.push(q.src); return c; };

function pod(n0, n1) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } for (const x of t.games) x.flush(); };
const n = S => seen.filter(x => x === S).length;
const sk = (G, name) => [...(G.skips.get(name) || [])];
const stRec = S => S.def.triggers.find(r => r.a.trigger.event === 'state_trigger');

console.log('== reader');
for (const [name, form] of [['Seasinger', 'state'], ['Drop of Honey', 'state'], ['Phyrexian Devourer', 'state'], ['Clockwork Beast', 'eoc'], ['Kjeldoran Frostbeast', 'eoc'], ['Firmament Sage', 'daynight'], ['Gremlin Tamer', 'room']]) {
  const d = sim.loadDeck(deckOf([name])).unique.find(x => x.name === name); const rd = RD.read(d.triggers.find(r => r.a.trigger.event === 'state_trigger'), d);
  check(`${name}: read as ${form}`, rd.form === form && !rd.unread, rd);
}

console.log('== 603.8 "when you control no <type>": triggers when the last one goes, once, and the source is sacrificed');
for (const [name, land] of [['Seasinger', 'Island'], ['Dandân', 'Island'], ['Manta Ray', 'Island'], ['Giant Shark', 'Island'], ['Gorilla Pack', 'Forest'], ['Bog Serpent', 'Swamp'], ['Serendib Djinn', 'Forest']]) {
  const P = pod([name], ['Island', 'Forest', 'Swamp']); const L = P.put(P.g, land); const S = P.put(P.g, name); P.put(P.o, 'Island'); P.put(P.o, 'Forest'); P.put(P.o, 'Swamp');
  settle(P.t); seen = [];
  check(`${name}: you control ${land === 'Forest' && name === 'Serendib Djinn' ? 'a land' : 'an ' + land} -> none`, n(S) === 0 && S.zone === 'battlefield', { got: n(S), z: S.zone });
  P.g.move(L, 'graveyard'); settle(P.t);
  check(`${name}: your last ${land} leaves (opponent still has one) -> 1, sacrificed`, n(S) === 1 && S.zone === 'graveyard', { got: n(S), z: S.zone, skips: sk(P.g, name) });
  check(`${name}: no gap recorded`, sk(P.g, name).length === 0, sk(P.g, name));
}
for (const [name, kind, other] of [['Tethered Griffin', 'enchantment', 'Drop of Honey'], ['Covetous Dragon', 'artifact', 'Ornithopter'], ['Emperor Crocodile', 'other creature', 'Hill Giant'], ['Synod Centurion', 'other artifact', 'Ornithopter']]) {
  const P = pod([name, other], ['Ornithopter']); const O = P.put(P.g, other); const S = P.put(P.g, name); P.put(P.o, 'Ornithopter'); if (other === 'Drop of Honey') P.put(P.o, 'Hill Giant');
  settle(P.t); seen = [];
  check(`${name}: you control ${kind === 'other creature' ? 'another creature' : 'an ' + kind} -> none`, n(S) === 0 && S.zone === 'battlefield', n(S));
  P.g.move(O, 'graveyard'); settle(P.t);
  check(`${name}: you control no ${kind}s -> 1, sacrificed`, n(S) === 1 && S.zone === 'graveyard', { got: n(S), z: S.zone, skips: sk(P.g, name) });
}
console.log('== 603.8 "there are no <type> on the battlefield": every player\'s');
for (const [name, kind] of [['Drop of Honey', 'Hill Giant'], ['Task Mage Assembly', 'Hill Giant'], ['Mana Vortex', 'Forest']]) {
  const P = pod([name, 'Forest'], ['Forest']); const S = P.put(P.g, name); const A = P.put(P.g, kind); const B = P.put(P.o, kind);
  settle(P.t); seen = [];
  P.g.move(A, 'graveyard'); settle(P.t);
  check(`${name}: an opponent's ${kind} is still there -> none`, n(S) === 0 && S.zone === 'battlefield', n(S));
  P.o.move(B, 'graveyard'); settle(P.t);
  check(`${name}: none left anywhere -> 1, sacrificed`, n(S) === 1 && S.zone === 'graveyard', { got: n(S), z: S.zone, skips: sk(P.g, name) });
}
console.log('== 603.8 power / counters');
{ const P = pod(['Phyrexian Devourer'], ['Hill Giant']); const S = P.put(P.g, 'Phyrexian Devourer'); settle(P.t); seen = [];
  S.counters = { '+1/+1': 3 }; P.g.dirty(); settle(P.t); check('Phyrexian Devourer: power 4 -> none', n(S) === 0 && S.zone === 'battlefield', n(S));
  S.counters = { '+1/+1': 6 }; P.g.dirty(); settle(P.t); check('Phyrexian Devourer: power 7 -> 1, sacrificed', n(S) === 1 && S.zone === 'graveyard', { got: n(S), z: S.zone }); }
for (const [name, k, at] of [['Nine Lives', 'incarnation', 9], ['Force Bubble', 'depletion', 4]]) {
  const P = pod([name], ['Hill Giant']); const S = P.put(P.g, name); settle(P.t); seen = [];
  S.counters = { [k]: at - 1 }; P.g.dirty(); settle(P.t); check(`${name}: ${at - 1} ${k} counters -> none`, n(S) === 0 && S.zone === 'battlefield', n(S));
  S.counters = { [k]: at }; P.g.dirty(); settle(P.t); check(`${name}: ${at} ${k} counters -> 1, left the battlefield`, n(S) === 1 && S.zone !== 'battlefield', { got: n(S), z: S.zone, skips: sk(P.g, name) });
}
{ const P = pod(['Afiya Grove'], ['Hill Giant']); const S = P.put(P.g, 'Afiya Grove'); settle(P.t); seen = [];
  S.counters = { '+1/+1': 1 }; P.g.dirty(); settle(P.t); check('Afiya Grove: one +1/+1 counter -> none', n(S) === 0 && S.zone === 'battlefield', n(S));
  S.counters = { '+1/+1': 0 }; P.g.dirty(); settle(P.t); check('Afiya Grove: no counters -> 1, sacrificed', n(S) === 1 && S.zone === 'graveyard', { got: n(S), z: S.zone }); }
// T73: "When you control seven or more Thrulls, sacrifice Endrek Sahr" (the data files it under token_created: read/trigger_token_created.js
// form state): 4 Thrulls -> none; 8 -> sacrificed once; the opponent's Thrulls are not yours
{ const P = pod(['Endrek Sahr, Master Breeder', 'Hill Giant'], ['Endrek Sahr, Master Breeder', 'Hill Giant']); const S = P.put(P.g, 'Endrek Sahr, Master Breeder'); settle(P.t);
  const rdT = require('../engine2/sim/read/trigger_token_created').read(S.def.triggers.find(r => r.a.trigger.event === 'token_created'), S.def);
  check('Endrek Sahr: "when you control seven or more Thrulls" read as a 603.8 state trigger', rdT.form === 'state' && !rdT.unread, rdT);
  const thr = G => G.bf.filter(o => o.isToken && (o.def.subLc || []).includes('thrull')).length;
  const castGiant = G => { const h = P.take(G, 'Hill Giant'); G.move(h, 'hand'); G.you.pool.push(...'RRRRCCCC'.split('')); const info = G.castable(h, 'hand'); G.cast(h, info); G.you.pool.length = 0; settle(P.t); };
  const E2 = P.put(P.o, 'Endrek Sahr, Master Breeder'); settle(P.t); castGiant(P.o); castGiant(P.o);
  check('Endrek Sahr: the opponent\'s own Endrek made 8 Thrulls and was sacrificed; mine stays (their Thrulls are not mine)', thr(P.o) === 8 && E2.zone === 'graveyard' && S.zone === 'battlefield', { theirs: thr(P.o), e2: E2.zone, mine: S.zone });
  castGiant(P.g); check('Endrek Sahr: a 4-mana creature spell -> 4 Thrulls, not sacrificed', thr(P.g) === 4 && S.zone === 'battlefield', { thr: thr(P.g), z: S.zone });
  castGiant(P.g); check('Endrek Sahr: 8 Thrulls -> sacrificed', thr(P.g) === 8 && S.zone === 'graveyard', { thr: thr(P.g), z: S.zone, skips: sk(P.g, 'Endrek Sahr, Master Breeder') });
  check('Endrek Sahr: no gap recorded', sk(P.g, 'Endrek Sahr, Master Breeder').length === 0, sk(P.g, 'Endrek Sahr, Master Breeder')); }
// T73: "When you unlock this door, …" filed as state_trigger (Mirror Room) is moved to the door's etb reading (709.5h): cast as that
// door it triggers as the Room enters; cast as the other door it does not, and unlocking this door later triggers it
{ const MR = 'Mirror Room // Fractured Realm';
  const run = (mode, unlockAfter) => { const P = pod([MR, 'Hill Giant'], ['Hill Giant']); const H = P.put(P.g, 'Hill Giant'); P.put(P.o, 'Hill Giant'); settle(P.t);
    const R0 = P.take(P.g, MR); P.g.move(R0, 'hand'); for (let i = 0; i < 10; i++) P.g.you.pool.push('WUBRG'); const info = P.g.castable(R0, mode); if (!info) return { err: 'not castable ' + mode };
    P.g.cast(R0, info); P.g.you.pool.length = 0; settle(P.t);
    const toks = () => P.g.bf.filter(o => o.isToken && o.def.name === 'Hill Giant');
    const before = toks().length; let after = before;
    if (unlockAfter) { for (let i = 0; i < 12; i++) P.g.you.pool.push('WUBRG'); const op = P.g.unlockOptions()[0]; if (op) { P.g.unlock(op); settle(P.t); } after = toks().length; }
    const tk = toks()[0];
    return { before, after, refl: !!(tk && require('../engine2/sim/filter').hasSub(P.g, tk, 'reflection')), oppTokens: P.o.bf.filter(o => o.isToken).length, skips: sk(P.g, MR) }; };
  const a = run('hand', false); check('Mirror Room: cast as Mirror Room -> a token copy of my Hill Giant, a Reflection too', a.before === 1 && a.refl && a.oppTokens === 0 && !a.skips.length, a);
  const b = run('back', true); check('Mirror Room: cast as Fractured Realm -> no token; then unlock Mirror Room -> one', b.before === 0 && b.after === 1 && b.refl && !b.skips.length, b); }
// 603.8: does not trigger again while the ability is waiting or on the stack
{ const P = pod(['Seasinger'], ['Hill Giant']); const L = P.put(P.g, 'Island'); const S = P.put(P.g, 'Seasinger'); settle(P.t); seen = []; P.g.move(L, 'graveyard');
  P.g.stateTriggers(); P.g.stateTriggers(); check('Seasinger: two checks before it is put on the stack -> one waiting trigger', P.g.queue.filter(q => q.src === S).length === 1, P.g.queue.length); }

console.log('== at end of combat');
for (const name of ['Clockwork Beast', 'Clockwork Avian', 'Kjeldoran Home Guard']) {
  const P = pod([name], ['Hill Giant']); const S = P.put(P.g, name); settle(P.t); seen = [];
  P.g.emit('end_combat', { controller: 'you', fought: [] }); settle(P.t);
  check(`${name}: end of combat, it did not attack or block -> none (intervening if)`, n(S) === 0, n(S));
  P.g.emit('end_combat', { controller: 'you', fought: [S] }); settle(P.t);
  check(`${name}: end of combat after it attacked -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
  seen = []; P.o.emit('end_combat', { controller: 'you', fought: [S] }); settle(P.t);
  check(`${name}: an opponent's combat it blocked in -> 1`, n(S) === 1, n(S));
}
{ const P = pod(['Clockwork Beast'], ['Hill Giant']); const S = P.put(P.g, 'Clockwork Beast'); settle(P.t); S.counters = { '+1/+0': 3 }; seen = [];
  P.g.emit('end_combat', { controller: 'you', fought: [S] }); settle(P.t);
  check('Clockwork Beast: a +1/+0 counter removed', (S.counters || {})['+1/+0'] === 2, S.counters); }
for (const name of ["Joven's Ferrets", 'Greater Werewolf', 'Kjeldoran Frostbeast']) {
  const P = pod([name], ['Hill Giant']); const S = P.put(P.g, name); settle(P.t); seen = [];
  P.g.emit('end_combat', { controller: 'you', fought: [] }); settle(P.t);
  check(`${name}: every end of combat (no "if") -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
  seen = []; P.o.emit('end_combat', { controller: 'you', fought: [] }); settle(P.t);
  check(`${name}: an opponent's end of combat -> 1`, n(S) === 1, n(S));
}

console.log('== day becomes night / night becomes day');
for (const name of ['Vadrik, Astral Archmage', 'Firmament Sage', 'Sunrise Cavalier']) {
  const P = pod([name], ['Hill Giant']); const S = P.put(P.g, name); P.put(P.g, 'Hill Giant'); settle(P.t); P.t.dayNight = null; seen = [];
  P.t.setDayNight('day'); settle(P.t); check(`${name}: it becomes day for the first time -> none`, n(S) === 0, n(S));
  P.t.setDayNight('night'); settle(P.t); check(`${name}: day becomes night -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
  P.t.setDayNight('day'); settle(P.t); check(`${name}: night becomes day -> 2`, n(S) === 2, n(S));
}
{ const P = pod(['Brimstone Vandal'], ['Hill Giant']); const S = P.put(P.g, 'Brimstone Vandal'); settle(P.t); P.t.dayNight = 'day'; seen = []; const l0 = P.o.you.life;
  P.t.setDayNight('night'); settle(P.t);
  check('Brimstone Vandal (one record per direction): day becomes night -> 1 trigger, opponent loses 1', n(S) === 1 && P.o.you.life === l0 - 1, { got: n(S), life: P.o.you.life });
  P.t.setDayNight('day'); settle(P.t); check('Brimstone Vandal: night becomes day -> 2 in all', n(S) === 2 && P.o.you.life === l0 - 2, { got: n(S), life: P.o.you.life }); }
{ const P = pod(['Sunstreak Phoenix'], ['Hill Giant']); const S = P.take(P.g, 'Sunstreak Phoenix'); P.g.move(S, 'graveyard'); settle(P.t); P.t.dayNight = 'day'; seen = [];
  P.t.setDayNight('night'); settle(P.t); check('Sunstreak Phoenix: in the graveyard, day becomes night -> 1', n(S) === 1, { got: n(S), skips: sk(P.g, 'Sunstreak Phoenix') }); }

console.log('== Eerie: whenever you fully unlock a Room');
for (const name of ['Gremlin Tamer', 'Balemurk Leech', 'Skullsnap Nuisance']) {
  const P = pod([name], ['Hill Giant']); const S = P.put(P.g, name); settle(P.t); seen = [];
  P.g.emit('room_unlocked', { obj: S, controller: 'you' }); settle(P.t);
  const R = stRec(S); const m = seen.filter(x => x === S).length;
  check(`${name}: you fully unlock a Room -> 1`, m === 1, { got: m, skips: sk(P.g, name), r: !!R });
  seen = []; P.o.emit('room_unlocked', { obj: P.put(P.o, 'Hill Giant'), controller: 'you' }); settle(P.t);
  check(`${name}: an opponent unlocks one -> none`, n(S) === 0, n(S));
}
{ const P = pod(['Balemurk Leech'], ['Hill Giant']); const P3 = P; const S = P.put(P.g, 'Balemurk Leech'); settle(P.t); const l0 = P.o.you.life, m0 = P.g.you.life;
  P.g.emit('room_unlocked', { obj: S, controller: 'you' }); settle(P.t);
  check('Balemurk Leech: each opponent loses 1, you do not (WHO)', P.o.you.life === l0 - 1 && P.g.you.life === m0, { o: P.o.you.life, me: P.g.you.life }); }

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
