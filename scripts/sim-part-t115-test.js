#!/usr/bin/env node
'use strict';
// Part test T115: top-5000 leftovers and the Edgar rider.
//  - "Once during each of your turns, you may cast an artifact spell from your graveyard. If you cast a spell this way, that
//    artifact enters tapped." (read/play_from_zone.js staticOf st.entersTapped; Game#castFromOptions stamps the cast object,
//    Game#_entered taps it; read/replacement.js and read/restriction.js file the rider as the permission's).
// Three seats (me = the person unless the row says AI, op, op2): who may cast, whose permanent enters tapped, the others untouched.
// Cards: scripts/fixtures/parts/t115-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const legal = require('../engine2/live/legal');
const cards = require(path.join(__dirname, 'fixtures/parts/t115-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const POOL = 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C']);
function row(label, decks, ai, fn) {
  try { const H = mk(decks, { ai, cards }); fn(H, label + (ai ? ' (AI seats)' : ' (person on me)')); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); }
}
const withTurn = (H, seat, f) => { const g = H.G(seat), was = H.t.active, ph = g.phase; H.t.active = g; g.phase = 'main1'; try { return f(g); } finally { H.t.active = was; g.phase = ph; } };
const opt = (H, s) => { const [seat, name] = s.split(':'); return withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const r = g.castFromOptions().find(c => c.obj.def.name === name && c.obj.zone === 'graveyard'); g.you.pool.length = 0; return r || null; }); };
const castGy = (H, s) => { const [seat, name] = s.split(':'); return withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const c = g.castFromOptions().find(x => x.obj.def.name === name && x.obj.zone === 'graveyard'); if (!c) { g.you.pool.length = 0; return null; } if (c.mark) c.mark(); g.cast(c.obj, c.info); g.you.pool.length = 0; H.settle(); return c.obj; }); };
const offered = (H, seat, name) => withTurn(H, seat, g => { for (const m of POOL) g.you.pool.push(m); const ok = legal.legalActions(g).some(a => a.type === 'cast' && a._ && a._.obj.def.name === name && a._.obj.zone === 'graveyard'); g.you.pool.length = 0; return ok; });
const onBf = (H, s) => { const [seat, name] = s.split(':'); return H.G(seat).bf.find(o => o.def.name === name) || null; };

