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

// ── tuck: "the owner of target spell or <kind> puts it on their choice of the top or bottom of their library" (read/tuck.js
// spell_or_permanent, pos 'choice', chooser 'owner'): the OWNER chooses, the card goes to the owner's library ──
const TK = [['Sudden Setback', 'Sol Ring', 'Lightning Bolt'], ['Swat Away', 'Llanowar Elves', 'Divination'], ['Aether Gust', 'Llanowar Elves', 'Lightning Bolt']];
for (const [card, perm, spell] of TK) {
  for (const [caster, owner, ai, top] of [['me', 'op', true, true], ['op', 'op2', true, false], ['op2', 'me', false, false], ['op', 'me', false, true]]) {
    const d = { me: [perm, spell, 'Forest'], op: [perm, spell, 'Forest'], op2: [perm, spell, 'Forest'] }; d[caster] = d[caster].concat([card]);
    row(`${card} WHO (${caster} at ${owner}'s ${perm}): ${owner} puts it on the ${top ? 'top' : 'bottom'} of ${owner}'s library`, d, ai, (H, L) => {
      const o = H.put(owner + ':' + perm); H.put(caster + ':' + card, 'hand');
      const libs0 = Object.fromEntries(SEATS.map(s => [s, H.z(s, 'library').length]));
      if (owner === 'me' && !ai) H.ans.tuck = top; else H.G(owner).pilot.tuckOnTop = () => top;
      H.cast(caster + ':' + card, { aim: o });
      const lib = H.z(owner, 'library');
      check(L + `: ${perm} in ${owner}'s library, ${top ? 'top' : 'bottom'}`, (top ? lib[0] : lib[lib.length - 1]) === perm, [lib[0], lib[lib.length - 1]]);
      check(L + `: off the battlefield`, !H.z(owner, 'battlefield').includes(perm), H.bf(owner));
      for (const s of SEATS.filter(x => x !== owner)) check(L + `: ${s}'s library size unchanged`, H.z(s, 'library').length === libs0[s], H.z(s, 'library').length);
      if (owner === 'me' && !ai) check(L + ': the owner (the person) was asked top or bottom', H.asked.some(q => /tuck/.test(q)), H.asked.slice(-4));
      check(L + ': no gaps', H.skips().length === 0, H.skips());
    });
  }
  row(`${card}: a spell on the stack goes to its owner's library (op's ${spell}, cast by me)`, { me: [card], op: [spell, 'Forest'], op2: ['Forest'] }, true, (H, L) => {
    H.put('me:' + card, 'hand'); H.put('op:' + spell, 'hand');
    H.t.running = true; H.cast('op:' + spell, { aim: 'player:op2', hold: true });
    H.G('op').pilot.tuckOnTop = () => false;
    const it = H.t.stack.find(x => x.obj && x.obj.def.name === spell);
    H.cast('me:' + card, { aim: it, hold: true, keepTurn: true }); H.t.running = false; H.settle();
    const lib = H.z('op', 'library');
    check(L + `: ${spell} on the bottom of op's library`, lib[lib.length - 1] === spell, lib.slice(-2));
    check(L + ': op2 took no damage', H.G('op2').you.life === 40, H.life());
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}
row('Sudden Setback: a land is no legal target (nonland)', { me: ['Sudden Setback'], op: ['Forest'], op2: ['Forest'] }, true, (H, L) => {
  const f = H.put('op:Forest'); H.put('me:Sudden Setback', 'hand'); H.cast('me:Sudden Setback', { aim: f });
  check(L + ': the land stays', H.z('op', 'battlefield').includes('Forest'), H.bf('op'));
});
row('Aether Gust: a blue/colourless permanent is no legal target (red or green)', { me: ['Aether Gust'], op: ['Sol Ring'], op2: ['Forest'] }, true, (H, L) => {
  const f = H.put('op:Sol Ring'); H.put('me:Aether Gust', 'hand'); H.cast('me:Aether Gust', { aim: f });
  check(L + ': Sol Ring stays', H.z('op', 'battlefield').includes('Sol Ring'), H.bf('op'));
});

row('Swat Away: a noncreature permanent is no legal target (spell or creature)', { me: ['Swat Away'], op: ['Sol Ring'], op2: ['Forest'] }, true, (H, L) => {
  const f = H.put('op:Sol Ring'); H.put('me:Swat Away', 'hand'); H.cast('me:Swat Away', { aim: f });
  check(L + ': Sol Ring stays', H.z('op', 'battlefield').includes('Sol Ring'), H.bf('op'));
});

// ── tuck 'rest' from another player's library: "Target opponent reveals the top X cards of their library. You may put a nonland
// permanent card with mana value X or less from among them onto the battlefield under your control. That player puts the rest
// on the bottom of their library in a random order." (read/tuck.js form 'rest', lib 'revealed') ──
const LO = 'Lonis, Cryptozoologist';
for (const [owner, victim, ai] of [['me', 'op2', false], ['op', 'me', true], ['op2', 'op', true]]) {
  const d = { me: ['Sol Ring', 'Forest'], op: ['Sol Ring', 'Forest'], op2: ['Sol Ring', 'Forest'] }; d[owner] = d[owner].concat([LO, 'Llanowar Elves x3']);
  row(`${LO} WHO (${owner}'s, at ${victim}): ${victim}'s top cards revealed, Sol Ring to ${owner}, the rest to the bottom of ${victim}'s library`, d, ai, (H, L) => {
    H.put(owner + ':' + LO); for (let i = 0; i < 2; i++) H.put(owner + ':Llanowar Elves');
    check(L + ': two Clues', H.z(owner, 'battlefield').filter(x => x === 'Clue').length === 2, H.bf(owner));
    const lib = H.G(victim).you.library, sr = lib.find(x => x.def.name === 'Sol Ring'), fo = lib.find(x => x.def.name === 'Forest');
    lib.splice(lib.indexOf(sr), 1); lib.splice(lib.indexOf(fo), 1); lib.unshift(fo, sr);
    const n0 = lib.length, third = lib[2];
    const others = SEATS.filter(s => s !== victim && s !== owner), o0 = Object.fromEntries(others.map(s => [s, H.z(s, 'library').join()]));
    // (the person's "target opponent" is live.chooseOpponent, human.js targetOpp: the live table's prompt; here its answer)
    if (!ai) { const me = H.G('me'); me.targetOpp = () => me.opps.find(p => p.game === H.G(victim)); H.ans.yesno = true; }
    const r = H.activate(owner + ':' + LO, 0, { aim: 'player:' + victim, x: 2 });
    check(L + ': activated', r === true, r);
    check(L + `: Sol Ring onto ${owner}'s battlefield`, H.G(owner).bf.some(o => o.def.name === 'Sol Ring' && H.G(victim).you.library.indexOf(o) < 0), H.bf(owner));
    const lib2 = H.z(victim, 'library');
    check(L + `: Forest on the bottom of ${victim}'s library`, lib2[lib2.length - 1] === 'Forest' && lib2.length === n0 - 1, lib2.slice(-2));
    check(L + `: ${victim}'s third card now on top`, H.G(victim).you.library[0] === third, lib2.slice(0, 2));
    for (const s of others) check(L + `: ${s}'s library untouched`, H.z(s, 'library').join() === o0[s]);
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}

// ── "reveal cards from the top of your library until you reveal two land cards. Put those land cards onto the battlefield tapped
// and the rest on the bottom of your library in a random order" (read/search_library.js pickWords 'that' hits) ──
for (const card of ['Skyserpent Seeker', 'U.S.S. Voyager, Lone Wanderer']) for (const owner of SEATS) {
  const d = { me: ['Opt', 'Shock'], op: ['Opt', 'Shock'], op2: ['Opt', 'Shock'] }; d[owner] = d[owner].concat([card, 'Lightning Bolt']);
  row(`${card} WHO (${owner}'s): two lands from ${owner}'s library onto ${owner}'s battlefield tapped, the rest to ${owner}'s bottom`, d, owner !== 'me', (H, L) => {
    const lib = H.G(owner).you.library;
    const order = ['Opt', 'Forest', 'Shock', 'Island', 'Lightning Bolt'].map(n => { const o = lib.find(x => x.def.name === n); lib.splice(lib.indexOf(o), 1); return o; });
    lib.unshift(...order);
    const others = SEATS.filter(s => s !== owner), o0 = Object.fromEntries(others.map(s => [s, H.z(s, 'library').join() + '|' + H.bf(s).join()]));
    const lands0 = H.G(owner).bf.filter(o => o.def.isLand).length;
    if (card === 'Skyserpent Seeker') { H.put(owner + ':' + card); H.activate(owner + ':' + card, 0, { pool: ['C', 'C', 'C', 'C'] }); }
    else { H.put(owner + ':' + card, 'hand'); H.cast(owner + ':' + card); }
    const bf = H.G(owner).bf, nl = bf.filter(o => o.def.isLand);
    check(L + ': Forest and Island entered, tapped', ['Forest', 'Island'].every(n => bf.some(o => o.def.name === n && o.tapped)) && nl.length === lands0 + 2, H.bf(owner));
    const z = H.z(owner, 'library');
    check(L + ': Opt and Shock on the bottom', z.slice(-2).sort().join() === 'Opt,Shock', z.slice(-3));
    check(L + ': Lightning Bolt (after the second land) now on top', z[0] === 'Lightning Bolt', z.slice(0, 2));
    for (const s of others) check(L + `: ${s} untouched`, H.z(s, 'library').join() + '|' + H.bf(s).join() === o0[s]);
    if (card === 'Skyserpent Seeker') check(L + ': +1/+1 counter', H.ctr(owner + ':' + card) === 1);
    const gaps = H.skips().filter(x => !/K7d keyword \(station\)/.test(x));   // (station's own load note, keyword:station's part)
    check(L + ': no gaps', gaps.length === 0, gaps);
  });
}

// ── "Target opponent / player reveals their hand. You choose a [nonland] card from it. That player discards that card." (read/
// choose.js form 'by' discard: the discard's caster pick from that player's revealed hand) ──
for (const card of ['Coercion', 'Unmask']) for (const [caster, victim, ai] of [['me', 'op', false], ['op', 'op2', true], ['op2', 'me', true]]) {
  const d = { me: ['Opt', 'Shock', 'Forest'], op: ['Opt', 'Shock', 'Forest'], op2: ['Opt', 'Shock', 'Forest'] }; d[caster] = d[caster].concat([card]);
  row(`${card} WHO (${caster} at ${victim}): ${caster} chooses, ${victim} discards; the third seat untouched`, d, ai, (H, L) => {
    for (const n of ['Opt', 'Shock', 'Forest']) H.put(victim + ':' + n, 'hand');
    const third = SEATS.find(s => s !== caster && s !== victim); for (const n of ['Opt', 'Shock']) H.put(third + ':' + n, 'hand');
    H.put(caster + ':' + card, 'hand');
    const pickName = card === 'Unmask' ? 'Shock' : 'Forest';
    if (!ai) { H.ans.target_player = victim; H.aimPlayer = null; }
    const want = pickName;
    for (const s of SEATS) { if (!ai && s === 'me') continue; const g = H.G(s); g.pilot.chooseFromHand = (gg, owner, pool, n) => pool.filter(o => o.def.name === want).slice(0, n).concat(pool.filter(o => o.def.name !== want)).slice(0, n); }
    if (!ai) H.ans.cards = [want];
    H.cast(caster + ':' + card, { aim: 'player:' + victim });
    const hand = H.z(victim, 'hand'), gy = H.z(victim, 'graveyard');
    check(L + `: ${victim} discarded one card`, hand.length === 2 && gy.length === 1, { hand, gy });
    if (card === 'Unmask') check(L + ': not a land (nonland)', gy[0] !== 'Forest', gy);
    check(L + `: ${third}'s hand untouched`, H.z(third, 'hand').length === 2, H.z(third, 'hand'));
    check(L + `: ${caster} discarded nothing`, !H.z(caster, 'graveyard').some(n => n !== card), H.z(caster, 'graveyard'));
    if (!ai) check(L + ': the person (the caster) was asked for the card, from op\'s hand', H.asked.some(q => /Opt/.test(q) && /Shock/.test(q)), H.asked.slice(-4));
    check(L + ': no gaps', H.skips().length === 0, H.skips());
  });
}

console.log(`sim-part-t138: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
