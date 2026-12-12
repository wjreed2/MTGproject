#!/usr/bin/env node
'use strict';
// T110: turn tallies kept per seat per turn (Game#turnLog, keyed by the table's turn, so every seat's turn starts fresh) and
// read by rule in read/amount.js turnTally:
//   sac        "permanents you've sacrificed this turn" (Game#sacrifice: the player who controlled it); "permanent sacrificed
//              this turn" with no "you" = anyone's
//   sacTypes   "card type among permanents you've sacrificed this turn"
//   left       "creatures that left the battlefield under your control this turn"
//   p11put     "+1/+1 counters you've put on creatures under your control this turn" (Game#putCounters: by = the player putting them)
//   descended  "the number of times you descended this turn" (a permanent card put into your graveyard from anywhere)
//   gyBf       "artifacts that were put into graveyards from the battlefield this turn" (any player's, tokens too)
//   died       "<type> that died under your control this turn" filed as a typed count (Body Count)
// Every row has three seats (me, op, op2) and asserts which seat's actions counted and that the others' did not.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t110-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const count = (H, seat, name) => H.G(seat).bf.filter(o => o.def.name === name).length;
const row = (label, decks, body, opts) => {
  let H;
  // allow: gaps the row expects, exactly (Game#audit's own record of a printed keyword the row does not test)
  try { H = mk(decks, Object.assign({ ai: true, cards }, opts || {})); body(H, (l, ok, d) => check(label + ': ' + l, ok, d)); const sk = H.skips().filter(x => !((opts && opts.allow) || []).includes(x)); check(label + ': no gaps', sk.length === 0, sk); }
  catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 4).join(' ')); }
};
const sac = (H, s) => { const { g, o } = H.ref(s); g.sacrifice(o); H.settle(); };
const die = (H, s) => { const { g, o } = H.ref(s); g.move(o, 'graveyard'); H.settle(); };
const millTo = (H, s) => H.put(s, 'graveyard');
const ctr = (H, s, by, n) => { const { g, o } = H.ref(s); g.addCounter(o, '+1/+1', n, { by: H.G(by) }); H.settle(); };
// the mana a spell costs now on a seat (Game#castable with exactly n generic-able mana in the pool)
const castableWith = (H, s, pool) => { const g = H.G(s.split(':')[0]), o = H.find(s, ['hand']); const was = H.t.active; H.t.active = g; g.phase = 'main1'; for (const m of pool) g.you.pool.push(m); const ok = !!g.castable(o, 'hand'); g.you.pool.length = 0; H.t.active = was; return ok; };

// ---- p11put: Iridescent Hornbeetle ----
row('Iridescent Hornbeetle — counters I put on my creatures this turn count; an opponent\'s counter on my creature and mine on an opponent\'s do not', { me: ['Iridescent Hornbeetle', 'Hill Giant'], op: ['Elite Vanguard'], op2: ['Iridescent Hornbeetle'] }, (H, c) => {
  H.put('me:Iridescent Hornbeetle'); H.put('me:Hill Giant'); H.put('op:Elite Vanguard'); H.put('op2:Iridescent Hornbeetle');
  H.turn('me', { main1: () => { ctr(H, 'me:Hill Giant', 'me', 2); ctr(H, 'me:Hill Giant', 'op', 1); ctr(H, 'op:Elite Vanguard', 'me', 3); } });
  c('me makes 2 Insects', count(H, 'me', 'Insect') === 2, count(H, 'me', 'Insect'));
  c('op makes none', count(H, 'op', 'Insect') === 0); c('op2 (not its end step) makes none', count(H, 'op2', 'Insect') === 0);
});
row('Iridescent Hornbeetle — counters put on an earlier turn (op\'s) do not count on my turn; op2\'s Hornbeetle counts op2\'s own on op2\'s turn', { me: ['Iridescent Hornbeetle', 'Hill Giant'], op: [], op2: ['Iridescent Hornbeetle', 'Elite Vanguard'] }, (H, c) => {
  H.put('me:Iridescent Hornbeetle'); H.put('me:Hill Giant'); H.put('op2:Iridescent Hornbeetle'); H.put('op2:Elite Vanguard');
  H.turn('op', { main1: () => ctr(H, 'me:Hill Giant', 'me', 2) });
  H.turn('me', {});
  c('me makes none (the counters were last turn)', count(H, 'me', 'Insect') === 0, count(H, 'me', 'Insect'));
  H.turn('op2', { main1: () => { ctr(H, 'op2:Elite Vanguard', 'op2', 1); ctr(H, 'me:Hill Giant', 'op2', 4); } });
  c('op2 makes 1', count(H, 'op2', 'Insect') === 1, count(H, 'op2', 'Insect')); c('me still none', count(H, 'me', 'Insect') === 0);
});

