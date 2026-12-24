#!/usr/bin/env node
'use strict';
// Part test T248 (top-10000 shard-T231: play from other zones, costs), each a general rule:
//  - read/cost.js free_once from exile: "Once each turn, you may pay {0} rather than pay the mana cost for a [creature] spell you
//    cast from exile" (Tlincalli Hunter, Warped Space): Game#freeOnceSrc, once each turn per source, only its controller's spells
//    of that kind cast from exile.
//  - read/play_from_zone.js: "Until end of turn, you may play cards exiled with <this card's name>. Spells you cast this way cost
//    {2} less to cast." (Urianger Augurelt): the exiled_with pool with lands (rd.lands) and the rider rd.costLess (Game#spellCost).
//  - read/restriction.js: "Activate only once each turn." filed beside "Crew N. Activate only once each turn." is the crew
//    keyword's (Luxurious Locomotive: Game#crew crewActKey).
//  - read/change_type.js loseShape: "… lose all abilities and have base power and toughness 1/1 until end of turn" (Vedalken
//    Humiliator): the loss is its own shape beside the set_pt of the same scope and duration.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t248-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Forest', 'Grizzly Bears']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function me(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const toTop = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s); g.move(o, 'library'); const i = g.you.library.indexOf(o); g.you.library.splice(i, 1); g.you.library.unshift(o); return o; };
const ex = (H, s, n) => H.G(s).you.exile.find(o => o.def.name === n);
const gen = c => c ? c.generic + '/' + c.pips.join('') : 'none';
// exile cards with Urianger's Draw Arcanum, then Play Arcanum
const arcanum = (H, a, names) => {
  const g = H.G(a), u = g.bf.find(o => o.def.name === 'Urianger Augurelt');
  for (const n of names) { toTop(H, a + ':' + n); u.tapped = false; H.activate(a + ':Urianger Augurelt', 0); }
  u.tapped = false; H.activate(a + ':Urianger Augurelt', 1);
};

// -- Urianger Augurelt + Tlincalli Hunter --
row('Urianger: cards it exiled are playable this turn, spells {2} less; Tlincalli makes the first creature spell from exile free', (H, a, d, e, L) => {
  const g = H.G(a);
  H.put(a + ':Urianger Augurelt'); H.put(a + ':Tlincalli Hunter // Retrieve Prey'); H.put(d + ':Tlincalli Hunter // Retrieve Prey');
  arcanum(H, a, ['Hill Giant', 'Serra Angel', 'Divination', 'Forest']);
  check(L + ': four cards exiled with Urianger', ['Hill Giant', 'Serra Angel', 'Divination', 'Forest'].every(n => ex(H, a, n) && ex(H, a, n).exiledWith), H.z(a, 'exile'));
  H.t.active = g;   // (the permission is for this turn: a's)
  check(L + ': the Forest may be played from exile (play cards, lands too)', g.exilePlayable(ex(H, a, 'Forest')), null);
  check(L + ': Divination (not a creature) costs {2}{U} - {2} = {U}', gen(g.spellCost(ex(H, a, 'Divination'), 'exile')) === '0/U', gen(g.spellCost(ex(H, a, 'Divination'), 'exile')));
  check(L + ': Hill Giant (first creature from exile) costs {0}', gen(g.spellCost(ex(H, a, 'Hill Giant'), 'exile')) === '0/', gen(g.spellCost(ex(H, a, 'Hill Giant'), 'exile')));
  const life0 = g.you.life;
  const info = g.castable(ex(H, a, 'Hill Giant'), 'exile'); g.cast(ex(H, a, 'Hill Giant'), info); H.settle();
  check(L + ': Hill Giant on the battlefield, cast for nothing', H.bf(a).includes('Hill Giant') && /Tlincalli Hunter[^:]*: Hill Giant for \{0\}/.test(H.log(null, 20).join('\n')), H.log(null, 6));
  check(L + ': Urianger: cast from exile, gain 2 life', g.you.life === life0 + 2, [life0, g.you.life]);
  check(L + ': Serra Angel now costs {3}{W}{W} - {2} = {1}{W}{W} (Tlincalli used this turn)', gen(g.spellCost(ex(H, a, 'Serra Angel'), 'exile')) === '1/WW', gen(g.spellCost(ex(H, a, 'Serra Angel'), 'exile')));
  check(L + ': d\'s Tlincalli made nothing of a\'s free', !H.G(d).bf.some(o => o.freeOnceKey), null);
  noGap(H, L);
});
row('Tlincalli: a creature spell cast from hand pays its cost; an opponent\'s Tlincalli does not cut a\'s exile spells', (H, a, d, e, L) => {
  const g = H.G(a);
  H.put(d + ':Tlincalli Hunter // Retrieve Prey'); H.put(a + ':Urianger Augurelt');
  check(L + ': Hill Giant from hand costs {3}{R} beside a\'s own Tlincalli', (H.put(a + ':Tlincalli Hunter // Retrieve Prey'), gen(g.spellCost(H.find(a + ':Hill Giant', ['library', 'hand']), 'hand')) === '3/R'), gen(g.spellCost(H.find(a + ':Hill Giant'), 'hand')));
  g.move(g.bf.find(o => /^Tlincalli/.test(o.def.name)), 'graveyard');
  arcanum(H, a, ['Hill Giant']);
  check(L + ': with only d\'s Tlincalli, Hill Giant from exile costs {1}{R} (Urianger only)', gen(g.spellCost(ex(H, a, 'Hill Giant'), 'exile')) === '1/R', gen(g.spellCost(ex(H, a, 'Hill Giant'), 'exile')));
  noGap(H, L);
});