// ── Edgar, Master Machinist ──────────────────────────────────────────────────────────────────────────────────────────────
const ED = 'Edgar, Master Machinist';
for (const seat of ['me', 'op', 'op2']) for (const ai of [true, false]) {
  if (!ai && seat !== 'me') continue;
  const others = ['me', 'op', 'op2'].filter(s => s !== seat);
  const d = { me: ['Mind Stone', 'Hill Giant'], op: ['Mind Stone', 'Hill Giant'], op2: ['Mind Stone', 'Hill Giant'] };
  d[seat] = [ED, 'Mind Stone', 'Ornithopter', 'Hill Giant'];
  row(`Edgar WHO (${seat}'s Edgar): ${seat} casts Mind Stone from ${seat}'s graveyard, it enters tapped; the other seats get no permission`, d, ai, (H, L) => {
    H.put(seat + ':' + ED); H.put(seat + ':Mind Stone', 'graveyard'); H.put(seat + ':Hill Giant', 'graveyard');
    for (const s of others) { H.put(s + ':Mind Stone', 'graveyard'); H.put(s + ':Hill Giant', 'graveyard'); }
    check(L + ': Mind Stone offered', !!opt(H, seat + ':Mind Stone'));
    check(L + ': Hill Giant (not an artifact) not offered', !opt(H, seat + ':Hill Giant'));
    for (const s of others) check(L + `: ${s} offered nothing`, !opt(H, s + ':Mind Stone') && !opt(H, s + ':Hill Giant'));
    if (!ai) check(L + ': offered to the person', offered(H, seat, 'Mind Stone'));
    const ob = castGy(H, seat + ':Mind Stone');
    const ms = onBf(H, seat + ':Mind Stone');
    check(L + ': cast and on the battlefield', !!ob && !!ms);
    check(L + ': it entered tapped', !!ms && ms.tapped === true, ms && ms.tapped);
    check(L + ': Edgar itself untapped', onBf(H, seat + ':' + ED).tapped === false);
    for (const s of others) check(L + `: ${s}'s graveyard untouched`, H.z(s, 'graveyard').length === 2, H.z(s, 'graveyard'));
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}
row('Edgar: once each turn; the next turn an artifact creature enters tapped too; cast from hand enters untapped', { op: [ED, 'Mind Stone', 'Ornithopter', 'Hill Giant'], me: ['Shock'], op2: ['Shock'] }, true, (H, L) => {
  H.put('op:' + ED); H.put('op:Mind Stone', 'graveyard'); H.put('op:Ornithopter', 'graveyard');
  check(L + ': first cast', !!castGy(H, 'op:Mind Stone'));
  check(L + ': Ornithopter not offered the same turn', !opt(H, 'op:Ornithopter'));
  H.G('op').turnKey = 'y2';
  const ob = castGy(H, 'op:Ornithopter');
  check(L + ': Ornithopter cast the next turn, enters tapped', !!ob && onBf(H, 'op:Ornithopter') && onBf(H, 'op:Ornithopter').tapped === true);
  const g = H.G('op'); const ms = onBf(H, 'op:Mind Stone'); g.move(ms, 'hand'); H.settle();
  H.cast('op:Mind Stone', { keepTurn: false });
  check(L + ': Mind Stone cast from hand enters untapped', onBf(H, 'op:Mind Stone') && onBf(H, 'op:Mind Stone').tapped === false);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Edgar: not on another player\'s turn', { op: [ED, 'Mind Stone'] }, true, (H, L) => {
  H.put('op:' + ED); H.put('op:Mind Stone', 'graveyard');
  const g = H.G('op'); g.phase = 'opp';
  check(L + ': not offered', !g.castFromOptions().some(c => c.obj.def.name === 'Mind Stone'));
});

// ── Trouble in Pairs: one subject, three verbs ("whenever an opponent attacks you with two or more creatures, draws their
// second card each turn, or casts their second spell each turn"; read/compound_head.js gives each event reader its clause) ──
const TIP = 'Trouble in Pairs', LIB = ['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Opt'];
const hands = H => ['me', 'op', 'op2'].map(s => H.G(s).you.hand.length).join(',');
for (const [owner, ai] of [['op2', true], ['me', false]]) {
  const o1 = owner === 'me' ? 'op' : 'op', o2 = owner === 'me' ? 'op2' : 'me';
  const d = { me: ['Opt', 'Shock'].concat(LIB), op: ['Opt', 'Shock'].concat(LIB), op2: ['Opt', 'Shock'].concat(LIB) }; d[owner] = [TIP].concat(d[owner]);
  row(`Trouble in Pairs WHO (${owner}'s): each opponent's second draw and second spell draw ${owner} a card; ${owner}'s own do not`, d, ai, (H, L) => {
    H.put(owner + ':' + TIP); H.t.active = H.G(o1);
    const n = s => H.G(s).you.hand.length;
    let b = n(owner); H.G(o1).draw(1); H.settle();
    check(L + `: ${o1}'s second card: ${owner} draws`, n(owner) === b + 1, hands(H));
    b = n(owner); H.G(o1).draw(1); H.settle();
    check(L + `: ${o1}'s third card: nothing`, n(owner) === b, hands(H));
    b = n(owner); H.G(o2).draw(1); H.settle();
    check(L + `: ${o2}'s second card (another opponent, not its turn): ${owner} draws`, n(owner) === b + 1, hands(H));
    b = n(owner); const bo = n(o1); H.G(owner).draw(1); H.settle();
    check(L + `: ${owner}'s own second card: only that card`, n(owner) === b + 1 && n(o1) === bo, hands(H));
    b = n(owner); H.cast(o1 + ':Opt');
    check(L + `: ${o1}'s first spell: nothing`, n(owner) === b, hands(H));
    b = n(owner); H.cast(o1 + ':Shock', { aim: 'player:' + owner });
    check(L + `: ${o1}'s second spell: ${owner} draws`, n(owner) === b + 1, hands(H));
    check(L + ': Shock hit ' + owner, H.G(owner).you.life === 38, H.life());
    b = n(owner); const bo2 = n(o2); H.cast(owner + ':Opt'); H.cast(owner + ':Shock', { aim: 'player:' + o1 });
    check(L + `: ${owner}'s own second spell: no Trouble draw (Opt's own draw only)`, n(owner) === b + 1 && n(o2) === bo2, hands(H));
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}
for (const [lab, atk, draws] of [['two creatures at op2', [['op:Grizzly Bears', 'op2'], ['op:Hill Giant', 'op2']], 1], ['two creatures at me (not op2)', [['op:Grizzly Bears', 'me'], ['op:Hill Giant', 'me']], 0], ['one creature at op2', [['op:Grizzly Bears', 'op2']], 0], ['one at op2 and one at me', [['op:Grizzly Bears', 'op2'], ['op:Hill Giant', 'me']], 0]]) {
  row(`Trouble in Pairs (op2's): op attacks with ${lab}: op2 draws ${draws}`, { me: LIB, op: ['Grizzly Bears', 'Hill Giant'].concat(LIB), op2: [TIP].concat(LIB) }, true, (H, L) => {
    H.put('op2:' + TIP); H.put('op:Grizzly Bears'); H.put('op:Hill Giant');
    const b = H.G('op2').you.hand.length, bm = H.G('me').you.hand.length;
    H.turn('op', { attack: atk });
    check(L + ': op2 drew ' + draws, H.G('op2').you.hand.length === b + draws, hands(H));
    check(L + ': me drew nothing', H.G('me').you.hand.length === bm, hands(H));
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}

// ── Carpet of Flowers: "At the beginning of each of your main phases, if you haven't added mana with this ability this turn, you
// may add X mana of any one color, where X is the number of Islands target opponent controls." (read/branch.js
// 'ability_mana_none' with effects.js add_mana's per-ability stamp; effects.js handCountKey n.tpCount: the target opponent's
// Islands only, chosen as the trigger goes on the stack) ──
const CF = 'Carpet of Flowers';
const cfDecks = () => ({ me: [CF, 'Forest', 'Swamp'], op: ['Island', 'Mountain', 'Plains'], op2: ['Island x3', 'Swamp'] });
const cfSet = H => { H.put('me:' + CF); H.put('op:Island'); for (let i = 0; i < 3; i++) H.put('op2:Island'); };
const pools = (H, seen, seat) => { const g = H.G(seat || 'me'); return { main1: () => seen.push(g.you.pool.slice()), main2: () => seen.push(g.you.pool.slice()) }; };
row('Carpet of Flowers WHO: the AI targets op2 (three Islands, not op\'s one): three mana of one colour in main 1, none again in main 2', cfDecks(), true, (H, L) => {
  cfSet(H); const seen = [];
  H.turn('me', pools(H, seen));
  check(L + ': main 1: three mana of one colour', seen[0] && seen[0].length === 3 && seen[0].every(u => u === seen[0][0] && /^[WUBRG]$/.test(u)), seen);
  check(L + ': main 2: nothing (mana already added with this ability this turn)', seen[1] && seen[1].length === 0, seen);
  check(L + ': op and op2 pools untouched', !H.G('op').you.pool.length && !H.G('op2').you.pool.length);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
for (const [tgt, n] of [['op', 1], ['op2', 3]]) row(`Carpet of Flowers, the person targets ${tgt}: ${n} mana (that opponent's Islands only)`, cfDecks(), false, (H, L) => {
  cfSet(H); const seen = [], g = H.G('me'), p = g.opps.find(o => o.game === H.G(tgt)); g.targetOpp = () => p;   // (live/human.js asks the person: chooseOpponent)
  H.ans.may = true; H.turn('me', pools(H, seen));
  check(L + ': asked may', H.asked.some(q => /^may: Carpet of Flowers/.test(q)), H.asked);
  check(L + `: main 1: ${n} mana`, seen[0] && seen[0].length === n, seen);
  check(L + ': main 2: nothing', seen[1] && seen[1].length === 0, seen);
});
row('Carpet of Flowers: the person declines in main 1, so it triggers again in main 2', cfDecks(), false, (H, L) => {
  cfSet(H); const seen = [], g = H.G('me'), p = g.opps.find(o => o.game === H.G('op2')); g.targetOpp = () => p;
  H.ans.may = { seq: [false, true] };
  H.turn('me', pools(H, seen));
  const mays = H.asked.filter(q => /^may: Carpet of Flowers/.test(q)).length;
  check(L + ': asked twice', mays === 2, H.asked);
  check(L + ': main 1 empty, main 2 three mana', seen[0] && seen[0].length === 0 && seen[1] && seen[1].length === 3, seen);
});
row('Carpet of Flowers: not on another player\'s turn', cfDecks(), true, (H, L) => {
  cfSet(H); const seen = [];
  H.turn('op', pools(H, seen, 'op'));
  check(L + ': me\'s pool empty during op\'s main phases', H.G('me').you.pool.length === 0);
  check(L + ': op got nothing from me\'s Carpet', seen.every(x => x.length === 0), seen);
});

// ── Ripples of Potential: "Proliferate, then choose any number of permanents you control that had a counter put on them this
// way. Those permanents phase out." (effects.js proliferate ctx.proliferated; read/phase_out.js 'proliferated') ──
const RP = 'Ripples of Potential', RPS = ['me:Grizzly Bears', 'me:Hill Giant', 'me:Memnite', 'op:Grizzly Bears', 'op:Hill Giant', 'op2:Hill Giant'];
const rpSet = H => { const O = {}; for (const s of RPS) O[s] = H.put(s); for (const s of ['me:Grizzly Bears', 'me:Hill Giant', 'op:Grizzly Bears', 'op2:Hill Giant']) { O[s].counters = Object.assign({}, O[s].counters, { '+1/+1': 1 }); } H.G('me').dirty(); return O; };
const rpDecks = () => ({ me: [RP, 'Grizzly Bears', 'Hill Giant', 'Memnite'], op: ['Grizzly Bears', 'Hill Giant'], op2: ['Hill Giant'] });
const ctr = o => (o.counters || {})['+1/+1'] || 0;
row('Ripples of Potential WHO, the person: proliferates all four (me\'s two, op\'s and op2\'s), is offered only its own two, phases out the one it picks', rpDecks(), false, (H, L) => {
  const O = rpSet(H);
  H.ans.proliferate = ['Grizzly Bears', 'Hill Giant']; H.ans.targets = ['Grizzly Bears'];
  H.cast('me:' + RP);
  check(L + ': every permanent with a counter got one more', ['me:Grizzly Bears', 'me:Hill Giant', 'op:Grizzly Bears', 'op2:Hill Giant'].every(s => ctr(O[s]) === 2), RPS.map(s => s + ctr(O[s])));
  const q = H.asked.find(x => /^targets: Ripples of Potential/.test(x)) || '';
  check(L + ': offered exactly me\'s Grizzly Bears and Hill Giant (not Memnite, not the opponents\')', /\[Grizzly Bears, Hill Giant\]$/.test(q), H.asked);
  check(L + ': me\'s Grizzly Bears phased out, Hill Giant stays', O['me:Grizzly Bears'].zone === 'phased' && O['me:Hill Giant'].zone === 'battlefield');
  check(L + ': op\'s and op2\'s permanents stay', ['op:Grizzly Bears', 'op:Hill Giant', 'op2:Hill Giant'].every(s => O[s].zone === 'battlefield'));
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Ripples of Potential, the person picks none: nothing phases out', rpDecks(), false, (H, L) => {
  const O = rpSet(H);
  H.ans.proliferate = ['Grizzly Bears', 'Hill Giant']; H.ans.targets = [];
  H.cast('me:' + RP);
  check(L + ': all stay', RPS.every(s => O[s].zone === 'battlefield'), RPS.map(s => O[s].zone));
});
row('Ripples of Potential, the AI on op: only op\'s permanents that got a counter may phase out', { me: ['Grizzly Bears', 'Hill Giant'], op: [RP, 'Grizzly Bears', 'Hill Giant', 'Memnite'], op2: ['Hill Giant'] }, true, (H, L) => {
  const O = {}; for (const s of ['op:Grizzly Bears', 'op:Hill Giant', 'op:Memnite', 'me:Grizzly Bears', 'op2:Hill Giant']) O[s] = H.put(s);
  for (const s of ['op:Grizzly Bears', 'op:Hill Giant', 'me:Grizzly Bears', 'op2:Hill Giant']) O[s].counters = Object.assign({}, O[s].counters, { '+1/+1': 1 });
  H.cast('op:' + RP);
  check(L + ': Memnite (no counter) stays', O['op:Memnite'].zone === 'battlefield');
  check(L + ': me\'s and op2\'s stay', O['me:Grizzly Bears'].zone === 'battlefield' && O['op2:Hill Giant'].zone === 'battlefield');
  const out = ['op:Grizzly Bears', 'op:Hill Giant'].filter(s => O[s].zone === 'phased');
  check(L + ': what phased out got a counter this way', out.every(s => ctr(O[s]) === 2), out.map(s => s + ctr(O[s])));
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});

// ── Inkshield: "Prevent all combat damage that would be dealt to you this turn. For each 1 damage prevented this way, create a
// 2/1 white and black Inkling creature token with flying." (read/prevent_damage.js then 'create_token'; prevent.js rider runs
// the card's own token effect, that many, as the damage is prevented) ──
const IK = 'Inkshield';
const inkWhenAttacked = (H, seat, attacker) => { let used = false; H.resp[seat] = (g, v) => { const a = H.G(attacker); if (used || H.t.active !== a || !(a.combat && a.combat.attackers && a.combat.attackers.length)) return null; used = true; const ob = H.find(seat + ':' + IK, ['hand']) || (g.move(H.find(seat + ':' + IK), 'hand'), H.find(seat + ':' + IK, ['hand'])); for (const m of 'WWWWBBBB') g.you.pool.push(m); const info = g.castable(ob, 'hand'); return info ? { obj: ob, info } : null; }; return () => used; };
const inklings = (H, s) => H.G(s).bf.filter(o => /^Inkling/.test(o.def.name));
for (const [owner, ai] of [['op2', true], ['me', false]]) {
  const other = owner === 'me' ? 'op2' : 'me';
  const d = { me: ['Hill Giant'], op: ['Grizzly Bears', 'Hill Giant'], op2: ['Hill Giant'] }; d[owner] = [IK].concat(d[owner]);
  row(`Inkshield WHO (${owner} casts it as op attacks): the 2 combat damage to ${owner} is prevented and ${owner} gets two 2/1 flying Inklings; the 3 to ${other} is dealt`, d, ai, (H, L) => {
    H.put('op:Grizzly Bears'); H.put('op:Hill Giant');
    const did = inkWhenAttacked(H, owner, 'op');
    H.turn('op', { attack: [['op:Grizzly Bears', owner], ['op:Hill Giant', other]] });
    check(L + ': cast during combat', did());
    check(L + `: ${owner} at 40, ${other} at 37`, H.G(owner).you.life === 40 && H.G(other).you.life === 37, H.life());
    const tk = inklings(H, owner), g = H.G(owner);
    check(L + ': two Inklings', tk.length === 2, tk.map(o => o.def.name));
    check(L + ': each a 2/1 flier, white and black', tk.every(o => g.chars(o).power === 2 && g.chars(o).toughness === 1 && g.hasKw(o, 'flying') && ['W', 'B'].every(c => (o.def.colors || []).includes(c))), tk.map(o => [g.chars(o), o.def.colors]));
    check(L + `: no Inklings for ${other} or op`, !inklings(H, other).length && !inklings(H, 'op').length);
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}
row('Inkshield: noncombat damage is not prevented and makes no tokens', { op: ['Shock'], op2: [IK] }, true, (H, L) => {
  H.cast('op2:' + IK, { keepTurn: true });
  check(L + ': no tokens on resolution', !inklings(H, 'op2').length);
  H.cast('op:Shock', { aim: 'player:op2', keepTurn: true });
  check(L + ': op2 took 2', H.G('op2').you.life === 38, H.life());
  check(L + ': still no tokens', !inklings(H, 'op2').length);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});

// ── Sylvan Library: "At the beginning of your draw step, you may draw two additional cards. If you do, choose two cards in your
// hand drawn this turn. For each of those cards, pay 4 life or put the card on top of your library." (read/modal.js
// 'pay_or_top'; Game#draw marks drawnTid; pilot / human.js chooseDrawnBack + choosePayLifeKeep) ──
const SL = 'Sylvan Library', SLIB = ['Opt', 'Shock', 'Hill Giant', 'Lightning Bolt', 'Memnite'];
const slSet = (H, seat) => { H.put(seat + ':' + SL); const g = H.G(seat); g.you.library.sort((a, b) => (SLIB.indexOf(a.def.name) + 1 || 99) - (SLIB.indexOf(b.def.name) + 1 || 99)); return g; };
const names = l => l.map(o => o.def.name);
row('Sylvan Library WHO, the person: draws three, picks Opt and Shock, pays 4 for Opt, puts Shock on top; op and op2 untouched', { me: [SL].concat(SLIB), op: SLIB, op2: SLIB }, false, (H, L) => {
  const g = slSet(H, 'me'); H.put('me:Memnite', 'hand');   // a card in hand not drawn this turn
  Object.assign(H.ans, { may_draw: true, drawn_back: ['Opt', 'Shock'], pay_life_keep: { seq: [true, false] } });
  const lo = H.G('op').you.library.length, lo2 = H.G('op2').you.library.length;
  H.turn('me', {});
  const q = H.asked.find(x => /^drawn_back: /.test(x)) || '';
  check(L + ': offered the three drawn this turn, not Memnite', /\[Opt, Shock, Hill Giant\]$/.test(q), H.asked);
  check(L + ': hand Opt, Hill Giant, Memnite', names(g.you.hand).sort().join() === 'Hill Giant,Memnite,Opt', names(g.you.hand));
  check(L + ': Shock on top', g.you.library[0] && g.you.library[0].def.name === 'Shock', names(g.you.library.slice(0, 2)));
  check(L + ': me paid 4 (36), op and op2 at 40', H.G('me').you.life === 36 && H.G('op').you.life === 40 && H.G('op2').you.life === 40, H.life());
  check(L + ': op and op2 libraries untouched', H.G('op').you.library.length === lo && H.G('op2').you.library.length === lo2);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Sylvan Library, the person declines the extra cards: one draw, nothing chosen, no life paid', { me: [SL].concat(SLIB) }, false, (H, L) => {
  const g = slSet(H, 'me'); H.ans.may_draw = false;
  H.turn('me', {});
  check(L + ': hand is the one draw', names(g.you.hand).join() === 'Opt', names(g.you.hand));
  check(L + ': nothing asked about the cards', !H.asked.some(x => /^(drawn_back|pay_life_keep): /.test(x)), H.asked);
  check(L + ': life 40', g.you.life === 40);
});
row('Sylvan Library, the person at 3 life cannot pay 4: both chosen cards go on top, no life question', { me: [SL].concat(SLIB) }, false, (H, L) => {
  const g = slSet(H, 'me'); g.you.life = 3; Object.assign(H.ans, { may_draw: true, drawn_back: ['Shock', 'Hill Giant'] });
  H.turn('me', {});
  check(L + ': not asked to pay', !H.asked.some(x => /^pay_life_keep: /.test(x)), H.asked);
  check(L + ': Opt kept, the other two on top', names(g.you.hand).join() === 'Opt' && names(g.you.library.slice(0, 2)).sort().join() === 'Hill Giant,Shock', [names(g.you.hand), names(g.you.library.slice(0, 2))]);
  check(L + ': life 3', g.you.life === 3);
});
row('Sylvan Library, the AI on op at 10 life: draws three and puts two back on top without paying', { op: [SL].concat(SLIB), me: SLIB, op2: SLIB }, true, (H, L) => {
  const g = slSet(H, 'op'); g.you.life = 10;
  H.turn('op', {});
  check(L + ': three drawn, two back on top (library one shorter than me\'s)', g.you.library.length === H.G('me').you.library.length - 1, [names(g.you.hand), g.you.library.length, H.G('me').you.library.length]);
  check(L + ': no life paid (10)', g.you.life === 10, H.life());
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});

console.log(`sim-part-t115: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
