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

console.log(`sim-part-t115: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