// -- Charred Foyer // Warped Space (Room): Warped Space "Once each turn, you may pay {0} rather than pay the mana cost for a spell
//    you cast from exile." (only once that door is unlocked) --
row('Warped Space: locked, nothing; unlocked, the first spell a casts from exile each turn is free (any kind)', (H, a, d, e, L) => {
  const g = H.G(a);
  H.put(a + ':Urianger Augurelt'); H.put(a + ':Charred Foyer // Warped Space');
  arcanum(H, a, ['Divination', 'Lightning Bolt']);
  H.t.active = g; g.phase = 'main1';   // (unlocking and a sorcery: sorcery timing on a's turn)
  check(L + ': Warped Space locked: Divination from exile costs {U} (Urianger only)', gen(g.spellCost(ex(H, a, 'Divination'), 'exile')) === '0/U', gen(g.spellCost(ex(H, a, 'Divination'), 'exile')));
  for (const m of 'RRRRRR') g.you.pool.push(m);
  const uo = g.unlockOptions().find(x => x.locked.name === 'Warped Space');
  check(L + ': Warped Space can be unlocked', !!uo, g.unlockOptions().map(x => x.locked.name));
  if (uo) g.unlock(uo); g.you.pool.length = 0; H.settle();
  check(L + ': unlocked: Divination (a sorcery) from exile costs {0}', gen(g.spellCost(ex(H, a, 'Divination'), 'exile')) === '0/', gen(g.spellCost(ex(H, a, 'Divination'), 'exile')));
  const info = g.castable(ex(H, a, 'Divination'), 'exile'); g.cast(ex(H, a, 'Divination'), info); H.settle();
  check(L + ': Divination cast from exile for nothing', H.z(a, 'graveyard').includes('Divination') && /Warped Space[^:]*: Divination for \{0\}/.test(H.log(null, 20).join('\n')), H.log(null, 8));
  check(L + ': then Lightning Bolt from exile costs {R} (once each turn)', gen(g.spellCost(ex(H, a, 'Lightning Bolt'), 'exile')) === '0/R', gen(g.spellCost(ex(H, a, 'Lightning Bolt'), 'exile')));
  check(L + ': d (no Room) gets no free spell: its own Hill Giant from hand costs {3}{R}', gen(H.G(d).spellCost(H.find(d + ':Hill Giant'), 'hand')) === '3/R', null);
  noGap(H, L);
});

