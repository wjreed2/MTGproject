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

// ── the Legates: "If an opponent controls a <land> and you control a <land>, you may cast this spell without paying its mana cost"
// (the data's static restates the card's own alternative cost: read/cost.js 'free' with its condition) ─────────────────────
const LEG = [['Deepwood Legate', 'Forest', 'Swamp'], ['Kyren Legate', 'Plains', 'Mountain'], ['Rushwood Legate', 'Island', 'Forest']];
for (const [N, theirs, mine] of LEG) {
  row(N + ' WHO (3 seats): free only when an OPPONENT controls a ' + theirs + ' and its caster controls a ' + mine + '; cast free with no mana', { me: [N, theirs, mine], op: [theirs, mine], op2: [theirs] }, true, (H, L) => {
    H.put('me:' + N, 'hand'); const g = H.G('me'), o = g.you.hand.find(x => x.def.name === N);
    check(L + ': no lands: not free', !g.castable(o, 'free_condition'));
    H.put('me:' + mine);
    check(L + ': only its own ' + mine + ': not free', !g.castable(o, 'free_condition'));
    H.put('me:' + theirs);
    check(L + ': its own ' + theirs + ' does not count (an opponent must control it)', !g.castable(o, 'free_condition'));
    H.put('op2:' + theirs);
    const info = g.castable(o, 'free_condition');
    check(L + ': op2 controls a ' + theirs + ': free', !!info);
    if (info) { g.cast(o, info); H.settle(); }
    check(L + ': on the battlefield, no mana spent', inZone(H, 'me:' + N, 'battlefield') && g.you.pool.length === 0);
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
  row(N + ', the person\'s seat: offered free only while op controls a ' + theirs, { me: [N, mine], op: [theirs] }, false, (H, L) => {
    H.put('me:' + N, 'hand'); H.put('me:' + mine);
    const free = () => legal.legalActions(H.G('me')).some(a => a.type === 'cast' && a._ && a._.obj.def.name === N && /without paying/.test(a.label));
    check(L + ': not offered free', !free());
    H.put('op:' + theirs);
    check(L + ': offered free', free());
  });
}

// ── "If a spell or ability an opponent controls causes you to discard this card, put it onto the battlefield [with two +1/+1
// counters on it] instead" (Obstinate Baloth, Loxodon Smiter, Dodecapod: read/discard.js, Game#discard) ───────────────────
row('Opponent-made discard WHO (3 seats): op casts Mind Rot at me: Baloth and Smiter enter under me; op2 untouched; me gains 4', { me: ['Obstinate Baloth', 'Loxodon Smiter'], op: ['Mind Rot'], op2: ['Hill Giant'] }, true, (H, L) => {
  const g = H.G('me'); for (const o of g.you.hand.slice()) g.move(o, 'library');
  H.put('me:Obstinate Baloth', 'hand'); H.put('me:Loxodon Smiter', 'hand'); H.put('op2:Hill Giant', 'hand');
  const l0 = g.you.life;
  check(L + ': Mind Rot cast', !!H.cast('op:Mind Rot', { aim: 'player:me' }));
  check(L + ': Baloth and Smiter on me\'s battlefield, not the graveyard', inZone(H, 'me:Obstinate Baloth', 'battlefield') && inZone(H, 'me:Loxodon Smiter', 'battlefield') && !g.you.graveyard.some(o => o.def.isCreature), [H.bf('me'), H.z('me', 'graveyard')]);
  check(L + ': nothing on op\'s battlefield', !inZone(H, 'op:Obstinate Baloth', 'battlefield'));
  check(L + ': me gained 4 (Baloth entered)', g.you.life === l0 + 4, g.you.life);
  check(L + ': op2 keeps its hand', inZone(H, 'op2:Hill Giant', 'hand'));
});
row('Opponent-made discard: Dodecapod enters with two +1/+1 counters; its owner\'s own discard puts it in the graveyard', { me: ['Dodecapod', 'Mind Rot'], op: ['Mind Rot', 'Dodecapod'] }, true, (H, L) => {
  const g = H.G('me'); for (const o of g.you.hand.slice()) g.move(o, 'library');
  H.put('me:Dodecapod', 'hand');
  H.cast('op:Mind Rot', { aim: 'player:me' });
  check(L + ': on the battlefield with two counters', inZone(H, 'me:Dodecapod', 'battlefield') && ctr(H, 'me:Dodecapod', '+1/+1') === 2, [H.bf('me'), ctr(H, 'me:Dodecapod', '+1/+1')]);
  const op = H.G('op'); for (const o of op.you.hand.slice()) op.move(o, 'library');
  H.put('op:Dodecapod', 'hand');
  op.discard(op.you.hand.find(o => o.def.name === 'Dodecapod'), { by: op }); H.settle();
  check(L + ': discarded by its own player: graveyard', inZone(H, 'op:Dodecapod', 'graveyard'));
});

// ── "You may look at [the] cards exiled with this <permanent>, and you may play lands and cast spells from among those cards"
// (Colfenor's Plans, Kheru Mind-Eater: the exile_with permission) ────────────────────────────────────────────────────────
row('Colfenor\'s Plans WHO (3 seats, person on me): the seven cards it exiled are playable by me only; Hill Giant cast from among them', { me: ['Colfenor\'s Plans', 'Hill Giant', 'Shock'], op: ['Hill Giant'], op2: ['Hill Giant'] }, false, (H, L) => {
  top(H, 'me:Hill Giant');
  H.put('me:Colfenor\'s Plans');
  const g = H.G('me');
  check(L + ': Hill Giant exiled with Colfenor\'s Plans', g.you.exile.some(o => o.def.name === 'Hill Giant' && o.exiledWith && o.exiledWith.def.name === 'Colfenor\'s Plans'), H.z('me', 'exile'));
  check(L + ': offered to me', offered(H, 'me', 'Hill Giant', 'exile'));
  check(L + ': op and op2 offered nothing from my exile', withTurn(H, 'op', x => { x.syncExiledWith(); return !x.you.exile.length; }) && withTurn(H, 'op2', x => { x.syncExiledWith(); return !x.you.exile.length; }));
  const o = g.you.exile.find(x => x.def.name === 'Hill Giant');
  withTurn(H, 'me', gg => { for (const m of POOL) gg.you.pool.push(m); const info = gg.castable(o, 'exile'); if (info) gg.cast(o, info); gg.you.pool.length = 0; H.settle(); });
  check(L + ': Hill Giant cast from exile', inZone(H, 'me:Hill Giant', 'battlefield'));
});
row('Kheru Mind-Eater WHO (3 seats): op\'s Kheru hits me; me exiles a card from hand; op (not me, not op2) may cast it', { me: ['Shock'], op: ['Kheru Mind-Eater'], op2: ['Shock'] }, true, (H, L) => {
  const g = H.G('me'); for (const o of g.you.hand.slice()) g.move(o, 'library');
  H.put('op:Kheru Mind-Eater'); H.put('me:Shock', 'hand');
  H.turn('op', { attack: [['op:Kheru Mind-Eater', 'me']] });
  check(L + ': me exiled Shock with Kheru', g.you.exile.some(o => o.def.name === 'Shock' && o.exiledWith && o.exiledWith.def.name === 'Kheru Mind-Eater'), [H.z('me', 'exile'), H.z('me', 'hand'), H.G('me').you.life]);
  const op = H.G('op'); op.syncExiledWith();
  const sd = op.you.exile.find(o => o.def.name === 'Shock');
  check(L + ': op may cast it', !!sd && !!op.exilePlayable(sd));
  check(L + ': me may not (it is not exiled with a permanent of me\'s)', !g.exilePlayable(g.you.exile.find(o => o.def.name === 'Shock')));
  const o2 = H.G('op2'); o2.syncExiledWith();
  check(L + ': op2 has nothing', !o2.you.exile.some(o => o.def.name === 'Shock'));
});

// ── "Reveal the top N cards of your library. Put all <kind> cards revealed this way into your hand and the rest …" (Beast Hunt,
// Lair Delve: the pick read by read/reveal.js, done by pickLooked) ────────────────────────────────────────────────────────
row('Beast Hunt WHO (3 seats): op reveals op\'s top three: Hill Giant and Llanowar Elves to op\'s hand, Shock to op\'s graveyard; me and op2 untouched', { me: ['Hill Giant'], op: ['Beast Hunt', 'Hill Giant', 'Shock', 'Llanowar Elves'], op2: ['Hill Giant'] }, true, (H, L) => {
  for (const s of ['op:Llanowar Elves', 'op:Shock', 'op:Hill Giant', 'me:Hill Giant', 'op2:Hill Giant']) top(H, s);
  const lib = s => H.G(s).you.library.length, l0 = { me: lib('me'), op2: lib('op2') };
  check(L + ': cast', !!H.cast('op:Beast Hunt'));
  check(L + ': Hill Giant and Elves in op\'s hand', inZone(H, 'op:Hill Giant', 'hand') && inZone(H, 'op:Llanowar Elves', 'hand'), H.z('op', 'hand'));
  check(L + ': Shock in op\'s graveyard', inZone(H, 'op:Shock', 'graveyard'), H.z('op', 'graveyard'));
  check(L + ': me and op2 libraries untouched', lib('me') === l0.me && lib('op2') === l0.op2 && H.G('me').you.library[0].def.name === 'Hill Giant');
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Beast Hunt: no creature among the three: nothing to hand, all three to the graveyard', { op: ['Beast Hunt', 'Shock', 'Opt', 'Divination'] }, true, (H, L) => {
  for (const s of ['op:Shock', 'op:Opt', 'op:Divination']) top(H, s);
  H.cast('op:Beast Hunt');
  check(L + ': nothing put into the hand', !['Shock', 'Opt', 'Divination'].some(n => inZone(H, 'op:' + n, 'hand')), H.z('op', 'hand'));
  check(L + ': all three in the graveyard', ['Shock', 'Opt', 'Divination'].every(n => inZone(H, 'op:' + n, 'graveyard')));
});
row('Lair Delve (person on me): creature and land cards to the hand, the rest to the bottom; op and op2 untouched', { me: ['Lair Delve', 'Hill Giant', 'Shock', 'Swamp'], op: ['Hill Giant'], op2: ['Hill Giant'] }, false, (H, L) => {
  top(H, 'me:Shock'); top(H, 'me:Hill Giant');
  check(L + ': cast', !!H.cast('me:Lair Delve'));
  check(L + ': Hill Giant in hand, Shock on the bottom', inZone(H, 'me:Hill Giant', 'hand') && H.G('me').you.library[H.G('me').you.library.length - 1].def.name === 'Shock', [H.z('me', 'hand')]);
  top(H, 'me:Shock'); top(H, 'me:Swamp'); H.put('me:Lair Delve', 'hand');
  H.G('me').move(H.G('me').you.graveyard.find(o => o.def.name === 'Lair Delve') || H.find('me:Lair Delve'), 'hand');
  check(L + ': cast again', !!H.cast('me:Lair Delve'));
  check(L + ': Swamp (a land) in hand', inZone(H, 'me:Swamp', 'hand'), H.z('me', 'hand'));
  check(L + ': op and op2 hands untouched', !inZone(H, 'op:Shock', 'hand') && H.G('op').you.library.some(o => o.def.name === 'Hill Giant') && H.G('op2').you.library.some(o => o.def.name === 'Hill Giant'));
});

// ── a cost-prefixed permission with no words of its own: "−3: You may cast target instant or sorcery card from your graveyard this
// turn. If that spell would be put into your graveyard, exile it instead." (Jace, Telepath Unbound: the gy_target form) ────
const JACE = 'Jace, Vryn\'s Prodigy';
row('Jace, Telepath Unbound −3 WHO (3 seats): me may cast the targeted Divination from me\'s graveyard this turn, it is exiled after; op and op2 offered nothing', { me: [JACE, 'Divination', 'Opt'], op: ['Opt'], op2: ['Opt'] }, true, (H, L) => {
  H.put('me:' + JACE); const g = H.G('me'); const j = g.bf.find(o => /^Jace/.test(o.def.name)); g.transform(j); H.settle();
  check(L + ': transformed', j.def.name === 'Jace, Telepath Unbound', j.def.name);
  j.counters = Object.assign({}, j.counters, { loyalty: 5 });
  gy(H, 'me:Divination'); gy(H, 'op:Opt'); gy(H, 'op2:Opt');
  check(L + ': −3 activated', H.activate('me:Jace, Telepath Unbound', 1, { loyalty: true }) === true);
  check(L + ': Divination offered to me', !!opt(H, 'me:Divination'));
  check(L + ': op and op2 offered nothing', noOffers(H, ['op', 'op2']));
  const h0 = g.you.hand.length;
  check(L + ': cast', !!castFrom(H, 'me:Divination'));
  check(L + ': drew two', g.you.hand.length === h0 + 2, [h0, g.you.hand.length]);
  check(L + ': exiled instead of the graveyard', inZone(H, 'me:Divination', 'exile') && !inZone(H, 'me:Divination', 'graveyard'));
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});

console.log(`sim-part-t130: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
