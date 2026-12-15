#!/usr/bin/env node
'use strict';
// Part test T344 (14 Dec): votes, secret choices and using other players' cards. Rows play on the three-seat table of
// scripts/sim-seat-harness.js (person's seat `me`, or every seat an AI with ai: true). Real cards; card rows + IR in
// scripts/fixtures/parts/t344-cards.json. Each block names the rule and the reader that reads it.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t344-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 4).join(' ')); } };
const seatOf = (H, p) => { const g = p && (p.game || p); return ['me', 'op', 'op2'].find(s => H.G(s) === g) || null; };
// an attacker declared by hand: `o` (of seat `from`) attacks seat `at`
const attacking = (H, from, o, at) => { const g = H.G(from); o.attacking = true; o.tapped = true; g.attackPlan = g.attackPlan || new Map(); g.attackPlan.set(o, g.opps.find(p => p.game === H.G(at))); };
const said = (H, re) => H.log(re, 400).length > 0;

// ── Secret choices kept on a permanent: "secretly choose an opponent", "Reveal the player you chose" ────────────────────
console.log('Stalking Leonin: ETB "secretly choose an opponent" (read/choose.js keep), cost "Reveal the player you chose" (read/activated.js reveal_choice), target words "… if it\'s controlled by the chosen player" (read/filter.js ifTail, 608.2c)');
row('Stalking Leonin (person): chooses op2 secretly; exiles op2\'s attacker; op\'s attacker untouched (WHO: op2 only)', () => {
  const H = mk({ me: ['Stalking Leonin'], op: ['Hill Giant'], op2: ['Raging Goblin'] }, { cards });
  H.ans.targets = 'player:' + H.G('op2').seat;
  const L = H.put('me:Stalking Leonin');
  check('Leonin: the person was asked to choose secretly', H.asked.some(q => /Stalking Leonin: secretly choose an opponent/.test(q)), H.asked);
  check('Leonin: the chosen player is op2', seatOf(H, L.chosenPlayer) === 'op2', seatOf(H, L.chosenPlayer));
  check('Leonin: the choice is secret', !!(L.secret && L.secret.chosenPlayer), L.secret);
  check('Leonin: the log does not name the chosen player', said(H, /secretly chooses an opponent/) && !said(H, /Leonin: chooses/), H.log(/Leonin/));
  const hg = H.put('op:Hill Giant'), rg = H.put('op2:Raging Goblin');
  attacking(H, 'op', hg, 'me'); attacking(H, 'op2', rg, 'me');
  const r = H.activate('me:Stalking Leonin', 0, { aim: rg });
  check('Leonin: activated', r === true, r);
  check('Leonin: op2\'s attacking Raging Goblin is exiled', H.z('op2', 'exile').includes('Raging Goblin'), H.z('op2', 'exile'));
  check('Leonin: op\'s attacking Hill Giant is untouched', hg.zone === 'battlefield', hg.zone);
  check('Leonin: the choice is revealed now', L.secret && L.secret.chosenPlayer === false && said(H, /Stalking Leonin: reveals op2\b/), [L.secret, H.log(/reveals/)]);
  check('Leonin: Activate only once: a second activation is refused', H.activate('me:Stalking Leonin', 0, { aim: hg }) === null);
  check('Leonin: no gaps', H.skips().length === 0, H.skips());
});
row('Stalking Leonin (person): targets op\'s attacker while op2 is the chosen player: revealed, nothing exiled (608.2c)', () => {
  const H = mk({ me: ['Stalking Leonin'], op: ['Hill Giant'], op2: ['Raging Goblin'] }, { cards });
  H.ans.targets = 'player:' + H.G('op2').seat;
  const L = H.put('me:Stalking Leonin');
  const hg = H.put('op:Hill Giant'); attacking(H, 'op', hg, 'me');
  check('Leonin: activated against the other player\'s attacker', H.activate('me:Stalking Leonin', 0, { aim: hg }) === true);
  check('Leonin: Hill Giant (op\'s) is not exiled', hg.zone === 'battlefield', hg.zone);
  check('Leonin: the choice was revealed anyway (the cost)', L.secret && L.secret.chosenPlayer === false);
  check('Leonin: no gaps', H.skips().length === 0, H.skips());
});
row('Stalking Leonin (AI seat op): chooses an opponent; a creature not attacking op cannot be targeted', () => {
  const H = mk({ me: ['Hill Giant'], op: ['Stalking Leonin'], op2: ['Raging Goblin'] }, { cards, ai: true });
  const L = H.put('op:Stalking Leonin');
  const who = seatOf(H, L.chosenPlayer);
  check('Leonin (AI): chose one of its opponents', who === 'me' || who === 'op2', who);
  check('Leonin (AI): the choice is secret, the log does not name it', !!(L.secret && L.secret.chosenPlayer) && !said(H, /Leonin: chooses/), H.log(/Leonin/));
  const hg = H.put('me:Hill Giant'); attacking(H, 'me', hg, 'op2');
  check('Leonin (AI): a creature attacking another player is no target (nothing to activate on)', H.activate('op:Stalking Leonin', 0, { aim: hg }) === null || hg.zone === 'battlefield', hg.zone);
});
row('Stalking Leonin: no player was chosen (it entered without its trigger resolving): the reveal cost can\'t be paid', () => {
  const H = mk({ me: ['Stalking Leonin'], op: ['Hill Giant'], op2: [] }, { cards });
  const L = H.put('me:Stalking Leonin'); L.chosenPlayer = null;
  const hg = H.put('op:Hill Giant'); attacking(H, 'op', hg, 'me');
  check('Leonin: no chosen player: not activatable', H.activate('me:Stalking Leonin', 0, { aim: hg }) === null);
});

console.log('Guardian Archon: "As this creature enters, secretly choose an opponent" (read/choose.js secret, Game#_entered); protection from the chosen player (702.16k)');
row('Guardian Archon (person): chooses op; reveal: you and target permanent gain protection from op until end of turn (WHO: op only)', () => {
  const H = mk({ me: ['Guardian Archon', 'Hill Giant'], op: ['Lightning Bolt', 'Shock'], op2: ['Lightning Bolt'] }, { cards });
  H.ans.targets = 'player:' + H.G('op').seat;
  const A = H.put('me:Guardian Archon'); const hg = H.put('me:Hill Giant');
  check('Archon: the person chose op, secretly', seatOf(H, A.chosenPlayer) === 'op' && !!(A.secret && A.secret.chosenPlayer), [seatOf(H, A.chosenPlayer), A.secret]);
  check('Archon: the log does not name the chosen player', !said(H, /Guardian Archon: chooses/), H.log(/Archon/));
  delete H.ans.targets; H.ans.targets = 'Hill Giant';
  check('Archon: activated (target Hill Giant)', H.activate('me:Guardian Archon', 0, { aim: hg }) === true);
  check('Archon: revealed', A.secret.chosenPlayer === false && said(H, /Guardian Archon: reveals op\b/), H.log(/reveals/));
  const me0 = H.G('me').you.life;
  H.cast('op:Lightning Bolt', { aim: 'player:me', keepTurn: true });
  check('Archon: op\'s Lightning Bolt can\'t target or damage you (protection from op)', H.G('me').you.life === me0, [me0, H.G('me').you.life]);
  H.cast('op:Shock', { aim: hg, keepTurn: true });
  check('Archon: op\'s Shock can\'t harm Hill Giant', hg.zone === 'battlefield' && !(hg.damage > 0), [hg.zone, hg.damage]);
  H.cast('op2:Lightning Bolt', { aim: 'player:me', keepTurn: true });
  check('Archon: op2 (not chosen) still deals 3 to you', H.G('me').you.life === me0 - 3, H.G('me').you.life);
  check('Archon: no gaps', H.skips().length === 0, H.skips());
});

