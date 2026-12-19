#!/usr/bin/env node
'use strict';
// Part test T108: "You may cast this card from your graveyard by <costs> in addition to paying its other costs" (read/cost.js
// castSelf extra -> def.castSelfExtra; Game#castable / #cast mode 'gyextra'; pilot.js castOptions; live/legal.js for the
// person's seat), with the cost "removing N counters from among creatures you control" (Quilled Greatwurm). Played on a
// three-seat table (me = the person unless the row says AI, op, op2): who pays, what is paid, and that the others are untouched.
// Cards: scripts/fixtures/parts/t108-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const legal = require('../engine2/live/legal');
const cards = require(path.join(__dirname, 'fixtures/parts/t108-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const QW = 'Quilled Greatwurm', RONA = "Rona, Sheoldred's Faithful", HB = 'Helbrute', WI = 'Wickerfolk Indomitable', DL = 'Demilich', DE = 'Demonic Embrace', AS = 'Alien Symbiosis', DM = 'Dragon Man, Reformed Robot';
const ctrs = (H, s) => { const { o } = H.ref(s); return o ? Object.values(o.counters || {}).reduce((a, b) => a + b, 0) : 'gone'; };
const inZone = (H, s, z) => { const [seat, name] = s.split(':'); const g = H.G(seat); return z === 'battlefield' ? g.bf.some(o => o.def.name === name) : g.you[z].some(o => o.def.name === name); };
const setCtr = (H, s, n, kind) => { const { g, o } = H.ref(s); o.counters = Object.assign({}, o.counters, { [kind || '+1/+1']: n }); g.dirty(); };
const offered = (H, seat, name, mode) => { const g = H.G(seat); const was = H.t.active; H.t.active = g; g.you.pool.length = 0; for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C'])) g.you.pool.push(m); const ok = legal.legalActions(g).some(a => a.type === 'cast' && a.mode === mode && a._ && a._.obj.def.name === name); g.you.pool.length = 0; H.t.active = was; return ok; };
function row(label, decks, ai, fn) {
  try { const H = mk(decks, { ai, cards }); fn(H, label + (ai ? ' (AI seats)' : ' (person on me)')); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); }
}
const gy = (H, s) => H.put(s, 'graveyard');
// castable from the graveyard with mana enough in the pool (only the extra costs can stop it)
const canGy = (H, s) => { const g = H.G(s.split(':')[0]); const was = H.t.active; H.t.active = g; for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c)).concat(['C', 'C'])) g.you.pool.push(m); const r = !!g.castable(H.find(s, ['graveyard']), 'gyextra'); g.you.pool.length = 0; H.t.active = was; return r; };
const keepHand = (H, seat, names) => { const g = H.G(seat); for (const o of g.you.hand.slice()) if (!names.includes(o.def.name)) g.move(o, 'library'); for (const n of names) if (!g.you.hand.some(o => o.def.name === n)) H.put(seat + ':' + n, 'hand'); };

