#!/usr/bin/env node
'use strict';
// Part test T138: library readers and choices, one general reader per wording shape.
//  - choose: "At the beginning of combat on your turn, choose an opponent at random. <This creature> attacks that player this
//    combat if able" (read/choose.js form 'by' attack_at: the must_attack restriction attack_at 'random_opp' makes the pick).
// Three seats (me = the person unless the row says AI, op, op2): who is chosen (one of the controller's opponents, never the
// controller), who is attacked and loses life, the other opponent untouched.
// Cards: scripts/fixtures/parts/t138-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t138-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
function row(label, decks, ai, fn) {
  try { const H = mk(decks, { ai, cards }); fn(H, label + (ai ? ' (AI seats)' : ' (person on me)')); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); }
}
const SEATS = ['me', 'op', 'op2'];

// ── choose an opponent at random; this creature attacks that player this combat if able ─────────────────────────────────
for (const card of ['Raving Dead', 'Ruhan of the Fomori', 'Knight Rampager']) for (const owner of SEATS) {
  const others = SEATS.filter(s => s !== owner);
  const d = { me: ['Forest'], op: ['Forest'], op2: ['Forest'] }; d[owner] = [card, 'Forest'];
  row(`${card} WHO (${owner}'s): attacks one of ${owner}'s opponents, chosen at random; the other loses nothing`, d, true, (H, L) => {
    H.put(owner + ':' + card);
    const hit = new Set();
    for (let i = 0; i < 6; i++) {
      for (const s of SEATS) H.G(s).you.life = 40;
      H.turn(owner, {});
      const o = H.ref(owner + ':' + card).o;
      check(L + ': still on the battlefield', !!o);
      if (!o) return;
      const at = o.attackAt && o.attackAt.game;
      const who = SEATS.find(s => H.G(s) === at);
      check(L + `: turn ${i + 1}: the chosen player is an opponent of ${owner}`, others.includes(who), who);
      const lost = others.filter(s => H.G(s).you.life < 40);
      check(L + `: turn ${i + 1}: only the chosen player was attacked`, lost.length === 1 && lost[0] === who, H.life());
      check(L + `: turn ${i + 1}: ${owner} lost no life`, H.G(owner).you.life === 40, H.life());
      if (who) hit.add(who);
    }
    check(L + ': both opponents chosen across six turns (random)', hit.size === 2, [...hit]);
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}
// the person's seat: the random choice is the game's (no prompt); the person's creature must attack that player (508.1d)
row('Raving Dead (person on me): the requirement points at one opponent, chosen at random', { me: ['Raving Dead', 'Forest'], op: ['Forest'], op2: ['Forest'] }, false, (H, L) => {
  H.put('me:Raving Dead');
  H.turn('me', {});
  const o = H.ref('me:Raving Dead').o, at = o && o.attackAt && o.attackAt.game;
  check(L + ': attackAt set to op or op2', at === H.G('op') || at === H.G('op2'), at && at.name);
  check(L + ': no prompt asked for the random choice', !H.asked.some(q => /opponent/i.test(q)), H.asked);
  check(L + ': no gaps', H.skips().length === 0, H.skips());
});

// ── reveal until, another player's library: "Destroy target land. Its controller reveals cards from the top of their library
// until they reveal a land card, then puts those cards into their graveyard." (read/reveal.js 'by' mill: read/mill.js 'until') ──
const DTE = 'Destroy the Evidence';
for (const [caster, victim, ai] of [['me', 'op', false], ['op', 'op2', true], ['op2', 'me', true], ['me', 'me', true]]) {
  const others = SEATS.filter(s => s !== victim);
  const d = { me: ['Lightning Bolt', 'Opt', 'Shock'], op: ['Lightning Bolt', 'Opt', 'Shock'], op2: ['Lightning Bolt', 'Opt', 'Shock'] };
  d[caster] = d[caster].concat([DTE]);
  row(`${DTE} WHO (${caster} destroys ${victim}'s land): ${victim} reveals until a land and mills those cards; the others' libraries untouched`, d, ai, (H, L) => {
    const land = H.put(victim + ':Forest'); H.put(caster + ':' + DTE, 'hand');
    const lib = H.G(victim).you.library;
    const top = ['Lightning Bolt', 'Opt', 'Shock', 'Island'].map(n => { const o = lib.find(x => x.def.name === n); lib.splice(lib.indexOf(o), 1); return o; });
    lib.unshift(...top);
    const before = Object.fromEntries(others.map(s => [s, H.z(s, 'library').join()]));
    H.cast(caster + ':' + DTE, { aim: land });
    check(L + ': the land is destroyed', H.z(victim, 'graveyard').includes('Forest'), H.z(victim, 'graveyard'));
    const gy = H.z(victim, 'graveyard');
    check(L + `: ${victim} milled Bolt, Opt, Shock and Island`, ['Lightning Bolt', 'Opt', 'Shock', 'Island'].every(n => gy.includes(n)), gy);
    check(L + `: ${victim}'s next card is not one of them`, !['Lightning Bolt', 'Opt', 'Shock', 'Island'].includes((H.G(victim).you.library[0] || { def: {} }).def.name), H.z(victim, 'library').slice(0, 3));
    for (const s of others) if (s !== caster || caster !== victim) check(L + `: ${s}'s library untouched`, H.z(s, 'library').join() === before[s], H.z(s, 'library').slice(0, 5));
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}

// ── search for the same name as target creature (read/search_library.js find.sameName 'target'; effects.js search_library
// targets the creature as the spell is cast, any player's, rechecked on resolution; the searcher's own library) ──
const SN = [['Pack Hunt', 'hand', 3], ['Mask of the Mimic', 'battlefield', 1], ['Bifurcate', 'battlefield', 1]];
for (const [card, to, n] of SN) for (const [caster, holder, ai] of [['me', 'op', false], ['op', 'op2', true], ['op2', 'op2', true], ['op', 'me', true]]) {
  if (card === 'Mask of the Mimic' && caster === holder) continue;   // (the AI may sacrifice the Elves itself as the cost)
  const others = SEATS.filter(s => s !== caster);
  const d = { me: ['Llanowar Elves x4', 'Savannah Lions'], op: ['Llanowar Elves x4', 'Savannah Lions'], op2: ['Llanowar Elves x4', 'Savannah Lions'] };
  d[caster] = d[caster].concat([card, 'Hill Giant']);
  row(`${card} WHO (${caster} targets ${holder}'s Llanowar Elves): ${caster} searches ${caster}'s own library, ${n} to the ${to}; nobody else's library`, d, ai, (H, L) => {
    if (card === 'Mask of the Mimic') H.put(caster + ':Hill Giant');   // the additional cost: sacrifice a creature
    const elf = H.put(holder + ':Llanowar Elves');
    if (!ai) H.put('op2:Savannah Lions');   // a second creature: the person is asked which
    H.put(caster + ':' + card, 'hand');
    const lib0 = Object.fromEntries(others.map(s => [s, H.z(s, 'library').join()]));
    const z0 = H.z(caster, to).filter(x => x === 'Llanowar Elves').length - (holder === caster && to === 'battlefield' ? 1 : 0);
    if (!ai) H.ans.targets = ['Llanowar Elves'];
    H.cast(caster + ':' + card, { aim: elf });
    const got = H.z(caster, to).filter(x => x === 'Llanowar Elves').length - (holder === caster && to === 'battlefield' ? 1 : 0) - z0;
    check(L + `: ${n} Llanowar Elves to ${caster}'s ${to}`, got === n, H.z(caster, to));
    check(L + ': no Savannah Lions taken', !H.z(caster, to).includes('Savannah Lions'), H.z(caster, to));
    for (const s of others) check(L + `: ${s}'s library untouched`, H.z(s, 'library').join() === lib0[s], H.z(s, 'library').slice(0, 4));
    if (!ai) check(L + ': the person was asked for the creature', H.asked.some(q => /whose name you search/.test(q)), H.asked.slice(-5));
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}
row('Pack Hunt: the target creature gone before it resolves: nothing searched', { me: ['Pack Hunt', 'Llanowar Elves x4', 'Lightning Bolt'], op: ['Llanowar Elves'], op2: ['Forest'] }, true, (H, L) => {
  const elf = H.put('op:Llanowar Elves'); H.put('me:Pack Hunt', 'hand');
  H.t.running = true; H.cast('me:Pack Hunt', { aim: elf, hold: true }); H.t.running = false;
  check(L + ': on the stack', H.t.stack.length === 1, H.t.stack.length);
  H.G('op').move(elf, 'graveyard'); H.settle();
  check(L + ': no Llanowar Elves to hand', !H.z('me', 'hand').includes('Llanowar Elves'), H.z('me', 'hand'));
});
row('Bifurcate: a token is no legal target (nontoken)', { me: ['Bifurcate', 'Llanowar Elves x2'], op: ['Forest'], op2: ['Forest'] }, true, (H, L) => {
  const elf = H.put('me:Llanowar Elves'); elf.isToken = true; H.put('me:Bifurcate', 'hand');
  H.cast('me:Bifurcate', { aim: elf });
  check(L + ': nothing put onto the battlefield', H.z('me', 'battlefield').filter(x => x === 'Llanowar Elves').length === 1, H.z('me', 'battlefield'));
});

console.log(`sim-part-t138: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