console.log('Emissary of Grudges: "Choose new targets for target spell or ability if it\'s controlled by the chosen player and if it targets you or a permanent you control" (read/branch.js it_chosen_ctl + it_targets_you)');
const emissary = (caster, aimAt) => {
  const H = mk({ me: ['Emissary of Grudges', 'Hill Giant'], op: ['Shock'], op2: ['Shock', 'Hill Giant'] }, { cards });
  H.ans.targets = 'player:' + H.G('op').seat;
  const E = H.put('me:Emissary of Grudges'); const hg = H.put('me:Hill Giant'); const hg2 = H.put('op2:Hill Giant');
  delete H.ans.targets; H.ans.targets = { seq: ['player:' + H.G('op2').seat] };
  let used = false; H.resp.me = (g, v) => { if (used || !v.top || v.top.g === g) return null; used = true; const rec = E.def.activated[0], info = g.activatable(E, rec); return info ? { obj: E, rec, info } : null; };
  const life0 = { op: H.G('op').you.life, op2: H.G('op2').you.life };
  H.cast(caster + ':Shock', { aim: aimAt === 'mine' ? hg : hg2, keepTurn: true });
  return { H, E, hg, hg2, life0 };
};
row('Emissary of Grudges (person): op (chosen) Shocks your Hill Giant: you choose a new target (op2), Hill Giant unharmed (WHO: op2 hit)', () => {
  const { H, E, hg, life0 } = emissary('op', 'mine');
  check('Emissary: the person was asked for the new target', H.asked.some(q => /Emissary of Grudges: the new target of Shock/.test(q)), H.asked);
  check('Emissary: revealed op', E.secret.chosenPlayer === false && said(H, /Emissary of Grudges: reveals op\b/), H.log(/reveals/));
  check('Emissary: Hill Giant took no damage', !(hg.damage > 0), hg.damage);
  check('Emissary: op2 (the new target) took 2, op nothing', H.G('op2').you.life === life0.op2 - 2 && H.G('op').you.life === life0.op, H.life());
  check('Emissary: no gaps', H.skips().length === 0, H.skips());
});
row('Emissary of Grudges (person): op2 (not chosen) Shocks your Hill Giant: nothing changes (608.2c), the choice is revealed', () => {
  const { H, E, hg } = emissary('op2', 'mine');
  check('Emissary: not asked for a new target', !H.asked.some(q => /the new target of Shock/.test(q)), H.asked);
  check('Emissary: Hill Giant took the 2', hg.damage === 2 || hg.zone !== 'battlefield', [hg.damage, hg.zone]);
  check('Emissary: revealed anyway (the cost)', E.secret.chosenPlayer === false);
  check('Emissary: no gaps', H.skips().length === 0, H.skips());
});
row('Emissary of Grudges (person): op (chosen) Shocks op2\'s creature (not you, not yours): nothing changes', () => {
  const { H, hg2 } = emissary('op', 'theirs');
  check('Emissary: not asked for a new target', !H.asked.some(q => /the new target of Shock/.test(q)), H.asked);
  check('Emissary: op2\'s Hill Giant took the 2', hg2.damage === 2 || hg2.zone !== 'battlefield', [hg2.damage, hg2.zone]);
});

console.log('A Killer Among Us: "Then secretly choose Human, Merfolk, or Goblin" (read/choose.js value secret); "Reveal the creature type you chose" + "If target attacking creature token is the chosen type" (read/branch.js it_chosen_type)');
const killer = () => {
  const H = mk({ me: ['A Killer Among Us'], op: [], op2: [] }, { cards });
  H.ans.word = 'Merfolk';
  const K = H.cast('me:A Killer Among Us');
  const tok = sub => H.G('me').bf.find(o => o.isToken && o.def.name === sub);
  return { H, K, tok };
};
row('A Killer Among Us (person): three tokens; secretly chooses Merfolk; the attacking Merfolk gets three counters and deathtouch', () => {
  const { H, K, tok } = killer();
  check('Killer: Human, Merfolk and Goblin tokens', ['Human', 'Merfolk', 'Goblin'].every(n => !!tok(n)), H.bf('me'));
  check('Killer: asked to choose secretly among the three', H.asked.some(q => /A Killer Among Us: secretly choose a creature type \{Human \| Merfolk \| Goblin\}/.test(q)), H.asked);
  check('Killer: Merfolk chosen and secret; the log does not name it', K.chosenType === 'merfolk' && K.secret && K.secret.chosenType === true && !said(H, /A Killer Among Us: chooses/), [K.chosenType, K.secret]);
  const mf = tok('Merfolk'); attacking(H, 'me', mf, 'op');
  check('Killer: activated', H.activate('me:A Killer Among Us', 0, { aim: mf }) === true);
  check('Killer: sacrificed, revealed merfolk', K.zone === 'graveyard' && said(H, /A Killer Among Us: reveals merfolk/), [K.zone, H.log(/reveals/)]);
  check('Killer: Merfolk has three +1/+1 counters and deathtouch', (mf.counters || {})['+1/+1'] === 3 && H.kws('me:Merfolk').includes('deathtouch'), [mf.counters, H.kws('me:Merfolk')]);
  check('Killer: no gaps', H.skips().length === 0, H.skips());
});
row('A Killer Among Us (person): the attacking Goblin is not the chosen type: nothing', () => {
  const { H, tok } = killer();
  const gb = tok('Goblin'); attacking(H, 'me', gb, 'op');
  check('Killer: activated on the Goblin', H.activate('me:A Killer Among Us', 0, { aim: gb }) === true);
  check('Killer: Goblin got no counters, no deathtouch', !((gb.counters || {})['+1/+1'] > 0) && !H.kws('me:Goblin').includes('deathtouch'), [gb.counters, H.kws('me:Goblin')]);
  check('Killer: no gaps', H.skips().length === 0, H.skips());
});
row('A Killer Among Us: a token that is not attacking can\'t be the target', () => {
  const { H, tok } = killer();
  const mf = tok('Merfolk');
  const r = H.activate('me:A Killer Among Us', 0, { aim: mf });
  check('Killer: no attacking token: not activatable, or nothing happens', r === null || !((mf.counters || {})['+1/+1'] > 0), [r, mf.counters]);
});

