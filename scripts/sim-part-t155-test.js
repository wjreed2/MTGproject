#!/usr/bin/env node
'use strict';
// Part test T155: card rules several cards share, read in read/restriction.js and held by the game:
//  - "This creature can't attack [or block] unless you pay {N} [for each +1/+1 counter on it]" (Qal Sisma Behemoth, Myr Prototype,
//    Phyrexian Marauder): rd.selfTax, paid per creature in Table#payAttackTax / Table#payBlockSelfTax (unpaid: it stays home /
//    does not block).
//  - "Spend only black mana on X" (Consume Spirit): rd.xColour, Game#_castable pays X with {B} pips. Drain Life's life-gain cap
//    ("but not more life than ...") is now a recorded gap (read/gain_life.js), so that card stays unverified.
//  - "You can't choose an untapped permanent / creature as this spell's target as you cast it" (Dream Leash, Enthralling Hold):
//    rd.tapped_target, Game#enchantOk at cast time only.
//  - "Target player can't cast instant or sorcery spells, and that player can't activate abilities that aren't mana abilities"
//    (Abeyance): Table actBans (effects.js act_ban), Table#cantActivateWhy / zoneActBanWhy.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), checking the next seat (d) and the one
// after (e). Cards: scripts/fixtures/parts/t155-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t155-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n));
function row(label, fn, opts) {
  for (const a of (opts && opts.seats) || S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const at = (H, seat, phase) => { const g = H.G(seat); H.t.active = g; for (const x of H.t.games) { x.phase = phase; x.combat = null; } H.t.epoch = (H.t.epoch || 0) + 1; };
const fill = g => { for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C', 'C', 'C'])) g.you.pool.push(m); };
const pool = (g, ms) => { g.you.pool.length = 0; for (const m of ms) g.you.pool.push(m); };
const attack = (H, a, d, o) => { const g = H.G(a); g.attackPlan = new Map([[o, g.opps.find(p => p.game === H.G(d))]]); g.walkerPlan = new Map(); return H.t.payAttackTax(g, [o]); };

row('Qal Sisma Behemoth: attacks only if {2} is paid; blocks only if {2} is paid', (H, a, d, e, L) => {
  const q = H.put(a + ':Qal Sisma Behemoth'), g = H.G(a); at(H, a, 'combat');
  pool(g, ['R']);
  check(L + ': {1} only: it stays home', attack(H, a, d, q).length === 0);
  check(L + ': its attack plan is dropped', !g.attackPlan.get(q));
  pool(g, ['R', 'G', 'B']);
  check(L + ': {2} paid: it attacks d', attack(H, a, d, q).includes(q));
  check(L + ': two mana spent', g.you.pool.length === 1, g.you.pool);
  // blocking: q (a) blocks an attacker of e
  const w = H.put(e + ':Craw Wurm'); pool(g, ['R']);
  check(L + ': {1} only: it does not block', H.t.payBlockSelfTax(g, H.G(e), [[w, [q]]]).length === 0);
  pool(g, ['R', 'R']);
  const kept = H.t.payBlockSelfTax(g, H.G(e), [[w, [q]]]);
  check(L + ': {2} paid: it blocks', kept.length === 1 && kept[0][1].includes(q));
  check(L + ': the pool paid it', g.you.pool.length === 0, g.you.pool);
  // another creature with no such rule is untouched
  const hg = H.put(a + ':Hill Giant'); pool(g, []);
  check(L + ': Hill Giant attacks with no mana', attack(H, a, d, hg).includes(hg));
  noGap(H, L);
});
row('Myr Prototype: {1} per +1/+1 counter to attack or block', (H, a, d, e, L) => {
  const m = H.put(a + ':Myr Prototype'), g = H.G(a); at(H, a, 'combat');
  m.counters = { '+1/+1': 2 }; pool(g, ['C']);
  check(L + ': 2 counters, {1}: stays home', attack(H, a, d, m).length === 0);
  pool(g, ['C', 'C']);
  check(L + ': 2 counters, {2}: attacks', attack(H, a, d, m).includes(m) && g.you.pool.length === 0);
  m.counters = {}; pool(g, []);
  check(L + ': no counters: attacks for free', attack(H, a, d, m).includes(m));
  const w = H.put(d + ':Craw Wurm'); m.counters = { '+1/+1': 1 }; pool(g, []);
  check(L + ': 1 counter, no mana: does not block', H.t.payBlockSelfTax(g, H.G(d), [[w, [m]]]).length === 0);
  noGap(H, L);
});
row('Phyrexian Marauder: attack tax per counter; it never blocks (its own entry), the tax is not a block rule', (H, a, d, e, L) => {
  const m = H.put(a + ':Phyrexian Marauder'), g = H.G(a); at(H, a, 'combat');
  m.counters = { '+1/+1': 3 }; pool(g, ['C', 'C']);
  check(L + ': 3 counters, {2}: stays home', attack(H, a, d, m).length === 0);
  pool(g, ['C', 'C', 'C']);
  check(L + ': 3 counters, {3}: attacks', attack(H, a, d, m).includes(m));
  const w = H.put(d + ':Craw Wurm');
  check(L + ': can\'t block (printed)', !H.t.canBlock(g, m, H.G(d), w));
  noGap(H, L);
});
row('Consume Spirit: X is paid with black mana only', (H, a, d, e, L) => {
  const g = H.G(a), ob = H.put(a + ':Consume Spirit', 'hand'); at(H, a, 'main1');
  pool(g, ['B', 'B', 'B', 'R', 'R', 'R', 'R']);
  const info = g.castable(ob, 'hand');
  check(L + ': 3 B + 4 R: X is 2 (not 5)', info && info.x === 2, info && info.x);
  pool(g, ['B', 'R', 'R', 'R']);
  check(L + ': 1 B: not castable (X would be 0)', !g.castable(ob, 'hand'));
  g.you.pool.length = 0;
  const life = H.G(d).you.life;
  H.cast(a + ':Consume Spirit', { aim: 'player:' + d, pool: ['B', 'B', 'B', 'B', 'G', 'G', 'G'] });
  check(L + ': cast with 4 B + 3 G: d loses 3 life', H.G(d).you.life === life - 3, H.G(d).you.life);
  noGap(H, L);
});
// (T162 built the cap: Drain Life's played rows are in sim-part-t162-test.js; Soul Burn's other limit "the amount of {B} spent on
// X" stays a recorded gap)
row('Drain Life: its life gain cap is read (rd.cap victim)', (H, a, d, e, L) => {
  const def = H.def('Drain Life'), RS = require('../engine2/sim/read/restriction'), RG = require('../engine2/sim/read/gain_life');
  check(L + ': "Spend only black mana on X" read', RS.xColourOf(def) === 'B');
  const gl = def.abilities.flatMap(x => x.effects).find(x => x.op === 'gain_life');
  const rd = RG.read(gl, def.abilities.find(x => x.effects.includes(gl)), def, 'spell');
  check(L + ': gain_life read with the victim cap', !rd.unread && rd.cap === 'victim', rd);
}, { seats: ['me'] });
row('Dream Leash / Enthralling Hold: cast only at a tapped permanent / creature; the host stays legal if it untaps', (H, a, d, e, L) => {
  const g = H.G(a); at(H, a, 'main1');
  const w = H.put(d + ':Craw Wurm'), h = H.put(e + ':Hill Giant');
  const dl = H.put(a + ':Dream Leash', 'hand'), eh = H.put(a + ':Enthralling Hold', 'hand');
  check(L + ': nothing tapped: Dream Leash has no host', g.enchantHosts(dl).length === 0);
  check(L + ': nothing tapped: Enthralling Hold not castable', (fill(g), !g.castable(eh, 'hand'))); g.you.pool.length = 0;
  w.tapped = true;
  check(L + ': tapped Craw Wurm is the only host', g.enchantHosts(dl).length === 1 && g.enchantHosts(dl)[0] === w);
  check(L + ': Enthralling Hold hosts: Craw Wurm only', g.enchantHosts(eh).length === 1 && g.enchantHosts(eh)[0] === w);
  check(L + ': untapped Hill Giant is not a host', !g.enchantHosts(eh).includes(h));
  check(L + ': as it resolves an untapped host is still legal', g.enchantOk(eh, h, { untargeted: false }) === true);
  H.cast(a + ':Enthralling Hold', { aim: w });
  check(L + ': a now controls Craw Wurm', H.bf(a).includes('Craw Wurm(T)') || H.bf(a).includes('Craw Wurm'), H.bf(a));
  // (the harness's audit notes "static gain_control" for every control Aura, Control Magic too: not this rule's gap)
  const sk = H.skips().filter(x => !/static gain_control: You control enchanted/.test(x));
  check(L + ': no gap recorded', sk.length === 0, sk);
});
row('Abeyance: the target player can\'t cast instants/sorceries or activate non-mana abilities this turn; others can', (H, a, d, e, L) => {
  for (const s of [a, d, e]) { H.put(s + ':Prodigal Pyromancer'); H.put(s + ':Llanowar Elves'); }
  at(H, a, 'main1');
  H.cast(a + ':Abeyance', { aim: 'player:' + d, keepTurn: true });
  const gd = H.G(d), pyro = H.ref(d + ':Prodigal Pyromancer').o, elf = H.ref(d + ':Llanowar Elves').o;
  fill(gd);
  check(L + ': d can\'t activate Prodigal Pyromancer', !gd.activatable(pyro, pyro.def.activated[0]));
  check(L + ': d\'s Llanowar Elves still taps for mana', !H.t.cantActivateWhy(gd, elf));
  const sb = H.put(d + ':Lonely Sandbar', 'hand');
  check(L + ': d can\'t cycle Lonely Sandbar', !(sb.def.handAbilities || []).some(r => gd.handActivatable(sb, r)));
  gd.you.pool.length = 0;
  for (const s of [a, e]) { const g = H.G(s), p = H.ref(s + ':Prodigal Pyromancer').o; fill(g); check(L + ': ' + s + ' can activate Prodigal Pyromancer', !!g.activatable(p, p.def.activated[0])); g.you.pool.length = 0; }
  H.t.round++; H.t._tid = null; const was = H.t.turnId; H.t.turnId = () => 'later';
  fill(gd); check(L + ': next turn d activates again', !!gd.activatable(pyro, pyro.def.activated[0])); gd.you.pool.length = 0; H.t.turnId = was;
  noGap(H, L);
});

console.log(`sim-part-t155: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