// -- Luxurious Locomotive: "Whenever this Vehicle attacks, create a Treasure token for each creature that crewed it this turn.
//    Crew 1. Activate only once each turn." --
me('Luxurious Locomotive: crews once a turn; attacking makes a Treasure for the one creature that crewed it', (H, L) => {
  const g = H.G('me'); H.put('me:Luxurious Locomotive'); H.put('me:Llanowar Elves'); H.put('me:Grizzly Bears');
  for (const x of g.bf) x.sick = false;
  const v = g.bf.find(o => o.def.name === 'Luxurious Locomotive'), c1 = g.bf.find(o => o.def.name === 'Llanowar Elves'), c2 = g.bf.find(o => o.def.name === 'Grizzly Bears');
  let r1 = null, r2 = null;
  H.turn('me', { main1: () => { r1 = g.crew(v, [c1]); r2 = g.crew(v, [c2]); }, attack: [['me:Luxurious Locomotive', 'op']] });
  check(L + ': first crew works, second this turn is refused', r1 === true && !r2, [r1, r2]);
  check(L + ': Grizzly Bears was not tapped to crew', !g.bf.find(o => o.def.name === 'Grizzly Bears').tapped || g.bf.find(o => o.def.name === 'Grizzly Bears').attacking, null);
  check(L + ': one Treasure', g.bf.filter(o => o.def.name === 'Treasure').length === 1, H.bf('me'));
  check(L + ': op was dealt 6', H.G('op').you.life === 34, H.life());
  noGap(H, L);
});

// -- Vedalken Humiliator: "Metalcraft — Whenever this creature attacks, if you control three or more artifacts, creatures your
//    opponents control lose all abilities and have base power and toughness 1/1 until end of turn." --
me('Vedalken Humiliator: with three artifacts, opponents\' creatures lose all abilities and are 1/1 until end of turn; mine keep theirs', (H, L) => {
  const g = H.G('me');
  for (const n of ['Vedalken Humiliator', 'Ornithopter', 'Darksteel Relic', 'Memnite', 'Serra Angel']) H.put('me:' + n);
  H.put('op:Serra Angel'); H.put('op2:Serra Angel');
  for (const x of g.bf) x.sick = false;
  let mid = null;
  H.turn('me', { attack: [['me:Vedalken Humiliator', 'op']], main2: () => { mid = { op: [H.pt('op:Serra Angel'), H.kws('op:Serra Angel')], op2: [H.pt('op2:Serra Angel'), H.kws('op2:Serra Angel')], me: [H.pt('me:Serra Angel'), H.kws('me:Serra Angel')] }; } });
  check(L + ': op\'s and op2\'s Serra Angel are 1/1 with no flying or vigilance after the attack', mid && ['op', 'op2'].every(s => mid[s][0] === '1/1' && !mid[s][1].includes('flying') && !mid[s][1].includes('vigilance')), mid);
  check(L + ': my Serra Angel keeps 4/4 flying', mid && mid.me[0] === '4/4' && mid.me[1].includes('flying'), mid);
  check(L + ': after the turn op\'s Serra Angel is 4/4 flying again', H.pt('op:Serra Angel') === '4/4' && H.kws('op:Serra Angel').includes('flying'), [H.pt('op:Serra Angel'), H.kws('op:Serra Angel')]);
  noGap(H, L);
});
me('Vedalken Humiliator: with two artifacts, nothing happens', (H, L) => {
  const g = H.G('me');
  for (const n of ['Vedalken Humiliator', 'Ornithopter', 'Memnite']) H.put('me:' + n);
  H.put('op:Serra Angel');
  for (const x of g.bf) x.sick = false;
  let mid = null;
  H.turn('me', { attack: [['me:Vedalken Humiliator', 'op']], main2: () => { mid = [H.pt('op:Serra Angel'), H.kws('op:Serra Angel')]; } });
  check(L + ': op\'s Serra Angel stays 4/4 flying', mid && mid[0] === '4/4' && mid[1].includes('flying'), mid);
  noGap(H, L);
});

console.log(`sim-part-t248: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