// ── Quilled Greatwurm: remove six counters from among creatures you control ──────────────────────────────────────────
row('Quilled Greatwurm WHO (3 seats): op casts it from op\'s graveyard removing six counters from among op\'s creatures; me\'s and op2\'s counters stay', { me: ['Hill Giant'], op: [QW, 'Hill Giant', 'Savannah Lions'], op2: ['Hill Giant'] }, true, (H, L) => {
  for (const s of ['me:Hill Giant', 'op:Hill Giant', 'op:Savannah Lions', 'op2:Hill Giant']) H.put(s);
  setCtr(H, 'op:Hill Giant', 4); setCtr(H, 'op:Savannah Lions', 3); setCtr(H, 'me:Hill Giant', 5); setCtr(H, 'op2:Hill Giant', 2); gy(H, 'op:' + QW);
  const ob = H.cast('op:' + QW, { mode: 'gyextra', from: 'graveyard' });
  check(L + ': cast', !!ob); check(L + ': on op\'s battlefield', inZone(H, 'op:' + QW, 'battlefield'));
  check(L + ': op has 1 counter left of 7', ctrs(H, 'op:Hill Giant') + ctrs(H, 'op:Savannah Lions') === 1, [ctrs(H, 'op:Hill Giant'), ctrs(H, 'op:Savannah Lions')]);
  check(L + ': me keeps 5, op2 keeps 2', ctrs(H, 'me:Hill Giant') === 5 && ctrs(H, 'op2:Hill Giant') === 2);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Quilled Greatwurm: five counters among op\'s creatures is not enough, other players\' counters never count', { me: ['Hill Giant'], op: [QW, 'Hill Giant'], op2: ['Hill Giant'] }, true, (H, L) => {
  for (const s of ['me:Hill Giant', 'op:Hill Giant', 'op2:Hill Giant']) H.put(s);
  setCtr(H, 'op:Hill Giant', 5); setCtr(H, 'me:Hill Giant', 9); setCtr(H, 'op2:Hill Giant', 9); gy(H, 'op:' + QW);
  check(L + ': not castable', !canGy(H, 'op:' + QW));
  check(L + ': op keeps its 5', ctrs(H, 'op:Hill Giant') === 5);
});
row('Quilled Greatwurm: counters on a noncreature permanent (a land) do not count', { op: [QW, 'Hill Giant'] }, true, (H, L) => {
  H.put('op:Hill Giant'); H.put('op:Forest');
  setCtr(H, 'op:Hill Giant', 3); setCtr(H, 'op:Forest', 3, 'charge'); gy(H, 'op:' + QW);
  check(L + ': three on a creature + three on a land: not castable', !canGy(H, 'op:' + QW));
  setCtr(H, 'op:Hill Giant', 6);
  check(L + ': six on the creature: castable', !!canGy(H, 'op:' + QW));
});
row('Quilled Greatwurm: cast from hand pays no counters; the mode is only from the graveyard', { op: [QW, 'Hill Giant'] }, true, (H, L) => {
  H.put('op:Hill Giant'); setCtr(H, 'op:Hill Giant', 6);
  check(L + ': gyextra refused from hand', !H.G('op').castable(H.find('op:' + QW, ['hand', 'library']) && H.put('op:' + QW, 'hand'), 'gyextra'));
  const ob = H.cast('op:' + QW, {}); check(L + ': cast from hand', !!ob); check(L + ': counters untouched', ctrs(H, 'op:Hill Giant') === 6);
});
row('Quilled Greatwurm, the person\'s seat: offered from the graveyard, removes 6 of 8 counters, chooses where', { me: [QW, 'Hill Giant', 'Savannah Lions'], op: ['Hill Giant'], op2: ['Hill Giant'] }, false, (H, L) => {
  for (const s of ['me:Hill Giant', 'me:Savannah Lions', 'op:Hill Giant']) H.put(s);
  setCtr(H, 'me:Hill Giant', 4); setCtr(H, 'me:Savannah Lions', 4); setCtr(H, 'op:Hill Giant', 4); gy(H, 'me:' + QW);
  const g = H.G('me'); for (const m of 'GGGGGGGG') g.you.pool.push(m);
  check(L + ': offered (gyextra)', offered(H, 'me', QW, 'gyextra')); g.you.pool.length = 0;
  H.ans.counters = 'Savannah Lions';
  const ob = H.cast('me:' + QW, { mode: 'gyextra', from: 'graveyard' });
  check(L + ': cast', !!ob && inZone(H, 'me:' + QW, 'battlefield'));
  check(L + ': 2 counters left on me\'s creatures', ctrs(H, 'me:Hill Giant') + ctrs(H, 'me:Savannah Lions') === 2, [ctrs(H, 'me:Hill Giant'), ctrs(H, 'me:Savannah Lions')]);
  check(L + ': op keeps 4', ctrs(H, 'op:Hill Giant') === 4);
  check(L + ': asked which permanent', H.asked.some(q => /^counters: /.test(q)), H.asked);
});
row('Quilled Greatwurm, the person\'s seat: not offered with five counters', { me: [QW, 'Hill Giant'] }, false, (H, L) => {
  H.put('me:Hill Giant'); setCtr(H, 'me:Hill Giant', 5); gy(H, 'me:' + QW);
  const g = H.G('me'); for (const m of 'GGGGGGGG') g.you.pool.push(m);
  check(L + ': not offered', !offered(H, 'me', QW, 'gyextra')); g.you.pool.length = 0;
});

// ── discarding N cards: Rona, Alien Symbiosis, Dragon Man ────────────────────────────────────────────────────────────
row('Rona WHO (3 seats), the person\'s seat: discards the two cards the person picks; op and op2 hands untouched', { me: [RONA, 'Shock', 'Opt', 'Lightning Bolt'], op: ['Shock'], op2: ['Shock'] }, false, (H, L) => {
  gy(H, 'me:' + RONA); keepHand(H, 'me', ['Shock', 'Opt', 'Lightning Bolt']);
  const oh = H.G('op').you.hand.length, o2 = H.G('op2').you.hand.length;
  const g = H.G('me'); for (const m of 'UUBBBB') g.you.pool.push(m); check(L + ': offered', offered(H, 'me', RONA, 'gyextra')); g.you.pool.length = 0;
  H.ans.discard = ['Shock', 'Opt'];
  const ob = H.cast('me:' + RONA, { mode: 'gyextra', from: 'graveyard' });
  check(L + ': cast', !!ob && inZone(H, 'me:' + RONA, 'battlefield'));
  check(L + ': hand is Lightning Bolt', JSON.stringify(H.z('me', 'hand')) === '["Lightning Bolt"]', H.z('me', 'hand'));
  check(L + ': Shock and Opt in me\'s graveyard', inZone(H, 'me:Shock', 'graveyard') && inZone(H, 'me:Opt', 'graveyard'));
  check(L + ': op / op2 hands untouched', H.G('op').you.hand.length === oh && H.G('op2').you.hand.length === o2);
});
row('Rona: one card in hand is not enough (AI and person)', { me: [RONA, 'Shock'], op: [RONA, 'Shock'] }, false, (H, L) => {
  gy(H, 'me:' + RONA); gy(H, 'op:' + RONA); keepHand(H, 'me', ['Shock']); keepHand(H, 'op', ['Shock']);
  check(L + ': op (AI) not castable', !canGy(H, 'op:' + RONA));
  const g = H.G('me'); for (const m of 'UUBBBB') g.you.pool.push(m); check(L + ': me not offered', !offered(H, 'me', RONA, 'gyextra')); g.you.pool.length = 0;
});
row('Rona from the hand: no discard', { op: [RONA, 'Shock', 'Opt'] }, true, (H, L) => {
  keepHand(H, 'op', [RONA, 'Shock', 'Opt']);
  const ob = H.cast('op:' + RONA, {}); check(L + ': cast', !!ob); check(L + ': two cards still in hand', H.G('op').you.hand.length === 2, H.z('op', 'hand'));
});
row('Alien Symbiosis WHO (3 seats): op2 casts it from op2\'s graveyard onto op2\'s Hill Giant, discarding one card', { me: ['Hill Giant'], op: ['Hill Giant'], op2: [AS, 'Hill Giant', 'Shock', 'Opt'] }, true, (H, L) => {
  for (const s of ['me:Hill Giant', 'op:Hill Giant', 'op2:Hill Giant']) H.put(s); gy(H, 'op2:' + AS); keepHand(H, 'op2', ['Shock', 'Opt']);
  const ob = H.cast('op2:' + AS, { mode: 'gyextra', from: 'graveyard', aim: 'op2:Hill Giant' });
  check(L + ': cast', !!ob && inZone(H, 'op2:' + AS, 'battlefield'));
  check(L + ': op2 hand 1', H.G('op2').you.hand.length === 1, H.z('op2', 'hand'));
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Dragon Man: empty hand, not castable from the graveyard', { op: [DM] }, true, (H, L) => {
  gy(H, 'op:' + DM); keepHand(H, 'op', []);
  check(L + ': not castable', !canGy(H, 'op:' + DM));
});

// ── exiling cards from your graveyard: Helbrute (another creature card), Demilich (four instant and/or sorcery cards) ──
row('Helbrute WHO (3 seats): op exiles another creature card from op\'s graveyard; me\'s graveyard creature stays', { me: ['Hill Giant'], op: [HB, 'Hill Giant', 'Shock'], op2: ['Hill Giant'] }, true, (H, L) => {
  gy(H, 'op:' + HB); gy(H, 'op:Hill Giant'); gy(H, 'op:Shock'); gy(H, 'me:Hill Giant');
  const ob = H.cast('op:' + HB, { mode: 'gyextra', from: 'graveyard' });
  check(L + ': cast', !!ob && inZone(H, 'op:' + HB, 'battlefield'));
  check(L + ': op\'s Hill Giant exiled, Shock stays', inZone(H, 'op:Hill Giant', 'exile') && inZone(H, 'op:Shock', 'graveyard'));
  check(L + ': me\'s Hill Giant in me\'s graveyard', inZone(H, 'me:Hill Giant', 'graveyard'));
});
row('Helbrute: no other creature card (itself does not count, a Shock does not)', { op: [HB, 'Shock'] }, true, (H, L) => {
  gy(H, 'op:' + HB); gy(H, 'op:Shock');
  check(L + ': not castable', !canGy(H, 'op:' + HB));
});
row('Demilich, the person\'s seat: four instant and/or sorcery cards exiled; with three it is not offered', { me: [DL, 'Shock', 'Opt', 'Lightning Bolt', 'Hill Giant'], op: ['Shock'] }, false, (H, L) => {
  for (const s of [DL, 'Shock', 'Opt', 'Lightning Bolt', 'Hill Giant']) gy(H, 'me:' + s);
  const g = H.G('me'); for (const m of 'UUUUUU') g.you.pool.push(m);
  check(L + ': three instants/sorceries + a creature: not offered', !offered(H, 'me', DL, 'gyextra')); g.you.pool.length = 0;
  const op = H.G('op'); const sh = H.find('op:Shock'); op.move(sh, 'graveyard');
  check(L + ': op\'s graveyard Shock does not help', !offered(H, 'me', DL, 'gyextra'));
});
row('Demilich WHO (3 seats): op exiles four instant and sorcery cards of op\'s, the creature card stays', { me: ['Shock'], op: [DL, 'Shock', 'Opt', 'Lightning Bolt', 'Hill Giant', 'Lightning Bolt x2'], op2: ['Shock'] }, true, (H, L) => {
  gy(H, 'op:' + DL); for (const s of ['Shock', 'Opt', 'Lightning Bolt', 'Hill Giant']) gy(H, 'op:' + s); H.G('op').move(H.find('op:Lightning Bolt', ['library', 'hand']), 'graveyard'); gy(H, 'me:Shock');
  const ob = H.cast('op:' + DL, { mode: 'gyextra', from: 'graveyard' });
  check(L + ': cast', !!ob && inZone(H, 'op:' + DL, 'battlefield'));
  check(L + ': op exile holds 4', H.G('op').you.exile.length === 4, H.z('op', 'exile'));
  check(L + ': Hill Giant stays in op\'s graveyard', inZone(H, 'op:Hill Giant', 'graveyard'));
  check(L + ': me\'s Shock stays', inZone(H, 'me:Shock', 'graveyard') && H.G('me').you.exile.length === 0);
});

// ── paying life and sacrificing: Wickerfolk Indomitable, Demonic Embrace ────────────────────────────────────────────
row('Wickerfolk Indomitable WHO (3 seats): op pays 2 life and sacrifices op\'s Ornithopter; me and op2 lose nothing', { me: ['Ornithopter'], op: [WI, 'Ornithopter'], op2: ['Ornithopter'] }, true, (H, L) => {
  for (const s of ['me:Ornithopter', 'op:Ornithopter', 'op2:Ornithopter']) H.put(s); gy(H, 'op:' + WI);
  const ob = H.cast('op:' + WI, { mode: 'gyextra', from: 'graveyard' });
  check(L + ': cast', !!ob && inZone(H, 'op:' + WI, 'battlefield'));
  check(L + ': op life 38, me / op2 40', H.G('op').you.life === 38 && H.G('me').you.life === 40 && H.G('op2').you.life === 40, H.life());
  check(L + ': op\'s Ornithopter sacrificed, the others stay', inZone(H, 'op:Ornithopter', 'graveyard') && inZone(H, 'me:Ornithopter', 'battlefield') && inZone(H, 'op2:Ornithopter', 'battlefield'));
});
row('Wickerfolk Indomitable: nothing to sacrifice (a land is not an artifact or creature)', { op: [WI] }, true, (H, L) => {
  H.put('op:Forest'); gy(H, 'op:' + WI);
  check(L + ': not castable', !canGy(H, 'op:' + WI));
});
row('Wickerfolk Indomitable, the person\'s seat: 1 life is not enough to pay 2', { me: [WI, 'Ornithopter'] }, false, (H, L) => {
  H.put('me:Ornithopter'); gy(H, 'me:' + WI); H.G('me').you.life = 1;
  const g = H.G('me'); for (const m of 'BBBBBB') g.you.pool.push(m); check(L + ': not offered', !offered(H, 'me', WI, 'gyextra')); g.you.pool.length = 0;
});
row('Demonic Embrace, the person\'s seat: pays 3 life and discards a card, enchants me\'s Hill Giant', { me: [DE, 'Hill Giant', 'Shock'], op: ['Hill Giant'] }, false, (H, L) => {
  H.put('me:Hill Giant'); H.put('op:Hill Giant'); gy(H, 'me:' + DE); keepHand(H, 'me', ['Shock']);
  const ob = H.cast('me:' + DE, { mode: 'gyextra', from: 'graveyard', aim: 'me:Hill Giant' });
  check(L + ': cast', !!ob && inZone(H, 'me:' + DE, 'battlefield'));
  check(L + ': me life 37, op 40', H.G('me').you.life === 37 && H.G('op').you.life === 40, H.life());
  check(L + ': Shock discarded', inZone(H, 'me:Shock', 'graveyard') && H.G('me').you.hand.length === 0);
  check(L + ': Hill Giant 6/4', H.pt('me:Hill Giant') === '6/4', H.pt('me:Hill Giant'));
});

// ── the AI pilot chooses the cast in its own turn; the person is offered it only at sorcery speed ───────────────────
row('Helbrute, the AI pilot: in op\'s main phase the pilot casts it from op\'s graveyard with op\'s lands, exiling op\'s Hill Giant', { me: ['Hill Giant'], op: [HB, 'Hill Giant'], op2: ['Hill Giant'] }, true, (H, L) => {
  for (const l of ['Swamp', 'Mountain', 'Swamp', 'Mountain', 'Swamp']) H.put('op:' + l);
  keepHand(H, 'op', []); gy(H, 'op:' + HB); gy(H, 'op:Hill Giant'); gy(H, 'me:Hill Giant');
  // the harness scripts every AI main phase: op's main phase is played by a real pilot's own mainPhase here
  const op = H.G('op'); H.t.active = op; op.phase = 'main1'; H.sim.makePilot({ interaction: 'fire' }).mainPhase(op); H.settle();
  check(L + ': Helbrute on op\'s battlefield', inZone(H, 'op:' + HB, 'battlefield'), H.bf('op'));
  check(L + ': op\'s Hill Giant exiled, me\'s stays', inZone(H, 'op:Hill Giant', 'exile') && inZone(H, 'me:Hill Giant', 'graveyard'));
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});
row('Rona, the person\'s seat: a creature spell, so not offered from the graveyard during op\'s turn', { me: [RONA, 'Shock', 'Opt'] }, false, (H, L) => {
  gy(H, 'me:' + RONA); keepHand(H, 'me', ['Shock', 'Opt']);
  check(L + ': offered on me\'s turn', offered(H, 'me', RONA, 'gyextra'));
  const g = H.G('me'), op = H.G('op'); const was = H.t.active; H.t.active = op;
  for (const m of 'UUBBBB') g.you.pool.push(m);
  const ok = legal.legalActions(g).some(a => a.type === 'cast' && a.mode === 'gyextra'); g.you.pool.length = 0; H.t.active = was;
  check(L + ': not offered on op\'s turn', !ok);
});

console.log(`\nsim-part-t108-test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
