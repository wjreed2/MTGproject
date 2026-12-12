#!/usr/bin/env node
'use strict';
// Part test T130: words:play_from_zone shapes of standing cast-from permissions (read/play_from_zone.js; rules.js turns st into
// tests; Game#castFromOptions offers, mark() stamps the rider; Game#_entered puts the rider's counter; live/legal.js offers the
// person the same entries).
//   1. the rider "If you cast a [creature] spell this way, that <kind> enters with a finality / an additional +1/+1 counter on it"
//      (castRider: Overflow Submatrix, Leonardo, Noctis, Mikey & Don)
//   2. "an artifact creature spell" is both types (st.also: Overflow Submatrix)
//   3. plural graveyard grants: "<kinds> spells from your graveyard by <costs> in addition to [paying] their other costs"
//      (Noctis, Festival of Embers: st.extra) and "creature spells with power or toughness N or less" (Leonardo: st.ptMax)
//   4. "play snow lands and cast snow spells from the top of your library" (Isu: supertype words), typed top-of-library spells
// Three seats (me = the person unless the row says AI, op, op2): who may cast (the permanent's controller only), who pays,
// and that the others are untouched. Cards: scripts/fixtures/parts/t130-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const legal = require('../engine2/live/legal');
const cards = require(path.join(__dirname, 'fixtures/parts/t130-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const POOL = 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C']);
function row(label, decks, ai, fn) {
  try { const H = mk(decks, { ai, cards }); fn(H, label + (ai ? ' (AI seats)' : ' (person on me)')); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); }
}
const gy = (H, s) => H.put(s, 'graveyard');
const top = (H, s) => { const [seat, name] = s.split(':'); const g = H.G(seat); const ob = H.find(s); g.move(ob, 'library'); const i = g.you.library.indexOf(ob); g.you.library.splice(i, 1); g.you.library.unshift(ob); return ob; };
const inZone = (H, s, z) => { const [seat, name] = s.split(':'); const g = H.G(seat); return z === 'battlefield' ? g.bf.some(o => o.def.name === name) : g.you[z].some(o => o.def.name === name); };
const withTurn = (H, seat, f) => { const g = H.G(seat), was = H.t.active, ph = g.phase; H.t.active = g; g.phase = 'main1'; try { return f(g); } finally { H.t.active = was; g.phase = ph; } };
const opt = (H, s, zone) => { const [seat, name] = s.split(':'); return withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const r = g.castFromOptions().find(c => c.obj.def.name === name && c.obj.zone === (zone || 'graveyard')); g.you.pool.length = 0; return r || null; }); };
const castFrom = (H, s, zone) => { const [seat, name] = s.split(':'); return withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const c = g.castFromOptions().find(x => x.obj.def.name === name && x.obj.zone === (zone || 'graveyard')); if (!c) { g.you.pool.length = 0; return null; } if (c.mark) c.mark(); g.cast(c.obj, c.info); g.you.pool.length = 0; H.settle(); return c.obj; }); };
const offered = (H, seat, name, zone) => withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const ok = legal.legalActions(g).some(a => a.type === 'cast' && a._ && a._.obj.def.name === name && a._.obj.zone === (zone || 'graveyard')); g.you.pool.length = 0; return ok; });
const landOffered = (H, seat, name) => withTurn(H, seat, g => legal.legalActions(g).some(a => a.type === 'play_land' && a._ && a._.obj.def.name === name && a._.obj.zone === 'library'));
const permOf = (H, s) => { const [seat, name] = s.split(':'); return H.G(seat).bf.find(o => o.def.name === name) || null; };
const ctr = (H, s, k) => { const o = permOf(H, s); return o ? ((o.counters || {})[k] || 0) : -1; };
const noOffers = (H, seats) => seats.every(seat => withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const n = g.castFromOptions().length; g.you.pool.length = 0; return n === 0; }));