// ── Using other players' cards ─────────────────────────────────────────────────────────────────────────────────────────
console.log('Xantcha, Sleeper Agent: "enters under the control of an opponent of your choice" (read/replacement.js enter_under_opp, Game#move); must attack, not its owner; any player may activate (read/any_activate.js)');
row('Xantcha (person casts): asked which opponent; enters under op2\'s control as your card (WHO: op2 controls, op does not)', () => {
  const H = mk({ me: ['Xantcha, Sleeper Agent'], op: [], op2: [] }, { cards });
  H.ans.targets = 'player:' + H.G('op2').seat;
  H.cast('me:Xantcha, Sleeper Agent');
  check('Xantcha: the person was asked for an opponent (op or op2, never themselves)', H.asked.some(q => /Xantcha, Sleeper Agent enters under the control of: choose an opponent \[?\{?op \| op2/.test(q)), H.asked);
  const X = H.ref('op2:Xantcha, Sleeper Agent').o;
  check('Xantcha: on op2\'s battlefield, not yours nor op\'s', !!X && !H.bf('me').length && !H.bf('op').length, [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Xantcha: still your card (its owner)', !!X && X.stolen && X.stolen.from === H.G('me'), X && X.stolen && X.stolen.from && X.stolen.from.name);
  check('Xantcha: no gaps', H.skips().length === 0, H.skips());
  // must attack each combat, never its owner: op2's turn, it attacks op
  X.sick = false; const me0 = H.G('me').you.life, op0 = H.G('op').you.life;
  H.turn('op2', {});
  check('Xantcha: attacked on op2\'s turn, the player who is not its owner (op lost 5)', H.G('op').you.life === op0 - 5 && H.G('me').you.life === me0, H.life());
  // any player may activate: you (its owner) pay {3}: op2 (its controller) loses 2, you draw
  const g = H.G('me'), rec = X.def.activated[0]; H.t.active = g; g.phase = 'main1'; g.you.pool.push('C', 'C', 'C');
  const hand0 = g.you.hand.length, op20 = H.G('op2').you.life, me1 = g.you.life;
  const info = g.activatable(X, rec);
  check('Xantcha: activatable by you', !!info);
  if (info) { g.activate(X, rec, info); H.settle(); }
  check('Xantcha: its controller op2 lost 2; you drew 1 and lost nothing', H.G('op2').you.life === op20 - 2 && g.you.hand.length === hand0 + 1 && g.you.life === me1, [H.life(), hand0, g.you.hand.length]);
});
row('Xantcha (AI seat op casts): it enters under one of op\'s opponents; dies: goes to op\'s graveyard (its owner)', () => {
  const H = mk({ me: [], op: ['Xantcha, Sleeper Agent'], op2: [] }, { cards, ai: true });
  H.cast('op:Xantcha, Sleeper Agent');
  const where = ['me', 'op', 'op2'].find(s => H.bf(s).includes('Xantcha, Sleeper Agent'));
  check('Xantcha (AI): under an opponent of op', where === 'me' || where === 'op2', where);
  const X = H.ref(where + ':Xantcha, Sleeper Agent').o; H.G(where).move(X, 'graveyard'); H.settle();
  check('Xantcha (AI): dies into its owner\'s (op\'s) graveyard', H.z('op', 'graveyard').includes('Xantcha, Sleeper Agent'), [H.z('op', 'graveyard'), H.z(where, 'graveyard')]);
  check('Xantcha (AI): no gaps', H.skips().length === 0, H.skips());
});

// ── Seize the Spotlight: a choice round, then once per player who chose ───────────────────────────────────────────────
console.log('Seize the Spotlight: "Each opponent chooses fame or fortune" (read/vote.js choice round, effects.js voteAt); "For each player who chose fame/fortune" (read/branch.js chose_each, OPS.branch)');
row('Seize the Spotlight (person casts; op fame, op2 fortune): you take op\'s chosen creature untapped with haste; you draw 1 and make 1 Treasure (WHO: op loses a creature, op2 gives nothing)', () => {
  const H = mk({ me: ['Seize the Spotlight', 'Grizzly Bears'], op: ['Hill Giant', 'Memnite'], op2: ['Raging Goblin'] }, { cards });
  H.G('op').pilot.chooseVote = () => 'fame'; H.G('op2').pilot.chooseVote = () => 'fortune';
  const hg = H.put('op:Hill Giant'); H.put('op:Memnite'); H.put('op2:Raging Goblin'); hg.tapped = true;
  H.ans.targets = 'Hill Giant';
  const g = H.G('me'), hand0 = g.you.hand.length;
  H.cast('me:Seize the Spotlight', { keepTurn: true });
  check('Seize: the caster is not asked to choose (each opponent chooses)', !H.asked.some(q => /choose fame or fortune/.test(q)), H.asked);
  check('Seize: op chose fame, op2 fortune, in turn order', said(H, /op chooses fame/) && said(H, /op2 chooses fortune/), H.log(/chooses/));
  check('Seize: you control op\'s Hill Giant; op keeps Memnite; op2 keeps Raging Goblin', H.bf('me').includes('Hill Giant') && H.bf('op').join() === 'Memnite' && H.bf('op2').join() === 'Raging Goblin', [H.bf('me'), H.bf('op'), H.bf('op2')]);
  const mine = H.ref('me:Hill Giant').o;
  check('Seize: Hill Giant untapped with haste', mine && !mine.tapped && H.kws('me:Hill Giant').includes('haste'), [mine && mine.tapped, H.kws('me:Hill Giant')]);
  check('Seize: one fortune: you drew 1 and made 1 Treasure', g.you.hand.length === hand0 + 1 && H.bf('me').filter(n => n === 'Treasure').length === 1, [hand0, g.you.hand.length, H.bf('me')]);
  check('Seize: no gaps', H.skips().length === 0, H.skips());
});
row('Seize the Spotlight (AI op casts; person chooses fame, op2 fortune): op takes your creature until end of turn; it comes back', () => {
  const H = mk({ me: ['Hill Giant'], op: ['Seize the Spotlight', 'Grizzly Bears'], op2: ['Memnite'] }, { cards });
  H.put('me:Hill Giant'); H.put('op2:Memnite'); H.ans.word = 'Fame';
  H.G('op2').pilot.chooseVote = () => 'fortune';
  const o = H.G('op'), hand0 = o.you.hand.length;
  H.cast('op:Seize the Spotlight');
  check('Seize (AI): the person is asked fame or fortune', H.asked.some(q => /Seize the Spotlight: choose fame or fortune \{Fame \| Fortune\}/.test(q)), H.asked);
  check('Seize (AI): op2 chose before you (turn order from op)', H.log(/chooses/).findIndex(l => /op2 chooses/.test(l)) < H.log(/chooses/).findIndex(l => /me chooses fame/.test(l)), H.log(/chooses/));
  check('Seize (AI): op controls your Hill Giant with haste; op2 keeps Memnite', H.bf('op').includes('Hill Giant') && !H.bf('me').length && H.bf('op2').join() === 'Memnite' && H.kws('op:Hill Giant').includes('haste'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Seize (AI): op drew 1, made 1 Treasure (op2\'s fortune); you got nothing', o.you.hand.length === hand0 + 1, [hand0, o.you.hand.length]);
  check('Seize (AI): one Treasure for op, none for you or op2', H.bf('op').filter(n => n === 'Treasure').length === 1 && !H.bf('me').includes('Treasure') && !H.bf('op2').includes('Treasure'), [H.bf('op'), H.bf('me'), H.bf('op2')]);
  check('Seize (AI): no gaps', H.skips().length === 0, H.skips());
  H.turn('op', {});
  check('Seize (AI): after op\'s turn ends, Hill Giant is yours again', H.bf('me').includes('Hill Giant') && !H.bf('op').includes('Hill Giant'), [H.bf('me'), H.bf('op')]);
});
row('Seize the Spotlight: the chooser of fame controls no creature: nothing taken, no gap', () => {
  const H = mk({ me: ['Seize the Spotlight', 'Grizzly Bears'], op: ['Hill Giant'], op2: ['Memnite'] }, { cards });
  H.G('op').pilot.chooseVote = () => 'fame'; H.G('op2').pilot.chooseVote = () => 'fame'; H.put('op2:Memnite');
  H.cast('me:Seize the Spotlight', { keepTurn: true });
  check('Seize (none): only op2\'s Memnite taken', H.bf('me').join() === 'Memnite' && !H.bf('op2').length, [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Seize (none): no gaps', H.skips().length === 0, H.skips());
});

// ── "Whenever players finish voting" ─────────────────────────────────────────────────────────────────────────────────────
console.log('Erestor of the Council, Grudge Keeper: "Whenever players finish voting" (cards.js votes_finished, effects.js voteAt); "each opponent who voted for a choice you (didn\'t) vote(d) for" (read/vote.js votedWith: read/create_token.js, read/lose_life.js oppIf, filter.js quantity)');
const voteTable = (seats, votes) => {
  const H = mk(seats, { cards });
  for (const [s, v] of Object.entries(votes)) if (s !== 'me') H.G(s).pilot.chooseVote = () => v;
  if (votes.me) H.ans.word = votes.me[0].toUpperCase() + votes.me.slice(1);
  return H;
};
row('Erestor (yours) + Grudge Keeper (op\'s); you cast Tyrant\'s Choice: you death, op death, op2 torture (WHO: op gets the Treasure, op2 loses 2, you scry 1 and draw)', () => {
  const H = voteTable({ me: ["Tyrant's Choice", 'Erestor of the Council', 'Grizzly Bears', 'Forest', 'Forest', 'Forest'], op: ['Grudge Keeper', 'Hill Giant'], op2: ['Memnite'] }, { me: 'death', op: 'death', op2: 'torture' });
  H.put('me:Erestor of the Council'); H.put('op:Grudge Keeper'); H.put('op2:Memnite');
  const g = H.G('me'), hand0 = g.you.hand.length;
  H.cast("me:Tyrant's Choice", { keepTurn: true });
  check('Erestor: the person voted (asked death or torture)', H.asked.some(q => /Tyrant's Choice: vote for death or torture \{Death \| Torture\}/.test(q)) && said(H, /me votes for death/), H.asked);
  check('Erestor and Grudge Keeper both triggered on the vote ending (Grudge Keeper was then sacrificed: it still resolves)', said(H, /Erestor of the Council triggers \(votes_finished\)/) && said(H, /Grudge Keeper triggers \(votes_finished\)/), H.log(/triggers/));
  check('Erestor: op (voted death with you) made a Treasure; you and op2 made none', H.bf('op').includes('Treasure') && !H.bf('me').includes('Treasure') && !H.bf('op2').includes('Treasure'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Erestor: scry 1 (op2 voted torture, which you did not)', said(H, /scry 1\b/) && !said(H, /scry 2\b/), H.log(/scry/));
  check('Erestor: you drew a card', g.you.hand.length === hand0 + 1, [hand0, g.you.hand.length]);
  check('Grudge Keeper: op2 (voted torture; op voted death) lost 2; you (death, as op) lost none', H.G('op2').you.life === 38 && g.you.life === 40 && H.G('op').you.life === 40, H.life());
  check('Erestor: no gaps', H.skips().length === 0, H.skips());
});
row('Erestor under op2; AI op casts Tyrant\'s Choice: op torture, you torture, op2 death (WHO: op and you voted against op2: op2 scries 2, no Treasure)', () => {
  const H = voteTable({ me: ['Grizzly Bears'], op: ["Tyrant's Choice", 'Hill Giant'], op2: ['Erestor of the Council', 'Forest', 'Forest', 'Forest'] }, { me: 'torture', op: 'torture', op2: 'death' });
  H.put('op2:Erestor of the Council');
  const h = H.G('op2'), hand0 = h.you.hand.length;
  H.cast("op:Tyrant's Choice");
  check('Erestor (op2): triggered', said(H, /Erestor of the Council triggers \(votes_finished\)/), H.log(/triggers/));
  check('Erestor (op2): no Treasure anywhere (no opponent voted death)', !['me', 'op', 'op2'].some(s => H.bf(s).includes('Treasure')), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Erestor (op2): op2 scried 2 and drew 1', said(H, /scry 2\b/) && h.you.hand.length === hand0 + 1, [H.log(/scry/), hand0, h.you.hand.length]);
  check('Erestor (op2): no gaps', H.skips().length === 0, H.skips());
});
row('Erestor: a choice round ("each opponent chooses", Seize the Spotlight) is not a vote: no trigger', () => {
  const H = voteTable({ me: ['Seize the Spotlight', 'Erestor of the Council'], op: ['Hill Giant'], op2: ['Memnite'] }, { op: 'fortune', op2: 'fortune' });
  H.put('me:Erestor of the Council');
  H.cast('me:Seize the Spotlight', { keepTurn: true });
  check('Seize: two fortunes made two Treasures', H.bf('me').filter(n => n === 'Treasure').length === 2, H.bf('me'));
  check('Erestor: did not trigger', !said(H, /Erestor of the Council triggers/), H.log(/triggers/));
});

row('Model of Unity (yours): you death, op death, op2 torture (WHO: you and op scry 2, op2 does not)', () => {
  const H = voteTable({ me: ["Tyrant's Choice", 'Model of Unity', 'Forest', 'Forest', 'Forest'], op: ['Hill Giant', 'Forest', 'Forest'], op2: ['Memnite', 'Forest', 'Forest'] }, { me: 'death', op: 'death', op2: 'torture' });
  H.put('me:Model of Unity'); H.put('op:Hill Giant'); H.put('op2:Memnite');
  H.cast("me:Tyrant's Choice", { keepTurn: true });
  check('Model: the person is asked whether to scry, then scries 2', H.asked.some(q => /^may: Model of Unity: .*may scry 2\?/.test(q)) && H.asked.some(q => /^scry: Scry 2\b/.test(q)), H.asked);
  const sc = H.log(/scry 2/);
  check('Model: two scries of 2 (you, op); op2 none', sc.length === 2 && sc.some(l => /^\[1\]/.test(l)) && sc.some(l => /^\[2\]/.test(l)) && !sc.some(l => /^\[3\]/.test(l)), sc);
  check('Model: no gaps', H.skips().length === 0, H.skips());
});
row('Model of Unity under op2 (AI); op casts Tyrant\'s Choice: op torture, you death, op2 death (WHO: op2 and you scry; op does not)', () => {
  const H = voteTable({ me: ['Grizzly Bears', 'Forest', 'Forest'], op: ["Tyrant's Choice", 'Hill Giant'], op2: ['Model of Unity', 'Forest', 'Forest'] }, { me: 'death', op: 'torture', op2: 'death' });
  H.put('op2:Model of Unity');
  H.cast("op:Tyrant's Choice");
  const sc = H.log(/scry 2/);
  check('Model (op2): op2 and you scried 2; op did not', sc.length === 2 && sc.some(l => /^\[1\]/.test(l)) && sc.some(l => /^\[3\]/.test(l)) && !sc.some(l => /^\[2\]/.test(l)), sc);
  check('Model (op2): the person chose their own scry', H.asked.some(q => /^scry: Scry 2\b/.test(q)), H.asked);
  check('Model (op2): no gaps', H.skips().length === 0, H.skips());
});

// ── Secret choice round: Prisoner's Dilemma ─────────────────────────────────────────────────────────────────────────────
console.log('Prisoner\'s Dilemma: "Each opponent secretly chooses silence or snitch, then the choices are revealed" (read/vote.js secret round, effects.js voteAt); "If each opponent chose X" (read/branch.js chose_all); "Otherwise" = neither (chose_else); "each opponent who chose silence" (read/damage.js opps_chose)');
const dilemma = (caster, votes) => {
  const seats = { me: ['Grizzly Bears'], op: ['Hill Giant'], op2: ['Memnite'] }; seats[caster] = ["Prisoner's Dilemma"];
  const H = voteTable(seats, votes);
  H.cast(caster + ":Prisoner's Dilemma", caster === 'me' ? { keepTurn: true } : {});
  return H;
};
row('Prisoner\'s Dilemma (you cast): op silence, op2 silence: 4 to each of them, not 4 + 12 (WHO: op, op2 -4; you 0)', () => {
  const H = dilemma('me', { op: 'silence', op2: 'silence' });
  check('PD: revealed together after both chose', H.log(/the choices are revealed|chooses/).join('|').indexOf('revealed') < H.log(/the choices are revealed|chooses/).join('|').indexOf('op chooses'), H.log(/revealed|chooses/));
  check('PD: op 36, op2 36, you 40', H.G('op').you.life === 36 && H.G('op2').you.life === 36 && H.G('me').you.life === 40, H.life());
  check('PD: no gaps', H.skips().length === 0, H.skips());
});
row('Prisoner\'s Dilemma (you cast): op snitch, op2 snitch: 8 to each of them (WHO: op, op2 -8)', () => {
  const H = dilemma('me', { op: 'snitch', op2: 'snitch' });
  check('PD: op 32, op2 32, you 40', H.G('op').you.life === 32 && H.G('op2').you.life === 32 && H.G('me').you.life === 40, H.life());
  check('PD: no gaps', H.skips().length === 0, H.skips());
});
row('Prisoner\'s Dilemma (you cast): op silence, op2 snitch: 12 to op only (WHO: op -12, op2 0)', () => {
  const H = dilemma('me', { op: 'silence', op2: 'snitch' });
  check('PD: op 28, op2 40, you 40', H.G('op').you.life === 28 && H.G('op2').you.life === 40 && H.G('me').you.life === 40, H.life());
  check('PD: no gaps', H.skips().length === 0, H.skips());
});
row('Prisoner\'s Dilemma (AI op casts): the person secretly chooses snitch, op2 silence: 12 to op2 only (WHO: op2 -12, you 0, op 0)', () => {
  const H = dilemma('op', { me: 'snitch', op2: 'silence' });
  check('PD (AI): the person is asked to choose secretly', H.asked.some(q => /Prisoner's Dilemma: secretly choose silence or snitch \{Silence \| Snitch\}/.test(q)), H.asked);
  check('PD (AI): op2 28, you 40, op 40', H.G('op2').you.life === 28 && H.G('me').you.life === 40 && H.G('op').you.life === 40, H.life());
  check('PD (AI): no gaps', H.skips().length === 0, H.skips());
});

// ── Expropriate: per-vote branches ───────────────────────────────────────────────────────────────────────────────────────
console.log('Expropriate: "Council\'s dilemma — Starting with you, each player votes for time or money" (read/repeat_for_each.js vote_wrap); "For each time vote, take an extra turn" (read/branch.js vote_each, read/extra_turn.js); "For each money vote, choose a permanent owned by the voter and gain control of it" (read/gain_control.js pick_voter)');
row('Expropriate (you cast): you time, op money, op2 money (WHO: you get 1 extra turn and take one of op\'s and one of op2\'s permanents)', () => {
  const H = voteTable({ me: ['Expropriate'], op: ['Hill Giant', 'Memnite'], op2: ['Raging Goblin'] }, { me: 'time', op: 'money', op2: 'money' });
  H.put('op:Hill Giant'); H.put('op:Memnite'); H.put('op2:Raging Goblin');
  H.ans.targets = 'Memnite';
  const g = H.G('me'), x0 = g.you.extraTurns || 0;
  H.cast('me:Expropriate', { keepTurn: true });
  check('Expropriate: the person voted (time or money)', H.asked.some(q => /Expropriate: vote for time or money \{Time \| Money\}/.test(q)) && said(H, /me votes for time/), H.asked);
  check('Expropriate: one extra turn for you; none for op or op2', (g.you.extraTurns || 0) === x0 + 1 && !(H.G('op').you.extraTurns > 0) && !(H.G('op2').you.extraTurns > 0), [g.you.extraTurns, H.G('op').you.extraTurns, H.G('op2').you.extraTurns]);
  check('Expropriate: you chose op\'s Memnite (asked among op\'s permanents) and took op2\'s Raging Goblin', H.asked.some(q => /choose .* to gain control of \[Hill Giant, Memnite\]/.test(q)) && H.bf('me').includes('Memnite') && H.bf('me').includes('Raging Goblin'), [H.asked, H.bf('me')]);
  check('Expropriate: op keeps Hill Giant; op2 has nothing', H.bf('op').join() === 'Hill Giant' && !H.bf('op2').length, [H.bf('op'), H.bf('op2')]);
  check('Expropriate: exiled, not in the graveyard', H.z('me', 'exile').includes('Expropriate') && !H.z('me', 'graveyard').includes('Expropriate'), [H.z('me', 'exile'), H.z('me', 'graveyard')]);
  check('Expropriate: no gaps', H.skips().length === 0, H.skips());
});
row('Expropriate (AI op casts): op time, you money, op2 time (WHO: op gets 2 extra turns and one of your permanents; op2 keeps its)', () => {
  const H = voteTable({ me: ['Hill Giant'], op: ['Expropriate'], op2: ['Raging Goblin'] }, { op: 'time', me: 'money', op2: 'time' });
  H.put('me:Hill Giant'); H.put('op2:Raging Goblin');
  const o = H.G('op'), x0 = o.you.extraTurns || 0;
  H.cast('op:Expropriate');
  check('Expropriate (AI): the person voted money', said(H, /me votes for money/), H.log(/votes/));
  check('Expropriate (AI): op has 2 extra turns; you and op2 none', (o.you.extraTurns || 0) === x0 + 2 && !(H.G('me').you.extraTurns > 0) && !(H.G('op2').you.extraTurns > 0), [o.you.extraTurns, H.G('me').you.extraTurns]);
  check('Expropriate (AI): op controls your Hill Giant; op2 keeps Raging Goblin', H.bf('op').includes('Hill Giant') && !H.bf('me').includes('Hill Giant') && H.bf('op2').includes('Raging Goblin'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Expropriate (AI): no gaps', H.skips().length === 0, H.skips());
});
row('Expropriate: the caster\'s own money vote: a permanent you own already yours stays; op\'s money vote: one of op\'s', () => {
  const H = voteTable({ me: ['Expropriate', 'Grizzly Bears'], op: ['Hill Giant'], op2: ['Raging Goblin'] }, { me: 'money', op: 'money', op2: 'time' });
  H.put('me:Grizzly Bears'); H.put('op:Hill Giant'); H.put('op2:Raging Goblin');
  H.cast('me:Expropriate', { keepTurn: true });
  check('Expropriate (own vote): Grizzly Bears still yours; Hill Giant taken; op2 keeps Raging Goblin; 1 extra turn', H.bf('me').includes('Grizzly Bears') && H.bf('me').includes('Hill Giant') && H.bf('op2').includes('Raging Goblin') && H.G('me').you.extraTurns === 1, [H.bf('me'), H.bf('op'), H.bf('op2'), H.G('me').you.extraTurns]);
  check('Expropriate (own vote): no gaps', H.skips().length === 0, H.skips());
});

// ── Secret bids: Wheel of Misfortune ─────────────────────────────────────────────────────────────────────────────────────
console.log('Wheel of Misfortune: "Each player secretly chooses a number 0 or greater, then all players reveal those numbers" (read/reveal.js bid, effects.js bidOp, pilot.chooseBid / human.js); damage equal to the highest number to each player who chose it (filter.js quantity, read/damage.js bid_high); "each player who didn\'t choose the lowest number discards their hand, then draws seven" (read/repeat_for_each.js bid_seats)');
const wheel = (caster, bids) => {
  const seats = { me: ['Grizzly Bears', 'Hill Giant'], op: ['Hill Giant', 'Memnite'], op2: ['Memnite', 'Shock'] }; seats[caster] = ['Wheel of Misfortune'].concat(seats[caster]);
  const H = mk(seats, { cards });
  for (const [k, v] of Object.entries(bids)) if (k === 'me') H.ans.secret_number = v; else H.G(k).pilot.chooseBid = () => v;
  H.put('me:Hill Giant', 'hand'); H.put('op:Memnite', 'hand'); H.put('op2:Shock', 'hand');
  H.cast(caster + ':Wheel of Misfortune', caster === 'me' ? { keepTurn: true } : {});
  return H;
};
row('Wheel of Misfortune (you cast): you 3, op 0, op2 3 (WHO: you and op2 take 3 and wheel; op keeps its hand and life)', () => {
  const H = wheel('me', { me: 3, op: 0, op2: 3 });
  check('Wheel: the person is asked for a secret number', H.asked.some(q => /^secret_number: Wheel of Misfortune: secretly choose a number 0 or greater/.test(q)), H.asked);
  check('Wheel: revealed together', said(H, /the numbers are revealed: me 3, op 0, op2 3 \(highest 3, lowest 0\)/), H.log(/revealed/));
  check('Wheel: you 37, op2 37, op 40', H.G('me').you.life === 37 && H.G('op2').you.life === 37 && H.G('op').you.life === 40, H.life());
  check('Wheel: you and op2 discarded their hands (Hill Giant, Shock) and hold seven', H.z('me', 'graveyard').includes('Hill Giant') && H.z('op2', 'graveyard').includes('Shock') && H.G('me').you.hand.length === 7 && H.G('op2').you.hand.length === 7, [H.z('me', 'graveyard'), H.z('op2', 'graveyard'), H.G('me').you.hand.length, H.G('op2').you.hand.length]);
  check('Wheel: op (lowest) kept Memnite in hand, drew nothing', H.G('op').you.hand.length === 1 && H.G('op').you.hand[0].def.name === 'Memnite' && !H.z('op', 'graveyard').length, [H.G('op').you.hand.map(c => c.def.name), H.z('op', 'graveyard')]);
  check('Wheel: no gaps', H.skips().length === 0, H.skips());
});
row('Wheel of Misfortune (AI op casts): you 0, op 2, op2 5 (WHO: op2 takes 5; op and op2 wheel; you keep your hand)', () => {
  const H = wheel('op', { me: 0, op: 2, op2: 5 });
  check('Wheel (AI): the person is asked', H.asked.some(q => /^secret_number: Wheel of Misfortune/.test(q)), H.asked);
  check('Wheel (AI): op2 35; you 40; op 40', H.G('op2').you.life === 35 && H.G('me').you.life === 40 && H.G('op').you.life === 40, H.life());
  check('Wheel (AI): op and op2 hold seven; you keep Hill Giant', H.G('op').you.hand.length === 7 && H.G('op2').you.hand.length === 7 && H.G('me').you.hand.length === 1, [H.G('me').you.hand.length, H.G('op').you.hand.length, H.G('op2').you.hand.length]);
  check('Wheel (AI): no gaps', H.skips().length === 0, H.skips());
});
row('Wheel of Misfortune: everyone 0: no damage, no one wheels', () => {
  const H = wheel('me', { me: 0, op: 0, op2: 0 });
  check('Wheel (all 0): life and hands unchanged', H.G('me').you.life === 40 && H.G('op').you.life === 40 && H.G('op2').you.life === 40 && H.G('me').you.hand.length === 1 && H.G('op').you.hand.length === 1 && H.G('op2').you.hand.length === 1, [H.life()]);
  check('Wheel (all 0): no gaps', H.skips().length === 0, H.skips());
});
row('Wheel of Misfortune: AI pilots bid (the AI\'s own choice) and the rules still hold', () => {
  const H = mk({ me: ['Grizzly Bears'], op: ['Wheel of Misfortune', 'Hill Giant'], op2: ['Memnite'] }, { cards, ai: true });
  H.cast('op:Wheel of Misfortune');
  const rv = H.log(/revealed/).join(' '), b = {}; for (const k of ['me', 'op', 'op2']) { const x = new RegExp('[:,] ' + k + ' (\\d+)').exec(rv); if (x) b[k] = +x[1]; }
  const m = Object.keys(b).length === 3;
  check('Wheel (AI bids): revealed', m, rv);
  if (m) { const hi = Math.max(b.me, b.op, b.op2);
    check('Wheel (AI bids): each highest bidder lost that much, the others nothing', ['me', 'op', 'op2'].every(k => H.G(k).you.life === 40 - (b[k] === hi ? hi : 0)), [b, H.life()]); }
  check('Wheel (AI bids): no gaps', H.skips().length === 0, H.skips());
});

// ── Another player handles your cards: Sauron's Ransom ──────────────────────────────────────────────────────────────────
console.log('Sauron\'s Ransom: "Choose an opponent. They look at the top four cards of your library and separate them into a face-down pile and a face-up pile. Put one pile into your hand and the other into your graveyard." (read/reveal.js piles_down, effects.js downPiles; pilot.chooseSeparatePiles \'facedown\', choosePile \'hand_facedown\')');
const onTop = (H, seat, names) => { const lib = H.G(seat).you.library; for (const n of names.slice().reverse()) { const i = lib.findIndex(c => c.def.name === n); if (i >= 0) lib.unshift(lib.splice(i, 1)[0]); } };
const ransomCards = ['Hill Giant', 'Memnite', 'Shock', 'Lightning Bolt'];
row('Sauron\'s Ransom (you cast): you choose op2; op2 puts Hill Giant + Shock face down; you take the face-up pile (WHO: op2 separates, op untouched)', () => {
  const H = mk({ me: ["Sauron's Ransom"].concat(ransomCards), op: ['Grizzly Bears'], op2: ['Raging Goblin'] }, { cards });
  onTop(H, 'me', ransomCards);
  H.ans.targets = 'player:' + H.G('op2').seat; H.ans.pile = 1;
  let sepBy = null; H.G('op2').pilot.chooseSeparatePiles = (h, cs, forG, src, how) => { sepBy = [h, how]; return cs.filter(c => ['Hill Giant', 'Shock'].includes(c.def.name)); };
  H.G('op').pilot.chooseSeparatePiles = () => { sepBy = ['op']; return []; };
  H.cast("me:Sauron's Ransom", { keepTurn: true });
  check('Ransom: the person chose the opponent (op or op2)', H.asked.some(q => /Sauron's Ransom: choose an opponent \{op \| op2\}/.test(q)), H.asked);
  check('Ransom: op2 separated, face down first', sepBy && sepBy[0] === H.G('op2') && sepBy[1] === 'facedown', sepBy && [sepBy[0] && sepBy[0].name, sepBy[1]]);
  check('Ransom: the pile choice hides the face-down cards', H.asked.some(q => /Pile 1: 2 face-down cards \| Pile 2: Memnite, Lightning Bolt/.test(q)) && !H.asked.some(q => /Pile 1: Hill Giant/.test(q)), H.asked);
  const hand = H.G('me').you.hand.map(c => c.def.name).sort(), gy = H.z('me', 'graveyard');
  check('Ransom: Memnite and Lightning Bolt to your hand; Hill Giant and Shock to your graveyard', hand.join() === 'Lightning Bolt,Memnite' && gy.includes('Hill Giant') && gy.includes('Shock'), [hand, gy]);
  check('Ransom: the Ring tempts you', said(H, /the Ring tempts you/), H.log(/Ring/));
  check('Ransom: no gaps', H.skips().length === 0, H.skips());
});
row('Sauron\'s Ransom (AI op casts, chooses you): the person separates (Shock face down); op takes one pile, the other to op\'s graveyard', () => {
  const H = mk({ me: ['Grizzly Bears'], op: ["Sauron's Ransom"].concat(ransomCards), op2: ['Raging Goblin'] }, { cards });
  onTop(H, 'op', ransomCards);
  H.G('op').pilot.chooseNamedOpp = (g, ps) => ps.find(p => p.game === H.G('me'));
  H.ans.pile = ['Shock'];
  H.cast("op:Sauron's Ransom");
  check('Ransom (AI): the person was asked to make the face-down pile', H.asked.some(q => /separate these cards into two piles for op: choose the cards of the face-down pile/.test(q)), H.asked);
  const hand = H.G('op').you.hand.map(c => c.def.name).sort(), gy = H.z('op', 'graveyard').filter(n => n !== "Sauron's Ransom").sort();
  const ok = (hand.join() === 'Shock' && gy.join() === 'Hill Giant,Lightning Bolt,Memnite') || (hand.join() === 'Hill Giant,Lightning Bolt,Memnite' && gy.join() === 'Shock');
  check('Ransom (AI): op holds one pile, the other is in op\'s graveyard; yours untouched', ok && !H.z('me', 'graveyard').length, [hand, gy, H.z('me', 'graveyard')]);
  check('Ransom (AI): no gaps', H.skips().length === 0, H.skips());
});

// ── Other players' commanders: Tevesh Szat, Doom of Fools ──────────────────────────────────────────────────────────────
console.log('Tevesh Szat, Doom of Fools: "−10: Gain control of all commanders. Put all commanders from the command zone onto the battlefield under your control." (read/gain_control.js all_commanders, read/play_from_zone.js commanders_in); "+1: … draw another card if the sacrificed permanent was a commander" (read/branch.js sac_commander)');
const tevesh = (owner, loyalty, extra) => {
  const seats = { me: ['Hill Giant'], op: ['Hill Giant'], op2: ['Memnite'] }; seats[owner] = ['Tevesh Szat, Doom of Fools'].concat(extra || []);
  const H = mk(seats, { cards });
  const T = H.put(owner + ':Tevesh Szat, Doom of Fools'); T.counters = Object.assign({}, T.counters, { loyalty });
  return { H, T, act: k => { const g = H.G(owner), rec = T.def.loyaltyAbilities.find(r => r.loyalty === k); const was = H.t.active; H.t.active = g; g.activateLoyalty(T, rec); H.settle(); H.t.active = was; } };
};
row('Tevesh −10 (yours): op\'s commander on the battlefield is taken; op2\'s and yours come from the command zone (WHO: all three commanders yours to control, each still its owner\'s card)', () => {
  const { H, act } = tevesh('me', 10);
  H.put('op:Grizzly Bears');
  act(-10);
  const mine = H.G('me').bf.filter(o => o.def.name === 'Grizzly Bears');
  check('Tevesh −10: three commanders on your battlefield; none on op\'s or op2\'s; every command zone empty', mine.length === 3 && !H.bf('op').includes('Grizzly Bears') && !H.bf('op2').length && ['me', 'op', 'op2'].every(s => !H.z(s, 'command').length), [H.bf('me'), H.bf('op'), H.bf('op2'), ['me', 'op', 'op2'].map(s => H.z(s, 'command'))]);
  const owners = mine.map(o => seatOf(H, H.G('me').ownerSeat(o))).sort();
  check('Tevesh −10: owners me, op, op2', owners.join() === 'me,op,op2', owners);
  check('Tevesh −10: no gaps', H.skips().length === 0, H.skips());
});
row('Tevesh −10 (AI op): op takes your commander from your battlefield and op2\'s from its command zone', () => {
  const { H, act } = tevesh('op', 10);
  H.put('me:Grizzly Bears');
  act(-10);
  check('Tevesh −10 (AI): op controls three commanders; you and op2 none', H.G('op').bf.filter(o => o.def.name === 'Grizzly Bears').length === 3 && !H.bf('me').includes('Grizzly Bears') && !H.bf('op2').includes('Grizzly Bears'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('Tevesh −10 (AI): no gaps', H.skips().length === 0, H.skips());
});
for (const [sac, n] of [['Grizzly Bears', 3], ['Memnite', 2]]) row(`Tevesh +1 (person): sacrifice ${sac} (${sac === 'Grizzly Bears' ? 'your commander' : 'not a commander'}): draw ${n}`, () => {
  const { H, act } = tevesh('me', 3, ['Memnite', 'Forest', 'Forest', 'Forest', 'Forest']);
  H.put('me:Grizzly Bears'); H.put('me:Memnite'); H.ans.sacrifice = sac; H.ans.may = true;
  const g = H.G('me'), h0 = g.you.hand.length;
  act(1);
  check(`Tevesh +1: asked may, then which to sacrifice`, H.asked.some(q => /^may: Tevesh Szat, Doom of Fools: you may sacrifice another creature or planeswalker\?/.test(q)) && H.asked.some(q => /^sacrifice: .*\[Grizzly Bears, Memnite\]/.test(q)), H.asked);
  check(`Tevesh +1: drew ${n}`, g.you.hand.length - h0 === n, g.you.hand.length - h0);
  check('Tevesh +1: no gaps', H.skips().length === 0, H.skips());
});

// ── Controlling another player's search: Opposition Agent ─────────────────────────────────────────────────────────────────
console.log('Opposition Agent: "You control your opponents while they\'re searching their libraries … they exile each card they find. You may play those cards … spend mana as though it were mana of any color" (read/gain_control.js searchAgent; effects.js search_library, Game#borrow, grant)');
row('Opposition Agent (yours): op casts Demonic Tutor: you choose from op\'s library; Llanowar Elves exiled to you; you cast it with red (WHO: op gets nothing, op2 untouched)', () => {
  const H = mk({ me: ['Opposition Agent'], op: ['Demonic Tutor', 'Llanowar Elves', 'Hill Giant'], op2: ['Memnite'] }, { cards });
  H.put('me:Opposition Agent'); H.ans.search = ['Llanowar Elves'];
  H.cast('op:Demonic Tutor');
  check('Agent: the person chose the card from op\'s library (into exile)', H.asked.some(q => /^search: Demonic Tutor: search op's library: choose 1 card to put into exile \[/.test(q)), H.asked);
  const g = H.G('me'), x = g.you.exile.find(o => o.def.name === 'Llanowar Elves');
  check('Agent: Llanowar Elves exiled for you (op\'s card); op\'s hand got nothing', !!x && g.ownerSeat(x) === H.G('op') && !H.G('op').you.hand.some(c => c.def.name === 'Llanowar Elves'), [H.z('me', 'exile'), H.G('op').you.hand.map(c => c.def.name)]);
  check('Agent: you may play it, mana of any colour', !!x && g.exilePlayable(x) && x.anyMana === true, x && [g.exilePlayable(x), x.anyMana]);
  check('Agent: op2 has no such permission (nothing in its exile)', !H.z('op2', 'exile').length, H.z('op2', 'exile'));
  H.t.active = g; g.phase = 'main1'; g.you.pool.push('R');
  const info = x && g.castable(x, 'exile'); if (info) { g.cast(x, info); H.settle(); }
  const el = g.bf.find(o => o.def.name === 'Llanowar Elves');
  check('Agent: cast with {R}: Llanowar Elves on your battlefield, still op\'s card', !!el && g.ownerSeat(el) === H.G('op'), [H.bf('me')]);
  check('Agent: no gaps', H.skips().length === 0, H.skips());
});
row('Opposition Agent (AI op\'s): you cast Rampant Growth: op chooses, the land is exiled to op; you get no land (WHO: op may play it, op2 may not)', () => {
  const H = mk({ me: ['Rampant Growth'], op: ['Opposition Agent'], op2: ['Memnite'] }, { cards });
  H.put('op:Opposition Agent');
  const bf0 = H.bf('me').length;
  H.cast('me:Rampant Growth', { keepTurn: true });
  check('Agent (AI): the person was not asked to choose (op controls the search)', !H.asked.some(q => /^search:/.test(q)), H.asked);
  const o = H.G('op'), x = o.you.exile.find(c => c.def.isLand);
  check('Agent (AI): a basic land of yours exiled for op, playable by op', !!x && o.ownerSeat(x) === H.G('me') && o.exilePlayable(x), [H.z('op', 'exile')]);
  check('Agent (AI): no land entered your battlefield', H.bf('me').length === bf0, H.bf('me'));
  check('Agent (AI): op2 nothing', !H.z('op2', 'exile').length, H.z('op2', 'exile'));
  check('Agent (AI): no gaps', H.skips().length === 0, H.skips());
});
row('Opposition Agent: its controller\'s own search is untouched (Demonic Tutor to your hand)', () => {
  const H = mk({ me: ['Opposition Agent', 'Demonic Tutor', 'Llanowar Elves'], op: ['Hill Giant'], op2: ['Memnite'] }, { cards });
  H.put('me:Opposition Agent'); H.ans.search = ['Llanowar Elves'];
  H.cast('me:Demonic Tutor', { keepTurn: true });
  check('Agent (own search): Llanowar Elves in your hand, nothing exiled', H.G('me').you.hand.some(c => c.def.name === 'Llanowar Elves') && !H.z('me', 'exile').length, [H.G('me').you.hand.map(c => c.def.name), H.z('me', 'exile')]);
  check('Agent (own search): no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