// ---- descended: The Mycotyrant ----
row('The Mycotyrant — permanent cards into my graveyard count (milled land, my creature dying); a token, an instant card and an opponent\'s permanent card do not', { me: ['The Mycotyrant', 'Hill Giant', 'Lightning Bolt', 'Sol Ring'], op: ['Elite Vanguard'], op2: [] }, (H, c) => {
  H.put('me:The Mycotyrant'); H.put('me:Hill Giant'); H.put('op:Elite Vanguard');
  H.turn('me', { main1: () => { millTo(H, 'me:Sol Ring'); die(H, 'me:Hill Giant'); millTo(H, 'me:Lightning Bolt'); die(H, 'op:Elite Vanguard'); const g = H.G('me'); const tok = g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Insect', types: 'Creature — Insect', pt: '1/1', colors: ['G'] }), {}); if (tok) die(H, 'me:Insect'); } });
  c('me makes 2 Fungus', count(H, 'me', 'Fungus') === 2, count(H, 'me', 'Fungus')); c('op makes none', count(H, 'op', 'Fungus') === 0); c('op2 makes none', count(H, 'op2', 'Fungus') === 0);
});
row('The Mycotyrant — descending on op\'s turn does not count on my next turn', { me: ['The Mycotyrant', 'Sol Ring'], op: [], op2: [] }, (H, c) => {
  H.put('me:The Mycotyrant');
  H.turn('op', { main1: () => millTo(H, 'me:Sol Ring') });
  H.turn('me', {});
  c('me makes none', count(H, 'me', 'Fungus') === 0, count(H, 'me', 'Fungus'));
});

// ---- sac: Obsessive Pursuit, Pyre-Sledge Arsonist, The Balrog ----
row('Obsessive Pursuit — X = permanents I sacrificed this turn (2: no lifelink); op\'s sacrifice this turn does not count', { me: ['Obsessive Pursuit', 'Hill Giant', 'Sol Ring', 'Ornithopter'], op: ['Treasure Map'], op2: ['Elite Vanguard'] }, (H, c) => {
  H.put('me:Obsessive Pursuit'); H.put('me:Hill Giant'); H.put('me:Sol Ring'); H.put('me:Ornithopter'); H.put('op:Treasure Map');
  H.turn('me', { main1: () => { sac(H, 'me:Sol Ring'); sac(H, 'me:Ornithopter'); sac(H, 'op:Treasure Map'); }, attack: [['me:Hill Giant', 'op']] });
  c('Hill Giant has 2 counters', H.ctr('me:Hill Giant') === 2, H.ctr('me:Hill Giant'));
  c('no lifelink (X is 2): op took 5, me gained nothing', H.G('op').you.life === 35 && H.G('me').you.life <= 40, H.life());
});
row('Obsessive Pursuit — 3 sacrificed (one a Clue it made): 3 counters and lifelink', { me: ['Obsessive Pursuit', 'Hill Giant', 'Sol Ring', 'Ornithopter'], op: [], op2: [] }, (H, c) => {
  H.put('me:Hill Giant'); H.put('me:Sol Ring'); H.put('me:Ornithopter'); H.put('me:Obsessive Pursuit');
  const life0 = H.G('me').you.life;
  H.turn('me', { main1: () => { const clue = H.G('me').bf.find(o => o.def.name === 'Clue'); if (clue) { H.G('me').sacrifice(clue); H.settle(); } sac(H, 'me:Sol Ring'); sac(H, 'me:Ornithopter'); }, attack: [['me:Hill Giant', 'op2']] });
  c('Hill Giant has 3 counters', H.ctr('me:Hill Giant') === 3, H.ctr('me:Hill Giant'));
  c('lifelink: me gained 6 (upkeep loss aside)', H.G('me').you.life - life0 >= 5, [life0, H.life()]); c('op2 took 6', H.G('op2').you.life === 34, H.life());
});
row('Obsessive Pursuit — permanents sacrificed on op\'s turn do not count on my turn', { me: ['Obsessive Pursuit', 'Hill Giant', 'Sol Ring'], op: [], op2: [] }, (H, c) => {
  H.put('me:Hill Giant'); H.put('me:Sol Ring'); H.put('me:Obsessive Pursuit');
  H.turn('op', { main1: () => { sac(H, 'me:Sol Ring'); const clue = H.G('me').bf.find(o => o.def.name === 'Clue'); if (clue) { H.G('me').sacrifice(clue); H.settle(); } } });
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  c('Hill Giant has no counters', H.ctr('me:Hill Giant') === 0, H.ctr('me:Hill Giant'));
});
row('Pyre-Sledge Arsonist — X = permanents I sacrificed this turn (2); op2\'s sacrifice does not count', { me: ['Pyre-Sledge Arsonist', 'Sol Ring', 'Ornithopter'], op: [], op2: ['Treasure Map'] }, (H, c) => {
  H.put('me:Pyre-Sledge Arsonist'); H.put('me:Sol Ring'); H.put('me:Ornithopter'); H.put('op2:Treasure Map');
  sac(H, 'me:Sol Ring'); sac(H, 'me:Ornithopter'); sac(H, 'op2:Treasure Map');
  H.activate('me:Pyre-Sledge Arsonist', 0, { aim: 'player:op', pool: ['C'] });
  c('op takes 2', H.G('op').you.life === 38, H.life()); c('op2 untouched', H.G('op2').you.life === 40, H.life());
});
row('Pyre-Sledge Arsonist — op\'s Arsonist, activated on my turn, counts op\'s own sacrifices this turn (1), not mine (2)', { me: ['Sol Ring', 'Ornithopter'], op: ['Pyre-Sledge Arsonist', 'Treasure Map'], op2: [] }, (H, c) => {
  H.put('op:Pyre-Sledge Arsonist'); H.put('op:Treasure Map'); H.put('me:Sol Ring'); H.put('me:Ornithopter');
  sac(H, 'me:Sol Ring'); sac(H, 'me:Ornithopter'); sac(H, 'op:Treasure Map');
  H.activate('op:Pyre-Sledge Arsonist', 0, { aim: 'player:op2', pool: ['C'], keepTurn: true });   // on my turn (the sacrifices' turn): op's own tally of this turn
  c('op2 takes 1', H.G('op2').you.life === 39, H.life()); c('me untouched', H.G('me').you.life === 40, H.life());
});
row('The Balrog, Durin\'s Bane — {1} less for each permanent sacrificed this turn by any player (me, op, op2: 3)', { me: ['The Balrog, Durin\'s Bane', 'Darksteel Citadel'], op: ['Treasure Map'], op2: ['Ornithopter'] }, (H, c) => {
  H.put('me:Darksteel Citadel'); H.put('op:Treasure Map'); H.put('op2:Ornithopter'); H.put('me:The Balrog, Durin\'s Bane', 'hand');
  const cost = H.find('me:The Balrog, Durin\'s Bane', ['hand']).def.mv;
  c('not castable for 2 less before any sacrifice', !castableWith(H, 'me:The Balrog, Durin\'s Bane', ['B', 'R'].concat(Array(Math.max(0, cost - 4)).fill('C'))));
  sac(H, 'me:Darksteel Citadel'); sac(H, 'op:Treasure Map'); sac(H, 'op2:Ornithopter');
  c('castable for 3 less', castableWith(H, 'me:The Balrog, Durin\'s Bane', ['B', 'R'].concat(Array(Math.max(0, cost - 5)).fill('C'))), cost);
  c('not castable for 4 less', !castableWith(H, 'me:The Balrog, Durin\'s Bane', ['B', 'R'].concat(Array(Math.max(0, cost - 6)).fill('C'))));
});
row('Korvold, Gleeful Glutton — {1} less for each card type among permanents I sacrificed (artifact creature + artifact: 2); op\'s land sacrifice does not count', { me: ['Korvold, Gleeful Glutton', 'Ornithopter', 'Sol Ring'], op: ['Darksteel Citadel'], op2: [] }, (H, c) => {
  H.put('me:Ornithopter'); H.put('me:Sol Ring'); H.put('op:Darksteel Citadel'); H.put('me:Korvold, Gleeful Glutton', 'hand');
  const cost = H.find('me:Korvold, Gleeful Glutton', ['hand']).def.mv;   // {4}{B}{R}{G}
  sac(H, 'me:Ornithopter'); sac(H, 'me:Sol Ring'); sac(H, 'op:Darksteel Citadel');
  c('castable for 2 less', castableWith(H, 'me:Korvold, Gleeful Glutton', ['B', 'R', 'G'].concat(Array(cost - 5).fill('C'))), cost);
  c('not castable for 3 less', !castableWith(H, 'me:Korvold, Gleeful Glutton', ['B', 'R', 'G'].concat(Array(cost - 6).fill('C'))));
});

// ---- left: Kutzil's Flanker ----
row('Kutzil\'s Flanker — a counter for each creature that left the battlefield under my control this turn (died + bounced: 2); my land and op\'s creature do not count', { me: ['Kutzil\'s Flanker', 'Hill Giant', 'Elite Vanguard', 'Darksteel Citadel'], op: ['Llanowar Elves'], op2: [] }, (H, c) => {
  H.put('me:Hill Giant'); H.put('me:Elite Vanguard'); H.put('me:Darksteel Citadel'); H.put('op:Llanowar Elves');
  die(H, 'me:Hill Giant'); { const { g, o } = H.ref('me:Elite Vanguard'); g.move(o, 'hand'); H.settle(); } { const { g, o } = H.ref('me:Darksteel Citadel'); g.move(o, 'graveyard'); H.settle(); } die(H, 'op:Llanowar Elves');
  H.cast('me:Kutzil\'s Flanker', { modes: [0] });
  c('Flanker has 2 counters', H.ctr('me:Kutzil\'s Flanker') === 2, H.ctr('me:Kutzil\'s Flanker'));
});
row('Kutzil\'s Flanker — person: chooses the first mode; op\'s creatures that left do not count (0 counters)', { me: ['Kutzil\'s Flanker'], op: ['Llanowar Elves', 'Hill Giant'], op2: [] }, (H, c) => {
  H.put('op:Llanowar Elves'); H.put('op:Hill Giant');
  die(H, 'op:Llanowar Elves'); { const { g, o } = H.ref('op:Hill Giant'); g.move(o, 'hand'); H.settle(); }
  H.ans.modes = [0];
  H.cast('me:Kutzil\'s Flanker');
  c('Flanker has no counters', H.ctr('me:Kutzil\'s Flanker') === 0, H.ctr('me:Kutzil\'s Flanker'));
  c('me life unchanged (not the life mode)', H.G('me').you.life === 40, H.life());
}, { ai: false });

// ---- died (typed count): Body Count ----
row('Body Count — draws one for each creature that died under my control this turn (2); op\'s creature that died does not count', { me: ['Body Count', 'Hill Giant', 'Elite Vanguard'], op: ['Llanowar Elves'], op2: [] }, (H, c) => {
  H.put('me:Hill Giant'); H.put('me:Elite Vanguard'); H.put('op:Llanowar Elves'); H.put('me:Body Count', 'hand');
  die(H, 'me:Hill Giant'); die(H, 'me:Elite Vanguard'); die(H, 'op:Llanowar Elves');
  const h0 = H.G('me').you.hand.length, o0 = H.G('op').you.hand.length;
  H.cast('me:Body Count');
  c('me draws 2', H.G('me').you.hand.length === h0 - 1 + 2, [h0, H.G('me').you.hand.length]); c('op draws none', H.G('op').you.hand.length === o0);
});

// ---- gyBf: Anzrag's Rampage ----
row('Anzrag\'s Rampage — X = artifacts put into graveyards from the battlefield this turn, any player\'s (my sacrificed Sol Ring + op\'s two destroyed: 3)', { me: ['Anzrag\'s Rampage', 'Sol Ring', 'Treasure Map'], op: ['Ornithopter', 'Darksteel Citadel'], op2: ['Treasure Map'] }, (H, c) => {
  H.put('me:Sol Ring'); H.put('me:Treasure Map'); H.put('op:Ornithopter'); H.put('op:Darksteel Citadel'); H.put('op2:Treasure Map'); H.put('me:Anzrag\'s Rampage', 'hand');
  sac(H, 'me:Sol Ring');
  const ex0 = H.G('me').you.exile.length;
  H.cast('me:Anzrag\'s Rampage');
  c('op\'s Ornithopter destroyed', H.G('op').you.graveyard.some(o => o.def.name === 'Ornithopter'));
  c('my Treasure Map stays', count(H, 'me', 'Treasure Map') === 1);
  const n = H.G('me').you.exile.length - ex0 + H.G('me').bf.filter(o => o.def.isCreature && o.def.name !== 'Grizzly Bears').length;
  c('exiles the top 3 (Sol Ring, Ornithopter, op2\'s Treasure Map; Darksteel Citadel is indestructible and stays)', n === 3, [n, H.log(/exile/, 6)]);
});

// ---- gyFrom: Welcome the Dead ----
row('Welcome the Dead — X = cards put into my graveyard from my hand or library this turn (milled earlier + the card it discards: 2); my creature that died, op\'s milled card and the spell itself do not count', { me: ['Welcome the Dead', 'Hill Giant', 'Sol Ring', 'Lightning Bolt'], op: ['Ornithopter'], op2: [] }, (H, c) => {
  H.put('me:Hill Giant'); H.put('me:Welcome the Dead', 'hand'); H.put('me:Lightning Bolt', 'hand');
  H.put('me:Sol Ring', 'graveyard'); die(H, 'me:Hill Giant'); H.put('op:Ornithopter', 'graveyard');
  const life0 = H.G('me').you.life;
  H.cast('me:Welcome the Dead');
  const z = H.G('me').bf.filter(o => o.def.name === 'Zombie Druid');
  c('2 Zombie Druid tokens', z.length === 2, H.bf('me')); c('both tapped', z.every(o => o.tapped)); c('me lost 2', H.G('me').you.life === life0 - 2, H.life());
  c('op and op2 make none', H.G('op').bf.filter(o => o.isToken).length === 0 && H.G('op2').bf.filter(o => o.isToken).length === 0);
});
row('Welcome the Dead — a card milled on op\'s turn does not count on my turn (only the discard: 1)', { me: ['Welcome the Dead', 'Sol Ring'], op: [], op2: [] }, (H, c) => {
  H.turn('op', { main1: () => H.put('me:Sol Ring', 'graveyard') });
  const g = H.G('me'); H.t.active = g; H.turn('me', { main1: () => H.cast('me:Welcome the Dead') });
  c('1 Zombie Druid token', H.G('me').bf.filter(o => o.def.name === 'Zombie Druid').length === 1, H.bf('me'));
});

// ---- playersLost: Reaper's Scythe ----
row('Reaper\'s Scythe — a soul counter for each player who lost life this turn, me included (me and op lost life, op2 did not: 2)', { me: ['Reaper\'s Scythe'], op: [], op2: [] }, (H, c) => {
  H.put('me:Reaper\'s Scythe');
  H.turn('me', { main1: () => { H.G('me').loseLife(1); H.G('op').loseLife(3); H.settle(); } });
  c('2 soul counters', H.ctr('me:Reaper\'s Scythe', 'soul') === 2, H.ctr('me:Reaper\'s Scythe', 'soul'));
});
row('Reaper\'s Scythe — op2\'s Scythe on op2\'s turn counts only that turn\'s losses (op2 alone: 1), not the losses on my turn', { me: [], op: [], op2: ['Reaper\'s Scythe'] }, (H, c) => {
  H.put('op2:Reaper\'s Scythe');
  H.turn('me', { main1: () => { H.G('me').loseLife(1); H.G('op').loseLife(3); H.settle(); } });
  c('no counter at my end step (not its controller\'s)', H.ctr('op2:Reaper\'s Scythe', 'soul') === 0);
  H.turn('op2', { main1: () => { H.G('op2').loseLife(2); H.settle(); } });
  c('1 soul counter', H.ctr('op2:Reaper\'s Scythe', 'soul') === 1, H.ctr('op2:Reaper\'s Scythe', 'soul'));
});

// ---- granted afterlife N (read/grant_keyword.js GRANT_READ; Game: the instances it had as it left) ----
const spirits = (H, seat) => H.G(seat).bf.filter(o => o.isToken && o.def.name === 'Spirit').length;
row('Afterlife Insurance — my creatures gain afterlife 1: my creature that dies makes me a Spirit; op\'s creature that dies makes none', { me: ['Afterlife Insurance', 'Hill Giant'], op: ['Elite Vanguard'], op2: [] }, (H, c) => {
  H.put('me:Hill Giant'); H.put('op:Elite Vanguard');
  H.cast('me:Afterlife Insurance');
  die(H, 'me:Hill Giant'); die(H, 'op:Elite Vanguard');
  c('me has 1 Spirit', spirits(H, 'me') === 1, H.bf('me')); c('op has none', spirits(H, 'op') === 0, H.bf('op')); c('op2 has none', spirits(H, 'op2') === 0);
});
row('Afterlife Insurance — cast by op: op\'s creature makes op a Spirit; mine and op2\'s make none', { me: ['Hill Giant'], op: ['Afterlife Insurance', 'Elite Vanguard'], op2: ['Llanowar Elves'] }, (H, c) => {
  H.put('me:Hill Giant'); H.put('op:Elite Vanguard'); H.put('op2:Llanowar Elves');
  H.cast('op:Afterlife Insurance', { keepTurn: true });
  die(H, 'me:Hill Giant'); die(H, 'op:Elite Vanguard'); die(H, 'op2:Llanowar Elves');
  c('op has 1 Spirit', spirits(H, 'op') === 1, H.bf('op')); c('me has none', spirits(H, 'me') === 0); c('op2 has none', spirits(H, 'op2') === 0);
});
row('Afterlife Insurance — until end of turn: a creature that dies on a later turn makes nothing', { me: ['Afterlife Insurance', 'Hill Giant'], op: [], op2: [] }, (H, c) => {
  H.put('me:Hill Giant');
  H.turn('me', { main1: () => H.cast('me:Afterlife Insurance') });
  H.turn('op', { main1: () => die(H, 'me:Hill Giant') });
  c('me has no Spirit', spirits(H, 'me') === 0, H.bf('me'));
});
row('Afterlife Insurance — a creature with printed afterlife 1 (Indebted Spirit) gains another: it makes 2 Spirits', { me: ['Afterlife Insurance', 'Indebted Spirit'], op: [], op2: [] }, (H, c) => {
  H.put('me:Indebted Spirit');
  H.cast('me:Afterlife Insurance');
  die(H, 'me:Indebted Spirit');
  c('me has 2 Spirits', spirits(H, 'me') === 2, H.bf('me'));
}, { allow: ['me Indebted Spirit: keyword: afterlife'] });
row('Indebted Spirit (bestowed) — the enchanted creature has afterlife 1: it dies, its controller gets a Spirit; the Aura becomes a creature (no trigger of its own)', { me: ['Indebted Spirit', 'Hill Giant'], op: [], op2: [] }, (H, c) => {
  H.put('me:Hill Giant');
  H.cast('me:Indebted Spirit', { mode: 'bestow', aim: 'me:Hill Giant' });
  c('attached to Hill Giant', (H.ref('me:Indebted Spirit').o || {}).attachedTo === H.ref('me:Hill Giant').o);
  c('Hill Giant is 4/4', H.pt('me:Hill Giant') === '4/4', H.pt('me:Hill Giant'));
  die(H, 'me:Hill Giant');
  c('me has 1 Spirit', spirits(H, 'me') === 1, H.bf('me')); c('Indebted Spirit still on the battlefield', !!H.ref('me:Indebted Spirit').o);
}, { allow: ['me Indebted Spirit: keyword: afterlife'] });
row('Indebted Spirit (person: bestowed on my creature) — my creature and op2\'s die together: only I get a Spirit', { me: ['Indebted Spirit', 'Hill Giant'], op: [], op2: ['Elite Vanguard'] }, (H, c) => {
  H.put('me:Hill Giant'); H.put('op2:Elite Vanguard');
  H.cast('me:Indebted Spirit', { mode: 'bestow', aim: 'me:Hill Giant' });
  c('attached to Hill Giant', (H.ref('me:Indebted Spirit').o || {}).attachedTo === H.ref('me:Hill Giant').o);
  die(H, 'op2:Elite Vanguard'); die(H, 'me:Hill Giant');
  c('me has 1 Spirit', spirits(H, 'me') === 1, H.bf('me')); c('op2 has none', spirits(H, 'op2') === 0, H.bf('op2')); c('op has none', spirits(H, 'op') === 0);
}, { ai: false, allow: ['me Indebted Spirit: keyword: afterlife'] });

console.log(`\nsim-part-t110: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