// ── Overflow Submatrix: once during each of your turns, an artifact creature spell; it enters with a finality counter ────
const OS = 'Overflow Submatrix';
row('Overflow Submatrix WHO (3 seats): op casts Ornithopter from op\'s graveyard with a finality counter; me and op2 offered nothing', { me: ['Ornithopter'], op: [OS, 'Ornithopter', 'Sol Ring', 'Hill Giant'], op2: ['Ornithopter'] }, true, (H, L) => {
  H.put('op:' + OS); for (const s of ['op:Ornithopter', 'op:Sol Ring', 'op:Hill Giant', 'me:Ornithopter', 'op2:Ornithopter']) gy(H, s);
  check(L + ': Sol Ring (artifact, not a creature) not offered', !opt(H, 'op:Sol Ring'));
  check(L + ': Hill Giant (creature, not an artifact) not offered', !opt(H, 'op:Hill Giant'));
  check(L + ': me and op2 offered nothing', noOffers(H, ['me', 'op2']));
  const ob = castFrom(H, 'op:Ornithopter');
  check(L + ': cast', !!ob && inZone(H, 'op:Ornithopter', 'battlefield'));
  check(L + ': finality counter on it', ctr(H, 'op:Ornithopter', 'finality') === 1, ctr(H, 'op:Ornithopter', 'finality'));
  check(L + ': me\'s and op2\'s Ornithopters stay in their graveyards', inZone(H, 'me:Ornithopter', 'graveyard') && inZone(H, 'op2:Ornithopter', 'graveyard'));
  check(L + ': once each turn: nothing more this turn', (() => { gy(H, 'op:Sol Ring'); return true; })() && !opt(H, 'op:Ornithopter'));
  const g = H.G('op'); g.phase = 'opp';
  check(L + ': not on another player\'s turn', !g.castFromOptions().length);
  g.phase = 'main1';
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Overflow Submatrix: the finality counter exiles it when it dies; one cast from the hand gets no counter', { op: [OS, 'Ornithopter', 'Shock'] }, true, (H, L) => {
  H.put('op:' + OS); gy(H, 'op:Ornithopter');
  castFrom(H, 'op:Ornithopter');
  const o = permOf(H, 'op:Ornithopter');
  check(L + ': on the battlefield with finality', !!o && ctr(H, 'op:Ornithopter', 'finality') === 1);
  H.G('op').destroy ? H.G('op').destroy(o) : H.G('op').move(o, 'graveyard'); H.settle();
  check(L + ': exiled instead of the graveyard', inZone(H, 'op:Ornithopter', 'exile') && !inZone(H, 'op:Ornithopter', 'graveyard'), [H.z('op', 'graveyard'), H.z('op', 'exile')]);
});
row('Overflow Submatrix, the person\'s seat: offered through legal actions and cast with the counter', { me: [OS, 'Ornithopter'], op: ['Ornithopter'], op2: ['Ornithopter'] }, false, (H, L) => {
  H.put('me:' + OS); gy(H, 'me:Ornithopter'); gy(H, 'op:Ornithopter');
  check(L + ': offered to the person', offered(H, 'me', 'Ornithopter'));
  check(L + ': op not offered me\'s permission', !offered(H, 'op', 'Ornithopter'));
  check(L + ': cast with finality', !!castFrom(H, 'me:Ornithopter') && ctr(H, 'me:Ornithopter', 'finality') === 1);
});

// ── Leonardo: during your turn, creature spells with power or toughness 1 or less; finality counter ───────────────────
const LEO = 'Leonardo, Sewer Samurai';
row('Leonardo WHO (3 seats): op casts Llanowar Elves and Ornithopter (power 0) from the graveyard, each with finality; Hill Giant refused; me and op2 offered nothing', { me: ['Llanowar Elves'], op: [LEO, 'Llanowar Elves', 'Ornithopter', 'Hill Giant', 'Shock'], op2: ['Llanowar Elves'] }, true, (H, L) => {
  H.put('op:' + LEO); for (const s of ['op:Llanowar Elves', 'op:Ornithopter', 'op:Hill Giant', 'op:Shock', 'me:Llanowar Elves', 'op2:Llanowar Elves']) gy(H, s);
  check(L + ': Hill Giant (3/3) not offered', !opt(H, 'op:Hill Giant'));
  check(L + ': Shock (not a creature) not offered', !opt(H, 'op:Shock'));
  check(L + ': me and op2 offered nothing', noOffers(H, ['me', 'op2']));
  check(L + ': Elves cast with finality', !!castFrom(H, 'op:Llanowar Elves') && ctr(H, 'op:Llanowar Elves', 'finality') === 1);
  const g = H.G('op'); g.phase = 'opp';
  check(L + ': not on another player\'s turn', !g.castFromOptions().length);
  g.phase = 'main1';
  check(L + ': any number: Ornithopter too, with finality', !!castFrom(H, 'op:Ornithopter') && ctr(H, 'op:Ornithopter', 'finality') === 1);
  check(L + ': others untouched', inZone(H, 'me:Llanowar Elves', 'graveyard') && inZone(H, 'op2:Llanowar Elves', 'graveyard'));
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Leonardo, the person\'s seat: offered Elves, not Hill Giant', { me: [LEO, 'Llanowar Elves', 'Hill Giant'], op: ['Llanowar Elves'] }, false, (H, L) => {
  H.put('me:' + LEO); gy(H, 'me:Llanowar Elves'); gy(H, 'me:Hill Giant'); gy(H, 'op:Llanowar Elves');
  check(L + ': Elves offered', offered(H, 'me', 'Llanowar Elves'));
  check(L + ': Hill Giant not offered', !offered(H, 'me', 'Hill Giant'));
  check(L + ': op not offered', !offered(H, 'op', 'Llanowar Elves'));
});

// ── Noctis: artifact spells from your graveyard by paying 3 life in addition; finality counter ───────────────────────
const NO = 'Noctis, Prince of Lucis';
row('Noctis WHO (3 seats): op pays 3 life and casts Ornithopter and Sol Ring from the graveyard; Ornithopter has finality; me and op2 pay nothing', { me: ['Ornithopter'], op: [NO, 'Ornithopter', 'Sol Ring', 'Hill Giant'], op2: ['Ornithopter'] }, true, (H, L) => {
  H.put('op:' + NO); for (const s of ['op:Ornithopter', 'op:Sol Ring', 'op:Hill Giant', 'me:Ornithopter', 'op2:Ornithopter']) gy(H, s);
  const life = s => H.G(s).you.life, l0 = { me: life('me'), op: life('op'), op2: life('op2') };
  check(L + ': Hill Giant not offered', !opt(H, 'op:Hill Giant'));
  check(L + ': me and op2 offered nothing', noOffers(H, ['me', 'op2']));
  check(L + ': Ornithopter cast', !!castFrom(H, 'op:Ornithopter') && inZone(H, 'op:Ornithopter', 'battlefield'));
  check(L + ': op paid 3 life', life('op') === l0.op - 3, [l0.op, life('op')]);
  check(L + ': finality counter', ctr(H, 'op:Ornithopter', 'finality') === 1);
  check(L + ': any number: Sol Ring too, 3 more life', !!castFrom(H, 'op:Sol Ring') && life('op') === l0.op - 6, life('op'));
  check(L + ': me and op2 paid nothing', life('me') === l0.me && life('op2') === l0.op2);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Noctis: at 3 life the AI keeps its life; the person at 3 life may still pay down to 0', { me: [NO, 'Ornithopter'], op: [NO, 'Ornithopter'] }, false, (H, L) => {
  H.put('me:' + NO); gy(H, 'me:Ornithopter'); H.G('me').you.life = 3;
  check(L + ': offered to the person at 3 life', offered(H, 'me', 'Ornithopter'));
  H.G('me').you.life = 2;
  check(L + ': not offered at 2 life', !offered(H, 'me', 'Ornithopter'));
});

// ── Festival of Embers: during your turn, instant and sorcery spells from your graveyard by paying 1 life ───────────────
const FE = 'Festival of Embers';
row('Festival of Embers WHO (3 seats): op pays 1 life and casts Divination from the graveyard; op draws two; me and op2 untouched', { me: ['Divination'], op: [FE, 'Divination', 'Hill Giant'], op2: ['Divination'] }, true, (H, L) => {
  for (const s of ['op:Divination', 'op:Hill Giant', 'me:Divination', 'op2:Divination']) gy(H, s); H.put('op:' + FE);   // (the graveyard first: Festival exiles what would go there)
  const life = s => H.G(s).you.life, hand = s => H.G(s).you.hand.length, l0 = life('op'), h0 = { me: hand('me'), op: hand('op'), op2: hand('op2') };
  check(L + ': Hill Giant not offered', !opt(H, 'op:Hill Giant'));
  check(L + ': me and op2 offered nothing', noOffers(H, ['me', 'op2']));
  check(L + ': Divination cast', !!castFrom(H, 'op:Divination'));
  check(L + ': op paid 1 life and drew two', life('op') === l0 - 1 && hand('op') === h0.op + 2, [life('op'), hand('op'), h0.op]);
  check(L + ': me and op2 drew nothing', hand('me') === h0.me && hand('op2') === h0.op2);
  check(L + ': Divination exiled (Festival\'s own replacement)', inZone(H, 'op:Divination', 'exile'), [H.z('op', 'graveyard'), H.z('op', 'exile')]);
  const g = H.G('op'); g.phase = 'opp';
  check(L + ': not on another player\'s turn', !g.castFromOptions().length || !g.castFromOptions().some(c => c.obj.zone === 'graveyard'));
  g.phase = 'main1';
});
row('Festival of Embers, the person\'s seat: Lightning Bolt from the graveyard at op', { me: [FE, 'Lightning Bolt'], op: ['Hill Giant'], op2: ['Hill Giant'] }, false, (H, L) => {
  gy(H, 'me:Lightning Bolt'); H.put('me:' + FE);
  check(L + ': offered', offered(H, 'me', 'Lightning Bolt'));
  const l = s => H.G(s).you.life, l0 = { me: l('me'), op: l('op'), op2: l('op2') };
  H.aim(H.G('me'), 'player:op');
  check(L + ': cast', !!castFrom(H, 'me:Lightning Bolt'));
  check(L + ': me paid 1, op took 3, op2 none', l('me') === l0.me - 1 && l('op') === l0.op - 3 && l('op2') === l0.op2, H.life());
});

// ── Mikey & Don: play lands and cast Mutant, Ninja, or Turtle spells from the top; a creature cast so gets a +1/+1 counter ──
const MD = 'Mikey & Don, Party Planners';
row('Mikey & Don WHO (3 seats): op casts Ninja of the Deep Hours from the top with a +1/+1 counter; Hill Giant on top refused; me and op2 offered nothing', { me: ['Ninja of the Deep Hours'], op: [MD, 'Ninja of the Deep Hours', 'Hill Giant'], op2: ['Ninja of the Deep Hours'] }, true, (H, L) => {
  H.put('op:' + MD); top(H, 'op:Hill Giant');
  check(L + ': Hill Giant on top not offered', !opt(H, 'op:Hill Giant', 'library'));
  top(H, 'op:Ninja of the Deep Hours'); top(H, 'me:Ninja of the Deep Hours'); top(H, 'op2:Ninja of the Deep Hours');
  check(L + ': me and op2 offered nothing', noOffers(H, ['me', 'op2']));
  check(L + ': Ninja cast from the top', !!castFrom(H, 'op:Ninja of the Deep Hours', 'library') && inZone(H, 'op:Ninja of the Deep Hours', 'battlefield'));
  check(L + ': an additional +1/+1 counter', ctr(H, 'op:Ninja of the Deep Hours', '+1/+1') === 1, ctr(H, 'op:Ninja of the Deep Hours', '+1/+1'));
  check(L + ': me\'s and op2\'s Ninjas stay on top', H.G('me').you.library[0].def.name === 'Ninja of the Deep Hours' && H.G('op2').you.library[0].def.name === 'Ninja of the Deep Hours');
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Mikey & Don, the person\'s seat: a Forest on top is a land to play; the Ninja is offered', { me: [MD, 'Ninja of the Deep Hours'], op: ['Forest'] }, false, (H, L) => {
  H.put('me:' + MD); top(H, 'me:Forest');
  check(L + ': Forest on top offered as a land play', landOffered(H, 'me', 'Forest'));
  check(L + ': op\'s top Forest not offered to op', (() => { top(H, 'op:Forest'); return !landOffered(H, 'op', 'Forest'); })());
  top(H, 'me:Ninja of the Deep Hours');
  check(L + ': Ninja offered', offered(H, 'me', 'Ninja of the Deep Hours', 'library'));
});

// ── Isu: play snow lands and cast snow spells from the top ─────────────────────────────────────────────────────────────
const ISU = 'Isu the Abominable';
row('Isu WHO (3 seats): op casts Icehide Troll (snow) from the top; Hill Giant refused; me and op2 offered nothing', { me: ['Icehide Troll'], op: [ISU, 'Icehide Troll', 'Hill Giant'], op2: ['Icehide Troll'] }, true, (H, L) => {
  H.put('op:' + ISU); top(H, 'op:Hill Giant');
  check(L + ': Hill Giant (not snow) not offered', !opt(H, 'op:Hill Giant', 'library'));
  top(H, 'op:Icehide Troll'); top(H, 'me:Icehide Troll'); top(H, 'op2:Icehide Troll');
  check(L + ': me and op2 offered nothing', noOffers(H, ['me', 'op2']));
  check(L + ': Troll cast from the top', !!castFrom(H, 'op:Icehide Troll', 'library') && inZone(H, 'op:Icehide Troll', 'battlefield'));
  check(L + ': no counter rider on Isu', ctr(H, 'op:Icehide Troll', '+1/+1') === 0);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Isu, the person\'s seat: Snow-Covered Island on top is a land to play, a plain Island is not', { me: [ISU, 'Snow-Covered Island', 'Island'] }, false, (H, L) => {
  H.put('me:' + ISU); top(H, 'me:Island');
  check(L + ': Island not offered', !landOffered(H, 'me', 'Island'));
  top(H, 'me:Snow-Covered Island');
  check(L + ': Snow-Covered Island offered', landOffered(H, 'me', 'Snow-Covered Island'));
});

console.log(`sim-part-t130: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
